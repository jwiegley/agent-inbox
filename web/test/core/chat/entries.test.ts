// A chat's entries (the system design's S7.2, S7.5, S7.7; C2.2): their order,
// the dividers, the lines of input from outside the chat, which message
// folds, where reading resumes, a folded message's first lines, the question
// a message ends with, and the tone of a delivery line. Four groups.
//
// The first is ChatModelTests.swift's on the entries: `folding`, and the
// entries' half of `entriesUnreadAndBottom`. The second is
// ChatModelContractTests.swift's on the entries, each under its Swift name:
// where the chat plan gives a case of that name its text is the case, and the
// Swift's own inputs and values are added to it; of
// `theChatOpensAtTheFirstAgentMessageNotSeen` the half that needs no model is
// here, on `firstUnread`. The third is the plan's own cases, which no Swift
// test names: the question set apart, and the tone of a delivery line (D23 of
// the plan's pre-flight rulings). The last is this client's own, each rule's
// edges.
//
// An entry is an object with a `type` where the Swift has an enum's case, a
// time is the wire's string, and a zone an IANA name. A text compares by its
// code units here, which is what the Swift's comparison of Unicode scalars
// asks.
//
// Every character outside ASCII is written as its escape.
import { describe, expect, it } from "vitest";
import { FOLDED_LINES, UNFOLDED_LINES, chatEntries, deliveryTone, entryId, firstUnread, foldedPreview, ordered, placedBefore, showsAHold, splitAsk }
  from "../../../src/core/chat/entries";
import type { ChatEntry } from "../../../src/core/chat/entries";
import { KNOWN } from "../../../src/core/wire/enums";
import type { ChatMessage, Delivery } from "../../../src/core/wire/events";
import { handover, messagesOf } from "../../support/chat";

// The chat of ChatModelContractTests.swift, and its zone.
const CHAT = "chat:48d63b54-1793914207";
const ZONE = "America/Los_Angeles";

// `2026-11-07T22:{minute}:00.000Z`, which is 14:{minute} in Los Angeles.
const time = (minute: number): string => "2026-11-07T22:" + String(minute).padStart(2, "0") + ":00.000Z";

// A message as ChatModelContractTests.swift's `message` builds one: the
// agent's at 22:02 with the text `text`, in Markdown for the agent and plain
// for anyone else, unless `p` says otherwise.
function message(id: string, seq: number, p: { at?: string; from?: string; via?: string | null; text?: string | null; divider?: string | null;
  delivery?: Delivery | null; withheld?: boolean } = {}): ChatMessage {
  const from = p.from ?? "agent";
  return { chat_id: CHAT, message_id: id, seq, rev: 1, from, via: p.via ?? null, device_id: null, at: p.at ?? "2026-11-07T22:02:00.000Z",
    text: p.text === undefined ? "text" : p.text, format: from === "agent" ? "markdown" : "plain", ask: null, binding: null, divider: p.divider ?? null,
    after_other_input: false, delivery: p.delivery ?? null, withheld: p.withheld ?? false };
}

// A delivery in `state`, with nothing else said of it.
function delivery(state: string, resend: boolean = false): Delivery {
  return { state, wait: null, line: null, hold_id: null, due_at: null, saved_at: null, sent_at: null, replied_at: null, resend };
}

// `n` lines: `1` to `n`, joined by LF.
const numbered = (n: number): string => Array.from({ length: n }, (_, i) => String(i + 1)).join("\n");

// Whether each entry of `messages` is folded; null for an entry that is no message.
function folds(messages: ChatMessage[]): (boolean | null)[] {
  return chatEntries(messages, ZONE).map((entry) => (entry.type === "message" ? entry.folded : null));
}

