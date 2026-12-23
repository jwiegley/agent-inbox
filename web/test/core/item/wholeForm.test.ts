// A form answered whole (C8.30; J221), as plain values: which items are such
// forms, which answer fits which question, the item of one question as the
// screen draws it, and of the question whose answer sends the form (J255),
// and what the session keeps of his answers, in memory, by the item's id.
// The forms are the gateway's own, from its vector file; every expected
// value is written out here.
import { describe, expect, it } from "vitest";
import { DIRECT_BODY_MAX, directBytes, directForm, FormAnswers, answerSaid, answersWhole, fits, fitsDirect, isBridged, oneTap, readsBridgeFirst, riskOfAnswers, rowItem, rowStep, sendingItem, stepItem,
  tapsDirect, wholeQuestions } from "../../../src/core/item/wholeForm";
import type { FormAnswer } from "../../../src/core/item/wholeForm";
import { digestDocument } from "../../../src/core/digest";
import { deviceCanAct } from "../../../src/core/item/canAct";
import type { Form, FormQuestion, Item } from "../../../src/core/wire/item";
import type { DirectQuestion } from "../../../src/core/wire/direct";
import { formItem } from "../../support/formVectors";
import { bridgeItem, bridgeQuestion, direct, GOAL_DRAFT, listed, SERIES, seriesItem, WARDEN } from "../../support/bridge";
import { item } from "../../support/pages";

it("the direct limit includes the entire signed envelope, not just the selections", () => {
  const form = { v: 1 as const, opening: "a".repeat(64),
    answers: Array.from({ length: 4 }, () => ({ text: "\u{1F333}".repeat(4000), choices: ["1"], comment: "x".repeat(300) })) };
  const bytes = directBytes(form, 3000);
  expect(new TextEncoder().encode(JSON.stringify(form)).length).toBeLessThan(DIRECT_BODY_MAX);
  expect(bytes).toBeGreaterThan(DIRECT_BODY_MAX);
  expect(directBytes(form, 10000)).toBe(bytes + 1);
  form.answers[0]!.comment = "x".repeat(300 - (bytes - DIRECT_BODY_MAX));
  expect(directBytes(form, 3000)).toBe(DIRECT_BODY_MAX);
});

// One tap on a question of Pi's question bridge (CC-222; John's J245 of 2026-12-20: "It should only need a click of
// "Allow once", on a button within the inbox list or the right-side entry."): one question of one choice, with at least
// one option, which hera gives its options; since CC-226 whatever else it allows, typed words, a note or a skip (his J252
// of 2026-12-21: "I want *any* poll question to always operate in the same, optimal fashion where the buttons are in the
// inbox"). Every other shape is answered whole by the editor.
describe("oneTap", () => {
  it("isOneQuestionOfOneChoiceWithAnOptionWhateverElseItAllows", () => {
    expect(oneTap(WARDEN.spec)).toBe(true);
    expect(oneTap(direct("ask_user", [bridgeQuestion("Go on?", ["Go"])]).spec)).toBe(true);
    // J252: typed words, a note and a skip, each and all three, leave a question of one choice one tap's. Until CC-226 each made it the editor's.
    const more: [string, Partial<DirectQuestion>][] = [["typed words", { allowFreeform: true }], ["a note", { allowComment: true }],
      ["a skip", { allowSkip: true }], ["all three", { allowFreeform: true, allowComment: true, allowSkip: true }]];
    for (const [name, flags] of more) expect(oneTap(direct("ask_user", [bridgeQuestion("Pick", ["A", "B"], flags)]).spec), name).toBe(true);
    const others: [string, ReturnType<typeof direct>][] = [
      ["two questions", direct("ask_user", [bridgeQuestion("Pick", ["A", "B"]), bridgeQuestion("Pick again", ["C", "D"])])],
      ["two questions that take typed words", direct("ask_user", [bridgeQuestion("Pick", ["A", "B"], { allowFreeform: true }),
        bridgeQuestion("Pick again", ["C", "D"], { allowFreeform: true })])],
      ["several choices", direct("ask_user", [bridgeQuestion("Pick", ["A", "B"], { allowMultiple: true })])],
      ["several choices and typed words", direct("ask_user", [bridgeQuestion("Pick", ["A", "B"], { allowMultiple: true, allowFreeform: true })])],
      ["typed words alone", direct("ask_user", [bridgeQuestion("Say", [], { allowFreeform: true })])],
      ["no option", direct("ask_user", [bridgeQuestion("Pick", [])])],
    ];
    for (const [name, of] of others) expect(oneTap(of.spec), name).toBe(false);
    // pi-goal-x's goal draft, of two questions, whose Completion auditor hera answers (J254; held in bridgeAsks' cases): one tap
    // answers the question beside it. Its questionnaire of the same two questions is no such draft.
    expect([oneTap(GOAL_DRAFT.spec), oneTap({ ...GOAL_DRAFT.spec, owner: "goal_questionnaire" })]).toEqual([true, false]);
  });

  it("aBridgeItemIsTappedWhereHeraGaveItTheOptionsOfThatShapeAndNoWhereElse", () => {
    expect(tapsDirect(bridgeItem(WARDEN, "protected"))).toBe(true);
    expect(tapsDirect(bridgeItem(direct("ask_user", [bridgeQuestion("Pick", ["A", "B"])])))).toBe(true);
    // And since CC-226 (J252) one that takes typed words too: hera gives it its options, and one tap answers it.
    const worded = bridgeItem(direct("ask_user", [bridgeQuestion("Pick", ["A", "B"], { allowFreeform: true })]));
    expect([(worded.options ?? []).map((one) => one.label), tapsDirect(worded)]).toEqual([["A", "B"], true]);
    // Every other shape: hera gives it no options, and its screen draws the editor.
    const editor = bridgeItem(direct("ask_user", [bridgeQuestion("Pick", ["A", "B"], { allowMultiple: true, allowFreeform: true })]));
    expect([editor.options, tapsDirect(editor)]).toEqual([[], false]);
    // A gateway from before CC-222 gives no bridge question its options: every one is the editor's, the one-tap shape's too.
    expect(tapsDirect(bridgeItem(WARDEN, "protected", { options: [] }))).toBe(false);
    // Options that hera gave a shape that one tap does not answer are not taken for one: the editor answers it.
    const several = direct("ask_user", [bridgeQuestion("Pick", ["A", "B"], { allowMultiple: true })]);
    expect(tapsDirect({ ...bridgeItem(several), options: bridgeItem(WARDEN).options })).toBe(false);
    // A goal draft whose auditor is hera's: tapped, by the options of the question beside it (J254).
    const draft = bridgeItem(GOAL_DRAFT, "risky");
    expect([(draft.options ?? []).map((one) => one.label), tapsDirect(draft)]).toEqual([["Confirm", "Continue chatting", "Discard draft"], true]);
    // An item of no bridge has no such screen, whatever its options.
    expect(tapsDirect(item("c17-poll"))).toBe(false);
  });
});

