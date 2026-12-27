// Whether John writes in a chat (the system design's S7.2; the fix wave's
// W11, the parked finding F3 as widened): while he does, the questions
// pinned over the composer are collapsed, so that the messages keep their
// room. Writing begins with the composer's focus, and ends when the press or
// the focus leaves the chat's bottom and the list's write controls, never at
// a press on one of those: a panel that opened out under such a press moved
// the control away from under the pointer before the hand's mouseup, and the
// press was taken by nothing.
//
// What a press or a focus landed on is the screen's to say, by the part of
// the chat it stands in (ui/chat/part.ts, with its own cases).
import { describe, expect, it } from "vitest";
import { TAP_MS, Writing } from "../../../src/core/chat/writing";
import type { ChatPart } from "../../../src/core/chat/writing";
import { T0 } from "../../support/keys";

// A record whose composer has the focus, how often it said to draw again since, and its clock, which `pass` moves on.
function begun(): { writing: Writing; told: () => number; pass: (ms: number) => void } {
  let at = T0;
  const writing = new Writing(() => at);
  writing.focused("composer");
  const from = writing.changes.get();
  return { writing, told: () => writing.changes.get() - from, pass: (ms) => {
    at += ms;
  } };
}

// The two parts whose controls John presses while he writes.
const KEPT: readonly ChatPart[] = ["bottom", "listControl"];

