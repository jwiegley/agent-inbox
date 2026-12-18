// Web push in the page (the design, 10.2; C7.10): what the model shows of
// this browser's subscription, and what it asks of the browser and of hera
// at each open, at the tap that turns push on, at the one that turns it off
// and at Send a test. The plan's cases first, each under its name, then this
// client's own.
//
// The browser is a port the test writes: it records each call the model
// makes of it, in order, but for the reading of the permission, which asks
// the browser nothing. hera is the session's scripted gateway, and the
// model's calls go through the session's answer flow, as the session wires
// them, so that what a failed call means is read where the app reads it.
//
// Where a case differs from the plan's text, each for the code as it stands:
// - `gateway` is the bench's scripted fetch (`b.f`), `sent` and `lastBody`
//   are `sentTo` and `bodyOf` of test/support/session.ts.
// - The case of the tap awaits its act at its end, after the assertion the
//   plan gives, so that no call outlives the case.
// - A subscription made under the served key is put at each open while
//   hera's row has not expired (C7.10: "a page puts its subscription at each
//   open"), where the plan's table asked nothing of a row that agrees.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { beforeEach, describe, expect, it } from "vitest";
import { PushModel } from "../../src/core/push";
import type { BrowserSubscription, PushPort, PushView } from "../../src/core/push";
import { settle } from "../support/clock";
import { sha256Hex } from "../support/node";
import { refusal } from "../support/pages";
import type { Answer } from "../support/scriptedFetch";
import { A_WRITE_ID } from "../support/scriptedFetch";
import { CONNECTION, bench, bodyOf, gate, sentTo } from "../support/session";
import type { Bench } from "../support/session";

const LA = "America/Los_Angeles";
const PUSH = "/v1/push", SUBSCRIPTION = "/v1/push/subscription", TEST = "/v1/push/test";
// The connection's line of the bench: synced at T0, 14:20 in Los Angeles.
const OFFLINE_LINE = "Offline \u00B7 last synced 14:20";

// hera's key, and another one, each 87 characters of base64url.
const KEY = "B" + "A".repeat(86), OTHER_KEY = "B" + "Z".repeat(86);
// The browser's subscription, made under hera's key at the fleet's fake push service.
const SUB: BrowserSubscription = { endpoint: "http://127.0.0.1:7446/push/tok", p256dh: "p".repeat(87), auth: "a".repeat(22), serverKey: KEY };
// Another subscription of the same browser, as a second `subscribe` makes one.
const AGAIN = "http://127.0.0.1:7446/push/tok2";
const sha = (text: string): string => sha256Hex(text);

// hera's lines (C11.1), shown as they stand.
const PUSH_OFF = "Web push is not set up on hera.", HOST_REFUSED = "This browser's push service is not one hera sends to.";
const NOT_ON = "Web push is not on for this browser.", TOO_MANY = "Too many requests: wait 60 s.";
const REVOKED = "This device was revoked.", CLOCK_OFF = "Request refused: this device's clock is off by more than a minute.";

// The body of `GET /v1/push` while the device holds no subscription.
const NONE = { vapid_public_key: KEY, subscription: null };

// The body of `GET /v1/push` with the device's row in `state`, of the endpoint `endpoint`.
function hers(state: string, endpoint: string = SUB.endpoint): unknown {
  return { vapid_public_key: KEY, subscription: { host: "127.0.0.1", endpoint_sha256: sha(endpoint), created_at: "2026-11-07T22:20:10.000Z", last_ok_at: null,
    state } };
}

// hera's refusal of that status, code and line.
function refused(status: number, code: string, reason: string): Answer {
  return { status, json: refusal(code, reason) };
}

// No answer comes; a proxy's page for a gateway it could not reach; and a 2xx that is no answer of hera's.
const NO_ANSWER: Answer = { fail: true };
const PROXY_PAGE: Answer = { status: 502, text: "<html><body>502 Bad Gateway</body></html>" };
const NO_DOCUMENT: Answer = { status: 200, text: "<html><body>Sign in to this network</body></html>" };

type Permission = "default" | "granted" | "denied";

// What a case says of the browser: which of the three flags differ from a desktop browser that can subscribe.
interface Flags { supported?: boolean; ios?: boolean; standalone?: boolean }

// The browser, as a test writes it. `calls` is every call the model made of
// it but `permission()`, in order, a subscribe with the key it was given.
// The model never closes the device's cards: that is the app's, at a wipe.
class FakePort implements PushPort {
  readonly supported: boolean;
  readonly ios: boolean;
  readonly standalone: boolean;
  readonly calls: string[] = [];
  // The browser's own subscription.
  mine: BrowserSubscription | null = null;
  // The permission as it stands, and what the browser's prompt answers.
  state: Permission = "default";
  prompt: Permission = "granted";
  // The endpoint of the subscription the next `subscribe` makes.
  next: string = SUB.endpoint;
  // What each call named here rejects with.
  readonly fails = new Map<string, Error>();

  constructor(flags: Flags) {
    this.supported = flags.supported ?? true;
    this.ios = flags.ios ?? false;
    this.standalone = flags.standalone ?? false;
  }

  // The permission stands, as after a prompt John allowed.
  granted(): void {
    this.state = "granted";
  }

  permission(): Permission {
    return this.state;
  }

  requestPermission(): Promise<Permission> {
    this.calls.push("requestPermission");
    if (this.state === "default") this.state = this.prompt;
    return this.#answer("requestPermission", this.state);
  }

  current(): Promise<BrowserSubscription | null> {
    this.calls.push("current");
    return this.#answer("current", this.mine);
  }

  subscribe(serverKey: string): Promise<BrowserSubscription> {
    this.calls.push("subscribe:" + serverKey);
    if (this.fails.has("subscribe")) return this.#answer("subscribe", SUB);
    this.mine = { ...SUB, endpoint: this.next, serverKey };
    return Promise.resolve(this.mine);
  }

  unsubscribe(): Promise<void> {
    this.calls.push("unsubscribe");
    if (!this.fails.has("unsubscribe")) this.mine = null;
    return this.#answer("unsubscribe", undefined);
  }

