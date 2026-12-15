// What the page draws and reads for a form that an item's screen asks
// itself (C8.30; J221): the review's list of what he chose, the bar such a
// form has on a screen that keeps no form, the Return that submits a routine
// form's review, the lines of it, and the boxes he had checked put back
// where he returns to a question of several. Plain code and components that
// call no hook; what needs a browser is the end-to-end cases' (CC-189).
import { describe, expect, it } from "vitest";
import { keyAction } from "../../src/core/app/keyMap";
import type { KeyAction } from "../../src/core/app/keyMap";
import { answerBar } from "../../src/core/item/answerBar";
import { Checks } from "../../src/core/item/checks";
import { stepItem } from "../../src/core/item/wholeForm";
import * as L from "../../src/core/lines";
import { NO_MARKS } from "../../src/core/stream/local";
import { AnswerBar } from "../../src/ui/item/AnswerBar";
import type { BarActions } from "../../src/ui/item/AnswerBar";
import { FormReview } from "../../src/ui/item/FormReview";
import { detailTaker, frontOf, itemScreenKey, keyDown, keyStep, pressOf, reviewSubmits, takerOf } from "../../src/ui/keys";
import type { ItemHands, KeyFront } from "../../src/ui/keys";
import { formItem } from "../support/formVectors";
import { readText } from "../support/node";
import { all, byTestId, expand, textOf, withId } from "../support/vnode";

// A key going down, bare unless `more` says what is held.
function event(key: string, more: Partial<Parameters<typeof pressOf>[0]> = {}): Parameters<typeof pressOf>[0] {
  return { key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, ...more };
}

const BODY = { tagName: "BODY" }, BUTTON = { tagName: "BUTTON" }, FIELD = { tagName: "TEXTAREA" };
const NO_HANDS: BarActions = { answer: () => undefined, confirm: () => undefined, more: () => undefined, context: () => undefined, pane: null, notAQuestion: null, next: null,
  showNewVersion: () => undefined };

describe("the review's list (FormReview.tsx)", () => {
  const rows = [{ number: 1, ask: "Which basket for the picnic?", said: "Wicker", his: false }, { number: 2, ask: "Which paint?", said: null, his: false },
    { number: 3, ask: "Which tools go in the crate?", said: "Hammer, Tape measure", his: true }];

  it("listsEveryQuestionWithItsAnswerAndOnlyHisOwnIsAWayBack", () => {
    const pressed: number[] = [];
    const drawn = expand(FormReview({ rows, busy: false, onChange: (question) => void pressed.push(question) }));
    expect(textOf(byTestId(drawn, "form-review").children[0] ?? "")).toBe("All 3 questions");
    expect(withId(drawn, "review-row").map((row) => [row.props["data-question"], row.props["data-his"], textOf(withId(row, "review-ask"))])).toEqual(
      [["1", "false", "1. Which basket for the picnic?"], ["2", "false", "2. Which paint?"], ["3", "true", "3. Which tools go in the crate?"]]);
    // What the dialog already held is words, as hera kept them; one answered at the terminal says so; neither is a control.
    expect(withId(drawn, "review-kept").map((kept) => [kept.tag, textOf(kept)])).toEqual([["strong", "Wicker"], ["em", "answered at the terminal"]]);
    // His own answer is a button, named by what its press does, which hands back its question's number.
    const answers = withId(drawn, "review-answer");
    expect(answers.map((answer) => [answer.tag, textOf(answer), answer.props["aria-label"], answer.props["data-question"], answer.props.disabled])).toEqual(
      [["button", "Hammer, Tape measure", "Change the answer to question 3: Hammer, Tape measure", "3", undefined]]);
    (answers[0]?.props.onClick as () => void)();
    expect(pressed).toEqual([3]);
    // The list has the look of hera's own list of a form's questions: the context's, its items bringing their numbers.
    expect([byTestId(drawn, "form-review").props.class, all(drawn, (el) => el.tag === "ul").map((list) => list.props["data-numbered"])]).toEqual(["item-context form-review", ["true"]]);
  });

  it("itsAnswersWaitAsTheScreensControlsDo", () => {
    for (const busy of [true, "settling"] as const) {
      const answer = withId(expand(FormReview({ rows, busy, onChange: () => undefined })), "review-answer")[0];
      expect([answer?.props.disabled, answer?.props["aria-busy"]], String(busy)).toEqual([true, "true"]);
    }
    // The screen hands it the wait its panel has, and the model's hand for a press.
    const screen = readText("src/ui/item/ItemScreen.tsx");
    expect(screen).toContain("<FormReview rows={view.whole.review} busy={holds} onChange={(question) => void current?.changeAnswer(question)} />");
  });
});

