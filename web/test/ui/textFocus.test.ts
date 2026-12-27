// The focus of a text box on a touch screen (src/ui/textFocus.ts; CC-278, John's J282): the page gives none outside a gesture of his, lets a box
// go as it is hidden, and takes the focus from a box that has it with no keyboard as his finger comes down, so that the tap gives it anew. In a
// browser the same is read in e2e/typed-reply.spec.ts and question-broker.spec.ts; the keyboard itself no test here has.
import { describe, expect, it } from "vitest";
import { mayFocus, RAISE_MS, watchTextFocus } from "../../src/ui/textFocus";
import type { FocusEventSeen, FocusPage } from "../../src/ui/textFocus";
import { readText } from "../support/node";

// A page with one box, which has the focus from the moment 0 on, and what the watch did of it.
function page(tagName = "TEXTAREA") {
  const heard = new Map<string, (event: FocusEventSeen) => void>();
  const box = { tagName, blur: () => { state.blurs += 1; state.focused = null; } };
  const state = { blurs: 0, focused: box as typeof box | null, keyboard: false, hidden: false };
  const stands: FocusPage = {
    focused: () => state.focused, keyboard: () => state.keyboard, hidden: () => state.hidden,
    listen: (type, on) => {
      heard.set(type, on);
      return () => heard.delete(type);
    },
  };
  const fire = (type: string, timeStamp = 0, more: { target?: unknown; pointerType?: string } = {}): void => heard.get(type)?.({ type, timeStamp, target: box, ...more });
  const tap = (at: number, target: unknown = box, pointerType = "touch"): void => fire("pointerdown", at, { target, pointerType });
  return { state, stands, heard, box, fire, tap };
}

describe("a text box's focus on a touch screen", () => {
  it("thePageGivesItInsideAGestureOfHisAloneAndNeverWhileHidden", () => {
    expect(mayFocus({ touch: true, hidden: false, active: true })).toBe(true);
    expect(mayFocus({ touch: true, hidden: false, active: false })).toBe(false);
    expect(mayFocus({ touch: true, hidden: true, active: true })).toBe(false);
    // A browser that says nothing of gestures: the page gives it as it did.
    expect(mayFocus({ touch: true, hidden: false, active: undefined })).toBe(true);
    // Under a mouse or a trackpad nothing changed.
    for (const hidden of [true, false]) for (const active of [true, false]) expect(mayFocus({ touch: false, hidden, active })).toBe(true);
  });

  it("aTapOnABoxThatHasHadItAWhileWithNoKeyboardTakesItFirst", () => {
    const one = page();
    watchTextFocus(true, one.stands);
    one.fire("focusin", 5_000);
    one.tap(5_000 + RAISE_MS - 1);  // its keyboard may still be rising
    expect(one.state.blurs).toBe(0);
    one.tap(5_000 + RAISE_MS, {});  // elsewhere
    one.tap(5_000 + RAISE_MS, one.box, "mouse");
    expect(one.state.blurs).toBe(0);
    one.tap(5_000 + RAISE_MS);
    expect(one.state.blurs).toBe(1);
  });

  it("aBoxWithItsKeyboardOrWithKeysOfItsOwnKeepsIt", () => {
    const up = page();
    watchTextFocus(true, up.stands);
    up.state.keyboard = true;
    up.fire("input");
    up.tap(RAISE_MS);
    expect(up.state.blurs).toBe(0);
    // The keyboard went and the focus stayed: what was typed on the screen's own keyboard says nothing of a hardware one.
    up.state.keyboard = false;
    up.tap(RAISE_MS);
    expect(up.state.blurs).toBe(1);
    for (const key of ["keydown", "input"]) {
      const hard = page();
      watchTextFocus(true, hard.stands);
      hard.fire(key);
      hard.tap(RAISE_MS);
      hard.state.hidden = true;
      hard.fire("visibilitychange");
      expect([key, hard.state.blurs]).toEqual([key, 0]);
    }
  });

  it("asThePageIsHiddenABoxLetsItGoAndNothingElseDoes", () => {
    const one = page();
    watchTextFocus(true, one.stands);
    one.fire("visibilitychange");  // shown
    expect(one.state.blurs).toBe(0);
    one.state.hidden = true;
    one.state.keyboard = true;
    one.fire("visibilitychange");
    expect(one.state.blurs).toBe(1);
    one.fire("visibilitychange");  // nothing has the focus
    const button = page("BUTTON");
    watchTextFocus(true, button.stands);
    button.state.hidden = true;
    button.fire("visibilitychange");
    button.tap(RAISE_MS);
    expect([one.state.blurs, button.state.blurs]).toEqual([1, 0]);
  });

  it("underTheKeyboardAnItemScrollsAsAWholeSoThatItsFieldAndSendCanBeReached", () => {
    const sheet = readText("src/styles/item.css"), open = ':root[data-keyboard="open"] ';
    expect(sheet).toContain(open + ".item {\n  overflow: hidden auto;");
    expect(sheet).toContain(open + ".item > .bar {\n  position: sticky;\n  top: 0;\n}");
    expect(sheet).toContain(open + '.item:not([data-context-behind="true"]) > .panel {\n  max-height: none;\n  overflow-y: visible;\n}');
    expect(readText("src/ui/textFocus.ts")).toContain('(field.closest(".item-typed") ?? field).scrollIntoView({ block: "nearest" });');
  });

  it("itHearsNothingUnderAMouseAndNothingOnceEnded", () => {
    const mouse = page(), touch = page();
    watchTextFocus(false, mouse.stands);
    expect(mouse.heard.size).toBe(0);
    const end = watchTextFocus(true, touch.stands);
    expect([...touch.heard.keys()].sort()).toEqual(["focusin", "input", "keydown", "pointerdown", "visibilitychange"]);
    end();
    expect(touch.heard.size).toBe(0);
    expect(readText("src/ui/App.tsx")).toContain("useEffect(() => watchTextFocus(), []);");
    // An item's boxes and a chat's alone: a blur would have a field of Settings keep, or take away, what it holds. In a browser: e2e/settings.spec.ts.
    expect(readText("src/ui/textFocus.ts")).toContain('const WATCHED = ".item, .chat";');
    expect(readText("src/ui/textFocus.ts")).toContain("document.activeElement.closest(WATCHED) !== null ? document.activeElement : null)");
  });
});
