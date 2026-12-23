// The item reads and an item's writes as the endpoints build them (C3.1 to
// C3.3, CC-16's presence), and the five chat calls (C3.2's page of messages,
// C3.4): what goes to hera, byte for byte, under which key, with which
// journal id, and how the answer is read. The fleet's six calls have their
// own cases in fleetEndpoints.test.ts and, here, their rows in the Swift's
// table of every call. The history's read and the decision's undo (C3.2,
// C3.4) have a block of their own and their rows in that table, and so have
// the router review's read and its approval (C3.2, C3.5), and web push's
// four calls (C7.10). No test reaches a network: where a call is made, fetch
// is the scripted stand-in.
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../../src/core/canonical";
import { encodeQuery } from "../../../src/core/crypto/query";
import { GatewayClient, GatewayError } from "../../../src/core/net/client";
import * as endpoints from "../../../src/core/net/endpoints";
import {
  IDS_LIMIT, MESSAGES_LIMIT, answer, answerBody, approveRouter, cancelHold, chatDone, chatMessages, deletePushSubscription, drop, fleet, heldChat,
  heldChatBody, history, markRead, markReadBatch, more, openChat, openItems, pair, pane, postMessage, presence, pushState, pushTest, putPushSubscription,
  readItem, readItemByTag, readItems, redeliver, reply, replyBody, resendMessage, routerReview, sessionDetail, sessionsRead, startChat, stewardDetail, stream, sync,
  typeDigest, undoDecision,
} from "../../../src/core/net/endpoints";
import type { AnswerBody, Endpoint, MessageBody, ResendBody } from "../../../src/core/net/endpoints";
import { DecodeError } from "../../../src/core/wire/decode";
import { utf8 } from "../../../src/core/wire/hex";
import { decodeHistory } from "../../../src/core/wire/history";
import { isAgentMessageId, isUuid } from "../../../src/core/wire/ids";
import { decodeItem } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import { TestClock } from "../../support/clock";
import { GENERATOR_B64URL, scalarOneKey } from "../../support/keys";
import { fixture } from "../../support/node";
import { ORIGIN, ScriptedFetch } from "../../support/scriptedFetch";

const text = (e: Endpoint<unknown>): string => new TextDecoder().decode(canonicalBytes(e.body));
const D = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a";

const POLL = "qna:2b3b5c56de32";
const STQ = "stq:ingest-steward:ingest-2";
const CHAT = "chat:48d63b54-1793914207";
const HOLD = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b";
const ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
const REPLY_ID = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f";
const CHAT_ID = "5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c";
// The id a write that is no answer and no message is built under here (C3.1's `write_id`), where a test pins it.
const W = "9b2d6f4e-1a3c-4e5f-8a7b-6c5d4e3f2a1b";

// Vector S1's body (C12; C3.3 prints the same), 250 bytes.
const S1_BODY = '{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"' + D + '","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}';
const s1: AnswerBody = { answer_id: ANSWER_ID, choice: "1", condition: null, display_digest: D, given_at: "2026-11-07T22:20:05.123Z", hold_ms: 3000,
  outbox: false, path: "screen" };

// An endpoint on one line: method, path and query as sent, the body's canonical JSON, the key, and its journal entry.
function shape(e: Endpoint<unknown>): string {
  const query = encodeQuery(e.query);
  const body = e.body === null ? "" : " " + text(e);
  const journal = e.journal === null ? "" : " journal " + e.journal.kind + " " + e.journal.id;
  return e.method + " " + e.path + (query === "" ? "" : "?" + query) + body + " " + e.signWith + journal;
}

// The RangeError a call is refused with before it is built; anything else fails the test.
function outOfForm(build: () => unknown): RangeError {
  try {
    build();
  } catch (error) {
    if (error instanceof RangeError) return error;
    throw error;
  }
  throw new Error("it was built");
}

describe("the item reads and an item's writes (C3.2, C3.3)", () => {
  it("theAnswerCallIsVectorS1", () => {
    const body: AnswerBody = { answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", choice: "1", condition: null, display_digest: D,
      given_at: "2026-11-07T22:20:05.123Z", hold_ms: 3000, outbox: false, path: "screen" };
    const e = answer("qna:2b3b5c56de32", body, body.answer_id);
    expect([e.method, e.path, e.signWith, e.query]).toEqual(["POST", "/v1/items/qna:2b3b5c56de32/answer", "sig", []]);
    expect(e.journal).toEqual({ id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", kind: "answer" });
    expect(text(e)).toBe('{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"' + D + '","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}');
  });

  it("theItemReadsAreC32s", () => {
    expect([readItem("stq:nix-steward:nix-4").method, readItem("stq:nix-steward:nix-4").path]).toEqual(["GET", "/v1/items/stq:nix-steward:nix-4"]);
    expect(encodeQuery(readItems(["qna:2b3b5c56de32", "stq:nix-steward:nix-4"]).query)).toBe("ids=qna:2b3b5c56de32,stq:nix-steward:nix-4");
    expect(encodeQuery(readItemByTag("4eb450bb3e22b520").query)).toBe("tag=4eb450bb3e22b520");
    expect(() => readItems([])).toThrow(RangeError);
    expect(() => readItems(Array.from({ length: 51 }, (_, i) => "qna:" + String(i).padStart(12, "0")))).toThrow(RangeError);
    for (const bad of ["../x", "qna:2B3B5C56DE32", "Shall I pin nixpkgs?", ""]) expect(() => readItem(bad), bad).toThrow(RangeError);
    expect(() => readItemByTag("4EB450BB3E22B520")).toThrow(RangeError);
  });

  it("theOtherWritesAreC33sEveryKeyPresent", () => {
    const M = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f";
    expect(text(reply("qna:2b3b5c56de32", { message_id: M, text: "Rename the columns only.", display_digest: D, hold_ms: 3000 }, M)))
      .toBe('{"display_digest":"' + D + '","hold_ms":3000,"message_id":"' + M + '","text":"Rename the columns only."}');
    expect(text(heldChat("qna:2b3b5c56de32", { message_id: M, display_digest: D, text: null, as_command: false, hold_ms: 0 }, M)))
      .toBe('{"as_command":false,"display_digest":"' + D + '","hold_ms":0,"message_id":"' + M + '","text":null}');
    expect(reply("qna:2b3b5c56de32", { message_id: M, text: "x", display_digest: D, hold_ms: 0 }, M).journal).toEqual({ id: M, kind: "message" });
    // Each of the writes below names its own `write_id` (C3.1; W7's Task 8), the last key of its body: a chat opened
    // without a hold among them since W7's Task 50, whose body holds that key alone.
    expect(text(openChat("stq:nix-steward:nix-4", W))).toBe('{"write_id":"' + W + '"}');
    expect(text(more("stq:nix-steward:nix-4", 3000, W))).toBe('{"hold_ms":3000,"write_id":"' + W + '"}');
    expect(text(drop("stq:nix-steward:nix-4", D, 3000, W))).toBe('{"confirmed":true,"display_digest":"' + D + '","hold_ms":3000,"write_id":"' + W + '"}');
    expect(text(markRead("qna:2b3b5c56de32", true, "noise", 3000, W))).toBe('{"hold_ms":3000,"read":true,"reason":"noise","write_id":"' + W + '"}');
    expect(text(markRead("qna:2b3b5c56de32", false, null, 3000, W))).toBe('{"hold_ms":3000,"read":false,"reason":null,"write_id":"' + W + '"}');
    expect(text(markReadBatch(["page:" + "a".repeat(32)], 3000, W))).toBe('{"hold_ms":3000,"ids":["page:' + "a".repeat(32) + '"],"write_id":"' + W + '"}');
    // An Undo sends no body: its id is its query's.
    const undo = cancelHold("6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", W);
    expect([undo.method, undo.path, undo.body, encodeQuery(undo.query)])
      .toEqual(["DELETE", "/v1/holds/6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", null, "write_id=" + W]);
    expect(text(presence({ foreground: false, touched_at: null }))).toBe('{"foreground":false,"touched_at":null}');
    expect(presence({ foreground: true, touched_at: "2026-11-07T22:20:05.000Z" }).decode(null)).toBeNull();
  });

  // The coordinator's ruling on the digest's name: a body that carries the
  // digest is built here, from the digest handed in beside what else it says,
  // so that the flow and the outbox never spell the wire's key.
  it("aBodyThatCarriesTheDigestIsBuiltFromTheDigestHandedIn", () => {
    expect(answerBody({ answer_id: ANSWER_ID, choice: "1", condition: null, given_at: "2026-11-07T22:20:05.123Z", hold_ms: 3000, outbox: false,
      path: "screen" }, D)).toEqual(s1);
    expect(replyBody({ message_id: REPLY_ID, text: "Rename the columns only.", hold_ms: 3000 }, D))
      .toEqual({ message_id: REPLY_ID, text: "Rename the columns only.", display_digest: D, hold_ms: 3000 });
    expect(heldChatBody({ message_id: CHAT_ID, text: null, as_command: false, hold_ms: 0 }, D))
      .toEqual({ message_id: CHAT_ID, display_digest: D, text: null, as_command: false, hold_ms: 0 });
    // A body holds the keys its call names and no other, whatever else the object it was built from held.
    const wide = { answer_id: ANSWER_ID, choice: "1", condition: null, given_at: "2026-11-07T22:20:05.123Z", hold_ms: 3000, outbox: false,
      path: "screen" as const, title: "pos-train" };
    expect(text(answer(POLL, answerBody(wide, D), ANSWER_ID))).toBe(S1_BODY);
  });

  it("anIdOutOfFormReachesNoTarget", () => {
    const M = REPLY_ID;
    const bad = ["../x", "qna:2B3B5C56DE32", "Shall I pin nixpkgs?", "", POLL + "/answer", POLL + "?x=1", POLL + "\n", "%71na:2b3b5c56de32"];
    for (const id of bad) {
      const calls: (() => unknown)[] = [
        () => readItem(id), () => readItems([POLL, id]), () => answer(id, s1, ANSWER_ID),
        () => reply(id, { message_id: M, text: "x", display_digest: D, hold_ms: 0 }, M),
        () => heldChat(id, { message_id: M, display_digest: D, text: null, as_command: false, hold_ms: 0 }, M),
        () => openChat(id), () => more(id, 0), () => drop(id, D, 0), () => markRead(id, true, "read", 0),
      ];
      for (const [index, call] of calls.entries()) {
        const error = outOfForm(call);
        // The error says what was out of form and holds nothing of it.
        if (id !== "") expect(error.message, String(index)).not.toContain(id);
        expect(error.message, String(index)).toMatch(/^an? [a-z ]+ out of form$/);
      }
    }
    for (const id of ["", "6F1C0A3E-2B4D-4E5F-8A9B-0C1D2E3F4A5B", HOLD + "/x", "6f1c0a3e-2b4d-1e5f-8a9b-0c1d2e3f4a5b", POLL])
      expect(outOfForm(() => cancelHold(id)).message, id).toBe("a hold id out of form");
    for (const tag of ["", "4EB450BB3E22B520", "4eb450bb3e22b52", "4eb450bb3e22b5200", "4eb450bb3e22b520&state=open", POLL])
      expect(outOfForm(() => readItemByTag(tag)).message, tag).toBe("a tag out of form");
    // Every family of C0.5 goes into a path as it is.
    for (const id of [POLL, CHAT, "stq:nix-steward:nix-4", "page:" + "a".repeat(32), "ask:" + ANSWER_ID, "menu:48d63b54-1793914207", "pipe:scanner-silent:1"])
      expect(readItem(id).path).toBe("/v1/items/" + id);
  });

  it("theRowsOnScreenAreAtMostFiftyAndABatchAtMostTwoHundred", () => {
    const ids = (count: number): string[] => Array.from({ length: count }, (_, i) => "page:" + String(i).padStart(32, "0"));
    expect(IDS_LIMIT).toBe(50);
    expect(readItems(ids(50)).query).toEqual([["ids", ids(50).join(",")]]);
    expect(outOfForm(() => readItems(ids(51))).message).toBe("1 to 50 ids are read at once");
    expect(outOfForm(() => readItems([])).message).toBe("1 to 50 ids are read at once");
    const batch = markReadBatch(ids(200), 3000, W);
    expect([batch.method, batch.path, batch.query, batch.journal]).toEqual(["POST", "/v1/items/read", [], { id: W, kind: "write" }]);
    expect(batch.body).toEqual({ hold_ms: 3000, ids: ids(200), write_id: W });
    expect(outOfForm(() => markReadBatch(ids(201), 3000)).message).toBe("at most 200 ids are marked read at once");
  });

  it("eachCallReadsItsOwnAnswer", () => {
    const accepted = parseJson('{"hold_id": "' + HOLD + '", "due_at": "2026-11-07T22:20:08.123Z", "op": "answer", "target": "' + POLL
      + '", "answer_id": "' + ANSWER_ID + '", "message_id": null, "replayed": false}');
    const held = { hold_id: HOLD, due_at: "2026-11-07T22:20:08.123Z", op: "answer", target: POLL, answer_id: ANSWER_ID, message_id: null,
      replayed: false, receipt: null, chat_id: null };
    const writes = [answer(POLL, s1, ANSWER_ID), reply(POLL, { message_id: REPLY_ID, text: "x", display_digest: D, hold_ms: 0 }, REPLY_ID),
      heldChat(POLL, { message_id: CHAT_ID, display_digest: D, text: null, as_command: false, hold_ms: 0 }, CHAT_ID), more(STQ, 0), drop(STQ, D, 0),
      markRead(POLL, true, "read", 0), markReadBatch([], 0)];
    for (const write of writes) {
      expect(write.decode(accepted), write.path).toEqual(held);
      expect([write.method, write.signWith, write.query, write.byParts], write.path).toEqual(["POST", "sig", [], undefined]);
    }
    expect(cancelHold(HOLD).decode(parseJson('{"hold_id": "' + HOLD + '", "state": "cancelled", "op": "answer", "target": "' + POLL + '"}')))
      .toEqual({ hold_id: HOLD, state: "cancelled", op: "answer", target: POLL });
    expect(openChat(STQ).decode({ chat_id: "chat:5e6f7a8b-1794003600", created: true })).toEqual({ chat_id: "chat:5e6f7a8b-1794003600", created: true });
    expect(redeliver("pipe:not-delivered:3", "redeliver").decode({ item_id: POLL, state: "delivering" })).toEqual({ item_id: POLL, state: "delivering" });
    expect(redeliver("pipe:not-delivered:3", "reanswer").decode({ item_id: POLL, state: "open" })).toEqual({ item_id: POLL, state: "open" });
    expect(() => redeliver("pipe:not-delivered:3", "reanswer").decode({ item_id: POLL })).toThrow(DecodeError);
    const poll = decodeItem(parseJson(fixture("c17-poll")));
    expect(readItem(POLL).decode({ item: parseJson(fixture("c17-poll")) })).toEqual({ item: poll });
    expect(readItemByTag("4eb450bb3e22b520").decode({ item: parseJson(fixture("c17-poll")) })).toEqual({ item: poll });
    expect(readItems([POLL]).decode({ items: [parseJson(fixture("c17-poll")), { id: 7 }] })).toEqual({ items: [poll, null] });
    // The rows on screen are read part by part, so that one row costs no other; an item read alone is checked whole.
    expect([readItems([POLL]).byParts, readItem(POLL).byParts, readItemByTag("4eb450bb3e22b520").byParts]).toEqual([true, undefined, undefined]);
    // An answer, a Reply and a held Chat sign under an answer's or a message's id; More, Drop, a mark, an Undo and, since W7's
    // Task 50, a chat opened without a hold each under a write's (C3.1; W7's Task 8); presence and the reads under none.
    const WRITE = { id: W, kind: "write" };
    expect([more(STQ, 0, W).journal, drop(STQ, D, 0, W).journal, markRead(POLL, true, "read", 0, W).journal, openChat(STQ, W).journal,
      cancelHold(HOLD, W).journal, presence({ foreground: false, touched_at: null }).journal, readItem(POLL).journal, readItems([POLL]).journal,
      readItemByTag("4eb450bb3e22b520").journal]).toEqual([WRITE, WRITE, WRITE, WRITE, WRITE, null, null, null, null]);
  });

  it("aTornRowOfTheRowsOnScreenCostsTheCallNothingElse", async () => {
    const f = new ScriptedFetch(), clock = new TestClock();
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout });
    const torn = JSON.stringify({ ...(parseJson(fixture("c17-positron")) as object), ask: "cut \ud83d" });
    const answerText = '{"items": [' + torn + ", " + fixture("c17-poll") + "]}";
    f.on("GET", "/v1/items", { status: 200, text: answerText });
    expect((await client.call(readItems(["qna:7d0e4b1c9a2f", POLL]))).items.map((item) => item?.id ?? null)).toEqual([null, POLL]);
    expect(f.requests[0]?.query).toBe("ids=qna:7d0e4b1c9a2f," + POLL);
    // The same value in an item read alone refuses that answer, as any 2xx that cannot be read.
    f.on("GET", "/v1/items/" + POLL, { status: 200, text: '{"item": ' + torn + "}" });
    const failed: unknown = await client.call(readItem(POLL)).then(() => null, (error: unknown) => error);
    expect(failed instanceof GatewayError && failed.kind).toBe("decoding");
  });
});