  closeCards(): Promise<void> {
    this.calls.push("closeCards");
    return Promise.resolve();
  }

  #answer<T>(name: string, value: T): Promise<T> {
    const error = this.fails.get(name);
    return error === undefined ? Promise.resolve(value) : Promise.reject(error);
  }
}

// The bench, the browser and the model of the case, and what the model handed its `onFault`.
let b: Bench, port: FakePort, model: PushModel, faults: unknown[];

// A model over a browser of `flags`, on the case's bench: its calls are the session's flow's, its offline line the session's.
function make(flags: Flags = {}): PushModel {
  port = new FakePort(flags);
  faults = [];
  model = new PushModel({ call: (endpoint) => b.session.flow.call(endpoint), port, offlineLine: () => b.session.offlineLine(),
    onFault: (error) => { faults.push(error); } });
  return model;
}

// A bench of its own, hera heard and synced at T0 in Los Angeles, with a model over a desktop browser that holds no subscription.
async function start(): Promise<void> {
  b = await bench({ timeZone: LA });
  b.session.connectionChanged("live", CONNECTION);
  await settle();
  make();
}

beforeEach(start);

// The requests the case's hera was sent of `method` to `path`; the body of the last of them; and every push request as its method and its path.
const sent = (method: string, path: string): ReturnType<typeof sentTo> => sentTo(b.f, method, path);
function lastBody(method: string, path: string): Record<string, unknown> {
  const last = sent(method, path).at(-1);
  if (last === undefined) throw new Error("no " + method + " " + path + " was sent");
  return bodyOf(last);
}
const asked = (): string[] => b.f.requests.filter((request) => request.path.startsWith(PUSH)).map((request) => request.method + " " + request.path);

// What a case reads of the model at once.
const shown = (): { view: PushView; line: string | null; busy: boolean } => ({ view: model.view.get(), line: model.line.get(), busy: model.busy.get() });

// The browser holds SUB and hera its row in `state`: push is on, and the model has read it.
async function on(state: string = "ok"): Promise<void> {
  port.mine = { ...SUB };
  port.granted();
  b.f.on("GET", PUSH, { status: 200, json: hers(state) });
  b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers(state) });
  await model.open();
}

