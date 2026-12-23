// The poll of a message's suggested replies (CC-234; John's J264 and J265): its options answer at one tap as any
// question's, and his own words sit behind `Submit custom response` in the place of its Reply, which opens the sheet
// of his words. Every word is made up.
import { describe, expect, it } from "vitest";
import { answerBar } from "../../../src/core/item/answerBar";
import { replyRefusalOn } from "../../../src/core/item/replyText";
import { customReply, isSuggestedPoll, SUGGESTED } from "../../../src/core/item/suggested";
import { NO_MARKS } from "../../../src/core/stream/local";
import type { Item } from "../../../src/core/wire/item";
import { item } from "../../support/pages";

const WORDS = { enabled: true, via: "native-text", reason: null };

function poll(overrides: Partial<Item> = {}): Item {
  const base = item("c17-poll");
  return {
    ...base, id: "page:0123456789abcdef0123456789abcdef", kind: "poll", source: "menu",
    ask: "Send the reply that the agent asks for?",
    options: [
      { key: "1", label: "Send: Approve the deploy to staging.", description: null, recommended: false, enabled: true, disabled_reason: null },
      { key: "2", label: "Stay blocked", description: null, recommended: false, enabled: true, disabled_reason: null },
    ],
    escapes: { ...base.escapes, reply: WORDS, chat: { enabled: false, via: null, reason: "A typed answer: answer at the terminal" } },
    native: { ...base.native, tool_use_id: SUGGESTED + "m1" },
    ...overrides,
  };
}

function options(item: Item) {
  const bar = answerBar(item, null, "standard", NO_MARKS);
  if (bar.type !== "options") throw new Error("not an options bar: " + bar.type);
  return bar;
}

describe("the poll of suggested replies", () => {
  it("isKnownByItsCallsIdAlone", () => {
    expect(isSuggestedPoll(poll())).toBe(true);
    expect(isSuggestedPoll(poll({ native: { ...poll().native, tool_use_id: "pi-warden-hold:c1" } }))).toBe(false);
    expect(isSuggestedPoll(poll({ native: { ...poll().native, tool_use_id: null } }))).toBe(false);
  });

  it("offersHisOwnWordsAsSubmitCustomResponseInThePlaceOfItsReply", () => {
    const bar = options(poll());
    expect(bar.buttons.map((button) => [button.key, button.label, button.enabled])).toEqual([
      ["1", "Send: Approve the deploy to staging.", true], ["2", "Stay blocked", true]]);
    expect([bar.custom, bar.reply]).toEqual([true, null]);
  });

  it("offersNoCustomResponseWhereHeraDisabledItsReplyAndLeavesEveryOtherItemsReplyAsItWas", () => {
    const off = poll({ escapes: { ...poll().escapes, reply: { enabled: false, via: null, reason: "The session's terminal cannot be reached" } } });
    expect(customReply(off)).toBe(false);
    expect(options(off).custom).toBeUndefined();
    const hold = poll({ native: { ...poll().native, tool_use_id: "pi-warden-hold:c1" } });
    expect(customReply(hold)).toBe(false);
    expect([options(hold).custom, options(hold).reply]).toEqual([undefined, { title: "Reply", enabled: true }]);
  });

  // The gateway sends them as a chat's message since CC-234's third round (`sanitize.outbound`): at most 4,000 characters, line breaks kept.
  it("hisOwnWordsOnItAreJudgedAsTheChatsComposerJudgesAMessageAndEveryOtherReplyAsOneLine", () => {
    const words = "Approve it, but:\n\n- only on the fixture store\t(both halves)", ONE_LINE = "One line only: no line break or tab.";
    for (const fits of [words, "x".repeat(4000), "\u{1F642}".repeat(4000), "  Approve it. ", "/goal-resume"]) expect(replyRefusalOn(poll(), fits), fits.slice(0, 20)).toBeNull();
    expect([replyRefusalOn(poll(), "x".repeat(4001)), replyRefusalOn(poll(), " \n\t "), replyRefusalOn(poll(), "")]).toEqual(["Too long: at most 4000 characters.", "Nothing to send.", "Nothing to send."]);
    // A held call's Reply goes by the same via, and an ordinary question's by the router: one line each, by its own limit.
    const hold = poll({ native: { ...poll().native, tool_use_id: "pi-warden-hold:c1" } });
    expect([replyRefusalOn(hold, words), replyRefusalOn(hold, "x".repeat(501))]).toEqual([ONE_LINE, "Too long: at most 500 characters."]);
    expect([replyRefusalOn(item("c17-poll-r6"), words), replyRefusalOn(item("c17-poll-r6"), "x".repeat(2001))]).toEqual([ONE_LINE, "Too long: at most 2000 characters."]);
  });
});