// The claude form: paint (one of three, or his words), tools (several of three), shelf (one of ten, or his words), at its first step.
const claude = (served: "event" | "whole" = "event", over: Partial<Item> = {}): Item => formItem("claude", served, over);
// The pi form at its second step: basket (answered `Wicker` in the dialog), guests (one of two, or his words; protected).
const pi = (over: Partial<Item> = {}): Item => formItem("pi", "event", over);

// `of` with the keys of `over` in place of its form's own.
function formed(of: Item, over: Partial<Form>): Item {
  if (of.form === null) throw new Error("no form");
  return { ...of, form: { ...of.form, ...over } };
}

// The questions of `of`, which the vector serves.
function questionsOf(of: Item): FormQuestion[] {
  const questions = of.form?.questions ?? null;
  if (questions === null) throw new Error("no questions");
  return questions;
}

// `of` with its question `number`, from 1, changed by `change`.
function withQuestion(of: Item, number: number, change: (question: FormQuestion) => FormQuestion): Item {
  return formed(of, { questions: questionsOf(of).map((question, at) => (at === number - 1 ? change(question) : question)) });
}

describe("which items are answered whole (the forms' design, A1)", () => {
  it("aFormThatSaysItsQuestionsIsAndEveryOtherItemIsNot", () => {
    expect(wholeQuestions(claude())?.map((question) => question.ask)).toEqual(["Which paint for the garden shed?", "Which tools go in the crate?", "Which shelf takes the jars?"]);
    expect(wholeQuestions(pi())?.length).toBe(2);
    // No form; a form that says no questions, an older gateway's or a router card's; a review; a withheld item, whose questions are not known yet.
    expect(wholeQuestions(item("c17-poll"))).toBeNull();
    expect(wholeQuestions(formed(claude(), { questions: null }))).toBeNull();
    expect(wholeQuestions(formed(claude(), { step: 4, review: true }))).toBeNull();
    expect(wholeQuestions(formItem("positron", "event"))).toBeNull();
    expect(wholeQuestions({ ...formItem("positron", "whole"), withheld: true })).toBeNull();
    // Read whole, the Positron form says them.
    expect(wholeQuestions(formItem("positron", "whole"))?.length).toBe(3);
  });

  it("aFormThatIsNotTheContractsIsAnsweredAStepAtATime", () => {
    const questions = questionsOf(claude());
    // Not one question for each step but the review; a step outside them; none at all.
    expect(wholeQuestions(formed(claude(), { questions: questions.slice(0, 2) }))).toBeNull();
    expect(wholeQuestions(formed(claude(), { steps: 5 }))).toBeNull();
    expect(wholeQuestions(formed(claude(), { step: 0 }))).toBeNull();
    expect(wholeQuestions(formed(claude(), { step: 4 }))).toBeNull();
    expect(wholeQuestions(formed(claude(), { steps: 1, questions: [] }))).toBeNull();
    // A `done` that does not say which questions are before the step.
    expect(wholeQuestions(withQuestion(claude(), 1, (question) => ({ ...question, done: true })))).toBeNull();
    expect(wholeQuestions(withQuestion(pi(), 1, (question) => ({ ...question, done: false })))).toBeNull();
    // A question from the step on with no answer to offer, every option disabled and no words taken: he could not go on from it. One that
    // takes words is answered by them, and one the dialog already holds an answer for is not asked.
    const off = (question: FormQuestion): FormQuestion => ({ ...question, options: question.options.map((option) => ({ ...option, enabled: false, disabled_reason: "Closed" })) });
    expect(wholeQuestions(withQuestion(claude(), 2, off))).toBeNull();
    expect([wholeQuestions(withQuestion(claude(), 3, off))?.length, wholeQuestions(withQuestion(pi(), 1, off))?.length]).toEqual([3, 2]);
    expect(wholeQuestions(withQuestion(claude(), 3, (question) => ({ ...off(question), typed: false })))).toBeNull();
    // A `select` or a level of risk this build does not know; `one` is known.
    expect(wholeQuestions(withQuestion(claude(), 2, (question) => ({ ...question, select: "ranked" })))).toBeNull();
    expect(wholeQuestions(withQuestion(claude(), 2, (question) => ({ ...question, risk: "grave" })))).toBeNull();
    expect(wholeQuestions(withQuestion(claude(), 1, (question) => ({ ...question, select: "one" })))?.length).toBe(3);
  });

  it("aFormHeraRefusedWholeIsAnsweredAStepAtATimeForTheSession", () => {
    const form = claude();
    expect([answersWhole(form, undefined), answersWhole(form, new Set()), answersWhole(form, new Set([form.id])), answersWhole(form, new Set(["page:other"]))])
      .toEqual([true, true, false, true]);
    expect(answersWhole(item("c17-poll"), undefined)).toBe(false);
  });
});

