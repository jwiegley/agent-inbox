// One pairing's new parts in the app's wiring (the design, 7.3, 9.3 and
// 10.2; S5.3, S5.4 and S12.1): the badge, which is the number the page's
// title carries and no change's count (J250; CC-224), and its clearing at a
// revocation, the bundle hera serves heard from a change and never
// from the cache, what a reload would lose, the history and the router
// review of a session, and web push opened once for a pairing and ended
// with it.
//
// The badge's, the updates' and push's cases stand on the app's fixture
// (test/support/app.ts): an app over a database of its own and the scripted
// hera, with a port of the test's own for each of the browser's four parts
// the app is handed, the service worker, push, the app badge and the reload.
// What a reload would lose, the history and the review stand on the
// session's (test/support/session.ts). No test reaches a network or waits
// for real time.
//
// The cases under the plan's names are the plan's (its Task 22), each with
// the Swift test it carries named beside it; the others are this client's
// own, and the pre-flight rulings' F15 and F17.
//
// Where a case differs from the plan's text, each for the code as it stands:
// - the app's fixture is `setUp`, `makeApp` and `pairedAs` of
//   test/support/app.ts, the session's `bench` and `following` of
//   test/support/session.ts;
// - a model's calls go through the session's answer flow, so hera is the
//   scripted fetch of either fixture;
// - a second sync is the one a page makes when it is shown again.
//
// Every character outside ASCII is written as its escape: the middle dot is
// "\u00B7".
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HIDE_LOOK_MS } from "../../../src/core/app/inboxApp";
import type { AppEnv, InboxApp } from "../../../src/core/app/inboxApp";
import { carried, listedCarried } from "../../../src/core/app/nav";
import { POLL_MS } from "../../../src/core/app/pairingFlow";
import type { ScreenNow } from "../../../src/core/app/session";
import { nothingToLose } from "../../../src/core/app/update";
import type { WorkerPort } from "../../../src/core/app/update";
import type { NewKey } from "../../../src/core/crypto/key";
import { ReloadAsked } from "../../../src/core/health/controls";
import { HISTORY_REACH_MS } from "../../../src/core/history/model";
import { ConditionSheet } from "../../../src/core/item/sheets";
import * as L from "../../../src/core/lines";
import type { BrowserSubscription, PushPort } from "../../../src/core/push";
import { SETTLE_MS } from "../../../src/core/settle";
import { openDb, requested } from "../../../src/core/store/db";
import { decodeHealth } from "../../../src/core/wire/health";
import { fromBase64Url } from "../../../src/core/wire/hex";
import { withheldForm } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import type { Counts } from "../../../src/core/wire/sync";
import { formatWireTime } from "../../../src/core/wire/time";
import { browserBadge } from "../../../src/ports";
import { BUNDLE, makeApp, pairedAs, setUp } from "../../support/app";
import type { AppBench } from "../../support/app";
import { rawMessagesOf } from "../../support/chat";
import { settle } from "../../support/clock";
import { GENERATOR_B64URL, T0, scalarOneKey } from "../../support/keys";
import { fixture, sha256Hex } from "../../support/node";
import { item, itemEvent, refusal, sseOf, syncPage } from "../../support/pages";
import { ORIGIN } from "../../support/scriptedFetch";
import type { Answer } from "../../support/scriptedFetch";
import { CONNECTION, DEVICE, H, HEALTH, POLL, RECORDED, STREAM, accepted, answerOf, answerOfDevice, bench, bodiesTo, change, fetchedPositron, following,
  frame, gate, hold, live, page as pageOf, sample, sentTo, show, wholeOf } from "../../support/session";
import type { Bench } from "../../support/session";

const LA = "America/Los_Angeles";
// The bundle a cache was left with, and the one hera serves now; the page's own is BUNDLE, 64 times `a`.
const CACHED = "b".repeat(64), SERVED = "c".repeat(64);
// The one-time code of vector P1, and hera's answers to its pairing.
const CODE = "day6-mTEWr8OgGabwfPAjg";
const ACCEPTED = { device_id: DEVICE, state: "pending", awaiting: ["terminal"], comparison_code: "734394", gateway: "hera", env: "dev" };
const PENDING: Answer = { status: 403, json: refusal("device_pending", "Confirm the code on hera.") };
const REVOKED: Answer = { status: 403, json: refusal("device_revoked", "This device was revoked.") };
// hera's key for web push, 87 characters of base64url, and a subscription a browser made under it.
const KEY = "B" + "A".repeat(86);
const SUB: BrowserSubscription = { endpoint: "http://127.0.0.1:7446/push/tok", p256dh: "p".repeat(87), auth: "a".repeat(22), serverKey: KEY };
// The body of `GET /v1/push` while the device holds no subscription.
const NO_SUBSCRIPTION: Answer = { status: 200, json: { vapid_public_key: KEY, subscription: null } };
// The page shows the stream's root with nothing over it and no sheet.
const clean: ScreenNow = { route: "stream", overRoot: false, sheetOpen: false };

// The discussion chat of stream-basic, a personal chat, and archive-migrate's, which the cases bring as a Positron chat.
const TALK = "chat:48d63b54-1793914207", ARCHIVE = "chat:e6f7a8b9-1794060000";
// The item of stream-basic that has left the stream: the sample `answered`, answered at 21:40Z.
const ANSWERED = "qna:e1e2e3e4e5e6";
const chatOf = (id: string): string => "/v1/chats/" + id + "/messages";

// The app badge, as a test writes it: every count it was set to, in order.
class Badge {
  readonly sets: number[] = [];

  set(count: number): void {
    this.sets.push(count);
  }
}

// What the root hands the page's title, the tab's icon and the app badge, as src/ui/App.tsx asks it of core: `carried` over
// `listedCarried`, of the session in force's cells, and of the app's counts where none is in force.
function titled(app: InboxApp): { title: string; icon: number } {
  const session = app.session.get();
  const counts = session === null ? app.counts.get() : session.shownCounts.get();
  const listed = session === null ? null : session.stream.view.get().listed, hidden = session === null ? null : session.hiddenListed.get();
  return carried(session !== null, counts, listedCarried(hidden, listed), false);
}

// The root's part for the badge, as src/ui/App.tsx plays it: the number its title carries is told to the app now, and again wherever
// that number or the counts it is drawn by have changed, by a cell of the session in force, by hera's counts where none is, or by the
// session's own coming and going. The root draws once for what changes together, where this tells at each cell. The function returned
// ends the telling.
function rootOver(app: InboxApp): () => void {
  let told: { icon: number; counts: Counts | null } | null = null, ends: (() => void)[] = [];
  const tell = (): void => {
    const session = app.session.get();
    const counts = session === null ? app.counts.get() : session.shownCounts.get(), { icon } = titled(app);
    if (told === null || told.icon !== icon || told.counts !== counts) app.titleCarries(icon);
    told = { icon, counts };
  };
  const follow = (): void => {
    for (const end of ends) end();
    const session = app.session.get();
    ends = session === null ? [] : [session.stream.view.subscribe(tell), session.hiddenListed.subscribe(tell), session.shownCounts.subscribe(tell)];
    tell();
  };
  const unfollow = [app.session.subscribe(follow), app.counts.subscribe(tell)];
  follow();
  return () => {
    for (const end of [...unfollow, ...ends]) end();
  };
}

// The page's side of a service worker that never waits: it counts the looks for an update it was asked for.
class Worker implements WorkerPort {
  updates = 0;

  registered(): boolean {
    return true;
  }

  update(): Promise<void> {
    this.updates += 1;
    return Promise.resolve();
  }

  waiting(): boolean {
    return false;
  }

  activateWaiting(): Promise<void> {
    return Promise.resolve();
  }

  onWaiting(): () => void {
    return () => {};
  }

  onControllerChange(): () => void {
    return () => {};
  }
}

// The browser's side of push, as a test writes it. `calls` is every call the
// app and its model made of it but `permission()` and `closeCards()`, in
// order. `mine` is the browser's own subscription. While `held` is set, an
// `unsubscribe` ends only at `letGo()`; one made while `refuses` is set
// rejects, and the browser keeps its subscription. `closes` counts the
// askings to close the device's cards, each of which rejects, or throws,
// as `closeFails` says.
class Port implements PushPort {
  readonly supported = true;
  readonly ios = false;
  readonly standalone = false;
  readonly calls: string[] = [];
  mine: BrowserSubscription | null = null;
  held = false;
  refuses = false;
  closes = 0;
  closeFails: "rejects" | "throws" | null = null;
  #release: (() => void)[] = [];

  permission(): "default" | "granted" | "denied" {
    return this.mine === null ? "default" : "granted";
  }

  requestPermission(): Promise<"default" | "granted" | "denied"> {
    this.calls.push("requestPermission");
    return Promise.resolve("granted");
  }

  current(): Promise<BrowserSubscription | null> {
    this.calls.push("current");
    return Promise.resolve(this.mine);
  }