describe("ChatModelTests.swift", () => {
  // The half on the entries and on where reading resumes. The bottom, the
  // chips, the send and the mark's own write are the model's (Tasks 9 and 10
  // of the chat plan): here the mark is the seq the Swift's `markSeen` leaves,
  // the chat's highest.
  it("entriesUnreadAndBottom", () => {
    const messages = messagesOf(CHAT);
    // The sample's six messages of the chat.
    expect(chatEntries(messages, "UTC")).toHaveLength(6);
    expect(firstUnread(messages, null)).toBe("m-995");
    expect(firstUnread(messages, 1000)).toBeNull();
  });

  it("folding", () => {
    // The Swift's `at` is `seq` milliseconds after the epoch.
    const msg = (seq: number, lines: number): ChatMessage => ({ ...message("m-" + seq, seq, { text: numbered(lines) }), chat_id: "chat:x",
      at: "1970-01-01T00:00:00.00" + seq + "Z" });
    const entries = chatEntries([msg(1, 13), msg(2, 13)], "UTC");
    expect(entries.map((entry) => (entry.type === "message" ? entry.folded : null))).toEqual([true, false]);
  });
});

describe("ChatModelContractTests.swift", () => {
  it("eachDividerShowsItsLineAtItsTime", () => {
    const prose = chatEntries(messagesOf("chat:0a1b2c3d-1794000000"), "America/Los_Angeles");
    expect(prose[2]).toEqual({ type: "divider", id: "m-1009", text: "Session restarted 14:10: new conversation" });
    const fresh = { ...messagesOf("chat:0a1b2c3d-1794000000")[2]!, divider: "fresh-context" };
    expect(chatEntries([fresh], "UTC")).toEqual([{ type: "divider", id: "m-1009", text: "Fresh context 22:10" }]);
    expect(chatEntries([{ ...fresh, divider: "something-new" }], "UTC")[0]).toMatchObject({ text: "Session restarted 22:10: new conversation" });

    // The Swift's four, each of the three breaks and one this build does not know, at 22:40.
    const at = time(40);
    expect(chatEntries([
      message("m-1", 1, { at, text: null, divider: "restarted" }),
      message("m-2", 2, { at, text: null, divider: "binding-lost" }),
      message("m-3", 3, { at, text: null, divider: "fresh-context" }),
      message("m-4", 4, { at, text: null, divider: "a-break-this-build-does-not-know" }),
    ], ZONE)).toEqual([
      { type: "divider", id: "m-1", text: "Session restarted 14:40: new conversation" },
      { type: "divider", id: "m-2", text: "Session restarted 14:40: new conversation" },
      { type: "divider", id: "m-3", text: "Fresh context 14:40" },
      { type: "divider", id: "m-4", text: "Session restarted 14:40: new conversation" },
    ]);
    expect(chatEntries([message("m-1", 1, { at, text: null, divider: "fresh-context" })], "UTC"))
      .toEqual([{ type: "divider", id: "m-1", text: "Fresh context 22:40" }]);
  });

  it("inputFromOutsideTheChatIsMutedAndKeptVerbatim", () => {
    // Markdown that is not read, a line separator, and an e with a combining acute that no normal form may join.
    const typed = "**not bold** `x`\u2028[a](b) e\u0301";
    const entries = chatEntries([
      message("m-1", 1, { from: "other", via: "pane", text: typed }),
      message("m-2", 2, { from: "other", via: "pane", text: null, withheld: true }),
      message("m-3", 3, { from: "other", via: "session", text: "hello" }),
      message("m-4", 4, { from: "other", via: null, text: "hello" }),
    ], ZONE);
    expect(entries).toEqual([
      { type: "muted", id: "m-1", text: "You, at the terminal: " + typed },
      { type: "muted", id: "m-2", text: "You, at the terminal" },
      { type: "muted", id: "m-3", text: "Another session sent a message" },
      { type: "muted", id: "m-4", text: "Another session sent a message" },
    ]);
    const first = entries[0]!;
    if (first.type !== "muted") throw new Error("not muted");
    expect(Array.from(first.text, (character) => character.codePointAt(0))).toEqual([
      0x59, 0x6f, 0x75, 0x2c, 0x20, 0x61, 0x74, 0x20, 0x74, 0x68, 0x65, 0x20, 0x74, 0x65, 0x72, 0x6d, 0x69, 0x6e, 0x61, 0x6c, 0x3a, 0x20,
      0x2a, 0x2a, 0x6e, 0x6f, 0x74, 0x20, 0x62, 0x6f, 0x6c, 0x64, 0x2a, 0x2a, 0x20, 0x60, 0x78, 0x60, 0x2028, 0x5b, 0x61, 0x5d, 0x28, 0x62, 0x29, 0x20,
      0x65, 0x301,
    ]);
  });

  it("entriesRunByTheTimeEachWasMadeThenBySeq", () => {
    expect(chatEntries(messagesOf("chat:48d63b54-1793914207"), "UTC").map(entryId)).toEqual(["m-995", "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", "m-999",
      "m-996", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "m-1000"]);                 // m-999 (21:31) before m-996 (22:02): the time decides, then the seq
    const [a, b] = [{ ...handover[0]!, at: "2026-11-07T22:00:00.000Z", seq: 9 }, { ...handover[1]!, at: "2026-11-07T22:00:00.000Z", seq: 4 }];
    expect(ordered([a, b]).map((m) => m.message_id)).toEqual(["m-2002", "m-2001"]);

    // The Swift's four. m-50 was changed since it was made, so its seq is the highest: it still comes first, by its `at`.
    expect(chatEntries([
      message("m-30", 30, { at: time(3) }),
      message("m-50", 50, { at: time(1) }),
      message("m-12", 12, { at: time(2) }),
      message("m-11", 11, { at: time(2) }),
    ], ZONE).map(entryId)).toEqual(["m-50", "m-11", "m-12", "m-30"]);
  });

  it("onlyAnOlderAgentMessageOfMoreThanTwelveLinesFolds", () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => "line " + (i + 1)).join("\n");
    const [older, newest, johns] = [{ ...handover[0]!, text: lines(13) }, { ...handover[3]!, text: lines(40) }, { ...handover[2]!, text: lines(40) }];
    const folded = (ms: ChatMessage[]) => chatEntries(ms, "UTC").map((e) => e.type === "message" && e.folded);
    expect(folded([older, johns, newest])).toEqual([true, false, false]);
    expect(folded([{ ...older, text: lines(12) }, newest])).toEqual([false, false]);
    expect(folded([older])).toEqual([false]);                                      // the newest agent message is always open
    expect(foldedPreview(lines(13), "plain").map((line) => line.text)).toEqual(["line 1", "line 2", "line 3"]);

    // The Swift's four lists.
    expect(folds([
      message("m-1", 1, { at: time(1), text: numbered(13) }),
      message("m-2", 2, { at: time(2), text: numbered(12) }),
      message("m-3", 3, { at: time(3), text: numbered(40) }),
    ])).toEqual([true, false, false]);
    // John's messages never fold, and a newer one of his leaves the agent's newest open.
    expect(folds([
      message("m-1", 1, { at: time(1), text: numbered(13) }),
      message("j-2", 2, { at: time(2), from: "john", via: "app", text: numbered(20), delivery: delivery("sent") }),
    ])).toEqual([false, false]);
    // A divider is no agent message, so the agent's newest is the message before it.
    expect(folds([
      message("m-1", 1, { at: time(1), text: numbered(13) }),
      message("m-2", 2, { at: time(2), text: numbered(13) }),
      message("m-3", 3, { at: time(3), text: null, divider: "restarted" }),
    ])).toEqual([true, false, null]);
    // A message from a sender this build does not know is shown as it came, never folded.
    expect(folds([
      message("x-1", 1, { at: time(1), from: "system", text: numbered(30) }),
      message("m-2", 2, { at: time(2), text: numbered(2) }),
    ])).toEqual([false, false]);
  });

  it("anUndoneMessageIsNotListed", () => {
    const entries = chatEntries([
      message("m-1", 1, { at: time(1) }),
      message("j-2", 2, { at: time(2), from: "john", via: "app", delivery: delivery("cancelled") }),
      message("j-3", 3, { at: time(3), from: "john", via: "app", delivery: delivery("in_hold") }),
      message("j-4", 4, { at: time(4), from: "john", via: "app", delivery: delivery("held_unsent", true) }),
    ], ZONE);
    expect(entries.map(entryId)).toEqual(["m-1", "j-3", "j-4"]);
  });

  // The half that needs no model: where reading resumes for each mark the
  // Swift's store holds in turn (none, 996, and the 1000 its `markSeen`
  // writes). That the place stands until the next load, and the mark's own
  // write, are the model's (Task 9 of the chat plan).
  it("theChatOpensAtTheFirstAgentMessageNotSeen", () => {
    const stored = [
      message("m-996", 996, { at: time(2) }),
      message("j-998", 998, { at: time(20), from: "john", via: "app", delivery: delivery("sent") }),
      message("m-999", 999, { at: time(21), text: null, divider: "restarted" }),
      message("m-1000", 1000, { at: time(29) }),
    ];
    expect(firstUnread(stored, null)).toBe("m-996");
    // John's message and the divider are passed over.
    expect(firstUnread(stored, 996)).toBe("m-1000");
    expect(firstUnread(stored, 1000)).toBeNull();
  });
});

