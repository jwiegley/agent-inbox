// What the device can act on (S5.6, S6.4), what Reply and Chat do on an item
// (C1.2, S6.4, S6.9), and which Undo takes a chat's screen back to the item
// beneath it (S6.6, C3.3). A test under a Swift test's name is that test
// translated, from the file its block names: an item the Swift takes from a
// stream by id is the wire sample of that id here, as the samples stream-basic
// and dialog-basic list them. The others are this client's own.
import { describe, expect, it } from "vitest";
import { deviceCanAct, isRefusing, optionAtDigit } from "../../../src/core/item/canAct";
import type { UndoOutcome } from "../../../src/core/item/answerFlow";
import { chatAction, chatPush, heldChatReturns, replyAction } from "../../../src/core/item/escapeAction";
import type { HeldChatReturn } from "../../../src/core/item/escapeAction";
import { decodeItem } from "../../../src/core/wire/item";
import type { Escape, Item, ItemOption } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";

// A decoded sample, with the keys of `overrides` in place of its own.
function item(name: string, overrides: Partial<Item> = {}): Item {
  return { ...decodeItem(parseJson(fixture(name))), ...overrides };
}

// The sample with its Reply, or its Chat, replaced.
function withReply(name: string, reply: Escape | null): Item {
  return item(name, { escapes: { ...item(name).escapes, reply } });
}
function withChat(name: string, chat: Escape | null): Item {
  return item(name, { escapes: { ...item(name).escapes, chat } });
}

function option(label: string | null): ItemOption {
  return { key: "1", label, description: null, recommended: false, enabled: true, disabled_reason: null };
}

describe("DeviceCanActTests.swift", () => {
  // The device can act on an item that holds no value this build does not
  // know, does not need the pane, and whose digest it can compute. Risk is not
  // among them: each path decides that for itself. The Swift's last line
  // expects a router card without its fingerprint to be one the device cannot
  // act on; the gateway's document stands with a null fingerprint (S9), so
  // such a card can be acted on here, and the item without a document is the
  // one with no options at all.
  it("theDeviceCanActWithNoUnknownValueNoPaneAndADigest", () => {
    expect(deviceCanAct(item("c17-poll")), "a routine poll").toBe(true);
    expect(deviceCanAct(item("prose-yesno")), "a risky yes/no").toBe(true);
    expect(deviceCanAct(item("c17-poll", { kind: "survey" })), "a kind this build does not know").toBe(false);
    expect(deviceCanAct(item("d3-permission")), "an item that needs the pane").toBe(false);
    expect(deviceCanAct(item("c17-positron")), "a Positron item before its text is loaded").toBe(false);
    expect(deviceCanAct(item("c17-poll", { fingerprint: null })), "a router card without its fingerprint, as the gateway reads it").toBe(true);
    expect(deviceCanAct(item("c17-poll", { options: null })), "an item with no document").toBe(false);
  });
});