describe("an answer and its question (A2, A3)", () => {
  it("anAnswerFitsItsQuestionAsHeraJudgesIt", () => {
    const [paint, tools, shelf] = questionsOf(claude());
    if (paint === undefined || tools === undefined || shelf === undefined) throw new Error("three questions");
    const judged = (question: FormQuestion, answers: FormAnswer[]): boolean[] => answers.map((answer) => fits(question, answer));
    // One option: an enabled option's key, and nothing else; his words where the question takes them.
    expect(judged(paint, [{ choice: "2" }, { choice: "4" }, { choice: "" }, { choices: ["1"] }, { text: "Ochre" }, { text: "" }, { text: "   " }, { text: "two\nlines" },
      { text: "x".repeat(500) }, { text: "x".repeat(501) }])).toEqual([true, false, false, false, true, false, false, false, true, false]);
    // Several: at least one key, each an enabled option's, each once, in the options' order; never one key, and no words where it takes none.
    expect(judged(tools, [{ choices: ["1", "3"] }, { choices: ["2"] }, { choices: [] }, { choices: ["3", "1"] }, { choices: ["1", "1"] }, { choices: ["1", "4"] }, { choice: "1" },
      { text: "A hammer" }])).toEqual([true, true, false, false, false, false, false, false]);
    // A disabled option is no answer: the tenth shelf cannot be typed by its digit.
    expect(shelf.options.map((option) => option.enabled)).toEqual([true, true, true, true, true, true, true, true, true, false]);
    expect(judged(shelf, [{ choice: "9" }, { choice: "10" }])).toEqual([true, false]);
    const closed: FormQuestion = { ...paint, options: paint.options.map((option) => ({ ...option, enabled: false })) };
    expect(judged(closed, [{ choice: "2" }, { text: "Ochre" }])).toEqual([false, true]);
  });

  it("anAnswerIsSaidByItsLabelsOrHisWords", () => {
    const [paint, tools] = questionsOf(claude());
    if (paint === undefined || tools === undefined) throw new Error("two questions");
    expect([answerSaid(paint, { choice: "2" }), answerSaid(tools, { choices: ["1", "3"] }), answerSaid(paint, { text: "Ochre, two coats" }), answerSaid(paint, { choice: "7" })])
      .toEqual(["Barn red", "Hammer, Tape measure", "Ochre, two coats", "7"]);
  });
});

describe("the item of one question, and of the review", () => {
  it("aQuestionsItemIsTheFormAtThatQuestionsStepAndSaysNoQuestions", () => {
    const whole = claude("whole"), tools = stepItem(whole, 2);
    if (tools === null) throw new Error("the second question");
    expect([tools.id, tools.display_digest, tools.ask, tools.select, tools.form, tools.risk]).toEqual([whole.id, whole.display_digest, "Which tools go in the crate?", "many",
      { step: 2, steps: 4, review: false, questions: null }, { level: "routine", rule: null, context_word: null }]);
    expect(tools.options?.map((option) => option.label)).toEqual(["Hammer", "Spirit level", "Tape measure"]);
    // Its context is the question's own, the call's heading and no list of answers; an event's question has none.
    expect([tools.context, tools.context_format, stepItem(claude("event"), 2)?.context]).toEqual([questionsOf(whole)[1]?.context, "markdown", null]);
    expect(tools.context).not.toContain("All 3 questions");
    // Its Reply is a typed answer's where the question takes his words, and is disabled where it takes none.
    expect([stepItem(whole, 1)?.escapes.reply, tools.escapes.reply, stepItem(whole, 3)?.escapes.reply?.via]).toEqual(
      [{ enabled: true, via: "native-text", reason: null }, { enabled: false, via: null, reason: null }, "native-text"]);
    // It is drawn as an item the device can act on, and is one question, not a form answered whole.
    expect([deviceCanAct(tools), digestDocument(tools) !== null, answersWhole(tools, undefined)]).toEqual([true, true, false]);
    // The question the form stands at keeps the item's own rule of risk; any other says its level alone.
    const guests = stepItem(pi(), 2);
    expect([guests?.risk, stepItem(pi(), 1)?.risk]).toEqual([{ level: "protected", rule: "vocab:drop", context_word: null }, { level: "routine", rule: null, context_word: null }]);
    // No such question, and no such form.
    expect([stepItem(whole, 0), stepItem(whole, 4), stepItem(item("c17-poll"), 1), stepItem(formed(whole, { questions: null }), 1)]).toEqual([null, null, null, null]);
    // The form it was made of is left as it was.
    expect([whole.ask, whole.form?.step, whole.form?.questions?.length]).toEqual(["Which paint for the garden shed?", 1, 3]);
  });

  // J255 (John, 2026-12-21: "I don't even want a "Review" button on any of these multi-question forms. Click Send should
  // send"): no review's item is made; the question whose answer sends the form is drawn at the risk of that write.
  it("theQuestionWhoseAnswerSendsTheFormIsDrawnAtTheRiskOfTheQuestionsItAnswers", () => {
    // The highest level among the questions from the form's step on: one answered in the dialog already is not among them.
    expect([riskOfAnswers(claude()), riskOfAnswers(pi())]).toEqual(["routine", "protected"]);
    const risky = withQuestion(claude(), 2, (question) => ({ ...question, risk: "risky" }));
    expect([riskOfAnswers(risky), riskOfAnswers(withQuestion(risky, 3, (question) => ({ ...question, risk: "protected" })))]).toEqual(["risky", "protected"]);
    const behind = withQuestion(pi(), 1, (question) => ({ ...question, risk: "protected" }));
    expect(riskOfAnswers(withQuestion(behind, 2, (question) => ({ ...question, risk: "routine" })))).toBe("routine");
    // The last question of a form whose second is risky is routine itself, and its answer sends a risky write: it is drawn so, its words and
    // its options the question's own; the question the form stands at keeps the item's own rule.
    const last = sendingItem(risky, 3), own = stepItem(risky, 3);
    expect([own?.risk, last?.risk, last?.ask, last?.options, last?.form]).toEqual([{ level: "routine", rule: null, context_word: null },
      { level: "risky", rule: null, context_word: null }, own?.ask, own?.options, own?.form]);
    expect([sendingItem(pi(), 2)?.risk, sendingItem(claude(), 3)?.risk.level]).toEqual([{ level: "protected", rule: "vocab:drop", context_word: null }, "routine"]);
    expect([sendingItem(claude(), 4), sendingItem(item("c17-poll"), 1)]).toEqual([null, null]);
  });
});

