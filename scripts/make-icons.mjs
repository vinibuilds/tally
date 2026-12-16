// Rasterizes the app icon (one bundle of five tally marks in Gruvbox ink on the night background) to PNG with no image dependency.
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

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

const BG = [40, 40, 40];
const INK = [251, 241, 199];

function png(size, { maskable }) {
  const scale = maskable ? 0.62 : 0.8; // maskable icons keep the mark inside the safe zone
  const px = Buffer.alloc(size * (size * 4 + 1));
  const c = size / 2;
  const half = (size / 2) * scale * 0.78;
  const w = size * 0.062;
  const stroke = (i) => [
    c - half * 0.75 + i * half * 0.5,
    c - half,
    c - half * 0.75 + i * half * 0.5,
    c + half,
  ];
  const segs = [0, 1, 2, 3].map(stroke);
  segs.push([c - half * 1.05, c + half * 0.62, c + half * 1.05, c - half * 0.62]);
  const dist = (x, y, [x1, y1, x2, y2]) => {
    const t = Math.max(
      0,
      Math.min(
        1,
        ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2),
      ),
    );
    return Math.hypot(x - (x1 + t * (x2 - x1)), y - (y1 + t * (y2 - y1)));
  };
  for (let y = 0; y < size; y++) {
    px[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const mark = segs.some((s) => dist(x, y, s) < w / 2);
      const [r, g, b] = mark ? INK : BG;
      const o = y * (size * 4 + 1) + 1 + x * 4;
      px.set([r, g, b, 255], o);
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

writeFileSync("public/icon-192.png", png(192, { maskable: false }));
writeFileSync("public/icon-512.png", png(512, { maskable: false }));
writeFileSync("public/icon-maskable-512.png", png(512, { maskable: true }));
writeFileSync(
  "public/icon.svg",
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#282828"/><g fill="none" stroke="#fbf1c7" stroke-width="32" stroke-linecap="round"><path d="M158 120v272M222 120v272M290 120v272M354 120v272M110 330L402 182"/></g></svg>\n`,
);
