// What the chat's list drew, and the tap that names it (the design's 7.7,
// points 1 to 3 and 6; C3.4, CC-74): the record the list component writes
// after each render that reached the DOM, the name read from it, and the
// value a tap takes of it. Three groups.
//
// The first is ChatModelContractTests.swift's one test of what a chat showed,
// under its Swift name: the chat plan gives a case of that name, whose text
// is the case, and the Swift's own inputs and values are added to it. The
// second is the plan's own cases, which no Swift test names: the record is of
// what was committed and never of what the model holds by then, it is a copy,
// and a chat not listed gives no tap. The last is this client's own, what
// those leave open.
//
// Where the Swift reads a model's `entries` to learn what a send names, the
// web names a message from the record of what was drawn (7.7 point 2). That
// a tap is a value nothing else can make is the compiler's to judge:
// test/types/tap.typetest.ts, compiled by test/policy/types.test.ts.
import { describe, expect, it } from "vitest";
import { DrawnList, newestAgentFace, newestAgentMessageId } from "../../../src/core/chat/drawn";
import { chatEntries } from "../../../src/core/chat/entries";
import type { ChatMessage, Delivery } from "../../../src/core/wire/events";
import { isAgentMessageId } from "../../../src/core/wire/ids";
import { handover, tapOf } from "../../support/chat";

// The chat of ChatModelContractTests.swift, and its zone; and the handover chat, whose list the record's cases draw.
const CHAT = "chat:48d63b54-1793914207";
const HANDOVER = "chat:e6f7a8b9-1794060000";
const ZONE = "America/Los_Angeles";

// `2026-11-07T22:{minute}:00.000Z`.
const time = (minute: number): string => "2026-11-07T22:" + String(minute).padStart(2, "0") + ":00.000Z";

// A message as ChatModelContractTests.swift's `message` builds one: the
// agent's, with the text `text`, in Markdown for the agent and plain for
// anyone else, unless `p` says otherwise.
function message(id: string, seq: number, p: { at?: string; from?: string; via?: string | null; divider?: string | null; delivery?: Delivery | null } = {}): ChatMessage {
  const from = p.from ?? "agent";
  return { chat_id: CHAT, message_id: id, seq, rev: 1, from, via: p.via ?? null, device_id: null, at: p.at ?? "2026-11-07T22:02:00.000Z",
    text: "text", format: from === "agent" ? "markdown" : "plain", ask: null, binding: null, divider: p.divider ?? null,
    after_other_input: false, delivery: p.delivery ?? null, withheld: false };
}

// A delivery in `state`, with nothing else said of it.
function delivery(state: string): Delivery {
  return { state, wait: null, line: null, hold_id: null, due_at: null, saved_at: null, sent_at: null, replied_at: null, resend: false };
}

describe("ChatModelContractTests.swift", () => {
  it("whatTheChatShowedIsItsNewestAgentMessageAsListed", () => {
    const name = (ms: ChatMessage[]) => newestAgentMessageId(chatEntries(ms, "UTC"));
    expect(name(handover)).toBe("m-2004");
    expect(name(handover.slice(0, 3))).toBe("m-2002");               // John's own message after it is no agent's
    expect(name([handover[2]!])).toBeNull();
    expect(name([])).toBeNull();
    expect(name([handover[0]!, { ...handover[3]!, from: "other", via: "pane" }])).toBe("m-2001");     // a line of other input
    expect(name([handover[0]!, { ...handover[3]!, divider: "restarted", text: null }])).toBe("m-2001");   // a divider
    expect(name([handover[0]!, { ...handover[3]!, from: "narrator" }])).toBe("m-2001");                // a sender this build does not know
    expect(name([handover[0]!, { ...handover[3]!, message_id: "x-2004" }])).toBeNull();                // out of the field's form: not named

    // The Swift's own lists, in its zone.
    const shown = (ms: ChatMessage[]) => newestAgentMessageId(chatEntries(ms, ZONE));
    const johns = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
    expect(shown([])).toBeNull();
    expect(shown([message(johns, 1, { from: "john", delivery: delivery("sent") })])).toBeNull();
    // By `at`, then `seq`: the message that joined the log last is not the newest listed.
    expect(shown([message("m-5", 5, { at: time(3) }), message("m-7", 7, { at: time(1) })])).toBe("m-5");
    expect(shown([message("m-5", 5, { at: time(3) }), message("m-7", 7, { at: time(3) })])).toBe("m-7");
    // His own message, a divider, a line of other input and a sender this build does not know are no agent's message.
    expect(shown([
      message("m-5", 5, { at: time(1) }),
      message(johns, 6, { at: time(2), from: "john", delivery: delivery("in_hold") }),
      message("m-7", 7, { at: time(3), from: "other", divider: "restarted" }),
      message("m-8", 8, { at: time(4), from: "other", via: "pane" }),
      message("m-9", 9, { at: time(5), from: "observer" }),
      message("m-10", 10, { at: time(6), divider: "fresh-context" }),
    ])).toBe("m-5");
    // A message of his that was undone is not listed, and changes nothing.
    expect(shown([message("m-5", 5, { at: time(1) }), message(johns, 6, { at: time(2), from: "john", delivery: delivery("cancelled") })])).toBe("m-5");
    // An id out of C3.4's form is not sent: hera would refuse the whole message, on the direct route too.
    expect(shown([message("m-5", 5, { at: time(1) }), message("a-6", 6, { at: time(2) })])).toBeNull();
  });
});

