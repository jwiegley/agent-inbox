// The pairing link and the pairing flow (the design, 5.2 and 5.4; the plan's
// Review Focus 3): nothing is sent before the tap, the new key stays pending
// through every answer but hera's own proof that the device is active, a
// reload resumes the wait with the same code, and the key of a working pairing
// stays, with its stores, until its successor is taken.
//
// Each test has a flow over a real KeyStore on a database of its own, a real
// GatewayClient over the scripted fetch at the development gateway's loopback
// origin, the tests' clock, and the contracts' test key of scalar 1 as the key
// a pairing makes. One test, of the whole ten minutes, has a stand-in answer
// its 300 polls, and says so. No test reaches a network or waits for real
// time. The comparison codes were computed in Python (hashlib) from
// the design's formula, never by the code under test: 734394 for CODE and
// 435884 for OTHER, under that key and that origin.
//
// PairingFlowTests.swift, PairingFlowContractTests.swift and
// MacPairingTests.swift are the Swift files these tests translate from; the
// port ledger says which Swift test each web test holds. A test under a Swift
// test's name is that test on this flow.
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pairingInFront } from "../../../src/core/app/inboxApp";
import { codeFromFragment, codeFromLocation, codeFromPaste } from "../../../src/core/app/pairLink";
import { PENDING_MS, POLL_MS, PairingFlow } from "../../../src/core/app/pairingFlow";
import type { PairingDeps, PairingStep } from "../../../src/core/app/pairingFlow";
import { KeyStore, generateKey } from "../../../src/core/crypto/key";
import { contentDigest, signatureBase, verify } from "../../../src/core/crypto/sign";
import { CALL_TIMEOUT_MS, GatewayClient, GatewayError } from "../../../src/core/net/client";
import type { Identity } from "../../../src/core/net/client";
import type { LockPort } from "../../../src/core/ports";
import { SecurityState } from "../../../src/core/security/state";
import { STORES, commitPairing, committed, openDb, requested } from "../../../src/core/store/db";
import { fromBase64Url } from "../../../src/core/wire/hex";
import { unreadableRefusal } from "../../../src/core/wire/refusal";
import { makeApp, pairedAs, setUp as appBench } from "../../support/app";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { TestLocks, closableTab } from "../../support/locks";
import { refusal, syncPage } from "../../support/pages";
import { ScriptedFetch } from "../../support/scriptedFetch";
import type { Answer, SentRequest } from "../../support/scriptedFetch";
import { dev } from "../../support/security";

const ORIGIN = "http://127.0.0.1:7444";
const BUNDLE = "a".repeat(64);
// The one-time code of vector P1, and another, PairingFlowContractTests' second link's.
const CODE = "day6-mTEWr8OgGabwfPAjg";
const OTHER = "AAAAAAAAAAAAAAAAAAAAAA";
// The device id hera gives the pairing, and the one of a pairing made before it.
const DEVICE = "7c1e2b9a40d3";
const EARLIER = "aaaaaaaaaaaa";
const GENERATOR = fromBase64Url(GENERATOR_B64URL)!;
// The flow of a page that is gone, which a record planted here names as the one that made it.
const GONE = "a-page-that-is-gone";

const ACCEPTED = { device_id: "7c1e2b9a40d3", state: "pending", awaiting: ["terminal"], comparison_code: "734394", gateway: "hera", env: "dev" };
const PENDING: Answer = { status: 403, json: refusal("device_pending", "Confirm the code on hera.") };
const TAKEN: Answer = { status: 200, json: syncPage({ next: 0, head: 0 }) };

// The lines, as Appendix A of the foundation plan has them.
const WAITING = { name: "confirm", code: "734 394", line: "Confirm the code on hera." };
const LAPSED = { name: "failed", line: "Pairing lapsed: run agent-inbox pair again." };
const CODES_DIFFER = { name: "failed", line: "Pairing failed: codes differ" };
const NO_ANSWER = { name: "failed", line: "Pairing failed: hera did not answer" };
const KEYS_UNUSABLE = { name: "failed", line: "Pairing failed: this device's keys could not be used" };
const NOT_A_LINK = { name: "failed", line: "Not a pairing link." };
const ELSEWHERE = { name: "failed", line: "Pairing is under way in another window of this browser." };
// The lock `pairing` held by one flow, and by none.
const HELD = { exclusive: 1, shared: 0 };
const FREE = { exclusive: 0, shared: 0 };

// Task 14's canonical text of the pairing body for CODE, the test key, ORIGIN and BUNDLE (client.test.ts, everyCallOfC31).
const PAIR_BODY = '{"build":{"commit":"' + BUNDLE + '","profile_expires_at":null},"code":"day6-mTEWr8OgGabwfPAjg",'
  + '"key_storage":"webcrypto","model":null,"name":null,"origin":"http://127.0.0.1:7444","os":null,"platform":"web","rekey":null,'
  + '"roster_guard":"none","roster_key":null,"sig_key":"' + GENERATOR_B64URL + '"}';
// The poll's query: nothing of the log is asked for but the proof that hera answers the device.
const POLL_QUERY = "after=0&limit=1&audit_after=0&build=" + BUNDLE;

let f: ScriptedFetch;
let clock: TestClock;
let db: IDBDatabase;
let keys: KeyStore;
// The browser's Web Locks: every flow a test makes is a tab of it, with a port of its own.
let locks: TestLocks;
let flow: PairingFlow;
// How many times persist was called, and how many keys were made.
let persistCalls: number;
let made: number;
// The device ids onPaired was given, in order.
let paired: string[];
// What the page's hooks were asked, in order: "persist" and "beforeCommit", and what a test adds.
let log: string[];
// Every wait a flow asked the clock for, in milliseconds, in order.
let sleeps: number[];
// How long the page was suspended, in milliseconds: its clock went on, and its timers did not.
let slept: number;
// Whether the page is shown, as the app tells a flow that asks.
let shown: boolean;

// A bench of its own for a test, or for a second part of one: nothing of the last is kept.
async function setUp(): Promise<void> {
  f = new ScriptedFetch();
  clock = new TestClock();
  db = await openDb(new IDBFactory());
  keys = new KeyStore(db);
  locks = new TestLocks();
  persistCalls = 0;
  made = 0;
  paired = [];
  log = [];
  sleeps = [];
  slept = 0;
  shown = true;
  flow = makeFlow();
}

// The real client, signing as `identity`, over the scripted fetch.
function clientFor(identity: Identity): GatewayClient {
  return new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => identity, now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
}

// A flow over the bench, with `over` in place of its parts: a second one is a second opening of the page.
function makeFlow(over: Partial<PairingDeps> = {}): PairingFlow {
  return new PairingFlow({
    db, keys, origin: ORIGIN, bundle: BUNDLE,
    locks: locks.port(),
    clientFor,
    now: () => clock.now() + slept,
    shown: () => shown,
    sleep: (ms, signal) => {
      sleeps.push(ms);
      return clock.sleep(ms, signal);
    },
    persist: async () => {
      persistCalls += 1;
      log.push("persist");
      return true;
    },
    beforeCommit: async () => { log.push("beforeCommit"); },
    onPaired: async (deviceId) => { paired.push(deviceId); },
    onUncommitted: async () => { log.push("uncommitted"); },
    generateKey: async () => {
      made += 1;
      return { privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
    },
    ...over,
  });
}

beforeEach(setUp);

// A page that will be let go without cancel, as a tab that is reloaded or
// discarded: its flow waits on a clock that never moves, and `gone` takes its
// locks, as a browser does when the page goes.
function leavingPage(over: Partial<PairingDeps> = {}): { flow: PairingFlow; gone: () => void } {
  const tab = closableTab(locks);
  return { flow: makeFlow({ sleep: new TestClock().sleep, locks: tab.port, ...over }), gone: tab.close };
}

// Brings `of` to the wait: hera takes the POST and answers every poll device_pending.
async function toConfirm(of: PairingFlow = flow): Promise<void> {
  f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
  f.on("GET", "/v1/sync", PENDING);
  await of.offer(CODE);
  void of.pair();
  await settle();
  expect(of.step.get()).toEqual(WAITING);
}

function posts(): SentRequest[] {
  return f.requests.filter((sent) => sent.method === "POST" && sent.path === "/v1/pair");
}

function polls(): SentRequest[] {
  return f.requests.filter((sent) => sent.method === "GET" && sent.path === "/v1/sync");
}

function keyId(sent: SentRequest): string | null {
  return /keyid="([^"]+)"/.exec(sent.headers["signature-input"] ?? "")?.[1] ?? null;
}

// Whether what was sent verifies under the generator over C4.2's base, rebuilt from the request as it went.
async function verifies(sent: SentRequest): Promise<boolean> {
  const digest = sent.headers["content-digest"], input = sent.headers["signature-input"], signature = sent.headers["signature"];
  if (digest === undefined || input === undefined || signature === undefined || !input.startsWith("inbox=")) return false;
  if (digest !== await contentDigest(new Uint8Array(sent.body))) return false;
  return verify(signatureBase(sent.method, sent.path, sent.query, digest, input.slice("inbox=".length)), signature, GENERATOR);
}

function text(body: Uint8Array): string {
  return new TextDecoder().decode(body);
}

// The code a pairing body carries.
function codeOf(sent: SentRequest): unknown {
  const body: unknown = JSON.parse(text(sent.body));
  return typeof body === "object" && body !== null && "code" in body ? body.code : null;
}

async function plant(store: string, key: string, value: unknown): Promise<void> {
  const tx = db.transaction(store, "readwrite");
  tx.objectStore(store).put(value, key);
  await committed(tx);
}

function count(store: string): Promise<number> {
  return requested(db.transaction(store).objectStore(store).count());
}

// A promise a test settles when it chooses.
function gate<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => { open = resolve; });
  return { promise, open };
}