describe("the five chat calls (C3.2, C3.4)", () => {
  // The handover chat of the sample `chat-messages`, a message's id and a Send
  // again's, which the tests of this block name where the file's other blocks
  // name the chat of `ingest-worker-3`.
  const CHAT = "chat:e6f7a8b9-1794060000";
  const M = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
  const R = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f";
  const PAGE = "page:" + "a".repeat(32);

  // Review Focus 2 (7.7 point 5): hera reads a missing key as an old build's
  // and names its own newest message, which may be one that came after the tap.
  it("theKeyIsSentAsNullNeverLeftOut", () => {
    const none: MessageBody = { message_id: M, text: "Append speed most.", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: null, park: false };
    expect(text(postMessage(CHAT, none, M))).toBe('{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"' + M + '","park":false,"shown_message_id":null,"text":"Append speed most."}');
    expect(text(postMessage(CHAT, { ...none, shown_message_id: "m-2004" }, M))).toContain('"shown_message_id":"m-2004"');
    expect(text(resendMessage(CHAT, M, { resend_id: R, hold_ms: 3000, shown_message_id: null }, R))).toBe('{"hold_ms":3000,"resend_id":"' + R + '","shown_message_id":null}');
    for (const e of [postMessage(CHAT, none, M), resendMessage(CHAT, M, { resend_id: R, hold_ms: 0, shown_message_id: null }, R)])
      expect(Object.keys(e.body as object)).toContain("shown_message_id");
  });

  it("theChatCallsAreC34s", () => {
    const post = postMessage(CHAT, { message_id: M, text: "x", as_command: true, confirm: "pause", hold_ms: 0, shown_message_id: "m-2004", park: false }, M);
    expect([post.method, post.path, post.signWith, post.journal]).toEqual(["POST", "/v1/chats/" + CHAT + "/messages", "sig", { id: M, kind: "message" }]);
    const again = resendMessage(CHAT, M, { resend_id: R, hold_ms: 3000, shown_message_id: "m-2004" }, R);
    expect([again.path, again.journal]).toEqual(["/v1/chats/" + CHAT + "/messages/" + M + "/resend", { id: R, kind: "message" }]);
    expect([chatDone(CHAT, 3000, W).path, text(chatDone(CHAT, 3000, W))]).toEqual(["/v1/chats/" + CHAT + "/done", '{"hold_ms":3000,"write_id":"' + W + '"}']);
    expect([startChat("7e8f9a0b-1794020000", W).path, text(startChat("7e8f9a0b-1794020000", W)), startChat("7e8f9a0b-1794020000", W).journal])
      .toEqual(["/v1/chats", '{"session":"7e8f9a0b-1794020000","write_id":"' + W + '"}', { id: W, kind: "write" }]);
    expect(encodeQuery(chatMessages(CHAT, null).query)).toBe("limit=200");
    expect(encodeQuery(chatMessages(CHAT, 995, 50).query)).toBe("before=995&limit=50");
    expect(chatMessages(CHAT, null).body).toBeNull();
  });

  it("nothingOutOfFormReachesAChatCall", () => {
    const body = { message_id: M, text: "x", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null, park: false };
    for (const bad of ["qna:2b3b5c56de32", "chat:../x", "archive-migrate", ""]) expect(() => postMessage(bad, body, M), bad).toThrow(RangeError);
    for (const bad of ["m-0", "M-2004", "m-2004 ", "2004", M, "Shall I migrate it tonight?"])
      expect(() => postMessage(CHAT, { ...body, shown_message_id: bad }, M), bad).toThrow(RangeError);
    expect(() => resendMessage(CHAT, "m-2004", { resend_id: R, hold_ms: 0, shown_message_id: null }, R)).toThrow(RangeError);   // only John's own message is sent again
    expect(() => startChat("ares pipeline")).toThrow(RangeError);
  });

  // Each of the four calls of a chat takes a chat: id and no other family of
  // C0.5: an item of kind chat whose id is a page's has no chat call (hera
  // takes Mark read on it, C3.3). The error says what was out of form and
  // holds nothing of it, as an item call's does.
  it("everyCallOfAChatRefusesWhatIsNoChatsIdAndItsErrorHoldsNothingOfIt", () => {
    const body: MessageBody = { message_id: M, text: "x", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null, park: false };
    const again: ResendBody = { resend_id: R, hold_ms: 0, shown_message_id: null };
    for (const id of [PAGE, "qna:2b3b5c56de32", "menu:e6f7a8b9-1794060000", "chat:../x", "chat:E6F7A8B9-1794060000", CHAT + "/done", CHAT + "?x=1", CHAT + "\n",
      "archive-migrate", ""]) {
      const calls: (() => unknown)[] = [() => chatMessages(id, null), () => postMessage(id, body, M), () => resendMessage(id, M, again, R),
        () => chatDone(id, 0)];
      for (const [index, call] of calls.entries()) expect(outOfForm(call).message, index + " " + id).toBe("a chat id out of form");
    }
    for (const id of ["ares pipeline", "ares-pipeline", CHAT, "7E8F9A0B-1794020000", "7e8f9a0b-1794020000/x", ""])
      expect(outOfForm(() => startChat(id)).message, id).toBe("a session id out of form");
    for (const id of ["m-2004", "", M + "/resend", "4C2F9A1E-8B3D-4F6A-9C1E-2D3F4A5B6C7D", "4c2f9a1e-8b3d-1f6a-9c1e-2d3f4a5b6c7d"])
      expect(outOfForm(() => resendMessage(CHAT, id, again, R)).message, id).toBe("a message id out of form");
    for (const shown of ["m-0", "M-2004", "m-2004 ", "m-2004\n", "2004", "", M, "Shall I migrate it tonight?"]) {
      expect(outOfForm(() => postMessage(CHAT, { ...body, shown_message_id: shown }, M)).message, shown).toBe("a shown message id out of form");
      expect(outOfForm(() => resendMessage(CHAT, M, { ...again, shown_message_id: shown }, R)).message, shown).toBe("a shown message id out of form");
    }
  });

  // 7.7 point 5 at run time: the types forbid a body without the key
  // (test/types/messageBody.typetest.ts), and a body that reaches a call
  // without it all the same, as a record read back from a store might, builds
  // no call. It is never sent without the key, and never with a null that no
  // tap gave it.
  it("aBodyThatLostTheKeyBuildsNoCall", () => {
    const { shown_message_id: _shown, ...lost } = { message_id: M, text: "x", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null, park: false };
    expect(outOfForm(() => postMessage(CHAT, lost as unknown as MessageBody, M)).message).toBe("a shown message id out of form");
    expect(outOfForm(() => resendMessage(CHAT, M, { resend_id: R, hold_ms: 0 } as unknown as ResendBody, R)).message).toBe("a shown message id out of form");
    // Nor does a value that only spells an id once it is made a string.
    expect(outOfForm(() => postMessage(CHAT, { ...lost, shown_message_id: ["m-2004"] } as unknown as MessageBody, M)).message)
      .toBe("a shown message id out of form");
  });

  // A body holds the keys its call names and no other, whatever else the object handed in holds.
  it("aChatBodyHoldsTheKeysItsCallNamesAndNoOther", () => {
    const wide = { message_id: M, text: "Yes", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: "m-2004", park: false, title: "archive-migrate" };
    expect(text(postMessage(CHAT, wide, M))).toBe('{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"' + M + '","park":false,"shown_message_id":"m-2004","text":"Yes"}');
    const wideAgain = { resend_id: R, hold_ms: 3000, shown_message_id: "m-2004", text: "Yes" };
    expect(text(resendMessage(CHAT, M, wideAgain, R)))
      .toBe('{"hold_ms":3000,"resend_id":"' + R + '","shown_message_id":"m-2004"}');
  });

  it("eachChatCallReadsItsOwnAnswer", () => {
    const accepted = parseJson('{"hold_id": "' + HOLD + '", "due_at": "2026-11-07T22:20:08.123Z", "op": "message", "target": "' + CHAT
      + '", "answer_id": null, "message_id": "' + M + '", "replayed": false}');
    const held = { hold_id: HOLD, due_at: "2026-11-07T22:20:08.123Z", op: "message", target: CHAT, answer_id: null, message_id: M, replayed: false,
      receipt: null, chat_id: null };
    const writes = [postMessage(CHAT, { message_id: M, text: "x", as_command: false, confirm: null, hold_ms: 0, shown_message_id: null, park: false }, M),
      resendMessage(CHAT, M, { resend_id: R, hold_ms: 0, shown_message_id: null }, R), chatDone(CHAT, 0)];
    for (const write of writes) {
      expect(write.decode(accepted), write.path).toEqual(held);
      expect([write.method, write.signWith, write.query, write.byParts], write.path).toEqual(["POST", "sig", [], undefined]);
    }
    const opened = startChat("7e8f9a0b-1794020000", W);
    expect([opened.method, opened.signWith, opened.query, opened.byParts]).toEqual(["POST", "sig", [], undefined]);
    expect(opened.decode({ chat_id: "chat:7e8f9a0b-1794020000", created: true })).toEqual({ chat_id: "chat:7e8f9a0b-1794020000", created: true });
    // A page is read part by part, so that a message which cannot be read costs no other.
    const page = chatMessages(CHAT, null);
    expect([page.method, page.path, page.signWith, page.byParts]).toEqual(["GET", "/v1/chats/" + CHAT + "/messages", "sig", true]);
    const listed = (parseJson(fixture("chat-messages")) as { messages: JsonValue[] }).messages;
    const read = page.decode({ messages: [listed[13] ?? null, { message_id: 7 }], more: true });
    expect([read.messages.map((message) => message?.message_id ?? null), read.more]).toEqual([["m-2004", null], true]);
    // The limit is the most a page holds (C3.2) unless the caller gives one.
    expect(MESSAGES_LIMIT).toBe(200);
    expect(chatMessages(CHAT, 2001).query).toEqual([["before", "2001"], ["limit", "200"]]);
    // A message and a Send again sign under an id of their own, each as a message of the device's, and Done for now under a write's (C3.1).
    expect([chatDone(CHAT, 0, W).journal, opened.journal, page.journal]).toEqual([{ id: W, kind: "write" }, { id: W, kind: "write" }, null]);
  });

  it("aTornMessageOfAPageCostsTheCallNothingElse", async () => {
    const f = new ScriptedFetch(), clock = new TestClock();
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout });
    const listed = (parseJson(fixture("chat-messages")) as { messages: JsonObject[] }).messages.filter((message) => message["chat_id"] === CHAT);
    const torn = JSON.stringify({ ...listed[1], text: "cut \ud83d" });
    const answerText = '{"messages": [' + JSON.stringify(listed[3]) + ", " + torn + ", " + JSON.stringify(listed[0]) + '], "more": false}';
    f.on("GET", "/v1/chats/" + CHAT + "/messages", { status: 200, text: answerText });
    const page = await client.call(chatMessages(CHAT, null));
    expect([page.messages.map((message) => message?.message_id ?? null), page.more]).toEqual([["m-2004", null, "m-2001"], false]);
    expect(f.requests[0]?.query).toBe("limit=200");
  });
});

