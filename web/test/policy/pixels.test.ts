// The reader of a picture's pixels (e2e/support/pixels.ts), which the
// gallery's spec holds a native control's drawing to: a PNG of the kind a
// screenshot is, under each of the format's five filters, and a pixel as the
// colour the look's helper reads.
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readPng, rgbOf } from "../../e2e/support/pixels";

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// One chunk: its length, its kind and its body, with a check that no reader here reads.
function chunk(kind: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(kind, 4, "latin1");
  return Buffer.concat([head, body, Buffer.alloc(4)]);
}

// A PNG of `rows`, each a row of pixels, every row written under `filter`;
// with an alpha of 255 after each pixel where `alpha`, and its data in as many chunks as `parts`.
function png(rows: readonly (readonly (readonly [number, number, number])[])[], filter: number, alpha: boolean, parts = 1, over: { depth?: number; interlace?: number } = {}): Buffer {
  const channels = alpha ? 4 : 3, width = rows[0]?.length ?? 0, stride = width * channels;
  const plain = rows.map((row) => row.flatMap((pixel) => alpha ? [...pixel, 255] : [...pixel]));
  const lines = plain.map((row, y) => {
    const up = plain[y - 1];
    const filtered = row.map((value, i) => {
      const left = i >= channels ? row[i - channels] ?? 0 : 0, above = up?.[i] ?? 0, aboveLeft = i >= channels ? up?.[i - channels] ?? 0 : 0;
      const p = left + above - aboveLeft;
      const [a, b, c] = [Math.abs(p - left), Math.abs(p - above), Math.abs(p - aboveLeft)];
      const nearest = a <= b && a <= c ? left : b <= c ? above : aboveLeft;
      const predicted = [0, left, above, (left + above) >> 1, nearest][filter] ?? 0;
      return (value - predicted) & 0xff;
    });
    return [filter, ...filtered];
  });
  expect(lines.every((line) => line.length === stride + 1)).toBe(true);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(rows.length, 4);
  header.set([over.depth ?? 8, alpha ? 6 : 2, 0, 0, over.interlace ?? 0], 8);
  const data = deflateSync(Buffer.from(lines.flat()));
  const cut = Math.ceil(data.length / parts);
  const chunks = Array.from({ length: parts }, (_, i) => chunk("IDAT", data.subarray(i * cut, (i + 1) * cut)));
  return Buffer.concat([Buffer.from(SIGNATURE), chunk("IHDR", header), ...chunks, chunk("IEND", Buffer.alloc(0))]);
}

describe("a picture's pixels", () => {
  // Three rows of four pixels, no two alike, with steps that the filters' arithmetic wraps on.
  const ROWS = [
    [[0, 10, 250], [250, 0, 7], [3, 200, 100], [255, 255, 255]],
    [[40, 41, 42], [5, 250, 0], [128, 127, 126], [0, 0, 0]],
    [[9, 8, 7], [200, 100, 50], [1, 2, 3], [77, 177, 27]],
  ] as const;

  it("everyFilterOfThePngIsReadBackAsItWasWritten", () => {
    for (const alpha of [false, true])
      for (const filter of [0, 1, 2, 3, 4]) {
        const picture = readPng(png(ROWS, filter, alpha));
        expect([picture.width, picture.height], String(filter)).toEqual([4, 3]);
        const read = ROWS.map((row, y) => row.map((_, x) => picture.at((x + 0.5) / 4, (y + 0.5) / 3)));
        expect(read, "filter " + String(filter) + (alpha ? " with alpha" : "")).toEqual(ROWS);
      }
    // The data may come in several chunks, which are one stream.
    expect(readPng(png(ROWS, 4, true, 3)).at(0.99, 0.99)).toEqual([77, 177, 27]);
  });

  it("aPointIsGivenAsFractionsOfThePictureAndStaysInsideIt", () => {
    const picture = readPng(png(ROWS, 1, true));
    expect([picture.at(0, 0), picture.at(0.24, 0.33), picture.at(0.25, 0.34), picture.at(1, 1), picture.at(-1, 2)]).toEqual([
      [0, 10, 250], [0, 10, 250], [5, 250, 0], [77, 177, 27], [9, 8, 7]]);
  });

  it("whatIsNoPngOfAScreenshotsKindIsThrownOn", () => {
    expect(() => readPng(Buffer.from("GIF89a"))).toThrow("not a PNG");
    expect(() => readPng(png(ROWS, 0, true, 1, { depth: 16 }))).toThrow("a PNG of a kind this helper does not read");
    expect(() => readPng(png(ROWS, 0, true, 1, { interlace: 1 }))).toThrow("a PNG of a kind this helper does not read");
    expect(() => readPng(png(ROWS, 5, true))).toThrow("a PNG with a filter that is none of the five");
    expect(() => readPng(Buffer.from(SIGNATURE))).toThrow("a PNG with no picture");
  });

  it("aPixelIsWrittenAsTheColourTheLooksHelperReads", () => {
    expect([rgbOf([122, 74, 5]), rgbOf([0, 0, 0]), rgbOf([255, 255, 255])]).toEqual(["rgb(122 74 5)", "rgb(0 0 0)", "rgb(255 255 255)"]);
  });
});
