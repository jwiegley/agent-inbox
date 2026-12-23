// One session for a pairing (the design, 7.3, 7.4, D14, P9 and section 8):
// what the stream's and the item's screens stand on, from a pairing's open to
// its end. Of the native InboxApp it ports the refresh, the item read whole,
// the links, the swipes' log, the purge, presence, the tick, the chats, and
// the fleet's frames, ticks and purges.
//
// The stream's items. The cache keeps the unread stream alone, and deletes an
// item that leaves it (7.3). So the session keeps, in memory, the snapshot of
// every item of the unread stream, from the cache at `start` and then from
// each change's snapshots, and the newest snapshot of the last 200 items seen
// out of it, for their reasons and receipts. After `start` and after each
// change the stream model is given the stream's items, and the flow the
// snapshots it watches. The stream is not updated before a first sync has
// ended on an empty cache: a stream drawn empty would say what only a sync
// can say (7.4).
//
// What cannot be read. An item a change names as `unread` was updated on
// hera in a form this build could not read, after any snapshot of it the
// change brought: what the session holds of it, that snapshot included, is
// marked `superseded`, as the cache marks its own copy, so that it reads as
// needing the pane and takes no answer until a snapshot that can be read
// takes its place. After a resync the stream's items are exactly the ones the
// change brought; what the session held besides is kept among the items out
// of the stream, marked the same way, since hera holds another state of it.
//
// A copy of an item read whole before such a mark is not the item as hera
// holds it either, whatever its `rev`: the mark may come a second time, on a
// snapshot already marked, after a whole read brought a copy above it. So
// the session counts the marks of each item (`marksOf`): at each one it lets
// go of the copy the text cache and the rows hold of the item, and tells the
// screen that shows it; a read on its way that began before the mark gives
// nothing; and only a read begun after it brings a copy that is kept.
//
// Positron text is held in memory only, in the text cache and the rows'
// copies, and goes at every purge (C1.6): when the page is hidden, put away
// or frozen, and at the session's end. No time without input purges a page
// on screen (J208, John's choice of 2026-12-09, "Never drop it while
// visible"). A snapshot is
// kept in its withheld form whatever hera sent. No store written here holds
// any text of a Positron item: as the session takes a snapshot that turns an
// item Positron, it deletes the draft and the letter sheet's condition the
// store kept of it, whatever the flow and the kept letters hold in memory
// (7.3); and at its start it has the cache sweep the drafts and the outbox
// for every item the cache already holds as a Positron item
// (`Cache.sweepPositron`), since a record may have been written under such
// an item's id after the write that made it one here: a draft or a
// condition goes, and the title an answer waiting in the outbox was entered
// under becomes the item's id. That sweep is one transaction of its own,
// asked for before the session reads the outbox and waited for.
//
// The session belongs to one pairing. Once closed it sends nothing, and its
// four stores, the opened marks, the drafts, the outbox and the time log,
// refuse every write before a transaction is opened, so that nothing begun
// under the pairing that ended lands in the stores of the next.
//
// The other tabs. All tabs of a browser are one device on one database (the
// design, 7.8), and nothing tells a tab of what another tab wrote to the
// outbox. So each tick reads the outbox again into the flow's marks: a row
// says that its answer waits, or waits no more, within a second of another
// tab's making it so. It is a reading of the shared database and no
// coordination: an answer is sent at a flush, under its lock.
//
// Two things follow from it, which the design does not state. The reading is
// taken at the tick's own time, so 7.5's 600 s are judged at each tick as
// they are at a flush: a waiting answer, this tab's own or another's, goes
// under its run's review row within a second of the end of its 600 s, where
// it would otherwise wait there for the next flush or the next write of this
// tab to its outbox. And each reading is one read-only transaction on the
// store `outbox` (`Outbox.reading` of store/outbox.ts: one listing, of which
// the marks, the review and the counts are all made), once a second for as
// long as the tab is visible, with one tab open or several, and whatever the
// outbox holds.
//
// Ruled by the coordinator on 2026-11-18 (ruling A5 of this phase's
// pre-flight rulings, for its Task 33). The reading at every tick of a
// visible tab stands as built: its cost is accepted, and the parity pass
// folded its three reads into one transaction (Task 12); the beat is not
// slowed, and no notice goes between tabs for it. And the 600 s
// judged at a tick are wanted: a waiting answer goes under its run's review
// row at the first tick 600 s after its tap, which agrees with the rule that
// an answer older than 600 s is never sent without John's review.
//
// The reading is the flow's own (`refreshQueued`), made through this
// device's outbox (store/outbox.ts): a record given under another device is
// not listed, and an entry of which a send was tried, by this tab or by
// another, is in the store still and reads as waiting. With each reading the
// flow lets go of a write of this tab's whose entry left the outbox another
// way, so that too is now seen within a second. And the 600 s are judged
// twice, each for its own end: at the tick, for what John sees; and again
// for each entry as it is read under the lock at a send, for what is sent
// (item/answerFlow.ts).
//
// The chats (the system design's S7.8; the design, 7.3, 7.5 and P9). A chat
// has one model in a tab (chat/model.ts), made when its first screen takes it
// and kept while a screen holds it, and after that while a message it sent is
// still in its hold, so that the Undo of that hold still reaches its
// composer, and while a pane, a detail or a topic stands in the chat's place
// (`coverChat`), so that the half-typed words of a Positron chat, which no
// store may keep, stand when that side screen goes: through a hide of the
// page too, and until a reload (John's J59 and J66).
// The session is what a model stands on: its snapshots, its read
// of an item whole, its flow, stores and timers, and whether Positron text
// may be shown. After each change every model hears that hera was heard,
// and the ones the change names, by a snapshot of their chat, a message of
// it or as one whose latest word could not be read, and every one after a
// resync, are handed their own part of it. No store holds a chat's
// messages: a model reads them from hera. At a purge every model drops what
// hera served of a Positron chat, and the chats a screen shows read it
// again once the page may show it (`shows`).
//
// A chat that turns Positron (C1.6, C3.4). The cache's write of the chat's
// first Positron snapshot takes its waiting messages out of the outbox, in
// the same transaction, and hands them out once; after each change the
// session hands this device's on to the flow, which gives each text back to
// its chat's composer, in memory. And the flow asks the session whether a
// chat is held as Positron before anything of it is sent or stored: by the
// newest snapshot held, in the stream or out of it, so also where the cache
// keeps no record of the chat and where this window's write was not the
// one that swept the outbox.
//
// The fleet (C1.6, C2.4, C3.7, S13.13). A pairing has one model of the
// fleet (side/fleetModel.ts), made with the session over the session's own
// flow, clock and offline line, and read only while the page may show
// Positron text. The session hands it the stream's `fleet` frames, each
// return of the page to where it may show text, each return of the
// connection, and its ticks: the fleet's clock moves at every tick, and what
// is due is read at a tick only once the tick's read before it has ended, so
// that a read hera is slow to answer holds up no age and no grey. Nothing of
// the fleet's is awaited here: a slow read of the snapshot holds up no change
// of the stream. The fleet is memory only, and it is the first thing every
// purge empties.
//
// The panes (S6.9; the design, 7.8). A session's pane has one model in a
// tab, with the screen's model over it (side/pane.ts, side/paneScreen.ts),
// made when its first screen takes it and closed when its last screen has
// gone; the session is their one maker, so that no screen is handed a client.
// Every pane's screen model enters the one lease of the tab
// (side/paneLease.ts), which lets one view of the device read, and every
// read of a pane is told to that lease as it is asked, which tells the
// other windows when it was made (`{"t":"pane-read"}` on the channel). At a purge
// every open pane drops its text and leaves the lease, whether or not its
// screen follows `purges`; when the pairing ends each is closed and the
// lease stopped. An open pane is a view of the fleet too, from its first
// screen to its last: the fleet's snapshot says its session's host, where
// no item does, and whether its session is a Positron one, which the page's
// title is judged by, so the snapshot is read for it as for any fleet view.
//
// The history and the router review (S5.4, S12.1; the design, 7.3). A
// pairing has one model of the read history (history/model.ts) and one of the
// router review (side/review.ts), each made with the session over the
// session's own flow and offline line, and each memory only. The history is
// handed each change's snapshots, so that what leaves the stream joins it
// with no read, and is told to compose itself anew at each change that
// carries a health and once for each minute of the clock, by which a day's
// title turns at midnight and an item that has passed its three days leaves
// the list. Its reads wait for no state of the engine: a showing asks hera
// at once, and the engine's state decides its line alone. Both are emptied at every purge, and so when the
// pairing ends: nothing hera served for them outlives one.
//
// What a reload would lose (the design, 9.3). The page reloads by itself for
// an update only when nothing is to lose (app/update.ts), and the session
// says its part of that (`loses`): whether a write is in its hold or on its
// way, whether a composer or a sheet holds text, the flow keeps words for a
// Positron chat's next composer or a letter sheet's words are kept, and
// whether the outbox is empty. And it says whether a draft of a Positron
// chat or item, in a composer or kept so by the flow, or a Positron item's
// letter sheet, is held (`positronDraftHeld`), which no store keeps and
// John's own Reload would drop, and which of its two questions that Reload
// asks first
// (`reloadDrops`): the letter chosen on a personal item's letter sheet is in
// memory alone too, and has the question of its own. That sheet's condition
// is in the store of drafts (the parity pass's Task 30), comes back after a
// reload, and by itself asks nothing.
//
// The development check of the served digests (C5.1; the design, 7.6 item
// 5). The engine checks each item a sync brings. The items the session reads
// from hera itself are checked here, under the same switch: the item read
// whole, which is the version the item's screen shows, the rows' Positron
// text, and the item a link's tag names.
import { ChatModel } from "../chat/model";
import { openSessionChat } from "../chat/sessionChat";
import { StandingRefusals } from "../chat/standing";
import type { SessionChatOpened } from "../chat/sessionChat";
import { sameServedDigest, servedDigestDiffers } from "../digest";
import { AnswerFlow, unsentLine } from "../item/answerFlow";
import type { FlowMarks, FlowResult } from "../item/answerFlow";
import { ItemCopies } from "../item/copies";
import type { Shown } from "../item/copies";
import { carriedFrom } from "../item/carried";
import { Checks } from "../item/checks";
import { FormAnswers, isBridged, stepItem } from "../item/wholeForm";
import type { FormAnswer } from "../item/wholeForm";
import { FieldAsked } from "../item/fieldAsked";
import { deviceCanAct } from "../item/canAct";
import { submitOnly } from "../stream/submits";
import { heldChatReturns } from "../item/escapeAction";
import type { HeldChatReturn } from "../item/escapeAction";
import { HistoryModel } from "../history/model";
import { holdMs } from "../item/hold";
import { asksForWords } from "../item/replyText";
import { KeptLetters } from "../item/sheets";
import * as L from "../lines";
import { HereNotifier } from "../notifyHere";
import { PeekedItems } from "./peeked";
import type { HerePort } from "../notifyHere";
import { GatewayError } from "../net/client";
import type { GatewayClient } from "../net/client";
import { flagSession, postMessage, presence, readItem, readItemByTag, readItems } from "../net/endpoints";
import type { Endpoint } from "../net/endpoints";
import { PresenceVoice } from "../net/presence";
import type { Connection, SyncChange, SyncState } from "../net/sync";
import { Cell } from "../observe";
import type { ChannelPort, LockPort } from "../ports";
import { PositronRowFetch, ROW_FETCH_PACE_MS } from "../positron/rowFetch";
import { PositronTextCache } from "../positron/textCache";
import { judged, sameSettings, settingsChanged } from "../settings/rules";
import { paneSessionOf, shownSession } from "../side/detailScreens";
import { FleetModel } from "../side/fleetModel";
import { PaneModel } from "../side/pane";
import { PaneLease } from "../side/paneLease";
import { PaneScreenModel } from "../side/paneScreen";
import { QuickSays } from "../side/quickSays";
import { ReviewModel } from "../side/review";
import type { FleetShown } from "../side/shown";
import type { Cache, CacheSnapshot } from "../store/cache";
import { DraftStore } from "../store/drafts";
import { MarksStore } from "../store/marks";
import { Outbox, entriesOf } from "../store/outbox";
import { DEFAULT_SETTINGS } from "../store/settings";
import type { Settings, SettingsStore } from "../store/settings";
import { TIMING_MAX_AGE_MS, TimingLog } from "../store/timing";
import type { TimingRecord } from "../store/timing";
import { DealtCounts } from "../stream/dealt";
import { unheardLine } from "../stream/freshness";
import { fullSwipeEnabled } from "../stream/fullSwipe";
import { glanceOfFleet } from "../stream/glance";
import type { GlanceLine } from "../stream/glance";
import { NO_MARKS, sectionOf } from "../stream/local";
import type { LocalState } from "../stream/local";
import { StreamModel } from "../stream/model";
import type { ChatMessage } from "../wire/events";
import type { Health } from "../wire/health";
import { isTag, newUuid } from "../wire/ids";
import { withheldForm } from "../wire/item";
import type { Item } from "../wire/item";

// How long the session remembers a review it submitted by itself: one that comes back open within it was undone or not delivered, and is listed.
const AUTO_SUBMIT_MEMORY_MS = 60_000;
// For how long after a write of this page's own on a form its review is this page's to submit at once: the review
// follows the last question's answer by the hold and hera's few seconds.
const OWN_STEP_MS = 30_000;
// How long a page that did not answer the form's last question waits before it submits the review, and how much
// longer at the most, by a share that each page draws for itself: the page he answered on has submitted by then, and
// hera's word of that has taken the review out of this page's stream, so that one submit reaches hera and no other
// page says `Already answered`. A review that no page of his stepped to, one answered at the terminal up to its
// review, is submitted by whichever page's wait ends first.
const OTHERS_WAIT_MS = 2_000;
const OTHERS_SPREAD_MS = 1_500;
import type { JsonValue } from "../wire/json";
import type { Counts } from "../wire/sync";
import { Arrival } from "./arrival";
import { ItemReads, herasWait, onceMoreAfterHerasWait, writeTarget } from "./itemReads";
import { reloadDrop } from "./update";
import type { LoseInputs, ReloadDrop } from "./update";

// What a session is given: the page's database, the client and the cache of
// the pairing in force, the store of John's settings, the browser's locks and
// its channel between tabs, the device the pairing made, the zone the page
// shows its times in, the clock, `sleep`, which waits out the time between
// two reads of a pane and rejects when its signal aborts, and the page's
// timers, by which a chat's model sets its view again once its bottom's
// controls have waited their time; and `onFault`, which is handed what a
// listener of the answer flow's cells threw, a fault of the page's own that
// the flow keeps from unwinding a write (item/answerFlow.ts), what a chat's
// model threw as it was handed a change or a purge, which keeps no other
// chat from it, and what a listener of the fleet's model or of a pane's, or
// a viewer of the pane's lease, threw, and what a read of the fleet's
// rejected with. And C5.1's check, as the engine is given it (net/sync.ts):
// `checkDigests` says whether it is on, asked before each item, and is off
// when left out; `onDigestMismatch` is told the id of each item whose served
// digest is not the one the page computes.
export interface SessionDeps { db: IDBDatabase; client: Pick<GatewayClient, "call">; cache: Cache; settings: SettingsStore; locks: LockPort;
  channel: ChannelPort; deviceId: string; timeZone: string; now: () => number; sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  setTimeout: (fn: () => void, ms: number) => unknown; clearTimeout: (id: unknown) => void; onFault?: (error: unknown) => void;
  checkDigests?: () => boolean; onDigestMismatch?: (itemId: string) => void;
  // A time of hera's on the device's clock, as the engine measured the two
  // (net/herasClock.ts): handed to the flow and to each chat's model, which
  // read a hold's end and a sync's time through it. Left out, hera's times
  // are taken as the device's own.
  onDevice?: (herasMs: number) => number;
  // Whether the Positron text of every row the page draws is asked for, the
  // stream's and the History's, as a sync or a page brings their items:
  // what the page does. With false only the stream's rows on screen are
  // asked for, at the tick, as before the owner's word of 2026-11-30: a
  // test of another matter has it so, and scripts no read of hera's for
  // rows it does not look at.
  rowsAtOnce?: boolean;
  // The browser's side of the notifications the page raises by itself
  // (J224; core/notifyHere.ts). Left out or null, as in a page that was
  // handed none, the session raises nothing and Settings draws no switch.
  here?: HerePort | null;
  // Whether this browser holds a subscription of web push, asked at that
  // moment (J238; core/push.ts, `holds`): the page raises no notification of
  // its own while it does. Left out in a page that has no web push.
  pushed?: () => Promise<boolean> }

