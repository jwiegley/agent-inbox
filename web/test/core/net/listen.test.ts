// The stream a hidden page still listens to (J224; src/core/net/listen.ts):
// where it is asked from, what of it is reported and what is passed over,
// which of what it brings is a replay's and which is live, how a stream that
// ends is asked again, the two refusals that end the listening, and its
// stop. It writes nothing and tells nothing but item snapshots: each case
// holds what it reported against what the stream carried.
//
// No test reaches a network: fetch is the scripted stand-in, whose body the
// test writes while the stream is read, and time is the tests' clock.
import { beforeEach, describe, expect, it } from "vitest";
import { GatewayClient } from "../../../src/core/net/client";
import { StreamListener } from "../../../src/core/net/listen";
import { STREAM_IDLE_MS } from "../../../src/core/net/stream";
import type { Item } from "../../../src/core/wire/item";
import { TestClock, settle } from "../../support/clock";
import { GENERATOR_B64URL, scalarOneKey } from "../../support/keys";
import { itemEvent, refusal, sseOf } from "../../support/pages";
import { ORIGIN, ScriptedFetch, StreamScript } from "../../support/scriptedFetch";
import type { Answer } from "../../support/scriptedFetch";

const STREAM = "/v1/stream";
// hera's frames beside the log's events (C2.4): the counts, which follow a stream's replay, and a keepalive comment.
const COUNTS = 'event: counts\ndata: {"unread": 2, "blocking": 1, "rest": 1, "badge": 1, "check": 0, "unreachable": {}}\n\n';
const KEEPALIVE = ": keepalive 2026-11-07T22:20:20.000Z\n\n";
const HEALTH = 'event: health\ndata: {"at":"2026-11-07T22:20:20.000Z"}\n\n';

let f: ScriptedFetch;
let clock: TestClock;
// Each stream hera answered with, in order: each opening gets a body of its own.
let streams: StreamScript[];
// What the listener reported, in order: an item by its id, its seq and whether it was live, and each word of hera heard.
let told: string[];
// The items it handed over, as they came.
let items: Item[];
let listener: StreamListener;
// The cursor the page's cache holds, and how often it was asked for.
let cursor: number;
let cursorAsked: number;

// The queries the stream was asked with, in order.
const asked = (): string[] => f.requests.filter((request) => request.path === STREAM).map((request) => request.query);

// What a listener told as a fault, in order.
let faults: unknown[];