describe("the bar of a form answered whole, on a screen that keeps no form", () => {
  it("saysWhereTheFormIsAnsweredOverItsOptionsAsWordsAndOffersNoReply", () => {
    const form = formItem("claude", "event"), bar = answerBar(form, null, "standard", NO_MARKS);
    expect(bar).toMatchObject({ type: "options", whole: true, reply: { enabled: true } });
    const answered: string[] = [];
    const drawn = expand(AnswerBar({ bar, itemId: form.id, offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: false,
      actions: { ...NO_HANDS, answer: (key) => void answered.push(key), reply: () => void answered.push("reply") } }));
    expect([byTestId(drawn, "bar").props["data-whole"], textOf(byTestId(drawn, "bar-reason"))]).toEqual(["true", "A form of several questions: open it to answer."]);
    const options = withId(drawn, "option");
    expect(options.map((option) => [option.props["data-key"], option.props.disabled])).toEqual([["1", true], ["2", true], ["3", true]]);
    for (const option of options) (option.props.onClick as () => void)();
    expect([answered, withId(drawn, "escape-reply"), withId(drawn, "escape-chat")]).toEqual([[], [], []]);
    // The item of one question, which the form's own screen draws, has the bar of a step: live options, and its Reply.
    const step = stepItem(form, 1);
    if (step === null) throw new Error("the first question");
    const own = expand(AnswerBar({ bar: answerBar(step, null, "standard", NO_MARKS), itemId: form.id, offlineLine: null, armedKey: null, contextOffered: false, contextFront: false,
      busy: false, actions: { ...NO_HANDS, reply: () => undefined } }));
    expect([byTestId(own, "bar").props["data-whole"], withId(own, "option").map((option) => option.props.disabled), withId(own, "escape-reply").length]).toEqual(
      [undefined, [undefined, undefined, undefined], 1]);
  });
});

describe("Return at the review of a routine form (point 7; S6.7)", () => {
  const ITEM = { screen: "item", fieldFocused: false, sheetOpen: false, armed: false } as const;
  const front = (more: Partial<KeyFront> = {}): KeyFront => ({ screen: "item", sheetOpen: false, armed: false, ...more });

  it("theKeyMapReadsABareReturnAsSendOnlyWhereTheScreenSaysItSubmits", () => {
    const enter = pressOf(event("Enter"));
    expect([keyAction(enter, ITEM), keyAction(enter, { ...ITEM, submits: true }), keyAction(enter, { ...ITEM, submits: true, armed: true })]).toEqual(
      [null, { type: "send" }, { type: "confirm" }]);
    // Not under a sheet, not in a field, not on a repeat, and on no other screen.
    expect([keyAction(enter, { ...ITEM, submits: true, sheetOpen: true }), keyAction(enter, { ...ITEM, submits: true, fieldFocused: true }),
      keyAction(pressOf(event("Enter", { repeat: true })), { ...ITEM, submits: true }), keyAction(enter, { ...ITEM, screen: "stream", submits: true })])
      .toEqual([null, null, null, { type: "open" }]);
  });

  it("onAButtonReturnIsThatButtonsOwnSoThatAListedAnswerGoesBackAndSubmitsNothing", () => {
    const enter = pressOf(event("Enter"));
    expect([keyStep(BODY, enter, front({ submits: true })), keyStep(BUTTON, enter, front({ submits: true })), keyStep(FIELD, enter, front({ submits: true })),
      keyStep(BODY, enter, front())]).toEqual([{ type: "hand", action: { type: "send" } }, { type: "leave" }, { type: "leave" }, { type: "leave" }]);
    // An armed answer's Return is the screen's whatever has the focus, as before.
    expect(keyStep(BUTTON, enter, front({ armed: true }))).toEqual({ type: "hand", action: { type: "confirm" } });
  });

  it("theScreenSaysSoOnlyWhileItTakesTheKeysOfItsRowAndItsTakerCarriesTheWord", () => {
    const stands = { model: true, covered: false, chat: false, busy: false };
    expect([reviewSubmits(stands, true), reviewSubmits(stands, false), reviewSubmits({ ...stands, covered: true }, true), reviewSubmits({ ...stands, chat: true }, true),
      reviewSubmits({ ...stands, model: false }, true), reviewSubmits({ ...stands, busy: true }, true)]).toEqual([true, false, false, false, false, true]);
    let submits = true;
    const taken: KeyAction[] = [];
    const item = takerOf({ covers: () => false }, { armed: () => false, submits: () => submits, act: (action) => { taken.push(action); return true; } });
    const detail = detailTaker(item, () => null);
    expect([detail.submits?.(), frontOf("item", null, detail)?.taker.submits?.()]).toEqual([true, true]);
    // The listener hands the screen the Return, and keeps it from the browser; with nothing to submit it is the browser's.
    expect([keyDown(BODY, pressOf(event("Enter")), frontOf("item", null, detail)), taken]).toEqual([true, [{ type: "send" }]]);
    submits = false;
    expect([keyDown(BODY, pressOf(event("Enter")), frontOf("item", null, detail)), taken.length]).toEqual([false, 1]);
    // A chat's screen in the item's place submits nothing by Return; a taker that says none has no such Return.
    const chat = { covers: () => false, listFocused: () => false, act: () => true };
    submits = true;
    expect([detailTaker(item, () => chat).submits?.(), takerOf({ covers: () => false }, { armed: () => false, act: () => true }).submits]).toEqual([false, undefined]);
  });

  it("theItemsScreenTakesThatSendForTheModelsSubmit", () => {
    const sent: string[] = [];
    const hands: ItemHands = { input: () => undefined, answer: () => undefined, skip: () => undefined, previous: () => undefined, press: () => false, markRead: () => undefined,
      page: () => undefined, undo: () => undefined, shut: () => false, disarm: () => false, back: () => undefined, send: () => { sent.push("send"); return true; } };
    expect([itemScreenKey({ type: "send" }, { model: true, covered: false, chat: false, busy: false }, hands), sent]).toEqual([true, ["send"]]);
    // Its hand for `send`: the open sheet's Send first, then the review's Submit, by the model's key, where the view says Return submits and its controls do not wait.
    const screen = readText("src/ui/item/ItemScreen.tsx");
    expect(screen).toContain("      if (standing !== null) return send(standing);\n");
    expect(screen).toContain("      if (view?.whole?.returns === true && !stood.menu && holds === false) {\n        void current?.key({ type: \"confirm\" });\n        return true;\n      }");
  });
});

