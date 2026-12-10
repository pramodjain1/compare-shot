import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iconDirectory = path.join(root, "icons");
fs.mkdirSync(iconDirectory, { recursive: true });

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

function pixel(pixels, size, x, y, color) {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  const index = (y * size + x) * 4;
  pixels[index] = color[0];
  pixels[index + 1] = color[1];
  pixels[index + 2] = color[2];
  pixels[index + 3] = color[3];
}

function createIcon(size) {
  const pixels = new Uint8Array(size * size * 4);
  const scale = size / 128;
  const radius = 25 * scale;
  const center = 64 * scale;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.max(Math.abs(x - center) - (center - radius), 0);
      const dy = Math.max(Math.abs(y - center) - (center - radius), 0);
      if (dx * dx + dy * dy <= radius * radius) pixel(pixels, size, x, y, [76, 96, 220, 255]);
    }
  }
  const pane = [244, 247, 255, 255];
  const accent = [153, 174, 255, 255];
  const pad = Math.max(3, Math.round(size * 0.24));
  const mid = Math.floor(size / 2);
  const top = Math.floor(size * 0.28);
  const bottom = Math.ceil(size * 0.72);
  const leftEnd = mid - Math.max(1, Math.round(size * 0.045));
  const rightStart = mid + Math.max(1, Math.round(size * 0.045));
  for (let y = top; y < bottom; y += 1) {
    for (let x = pad; x < leftEnd; x += 1) pixel(pixels, size, x, y, pane);
    for (let x = rightStart; x < size - pad; x += 1) pixel(pixels, size, x, y, accent);
  }
  const splitWidth = Math.max(1, Math.round(size * 0.04));
  for (let y = Math.floor(size * 0.22); y < Math.ceil(size * 0.78); y += 1) {
    for (let x = mid - splitWidth; x <= mid + splitWidth; x += 1) pixel(pixels, size, x, y, [255, 255, 255, 255]);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const scanlines = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    scanlines[row] = 0;
    Buffer.from(pixels.buffer, y * size * 4, size * 4).copy(scanlines, row + 1);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(scanlines)),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(iconDirectory, `icon-${size}.png`), createIcon(size));
}
console.log("Generated icons at 16, 32, 48, and 128 pixels in icons/.");