describe("web push in the page: the plan's cases (the design, 10.2; C7.10)", () => {
  it("onIosItIsOfferedOnlyInAnInstalledApp", async () => {
    const model = make({ ios: true, standalone: false, supported: true });
    await model.open();
    expect(model.view.get()).toEqual({ name: "needsInstall" });
    expect(b.f.requests).toEqual([]);
    expect(port.calls).toEqual([]);
    // Nor do the tap, its undoing and the test ask anything of the browser or of hera.
    await model.turnOn();
    await model.turnOff();
    await model.sendTest();
    expect([b.f.requests, port.calls, shown()]).toEqual([[], [], { view: { name: "needsInstall" }, line: null, busy: false }]);
  });

  it("permissionIsAskedInTheTapBeforeAnythingIsAwaited", async () => {
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    const model = make({});
    const turned = model.turnOn();
    // Synchronously: no await came first.
    expect(port.calls).toEqual(["requestPermission"]);
    expect([b.f.requests, model.busy.get()]).toEqual([[], true]);
    await turned;
    expect([port.calls, model.busy.get()]).toEqual([["requestPermission", "subscribe:" + KEY], false]);
  });

  it("turningItOnSubscribesUnderHerasKeyAndRegistersTheFlatBody", async () => {
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    await model.open();
    await model.turnOn();
    expect(port.calls).toEqual(["current", "requestPermission", "subscribe:" + KEY]);
    // Flat: the subscription's three values, and the put's own id (C3.1's `write_id`; W7's Task 8).
    expect(lastBody("PUT", SUBSCRIPTION)).toEqual({ endpoint: SUB.endpoint, p256dh: SUB.p256dh, auth: SUB.auth, write_id: A_WRITE_ID });
    expect(model.view.get()).toEqual({ name: "on", host: "127.0.0.1", state: "ok" });
    // The key was the open's: one read, one registration.
    expect(asked()).toEqual(["GET " + PUSH, "PUT " + SUBSCRIPTION]);
    expect([model.line.get(), model.busy.get(), faults]).toEqual([null, false, []]);
  });

  it("aSubscriptionMadeUnderAnotherKeyIsMadeAgainAtTheNextOpen", async () => {
    port.mine = { ...SUB, serverKey: OTHER_KEY };
    port.granted();
    port.next = AGAIN;
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok", AGAIN) });
    await model.open();
    expect(port.calls).toEqual(["current", "unsubscribe", "subscribe:" + KEY]);
    expect(sent("PUT", SUBSCRIPTION)).toHaveLength(1);
    // What is registered is the subscription made anew, and hera, who held no row, is asked to end none.
    expect(lastBody("PUT", SUBSCRIPTION)).toEqual({ endpoint: AGAIN, p256dh: SUB.p256dh, auth: SUB.auth, write_id: A_WRITE_ID });
    expect([sent("DELETE", SUBSCRIPTION), model.view.get()]).toEqual([[], { name: "on", host: "127.0.0.1", state: "ok" }]);
  });

  it("anExpiredRowIsMadeAgainOnlyWhileThePermissionStands", async () => {
    port.mine = { ...SUB };
    port.granted();
    port.next = AGAIN;
    b.f.on("GET", PUSH, { status: 200, json: hers("expired") });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok", AGAIN) });
    await model.open();
    expect(port.calls).toEqual(["current", "unsubscribe", "subscribe:" + KEY]);
    expect(asked()).toEqual(["GET " + PUSH, "PUT " + SUBSCRIPTION]);
    expect(lastBody("PUT", SUBSCRIPTION)).toEqual({ endpoint: AGAIN, p256dh: SUB.p256dh, auth: SUB.auth, write_id: A_WRITE_ID });
    expect(model.view.get()).toEqual({ name: "on", host: "127.0.0.1", state: "ok" });

    // The permission is `default`: the browser's is ended, hera's row with it, and none is made.
    await start();
    port.mine = { ...SUB };
    b.f.on("GET", PUSH, { status: 200, json: hers("expired") });
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
    await model.open();
    expect(port.calls).toEqual(["current", "unsubscribe"]);
    expect(asked()).toEqual(["GET " + PUSH, "DELETE " + SUBSCRIPTION]);
    expect(shown()).toEqual({ view: { name: "off" }, line: null, busy: false });

    // Denied: the same, and the view says where it is blocked.
    await start();
    port.mine = { ...SUB };
    port.state = "denied";
    b.f.on("GET", PUSH, { status: 200, json: hers("expired") });
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
    await model.open();
    expect([port.calls, asked(), model.view.get()]).toEqual([["current", "unsubscribe"], ["GET " + PUSH, "DELETE " + SUBSCRIPTION], { name: "blocked" }]);
  });

  it("aBrowserWithoutASubscriptionEndsHerasRow", async () => {
    b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
    await model.open();
    expect(sent("DELETE", SUBSCRIPTION)).toHaveLength(1);
    expect(model.view.get()).toEqual({ name: "off" });
    expect([port.calls, asked()]).toEqual([["current"], ["GET " + PUSH, "DELETE " + SUBSCRIPTION]]);
    // The call sends no body.
    expect(sent("DELETE", SUBSCRIPTION)[0]?.body).toEqual(new Uint8Array(0));
  });

  it("heraNotSetUpForPushSaysSoInHerWords", async () => {
    port.mine = { ...SUB };
    b.f.on("GET", PUSH, refused(409, "push_off", PUSH_OFF));
    await model.open();
    expect(model.view.get()).toEqual({ name: "serverOff", line: PUSH_OFF });
    // Nothing of the browser's is changed for it.
    expect([port.calls.filter((call) => call !== "current"), port.mine]).toEqual([[], SUB]);
    await model.turnOn();
    expect(port.calls).not.toContain("requestPermission");
    expect([asked(), shown()]).toEqual([["GET " + PUSH], { view: { name: "serverOff", line: PUSH_OFF }, line: null, busy: false }]);
  });

  it("aHostHeraRefusesEndsTheBrowsersSubscriptionAgain", async () => {
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, refused(422, "push_host_refused", HOST_REFUSED));
    await model.open();
    await model.turnOn();
    expect(port.calls).toEqual(["current", "requestPermission", "subscribe:" + KEY, "unsubscribe"]);
    expect([port.mine, shown()]).toEqual([null, { view: { name: "off" }, line: HOST_REFUSED, busy: false }]);
    // hera holds no row of it: none is asked to be ended.
    expect(asked()).toEqual(["GET " + PUSH, "PUT " + SUBSCRIPTION]);
  });

  it("aTestsRefusalIsShownAndItsAcceptanceClearsIt", async () => {
    await on();
    b.f.on("POST", TEST, refused(429, "rate_limited", TOO_MANY));
    await model.sendTest();
    expect(shown()).toEqual({ view: { name: "on", host: "127.0.0.1", state: "ok" }, line: TOO_MANY, busy: false });
    b.f.on("POST", TEST, { status: 202, json: { queued: true } });
    await model.sendTest();
    expect(shown()).toEqual({ view: { name: "on", host: "127.0.0.1", state: "ok" }, line: null, busy: false });
    // Each test names an id of its own, and nothing else (C3.1's `write_id`).
    expect(sent("POST", TEST).map(bodyOf)).toEqual([{ write_id: A_WRITE_ID }, { write_id: A_WRITE_ID }]);
    expect(new Set(sent("POST", TEST).map((request) => bodyOf(request)["write_id"])).size).toBe(2);
    expect(port.calls).toEqual(["current"]);
  });

  it("noAnswerChangesNothing", async () => {
    port.mine = { ...SUB, serverKey: OTHER_KEY };
    port.granted();
    b.f.on("GET", PUSH, NO_ANSWER);
    await model.open();
    expect(model.view.get()).toEqual({ name: "unknown", line: "Offline \u00B7 last synced 14:20" });
    // No call to the port but `current`, and nothing more to hera.
    expect(port.calls.filter((call) => call !== "current")).toEqual([]);
    expect([asked(), port.mine, shown().line, shown().busy]).toEqual([["GET " + PUSH], { ...SUB, serverKey: OTHER_KEY }, null, false]);
  });
});

describe("where push is offered (rule 1)", () => {
  it("aBrowserThatCannotSubscribeReadsUnsupportedAndIsAskedNothing", async () => {
    for (const flags of [{ supported: false }, { supported: false, ios: true, standalone: true }]) {
      const model = make(flags);
      expect(model.view.get()).toEqual({ name: "unsupported" });
      await model.open();
      await model.turnOn();
      await model.turnOff();
      await model.sendTest();
      expect([b.f.requests, port.calls, shown()]).toEqual([[], [], { view: { name: "unsupported" }, line: null, busy: false }]);
    }
    // On iOS the install comes first, whatever the tab supports.
    expect(make({ ios: true, supported: false }).view.get()).toEqual({ name: "needsInstall" });
  });

  it("theInstalledAppOnIosIsOfferedItAsAnyBrowserIs", async () => {
    const model = make({ ios: true, standalone: true });
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    await model.open();
    expect([model.view.get(), port.calls, asked()]).toEqual([{ name: "off" }, ["current"], ["GET " + PUSH]]);
  });

  it("beforeItsFirstReadItSaysOffOrWhereItIsBlocked", () => {
    expect(shown()).toEqual({ view: { name: "off" }, line: null, busy: false });
    const blocked = new FakePort({});
    blocked.state = "denied";
    const model = new PushModel({ call: (endpoint) => b.session.flow.call(endpoint), port: blocked, offlineLine: () => OFFLINE_LINE });
    expect([model.view.get(), blocked.calls]).toEqual([{ name: "blocked" }, []]);
  });
});

