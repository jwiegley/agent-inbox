// The calls and the signed client (C3.1, C4, C0.6): the four calls of the
// foundation as the endpoints build them, one signed fetch for each call, the
// target proved before it is sent, refusals with and without C0.6's body, the
// answers it reads, the stream's opening, the journal before the signature,
// the fifteen seconds, the caller's signal and the client's end.
//
// A test under a Swift test's name is that test translated, from the file its
// block names, onto the calls this client makes and the one origin it has (the
// design, 5.5); the others are this client's own. No test reaches a network:
// fetch is the scripted stand-in, and time the tests' clock.
import { beforeEach, describe, expect, it } from "vitest";
import { canonicalBytes } from "../../../src/core/canonical";
import { encodeQuery } from "../../../src/core/crypto/query";
import type { QueryItem } from "../../../src/core/crypto/query";
import { EMPTY_DIGEST, contentDigest, signatureBase, verify } from "../../../src/core/crypto/sign";
import { notSentHeraRefused } from "../../../src/core/lines";
import { CALL_TIMEOUT_MS, GatewayClient, GatewayError } from "../../../src/core/net/client";
import type { ClientDeps, Identity } from "../../../src/core/net/client";
import { PAGE_LIMIT, openItems, pair, resendMessage, stream, sync } from "../../../src/core/net/endpoints";
import type { Endpoint } from "../../../src/core/net/endpoints";
import { fromHex, utf8 } from "../../../src/core/wire/hex";
import { parseJson } from "../../../src/core/wire/json";
import type { JsonValue } from "../../../src/core/wire/json";
import { TestClock } from "../../support/clock";
import { GENERATOR_B64URL, GENERATOR_HEX, T0, scalarOneKey } from "../../support/keys";
import { ScriptedFetch, StreamScript } from "../../support/scriptedFetch";
import type { Answer, SentRequest } from "../../support/scriptedFetch";

const ORIGIN = "http://127.0.0.1:7444";
const BUNDLE = "a".repeat(64);
const GENERATOR = fromHex(GENERATOR_HEX)!;

// Vector S1 (C12): a whole request, from its body to its Signature-Input.
const S1 = {
  path: "/v1/items/qna:2b3b5c56de32/answer",
  body: '{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}',
  digest: "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:",
  params: '("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"',
};
const ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10";
const MESSAGE_ID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d";
const RESEND_ID = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const CHAT = "chat:48d63b54-1793914207";

// C2.4's example of a sync page, and C6.2's 202.
const SYNC_PAGE = '{"events": [], "next": 1042, "head": 1042, "more": false, "audit": {"records": [], "head": 905, "more": false, "base": {"seq": 0, "hash": "0000000000000000000000000000000000000000000000000000000000000000"}}, "roster": [], "counts": {"unread": 44, "blocking": 12, "rest": 32, "badge": 9, "check": 1, "unreachable": {"clio": 11}}, "health": {}, "server_time": "2026-11-07T22:20:05.311Z"}';
const PAIR_ACCEPTED = '{"device_id": "7c1e2b9a40d3", "state": "pending", "awaiting": ["terminal"], "comparison_code": "239620", "gateway": "hera", "env": "prod"}';
// C0.6's refusals, as the contracts and the Swift tests spell them.
const ITEM_CHANGED = '{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}';
const RESYNC = '{"error": {"code": "resync", "reason": "Too far behind: reloading.", "args": {"oldest": 900, "head": 2000}, "retry_after_s": null}}';
const REVOKED = '{"error": {"code": "device_revoked", "reason": "This device was revoked.", "args": {}, "retry_after_s": null}}';

// The calls of later plans that the Swift tests make, built here as a caller
// would build them: an answer (S1's body, journaled under its answer id), a
// message (journaled under its message id), a held write with no id of its
// own, and a read.
const answer: Endpoint<null> = { method: "POST", path: S1.path, query: [], body: parseJson(S1.body), signWith: "sig",
  journal: { id: ANSWER_ID, kind: "answer" }, decode: () => null };
const message: Endpoint<null> = { method: "POST", path: "/v1/chats/" + CHAT + "/messages", query: [],
  body: { message_id: MESSAGE_ID, text: "Yes", as_command: false, confirm: null, hold_ms: 3000 }, signWith: "sig",
  journal: { id: MESSAGE_ID, kind: "message" }, decode: () => null };
const more: Endpoint<null> = { method: "POST", path: "/v1/items/stq:ingest-steward:ingest-2/more", query: [], body: { hold_ms: 3000 },
  signWith: "sig", journal: null, decode: () => null };
const router: Endpoint<null> = { method: "GET", path: "/v1/router", query: [], body: null, signWith: "sig", journal: null, decode: () => null };
// Send again of that message, as the endpoints build it (W3): journaled under its resend id, the id the new message takes (C3.4).
const resend = resendMessage(CHAT, MESSAGE_ID, { resend_id: RESEND_ID, hold_ms: 3000, shown_message_id: null }, RESEND_ID);
// hera's 202 for it (C3.1).
const RESEND_ACCEPTED = { hold_id: "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", due_at: "2026-11-07T22:20:08.000Z", op: "message", target: CHAT, answer_id: null,
  message_id: RESEND_ID, replayed: false, receipt: null };
const pairing = pair({ code: "day6-mTEWr8OgGabwfPAjg", sigKey: GENERATOR_B64URL, origin: ORIGIN, bundle: BUNDLE });
const firstSync = sync({ after: 0, auditAfter: 0, build: BUNDLE });

let f: ScriptedFetch;
let clock: TestClock;
let identity: Identity;
let client: GatewayClient;

// A client over the scripted fetch and the tests' clock, with `over` in place of those.
function clientOver(over: Partial<ClientDeps> = {}): GatewayClient {
  return new GatewayClient({
    fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout, ...over,
  });
}

beforeEach(async () => {
  f = new ScriptedFetch();
  clock = new TestClock();
  identity = { deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
  client = clientOver();
});

// The error a call failed with, or null for a call that did not fail.
function failure(call: Promise<unknown>): Promise<unknown> {
  return call.then(() => null, (error: unknown) => error);
}

// The same, for a call that must fail as a GatewayError.
async function refused(call: Promise<unknown>): Promise<GatewayError> {
  const error = await failure(call);
  if (!(error instanceof GatewayError)) throw new Error("not a GatewayError: " + String(error));
  return error;
}

// Whether what was sent verifies under the generator over C4.2's base, rebuilt
// from the request as it went: its method, the path and the query the URL
// parser left, its body's own digest and its Signature-Input.
async function verifies(sent: SentRequest): Promise<boolean> {
  const digest = sent.headers["content-digest"], input = sent.headers["signature-input"], signature = sent.headers["signature"];
  if (digest === undefined || input === undefined || signature === undefined || !input.startsWith("inbox=")) return false;
  if (digest !== await contentDigest(new Uint8Array(sent.body))) return false;
  return verify(signatureBase(sent.method, sent.path, sent.query, digest, input.slice("inbox=".length)), signature, GENERATOR);
}

function keyId(sent: SentRequest): string | null {
  return /keyid="([^"]+)"/.exec(sent.headers["signature-input"] ?? "")?.[1] ?? null;
}

