// Draws every Tally icon from one design, the favicon: a bundle of five tally marks in Gruvbox ink
// on the night background. The PNGs are rasterized from the same paths that write icon.svg, so the
// installed app icon is the favicon. No image dependency: each pixel's coverage comes from its
// distance to the shape, which also anti-aliases the edges.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const VIEW = 512;
const CORNER = 96;
const STROKE = 32;
const BG = [40, 40, 40];
const INK = [251, 241, 199];
// Four strokes and the slash, in icon.svg units. Their far ends reach 184 units (36% of the
// width) from the centre, inside the 40% safe-zone circle a launcher may mask a maskable icon to,
// so the full-bleed icons keep the favicon's scale and nothing gets cropped.
const MARKS = [
  [158, 120, 158, 392],
  [222, 120, 222, 392],
  [290, 120, 290, 392],
  [354, 120, 354, 392],
  [110, 330, 402, 182],
];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const toSegment = (x, y, [x1, y1, x2, y2]) => {
  const t = clamp01(
    ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2),
  );
  return Math.hypot(x - (x1 + t * (x2 - x1)), y - (y1 + t * (y2 - y1)));
};
// Signed distance to the rounded square the favicon draws, negative inside.
const toRoundedSquare = (x, y) => {
  const inner = VIEW / 2 - CORNER;
  const qx = Math.abs(x - VIEW / 2) - inner;
  const qy = Math.abs(y - VIEW / 2) - inner;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - CORNER;
};

// fullBleed fills the whole square with the background: maskable icons need it, and iOS paints
// transparent apple-touch-icon pixels black. Otherwise the corners stay clear like the favicon's.
function png(size, { fullBleed }) {
  const unit = VIEW / size;
  const px = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    px[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const vx = (x + 0.5) * unit;
      const vy = (y + 0.5) * unit;
      const ink = Math.max(
        ...MARKS.map((s) => clamp01((STROKE / 2 - toSegment(vx, vy, s)) / unit + 0.5)),
      );
      const alpha = fullBleed ? 1 : clamp01(0.5 - toRoundedSquare(vx, vy) / unit);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      px.set(
        [...BG.map((bg, i) => Math.round(bg + (INK[i] - bg) * ink)), Math.round(alpha * 255)],
        o,
      );
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(px)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const hex = (rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
const paths = MARKS.map(
  ([x1, y1, x2, y2]) => `M${x1} ${y1}${x1 === x2 ? `v${y2 - y1}` : `L${x2} ${y2}`}`,
).join("");
writeFileSync(
  "public/icon.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW} ${VIEW}"><rect width="${VIEW}" height="${VIEW}" rx="${CORNER}" fill="${hex(BG)}"/><g fill="none" stroke="${hex(INK)}" stroke-width="${STROKE}" stroke-linecap="round"><path d="${paths}"/></g></svg>\n`,
);
writeFileSync("public/icon-192.png", png(192, { fullBleed: false }));
writeFileSync("public/icon-512.png", png(512, { fullBleed: false }));
writeFileSync("public/icon-maskable-192.png", png(192, { fullBleed: true }));
writeFileSync("public/icon-maskable-512.png", png(512, { fullBleed: true }));
writeFileSync("public/apple-touch-icon.png", png(180, { fullBleed: true }));
writeFileSync("extension/icon-192.png", png(192, { fullBleed: false }));
