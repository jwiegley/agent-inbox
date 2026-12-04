// A row keeps its box while it is drawn of less, or of other words, than it
// stood in (src/ui/look/keptBox.ts): which rows are held and to what, which
// is plain code, held here on stand-ins for the list's rows; with the wiring
// and the sheet's rules. That no row under such a row moves is read in a
// browser (e2e/still.spec.ts).
import { describe, expect, it } from "vitest";
import { forget, heldTo, keepBoxes } from "../../src/ui/look/keptBox";
import type { KeptRow } from "../../src/ui/look/keptBox";
import { rules } from "../support/css";
import { readText } from "../support/node";

// A row of the list as the module sees it: its attributes, its height as it is laid out, and what was written on its style.
class RowStandIn {
  // Each write, in order: the height written, or null where the property was taken away.
  readonly written: (string | null)[] = [];
  natural: number;
  withheld: boolean;
  held: boolean;
  readonly #attrs: Record<string, string | undefined>;

  constructor(p: { item?: string; was?: string; natural: number; withheld?: boolean; held?: boolean }) {
    this.#attrs = { "data-item": p.item, "data-was": p.was };
    this.natural = p.natural;
    this.withheld = p.withheld ?? false;
    this.held = p.held ?? false;
  }

  // The height it is held to now, by the last write; 0 for none.
  get kept(): number {
    return Number.parseFloat(this.written.at(-1) ?? "0");
  }