describe("his answers, kept for the session by the item's id (A7, A8)", () => {
  it("theFormGoesOnFromTheFirstQuestionWithoutAnAnswerAndItsLastAnswerLeavesNoneWithout", () => {
    const forms = new FormAnswers(), form = claude();
    expect(forms.stand(form)).toEqual({ question: 1, answers: new Map() });
    // No answer completes a form of three while two have none; nor one past its last question or before its step.
    expect([forms.whole(form), forms.completes(form, 1), forms.completes(form, 3), forms.answered(form, 1)]).toEqual([null, false, false, []]);
    expect(forms.answer(form, 1, { choice: "2" })).toBe(true);
    expect(forms.stand(form)?.question).toBe(2);
    expect(forms.answered(form, 2)).toEqual([{ number: 1, ask: "Which paint for the garden shed?", said: "Barn red", his: true }]);
    expect(forms.answer(form, 2, { choices: ["1", "3"] })).toBe(true);
    // At the last question without an answer: his answer to it completes the form (J255), and no other question's does.
    expect([forms.stand(form)?.question, forms.whole(form), forms.completes(form, 3), forms.completes(form, 2), forms.completes(form, 4), forms.completes(form, 0)])
      .toEqual([3, null, true, false, false, false]);
    expect(forms.answered(form, 3)).toEqual([{ number: 1, ask: "Which paint for the garden shed?", said: "Barn red", his: true },
      { number: 2, ask: "Which tools go in the crate?", said: "Hammer, Tape measure", his: true }]);
    expect(forms.answer(form, 3, { text: "The top one, by the window" })).toBe(true);
    // Every question has its answer: there is no review, the screen stands at the last question, and the answers are in the questions'
    // order, as the write carries them; the last question's answer sends it again, and no other's (J258).
    expect([forms.stand(form)?.question, forms.next(form), forms.completes(form, 1), forms.completes(form, 2), forms.completes(form, 3)]).toEqual([3, 3, false, false, true]);
    expect(forms.whole(form)).toEqual([{ choice: "2" }, { choices: ["1", "3"] }, { text: "The top one, by the window" }]);
    expect(forms.answered(form, 3).map((row) => row.said)).toEqual(["Barn red", "Hammer, Tape measure"]);
    // The same answers stand for the form read whole: its contexts are not what they are of.
    expect(forms.whole(claude("whole"))?.length).toBe(3);
  });

  it("anAnswerThatDoesNotFitIsNotKeptAndNoQuestionBeforeTheStepIsAnswered", () => {
    const forms = new FormAnswers(), form = pi();
    expect([forms.answer(form, 2, { choice: "3" }), forms.answer(form, 2, { choices: ["1"] }), forms.answer(form, 1, { choice: "1" }), forms.answer(form, 3, { choice: "1" }),
      forms.answer(item("c17-poll"), 1, { choice: "1" })]).toEqual([false, false, false, false, false]);
    expect(forms.stand(form)).toEqual({ question: 2, answers: new Map() });
    // A form at its second step asks from there, its one question its last: the first question is said as hera kept it, and the write holds
    // one answer, which completes the form.
    expect([forms.completes(form, 2), forms.answered(form, 2)]).toEqual([true, [{ number: 1, ask: "Which basket for the picnic?", said: "Wicker", his: false }]]);
    expect(forms.answer(form, 2, { choice: "1" })).toBe(true);
    expect([forms.stand(form)?.question, forms.whole(form)]).toEqual([2, [{ choice: "1" }]]);
    // Every other question with what was answered: his own beside hera's, the one asked left out.
    expect(forms.answered(form, 0)).toEqual([{ number: 1, ask: "Which basket for the picnic?", said: "Wicker", his: false },
      { number: 2, ask: "Shall I drop the old list of guests?", said: "Keep it", his: true }]);
    // One the dialog holds with nothing kept of it was answered at the terminal: no words.
    expect(forms.answered(withQuestion(form, 1, (question) => ({ ...question, answered: null })), 2)).toEqual([{ number: 1, ask: "Which basket for the picnic?", said: null, his: false }]);
  });

  it("aPressOnAnAnswerGoesBackToItsQuestionAndAnsweringItGoesOnToTheFirstWithoutOne", () => {
    const forms = new FormAnswers(), form = claude();
    forms.answer(form, 1, { choice: "2" });
    forms.answer(form, 2, { choices: ["2"] });
    // Before the last question is answered (J255): he goes back to the first, whose answer then completes nothing.
    const before = forms.changes.get();
    expect([forms.open(form, 1), forms.changes.get() - before, forms.stand(form)?.question, forms.completes(form, 1), forms.next(form)]).toEqual([true, 1, 1, false, 3]);
    expect(forms.answered(form, 1).map((row) => row.number)).toEqual([2]);
    // The other answers stand meanwhile, and the one he gives takes the first's place; the form goes on to the last question, which has none.
    expect(forms.answer(form, 1, { text: "Ochre" })).toBe(true);
    expect([forms.stand(form)?.question, forms.whole(form), forms.completes(form, 3)]).toEqual([3, null, true]);
    // Once each has one, as after the Undo of the form's write, his answer to a question he goes back to only keeps (J258): the form goes
    // on to its last question, whose answer sends it, and the row reads that one meanwhile.
    forms.answer(form, 3, { choice: "4" });
    expect([forms.open(form, 2), forms.stand(form)?.question, forms.completes(form, 2), forms.next(form)]).toEqual([true, 2, false, 3]);
    expect(forms.answer(form, 2, { choices: ["1"] })).toBe(true);
    expect([forms.stand(form)?.question, forms.whole(form), forms.completes(form, 3)]).toEqual([3, [{ text: "Ochre" }, { choices: ["1"] }, { choice: "4" }], true]);
    // No such question to open: before the form's step, past its last, and on an item that is no form.
    expect([forms.open(form, 0), forms.open(form, 4), forms.open(pi(), 1), forms.open(item("c17-poll"), 1)]).toEqual([false, false, false, false]);
  });

  it("theQuestionThatHerasRefusalNamedSendsTheFormAgainAndItsRowReadsItWhileTheFormStandsThere", () => {
    const forms = new FormAnswers(), form = claude();
    forms.answer(form, 1, { choice: "2" });
    forms.answer(form, 2, { choices: ["2"] });
    forms.answer(form, 3, { choice: "4" });
    // hera refused the write and named the first question: the form stands there, his answer to it sends the form again at once, and the
    // row reads it; the last's would too, and the second's would not.
    const before = forms.changes.get();
    expect([forms.open(form, 1, true), forms.changes.get() - before, forms.stand(form)?.question, forms.next(form)]).toEqual([true, 1, 1, 1]);
    expect([forms.completes(form, 1), forms.completes(form, 2), forms.completes(form, 3)]).toEqual([true, false, true]);
    // He goes back to the second from there, by his own press: the named question sends nothing any more, and the row reads the last.
    expect([forms.open(form, 2), forms.next(form), forms.completes(form, 1), forms.completes(form, 2), forms.completes(form, 3)]).toEqual([true, 3, false, false, true]);
    // Named again and answered: the form goes on by itself, to the last, and the question named before is as any other.
    forms.open(form, 1, true);
    expect(forms.answer(form, 1, { choice: "3" })).toBe(true);
    expect([forms.stand(form)?.question, forms.next(form), forms.completes(form, 1), forms.completes(form, 3)]).toEqual([3, 3, false, true]);
    // While a question has no answer, the one named is as any other: only the answer that leaves none without one sends the form.
    const half = new FormAnswers();
    half.answer(form, 1, { choice: "2" });
    half.open(form, 1, true);
    expect([half.stand(form)?.question, half.next(form), half.completes(form, 1), half.completes(form, 2)]).toEqual([1, 2, false, false]);
  });

  it("hisAnswersAreLetGoWhereTheQuestionsOrTheStepAreOthersAndStandOtherwise", () => {
    const answered = (): FormAnswers => {
      const forms = new FormAnswers();
      forms.answer(claude(), 1, { choice: "2" });
      forms.answer(claude(), 2, { choices: ["1"] });
      return forms;
    };
    // Stand: a newer snapshot of the same form, its contexts come, a description changed, an option disabled that he did not choose.
    const same: Item[] = [claude("event", { rev: 9, seq: 90 }), claude("whole"), withQuestion(claude(), 3, (question) => ({ ...question, options: question.options.map((option) => ({ ...option, description: "x" })) })),
      withQuestion(claude(), 1, (question) => ({ ...question, options: question.options.map((option) => (option.key === "3" ? { ...option, enabled: false } : option)) }))];
    for (const [at, now] of same.entries()) {
      const forms = answered();
      expect([forms.stand(now)?.question, forms.stand(now)?.answers.size, forms.changed(now)], String(at)).toEqual([3, 2, false]);
    }
    // Let go: a question's words, an option's label, another step (the dialog went on at the terminal), `typed`, `select`.
    const others: Item[] = [withQuestion(claude(), 3, (question) => ({ ...question, ask: "Which shelf?" })),
      withQuestion(claude(), 2, (question) => ({ ...question, options: question.options.map((option) => (option.key === "2" ? { ...option, label: "Level" } : option)) })),
      formed(withQuestion(claude(), 1, (question) => ({ ...question, done: true, answered: "Barn red" })), { step: 2 }),
      withQuestion(claude(), 1, (question) => ({ ...question, typed: false })), withQuestion(claude(), 3, (question) => ({ ...question, select: "many" }))];
    for (const [at, now] of others.entries()) {
      const forms = answered();
      expect([forms.stand(now)?.answers.size, forms.changed(now), forms.changed(now)], String(at)).toEqual([0, true, false]);
      // And they do not come back with the form as it was.
      expect(forms.stand(claude())?.answers.size, String(at)).toBe(0);
    }
    // An answer whose option hera has disabled since no longer fits: its question is asked again, and the others stand.
    const forms = answered();
    const disabled = withQuestion(claude(), 1, (question) => ({ ...question, options: question.options.map((option) => (option.key === "2" ? { ...option, enabled: false } : option)) }));
    expect([forms.stand(disabled)?.question, forms.stand(disabled)?.answers.size, forms.changed(disabled)]).toEqual([1, 1, false]);
  });

  it("aPurgeTakesAPositronFormsAnswersAndLeavesAPersonalForms", () => {
    const forms = new FormAnswers(), positron = formItem("positron", "whole");
    forms.answer(claude(), 1, { choice: "2" });
    forms.answer(pi(), 2, { text: "Burn it" });
    forms.answer(positron, 1, { text: "Ochre" });
    expect(forms.any()).toBe(true);
    forms.forgetPositron(() => false);
    expect([forms.stand(claude())?.answers.size, forms.stand(pi())?.answers.size, forms.stand(positron)?.answers.size, forms.changed(positron)]).toEqual([1, 1, 0, false]);
    // A form kept as a personal item's whose item the session holds as a Positron item now goes too; and one that turned Positron is kept as one from then on.
    forms.forgetPositron((id) => id === pi().id);
    expect([forms.stand(claude())?.answers.size, forms.stand(pi())?.answers.size]).toEqual([1, 0]);
    forms.stand({ ...claude(), positron: true });
    forms.forgetPositron(() => false);
    expect([forms.stand(claude())?.answers.size, forms.any()]).toEqual([0, false]);
    // A form he only went back in, with no answer kept, is nothing a reload would lose.
    forms.open(claude(), 1);
    expect(forms.any()).toBe(false);
  });

  it("theAnswersOfAnItemThatLeftAreLetGoWithNothingTold", () => {
    const forms = new FormAnswers();
    forms.answer(claude(), 1, { choice: "2" });
    forms.answer(pi(), 2, { choice: "1" });
    const before = forms.changes.get();
    forms.left(claude().id);
    expect([forms.stand(claude())?.answers.size, forms.stand(pi())?.answers.size, forms.changes.get() - before, forms.changed(claude())]).toEqual([0, 1, 0, false]);
  });

  it("aFormsAnswersAreForgottenByItsIdAndAllOfThemAtThePairingsEnd", () => {
    const forms = new FormAnswers();
    forms.answer(claude(), 1, { choice: "2" });
    forms.answer(pi(), 2, { text: "Burn it" });
    const before = forms.changes.get();
    forms.forget(claude().id);
    expect([forms.stand(claude())?.answers.size, forms.stand(pi())?.answers.size, forms.changes.get() - before, forms.changed(claude())]).toEqual([0, 1, 1, false]);
    forms.forget(claude().id);
    expect(forms.changes.get() - before).toBe(1);
    forms.answer(claude(), 1, { choice: "1" });
    forms.forgetAll();
    expect([forms.stand(claude())?.answers.size, forms.stand(pi())?.answers.size, forms.whole(pi())]).toEqual([0, 0, null]);
  });

  it("whatIsKeptIsACopyOfTheKeysHeChecked", () => {
    const forms = new FormAnswers(), keys = ["1", "3"];
    forms.answer(claude(), 2, { choices: keys });
    keys.push("2");
    expect(forms.stand(claude())?.answers.get(2)).toEqual({ choices: ["1", "3"] });
  });
});