function nonce(sent: SentRequest): string | null {
  return /nonce="([^"]+)"/.exec(sent.headers["signature-input"] ?? "")?.[1] ?? null;
}

function created(sent: SentRequest): string | null {
  return /created=([0-9]+);/.exec(sent.headers["signature-input"] ?? "")?.[1] ?? null;
}

// A request held on its way, so that a test acts while it is: `arrived`
// resolves once fetch has it, and `release` gives it its answer.
function gate(): { rule: (request: SentRequest) => Promise<Answer>; arrived: Promise<void>; release: (answer: Answer) => void } {
  let arrive = (): void => {};
  let release = (_answer: Answer): void => {};
  const arrived = new Promise<void>((resolve) => { arrive = resolve; });
  const answered = new Promise<Answer>((resolve) => { release = resolve; });
  return { rule: () => { arrive(); return answered; }, arrived, release };
}

// What happened, in order: each reading of the identity, each journal record
// and each signature, which begins with the taking of its nonce.
function logged(log: string[], broken: { journal?: Error; identity?: Error } = {}): Partial<ClientDeps> {
  return {
    identity: async () => {
      if (broken.identity !== undefined) throw broken.identity;
      log.push("identity");
      return identity;
    },
    nonce: () => {
      log.push("sign");
      return "NmkxjQ3gLBio8-S9irAVuQ";
    },
    journal: {
      record: async (id, kind, at) => {
        // The record is written by the time this returns, and not before: a client that did not wait would sign first.
        await Promise.resolve();
        if (broken.journal !== undefined) throw broken.journal;
        log.push("record " + kind + " " + id + " at " + String(at - T0));
      },
    },
  };
}

// An endpoint on one line: method, path and query as sent, the body's canonical JSON, the key, and its journal entry.
function shape(e: Endpoint<unknown>): string {
  const query = encodeQuery(e.query);
  const body = e.body === null ? "" : " " + new TextDecoder().decode(canonicalBytes(e.body));
  const journal = e.journal === null ? "" : " journal " + e.journal.kind + " " + e.journal.id;
  return e.method + " " + e.path + (query === "" ? "" : "?" + query) + body + " " + e.signWith + journal;
}