  readonly getAttribute = (name: string): string | null => (name === "data-withheld" ? (this.withheld ? "true" : null)
    : name === "data-held" ? (this.held ? "true" : null) : this.#attrs[name] ?? null);
  // As the sheet lays it out: a row whose text is away is no shorter than what it is held to; a held row is exactly that tall, where it is held to anything.
  readonly getBoundingClientRect = (): { height: number } => ({ height: this.held && this.kept > 0 ? this.kept : Math.max(this.natural, this.withheld ? this.kept : 0) });
  readonly style = {
    setProperty: (name: string, value: string): void => {
      if (name !== "--kept") throw new Error("written on a row: " + name);
      this.written.push(value);
    },
    removeProperty: (name: string): void => {
      if (name !== "--kept") throw new Error("taken from a row: " + name);
      this.written.push(null);
    },
  };
}

// A list that holds `rows`, asked for its rows and for nothing else.
function listOf(rows: readonly RowStandIn[]): Element {
  const list = { querySelectorAll: (selector: string): unknown[] => (selector === "li.row" ? [...rows] : []) };
  // A stand-in for the one member of a list that the module reads.
  return list as unknown as Element;
}

describe("a row keeps its box while it is drawn of less or of other words than it stood in", () => {
  it("aRowThatIsToBeHeldIsHeldToTheHeightKeptForItAndAnyOtherToNothing", () => {
    const kept = new Map([["ask:a", 183.2], ["chat:c", 104.3]]);
    const row = (name: string, hold: boolean, other: string | null = null): KeptRow => ({ name, else: other, hold, height: () => 0 });
    expect(heldTo([row("ask:a", true), row("ask:a", false), row("ask:b", true), row("ask:b", false), row("chat:c", true)], kept)).toEqual([183.2, 0, 0, 0, 104.3]);
    // A row of what was is held by its own height, and until one is kept by what its item's row had.
    expect(heldTo([row("was ask:a", true, "ask:a"), row("was ask:n", true, "ask:n")], kept)).toEqual([183.2, 0]);
    expect(heldTo([row("was ask:a", true, "ask:a")], new Map([["ask:a", 183.2], ["was ask:a", 150]]))).toEqual([150]);
    expect(heldTo([], kept)).toEqual([]);
  });

  it("theHeightOfAWholeRowIsKeptAndHoldsTheRowWhileItsTextIsAway", () => {
    const kept = new Map<string, number>();
    const positron = new RowStandIn({ item: "ask:a", natural: 183.2 });
    // Drawn whole: measured, its height kept, and written on the row, which carries it from then on.
    keepBoxes(listOf([positron]), kept);
    expect([positron.written, [...kept]]).toEqual([["183.2px"], [["ask:a", 183.2]]]);
    // The page is put away: the text is gone, and the row is of its first line alone, 64 tall by itself. The drawing itself says that its text
    // is away, and the height is on the row already: it is held from that drawing's first layout, before this module has run. Nothing is written.
    positron.withheld = true;
    positron.natural = 64;
    expect(positron.getBoundingClientRect().height, "before the module has run").toBe(183.2);
    keepBoxes(listOf([positron]), kept);
    expect([positron.written, positron.getBoundingClientRect().height, [...kept]]).toEqual([["183.2px"], 183.2, [["ask:a", 183.2]]]);
    // The text is back: as tall as it is, which is what it was, and nothing is written again.
    positron.withheld = false;
    positron.natural = 183.2;
    keepBoxes(listOf([positron]), kept);
    expect([positron.written, positron.getBoundingClientRect().height]).toEqual([["183.2px"], 183.2]);
    // A row drawn whole in another height, as in a list opened anew, is measured as it is, and carries that.
    positron.natural = 204.5;
    keepBoxes(listOf([positron]), kept);
    expect([positron.written, positron.getBoundingClientRect().height, kept.get("ask:a")]).toEqual([["183.2px", "204.5px"], 204.5, 204.5]);
  });

  // A chat's row whose session said more: its line is two lines where it was one, and by itself the row would be a line taller. It is held
  // to the height it stood in, and let go when the stream says so no more, at his next own act on the list.
  it("aRowThatReadsOtherwiseThanItStoodIsExactlyAsTallAsItWasUntilItIsLetGo", () => {
    const kept = new Map<string, number>();
    const chat = new RowStandIn({ item: "chat:c", natural: 104.3 }), under = new RowStandIn({ item: "ask:u", natural: 154 });
    keepBoxes(listOf([chat, under]), kept);
    chat.held = true;
    chat.natural = 127.1;
    keepBoxes(listOf([chat, under]), kept);
    expect([chat.written, chat.getBoundingClientRect().height, kept.get("chat:c"), under.written]).toEqual([["104.3px"], 104.3, 104.3, ["154px"]]);
    // Shorter words hold it as well: the row is no shorter than it stood.
    chat.natural = 81.5;
    keepBoxes(listOf([chat, under]), kept);
    expect(chat.getBoundingClientRect().height).toBe(104.3);
    // Let go: it is as tall as what it reads, and that is kept and written.
    chat.held = false;
    chat.natural = 127.1;
    keepBoxes(listOf([chat, under]), kept);
    expect([chat.written, chat.getBoundingClientRect().height, kept.get("chat:c")]).toEqual([["104.3px", "127.1px"], 127.1, 127.1]);
  });

  it("aRowOfWhatWasIsHeldByTheHeightOfTheItemItWasOfUntilItsOwnIsKept", () => {
    const kept = new Map<string, number>();
    keepBoxes(listOf([new RowStandIn({ item: "ask:a", natural: 150 })]), kept);
    // The item's row went stale, and the purge took its text in the same drawing: the row of what was is held to what the item's row had.
    const was = new RowStandIn({ was: "ask:a", natural: 64, withheld: true });
    keepBoxes(listOf([was]), kept);
    expect(was.getBoundingClientRect().height).toBe(150);
    // A row of what was that is drawn whole is measured by itself, and the item's own new row, at the list's end, by itself: neither takes the other's height.
    const whole = new RowStandIn({ was: "ask:b", natural: 150 }), anew = new RowStandIn({ item: "ask:b", natural: 204 });
    keepBoxes(listOf([whole, anew]), kept);
    expect([kept.get("was ask:b"), kept.get("ask:b")]).toEqual([150, 204]);
    whole.withheld = true;
    whole.natural = 64;
    keepBoxes(listOf([whole, anew]), kept);
    expect(whole.getBoundingClientRect().height).toBe(150);
  });

  // A scroller that a drawing brought back, by a list that was short for one layout of it, is given the place it had once the rows are held.
  it("aScrollerTheDrawingBroughtBackIsPutWhereItStood", () => {
    const kept = new Map<string, number>();
    const row = new RowStandIn({ item: "ask:a", natural: 118.5 });
    const at = { top: 185, writes: [] as number[] };
    const scroller = { get scrollTop(): number { return at.top; }, set scrollTop(to: number) { at.top = to; at.writes.push(to); } };
    const list = { querySelectorAll: (selector: string): unknown[] => (selector === "li.row" ? [row] : []), closest: (selector: string): unknown => (selector === ".scroll" ? scroller : null) };
    // A stand-in for the two members of a list that the module reads.
    const drawn = list as unknown as Element;
    // It stands where it stood: nothing is written.
    keepBoxes(drawn, kept, 185);
    expect(at.writes).toEqual([]);
    // The drawing brought it back by 70: it is put where it stood.
    at.top = 115;
    keepBoxes(drawn, kept, 185);
    expect([at.top, at.writes]).toEqual([185, [185]]);
    // Lower than it stood, as after his own scroll between two drawings could never be, or with no place read: left as it is.
    at.top = 240;
    keepBoxes(drawn, kept, 185);
    keepBoxes(drawn, kept, null);
    keepBoxes(drawn, kept);
    expect([at.top, at.writes]).toEqual([240, [185]]);
  });

  it("aRowNeverDrawnWholeIsHeldToNothingAndAListWithNoRowIsNotRead", () => {
    const kept = new Map<string, number>();
    const unseen = new RowStandIn({ item: "ask:n", natural: 64, withheld: true });
    keepBoxes(listOf([unseen]), kept);
    expect([unseen.written, [...kept]]).toEqual([[], []]);
    expect(() => keepBoxes(null, kept)).not.toThrow();
    expect(() => keepBoxes(listOf([]), kept)).not.toThrow();
    // A change of the list's width forgets every height.
    kept.set("ask:a", 100);
    forget(kept);
    expect([...kept]).toEqual([]);
  });

  // The wiring: a row says whether it is a Positron item's and whether its text is away; the screen keeps the heights before the list's
  // extent is settled and the rows close up; and the sheet makes the kept height the least of a row whose text is away.
  it("theScreenKeepsTheBoxesBeforeTheExtentAndTheSheetHoldsTheRow", () => {
    const screen = readText("src/ui/stream/StreamScreen.tsx"), row = readText("src/ui/stream/Row.tsx");
    expect(screen).toContain("scrolledWas.current = scrolledBefore(list.current);\n  useLayoutEffect(() => forget(boxes.current), [layout]);\n  useLayoutEffect(() => keepBoxes(list.current, boxes.current, scrolledWas.current));");
    // They are the screen's first steps once a drawing is in the page: before what the screen itself scrolls to.
    expect(screen.indexOf("useLayoutEffect(() => keepBoxes(")).toBeLessThan(screen.indexOf("row.scrollIntoView("));
    expect(screen).toContain("useLayoutEffect(() => forget(boxes.current), [layout]);");
    expect(screen.indexOf("useLayoutEffect(() => keepBoxes(")).toBeLessThan(screen.indexOf("useLayoutEffect(() => afterDrawing("));
    expect(screen.indexOf("useLayoutEffect(() => keepBoxes(")).toBeLessThan(screen.indexOf("useLayoutEffect(() => closeUp("));
    expect(row.match(/data-positron=\{flag\(/g)).toHaveLength(2);
    expect(row.match(/data-withheld=\{flag\(!row\.whole\)\}/g)).toHaveLength(2);
    expect(row.match(/data-held=\{flag\(row\.held\)\}/g)).toHaveLength(2);
    const sheet = rules(readText("src/styles/stream.css"));
    expect(sheet.filter((rule) => rule.selector === '.stream .row[data-withheld="true"]').map((rule) => rule.decls)).toEqual([{ "min-height": "max(var(--row-min), var(--kept, 0px))" }]);
    // A held row is exactly the height kept, and what is past it is not drawn; a row nothing is kept for is as it is. One whose menu is open is not held.
    expect(sheet.filter((rule) => rule.selector.includes("data-held")).map((rule) => [rule.selector, rule.decls])).toEqual([
      ['.stream .row[data-held="true"]:not(:has(> .menu))', { "min-height": "var(--kept, 4rem)", "max-height": "var(--kept, none)", "overflow": "hidden" }]]);
    // And no engine anchors the list's scroller by itself: the page holds it, alone (stream.css says what an engine's own hand did to it).
    expect(sheet.filter((rule) => "overflow-anchor" in rule.decls).map((rule) => [rule.selector, rule.decls])).toEqual([[".scroll:has(> .stream)", { "overflow-anchor": "none" }]]);
    expect(screen).toMatch(/<div class="stream"/);
    const module = readText("src/ui/look/keptBox.ts");
    expect(module).not.toMatch(/\.style\b|setProperty|removeProperty|textContent|innerText/);
    const writer = readText("src/ui/viewport.ts");
    expect(writer).toContain('if (px > 0) row.style.setProperty("--kept", String(Math.round(px * 100) / 100) + "px");\n  else row.style.removeProperty("--kept");');
  });
});
