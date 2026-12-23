// The item (C1.1, C1.2): its decoder, the values this build does not know,
// the withheld form of C1.6 and the id families. Every expected value is
// written out here, never made by the code under test.
import { describe, expect, it } from "vitest";
import { DecodeError } from "../../../src/core/wire/decode";
import { KNOWN, isKnown } from "../../../src/core/wire/enums";
import { utf8 } from "../../../src/core/wire/hex";
import { decodeItem, hasUnknownValues, isChatId, withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonObject, JsonValue } from "../../../src/core/wire/json";
import { parseWireTime } from "../../../src/core/wire/time";
import { fixture } from "../../support/node";

// A wire sample as the document it spells, to change before it is decoded.
function sample(name: string): JsonObject {
  return parseJson(fixture(name)) as JsonObject;
}

// A wire sample decoded.
function decoded(name: string): Item {
  return decodeItem(sample(name));
}

// The error a read throws, which must be a DecodeError.
function refusal(read: () => unknown, label: string): DecodeError {
  let thrown: unknown;
  try { read(); } catch (e) { thrown = e; }
  expect(thrown, label).toBeInstanceOf(DecodeError);
  return thrown as DecodeError;
}

// The object that holds the last key of a path such as options[0].key, and that key.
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

// The document with the value at `path` set, or with its key removed for undefined.
function changed(document: JsonObject, path: string, value: JsonValue | undefined): JsonObject {
  const [parent, key] = holder(document, path);
  if (value === undefined) delete parent[key];
  else parent[key] = value;
  return document;
}

// An item as a document again, to be read by a path. JSON has no undefined, so a key that held one is gone from it.
function asDocument(item: Item): JsonObject {
  return parseJson(JSON.stringify(item)) as JsonObject;
}

function isPlain(value: unknown): value is { [key: string]: unknown } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Whether two values of a document are the same, member for member.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((member, index) => same(member, b[index]));
  if (!isPlain(a) || !isPlain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
}

// The wire paths at which two items differ, to two levels and sorted:
// risk.rule, but options and default whole. A key in one and not the other differs.
function changedPaths(before: Item, after: Item): string[] {
  const a = new Map<string, unknown>(Object.entries(before));
  const b = new Map<string, unknown>(Object.entries(after));
  const paths: string[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key), y = b.get(key);
    if (isPlain(x) && isPlain(y)) {
      for (const member of new Set([...Object.keys(x), ...Object.keys(y)])) if (!same(x[member], y[member])) paths.push(key + "." + member);
    } else if (!same(x, y)) paths.push(key);
  }
  return paths.sort();
}

// Every key of C1.1 and C1.2 that the model reads, with a value, as the
// gateway would write it. It is no real item (a chat that also has options and
// a form), but it decodes all the same, and no value is null. Each escape goes
// by a via of its own list.
const FULL_JSON = `
{
  "id": "chat:48d63b54-1793914207", "seq": 1050, "rev": 3,
  "kind": "chat", "source": "discussion", "shape": "declared",
  "positron": true, "withheld": false,
  "asker": {"session_id": "48d63b54-1793914207", "title": "ingest-worker-3", "tool": "pi", "host": "andoria-08",
            "group": "my-sessions", "conductor": "nix-steward", "steward": "nix-steward", "topic": "nix-config"},
  "since": "2026-11-07T21:32:00.000Z",
  "ask": "Shall I also migrate the 2025 archive now?",
  "context": "The whole context.", "context_format": "plain",
  "options": [
    {"key": "A", "label": "pin", "description": "Pins nixpkgs", "recommended": true, "enabled": false, "disabled_reason": "Not yet"},
    {"key": "B", "label": "follow unstable", "description": "Follows unstable", "recommended": false, "enabled": true, "disabled_reason": "Unused"}
  ],
  "select": "many",
  "escapes": {"reply": {"enabled": true, "via": "steward-condition", "reason": "Reply reason"},
              "chat": {"enabled": false, "via": "no-then-chat", "reason": "Chat reason"},
              "more": {"enabled": true, "via": "conductor", "reason": "More reason"},
              "drop": {"enabled": false, "via": "conductor", "reason": "Drop reason"}},
  "blocking": {"value": true, "how": "steward-items", "blocks": 2},
  "time_sensitive": {"value": true, "how": "health"},
  "deadline": "2026-11-08T17:00:00.000Z", "default": {"text": "hold", "by_text": "17:00Z"},
  "risk": {"level": "risky", "rule": "vocab:git push", "context_word": "push"},
  "command": {"text": "git push origin main", "warning": "Pushes to the remote", "clipped": true},
  "fingerprint": "9a8b7c6d5e4f3a2b1c0d9e8f",
  "display_digest": "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
  "native": {"router_id": "2b3b5c56de32", "router_status": "pending", "question_index": 2,
             "tool_use_id": "toolu_01HxQ3sV9cK2mN8bR4tY7wZp", "steward": "nix-steward", "q_id": "nix-4",
             "discussion_ids": ["9a8b7c6d5e4f3a2b1c0d9e8f", "0f1e2d3c4b5a69788796a5b4"], "request_id": "req-7",
             "dedupe_key": "4f1c0e9b8a7d6c5b4a3928170f6e5d4c3b2a19087f6e5d4c3b2a190807f6e5d4", "location": "local/ingest-worker-3"},
  "form": {"step": 2, "steps": 3, "review": true},
  "chat": {"session_id": "48d63b54-1793914207", "route": "conductor", "binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "turn": "john",
           "parked": true, "live_line": "Reading the schema", "quick_replies": ["Yes", "No"],
           "last_agent_at": "2026-11-07T22:29:50.000Z"},
  "state": "answered", "stream": "rest",
  "reason": {"code": "answered", "text": "Answered 1 \u00B7 3 s", "at": "2026-11-07T22:30:00.000Z"},
  "answer": {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3", "via": "iphone",
             "path": "swipe", "choice": "1", "condition": "only after 18:00", "text": "File (2) only",
             "given_at": "2026-11-07T22:20:05.123Z", "hold_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
             "due_at": "2026-11-07T22:20:08.123Z",
             "receipt": {"state": "recorded", "code": "recorded", "text": "\u2713 Recorded", "at": "2026-11-07T22:20:08.200Z"},
             "decision": "D-12"},
  "marks": {"needs_pane": "Answer in the pane", "still_open": true, "reread_at": "2026-11-07T22:25:00.000Z",
            "rereading": true, "returned": true},
  "notice_action": "review-router", "about": null, "tag": "9c2d4e6f8a0b1c3d",
  "notified": {"level": "passive", "buttons": ["A", "later"], "first_at": "2026-11-07T22:09:00.000Z",
               "last_at": "2026-11-07T22:10:00.000Z", "count": 2, "result": "cleared", "cleared_at": "2026-11-07T22:11:00.000Z"}
}
`;

