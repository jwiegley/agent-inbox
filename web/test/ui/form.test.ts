// What the page draws and reads for a form that an item's screen asks
// itself (C8.30; J221): the list of what he has answered, under each
// question, the bar such a form has on a screen that keeps no form, the
// Return that no longer submits a form (J255: there is no review), the lines
// of it, and the boxes he had checked put back where he returns to a
// question of several. Plain code and components that call no hook; what
// needs a browser is the end-to-end cases' (CC-189).
import { describe, expect, it } from "vitest";
import { keyAction } from "../../src/core/app/keyMap";
import type { KeyAction } from "../../src/core/app/keyMap";
import { answerBar, chosenOn } from "../../src/core/item/answerBar";
import { Checks } from "../../src/core/item/checks";
import { stepItem } from "../../src/core/item/wholeForm";
import * as L from "../../src/core/lines";
import { NO_MARKS } from "../../src/core/stream/local";
import { AnswerBar } from "../../src/ui/item/AnswerBar";
import type { BarActions } from "../../src/ui/item/AnswerBar";
import { FormReview } from "../../src/ui/item/FormReview";
import { MoreOptionsSheet } from "../../src/ui/item/MoreOptionsSheet";
import { detailTaker, frontOf, itemScreenKey, keyDown, keyStep, pressOf, takerOf } from "../../src/ui/keys";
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

// J255 (John, 2026-12-21: "I don't even want a "Review" button on any of these multi-question forms"): the review's list
// is drawn under each question now, of the other questions that have an answer, under the line `Your answers`.
describe("the list of what he has answered (FormReview.tsx; J255)", () => {
  const rows = [{ number: 1, ask: "Which basket for the picnic?", said: "Wicker", his: false }, { number: 2, ask: "Which paint?", said: null, his: false },
    { number: 3, ask: "Which tools go in the crate?", said: "Hammer, Tape measure", his: true }];

  it("listsEveryQuestionWithItsAnswerAndOnlyHisOwnIsAWayBack", () => {
    const pressed: number[] = [];
    const drawn = expand(FormReview({ rows, busy: false, onChange: (question) => void pressed.push(question) }));
    expect(textOf(byTestId(drawn, "form-review").children[0] ?? "")).toBe("Your answers");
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
    // The screen hands it the wait its panel has, and the model's hand for a press, under any question whose form holds an answer of another.
    const screen = readText("src/ui/item/ItemScreen.tsx");
    expect(screen).toContain("{screen !== null && view?.whole != null && view.whole.answers.length > 0 && <FormReview rows={view.whole.answers} busy={holds} onChange={(question) => void current?.changeAnswer(question)} />}");
  });
});

