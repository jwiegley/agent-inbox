// The poll of a message's suggested replies (CC-234; John's J264 and J265): its options answer at one tap as any
// question's, and his own words sit behind `Submit custom response` in the place of its Reply, which opens the sheet
// of his words. Every word is made up.
import { describe, expect, it } from "vitest";
import { answerBar } from "../../../src/core/item/answerBar";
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
      { key: "2", label: "Stay blocked", description: "Sends nothing.", recommended: false, enabled: true, disabled_reason: null },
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
});