// FULL_JSON as a document, new at each call.
function fullDocument(): JsonObject {
  return parseJson(FULL_JSON) as JsonObject;
}

// What FULL_JSON must decode to, written out in the order of C1.1 and C1.2, and new at each call.
function full(): Item {
  return {
    id: "chat:48d63b54-1793914207", seq: 1050, rev: 3, kind: "chat", source: "discussion", shape: "declared", positron: true,
    withheld: false,
    asker: { session_id: "48d63b54-1793914207", title: "ingest-worker-3", tool: "pi", host: "andoria-08", group: "my-sessions",
      conductor: "nix-steward", steward: "nix-steward", topic: "nix-config" },
    since: "2026-11-07T21:32:00.000Z",
    ask: "Shall I also migrate the 2025 archive now?", context: "The whole context.", context_format: "plain",
    options: [
      { key: "A", label: "pin", description: "Pins nixpkgs", recommended: true, enabled: false, disabled_reason: "Not yet" },
      { key: "B", label: "follow unstable", description: "Follows unstable", recommended: false, enabled: true, disabled_reason: "Unused" },
    ],
    select: "many",
    escapes: { reply: { enabled: true, via: "steward-condition", reason: "Reply reason" },
      chat: { enabled: false, via: "no-then-chat", reason: "Chat reason" },
      more: { enabled: true, via: "conductor", reason: "More reason" },
      drop: { enabled: false, via: "conductor", reason: "Drop reason" } },
    blocking: { value: true, how: "steward-items", blocks: 2 },
    time_sensitive: { value: true, how: "health" },
    deadline: "2026-11-08T17:00:00.000Z", default: { text: "hold", by_text: "17:00Z" },
    risk: { level: "risky", rule: "vocab:git push", context_word: "push" },
    command: { text: "git push origin main", warning: "Pushes to the remote", clipped: true },
    fingerprint: "9a8b7c6d5e4f3a2b1c0d9e8f",
    display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
    native: { router_id: "2b3b5c56de32", question_index: 2, tool_use_id: "toolu_01HxQ3sV9cK2mN8bR4tY7wZp",
      steward: "nix-steward", q_id: "nix-4", discussion_ids: ["9a8b7c6d5e4f3a2b1c0d9e8f", "0f1e2d3c4b5a69788796a5b4"],
      location: "local/ingest-worker-3" },
    form: { step: 2, steps: 3, review: true, questions: null },
    chat: { session_id: "48d63b54-1793914207", route: "conductor", binding: "9a8b7c6d5e4f3a2b1c0d9e8f", turn: "john", parked: true,
      live_line: "Reading the schema", quick_replies: ["Yes", "No"], last_agent_at: "2026-11-07T22:29:50.000Z" },
    state: "answered", stream: "rest",
    reason: { code: "answered", text: "Answered 1 \u00B7 3 s", at: "2026-11-07T22:30:00.000Z" },
    answer: { answer_id: "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", by: "app", device_id: "7c1e2b9a40d3", via: "iphone", path: "swipe",
      choice: "1", choices: null, condition: "only after 18:00", text: "File (2) only", given_at: "2026-11-07T22:20:05.123Z",
      hold_id: "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", due_at: "2026-11-07T22:20:08.123Z",
      receipt: { state: "recorded", code: "recorded", text: "\u2713 Recorded", at: "2026-11-07T22:20:08.200Z" },
      decision: "D-12" },
    marks: { needs_pane: "Answer in the pane", still_open: true, reread_at: "2026-11-07T22:25:00.000Z", rereading: true,
      returned: true },
    notice_action: "review-router", about: null, tag: "9c2d4e6f8a0b1c3d",
    notified: { level: "passive", buttons: ["A", "later"], first_at: "2026-11-07T22:09:00.000Z", last_at: "2026-11-07T22:10:00.000Z",
      count: 2, result: "cleared", cleared_at: "2026-11-07T22:11:00.000Z" },
    superseded: false,
  };
}

const NOT_READY = "Answer in the pane or on Discord: the steward has not read the app's label yet";