describe("the history's read and the decision's undo (C3.2, C3.4)", () => {
  it("theHistorysCallCarriesOnlyWhatItIsGiven", () => {
    expect([history({}).method, history({}).path, history({}).query, history({}).journal]).toEqual(["GET", "/v1/history", [], null]);
    expect(history({ q: 'fix: 50% of "tests" & more', limit: 200, cursor: "c1" }).query).toEqual([["q", 'fix: 50% of "tests" & more'], ["limit", "200"], ["cursor", "c1"]]);
    expect(() => history({ limit: 201 })).toThrow(RangeError);
  });

  it("aDecisionsUndoIsConfirmedAndHeld", () => {
    const e = undoDecision("nix-steward", "D-3", 3000, W);
    expect([e.method, e.path, e.body, e.signWith, e.journal])
      .toEqual(["POST", "/v1/decisions/nix-steward/D-3/undo", { confirmed: true, hold_ms: 3000, write_id: W }, "sig", { id: W, kind: "write" }]);
    for (const bad of ["D-0", "D-03", "d-3", "D-3/../x", "D-1234567"]) expect(() => undoDecision("nix-steward", bad, 0), bad).toThrow(RangeError);
    expect(() => undoDecision("nix", "D-3", 0)).toThrow(RangeError);
  });

  it("theHistorysQueryGoesInTheOrderSinceQLimitCursorWhateverTheOrderGiven", () => {
    const all = history({ cursor: "c/1", limit: 1, q: "retry gpu-7", since: "2026-10-08T22:20:05.123Z" });
    expect(all.query).toEqual([["since", "2026-10-08T22:20:05.123Z"], ["q", "retry gpu-7"], ["limit", "1"], ["cursor", "c/1"]]);
    expect([all.body, all.signWith, all.journal]).toEqual([null, "sig", null]);
    // What John typed is signed and sent as its bytes, each one outside C4.2's set encoded: nothing of it can end the value or add a pair.
    expect(encodeQuery(history({ q: 'fix: 50% of "tests" & more', limit: 200, cursor: "c1" }).query))
      .toBe("q=fix:%2050%25%20of%20%22tests%22%20%26%20more&limit=200&cursor=c1");
    // A part that is not given is not named, alone or beside the others.
    expect(history({ since: "2026-10-08T22:20:05.123Z" }).query).toEqual([["since", "2026-10-08T22:20:05.123Z"]]);
    expect(history({ cursor: "c1" }).query).toEqual([["cursor", "c1"]]);
  });

  it("aHistoryPageIsOfOneToTwoHundredItems", () => {
    expect([history({ limit: 1 }).query, history({ limit: 200 }).query]).toEqual([[["limit", "1"]], [["limit", "200"]]]);
    for (const bad of [0, 201, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])
      expect(outOfForm(() => history({ limit: bad })).message, String(bad)).toBe("1 to 200 items are read at once");
  });

  it("nothingOutOfFormReachesTheUndosPath", () => {
    for (const bad of ["D-0", "D-03", "d-3", "D-3/../x", "D-1234567", "", "D-", "D-3 ", "D-3\n", "3", "D-3?x=1", "%44-3"]) {
      const error = outOfForm(() => undoDecision("nix-steward", bad, 0));
      // The error says what was out of form and holds nothing of it.
      expect(error.message, JSON.stringify(bad)).toBe("a decision out of form");
    }
    for (const bad of ["nix", "", "Nix-steward", "nix-steward/..", "nix-steward\n", "../nix-steward", "nix-steward?x=1"])
      expect(outOfForm(() => undoDecision(bad, "D-3", 0)).message, JSON.stringify(bad)).toBe("a steward name out of form");
    // Each decision of C0.5's form, and each steward's name, goes into the path as it is.
    expect([undoDecision("conductor-nix-steward", "D-1", 0).path, undoDecision("a-steward", "D-999999", 10000).path])
      .toEqual(["/v1/decisions/conductor-nix-steward/D-1/undo", "/v1/decisions/a-steward/D-999999/undo"]);
    expect(text(undoDecision("nix-steward", "D-3", 0, W))).toBe('{"confirmed":true,"hold_ms":0,"write_id":"' + W + '"}');
  });

  it("eachOfTheTwoReadsItsOwnAnswer", () => {
    const decision = decodeItem(parseJson(fixture("history-decision"))), read = decodeItem(parseJson(fixture("history-read")));
    const pageOf = (next: string) => parseJson('{"items": [' + fixture("history-decision") + ', {"id": 7}, ' + fixture("history-read") + '], "next_cursor": '
      + next + ', "head": 1043}');
    // An item of a page that cannot be read is null in its place, and costs the others nothing.
    expect(history({}).decode(pageOf('"c1"'))).toEqual({ items: [decision, null, read], next_cursor: "c1", head: 1043 });
    expect(history({}).decode(pageOf("null"))).toEqual({ items: [decision, null, read], next_cursor: null, head: 1043 });
    expect(history({}).decode({ items: [], next_cursor: null, head: 0 })).toEqual({ items: [], next_cursor: null, head: 0 });
    // A page is read part by part; the undo's 202 is one object, checked whole.
    expect([history({}).byParts, undoDecision("nix-steward", "D-3", 0).byParts]).toEqual([true, undefined]);
    const accepted = parseJson('{"hold_id": "' + HOLD + '", "due_at": "2026-11-07T22:20:08.123Z", "op": "undo_decision", "target": "stq:nix-steward:nix-3", '
      + '"answer_id": null, "message_id": null, "replayed": false}');
    expect(undoDecision("nix-steward", "D-3", 3000).decode(accepted)).toEqual({ hold_id: HOLD, due_at: "2026-11-07T22:20:08.123Z", op: "undo_decision",
      target: "stq:nix-steward:nix-3", answer_id: null, message_id: null, replayed: false, receipt: null, chat_id: null });
  });

  it("aPageThatIsNoPageIsRefusedByItsPlaceAndNeverByItsValue", () => {
    const refused = (raw: JsonValue): string => {
      try {
        decodeHistory(raw);
      } catch (error) {
        if (error instanceof DecodeError) return error.message;
        throw error;
      }
      throw new Error("it was read");
    };
    expect(refused({ next_cursor: null, head: 1 })).toBe("keyNotFound at items");
    expect(refused({ items: "SECRET", next_cursor: null, head: 1 })).toBe("typeMismatch at items");
    expect(refused({ items: [], next_cursor: 7, head: 1 })).toBe("typeMismatch at next_cursor");
    expect(refused({ items: [], next_cursor: null })).toBe("keyNotFound at head");
    expect(refused({ items: [], next_cursor: null, head: -1 })).toBe("dataCorrupted at head");
    // The top of the document has no place to name: the kind stands alone.
    expect(refused(["SECRET"])).toBe("typeMismatch");
    // A page that names no next cursor is the last one, as one whose cursor is null.
    expect(decodeHistory({ items: [], head: 4 })).toEqual({ items: [], next_cursor: null, head: 4 });
  });

  it("aTornItemOfAHistoryPageCostsTheCallNothingElse", async () => {
    const f = new ScriptedFetch(), clock = new TestClock();
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout });
    const torn = JSON.stringify({ ...(parseJson(fixture("history-read")) as object), ask: "cut \ud83d" });
    f.on("GET", "/v1/history", { status: 200, text: '{"items": [' + torn + ", " + fixture("history-decision") + '], "next_cursor": "c2", "head": 1043}' });
    const page = await client.call(history({ q: 'fix: 50% of "tests" & more', limit: 200, cursor: "c1" }));
    expect([page.items.map((item) => item?.id ?? null), page.next_cursor, page.head]).toEqual([[null, "stq:nix-steward:nix-3"], "c2", 1043]);
    // The query as it was signed and sent.
    expect(f.requests[0]?.query).toBe("q=fix:%2050%25%20of%20%22tests%22%20%26%20more&limit=200&cursor=c1");
  });
});

