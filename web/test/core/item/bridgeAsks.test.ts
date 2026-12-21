// What the screen of a question of Pi's question bridge asks, where one tap answers it, and what it offers beside its
// taps (CC-226): the question it asks, and from that question's own flags, `Submit custom response` for his typed
// words, `Answer with a note` for a note beside a choice, and `Skip this question` for a skip (John's word of
// 2026-12-21: "It doesn't ask for me to select an option *and* provide supplemental text. It asks for an option
// selection OR an explanatory text."). Every word is made up.
import { describe, expect, it } from "vitest";
import { askedQuestion, beyondTaps } from "../../../src/core/item/bridgeAsks";
import type { DirectQuestion } from "../../../src/core/wire/direct";
import { bridgeQuestion, direct, GOAL_DRAFT, WARDEN } from "../../support/bridge";

describe("askedQuestion", () => {
  it("isTheOnlyQuestionOfASpecificationOfOneAndNoneOfSeveral", () => {
    const only = bridgeQuestion("Pick a sample", ["Alpha", "Beta"], { allowFreeform: true });
    expect(askedQuestion(direct("ask_user", [only]).spec)).toBe(only);
    expect(askedQuestion(WARDEN.spec)).toBe(WARDEN.spec.questions[0]);
    expect(askedQuestion(direct("ask_user", [only, bridgeQuestion("Pick again", ["Gamma"])]).spec)).toBeNull();
  });

  // pi-goal-x's goal draft (CC-226; John's J254): its Completion auditor is hera's to answer Enabled, and its screen asks
  // the question beside it, by those exact titles; a draft of any other titles or shape asks both, which the editor answers.
  it("isAGoalDraftsFirstQuestionWhereItsCompletionAuditorIsHerasAndNoneOtherwise", () => {
    expect(askedQuestion(GOAL_DRAFT.spec)).toBe(GOAL_DRAFT.spec.questions[0]);
    expect(beyondTaps(GOAL_DRAFT.spec)).toEqual({ custom: false, note: false, skip: false });
    const [review, auditor] = GOAL_DRAFT.spec.questions as [DirectQuestion, DirectQuestion];
    const others: [string, DirectQuestion[], string][] = [
      ["its auditor titled otherwise", [review, { ...auditor, question: "Completion Auditor" }], "propose_goal_draft"],
      ["no option titled Enabled", [review, { ...auditor, options: [{ title: "Enable" }, { title: "Disabled" }] }], "propose_goal_draft"],
      ["two options titled Enabled", [review, { ...auditor, options: [{ title: "Enabled" }, { title: "Enabled" }] }], "propose_goal_draft"],
      ["an auditor that takes typed words", [review, { ...auditor, allowFreeform: true }], "propose_goal_draft"],
      ["the auditor first", [auditor, review], "propose_goal_draft"],
      ["a third question", [review, auditor, { ...auditor, question: "Another" }], "propose_goal_draft"],
      ["the questionnaire's", [review, auditor], "goal_questionnaire"],
    ];
    for (const [name, questions, owner] of others) expect(askedQuestion(direct(owner, questions).spec), name).toBeNull();
  });
});

describe("beyondTaps", () => {
  const offers = (flags: Partial<DirectQuestion>) => beyondTaps(direct("ask_user", [bridgeQuestion("Pick a sample", ["Alpha", "Beta"], flags)]).spec);

  it("offersHisWordsANoteOrASkipAsTheAskedQuestionAllowsEach", () => {
    expect(offers({ allowFreeform: true })).toEqual({ custom: true, note: false, skip: false });
    expect(offers({ allowComment: true })).toEqual({ custom: false, note: true, skip: false });
    expect(offers({ allowSkip: true })).toEqual({ custom: false, note: false, skip: true });
    // Typed words and a note together: the box of his words for the one, and the editor for a choice with a note.
    expect(offers({ allowFreeform: true, allowComment: true })).toEqual({ custom: true, note: true, skip: false });
    // A question that allows nothing more, pi-warden's among them, offers nothing beside its taps.
    expect([offers({}), beyondTaps(WARDEN.spec)]).toEqual([{ custom: false, note: false, skip: false }, { custom: false, note: false, skip: false }]);
    // A specification of several questions asks none of them alone here: the editor answers it.
    expect(beyondTaps(direct("ask_user", [bridgeQuestion("Pick", ["A"], { allowFreeform: true }), bridgeQuestion("Again", ["B"])]).spec)).toBeNull();
  });
});
