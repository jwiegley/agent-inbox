// A row keeps its box while its text is away (src/ui/look/keptBox.ts): which
// rows are held and to what, which is plain code, held here on stand-ins for
// the list's rows; with the wiring and the sheet's one rule. That no row
// under a Positron row moves as its text goes and comes back is read in a
// browser (e2e/still.spec.ts).
import { describe, expect, it } from "vitest";
import { forget, heldTo, keepBoxes } from "../../src/ui/look/keptBox";
import { rules } from "../support/css";
import { readText } from "../support/node";

// A Positron row of the list as the module sees it: its attributes, its height as it is laid out, and what was written on its style.
class RowStandIn {
  readonly written: string[] = [];
  natural: number;
  withheld: boolean;
  readonly #attrs: Record<string, string | undefined>;

  constructor(p: { item?: string; was?: string; natural: number; withheld: boolean }) {
    this.#attrs = { "data-item": p.item, "data-was": p.was };
    this.natural = p.natural;
    this.withheld = p.withheld;
  }

  // The height it is held to now, by the last value written.
  get held(): number {
    return Number.parseFloat(this.written.at(-1) ?? "0");
  }

  readonly getAttribute = (name: string): string | null => (name === "data-withheld" ? (this.withheld ? "true" : null) : this.#attrs[name] ?? null);
  readonly getBoundingClientRect = (): { height: number } => ({ height: Math.max(this.natural, this.held) });
  readonly style = { setProperty: (name: string, value: string): void => {
    if (name !== "--kept") throw new Error("written on a row: " + name);
    this.written.push(value);
  } };
}

// A list that holds `rows`, asked for its Positron rows and for nothing else.
function listOf(rows: readonly RowStandIn[]): Element {
  const list = { querySelectorAll: (selector: string): unknown[] => (selector === 'li.row[data-positron="true"]' ? [...rows] : []) };
  // A stand-in for the one member of a list that the module reads.
  return list as unknown as Element;
}

describe("a row keeps its box while its text is away", () => {
  it("aRowWhoseTextIsAwayIsHeldToTheHeightKeptForItsItemAndAWholeRowToNothing", () => {
    const kept = new Map([["ask:a", 183.2]]);
    const row = (id: string, withheld: boolean): { id: string; withheld: boolean; height: () => number } => ({ id, withheld, height: () => 0 });
    expect(heldTo([row("ask:a", true), row("ask:a", false), row("ask:b", true), row("ask:b", false)], kept)).toEqual([183.2, 0, 0, 0]);
    expect(heldTo([], kept)).toEqual([]);
  });

  it("theHeightOfAWholeRowIsKeptAndHoldsTheRowWhileItsTextIsAway", () => {
    const kept = new Map<string, number>();
    const positron = new RowStandIn({ item: "ask:a", natural: 183.2, withheld: false });
    // Drawn whole: held to nothing, measured, its height kept.
    keepBoxes(listOf([positron]), kept);
    expect([positron.written, [...kept]]).toEqual([["0px"], [["ask:a", 183.2]]]);
    // The page is put away: the text is gone, and the row is of its first line alone, 64 tall by itself. It is held to the height it had.
    positron.withheld = true;
    positron.natural = 64;
    keepBoxes(listOf([positron]), kept);
    expect([positron.held, positron.getBoundingClientRect().height, [...kept]]).toEqual([183.2, 183.2, [["ask:a", 183.2]]]);
    // The text is back: held to nothing again, and as tall as it is, which is what it was.
    positron.withheld = false;
    positron.natural = 183.2;
    keepBoxes(listOf([positron]), kept);
    expect([positron.held, positron.getBoundingClientRect().height]).toEqual([0, 183.2]);
    // A row drawn whole in another height, as after a change of its words, is measured as it is: no older height holds it.
    positron.natural = 204.5;
    keepBoxes(listOf([positron]), kept);
    expect([positron.getBoundingClientRect().height, kept.get("ask:a")]).toEqual([204.5, 204.5]);
  });

  it("aRowOfWhatWasIsHeldByTheHeightOfTheItemItWasOf", () => {
    const kept = new Map<string, number>();
    keepBoxes(listOf([new RowStandIn({ item: "ask:a", natural: 150, withheld: false })]), kept);
    // The item's row went stale, and the purge took its text: the row of what was is held to what the item's row had.
    const was = new RowStandIn({ was: "ask:a", natural: 64, withheld: true });
    keepBoxes(listOf([was]), kept);
    expect(was.getBoundingClientRect().height).toBe(150);
  });

  it("aRowNeverDrawnWholeIsHeldToNothingAndAListWithNoPositronRowIsNotRead", () => {
    const kept = new Map<string, number>();
    const unseen = new RowStandIn({ item: "ask:n", natural: 64, withheld: true });
    keepBoxes(listOf([unseen]), kept);
    expect([unseen.written, [...kept]]).toEqual([["0px"], []]);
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
    expect(screen).toContain("useLayoutEffect(() => keepBoxes(list.current, boxes.current));");
    expect(screen).toContain("useLayoutEffect(() => forget(boxes.current), [layout]);");
    expect(screen.indexOf("useLayoutEffect(() => keepBoxes(")).toBeLessThan(screen.indexOf("useLayoutEffect(() => afterDrawing("));
    expect(screen.indexOf("useLayoutEffect(() => keepBoxes(")).toBeLessThan(screen.indexOf("useLayoutEffect(() => closeUp("));
    expect(row.match(/data-positron=\{flag\(/g)).toHaveLength(2);
    expect(row.match(/data-withheld=\{flag\(!row\.whole\)\}/g)).toHaveLength(2);
    expect(rules(readText("src/styles/stream.css")).filter((rule) => rule.selector === '.stream .row[data-withheld="true"]').map((rule) => rule.decls)).toEqual([{ "min-height": "max(var(--row-min), var(--kept, 0px))" }]);
    const module = readText("src/ui/look/keptBox.ts");
    expect(module).not.toMatch(/\.style\b|setProperty|textContent|innerText/);
    expect(readText("src/ui/viewport.ts")).toContain('row.style.setProperty("--kept", String(Math.round(px * 100) / 100) + "px");');
  });
});