describe("the router review's read and its approval (C3.2, C3.5)", () => {
  const HEAD = "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d";

  it("theReviewIsReadWithNoQueryAndNoBody", () => {
    const e = routerReview();
    expect([e.method, e.path, e.query, e.body, e.signWith, e.journal]).toEqual(["GET", "/v1/router", [], null, "sig", null]);
    // The review is one object, checked whole: a diff that the wire does not carry costs the review.
    expect(e.byParts).toBeUndefined();
    const review = e.decode(parseJson(fixture("router")));
    expect([review.head, review.approved?.commit, review.commits.length, review.files.map((file) => file.path)])
      .toEqual([HEAD, "5c7dd70579944159c140abf02bf4e6a3dbaa33d7", 1, ["director/command_judge.py", "director/turn_reader.py"]]);
    expect(() => e.decode(null)).toThrow(DecodeError);
  });

  it("anApprovalNamesTheCommitItsOwnWriteIdAndNothingElse", () => {
    const e = approveRouter(HEAD, W);
    expect([e.method, e.path, e.query, e.body, e.signWith, e.journal])
      .toEqual(["POST", "/v1/router/approve", [], { commit: HEAD, write_id: W }, "sig", { id: W, kind: "write" }]);
    expect(text(e)).toBe('{"commit":"9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d","write_id":"' + W + '"}');
    expect(e.byParts).toBeUndefined();
    expect(e.decode(parseJson('{"commit": "' + HEAD + '", "approved_at": "2026-11-07T22:20:05.000Z", "audit_seq": 906}')))
      .toEqual({ commit: HEAD, approved_at: "2026-11-07T22:20:05.000Z", audit_seq: 906 });
    expect(() => e.decode(parseJson('{"commit": 7}'))).toThrow(DecodeError);
  });

  it("nothingOutOfFormReachesTheApprovalsBody", () => {
    for (const bad of ["", "9e8d7c6", HEAD.slice(1), HEAD + "0", HEAD.toUpperCase(), HEAD + "\n", " " + HEAD, "HEAD", "main", "g".repeat(40)]) {
      const error = outOfForm(() => approveRouter(bad));
      // The error says what was out of form and holds nothing of it.
      expect(error.message, JSON.stringify(bad)).toBe("a commit out of form");
    }
  });

  it("anApprovalIsSignedWithSigAndJournalsItsWriteId", async () => {
    const f = new ScriptedFetch(), clock = new TestClock();
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const journalled: string[] = [];
    const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout, journal: { record: async (id, kind) => { journalled.push(kind + " " + id); } } });
    f.on("POST", "/v1/router/approve", { status: 200, text: '{"commit": "' + HEAD + '", "approved_at": "2026-11-07T22:20:05.000Z", "audit_seq": 906}' });
    f.on("GET", "/v1/router", { status: 200, text: fixture("router") });
    const approved = await client.call(approveRouter(HEAD, W));
    const review = await client.call(routerReview());
    expect([approved.commit, approved.audit_seq, review.head]).toEqual([HEAD, 906, HEAD]);
    expect(f.requests.map((request) => request.method + " " + request.path + " " + new TextDecoder().decode(request.body)))
      .toEqual(['POST /v1/router/approve {"commit":"' + HEAD + '","write_id":"' + W + '"}', "GET /v1/router "]);
    expect(f.requests.every((request) => (request.headers["signature-input"] ?? "").includes('keyid="7c1e2b9a40d3.sig"'))).toBe(true);
    // An approval names no answer and no message: it signs under a write's id of its own (C3.1; W7's Task 8), and the read under none.
    expect(journalled).toEqual(["write " + W]);
  });
});

