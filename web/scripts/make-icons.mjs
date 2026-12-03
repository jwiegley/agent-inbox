// The app's icons (the design's 9.1 and E18), drawn from the look layer's mark
// (the look addendum's section 9: `mark` is the app icon's source). Run once
// by hand; the four files are committed under public/icons, and nothing draws
// them at build time. test/icons.test.ts holds the committed files to what
// this script draws, and MARK to the entry `mark` of src/ui/icons.ts.
//
// The drawing, for a size S, with k = 0.75 * S / 24 pixels to a unit of the
// icons' 24 by 24 grid:
//
// 1. A point (x, y) of the grid stands at the pixel point
//    (S / 2 + (x - 12) * k, S / 2 + (y - 14) * k): the mark's own middle,
//    (12, 14), is the image's.
// 2. The ground is flat over the whole square, and the image has no alpha
//    channel. GROUND and INK are the two page colours of
//    src/styles/tokens.css, `--bg` dark and light, which are the two the
//    index gives the browser's bar.
// 3. The mark is every point within 0.875 * k of MARK's path or of its line:
//    what a stroke 1.75 wide with round caps and round joins covers, which is
//    the stroke src/ui/Icon.tsx draws every icon with.
// 4. A pixel's colour is the ground mixed with the ink by its coverage: of
//    its sixteen sample points, a four by four grid with each at the middle
//    of its cell, the share that lie within the stroke; each channel rounded
//    to the nearest integer.
//
// The maskable icon is the same drawing: the mark lies wholly inside the
// middle 80% of the square, which is what a mask keeps.
//
// The file is a PNG of the plainest kind: the signature; IHDR (the size
// twice, bit depth 8, colour type 2, and three zeros); one IDAT, whose data
// is zlib's deflate of the rows, each with the filter byte 0 before it; IEND.
// Each chunk's CRC-32 is computed here. decodePng reads that kind and no
// other. A zlib of another version may deflate the same rows into other
// bytes, so two runs are compared by their pixels, as the test compares them.
//
// As a program: node scripts/make-icons.mjs, which writes the four files into
// public/icons and prints `drew 4 icons`.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";

// The mark's two shapes as points of the grid: the path `M4 10V18H20V10`, and the line from (8, 14) to (16, 14).
export const MARK = Object.freeze({
  /** @type {readonly (readonly [number, number])[]} */
  path: Object.freeze([[4, 10], [4, 18], [20, 18], [20, 10]]),
  /** @type {readonly (readonly [number, number])[]} */
  line: Object.freeze([[8, 14], [16, 14]]),
});

/** @type {readonly { readonly file: string, readonly size: number }[]} */
export const ICONS = Object.freeze([
  { file: "icon-192.png", size: 192 },
  { file: "icon-512.png", size: 512 },
  { file: "icon-maskable-512.png", size: 512 },
  { file: "apple-touch-icon.png", size: 180 },
]);

const GROUND = [21, 23, 26];     // #15171a
const INK = [245, 245, 242];     // #f5f5f2
const GRID = 24;                 // the icons' grid
const SHARE = 0.75;              // of the square's side, the grid's 24 units
const MIDDLE = [12, 14];         // the mark's own middle, on the grid
const HALF_STROKE = 1.75 / 2;    // on the grid
const SAMPLES = 4;               // a side of a pixel's grid of sample points

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const REFUSED = "not a PNG of this script's: ";

/**
 * The square of the distance from the point (px, py) to the segment from a to b.
 * @param {number} px
 * @param {number} py
 * @param {readonly [number, number]} a
 * @param {readonly [number, number]} b
 * @returns {number}
 */
function distanceSquared(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const along = Math.min(1, Math.max(0, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy)));
  const nx = a[0] + along * dx - px, ny = a[1] + along * dy - py;
  return nx * nx + ny * ny;
}

/**
 * The mark at one size: `size * size * 3` bytes, RGB, row by row from the top.
 * @param {number} size
 * @returns {Uint8Array}
 */
export function drawIcon(size) {
  if (!Number.isInteger(size) || size < 1) throw new Error("an icon's size is a whole number of pixels, not " + String(size));
  const k = SHARE * size / GRID;
  /** @type {(point: readonly [number, number]) => [number, number]} */
  const placed = ([x, y]) => [size / 2 + (x - MIDDLE[0]) * k, size / 2 + (y - MIDDLE[1]) * k];
  /** @type {[[number, number], [number, number]][]} */
  const segments = [];
  for (const shape of [MARK.path, MARK.line])
    for (let i = 1; i < shape.length; i++) segments.push([placed(shape[i - 1]), placed(shape[i])]);
  const reach = HALF_STROKE * k, reachSquared = reach * reach;
  // The rows and the columns that the stroke can touch: every pixel outside them is the ground.
  const xs = segments.flatMap(([a, b]) => [a[0], b[0]]), ys = segments.flatMap(([a, b]) => [a[1], b[1]]);
  const left = Math.floor(Math.min(...xs) - reach), right = Math.ceil(Math.max(...xs) + reach);
  const top = Math.floor(Math.min(...ys) - reach), bottom = Math.ceil(Math.max(...ys) + reach);

  const rgb = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let covered = 0;
      if (x >= left && x < right && y >= top && y < bottom) {
        for (let j = 0; j < SAMPLES; j++) {
          for (let i = 0; i < SAMPLES; i++) {
            const sx = x + (i + 0.5) / SAMPLES, sy = y + (j + 0.5) / SAMPLES;
            if (segments.some(([a, b]) => distanceSquared(sx, sy, a, b) <= reachSquared)) covered += 1;
          }
        }
      }
      const coverage = covered / (SAMPLES * SAMPLES);
      for (let channel = 0; channel < 3; channel++)
        rgb[(y * size + x) * 3 + channel] = Math.round(GROUND[channel] + (INK[channel] - GROUND[channel]) * coverage);
    }
  }
  return rgb;
}

