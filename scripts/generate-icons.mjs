/**
 * NetBorder — круглые иконки для панели Chrome (16/32/48/128)
 */
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '../public/icons');
mkdirSync(outDir, { recursive: true });

const C = {
  B: [26, 26, 27, 255],
  G: [0, 170, 85, 255],
  O: [255, 78, 0, 255],
  W: [255, 255, 255, 255],
  D: [50, 30, 22, 255],
  A: [255, 45, 0, 255],
  LED_G: [0, 204, 102, 255],
  LED_O: [255, 78, 0, 255],
  LED_N: [100, 100, 104, 255],
};

const MASTER = 512;

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function blend(a, b, t) {
  const u = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function distSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function lineMask(u, v, x1, y1, x2, y2, hw, aa) {
  const d = distSeg(u, v, x1, y1, x2, y2);
  return 1 - smoothstep(hw, hw + aa, d);
}

function circleMask(x, y, size, inset = 0) {
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const r = size / 2 - inset - 0.5;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function setPx(buf, size, x, y, c) {
  if (x < 0 || y < 0 || x >= size || y >= size) return;
  if (!circleMask(x, y, size, 0)) return;
  const oi = y * (size * 4 + 1) + 1 + x * 4;
  buf[oi] = c[0];
  buf[oi + 1] = c[1];
  buf[oi + 2] = c[2];
  buf[oi + 3] = c[3];
}

function drawThickLine(buf, size, x1, y1, x2, y2, w, c) {
  const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(x1 + (x2 - x1) * t);
    const y = Math.round(y1 + (y2 - y1) * t);
    for (let dy = -w; dy <= w; dy++) {
      for (let dx = -w; dx <= w; dx++) {
        if (dx * dx + dy * dy <= w * w + 0.5) setPx(buf, size, x + dx, y + dy, c);
      }
    }
  }
}

/** LED на дуге круга (справа-снизу) */
function drawStatusLed(buf, size, ledColor) {
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const r = Math.max(2, Math.round(size * 0.18));
  const orbit = size / 2 - r - 1;
  const lx = Math.round(cx + orbit * 0.72);
  const ly = Math.round(cy + orbit * 0.72);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!circleMask(x, y, size, 0)) continue;
      const d2 = (x - lx) ** 2 + (y - ly) ** 2;
      if (d2 <= r * r) setPx(buf, size, x, y, ledColor);
      else if (d2 <= (r + 1) ** 2) setPx(buf, size, x, y, C.W);
    }
  }
}

/** Круглая пиктограмма: зоны + N + граница + LED */
function drawPixelIcon(size, variant = 'neutral') {
  const buf = Buffer.alloc((size * 4 + 1) * size);
  const outside = variant === 'alert' ? C.A : C.D;
  const border = variant === 'alert' ? C.A : C.O;
  const inset = size <= 32 ? 0 : Math.max(1, Math.round(size * 0.03));
  const inner = size - inset * 2;
  const borderX = inset + Math.floor(inner * 0.52);
  const stroke = Math.max(1, Math.round(size * 0.09));

  for (let y = 0; y < size; y++) {
    buf[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const oi = y * (size * 4 + 1) + 1 + x * 4;
      buf[oi] = 0;
      buf[oi + 1] = 0;
      buf[oi + 2] = 0;
      buf[oi + 3] = 0;
    }
  }

  for (let y = inset; y < size - inset; y++) {
    for (let x = inset; x < size - inset; x++) {
      if (!circleMask(x, y, size, 0)) continue;
      if (x < borderX) setPx(buf, size, x, y, C.G);
      else if (x > borderX) setPx(buf, size, x, y, outside);
      else setPx(buf, size, x, y, border);
    }
  }

  const left = inset + Math.round(inner * 0.14);
  const right = inset + Math.round(inner * 0.78);
  const top = inset + Math.round(inner * 0.14);
  const bot = size - inset - Math.round(inner * 0.14) - 1;
  const midY = inset + Math.round(inner * 0.56);

  drawThickLine(buf, size, left, top, left, bot, stroke, C.W);
  drawThickLine(buf, size, right, top, right, bot, stroke, C.W);
  drawThickLine(buf, size, left, top, right, bot, stroke, C.W);
  drawThickLine(buf, size, inset + 1, midY, size - inset - 2, midY, Math.max(0, stroke - 1), border);

  const led =
    variant === 'domestic'
      ? C.LED_G
      : variant === 'foreign' || variant === 'alert'
        ? C.LED_O
        : C.LED_N;
  drawStatusLed(buf, size, led);
  applyCircleAlpha(buf, size);

  return buf;
}

/** Прозрачные углы + мягкий край круга */
function applyCircleAlpha(buf, size) {
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const R = size / 2 - 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const oi = y * (size * 4 + 1) + 1 + x * 4;
      const d = Math.hypot(x - cx, y - cy);
      if (d > R + 0.8) {
        buf[oi + 3] = 0;
      } else if (d > R - 0.8) {
        const t = Math.max(0, Math.min(1, (R + 0.8 - d) / 1.6));
        buf[oi + 3] = Math.round(buf[oi + 3] * t);
      }
    }
  }
}

