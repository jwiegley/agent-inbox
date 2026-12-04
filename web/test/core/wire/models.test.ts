// The models beside the item: events, chat messages, holds, the roster's
// device, the sync page, health, refusals, the open items and the pairing's
// answer. A test under a Swift test's name is that test translated, from the
// file its block names, with the wire's own keys in place of the Swift
// properties; the others are this client's own. Every expected value is
// written out here, never made by the code under test.
import { describe, expect, it } from "vitest";
import { DecodeError } from "../../../src/core/wire/decode";
import { decodeDevice } from "../../../src/core/wire/device";
import type { Device } from "../../../src/core/wire/device";
import { KNOWN, isKnown } from "../../../src/core/wire/enums";
import { decodeChatMessage, decodeEvent, decodeFleetFrame, decodeHold, unreadItemEvent } from "../../../src/core/wire/events";
import type { ChatMessage, Delivery, EventPayload, Hold, UnreadItemEvent, WireEvent } from "../../../src/core/wire/events";
import { decodeHealth } from "../../../src/core/wire/health";
import type { Health } from "../../../src/core/wire/health";
import { decodeHistory } from "../../../src/core/wire/history";
import { decodeItem } from "../../../src/core/wire/item";
import { parseJson, parseJsonByParts } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import { decodeRefusal, unreadableRefusal } from "../../../src/core/wire/refusal";
import type { Refusal } from "../../../src/core/wire/refusal";
import { decodeOpenItems, decodePairAccepted } from "../../../src/core/wire/responses";
import { decodeRouterApproved, decodeRouterReview } from "../../../src/core/wire/review";
import { decodeCounts, decodeSyncResponse } from "../../../src/core/wire/sync";
import type { AuditPage, Counts } from "../../../src/core/wire/sync";
import { parseWireTime } from "../../../src/core/wire/time";
import { fixture } from "../../support/node";

// A wire sample as the document it spells, to change before it is decoded.
function sample(name: string): JsonObject {
  return parseJson(fixture(name)) as JsonObject;
}

// A JSON text as the object it spells.
function object(text: string): JsonObject {
  return parseJson(text) as JsonObject;
}

function hex(digit: string, count: number): string {
  return digit.repeat(count);
}

// The error a read throws, which must be a DecodeError.
function refusal(read: () => unknown, label?: string): DecodeError {
  let thrown: unknown;
  try { read(); } catch (e) { thrown = e; }
  expect(thrown, label).toBeInstanceOf(DecodeError);
  return thrown as DecodeError;
}

// What a model decoded is the wire's own form: written as JSON, it is a document again.
function asDocument(model: unknown): JsonValue {
  return parseJson(JSON.stringify(model));
}

// The payload of an event that was read.
function payloadOf(event: WireEvent | UnreadItemEvent | null | undefined): EventPayload {
  if (event === null || event === undefined || !("payload" in event)) throw new Error("the event was not read");
  return event.payload;
}

// The seq of each event of a page, null for one that was not read.
function seqs(events: (WireEvent | UnreadItemEvent | null)[]): (number | null)[] {
  return events.map((event) => (event !== null && "payload" in event ? event.seq : null));
}

// The samples of WireModelsContractTests.swift, each field with a value that no other field shares.

const DELIVERY_JSON = `
{"state": "sent", "wait": "reply", "line": "Sent 14:20:05", "hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
 "due_at": "2026-11-07T22:20:08.123Z", "saved_at": "2026-11-07T22:20:08.200Z", "sent_at": "2026-11-07T22:20:09.000Z",
 "replied_at": "2026-11-07T22:21:00.000Z", "resend": true}
`;

const MESSAGE_JSON = `
{"chat_id": "chat:48d63b54-1793914207", "message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "seq": 1046, "rev": 2,
 "from": "john", "via": "app", "device_id": "7c1e2b9a40d3", "at": "2026-11-07T22:20:05.000Z",
 "text": "Append speed most, size least. Keep it greppable.", "format": "plain", "ask": "Which first?",
 "binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "divider": null, "after_other_input": true, "delivery": ${DELIVERY_JSON},
 "withheld": false}
`;

const HOLD_JSON = `
{"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "device_id": "7c1e2b9a40d3", "op": "read-batch", "target": "qna:aaaaaaaaaaaa",
 "targets": ["qna:aaaaaaaaaaaa", "page:0123456789abcdef0123456789abcdef"], "state": "dropped",
 "due_at": "2026-11-07T22:20:08.123Z",
 "reason": {"code": "gateway_restarted", "text": "Not sent: gateway restarted", "at": "2026-11-07T22:21:00.000Z"}}
`;

const DEVICE_JSON = `
{"device_id": "7c1e2b9a40d3", "name": "iPhone", "platform": "ios", "key_storage": "secure-enclave", "state": "active",
 "awaiting": ["terminal", "device"], "paired_at": "2026-11-05T18:00:00.000Z", "revoked_at": "2026-11-06T09:30:00.000Z",
 "approved_by": "device:111111111111",
 "sig_key_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
 "roster_key_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
 "build": {"commit": "cccccccccccccccccccccccccccccccccccccccc", "profile_expires_at": "2026-11-12T22:00:00.000Z"}}
`;

// What DEVICE_JSON must decode to. The sample names no roster_guard and no rekey_pending, which read null and false.
function device(): Device {
  return {
    device_id: "7c1e2b9a40d3", name: "iPhone", platform: "ios", key_storage: "secure-enclave", roster_guard: null, state: "active",
    awaiting: ["terminal", "device"], paired_at: "2026-11-05T18:00:00.000Z", revoked_at: "2026-11-06T09:30:00.000Z",
    approved_by: "device:111111111111", sig_key_sha256: hex("a", 64), roster_key_sha256: hex("b", 64),
    build: { commit: hex("c", 40), profile_expires_at: "2026-11-12T22:00:00.000Z" }, rekey_pending: false,
  };
}

function delivery(): Delivery {
  return {
    state: "sent", wait: "reply", line: "Sent 14:20:05", hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
    due_at: "2026-11-07T22:20:08.123Z", saved_at: "2026-11-07T22:20:08.200Z", sent_at: "2026-11-07T22:20:09.000Z",
    replied_at: "2026-11-07T22:21:00.000Z", resend: true,
  };
}

function message(): ChatMessage {
  return {
    chat_id: "chat:48d63b54-1793914207", message_id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", seq: 1046, rev: 2, from: "john",
    via: "app", device_id: "7c1e2b9a40d3", at: "2026-11-07T22:20:05.000Z",
    text: "Append speed most, size least. Keep it greppable.", format: "plain", ask: "Which first?",
    binding: "9a8b7c6d5e4f3a2b1c0d9e8f", divider: null, after_other_input: true, delivery: delivery(), withheld: false,
  };
}

function hold(): Hold {
  return {
    hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", device_id: "7c1e2b9a40d3", op: "read-batch", target: "qna:aaaaaaaaaaaa",
    targets: ["qna:aaaaaaaaaaaa", "page:0123456789abcdef0123456789abcdef"], state: "dropped",
    due_at: "2026-11-07T22:20:08.123Z",
    reason: { code: "gateway_restarted", text: "Not sent: gateway restarted", at: "2026-11-07T22:21:00.000Z" },
  };
}

// C10.1's snapshot with a value in every key the Swift sample names, each integer different from its neighbours.
const HEALTH_JSON = `
{
  "at": "2026-11-07T22:20:05.000Z",
  "gateway": {"env": "prod", "commit": "1111111111111111111111111111111111111111", "started_at": "2026-11-07T08:00:00.000Z"},
  "scanner": {"last_pass_at": "2026-11-07T22:19:25.000Z", "last_pass_ok": true, "silent_s": 40,
              "hosts_ok": ["hera", "andoria-08"], "hosts_failed": ["clio"]},
  "hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T21:02:00.000Z", "open_items": 11, "blocking_items": 9}],
  "sources": {"router_store": "ok", "discussion_store": "unreadable", "state_json": "stale", "catalog": "ok", "stewards": "locked"},
  "writes": {"enabled": false, "kill_switch": true,
             "breaker": {"tripped": true, "since": "2026-11-07T22:00:00.000Z", "cause": "answers_failed"},
             "paused": [{"path": "router", "cause": "router_drift", "since": "2026-11-07T21:50:00.000Z"}]},
  "router_copy": {"commit": "2222222222222222222222222222222222222222", "approved_at": "2026-11-06T12:00:00.000Z",
                  "commits_since": 3, "files_changed": 2, "drift": true},
  "notifier": {"state": "down", "since": "2026-11-07T22:02:00.000Z", "sent_today": 301, "limit": 500, "mode": "summaries"},
  "executors": {"router": 1, "discussion": 2, "conductor": 3},
  "builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": "3333333333333333333333333333333333333333",
              "profile_expires_at": "2026-11-12T22:00:00.000Z", "approved": true,
              "last_refresh": {"at": "2026-11-07T03:00:00.000Z", "status": "partial", "cause": "not_on_wifi"}}],
  "reconciliation": {"date": "2026-11-07", "discord_pages": 142, "app_items": 141, "missing": 1, "app_only": 2, "missed_menus": 3}
}
`;

// What HEALTH_JSON must decode to. The sample names no capabilities, no web block and no proxy, which read null.
function health(): Health {
  return {
    at: "2026-11-07T22:20:05.000Z",
    gateway: { env: "prod", commit: hex("1", 40), started_at: "2026-11-07T08:00:00.000Z" },
    scanner: { last_pass_at: "2026-11-07T22:19:25.000Z", last_pass_ok: true, silent_s: 40, hosts_ok: ["hera", "andoria-08"],
      hosts_failed: ["clio"] },
    hosts: [{ host: "clio", reachable: false, since: "2026-11-07T21:02:00.000Z", open_items: 11, blocking_items: 9 }],
    sources: { router_store: "ok", discussion_store: "unreadable", state_json: "stale", catalog: "ok", stewards: "locked" },
    unread_sessions: null,
    writes: { enabled: false, kill_switch: true,
      breaker: { tripped: true, since: "2026-11-07T22:00:00.000Z", cause: "answers_failed" },
      paused: [{ path: "router", cause: "router_drift", since: "2026-11-07T21:50:00.000Z" }] },
    router_copy: { commit: hex("2", 40), approved_at: "2026-11-06T12:00:00.000Z", commits_since: 3, files_changed: 2, drift: true,
      capabilities: null },
    notifier: { state: "down", since: "2026-11-07T22:02:00.000Z", sent_today: 301, limit: 500, mode: "summaries", device: null, push: null },
    executors: { router: 1, discussion: 2, conductor: 3 },
    builds: [{ device_id: "7c1e2b9a40d3", name: "iPhone", commit: hex("3", 40), profile_expires_at: "2026-11-12T22:00:00.000Z",
      approved: true, last_refresh: { at: "2026-11-07T03:00:00.000Z", status: "partial", cause: "not_on_wifi" } }],
    reconciliation: { date: "2026-11-07", discord_pages: 142, app_items: 141, missing: 1, app_only: 2, missed_menus: 3 },
    web: null, proxy: null, auto_approve: null,
  };
}

// A snapshot with nothing in it: every block null.
function noHealth(): Health {
  return { at: null, gateway: null, scanner: null, hosts: null, sources: null, unread_sessions: null, writes: null, router_copy: null, notifier: null,
    executors: null, builds: null, reconciliation: null, web: null, proxy: null, auto_approve: null };
}

describe("WireModelsTests.swift", () => {
  it("syncResponse", () => {
    const r = decodeSyncResponse(parseJson('{"events": [], "next": 1042, "head": 1042, "more": false, "audit": {"records": [{"seq": 905, "body_sha256": "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6", "hash": "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b", "op": "answer", "device_id": "7c1e2b9a40d3", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null}], "head": 905, "more": false, "base": {"seq": 0, "hash": "0000000000000000000000000000000000000000000000000000000000000000"}}, "roster": [], "counts": {"unread": 44, "blocking": 12, "rest": 32, "badge": 9, "check": 1, "unreachable": {"clio": 11}}, "health": {}, "server_time": "2026-11-07T22:20:05.311Z"}'));
    expect(r.next).toBe(1042);
    expect(r.audit.records[0]?.answer_id).toBe("0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10");
    expect(r.counts.badge).toBe(9);
    expect(r.counts.unreachable).toEqual({ clio: 11 });
    expect(parseWireTime(r.server_time)).toBe(1794090005311);
  });

  it("health", () => {
    const h = decodeHealth(parseJson('{"at": "2026-11-07T22:20:05.000Z", "scanner": {"last_pass_at": "2026-11-07T22:19:25.000Z", "last_pass_ok": true, "silent_s": 40, "hosts_ok": ["hera"], "hosts_failed": ["clio"]}, "hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T21:02:00.000Z", "open_items": 2, "blocking_items": 1}], "sources": {"router_store": "ok"}, "writes": {"enabled": true, "kill_switch": false, "breaker": {"tripped": false, "since": null, "cause": null}, "paused": []}, "reconciliation": {"date": "2026-11-07", "discord_pages": 142, "app_items": 142, "missing": 0, "app_only": 0, "missed_menus": 1}}'));
    expect(h.scanner?.silent_s).toBe(40);
    expect(h.hosts?.[0]?.reachable).toBe(false);
    expect(h.writes?.breaker.tripped).toBe(false);
    expect(h.reconciliation?.missed_menus).toBe(1);
    expect(h.notifier).toBeNull();
    expect(h.sources?.["router_store"]).toBe("ok");
  });

  it("eventPayloads", () => {
    const e = decodeEvent(parseJson('{"seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "item", "data": ' + fixture("c17-positron") + "}"));
    if (e.payload.type !== "item") throw new Error("not an item");
    expect(e.payload.item.withheld).toBe(true);
    expect(e.seq).toBe(1043);
    const u = decodeEvent(parseJson('{"seq": 1044, "at": "2026-11-07T22:10:03.000Z", "type": "fleet2", "data": {}}'));
    expect(u.payload).toEqual({ type: "unknown", name: "fleet2" });
    const bad = decodeEvent(parseJson('{"seq": 1045, "at": "2026-11-07T22:10:04.000Z", "type": "item", "data": {"id": 7}}'));
    expect(bad.payload.type).toBe("undecodable");
  });

  it("refusalWithWinner", () => {
    const b = decodeRefusal(parseJson('{"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null}, "winner": {"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}}'));
    expect(b.error.code).toBe("already_answered");
    expect(b.error.reason).toBe("Already answered on Discord: 2.");
    expect(b.winner?.by).toBe("discord");
  });
});

