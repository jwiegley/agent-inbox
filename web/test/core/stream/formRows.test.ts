// The row of a form that is answered whole (C8.30; J221; the brief's point
// 8): it offers no option's button, no key and no swipe that answers, and
// opens the item, as the row of a question of several does; and the bar such
// a form has on a screen that keeps no form. The forms are the gateway's
// own, from its vector file.
import { describe, expect, it } from "vitest";
import { answerBar } from "../../../src/core/item/answerBar";
import { notDelivered } from "../../../src/core/item/notDelivered";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { LocalState } from "../../../src/core/stream/local";
import { presentRow } from "../../../src/core/stream/row";
import { offeredWrites, rowActions, rowKeyAnswer, typesAnswer } from "../../../src/core/stream/rowActions";
import type { RowKey } from "../../../src/core/stream/rowActions";
import type { Form, Item } from "../../../src/core/wire/item";
import { formItem } from "../../support/formVectors";
import { T0 } from "../../support/keys";

const KEYS: RowKey[] = [{ type: "choose", index: 0 }, { type: "choose", index: 1 }, { type: "yes" }, { type: "no" }];

// The claude form as an event serves it, with the keys of `over` in place of its own.
const form = (over: Partial<Item> = {}): Item => formItem("claude", "event", over);
// The same form with no questions said: one that is answered a step at a time.
const stepwise = (): Item => form({ form: { ...(form().form as Form), questions: null } });
// The device's marks once hera has refused the form whole.
const refusedWhole = (id: string): LocalState => ({ ...NO_MARKS, stepwise: new Set([id]) });

describe("the row of a form answered whole (point 8)", () => {
  it("offersNoOptionButtonNoKeyAndNoSwipeAndOpensTheItem", () => {
    const one = form(), actions = rowActions(one, NO_MARKS, true, false);
    expect([actions.options, actions.leading, actions.leadingFullSwipe, offeredWrites(actions).filter((write) => write.startsWith("answer:"))]).toEqual([[], [{ type: "open" }], false, []]);
    expect(actions.menu.filter((action) => action.type === "answer" || action.type === "reply")).toEqual([]);
    for (const key of KEYS) expect(rowKeyAnswer(one, NO_MARKS, false, key), key.type).toBeNull();
    // The row still says which question the form stands at, and lists the step's options in plain words.
    expect(presentRow(one, NO_MARKS, T0, "UTC").marks).toContainEqual({ kind: "step", text: "Question 1 of 3" });
    expect(actions.listed?.labels).toEqual(["Moss green", "Barn red", "Slate grey"]);
  });

  it("theSameFormWithoutItsQuestionsAndOneHeraRefusedWholeAnswerFromTheirRowsAsBefore", () => {
    for (const [name, one, local] of [["no questions", stepwise(), NO_MARKS], ["refused whole", form(), refusedWhole(form().id)]] as const) {
      const actions = rowActions(one, local, true, false);
      expect(actions.options.map((action) => (action.type === "answer" ? action.key : action.type)), name).toEqual(["1", "2", "3"]);
      expect(actions.leading.map((action) => (action.type === "answer" ? action.key : action.type)), name).toEqual(["1", "2", "3"]);
      expect([rowKeyAnswer(one, local, false, { type: "choose", index: 1 }), offeredWrites(actions).includes("answer:2")], name).toEqual(["2", true]);
    }
    // The mark is of that item alone.
    expect(rowActions(form(), refusedWhole("page:another"), true, false).options).toEqual([]);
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
