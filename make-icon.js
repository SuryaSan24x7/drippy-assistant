const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const assetsDir = path.join(__dirname, 'assets');
if (!fs.existsSync(assetsDir)) fs.mkdirSync(assetsDir);

// 256x256 RGBA BMP wrapped in a valid Windows .ICO container
const size = 256;
const pixels = Buffer.alloc(size * size * 4);

for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    // Flip Y for BMP bottom-up pixel order
    const py = size - 1 - y;
    const nx = (x - size / 2) / (size * 0.36);
    const ny = (py - size * 0.58) / (size * 0.36);

    let inside = false;
    if (ny >= 0) {
      inside = nx * nx + ny * ny <= 1.0;
    } else if (ny >= -1.35) {
      const widthAtY = Math.pow(1 + ny / 1.35, 1.35);
      inside = Math.abs(nx) <= widthAtY;
    }

    const idx = (y * size + x) * 4;
    if (inside) {
      const dist = Math.sqrt((nx + 0.3) ** 2 + (ny + 0.1) ** 2);
      const highlight = Math.exp(-dist * dist * 6) * 140;
      const r = Math.min(255, Math.round(35 + highlight));
      const g = Math.min(255, Math.round(135 + highlight * 0.85));
      const b = Math.min(255, Math.round(240 + highlight * 0.2));

      pixels[idx + 0] = b;   // Blue
      pixels[idx + 1] = g;   // Green
      pixels[idx + 2] = r;   // Red
      pixels[idx + 3] = 255; // Alpha
    } else {
      pixels[idx + 3] = 0;   // Transparent
    }
  }
}

const andMask = Buffer.alloc((size * size) / 8, 0);
const dibHeader = Buffer.alloc(40);
dibHeader.writeUInt32LE(40, 0);          // Header size
dibHeader.writeInt32LE(size, 4);         // Width (256)
dibHeader.writeInt32LE(size * 2, 8);     // Height (XOR + AND = 512)
dibHeader.writeUInt16LE(1, 12);          // Planes
dibHeader.writeUInt16LE(32, 14);         // 32-bit RGBA
dibHeader.writeUInt32LE(pixels.length + andMask.length, 20);

const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0); // Reserved
icoHeader.writeUInt16LE(1, 2); // Type: 1 = ICO
icoHeader.writeUInt16LE(1, 4); // Image count: 1

const dirEntry = Buffer.alloc(16);
dirEntry.writeUInt8(0, 0);     // Width: 0 means 256px in ICO format
dirEntry.writeUInt8(0, 1);     // Height: 0 means 256px in ICO format
dirEntry.writeUInt8(0, 2);     // Color palette
dirEntry.writeUInt8(0, 3);     // Reserved
dirEntry.writeUInt16LE(1, 4);  // Color planes
dirEntry.writeUInt16LE(32, 6); // Bits per pixel
const imageSize = dibHeader.length + pixels.length + andMask.length;
dirEntry.writeUInt32LE(imageSize, 8);
dirEntry.writeUInt32LE(22, 12); // Offset

const icoBuffer = Buffer.concat([icoHeader, dirEntry, dibHeader, pixels, andMask]);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), icoBuffer);
console.log('Created 256x256 assets/icon.ico successfully!');

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type);
  const crcInput = Buffer.concat([typeBuffer, data]);
  let crc = 0xffffffff;
  for (const byte of crcInput) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc, 0);
  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

const FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100']
};