// The database, but that the first `times` transactions over all nine stores,
// which commitPairing alone opens, are refused.
function refusingCommits(real: IDBDatabase, times: number): IDBDatabase {
  let left = times;
  return new Proxy(real, {
    get(target, name) {
      if (name === "transaction") {
        return (stores: string | string[], mode?: IDBTransactionMode): IDBTransaction => {
          if (Array.isArray(stores) && stores.length === STORES.length && left > 0) {
            left -= 1;
            throw new DOMException("The database refused the transaction.", "UnknownError");
          }
          return target.transaction(stores, mode);
        };
      }
      const value: unknown = Reflect.get(target, name, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

// pastTheLapseOnlyAnAnswerOfHerasDropsTheKey pairs four times and signs past each lapse: it takes
// about 17 s by itself at background priority, so the default 20 s is no room for it. Its own
// limit, as heraAsFixed.test.ts gives its tests of several worlds.
const FOUR_PAIRINGS_MS = 60_000;

describe("the pairing link (5.2)", () => {
  it("aFragmentIsACodeOrNothing", () => {
    expect(codeFromFragment("#day6-mTEWr8OgGabwfPAjg")).toBe("day6-mTEWr8OgGabwfPAjg");
    for (const none of ["", "#", "#day6", "#day6-mTEWr8OgGabwfPAjg&x=1", "day6-mTEWr8OgGabwfPAjg", "##day6-mTEWr8OgGabwfPAjg", "#day6-mTEWr8OgGabwfPAjg\n"])
      expect(codeFromFragment(none), JSON.stringify(none)).toBeNull();
  });

  // hera's link is <origin>/pair#<code> and no other (5.2). A fragment of a
  // code's form on any other route would bring the pairing question, over a
  // paired page too, from a link that hera did not print.
  it("aFragmentsCodeIsOfferedOnTheRoutePairAlone", () => {
    expect(codeFromLocation("/pair", "#" + CODE)).toBe(CODE);
    for (const path of ["/", "/stream", "/item/4eb450bb3e22b520", "/history", "/fleet", "/health", "/settings", "/pair/", "/Pair", "/pairing",
      "/x/pair", "/v1/pair", "pair", ""])
      expect(codeFromLocation(path, "#" + CODE), JSON.stringify(path)).toBeNull();
    for (const none of ["", "#", CODE, "#" + CODE + "x", "##" + CODE]) expect(codeFromLocation("/pair", none), JSON.stringify(none)).toBeNull();
  });

  // MacPairingTests.aPastedLinkIsTrimmedAndOtherTextIsNoPairingLink, its two lines that give a link.
  it("aPastedLinkOrBareCodeGivesItsCode", () => {
    const link = "http://127.0.0.1:7444/pair#" + CODE;
    for (const pasted of [CODE, "  " + CODE + " \n", link, "  " + link + "\n", "\t" + link + "\r\n"])
      expect(codeFromPaste(pasted, ORIGIN), JSON.stringify(pasted)).toBe(CODE);
    // The page's own origin is whatever serves it: the design's name as well.
    expect(codeFromPaste("https://inbox.hera.lan/pair#" + CODE, "https://inbox.hera.lan")).toBe(CODE);
  });

  // MacPairingTests.aPastedLinkIsTrimmedAndOtherTextIsNoPairingLink, its four lines that give none.
  it("anotherOriginsLinkIsNoPairingLink", () => {
    const link = "http://127.0.0.1:7444/pair#" + CODE;
    const none = [
      "https://inbox.hera.lan/pair#" + CODE,                          // another origin's link
      "agentinbox://pair?code=" + CODE,                                 // the native app's
      "http://127.0.0.1:7444/pair",
      "http://127.0.0.1:7444/stream#" + CODE,
      "Paste the pairing link from agent-inbox pair on hera.",          // prose
      "",
      "agentinbox://stream",
      "hera% agent-inbox --env dev pair --name Mac\n" + link,           // a prompt line before it
      link.slice(0, 30) + "\n" + link.slice(30),                        // broken by a line end inside it
      "http://127.0.0.1:7444/pair#" + CODE + "&x=1",
      "http://127.0.0.1:7444/pair?x=1#" + CODE,
      "http://127.0.0.1:7444/pair/#" + CODE,
      "http://127.0.0.1:7445/pair#" + CODE,                             // another port is another origin
      "HTTP://127.0.0.1:7444/pair#" + CODE,
      "#" + CODE,
      CODE + " " + CODE,
      CODE.slice(0, 21),
    ];
    for (const pasted of none) expect(codeFromPaste(pasted, ORIGIN), JSON.stringify(pasted)).toBeNull();
  });
});

describe("the pairing flow (5.2, 5.4)", () => {
  it("nothingIsSentBeforeTheTap", async () => {
    expect(flow.step.get()).toEqual({ name: "idle" });
    await flow.offer(CODE);
    expect(flow.step.get()).toEqual({ name: "ready", replacing: false });
    expect([f.requests.length, persistCalls, await keys.pending()]).toEqual([0, 0, null]);
    // Nor is a key made, nor anything asked of the clock.
    expect([made, sleeps, clock.pending]).toEqual([0, [], 0]);
  });

  it("theTapPairsWithTheCodeOfferedLast", async () => {
    f.on("POST", "/v1/pair", { status: 202, json: { ...ACCEPTED, comparison_code: "435884" } });
    f.on("GET", "/v1/sync", PENDING);
    // The flow keeps one code until the tap: a second offer takes the first one's place, and still nothing is sent.
    await flow.offer(CODE);
    await flow.offer(OTHER);
    expect([flow.step.get(), f.requests.length, persistCalls]).toEqual([{ name: "ready", replacing: false }, 0, 0]);
    void flow.pair(); await settle();
    expect([flow.step.get(), posts().length, codeOf(posts()[0]!)]).toEqual([{ name: "confirm", code: "435 884", line: "Confirm the code on hera." }, 1, OTHER]);
  });

  it("theTapAsksForPersistenceMakesAPendingKeyAndPosts", async () => {
    let stagedAtThePost: unknown = "not read";
    f.on("POST", "/v1/pair", async () => {
      log.push("post");
      stagedAtThePost = await keys.pending();
      return { status: 202, json: ACCEPTED };
    });
    f.on("GET", "/v1/sync", PENDING);
    // A tap with nothing offered does nothing.
    await flow.pair();
    expect([flow.step.get(), persistCalls]).toEqual([{ name: "idle" }, 0]);
    await flow.offer(CODE);
    void flow.pair();
    // Persistence is asked within the tap itself, a user gesture (5.4), before anything else.
    expect([persistCalls, made, flow.step.get()]).toEqual([1, 0, { name: "posting" }]);
    await settle();
    expect(log).toEqual(["persist", "post"]);
    expect([persistCalls, made, posts().length]).toEqual([1, 1, 1]);
    // The key was the pending one, unnamed, before the request left.
    expect(stagedAtThePost).toMatchObject({ point: GENERATOR_B64URL, deviceId: null, postedAt: null, code: null });
    const post = posts()[0]!;
    expect(f.requests[0]).toBe(post);
    expect([post.url, post.query, text(post.body)]).toEqual([ORIGIN + "/v1/pair", "", PAIR_BODY]);
    expect([keyId(post), await verifies(post)]).toEqual(["pair:" + GENERATOR_B64URL, true]);
    // The 202 that matches names the pending key: the device, the time of the POST and the six digits.
    expect(flow.step.get()).toEqual(WAITING);
    expect(await keys.pending()).toMatchObject({ point: GENERATOR_B64URL, deviceId: DEVICE, postedAt: T0, code: "734394" });
    // A second tap while it waits does nothing.
    await flow.pair();
    expect([persistCalls, posts().length]).toEqual([1, 1]);

    // What persist answers changes nothing here, nor does a browser that cannot be asked, whether its asking rejects or throws.
    const answers: (() => Promise<boolean>)[] = [async () => false, async () => { throw new TypeError("no storage manager"); }, () => { throw new TypeError("no storage manager"); }];
    for (const persist of answers) {
      await setUp();
      await toConfirm(makeFlow({ persist }));
      expect(posts().length).toBe(1);
    }
  });

  // John's Firefox asks him whether the site may keep its storage, and answers the page when he does (2026-12-02).
  it("thePairingIsSentWhileTheBrowserHasNotAnsweredForPersistence", async () => {
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    f.on("GET", "/v1/sync", PENDING);
    let asked = 0;
    let answer: (granted: boolean) => void = () => undefined;
    const unanswered = makeFlow({
      persist: () => {
        asked += 1;
        return new Promise<boolean>((resolve) => { answer = resolve; });
      },
    });
    await unanswered.offer(CODE);
    // The tap comes to its wait with the question still open: the key is made, and the pairing is at hera.
    void unanswered.pair();
    await settle();
    expect([asked, made, posts().length, unanswered.step.get()]).toEqual([1, 1, 1, WAITING]);
    // His answer, when it comes, changes nothing of the pairing.
    answer(false);
    await settle();
    expect([asked, made, posts().length, unanswered.step.get()]).toEqual([1, 1, 1, WAITING]);
  });

  // PairingFlowTests.pairsThenWaitsForHera and PairingFlowContractTests.theWaitShowsHerasLineBesideTheCode.
  it("theKeyStaysPendingUntilHeraTakesTheDevice", async () => {
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    f.on("GET", "/v1/sync", PENDING);
    await flow.offer(CODE); void flow.pair(); await settle();
    expect(flow.step.get()).toEqual({ name: "confirm", code: "734 394", line: "Confirm the code on hera." });
    expect(await keys.active()).toBeNull();
    expect((await keys.pending())!.deviceId).toBe("7c1e2b9a40d3");
    f.on("GET", "/v1/sync", { fail: true });                         // a blip: still pending, still asking
    for (let i = 0; i < 5; i++) await clock.advance(POLL_MS);
    expect([await keys.active(), flow.step.get().name]).toEqual([null, "confirm"]);
    // hera's line is shown as it stands, whichever it sends (the Swift test's own).
    f.on("GET", "/v1/sync", { status: 403, json: refusal("device_pending", "Approve this device from an enrolled one.") });
    await clock.advance(POLL_MS);
    expect(flow.step.get()).toEqual({ name: "confirm", code: "734 394", line: "Approve this device from an enrolled one." });
    expect([await keys.active(), paired]).toEqual([null, []]);
    f.on("GET", "/v1/sync", { status: 200, json: syncPage({ next: 0, head: 0 }) });
    await clock.advance(POLL_MS);
    expect((await keys.active())!.deviceId).toBe("7c1e2b9a40d3");    // only hera's own answer to the device makes it active
    expect([await keys.pending(), flow.step.get().name, paired]).toEqual([null, "paired", ["7c1e2b9a40d3"]]);
    expect(flow.step.get()).toEqual({ name: "paired" });
    // Every poll asked for the same page, under the device's id, signed by the key that was pending.
    expect(polls().length).toBe(8);
    for (const poll of polls()) expect([poll.query, keyId(poll), await verifies(poll)]).toEqual([POLL_QUERY, "7c1e2b9a40d3.sig", true]);
    // And the wait is over: nothing more is asked.
    await clock.advance(10 * POLL_MS);
    expect([polls().length, clock.pending]).toEqual([8, 0]);
  });

  // PairingFlowTests.codesThatDifferStop, whose 000000 is the second code here.
  it("theCodeIsComputedHereAndCheckedAgainstHeras", async () => {
    for (const heras of ["734395", "000000"]) {
      await setUp();
      f.on("POST", "/v1/pair", { status: 202, json: { ...ACCEPTED, comparison_code: heras } });
      f.on("GET", "/v1/sync", TAKEN);
      await flow.offer(CODE); void flow.pair(); await settle();
      expect(flow.step.get(), heras).toEqual({ name: "failed", line: "Pairing failed: codes differ" });
      await clock.advance(10 * POLL_MS);
      expect([await keys.pending(), await keys.active(), polls().length, paired], heras).toEqual([null, null, 0, []]);
    }
  });

  it("anyOtherRefusalEndsTheWaitWithHerasLineAndNoKey", async () => {
    await toConfirm();
    f.on("GET", "/v1/sync", { status: 500, json: refusal("internal", "Gateway error: nothing sent.") });
    await clock.advance(POLL_MS);
    expect(flow.step.get()).toEqual({ name: "failed", line: "Gateway error: nothing sent." });
    // hera's fault is not hera's word that the device is active.
    expect([await keys.pending(), await keys.active(), paired, log]).toEqual([null, null, [], ["persist"]]);
    const asked = f.requests.length;
    await clock.advance(10 * POLL_MS);
    expect([f.requests.length, asked, clock.pending]).toEqual([3, 3, 0]);
  });

  // PairingFlowContractTests.aPollNoListenerAnswersIsAskedAgainUntilTenMinutesAfterThePost, its first half.
  it("aPollNoOneAnswersIsAskedAgain", async () => {
    await toConfirm();
    expect(polls().length).toBe(1);
    // No answer at all; an answer of something between the page and hera, which is no refusal of hera's; a 200 that is no page.
    const silences: Answer[] = [{ fail: true }, { status: 502, text: "<html>502 Bad Gateway</html>" }, { status: 200, text: "<html>" }, { status: 200 }];
    let asked = 1;
    for (const silence of silences) {
      f.on("GET", "/v1/sync", silence);
      for (let i = 0; i < 2; i++) {
        await clock.advance(POLL_MS - 1);
        expect(polls().length, JSON.stringify(silence)).toBe(asked);
        await clock.advance(1);
        asked += 1;
        expect(polls().length, JSON.stringify(silence)).toBe(asked);
      }
      // Nothing changed: the code and hera's last line are shown, and the key is still the pending one.
      expect([flow.step.get(), (await keys.pending())?.deviceId, await keys.active()], JSON.stringify(silence)).toEqual([WAITING, DEVICE, null]);
    }
    // A poll that hangs is given up after the call's own time, and the next is asked 2 s after that.
    f.on("GET", "/v1/sync", { hang: true });
    await clock.advance(POLL_MS);
    asked += 1;
    await clock.advance(CALL_TIMEOUT_MS + POLL_MS - 1);
    expect(polls().length).toBe(asked);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(1);
    expect([polls().length, flow.step.get(), (await keys.active())?.point, paired]).toEqual([asked + 1, { name: "paired" }, GENERATOR_B64URL, [DEVICE]]);
  });

  // K5 of the closing wave: hera drops only a device that is still pending, so the lapse asks it once.
  it("theLapseAsksHeraOnceBeforeItDropsTheKey", async () => {
    // John taps Pair, the phone locks, and he confirms at hera a minute later. He looks at the phone eleven
    // minutes after the tap: the page's timers stood still while its clock went on, and hera has the device.
    await toConfirm();
    slept = 660_000;
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.deviceId, await keys.pending(), paired, polls().length]).toEqual([{ name: "paired" }, DEVICE, null, [DEVICE], 2]);
    expect([keyId(polls()[1]!), await verifies(polls()[1]!), locks.held("pairing")]).toEqual([DEVICE + ".sig", true, FREE]);

    // The same when the tab was discarded meanwhile and is opened again: the page was never shown the code
    // again, asked once, and is paired.
    await setUp();
    const first = leavingPage();
    await toConfirm(first.flow);
    await clock.advance(PENDING_MS + 60_000);
    first.gone();
    f.on("GET", "/v1/sync", TAKEN);
    const reopened = makeFlow();
    const steps: string[] = [];
    reopened.step.subscribe((step) => { steps.push(step.name); });
    await reopened.resume();
    await settle();
    expect([steps, (await keys.active())?.deviceId, await keys.pending(), paired, polls().length]).toEqual([["paired"], DEVICE, null, [DEVICE], 2]);

    // A 410 `resync` at the last look is hera's proof as at any other.
    await setUp();
    await toConfirm();
    slept = PENDING_MS;
    f.on("GET", "/v1/sync", { status: 410, json: { error: { code: "resync", reason: "Too far behind: reloading.", args: { oldest: 900, head: 3000 }, retry_after_s: null } } });
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.deviceId, paired]).toEqual([{ name: "paired" }, DEVICE, [DEVICE]]);

    // Any other answer of hera's at the last look drops the key with the lapse's line, and hera is asked
    // that once: a device still pending, a device hera no longer knows, and another refusal. No answer is
    // none of these (pastTheLapseOnlyAnAnswerOfHerasDropsTheKey).
    const others: Answer[] = [
      PENDING,
      { status: 401, json: refusal("unknown_key", "Request refused: unknown key.") },
      { status: 403, json: refusal("device_revoked", "This device was revoked.") },
      { status: 500, json: refusal("internal", "Gateway error: nothing sent.") },
    ];
    for (const answer of others) {
      await setUp();
      await toConfirm();
      slept = PENDING_MS;
      f.on("GET", "/v1/sync", answer);
      await clock.advance(POLL_MS);
      expect([flow.step.get(), await keys.pending(), await keys.active(), polls().length, paired], JSON.stringify(answer)).toEqual([LAPSED, null, null, 2, []]);
      f.on("GET", "/v1/sync", TAKEN);
      await clock.advance(10 * POLL_MS);
      expect([polls().length, clock.pending, flow.step.get(), locks.held("pairing")], JSON.stringify(answer)).toEqual([2, 0, LAPSED, FREE]);
    }
  });

  // KR4 of the residual round (K5 refined): a phone that wakes eleven minutes after the tap often has no
  // network for its first request, and hera may have taken the device. Silence drops no key.
  it("pastTheLapseOnlyAnAnswerOfHerasDropsTheKey", async () => {
    // No answer at all; an answer of something between the page and hera; a 200 that is no page of hera's.
    const silences: Answer[] = [{ fail: true }, { status: 502, text: "<html>502 Bad Gateway</html>" }, { status: 200, text: "<html>Sign in to this network</html>" }, { status: 200 }];
    // What hera may answer first after them, and what it then comes to: its proof commits, anything else lapses.
    const PAIRED = [{ name: "paired" }, null, DEVICE, [DEVICE]];
    const DROPPED = [LAPSED, null, null, []];
    const decisive: [Answer, unknown[]][] = [
      [TAKEN, PAIRED],
      [{ status: 410, json: { error: { code: "resync", reason: "Too far behind: reloading.", args: { oldest: 900, head: 3000 }, retry_after_s: null } } }, PAIRED],
      [PENDING, DROPPED],
      [{ status: 401, json: refusal("unknown_key", "Request refused: unknown key.") }, DROPPED],
      [{ status: 403, json: refusal("device_revoked", "This device was revoked.") }, DROPPED],
      [{ status: 500, json: refusal("internal", "Gateway error: nothing sent.") }, DROPPED],
    ];
    for (const [answer, end] of decisive) {
      await setUp();
      await toConfirm();
      slept = PENDING_MS;
      let asked = 1;
      for (const silence of silences) {
        f.on("GET", "/v1/sync", silence);
        // Asked again at the poll's interval, and not before.
        await clock.advance(POLL_MS - 1);
        expect(polls().length, JSON.stringify(silence)).toBe(asked);
        await clock.advance(1);
        asked += 1;
        // Nothing is known, so nothing changed: the key is the pending one still, and the lock this flow's.
        expect([polls().length, flow.step.get(), (await keys.pending())?.deviceId, await keys.active(), locks.held("pairing")], JSON.stringify(silence)).toEqual([asked, WAITING, DEVICE, null, HELD]);
      }
      // A poll that hangs is given up after the call's own time, and is no answer either.
      f.on("GET", "/v1/sync", { hang: true });
      await clock.advance(POLL_MS);
      asked += 1;
      await clock.advance(CALL_TIMEOUT_MS + POLL_MS - 1);
      expect([polls().length, (await keys.pending())?.deviceId], JSON.stringify(answer)).toEqual([asked, DEVICE]);
      // The first answer of hera's is decisive, and nothing is asked after it.
      f.on("GET", "/v1/sync", answer);
      await clock.advance(1);
      asked += 1;
      expect([flow.step.get(), await keys.pending(), (await keys.active())?.deviceId ?? null, paired], JSON.stringify(answer)).toEqual(end);
      f.on("GET", "/v1/sync", TAKEN);
      await clock.advance(10 * POLL_MS);
      expect([polls().length, clock.pending, locks.held("pairing")], JSON.stringify(answer)).toEqual([asked, 0, FREE]);
    }

    // Only for as long as the page is shown: hidden, it asks no more, sets no timer and holds no lock, and
    // the next show takes the wait up again (aWaitPastTheLapseHoldsNoLockWhileItsPageIsHidden).
    // Cancel ends such a wait as any other.
    await setUp();
    await toConfirm();
    slept = PENDING_MS;
    f.on("GET", "/v1/sync", { fail: true });
    await clock.advance(POLL_MS);
    expect([polls().length, (await keys.pending())?.deviceId, locks.held("pairing")]).toEqual([2, DEVICE, HELD]);
    await flow.cancel();
    f.on("GET", "/v1/sync", TAKEN);
    flow.wake();
    await clock.advance(10 * POLL_MS);
    expect([flow.step.get(), await keys.pending(), await keys.active(), polls().length, clock.pending, locks.held("pairing")]).toEqual([{ name: "idle" }, null, null, 2, 0, FREE]);

    // The re-reviewer's probe: a tab opened again 660 s after the POST, whose first request finds no network.
    // The code is not shown again, the key is kept, and the first answer decides.
    await setUp();
    const first = leavingPage();
    await toConfirm(first.flow);
    await clock.advance(PENDING_MS + 60_000);
    first.gone();
    f.on("GET", "/v1/sync", { fail: true });
    const reopened = makeFlow();
    const steps: string[] = [];
    reopened.step.subscribe((step) => { steps.push(step.name); });
    await reopened.resume();
    await clock.advance(POLL_MS);
    expect([steps, (await keys.pending())?.deviceId, polls().length, locks.held("pairing")]).toEqual([[], DEVICE, 3, HELD]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([steps, (await keys.active())?.deviceId, await keys.pending(), paired, polls().length, locks.held("pairing")]).toEqual([["paired"], DEVICE, null, [DEVICE], 4, FREE]);
  }, FOUR_PAIRINGS_MS);

  // L2 of the lapse's minors: past the lapse, silence is a request that hera did not answer. A poll that was
  // never sent is none: hera can answer nothing, and the attempt ends as a POST does that the key could not sign.
  it("pastTheLapseAPollThatWasNeverSentEndsWithTheKeysLine", async () => {
    // The re-reviewer's probe: the pending record of a page that is gone, 660 s old, whose key cannot sign
    // (the public half of a pair), which the client throws as it stands. hera would answer, were it asked.
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    await keys.stage({ privateKey: pair.publicKey, point: GENERATOR_B64URL }, GONE);
    await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0 - 660_000, "734394");
    f.on("GET", "/v1/sync", TAKEN);
    let tries = 0;
    const reopened = makeFlow({
      clientFor: (identity) => {
        tries += 1;
        return clientFor(identity);
      },
    });
    await reopened.resume();
    await settle();
    // One try: the keys' line, no key, and the lock free.
    expect([reopened.step.get(), await keys.pending(), await keys.active(), tries, f.requests.length, locks.held("pairing"), paired]).toEqual([KEYS_UNUSABLE, null, null, 1, 0, FREE, []]);
    await clock.advance(60 * POLL_MS);
    expect([tries, sleeps, clock.pending]).toEqual([1, [], 0]);
    // And the browser's next pairing is not held back.
    const next = makeFlow();
    await next.offer(OTHER);
    expect(next.step.get()).toEqual({ name: "ready", replacing: false });

    // The client's other errors that mean nothing was sent, in a wait that runs through the lapse: the target
    // that would not go as signed, a device with no id to sign under, and anything that is no GatewayError.
    const unasked: [string, unknown][] = [["target", new GatewayError("target")], ["notPaired", new GatewayError("notPaired")], ["no GatewayError", new TypeError("the key is no key")]];
    for (const [name, error] of unasked) {
      await setUp();
      let calls = 0;
      await keys.stage({ privateKey: await scalarOneKey(), point: GENERATOR_B64URL }, GONE);
      await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0 - 1_000, "734394");
      const waiting = makeFlow({
        clientFor: () => ({
          call: async () => {
            calls += 1;
            throw error;
          },
        }),
      });
      await waiting.resume();
      await settle();
      // Before the lapse the wait is as it was: the code is shown, and the poll is made again.
      expect([waiting.step.get(), calls, (await keys.pending())?.deviceId, locks.held("pairing")], name).toEqual([{ name: "confirm", code: "734 394", line: null }, 1, DEVICE, HELD]);
      slept = PENDING_MS;
      await clock.advance(POLL_MS);
      expect([waiting.step.get(), calls, await keys.pending(), await keys.active(), locks.held("pairing")], name).toEqual([KEYS_UNUSABLE, 2, null, null, FREE]);
      await clock.advance(60 * POLL_MS);
      expect([calls, clock.pending], name).toEqual([2, 0]);
    }

    // A request that was made and brought no answer of hera's keeps the key, whatever the kind: no answer
    // at all, an answer that cannot be read, and a refusal with no body of hera's. So does a call given up,
    // which may have gone.
    const silent: [string, unknown][] = [
      ["transport", new GatewayError("transport")],
      ["decoding", new GatewayError("decoding")],
      ["refused, no body", new GatewayError("refused", 502, unreadableRefusal(502))],
      ["aborted", new GatewayError("aborted")],
    ];
    for (const [name, error] of silent) {
      await setUp();
      let calls = 0;
      await keys.stage({ privateKey: await scalarOneKey(), point: GENERATOR_B64URL }, GONE);
      await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0 - 660_000, "734394");
      const asking = makeFlow({
        clientFor: () => ({
          call: async () => {
            calls += 1;
            throw error;
          },
        }),
      });
      await asking.resume();
      await clock.advance(2 * POLL_MS);
      expect([asking.step.get(), calls, (await keys.pending())?.deviceId, locks.held("pairing")], name).toEqual([{ name: "idle" }, 3, DEVICE, HELD]);
      await asking.cancel();
    }
  });

  // L1 of the rulings on the lapse: a wait past the lapse that hera has not answered holds nothing while its
  // page is hidden. The turn ends without dropping the key: the lock is let go and the pending record stays,
  // so that another tab may pair meanwhile, and the next show's look takes the wait up again (KR3) and asks.
  it("aWaitPastTheLapseHoldsNoLockWhileItsPageIsHidden", async () => {
    // Tab A waits past the lapse with no network, and is then hidden; the app wakes the flow at either change.
    const hiddenPastTheLapse = async (): Promise<PairingStep[]> => {
      await setUp();
      await toConfirm();
      slept = PENDING_MS;
      f.on("GET", "/v1/sync", { fail: true });
      await clock.advance(POLL_MS);
      expect([polls().length, flow.step.get(), locks.held("pairing")]).toEqual([2, WAITING, HELD]);
      const steps: PairingStep[] = [];
      flow.step.subscribe((step) => { steps.push(step); });
      shown = false;
      flow.wake();
      await settle();
      // The turn ended and dropped nothing: the code is shown no more, the record stays, and the lock is free.
      expect([steps, (await keys.pending())?.deviceId, polls().length, clock.pending, locks.held("pairing")]).toEqual([[{ name: "idle" }], DEVICE, 2, 0, FREE]);
      return steps;
    };
    // The page is shown, and looks as the app has it look (inboxApp.ts, setVisible).
    const show = async (of: PairingFlow): Promise<void> => {
      shown = true;
      const looking = of.resume();
      of.wake();
      await looking;
      await settle();
    };

    // What hera answers once tab A is shown again, and what that comes to.
    const answers: [Answer, unknown[]][] = [
      [TAKEN, [{ name: "paired" }, null, DEVICE, [DEVICE]]],
      [{ status: 401, json: refusal("unknown_key", "Request refused: unknown key.") }, [LAPSED, null, null, []]],
    ];
    for (const [answer, end] of answers) {
      await hiddenPastTheLapse();
      // Hidden, it asks nothing and sets no timer, whatever wakes it: the network is back, and an hour passes.
      f.on("GET", "/v1/sync", answer);
      flow.wake();
      await clock.advance(3_600_000);
      expect([polls().length, clock.pending], JSON.stringify(answer)).toEqual([2, 0]);
      // Tab B is offered another code meanwhile, and is not told of another window; A's record is not touched.
      const other = makeFlow({ shown: () => true });
      await other.offer(OTHER);
      expect([other.step.get(), (await keys.pending())?.deviceId, locks.held("pairing")], JSON.stringify(answer)).toEqual([{ name: "ready", replacing: false }, DEVICE, FREE]);
      // A is shown again: it takes its wait up, asks, and hera's answer decides.
      await show(flow);
      expect([flow.step.get(), await keys.pending(), (await keys.active())?.deviceId ?? null, paired], JSON.stringify(answer)).toEqual(end);
      expect([polls().length, clock.pending, locks.held("pairing")], JSON.stringify(answer)).toEqual([3, 0, FREE]);
    }

    // Shown again with hera still out of reach, the wait is A's own again: the code is not shown, the lock
    // is held, and hera is asked at the poll's interval. Hidden once more, it lets go once more.
    let steps = await hiddenPastTheLapse();
    await show(flow);
    expect([steps, (await keys.pending())?.deviceId, polls().length, locks.held("pairing")]).toEqual([[{ name: "idle" }], DEVICE, 3, HELD]);
    await clock.advance(POLL_MS);
    expect([polls().length, locks.held("pairing")]).toEqual([4, HELD]);
    shown = false;
    flow.wake();
    await settle();
    await clock.advance(60 * POLL_MS);
    expect([steps, (await keys.pending())?.deviceId, polls().length, clock.pending, locks.held("pairing")]).toEqual([[{ name: "idle" }], DEVICE, 4, 0, FREE]);
    // The next show takes the wait up as before.
    f.on("GET", "/v1/sync", TAKEN);
    await show(flow);
    expect([flow.step.get(), (await keys.active())?.deviceId, paired, polls().length, locks.held("pairing")]).toEqual([{ name: "paired" }, DEVICE, [DEVICE], 5, FREE]);

    // A wait whose page is hidden at the moment of the lapse has its one last look, and then holds nothing.
    await setUp();
    await toConfirm();
    shown = false;
    f.on("GET", "/v1/sync", { fail: true });
    slept = PENDING_MS - POLL_MS;
    await clock.advance(10 * POLL_MS);
    expect([flow.step.get(), (await keys.pending())?.deviceId, polls().length, clock.pending, locks.held("pairing")]).toEqual([{ name: "idle" }, DEVICE, 2, 0, FREE]);

    // A tab opened again past the lapse, hidden, with no network: one look, the step as it was, and nothing held.
    await setUp();
    const first = leavingPage();
    await toConfirm(first.flow);
    await clock.advance(PENDING_MS + 60_000);
    first.gone();
    f.on("GET", "/v1/sync", { fail: true });
    shown = false;
    const reopened = makeFlow();
    const told: string[] = [];
    reopened.step.subscribe((step) => { told.push(step.name); });
    await reopened.resume();
    await clock.advance(60 * POLL_MS);
    expect([told, (await keys.pending())?.deviceId, polls().length, clock.pending, locks.held("pairing")]).toEqual([[], DEVICE, 2, 0, FREE]);
    f.on("GET", "/v1/sync", TAKEN);
    await show(reopened);
    expect([told, (await keys.active())?.deviceId, await keys.pending(), paired, polls().length, locks.held("pairing")]).toEqual([["paired"], DEVICE, null, [DEVICE], 3, FREE]);

    // A browser that is slow to let the lock go: the page is shown again while its own wait is still on its
    // way out. The lock it finds held is its own, and the look waits for it instead of leaving the wait alone.
    await setUp();
    const slow = gate<void>();
    const inner = locks.port();
    const port: LockPort = {
      request: <T>(name: string, options: { mode: "exclusive" | "shared"; ifAvailable?: boolean }, held: (granted: boolean) => Promise<T>): Promise<T> =>
        inner.request(name, options, async (granted) => {
          const result = await held(granted);
          if (granted && options.mode === "exclusive") await slow.promise;
          return result;
        }),
    };
    const lingering = makeFlow({ locks: port });
    await toConfirm(lingering);
    slept = PENDING_MS;
    f.on("GET", "/v1/sync", { fail: true });
    await clock.advance(POLL_MS);
    shown = false;
    lingering.wake();
    await settle();
    expect([lingering.step.get(), polls().length, locks.held("pairing")]).toEqual([{ name: "idle" }, 2, HELD]);
    f.on("GET", "/v1/sync", TAKEN);
    shown = true;
    const looking = lingering.resume();
    lingering.wake();
    await settle();
    expect([polls().length, locks.held("pairing")]).toEqual([2, HELD]);
    slow.open();
    await looking;
    await settle();
    expect([lingering.step.get(), (await keys.active())?.deviceId, paired, polls().length, locks.held("pairing")]).toEqual([{ name: "paired" }, DEVICE, [DEVICE], 3, FREE]);
  });

  // L1, its second half: the line of another window, once a look has shown that no window is pairing and
  // that there is no wait to take up, is false, and gives way to `idle`.
  it("theLineOfAnotherWindowGivesWayOnceNoWindowIsPairing", async () => {
    // Tab A waits; tab B is offered a code, and is told of the other window.
    await toConfirm();
    const other = makeFlow();
    const steps: PairingStep[] = [];
    await other.offer(OTHER);
    expect(other.step.get()).toEqual(ELSEWHERE);
    other.step.subscribe((step) => { steps.push(step); });
    // While A pairs, B's look leaves the line: it is true.
    await other.resume();
    await settle();
    expect([steps, locks.held("pairing")]).toEqual([[], HELD]);
    // A gives its attempt up, and its key with it. B looks again: no window is pairing, and nothing waits.
    await flow.cancel();
    expect([await keys.pending(), locks.held("pairing")]).toEqual([null, FREE]);
    await other.resume();
    await settle();
    expect([steps, await keys.pending(), polls().length, clock.pending, locks.held("pairing")]).toEqual([[{ name: "idle" }], null, 1, 0, FREE]);

    // The re-reviewer's probe to its end: A, hidden past the lapse, is shown at last and lapses on hera's
    // answer; B, which had read the line while A still held the lock, looks again and is idle.
    await setUp();
    await toConfirm();
    const beside = makeFlow({ shown: () => true });
    await beside.offer(OTHER);
    expect(beside.step.get()).toEqual(ELSEWHERE);
    slept = PENDING_MS;
    f.on("GET", "/v1/sync", { fail: true });
    await clock.advance(POLL_MS);
    shown = false;
    flow.wake();
    await settle();
    f.on("GET", "/v1/sync", { status: 401, json: refusal("unknown_key", "Request refused: unknown key.") });
    shown = true;
    await flow.resume();
    await settle();
    expect([flow.step.get(), await keys.pending(), locks.held("pairing")]).toEqual([LAPSED, null, FREE]);
    await beside.resume();
    await settle();
    expect([beside.step.get(), polls().length, locks.held("pairing")]).toEqual([{ name: "idle" }, 3, FREE]);

    // With the lock in hand and nothing to take up: a key hera never named, which the look drops.
    await setUp();
    const holder = gate<void>();
    void locks.port().request("pairing", { mode: "exclusive" }, () => holder.promise);
    await settle();
    const late = makeFlow();
    await late.offer(CODE);
    expect(late.step.get()).toEqual(ELSEWHERE);
    // No record, and the lock held: a window is pairing still, and the line stands.
    await late.resume();
    await settle();
    expect([late.step.get(), locks.held("pairing")]).toEqual([ELSEWHERE, HELD]);
    await keys.stage({ privateKey: await scalarOneKey(), point: GENERATOR_B64URL }, GONE);
    // A record, and the lock held: the same.
    await late.resume();
    await settle();
    expect([late.step.get(), (await keys.pending())?.point, locks.held("pairing")]).toEqual([ELSEWHERE, GENERATOR_B64URL, HELD]);
    holder.open();
    await settle();
    await late.resume();
    await settle();
    expect([late.step.get(), await keys.pending(), f.requests.length, locks.held("pairing")]).toEqual([{ name: "idle" }, null, 0, FREE]);
  });

  // PairingFlowContractTests.aPollNoListenerAnswersIsAskedAgainUntilTenMinutesAfterThePost, its second half:
  // the line is the design's (5.2), where the Swift shows pair_code_invalid's.
  it("tenMinutesAfterThePostThePairingLapses", async () => {
    // Ten minutes of polls are 300 signatures. Here a stand-in for the client answers each poll as hera
    // answers a pending device, signs nothing, and counts them; the POST goes by the real client.
    let asked = 0;
    const pending = new GatewayError("refused", 403, { error: { code: "device_pending", reason: "Confirm the code on hera.", args: {}, retry_after_s: null }, winner: null, receipt: null });
    const counting = (): PairingFlow => makeFlow({
      clientFor: (identity) => (identity.deviceId === null ? clientFor(identity) : {
        call: async () => {
          asked += 1;
          throw pending;
        },
      }),
    });
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    flow = counting();
    await flow.offer(CODE); void flow.pair(); await settle();
    expect([flow.step.get(), asked]).toEqual([WAITING, 1]);
    await clock.advance(PENDING_MS - 1);
    // At 599,999 ms it waits still: one poll at the POST and one every 2 s since.
    expect([clock.now() - T0, flow.step.get(), (await keys.pending())?.deviceId, asked]).toEqual([599_999, WAITING, DEVICE, 300]);
    await clock.advance(1);
    // At 600 s hera is asked once more, and still holds the device pending: the lapse.
    expect(flow.step.get()).toEqual({ name: "failed", line: "Pairing lapsed: run agent-inbox pair again." });
    expect([await keys.pending(), await keys.active(), paired, asked]).toEqual([null, null, [], 301]);
    await clock.advance(10 * POLL_MS);
    expect([asked, f.requests.length, clock.pending]).toEqual([301, 1, 0]);

    // The 600 s run from the POST, wherever the polls fall: one woken out of step lapses at the same millisecond.
    await setUp();
    asked = 0;
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    flow = counting();
    await flow.offer(CODE); void flow.pair(); await settle();
    await clock.advance(PENDING_MS - 500);
    flow.wake();
    await clock.advance(499);
    expect([flow.step.get(), asked]).toEqual([WAITING, 301]);
    await clock.advance(1);
    expect([flow.step.get(), await keys.pending(), asked]).toEqual([LAPSED, null, 302]);

    // A page that was suspended past the 600 s, whose timers stood still while its clock went on, asks
    // hera once at its first look, and lapses on a device still pending.
    await setUp();
    await toConfirm();
    slept = PENDING_MS - 1_000;
    await clock.advance(POLL_MS - 1);
    expect(flow.step.get()).toEqual(WAITING);
    await clock.advance(1);
    expect([flow.step.get(), await keys.pending(), f.requests.length]).toEqual([LAPSED, null, 3]);
  });

  it("aKeyHeraNoLongerKnowsLapses", async () => {
    const gone: Answer[] = [
      { status: 401, json: refusal("unknown_key", "Request refused: unknown key.") },
      { status: 403, json: refusal("device_revoked", "This device was revoked.") },
    ];
    for (const answer of gone) {
      await setUp();
      await toConfirm();
      f.on("GET", "/v1/sync", answer);
      await clock.advance(POLL_MS);
      expect(flow.step.get(), JSON.stringify(answer)).toEqual({ name: "failed", line: "Pairing lapsed: run agent-inbox pair again." });
      await clock.advance(10 * POLL_MS);
      expect([await keys.pending(), await keys.active(), polls().length, paired], JSON.stringify(answer)).toEqual([null, null, 2, []]);
    }
  });

  // PairingFlowContractTests.herasRefusalIsShownAsItStandsAndTheStagedKeysGo, its line the first here.
  it("herasRefusalIsShownAsItStandsAndThePendingKeyGoes", async () => {
    const refusals: [number, string, string][] = [
      [401, "pair_code_invalid", "Pairing code invalid or expired: run agent-inbox pair again."],
      [409, "key_reused", "This key is already enrolled: reset the app's keys and pair again."],
      [400, "malformed", "Malformed request."],
    ];
    for (const [status, code, line] of refusals) {
      await setUp();
      f.on("POST", "/v1/pair", { status, json: refusal(code, line) });
      await flow.offer(CODE); void flow.pair(); await settle();
      expect(flow.step.get(), code).toEqual({ name: "failed", line });
      await clock.advance(10 * POLL_MS);
      expect([await keys.pending(), await keys.active(), f.requests.length, made], code).toEqual([null, null, 1, 1]);
      // The code went with the attempt: a tap now does nothing.
      await flow.pair();
      expect([f.requests.length, persistCalls], code).toEqual([1, 1]);
    }
  });

  it("noAnswerToThePostSaysHeraDidNotAnswer", async () => {
    const silences: Answer[] = [
      { fail: true },
      { status: 202, text: "<html>" },                                         // no JSON
      { status: 202 },
      { status: 202, json: { ...ACCEPTED, comparison_code: "73439" } },        // five digits: no answer of C6.3's
      { status: 202, json: { ...ACCEPTED, device_id: "7C1E2B9A40D3" } },
      { status: 502, text: "<html>502 Bad Gateway</html>" },                   // an answer, and none of hera's
    ];
    for (const silence of silences) {
      await setUp();
      f.on("POST", "/v1/pair", silence);
      await flow.offer(CODE); void flow.pair(); await settle();
      expect(flow.step.get(), JSON.stringify(silence)).toEqual({ name: "failed", line: "Pairing failed: hera did not answer" });
      expect([await keys.pending(), await keys.active(), f.requests.length], JSON.stringify(silence)).toEqual([null, null, 1]);
    }
    // A POST that hangs is given up after the call's own time.
    await setUp();
    f.on("POST", "/v1/pair", { hang: true });
    await flow.offer(CODE); void flow.pair(); await settle();
    expect([flow.step.get(), (await keys.pending())?.point]).toEqual([{ name: "posting" }, GENERATOR_B64URL]);
    await clock.advance(CALL_TIMEOUT_MS);
    expect([flow.step.get(), await keys.pending(), f.requests.length]).toEqual([NO_ANSWER, null, 1]);
  });

  it("aKeyThatCannotBeMadeSaysSo", async () => {
    const unmade = makeFlow({ generateKey: async () => { throw new DOMException("The key could not be made.", "OperationError"); } });
    await unmade.offer(CODE);
    await unmade.pair();
    expect(unmade.step.get()).toEqual({ name: "failed", line: "Pairing failed: this device's keys could not be used" });
    expect([await keys.pending(), f.requests.length, persistCalls]).toEqual([null, 0, 1]);

    // Nor is anything sent for a key that cannot be staged: the database closed under the page.
    const closed = await openDb(new IDBFactory());
    const unstaged = makeFlow({ db: closed, keys: new KeyStore(closed) });
    await unstaged.offer(CODE);
    closed.close();
    await unstaged.pair();
    expect([unstaged.step.get(), f.requests.length, made]).toEqual([KEYS_UNUSABLE, 0, 1]);
  });

  it("aResyncAnswerAlsoProvesTheDeviceActive", async () => {
    await toConfirm();
    f.on("GET", "/v1/sync", { status: 410, json: { error: { code: "resync", reason: "Too far behind: reloading.", args: { oldest: 900, head: 3000 }, retry_after_s: null } } });
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.deviceId, await keys.pending(), paired, log]).toEqual([{ name: "paired" }, DEVICE, null, [DEVICE], ["persist", "beforeCommit"]]);
  });

  // PairingFlowContractTests.aCommitThatThrowsIsRetriedNeverDropped, and
  // aLinkWhileTheKeysHeraTookAreKeptIsLeftAlone for the link that comes meanwhile.
  it("theCommitIsRetriedNeverDropped", async () => {
    const flaky = makeFlow({ db: refusingCommits(db, 2) });
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    f.on("GET", "/v1/sync", TAKEN);
    await flaky.offer(CODE); void flaky.pair(); await settle();
    // hera took the device and the commit was refused: the key is still pending, and is tried again 2 s on.
    expect([flaky.step.get(), await keys.active(), (await keys.pending())?.deviceId, sleeps]).toEqual([{ name: "confirm", code: "734 394", line: null }, null, DEVICE, [2_000]]);
    // Once a commit has begun neither a link nor Cancel stops it: hera holds the key.
    await flaky.offer(OTHER);
    await flaky.paste("http://127.0.0.1:7444/pair#" + OTHER);
    await flaky.cancel();
    expect([flaky.step.get(), (await keys.pending())?.deviceId, sleeps]).toEqual([{ name: "confirm", code: "734 394", line: null }, DEVICE, [2_000]]);
    await clock.advance(POLL_MS);
    expect([flaky.step.get().name, await keys.active(), (await keys.pending())?.deviceId, sleeps, paired]).toEqual(["confirm", null, DEVICE, [2_000, 2_000], []]);
    await clock.advance(POLL_MS);
    // Two commits were refused, each followed by a wait of 2 s; the third took the key hera holds.
    expect([flaky.step.get(), (await keys.active())?.deviceId, (await keys.active())?.point, await keys.pending()]).toEqual([{ name: "paired" }, DEVICE, GENERATOR_B64URL, null]);
    expect([sleeps, paired, log, polls().length, posts().length]).toEqual([[2_000, 2_000], [DEVICE], ["persist", "beforeCommit"], 1, 1]);
  });

  // K2 of the closing wave, the reviewers' probe: two attempts in two tabs, and hera takes the first alone.
  it("theCommitTakesOnlyTheKeyOfTheDeviceHeraAnswered", async () => {
    const SECOND = "222200000000";
    f.on("POST", "/v1/pair", (sent) => ({ status: 202, json: codeOf(sent) === CODE ? ACCEPTED : { ...ACCEPTED, device_id: SECOND, comparison_code: "435884" } }));
    const heras: { [device: string]: Answer } = { [DEVICE]: PENDING, [SECOND]: PENDING };
    f.on("GET", "/v1/sync", (sent) => heras[(keyId(sent) ?? "").replace(/\.sig$/, "")]!);
    // Two taps can both go only where nothing holds the second back: a browser without Web Locks, each tab on its own.
    const one = makeFlow({ locks: new TestLocks().port() });
    const pairedTwo: string[] = [];
    const two = makeFlow({ locks: new TestLocks().port(), onPaired: async (deviceId) => { pairedTwo.push(deviceId); } });
    await one.offer(CODE); void one.pair(); await settle();
    await two.offer(OTHER); void two.pair(); await settle();
    // The second tap's key took the pending record's place: it is the second device's, and both tabs wait.
    expect([one.step.get().name, two.step.get().name, (await keys.pending())?.deviceId]).toEqual(["confirm", "confirm", SECOND]);

    heras[DEVICE] = TAKEN;
    await clock.advance(POLL_MS);
    // The record is not the device's hera answered: it is not made the active key, the attempt ends, and
    // the app is told once that nothing was committed. The second attempt's key is left as it was.
    expect(one.step.get()).toEqual(KEYS_UNUSABLE);
    expect([await keys.active(), (await keys.pending())?.deviceId, paired, two.step.get().name]).toEqual([null, SECOND, [], "confirm"]);
    expect(log.filter((entry) => entry !== "persist")).toEqual(["beforeCommit", "uncommitted"]);
    // It is not tried again: nothing more is asked for the first device, however long the page stays.
    const asked = polls().filter((poll) => keyId(poll) === DEVICE + ".sig").length;
    await clock.advance(10 * POLL_MS);
    expect([polls().filter((poll) => keyId(poll) === DEVICE + ".sig").length, one.step.get(), await keys.active()]).toEqual([asked, KEYS_UNUSABLE, null]);

    // hera takes the second device: its own tab commits it.
    heras[SECOND] = TAKEN;
    await clock.advance(POLL_MS);
    expect([two.step.get(), (await keys.active())?.deviceId, await keys.pending(), pairedTwo, paired]).toEqual([{ name: "paired" }, SECOND, null, [SECOND], []]);
  });

  // K2: two tabs that wait on one pending key, a second tab having taken the wait up while the first went
  // on, as in a browser without Web Locks, where each tab is on its own.
  it("aCommitAnotherTabMadeCountsAsDone", async () => {
    const first = makeFlow({ locks: new TestLocks().port() });
    await toConfirm(first);
    const second = makeFlow({ locks: new TestLocks().port() });
    await second.resume();
    await settle();
    expect([first.step.get(), second.step.get()]).toEqual([WAITING, WAITING]);
    await plant("cache", "cursor", 41);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    // One commit promoted the key; the other found it the active one already, and is paired as well.
    expect([first.step.get(), second.step.get(), (await keys.active())?.deviceId, await keys.pending()]).toEqual([{ name: "paired" }, { name: "paired" }, DEVICE, null]);
    expect(paired).toEqual([DEVICE, DEVICE]);
    await clock.advance(10 * POLL_MS);
    expect(clock.pending).toBe(0);
  });

  it("aReloadWhileHeraWaitsResumesWithTheSameCode", async () => {
    // The first page waits on a clock that never moves, as a tab that was discarded: it is let go without cancel.
    const first = leavingPage();
    await toConfirm(first.flow);
    await clock.advance(90_000);
    expect(f.requests.length).toBe(2);
    first.gone();
    const second = makeFlow();
    await second.resume();
    expect(second.step.get()).toMatchObject({ name: "confirm", code: "734 394" });
    await settle();
    expect(second.step.get()).toEqual(WAITING);
    // It asks under the device's id, signed by the key the first page made: no key is made and nothing is posted again.
    const poll = f.requests[2]!;
    expect([f.requests.length, poll.path, poll.query, keyId(poll), await verifies(poll)]).toEqual([3, "/v1/sync", POLL_QUERY, "7c1e2b9a40d3.sig", true]);
    expect([made, persistCalls, posts().length, await keys.active()]).toEqual([1, 1, 1, null]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([second.step.get(), (await keys.active())?.deviceId, (await keys.active())?.point, await keys.pending(), paired])
      .toEqual([{ name: "paired" }, DEVICE, GENERATOR_B64URL, null, [DEVICE]]);

    // Resumed a millisecond short of the 600 s it waits that millisecond, and lapses.
    await setUp();
    const early = leavingPage();
    await toConfirm(early.flow);
    await clock.advance(PENDING_MS - 1);
    early.gone();
    const late = makeFlow();
    await late.resume();
    await settle();
    expect([late.step.get(), f.requests.length]).toEqual([WAITING, 3]);
    await clock.advance(1);
    expect([late.step.get(), await keys.pending(), f.requests.length]).toEqual([LAPSED, null, 4]);

    // Resumed 600 s or more after the POST, hera is asked once, and the pending key of a device it still
    // holds pending is dropped.
    await setUp();
    const old = leavingPage();
    await toConfirm(old.flow);
    await clock.advance(PENDING_MS);
    old.gone();
    const lapsed = makeFlow();
    const steps: string[] = [];
    lapsed.step.subscribe((step) => { steps.push(step.name); });
    await lapsed.resume();
    // Text that is no link, pasted while hera is asked, leaves the last look as it is.
    await lapsed.paste("hello");
    await settle();
    expect(lapsed.step.get()).toEqual({ name: "failed", line: "Pairing lapsed: run agent-inbox pair again." });
    // The code is not shown again, not for a moment.
    expect(steps).toEqual(["failed"]);
    await clock.advance(10 * POLL_MS);
    expect([await keys.pending(), await keys.active(), f.requests.length, paired]).toEqual([null, null, 3, []]);
  });

  // K1 of the closing wave: the pending record is its flow's, and every tab's flow reads the one store.
  it("aFlowDropsOnlyThePendingKeyItHolds", async () => {
    // A page waits, and is let go without cancel; a second opening of the page takes its wait up.
    const { flow: first, gone } = leavingPage();
    await toConfirm(first);
    gone();
    const second = makeFlow();
    await second.resume();
    await settle();
    expect(second.step.get()).toEqual(WAITING);
    const held = (await keys.pending())!.flow;
    expect(held).not.toBeNull();
    // The first page, were it still there, ends its own attempt and drops nothing: the record is the second's.
    await first.cancel();
    expect([first.step.get(), (await keys.pending())?.deviceId, (await keys.pending())?.flow]).toEqual([{ name: "idle" }, DEVICE, held]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([second.step.get(), (await keys.active())?.deviceId, await keys.pending(), paired]).toEqual([{ name: "paired" }, DEVICE, null, [DEVICE]]);

    // A flow with nothing of its own in flight drops no key: not by Cancel, and not by text that is no link.
    await setUp();
    await toConfirm();
    const beside = makeFlow();
    await beside.cancel();
    await beside.paste("hello");
    await beside.cancel();
    expect([flow.step.get(), (await keys.pending())?.deviceId, beside.step.get()]).toEqual([WAITING, DEVICE, { name: "idle" }]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.deviceId, paired]).toEqual([{ name: "paired" }, DEVICE, [DEVICE]]);
  });

  it("aPendingKeyHeraNeverNamedIsDroppedAtOpen", async () => {
    // With nothing kept, an open changes nothing.
    await flow.resume();
    expect([flow.step.get(), await keys.pending(), f.requests.length]).toEqual([{ name: "idle" }, null, 0]);
    // A key staged at a tap whose POST hera never answered before the page went.
    await keys.stage({ privateKey: await scalarOneKey(), point: GENERATOR_B64URL }, GONE);
    const opened = makeFlow();
    await opened.resume();
    await clock.advance(10 * POLL_MS);
    expect([opened.step.get(), await keys.pending(), f.requests.length, sleeps]).toEqual([{ name: "idle" }, null, 0, []]);
    // An active key is no business of an open's.
    await keys.stage({ privateKey: await scalarOneKey(), point: GENERATOR_B64URL }, GONE);
    await keys.accepted({ point: GENERATOR_B64URL, flow: GONE }, DEVICE, T0, "734394");
    expect(await commitPairing(db, DEVICE)).toBe("promoted");
    const again = makeFlow();
    await again.resume();
    expect([again.step.get(), (await keys.active())?.deviceId, f.requests.length]).toEqual([{ name: "idle" }, DEVICE, 0]);
  });

  // PairingFlowContractTests.aLaterPairingStagesFreshKeysAndKeepsThePairingInForceUntilHeraTakesThem,
  // aLaterPairingThatFailsLeavesThePairingInForce and aPairingLinkWhileAPairingIsKeptAsksBeforeAnythingChanges.
  it("aReplacingPairingKeepsTheOldKeyUntilTheNewOneIsTaken", async () => {
    // The store has an active key A and one record in the cache store.
    const a = await generateKey();
    await keys.stage(a, GONE);
    await keys.accepted({ point: a.point, flow: GONE }, EARLIER, T0 - 86_400_000, "239620");
    expect(await commitPairing(db, EARLIER)).toBe("promoted");
    await plant("cache", "cursor", 41);
    const inForce = async (): Promise<unknown[]> => [(await keys.active())?.point, (await keys.active())?.deviceId, await count("cache")];
    const A = [a.point, EARLIER, 1];
    // What beforeCommit found, and the gate it waits at.
    let atCommit: unknown[] = [];
    const held = gate<void>();
    flow = makeFlow({
      beforeCommit: async () => {
        log.push("beforeCommit");
        atCommit = await inForce();
        await held.promise;
      },
    });

    // The link asks first: nothing goes, and nothing changes, before John answers and taps.
    await flow.offer(CODE);
    expect(flow.step.get()).toEqual({ name: "ready", replacing: true });
    expect([f.requests.length, persistCalls, await keys.pending(), await inForce()]).toEqual([0, 0, null, A]);

    // A refusal of the POST leaves A and the cache as they were.
    f.on("POST", "/v1/pair", { status: 401, json: refusal("pair_code_invalid", "Pairing code invalid or expired: run agent-inbox pair again.") });
    void flow.pair(); await settle();
    expect([flow.step.get(), await keys.pending(), await inForce()]).toEqual([{ name: "failed", line: "Pairing code invalid or expired: run agent-inbox pair again." }, null, A]);

    // So do codes that differ.
    f.on("POST", "/v1/pair", { status: 202, json: { ...ACCEPTED, comparison_code: "734395" } });
    await flow.offer(CODE); void flow.pair(); await settle();
    expect([flow.step.get(), await keys.pending(), await inForce()]).toEqual([CODES_DIFFER, null, A]);

    // To the wait: a fresh key is the pending one, and the pairing in force is as it was.
    await toConfirm();
    expect([codeOf(posts()[2]!), text(posts()[2]!.body).includes(a.point), (await keys.pending())?.point]).toEqual([CODE, false, GENERATOR_B64URL]);
    expect([await inForce(), log.includes("beforeCommit")]).toEqual([A, false]);
    // A key hera no longer knows: the wait lapses, and no commit can take what went.
    f.on("GET", "/v1/sync", { status: 401, json: refusal("unknown_key", "Request refused: unknown key.") });
    await clock.advance(POLL_MS);
    expect([flow.step.get(), await keys.pending(), await inForce()]).toEqual([LAPSED, null, A]);
    expect(await commitPairing(db, DEVICE)).toBe("other");
    expect(await inForce()).toEqual(A);

    // A lapse, 600 s after the POST, leaves them too: the page was suspended meanwhile, and looks when it wakes.
    await toConfirm();
    slept += PENDING_MS;
    await clock.advance(POLL_MS);
    expect([flow.step.get(), await keys.pending(), await inForce(), log.includes("beforeCommit")]).toEqual([LAPSED, null, A, false]);

    // hera takes the device: beforeCommit is awaited before the stores change.
    const asked = polls().length;
    await toConfirm();
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([log.filter((entry) => entry === "beforeCommit").length, atCommit, flow.step.get()]).toEqual([1, A, WAITING]);
    expect([await inForce(), (await keys.pending())?.deviceId, paired]).toEqual([A, DEVICE, []]);
    held.open();
    await settle();
    // Then the new key is the active one, and the old pairing's stores are empty (E4).
    expect([flow.step.get(), await inForce(), await keys.pending(), paired]).toEqual([{ name: "paired" }, [GENERATOR_B64URL, DEVICE, 0], null, [DEVICE]]);
    // The last attempt's polls went under the new device's id, signed by the new key.
    const last = polls().slice(asked);
    expect(last.length).toBe(2);
    for (const poll of last) expect([keyId(poll), await verifies(poll)]).toEqual([DEVICE + ".sig", true]);
    expect([posts().length, made, persistCalls]).toEqual([5, 5, 5]);
  });

  // PairingFlowContractTests.theSameLinkAgainIsLeftAloneAndAnotherReplacesTheAttempt, its second half, as
  // 5.2 changes it: the new link waits for its own tap.
  it("aNewLinkReplacesAWaitThatHeraHasNotTaken", async () => {
    await toConfirm();
    await flow.offer(OTHER);
    // The poll stops, the pending key is dropped, and nothing is sent for the new code before its tap.
    expect([flow.step.get(), await keys.pending(), f.requests.length]).toEqual([{ name: "ready", replacing: false }, null, 2]);
    await clock.advance(10 * POLL_MS);
    expect([f.requests.length, clock.pending, persistCalls]).toEqual([2, 0, 1]);
    f.on("POST", "/v1/pair", { status: 202, json: { ...ACCEPTED, comparison_code: "435884" } });
    void flow.pair(); await settle();
    expect(flow.step.get()).toEqual({ name: "confirm", code: "435 884", line: "Confirm the code on hera." });
    expect([posts().length, codeOf(posts()[1]!), made, persistCalls]).toEqual([2, OTHER, 2, 2]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.deviceId, paired]).toEqual([{ name: "paired" }, DEVICE, [DEVICE]]);
    // A link once the pairing stands is a pairing that replaces it.
    await flow.offer(CODE);
    expect(flow.step.get()).toEqual({ name: "ready", replacing: true });
  });

  // K4 of the closing wave: one pairing at a time for the browser, by the exclusive lock `pairing`.
  it("onePairingAtATimeForTheBrowser", async () => {
    await flow.offer(CODE);
    expect([flow.step.get(), locks.held("pairing")]).toEqual([{ name: "ready", replacing: false }, FREE]);
    // The lock is this flow's from the tap.
    const answer = gate<Answer>();
    f.on("POST", "/v1/pair", () => answer.promise);
    f.on("GET", "/v1/sync", PENDING);
    void flow.pair(); await settle();
    expect([flow.step.get(), locks.held("pairing")]).toEqual([{ name: "posting" }, HELD]);
    answer.open({ status: 202, json: ACCEPTED });
    await settle();
    expect([flow.step.get(), locks.held("pairing")]).toEqual([WAITING, HELD]);
    const record = await keys.pending();
    const sent = f.requests.length;

    // Another tab is offered a code, the same link's or another's: it touches nothing and says why.
    const other = makeFlow();
    for (const code of [CODE, OTHER]) {
      await other.offer(code);
      expect(other.step.get(), code).toEqual(ELSEWHERE);
      // The code went with the offer: a tap does nothing.
      await other.pair();
      expect([other.step.get(), await keys.pending(), f.requests.length, made, persistCalls], code).toEqual([ELSEWHERE, record, sent, 1, 1]);
    }
    await other.paste("http://127.0.0.1:7444/pair#" + OTHER);
    expect(other.step.get()).toEqual(ELSEWHERE);
    // Nor does a tab opened meanwhile take the wait up: the pending key is the pairing tab's.
    const opened = makeFlow();
    await opened.resume();
    await clock.advance(POLL_MS - 1);
    expect([opened.step.get(), await keys.pending(), f.requests.length, locks.held("pairing")]).toEqual([{ name: "idle" }, record, sent, HELD]);
    // Its Cancel is of nothing.
    await other.cancel();
    await opened.cancel();
    expect([await keys.pending(), flow.step.get()]).toEqual([record, WAITING]);

    // hera takes the device: the commit, and the lock is free for the browser's next pairing.
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(1);
    expect([flow.step.get(), (await keys.active())?.deviceId, paired, locks.held("pairing")]).toEqual([{ name: "paired" }, DEVICE, [DEVICE], FREE]);
    await other.offer(OTHER);
    expect(other.step.get()).toEqual({ name: "ready", replacing: true });
  });

  it("aTapWhileAnotherTabPairsStagesNoKeyAndSendsNothing", async () => {
    // The link open in two tabs before any tap: both are ready.
    const second = makeFlow();
    await flow.offer(CODE);
    await second.offer(CODE);
    expect([flow.step.get(), second.step.get()]).toEqual([{ name: "ready", replacing: false }, { name: "ready", replacing: false }]);
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    f.on("GET", "/v1/sync", PENDING);
    void flow.pair(); await settle();
    expect(flow.step.get()).toEqual(WAITING);
    const record = await keys.pending();
    // The second tap finds the lock held: no key is made or staged, and nothing is posted.
    await second.pair();
    expect([second.step.get(), await keys.pending(), posts().length, made, locks.held("pairing")]).toEqual([ELSEWHERE, record, 1, 1, HELD]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.deviceId]).toEqual([{ name: "paired" }, DEVICE]);
  });

  // K4: a pairing that cannot know it is the browser's only one is not begun.
  it("aBrowserWhoseLocksGiveNoAnswerBeginsNoPairing", async () => {
    // Each stand-in answers the offer's question as a free lock, and then fails the tap's request its own way.
    const failures: [string, () => Promise<never>][] = [
      ["a request that rejects", () => Promise.reject(new DOMException("The page may not use locks.", "SecurityError"))],
      ["a request that throws", () => { throw new DOMException("The page may not use locks.", "SecurityError"); }],
      // It settles, and its callback was never called.
      ["a request that never calls back", () => Promise.resolve(undefined as never)],
    ];
    for (const [name, fails] of failures) {
      await setUp();
      let asked = 0;
      const port: LockPort = {
        request: (_name, _options, held) => {
          asked += 1;
          return asked === 1 ? held(true) : fails();
        },
      };
      const alone = makeFlow({ locks: port });
      f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
      await alone.offer(CODE);
      expect(alone.step.get(), name).toEqual({ name: "ready", replacing: false });
      void alone.pair(); await settle();
      expect([alone.step.get(), asked, await keys.pending(), f.requests.length, made], name).toEqual([ELSEWHERE, 2, null, 0, 0]);
      // Nor is a code offered where the question itself fails.
      await alone.offer(OTHER);
      expect([alone.step.get(), asked], name).toEqual([ELSEWHERE, 3]);
    }
  });

  it("theLockIsLetGoHoweverAnAttemptEnds", async () => {
    const ends: [string, () => Promise<void>][] = [
      ["a refusal of the POST", async () => {
        f.on("POST", "/v1/pair", { status: 401, json: refusal("pair_code_invalid", "Pairing code invalid or expired: run agent-inbox pair again.") });
        await flow.offer(CODE); void flow.pair(); await settle();
      }],
      ["codes that differ", async () => {
        f.on("POST", "/v1/pair", { status: 202, json: { ...ACCEPTED, comparison_code: "734395" } });
        await flow.offer(CODE); void flow.pair(); await settle();
      }],
      ["a key that cannot be made", async () => {
        flow = makeFlow({ generateKey: async () => { throw new DOMException("The key could not be made.", "OperationError"); } });
        await flow.offer(CODE); await flow.pair();
      }],
      ["a refusal at the poll", async () => {
        await toConfirm();
        f.on("GET", "/v1/sync", { status: 500, json: refusal("internal", "Gateway error: nothing sent.") });
        await clock.advance(POLL_MS);
      }],
      ["a key hera no longer knows", async () => {
        await toConfirm();
        f.on("GET", "/v1/sync", { status: 401, json: refusal("unknown_key", "Request refused: unknown key.") });
        await clock.advance(POLL_MS);
      }],
      ["the lapse", async () => {
        await toConfirm();
        slept = PENDING_MS;
        await clock.advance(POLL_MS);
      }],
      ["Cancel while it waits", async () => {
        await toConfirm();
        expect(locks.held("pairing")).toEqual(HELD);
        await flow.cancel();
      }],
      ["Cancel while the POST is on its way", async () => {
        f.on("POST", "/v1/pair", { hang: true });
        await flow.offer(CODE); void flow.pair(); await settle();
        expect([flow.step.get(), locks.held("pairing")]).toEqual([{ name: "posting" }, HELD]);
        await flow.cancel();
      }],
      ["another link in its place", async () => {
        await toConfirm();
        await flow.offer(OTHER);
        expect(flow.step.get()).toEqual({ name: "ready", replacing: false });
      }],
    ];
    for (const [name, end] of ends) {
      await setUp();
      await end();
      expect([flow.step.get().name === "confirm", flow.step.get().name === "posting", await keys.pending(), locks.held("pairing")], name).toEqual([false, false, null, FREE]);
      // The browser's next pairing, from any tab, is not held back.
      const next = makeFlow();
      await next.offer(OTHER);
      expect(next.step.get(), name).toEqual({ name: "ready", replacing: false });
    }
  });

  // KR1 of the residual round: a listener of the step that throws keeps no attempt from leaving. The lock is
  // every tab's, so a flow that stopped at its own listener's error would hold every later pairing back.
  it("whateverAStepListenerThrowsTheFlowLeaves", async () => {
    // A listener, as a screen's, that throws when it is told the step `at`, or whatever step it is told.
    const throwing = (at: PairingStep["name"] | null) => (step: PairingStep): void => {
      if (at === null || step.name === at) throw new Error("a listener of the step threw");
    };
    // The browser's next pairing, from any tab, is not held back.
    const nextIsFree = async (name: string): Promise<void> => {
      const next = makeFlow();
      await next.offer(OTHER);
      expect([next.step.get(), locks.held("pairing")], name).toEqual([{ name: "ready", replacing: false }, FREE]);
    };

    // An attempt that fails: the pending key goes and the lock is let go.
    await toConfirm();
    flow.step.subscribe(throwing("failed"));
    f.on("GET", "/v1/sync", { status: 500, json: refusal("internal", "Gateway error: nothing sent.") });
    await clock.advance(POLL_MS);
    expect([flow.step.get(), await keys.pending(), locks.held("pairing")]).toEqual([{ name: "failed", line: "Gateway error: nothing sent." }, null, FREE]);
    await nextIsFree("a failure");

    // Cancel, which does not reject either.
    await setUp();
    await toConfirm();
    flow.step.subscribe(throwing("idle"));
    await flow.cancel();
    expect([flow.step.get(), await keys.pending(), locks.held("pairing"), clock.pending]).toEqual([{ name: "idle" }, null, FREE, 0]);
    await nextIsFree("Cancel");

    // The commit: the lock is let go, and the app is told that the device is paired.
    await setUp();
    await toConfirm();
    flow.step.subscribe(throwing("paired"));
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.deviceId, await keys.pending(), paired, locks.held("pairing")]).toEqual([{ name: "paired" }, DEVICE, null, [DEVICE], FREE]);

    // A commit that finds no key of the device: the lock is let go, and the app is told that nothing changed.
    await setUp();
    await toConfirm();
    flow.step.subscribe(throwing("failed"));
    const record = await keys.pending();
    expect(await keys.dropPending({ point: record!.point, flow: record!.flow })).toBe(true);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), await keys.active(), locks.held("pairing"), log.filter((entry) => entry !== "persist"), paired]).toEqual([KEYS_UNUSABLE, null, FREE, ["beforeCommit", "uncommitted"], []]);
    await nextIsFree("a commit that found no key");

    // And a listener that throws at every step it is told keeps a pairing from nothing: no call rejects, the
    // wait is begun, hera's proof commits, and the lock is let go.
    await setUp();
    flow.step.subscribe(throwing(null));
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    f.on("GET", "/v1/sync", PENDING);
    await flow.offer(CODE);
    expect(flow.step.get()).toEqual({ name: "ready", replacing: false });
    await flow.pair();
    await settle();
    expect([flow.step.get(), locks.held("pairing"), (await keys.pending())?.deviceId]).toEqual([WAITING, HELD, DEVICE]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.deviceId, paired, locks.held("pairing")]).toEqual([{ name: "paired" }, DEVICE, [DEVICE], FREE]);
    await flow.paste("hello");
    expect(flow.step.get()).toEqual(NOT_A_LINK);
  });

  // KR2 of the residual round: the lock that an offer finds held may be this flow's own, on its way out,
  // or another tab's question, which is no pairing either.
  it("anOfferWaitsForItsOwnFlowsLeavingBeforeItAsks", async () => {
    // A key store whose drop of the pending key takes its time, as a database does: a turn that ends is
    // still leaving, its lock held, until `dropped` opens.
    let dropped = gate<void>();
    class SlowKeys extends KeyStore {
      override async dropPending(ref: Parameters<KeyStore["dropPending"]>[0]): Promise<boolean> {
        await dropped.promise;
        return super.dropPending(ref);
      }
    }
    const slow = async (): Promise<void> => {
      await setUp();
      dropped = gate<void>();
      flow = makeFlow({ keys: new SlowKeys(db) });
      await toConfirm();
    };

    // Another link offered twice in a row while the flow waits: the second offer meets the first's leaving.
    await slow();
    const twice = [flow.offer(OTHER), flow.offer(OTHER)];
    await settle();
    expect(locks.held("pairing")).toEqual(HELD);
    dropped.open();
    await Promise.all(twice);
    expect([flow.step.get(), await keys.pending(), locks.held("pairing")]).toEqual([{ name: "ready", replacing: false }, null, FREE]);

    // A link offered in the turn in which the attempt fails, the failed turn still leaving.
    await slow();
    let offered: Promise<void> | null = null;
    flow.step.subscribe((step) => {
      if (step.name === "failed" && offered === null) offered = flow.offer(OTHER);
    });
    f.on("GET", "/v1/sync", { status: 500, json: refusal("internal", "Gateway error: nothing sent.") });
    await clock.advance(POLL_MS);
    expect([offered !== null, locks.held("pairing")]).toEqual([true, HELD]);
    dropped.open();
    await offered;
    expect([flow.step.get(), await keys.pending(), locks.held("pairing")]).toEqual([{ name: "ready", replacing: false }, null, FREE]);

    // A link offered after Cancel, the cancelled turn still leaving.
    await slow();
    const cancelled = flow.cancel();
    const after = flow.offer(OTHER);
    await settle();
    dropped.open();
    await Promise.all([cancelled, after]);
    expect([flow.step.get(), await keys.pending(), locks.held("pairing")]).toEqual([{ name: "ready", replacing: false }, null, FREE]);
  });

  // KR2, and the closing wave's fixer's fourth concern: a code pasted while this tab's own open is still
  // asking for the lock, to take up a wait that a reload interrupted.
  it("aCodeOfferedWhileThisTabsOwnOpenAsksForTheLockIsNotAnotherWindows", async () => {
    const first = leavingPage();
    await toConfirm(first.flow);
    first.gone();
    await settle();
    expect(locks.held("pairing")).toEqual(FREE);
    // A tab whose exclusive lock is granted, and held by the browser, a while before its page is told.
    const told = gate<void>();
    const inner = locks.port();
    const port: LockPort = {
      request: (name, options, held) => inner.request(name, options, async (granted) => {
        if (granted && options.mode === "exclusive") await told.promise;
        return held(granted);
      }),
    };
    const opened = makeFlow({ locks: port });
    const resuming = opened.resume();
    await settle();
    expect([opened.step.get(), locks.held("pairing")]).toEqual([{ name: "idle" }, HELD]);
    const offering = opened.offer(OTHER);
    await settle();
    told.open();
    await Promise.all([resuming, offering]);
    // The open's lock was this flow's own, and is let go: the code waits for its tap, and the wait that
    // was not taken up is the record's still, until the tap's key takes its place.
    expect([opened.step.get(), locks.held("pairing"), (await keys.pending())?.deviceId, polls().length]).toEqual([{ name: "ready", replacing: false }, FREE, DEVICE, 1]);
    f.on("POST", "/v1/pair", { status: 202, json: { ...ACCEPTED, comparison_code: "435884" } });
    void opened.pair(); await settle();
    expect([opened.step.get(), locks.held("pairing"), codeOf(posts()[1]!)]).toEqual([{ name: "confirm", code: "435 884", line: "Confirm the code on hera." }, HELD, OTHER]);
  });

  // KR2: the question whether a pairing is under way is a shared request, so that two tabs that ask at
  // once do not read each other as a pairing; a pairing, which holds the lock exclusively, still refuses it.
  it("twoTabsThatAskAtOnceDoNotReadEachOtherAsAPairing", async () => {
    // A tab whose question stays open, the lock held as it asked for it, until `answered` opens.
    const answered = gate<void>();
    const inner = locks.port();
    const port: LockPort = {
      request: (name, options, held) => inner.request(name, options, async (granted) => {
        const result = await held(granted);
        await answered.promise;
        return result;
      }),
    };
    const one = makeFlow({ locks: port });
    const two = makeFlow();
    const first = one.offer(CODE);
    await settle();
    expect(locks.held("pairing")).toEqual({ exclusive: 0, shared: 1 });
    await two.offer(CODE);
    expect(two.step.get()).toEqual({ name: "ready", replacing: false });
    answered.open();
    await first;
    expect([one.step.get(), locks.held("pairing")]).toEqual([{ name: "ready", replacing: false }, FREE]);

    // A tab that pairs holds the lock exclusively, and the question finds it so.
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    f.on("GET", "/v1/sync", PENDING);
    void two.pair(); await settle();
    expect([two.step.get(), locks.held("pairing")]).toEqual([WAITING, HELD]);
    const three = makeFlow();
    await three.offer(OTHER);
    expect([three.step.get(), locks.held("pairing")]).toEqual([ELSEWHERE, HELD]);
  });

  // KR3 of the residual round, the re-reviewer's probe: the tab that pairs is closed, John confirms at
  // hera, and the tab that is still open had found the lock held.
  it("aTabThatFoundTheLockHeldTakesTheWaitUpWhenItLooksAgain", async () => {
    // Two tabs: the first waits for hera; the second was opened meanwhile, and then offered the link.
    const twoTabs = async (): Promise<{ first: { flow: PairingFlow; gone: () => void }; second: PairingFlow; steps: PairingStep[] }> => {
      await setUp();
      const first = leavingPage();
      await toConfirm(first.flow);
      const second = makeFlow();
      await second.resume();
      expect(second.step.get()).toEqual({ name: "idle" });
      await second.offer(CODE);
      expect(second.step.get()).toEqual(ELSEWHERE);
      const steps: PairingStep[] = [];
      second.step.subscribe((step) => { steps.push(step); });
      return { first, second, steps };
    };

    // While the first tab pairs, a second look finds the lock held as the first did, and touches nothing.
    let { first, second, steps } = await twoTabs();
    const record = await keys.pending();
    await second.resume();
    await settle();
    expect([steps, await keys.pending(), polls().length, locks.held("pairing")]).toEqual([[], record, 1, HELD]);
    // The first tab is closed, and John confirms at hera. No page asks: the second tab keeps its line.
    first.gone();
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(120_000);
    expect([second.step.get(), await keys.active(), (await keys.pending())?.deviceId, polls().length, locks.held("pairing")]).toEqual([ELSEWHERE, null, DEVICE, 1, FREE]);
    // It looks again, as when its page is shown: the wait is its own now, hera is asked, and the device is paired.
    await second.resume();
    await settle();
    expect([second.step.get(), (await keys.active())?.deviceId, await keys.pending(), paired, polls().length, locks.held("pairing")]).toEqual([{ name: "paired" }, DEVICE, null, [DEVICE], 2, FREE]);
    expect([keyId(polls()[1]!), await verifies(polls()[1]!)]).toEqual([DEVICE + ".sig", true]);

    // Where hera still waits, the tab shows the code the wait kept, holds the lock, and polls on.
    ({ first, second, steps } = await twoTabs());
    first.gone();
    await second.resume();
    await settle();
    expect([second.step.get(), steps, (await keys.pending())?.deviceId, polls().length, locks.held("pairing")]).toEqual([WAITING, [{ name: "confirm", code: "734 394", line: null }, WAITING], DEVICE, 2, HELD]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([second.step.get(), (await keys.active())?.deviceId, locks.held("pairing")]).toEqual([{ name: "paired" }, DEVICE, FREE]);

    // Past the lapse the wait is its last look alone: the line of another window, true no more, gives way,
    // the code is not shown again, and hera's answer decides.
    ({ first, second, steps } = await twoTabs());
    first.gone();
    slept = PENDING_MS + 60_000;
    await second.resume();
    await settle();
    expect([steps, await keys.pending(), await keys.active(), polls().length, locks.held("pairing")]).toEqual([[{ name: "idle" }, LAPSED], null, null, 2, FREE]);

    // A tab that was opened meanwhile and offered nothing, and so stayed idle, looks again in the same way.
    await setUp();
    first = leavingPage();
    await toConfirm(first.flow);
    const opened = makeFlow();
    await opened.resume();
    expect([opened.step.get(), polls().length]).toEqual([{ name: "idle" }, 1]);
    first.gone();
    await opened.resume();
    await settle();
    expect([opened.step.get(), polls().length, locks.held("pairing")]).toEqual([WAITING, 2, HELD]);

    // Any other line stands until a code is offered: an open is not a way past it.
    await setUp();
    first = leavingPage();
    await toConfirm(first.flow);
    first.gone();
    const other = makeFlow();
    await other.paste("hello");
    await other.resume();
    await settle();
    expect([other.step.get(), (await keys.pending())?.deviceId, polls().length]).toEqual([NOT_A_LINK, DEVICE, 1]);
  });

  // PairingFlowContractTests.theSameLinkAgainIsLeftAloneAndAnotherReplacesTheAttempt, as 5.2 changes its
  // second half: the other link waits for its own tap.
  it("theSameLinkAgainIsLeftAloneAndAnotherReplacesTheAttempt", async () => {
    await toConfirm();
    const waiting = flow.step.get();
    const record = await keys.pending();
    // The link of the wait itself, opened or pasted again in the tab that is pairing: nothing changes.
    await flow.offer(CODE);
    await flow.paste("http://127.0.0.1:7444/pair#" + CODE);
    expect(flow.step.get()).toBe(waiting);
    expect([posts().length, await keys.pending(), locks.held("pairing"), f.requests.length]).toEqual([1, record, HELD, 2]);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), polls().length]).toEqual([WAITING, 2]);

    // Nor after a reload, when the page knows its wait from the pending record alone.
    await setUp();
    const first = leavingPage();
    await toConfirm(first.flow);
    first.gone();
    const reloaded = makeFlow();
    await reloaded.resume();
    await settle();
    expect(reloaded.step.get()).toEqual(WAITING);
    const kept = reloaded.step.get();
    await reloaded.offer(CODE);
    expect(reloaded.step.get()).toBe(kept);
    expect([posts().length, (await keys.pending())?.deviceId, locks.held("pairing")]).toEqual([1, DEVICE, HELD]);

    // Another link replaces the attempt: its key is dropped, and the new code pairs at its own tap, with a key of its own.
    await reloaded.offer(OTHER);
    expect([reloaded.step.get(), await keys.pending(), locks.held("pairing")]).toEqual([{ name: "ready", replacing: false }, null, FREE]);
    f.on("POST", "/v1/pair", { status: 202, json: { ...ACCEPTED, comparison_code: "435884" } });
    void reloaded.pair(); await settle();
    expect([posts().length, codeOf(posts()[1]!), made]).toEqual([2, OTHER, 2]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([reloaded.step.get(), (await keys.active())?.deviceId, paired]).toEqual([{ name: "paired" }, DEVICE, [DEVICE]]);
  });

  it("anOfferWhilePostingIsIgnored", async () => {
    const answer = gate<Answer>();
    f.on("POST", "/v1/pair", () => answer.promise);
    f.on("GET", "/v1/sync", PENDING);
    await flow.offer(CODE); void flow.pair(); await settle();
    expect(flow.step.get()).toEqual({ name: "posting" });
    await flow.offer(OTHER);
    await flow.paste("http://127.0.0.1:7444/pair#" + OTHER);
    await flow.paste("hello");
    await flow.resume();
    await flow.pair();
    expect([flow.step.get(), posts().length, made, persistCalls]).toEqual([{ name: "posting" }, 1, 1, 1]);
    answer.open({ status: 202, json: ACCEPTED });
    await settle();
    // The attempt went on with its own code.
    expect([flow.step.get(), posts().length, codeOf(posts()[0]!), (await keys.pending())?.code]).toEqual([WAITING, 1, CODE, "734394"]);
  });

  it("cancelDropsTheCodeAndThePendingKey", async () => {
    // Before the tap: the code is forgotten, and a tap then does nothing.
    await flow.offer(CODE);
    await flow.cancel();
    await flow.pair();
    expect([flow.step.get(), f.requests.length, persistCalls, made]).toEqual([{ name: "idle" }, 0, 0, 0]);

    // While hera waits: the wait stops and the pending key is dropped.
    await toConfirm();
    await flow.cancel();
    expect([flow.step.get(), await keys.pending(), f.requests.length]).toEqual([{ name: "idle" }, null, 2]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(10 * POLL_MS);
    expect([flow.step.get(), f.requests.length, clock.pending, await keys.active(), paired]).toEqual([{ name: "idle" }, 2, 0, null, []]);
    await flow.pair();
    expect(f.requests.length).toBe(2);

    // While the POST is on its way: it is given up, and whatever hera answers goes nowhere.
    await setUp();
    const answer = gate<Answer>();
    f.on("POST", "/v1/pair", () => answer.promise);
    f.on("GET", "/v1/sync", TAKEN);
    await flow.offer(CODE); void flow.pair(); await settle();
    expect([flow.step.get(), (await keys.pending())?.point]).toEqual([{ name: "posting" }, GENERATOR_B64URL]);
    await flow.cancel();
    expect([flow.step.get(), await keys.pending(), posts()[0]!.init.signal?.aborted]).toEqual([{ name: "idle" }, null, true]);
    answer.open({ status: 202, json: ACCEPTED });
    await clock.advance(10 * POLL_MS);
    expect([flow.step.get(), await keys.pending(), await keys.active(), f.requests.length]).toEqual([{ name: "idle" }, null, null, 1]);
  });

  it("wakeAsksAtOnce", async () => {
    // With no wait there is nothing to ask.
    flow.wake();
    await toConfirm();
    await clock.advance(500);
    expect(polls().length).toBe(1);
    flow.wake();
    await settle();
    expect([polls().length, clock.now() - T0]).toEqual([2, 500]);
    // The next poll is 2 s after that answer, not 2 s after the one before it.
    await clock.advance(POLL_MS - 1);
    expect(polls().length).toBe(2);
    await clock.advance(1);
    expect([polls().length, clock.now() - T0, flow.step.get()]).toEqual([3, 2_500, WAITING]);
    // Woken as John comes back from hera, it finds the device taken at once.
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(700);
    flow.wake();
    await settle();
    expect([polls().length, flow.step.get(), paired]).toEqual([4, { name: "paired" }, [DEVICE]]);
    flow.wake();
    await clock.advance(10 * POLL_MS);
    expect(polls().length).toBe(4);
  });
});

