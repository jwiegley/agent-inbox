// The page's bundled font (the Agenda look's plan, stage 1): one file under
// fonts/, made by scripts/make-fonts.py from nixpkgs' IBM Plex Sans and
// committed with its licence and with the record of both, fonts.json. Nothing
// makes it at build time and no test here runs the script, which needs nix:
// the committed files are held to the record, so that a font changed by hand,
// or without its record, fails here; `sh scripts/make-fonts.sh --check` holds
// the record to the recipe.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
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