// What a link's tag came to (D14): the item it names; no item, for a tag out
// of form and one hera does not hold; hera refused the read for its rate, a
// second time or with a wait past a few seconds, and `line` is its own
// reason; or hera could not be asked.
export type OpenResult = { type: "item"; id: string; tag: string } | { type: "noItem" } | { type: "refused"; line: string } | { type: "offline" };

// The line of a link that opens nothing, which the screen it was to open
// shows: that hera holds no such item; hera's own reason where it refused
// the link for its rate, since hera was reached and the device is not
// offline; and else that the item opens when hera answers.
export function linkLine(result: Exclude<OpenResult, { type: "item" }>): string {
  switch (result.type) {
    case "noItem": return L.noItemForThatLink;
    case "refused": return result.line;
    case "offline": return L.offlineThatItemOpens;
  }
}

// What a whole read of an item came to (`whole`): the item, null where none
// came; whether hera was heard as it came; and, only where hera refused the
// read for its rate, twice or with a wait past a few seconds, hera's own
// line for that, which the asker says where John is looking at the item,
// and with it `waitS`, the wait hera named with that refusal, in seconds,
// where it is one a read waits out (`herasWait`), and null for a longer one
// and for none: the screen that shows the item asks once more after it
// (item/screenModel.ts).
export interface WholeRead { item: Item | null; live: boolean; refused?: string; waitS?: number | null }

// What the tag of an item came to (`tagOf`): the tag, or the line that says why none could be had.
export type TagFound = { tag: string; line: null } | { tag: null; line: string };

// What the page shows now, as only its screens know it (app/update.ts): the
// route in front, whether something stands over that route's root, and
// whether a sheet is open; and, where the page's start can say it, whether
// any field of the page holds text (`typing`): a search, a quick reply half
// written, a composer or a sheet whose text the session does not hold.
export type ScreenNow = Pick<LoseInputs, "route" | "overRoot" | "sheetOpen"> & { typing?: boolean };

// How many items out of the stream the session keeps the newest snapshot of.
const DEPARTED_KEPT = 200;

// A minute of the clock: the history is composed anew once for each.
const MINUTE_MS = 60_000;

// How long the stream's passing line shows.
const LINE_MS = 2_000;

// A read of one item that brought nothing while hera was not heard.
const NOTHING_READ = { item: null, live: false } as const;

// The reason of the refusal `error` where it is one for the rate, a 429, as
// it stands: the line of a read that hera refused so, for whoever shows it.
// Null for every other failure.
function rateLine(error: unknown): string | null {
  return error instanceof GatewayError && error.kind === "refused" && error.status === 429 ? error.refusal?.error.reason ?? null : null;
}

// What an open pane shows of the fleet, as the fleet's model counts its
// views: the snapshot alone, as the Fleet itself, which names no session.
const PANES_FLEET_VIEW: FleetShown = { type: "fleet" };

// The connection before the engine has said anything of it: never heard, never synced, nothing wrong.
const NO_CONNECTION: Connection = { lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null };

// A chat open in this tab: its one model, and how many screens hold it.
interface OpenChat { model: ChatModel; screens: number }

// A pane open in this tab: its screen's model, over the one model of the pane, and how many screens hold it.
interface OpenPane { screen: PaneScreenModel; screens: number }

// The states of an item that is out of the stream because a write of his own to it is held, is being sent, is kept to be tried again or
// was not delivered when the tries ended (C1.4, C8.21): it may come back under the same digest, and what the page keeps for its coming back
// stays. Held: his Undo, of his answers or of a Mark read. Sending: hera's refusal. Delivering: a try that ends the tries. Undelivered: the
// notice's Answer again, or the session's call that is pending still (CC-167); hera has let his answers' words go by then, and the page's
// are the only ones.
//
// The other states that hera serves out of the stream (the gateway's lifecycle.py, `stream_of`: every state but open, uncertain,
// not_applied and a refused one whose question is open, which keep the item in its run, where nothing here lets anything go):
// awaiting_confirmation is a router card's answer alone (executors/router.py), and a router card says no questions of a form; answered,
// policy, defaulted, resolved_elsewhere, answered_on_discord, cleared and done_for_now close the item; marked_read is his own putting
// away of the question, which comes back 30 minutes on (J241) and is then answered from its first question.
const OWN_WRITE_OUT: ReadonlySet<string> = new Set(["held", "sending", "delivering", "undelivered"]);

// hera's refusals of a form's one write after which his answers are of nothing he can submit again (the forms' design, A4; `formWrite`).
const ANSWERS_GONE: ReadonlySet<string> = new Set(["item_changed", "not_found", "already_answered", "not_answerable"]);

// The snapshot as the session may keep it: a Positron item's in its withheld
// form, whatever hera sent (C1.6), as the cache keeps it.
function kept(item: Item): Item {
  return item.positron && !item.withheld ? withheldForm(item) : item;
}

// Whether a message of the channel tells that the settings' record was
// written, `{"t":"settings"}`: the channel is every tab's, for whatever the
// tabs tell each other, and a message of any other shape is not this one.
function settingsTold(message: JsonValue): boolean {
  return typeof message === "object" && message !== null && !Array.isArray(message) && message["t"] === "settings";
}

