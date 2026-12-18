// The row of a form that is answered whole (C8.30; J221; the brief's point
// 8): no button, no key and no swipe of it answers; and the bar such a form
// has on a screen that keeps no form. Its option buttons and its keys choose
// for the question the row reads and open the form (J239, John's choice of
// 2026-12-17: "The option names become buttons. A tap opens the form's
// screen with that option already chosen for its first question; you answer
// the rest and Submit there"). The forms are the gateway's own, from its
// vector file.
import { describe, expect, it } from "vitest";
import { answerBar } from "../../../src/core/item/answerBar";
import { notDelivered } from "../../../src/core/item/notDelivered";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { presentRow } from "../../../src/core/stream/row";
import { ROW_OPTIONS_MOST, offeredWrites, rowActionName, rowActions, rowButtons, rowKeyAnswer, rowKeyChoice, startsWrite, typesAnswer } from "../../../src/core/stream/rowActions";
import type { RowAction, RowKey } from "../../../src/core/stream/rowActions";
import { shapeOf } from "../../../src/core/stream/stable";
import { FormAnswers, wholeQuestions } from "../../../src/core/item/wholeForm";
import type { Form, FormQuestion, Item } from "../../../src/core/wire/item";
import { formItem } from "../../support/formVectors";
import { T0 } from "../../support/keys";

const KEYS: RowKey[] = [{ type: "choose", index: 0 }, { type: "choose", index: 1 }, { type: "yes" }, { type: "no" }];

// The claude form as an event serves it, with the keys of `over` in place of its own.
const form = (over: Partial<Item> = {}): Item => formItem("claude", "event", over);
// The same form with no questions said: one that is answered a step at a time.
const stepwise = (): Item => form({ form: { ...(form().form as Form), questions: null } });
// The device's marks once hera has refused the form whole.
const refusedWhole = (id: string): LocalState => ({ ...NO_MARKS, stepwise: new Set([id]) });

// The claude form at its step `step`, as hera would serve it there: the questions before it done, and the item's own fields that question's.
function atStep(step: number, over: Partial<Item> = {}): Item {
  const one = form(), was = one.form as Form, questions = (was.questions ?? []).map((question, at) => ({ ...question, done: at + 1 < step }));
  const asked = questions[step - 1] as FormQuestion;
  return { ...one, ask: asked.ask, options: asked.options, select: asked.select, form: { ...was, step, questions }, ...over };
}

// The row's option buttons, each as [key, title, question], and More options as its type.
const buttons = (actions: { options: RowAction[] }): unknown[] => actions.options.map((action) => (action.type === "answer" ? [action.key, action.title, action.question] : action.type));

describe("the row of a form answered whole (point 8)", () => {
  it("answersByNoButtonNoKeyAndNoSwipe", () => {
    const one = form(), actions = rowActions(one, NO_MARKS, true, false);
    // Its leading edge opens it, and its menu holds no answer: a swipe and the menu are as they were (J221).
    expect([actions.leading, actions.leadingFullSwipe, actions.trailingFullSwipe]).toEqual([[{ type: "open" }], false, false]);
    expect(actions.menu.filter((action) => action.type === "answer" || action.type === "reply")).toEqual([]);
    for (const key of KEYS) expect(rowKeyAnswer(one, NO_MARKS, false, key), key.type).toBeNull();
    // The row says which question the form stands at.
    expect(presentRow(one, NO_MARKS, T0, "UTC").marks).toContainEqual({ kind: "step", text: "Question 1 of 3" });
    // And no button of it is an answer: each says the form's question it chooses for.
    expect(actions.options.every((action) => action.type === "answer" && action.question !== undefined)).toBe(true);
  });
});

