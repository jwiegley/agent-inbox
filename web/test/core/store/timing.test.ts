// The time-per-item log and the full swipe's rule (S5.4, S5.6, S6.12, C1.6;
// the design, 7.3): the clock of each item on screen, the record written at
// its close into the store `timing`, the corrections of full-swipe answers,
// today's answer times, the export, and the 2% rule over the log's records.
//
// A test under a Swift test's name is that test translated, from
// MeasureTests.swift, MeasureContractTests.swift or, for the one on the 30
// days, InboxStoreContractTests.swift; the others are this client's own. The
// Swift's fixture stream is the sample stream-basic; a moment is a number of
// milliseconds where the Swift has a Date or a WireTime, and a span is given
// in milliseconds where the Swift gives seconds; a record's fields are under
// the keys the Swift's export writes; where the Swift hands `closed` a
// FlowResult, a refusal is `refused` true and any other result `refused`
// false. Each test takes a database of its own from a new IDBFactory.
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { todayLine } from "../../../src/core/history/days";
import { fullSwipeTripped } from "../../../src/core/lines";
import type { AnswerPath } from "../../../src/core/net/endpoints";
import { fullSwipeTripLine } from "../../../src/core/settings/rules";
import { committed, openDb, requested } from "../../../src/core/store/db";
import { DEFAULT_SETTINGS } from "../../../src/core/store/settings";
import type { Settings } from "../../../src/core/store/settings";
import { TIMING_MAX_AGE_MS, TIMING_OUTCOMES, TimingLog, UnknownOutcome, readTimingRecord } from "../../../src/core/store/timing";
import type { TimingOutcome, TimingRecord } from "../../../src/core/store/timing";
import { fullSwipeEnabled } from "../../../src/core/stream/fullSwipe";
import { decodeEvent } from "../../../src/core/wire/events";
import { decodeItem } from "../../../src/core/wire/item";
import type { Item } from "../../../src/core/wire/item";
import { parseJson } from "../../../src/core/wire/json";
import { formatWireTime, parseWireTime } from "../../../src/core/wire/time";
import { TestClock } from "../../support/clock";
import { T0 } from "../../support/keys";
import { fixture } from "../../support/node";
import { itemEvent } from "../../support/pages";

// The sample stream-basic's items as a sync serves them, in the order of its
// events: each event's sample with the event's seq as its own and no context
// (Fixtures.streamBasicItems).
const FIXTURES: Item[] = (parseJson(fixture("stream-basic")) as { events: { seq: number; item: string }[] }).events.map((entry) => {
  const event = decodeEvent(parseJson(JSON.stringify(itemEvent(entry.seq, entry.item, { context: null }))));
  if (event.payload.type !== "item") throw new Error("the sample " + entry.item + " did not read as an item");
  return event.payload.item;
});

// Where the clock starts: 2026-11-07T22:20:05Z, which is 14:20:05 on Saturday
// 7 November in Los Angeles, on standard time (UTC-8) since the first of the month.
const ZONE = "America/Los_Angeles";
const EPOCH = 0;
const DAY = 86_400_000;

// The twelve keys of a record, as the export writes them.
const KEYS = ["item_id", "kind", "source", "risk", "opened_at", "active_ms", "max_scroll_percent", "outcome", "key", "path", "full_swipe",
  "corrected"];

let db: IDBDatabase;
let clock: TestClock;
let log: TimingLog;

beforeEach(async () => {
  db = await openDb(new IDBFactory());
  clock = new TestClock();
  log = new TimingLog(db, clock.now);
});

// The item `id` of stream-basic.
function sample(id: string): Item {
  const found = FIXTURES.find((item) => item.id === id);
  if (found === undefined) throw new Error("stream-basic has no item " + id);
  return { ...found };
}

// The id of poll number `n`: `qna:` and `n` in 12 hex.
function pollId(n: number): string {
  return "qna:" + n.toString(16).padStart(12, "0");
}

// ares-pipeline's routine poll, a `menu` item, as number `n`, so that any
// number of items can be told apart. Number 0 is the fixture's own.
function poll(n = 0): Item {
  const item = sample("qna:2b3b5c56de32");
  return n > 0 ? { ...item, id: pollId(n) } : item;
}

function at(utc: string): number {
  const moment = parseWireTime(utc);
  if (moment === null) throw new Error(utc + " is no time of the wire's form");
  return moment;
}

// Sets the clock to `ms`, forward or back.
function setClock(ms: number): Promise<void> {
  return clock.advance(ms - clock.now());
}

// Opens `item`, leaves it open for `ms`, then closes it as answered `key` by `path`: an answer from an item screen.
async function answer(to: TimingLog, item: Item, ms: number, key = "1", path: AnswerPath | null = "screen"): Promise<void> {
  to.opened(item);
  await clock.advance(ms);
  await to.closed(item.id, "answered", key, path);
}

// Opens `item`, leaves it open for `ms`, then closes it with `outcome`, which is no answer.
async function leave(to: TimingLog, item: Item, ms: number, outcome: TimingOutcome = "left"): Promise<void> {
  to.opened(item);
  await clock.advance(ms);
  await to.closed(item.id, outcome, null, null);
}

// The store `timing` as it is kept: every key, and every record.
async function kept(database: IDBDatabase = db): Promise<{ keys: IDBValidKey[]; values: unknown[] }> {
  const store = database.transaction("timing").objectStore("timing");
  const [keys, values]: [IDBValidKey[], unknown[]] = await Promise.all([requested(store.getAllKeys()), requested(store.getAll())]);
  return { keys, values };
}

async function plant(key: IDBValidKey, value: unknown): Promise<void> {
  const tx = db.transaction("timing", "readwrite");
  tx.objectStore("timing").put(value, key);
  await committed(tx);
}

// What `closed` rejected with.
async function refusalOf(closing: Promise<void>): Promise<unknown> {
  return closing.then(() => null, (error: unknown) => error);
}

