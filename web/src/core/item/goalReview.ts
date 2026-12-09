// A task list's whole review (CC-176; John's choice of 2026-12-08, "One
// Confirm"). pi-goal-x shows a proposed task list in its terminal a page at
// a time, and until now each page was an item of its own. Where hera can
// tell the review beforehand she makes one item of all of it (the
// gateway's `shape.goalask`): its context holds the whole review in one
// fenced block, and its Confirm has her turn every page at the terminal,
// each checked against what the item showed before its key.
//
// Two things of it are the page's to know:
//
// - Which item it is, for the one thing the screen draws otherwise for it:
//   the review's block wraps inside its box, each line under its own indent
//   (ui/item/Context.tsx). It stands on the rule `goal-task-list`, and so
//   does a page's own item, which she still makes of a review she cannot
//   tell beforehand and of each page after a walk that stopped; the id of
//   the call says which of the two an item is.
// - Where her walk stopped. The answer's receipt is then `refused` under
//   one of two codes, with her line of the page she stopped at and of what
//   became of the review, and she closes the item in the same step: under
//   the reason of an item that another took the place of where a page was
//   not as the item showed it (`review_stopped`; that page's own item
//   follows), and of one answered at its terminal where the review ended
//   there under her (`review_finished`). The reason says nothing of his
//   Confirm; the receipt's line does, and it is what the strip, the item's
//   own screen and its row of Read say (item/answerFlow.ts, item/answerBar.ts,
//   history/screen.ts).
import type { Item, Receipt } from "../wire/item";

// The rule that the risk of a task list's confirmation stands on (C1.2's `risk.rule`; the gateway's `shape.goalask`), a whole review's and a page's alike.
export const GOAL_TASK_LIST = "goal-task-list";

// What the id of the call begins with on the item of a whole review (`native.tool_use_id`); a page's own begins `pi-goal-tasks-page:`.
const WHOLE_REVIEW = "pi-goal-tasks:";

// Whether `item` is a task list's whole review: by its rule and its call's id. False for a page's own item, and for one whose rule is withheld.
export function isWholeReview(item: Item): boolean {
  return item.risk.rule === GOAL_TASK_LIST && (item.native.tool_use_id ?? "").startsWith(WHOLE_REVIEW);
}

// The codes of a receipt that says hera's walk of a review stopped with nothing confirmed by it (the gateway's vocab.py).
const WALK_ENDED: readonly string[] = ["review_stopped", "review_finished"];

// hera's line of a walk that stopped, where `receipt` is one: `refused`, under one of the two codes, with words. Null for any other receipt.
export function walkEnded(receipt: Receipt): string | null {
  if (receipt.state !== "refused" || receipt.code === null || !WALK_ENDED.includes(receipt.code)) return null;
  return receipt.text === null || receipt.text === "" ? null : receipt.text;
}

// That line for `item`, where it is an item that hera closed as her walk stopped: out of the stream, its answer's receipt such a one. Null for any other item.
export function walkEndedOf(item: Item): string | null {
  return item.stream === null && item.answer !== null ? walkEnded(item.answer.receipt) : null;
}
