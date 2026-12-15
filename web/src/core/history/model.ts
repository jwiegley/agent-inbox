// The read history as its screen holds it (S5.4; the design, 7.3; C3.2,
// C3.3, C3.4): hera's pages of the items that left the stream, kept in
// memory; what leaves the stream while the page is open, joined with no
// read; the day's line and the reconciliation's footer; the search of hera
// and the words John typed for it; Recently Answered; Mark unread and
// `D-n undo`; and, last in this file, the stillness of the rows a screen
// draws of it. What HistoryView.swift decided, carried: which items are
// shown, when they are read again, and the search's pause. The native view
// read its own store; the page keeps no history (7.3), so the store's read
// is hera's pages here.
//
// Everything is memory only. The model is handed no database: the items,
// the search's results and the words John typed live here and nowhere else,
// the words besides in the signed request's query. `forget()` drops all of
// it at every purge and at the session's close, and a reply is kept only in
// the epoch its read began in.
//
// What is kept while a screen pushed from the History is in front (John's
// decision J53; W7's Task 48). The screen that goes because it pushed the
// screen now in front itself, an item's or a chat's, says where it stood
// (`hide` with a place: the selected row's item id and its scroller's
// offset, neither of them text). The search, its results and the words
// typed then stay here, with that place beside them, and the History's next
// showing has them again, by whatever way John returns to it: the same
// words, results, row and scroll place, with nothing asked of hera for the
// search, whose results followed the stream meanwhile (`departed`). The
// place is kept with no search on too. All of it is this memory and goes
// where the History's other text goes: at a hidden page and at the session's
// close (`forget()`), and at a reload with the page's memory. A screen that goes with nothing pushed, by the navigation, a key
// or a link, drops its search as it always did.
//
// Three days, newest first (John's word of 2026-12-14: "It should always
// show me today first and then go into the past in that order, so I see the
// most recent entry immediately, no matter whether I've run the app before
// or not. It should also age items out of this list once they're more than
// three days past."). The list of the pages holds only what left the stream
// within HISTORY_REACH_MS of now, by the device's clock, the one the days
// are drawn by: every read of a page names that bound to hera (`since`), so
// that `more()` ends at it; no older item is kept of a page or joins from
// the stream; and one that passes the bound while it is held is dropped at
// the next drawing of the view, a showing's or the minute's. An item whose
// reason names no moment has no day and is never drawn (days.ts): the bound
// says nothing of it. The search is not bounded: it is over all hera keeps.
// The decision log lists what the view lists, so three days too.
//
// The pages. A showing reads the first page of 100 when nothing has been
// read since the last purge, when nothing is held, or when the last read
// began 60 s ago or more, and goes on by the cursor while the page's last
// readable item still left the stream today and fewer than five pages have
// been read; `more()` reads the page after. There is one read of the pages
// at a time. Items are held by id, and of two snapshots of one item the
// greater `rev` stays. An element of a page that cannot be read is counted,
// never shown.
//
// A showing asks hera at once, whatever the sync engine is doing: a read is
// a call of its own, and its answer says whether hera was reached. (Until
// 2026-12-14 no page was asked for while the engine was not live. On a
// device that had never run, the engine walked hera's whole log before it
// was live, some 30 s; the showing's read waited for it, and meanwhile the
// list filled from `departed` alone, the log's oldest items first.)
//
// How far the pages reach is the furthest point any read came to since the
// last purge: the cursor `more()` goes on from, the moment the day's line is
// judged by, and the count of what could not be read. A showing's re-read
// begins at the first page again and seldom comes as far; a page of it that
// stops short of the pages held brings its items and moves none of the
// three (`#keep`).
//
// What left the stream. Each change's snapshots are handed to `departed`:
// one out of the stream that carries a reason, and left within the three
// days, joins the held items at once, and any other leaves them, as an item
// marked unread does once its hold is applied.
//
// The day's line counts the held items that left the stream today, with the
// median of what the device's own log says today's answers took. It is null
// until the pages read reach before today's start, or the last page had no
// page after it: a count of half a day is not shown. It is of the pages,
// whatever is shown: a search or a filter is not the day John handled.
//
// The search. The text in the field is the model's. A blank text ends the
// search; any other is being asked for from the moment it is typed, and
// 400 ms after the last text typed hera is asked for its words. Words typed
// again, with other blanks around them, are asked for again in the same
// way, and what their search came to stands until hera answers. An ask
// whose answer could change nothing is aborted on the wire, and nothing is
// read of it: every ask of a search John has typed past, at the keystroke,
// with those of a search the screen or a purge ended; and, of the same
// words, the ask for a first page once a later one is out. hera counts a
// read as it arrives, so the abort saves the answer's work and not the
// read's place in the minute (C3.2). While a search is on, the days are
// those of its results, each item once, and none while it is asked for or
// did not come.
//
// What a failed call means is read in one place, the answer flow's `call`,
// which this model is handed: it takes no client and catches no error of
// one. For a read of the pages:
// - accepted: the page, kept, and the line of a read that failed taken away.
// - refused, hera's own refusal: its `error.reason` as it stands. One of 429
//   that names a wait is asked again once, when the wait is over, while the
//   screen is still shown.
// - refused by something between the page and hera, lost, or answered in a
//   form this build cannot read: the connection's line, `offlineLine()`.
// - unsent, or dropped because the pairing ended: nothing is kept, no line
//   is shown, and no read follows it.
// A search's page is read the same way, by `searchLine` (search.ts), into
// the search's own state, but for a call that was never sent: a search
// ends with `Search failed.` then, having no other end to draw. None is asked again by itself: a first page that
// did not come is asked for when John types its words again, and a later
// one at the next `more()`.
//
// While the engine does not hear hera (`offline()`), the rows held stay
// under the connection's line; with nothing held, no page kept since the
// last purge and none on its way, the line says that there is nothing to
// show; and where a page was kept that held nothing, the connection's line
// stands alone. That line follows the connection at the moment it changes:
// the session tells the model (`connectionChanged`), which publishes its
// view and reads nothing. `offline()` decides that line and no read.
//
// No page is asked for by a showing while the page may show no text
// (`mayRead()` false: it is hidden, and nobody is there to read hera's
// rows). The read such a showing owed, and one that got no answer, is made
// as the engine turns live (`wentLive()`, which the session calls after
// `connectionChanged`), and at the next `refresh()`, each only where it
// finds the page allowed to show text and the screen still shown: at John's
// return, at a change that carries a health, or at the minute's tick. So a
// read that got no answer is asked again once a minute while the History
// is in front, and at once when the engine turns live. `more()` is John's
// own act, and asks whatever `mayRead()` and `offline()` say.
//
// A resync of the engine's (`resynced()`) owes a read too: the events
// between were not brought, so what left the stream meanwhile joined
// nothing here, and a list in front would stand as it was. The read is made
// at once where it may be, and at the next showing otherwise.
import { failedLine } from "../item/answerFlow";
import type { AnswerFlow, CallResult, FlowResult } from "../item/answerFlow";
import * as L from "../lines";
import { history } from "../net/endpoints";
import { Cell } from "../observe";
import type { PlacedRow } from "../stream/stillness";
import type { Health } from "../wire/health";
import type { HistoryResponse } from "../wire/history";
import { keptForm } from "../wire/item";
import type { Item } from "../wire/item";
import { formatWireTime, parseWireTime } from "../wire/time";
import { dayStartMs, historyActions, historyDays, recentlyAnswered, todayLine } from "./days";
import type { HistoryAction, HistoryDay } from "./days";
import { SEARCH_DEBOUNCE_MS, SEARCH_LIMIT, hasNothing, phaseFor, searchAsking, searchLine, trimmedQuery } from "./search";
import type { HistorySearch, SearchPhase } from "./search";