describe("what an open does (rule 2, and C7.10's put at each open)", () => {
  it("aBrowserAndAHeraThatHoldNoneAreLeftAlone", async () => {
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    await model.open();
    expect([port.calls, asked(), shown()]).toEqual([["current"], ["GET " + PUSH], { view: { name: "off" }, line: null, busy: false }]);
    // While the permission is denied the view says so.
    await start();
    port.state = "denied";
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    await model.open();
    expect([port.calls, asked(), model.view.get()]).toEqual([["current"], ["GET " + PUSH], { name: "blocked" }]);
  });

  it("theSubscriptionIsPutAtEachOpenWhileHerasRowHasNotExpired", async () => {
    // hera's row agrees, is failing, is none, or is of another endpoint: the same one put, each time.
    for (const [before, after, state] of [[hers("ok"), hers("ok"), "ok"], [hers("failing"), hers("failing"), "failing"], [NONE, hers("ok"), "ok"],
      [hers("ok", AGAIN), hers("ok"), "ok"]] as const) {
      await start();
      port.mine = { ...SUB };
      b.f.on("GET", PUSH, { status: 200, json: before });
      b.f.on("PUT", SUBSCRIPTION, { status: 200, json: after });
      await model.open();
      await model.open();
      expect(asked()).toEqual(["GET " + PUSH, "PUT " + SUBSCRIPTION, "GET " + PUSH, "PUT " + SUBSCRIPTION]);
      expect(sent("PUT", SUBSCRIPTION).map(bodyOf))
        .toEqual(Array.from({ length: 2 }, () => ({ endpoint: SUB.endpoint, p256dh: SUB.p256dh, auth: SUB.auth, write_id: A_WRITE_ID })));
      // The browser's subscription is asked for and never touched; the view is hera's host and state as served.
      expect([port.calls, port.mine, shown()]).toEqual([["current", "current"], SUB, { view: { name: "on", host: "127.0.0.1", state }, line: null, busy: false }]);
    }
  });

  it("anExpiredRowOfAnotherEndpointIsNotThisBrowsersSubscription", async () => {
    // What expired at hera is a subscription this browser no longer holds: its own, which no push service called gone, is registered.
    port.mine = { ...SUB };
    port.granted();
    b.f.on("GET", PUSH, { status: 200, json: hers("expired", AGAIN) });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    await model.open();
    expect([port.calls, asked(), model.view.get()]).toEqual([["current"], ["GET " + PUSH, "PUT " + SUBSCRIPTION], { name: "on", host: "127.0.0.1", state: "ok" }]);
    expect(lastBody("PUT", SUBSCRIPTION)).toEqual({ endpoint: SUB.endpoint, p256dh: SUB.p256dh, auth: SUB.auth, write_id: A_WRITE_ID });
  });

  it("aSubscriptionWhoseKeyIsNotKnownIsMadeAgainToo", async () => {
    port.mine = { ...SUB, serverKey: null };
    port.granted();
    b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    await model.open();
    expect([port.calls, asked()]).toEqual([["current", "unsubscribe", "subscribe:" + KEY], ["GET " + PUSH, "PUT " + SUBSCRIPTION]]);
    // Without the permission it is ended, and hera's row with it.
    await start();
    port.mine = { ...SUB, serverKey: OTHER_KEY };
    b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
    await model.open();
    expect([port.calls, asked(), model.view.get()]).toEqual([["current", "unsubscribe"], ["GET " + PUSH, "DELETE " + SUBSCRIPTION], { name: "off" }]);
  });

  it("aRegistrationThatGotNoAnswerIsMadeAtTheNextOpen", async () => {
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, NO_ANSWER);
    await model.open();
    await model.turnOn();
    // The browser's subscription is left, and the view does not say on.
    expect([port.calls, port.mine, shown()]).toEqual([["current", "requestPermission", "subscribe:" + KEY], SUB,
      { view: { name: "unknown", line: OFFLINE_LINE }, line: null, busy: false }]);
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    await model.open();
    expect([port.calls.slice(3), sent("PUT", SUBSCRIPTION).length, model.view.get()]).toEqual([["current"], 2, { name: "on", host: "127.0.0.1", state: "ok" }]);
  });

  it("aRegistrationHeraRefusesAtAnOpenEndsTheBrowsersSubscriptionToo", async () => {
    for (const [status, code, line] of [[422, "push_host_refused", HOST_REFUSED], [400, "malformed", "Malformed request."], [409, "push_off", PUSH_OFF]] as const) {
      await start();
      port.mine = { ...SUB };
      b.f.on("GET", PUSH, { status: 200, json: NONE });
      b.f.on("PUT", SUBSCRIPTION, refused(status, code, line));
      await model.open();
      expect([port.calls, port.mine, shown()], code).toEqual([["current", "unsubscribe"], null, { view: { name: "off" }, line, busy: false }]);
      // The line stays over the next open, which finds nothing to do.
      await model.open();
      expect([asked().slice(2), shown()], code).toEqual([["GET " + PUSH], { view: { name: "off" }, line, busy: false }]);
    }
  });

  it("theBrowsersOwnRefusalToSubscribeLeavesItOff", async () => {
    const refusedByBrowser = new Error("the push service could not be reached");
    port.mine = { ...SUB, serverKey: OTHER_KEY };
    port.granted();
    port.fails.set("subscribe", refusedByBrowser);
    b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
    await model.open();
    // The old one is ended, none could be made: nothing is registered, and the fault is told.
    expect([port.calls, asked(), shown(), faults]).toEqual([["current", "unsubscribe", "subscribe:" + KEY], ["GET " + PUSH],
      { view: { name: "off" }, line: null, busy: false }, [refusedByBrowser]]);
    // The next open ends hera's row, as for any browser that holds none.
    port.fails.clear();
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
    await model.open();
    expect(asked().slice(1)).toEqual(["GET " + PUSH, "DELETE " + SUBSCRIPTION]);
  });

  // The coordinator's ruling of 2026-12-04, on J141. Until then the view stayed `off`, which Settings drew as a switch,
  // and the rejection was handed to `onFault`, which the page wrote to its console as a fault of its own.
  it("aBrowserThatRejectsTheQuestionOfItsSubscriptionReadsUnsupportedAndTellsNoFault", async () => {
    // As a Firefox with no push service behind its manager answers.
    const rejects = new DOMException("Error retrieving push subscription.", "AbortError");
    port.fails.set("current", rejects);
    b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
    const views: PushView[] = [];
    model.view.subscribe((view) => { views.push(view); });
    await model.open();
    // hera's row is left as it is: what the browser holds is not known. And no fault is told.
    expect([port.calls, asked(), shown(), faults]).toEqual([["current"], ["GET " + PUSH], { view: { name: "unsupported" }, line: null, busy: false }, []]);
    expect(views.at(-1)).toEqual({ name: "unsupported" });
    // Nothing more is asked of the browser or of hera, by an open or by an act, though the browser would answer now.
    port.fails.delete("current");
    await model.open();
    await model.turnOn();
    await model.turnOff();
    await model.sendTest();
    expect([port.calls, asked(), shown(), faults]).toEqual([["current"], ["GET " + PUSH], { view: { name: "unsupported" }, line: null, busy: false }, []]);
  });

  it("aBrowserThatRejectsTheQuestionWhileItsPushIsOnReadsUnsupportedToo", async () => {
    await on();
    expect(shown().view).toEqual({ name: "on", host: "127.0.0.1", state: "ok" });
    const before = asked().length;
    port.fails.set("current", new Error("no registration"));
    await model.open();
    expect([asked().slice(before), shown(), faults]).toEqual([["GET " + PUSH], { view: { name: "unsupported" }, line: null, busy: false }, []]);
  });

  // What the ruling leaves as it was: any other call of the port that rejects is the page's to tell.
  it("aBrowserThatRejectsAnyOtherCallStillTellsItsFault", async () => {
    const broken = new Error("the push service refused");
    port.granted();
    port.fails.set("subscribe", broken);
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    await model.turnOn();
    expect([shown(), faults]).toEqual([{ view: { name: "off" }, line: null, busy: false }, [broken]]);
    const stuck = new Error("the subscription would not end");
    await on();
    port.fails.set("unsubscribe", stuck);
    await model.turnOff();
    expect(faults).toEqual([broken, stuck]);
    expect(shown().view.name).toBe("on");
  });
});

