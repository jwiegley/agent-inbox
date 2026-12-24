// A form answered whole (C8.30; J221, the owner's choice of 2026-12-14: "The
// page gets all of a form's questions up front: you tap through them with no
// wait, and one Submit sends them all in the background while you go on to
// the next item, with one Undo for the whole form").
//
// Until that day each question of a form was one answer of its own, held on
// hera, typed into the session's dialog, and only then did she serve the
// next: 4 to 6 s from his press to the next question, measured over five days
// of his forms. Now hera says every question on the item (`form.questions`),
// and the item's own screen asks them one after another from what it holds:
// each answer is kept here, in memory, and the next question shows at once,
// with no request. Until J255 the last was followed by the page's own
// review, which listed what he chose and had the one Submit. John, of
// 2026-12-21 (J255): "I don't even want a "Review" button on any of these
// multi-question forms. Click Send should send, never ask me whether I want
// to submit the questions I just selected." So his answer to the last
// question he has not answered is the one write (`AnswerFlow.answerForm`),
// made at once under the hold and the strip's one Undo, and the screen goes
// on from it as from any answer (J104, J223). Until then each question lists
// what he has answered of the others, each answer a way back to its
// question; the Undo is the way back once the form is sent. Once each has
// an answer, as after that Undo, it is the form's last question whose
// answer sends it again, and an answer he changes on the way only keeps
// (J258, John, 2026-12-21: "Answering the final question should
// automatically submit the answers to all of the questions"); but where
// hera refused the write and named a question, his answer to that question
// sends it again (`completes`).
//
// What is here: which items are such forms (`wholeQuestions`); an answer to
// one question and whether it fits it (`FormAnswer`, `fits`); the item of one
// question, as the screen draws it with the code that draws a step
// (`stepItem`); what he has answered, by the item's id, for the session
// (`FormAnswers`), and whether an answer to a question leaves none without
// one, which sends the form (`completes`); and the step that the row of such
// a form in the Inbox's list reads from it, the next question he has not
// answered (`rowStep`, `rowItem`; J251).
//
// Memory only (the forms' design, A7 and A8). Nothing here is stored: an
// answer is kept by the item's id for as long as the page lives, as the
// boxes of a question of several are (item/checks.ts), and no longer than
// the pairing. A page loaded anew begins each form again. A purge of
// Positron text takes the answers of every Positron form, his typed words
// among them (C1.6), and leaves a personal form's (the coordinator's ruling
// of 2026-12-14 on the review of this work: the page is purged at every
// hide, a phone's at each switch of apps, and a form half answered there
// would begin again each time). And the answers of a form that has left the
// stream for good, answered or gone, are let go as hera says so.
//
// The answers are of the form as he saw it: its questions' words, their
// options by key and label, which of them take several and which his words
// (the form's own digest document, digest.ts), and the step the dialog
// stands at. Where hera serves the item with other questions or at another
// step, his answers are of a form that is no more, and are let go
// (`FormAnswers.of`): the screen then begins at the form's step.
//
// A series of Pi's question bridge is such a form too (CC-245, CC-246;
// John's J270 of 2026-12-23: "Each question should be its own card, and if
// that question is a poll-type question, then the buttons for that card
// should also appear in the inbox pane. [...] There should only be one
// approach here."): hera serves every bridged question that one tap does not
// answer as a form at its first question, and all of the above holds for it.
// Two things are the bridge's own. What a question takes beside a tap, by its
// own flags in the bridge's block (`direct`): his words of several lines, a
// note beside a choice, a skip (`takes`). And the one write, which names the
// bridge's opening (`directForm`). The block comes with the item read whole
// alone, so a row's copy lacks it, and its write reads the item whole first
// (`readsBridgeFirst`; `AnswerFlow.answerForm`).
import { canonicalBytes, CanonicalError } from "../canonical";
import { formAnswerBody } from "../net/endpoints";
import { formDigestDocument } from "../digest";
import { Cell } from "../observe";
import { KNOWN, isKnown } from "../wire/enums";
import { skippedAnswer } from "../lines";
import { hasUnknownValues } from "../wire/item";
import type { Escape, FormQuestion, Item } from "../wire/item";
import { typedRefusal } from "./replyText";

// The `select` of a question of which several options may be chosen.
const MANY = "many";

// An answer to one question of a form, as the one write carries it (the
// forms' design, A3): an option's key; the keys of the options checked, in
// the options' order, for a question that takes several; or his own words,
// as he typed them, where the question takes words.
export type DialogAnswer = { choice: string } | { choices: readonly string[] } | { text: string };

// And an answer to one question of a series of Pi's question bridge (CC-246), which may have more: his words beside
// the options he checked, a note beside his choice, or a skip, as the bridge takes them (wire/direct.ts).
export type FormAnswer = { choice: string } | { choices: readonly string[]; text?: string; comment?: string } | { text: string } | { skip: true };