describe("WireModelsContractTests.swift", () => {
  // The Swift test goes on to the lists of the items by id and of a chat's
  // messages, which stand under this name in writes.test.ts and
  // chat.test.ts, and to the history's page, which is here since W5's Task 37.
  it("oneSpoiledElementLosesOnlyItself", () => {
    const elements: JsonValue[] = [sample("c17-poll"), { id: 7 }, null, 42, "text", sample("c17-positron")];
    const r = decodeOpenItems({ items: elements, head: 1042 });
    expect(r.head).toBe(1042);
    expect(r.items.map((item) => (item === null ? null : item.id))).toEqual(["qna:2b3b5c56de32", null, null, null, null, "qna:7d0e4b1c9a2f"]);
    // Read one by one with nothing to catch them, the spoiled elements fail.
    for (const index of [1, 2, 3, 4]) refusal(() => decodeItem(elements[index] ?? null), "element " + index);
    // The history's page (C3.2): the same elements, its cursor and its head.
    const history = decodeHistory({ items: elements, next_cursor: "abc", head: 7 });
    expect(history.items.filter((item) => item !== null)).toHaveLength(2);
    expect(history).toEqual({ items: r.items, next_cursor: "abc", head: 7 });
    expect(decodeHistory({ items: [], next_cursor: null, head: 7 })).toEqual({ items: [], next_cursor: null, head: 7 });
  });

  it("aSyncPageKeepsEveryReadableEvent", () => {
    function event(seq: number | undefined, type: string, data: JsonValue): JsonObject {
      const e: JsonObject = { at: "2026-11-07T22:10:02.000Z", type, data };
      if (seq !== undefined) e["seq"] = seq;
      return e;
    }
    const events: JsonValue[] = [
      event(1043, "item", sample("c17-poll")),
      event(1044, "item", { id: "qna:7d0e4b1c9a2f" }),
      event(1045, "fleet2", { anything: [1, 2] }),
      event(undefined, "item", sample("c17-poll")),
      event(1047, "message", object(MESSAGE_JSON)),
      event(1048, "hold", object(HOLD_JSON)),
      event(1049, "roster", object(DEVICE_JSON)),
      { seq: 1050, at: "yesterday", type: "item", data: sample("c17-poll") },
    ];
    const sync: JsonObject = {
      events, next: 1050, head: 1060, more: true,
      audit: { records: [], head: 905, more: false, base: { seq: 0, hash: hex("0", 64) } },
      roster: [object(DEVICE_JSON)],
      counts: { unread: 1, blocking: 1, rest: 0, badge: 1, check: 0, unreachable: {} },
      health: null, server_time: "2026-11-07T22:20:05.311Z",
    };
    const r = decodeSyncResponse(sync);
    expect([r.next, r.head, r.more, r.health]).toEqual([1050, 1060, true, null]);
    expect(r.roster).toEqual([device()]);
    expect(seqs(r.events)).toEqual([1043, 1044, 1045, null, 1047, 1048, 1049, null]);
    // The two that were not read are `item` events, and still name their item (SR2 of the residual round).
    expect([r.events[3], r.events[7]]).toEqual([{ unreadItem: "qna:2b3b5c56de32", seq: null }, { unreadItem: "qna:2b3b5c56de32", seq: 1050 }]);
    const first = payloadOf(r.events[0]);
    if (first.type !== "item") throw new Error("event 1043");
    expect(first.item.id).toBe("qna:2b3b5c56de32");
    const second = payloadOf(r.events[1]);
    if (second.type !== "undecodable") throw new Error("event 1044");
    expect(second.what).not.toBe("");
    expect(payloadOf(r.events[2])).toEqual({ type: "unknown", name: "fleet2" });
    expect(payloadOf(r.events[4])).toEqual({ type: "message", message: message() });
    expect(payloadOf(r.events[5])).toEqual({ type: "hold", hold: hold() });
    expect(payloadOf(r.events[6])).toEqual({ type: "roster", device: device() });
  });

  it("anEventReadsDataOnlyForTheTypesItKnows", () => {
    const unknown = decodeEvent(parseJson('{"seq": 1, "at": "2026-11-07T22:10:03.000Z", "type": "fleet2", "data": 42}'));
    expect(unknown.payload).toEqual({ type: "unknown", name: "fleet2" });
    const noData = decodeEvent(parseJson('{"seq": 2, "at": "2026-11-07T22:10:03.000Z", "type": "counts"}'));
    expect(noData.payload).toEqual({ type: "unknown", name: "counts" });
    for (const type of ["item", "message", "hold", "roster"]) {
      const missing = decodeEvent(parseJson('{"seq": 3, "at": "2026-11-07T22:10:03.000Z", "type": "' + type + '"}'));
      const none = decodeEvent(parseJson('{"seq": 3, "at": "2026-11-07T22:10:03.000Z", "type": "' + type + '", "data": null}'));
      expect([missing.payload.type, none.payload.type], type).toEqual(["undecodable", "undecodable"]);
    }
    refusal(() => decodeEvent(parseJson('{"at": "2026-11-07T22:10:03.000Z", "type": "item", "data": {}}')));
    refusal(() => decodeEvent(parseJson('{"seq": 4, "at": "2026-11-07T22:10:03.000Z", "data": {}}')));
  });

  it("aMessageKeepsEveryFieldInItsPlace", () => {
    const m = decodeChatMessage(parseJson(MESSAGE_JSON));
    expect(m).toEqual(message());
    expect(m.delivery).toEqual(delivery());
    // The Swift decodes a Delivery by itself; here one is read only as a message's.
    expect(decodeChatMessage({ ...object(MESSAGE_JSON), delivery: object(DELIVERY_JSON) }).delivery).toEqual(delivery());
    expect(decodeChatMessage(asDocument(m))).toEqual(m);
  });

  it("aDividerAndAWithheldMessageHaveNoText", () => {
    const divider = decodeChatMessage(parseJson(`
      {"chat_id": "chat:48d63b54-1793914207", "message_id": "m-1047", "seq": 1047, "rev": 1, "from": "other", "via": "session",
       "device_id": null, "at": "2026-11-07T22:30:00.000Z", "text": null, "format": "plain", "ask": null, "binding": null,
       "divider": "restarted", "after_other_input": false, "delivery": null, "withheld": false}
      `));
    expect(divider).toEqual({
      chat_id: "chat:48d63b54-1793914207", message_id: "m-1047", seq: 1047, rev: 1, from: "other", via: "session", device_id: null,
      at: "2026-11-07T22:30:00.000Z", text: null, format: "plain", ask: null, binding: null, divider: "restarted",
      after_other_input: false, delivery: null, withheld: false,
    });
    const withheld = decodeChatMessage(parseJson(`
      {"chat_id": "chat:48d63b54-1793914207", "message_id": "m-1048", "seq": 1048, "rev": 1, "from": "agent", "via": null,
       "device_id": null, "at": "2026-11-07T22:31:00.000Z", "text": null, "format": "markdown", "ask": null, "binding": null,
       "divider": null, "after_other_input": false, "delivery": null, "withheld": true}
      `));
    expect(withheld).toEqual({
      chat_id: "chat:48d63b54-1793914207", message_id: "m-1048", seq: 1048, rev: 1, from: "agent", via: null, device_id: null,
      at: "2026-11-07T22:31:00.000Z", text: null, format: "markdown", ask: null, binding: null, divider: null,
      after_other_input: false, delivery: null, withheld: true,
    });
  });

  it("aValueOutsideTheListsStillDecodesAndIsNotKnown", () => {
    const text = MESSAGE_JSON.replace('"from": "john"', '"from": "robot"').replace('"format": "plain"', '"format": "html"')
      .replace('"state": "sent"', '"state": "teleported"');
    const odd = decodeChatMessage(parseJson(text));
    expect([odd.from, odd.format, odd.delivery?.state]).toEqual(["robot", "html", "teleported"]);
    expect(isKnown(KNOWN.messageFrom, odd.from)).toBe(false);
    expect(isKnown(KNOWN.contextFormat, odd.format)).toBe(false);
    expect(isKnown(KNOWN.deliveryState, odd.delivery?.state ?? "")).toBe(false);
    expect(isKnown(KNOWN.messageFrom, message().from)).toBe(true);
    expect(isKnown(KNOWN.contextFormat, message().format)).toBe(true);
    expect(isKnown(KNOWN.deliveryState, delivery().state)).toBe(true);
  });

  it("aHoldKeepsEveryFieldAndABatchKeepsItsTargets", () => {
    const h = decodeHold(parseJson(HOLD_JSON));
    expect(h).toEqual(hold());
    expect(h.reason?.text).toBe("Not sent: gateway restarted");
    const single = decodeHold(parseJson(`
      {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "device_id": "7c1e2b9a40d3", "op": "answer", "target": "qna:2b3b5c56de32",
       "targets": null, "state": "held", "due_at": "2026-11-07T22:20:08.123Z", "reason": null}
      `));
    expect([single.targets, single.reason, single.op, single.state]).toEqual([null, null, "answer", "held"]);
    expect(decodeHold(asDocument(h))).toEqual(h);
  });

  it("aDeviceKeepsEveryFieldAndAPendingOneHasNulls", () => {
    const d = decodeDevice(parseJson(DEVICE_JSON));
    expect(d).toEqual(device());
    expect(decodeDevice(asDocument(d))).toEqual(d);
    const pending = decodeDevice(parseJson(`
      {"device_id": "111111111111", "name": "iPad", "platform": "ipados", "key_storage": "software", "state": "pending",
       "awaiting": ["terminal"], "paired_at": null, "revoked_at": null, "approved_by": null, "sig_key_sha256": "",
       "roster_key_sha256": "", "build": null}
      `));
    expect([pending.state, pending.awaiting, pending.paired_at, pending.revoked_at]).toEqual(["pending", ["terminal"], null, null]);
    expect([pending.approved_by, pending.build, pending.platform, pending.key_storage]).toEqual([null, null, "ipados", "software"]);
    // The Swift decodes a BuildReport by itself; here a build is kept as it came, the Simulator's among them.
    const simulator = decodeDevice({ ...object(DEVICE_JSON), build: { commit: "dev", profile_expires_at: null } });
    expect(simulator.build).toEqual({ commit: "dev", profile_expires_at: null });
  });

  it("everyFieldOfTheSyncResponseIsRead", () => {
    // The first record has a value in every key, which no real record has, so that the keys cannot trade places unseen.
    const r = decodeSyncResponse(parseJson(`
      {"events": [], "next": 7, "head": 9, "more": true,
       "audit": {"records": [
                   {"seq": 905, "body_sha256": "${hex("1", 64)}", "hash": "${hex("2", 64)}",
                    "op": "answer", "device_id": "7c1e2b9a40d3", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10",
                    "message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"},
                   {"seq": 906, "body_sha256": "${hex("4", 64)}", "hash": "${hex("5", 64)}",
                    "op": "message", "device_id": null, "answer_id": null, "message_id": "m-1046"},
                   {"seq": 907, "body_sha256": "${hex("6", 64)}", "hash": "${hex("7", 64)}", "op": "read",
                    "device_id": "7c1e2b9a40d3", "answer_id": null, "message_id": null,
                    "write_id": "9b2d6f4e-1a3c-4e5f-8a7b-6c5d4e3f2a1b"}],
                 "head": 910, "more": true, "base": {"seq": 800, "hash": "${hex("3", 64)}"}},
       "roster": [${DEVICE_JSON}],
       "counts": {"unread": 5, "blocking": 3, "rest": 2, "badge": 4, "check": 1, "unreachable": {"clio": 2}},
       "health": ${HEALTH_JSON}, "server_time": "2026-11-07T22:20:05.311Z"}
      `));
    expect([r.events, r.next, r.head, r.more]).toEqual([[], 7, 9, true]);
    expect(r.roster).toEqual([device()]);
    expect(r.health).toEqual(health());
    expect(r.audit).toEqual({
      records: [
        // A summary names the id of a signed write that is no answer and no message (C2.4, C3.1; W7's Task 8), and null
        // where it names none: a record whose summary lacks the key among them.
        { seq: 905, body_sha256: hex("1", 64), hash: hex("2", 64), op: "answer", device_id: "7c1e2b9a40d3",
          answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", message_id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", write_id: null },
        { seq: 906, body_sha256: hex("4", 64), hash: hex("5", 64), op: "message", device_id: null, answer_id: null,
          message_id: "m-1046", write_id: null },
        { seq: 907, body_sha256: hex("6", 64), hash: hex("7", 64), op: "read", device_id: "7c1e2b9a40d3", answer_id: null,
          message_id: null, write_id: "9b2d6f4e-1a3c-4e5f-8a7b-6c5d4e3f2a1b" },
      ],
      head: 910, more: true, base: { seq: 800, hash: hex("3", 64) },
    });
    expect(r.counts).toEqual({ unread: 5, blocking: 3, rest: 2, badge: 4, check: 1, unreachable: { clio: 2 } });
    expect(r.server_time).toBe("2026-11-07T22:20:05.311Z");
  });

  it("aSyncResponseWithoutHealthHasNone", () => {
    const sync = `
      {"events": [], "next": 1, "head": 1, "more": false,
       "audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "${hex("0", 64)}"}},
       "roster": [], "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}},
       "server_time": "2026-11-07T22:20:05.311Z"}
      `;
    expect(decodeSyncResponse(parseJson(sync)).health).toBeNull();
    const withHealth = sync.replace('"server_time"', '"health": {}, "server_time"');
    expect(withHealth).not.toBe(sync);
    expect(decodeSyncResponse(parseJson(withHealth)).health).toEqual(noHealth());
  });

  it("theWholeSnapshotKeepsEveryFieldInItsPlace", () => {
    const h = decodeHealth(parseJson(HEALTH_JSON));
    expect(h).toEqual(health());
    expect(h.writes?.breaker.tripped).toBe(true);
    expect(h.writes?.paused[0]?.cause).toBe("router_drift");
    expect(h.builds?.[0]?.last_refresh?.cause).toBe("not_on_wifi");
    expect(h.reconciliation?.app_only).toBe(2);
    expect(h.router_copy?.drift).toBe(true);
  });

  it("optionalPartsOfTheSnapshotMayBeNullOrMissing", () => {
    const h = decodeHealth(parseJson(`
      {"gateway": {"env": "dev", "commit": "dev", "started_at": null},
       "scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 0, "hosts_ok": [], "hosts_failed": []},
       "hosts": [{"host": "hera", "reachable": true, "since": null, "open_items": 0, "blocking_items": 0}],
       "writes": {"enabled": true, "kill_switch": false, "breaker": {"tripped": false, "since": null, "cause": null},
                  "paused": [{"path": "conductor", "cause": null, "since": null}]},
       "router_copy": {"commit": "2222222222222222222222222222222222222222", "approved_at": null, "commits_since": 0,
                       "files_changed": 0, "drift": false},
       "notifier": {"state": "off", "since": null, "sent_today": 0, "limit": 500, "mode": "normal"},
       "builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": "dev", "profile_expires_at": null, "approved": false,
                   "last_refresh": null}]}
      `));
    expect([h.at, h.sources, h.executors, h.reconciliation]).toEqual([null, null, null, null]);
    expect([h.gateway?.started_at, h.scanner?.last_pass_at, h.hosts?.[0]?.since]).toEqual([null, null, null]);
    expect(h.writes?.paused).toEqual([{ path: "conductor", cause: null, since: null }]);
    expect(h.writes?.breaker.since).toBeNull();
    expect([h.router_copy?.approved_at, h.notifier?.since, h.builds?.[0]?.profile_expires_at]).toEqual([null, null, null]);
    expect(h.builds?.[0]?.last_refresh).toBeNull();
    // A refresh that did run, with no time on it. The Swift decodes a LastRefresh by itself; here one is read as a build's.
    const refreshed = decodeHealth(parseJson(`
      {"builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": "dev", "profile_expires_at": null, "approved": false,
                   "last_refresh": {"at": null, "status": "failed", "cause": null}}]}
      `));
    expect(refreshed.builds?.[0]?.last_refresh).toEqual({ at: null, status: "failed", cause: null });
  });

  // SR4 of the residual round: a dictionary's key is data (a host's name, a source's), and a place is
  // written to the page's console (net/sync.ts's faultReport). So no place names one.
  it("noPlaceNamesADictionarysKey", () => {
    const counts = (unreachable: string): string => '{"unread": 3, "blocking": 1, "rest": 2, "badge": 1, "check": 0, "unreachable": ' + unreachable + "}";
    // The re-reviewer's probe: a page whose counts cannot be read for one host's rows.
    const page = '{"events": [], "next": 1, "head": 1, "more": false, "audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "'
      + hex("0", 64) + '"}}, "roster": [], "counts": ' + counts('{"a-host-name": "3"}') + ', "health": null, "server_time": "2026-11-07T22:20:05.311Z"}';
    const cases: [() => unknown, string][] = [
      [() => decodeCounts(parseJson(counts('{"a-host-name": "3"}')), "counts"), "typeMismatch at counts.unreachable"],
      [() => decodeCounts(parseJson(counts('{"clio": 2, "a-host-name": null}')), "counts"), "valueNotFound at counts.unreachable"],
      [() => decodeCounts(parseJsonByParts(counts('{"a-host-name": 1.5}')), "counts"), "dataCorrupted at counts.unreachable"],
      [() => decodeHealth(parseJson('{"sources": {"a-source-name": 7}}'), "health"), "typeMismatch at health.sources"],
      [() => decodeHealth(parseJson('{"executors": {"a-path-name": "2"}}'), "health"), "typeMismatch at health.executors"],
      [() => decodeSyncResponse(parseJson(page)), "typeMismatch at counts.unreachable"],
    ];
    for (const [read, expected] of cases) {
      const error = refusal(read, expected);
      expect([error.message, error.path, /name/.test(error.message)], expected).toEqual([expected, expected.slice(expected.indexOf(" at ") + 4), false]);
    }
  });

  it("dictionariesKeepTheirKeysAsTheyArrived", () => {
    // A dictionary's keys are data, and they must come back as the gateway wrote them: Health's sources
    // (router_store) and executors, and Counts' unreachable, whose keys are host names.
    const h = decodeHealth(parseJson(`
      {"sources": {"router_store": "ok", "camelKey": "stale"}, "executors": {"some_path": 2, "otherPath": 1}}
      `));
    expect(h.sources).toEqual({ router_store: "ok", camelKey: "stale" });
    expect(h.executors).toEqual({ some_path: 2, otherPath: 1 });
    const c = decodeCounts(parseJson(`
      {"unread": 3, "blocking": 1, "rest": 2, "badge": 1, "check": 0, "unreachable": {"host_one": 2, "hostTwo": 1}}
      `));
    expect(c.unreachable).toEqual({ host_one: 2, hostTwo: 1 });
    expect(Object.keys(h.sources ?? {})).toEqual(["router_store", "camelKey"]);
    expect(Object.keys(h.executors ?? {})).toEqual(["some_path", "otherPath"]);
    expect(Object.keys(c.unreachable)).toEqual(["host_one", "hostTwo"]);
  });

  it("argsAreAbsentNullOrAnObject", () => {
    function detail(args: string): Refusal["error"] {
      return decodeRefusal(parseJson('{"error": {"code": "item_changed", "reason": "Item changed: look again."' + args + "}}")).error;
    }
    // Absent and null are one here: a key the gateway leaves out reads as null (C0.2).
    expect(detail("").args).toBeNull();
    expect(detail(', "args": null').args).toBeNull();
    expect(detail(', "args": {}').args).toEqual({});
    expect(detail(', "args": {"oldest": 900, "head": 2000, "some_key": [1, null]}').args).toEqual({ oldest: 900, head: 2000, some_key: [1, null] });
    expect(detail("").retry_after_s).toBeNull();
    expect(detail(', "retry_after_s": null').retry_after_s).toBeNull();
    expect(detail(', "retry_after_s": 12').retry_after_s).toBe(12);
  });

  it("aRefusalCarriesItsLineAndWhatBesideIt", () => {
    const body = decodeRefusal(parseJson(`
      {"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null},
       "winner": {"by": "worker", "device_id": "7c1e2b9a40d3", "via": "iphone", "choice": "2", "at": "2026-11-07T22:19:58.000Z"},
       "receipt": {"state": "held", "code": "held", "text": "Answered 2 \u00B7 Undo", "at": null}}
      `));
    expect([body.error.code, body.error.reason]).toEqual(["already_answered", "Already answered on Discord: 2."]);
    expect([body.error.args, body.error.retry_after_s]).toEqual([{ key: "2" }, null]);
    expect(body.winner).toEqual({ by: "worker", device_id: "7c1e2b9a40d3", via: "iphone", choice: "2", at: "2026-11-07T22:19:58.000Z" });
    expect(body.receipt).toEqual({ state: "held", code: "held", text: "Answered 2 \u00B7 Undo", at: null });
    const plain = decodeRefusal(parseJson(`
      {"error": {"code": "malformed", "reason": "Malformed request.", "args": {}, "retry_after_s": null}}
      `));
    expect([plain.winner, plain.receipt]).toEqual([null, null]);
    expect(plain).not.toEqual(body);
    expect(plain).toEqual({ error: { code: "malformed", reason: "Malformed request.", args: {}, retry_after_s: null }, winner: null, receipt: null });
    const future = decodeRefusal(parseJson(`
      {"error": {"code": "x", "reason": "y"},
       "winner": {"by": "someone-new", "device_id": null, "via": null, "choice": null, "at": "2026-11-07T22:19:58.000Z"}}
      `));
    expect(future.winner?.by).toBe("someone-new");
    expect(isKnown(KNOWN.answerBy, future.winner?.by ?? "")).toBe(false);
  });

  // Of the Swift test's five answers, the two whose calls a browser makes:
  // the approval of the router's commit (C3.5, `decodeRouterApproved`) and
  // the pairing's 202 (C6.2, `decodePairAccepted`), each with the Swift's
  // document and every field in its place, a time being the string it came
  // as. Its lines on the refresh's answer, on the device a roster act
  // answers with and on the breaker's two answers have no counterpart: no
  // browser asks for a refresh, approves or revokes a device, or resets the
  // breaker (the design, 5.5: the terminal's), so the web reads none of the
  // three, and `NoContent` is no type here.
  it("theApprovalPairingAndRosterAnswersKeepEveryField", () => {
    const approved = decodeRouterApproved(parseJson(`
      {"commit": "${hex("a", 40)}", "approved_at": "2026-11-07T22:20:05.000Z", "audit_seq": 905}
      `));
    expect(approved).toStrictEqual({ commit: hex("a", 40), approved_at: "2026-11-07T22:20:05.000Z", audit_seq: 905 });
    const pair = decodePairAccepted(parseJson(`
      {"device_id": "7c1e2b9a40d3", "state": "pending", "awaiting": ["terminal", "device"], "comparison_code": "239620",
       "gateway": "hera", "env": "dev"}
      `));
    expect(pair).toStrictEqual({ device_id: "7c1e2b9a40d3", state: "pending", awaiting: ["terminal", "device"], comparison_code: "239620",
      gateway: "hera", env: "dev" });
  });

  // The Swift test's first lines are on the pane's answer, which the plan that builds that call owes.
  it("textStaysAsReceived", () => {
    // C0.4: nothing here normalizes, trims or escapes a string again, so a combining mark, an astral character, U+2028
    // and Markdown stay as they came. A string here is compared by its code units, so toBe shows any change.
    const text = "e\u0301 \u{1F600} line\u2028break **x** _y_ `z` [a](b)  ";
    expect(text.normalize("NFC")).not.toBe(text);
    expect(text.trim()).not.toBe(text);
    const sent = { ...object(MESSAGE_JSON), text, ask: text };
    const again = decodeChatMessage(parseJson(JSON.stringify(sent)));
    expect([again.text, again.ask]).toEqual([text, text]);
    expect(Array.from(again.text ?? "")).toEqual(Array.from(text));
    const refused = decodeRefusal(parseJson(JSON.stringify({ error: { code: "x", reason: text, args: {} } })));
    expect(refused.error.reason).toBe(text);
  });

  // The router's review, of the Swift test's two: the builds review is not
  // carried over (the web design, section 8). Where the Swift ignores the
  // approval's time, who approved and the drift, the web keeps each as sent:
  // no value of the review is ignored here. Then the sample `router`.
  it("theReviewsKeepCommitsAndDiffsAndIgnoreTheRest", () => {
    const router = decodeRouterReview(parseJson(`
      {"approved": {"commit": "${hex("a", 40)}", "approved_at": "2026-11-06T12:00:00.000Z", "approved_by": "terminal"},
       "head": "${hex("b", 40)}",
       "commits": [{"commit": "${hex("b", 40)}", "subject": "fix(discord): route contextual prose questions into source discussions",
                    "at": "2026-11-07T21:00:00.000Z"}],
       "files": [{"path": "director/direct_threads.py", "approved_sha256": "${hex("c", 64)}",
                  "head_sha256": "${hex("d", 64)}", "diff": "@@ -1 +1 @@\\n-a\\n+b\\n", "diff_truncated": true, "diff_altered": true}],
       "drift": {"files": false, "stores": false}}
      `));
    expect(router).toEqual({
      approved: { commit: hex("a", 40), approved_at: "2026-11-06T12:00:00.000Z", approved_by: "terminal" }, head: hex("b", 40),
      commits: [{ commit: hex("b", 40), subject: "fix(discord): route contextual prose questions into source discussions", at: "2026-11-07T21:00:00.000Z" }],
      files: [{ path: "director/direct_threads.py", approved_sha256: hex("c", 64), head_sha256: hex("d", 64), diff: "@@ -1 +1 @@\n-a\n+b\n",
        diff_truncated: true, diff_altered: true }],
      drift: { files: false, stores: false },
    });
    // A file one side lacks, an optional copy file HEAD adds or drops, has `null` for that side's hash (C3.2).
    const sides = decodeRouterReview(parseJson(`
      {"approved": {"commit": "${hex("a", 40)}", "approved_at": "2026-11-06T12:00:00.000Z", "approved_by": "terminal"},
       "head": "${hex("b", 40)}", "commits": [],
       "files": [{"path": "director/command_judge.py", "approved_sha256": null, "head_sha256": "${hex("d", 64)}",
                  "diff": "+x\\n", "diff_truncated": false, "diff_altered": false},
                 {"path": "director/turn_reader.py", "approved_sha256": "${hex("c", 64)}", "head_sha256": null,
                  "diff": "-x\\n", "diff_truncated": false, "diff_altered": true}],
       "drift": {"files": false, "stores": false}}
      `));
    expect(sides.files).toEqual([
      { path: "director/command_judge.py", approved_sha256: null, head_sha256: hex("d", 64), diff: "+x\n", diff_truncated: false, diff_altered: false },
      { path: "director/turn_reader.py", approved_sha256: hex("c", 64), head_sha256: null, diff: "-x\n", diff_truncated: false, diff_altered: true },
    ]);
    // The sample: one commit, a head it does not list, and the two files one side lacks, each with its diff as sent.
    const served = decodeRouterReview(parseJson(fixture("router")));
    expect([served.approved, served.head]).toEqual([{ commit: "5c7dd70579944159c140abf02bf4e6a3dbaa33d7", approved_at: "2026-11-07T20:00:00.000Z",
      approved_by: "terminal" }, "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d"]);
    expect(served.commits).toEqual([{ commit: "2f9b1d6e4a8c0357e1b9d4f6a2c8e0b5d7f3a1c9",
      subject: "fix(discord): route contextual prose questions into source discussions", at: "2026-11-07T21:00:00.000Z" }]);
    expect(served.files).toEqual([
      { path: "director/command_judge.py", approved_sha256: null, head_sha256: "3f7a1c9e5b2d8064a1c3e5f7092b4d6e8f0a2c4e6b8d0f1a3c5e7b9d1f305a7c",
        diff: "diff --git a/director/command_judge.py b/director/command_judge.py\nnew file mode 100644\nindex 0000000..7d2c1e9\n--- /dev/null\n"
          + '+++ b/director/command_judge.py\n@@ -0,0 +1,3 @@\n+"""Judges the command a session asks to run."""\n+\n+JUDGMENT_LOG = "command-judgments.jsonl"\n',
        diff_truncated: false, diff_altered: false },
      { path: "director/turn_reader.py", approved_sha256: "b6e0d4a8c2f1957e3b5d7f9a1c3e5072946b8d0f2a4c6e8b0d1f3a5c7e9b2d4f", head_sha256: null,
        diff: "diff --git a/director/turn_reader.py b/director/turn_reader.py\ndeleted file mode 100644\nindex 4b8f0a2..0000000\n"
          + '--- a/director/turn_reader.py\n+++ /dev/null\n@@ -1,3 +0,0 @@\n-"""Reads the newest message of an idle pane."""\n-\n-READER_TIMEOUT_S = 30\n',
        diff_truncated: false, diff_altered: false },
    ]);
    expect(served.drift).toEqual({ files: false, stores: false });
  });
});

