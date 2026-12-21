// One-off icon generator (dependency-free). Run: node scripts/make-icons.mjs
// Draws a calm rounded square in the primary colour with a ring-and-dot mark,
// anti-aliased by 4x4 supersampling, and writes PNGs plus icon.svg to public/icons/.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

// --primary: oklch(0.52 0.095 215) -> sRGB
function oklchToHex(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180), b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  const enc = (x) => Math.round(255 * Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)));
  return lin.map(enc);
}
const BG = oklchToHex(0.52, 0.095, 215);
const FG = [250, 252, 253];
export const PRIMARY_HEX = "#" + BG.map((n) => n.toString(16).padStart(2, "0")).join("");

// Geometry in unit square coordinates.
const RING_OUT = 0.27, RING_IN = 0.18, DOT = 0.075, CORNER = 0.22;

function sample(x, y, maskable) {
  // returns [r,g,b,a] 0..1 alpha coverage for one sub-sample
  if (!maskable) {
    const dx = Math.max(Math.abs(x - 0.5) - (0.5 - CORNER), 0), dy = Math.max(Math.abs(y - 0.5) - (0.5 - CORNER), 0);
    if (Math.hypot(dx, dy) > CORNER) return null;
  }
  const d = Math.hypot(x - 0.5, y - 0.5);
  if ((d <= RING_OUT && d >= RING_IN) || d <= DOT) return FG;
  return BG;
}

function png(size, maskable) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const N = 4;
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < N; sy++) for (let sx = 0; sx < N; sx++) {
        const c = sample((px + (sx + 0.5) / N) / size, (py + (sy + 0.5) / N) / size, maskable);
        if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
      }
      const o = py * (size * 4 + 1) + 1 + px * 4;
      if (a) { raw[o] = Math.round(r / a); raw[o + 1] = Math.round(g / a); raw[o + 2] = Math.round(b / a); }
      raw[o + 3] = Math.round((255 * a) / (N * N));
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const byte of buf) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const t = Buffer.from(type), len = Buffer.alloc(4), sum = Buffer.alloc(4);
    len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(Buffer.concat([t, data])));
    return Buffer.concat([len, t, data, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

const out = new URL("../public/icons/", import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("icon-192.png", out), png(192, false));
writeFileSync(new URL("icon-512.png", out), png(512, false));
writeFileSync(new URL("maskable-512.png", out), png(512, true));
const ringR = ((RING_OUT + RING_IN) / 2) * 512, ringW = (RING_OUT - RING_IN) * 512;
writeFileSync(new URL("icon.svg", out), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="${CORNER * 512}" fill="${PRIMARY_HEX}"/>
  <circle cx="256" cy="256" r="${ringR}" fill="none" stroke="#fafcfd" stroke-width="${ringW}"/>
  <circle cx="256" cy="256" r="${DOT * 512}" fill="#fafcfd"/>
</svg>
`);
console.log("primary", PRIMARY_HEX);