// The questions of `item` where it is a form whose answers hera takes whole,
// and that this build can answer so; null for every other item, which is
// answered as it ever was: one that is no form, a form that says no
// questions (a router card's, one from an older gateway), a form at its
// review, and a withheld item, whose questions are not known until it is
// read whole. Null too where what hera sent is not the form the contract
// describes, one question for each step but the review, the step among
// them, each before the step `done` and no other, or holds a `select` or a
// level of risk this build does not know: such a form is answered a step at
// a time, by the item's own fields, and nothing is guessed. And null where
// a question from the step on has no answer to offer, every option of it
// disabled and no words taken: he would come to it and could not go on, and
// nothing he had answered before it could be sent, where a step at a time
// sends each answer as it is given.
import type { Direct, DirectAnswer, DirectForm, DirectQuestion } from "../wire/direct";
import { askedQuestion } from "./bridgeAsks";

export type Submission = readonly FormAnswer[] | { direct: DirectForm };

export const DIRECT_BODY_MAX = 64 * 1024;

// The UUID, UTC timestamp with milliseconds and SHA-256 all have fixed encoded widths.
// Use the same body builder and encoder as the signing client, including all metadata.
export function directBytes(direct: DirectForm, holdMs: number): number {
  const body = formAnswerBody({ direct, answer_id: "0".repeat(36), given_at: "1970-01-01T00:00:00.000Z",
    hold_ms: Math.max(3000, holdMs), path: "screen", from: 0, answers: [] }, "0".repeat(64), "");
  try {
    return canonicalBytes({ ...body }).length;
  } catch (error) {
    if (error instanceof CanonicalError) return Infinity;
    throw error;
  }
}

export function fitsDirect(direct: Direct, answers: DirectAnswer[]): boolean {
  const words = (s: string, max: number) => s.trim() === s && !!s && [...s].length <= max
    && !/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u.test(s.replaceAll("\n", ""));
  return answers.length === direct.spec.questions.length && direct.spec.questions.every((q, i) => {
    const a = answers[i];
    if (!a) return false;
    if (a.skip) return q.allowSkip && Object.keys(a).length === 1;
    if (a.text !== undefined && (!q.allowFreeform || !words(a.text, direct.textLimit))) return false;
    if (!a.choices) return a.text !== undefined && a.comment === undefined;
    if (a.comment !== undefined && (!q.allowComment || !words(a.comment, direct.commentLimit))) return false;
    if (!q.allowMultiple && (a.choices.length !== 1 || a.text !== undefined)) return false;
    const keys = q.options.map((_, n) => String(n + 1)).filter(key => a.choices?.includes(key));
    return keys.length > 0 && keys.length === a.choices.length && keys.every((key, n) => a.choices?.[n] === key);
  });
}

// The one write of `answers`, one for each question of the series whose bridge's block is `direct`, as the bridge takes it
// (CC-246): under its opening, an option pressed as a choice of one, and his words trimmed.
export function directForm(direct: Direct, answers: readonly FormAnswer[]): DirectForm {
  return { v: 1, opening: direct.opening, answers: trimmedAnswers(answers.map((answer): DirectAnswer =>
    ("choice" in answer ? { choices: [answer.choice] } : "choices" in answer ? { ...answer, choices: [...answer.choices] } : answer))) };
}

// `answer`, an answer of the bridge's own controls to one question, as the answer of that question of a series (CC-246); null for one that says
// nothing.
export function formAnswerOf(answer: DirectAnswer | undefined): FormAnswer | null {
  if (answer?.skip === true) return { skip: true };
  const { choices, text, comment } = answer ?? {};
  if (choices !== undefined) return { choices, ...(text === undefined ? {} : { text }), ...(comment === undefined ? {} : { comment }) };
  return text === undefined ? null : { text };
}

// His words as they are judged and sent (CC-236): trimmed, since a question takes none that begins or ends in white space (`fitsDirect`) and an
// iPhone's keyboard puts a space after a word by itself, under which Send took no press; and without the format characters that no screen shows (CC-246),
// a joined emoji's joiner, a half-space, a soft hyphen or a pasted zero-width space, since the bridge takes no words that hold one, and would refuse a
// whole series for them, no question named. What he typed is drawn and kept as he typed it.
export function wordsSent(words: string | undefined): string {
  return (words ?? "").replace(/\p{Cf}/gu, "").trim();
}

// `answers` as they are judged and sent: his words so (`wordsSent`), and words of which nothing is left, left out, so that a note or an addition that
// says nothing is none.
export function trimmedAnswers(answers: readonly DirectAnswer[]): DirectAnswer[] {
  return answers.map(({ text, comment, ...rest }) => {
    const said = wordsSent(text), note = wordsSent(comment);
    return { ...rest, ...(said === "" ? {} : { text: said }), ...(note === "" ? {} : { comment: note }) };
  });
}

