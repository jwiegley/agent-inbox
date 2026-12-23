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
import { answerKey, answerLabel } from "./several";
import { notDeliveredLine, yourAnswer, yourAnswers } from "../lines";
import type { Answer, Item } from "../wire/item";

// The key hera gives a typed answer where an answer is named by its key (the gateway's `vocab.TEXT_KEY`).
export const TEXT_KEY = "(text)";

// What a question that came back says of the answer that was not delivered.
// - line: hera's line for the receipt, as it stands.
// - yours: what he had answered, `Your answer: 1 \u00B7 File (2) only` or `Your answer: (text)`; of a form answered whole, `Your answers`.
// - said: the two as the row's one line and the head's.
// - answerId: the answer's id, by which a screen tells this answer from a later one; null for one that names none.
export interface NotDelivered { line: string; yours: string; said: string; answerId: string | null }

// Whether `item` is a question that came back whose answer was words of his own of which hera serves none: a
// Positron item's answer carries no text (C1.6), so the flow has nothing to put back into the question's field
// (answerFlow's `#undelivered`), and the field says that the reply is to be typed again (`typedAgain` of lines.ts).
export function wordsLost(item: Item): boolean {
  return notDelivered(item) !== null && item.answer !== null && wereWords(item.answer) && item.answer.text === null;
}

// Whether `answer` was words of his own: one made by the Reply's path, `text`, or that carries a text. hera gives
// such an answer a choice too, the number of the row that the words were typed into, which is no option's key.
function wereWords(answer: Answer): boolean {
  return answer.path === "text" || answer.text !== null;
}

// The reasons an item closes for (C1.5) under which an answer of his that hera dropped from its hold is one that did not go: its question is gone,
// was superseded, or its session ended (the gateway's notify/policy.py, DROPPED_WITH; CC-237). Where he answered the question at the terminal, or
// another answer settled it, nothing of his is lost with the dropped one (J261). The strip says such an answer (answerFlow.ts), and a notification
// that the page raised of its item stays (notifyHere.ts).
export const DROPPED_WITH: ReadonlySet<string> = new Set(["question_gone", "superseded", "session_ended"]);

// What `item` says of an answer of his that was not delivered, where it is a question that came back: a poll or
// a yes/no that is open and in the stream, whose answer's receipt is `undelivered` with a line. Null for every
// other item: one whose answer is still tried or was delivered, one that has left the stream, and a notice.
export function notDelivered(item: Item): NotDelivered | null {
  const answer = item.answer;
  if ((item.kind !== "poll" && item.kind !== "yesno") || item.stream === null || item.state !== "open" || answer === null) return null;
  const line = answer.receipt.text;
  if (answer.receipt.state !== "undelivered" || line === null || line === "") return null;
  // An answer of several options is said by their keys and their labels, joined (item/several.ts).
  const key = wereWords(answer) ? null : answerKey(answer);
  const label = key === null ? null : answerLabel(item, answer);
  // The one write of a form's answers names no option and carries no text (C8.30; the forms' design, A5): it is said as his answers, and by no key.
  const whole = key === null && !wereWords(answer) && item.form !== null;
  const yours = whole ? yourAnswers : yourAnswer(key ?? TEXT_KEY, label);
  return { line, yours, said: notDeliveredLine(line, yours), answerId: answer.answer_id };
}
