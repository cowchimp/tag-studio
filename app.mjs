import { quantize, packPixels } from './xte.mjs';
import { preparePayload } from './compatibility.mjs';
import { chooseTag, uploadToTag } from './bluetooth.mjs';

const $ = id => document.getElementById(id);
const canvas = $('preview');
const scratch = document.createElement('canvas');
scratch.width = scratch.height = 200;
const ctx = scratch.getContext('2d', { willReadFrequently: true });
let source = null, rotation = 0, encoded = null, encodingInfo = null, controller = null, loading = 0;
let diagnosticLines = [];
function log(message) {
  const line = `${new Date().toISOString()} ${message}`;
  diagnosticLines.push(line);
  $('diagnostic-log').textContent = diagnosticLines.join('\n');
}
$('save-log').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([diagnosticLines.join('\n') + '\n'], { type: 'text/plain' }));
  const link = document.createElement('a'); link.href = url; link.download = 'startag-transfer.txt'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const supported = window.isSecureContext && Boolean(navigator.bluetooth);
const notice = $('support');
notice.hidden = supported;
if (!window.isSecureContext) {
  notice.classList.add('unsupported');
  notice.textContent = 'Bluetooth needs HTTPS or localhost. Serve this folder from a local web server; opening index.html directly is not supported by this tool.';
} else if (!navigator.bluetooth) {
  notice.classList.add('unsupported');
  notice.textContent = 'This browser does not support Web Bluetooth. You can edit and save a preview here; use Chrome or Edge on a supported Mac, PC, or Android device to send it.';
}
$('send').disabled = !supported;

function status(message, error = false) {
  $('transfer-status').hidden = false;
  $('transfer-status').classList.toggle('error', error);
  $('status').textContent = message;
}
function render() {
  if (!source) return;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 200, 200);
  const sw = source.width, sh = source.height;
  const rotated = rotation % 180 !== 0;
  const scale = ($('fit').value === 'cover' ? Math.max : Math.min)(200 / (rotated ? sh : sw), 200 / (rotated ? sw : sh));
  ctx.save(); ctx.translate(100, 100); ctx.rotate(rotation * Math.PI / 180);
  ctx.drawImage(source, -sw * scale / 2, -sh * scale / 2, sw * scale, sh * scale); ctx.restore();
  const brightness = Number($('brightness').value), contrast = Number($('contrast').value);
  $('brightness-value').value = brightness > 0 ? `+${brightness}` : String(brightness);
  $('contrast-value').value = `${contrast}%`;
  const { codes, preview } = quantize(ctx.getImageData(0, 0, 200, 200).data, {
    dither: $('dither').checked, brightness, contrast: contrast / 100,
  });
  canvas.getContext('2d').putImageData(new ImageData(preview, 200, 200), 0, 0);
  encoded = null; encodingInfo = null;
  try {
    encodingInfo = preparePayload(packPixels(codes));
    encoded = encodingInfo.object;
    $('image-size').textContent = '200×200 · Four colors';
  } catch (error) {
    $('image-size').textContent = 'No compatible encoding found. Image not sent.';
    status(error.message, true);
  }
  $('send').disabled = !supported || !encoded || Boolean(controller);
}
function reset() {
  rotation = 0; $('fit').value = 'contain'; $('brightness').value = 0;
  $('contrast').value = 100; $('dither').checked = false;
}
function sample() {
  loading++;
  source?.close?.();
  source = document.createElement('canvas'); source.width = source.height = 200;
  const c = source.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, 200, 200);
  // Draw a sample design using text, shapes, and stripes.
  c.fillStyle = '#000'; c.fillRect(13, 13, 34, 34);
  c.fillStyle = '#ff0000'; c.beginPath(); c.arc(160, 30, 18, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#ffdd00'; c.fillRect(13, 130, 42, 56);
  c.fillStyle = '#000'; c.font = 'bold 36px Georgia'; c.fillText('little', 14, 91); c.fillText('joys.', 14, 126);
  for (let x = 91; x < 188; x += 12) c.fillRect(x, 143, 6, 43);
  reset(); $('file').value = ''; $('filename').textContent = 'Little joys · four-color sample.'; render();
}
async function load(file) {
  if (!file || controller) return;
  const token = ++loading;
  let bitmap;
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Choose a PNG, JPG, or WebP image.');
    if (file.size > 20 * 1024 * 1024) throw new Error('Choose an image smaller than 20 MB.');
    bitmap = await createImageBitmap(file);
    if (token !== loading || controller) { bitmap.close(); return; }
    if (bitmap.width * bitmap.height > 40000000) throw new Error('Image is too large. Please resize it below 40 megapixels.');
    source?.close?.(); source = bitmap; bitmap = null;
    reset(); $('filename').textContent = file.name; render();
  } catch (error) {
    bitmap?.close();
    if (token === loading) status(error.message || 'Could not open that image.', true);
  }
}
$('file').addEventListener('change', event => load(event.target.files[0]));
for (const id of ['fit', 'brightness', 'contrast', 'dither']) $(id).addEventListener('input', render);
$('rotate').addEventListener('click', () => { rotation = (rotation + 90) % 360; render(); });
$('reset').addEventListener('click', () => { reset(); render(); });
$('sample').addEventListener('click', sample);
const dropzone = $('dropzone');
for (const type of ['dragenter', 'dragover']) dropzone.addEventListener(type, event => {
  event.preventDefault(); if (!controller) dropzone.classList.add('dragging');
});
for (const type of ['dragleave', 'drop']) dropzone.addEventListener(type, event => {
  event.preventDefault(); dropzone.classList.remove('dragging');
  if (type === 'drop') load(event.dataTransfer.files[0]);
});
$('download').addEventListener('click', () => canvas.toBlob(blob => {
  if (!blob) { status('Preview download failed.', true); return; }
  const url = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = url; anchor.download = 'startag-preview.png'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}, 'image/png'));