// `count` records of full-swipe answers, the first `corrected` of them
// corrected, or of answers given at an item screen when `fullSwipe` is false.
function answers(count: number, corrected: number, fullSwipe = true): TimingRecord[] {
  return Array.from({ length: count }, (_, n) => ({
    item_id: pollId(n), kind: "poll", source: "menu", risk: "routine", opened_at: formatWireTime(EPOCH), active_ms: 0,
    max_scroll_percent: 0, outcome: "answered", key: "1", path: fullSwipe ? "swipe" : "screen", full_swipe: fullSwipe,
    corrected: n < corrected,
  }));
}

// The settings with the full swipe as given, and no trip.
function swipe(setting: Settings["full_swipe"]): Settings {
  return { ...DEFAULT_SETTINGS, full_swipe: setting };
}

describe("MeasureTests", () => {
  it("timesWhatIsOnScreenOnly", async () => {
    const item = poll();
    log.opened(item);
    await clock.advance(4_000);
    log.scrolled(item.id, 40);
    log.scrolled(item.id, 25);
    log.paused();
    await clock.advance(60_000);
    log.resumed();
    await clock.advance(5_800);
    await log.closed(item.id, "answered", "1", "screen");
    const [r] = await log.records(EPOCH);
    expect([r?.active_ms, r?.max_scroll_percent, r?.outcome, r?.key]).toEqual([9_800, 40, "answered", "1"]);
    expect(await log.todayAnswerDurationsMs(clock.now(), ZONE)).toEqual([9_800]);
    const exported = JSON.parse(await log.exportJson()) as Record<string, unknown>[];
    expect(Object.keys(exported[0] ?? {}).sort()).toEqual([...KEYS].sort());
  });

  // Its last line, the hold of 3 s, is theSettingsStartAtThreeSecondsAndAutomatic's too (settings.test.ts).
  it("fullSwipeRule", () => {
    expect(fullSwipeEnabled(swipe("automatic"), answers(49, 5))).toBe(true);
    expect(fullSwipeEnabled(swipe("automatic"), answers(50, 1))).toBe(true);
    expect(fullSwipeEnabled(swipe("automatic"), answers(50, 2))).toBe(false);
    expect(fullSwipeEnabled(swipe("off"), [])).toBe(false);
    expect(fullSwipeEnabled(swipe("on"), answers(50, 50))).toBe(true);
    expect(DEFAULT_SETTINGS.hold_seconds).toBe(3);
  });
});

describe("timing what is on screen", () => {
  it("aPauseStopsTheClockOfEveryItemOnScreen", async () => {
    const a = poll(1), b = poll(2);
    log.opened(a);                                  // 0 s
    await clock.advance(1_000);
    log.opened(b);                                  // 1 s
    await clock.advance(2_000);
    log.paused();                                   // 3 s: a has run 3 s, b 2 s
    await clock.advance(60_000);
    log.resumed();                                  // 63 s
    await clock.advance(2_000);
    await log.closed(a.id, "left", null, null);     // 65 s: a ran 3 + 2
    await clock.advance(2_000);
    await log.closed(b.id, "left", null, null);     // 67 s: b ran 2 + 4
    const records = await log.records(EPOCH);
    expect(records.map((r) => r.item_id)).toEqual([a.id, b.id]);
    expect(records.map((r) => r.active_ms)).toEqual([5_000, 6_000]);
  });

  it("pausingAndResumingAreSafeToRepeat", async () => {
    const item = poll();
    log.opened(item);
    await clock.advance(2_000);
    log.resumed();                                  // nothing is paused: no change
    await clock.advance(3_000);
    log.paused();                                   // 5 s so far
    await clock.advance(10_000);
    log.paused();                                   // already paused
    await clock.advance(10_000);
    log.resumed();
    await clock.advance(4_000);
    log.resumed();                                  // already running
    await clock.advance(1_000);
    await log.closed(item.id, "left", null, null);
    expect((await log.records(EPOCH)).map((r) => r.active_ms)).toEqual([10_000]);
  });

  it("aPausedClockCountsNothing", async () => {
    const quick = poll(1), late = poll(2), early = poll(3);
    log.paused();
    await clock.advance(5_000);
    await leave(log, quick, 8_000);
    log.opened(late);
    await clock.advance(30_000);
    log.resumed();
    await clock.advance(7_000);
    log.opened(early);
    await clock.advance(3_000);
    log.paused();
    await clock.advance(20_000);
    await log.closed(early.id, "left", null, null);
    await log.closed(late.id, "left", null, null);
    const byId = new Map((await log.records(EPOCH)).map((r) => [r.item_id, r.active_ms]));
    expect(byId).toEqual(new Map([[quick.id, 0], [late.id, 10_000], [early.id, 3_000]]));
  });

  it("theTimeIsTheNearestMillisecondAndNeverBelowZero", async () => {
    await leave(log, poll(1), 1_234.6);
    await leave(log, poll(2), 1_234.4);
    await leave(log, poll(3), -30_000);
    expect((await log.records(EPOCH)).map((r) => r.active_ms)).toEqual([1_235, 1_234, 0]);
  });

  it("theScrollIsTheDeepestAndStaysFrom0To100", async () => {
    const items = [poll(1), poll(2), poll(3), poll(4)];
    for (const item of items) log.opened(item);
    for (const percent of [10, 70, 30]) log.scrolled(pollId(1), percent);
    log.scrolled(pollId(2), 250);
    log.scrolled(pollId(3), -5);
    for (const item of items) await log.closed(item.id, "left", null, null);
    expect((await log.records(EPOCH)).map((r) => r.max_scroll_percent)).toEqual([70, 100, 0, 0]);
  });

  it("aScrollOfAnItemNotOnScreenIsPassedOver", async () => {
    const item = poll();
    log.scrolled(item.id, 80);
    await leave(log, item, 1_000);
    expect((await log.records(EPOCH)).map((r) => r.max_scroll_percent)).toEqual([0]);
  });

  it("openingAnItemAlreadyOpenChangesNothing", async () => {
    const item = poll();
    log.opened(item);
    await clock.advance(4_000);
    log.scrolled(item.id, 30);
    log.opened(item);
    await clock.advance(3_000);
    await log.closed(item.id, "left", null, null);
    const records = await log.records(EPOCH);
    expect(records.map((r) => [r.active_ms, r.max_scroll_percent])).toEqual([[7_000, 30]]);
  });

  it("closingAnItemNotOnScreenLeavesNoRecord", async () => {
    await log.closed("qna:ffffffffffff", "left", null, null);
    const item = poll();
    log.opened(item);
    await log.closed(item.id, "answered", "1", "screen");
    await log.closed(item.id, "left", null, null);
    expect((await log.records(EPOCH)).map((r) => r.outcome)).toEqual(["answered"]);
  });

  it("anItemOpenedAgainAfterItsCloseGetsItsOwnRecord", async () => {
    const item = poll();
    await leave(log, item, 2_000);
    log.opened(item);
    await clock.advance(3_000);
    log.scrolled(item.id, 50);
    await log.closed(item.id, "answered", "2", "keyboard");
    const records = await log.records(EPOCH);
    expect(records.map((r) => r.outcome)).toEqual(["left", "answered"]);
    expect(records.map((r) => r.active_ms)).toEqual([2_000, 3_000]);
    expect(records.map((r) => r.max_scroll_percent)).toEqual([0, 50]);
  });

  it("eachCloseKeepsItsOutcomeKeyAndPath", async () => {
    await answer(log, poll(1), 1_000, "2", "keyboard");
    await answer(log, poll(2), 1_000, "1", "screen");
    const others: TimingOutcome[] = ["read", "skipped", "left"];
    for (const [n, outcome] of others.entries()) await leave(log, poll(3 + n), 1_000, outcome);
    const records = await log.records(EPOCH);
    expect(records.map((r) => r.outcome)).toEqual(["answered", "answered", "read", "skipped", "left"]);
    expect(records.map((r) => r.key)).toEqual(["2", "1", null, null, null]);
    expect(records.map((r) => r.path)).toEqual(["keyboard", "screen", null, null, null]);
    expect(records.every((r) => !r.full_swipe && !r.corrected)).toBe(true);
  });
});