describe("a pasted link (5.2)", () => {
  // MacPairingTests.pastedTextThatIsNoLinkSaysSo.
  it("pastedTextThatIsNoLinkSaysSo", async () => {
    await flow.paste("hello");
    expect(flow.step.get()).toEqual({ name: "failed", line: "Not a pairing link." });
    // Another origin's link is none, and takes the code that waited for its tap with it.
    await flow.offer(CODE);
    await flow.paste("https://inbox.hera.lan/pair#" + CODE);
    expect(flow.step.get()).toEqual(NOT_A_LINK);
    await flow.pair();
    expect([flow.step.get(), f.requests.length, persistCalls, await keys.pending()]).toEqual([NOT_A_LINK, 0, 0, null]);
  });

  // MacPairingTests.aPastedLinkPairsAsAnOpenedOneDoes: as an opened one, it waits for the tap.
  it("aPastedLinkPairsAsAnOpenedOneDoes", async () => {
    f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    f.on("GET", "/v1/sync", PENDING);
    await flow.paste(" http://127.0.0.1:7444/pair#" + CODE + "\n");
    expect([flow.step.get(), f.requests.length, persistCalls]).toEqual([{ name: "ready", replacing: false }, 0, 0]);
    void flow.pair(); await settle();
    expect([flow.step.get(), codeOf(posts()[0]!)]).toEqual([{ name: "confirm", code: "734 394", line: "Confirm the code on hera." }, CODE]);
    // A bare code pasted while that one waits replaces it, as a link does.
    await flow.paste(OTHER + "\n");
    expect([flow.step.get(), await keys.pending()]).toEqual([{ name: "ready", replacing: false }, null]);
  });

  // MacPairingTests.pastedTextWhileAPairingRunsLeavesIt.
  it("pastedTextWhileAPairingRunsLeavesIt", async () => {
    await toConfirm();
    const step = flow.step.get();
    await flow.paste("hello");
    expect(flow.step.get()).toBe(step);
    expect([(await keys.pending())?.deviceId, f.requests.length]).toEqual([DEVICE, 2]);
  });

  // PairingFlowContractTests.aLinkThatDoesNotParseLeavesTheAttemptInFlight: a malformed code and a link
  // that is not this page's, where the Swift has an expired one (a web link carries no expiry).
  it("aLinkThatDoesNotParseLeavesTheAttemptInFlight", async () => {
    await toConfirm();
    const step = flow.step.get();
    await flow.paste("http://127.0.0.1:7444/pair#short");
    await flow.paste("https://inbox.hera.lan/pair#" + OTHER);
    expect(flow.step.get()).toBe(step);
    expect([posts().length, (await keys.pending())?.deviceId]).toEqual([1, DEVICE]);
    f.on("GET", "/v1/sync", TAKEN);
    await clock.advance(POLL_MS);
    expect([flow.step.get(), (await keys.active())?.point, (await keys.active())?.deviceId, posts().length]).toEqual([{ name: "paired" }, GENERATOR_B64URL, DEVICE, 1]);
  });
});