describe("the target (C4.2)", () => {
  it("theTargetSentIsTheTargetSignedForEveryByte", async () => {
    const words = "fix: 50% of \"tests\" & more + caf\u00e9 \u{1F642} #1 <a> 'q' ~x,y";
    const history: Endpoint<null> = { method: "GET", path: "/v1/history", body: null, signWith: "sig", journal: null, decode: () => null,
      query: [["q", words], ["since", "2026-10-08T22:20:05.123Z"], ["limit", "50"]] };
    f.on("GET", "/v1/history", { status: 200, json: {} });
    await client.call(history);
    const sent = f.requests[0]!, url = new URL(sent.url);
    expect(url.pathname).toBe("/v1/history");
    expect(url.search).toBe("?q=fix:%2050%25%20of%20%22tests%22%20%26%20more%20%2B%20caf%C3%A9%20%F0%9F%99%82%20%231%20%3Ca%3E%20%27q%27%20~x,y&since=2026-10-08T22:20:05.123Z&limit=50");
    const base = signatureBase("GET", url.pathname, url.search.slice(1), sent.headers["content-digest"]!, sent.headers["signature-input"]!.slice("inbox=".length));
    expect(await verify(base, sent.headers["signature"]!, fromHex(GENERATOR_HEX)!)).toBe(true);     // what the gateway will rebuild from the raw target
    // And each byte of 0x00 to 0x7F as a query value on its own: the same three checks.
    for (let b = 0x00; b <= 0x7f; b += 1) {
      const character = String.fromCharCode(b);
      // C4.2's set as the contracts write it, not as encodeQuery does.
      const encoded = /^[A-Za-z0-9._~:,-]$/.test(character) ? character : "%" + (b < 0x10 ? "0" : "") + b.toString(16).toUpperCase();
      const one: Endpoint<null> = { ...history, query: [["q", character]] };
      await client.call(one);
      const went = f.requests.at(-1)!, target = new URL(went.url);
      expect(target.pathname, "byte " + b).toBe("/v1/history");
      expect(target.search, "byte " + b).toBe("?q=" + encoded);
      const rebuilt = signatureBase("GET", target.pathname, target.search.slice(1), went.headers["content-digest"]!, went.headers["signature-input"]!.slice("inbox=".length));
      expect(await verify(rebuilt, went.headers["signature"]!, GENERATOR), "byte " + b).toBe(true);
    }
    expect(f.requests.length).toBe(129);
  });

  it("aTargetTheBrowserWouldRewriteIsNeverSent", async () => {
    for (const path of ["/v1/items/../x", "/v1/items/a b", "/v1/items/%2e%2e/x", "/v1/x#y", "/v1/x?y", "//evil/x", "/v1/items/a\\b", "v1/sync"]) {
      const bad: Endpoint<null> = { method: "GET", path, query: [], body: null, signWith: "sig", journal: null, decode: () => null };
      await expect(client.call(bad), path).rejects.toMatchObject({ kind: "target" });
    }
    expect(f.requests).toEqual([]);
  });

  // The closing wave's S8 (the whole-branch review, bytes 7).
  it("aQueryWithALoneSurrogateIsRefusedBeforeItIsSigned", async () => {
    const log: string[] = [];
    client = clientOver(logged(log));
    for (const text of ["half \uD83D", "\uDE42 half"]) {
      const search: Endpoint<null> = { method: "GET", path: "/v1/history", query: [["q", text]], body: null, signWith: "sig", journal: null, decode: () => null };
      await expect(client.call(search), "call").rejects.toMatchObject({ kind: "target" });
      const named: Endpoint<null> = { ...search, query: [[text, "1"]] };
      await expect(client.open(named, new AbortController().signal), "open").rejects.toMatchObject({ kind: "target" });
    }
    // Nothing was signed, and nothing sent: hera never searches for U+FFFD in the place of what was typed.
    expect(log.filter((entry) => entry === "sign")).toEqual([]);
    expect(f.requests).toEqual([]);
  });

  it("aTargetIsProvedBeforeItIsSignedAndForTheStreamToo", async () => {
    const log: string[] = [];
    const proving = clientOver(logged(log));
    const bad: Endpoint<null> = { method: "GET", path: "/v1/items/../x", query: [["after", "0"]], body: null, signWith: "sig", journal: null, decode: () => null };
    const error = await refused(proving.open(bad, new AbortController().signal));
    expect([error.kind, error.status, error.refusal]).toEqual(["target", null, null]);
    expect(await refused(proving.call(bad))).toMatchObject({ kind: "target" });
    // Nothing was signed for it, and nothing sent.
    expect(log).toEqual(["identity", "identity"]);
    expect(f.requests).toEqual([]);
    // The journal comes first, as for any call: an id recorded and never sent costs nothing, one sent and never recorded an alarm.
    expect(await refused(proving.call({ ...answer, path: "/v1/items/a b/answer" }))).toMatchObject({ kind: "target" });
    expect(log.slice(2)).toEqual(["identity", "record answer " + ANSWER_ID + " at 0"]);
    // An origin that is no origin sends nothing either: one with a path, a query or a last slash of its own.
    for (const origin of ["http://127.0.0.1:7444/", "http://127.0.0.1:7444/inbox", "http://127.0.0.1:7444?x=1", "HTTP://127.0.0.1:7444", "127.0.0.1:7444", ""])
      expect(await refused(clientOver({ origin }).call(firstSync)), origin).toMatchObject({ kind: "target" });
    expect(f.requests).toEqual([]);
  });

  it("everyIdOfC05GoesIntoAPathAsItStands", async () => {
    for (const id of ["qna:2b3b5c56de32", "chat:48d63b54-1793914207", "stq:nix-steward:nix-4", "page:" + "a".repeat(32),
                      "ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "menu:48d63b54-1793914207", "pipe:host-clio:3"]) {
      f.on("GET", "/v1/items/" + id, { status: 200, json: {} });
      await client.call({ method: "GET", path: "/v1/items/" + id, query: [], body: null, signWith: "sig", journal: null, decode: () => null });
      expect(f.requests.at(-1)!.path).toBe("/v1/items/" + id);
      expect(await verifies(f.requests.at(-1)!), id).toBe(true);
    }
  });
});

describe("the calls (C3.1, C2.4, C6.2)", () => {
  it("theSyncAndThePairingAreC24sAndC62s", async () => {
    expect(encodeQuery(sync({ after: 0, auditAfter: 0, build: "a".repeat(64) }).query)).toBe("after=0&limit=500&audit_after=0&build=" + "a".repeat(64));
    expect(encodeQuery(stream(1042).query)).toBe("after=1042");
    expect(encodeQuery(openItems().query)).toBe("state=open");
    const p = pair({ code: "day6-mTEWr8OgGabwfPAjg", sigKey: GENERATOR_B64URL, origin: "http://127.0.0.1:7444", bundle: "a".repeat(64) });
    expect([p.method, p.path, p.signWith]).toEqual(["POST", "/v1/pair", "pairing"]);
    expect(new TextDecoder().decode(canonicalBytes(p.body))).toBe('{"build":{"commit":"' + "a".repeat(64) + '","profile_expires_at":null},"code":"day6-mTEWr8OgGabwfPAjg","key_storage":"webcrypto","model":null,"name":null,"origin":"http://127.0.0.1:7444","os":null,"platform":"web","rekey":null,"roster_guard":"none","roster_key":null,"sig_key":"' + GENERATOR_B64URL + '"}');
  });

  it("theCallsReadTheirOwnAnswers", async () => {
    f.on("GET", "/v1/sync", { status: 200, text: SYNC_PAGE });
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 1042 } });
    f.on("POST", "/v1/pair", { status: 202, text: PAIR_ACCEPTED });
    const page = await client.call(firstSync);
    expect([page.next, page.head, page.more, page.counts.badge, page.server_time]).toEqual([1042, 1042, false, 9, "2026-11-07T22:20:05.311Z"]);
    expect(await client.call(openItems())).toEqual({ items: [], head: 1042 });
    expect(await client.call(pairing)).toEqual({ device_id: "7c1e2b9a40d3", state: "pending", awaiting: ["terminal"], comparison_code: "239620",
      gateway: "hera", env: "prod" });
    expect(f.requests.map((r) => r.method + " " + r.path + "?" + r.query)).toEqual([
      "GET /v1/sync?after=0&limit=500&audit_after=0&build=" + BUNDLE, "GET /v1/items?state=open", "POST /v1/pair?",
    ]);
    expect(stream(0).decode(null)).toBeNull();
    expect(PAGE_LIMIT).toBe(500);
  });
});

// The closing wave's S2 (the whole-branch review, bytes 1).
describe("how an answer is read (C0.2, C0.3)", () => {
  it("aPageIsReadPartByPartAndABodyOfTheClientsOwnReadingWhole", async () => {
    // A sync page and the open items are read part by part: a float under a key no type names costs nothing.
    f.on("GET", "/v1/sync", { status: 200, text: SYNC_PAGE.replace('"events": []', '"zz_extra": 1.25, "events": []') });
    expect((await client.call(firstSync)).next).toBe(1042);
    f.on("GET", "/v1/items", { status: 200, text: '{"items": [], "head": 7, "zz_ratio": 0.5}' });
    expect(await client.call(openItems())).toEqual({ items: [], head: 7 });
    // The pairing's answer is one object of the client's own reading, and is read whole: the same float refuses it.
    f.on("POST", "/v1/pair", { status: 202, text: PAIR_ACCEPTED.replace('"env": "prod"', '"env": "prod", "zz_ratio": 0.5') });
    const failed = await refused(client.call(pairing));
    expect([failed.kind, failed.message]).toEqual(["decoding", "POST /v1/pair: dataCorrupted"]);
    f.on("POST", "/v1/pair", { status: 202, text: PAIR_ACCEPTED });
    expect((await client.call(pairing)).device_id).toBe("7c1e2b9a40d3");
    // And so is a refusal's body: one with such a number is not C0.6's, and the device's own line stands for it.
    f.on("GET", "/v1/sync", { status: 409, text: ITEM_CHANGED.replace('"args": {}', '"args": {"ratio": 0.5}') });
    expect((await refused(client.call(firstSync))).refusal?.error.reason).toBe(notSentHeraRefused(409));
    // An endpoint that does not say it is read by parts is read whole.
    f.on("GET", "/v1/router", { status: 200, text: '{"zz_ratio": 0.5}' });
    expect((await refused(client.call(router))).kind).toBe("decoding");
  });
});

