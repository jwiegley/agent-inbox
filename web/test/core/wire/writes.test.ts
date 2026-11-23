// The answers of the item reads and of an item's writes (C3.1 to C3.3): the
// 202 of a held write, the hold undone, an item read whole or by its tag, the
// rows on screen, and the chat an item opens. A test under a Swift test's name
// is that test translated, from the file its block names, with the wire's own
// keys in place of the Swift properties; the others are this client's own.
// Every expected value is written out here, never made by the code under test.
import { describe, expect, it } from "vitest";
import { DecodeError } from "../../../src/core/wire/decode";
import { KNOWN, isKnown } from "../../../src/core/wire/enums";
import { decodeItem } from "../../../src/core/wire/item";
import { parseJson, parseJsonByParts } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import { decodeOpenItems } from "../../../src/core/wire/responses";
import { decodeChatOpened, decodeHoldAccepted, decodeHoldCancelled, decodeItemResponse, decodeItemsResponse } from "../../../src/core/wire/writes";
import type { ChatOpened, HoldAccepted, HoldCancelled } from "../../../src/core/wire/writes";
import { fixture } from "../../support/node";

// A wire sample as the document it spells.
function sample(name: string): JsonObject {
  return parseJson(fixture(name)) as JsonObject;
}

// A JSON text as the object it spells.
function object(text: string): JsonObject {
  return parseJson(text) as JsonObject;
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

const HOLD = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
const ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
const MESSAGE_ID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
const CHAT_MESSAGE = "5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c";

// C3.1's example of the 202, as the contracts print it.
const ACCEPTED = `{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z",
 "op": "answer", "target": "qna:2b3b5c56de32",
 "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null, "replayed": false}`;

describe("the 202 of a held write (C3.1)", () => {
  it("the202IsC31s", () => {
    const accepted: HoldAccepted = { hold_id: HOLD, due_at: "2026-11-07T22:20:08.123Z", op: "answer", target: "qna:2b3b5c56de32",
      answer_id: ANSWER_ID, message_id: null, replayed: false, receipt: null, chat_id: null };
    expect(decodeHoldAccepted(parseJson(ACCEPTED))).toEqual(accepted);
    // A replay whose hold hera keeps no longer: nothing to count down to and nothing to undo.
    expect(decodeHoldAccepted({ ...object(ACCEPTED), due_at: null, replayed: true })).toEqual({ ...accepted, due_at: null, replayed: true });
    // A 202 that says nothing of a replay is none.
    const { replayed: _replayed, ...silent } = object(ACCEPTED);
    expect(decodeHoldAccepted(silent)).toEqual(accepted);
    // An answer's 202 adds its receipt (C1.2), and a held Chat's the chat it opens (C3.3).
    const receipt = { state: "held", code: null, text: "Held", at: "2026-11-07T22:20:05.200Z" };
    expect(decodeHoldAccepted({ ...object(ACCEPTED), receipt, chat_id: "chat:c3d4e5f6-1794010000" }))
      .toEqual({ ...accepted, receipt, chat_id: "chat:c3d4e5f6-1794010000" });
    // The error names the kind and the place, and never what it met there.
    const failed = refusal(() => decodeHoldAccepted({ ...object(ACCEPTED), hold_id: 4242424242 }));
    expect([failed.kind, failed.path, failed.message]).toEqual(["typeMismatch", "hold_id", "typeMismatch at hold_id"]);
    expect(failed.message).not.toContain("4242424242");
  });

  it("aValueOutOfItsFormRefusesThe202AtItsPlace", () => {
    const at = (change: JsonObject): string => refusal(() => decodeHoldAccepted({ ...object(ACCEPTED), ...change })).message;
    expect(at({ due_at: "tomorrow at noon" })).toBe("dataCorrupted at due_at");
    expect(at({ op: null })).toBe("valueNotFound at op");
    expect(at({ target: 7 })).toBe("typeMismatch at target");
    expect(at({ answer_id: 7 })).toBe("typeMismatch at answer_id");
    expect(at({ message_id: true })).toBe("typeMismatch at message_id");
    expect(at({ replayed: "no" })).toBe("typeMismatch at replayed");
    expect(at({ receipt: { state: "held", code: null, text: "Held", at: "then" } })).toBe("dataCorrupted at receipt.at");
    expect(at({ receipt: "Held" })).toBe("typeMismatch at receipt");
    expect(at({ chat_id: 7 })).toBe("typeMismatch at chat_id");
    const { hold_id: _id, ...unnamed } = object(ACCEPTED);
    expect(refusal(() => decodeHoldAccepted(unnamed)).message).toBe("keyNotFound at hold_id");
    // An empty 202, which the client hands over as null, and a document that is no object.
    expect(refusal(() => decodeHoldAccepted(null)).message).toBe("valueNotFound");
    expect(refusal(() => decodeHoldAccepted([object(ACCEPTED)])).message).toBe("typeMismatch");
  });
});

describe("WireModelsTests.swift", () => {
  it("holdAccepted", () => {
    const h = decodeHoldAccepted(parseJson('{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "answer", "target": "qna:2b3b5c56de32", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null, "replayed": false}'));
    expect(h.op).toBe("answer");
    expect(h.replayed).toBe(false);
    expect(h.receipt).toBeNull();
  });
});

describe("WireModelsContractTests.swift", () => {
  it("theHoldResponsesKeepEveryField", () => {
    const accepted: HoldAccepted = { hold_id: HOLD, due_at: "2026-11-07T22:20:08.123Z", op: "message", target: "chat:48d63b54-1793914207",
      answer_id: null, message_id: MESSAGE_ID, replayed: true, receipt: { state: "held", code: null, text: "Held", at: "2026-11-07T22:20:05.200Z" },
      chat_id: null };
    expect(decodeHoldAccepted(parseJson(`
      {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z", "op": "message",
       "target": "chat:48d63b54-1793914207", "answer_id": null, "message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "replayed": true,
       "receipt": {"state": "held", "code": null, "text": "Held", "at": "2026-11-07T22:20:05.200Z"}}`))).toEqual(accepted);
    const cancelled: HoldCancelled = { hold_id: HOLD, state: "cancelled", op: "answer", target: "qna:2b3b5c56de32" };
    expect(decodeHoldCancelled(parseJson(
      '{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "state": "cancelled", "op": "answer", "target": "qna:2b3b5c56de32"}'))).toEqual(cancelled);
    const opened: ChatOpened = { chat_id: "chat:5e6f7a8b-1794003600", created: true };
    expect(decodeChatOpened(parseJson('{"chat_id": "chat:5e6f7a8b-1794003600", "created": true}'))).toEqual(opened);
  });

  it("theItemResponsesKeepTheirItem", () => {
    const one = decodeItemResponse({ item: sample("c17-poll") });
    expect(one).toEqual({ item: decodeItem(parseJson(fixture("c17-poll"))) });
    expect(one.item.id).toBe("qna:2b3b5c56de32");
    expect(() => decodeItemResponse({ item: { id: 7 } })).toThrow(DecodeError);
  });

  // The Swift test's lines on the items read by id; its lines on the open
  // items and on the history's page are in models.test.ts, and those on a
  // chat's messages in chat.test.ts.
  it("oneSpoiledElementLosesOnlyItself", () => {
    const elements: JsonValue[] = [sample("c17-poll"), { id: 7 }, null, 42, "text", sample("c17-positron")];
    const items = decodeItemsResponse({ items: elements });
    expect(items.items.map((item) => item !== null)).toEqual([true, false, false, false, false, true]);
    expect(items.items.map((item) => item?.id ?? null)).toEqual(["qna:2b3b5c56de32", null, null, null, null, "qna:7d0e4b1c9a2f"]);
    expect(items).toEqual({ items: decodeOpenItems({ items: elements, head: 1042 }).items });
  });
});

describe("DialogWireContractTests.swift", () => {
  it("aHeldChatsAcceptanceCarriesItsChat", () => {
    const json = '{"hold_id":"6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b","due_at":"2026-11-07T22:20:08.123Z","op":"chat","target":"qna:4e7a1c9b0d2f","answer_id":null,"message_id":"' + CHAT_MESSAGE + '","replayed":false,"receipt":{"state":"held","code":"no_then_chat","text":"No, then chat \u00b7 ingest-worker-2 \u00b7 Undo","at":null},"chat_id":"chat:c3d4e5f6-1794010000"}';
    const held = decodeHoldAccepted(parseJson(json));
    expect(held.op).toBe("chat");
    expect(isKnown(KNOWN.holdOp, held.op)).toBe(true);
    expect(held.chat_id).toBe("chat:c3d4e5f6-1794010000");
    expect(held.receipt).toEqual({ state: "held", code: "no_then_chat", text: "No, then chat \u00b7 ingest-worker-2 \u00b7 Undo", at: null });
    expect([held.message_id, held.answer_id]).toEqual([CHAT_MESSAGE, null]);
    const reply = decodeHoldAccepted(parseJson(json.replace(',"chat_id":"chat:c3d4e5f6-1794010000"', "")));
    expect(reply.chat_id).toBeNull();
  });
});

describe("the answers of the item reads (C3.2)", () => {
  it("anItemReadWholeOrByItsTagIsRefusedWholeWhenItCannotBeRead", () => {
    expect(refusal(() => decodeItemResponse({})).message).toBe("keyNotFound at item");
    expect(refusal(() => decodeItemResponse({ item: null })).message).toBe("valueNotFound at item");
    expect(refusal(() => decodeItemResponse({ item: [sample("c17-poll")] })).message).toBe("typeMismatch at item");
    expect(refusal(() => decodeItemResponse({ item: { ...sample("c17-poll"), since: "a while ago" } })).message).toBe("dataCorrupted at item.since");
    expect(refusal(() => decodeItemResponse(null)).message).toBe("valueNotFound");
    // The item is the one of the sample, context included when hera sends it.
    expect(decodeItemResponse({ item: { ...sample("c17-poll"), context: "Two paths differ." } }).item.context).toBe("Two paths differ.");
  });

  // The rows on screen are read part by part (the client hands this decoder a
  // document that was not checked whole): a number the wire does not carry and
  // a text with half of a surrogate pair cost the row they sit in and no other.
  it("aStrayValueInOneRowCostsThatRowAlone", () => {
    const stray = JSON.stringify({ ...sample("c17-poll"), seq: 1.5 });
    const torn = JSON.stringify({ ...sample("c17-positron"), ask: "cut \ud83d" });
    const text = '{"items": [' + stray + ", " + fixture("c17-poll") + ", " + torn + ", " + fixture("c17-positron") + "]}";
    // Read whole, the same document is refused whole.
    expect(() => parseJson(text)).toThrow(DecodeError);
    const read = decodeItemsResponse(parseJsonByParts(text));
    expect(read.items.map((item) => item?.id ?? null)).toEqual([null, "qna:2b3b5c56de32", null, "qna:7d0e4b1c9a2f"]);
    // The list itself must be one: nothing is kept of an answer without it.
    expect(refusal(() => decodeItemsResponse({ items: sample("c17-poll") })).message).toBe("typeMismatch at items");
    expect(refusal(() => decodeItemsResponse({})).message).toBe("keyNotFound at items");
    expect(decodeItemsResponse({ items: [] })).toEqual({ items: [] });
  });

  it("theHoldUndoneAndTheChatOpenedNeedEveryKey", () => {
    const cancelled = object('{"hold_id": "' + HOLD + '", "state": "cancelled", "op": "answer", "target": "qna:2b3b5c56de32"}');
    for (const key of ["hold_id", "state", "op", "target"]) {
      const { [key]: _gone, ...rest } = cancelled;
      expect(refusal(() => decodeHoldCancelled(rest)).message, key).toBe("keyNotFound at " + key);
      expect(refusal(() => decodeHoldCancelled({ ...cancelled, [key]: 7 })).message, key).toBe("typeMismatch at " + key);
    }
    // A state or an op of a newer gateway is kept as it came.
    expect(decodeHoldCancelled({ ...cancelled, state: "withdrawn", op: "snooze" })).toEqual({ ...cancelled, state: "withdrawn", op: "snooze" });
    expect(refusal(() => decodeChatOpened({ chat_id: "chat:5e6f7a8b-1794003600" })).message).toBe("keyNotFound at created");
    expect(refusal(() => decodeChatOpened({ chat_id: null, created: false })).message).toBe("valueNotFound at chat_id");
    expect(refusal(() => decodeChatOpened({ chat_id: "chat:5e6f7a8b-1794003600", created: 1 })).message).toBe("typeMismatch at created");
    expect(decodeChatOpened({ chat_id: "chat:5e6f7a8b-1794003600", created: false })).toEqual({ chat_id: "chat:5e6f7a8b-1794003600", created: false });
  });
});