describe("whether John writes in a chat", () => {
  it("theComposersFocusBeginsWriting", () => {
    const writing = new Writing(() => T0);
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
      const other = new Writing(() => T0);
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
    // A pointer that was down on a control and was lifted keeps nothing once its tap's time is over, of the blur and of
    // the focus; and one lifted after the composer lost the focus keeps nothing at all: the blur it caused has come.
    for (const part of KEPT) {
      const lifted = begun();
      lifted.writing.pressed(part);
      lifted.writing.released();
      lifted.pass(TAP_MS);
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
    // A pointer that was down on the bottom and was lifted, or cancelled, keeps nothing once its tap's time is over.
    for (const part of KEPT) {
      const lifted = begun();
      lifted.writing.pressed(part);
      lifted.writing.released();
      lifted.pass(TAP_MS);
      lifted.writing.blurred(null);
      expect([part, lifted.writing.drawn(true), lifted.told()]).toEqual([part, false, 1]);
    }
    // A finger down on the composer itself takes the focus only to give it back by the same tap (ui/textFocus.ts; CC-278): he writes on, and a
    // press elsewhere after it, or a blur once the finger was lifted, ends it.
    const own = begun();
    own.writing.pressed("composer");
    own.writing.blurred(null);
    expect([own.writing.drawn(true), own.told()]).toEqual([true, 0]);
    own.writing.released();
    own.writing.blurred(null);
    expect([own.writing.drawn(true), own.told()]).toEqual([false, 1]);
  });

  // The parity pass's Task 34, mended by the fix wave's Task 55: a finger's tap moves the focus only once the finger was
  // lifted. Playwright's WebKit and its Chromium with touch both tell a tap on a control that takes no focus, as one
  // that is drawn waiting, in the order pointerdown, pointerup, the composer's blur to nothing, where a mouse's press
  // tells the blur while it is down. Were the lift to forget the press at once, that blur would read as one that
  // nothing caused: writing ended, and the pinned panels opened out a frame later, under the finger. So a press on a
  // control that is lifted while the composer still has the focus stays noted for the time of a tap, and the blur and
  // the focus that follow inside that time are its own.
  it("aFingersTapOnAControlKeepsWritingThroughTheBlurThatFollowsItsLift", () => {
    for (const part of KEPT) {
      // Nothing takes the focus: the control is drawn waiting, or the engine gives a button none.
      const none = begun();
      none.writing.pressed(part);
      none.writing.released();
      none.writing.blurred(null);
      expect([part, "nothing", none.writing.drawn(true), none.told()]).toEqual([part, "nothing", true, 0]);
      // The list takes it, which can: the blur names it, and a focus on it follows, both after the lift.
      const listed = begun();
      listed.writing.pressed(part);
      listed.writing.released();
      listed.pass(TAP_MS - 1);
      listed.writing.blurred("elsewhere");
      listed.writing.focused("elsewhere");
      expect([part, "list", listed.writing.drawn(true), listed.told()]).toEqual([part, "list", true, 0]);
      // The lift is told twice, by the chat's root and by the window, which hears every lift for as long as the screen
      // stands (ui/chat/ChatScreen.tsx): the second telling finds no pointer down and changes nothing of what is noted.
      const twice = begun();
      twice.writing.pressed(part);
      twice.writing.released();
      twice.writing.released();
      twice.writing.blurred(null);
      expect([part, "told twice", twice.writing.drawn(true), twice.told()]).toEqual([part, "told twice", true, 0]);
      // What comes after the tap's time decides, as after a mouse's press: a focus elsewhere ends writing, and so does a press elsewhere.
      listed.pass(1);
      listed.writing.focused("elsewhere");
      expect([part, "later", listed.writing.drawn(true), listed.told()]).toEqual([part, "later", false, 1]);
      none.writing.pressed("elsewhere");
      expect([part, "press", none.writing.drawn(true), none.told()]).toEqual([part, "press", false, 1]);
    }
  });

  // The lift outlasts the blur its own tap causes, and no later one.
  it("aLiftedPressKeepsNoBlurThatItsTapDidNotCause", () => {
    for (const part of KEPT) {
      // One millisecond short of the tap's time the blur is the tap's; at that time it is no one's, as when John
      // puts the keyboard away after a tap that moved no focus.
      const inside = begun();
      inside.writing.pressed(part);
      inside.writing.released();
      inside.pass(TAP_MS - 1);
      inside.writing.blurred(null);
      expect([part, "inside", inside.writing.drawn(true), inside.told()]).toEqual([part, "inside", true, 0]);
      const after = begun();
      after.writing.pressed(part);
      after.writing.released();
      after.pass(TAP_MS);
      after.writing.blurred(null);
      expect([part, "after", after.writing.drawn(true), after.told()]).toEqual([part, "after", false, 1]);
      // A clock that was set back reads no tap's time: the blur ends writing, as it did before any lift was noted.
      const back = begun();
      back.writing.pressed(part);
      back.writing.released();
      back.pass(-1);
      back.writing.blurred(null);
      expect([part, "set back", back.writing.drawn(true)]).toEqual([part, "set back", false]);
      // The next press is the one pointer noted, in the lifted one's place: a touch on the list, lifted, and then the blur.
      const pressed = begun();
      pressed.writing.pressed(part);
      pressed.writing.released();
      pressed.writing.pressed("elsewhere");
      pressed.writing.released();
      pressed.writing.blurred(null);
      expect([part, "press", pressed.writing.drawn(true), pressed.told()]).toEqual([part, "press", false, 1]);
      // The composer's focus, told again, forgets the lifted press as it forgets one that is down.
      const focused = begun();
      focused.writing.pressed(part);
      focused.writing.released();
      focused.writing.focused("composer");
      focused.writing.blurred(null);
      expect([part, "focus", focused.writing.drawn(true), focused.told()]).toEqual([part, "focus", false, 1]);
      // A press lifted once the composer had lost the focus, as a mouse's is, has caused its blur already: a focus
      // elsewhere at once after it ends writing, as it always did.
      const mouse = begun();
      mouse.writing.pressed(part);
      mouse.writing.blurred(null);
      mouse.writing.released();
      mouse.writing.focused("elsewhere");
      expect([part, "mouse", mouse.writing.drawn(true), mouse.told()]).toEqual([part, "mouse", false, 1]);
    }
    // A pointer lifted from the composer or from elsewhere was on no control: the blur after it ends writing.
    for (const part of ["composer", "elsewhere"] as const) {
      const other = begun();
      other.writing.pressed(part);
      other.writing.released();
      other.writing.blurred(null);
      expect([part, other.writing.drawn(true)]).toEqual([part, false]);
    }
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
      inField.writing.released();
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