// Whether one tap answers a question of Pi's question bridge whose specification is `spec` (CC-222; John's J245 of
// 2026-12-20: "It should only need a click of "Allow once", on a button within the inbox list or the right-side
// entry."): it asks one question, which has at least one option and takes one of them, whatever else it allows,
// typed words, a note or a skip (CC-226; his J252 of 2026-12-21: "I want *any* poll question to always operate in
// the same, optimal fashion where the buttons are in the inbox"). It is hera's own rule (the gateway's
// questionbridge.one_tap), by which she gives the item of such a question its options. Until J252 a question that
// also allowed words, a note or a skip was the editor's alone. The question is the one its screen asks
// (item/bridgeAsks.ts): of pi-goal-x's goal draft, the one beside its Completion auditor, which hera answers (J254).
export function oneTap(spec: Direct["spec"]): boolean {
  const only = askedQuestion(spec);
  return only !== null && only.options.length > 0 && !only.allowMultiple;
}

// Whether `item` is a question of Pi's question bridge that one tap answers, on its row and on its screen: hera gave
// it its options, by the rule that `oneTap` reads here too. Its row draws them as buttons, as any question's does
// (stream/rowActions.ts), and its screen is any question's, its answer bar and all, with what the bridge's editor
// shows over its choices read alone (ui/item/DirectQuestions.tsx, DirectContext). A tap on an option is the
// answer of one option that any item takes (`AnswerFlow.answer`), and hera delivers it through the bridge. Every
// other bridge question is asked as a form (`wholeQuestions`); one question that comes as none, from a gateway before CC-245, by the editor.
export function tapsDirect(item: Item): boolean {
  return item.direct !== undefined && (item.options ?? []).length > 0 && oneTap(item.direct.spec);
}

// Whether `item` is a question of Pi's question bridge, or a series of them: by its call, which every copy of it names, the
// copy that a row holds among them, which lacks the bridge's block.
export function isBridged(item: Item): boolean {
  return item.direct !== undefined || (item.native.tool_use_id ?? "").startsWith("broker:");
}

// Whether `item`, a copy that a row holds, is a question of Pi's question bridge that its row answers, one that one tap
// answers or a series (CC-246), whose bridge block the copy lacks. Every row's copy lacks it: hera serves the block
// (`direct`) with the item read whole alone (C3.2; the gateway's model.contextless), and the display digest that an answer
// binds covers it (C5.1), so the page cannot bind an answer to such a copy. Such a row has its buttons all the same, under
// every other guard of a device that may act, and a press that sends reads the item whole first and answers that copy
// (`AnswerFlow.answer`; CC-222; `AnswerFlow.answerForm`), which bears out that it is a question of one tap, or the series
// he answered.
export function readsBridgeFirst(item: Item): boolean {
  return item.direct === undefined && isBridged(item) && ((item.options ?? []).length > 0 || item.form !== null)
    && !item.withheld && item.marks.needs_pane === null && !hasUnknownValues(item);
}

// Whether `questions`, a series' as its form says them, are those of the bridge's own block, `asked`, to the letter (CC-246): their words, their
// options in order, and what each takes. He answers what the form asks, and the one write is bound to the block, through the display digest, and
// answers the block's questions in order by the places of their options: where the two differed he would sign an answer to words he never read.
// hera makes the form of the block, whose words she takes only as she serves them, so that they differ nowhere.
function saysTheBlock(questions: readonly FormQuestion[], asked: readonly DirectQuestion[]): boolean {
  return questions.length === asked.length && questions.every((question, at) => {
    const own = asked[at];
    return own !== undefined && question.ask === own.question && takesMany(question) === own.allowMultiple && question.typed === own.allowFreeform
      && question.options.length === own.options.length && question.options.every((option, n) => option.key === String(n + 1) && option.label === own.options[n]?.title);
  });
}

export function wholeQuestions(item: Item): readonly FormQuestion[] | null {
  const form = item.form;
  if (form === null || form.review || item.withheld || form.questions === null) return null;
  const questions = form.questions;
  if (questions.length === 0 || questions.length !== form.steps - 1 || !Number.isInteger(form.step) || form.step < 1 || form.step > questions.length) return null;
  if (item.direct !== undefined && !saysTheBlock(questions, item.direct.spec.questions)) return null;
  const read = questions.every((question, at) => (question.select === null || isKnown(KNOWN.select, question.select)) && isKnown(KNOWN.riskLevel, question.risk)
    && question.done === (at + 1 < form.step));
  const answerable = questions.every((question, at) => at + 1 < form.step || question.typed || question.options.some((option) => option.enabled));
  return read && answerable ? questions : null;
}

// Whether `item` is answered whole on this page now: it is such a form
// (`wholeQuestions`), and hera has not refused a whole answer to it as a
// body she cannot read (`stepwise`, the flow's own record of those items:
// a gateway that does not know the write, after a rollback; A4), after which
// the item is answered a step at a time for the rest of the session.
export function answersWhole(item: Item, stepwise: ReadonlySet<string> | undefined): boolean {
  return wholeQuestions(item) !== null && stepwise?.has(item.id) !== true;
}