describe("ItemTests.swift", () => {
  // John's J272 (CC-248): hera stamps `asker.flagged` `true` on an item of a session that he has flagged, while the item is in the stream, and the
  // key is absent otherwise. Any other value is no stamp, and costs the item nothing.
  it("theFlagOfAnItemsSessionIsReadOnlyWhereHeraStampsIt", () => {
    const askerWith = (flagged: JsonValue | undefined): Item["asker"] => decodeItem(changed(sample("c17-poll"), "asker.flagged", flagged)).asker;
    expect(askerWith(true).flagged).toBe(true);
    for (const other of [undefined, false, null, "true", 1]) expect("flagged" in askerWith(other), JSON.stringify(other)).toBe(false);
  });

  it("decodesThePoll", () => {
    const i = decoded("c17-poll");
    expect([i.kind, i.source, i.stream, i.state]).toEqual(["poll", "menu", "blocking", "open"]);
    expect(i.options?.length).toBe(3);
    expect(i.options?.[0]?.recommended).toBe(true);
    expect(i.options?.[1]?.label).toBe("Both files \u2014 one migration");
    expect(i.escapes.reply?.enabled).toBe(false);
    expect(i.escapes.reply?.reason).toBe("Needs the pane for now");
    expect(i.escapes.more).toBeNull();
    expect([i.native.router_id, i.native.question_index, i.tag]).toEqual(["2b3b5c56de32", 0, "2805c8d5d9dfcc11"]);
    expect(parseWireTime(i.since)).toBe(1794089290000);
    expect(hasUnknownValues(i)).toBe(false);
  });

  it("decodesThePositronSnapshot", () => {
    const i = decoded("c17-positron");
    expect(i.withheld).toBe(true);
    expect([i.ask, i.options, i.asker.title]).toEqual([null, null, null]);
    expect(i.risk.level).toBe("protected");
  });

  it("withheldFormEmptiesTheTextSet", () => {
    const i = decoded("c17-poll");
    i.default = { text: "hold", by_text: "17:00Z" };
    i.command = { text: "make test", warning: "Runs the suite", clipped: false };
    i.risk.rule = "prose-yesno";
    i.risk.context_word = "migration";
    i.answer = { answer_id: null, by: "app", device_id: null, via: null, path: "screen", choice: "1", choices: null, condition: "only after 18:00",
      text: "File (2) only", given_at: "1970-01-01T00:00:00.000Z", hold_id: null, due_at: null,
      receipt: { state: "held", code: null, text: null, at: null }, decision: null };
    i.chat = { session_id: "48d63b54-1793914207", route: "discussion", binding: null, turn: "agent", parked: false,
      live_line: "Reading the schema", quick_replies: ["Yes", "No"], last_agent_at: null };
    const w = withheldForm(i);
    expect(w.withheld).toBe(true);
    expect([w.ask, w.context, w.options, w.asker.title]).toEqual([null, null, null, null]);
    expect([w.default, w.command, w.risk.rule, w.risk.context_word, w.native.location]).toEqual([null, null, null, null, null]);
    expect(w.answer).not.toBeNull();
    expect([w.answer?.text, w.answer?.condition]).toEqual([null, null]);
    expect(w.chat).not.toBeNull();
    expect(w.chat?.live_line).toBeNull();
    expect(w.chat?.quick_replies).toEqual([]);
    expect(w.tag).toBe("2805c8d5d9dfcc11");
    expect(w.display_digest.startsWith("3ad37678")).toBe(true);
  });

  it("unknownValuesMeanNeedsPane", () => {
    for (const [key, value] of [["kind", "survey"], ["state", "frozen"], ["source", "telepathy"]] as const) {
      const document = sample("c17-poll");
      document[key] = value;
      expect(hasUnknownValues(decodeItem(document)), key).toBe(true);
    }
  });

  // CC-196 (J237): `options_via` is on an item only while hera says how a tap on its options is carried. It is read as sent,
  // a value this build does not know is one it does not understand, and the withheld form, which has no options, has none.
  it("optionsViaIsReadWhereItIsSentAndAnUnknownOneMeansNeedsPane", () => {
    const plain = decodeItem(sample("c17-poll"));
    expect(["options_via" in plain, hasUnknownValues(plain)]).toEqual([false, false]);
    const nulled = sample("c17-poll");
    nulled.options_via = null;
    expect("options_via" in decodeItem(nulled)).toBe(false);
    const typed = sample("c17-poll");
    typed.options_via = "native-text";
    const read = decodeItem(typed);
    expect([read.options_via, hasUnknownValues(read), "options_via" in withheldForm(read)]).toEqual(["native-text", false, false]);
    const odd = sample("c17-poll");
    odd.options_via = "telepathy";
    expect([decodeItem(odd).options_via, hasUnknownValues(decodeItem(odd))]).toEqual(["telepathy", true]);
    const wrong = sample("c17-poll");
    wrong.options_via = 7;
    expect(() => decodeItem(wrong)).toThrow();
  });

  it("missingKeysReadAsNull", () => {
    const document = sample("c17-poll");
    delete document.notified;
    delete document.form;
    const i = decodeItem(document);
    expect(i.form).toBeNull();
    expect(i.notified).toBeNull();
  });
});