describe("web push's four calls (C7.10)", () => {
  // hera's key, 87 characters of base64url, and what a browser's subscription gives, at the fleet's fake push service.
  const KEY = "B" + "A".repeat(86);
  const SUB = { endpoint: "http://127.0.0.1:7446/push/tok", p256dh: "p".repeat(87), auth: "a".repeat(22) };
  // The device's row as the page reads it, and the two times hera serves beside it, which the page passes over.
  const ROW = { host: "127.0.0.1", endpoint_sha256: "c0ffee".repeat(10) + "0123", state: "ok" };
  const TIMES = { created_at: "2026-11-07T22:20:10.000Z", last_ok_at: null };
  const served = (subscription: unknown, key: unknown = KEY): JsonValue => parseJson(JSON.stringify({ vapid_public_key: key, subscription }));

  it("theFourCallsAreC710s", () => {
    const read = pushState(), put = putPushSubscription(SUB, W), remove = deletePushSubscription(W), test = pushTest(W);
    // The read names no id; each of the three writes names its own `write_id` (C3.1; W7's Task 8), the removal in its query.
    const WRITE = { id: W, kind: "write" };
    expect([read.method, read.path, read.query, read.body, read.signWith, read.journal]).toEqual(["GET", "/v1/push", [], null, "sig", null]);
    expect([put.method, put.path, put.query, put.body, put.signWith, put.journal])
      .toEqual(["PUT", "/v1/push/subscription", [], { ...SUB, write_id: W }, "sig", WRITE]);
    expect([remove.method, remove.path, remove.query, remove.body, remove.signWith, remove.journal])
      .toEqual(["DELETE", "/v1/push/subscription", [["write_id", W]], null, "sig", WRITE]);
    expect([test.method, test.path, test.query, test.body, test.signWith, test.journal]).toEqual(["POST", "/v1/push/test", [], { write_id: W }, "sig", WRITE]);
    // As sent: the subscription's body flat, the test's its id alone.
    expect(text(put)).toBe('{"auth":"' + SUB.auth + '","endpoint":"http://127.0.0.1:7446/push/tok","p256dh":"' + SUB.p256dh + '","write_id":"' + W + '"}');
    expect(text(test)).toBe('{"write_id":"' + W + '"}');
    // Each answer is one object, checked whole.
    expect([read.byParts, put.byParts, remove.byParts, test.byParts]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("theSubscriptionsBodyHoldsTheThreeKeysItsWriteIdAndNoOther", () => {
    // What the browser's side hands on also names the key it was made under: that stays in the page.
    const wider = { ...SUB, serverKey: KEY, expirationTime: null };
    expect(putPushSubscription(wider, W).body).toEqual({ ...SUB, write_id: W });
  });

  it("eachOfTheFourReadsItsOwnAnswer", () => {
    for (const e of [pushState(), putPushSubscription(SUB)]) {
      expect(e.decode(served(null)), e.method).toEqual({ vapid_public_key: KEY, subscription: null });
      expect(e.decode(served({ ...ROW, ...TIMES })), e.method).toEqual({ vapid_public_key: KEY, subscription: ROW });
      // A row hera's push service has answered for, in each of the three states, kept as sent, and a state this build does not know.
      for (const state of ["ok", "failing", "expired", "paused"])
        expect(e.decode(served({ ...ROW, ...TIMES, last_ok_at: "2026-11-07T22:21:00.000Z", state })).subscription, state).toEqual({ ...ROW, state });
      // A subscription left out reads none.
      expect(e.decode(parseJson(JSON.stringify({ vapid_public_key: KEY }))).subscription).toBeNull();
      // What is no answer of the call is refused by its place.
      const refusedAt = (raw: JsonValue | null): string => {
        try {
          e.decode(raw);
        } catch (error) {
          if (error instanceof DecodeError) return error.message;
          throw error;
        }
        throw new Error("it was read");
      };
      expect(refusedAt(null)).toBe("valueNotFound");
      expect(refusedAt(parseJson("[]"))).toBe("typeMismatch");
      expect(refusedAt(parseJson('{"subscription": null}'))).toBe("keyNotFound at vapid_public_key");
      // The key is what the browser subscribes under: 87 characters of base64url, or the answer is none.
      for (const key of ["", KEY.slice(1), KEY + "A", "+" + KEY.slice(1), KEY.slice(0, 86) + "=", KEY.slice(0, 86) + "\n"])
        expect(refusedAt(served(null, key)), JSON.stringify(key)).toBe("dataCorrupted at vapid_public_key");
      expect(refusedAt(served(null, 7))).toBe("typeMismatch at vapid_public_key");
      expect(refusedAt(served("ok"))).toBe("typeMismatch at subscription");
      expect(refusedAt(served({ ...ROW, endpoint_sha256: ROW.endpoint_sha256.toUpperCase() }))).toBe("dataCorrupted at subscription.endpoint_sha256");
      expect(refusedAt(served({ ...ROW, endpoint_sha256: ROW.endpoint_sha256.slice(1) }))).toBe("dataCorrupted at subscription.endpoint_sha256");
      expect(refusedAt(served({ ...ROW, state: 1 }))).toBe("typeMismatch at subscription.state");
      expect(refusedAt(served({ ...ROW, host: null }))).toBe("valueNotFound at subscription.host");
    }
    // A removal's answer and a test's are not read: each call is known by its status.
    for (const e of [deletePushSubscription(), pushTest()])
      for (const body of [null, parseJson('{"subscription": null}'), parseJson('{"queued": true}'), parseJson("[]")])
        expect(e.decode(body), e.path).toBeNull();
  });

  it("theFourAreSignedWithSigAndTheThreeWritesJournalTheirIds", async () => {
    const f = new ScriptedFetch(), clock = new TestClock();
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const journalled: string[] = [];
    const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout, journal: { record: async (id, kind) => { journalled.push(kind + " " + id); } } });
    f.on("GET", "/v1/push", { status: 200, json: { vapid_public_key: KEY, subscription: null } });
    f.on("PUT", "/v1/push/subscription", { status: 200, json: { vapid_public_key: KEY, subscription: ROW } });
    f.on("DELETE", "/v1/push/subscription", { status: 200, json: { subscription: null } });
    f.on("POST", "/v1/push/test", { status: 202, json: { queued: true } });
    const PUT_ID = "aaaaaaaa-0000-4000-8000-000000000001", TEST_ID = "aaaaaaaa-0000-4000-8000-000000000002", REMOVE_ID = "aaaaaaaa-0000-4000-8000-000000000003";
    const read = await client.call(pushState());
    const put = await client.call(putPushSubscription(SUB, PUT_ID));
    expect([read.subscription, put.subscription?.state, await client.call(pushTest(TEST_ID)), await client.call(deletePushSubscription(REMOVE_ID))])
      .toEqual([null, "ok", null, null]);
    expect(f.requests.map((request) => request.method + " " + request.path + (request.query === "" ? "" : "?" + request.query) + " "
      + new TextDecoder().decode(request.body))).toEqual([
      "GET /v1/push ",
      'PUT /v1/push/subscription {"auth":"' + SUB.auth + '","endpoint":"http://127.0.0.1:7446/push/tok","p256dh":"' + SUB.p256dh + '","write_id":"' + PUT_ID + '"}',
      'POST /v1/push/test {"write_id":"' + TEST_ID + '"}',
      "DELETE /v1/push/subscription?write_id=" + REMOVE_ID + " ",
    ]);
    expect(f.requests.every((request) => (request.headers["signature-input"] ?? "").includes('keyid="7c1e2b9a40d3.sig"'))).toBe(true);
    // None names an answer or a message: the read signs under no id of its own, and each write under its own, journalled as a write's before it left.
    expect(journalled).toEqual(["write " + PUT_ID, "write " + TEST_ID, "write " + REMOVE_ID]);
  });
});

describe("WireModelsTests.swift", () => {
  it("answerBodyIsS1", () => {
    const bytes = canonicalBytes(answer(POLL, s1, ANSWER_ID).body);
    expect(bytes.length).toBe(250);
    expect(new TextDecoder().decode(bytes)).toBe('{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}');
  });

  // The Swift's body names no message by its initializer's default; here the
  // null is written, there being no body without the key.
  it("messageBodyEmitsNulls", () => {
    const body: MessageBody = { message_id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", text: "Append speed most, size least. Keep it greppable.",
      as_command: false, confirm: null, hold_ms: 3000, shown_message_id: null, park: false };
    expect(text(postMessage(CHAT, body, body.message_id))).toBe('{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d","park":false,"shown_message_id":null,"text":"Append speed most, size least. Keep it greppable."}');
  });
});

describe("HandoverWireContractTests.swift", () => {
  const uuid = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";

  // Each body is read off the call that sends it. Where the Swift leaves the
  // message shown to its initializer's default, the null is written here.
  it("bothBodiesNameTheMessageShownOrNull", () => {
    // C3.4's example, in canonical form.
    expect(text(postMessage(CHAT, { message_id: uuid, text: "Append speed most, size least. Keep it greppable.", as_command: false, confirm: null,
      hold_ms: 3000, shown_message_id: "m-48213", park: false }, uuid)))
      .toBe('{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"' + uuid + '","park":false,"shown_message_id":"m-48213","text":"Append speed most, size least. Keep it greppable."}');
    expect(text(postMessage(CHAT, { message_id: uuid, text: "Yes", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: null, park: false }, uuid)))
      .toBe('{"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"' + uuid + '","park":false,"shown_message_id":null,"text":"Yes"}');
    expect(text(resendMessage(CHAT, uuid, { resend_id: uuid, hold_ms: 3000, shown_message_id: "m-48213" }, uuid)))
      .toBe('{"hold_ms":3000,"resend_id":"' + uuid + '","shown_message_id":"m-48213"}');
    expect(text(resendMessage(CHAT, uuid, { resend_id: uuid, hold_ms: 3000, shown_message_id: null }, uuid)))
      .toBe('{"hold_ms":3000,"resend_id":"' + uuid + '","shown_message_id":null}');
  });

  it("anAgentMessagesIdIsMAndASeq", () => {
    for (const id of ["m-1", "m-48213", "m-9223372036854775807"]) expect(isAgentMessageId(id), id).toBe(true);
    for (const id of ["m-0", "m-01", "m-", "m-12345678901234567890", "M-1", "m-1\n", " m-1", "m-1 ", uuid, ""])
      expect(isAgentMessageId(id), JSON.stringify(id)).toBe(false);
  });
});

describe("WireModelsContractTests.swift", () => {
  // The bodies of W2's calls and, since W3 builds them, of a message, a Send
  // again and a chat opened by its session, each read off the call that sends
  // it, the message shown written as the null the Swift's initializer leaves
  // it; since W5's Task 12 the body of the router copy's approval, a commit
  // and nothing else, is read off its call as well, and since its Task 37
  // the body of a decision's undo, with the Swift's hold. The Swift test's
  // other bodies (the build's approval, the refresh and the revocation) have
  // no counterpart: the web makes none of those calls (the design, 5.5 and
  // section 8, "Not carried over"). Since W7's Task 8 (John's decision J54)
  // the bodies of the writes that are no answer and no message hold one key
  // more than the Swift's, `write_id`, the last of each (C3.1), and since
  // its Task 50 the two bodies of a chat opened without a hold do as well.
  it("everyBodyWritesEveryKeyItsCallNames", () => {
    const digest = "d".repeat(64);
    const uuid = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
    const given = "2026-11-07T22:20:05.123Z";
    expect(text(answer(POLL, answerBody({ answer_id: uuid, choice: "A", condition: "only after 18:00", given_at: given, hold_ms: 0, outbox: true,
      path: "keyboard" }, digest), uuid)))
      .toBe('{"answer_id":"' + uuid + '","choice":"A","condition":"only after 18:00","display_digest":"' + digest + '",'
        + '"given_at":"2026-11-07T22:20:05.123Z","hold_ms":0,"outbox":true,"path":"keyboard"}');
    expect(text(answer(POLL, answerBody({ answer_id: uuid, choice: "2", condition: null, given_at: given, hold_ms: 6000, outbox: false,
      path: "swipe" }, digest), uuid)))
      .toBe('{"answer_id":"' + uuid + '","choice":"2","condition":null,"display_digest":"' + digest + '",'
        + '"given_at":"2026-11-07T22:20:05.123Z","hold_ms":6000,"outbox":false,"path":"swipe"}');
    expect(text(more(STQ, 3000, W))).toBe('{"hold_ms":3000,"write_id":"' + W + '"}');
    expect(text(drop(STQ, digest, 6000, W))).toBe('{"confirmed":true,"display_digest":"' + digest + '","hold_ms":6000,"write_id":"' + W + '"}');
    expect(text(markRead(POLL, true, "noise", 3000, W))).toBe('{"hold_ms":3000,"read":true,"reason":"noise","write_id":"' + W + '"}');
    expect(text(markRead(POLL, false, null, 0, W))).toBe('{"hold_ms":0,"read":false,"reason":null,"write_id":"' + W + '"}');
    expect(text(markReadBatch(["page:0123456789abcdef0123456789abcdef", "pipe:scanner-silent:1"], 3000, W)))
      .toBe('{"hold_ms":3000,"ids":["page:0123456789abcdef0123456789abcdef","pipe:scanner-silent:1"],"write_id":"' + W + '"}');
    expect(text(markReadBatch([], 0, W))).toBe('{"hold_ms":0,"ids":[],"write_id":"' + W + '"}');
    // Text is sent as the person wrote it: leading and trailing white space and combining marks stay (C0.4).
    expect(canonicalBytes(answer(POLL, answerBody({ answer_id: uuid, choice: "A", condition: " e\u0301 ", given_at: given, hold_ms: 0, outbox: false,
      path: "screen" }, digest), uuid).body))
      .toEqual(utf8('{"answer_id":"' + uuid + '","choice":"A","condition":" e\u0301 ","display_digest":"' + digest + '",'
        + '"given_at":"2026-11-07T22:20:05.123Z","hold_ms":0,"outbox":false,"path":"screen"}'));
    expect(text(postMessage(CHAT, { message_id: uuid, text: 'pause\n"now"', as_command: true, confirm: "pause", hold_ms: 10000, shown_message_id: null, park: false },
      uuid)))
      .toBe('{"as_command":true,"confirm":"pause","hold_ms":10000,"message_id":"' + uuid + '","park":false,"shown_message_id":null,"text":"pause\\n\\"now\\""}');
    // A message's text likewise: blank lines stay too.
    expect(canonicalBytes(postMessage(CHAT, { message_id: uuid, text: "  e\u0301\n\n", as_command: false, confirm: null, hold_ms: 0,
      shown_message_id: null, park: false }, uuid).body))
      .toEqual(utf8('{"as_command":false,"confirm":null,"hold_ms":0,"message_id":"' + uuid + '","park":false,"shown_message_id":null,"text":"  e\u0301\\n\\n"}'));
    expect(text(resendMessage(CHAT, uuid, { resend_id: uuid, hold_ms: 3000, shown_message_id: null }, uuid)))
      .toBe('{"hold_ms":3000,"resend_id":"' + uuid + '","shown_message_id":null}');
    expect(text(startChat("5e6f7a8b-1794003600", W))).toBe('{"session":"5e6f7a8b-1794003600","write_id":"' + W + '"}');
    expect(text(openChat(STQ, W))).toBe('{"write_id":"' + W + '"}');
    expect(text(presence({ foreground: true, touched_at: "2026-11-07T22:20:05.123Z" }))).toBe('{"foreground":true,"touched_at":"2026-11-07T22:20:05.123Z"}');
    expect(text(presence({ foreground: false, touched_at: null }))).toBe('{"foreground":false,"touched_at":null}');
    expect(text(approveRouter("a".repeat(40), W))).toBe('{"commit":"' + "a".repeat(40) + '","write_id":"' + W + '"}');
    expect(text(undoDecision("nix-steward", "D-3", 10000, W))).toBe('{"confirmed":true,"hold_ms":10000,"write_id":"' + W + '"}');
  });
});

describe("DialogWireContractTests.swift", () => {
  it("replyAndHeldChatBodiesAreC33s", () => {
    const sent = reply(POLL, replyBody({ message_id: REPLY_ID, text: "Rename the columns only; keep the index as it is.", hold_ms: 3000 }, D), REPLY_ID);
    expect(text(sent)).toBe('{"display_digest":"' + D + '","hold_ms":3000,"message_id":"' + REPLY_ID
      + '","text":"Rename the columns only; keep the index as it is."}');
    const chat = heldChat(POLL, heldChatBody({ message_id: CHAT_ID, text: null, as_command: false, hold_ms: 3000 }, D), CHAT_ID);
    expect(text(chat)).toBe('{"as_command":false,"display_digest":"' + D + '","hold_ms":3000,"message_id":"' + CHAT_ID + '","text":null}');
  });

  it("theDialogCallsKeepTheirShape", () => {
    const sent = reply("qna:2b3b5c56de32", { message_id: REPLY_ID, text: "x", display_digest: D, hold_ms: 0 }, REPLY_ID);
    expect([sent.method, sent.path]).toEqual(["POST", "/v1/items/qna:2b3b5c56de32/reply"]);
    expect(sent.journal).toEqual({ id: REPLY_ID, kind: "message" });
    const chat = heldChat("qna:4e7a1c9b0d2f", { message_id: CHAT_ID, display_digest: D, text: "Run only the fast tests.", as_command: false, hold_ms: 0 },
      CHAT_ID);
    expect(chat.path).toBe("/v1/items/qna:4e7a1c9b0d2f/chat");
    expect(chat.journal).toEqual({ id: CHAT_ID, kind: "message" });
  });

  // Review Focus 3 of the dialog's plan: a Reply's and a held Chat's ids reach
  // the journal before they are sent, whatever hera then answers.
  it("replyAndHeldChatIdsAreJournalled", async () => {
    const f = new ScriptedFetch(), clock = new TestClock();
    const identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    const journalled: string[] = [];
    const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
      clearTimeout: clock.clearTimeout, journal: { record: async (id, kind) => { journalled.push(kind + " " + id); } } });
    f.on("POST", "/v1/items/qna:2b3b5c56de32/reply", { status: 202, text: '{"hold_id":"6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b","due_at":"2026-11-07T22:20:08.123Z","op":"reply","target":"qna:2b3b5c56de32","answer_id":null,"message_id":"' + REPLY_ID + '","replayed":false,"receipt":null}' });
    f.on("POST", "/v1/items/qna:4e7a1c9b0d2f/chat", { status: 422, text: '{"error":{"code":"chat_unavailable","reason":"Chat with this session at its terminal for now.","args":{},"retry_after_s":null}}' });
    const held = await client.call(reply("qna:2b3b5c56de32", { message_id: REPLY_ID, text: "x", display_digest: D, hold_ms: 0 }, REPLY_ID));
    expect([held.op, held.message_id, held.receipt]).toEqual(["reply", REPLY_ID, null]);
    const refused: unknown = await client.call(heldChat("qna:4e7a1c9b0d2f", { message_id: CHAT_ID, display_digest: D, text: null, as_command: false,
      hold_ms: 0 }, CHAT_ID)).then(() => null, (error: unknown) => error);
    expect(refused instanceof GatewayError && refused.refusal?.error.code).toBe("chat_unavailable");
    expect(journalled).toEqual(["message " + REPLY_ID, "message " + CHAT_ID]);
  });
});