describe("leaving a screen with a write on its way", () => {
  it("anAnswerFromTheScreenCountsItsTimeOnScreenAloneAndIsLoggedOnceTheFlowHasTakenIt", async () => {
    const item = poll();
    log.opened(item);
    await clock.advance(4_000);
    log.leftScreen(item.id);
    // The answer's call, while the next item is on screen, which a lost listener can draw out to its timeouts.
    await clock.advance(30_000);
    expect(await log.records(EPOCH)).toEqual([]);
    await log.closed(item.id, "answered", "1", "screen", false);
    const [record] = await log.records(EPOCH);
    expect([record?.active_ms, record?.outcome, record?.key, record?.path]).toEqual([4_000, "answered", "1", "screen"]);
    expect(await log.todayAnswerDurationsMs(clock.now(), ZONE)).toEqual([4_000]);
  });

  // The Swift's two refusals, a risky answer while hera cannot be reached and
  // hera's own `item changed`, are one here: `refused` true.
  it("anAnswerTheFlowRefusesIsLoggedAsLeftAndAddsNoAnswerTime", async () => {
    const item = poll();
    log.opened(item);
    await clock.advance(4_000);
    log.leftScreen(item.id);
    await clock.advance(1_000);
    await log.closed(item.id, "answered", "1", "screen", true);
    const [refused] = await log.records(EPOCH);
    expect([refused?.outcome, refused?.key, refused?.path, refused?.active_ms]).toEqual(["left", null, null, 4_000]);
    expect(await log.todayAnswerDurationsMs(clock.now(), ZONE)).toEqual([]);

    // Back in the stream, it is opened again and answered: one answer, timed from its own opening.
    log.opened(item);
    await clock.advance(3_000);
    log.leftScreen(item.id);
    await log.closed(item.id, "answered", "2", "screen", false);
    expect((await log.records(EPOCH)).map((r) => r.outcome)).toEqual(["left", "answered"]);
    expect(await log.todayAnswerDurationsMs(clock.now(), ZONE)).toEqual([3_000]);
  });

  it("theScreensCloseAnItemWithAnOutcomeOfTheList", async () => {
    expect(TIMING_OUTCOMES).toEqual(["answered", "read", "skipped", "left"]);
    for (const [n, refused] of [false, true].entries()) {
      const item = poll(1 + n);
      log.opened(item);
      log.leftScreen(item.id);
      await log.closed(item.id, "answered", "1", "screen", refused);
    }
    log.opened(poll(3));
    await log.closed(pollId(3), "skipped", null, null);
    expect((await log.records(EPOCH)).map((r) => r.outcome)).toEqual(["answered", "left", "skipped"]);
  });

  // The Swift's results held, queued and uncertain are each `refused` false.
  it("everyResultButARefusalKeepsTheOutcomeGiven", async () => {
    for (const n of [0, 1, 2]) {
      const item = poll(1 + n);
      log.opened(item);
      log.leftScreen(item.id);
      await log.closed(item.id, "answered", "1", "screen", false);
    }
    for (const [n, refused] of [false, true].entries()) {
      const item = poll(4 + n);
      log.opened(item);
      log.leftScreen(item.id);
      await log.closed(item.id, "read", null, null, refused);
    }
    const records = await log.records(EPOCH);
    expect(records.map((r) => r.outcome)).toEqual(["answered", "answered", "answered", "read", "left"]);
    expect(records.map((r) => r.path)).toEqual(["screen", "screen", "screen", null, null]);
  });

  it("aClockStoppedOnLeavingTheScreenStaysStoppedThroughABackgroundAndBack", async () => {
    const left = poll(1), next = poll(2);
    log.opened(left);
    log.opened(next);
    await clock.advance(2_000);
    log.leftScreen(left.id);
    await clock.advance(3_000);
    log.paused();
    await clock.advance(60_000);
    log.resumed();
    await clock.advance(5_000);
    await log.closed(left.id, "answered", "1", "screen", false);
    await log.closed(next.id, "skipped", null, null);
    expect((await log.records(EPOCH)).map((r) => r.active_ms)).toEqual([2_000, 10_000]);
  });

  it("anItemOpenedAgainAfterJohnLeftItsScreenRunsOnFromWhereItStopped", async () => {
    const item = poll();
    log.opened(item);
    await clock.advance(2_000);
    log.scrolled(item.id, 40);
    log.leftScreen(item.id);
    await clock.advance(10_000);
    log.opened(item);
    await clock.advance(3_000);
    log.paused();
    log.leftScreen(item.id);
    log.opened(item);
    await clock.advance(60_000);
    log.resumed();
    await clock.advance(1_000);
    await log.closed(item.id, "left", null, null);
    const records = await log.records(EPOCH);
    expect(records.map((r) => [r.active_ms, r.max_scroll_percent])).toEqual([[6_000, 40]]);
  });

  it("aLookAtThePaneBeforeAnAnswerLeavesOneRecord", async () => {
    const item = poll();
    log.opened(item);
    await clock.advance(4_000);
    log.leftScreen(item.id);
    await clock.advance(30_000);
    log.opened(item);
    await clock.advance(2_000);
    log.leftScreen(item.id);
    await log.closed(item.id, "answered", "1", "screen", false);
    const records = await log.records(EPOCH);
    expect(records.map((r) => [r.outcome, r.active_ms])).toEqual([["answered", 6_000]]);
    expect(await log.todayAnswerDurationsMs(clock.now(), ZONE)).toEqual([6_000]);
  });

  it("leavingTheScreenOfAnItemNotOpenChangesNothing", async () => {
    log.leftScreen("qna:ffffffffffff");
    await log.closed("qna:ffffffffffff", "answered", "1", "screen", false);
    await log.closed("qna:ffffffffffff", "answered", "1", "screen", true);
    expect(await log.records(EPOCH)).toEqual([]);
  });

  it("closingAfterAResultRefusesAnOutcomeOutsideTheFourWhateverTheResult", async () => {
    const item = poll(1);
    log.opened(item);
    await clock.advance(2_000);
    log.leftScreen(item.id);
    const misspelt: string = "answerd";
    for (const refused of [false, true]) {
      const error = await refusalOf(log.closed(item.id, misspelt as TimingOutcome, "1", "screen", refused));
      expect(error, String(refused)).toBeInstanceOf(UnknownOutcome);
      expect((error as UnknownOutcome).outcome, String(refused)).toBe("answerd");
    }
    expect(await log.records(EPOCH)).toEqual([]);
    await log.closed(item.id, "answered", "1", "screen", false);
    expect((await log.records(EPOCH)).map((r) => r.active_ms)).toEqual([2_000]);
  });
});