// The samples of WireModelsDamageTests.swift.

const DAMAGE_DEVICE_JSON = `
{"device_id": "7c1e2b9a40d3", "name": "iPhone", "platform": "ios", "key_storage": "secure-enclave", "state": "active",
 "awaiting": [], "paired_at": "2026-11-05T18:00:00.000Z", "revoked_at": null, "approved_by": "terminal",
 "sig_key_sha256": "${hex("a", 64)}", "roster_key_sha256": "${hex("b", 64)}", "build": null}
`;

function damageDevice(): Device {
  return {
    device_id: "7c1e2b9a40d3", name: "iPhone", platform: "ios", key_storage: "secure-enclave", roster_guard: null, state: "active",
    awaiting: [], paired_at: "2026-11-05T18:00:00.000Z", revoked_at: null, approved_by: "terminal", sig_key_sha256: hex("a", 64),
    roster_key_sha256: hex("b", 64), build: null, rekey_pending: false,
  };
}

function damageAudit(): AuditPage {
  return {
    records: [{ seq: 905, body_sha256: "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6",
      hash: "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b", op: "answer", device_id: "7c1e2b9a40d3",
      answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", message_id: null, write_id: null }],
    head: 905, more: false, base: { seq: 0, hash: hex("0", 64) },
  };
}

function damageCounts(): Counts {
  return { unread: 44, blocking: 12, rest: 32, badge: 9, check: 1, unreachable: { clio: 11 } };
}

const ROSTER_EVENT = `{"seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "roster", "data": ${DAMAGE_DEVICE_JSON}}`;

// A page with an item event and a roster event, one audit record, the roster and the counts, and health as given.
function page(healthText: string): string {
  return `
{"events": [{"seq": 1042, "at": "2026-11-07T22:08:10.000Z", "type": "item", "data": ${fixture("c17-poll")}},
            ${ROSTER_EVENT}],
 "next": 1043, "head": 1043, "more": false,
 "audit": {"records": [{"seq": 905, "body_sha256": "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6",
                        "hash": "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b", "op": "answer",
                        "device_id": "7c1e2b9a40d3", "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null}],
           "head": 905, "more": false, "base": {"seq": 0, "hash": "${hex("0", 64)}"}},
 "roster": [${DAMAGE_DEVICE_JSON}],
 "counts": {"unread": 44, "blocking": 12, "rest": 32, "badge": 9, "check": 1, "unreachable": {"clio": 11}},
 "health": ${healthText}, "server_time": "2026-11-07T22:20:05.311Z"}
`;
}

// router_copy before the first approval, when there is no approved commit to name.
const UNAPPROVED_ROUTER_COPY = `
{"router_copy": {"commit": null, "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false}}
`;

const APPROVED_ROUTER_COPY = `
{"router_copy": {"commit": "${hex("2", 40)}", "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false}}
`;

// The scanner before any pass, the router copy before the first approval, the gateway whose commit git cannot read,
// and a device that reported no build (F19).
const HEALTH_WITH_LEGAL_NULLS = `
{"gateway": {"env": "dev", "commit": null, "started_at": "2026-11-07T22:00:00.000Z"},
 "scanner": {"last_pass_at": null, "last_pass_ok": null, "silent_s": null, "hosts_ok": [], "hosts_failed": []},
 "router_copy": {"commit": null, "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false},
 "builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": null, "profile_expires_at": null,
             "approved": false, "last_refresh": null}]}
`;

const ERROR = `
{"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null}
`;
const WINNER = '{"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}';
const RECEIPT = '{"state": "held", "code": "held", "text": "Answered 2 \u00B7 Undo", "at": null}';

// The text of the undecodable payload of an event of `type` whose data is `data`; no data at all for undefined.
function undecodable(type: string, data: JsonValue | undefined): string {
  const event: JsonObject = { seq: 1043, at: "2026-11-07T22:10:02.000Z", type };
  if (data !== undefined) event["data"] = data;
  const payload = decodeEvent(event).payload;
  if (payload.type !== "undecodable") throw new Error("a " + type + " event decoded its data");
  return payload.what;
}

describe("WireModelsDamageTests.swift", () => {
  it("theHealthBlocksLegalNullsAreRead", () => {
    const read = decodeSyncResponse(parseJson(page(HEALTH_WITH_LEGAL_NULLS))).health;
    if (read === null) throw new Error("the health block was not read");
    expect([read.gateway?.commit, read.gateway?.env]).toEqual([null, "dev"]);
    expect([read.scanner?.last_pass_ok, read.scanner?.silent_s, read.scanner?.hosts_ok]).toEqual([null, null, []]);
    expect([read.router_copy?.commit, read.router_copy?.drift]).toEqual([null, false]);
    expect([read.builds?.[0]?.commit, read.builds?.[0]?.name]).toEqual([null, "iPhone"]);
    expect(decodeHealth(parseJson(UNAPPROVED_ROUTER_COPY)).router_copy?.commit).toBeNull();
  });

  it("aHealthBlockThatCannotBeReadCostsTheSyncOnlyItsHealth", () => {
    // F19: router_copy.commit and scanner.silent_s null are legal (above); what stays damage is a key missing, a
    // time that is not one, a value of the wrong kind.
    const damaged: [string, string][] = [
      ["scanner.hosts_ok missing", '{"scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 0, "hosts_failed": []}}'],
      ["a time that is not one", '{"at": "yesterday"}'],
      ["not an object", '"ok"'],
    ];
    for (const [name, healthText] of damaged) {
      const r = decodeSyncResponse(parseJson(page(healthText)));
      expect(r.health, name).toBeNull();
      expect(seqs(r.events), name).toEqual([1042, 1043]);
      const first = payloadOf(r.events[0]);
      if (first.type !== "item") throw new Error(name + ": the first event lost its payload");
      expect(first.item.id, name).toBe("qna:2b3b5c56de32");
      expect(payloadOf(r.events[1]), name).toEqual({ type: "roster", device: damageDevice() });
      expect([r.next, r.head, r.more, parseWireTime(r.server_time)], name).toEqual([1043, 1043, false, 1794090005311]);
      expect(r.audit, name).toEqual(damageAudit());
      expect(r.roster, name).toEqual([damageDevice()]);
      expect(r.counts, name).toEqual(damageCounts());
    }
    // The same block with its commit is read whole: only what cannot be read is dropped.
    expect(decodeSyncResponse(parseJson(page(APPROVED_ROUTER_COPY))).health?.router_copy?.commit).toBe(hex("2", 40));
  });

  it("everyOtherKeyOfTheSyncStillFailsThePage", () => {
    const whole = page("{}");
    expect(decodeSyncResponse(parseJson(whole)).head).toBe(1043);
    const damaged: [string, string][] = [
      ["counts.badge null", whole.replace('"badge": 9', '"badge": null')],
      ["audit.base missing", whole.replace(', "base": {"seq": 0, "hash": "' + hex("0", 64) + '"}', "")],
      ["roster not a list", whole.replace('"roster": [' + DAMAGE_DEVICE_JSON + "]", '"roster": ' + DAMAGE_DEVICE_JSON)],
      ["server_time not a time", whole.replace('"server_time": "2026-11-07T22:20:05.311Z"', '"server_time": "now"')],
    ];
    for (const [name, text] of damaged) {
      expect(text, name + ": the sample did not change").not.toBe(whole);
      refusal(() => decodeSyncResponse(parseJson(text)), name);
    }
  });

  it("aStreamHealthFrameWithTheSameDefectFailsAlone", () => {
    // A health frame carries the snapshot by itself (C2.4, C10.1), and each frame is read on its own: the damaged one
    // throws, one frame that the stream's reader skips, and the frame after it reads as usual. (F19: a null commit is
    // no damage, so the damaged frame lacks a key.)
    const frames = [
      '{"scanner": {"last_pass_at": null, "last_pass_ok": false, "silent_s": 0, "hosts_failed": []}}',
      APPROVED_ROUTER_COPY,
    ];
    refusal(() => decodeHealth(parseJson(frames[0] ?? "")));
    expect(decodeHealth(parseJson(frames[1] ?? "")).router_copy?.commit).toBe(hex("2", 40));
  });

  it("aRefusalKeepsItsLineWhenTheWinnersTimeIsNull", () => {
    const winner = WINNER.replace('"at": "2026-11-07T22:19:58.000Z"', '"at": null');
    expect(winner).not.toBe(WINNER);
    const body = decodeRefusal(parseJson('{"error": ' + ERROR + ', "winner": ' + winner + "}"));
    expect([body.error.code, body.error.reason]).toEqual(["already_answered", "Already answered on Discord: 2."]);
    expect([body.error.args, body.error.retry_after_s]).toEqual([{ key: "2" }, null]);
    expect([body.winner, body.receipt]).toEqual([null, null]);
  });

  it("whatStandsBesideTheLineCostsOnlyItself", () => {
    // A receipt that cannot be read leaves the winner, and a winner that cannot be read leaves the receipt.
    const badReceipt = decodeRefusal(parseJson(`
      {"error": ${ERROR}, "winner": ${WINNER}, "receipt": {"state": null, "code": null, "text": "Held", "at": null}}
      `));
    expect([badReceipt.error.reason, badReceipt.receipt]).toEqual(["Already answered on Discord: 2.", null]);
    expect([badReceipt.winner?.by, badReceipt.winner?.choice]).toEqual(["discord", "2"]);
    const badWinner = decodeRefusal(parseJson('{"error": ' + ERROR + ', "winner": "discord", "receipt": ' + RECEIPT + "}"));
    expect([badWinner.error.reason, badWinner.winner]).toEqual(["Already answered on Discord: 2.", null]);
    expect(badWinner.receipt?.text).toBe("Answered 2 \u00B7 Undo");
    // The line itself is not optional: a body whose error cannot be read is not a refusal this build can show.
    refusal(() => decodeRefusal(parseJson('{"error": {"code": "already_answered"}, "winner": ' + WINNER + "}")));
    refusal(() => decodeRefusal(parseJson('{"winner": ' + WINNER + "}")));
  });

  it("aPositronItemsTextNeverReachesTheDescription", () => {
    // Text in a field that holds a time.
    const text = "Approve the board bring-up on clio before 18:00";
    const item = sample("c17-positron");
    item["since"] = text;
    const why = undecodable("item", item);
    expect(why).toBe("dataCorrupted at data.since");
    for (const part of [text, "Approve", "clio"]) expect(why).not.toContain(part);
    // Nor a key: a number that is no integer under a key that is text fails the payload at data.notified, as the Swift's does.
    const keyed = sample("c17-positron");
    keyed["notified"] = { [text]: "RATIO" };
    const page = JSON.stringify({ seq: 1043, at: "2026-11-07T22:10:02.000Z", type: "item", data: keyed }).replace('"RATIO"', "1.5");
    const payload = payloadOf(decodeEvent(parseJsonByParts(page)));
    if (payload.type !== "undecodable") throw new Error("the item was read");
    expect(payload.what).toBe("dataCorrupted at data.notified");
    for (const part of [text, "Approve", "clio"]) expect(payload.what).not.toContain(part);
    // Read whole, as a body of the client's own reading is, the document is refused, and that error names no place.
    expect(refusal(() => parseJson(page)).message).toBe("dataCorrupted");
  });

  it("eachKindOfDecodingErrorIsNamedWithItsPath", () => {
    function changed(change: (item: JsonObject) => void): JsonObject {
      const item = sample("c17-poll");
      change(item);
      return item;
    }
    const cases: [string, JsonValue, string][] = [
      ["item", changed((item) => { delete item["id"]; }), "keyNotFound at data.id"],
      ["item", changed((item) => { item["id"] = null; }), "valueNotFound at data.id"],
      ["item", changed((item) => { item["seq"] = "1042"; }), "typeMismatch at data.seq"],
      ["item", changed((item) => { ((item["options"] as JsonObject[])[1] as JsonObject)["recommended"] = "yes"; }),
        "typeMismatch at data.options[1].recommended"],
      ["item", changed((item) => { item["deadline"] = "Friday"; }), "dataCorrupted at data.deadline"],
      ["roster", { device_id: "7c1e2b9a40d3" }, "keyNotFound at data.name"],
      ["hold", "held", "typeMismatch at data"],
      ["message", null, "valueNotFound at data"],
    ];
    for (const [type, data, expected] of cases) expect(undecodable(type, data), expected).toBe(expected);
    // An event that is missing its data is named by the key it lacks.
    expect(undecodable("item", undefined)).toBe("keyNotFound at data");
    const missing = decodeEvent(parseJson('{"seq": 1, "at": "2026-11-07T22:10:03.000Z", "type": "item"}'));
    expect(missing.payload).toEqual({ type: "undecodable", what: "keyNotFound at data", itemId: null });
  });

  it("thePathRunsFromTheTopOfThePage", () => {
    // Within a sync page the path starts at the page: the event's place in events, then its data.
    const item = sample("c17-positron");
    item["since"] = "Approve the board bring-up on clio before 18:00";
    const event = JSON.stringify({ seq: 1043, at: "2026-11-07T22:10:02.000Z", type: "item", data: item });
    const whole = page("{}");
    const changedPage = whole.replace(ROSTER_EVENT, event);
    expect(changedPage).not.toBe(whole);
    const r = decodeSyncResponse(parseJson(changedPage));
    expect(payloadOf(r.events[1])).toEqual({ type: "undecodable", what: "dataCorrupted at events[1].data.since", itemId: "qna:7d0e4b1c9a2f" });
  });
});

describe("the web's devices, its health and the calls of pairing", () => {
  it("a web device reads with no roster key", () => {
    const d = decodeDevice(parseJson('{"device_id":"7c1e2b9a40d3","name":"Phone Safari","platform":"web","key_storage":"webcrypto","roster_guard":"none","state":"active","awaiting":[],"paired_at":"2026-11-16T20:00:00.000Z","revoked_at":null,"approved_by":"terminal","sig_key_sha256":"698bea63dc44a344663ff1429aea10842df27b6b991ef25866b2c6c02cdcc5be","roster_key_sha256":"","build":{"commit":"' + "a".repeat(64) + '","profile_expires_at":null}}'));
    expect(d.platform).toBe("web");
    expect(d.roster_key_sha256).toBeNull();
    expect(d.rekey_pending).toBe(false);
  });

  it("health carries the bundle the gateway serves", () => {
    const h = decodeHealth(parseJson('{"gateway":{"env":"dev","commit":null,"started_at":null},"web":{"bundle":"' + "b".repeat(64) + '","origin":"http://127.0.0.1:7444"}}'));
    expect(h.web).toEqual({ bundle: "b".repeat(64), origin: "http://127.0.0.1:7444" });
    expect(h.gateway?.env).toBe("dev");
    expect(decodeHealth(parseJson("{}")).web).toBeNull();
  });

  it("a refusal that is not C0.6's reads as the device's own line", () => {
    expect(unreadableRefusal(502)).toEqual({ error: { code: "", reason: "Not sent: hera refused (502)", args: null, retry_after_s: null }, winner: null, receipt: null });
    expect(() => decodeRefusal(parseJson('{"error":"no"}'))).toThrow(DecodeError);
  });

  it("the pairing's answer is checked before it is believed", () => {
    const ok = '{"device_id":"7c1e2b9a40d3","state":"pending","awaiting":["terminal"],"comparison_code":"000353","gateway":"hera","env":"dev"}';
    expect(decodePairAccepted(parseJson(ok)).comparison_code).toBe("000353");
    for (const bad of [ok.replace("000353", "353"), ok.replace("000353", "00035a"), ok.replace("7c1e2b9a40d3", "7C1E2B9A40D3")])
      expect(() => decodePairAccepted(parseJson(bad))).toThrow(DecodeError);
  });
});

describe("the models' own rules", () => {
  // J82: the Inbox page's three sections are headed by three numbers of the
  // gateway's, the stream's items by what each is. A gateway older than that
  // sends none, and so do the counts a device kept from one: each is then
  // left out of what is read, never made 0, and the counts read as they
  // always did. One that is sent and is no integer fails the counts, as any
  // other of its numbers does.
  it("theSectionsCountsAreReadWhereTheGatewaySendsThemAndLeftOutWhereItDoesNot", () => {
    const base = '"unread": 5, "blocking": 3, "rest": 2, "badge": 4, "check": 1, "unreachable": {}';
    const read = (more: string): ReturnType<typeof decodeCounts> => decodeCounts(parseJson("{" + base + more + "}"), "counts");
    const older = { unread: 5, blocking: 3, rest: 2, badge: 4, check: 1, unreachable: {} };
    expect(read(', "questions": 2, "chats": 1, "notices": 2')).toEqual({ ...older, questions: 2, chats: 1, notices: 2 });
    expect(read(', "questions": 0, "chats": 0, "notices": 0')).toEqual({ ...older, questions: 0, chats: 0, notices: 0 });
    const none = read("");
    expect([none, Object.keys(none).sort()]).toEqual([older, ["badge", "blocking", "check", "rest", "unreachable", "unread"]]);
    // A null is a key left out (C0.2), and each of the three is read by itself.
    const some = read(', "questions": null, "chats": 4');
    expect(["questions" in some, some.chats, "notices" in some]).toEqual([false, 4, false]);
    for (const [more, expected] of [[', "chats": "1"', "typeMismatch at counts.chats"], [', "notices": 1.5', "dataCorrupted at counts.notices"],
      [', "questions": {}', "typeMismatch at counts.questions"]] as const)
      expect(refusal(() => decodeCounts(parseJsonByParts("{" + base + more + "}"), "counts"), expected).message, expected).toBe(expected);
    // A sync page carries them in its counts, and a stream's `counts` frame is read by the same reader (net/sse.ts).
    const page = decodeSyncResponse(parseJson('{"events": [], "next": 1, "head": 1, "more": false, "audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "'
      + "0".repeat(64) + '"}}, "roster": [], "counts": {' + base + ', "questions": 3, "chats": 1, "notices": 1}, "health": null, "server_time": "2026-11-07T22:20:05.311Z"}'));
    expect([page.counts.questions, page.counts.chats, page.counts.notices]).toEqual([3, 1, 1]);
  });

  it("a device's roster key is null when it is missing, null or empty, and a key that is sent is kept", () => {
    const sent = object(DAMAGE_DEVICE_JSON);
    for (const none of [null, ""]) expect(decodeDevice({ ...sent, roster_key_sha256: none }).roster_key_sha256, JSON.stringify(none)).toBeNull();
    const without = object(DAMAGE_DEVICE_JSON);
    delete without["roster_key_sha256"];
    expect(decodeDevice(without).roster_key_sha256).toBeNull();
    expect(decodeDevice(sent).roster_key_sha256).toBe(hex("b", 64));
    expect(refusal(() => decodeDevice({ ...sent, roster_key_sha256: 7 })).message).toBe("typeMismatch at roster_key_sha256");
    // The signing key's hash is required, as every device has a signing key.
    expect(refusal(() => decodeDevice({ ...sent, sig_key_sha256: null })).message).toBe("valueNotFound at sig_key_sha256");
  });

  it("a device's guard and its rekey are read when the gateway sends them, and its build is kept as it came", () => {
    const sent = decodeDevice({ ...object(DAMAGE_DEVICE_JSON), roster_guard: "user-presence", rekey_pending: true,
      build: { commit: hex("a", 64), profile_expires_at: null, later: [1] } });
    expect([sent.roster_guard, sent.rekey_pending]).toEqual(["user-presence", true]);
    expect(sent.build).toEqual({ commit: hex("a", 64), profile_expires_at: null, later: [1] });
    expect(decodeDevice({ ...object(DAMAGE_DEVICE_JSON), rekey_pending: null }).rekey_pending).toBe(false);
    expect(decodeDevice({ ...object(DAMAGE_DEVICE_JSON), build: "dev" }).build).toBe("dev");
    expect(refusal(() => decodeDevice({ ...object(DAMAGE_DEVICE_JSON), rekey_pending: "yes" })).message).toBe("typeMismatch at rekey_pending");
  });

  it("a capability the copy does not name reads false, and one it names is read", () => {
    function capabilities(text: string): unknown {
      const copy = '{"router_copy": {"commit": null, "approved_at": null, "commits_since": 0, "files_changed": 0, "drift": false, "capabilities": ';
      return decodeHealth(parseJson(copy + text + "}}")).router_copy?.capabilities;
    }
    expect(capabilities('{"r1": true, "r2": false, "r6": true, "r8": true, "no_then_chat": true, "handover": true}'))
      .toEqual({ r1: true, r2: false, r6: true, r8: true, no_then_chat: true, handover: true });
    expect(capabilities('{"r1": true, "r2": true, "r6": false, "r8": true}'))
      .toEqual({ r1: true, r2: true, r6: false, r8: true, no_then_chat: false, handover: false });
    expect(capabilities('{"handover": true}')).toEqual({ r1: false, r2: false, r6: false, r8: false, no_then_chat: false, handover: true });
    expect(capabilities("{}")).toEqual({ r1: false, r2: false, r6: false, r8: false, no_then_chat: false, handover: false });
    expect(capabilities("null")).toBeNull();
    expect(refusal(() => capabilities('{"r1": "yes"}')).message).toBe("typeMismatch at router_copy.capabilities.r1");
  });

  it("a snapshot names the place of what it cannot read: a member by its index, a dictionary's value by the dictionary's place", () => {
    const host = '{"host": "hera", "reachable": true, "since": null, "open_items": 0, "blocking_items": 0}';
    const cases: [string, string][] = [
      ['{"hosts": [' + host + ", null]}", "valueNotFound at hosts[1]"],
      ['{"hosts": [7]}', "typeMismatch at hosts[0]"],
      ['{"hosts": {}}', "typeMismatch at hosts"],
      ['{"hosts": [' + host.replace('"open_items": 0, ', "") + "]}", "keyNotFound at hosts[0].open_items"],
      ['{"sources": {"router_store": "ok", "catalog": 7}}', "typeMismatch at sources"],
      ['{"executors": {"router": null}}', "valueNotFound at executors"],
      ['{"scanner": {"last_pass_at": null, "last_pass_ok": "yes", "silent_s": 0, "hosts_ok": [], "hosts_failed": []}}',
        "typeMismatch at scanner.last_pass_ok"],
      ['{"writes": {"enabled": true, "kill_switch": false, "breaker": {"tripped": false}, "paused": [{"cause": null}]}}',
        "keyNotFound at writes.paused[0].path"],
    ];
    for (const [text, expected] of cases) expect(refusal(() => decodeHealth(parseJson(text))).message, expected).toBe(expected);
    expect(refusal(() => decodeHealth(parseJson('{"at": "yesterday"}'), "health")).message).toBe("dataCorrupted at health.at");
    expect(refusal(() => decodeHealth(null, "health")).message).toBe("valueNotFound at health");
    expect(decodeHealth(parseJson('{"hosts": [' + host + '], "builds": null}'))).toEqual({ ...noHealth(),
      hosts: [{ host: "hera", reachable: true, since: null, open_items: 0, blocking_items: 0 }] });
  });

  it("the web block must be whole, and a block that is not costs a sync page its health alone", () => {
    expect(refusal(() => decodeHealth(parseJson('{"web": {"bundle": "' + hex("b", 64) + '"}}'))).message).toBe("keyNotFound at web.origin");
    expect(refusal(() => decodeHealth(parseJson('{"web": "' + hex("b", 64) + '"}'))).message).toBe("typeMismatch at web");
    expect(decodeHealth(parseJson('{"web": null}')).web).toBeNull();
    const r = decodeSyncResponse(parseJson(page('{"web": {"bundle": 7, "origin": "http://127.0.0.1:7444"}}')));
    expect([r.health, r.head]).toEqual([null, 1043]);
  });

  it("the fleet frame is the fleet's revision and the gateway's clock", () => {
    expect(decodeFleetFrame(parseJson('{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}'))).toEqual({ fleet_rev: 13, at: "2026-11-07T22:10:10.000Z" });
    expect(decodeFleetFrame(parseJson('{"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z","later":true}'))).toEqual({ fleet_rev: 13, at: "2026-11-07T22:10:10.000Z" });
    expect(refusal(() => decodeFleetFrame(parseJson('{"fleet_rev":null,"at":"2026-11-07T22:10:10.000Z"}'))).message).toBe("valueNotFound at fleet_rev");
    expect(refusal(() => decodeFleetFrame(parseJson('{"fleet_rev":13,"at":"now"}'))).message).toBe("dataCorrupted at at");
    expect(refusal(() => decodeFleetFrame(parseJson("[13]"))).message).toBe("typeMismatch");
  });

  it("an event keeps its type as sent, and the data of a type this build does not list is never read", () => {
    const e = decodeEvent(parseJson('{"seq": 7, "at": "2026-11-07T22:10:03.000Z", "type": "Item", "data": {"id": 7}}'));
    expect(e).toEqual({ seq: 7, at: "2026-11-07T22:10:03.000Z", type: "Item", payload: { type: "unknown", name: "Item" } });
    const read = decodeEvent({ seq: 8, at: "2026-11-07T22:10:03.000Z", type: "hold", data: object(HOLD_JSON) });
    expect(read).toEqual({ seq: 8, at: "2026-11-07T22:10:03.000Z", type: "hold", payload: { type: "hold", hold: hold() } });
    // An envelope that cannot be read throws, and names its place under the path it was given.
    expect(refusal(() => decodeEvent({ seq: 1.5, at: "2026-11-07T22:10:03.000Z", type: "item" }, "events[4]")).message)
      .toBe("dataCorrupted at events[4].seq");
    expect(refusal(() => decodeEvent(null, "events[4]")).message).toBe("valueNotFound at events[4]");
  });

  it("a message's delivery and a hold's reason are read whole or the model is not read", () => {
    const badDelivery = { ...object(MESSAGE_JSON), delivery: { ...object(DELIVERY_JSON), sent_at: "14:20" } };
    expect(refusal(() => decodeChatMessage(badDelivery, "data")).message).toBe("dataCorrupted at data.delivery.sent_at");
    const badReason = { ...object(HOLD_JSON), reason: { code: "gateway_restarted", text: "Not sent: gateway restarted" } };
    expect(refusal(() => decodeHold(badReason, "data")).message).toBe("keyNotFound at data.reason.at");
    const badTarget = { ...object(HOLD_JSON), targets: ["qna:aaaaaaaaaaaa", 7] };
    expect(refusal(() => decodeHold(badTarget)).message).toBe("typeMismatch at targets[1]");
  });

  it("the counts are six numbers and the rows of each unreachable host, and a counts frame is read by itself", () => {
    const text = '{"unread":45,"blocking":13,"rest":32,"badge":10,"check":1,"unreachable":{"clio":11}}';
    expect(decodeCounts(parseJson(text))).toEqual({ unread: 45, blocking: 13, rest: 32, badge: 10, check: 1, unreachable: { clio: 11 } });
    expect(refusal(() => decodeCounts(parseJson(text.replace('"clio":11', '"clio":"11"')), "counts")).message)
      .toBe("typeMismatch at counts.unreachable");
    expect(refusal(() => decodeCounts(parseJson(text.replace('"check":1,', "")))).message).toBe("keyNotFound at check");
    // A host may bear a name that every object inherits, and its rows are still its own.
    const odd = decodeCounts(parseJson(text.replace('"clio":11', '"__proto__":2,"constructor":3')));
    expect(Object.entries(odd.unreachable)).toEqual([["__proto__", 2], ["constructor", 3]]);
  });

  it("a sync page names the place of what fails it, and a device of the roster that cannot be read fails the page", () => {
    const whole = page("{}");
    const badRoster = whole.replace('"roster": [' + DAMAGE_DEVICE_JSON + "]", '"roster": [' + DAMAGE_DEVICE_JSON + ', {"device_id": "7c1e2b9a40d3"}]');
    expect(badRoster).not.toBe(whole);
    expect(refusal(() => decodeSyncResponse(parseJson(badRoster))).message).toBe("keyNotFound at roster[1].name");
    const badRecord = whole.replace('"op": "answer",', "");
    expect(badRecord).not.toBe(whole);
    expect(refusal(() => decodeSyncResponse(parseJson(badRecord), "page")).message).toBe("keyNotFound at page.audit.records[0].op");
    expect(refusal(() => decodeSyncResponse({ ...object(whole), events: {} })).message).toBe("typeMismatch at events");
    expect(refusal(() => decodeSyncResponse(parseJson("[]"))).message).toBe("typeMismatch");
  });

  it("the open items keep their head, and a list that is none fails the answer", () => {
    expect(decodeOpenItems(parseJson('{"items": [], "head": 0}'))).toEqual({ items: [], head: 0 });
    expect(refusal(() => decodeOpenItems(parseJson('{"items": []}'))).message).toBe("keyNotFound at head");
    expect(refusal(() => decodeOpenItems(parseJson('{"items": {}, "head": 1}'))).message).toBe("typeMismatch at items");
  });

  it("the pairing's answer keeps every field, and may come without its gateway and its env", () => {
    const pair = decodePairAccepted(parseJson(`
      {"device_id": "7c1e2b9a40d3", "state": "pending", "awaiting": ["terminal", "device"], "comparison_code": "239620",
       "gateway": "hera", "env": "dev"}
      `));
    expect(pair).toEqual({ device_id: "7c1e2b9a40d3", state: "pending", awaiting: ["terminal", "device"], comparison_code: "239620",
      gateway: "hera", env: "dev" });
    const bare = decodePairAccepted(parseJson('{"device_id": "7c1e2b9a40d3", "state": "pending", "awaiting": [], "comparison_code": "239620"}'));
    expect([bare.gateway, bare.env]).toEqual([null, null]);
    const ok = '{"device_id":"7c1e2b9a40d3","state":"pending","awaiting":["terminal"],"comparison_code":"000353","gateway":"hera","env":"dev"}';
    expect(refusal(() => decodePairAccepted(parseJson(ok.replace("000353", "353")))).message).toBe("dataCorrupted at comparison_code");
    expect(refusal(() => decodePairAccepted(parseJson(ok.replace("000353", "0003530")))).message).toBe("dataCorrupted at comparison_code");
    expect(refusal(() => decodePairAccepted(parseJson(ok.replace("000353", "\u0660\u0660\u0660\u0663\u0665\u0663")))).message)
      .toBe("dataCorrupted at comparison_code");
    expect(refusal(() => decodePairAccepted(parseJson(ok.replace('"000353"', "353")))).message).toBe("typeMismatch at comparison_code");
    expect(refusal(() => decodePairAccepted(parseJson(ok.replace("7c1e2b9a40d3", "7C1E2B9A40D3")))).message).toBe("dataCorrupted at device_id");
  });

  it("a refusal's line survives whatever stands beside it, and a body that is no object is no refusal", () => {
    const error = '{"code": "item_changed", "reason": "Item changed: look again."}';
    for (const beside of ['"winner": 7', '"winner": {"by": 7}', '"receipt": []', '"receipt": {"state": "held", "at": "now"}']) {
      const body = decodeRefusal(parseJson('{"error": ' + error + ", " + beside + "}"));
      expect(body, beside).toEqual({ error: { code: "item_changed", reason: "Item changed: look again.", args: null, retry_after_s: null },
        winner: null, receipt: null });
    }
    expect(refusal(() => decodeRefusal(parseJson("[]"))).message).toBe("typeMismatch");
    expect(refusal(() => decodeRefusal(parseJson('{"error": {"code": 409, "reason": "x"}}'))).message).toBe("typeMismatch at error.code");
    expect(refusal(() => decodeRefusal(parseJson('{"error": {"code": "x", "reason": null}}'))).message).toBe("valueNotFound at error.reason");
    expect(unreadableRefusal(409).error.reason).toBe("Not sent: hera refused (409)");
  });

  // The router review (C3.2, C3.5). What decides the approval is read
  // strictly: a flag that is missing never reads as false, and a commit or a
  // hash out of its form is refused at its place, since the head goes into
  // the approval's body. What hera may leave null reads null.
  it("a review is read whole or not at all, and its diff is the string it came as", () => {
    const file = { path: "a.py", approved_sha256: null, head_sha256: hex("d", 64), diff: "+x\n", diff_truncated: false, diff_altered: false };
    const whole = { approved: { commit: hex("a", 40), approved_at: "2026-11-06T12:00:00.000Z", approved_by: "device:7c1e2b9a40d3" }, head: hex("b", 40),
      commits: [{ commit: hex("b", 40), subject: "s", at: "2026-11-07T21:00:00.000Z" }], files: [file], drift: { files: true, stores: false } };
    const read = (changed: object) => decodeRouterReview(parseJson(JSON.stringify({ ...whole, ...changed })));
    expect(read({})).toEqual(whole);
    // Before the first approval, which is the terminal's, and for a repository with no head; a review that names no drift has none to show.
    expect(read({ approved: null, head: null, commits: [], files: [], drift: null }))
      .toEqual({ approved: null, head: null, commits: [], files: [], drift: null });
    const bare = decodeRouterReview(parseJson('{"commits": [], "files": []}'));
    expect(bare).toEqual({ approved: null, head: null, commits: [], files: [], drift: null });
    const cases: [object, string][] = [
      [{ files: [{ ...file, diff_altered: undefined }] }, "keyNotFound at files[0].diff_altered"],
      [{ files: [{ ...file, diff_altered: null }] }, "valueNotFound at files[0].diff_altered"],
      [{ files: [{ ...file, diff_altered: "false" }] }, "typeMismatch at files[0].diff_altered"],
      [{ files: [{ ...file, diff_truncated: undefined }] }, "keyNotFound at files[0].diff_truncated"],
      [{ files: [{ ...file, diff: null }] }, "valueNotFound at files[0].diff"],
      [{ files: [{ ...file, diff: ["+x"] }] }, "typeMismatch at files[0].diff"],
      [{ files: [file, { ...file, head_sha256: hex("D", 64) }] }, "dataCorrupted at files[1].head_sha256"],
      [{ files: [{ ...file, approved_sha256: hex("c", 63) }] }, "dataCorrupted at files[0].approved_sha256"],
      [{ files: [{ ...file, path: 7 }] }, "typeMismatch at files[0].path"],
      [{ files: null }, "valueNotFound at files"],
      [{ commits: undefined }, "keyNotFound at commits"],
      [{ commits: [{ commit: hex("b", 39), subject: "s", at: "2026-11-07T21:00:00.000Z" }] }, "dataCorrupted at commits[0].commit"],
      [{ commits: [{ commit: hex("b", 40), subject: "s", at: "yesterday" }] }, "dataCorrupted at commits[0].at"],
      [{ commits: [{ commit: hex("b", 40), at: "2026-11-07T21:00:00.000Z" }] }, "keyNotFound at commits[0].subject"],
      [{ head: hex("B", 40) }, "dataCorrupted at head"],
      [{ head: hex("b", 40) + "\n" }, "dataCorrupted at head"],
      [{ head: 7 }, "typeMismatch at head"],
      [{ approved: { ...whole.approved, commit: "HEAD" } }, "dataCorrupted at approved.commit"],
      [{ approved: { commit: hex("a", 40), approved_by: "terminal" } }, "keyNotFound at approved.approved_at"],
      [{ approved: "terminal" }, "typeMismatch at approved"],
      [{ drift: { files: false } }, "keyNotFound at drift.stores"],
      [{ drift: true }, "typeMismatch at drift"],
    ];
    for (const [changed, expected] of cases) expect(refusal(() => read(changed)).message, expected).toBe(expected);
    expect(refusal(() => decodeRouterReview(parseJson("[]"))).message).toBe("typeMismatch");
    expect(refusal(() => decodeRouterReview(null, "review")).message).toBe("valueNotFound at review");
    // A diff is kept exactly as JSON.parse gave it: nothing trims, normalizes or escapes it.
    const diff = " +e\u0301 \u{1F600}\u2028<b>&amp;</b>\r\n\t[a](b)  \n\n";
    expect(read({ files: [{ ...file, diff }] }).files[0]?.diff).toBe(diff);
    // The approval's answer (C3.5), with the Swift's values (`theApprovalPairingAndRosterAnswersKeepEveryField`, its first lines).
    expect(decodeRouterApproved(parseJson('{"commit": "' + hex("a", 40) + '", "approved_at": "2026-11-07T22:20:05.000Z", "audit_seq": 905}')))
      .toEqual({ commit: hex("a", 40), approved_at: "2026-11-07T22:20:05.000Z", audit_seq: 905 });
    const approvals: [string, string][] = [
      ['{"commit": 7}', "typeMismatch at commit"],
      ['{"commit": "' + hex("a", 40) + '", "audit_seq": 905}', "keyNotFound at approved_at"],
      ['{"commit": "' + hex("a", 40) + '", "approved_at": "2026-11-07T22:20:05.000Z", "audit_seq": -1}', "dataCorrupted at audit_seq"],
      ['{"commit": "main", "approved_at": "2026-11-07T22:20:05.000Z", "audit_seq": 905}', "dataCorrupted at commit"],
    ];
    for (const [text, expected] of approvals) expect(refusal(() => decodeRouterApproved(parseJson(text))).message, expected).toBe(expected);
    expect(refusal(() => decodeRouterApproved(null)).message).toBe("valueNotFound");
  });
});

// The closing wave's S8: a seq and a rev are whole numbers from 0 up wherever
// the wire carries one, and so are the two seqs a page is read by.
describe("a seq and a rev are never below zero (C2.1, C2.4)", () => {
  it("anEventAMessageAndAPageRefuseANegativeSeq", () => {
    const event = '{"seq": -1, "at": "2026-11-07T22:20:05.000Z", "type": "future", "data": {}}';
    expect(refusal(() => decodeEvent(parseJson(event), "events[0]")).message).toBe("dataCorrupted at events[0].seq");
    expect(decodeEvent(parseJson(event.replace("-1", "0"))).seq).toBe(0);
    for (const key of ["seq", "rev"]) {
      const text = MESSAGE_JSON.replace(key === "seq" ? '"seq": 1046' : '"rev": 2', '"' + key + '": -3');
      expect(text).not.toBe(MESSAGE_JSON);
      expect(refusal(() => decodeChatMessage(parseJson(text), "data"), key).message).toBe("dataCorrupted at data." + key);
    }
    const whole = '{"events": [], "next": 7, "head": 9, "more": true, "audit": {"records": [], "head": 0, "more": false, "base": {"seq": 0, "hash": "'
      + hex("0", 64) + '"}}, "roster": [], "counts": {"unread": 0, "blocking": 0, "rest": 0, "badge": 0, "check": 0, "unreachable": {}}, "health": null, "server_time": "2026-11-07T22:20:05.311Z"}';
    expect(decodeSyncResponse(parseJson(whole)).next).toBe(7);
    expect(refusal(() => decodeSyncResponse(parseJson(whole.replace('"next": 7', '"next": -5')))).message).toBe("dataCorrupted at next");
    expect(refusal(() => decodeSyncResponse(parseJson(whole.replace('"head": 9', '"head": -1')))).message).toBe("dataCorrupted at head");
    expect(refusal(() => decodeOpenItems(parseJson('{"items": [], "head": -1}'))).message).toBe("dataCorrupted at head");
  });
});

// The closing wave's S4: C10.1 as the gateway's web stream amends it (CC-81,
// read from work/web-gateway's contracts): `web` may have no bundle, and the
// snapshot ends with `proxy`.
describe("health in the web mode (C10.1, CC-81)", () => {
  // C10.1's example as that branch gives it, its placeholders filled.
  const EXAMPLE = `
    {
      "at": "2026-11-07T22:20:05.000Z",
      "gateway": {"env": "prod", "commit": "${hex("1", 40)}", "started_at": "2026-11-07T08:00:00.000Z"},
      "scanner": {"last_pass_at": "2026-11-07T22:19:05.000Z", "last_pass_ok": false, "silent_s": 60, "hosts_ok": ["andoria-08", "hera"], "hosts_failed": ["clio"]},
      "hosts": [{"host": "clio", "reachable": false, "since": "2026-11-07T21:02:00.000Z", "open_items": 11, "blocking_items": 9}],
      "sources": {"router_store": "ok", "discussion_store": "ok", "state_json": "ok", "catalog": "ok", "stewards": "ok",
                  "channels": "ok", "mail_doctor": "ok", "session_output": "ok"},
      "unread_sessions": [{"session_id": "1f2a3b4c-1793950000", "host": "clio", "cause": "host_unread", "since": "2026-11-07T21:02:00.000Z"}],
      "writes": {"enabled": true, "kill_switch": false, "breaker": {"tripped": false, "since": null, "cause": null}, "paused": []},
      "router_copy": {"commit": "${hex("2", 40)}", "approved_at": "2026-11-06T12:00:00.000Z", "commits_since": 3, "files_changed": 2, "drift": false,
                      "capabilities": {"r1": true, "r2": true, "r6": true, "r8": true, "no_then_chat": true, "handover": true}},
      "notifier": {"state": "off", "since": null, "sent_today": 0, "limit": 500, "mode": "normal", "device": null, "push": {"state": "off", "devices": 0}},
      "executors": {"router": 0, "discussion": 0, "conductor": 0},
      "builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": "${hex("3", 40)}", "profile_expires_at": "2026-11-12T22:00:00.000Z", "approved": true,
                  "last_refresh": {"at": "2026-11-07T03:00:00.000Z", "status": "ok", "cause": null}}],
      "reconciliation": {"date": "2026-11-07", "discord_pages": 142, "app_items": 142, "missing": 0, "app_only": 0, "missed_menus": 1},
      "auto_approve": {"enabled": true, "changed_at": "2026-11-07T22:00:00.000Z", "changed_by": "7c1e2b9a40d3"},
      "web": {"bundle": "${hex("b", 64)}", "origin": "https://inbox.hera.lan"},
      "proxy": "ok"
    }`;

  it("theSnapshotIsReadKeyForKeyAsC101GivesIt", () => {
    const h = decodeHealth(parseJson(EXAMPLE));
    // Exactly C10.1's keys, in its order: `auto_approve` before `web`, so that `web` and `proxy` are the last two (CC-120).
    expect(Object.keys(h)).toEqual(["at", "gateway", "scanner", "hosts", "sources", "unread_sessions", "writes", "router_copy", "notifier", "executors", "builds",
      "reconciliation", "auto_approve", "web", "proxy"]);
    expect(h.unread_sessions).toEqual([{ session_id: "1f2a3b4c-1793950000", host: "clio", cause: "host_unread", since: "2026-11-07T21:02:00.000Z" }]);
    expect(h.auto_approve).toEqual({ enabled: true, changed_at: "2026-11-07T22:00:00.000Z", changed_by: "7c1e2b9a40d3" });
    expect(Object.keys(object(EXAMPLE))).toEqual(Object.keys(h));
    expect(h.web).toEqual({ bundle: hex("b", 64), origin: "https://inbox.hera.lan" });
    expect(h.proxy).toBe("ok");
    expect(h.sources).toEqual({ router_store: "ok", discussion_store: "ok", state_json: "ok", catalog: "ok", stewards: "ok", channels: "ok",
      mail_doctor: "ok", session_output: "ok" });
    // What was read is the document again, value for value.
    expect(asDocument(h)).toEqual(parseJson(EXAMPLE));
  });

  // C10.1 `unread_sessions`: the sessions whose own questions hera cannot read, after `sources`. The list is read as
  // served, a cause this build does not know among it; none, and a gateway that sends no list, read apart; and a list
  // that cannot be read costs the snapshot nothing, since the page only shows it.
  it("theSessionsHeraCannotReadAreReadAsServed", () => {
    const read = (list: string) => decodeHealth(parseJson('{"at": "2026-11-07T22:20:05.000Z", "sources": {"catalog": "ok"}, "unread_sessions": ' + list + ', "proxy": "ok"}'));
    const one = '{"session_id": "1f2a3b4c-1793950000", "host": "clio", "cause": "no_record", "since": "2026-11-07T21:02:00.000Z"}';
    expect(read("[]").unread_sessions).toEqual([]);
    expect(decodeHealth(parseJson('{"sources": {"catalog": "ok"}}')).unread_sessions).toBeNull();
    expect(read("null").unread_sessions).toBeNull();
    expect(read("[" + one + ', {"session_id": "9b8a7c6d-1794005000", "host": "hera", "cause": "a-cause-of-later", "since": null, "later": 1}]').unread_sessions).toEqual([
      { session_id: "1f2a3b4c-1793950000", host: "clio", cause: "no_record", since: "2026-11-07T21:02:00.000Z" },
      { session_id: "9b8a7c6d-1794005000", host: "hera", cause: "a-cause-of-later", since: null }]);
    // Out of form: no list, an entry that is no object, one without its host, a `since` that is no time. The rest of the snapshot stands.
    for (const list of ['"none"', "{}", "[7]", '[{"session_id": "1f2a3b4c-1793950000", "cause": "no_record", "since": null}]',
      '[{"session_id": "1f2a3b4c-1793950000", "host": "clio", "cause": "no_record", "since": "yesterday"}]', "[" + one + ", null]"]) {
      const h = read(list);
      expect([list, h.unread_sessions, h.at, h.sources, h.proxy]).toEqual([list, null, "2026-11-07T22:20:05.000Z", { catalog: "ok" }, "ok"]);
    }
  });

  it("theWebBlockMayHaveNoBundle", () => {
    // A development gateway whose build.json is absent or out of its form serves no bundle id (C10.1 `web`).
    const dev = '{"gateway": {"env": "dev", "commit": null, "started_at": null}, "web": {"bundle": null, "origin": "http://127.0.0.1:7444"}, "proxy": "ok"}';
    const h = decodeHealth(parseJson(dev));
    expect(h.web).toEqual({ bundle: null, origin: "http://127.0.0.1:7444" });
    expect(h.gateway?.env).toBe("dev");
    // A key left out reads as a null (C0.2).
    expect(decodeHealth(parseJson('{"web": {"origin": "http://127.0.0.1:7444"}}')).web).toEqual({ bundle: null, origin: "http://127.0.0.1:7444" });
    // The page keeps its health, and with it the word that this is the development gateway.
    const r = decodeSyncResponse(parseJson(page(dev)));
    expect(r.health?.web).toEqual({ bundle: null, origin: "http://127.0.0.1:7444" });
    expect(r.health?.gateway?.env).toBe("dev");
  });

  it("aBundleThatIsThereIsABundleId", () => {
    // 64 lowercase hex (C0.7): the page compares it with its own id to learn of an update, and another text is no id.
    for (const bundle of ["", "dev", hex("b", 63), hex("b", 65), hex("B", 64), hex("g", 64)])
      expect(refusal(() => decodeHealth(parseJson('{"web": {"bundle": "' + bundle + '", "origin": "x"}}')), bundle).message).toBe("dataCorrupted at web.bundle");
    expect(refusal(() => decodeHealth(parseJson('{"web": {"bundle": 7, "origin": "x"}}'))).message).toBe("typeMismatch at web.bundle");
  });

  it("theProxyIsNullOutsideTheWebModeAndKeptAsSentWithin", () => {
    expect(decodeHealth(parseJson("{}")).proxy).toBeNull();
    expect(decodeHealth(parseJson('{"proxy": null}')).proxy).toBeNull();
    expect(decodeHealth(parseJson('{"proxy": "no_forwarded_address"}')).proxy).toBe("no_forwarded_address");
    // A value a later gateway adds is kept as the string it is (C0.2).
    expect(decodeHealth(parseJson('{"proxy": "zz-unknown"}')).proxy).toBe("zz-unknown");
    expect(refusal(() => decodeHealth(parseJson('{"proxy": true}'))).message).toBe("typeMismatch at proxy");
    expect([...KNOWN.proxyState]).toEqual(["ok", "no_forwarded_address"]);
  });

  // W5's row N5 (C10.1 `notifier.push`, CC-90): web push as a carrier of its
  // own, beside Home Assistant's `notifier.state`. A gateway that does not
  // send it yet, and whatever is no object of its shape, reads as none, and
  // costs the snapshot nothing.
  it("healthReadsTheProxyAndThePushCarrier", () => {
    const basic = sample("stream-basic")["health"] as JsonObject;
    const notifier = object('{"state":"off","since":null,"sent_today":1,"limit":500,"mode":"normal","push":{"state":"ok","devices":1}}');
    const h = decodeHealth({ ...basic, proxy: "no_forwarded_address", notifier });
    expect(h.proxy).toBe("no_forwarded_address");
    expect(h.notifier?.push).toEqual({ state: "ok", devices: 1 });
    expect(h.notifier).toEqual({ state: "off", since: null, sent_today: 1, limit: 500, mode: "normal", device: null, push: { state: "ok", devices: 1 } });
    // The sample as it stands, from a gateway that sends neither.
    const asServed = decodeHealth(basic);
    expect([asServed.proxy, asServed.notifier?.push]).toEqual([null, null]);
    // A value a later gateway adds is kept as the string it is (C0.2).
    expect(decodeHealth({ ...basic, notifier: { ...notifier, push: { state: "zz-unknown", devices: 0 } } }).notifier?.push).toEqual({ state: "zz-unknown", devices: 0 });
    // What is no object of that shape reads as none, and nothing else of the snapshot is lost with it.
    const spoiled: JsonValue[] = ["on", null, 7, true, [], {}, { state: "ok" }, { devices: 1 }, { state: 1, devices: 1 }, { state: "ok", devices: "1" },
      { state: "ok", devices: 1.5 }, { state: null, devices: 1 }];
    for (const push of spoiled) {
      const read = decodeHealth({ ...basic, proxy: "no_forwarded_address", notifier: { ...notifier, push } });
      expect(read.notifier?.push, JSON.stringify(push)).toBeNull();
      expect(read, JSON.stringify(push)).toEqual({ ...h, notifier: { ...h.notifier, push: null } });
    }
  });

  // C10.1 `notifier.device` (CC-95): the roster name of the device that
  // `ha_iphone` names, null while the path is off or that device is not
  // active. It is shown as served, and read as leniently as `push` is.
  it("healthReadsTheNotifiersDeviceWhereHeraSendsIt", () => {
    const basic = sample("stream-basic")["health"] as JsonObject;
    const notifier = basic["notifier"] as JsonObject;
    const asServed = decodeHealth(basic);
    expect(Object.hasOwn(notifier, "device")).toBe(false);
    expect(asServed.notifier?.device).toBeNull();
    const named = decodeHealth({ ...basic, notifier: { ...notifier, device: "Phone Safari" } });
    expect(named.notifier?.device).toBe("Phone Safari");
    expect(named).toEqual({ ...asServed, notifier: { ...asServed.notifier, device: "Phone Safari" } });
    // A name is kept as served, to the character.
    expect(decodeHealth({ ...basic, notifier: { ...notifier, device: " iPhone  (web) " } }).notifier?.device).toBe(" iPhone  (web) ");
    for (const device of [null, 7, true, ["Phone Safari"], { name: "Phone Safari" }] as JsonValue[]) {
      const read = decodeHealth({ ...basic, notifier: { ...notifier, device } });
      expect(read.notifier?.device, JSON.stringify(device)).toBeNull();
      expect(read, JSON.stringify(device)).toEqual(asServed);
    }
  });

  // The notifier's own five keys are held as every other block's are: one that cannot be read costs the snapshot.
  it("theNotifiersOwnKeysAreStillReadStrictly", () => {
    expect(refusal(() => decodeHealth(parseJson('{"notifier": {"state": "off", "since": null, "sent_today": "1", "limit": 500, "mode": "normal", "device": 7, "push": "on"}}'))).message)
      .toBe("typeMismatch at notifier.sent_today");
    expect(decodeHealth(parseJson('{"notifier": {"state": "off", "since": null, "sent_today": 1, "limit": 500, "mode": "normal", "device": 7, "push": "on"}}')).notifier)
      .toEqual({ state: "off", since: null, sent_today: 1, limit: 500, mode: "normal", device: null, push: null });
  });
});

// The closing wave's S2 (the whole-branch review, bytes 1): a page is read
// part by part. A value the wire does not carry, a number that is no safe
// integer or half of a surrogate pair, costs the event, the item or the
// health it sits in, and where no reader takes it, nothing; the page is
// refused only for one of its own keys.
describe("a page read part by part (C0.2, C2.4)", () => {
  // C2.4's example page with one item event, as the reviewer's probe built it.
  function base(): JsonObject {
    const whole = object('{"events": [], "next": 1042, "head": 1042, "more": false, "audit": {"records": [], "head": 905, "more": false, "base": {"seq": 0, "hash": "'
      + hex("0", 64) + '"}}, "roster": [], "counts": {"unread": 44, "blocking": 12, "rest": 32, "badge": 9, "check": 1, "unreachable": {"clio": 11}}, "health": {}, "server_time": "2026-11-07T22:20:05.311Z"}');
    whole["events"] = [{ seq: 1041, at: "2026-11-07T22:20:05.123Z", type: "item", data: sample("c17-poll") }];
    return whole;
  }

  // The object that holds the last key of a path such as events[0].data.ask, and that key.
  function holder(document: JsonObject, path: string): [JsonObject, string] {
    const keys = path.split(".");
    const last = keys.pop() ?? "";
    let value: JsonValue = document;
    for (const key of keys) {
      const indexed = /^(.*)\[(\d+)\]$/.exec(key);
      if (indexed === null) value = (value as JsonObject)[key] ?? null;
      else value = ((value as JsonObject)[indexed[1] ?? ""] as JsonValue[])[Number(indexed[2])] ?? null;
    }
    return [value as JsonObject, last];
  }

  // The page with each value of `changes` set at its path, or its key removed
  // for undefined, as its JSON text after `viaText`, read part by part: each
  // event by what became of it, the health and `next`; or the refusal.
  function read(changes: { [path: string]: JsonValue | undefined }, viaText: (text: string) => string = (text) => text): string {
    const page = base();
    for (const [path, value] of Object.entries(changes)) {
      const [parent, key] = holder(page, path);
      if (value === undefined) delete parent[key];
      else parent[key] = value;
    }
    const text = viaText(JSON.stringify(page));
    try {
      const r = decodeSyncResponse(parseJsonByParts(text));
      const events = r.events.map((event) => (event === null ? "null" : !("payload" in event) ? "unread item"
        : event.payload.type === "undecodable" ? "undecodable: " + event.payload.what : event.payload.type));
      return "[" + events.join(", ") + "] health " + (r.health === null ? "null" : "read") + " next " + String(r.next);
    } catch (error) {
      if (!(error instanceof DecodeError)) throw error;
      return "REFUSED " + error.message;
    }
  }

  // The page's one event, and an event of a type this build does not list after it, with that data.
  function withFuture(data: JsonObject): { [path: string]: JsonValue } {
    return { events: [...(base()["events"] as JsonValue[]), { ...FUTURE, data }] };
  }

  const FUTURE = { seq: 99999, at: "2026-11-07T22:20:05.123Z", type: "future" };

  it("theSixteenDamagedPages", () => {
    const whole = "[item] health read next 1042";
    // 1. As it is.
    expect(read({})).toBe(whole);
    // 2 and 3. An event of a type this build does not list, whose data holds a float, or an integer beyond 2^53: its data is not read at all.
    expect(read(withFuture({ ratio: "RATIO" }), (t) => t.replace('"RATIO"', "0.5"))).toBe("[item, unknown] health read next 1042");
    expect(read(withFuture({ snowflake: "SNOW" }), (t) => t.replace('"SNOW"', "1309876543210987654"))).toBe("[item, unknown] health read next 1042");
    // 4 and 5. A float under a key no type names, in the health and at the top: readers ignore keys they do not know (C0.2).
    expect(read({ health: { load: "RATIO" } }, (t) => t.replace('"RATIO"', "0.5"))).toBe(whole);
    expect(read({ extra: "RATIO" }, (t) => t.replace('"RATIO"', "1.25"))).toBe(whole);
    // 6. A float in an item's notification, which the item keeps as it came: the fault costs the item, and names its place.
    expect(read({ "events[0].data.notified": { count: "RATIO" } }, (t) => t.replace('"RATIO"', "1.5")))
      .toBe("[undecodable: dataCorrupted at events[0].data.notified] health read next 1042");
    // 7. Half of a surrogate pair, escaped, in an unknown event.
    expect(read(withFuture({ t: "LONE" }), (t) => t.replace("LONE", "\\ud800"))).toBe("[item, unknown] health read next 1042");
    // 8. An item whose ask is a number.
    expect(read({ "events[0].data.ask": 7 })).toBe("[undecodable: typeMismatch at events[0].data.ask] health read next 1042");
    // 9. An event without its seq: the envelope cannot be read, and the page's `next` moves the cursor past it.
    expect(read({ "events[0].seq": undefined })).toBe("[unread item] health read next 1042");
    // 10. A health that is no object costs the page its health.
    expect(read({ health: "x" })).toBe("[item] health null next 1042");
    // 11 to 15. The page's own keys: each still fails the page, which the engine then shows as an answer it could not read.
    expect(read({ roster: [{}] })).toBe("REFUSED keyNotFound at roster[0].device_id");
    expect(read({ "counts.unread": "3" })).toBe("REFUSED typeMismatch at counts.unread");
    expect(read({ next: -5 })).toBe("REFUSED dataCorrupted at next");
    expect(read({ server_time: "2026-11-07T22:20:05Z" })).toBe("REFUSED dataCorrupted at server_time");
    expect(read({ events: null })).toBe("REFUSED valueNotFound at events");
    // 16. A key twice in the text: the last one stands, as JSON.parse has it.
    expect(read({}, (t) => t.replace(/^\{/, '{"next":1,'))).toBe(whole);
  });

  it("aValueTheWireDoesNotCarryIsRefusedWhereAReaderTakesIt", () => {
    // A string a reader takes, with half of a surrogate pair: the item's fault, at its place.
    expect(read({ "events[0].data.ask": "LONE" }, (t) => t.replace("LONE", "half \\udc00")))
      .toBe("[undecodable: dataCorrupted at events[0].data.ask] health read next 1042");
    expect(read({ "events[0].data.options[0].label": "LONE" }, (t) => t.replace("LONE", "\\ud83d")))
      .toBe("[undecodable: dataCorrupted at events[0].data.options[0].label] health read next 1042");
    // A number a reader takes that is no integer, or beyond 2^53.
    expect(read({ "events[0].data.rev": "RATIO" }, (t) => t.replace('"RATIO"', "1.5"))).toBe("[undecodable: dataCorrupted at events[0].data.rev] health read next 1042");
    expect(read({ "events[0].seq": "BIG" }, (t) => t.replace('"BIG"', "9007199254740993"))).toBe("[unread item] health read next 1042");
    // The same values under a key of the item that no reader takes cost nothing.
    expect(read({ "events[0].data.zz_new": { ratio: "RATIO", t: "LONE" } }, (t) => t.replace('"RATIO"', "0.5").replace("LONE", "\\ud800"))).toBe("[item] health read next 1042");
    // A dictionary's key is data: one that is half a pair costs the health it sits in, and in the counts, a key of the page's own, the page.
    expect(read({ health: { sources: { LONE: "ok" } } }, (t) => t.replace("LONE", "\\ud800"))).toBe("[item] health null next 1042");
    expect(read({ "counts.unreachable": { LONE: 1 } }, (t) => t.replace("LONE", "\\ud800"))).toBe("REFUSED dataCorrupted at counts.unreachable");
    // A device's build is kept as it came, so it is checked whole.
    expect(read({ roster: [{ ...object(DAMAGE_DEVICE_JSON), build: { commit: "RATIO" } }] }, (t) => t.replace('"RATIO"', "2.5"))).toBe("REFUSED dataCorrupted at roster[0].build");
  });

  it("theOpenItemsAreReadItemByItem", () => {
    const poll = sample("c17-poll");
    const odd = { ...sample("prose-yesno"), zz_load: "RATIO" };
    const bad = { ...sample("answered"), notified: { count: "RATIO2" } };
    const text = JSON.stringify({ items: [poll, odd, bad], head: 3000 }).replace('"RATIO"', "0.5").replace('"RATIO2"', "1.5");
    const open = decodeOpenItems(parseJsonByParts(text));
    expect(open.items.map((item) => (item === null ? null : item.id))).toEqual(["qna:2b3b5c56de32", "qna:4a5b6c7d8e9f", null]);
    expect(open.head).toBe(3000);
  });

  it("onlyTextThatIsNoJsonIsRefusedBeforeAReaderSeesIt", () => {
    expect(parseJsonByParts('{"a": 1.5, "b": "\\ud800", "c": [9007199254740993]}')).toEqual({ a: 1.5, b: "\uD800", c: [9007199254740992] });
    for (const bad of ["{", "", "[1,]", "nope"]) expect(refusal(() => parseJsonByParts(bad), bad).message).toBe("dataCorrupted");
  });
});

// The closing wave's S5 (the whole-branch review, bytes 4): a snapshot that
// cannot be read still says which item it is of.
describe("an item event that cannot be read (C0.2, C2.1)", () => {
  it("anItemEventThatCannotBeReadStillNamesItsItem", () => {
    const event = (data: JsonValue): JsonValue => ({ seq: 1044, at: "2026-11-07T22:10:02.000Z", type: "item", data });
    // The id is read by itself, where it is an item's id.
    expect(payloadOf(decodeEvent(event({ ...sample("c17-poll"), ask: 7 })))).toEqual({ type: "undecodable", what: "typeMismatch at data.ask", itemId: "qna:2b3b5c56de32" });
    expect(payloadOf(decodeEvent(event({ id: "chat:48d63b54-1793914207" })))).toEqual({ type: "undecodable", what: "keyNotFound at data.seq", itemId: "chat:48d63b54-1793914207" });
    // Anything else names no item: an id out of its form, one that is no text, none at all, and data that is no object.
    const nameless: JsonValue[] = [{ ...sample("c17-poll"), id: "qna:2b3b5c56de32/answer" }, { ...sample("c17-poll"), id: 7 }, { ask: "x" }, [sample("c17-poll")], "qna:2b3b5c56de32", null];
    for (const data of nameless)
      expect(payloadOf(decodeEvent(event(data))), JSON.stringify(data).slice(0, 40)).toMatchObject({ type: "undecodable", itemId: null });
    // An inherited name is no key of the data.
    expect(payloadOf(decodeEvent(event(JSON.parse('{"__proto__": {"id": "qna:2b3b5c56de32"}}') as JsonValue)))).toMatchObject({ itemId: null });
    // Only an item event names one: a message that cannot be read has no item, whatever its data holds.
    expect(payloadOf(decodeEvent({ seq: 1045, at: "2026-11-07T22:10:02.000Z", type: "message", data: { id: "qna:2b3b5c56de32" } }))).toMatchObject({ type: "undecodable", itemId: null });
  });

  // SR2 of the residual round (S5): the same for an `item` event whose envelope cannot be read, which
  // decodeEvent throws for. What is left of it is the item its data names, and its seq where that reads by itself.
  it("anItemEventWhoseEnvelopeCannotBeReadStillNamesItsItem", () => {
    const POLL = "qna:2b3b5c56de32";
    const whole: JsonObject = { seq: 1044, at: "2026-11-07T22:10:02.000Z", type: "item", data: sample("c17-poll") };
    // A bad `at`, of any kind, and one that is missing: the seq is read by itself.
    for (const at of ["2026-11-07 22:10:02", 1794090005, null]) {
      expect(() => decodeEvent({ ...whole, at })).toThrow(DecodeError);
      expect(unreadItemEvent({ ...whole, at }), String(at)).toEqual({ unreadItem: POLL, seq: 1044 });
    }
    const { at: _at, ...noAt } = whole;
    expect(unreadItemEvent(noAt)).toEqual({ unreadItem: POLL, seq: 1044 });
    // A seq that is none: the item is named, and the seq is null.
    for (const seq of ["1044", -1, 1.5, 2 ** 60, null, true]) expect(unreadItemEvent({ ...whole, seq }), String(seq)).toEqual({ unreadItem: POLL, seq: null });
    const { seq: _seq, ...noSeq } = whole;
    expect(unreadItemEvent(noSeq)).toEqual({ unreadItem: POLL, seq: null });
    // The data may itself be unreadable as an item, as long as its own id is an item's.
    expect(unreadItemEvent({ ...whole, at: "yesterday", data: { id: "chat:48d63b54-1793914207", ask: 7 } })).toEqual({ unreadItem: "chat:48d63b54-1793914207", seq: 1044 });
    // The event's `type` must be the text `item`: no other event names an item, whatever its data holds.
    for (const type of ["message", "hold", "roster", "ITEM", "items", "", 7, null, ["item"]]) expect(unreadItemEvent({ ...whole, at: "yesterday", type }), String(type)).toBeNull();
    const { type: _type, ...noType } = whole;
    expect(unreadItemEvent(noType)).toBeNull();
    // Data that names no item, as itemIdOf reads it: an id out of its form, none, no object, no data at all.
    const nameless: JsonValue[] = [{ ...sample("c17-poll"), id: POLL + "/answer" }, { ...sample("c17-poll"), id: 7 }, { ask: "x" }, [sample("c17-poll")], POLL, null];
    for (const data of nameless) expect(unreadItemEvent({ ...whole, at: "yesterday", data }), JSON.stringify(data).slice(0, 40)).toBeNull();
    const { data: _data, ...noData } = whole;
    expect(unreadItemEvent(noData)).toBeNull();
    // What is no object is no event, and an inherited name is no key of one.
    for (const raw of [null, 7, "item", [whole]]) expect(unreadItemEvent(raw), JSON.stringify(raw).slice(0, 40)).toBeNull();
    expect(unreadItemEvent(JSON.parse('{"__proto__": {"type": "item", "data": {"id": "qna:2b3b5c56de32"}}}') as JsonValue)).toBeNull();

    // In a page each such event is carried in its place, and any other event that was not read is null as before.
    const page: JsonObject = {
      events: [{ ...whole, at: "yesterday" }, { ...whole, seq: 1045, type: "message", at: "yesterday" }, { ...whole, seq: "1046" }, 7, { ...whole, seq: 1047 }],
      next: 1047, head: 1047, more: false,
      audit: { records: [], head: 0, more: false, base: { seq: 0, hash: hex("0", 64) } },
      roster: [], counts: { unread: 1, blocking: 1, rest: 0, badge: 1, check: 0, unreachable: {} }, health: null, server_time: "2026-11-07T22:20:05.311Z",
    };
    const events = decodeSyncResponse(page).events;
    expect(events.slice(0, 4)).toEqual([{ unreadItem: POLL, seq: 1044 }, null, { unreadItem: POLL, seq: null }, null]);
    expect(seqs(events)).toEqual([null, null, null, null, 1047]);
  });
});