describe("its option buttons, which open the form with the option chosen (J239)", () => {
  it("areTheOptionsOfTheQuestionItsRowReadsEachOfThatQuestion", () => {
    const one = form(), actions = rowActions(one, NO_MARKS, true, false);
    expect(presentRow(one, NO_MARKS, T0, "UTC").line).toBe("Which paint for the garden shed?");
    expect(buttons(actions)).toEqual([["1", "Moss green", 1], ["2", "Barn red", 1], ["3", "Slate grey", 1]]);
    // Every option has its button, so none is listed in plain words: what the row shows can be pressed.
    expect(actions.listed).toBeNull();
    // A screen reader hears that the button opens the form, and not that it answers.
    expect(actions.options.map(rowActionName)).toEqual(["Open the form with 1: Moss green chosen", "Open the form with 2: Barn red chosen", "Open the form with 3: Slate grey chosen"]);
    expect(rowActionName({ type: "answer", key: "2", title: "Barn red", label: "Barn red", recommended: true, question: 1 })).toBe("Open the form with 2: Barn red chosen, recommended");
    // The buttons stand under the row's lines only: the row's end has Open still, and no answer.
    expect(rowButtons(actions).actions.map((action) => action.type)).toEqual(["open", "read"]);
    // The list's stillness holds their presses as it holds an answer's: each is a write the row offers, by its key.
    expect([actions.options.every(startsWrite), offeredWrites(actions)]).toEqual([true, ["read", "notAQuestion", "answer:1", "answer:2", "answer:3"]]);
    // And a row's box is made by them, as by any option buttons: another question's options are another shape.
    const row = presentRow(one, NO_MARKS, T0, "UTC");
    expect(shapeOf(row, actions) === shapeOf(row, rowActions(atStep(1, { options: (one.options ?? []).slice(0, 2), form: { ...(one.form as Form), questions: (one.form?.questions ?? []).map((question, at) => (at === 0 ? { ...question, options: question.options.slice(0, 2) } : question)) } }), NO_MARKS, true, false))).toBe(false);
  });

  it("aFormThatHeraHoldsAtALaterStepOffersThatStepsQuestion", () => {
    // The pi form stands at its second question, the first answered in the dialog; that question is protected, and its buttons are drawn so.
    const pi = formItem("pi", "event"), actions = rowActions(pi, NO_MARKS, true, false);
    expect([pi.form?.step, presentRow(pi, NO_MARKS, T0, "UTC").line]).toEqual([2, "Shall I drop the old list of guests?"]);
    expect(actions.options).toEqual([
      { type: "answer", key: "1", title: "Keep it", label: "Keep it", recommended: false, danger: true, question: 2 },
      { type: "answer", key: "2", title: "Drop it", label: "Drop it", recommended: false, danger: true, question: 2 }]);
    // No swipe and no key answers it, and none is full.
    expect([actions.leading, actions.leadingFullSwipe]).toEqual([[{ type: "open" }], false]);
  });

  it("aQuestionOfManyOptionsShowsFourAndMoreOptions", () => {
    const third = atStep(3), actions = rowActions(third, NO_MARKS, true, false);
    expect((wholeQuestions(third) ?? [])[2]?.options.length).toBe(10);
    expect(buttons(actions)).toEqual([["1", "Shelf 1", 3], ["2", "Shelf 2", 3], ["3", "Shelf 3", 3], ["4", "Shelf 4", 3], "more"]);
    // Its disabled options, which the form's own screen has, are past the row's four places: their reason alone stands under the buttons, as on any row.
    expect([actions.options.length, actions.listed]).toEqual([ROW_OPTIONS_MOST + 1, { labels: [], more: false, reason: "Answer at the terminal" }]);
  });

  it("aQuestionThatTakesSeveralOrOnlyHisWordsHasNoButtonAndItsRowOpensTheItem", () => {
    // The second question takes several: no button, its options in plain words as before, and no key.
    const several = atStep(2), boxes = rowActions(several, NO_MARKS, true, false);
    expect([boxes.options, boxes.listed?.labels, boxes.leading]).toEqual([[], ["Hammer", "Spirit level", "Tape measure"], [{ type: "open" }]]);
    for (const key of KEYS) expect(rowKeyChoice(several, NO_MARKS, false, key), key.type).toBeNull();
    // Only his words answer the first question: every option disabled, with its reason. No button, no key, and the options listed under that reason.
    const off = (question: FormQuestion): FormQuestion => ({ ...question, options: question.options.map((option) => ({ ...option, enabled: false, disabled_reason: "The box is at its typed answer: reply in words" })) });
    const one = form(), questions = (one.form?.questions ?? []).map((question, at) => (at === 0 ? off(question) : question));
    const words: Item = { ...one, options: questions[0]?.options ?? [], form: { ...(one.form as Form), questions } };
    const typed = rowActions(words, NO_MARKS, true, false);
    expect(wholeQuestions(words)).not.toBeNull();
    expect([typed.options, typed.listed, typed.leading]).toEqual([[], { labels: ["Moss green", "Barn red", "Slate grey"], more: false, reason: "The box is at its typed answer: reply in words" }, [{ type: "open" }]]);
    for (const key of KEYS) expect(rowKeyChoice(words, NO_MARKS, false, key), key.type).toBeNull();
  });

  it("aDisabledOptionHasNoButtonAndIsListedWithItsReason", () => {
    const one = form(), shut = (question: FormQuestion): FormQuestion => ({ ...question, options: question.options.map((option) => (option.key === "2" ? { ...option, enabled: false, disabled_reason: "Out of stock" } : option)) });
    const questions = (one.form?.questions ?? []).map((question, at) => (at === 0 ? shut(question) : question));
    // The buttons and the list are of the form's own question, as its screen draws it, and not of the item's fields beside it: here the
    // question alone says that its second option is disabled, and the item's own options read otherwise.
    const actions = rowActions({ ...one, options: (one.options ?? []).map((option) => ({ ...option, label: "ANOTHER " + option.key })), form: { ...(one.form as Form), questions } }, NO_MARKS, true, false);
    expect(buttons(actions)).toEqual([["1", "Moss green", 1], ["3", "Slate grey", 1]]);
    expect(actions.listed).toEqual({ labels: ["Barn red"], more: false, reason: "Out of stock" });
  });

  it("theButtonsFollowTheRuleOfARowsOtherButtons", () => {
    const one = form(), none = (local: LocalState, unreachable = false, of: Item = one): unknown[] => buttons(rowActions(of, local, true, unreachable));
    // An answer of his on its way or queued; a host out of reach; an item that needs the pane; one whose text is withheld.
    expect(none({ ...NO_MARKS, sending: new Set([one.id]) })).toEqual([]);
    expect(none({ ...NO_MARKS, queued: new Set([one.id]) })).toEqual([]);
    expect(none(NO_MARKS, true)).toEqual([]);
    expect(none(NO_MARKS, false, form({ marks: { ...one.marks, needs_pane: "Answer at the terminal: shed-notes on hera" } }))).toEqual([]);
    expect(none(NO_MARKS, false, formItem("positron", "event"))).toEqual([]);
    // Nor one hera reads again, nor one that is not open; one refused that is in the stream still has them.
    expect(none(NO_MARKS, false, form({ marks: { ...one.marks, rereading: true } }))).toEqual([]);
    expect(none(NO_MARKS, false, form({ state: "uncertain" }))).toEqual([]);
    expect(none(NO_MARKS, false, form({ state: "refused" })).length).toBe(3);
    expect(none(NO_MARKS, false, form({ state: "refused", stream: null }))).toEqual([]);
    // Each such row lists its options in plain words, as it did, but the withheld one, which holds none.
    expect(rowActions(one, NO_MARKS, true, true).listed?.labels).toEqual(["Moss green", "Barn red", "Slate grey"]);
    // Wherever the row has the buttons, the form's own screen asks the form (the bar's `whole`), so that what a press keeps is shown there.
    for (const of of [one, formItem("pi", "event"), atStep(3), form({ state: "refused" }), formItem("positron", "whole")])
      expect([rowActions(of, NO_MARKS, true, false).options.length > 0, answerBar(of, null, "standard", NO_MARKS)], of.id + " " + String(of.form?.step)).toMatchObject([true, { type: "options", whole: true }]);
  });

  it("aPositronFormReadWholeHasThemAndItsChoiceIsKeptAsItsScreensIs", () => {
    const positron = formItem("positron", "whole");
    expect(buttons(rowActions(positron, NO_MARKS, true, false))).toEqual([["1", "Moss green", 1], ["2", "Barn red", 1], ["3", "Slate grey", 1]]);
    // The choice is kept where the form's screen keeps its answers, and goes with them at a purge of Positron text; a personal form's stands.
    const forms = new FormAnswers(), personal = form();
    expect([forms.choose(positron, 1, "2"), forms.choose(personal, 1, "3"), forms.changes.get()]).toEqual([true, true, 2]);
    expect([forms.stand(positron), forms.stand(personal)]).toEqual([{ question: 2, answers: new Map([[1, { choice: "2" }]]) }, { question: 2, answers: new Map([[1, { choice: "3" }]]) }]);
    forms.forgetPositron(() => false);
    expect([forms.stand(positron), forms.stand(personal)?.answers.size, forms.any()]).toEqual([{ question: 1, answers: new Map() }, 1, true]);
    // It is kept as a Positron form's from the press itself, before any screen has drawn the form.
    const unread = new FormAnswers();
    expect([unread.choose(positron, 1, "2"), unread.any()]).toEqual([true, true]);
    unread.forgetPositron(() => false);
    expect(unread.any()).toBe(false);
  });
});

