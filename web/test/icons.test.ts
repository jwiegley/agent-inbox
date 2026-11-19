// The app's icons (the design's 9.1 and E18; the look addendum's section 9):
// the look layer's mark, drawn by scripts/make-icons.mjs in the tokens' two
// page colours, once, and committed under public/icons. Nothing draws them at
// build time, so the files are held here to what the script draws.
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ICONS, MARK, decodePng, drawIcon, encodePng } from "../scripts/make-icons.mjs";
import { ICONS as LOOK } from "../src/ui/icons";
import { parseColour, parseTokens } from "./support/css";
import { listFiles, readBytes, readText } from "./support/node";

const GROUND = [10, 11, 14];
const INK = [245, 241, 232];

// The three bytes of the pixel that holds the grid point (x, y): the mark's
// own middle, (12, 14), is the image's, and a unit of the grid is 0.75 * size / 24 pixels.
function at(icon: Uint8Array, size: number, x: number, y: number): number[] {
  const k = 0.75 * size / 24;
  const px = Math.floor(size / 2 + (x - 12) * k), py = Math.floor(size / 2 + (y - 14) * k);
  return [...icon.slice((py * size + px) * 3, (py * size + px) * 3 + 3)];
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// One chunk of a PNG as the format has it, its checksum Node's own.
function chunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name, "latin1"), data]);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

// The points a path's `d` names, for the three absolute commands the mark's uses.
function pointsOf(d: string): number[][] {
  const points: number[][] = [];
  let x = 0, y = 0;
  for (const [, command, numbers] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (numbers ?? "").trim().split(/[\s,]+/).map(Number);
    if (command === "M" && n.length === 2) [x, y] = [n[0] ?? NaN, n[1] ?? NaN];
    else if (command === "V" && n.length === 1) y = n[0] ?? NaN;
    else if (command === "H" && n.length === 1) x = n[0] ?? NaN;
    else throw new Error("a command the mark does not use: " + String(command) + String(numbers));
    points.push([x, y]);
  }
  return points;
}