// How many items a page of the history asks hera for (C3.2's default).
export const HISTORY_PAGE = 100;
// How long after the last read began a showing reads the pages again.
export const HISTORY_REREAD_MS = 60_000;
// The most pages one showing reads by itself: half of what hera serves a device in a minute (C3.2).
export const HISTORY_PAGES_AT_ONCE = 5;
// How far back the list of the pages reaches: what left the stream within
// the last three days, 72 hours before now (John's word of 2026-12-14). The
// line `nothingAnsweredInThreeDays` of lines.ts says the same number.
export const HISTORY_REACH_MS = 3 * 86_400_000;

// The status of the refusal that may name a wait, its `retry_after_s`.
const TOO_MANY_REQUESTS = 429;

// What the screen draws. A view is set whole, once for each change, and one
// that was read stays what it was.
export interface HistoryView {
  // The items shown, by the local day they left the stream on, newest first:
  // the held pages', or a search's results, and under Recently Answered
  // those of them that John answered himself. Each item is listed once.
  days: HistoryDay[];
  // The day so far, of the held pages; null until they reach before today's start.
  today: string | null;
  // The day's reconciliation of Discord pages against the app's items; null while the health has none.
  footer: string | null;
  // Why the pages are not hera's newest: the connection's line while hera
  // cannot be heard, or the line of the last read that failed; null else.
  line: string | null;
  // A page of the history, or a later page of a search, is on its way.
  loading: boolean;
  // hera has a page after those shown, which `more()` asks for.
  hasMore: boolean;
  // Recently Answered is on.
  recent: boolean;
  // How the search of the text in the field stands; null while it holds nothing to search for.
  search: SearchPhase | null;
  // The text in the search field, as John typed it.
  typed: string;
  // How many items of the pages held could not be read: rows that are missing from `days`.
  unreadable: number;
}

// What the model is handed.
// - call: the answer flow's `call`, through which every read goes; a
//   search's is handed the signal that aborts it.
// - flow: the answer flow, whose `write` makes Mark unread and `D-n undo`.
// - timing: what today's answers took, by the device's own log, for the
//   median of the day's line (`TimingLog.todayAnswerDurationsMs`).
// - corrected: the session's way of noting that John corrected his answer
//   to an item, which is what a decision undone is (S5.6).
// - health: the health as last served, null before any.
// - offline: whether the sync engine does not hear hera now, which decides
//   the view's line and no read.
// - mayRead: whether the page may show text now, and so ask hera for rows
//   by itself: not while it is hidden.
// - offlineLine: the connection's line (C11.7), for a call that got no
//   answer that could be read.
// - now: the device's clock, in milliseconds.
// - sleep: the page's sleep, which waits out the search's pause and a 429's
//   wait, and rejects when its signal aborts.
// - timeZone: the zone the days are drawn in.
// - onFault: handed what a listener of `view` or a dep throws, so that none
//   stops a read's keeping, a change or a purge.
export interface HistoryDeps {
  call: AnswerFlow["call"];
  flow: Pick<AnswerFlow, "write">;
  timing: { todayAnswerDurationsMs(nowMs: number, timeZone: string): Promise<number[]> };
  corrected: (itemId: string) => Promise<void>;
  health: () => Health | null;
  offline: () => boolean;
  mayRead: () => boolean;
  offlineLine: () => string;
  now: () => number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  timeZone: string;
  onFault?: (error: unknown) => void;
}