describe("the request (C4.1, C4.3)", () => {
  it("aPairingSignsUnderItsOwnPointAndNeedsNoDeviceId", async () => {
    identity = { ...identity, deviceId: null };
    f.on("POST", "/v1/pair", { status: 202, text: PAIR_ACCEPTED });
    await client.call(pairing);
    const sent = f.requests[0]!;
    expect(keyId(sent)).toBe("pair:BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU");
    expect(keyId(sent)?.length).toBe(92);
    expect(await verifies(sent)).toBe(true);
    // Every other call signs under the device's id, and there is none: nothing is signed and nothing sent.
    const log: string[] = [];
    const unpaired = clientOver(logged(log));
    for (const call of [unpaired.call(firstSync), unpaired.call(answer), unpaired.open(stream(0), new AbortController().signal)]) {
      const error = await refused(call);
      expect([error.kind, error.status, error.refusal]).toEqual(["notPaired", null, null]);
    }
    expect(log).toEqual(["identity", "identity", "identity"]);
    expect(f.requests.length).toBe(1);
    // A browser that keeps no key at all signs nothing, a pairing included.
    const keyless = clientOver({ identity: async () => null });
    expect(await refused(keyless.call(pairing))).toMatchObject({ kind: "notPaired" });
    expect(await refused(keyless.call(firstSync))).toMatchObject({ kind: "notPaired" });
    expect(f.requests.length).toBe(1);
  });

  it("everyTransmissionHasANewNonceAndCreated", async () => {
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 0 } });
    await client.call(openItems());
    await clock.advance(1000);
    await client.call(openItems());
    const [first, second] = [f.requests[0]!, f.requests[1]!];
    expect([created(first), created(second)]).toEqual(["1794090005", "1794090006"]);
    expect(nonce(first)).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(nonce(second)).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(nonce(first)).not.toBe(nonce(second));
    expect(first.headers["signature"]).not.toBe(second.headers["signature"]);
    expect([await verifies(first), await verifies(second)]).toEqual([true, true]);
  });

  it("theRequestCarriesNoCredentialAndFollowsNoRedirect", async () => {
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 0 } });
    f.on("POST", "/v1/pair", { status: 202, text: PAIR_ACCEPTED });
    await client.call(openItems());
    await client.call(pairing);
    for (const sent of f.requests) {
      expect([sent.init.cache, sent.init.credentials, sent.init.redirect, sent.init.referrerPolicy], sent.path)
        .toEqual(["no-store", "omit", "error", "no-referrer"]);
      expect(sent.init.signal, sent.path).toBeInstanceOf(AbortSignal);
      expect(Object.keys(sent.init).sort(), sent.path).toEqual(
        ["body", "cache", "credentials", "headers", "method", "redirect", "referrerPolicy", "signal"].filter((key) => key !== "body" || sent.method === "POST"));
    }
    const [get, post] = [f.requests[0]!, f.requests[1]!];
    expect([get.url, get.init.method]).toEqual([ORIGIN + "/v1/items?state=open", "GET"]);
    // A GET has no body and no content-type.
    expect("body" in get.init).toBe(false);
    expect(get.body.length).toBe(0);
    expect(Object.keys(get.headers).sort()).toEqual(["content-digest", "signature", "signature-input"]);
    expect(Object.keys(post.headers).sort()).toEqual(["content-digest", "content-type", "signature", "signature-input"]);
    expect([post.url, post.init.method, post.headers["content-type"]]).toEqual([ORIGIN + "/v1/pair", "POST", "application/json"]);
  });

  it("theBrowsersOwnFunctionsAreCalledByThemselves", async () => {
    // The page's fetch and timers refuse to be called as members of another object, so each function the client is
    // handed goes with no receiver.
    const receivers: [string, unknown][] = [];
    const bare = clientOver({
      fetch: function (this: unknown, input, init) { receivers.push(["fetch", this]); return f.fetch(input, init); },
      setTimeout: function (this: unknown, fn, ms) { receivers.push(["setTimeout", this]); return clock.setTimeout(fn, ms); },
      clearTimeout: function (this: unknown, id) { receivers.push(["clearTimeout", this]); clock.clearTimeout(id); },
      now: function (this: unknown) { receivers.push(["now", this]); return clock.now(); },
      nonce: function (this: unknown) { receivers.push(["nonce", this]); return "NmkxjQ3gLBio8-S9irAVuQ"; },
      identity: function (this: unknown) { receivers.push(["identity", this]); return Promise.resolve(identity); },
    });
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 0 } });
    f.on("GET", "/v1/stream", { status: 200, stream: new StreamScript() });
    await bare.call(openItems());
    await bare.open(stream(0), new AbortController().signal);
    expect([...new Set(receivers.map(([name]) => name))].sort()).toEqual(["clearTimeout", "fetch", "identity", "nonce", "now", "setTimeout"]);
    expect(receivers.filter(([, receiver]) => receiver !== undefined)).toEqual([]);
  });
});

