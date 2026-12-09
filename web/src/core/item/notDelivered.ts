// A session's own question whose answer was not delivered comes back
// (CC-167; the gateway's redelivery.py). Once hera's tries of an answer have
// ended, and the session still stands in its call, she serves the question
// again: open, in the stream, its options and escapes as the call shapes
// them now, and `answer` still the earlier one, its receipt `undelivered`
// with her line, `Not delivered: <reason>`. Before that she left a notice
// of the answer in the list (C8.21; J90), which a router's card, a
// steward's and a declared question still get.
//
// The page lets such a question back into the list as an arrival, at its
// end (stream/stable.ts), and says why it is back on its row and at its
// screen's head: hera's line as it stands, and what he had answered, the
// option's key with its label or, for words of his own, the key hera gives
// a typed answer, `(text)`, as the notice of an undelivered answer names
// it. An answer made again is an ordinary answer, and replaces the receipt.
import { notDeliveredLine, yourAnswer } from "../lines";
import type { Item } from "../wire/item";

// The key hera gives a typed answer where an answer is named by its key (the gateway's `vocab.TEXT_KEY`).
export const TEXT_KEY = "(text)";

// What a question that came back says of the answer that was not delivered.
// - line: hera's line for the receipt, as it stands.
// - yours: what he had answered, `Your answer: 1 \u00B7 File (2) only` or `Your answer: (text)`.
// - said: the two as the row's one line and the head's.
// - answerId: the answer's id, by which a screen tells this answer from a later one; null for one that names none.
export interface NotDelivered { line: string; yours: string; said: string; answerId: string | null }

// What `item` says of an answer of his that was not delivered, where it is a question that came back: a poll or
// a yes/no that is open and in the stream, whose answer's receipt is `undelivered` with a line. Null for every
// other item: one whose answer is still tried or was delivered, one that has left the stream, and a notice.
export function notDelivered(item: Item): NotDelivered | null {
  const answer = item.answer;
  if ((item.kind !== "poll" && item.kind !== "yesno") || item.stream === null || item.state !== "open" || answer === null) return null;
  const line = answer.receipt.text;
  if (answer.receipt.state !== "undelivered" || line === null || line === "") return null;
  const key = answer.choice;
  const label = key === null ? null : item.options?.find((option) => option.key === key)?.label ?? null;
  const yours = yourAnswer(key ?? TEXT_KEY, label);
  return { line, yours, said: notDeliveredLine(line, yours), answerId: answer.answer_id };
}