// CRC-32 as PNG has it (ISO 3309): the table of one byte's remainders, made once.
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = (c & 1) === 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

/**
 * @param {Uint8Array} bytes
 * @returns {number}
 */
function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Four bytes, the most significant first.
 * @param {number} value
 * @returns {number[]}
 */
function uint32(value) {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

/**
 * @param {Uint8Array} bytes
 * @param {number} at
 * @returns {number}
 */
function readUint32(bytes, at) {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

/**
 * One chunk: the data's length, the name, the data, and the CRC-32 of the name and the data.
 * @param {string} name
 * @param {Uint8Array} data
 * @returns {Uint8Array}
 */
function chunk(name, data) {
  const body = new Uint8Array(4 + data.length);
  for (let i = 0; i < 4; i++) body[i] = name.charCodeAt(i);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  out.set(uint32(data.length), 0);
  out.set(body, 4);
  out.set(uint32(crc32(body)), 8 + data.length);
  return out;
}

/**
 * A square image of `size * size * 3` bytes of RGB as a PNG file.
 * @param {Uint8Array} rgb
 * @param {number} size
 * @returns {Uint8Array}
 */
export function encodePng(rgb, size) {
  if (!Number.isInteger(size) || size < 1 || rgb.length !== size * size * 3)
    throw new Error(String(rgb.length) + " bytes are not the pixels of a square of " + String(size));
  const row = 1 + size * 3;
  const rows = new Uint8Array(size * row);     // the filter byte before each row stays 0
  for (let y = 0; y < size; y++) rows.set(rgb.subarray(y * size * 3, (y + 1) * size * 3), y * row + 1);
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", Uint8Array.from([...uint32(size), ...uint32(size), 8, 2, 0, 0, 0])),
    chunk("IDAT", new Uint8Array(deflateSync(rows))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

/**
 * The size and the pixels of a PNG that encodePng wrote. Throws for anything
 * else: a PNG of another kind, however well formed, and a damaged file.
 * @param {Uint8Array} bytes
 * @returns {{ size: number, rgb: Uint8Array }}
 */
export function decodePng(bytes) {
  /** @type {(why: string) => never} */
  const refuse = (why) => {
    throw new Error(REFUSED + why);
  };
  if (bytes.length < SIGNATURE.length || SIGNATURE.some((byte, i) => bytes[i] !== byte)) refuse("no signature");
  let at = SIGNATURE.length;
  /** @type {(name: string) => Uint8Array} */
  const next = (name) => {
    if (at + 12 > bytes.length) refuse("no " + name + " chunk");
    const length = readUint32(bytes, at);
    if (at + 12 + length > bytes.length) refuse("a chunk longer than the file");
    const body = bytes.subarray(at + 4, at + 8 + length);
    if (String.fromCharCode(...body.subarray(0, 4)) !== name) refuse("no " + name + " chunk where one belongs");
    if (readUint32(bytes, at + 8 + length) !== crc32(body)) refuse("the checksum of " + name + " does not hold");
    at += 12 + length;
    return body.subarray(4);
  };
  const header = next("IHDR");
  if (header.length !== 13) refuse("a header of " + String(header.length) + " bytes");
  const size = readUint32(header, 0);
  if (size < 1 || readUint32(header, 4) !== size) refuse("not a square");
  if ([8, 2, 0, 0, 0].some((byte, i) => header[8 + i] !== byte)) refuse("not eight bits of RGB without alpha, as one pass");
  const data = next("IDAT");
  if (next("IEND").length !== 0) refuse("an end that holds something");
  if (at !== bytes.length) refuse("bytes after the end");
  const row = 1 + size * 3;
  /** @type {Uint8Array} */
  let rows;
  try {
    rows = inflateSync(data, { maxOutputLength: size * row + 1 });
  } catch {
    return refuse("data that zlib does not read, or more of it than the size holds");
  }
  if (rows.length !== size * row) refuse(String(rows.length) + " bytes of rows where the size holds " + String(size * row));
  const rgb = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) {
    if (rows[y * row] !== 0) refuse("a filtered row");
    rgb.set(rows.subarray(y * row + 1, (y + 1) * row), y * size * 3);
  }
  return { size, rgb };
}

const program = process.argv[1];
if (program !== undefined && realpathSync(program) === fileURLToPath(import.meta.url)) {
  const directory = fileURLToPath(new URL("../public/icons/", import.meta.url));
  mkdirSync(directory, { recursive: true });
  for (const { file, size } of ICONS) writeFileSync(directory + file, encodePng(drawIcon(size), size));
  console.log("drew " + String(ICONS.length) + " icons");
}