describe("the fifteen seconds and the caller's signal", () => {
  it("fifteenSecondsWithoutAnAnswerIsATransportFailure", async () => {
    f.on("GET", "/v1/sync", { hang: true });
    const call = client.call(sync({ after: 0, auditAfter: 0, build: "a".repeat(64) })).catch((e) => e);
    await clock.advance(14_999); expect(clock.pending).toBe(1);
    await clock.advance(1);
    expect(await call).toMatchObject({ kind: "transport" });
    expect(await call).toBeInstanceOf(GatewayError);
    expect([clock.pending, f.requests.length, CALL_TIMEOUT_MS]).toEqual([0, 1, 15_000]);
  });

  it("theFifteenSecondsCoverTheBodyAndEndWithTheAnswer", async () => {
    // An answer in time leaves no timer behind, a refusal no more than an answer.
    f.on("GET", "/v1/items", { status: 200, json: { items: [], head: 0 } });
    await client.call(openItems());
    f.on("GET", "/v1/items", { status: 409, text: ITEM_CHANGED });
    await failure(client.call(openItems()));
    expect(clock.pending).toBe(0);
    // An answer whose body never ends is given up like no answer, and its body let go.
    const stalled = new StreamScript();
    f.on("GET", "/v1/items", { status: 200, stream: stalled });
    stalled.push('{"items": [');
    const call = failure(client.call(openItems()));
    await clock.advance(14_999);
    expect([clock.pending, stalled.cancelled]).toEqual([1, false]);
    await clock.advance(1);
    expect(await call).toMatchObject({ kind: "transport", status: null, refusal: null });
    expect([clock.pending, stalled.cancelled]).toEqual([0, true]);
  });

  it("aFailureOfFetchOrOfTheBodyIsATransportFailure", async () => {
    f.on("GET", "/v1/items", { fail: true });
    expect(await refused(client.call(openItems()))).toMatchObject({ kind: "transport", status: null, refusal: null });
    const broken = new StreamScript();
    f.on("GET", "/v1/items", { status: 200, stream: broken });
    broken.push('{"items": [');
    broken.fail();
    expect(await refused(client.call(openItems()))).toMatchObject({ kind: "transport" });
    // A refusal whose body breaks off is no refusal read: the request may or may not have been taken.
    const cut = new StreamScript();
    f.on("GET", "/v1/items", { status: 409, stream: cut });
    cut.fail();
    expect(await refused(client.call(openItems()))).toMatchObject({ kind: "transport" });
    f.on("GET", "/v1/stream", { fail: true });
    expect(await refused(client.open(stream(0), new AbortController().signal))).toMatchObject({ kind: "transport" });
    expect(clock.pending).toBe(0);
  });

  it("theCallersSignalAbortsAsAborted", async () => {
    const log: string[] = [];
    const calling = clientOver(logged(log));
    // On its way: the call ends as aborted, and its fifteen seconds with it.
    const stop = new AbortController();
    const held = gate();
    f.on("POST", S1.path, held.rule);
    const call = refused(calling.call(answer, stop.signal));
    await held.arrived;
    expect(clock.pending).toBe(1);
    stop.abort();
    const error = await call;
    expect([error.kind, error.status, error.refusal]).toEqual(["aborted", null, null]);
    expect(clock.pending).toBe(0);
    expect(log).toEqual(["identity", "record answer " + ANSWER_ID + " at 0", "sign"]);
    // Before it began: nothing is read, journaled, signed or sent.
    expect(await refused(calling.call(answer, stop.signal))).toMatchObject({ kind: "aborted" });
    expect(await refused(calling.open(stream(0), stop.signal))).toMatchObject({ kind: "aborted" });
    expect([log.length, f.requests.length, clock.pending]).toEqual([3, 1, 0]);
    // While it was made ready: nothing is sent, though hera would answer.
    f.on("POST", S1.path, { status: 202, json: {} });
    f.on("GET", "/v1/stream", { status: 200, stream: new StreamScript() });
    for (const send of [(c: GatewayClient, s: AbortSignal) => c.call(answer, s), (c: GatewayClient, s: AbortSignal) => c.open(stream(0), s)]) {
      const early = new AbortController();
      const readying = clientOver({ identity: async () => { early.abort(); return identity; } });
      expect(await refused(send(readying, early.signal))).toMatchObject({ kind: "aborted" });
    }
    expect([f.requests.length, clock.pending]).toEqual([1, 0]);
    // The stream's opening has no time of its own, and ends by its signal alone.
    f.on("GET", "/v1/stream", { hang: true });
    const closing = new AbortController();
    const opening = refused(client.open(stream(0), closing.signal));
    await clock.advance(10 * CALL_TIMEOUT_MS);
    expect([clock.pending, f.requests.length]).toEqual([0, 2]);
    closing.abort();
    expect(await opening).toMatchObject({ kind: "aborted" });
  });
});

// The closing wave's S7 (the whole-branch review, engine 8).
describe("the caller's abort between the signature and the sending", () => {
  it("anAbortInTheTickBetweenSigningAndSendingIsHonoured", async () => {
    // A signal that reads unaborted while the request is made ready, and aborted from then on, with no event: the
    // abort fell in the tick after the last look of the signing, before the call's listener was added.
    function abortedAfter(reads: number): { signal: AbortSignal; looks: () => number } {
      let looked = 0;
      const signal = {
        get aborted(): boolean {
          looked += 1;
          return looked > reads;
        },
        addEventListener: () => {},
        removeEventListener: () => {},
      };
      return { signal: signal as unknown as AbortSignal, looks: () => looked };
    }
    f.on("POST", S1.path, { status: 202, json: {} });
    // The signing looks at the signal twice, before it begins and after the signature.
    const late = abortedAfter(2);
    const error = await refused(client.call(answer, late.signal));
    expect([error.kind, late.looks()]).toEqual(["aborted", 3]);
    // Nothing was handed to fetch, and no timer was left.
    expect([f.requests.length, clock.pending]).toEqual([0, 0]);
    // The stream's opening the same.
    f.on("GET", "/v1/stream", { status: 200, stream: new StreamScript() });
    const opening = abortedAfter(2);
    expect((await refused(client.open(stream(0), opening.signal))).kind).toBe("aborted");
    expect(f.requests.length).toBe(0);
  });
});

describe("PairingTests.swift", () => {
  // The web body's form: the Swift's is a native device's, with its name, model, system, roster key and guard,
  // where a web device sends null for each but the guard, `none`, and its origin beside them (the design, 5.2, 5.6 row 8).
  it("pairBody", () => {
    const body = pair({ code: "day6-mTEWr8OgGabwfPAjg", sigKey: "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU",
      origin: "https://inbox.hera.lan", bundle: "0123456789abcdef".repeat(4) }).body;
    expect(new TextDecoder().decode(canonicalBytes(body))).toBe('{"build":{"commit":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","profile_expires_at":null},"code":"day6-mTEWr8OgGabwfPAjg","key_storage":"webcrypto","model":null,"name":null,"origin":"https://inbox.hera.lan","os":null,"platform":"web","rekey":null,"roster_guard":"none","roster_key":null,"sig_key":"BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"}');
  });
});