// Whether two feeds of the stream hold the same snapshots, in the same order.
function sameItems(a: readonly Item[], b: readonly Item[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

export class InboxSession {
  readonly stream: StreamModel;
  readonly flow: AnswerFlow;
  readonly timing: TimingLog;
  // The flow's marks and the opened marks, as the stream last took them.
  readonly local = new Cell<LocalState>(NO_MARKS);
  // hera's counts as John reads them (`counts`): what the page's navigation and its title draw by.
  readonly shownCounts = new Cell<Counts | null>(null);
  // The list's own order by its items, as the stream's screen last drew it
  // (J104; StableStream's `places`): the screen says it at each drawing, and
  // it stays as last said while no list is drawn, as in one pane while an
  // item's screen is in front. The pass of an item's screen goes on through
  // the stream in this order (core/item/pager.ts); empty before any list was
  // drawn, when the pass goes in the stream's own.
  listed: readonly string[] = [];
  // John's settings: the ones he has not changed until `start` has read the store.
  readonly settings = new Cell<Settings>(DEFAULT_SETTINGS);
  // Whether a row's full swipe answers (S5.6): fullSwipeEnabled over the
  // settings and the log's last 30 days, judged at `start`, at each change of
  // the settings, and after each swipe answer and each correction. The first
  // verdict that turns it off under `automatic` is recorded in the settings
  // as the trip, with its counts.
  readonly fullSwipe = new Cell<boolean>(true);
  // Counts the times another tab told this one that the settings' record was
  // written (`settingsWritten`): the theme, which is no part of what the
  // session judges, follows it.
  readonly settingsHeard = new Cell<number>(0);
  // The notifications this page raises by itself for a new row of the Inbox
  // (J224; core/notifyHere.ts), whose switch is `notify_here` of the
  // settings; null in a page that was handed no port for them. The session
  // tells it the rows after each update of the stream, whether hera is
  // heard, each item he opens, and each change of the settings.
  readonly notify: HereNotifier | null;
  // The items a hidden page's listener brought (`peek`; net/listen.ts), each
  // the latest of its id, as the session may keep one: a Positron item's in
  // its withheld form. Memory only. They are no part of what the session
  // holds of the stream: nothing reads them but the rows told to `notify`,
  // and they go once the engine is heard anew, whose own events have brought
  // them by then.
  readonly #peeked = new PeekedItems();
  // The list's rule for a row, applied to the items held with the peeked ones over them: made at the first peek.
  #peekModel: StreamModel | null = null;
  // How many rows the Inbox would list with the peeked items over the held
  // ones, by that same rule: the number of the rows told to `notify`, for as
  // long as a peeked item stands, and null while none does. It is what the
  // page's title and the tab's icon carry in the place of the list's own
  // number (ui/App.tsx; `listedCarried` of app/nav.ts), so that a tab in the
  // background says how many rows wait, and not how many waited as it was
  // hidden (John's report of 2026-12-17: no count on the tab, and a row the
  // moment he pressed it). A number and no word: a Positron item is counted
  // as a row, by its id, and nothing of it is read for the count.
  //
  // It stands through the showing of the page, until the engine is heard
  // anew, as the peeked items do: the list's own number is the number of
  // the hiding until the sync has brought the rows, and a title given that
  // at once would fall and rise again within the sync. It is null in a page
  // that listens to nothing: one whose choice of notifications is `Off`. A
  // page listens under either other choice (CC-206; the app's `#listen`):
  // for its own notifications, or, where the browser holds a subscription
  // of web push, for this count alone.
  readonly hiddenListed = new Cell<number | null>(null);
  // The Positron copies of the rows on screen, with their text, by item id: memory only.
  readonly rowCopies = new Cell<ReadonlyMap<string, Item>>(new Map());
  // The stream's passing line, which whoever sets it shows for 2 s: `tick` ends it.
  readonly line = new Cell<string | null>(null);
  // The field of a typed answer that the list asked for, for the item's screen to give the focus (item/fieldAsked.ts).
  readonly fieldAsked = new FieldAsked();
  // The boxes he has checked on each question that takes several of its options, for the question's screen (item/checks.ts).
  readonly checks = new Checks();
  // His answers to the questions of each form that is answered whole, for the form's screen (item/wholeForm.ts; J221), and what he has entered of
  // a question of Pi's question bridge and not sent (CC-236): in memory alone. A Positron form's go at a purge of Positron text (`purge`), an
  // item's once it has left the stream for good (`#place`), and all of them when the pairing ends (`close`).
  readonly forms = new FormAnswers();
  // Counts the purges: a screen that holds Positron text drops it when this moves.
  readonly purges = new Cell<number>(0);
  // What John chose and typed in a steward's letter sheet, by item id, while
  // that sheet is away: in memory, and a Positron item's goes at the purge.
  // A personal item's condition is in the store of drafts too, and outlives
  // a reload, until its sheet is sent or its item leaves the stream; the
  // letter never is.
  readonly letters: KeptLetters;
  // Whether a sync has ended on what the stream shows: false before the first
  // sync on a cache no sync has confirmed, and from a resynced change until
  // the next change that reaches hera's head, so that `Stream clear` is never
  // read off a cache that was just replaced or emptied.
  readonly synced = new Cell<boolean>(false);
  // Whether the page may show Positron text now (C1.6), `holdsText` as a
  // cell: while the page is visible, and never once the session is closed,
  // however long John makes no input (J208). A screen pushes a chat only
  // while it is true, so that a call that comes back once the page is
  // hidden opens no chat that would read Positron text after the purge; and
  // each time it turns true, as the page comes to the front, the Positron
  // chats that a screen shows are read again, and the model of an item's
  // screen and the lists of pinned questions look again at it.
  readonly shows = new Cell<boolean>(false);
  // How many changes the session has taken from the engine (`changed`), told
  // once each is taken whole. A screen that draws an item out of the stream,
  // as the item's own screen does of the one John answered and of those he
  // marked read in its pass, looks again at each: hera's later word of such
  // an item, its reason or the state it settled in, changes neither the
  // stream's rows nor the device's marks, and nothing else would say it came.
  readonly changes = new Cell<number>(0);
  // The held Chat whose chat was pushed over the screen of the item it was
  // asked on, in memory: null while none was. The screen that pushes a chat
  // sets it, to null for a chat opened unheld, and the Undo that takes the
  // screen back to the item clears it (`undoInChat`).
  readonly heldChatPushed = new Cell<HeldChatReturn | null>(null);
  // The fleet of this pairing (S10): memory only, read while the page may
  // show Positron text, and emptied first at every purge.
  readonly fleet: FleetModel;
  // What came of each line he sent a session at one press, by a link of the
  // fleet's summary or by Resume all (J198, J266): memory only.
  readonly says: QuickSays;
  // The read history of this pairing (S5.4): memory only, handed what leaves
  // the stream at each change, and emptied at every purge.
  readonly history: HistoryModel;
  // The router review of this pairing (S12.1): memory only, and emptied at every purge.
  readonly review: ReviewModel;
  // The tab's one lease of the lock `pane`, which every pane's screen model enters (7.8).
  readonly paneLease: PaneLease;
  // The page's sleep, which a pane's model waits by between two reads.
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;

  readonly #client: Pick<GatewayClient, "call">;
  readonly #cache: Cache;
  readonly #settingsStore: SettingsStore;
  // The channel between the browser's tabs, on which a write of the settings' record is told.
  readonly #channel: ChannelPort;
  // How many writes of the settings' record this session has on their way.
  #keeping = 0;
  readonly #now: () => number;
  readonly #deviceId: string;
  readonly #timeZone: string;
  // A time of hera's on the device's clock (SessionDeps' `onDevice`), for the chats' models.
  readonly #onDevice: ((herasMs: number) => number) | undefined;
  readonly #setTimeout: (fn: () => void, ms: number) => unknown;
  // Whether every drawn row's text is asked for as its item comes, and not the rows on screen at the tick alone (SessionDeps).
  readonly #rowsAtOnce: boolean;
  // The items whose row's text was asked for since the last purge: while its row is not on screen, such an item is asked for no second time (`#drawnRows`).
  readonly #askedBehind = new Set<string>();
  readonly #clearTimeout: (id: unknown) => void;
  readonly #fault: (error: unknown) => void;
  readonly #digestsChecked: () => boolean;
  readonly #digestMismatch: (itemId: string) => void;
  readonly #marks: MarksStore;
  readonly #drafts: DraftStore;
  readonly #outbox: Outbox;
  readonly #text = new PositronTextCache();
  // hera's line for the last read of an item that she refused, by the item's id (`refusedRead`).
  readonly #refusedReads = new Map<string, string>();
  // The whole reads of items: one read for every asker of an item, and the copy that landed until something says the item changed (itemReads.ts).
  readonly #reads: ItemReads;
  readonly #rows = new PositronRowFetch();
  readonly #voice: PresenceVoice;
  // The snapshot of every item of the unread stream, by id.
  #inStream = new Map<string, Item>();
  // The newest snapshot of each item seen out of the stream, by id, the latest seen last: DEPARTED_KEPT at most.
  readonly #departed = new Map<string, Item>();
  // The counts and the health hera last sent, or the cache held at the start.
  #counts: Counts | null = null;
  #health: Health | null = null;
  // The items John has dealt with on this device that hera's counts still
  // count (J100; stream/dealt.ts), and whether hera's counts have come since
  // it was last told what the session holds.
  readonly #dealt = new DealtCounts();
  #countsHeard = false;
  // The refusals of a chat's send that do not end by themselves, as hera's health and its refusals on this page say
  // them: every chat's model asks it why a send would be refused now, and tells it of each refusal (chat/standing.ts).
  readonly #standing = new StandingRefusals(() => this.#health);
  // The items John has opened.
  #opened: ReadonlySet<string> = new Set();
  // The sessions whose chat a press of the fleet's summary is writing into now, each with how many presses are out (`quickSay`); and their ids,
  // as the list has them.
  readonly #pressing = new Map<string, number>();
  #quiet: ReadonlySet<string> = new Set();
  // What `local` was last made from, so that it is made again only when one of the four has changed.
  #localOf: { marks: FlowMarks; opened: ReadonlySet<string>; quiet: ReadonlySet<string>; flags: boolean } | null = null;
  // Whether the stream may be updated: not before a first sync has ended on an empty cache (7.4).
  #mayShow = false;
  // What the stream was last updated with: it is never given the same again.
  #fed: { items: Item[]; counts: Counts | null; health: Health | null; local: LocalState } | null = null;
  // The engine's state by its name and its connection, as connectionChanged last said, and whether the page is visible.
  #state: SyncState["name"] = "hidden";
  // The engine's arrival at hera, which a press made before it waits for (arrival.ts).
  readonly #arrival: Arrival;
  #connection: Connection = NO_CONNECTION;
  #visible = false;
  // When `line` ends; null while it shows none.
  #lineUntilMs: number | null = null;
  // The swipe answers on their way, by answer id, and those of them John undid before they came back.
  readonly #swipes = new Set<string>();
  readonly #undoneSwipes = new Set<string>();
  // The reads that wait out a 429: each goes again at the first tick at or after its time.
  #waits: { dueMs: number; go: () => void }[] = [];
  // Whether a flush is on its way, and whether another was asked for meanwhile.
  #flushing = false;
  #flushOwed = false;
  // Whether a tick's reading of the outbox is on its way.
  #rereading = false;
  // How often each item was marked as superseded since the session began, by id (`marksOf`). Memory only, ids alone.
  readonly #supersessions = new Map<string, number>();
  // The engine's count of what it could not read, as the session was last told it (`couldNotRead`).
  #unreadable = 0;
  // The chats open in this tab, by id: one model each, kept while a screen holds it, a hold of a message it sent is pending, or the chat is covered.
  readonly #chats = new Map<string, OpenChat>();
  // The chats the item's screen has in front, each under its own screen or under a side screen, by id, as that screen says (`coverChat`).
  readonly #covered = new Set<string>();
  // The panes open in this tab, by their session's id: one screen model each, kept while a screen holds it.
  readonly #panes = new Map<string, OpenPane>();
  // Whether a tick's read of what the fleet is due is on its way: no tick begins another until it has ended.
  #fleetReading = false;
  // The minute of the clock, counted from the epoch, in which a tick last had the history compose itself anew.
  #historyMinute: number;
  // Who is told of each item to which hera refused a write because it changed, or whose latest word could not be read (`onItemChanged`).
  readonly #changedListeners = new Set<(itemId: string) => void>();
  // Who is told of each write an Undo takes, by what the write was to (`onUndone`).
  readonly #undoneListeners = new Set<(target: string) => void>();
  // Ends the session's own subscriptions.
  readonly #unsubscribe: (() => void)[];
  #closed = false;

  constructor(deps: SessionDeps) {
    const { db, client, now } = deps;
    this.#client = client;
    this.#cache = deps.cache;
    this.#settingsStore = deps.settings;
    this.#channel = deps.channel;
    this.#now = () => now();
    this.#deviceId = deps.deviceId;
    this.#timeZone = deps.timeZone;
    this.#onDevice = deps.onDevice;
    // The page's timers refuse to run as members of another object: each is called by its own name.
    const { sleep, setTimeout, clearTimeout, onFault } = deps;
    this.sleep = (ms, signal) => sleep(ms, signal);
    this.#setTimeout = (fn, ms) => setTimeout(fn, ms);
    this.#rowsAtOnce = deps.rowsAtOnce !== false;
    this.#clearTimeout = (id) => clearTimeout(id);
    // At the bound's end no state of the engine changes: the screens are told to look again by the session's own count.
    this.#arrival = new Arrival({ setTimeout: this.#setTimeout, clearTimeout: this.#clearTimeout, over: () => this.#guarded(() => this.changes.set(this.changes.get() + 1)) });
    this.#fault = (error) => onFault?.(error);
    const { checkDigests, onDigestMismatch } = deps;
    this.#digestsChecked = () => checkDigests !== undefined && checkDigests();
    this.#digestMismatch = (itemId) => onDigestMismatch?.(itemId);
    this.#marks = new MarksStore(db, this.#now);
    this.#drafts = new DraftStore(db);
    // By the newest snapshot the session holds of the item, in the stream or out of it, as the flow is told of a chat.
    this.letters = new KeptLetters({ drafts: this.#drafts, heldAsPositron: (itemId) => this.stored(itemId)?.positron === true });
    this.#outbox = new Outbox(db, deps.deviceId);
    this.timing = new TimingLog(db, this.#now);
    // The page is hidden until setVisible says otherwise, and the log counts no time meanwhile.
    this.timing.paused();
    this.stream = new StreamModel(this.#now);
    this.stream.whole = (item) => this.#wholeOf(item);
    const here = deps.here ?? null;
    this.notify = here === null ? null : new HereNotifier({
      port: here, locks: deps.locks, kept: () => this.settings.get().notify_here, keep: (on) => this.saveSettings({ ...this.settings.get(), notify_here: on }),
      now: this.#now, ...(deps.pushed === undefined ? {} : { pushed: deps.pushed }), onFault: this.#fault,
    });
    this.#reads = new ItemReads({
      read: (id) => this.#readWhole(id),
      // No Positron item, whose text the text cache alone holds (C1.6); nothing that came while hera was not heard; and no copy the snapshot held stands against.
      mayKeep: (item) => !item.positron && this.#state === "live" && !this.#standsAgainst(item),
    });
    this.flow = new AnswerFlow({
      // Each write of the flow's to an item ends the copy held of that item, as it begins and as it is answered.
      client: { call: (endpoint, signal) => this.#writing(endpoint, () => client.call(endpoint, signal)) }, outbox: this.#outbox, drafts: this.#drafts, locks: deps.locks,
      // The page's sleep, for an answer's one more try (the flow's `again`): its bound, and the wait hera's door names.
      sleep: (ms) => sleep(ms, new AbortController().signal),
      // The hold, read at every tap, so that the setting reaches the next write (S6.6, E17).
      holdMs: () => holdMs(this.settings.get().hold_seconds, this.settings.get().double_hold),
      // Offline is every state of the engine but `live`.
      offline: () => this.#state !== "live",
      // But a press made while the engine is on its way to hera, as in a document's first moments, waits for it to say where it stands (arrival.ts).
      arriving: () => this.#arrival.wait(),
      now: this.#now, onDevice: deps.onDevice, timeZone: deps.timeZone, deviceId: deps.deviceId,
      onUndo: (answerId, target) => this.#undoTold(answerId, target),
      onItemChanged: (itemId) => this.#tellChanged(itemId),
      onFault: this.#fault,
      // By the newest snapshot the session holds of the chat, in the stream or out of it.
      heldAsPositron: async (chatId) => this.stored(chatId)?.positron === true,
      // What a session asks in the stream now: what a flag on it takes out of the list at his press (J272).
      ofSession: (sessionId) => [...this.#inStream.values()].filter((item) => item.asker.session_id === sessionId),
      // The channel between the tabs: an Undo's text the flow put back here is told on it, and another tab's telling is the
      // flow's to hear, for the chat's open composer (W7's decision 9).
      channel: deps.channel,
    });
    this.fleet = new FleetModel({
      call: (endpoint) => this.flow.call(endpoint),
      startChat: (sessionId) => this.startChat(sessionId),
      now: this.#now,
      offlineLine: () => this.offlineLine(),
      // While the page may show Positron text, so never once the session is closed.
      mayRead: () => this.#mayHoldText(),
      flagged: () => this.#flagged(),
      onFault: this.#fault,
    });
    this.says = new QuickSays({
      say: (sessionId, text, asCommand) => this.quickSay(sessionId, text, asCommand),
      lost: () => this.offlineLine(),
      // On the strip, by the goal's title, or by how many they are where one reason stopped several; and by `1 goal` once the fleet lists the session no
      // more, as after a purge, since a Positron session's title may be said no longer and no other place tells whose it was (C1.6).
      notSent: ([first, ...more], why) => {
        if (first === undefined) return;
        const listed = more.length === 0 ? this.fleet.session(first.id) : null;
        this.flow.pressNotSent(L.resume, listed === null ? { id: first.id, title: L.goals(1 + more.length), positron: false }
          : { id: first.id, title: first.title, positron: listed.positron }, why);
      },
      now: this.#now,
    });
    this.history = new HistoryModel({
      // With the signal of a search's ask, which the model aborts once John has typed past it.
      call: (endpoint, signal) => this.flow.call(endpoint, signal),
      flow: this.flow,
      timing: this.timing,
      // A decision undone is a correction of John's answer to its item, as Chat opened on it is (S5.6).
      corrected: (itemId) => this.#correct(itemId),
      // The last one heard, or the cache's at the start.
      health: () => this.#health,
      // Offline is every state of the engine but `live`: what the History's line says, and no condition of its reads.
      offline: () => this.#state !== "live",
      // While the page may show text: not hidden, so that nothing is read onto a page that is put away.
      mayRead: () => this.#mayHoldText(),
      offlineLine: () => this.offlineLine(),
      now: this.#now, sleep: this.sleep, timeZone: deps.timeZone,
      onFault: this.#fault,
    });
    this.#historyMinute = Math.floor(this.#now() / MINUTE_MS);
    // The History's rows are owed their Positron text as the stream's are, as each page of them comes.
    this.history.view.subscribe(() => this.#rowsChanged());
    this.review = new ReviewModel({ call: (endpoint) => this.flow.call(endpoint), offlineLine: () => this.offlineLine(), onFault: this.#fault });
    this.paneLease = new PaneLease({ locks: deps.locks, channel: deps.channel, now: this.#now, onFault: this.#fault });
    this.#voice = new PresenceVoice({
      locks: deps.locks, channel: deps.channel, now: this.#now,
      send: async (body) => {
        await client.call(presence(body));
      },
    });
    this.#unsubscribe = [
      // A row John just answered leaves as his own at once, before any snapshot that settles it (S6.5).
      this.flow.marks.subscribe((marks) => {
        // What this page has a write of its own out to, and when it last had (`#autoSubmit`).
        for (const id of marks.sending) this.#wroteAt.set(id, this.#now());
        this.#refresh();
      }),
      this.line.subscribe((line) => {
        this.#lineUntilMs = line === null ? null : this.#now() + LINE_MS;
      }),
      // The switch of the page's own notifications reads the settings, as kept here or as another tab wrote them.
      this.settings.subscribe(() => this.notify?.look()),
      // Another tab wrote the settings' record; a message of any other shape is its own listener's: a touch the voice's, a
      // pane's taking and a pane's read told the lease's, and an Undo told from another tab the flow's.
      deps.channel.subscribe((message) => {
        if (settingsTold(message)) void this.#hearSettings();
      }),
    ];
  }

  // Opens the session on what the cache held, before the engine's first
  // change: the stream's items, the counts and the health are the cache's;
  // the opened marks and the log's records past their 30 days go, and with
  // them what the drafts and the outbox hold of an item the cache holds as
  // a Positron item, a draft, a condition, a waiting message and a waiting
  // answer's title (`Cache.sweepPositron`; C1.6); the settings, the opened
  // marks and the outbox's marks are read, the outbox after that sweep, so
  // that the flow lists no title the sweep withheld; the full swipe is
  // judged; and the stream is shown, unless the cache is empty and no sync
  // has yet ended on it. It never rejects: a store that cannot be read reads
  // as one that holds nothing, and one that cannot be swept is swept by the
  // writes of the sync that follows.
  async start(snapshot: CacheSnapshot): Promise<void> {
    for (const item of snapshot.items) this.#take(item);
    this.#counts = snapshot.counts;
    this.shownCounts.set(this.counts);
    this.#health = snapshot.health;
    this.synced.set(snapshot.syncedAt !== null);
    const at = Math.round(this.#now());
    await Promise.all([this.#marks.prune(at).catch(() => undefined), this.timing.prune(at).catch(() => undefined),
      this.#cache.sweepPositron().catch(() => undefined)]);
    const [settings, opened] = await Promise.all([
      this.#settingsStore.read().catch(() => null),
      this.#marks.opened().catch(() => null),
      this.flow.start().catch(() => undefined),
    ]);
    if (this.#closed) return;
    if (settings !== null) this.settings.set(settings);
    if (opened !== null) this.#opened = opened;
    await this.#judge();
    if (this.#closed) return;
    // Only now, so that the stream's first update has the marks that were read.
    if (snapshot.syncedAt !== null || snapshot.items.length > 0) this.#mayShow = true;
    this.#refresh();
  }

  // One change of the engine, after the cache has taken what it names. The
  // counts and the health it carries are kept; its snapshots take their
  // places, in the stream or out of it; then each item whose latest word in
  // the change could not be read (`unread`) is marked as superseded, whether
  // or not the change brought an earlier snapshot of it, as a page of a
  // catch-up may; the stream is updated; the flow is shown the
  // snapshots it watches and the holds the change brought; the outbox is
  // flushed while hera is heard and the page is visible; the chats are told
  // (`tellChats`); and a `fleet` frame the change carries is handed to the
  // fleet, whose read of the snapshot is not waited for: a read hera is slow
  // to answer holds up no change of the stream.
  //
  // The history is handed the change's snapshots as soon as the session has
  // taken them, before any step whose listener may throw: one that left the
  // stream with a reason joins it, and any other leaves it (`departed`); a
  // resync's change, whose missed events were handed to nobody, has it read
  // hera's first page again (`resynced`). A
  // change that carries a health has it compose its lines anew, the
  // reconciliation's footer among them, and make the read a showing owed
  // (`refresh`). Nothing of either is awaited.
  //
  // The chats are told in a `finally` of every step that follows the taking
  // of the snapshots: from there on the session may hold a chat as
  // Positron's, and a listener that throws in one of those steps, of
  // `synced` or of the stream's, must not leave the chat's model holding it
  // as a personal chat (C1.6). The change fails for its caller all the same.
  async changed(change: SyncChange): Promise<void> {
    if (this.#closed) return;
    if (change.counts !== null) {
      this.#counts = change.counts;
      this.#countsHeard = true;
    }
    if (change.health !== null) this.#health = change.health;
    // A round that goes by a resync brings the open items anew: the page's own notifications are raised for none of its rows (notifyHere.ts).
    if (change.resynced) this.notify?.quietRound();
    if (change.resynced) this.#replace(change.snapshots);
    else for (const snapshot of change.snapshots) this.#take(snapshot);
    for (const id of change.unread) this.#supersede(id);
    this.history.departed(change.snapshots);
    // A resync brought none of the events between: the History reads hera's first page again, at once while it is in front.
    if (change.resynced) this.history.resynced();
    if (change.health !== null) this.history.refresh();
    try {
      if (change.serverTime !== null) {
        this.#mayShow = true;
        this.synced.set(true);
      } else if (change.resynced) {
        this.synced.set(false);
      }
      this.#refresh();
      this.#autoSubmit();
      if (change.resynced) this.flow.holdsMissed();
      this.flow.itemsChanged(this.#watched(), change.serverTime);
      this.flow.holdsChanged(change.holds, change.serverTime);
      if (this.#state === "live" && this.#visible) this.#flush();
    } finally {
      this.#tellChats(change);
    }
    if (change.fleet !== null) void this.fleet.frame(change.fleet).catch(this.#fault);
    // Last, so that a listener's throw keeps nothing above from the change:
    // the screen that shows an item whose latest word could not be read looks
    // again, though nothing of the stream may have changed for it.
    for (const id of change.unread) this.#tellChanged(id);
    this.changes.set(this.changes.get() + 1);
  }

  // The engine's state, by its name, with its connection, at each change of
  // either. Hera is heard only while the state is `live`, and each time it
  // becomes so the outbox's due answers go, and the fleet reads its snapshot
  // again while a fleet view is shown (C2.4). The connection is kept for the
  // line of a call that got no answer (`offlineLine`). Each time hera is
  // lost or heard anew the history publishes its view, so that its own
  // connection line stands or goes at that moment; and each time the engine
  // turns live the history makes the read a showing owed (`wentLive`),
  // and waits for neither the stream's first health frame nor the minute
  // (`changed` and `tick`, which make one that is owed then): a sync's own
  // health comes while the engine is still syncing, and C2.4 promises no
  // frame after it.
  connectionChanged(state: SyncState["name"], connection: Connection): void {
    const was = this.#state;
    this.#state = state;
    this.#connection = connection;
    // A press that waited for the engine goes on now, where it is on its way no longer (arrival.ts).
    this.#arrival.changed(state);
    // The engine is heard anew: its sync has brought what a hidden page's listener looked at, so the peeked items go, and the rows are the
    // stream's own again. They are told before the word that hera is heard, as a sync's rows are: nothing is raised for them.
    if (state === "live" && was !== "live" && this.#peeked.size > 0) {
      this.#peeked.clear();
      // The count of the rows is the list's own from here: the same number, where the sync brought what the listener looked at.
      this.hiddenListed.set(null);
      const marks = this.flow.marks.get();
      this.notify?.listed(this.stream.listedItems, [...marks.sending, ...marks.queued]);
    }
    // The page's own notifications are raised at once only for what comes while hera is heard (notifyHere.ts). The engine's word is
    // taken while the page is shown alone: a hidden page's engine has no stream, its last word was said as the page was hidden
    // (`setVisible`), and whether hera is heard there is the listener's to say (`peekHeard`), which no late change of the engine's
    // connection may unsay.
    if (this.#visible) this.notify?.heard(state === "live");
    // hera is heard no longer, or heard anew: an event may have been missed between, so no copy read before is hera's item for sure.
    if ((state === "live") !== (was === "live")) {
      this.#reads.forget();
      this.#guarded(() => this.history.connectionChanged());
    }
    if (state !== "live" || was === "live") return;
    this.#guarded(() => this.history.wentLive());
    this.#flush();
    void this.fleet.reconnected().catch(this.#fault);
    // hera is heard anew: the rows drawn from the cache meanwhile are owed their text.
    this.#rowsChanged();
    // And what a send was refused for before may hold no longer, as after a gateway started anew: nothing learned is
    // held to, and each chat's composer is drawn by what the health says now.
    this.#standing.forget();
    for (const open of [...this.#chats.values()]) this.#guarded(() => open.model.heardHera());
  }

  // The engine's count of the events and items it passed over because they
  // could not be read (net/sync.ts), at each change of it. A rise says that
  // an event came which could not be read. One that names its item marks it
  // (`changed`); one that names none says nothing of which item hera
  // changed, and the count does not tell the two apart: so no copy read
  // before now is the item as hera holds it for sure, and every copy ends
  // (itemReads.ts). A count that falls, as a resync sets it, ends nothing by
  // itself: the resync has ended every copy already.
  couldNotRead(count: number): void {
    if (count > this.#unreadable) this.#reads.forget();
    this.#unreadable = count;
  }

  // What a screen says of a call that got no answer (C11.7): the connection's
  // line as the freshness line would give it out of the state `live`, so the
  // clock's line, hera's refusal or a fault's where one stands, else
  // `Offline \u00B7 last synced {time}`, or `Offline` before any sync. It
  // never reads `Live`, whatever the engine's state: the call was not
  // answered.
  offlineLine(): string {
    return unheardLine(this.#connection, this.#timeZone);
  }

  // The newest snapshot seen of the item, in the stream or out of it; null for one the session has not seen.
  stored(id: string): Item | null {
    return this.#inStream.get(id) ?? this.#departed.get(id) ?? null;
  }

  // His words follow a question that its session asks again (item/carried.ts): where the words of a Reply that came
  // back are kept for an item that the session of `to` asked with the same words and that has left the stream, they
  // are `to`'s from now on. What the screen of a question that only his words answer asks as it comes to the item,
  // before it reads the item's draft.
  carryWords(to: Item): void {
    const from = carriedFrom(this.flow.sheetDrafts.get(), (id) => this.stored(id), to);
    if (from !== null) this.flow.adoptDraft(from, to);
  }

  // How often the session has marked the item `id` as superseded: hera held
  // a later version of it than any the page could read, at each of them. A
  // copy of the item read whole is the item as hera holds it only if its
  // read began after the latest of them: whoever keeps such a copy reads
  // this as it looks at the copy, and lets go of one read under a lower
  // count (ItemScreenModel; the session's own text cache and rows' copies).
  marksOf(id: string): number {
    return this.#supersessions.get(id) ?? 0;
  }

  // The counts hera last sent, or the cache held at the start, as John reads
  // them: less the items he has dealt with on this device that they still
  // count, so that a number changes at his press and not a round trip after
  // it (J100; stream/dealt.ts). null before either. The item screen's place
  // in the stream is of their `unread`, and its pass walks by their
  // unreachable hosts (S5.7, S6.10). `shownCounts` holds the same, for
  // whoever draws by it: the page's navigation and its title.
  get counts(): Counts | null {
    return this.#dealt.of(this.#counts);
  }

  // Whether `host` is one hera cannot reach, by the health she last sent or
  // the cache held at the start (C10.1 `hosts`): the hosts whose items the
  // stream gathers at their section's end (stream/model.ts), and whose
  // items' own bars offer no answer, since hera would refuse each with
  // `host_unreachable` (item/answerBar.ts). False for a host the health does
  // not name, and before any health is held. A health that changes it is
  // fed to the stream, whose view every screen of an item hears.
  hostDown(host: string): boolean {
    return (this.#health?.hosts ?? []).some((one) => one.host === host && !one.reachable);
  }

  // hera's line where she refused the last read of the item `id` whole
  // (`whole`), a 429 for the device's rate or a 404 for an item she holds no
  // more, as it stands; null where she refused none, once a later read of
  // the item was answered with the item, and after a purge. It is for the
  // bar of a Positron item whose text has not come (item/answerBar.ts,
  // `loading`): that bar reads `Positron item`, right as a wait, and after a
  // refusal no text is on its way. The askers of a read say the line of a
  // 429 on the page's passing line too, which stands two seconds.
  refusedRead(id: string): string | null {
    return this.#refusedReads.get(id) ?? null;
  }

  // Whether the page may hold Positron text now (C1.6): while it is
  // visible, and never once the session is closed. A screen asks for no
  // Positron item whole while it may not, since what came would not be kept.
  get holdsText(): boolean {
    return this.#mayHoldText();
  }

  // Tells `listener` of each item to which hera refused a write with 409
  // `item_changed`, by its id, once the flow has taken the refusal, and of
  // each item a change names as one whose latest word could not be read,
  // once the session has taken the change: either way the copy a screen
  // holds of the item is not what hera holds, and the screen that shows the
  // item reads it again. It gives back what ends the telling.
  onItemChanged(listener: (itemId: string) => void): () => void {
    this.#changedListeners.add(listener);
    return () => {
      this.#changedListeners.delete(listener);
    };
  }

  // Tells `listener` of each write an Undo takes, by what the write was to,
  // as the strip names it, at the press and before hera is asked (the
  // flow's `onUndo`), whichever screen the Undo was pressed on: an item's
  // screen that went on from that item comes back to it by this (J104),
  // though the Undo was the screen's of a chat its pass had come to. It
  // gives back what ends the telling.
  onUndone(listener: (target: string) => void): () => void {
    this.#undoneListeners.add(listener);
    return () => {
      this.#undoneListeners.delete(listener);
    };
  }

  // The item `id` whole, read with `GET /v1/items/{id}` (C3.2). A personal
  // item's answer is given as it came. A Positron item's goes into the text
  // cache, under the epoch read before the call, and is given from there: so
  // null when a purge came between, and while the page may hold no Positron
  // text. `live` says whether hera was heard when the answer came. An answer
  // to a read that began before the item was last marked as superseded
  // (`marksOf`) may be of the version before the one that could not be read:
  // it gives null, and nothing of it is kept.
  //
  // A 404 gives null. A read that hera refuses for its rate, with a wait of
  // a few seconds, is asked again once that wait has passed, at a tick, the
  // caller waiting meanwhile, and once only (`onceMoreAfterHerasWait`; the
  // ruling R2 of 2026-11-20): where the second try is refused too, or hera
  // asked for a longer wait, the read gives null and, as `refused`, hera's
  // own line for the refusal as it stands, with the wait that refusal named
  // where it is one a read waits out (`waitS`). The asker says the line
  // where John is looking at what it asked for, and keeps that the read is
  // owed (the review's F1): the session says nothing of itself, and asks no
  // third time, since an item read ahead is one John did not ask for. Any
  // other failure, an answer that is another item's among them, gives null
  // with `live` false.
  //
  // hera is asked once for every asker of one opening (itemReads.ts): a read
  // of the item that is out, begun under this asker's epoch and marks, is
  // this asker's too, and a personal item's copy that landed is given in
  // place of a read until something says that the item changed.
  async whole(id: string): Promise<WholeRead> {
    if (this.#closed) return NOTHING_READ;
    const epoch = this.#text.epoch, marks = this.marksOf(id);
    let fetched: Item;
    try {
      fetched = await this.#reads.whole(id, String(epoch) + "|" + String(marks));
    } catch (error) {
      if (this.#closed || !(error instanceof GatewayError) || error.kind !== "refused") return NOTHING_READ;
      if (error.status !== 404 && error.status !== 429) return NOTHING_READ;
      // hera was heard, and said no: her line is kept for the item's bar (`refusedRead`), whichever of the two it was.
      const said = error.refusal?.error.reason ?? null;
      if (said !== null) this.#refusedReads.set(id, said);
      // For its rate, in its own words, which the asker is given, with the wait hera named where a read waits one out.
      const reason = rateLine(error);
      return reason === null ? { item: null, live: this.#state === "live" } : { item: null, live: this.#state === "live", refused: reason, waitS: herasWait(error) };
    }
    if (this.#closed) return NOTHING_READ;
    this.#refusedReads.delete(id);
    const live = this.#state === "live";
    if (this.marksOf(id) !== marks) return { item: null, live };
    if (!fetched.positron) return { item: fetched, live };
    if (this.#mayHoldText()) this.#text.store([fetched], epoch);
    return { item: this.#text.item(id), live };
  }

  // The copy with its text that the session holds of the Positron item `id`
  // in memory (positron/textCache.ts), as a whole read or the rows' fetch
  // last brought it; null where it holds none, and while the page may hold
  // no Positron text. For a list whose panels draw nothing that copy may
  // lack, a detail's, which draws no context (chat/questions.ts): hera gives
  // a device 30 reads of an item a minute, and a detail opened again asks
  // for nothing the session still holds.
  //
  // Nothing is read and nothing is stored for it. The copy is of the text
  // cache's own epoch, since a purge empties the cache; it went when the
  // item was last marked as superseded (`#outdate`); and whoever takes it
  // judges its `rev` against the snapshot, as a row does (item/copies.ts).
  heldText(id: string): Item | null {
    return this.#mayHoldText() ? this.#text.item(id) : null;
  }

  // The one model of `chat` in this tab, for a screen that shows the chat:
  // made the first time, on `chat` as the screen has it, and the same model
  // for every screen after, each call counting one screen more, which its
  // `closeChat` counts off. A chat opened again before its model went keeps
  // it. Once the session has closed the model given is closed too, and is
  // not kept: it takes nothing and shows nothing more.
  //
  // A model that was kept is told, before it is handed over, that another
  // screen draws its bottom where that screen's controls stood
  // (`drawnAnew`), so that the very first drawing that has it reads the
  // wait: one kept for a pending hold, one whose hold has settled and that
  // no change has let go yet, one kept under a side screen (`coverChat`),
  // and one another screen still holds, for which both screens then wait
  // once: when one thing comes there, everything that remains is held. A
  // listener of the model's view that throws keeps no screen from its model.
  openChat(chat: Item): ChatModel {
    const open = this.#chats.get(chat.id);
    if (open !== undefined) {
      open.screens += 1;
      this.#guarded(() => open.model.drawnAnew());
      return open.model;
    }
    const model = new ChatModel(chat, {
      flow: this.flow, outbox: this.#outbox, drafts: this.#drafts,
      stored: (id) => this.stored(id),
      // The chat's own item, which John is looking at: hera's line for a read refused for its rate is said.
      whole: async (id) => {
        const read = await this.whole(id);
        if (read.refused !== undefined) this.line.set(read.refused);
        return read;
      },
      marksOf: (id) => this.marksOf(id),
      // Offline is every state of the engine but `live`.
      offline: () => this.#state !== "live",
      offlineLine: () => this.offlineLine(),
      mayShowPositronText: () => this.#mayHoldText(),
      now: this.#now, timeZone: this.#timeZone, onDevice: this.#onDevice,
      inputNoted: () => this.inputNoted(),
      setTimeout: this.#setTimeout, clearTimeout: this.#clearTimeout,
      standing: this.#standing,
    });
    if (this.#closed) model.close();
    else this.#chats.set(chat.id, { model, screens: 1 });
    return model;
  }

  // A screen that took the model of the chat `chatId` closed. Once the last
  // such screen has, the model goes when no hold of a message it sent is
  // pending and the chat is covered no longer (`coverChat`): at once, or
  // at the first change after the last of the holds settled, so that its
  // own Undo still reaches its composer meanwhile. A Positron chat's model
  // kept so, for its holds alone, is no composer: the words such an Undo
  // brings back are kept by the flow, in memory, for the composer the chat
  // opens next (John's J47; `releaseChats`).
  closeChat(chatId: string): void {
    const open = this.#chats.get(chatId);
    if (open === undefined) return;
    open.screens = Math.max(0, open.screens - 1);
    this.#releaseChats();
  }

  // The chat `chatId` is covered from now on (`covered`), or is so no
  // longer: a pane, a detail or a topic may stand in its place. The chat's
  // own screen goes while such a side screen stands, and gives its model
  // back (`closeChat`). While the chat is covered its model is kept as it
  // is and not closed, whether a screen holds it or not, so that the
  // half-typed words of a Positron chat, which live in that model alone,
  // and the messages it lists stand when the side screen goes (John's J59
  // of 2026-11-24). Through a hide of the page such a chat keeps its model
  // and John's words, by the rule of a Positron chat on screen, and what
  // hera served of it goes (his J66 of 2026-11-25). Until J208 the purge
  // of ten idle minutes took the model of one that no screen holds, words
  // and all; no time without input does now. A model that nothing else
  // holds goes as the cover ends.
  // A closed session keeps nothing covered.
  //
  // The item's screen says the cover for as long as it has the chat in
  // front at all, under the chat's own screen as under a side screen, and
  // ends it when its pass has left the chat or it has gone itself: never as
  // a side screen comes or goes. So the cover stands before the chat's
  // screen can go for a side screen, and still stands when that screen
  // takes the model again, at whatever moment it does; and a cover that
  // ends with the chat's screen's own going lets the model go in either
  // order of the two (ui/chat/ChatScreen.tsx, `useChatKept`).
  coverChat(chatId: string, covered: boolean): void {
    if (this.#closed) return;
    if (covered) this.#covered.add(chatId);
    else if (this.#covered.delete(chatId)) this.#releaseChats();
  }

  // The model the session keeps of the chat `chatId`; null for a chat none is kept of.
  chatModel(chatId: string): ChatModel | null {
    return this.#chats.get(chatId)?.model ?? null;
  }

  // The one model of the pane of the session `sessionId` in this tab, for a
  // screen that shows that pane: made the first time, and the same model for
  // every screen after, each call counting one screen more, which its
  // `closePane` counts off. Once the session has closed the model given is
  // closed too, and is not kept: it reads nothing and shows nothing.
  //
  // `itemId` is the item whose screen opened the pane, null where none did.
  // The pane's host, which the attach command names, is that item's own
  // where the session holds the item and `sessionId` is the session that
  // asks it (`paneSessionOf`), else the host of the fleet's row
  // (`shownSession`); it is read at each asking, by the item the first
  // screen named.
  //
  // A pane that is open is a view of the fleet's snapshot, whichever of the
  // two says its host: the model is told so as the pane's models are made
  // (`show` of the Fleet itself, which names no session, so that no detail
  // is read and no rows are asked for), with nothing awaited, and told that
  // the view has gone when the pane's last screen closes. The model counts
  // its views, so this stands beside the Fleet's own and takes nothing from
  // it. So the snapshot is read when the pane opens, and again as for any
  // fleet view (side/fleetModel.ts): every 30 s, at a `fleet` frame, when
  // the page returns to where it may show text and when hera is heard
  // again, never while the page may show no text; a read that was lost or
  // refused is asked again at the next of these, and after a purge the next
  // tick reads. The host is then known again, and the page's title is
  // judged by the fleet's own word of the session (`positronTitled`).
  openPane(sessionId: string, itemId: string | null): PaneScreenModel {
    const open = this.#panes.get(sessionId);
    if (open !== undefined) {
      open.screens += 1;
      return open.screen;
    }
    const host = (): string | null => {
      const item = itemId === null ? null : this.stored(itemId);
      const asked = item === null ? null : paneSessionOf(item);
      return asked !== null && asked.sessionId === sessionId ? asked.host : shownSession(this.fleet, sessionId)?.host ?? null;
    };
    // Each read is told to the tab's lease as it is asked, which tells the other windows when it was made: a time on the channel, and
    // nothing of the session. A window that then finds the lock free waits out hera's gap since that read (side/paneLease.ts).
    const pane = new PaneModel({ call: (endpoint) => {
      this.paneLease.reading();
      return this.flow.call(endpoint);
    }, sessionId, sleep: this.sleep, offlineLine: () => this.offlineLine(), onFault: this.#fault });
    // It reads only while the page may show text, whatever its screen tells it.
    const screen = new PaneScreenModel({ pane, lease: this.paneLease, sessionId, host, mayRead: () => this.#mayHoldText(), timeZone: this.#timeZone,
      onFault: this.#fault });
    if (this.#closed) {
      screen.close();
      return screen;
    }
    this.#panes.set(sessionId, { screen, screens: 1 });
    void this.fleet.show(PANES_FLEET_VIEW).catch(this.#fault);
    return screen;
  }

  // A screen that took the model of the pane of the session `sessionId`
  // closed. Once the last such screen has, the model is closed: its text
  // goes, its reads end, and it leaves the lease; and the pane is a view of
  // the fleet no longer. A listener of its view that throws there keeps
  // nothing of that from being done.
  closePane(sessionId: string): void {
    const open = this.#panes.get(sessionId);
    if (open === undefined) return;
    open.screens -= 1;
    if (open.screens > 0) return;
    this.#panes.delete(sessionId);
    this.#guarded(() => open.screen.close());
    this.fleet.hide(PANES_FLEET_VIEW);
  }

  // Asks hera for the chat of the session `sessionId` (`POST /v1/chats`,
  // C3.4): its id with no line, or no chat with the line to show
  // (chat/sessionChat.ts).
  startChat(sessionId: string): Promise<SessionChatOpened> {
    return openSessionChat(this.flow, sessionId, () => this.offlineLine());
  }

  // Flags the session `sessionId` as John's to deal with at the computer, or
  // takes its flag off, as `on` says: the toggle of the session's own screen
  // (J272; C8.31). It is not held, since the toggle itself takes it back.
  // Once hera has taken it the fleet is read again, so that the screen says
  // what she has; her refusal, and a call that got no answer, is said on the
  // page's passing line, and the toggle stands as she last said. A flag of his
  // that is in its hold still is taken back first: she has none to take off
  // until then, and would set it as the hold falls due.
  async setFlag(sessionId: string, on: boolean): Promise<void> {
    if (!on) await this.flow.undoFlag(sessionId);
    const reply = await this.flow.call(() => flagSession(sessionId, on));
    switch (reply.type) {
      case "accepted":
      case "unreadable": return this.fleet.refresh();
      case "refused": return this.line.set(reply.refusal.error.reason);
      case "lost": return this.line.set(this.offlineLine());
      case "unsent": return this.line.set(unsentLine(reply, this.offlineLine()));
      case "dropped": return;
    }
  }

  // Sends the session `sessionId` the line `text` at one press, through its
  // chat (the fleet's summary under an empty Inbox, J198): the chat is asked
  // for, or made, and the message posted with no hold, since the press is
  // the whole of it and no composer stands by to take the text back. Null
  // once hera took it; else the line to show, hera's own reason for a
  // refusal, as `chat_under_question` while the session stands in a
  // question. `asCommand` says that the line is one of the session's
  // composer's own (C3.4), which he confirmed by pressing a line that says so.
  //
  // The press leaves the Inbox as it found it, empty (seen in a browser on
  // 2026-12-09: hera's taking of a message brought its chat into the stream,
  // so the first form made a chat row of the session at each press, which
  // ended the empty Inbox and took the summary from under his next press).
  // The message says `park` (C3.4, CC-180): hera puts the chat down as she
  // takes the message, as Done for now puts one down, on every device, and
  // brings it back once at the session's reply, which is where the answer to
  // his question is read, or at a delivery that did not reach the session,
  // so that a line he was told was sent and that did not go is shown him.
  // While the press's calls are out the list makes no row of that session's
  // chat (`local.quiet`; stream/model.ts), whatever frame of it comes before
  // hera's answer; once she has answered, the chat is as she serves it.
  //
  // Where the chat's row stands in the Inbox already, as beside the summary
  // or under the Fleet's Resume all it may, the message parks nothing and
  // the list keeps the row (CC-239): it may be a reply that he has not
  // read, to his Why as often as not, which nothing would bring back. What
  // the Inbox lists says so, a row that a filter hides among it, and not
  // hera's stream, which has a chat that he has just left until she has
  // heard of that.
  async quickSay(sessionId: string, text: string, asCommand: boolean): Promise<string | null> {
    const chatId = "chat:" + sessionId;
    if (this.stream.listedItems.some((item) => item.id === chatId)) return this.#sayInChat(sessionId, text, asCommand, false);
    this.#quieten(sessionId, 1);
    try {
      return await this.#sayInChat(sessionId, text, asCommand, true);
    } finally {
      this.#quieten(sessionId, -1);
    }
  }

  // The two calls of such a press, with the message parking its chat or not: null once hera took it, else the line to show.
  async #sayInChat(sessionId: string, text: string, asCommand: boolean, park: boolean): Promise<string | null> {
    const opened = await this.startChat(sessionId);
    if (opened.chatId === null) return opened.line ?? L.answerInThePane;
    const chatId = opened.chatId, id = newUuid();
    const reply = await this.flow.call(() => postMessage(chatId, { message_id: id, text, as_command: asCommand, confirm: null, hold_ms: 0,
      shown_message_id: null, park }, id));
    switch (reply.type) {
      case "accepted": return null;
      case "refused": return reply.refusal.error.reason;
      case "unsent": return unsentLine(reply, L.answerInThePane);
      case "dropped": return L.deviceRevoked;
      case "lost":
      case "unreadable": return this.offlineLine();
    }
  }

  // The sessions that wait for an answer of his, by id: those of the Inbox's
  // open questions, whatever their kind, a poll, a form, a held call or a
  // goal draft, and whether or not the list has a row of one, as it has none
  // of a question that its terminal alone takes; and those of the questions
  // whose answer of his is on its way still. A chat's row and a notice are
  // none. It is made at each asking and only then, by what draws or presses
  // Resume all: no drawing of the Inbox's list asks for it.
  get asking(): ReadonlySet<string> {
    const answered = [...this.flow.marks.get().sending].flatMap((id) => this.stored(id) ?? []);
    return new Set([...this.#inStream.values(), ...answered].flatMap((item) => (sectionOf(item) === "questions" ? item.asker.session_id ?? [] : [])));
  }

  // The lines of the fleet's summary that Resume all takes now (John's J266
  // of 2026-12-22: "One press resumes every blocked or paused goal, on all
  // hosts, except those with a question waiting for you."): each that has a
  // Resume of its own which takes a press, but those of the sessions above
  // (side/quickSays.ts). None while no snapshot of the fleet is held.
  resumable(): GlanceLine[] {
    const nowMs = this.#now(), fleet = glanceOfFleet(this.fleet, nowMs, this.#timeZone);
    return fleet === null ? [] : this.says.resumable(fleet.lines, this.asking, nowMs);
  }

  // Resume all, pressed where no line of the summary says what came of it,
  // in the Fleet's head or from the command palette: what it came to is said
  // in the Fleet's head, and on the strip where one did not go.
  resumeAll(): void {
    this.says.resumeAll(this.resumable());
  }

  // One press more of the fleet's summary writes into the chat of the session
  // `sessionId` (`by` 1), or one fewer (`by` -1): the list is told at once,
  // where that says another set of sessions.
  #quieten(sessionId: string, by: 1 | -1): void {
    const out = (this.#pressing.get(sessionId) ?? 0) + by;
    if (out > 0) this.#pressing.set(sessionId, out);
    else this.#pressing.delete(sessionId);
    if (this.#quiet.has(sessionId) === out > 0) return;
    this.#quiet = new Set(this.#pressing.keys());
    this.#refresh();
  }

  // Chat was opened on the item `itemId`: a correction of the latest
  // full-swipe answer to it, within its 10 minutes (S5.6).
  chatOpenedOn(itemId: string): Promise<void> {
    return this.#correct(itemId);
  }

  // Undo, asked on the screen of the chat `chatId`: by the strip's Undo, by
  // the key, or under a message of John's. The write the strip names is
  // undone through the flow, and it resolves true where that takes the
  // screen back to the item beneath the chat (`heldChatReturns`): the Undo
  // of the held Chat that pushed this chat over that item's screen, while an
  // item's screen still lies beneath (`itemScreenBeneath`), which took
  // effect or waits. What was pushed is then pushed no longer. After any
  // other Undo the screen stays, and so does what was pushed.
  async undoInChat(chatId: string, itemScreenBeneath: boolean): Promise<boolean> {
    const target = this.flow.strip.get()?.target ?? null;
    const outcome = await this.flow.undo();
    if (target === null || !heldChatReturns(this.heldChatPushed.get(), { target, chatId, itemScreenBeneath, outcome })) return false;
    this.heldChatPushed.set(null);
    return true;
  }

  // The item the tag `tag` names where the session holds it now, in the
  // stream or among the items that left it: `resolveTag`'s own first answer
  // for such a tag, given with no wait, so that the screen of a row John
  // pressed has its item in the very drawing that opens it (John's word of
  // 2026-12-02; ui/item/ItemScreen.tsx). Null for a tag out of form and for
  // one the session does not hold, which `resolveTag` asks the cache and hera
  // about.
  heldTag(tag: string): OpenResult | null {
    if (!isTag(tag)) return null;
    for (const held of [...this.#inStream.values(), ...this.#departed.values()]) if (held.tag === tag) return { type: "item", id: held.id, tag };
    return null;
  }

  // The item a link's tag names (D14), in this order: a tag out of form names
  // none, and nothing is asked; an item the session or the cache holds under
  // the tag; else `GET /v1/items?tag=`, whose item is kept as a snapshot, in
  // the withheld form for a Positron item, as hera serves it there; hera's
  // 404 names none; hera's refusal for its rate, a second time or with a
  // wait past a few seconds (the ruling R2), is `refused`, with hera's own
  // reason; and any other failure leaves the link for when hera answers. A
  // cache that cannot be read is passed over, and never emptied here. The
  // caller shows the line of an outcome that opens nothing (`linkLine`).
  async resolveTag(tag: string): Promise<OpenResult> {
    if (!isTag(tag)) return { type: "noItem" };
    const held = this.heldTag(tag);
    if (held !== null) return held;
    let cached: Item | null = null;
    try {
      cached = await this.#cache.itemByTag(tag);
    } catch {
      // hera is asked instead.
    }
    if (this.#closed) return { type: "offline" };
    if (cached !== null) return this.#opens(cached, tag);
    try {
      // Asked once more where hera refuses it for its rate with a wait of a few seconds (the ruling R2).
      const item = (await onceMoreAfterHerasWait(() => this.#asks(readItemByTag(tag)), (ms) => this.#after(ms))).item;
      if (this.#closed || item.tag !== tag) return { type: "offline" };
      this.#checkDigests([item]);
      return this.#opens(item, tag);
    } catch (error) {
      if (error instanceof GatewayError && error.kind === "refused" && error.status === 404) return { type: "noItem" };
      const refused = rateLine(error);
      return refused === null ? { type: "offline" } : { type: "refused", line: refused };
    }
  }

  // The tag of the item `id`, which its path is written with (D14): of the
  // snapshot the session holds, else of the cache's, else of hera's answer to
  // `GET /v1/items/{id}`, of which the tag alone is read; null when none can
  // be had, and then the line that says why: hera's own for a read it
  // refused for its rate, a second time or with a wait past a few seconds
  // (the ruling R2), and else that the item opens when hera answers. The
  // read is one of the session's whole reads (itemReads.ts), so that the
  // screen which opens on the path is served by it, and it is asked once
  // more after hera's wait as each of them is.
  async tagOf(id: string): Promise<TagFound> {
    const held = this.stored(id);
    if (held !== null) return { tag: held.tag, line: null };
    try {
      const cached = await this.#cache.item(id);
      if (cached !== null) return { tag: cached.tag, line: null };
    } catch {
      // hera is asked instead.
    }
    if (this.#closed) return { tag: null, line: L.offlineThatItemOpens };
    try {
      return { tag: (await this.#reads.whole(id, String(this.#text.epoch) + "|" + String(this.marksOf(id)))).tag, line: null };
    } catch (error) {
      return { tag: null, line: rateLine(error) ?? L.offlineThatItemOpens };
    }
  }

  // John opened the item `id` on its screen: its row loses the unopened dot
  // at once, with no sync between (S5.2), and the mark is kept. Nothing goes
  // to hera, and opening it again changes nothing. A mark the store cannot
  // keep, as once the session has closed, stands in memory alone.
  async markOpened(id: string): Promise<void> {
    // And the row of an item an answer of his to which did not go says `Not sent` no more: he has the item before him (the flow's `reopened`).
    this.flow.reopened(id);
    // And the notification the page raised for it is taken away (J224).
    const tag = this.stored(id)?.tag;
    if (tag !== undefined) this.notify?.opened(tag);
    if (!this.#opened.has(id)) {
      this.#opened = new Set([...this.#opened, id]);
      this.#refresh();
    }
    try {
      await this.#marks.markOpened(id);
    } catch {
      // The mark stands in memory.
    }
  }

  // A row of the item `id` came on screen, or went off it: the rows on screen fetch their Positron text (`tick`).
  rowAppeared(id: string): void {
    this.#rows.appeared(id);
  }

  rowDisappeared(id: string): void {
    this.#rows.disappeared(id);
  }

  // Whether the text of the row of `item` is on its way (J91): a Positron
  // item shown withheld, while the page may hold its text, hera is heard or
  // being reached, the rows ask for theirs as their items come, and no reply
  // has settled it at its rev. The list keeps such a row off the screen
  // until it is whole, so that no row grows where it stands
  // (stream/stable.ts). While hera is not reached, in a backoff, no text is
  // coming, and the row is whole as it is, withheld.
  rowTextComing(item: Item): boolean {
    return this.#rowsAtOnce && this.reaching && this.#mayHoldText() && this.#rows.awaits(item, this.rowCopies.get());
  }

  // Whether hera is heard, or is being asked now: the engine is live, or on
  // its way there. False in a backoff, where what the store holds is all
  // there is to draw for now, and for a device that is not paired.
  get reaching(): boolean {
    return this.#state === "live" || this.#state === "syncing" || this.#state === "resyncing" || this.#state === "connecting";
  }

  // Whether the engine is on its way to hera and a press made now waits for
  // it (arrival.ts): hera is not heard yet, and is not known to be out of
  // reach. A screen then says nothing of an answer made offline, which a
  // press made now is not.
  get arriving(): boolean {
    return this.#arrival.open;
  }

  // Answers the version `shown` with `key` from a swipe, through the flow, by
  // the path `swipe` and under an answer id made here. Unless the flow
  // refused it, or the session closed meanwhile, the answer is written to the
  // time log, `full` marking a full swipe, which the full-swipe rule counts.
  // An Undo of it is a correction (S5.6): one John gave while the answer was
  // still on its way is counted once the answer is logged.
  async swipeAnswer(shown: Shown<Item>, key: string, full: boolean): Promise<FlowResult> {
    const answerId = newUuid();
    this.#swipes.add(answerId);
    let result: FlowResult;
    try {
      result = await this.flow.answer(shown, key, null, "swipe", answerId);
    } finally {
      this.#swipes.delete(answerId);
    }
    const undone = this.#undoneSwipes.delete(answerId);
    if (this.#closed || result.type === "refused") return result;
    try {
      await this.timing.swipeAnswered(shown.item, key, full);
      if (undone) await this.timing.corrected(shown.item.id);
    } catch {
      // A log that cannot be written leaves the answer as it is.
    }
    await this.#judge();
    return result;
  }

  // The one write of a form answered whole (C8.30; J221): his answers from its step on, `answers`, bound to the version
  // `shown`, by `path`, under the hold and the strip's one Undo (`AnswerFlow.answerForm`). It is made at his answer that
  // sends the form (J255: there is no review and no Submit; J258; `FormAnswers.completes`), on its screen
  // (item/screenModel.ts) or on its row in the Inbox's list (J251; `submitForm`): one write, made one way, wherever he
  // gave that answer.
  //
  // What hera's refusal of it does to his answers (the forms' design, A4), `result` being what the write came to:
  // they are let go where she says that the item changed, is gone, is answered already or takes no such answer, and
  // where she does not take the write at all, the form being answered a step at a time from then on, which a series of
  // Pi's question bridge never is (CC-246); they stand at
  // any other refusal, hers or the device's own, and where hers names a question the form opens at that question when
  // its screen is next drawn, his answer to which sends the form again (`openFormQuestion`; J258), and its row reads
  // it meanwhile. Not a Positron form's once a purge has come since his press: `shown` is the form with its text, as
  // he pressed on it, the purge took what he had answered of it, and to open it at a question would keep its
  // questions' words in memory again.
  async formWrite(shown: Shown<Item>, answers: readonly FormAnswer[], path: "screen" | "keyboard"): Promise<FlowResult> {
    const item = shown.item, purges = this.purges.get();
    const result = await this.flow.answerForm(shown, answers, path);
    if (result.type !== "refused") return result;
    const code = result.code;
    if (code !== undefined && (ANSWERS_GONE.has(code) || (code === "malformed" && result.question === undefined && !isBridged(item)))) this.forms.forget(item.id);
    else if (result.question !== undefined && !(item.positron && this.purges.get() !== purges)) this.openFormQuestion(item, result.question, true);
    return result;
  }

  // The write of a form answered whole made from its row in the Inbox's list, at his answer there that sends it (J251,
  // J255, J258; stream/rowWrites.ts): what he answered of the form `shown`, read at the press, sent as
  // that answer on the form's screen sends it (`formWrite`), by `path`: `screen` for a press, `keyboard` for a key.
  // Null, with nothing sent, where a question from the form's step on has no answer of his that fits it.
  async submitForm(shown: Shown<Item>, path: "screen" | "keyboard" = "screen"): Promise<FlowResult | null> {
    const answers = this.forms.whole(shown.item);
    return answers === null ? null : this.formWrite(shown, answers, path);
  }

  // The form `item` opens at its question `question` when its screen is next drawn (`FormAnswers.open`), a question
  // that takes several with the boxes he had checked: his press on an answer of his in the list of his answers under a
  // question of the form, or hera's refusal of the form's write that names the question (`refused`). False where the
  // form asks no such question.
  openFormQuestion(item: Item, question: number, refused = false): boolean {
    const answer = this.forms.stand(item)?.answers.get(question), asked = stepItem(item, question);
    if (answer !== undefined && "choices" in answer && asked !== null) this.checks.put(asked, answer.choices);
    return this.forms.open(item, question, refused);
  }

  // Keeps `next` as John's settings, as `settingsChanged` reads them beside
  // the ones in force (settings/rules.ts): the hold in its range, and a change
  // of the full-swipe setting clearing the trip and its counts. They are in
  // the cell at once, so that the next write carries its hold, then in the
  // store, and the full swipe is judged again either way. A save that changed
  // the record is told to the other tabs. It rejects when the store cannot
  // keep them.
  async saveSettings(next: Settings): Promise<void> {
    if (this.#closed) return;
    await this.#keepSettings(settingsChanged(this.settings.get(), next));
    await this.#judge();
  }

  // The settings' record was written: the browser's other tabs are told, by
  // `{"t":"settings"}` on the channel, and each reads the record again
  // (`settingsHeard`). The session calls it after each write of its own that
  // changed the record, a save's and a trip's; and the screen that changes
  // the theme calls it once the theme's controller has written its key
  // (app/theme.ts), which the session never sees. Nothing is told once the
  // session has closed. A display nicety and no coordination (the design,
  // 7.8): a tab that misses it is right at its next load.
  settingsWritten(): void {
    if (this.#closed) return;
    this.#channel.post({ t: "settings" });
  }

  // The page became visible, or hidden. Visible: the time log runs again,
  // Positron text may be shown again, and the tab holds its part of the
  // device's presence. Hidden: the log
  // stops, the Positron text goes, and hera hears that John left when no
  // other tab is in front (CC-16).
  setVisible(visible: boolean): void {
    if (this.#closed || visible === this.#visible) return;
    this.#visible = visible;
    if (visible) {
      this.timing.resumed();
      this.#autoSubmit();
      this.#tellShows();
    } else {
      this.timing.paused();
      this.#tellShows();
      this.purge();
      // The engine gives its stream up as the page is hidden: hera is heard by it no more.
      this.notify?.heard(false);
    }
    void this.#voice.setVisible(visible);
  }

  // An item snapshot that the listener of a hidden page brought (J224;
  // net/listen.ts), which listens for the page's own notifications or, under
  // web push, for its count alone (CC-206): there `notify` is told the rows
  // all the same, and raises nothing, its switch being off or the browser
  // holding a subscription. The session takes nothing of it into what it holds of
  // the stream, its cache or any store: it keeps the snapshot beside them,
  // in memory, in the form it may keep one, a Positron item's withheld
  // whatever hera sent (app/peeked.ts), and tells `notify` the rows the
  // Inbox would list with it. So a row that comes while the page is hidden
  // raises its notification, and one that leaves loses it. Nothing is read,
  // sent or written for it, and one cell of the session changes: the count
  // of those rows (`hiddenListed`), which the title and the tab's icon carry.
  // The card of an item it brings closed well is taken away, as a shown
  // page's is (`#place`; J261, CC-232). A page that is shown takes none: the
  // engine's own events say its rows.
  peek(item: Item): void {
    if (this.#closed || this.#visible || this.notify === null) return;
    if (!this.#peeked.take(item, this.stored(item.id))) return;
    this.notify.seen(item);
    this.#tellRows();
  }

  // The listening of a hidden page begins: what its first stream replays,
  // the events between the engine's stream and its own, raises nothing. The
  // page knew those rows as it was hidden, or meets them as known when it is
  // shown.
  peekBegan(): void {
    if (this.#closed || this.#visible || this.notify === null) return;
    this.notify.quietRound();
  }

  // The listener of a hidden page hears hera live, a stream's replay being
  // over, or hears her no more, that stream having ended: the notifier's
  // word of whether a row raises at once or is gathered for the round's
  // end, as the rows of a later stream's replay are.
  peekHeard(live: boolean): void {
    if (this.#closed || this.#visible || this.notify === null) return;
    this.notify.heard(live);
  }

  // The listening of a hidden page has ended, the page being shown again or
  // its notifications off, or the listening having thrown (the page is
  // hidden still then, and nothing listens until its next hiding): hera is
  // heard by the engine's word alone from here, and its sync is a
  // catch-up, whose new rows raise when it ends.
  // The peeked items stay until the engine is heard anew
  // (`connectionChanged`), so that the rows they made are not taken for rows
  // that left before its sync has brought them.
  peekEnded(): void {
    if (this.#state === "live") return;
    this.notify?.heard(false);
    // What the engine's sync brings from here that the listener never saw is a catch-up's row.
    this.notify?.catchUpBegins();
  }

  // The rows that `items` make under the device's own marks `marks`, by the
  // list's rule: a hidden page's, each peeked item over the one of its id.
  #peekedRows(items: Item[], marks: FlowMarks): Item[] {
    const model = this.#peekModel ??= new StreamModel(this.#now);
    model.unsubmitted.clear();
    for (const id of this.stream.unsubmitted) model.unsubmitted.add(id);
    model.update(items, this.counts, this.#health, { ...this.local.get(), sending: marks.sending, flagging: marks.flagging ?? new Set() });
    return model.listedItems;
  }

  // Tells `notify` the rows now, with what this device has a write out to:
  // the stream's own, the ones the Inbox lists; and while a hidden page's
  // peeked items stand, the rows the list's rule makes of the items held
  // with each peeked one over the one of its id, where it is the later of
  // the two, under the marks without a flag that is over (the flow's
  // `marksPeeked`; J272). Their count is kept as they are told
  // (`hiddenListed`): the number of them while a peeked item stands, and
  // null while none does, the list's own number being theirs then. null too
  // before any counts are held, as the list's number is
  // (`StreamView.listed` of stream/model.ts): a list that is not drawn yet
  // has no count.
  #tellRows(): void {
    if (this.notify === null) return;
    const items = this.#peeked.size === 0 ? null : this.#peeked.over(this.#inStream, (id) => this.stored(id));
    const marks = items === null ? this.flow.marks.get() : this.flow.marksPeeked(items, this.#now());
    const rows = items === null ? this.stream.listedItems : this.#peekedRows(items, marks);
    this.hiddenListed.set(items === null || this.counts === null ? null : rows.length);
    this.notify.listed(rows, [...marks.sending, ...marks.queued]);
  }

  // A key or a pointer went down: presence's touch, reported at most every
  // 10 s while in front, and the filter's idle clock. The page's root says
  // the same of two acts of John's that its document hears no input of,
  // each before it takes the route: a click on a push card that the worker
  // routes into this window, and the browser's Back and Forward
  // (ui/App.tsx): they are his touches as a key is. Nothing of the page's
  // text hangs on an input (J208).
  inputNoted(): void {
    if (this.#closed) return;
    const at = this.#now();
    this.stream.touched(at);
    this.#voice.touched();
  }

  // Once a second while the page is visible: the strip's time and the
  // filter's idle time, what a live stream's silence says of an answer whose
  // call got no reply, what another tab wrote to the outbox, the passing
  // line's 2 s, the reads that waited out a 429, the fleet's clock, the
  // history's days and lines once for each minute of the clock, and, while
  // the page may hold Positron text, the fetch the rows on screen are due
  // while hera is heard, and what the fleet is due (`#readFleet`). No tick
  // purges: no time without input takes the text of a page on screen (J208).
  tick(nowMs: number): void {
    if (this.#closed) return;
    this.flow.tick(nowMs);
    // What the stream's silence says of an answer whose call got no reply (the flow's `streamHeard`): while the stream is
    // live, hera's every frame applied up to the moment she was last heard, and only where a write holds an item.
    const heardMs = this.#connection.lastHeardMs;
    if (this.#state === "live" && heardMs !== null && this.flow.marks.get().sending.size > 0) this.flow.streamHeard(this.#watched(), heardMs);
    this.#reread();
    this.stream.expireFilter(nowMs);
    if (this.#lineUntilMs !== null && nowMs >= this.#lineUntilMs) this.line.set(null);
    const due = this.#waits.filter((wait) => nowMs >= wait.dueMs);
    this.#waits = this.#waits.filter((wait) => nowMs < wait.dueMs);
    for (const wait of due) wait.go();
    // At every tick, whatever read is on its way and whether or not the page may read: the ages and the grey go on (C3.7).
    this.#guarded(() => this.fleet.clockMoved());
    // At the first tick of each minute of the clock, so that a day's title
    // turns at midnight: the history composes itself anew, drops what has
    // passed its three days, reads the day's median again, and makes the
    // read a showing owed.
    const minute = Math.floor(nowMs / MINUTE_MS);
    if (minute !== this.#historyMinute) {
      this.#historyMinute = minute;
      this.history.refresh();
    }
    if (!this.#mayHoldText()) return;
    if (this.#state === "live") this.#fetchRows(nowMs);
    this.#readFleet(nowMs);
  }

  // The purge of Positron text (C1.6; the design, section 8): the fleet is
  // emptied, first, before anything else is done, so that a read of it on its
  // way keeps nothing (S13.13); every open pane drops its text and leaves the
  // lease; the text cache is emptied, and begins a new epoch, so that no read
  // on its way keeps anything; the rows' fetch forgets its visit; the flow
  // drops its Positron drafts and withholds the titles in its lines, the
  // strip's among them; the words kept of a Positron item's letter sheet go;
  // the boxes checked on a Positron question that takes several go, which
  // are kept by its words (item/checks.ts); the rows' copies go; every chat's model drops what hera served of a
  // Positron chat, John's own words in the composer of a chat on screen
  // staying, in memory (chat/model.ts); and `purges` moves on, for the
  // screens that hold text.
  //
  // What the flow keeps of John's words for the next composer of a Positron
  // chat goes (the plan's decision 8; his J47), with what the cache's writes
  // took out of the outbox for chats that turned Positron and no change has
  // handed the flow yet, which is taken here and handed to the flow with its
  // purge (`AnswerFlow.swift` takes it from its store there).
  //
  // A Positron chat that is covered and that no screen holds, as under a
  // side screen (`coverChat`), is purged as a chat on screen is, wherever
  // the page is hidden or put away: its model stays, with John's half-typed
  // words, and the screen that takes it when the side screen goes reads the
  // chat anew (John's J66 of 2026-11-25, which turned what was built for his
  // J59: such a chat counted as closed at every purge). Until J208 the
  // purge of ten idle minutes ended it, as J66's record had it: no such
  // purge is made any more. A covered chat that a screen holds is a chat
  // on screen, and keeps John's own words likewise.
  // The history and the router review are emptied with it, of everything
  // hera served for them and of the words John typed into the history's
  // search (the design, 7.3): a History that is still shown is read again at
  // its next refresh while the page may show text, so at John's return and
  // not before. A listener of the fleet's, of a pane's, of the
  // history's or of the review's that throws stops nothing of it.
  purge(): void {
    this.#guarded(() => this.fleet.forget());
    for (const open of [...this.#panes.values()]) this.#guarded(() => open.screen.purged());
    this.#guarded(() => this.history.forget());
    this.#guarded(() => this.review.forget());
    this.#text.purge();
    this.#refusedReads.clear();
    this.#rows.forget();
    this.#askedBehind.clear();
    this.flow.forgetPositronDrafts(entriesOf(this.#cache.takeTurnedPositron(), this.#deviceId));
    this.flow.withholdPositronTitles();
    this.letters.forgetPositron();
    // What he has answered of a Positron form not yet submitted, his typed words among it, is memory of the page alone and goes at every purge
    // (the forms' design, A7); a personal form's stands, so that a page hidden a moment does not begin the form again.
    this.#guarded(() => this.forms.forgetPositron((id) => this.stored(id)?.positron === true));
    // The boxes he checked on a Positron question that takes several are kept by its words and its options' labels (item/checks.ts).
    this.#guarded(() => this.checks.forgetPositron((id) => this.stored(id)));
    if (this.rowCopies.get().size > 0) this.rowCopies.set(new Map());
    for (const open of [...this.#chats.values()]) this.#guarded(() => open.model.forgetPositronText());
    // The screens let their whole copies go at a purge (item/copies.ts), and so does the session.
    this.#reads.forget();
    this.purges.set(this.purges.get() + 1);
  }

  // The pairing ended, at a revocation or before a replacing pairing's
  // commit: every chat's model is closed, the flow is closed, the page may
  // show Positron text no longer (`shows`), the Positron text goes, the fleet
  // first, and the history and the router review with it (`purge`), every
  // open pane is closed, and is a view of the fleet no longer,
  // and the pane's lease stopped, so that the lock `pane` is let go, the
  // voice stops, and the four stores take no further write.
  // All of it is done before this returns, with no wait, and nothing moves
  // the session afterwards. The stores are emptied by the path that ended
  // the pairing. A Positron chat's model tells its view's listeners as it
  // closes (chat/model.ts), and one that throws there keeps nothing of
  // this from being done: each model is closed guarded.
  close(): Promise<void> {
    if (this.#closed) return Promise.resolve();
    this.#closed = true;
    for (const end of this.#unsubscribe) end();
    this.#changedListeners.clear();
    this.#undoneListeners.clear();
    const chats = [...this.#chats.values()];
    this.#chats.clear();
    this.#covered.clear();
    for (const open of chats) this.#guarded(() => open.model.close());
    this.#marks.end();
    this.#drafts.end();
    this.#outbox.end();
    this.timing.end();
    this.flow.close();
    this.#tellShows();
    // The pairing has ended: every form's answers go, a personal form's too, which a purge leaves.
    this.forms.forgetAll();
    this.purge();
    const panes = [...this.#panes.values()];
    this.#panes.clear();
    for (const open of panes) {
      this.#guarded(() => open.screen.close());
      this.fleet.hide(PANES_FLEET_VIEW);
    }
    this.#guarded(() => this.paneLease.stop());
    this.#voice.stop();
    this.#guarded(() => this.notify?.close());
    this.#arrival.end();
    const waits = this.#waits;
    this.#waits = [];
    for (const wait of waits) wait.go();
    return Promise.resolve();
  }

  // What a reload of the page would lose now (the design, 9.3), for the
  // watch of updates (app/update.ts): `screen`, what the page shows, as it
  // was given, and the session's own three.
  // - holdRunning: the strip offers Undo, as it does for a write on its way,
  //   in its hold or just queued; or an item is marked as sending, as it is
  //   from its write's tap until a sync shows what hera made of it, so past
  //   the hold too.
  // - composerHasText: the composer of a chat this tab holds a model of, or
  //   the sheet of an item, holds text; or the flow keeps words for the next
  //   composer of a Positron chat, which are memory of the page alone (his
  //   J47; the flow's `keepsPositronWords`); or a steward's letter sheet is
  //   kept (`letters`), with the letter John chose or the condition he
  //   typed, whether the sheet is open or away, and whether or not a store
  //   keeps the words: the tab does not reload by itself over a reply he
  //   began. Or the screen says that a field of the page holds text
  //   (`typing`), whatever field: the History's search, the Fleet's, a
  //   quick reply in Settings.
  // - outboxEmpty: this device's outbox holds no entry, of this tab or of
  //   another (7.8).
  // The outbox is read first, and what is in memory after it, so that what
  // John began while the store was read is counted. It rejects where the
  // outbox cannot be read: nothing is then known to be safe to lose.
  async loses(screen: ScreenNow): Promise<LoseInputs> {
    const outboxEmpty = (await this.#outbox.all()).length === 0;
    const holdRunning = this.flow.strip.get()?.undoable === true || this.flow.marks.get().sending.size > 0;
    const composerHasText = [...this.#chats.values()].some((open) => open.model.view.get().draft !== "") || this.flow.keepsPositronWords()
      || [...this.flow.sheetDrafts.get().values()].some((draft) => draft.text !== "") || this.letters.held().any || screen.typing === true
      // And what he has answered of a form he has not yet submitted (item/wholeForm.ts; J221), which no store holds: the tab does not reload by itself over it.
      || this.forms.any();
    return { route: screen.route, overRoot: screen.overRoot, sheetOpen: screen.sheetOpen, holdRunning, composerHasText, outboxEmpty };
  }

  // Whether a draft is held that lives in memory alone (the design, 7.3;
  // C1.6), and that a reload would therefore drop: the text in the composer
  // of a Positron chat this tab holds a model of, on its screen or under a
  // side screen, or the words the flow keeps for the next composer of a
  // Positron chat, or the text in the sheet of a Positron item, or the
  // letter or the condition kept of a Positron item's letter sheet. A
  // personal chat's and a personal item's drafts are in the
  // store of drafts, and come back after a reload, and so does the condition
  // of a personal item's letter sheet; its letter is in memory alone:
  // `loses` counts the sheet for the tab's own reload, and John's Reload
  // asks for the letter by `reloadDrops`.
  positronDraftHeld(): boolean {
    return [...this.#chats.values()].some((open) => open.model.chat.positron && open.model.view.get().draft !== "") || this.flow.keepsPositronWords()
      || [...this.flow.sheetDrafts.get().values()].some((draft) => draft.positron && draft.text !== "") || this.letters.held().positron;
  }

  // What John's own Reload would drop that only memory holds, and so asks
  // about first (app/update.ts's `reloadDrop`, which decides): a Positron
  // draft, a Positron item's letter sheet among them, or else the letter
  // chosen on a personal item's kept letter sheet; null for nothing, as
  // where all that is kept is a personal item's condition, which the store
  // of drafts holds.
  reloadDrops(): ReloadDrop | null {
    return reloadDrop({ positron: this.positronDraftHeld(), letter: this.letters.held().letter });
  }

  // A fault of a screen's own model that stands on this session, a detail's
  // panels' among them: handed to the session's own fault path, as what a
  // listener of the session's throws is, so that the page reports it by the
  // error's name alone and shows the `internal` fault (`faultReport` of
  // net/sync.ts; app/inboxApp.ts). No screen writes an error to the console
  // itself: its message may hold what hera sent (C1.6).
  fault(error: unknown): void {
    this.#fault(error);
  }

  // Whether the page may hold Positron text now: while it is visible, and never once the session is closed.
  #mayHoldText(): boolean {
    return !this.#closed && this.#visible;
  }

  // Brings `shows` into step with whether the page may hold Positron text,
  // wherever the page's visibility changed, and at the close. Each time it
  // turns true, the fleet reads its snapshot again while a fleet view is
  // shown (C2.4: the page came to the front), the history makes the read
  // its showing owed, as it does
  // after the purge that emptied it while John was away (at once, whatever
  // the engine hears: `refresh`), and the Positron chats that a screen shows are read
  // again: a model kept for its hold alone reads nothing until a screen
  // takes it.
  #tellShows(): void {
    const shows = this.#mayHoldText();
    if (shows === this.shows.get()) return;
    this.#guarded(() => this.shows.set(shows));
    if (!shows) return;
    void this.fleet.cameToFront().catch(this.#fault);
    this.#guarded(() => this.history.refresh());
    for (const open of [...this.#chats.values()]) {
      if (open.screens > 0 && open.model.chat.positron) void open.model.load().catch((error: unknown) => this.#fault(error));
    }
  }

  // The chats' part of a change, once the session and the flow have taken
  // it. The messages the cache's writes took out of the outbox for chats
  // that turned Positron go to the flow, this device's, oldest first, which
  // gives each text back to its chat's composer (C1.6, C3.4). Then every
  // model hears that hera was heard; the ones the change names, by a
  // snapshot of their chat, a message of it or as one whose latest word
  // could not be read, and every one after a resync, are handed the change,
  // each with the messages of its own chat alone. Last, the models no
  // screen holds whose holds have settled go.
  #tellChats(change: SyncChange): void {
    this.#guarded(() => this.flow.messagesTurnedPositron(entriesOf(this.#cache.takeTurnedPositron(), this.#deviceId)));
    const named = new Set([...change.snapshots.map((snapshot) => snapshot.id), ...change.unread]);
    const messages = new Map<string, ChatMessage[]>();
    for (const message of change.messages) {
      const ofChat = messages.get(message.chat_id);
      if (ofChat === undefined) messages.set(message.chat_id, [message]);
      else ofChat.push(message);
    }
    for (const [id, open] of [...this.#chats]) {
      const own = messages.get(id);
      this.#guarded(() => {
        // A model that is handed a change hears hera by it.
        if (change.resynced || named.has(id) || own !== undefined) open.model.changed({ messages: own ?? [], resynced: change.resynced });
        else open.model.heardHera();
      });
    }
    this.#releaseChats();
  }

  // Lets go of each model that no screen holds, whose chat is not covered
  // (`coverChat`), and that has no hold of a message it sent
  // pending: it is kept no longer, and closed, by which a Positron chat's
  // model lets go of all it holds and tells its view's listeners
  // (chat/model.ts): one that throws there keeps no other model from going.
  // A model that stays for its pending holds alone is told that no screen
  // draws it (`undrawn`), so that a Positron chat's is no composer
  // meanwhile.
  #releaseChats(): void {
    for (const [id, open] of [...this.#chats]) {
      if (open.screens > 0 || this.#covered.has(id)) continue;
      if (open.model.pendingHolds > 0) {
        this.#guarded(() => open.model.undrawn());
        continue;
      }
      this.#chats.delete(id);
      this.#guarded(() => open.model.close());
    }
  }

  // Runs `step`, and hands what it throws to `onFault`: a listener of a
  // chat's view, or of `shows`, that throws keeps no other chat, and nothing
  // else of the session, from a change, a purge or a close.
  #guarded(step: () => void): void {
    try {
      step();
    } catch (error) {
      this.#fault(error);
    }
  }

  // Keeps `item` in its place by its own `stream`, unless what is held of
  // the item is a later snapshot: another tab may have stored a later event
  // first, and an item's own `seq` says which is the later (net/sync.ts).
  #take(item: Item): void {
    this.#reads.heard(item.id, item.rev);
    const held = this.stored(item.id);
    if (held !== null && item.seq < held.seq) return;
    this.#place(kept(item), held);
  }

  // Puts `item` among the stream's items or among those out of it, by its
  // own `stream`, in place of `held`, what was held of it, null for an item
  // not held. This is the one place a snapshot is kept: at the start, in a
  // change, at a resync and where a link's tag opens an item.
  //
  // Where the snapshot is a Positron item's and what was held was not, the
  // item has turned Positron, or is first seen as one: the draft the store
  // keeps under its id is deleted, and the letter sheet's condition with it
  // (`DraftStore.set`), whether or not the flow holds a draft of
  // it in memory, since the store never holds a Positron item's draft (the
  // design, 7.3; P9) and the flow deletes only a draft it holds, which it
  // does not after a reload or in another tab than the one John typed in.
  // What the kept letters hold of the item in memory is a Positron item's
  // from then on, by what the session holds of it (`letters`).
  // The write is the store's own, with nothing awaited here; one the store
  // refuses, as once the pairing has ended, deletes nothing.
  //
  // Where the snapshot takes out of the stream an item that was in it, the
  // cache holds the item no longer, and the condition the store of drafts
  // kept of its letter sheet, never sent, goes with it (`letters.left`).
  //
  // And the page's notifications are shown each snapshot it keeps: the card
  // of an item that closed well is taken away, whoever raised it, a push's
  // or the page's own (J261; CC-232; `HereNotifier.seen`).
  #place(item: Item, held: Item | null): void {
    this.notify?.seen(item);
    if (item.positron && held?.positron !== true) void this.#drafts.set(item.id, null, { positron: true }).catch(() => undefined);
    if (item.stream === null) {
      if (this.#inStream.delete(item.id)) this.letters.left(item.id);
      // What he had answered of its form goes once the item is out of the stream for good, answered or gone. Not while his own write of those
      // answers is held, on its way or not delivered, when hera has the item out of the stream too (C1.4): its Undo gives the form back with
      // them, and so does a question that comes back because they were not delivered (`OWN_WRITE_OUT`).
      if (!OWN_WRITE_OUT.has(item.state)) this.forms.left(item.id);
      this.#leave(item);
    } else {
      this.#departed.delete(item.id);
      this.#inStream.set(item.id, item);
    }
  }

  // Keeps `item` as the latest seen out of the stream, and lets go of the earliest seen past DEPARTED_KEPT.
  #leave(item: Item): void {
    this.#departed.delete(item.id);
    this.#departed.set(item.id, item);
    for (const id of this.#departed.keys()) {
      if (this.#departed.size <= DEPARTED_KEPT) break;
      this.#departed.delete(id);
    }
  }

  // A resync's change: the stream's items become exactly its snapshots that
  // are in the stream. An item held besides is out of the stream as far as
  // the page can tell, in a state hera has not said, so its snapshot is kept
  // marked as superseded; the cache holds it no longer, and the condition
  // stored of its letter sheet goes, as where a snapshot takes an item out
  // (`place`), and with it what he had answered of a form asked whole.
  #replace(snapshots: readonly Item[]): void {
    this.#reads.forget();
    const brought = new Set(snapshots.map((snapshot) => snapshot.id));
    const before = this.#inStream;
    for (const item of before.values()) {
      if (brought.has(item.id)) continue;
      this.#leave({ ...item, superseded: true });
      this.#outdate(item.id);
      this.letters.left(item.id);
      // And what he answered of a form that he had not submitted: it was in the stream, with no write of his out, and is in it no more.
      this.forms.left(item.id);
    }
    this.#inStream = new Map();
    for (const snapshot of snapshots) this.#place(kept(snapshot), before.get(snapshot.id) ?? this.stored(snapshot.id));
  }

  // hera holds a later snapshot of the item `id` than the one held here, which could not be read.
  #supersede(id: string): void {
    const inStream = this.#inStream.get(id);
    if (inStream !== undefined && !inStream.superseded) this.#inStream.set(id, { ...inStream, superseded: true });
    const left = this.#departed.get(id);
    if (left !== undefined && !left.superseded) this.#departed.set(id, { ...left, superseded: true });
    this.#outdate(id);
  }

  // The item `id` was marked as superseded, now or once more: hera holds a
  // later version of it than any copy read before now. The mark is counted
  // (`marksOf`), and the copy with its text that the text cache holds of the
  // item, and the one its row shows, go, so that the row shows the marked
  // snapshot and asks for its text again.
  #outdate(id: string): void {
    this.#reads.changed(id);
    this.#supersessions.set(id, this.marksOf(id) + 1);
    this.#text.drop(id);
    this.#rows.unsettle(id);
    const copies = this.rowCopies.get();
    if (!copies.has(id)) return;
    const left = new Map(copies);
    left.delete(id);
    this.rowCopies.set(left);
  }

  // Tells who asked (`onItemChanged`) that the copy a screen holds of the item `id` is not what hera holds.
  #tellChanged(id: string): void {
    this.#reads.changed(id);
    for (const listener of [...this.#changedListeners]) listener(id);
  }

  // One read of the item `id` whole from hera, for every asker of it
  // (itemReads.ts): asked once more where hera refuses it for its rate with
  // a wait of a few seconds, at the first tick at or after that wait; hera's
  // answer for another item is a failure; and what came is checked (C5.1),
  // once, whoever it is given to.
  async #readWhole(id: string): Promise<Item> {
    const fetched = (await onceMoreAfterHerasWait(() => this.#asks(readItem(id)), (ms) => this.#after(ms))).item;
    if (fetched.id !== id) throw new Error("hera answered for another item");
    this.#checkDigests([fetched]);
    return fetched;
  }

  // A read of the session's own, asked of hera: never once the session has
  // closed, so that the second try of a read that waited out hera's wait is
  // not sent for a pairing that has ended meanwhile. It rejects then, as a
  // read that got no answer.
  #asks<R>(endpoint: Endpoint<R>): Promise<R> {
    return this.#closed ? Promise.reject(new Error("the session has closed")) : this.#client.call(endpoint);
  }

  // Whether the snapshot the session holds of `copy`'s item stands against
  // it, as against a screen's copy (item/copies.ts): it is of a later `rev`,
  // or marked as superseded at the copy's own.
  #standsAgainst(copy: Item): boolean {
    const stored = this.stored(copy.id);
    return stored !== null && (stored.rev > copy.rev || (stored.superseded && stored.rev === copy.rev));
  }

  // A call of the flow's, made by `call`: where it writes to an item
  // (`writeTarget`), the copy held of that item ends as the write begins and
  // again as it is answered, whatever the answer, since the item at hera is
  // then no longer what was read.
  #writing<R>(endpoint: Endpoint<R>, call: () => Promise<R>): Promise<R> {
    const target = writeTarget(endpoint);
    if (target === null) return call();
    this.#reads.changed(target);
    return call().finally(() => {
      this.#reads.changed(target);
    });
  }

  // The item a tag was found to name is kept, and the stream shown with it.
  #opens(item: Item, tag: string): OpenResult {
    this.#take(item);
    this.#refresh();
    return { type: "item", id: item.id, tag };
  }

  // The snapshots the flow is shown after each change: of every item with a
  // write on its way, and of those it watches. A snapshot marked superseded
  // is not shown: it is no longer the item as hera holds it, so that an
  // answer missing from it says nothing of what hera took.
  #watched(): Item[] {
    const ids = new Set([...this.flow.marks.get().sending, ...this.flow.itemsToWatch]);
    const items: Item[] = [];
    for (const id of ids) {
      const item = this.stored(id);
      if (item !== null && !item.superseded) items.push(item);
    }
    return items;
  }

  // Brings `local` and the stream into step with what the session holds:
  // `local` when the flow's marks or the opened marks have changed; the
  // stream with its items, the counts, the health and `local`, unless it
  // may not be shown yet or was last given the same.
  #refresh(): void {
    if (this.#closed) return;
    const marks = this.flow.marks.get(), flags = this.#hasFlags;
    if (this.#localOf === null || this.#localOf.marks !== marks || this.#localOf.opened !== this.#opened || this.#localOf.quiet !== this.#quiet || this.#localOf.flags !== flags) {
      this.#localOf = { marks, opened: this.#opened, quiet: this.#quiet, flags };
      this.local.set({ sending: marks.sending, queued: marks.queued, notSent: marks.notSent, opened: this.#opened,
        sendingLines: marks.sendingLines, reviewLines: marks.reviewLines, returned: marks.returned, quiet: this.#quiet, forms: this.forms,
        ...(marks.stepwise === undefined ? {} : { stepwise: marks.stepwise }), ...(marks.flagging === undefined ? {} : { flagging: marks.flagging }), ...(flags ? { flags } : {}) });
    }
    // The numbers at his press: an item a write of this device's has just
    // taken is out of them from now, and one given back is in them again.
    const heard = this.#countsHeard;
    this.#countsHeard = false;
    this.#dealt.note(new Set([...marks.sending, ...marks.queued]), this.#counted(), heard);
    const counts = this.counts;
    this.shownCounts.set(counts);
    if (!this.#mayShow) return;
    const local = this.local.get();
    const items = [...this.#inStream.values()];
    const fed = this.#fed;
    if (fed !== null && fed.counts === counts && fed.health === this.#health && fed.local === local && sameItems(fed.items, items)) return;
    this.#fed = { items, counts, health: this.#health, local };
    this.stream.update(items, counts, this.#health, local);
    // The rows the Inbox lists now, and what this device has a write out to: what became a row may raise its notification (J224).
    this.#tellRows();
    this.#rowsChanged();
    this.#autoSubmit();
  }

  // The sessions he has flagged as his to deal with at the computer (J272), as far as his own presses and the stream say, by id: each a flag of his
  // is on its way to, and each with an item in the stream that bears hera's stamp. The fleet's snapshot, which says it of every session, is read up to
  // 10 s after her flag stands.
  #flagged(): ReadonlySet<string> {
    const flagged = new Set(this.flow.marks.get().flagging ?? []);
    for (const item of this.#inStream.values()) if (this.#isStamped(item) && item.asker.session_id !== null) flagged.add(item.asker.session_id);
    return flagged;
  }

  // Whether hera takes a flag on a session, by her health (C8.31; J272); and whether `item` bears her stamp of one under such a hera. A gateway gone
  // back to one without the flag clears none, and a stamp left on an item says nothing there.
  get #hasFlags(): boolean {
    return this.#health?.session_flags === true;
  }

  #isStamped(item: Item): boolean {
    return this.#hasFlags && item.asker.flagged === true;
  }

  // The items of the stream that hera's numbers count, by id (C2.6): all but those of a session he has flagged (C8.31), which leave the numbers as
  // an item does that leaves the stream, and come into them again when the flag goes (stream/dealt.ts).
  #counted(): ReadonlyMap<string, Item> {
    const stamped = [...this.#inStream.values()].some((item) => this.#isStamped(item));
    return stamped ? new Map([...this.#inStream].filter(([, item]) => !this.#isStamped(item))) : this.#inStream;
  }

  // The reviews this session submitted by itself, by id: the version hera served each as, and when.
  readonly #autoSubmitted = new Map<string, { served: Item; at: number }>();
  // The ids whose submit is being made now.
  readonly #autoSubmitting = new Set<string>();
  // When this page last had a write of its own out to each item, by the flow's marks.
  readonly #wroteAt = new Map<string, number>();
  // The reviews this page did not step to, as it first saw each open: under which digest, and when.
  readonly #reviewSeen = new Map<string, { served: Item; at: number }>();
  // How long this page waits before it submits a review it did not step to: a share of the spread of its own.
  readonly #othersWaitMs = OTHERS_WAIT_MS + Math.floor(Math.random() * OTHERS_SPREAD_MS);

  // The copy this session has read of `item` with its text, of that version or a later one; else the item as held.
  #wholeOf(item: Item): Item {
    const copy = this.rowCopies.get().get(item.id);
    return copy !== undefined && copy.rev >= item.rev && !copy.withheld ? copy : item;
  }

  // Whether the session submitted the review of the form `id` by itself, lately, or is doing so now.
  autoSubmits(id: string): boolean {
    return this.#autoSubmitted.has(id) || this.#autoSubmitting.has(id);
  }

  // Submits each review whose one button is Submit answers, for him
  // (stream/submits.ts): once the device holds all it needs to answer it, a
  // Positron item's text among it; while hera is heard and the page is
  // shown, so that of his devices the one he is at makes the answer; by the
  // flow, as his own tap on its button would, so that the strip says it and
  // offers its Undo. One that comes back open with the digest it was
  // submitted with, within a minute, was undone or not delivered: it is a row
  // from then on, and so is one the flow refused. hera says the same of a
  // review whose answer came to nothing, to every page (submits.ts,
  // `cameBack`), which the stream's model reads.
  //
  // Of the pages that show it, the one he answered the form's last question
  // on submits at once, and has the strip's Undo: the page that had a write
  // of its own out to the item within OWN_STEP_MS. Any other page, another
  // tab or another device that is shown too, waits its `#othersWaitMs` from
  // its first sight of the review, and submits only if the review is open
  // still. Until 2026-12-03's browser run every page that was shown
  // submitted at once: hera took one answer and refused the others, each of
  // which said `Already answered on <device>` on its strip, and with a
  // desktop and a phone both shown the one in his hand lost as often as not,
  // and had no Undo.
  #autoSubmit(): void {
    if (this.#closed || this.#state !== "live" || !this.#visible) return;
    const marks = this.flow.marks.get(), now = this.#now();
    for (const [id, made] of this.#autoSubmitted) if (now - made.at > AUTO_SUBMIT_MEMORY_MS) this.#autoSubmitted.delete(id);
    for (const [id, at] of this.#wroteAt) if (now - at > OWN_STEP_MS && !marks.sending.has(id)) this.#wroteAt.delete(id);
    const open = new Set(this.stream.submits.map((item) => item.id));
    for (const id of this.#reviewSeen.keys()) if (!open.has(id)) this.#reviewSeen.delete(id);
    let listed = false;
    for (const stored of this.stream.submits) {
      const id = stored.id;
      if (this.#autoSubmitting.has(id) || marks.sending.has(id) || marks.queued.has(id)) continue;
      const item = this.#wholeOf(stored);
      const key = submitOnly(item);
      if (key === null || !deviceCanAct(item)) continue;
      const made = this.#autoSubmitted.get(id);
      if (made !== undefined && sameServedDigest(made.served, item)) {
        this.stream.unsubmitted.add(id);
        listed = true;
        continue;
      }
      if (!this.#wroteAt.has(id)) {
        const seen = this.#reviewSeen.get(id);
        const first = seen !== undefined && sameServedDigest(seen.served, item) ? seen.at : now;
        if (first === now) this.#reviewSeen.set(id, { served: item, at: now });
        const left = first + this.#othersWaitMs - now;
        if (left > 0) {
          this.#setTimeout(() => this.#autoSubmit(), left);
          continue;
        }
      }
      this.#autoSubmitting.add(id);
      this.#autoSubmitted.set(id, { served: item, at: now });
      const fail = (): void => {
        this.stream.unsubmitted.add(id);
        this.#fed = null;
        this.#refresh();
      };
      void this.flow.answer(new ItemCopies().show(item), key, null, "screen")
        .then((result) => { if (result.type === "refused" || result.type === "uncertain") fail(); }, fail)
        .finally(() => this.#autoSubmitting.delete(id));
    }
    if (listed) {
      this.#fed = null;
      this.#refresh();
    }
  }

  // Sends the outbox's due entries through the flow, one flush at a time:
  // one asked for while another runs goes once that has ended. Before each
  // flush the messages that no longer go by themselves are moved back to
  // their chats (the design, 7.5: "an older message returns to its
  // composer"), as the flow's own reading of the outbox also asks at each
  // tick.
  #flush(): void {
    if (this.#closed) return;
    if (this.#flushing) {
      this.#flushOwed = true;
      return;
    }
    this.#flushing = true;
    void this.flow.moveExpiredMessages(this.#now()).catch(() => undefined).then(() => this.flow.flush()).catch(() => undefined).then(() => {
      this.#flushing = false;
      if (!this.#flushOwed) return;
      this.#flushOwed = false;
      if (this.#state === "live" && this.#visible) this.#flush();
    });
  }

  // Reads the outbox again into the flow's marks, as another tab of the
  // browser may have left it (7.8), one reading at a time: a tick that comes
  // while one is on its way asks for no second. A reading that fails leaves
  // the marks as they were, and the next tick reads again.
  #reread(): void {
    if (this.#rereading) return;
    this.#rereading = true;
    void this.flow.refreshQueued().catch(() => undefined).then(() => {
      this.#rereading = false;
    });
  }

  // The flow's word of an Undo's tap. Whoever asked to hear of it is told
  // first, by what the write was to (`onUndone`). And for the time log
  // (S5.6): of a swipe answer still on its
  // way, the Undo is counted once the answer is logged (`swipeAnswer`); of
  // any other write, it is a correction of the latest full-swipe answer to
  // the item, which the log marks within its 10 minutes and passes over
  // otherwise.
  #undoTold(answerId: string | null, target: string): void {
    for (const listener of [...this.#undoneListeners]) this.#guarded(() => listener(target));
    if (answerId !== null && this.#swipes.has(answerId)) {
      this.#undoneSwipes.add(answerId);
      return;
    }
    void this.#correct(target);
  }

  async #correct(itemId: string): Promise<void> {
    try {
      if (await this.timing.corrected(itemId)) await this.#judge();
    } catch {
      // The session has closed, or the log cannot be written: nothing is marked.
    }
  }

  // Judges the full swipe over the time log's last 30 days (S5.6). Under
  // `automatic` with no trip recorded, the first verdict that turns it off is
  // kept in the settings as the trip, now, with the counts of the records
  // that verdict read (`judged`, settings/rules.ts), and keeps it off until
  // John changes the setting. Under `on`, `off` or a trip recorded the log is
  // not read. A log that cannot be read judges as an empty one, which trips
  // nothing; a trip the store cannot keep stands for this visit.
  async #judge(): Promise<void> {
    const settings = this.settings.get();
    const open = settings.full_swipe === "automatic" && settings.full_swipe_tripped_at === null;
    let records: TimingRecord[] = [];
    const at = Math.round(this.#now());
    if (open) {
      try {
        records = await this.timing.records(at - TIMING_MAX_AGE_MS);
      } catch {
        records = [];
      }
    }
    // The settings changed while the log was read: the verdict is theirs to give, by the judging that change began.
    if (this.#closed || this.settings.get() !== settings) return;
    const enabled = fullSwipeEnabled(settings, records);
    const tripped = judged(settings, records, at);
    if (tripped !== settings) {
      try {
        await this.#keepSettings(tripped);
      } catch {
        // The verdict stands for this visit.
      }
    }
    if (!this.#closed) this.fullSwipe.set(enabled);
  }

  // Keeps `next` in the cell, then in the store. The theme is the theme
  // controller's key of the one record (app/theme.ts), which it writes by
  // itself: the theme the store holds stays, so that a record written here
  // never puts back a theme John has changed since. A write that changed the
  // record, and one over a record that could not be read, is told to the
  // other tabs once the store has it (`settingsWritten`); one that left the
  // record as it was is told to nobody. While it is on its way no record
  // another tab told of is put over the cell (`#hearSettings`).
  async #keepSettings(next: Settings): Promise<void> {
    this.#keeping += 1;
    try {
      this.settings.set(next);
      let kept: Settings | null = null;
      try {
        kept = await this.#settingsStore.read();
      } catch {
        // The settings given are written as they are.
      }
      if (this.#closed) return;
      const record = kept === null || kept.theme === next.theme ? next : { ...next, theme: kept.theme };
      if (record !== next && this.settings.get() === next) this.settings.set(record);
      await this.#settingsStore.write(record);
      if (kept === null || !sameSettings(kept, record)) this.settingsWritten();
    } finally {
      this.#keeping -= 1;
    }
  }

  // Another tab told this one that the settings' record was written: the
  // record is read again into the cell, the count moves on by one, and the
  // full swipe is judged under what was read. A record that cannot be read
  // leaves the settings as they are. While a write of this session's own is
  // on its way the cell is left alone: what was read is the record before
  // that write, which is told to the other tabs in its turn. A listener that
  // throws as it is told keeps nothing of this from being done, and what it
  // threw is handed to `onFault`: nobody awaits a message's hearing.
  async #hearSettings(): Promise<void> {
    let kept: Settings | null = null;
    try {
      kept = await this.#settingsStore.read();
    } catch {
      // The settings stay as they are.
    }
    if (this.#closed) return;
    const read = kept !== null && this.#keeping === 0 && !sameSettings(kept, this.settings.get()) ? kept : null;
    if (read !== null) this.#guarded(() => this.settings.set(read));
    this.#guarded(() => this.settingsHeard.set(this.settingsHeard.get() + 1));
    if (read === null) return;
    try {
      await this.#judge();
    } catch (error) {
      this.#fault(error);
    }
  }

  // C5.1's check, while it is on, of `items`, which the session has just read
  // from hera: each one's served digest against the one the page computes. A
  // withheld item has none to compute. It holds up nothing: the read goes on
  // at once, and what was read is kept and shown whatever the check finds. A
  // digest that cannot be computed at all, of a text that has no canonical
  // form (C5.2), ends the check and tells nothing.
  #checkDigests(items: readonly Item[]): void {
    void (async (): Promise<void> => {
      for (const item of items) {
        if (this.#closed || !this.#digestsChecked()) return;
        if (await servedDigestDiffers(item)) this.#digestMismatch(item.id);
      }
    })().catch(() => undefined);
  }

  // Resolves once `ms` have passed, at a tick, or when the session closes.
  #after(ms: number): Promise<void> {
    return new Promise((go) => {
      this.#waits.push({ dueMs: this.#now() + ms, go });
    });
  }

  // What the fleet is due at `nowMs` is read (`FleetModel.readDue`: the
  // snapshot every 30 s while a fleet view is shown, the details that are
  // due, the lines of the rows on screen), unless the read a tick before
  // began has not ended: a read hera is slow to answer is not followed by
  // another, and holds up no tick. Nothing waits for it.
  #readFleet(nowMs: number): void {
    if (this.#fleetReading) return;
    this.#fleetReading = true;
    void this.fleet.readDue(nowMs).catch(this.#fault).then(() => {
      this.#fleetReading = false;
    });
  }

  // The items whose rows' text is asked for, in the order it is asked for:
  // the stream's rows on screen, the rest of the stream's rows, and the
  // History's rows as held. Each once.
  //
  // A row on screen is asked for at each version of its item, at the rows'
  // pace, as ever. A row that is not on screen is asked for once, and not
  // at all where it was asked for while it was on screen (`#askedBehind`),
  // until a purge takes the text: hera's 30 item reads a minute are shared by the rows'
  // reads, the reads by tag and the reads of an item whole, and a work
  // session whose chat moves every few seconds, asked for again at each of
  // its versions with no list in sight, took the reads of the item's screen
  // John was on (the acceptance run of 2026-11-30: hera's 429 to an item
  // read whole). Its later versions are read once its row is on screen.
  #drawnRows(): Item[] {
    // A review the session submits by itself is read whole like a row on screen: a Positron one is answered only once its text has come.
    const visible = new Set([...this.#rows.visible, ...this.stream.submits.map((item) => item.id)]), rows = [...this.stream.submits, ...this.stream.rows];
    if (!this.#rowsAtOnce) return rows.filter((item) => visible.has(item.id));
    const behind = [...rows.filter((item) => !visible.has(item.id)), ...this.history.view.get().days.flatMap((day) => day.items)]
      .filter((item) => !visible.has(item.id) && !this.#askedBehind.has(item.id));
    const listed = [...rows.filter((item) => visible.has(item.id)), ...behind];
    const seen = new Set<string>();
    return listed.filter((item) => !seen.has(item.id) && seen.add(item.id) !== undefined);
  }

  // The rows' text is asked for now, where the page may hold it and hera is
  // heard: as a sync brings the stream's rows and as the History's pages
  // come, without waiting for the tick (the owner's word of 2026-11-30: a
  // work session's row must say which session asks, and what, without being
  // opened; J81).
  #rowsChanged(): void {
    if (this.#rowsAtOnce && this.#state === "live" && this.#mayHoldText()) this.#fetchRows(this.#now());
  }

  // The fetch of Positron text the rows the page draws are due at `nowMs`,
  // if any (positron/rowFetch.ts): every row of the stream, on screen or
  // not, and every row of the History, since a row that says `Positron
  // item` tells John nothing. `GET /v1/items?ids=` for the ids it gives, what
  // came kept under the text cache's epoch read before the call, and the
  // rows' copies set from what the cache then holds, unless the text was
  // purged meanwhile. What came of an item that was marked as superseded
  // while the fetch was out (`marksOf`) is not kept, and the item is not
  // settled by this reply: it is asked for again.
  #fetchRows(nowMs: number): void {
    const request = this.#rows.due(this.#drawnRows(), this.rowCopies.get(), nowMs);
    if (request === null) return;
    // Each row asked for is asked for no second time while it is not on screen, unless this read fails.
    for (const id of request.ids) this.#askedBehind.add(id);
    const epoch = this.#text.epoch;
    const marks = new Map(request.ids.map((id) => [id, this.marksOf(id)]));
    const markedSince = (id: string): boolean => this.marksOf(id) !== marks.get(id);
    void (async (): Promise<void> => {
      let items: (Item | null)[];
      try {
        items = (await this.#client.call(readItems(request.ids))).items;
      } catch (error) {
        this.#rows.failed(request, error, this.#now());
        // Nothing came: the rows are owed their text still, on screen or not.
        for (const id of request.ids) this.#askedBehind.delete(id);
        return;
      }
      if (this.#closed) return;
      // Each item read is checked (C5.1), whether or not it is kept.
      const read = items.filter((item) => item !== null);
      this.#checkDigests(read);
      this.#text.store(read.filter((item) => !markedSince(item.id)), epoch);
      const held = new Map<string, Item>();
      for (const id of request.ids) {
        const copy = this.#text.item(id);
        if (copy !== null) held.set(id, copy);
      }
      const copies = this.#rows.received(request, held);
      for (const id of request.ids) if (markedSince(id)) this.#rows.unsettle(id);
      if (copies.size > 0) {
        this.rowCopies.set(new Map([...this.rowCopies.get(), ...copies]));
        // A Positron review's text has come: whether it has Submit answers alone is read off this copy (the stream's `whole`), so the stream is arranged anew.
        // And so for a Positron question that lists no option: the filter by kind reads off this copy that it is an ask and no poll (stream/filter.ts; CC-210).
        if ([...copies.values()].some((copy) => copy.form?.review === true || asksForWords(copy))) this.#fed = null;
        this.#refresh();
        this.#autoSubmit();
      }
      // More rows than one read takes: the next goes once the reads' pace allows, and not only at the next tick.
      if (this.#rows.owes(this.#drawnRows(), this.rowCopies.get())) this.#setTimeout(() => this.#rowsChanged(), ROW_FETCH_PACE_MS);
    })();
  }
}
