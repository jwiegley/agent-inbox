// A page of a chat's messages as hera serves it (C3.2): every field of every
// message kept, a message that cannot be read lost alone, and a page that is
// no page refused without a word of what it held. Every expected value is
// written out here, never made by the code under test.
import { describe, expect, it } from "vitest";
import { decodeMessagesPage } from "../../../src/core/wire/chat";
import type { MessagesPage } from "../../../src/core/wire/chat";
import { DecodeError } from "../../../src/core/wire/decode";
import type { ChatMessage } from "../../../src/core/wire/events";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import { fixture } from "../../support/node";

// The sample's document, and its messages as they came.
function sample(): { messages: JsonObject[]; more: boolean } {
  return parseJson(fixture("chat-messages")) as { messages: JsonObject[]; more: boolean };
}

// The DecodeError a reading fails with; anything else fails the test.
function refusal(read: () => unknown): DecodeError {
  try {
    read();
  } catch (error) {
    if (error instanceof DecodeError) return error;
    throw error;
  }
  throw new Error("it was read");
}

// The ids of a page's messages in its order, null for a place that was not read.
function ids(page: MessagesPage): (string | null)[] {
  return page.messages.map((message) => message?.message_id ?? null);
}

// The sample's fourteen, of three chats, in the sample's order.
const FOURTEEN = [
  "m-1000", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "m-996", "m-999", "7d3e9c1a-5b2f-4e8d-9a6c-1f2e3d4c5b6a", "m-995",
  "m-1007", "6c7d8e9f-0a1b-4c2d-9e3f-4a5b6c7d8e9f", "m-1009", "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e",
  "m-2001", "m-2002", "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", "m-2004",
];

describe("a page of messages (C3.2)", () => {
  it("aPageOfMessagesKeepsEveryFieldAndLosesOnlyWhatItCannotRead", () => {
    const page = decodeMessagesPage(parseJson(fixture("chat-messages")));
    expect(page.messages.length).toBe(14);
    expect(page.more).toBe(false);
    expect(ids(page)).toEqual(FOURTEEN);
    // An agent's message, with the question it ends on.
    const first: ChatMessage = { chat_id: "chat:48d63b54-1793914207", message_id: "m-1000", seq: 1000, rev: 1, from: "agent", via: null,
      device_id: null, at: "2026-11-07T22:29:50.000Z",
      text: "Done: day segments in JSONL. Shall I also migrate the 2025 archive now? It takes about forty minutes.", format: "markdown",
      ask: "Shall I also migrate the 2025 archive now?", binding: "9a8b7c6d5e4f3a2b1c0d9e8f", divider: null, after_other_input: false,
      delivery: null, withheld: false };
    expect(page.messages[0]).toEqual(first);
    // John's own, held unsent, with the line hera composed and Send again offered.
    const held: ChatMessage = { chat_id: "chat:e6f7a8b9-1794060000", message_id: "8e9f0a1b-2c3d-4e4f-9a5b-6c7d8e9f0a1b", seq: 2003, rev: 1,
      from: "john", via: "app", device_id: "7c1e2b9a40d3", at: "2026-11-07T22:05:02.000Z", text: "Migrate tonight.", format: "plain", ask: null,
      binding: "1f2e3d4c5b6a79880a1b2c3d", divider: null, after_other_input: false,
      delivery: { state: "held_unsent", wait: null, line: "Held: nothing sent", hold_id: null, due_at: null, saved_at: "2026-11-07T22:05:05.000Z",
        sent_at: null, replied_at: null, resend: true },
      withheld: false };
    expect(page.messages[12]).toEqual(held);
    expect([page.messages[12]?.delivery?.resend, page.messages[12]?.delivery?.line]).toEqual([true, "Held: nothing sent"]);
    // A divider, which has no text and is nobody's message.
    expect(page.messages[8]).toEqual({ chat_id: "chat:0a1b2c3d-1794000000", message_id: "m-1009", seq: 1009, rev: 1, from: "other", via: null,
      device_id: null, at: "2026-11-07T22:10:00.000Z", text: null, format: "plain", ask: null, binding: null, divider: "restarted",
      after_other_input: false, delivery: null, withheld: false });

    // One element that is no message: its place is null, and the thirteen others read.
    const withSeven = sample();
    const cut: JsonValue[] = [...withSeven.messages];
    cut[5] = 7;
    const thirteen = decodeMessagesPage({ messages: cut, more: true });
    expect(ids(thirteen)).toEqual([...FOURTEEN.slice(0, 5), null, ...FOURTEEN.slice(6)]);
    expect(thirteen.messages.filter((message) => message !== null).length).toBe(13);
    expect(thirteen.more).toBe(true);
    expect(thirteen.messages[0]).toEqual(first);

    // A value the wire does not carry costs the message it sits in and no
    // other (C0.2): a text cut through a surrogate pair, a seq that is no
    // whole number. The page is read part by part, so each is met here.
    const torn: JsonValue[] = [...sample().messages];
    torn[0] = { ...sample().messages[0], text: "cut \ud83d" };
    torn[13] = { ...sample().messages[13], seq: 1.5 };
    const twelve = decodeMessagesPage({ messages: torn, more: false });
    expect(ids(twelve)).toEqual([null, ...FOURTEEN.slice(1, 13), null]);
    expect(twelve.messages[12]).toEqual(held);

    // A page with no message is a page.
    expect(decodeMessagesPage({ messages: [], more: false })).toEqual({ messages: [], more: false });

    // A `more` that is no boolean refuses the page, and the error holds no text of a message.
    const notBoolean = refusal(() => decodeMessagesPage({ messages: sample().messages, more: "Migrate tonight." }));
    expect([notBoolean.kind, notBoolean.path, notBoolean.message]).toEqual(["typeMismatch", "more", "typeMismatch at more"]);
  });

  // An error names the place and never the value: a Positron chat's messages
  // come by this call alone (C1.6), and no log may hold a word of them.
  it("aPageThatIsNoPageIsRefusedWithoutAWordOfItsMessages", () => {
    const messages = sample().messages;
    for (const more of [0, 1, "false", [], {}]) expect(refusal(() => decodeMessagesPage({ messages, more })).message, JSON.stringify(more)).toBe("typeMismatch at more");
    expect(refusal(() => decodeMessagesPage({ messages, more: null })).message).toBe("valueNotFound at more");
    expect(refusal(() => decodeMessagesPage({ messages })).message).toBe("keyNotFound at more");
    expect(refusal(() => decodeMessagesPage({ more: false })).message).toBe("keyNotFound at messages");
    expect(refusal(() => decodeMessagesPage({ messages: "Migrate tonight.", more: false })).message).toBe("typeMismatch at messages");
    expect(refusal(() => decodeMessagesPage({ messages: messages[12] ?? null, more: false })).message).toBe("typeMismatch at messages");
    expect(refusal(() => decodeMessagesPage(["Migrate tonight."])).message).toBe("typeMismatch");
    expect(refusal(() => decodeMessagesPage(null)).message).toBe("valueNotFound");
    // The page's own place in a larger document heads the path.
    expect(refusal(() => decodeMessagesPage({ messages, more: 1 }, "page")).message).toBe("typeMismatch at page.more");
  });
});

