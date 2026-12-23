// A question of Pi's question bridge (`direct`) as hera serves its item, for the cases of one tap (CC-222; John's
// J245 of 2026-12-20): the sample poll made a bridge question's item, its specification the owner's, and its options
// hera's own where one tap answers it, by her rule (the gateway's questionbridge.one_tap) as it is written out here,
// apart from the page's own reading of it. Every word is made up.
import type { Direct, DirectQuestion } from "../../src/core/wire/direct";
import type { FormQuestion, Item, ItemOption } from "../../src/core/wire/item";
import { item } from "./pages";

export const BRIDGE_ID = "page:0f1e2d3c4b5a69788796a5b4c3d2e1f0";
export const WARDEN_ASK = "warden: allow this bash call?";
export const WARDEN_REVIEW = JSON.stringify({ tool: "bash", arguments: { command: "printf x >> question_fixture" },
  policy: { level: "confirm", mode: "confirm", dialogRule: true } }, null, 2);

// A question of the specification: its words, its options by their titles, and what it takes beyond one choice.
export function bridgeQuestion(words: string, titles: readonly string[], over: Partial<DirectQuestion> = {}): DirectQuestion {
  return { question: words, options: titles.map((title) => ({ title })), allowMultiple: false, allowFreeform: false, allowComment: false,
    allowSkip: false, ...over };
}

// The bridge's own block of the item: the opening and the owner's specification.
export function direct(owner: string, questions: DirectQuestion[], more: { review?: string; heading?: string } = {}): Direct {
  return { v: 1, opening: "a".repeat(64), textLimit: 4000, commentLimit: 500, spec: { owner, questions, ...more } };
}

// pi-warden's question of a bash call: Allow once and Deny, with its notice as the question's context and the call as its review.
export const WARDEN = direct("warden", [{ ...bridgeQuestion(WARDEN_ASK, ["Allow once", "Deny"]), context: "Why: fixture rule" }],
  { review: WARDEN_REVIEW });

// pi-goal-x's goal-draft confirmation in its live shape (CC-226; John's J254): Review goal draft, of Confirm, Continue chatting
// and Discard draft; and Completion auditor, of Enabled and Disabled, which hera answers Enabled herself and never shows.
export const GOAL_DRAFT = direct("propose_goal_draft", [bridgeQuestion("Review goal draft", ["Confirm", "Continue chatting", "Discard draft"]),
  bridgeQuestion("Completion auditor", ["Enabled", "Disabled"])], { review: JSON.stringify({ mode: "new", previous: null }) });

// The item of `of` at the level `level`: its ask the heading or the first question's words, its context that
// question's, and its options keyed from 1 in order, each labelled by its title, all enabled, where the
// specification asks one question of one choice, with at least one option, whatever else it allows (CC-226, John's
// J252; until then nothing else taken), or is a goal draft whose Completion auditor, its second question, hera
// answers Enabled herself by those exact titles (J254); none for any other.
export function bridgeItem(of: Direct, level = "routine", over: Partial<Item> = {}): Item {
  const base = item("c17-poll"), first = of.spec.questions[0]!, auditor = of.spec.questions[1];
  const heras = of.spec.owner === "propose_goal_draft" && of.spec.questions.length === 2 && auditor?.question === "Completion auditor"
    && auditor.options.filter((option) => option.title === "Enabled").length === 1 && !auditor.allowMultiple && !auditor.allowFreeform
    && !auditor.allowComment && !auditor.allowSkip;
  const one = (of.spec.questions.length === 1 || heras) && first.options.length > 0 && !first.allowMultiple;
  const options: ItemOption[] = one ? first.options.map((option, n) => ({ key: String(n + 1), label: option.title, description: option.description ?? null,
    recommended: false, enabled: true, disabled_reason: null })) : [];
  return { ...base, id: BRIDGE_ID, ask: of.spec.heading ?? first.question, context: first.context ?? null, options, direct: of,
    native: { ...base.native, router_id: null, question_index: null, tool_use_id: "broker:" + "b".repeat(64) },
    risk: { level, rule: level === "protected" ? "warden-confirm" : null, context_word: null }, ...over };
}

// A call of `of` that one tap does not answer, as hera serves it since CC-245 (John's J270 of 2026-12-23: "Each question
// should be its own card, and if that question is a poll-type question, then the buttons for that card should also appear
// in the inbox pane. [...] There should only be one approach here."; the gateway's shape.piask, `_shape_direct`): a form at
// its first question that says every question of the specification, each with its options keyed from 1, `many` where it
// takes several, `typed` where it takes his words, its context under the call's heading, and its own level of risk, all
// `risk` unless `levels` says one for each; and the item's own fields its first question's.
export function seriesItem(of: Direct, risk = "routine", over: Partial<Item> = {}, levels: readonly string[] = []): Item {
  const questions = of.spec.questions.map((one, at): FormQuestion => ({
    ask: one.question, context: [of.spec.heading, one.context].filter((text) => text !== undefined).join("\n\n") || null,
    options: one.options.map((option, n) => ({ key: String(n + 1), label: option.title, description: option.description ?? null, recommended: false, enabled: true, disabled_reason: null })),
    select: one.allowMultiple ? "many" : null, typed: one.allowFreeform, risk: levels[at] ?? risk, done: false, answered: null }));
  const first = questions[0]!, base = bridgeItem(of, first.risk);
  return { ...base, ask: first.ask, context: first.context, context_format: first.context === null ? null : "markdown", options: first.options, select: first.select,
    form: { step: 1, steps: questions.length + 1, review: false, questions }, native: { ...base.native, question_index: 0 },
    escapes: { ...base.escapes, reply: { enabled: false, via: null, reason: "A typed answer: answer at the terminal" } }, ...over };
}

// `of` as a list and an event serve it: without the bridge's block, and without the context of any question.
export function listed(of: Item): Item {
  const { direct: _direct, ...row } = of;
  return { ...row, context: null, context_format: null,
    form: of.form === null ? null : { ...of.form, questions: of.form.questions?.map((question) => ({ ...question, context: null })) ?? null } };
}

// pi-ask-user's series as John's are (28 of them by 2026-12-23): three questions of one choice, each taking his own words and a skip.
export const SERIES = direct("ask_user", [
  bridgeQuestion("Which colour?", ["Red", "Blue"], { allowFreeform: true, allowSkip: true }),
  { ...bridgeQuestion("Which size?", ["Small", "Large", "Any"], { allowFreeform: true, allowSkip: true }), context: "The sizes are in stock." },
  bridgeQuestion("Which day?", ["Monday", "Friday"], { allowFreeform: true, allowSkip: true })], { heading: "Three things to settle" });