describe("what a record holds", () => {
  it("aRecordTakesTheItemsKindSourceAndRiskLevel", async () => {
    const ids = ["qna:2b3b5c56de32", "qna:4a5b6c7d8e9f", "qna:7d0e4b1c9a2f", "chat:48d63b54-1793914207", "page:0123456789abcdef0123456789abcdef"];
    for (const id of ids) await leave(log, sample(id), 1_000);
    const records = await log.records(EPOCH);
    expect(records.map((r) => r.item_id)).toEqual(ids);
    expect(records.map((r) => r.kind)).toEqual(["poll", "yesno", "poll", "chat", "notice"]);
    expect(records.map((r) => r.source)).toEqual(["menu", "prose-yesno", "menu", "discussion", "page"]);
    expect(records.map((r) => r.risk)).toEqual(["routine", "risky", "protected", "routine", "routine"]);
  });

  // Beside the export, the store itself is read here, key and record: what the page keeps is what must hold no text.
  it("aPositronItemIsLoggedByItsIdAndNeverByItsText", async () => {
    const withheld = sample("qna:7d0e4b1c9a2f");
    const item: Item = {
      ...withheld, withheld: false, asker: { ...withheld.asker, title: "pos-train" }, ask: "Retry the shard on gpu-7?",
      context: "Shard 12 failed twice.",
      options: [{ key: "1", label: "Retry", description: "Run it again", recommended: true, enabled: true, disabled_reason: null }],
      command: { text: "rm -rf /scratch/shard-12", warning: "destructive", clipped: false },
    };
    expect([item.positron, item.ask]).toEqual([true, "Retry the shard on gpu-7?"]);
    log.opened(item);
    await clock.advance(2_000);
    log.scrolled(item.id, 60);
    await log.closed(item.id, "answered", "1", "screen");
    await log.swipeAnswered(item, "1", false);
    const expected: TimingRecord = {
      item_id: item.id, kind: "poll", source: "menu", risk: "protected", opened_at: "2026-11-07T22:20:05.000Z", active_ms: 2_000,
      max_scroll_percent: 60, outcome: "answered", key: "1", path: "screen", full_swipe: false, corrected: false,
    };
    const records = await log.records(EPOCH);
    expect(records.length).toBe(2);
    expect(records[0]).toEqual(expected);
    for (const json of [await log.exportJson(), JSON.stringify(await kept())]) {
      expect(json).toContain("qna:7d0e4b1c9a2f");
      for (const text of ["pos-train", "Retry", "gpu-7", "Shard 12", "Run it again", "rm -rf", "destructive"]) expect(json, text).not.toContain(text);
    }
  });
});

describe("answers given from the list", () => {
  it("aSwipeAnswerIsLoggedWithNoTimeAndWhetherItWasAFullSwipe", async () => {
    const steward = sample("stq:ingest-steward:ingest-2");
    await log.swipeAnswered(poll(), "1", true);
    await clock.advance(5_000);
    await log.swipeAnswered(steward, "A", false);
    const full: TimingRecord = {
      item_id: poll().id, kind: "poll", source: "menu", risk: "routine", opened_at: "2026-11-07T22:20:05.000Z", active_ms: 0,
      max_scroll_percent: 0, outcome: "answered", key: "1", path: "swipe", full_swipe: true, corrected: false,
    };
    const partial: TimingRecord = {
      item_id: steward.id, kind: "poll", source: "steward", risk: "routine", opened_at: "2026-11-07T22:20:10.000Z", active_ms: 0,
      max_scroll_percent: 0, outcome: "answered", key: "A", path: "swipe", full_swipe: false, corrected: false,
    };
    expect(await log.records(EPOCH)).toEqual([full, partial]);
  });
});