describe("GatewayClientContractTests.swift", () => {
  // The rows of W2's thirteen calls, of W3's five chat calls and of W4's six
  // fleet calls. The Swift's column of what may be sent again has none here,
  // as in client.test.ts; and its table has no row for a Reply, a held Chat or
  // the read by a tag, which are this client's own. Of the chat calls: a page
  // of messages always names its limit here, where the Swift's second row
  // names none; and a Send again is journalled as a message, the kind its new
  // id is of, where the Swift has a kind `resend`. Of the fleet's calls the
  // Swift's table has the Digest, the snapshot and the pane; the rows of the
  // on-screen read, a session's detail and a steward's are this client's own.
  // Since W5's Task 9 the Swift's two rows of the history and its row of the
  // decision's undo are here as well, and since its Task 12 the rows of the
  // router's review and of its approval, with the Swift's commit. Since W7's
  // Task 8 (John's decision J54) the rows of the writes that are no answer and
  // no message differ from the Swift's by their `write_id` (C3.1): in the
  // body, or for the Undo of a hold in the query, and as the journal's id.
  // Since its Task 50 the two rows of a chat opened without a hold are of
  // them.
  it("everyCallOfC31", () => {
    const digest = "a".repeat(64);
    const MESSAGE_ID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", RESEND_ID = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
    const COMMIT = "4f1d2c3b4a5968778695a4b3c2d1e0f9a8b7c6d5";
    const calls: [string, string][] = [
      [shape(presence({ foreground: true, touched_at: "2026-11-07T22:20:05.123Z" })),
        'POST /v1/presence {"foreground":true,"touched_at":"2026-11-07T22:20:05.123Z"} sig'],
      [shape(presence({ foreground: false, touched_at: null })), 'POST /v1/presence {"foreground":false,"touched_at":null} sig'],
      [shape(readItems(["qna:7d0e4b1c9a2f", CHAT])), "GET /v1/items?ids=qna:7d0e4b1c9a2f,chat:48d63b54-1793914207 sig"],
      [shape(readItem(STQ)), "GET /v1/items/stq:ingest-steward:ingest-2 sig"],
      [shape(readItemByTag("4eb450bb3e22b520")), "GET /v1/items?tag=4eb450bb3e22b520 sig"],
      [shape(answer(POLL, s1, ANSWER_ID)), "POST /v1/items/qna:2b3b5c56de32/answer " + S1_BODY + " sig journal answer " + ANSWER_ID],
      [shape(cancelHold(HOLD, W)), "DELETE /v1/holds/6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b?write_id=" + W + " sig journal write " + W],
      [shape(reply(POLL, { message_id: REPLY_ID, text: "x", display_digest: digest, hold_ms: 3000 }, REPLY_ID)),
        'POST /v1/items/qna:2b3b5c56de32/reply {"display_digest":"' + digest + '","hold_ms":3000,"message_id":"' + REPLY_ID + '","text":"x"} sig journal message '
        + REPLY_ID],
      [shape(more(STQ, 3000, W)), 'POST /v1/items/stq:ingest-steward:ingest-2/more {"hold_ms":3000,"write_id":"' + W + '"} sig journal write ' + W],
      [shape(drop(STQ, digest, 3000, W)),
        'POST /v1/items/stq:ingest-steward:ingest-2/drop {"confirmed":true,"display_digest":"' + digest + '","hold_ms":3000,"write_id":"' + W
        + '"} sig journal write ' + W],
      [shape(markRead(POLL, true, "noise", 3000, W)),
        'POST /v1/items/qna:2b3b5c56de32/read {"hold_ms":3000,"read":true,"reason":"noise","write_id":"' + W + '"} sig journal write ' + W],
      [shape(markReadBatch(["page:0123456789abcdef0123456789abcdef"], 0, W)),
        'POST /v1/items/read {"hold_ms":0,"ids":["page:0123456789abcdef0123456789abcdef"],"write_id":"' + W + '"} sig journal write ' + W],
      [shape(heldChat(POLL, { message_id: CHAT_ID, display_digest: digest, text: null, as_command: false, hold_ms: 3000 }, CHAT_ID)),
        'POST /v1/items/qna:2b3b5c56de32/chat {"as_command":false,"display_digest":"' + digest + '","hold_ms":3000,"message_id":"' + CHAT_ID
        + '","text":null} sig journal message ' + CHAT_ID],
      [shape(openChat(STQ, W)), 'POST /v1/items/stq:ingest-steward:ingest-2/chat {"write_id":"' + W + '"} sig journal write ' + W],
      // J90 (C8.21): the two acts of the notice of an answer that was not delivered, unheld, on the notice's own id.
      [shape(redeliver("pipe:not-delivered:3", "redeliver", W)), 'POST /v1/items/pipe:not-delivered:3/redeliver {"write_id":"' + W + '"} sig journal write ' + W],
      [shape(redeliver("pipe:not-delivered:3", "reanswer", W)), 'POST /v1/items/pipe:not-delivered:3/reanswer {"write_id":"' + W + '"} sig journal write ' + W],
      // J272 (CC-248): the held flag from an item, a chat among them, given at the press; and the session's own, unheld, both ways.
      [shape(endpoints.flagItem(CHAT, "2026-12-23T22:02:00.000Z", 3000, W)),
        'POST /v1/items/chat:48d63b54-1793914207/flag {"given_at":"2026-12-23T22:02:00.000Z","hold_ms":3000,"write_id":"' + W + '"} sig journal write ' + W],
      [shape(endpoints.flagSession("48d63b54-1793914207", true, W)),
        'POST /v1/sessions/48d63b54-1793914207/flag {"flagged":true,"write_id":"' + W + '"} sig journal write ' + W],
      [shape(endpoints.flagSession("48d63b54-1793914207", false, W)),
        'POST /v1/sessions/48d63b54-1793914207/flag {"flagged":false,"write_id":"' + W + '"} sig journal write ' + W],
      [shape(chatDone(CHAT, 3000, W)), 'POST /v1/chats/chat:48d63b54-1793914207/done {"hold_ms":3000,"write_id":"' + W + '"} sig journal write ' + W],
      [shape(startChat("6f7a8b9c-1794003700", W)), 'POST /v1/chats {"session":"6f7a8b9c-1794003700","write_id":"' + W + '"} sig journal write ' + W],
      [shape(chatMessages(CHAT, 1043, 200)), "GET /v1/chats/chat:48d63b54-1793914207/messages?before=1043&limit=200 sig"],
      [shape(chatMessages(CHAT, null)), "GET /v1/chats/chat:48d63b54-1793914207/messages?limit=200 sig"],
      [shape(postMessage(CHAT, { message_id: MESSAGE_ID, text: "Append speed most, size least. Keep it greppable.", as_command: false, confirm: null,
        hold_ms: 3000, shown_message_id: null, park: false }, MESSAGE_ID)),
        'POST /v1/chats/chat:48d63b54-1793914207/messages {"as_command":false,"confirm":null,"hold_ms":3000,"message_id":"' + MESSAGE_ID
        + '","park":false,"shown_message_id":null,"text":"Append speed most, size least. Keep it greppable."} sig journal message ' + MESSAGE_ID],
      [shape(resendMessage(CHAT, MESSAGE_ID, { resend_id: RESEND_ID, hold_ms: 3000, shown_message_id: null }, RESEND_ID)),
        "POST /v1/chats/chat:48d63b54-1793914207/messages/" + MESSAGE_ID + '/resend {"hold_ms":3000,"resend_id":"' + RESEND_ID
        + '","shown_message_id":null} sig journal message ' + RESEND_ID],
      [shape(typeDigest("nix-steward", 3000, W)), 'POST /v1/stewards/nix-steward/digest {"hold_ms":3000,"write_id":"' + W + '"} sig journal write ' + W],
      [shape(fleet()), "GET /v1/fleet sig"],
      [shape(pane("48d63b54-1793914207")), "GET /v1/sessions/48d63b54-1793914207/pane sig"],
      [shape(sessionsRead(["7f6e5d4c-1794002400", "48d63b54-1793914207"])), "GET /v1/sessions?ids=7f6e5d4c-1794002400,48d63b54-1793914207 sig"],
      [shape(sessionDetail("48d63b54-1793914207")), "GET /v1/sessions/48d63b54-1793914207 sig"],
      [shape(stewardDetail("nix-steward", true)), "GET /v1/stewards/nix-steward?digest=1 sig"],
      [shape(history({ since: "2026-10-08T22:20:05.123Z", q: "retry gpu-7", limit: 200, cursor: "c/1" })),
        "GET /v1/history?since=2026-10-08T22:20:05.123Z&q=retry%20gpu-7&limit=200&cursor=c%2F1 sig"],
      [shape(history({ since: "2026-10-08T22:20:05.123Z" })), "GET /v1/history?since=2026-10-08T22:20:05.123Z sig"],
      [shape(undoDecision("nix-steward", "D-3", 3000, W)),
        'POST /v1/decisions/nix-steward/D-3/undo {"confirmed":true,"hold_ms":3000,"write_id":"' + W + '"} sig journal write ' + W],
      [shape(routerReview()), "GET /v1/router sig"],
      [shape(approveRouter(COMMIT, W)), 'POST /v1/router/approve {"commit":"' + COMMIT + '","write_id":"' + W + '"} sig journal write ' + W],
    ];
    for (const [made, expected] of calls) expect(made).toBe(expected);
  });
});