// Where a History screen stood as it went: the item id of its selected row,
// null with none selected, and its scroller's offset, in CSS pixels. Neither
// is text: the place names no word of an item and none John typed.
export interface HistoryPlace { selected: string | null; offset: number }

// A call that came to an answer the model reads as a failure, and shows a line for.
type Failed = Exclude<CallResult<never>, { type: "accepted" | "unsent" | "dropped" }>;

// The view of a model that holds nothing.
const NOTHING: HistoryView = { days: [], today: null, footer: null, line: null, loading: false, hasMore: false, recent: false, search: null, typed: "",
  unreadable: 0 };

// What a write resolves to for an item that does not offer it: nothing was sent, and there is no line to show.
const NOT_OFFERED: FlowResult = { type: "refused", line: "" };

// `items` with each item once: of two snapshots of one item, the one of the greater `rev`.
function eachOnce(items: readonly Item[]): Item[] {
  const byId = new Map<string, Item>();
  for (const item of items) {
    const kept = byId.get(item.id);
    if (kept === undefined || item.rev > kept.rev) byId.set(item.id, item);
  }
  return [...byId.values()];
}

// Whether `item` left the stream before `floorMs`, by its `reason.at`. An
// item with no reason, or with one whose `at` names no moment, left at no
// moment the page can read, and did not.
function leftBefore(item: Item, floorMs: number): boolean {
  const leftMs = item.reason === null ? null : parseWireTime(item.reason.at);
  return leftMs !== null && leftMs < floorMs;
}

// Whether two lists of durations hold the same numbers in the same order.
function sameDurations(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((duration, index) => duration === b[index]);
}

export class HistoryModel {
  // What the screen draws. Only this model sets it.
  readonly view: Cell<HistoryView> = new Cell(NOTHING);

  readonly #deps: HistoryDeps;
  // The History's screen is shown.
  #shown = false;
  // Counts the purges (`forget()`). A reply is kept only while this is what it was when its read began.
  #epoch = 0;
  // The items held, by id: hera's pages', and what left the stream since, none of them from before the three days once the view is drawn (`#age`).
  readonly #held = new Map<string, Item>();
  // Each item that left the held items while a read of the pages was on its
  // way, with the `rev` it left at: a page asked before it left does not
  // bring it back. Emptied when that read has ended.
  readonly #left = new Map<string, number>();
  // How many elements of the pages held could not be read: of the pages as
  // last read, once a read has come as far as they reach.
  #unreadable = 0;
  // How many elements could not be read in the read that last began at the
  // first page, so far, with the pages read on from it.
  #counted = 0;
  // A page of the pages has been kept since the last purge: hera answered a read, whatever it held.
  #answered = false;
  // The cursor of the page after the furthest one read; null when that was the last page, and before any read.
  #next: string | null = null;
  // The furthest page read had no page after it.
  #ended = false;
  // When the last readable item of the furthest page read left the stream; null when the pages held none, and before any read.
  #reachedMs: number | null = null;
  // The device's clock when the last read from the first page began; null before the first one and after a purge.
  #lastReadBeganMs: number | null = null;
  // The read of the pages on its way; null when none is.
  #reading: Promise<void> | null = null;
  // How many pages are on their way.
  #onTheirWay = 0;
  // The line of the last read of the pages that failed; null after one that was kept.
  #readLine: string | null = null;
  // A showing's read was not made, the page being allowed no text, or got
  // no answer: `refresh()` and `wentLive()` make it once the page may show
  // text.
  #owed = false;
  // Ends the wait of a read hera refused with a 429; null when none waits.
  #paced: AbortController | null = null;
  // The text in the search field, as John typed it.
  #typed = "";
  // The search of the words in the field; null while it holds none.
  #search: HistorySearch | null = null;
  // Ends the pause before the search of the words in the field is asked for; null when none runs.
  #pause: AbortController | null = null;
  // The asks of the search in `#search` that are on their way, each by what
  // aborts it on the wire: all of them once John has typed past the search,
  // or the search has ended.
  readonly #asks = new Set<AbortController>();
  // The ask for a first page that is on its way; null when none is. A later
  // one that goes out aborts it: of two asks for the same words, the later
  // one's answer is the one read.
  #firstAsk: AbortController | null = null;
  // The search whose later page did not come and is on its way again; null
  // when none is. It is never a search other than the one in `#search`.
  #again: HistorySearch | null = null;
  // Where the screen stood that went because a screen it pushed itself came
  // in front, kept until it is given back (`takePlace`), a purge comes or a
  // screen goes with nothing pushed; null while none is kept.
  #place: HistoryPlace | null = null;
  // Recently Answered is on.
  #recent = false;
  // What today's answers took, as the device's log last gave it.
  #durations: readonly number[] = [];

  // It takes no database: the history is memory only (the design, 7.3).
  constructor(deps: HistoryDeps) {
    this.#deps = deps;
  }