// The coordinator's ruling of 2026-12-21 on CC-228's review: where he comes back to a question he answered with one of its options, that
// option is drawn as his, pressed; and every press on an option, in the sheet of every option and on the boxes' Submit hands on the click's
// count, by which the model refuses the later click of a double click on a form's question (core/item/screenModel.ts, `#oneClick`).
describe("a question he comes back to, and the click's count", () => {
  const form = formItem("claude", "event"), paint = stepItem(form, 1), shelf = stepItem(form, 3);
  if (paint === null || shelf === null) throw new Error("the questions");

  it("hisChoiceIsPressedAndEveryOtherOptionIsNot", () => {
    const drawn = (key: string | null): ReturnType<typeof expand> => expand(AnswerBar({ bar: chosenOn(answerBar(paint, null, "standard", NO_MARKS), key), itemId: form.id,
      offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions: NO_HANDS }));
    expect(withId(drawn("2"), "option").map((option) => [option.props["data-key"], option.props["aria-pressed"]])).toEqual([["1", "false"], ["2", "true"], ["3", "false"]]);
    // With none kept, no option says it is pressed or not.
    expect(withId(drawn(null), "option").map((option) => option.props["aria-pressed"])).toEqual([undefined, undefined, undefined]);
    // In the sheet of every option too, of a question that has more than four.
    const bar = chosenOn(answerBar(shelf, null, "standard", NO_MARKS), "6");
    const sheet = bar.type === "options" && bar.moreSheet !== null ? bar.moreSheet : [];
    // The sheet is its `Sheet`, a component that opens a dialog and is not expanded here: its options are drawn from its children.
    const listed = expand(MoreOptionsSheet({ model: { tapOption: () => undefined }, options: sheet, risky: false, busy: false, opener: null, onClose: () => undefined }).props.children);
    expect(withId(listed, "sheet-option").filter((option) => option.props["aria-pressed"] === "true").map((option) => option.props["data-key"])).toEqual(["6"]);
    expect(withId(listed, "sheet-option").every((option) => option.props["aria-pressed"] !== undefined)).toBe(true);
  });

  it("aPressHandsOnTheClicksCountOnTheBarInTheSheetAndAtTheBoxesSubmit", () => {
    const told: string[] = [];
    const drawn = expand(AnswerBar({ bar: answerBar(paint, null, "standard", NO_MARKS), itemId: form.id, offlineLine: null, armedKey: null, contextOffered: false,
      contextFront: false, busy: false, actions: { ...NO_HANDS, answer: (key, clicks) => void told.push(key + ":" + String(clicks)) } }));
    const [moss, barn] = withId(drawn, "option");
    (moss?.props.onClick as (event: unknown) => void)({ detail: 1 });
    (barn?.props.onClick as (event: unknown) => void)({ detail: 2 });
    const bar = answerBar(shelf, null, "standard", NO_MARKS), sheet = bar.type === "options" && bar.moreSheet !== null ? bar.moreSheet : [];
    const listed = expand(MoreOptionsSheet({ model: { tapOption: (key, clicks) => void told.push("sheet " + key + ":" + String(clicks)) }, options: sheet, risky: false,
      busy: false, opener: null, onClose: () => undefined }).props.children);
    (withId(listed, "sheet-option")[5]?.props.onClick as (event: unknown) => void)({ detail: 3 });
    const tools = stepItem(form, 2);
    if (tools === null) throw new Error("the tools");
    const boxes = expand(AnswerBar({ bar: answerBar(tools, null, "standard", NO_MARKS), itemId: form.id, offlineLine: null, armedKey: null, contextOffered: false,
      contextFront: false, busy: false, actions: NO_HANDS, boxes: { question: tools.ask, checked: ["1"], cleared: false, step: true, onToggle: () => true,
        onSubmit: (clicks) => void told.push("submit:" + String(clicks)) } }));
    (byTestId(boxes, "bar-submit").props.onClick as (event: unknown) => void)({ detail: 2 });
    expect(told).toEqual(["1:1", "2:2", "sheet 6:3", "submit:2"]);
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
    for (const option of options) (option.props.onClick as (event: unknown) => void)({ detail: 1 });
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

// J255: there is no review, and so no Return that submits one. From J221 to J255 a bare Return at the review of a routine form
// was the key map's `send`, which the screen took for its Submit (KeyContext's and KeyFront's `submits`, `reviewSubmits`); a
// form is sent now by his answer to its last question without one, by a key too where the form is routine (the model's `key`).
describe("Return on a form that the screen asks itself (point 7; S6.7; J255)", () => {
  const ITEM = { screen: "item", fieldFocused: false, sheetOpen: false, armed: false } as const;
  const front = (more: Partial<KeyFront> = {}): KeyFront => ({ screen: "item", sheetOpen: false, armed: false, ...more });

  it("aBareReturnOnAnItemConfirmsAnArmedAnswerAloneAndIsAButtonsOwnOtherwise", () => {
    const enter = pressOf(event("Enter"));
    expect([keyAction(enter, ITEM), keyAction(enter, { ...ITEM, armed: true }), keyAction(enter, { ...ITEM, screen: "stream" })]).toEqual(
      [null, { type: "confirm" }, { type: "open" }]);
    // On a button, a listed answer of his among them, Return is the button's own, which goes back to its question, and in a field the field's;
    // an armed answer's is the screen's.
    expect([keyStep(BODY, enter, front()), keyStep(BUTTON, enter, front()), keyStep(FIELD, enter, front()), keyStep(BUTTON, enter, front({ armed: true }))]).toEqual(
      [{ type: "leave" }, { type: "leave" }, { type: "leave" }, { type: "hand", action: { type: "confirm" } }]);
  });

  it("noTakerSaysThatReturnSubmitsAndTheListenerLeavesABareReturnToTheBrowser", () => {
    const taken: KeyAction[] = [];
    const item = takerOf({ covers: () => false }, { armed: () => false, act: (action) => { taken.push(action); return true; } });
    const detail = detailTaker(item, () => null);
    expect(["submits" in item, "submits" in detail]).toEqual([false, false]);
    expect([keyDown(BODY, pressOf(event("Enter")), frontOf("item", null, detail)), taken]).toEqual([false, []]);
  });

  it("theItemsScreenTakesASendForTheOpenSheetAndTheBoxesAlone", () => {
    const sent: string[] = [];
    const hands: ItemHands = { input: () => undefined, answer: () => undefined, skip: () => undefined, previous: () => undefined, press: () => false, markRead: () => undefined,
      page: () => undefined, undo: () => undefined, shut: () => false, disarm: () => false, back: () => undefined, send: () => { sent.push("send"); return true; } };
    expect([itemScreenKey({ type: "send" }, { model: true, covered: false, chat: false, busy: false }, hands), sent]).toEqual([true, ["send"]]);
    // Its hand for `send`: the open sheet's Send first, by the key, then the boxes' Submit; no review's Submit, and the taker says nothing of
    // Return.
    const screen = readText("src/ui/item/ItemScreen.tsx");
    expect(screen).toContain("      if (standing !== null) return send(standing, \"keyboard\");\n");
    expect(screen).toContain("const taker = detailTaker(takerOf(over, { armed: () => taking.current.armed, act: (action) => taking.current.onKey(action) }), () => chatKeys.current);");
    expect(screen).not.toMatch(/whole\?\.returns|reviewSubmits|submitting\.current/);
  });
});

describe("the form's lines, and the boxes of a question he returns to", () => {
  it("theComposedLines", () => {
    expect([L.yourAnswers, L.reviewQuestion(2, "Which tools go in the crate?"), L.changeAnswer(2, "Hammer"), L.sending(L.formAnswers)]).toEqual(
      ["Your answers", "2. Which tools go in the crate?", "Change the answer to question 2: Hammer", "Sending answers"]);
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
    expect(screen).toContain("    return formWords(() => versionOf.current(), current.keptWords(), formAnswer(current));\n  }, [current, shownId, fieldBar, asksItself, place, fieldSends.value, view?.positron === true ? purged : 0]);");
    expect(screen).toContain("const typed = asksItself ? formsWords : itemsWords;");
    // Its Reply opens the same, marked as the form's own, whose Send tells the model of no Send and goes on from no item.
    expect(screen).toContain("over.open(view, { kind: \"reply\", text: formWords(versionNow, current.keptWords(), formAnswer(current)), local: true }, pressed(event));");
    expect(screen).toContain("        if (which.kind === \"reply\" && which.local === true) void sendLocal(which, path);\n        else void afterText(which, textOut(which), which.text.send());");
    expect(screen).toContain("const sendLocal = async (open: OpenText, path: \"screen\" | \"keyboard\"): Promise<void> => {\n    await sendWords(open.text, path);\n    if (open.text.state.get().closed !== null && over.isOpen(open)) over.close();\n  };");
    // The model is told how the words' Send was given, by his press or by a key, which it reads as it takes them (a key sends no risky form):
    // the field's Send button and Return in it, the screen's send key in the field, and the sheet's Send, its Return and the page's send key.
    expect(screen).toContain("  const formAnswer = (model: ItemScreenModel) => (text: string): string | null => model.answerWords(text, wordsPath.current);\n"
      + "  const sendWords = (sheet: TextSheet, path: \"screen\" | \"keyboard\"): Promise<void> => {\n    wordsPath.current = path;\n    try {\n      return sheet.send();\n"
      + "    } finally {\n      wordsPath.current = \"screen\";\n    }\n  };\n");
    expect(screen).toContain("    onSend: (path) => void sendField(path),\n");
    expect(screen).toContain("      case \"send\": return sendField(\"keyboard\");\n");
    expect(screen).toContain("onSend={(path) => void send(open, path)}");
    expect(screen.match(/sendField\(/g)).toHaveLength(2);
  });
});
