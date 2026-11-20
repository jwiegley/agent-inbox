// Whether John writes in a chat (the system design's S7.2; the fix wave's
// W11, the parked finding F3 as widened): while he does, the questions
// pinned over the composer are collapsed, so that the messages keep their
// room. Writing begins with the composer's focus, and ends when the press or
// the focus leaves the chat's bottom and the list's write controls, never at
// a press on one of those: a panel that opened out under such a press moved
// the control away from under the pointer before the hand's mouseup, and the
// press was taken by nothing.
//
// This client's own cases: the native screen collapsed its panels by the
// keyboard's coming and going, and no Swift test names the rule. What a
// press or a focus landed on is the screen's to say, by the part of the chat
// it stands in (ui/chat/part.ts, with its own cases).
import { describe, expect, it } from "vitest";
import { Writing } from "../../../src/core/chat/writing";
import type { ChatPart } from "../../../src/core/chat/writing";

// A record whose composer has the focus, and how often it said to draw again since.
function begun(): { writing: Writing; told: () => number } {
  const writing = new Writing();
  writing.focused("composer");
  const from = writing.changes.get();
  return { writing, told: () => writing.changes.get() - from };
}

// The two parts whose controls John presses while he writes.
const KEPT: readonly ChatPart[] = ["bottom", "listControl"];

