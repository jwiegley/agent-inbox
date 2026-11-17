// The device's log of time per item and scroll depth (S6.12, S16.1; the
// design, 7.3), which replaces the design's estimates with measurements,
// gives the history's median (S5.4) and counts the corrected full-swipe
// answers (S5.6).
//
// An item John opens is timed in memory, and its record is written to the
// store `timing` when he closes it; one still open when the page goes leaves
// no record. The time counts only while the page is in front: `paused` and
// `resumed` bracket the rest. An item whose screen John leaves with a write
// still on its way stops its clock there (`leftScreen`), and its record
// waits for the write's outcome (`closed`); one under a screen opened over
// it stops its clock the same way until its own screen shows again
// (`opened`).
//
// A record holds ids, words of the contracts' lists and numbers, and no text
// of the item, so a Positron item is logged like any other (S13.13, C1.6).
// It is kept with its twelve fields under the keys the export gives them,
// under the store's key [the opening's milliseconds, the order written]: so
// the records read oldest opened first, and those of one moment in the order
// they were written. The order written is one more than the highest the
// store holds, read in the write's own transaction, so it is one order for
// every tab of the browser (7.8). A record is kept for 30 days (`prune`).
//
// Every write is one `readwrite` transaction, done when it completes. Once
// the pairing the log was kept for has ended (`end`), the items on screen go
// without a record and a write is refused before it asks anything of the
// database: a pairing's commit and a revocation empty the store, and a
// record of the old pairing must not land among the new one's.
import type { AnswerPath } from "../net/endpoints";
import type { Item } from "../wire/item";
import { formatWireTime, parseWireTime } from "../wire/time";
import { committed, requested } from "./db";

// What John did with an item, as the log records it (S6.12).
// - answered: he answered it; the only outcome today's times and a correction read.
// - read: he marked it read, or as noise.
// - skipped: he skipped it for the rest of the pass.
// - left: he moved away from it without any of those.
export type TimingOutcome = "answered" | "read" | "skipped" | "left";

// The four, the only outcomes a record takes.
export const TIMING_OUTCOMES: readonly TimingOutcome[] = Object.freeze(["answered", "read", "skipped", "left"]);

// How long a record is kept after its item was opened, and how far back the export reaches.
export const TIMING_MAX_AGE_MS = 30 * 86_400_000;

// How long after a full-swipe answer a correction still counts: 10 minutes (S5.6).
const CORRECTION_WINDOW_MS = 600_000;

// No local day is longer than 25 hours, so today began less than this long ago.
const TWO_DAYS_MS = 2 * 86_400_000;

// What the device logged of one item: what it was, how long John spent on it
// with the page in front, how far he read, and what he did with it.
export interface TimingRecord {
  item_id: string;
  // The item's `kind`, `source` and `risk.level`, as the gateway gave them.
  kind: string;
  source: string;
  risk: string;
  // When John opened the item, as a timestamp of the wire's form. For an
  // answer given by a swipe, which opens nothing, when he swiped.
  opened_at: string;
  // Milliseconds the item was on screen with the page in front.
  active_ms: number;
  // The deepest scroll of the item's context, from 0 to 100.
  max_scroll_percent: number;
  // What John did: one of TIMING_OUTCOMES.
  outcome: string;
  // The option key of an answer, else null.
  key: string | null;
  // How an answer was given, an AnswerPath, else null.
  path: string | null;
  // True for an answer given by a full swipe from the list.
  full_swipe: boolean;
  // True for a full-swipe answer John corrected afterwards (`corrected`).
  corrected: boolean;
}

// `closed` was given an outcome outside TIMING_OUTCOMES.
export class UnknownOutcome extends Error {
  readonly outcome: string;

  constructor(outcome: string) {
    super("no outcome of the time log: " + outcome);
    this.name = "UnknownOutcome";
    this.outcome = outcome;
  }
}

// The store.
const STORE = "timing";

// The two ways to answer from an item that is on screen, which are the ones with a time to measure, and the third.
const ON_SCREEN: readonly AnswerPath[] = ["screen", "keyboard"];
const SWIPE: AnswerPath = "swipe";

// What the log keeps of an item from its opening to its close: its id, kind,
// source and risk level, and numbers, never the item itself (C1.6). An answer
// by a swipe is made into a record the same way, from an opening that never ran.
interface Opening {
  readonly item_id: string;
  readonly kind: string;
  readonly source: string;
  readonly risk: string;
  // The nearest millisecond to the clock's reading at the opening.
  readonly opened_ms: number;
  // The milliseconds counted up to the last stop.
  active_ms: number;
  // When the interval now running began; null while the page is out of front, and while John is off the item's screen.
  running_since: number | null;
  max_scroll_percent: number;
  // Whether John has left the item's screen with the item still open: its
  // clock stays stopped, through a pause and a resume, until the item is
  // closed or opened again.
  off_screen: boolean;
}

