const Y_R = 0.29889531;
const Y_G = 0.58662247;
const Y_B = 0.11448223;
function colorDelta(a, b, index) {
  const r1 = a[index];
  const g1 = a[index + 1];
  const b1 = a[index + 2];
  const r2 = b[index];
  const g2 = b[index + 1];
  const b2 = b[index + 2];
  const y = r1 * Y_R + g1 * Y_G + b1 * Y_B;
  const y2 = r2 * Y_R + g2 * Y_G + b2 * Y_B;
  const i = (r1 + r2) / 2;
  const cb = 0.5 * (r1 - y) / (1 - Y_B) - 0.5 * (r2 - y2) / (1 - Y_B);
  const cr = 0.5 * (r1 - y) / (1 - Y_R) - 0.5 * (r2 - y2) / (1 - Y_R);
  return ((2 + i / 256) * cr * cr * 256 * 256) +
    ((2 + (255 - i) / 256) * cb * cb * 256 * 256) +
    ((y - y2) * (y - y2));
}

function antialiased(image, x1, y1, width, height, other) {
  const index = (y1 * width + x1) * 4;
  const color = [image[index], image[index + 1], image[index + 2], image[index + 3]];
  let zeroes = 0;
  let matches = 0;
  let equalNeighbors = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (!dx && !dy) continue;
      const x = x1 + dx;
      const y = y1 + dy;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const neighbor = (y * width + x) * 4;
      let same = true;
      for (let channel = 0; channel < 4; channel += 1) {
        if (image[neighbor + channel] !== color[channel]) same = false;
      }
      if (same) {
        zeroes += 1;
        if (zeroes > 1) return false;
      }
      const otherIndex = (y * width + x) * 4;
      let equalOther = true;
      for (let channel = 0; channel < 4; channel += 1) {
        if (image[neighbor + channel] !== other[otherIndex + channel]) equalOther = false;
      }
      if (equalOther) {
        matches += 1;
        if (matches > 1) return true;
      }
      if (dx && dy) {
        const horizontal = (y1 * width + x) * 4;
        const vertical = (y * width + x1) * 4;
        let equalDiagonal = true;
        for (let channel = 0; channel < 4; channel += 1) {
          if (image[horizontal + channel] !== image[vertical + channel]) equalDiagonal = false;
        }
        if (equalDiagonal) equalNeighbors += 1;
      }
    }
  }
  return equalNeighbors > 2;
}

export default function pixelmatch(img1, img2, output, width, height, options = {}) {
  if (img1.length !== img2.length || img1.length !== width * height * 4) {
    throw new Error("Image data sizes do not match the specified dimensions.");
  }
  const threshold = options.threshold === undefined ? 0.1 : options.threshold;
  const maxDelta = 35215 * threshold * threshold;
  const includeAA = Boolean(options.includeAA);
  const diffColor = options.diffColor || [255, 58, 82];
  const aaColor = options.aaColor || [255, 179, 71];
  let changed = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const delta = colorDelta(img1, img2, index);
      if (delta > maxDelta) {
        const isAA = !includeAA &&
          (antialiased(img1, x, y, width, height, img2) || antialiased(img2, x, y, width, height, img1));
        if (isAA) {
          output[index] = aaColor[0];
          output[index + 1] = aaColor[1];
          output[index + 2] = aaColor[2];
          output[index + 3] = 220;
        } else {
          output[index] = diffColor[0];
          output[index + 1] = diffColor[1];
          output[index + 2] = diffColor[2];
          output[index + 3] = 255;
          changed += 1;
        }
      } else {
        const alpha = 0.1;
        output[index] = img1[index] * (1 - alpha) + 255 * alpha;
        output[index + 1] = img1[index + 1] * (1 - alpha) + 255 * alpha;
        output[index + 2] = img1[index + 2] * (1 - alpha) + 255 * alpha;
        output[index + 3] = 255;
      }
    }
  }
  return changed;
}