function createPng(width, height, fileName, options) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  const unit = Math.min(width, height);
  const centerX = width / 2;
  const poster = height > width;
  const titleY = poster ? height * 0.68 : height * 0.78;
  const dropTop = poster ? height * 0.205 : height * 0.075;
  const dropHeight = unit * (poster ? 0.77 : 0.69);
  const darkBlue = [10, 48, 108];

  for (let y = 0; y < height; y++) {
    const rowOffset = y * (width * 4 + 1);
    raw[rowOffset] = 0;
    const vertical = y / height;
    for (let x = 0; x < width; x++) {
      const px = rowOffset + 1 + x * 4;
      const glowX = (x - centerX) / unit;
      const glowY = (y - (dropTop + dropHeight * 0.48)) / unit;
      const glow = Math.max(0, 1 - Math.sqrt(glowX * glowX + glowY * glowY) / 0.8) * 28;
      raw[px] = Math.min(255, Math.round(224 * (1 - vertical) + 10 * vertical + glow));
      raw[px + 1] = Math.min(255, Math.round(249 * (1 - vertical) + 105 * vertical + glow));
      raw[px + 2] = Math.min(255, Math.round(255 * (1 - vertical) + 205 * vertical + glow));
      raw[px + 3] = 255;
    }
  }

  function plot(x, y, color, alpha) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return;
    const index = iy * (width * 4 + 1) + 1 + ix * 4;
    for (let channel = 0; channel < 3; channel++) {
      raw[index + channel] = Math.round(raw[index + channel] * (1 - alpha) + color[channel] * alpha);
    }
  }

  function ellipse(cx, cy, rx, ry, color, alpha) {
    const left = Math.max(0, Math.floor(cx - rx - 1));
    const right = Math.min(width - 1, Math.ceil(cx + rx + 1));
    const top = Math.max(0, Math.floor(cy - ry - 1));
    const bottom = Math.min(height - 1, Math.ceil(cy + ry + 1));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const distance = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
        const coverage = Math.min(1, Math.max(0, (1 - distance) * Math.min(rx, ry) + 0.5));
        if (coverage > 0) plot(x, y, color, alpha * coverage);
      }
    }
  }

  function line(x1, y1, x2, y2, thickness, color) {
    const minX = Math.max(0, Math.floor(Math.min(x1, x2) - thickness));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(x1, x2) + thickness));
    const minY = Math.max(0, Math.floor(Math.min(y1, y2) - thickness));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(y1, y2) + thickness));
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lengthSquared = dx * dx + dy * dy || 1;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / lengthSquared));
        const distance = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
        if (distance <= thickness) plot(x, y, color, Math.min(1, thickness - distance + 0.5));
      }
    }
  }

  function writeText(text, y, cellSize, color) {
    const characterWidth = cellSize * 6;
    const startX = centerX - (text.length * characterWidth - cellSize) / 2;
    for (let i = 0; i < text.length; i++) {
      const glyph = FONT[text[i]];
      if (!glyph) continue;
      for (let row = 0; row < glyph.length; row++) {
        for (let column = 0; column < glyph[row].length; column++) {
          if (glyph[row][column] === '1') {
            const x = startX + i * characterWidth + column * cellSize;
            const top = y + row * cellSize;
            for (let py = Math.floor(top); py < top + cellSize; py++) {
              for (let px = Math.floor(x); px < x + cellSize; px++) plot(px, py, color, 1);
            }
          }
        }
      }
    }
  }

  const pale = [255, 255, 255];
  const ink = [9, 54, 112];
  const accent = [91, 218, 249];
  const cx = centerX;
  const top = dropTop;
  const dropBase = top + dropHeight * 0.78;

  ellipse(cx - unit * 0.34, top + dropHeight * 0.32, unit * 0.085, unit * 0.085, pale, 0.30);
  ellipse(cx + unit * 0.35, top + dropHeight * 0.62, unit * 0.045, unit * 0.045, pale, 0.25);
  ellipse(cx - unit * 0.31, top + dropHeight * 0.76, unit * 0.025, unit * 0.025, pale, 0.55);

  line(cx - unit * 0.27, top + dropHeight * 0.54, cx - unit * 0.40, top + dropHeight * 0.48, unit * 0.012, darkBlue);
  line(cx - unit * 0.40, top + dropHeight * 0.48, cx - unit * 0.43, top + dropHeight * 0.39, unit * 0.012, darkBlue);
  line(cx + unit * 0.27, top + dropHeight * 0.54, cx + unit * 0.39, top + dropHeight * 0.42, unit * 0.012, darkBlue);
  line(cx + unit * 0.39, top + dropHeight * 0.42, cx + unit * 0.42, top + dropHeight * 0.32, unit * 0.012, darkBlue);
  ellipse(cx - unit * 0.43, top + dropHeight * 0.39, unit * 0.024, unit * 0.024, pale, 1);
  ellipse(cx + unit * 0.42, top + dropHeight * 0.32, unit * 0.024, unit * 0.024, pale, 1);

  for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, Math.ceil(dropBase)); y++) {
    const localY = (y - top) / unit;
    let halfWidth = 0;
    const peak = dropHeight * 0.40 / unit;
    const baseRadius = dropHeight * 0.34 / unit;
    if (localY >= 0 && localY <= peak) {
      halfWidth = baseRadius * Math.pow(localY / peak, 0.72);
    } else if (localY > peak) {
      const roundY = (localY - peak) / (dropHeight * 0.38 / unit);
      if (roundY <= 1) halfWidth = baseRadius * Math.sqrt(Math.max(0, 1 - roundY * roundY));
    }
    if (halfWidth <= 0) continue;

    const left = Math.max(0, Math.floor(cx - halfWidth * unit - 2));
    const right = Math.min(width - 1, Math.ceil(cx + halfWidth * unit + 2));
    const blend = Math.min(1, Math.max(0, localY / (dropHeight / unit)));
    const fill = [
      Math.round(112 * (1 - blend) + 27 * blend),
      Math.round(224 * (1 - blend) + 91 * blend),
      Math.round(250 * (1 - blend) + 190 * blend)
    ];
    for (let x = left; x <= right; x++) {
      const inside = Math.abs((x - cx) / unit) <= halfWidth;
      if (!inside) continue;
      const edge = Math.abs((x - cx) / unit) >= halfWidth - 0.003;
      plot(x, y, edge ? darkBlue : fill, 1);
    }
  }

  const eyeY = top + dropHeight * 0.51;
  for (const eyeX of [cx - unit * 0.12, cx + unit * 0.12]) {
    ellipse(eyeX, eyeY, unit * 0.052, unit * 0.066, darkBlue, 1);
    ellipse(eyeX, eyeY, unit * 0.045, unit * 0.058, pale, 1);
    ellipse(eyeX + unit * 0.004, eyeY + unit * 0.004, unit * 0.021, unit * 0.027, ink, 1);
    ellipse(eyeX - unit * 0.009, eyeY - unit * 0.016, unit * 0.009, unit * 0.009, pale, 1);
  }

  line(cx - unit * 0.19, eyeY - unit * 0.085, cx - unit * 0.10, eyeY - unit * 0.105, unit * 0.009, ink);
  line(cx + unit * 0.10, eyeY - unit * 0.105, cx + unit * 0.19, eyeY - unit * 0.085, unit * 0.009, ink);
  for (let step = 0; step < 20; step++) {
    const t1 = step / 20;
    const t2 = (step + 1) / 20;
    const x1 = cx - unit * 0.09 + unit * 0.18 * t1;
    const x2 = cx - unit * 0.09 + unit * 0.18 * t2;
    const y1 = top + dropHeight * (0.65 + 0.07 * Math.sin(Math.PI * t1));
    const y2 = top + dropHeight * (0.65 + 0.07 * Math.sin(Math.PI * t2));
    line(x1, y1, x2, y2, unit * 0.006, ink);
  }
  ellipse(cx - unit * 0.22, top + dropHeight * 0.63, unit * 0.027, unit * 0.014, accent, 0.65);
  ellipse(cx + unit * 0.22, top + dropHeight * 0.63, unit * 0.027, unit * 0.014, accent, 0.65);

  if (!options.icon) {
    if (poster) {
      writeText('DRIPPY', titleY, unit * 0.024, ink);
      writeText('WATER', titleY + unit * 0.19, unit * 0.012, pale);
      writeText('BREAK', titleY + unit * 0.28, unit * 0.012, pale);
    } else {
      writeText('DRIPPY', titleY, unit * 0.02, ink);
      writeText('WATER BREAK', titleY + unit * 0.14, unit * 0.009, pale);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
  fs.writeFileSync(path.join(assetsDir, fileName), png);
  console.log(`Created ${fileName} (${width}x${height})`);
}

createPng(44, 44, 'store-44x44.png', { icon: true });
createPng(50, 50, 'store-50x50.png', { icon: true });
createPng(71, 71, 'store-71x71.png', { icon: true });
createPng(150, 150, 'store-150x150.png', { icon: true });
createPng(300, 300, 'store-300x300.png', { icon: true });
createPng(310, 150, 'store-310x150.png', { icon: true });
createPng(720, 1080, 'store-poster-720x1080.png', { icon: false });
createPng(1440, 2160, 'store-poster-1440x2160.png', { icon: false });
createPng(1080, 1080, 'store-box-art-1080x1080.png', { icon: false });
createPng(2160, 2160, 'store-box-art-2160x2160.png', { icon: false });
console.log('Created Microsoft Store art successfully!');