describe("whether John writes in a chat", () => {
  it("theComposersFocusBeginsWriting", () => {
    const writing = new Writing();
    expect([writing.drawn(true), writing.changes.get()]).toEqual([false, 0]);
    writing.focused("composer");
    expect([writing.drawn(true), writing.changes.get()]).toEqual([true, 1]);
    // The focus told of again, as by a press in the field that has it, changes nothing, and nothing is drawn again for it.
    writing.pressed("composer");
    writing.focused("composer");
    writing.released();
    expect([writing.drawn(true), writing.changes.get()]).toEqual([true, 1]);
    // No other part's focus or press begins it.
    for (const part of ["bottom", "listControl", "elsewhere"] as const) {
      const other = new Writing();
      other.focused(part);
      other.pressed(part);
      other.released();
      expect([part, other.drawn(true), other.changes.get()]).toEqual([part, false, 0]);
    }
  });

  // F3: a press on a control of the bottom, a pinned option, a chip, Send, Done for now, a confirmation's or a sheet's.
  it("aPressOnTheBottomWhileWritingKeepsWriting", () => {
    // The button takes the focus, as in Chromium: the composer's blur names the bottom.
    const taken = begun();
    taken.writing.pressed("bottom");
    taken.writing.blurred("bottom");
    taken.writing.focused("bottom");
    expect(taken.writing.drawn(true)).toBe(true);
    taken.writing.released();
    expect([taken.writing.drawn(true), taken.told()]).toEqual([true, 0]);
    // Nothing takes the focus, as WebKit gives a button none at a click: the pointer is down on the bottom, and that keeps it.
    const none = begun();
    none.writing.pressed("bottom");
    none.writing.blurred(null);
    expect(none.writing.drawn(true)).toBe(true);
    none.writing.released();
    expect([none.writing.drawn(true), none.told()]).toEqual([true, 0]);
    // The focus going from control to control of the bottom, as by Tab, keeps it too.
    const tabbed = begun();
    tabbed.writing.blurred("bottom");
    tabbed.writing.focused("bottom");
    tabbed.writing.focused("bottom");
    expect([tabbed.writing.drawn(true), tabbed.told()]).toEqual([true, 0]);
  });

  // S4 and S19: Send again and Undo under a message stand in the list, and a press on one is no more the end of writing.
  it("aPressOnAWriteControlOfTheListKeepsWriting", () => {
    const taken = begun();
    taken.writing.pressed("listControl");
    taken.writing.blurred("listControl");
    taken.writing.focused("listControl");
    taken.writing.released();
    expect([taken.writing.drawn(true), taken.told()]).toEqual([true, 0]);
    const none = begun();
    none.writing.pressed("listControl");
    none.writing.blurred(null);
    none.writing.released();
    expect([none.writing.drawn(true), none.told()]).toEqual([true, 0]);
  });

  // The residual round's E1: WebKit gives a button no focus at a press, and the list can take it (it is focusable): at a
  // press on Send again or on a message's Undo the composer's blur names the list, and a focusin on the list follows, both
  // while the pointer is down on the control. Were writing to end there, the panels would open out and the press land on
  // a control that waits, and for an Undo the hold's seconds run on.
  it("aBlurToTheListAndAFocusOnItUnderAHeldPressKeepWriting", () => {
    for (const part of KEPT) {
      const { writing, told } = begun();
      writing.pressed(part);
      writing.blurred("elsewhere");
      expect([part, "blur", writing.drawn(true)]).toEqual([part, "blur", true]);
      writing.focused("elsewhere");
      expect([part, "focus", writing.drawn(true)]).toEqual([part, "focus", true]);
      // The release ends nothing by itself.
      writing.released();
      expect([part, writing.drawn(true), told()]).toEqual([part, true, 0]);
      // What comes next decides, as the rules say: the focus is in the list, and a focus elsewhere with no pointer down ends writing.
      writing.focused("elsewhere");
      expect([part, writing.drawn(true), told()]).toEqual([part, false, 1]);
    }
  });

  it("theSameBlurAndFocusWithNoPointerDownOnAControlEndWriting", () => {
    // No pointer down at all: the focus went into the list by Tab.
    const tabbed = begun();
    tabbed.writing.blurred("elsewhere");
    expect([tabbed.writing.drawn(true), tabbed.told()]).toEqual([false, 1]);
    // A pointer that was down on a control and was lifted keeps nothing afterwards, of the blur and of the focus.
    for (const part of KEPT) {
      const lifted = begun();
      lifted.writing.pressed(part);
      lifted.writing.released();
      lifted.writing.blurred("elsewhere");
      expect([part, "blur", lifted.writing.drawn(true), lifted.told()]).toEqual([part, "blur", false, 1]);
      const focused = begun();
      focused.writing.pressed(part);
      focused.writing.blurred(part);
      focused.writing.released();
      focused.writing.focused("elsewhere");
      expect([part, "focus", focused.writing.drawn(true), focused.told()]).toEqual([part, "focus", false, 1]);
    }
    // A pointer down in the composer or elsewhere is on no control: the blur to the list ends writing under it.
    for (const part of ["composer", "elsewhere"] as const) {
      const other = begun();
      other.writing.pressed(part);
      other.writing.blurred("elsewhere");
      expect([part, other.writing.drawn(true)]).toEqual([part, false]);
    }
  });

  it("aPressElsewhereEndsWriting", () => {
    // On the list's text or its padding, on the bar, anywhere that is neither the bottom nor a write control of the list:
    // on a desktop the composer's blur follows the press, to what took the focus or to nothing, and ends writing, the
    // pointer being down on no control.
    for (const to of ["elsewhere", null] as const) {
      const { writing, told } = begun();
      writing.pressed("elsewhere");
      writing.blurred(to);
      expect([to, writing.drawn(true), told()]).toEqual([to, false, 1]);
      writing.released();
      expect([to, writing.drawn(true), told()]).toEqual([to, false, 1]);
    }
    // After a press on the bottom that no focus followed, the next press elsewhere ends it: the panels do not stay collapsed for good.
    const after = begun();
    after.writing.pressed("bottom");
    after.writing.blurred(null);
    after.writing.released();
    expect(after.writing.drawn(true)).toBe(true);
    after.writing.pressed("elsewhere");
    expect([after.writing.drawn(true), after.told()]).toEqual([false, 1]);
  });

  // The residual round's E2: on a phone a touch on the list leaves the field focused and the keyboard up, and no blur
  // follows. Were writing to end at the touch's down, the collapsed panels would open out under the finger between a
  // scroll's or a tap's down and its up, the bottom grow and the list move. So a press elsewhere ends writing only where
  // the composer has not the focus; while it has, its blur decides.
  it("aPressElsewhereWhileTheComposerKeepsTheFocusEndsNothing", () => {
    const { writing, told } = begun();
    writing.pressed("elsewhere");
    expect([writing.drawn(true), told()]).toEqual([true, 0]);
    writing.released();
    expect([writing.drawn(true), told()]).toEqual([true, 0]);
    // A second touch, and a press in the field itself, end nothing either.
    writing.pressed("elsewhere");
    writing.released();
    writing.pressed("composer");
    writing.released();
    expect([writing.drawn(true), told()]).toEqual([true, 0]);
    // Once the composer lost the focus to a control, which kept writing, a press elsewhere ends it.
    writing.pressed("bottom");
    writing.blurred("bottom");
    writing.focused("bottom");
    writing.released();
    expect([writing.drawn(true), told()]).toEqual([true, 0]);
    writing.pressed("elsewhere");
    expect([writing.drawn(true), told()]).toEqual([false, 1]);
    // And the focus back in the composer is noted anew: the next press elsewhere is the blur's to decide again.
    writing.released();
    writing.focused("composer");
    writing.pressed("elsewhere");
    expect([writing.drawn(true), told()]).toEqual([true, 2]);
    writing.blurred(null);
    expect([writing.drawn(true), told()]).toEqual([false, 3]);
  });

  it("theFocusGoingElsewhereEndsWriting", () => {
    // The composer's blur names where the focus went.
    const blurred = begun();
    blurred.writing.blurred("elsewhere");
    expect([blurred.writing.drawn(true), blurred.told()]).toEqual([false, 1]);
    // After a press on the bottom, whose button took the focus: the focus going on from there, as by Tab into the list.
    const later = begun();
    later.writing.pressed("bottom");
    later.writing.blurred("bottom");
    later.writing.focused("bottom");
    later.writing.released();
    later.writing.focused("elsewhere");
    expect([later.writing.drawn(true), later.told()]).toEqual([false, 1]);
    // The focus back in the composer begins it again.
    later.writing.focused("composer");
    expect([later.writing.drawn(true), later.told()]).toEqual([true, 2]);
  });

  it("aBlurThatNoPressCausedEndsWriting", () => {
    // Escape's blur, and the window losing the focus: nothing took it, and no pointer is down.
    const { writing, told } = begun();
    writing.blurred(null);
    expect([writing.drawn(true), told()]).toEqual([false, 1]);
    // A pointer that was down on the bottom and was lifted, or cancelled, keeps nothing afterwards.
    for (const part of KEPT) {
      const lifted = begun();
      lifted.writing.pressed(part);
      lifted.writing.released();
      lifted.writing.blurred(null);
      expect([part, lifted.writing.drawn(true), lifted.told()]).toEqual([part, false, 1]);
    }
    // A pointer down in the composer itself keeps nothing either: a blur with it down was caused by no press on a control.
    const own = begun();
    own.writing.pressed("composer");
    own.writing.blurred(null);
    expect(own.writing.drawn(true)).toBe(false);
  });

  // The residual round's E3: a pointer lifted outside the page is heard by no one, and one lifted outside the chat's root
  // only by the window (the screen's own listeners). A press whose lift was never told must not stay noted as down, the
  // more so as a held press keeps writing through a blur and a focus (E1): the panels would stay collapsed, with no
  // field focused, through the blur nothing caused.
  it("aPressWhoseLiftWasNeverToldIsForgottenAtTheComposersFocusAndAtTheNextPress", () => {
    for (const part of KEPT) {
      // The composer takes the focus again, as by its key: no held press on a control passes through the composer's focus.
      const focused = begun();
      focused.writing.pressed(part);
      focused.writing.blurred(part);
      focused.writing.focused(part);
      focused.writing.focused("composer");
      focused.writing.blurred(null);
      expect([part, "focus", focused.writing.drawn(true), focused.told()]).toEqual([part, "focus", false, 1]);
      // The same for the blur to the list and the focus on it, which a held press would have kept writing through.
      const listed = begun();
      listed.writing.pressed(part);
      listed.writing.focused("composer");
      listed.writing.blurred("elsewhere");
      expect([part, "list", listed.writing.drawn(true), listed.told()]).toEqual([part, "list", false, 1]);
      // A new press is the one pointer noted: the press before it is down no longer, whatever it was on.
      const pressed = begun();
      pressed.writing.pressed(part);
      pressed.writing.pressed("elsewhere");
      expect([part, "press", pressed.writing.drawn(true), pressed.told()]).toEqual([part, "press", true, 0]);
      pressed.writing.blurred(null);
      expect([part, "press", pressed.writing.drawn(true), pressed.told()]).toEqual([part, "press", false, 1]);
      const inField = begun();
      inField.writing.pressed(part);
      inField.writing.pressed("composer");
      inField.writing.blurred(null);
      expect([part, "field", inField.writing.drawn(true), inField.told()]).toEqual([part, "field", false, 1]);
    }
  });

  // m4: a chat that needs the pane has no composer, and a chat before its model has none yet. The rule is asked in each
  // drawing, and it ends writing: the composer that comes back is not written in until it takes the focus.
  it("aChatThatTakesNoTextIsNotWrittenIn", () => {
    const { writing, told } = begun();
    expect(writing.drawn(true)).toBe(true);
    expect(writing.drawn(false)).toBe(false);
    // It ended, and the drawing that asked is the one that draws it: nothing is told.
    expect([writing.drawn(true), told()]).toEqual([false, 0]);
    writing.focused("composer");
    expect([writing.drawn(true), told()]).toEqual([true, 1]);
  });
});