  subscribe(serverKey: string): Promise<BrowserSubscription> {
    this.calls.push("subscribe");
    this.mine = { ...SUB, serverKey };
    return Promise.resolve(this.mine);
  }

  closeCards(): Promise<void> {
    this.closes += 1;
    if (this.closeFails === "throws") throw new Error("the browser threw");
    return this.closeFails === "rejects" ? Promise.reject(new Error("the browser refused")) : Promise.resolve();
  }

  unsubscribe(): Promise<void> {
    this.calls.push("unsubscribe");
    if (this.refuses) return Promise.reject(new DOMException("The browser could not end the subscription.", "AbortError"));
    if (!this.held) {
      this.mine = null;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#release.push(() => {
        this.mine = null;
        resolve();
      });
    });
  }

  // Every `unsubscribe` that was held ends.
  async letGo(): Promise<void> {
    for (const release of this.#release.splice(0)) release();
    await settle();
  }
}

// C2.6's counts with `badge` for the badge.
function countsOf(badge: number): unknown {
  return { unread: 2, blocking: 1, rest: 1, badge, check: 0, unreachable: {} };
}

// A `counts` frame of the stream, and a `health` frame.
const countsFrame = (badge: number): string => "event: counts\ndata: " + JSON.stringify(countsOf(badge)) + "\n\n";
const healthFrame = (health: unknown): string => "event: health\ndata: " + JSON.stringify(health) + "\n\n";

// A health whose `web` names `bundle` as the one hera serves.
function serving(bundle: string): unknown {
  return { at: "2026-11-07T22:20:05.000Z", web: { bundle, origin: ORIGIN } };
}

// A page of C2.4 as hera's answer.
function page(p: Parameters<typeof syncPage>[0]): Answer {
  return { status: 200, json: syncPage(p) };
}

// The page a sync is answered with unless a test says otherwise: the sample c17-poll, the head at its seq, and the badge 1.
const ONE_ITEM = (): Answer => page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001 });

// Each answer once, in turn, and the last for every request after it.
function inTurn(...answers: Answer[]): () => Answer {
  let asked = 0;
  return () => {
    const answer = answers[Math.min(asked, answers.length - 1)];
    asked += 1;
    if (answer === undefined) throw new Error("no answer was scripted");
    return answer;
  };
}

// The contracts' test key, as a pairing makes one.
async function testKey(): Promise<NewKey> {
  return { privateKey: await scalarOneKey(), point: GENERATOR_B64URL };
}

// What the store `marks` keeps under `key`.
function marked(db: IDBDatabase, key: string): Promise<unknown> {
  return requested(db.transaction("marks").objectStore("marks").get(key));
}

