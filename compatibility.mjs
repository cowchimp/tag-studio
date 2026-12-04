/* Lossless MS01 workaround for observed checksum-sensitive failures.
 * 0x1a correlated with 1aff errors; 0x01 produced an unsolicited prepare reply.
 * Preserve all pixels and checksum validation; firmware internals are unknown.
 */
import { blocks, concat, imageObject } from './xte.mjs';

export const UNSAFE_BLOCK_CHECKSUMS = Object.freeze([0x01, 0x1a]);

const same = (a, b) => a.length === b.length && a.every((value, i) => value === b[i]);
const sum = bytes => bytes.reduce((n, byte) => n + byte, 0);
function u32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}

export function inspectObject(object) {
  if (object.length < 38 || !same(object.subarray(0, 4), Uint8Array.of(88, 84, 69, 75))) throw new Error('Not an XTEK image.');
  const view = new DataView(object.buffer, object.byteOffset, object.byteLength);
  if (view.getUint32(8) !== object.length || view.getUint32(4) !== (sum(object.subarray(12)) >>> 0)) throw new Error('Invalid XTEK length or checksum.');
  if (!same(object.subarray(12, 25), Uint8Array.of(1, 0, 0, 0, 17, 0, 0, 0, 0, 0, 0, 0, 0))) throw new Error('Expected one full-screen image record.');
  if (view.getUint32(25) !== 200 || view.getUint32(29) !== 200 || object[33] !== 1) throw new Error('Expected a 200×200 RLE image.');
  const rle = object.subarray(38);
  if (view.getUint32(34) !== rle.length || rle.length % 2) throw new Error('Invalid RLE length.');
  const packed = new Uint8Array(10000);
  let position = 0;
  for (let i = 0; i < rle.length; i += 2) {
    const count = rle[i];
    if (!count || position + count > packed.length) throw new Error('Invalid RLE run or buffer overflow.');
    packed.fill(rle[i + 1], position, position + count); position += count;
  }
  if (position !== packed.length) throw new Error('RLE does not fill the display buffer.');
  return { packed, bytes: object.length, blockChecksums: blocks(object).map(frame => frame[6]) };
}

export function expandRle(object, targetBytes, startRun = 0) {
  const original = inspectObject(object);
  if (!Number.isInteger(targetBytes) || targetBytes < object.length || (targetBytes - object.length) % 2 || targetBytes > 20038) throw new Error('Invalid lossless RLE target size.');
  const count = (object.length - 38) / 2;
  if (!Number.isInteger(startRun) || startRun < 0 || startRun >= count) throw new Error('Invalid starting run.');
  const splits = new Uint16Array(count);
  let remaining = (targetBytes - object.length) / 2;
  for (let offset = 0; offset < count; offset++) {
    const index = (startRun + offset) % count;
    splits[index] = Math.min(remaining, object[38 + 2 * index] - 1);
    remaining -= splits[index];
    if (!remaining) break;
  }
  if (remaining) throw new Error('Not enough run-splitting capacity.');
  const rle = new Uint8Array(targetBytes - 38);
  let at = 0;
  for (let i = 0; i < count; i++) {
    const run = object[38 + 2 * i], value = object[39 + 2 * i];
    for (let j = 0; j < splits[i]; j++) { rle[at++] = 1; rle[at++] = value; }
    rle[at++] = run - splits[i]; rle[at++] = value;
  }
  const body = concat(object.subarray(12, 34), u32(rle.length), rle);
  const expanded = concat(Uint8Array.of(88, 84, 69, 75), u32(sum(body) >>> 0), u32(12 + body.length), body);
  if (expanded.length !== targetBytes || !same(original.packed, inspectObject(expanded).packed)) throw new Error('Lossless encoding verification failed.');
  return expanded;
}

export function avoidUnsafeChecksums(object, maxExtraBytes = 512) {
  const original = inspectObject(object);
  const bad = original.blockChecksums.flatMap((value, index) => UNSAFE_BLOCK_CHECKSUMS.includes(value) ? [index] : []);
  if (!bad.length) return object;
  if (!Number.isInteger(maxExtraBytes) || maxExtraBytes < 2) throw new Error('No pixel-preserving encoding found within the allowed RLE expansion.');
  const count = (object.length - 38) / 2;
  const seeds = [...new Set([0, ...bad.map(index => Math.min(count - 1, Math.max(0, Math.floor((index * 1211 - 38) / 2)))), count - 1])];
  const maxExtra = Math.min(maxExtraBytes, 20038 - object.length);
  // Keep search ordering identical to Python, including fallback run positions.
  for (const seed of seeds) for (let extra = 2; extra <= maxExtra; extra += 2) {
    const candidate = expandRle(object, object.length + extra, seed);
    const info = inspectObject(candidate);
    if (!info.blockChecksums.some(value => UNSAFE_BLOCK_CHECKSUMS.includes(value))) {
      if (!same(original.packed, info.packed)) throw new Error('Compatibility adjustment changed pixels.');
      return candidate;
    }
  }
  throw new Error(`No lossless MS01-compatible encoding found within ${maxExtraBytes} extra bytes. Nothing was sent. Try changing photo texture or framing and inspect the preview.`);
}

export function preparePayload(packed) {
  const canonical = imageObject(packed);
  const object = avoidUnsafeChecksums(canonical);
  return {
    object, canonicalBytes: canonical.length, addedBytes: object.length - canonical.length,
    blockChecksums: inspectObject(object).blockChecksums,
    canonicalBlockChecksums: inspectObject(canonical).blockChecksums,
  };
}