describe("the plan's own cases", () => {
  it("theQuestionAMessageEndsWithIsSetApartOnlyWhereItIsOnALineOfItsOwn", () => {
    expect(splitAsk("The 2025 archive is 41 GB in 312 files.\n\nShall I migrate it tonight?", "Shall I migrate it tonight?"))
      .toEqual({ before: "The 2025 archive is 41 GB in 312 files.\n", ask: "Shall I migrate it tonight?" });
    expect(splitAsk("Shall I migrate it tonight?", "Shall I migrate it tonight?")).toEqual({ before: "", ask: "Shall I migrate it tonight?" });
    expect(splitAsk("Done. Shall I migrate it tonight?", "Shall I migrate it tonight?")).toBeNull();     // not on a line of its own: nothing is moved
    expect([splitAsk("Day segments it is.", null), splitAsk("x", "")]).toEqual([null, null]);
  });

  // D23 of the pre-flight rulings (the look, 4.13): muted while it travels and
  // when delivered, attention when held or unconfirmed, danger when refused.
  it("aDeliveryLineIsMutedOnItsWayDrawsAttentionWhenHeldAndReadsAsDangerWhenRefused", () => {
    const tones: [string, "attention" | "danger" | null][] = [
      ["in_hold", null], ["saved", null], ["waiting", null], ["sending", null], ["sent", null], ["replied", null], ["cancelled", null],
      ["not_picked_up", "attention"], ["held_unsent", "attention"], ["held_uncertain", "attention"], ["held_no_reply", "attention"],
      ["refused", "danger"], ["session_stopped", "danger"],
    ];
    // The thirteen states this build knows, each once.
    expect(tones.map(([state]) => state).sort()).toEqual([...KNOWN.deliveryState].sort());
    for (const [state, tone] of tones) expect(deliveryTone(state), state).toBe(tone);
    // A state this build does not know asks to be looked at, whatever its name.
    for (const state of ["a-state-this-build-does-not-know", "", "Sent", "constructor", "toString"]) expect(deliveryTone(state), state).toBe("attention");
  });
});