// An opening of `item` at `at`, running unless `running` is false.
function openingOf(item: Item, at: number, running: boolean): Opening {
  return {
    item_id: item.id, kind: item.kind, source: item.source, risk: item.risk.level, opened_ms: Math.round(at), active_ms: 0,
    running_since: running ? at : null, max_scroll_percent: 0, off_screen: false,
  };
}

// Counts the interval that began at `running_since` up to `end`, and stops
// the clock: the nearest whole millisecond, and 0 for a clock set back.
function stop(opening: Opening, end: number): void {
  if (opening.running_since === null) return;
  opening.active_ms += Math.max(0, Math.round(end - opening.running_since));
  opening.running_since = null;
}

// The record of the opening as it stands, with what John did: stop the clock first.
function recordOf(opening: Opening, outcome: TimingOutcome, key: string | null, path: AnswerPath | null, fullSwipe: boolean): TimingRecord {
  return {
    item_id: opening.item_id, kind: opening.kind, source: opening.source, risk: opening.risk, opened_at: formatWireTime(opening.opened_ms),
    active_ms: opening.active_ms, max_scroll_percent: opening.max_scroll_percent, outcome, key, path, full_swipe: fullSwipe, corrected: false,
  };
}

// The record that a kept value spells, or null for one that cannot be read.
// A key that is missing, or kept as null, takes its default, as in a record
// kept by a build before that field was added: no text, 0, false, the epoch
// for `opened_at`, null for `key` and `path`. A key kept with a value of
// another kind, a time that is none or a number that is not whole, makes the
// record one that cannot be read, and so does anything that is no record.
export function readTimingRecord(stored: unknown): TimingRecord | null {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return null;
  const kept: { [K in keyof TimingRecord]?: unknown } = stored;
  // The value under the record's own key, with null for a key that is missing.
  const own = (key: keyof TimingRecord): unknown => (Object.hasOwn(kept, key) ? kept[key] ?? null : null);
  // Each reader gives undefined for a value it cannot read; `text` gives null for a key that is missing.
  const text = (key: keyof TimingRecord): string | null | undefined => {
    const value = own(key);
    return value === null || typeof value === "string" ? value : undefined;
  };
  const whole = (key: keyof TimingRecord): number | undefined => {
    const value = own(key) ?? 0;
    return typeof value === "number" && Number.isSafeInteger(value) ? value : undefined;
  };
  const flag = (key: keyof TimingRecord): boolean | undefined => {
    const value = own(key) ?? false;
    return typeof value === "boolean" ? value : undefined;
  };

  const itemId = text("item_id"), kind = text("kind"), source = text("source"), risk = text("risk"), outcome = text("outcome");
  const openedAt = text("opened_at"), key = text("key"), path = text("path");
  const activeMs = whole("active_ms"), maxScrollPercent = whole("max_scroll_percent");
  const fullSwipe = flag("full_swipe"), corrected = flag("corrected");
  if (itemId === undefined || kind === undefined || source === undefined || risk === undefined || outcome === undefined) return null;
  if (openedAt === undefined || (openedAt !== null && parseWireTime(openedAt) === null) || key === undefined || path === undefined) return null;
  if (activeMs === undefined || maxScrollPercent === undefined || fullSwipe === undefined || corrected === undefined) return null;
  return {
    item_id: itemId ?? "", kind: kind ?? "", source: source ?? "", risk: risk ?? "", opened_at: openedAt ?? formatWireTime(0),
    active_ms: activeMs, max_scroll_percent: maxScrollPercent, outcome: outcome ?? "", key, path, full_swipe: fullSwipe, corrected,
  };
}

// A key of the store as the log writes it: the opening's milliseconds, then the order written.
type TimingKey = [opened: number, written: number];

function isTimingKey(key: unknown): key is TimingKey {
  return Array.isArray(key) && key.length === 2 && typeof key[0] === "number" && typeof key[1] === "number";
}

// One past the highest order written among the keys.
function nextWritten(keys: readonly IDBValidKey[]): number {
  let highest = 0;
  for (const key of keys) if (isTimingKey(key) && key[1] > highest) highest = key[1];
  return highest + 1;
}

// The day of the Gregorian calendar that a moment is in, in a time zone,
// whatever calendar and locale the browser is set to: a text that two
// moments share exactly when they are in one local day.
function dayIn(timeZone: string): (millis: number) => string {
  const format = new Intl.DateTimeFormat("en-GB", { timeZone, calendar: "gregory", year: "numeric", month: "2-digit", day: "2-digit" });
  return (millis) => format.format(millis);
}

