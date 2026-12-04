/* XTE codec adapted from eigger/hass-ble-esl (MIT).
 * See THIRD_PARTY_NOTICES.txt. StarTag MS01 reply verified on firmware 1.0.2.
 */
export const SERVICE = '00002760-08c2-11e1-9073-0e8ac72e1001';
export const WRITE = '00002760-08c2-11e1-9073-0e8ac72e0001';
export const NOTIFY = '00002760-08c2-11e1-9073-0e8ac72e0002';
export const PALETTE = [[0, 0, 0], [255, 255, 255], [255, 255, 0], [255, 0, 0]];
const ascii = (s) => Uint8Array.from(s, c => c.charCodeAt(0));
export function concat(...parts) {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { result.set(part, at); at += part.length; }
  return result;
}
const sum = bytes => bytes.reduce((n, b) => n + b, 0);
function u32(value) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}
export function packPixels(codes, width = 200, height = 200) {
  if (codes.length !== width * height || width % 4) throw new Error('Invalid pixel dimensions.');
  const packed = new Uint8Array(codes.length / 4);
  for (let i = 0; i < codes.length; i += 4) {
    for (let j = 0; j < 4; j++) if (codes[i + j] > 3) throw new Error('Invalid palette code.');
    packed[i / 4] = codes[i] << 6 | codes[i + 1] << 4 | codes[i + 2] << 2 | codes[i + 3];
  }
  return packed;
}
export function runLength(bytes) {
  const result = [];
  for (let i = 0; i < bytes.length;) {
    let end = i + 1;
    while (end < bytes.length && end - i < 255 && bytes[end] === bytes[i]) end++;
    result.push(end - i, bytes[i]);
    i = end;
  }
  return Uint8Array.from(result);
}
export function imageObject(pixels, width = 200, height = 200) {
  if (pixels.length !== Math.ceil(width / 4) * height) throw new Error('Invalid image buffer.');
  const half = Math.floor(pixels.length / 2);
  const rle = concat(runLength(pixels.subarray(0, half)), runLength(pixels.subarray(half)));
  const body = concat(Uint8Array.from([1, 0, 0, 0, 17, 0, 0, 0, 0, 0, 0, 0, 0]),
    u32(width), u32(height), Uint8Array.of(1), u32(rle.length), rle);
  return concat(ascii('XTEK'), u32(sum(body) >>> 0), u32(12 + body.length), body);
}
export function command(payload) {
  if (payload.length > 249) throw new Error('Command too long.');
  return concat(ascii('XTE'), Uint8Array.of(1, 6 + payload.length, sum(payload) & 255), payload);
}
export const prepareCommand = length => command(concat(Uint8Array.of(1), u32(length)));
export const finishCommand = () => command(Uint8Array.of(4, 0));
export function blocks(object) {
  const count = Math.ceil(object.length / 1211);
  if (count < 1 || count > 255) throw new Error('Image exceeds the XTE block limit.');
  return Array.from({ length: count }, (_, index) => {
    const payload = concat(Uint8Array.of(count, index), object.subarray(index * 1211, (index + 1) * 1211));
    const length = 7 + payload.length;
    return concat(ascii('XTE'), Uint8Array.of(2, length >> 8, length & 255, sum(payload) & 255), payload);
  });
}
export function checkReply(bytes, expected) {
  if (bytes.length < 4 || bytes[0] !== 88 || bytes[1] !== 84 || bytes[2] !== 69 || bytes[3] !== 4) return false;
  const length = bytes[4];
  if (bytes.length < 6 || length < 7 || length > bytes.length) throw new Error('Truncated XTE acknowledgment.');
  const body = bytes.subarray(6, length);
  if ((sum(body) & 255) !== bytes[5]) throw new Error('Invalid acknowledgment checksum.');
  if (body.length !== expected.length || !body.every((b, i) => b === expected[i])) {
    throw new Error(`Unsupported tag response: ${Array.from(body, b => b.toString(16).padStart(2, '0')).join('')}. No further commands sent.`);
  }
  return true;
}
export function quantize(rgba, { dither = false, brightness = 0, contrast = 1 } = {}) {
  if (rgba.length !== 200 * 200 * 4) throw new Error('Expected a 200×200 image.');
  const work = new Float32Array(200 * 200 * 3);
  for (let i = 0; i < 40000; i++) for (let c = 0; c < 3; c++) {
    work[i * 3 + c] = Math.max(0, Math.min(255, (rgba[i * 4 + c] - 128) * contrast + 128 + brightness));
  }
  const codes = new Uint8Array(40000);
  const preview = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) {
    const i = y * 200 + x;
    const rgb = [0, 1, 2].map(c => Math.max(0, Math.min(255, work[i * 3 + c])));
    let code = 0, best = Infinity;
    PALETTE.forEach((color, candidate) => {
      const distance = color.reduce((total, value, c) => total + (rgb[c] - value) ** 2, 0);
      if (distance < best) { best = distance; code = candidate; }
    });
    codes[i] = code;
    preview.set([...PALETTE[code], 255], i * 4);
    if (dither) for (const [dx, dy, weight] of [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]]) {
      if (x + dx < 0 || x + dx >= 200 || y + dy >= 200) continue;
      for (let c = 0; c < 3; c++) work[((y + dy) * 200 + x + dx) * 3 + c] += (rgb[c] - PALETTE[code][c]) * weight;
    }
  }
  return { codes, preview };
}