describe("ItemContractTests.swift", () => {
  it("everyFieldDecodesFromItsWireKey", () => {
    const i = decodeItem(fullDocument());
    expect(i).toStrictEqual(full());
    // C1.1's thirty-six keys, `about` among them since J90 and `select` since CC-179, and the page's own mark after them (`superseded`), which is no key of the wire.
    expect(Object.keys(i).length).toBe(37);
    expect(Object.keys(i).at(-1)).toBe("superseded");
    expect(Object.keys(i).slice(0, 36)).toEqual(Object.keys(fullDocument()));
  });

  it("theStewardFixtureIsC17sExample", () => {
    const i = decoded("c17-steward");
    expect([i.id, i.kind, i.source, i.state, i.stream]).toEqual(["stq:nix-steward:nix-4", "poll", "steward", "open", "blocking"]);
    expect([i.seq, i.rev, i.since, i.tag]).toEqual([1044, 1, "2026-11-07T22:18:00.000Z", "9c2d4e6f8a0b1c3d"]);
    expect(i.display_digest).toBe("988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53");
    expect(i.options?.map((o) => o.key)).toEqual(["A", "B"]);
    expect(i.options?.map((o) => o.label)).toEqual(["pin", "follow unstable"]);
    expect(i.options?.map((o) => [o.enabled, o.disabled_reason])).toEqual([[false, NOT_READY], [false, NOT_READY]]);
    expect(i.escapes.reply).toStrictEqual({ enabled: false, via: "steward-condition", reason: NOT_READY });
    expect(i.escapes.chat).toStrictEqual({ enabled: true, via: "conductor", reason: null });
    expect(i.escapes.more).toStrictEqual({ enabled: true, via: "conductor", reason: null });
    expect(i.escapes.drop).toStrictEqual({ enabled: false, via: "conductor", reason: NOT_READY });
    expect(i.blocking).toStrictEqual({ value: true, how: "steward-items", blocks: 2 });
    expect(i.deadline).toBe("2026-11-08T17:00:00.000Z");
    expect(i.default).toStrictEqual({ text: "hold", by_text: "17:00Z" });
    expect([i.asker.title, i.asker.steward, i.asker.topic]).toEqual(["nix-steward", "nix-steward", "nix-config"]);
    expect([i.native.router_id, i.native.question_index, i.native.q_id, i.native.steward]).toEqual([null, null, "nix-4", "nix-steward"]);
    expect([isChatId(i.id), hasUnknownValues(i)]).toEqual([false, false]);
  });

  it("thePermissionFixtureIsVectorD3", () => {
    const i = decoded("d3-permission");
    expect([i.id, i.kind, i.source]).toEqual(["qna:9f3c0d1e2a4b", "yesno", "permission"]);
    expect([isChatId(i.id), hasUnknownValues(i)]).toEqual([false, false]);
    expect([i.since, i.tag]).toEqual(["2026-11-07T22:14:00.000Z", "5b6c7d8e9fa0b1c2"]);
    expect(i.display_digest).toBe("c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53");
    expect(i.ask).toBe("Do you want to proceed?");
    expect(i.options?.map((o) => o.key)).toEqual(["1", "2"]);
    expect(i.options?.map((o) => o.label)).toEqual(["Yes", "No"]);
    expect(i.options?.map((o) => [o.enabled, o.recommended])).toEqual([[true, false], [true, false]]);
    expect([i.asker.session_id, i.asker.title, i.asker.host]).toEqual(["c3d4e5f6-1794010000", "ingest-worker-2", "andoria-08"]);
    expect(i.risk).toStrictEqual({ level: "risky", rule: "permission-dialog", context_word: null });
    expect([i.native.router_id, i.native.question_index]).toEqual(["9f3c0d1e2a4b", 0]);
    expect(i.fingerprint).toBe("f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8");
    expect(i.marks.needs_pane).toBe("Needs the pane until the router can answer this dialog");
    // C12's command text, byte for byte. The fixture writes the four characters
    // outside ASCII as JSON escapes, so this also reads a surrogate pair and the
    // line separator back.
    expect(i.command).not.toBeNull();
    expect([i.command?.warning, i.command?.clipped]).toEqual(["Runs as root on andoria-08", false]);
    const expected = "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/\u00E9tat\n\tgrep -c '\\d' log \u2014 \u{1D538}\u2028end";
    expect(Array.from(utf8(i.command?.text ?? ""))).toEqual(Array.from(utf8(expected)));
  });

  it("theOtherFixturesHoldOnlyListedValues", () => {
    for (const name of ["c17-poll", "c17-positron", "c17-steward", "d3-permission"]) expect(hasUnknownValues(decoded(name)), name).toBe(false);
    expect(hasUnknownValues(full())).toBe(false);
  });

  it("hasUnknownValuesReadsAllTenFields", () => {
    const mutations: [string, (i: Item) => void][] = [
      ["kind", (i) => { i.kind = "survey"; }], ["source", (i) => { i.source = "telepathy"; }], ["state", (i) => { i.state = "frozen"; }],
      ["stream", (i) => { i.stream = "later"; }], ["risk.level", (i) => { i.risk.level = "critical"; }],
      ["context_format", (i) => { i.context_format = "html"; }],
      ["chat.route", (i) => { if (i.chat !== null) i.chat.route = "telegram"; }],
      ["chat.turn", (i) => { if (i.chat !== null) i.chat.turn = "both"; }],
      ["answer.by", (i) => { if (i.answer !== null) i.answer.by = "pigeon"; }],
      ["answer.receipt.state", (i) => { if (i.answer !== null) i.answer.receipt.state = "teleported"; }],
    ];
    expect(mutations.length).toBe(10);
    for (const [name, mutate] of mutations) {
      const i = full();
      mutate(i);
      expect(hasUnknownValues(i), name).toBe(true);
    }
  });

  it("aMissingValueIsNotAnUnknownOne", () => {
    // An item in the history has no stream, and a poll no chat, answer or context_format.
    const i = decoded("c17-poll");
    i.stream = null;
    i.context_format = null;
    expect([i.chat, i.answer]).toEqual([null, null]);
    expect(hasUnknownValues(i)).toBe(false);
  });

  it("withheldFormChangesExactlyC16sTextSet", () => {
    // C1.6's list in wire names, and withheld. A key left out of it that changes, or one in it that stays, fails.
    const textSet = ["withheld", "asker.title", "ask", "context", "options", "default", "command", "risk.rule", "risk.context_word",
      "native.location", "answer.text", "answer.condition", "chat.live_line", "chat.quick_replies"];
    const after = withheldForm(full());
    expect(changedPaths(full(), after)).toEqual(textSet.sort());
    expect(after.chat?.quick_replies).toEqual([]);
    expect(after.options).toBeNull();
    expect(after.withheld).toBe(true);
    // The Swift reads the encoder's output, where a nil has no key. Here the form is the object itself, with every key and its null.
    expect(Object.keys(after)).toEqual(Object.keys(full()));
    expect([after.asker.title, after.ask, after.context, after.default, after.command, after.risk.rule, after.risk.context_word,
      after.native.location, after.answer?.text, after.answer?.condition, after.chat?.live_line]).toEqual(new Array(11).fill(null));
  });

  it("withheldFormDoesNotConjureAnAnswerOrAChat", () => {
    // A poll has neither; the set it does have is the five that the poll fixture fills.
    const poll = decoded("c17-poll");
    const w = withheldForm(poll);
    expect([w.answer, w.chat]).toEqual([null, null]);
    expect(changedPaths(poll, w)).toEqual(["withheld", "asker.title", "ask", "context", "options", "native.location"].sort());
  });

  it("theGatewaysWithheldSnapshotIsAFixedPoint", () => {
    // C1.7's Positron example is the gateway's own withheld form, so this form changes nothing in it.
    const positron = decoded("c17-positron");
    expect(withheldForm(positron)).toStrictEqual(positron);
    expect(withheldForm(withheldForm(full()))).toStrictEqual(withheldForm(full()));
  });

  it("idFamiliesTellAChatFromEveryOther", () => {
    const i = decoded("c17-poll");
    const routerCards = ["qna:2b3b5c56de32"], chats = ["chat:48d63b54-1793914207"];
    const others = ["stq:nix-steward:nix-4", "page:4f1c0e9b8a7d6c5b4a3928170f6e5d4c", "menu:48d63b54-1793914207",
      "ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "pipe:scanner-silent:1"];
    for (const id of [...routerCards, ...chats, ...others]) {
      i.id = id;
      expect(isChatId(i.id), id).toBe(chats.includes(id));
    }
  });

  it("eachMarksFlagIsItsOwn", () => {
    // Three flags cannot all differ in one item, so `full` cannot tell a decoder
    // that reads one of them from another's key. The Swift tries its initializer
    // so; here the three are decoded.
    const flags = ["still_open", "rereading", "returned"].map((raised) => {
      const marks = decodeItem(changed(sample("c17-poll"), "marks." + raised, true)).marks;
      return [marks.still_open, marks.rereading, marks.returned];
    });
    expect(flags).toEqual([[true, false, false], [false, true, false], [false, false, true]]);
  });

  it("notifiedKeepsItsKeysAsTheyArrived", () => {
    // Slice 2's object is no type of the model's, and is kept as the document it came as.
    const document = sample("c17-poll");
    document.notified = { level: "passive", first_at: "2026-11-07T22:09:00.000Z", nested_key: { inner_key: 1 }, cleared_at: null };
    const notified = decodeItem(document).notified;
    expect(notified).toStrictEqual({ level: "passive", first_at: "2026-11-07T22:09:00.000Z", nested_key: { inner_key: 1 }, cleared_at: null });
    expect(isPlain(notified) ? Object.keys(notified) : []).toEqual(["level", "first_at", "nested_key", "cleared_at"]);
  });

  it("keysThatNoTypeNamesAreIgnored", () => {
    const document = sample("c17-poll");
    document.future_field = { a: 1 };
    for (const key of ["asker", "native", "marks", "risk", "blocking"]) changed(document, key + ".future_inner", [1, 2, 3]);
    expect(decodeItem(document)).toStrictEqual(decoded("c17-poll"));
  });

  it("aRequiredKeyThatIsMissingOrNullDoesNotDecode", () => {
    // C1.1's "Null: no" fields. The model refuses such an item, and a model that invented a value would answer it.
    for (const key of ["id", "kind", "since", "asker", "display_digest", "tag"]) {
      expect(refusal(() => decodeItem(changed(sample("c17-poll"), key, undefined)), key).message).toBe("keyNotFound at " + key);
      expect(refusal(() => decodeItem(changed(sample("c17-poll"), key, null)), key).message).toBe("valueNotFound at " + key);
    }
  });
});

describe("WirePrimitivesContractTests.swift", () => {
  it("wireTimeDecodingRefusesWhatParsingRefuses", () => {
    const refused = [
      "2026-11-07T22:20:05Z", "2026-11-07T22:20:05.123+00:00", "2026-11-07t22:20:05.123Z", "2026-11-07T22:20:05.123z", "",
      "2026-11-0:T22:20:05.123Z", "2026-11-/7T22:20:05.123Z", "202a-11-07T22:20:05.123Z",   // not digits: `:` and `/` flank 0 to 9
      "2026-02-30T00:00:00.000Z", "2026-11-07T24:00:00.000Z", "2026-11-07T22:60:05.000Z", "2026-11-07T22:20:60.000Z",   // not moments
    ];
    for (const text of refused) {
      expect(parseWireTime(text), text).toBeNull();
      expect(refusal(() => decodeItem(changed(sample("c17-poll"), "since", text)), text).message).toBe("dataCorrupted at since");
    }
  });

  it("wireEnumsCodeAsPlainStrings", () => {
    // A value is the string that came, listed or not, and is written as that string.
    expect(JSON.stringify({ kind: decoded("c17-poll").kind })).toBe('{"kind":"poll"}');
    const row = decodeItem(changed(changed(sample("chat-discussion"), "kind", "survey"), "chat.route", "pane"));
    expect(row.kind).toBe("survey");
    expect(isKnown(KNOWN.itemKind, row.kind)).toBe(false);
    expect(row.chat?.route).toBe("pane");
    expect(isKnown(KNOWN.chatRoute, row.chat?.route ?? "")).toBe(true);
    expect(isKnown(KNOWN.itemState, "done_for_now")).toBe(true);
    // The paths the gateway reports for answers from elsewhere are no paths
    // this client sends, and an answer that holds one is read all the same.
    for (const path of ["swipe", "text", "chat", "notification", "watch"])
      expect(decodeItem(changed(sample("answered"), "answer.path", path)).answer?.path, path).toBe(path);
  });
});

describe("the item's decoder", () => {
  it("every item among the samples decodes, and its strings are the bytes that came", () => {
    const names = ["answered", "c17-poll", "c17-poll-r6", "c17-positron", "c17-positron-r6", "c17-steward", "chat-dialogs", "chat-discussion",
      "chat-handover", "clio-menu", "clio-notice", "d3-permission", "declared-chat", "declared-menu", "declared-poll", "declared-poll-routine",
      "fleet-chat", "fleet-notice-stall", "history-decision", "history-noise", "history-read", "notice-stall", "page-held", "permission-r8",
      "prose-chat", "prose-page", "prose-yesno", "prose-yesno-chat", "steward-nix-ready", "steward-ready", "withdrawn-pane"];
    expect(names.length).toBe(31);
    for (const name of names) {
      const raw = parseJson(fixture(name)) as { [k: string]: JsonValue };
      const item = decodeItem(raw);
      expect(item.id, name).toBe(raw.id);
      expect(item.ask, name).toBe(raw.ask ?? null);
      expect(item.display_digest, name).toBe(raw.display_digest);
    }
  });

  it("an item's text never reaches a decoding error", () => {
    const raw = parseJson(fixture("c17-poll")) as { [k: string]: JsonValue };
    raw.ask = 7;
    (raw.asker as { [k: string]: JsonValue }).title = "SECRET TITLE";
    let thrown: unknown; try { decodeItem(raw, "data"); } catch (e) { thrown = e; }
    expect((thrown as DecodeError).message).toBe("typeMismatch at data.ask");
    expect(String(thrown)).not.toContain("SECRET");
  });

  it("a key the document leaves out, or holds as null, is present and null after decoding", () => {
    // Every key Item.swift holds as an optional, at every depth of the poll.
    const optional = ["asker.session_id", "asker.title", "asker.tool", "asker.group", "asker.conductor", "asker.steward", "asker.topic",
      "ask", "context", "context_format", "options", "select", "escapes.reply", "escapes.chat", "escapes.more", "escapes.drop", "blocking.how",
      "blocking.blocks", "time_sensitive.how", "deadline", "default", "risk.rule", "risk.context_word", "command", "fingerprint",
      "native.router_id", "native.router_status", "native.question_index", "native.tool_use_id", "native.steward", "native.q_id",
      "native.request_id", "native.dedupe_key", "native.location", "form", "chat", "stream", "reason", "answer", "marks.needs_pane",
      "marks.reread_at", "notice_action", "about", "notified"];
    const expected: Item = {
      id: "qna:2b3b5c56de32", seq: 1042, rev: 1, kind: "poll", source: "menu", shape: "derived", positron: false, withheld: false,
      asker: { session_id: null, title: null, tool: null, host: "hera", group: null, conductor: null, steward: null, topic: null },
      since: "2026-11-07T22:08:10.000Z", ask: null, context: null, context_format: null, options: null, select: null,
      escapes: { reply: null, chat: null, more: null, drop: null }, blocking: { value: true, how: null, blocks: null },
      time_sensitive: { value: false, how: null }, deadline: null, default: null, risk: { level: "routine", rule: null, context_word: null },
      command: null, fingerprint: null, display_digest: "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
      native: { router_id: null, question_index: null, tool_use_id: null, steward: null, q_id: null, discussion_ids: [], location: null },
      form: null, chat: null, state: "open", stream: null, reason: null, answer: null,
      marks: { needs_pane: null, still_open: false, reread_at: null, rereading: false, returned: false },
      notice_action: null, about: null, tag: "2805c8d5d9dfcc11", notified: null, superseded: false,
    };
    const without = sample("c17-poll"), nulled = sample("c17-poll");
    for (const path of optional) {
      changed(without, path, undefined);
      changed(nulled, path, null);
    }
    expect(decodeItem(without)).toStrictEqual(expected);
    expect(decodeItem(nulled)).toStrictEqual(expected);
    // The sub-objects' own optional keys, each left out of a document that holds its object.
    const inner = ["options[0].label", "options[0].description", "options[0].disabled_reason", "escapes.reply.via", "escapes.reply.reason",
      "default.by_text", "command.warning", "chat.binding", "chat.live_line", "chat.last_agent_at", "answer.answer_id", "answer.device_id",
      "answer.via", "answer.path", "answer.choice", "answer.condition", "answer.text", "answer.hold_id", "answer.due_at",
      "answer.receipt.code", "answer.receipt.text", "answer.receipt.at", "answer.decision"];
    for (const path of inner) {
      for (const value of [undefined, null]) {
        const [parent, key] = holder(asDocument(decodeItem(changed(fullDocument(), path, value))), path);
        expect(Object.hasOwn(parent, key) && parent[key] === null, path).toBe(true);
      }
    }
  });

  it("every key Item.swift requires is required: missing is keyNotFound, null valueNotFound, each at its place", () => {
    const required = ["id", "seq", "rev", "kind", "source", "shape", "positron", "withheld", "asker", "asker.host", "since",
      "options[1].key", "options[1].recommended", "options[1].enabled", "escapes", "escapes.reply.enabled", "escapes.chat.enabled",
      "escapes.more.enabled", "escapes.drop.enabled", "blocking", "blocking.value", "time_sensitive", "time_sensitive.value",
      "default.text", "risk", "risk.level", "command.text", "command.clipped", "display_digest", "native", "native.discussion_ids",
      "form.step", "form.steps", "form.review", "chat.session_id", "chat.route", "chat.turn", "chat.parked", "chat.quick_replies", "state",
      "reason.code", "reason.text", "reason.at", "answer.by", "answer.given_at", "answer.receipt", "answer.receipt.state", "marks",
      "marks.still_open", "marks.rereading", "marks.returned", "tag"];
    for (const path of required) {
      expect(refusal(() => decodeItem(changed(fullDocument(), path, undefined)), path).message).toBe("keyNotFound at " + path);
      expect(refusal(() => decodeItem(changed(fullDocument(), path, null)), path).message).toBe("valueNotFound at " + path);
    }
  });

  it("a decoding error names its place by keys and indices, under the path it was given", () => {
    const cases: [string, JsonValue, string][] = [
      ["options[1].key", 7, "typeMismatch at options[1].key"],
      ["options", "A, B", "typeMismatch at options"],
      ["options", [null], "valueNotFound at options[0]"],
      ["options", [["A"]], "typeMismatch at options[0]"],
      ["native.discussion_ids", ["9a8b7c6d5e4f3a2b1c0d9e8f", 3], "typeMismatch at native.discussion_ids[1]"],
      ["chat.quick_replies", "Yes", "typeMismatch at chat.quick_replies"],
      ["escapes.reply", "router-text", "typeMismatch at escapes.reply"],
      ["answer.receipt", [], "typeMismatch at answer.receipt"],
      ["positron", "true", "typeMismatch at positron"],
      ["seq", "1050", "typeMismatch at seq"],
      ["form.steps", 9007199254740992, "dataCorrupted at form.steps"],
      ["blocking.blocks", 1.5, "dataCorrupted at blocking.blocks"],
    ];
    for (const [path, value, message] of cases) expect(refusal(() => decodeItem(changed(fullDocument(), path, value)), path).message).toBe(message);
    expect(refusal(() => decodeItem(changed(fullDocument(), "options[1].key", 7), "data.items[2]"), "under a path").message)
      .toBe("typeMismatch at data.items[2].options[1].key");
    // What is no object is no item, at the top as anywhere.
    for (const stranger of ["an item", 7, true, [fullDocument()]]) {
      expect(refusal(() => decodeItem(stranger), JSON.stringify(stranger).slice(0, 12)).message).toBe("typeMismatch");
      expect(refusal(() => decodeItem(stranger, "item"), "under a path").message).toBe("typeMismatch at item");
    }
    expect(refusal(() => decodeItem(null, "item"), "null").message).toBe("valueNotFound at item");
  });

  it("every timestamp is checked where it stands, and kept as the string it came as", () => {
    const stamps = ["since", "deadline", "chat.last_agent_at", "reason.at", "answer.given_at", "answer.due_at", "answer.receipt.at",
      "marks.reread_at"];
    for (const path of stamps) {
      expect(refusal(() => decodeItem(changed(fullDocument(), path, "2026-02-30T00:00:00.000Z")), path).message).toBe("dataCorrupted at " + path);
      expect(refusal(() => decodeItem(changed(fullDocument(), path, 1794089290000)), path).message).toBe("typeMismatch at " + path);
    }
    // notified is kept as it came, and nothing in it is read as a time.
    expect(decodeItem(changed(fullDocument(), "notified.first_at", "yesterday")).notified).toMatchObject({ first_at: "yesterday" });
  });

  it("the tag must be a tag, and the digest and the fingerprint are kept as sent", () => {
    for (const tag of ["2805C8D5D9DFCC11", "2805c8d5d9dfcc1", "2805c8d5d9dfcc11\n", ""])
      expect(refusal(() => decodeItem(changed(sample("c17-poll"), "tag", tag)), JSON.stringify(tag)).message).toBe("dataCorrupted at tag");
    const odd = decodeItem(changed(changed(sample("c17-poll"), "display_digest", "3AD3 7678"), "fingerprint", ""));
    expect(odd.display_digest).toBe("3AD3 7678");
    expect(odd.fingerprint).toBe("");
  });

  it("text is kept as JSON.parse gave it: never normalized, trimmed or escaped again", () => {
    // Markdown, a line separator, a decomposed letter beside a composed one, a
    // TAB, spaces at both ends, a slash, quotes, a backslash and two astral characters.
    const tricky = "  **Ship** `v2` [now](x)?\u2028e\u0301 \u00E9\n\tC/D \"q\" \\ \u{1D538}\u{1F600}  ";
    const places = ["ask", "context", "asker.title", "options[0].label", "options[0].description", "options[0].disabled_reason",
      "command.text", "command.warning", "answer.text", "answer.condition", "answer.receipt.text", "reason.text", "marks.needs_pane",
      "native.location", "chat.live_line", "default.text", "default.by_text", "escapes.reply.reason"];
    const document = fullDocument();
    for (const path of places) changed(document, path, tricky);
    changed(document, "chat.quick_replies", [tricky]);
    const i = decodeItem(parseJson(JSON.stringify(document)));
    const texts = [i.ask, i.context, i.asker.title, i.options?.[0]?.label, i.options?.[0]?.description, i.options?.[0]?.disabled_reason,
      i.command?.text, i.command?.warning, i.answer?.text, i.answer?.condition, i.answer?.receipt.text, i.reason?.text, i.marks.needs_pane,
      i.native.location, i.chat?.live_line, i.default?.text, i.default?.by_text, i.escapes.reply?.reason, i.chat?.quick_replies[0]];
    expect(texts.length).toBe(places.length + 1);
    for (const text of texts) expect(text).toBe(tricky);
  });
});

describe("hasUnknownValues, on the escapes", () => {
  // C1.2's list for each escape.
  const listed: [string, string[]][] = [
    ["reply", ["router-text", "discussion", "steward-condition"]],
    ["chat", ["router-chat", "discussion", "conductor", "no-then-chat"]],
    ["more", ["conductor"]],
    ["drop", ["conductor"]],
  ];
  const vias = ["router-text", "discussion", "steward-condition", "router-chat", "conductor", "no-then-chat", "pigeon", ""];

  it("an escape that goes by a via outside its own list is an unknown value, enabled or not", () => {
    for (const [escape, own] of listed) {
      for (const via of vias) {
        for (const enabled of [true, false]) {
          const i = full();
          i.escapes = { reply: null, chat: null, more: null, drop: null, [escape]: { enabled, via, reason: null } };
          expect(hasUnknownValues(i), escape + " via " + JSON.stringify(via) + ", " + String(enabled)).toBe(!own.includes(via));
        }
      }
    }
  });

  it("an escape that is absent, or names no via, is not unknown", () => {
    const none = full();
    none.escapes = { reply: null, chat: null, more: null, drop: null };
    expect(hasUnknownValues(none)).toBe(false);
    const unnamed = full();
    const escape = { enabled: false, via: null, reason: "Needs the pane for now" };
    unnamed.escapes = { reply: { ...escape }, chat: { ...escape }, more: { ...escape }, drop: { ...escape } };
    expect(hasUnknownValues(unnamed)).toBe(false);
  });
});

describe("the id families", () => {
  it("a family is the id's prefix with its colon, in lowercase, and nothing like it", () => {
    for (const id of ["chat", "chats:48d63b54-1793914207", "CHAT:48d63b54-1793914207", " chat:48d63b54-1793914207",
      "stq:chat-steward:chat-1", "menu:chat:48d63b54-1793914207", ""])
      expect(isChatId(id), JSON.stringify(id)).toBe(false);
  });
});

describe("withheldForm, as a copy", () => {
  it("the item it was given stays as it was, and shares nothing with the copy", () => {
    const item = full();
    const copy = withheldForm(item);
    expect(item).toStrictEqual(full());
    // Each part that can be changed in place, changed in the copy.
    copy.asker.host = "clio";
    copy.native.discussion_ids.push("another");
    copy.marks.returned = false;
    copy.escapes.reply = null;
    copy.blocking.blocks = 9;
    if (copy.answer !== null) copy.answer.receipt.state = "refused";
    if (copy.chat !== null) copy.chat.parked = false;
    if (isPlain(copy.notified)) copy.notified.count = 3;
    expect(item).toStrictEqual(full());
  });
});

// The closing wave's S8: an id is held to its form, a seq and a rev to whole
// numbers from 0 up, and hasUnknownValues judges every enumeration that C1.1
// and C1.2 list.
describe("the forms an item is held to (C0.5, C1.1, C1.2)", () => {
  it("anIdOutOfItsFormDoesNotDecode", () => {
    // An id goes into a request's path as it stands (C0.5), so one that is no id of a family never becomes an item.
    for (const id of ["qna:2b3b5c56de32/answer", "qna:2b3b5c56de32?x", "qna:2B3B5C56DE32", "qna:2b3b5c56de3", "note:1", "", " qna:2b3b5c56de32",
      "qna:2b3b5c56de32\n", "chat:48d63b54-1793914207/../x", "page:0123456789abcdef0123456789abcde\u00E9"]) {
      const error = refusal(() => decodeItem(changed(sample("c17-poll"), "id", id), "data"), id);
      expect([error.kind, error.path], id).toEqual(["dataCorrupted", "data.id"]);
      expect(error.message, id).toBe("dataCorrupted at data.id");
    }
    // Every family of C0.5 decodes.
    for (const id of ["qna:2b3b5c56de32", "chat:48d63b54-1793914207", "stq:nix-steward:nix-4", "page:0123456789abcdef0123456789abcdef",
      "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", "menu:48d63b54-1793914207", "pipe:scanner-silent:3"])
      expect(decodeItem(changed(sample("c17-poll"), "id", id)).id, id).toBe(id);
  });

  it("aSeqOrARevBelowZeroDoesNotDecode", () => {
    for (const key of ["seq", "rev"]) {
      const error = refusal(() => decodeItem(changed(sample("c17-poll"), key, -1), "data"), key);
      expect([error.kind, error.path], key).toEqual(["dataCorrupted", "data." + key]);
      expect(decodeItem(changed(sample("c17-poll"), key, 0))[key as "seq" | "rev"], key).toBe(0);
      expect(decodeItem(changed(sample("c17-poll"), key, 9007199254740991))[key as "seq" | "rev"], key).toBe(9007199254740991);
    }
  });

  it("hasUnknownValuesJudgesEveryEnumerationTheContractsList", () => {
    // The seven that the first ten left out (the whole-branch review, bytes 5), each with a value no list holds.
    const mutations: [string, (i: Item) => void][] = [
      ["shape", (i) => { i.shape = "zz-unknown"; }],
      ["asker.tool", (i) => { i.asker.tool = "zz-unknown"; }],
      ["blocking.how", (i) => { i.blocking.how = "zz-unknown"; }],
      ["time_sensitive.how", (i) => { i.time_sensitive.how = "zz-unknown"; }],
      ["notice_action", (i) => { i.notice_action = "zz-unknown"; }],
      ["answer.via", (i) => { if (i.answer !== null) i.answer.via = "zz-unknown"; }],
      ["answer.path", (i) => { if (i.answer !== null) i.answer.path = "zz-unknown"; }],
    ];
    for (const [name, mutate] of mutations) {
      const i = full();
      mutate(i);
      expect(hasUnknownValues(i), name).toBe(true);
    }
    // Every value the contracts list for them is known.
    const listed: [string, string[], (i: Item, value: string) => void][] = [
      ["shape", ["derived", "declared"], (i, v) => { i.shape = v; }],
      ["asker.tool", ["claude", "codex", "pi"], (i, v) => { i.asker.tool = v; }],
      ["blocking.how", ["modal", "steward-items", "steward-record", "declared"], (i, v) => { i.blocking.how = v; }],
      ["time_sensitive.how", ["declared", "steward-record", "health"], (i, v) => { i.time_sensitive.how = v; }],
      ["notice_action", ["review-router", "review-builds", "undelivered"], (i, v) => { i.notice_action = v; }],
      ["answer.via", ["iphone", "watch"], (i, v) => { if (i.answer !== null) i.answer.via = v; }],
      ["answer.path", ["screen", "swipe", "keyboard", "text", "chat", "notification", "watch"], (i, v) => { if (i.answer !== null) i.answer.path = v; }],
    ];
    for (const [name, values, set] of listed) {
      for (const value of values) {
        const i = full();
        set(i, value);
        expect(hasUnknownValues(i), name + " " + value).toBe(false);
      }
    }
    // A null is no value, and so not an unknown one.
    const i = full();
    i.asker.tool = null;
    i.blocking.how = null;
    i.time_sensitive.how = null;
    i.notice_action = null;
    if (i.answer !== null) {
      i.answer.via = null;
      i.answer.path = null;
    }
    expect(hasUnknownValues(i)).toBe(false);
    // Every item among the samples holds listed values only, but the one whose unknown value is its point.
    for (const name of ["answered", "c17-poll", "c17-poll-r6", "c17-positron", "c17-positron-r6", "c17-steward", "chat-dialogs", "chat-discussion",
      "chat-handover", "clio-menu", "clio-notice", "d3-permission", "declared-chat", "declared-menu", "declared-poll", "declared-poll-routine",
      "fleet-chat", "fleet-notice-stall", "history-decision", "history-noise", "history-read", "notice-stall", "page-held", "permission-r8",
      "prose-chat", "prose-page", "prose-yesno", "prose-yesno-chat", "steward-nix-ready", "steward-ready", "withdrawn-pane"])
      expect(hasUnknownValues(decoded(name)), name).toBe(false);
  });
});

// The closing wave's S5 (the whole-branch review, bytes 4).
describe("a snapshot that hera has replaced with one this build could not read", () => {
  it("aSupersededSnapshotNeedsThePane", () => {
    // The mark is the page's own, set by the cache alone: the wire has no such key, and the decoder never takes one for it.
    expect(decoded("c17-poll").superseded).toBe(false);
    expect(decodeItem({ ...sample("c17-poll"), superseded: true }).superseded).toBe(false);
    expect(hasUnknownValues(decoded("c17-poll"))).toBe(false);
    // An item that carries it is not understood as it stands, like one with a value this build does not know.
    expect(hasUnknownValues({ ...decoded("c17-poll"), superseded: true })).toBe(true);
    for (const name of ["c17-steward", "prose-chat", "d3-permission", "notice-stall"]) expect(hasUnknownValues({ ...decoded(name), superseded: true }), name).toBe(true);
    // The withheld form keeps it, as it keeps every field that is not words.
    expect(withheldForm({ ...decoded("c17-positron"), superseded: true }).superseded).toBe(true);
  });
});
