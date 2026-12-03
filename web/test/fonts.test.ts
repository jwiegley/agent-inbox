// The page's bundled font (the Agenda look's plan, stage 1): one file under
// fonts/, made by scripts/make-fonts.py from nixpkgs' IBM Plex Sans and
// committed with its licence and with the record of both, fonts.json. Nothing
// makes it at build time and no test here runs the script, which needs nix:
// the committed files are held to the record, so that a font changed by hand,
// or without its record, fails here; `sh scripts/make-fonts.sh --check` holds
// the record to the recipe. And the sheet that declares the face,
// src/styles/fonts.css: the one face it fetches, as the record has it; the
// fallback's two local faces with the measures of fonts/README.md; and the
// one token, which names the bundled family under the root's mark alone.
// And the wait at the page's start (src/fonts.ts), over stand-ins for the
// browser's fonts and with the test's clock: which face a load is drawn in is
// decided once, by whether the bundled face came within the wait.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FACES_ATTRIBUTE, FACES_BUNDLED, FACES_WAIT_MS, FIRST_FACES, browserFaces, facesInTime, markBundled } from "../src/fonts";
import type { FacePort } from "../src/fonts";
import { TestClock, settle } from "./support/clock";
import { rules } from "./support/css";
import { listFiles, readBytes, readText } from "./support/node";

interface Recorded { bytes: number; sha256: string }
interface FontRecord { family: string; axes: { wght: [number, number]; wdth: number }; unicodeRange: string; files: Record<string, Recorded> }

const FONT = "inbox-sans.woff2";
const LICENCE = "LICENSE.txt";
// What the whole of the bundled faces may weigh, in bytes (the plan's bound for the look).
const MOST = 110_000;