// What he has entered of a question of Pi's question bridge and not sent (CC-236; John's J256: the box of his own words, and the bridge's
// editor for several questions, which had each lost it at an Undo, a step to another item and a host lost for a moment). It is kept with his
// answers to the forms, in memory, by the item's id, in the shape it is sent in, and goes by the same hooks.
describe("what he entered of a question of Pi's question bridge", () => {
  const TWO = direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"]), bridgeQuestion("Say why", [], { allowFreeform: true })]);
  const asked = (): Item => bridgeItem(TWO);
  const other = (over: Partial<Item> = {}): Item => bridgeItem(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowFreeform: true })]), "routine",
    { id: "page:1f1e2d3c4b5a69788796a5b4c3d2e1f0", ...over });

  it("isKeptByTheItemsIdForTheSameOpeningAtTheSameLevelOfRisk", () => {
    const forms = new FormAnswers();
    expect([forms.entered(asked()), forms.any()]).toEqual([null, false]);
    const before = forms.entries.get();
    forms.enter(asked(), [{ choices: ["2"] }, { text: "As I said " }]);
    forms.enter(other(), [{ text: "Gamma" }]);
    // As he typed it, and told to the screen that draws it.
    expect([forms.entered(asked()), forms.entered(other()), forms.any(), forms.entries.get() - before]).toEqual([[{ choices: ["2"] }, { text: "As I said " }], [{ text: "Gamma" }], true, 2]);
    // The copy a row holds lacks the bridge's block and says nothing of the question: it is given nothing, and takes nothing.
    const row = asked();
    delete row.direct;
    expect([forms.entered(row), forms.entered(asked())?.length]).toEqual([null, 2]);
    // Another opening is another question; and one whose risk hera raised under the same opening has his choice asked again. What was entered is let go.
    for (const now of [{ ...asked(), direct: { ...TWO, opening: "b".repeat(64) } }, bridgeItem(TWO, "protected")]) {
      forms.enter(asked(), [{ choices: ["2"] }, {}]);
      expect([forms.entered(now), forms.entered(asked())]).toEqual([null, null]);
    }
    expect(forms.entered(other())).toEqual([{ text: "Gamma" }]);
  });

  it("isLetGoAtNothingEnteredAPurgeOfPositronsAnItemThatLeftAndThePairingsEnd", () => {
    const forms = new FormAnswers();
    // Cleared or cancelled; and answers that say nothing are none, which a reload would not lose.
    forms.enter(asked(), [{ choices: ["2"] }, {}]);
    forms.enter(asked(), null);
    for (const nothing of [{}, { text: "" }]) {
      forms.enter(other(), [{ text: "Gamma" }]);
      forms.enter(other(), [nothing]);
      expect([forms.entered(asked()), forms.entered(other()), forms.any()]).toEqual([null, null, false]);
    }
    // A purge takes a Positron item's, by the item as it was, as it was last read, or as the session holds it now, and leaves a personal one's.
    const enter = (positron: boolean): void => {
      forms.enter(asked(), [{ choices: ["2"] }, {}]);
      forms.enter(other({ positron }), [{ text: "Gamma" }]);
    };
    for (const [name, positron, turned, now] of [["entered as one", true, false, false], ["read as one since", false, true, false], ["held as one now", false, false, true]] as const) {
      enter(positron);
      if (turned) forms.entered(other({ positron: true }));
      forms.forgetPositron((id) => now && id === other().id);
      expect([forms.entered(other()), forms.entered(asked())], name).toEqual([null, [{ choices: ["2"] }, {}]]);
    }
    enter(false);
    forms.left(other().id);
    expect([forms.entered(other()), forms.entered(asked())]).toEqual([null, [{ choices: ["2"] }, {}]]);
    forms.forgetAll();
    expect([forms.entered(asked()), forms.any()]).toEqual([null, false]);
  });
});