describe("EscapeActionContractTests.swift", () => {
  it("eachViaHasOneAction", () => {
    const poll = item("c17-poll-r6");
    expect([replyAction(poll), chatAction(poll)]).toEqual(["textSheet", "heldChat"]);
    const dialog = item("permission-r8");
    expect([replyAction(dialog), chatAction(dialog)]).toEqual(["none", "noThenChatSheet"]);
    const steward = item("steward-ready");
    expect([replyAction(steward), chatAction(steward)]).toEqual(["letterSheet", "openChat"]);
    expect(chatAction(item("prose-chat"))).toBe("ownChat");
    // C8.19: a typed answer into a session's own question is a Reply via `native-text`, by the same one-line sheet; disabled, it is none.
    const typed = (enabled: boolean): ReturnType<typeof item> => {
      const of = item("c17-poll-r6");
      return { ...of, escapes: { ...of.escapes, reply: { enabled, via: enabled ? "native-text" : null, reason: enabled ? null : "A typed answer: answer at the terminal" } } };
    };
    expect([replyAction(typed(true)), replyAction(typed(false))]).toEqual(["textSheet", "none"]);
  });

  // Chat via `discussion` opens the chat as `conductor` does, and an item with
  // an unknown value, a null escape or a disabled one has no action, whatever
  // its `via`.
  it("chatHasNoActionWhenTheEscapeIsNullDisabledOrTheItemUnknown", () => {
    const discussion = withChat("c17-poll-r6", { enabled: true, via: "discussion", reason: null });
    expect(chatAction(discussion)).toBe("openChat");
    expect(chatAction(withChat("c17-poll-r6", null))).toBe("none");
    const off = withChat("c17-poll-r6", { enabled: false, via: "router-chat", reason: "x" });
    expect(chatAction(off)).toBe("none");
    const unknown = item("c17-poll-r6", { kind: "telepathy" });
    expect([replyAction(unknown), chatAction(unknown)]).toEqual(["none", "none"]);
    const unlisted = withChat("c17-poll-r6", { enabled: true, via: "steward-condition", reason: null });
    expect(chatAction(unlisted)).toBe("none");
  });

  // Review Focus (scope risk 1): a menu's Reply never opens the letter sheet,
  // and a Reply via `discussion`, which no item carries, or a disabled one,
  // does nothing.
  it("aMenusReplyNeverOpensTheLetterSheet", () => {
    expect(replyAction(item("c17-poll-r6"))).not.toBe("letterSheet");
    const discussion = withReply("c17-poll-r6", { enabled: true, via: "discussion", reason: null });
    expect(replyAction(discussion)).toBe("none");
    const off = withReply("c17-poll-r6", { enabled: false, via: "router-text", reason: "Needs the pane for now" });
    expect(replyAction(off)).toBe("none");
  });

  // The Undo of a held Chat on the chat it opened over the item screen takes
  // the screen back to the item, whichever item of the pass it was asked on;
  // no other Undo does. The pass here opened on the poll A and went on to the
  // permission dialog B, whose No, then chat opened its session's chat C.
  it("onlyTheUndoOfTheHeldChatThatOpenedTheChatReturnsToTheItem", () => {
    const a = "qna:2b3b5c56de32", b = "qna:4e7a1c9b0d2f", c = "chat:c3d4e5f6-1794010000", another = "chat:0a1b2c3d-1794000000";
    const opened: HeldChatReturn = { itemId: b, chatId: c }, outcome: UndoOutcome = { type: "undone" };
    expect(heldChatReturns(opened, { target: b, chatId: c, itemScreenBeneath: true, outcome }), "the held Chat on the pass's later item, B, goes back to B").toBe(true);
    expect(heldChatReturns(opened, { target: a, chatId: c, itemScreenBeneath: true, outcome }),
      "a write to the pass's first item, A, is not the held Chat that opened the chat").toBe(false);
    expect(heldChatReturns(null, { target: a, chatId: c, itemScreenBeneath: true, outcome }),
      "a Reply held on A under a chat opened unheld from B leaves the chat as it is").toBe(false);
    expect(heldChatReturns(opened, { target: b, chatId: another, itemScreenBeneath: true, outcome }), "another chat's screen was not opened by it").toBe(false);
    expect(heldChatReturns(opened, { target: b, chatId: c, itemScreenBeneath: false, outcome }), "with no item screen beneath, the chat stays").toBe(false);
    expect(heldChatReturns(null, { target: a, chatId: another, itemScreenBeneath: false, outcome }),
      "a pinned question's Chat about this in its own session's chat pushed nothing").toBe(false);
  });

  // The chat goes back to the item only after an Undo that took effect
  // (`undone`) or was asked and waits for its 202 or a sync (`waiting`); after
  // `Too late to undo: already sent.`, or an Undo that undid nothing, the
  // held Chat goes ahead in the chat, which stays.
  it("theChatGoesBackOnlyAfterAnUndoThatTookEffectOrWaits", () => {
    const b = "qna:4e7a1c9b0d2f", c = "chat:c3d4e5f6-1794010000";
    const opened: HeldChatReturn = { itemId: b, chatId: c };
    const returns = (outcome: UndoOutcome): boolean => heldChatReturns(opened, { target: b, chatId: c, itemScreenBeneath: true, outcome });
    expect(returns({ type: "undone" })).toBe(true);
    expect(returns({ type: "waiting" })).toBe(true);
    expect(returns({ type: "refused", line: "Too late to undo: already sent." })).toBe(false);
    expect(returns({ type: "nothing" })).toBe(false);
  });
});

