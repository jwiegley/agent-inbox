// By which hand John last did something on the page (src/ui/look/hand.ts),
// and what the three screens that have a menu make of it as they give the
// focus back to the control that opened one: brought into view after a key,
// and moving nothing after a pointer. The rule is core's
// (core/stream/over.ts's openerComesIntoView, held by over.test.ts); here are
// the kinds of event, the watch on a stand-in for the document, and the
// wiring. That a list scrolled away from a row whose menu stands open stays
// where it was scrolled to when a press shuts the menu, and comes back to
// the row when Escape does, is read in a browser (e2e/stream.spec.ts).
import { describe, expect, it } from "vitest";
import { HAND_EVENTS, handOf, lastHand, watchHand } from "../../src/ui/look/hand";
import type { HandTarget } from "../../src/ui/look/hand";
import { readText } from "../support/node";

// The document as the watch sees it: its listeners, each with how it was added, and a way to call those of one type.
class TargetStandIn implements HandTarget {
  readonly listeners: { type: string; listener: (event: { type: string }) => void; capture: boolean; passive: boolean }[] = [];
  readonly removed: string[] = [];

  readonly addEventListener = (type: string, listener: (event: { type: string }) => void, options: { capture: boolean; passive: boolean }): void => {
    this.listeners.push({ type, listener, ...options });
  };

  readonly removeEventListener = (type: string, listener: (event: { type: string }) => void, options: { capture: boolean }): void => {
    const at = this.listeners.findIndex((one) => one.type === type && one.listener === listener && one.capture === options.capture);
    if (at < 0) return;
    this.listeners.splice(at, 1);
    this.removed.push(type);
  };

  fire(type: string): void {
    for (const one of [...this.listeners]) if (one.type === type) one.listener({ type });
  }
}

describe("the hand that did the last thing", () => {
  it("aKeyIsAKeyAndAPressATouchAndTheWheelAreAPointer", () => {
    expect(handOf("keydown")).toBe("key");
    expect(["pointerdown", "touchstart", "wheel"].map(handOf)).toEqual(["pointer", "pointer", "pointer"]);
    // What comes of a hand without being one, and what is no event of the watch's: neither.
    for (const type of ["keyup", "click", "scroll", "pointermove", "pointerup", "focusin", "mousedown", "KEYDOWN", ""]) expect(handOf(type), type).toBeNull();
    expect([...HAND_EVENTS].sort()).toEqual(["keydown", "pointerdown", "touchstart", "wheel"]);
    expect(HAND_EVENTS.map(handOf)).not.toContain(null);
  });

  it("theWatchHearsEachHandBeforeAnyControlAndKeepsTheBrowserFromNothing", () => {
    const page = new TargetStandIn();
    const stop = watchHand(page);
    // One listener for each kind, in the capture phase, so that it hears before the control the event is for, and passive, so that it can stop nothing.
    expect(page.listeners.map((one) => [one.type, one.capture, one.passive])).toEqual(HAND_EVENTS.map((type) => [type, true, true]));
    page.fire("keydown");
    expect(lastHand()).toBe("key");
    page.fire("wheel");
    expect(lastHand()).toBe("pointer");
    page.fire("keydown");
    page.fire("pointerdown");
    expect(lastHand()).toBe("pointer");
    page.fire("keydown");
    page.fire("touchstart");
    expect(lastHand()).toBe("pointer");
    // The last of two is the one that counts: the wheel under an open menu, and then Escape.
    page.fire("wheel");
    page.fire("keydown");
    expect(lastHand()).toBe("key");
    stop();
    expect([page.listeners, [...page.removed].sort()]).toEqual([[], ["keydown", "pointerdown", "touchstart", "wheel"]]);
    // Nothing is heard once the watch has stopped.
    page.fire("pointerdown");
    expect(lastHand()).toBe("key");
  });

  // The wiring: the app watches for as long as it is mounted, and each of the three screens that have a menu gives the focus back by the two rules of core.
  it("theThreeMenusGiveTheirOpenerTheFocusWithNoScrollAfterAPointer", () => {
    expect(readText("src/ui/App.tsx")).toContain("useEffect(() => watchHand(), []);");
    for (const [file, opener] of [["src/ui/stream/StreamScreen.tsx", "opener"], ["src/ui/item/ItemScreen.tsx", "opener"], ["src/ui/chat/ChatScreen.tsx", "menuOpener"]] as const) {
      const text = readText(file);
      expect(text, file).toContain("if (focusGoesBack(focusAtShut(document.activeElement, document.body))) " + opener + ".current?.focus({ preventScroll: !openerComesIntoView(lastHand()) });\n      " + opener + ".current = null;");
      // And by no other call: the control that opened a menu is given the focus in that one place.
      expect(text.match(new RegExp(opener + "\\.current\\?\\.focus\\(", "g")), file).toHaveLength(1);
    }
    // The module keeps an event's kind and nothing else of it, and stops no event.
    const hand = readText("src/ui/look/hand.ts");
    expect(hand).not.toMatch(/preventDefault|stopPropagation|stopImmediatePropagation|\.key\b|\.target\b|clientX|clientY/);
    expect(hand).toContain("{ capture: true, passive: true }");
  });
});