describe("WireModelsContractTests.swift", () => {
  // The Swift test's lines on a page of messages; its lines on the open items
  // and the items read by id are in models.test.ts and writes.test.ts. The
  // message is that file's sample, each field with a value no other shares.
  it("oneSpoiledElementLosesOnlyItself", () => {
    const messageJson = `
{"chat_id": "chat:48d63b54-1793914207", "message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "seq": 1046, "rev": 2,
 "from": "john", "via": "app", "device_id": "7c1e2b9a40d3", "at": "2026-11-07T22:20:05.000Z",
 "text": "Append speed most, size least. Keep it greppable.", "format": "plain", "ask": "Which first?",
 "binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "divider": null, "after_other_input": true, "delivery":
 {"state": "sent", "wait": "reply", "line": "Sent 14:20:05", "hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
  "due_at": "2026-11-07T22:20:08.123Z", "saved_at": "2026-11-07T22:20:08.200Z", "sent_at": "2026-11-07T22:20:09.000Z",
  "replied_at": "2026-11-07T22:21:00.000Z", "resend": true},
 "withheld": false}
`;
    const message: ChatMessage = { chat_id: "chat:48d63b54-1793914207", message_id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", seq: 1046, rev: 2,
      from: "john", via: "app", device_id: "7c1e2b9a40d3", at: "2026-11-07T22:20:05.000Z",
      text: "Append speed most, size least. Keep it greppable.", format: "plain", ask: "Which first?", binding: "9a8b7c6d5e4f3a2b1c0d9e8f",
      divider: null, after_other_input: true,
      delivery: { state: "sent", wait: "reply", line: "Sent 14:20:05", hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
        due_at: "2026-11-07T22:20:08.123Z", saved_at: "2026-11-07T22:20:08.200Z", sent_at: "2026-11-07T22:20:09.000Z",
        replied_at: "2026-11-07T22:21:00.000Z", resend: true },
      withheld: false };
    const page = decodeMessagesPage({ messages: [parseJson(messageJson), { chat_id: 5 }], more: true });
    expect([page.messages.map((one) => one?.seq ?? null), page.more]).toEqual([[1046, null], true]);
    expect(page).toEqual({ messages: [message, null], more: true });
  });
});