describe("the keys of such a row (J239; KeyMap.option)", () => {
  it("chooseWhatItsButtonsChooseAndAnswerNothing", () => {
    const one = form();
    expect(KEYS.map((key) => rowKeyChoice(one, NO_MARKS, false, key))).toEqual([{ question: 1, key: "1" }, { question: 1, key: "2" }, null, null]);
    expect(rowKeyChoice(one, NO_MARKS, false, { type: "choose", index: 3 })).toBeNull();
    // A protected question's too, as a digit chooses on the form's own screen whatever the risk: nothing is sent.
    const pi = formItem("pi", "event");
    expect([rowKeyChoice(pi, NO_MARKS, false, { type: "choose", index: 1 }), rowKeyAnswer(pi, NO_MARKS, false, { type: "choose", index: 1 })]).toEqual([{ question: 2, key: "2" }, null]);
    // The key names an option of the form's own question, as its button does, whatever the item's fields beside it hold.
    expect(rowKeyChoice({ ...one, options: (one.options ?? []).slice(1) }, NO_MARKS, false, { type: "choose", index: 0 })).toEqual({ question: 1, key: "1" });
    // A digit past the row's four buttons chooses its option, which the form's screen has.
    expect(rowKeyChoice(atStep(3), NO_MARKS, false, { type: "choose", index: 4 })).toEqual({ question: 3, key: "5" });
    // Y and N, on a form whose question is a yes/no of two options of which one refuses.
    const yesno = (): Item => {
      const options = (one.options ?? []).slice(0, 2).map((option, at) => ({ ...option, label: at === 0 ? "Yes, paint it" : "No, leave it" }));
      const questions = (one.form?.questions ?? []).map((question, at) => (at === 0 ? { ...question, options } : question));
      return { ...one, kind: "yesno", options, form: { ...(one.form as Form), questions } };
    };
    expect([rowKeyChoice(yesno(), NO_MARKS, false, { type: "yes" }), rowKeyChoice(yesno(), NO_MARKS, false, { type: "no" })]).toEqual([{ question: 1, key: "1" }, { question: 1, key: "2" }]);
    // Never where the row has no button: a write on its way, a host out of reach, a form hera refused whole (whose keys answer).
    expect([rowKeyChoice(one, { ...NO_MARKS, sending: new Set([one.id]) }, false, KEYS[0] as RowKey), rowKeyChoice(one, NO_MARKS, true, KEYS[0] as RowKey),
      rowKeyChoice(one, refusedWhole(one.id), false, KEYS[0] as RowKey), rowKeyChoice(stepwise(), NO_MARKS, false, KEYS[0] as RowKey)]).toEqual([null, null, null, null]);
  });
});