// A series of Pi's question bridge (CC-246; John's J270 of 2026-12-23: "Each question should be its own card, and if that question is a
// poll-type question, then the buttons for that card should also appear in the inbox pane. As soon as I select one answer, it should move the
// card to the next question and the inbox entry to the next set of buttons. [...] There should only be one approach here."). hera serves it as a
// form (CC-245), and his answers to it are kept, read and gone on from as those to any form answered whole. What differs is what the bridge
// takes of a question beside a tap, and the one write, which is the bridge's.
describe("a series of Pi's question bridge", () => {
  const whole = (): Item => seriesItem(SERIES), row = (): Item => listed(whole());
  // One question that takes several, his words beside them and a note; then one that only his words answer; then one that takes nothing more.
  const MIXED = direct("ask_user", [bridgeQuestion("Which of these?", ["Hammer", "Level", "Tape"], { allowMultiple: true, allowFreeform: true, allowComment: true }),
    bridgeQuestion("Anything else?", [], { allowFreeform: true, allowSkip: true }), bridgeQuestion("Go on?", ["Yes", "No"], { allowComment: true })]);

  it("isAFormAnsweredWholeOnItsRowsCopyAndOnTheCopyReadWhole", () => {
    for (const of of [whole(), row()])
      expect([isBridged(of), answersWhole(of, undefined), wholeQuestions(of)?.map((question) => question.ask)]).toEqual([true, true, ["Which colour?", "Which size?", "Which day?"]]);
    // What one tap answers, an item of no bridge, and the item that a gateway from before CC-245 serves of a series are no such form.
    expect([bridgeItem(WARDEN), bridgeItem(SERIES), item("c17-poll")].map((of) => [isBridged(of), answersWhole(of, undefined)])).toEqual([[true, false], [true, false], [false, false]]);
    // Nor one whose questions are not those of the bridge's own block, to the letter: he answers what the form asks, and the one write is bound to
    // the block and answers its questions in order, by the places of their options.
    const [colour, size, day] = SERIES.spec.questions as [DirectQuestion, DirectQuestion, DirectQuestion];
    const others: [string, DirectQuestion[]][] = [["a fourth question", [colour, size, day, bridgeQuestion("Which way?", ["Up"])]], ["another order", [size, colour, day]],
      ["other words", [{ ...colour, question: "Which hue?" }, size, day]], ["options the other way about", [{ ...colour, options: [...colour.options].reverse() }, size, day]],
      ["an option more", [colour, { ...size, options: [...size.options, { title: "None" }] }, day]], ["several of them", [colour, size, { ...day, allowMultiple: true }]],
      ["no words of his", [{ ...colour, allowFreeform: false }, size, day]]];
    for (const [name, questions] of others) expect(answersWhole({ ...whole(), direct: { ...SERIES, spec: { ...SERIES.spec, questions } } }, undefined), name).toBe(false);
    // Nor one of which an option's key is not its place, by which the write names it.
    expect(answersWhole(withQuestion(whole(), 1, (question) => ({ ...question, options: question.options.map((option) => ({ ...option, key: String(3 - Number(option.key)) })) })), undefined)).toBe(false);
  });

  it("aRowsCopyIsReadWholeFirstWhateverItsFirstQuestionOffers", () => {
    // Its first question may offer no option: only his words answer it.
    const words = direct("ask_user", [bridgeQuestion("Say why", [], { allowFreeform: true }), bridgeQuestion("Go on?", ["Yes", "No"])]);
    expect([row(), listed(seriesItem(words)), whole(), listed(bridgeItem(WARDEN)), listed(bridgeItem(SERIES)), item("c17-poll")].map(readsBridgeFirst)).toEqual([true, true, false, true, false, false]);
    expect(readsBridgeFirst({ ...row(), marks: { ...row().marks, needs_pane: "Answer in the pane." } })).toBe(false);
  });

  it("aQuestionOfItIsDrawnAsABridgeQuestionOfOne", () => {
    const size = stepItem(whole(), 2);
    if (size === null) throw new Error("the second question");
    expect([size.ask, size.context, size.options?.map((option) => option.label), size.form]).toEqual(["Which size?", "Three things to settle\n\nThe sizes are in stock.", ["Small", "Large", "Any"],
      { step: 2, steps: 4, review: false, questions: null }]);
    // The bridge's block says that question alone, so that what it allows beside a tap is read as of a question of one; it is drawn as an item
    // the device can act on, and no Reply of one line stands beside it.
    expect([size.direct?.spec.questions.map((one) => one.question), size.direct?.spec.heading, size.direct?.opening, tapsDirect(size), deviceCanAct(size), size.escapes.reply?.enabled])
      .toEqual([["Which size?"], "Three things to settle", SERIES.opening, true, true, false]);
    expect(whole().direct?.spec.questions).toHaveLength(3);
    // The row's copy says as much of it as it holds.
    const drawn = stepItem(row(), 2);
    expect([drawn?.ask, drawn?.options?.map((option) => option.label), drawn !== null && "direct" in drawn]).toEqual(["Which size?", ["Small", "Large", "Any"], false]);
  });

  it("takesOfAQuestionWhatTheBridgeTakesOfIt", () => {
    const forms = new FormAnswers(), series = seriesItem(MIXED), long = "x".repeat(4000);
    const takes = (number: number, answers: FormAnswer[]): boolean[] => answers.map((answer) => forms.answer(series, number, answer));
    // Several, with his words or a note beside them, or his words alone, of several lines; no skip where it allows none, and no one key.
    expect(takes(1, [{ choices: ["1", "3"] }, { choices: ["1"], text: "And a saw" }, { choices: ["1"], comment: "The old one" }, { text: "A saw\nand a plane" }, { choice: "1" }, { skip: true },
      { choices: [] }, { choices: ["3", "1"] }, { choices: ["4"] }])).toEqual([true, true, true, true, false, false, false, false, false]);
    // Only his words, up to the bridge's 4,000 characters and trimmed, or a skip.
    expect(takes(2, [{ text: long }, { text: "  A lamp \n" }, { skip: true }, { text: long + "x" }, { text: "  \n" }, { text: "a\u0007b" }, { choice: "1" }])).toEqual([true, true, true, false, false, false, false]);
    // One option, with a note where he gives one of at most 500; no words and no skip.
    expect(takes(3, [{ choice: "2" }, { choices: ["2"], comment: "Not yet" }, { choices: ["2"], comment: "x".repeat(501) }, { text: "No" }, { skip: true }, { choices: ["1", "2"] }, { choice: "3" }]))
      .toEqual([true, true, false, false, false, false, false]);
    // And a session's own dialog takes none of the bridge's: no note, no words beside several, no skip, no second line.
    const [paint, tools] = questionsOf(claude());
    if (paint === undefined || tools === undefined) throw new Error("two questions");
    expect([fits(paint, { choices: ["1"], comment: "x" }), fits(tools, { choices: ["1"], text: "x" }), fits(tools, { choices: ["1"], comment: "x" }), fits(paint, { skip: true }), fits(paint, { text: "a\nb" })])
      .toEqual([false, false, false, false, false]);
  });

  // The item's own `context_format` is its first question's, null where that one has no context: a later question's context is Markdown all the same (C8.30).
  it("aLaterQuestionsContextIsMarkdownWhereTheFirstHasNone", () => {
    const series = seriesItem(direct("ask_user", [bridgeQuestion("Which colour?", ["Red"]), { ...bridgeQuestion("Which size?", ["Small"]), context: "**In stock**: all" }]));
    expect([series.context_format, stepItem(series, 1)?.context_format, stepItem(series, 2)?.context, stepItem(series, 2)?.context_format]).toEqual([null, null, "**In stock**: all", "markdown"]);
  });

  it("hisAnswersOfItsScreenAreReadByItsRowWhoseCopyLacksTheBridgesBlock", () => {
    const forms = new FormAnswers();
    expect(rowStep(row(), undefined, forms)).toMatchObject({ number: 1, last: false, asked: { ask: "Which colour?" } });
    // A skip and words of several lines, given on the screen, and an option pressed on the row between them.
    expect([forms.answer(whole(), 1, { skip: true }), rowStep(row(), undefined, forms)?.number, forms.choose(row(), 2, "3")]).toEqual([true, 2, true]);
    expect([rowStep(row(), undefined, forms), rowItem(row(), undefined, forms).ask]).toMatchObject([{ number: 3, last: true, asked: { ask: "Which day?" } }, "Which day?"]);
    expect([forms.stand(whole())?.question, forms.completes(whole(), 3), forms.whole(row())]).toEqual([3, true, null]);
    forms.answer(whole(), 3, { text: "Any day\nbut Sunday" });
    const given = [{ skip: true }, { choice: "3" }, { text: "Any day\nbut Sunday" }];
    expect([forms.whole(row()), forms.whole(whole()), forms.next(row()), forms.changed(row())]).toEqual([given, given, 3, false]);
  });

  it("theOneWriteCarriesHisAnswersAsTheBridgeTakesThem", () => {
    const answers: FormAnswer[] = [{ choices: ["1", "3"], text: " And a saw ", comment: " " }, { text: " A lamp\nor two \n" }, { choice: "2" }];
    const written = directForm(MIXED, answers);
    expect(written).toEqual({ v: 1, opening: MIXED.opening, answers: [{ choices: ["1", "3"], text: "And a saw" }, { text: "A lamp\nor two" }, { choices: ["2"] }] });
    expect(fitsDirect(MIXED, written.answers)).toBe(true);
    expect(directForm(SERIES, [{ skip: true }, { choices: ["1"], comment: "Small" }]).answers).toEqual([{ skip: true }, { choices: ["1"], comment: "Small" }]);
    // What no screen shows of his words, a joiner in an emoji, a half-space, a soft hyphen or a pasted zero-width space, goes: the bridge takes no
    // words that hold one, and would refuse the whole series, no question named. Words that are nothing else are none.
    expect(directForm(SERIES, [{ text: "co\u00ADoperate\u200B \u{1F937}\u200D\u2642" }, { text: "\u0645\u06CC\u200C\u0631\u0648\u0645" }, { choices: ["1"], comment: "\u200B" }]).answers)
      .toEqual([{ text: "cooperate \u{1F937}\u2642" }, { text: "\u0645\u06CC\u0631\u0648\u0645" }, { choices: ["1"] }]);
    // What is written is a copy of what is kept.
    const keys = ["1"], copied = directForm(MIXED, [{ choices: keys }]);
    keys.push("2");
    expect(copied.answers).toEqual([{ choices: ["1"] }]);
  });

  it("theListOfHisAnswersSaysASkipAndWhatStandsBesideAChoice", () => {
    const [tools, more, go] = wholeQuestions(seriesItem(MIXED)) ?? [];
    if (tools === undefined || more === undefined || go === undefined) throw new Error("three questions");
    expect([answerSaid(tools, { choices: ["1", "3"], text: "And a saw", comment: "The old ones" }), answerSaid(more, { skip: true }), answerSaid(go, { choices: ["2"], comment: "Not yet" }), answerSaid(go, { choice: "1" })])
      .toEqual(["Hammer, Tape \u00B7 And a saw \u00B7 The old ones", "Skipped", "No \u00B7 Not yet", "Yes"]);
  });

  it("whatHeEntersOfAQuestionIsKeptByThatQuestionAndHisAnswerIsPutBackWhereHeComesBackToIt", () => {
    const forms = new FormAnswers();
    forms.enter(whole(), [{ text: "Teal" }], 1);
    forms.enter(whole(), [{ text: "Huge " }], 2);
    expect([forms.entered(whole(), 1), forms.entered(whole(), 2), forms.entered(whole(), 3), forms.any()]).toEqual([[{ text: "Teal" }], [{ text: "Huge " }], null, true]);
    // Cleared at one question, the other's stands; cleared at both, nothing is kept.
    forms.enter(whole(), null, 1);
    expect([forms.entered(whole(), 1), forms.entered(whole(), 2)]).toEqual([null, [{ text: "Huge " }]]);
    forms.enter(whole(), [{ text: "" }], 2);
    expect([forms.entered(whole(), 2), forms.any()]).toEqual([null, false]);
    // He comes back to a question he answered: the box opens on his words and the editor on his choice, where he has entered nothing else there since.
    forms.answer(whole(), 1, { text: "Teal, or green" });
    forms.answer(whole(), 2, { choice: "2" });
    forms.answer(whole(), 3, { skip: true });
    forms.enter(whole(), [{ text: "Teal, or gr" }], 1);
    for (const number of [1, 2, 3]) forms.open(whole(), number);
    expect([1, 2, 3].map((number) => forms.entered(whole(), number))).toEqual([[{ text: "Teal, or gr" }], [{ choices: ["2"] }], null]);
    forms.enter(whole(), null, 1);
    forms.open(whole(), 1);
    expect(forms.entered(whole(), 1)).toEqual([{ text: "Teal, or green" }]);
    // Another opening's go, with every question's.
    expect([forms.entered({ ...whole(), direct: { ...SERIES, opening: "b".repeat(64) } }, 2), forms.entered(whole(), 1)]).toEqual([null, null]);
  });
});