describe("the tap that turns it on (rule 3)", () => {
  it("aPermissionRefusedOrLeftOpenSubscribesNothing", async () => {
    for (const [prompt, view] of [["denied", { name: "blocked" }], ["default", { name: "off" }]] as const) {
      await start();
      port.prompt = prompt;
      b.f.on("GET", PUSH, { status: 200, json: NONE });
      await model.open();
      await model.turnOn();
      expect([port.calls, asked(), shown()], prompt).toEqual([["current", "requestPermission"], ["GET " + PUSH], { view, line: null, busy: false }]);
    }
  });

  it("theKeyIsReadWhereNoneIsHeld", async () => {
    // No open came first.
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    await model.turnOn();
    expect([port.calls, asked(), model.view.get()]).toEqual([["requestPermission", "subscribe:" + KEY], ["GET " + PUSH, "PUT " + SUBSCRIPTION],
      { name: "on", host: "127.0.0.1", state: "ok" }]);

    // hera is not set up for push: no subscription is made.
    await start();
    b.f.on("GET", PUSH, refused(409, "push_off", PUSH_OFF));
    await model.turnOn();
    expect([port.calls, asked(), shown()]).toEqual([["requestPermission"], ["GET " + PUSH], { view: { name: "serverOff", line: PUSH_OFF }, line: null, busy: false }]);

    // No answer: none is made either.
    await start();
    b.f.on("GET", PUSH, NO_ANSWER);
    await model.turnOn();
    expect([port.calls, asked(), shown()]).toEqual([["requestPermission"], ["GET " + PUSH], { view: { name: "unknown", line: OFFLINE_LINE }, line: null, busy: false }]);
  });

  it("aBrowserThatCannotAskForThePermissionTellsItsFault", async () => {
    const broken = new Error("no prompt");
    port.fails.set("requestPermission", broken);
    await model.turnOn();
    expect([port.calls, asked(), shown(), faults]).toEqual([["requestPermission"], [], { view: { name: "off" }, line: null, busy: false }, [broken]]);
  });

  it("aNewTapClearsTheLineOfTheLast", async () => {
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, refused(422, "push_host_refused", HOST_REFUSED));
    await model.turnOn();
    expect(model.line.get()).toBe(HOST_REFUSED);
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    await model.turnOn();
    expect(shown()).toEqual({ view: { name: "on", host: "127.0.0.1", state: "ok" }, line: null, busy: false });
  });
});

describe("turning it off, and the test (rules 4 and 5)", () => {
  it("turningItOffEndsTheBrowsersSubscriptionAndThenHerasRow", async () => {
    await on();
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
    await model.turnOff();
    expect([port.calls, port.mine, asked().slice(2), shown()]).toEqual([["current", "unsubscribe"], null, ["DELETE " + SUBSCRIPTION],
      { view: { name: "off" }, line: null, busy: false }]);
  });

  it("aRemovalThatGotNoAnswerIsMadeGoodByTheNextOpen", async () => {
    await on();
    b.f.on("DELETE", SUBSCRIPTION, NO_ANSWER);
    await model.turnOff();
    expect([port.mine, shown()]).toEqual([null, { view: { name: "off" }, line: null, busy: false }]);
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
    await model.open();
    expect([asked().slice(2), model.view.get()]).toEqual([["DELETE " + SUBSCRIPTION, "GET " + PUSH, "DELETE " + SUBSCRIPTION], { name: "off" }]);
  });

  it("aBrowserThatCannotEndItsSubscriptionKeepsHerasRow", async () => {
    await on();
    const broken = new Error("could not unsubscribe");
    port.fails.set("unsubscribe", broken);
    await model.turnOff();
    // hera's row follows the browser's, which stands: no removal is asked, and the view is what it was.
    expect([sent("DELETE", SUBSCRIPTION), shown(), faults]).toEqual([[], { view: { name: "on", host: "127.0.0.1", state: "ok" }, line: null, busy: false }, [broken]]);
  });

  it("aTestHeraRefusesForWantOfASubscriptionSaysSoInHerWords", async () => {
    await on();
    b.f.on("POST", TEST, refused(422, "no_subscription", NOT_ON));
    await model.sendTest();
    expect(shown().line).toBe(NOT_ON);
    // A new act clears the line of the last.
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: { subscription: null } });
    await model.turnOff();
    expect(shown()).toEqual({ view: { name: "off" }, line: null, busy: false });
  });

  it("aRegistrationHeraTakesLeavesNoEarlierRefusalBesideOn", async () => {
    // hera's row expired, so she refuses the test; the next open makes the subscription again.
    await on();
    b.f.on("POST", TEST, refused(422, "no_subscription", NOT_ON));
    await model.sendTest();
    expect(shown()).toEqual({ view: { name: "on", host: "127.0.0.1", state: "ok" }, line: NOT_ON, busy: false });
    b.f.on("GET", PUSH, { status: 200, json: hers("expired") });
    await model.open();
    expect([port.calls, shown()]).toEqual([["current", "current", "unsubscribe", "subscribe:" + KEY],
      { view: { name: "on", host: "127.0.0.1", state: "ok" }, line: null, busy: false }]);
  });

  it("aTestThatGotNoAnswerReadsTheConnectionsLine", async () => {
    await on();
    b.f.on("POST", TEST, refused(429, "rate_limited", TOO_MANY));
    await model.sendTest();
    for (const answer of [NO_ANSWER, PROXY_PAGE, { status: 404, text: "<html><body>Not Found</body></html>" }]) {
      b.f.on("POST", TEST, answer);
      await model.sendTest();
      expect(shown()).toEqual({ view: { name: "unknown", line: OFFLINE_LINE }, line: null, busy: false });
    }
    // The next open says what stands again.
    await model.open();
    expect(model.view.get()).toEqual({ name: "on", host: "127.0.0.1", state: "ok" });
  });
});

