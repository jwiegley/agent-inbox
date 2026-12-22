// Return in a sheet's one-line field is the sheet's Send (John's J115, of
// 2026-12-02; the polish wave's audit 2, row 13): what the field does with a
// key is plain code, held here; the two sheets' wiring is read off their
// files, since they are drawn under a dialog's hooks; and that a Return
// sends, and says what Send says where Send refuses, is read in a browser
// (e2e/polish.spec.ts).
import { describe, expect, it } from "vitest";
import { returnStep } from "../../src/ui/item/returnSends";
import type { ReturnPress } from "../../src/ui/item/returnSends";
import { readText } from "../support/node";

// A `keydown` of `key`, with nothing held unless `more` says so.
function press(key: string, more: Partial<ReturnPress> = {}): ReturnPress {
  return { key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, repeat: false, isComposing: false, ...more };
}

describe("Return in a sheet's one-line field", () => {
  it("returnAloneIsTheSheetsSendWhereItsSendButtonCanBePressed", () => {
    expect(returnStep(press("Enter"), true)).toBe("send");
    expect(returnStep(press("Enter", { keyCode: 13 }), true)).toBe("send");
    // Where the button cannot be pressed the key does what a press on it does, nothing, and the field takes no line break from it.
    expect(returnStep(press("Enter"), false)).toBe("keep");
  });

  it("aReturnHeldDownSendsOnce", () => {
    expect([returnStep(press("Enter", { repeat: true }), true), returnStep(press("Enter", { repeat: true }), false)]).toEqual(["keep", "keep"]);
  });

  it("aReturnOfATextBeingComposedIsTheInputMethodsOwn", () => {
    for (const canSend of [true, false]) {
      expect(returnStep(press("Enter", { isComposing: true }), canSend), String(canSend)).toBe("leave");
      // Safari's Return after a composition's end: no part of one by its own word, and the key code of a key an input method took.
      expect(returnStep(press("Enter", { keyCode: 229 }), canSend), String(canSend)).toBe("leave");
      expect(returnStep(press("Enter", { isComposing: true, keyCode: 229, repeat: true }), canSend), String(canSend)).toBe("leave");
    }
  });

  it("returnWithAKeyHeldAndEveryOtherKeyAreLeftAlone", () => {
    // Shift-Return is the way to a line break; Cmd-Return and Ctrl-Return are the page's send key; Alt-Return is the browser's.
    for (const held of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true, metaKey: true }, { ctrlKey: true, repeat: true }])
      for (const canSend of [true, false]) expect(returnStep(press("Enter", held), canSend), JSON.stringify(held)).toBe("leave");
    for (const key of ["a", " ", "Escape", "Tab", "ArrowDown", "enter", "NumpadEnter", "j", "1"]) expect(returnStep(press(key), true), key).toBe("leave");
  });

  // The wiring. Each sheet's one field hears its own `keydown`, asks the rule with whether its Send button can be pressed in this drawing, keeps the key from the
  // field where the rule does not leave it, and sends by the sheet's own Send, the button's; and it tells a phone's keyboard that its Return is Send.
  it("theTwoSheetsFieldsAskTheRuleWithWhetherTheirSendCanBePressed", () => {
    const reply = readText("src/ui/item/ReplySheet.tsx"), letters = readText("src/ui/item/ConditionSheet.tsx");
    expect(reply).toContain('const canSend = state.text !== "" && !state.sending;');
    expect(reply).toContain('testid="sheet-send" disabled={state.text === ""} busy={state.sending} onClick={() => onSend("screen")}>');
    expect(letters).toContain("const canSend = state.letter !== null && !state.sending && (waits ?? false) === false;");
    expect(letters).toContain('testid="sheet-send" disabled={state.letter === null} busy={state.sending || (waits ?? false)}');
    // The Reply's sheet says that its Send came by the key (a key sends no risky form of the item's screen; item/screenModel.ts, `answerWords`).
    for (const [name, text, sent] of [["ReplySheet.tsx", reply, "onSend(\"keyboard\")"], ["ConditionSheet.tsx", letters, "onSend()"]] as const) {
      expect(text, name).toContain("  const keyed = (event: KeyboardEvent): void => {\n    const step = returnStep(event, canSend);\n    if (step === \"leave\") return;\n"
        + "    event.preventDefault();\n    if (step === \"send\") " + sent + ";\n  };");
      const fields = text.match(/<textarea [^]*?\/>/g) ?? [];
      expect(fields.map((field) => [/ enterkeyhint="send" /.test(field), / onKeyDown=\{keyed\} /.test(field), / onInput=\{typed\} /.test(field)]), name).toEqual([[true, true, true]]);
      expect(text.match(/onKeyDown=/g), name).toHaveLength(1);
    }
    // The chat's composer is not changed: its messages are of several lines, and Return there is a line break.
    expect(readText("src/ui/chat/ChatBottom.tsx")).not.toMatch(/returnStep|enterkeyhint="send"/);
  });
});