describe("a chat's entries, what the cases above leave open", () => {
  it("the sample's handover chat is listed in the sample's order", () => {
    const ids = ["m-2001", "m-2002", "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", "m-2004"];
    expect(handover.map((one) => one.message_id)).toEqual(ids);
    expect(ordered(handover).map((one) => one.message_id)).toEqual(ids);
    expect(chatEntries(handover, "UTC").map(entryId)).toEqual(ids);
  });

  it("the folding's two numbers are the design's", () => {
    expect([UNFOLDED_LINES, FOLDED_LINES]).toEqual([12, 3]);
  });

  it("an entry's id is its message's, whichever way it shows", () => {
    const entries: ChatEntry[] = [{ type: "message", message: handover[0]!, folded: false }, { type: "divider", id: "m-7", text: "Fresh context 22:10" },
      { type: "muted", id: "m-8", text: "Another session sent a message" }];
    expect(entries.map(entryId)).toEqual(["m-2001", "m-7", "m-8"]);
  });

  it("messages of one time and one seq run by their ids, and the list given is left as it was", () => {
    const at = time(5);
    const given = [message("m-9", 7, { at }), message("b", 7, { at }), message("a", 7, { at }), message("m-10", 7, { at })];
    expect(ordered(given).map((one) => one.message_id)).toEqual(["a", "b", "m-10", "m-9"]);
    expect(given.map((one) => one.message_id)).toEqual(["m-9", "b", "a", "m-10"]);
    expect(ordered([])).toEqual([]);
  });

  // W7's Task 22: the chat's model asks whether a message it holds stands before the oldest of a page, by the one order
  // the list is in. Whatever `ordered` puts first of two is placed before the other, and nothing is placed before itself.
  it("a message is placed before another exactly where the list's order puts it first", () => {
    const at = time(5);
    const some = [message("m-9", 7, { at }), message("b", 7, { at }), message("m-3", 9, { at: time(4) }), message("m-10", 6, { at }), message("m-1", 1, { at: "yesterday" })];
    const listed = ordered(some);
    expect(listed.map((one) => one.message_id)).toEqual(["m-3", "m-10", "b", "m-9", "m-1"]);
    for (const [i, a] of listed.entries()) for (const [j, b] of listed.entries()) expect(placedBefore(a, b), a.message_id + " before " + b.message_id).toBe(i < j);
    // By `at` first, whatever the seqs say: a message that changed took a new seq and keeps its place.
    expect([placedBefore(message("m-3", 9, { at: time(4) }), message("m-10", 6, { at })), placedBefore(message("m-10", 6, { at }), message("m-3", 9, { at: time(4) }))])
      .toEqual([true, false]);
    // A newer `rev` of a message stands where the message stands.
    expect(placedBefore(message("b", 7, { at }), { ...message("b", 7, { at }), rev: 2 })).toBe(false);
  });

  // decodeChatMessage refuses such a time, so that no message read from hera
  // has one: the order is still one order, and the line still says what was served.
  it("a time that cannot be read is listed last and shown as served", () => {
    const odd = message("m-2", 2, { at: "yesterday", text: null, divider: "fresh-context" });
    expect(chatEntries([odd, message("m-3", 3, { at: time(59) }), message("m-1", 1, { at: time(1) })], "UTC")).toEqual([
      { type: "message", message: message("m-1", 1, { at: time(1) }), folded: false },
      { type: "message", message: message("m-3", 3, { at: time(59) }), folded: false },
      { type: "divider", id: "m-2", text: "Fresh context yesterday" },
    ]);
    expect(chatEntries([{ ...odd, divider: "restarted" }], "UTC")).toEqual([{ type: "divider", id: "m-2", text: "Session restarted yesterday: new conversation" }]);
    // Two such run by seq, then by id.
    expect(ordered([message("b", 2, { at: "x" }), message("a", 2, { at: "y" }), message("c", 1, { at: "z" })]).map((one) => one.message_id)).toEqual(["c", "a", "b"]);
  });

  it("a divider is a divider whoever it is from, and an undone message alone leaves nothing listed", () => {
    const at = time(10);
    expect(chatEntries([message("m-1", 1, { at, from: "other", via: "pane", text: null, divider: "restarted" })], "UTC"))
      .toEqual([{ type: "divider", id: "m-1", text: "Session restarted 22:10: new conversation" }]);
    expect(chatEntries([message("j-1", 1, { at, from: "john", via: "app", delivery: delivery("cancelled") })], "UTC")).toEqual([]);
  });

  it("what John typed in the pane is left out of its line whenever the message is withheld", () => {
    const pane = (text: string | null, withheld: boolean): ChatMessage => message("m-1", 1, { from: "other", via: "pane", text, withheld });
    const line = (one: ChatMessage): string => chatEntries([one], "UTC").map((entry) => (entry.type === "muted" ? entry.text : "no muted line")).join();
    expect(line(pane("git status", false))).toBe("You, at the terminal: git status");
    // hera sends a withheld message no text (C1.6); were one to come with it, the mark decides.
    expect(line(pane("git status", true))).toBe("You, at the terminal");
    expect(line(pane(null, false))).toBe("You, at the terminal");
    expect(line(pane("", false))).toBe("You, at the terminal: ");
  });

  it("a message carries itself whole into its entry", () => {
    const johns = handover[2]!;
    expect(chatEntries([johns], "UTC")).toEqual([{ type: "message", message: johns, folded: false }]);
    expect(chatEntries([johns], "UTC")[0]).toMatchObject({ message: { delivery: { line: "Held: nothing sent", resend: true } } });
  });

  it("lines are counted at LF alone, and a withheld message has none", () => {
    const newest = message("m-9", 9, { at: time(9) });
    const older = (text: string | null): ChatMessage => message("m-1", 1, { at: time(1), text, withheld: text === null });
    // Twelve line feeds make thirteen lines, the last of them empty.
    expect(folds([older("x\n".repeat(12)), newest])).toEqual([true, false]);
    expect(folds([older("x\n".repeat(11)), newest])).toEqual([false, false]);
    // CR, U+2028 and U+0085 end no line.
    expect(folds([older("x\r".repeat(40) + "x\u2028".repeat(40) + "x\u0085".repeat(40)), newest])).toEqual([false, false]);
    expect(folds([older(null), newest])).toEqual([false, false]);
  });

  it("the newest agent message is the last listed, by the list's order and not by seq", () => {
    // m-50 was made first and changed last: m-30 is the newest listed, and stays open.
    expect(folds([message("m-30", 30, { at: time(3), text: numbered(13) }), message("m-50", 50, { at: time(1), text: numbered(13) })])).toEqual([true, false]);
  });

  it("where reading resumes follows the list's order, and passes over what is no agent's message", () => {
    const messages = [
      message("m-30", 30, { at: time(3) }),
      message("m-50", 50, { at: time(1) }),
      message("o-40", 40, { at: time(2), from: "other", via: "pane" }),
      message("x-45", 45, { at: time(2), from: "system" }),
    ];
    expect(firstUnread(messages, null)).toBe("m-50");
    // Both agent messages are above the mark: m-50 is the first of them in the list, though its seq is the higher.
    expect(firstUnread(messages, 29)).toBe("m-50");
    expect(firstUnread(messages, 30)).toBe("m-50");
    expect(firstUnread(messages, 49)).toBe("m-50");
    expect(firstUnread(messages, 50)).toBeNull();
    expect(firstUnread([], null)).toBeNull();
    expect(firstUnread([messages[2]!, messages[3]!], null)).toBeNull();
    // A mark of 0 is a mark and not the lack of one: only a seq above it is unread.
    expect(firstUnread(messages, 0)).toBe("m-50");
    expect([firstUnread([message("m-0", 0)], 0), firstUnread([message("m-0", 0)], null)]).toEqual([null, "m-0"]);
  });

  // W7's Task 15 (M19, decision 10): a line says whether it is drawn as it
  // stands (`code`): a fenced block's line of a Markdown message, and every
  // line of another format. Every other line is drawn with its inline
  // Markdown read.
  it("a folded Markdown message shows the first three lines of its blocks run together", () => {
    const md = (text: string): { text: string; code: boolean } => ({ text, code: false });
    expect(foldedPreview("# Plan\n\nRun **both** steps:\n- one\n- `two`\n\n---\n> done", "markdown")).toEqual([md("Plan"), md("Run **both** steps:"), md("\u2022 one")]);
    expect(foldedPreview("| a | **b** |\n|---|---|\n| 1 | 2 |", "markdown")).toEqual([md("a | **b**"), md("1 | 2")]);
    expect(foldedPreview("", "markdown")).toEqual([]);
    expect(foldedPreview("Run:\n```sh\nmake *all*\n```\ndone\nmore", "markdown")).toEqual([md("Run:"), { text: "make *all*", code: true }, md("done")]);
  });

  it("any other format shows its first three lines as sent", () => {
    const sent = (...texts: string[]): { text: string; code: boolean }[] => texts.map((text) => ({ text, code: true }));
    const text = "# Plan\n\n- one\n- two";
    for (const format of ["plain", "pane", "a-format-this-build-does-not-know", "Markdown"])
      expect(foldedPreview(text, format), format).toEqual(sent("# Plan", "", "- one"));
    expect(foldedPreview("one\r\ntwo\u2028three", "plain")).toEqual(sent("one\r", "two\u2028three"));
    expect(foldedPreview("one", "pane")).toEqual(sent("one"));
    expect(foldedPreview("", "plain")).toEqual(sent(""));
    expect(foldedPreview("a\nb\nc\n", "plain")).toEqual(sent("a", "b", "c"));
  });

  it("the question is set apart only where the text ends with it, code unit for code unit", () => {
    expect(splitAsk("One.\nTwo?", "Two?")).toEqual({ before: "One.", ask: "Two?" });
    // Every line feed before the one that sets the question apart stays with the text.
    expect(splitAsk("One.\n\n\nTwo?", "Two?")).toEqual({ before: "One.\n\n", ask: "Two?" });
    expect(splitAsk("\nTwo?", "Two?")).toEqual({ before: "", ask: "Two?" });
    // CR ends no line of hera's (C0.4), and the question is longer than the text.
    expect([splitAsk("One.\rTwo?", "Two?"), splitAsk("wo?", "Two?"), splitAsk("", "Two?")]).toEqual([null, null, null]);
    // The same letters in another case, another normal form, or followed by anything: the text shows whole.
    expect([splitAsk("One.\ntwo?", "Two?"), splitAsk("One.\ncaf\u00e9?", "cafe\u0301?"), splitAsk("One.\nTwo?\n", "Two?"), splitAsk("One.\nTwo? ", "Two?")])
      .toEqual([null, null, null, null]);
    // No question is no question, wherever the text ends.
    expect([splitAsk("", ""), splitAsk("One.\n", ""), splitAsk("One.\n", null)]).toEqual([null, null, null]);
    // A question of several lines is one question.
    expect(splitAsk("One.\nTwo,\nor three?", "Two,\nor three?")).toEqual({ before: "One.", ask: "Two,\nor three?" });
  });

  // The fix wave's W3, rule (2): the one function by which John's own strip, the chat's own chips and the model's chip send
  // know that a message of his is in its hold.
  it("a list shows a hold while it lists a message of John's in its hold, and no other", () => {
    const [first, second, johns] = handover;
    const inState = (state: string): ChatMessage => ({ ...johns!, delivery: { ...johns!.delivery!, state } });
    expect(johns!.from).toBe("john");
    expect(showsAHold(chatEntries([first!, second!, inState("in_hold")], "UTC"))).toBe(true);
    for (const state of ["saved", "waiting", "sending", "sent", "replied", "held_unsent", "refused", "session_stopped", "cancelled", "a state of a later build"])
      expect(showsAHold(chatEntries([first!, second!, inState(state)], "UTC")), state).toBe(false);
    expect([showsAHold([]), showsAHold(chatEntries([first!, second!], "UTC"))]).toEqual([false, false]);
    // Only a message of John's: an agent's that carried such a delivery is none, nor is a muted line or a divider.
    const others = [{ ...inState("in_hold"), from: "agent" }, { ...inState("in_hold"), from: "other", via: "pane" }, { ...inState("in_hold"), divider: "restarted" }];
    for (const other of others) expect(showsAHold(chatEntries([first!, other], "UTC")), other.from).toBe(false);
  });

  it("the sample's own questions are set apart from their messages", () => {
    const [first, second, , fourth] = handover;
    expect(splitAsk(first!.text!, first!.ask)).toEqual({ before: "The 2025 archive is 41 GB in 312 files.\n", ask: "Shall I migrate it tonight?" });
    expect(splitAsk(second!.text!, second!.ask)?.ask).toBe("Shall I skip those three and migrate the rest?");
    expect(splitAsk(fourth!.text!, fourth!.ask)?.ask).toBe("Migrate tonight without those three?");
  });
});