describe("one act at a time (rule 6)", () => {
  it("aSecondCallWhileOneRunsDoesNothing", async () => {
    port.mine = { ...SUB };
    const read = gate(b.f, "GET", PUSH, { status: 200, json: hers("ok") });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    const opening = model.open();
    expect(model.busy.get()).toBe(true);
    await settle();
    await model.open();
    await model.turnOn();
    await model.turnOff();
    await model.sendTest();
    expect([port.calls, asked(), model.busy.get()]).toEqual([[], ["GET " + PUSH], true]);
    read.open();
    await opening;
    expect([port.calls, asked(), shown()]).toEqual([["current"], ["GET " + PUSH, "PUT " + SUBSCRIPTION],
      { view: { name: "on", host: "127.0.0.1", state: "ok" }, line: null, busy: false }]);
  });

  it("busyIsToldOnceUpAndOnceDownForAnAct", async () => {
    const told: boolean[] = [];
    model.busy.subscribe((busy) => told.push(busy));
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    await model.open();
    await model.turnOn();
    expect(told).toEqual([true, false, true, false]);
  });
});

describe("what a failed call means, read by the flow's call", () => {
  it("anAnswerThatIsNotHerasOwnReadsTheConnectionsLineAndChangesNothing", async () => {
    for (const answer of [PROXY_PAGE, { status: 404, text: "<html><body>Not Found</body></html>" }, NO_DOCUMENT]) {
      await start();
      port.mine = { ...SUB };
      b.f.on("GET", PUSH, answer);
      await model.open();
      expect([port.calls.filter((call) => call !== "current"), asked(), port.mine, shown()])
        .toEqual([[], ["GET " + PUSH], SUB, { view: { name: "unknown", line: OFFLINE_LINE }, line: null, busy: false }]);
    }
  });

  it("herasOwnRefusalOfTheReadIsShownAsItStands", async () => {
    port.mine = { ...SUB };
    b.f.on("GET", PUSH, refused(401, "signature_stale", CLOCK_OFF));
    await model.open();
    expect([port.calls.filter((call) => call !== "current"), port.mine, shown()])
      .toEqual([[], SUB, { view: { name: "unknown", line: CLOCK_OFF }, line: null, busy: false }]);
  });

  it("aRegistrationRefusedForAnotherReasonLeavesTheBrowsersSubscription", async () => {
    // A refusal that says nothing of the subscription ends none: hera's line, and the next open registers it.
    for (const [status, code, line] of [[401, "signature_stale", CLOCK_OFF], [429, "rate_limited", TOO_MANY]] as const) {
      await start();
      port.mine = { ...SUB };
      b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
      b.f.on("PUT", SUBSCRIPTION, refused(status, code, line));
      await model.open();
      expect([port.calls, port.mine, shown()]).toEqual([["current"], SUB, { view: { name: "unknown", line }, line: null, busy: false }]);
    }
    // So does an answer that is not hera's own.
    for (const answer of [PROXY_PAGE, { status: 404, text: "<html><body>Not Found</body></html>" }]) {
      await start();
      port.mine = { ...SUB };
      b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
      b.f.on("PUT", SUBSCRIPTION, answer);
      await model.open();
      expect([port.calls, port.mine, shown()]).toEqual([["current"], SUB, { view: { name: "unknown", line: OFFLINE_LINE }, line: null, busy: false }]);
    }
  });

  it("aRevocationIsNoPushRefusal", async () => {
    // On the read: nothing is shown of it, and nothing changes.
    port.mine = { ...SUB };
    b.f.on("GET", PUSH, refused(403, "device_revoked", REVOKED));
    await model.open();
    expect([port.calls, port.mine, shown()]).toEqual([[], SUB, { view: { name: "off" }, line: null, busy: false }]);

    // On a registration: the browser's subscription is not ended by the model, and no line is hera's push refusal.
    await start();
    port.mine = { ...SUB };
    b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
    b.f.on("PUT", SUBSCRIPTION, refused(403, "device_revoked", REVOKED));
    await model.open();
    expect([port.calls, port.mine, shown()]).toEqual([["current"], SUB, { view: { name: "off" }, line: null, busy: false }]);

    // On a test and on a removal.
    await start();
    await on();
    b.f.on("POST", TEST, refused(403, "device_revoked", REVOKED));
    b.f.on("DELETE", SUBSCRIPTION, refused(403, "device_revoked", REVOKED));
    await model.sendTest();
    expect(shown()).toEqual({ view: { name: "on", host: "127.0.0.1", state: "ok" }, line: null, busy: false });
    await model.turnOff();
    expect(shown()).toEqual({ view: { name: "off" }, line: null, busy: false });
  });

  it("aWriteAnsweredInAFormThatCannotBeReadIsReadAgain", async () => {
    // A registration: hera took it, and the read that follows says what stands.
    port.mine = { ...SUB };
    const reads: unknown[] = [NONE, hers("failing")];
    b.f.on("GET", PUSH, () => ({ status: 200, json: reads.shift() ?? hers("failing") }));
    b.f.on("PUT", SUBSCRIPTION, NO_DOCUMENT);
    await model.open();
    expect([asked(), port.mine, shown()]).toEqual([["GET " + PUSH, "PUT " + SUBSCRIPTION, "GET " + PUSH], SUB,
      { view: { name: "on", host: "127.0.0.1", state: "failing" }, line: null, busy: false }]);

    // A registration whose answer names no subscription is read again as well.
    await start();
    port.mine = { ...SUB };
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: NONE });
    await model.open();
    // hera holds none after all: the browser's is left for the next open, and the view does not say on.
    expect([asked(), port.mine, shown()]).toEqual([["GET " + PUSH, "PUT " + SUBSCRIPTION, "GET " + PUSH], SUB,
      { view: { name: "unknown", line: OFFLINE_LINE }, line: null, busy: false }]);

    // A test, and a removal.
    await start();
    await on();
    b.f.on("POST", TEST, NO_DOCUMENT);
    await model.sendTest();
    expect([asked().slice(2), shown()]).toEqual([["POST " + TEST, "GET " + PUSH], { view: { name: "on", host: "127.0.0.1", state: "ok" }, line: null, busy: false }]);
    b.f.on("DELETE", SUBSCRIPTION, NO_DOCUMENT);
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    await model.turnOff();
    expect([asked().slice(4), shown()]).toEqual([["DELETE " + SUBSCRIPTION, "GET " + PUSH], { view: { name: "off" }, line: null, busy: false }]);
  });

  it("nothingOfACallMadeAfterThePairingEndedIsKept", async () => {
    port.mine = { ...SUB };
    b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
    await b.session.close();
    await model.open();
    await model.sendTest();
    expect([asked(), port.calls, shown()]).toEqual([[], [], { view: { name: "off" }, line: null, busy: false }]);
  });
});

