// A sheet's scrim (the polish wave's audit 2, row 8; the dialog guide's
// pointer pair): a sheet closes by its scrim only where the press came down
// outside the sheet's box and was let go outside it. A text selection
// dragged out of a field and let go over the scrim began inside, and closes
// nothing. And the wiring of the one hook that opens a sheet: the scrim is
// heard by the page in every browser, at the press's click.
import { describe, expect, it } from "vitest";
import { outsideBox, ScrimPress } from "../../src/ui/look/scrimPress";
import { listFiles, readText } from "../support/node";

const BOX = { left: 100, right: 500, top: 200, bottom: 600 };
const SCRIM = { clientX: 50, clientY: 50 }, FIELD = { clientX: 300, clientY: 400 };

describe("a press on a sheet's scrim", () => {
  it("aPointIsOutsideABoxPastAnyOfItsEdges", () => {
    for (const at of [{ clientX: 99, clientY: 400 }, { clientX: 501, clientY: 400 }, { clientX: 300, clientY: 199 }, { clientX: 300, clientY: 601 }, SCRIM])
      expect(outsideBox(at, BOX), JSON.stringify(at)).toBe(true);
    // On an edge, and anywhere within: inside.
    for (const at of [{ clientX: 100, clientY: 200 }, { clientX: 500, clientY: 600 }, FIELD]) expect(outsideBox(at, BOX), JSON.stringify(at)).toBe(false);
    // A measure that is no number is outside nothing: what cannot be shown to be on the scrim closes no sheet.
    expect(outsideBox({ clientX: Number.NaN, clientY: 50 }, BOX)).toBe(false);
    expect(outsideBox(SCRIM, { ...BOX, left: Number.NaN })).toBe(false);
  });

  it("aPressAndItsReleaseBothOnTheScrimCloseTheSheetOnce", () => {
    const press = new ScrimPress();
    press.down(true, SCRIM, BOX);
    expect(press.click(true, { clientX: 60, clientY: 70 }, BOX)).toBe(true);
    // The press is spent: a click that no press of its own came before closes nothing.
    expect(press.click(true, SCRIM, BOX)).toBe(false);
  });

  it("aSelectionDraggedOutOfAFieldAndLetGoOverTheScrimClosesNothing", () => {
    const press = new ScrimPress();
    // The press came down on the field: its target is the field, and its place is inside the box.
    press.down(false, FIELD, BOX);
    // The browser gives the click to what holds both ends, the dialog itself, at the place of the release.
    expect(press.click(true, SCRIM, BOX)).toBe(false);
    // And down on the dialog's own padding, inside its box, the same.
    press.down(true, { clientX: 102, clientY: 202 }, BOX);
    expect(press.click(true, SCRIM, BOX)).toBe(false);
  });

  it("aPressOnTheScrimLetGoInsideTheSheetClosesNothing", () => {
    const press = new ScrimPress();
    press.down(true, SCRIM, BOX);
    expect(press.click(true, FIELD, BOX)).toBe(false);
    press.down(true, SCRIM, BOX);
    // A click on a control of the sheet is no click on the dialog itself, wherever it is.
    expect(press.click(false, SCRIM, BOX)).toBe(false);
    // Each press is judged alone: the one after it closes.
    press.down(true, SCRIM, BOX);
    expect(press.click(true, SCRIM, BOX)).toBe(true);
  });

  // No dialog of the app says `closedby`: a browser that hears the scrim
  // itself closes the sheet as the pointer lifts, and in WebKit a finger's
  // click then lands on what stood behind the scrim (useModal.ts; seen in a
  // browser, e2e/polish.spec.ts). The hook hears the press and its click,
  // asks `onClose` at a `close` it did not make, and takes its listeners
  // off before it closes the dialog itself.
  it("theScrimIsHeardByTheHookAndByNoBrowser", () => {
    const sources = listFiles("src").filter((file) => file.endsWith(".ts") || file.endsWith(".tsx")).map((file) => "src/" + file);
    expect(sources.length).toBeGreaterThan(100);
    // The lines of a file that are code: a comment may name the attribute, to say why it is not there.
    const code = (file: string): string => readText(file).split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
    expect(sources.filter((file) => /closedby/i.test(code(file)))).toEqual([]);
    const hook = readText("src/ui/look/useModal.ts");
    for (const kind of ["cancel", "close", "pointerdown", "click"]) {
      expect(hook, kind).toContain('el.addEventListener("' + kind + '", ');
      expect(hook, kind).toContain('el.removeEventListener("' + kind + '", ');
    }
    expect(hook.indexOf('el.removeEventListener("close", closed);')).toBeLessThan(hook.indexOf("if (el.open) el.close();"));
    expect(hook).toContain("if (press.click(event.target === el, event, el.getBoundingClientRect())) close.current();");
  });

  // The hook counts the sheets that stand open, one more as it opens a
  // dialog and one fewer as its component goes, and the page's notice waits
  // while any stands (the polish wave's audit 1, row 13; the waiting is
  // core's, test/core/notice.test.ts). Every sheet of the app opens by this
  // hook, so the count is of them all.
  it("theHookCountsTheSheetsThatStandOpenAndTheNoticeWaitsForThem", () => {
    const hook = readText("src/ui/look/useModal.ts");
    expect(hook).toContain("export const sheetsOpen = new Cell<number>(0);");
    expect(hook).toContain("    if (!el.open) el.showModal();\n    sheetsOpen.set(sheetsOpen.get() + 1);\n    return () => {\n      sheetsOpen.set(Math.max(0, sheetsOpen.get() - 1));");
    expect(hook.match(/sheetsOpen\.set\(/g)).toHaveLength(2);
    const app = readText("src/ui/App.tsx");
    expect(app).toContain('const heed = (open: number): void => notices.yieldTo(open > 0, "sheet");\n    heed(sheetsOpen.get());\n    const unsubscribe = sheetsOpen.subscribe(heed);');
    expect(app).toContain('      unsubscribe();\n      notices.yieldTo(false, "sheet");');
    // No component opens a dialog but through the hook: the only showModal of the page's sources is its own.
    const sources = listFiles("src").filter((file) => file.endsWith(".ts") || file.endsWith(".tsx")).map((file) => "src/" + file);
    expect(sources.filter((file) => /\.showModal\(/.test(readText(file)))).toEqual(["src/ui/look/useModal.ts"]);
  });
});
