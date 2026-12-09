// A task list's whole review on the page (CC-176; John's choice of 2026-12-08, "One Confirm"): the item that hera makes of pi-goal-x's paged review where
// she can tell the review beforehand, one item for all its pages, whose Confirm has her turn every page at the terminal. The item is shaped by the
// gateway's shape/goalask.py; the cases build it from the sample `c17-poll`, since no fixture of the gateway's own bytes holds one, and each state of it
// is as `GET /v1/items/{id}` served it to a paired page (the gateway builder's samples of 2026-12-08).
//
// What they hold: which item is a whole review, by the rule its risk stands on and its call's id, and that a page's own item is none; that it is a
// risky poll the page may answer; what its own screen and its row of Read say while hera turns its pages and once she closed it, in her words, a walk
// that stopped among them, whose line is its receipt's and not the reason she closed it under. The strip's part is the answer flow's
// (test/core/item/answerFlow.test.ts, "an answer that hera delivers a step at a time").
//
// Every character outside ASCII is written as its escape: the middle dot is "\u00B7".
import { describe, expect, it } from "vitest";
import { historyRow } from "../../../src/core/history/screen";
import { deviceCanAct } from "../../../src/core/item/canAct";
import { isWholeReview, walkEnded, walkEndedOf } from "../../../src/core/item/goalReview";
import { itemScreen } from "../../../src/core/item/itemScreen";
import { NO_MARKS } from "../../../src/core/stream/local";
import { decodeItem, hasUnknownValues } from "../../../src/core/wire/item";
import type { Answer, Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

const LA = "America/Los_Angeles";
const AT = "2026-11-07T22:20:10.000Z";
// hera's line of a typed answer, which the review's dialog has no row for.
const TYPED = "A typed answer: answer at the terminal";
// The review as hera writes it: the call's summary, the whole review in a fence, and her sentence of what Confirm does.
const REVIEW = ["Current completion gate: enabled", "- \"t1\": \"Write the index page\" [complete] evidence: \"written\"", "- \"t2\": \"Run the fixture's checks\" [pending]",
  "  - \"t2a\": \"Check the links\" [pending]", "", "Proposed completion gate: enabled", "- \"t1\": \"Made-up step 1 of the fixture's plan\""].join("\n");
const SENTENCE = "This review has 18 pages at the terminal. Confirm turns each page that is left there, checked against what is shown here before its key, and confirms the last.";
const CONTEXT = "A long plan\n\n```text\n" + REVIEW + "\n```\n\n" + SENTENCE;
// Her lines of a walk: a page turned, and the two ends that confirm nothing by this answer.
const TURNING = "Confirming: page 4 of 18";
const STOPPED = "Stopped at page 3 of 18: nothing was confirmed. Go on a page at a time, or finish at the terminal";
const FINISHED = "Stopped at page 3 of 18: the review was kept at the terminal";

// The whole review's item, open, with the keys of `over` in place of its own.
function review(over: Partial<Item> = {}): Item {
  const base = decodeItem(parseJson(fixture("c17-poll")));
  const option = (key: string, label: string, description: string) => ({ ...base.options![0]!, key, label, description, recommended: false, enabled: true, disabled_reason: null });
  return { ...base, id: "page:7d7b9dc14eebd584e30f99f3b7ef0537", kind: "poll", source: "menu", shape: "derived", ask: "Task list confirmation", context: CONTEXT,
    context_format: "markdown", options: [option("1", "Confirm task list", "Replace the current task list with this structure."),
      option("2", "Keep current tasks", "Leave the existing task list unchanged.")],
    risk: { level: "risky", rule: "goal-task-list", context_word: null }, command: null, default: null, deadline: null, form: null,
    escapes: { reply: { enabled: false, via: null, reason: TYPED }, chat: { enabled: false, via: null, reason: TYPED }, more: null, drop: null },
    blocking: { value: true, how: "modal", blocks: null }, native: { ...base.native, tool_use_id: "pi-goal-tasks:s1" }, ...over };
}

// One page's own item, as hera makes it of a review she cannot tell beforehand, or once a walk stopped: the same rule of risk, and its call's id says the page.
function page(over: Partial<Item> = {}): Item {
  const whole = review();
  return review({ id: "page:f2439852924b032fe230459b196504f1", context: "A long plan\n\nPage 3 of 18:\n\n```text\n- \"t3\": \"Made-up step 3\"\n```",
    options: [{ ...whole.options![0]!, label: "Next page", description: "Continue reviewing the task changes." }, whole.options![1]!],
    native: { ...whole.native, tool_use_id: "pi-goal-tasks-page:3#s1" }, ...over });
}

// His Confirm from the app, with the receipt hera gives it.
function confirmed(state: string, code: string | null, text: string): Answer {
  return { answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", by: "app", device_id: "7c1e2b9a40d3", via: null, path: "screen", choice: "1", choices: null, condition: null, text: null,
    given_at: AT, hold_id: null, due_at: null, receipt: { state, code, text, at: AT }, decision: null };
}

const screenOf = (item: Item) => itemScreen({ item, shownVersion: null, nowMs: T0, timeZone: LA, size: "standard", local: NO_MARKS });

describe("a task list's whole review (CC-176), as the page stands", () => {
  it("isToldByItsRuleAndItsCallsIdAndAPagesOwnItemIsNone", () => {
    expect(isWholeReview(review())).toBe(true);
    // A page's item stands on the same rule: its call's id says that it is one page.
    expect(isWholeReview(page())).toBe(false);
    // The id alone, under another rule or one that is withheld, is no review; nor is the rule with no id.
    expect(isWholeReview(review({ risk: { level: "risky", rule: "goal-draft", context_word: null } }))).toBe(false);
    expect(isWholeReview(review({ risk: { level: "risky", rule: null, context_word: null } }))).toBe(false);
    expect(isWholeReview(review({ native: { ...review().native, tool_use_id: null } }))).toBe(false);
    expect(isWholeReview(review({ native: { ...review().native, tool_use_id: "call_goal_draft_1" } }))).toBe(false);
  });

  it("isARiskyPollThisBuildKnowsWholeAndMayAnswerWithItsTwoArmedAnswers", () => {
    expect([hasUnknownValues(review()), deviceCanAct(review())]).toEqual([false, true]);
    const screen = screenOf(review());
    expect([screen.question, screen.contextFormat, screen.contextIsCapture, screen.context]).toEqual(["Task list confirmation", "markdown", false, CONTEXT]);
    const bar = screen.bar;
    if (bar.type !== "options") throw new Error("the bar of a whole review is " + bar.type);
    expect([bar.armed, bar.style, bar.moreSheet, bar.buttons.map((button) => [button.key, button.label, button.enabled])])
      .toEqual([true, "sideBySide", null, [["1", "Confirm task list", true], ["2", "Keep current tasks", true]]]);
  });

  // While hera turns the pages the item is out of the stream, `sending`, and its receipt says how far she has come, anew at each page. Its own screen,
  // on a device whose flow has no write to it, another device and this one after a load, reads her line as it stands, and offers no answer; so does
  // a value of the receipt's code that this build has never met.
  it("readsHerWordOfThePageSheIsAtWhileSheTurnsThem", () => {
    const walking = review({ state: "sending", stream: null, answer: confirmed("sending", "turning", TURNING) });
    expect([hasUnknownValues(walking), screenOf(walking).bar]).toEqual([false, { type: "resolved", line: TURNING }]);
    const later = review({ state: "sending", stream: null, answer: confirmed("sending", "a_later_code", "Confirming: the last page") });
    expect(screenOf(later).bar).toEqual({ type: "resolved", line: "Confirming: the last page" });
  });

  // A walk that stopped closes the item in that step, under the reason of an item another took the place of, or of one answered at its terminal; what
  // happened is in the receipt of his answer. The item's own screen and its row of Read say that line, hera's, and not the reason, which says
  // nothing of his Confirm: `Superseded` under a Confirm that confirmed nothing read as if it had been taken.
  it("readsHerLineOfAWalkThatStoppedOnItsOwnScreenAndInReadAndNotTheReasonSheClosedItUnder", () => {
    const stopped = review({ state: "resolved_elsewhere", stream: null, reason: { code: "superseded", text: "Superseded", at: AT },
      answer: confirmed("refused", "review_stopped", STOPPED), escapes: { reply: null, chat: { enabled: true, via: "conductor", reason: null }, more: null, drop: null } });
    const finished = review({ state: "resolved_elsewhere", stream: null, reason: { code: "answered_in_pane", text: "Answered at the terminal", at: AT },
      answer: confirmed("refused", "review_finished", FINISHED) });
    for (const [closed, line] of [[stopped, STOPPED], [finished, FINISHED]] as const) {
      expect(hasUnknownValues(closed), line).toBe(false);
      expect([walkEndedOf(closed), screenOf(closed).bar, historyRow(closed, T0, LA).reason], line).toEqual([line, { type: "resolved", line }, line]);
    }
    // The rule is of the two codes alone, on a refused receipt that has words: any other receipt of a closed item leaves the reason to say it.
    expect([walkEnded({ state: "refused", code: "review_stopped", text: STOPPED, at: AT }), walkEnded({ state: "refused", code: "review_finished", text: FINISHED, at: AT })])
      .toEqual([STOPPED, FINISHED]);
    for (const receipt of [{ state: "refused", code: "not_done", text: STOPPED, at: AT }, { state: "refused", code: null, text: STOPPED, at: AT },
      { state: "recorded", code: "review_stopped", text: STOPPED, at: AT }, { state: "refused", code: "review_stopped", text: null, at: AT },
      { state: "refused", code: "review_stopped", text: "", at: AT }])
      expect(walkEnded(receipt), JSON.stringify(receipt)).toBeNull();
    const other = review({ state: "resolved_elsewhere", stream: null, reason: { code: "superseded", text: "Superseded", at: AT }, answer: confirmed("refused", "later_code", "Refused otherwise") });
    expect([walkEndedOf(other), screenOf(other).bar, historyRow(other, T0, LA).reason]).toEqual([null, { type: "resolved", line: "Superseded" }, "Superseded"]);
    // An item still in the stream is none that a walk closed, whatever its receipt: its bar is its answers'.
    expect([walkEndedOf(review({ answer: confirmed("refused", "review_stopped", STOPPED) })), walkEndedOf(review())]).toEqual([null, null]);
  });

  // A review that he confirmed, and a page's item that he took on, close as any answered item does and read as before.
  it("readsAsAnyAnsweredItemOnceTheReviewIsConfirmedAndSoDoesAPagesItem", () => {
    const done = review({ state: "answered", stream: null, reason: { code: "answered", text: "Answered 1 \u00B7 22 s", at: AT }, answer: confirmed("recorded", null, "\u2713 Recorded") });
    expect([screenOf(done).bar, historyRow(done, T0, LA).reason]).toEqual([{ type: "resolved", line: "Answered: Confirm task list \u00B7 22 s" }, "Answered: Confirm task list \u00B7 22 s"]);
    const turned = page({ state: "answered", stream: null, reason: { code: "answered", text: "Answered 1 \u00B7 4 s", at: AT }, answer: confirmed("recorded", null, "\u2713 Recorded") });
    expect([screenOf(turned).bar, historyRow(turned, T0, LA).reason]).toEqual([{ type: "resolved", line: "Answered: Next page \u00B7 4 s" }, "Answered: Next page \u00B7 4 s"]);
  });
});