describe("the plan's own cases", () => {
  it("whatWasCommittedIsWhatIsNamedNotWhatTheModelHoldsNow", () => {
    const drawn = new DrawnList(HANDOVER), before = chatEntries(handover.slice(0, 3), "UTC");        // m-2001, m-2002 and John's held message
    drawn.commit(before, true);
    const after = chatEntries(handover, "UTC");                      // m-2004 has joined the model; no render has committed it
    expect(newestAgentMessageId(after)).toBe("m-2004");
    expect(drawn.takeAtTap()!.shown_message_id).toBe("m-2002");      // what John had on screen
    drawn.commit(after, true);
    expect(drawn.takeAtTap()!.shown_message_id).toBe("m-2004");
  });

  it("theRecordIsACopyThatALaterChangeOfTheListCannotReach", () => {
    const drawn = new DrawnList(HANDOVER), list = chatEntries(handover.slice(0, 2), "UTC");
    drawn.commit(list, true);
    list.push(...chatEntries([handover[3]!], "UTC"));               // the array the component was handed is changed in place
    expect([drawn.takeAtTap()!.shown_message_id, drawn.count]).toEqual(["m-2002", 2]);
    expect(Object.isFrozen(drawn.takeAtTap())).toBe(true);
  });

  it("aChatNotListedGivesNoTap", () => {
    const drawn = new DrawnList(HANDOVER);
    expect(drawn.takeAtTap()).toBeNull();                            // before any commit
    drawn.commit([], false);
    expect(drawn.takeAtTap()).toBeNull();
    drawn.commit([], true);
    expect(drawn.takeAtTap()).toEqual({ chat: HANDOVER, shown_message_id: null });  // listed, and it lists no agent message: an explicit null
    drawn.commit(chatEntries(handover, "UTC"), false);               // a Positron chat whose text was forgotten while its rows still stood
    expect(drawn.takeAtTap()).toBeNull();
  });
});