  // The screen.

  // The History's screen is shown: the day's median is read from the
  // device's log, and the pages are read when a read is due, as the head of
  // this file has it. It returns once both have ended; a showing that meets
  // a read on its way waits for that one. A search that was kept (`hide`
  // with a place) is the view's search still, with its words: nothing is
  // asked of hera for it here.
  async show(): Promise<void> {
    this.#shown = true;
    await Promise.all([this.#readDurations(), this.#readDue()]);
  }

  // The screen went. With no `over`: the search and its words go, and so do
  // the pause before it is asked for and the wait of a refused read.
  //
  // With `over`, the place it stood at, the screen went because a screen it
  // pushed itself came in front (J53): the search, its results and the words
  // typed stay, an ask that is on its way is left to answer, the pause
  // before one that has not gone out is kept running, and the place is kept
  // beside them until `takePlace` gives it back. The wait of a refused read
  // ends as above, and the view is what it was.
  //
  // The pages stay in both cases, and the latest going says what is kept: a
  // screen that goes with nothing pushed leaves no place of an earlier one.
  hide(over?: HistoryPlace): void {
    this.#shown = false;
    this.#paced?.abort();
    this.#paced = null;
    this.#place = over ?? null;
    if (over !== undefined) return;
    this.#endSearch();
    this.#typed = "";
    this.#publish();
  }

  // The place kept by the last `hide` that was handed one, given once and
  // then forgotten; null where none is kept. The screen that is made anew
  // takes it at its mount, for its selected row and its scroller.
  takePlace(): HistoryPlace | null {
    const place = this.#place;
    this.#place = null;
    return place;
  }

  // Each change's snapshots: one out of the stream that carries a reason
  // and left within the three days joins the held items at once, with no
  // read, a Positron item in its withheld form (C1.6); any other leaves
  // them, as an item marked unread does, and one that was never held changes
  // nothing: so an item that left before the three days, as a catch-up of
  // the engine may bring it, is never held, and by itself neither draws the
  // view anew nor reads the day's times. A snapshot older than the one
  // held is passed over. A search's results follow in their own way
  // (`HistorySearch.departed`): a row of a search whose item is back in its
  // run goes, as the pages' row does.
  departed(snapshots: readonly Item[]): void {
    let changed = this.#search?.departed(snapshots) ?? false, joined = false;
    const floorMs = this.#floorMs();
    for (const snapshot of snapshots) {
      const held = this.#held.get(snapshot.id);
      if (held !== undefined && snapshot.rev < held.rev) continue;
      if (snapshot.stream === null && snapshot.reason !== null && !leftBefore(snapshot, floorMs)) {
        this.#held.set(snapshot.id, keptForm(snapshot));
        changed = joined = true;
        continue;
      }
      if (this.#reading !== null) this.#left.set(snapshot.id, snapshot.rev);
      if (held === undefined) continue;
      this.#held.delete(snapshot.id);
      changed = true;
    }
    if (!changed) return;
    this.#publish();
    // An answer John just gave may have its time in the log by now.
    if (joined) void this.#readDurations();
  }

  // The text in the search field is `text`, which is kept here and nowhere
  // else. A blank text ends the search. Any other is being asked for at
  // once, and hera is asked for its words 400 ms after the last text typed,
  // whatever it changed. The same words typed again, with other blanks
  // around them, are therefore asked for again, and their search stands
  // with what it has, a failure's line too, until hera answers
  // (`searchAsking`). Other words are another search: John has typed past
  // the one that stood, and its asks that are on their way are aborted.
  typed(text: string): void {
    const query = trimmedQuery(text);
    this.#typed = text;
    if (query === "") this.#endSearch();
    else {
      this.#pause?.abort();
      const pause = new AbortController();
      this.#pause = pause;
      const stood = this.#search;
      this.#search = searchAsking(query, stood);
      if (this.#search !== stood) this.#abortAsks();
      if (this.#again !== this.#search) this.#again = null;
      void this.#askAfterPause(query, pause.signal);
    }
    this.#publish();
  }

  // Recently Answered is turned on or off: the list then shows John's own answers of whatever it would show.
  setRecent(on: boolean): void {
    this.#recent = on;
    this.#publish();
  }

  // Asks for the page after those shown: while a search is on, its next
  // page, when it has one and none is on its way, and the page that did not
  // come once more when one failed, so that `hasMore` is never a page that
  // nothing asks for; else the next page of the history, while no read is
  // on its way, whatever the engine hears: hera's own answer says whether
  // it came. The page is bounded as every page is, so the pages end at the
  // three days.
  async more(): Promise<void> {
    if (trimmedQuery(this.#typed) !== "") {
      const search = this.#search;
      if (search === null) return;
      const next = search.askForNextPage(), cursor = next ?? this.#failedPage(search);
      if (cursor === null) return;
      if (next === null) this.#again = search;
      this.#publish();
      await this.#askSearch(search.query, cursor, next === null ? search : null);
      return;
    }
    if (this.#reading !== null || this.#next === null) return;
    await this.#read(this.#next, 1, false);
  }

  // The clock moved a minute on, the health changed, or the page may show
  // text again: the days are titled and the lines composed anew, what has
  // passed the three days is dropped, the day's median is read again, and
  // the read a showing owed is made, as the head of this file has it: only
  // while the page may show text.
  refresh(): void {
    this.#publish();
    void this.#readDurations();
    this.#readOwed();
  }

  // The engine hears hera no longer, or anew: the view is published, so that
  // the connection's line stands, or goes, at that moment. Nothing is read
  // here: no page, and none of the day's times. The read a showing owed is
  // `wentLive()`'s to make, which the session calls after this when the
  // engine has turned live.
  connectionChanged(): void {
    this.#publish();
  }

  // The engine replaced the cache by a resync, its own or another tab's
  // (net/sync.ts): events were missed, and what left the stream in them was
  // never handed to `departed`. A read from the first page is owed, and is
  // made now where the screen is shown, the page may show text and no read
  // is on its way; else by whatever next makes an owed read, a showing
  // among them. It brings what hera lists now; what is held stays.
  resynced(): void {
    this.#owed = true;
    this.#readOwed();
  }

  // The engine turned live: the read a showing owed is made now, where the
  // screen is still shown and the page may show text, with no health frame
  // and no minute waited for. Nothing where nothing is owed: going live is
  // no showing, and reads no page by itself.
  wentLive(): void {
    this.#readOwed();
  }

  // Drops everything held, at once and with nothing awaited: the items, the
  // cursor, the lines, the search and the words typed for it, the median's
  // times, the pause of a search and the wait of a refused read; and with
  // them a search that was kept while a pushed screen is in front, and the
  // place kept beside it (J53). The session calls it at every purge and at
  // its close. Recently Answered stays as John set it, and a screen that is
  // still shown is read again at the next `refresh()` while the page may
  // show text. A read that is on its way keeps nothing when it arrives.
  //
  // The model's own fields go first and the view is set after them, guarded:
  // a listener that throws stops nothing of it.
  forget(): void {
    this.#epoch += 1;
    this.#paced?.abort();
    this.#paced = null;
    this.#endSearch();
    this.#typed = "";
    this.#place = null;
    this.#held.clear();
    this.#left.clear();
    this.#unreadable = 0;
    this.#counted = 0;
    this.#answered = false;
    this.#next = null;
    this.#ended = false;
    this.#reachedMs = null;
    this.#lastReadBeganMs = null;
    this.#onTheirWay = 0;
    this.#readLine = null;
    this.#durations = [];
    this.#owed = this.#shown;
    this.#publish();
  }

  // The writes.

  // Mark unread of `item`, an item the history shows: through the flow, held
  // with its line and its Undo as every write is (C3.3). An item that does
  // not offer it sends nothing.
  async markUnread(item: Item): Promise<FlowResult> {
    if (!historyActions(item).some((action) => action.type === "markUnread")) return NOT_OFFERED;
    return this.#deps.flow.write({ type: "unread", item }, null);
  }

  // `D-n undo` of the decision that the answer to `item` led to, once John
  // has confirmed it: through the flow, held with its line and its Undo
  // (C3.4). Once hera holds it, it counts as a correction of John's answer
  // to the item (S5.6). An item that does not offer it sends nothing.
  async undoDecision(item: Item): Promise<FlowResult> {
    const undo = historyActions(item).find((action) => action.type === "undoDecision");
    if (undo === undefined || undo.type !== "undoDecision") return NOT_OFFERED;
    const result = await this.#deps.flow.write({ type: "undoDecision", itemId: item.id, steward: undo.steward, decision: undo.decision }, null);
    if (result.type === "held") await this.#deps.corrected(item.id).catch((error: unknown) => this.#fault(error));
    return result;
  }

  // What is drawn.

  // Hands `error` on. What `onFault` throws in turn has nowhere further to go.
  #fault(error: unknown): void {
    try {
      this.#deps.onFault?.(error);
    } catch {
      // Nothing is left to tell.
    }
  }

  // The moment before which nothing of the pages is held: HISTORY_REACH_MS before now, by the device's clock.
  #floorMs(): number {
    return Math.floor(this.#deps.now()) - HISTORY_REACH_MS;
  }

  // Drops each held item that left the stream before the three days: one
  // that has passed the bound since it was kept, and one that a page brought
  // from before it. What it leaves is what the view draws.
  #age(): void {
    const floorMs = this.#floorMs();
    for (const [id, item] of this.#held) if (leftBefore(item, floorMs)) this.#held.delete(id);
  }

  // Sets the view from what is held now, once what has passed the three
  // days is dropped. What a listener throws, and what composing the view
  // throws, is handed to `onFault`: whoever changed the model goes on.
  #publish(): void {
    try {
      this.#age();
      this.view.set(this.#composed());
    } catch (error) {
      this.#fault(error);
    }
  }

  // The view of what is held now, at the device's clock.
  #composed(): HistoryView {
    const nowMs = this.#deps.now(), zone = this.#deps.timeZone, held = [...this.#held.values()];
    const search = phaseFor(this.#search, this.#typed);
    const listed = search === null ? held : search.type === "found" ? eachOnce(search.results.items) : [];
    const whole = this.#ended || (this.#reachedMs !== null && this.#reachedMs < dayStartMs(nowMs, zone));
    const told = this.#deps.health()?.reconciliation ?? null;
    const unheard = !this.#deps.offline() ? null : held.length > 0 || this.#answered ? this.#deps.offlineLine() : this.#onTheirWay > 0 ? null : L.nothingToShowWhileUnreachable;
    return {
      days: historyDays(this.#recent ? recentlyAnswered(listed) : listed, nowMs, zone),
      today: whole ? todayLine(held, this.#durations, nowMs, zone) : null,
      footer: told === null ? null : L.reconciliation(told.discord_pages, told.app_items, told.missed_menus),
      line: unheard ?? this.#readLine,
      loading: this.#onTheirWay > 0 || (search?.type === "found" && search.results.paging) || this.#again !== null,
      hasMore: search === null ? this.#next !== null : search.type === "found" && search.results.next !== null,
      recent: this.#recent,
      search,
      typed: this.#typed,
      unreadable: this.#unreadable,
    };
  }

  // Reads what today's answers took from the device's log, and draws the
  // day's line anew when the times changed. A log that cannot be read gives
  // the line no median. Times read before a purge are kept of nothing.
  async #readDurations(): Promise<void> {
    const epoch = this.#epoch;
    let durations: readonly number[] = [];
    try {
      durations = await this.#deps.timing.todayAnswerDurationsMs(this.#deps.now(), this.#deps.timeZone);
    } catch {
      // No median.
    }
    if (this.#epoch !== epoch || sameDurations(durations, this.#durations)) return;
    this.#durations = durations;
    this.#publish();
  }

  // The pages.

  // Makes the read a showing owed, from the first page, where one is owed
  // and may be made: the screen is shown, no read is on its way and the
  // page may show text.
  #readOwed(): void {
    if (this.#shown && this.#owed && this.#reading === null && this.#deps.mayRead()) void this.#read(null, HISTORY_PAGES_AT_ONCE, false);
  }

  // A showing's read, when one is due: nothing has been read since the last
  // purge, nothing is held, a read is owed, 60 s have passed since the last
  // one began, or the clock was set back behind it. It is asked at once,
  // whatever the sync engine is doing (the head of this file). While the
  // page may show no text, no page is asked for, and the read is owed. A
  // showing that meets a read on its way waits for it and asks for no
  // other, unless a purge came meanwhile.
  async #readDue(): Promise<void> {
    const reading = this.#reading;
    if (reading !== null) {
      const epoch = this.#epoch;
      await reading;
      if (this.#epoch === epoch || this.#reading !== null) return;
    }
    if (!this.#deps.mayRead()) {
      this.#owed = true;
      this.#publish();
      return;
    }
    const since = this.#lastReadBeganMs === null ? null : this.#deps.now() - this.#lastReadBeganMs;
    if (this.#held.size === 0 || this.#owed || since === null || since < 0 || since >= HISTORY_REREAD_MS) await this.#read(null, HISTORY_PAGES_AT_ONCE, false);
    else this.#publish();
  }

  // Reads the pages from the one after `from`, the first for null, `most`
  // pages at most; `again` says that the first of them is asked a second
  // time, after a 429's wait. It is the one read of the pages on its way
  // until it has ended, and never rejects, whatever a dep throws: the fault
  // is handed on, and the next read finds none on its way.
  #read(from: string | null, most: number, again: boolean): Promise<void> {
    const reading = this.#readPages(from, most, again).catch((error: unknown) => this.#fault(error)).finally(() => {
      if (this.#reading !== reading) return;
      this.#reading = null;
      this.#left.clear();
    });
    this.#reading = reading;
    return reading;
  }

  // Page after page, as `#read` describes it: on by each page's cursor while
  // that page says so (`#readPage`), the screen is still shown, and no purge
  // has come. A read from the first page is the one a showing's 60 s count
  // from, and the one a showing owed.
  async #readPages(from: string | null, most: number, again: boolean): Promise<void> {
    const epoch = this.#epoch;
    if (from === null) {
      this.#lastReadBeganMs = this.#deps.now();
      this.#owed = false;
    }
    let cursor = from;
    for (let read = 0; read < most; read += 1) {
      const next = await this.#readPage(cursor, most - read, again && read === 0);
      if (next === null || this.#epoch !== epoch || !this.#shown) return;
      cursor = next;
    }
  }

  // One `GET /v1/history`, the page after `cursor`, read as the head of this
  // file has it, of what left the stream since the three days' start
  // (`since`). Its reply is kept only in the epoch the read began in. It
  // answers the cursor to go on with: the page's own, when the page was
  // kept and its last readable item still left the stream today; null
  // otherwise. `left` is how many pages the read may still ask for, this
  // one among them, which a 429's wait hands to the read that follows it.
  async #readPage(cursor: string | null, left: number, again: boolean): Promise<string | null> {
    const epoch = this.#epoch;
    this.#onTheirWay += 1;
    this.#publish();
    let reply: CallResult<HistoryResponse>;
    try {
      const since = formatWireTime(this.#floorMs());
      reply = await this.#deps.call(() => history(cursor === null ? { since, limit: HISTORY_PAGE } : { since, limit: HISTORY_PAGE, cursor }));
    } finally {
      // A purge has set the count to nothing already.
      if (this.#epoch === epoch) this.#onTheirWay -= 1;
    }
    if (this.#epoch !== epoch) return null;
    let next: string | null = null;
    if (reply.type === "accepted") next = this.#keep(reply.value, cursor);
    else if (reply.type !== "unsent" && reply.type !== "dropped") this.#missed(reply, cursor, left, again);
    this.#publish();
    return next;
  }

  // Keeps `page`, the page after `cursor`: its items by id, the greater
  // `rev` of each, each in the form a list keeps (`keptForm`: a Positron
  // item never with its text, whatever the page spelt), but none that left
  // the held items at that `rev` or a later one while the page was on its
  // way. One that left the stream before the three days, whatever hera
  // served, is dropped before the view is drawn of the page, by the
  // publishing that follows (`#age`). It answers the cursor to go on with,
  // as `#readPage` describes it.
  //
  // How far the pages reach moves only with a page that comes as far as
  // they do (`#reaches`): the cursor of the page after, whether that was the
  // last, and the moment of its last readable item. A page of a showing's
  // re-read that stops short of the pages held brings its items and leaves
  // the three where they were, so that `more()` goes on from the furthest
  // page held and the day's line keeps the reach it is judged by.
  //
  // The count of what could not be read is of the pages held. A page that
  // follows the furthest one adds to it. A read that began at the first
  // page counts its own pages (`#counted`), and that count takes the held
  // one's place once the read has come as far as the pages held, being then
  // the count of the pages as last read; until then the held count stands,
  // and is never less than what the pages just read hold.
  #keep(page: HistoryResponse, cursor: string | null): string | null {
    const readable = page.items.filter((item): item is Item => item !== null);
    for (const item of readable) {
      const held = this.#held.get(item.id), leftAt = this.#left.get(item.id);
      if ((held === undefined || item.rev >= held.rev) && (leftAt === undefined || item.rev > leftAt)) this.#held.set(item.id, keptForm(item));
    }
    this.#readLine = null;
    this.#answered = true;
    const unreadable = page.items.length - readable.length;
    const last = readable.at(-1)?.reason ?? null, lastMs = last === null ? null : parseWireTime(last.at);
    this.#counted = (cursor === null ? 0 : this.#counted) + unreadable;
    const reach = this.#reaches(page, cursor, lastMs);
    if (reach === "short") this.#unreadable = Math.max(this.#unreadable, this.#counted);
    else {
      this.#unreadable = reach === "follows" ? this.#unreadable + unreadable : this.#counted;
      this.#next = page.next_cursor;
      this.#ended = page.next_cursor === null;
      // A first page begins the reach anew; a later page with nothing readable leaves it where it was.
      if (cursor === null || lastMs !== null) this.#reachedMs = lastMs;
    }
    const today = lastMs !== null && lastMs >= dayStartMs(this.#deps.now(), this.#deps.timeZone);
    return today ? page.next_cursor : null;
  }

  // How `page`, the page after `cursor`, whose last readable item left the
  // stream at `lastMs` (null for none), stands to the pages held:
  // - follows: it is the page after the furthest one held, as `more()` asks
  //   for it and as a read goes on by its own cursors.
  // - asFar: it comes as far as they reach, or further: nothing is held of
  //   any page, as before the first read and after a purge; it is the last
  //   page; or its last readable item left the stream no later than the
  //   furthest one held did, where their end has not been reached. Pages
  //   that held nothing readable reach nowhere known, and any page comes as
  //   far.
  // - short: any other. It is a page of a read that began at the first page
  //   again and has not come to where the pages held reach.
  #reaches(page: HistoryResponse, cursor: string | null, lastMs: number | null): "follows" | "asFar" | "short" {
    if (this.#next === null && !this.#ended) return "asFar";
    if (cursor !== null && cursor === this.#next) return "follows";
    if (page.next_cursor === null) return "asFar";
    if (this.#ended) return "short";
    return this.#reachedMs === null || (lastMs !== null && lastMs <= this.#reachedMs) ? "asFar" : "short";
  }

  // The page after `cursor` did not come, and `reply` is why: its line shows
  // until a page is kept. hera's own 429 that names a wait is asked again
  // once, when the wait is over; a read from the first page that got no
  // answer is owed.
  #missed(reply: Failed, cursor: string | null, left: number, again: boolean): void {
    const herOwn = failedLine(reply);
    this.#readLine = herOwn ?? this.#deps.offlineLine();
    if (reply.type === "lost" && cursor === null) this.#owed = true;
    const waitS = herOwn !== null && reply.type === "refused" && reply.status === TOO_MANY_REQUESTS ? reply.refusal.error.retry_after_s : null;
    if (waitS !== null && !again) void this.#readAfter(waitS * 1000, cursor, left);
  }

  // Waits `ms`, the wait hera named, and then asks again for the page after
  // `cursor`, while the screen is still shown and no purge has come. A read
  // that is on its way by then is the newer ask, and stands in its place.
  // The screen that goes ends the wait.
  async #readAfter(ms: number, cursor: string | null, left: number): Promise<void> {
    const epoch = this.#epoch, wait = new AbortController();
    this.#paced?.abort();
    this.#paced = wait;
    try {
      await this.#deps.sleep(ms, wait.signal);
    } catch (error) {
      if (!wait.signal.aborted) this.#fault(error);
      return;
    }
    if (this.#paced === wait) this.#paced = null;
    if (wait.signal.aborted || this.#epoch !== epoch || !this.#shown || this.#reading !== null) return;
    await this.#read(cursor, left, true);
  }

  // The search.

  // The search ends: its state goes, and the pause before it is asked for,
  // and its asks that are on their way are aborted.
  #endSearch(): void {
    this.#pause?.abort();
    this.#pause = null;
    this.#search = null;
    this.#again = null;
    this.#abortAsks();
  }

  // Aborts, on the wire, every ask that is on its way: each is of a search
  // that stands no longer, and its answer could change nothing.
  #abortAsks(): void {
    const asks = [...this.#asks];
    this.#asks.clear();
    this.#firstAsk = null;
    for (const ask of asks) ask.abort();
  }

  // The cursor of the page of `search` that did not come, when its line
  // stands and the page is not on its way again; null otherwise. The
  // search's own state asks for no page after one that failed until one
  // comes at that cursor (search.ts): this is the ask that lets one come.
  #failedPage(search: HistorySearch): string | null {
    const phase = search.phase;
    if (phase.type !== "found" || phase.results.pageLine === null || this.#again === search) return null;
    return phase.results.next;
  }

  // Waits out the search's pause, and then asks hera for the first page of
  // `query`, unless John typed other words, the screen went with nothing
  // pushed or a purge came meanwhile, which abort `signal`. It never rejects.
  async #askAfterPause(query: string, signal: AbortSignal): Promise<void> {
    try {
      await this.#deps.sleep(SEARCH_DEBOUNCE_MS, signal);
    } catch (error) {
      if (!signal.aborted) this.#fault(error);
      return;
    }
    if (signal.aborted) return;
    await this.#askSearch(query, null);
  }

  // One page of `query` from hera, the one after `cursor`, null for the
  // first; `again` is the search whose page that did not come this asks for
  // once more, null for any other ask. It ends in the search's state, which
  // takes it only as the page its own query waits for (search.ts): the
  // page, or the line that says why there is none. A reply is kept only in
  // the epoch its call began in, and never of an ask that was aborted: one
  // of a search John has typed past, or that ended; and, for a first page,
  // an earlier ask once a later one is out, which aborts it as it goes, so
  // that an ask that ends late takes nothing away that the same words,
  // asked again, have found since. An aborted call ends as one that got no
  // answer, which is read of nothing here: it is not the search's failure.
  // A call that was never sent ends with the search's own line, as any page
  // that did not come (`searchLine`); and of one whose pairing has ended
  // nothing is shown.
  // Whatever came, the page asked for again is on its way no longer. It
  // never rejects: a fault is handed on.
  async #askSearch(query: string, cursor: string | null, again: HistorySearch | null = null): Promise<void> {
    const epoch = this.#epoch, ask = new AbortController();
    if (cursor === null) {
      this.#firstAsk?.abort();
      this.#firstAsk = ask;
    }
    this.#asks.add(ask);
    let changed = false;
    try {
      const reply = await this.#deps.call(() => history(cursor === null ? { q: query, limit: SEARCH_LIMIT } : { q: query, limit: SEARCH_LIMIT, cursor }), ask.signal);
      const search = this.#search;
      if (this.#epoch === epoch && search !== null && !ask.signal.aborted) {
        const line = reply.type === "accepted" ? null : searchLine(reply, () => this.#deps.offlineLine());
        if (reply.type === "accepted") search.took(reply.value, query, cursor);
        else if (line !== null) search.missed(line, query, cursor);
        changed = reply.type === "accepted" || line !== null;
      }
    } catch (error) {
      this.#fault(error);
    }
    this.#asks.delete(ask);
    if (this.#firstAsk === ask) this.#firstAsk = null;
    if (again !== null && this.#again === again) {
      this.#again = null;
      changed = true;
    }
    if (changed) this.#publish();
  }
}

// The stillness of the history's rows (S5.7, as the stream's list keeps it,
// stream/stillness.ts): a row's control that starts a write, Mark unread,
// Chat or Undo D-n, takes nothing for a settle time after the row came to
// the place it stands at. The history's rows come and go at every change,
// when an item leaves the stream and when one is marked unread, and the
// rows below move up under the pointer.

// The word of a write a row offers, as the stillness tells one from
// another: an undo's names its decision, so that the undo of another
// decision is a write the row did not offer before.
function writeWord(action: HistoryAction): string {
  return action.type === "undoDecision" ? action.type + ":" + action.decision : action.type;
}

// How many lines `view` draws before its days where a search or the pages have something to say first.
function linesBefore(view: HistoryView): number {
  const search = view.search;
  if (search === null) return view.unreadable > 0 ? 1 : 0;
  if (search.type !== "found") return 1;
  return (search.results.unreadable > 0 ? 1 : 0) + (hasNothing(search.results) ? 1 : 0);
}

// The place of each item's row in `view`, counted down the list as it is
// drawn, and how many places there are in all: the day's line and the
// list's line, each where there is one; what a search says before its rows
// (that it is asked for, why it did not come, that items could not be read,
// that nothing was found), or that items of the pages could not be read;
// then each day's title and its rows. A row's `moves` is its item's `rev`,
// so that a row drawn anew for another version of its item is held as one
// whose words changed, and its `writes` are what `historyActions` offers on
// it. Each item has one row: the days list an id once.
export function historyPlaces(view: HistoryView): { rows: PlacedRow[]; places: number } {
  const rows: PlacedRow[] = [];
  let place = (view.today === null ? 0 : 1) + (view.line === null ? 0 : 1) + linesBefore(view);
  for (const day of view.days) {
    place += 1;
    for (const item of day.items) {
      rows.push({ id: item.id, place, moves: item.rev, writes: historyActions(item).map(writeWord) });
      place += 1;
    }
  }
  return { rows, places: place };
}