function upscale2x(src16) {
  const raw = Buffer.alloc((32 * 4 + 1) * 32);
  for (let y = 0; y < 32; y++) {
    raw[y * (32 * 4 + 1)] = 0;
    for (let x = 0; x < 32; x++) {
      const sx = Math.floor(x / 2);
      const sy = Math.floor(y / 2);
      const si = sy * (16 * 4 + 1) + 1 + sx * 4;
      const oi = y * (32 * 4 + 1) + 1 + x * 4;
      raw[oi] = src16[si];
      raw[oi + 1] = src16[si + 1];
      raw[oi + 2] = src16[si + 2];
      raw[oi + 3] = src16[si + 3];
    }
  }
  return raw;
}

function renderMaster(variant = 'normal') {
  const S = MASTER;
  const rgba = new Float32Array(S * S * 4);
  const danger = variant === 'alert' ? [255, 45, 0] : [255, 78, 0];
  const cx = 0.5;
  const cy = 0.5;
  const r = 0.49;
  const borderX = 0.52;
  const aa = 1.8 / S;

  const nLeft = cx - r * 0.32;
  const nRight = cx + r * 0.28;
  const nTop = cy - r * 0.36;
  const nBot = cy + r * 0.34;
  const hY = cy + r * 0.1;

  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S;
      const v = (py + 0.5) / S;
      const i = (py * S + px) * 4;
      const dx = u - cx;
      const dy = v - cy;
      const dist = Math.hypot(dx / r, dy / r);
      const circle = 1 - smoothstep(0.98, 1.02 + aa * 40, dist);
      if (circle < 0.01) {
        rgba[i + 3] = 0;
        continue;
      }

      let col = u < borderX ? [0, 153, 76] : [48, 28, 20];
      col = blend([26, 26, 27], col, 0.92);

      const vLine = lineMask(u, v, borderX, cy - r * 0.88, borderX, cy + r * 0.88, 0.024, aa * 2);
      if (vLine > 0) col = blend(col, danger, vLine);

      const hLine = lineMask(u, v, cx - r * 0.78, hY, cx + r * 0.78, hY, 0.02, aa * 2);
      if (hLine > 0) col = blend(col, danger, hLine * 0.75);

      const nS = 0.088;
      const nMask = Math.max(
        lineMask(u, v, nLeft, nTop, nLeft, nBot, nS, aa * 1.5),
        lineMask(u, v, nRight, nTop, nRight, nBot, nS, aa * 1.5),
        lineMask(u, v, nLeft, nTop, nRight, nBot, nS, aa * 1.5)
      );
      if (nMask > 0) col = blend(col, [255, 255, 255], nMask);

      rgba[i] = col[0] * circle;
      rgba[i + 1] = col[1] * circle;
      rgba[i + 2] = col[2] * circle;
      rgba[i + 3] = circle * 255;
    }
  }
  return rgba;
}

function downscaleBox(src, S, size) {
  const out = Buffer.alloc((size * 4 + 1) * size);
  const scale = S / size;
  for (let y = 0; y < size; y++) {
    out[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      const x0 = Math.floor(x * scale);
      const y0 = Math.floor(y * scale);
      const x1 = Math.min(S, Math.floor((x + 1) * scale));
      const y1 = Math.min(S, Math.floor((y + 1) * scale));
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * S + sx) * 4;
          r += src[i];
          g += src[i + 1];
          b += src[i + 2];
          a += src[i + 3];
          n++;
        }
      }
      const oi = y * (size * 4 + 1) + 1 + x * 4;
      out[oi] = Math.round(r / n);
      out[oi + 1] = Math.round(g / n);
      out[oi + 2] = Math.round(b / n);
      out[oi + 3] = a / n < 16 ? 0 : Math.round(a / n);
    }
  }
  return out;
}

function rawToPng(raw, width, height) {
  if (width !== height) throw new Error(`Icon must be square, got ${width}x${height}`);
  const compressed = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function writePair(name, variant) {
  const i16 = drawPixelIcon(16, variant);
  const i32 = upscale2x(i16);
  writeFileSync(join(outDir, `icon-${name}-16.png`), rawToPng(i16, 16, 16));
  writeFileSync(join(outDir, `icon-${name}-32.png`), rawToPng(i32, 32, 32));
}

writePair('domestic', 'domestic');
writePair('foreign', 'foreign');
writePair('neutral', 'neutral');
writePair('alert', 'alert');

const neutral16 = drawPixelIcon(16, 'neutral');
writeFileSync(join(outDir, 'icon-16.png'), rawToPng(neutral16, 16, 16));
writeFileSync(join(outDir, 'icon-32.png'), rawToPng(upscale2x(neutral16), 32, 32));
writeFileSync(join(outDir, 'icon-alert-16.png'), rawToPng(drawPixelIcon(16, 'alert'), 16, 16));
writeFileSync(join(outDir, 'icon-alert-32.png'), rawToPng(upscale2x(drawPixelIcon(16, 'alert')), 32, 32));

const masterNormal = renderMaster('normal');
const masterAlert = renderMaster('alert');
for (const size of [48, 128]) {
  writeFileSync(
    join(outDir, `icon-${size}.png`),
    rawToPng(downscaleBox(masterNormal, MASTER, size), size, size)
  );
}
writeFileSync(
  join(outDir, 'icon-alert-48.png'),
  rawToPng(downscaleBox(masterAlert, MASTER, 48), 48, 48)
);

console.log('NetBorder icons: circle + green/orange LED');