describe("the app's wiring of one pairing's badge, updates and push", () => {
  let b: AppBench;
  // Every app a test made, to be hidden when the test ends.
  let apps: InboxApp[];

  beforeEach(async () => {
    apps = [];
    b = await setUp();
  });
  afterEach(() => {
    for (const app of apps) app.setVisible(false);
    vi.restoreAllMocks();
  });

  // An app over the bench, with `over` in place of its parts.
  function open(over: Partial<AppEnv> = {}): InboxApp {
    const app = makeApp(b, over);
    apps.push(app);
    return app;
  }

  // An app paired as DEVICE, with `over` in place of its parts, started visible, once its first sync has ended.
  async function started(over: Partial<AppEnv> = {}): Promise<InboxApp> {
    await pairedAs(b, DEVICE, await testKey());
    const app = open(over);
    await app.start(true);
    await settle();
    return app;
  }

  // The page is hidden and shown again, which begins a sync, and what that sync brings has been taken.
  async function shownAgain(app: InboxApp): Promise<void> {
    app.setVisible(false);
    app.setVisible(true);
    await settle();
  }

  describe("SyncEngineTests.swift", () => {
    // The second half of SyncEngineTests.appliesTheFixtureAndSetsTheBadge, on
    // the log of the sample stream-basic, and the badge of
    // SyncEngineContractTests.theLiveLoopAppliesEachFrameAndReportsIt, as
    // J250 changed them (John, 2026-12-20: "it wasn't showing me a badge";
    // CC-224). There the badge was hera's count (C2.6), set at each sync and
    // each frame that carried counts; now it is the number the page's title
    // carries, which the root tells the app (`titleCarries`), and no sync and
    // no frame sets it.
    it("noSyncAndNoFrameSetsTheBadgeAndTheTitlesNumberDoes", async () => {
      const basic = JSON.parse(fixture("stream-basic")) as { events: { seq: number; item: string }[]; counts: unknown };
      b.f.on("GET", "/v1/sync", page({ events: basic.events.map((entry) => itemEvent(entry.seq, entry.item)), next: 1012, head: 1012, counts: basic.counts }));
      const badge = new Badge();
      const app = await started({ badge });
      // hera counts eleven unread and a badge of 6, and neither is set.
      expect([app.syncState.get(), app.counts.get()?.unread, app.counts.get()?.badge, badge.sets]).toEqual([{ name: "live" }, 11, 6, []]);
      b.streams[0]!.push(countsFrame(2));
      await settle();
      b.streams[0]!.push(countsFrame(5));
      await settle();
      // A counts frame that cannot be read, a health frame and an item's event: nothing is set either.
      b.streams[0]!.push("event: counts\ndata: {}\n\n");
      b.streams[0]!.push(healthFrame({ at: "2026-11-07T22:20:20.000Z" }));
      b.streams[0]!.push(sseOf(itemEvent(1013, "prose-yesno", { id: "qna:0a0b0c0d0e0f" })));
      await settle();
      expect([app.counts.get()?.badge, app.health.get()?.at, badge.sets]).toEqual([5, "2026-11-07T22:20:20.000Z", []]);
      // Nor does the next sync's page, whatever count it carries.
      b.f.on("GET", "/v1/sync", page({ next: 1013, head: 1013, counts: countsOf(4) }));
      await shownAgain(app);
      expect([app.counts.get()?.badge, badge.sets]).toEqual([4, []]);
      // The root tells the app the number its title carries, and the badge is set to it, and to 0 where the title carries none.
      const { title, icon } = titled(app);
      app.titleCarries(icon);
      app.titleCarries(0);
      expect([title, badge.sets]).toEqual(["(" + String(icon) + ") Inbox", [icon, 0]]);
    });
  });

  describe("SyncEngineContractTests.swift", () => {
    // SyncEngineContractTests.revocationWipesClearsTheBadgeAndSaysSo, and the badges of SyncEngineRevocationTests' one test. The 1 is the
    // title's number, which the root tells the app (`rootOver`, as src/ui/App.tsx does), the first 0 the wipe's own, and the second the
    // root's, once the page is unpaired and its title carries no number.
    it("revocationClearsTheBadge", async () => {
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      const badge = new Badge();
      const app = await started({ badge });
      expect(badge.sets).toEqual([]);
      rootOver(app);
      expect([titled(app), badge.sets]).toEqual([{ title: "(1) Inbox", icon: 1 }, [1]]);
      // A sync that got no answer says nothing of the count.
      b.f.on("GET", "/v1/sync", { fail: true });
      await shownAgain(app);
      expect([app.syncState.get().name, badge.sets]).toEqual(["backoff", [1]]);
      b.f.on("GET", "/v1/sync", REVOKED);
      await b.clock.advance(1_000);
      expect([app.phase.get(), app.counts.get(), badge.sets]).toEqual(["unpaired", null, [1, 0, 0]]);
    });

    // SyncEngineContractTests.theBadgeIsSetOnceTheSyncIsCaughtUp, changed by
    // the plan, which set the badge at each change that carried counts, so
    // that each page of a catch-up set it; and by J250 (CC-224): the badge is
    // the title's number, which the root tells, so no page of a catch-up sets
    // it, the one that reached head no more than the others.
    it("noPageOfACatchUpSetsTheBadge", async () => {
      b.f.on("GET", "/v1/sync", inTurn(page({ next: 1, head: 3, counts: countsOf(7) }), page({ next: 2, head: 3, counts: countsOf(8) }),
        page({ next: 3, head: 3, counts: countsOf(9) })));
      const badge = new Badge();
      const app = await started({ badge });
      expect([sentTo(b.f, "GET", "/v1/sync").length, app.counts.get()?.badge, badge.sets]).toEqual([3, 9, []]);
    });

    // A browser without the Badging API hands the app no badge: the count is the cell's, which the title carries, and the title's
    // number told to the app sets nothing and throws nothing.
    it("aPageWithoutABadgeGoesOnWithItsCounts", async () => {
      b.f.on("GET", "/v1/sync", inTurn(ONE_ITEM(), REVOKED));
      const app = await started();
      expect([app.syncState.get(), app.counts.get()?.badge]).toEqual([{ name: "live" }, 1]);
      app.titleCarries(titled(app).icon);
      await shownAgain(app);
      expect([app.phase.get(), b.faults]).toEqual(["unpaired", []]);
    });
  });

  // J250 (John, 2026-12-20: "it wasn't showing me a badge"; CC-224). The app badge, the Dock's or a home screen's, is the number the
  // page's title and the tab's icon carry: the rows the Inbox lists, those gathered under an unreachable host's row among them. It is
  // not hera's `badge` (C2.6), the blocking and time-sensitive rows on reachable hosts alone, which it carried until CC-224, and which
  // here counts none of the three rows: a chat and a notice, neither blocking nor time-sensitive, and clio's question, while clio is
  // unreachable. The badge is the browser's own, through the page's port (ports.ts), so a count of 0 clears it.
  describe("the badge is the title's number (J250; CC-224)", () => {
    // The health of the sample stream-basic, the Swift fake's: clio unreachable since 21:02.
    const CLIO_DOWN = (JSON.parse(fixture("stream-basic")) as { health: unknown }).health;
    // A browser's two calls of the Badging API, in order, as `set 3` and `clear`.
    function browser(): { calls: string[]; setAppBadge: (count?: number) => Promise<void>; clearAppBadge: () => Promise<void> } {
      const calls: string[] = [];
      return { calls, setAppBadge: (count) => { calls.push("set " + String(count)); return Promise.resolve(); }, clearAppBadge: () => { calls.push("clear"); return Promise.resolve(); } };
    }

    it("theBadgeCountsAChatANoticeAndTheRowsGatheredUnderAnUnreachableHost", async () => {
      // hera's counts as C2.6 has them: three unread, clio's two among them, and a badge of 0.
      const heras = { unread: 3, blocking: 1, rest: 2, badge: 0, check: 0, unreachable: { clio: 2 } };
      b.f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "chat-discussion"), itemEvent(1002, "clio-notice"), itemEvent(1003, "clio-menu")],
        next: 1003, head: 1003, counts: heras, health: CLIO_DOWN }));
      const bar = browser();
      const app = await started({ badge: browserBadge(bar) });
      const session = app.session.get()!;
      // The rows: the chat, and clio's question and notice, each gathered under clio's row in its section.
      const kinds = (rows: readonly { type: string }[]): string[] => rows.map((row) => row.type);
      const { sections } = session.stream.view.get();
      expect([kinds(sections.questions), kinds(sections.chats), kinds(sections.notices)]).toEqual([["unreachable"], ["item"], ["unreachable"]]);
      // No change of hera's set the badge, and the root's telling sets it to the title's 3, where hera's badge is 0.
      expect([app.counts.get()?.badge, bar.calls]).toEqual([0, []]);
      const end = rootOver(app);
      expect([titled(app), bar.calls]).toEqual([{ title: "(3) Inbox", icon: 3 }, ["set 3"]]);
      // The chat is answered elsewhere: two rows, and the badge follows the title.
      b.streams[0]!.push(sseOf(itemEvent(1004, "chat-discussion", { stream: null, state: "answered" })));
      await settle();
      expect([titled(app), bar.calls]).toEqual([{ title: "(2) Inbox", icon: 2 }, ["set 3", "set 2"]]);
      // clio's notice is marked read, though clio is still out of reach: one row, its question, still gathered under clio's row.
      b.streams[0]!.push(sseOf(itemEvent(1005, "clio-notice", { stream: null, state: "marked_read" })));
      await settle();
      expect([titled(app), kinds(session.stream.view.get().sections.questions), bar.calls]).toEqual([{ title: "(1) Inbox", icon: 1 }, ["unreachable"],
        ["set 3", "set 2", "set 1"]]);
      // And its question leaves: nothing is listed, the title carries no number, and the badge is cleared.
      b.streams[0]!.push(sseOf(itemEvent(1006, "clio-menu", { stream: null, state: "answered" })));
      await settle();
      expect([titled(app), bar.calls]).toEqual([{ title: "Inbox", icon: 0 }, ["set 3", "set 2", "set 1", "clear"]]);
      end();
    });

    // Where no pairing is in force the title carries hera's `badge` (`titleCount`, C2.6) where it carries a number, which only a
    // pairing's end leaves standing: here a database a later build has taken, which ends the pairing in force for good (7.3). The
    // title then reads hera's 5, where it read the list's 1; the badge is cleared, and carries no count of hers.
    it("whereNoPairingIsInForceTheBadgeCarriesNoneThoughTheTitleCarriesHerasCount", async () => {
      b.f.on("GET", "/v1/sync", page({ events: [itemEvent(1001, "c17-poll")], next: 1001, head: 1001, counts: countsOf(5) }));
      const badge = new Badge();
      const app = await started({ badge });
      rootOver(app);
      expect([titled(app), badge.sets]).toEqual([{ title: "(1) Inbox", icon: 1 }, [1]]);
      const later = b.factory.open("inbox", 2);
      await new Promise<void>((resolve, reject) => {
        later.addEventListener("success", () => resolve());
        later.addEventListener("error", () => reject(later.error));
      });
      await settle();
      expect([app.session.get(), titled(app), badge.sets, b.faults]).toEqual([null, { title: "(5) Inbox", icon: 5 }, [1, 0], ["internal"]]);
      later.result.close();
    });

    // What the port throws is told, once, as the page's own `internal` fault, and stops nothing: the next number is set.
    it("whatTheBadgeThrowsIsToldAndStopsNothing", async () => {
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      let refuses = true;
      const set: number[] = [];
      const app = await started({ badge: { set: (count) => { if (refuses) throw new Error("no badge"); set.push(count); } } });
      expect(() => app.titleCarries(1)).not.toThrow();
      expect([b.faults, set]).toEqual([["internal"], []]);
      refuses = false;
      app.titleCarries(2);
      expect([b.faults, set, app.syncState.get()]).toEqual([["internal"], [2], { name: "live" }]);
    });
  });

  describe("updates (9.3; Review Focus 2)", () => {
    it("theGatewaysBundleIsHeardFromAChangeAndNeverFromTheCache", async () => {
      await pairedAs(b, DEVICE, await testKey());
      // The cache as the page's last visit left it: the counts of then, and the health under the bundle hera served then.
      const kept = decodeHealth(parseJson(JSON.stringify(serving(CACHED))));
      await b.cache.applyPage({ items: [], next: 1001, counts: { unread: 7, blocking: 3, rest: 4, badge: 3, check: 0, unreachable: {} }, health: kept, roster: [],
        syncedAt: T0 - 60_000 }, await b.cache.stand());
      let answer: (value: Answer) => void = () => {};
      const held = new Promise<Answer>((resolve) => { answer = resolve; });
      b.f.on("GET", "/v1/sync", () => held);
      const worker = new Worker(), badge = new Badge();
      const app = open({ worker, badge });
      await app.start(true);
      await settle();
      // The cached health is shown, and says nothing of an update: after a reload into a new bundle it still names the old one.
      expect([app.health.get()?.web?.bundle, app.update.state.get(), worker.updates]).toEqual([CACHED, "current", 0]);
      // The cached counts are shown too, and set no badge, as hera's own do not (CC-224): the badge is the title's number.
      expect([app.counts.get()?.badge, badge.sets]).toEqual([3, []]);
      answer(page({ next: 1001, head: 1001, health: serving(SERVED) }));
      await settle();
      expect([app.update.state.get(), worker.updates, badge.sets]).toEqual(["ready", 1, []]);
      // A health frame that names the same bundle has the worker look for nothing again; one that names the page's own makes it current.
      b.streams[0]!.push(healthFrame(serving(SERVED)));
      await settle();
      expect([app.update.state.get(), worker.updates]).toEqual(["ready", 1]);
      b.streams[0]!.push(healthFrame(serving(BUNDLE)));
      await settle();
      expect([app.update.state.get(), worker.updates]).toEqual(["current", 1]);
    });

    // A page without a service worker makes its test when the bundle is first
    // heard (app/update.ts): what it could lose is the session's word over
    // the screen's, and its record is the browser's, in the store `marks`.
    // But no tab reloads by itself while John may have a pointer on it (his
    // ruling of 2026-12-03, before which this tab reloaded as it heard, in
    // front of him): the page that hears while it is shown reads `Update
    // ready`, and reloads as it is hidden.
    it("aTabWithNothingToLoseReloadsOnceItIsHiddenForTheBundleItHeardAndKeepsTheRecord", async () => {
      b.f.on("GET", "/v1/sync", page({ next: 1001, head: 1001, health: serving(SERVED) }));
      let reloads = 0;
      // The page's look at hera's build list, which names the bundle hera serves: a hidden page's way to hear, and the word its own moment follows.
      const served = (): Promise<string | null> => Promise.resolve(SERVED);
      // Loaded in front under his pointer, which rests on the page: the moment after a load, in which a page may still reload by itself, is none.
      const app = await started({ reload: () => { reloads += 1; }, served, pointerRests: () => true });
      expect([app.update.state.get(), reloads, await marked(b.db, "reloaded")]).toEqual(["ready", 0, undefined]);
      app.setVisible(false);
      await b.clock.advance(HIDE_LOOK_MS);
      expect([app.update.state.get(), reloads, await marked(b.db, "reloaded")]).toEqual(["ready", 1, { bundle: SERVED, at: T0 + HIDE_LOOK_MS }]);
      // Another tab of the browser hears the same bundle afterwards: the record says a tab has reloaded for it, hidden or shown.
      let others = 0;
      const other = open({ db: await openDb(b.factory), reload: () => { others += 1; }, served, pointerRests: () => true });
      await other.start(true);
      await settle();
      other.setVisible(false);
      await b.clock.advance(HIDE_LOOK_MS);
      expect([other.update.state.get(), others]).toEqual(["ready", 0]);
    });

    it("aTabThatHoldsADraftOrAFieldsTextStaysAndReadsUpdateReadyWhateverScreenItShows", async () => {
      const served = (): Promise<string | null> => Promise.resolve(SERVED);
      // Another root in front keeps no tab since John's ruling of 2026-12-03, by which a tab reloads only while he
      // cannot have a pointer on it: hidden, it reloads. Until then only the stream's root reloaded by itself.
      b.f.on("GET", "/v1/sync", page({ next: 1001, head: 1001, health: serving(SERVED) }));
      let reloads = 0;
      const elsewhere = await started({ reload: () => { reloads += 1; }, served, pointerRests: () => true, screen: () => ({ route: "history", overRoot: false, sheetOpen: false }) });
      expect([elsewhere.update.state.get(), reloads, await marked(b.db, "reloaded")]).toEqual(["ready", 0, undefined]);
      elsewhere.setVisible(false);
      await b.clock.advance(HIDE_LOOK_MS);
      expect([reloads, await marked(b.db, "reloaded")]).toEqual([1, { bundle: SERVED, at: T0 + HIDE_LOOK_MS }]);

      // A field of that root that holds text, its search, keeps the tab, hidden as it is: the screen says so, and the session takes its word.
      b = await setUp(); reloads = 0;
      b.f.on("GET", "/v1/sync", page({ next: 1001, head: 1001, health: serving(SERVED) }));
      const searching = await started({ reload: () => { reloads += 1; }, served, screen: () => ({ route: "history", overRoot: false, sheetOpen: false, typing: true }) });
      searching.setVisible(false);
      await b.clock.advance(HIDE_LOOK_MS);
      expect([searching.update.state.get(), reloads, await marked(b.db, "reloaded")]).toEqual(["ready", 0, undefined]);

      // The stream's root in front, and a Reply's text in a sheet of the session's: the session says what the screen cannot.
      b = await setUp();
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      const app = await started({ reload: () => { reloads += 1; }, served, pointerRests: () => true });
      app.session.get()!.flow.keepTyping("Rename only", item("c17-poll"), "reply");
      b.streams[0]!.push(healthFrame(serving(SERVED)));
      await settle();
      app.setVisible(false);
      await b.clock.advance(HIDE_LOOK_MS);
      expect([app.update.state.get(), reloads, await marked(b.db, "reloaded")]).toEqual(["ready", 0, undefined]);
    });

    // Review Focus 2: John's own Reload asks first while a Positron draft is held, which is the session's to say.
    it("johnsReloadAsksBeforeItDropsAPositronDraftOfTheSession", async () => {
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      let reloads = 0;
      const app = await started({ reload: () => { reloads += 1; } });
      app.session.get()!.flow.keepTyping("Skip gpu-7", item("c17-positron"), "reply");
      await app.update.reloadAsked();
      expect([app.update.asking.get(), reloads]).toEqual([true, 0]);
      await app.update.confirm();
      expect([app.update.asking.get(), reloads]).toEqual([false, 1]);
      // With no pairing there is no draft to ask about.
      app.setVisible(false);
      b = await setUp();
      const unpaired = open({ reload: () => { reloads += 1; } });
      await unpaired.start(true);
      await unpaired.update.reloadAsked();
      expect([unpaired.phase.get(), unpaired.update.asking.get(), reloads]).toEqual(["unpaired", false, 2]);
    });
  });

  describe("John's own Reload and a personal item's kept letter sheet (9.3; the fix wave's X6)", () => {
    // S4 and S6: the letter chosen on a personal item's letter sheet is in
    // memory alone, so his Reload asks before it drops one, in the reply's
    // own line. The condition typed there is in the store of drafts since
    // the parity pass's Task 30, and by itself asks nothing.
    it("aKeptPersonalLetterMakesJohnsReloadAskTheReplysLine", async () => {
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      let reloads = 0;
      const app = await started({ reload: () => { reloads += 1; } });
      const session = app.session.get()!, steward = item("steward-ready");
      const sheet = new ConditionSheet(session.flow, () => show(steward), session.letters);
      sheet.type("only on the staging lock");
      expect([session.positronDraftHeld(), session.reloadDrops()]).toEqual([false, null]);
      sheet.choose("B");
      expect([session.positronDraftHeld(), session.reloadDrops()]).toEqual([false, "replyBegun"]);
      const asked = new ReloadAsked(app.update, b.clock.now);
      asked.ask();
      await settle();
      expect([app.update.asking.get(), app.update.asked(), asked.drawn(false)?.question, reloads])
        .toEqual([true, "replyBegun", L.reloadDropsReply, 0]);
      // The act waits for its settle time, and then reloads once.
      expect(asked.confirm()).toBe(false);
      await b.clock.advance(SETTLE_MS);
      expect(asked.confirm()).toBe(true);
      await settle();
      expect([app.update.asking.get(), app.update.asked(), reloads]).toEqual([false, null, 1]);
    });
  });

  describe("web push (10.2, C7.10; E4)", () => {
    it("pushIsOpenedOnceAfterTheFirstSyncAndGoesWithThePairing", async () => {
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      b.f.on("GET", "/v1/push", NO_SUBSCRIPTION);
      const port = new Port();
      const app = await started({ pushPort: port });
      expect([port.calls, sentTo(b.f, "GET", "/v1/push").length, app.push.get()?.view.get()]).toEqual([["current"], 1, { name: "off" }]);
      await shownAgain(app);
      expect([sentTo(b.f, "GET", "/v1/sync").length, port.calls, sentTo(b.f, "GET", "/v1/push").length]).toEqual([2, ["current"], 1]);
      b.f.on("GET", "/v1/sync", REVOKED);
      await shownAgain(app);
      expect([app.phase.get(), port.calls.at(-1), port.calls, app.push.get()]).toEqual(["unpaired", "unsubscribe", ["current", "unsubscribe"], null]);
    });

    it("aPageWithoutAPushPortHasNoPushModel", async () => {
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      const app = await started();
      expect([app.phase.get(), app.push.get(), sentTo(b.f, "GET", "/v1/push")]).toEqual(["paired", null, []]);
    });

    // E4, and the pre-flight ruling F17: a pairing hera takes ends whatever
    // subscription the browser still holds, of an earlier pairing, before
    // push is read for the new one, so that push is never on by it.
    it("aPairingHeraTakesEndsTheSubscriptionAnEarlierOneLeftBeforePushIsRead", async () => {
      const generator = fromBase64Url(GENERATOR_B64URL)!;
      const made = async (): Promise<CryptoKeyPair> => ({
        privateKey: await scalarOneKey(),
        publicKey: await crypto.subtle.importKey("raw", generator, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]),
      });
      vi.spyOn(crypto.subtle, "generateKey").mockImplementation(made as unknown as typeof crypto.subtle.generateKey);
      b.f.on("GET", "/v1/sync", PENDING);
      b.f.on("GET", "/v1/push", NO_SUBSCRIPTION);
      b.f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
      const port = new Port();
      port.mine = SUB;
      port.held = true;
      const app = open({ pushPort: port });
      await app.start(true);
      await app.offerCode(CODE);
      void app.pairing.pair();
      await settle();
      expect([app.pairing.step.get().name, app.push.get(), port.calls]).toEqual(["confirm", null, []]);
      // hera takes the device: the page is paired and synced while the browser is still ending the old subscription.
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      await b.clock.advance(POLL_MS);
      expect([app.phase.get(), app.syncState.get(), port.calls, sentTo(b.f, "GET", "/v1/push")]).toEqual(["paired", { name: "live" }, ["unsubscribe"], []]);
      // Only once it has ended is push read, and it finds none: nothing is registered with hera.
      await port.letGo();
      expect([port.calls, sentTo(b.f, "GET", "/v1/push").length, sentTo(b.f, "PUT", "/v1/push/subscription"), app.push.get()?.view.get()])
        .toEqual([["unsubscribe", "current"], 1, [], { name: "off" }]);
    });

    // F17: the subscription is ended where this page's own wipe was made, and
    // nowhere else that a pairing in force ends. A window that meets the
    // revocation after another window's wipe ends none: the first follows the
    // key the database holds, and the second, whose key store cannot be
    // read, makes the wipe itself and finds nothing of its device to wipe.
    it("aWindowThatMeetsARevocationAnotherWindowWipedForEndsNoSubscriptionItself", async () => {
      b.f.on("GET", "/v1/sync", ONE_ITEM());
      b.f.on("GET", "/v1/push", NO_SUBSCRIPTION);
      const first = new Port(), second = new Port(), third = new Port(), badge = new Badge();
      const app = await started({ pushPort: first });
      const follower = open({ db: await openDb(b.factory), pushPort: second });
      // The third window's database refuses every read of the key store alone, once `blind` is set.
      let blind = false;
      const blinded = new Proxy(await openDb(b.factory), {
        get(target, name) {
          if (name === "transaction") {
            return (stores: string | string[], mode?: IDBTransactionMode): IDBTransaction => {
              if (blind && [stores].flat().join() === "key") throw new DOMException("The database refused the transaction.", "UnknownError");
              return target.transaction(stores, mode);
            };
          }
          const value: unknown = Reflect.get(target, name, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const unseeing = open({ db: blinded, pushPort: third, badge });
      await follower.start(true);
      await unseeing.start(true);
      await settle();
      // The badge is the title's number, which this window's root tells (`rootOver`; CC-224).
      rootOver(unseeing);
      expect([first.calls, second.calls, third.calls, badge.sets]).toEqual([["current"], ["current"], ["current"], [1]]);
      b.f.on("GET", "/v1/sync", REVOKED);
      await shownAgain(app);
      expect([app.phase.get(), first.calls]).toEqual(["unpaired", ["current", "unsubscribe"]]);
      await shownAgain(follower);
      expect([follower.phase.get(), second.calls, follower.push.get()]).toEqual(["unpaired", ["current"], null]);
      blind = true;
      await shownAgain(unseeing);
      // Its badge is cleared all the same, the count being the revoked device's: by the wipe, and by its root once its title carries no number.
      expect([unseeing.phase.get(), third.calls, unseeing.push.get(), badge.sets]).toEqual(["unpaired", ["current"], null, [1, 0, 0]]);
      // The device's cards are closed where the subscription is ended, by the window that wiped, and by no other (the fix wave's X8).
      expect([first.closes, second.closes, third.closes]).toEqual([1, 0, 0]);
    });
  });
});

describe("the one door of a pairing's push, and the device's cards at a wipe (10.2, 5.3; the fix wave's X8)", () => {
  let b: AppBench;
  let apps: InboxApp[];

  beforeEach(async () => {
    apps = [];
    b = await setUp();
  });
  afterEach(() => {
    for (const app of apps) app.setVisible(false);
    vi.restoreAllMocks();
  });

  function open(over: Partial<AppEnv> = {}): InboxApp {
    const app = makeApp(b, over);
    apps.push(app);
    return app;
  }

  async function started(over: Partial<AppEnv> = {}): Promise<InboxApp> {
    await pairedAs(b, DEVICE, await testKey());
    const app = open(over);
    await app.start(true);
    await settle();
    return app;
  }

  async function shownAgain(app: InboxApp): Promise<void> {
    app.setVisible(false);
    app.setVisible(true);
    await settle();
  }

  // An unpaired app over `port` brought to the wait of a pairing, which hera takes at the next poll.
  async function pairing(port: Port): Promise<InboxApp> {
    const generator = fromBase64Url(GENERATOR_B64URL)!;
    const made = async (): Promise<CryptoKeyPair> => ({
      privateKey: await scalarOneKey(),
      publicKey: await crypto.subtle.importKey("raw", generator, { name: "ECDSA", namedCurve: "P-256" }, true, ["verify"]),
    });
    vi.spyOn(crypto.subtle, "generateKey").mockImplementation(made as unknown as typeof crypto.subtle.generateKey);
    b.f.on("GET", "/v1/sync", PENDING);
    b.f.on("POST", "/v1/pair", { status: 202, json: ACCEPTED });
    const app = open({ pushPort: port });
    await app.start(true);
    await app.offerCode(CODE);
    void app.pairing.pair();
    await settle();
    expect([app.pairing.step.get().name, app.push.get(), port.calls]).toEqual(["confirm", null, []]);
    b.f.on("GET", "/v1/sync", ONE_ITEM());
    return app;
  }

  // m44: after a revocation's wipe the system still held the revoked
  // device's cards, hera's own words for a personal item. They are closed
  // where the subscription is ended, under the same conditions.
  it("aRevocationsWipeClosesTheDevicesCards", async () => {
    b.f.on("GET", "/v1/sync", ONE_ITEM());
    b.f.on("GET", "/v1/push", NO_SUBSCRIPTION);
    const first = new Port(), second = new Port();
    const app = await started({ pushPort: first });
    const follower = open({ db: await openDb(b.factory), pushPort: second });
    await follower.start(true);
    await settle();
    expect([first.closes, second.closes]).toEqual([0, 0]);
    // A browser that refuses to close them stops nothing of the wipe.
    first.closeFails = "rejects";
    b.f.on("GET", "/v1/sync", REVOKED);
    await shownAgain(app);
    expect([app.phase.get(), first.calls, first.closes]).toEqual(["unpaired", ["current", "unsubscribe"], 1]);
    // The window that meets the revocation after that wipe made none itself: it closes none, as it ends no subscription.
    await shownAgain(follower);
    expect([follower.phase.get(), second.calls, second.closes]).toEqual(["unpaired", ["current"], 0]);
  });

  it("aBrowserThatThrowsAtClosingTheCardsStopsNoWipeAndNoPairing", async () => {
    b.f.on("GET", "/v1/sync", ONE_ITEM());
    b.f.on("GET", "/v1/push", NO_SUBSCRIPTION);
    const port = new Port();
    port.closeFails = "throws";
    const app = await started({ pushPort: port });
    b.f.on("GET", "/v1/sync", REVOKED);
    await shownAgain(app);
    expect([app.phase.get(), port.calls, port.closes]).toEqual(["unpaired", ["current", "unsubscribe"], 1]);
    // A pairing that replaces what the browser held closes the cards too: they were an earlier device's.
    b = await setUp();
    b.f.on("GET", "/v1/push", NO_SUBSCRIPTION);
    const next = new Port();
    next.closeFails = "throws";
    const paired = await pairing(next);
    await b.clock.advance(POLL_MS);
    expect([paired.phase.get(), next.calls, next.closes, paired.push.get()?.view.get()]).toEqual(["paired", ["unsubscribe", "current"], 1, { name: "off" }]);
  });

  // The rule AS BUILT, which push.ts states (`the browser's subscription
  // decides`): a subscription the browser could not end at a new pairing is
  // still the browser's, and the new pairing's first open, made once the
  // refused ending has settled, registers it with hera. The ending is not
  // tried again, and nothing waits for ever on it.
  it("aSubscriptionTheBrowserCouldNotEndIsFollowedAtTheNextOpen", async () => {
    const port = new Port();
    port.mine = SUB;
    port.refuses = true;
    b.f.on("GET", "/v1/push", NO_SUBSCRIPTION);
    b.f.on("PUT", "/v1/push/subscription", { status: 200, json: { vapid_public_key: KEY, subscription: { host: "127.0.0.1",
      endpoint_sha256: sha256Hex(SUB.endpoint), created_at: "2026-11-07T22:20:10.000Z", last_ok_at: null, state: "ok" } } });
    const app = await pairing(port);
    await b.clock.advance(POLL_MS);
    expect([app.phase.get(), app.syncState.get(), port.calls]).toEqual(["paired", { name: "live" }, ["unsubscribe", "current"]]);
    expect([sentTo(b.f, "GET", "/v1/push").length, sentTo(b.f, "PUT", "/v1/push/subscription").length, port.mine, app.push.get()?.view.get()])
      .toEqual([1, 1, SUB, { name: "on", host: "127.0.0.1", state: "ok" }]);
  });

  // m45, and the pre-flight's F17: a pairing's push is read only once every
  // asked-for ending of the browser's subscription is over. Settings opens
  // it through the same door as the first sync does.
  it("settingsOpensPushThroughTheAppsOneDoor", async () => {
    const port = new Port();
    port.mine = SUB;
    port.held = true;
    b.f.on("GET", "/v1/push", NO_SUBSCRIPTION);
    const app = await pairing(port);
    await b.clock.advance(POLL_MS);
    expect([app.phase.get(), port.calls, sentTo(b.f, "GET", "/v1/push")]).toEqual(["paired", ["unsubscribe"], []]);
    // Settings shows while the browser is still ending the earlier subscription: nothing is read of push yet.
    let opened = false;
    void app.openPush().then(() => { opened = true; });
    await settle();
    expect([opened, port.calls, sentTo(b.f, "GET", "/v1/push"), app.push.get()?.busy.get()]).toEqual([false, ["unsubscribe"], [], false]);
    // Once it has ended push is read, and finds none: nothing is registered with hera.
    await port.letGo();
    expect([opened, port.calls.filter((call) => call === "current").length > 0, sentTo(b.f, "PUT", "/v1/push/subscription"), app.push.get()?.view.get()])
      .toEqual([true, true, [], { name: "off" }]);
    // With no pairing there is no push to open, and the door says so by doing nothing.
    b.f.on("GET", "/v1/sync", REVOKED);
    await shownAgain(app);
    const before = port.calls.length;
    await app.openPush();
    expect([app.phase.get(), app.push.get(), port.calls.length]).toEqual(["unpaired", null, before]);
  });
});

describe("what a reload would lose (9.3; Review Focus 2)", () => {
  it("aTabWithAnUnsentAnswerOrADraftHasSomethingToLose", async () => {
    const nothing = { ...clean, holdRunning: false, composerHasText: false, outboxEmpty: true };
    let b = await following();
    const session = b.session;
    expect(await session.loses(clean)).toEqual({ ...clean, holdRunning: false, composerHasText: false, outboxEmpty: true });
    expect(session.positronDraftHeld()).toBe(false);
    // What the page shows is the argument's, whatever it is.
    const onAnItem = { route: "item" as const, overRoot: true, sheetOpen: true };
    expect(await session.loses(onAnItem)).toEqual({ ...onAnItem, holdRunning: false, composerHasText: false, outboxEmpty: true });

    // An answer queued offline is in the outbox, and its line offers Undo for its 2 s; after them the outbox still holds it.
    session.connectionChanged("backoff", CONNECTION);
    expect(await session.flow.answer(show(sample(POLL)), "1", null, "screen")).toEqual({ type: "queued" });
    expect(await session.loses(clean)).toEqual({ ...nothing, holdRunning: true, outboxEmpty: false });
    await b.clock.advance(2_000);
    session.tick(b.clock.now());
    expect([session.flow.strip.get(), await session.loses(clean)]).toEqual([null, { ...nothing, outboxEmpty: false }]);

    // An answer on its way, and then within its hold.
    b = await following();
    const post = gate(b.f, "POST", answerOf(POLL), accepted(H, "answer", POLL));
    const answering = b.session.flow.answer(show(sample(POLL)), "1", null, "screen");
    await settle();
    expect([[...b.session.flow.marks.get().sending], await b.session.loses(clean)]).toEqual([[POLL], { ...nothing, holdRunning: true }]);
    post.open();
    expect((await answering).type).toBe("held");
    expect([b.session.flow.strip.get()?.undoable, await b.session.loses(clean)]).toEqual([true, { ...nothing, holdRunning: true }]);
    // Past the hold the strip offers its Undo no longer, its line standing for the outcome to take its place (John's word of 2026-12-02), and the
    // item is still marked as sending until a sync shows what hera made of it.
    await b.clock.advance(4_000);
    b.session.tick(b.clock.now());
    expect([b.session.flow.strip.get()?.undoable, [...b.session.flow.marks.get().sending], await b.session.loses(clean)]).toEqual([false, [POLL], { ...nothing, holdRunning: true }]);
    const answerId = String(bodiesTo(b.f, answerOf(POLL))[0]!["answer_id"]);
    await b.session.changed(pageOf([sample(POLL, { seq: 1013, rev: 2, state: "answered", stream: null,
      answer: answerOfDevice(answerId, { state: "recorded", code: null, text: RECORDED, at: null }) })],
    { holds: [hold(H, "answer", POLL, "applied")], serverTime: formatWireTime(T0 + 4_000) }));
    expect([[...b.session.flow.marks.get().sending], b.session.flow.strip.get()?.undoable ?? false, await b.session.loses(clean)]).toEqual([[], false, nothing]);

    // A Reply sheet's text kept by the flow, of a personal item and then of a Positron one.
    b.session.flow.keepTyping("Rename only", sample(POLL), "reply");
    expect([await b.session.loses(clean), b.session.positronDraftHeld()]).toEqual([{ ...nothing, composerHasText: true }, false]);
    b.session.flow.keepTyping("", sample(POLL), "reply");
    expect(await b.session.loses(clean)).toEqual(nothing);
    b.session.flow.keepTyping("Skip gpu-7", fetchedPositron(), "reply");
    expect([await b.session.loses(clean), b.session.positronDraftHeld()]).toEqual([{ ...nothing, composerHasText: true }, true]);
    // The purge takes a Positron item's draft, and with it what a reload would have dropped.
    b.session.purge();
    expect([await b.session.loses(clean), b.session.positronDraftHeld()]).toEqual([nothing, false]);
  });

  // The mid-stream ruling M5, and the fix wave's X6. A steward's letter
  // sheet keeps the letter John chose and the condition he typed in memory
  // while the sheet is away, for a personal item and a Positron one alike:
  // a tab that holds one does not reload by itself. Of a personal item's,
  // the condition is in the store of drafts too (the parity pass's Task 30)
  // and the letter in memory alone; of a Positron item's, all of it is
  // memory's. So John's own Reload asks first for what a reload would drop:
  // the Positron draft's question for anything of a Positron item's, the
  // reply's for a letter of a personal item's, and nothing for a personal
  // item's condition alone (`reloadDrops`).
  it("aKeptLetterSheetIsSomethingToLoseAndAPositronItemsIsHeldInMemoryAlone", async () => {
    const b = await following();
    const nothing = { ...clean, holdRunning: false, composerHasText: false, outboxEmpty: true };
    const steward = item("steward-ready"), work = item("steward-nix-ready", { positron: true });
    expect([await b.session.loses(clean), b.session.positronDraftHeld(), b.session.reloadDrops()]).toEqual([nothing, false, null]);
    // A condition typed, and the sheet closed: the screen is gone, the words are the session's.
    const typed = new ConditionSheet(b.session.flow, () => show(steward), b.session.letters);
    typed.type("only on the staging lock");
    expect([await b.session.loses(clean), b.session.positronDraftHeld(), b.session.reloadDrops(), nothingToLose(await b.session.loses(clean))])
      .toEqual([{ ...nothing, composerHasText: true }, false, null, false]);
    typed.type("");
    expect([await b.session.loses(clean), b.session.reloadDrops(), nothingToLose(await b.session.loses(clean))]).toEqual([nothing, null, true]);
    // A letter chosen and no condition is kept too.
    typed.choose("B");
    expect([await b.session.loses(clean), b.session.positronDraftHeld(), b.session.reloadDrops()]).toEqual([{ ...nothing, composerHasText: true }, false, "replyBegun"]);
    // A Positron item's is the Positron draft John's own Reload would drop, and is the question where both are held.
    new ConditionSheet(b.session.flow, () => show(work), b.session.letters).type("after the cache is warm");
    expect([await b.session.loses(clean), b.session.positronDraftHeld(), b.session.reloadDrops()]).toEqual([{ ...nothing, composerHasText: true }, true, "positronDraft"]);
    b.session.letters.forget(steward.id);
    expect([await b.session.loses(clean), b.session.positronDraftHeld(), b.session.reloadDrops()]).toEqual([{ ...nothing, composerHasText: true }, true, "positronDraft"]);
    // The purge takes the Positron item's, and with it what a reload would have dropped.
    b.session.purge();
    expect([await b.session.loses(clean), b.session.positronDraftHeld(), b.session.reloadDrops()]).toEqual([nothing, false, null]);
    // A personal item's alone stays through a purge, and ends with `forget`.
    typed.type("only on the staging lock");
    typed.choose("B");
    b.session.purge();
    expect([b.session.letters.of(steward.id)?.text, b.session.positronDraftHeld(), b.session.reloadDrops()]).toEqual(["only on the staging lock", false, "replyBegun"]);
    b.session.letters.forget(steward.id);
    expect([await b.session.loses(clean), b.session.reloadDrops()]).toEqual([nothing, null]);
  });

  it("aChatsComposerIsSomethingToLoseAndAPositronChatsIsHeldInMemoryAlone", async () => {
    const b = await bench();
    await live(b);
    // The sync brings archive-migrate's chat as a Positron chat, withheld, and the discussion's personal chat.
    const archive = item("chat-handover", { positron: true, seq: 1013 });
    b.f.on("GET", wholeOf(ARCHIVE), { status: 200, json: { item: archive } });
    for (const id of [ARCHIVE, TALK]) b.f.on("GET", chatOf(id), { status: 200, json: { messages: rawMessagesOf(id), more: false } });
    await b.session.changed(pageOf([sample(TALK), withheldForm(archive)]));
    const nothing = { ...clean, holdRunning: false, composerHasText: false, outboxEmpty: true };

    const talk = b.session.openChat(b.session.stored(TALK)!);
    await talk.load();
    expect([await b.session.loses(clean), b.session.positronDraftHeld()]).toEqual([nothing, false]);
    talk.typed("a personal draft about day segments");
    expect([await b.session.loses(clean), b.session.positronDraftHeld()]).toEqual([{ ...nothing, composerHasText: true }, false]);
    talk.typed("");
    expect(await b.session.loses(clean)).toEqual(nothing);

    const positron = b.session.openChat(b.session.stored(ARCHIVE)!);
    await positron.load();
    positron.typed("half a thought about lane seven");
    expect([await b.session.loses(clean), b.session.positronDraftHeld()]).toEqual([{ ...nothing, composerHasText: true }, true]);
    // John's own words for a Positron chat stay in memory through a purge, and are still what a reload would drop.
    b.session.purge();
    expect([positron.view.get().draft, b.session.positronDraftHeld()]).toEqual(["half a thought about lane seven", true]);
    // A chat no screen holds, with no hold pending, has no model, and so no composer.
    b.session.closeChat(ARCHIVE);
    expect([b.session.chatModel(ARCHIVE), await b.session.loses(clean), b.session.positronDraftHeld()]).toEqual([null, nothing, false]);
  });
});

describe("the history and the router review of a pairing (S5.4, S12.1; 7.3)", () => {
  // What `b`'s history shows: each day's title with the ids of its items.
  const days = (b: Bench): [string, string[]][] => b.session.history.view.get().days.map((day) => [day.title, day.items.map((one) => one.id)]);
  // The poll once John's answer took it out of the stream, at 22:20:06Z.
  const answered = (): Item => sample(POLL, { stream: null, state: "answered", seq: 1013, rev: 2,
    reason: { code: "answered", text: "Answered 1 \u00B7 9 s", at: "2026-11-07T22:20:06.000Z" } });
  // One page of the history that holds `items` and has no page after it.
  const historyPage = (items: Item[]): Answer => ({ status: 200, json: { items, next_cursor: null, head: 1013 } });
  // The query of a read of the first page made at `atMs`: what left the stream in the three days before it, 100 at most.
  const firstPage = (atMs: number): string => "since=" + formatWireTime(atMs - HISTORY_REACH_MS) + "&limit=100";

  // InboxAppContractTests.eachChangeTheStoreTakesIsAnUpdateTheHistoryReadsAgainOn, the session's half.
  it("theHistoryHearsWhatLeftTheStreamAndForgetsAtAPurge", async () => {
    const b = await following({ timeZone: LA });
    // The first sync's page brought one item that had left the stream with a reason, the sample `answered`.
    expect(days(b)).toEqual([["Today", [ANSWERED]]]);
    await b.session.changed(frame(answered()));
    // The poll joined, newest first, with no read of hera.
    expect([days(b), sentTo(b.f, "GET", "/v1/history")]).toEqual([[["Today", [POLL, ANSWERED]]], []]);
    // A snapshot that brings it back to the stream takes it out again.
    await b.session.changed(frame(sample(POLL, { seq: 1014, rev: 3 })));
    expect(days(b)).toEqual([["Today", [ANSWERED]]]);
    await b.session.changed(frame({ ...answered(), seq: 1015, rev: 4 }));
    expect(days(b)).toEqual([["Today", [POLL, ANSWERED]]]);
    b.session.purge();
    expect(b.session.history.view.get().days).toEqual([]);
  });

  it("theHistoryIsForgottenWhenThePairingEnds", async () => {
    const b = await following({ timeZone: LA });
    await b.session.changed(frame(answered()));
    b.session.history.typed("ares");
    expect([days(b), b.session.history.view.get().typed]).toEqual([[], "ares"]);
    await b.session.close();
    expect([b.session.history.view.get().days, b.session.history.view.get().typed, b.session.history.view.get().search]).toEqual([[], "", null]);
    // Nothing of a closed session reaches it, and the search that waited is asked for nothing.
    await b.session.changed(frame({ ...answered(), seq: 1015, rev: 4 }));
    await b.clock.advance(60_000);
    expect([b.session.history.view.get().days, sentTo(b.f, "GET", "/v1/history")]).toEqual([[], []]);
  });

  // The history's `offline` is every state of the engine but `live`, its
  // line the session's, and a change that carries a health makes the read a
  // showing owed. Until 2026-12-14 (`theHistoryReadsOnlyWhileHeraIsHeardAndMakesTheOwedReadAtAHealth`)
  // a showing asked nothing while the engine was not live. It asks at once
  // now, whatever the engine is doing (John's word of that day); here that
  // read gets no answer, so it is owed, and is made as the engine turns
  // live (W7's Task 27); that one gets none either, so it is owed again
  // while live, and the health's change makes it.
  it("theHistoryReadsAtAShowingWhateverTheEngineAndMakesTheOwedReadAtAHealth", async () => {
    const b = await bench({ timeZone: LA });
    const at = b.clock.now();
    b.f.on("GET", "/v1/history", { fail: true });
    b.session.setVisible(true);
    await b.session.history.show();
    // Asked at once, before any sync: no answer came, and only then does the line say that there is nothing to show.
    expect([b.session.history.view.get().line, sentTo(b.f, "GET", "/v1/history").map((request) => request.query)]).toEqual([L.nothingToShowWhileUnreachable, [firstPage(at)]]);
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect([sentTo(b.f, "GET", "/v1/history").length, days(b), b.session.history.view.get().line]).toEqual([2, [], b.session.offlineLine()]);
    b.f.on("GET", "/v1/history", historyPage([answered()]));
    // A change with no health composes nothing anew and reads nothing.
    await b.session.changed(change({ counts: null }));
    await settle();
    expect(sentTo(b.f, "GET", "/v1/history")).toHaveLength(2);
    await b.session.changed(pageOf(STREAM));
    await settle();
    expect([sentTo(b.f, "GET", "/v1/history").map((request) => request.query), days(b), b.session.history.view.get().line])
      .toEqual([[firstPage(at), firstPage(at), firstPage(at)], [["Today", [POLL, ANSWERED]]], null]);
    // The footer is the reconciliation of the health last heard.
    expect(b.session.history.view.get().footer).toBe(L.reconciliation(142, 142, 1));
    const later = { ...HEALTH, reconciliation: { ...HEALTH.reconciliation!, discord_pages: 143 } };
    await b.session.changed(change({ health: later }));
    expect(b.session.history.view.get().footer).toBe(L.reconciliation(143, 142, 1));
  });

  // The fix wave's X9 (S5, m4, m18, m41), on the real session. The S5
  // refuter's probe cases A and B, and the kept-and-pushed seat's measure.
  it("theHistorysLineFollowsTheConnectionAtOnce", async () => {
    const b = await following({ timeZone: LA });
    b.f.on("GET", "/v1/history", historyPage([answered()]));
    await b.session.history.show();
    expect([days(b), b.session.history.view.get().line, sentTo(b.f, "GET", "/v1/history").length]).toEqual([[["Today", [POLL, ANSWERED]]], null, 1]);
    const at = b.clock.now();
    // hera is lost: the rows stand under the connection's line, with no clock moved and nothing asked.
    b.session.connectionChanged("backoff", CONNECTION);
    expect([days(b), b.session.history.view.get().line, b.clock.now() - at, sentTo(b.f, "GET", "/v1/history").length])
      .toEqual([[["Today", [POLL, ANSWERED]]], b.session.offlineLine(), 0, 1]);
    expect(b.session.history.view.get().line).toBe("Offline \u00B7 last synced 14:20");
    // A change between two states that are not live publishes nothing anew; and heard again, the line goes at once, with no read.
    const drawn = b.session.history.view.get();
    b.session.connectionChanged("syncing", CONNECTION);
    expect(b.session.history.view.get()).toBe(drawn);
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect([days(b), b.session.history.view.get().line, sentTo(b.f, "GET", "/v1/history").length]).toEqual([[["Today", [POLL, ANSWERED]]], null, 1]);
  });

  it("aHistoryPurgedWhileLiveSaysNothingToShowOnceHeraIsLost", async () => {
    const b = await following({ timeZone: LA });
    b.f.on("GET", "/v1/history", historyPage([answered()]));
    await b.session.history.show();
    // The page is hidden while the engine still reads live, as the app tells the session first: the purge empties the History, with no line.
    b.session.setVisible(false);
    expect([days(b), b.session.history.view.get().line]).toEqual([[], null]);
    // The engine follows, and hera is not heard: the History says so at once.
    b.session.connectionChanged("hidden", CONNECTION);
    expect([days(b), b.session.history.view.get().line]).toEqual([[], L.nothingToShowWhileUnreachable]);
    // Shown again with hera unreachable: hera is asked at once (since 2026-12-14: until then nothing was asked while
    // the engine was not live), no answer comes, and there are no rows under the same line.
    b.f.on("GET", "/v1/history", { fail: true });
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    b.session.connectionChanged("backoff", CONNECTION);
    await settle();
    expect([days(b), b.session.history.view.get().line, sentTo(b.f, "GET", "/v1/history").length]).toEqual([[], L.nothingToShowWhileUnreachable, 2]);
  });

  // Until J208 (John's choice of 2026-12-09, "Never drop it while visible") ten idle minutes emptied a History that was in front, and it
  // was read again at his next input. Now a History on screen stands through any time without input, and follows the minute as before;
  // a page that is hidden empties it, and the read is made when the page is shown again.
  it("tenIdleMinutesLeaveTheHistoryStandingAndAHiddenPageEmptiesItUntilItIsShown", async () => {
    const b = await following({ timeZone: LA });
    b.f.on("GET", "/v1/history", historyPage([answered()]));
    await b.session.history.show();
    const ticks = async (count: number): Promise<void> => {
      for (let tick = 0; tick < count; tick += 1) {
        await b.clock.advance(1_000);
        b.session.tick(b.clock.now());
      }
      await settle();
    };
    // Ten minutes with no key and no pointer, and two more: the History stands as it was shown, and the page may show text.
    const stood = days(b);
    expect(stood.flatMap(([, ids]) => ids)).toContain(POLL);
    await ticks(601);
    expect([b.session.shows.get(), days(b)]).toEqual([true, stood]);
    await ticks(120);
    expect([b.session.shows.get(), days(b)]).toEqual([true, stood]);
    // Hidden: emptied, and nothing is read onto a page that is put away.
    const read = sentTo(b.f, "GET", "/v1/history").length;
    b.session.setVisible(false);
    await settle();
    expect([b.session.shows.get(), days(b), sentTo(b.f, "GET", "/v1/history").length]).toEqual([false, [], read]);
    // Shown again: the owed read is made then, with no minute waited for, and hera's page is back.
    const at = b.clock.now();
    b.session.setVisible(true);
    await settle();
    expect([b.session.shows.get(), days(b), sentTo(b.f, "GET", "/v1/history").length, b.clock.now() - at]).toEqual([true, [["Today", [POLL]]], read + 1, 0]);
  });

  // W7's Task 27, in place of `theOwedReadWaitsForTheStreamsHealthAfterLive`:
  // the read a showing owed is made as the engine turns live, and waits for
  // neither the stream's first `health` frame, which C2.4 does not promise,
  // nor the minute's tick. Until 2026-12-14 a showing made while the engine
  // was syncing owed its read, and this case began with one
  // (`theOwedReadIsMadeWhenTheEngineTurnsLive`, whose first half read: hera is
  // not yet heard, and nothing is read). Such a showing reads at once now
  // (John's word of that day), so nothing is owed as the engine turns live;
  // the read that is owed here is the one a hidden page's purge leaves, and
  // one that got no answer (the case above).
  it("aShowingWhileTheEngineSyncsReadsAtOnceAndTurningLiveReadsOnlyWhatIsOwed", async () => {
    const b = await bench({ timeZone: LA });
    const sent = (): string[] => sentTo(b.f, "GET", "/v1/history").map((request) => request.query);
    const at = b.clock.now();
    b.f.on("GET", "/v1/history", historyPage([answered()]));
    b.session.setVisible(true);
    b.session.connectionChanged("syncing", CONNECTION);
    await b.session.history.show();
    // In a device's first moments, the engine still on its way to hera: her newest rows are read and drawn, under the connection's line.
    expect([b.session.history.view.get().line, sent(), days(b)]).toEqual([b.session.offlineLine(), [firstPage(at)], [["Today", [POLL]]]]);
    // The sync's page, with its health, comes before the engine is live: nothing is owed, and nothing is read.
    await b.session.changed(pageOf(STREAM));
    await settle();
    expect(sent()).toEqual([firstPage(at)]);
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    // Live: the connection's line is gone, with no read, no health frame and no minute waited for.
    expect([b.session.history.view.get().line, sent(), days(b), b.clock.now() - at]).toEqual([null, [firstPage(at)], [["Today", [POLL, ANSWERED]]], 0]);
    // The health frame that follows finds nothing owed, and neither does the engine's next turn to live.
    await b.session.changed(change({ health: HEALTH }));
    b.session.connectionChanged("backoff", CONNECTION);
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect(sent()).toEqual([firstPage(at)]);
    // A page that is hidden reads nothing as the engine turns live: the hide's purge left the read owed, and John's return makes it.
    b.session.setVisible(false);
    b.session.connectionChanged("hidden", CONNECTION);
    b.session.connectionChanged("live", CONNECTION);
    await settle();
    expect([sent(), days(b)]).toEqual([[firstPage(at)], []]);
    b.session.setVisible(true);
    await settle();
    expect([sent(), days(b)]).toEqual([[firstPage(at), firstPage(at)], [["Today", [POLL]]]]);
  });

  // The review of 2026-12-14: a resync brings none of the events between, so what left the stream in them is handed to nobody, and Read,
  // in front, stood as it was until he left it and came back.
  it("aResyncHasTheHistoryInFrontReadHerasFirstPageAgainAtOnce", async () => {
    const b = await following({ timeZone: LA });
    const sent = (): number => sentTo(b.f, "GET", "/v1/history").length;
    b.f.on("GET", "/v1/history", historyPage([]));
    await b.session.history.show();
    expect([days(b), sent()]).toEqual([[["Today", [ANSWERED]]], 1]);
    // The poll was answered while the page was away; the resync's open items say nothing of it, and hera's page does.
    b.f.on("GET", "/v1/history", historyPage([answered()]));
    const at = b.clock.now();
    await b.session.changed(change({ resynced: true }));
    await settle();
    expect([days(b), sent(), b.clock.now() - at]).toEqual([[["Today", [POLL, ANSWERED]]], 2, 0]);
    // With Read not in front nothing is asked at the resync: the read is owed, and the next showing makes it, inside the minute too.
    b.session.history.hide();
    await b.session.changed(change({ resynced: true }));
    await settle();
    expect(sent()).toBe(2);
    await b.session.history.show();
    expect(sent()).toBe(3);
  });

  it("theHistoryIsComposedAnewOnceForEachMinuteOfTheClock", async () => {
    const b = await following();
    await b.session.changed(frame(answered()));
    const refresh = vi.spyOn(b.session.history, "refresh");
    // Advances the clock by `ms`, with John at the page, and ticks at the time it then reads.
    const tickAfter = async (ms: number): Promise<void> => {
      await b.clock.advance(ms);
      b.session.inputNoted();
      b.session.tick(b.clock.now());
    };
    // T0 is 22:20:05Z: the minute turns 55 s on.
    await tickAfter(1_000);
    await tickAfter(53_000);
    expect(refresh).toHaveBeenCalledTimes(0);
    await tickAfter(1_000);
    await tickAfter(1_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    await tickAfter(59_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    // By the clock's own minutes, so that a day's title turns at the first tick after midnight: 00:00Z is 5,995 s after T0.
    expect(days(b)).toEqual([["Today", [POLL, ANSWERED]]]);
    await tickAfter(5_995_000 - 115_000 - 1_000);
    expect(days(b)).toEqual([["Today", [POLL, ANSWERED]]]);
    await tickAfter(1_000);
    expect(days(b)).toEqual([["Yesterday", [POLL, ANSWERED]]]);
  });

  it("theReviewIsReadThroughTheSessionAndForgottenAtAPurgeAndWhenThePairingEnds", async () => {
    const b = await following();
    const router: unknown = JSON.parse(fixture("router"));
    b.f.on("GET", "/v1/router", { status: 200, json: router });
    await b.session.review.load();
    expect(b.session.review.view.get()).toMatchObject({ loaded: true, head: "9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d", approved: "5c7dd70579944159c140abf02bf4e6a3dbaa33d7",
      line: null });
    b.session.purge();
    expect(b.session.review.view.get()).toMatchObject({ loaded: false, commits: [], files: [], head: null });
    // A read that got no answer shows the session's own line for the connection, and hera's refusal hers.
    b.f.on("GET", "/v1/router", { fail: true });
    await b.session.review.load();
    expect(b.session.review.view.get().line).toBe("Offline \u00B7 last synced 22:20");
    b.f.on("GET", "/v1/router", { status: 429, json: refusal("rate_limited", "Too many requests: wait 5 s.") });
    await b.session.review.load();
    expect(b.session.review.view.get().line).toBe("Too many requests: wait 5 s.");
    b.f.on("GET", "/v1/router", { status: 200, json: router });
    await b.session.review.load();
    expect(b.session.review.view.get().loaded).toBe(true);
    await b.session.close();
    expect(b.session.review.view.get()).toMatchObject({ loaded: false, line: null });
  });

  // The pre-flight's entry for this task: the two are forgotten under the session's guard.
  it("aListenerOfTheHistoryOrTheReviewThatThrowsStopsNoPurge", async () => {
    const b = await following();
    await b.session.changed(frame(answered()));
    b.f.on("GET", "/v1/router", { status: 200, json: JSON.parse(fixture("router")) as unknown });
    await b.session.review.load();
    const thrown = new Error("a listener of the page's own");
    b.session.history.view.subscribe(() => {
      throw thrown;
    });
    b.session.review.view.subscribe(() => {
      throw thrown;
    });
    const purges = b.session.purges.get();
    b.session.purge();
    expect([b.session.history.view.get().days, b.session.review.view.get().loaded, b.session.purges.get(), b.faults]).toEqual([[], false, purges + 1, [thrown, thrown]]);
  });
});