// The step of the form `item` that its row in the Inbox's list reads (J251; John, 2026-12-21: "Once I click to select
// something for question one, the inbox item should actually update to show question two of four with the buttons for
// those questions"): the first question, from the form's step on, that has no answer of his in the page's draft
// `forms`, the very answers the form's own screen keeps and draws (`FormAnswers`, read and never copied), as the item of
// that question (`stepItem`); and whether his answer to it sends the form, every other question from the form's step
// on having one (`last`; J255, `FormAnswers.completes`). Once each has one, as after the Undo of the form's write, it
// is the form's last question, whose answer sends the form again (J258); or, after hera's refusal of that write that
// named a question, the question she named, whose answer sends it again (`FormAnswers.next`). With no draft to read,
// the question at the form's step, which sends the form where no other follows it. Null for any item that is no form
// answered whole (`answersWhole`, by `stepwise`).
export function rowStep(item: Item, stepwise: ReadonlySet<string> | undefined, forms: FormDraft | undefined): { number: number; asked: Item; last: boolean } | null {
  const form = item.form;
  if (form === null || !answersWhole(item, stepwise)) return null;
  const number = forms === undefined ? form.step : forms.next(item);
  if (number === null) return null;
  const last = forms === undefined ? form.step === form.steps - 1 : forms.completes(item, number);
  const asked = last ? sendingItem(item, number) : stepItem(item, number);
  return asked === null ? null : { number, asked, last };
}

// The item that the row of `item` reads (J251): the item itself, as hera serves it, where the row reads the form's step,
// and for any item that is no form answered whole; else the item of the question that the row reads (`rowStep`). Its
// words, its marks and its options are the row's. Where the row's buttons send the form (`last`), it is at the level
// of risk of that write (`sendingItem`), the form's step among them, so that the row's `!` says what they say: as
// after hera's refusal that named the step's question, of a form whose later question is riskier.
export function rowItem(item: Item, stepwise: ReadonlySet<string> | undefined, forms: FormDraft | undefined): Item {
  const step = rowStep(item, stepwise, forms);
  if (step === null) return item;
  if (step.number !== item.form?.step) return step.asked;
  return step.last ? { ...item, risk: step.asked.risk } : item;
}

// What the rows of the Inbox's list read of his answers (J251, J255): the session's `FormAnswers` itself, read at each
// drawing and never written there.
export type FormDraft = Pick<FormAnswers, "next" | "completes">;

// Whether `question` takes several of its options.
function takesMany(question: FormQuestion): boolean {
  return question.select === MANY;
}

// Whether `answer` is one that `question` takes, as hera judges it at the
// door (A2 of the forms' design): an enabled option's key for a question of
// one; at least one key, each an enabled option's, each once and in the
// options' order, for a question that takes several; his words, where the
// question takes words and they are a typed answer's (`typedRefusal`: one
// line, 1 to 500 characters once hera's sanitizer has read them). A session's
// dialog takes nothing beside a choice, and no skip.
export function fits(question: FormQuestion, answer: FormAnswer): answer is DialogAnswer {
  const enabled = question.options.filter((option) => option.enabled).map((option) => option.key);
  if ("skip" in answer) return false;
  if ("choice" in answer) return !takesMany(question) && enabled.includes(answer.choice);
  if (!("choices" in answer)) return question.typed && typedRefusal(answer.text) === null;
  const chosen = new Set(answer.choices);
  return Object.keys(answer).length === 1 && takesMany(question) && answer.choices.length > 0 && chosen.size === answer.choices.length
    && enabled.filter((key) => chosen.has(key)).join("\n") === answer.choices.join("\n");
}

// The bridge's block of the question `number` alone, of the series `item` (CC-246): what the question takes is then read as of a bridged
// question of one, by its own flags. Null for a copy that lacks the block, and for any other item.
function askedAlone(item: Item, number: number): Direct | null {
  const direct = item.direct, asked = direct?.spec.questions[number - 1];
  return direct === undefined || asked === undefined ? null : { ...direct, spec: { ...direct.spec, questions: [asked] } };
}

// Whether `answer` is one that the question `number` of the form `item` takes: of a session's dialog by `fits`; and of a series of Pi's
// question bridge (CC-246) as the bridge takes it (`fitsDirect`), by that question's own flags. A row's copy lacks them: there an option he
// presses is judged by the question's own options, and any other answer, which was given on the form's screen and judged there, stands, his
// answers being of these very questions (`formOf`); the write reads the item whole and judges every one again (`AnswerFlow.answerForm`).
function takes(item: Item, number: number, answer: FormAnswer): boolean {
  const question = wholeQuestions(item)?.[number - 1];
  if (question === undefined) return false;
  if (!isBridged(item) || "choice" in answer) return fits(question, answer);
  const alone = askedAlone(item, number);
  return alone === null || fitsDirect(alone, directForm(alone, [answer]).answers);
}