describe("the icons (9.1, E18, A9)", () => {
  it("theFourIconsAreTheDesignsFour", () => {
    expect(ICONS).toEqual([{ file: "icon-192.png", size: 192 }, { file: "icon-512.png", size: 512 }, { file: "icon-maskable-512.png", size: 512 },
      { file: "apple-touch-icon.png", size: 180 }]);
    expect(listFiles("public/icons")).toEqual(ICONS.map((icon) => icon.file).sort());
  });

  it.each(ICONS)("theMarkIsDrawnAtEverySize: $file", ({ size }) => {
    const icon = drawIcon(size);
    expect(icon).toBeInstanceOf(Uint8Array);
    expect(icon.length).toBe(size * size * 3);
    for (const [x, y] of [[4, 14], [20, 14], [12, 18], [12, 14], [4, 10], [4, 18], [9, 14]] as const) expect(at(icon, size, x, y), x + "," + y).toEqual(INK);
    for (const [x, y] of [[12, 11], [12, 16], [6, 14], [12, 21], [1, 14], [4, 8.5], [3, 19], [21, 19]] as const) expect(at(icon, size, x, y), x + "," + y).toEqual(GROUND);
  });

  it("theScriptDrawsTheLookLayersMark", () => {
    // The entry "mark" of src/ui/icons.ts, in the form the look layer gave its shapes: one path and one line.
    expect(LOOK.mark).toEqual([{ t: "path", d: "M4 10V18H20V10" }, { t: "line", x1: 8, y1: 14, x2: 16, y2: 14 }]);
    const [path, line] = LOOK.mark;
    if (path?.t !== "path" || line?.t !== "line") throw new Error("the mark is no longer a path and a line");
    // The same two shapes, point for point.
    expect(MARK.path).toEqual([[4, 10], [4, 18], [20, 18], [20, 10]]);
    expect(MARK.line).toEqual([[8, 14], [16, 14]]);
    expect(pointsOf(path.d)).toEqual(MARK.path);
    expect([[line.x1, line.y1], [line.x2, line.y2]]).toEqual(MARK.line);
    // And the stroke the script covers is the one Icon.tsx draws every icon with.
    const drawn = readText("src/ui/Icon.tsx");
    for (const attribute of ['stroke-width="1.75"', 'stroke-linecap="round"', 'stroke-linejoin="round"', 'viewBox="0 0 24 24"']) expect(drawn, attribute).toContain(attribute);
  });

  // The ground and the ink are the tokens' two page colours, dark and light,
  // which are the two the index gives the bar (A2.2): no colour is the script's own.
  it("theGroundAndTheInkAreTheTokensTwoPageColours", () => {
    const t = parseTokens(readText("src/styles/tokens.css"));
    expect([...parseColour(t.dark["--bg"] ?? "")]).toEqual([...GROUND, 1]);
    expect([...parseColour(t.light["--bg"] ?? "")]).toEqual([...INK, 1]);
  });

  // A pixel at a stroke's edge is the ground mixed with the ink by sixteenths, and nothing else is in the image.
  it("everyPixelIsTheGroundMixedWithTheInkBySixteenths", () => {
    const mixes = new Set<string>();
    for (let n = 0; n <= 16; n++) mixes.add(GROUND.map((g, c) => Math.round(g + ((INK[c] ?? 0) - g) * n / 16)).join(","));
    const icon = drawIcon(180), seen = new Set<string>();
    for (let i = 0; i < icon.length; i += 3) seen.add(icon.slice(i, i + 3).join(","));
    for (const colour of seen) expect(mixes.has(colour), colour).toBe(true);
    expect(seen.size).toBeGreaterThan(2);                        // an edge is mixed: the stroke is not drawn in two colours alone
    // The drawing is the same from left to right: the mark is, and so are a pixel's sample points.
    for (const [x, y] of [[40, 70], [47, 90], [60, 112], [90, 85]] as const)
      expect([...icon.slice((y * 180 + x) * 3, (y * 180 + x) * 3 + 3)], x + "," + y).toEqual([...icon.slice((y * 180 + 179 - x) * 3, (y * 180 + 179 - x) * 3 + 3)]);
  });

  it("theCommittedFilesAreWhatTheScriptDraws", () => {
    for (const { file, size } of ICONS) {
      const png = decodePng(readBytes("public/icons/" + file));
      expect(png.size, file).toBe(size);
      expect(Buffer.from(png.rgb).equals(Buffer.from(drawIcon(size))), file).toBe(true);
    }
  });

  it("aPngHasNoAlphaAndReadsBackAsItWasWritten", () => {
    const png = encodePng(drawIcon(180), 180);
    expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect([png[24], png[25]]).toEqual([8, 2]);                  // bit depth 8, colour type 2: RGB, no alpha
    expect(decodePng(png)).toEqual({ size: 180, rgb: drawIcon(180) });
    expect(() => decodePng(png.slice(0, 40))).toThrow();
  });

  // The script computes each chunk's CRC-32 itself; Node's own is the judge of it here. A PNG is the signature,
  // then chunks: a length, four letters, the data, and the CRC-32 of the letters and the data.
  it("eachChunksChecksumIsNodesOwn", () => {
    const png = Buffer.from(encodePng(drawIcon(4), 4));
    const names: string[] = [];
    for (let place = 8; place < png.length;) {
      const length = png.readUInt32BE(place);
      names.push(png.toString("latin1", place + 4, place + 8));
      expect(png.readUInt32BE(place + 8 + length), names.at(-1)).toBe(crc32(png.subarray(place + 4, place + 8 + length)));
      place += 12 + length;
    }
    expect(names).toEqual(["IHDR", "IDAT", "IEND"]);
    expect([png.readUInt32BE(8), png.readUInt32BE(16), png.readUInt32BE(20), [...png.subarray(24, 29)]]).toEqual([13, 4, 4, [8, 2, 0, 0, 0]]);
    expect(inflateSync(png.subarray(41, png.length - 16)).length).toBe(4 * (1 + 4 * 3));     // each row, with its filter byte before it
  });

  // What decodePng reads is what encodePng writes, and nothing else. Each file here is a well-formed PNG of
  // another kind, its checksums right, or a damaged one; each is refused.
  it("aFileThatEncodePngDidNotWriteIsRefused", () => {
    const rows = (size: number, channels: number, filter = 0): Buffer => {
      const data = Buffer.alloc(size * (1 + size * channels), 7);
      for (let y = 0; y < size; y++) data[y * (1 + size * channels)] = filter;
      return data;
    };
    const header = (width: number, height: number, last: number[]): Buffer => {
      const data = Buffer.alloc(13);
      data.writeUInt32BE(width, 0);
      data.writeUInt32BE(height, 4);
      data.set(last, 8);
      return data;
    };
    const own = [SIGNATURE, chunk("IHDR", header(4, 4, [8, 2, 0, 0, 0])), chunk("IDAT", deflateSync(rows(4, 3))), chunk("IEND", Buffer.alloc(0))];
    const file = (...parts: Buffer[]): Uint8Array => new Uint8Array(Buffer.concat(parts));
    const withHeader = (ihdr: Buffer, data: Buffer): Uint8Array => file(SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(data)), chunk("IEND", Buffer.alloc(0)));
    // The helpers make what the script makes: this one is read.
    expect(decodePng(file(...own))).toEqual({ size: 4, rgb: new Uint8Array(48).fill(7) });

    const refused: [string, Uint8Array][] = [
      ["an alpha channel", withHeader(header(4, 4, [8, 6, 0, 0, 0]), rows(4, 4))],
      ["sixteen bits a channel", withHeader(header(4, 4, [16, 2, 0, 0, 0]), rows(4, 6))],
      ["a palette's colour type", withHeader(header(4, 4, [8, 3, 0, 0, 0]), rows(4, 1))],
      ["interlaced", withHeader(header(4, 4, [8, 2, 0, 0, 1]), rows(4, 3))],
      ["wider than it is tall", withHeader(header(5, 4, [8, 2, 0, 0, 0]), Buffer.alloc(4 * 16, 0))],
      ["no pixel at all", withHeader(header(0, 0, [8, 2, 0, 0, 0]), Buffer.alloc(0))],
      ["a filtered row", withHeader(header(4, 4, [8, 2, 0, 0, 0]), rows(4, 3, 1))],
      ["a row too few", withHeader(header(4, 4, [8, 2, 0, 0, 0]), rows(4, 3).subarray(0, 39))],
      ["a byte too many", withHeader(header(4, 4, [8, 2, 0, 0, 0]), Buffer.concat([rows(4, 3), Buffer.alloc(1)]))],
      ["data that is no zlib stream", file(SIGNATURE, own[1] ?? SIGNATURE, chunk("IDAT", rows(4, 3)), own[3] ?? SIGNATURE)],
      ["two data chunks", file(SIGNATURE, own[1] ?? SIGNATURE, chunk("IDAT", deflateSync(rows(4, 3)).subarray(0, 6)), chunk("IDAT", deflateSync(rows(4, 3)).subarray(6)), own[3] ?? SIGNATURE)],
      ["a chunk of another kind", file(SIGNATURE, own[1] ?? SIGNATURE, chunk("tEXt", Buffer.from("Title\0x", "latin1")), own[2] ?? SIGNATURE, own[3] ?? SIGNATURE)],
      ["no data", file(SIGNATURE, own[1] ?? SIGNATURE, own[3] ?? SIGNATURE)],
      ["no end", file(SIGNATURE, own[1] ?? SIGNATURE, own[2] ?? SIGNATURE)],
      ["a byte after the end", file(...own, Buffer.alloc(1))],
      ["an end that holds something", file(SIGNATURE, own[1] ?? SIGNATURE, own[2] ?? SIGNATURE, chunk("IEND", Buffer.alloc(1)))],
      ["no signature", file(...own.slice(1))],
      ["nothing", new Uint8Array(0)],
    ];
    for (const [what, bytes] of refused) expect(() => decodePng(bytes), what).toThrow("not a PNG of this script's: ");
    // A damaged file: any one byte changed is a signature, a length, a name or a checksum that no longer holds.
    const whole = file(...own);
    for (let place = 0; place < whole.length; place++) {
      const damaged = whole.slice();
      damaged[place] = (damaged[place] ?? 0) ^ 0x20;
      expect(() => decodePng(damaged), "byte " + String(place)).toThrow("not a PNG of this script's: ");
    }
    // And encodePng takes only a square's pixels.
    expect(() => encodePng(drawIcon(4), 5)).toThrow("48 bytes are not the pixels of a square of 5");
  });

  it("theMaskableIconKeepsItsGlyphInsideTheSafeZone", () => {
    const icon = drawIcon(512);
    for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++)
      if (Math.hypot(x + 0.5 - 256, y + 0.5 - 256) > 0.4 * 512) expect([icon[(y * 512 + x) * 3], icon[(y * 512 + x) * 3 + 1], icon[(y * 512 + x) * 3 + 2]]).toEqual(GROUND);
    // And the mark is there to be kept: the middle of the square, where the short line lies, is ink.
    expect([icon[(256 * 512 + 256) * 3], icon[(256 * 512 + 256) * 3 + 1], icon[(256 * 512 + 256) * 3 + 2]]).toEqual(INK);
  });
});