describe("corrections", () => {
  // What `corrected` resolves with is this client's own: whether the call marked an answer.
  const flags = async (): Promise<boolean[]> => (await log.records(EPOCH)).map((r) => r.corrected);

  it("aCorrectionMarksTheLatestFullSwipeAnswerOfThatItem", async () => {
    const x = poll(1), y = poll(2);
    await log.swipeAnswered(x, "1", true);
    await clock.advance(5_000);
    await log.swipeAnswered(y, "1", true);
    await clock.advance(5_000);
    expect(await log.corrected(x.id)).toBe(true);
    expect(await flags()).toEqual([true, false]);
    expect(await log.corrected(x.id)).toBe(false);
    expect(await flags()).toEqual([true, false]);
    await clock.advance(5_000);
    await log.swipeAnswered(x, "2", true);
    await clock.advance(5_000);
    expect(await log.corrected(x.id)).toBe(true);
    expect(await flags()).toEqual([true, false, true]);
  });

  it("aCorrectionFindsTheLatestOfTwoFullSwipeAnswers", async () => {
    const item = poll();
    await log.swipeAnswered(item, "1", true);
    await clock.advance(30_000);
    await log.swipeAnswered(item, "2", true);
    await clock.advance(30_000);
    await log.corrected(item.id);
    expect(await flags()).toEqual([false, true]);
  });

  it("aCorrectionTakesTheAnswerWrittenLastWhateverTheClockSays", async () => {
    const item = poll();
    await log.swipeAnswered(item, "1", true);
    await clock.advance(-100_000);
    await log.swipeAnswered(item, "2", true);
    await log.corrected(item.id);
    // The records come by their opening, so the answer given second, which was dated earlier, comes first.
    const records = await log.records(EPOCH);
    expect(records.map((r) => r.key)).toEqual(["2", "1"]);
    expect(records.map((r) => r.corrected)).toEqual([true, false]);
  });

  it("aFullSwipeAnswerIsCorrectedOnlyWithinTenMinutes", async () => {
    const inside = poll(1), outside = poll(2);
    const swiped = clock.now();
    await setClock(swiped - 1);
    await log.swipeAnswered(outside, "1", true);    // 600.001 s before the correction
    await setClock(swiped);
    await log.swipeAnswered(inside, "1", true);     // 600 s before it
    await setClock(swiped + 600_000);
    expect(await log.corrected(outside.id)).toBe(false);
    expect(await log.corrected(inside.id)).toBe(true);
    expect(await flags()).toEqual([false, true]);
  });

  it("onlyAFullSwipeAnswerCanBeCorrected", async () => {
    const partial = poll(1), screen = poll(2), read = poll(3), item = poll(4);
    await log.swipeAnswered(partial, "1", false);
    await clock.advance(1_000);
    await answer(log, screen, 1_000);
    await clock.advance(1_000);
    await leave(log, read, 1_000, "read");
    await clock.advance(1_000);
    await log.swipeAnswered(item, "1", true);
    await clock.advance(1_000);
    await log.swipeAnswered(item, "2", false);
    for (const one of [partial, screen, read, item]) await log.corrected(one.id);
    expect(await flags()).toEqual([false, false, false, true, false]);
  });

  it("aCorrectionToAnItemWithNoFullSwipeAnswerChangesNothing", async () => {
    expect(await log.corrected("qna:ffffffffffff")).toBe(false);
    await log.swipeAnswered(poll(1), "1", true);
    expect(await log.corrected("qna:ffffffffffff")).toBe(false);
    expect(await flags()).toEqual([false]);
  });
});

describe("reading the log", () => {
  it("recordsComeOldestOpenedFirstAndFromSince", async () => {
    const a = poll(1), b = poll(2), c = poll(3);
    log.opened(a);
    await clock.advance(60_000);
    log.opened(b);
    await clock.advance(60_000);
    log.opened(c);
    await clock.advance(5_000);
    for (const item of [b, c, a]) await log.closed(item.id, "left", null, null);
    const all = await log.records(EPOCH);
    expect(all.map((r) => r.item_id)).toEqual([a.id, b.id, c.id]);
    const openedAt = all.map((r) => at(r.opened_at));
    expect(openedAt).toEqual([T0, T0 + 60_000, T0 + 120_000]);
    expect((await log.records(T0 + 60_000)).map((r) => r.item_id)).toEqual([b.id, c.id]);
    expect((await log.records(T0 + 60_001)).map((r) => r.item_id)).toEqual([c.id]);
    expect(await log.records(T0 + 120_001)).toEqual([]);
  });

  it("recordsOpenedAtTheSameMomentComeInTheOrderTheyWereWritten", async () => {
    const first = poll(2), second = poll(1);
    await log.swipeAnswered(first, "1", false);
    await log.swipeAnswered(second, "1", false);
    expect((await log.records(EPOCH)).map((r) => r.item_id)).toEqual([first.id, second.id]);
  });
});

