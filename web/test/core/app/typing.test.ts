// The watch of his typing (core/app/typing.ts; the lead's word of
// 2026-12-04): a bare key that follows his typing in a field, with no act of
// his between them and inside the quiet time, is a letter of what he was
// typing and acts on nothing, whatever took the field from the page. This
// client's own cases; the browser's are e2e/typed.spec.ts.
//
// The clock is the tests' own, moved by hand; the quiet time is read by its
// name.
import { describe, expect, it } from "vitest";
import type { KeyPress } from "../../../src/core/app/keyMap";
import { TYPING_QUIET_MS, TypingWatch } from "../../../src/core/app/typing";
import { focusedField, typedIntoNothing } from "../../../src/ui/keys";
import { readText } from "../../support/node";

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, meta: false, ctrl: false, alt: false, shift: false, repeat: false, composing: false, ...more });

// A watch on a clock the test moves, which stands at 1,000,000.
function watched(): { watch: TypingWatch; pass: (ms: number) => void } {
  let now = 1_000_000;
  return { watch: new TypingWatch(() => now), pass: (ms) => { now += ms; } };
}

describe("letters he is typing never become keys", () => {
  it("theQuietTimeIsOneAndAHalfSeconds", () => {
    expect(TYPING_QUIET_MS).toBe(1_500);
  });

  it("aKeyWithNoFieldFocusedIsHisOwnWhereHeTypedNothing", () => {
    const { watch } = watched();
    for (const key of ["j", "e", "z", "p", "y", "n", "1", "Enter", " "]) expect(watch.key(press(key), "none"), key).toBe(false);
  });

  it("everyKeyThatFollowsHisTypingWithNoFieldIsTakenForNothing", () => {
    const { watch, pass } = watched();
    // He types into a field of lines, as the composer is: none of it is the watch's to stop.
    for (const key of ["T", "h", "e", " ", "Enter", "Backspace", "ArrowLeft"]) expect(watch.key(press(key), "lines"), key).toBe(false);
    // The field is gone, and he types on: the keys of a chat, and of the item that would have followed, the keys that press a control among them.
    for (const key of ["j", "e", "z", "p", "y", "n", "1", "9", "Enter", " ", "Backspace", "ArrowDown", "Shift", "o", "c", "?"]) {
      pass(200);
      expect(watch.key(press(key, { shift: key === "Shift" || key === "?" }), "none"), key).toBe(true);
    }
  });

  it("eachSuchKeyBeginsTheTimeAnewSoASentenceIsSafeToItsEnd", () => {
    const { watch, pass } = watched();
    watch.key(press("a"), "lines");
    // Sixty keys, each a little under the quiet time after the one before: far longer than the time in all, and every one is a letter.
    for (let at = 0; at < 60; at += 1) {
      pass(TYPING_QUIET_MS - 1);
      expect(watch.key(press("e"), "none"), String(at)).toBe(true);
    }
    // And a key held down, which repeats, is one too.
    pass(30);
    expect(watch.key(press("j", { repeat: true }), "none")).toBe(true);
  });

  it("aKeyAfterTheQuietTimeIsHisOwnAndSoIsEveryKeyAfterIt", () => {
    const { watch, pass } = watched();
    watch.key(press("a"), "lines");
    pass(TYPING_QUIET_MS - 1);
    expect(watch.key(press("j"), "none")).toBe(true);
    pass(TYPING_QUIET_MS);
    expect(watch.key(press("j"), "none")).toBe(false);
    // The typing is over: the next key, at once, is his too.
    expect(watch.key(press("e"), "none")).toBe(false);
    // And the time is counted from his last typed key, to the millisecond.
    watch.key(press("a"), "lines");
    pass(TYPING_QUIET_MS);
    expect(watch.key(press("j"), "none")).toBe(false);
  });

  it("aPointersPressEndsHisTypingAtOnce", () => {
    const { watch, pass } = watched();
    watch.key(press("a"), "lines");
    pass(100);
    expect(watch.key(press("j"), "none")).toBe(true);
    watch.acted();
    expect(watch.key(press("j"), "none")).toBe(false);
    // A press while he types in a field that stands changes nothing he sees: the next key into the field is typed, and one after the field went is a letter.
    watch.key(press("a"), "lines");
    watch.acted();
    expect(watch.key(press("b"), "lines")).toBe(false);
    expect(watch.key(press("j"), "none")).toBe(true);
  });

  it("escapeTabAndAChordAreActsThatEndItAndAreNeverStopped", () => {
    for (const act of [press("Escape"), press("Tab"), press("Tab", { shift: true }), press("Enter", { meta: true }), press("Enter", { ctrl: true }), press("k", { meta: true }), press("Meta", { meta: true }),
      press("Control", { ctrl: true })]) {
      // With the focus in the field, as he sends or leaves it; and with the field gone, his typing just stopped.
      for (const field of ["lines", "line", "none"] as const) {
        const { watch, pass } = watched();
        watch.key(press("a"), "lines");
        pass(100);
        if (field === "none") expect(watch.key(press("x"), "none")).toBe(true);
        expect(watch.key(act, field), act.key + " in " + field).toBe(false);
        expect(watch.key(press("j"), "none"), "the key after " + act.key + " in " + field).toBe(false);
      }
    }
    // Shift and Alt are held with letters, and are no act.
    const { watch } = watched();
    watch.key(press("a"), "lines");
    expect(watch.key(press("J", { shift: true }), "none")).toBe(true);
    expect(watch.key(press("\u00E5", { alt: true }), "none")).toBe(true);
  });

  it("returnInAFieldOfOneLineIsThatFieldsActAndInAFieldOfLinesALine", () => {
    const one = watched();
    one.watch.key(press("a"), "line");
    expect(one.watch.key(press("Enter"), "line")).toBe(false);
    expect(one.watch.key(press("j"), "none")).toBe(false);
    const lines = watched();
    lines.watch.key(press("a"), "lines");
    expect(lines.watch.key(press("Enter"), "lines")).toBe(false);
    expect(lines.watch.key(press("j"), "none")).toBe(true);
    // Any other key into a field of one line is typed, as into any field.
    const typed = watched();
    typed.watch.key(press("4"), "line");
    expect(typed.watch.key(press("2"), "none")).toBe(true);
  });

  it("aClockSetBackHoldsTheKeysNoLongerThanTheTimeItself", () => {
    const { watch, pass } = watched();
    watch.key(press("a"), "lines");
    pass(-60_000);
    expect(watch.key(press("j"), "none")).toBe(true);
    pass(TYPING_QUIET_MS - 1);
    expect(watch.key(press("j"), "none")).toBe(true);
    pass(TYPING_QUIET_MS);
    expect(watch.key(press("j"), "none")).toBe(false);
  });
});