describe("a listener that throws stops nothing", () => {
  it("theActGoesOnAndTheThrowIsHandedOn", async () => {
    const thrown = new Error("a listener");
    for (const cell of [model.view, model.busy, model.line]) cell.subscribe(() => { throw thrown; });
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, refused(422, "push_host_refused", HOST_REFUSED));
    await model.turnOn();
    expect([port.calls, shown()]).toEqual([["requestPermission", "subscribe:" + KEY, "unsubscribe"], { view: { name: "off" }, line: HOST_REFUSED, busy: false }]);
    expect(faults.length).toBeGreaterThan(0);
    expect(faults.every((fault) => fault === thrown)).toBe(true);
  });

  it("aModelHandedNoFaultsReaderGoesOnAllTheSame", async () => {
    const quiet = new FakePort({});
    const model = new PushModel({ call: (endpoint) => b.session.flow.call(endpoint), port: quiet, offlineLine: () => OFFLINE_LINE });
    model.view.subscribe(() => { throw new Error("a listener"); });
    b.f.on("GET", PUSH, NO_ANSWER);
    await model.open();
    expect([model.view.get(), model.busy.get()]).toEqual([{ name: "unknown", line: OFFLINE_LINE }, false]);
    // And a browser that fails an act: the act ends, and the next one runs. (Until 2026-12-04 the call that failed here
    // was the question of the browser's subscription, which is no fault now and ends the offer: the case above.)
    // Since J238 the open that hera did not answer asked the browser what it holds, for Settings' choice: the first `current`.
    quiet.fails.set("unsubscribe", new Error("the subscription would not end"));
    await model.turnOff();
    expect([quiet.calls, model.busy.get()]).toEqual([["current", "unsubscribe"], false]);
    quiet.fails.clear();
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    await model.open();
    expect([quiet.calls, model.view.get(), model.busy.get()]).toEqual([["current", "unsubscribe", "current"], { name: "off" }, false]);
  });
});