// The one test of the Swift file that needs the app beside the flow: what a
// pairing leaves the roster watch of the app it paired (5.5). The flow is
// the app's own (`app.pairing`), over the app's fixture of
// test/support/app.ts, and the key a tap makes is the contracts' test key,
// WebCrypto's generateKey being stood in for as inboxApp.test.ts does it.
describe("the flow and the app together (5.2, 5.5)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // When the pairing screen stands in the frame's place (J51; the plan's
  // decision 20): while the page is unpaired; from a code's offer to the end
  // of its attempt, whatever the page; and over a paired page that asked to
  // be paired again, through its paste field and a failed attempt's line.
  // A page that has not started draws none.
  it("thePairingScreenStandsOverAPairedPageOnlyWhileAskedOrWhileAnAttemptRuns", () => {
    expect(pairingInFront("paired", "idle", false)).toBe(false);
    expect(pairingInFront("paired", "idle", true)).toBe(true);
    expect(pairingInFront("paired", "failed", true)).toBe(true);
    expect(pairingInFront("paired", "ready", false)).toBe(true);
    expect(pairingInFront("paired", "posting", false)).toBe(true);
    expect(pairingInFront("paired", "confirm", false)).toBe(true);
    expect(pairingInFront("unpaired", "idle", false)).toBe(true);
    expect(pairingInFront("starting", "idle", true)).toBe(false);
    // As built before it: a failed attempt on a paired page that did not ask leaves the frame, and so does the step `paired`.
    expect([pairingInFront("paired", "failed", false), pairingInFront("paired", "paired", false)]).toEqual([false, false]);
  });

  // PairingFlowContractTests.aPairingKnowsHerasWholeRoster. The Swift's known
  // devices are the store `audit`'s `acknowledged` (5.5): a pairing's commit
  // empties that store with every other, so the new pairing's first roster
  // seeds anew, with every device hera then lists as active, and the next
  // sync's roster raises no alarm for a device enrolled before the pairing.
  it("aPairingKnowsHerasWholeRoster", async () => {
    const b = await appBench();
    vi.spyOn(crypto.subtle, "generateKey").mockImplementation((async (): Promise<CryptoKeyPair> => ({
      privateKey: await scalarOneKey(),
      publicKey: await crypto.subtle.importKey("raw", GENERATOR, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]),
    })) as unknown as typeof crypto.subtle.generateKey);
    const known = async (): Promise<string[] | null> => {
      const ids = await new SecurityState(b.db).acknowledged();
      return ids === null ? null : [...ids].sort();
    };
    // hera's answer to `GET /v1/sync` by the device that signed it.
    const syncBy = (answers: { [device: string]: Answer }) => (sent: SentRequest): Answer => answers[(keyId(sent) ?? "").replace(/\.sig$/, "")] ?? { fail: true };
    // The pairing in force knows itself alone: its first roster seeded it.
    await pairedAs(b, EARLIER, await generateKey());
    const earlier: Answer = { status: 200, json: syncPage({ next: 1001, head: 1001, roster: [dev(EARLIER)] }) };
    b.f.on("GET", "/v1/sync", syncBy({ [EARLIER]: earlier, [DEVICE]: PENDING }));
    const app = makeApp(b);
    try {
      await app.start(true);
      await settle();
      expect([app.device.get()?.deviceId, await known(), app.alarms.get()]).toEqual([EARLIER, [EARLIER], []]);
      // A link, the question, the tap, and hera's 202: the flow waits with the code.
      b.f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
      await app.offerCode(CODE);
      expect(app.pairing.step.get()).toEqual({ name: "ready", replacing: true });
      void app.pairing.pair();
      await settle();
      expect(app.pairing.step.get()).toEqual(WAITING);
      // hera takes the device, and its first sync brings the whole roster.
      const roster = [dev(EARLIER), dev("bbbbbbbbbbbb"), dev(DEVICE)];
      b.f.on("GET", "/v1/sync", syncBy({ [EARLIER]: earlier, [DEVICE]: { status: 200, json: syncPage({ next: 1011, head: 1011, roster }) } }));
      await b.clock.advance(POLL_MS);
      expect([app.pairing.step.get(), app.device.get()?.deviceId, app.syncState.get()]).toEqual([{ name: "paired" }, DEVICE, { name: "live" }]);
      expect(await known()).toEqual(["7c1e2b9a40d3", "aaaaaaaaaaaa", "bbbbbbbbbbbb"]);
      expect(app.alarms.get()).toEqual([]);
      // The next sync's roster raises no alarm for a device enrolled before the pairing.
      const synced = b.f.requests.length;
      b.f.on("GET", "/v1/sync", syncBy({ [DEVICE]: { status: 200, json: syncPage({ next: 1012, head: 1012, roster }) } }));
      app.setVisible(false);
      app.setVisible(true);
      await settle();
      expect(b.f.requests.slice(synced).filter((sent) => sent.path === "/v1/sync").map(keyId)).toEqual([DEVICE + ".sig"]);
      expect([app.syncState.get(), app.alarms.get(), await new SecurityState(b.db).standing(), b.faults]).toEqual([{ name: "live" }, [], [], []]);
    } finally {
      app.setVisible(false);
    }
  });
});