describe("a form that is answered a step at a time (point 8)", () => {

  it("theSameFormWithoutItsQuestionsAndOneHeraRefusedWholeAnswerFromTheirRowsAsBefore", () => {
    for (const [name, one, local] of [["no questions", stepwise(), NO_MARKS], ["refused whole", form(), refusedWhole(form().id)]] as const) {
      const actions = rowActions(one, local, true, false);
      expect(actions.options.map((action) => (action.type === "answer" ? action.key : action.type)), name).toEqual(["1", "2", "3"]);
      expect(actions.leading.map((action) => (action.type === "answer" ? action.key : action.type)), name).toEqual(["1", "2", "3"]);
      expect([rowKeyAnswer(one, local, false, { type: "choose", index: 1 }), offeredWrites(actions).includes("answer:2")], name).toEqual(["2", true]);
    }
    // The mark is of that item alone: another's leaves the form whole, its buttons the form's and no answer.
    expect(buttons(rowActions(form(), refusedWhole("page:another"), true, false))).toEqual([["1", "Moss green", 1], ["2", "Barn red", 1], ["3", "Slate grey", 1]]);
    // And a button of a form answered a step at a time is an answer: it names no question.
    expect(rowActions(stepwise(), NO_MARKS, true, false).options.every((action) => action.type === "answer" && action.question === undefined)).toBe(true);
  });

  it("aFormWhoseStepOnlyHisWordsAnswerOffersNoReplyFromItsRow", () => {
    // The step's box stands at its editor: every option disabled, the Reply live. A question of one such has Reply on its row.
    const words = (of: Item): Item => ({ ...of, options: (of.options ?? []).map((option) => ({ ...option, enabled: false, disabled_reason: "The box is at its typed answer: reply in words" })) });
    expect([typesAnswer(words(stepwise()), NO_MARKS, false), typesAnswer(words(form()), NO_MARKS, false), typesAnswer(words(form()), refusedWhole(form().id), false)])
      .toEqual([true, false, true]);
    expect(rowActions(words(form()), NO_MARKS, true, false).leading).toEqual([{ type: "open" }]);
    // Nor does its row say `type an answer`, which a row says where its Reply answers it.
    const typed = (of: Item, local: LocalState): boolean => presentRow(of, local, T0, "UTC").marks.some((mark) => mark.kind === "typed");
    expect([typed(words(stepwise()), NO_MARKS), typed(words(form()), NO_MARKS), typed(words(form()), refusedWhole(form().id))]).toEqual([true, false, true]);
  });
});

