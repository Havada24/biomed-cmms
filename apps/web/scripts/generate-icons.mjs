// Genera los iconos PWA (PNG) sin dependencias: rounded-square slate-900,
// corazón esmeralda y línea de pulso blanca. Se commitean en public/icons/.
// Uso: node scripts/generate-icons.mjs  →  escribe public/icons/icon-{192,512}.png
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// ── Encoder PNG mínimo (RGBA, 8 bits) ────────────────────────────────────
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filtro none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// ── Geometría ────────────────────────────────────────────────────────────
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const qx = ax + t * dx, qy = ay + t * dy;
  return Math.hypot(px - qx, py - qy);
}

function inRoundedRect(x, y, S, R) {
  if (x < R && y < R) return Math.hypot(x - R, y - R) <= R;
  if (x > S - R && y < R) return Math.hypot(x - (S - R), y - R) <= R;
  if (x < R && y > S - R) return Math.hypot(x - R, y - (S - R)) <= R;
  if (x > S - R && y > S - R) return Math.hypot(x - (S - R), y - (S - R)) <= R;
  return true;
}

function inHeart(x, y, S) {
  const scale = S * 0.16;
  const cx = S / 2, cy = S * 0.53;
  const nx = (x - cx) / scale, ny = (cy - y) / scale; // y invertida para el corazón clásico
  return Math.pow(nx * nx + ny * ny - 1, 3) - nx * nx * ny * ny * ny <= 0;
}

const PULSE = (S) => [
  [S * 0.10, S * 0.52], [S * 0.24, S * 0.52], [S * 0.30, S * 0.34], [S * 0.36, S * 0.55],
  [S * 0.44, S * 0.30], [S * 0.50, S * 0.52], [S * 0.90, S * 0.52],
];

function onPulse(x, y, S) {
  const w = S * 0.035;
  const pts = PULSE(S);
  for (let i = 0; i < pts.length - 1; i++) {
    if (distToSegment(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= w / 2) return true;
  }
  return false;
}

// ── Render ───────────────────────────────────────────────────────────────
const BG = [15, 23, 42]; // slate-900
const HEART = [52, 211, 153]; // emerald-400
const PULSE_C = [255, 255, 255];

function render(size) {
  const R = size * 0.22;
  const rgba = Buffer.alloc(size * size * 4);
  const SS = 2; // supersampling 2x2
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = px + (sx + 0.5) / SS;
          const y = py + (sy + 0.5) / SS;
          if (!inRoundedRect(x, y, size, R)) continue;
          a++;
          let [cr, cg, cb] = BG;
          if (inHeart(x, y, size)) [cr, cg, cb] = onPulse(x, y, size) ? PULSE_C : HEART;
          else if (onPulse(x, y, size)) [cr, cg, cb] = PULSE_C;
          r += cr; g += cg; b += cb;
        }
      }
      const o = (py * size + px) * 4;
      if (a === 0) {
        rgba[o + 3] = 0;
      } else {
        const n = SS * SS;
        rgba[o] = Math.round(r / a);
        rgba[o + 1] = Math.round(g / a);
        rgba[o + 2] = Math.round(b / a);
        rgba[o + 3] = Math.round((a / n) * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

const OUT = join(ROOT, "public", "icons");
mkdirSync(OUT, { recursive: true });
for (const size of [512, 192]) {
  const file = join(OUT, `icon-${size}.png`);
  writeFileSync(file, render(size));
  console.log(`✓ ${file}`);
}