export class TimingLog {
  readonly #db: IDBDatabase;
  readonly #now: () => number;
  // The items on screen, by id.
  readonly #openings = new Map<string, Opening>();
  // True between `paused` and `resumed`: the page is out of front.
  #paused = false;
  #ended = false;

  // `now` is the page's clock, in milliseconds since the epoch.
  constructor(db: IDBDatabase, now: () => number) {
    this.#db = db;
    this.#now = now;
  }

  // The pairing this log was kept for has ended: every item on screen is
  // dropped without a record, so that one open then writes nothing when its
  // screen closes, and no write is made from here on.
  end(): void {
    this.#ended = true;
    this.#openings.clear();
  }

  // Starts timing `item`, which John has opened. Opening an item already open
  // changes nothing, so a view that appears twice is one opening, unless John
  // has left its screen (`leftScreen`): it is on screen again, and its clock
  // runs on from where it stopped. The item itself is not kept, only its id,
  // kind, source and risk level.
  opened(item: Item): void {
    const opening = this.#openings.get(item.id);
    if (opening === undefined) {
      this.#openings.set(item.id, openingOf(item, this.#now(), !this.#paused));
      return;
    }
    if (!opening.off_screen) return;
    opening.off_screen = false;
    opening.running_since = this.#paused ? null : this.#now();
  }