function busy(value) {
  document.body.classList.toggle('busy', value);
  document.querySelectorAll('.controls input, .controls button, .controls select').forEach(el => { el.disabled = value; });
  $('send').disabled = value || !supported || !encoded;
  $('cancel').hidden = !value;
}
$('send').addEventListener('click', async () => {
  if (controller || !encoded || !supported) return;
  // Capture exactly the pixels visible at the time of the click.
  const object = encoded.slice();
  const preparation = encodingInfo;
  controller = new AbortController();
  const signal = controller.signal;
  busy(true); $('progress').value = 0;
  diagnosticLines = []; log('Tag Studio / lossless checksum avoidance / all XTE statuses checked / 244-byte chunks');
  log(`Preparation: ${preparation.canonicalBytes} -> ${object.length} bytes; pixels changed by workaround: false`);
  log(`Canonical block checksums: ${preparation.canonicalBlockChecksums.map(b => b.toString(16).padStart(2, '0')).join(' ')}`);
  log(`Transmitted block checksums: ${preparation.blockChecksums.map(b => b.toString(16).padStart(2, '0')).join(' ')}`);
  try {
    // No await before this call: the picker needs a direct user gesture.
    const choice = chooseTag();
    status('Press the tag’s button once, then choose MS01 in the Bluetooth picker.');
    const device = await choice;
    if (signal.aborted) { device.gatt?.disconnect(); signal.throwIfAborted(); }
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', object));
    log(`Encoded object SHA-256: ${Array.from(digest, b => b.toString(16).padStart(2, '0')).join('')}`);
    await uploadToTag(device, object, { signal, onStatus: status, onLog: log, onProgress: progress => { $('progress').value = progress; } });
  } catch (error) {
    log(`Stopped: ${error.name || 'Error'}: ${error.message || 'Unknown error'}`);
    if (signal.aborted || error.name === 'AbortError') {
      status('Transfer cancelled. The previous image may remain. Wake the tag before trying again.');
    } else if (error.name === 'NotFoundError') {
      status('No tag selected, or a required Bluetooth service was unavailable. Wake your MS01 and try again.', true);
    } else if (error.name === 'SecurityError' || error.name === 'NotAllowedError') {
      status('Bluetooth access was denied. Check browser and operating-system permissions, then retry.', true);
    } else {
      status(`${error.message || 'Bluetooth transfer failed.'} Wake the tag and try again.`, true);
    }
  } finally { controller = null; busy(false); }
});
$('cancel').addEventListener('click', () => {
  controller?.abort(new DOMException('Cancelled by user', 'AbortError'));
  status('Cancelling… If the Bluetooth picker is open, close it too.');
});
window.addEventListener('pagehide', () => controller?.abort());
sample();
