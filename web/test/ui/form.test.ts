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
import { pinnedBar } from "../../src/core/chat/questions";
import { answerBar, chosenOn } from "../../src/core/item/answerBar";
import { Checks } from "../../src/core/item/checks";
import { shownScreen } from "../../src/core/item/itemScreen";
import { stepItem } from "../../src/core/item/wholeForm";
import * as L from "../../src/core/lines";
import { NO_MARKS } from "../../src/core/stream/local";
import { AnswerBar } from "../../src/ui/item/AnswerBar";
import type { BarActions } from "../../src/ui/item/AnswerBar";
import { DirectContext, DirectQuestions, DirectText } from "../../src/ui/item/DirectQuestions";
import { FormReview } from "../../src/ui/item/FormReview";
import { MoreOptionsSheet } from "../../src/ui/item/MoreOptionsSheet";
import { detailTaker, frontOf, itemScreenKey, keyDown, keyStep, pressOf, takerOf } from "../../src/ui/keys";
import type { ItemHands, KeyFront } from "../../src/ui/keys";
import { ItemCopies } from "../../src/core/item/copies";
import { bridgeQuestion, direct, SERIES, seriesItem } from "../support/bridge";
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
    const drawn = (key: string | null): ReturnType<typeof expand> => expand(AnswerBar({ bar: chosenOn(answerBar(paint, null, "standard", NO_MARKS), key === null ? undefined : { choice: key }), itemId: form.id,
      offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions: NO_HANDS }));
    expect(withId(drawn("2"), "option").map((option) => [option.props["data-key"], option.props["aria-pressed"]])).toEqual([["1", "false"], ["2", "true"], ["3", "false"]]);
    // With none kept, no option says it is pressed or not.
    expect(withId(drawn(null), "option").map((option) => option.props["aria-pressed"])).toEqual([undefined, undefined, undefined]);
    // In the sheet of every option too, of a question that has more than four.
    const bar = chosenOn(answerBar(shelf, null, "standard", NO_MARKS), { choice: "6" });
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

