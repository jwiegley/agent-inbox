// A question of Pi's question bridge (`direct`) as hera serves its item, for the cases of one tap (CC-222; John's
// J245 of 2026-12-20): the sample poll made a bridge question's item, its specification the owner's, and its options
// hera's own where one tap answers it, by her rule (the gateway's questionbridge.one_tap) as it is written out here,
// apart from the page's own reading of it. Every word is made up.
import type { Direct, DirectQuestion } from "../../src/core/wire/direct";
import type { Item, ItemOption } from "../../src/core/wire/item";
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

// The item of `of` at the level `level`: its ask the heading or the first question's words, its context that
// question's, and its options keyed from 1 in order, each labelled by its title, all enabled, where the
// specification asks one question of one choice, with at least one option and nothing else taken; none for any other.
export function bridgeItem(of: Direct, level = "routine", over: Partial<Item> = {}): Item {
  const base = item("c17-poll"), first = of.spec.questions[0]!;
  const one = of.spec.questions.length === 1 && first.options.length > 0 && !first.allowMultiple && !first.allowFreeform && !first.allowComment
    && !first.allowSkip;
  const options: ItemOption[] = one ? first.options.map((option, n) => ({ key: String(n + 1), label: option.title, description: option.description ?? null,
    recommended: false, enabled: true, disabled_reason: null })) : [];
  return { ...base, id: BRIDGE_ID, ask: of.spec.heading ?? first.question, context: first.context ?? null, options, direct: of,
    native: { ...base.native, router_id: null, question_index: null, tool_use_id: "broker:" + "b".repeat(64) },
    risk: { level, rule: level === "protected" ? "warden-confirm" : null, context_word: null }, ...over };
}
