// Rasterizes the app icon (accent tile, white ring, check) to PNG with no image dependency.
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

function png(size, { maskable }) {
  const bg = [79, 70, 229];
  const scale = maskable ? 0.62 : 0.8; // maskable icons keep the mark inside the safe zone
  const px = Buffer.alloc(size * (size * 4 + 1));
  const c = size / 2;
  const R = (size / 2) * scale * 0.9;
  const w = size * 0.05;
  const segs = [
    [c - R * 0.38, c + R * 0.02, c - R * 0.08, c + R * 0.34],
    [c - R * 0.08, c + R * 0.34, c + R * 0.42, c - R * 0.3],
  ];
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
      const ring = Math.abs(Math.hypot(x - c, y - c) - R) < w / 2;
      const check = segs.some((s) => dist(x, y, s) < w / 2);
      const [r, g, b] = ring || check ? [255, 255, 255] : bg;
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
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="#4f46e5"/><circle cx="256" cy="256" r="164" fill="none" stroke="#fff" stroke-width="26"/><path d="M190 262l48 56 90-110" fill="none" stroke="#fff" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/></svg>\n`,
);