// CC-246 (John's J270 of 2026-12-23: "There should only be one approach here."): a series of Pi's question bridge is drawn as any form that the
// screen asks itself, one question at a time, and what the bridge allows of a question beside its options stands with them: after the options of a
// question of one choice, after the boxes of one of several, and, on a question that only his words answer, in the box that stands there at once.
describe("a question of a series of Pi's question bridge", () => {
  const asked = (of: ReturnType<typeof direct>, number = 1) => {
    const item = stepItem(seriesItem(of), number);
    if (item === null) throw new Error("no such question");
    return item;
  };
  const BESIDE = ["custom-response", "skip-answer", "answer-with-note"];
  const beside = (drawn: ReturnType<typeof expand>): [unknown, string, unknown][] => all(drawn, (el) => BESIDE.includes(String(el.props["data-testid"])))
    .map((el) => [el.props["data-testid"], textOf(el), el.props["aria-pressed"]]);
  const FLAGS = { allowFreeform: true, allowSkip: true, allowComment: true };

  it("offersWhatItAllowsAfterItsOptionsAndAfterItsBoxesAndTheOneHeAnsweredByIsPressed", () => {
    const told: string[] = [], hands: BarActions = { ...NO_HANDS, custom: () => void told.push("custom"), skipAnswer: (clicks) => void told.push("skip " + String(clicks)), note: () => void told.push("note") };
    for (const several of [false, true]) {
      const item = asked(direct("ask_user", [bridgeQuestion("Which?", ["A", "B"], { ...FLAGS, allowMultiple: several }), bridgeQuestion("And?", ["C"])]));
      const bar = answerBar(item, null, "standard", NO_MARKS), boxes = several ? { boxes: { question: item.ask, checked: [], cleared: false, step: true, onToggle: () => true, onSubmit: () => undefined } } : {};
      const draw = (of: typeof bar, more: { busy?: boolean } = {}): ReturnType<typeof expand> => expand(AnswerBar({ bar: of, itemId: item.id, offlineLine: null, armedKey: null,
        contextOffered: false, contextFront: false, busy: more.busy === true, actions: hands, ...boxes }));
      expect(withId(draw(bar), several ? "check" : "option"), String(several)).toHaveLength(2);
      expect(beside(draw(bar)), String(several)).toEqual([["custom-response", L.submitCustomResponse, undefined], ["skip-answer", L.direct.skip, undefined], ["answer-with-note", L.answerWithANote, undefined]]);
      // Each hands its press on, the skip with the click's count, and waits as the options do.
      told.length = 0;
      for (const el of all(draw(bar), (one) => BESIDE.includes(String(one.props["data-testid"])))) (el.props.onClick as (event: unknown) => void)({ detail: 2 });
      expect([told, all(draw(bar, { busy: true }), (one) => BESIDE.includes(String(one.props["data-testid"]))).map((el) => el.props.disabled)], String(several)).toEqual([["custom", "skip 2", "note"], [true, true, true]]);
      // The one he answered it by, where he has come back to it, is drawn pressed, as an option he chose is.
      for (const [kept, which] of [[{ text: "x" }, 0], [{ skip: true }, 1], [{ choices: ["1"], comment: "x" }, 2]] as const)
        expect(beside(draw(chosenOn(bar, kept))).map(([, , pressed]) => pressed), JSON.stringify(kept)).toEqual([0, 1, 2].map((at) => (at === which ? true : undefined)).map((on) => (on ? "true" : undefined)));
      // While its host is out of reach the room keeps each control's place, inert and named by nothing.
      const away = expand(AnswerBar({ bar: { type: "unreachable", line: "ares unreachable: answer when it is back.", answers: bar.type === "options" ? bar : null }, itemId: item.id, offlineLine: null,
        armedKey: null, contextOffered: false, contextFront: false, busy: false, actions: hands, ...boxes }));
      const words = [L.submitCustomResponse, L.direct.skip, L.answerWithANote];
      expect(all(away, (el) => el.tag === "button" && words.includes(textOf(el))).map((el) => [textOf(el), el.props.disabled, el.props["data-testid"]]), String(several)).toEqual(words.map((one) => [one, true, undefined]));
    }
    // A question that allows nothing more offers nothing more, and one of a session's own dialog neither.
    expect(beside(expand(AnswerBar({ bar: answerBar(asked(direct("ask_user", [bridgeQuestion("Which?", ["A"], { allowMultiple: true }), bridgeQuestion("And?", ["C"])])), null, "standard", NO_MARKS), itemId: "x",
      offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions: hands })))).toEqual([]);
  });

  // The box of his words: on a question with options as on a bridged question of one, with its Cancel; on one that only his words answer there is
  // no bar to go back to, and its skip stands there in Cancel's place, where it allows one. Its button says Next where it only keeps his answer,
  // as the boxes' does, and Send where it sends.
  it("theBoxOfHisWordsSaysNextOrSendAndHasTheSkipWhereNoBarStandsUnderIt", () => {
    const told: string[] = [];
    const box = (over: Partial<Parameters<typeof DirectText>[0]>): ReturnType<typeof expand> => expand(DirectText({ text: "Gamma", limit: 4000, valid: true, busy: false, risk: "routine",
      onInput: () => undefined, onSend: () => void told.push("send"), ...over }));
    const buttons = (of: ReturnType<typeof expand>): [unknown, string][] => all(of, (el) => el.tag === "button").map((el) => [el.props["data-testid"], textOf(el)]);
    expect(buttons(box({ onCancel: () => undefined }))).toEqual([["cancel-direct", L.cancel], ["send-direct", L.direct.send]]);
    expect(buttons(box({ onCancel: () => undefined, step: true }))).toEqual([["cancel-direct", L.cancel], ["send-direct", L.next]]);
    const alone = box({ onSkip: (clicks) => void told.push("skip " + String(clicks)), skipped: true, step: true });
    expect(buttons(alone)).toEqual([["skip-answer", L.direct.skip], ["send-direct", L.next]]);
    expect(byTestId(alone, "skip-answer").props["aria-pressed"]).toBe("true");
    (byTestId(alone, "skip-answer").props.onClick as (event: unknown) => void)({ detail: 1 });
    expect(told).toEqual(["skip 1"]);
    // Next and Send hand their click's count on, so that the second click of a double click answers nothing of the question that came; a key's is 0.
    told.length = 0;
    const counted = box({ onSend: (clicks) => void told.push("send " + String(clicks)), step: true });
    (byTestId(counted, "send-direct").props.onClick as (event: unknown) => void)({ detail: 2 });
    (all(counted, (el) => el.tag === "textarea")[0]!.props.onKeyDown as (event: unknown) => void)({ key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, repeat: false, isComposing: false, preventDefault: () => undefined });
    expect(told).toEqual(["send 2", "send 0"]);
    // Beside boxes that he checked, which the box covers, the field names them: they go with his words.
    expect([box({}), box({ beside: "Hammer, Tape" })].map((of) => textOf(all(of, (el) => el.tag === "label")[0]!).replace(/\d.*$/, ""))).toEqual(["Your answer", "Additional answer, with Hammer, Tape"]);
    expect(buttons(box({}))).toEqual([["send-direct", L.direct.send]]);
    expect(byTestId(box({ onSkip: () => undefined, busy: true }), "skip-answer").props.disabled).toBe(true);
    // It comes with its question, whose controls wait their settle time: the field takes his words, and R and a tap, meanwhile, since typing sends
    // nothing, and its buttons and Return wait. While a write is under way the field takes none.
    const settling = box({ onSkip: () => undefined, busy: "settling" }), area = (of: ReturnType<typeof expand>) => all(of, (el) => el.tag === "textarea")[0]!;
    expect([area(settling).props.disabled, byTestId(settling, "skip-answer").props.disabled, byTestId(settling, "send-direct").props.disabled]).toEqual([false, true, true]);
    told.length = 0;
    (area(settling).props.onKeyDown as (event: unknown) => void)({ key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, repeat: false, isComposing: false, preventDefault: () => undefined });
    expect([told, area(box({ busy: true })).props.disabled]).toEqual([[], true]);
  });

  it("theNotesEditorOffersNoSkipOfItsOwnAndSaysNextWhereItOnlyKeeps", () => {
    const step = asked(direct("ask_user", [bridgeQuestion("Which?", ["A", "B"], FLAGS), bridgeQuestion("And?", ["C"])]));
    if (step.direct === undefined) throw new Error("no block");
    const drawn = (over: Partial<Parameters<typeof DirectQuestions>[0]>) => expand(DirectQuestions({ direct: step.direct!, shown: new ItemCopies().show(step), answers: [{ choices: ["1"] }], holdMs: 3000, busy: false, risk: "routine",
      onAnswers: () => undefined, submit: () => undefined, onCancel: () => undefined, ...over }));
    // The bar he came from has the skip: the editor is for a choice and its note.
    expect(all(drawn({}), (el) => el.tag === "button").map(textOf)).toEqual(["A", "B", L.cancel, L.direct.clear, L.direct.send]);
    expect(textOf(byTestId(drawn({ step: true }), "send-direct"))).toBe(L.next);
    let clicks = -1;
    (byTestId(drawn({ submit: (_shown, _answers, count) => void (clicks = count) }), "send-direct").props.onClick as (event: unknown) => void)({ detail: 2 });
    expect(clicks).toBe(2);
    // The editor of a series with no form, from a gateway before CC-245, has each question's own, as before.
    const old = expand(DirectQuestions({ direct: SERIES, shown: new ItemCopies().show(step), answers: null, holdMs: 3000, busy: false, risk: "routine", onAnswers: () => undefined, submit: () => undefined }));
    expect(all(old, (el) => el.tag === "button" && textOf(el) === L.direct.skip)).toHaveLength(3);
  });

  // The heading of the call stands in each question's own context (CC-245), and is not said twice; a review is said over any question.
  it("saysTheReviewOverItAndNotTheHeadingItsContextSays", () => {
    const step = asked(SERIES, 2), reviewed = asked(direct("propose_goal_draft", [bridgeQuestion("Which?", ["A"]), bridgeQuestion("And?", ["B"])], { heading: "Two things", review: "The draft" }));
    if (step.direct === undefined || reviewed.direct === undefined) throw new Error("no block");
    expect(DirectContext({ direct: step.direct, ask: step.ask, step: true })).toBeNull();
    const drawn = expand(DirectContext({ direct: reviewed.direct, ask: reviewed.ask, step: true }));
    expect([textOf(byTestId(drawn, "direct-review")), all(drawn, (el) => el.tag === "h3")]).toEqual(["The draft", []]);
  });

  // A chat's pinned panel keeps no form: it draws the series' question in words, under the line that says where it is answered, as any form's, with
  // none of the controls beside its options; and a form of one question, as hera serves a bridged question that one tap does not answer (CC-245),
  // is not said to be one of several.
  it("onAChatsPinnedPanelItIsWordsUnderTheLineThatSaysWhereItIsAnswered", () => {
    const pinned = (of: ReturnType<typeof direct>): [string, string[], string[]] => {
      const item = seriesItem(of), screen = shownScreen({ item, version: null, nowMs: 0, timeZone: "UTC", size: "standard", local: NO_MARKS, offline: false });
      const drawn = expand(AnswerBar({ bar: pinnedBar({ screen }), itemId: item.id, offlineLine: null, armedKey: null, contextOffered: false, contextFront: false, busy: false, actions: NO_HANDS }));
      return [textOf(byTestId(drawn, "bar-reason")), withId(drawn, "option").map((option) => textOf(option) + (option.props.disabled === true ? "" : " takes a press")), beside(drawn).map(([id]) => String(id))];
    };
    expect(pinned(SERIES)).toEqual([L.formOnItsScreen, ["1Red", "2Blue"], []]);
    expect(pinned(direct("ask_user", [bridgeQuestion("Which?", ["A", "B"], { ...FLAGS, allowMultiple: true })]))).toEqual([L.questionOnItsScreen, ["1A", "2B"], []]);
    expect(pinned(direct("ask_user", [bridgeQuestion("Say why", [], { allowFreeform: true })]))).toEqual([L.questionOnItsScreen, [], []]);
    expect(L.questionOnItsScreen).toBe("Open the question to answer it.");
  });

  // The screen's wiring: it draws the question's own bar, whatever it takes, the box or the editor in the bar's place where the model says
  // one stands, and never the editor of every question at once for a series that the model asks itself.
  it("theScreenDrawsItsBarAndNeverTheEditorOfEveryQuestion", () => {
    const text = readText("src/ui/item/ItemScreen.tsx");
    expect(text).toContain("const tapped = screen !== null && bridged !== undefined && (tapsDirect(screen.item) || asksItself) && opened === null;");
    expect(text).toContain("skipAnswer: (clicks) => void current?.skipQuestion(clicks),");
    // The box of a question that only his words answer stands there by no press of his: it takes no focus by itself, and R gives its field the
    // focus, and Escape takes it away, as at the field of a session's own such question.
    expect(text).toContain("if (opened === null || wordsAlone !== null) return;");
    expect(text).toContain("querySelector<HTMLTextAreaElement>('textarea[data-testid=\"bar-text\"], [data-testid=\"direct-text\"][data-alone] textarea')");
    // The step's line stands over the box and the editor, which take the panel's place, as it stands in the panel.
    expect(text).toContain('{screen !== null && panel === null && screen.content.step !== null && <p class="panel-step" data-testid="panel-step">{screen.content.step}</p>}');
  });
});