describe("the form's lines, and the boxes of a question he returns to", () => {
  it("theComposedLines", () => {
    expect([L.allQuestions(3), L.reviewQuestion(2, "Which tools go in the crate?"), L.changeAnswer(2, "Hammer"), L.sending(L.formAnswers)]).toEqual(
      ["All 3 questions", "2. Which tools go in the crate?", "Change the answer to question 2: Hammer", "Sending answers"]);
    expect([L.submittingAnswers("shed-notes"), L.answerNotSent(L.formAnswers, "shed-notes", "Item changed: look again.")]).toEqual(
      ["Submitting answers \u00B7 shed-notes \u00B7 Undo", "Not sent \u00B7 answers \u00B7 shed-notes \u00B7 Item changed: look again."]);
  });

  it("theBoxesAreThoseHeHadCheckedAndOnlyOptionsOfTheQuestion", () => {
    const checks = new Checks(), tools = stepItem(formItem("claude", "event"), 2), paint = stepItem(formItem("claude", "event"), 1);
    if (tools === null || paint === null) throw new Error("two questions");
    const before = checks.changes.get();
    checks.put(tools, ["1", "3", "9"]);
    expect([checks.checked(tools), checks.cleared(tools), checks.changes.get() - before]).toEqual([["1", "3"], false, 1]);
    // They are that question's: another question of the form has none of them, and he changes them as any boxes.
    expect(checks.checked(paint)).toEqual([]);
    checks.put(tools, ["2"]);
    checks.toggle(tools, "3");
    expect(checks.checked(tools)).toEqual(["2", "3"]);
    checks.put(tools, []);
    expect(checks.checked(tools)).toEqual([]);
  });

  it("theScreenKeepsAFieldAndASheetOfTheFormsOwnForATypedAnswerAndAScrollerForEachQuestion", () => {
    const screen = readText("src/ui/item/ItemScreen.tsx");
    // The field of a question the model asks itself is the form's own value, a new one for each question, and never the Reply's, which keeps a draft.
    expect(screen).toContain("const wordsBar = fieldBar && !asksItself;");
    expect(screen).toContain("    return formWords(() => versionOf.current(), current.keptWords(), (text) => current.answerWords(text));\n  }, [current, shownId, fieldBar, asksItself, place, fieldSends.value, view?.positron === true ? purged : 0]);");
    expect(screen).toContain("const typed = asksItself ? formsWords : itemsWords;");
    // Its Reply opens the same, marked as the form's own, whose Send tells the model of no Send and goes on from no item.
    expect(screen).toContain("over.open(view, { kind: \"reply\", text: formWords(versionNow, current.keptWords(), (text) => current.answerWords(text)), local: true }, pressed(event));");
    expect(screen).toContain("        if (which.kind === \"reply\" && which.local === true) void sendLocal(which);\n        else void afterText(which, textOut(which), which.text.send());");
    expect(screen).toContain("const sendLocal = async (open: OpenText): Promise<void> => {\n    await open.text.send();\n    if (open.text.state.get().closed !== null && over.isOpen(open)) over.close();\n  };");
  });
});
