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
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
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

  // Stage 1 opens the path and applies nothing: until the look's tokens name
  // `--face-ui` (the plan's stage 4, which changes this test), no other sheet
  // knows the family or the token, and the page is drawn as it was.
  it("noOtherSheetNamesTheFamilyOrTheTokenYet", () => {
    const others = listFiles("src/styles").filter((file) => file.endsWith(".css") && file !== "fonts.css");
    expect(others).toContain("tokens.css");
    expect(others).toContain("base.css");
    for (const file of others) {
      const text = readText("src/styles/" + file);
      expect(text, file).not.toContain("--face-ui");
      expect(text, file).not.toContain(record().family);
      expect(text, file).not.toContain("@font-face");
    }
  });
});
