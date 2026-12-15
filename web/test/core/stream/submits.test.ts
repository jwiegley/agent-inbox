// A form's review that the session submits by itself (stream/submits.ts;
// John's word of 2026-12-03, J135): which item it is, by one predicate, and
// what the stream's model makes of an item that just misses it. The
// predicate takes of an item's words what the gateway's own takes
// (`submit_only` of gateway/agent_inbox/executors/ownsubmit.py): a review
// with any other one option, and one that is not routine, is an ordinary
// row with its button. And an open review whose answer came to nothing is a
// row too (`cameBack`), on every page.
//
// Every item is the wire sample c17-poll, a routine poll, made a review.
import { describe, expect, it } from "vitest";
import { NO_MARKS } from "../../../src/core/stream/local";
import { StreamModel } from "../../../src/core/stream/model";
import { cameBack, submitOnly } from "../../../src/core/stream/submits";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";

const SUBMIT: ItemOption = { key: "1", label: "Submit answers", description: null, recommended: false, enabled: true, disabled_reason: null };
const CANCEL: ItemOption = { key: "2", label: "Cancel", description: null, recommended: false, enabled: true, disabled_reason: null };
const REVIEW = { step: 3, steps: 3, review: true, questions: null };

// The review the session submits, with the keys of `over` in place of its own.
function review(over: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture("c17-poll"))), ask: "Submit these answers?", form: REVIEW, options: [SUBMIT], ...over };
}

// `of` with the risk level `level`.
const atRisk = (of: Item, level: string): Item => ({ ...of, risk: { ...of.risk, level } });

// An answer of the app's on an item, its receipt in `state`.
function answered(state: string): Item["answer"] {
  return { answer_id: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e", by: "app", device_id: "0f0e0d0c0b0a", via: null, path: "screen", choice: "1", choices: null, condition: null, text: null,
    given_at: "2026-11-07T22:20:05.000Z", hold_id: null, due_at: null, receipt: { state, code: null, text: null, at: "2026-11-07T22:20:08.000Z" }, decision: null };
}

// What the stream's model makes of `item` alone: whether it is a row, and whether it is the session's to submit.
function arranged(item: Item): { row: boolean; submit: boolean } {
  const model = new StreamModel(() => T0);
  model.update([item], null, null, NO_MARKS);
  return { row: model.orderedIds.includes(item.id), submit: model.submits.some((one) => one.id === item.id) };
}

describe("the review the session submits by itself", () => {
  it("isAnOpenRoutineReviewWhoseOneOptionIsKeyedOneAndLabelledSubmitAnswers", () => {
    expect(review().risk.level).toBe("routine");
    expect([submitOnly(review()), submitOnly(review({ kind: "yesno" })), arranged(review())]).toEqual(["1", "1", { row: false, submit: true }]);
  });

  // Each near miss is an ordinary question: a row of the Inbox with its button, which nothing answers for him.
  it("isNoOtherItemAndEachNearMissIsARowWithItsButton", () => {
    const misses: [string, Item][] = [
      ["another label, a Pi review's", review({ options: [{ ...SUBMIT, label: "Submit these answers" }] })],
      ["the label in another case", review({ options: [{ ...SUBMIT, label: "Submit Answers" }] })],
      ["the label with a space after it", review({ options: [{ ...SUBMIT, label: "Submit answers " }] })],
      ["no label", review({ options: [{ ...SUBMIT, label: null }] })],
      ["another key", review({ options: [{ ...SUBMIT, key: "2" }] })],
      ["a letter for its key", review({ options: [{ ...SUBMIT, key: "A" }] })],
      ["a risky review", atRisk(review(), "risky")],
      ["a protected review", atRisk(review(), "protected")],
      ["a risk level this build does not know", atRisk(review(), "severe")],
      ["Submit answers disabled", review({ options: [{ ...SUBMIT, enabled: false, disabled_reason: "Needs the pane for now" }] })],
      ["Submit answers and Cancel", review({ options: [SUBMIT, CANCEL] })],
      ["no option", review({ options: [] })],
      ["a question's step, not the review", review({ form: { step: 2, steps: 3, review: false, questions: null } })],
      ["no form", review({ form: null })],
    ];
    for (const [what, item] of misses) expect([what, submitOnly(item), arranged(item)]).toEqual([what, null, { row: true, submit: false }]);
    // And what is no open question at all: withheld, so that its options are not known; closed; or no poll and no yes/no.
    expect([submitOnly(review({ options: null, withheld: true })), submitOnly(review({ state: "answered", stream: null })), submitOnly(review({ kind: "chat" }))])
      .toEqual([null, null, null]);
  });

  it("isARowOnceItsAnswerCameToNothing", () => {
    for (const state of ["cancelled", "dropped", "refused", "uncertain", "not_applied", "unconfirmed", "undelivered"]) {
      const back = review({ answer: answered(state) });
      expect([state, cameBack(back), submitOnly(back), arranged(back)]).toEqual([state, true, "1", { row: true, submit: false }]);
    }
    // The answer of the question before it, which hera took, is none of them: the review is the session's.
    for (const state of ["sent", "recorded"]) {
      const taken = review({ answer: answered(state) });
      expect([state, cameBack(taken), arranged(taken)]).toEqual([state, false, { row: false, submit: true }]);
    }
    expect([cameBack(review()), cameBack(review({ state: "answered", stream: null, answer: answered("cancelled") }))]).toEqual([false, false]);
  });
});
