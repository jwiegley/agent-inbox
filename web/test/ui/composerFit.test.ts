// The composer's measure (src/ui/chat/composerFit.ts; CC-218): how many
// rows the draft takes as it wraps is read of the composer itself, set to
// one row for the reading and given its rows back, and the measure changes
// nothing else of the page: it makes no node, puts none in and takes none
// out, and writes no field's text. Chromium ends the run of typing that
// one undo takes back at any such change (audit-59, F1), which a browser
// shows (e2e/chat.spec.ts, `anUndoInTheComposerTakesBackWhatHeTypedAsItDid`);
// and that the list over the composer is laid out no otherwise for the
// measure is a browser's to show too (e2e/chat-scroll.spec.ts,
// `aDraftThatWrapsLeavesAListAtItsEndAtItsTrueEnd`), by the field that keeps
// the composer's cell (Composer.tsx; test/ui/chat.test.ts). Here the
// measure is held to what it does with the composer. The element is a
// stand-in, since Vitest runs without a DOM, and every reach of the measure
// for anything else of the page throws; the count is core's own
// (`wrappedRows`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIT_CLASS, measuredRows } from "../../src/ui/chat/composerFit";
import { readText } from "../support/node";

// The look of the composer as the sheet gives it at the default size of type: a line of 24 pixels, and 8 over and under the text.
const LINE = 24, PAD = 8;
// How many letters a row of the stand-in holds.
const PER_ROW = 40;

// The composer as the measure uses it. Each write of its rows is kept, and each reading of its content's height with
// the rows it then had; the height is what a browser gives a text area: its box's, or its text's where that is more.
// Its text cannot be written, and it leads to nothing else of the page: no parent, no document.
class Composer {
  readonly rowsWritten: number[] = [];
  readonly read: number[] = [];
  #rows: number;

  constructor(readonly text: string, rows: number) {
    this.#rows = rows;
  }

  get rows(): number {
    return this.#rows;
  }

  set rows(rows: number) {
    this.rowsWritten.push(rows);
    this.#rows = rows;
  }

  get value(): string {
    return this.text;
  }

  set value(_text: string) {
    throw new Error("the measure wrote the composer's text");
  }

  get scrollHeight(): number {
    this.read.push(this.#rows);
    return Math.max(this.#rows, Math.max(1, Math.ceil(this.text.length / PER_ROW))) * LINE + 2 * PAD;
  }

  get parentNode(): never {
    throw new Error("the measure reached for the composer's parent");
  }

  get parentElement(): never {
    throw new Error("the measure reached for the composer's parent");
  }

  get ownerDocument(): never {
    throw new Error("the measure reached for the document");
  }

  cloneNode(): never {
    throw new Error("the measure made a copy of the composer");
  }
}

const measured = (field: Composer): number => measuredRows(field as unknown as HTMLTextAreaElement);

describe("the composer's measure", () => {
  // The style a browser computes: asked of the composer alone.
  const styled: unknown[] = [];
  beforeEach(() => {
    styled.length = 0;
    vi.stubGlobal("getComputedStyle", (of: unknown) => {
      styled.push(of);
      return { paddingTop: String(PAD) + "px", paddingBottom: String(PAD) + "px", lineHeight: String(LINE) + "px" };
    });
    // The document is no part of the measure: any reach for it fails the case.
    vi.stubGlobal("document", new Proxy({}, { get: (_target, name) => { throw new Error("the measure reached for document." + String(name)); } }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("theRowsAreReadWithTheComposerAtOneRowAndItHasItsRowsAgainAfter", () => {
    const field = new Composer("x".repeat(5 * PER_ROW), 5);
    expect(measured(field)).toBe(5);
    // One row for the reading, and the rows it had after it: two writes of the one attribute, and one reading between them.
    expect([field.rowsWritten, field.read, field.rows]).toEqual([[1, 5], [1], 5]);
    expect(styled.map((one) => one === field)).toEqual([true]);
  });

  it("theMeasureChangesNothingOfThePageButTheComposersRows", () => {
    // The stand-in throws at a write of its text and at every way from it to another node, and the document at any use: the measure made
    // no node, put none in and took none out. A change of the document at each letter ends the run of typing that one undo takes back.
    for (const [length, rows] of [[1, 1], [200, 1], [200, 5], [3, 6]] as const) expect(() => measured(new Composer("x".repeat(length), rows)), String(length) + " at " + String(rows)).not.toThrow();
    // And by the source's own words: no node is made or moved, and no text is written, in the file of the measure.
    const source = readText("src/ui/chat/composerFit.ts").split("\n").filter((line) => !line.trimStart().startsWith("//")).join("\n");
    for (const word of ["createElement", "cloneNode", "appendChild", "insertBefore", "removeChild", "replaceChild", ".append(", ".prepend(", ".remove(", ".after(", ".before(", ".value", "textContent", "innerText", "placeholder"])
      expect(source.includes(word), word).toBe(false);
  });

  it("theCountIsTheTextsAtAnyRowsOfTheComposerGrownOrShrunk", () => {
    // What the draft takes, whatever rows the composer has now: fewer, as after a paste, or more, as after he took most of it out.
    for (const [length, rows, want] of [[1, 1, 1], [40, 1, 1], [41, 1, 2], [200, 1, 5], [200, 6, 5], [41, 6, 2], [3, 6, 1], [0, 4, 1], [400, 2, 10]] as const) {
      const field = new Composer("x".repeat(length), rows);
      expect(measured(field), String(length) + " letters at " + String(rows) + " rows").toBe(want);
      expect([field.rowsWritten, field.rows]).toEqual([[1, rows], rows]);
    }
  });

  it("theFieldThatKeepsTheComposersCellIsNamedByOneClass", () => {
    // The class the sheet knows that field by, and the one the composer's own file gives it (test/ui/chat.test.ts holds what is drawn).
    expect(FIT_CLASS).toBe("chat-fit");
    expect(readText("src/ui/chat/Composer.tsx")).toContain('<textarea class="field ' + FIT_CLASS + '" ');
  });
});
