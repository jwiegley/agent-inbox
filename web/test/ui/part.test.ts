// The part of a chat's screen a press or a focus landed on (the fix wave's
// W11): what the screen hands core's record of whether John writes
// (core/chat/writing.ts). The elements are stand-ins, since Vitest runs
// without a DOM: each has a parent, a tag and, where it carries one, its
// `data-part`, and answers `closest` for the two selectors the function
// asks: `dialog`, and a list of `[data-part="value"]`.
import { describe, expect, it } from "vitest";
import { partOf, takerOf } from "../../src/ui/chat/part";

// An element: under `parent`, of the tag `tag`, marked with `part` where it has one.
class ElementStandIn {
  readonly asked: string[] = [];

  constructor(readonly parent: ElementStandIn | null, readonly tag: string, readonly part: string | null = null) {}

  getAttribute(name: string): string | null {
    return name === "data-part" ? this.part : null;
  }

  // The nearest of this element and those it stands in that `selector` matches, of the two selectors the function asks.
  closest(selector: string): ElementStandIn | null {
    this.asked.push(selector);
    const values = [...selector.matchAll(/\[data-part="([^"]+)"\]/g)].map((match) => match[1]);
    if (selector !== "dialog" && values.length === 0) throw new Error("a selector the stand-in does not know: " + selector);
    for (let at: ElementStandIn | null = this; at !== null; at = at.parent) {
      if (selector === "dialog" ? at.tag === "dialog" : at.part !== null && values.includes(at.part)) return at;
    }
    return null;
  }
}

describe("the part of the chat's screen an element stands in", () => {
  const chat = new ElementStandIn(null, "div");
  const list = new ElementStandIn(chat, "div");
  const message = new ElementStandIn(list, "article");
  const bottom = new ElementStandIn(chat, "div", "bottom");
  const panel = new ElementStandIn(bottom, "section");

  it("theNearestMarkSaysThePart", () => {
    // The composer's field is marked, and stands in the bottom: its own mark is the nearest.
    expect(partOf(new ElementStandIn(panel, "textarea", "composer"))).toBe("composer");
    // The bottom's root, and everything in it that carries no mark: Send, a chip, a pinned option and the label inside it.
    const option = new ElementStandIn(new ElementStandIn(bottom, "div"), "button");
    expect([partOf(bottom), partOf(new ElementStandIn(panel, "button")), partOf(option), partOf(new ElementStandIn(option, "span"))])
      .toEqual(["bottom", "bottom", "bottom", "bottom"]);
    // Undo and Send again under a message, and the label inside one.
    const undo = new ElementStandIn(message, "button", "list-control");
    expect([partOf(undo), partOf(new ElementStandIn(undo, "span"))]).toEqual(["listControl", "listControl"]);
  });

  it("whatStandsInADialogIsTheBottoms", () => {
    // The confirmation and a pinned question's sheet stand over the chat, outside the bottom's element.
    const dialog = new ElementStandIn(chat, "dialog");
    expect([partOf(dialog), partOf(new ElementStandIn(new ElementStandIn(dialog, "form"), "button"))]).toEqual(["bottom", "bottom"]);
  });

  it("anythingElseAndNoTargetIsElsewhere", () => {
    // The list, a message's text, the bar, the screen itself.
    expect([partOf(list), partOf(message), partOf(new ElementStandIn(message, "p")), partOf(new ElementStandIn(chat, "header")), partOf(chat)])
      .toEqual(["elsewhere", "elsewhere", "elsewhere", "elsewhere", "elsewhere"]);
    // A `data-part` of another value is no mark of a chat's part: where it stands under none, it is elsewhere.
    expect(partOf(new ElementStandIn(chat, "div", "sidebar"))).toBe("elsewhere");
    // No target, and a target that is no element: the window, the document, a value of no kind.
    for (const none of [null, undefined, {}, { closest: 3 }, "div", 7]) expect(partOf(none)).toBe("elsewhere");
  });

  // An icon's shape carries a `data-part` for its sheet (ui/Icon.tsx), and a press on a button may land on it: it is passed
  // over for the mark of the part the button stands in.
  it("anotherElementsDataPartIsPassedOver", () => {
    const send = new ElementStandIn(panel, "button");
    const shape = new ElementStandIn(new ElementStandIn(send, "svg"), "path", "up");
    const undo = new ElementStandIn(message, "button", "list-control");
    expect([partOf(shape), partOf(new ElementStandIn(new ElementStandIn(undo, "svg"), "path", "down"))]).toEqual(["bottom", "listControl"]);
    expect(partOf(new ElementStandIn(new ElementStandIn(new ElementStandIn(chat, "dialog"), "svg"), "path", "up"))).toBe("bottom");
  });

  it("aMarkIsAskedBeforeADialog", () => {
    // A field marked as the composer inside a dialog would be the composer: the mark is the nearer word.
    const asked = new ElementStandIn(new ElementStandIn(chat, "dialog"), "textarea", "composer");
    expect([partOf(asked), asked.asked]).toEqual(["composer", ['[data-part="composer"], [data-part="bottom"], [data-part="list-control"]']]);
  });

  // What took the focus the composer lost, of its blur's related target: null where nothing took it.
  it("whatTookTheFocusIsItsPartAndNothingIsNone", () => {
    expect([takerOf(null), takerOf(undefined)]).toEqual([null, null]);
    expect([takerOf(new ElementStandIn(panel, "button")), takerOf(new ElementStandIn(message, "button", "list-control")), takerOf(list)])
      .toEqual(["bottom", "listControl", "elsewhere"]);
  });
});