describe("what Reply and Chat do, and what the device can act on", () => {
  // As the plan gives it, but for the item without a document: a card without
  // its fingerprint has one (the test above), so that item is the one with no
  // options at all.
  it("each via has one action, and an unknown value has none", () => {
    expect([replyAction(item("c17-poll-r6")), chatAction(item("c17-poll-r6"))]).toEqual(["textSheet", "heldChat"]);
    expect([replyAction(item("steward-ready")), chatAction(item("steward-ready"))]).toEqual(["letterSheet", "openChat"]);
    expect([replyAction(item("declared-poll")), chatAction(item("declared-poll"))]).toEqual(["none", "openChat"]);
    expect(chatAction(item("permission-r8"))).toBe("noThenChatSheet");
    expect(chatAction(item("c17-poll-r6", { kind: "survey" }))).toBe("none");
    expect(deviceCanAct(item("c17-poll"))).toBe(true);
    expect([deviceCanAct(item("c17-positron")), deviceCanAct(item("c17-poll", { options: null })), deviceCanAct(item("c17-poll", { kind: "survey" }))]).toEqual([false, false, false]);
  });

  it("an enabled escape that names no via has no action, and neither has a disabled Chat on a chat", () => {
    // An enabled Chat that names no via has no action, and neither has a Reply that names none.
    expect(chatAction(withChat("c17-poll-r6", { enabled: true, via: null, reason: null }))).toBe("none");
    expect(replyAction(withReply("c17-poll-r6", { enabled: true, via: null, reason: null }))).toBe("none");
    // On a chat, a disabled Chat is still none: the chat's own screen is opened by the escape, not by the kind.
    expect(chatAction(withChat("prose-chat", { enabled: false, via: "conductor", reason: "x" }))).toBe("none");
  });

  // What the Swift's two tests of the return leave unsaid. The Undo of a
  // write to the chat itself, a message of it or its Done for now, never
  // leaves the chat, though a record names that chat as its own item; a
  // record of the held Chat on another item, or of another chat, is not this
  // screen's; and an outcome that does not return is none whatever else
  // holds.
  it("the Undo of a write to the chat itself, or under another's record, leaves the chat", () => {
    const b = "qna:4e7a1c9b0d2f", c = "chat:c3d4e5f6-1794010000", other = "chat:0a1b2c3d-1794000000";
    const beneath = { itemScreenBeneath: true, outcome: { type: "undone" } } as const;
    expect(heldChatReturns({ itemId: c, chatId: c }, { target: c, chatId: c, ...beneath }), "a write to the chat itself").toBe(false);
    expect(heldChatReturns({ itemId: b, chatId: c }, { target: c, chatId: c, ...beneath }), "a message of the chat, under the held Chat's record").toBe(false);
    expect(heldChatReturns({ itemId: b, chatId: other }, { target: b, chatId: c, ...beneath }), "the record names another chat").toBe(false);
    expect(heldChatReturns({ itemId: b, chatId: c }, { target: b, chatId: c, ...beneath, outcome: { type: "waiting" } }), "the same, waiting").toBe(true);
    for (const outcome of [{ type: "nothing" }, { type: "refused", line: "Offline" }] as UndoOutcome[]) {
      expect(heldChatReturns({ itemId: b, chatId: c }, { target: b, chatId: c, itemScreenBeneath: true, outcome }), outcome.type).toBe(false);
      expect(heldChatReturns(null, { target: b, chatId: c, itemScreenBeneath: false, outcome }), outcome.type).toBe(false);
    }
    // The record is read, never changed.
    const opened: HeldChatReturn = { itemId: b, chatId: c };
    heldChatReturns(opened, { target: b, chatId: c, ...beneath });
    expect(opened).toEqual({ itemId: b, chatId: c });
  });

  it("the device cannot act on a kept snapshot that hera has since replaced", () => {
    expect(deviceCanAct(item("c17-poll", { superseded: true }))).toBe(false);
  });

  it("an option refuses when its label begins with the word no or cancel, in any case", () => {
    expect(["No, then chat", "Cancel", "No", "NO", "cancel", "no."].map((label) => isRefusing(option(label)))).toEqual([true, true, true, true, true, true]);
    expect(["Nope", "Cancelled", "Yes", "Say no", ""].map((label) => isRefusing(option(label)))).toEqual([false, false, false, false, false]);
    expect(isRefusing(option(null)), "an option without a label").toBe(false);
  });

  // The fix wave's ruling R5 (the review's M6): what refuses is read by the
  // four words the gateway classes a menu as a yes/no by, No, Cancel, Deny
  // and Reject, each a whole word at the label's start
  // (gateway/agent_inbox/shape/cards.py, `_REFUSING`), so that `Allow once /
  // Deny`, which the gateway serves as a yes/no, has its refusing option
  // here too. The Swift, and the plan after it, read No and Cancel alone.
  it("an option refuses when its label begins with one of the gateway's four refusing words", () => {
    for (const label of ["Deny", "Reject", "Deny and tell Claude why", "Reject \u2014 discard", "deny", "REJECT", "Deny.", "No", "Cancel"])
      expect(isRefusing(option(label)), label).toBe(true);
    for (const label of ["Denying", "Rejected", "Denial", "Rejects", "Do not deny", "Allow once", "Confirm", "Proceed", "Approve", "Submit", "Yes", "Not now", "Never"])
      expect(isRefusing(option(label)), label).toBe(false);
  });

  // The fix wave's ruling R1: the one rule for a digit, the screen's and the row's.
  it("a digit names the option of its number, and a place only among letters", () => {
    const keyed = (...keys: string[]): ItemOption[] => keys.map((key) => ({ ...option(key), key }));
    const at = (options: ItemOption[], index: number): string | null => optionAtDigit(options, index)?.key ?? null;
    expect([0, 1, 2, 3].map((index) => at(keyed("1", "3"), index)), "a gap: 2 names nothing, 3 the option numbered 3").toEqual(["1", null, "3", null]);
    expect([0, 1, 2].map((index) => at(keyed("3", "1"), index)), "out of order").toEqual(["1", null, "3"]);
    expect([0, 1, 2, 3].map((index) => at(keyed("A", "B", "C"), index)), "letters, by place").toEqual(["A", "B", "C", null]);
    expect([0, 1, 9].map((index) => at(keyed("A", "2", "10"), index)), "one number among the keys is enough").toEqual([null, "2", "10"]);
    expect([0, 1].map((index) => at(keyed("01", "1.0", "+1", " 1"), index)), "no key but the digit's own text").toEqual([null, null]);
    for (const index of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(at(keyed("0", "1", "2"), index), String(index)).toBeNull();
      expect(at(keyed("A", "B"), index), String(index)).toBeNull();
    }
    expect(at([], 0)).toBeNull();
    // The option is given as it stands, enabled or not: the caller judges that.
    expect(optionAtDigit([{ ...option("Off"), key: "1", enabled: false }], 0)?.enabled).toBe(false);
  });
});

