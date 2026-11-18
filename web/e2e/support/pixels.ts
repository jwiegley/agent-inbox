// A picture's pixels, read in Node: what the engine drew, where no computed
// style says it. The two parts of a native control are the engine's own
// pseudo-elements, whose colours getComputedStyle does not give in every
// engine; a picture of the control does. This file is for Node only (the
// specs and their tests): it reads the PNG that Playwright's screenshot gives
// with Node's own zlib, and takes nothing of Playwright. It holds no
// arithmetic of colour: the ratio of two pixels is `ratioOf` of look.ts,
// given each as `rgbOf` writes it.
import { inflateSync } from "node:zlib";

// A pixel's red, green and blue, each 0 to 255.
export type Rgb = readonly [number, number, number];

// A picture: its size in pixels, and the pixel at a point given as two
// fractions of its width and its height, each from 0 up to 1.
export interface Picture { width: number; height: number; at: (x: number, y: number) => Rgb }

const SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// The predictor of PNG's fourth filter: of the three neighbours, the one nearest to left + up - upLeft.
function paeth(left: number, up: number, upLeft: number): number {
  const p = left + up - upLeft;
  const a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - upLeft);
  return a <= b && a <= c ? left : b <= c ? up : upLeft;
}

// The picture a PNG holds, of the kind a screenshot is: eight bits a
// channel, colour with or without alpha, not interlaced. Any other PNG is
// thrown on, and so is a file that is none. The alpha is not read: a
// screenshot is opaque.
export function readPng(png: Uint8Array): Picture {
  const bytes = Buffer.from(png);
  if (!SIGNATURE.every((byte, at) => bytes[at] === byte)) throw new Error("not a PNG");
  let width = 0, height = 0, channels = 0;
  const data: Buffer[] = [];
  for (let at = SIGNATURE.length; at + 8 <= bytes.length;) {
    const length = bytes.readUInt32BE(at), kind = bytes.toString("latin1", at + 4, at + 8), body = bytes.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colour, interlace] = [body[8], body[9], body[12]];
      channels = colour === 2 ? 3 : colour === 6 ? 4 : 0;
      if (depth !== 8 || channels === 0 || interlace !== 0) throw new Error("a PNG of a kind this helper does not read");
    } else if (kind === "IDAT") data.push(body);
    at += 12 + length;
  }
  if (width === 0 || height === 0) throw new Error("a PNG with no picture");
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)] ?? 0, from = y * (stride + 1) + 1, to = y * stride;
    for (let i = 0; i < stride; i += 1) {
      const left = i >= channels ? pixels[to + i - channels] ?? 0 : 0;
      const up = y > 0 ? pixels[to + i - stride] ?? 0 : 0;
      const upLeft = y > 0 && i >= channels ? pixels[to + i - stride - channels] ?? 0 : 0;
      const predicted = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : filter === 4 ? paeth(left, up, upLeft) : -1;
      if (predicted === -1) throw new Error("a PNG with a filter that is none of the five");
      pixels[to + i] = ((raw[from + i] ?? 0) + predicted) & 0xff;
    }
  }
  const at = (x: number, y: number): Rgb => {
    const column = Math.min(Math.max(Math.floor(x * width), 0), width - 1), row = Math.min(Math.max(Math.floor(y * height), 0), height - 1);
    const first = row * stride + column * channels;
    return [pixels[first] ?? 0, pixels[first + 1] ?? 0, pixels[first + 2] ?? 0];
  };
  return { width, height, at };
}

// The pixel as a colour in the form the look's helper reads: `rgb(122 74 5)`.
export function rgbOf(pixel: Rgb): string {
  return "rgb(" + pixel.join(" ") + ")";
}