describe("the record of what was drawn, what the cases above leave open", () => {
  it("the record says whether the last commit was listed, and how many entries it held", () => {
    const drawn = new DrawnList(HANDOVER);
    expect([drawn.listed, drawn.count]).toEqual([false, 0]);
    drawn.commit(chatEntries(handover, "UTC"), true);
    expect([drawn.listed, drawn.count]).toEqual([true, 4]);
    drawn.commit(chatEntries(handover.slice(0, 1), "UTC"), false);
    expect([drawn.listed, drawn.count]).toEqual([false, 1]);
    drawn.commit([], true);
    expect([drawn.listed, drawn.count]).toEqual([true, 0]);
  });

  it("a tap keeps the value of its moment, whatever is committed after it", () => {
    const drawn = new DrawnList(HANDOVER);
    drawn.commit(chatEntries(handover.slice(0, 3), "UTC"), true);
    const tap = drawn.takeAtTap()!;
    drawn.commit(chatEntries(handover, "UTC"), true);
    drawn.commit([], false);
    expect(tap.shown_message_id).toBe("m-2002");
  });

  // W7's Task 22 (the fix wave's m18 a): beside the message it names, a tap holds the chat whose list was drawn.
  it("a tap holds its chat and the one key of the wire and nothing else, and each taking gives a value of its own", () => {
    const drawn = new DrawnList(HANDOVER);
    drawn.commit(chatEntries(handover, "UTC"), true);
    const first = drawn.takeAtTap()!, second = drawn.takeAtTap()!;
    expect(Object.keys(first).sort()).toEqual(["chat", "shown_message_id"]);
    expect([first.chat, first.shown_message_id]).toEqual([HANDOVER, "m-2004"]);
    expect(second).not.toBe(first);
    expect(second).toEqual(first);
    drawn.commit([], true);
    expect(JSON.parse(JSON.stringify(drawn.takeAtTap()))).toEqual({ chat: HANDOVER, shown_message_id: null });   // the key is there, as null
  });

  // The chat is the record's own, said when the record is made, and never read off the entries: a list that drew no
  // message names its chat all the same, and a record of another chat that drew the very same entries names the other.
  it("aTapNamesTheChatOfTheRecordThatMadeIt", () => {
    const here = new DrawnList(HANDOVER), there = new DrawnList(CHAT);
    here.commit(chatEntries(handover, "UTC"), true);
    there.commit(chatEntries(handover, "UTC"), true);
    expect([here.takeAtTap()!.chat, there.takeAtTap()!.chat]).toEqual([HANDOVER, CHAT]);
    expect(there.takeAtTap()!.shown_message_id).toBe(here.takeAtTap()!.shown_message_id);
    here.commit([], true);
    expect(here.takeAtTap()).toEqual({ chat: HANDOVER, shown_message_id: null });
    // A chat that is not listed gives no tap, whichever chat it is.
    here.commit([], false);
    expect(here.takeAtTap()).toBeNull();
  });

  it("an agent message out of the field's form is not passed over for an older one", () => {
    const entries = chatEntries([message("m-5", 5, { at: time(1) }), message("m-06", 6, { at: time(2) })], "UTC");
    expect(newestAgentMessageId(entries)).toBeNull();                // what John read last has no name hera takes: none is named
    const drawn = new DrawnList(HANDOVER);
    drawn.commit(entries, true);
    expect(drawn.takeAtTap()).toEqual({ chat: HANDOVER, shown_message_id: null });
  });

  it("the name is read off the entries as they are given, in their order", () => {
    const entries = chatEntries(handover, "UTC");
    expect(newestAgentMessageId([...entries].reverse())).toBe("m-2001");
    expect(entries.map((entry) => entry.type)).toEqual(["message", "message", "message", "message"]);   // and the list given is left as it was
  });

  it("the tests' tapOf is the tap of a list that drew those messages", () => {
    expect(tapOf(handover)).toEqual({ chat: HANDOVER, shown_message_id: "m-2004" });
    expect(tapOf(handover.slice(0, 3))).toEqual({ chat: HANDOVER, shown_message_id: "m-2002" });
    // A list of no message is the handover chat's unless the test says whose it is.
    expect(tapOf([])).toEqual({ chat: HANDOVER, shown_message_id: null });
    expect(tapOf([], CHAT)).toEqual({ chat: CHAT, shown_message_id: null });
    expect(tapOf([message("m-5", 5)])).toEqual({ chat: CHAT, shown_message_id: "m-5" });
    expect(Object.isFrozen(tapOf(handover))).toBe(true);
  });

  // The fix wave's W8: the chat's model judges a move of its bottom by what a
  // tap would name. It reads that here, as a text to compare, so that the
  // name itself is read in this file alone (the scan `shown-name`), and the
  // text is no id a request could carry.
  it("the face of what a tap would name says the same message, and is no id", () => {
    const face = (ms: ChatMessage[]) => newestAgentFace(chatEntries(ms, "UTC"));
    expect([face(handover), face(handover.slice(0, 3)), face([handover[2]!]), face([])]).toEqual(["agent:m-2004", "agent:m-2002", "none", "none"]);
    for (const listed of [handover, handover.slice(0, 3), handover.slice(0, 1)]) expect(face(listed)).toBe("agent:" + String(tapOf(listed).shown_message_id));
    // What no tap names has no face either: an agent message out of the field's form is not passed over for an older one.
    expect(face([message("m-5", 5, { at: time(1) }), message("m-06", 6, { at: time(2) })])).toBe("none");
    expect([face(handover), face([])].map((text) => isAgentMessageId(text))).toEqual([false, false]);
  });
});