// The chat plan's Task 17 (the pre-flight's D29 and D9, W2's Q23): the push
// of a chat that an item's screen asked hera for. It is made after hera
// answered, so only while the screen still shows the item the press was made
// on, nothing covers it, and the page may show Positron text; it says that
// an item's screen lies beneath; and only a held Chat leaves the record by
// which its Undo comes back to the item.
describe("the chat an item's screen pushes over itself", () => {
  const b = "qna:4e7a1c9b0d2f", c = "chat:c3d4e5f6-1794010000", a = "qna:2b3b5c56de32";
  const asked = { itemId: b, chatId: c, held: false, shownId: b, covered: false, shows: true };

  it("theStateNamesTheChatAndThatAnItemsScreenLiesBeneath", () => {
    expect(chatPush(asked)).toEqual({ state: { v: 1, item_id: c, from: "item" }, pushed: null });
  });

  it("onlyAHeldChatLeavesTheRecordItsUndoReturnsBy", () => {
    const held = chatPush({ ...asked, held: true });
    expect(held).toEqual({ state: { v: 1, item_id: c, from: "item" }, pushed: { itemId: b, chatId: c } });
    // That record is the one the Undo of the held Chat goes back by.
    expect(heldChatReturns(held!.pushed, { target: b, chatId: c, itemScreenBeneath: true, outcome: { type: "undone" } })).toBe(true);
    expect(heldChatReturns(chatPush(asked)!.pushed, { target: b, chatId: c, itemScreenBeneath: true, outcome: { type: "undone" } })).toBe(false);
  });

  it("nothingIsPushedOnceTheScreenShowsAnotherItemIsCoveredOrThePageMayShowNoPositronText", () => {
    for (const held of [false, true]) {
      expect(chatPush({ ...asked, held, shownId: a }), "the pass shows another item").toBeNull();
      expect(chatPush({ ...asked, held, shownId: null }), "the pass has ended, or the screen has gone").toBeNull();
      expect(chatPush({ ...asked, held, covered: true }), "a screen was pushed over the item").toBeNull();
      expect(chatPush({ ...asked, held, shows: false }), "the page is hidden, or idle").toBeNull();
    }
  });
});