// What the form's screen says he answered `question` with, in its list of
// his answers (`AnsweredRow`): the option's label, its key where it has
// none; of several their labels, joined as an answer of several is said
// (item/several.ts), and his words or his note after them; his words as he
// typed them; and that he skipped it.
export function answerSaid(question: FormQuestion, answer: FormAnswer): string {
  const labelOf = (key: string): string => question.options.find((option) => option.key === key)?.label ?? key;
  if ("skip" in answer) return skippedAnswer;
  if ("choice" in answer) return labelOf(answer.choice);
  if (!("choices" in answer)) return answer.text;
  return [answer.choices.map(labelOf).join(", "), answer.text, answer.comment].filter((said) => said !== undefined).join(" \u00B7 ");
}

// The Reply of a question's item: enabled, as a typed answer's is (C8.19), where the question takes his words; else the
// item's own where that is disabled, with hera's reason, and a disabled one with none.
function replyOf(item: Item, question: FormQuestion): Escape {
  if (question.typed) return { enabled: true, via: "native-text", reason: null };
  const own = item.escapes.reply;
  return own !== null && !own.enabled ? own : { enabled: false, via: null, reason: null };
}

// The item of the question `number`, from 1, of the form `item`, as hera
// would serve the form at that question's step: the item with that
// question's words, context, options and `select`, its level of risk, its
// Reply where it takes his words, and the form at that step. The screen
// draws it with the code that draws a step (itemScreen.ts, answerBar.ts).
// Its `form` says no questions: it is one question, and is drawn as one. Of
// a series of Pi's question bridge (CC-246) its bridge's block is that one
// question's (`askedAlone`), so that what the question allows beside a tap is
// drawn and judged as a bridged question of one's is (item/bridgeAsks.ts),
// and its Reply is the item's own, disabled: his own words have their box.
//
// It is drawn and never answered: it keeps the id and the served digest of
// `item`, by which the screen knows it for that item, and no write is made
// on it. A write carries the version the screen showed of `item` itself
// (`ItemView.shown`), which the screen's copies alone make. Null where
// `item` is no such form or has no such question.
export function stepItem(item: Item, number: number): Item | null {
  const form = item.form, question = wholeQuestions(item)?.[number - 1], alone = askedAlone(item, number);
  if (form === null || question === undefined) return null;
  return {
    ...item, ...(alone === null ? {} : { direct: alone }), ask: question.ask,
    // The item's own format is its first question's, null where that one has no context; a question's context is Markdown (C8.30).
    context: question.context, context_format: question.context === null ? null : item.context_format ?? "markdown",
    options: question.options, select: question.select,
    // The rule and the context's word are the item's own, of the step it stands at; any other question says its level alone.
    risk: number === form.step ? { ...item.risk, level: question.risk } : { level: question.risk, rule: null, context_word: null },
    escapes: isBridged(item) ? item.escapes : { ...item.escapes, reply: replyOf(item, question) },
    form: { step: number, steps: form.steps, review: false, questions: null },
  };
}

// The levels of risk, from the least: a form's write is as risky as the riskiest question it answers (A4).
const LEVELS: readonly string[] = ["routine", "risky", "protected"];

// The level of risk of the one write that answers the questions of `item` from its step on: the highest of theirs.
export function riskOfAnswers(item: Item): string {
  const questions = wholeQuestions(item) ?? [], from = item.form?.step ?? 1;
  return questions.slice(from - 1).reduce((level, question) => (LEVELS.indexOf(question.risk) > LEVELS.indexOf(level) ? question.risk : level), "routine");
}

// The item of the question `number` of the form `item` where his answer to it sends the form (J255): the question's
// own (`stepItem`), at the level of risk of that write (`riskOfAnswers`), as the review's Submit was until J255, so
// that the press that sends a risky or protected form is drawn in the danger's outline, on the form's screen and on
// its row. Its rule and its context's word are the question's own. Null where `item` is no such form or has no such
// question.
export function sendingItem(item: Item, number: number): Item | null {
  const asked = stepItem(item, number);
  return asked === null ? null : { ...asked, risk: { ...asked.risk, level: riskOfAnswers(item) } };
}

// One line of the list of what the form holds answered, which its screen
// shows under each question (J255; until then its review's list): the
// question `number`, from 1, its words, and what was answered. `his` says
// that the answer is one he gave on this page, which a press on it goes back
// to; a question the dialog already held an answer for is said as hera kept
// it, `said` null where she kept none, one answered at the terminal unseen.
export interface AnsweredRow { number: number; ask: string; said: string | null; his: boolean }

// Where the screen of a form stands: the question it asks, from 1; and the
// answers he has given, by the question's number, those that still fit
// their questions.
export interface FormStand { question: number; answers: ReadonlyMap<number, FormAnswer> }

// What is kept of one form.
interface Kept {
  // What the answers are of: the form's digest document and its step, as one text.
  of: string;
  answers: Map<number, FormAnswer>;
  // The question he went back to from his list of answers, or that hera's refusal named; null where the form goes on by itself.
  at: number | null;
  // Whether `at` is the question that hera's refusal of the form's write named, his answer to which sends the form again (`completes`),
  // and which the form's row reads (`next`); false where he went back to it himself.
  refused: boolean;
  // Whether the form is a Positron item's, as the item last handed in said: its answers go at a purge of Positron text.
  positron: boolean;
}