describe("GatewayClientTests.swift", () => {
  // The sig and the pairing rows; a web device has no roster key (the design, 5.1), and its build is the bundle id.
  it("signsWithTheRightKey", async () => {
    f.on("GET", "/v1/sync", { status: 200, text: SYNC_PAGE });
    f.on("POST", "/v1/pair", { status: 202, text: PAIR_ACCEPTED });
    await client.call(firstSync);
    await client.call(pairing);
    expect(f.requests.map(keyId)).toEqual(["7c1e2b9a40d3.sig",
      "pair:BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU"]);
    expect(f.requests[0]?.headers["content-digest"]).toBe("sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:");
    expect(f.requests[0]?.query).toBe("after=0&limit=500&audit_after=0&build=" + BUNDLE);
  });

  it("refusalsDecode", async () => {
    const read: Endpoint<null> = { method: "POST", path: "/v1/items/qna:2b3b5c56de32/read", query: [],
      body: { read: true, reason: "read", hold_ms: 3000 }, signWith: "sig", journal: null, decode: () => null };
    f.on("POST", "/v1/items/qna:2b3b5c56de32/read", { status: 409, text: ITEM_CHANGED });
    const error = await refused(client.call(read));
    expect([error.kind, error.status, error.refusal?.error.reason]).toEqual(["refused", 409, "Item changed: look again."]);
  });
});

