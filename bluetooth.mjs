import { SERVICE, WRITE, NOTIFY, prepareCommand, finishCommand, blocks, checkReply } from './xte.mjs';
import { inspectObject, UNSAFE_BLOCK_CHECKSUMS } from './compatibility.mjs';

function aborted(signal) { signal?.throwIfAborted(); }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Caller invokes requestDevice directly from a click, before any asynchronous work.
export function chooseTag(bluetooth = navigator.bluetooth) {
  return bluetooth.requestDevice({ filters: [{ name: 'MS01' }], optionalServices: [SERVICE] });
}

export async function uploadToTag(device, object, { signal, onStatus = () => {}, onProgress = () => {}, onLog = () => {}, chunkSize = 244 } = {}) {
  // Use the 244-byte ATT write size supported by the tested MS01.
  // Acknowledgments alone do not prove that the panel rendered the image.
  if (![20, 180, 244].includes(chunkSize)) throw new Error('Unsupported chunk size.');
  aborted(signal);
  const info = inspectObject(object);
  if (info.blockChecksums.some(value => UNSAFE_BLOCK_CHECKSUMS.includes(value))) throw new Error('Image still has an MS01-incompatible block checksum. Re-encode before sending.');
  let waiter = null, notify = null, transferError = null;
  function fail(error) { transferError ||= error; waiter?.reject(error); }
  function checkTransfer() { aborted(signal); if (transferError) throw transferError; }
  function disconnected() { fail(new Error('Tag disconnected. Wake it and choose it again.')); }
  function cancel() { fail(signal.reason || new DOMException('Cancelled', 'AbortError')); device.gatt?.disconnect(); }
  function notification(event) {
    const value = event.target.value;
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    onLog(`Notification: ${Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')}`);
    try {
      if (waiter) {
        if (checkReply(bytes, waiter.expected)) waiter.resolve();
      } else {
        // Failed InkCute uploads produced 1aff between commands. Validate those
        // statuses too: a later finish acknowledgment must not hide them.
        const expected = bytes[6] === 1 ? Uint8Array.of(1, 255, 235) : Uint8Array.of(4, 255);
        if (checkReply(bytes, expected)) {
          const kind = bytes[6] === 1 ? 'preparation' : 'completion';
          throw new Error(`Unexpected ${kind} acknowledgment during image transfer. Transfer stopped.`);
        }
      }
    } catch (error) { fail(error); }
  }
  device.addEventListener('gattserverdisconnected', disconnected);
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    aborted(signal);
    onLog(`Transport: 244-byte-compatible XTE / selected chunk size ${chunkSize}; object ${object.length} bytes`);
    onStatus('Connecting to your tag…');
    const server = await device.gatt.connect();
    aborted(signal);
    const service = await server.getPrimaryService(SERVICE);
    const write = await service.getCharacteristic(WRITE);
    notify = await service.getCharacteristic(NOTIFY);
    if (!write.properties.writeWithoutResponse || !notify.properties.notify) throw new Error('This device does not expose the expected XTE characteristics.');
    notify.addEventListener('characteristicvaluechanged', notification);
    await notify.startNotifications();
    await sleep(500);
    aborted(signal);
    async function send(frame, progress) {
      for (let i = 0; i < frame.length; i += chunkSize) {
        checkTransfer();
        const chunk = frame.subarray(i, i + chunkSize);
        await write.writeValueWithoutResponse(chunk);
        onLog(`Write: ${chunk.length} bytes; frame offset ${i}`);
        progress?.(chunk.length);
        await sleep(20);
        checkTransfer();
      }
    }
    async function control(frame, expected) {
      checkTransfer();
      onLog(`Control: ${Array.from(frame, b => b.toString(16).padStart(2, '0')).join('')}`);
      let timer;
      const response = new Promise((resolve, reject) => {
        waiter = { resolve, reject, expected };
        timer = setTimeout(() => reject(new Error('Tag acknowledgment timed out. No automatic retry was made.')), 10000);
      });
      // A notification can fail while the command is still being written.
      response.catch(() => {});
      try { await send(frame); await response; }
      finally { clearTimeout(timer); waiter = null; }
    }
    onStatus('Checking the StarTag image protocol…');
    await control(prepareCommand(object.length), Uint8Array.of(1, 255, 235));
    const frames = blocks(object);
    const total = frames.reduce((n, frame) => n + frame.length, 0);
    let sent = 0;
    onStatus('Sending image. Keep the tag nearby…');
    for (const [index, frame] of frames.entries()) {
      onLog(`Image block ${index + 1}/${frames.length}: ${frame.length} bytes; header ${Array.from(frame.subarray(0, 9), b => b.toString(16).padStart(2, '0')).join('')}`);
      await send(frame, count => { sent += count; onProgress(0.95 * sent / total); });
    }
    onStatus('Waiting for the tag to accept the image…');
    await sleep(300);
    checkTransfer();
    await control(finishCommand(), Uint8Array.of(4, 255));
    await sleep(300);
    checkTransfer();
    onLog('Finish acknowledged. Physical screen refresh must be checked separately.');
    onStatus('Image sent. Give the screen a moment to refresh.');
    onProgress(1);
  } finally {
    if (notify) notify.removeEventListener('characteristicvaluechanged', notification);
    signal?.removeEventListener('abort', cancel);
    device.removeEventListener('gattserverdisconnected', disconnected);
    device.gatt?.disconnect();
  }
}