// A listener over the tests' client and clock, with `over` in place of its parts.
function listenerOf(over: { cursor?: () => Promise<number>; onItem?: (item: Item, live: boolean) => void; now?: () => number } = {}): StreamListener {
  const client = new GatewayClient({ fetch: f.fetch, origin: ORIGIN, identity: async () => ({ deviceId: "7c1e2b9a40d3", privateKey: await scalarOneKey(), point: GENERATOR_B64URL }),
    now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  return new StreamListener({
    client, now: over.now ?? clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, sleep: clock.sleep,
    onFault: (error) => void faults.push(error),
    cursor: over.cursor ?? (async () => {
      cursorAsked += 1;
      return cursor;
    }),
    onItem: over.onItem ?? ((item, live) => {
      items.push(item);
      told.push(item.id + " " + String(item.seq) + (live ? " live" : " replay"));
    }),
    onHeard: (live) => void told.push(live ? "heard" : "lost"),
  });
}

beforeEach(() => {
  f = new ScriptedFetch();
  clock = new TestClock();
  streams = [];
  told = [];
  items = [];
  faults = [];
  cursor = 1001;
  cursorAsked = 0;
  f.on("GET", STREAM, (): Answer => {
    const body = new StreamScript();
    streams.push(body);
    return { status: 200, stream: body };
  });
  listener = listenerOf();
});

const POLL = "qna:2b3b5c56de32", YESNO = "qna:4a5b6c7d8e9f";

describe("a hidden page's listener (J224)", () => {
  it("itAsksTheStreamFromTheCachesCursorAndNothingElseOfHera", async () => {
    expect([listener.listening, f.requests]).toEqual([false, []]);
    listener.start();
    await settle();
    expect([listener.listening, cursorAsked, asked(), f.requests.length, told]).toEqual([true, 1, ["after=1001"], 1, []]);
    // Started again while it listens, it goes on as it is.
    listener.start();
    await settle();
    expect([asked(), cursorAsked]).toEqual([["after=1001"], 1]);
    listener.stop();
    await settle();
    expect([listener.listening, streams[0]!.cancelled, clock.pending]).toEqual([false, true, 0]);
  });

  // hera's stream replays what the log holds after the cursor, and then says the counts (C2.4): what comes before them is what a sync
  // would have found, and what comes after is live.
  it("whatComesBeforeAStreamsFirstCountsIsAReplaysAndWhatComesAfterIsLive", async () => {
    listener.start();
    await settle();
    streams[0]!.push(sseOf(itemEvent(1002, "c17-poll")));
    await settle();
    expect(told).toEqual([POLL + " 1002 replay"]);
    streams[0]!.push(COUNTS + HEALTH);
    await settle();
    expect(told).toEqual([POLL + " 1002 replay", "heard"]);
    streams[0]!.push(sseOf(itemEvent(1003, "prose-yesno")) + COUNTS + sseOf(itemEvent(1004, "c17-poll", { stream: null, state: "answered" })));
    await settle();
    expect(told).toEqual([POLL + " 1002 replay", "heard", YESNO + " 1003 live", POLL + " 1004 live"]);
    expect(items.map((item) => [item.id, item.seq, item.stream])).toEqual([[POLL, 1002, "blocking"], [YESNO, 1003, "blocking"], [POLL, 1004, null]]);
    listener.stop();
  });

  it("aStreamWhoseRoundSentNothingIsHeardLiveAtItsKeepalive", async () => {
    listener.start();
    await settle();
    streams[0]!.push(KEEPALIVE);
    await settle();
    streams[0]!.push(sseOf(itemEvent(1002, "c17-poll")) + KEEPALIVE);
    await settle();
    expect(told).toEqual(["heard", POLL + " 1002 live"]);
    listener.stop();
  });

  // Only item snapshots are reported: a chat's message, a hold, a roster event, the health, the fleet's frame, a frame this build does not
  // know and one that cannot be read are passed over, and none ends the stream.
  it("nothingButAnItemSnapshotIsReported", async () => {
    listener.start();
    await settle();
    const message = { seq: 1002, at: "2026-11-07T22:20:05.000Z", type: "message", data: { chat_id: "chat:0a1b2c3d-1794000000", text: "A WORD OF THE CHAT" } };
    const hold = { seq: 1003, at: "2026-11-07T22:20:05.000Z", type: "hold", data: { hold_id: "x" } };
    streams[0]!.push(COUNTS + sseOf(message) + sseOf(hold) + HEALTH + 'event: fleet\ndata: {"fleet_rev": 4, "at": "2026-11-07T22:20:20.000Z"}\n\n'
      + "event: later-kind\ndata: {}\n\n" + "id: 1004\nevent: item\ndata: {\n\n" + sseOf(itemEvent(1005, "prose-yesno")));
    await settle();
    expect([told, items.length, streams[0]!.cancelled]).toEqual([["heard", YESNO + " 1005 live"], 1, false]);
    expect(JSON.stringify(items).includes("A WORD OF THE CHAT")).toBe(false);
    listener.stop();
  });

  // A stream that ends is asked again after the reconnect's delay, from the last event the listener saw, with no sync between: what
  // that stream replays is a replay's again, until its own counts.
  it("aStreamThatEndsIsAskedAgainFromTheLastEventSeenAfterTheDelay", async () => {
    listener.start();
    await settle();
    streams[0]!.push(COUNTS + sseOf(itemEvent(1002, "c17-poll")));
    await settle();
    streams[0]!.end();
    await settle();
    expect([told, asked()]).toEqual([["heard", POLL + " 1002 live", "lost"], ["after=1001"]]);
    await clock.advance(999);
    expect(asked()).toHaveLength(1);
    await clock.advance(1);
    expect(asked()).toEqual(["after=1001", "after=1002"]);
    streams[1]!.push(sseOf(itemEvent(1003, "prose-yesno")) + COUNTS + sseOf(itemEvent(1004, "prose-yesno", { rev: 9 })));
    await settle();
    expect(told.slice(3)).toEqual([YESNO + " 1003 replay", "heard", YESNO + " 1004 live"]);
    // A stream that brings no byte for forty-five seconds is dead, and is asked again; an event the listener saw already is not told twice.
    await clock.advance(STREAM_IDLE_MS);
    await clock.advance(2_000);
    expect(asked()).toEqual(["after=1001", "after=1002", "after=1004"]);
    streams[2]!.push(sseOf(itemEvent(1004, "prose-yesno", { rev: 9 })) + COUNTS);
    await settle();
    expect(told.slice(6)).toEqual(["lost", "heard"]);
    // The cursor is read once, when the listening begins.
    expect([cursorAsked, f.requests.every((request) => request.method === "GET" && request.path === STREAM)]).toEqual([1, true]);
    listener.stop();
    await settle();
    expect(clock.pending).toBe(0);
  });

  it("aRequestThatGetsNoAnswerIsAskedAgainByTheDelaysThatClimb", async () => {
    f.on("GET", STREAM, { fail: true });
    listener.start();
    await settle();
    for (const [wait, count] of [[1_000, 2], [2_000, 3], [4_000, 4], [8_000, 5], [16_000, 6], [30_000, 7], [30_000, 8]] as const) {
      await clock.advance(wait - 1);
      expect(asked(), String(wait)).toHaveLength(count - 1);
      await clock.advance(1);
      expect(asked(), String(wait)).toHaveLength(count);
    }
    expect(told).toEqual([]);
    listener.stop();
    await settle();
    expect(clock.pending).toBe(0);
  });

  // 410: hera's log no longer reaches the cursor, which the engine's resync mends when the page is shown. 403: hera takes the device no
  // longer, which is the engine's to act on then. Either ends the listening, with nothing told, until it is started anew.
  it("aCursorTooOldAndADeviceNoLongerTakenEndTheListeningUntilItIsStartedAnew", async () => {
    for (const refused of [{ status: 410, json: refusal("resync", "Too far behind: reloading.") }, { status: 403, json: refusal("device_revoked", "This device was revoked.") }]) {
      f = new ScriptedFetch();
      f.on("GET", STREAM, refused);
      const one = listenerOf();
      one.start();
      await settle();
      await clock.advance(120_000);
      expect([asked(), told, clock.pending], String(refused.status)).toEqual([["after=1001"], [], 0]);
      // It is over only once it is stopped; started anew, it asks again.
      expect(one.listening).toBe(true);
      one.stop();
      one.start();
      await settle();
      expect(asked()).toHaveLength(2);
      one.stop();
    }
    // Any other refusal is waited out and asked again.
    f = new ScriptedFetch();
    f.on("GET", STREAM, { status: 429, json: refusal("rate_limited", "Too many requests: wait 60 s.") });
    const waiting = listenerOf();
    waiting.start();
    await settle();
    await clock.advance(1_000);
    expect(asked()).toHaveLength(2);
    waiting.stop();
  });

  // The review of 2026-12-15, its finding 6, which stands as built: a 401, a 429 and a 5xx are waited out by the same delays that
  // climb to thirty seconds, and the wait hera names on a 429 is not read. Nothing is told, and nothing but the stream is asked.
  it("a401A429AndA503AreAskedAgainByTheDelaysThatClimbToTheBoundAndTellNothing", async () => {
    for (const refused of [{ status: 401, json: refusal("bad_signature", "The request's signature was not taken.") },
      { status: 429, json: { error: { code: "rate_limited", reason: "Too many requests: wait 60 s.", args: {}, retry_after_s: 60 } } },
      { status: 503, text: "" }]) {
      f = new ScriptedFetch();
      f.on("GET", STREAM, refused);
      const one = listenerOf();
      one.start();
      await settle();
      for (const [wait, count] of [[1_000, 2], [2_000, 3], [4_000, 4], [8_000, 5], [16_000, 6], [30_000, 7], [30_000, 8], [30_000, 9]] as const) {
        await clock.advance(wait - 1);
        expect(asked(), refused.status + " " + wait).toHaveLength(count - 1);
        await clock.advance(1);
        expect(asked(), refused.status + " " + wait).toHaveLength(count);
      }
      expect([told, new Set(asked()), f.requests.every((request) => request.method === "GET" && request.path === STREAM), one.listening], String(refused.status))
        .toEqual([[], new Set(["after=1001"]), true, true]);
      one.stop();
      await settle();
      expect(clock.pending).toBe(0);
    }
  });

  it("stoppedItReportsNothingMoreAndLeavesNoTimer", async () => {
    listener.start();
    await settle();
    streams[0]!.push(COUNTS);
    await settle();
    listener.stop();
    streams[0]!.push(sseOf(itemEvent(1002, "c17-poll")));
    await settle();
    await clock.advance(120_000);
    expect([told, asked(), clock.pending, listener.listening]).toEqual([["heard"], ["after=1001"], 0, false]);
    // Stopped while it waits a delay: the next stream is never asked.
    f.on("GET", STREAM, { fail: true });
    listener.start();
    await settle();
    listener.stop();
    await clock.advance(120_000);
    expect([asked(), clock.pending]).toEqual([["after=1001", "after=1001"], 0]);
  });

  it("aCacheThatCannotBeReadAndAListenerOfItsOwnThatThrowsEndNothingElse", async () => {
    const blind = listenerOf({ cursor: () => Promise.reject(new Error("the store is closed")) });
    blind.start();
    await settle();
    expect(f.requests).toEqual([]);
    blind.stop();
    // Nor is a cache no sync has filled listened from: hera would answer its cursor, 0, with her whole log.
    const fresh = listenerOf({ cursor: async () => 0 });
    fresh.start();
    await settle();
    await clock.advance(120_000);
    expect([f.requests, clock.pending]).toEqual([[], 0]);
    fresh.stop();
    // What the caller's own listener throws is the caller's: the stream is read on.
    let seen = 0;
    const throwing = listenerOf({ onItem: () => {
      seen += 1;
      throw new Error("a listener of the session's");
    } });
    throwing.start();
    await settle();
    streams[0]!.push(COUNTS + sseOf(itemEvent(1002, "c17-poll")) + sseOf(itemEvent(1003, "prose-yesno")));
    await settle();
    expect([seen, streams[0]!.cancelled]).toEqual([2, false]);
    throwing.stop();
    // None of these is a fault of the listening's own, and no refusal, lost stream or stop above was one.
    expect(faults).toEqual([]);
  });

  // The audit of 2026-12-16, finding 5: what the listening itself throws was dropped, and the listener read as listening for the rest
  // of that hiding, so that nothing began it again and nothing said why no row raised. Here the page's clock throws as a stream opens.
  it("whatTheListeningItselfThrowsIsToldOnceAndLeavesTheListenerAbleToStartAgain", async () => {
    let broken: Error | null = new Error("the clock is gone");
    const one = listenerOf({ now: () => {
      if (broken !== null) throw broken;
      return clock.now();
    } });
    one.start();
    expect(one.listening).toBe(true);
    await settle();
    // It is told the error itself, once; it listens no more, asks no second stream and leaves no timer.
    expect([faults, one.listening, asked(), told]).toEqual([[broken], false, ["after=1001"], []]);
    await clock.advance(120_000);
    expect([faults.length, asked(), clock.pending]).toEqual([1, ["after=1001"], 0]);
    // Started again, as at the page's next hiding, it listens anew: from the cache's cursor as it then stands, and what comes is reported.
    broken = null;
    cursor = 1005;
    one.start();
    await settle();
    expect([one.listening, asked(), cursorAsked]).toEqual([true, ["after=1001", "after=1005"], 2]);
    streams[1]!.push(COUNTS + sseOf(itemEvent(1006, "c17-poll")));
    await settle();
    expect([told, faults.length]).toEqual([["heard", POLL + " 1006 live"], 1]);
    one.stop();
    expect(one.listening).toBe(false);
  });

  // A listening that was stopped tells nothing of what it throws on its way out, and takes nothing from the one begun after it.
  it("whatAStoppedListeningThrowsIsToldToNoOneAndEndsNoLaterListening", async () => {
    // The clock throws once, at its next reading after `breaks` is set.
    let breaks = false, threw = 0;
    const one = listenerOf({ now: () => {
      if (breaks) {
        breaks = false;
        threw += 1;
        throw new Error("the clock is gone");
      }
      return clock.now();
    } });
    one.start();
    await settle();
    streams[0]!.push(COUNTS);
    await settle();
    // Stopped and begun again at once: the first stream's end reads the clock, which throws, after the second listening has begun.
    breaks = true;
    one.stop();
    one.start();
    await settle();
    expect([threw, faults, one.listening, asked()]).toEqual([1, [], true, ["after=1001", "after=1001"]]);
    streams[1]!.push(COUNTS + sseOf(itemEvent(1002, "c17-poll")));
    await settle();
    expect(told).toEqual(["heard", "heard", POLL + " 1002 live"]);
    one.stop();
  });
});