describe("the journal's id of every call (the design, 5.5; Review Focus 3)", () => {
  // The exports of endpoints.ts that build no call: the four limits, and the four builders of a body, that of a form's one write among them (C8.30; J221).
  const NO_CALL = ["IDS_LIMIT", "MESSAGES_LIMIT", "PAGE_LIMIT", "SESSIONS_LIMIT", "answerBody", "formAnswerBody", "heldChatBody", "replyBody"];

  // One call of every other export, built from sample arguments. A call a
  // later plan adds to endpoints.ts joins this table in that plan's commit:
  // the test fails for an export that has no row here.
  const SAMPLES: Record<string, () => Endpoint<unknown>> = {
    sync: () => sync({ after: 0, auditAfter: 0, build: "a".repeat(64) }),
    stream: () => stream(0),
    openItems: () => openItems(),
    pair: () => pair({ code: "day6-mTEWr8OgGabwfPAjg", sigKey: GENERATOR_B64URL, origin: ORIGIN, bundle: "a".repeat(64) }),
    readItem: () => readItem(STQ),
    readItems: () => readItems([POLL, CHAT]),
    readItemByTag: () => readItemByTag("4eb450bb3e22b520"),
    answer: () => answer(POLL, s1, ANSWER_ID),
    reply: () => reply(POLL, { message_id: REPLY_ID, text: "x", display_digest: D, hold_ms: 3000 }, REPLY_ID),
    heldChat: () => heldChat(POLL, { message_id: CHAT_ID, display_digest: D, text: null, as_command: false, hold_ms: 3000 }, CHAT_ID),
    openChat: () => openChat(STQ),
    redeliver: () => redeliver("pipe:not-delivered:3", "redeliver"),
    more: () => more(STQ, 3000),
    drop: () => drop(STQ, D, 3000),
    markRead: () => markRead(POLL, true, "read", 3000),
    markReadBatch: () => markReadBatch(["page:0123456789abcdef0123456789abcdef"], 3000),
    cancelHold: () => cancelHold(HOLD),
    presence: () => presence({ foreground: true, touched_at: "2026-11-07T22:20:05.123Z" }),
    startChat: () => startChat("6f7a8b9c-1794003700"),
    chatMessages: () => chatMessages(CHAT, null),
    postMessage: () => postMessage(CHAT, { message_id: REPLY_ID, text: "x", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: null, park: false }, REPLY_ID),
    resendMessage: () => resendMessage(CHAT, REPLY_ID, { resend_id: CHAT_ID, hold_ms: 3000, shown_message_id: null }, CHAT_ID),
    chatDone: () => chatDone(CHAT, 3000),
    fleet: () => fleet(),
    sessionsRead: () => sessionsRead(["7f6e5d4c-1794002400"]),
    sessionDetail: () => sessionDetail("48d63b54-1793914207"),
    stewardDetail: () => stewardDetail("nix-steward", false),
    pane: () => pane("48d63b54-1793914207"),
    typeDigest: () => typeDigest("nix-steward", 3000),
    history: () => history({ since: "2026-10-08T22:20:05.123Z", q: "retry gpu-7", limit: 200, cursor: "c/1" }),
    undoDecision: () => undoDecision("nix-steward", "D-3", 3000),
    routerReview: () => routerReview(),
    approveRouter: () => approveRouter("9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d"),
    pushState: () => pushState(),
    putPushSubscription: () => putPushSubscription({ endpoint: "http://127.0.0.1:7446/push/tok", p256dh: "p".repeat(87), auth: "a".repeat(22) }),
    deletePushSubscription: () => deletePushSubscription(),
    pushTest: () => pushTest(),
    gatewaySettings: () => endpoints.gatewaySettings(),
    setAutoApprove: () => endpoints.setAutoApprove(true),
    setAutoApproveProtected: () => endpoints.setAutoApproveProtected(true),
    flagItem: () => endpoints.flagItem(POLL, "2026-12-23T22:02:00.000Z", 3000),
    flagSession: () => endpoints.flagSession("48d63b54-1793914207", true),
  };

  // The id of its own a call names, and what it is journalled as (C0.5): an
  // answer's `answer_id`; a message's `message_id`; a Send again's
  // `resend_id`, which becomes the new message's id (C3.4); and the
  // `write_id` of a write that is neither (C3.1), in its body or, for a call
  // that sends none, in its query. A key that holds no string names none.
  function idOf(call: Endpoint<unknown>): { id: string; kind: "answer" | "message" | "write" } | null {
    const inQuery = call.query.find(([name]) => name === "write_id")?.[1];
    if (inQuery !== undefined) return { id: inQuery, kind: "write" };
    const body = call.body;
    if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
    const { answer_id: answerId, message_id: messageId, resend_id: resendId, write_id: writeId } = body;
    if (typeof answerId === "string") return { id: answerId, kind: "answer" };
    if (typeof messageId === "string") return { id: messageId, kind: "message" };
    if (typeof resendId === "string") return { id: resendId, kind: "message" };
    return typeof writeId === "string" ? { id: writeId, kind: "write" } : null;
  }

  // The gateway's own settings (wire/settings.ts): the read signs under no id; the write is a POST of `enabled` and its
  // `write_id` and of nothing else, to its own path, and both read the same answer.
  it("theGatewaysSettingsAreReadAndAutoApproveIsSetByItsOwnCall", () => {
    const read = endpoints.gatewaySettings(), W1 = "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
    expect([read.method, read.path, read.query, read.body, read.signWith, read.journal]).toEqual(["GET", "/v1/settings", [], null, "sig", null]);
    for (const enabled of [true, false]) {
      const set = endpoints.setAutoApprove(enabled, W1);
      expect([set.method, set.path, set.query, set.body, set.signWith, set.journal])
        .toEqual(["POST", "/v1/settings/auto-approve", [], { enabled, write_id: W1 }, "sig", { id: W1, kind: "write" }]);
    }
    // Since CC-222 the answer carries the second box beside it; a gateway before it answers Auto-approve alone, and its second box reads null.
    const answer = { auto_approve: { enabled: true, changed_at: "2026-12-03T22:20:05.000Z", changed_by: "7c1e2b9a40d3" },
      auto_approve_protected: { enabled: false, changed_at: null, changed_by: null } };
    expect([read.decode(answer), endpoints.setAutoApprove(true).decode(answer)]).toEqual([answer, answer]);
    expect(read.decode({ auto_approve: answer.auto_approve })).toEqual({ auto_approve: answer.auto_approve, auto_approve_protected: null });
    expect(() => read.decode(null)).toThrow(DecodeError);
    expect(() => endpoints.setAutoApprove(true).decode({ enabled: true, changed_at: null, changed_by: null })).toThrow(DecodeError);
  });

  // Auto-approve's second box (CC-222; J247): a call of its own, of the same form, whose answer is the same settings.
  it("theSecondBoxIsSetByItsOwnCallOfTheSameForm", () => {
    const W1 = "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
    for (const enabled of [true, false]) {
      const set = endpoints.setAutoApproveProtected(enabled, W1);
      expect([set.method, set.path, set.query, set.body, set.signWith, set.journal])
        .toEqual(["POST", "/v1/settings/auto-approve-protected", [], { enabled, write_id: W1 }, "sig", { id: W1, kind: "write" }]);
    }
    const answer = { auto_approve: { enabled: true, changed_at: "2026-12-03T22:20:05.000Z", changed_by: "7c1e2b9a40d3" },
      auto_approve_protected: { enabled: true, changed_at: "2026-12-20T22:20:05.000Z", changed_by: "7c1e2b9a40d3" } };
    expect(endpoints.setAutoApproveProtected(true).decode(answer)).toEqual(answer);
    expect(() => endpoints.setAutoApproveProtected(true).decode({ auto_approve_protected: answer.auto_approve_protected })).toThrow(DecodeError);
  });

  // The session's own flag (J272; CC-248): hera answers with the session and since when it is flagged, null once it is not; an id out of form reaches no call.
  it("theSessionsOwnFlagAnswersSinceWhenAndTakesASessionsIdAlone", () => {
    const set = endpoints.flagSession("48d63b54-1793914207", true);
    expect(set.decode({ session_id: "48d63b54-1793914207", flagged_at: "2026-12-23T22:02:00.000Z" })).toEqual({ session_id: "48d63b54-1793914207", flagged_at: "2026-12-23T22:02:00.000Z" });
    expect(set.decode({ session_id: "48d63b54-1793914207", flagged_at: null }).flagged_at).toBeNull();
    for (const bad of [null, {}, { session_id: "48d63b54-1793914207", flagged_at: "soon" }] as JsonValue[]) expect(() => set.decode(bad)).toThrow(DecodeError);
    for (const id of ["ares pipeline", CHAT, ""]) expect(() => endpoints.flagSession(id, true), id).toThrow(RangeError);
    expect(() => endpoints.flagItem("ares pipeline", "2026-12-23T22:02:00.000Z", 0)).toThrow(RangeError);
  });

  it("everyWriteThatCarriesAnIdNamesItForTheJournal", () => {
    const exported = Object.keys(endpoints).sort();
    // Every export is a call with its row, or one of the eight named: none goes unlisted, and no row outlives its export.
    expect([...Object.keys(SAMPLES), ...NO_CALL].sort()).toEqual(exported);
    for (const name of NO_CALL) expect(SAMPLES[name], name).toBeUndefined();
    const journalled: string[] = [];
    for (const [name, build] of Object.entries(SAMPLES)) {
      const call = build();
      expect(call.journal, name).toEqual(idOf(call));
      if (call.journal !== null && call.journal.kind !== "write") journalled.push(name + " " + call.journal.kind + " " + call.journal.id);
    }
    // The five that sign under an answer's or a message's id, each under the id its body carries; those that sign under a
    // write's, each under an id the call made, are everyWriteNamesItsJournalId's.
    expect(journalled).toEqual(["answer answer " + ANSWER_ID, "reply message " + REPLY_ID, "heldChat message " + CHAT_ID, "postMessage message " + REPLY_ID,
      "resendMessage message " + CHAT_ID]);
  });

  // John's decision J54 (W7's Task 8; C3.1's `write_id`): every signed write
  // that is no answer and no message names an id of the device's making, in
  // its body or, for a DELETE, in its query, and that id is what the journal
  // records before the request is signed, as a write's. The table is every
  // such call, each built with the id it is handed, or with a new one.
  const WRITES: Record<string, (writeId?: string) => Endpoint<unknown>> = {
    more: (id) => more(STQ, 3000, id),
    drop: (id) => drop(STQ, D, 3000, id),
    notAQuestion: (id) => markRead(POLL, true, "noise", 3000, id),
    markRead: (id) => markRead(POLL, true, "read", 3000, id),
    markReadBatch: (id) => markReadBatch(["page:0123456789abcdef0123456789abcdef"], 3000, id),
    markUnread: (id) => markRead(POLL, false, null, 3000, id),
    undoDecision: (id) => undoDecision("nix-steward", "D-3", 3000, id),
    chatDone: (id) => chatDone(CHAT, 3000, id),
    typeDigest: (id) => typeDigest("nix-steward", 3000, id),
    cancelHold: (id) => cancelHold(HOLD, id),
    approveRouter: (id) => approveRouter("9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d", id),
    putPushSubscription: (id) => putPushSubscription({ endpoint: "http://127.0.0.1:7446/push/tok", p256dh: "p".repeat(87), auth: "a".repeat(22) }, id),
    deletePushSubscription: (id) => deletePushSubscription(id),
    pushTest: (id) => pushTest(id),
    // John's word of 2026-12-03: hera's Auto-approve, turned on or off.
    setAutoApprove: (id) => endpoints.setAutoApprove(true, id),
    // J247: its second box, "Auto-allow even for risky operations" (CC-222).
    setAutoApproveProtected: (id) => endpoints.setAutoApproveProtected(true, id),
    // W7's Task 50: a chat opened without a hold, from an item and by its session.
    openChat: (id) => openChat(STQ, id),
    // J90: Try again, of the notice of an answer that was not delivered; Answer differently is the same constructor's.
    redeliver: (id) => redeliver("pipe:not-delivered:3", "redeliver", id),
    startChat: (id) => startChat("6f7a8b9c-1794003700", id),
    // J272 (CC-248): the flag on a session, from an item of it and by the session's own toggle.
    flagItem: (id) => endpoints.flagItem(POLL, "2026-12-23T22:02:00.000Z", 3000, id),
    flagSession: (id) => endpoints.flagSession("48d63b54-1793914207", false, id),
  };

  // The ids a call carries as its write's: its body's `write_id`, or for a DELETE, which sends no body, each `write_id` of its query.
  function carried(call: Endpoint<unknown>): unknown[] {
    if (call.method === "DELETE") return call.query.filter(([name]) => name === "write_id").map(([, value]) => value);
    return call.body !== null && typeof call.body === "object" && !Array.isArray(call.body) && "write_id" in call.body ? [call.body["write_id"]] : [];
  }

  it("everyWriteNamesItsJournalId", () => {
    for (const [name, build] of Object.entries(WRITES)) {
      const call = build(W);
      expect([name, call.journal, carried(call)]).toEqual([name, { id: W, kind: "write" }, [W]]);
      // A DELETE names it in its query and sends no body; any other in its body, with no query.
      if (call.method === "DELETE") expect([name, call.body, call.query]).toEqual([name, null, [["write_id", W]]]);
      else expect([name, call.query]).toEqual([name, []]);
      // Built with no id handed in, each call makes its own: a lowercase UUID v4, new every time, and the journal's is the one it carries.
      const first = build(), second = build();
      expect([name, isUuid(first.journal?.id ?? ""), first.journal?.kind, carried(first)]).toEqual([name, true, "write", [first.journal?.id]]);
      expect(second.journal?.id, name).not.toBe(first.journal?.id);
      // An id out of form builds no call, so nothing is journalled and nothing sent.
      for (const other of [W.toUpperCase(), W + " ", W.replace("-4e5f-", "-1e5f-"), ""]) expect(outOfForm(() => build(other)).message, name + " " + other).toBe("a write id out of form");
    }
    // The table is whole: of every call that is no read, each names an id for
    // the journal but two, the pairing, which is signed before the device has
    // an id, and presence, of which hera makes no record (C2.4). Until W7's
    // Task 50 a chat opened without a hold, from an item and by its session,
    // named none either.
    const built = Object.entries(SAMPLES).map(([name, build]) => ({ name, call: build() })).filter(({ call }) => call.method !== "GET");
    expect(built.filter(({ call }) => call.journal === null).map(({ name }) => name)).toEqual(["pair", "presence"]);
    // And those journalled as a write are the constructors of the table above, and no other.
    expect(built.filter(({ call }) => call.journal?.kind === "write").map(({ name }) => name).sort())
      .toEqual([...new Set(Object.keys(WRITES).map((name) => (name === "notAQuestion" || name === "markUnread" ? "markRead" : name)))].sort());
    // No read names one: `GET /v1/push` is the fourth of web push's calls, and writes nothing.
    expect(Object.entries(SAMPLES).map(([, build]) => build()).filter((call) => call.method === "GET" && (call.journal !== null || carried(call).length > 0))).toEqual([]);
  });

  // One door for a signed request, and the journal stands in it (the plan's
  // Global Constraint; the fix wave's X5): the id the journal records is the
  // id the request carries, or no call is built. A caller that hands in
  // another would journal an id hera never hears, and John's own answer,
  // recorded under the body's, would then read as a stranger's.
  it("theJournalsIdIsTheBodysOwnOrNothingIsBuilt", () => {
    const OTHER = "cccccccc-0000-4000-8000-000000000003";
    const replyOf = { message_id: REPLY_ID, text: "x", display_digest: D, hold_ms: 3000 };
    const chatOf = { message_id: CHAT_ID, display_digest: D, text: null, as_command: false, hold_ms: 3000 };
    const messageOf = { message_id: REPLY_ID, text: "x", as_command: false, confirm: null, hold_ms: 3000, shown_message_id: null, park: false };
    const resendOf = { resend_id: CHAT_ID, hold_ms: 3000, shown_message_id: null };
    // Each constructor by the id it is handed beside its body, and the id that body carries.
    const built: [string, (journalId: string) => Endpoint<unknown>, string][] = [
      ["answer", (id) => answer(POLL, s1, id), ANSWER_ID],
      ["reply", (id) => reply(POLL, replyOf, id), REPLY_ID],
      ["heldChat", (id) => heldChat(POLL, chatOf, id), CHAT_ID],
      ["postMessage", (id) => postMessage(CHAT, messageOf, id), REPLY_ID],
      ["resendMessage", (id) => resendMessage(CHAT, REPLY_ID, resendOf, id), CHAT_ID],
    ];
    for (const [name, build, own] of built) {
      expect(build(own).journal?.id, name).toBe(own);
      // Another id, another's own id (the message a Send again names is not what it signs under), and none.
      for (const other of [OTHER, own.toUpperCase(), own + " ", ""]) expect(outOfForm(() => build(other)).message, name + " " + other).toBe("a journal id that is not the body's");
    }
    expect(outOfForm(() => resendMessage(CHAT, REPLY_ID, resendOf, REPLY_ID)).message).toBe("a journal id that is not the body's");
  });
});