describe("today's answer times", () => {
  it("todayTakesTheAnswersFromTheScreenAndTheKeyboardOnly", async () => {
    await answer(log, poll(1), 3_000);
    await answer(log, poll(2), 5_000, "2", "keyboard");
    await log.swipeAnswered(poll(3), "1", true);
    await log.swipeAnswered(poll(4), "1", false);
    const others: TimingOutcome[] = ["read", "skipped", "left"];
    for (const [n, outcome] of others.entries()) await leave(log, poll(5 + n), 2_000, outcome);
    await answer(log, poll(8), 4_000, "1", null);
    log.opened(poll(9));
    await clock.advance(2_000);
    await log.closed(pollId(9), "read", null, "keyboard");
    expect(await log.todayAnswerDurationsMs(clock.now(), ZONE)).toEqual([3_000, 5_000]);
    const empty = new TimingLog(await openDb(new IDBFactory()), clock.now);
    expect(await empty.todayAnswerDurationsMs(clock.now(), ZONE)).toEqual([]);
  });

  // Los Angeles is on UTC-8: its Saturday 7 November runs from 08:00Z to 08:00Z the next day.
  it("todayIsTheLocalDayBothEndsIncluded", async () => {
    const moments: [string, number][] = [
      ["2026-11-08T07:59:59.999Z", 4],              // the last moment of today
      ["2026-11-07T08:00:00.000Z", 3],              // the first
      ["2026-11-07T07:59:59.999Z", 2],              // the last of yesterday
      ["2026-11-08T08:00:00.000Z", 1],              // the first of tomorrow
    ];
    for (const [n, [utc, ms]] of moments.entries()) {
      await setClock(at(utc));
      await answer(log, poll(n + 1), ms);
    }
    await setClock(at("2026-11-07T22:20:05.000Z"));
    expect(await log.todayAnswerDurationsMs(clock.now(), ZONE)).toEqual([3, 4]);
  });

  // 14:59:59.999Z is 06:59 on the 7th in Los Angeles and 23:59 on the 7th in Tokyo, where `now` is already the 8th.
  it("theTimeZoneDecidesTheDay", async () => {
    await setClock(at("2026-11-07T14:59:59.999Z"));
    await answer(log, poll(1), 1);
    await setClock(at("2026-11-07T21:40:00.000Z"));
    await answer(log, poll(2), 2);
    const now = at("2026-11-07T22:20:05.000Z");
    expect(await log.todayAnswerDurationsMs(now, ZONE)).toEqual([1, 2]);
    expect(await log.todayAnswerDurationsMs(now, "Asia/Tokyo")).toEqual([2]);
  });

  // At every quarter hour of four days and the millisecond before it, a
  // record counts for today exactly when its opening is inside the local
  // day. The days include one of 25 hours, one of 23, and a zone at UTC+5:30.
  // As the Swift does, the history's `todayLine` is asked whether an item
  // that left the stream then counts (history/days.ts); and each day is given
  // here by its two ends besides, written out, which the history's answer
  // must agree with.
  it("todayIsTheDayTheHistoryCounts", async () => {
    const answered = decodeItem(parseJson(fixture("answered")));
    const cases: { zone: string; now: string; hours: number; from: string; to: string }[] = [
      { zone: ZONE, now: "2026-11-07T22:20:05.000Z", hours: 24, from: "2026-11-07T08:00:00.000Z", to: "2026-11-08T08:00:00.000Z" },
      // The clocks go back at 02:00,
      { zone: ZONE, now: "2026-11-01T20:00:00.000Z", hours: 25, from: "2026-11-01T07:00:00.000Z", to: "2026-11-02T08:00:00.000Z" },
      // and forward.
      { zone: ZONE, now: "2026-03-08T20:00:00.000Z", hours: 23, from: "2026-03-08T08:00:00.000Z", to: "2026-03-09T07:00:00.000Z" },
      { zone: "Asia/Kolkata", now: "2026-11-07T22:20:05.000Z", hours: 24, from: "2026-11-07T18:30:00.000Z", to: "2026-11-08T18:30:00.000Z" },
    ];
    for (const one of cases) {
      const now = at(one.now), label = one.zone + " at " + one.now;
      const days = new TimingLog(await openDb(new IDBFactory()), clock.now);
      const firstQuarter = Math.floor(now / 900_000) * 900_000 - 2 * DAY;
      const counted = new Set<number>();
      let recorded = 0;
      for (let step = 0; step <= 4 * 96; step += 1) {
        for (const early of [0, -1]) {
          const moment = firstQuarter + step * 900_000 + early;
          const marker = recorded + 1_000;
          await setClock(moment);
          await answer(days, poll(), marker);
          recorded += 1;
          const left: Item = { ...answered, reason: { code: "answered", text: "answered", at: formatWireTime(moment) } };
          const counts = todayLine([left], [], now, one.zone).startsWith("Today: 1 handled");
          expect(counts, label + ": the history's day at " + formatWireTime(moment)).toBe(moment >= at(one.from) && moment < at(one.to));
          if (counts) counted.add(marker);
        }
      }
      const durations = await days.todayAnswerDurationsMs(now, one.zone);
      expect(new Set(durations), label).toEqual(counted);
      expect(durations.length, label + ": " + String(durations.length) + " of the " + String(recorded) + " moments").toBe(8 * one.hours);
    }
  }, 60_000);
});