// What is kept of a question of Pi's question bridge that he has not answered yet (`FormAnswers.entered`).
interface Entered {
  // What it was entered to: the question's opening, and the level of risk it had, as one text.
  of: string;
  // In the shape it is sent in, one for each question of the opening: as he typed it, his words untrimmed.
  answers: readonly DirectAnswer[];
  // Whether the item is Positron's, as the item last handed in said: it goes at a purge of Positron text.
  positron: boolean;
}

// What is entered to `item` is of: its opening, which is one asking of the question by Pi, at the level of risk it has, since a question whose
// risk hera raises under the same opening has his choice asked again. Null where the copy holds no question of the bridge, as a row's.
function openingOf(item: Item): string | null {
  return item.direct === undefined ? null : JSON.stringify([item.direct.opening, item.risk.level]);
}

// Whether `answer`, as he entered it, says nothing: no option, no skip, and no word in either field.
function saysNothing(answer: DirectAnswer): boolean {
  return Object.values(answer).every((given) => given === "");
}

// What `item`'s kept answers are of, null where it is no form answered whole.
function formOf(item: Item): string | null {
  const covered = formDigestDocument(item);
  return wholeQuestions(item) === null || covered === null || item.form === null ? null : JSON.stringify([item.form.step, covered]);
}

// Whether `a` and `b` are the same form answered whole: every question, its options and its step, whichever copy of the item each is.
export function sameForm(a: Item, b: Item): boolean {
  const of = formOf(a);
  return of !== null && of === formOf(b);
}

// His answers to the forms he has begun, by the item's id: the session's,
// for its life (above). And what he has entered of a question of Pi's
// question bridge and not sent (`entered`), which is kept beside them and
// goes as they do.
export class FormAnswers {
  // Counts the changes of a form's answers, and of the question its screen opens at, that no answer of his on its screen made, for a screen
  // that draws a form to draw again: hera's refusal of a form's write, his press on an answer in the list of his answers, and his press on
  // an option's button of the form's row in the list (`choose`).
  readonly changes = new Cell<number>(0);
  // Counts every change of what he has answered that an act of his or hera's word made: an answer kept, on the form's
  // screen or by a press on its row in the list (`answer`, `choose`), the question its screen opens at (`open`), and a
  // form's answers let go at hera's refusal (`forget`). The rows of the Inbox's list read his answers (J251; `next`),
  // and the stream's screen draws them again at each.
  readonly draft = new Cell<number>(0);
  // Counts the changes of what he has entered of a question of Pi's question bridge, for the one screen that draws it (`entered`): no row reads it.
  readonly entries = new Cell<number>(0);
  readonly #kept = new Map<string, Kept>();
  // What he has entered of the questions of Pi's question bridge, by the item's id.
  readonly #entered = new Map<string, Entered>();
  // The items whose answers were let go because hera serves another form under the id, each until its screen has said so (`changed`).
  readonly #changed = new Set<string>();

