// The composer's measure (src/ui/chat/composerFit.ts; CC-218): how many
// rows the draft takes as it wraps is read of a field of one row that
// stands in the composer's place for the length of the measure, and the
// composer itself is never written. Until CC-218 the composer was set to one
// row and back: the chat's list was laid out taller for that moment, and a
// browser bounded the offset of a list at its end, which then stood short
// of it by the rows the composer had grown. What that does to a list is a
// browser's to show (e2e/chat-scroll.spec.ts,
// `aDraftThatWrapsLeavesAListAtItsEndAtItsTrueEnd`); here the measure is
// held to what it does with the page: what it makes, where it puts it, what
// it reads, and that it leaves nothing behind. The elements are stand-ins,
// since Vitest runs without a DOM; the count is core's own (`wrappedRows`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FIT_CLASS, measuredRows } from "../../src/ui/chat/composerFit";

// The look of the composer as the sheet gives it at the default size of type: a line of 24 pixels, and 8 over and under the text.
const LINE = 24, PAD = 8;

// A text area as the measure uses one. `rows` and `value` keep each write made to them; the height of its content is
// what a browser gives a field of one row that holds its text, `tall` rows of it, while it stands in a page, and
// nothing while it stands in none.
class Area {
  className = "";
  readOnly = false;
  tabIndex = 0;
  readonly attributes = new Map<string, string>();
  readonly rowsWritten: number[] = [];
  readonly valuesWritten: string[] = [];
  parentNode: Home | null = null;
  ownerDocument: { createElement(tag: string): Area };
  #rows = 2;
  #value = "";

  constructor(readonly page: Page) {
    this.ownerDocument = page;
  }

  get rows(): number {
    return this.#rows;
  }

  set rows(rows: number) {
    this.rowsWritten.push(rows);
    this.#rows = rows;
  }

  get value(): string {
    return this.#value;
  }

  set value(value: string) {
    this.valuesWritten.push(value);
    this.#value = value;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  get scrollHeight(): number {
    this.page.read.push({ of: this, rows: this.#rows, among: this.parentNode === null ? null : [...this.parentNode.children] });
    if (this.parentNode === null) return 0;
    return Math.max(this.#rows, this.page.tall(this.#value)) * LINE + 2 * PAD;
  }
}

// The composer's parent: what it holds, in order, and each change of that.
class Home {
  readonly children: Area[] = [];
  readonly changes: string[] = [];

  appendChild(child: Area): void {
    this.children.push(child);
    child.parentNode = this;
    this.changes.push("in");
  }

  removeChild(child: Area): void {
    const at = this.children.indexOf(child);
    if (at === -1) throw new Error("the child is not in its parent");
    this.children.splice(at, 1);
    child.parentNode = null;
    this.changes.push("out");
  }
}

// The page: the fields made of it, every reading of a content's height, and how many rows a text takes as it wraps, by its length.
class Page {
  readonly made: Area[] = [];
  readonly read: { of: Area; rows: number; among: Area[] | null }[] = [];
  perRow = 40;

  tall(text: string): number {
    return Math.max(1, Math.ceil(text.length / this.perRow));
  }

  createElement(tag: string): Area {
    if (tag !== "textarea") throw new Error("the measure made a " + tag);
    const area = new Area(this);
    this.made.push(area);
    return area;
  }
}

// The composer in its parent, holding `text` at `rows` rows.
function composer(text: string, rows: number): { page: Page; home: Home; field: Area } {
  const page = new Page(), home = new Home(), field = new Area(page);
  field.className = "field";
  field.rows = rows;
  field.value = text;
  field.rowsWritten.length = 0;
  field.valuesWritten.length = 0;
  home.children.push(field);
  field.parentNode = home;
  return { page, home, field };
}

const measured = (field: Area): number => measuredRows(field as unknown as HTMLTextAreaElement);

describe("the composer's measure", () => {
  // The style a browser computes for the composer: asked of the composer alone.
  const styled: unknown[] = [];
  beforeEach(() => {
    styled.length = 0;
    vi.stubGlobal("getComputedStyle", (of: unknown) => {
      styled.push(of);
      return { paddingTop: String(PAD) + "px", paddingBottom: String(PAD) + "px", lineHeight: String(LINE) + "px" };
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("theRowsAreReadOfAFieldOfOneRowAndTheComposerItselfIsNeverWritten", () => {
    // A draft of five rows in a composer that has five: a letter more changes no count.
    const { page, field } = composer("x".repeat(5 * 40), 5);
    expect(measured(field)).toBe(5);
    // The composer keeps its rows and its text, and neither was written, to one row and back or otherwise: the list over it is laid out once, as it stood.
    expect([field.rows, field.rowsWritten, field.valuesWritten]).toEqual([5, [], []]);
    // One field was made for the measure, and it alone was asked for the height of its content, while it had one row and stood beside the composer.
    expect(page.made).toHaveLength(1);
    const [fit] = page.made;
    expect(page.read.map((one) => [one.of === fit, one.rows, one.among?.map((area) => (area === field ? "composer" : area === fit ? "measure" : "another"))]))
      .toEqual([[true, 1, ["composer", "measure"]]]);
    expect(styled.map((one) => one === field)).toEqual([true]);
  });

  it("theFieldOfTheMeasureIsTheComposersInEverythingButItsRowsAndIsGoneAfterIt", () => {
    const { page, home, field } = composer("a draft that wraps, of some length, and then some more of it", 2);
    measured(field);
    const [fit] = page.made;
    if (fit === undefined) throw new Error("no field was made");
    // The composer's own class, so that the sheet gives it the composer's look and place, and the measure's beside it; the draft; one row.
    expect([fit.className, fit.value, fit.rows]).toEqual(["field " + FIT_CLASS, field.value, 1]);
    // Nothing reads it, types into it or keeps its text: it is read only, out of the order of the Tab key, hidden from a reader's software, and its text is not kept by the browser.
    expect([fit.readOnly, fit.tabIndex, [...fit.attributes]]).toEqual([true, -1, [["aria-hidden", "true"], ["autocomplete", "off"]]]);
    // It was put in after the composer and taken out again, once each, and the parent holds what it held.
    expect([home.changes, home.children.map((area) => area === field), fit.parentNode]).toEqual([["in", "out"], [true], null]);
  });

  it("theCountIsTheTextsAtAnyRowsOfTheComposerGrownOrShrunk", () => {
    // What the draft takes, whatever rows the composer has now: fewer, as after a paste, or more, as after he took most of it out.
    for (const [length, rows, want] of [[1, 1, 1], [40, 1, 1], [41, 1, 2], [200, 1, 5], [200, 6, 5], [41, 6, 2], [3, 6, 1], [0, 4, 1], [400, 2, 10]] as const) {
      const { field } = composer("x".repeat(length), rows);
      expect(measured(field), String(length) + " letters at " + String(rows) + " rows").toBe(want);
      expect(field.rowsWritten).toEqual([]);
    }
  });

  it("aComposerThatStandsInNoPageIsOneRowAndNothingIsMade", () => {
    const { page, field } = composer("x".repeat(200), 5);
    field.parentNode = null;
    expect(measured(field)).toBe(1);
    expect([page.made.length, page.read.length, styled.length, field.rowsWritten]).toEqual([0, 0, 0, []]);
  });
});
