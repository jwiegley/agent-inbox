// What section 8 of the design asks of every control and every sheet, read
// from the sources: a click is on a real control (a button, a link, an input,
// a summary, or a component, which draws one); sizes are rem and nothing is
// fetched (the look's scanCss, whose two rules of W2-28 these are); the
// sheets carry reduced motion, vertical panning on a row, the least height of
// a control and the two widths; and the undo strip is a live region that is
// in the page from the start. Each scan is tried on planted text first, then
// run on the project.
import { describe, expect, it } from "vitest";
import { listFiles, readText } from "../support/node";
import { scanClicks, scanCss } from "./scan";

describe("what section 8 asks of every control", () => {
  it("aClickIsOnARealControl", () => {
    expect(scanClicks("src/ui/a.tsx", "<div onClick={open}>")).toEqual([expect.objectContaining({ rule: "click-not-a-control" })]);
    expect(scanClicks("src/ui/a.tsx", "<li class=\"row\" onClick={open}>")).toHaveLength(1);
    expect(scanClicks("src/ui/a.tsx", "<button type=\"button\" onClick={open}>")).toEqual([]);
    expect(scanClicks("src/ui/a.tsx", "<Row onClick={open} />")).toEqual([]);
    // The four elements a click may be on, and a component under a member's name; every other element is a finding.
    for (const control of ["<a href={routePath(to)} onClick={go}>", "<input type=\"checkbox\" onClick={pick} />", "<summary onClick={open}>", "<L.Row onClick={open} />"])
      expect(scanClicks("src/ui/a.tsx", control), control).toEqual([]);
    for (const other of ["<span onClick={open}>", "<p onClick={open}>", "<label onClick={open}>", "<svg onClick={open} />", "<my-row onClick={open} />", "<dialog onClick={shut}>"])
      expect(scanClicks("src/ui/a.tsx", other), other).toEqual([expect.objectContaining({ rule: "click-not-a-control" })]);
    // The attribute is found however it is spaced and on its own line, with its file and its line.
    expect(scanClicks("src/ui/a.tsx", "const a = (\n  <div\n    onClick = {open}\n  />\n);\n")).toEqual([{ file: "src/ui/a.tsx", line: 3, rule: "click-not-a-control" }]);
    // The handler's other spellings are the same attribute; a word in a text or a comment is none; and only a .tsx file is read.
    for (const spelt of ["<div onclick={open}>", "<div onClickCapture={open}>"]) expect(scanClicks("src/ui/a.tsx", spelt), spelt).toHaveLength(1);
    expect(scanClicks("src/ui/a.tsx", "// <div onClick={open}>\nconst a = <p>onClick=</p>;\n")).toEqual([]);
    expect(scanClicks("src/ui/a.ts", "const a = \"<div onClick={open}>\";")).toEqual([]);
    const components = listFiles("src/ui").filter((f) => f.endsWith(".tsx")).map((f) => "src/ui/" + f);
    expect(components.length).toBeGreaterThan(20);
    expect(components.flatMap((f) => scanClicks(f, readText(f)))).toEqual([]);
  });

  it("sizesAreInRemAndNothingIsFetched", () => {
    // A size of type in px is the look's finding too (`type-literal`): the rule of W2-28 is among them.
    expect(scanCss("src/styles/a.css", ".row { font-size: 14px; }").map((finding) => finding.rule)).toContain("px-size");
    expect(scanCss("src/styles/a.css", ".row { padding: 13px; }")).toEqual([expect.objectContaining({ rule: "px-size" })]);
    expect(scanCss("src/styles/a.css", ".row { padding: 0.5rem 1rem; border: 1px solid; margin: 0; }")).toEqual([]);
    expect(scanCss("src/styles/a.css", "@import url(x.css);")).toHaveLength(2);
    expect(scanCss("src/styles/a.css", "@import url(x.css);").map((finding) => finding.rule)).toEqual(["css-fetch", "css-fetch"]);
    const sheets = listFiles("src/styles").filter((f) => f.endsWith(".css")).map((f) => "src/styles/" + f);
    expect(sheets).toEqual(expect.arrayContaining(["src/styles/base.css", "src/styles/stream.css", "src/styles/item.css"]));
    expect(sheets.flatMap((f) => scanCss(f, readText(f)))).toEqual([]);
  });

  it("theStyleSheetsCarryWhatSection8Asks", () => {
    const css = ["base", "stream", "item"].map((n) => readText("src/styles/" + n + ".css")).join("\n");
    for (const needed of ["@media (prefers-reduced-motion: reduce)", "touch-action: pan-y", "min-height: 2.75rem", "@media (min-width: 700px)", "@media (min-width: 1100px)"])
      expect(css, needed).toContain(needed);
  });

  it("theStripIsALiveRegionThatIsAlwaysThere", () => {
    const strip = readText("src/ui/item/Strip.tsx");
    expect(strip).toMatch(/aria-live="polite"/);
    expect(strip).toMatch(/role="status"/);
  });

  // The design, 7.7 point 2: what a message names is read from the list as
  // last committed to the DOM. The chat's list hands the record the two
  // values each render drew from, in a layout effect with no dependency list,
  // which so runs after every render of the list that reached the DOM; and
  // one helper takes the record's value, once, in the tap's own event.
  it("theListRecordsWhatItDrewAfterEveryRender", () => {
    const list = readText("src/ui/chat/MessageList.tsx");
    expect(list.split("\n").filter((line) => line.trim() === "useLayoutEffect(() => { drawn.commit(entries, listed); });")).toHaveLength(1);
    // The record is written nowhere else in the components, and no other effect of the list's writes it.
    const components = listFiles("src/ui").filter((f) => f.endsWith(".ts") || f.endsWith(".tsx")).map((f) => "src/ui/" + f);
    expect(components.flatMap((f) => readText(f).match(/\.commit\(/g) ?? [])).toHaveLength(1);
    expect(readText("src/ui/chat/tap.ts").match(/takeAtTap\(/g)).toHaveLength(1);
  });
});