function record(): FontRecord {
  const read: unknown = JSON.parse(readText("fonts/fonts.json"));
  return read as FontRecord;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

describe("the bundled font", () => {
  it("theDirectoryHoldsTheFontItsLicenceTheirRecordAndTheReadmeAndNothingElse", () => {
    expect(listFiles("fonts")).toEqual([LICENCE, "README.md", "fonts.json", FONT]);
    expect(Object.keys(record().files).sort()).toEqual([LICENCE, FONT]);
  });

  it("theFontAndTheLicenceAreTheBytesTheRecordNames", () => {
    for (const [name, recorded] of Object.entries(record().files)) {
      const bytes = readBytes("fonts/" + name);
      expect([name, bytes.length, sha256(bytes)]).toEqual([name, recorded.bytes, recorded.sha256]);
    }
    // A WOFF2 file by its first four bytes, and under the bound.
    const font = readBytes("fonts/" + FONT);
    expect(new TextDecoder("latin1").decode(font.slice(0, 4))).toBe("wOF2");
    expect(font.length).toBeLessThan(MOST);
  });

  // One family, by a name of the page's own: the licence reserves "Plex" for
  // the fonts as IBM ships them, and the record names the weights the look
  // uses (400 to 700) at the one width.
  it("theFamilyHasANameOfItsOwnAndTheWeightsTheLookUses", () => {
    const { family, axes } = record();
    expect(family).toBe("Inbox Sans");
    expect(family.toLowerCase()).not.toContain("plex");
    expect(axes).toEqual({ wght: [400, 700], wdth: 100 });
  });

  it("theLicenceIsTheOpenFontLicenceWithIbmsReservedName", () => {
    const licence = readText("fonts/" + LICENCE);
    expect(licence).toContain("SIL OPEN FONT LICENSE Version 1.1");
    expect(licence).toContain('IBM Corp. with Reserved Font Name "Plex"');
    // The README says where the files came from and how they are made again.
    const readme = readText("fonts/README.md");
    for (const said of ["scripts/make-fonts.sh", "--check", "nixpkgs", String(record().files[FONT]?.bytes.toLocaleString("en-US"))]) expect(readme, said).toContain(said);
  });

  // What the record says of the characters is a CSS `unicode-range` in ascending order, with Basic Latin whole.
  it("theRecordedRangeIsAscendingAndHoldsBasicLatin", () => {
    const parts = record().unicodeRange.split(", ");
    expect(parts[0]).toBe("U+0020-007E");
    const starts = parts.map((part) => {
      expect(part, part).toMatch(/^U\+[0-9A-F]{4}(?:-[0-9A-F]{4})?$/);
      return parseInt(part.slice(2, 6), 16);
    });
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });
});

describe("the faces' sheet (styles/fonts.css)", () => {
  const css = readText("src/styles/fonts.css");
  const all = rules(css);
  const faces = all.filter((rule) => rule.selector === "@font-face").map((rule) => rule.decls);
  const SYSTEM = 'system-ui, -apple-system, "Segoe UI", sans-serif';

  it("theOneFetchedFaceIsTheRecordsFileItsWeightsAndItsCharactersAndIsOptional", () => {
    const { family, axes, unicodeRange } = record();
    expect(faces.filter((face) => face.src?.includes("url("))).toEqual([{
      "font-family": '"' + family + '"',
      "src": 'url("../../fonts/' + FONT + '") format("woff2")',
      "font-weight": axes.wght.join(" "),
      "font-style": "normal",
      "font-display": "optional",
      "unicode-range": unicodeRange,
    }]);
    // No face of the sheet is swapped in or held back for: `optional` is the one word for a display that any face says.
    expect(css.match(/(?<![\w-])font-display:\s*[a-z]+/g)).toEqual(["font-display: optional"]);
  });

  // The measures are fonts/README.md's table, Helvetica Neue's two rows; the
  // README is held to them here, so that the two do not part.
  it("theFallbackIsTwoLocalFacesScaledToTheBundledOne", () => {
    const fallback = '"' + record().family + ' Fallback"';
    expect(faces.filter((face) => !face.src?.includes("url("))).toEqual([
      { "font-family": fallback, "src": 'local("Helvetica Neue"), local("HelveticaNeue"), local("Arial"), local("ArialMT")', "font-weight": "400", "font-style": "normal",
        "size-adjust": "99.96%", "ascent-override": "102.54%", "descent-override": "27.51%", "line-gap-override": "0%" },
      { "font-family": fallback, "src": 'local("Helvetica Neue Bold"), local("HelveticaNeue-Bold"), local("Arial Bold"), local("Arial-BoldMT")', "font-weight": "700",
        "font-style": "normal", "size-adjust": "98.19%", "ascent-override": "104.38%", "descent-override": "28.01%", "line-gap-override": "0%" },
    ]);
    expect(faces).toHaveLength(3);
    const readme = readText("fonts/README.md");
    expect(readme).toContain("| Helvetica Neue (400) | 0.4452 em | 0.4450 em | 99.96% | 102.54% | 27.51% |");
    expect(readme).toContain("| Helvetica Neue Bold (700) | 0.4754 em | 0.4668 em | 98.19% | 104.38% | 28.01% |");
  });

  // Beside the faces the sheet holds one token and nothing else: no element is given a font here.
  it("theOneTokenNamesTheBundledFamilyUnderTheRootsMarkAlone", () => {
    const { family } = record();
    expect(all.filter((rule) => rule.selector !== "@font-face")).toEqual([
      { selector: ":root", media: null, decls: { "--face-ui": '"' + family + ' Fallback", ' + SYSTEM } },
      { selector: ':root[data-faces="bundled"]', media: null, decls: { "--face-ui": '"' + family + '", "' + family + ' Fallback", ' + SYSTEM } },
    ]);
  });

  // The face reaches the page by one door (the plan's stage 4): the tokens
  // say that the inbox's own face is `--face-ui`, once, and every other
  // sheet says `--font-ui` or `--font-read`. No sheet but the faces' names
  // the family, so no rule can ask for the bundled face on a load where it
  // came late; and no sheet but the faces' declares one.
  it("theTokensTakeTheFaceByItsTokenAndNoOtherSheetNamesTheFamily", () => {
    const others = listFiles("src/styles").filter((file) => file.endsWith(".css") && file !== "fonts.css");
    expect(others).toContain("tokens.css");
    expect(others).toContain("base.css");
    const tokens = rules(readText("src/styles/tokens.css")).filter((rule) => rule.media === null && rule.selector === ":root").map((rule) => rule.decls);
    expect(tokens.map((decls) => [decls["--font-ui"], decls["--font-read"]])).toEqual([["var(--face-ui)", "var(--font-ui)"]]);
    for (const file of others) {
      const text = readText("src/styles/" + file);
      expect(text.split("--face-ui").length - 1, file).toBe(file === "tokens.css" ? 2 : 0);          // the declaration, and the comment over it
      expect(text, file).not.toContain(record().family);
      expect(text, file).not.toContain("@font-face");
    }
  });
});

describe("the wait for the page's faces at its start (src/fonts.ts)", () => {
  type Faces = readonly { readonly status: string }[];
  const LOADED: Faces = [{ status: "loaded" }];

  // The browser's fonts, held: each font asked for is kept, and answered when the test says.
  function held(): { port: FacePort; asked: string[]; answer(faces: Faces): void; fail(): void } {
    const asked: string[] = [];
    const waiting: { resolve(faces: Faces): void; reject(error: Error): void }[] = [];
    return {
      asked,
      port: { load: (font) => { asked.push(font); return new Promise<Faces>((resolve, reject) => { waiting.push({ resolve, reject }); }); } },
      answer: (faces) => { for (const one of waiting.splice(0)) one.resolve(faces); },
      fail: () => { for (const one of waiting.splice(0)) one.reject(new Error("the load failed")); },
    };
  }

  it("aFaceThatComesWithinTheWaitIsInTimeAndLeavesNoTimer", async () => {
    const clock = new TestClock(), fonts = held();
    const waited = facesInTime(fonts.port, clock);
    expect(fonts.asked).toEqual([...FIRST_FACES]);                  // asked for at once, each face once
    await clock.advance(FACES_WAIT_MS - 1);
    fonts.answer(LOADED);
    expect(await waited).toBe(true);
    expect(clock.pending).toBe(0);
    expect(FACES_WAIT_MS).toBe(300);
  });

  it("aFaceThatComesAfterTheWaitIsLateWhateverItThenAnswers", async () => {
    const clock = new TestClock(), fonts = held();
    let known: boolean | null = null;
    void facesInTime(fonts.port, clock).then((inTime) => { known = inTime; });
    await clock.advance(FACES_WAIT_MS - 1);
    expect(known).toBeNull();                                       // the first drawing waits this long, and no longer
    await clock.advance(1);
    expect(known).toBe(false);
    fonts.answer(LOADED);                                           // it came, and the answer stands
    await settle();
    expect(known).toBe(false);
    expect(clock.pending).toBe(0);
  });

  // What is no loaded face is the fallback's load at once, with no wait left behind: a font that names no face of
  // the sheet, a face that failed, one still loading among those found, a load that rejects, and one that throws.
  it("whatIsNoLoadedFaceIsNotInTimeAndIsNotWaitedFor", async () => {
    const answers: Faces[] = [[], [{ status: "error" }], [{ status: "loaded" }, { status: "loading" }], [{ status: "unloaded" }]];
    for (const answer of answers) {
      const clock = new TestClock(), fonts = held();
      const waited = facesInTime(fonts.port, clock);
      fonts.answer(answer);
      expect(await waited, JSON.stringify(answer)).toBe(false);
      expect(clock.pending).toBe(0);
    }
    const clock = new TestClock(), fonts = held();
    const waited = facesInTime(fonts.port, clock);
    fonts.fail();
    expect(await waited).toBe(false);
    expect(await facesInTime({ load: () => { throw new SyntaxError("no such font"); } }, clock)).toBe(false);
    expect(clock.pending).toBe(0);
    // A browser that gives the document no fonts is asked nothing, and sets no timer.
    expect(await facesInTime(null, clock)).toBe(false);
    expect(clock.pending).toBe(0);
  });

  it("everyFaceMustComeWithinTheOneWait", async () => {
    const two = ['1rem "A"', '700 1rem "A"'];
    const clock = new TestClock();
    const asked: string[] = [];
    const first: FacePort = { load: (font) => { asked.push(font); return font === two[0] ? Promise.resolve(LOADED) : new Promise<Faces>(() => undefined); } };
    let known: boolean | null = null;
    void facesInTime(first, clock, two, 50).then((inTime) => { known = inTime; });
    await clock.advance(49);
    expect([asked, known]).toEqual([two, null]);
    await clock.advance(1);
    expect(known).toBe(false);
    expect(await facesInTime({ load: () => Promise.resolve(LOADED) }, clock, two, 50)).toBe(true);
    expect(clock.pending).toBe(0);
  });

  it("theDocumentsFontsAreThePortAndADocumentWithoutThemIsNone", async () => {
    expect(browserFaces({})).toBeNull();
    // The load is the set's own method: it is called on the set, with the font and nothing else.
    const set = { asked: [] as unknown[][], load(this: { asked: unknown[][] }, ...given: unknown[]): Promise<Faces> { this.asked.push(given); return Promise.resolve(LOADED); } };
    const port = browserFaces({ fonts: set });
    expect(await port?.load('1rem "A"')).toEqual(LOADED);
    expect(set.asked).toEqual([['1rem "A"']]);
  });

  // The names the page's start and the sheet share: the face asked for is the sheet's fetched family, and the mark is the attribute its token is selected on.
  it("theMarkAndTheFaceAreTheSheetsOwn", () => {
    const written: [string, string][] = [];
    markBundled({ setAttribute: (name, value) => { written.push([name, value]); } });
    expect(written).toEqual([[FACES_ATTRIBUTE, FACES_BUNDLED]]);
    const sheet = rules(readText("src/styles/fonts.css"));
    expect(sheet.map((rule) => rule.selector)).toContain(":root[" + FACES_ATTRIBUTE + '="' + FACES_BUNDLED + '"]');
    expect(FIRST_FACES).toEqual(['1rem "' + record().family + '"']);
    expect(sheet.filter((rule) => rule.selector === "@font-face" && rule.decls.src?.includes("url(")).map((rule) => rule.decls["font-family"])).toEqual(['"' + record().family + '"']);
  });
});
