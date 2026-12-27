// The phone keyboard rule (the look-and-feel addendum, 3.3 and 14): what
// counts as a text field, what one measurement gives, what the watch writes on
// the root and when it measures again, and the offset of a swiped row.
import { beforeEach, describe, expect, it } from "vitest";
import { isTextField, isWriting, KEYBOARD_MIN_PX, measure, REMEASURE_MS, setHeld, setKept, setSwipe, watchViewport } from "../../src/ui/viewport";
import type { ViewportEnv } from "../../src/ui/viewport";
import { TestClock } from "../support/clock";
import { readText } from "../support/node";

type Target = "window" | "document" | "visualViewport";
type Focused = { tagName: string; type?: string; isContentEditable?: boolean } | null;
interface Page { innerHeight: number; viewport: { height: number; offsetTop: number } | null; focused: Focused }

// The browser as the watch sees it, over a clock the test moves: the test sets
// the page's heights and its focused element, and `fire` calls the listeners
// of one event.
class EnvStandIn implements ViewportEnv {
  readonly #clock: TestClock;
  #page: Page = { innerHeight: 0, viewport: null, focused: null };
  #listening: { target: Target; type: string; listener: () => void }[] = [];
  readonly #ran = new Set<unknown>();
  // How often a timer was cleared that had already run: such an id is no longer the caller's.
  clearedAfterRunning = 0;

  constructor(clock: TestClock) {
    this.#clock = clock;
  }

  set(page: Partial<Page>): void {
    this.#page = { ...this.#page, ...page };
  }