  // Stops the clock of the item, whose screen John has left with the item
  // still open: with a write whose outcome is not yet known, as when he
  // answers on the item screen and the next item comes in at once (S6.5), or
  // under a screen opened over it, such as its pane. The time it was on
  // screen stays as it is, through a pause and a resume, until the item is
  // opened again, when its clock runs on, or closed. An item that is not open
  // is passed over.
  leftScreen(itemId: string): void {
    const opening = this.#openings.get(itemId);
    if (opening === undefined) return;
    stop(opening, this.#now());
    opening.off_screen = true;
  }

  // Notes that John has scrolled the item's context to `percent`, which is
  // kept, as a whole percent, only when it is deeper than any before: from
  // the 0 an opening starts at to at most 100, so a bounce past either end is
  // no more than the end. An item that is not open is passed over.
  scrolled(itemId: string, percent: number): void {
    const opening = this.#openings.get(itemId);
    const depth = Math.min(Math.floor(percent), 100);
    if (opening !== undefined && depth > opening.max_scroll_percent) opening.max_scroll_percent = depth;
  }

  // Stops the clock of every item on screen, because the page has left the front. Pausing again changes nothing.
  paused(): void {
    if (this.#paused) return;
    this.#paused = true;
    const at = this.#now();
    for (const opening of this.#openings.values()) stop(opening, at);
  }

  // Starts the clock again for every item on screen, and for those opened
  // while the page was out of front; an item whose screen John has left stays
  // stopped. With nothing paused it changes nothing.
  resumed(): void {
    if (!this.#paused) return;
    this.#paused = false;
    const at = this.#now();
    for (const opening of this.#openings.values()) if (!opening.off_screen) opening.running_since = at;
  }

  // Ends the timing of the item and writes its record: what John did and,
  // for an answer, its key and how it was given. An item that is not open
  // leaves no record, so a view may close what an answer has closed already.
  //
  // `refused` is true when the flow refused the write John left the screen
  // with. A refused write did not happen, and its item is in the stream again
  // (S4.7), so the record says `left`, with neither key nor path, whatever
  // outcome was given, and adds nothing to today's answer times.
  //
  // An outcome outside TIMING_OUTCOMES rejects with UnknownOutcome before
  // anything changes, the item staying open, whatever `refused` says: a
  // misspelt outcome cannot drop an answer from today's times.
  async closed(itemId: string, outcome: TimingOutcome, key: string | null, path: AnswerPath | null, refused = false): Promise<void> {
    if (!TIMING_OUTCOMES.includes(outcome)) throw new UnknownOutcome(outcome);
    const opening = this.#openings.get(itemId);
    if (opening === undefined) return;
    this.#openings.delete(itemId);
    stop(opening, this.#now());
    await this.#insert(opening.opened_ms, refused ? recordOf(opening, "left", null, null, false) : recordOf(opening, outcome, key, path, false));
  }

  // Writes the record of an answer `key` given to `item` by a swipe, which
  // opens no screen: it has no time and no scroll, and the moment of the
  // swipe is its opening. `full` is true for a full swipe, which is what the
  // full-swipe rule counts (S5.6).
  async swipeAnswered(item: Item, key: string, full: boolean): Promise<void> {
    const swiped = openingOf(item, this.#now(), false);
    await this.#insert(swiped.opened_ms, recordOf(swiped, "answered", key, SWIPE, full));
  }

  // Marks John's latest full-swipe answer to the item as corrected, because
  // he undid it in its hold, or opened Chat on the item or undid its decision
  // within 10 minutes of it (S5.6). The log applies the 10 minutes itself, so
  // the caller may call this at each of those moments: an answer given more
  // than 600 s ago is left as it is, and so is any answer given another way.
  // The latest answer is the one written last, whatever the clock said. It
  // resolves true when it marked an answer, and false when nothing changed:
  // there was no full-swipe answer to the item in that time, or the latest
  // was marked already.
  async corrected(itemId: string): Promise<boolean> {
    const store = this.#write();
    const since = Math.round(this.#now()) - CORRECTION_WINDOW_MS;
    const keys = store.getAllKeys();
    const values = store.getAll();
    let marked = false;
    // Both lists are in the keys' order, and the second read's event comes
    // after the first's. The write is asked for inside that event, while the
    // transaction is surely still active.
    values.addEventListener("success", () => {
      const records: unknown[] = values.result;
      let latest: { key: TimingKey; record: TimingRecord } | null = null;
      for (const [index, key] of keys.result.entries()) {
        if (!isTimingKey(key) || key[0] < since || (latest !== null && key[1] < latest.key[1])) continue;
        const record = readTimingRecord(records[index]);
        if (record !== null && record.item_id === itemId && record.full_swipe) latest = { key, record };
      }
      if (latest === null || latest.record.corrected) return;
      store.put({ ...latest.record, corrected: true }, latest.key);
      marked = true;
    });
    await committed(store.transaction);
    return marked;
  }

  // The records of items opened at `sinceMs` or later, oldest opened first,
  // and those of one moment in the order they were written. A record that
  // cannot be read is skipped.
  async records(sinceMs: number): Promise<TimingRecord[]> {
    const store = this.#db.transaction(STORE).objectStore(STORE);
    const [keys, values]: [IDBValidKey[], unknown[]] = await Promise.all([requested(store.getAllKeys()), requested(store.getAll())]);
    const records: TimingRecord[] = [];
    keys.forEach((key, index) => {
      if (!isTimingKey(key) || key[0] < sinceMs) return;
      const record = readTimingRecord(values[index]);
      if (record !== null) records.push(record);
    });
    return records;
  }

  // What today's answers took, in milliseconds: the `active_ms` of each
  // record of an answer from the item screen or the keyboard, which is what
  // the history's median is of (S5.4). An answer by a swipe opens no screen
  // and has no time, so it is left out.
  //
  // A record is of today when its `opened_at` is in the day `nowMs` is in: a
  // day of the Gregorian calendar in `timeZone`. An item opened before
  // midnight and answered after it counts for the day it was opened. A name
  // that is no zone throws the engine's RangeError.
  async todayAnswerDurationsMs(nowMs: number, timeZone: string): Promise<number[]> {
    const day = dayIn(timeZone);
    const today = day(nowMs);
    const durations: number[] = [];
    for (const record of await this.records(nowMs - TWO_DAYS_MS)) {
      if (record.outcome !== "answered" || !ON_SCREEN.some((path) => path === record.path)) continue;
      const opened = parseWireTime(record.opened_at);
      if (opened !== null && day(opened) === today) durations.push(record.active_ms);
    }
    return durations;
  }

  // The records opened in the last 30 days, which is as long as they are
  // kept, as the text of a JSON array, oldest first: the file that Export
  // time log shares (S6.12). Every object has every key, null for a `key` or
  // `path` its record lacks.
  async exportJson(): Promise<string> {
    return JSON.stringify(await this.records(Math.round(this.#now()) - TIMING_MAX_AGE_MS));
  }

  // Deletes every record whose item was opened more than TIMING_MAX_AGE_MS before `nowMs`.
  async prune(nowMs: number): Promise<void> {
    const store = this.#write();
    const keys = store.getAllKeys();
    keys.addEventListener("success", () => {
      for (const key of keys.result) if (isTimingKey(key) && nowMs - key[0] > TIMING_MAX_AGE_MS) store.delete(key);
    });
    await committed(store.transaction);
  }

  // Keeps the record, in one transaction, under its opening's milliseconds and the next order written.
  async #insert(openedMs: number, record: TimingRecord): Promise<void> {
    const store = this.#write();
    const keys = store.getAllKeys();
    keys.addEventListener("success", () => {
      store.put(record, [openedMs, nextWritten(keys.result)]);
    });
    await committed(store.transaction);
  }

  // The store in a new `readwrite` transaction of its own; it throws, with nothing asked, once the pairing has ended.
  #write(): IDBObjectStore {
    if (this.#ended) throw new Error("the pairing this log was kept for has ended");
    return this.#db.transaction(STORE, "readwrite").objectStore(STORE);
  }
}