// J238: Settings draws one choice of three, and the page raises no notification of its own while the browser holds a subscription
// (core/settings/notify.ts; core/notifyHere.ts). What the model says of that: `holding`, as it last learned it, and `holds()`, asked now.
describe("what the browser holds (J238)", () => {
  it("holdingIsNullUntilTheBrowserWasAskedAndThenWhatItAnswered", async () => {
    expect(model.holding.get()).toBeNull();
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    await model.open();
    expect([model.holding.get(), model.view.get()]).toEqual([false, { name: "off" }]);
    await on();
    expect([model.holding.get(), model.view.get().name]).toEqual([true, "on"]);
  });

  it("holdingFollowsEachSubscriptionTheModelMakesAndEnds", async () => {
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: NONE });
    const seen: (boolean | null)[] = [];
    model.holding.subscribe((held) => void seen.push(held));
    await model.turnOn();
    expect([model.holding.get(), model.view.get().name]).toEqual([true, "on"]);
    await model.turnOff();
    expect([model.holding.get(), model.view.get().name, seen]).toEqual([false, "off", [true, false]]);
    // A subscription the browser would not make is none it holds; and one it would not end is still held.
    port.fails.set("subscribe", new Error("the push service refused"));
    await model.turnOn();
    expect([model.holding.get(), model.view.get().name]).toEqual([false, "off"]);
    port.fails.clear();
    await model.turnOn();
    port.fails.set("unsubscribe", new Error("the subscription would not end"));
    await model.turnOff();
    expect([model.holding.get(), model.view.get().name]).toEqual([true, "on"]);
  });

  it("aSubscriptionHeraRefusesIsEndedAndHeldNoMore", async () => {
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, refused(422, "push_host_refused", HOST_REFUSED));
    await model.turnOn();
    expect([model.holding.get(), shown()]).toEqual([false, { view: { name: "off" }, line: HOST_REFUSED, busy: false }]);
  });

  // Settings draws `Always` while hera is not heard, where the browser holds a subscription: so an open whose read did not settle the view asks the
  // browser all the same, once, and changes nothing of it.
  it("anOpenThatHeraDidNotAnswerAsksTheBrowserWhatItHoldsOnceAndChangesNothing", async () => {
    port.mine = { ...SUB };
    port.granted();
    b.f.on("GET", PUSH, NO_ANSWER);
    await model.open();
    expect([model.holding.get(), model.view.get(), port.calls, port.mine]).toEqual([true, { name: "unknown", line: OFFLINE_LINE }, ["current"], { ...SUB }]);
    await model.open();
    expect(port.calls).toEqual(["current"]);
    // A registration that was not heard leaves the subscription the browser's: held, under `unknown`.
    make();
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    b.f.on("PUT", SUBSCRIPTION, NO_ANSWER);
    await model.turnOn();
    expect([model.holding.get(), model.view.get().name]).toEqual([true, "unknown"]);
  });

  it("whereHeraHasNoPushKeyTheBrowserIsAskedNothingAndHoldsSaysNo", async () => {
    port.mine = { ...SUB };
    port.granted();
    b.f.on("GET", PUSH, refused(409, "push_off", PUSH_OFF));
    await model.open();
    expect([model.view.get().name, model.holding.get(), port.calls]).toEqual(["serverOff", null, []]);
    // hera sends nothing there, whatever the browser holds: the page may raise its own.
    expect([await model.holds(), port.calls]).toEqual([false, []]);
  });

  it("holdsAsksTheBrowserAtThatMomentWhateverTheModelLastLearned", async () => {
    await on();
    expect([await model.holds(), model.holding.get()]).toEqual([true, true]);
    // Another tab ended the subscription: the model's view still reads on, and the browser's own answer is no.
    port.mine = null;
    port.calls.length = 0;
    expect([await model.holds(), model.holding.get(), model.view.get().name, port.calls]).toEqual([false, false, "on", ["current"]]);
    // And one made elsewhere since.
    port.mine = { ...SUB };
    expect([await model.holds(), model.holding.get()]).toEqual([true, true]);
    // It waits for no act: asked while an open runs, it answers, and nothing of hera is asked for it.
    const before = b.f.requests.length;
    const held = gate(b.f, "GET", PUSH, { status: 200, json: hers("ok") });
    const opening = model.open();
    expect(model.busy.get()).toBe(true);
    expect(await model.holds()).toBe(true);
    held.open();
    await opening;
    expect(b.f.requests.length - before).toBe(2);
  });

  it("holdsSaysNoWherePushIsNotOfferedAndAsksNothingThere", async () => {
    for (const flags of [{ supported: false }, { ios: true, standalone: false }] as const) {
      const model = make(flags);
      port.mine = { ...SUB };
      expect([await model.holds(), port.calls, model.holding.get()], JSON.stringify(flags)).toEqual([false, [], null]);
    }
  });

  // CC-206 (audit 51, finding 5). `holds` is asked before every notification the page raises, and at every hiding. Until then one
  // rejection of it marked web push `unsupported` for as long as the model stood, as an open's does (`#mine`): the choice of web push
  // left Settings until the page was loaded again, with the subscription still held. Now the answer is no for that one question, so the
  // page raises that one card (a possible double beats silence), and nothing is marked.
  it("aQuestionTheBrowserRejectsIsAnsweredNoThatOnceAndMarksNothing", async () => {
    await on();
    port.calls.length = 0;
    const views: PushView[] = [];
    model.view.subscribe((view) => void views.push(view));
    port.fails.set("current", new Error("Error retrieving push subscription."));
    // No, for this question: the view, what the model learned and whether push is offered stand, and nothing is told as a fault.
    expect([await model.holds(), model.holding.get(), model.view.get(), port.calls, views, faults])
      .toEqual([false, true, { name: "on", host: "127.0.0.1", state: "ok" }, ["current"], [], []]);
    // The next question is asked of the browser as if that one had not been: the later notification is hera's again.
    port.fails.clear();
    expect([await model.holds(), model.holding.get(), port.calls]).toEqual([true, true, ["current", "current"]]);
    // And Settings is as it was: an open reads the browser and hera, and each act runs.
    const before = asked().length;
    await model.open();
    expect([asked().slice(before), shown()]).toEqual([["GET " + PUSH, "PUT " + SUBSCRIPTION], { view: { name: "on", host: "127.0.0.1", state: "ok" }, line: null, busy: false }]);
    b.f.on("DELETE", SUBSCRIPTION, { status: 200, json: NONE });
    await model.turnOff();
    expect([shown().view, model.holding.get(), port.mine]).toEqual([{ name: "off" }, false, null]);
  });

  it("aRejectedQuestionOfAModelThatHasLearnedNothingLeavesItSoAndItsFirstOpenRunsAsEver", async () => {
    port.mine = { ...SUB };
    port.granted();
    port.fails.set("current", new Error("Error retrieving push subscription."));
    expect([await model.holds(), await model.holds(), model.holding.get(), model.view.get(), port.calls, faults]).toEqual([false, false, null, { name: "off" }, ["current", "current"], []]);
    port.fails.clear();
    b.f.on("GET", PUSH, { status: 200, json: hers("ok") });
    b.f.on("PUT", SUBSCRIPTION, { status: 200, json: hers("ok") });
    await model.open();
    expect([model.view.get().name, model.holding.get(), await model.holds()]).toEqual(["on", true, true]);
  });

  // An open's question is another matter, and stands as the coordinator ruled it on 2026-12-04: a browser whose push manager rejects it
  // there is one where web push cannot be had, the view is `unsupported` from then on, and `holds` asks such a browser nothing more.
  it("anOpensQuestionThatTheBrowserRejectsStillEndsTheOfferAndHoldsAsksNothingAfterIt", async () => {
    port.granted();
    port.fails.set("current", new Error("Error retrieving push subscription."));
    b.f.on("GET", PUSH, { status: 200, json: NONE });
    await model.open();
    expect([model.view.get(), model.holding.get(), port.calls, faults]).toEqual([{ name: "unsupported" }, false, ["current"], []]);
    port.fails.clear();
    port.mine = { ...SUB };
    expect([await model.holds(), port.calls]).toEqual([false, ["current"]]);
  });
});
