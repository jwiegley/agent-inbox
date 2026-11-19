// The chat of any session (the system design's S7.8; C3.4, `POST /v1/chats`):
// what the call comes to, and a chat's title before anything of it is loaded.
// Groups of tests, each named for where its tests come from: a Swift file's
// tests translated, each under its Swift name, then this client's own.
//
// Where the web test differs from the Swift's, each for a rule of the web's:
// - hera's answers are scripted, in the order the Swift's fake gives them.
// - The call is the flow's (`call`), which alone reads what a failed call
//   means (the pre-flight's D11), where the Swift's is the client's.
// - There is one origin, so a call that got no answer is one POST, and the
//   scripted fetch records it, where the Swift's fake records no call that
//   neither listener took: the bodies sent are the Swift's two and that one.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { openSessionChat, titleBeforeLoading } from "../../../src/core/chat/sessionChat";
import { AnswerFlow } from "../../../src/core/item/answerFlow";
import { kindSpoken } from "../../../src/core/lines";
import { GatewayClient } from "../../../src/core/net/client";
import { openDb } from "../../../src/core/store/db";
import { DraftStore } from "../../../src/core/store/drafts";
import { Outbox } from "../../../src/core/store/outbox";
import { TestClock } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks } from "../../support/locks";
import { refusal } from "../../support/pages";
import { ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer as Scripted } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const DEVICE = "7c1e2b9a40d3";
const CHATS = "/v1/chats";

// The Swift tests' sessions: `ingest-worker-5`, which hera's catalog lists, and one it does not list.
const LISTED = "7e8f9a0b-1794020000", UNLISTED = "ffffffff-1790000000";
// The connection's line, as the Swift tests give it.
const OFFLINE = "Offline \u00B7 last synced 14:20";
const offlineLine = (): string => OFFLINE;

let f: ScriptedFetch, flow: AnswerFlow;

beforeEach(async () => {
  f = new ScriptedFetch();
  const clock = new TestClock(T0), db = await openDb(new IDBFactory());
  const identity = { deviceId: DEVICE, privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout });
  flow = new AnswerFlow({ client, outbox: new Outbox(db, DEVICE), drafts: new DraftStore(db), locks: new TestLocks().port(), holdMs: () => 3000,
    offline: () => false, now: clock.now, timeZone: "UTC", deviceId: DEVICE });
  await flow.start();
});

// Answers each request with the next of `answers`, in their order, and every later one with the last.
function inTurn(...answers: Scripted[]): () => Scripted {
  let next = 0;
  return () => {
    const answer = answers[Math.min(next, answers.length - 1)]!;
    next += 1;
    return answer;
  };
}

// The body of each `POST /v1/chats` sent, as its text.
const bodies = (): string[] => f.requests.filter((request) => request.method === "POST" && request.path === CHATS)
  .map((request) => new TextDecoder().decode(request.body));

describe("SessionChatContractTests.swift", () => {
  it("anyListedSessionOpensItsChat", async () => {
    f.on("POST", CHATS, inTurn(
      { status: 200, json: { chat_id: "chat:7e8f9a0b-1794020000", created: true } },
      { status: 422, json: refusal("chat_unavailable", "Chat with this session in the pane for now.") },
      { fail: true },
    ));
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: "chat:7e8f9a0b-1794020000", line: null });
    expect(await openSessionChat(flow, UNLISTED, offlineLine)).toEqual({ chatId: null, line: "Chat with this session in the pane for now." });
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: null, line: OFFLINE });
    expect(bodies()).toEqual(['{"session":"7e8f9a0b-1794020000"}', '{"session":"ffffffff-1790000000"}', '{"session":"7e8f9a0b-1794020000"}']);
  });
});

describe("DialogAppContractTests.swift", () => {
  it("aChatsTitleBeforeItLoadsIsNeverItsId", () => {
    expect(titleBeforeLoading(true)).toBe("Positron item");
    expect(titleBeforeLoading(false)).toBe("Chat");
    expect(titleBeforeLoading(false)).toBe(kindSpoken("chat"));
  });
});

describe("the chat of any session: this client's own", () => {
  // The pre-flight's D11: what a call came to is read by the flow, and each reading has its line here.
  it("aChatThatExistsAlreadyOpensAsOneMadeNow", async () => {
    f.on("POST", CHATS, { status: 200, json: { chat_id: "chat:7e8f9a0b-1794020000", created: false } });
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: "chat:7e8f9a0b-1794020000", line: null });
  });

  it("anAnswerThatCannotBeReadIsNoAnswerAndNamesNoChat", async () => {
    f.on("POST", CHATS, inTurn({ status: 200, json: { created: true } }, { status: 502, text: "<html><body>502 Bad Gateway</body></html>" }));
    // A 2xx that is no answer of C3.4's, and a proxy's page for a gateway it could not reach.
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: null, line: OFFLINE });
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: null, line: OFFLINE });
    expect(bodies()).toHaveLength(2);
  });

  it("aSessionIdOutOfFormIsNeverSent", async () => {
    expect(await openSessionChat(flow, "ares pipeline", offlineLine)).toEqual({ chatId: null, line: "Answer in the pane." });
    expect(f.requests).toEqual([]);
  });

  it("aPairingThatHasEndedOpensNoChat", async () => {
    flow.close();
    expect(await openSessionChat(flow, LISTED, offlineLine)).toEqual({ chatId: null, line: "This device was revoked." });
    expect(f.requests).toEqual([]);
  });
});