describe("the bar of such a form (answerBar's `whole`)", () => {
  const bar = (of: Item, local: LocalState = NO_MARKS) => answerBar(of, null, "standard", local);

  it("saysThatItsOwnScreenAsksItWhereverTheStepHasAnAnswerToOffer", () => {
    expect(bar(form())).toMatchObject({ type: "options", whole: true });
    // Not a form answered a step at a time, by what it says or by hera's refusal of it whole.
    expect(["whole" in bar(stepwise()), "whole" in bar(form(), refusedWhole(form().id))]).toEqual([false, false]);
    // His words alone answer the step: that is an answer to offer.
    const disabled = (of: Item): Item => ({ ...of, options: (of.options ?? []).map((option) => ({ ...option, enabled: false, disabled_reason: "Closed" })) });
    expect(bar(disabled(form()))).toMatchObject({ type: "options", whole: true, words: true });
    // Nothing to offer: no option enabled, and no typed answer.
    const closed = disabled(form({ escapes: { ...form().escapes, reply: { enabled: false, via: null, reason: "Closed" } } }));
    expect("whole" in bar(closed)).toBe(false);
    // The pi form's question is protected: the bar is the form's all the same.
    expect(bar(formItem("pi", "event"))).toMatchObject({ type: "options", whole: true, armed: true });
    // Under hera's mark, on an unreachable host and withheld, the bar is what it was.
    expect(bar(form({ marks: { ...form().marks, needs_pane: "Answer at the terminal: shed-notes on hera" } })).type).toBe("needsPane");
    expect(answerBar(form(), null, "standard", NO_MARKS, null, true)).toMatchObject({ type: "unreachable", answers: { whole: true } });
    expect(bar(formItem("positron", "event")).type).toBe("loading");
  });

  it("aFormThatCameBackSaysHisAnswersAndNoKey", () => {
    const receipt = { state: "undelivered", code: "no_session", text: "Not delivered: the session ended", at: "2026-11-07T22:21:00.000Z" };
    const answer = { answer_id: "3f2b8c1d-6a4e-4f7b-9c0d-5e1a2b3c4d5e", by: "app", device_id: "7c1e2b9a40d3", via: null, path: "screen", choice: null, choices: null, condition: null,
      text: null, given_at: "2026-11-07T22:20:22.000Z", hold_id: null, due_at: null, receipt, decision: null };
    expect(notDelivered(form({ answer }))).toMatchObject({ yours: "Your answers", said: "Not delivered: the session ended \u00B7 Your answers" });
    // One answer of one step keeps its own words: its key, or `(text)`.
    expect(notDelivered({ ...stepwise(), answer: { ...answer, choice: "2" } })?.yours).toBe("Your answer: 2 \u00B7 Barn red");
    expect(notDelivered({ ...stepwise(), answer: { ...answer, path: "text" } })?.yours).toBe("Your answer: (text)");
  });
});