describe("GatewayClientContractTests.swift", () => {
  it("everyCallOfC31", () => {
    const calls: [string, string][] = [
      [shape(sync({ after: 1012, auditAfter: 905, build: BUNDLE })), "GET /v1/sync?after=1012&limit=500&audit_after=905&build=" + BUNDLE + " sig"],
      [shape(sync({ after: 0, auditAfter: 0, build: BUNDLE })), "GET /v1/sync?after=0&limit=500&audit_after=0&build=" + BUNDLE + " sig"],
      [shape(sync({ after: 7, auditAfter: 0, build: BUNDLE, limit: 50 })), "GET /v1/sync?after=7&limit=50&audit_after=0&build=" + BUNDLE + " sig"],
      [shape(stream(1043)), "GET /v1/stream?after=1043 sig"],
      [shape(openItems()), "GET /v1/items?state=open sig"],
      [shape(pairing), 'POST /v1/pair {"build":{"commit":"' + BUNDLE + '","profile_expires_at":null},"code":"day6-mTEWr8OgGabwfPAjg",'
        + '"key_storage":"webcrypto","model":null,"name":null,"origin":"http://127.0.0.1:7444","os":null,"platform":"web","rekey":null,'
        + '"roster_guard":"none","roster_key":null,"sig_key":"' + GENERATOR_B64URL + '"} pairing'],
    ];
    for (const [made, expected] of calls) expect(made).toBe(expected);
    // None of the four signs under an id of its own, so none is journaled.
    expect([firstSync.journal, stream(0).journal, openItems().journal, pairing.journal]).toEqual([null, null, null, null]);
  });

  it("vectorS1GoesOutAsSigned", async () => {
    f.on("POST", S1.path, { status: 202, json: {} });
    // A clock 0.999 s past the vector's second: `created` is whole seconds, not rounded up.
    const fixed = clientOver({ now: () => 1794090005999, nonce: () => "NmkxjQ3gLBio8-S9irAVuQ" });
    const s1: Endpoint<JsonValue | null> = { method: "POST", path: S1.path, query: [], body: parseJson(S1.body), signWith: "sig", journal: null,
      decode: (body) => body };
    expect(await fixed.call(s1)).toEqual({});
    expect(f.requests.length).toBe(1);
    const sent = f.requests[0]!;
    expect([sent.method, sent.path, sent.query]).toEqual(["POST", S1.path, ""]);
    expect(sent.body).toEqual(utf8(S1.body));
    expect(sent.body.length).toBe(250);
    const signature = sent.headers["signature"]!;
    expect(sent.headers).toEqual({ "content-digest": S1.digest, "signature-input": "inbox=" + S1.params, signature,
      "content-type": "application/json" });
    expect(await verify(signatureBase("POST", S1.path, "", S1.digest, S1.params), signature, GENERATOR)).toBe(true);
  });

  it("aReadSendsNoBodyAndNoContentType", async () => {
    f.on("GET", "/v1/router", { status: 200, json: {} });
    await client.call(router);
    const sent = f.requests[0]!;
    expect(sent.body.length).toBe(0);
    expect(Object.keys(sent.headers).sort()).toEqual(["content-digest", "signature", "signature-input"]);
    expect(sent.headers["content-digest"]).toBe("sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:");
    expect(sent.headers["content-digest"]).toBe(EMPTY_DIGEST);
    expect(await verifies(sent)).toBe(true);
  });

  it("eachCallSignsWithItsKey", async () => {
    const log: string[] = [];
    const calling = clientOver({ identity: logged(log).identity! });
    f.on("POST", "/v1/pair", { status: 202, text: PAIR_ACCEPTED });
    f.on("GET", "/v1/sync", { status: 200, text: SYNC_PAGE });
    f.on("GET", "/v1/stream", { status: 200, stream: new StreamScript() });
    f.on("GET", "/v1/router", { status: 200 });
    await calling.call(pairing);
    await calling.call(firstSync);
    await calling.open(stream(0), new AbortController().signal);
    await calling.call(router);
    const pairKey = "pair:" + GENERATOR_B64URL, sig = "7c1e2b9a40d3.sig";
    expect(pairKey.length).toBe(92);
    expect(f.requests.map(keyId)).toEqual([pairKey, sig, sig, sig]);
    // One key signs them all: a web device has no other (the design, 5.1).
    expect(await Promise.all(f.requests.map(verifies))).toEqual([true, true, true, true]);
    // Each call reads the identity once.
    expect(log).toEqual(["identity", "identity", "identity", "identity"]);
  });

  it("theJournalComesBeforeTheFirstSignature", async () => {
    const log: string[] = [];
    const calling = clientOver(logged(log));
    for (const path of [answer.path, message.path, more.path]) f.on("POST", path, { status: 202, json: {} });
    f.on("POST", resend.path, { status: 202, json: RESEND_ACCEPTED });
    f.on("GET", "/v1/router", { status: 200, json: {} });
    await calling.call(answer);
    expect(log).toEqual(["identity", "record answer " + ANSWER_ID + " at 0", "sign"]);
    await clock.advance(1500);
    await calling.call(message);
    expect((await calling.call(resend)).message_id).toBe(RESEND_ID);
    await calling.call(more);
    await calling.call(router);
    // The record's time is the clock's, in milliseconds. A resend's record is a message's, under its resend id: the
    // journal has the two kinds (C3.4; the design, 7.3), where the Swift's has a third, `resend`.
    expect(log.slice(3)).toEqual(["identity", "record message " + MESSAGE_ID + " at 1500", "sign",
      "identity", "record message " + RESEND_ID + " at 1500", "sign", "identity", "sign", "identity", "sign"]);
    expect(f.requests[2]?.path).toBe("/v1/chats/" + CHAT + "/messages/" + MESSAGE_ID + "/resend");
    // Without a journal the same answer goes as well.
    for (const journal of [null, undefined]) {
      await clientOver({ journal }).call(answer);
      expect(await verifies(f.requests.at(-1)!)).toBe(true);
    }
    expect(f.requests.length).toBe(7);
  });

  it("aJournalOrIdentityThatFailsSendsNothing", async () => {
    const log: string[] = [];
    const broken = new Error("broken");
    // Each error is thrown as it stands, the very one.
    expect(await failure(clientOver(logged(log, { journal: broken })).call(answer))).toBe(broken);
    expect(await failure(clientOver(logged(log, { identity: broken })).call(router))).toBe(broken);
    expect(await failure(clientOver(logged(log, { identity: broken })).open(stream(0), new AbortController().signal))).toBe(broken);
    expect(log).toEqual(["identity"]);
    expect(f.requests).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  it("aCallOfAPairingThatHasEndedIsRefusedAndItsReplyDropped", async () => {
    const log: string[] = [];
    const ending = clientOver(logged(log));
    const held = gate();
    f.on("POST", S1.path, held.rule);
    const write = refused(ending.call(answer));
    await held.arrived;
    ending.end();
    held.release({ status: 202, json: {} });
    const dropped = await write;
    expect([dropped.kind, dropped.status, dropped.refusal]).toEqual(["notPaired", null, null]);
    expect(log).toEqual(["identity", "record answer " + ANSWER_ID + " at 0", "sign"]);
    expect(clock.pending).toBe(0);

    f.on("GET", "/v1/router", { status: 200, json: {} });
    f.on("GET", "/v1/stream", { status: 200, stream: new StreamScript() });
    expect(await refused(ending.call(router))).toMatchObject({ kind: "notPaired" });
    expect(await refused(ending.call(answer))).toMatchObject({ kind: "notPaired" });
    expect(await refused(ending.call(pairing))).toMatchObject({ kind: "notPaired" });
    expect(await refused(ending.open(stream(0), new AbortController().signal))).toMatchObject({ kind: "notPaired" });
    // Nothing journaled, no key asked for, nothing sent.
    expect([log.length, f.requests.length]).toEqual([3, 1]);
  });

  it("aFailureThatComesBackOnceThePairingEndedIsDroppedToo", async () => {
    // Whatever comes back for a call on its way when the client ends is dropped: a failure, a refusal, an answer that cannot be read.
    const answers: Answer[] = [{ fail: true }, { status: 403, text: REVOKED }, { status: 200, text: "<html>" }];
    for (const came of answers) {
      const ending = clientOver();
      const held = gate();
      f.on("POST", S1.path, held.rule);
      const write = refused(ending.call(answer));
      await held.arrived;
      ending.end();
      held.release(came);
      expect(await write, JSON.stringify(came)).toMatchObject({ kind: "notPaired", status: null, refusal: null });
    }
    // A stream that opens after the end is handed to no one, and let go.
    const script = new StreamScript();
    for (const came of [{ status: 200, stream: script }, { status: 403, text: REVOKED }, { fail: true }] satisfies Answer[]) {
      const ending = clientOver();
      const held = gate();
      f.on("GET", "/v1/stream", held.rule);
      const opening = refused(ending.open(stream(0), new AbortController().signal));
      await held.arrived;
      ending.end();
      held.release(came);
      expect(await opening, JSON.stringify(Object.keys(came))).toMatchObject({ kind: "notPaired" });
    }
    expect(script.cancelled).toBe(true);
    expect([f.requests.length, clock.pending]).toEqual([6, 0]);
  });

  it("refusalsShowHerasLineOrTheDevicesOwn", async () => {
    const refusal = async (endpoint: Endpoint<unknown>, status: number, text: string): Promise<GatewayError> => {
      f.on(endpoint.method, endpoint.path, { status, text });
      const error = await refused(client.call(endpoint));
      expect(error.kind).toBe("refused");
      return error;
    };
    const winner = '{"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null}, "winner": {"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}}';
    const won = await refusal(router, 409, winner);
    expect([won.status, won.refusal?.error.reason, won.refusal?.winner?.choice]).toEqual([409, "Already answered on Discord: 2.", "2"]);
    const wait = '{"error": {"code": "rate_limited", "reason": "Too many requests: wait 5 s.", "args": {"n": 5}, "retry_after_s": 5}}';
    const limited = await refusal(openItems(), 429, wait);
    expect([limited.status, limited.refusal?.error.code, limited.refusal?.error.retry_after_s]).toEqual([429, "rate_limited", 5]);
    const unreadable: [number, string][] = [
      [503, "<html>Service Unavailable</html>"], [500, ""], [401, '{"error": {"code": "signature_stale"}}'], [302, "{}"],
      [502, "<html><head><title>502 Bad Gateway</title></head></html>"],
    ];
    for (const [status, text] of unreadable) {
      const error = await refusal(router, status, text);
      expect(error.status, String(status)).toBe(status);
      expect(error.refusal, String(status)).toEqual({ error: { code: "", reason: "Not sent: hera refused (" + status + ")", args: null, retry_after_s: null },
        winner: null, receipt: null });
    }
    expect((await refusal(router, 502, "<html></html>")).refusal?.error.reason).toBe("Not sent: hera refused (502)");
    expect(notSentHeraRefused(503)).toBe("Not sent: hera refused (503)");
    // The error's own message names the kind and the status, and holds no line of hera's.
    expect([won.message, won.name]).toEqual(["refused (409)", "GatewayError"]);
  });

  it("answersAreReadAsTheirResponse", async () => {
    // What decode is given: null for an empty body, whatever the status within 2xx, and the document otherwise.
    const given: (JsonValue | null)[] = [];
    const presence: Endpoint<string> = { method: "POST", path: "/v1/presence", query: [], body: { foreground: false, touched_at: null },
      signWith: "sig", journal: null, decode: (body) => { given.push(body); return "read"; } };
    for (const came of [{ status: 204 }, { status: 200, text: "" }, { status: 200, text: "{}" }, { status: 299, text: "null" }, { status: 201, text: "[1]" }]) {
      f.on("POST", "/v1/presence", came);
      expect(await client.call(presence)).toBe("read");
    }
    expect(given).toEqual([null, null, {}, null, [1]]);
    // A 2xx that is not the response: the call, where and how it failed, never the value, which may be a Positron item's text.
    const decoding = async (text: string): Promise<string> => {
      f.on("GET", "/v1/sync", { status: 200, text });
      const error = await refused(client.call(firstSync));
      expect([error.kind, error.status, error.refusal]).toEqual(["decoding", null, null]);
      return error.message;
    };
    expect(await decoding(SYNC_PAGE.replace('"next": 1042', '"next": null'))).toBe("GET /v1/sync: valueNotFound at next");
    const positron = await decoding(SYNC_PAGE.replace("2026-11-07T22:20:05.311Z", "Retry gpu-7?"));
    expect(positron).toBe("GET /v1/sync: dataCorrupted at server_time");
    expect(positron).not.toContain("Retry gpu-7?");
    expect(await decoding("Retry gpu-7?")).toBe("GET /v1/sync: dataCorrupted");
    expect(await decoding("")).toBe("GET /v1/sync: valueNotFound");
    // A decoder that fails in any other way fails the call the same, and its own words are not carried.
    const faulty: Endpoint<null> = { ...router, decode: () => { throw new TypeError("Retry gpu-7?"); } };
    f.on("GET", "/v1/router", { status: 200, text: "{}" });
    const fault = await refused(client.call(faulty));
    expect([fault.kind, fault.message]).toEqual(["decoding", "GET /v1/router"]);
    // The name is the call's method and path, never its query, which may hold John's words.
    f.on("GET", "/v1/history", { status: 200, text: "<html>" });
    const history: Endpoint<null> = { method: "GET", path: "/v1/history", query: [["q", "retry gpu-7"]], body: null, signWith: "sig", journal: null,
      decode: () => null };
    expect((await refused(client.call(history))).message).toBe("GET /v1/history: dataCorrupted");
  });

  it("theStreamIsSignedAndItsBodyIsHandedOver", async () => {
    const script = new StreamScript();
    f.on("GET", "/v1/stream", { status: 200, stream: script });
    script.push("id: 1043\nevent: item\ndata: {}\n\n");
    const body = await client.open(stream(1042), new AbortController().signal);
    // The opening leaves no timer: a stream has no time limit of the client's.
    expect(clock.pending).toBe(0);
    script.push(": keepalive 2026-11-07T22:10:17.000Z\n\n");
    script.end();
    const reader = body.getReader();
    const chunks: string[] = [];
    for (let read = await reader.read(); !read.done; read = await reader.read()) chunks.push(new TextDecoder().decode(read.value));
    expect(chunks).toEqual(["id: 1043\nevent: item\ndata: {}\n\n", ": keepalive 2026-11-07T22:10:17.000Z\n\n"]);
    const sent = f.requests[0]!;
    expect([sent.method, sent.path, sent.query]).toEqual(["GET", "/v1/stream", "after=1042"]);
    expect(await verifies(sent)).toBe(true);
    expect([sent.init.cache, sent.init.credentials, sent.init.redirect, sent.init.referrerPolicy]).toEqual(["no-store", "omit", "error", "no-referrer"]);
    // Every opening is signed afresh.
    f.on("GET", "/v1/stream", { status: 200, stream: new StreamScript() });
    await client.open(stream(1042), new AbortController().signal);
    expect(f.requests[1]?.headers["signature-input"]).not.toBe(sent.headers["signature-input"]);
    // The caller's signal is the stream's: aborting it ends the body.
    const live = new StreamScript();
    const closing = new AbortController();
    f.on("GET", "/v1/stream", { status: 200, stream: live });
    const open = (await client.open(stream(1043), closing.signal)).getReader();
    closing.abort();
    await expect(open.read()).rejects.toMatchObject({ name: "AbortError" });
    expect(live.cancelled).toBe(true);
    // A refusal is read, with hera's line or the device's own.
    f.on("GET", "/v1/stream", { status: 410, text: RESYNC });
    const old = await refused(client.open(stream(1), new AbortController().signal));
    expect([old.kind, old.status, old.refusal?.error.code, old.refusal?.error.args]).toEqual(["refused", 410, "resync", { oldest: 900, head: 2000 }]);
    f.on("GET", "/v1/stream", { status: 403, text: REVOKED });
    const revoked = await refused(client.open(stream(1), new AbortController().signal));
    expect([revoked.kind, revoked.status, revoked.refusal?.error.code, revoked.refusal?.error.reason])
      .toEqual(["refused", 403, "device_revoked", "This device was revoked."]);
    f.on("GET", "/v1/stream", { status: 502, text: "<html>Bad Gateway</html>" });
    expect((await refused(client.open(stream(1), new AbortController().signal))).refusal?.error.reason).toBe("Not sent: hera refused (502)");
    expect(clock.pending).toBe(0);
  });

  // The closing wave's S6 (the whole-branch review, engine 7).
  it("theStreamOpensOnlyOnA200WhoseContentTypeIsTheEventStreams", async () => {
    const opening = (): Promise<ReadableStream<Uint8Array>> => client.open(stream(1042), new AbortController().signal);
    // The type is the media type, whatever its case and its parameters.
    for (const type of ["text/event-stream", "text/event-stream; charset=utf-8", "Text/Event-Stream", " text/event-stream ;x=1"]) {
      const script = new StreamScript();
      f.on("GET", "/v1/stream", { status: 200, stream: script, type });
      script.push(": hello\n\n");
      script.end();
      const first = await (await opening()).getReader().read();
      expect(new TextDecoder().decode(first.value), type).toBe(": hello\n\n");
    }
    // A 200 of any other type, or of none, is no stream: a proxy's own page, or a body it buffers as JSON.
    for (const type of ["text/html", "application/json", "text/event-streams", "text/plain; note=text/event-stream", "", null]) {
      const script = new StreamScript();
      f.on("GET", "/v1/stream", { status: 200, stream: script, type });
      const failed = await refused(opening());
      expect([failed.kind, failed.status, failed.refusal, failed.message], String(type)).toEqual(["decoding", null, null, "GET /v1/stream: not an event stream"]);
      // Its body is let go, read by no one.
      expect(script.cancelled, String(type)).toBe(true);
    }
    f.on("GET", "/v1/stream", { status: 200, text: "<html>It works</html>" });
    expect((await refused(opening())).kind).toBe("decoding");
    // Any other 2xx is no stream either, whatever its type says, and one with no body too.
    for (const status of [201, 202, 203, 206, 299]) {
      const script = new StreamScript();
      f.on("GET", "/v1/stream", { status, stream: script });
      expect((await refused(opening())).kind, String(status)).toBe("decoding");
      expect(script.cancelled, String(status)).toBe(true);
    }
    f.on("GET", "/v1/stream", { status: 204 });
    expect((await refused(opening())).kind).toBe("decoding");
    expect(clock.pending).toBe(0);
  });
});