  // What is kept of `item` as it stands now: nothing where it is no form
  // answered whole, and where what was kept is of other questions or of
  // another step, which is then let go.
  #of(item: Item): Kept | null {
    const kept = this.#kept.get(item.id);
    if (kept === undefined) return null;
    if (item.positron) kept.positron = true;
    if (kept.of === formOf(item)) return kept;
    this.#kept.delete(item.id);
    if (kept.answers.size > 0) this.#changed.add(item.id);
    return null;
  }

  // Where the screen of the form `item` stands. The question shown is the
  // one he went back to or that a refusal named, while it is one the form
  // still asks; else the first, from the form's step on, that has no answer
  // of his that fits it; and the form's last question once each has one, as
  // after the Undo of its write: there is no review (J255), and his answer
  // there sends the form again. Null where `item` is no form answered whole.
  stand(item: Item): FormStand | null {
    const read = this.#read(item);
    return read === null ? null : { question: read.at ?? read.first ?? read.last, answers: read.answers };
  }

  // The question the row of `item` in the Inbox's list reads (J251; `rowStep`): the first, from the form's step on,
  // that has no answer of his that fits it, whatever question its screen shows; once each has one, the question that
  // hera's refusal of the form's write named, while the form stands at it, else the form's last question: in either,
  // the question whose answer sends the form again (`completes`; J255, J258). Null for an item that is no form
  // answered whole.
  next(item: Item): number | null {
    const read = this.#read(item);
    return read === null ? null : read.first ?? read.named ?? read.last;
  }

  // Whether his answer to the question `number` of `item` sends the form, on the form's screen or on its row in the
  // list: the form whole at once, the one write (`whole`). While a question from the form's step on has no answer of
  // his that fits it, where every other has one (J255). Once each has one, as after the Undo of the form's write, where
  // it is the form's last question (J258: an answer he changes before it only keeps), or the question that hera's
  // refusal of the write named, while the form stands at it: his answer there sends the form again at once. False
  // where `item` is no form answered whole or asks no such question.
  completes(item: Item, number: number): boolean {
    const read = this.#read(item), from = item.form?.step ?? 1;
    if (read === null || !Number.isInteger(number) || number < from || number > read.last) return false;
    if (read.first === null) return number === read.last || number === read.named;
    for (let other = from; other <= read.last; other += 1) if (other !== number && !read.answers.has(other)) return false;
    return true;
  }

  // His answers to the questions of `item` from its step on that still fit them, by the question's number; the first
  // of those questions that has none, null once each has one; the form's last question; the question he went back
  // to, or that a refusal named, while the form still asks it, else null; and that question where a refusal named it,
  // else null. Null where `item` is no form answered whole.
  #read(item: Item): { answers: Map<number, FormAnswer>; first: number | null; last: number; at: number | null; named: number | null } | null {
    const questions = wholeQuestions(item), form = item.form;
    if (questions === null || form === null) return null;
    const kept = this.#of(item);
    const answers = new Map<number, FormAnswer>();
    for (const [number, answer] of kept?.answers ?? []) {
      if (number >= form.step && takes(item, number, answer)) answers.set(number, answer);
    }
    let first: number | null = null;
    for (let number = form.step; number <= questions.length && first === null; number += 1) if (!answers.has(number)) first = number;
    const went = kept?.at ?? null, at = went !== null && went >= form.step && went <= questions.length ? went : null;
    return { answers, first, last: questions.length, at, named: kept?.refused === true ? at : null };
  }

  // He answered the question `number` of `item` with `answer`: it is kept,
  // in place of any he gave that question before, and the form goes on by
  // itself from here, to the first question without an answer, the form's
  // last once each has one. Where the answer was one that sends the form
  // (`completes`, asked before it is kept: J255, J258), his screen or his
  // row sends it. False, with nothing kept, where `item` has no such
  // question to answer or the answer does not fit it.
  answer(item: Item, number: number, answer: FormAnswer): boolean {
    const of = formOf(item);
    if (of === null || number < (item.form?.step ?? 1) || !takes(item, number, answer)) return false;
    const kept = this.#of(item) ?? { of, answers: new Map<number, FormAnswer>(), at: null, refused: false, positron: item.positron };
    kept.answers.set(number, "choices" in answer ? { ...answer, choices: [...answer.choices] } : answer);
    kept.at = null;
    kept.refused = false;
    this.#kept.set(item.id, kept);
    this.#changed.delete(item.id);
    this.draft.set(this.draft.get() + 1);
    return true;
  }

  // He chose the option `key` for the question `number` of `item` by a press on its row in the Inbox's list (J239,
  // J251; stream/rowActions.ts): it is kept as an answer given on the form's own screen is (`answer`), in memory alone,
  // a Positron form's with every other of its answers until a purge, and nothing is sent here; and the row reads the
  // next question he has not answered (`next`). Where it was the last without an answer, the row sends the form then
  // (J255; stream/rowWrites.ts, `send`). It is told (`changes`), since no screen of the form made it: one that stands
  // beside the list draws the form again, at the question that follows.
  // False, with nothing kept and nothing told, where `answer` keeps nothing.
  choose(item: Item, number: number, key: string): boolean {
    if (!this.answer(item, number, { choice: key })) return false;
    this.changes.set(this.changes.get() + 1);
    return true;
  }

  // The screen of `item` shows the question `number` next, whatever he has
  // answered: one whose answer he pressed in the list of his answers, or one
  // that hera's refusal of the whole write named (`refused`), his answer to
  // which sends the form again where each other question has one, and which
  // the form's row reads meanwhile (`completes`, `next`). Of a series of Pi's
  // question bridge (CC-246) the box of his words and the note's editor open
  // on that answer, where he has entered nothing else there since. False
  // where the form asks no such question.
  open(item: Item, number: number, refused = false): boolean {
    const questions = wholeQuestions(item), of = formOf(item);
    if (questions === null || of === null || !Number.isInteger(number) || number < (item.form?.step ?? 1) || number > questions.length) return false;
    const kept = this.#of(item) ?? { of, answers: new Map<number, FormAnswer>(), at: null, refused: false, positron: item.positron };
    kept.at = number;
    kept.refused = refused;
    this.#kept.set(item.id, kept);
    const given = kept.answers.get(number);
    if (item.direct !== undefined && given !== undefined && !("skip" in given) && this.entered(item, number) === null) this.enter(item, directForm(item.direct, [given]).answers, number);
    this.draft.set(this.draft.get() + 1);
    this.changes.set(this.changes.get() + 1);
    return true;
  }

  // The answers of `item` in the order of its questions, from the form's
  // step to the last, as the one write carries them; null while a question
  // among them has no answer that fits it.
  whole(item: Item): FormAnswer[] | null {
    const stand = this.stand(item), questions = wholeQuestions(item), form = item.form;
    if (stand === null || questions === null || form === null) return null;
    const answers: FormAnswer[] = [];
    for (let number = form.step; number <= questions.length; number += 1) {
      const answer = stand.answers.get(number);
      if (answer === undefined) return null;
      answers.push(answer);
    }
    return answers;
  }

  // What the form `item` holds answered of its questions other than `asked`, the one its screen asks, in order (J255;
  // until then the review's lines, of every question): one the dialog holds an answer for as hera kept it, and one he
  // answered on this page with his own answer. A question without an answer is left out. Empty where `item` is no
  // form answered whole.
  answered(item: Item, asked: number): AnsweredRow[] {
    const stand = this.stand(item), questions = wholeQuestions(item) ?? [], rows: AnsweredRow[] = [];
    questions.forEach((question, at) => {
      const number = at + 1, answer = stand?.answers.get(number);
      if (number === asked) return;
      if (question.done) rows.push({ number, ask: question.ask, said: question.answered, his: false });
      else if (answer !== undefined) rows.push({ number, ask: question.ask, said: answerSaid(question, answer), his: true });
    });
    return rows;
  }

  // Whether the answers he had given `item` were let go because hera serves
  // another form under its id, and the screen has not yet said so: asked
  // once, by the screen that then says it.
  changed(item: Item): boolean {
    this.#of(item);
    return this.#changed.delete(item.id);
  }

  // The answers of the item `id` are let go: hera said that the item
  // changed, is gone, is answered already or takes no such answer (A4).
  forget(id: string): void {
    this.#changed.delete(id);
    if (!this.#kept.delete(id)) return;
    this.draft.set(this.draft.get() + 1);
    this.changes.set(this.changes.get() + 1);
  }

  // What he has entered of the question of Pi's question bridge that `item` holds, and not sent (CC-236): in the box of his own words
  // (`[{ text }]`), or in the bridge's editor, both of which draw it from here. So it stands through a step to another item, a host that hera
  // loses for a moment, and the hold of the answer it was sent as, whose Undo gives the question back with it. Null for nothing entered; what
  // was entered to another opening, or at another level of risk (`openingOf`), is let go. Of a series, which the screen asks a question at a
  // time (CC-246), what he entered of the question `number` alone, from 1, as a bridged question of one's.
  entered(item: Item, number?: number): readonly DirectAnswer[] | null {
    const kept = this.#entered.get(item.id), of = openingOf(item);
    if (kept === undefined || of === null) return null;
    if (item.positron) kept.positron = true;
    if (kept.of !== of) {
      this.#entered.delete(item.id);
      return null;
    }
    if (number === undefined) return kept.answers;
    const given = kept.answers[number - 1];
    return given === undefined || saysNothing(given) ? null : [given];
  }

  // He entered `answers` there, each change of his: they are kept in place of what was. With null, his Clear or his Cancel, and with answers that
  // say nothing, nothing is kept of the question any more. Of a series, `answers` is what he entered of its question `number` alone, and what he
  // entered of its others stands.
  enter(item: Item, answers: readonly DirectAnswer[] | null, number?: number): void {
    const of = openingOf(item);
    if (of === null) return;
    const before = this.entered(item);
    const all = number === undefined ? answers ?? [] : item.direct?.spec.questions.map((_, at) => (at === number - 1 ? answers?.[0] : before?.[at]) ?? {}) ?? [];
    if (all.every(saysNothing)) this.#entered.delete(item.id);
    else this.#entered.set(item.id, { of, answers: all, positron: item.positron });
    this.entries.set(this.entries.get() + 1);
  }

  // Whether an answer of his to any form is kept, or anything he entered of a question of the bridge: what a page loaded anew would lose, which no
  // store holds.
  any(): boolean {
    return this.#entered.size > 0 || [...this.#kept.values()].some((kept) => kept.answers.size > 0);
  }

  // A purge of Positron text (C1.6): the answers of every Positron form are let go, his typed words among them, a form kept as a Positron
  // item's and one whose item the session holds as one now (`positronNow`, by the item's id); and so is what he entered of a question of the
  // bridge. A personal item's stand. Nothing is told here: the purge's own count draws every screen again once it is whole (the session's
  // `purges`).
  forgetPositron(positronNow: (id: string) => boolean): void {
    for (const [id, kept] of [...this.#kept]) {
      if (!kept.positron && !positronNow(id)) continue;
      this.#kept.delete(id);
      this.#changed.delete(id);
    }
    for (const [id, kept] of [...this.#entered]) if (kept.positron || positronNow(id)) this.#entered.delete(id);
  }

  // The item `id` has left the stream for good, answered or gone: what he had answered of its form, or entered of its question, is of nothing
  // he can submit, and is let go, with nothing told: its screen draws no form of it.
  left(id: string): void {
    this.#kept.delete(id);
    this.#changed.delete(id);
    this.#entered.delete(id);
  }

  // Every form's answers are let go, and all he entered: the pairing's end.
  forgetAll(): void {
    this.#changed.clear();
    this.#kept.clear();
    this.#entered.clear();
  }
}