describe("the export", () => {
  it("theExportIsTheLast30DaysOldestFirst", async () => {
    const now = clock.now();
    const ages = [31 * DAY, 30 * DAY + 1, 30 * DAY, 29 * DAY, 0];
    for (const [n, age] of ages.entries()) {
      await setClock(now - age);
      await log.swipeAnswered(poll(n + 1), "1", false);
    }
    await setClock(now);
    const objects = JSON.parse(await log.exportJson()) as { item_id: string }[];
    expect(objects.map((object) => object.item_id)).toEqual([pollId(3), pollId(4), pollId(5)]);
    expect((await log.records(EPOCH)).length).toBe(5);
  });

  it("theExportReadsBackAsTheRecordsInWireForm", async () => {
    await answer(log, poll(1), 2_000);
    await leave(log, poll(2), 1_000, "read");
    await log.swipeAnswered(poll(3), "1", true);
    const objects = JSON.parse(await log.exportJson()) as Record<string, unknown>[];
    expect(objects.map((object) => readTimingRecord(object))).toEqual(await log.records(EPOCH));
    expect(objects.map((object) => Object.keys(object).sort())).toEqual([[...KEYS].sort(), [...KEYS].sort(), [...KEYS].sort()]);
    expect([objects[1]?.["key"], objects[1]?.["path"]]).toEqual([null, null]);
    expect([objects[0]?.["opened_at"], objects[0]?.["active_ms"]]).toEqual(["2026-11-07T22:20:05.000Z", 2_000]);
    expect([objects[2]?.["full_swipe"], objects[2]?.["path"]]).toEqual([true, "swipe"]);
  });

  // The Swift plants its older row by SQL; here it is put under a key of the
  // store's own form, the opening's milliseconds and the order written.
  it("aRecordKeptWithoutSomeOfItsKeysReadsWithTheirDefaults", async () => {
    expect(readTimingRecord({})).toEqual({
      item_id: "", kind: "", source: "", risk: "", opened_at: "1970-01-01T00:00:00.000Z", active_ms: 0, max_scroll_percent: 0,
      outcome: "", key: null, path: null, full_swipe: false, corrected: false,
    });
    await log.swipeAnswered(poll(1), "1", true);
    await plant([T0, 2], { item_id: "qna:000000000002", opened_at: "2026-11-07T22:20:05.000Z", full_swipe: true });
    const records = await log.records(EPOCH);
    expect(records.map((r) => r.item_id)).toEqual([pollId(1), "qna:000000000002"]);
    expect([records[1]?.full_swipe, records[1]?.outcome, records[1]?.key, records[1]?.corrected]).toEqual([true, "", null, false]);
    expect(Array.isArray(JSON.parse(await log.exportJson()))).toBe(true);
    expect(fullSwipeEnabled(swipe("automatic"), records)).toBe(true);
  });

  it("closingRefusesAnOutcomeOutsideTheFour", async () => {
    const item = poll(1);
    log.opened(item);
    await clock.advance(2_000);
    for (const outcome of ["answerd", "Answered", "", "answered ", "dropped"]) {
      const error = await refusalOf(log.closed(item.id, outcome as TimingOutcome, "1", "screen"));
      expect(error, outcome).toBeInstanceOf(UnknownOutcome);
      expect((error as UnknownOutcome).outcome, outcome).toBe(outcome);
    }
    expect(await log.records(EPOCH)).toEqual([]);
    await log.closed(item.id, "answered", "1", "screen");
    expect((await log.records(EPOCH)).map((r) => r.active_ms)).toEqual([2_000]);
  });

  it("anEmptyLogExportsAnEmptyArray", async () => {
    expect(await log.exportJson()).toBe("[]");
  });
});

describe("through a store and from many tasks", () => {
  it("recordsOutliveTheLogAndAnItemLeftOpenLeavesNone", async () => {
    const factory = new IDBFactory();
    const first = await openDb(factory);
    const writer = new TimingLog(first, clock.now);
    await answer(writer, poll(1), 4_000);
    await writer.swipeAnswered(poll(2), "1", true);
    await writer.corrected(pollId(2));
    writer.opened(poll(3));
    const written = await writer.records(EPOCH);
    first.close();
    const reopened = new TimingLog(await openDb(factory), clock.now);
    expect(written.map((r) => r.corrected)).toEqual([false, true]);
    expect(await reopened.records(EPOCH)).toEqual(written);
  });

  // Any caller may use the log while another's write is on its way, and no record is lost or doubled.
  it("manyTasksMayUseTheLogAtOnce", async () => {
    const steady = new TimingLog(db, () => 1_794_090_005_000);
    const items = Array.from({ length: 200 }, (_, n) => poll(n + 1));
    await Promise.all(Array.from({ length: 8 }, async (_, worker) => {
      for (const [n, item] of items.slice(worker * 25, (worker + 1) * 25).entries()) {
        steady.opened(item);
        steady.scrolled(item.id, n * 4);
        steady.paused();
        steady.resumed();
        await steady.closed(item.id, "left", null, null);
      }
    }));
    const records = await steady.records(EPOCH);
    expect(records.length).toBe(200);
    expect(new Set(records.map((r) => r.item_id))).toEqual(new Set(items.map((item) => item.id)));
  });

  // InboxStoreContractTests: its lines on the time log's rows, as `prune`. A
  // hold is not kept here, and the alarms are the plan's that builds them.
  it("holdsTimingAndAlarmsGoAfterThirtyDays", async () => {
    await plant([T0 - 30 * DAY, 1], { item_id: "at" });
    await plant([T0 - 30 * DAY - 1, 2], { item_id: "past" });
    expect(TIMING_MAX_AGE_MS).toBe(30 * DAY);
    await log.prune(T0);
    expect((await log.records(EPOCH)).map((r) => r.item_id)).toEqual(["at"]);
    expect((await kept()).keys).toEqual([[T0 - 30 * DAY, 1]]);
  });
});