describe("what the listener reads for the watch (ui/keys.ts, ui/App.tsx)", () => {
  it("aTextAreaAndEditedContentAreFieldsOfLinesAnInputAndASelectOfOneLineAndNothingElseIsAField", () => {
    expect([focusedField({ tagName: "TEXTAREA" }), focusedField({ tagName: "DIV", isContentEditable: true })]).toEqual(["lines", "lines"]);
    expect([focusedField({ tagName: "INPUT" }), focusedField({ tagName: "SELECT" })]).toEqual(["line", "line"]);
    expect([focusedField(null), focusedField({ tagName: "BODY" }), focusedField({ tagName: "BUTTON" }), focusedField({ tagName: "DIV", isContentEditable: false })]).toEqual(["none", "none", "none", "none"]);
  });

  it("theEventIsReadAsItsPressWithWhatHasTheFocusAndAComposedKeyIsTypedToo", () => {
    const { watch } = watched();
    const event = (key: string, more: object = {}): Parameters<typeof typedIntoNothing>[1] => ({ key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, ...more });
    // A key of a text being composed, in the composer: typed, and the letter after the field went is taken for nothing.
    expect(typedIntoNothing(watch, event("Process", { isComposing: true }), { tagName: "TEXTAREA" })).toBe(false);
    expect(typedIntoNothing(watch, event("j"), { tagName: "BODY" })).toBe(true);
    // On a button that was handed the focus, Return is a letter still: it is no field.
    expect(typedIntoNothing(watch, event("Enter"), { tagName: "BUTTON" })).toBe(true);
    expect(typedIntoNothing(watch, event("Enter", { metaKey: true }), { tagName: "BUTTON" })).toBe(false);
    expect(typedIntoNothing(watch, event("j"), null)).toBe(false);
  });

  it("thePagesOneListenerAsksTheWatchFirstKeepsSuchAKeyFromTheBrowserAndTellsItOfEveryPointer", () => {
    const app = readText("src/ui/App.tsx");
    expect(app).toContain("const typing = useMemo(() => new TypingWatch(now), [now]);");
    // Asked before the key is read by anything, and the event prevented where it says so.
    // Between the two, a key that is his act ends the strip's line that says an answer did not go (ui/item/Strip.tsx): no letter typed into nothing does.
    expect(app).toContain("      if (typedIntoNothing(typing, event, document.activeElement)) {\n        event.preventDefault();\n        return;\n      }\n"
      + "      if (actedOffTheStrip(event.target, event.key)) session?.flow.acted(now());\n"
      + "      if (keyEvent(event, document.activeElement, inFrontNow(), inspectorSwitch, pageNow(null))) event.preventDefault();");
    // Every pointer that comes down, heard on the document before any control hears it.
    expect(app).toContain("const pressed = (): void => typing.acted();");
    expect(app).toContain('document.addEventListener("pointerdown", pressed, true);');
    expect(app).toContain('return () => document.removeEventListener("pointerdown", pressed, true);');
    // The watch is asked nowhere else, and no other file makes one.
    expect(app.match(/typedIntoNothing\(/g)).toHaveLength(1);
    expect(app.match(/new TypingWatch\(/g)).toHaveLength(1);
  });
});
