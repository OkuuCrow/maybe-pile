// Generates every Maybe Pile icon from ONE master definition (the SHAPES table below):
//   build/icon.png               1024px (Windows .ico / macOS .icns are derived from it by electron-builder)
//   build/icons/<N>x<N>.png      16 24 32 48 64 96 128 256 512 1024 (Linux hicolor set, rendered per size)
//   build/maybe-pile.svg         scalable vector version (hicolor/scalable)
// Original artwork (no third-party assets): a square tile with three stacked "pile" bars.
// Each PNG is rendered directly at its size with 1px anti-aliasing (no blurry downscaling),
// on a transparent background. Run: npm run icons
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const identity = JSON.parse(
  readFileSync(new URL('../src/shared/app-identity.json', import.meta.url), 'utf8'),
);

/** Master geometry on a 1024 canvas: centre, half-size, corner radius, colour. */
export const SHAPES = [
  { cx: 512, cy: 512, hw: 440, hh: 440, r: 200, rgb: [47, 79, 191] },
  { cx: 512, cy: 700, hw: 300, hh: 70, r: 40, rgb: [246, 245, 242] },
  { cx: 500, cy: 535, hw: 250, hh: 62, r: 36, rgb: [246, 245, 242] },
  { cx: 525, cy: 385, hw: 180, hh: 56, r: 32, rgb: [246, 245, 242] },
];

const CRC_TABLE = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let crc = 0xffffffff;
  for (const b of buf) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

export function renderPng(size) {
  const px = new Float64Array(size * size * 4);
  const S = size / 1024;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      for (const s of SHAPES) {
        const d = sdRoundRect(x + 0.5, y + 0.5, s.cx * S, s.cy * S, s.hw * S, s.hh * S, s.r * S);
        const a = Math.max(0, Math.min(1, 0.5 - d));
        if (a <= 0) continue;
        const o = px[i + 3];
        const outA = a + o * (1 - a);
        for (let k = 0; k < 3; k++)
          px[i + k] = outA === 0 ? 0 : (s.rgb[k] * a + px[i + k] * o * (1 - a)) / outA;
        px[i + 3] = outA;
      }
    }
  }
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const o = row + 1 + x * 4;
      raw[o] = Math.round(px[i]);
      raw[o + 1] = Math.round(px[i + 1]);
      raw[o + 2] = Math.round(px[i + 2]);
      raw[o + 3] = Math.round(px[i + 3] * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function renderSvg() {
  const hex = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  const rects = SHAPES.map(
    (s) =>
      `  <rect x="${s.cx - s.hw}" y="${s.cy - s.hh}" width="${s.hw * 2}" height="${s.hh * 2}" rx="${s.r}" fill="${hex(s.rgb)}"/>`,
  ).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <title>${identity.productName}</title>
${rects}
</svg>
`;
}

const isMain =
  process.argv[1] &&
  new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).pathname.endsWith('generate-icons.mjs');
if (isMain) {
  mkdirSync('build/icons', { recursive: true });
  const sizes = [...identity.iconSizes, 1024];
  for (const n of sizes) {
    const png = renderPng(n);
    writeFileSync(`build/icons/${n}x${n}.png`, png);
    console.log(`build/icons/${n}x${n}.png (${png.length} bytes)`);
  }
  writeFileSync('build/icon.png', renderPng(1024));
  writeFileSync(`build/${identity.id}.svg`, renderSvg());
  console.log(`build/icon.png and build/${identity.id}.svg written`);
}