describe("the store timing as the database sees it", () => {
  it("a record is kept under its opening's milliseconds and the order it was written in", async () => {
    await answer(log, poll(1), 2_000);
    await log.swipeAnswered(poll(2), "1", true);
    await setClock(T0 - 100_000);
    await log.swipeAnswered(poll(3), "1", true);
    const { keys, values } = await kept();
    expect(keys).toEqual([[T0 - 100_000, 3], [T0, 1], [T0 + 2_000, 2]]);
    expect(values.map((value) => Object.keys(value as object))).toEqual([KEYS, KEYS, KEYS]);
    // After a prune the order written goes on from the highest still kept.
    await log.prune(T0 + 2_000 + TIMING_MAX_AGE_MS);
    await log.swipeAnswered(poll(4), "1", true);
    expect((await kept()).keys).toEqual([[T0 - 100_000, 3], [T0 + 2_000, 2]]);
  });

  it("each write is one transaction, over the store timing alone, and timing an item on screen asks nothing of it", async () => {
    const opened = vi.spyOn(db, "transaction");
    const item = poll(1);
    log.opened(item);
    log.scrolled(item.id, 10);
    log.paused();
    log.resumed();
    log.leftScreen(item.id);
    await log.closed("qna:ffffffffffff", "left", null, null);
    expect(opened.mock.calls).toEqual([]);
    await log.closed(item.id, "answered", "1", "screen");
    await log.swipeAnswered(poll(2), "1", true);
    await log.corrected(pollId(2));
    await log.prune(T0);
    expect(opened.mock.calls).toEqual(Array.from({ length: 4 }, () => ["timing", "readwrite"]));
    opened.mockRestore();
  });

  // InboxStoreContractTests.aRowThatCannotBeReadIsSkippedAndCounted's lines
  // on the time log: the rest still reads, and a correction passes it over.
  // The page keeps no count of such records.
  it("a record that cannot be read is skipped", async () => {
    await leave(log, poll(1), 0);
    await leave(log, poll(2), 0);
    await plant([T0, 1], []);
    await plant([T0, 3], { item_id: pollId(1), full_swipe: "yes" });
    await plant("a key no call here wrote", { item_id: pollId(1), full_swipe: true });
    expect((await log.records(EPOCH)).map((r) => r.item_id)).toEqual([pollId(2)]);
    expect(await log.corrected(pollId(1))).toBe(false);
    expect(JSON.parse(await log.exportJson())).toHaveLength(1);
    for (const stored of [null, 7, "{}", [], { active_ms: 1.5 }, { opened_at: "2026-02-30T00:00:00.000Z" }, { key: 1 }, { corrected: 0 }])
      expect(readTimingRecord(stored), JSON.stringify(stored)).toBeNull();
  });

  it("a scroll is kept as a whole percent", async () => {
    const item = poll(1);
    log.opened(item);
    log.scrolled(item.id, 33.7);
    log.scrolled(item.id, Number.NaN);
    await log.closed(item.id, "left", null, null);
    expect((await log.records(EPOCH)).map((r) => r.max_scroll_percent)).toEqual([33]);
  });

  // The pre-flight ruling on a write after a pairing's end. The items on
  // screen then go without a record, as after the native app's wipe.
  it("once ended, the log writes nothing: an item on screen leaves no record, and each write is refused before it asks anything", async () => {
    await log.swipeAnswered(poll(1), "1", true);
    log.opened(poll(2));
    log.end();
    const opened = vi.spyOn(db, "transaction");
    await log.closed(pollId(2), "answered", "1", "screen");
    await expect(log.swipeAnswered(poll(3), "1", true)).rejects.toThrow("ended");
    await expect(log.corrected(pollId(1))).rejects.toThrow("ended");
    await expect(log.prune(T0 + TIMING_MAX_AGE_MS + 1)).rejects.toThrow("ended");
    log.opened(poll(4));
    await expect(log.closed(pollId(4), "left", null, null)).rejects.toThrow("ended");
    expect(opened.mock.calls).toEqual([]);
    opened.mockRestore();
    expect((await log.records(EPOCH)).map((r) => [r.item_id, r.corrected])).toEqual([[pollId(1), false]]);
  });
});

describe("the full-swipe rule", () => {
  // Its last line is the settings' line of a trip, the lines' member; and that
  // member is what Settings' rule gives of a trip kept with its counts (settings/rules.ts).
  it("aRecordedTripKeepsAutomaticOff", () => {
    const tripped: Settings = { ...DEFAULT_SETTINGS, full_swipe: "automatic", full_swipe_tripped_at: formatWireTime(T0) };
    expect(fullSwipeEnabled(tripped, [])).toBe(false);
    expect(fullSwipeEnabled(tripped, answers(50, 0))).toBe(false);
    expect(fullSwipeEnabled(DEFAULT_SETTINGS, [])).toBe(true);
    expect(fullSwipeEnabled(DEFAULT_SETTINGS, answers(50, 2))).toBe(false);
    expect(fullSwipeEnabled({ ...tripped, full_swipe: "on" }, answers(50, 50))).toBe(true);
    expect(fullSwipeEnabled(swipe("off"), [])).toBe(false);
    expect(fullSwipeTripped(2, 60)).toBe("Full swipe turned off: 2 of 60 corrected");
    expect(fullSwipeTripLine({ ...tripped, full_swipe_trip_corrected: 2, full_swipe_trip_answers: 60 })).toBe("Full swipe turned off: 2 of 60 corrected");
  });

  it("automaticJudgesFromFiftyAnswersAndMoreThanTwoPercent", () => {
    const cases: [number, number, boolean][] = [
      [0, 0, true], [1, 1, true], [49, 49, true],
      [50, 0, true], [50, 1, true], [50, 2, false], [50, 50, false],
      [51, 1, true], [51, 2, false],
      [100, 2, true], [100, 3, false],
      [150, 3, true], [150, 4, false],
      [1000, 20, true], [1000, 21, false],
      [1001, 20, true], [1001, 21, false],
    ];
    for (const [count, corrected, enabled] of cases)
      expect(fullSwipeEnabled(swipe("automatic"), answers(count, corrected)), String(corrected) + " of " + String(count)).toBe(enabled);
  });

  it("onlyAnswersByAFullSwipeCountForOrAgainstIt", () => {
    const corrected = answers(200, 200, false);
    const uncorrected = answers(500, 0, false);
    expect(fullSwipeEnabled(swipe("automatic"), [...answers(49, 49), ...corrected])).toBe(true);
    expect(fullSwipeEnabled(swipe("automatic"), [...answers(50, 1), ...corrected])).toBe(true);
    expect(fullSwipeEnabled(swipe("automatic"), [...answers(50, 2), ...uncorrected])).toBe(false);
  });

  it("onAndOffDoNotReadTheLog", () => {
    expect(fullSwipeEnabled(swipe("on"), answers(50, 50))).toBe(true);
    expect(fullSwipeEnabled(swipe("on"), [])).toBe(true);
    expect(fullSwipeEnabled(swipe("off"), answers(100, 0))).toBe(false);
    expect(fullSwipeEnabled(swipe("off"), [])).toBe(false);
  });

  it("theRuleReadsTheLogsOwnRecords", async () => {
    for (let n = 1; n <= 50; n += 1) {
      await log.swipeAnswered(poll(n), "1", true);
      await clock.advance(1_000);
    }
    const enabled = async (): Promise<boolean> => fullSwipeEnabled(swipe("automatic"), await log.records(EPOCH));
    expect(await enabled()).toBe(true);
    await log.corrected(pollId(1));
    expect(await enabled()).toBe(true);
    await log.corrected(pollId(2));
    expect(await enabled()).toBe(false);
  });
});