  fire(target: Target, type: string): void {
    for (const entry of [...this.#listening]) if (entry.target === target && entry.type === type) entry.listener();
  }

  // How many listeners stand.
  get listeners(): number {
    return this.#listening.length;
  }

  // Each listener that stands, as its target and its event, in order.
  get listening(): string[] {
    return this.#listening.map((entry) => entry.target + " " + entry.type).sort();
  }

  readonly visualViewport = (): { height: number; offsetTop: number } | null => this.#page.viewport;
  readonly innerHeight = (): number => this.#page.innerHeight;
  readonly focused = (): Focused => this.#page.focused;
  readonly listen = (target: Target, type: string, listener: () => void): (() => void) => {
    const entry = { target, type, listener };
    this.#listening.push(entry);
    return () => {
      this.#listening = this.#listening.filter((other) => other !== entry);
    };
  };
  readonly setTimeout = (fn: () => void, ms: number): unknown => {
    const id = this.#clock.setTimeout(() => {
      this.#ran.add(id);
      fn();
    }, ms);
    return id;
  };
  readonly clearTimeout = (id: unknown): void => {
    if (this.#ran.has(id)) this.clearedAfterRunning += 1;
    this.#clock.clearTimeout(id);
  };
}

// What the module may do to the root, recorded: the properties set on its
// style and its attributes. Both objects are frozen, so that a write of any
// other kind (a member of the style, a member of the element) throws.
type Root = HTMLElement & { readonly props: Record<string, string>; readonly attrs: Record<string, string> };

function rootStandIn(): Root {
  const props: Record<string, string> = {};
  const attrs: Record<string, string> = {};
  const standIn = Object.freeze({
    props,
    attrs,
    style: Object.freeze({
      setProperty: (name: string, value: string): void => {
        props[name] = value;
      },
      removeProperty: (name: string): void => {
        delete props[name];
      },
    }),
    setAttribute: (name: string, value: string): void => {
      attrs[name] = value;
    },
    removeAttribute: (name: string): void => {
      delete attrs[name];
    },
  });
  return standIn as unknown as Root;
}

// The seven events after which the watch measures (rule 4).
const EVENTS: readonly (readonly [Target, string])[] = [["window", "resize"], ["window", "pageshow"], ["document", "focusin"], ["document", "focusout"],
  ["document", "visibilitychange"], ["visualViewport", "resize"], ["visualViewport", "scroll"]];

describe("the phone keyboard rule", () => {
  let clock: TestClock;
  let env: EnvStandIn;
  let root: Root;

  beforeEach(() => {
    clock = new TestClock();
    env = new EnvStandIn(clock);
    root = rootStandIn();
  });

  it("aFocusedFieldEndsTheRootAtTheKeyboard", () => {
    env.set({ innerHeight: 844, viewport: { height: 844, offsetTop: 0 }, focused: null });
    watchViewport(root, env);
    expect(root.props).toEqual({ "--vvh": "844px", "--vvt": "0px" });
    env.set({ focused: { tagName: "TEXTAREA" }, viewport: { height: 508, offsetTop: 0 } }); env.fire("visualViewport", "resize");   // iOS: the layout viewport stays
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "508px", "--vvt": "0px" }, { "data-keyboard": "open" }]);
    env.set({ viewport: { height: 508, offsetTop: 41.6 } }); env.fire("visualViewport", "scroll");
    expect(root.props["--vvt"]).toBe("42px");
  });

  it("anAndroidKeyboardThatShrinksTheWindowIsSeenByTheOtherSign", () => {
    env.set({ innerHeight: 844, viewport: { height: 844, offsetTop: 0 }, focused: null });
    watchViewport(root, env);
    env.set({ focused: { tagName: "INPUT", type: "text" } }); env.fire("document", "focusin");
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "844px", "--vvt": "0px" }, {}]);
    env.set({ innerHeight: 500, viewport: { height: 500, offsetTop: 0 } }); env.fire("window", "resize");   // Android: the window itself shrinks
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "500px", "--vvt": "0px" }, { "data-keyboard": "open" }]);
  });

  it("aHardwareKeyboardHidesNothing", () => {
    env.set({ innerHeight: 844, viewport: { height: 844, offsetTop: 0 }, focused: null });
    watchViewport(root, env);
    env.set({ focused: { tagName: "TEXTAREA" } }); env.fire("document", "focusin");
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "844px", "--vvt": "0px" }, {}]);
    env.set({ viewport: { height: 724, offsetTop: 0 } }); env.fire("visualViewport", "resize");   // lost exactly 120
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "724px", "--vvt": "0px" }, {}]);
    env.set({ viewport: { height: 723, offsetTop: 0 } }); env.fire("visualViewport", "resize");   // lost 121
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "723px", "--vvt": "0px" }, { "data-keyboard": "open" }]);

    // A window that changed its height with no field in focus is the new rest: a field focused after it has lost nothing.
    env.set({ focused: null, innerHeight: 390, viewport: { height: 390, offsetTop: 0 } }); env.fire("window", "resize");
    env.set({ focused: { tagName: "TEXTAREA" } }); env.fire("document", "focusin");
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "390px", "--vvt": "0px" }, {}]);

    // The same edge by the other sign, and the floor's own number.
    expect(KEYBOARD_MIN_PX).toBe(120);
    const whole = { height: 724, offsetTop: 0 };
    expect(measure({ viewport: whole, innerHeight: 724, restHeight: 844, textField: true })).toEqual({ vvh: "724px", vvt: "0px", keyboard: false });
    expect(measure({ viewport: { height: 723, offsetTop: 0 }, innerHeight: 723, restHeight: 844, textField: true })).toEqual({ vvh: "723px", vvt: "0px", keyboard: true });
    // With no text field in focus nothing lost is a keyboard, and the root is the window's height.
    expect(measure({ viewport: { height: 508, offsetTop: 12 }, innerHeight: 844, restHeight: 844, textField: false })).toEqual({ vvh: "844px", vvt: "0px", keyboard: false });
    expect(measure({ viewport: null, innerHeight: 844, restHeight: 844, textField: true })).toBeNull();
  });

  it("afterTheKeyboardClosesTheRootIsWholeAgain", async () => {
    env.set({ innerHeight: 844, viewport: { height: 844, offsetTop: 0 }, focused: null });
    watchViewport(root, env);
    env.set({ focused: { tagName: "TEXTAREA" }, viewport: { height: 508, offsetTop: 0 } }); env.fire("visualViewport", "resize");
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "508px", "--vvt": "0px" }, { "data-keyboard": "open" }]);
    // iOS: the field loses focus, the visual viewport stays short and sends no event.
    // The page moves nothing yet: the click of the tap that took the focus is still to come, on the control he sees (CC-278).
    env.set({ focused: null }); env.fire("document", "focusout");
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "508px", "--vvt": "0px" }, { "data-keyboard": "open" }]);
    await clock.advance(100);
    expect([root.props, root.attrs]).toEqual([{ "--vvh": "844px", "--vvt": "0px" }, {}]);
  });

  it("itMeasuresAtOnceAndThreeTimesAfterEachEvent", async () => {
    expect([...REMEASURE_MS]).toEqual([100, 350, 800]);
    env.set({ innerHeight: 844, viewport: { height: 844, offsetTop: 0 }, focused: { tagName: "TEXTAREA" } });
    watchViewport(root, env);
    expect([root.props["--vvh"], clock.pending]).toEqual(["844px", 0]);

    env.fire("window", "resize");
    expect(clock.pending).toBe(3);
    env.set({ viewport: { height: 508, offsetTop: 0 } });                // the viewport changes with no event
    await clock.advance(99);
    expect([root.props["--vvh"], root.attrs]).toEqual(["844px", {}]);
    await clock.advance(1);                                              // the 100 ms measure
    expect([root.props["--vvh"], root.attrs, clock.pending]).toEqual(["508px", { "data-keyboard": "open" }, 2]);

    await clock.advance(100);                                            // a second event at 200 ms
    env.fire("window", "resize");
    expect(clock.pending).toBe(3);                                       // the first event's 350 and 800 are gone
    env.set({ viewport: { height: 600, offsetTop: 0 } });
    await clock.advance(100);                                            // the second event's 100, at 300 ms
    expect([root.props["--vvh"], clock.pending]).toEqual(["600px", 2]);
    env.set({ viewport: { height: 610, offsetTop: 0 } });
    await clock.advance(50);                                             // 350 ms, where the first event's 350 would have run
    expect([root.props["--vvh"], clock.pending]).toEqual(["600px", 2]);
    await clock.advance(200);                                            // the second event's 350, at 550 ms
    expect([root.props["--vvh"], clock.pending]).toEqual(["610px", 1]);
    env.set({ viewport: { height: 620, offsetTop: 0 } });
    await clock.advance(250);                                            // 800 ms, where the first event's 800 would have run
    expect([root.props["--vvh"], clock.pending]).toEqual(["610px", 1]);
    await clock.advance(200);                                            // 800 ms after the second event
    expect([root.props["--vvh"], clock.pending]).toEqual(["620px", 0]);
    expect(env.clearedAfterRunning).toBe(0);                             // only what had not run was cleared

    // Each of the seven events starts a measurement, at once but for a focusout's, and its three timers.
    expect(env.listening).toEqual(EVENTS.map(([target, type]) => target + " " + type).sort());
    let height = 300;
    for (const [target, type] of EVENTS) {
      height += 1;
      env.set({ viewport: { height, offsetTop: 0 } });
      env.fire(target, type);
      expect([root.props["--vvh"], clock.pending], target + " " + type).toEqual([(type === "focusout" ? height - 1 : height) + "px", 3]);
      await clock.advance(800);
      expect(root.props["--vvh"], target + " " + type).toBe(height + "px");
      expect(clock.pending, target + " " + type).toBe(0);
    }
    // Every other event starts none.
    env.set({ viewport: { height: 400, offsetTop: 0 } });
    env.fire("window", "scroll");
    env.fire("document", "keydown");
    expect([root.props["--vvh"], clock.pending, env.clearedAfterRunning]).toEqual(["307px", 0, 0]);
  });

  it("withoutAVisualViewportNothingIsSet", async () => {
    env.set({ innerHeight: 844, viewport: null, focused: { tagName: "TEXTAREA" } });
    watchViewport(root, env);
    expect([root.props, root.attrs]).toEqual([{}, {}]);
    for (const [target, type] of EVENTS) {
      env.fire(target, type);
      expect([root.props, root.attrs], target + " " + type).toEqual([{}, {}]);
    }
    await clock.advance(800);
    expect([root.props, root.attrs, clock.pending]).toEqual([{}, {}, 0]);
  });

  it("endingItRemovesEveryListenerAndTimer", () => {
    env.set({ innerHeight: 844, viewport: { height: 844, offsetTop: 0 }, focused: null });
    const end = watchViewport(root, env);
    env.fire("window", "resize");
    expect([env.listeners, clock.pending]).toEqual([7, 3]);
    end();
    expect([env.listeners, clock.pending]).toEqual([0, 0]);
    // A later event writes nothing, and the properties stay as they were left.
    env.set({ innerHeight: 500, viewport: { height: 500, offsetTop: 0 } });
    for (const [target, type] of EVENTS) env.fire(target, type);
    expect([root.props, root.attrs, clock.pending]).toEqual([{ "--vvh": "844px", "--vvt": "0px" }, {}, 0]);
  });

  // The offset is written on the element it is handed, the row being swiped, and the function names no element of its own (audit 1, row 5): it
  // stood on the document's root, where each move of the finger had every element of the page styled again.
  it("aSwipesOffsetIsWrittenOnTheRowItIsHandedInWholePixels", () => {
    const row = root;
    setSwipe(100.4, row); expect(row.props["--swipe"]).toBe("100px");
    setSwipe(-56.6, row); expect(row.props["--swipe"]).toBe("-57px");
    setSwipe(-0.4, row); expect(row.props["--swipe"]).toBe("0px");     // no signed zero
    expect([row.props, row.attrs]).toEqual([{ "--swipe": "0px" }, {}]);
    // The end of a swipe is no offset to write: the row keeps its last one, which the release's motion starts from (audit 1, row 6).
    const text = readText("src/ui/viewport.ts");
    expect(text).toContain("export function setSwipe(px: number, row: HTMLElement): void {");
    expect(text).not.toContain("document.documentElement");
    expect(readText("src/main.tsx").match(/setSwipe/g)).toBeNull();
  });

  // The room held at the foot of the Inbox's list (look/extent.ts): its height is written on the room it is handed, in whole pixels, and on nothing else.
  it("theHeldRoomsHeightIsWrittenOnTheRoomItIsHandedInWholePixels", () => {
    const room = root;
    setHeld(178, room); expect(room.props["--held"]).toBe("178px");
    setHeld(127.4, room); expect(room.props["--held"]).toBe("127px");
    setHeld(0, room);
    expect([room.props, room.attrs]).toEqual([{ "--held": "0px" }, {}]);
    expect(readText("src/ui/viewport.ts")).toContain("export function setHeld(px: number, room: HTMLElement): void {");
    expect(readText("src/main.tsx").match(/setHeld/g)).toBeNull();
  });

  // The height a row keeps while its text is away or it reads otherwise than it stood (look/keptBox.ts): written on the row it is handed, to a
  // hundredth of a pixel, since a row's height is seldom a whole number of them and a row held a part of one short would move every row under it.
  // A row that keeps none has the property taken from it: the sheet's rule for a held row makes the height its greatest too, and a height of
  // nothing written there would cut the row to nothing.
  it("aKeptRowsHeightIsWrittenOnTheRowItIsHandedToAHundredthOfAPixel", () => {
    const row = root;
    setKept(154.296875, row); expect(row.props["--kept"]).toBe("154.3px");
    setKept(183, row); expect(row.props["--kept"]).toBe("183px");
    setKept(0, row);
    expect([row.props, row.attrs]).toEqual([{}, {}]);
    expect(readText("src/ui/viewport.ts")).toContain("export function setKept(px: number, row: HTMLElement): void {");
  });

  it("whatCountsAsATextField", () => {
    for (const el of [{ tagName: "TEXTAREA" }, { tagName: "INPUT" }, { tagName: "INPUT", type: "search" }, { tagName: "INPUT", type: "password" }, { tagName: "DIV", isContentEditable: true }])
      expect(isTextField(el), JSON.stringify(el)).toBe(true);
    for (const el of [{ tagName: "BUTTON" }, { tagName: "INPUT", type: "checkbox" }, { tagName: "INPUT", type: "submit" }, { tagName: "SELECT" }, { tagName: "A" }, null])
      expect(isTextField(el), JSON.stringify(el)).toBe(false);
    // Each of the seven types that take text, by name.
    for (const type of ["text", "search", "url", "tel", "email", "password", "number"]) expect(isTextField({ tagName: "INPUT", type }), type).toBe(true);
  });

  // What holds a screen from being cleared at an empty Inbox (App.tsx): his writing, a text field with the focus that holds something. The caret
  // resting in an empty field is none, as in a chat's composer once its message is sent; nor is a checkbox, whatever it holds.
  it("whatCountsAsHisWriting", () => {
    for (const el of [{ tagName: "TEXTAREA", value: "a draft" }, { tagName: "INPUT", value: "x" }, { tagName: "INPUT", type: "search", value: "lane" }, { tagName: "DIV", isContentEditable: true, textContent: "words" }])
      expect(isWriting(el), JSON.stringify(el)).toBe(true);
    for (const el of [{ tagName: "TEXTAREA", value: "" }, { tagName: "TEXTAREA", value: "  \n " }, { tagName: "INPUT", value: "" }, { tagName: "DIV", isContentEditable: true, textContent: "" },
      { tagName: "INPUT", type: "checkbox", value: "on" }, { tagName: "BUTTON", value: "send", textContent: "Send" }, { tagName: "DIV", textContent: "a row's words" }, { tagName: "TEXTAREA" }, null])
      expect(isWriting(el), JSON.stringify(el)).toBe(false);
  });
});
