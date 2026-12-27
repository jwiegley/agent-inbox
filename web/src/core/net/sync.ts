// The sync engine (the design, 7.4): what keeps the cache in step with hera
// while the page is visible. It catches up with `GET /v1/sync` until the page
// it reads reaches hera's head (C2.4), replaces the cache from the open items
// when hera says the cursor is too far behind (C2.5; 7.3), and by its own
// judgement where the log's past is not worth the walk (below), follows the
// stream from the cursor, and when the stream ends waits out reconnect.ts's
// delay and begins again with a sync.
//
// No replay of the past (John's word of 2026-12-14: a home-screen app opened
// for the first time read "every single item in the entire history from the
// beginning, one by one", for about 30 s). hera compacts its log seldom, so
// a cursor of 0 is answered with every event hera ever wrote, page after
// page, and no 410. The page keeps no history (7.3), a chat reads its
// messages by its own call, and the read history reads hera's pages, so the
// walk brings nothing that the open items do not: the engine goes by the
// resync, as after a 410, in two places.
//
// - A fresh cache: the engine's place is the cursor 0 in a cache that no
//   sync has confirmed (`Cache.syncedAt` null), as after a pairing, after the
//   seven days, and after the cache was emptied. The round begins with the
//   resync, and no page is asked before it: the first is asked from the
//   head the open items came with.
// - Far behind, before the engine has once reached hera's head: a page of
//   a catch-up stops short of a head that is more than FAR_BEHIND_EVENTS
//   past the place it was asked from. The page is not written, and the
//   round goes on by the resync. So it is for a page opened anew on a cache
//   of days ago, whose memory holds nothing yet. An engine that has reached
//   head since it was made walks the log however far behind it finds
//   itself, as a desktop tab does that was hidden overnight: its page may
//   still track a write of his whose settling only the log's events carry,
//   a hold's end and the item's later versions, which a resync does not
//   bring (item/answerFlow.ts), and its replacement of the cache would move
//   it under another tab whose stream is live (7.8).
//
// What a resync passes over (C1.6; CC-195). The open items say nothing of
// an item that left the stream in the events the resync did not read, and
// such an item may have turned Positron first: a walk would have been handed
// its snapshot, and the cache's write of it would have swept the draft, the
// condition and the waiting messages the stores kept of it (store/cache.ts).
// So the replacement lists every item whose words the stores hold and it
// did not bring (`Cache.owed`), and once a catch-up has reached hera's
// head, before the stream opens, the engine asks hera of them
// (`GET /v1/items?ids=`) and settles them by her answer (#settleOwed): only
// the words of an item she names as one that is not Positron's stay. A read
// she did not answer leaves the list in the store, and each later round
// asks again after its catch-up, this page's or the next's. Such a read is
// told to onFault, by the class of what failed it and how many ids stay
// owed (OwedUnsettled), and sets no fault.
//
// Each counts as the round's resync (below): a round that has resynced
// catches up page by page, however far, and answers no 410 with another;
// and a fresh cache whose resync failed is resynced again only after the
// delay.
// A fresh cache is never walked, whatever its round has done: one that was
// emptied under the engine after the round's resync is resynced once more,
// and no further, since a round reloads once before a delay.
//
// The machine, from 7.4. The engine starts `hidden`.
//
// - `hidden`, on setVisible(true): `syncing`.
// - `syncing`, at a round's start on a fresh cache: `resyncing`.
// - Any state but `unpaired`, on setVisible(false): whatever is on its way is
//   aborted, the stream included; `hidden`.
// - `syncing`, on a page short of head: the next page is asked; unless the
//   head is more than FAR_BEHIND_EVENTS past the place the page was asked
//   from, the engine has not yet reached head since it was made and the
//   round has not resynced, when the page is not kept: `resyncing`.
// - `syncing`, on a page that reaches head: `connecting`; unless its audit
//   page has more, when the device's own check of it decides (C2.4;
//   #catchUp): it verified none, `connecting` all the same, under the
//   device's alarm; the checkpoint moved, the next page is asked from the
//   same place, once AUDIT_PAGE_GAP_MS have passed; it did not move,
//   `backoff`.
// - `syncing` or `connecting`, on the round's first 410 `resync`: `resyncing`.
// - `resyncing`, once the open items have replaced the cache: `syncing`.
// - `connecting`, when the stream opens, which is hera's 200 with the content
//   type `text/event-stream` and no other answer: `live`.
// - `live`, when the stream ends for any reason but the engine's own abort:
//   `backoff`.
// - `syncing`, `resyncing` or `connecting`, on 403 `device_revoked`:
//   onRevoked is awaited, a change with `revoked` is reported, and the state
//   is `unpaired`, for good.
// - The same three, on 401 `signature_stale`: the clock mark is set, in the
//   place of any line of hera's; `backoff`.
// - The same three, on any other refusal: hera's line is kept, in the place
//   of the clock mark; `backoff`. Where the refusal is hera's 429 of a page
//   asked for an audit that has more, the delay is the wait hera names
//   (`retry_after_s`) and none of reconnect.ts's.
// - The same three, on no answer or no pairing: `backoff`.
// - The same three, and `live`, on a fault: the fault is set on the
//   connection; `backoff`.
// - `backoff`, when the delay has passed, or on online(): `syncing`.
//
// A fault is a failure that is neither hera's refusal nor hera's silence, so
// that the freshness line does not read offline while hera is fine: a store
// that fails (`store`), an answer that cannot be read (`decode`), and an
// error of the engine's own or of one of its listeners (`internal`). It is
// told once to onFault, for the page's console, when it is set, and stands
// in the offline line's place (stream/freshness.ts). The engine keeps its
// delays and tries again. A sync that reaches head clears a fault of the
// sync's own half of a round; one that the stream's half set, its opening
// or a frame, stands until a stream next opens, so that a stream that fails
// round after round is told once and shown throughout.
// Nothing a listener throws ends the loop while the page is visible.
//
// A round is one sync and the stream that follows it, from `syncing` to the
// next `backoff`. Once it has resynced, whatever asked for the resync, a
// 410, a fresh cache or a place far behind, neither a 410 nor a place far
// behind brings another: a second 410 in the round, the sync's or the
// stream's, is a refusal like any other, so that a hera that answers every
// cursor with 410 is asked again after a delay and not at once; and a page
// that is far behind after the round's resync is taken as any page is. Only
// a cache emptied under the engine after that resync, which is fresh again,
// is resynced a second time (above).
//
// The cache is every tab's and window's of the browser, each with an engine
// and a stream of its own (7.8). So an engine reports by its own place, which
// it keeps in memory: the cache's epoch as it read it, and the seq of the
// last event it has itself taken and reported. It asks each page and opens
// its stream from that seq, never from the cursor another tab moved. A write
// is conditional in its own transaction (store/cache.ts):
//
// - Where the cache is not yet past the event, the event is written and the
//   cursor moves forward.
// - Where another tab has stored it already, nothing is written, and the
//   event is applied in this tab and reported all the same: its item by its
//   id and with the snapshot this tab was brought, where the cache's own is
//   the same or a newer one; a message and a hold from the event itself.
// - Where the cache is another epoch's than the engine's, or its cursor is
//   behind the engine, another tab replaced the cache whole, by its resync,
//   or the store was emptied. The engine writes nothing: it asks its owner
//   first (SyncDeps.onMoved), since a store is emptied at a revocation
//   another window read and at another window's pairing, and the key the
//   engine signs under is then the database's no more. An engine its owner
//   stopped there does nothing more. Else it takes its place from the cache
//   again, reports everything the cache holds as a resync's change, and
//   goes on from the stored cursor, once without a delay.
//
// A record of the cache that cannot be read, one that no call of the cache
// wrote or that this build's decoders refuse, has the same way out: the
// engine empties the cache, never the key, takes its place in the empty
// cache and builds it again from hera, once without a delay. A cache that
// cannot be read after that is the `store` fault.
//
// The gateway decides every state and every number (C1.1, C2.6): the engine
// stores what hera sends, as cache.ts keeps it, and reports each thing it
// applied as one SyncChange. It verifies no audit record, keeps no journal,
// watches no roster and sets no badge: it hands each page's audit page and
// roster to the change for the modules that do, and asks them where the
// audit stands (SyncDeps.auditAfter) before each page and after one that says
// the audit has more.
import { servedDigestDiffers } from "../digest";
import { Cell } from "../observe";
import { movedUnder } from "../store/cache";
import type { Cache, PageWrite, Stand } from "../store/cache";
import { DecodeError } from "../wire/decode";
import type { Device } from "../wire/device";
import { KNOWN, isKnown } from "../wire/enums";
import type { ChatMessage, FleetFrame, Hold, UnreadItemEvent, WireEvent } from "../wire/events";
import type { Health } from "../wire/health";
import { isItemId } from "../wire/ids";
import { withheldForm } from "../wire/item";
import type { Item } from "../wire/item";
import type { AuditPage, Counts } from "../wire/sync";
import { parseWireTime } from "../wire/time";
import { GatewayError } from "./client";
import type { GatewayClient } from "./client";
import { IDS_LIMIT, openItems, readItems, sync } from "./endpoints";
import type { HerasClock } from "./herasClock";
import { ReconnectPolicy } from "./reconnect";
import { decodeFrame, unreadItemOf } from "./sse";
import type { SseMessage, SseOutput, StreamFrame } from "./sse";
import { followStream } from "./stream";
import type { StreamDeps } from "./stream";

// Where the machine stands. `untilMs` is when a backoff's delay ends, by the page's clock.
export type SyncState = { name: "hidden" } | { name: "syncing" } | { name: "resyncing" } | { name: "connecting" } | { name: "live" } | { name: "backoff"; untilMs: number } | { name: "unpaired" };

// Why the engine cannot go on though hera may be fine.
// - store: the cache could not be read or written, or the wipe of a revocation failed.
// - decode: hera's answer could not be read: a page whose own keys cannot be
//   read, one that goes nowhere, a stream's answer that is no stream.
// - internal: an error of the engine's own, or of a listener it told.
export type FaultKind = "store" | "decode" | "internal";

// Whose fault a report is of: the sync engine's, or the page's own outside
// the engine, which the app tells by the same hook: what its session
// rejected a change with, what a listener of its cells threw, what a port
// of the browser's rejected with, the store's refusal of the watch's own
// work, a database opened at a newer version (app/inboxApp.ts).
export type FaultSource = "sync" | "page";

// What the page's console is given for a fault: whose it is, its kind and
// the error's name. The message is added only for the two errors of this
// client whose message holds a call or a place and never a value, a place
// naming no key of a dictionary either (wire/decode.ts); any other error's
// may hold what hera sent, a Positron item's text among it, which no log
// may hold (C1.6).
//
// The report names the engine, `sync fault`, only where the engine is the
// source.
export function faultReport(kind: FaultKind, error: unknown, source: FaultSource = "sync"): string {
  const what = error instanceof Error ? error.name : typeof error;
  const safe = error instanceof GatewayError || error instanceof DecodeError;
  return source + " fault (" + kind + "): " + what + (safe ? ": " + error.message : "");
}

// What the freshness line needs beside the state.
export interface Connection {
  // When hera was last heard, by the page's clock: a sync that reached head,
  // or a frame or a comment of the stream. Null until one is.
  lastHeardMs: number | null;
  // When a sync last reached head. At first the time the engine was given,
  // the last sync of an earlier open.
  lastSyncedMs: number | null;
  // hera's `error.reason` for the last refusal that was neither the clock's,
  // nor a revocation, nor the 410 a resync answers, as it stands (C11.0);
  // null again once a sync reaches head, and once the clock's refusal takes
  // its place.
  refusalLine: string | null;
  // True from a 401 signature_stale until a sync reaches head or hera refuses
  // for another reason: the device's clock differs from hera's by more than a
  // minute (7.4).
  clockOff: boolean;
  // The fault that stands; null while there is none. One that the sync's
  // half of a round set stands until a sync reaches head. One that the
  // stream's half set, the stream's opening or a frame, stands until a
  // stream next opens, whatever the syncs between reach, and until the engine
  // is stopped or hera revokes the device: so a stream that fails round
  // after round is told once, and the line keeps the fault across the
  // retries. While both halves have one, this is the sync's.
  fault: FaultKind | null;
}

// What one page, one resync, one message of the stream or a revocation
// changed, for the screens to refresh. Every key is there; one that the
// change does not carry is empty, null or false.
export interface SyncChange {
  // The ids of the items read, each once, in the order they came. An item
  // that has left the unread stream is named too: the cache has dropped it.
  // So is one whose snapshot could not be read: what the cache keeps of it
  // is marked as needing the pane (wire/item.ts).
  items: string[];
  // The snapshots the change brought that could be read, every one, in the
  // order they came, whether this tab wrote them or another tab had (7.8):
  //
  // - of a page or of an event of the stream, each as hera served it: with
  //   its context, which the cache never keeps, and also where the item has
  //   left the unread stream, so that the cache has dropped it;
  // - of a resync, the open items as hera served them;
  // - of a reload, after the cache was replaced or emptied under the
  //   engine, what the cache holds, in the form the cache keeps.
  //
  // So an id of `items` with no snapshot here is an update that could not be
  // read, and an item with two snapshots in a page has both, the later last.
  // The converse does not hold: an item with a snapshot here may have had a
  // later update in the same page that could not be read, which `unread`
  // names. A snapshot may be older than the one the cache keeps, where
  // another tab stored a later event first: an item's own `seq` says which
  // is the later. [] for a change that brought no item.
  snapshots: Item[];
  // The ids of `items` whose latest word in the change could not be read,
  // each once: hera holds a later state of the item than any snapshot here.
  // Of a page, every item whose last event in it could not be read, whether
  // or not an earlier event of the page brought a snapshot of it, which is
  // what the cache is given to mark (writesOf); of the stream, the item of an
  // event that could not be read. What a screen holds of each is to be marked
  // as superseded once the change's snapshots are taken. [] for a resync, a
  // reload and every other change: what could not be read of the open items
  // names no item.
  unread: string[];
  // The chat messages (C2.2) and the holds (C2.3) read, in their order. The cache keeps neither (7.3).
  messages: ChatMessage[];
  holds: Hold[];
  // A page's counts, or a `counts` frame's, which is stored nowhere (7.4).
  counts: Counts | null;
  // A page's health when it brought one that could be read, or a `health` frame's, which is stored nowhere.
  health: Health | null;
  // The whole roster: a page's, or the cache's after a `roster` event of the stream.
  roster: Device[] | null;
  // The stream's `fleet` frame, of which nothing is stored (C2.4).
  fleet: FleetFrame | null;
  // A page's audit page, for the module that verifies the chain.
  audit: AuditPage | null;
  // hera's `server_time` on a page that reaches head, the last of a catch-up:
  // only then does the cache hold everything hera held when it served the
  // page. Null for an earlier page and for every other change.
  serverTime: string | null;
  // True for the change of a resync, whose items replaced the cache (C2.5).
  resynced: boolean;
  // True once hera has revoked the device and onRevoked has resolved (the design, 5.3).
  revoked: boolean;
}

export interface SyncDeps {
  client: Pick<GatewayClient, "call" | "open">;
  cache: Cache;
  // The bundle id, 64 hex, which every sync reports (the design, 5.6 row 10).
  build: string;
  // When a sync last reached head before this engine was made, from the cache; null when none has.
  lastSyncedMs: number | null;
  // Where the page stood in the cache when it read what it opened on
  // (Cache.stand, taken before that read): the engine's place begins there,
  // so that what another tab stores between the page's read and the engine's
  // first round is asked for, and reported, like anything else the page has
  // not seen. Left out, the engine takes its place at its first round.
  at?: Stand;
  // The time, in milliseconds since 1970.
  now: () => number;
  // The measure of hera's clock against the device's that the engine keeps
  // (herasClock.ts): it measures at each sync page that reaches hera's head.
  // The owner hands in the one that the session it made before the engine
  // reads through.
  clock: HerasClock;
  // Resolves once `ms` have passed; rejects, and leaves nothing behind, when `signal` aborts first.
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  // The stream's own timer, for its 45 s without a byte (stream.ts).
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  // Hears each change, after what it names has been written.
  onChange: (change: SyncChange) => void;
  // hera has revoked the device: wipes the stores and deletes the key, where
  // they are still that device's (5.3; app/inboxApp.ts). The revocation is
  // reported only once this has resolved; while it rejects, the engine sets
  // the `store` fault and backs off, and the next sync, which hera refuses in
  // the same way, calls it again.
  onRevoked: () => Promise<void>;
  // The cache was replaced or emptied under the engine (7.8): awaited before
  // the engine takes its place in the cache again, which writes an epoch
  // into an emptied store, and so before the sync that follows is signed.
  // Another window empties the stores where it read a revocation first or
  // paired the browser again, so the owner looks here whether the key the
  // engine signs under is still the database's, and stops the engine where
  // it is not (app/inboxApp.ts): a stopped engine takes no place, writes
  // nothing and asks hera nothing. What it rejects with is the `internal`
  // fault: no place is taken, and it is asked again after the delay. It is
  // asked too where the engine emptied the cache itself, for a record that
  // could not be read.
  onMoved: () => Promise<void>;
  // Told each fault once, when it is set and not while it stands, with the
  // error that set it: for the page's console, through faultReport. And
  // told an OwedUnsettled, which sets no fault and stands nowhere: a read
  // of what a resync left owed that settled nothing (#unsettled), under
  // the kind its cause would be, a repeat of the last one told left out.
  onFault: (kind: FaultKind, error: unknown) => void;
  // Where the device's check of the audit stands (AuditStand): its `seq` is
  // what each page is asked from. It is asked again after a page that
  // reached head whose audit page says it has more (C2.4 serves at most
  // 1,000 summaries a page). A check that
  // verified none ends the sync as synced, and the stream opens; else a seq
  // above the one that page was asked with asks another page, once
  // AUDIT_PAGE_GAP_MS have passed, and one that is not ends the sync in the
  // delay. So what verifies a change's records has checked them before
  // onChange returns, or answers only once it has.
  auditAfter: () => Promise<AuditStand>;
  // Whether C5.1's check of the served digests is on (7.6 item 5): asked before each item.
  checkDigests: () => boolean;
  // Told the id of each item whose served digest is not the one the page computes.
  onDigestMismatch: (itemId: string) => void;
}

// Where the device's own check of the audit stands, as the engine is told it
// (SyncDeps.auditAfter).
// - seq: the last audit record the device verified.
// - verified: whether the check of the last audit page the device took came
//   to a checkpoint. It is false only where that check verified none of the
//   page, the chain having broken, the page having stopped short of its head
//   or the audit ending before the checkpoint (C2.4): the device's alarm
//   stands then, the checkpoint stays, and another page asked from it would
//   bring the same records.
export interface AuditStand { seq: number; verified: boolean }

// How long the engine waits after a page that reached head whose audit has
// more, before it asks the next. C3.1 gives a device 600 signed requests a
// minute with bursts of 120, so a bucket takes one request back each 100 ms;
// a browser's first verification of a long audit is page after page of 1,000
// records, and asked as fast as hera answers it would spend the burst and
// be refused. At this gap it spends less than the bucket takes back, however
// long the audit is.
export const AUDIT_PAGE_GAP_MS = 150;

// How far behind hera's head the first catch-up of an engine may find its
// place and still walk the log, counted in seqs, of which the log gives each
// event the next: past this many it goes by the resync. C2.4 serves 500 events a page, so a
// walk is four pages at most after the one that says how far the head is,
// and a device that was away for longer reads the open items in one call.
// At the rate hera's log grew in its first fifteen days, some 6,000 events
// a day, it is a third of a day away.
export const FAR_BEHIND_EVENTS = 2_000;

// The status of the refusal by which hera paces a device, with its `retry_after_s` (C3.1).
const TOO_MANY_REQUESTS = 429;

// How long hera asks the device to wait, where `error` is its 429 and names a
// `retry_after_s` above 0; null for any other failure.
function herasWaitMs(error: unknown): number | null {
  if (!(error instanceof GatewayError) || error.kind !== "refused" || error.status !== TOO_MANY_REQUESTS) return null;
  const waitS = error.refusal?.error.retry_after_s ?? null;
  return waitS !== null && waitS > 0 ? waitS * 1_000 : null;
}

// A sync page whose `next` neither reached `head` nor moved past the cursor: asking again from the same cursor would loop.
class SyncStalled extends Error {}

// A page that reached head whose audit page has more and whose check came to
// a checkpoint, while that checkpoint has not moved past the seq the page was
// asked with: asking again with the same seq would loop. It is no fault, and
// sets none: the sync ends in the delay, and the line reads offline. A check
// that came to no checkpoint, the chain having broken, is not this: the sync
// ends as it did, live, under the device's own alarm (security/).
class AuditStalled extends Error {}

// A page of a catch-up that stops short of a `head` more than
// FAR_BEHIND_EVENTS past the place it was asked from, of an engine that has
// not yet reached head, in a round that has not resynced: the page is not
// written, and the round goes on by the resync. It is no failure and shows
// nothing.
class FarBehind extends Error {}

// The cache failed: `cause` is what it rejected with.
class StoreFailure extends Error {
  constructor(cause: unknown) {
    super("the store failed", { cause });
  }
}

// What is told of a failure of the store: the store's own error, not the wrapping that marks it.
function causeOf(error: unknown): unknown {
  return error instanceof StoreFailure || error instanceof CacheUnreadable ? error.cause : error;
}

// The fault that `error` is, when a round or its stream failed with it; null
// for a failure that is none: hera's refusal, no answer, no pairing, the
// caller's abort, an audit whose verified checkpoint does not move.
function faultOf(error: unknown): FaultKind | null {
  if (error instanceof StoreFailure || error instanceof CacheUnreadable) return "store";
  if (error instanceof SyncStalled) return "decode";
  if (error instanceof AuditStalled || error instanceof FarBehind) return null;
  if (error instanceof GatewayError) {
    if (error.kind === "decoding") return "decode";
    // A target the client would not send is the client's own error.
    return error.kind === "target" ? "internal" : null;
  }
  return "internal";
}

// A read of what a resync left owed that settled nothing (#settleOwed): hera
// refused it, did not answer it, or answered what cannot be read. It is no
// fault of the engine's as the head of this file has one: none is set, the
// freshness line reads what it read, and the round goes on to its stream.
// It is told to onFault all the same, so that the page's console says that
// the device still holds words which nothing has said it may keep: until
// 2026-12-18 nothing said so anywhere (audit-49, F3), and the next asking is
// at the next round's head, which can be hours on.
//
// Its name is all that the report gives of it (faultReport), and holds no
// word of any item: the class of what failed the read, and how many ids
// stay owed, `OwedUnsettled(refused 429, 3 owed)`. The class is, for a call
// that failed, the kind of its failure and a refusal's status, the client's
// own fixed words and hera's number (GatewayErrorKind of client.ts); for
// anything else the error's name, or the type of what was thrown. Never the
// cause's message, an id, or anything else hera sent.
export class OwedUnsettled extends Error {
  // How many ids stay owed: those of the read that failed and of every read after it, which was not made.
  readonly count: number;

  constructor(cause: unknown, count: number) {
    super("a read of what a resync left owed settled nothing", { cause });
    this.name = "OwedUnsettled(" + causeClass(cause) + ", " + String(count) + " owed)";
    this.count = count;
  }
}

// The class of what failed a read, as OwedUnsettled names it.
function causeClass(cause: unknown): string {
  if (cause instanceof GatewayError) return cause.status === null ? cause.kind : cause.kind + " " + String(cause.status);
  return cause instanceof Error ? cause.name : typeof cause;
}

// The cache is no longer the one the engine stands in: another tab replaced it, or the store was emptied (7.8).
class CacheMoved extends Error {}

// A record of the cache could not be read: `cause` is the DecodeError that says which.
class CacheUnreadable extends Error {
  constructor(cause: DecodeError) {
    super("a record of the cache could not be read", { cause });
  }
}

// What follows a failure: the cache is replaced and the round goes on, the
// engine takes its place from the cache again and the round goes on, the
// delay is waited, or the loop ends.
type Step = "resync" | "reload" | "backoff" | "over";

// A change that carries `part` and nothing else.
function changeOf(part: Partial<SyncChange>): SyncChange {
  return { items: [], snapshots: [], unread: [], messages: [], holds: [], counts: null, health: null, roster: null, fleet: null, audit: null, serverTime: null, resynced: false,
    revoked: false, ...part };
}

// The ids of the items, each once, in the order they first came.
function idsOf(items: readonly { id: string }[]): string[] {
  return [...new Set(items.map((item) => item.id))];
}

// What an `item` event of a page brought, with the event's seq: the item's
// id, and its snapshot, or null where the snapshot could not be read.
interface Brought { seq: number; id: string; item: Item | null }

// What the cache is given of `brought`, in its order: the snapshots that were
// read, and the ids of the items whose last snapshot among them was not, so
// that what is kept of each is marked (store/cache.ts).
function writesOf(brought: readonly Brought[]): { items: Item[]; superseded: string[] } {
  const items: Item[] = [];
  const unread = new Map<string, boolean>();
  for (const entry of brought) {
    if (entry.item !== null) items.push(entry.item);
    unread.set(entry.id, entry.item === null);
  }
  return { items, superseded: [...unread].filter(([, last]) => last).map(([id]) => id) };
}

// What a page's events hold, in the page's order. A `roster` event is passed
// over, the page's `roster` being the whole roster, and so is an event of a
// type this build does not list. An event whose envelope or data could not be
// read is counted; one of them that still names its item is kept among the
// items, with no snapshot. Where its envelope's seq could not be read
// either, it counts as the page's last, at `next`: it is then among what is
// written wherever the page writes anything, and what the cache keeps of
// its item is marked unless a readable snapshot follows it in the page.
function readEvents(events: readonly (WireEvent | UnreadItemEvent | null)[], next: number): { items: Brought[]; messages: ChatMessage[]; holds: Hold[]; unreadable: number } {
  const items: Brought[] = [];
  const messages: ChatMessage[] = [];
  const holds: Hold[] = [];
  let unreadable = 0;
  for (const event of events) {
    if (event === null) {
      unreadable += 1;
      continue;
    }
    if (!("payload" in event)) {
      unreadable += 1;
      items.push({ seq: event.seq ?? next, id: event.unreadItem, item: null });
      continue;
    }
    const payload = event.payload;
    switch (payload.type) {
      case "item": items.push({ seq: event.seq, id: payload.item.id, item: payload.item }); break;
      case "message": messages.push(payload.message); break;
      case "hold": holds.push(payload.hold); break;
      case "undecodable":
        unreadable += 1;
        if (payload.itemId !== null) items.push({ seq: event.seq, id: payload.itemId, item: null });
        break;
      case "roster":
      case "unknown": break;
    }
  }
  return { items, messages, holds, unreadable };
}

// The seq that a frame's `id:` spells: a whole number in decimal digits; null for no id and for any other text.
function seqOf(id: string | null): number | null {
  if (id === null || !/^[0-9]+$/.test(id)) return null;
  const seq = Number(id);
  return Number.isSafeInteger(seq) ? seq : null;
}

// The functions of SyncDeps that the engine calls itself, each to be called with no receiver.
type Functions = Pick<SyncDeps, "now" | "sleep" | "onChange" | "onRevoked" | "onMoved" | "onFault" | "auditAfter" | "checkDigests" | "onDigestMismatch">;

// The page's own functions refuse to run as members of another object, the
// one that holds them here included. So each function is taken out of `deps`
// once and called by its own name, as client.ts does.
function detached(deps: SyncDeps): Functions {
  const { now, sleep, onChange, onRevoked, onMoved, onFault, auditAfter, checkDigests, onDigestMismatch } = deps;
  return {
    now: () => now(),
    sleep: (ms, signal) => sleep(ms, signal),
    onChange: (change) => onChange(change),
    onRevoked: () => onRevoked(),
    onMoved: async () => onMoved(),
    onFault: (kind, error) => onFault(kind, error),
    auditAfter: async () => auditAfter(),
    checkDigests: () => checkDigests(),
    onDigestMismatch: (itemId) => onDigestMismatch(itemId),
  };
}

export class SyncEngine {
  // Where the machine stands. A listener is told each state as it is taken.
  readonly state: Cell<SyncState> = new Cell<SyncState>({ name: "hidden" });
  readonly connection: Cell<Connection>;
  // The events and items passed over because they could not be read, since
  // the engine was made or since the last resync, which replaced whatever
  // they had left stale. Its line is lines.ts's itemsCouldNotBeRead.
  readonly unreadable: Cell<number> = new Cell<number>(0);
  // hera's clock against the device's, as the head pages measured it (herasClock.ts).
  readonly clock: HerasClock;

  readonly #client: SyncDeps["client"];
  readonly #cache: Cache;
  readonly #build: string;
  readonly #fn: Functions;
  readonly #streamDeps: StreamDeps;
  // The signal of the loop that runs while the page is visible; null while it is hidden.
  #visible: AbortController | null = null;
  #stopped = false;
  // Ends the delay that is being waited, at once; null while none is.
  #skipDelay: (() => void) | null = null;
  // The loop that runs, or the last that ran. The next begins when it has
  // ended, so that there is one loop at a time, whatever a loop that was
  // aborted still has in hand.
  #loop: Promise<void> = Promise.resolve();
  // The engine's own place in the cache: the epoch it read, and the seq of
  // the last event it has taken and reported. It begins where the page read
  // the cache, when the engine was told that; else it is null until the
  // first round takes one.
  #at: Stand | null;
  // True from a write that found the cache replaced or emptied until the engine has taken its place again.
  #moved = false;
  // True from a round's sync having reached head until the next round
  // begins: what fails meanwhile is of the stream's half of the round.
  #streaming = false;
  // The fault each half of a round has set and nothing has ended yet: the
  // sync's until a sync reaches head, the stream's until a stream opens. The
  // connection's fault is the sync's, or else the stream's.
  readonly #faults: { sync: FaultKind | null; stream: FaultKind | null } = { sync: null, stream: null };
  // The name of the OwedUnsettled last told, until a settling next ends with nothing left unread: a read that fails
  // the same way round after round, with as many ids owed, is told once, as a fault that stands is.
  #unsettledTold: string | null = null;
  // True from a page that reached head whose audit has more and whose check
  // moved the checkpoint, until hera next answers a sync with a page: the
  // sync asked meanwhile is a page of that audit's verification, the same one
  // asked again where hera refused it. A round that hera ends with a 429
  // meanwhile is waited as hera says (#run).
  #verifying = false;
  // True from a resync begun until the next delay, and until the next
  // visible spell: no 410 and no place far behind brings the round another.
  #resynced = false;
  // True once a catch-up of this engine has reached hera's head, and from
  // then on: only before that does a place far behind go by the resync (the
  // head of this file).
  #reachedHead = false;

  constructor(deps: SyncDeps) {
    const { client, cache, build, lastSyncedMs, now, setTimeout, clearTimeout } = deps;
    this.#client = client;
    this.#cache = cache;
    this.#build = build;
    this.#at = deps.at ?? null;
    this.#fn = detached(deps);
    // stream.ts takes each of these out and calls it by its own name.
    this.#streamDeps = { client, now, setTimeout, clearTimeout };
    this.clock = deps.clock;
    this.connection = new Cell<Connection>({ lastHeardMs: null, lastSyncedMs, refusalLine: null, clockOff: false, fault: null });
  }

  // The page's `visibilitychange`. Shown, a hidden engine begins with a sync.
  // Hidden, whatever is on its way is aborted, the stream included; what that
  // leaves is no news of hera, and the connection stays as it was. A call
  // that repeats the last changes nothing, and neither does any call once
  // the device is unpaired or the engine has stopped. It never throws: what
  // a listener of the state throws is the `internal` fault, and the loop
  // begins all the same.
  setVisible(visible: boolean): void {
    if (this.#over()) return;
    if (visible) {
      if (this.#visible !== null) return;
      const shown = new AbortController();
      this.#visible = shown;
      this.#guarded(() => this.state.set({ name: "syncing" }));
      const run = (): Promise<void> => this.#run(shown.signal);
      this.#loop = this.#loop.then(run, run);
    } else {
      if (this.#visible === null) return;
      this.#visible.abort();
      this.#visible = null;
      this.#guarded(() => this.state.set({ name: "hidden" }));
    }
  }

  // The browser's `online` event: the rest of a delay is skipped, and the
  // state is `syncing` at once. In any other state it changes nothing, since
  // only a call proves anything of hera (7.4).
  online(): void {
    if (this.#over()) return;
    this.#skipDelay?.();
  }

  // Aborts everything and leaves the state as it is. The engine does nothing
  // more: it asks for no stream again, so a fault of the stream's half that
  // stands is cleared here, whatever a listener of the connection throws.
  stop(): void {
    this.#stopped = true;
    this.#visible?.abort();
    this.#visible = null;
    if (this.#faults.stream === null) return;
    this.#faults.stream = null;
    try {
      this.#connect({ fault: this.#faults.sync });
    } catch {
      // The connection has it already: a cell takes its value before it tells its listeners.
    }
  }

  // Whether the engine has nothing more to do, whatever the page does: it was stopped, or hera revoked the device.
  #over(): boolean {
    return this.#stopped || this.state.get().name === "unpaired";
  }

  // The loop of one visible spell: round after round, a delay between two,
  // until `signal` aborts or the device is unpaired. The delays are the
  // spell's own, and start from the first with each. It never rejects, and
  // nothing thrown ends it while the page is visible: what a round throws is
  // read by #failed, and what #failed itself throws, a listener of what it
  // set, is the `internal` fault, after which the delay is waited like any
  // other.
  async #run(signal: AbortSignal): Promise<void> {
    const delays = new ReconnectPolicy();
    // Whether the next round begins with a resync, and how many reloads
    // there have been since the last delay: one at most, as of the resyncs
    // (#resynced).
    let resyncFirst = false;
    let reloads = 0;
    this.#resynced = false;
    while (!signal.aborted && !this.#over()) {
      // How long the round's stream was open; null when none opened.
      let lived: number | null = null;
      let step: Step = "backoff";
      // The wait hera named where it refused a page of an audit's
      // verification for the device's rate; null for every other round.
      let herasWait: number | null = null;
      try {
        try {
          lived = await this.#round(signal, resyncFirst);
        } catch (error) {
          step = await this.#failed(error, signal, !this.#resynced, reloads === 0);
          if (this.#verifying) herasWait = herasWaitMs(error);
        }
      } catch (error) {
        this.#fault("internal", error);
      }
      resyncFirst = false;
      if (step === "over") return;
      if (step === "resync") {
        resyncFirst = true;
        continue;
      }
      // A second reload before a delay waits the delay first, and is made by the round after it.
      if (step === "reload" && reloads === 0) {
        reloads += 1;
        continue;
      }
      this.#resynced = false;
      reloads = 0;
      if (signal.aborted) return;
      // hera's own wait is none of the spell's delays: the next of them is still the next.
      await this.#delay(herasWait ?? delays.delayMs(lived), signal);
    }
  }

  // One round: the reload when the cache was replaced under the engine, the
  // resync when the round is owed one or begins on a fresh cache (#fresh),
  // the sync, and the stream from the
  // engine's own place until it ends, by the loop's own abort or otherwise.
  // Resolves with how long the stream was open. Throws whatever failed before
  // a stream opened, which is the signal's reason when the loop was aborted
  // before one did, the engine's owner having stopped it before the reload
  // among the ways, and what ended the stream when that was a cache replaced
  // under it or one that could not be read. A stream that ended because a
  // frame of it could not be applied for any other reason leaves its fault
  // set, unless the loop was aborted meanwhile.
  //
  // The round has two halves: the sync's, until a sync has reached head, and
  // the stream's after it. A fault is of the half in which the round failed
  // (#streaming), since each half ends its own (#fault).
  async #round(signal: AbortSignal, resyncFirst: boolean): Promise<number> {
    this.#streaming = false;
    if (this.#moved) await this.#reload(signal);
    if (resyncFirst) await this.#resync(signal);
    else if (await this.#fresh()) {
      // The round has begun, as the delay's end says it: the resync is made from `syncing`.
      this.#enter({ name: "syncing" }, signal);
      await this.#resync(signal);
    }
    this.#enter({ name: "syncing" }, signal);
    await this.#catchUp(signal);
    await this.#settleOwed(signal);
    this.#streaming = true;
    this.#enter({ name: "connecting" }, signal);
    const after = (await this.#place()).cursor;
    const end = await followStream(this.#streamDeps, after, () => this.#opened(signal), (output) => this.#output(output, signal), signal);
    if (!end.opened) throw end.error;
    if (end.reason === "handler" && !signal.aborted) {
      if (end.error instanceof CacheMoved || end.error instanceof CacheUnreadable) throw end.error;
      const kind = faultOf(end.error);
      if (kind !== null) this.#fault(kind, causeOf(end.error), true);
    }
    return end.livedMs;
  }

  // A stream has opened: a fault that the stream's half set is over, and the state is `live`.
  #opened(signal: AbortSignal): void {
    if (this.#faults.stream !== null) {
      this.#faults.stream = null;
      this.#connect({ fault: this.#faults.sync });
    }
    this.#enter({ name: "live" }, signal);
  }

  // The engine's place in the cache: the one it keeps, or, where it was given
  // none and this is its first round, the cache's epoch and cursor as they
  // stand.
  async #place(): Promise<Stand> {
    this.#at ??= await this.#kept(this.#cache.stand());
    return this.#at;
  }

  // Whether the engine's place is a fresh cache's: the cursor 0, in a cache
  // that no sync has confirmed, neither a page that reached hera's head nor
  // a resync's replacement, each of which keeps its time (store/cache.ts).
  // A catch-up from there would walk every event hera ever wrote (the head
  // of this file), so the round begins with the resync. A cache at 0 that a
  // sync has confirmed is that of a hera whose head was 0 then: it is not
  // fresh, and is not resynced round after round. Nor is the cache a resync
  // has just replaced, which keeps that resync's time.
  async #fresh(): Promise<boolean> {
    if ((await this.#place()).cursor !== 0) return false;
    return (await this.#kept(this.#cache.syncedAt())) === null;
  }

  // The cache was replaced or emptied under the engine (7.8). Its owner is
  // asked first (SyncDeps.onMoved), and where the loop was aborted meanwhile,
  // as by an owner that stopped the engine because its key is the database's
  // no more, nothing follows: no place is taken, which would write an epoch
  // into stores that are a later pairing's or nobody's, and the round ends
  // before its sync is signed. Else the engine takes its place from the
  // cache again, and reports everything the cache holds as a resync's
  // change, since a screen may show what the cache holds no more. What could
  // not be read before is the replaced cache's count, and is 0.
  async #reload(signal: AbortSignal): Promise<void> {
    await this.#fn.onMoved();
    signal.throwIfAborted();
    this.#at = await this.#kept(this.#cache.stand());
    const kept = await this.#kept(this.#cache.read());
    this.#moved = false;
    if (!this.#stopped) this.unreadable.set(0);
    this.#report({ items: kept.items.map((item) => item.id), snapshots: kept.items, counts: kept.counts, health: kept.health, roster: kept.roster, resynced: true });
  }

  // What follows the failure `error`, with what it shows set: the clock mark
  // for a signature refused for its time, hera's line for any other refusal,
  // each in the other's place, so that the last refusal is the one shown;
  // and the fault for a failure that is one. A failure of a loop that was
  // aborted is no news of hera, and no fault.
  //
  // A cache that was replaced under the engine is read again by the next
  // round. One with a record that cannot be read is emptied first, when the
  // round may still reload without a delay; when it may not, the cache was
  // emptied a moment ago and still cannot be read, which is the fault.
  async #failed(error: unknown, signal: AbortSignal, mayResync: boolean, mayReload: boolean): Promise<Step> {
    if (signal.aborted) return "over";
    if (error instanceof CacheMoved) {
      this.#moved = true;
      return "reload";
    }
    if (error instanceof CacheUnreadable && mayReload) {
      try {
        await this.#cache.empty();
        this.#moved = true;
        return "reload";
      } catch (failure) {
        this.#fault("store", failure, this.#streaming);
        return "backoff";
      }
    }
    // Thrown only by an engine that has not yet reached head, in a round that has not resynced (#catchUp).
    if (error instanceof FarBehind) return "resync";
    if (error instanceof GatewayError && error.kind === "refused" && error.refusal !== null) {
      const { code, reason } = error.refusal.error;
      if (error.status === 410 && code === "resync" && mayResync) return "resync";
      if (error.status === 403 && code === "device_revoked") return this.#revoked();
      if (error.status === 401 && code === "signature_stale") this.#connect({ clockOff: true, refusalLine: null });
      else this.#connect({ refusalLine: reason, clockOff: false });
      return "backoff";
    }
    const kind = faultOf(error);
    if (kind !== null) this.#fault(kind, causeOf(error), this.#streaming);
    return "backoff";
  }

  // hera revoked the device (the design, 5.3). Only a wipe that worked is
  // reported: one that failed is the `store` fault, and the delay is waited,
  // so that the next sync, which hera refuses in the same way, wipes again.
  // A wipe that worked is reported even when the page went hidden meanwhile,
  // since the stores are empty whatever the page shows. Each of the four
  // things that follow it is done whatever a listener of another throws.
  async #revoked(): Promise<Step> {
    try {
      await this.#fn.onRevoked();
    } catch (error) {
      this.#fault("store", error, this.#streaming);
      return "backoff";
    }
    if (this.#stopped) return "over";
    this.#faults.sync = null;
    this.#faults.stream = null;
    this.#guarded(() => this.unreadable.set(0));
    this.#guarded(() => this.connection.set({ lastHeardMs: null, lastSyncedMs: null, refusalLine: null, clockOff: false, fault: null }));
    this.#guarded(() => this.state.set({ name: "unpaired" }));
    this.#guarded(() => this.#report({ revoked: true }));
    return "over";
  }

  // Waits out a delay, in `backoff`. It ends when the time has passed, when
  // online() skips the rest of it, or when `signal` aborts. It never rejects,
  // and the delay is waited whatever a listener of the state throws.
  async #delay(ms: number, signal: AbortSignal): Promise<void> {
    const waiting = new AbortController();
    const end = (): void => waiting.abort();
    signal.addEventListener("abort", end, { once: true });
    this.#skipDelay = () => {
      this.#guarded(() => this.state.set({ name: "syncing" }));
      waiting.abort();
    };
    this.#guarded(() => this.state.set({ name: "backoff", untilMs: this.#fn.now() + ms }));
    try {
      await this.#fn.sleep(ms, waiting.signal);
    } catch {
      // Cut short, by online() or by the loop's own signal: the delay is over either way.
    } finally {
      this.#skipDelay = null;
      signal.removeEventListener("abort", end);
    }
  }

  // Catches up: page after page of `GET /v1/sync` from the engine's own
  // place, until one reaches hera's head. A page whose `next` neither reached
  // `head` nor moved past the place is not written, and ends the sync.
  //
  // Nor is a page written that is short of a `head` more than
  // FAR_BEHIND_EVENTS past the place it was asked from, while the engine has
  // not yet reached head since it was made and the round has not resynced:
  // the round goes on by the resync (FarBehind; the head of this file), and
  // nothing of the page is kept, reported or counted. A page that reached
  // head is taken however far its head lies, there being nothing left to
  // walk; so is any page of a round that has resynced; and so is every page
  // of an engine that has once reached head, whose page may hold what only
  // the log's events settle.
  //
  // A page that reached head is the last unless its audit page has more.
  // Then, once the page is kept and reported, the device is asked again
  // where its check stands (SyncDeps.auditAfter), as the native engine reads what its own check verified.
  // The check verified none, since the chain broke or the audit ends before
  // the checkpoint: the sync ends as it did, with the device's alarm, and
  // the stream opens. It came to a checkpoint above the seq the page was
  // asked with: another page is asked from the same place, in the same
  // state, once AUDIT_PAGE_GAP_MS have passed, so that a long audit's first
  // verification stays under the device's budget of requests (C3.1). It came
  // to one that is not above it: the sync ends in the delay (AuditStalled),
  // with no fault, the page it reached head with kept.
  //
  // Where hera refuses such a further page for the device's rate all the
  // same (429; other windows of the browser spend the same budget), the sync
  // ends in the delay under hera's line, as any refused sync does, and the
  // delay is the wait hera named (#run). The round after it asks the page
  // again from the checkpoint the device kept, which no refusal moved.
  //
  // A page is written by #keep, as far as the cache has not taken it already,
  // and is reported whole either way: the engine's place becomes the page's
  // `next`. After that the events that could not be read are counted, the
  // change is reported, with the items whose last event in the page could
  // not be read as its `unread`, the list the cache is given to mark, and the
  // served digests are checked while that check is on. A page that was taken is reported even when the page went hidden
  // meanwhile, since no later sync brings its events again.
  async #catchUp(signal: AbortSignal): Promise<void> {
    for (;;) {
      const at = await this.#place();
      const auditAfter = (await this.#fn.auditAfter()).seq;
      const asked = this.#fn.now();
      const page = await this.#client.call(sync({ after: at.cursor, auditAfter, build: this.#build }), signal);
      const answered = this.#fn.now();
      this.#verifying = false;
      const atHead = page.next === page.head;
      // hera's clock at her answer, against the device's at the asking and at the arrival (herasClock.ts): measured before the page is reported, so
      // that what the report's hearers compare of this page's own times is compared by it.
      const herasMs = atHead ? parseWireTime(page.server_time) : null;
      if (herasMs !== null) this.clock.measured(asked, answered, herasMs);
      if (!atHead && page.next <= at.cursor) throw new SyncStalled();
      if (!atHead && !this.#reachedHead && !this.#resynced && page.head - at.cursor > FAR_BEHIND_EVENTS) throw new FarBehind();
      const { items: brought, messages, holds, unreadable } = readEvents(page.events, page.next);
      const { items, superseded: unread } = writesOf(brought);
      const now = this.#fn.now();
      await this.#keep(brought, { next: page.next, counts: page.counts, health: page.health, roster: page.roster, syncedAt: atHead ? now : null, at: now }, at);
      this.#at = { epoch: at.epoch, cursor: Math.max(at.cursor, page.next) };
      this.#count(unreadable);
      this.#report({
        items: idsOf(brought), snapshots: items, unread, messages, holds, counts: page.counts, health: page.health, roster: page.roster, audit: page.audit,
        serverTime: atHead ? page.server_time : null,
      });
      signal.throwIfAborted();
      if (atHead) {
        this.#reachedHead = true;
        // A fault of the sync's own half is over; one of the stream's half stands until a stream opens (#opened).
        this.#faults.sync = null;
        this.#connect({ lastHeardMs: now, lastSyncedMs: now, refusalLine: null, clockOff: false, fault: this.#faults.stream });
      }
      await this.#checkDigests(items, signal);
      signal.throwIfAborted();
      if (!atHead) continue;
      if (!page.audit.more) return;
      const stands = await this.#fn.auditAfter();
      if (!stands.verified) return;
      if (stands.seq <= auditAfter) throw new AuditStalled();
      signal.throwIfAborted();
      this.#verifying = true;
      await this.#fn.sleep(AUDIT_PAGE_GAP_MS, signal);
    }
  }

  // Writes a page that was asked for from `at`, as far as the cache has not
  // taken it already. Where the cursor is still at `at`, the whole page is
  // written. Where another tab's stream or sync has moved it meanwhile (7.8):
  // past the page's `next`, nothing is written, the cache holding everything
  // the page brought, from snapshots that are the same or newer; short of
  // it, the events above the cursor are written from there, with what the
  // page carries beside them. Throws CacheMoved where the cache was replaced
  // or emptied under the engine.
  async #keep(brought: readonly Brought[], page: Omit<PageWrite, "items" | "superseded">, at: Stand): Promise<void> {
    let from = at.cursor;
    for (;;) {
      const writes = writesOf(brought.filter((entry) => entry.seq > from));
      const found = await this.#kept(this.#cache.applyPage({ ...page, ...writes }, { epoch: at.epoch, cursor: from }));
      if (movedUnder({ epoch: at.epoch, cursor: from }, found)) throw new CacheMoved();
      if (found.written || found.cursor >= page.next) return;
      from = found.cursor;
    }
  }

  // After a 410 (C2.5; the design, 7.3), on a fresh cache and from a place
  // far behind at an engine's first catch-up (the head of this file). The round has resynced from the
  // moment this begins, whatever it comes to. The open items hera lists replace
  // the cache's snapshots, under a new epoch, and the cursor becomes the
  // `head` they were read with, so nothing falls between. No history is read,
  // since the page keeps none. The items that could not be read become the
  // unreadable count. Where another tab replaced the cache while the open
  // items were on their way, or its stream brought the cursor past the head
  // they were read at, this engine's replacement is not made, and it throws
  // CacheMoved: it reloads from the cache as the other left it, and goes on
  // from the stored cursor.
  async #resync(signal: AbortSignal): Promise<void> {
    this.#resynced = true;
    this.#enter({ name: "resyncing" }, signal);
    const at = await this.#place();
    const open = await this.#client.call(openItems(), signal);
    const items = open.items.filter((item): item is Item => item !== null);
    const now = await this.#kept(this.#cache.replaceAll(items, open.head, this.#fn.now(), at));
    if (now === null) throw new CacheMoved();
    this.#at = now;
    if (!this.#stopped) this.unreadable.set(open.items.length - items.length);
    this.#report({ items: idsOf(items), snapshots: items, resynced: true });
    signal.throwIfAborted();
    await this.#checkDigests(items, signal);
    signal.throwIfAborted();
  }

  // Settles what a resync left owed (the head of this file; C1.6; CC-195):
  // the items whose words the stores hold and the replacement did not bring,
  // as the cache lists them. Most rounds find none, and ask hera nothing.
  //
  // An id that is no item's cannot be asked of hera, and is settled as one
  // she does not name. The others are asked `IDS_LIMIT` at a time, in the
  // list's order, and each answer settles its own ids in one transaction of
  // the cache (`Cache.settleOwed`): the words of an item she named as one
  // that is not Positron's stay; those of every other are swept, an item she
  // named as Positron's, one she holds no more, and one whose answer could
  // not be read, since nothing says they may be stored.
  //
  // Each settling reports one change. It carries the snapshots hera named
  // as Positron's, each in its withheld form, whatever the read brought with
  // it (the read is one of C1.6's six, and serves their words): the session
  // then holds each as the Positron item it is, as after a walk's snapshot
  // of it, and the change hands on the messages the sweep took out of the
  // outbox (`Cache.takeTurnedPositron`). No digest of them is checked: a
  // withheld form has none to check.
  //
  // A read hera refused or did not answer settles nothing and ends the
  // settling without failing the round: what is still listed is asked again
  // after the next round's catch-up. It is told (#unsettled), and the
  // engine's state is as it was: no fault is set and no line of a refusal.
  // A read that the page's own abort ended is told nothing. A cache that
  // fails does fail the round, as anywhere.
  async #settleOwed(signal: AbortSignal): Promise<void> {
    const owed = await this.#kept(this.#cache.owed());
    if (owed.length === 0) {
      this.#unsettledTold = null;
      return;
    }
    const unasked = owed.filter((id) => !isItemId(id));
    if (unasked.length > 0) {
      await this.#kept(this.#cache.settleOwed(unasked, []));
      this.#report({});
    }
    const askable = owed.filter(isItemId);
    for (let from = 0; from < askable.length; from += IDS_LIMIT) {
      const asked = askable.slice(from, from + IDS_LIMIT);
      let named: Item[];
      try {
        named = (await this.#client.call(readItems(asked), signal)).items.filter((item): item is Item => item !== null && asked.includes(item.id));
      } catch (error) {
        signal.throwIfAborted();
        this.#unsettled(error, askable.length - from);
        return;
      }
      const turned = named.filter((item) => item.positron).map(withheldForm);
      await this.#kept(this.#cache.settleOwed(asked, named.filter((item) => !item.positron).map((item) => item.id)));
      this.#report({ items: idsOf(turned), snapshots: turned });
      signal.throwIfAborted();
    }
    this.#unsettledTold = null;
  }

  // A read of what a resync left owed failed with `cause`, and `count` ids
  // stay owed: onFault is told an OwedUnsettled, under the kind `cause`
  // would be as a round's failure and `internal` where it would be none,
  // hera's refusal and her silence. Nothing is set: #faults and the
  // connection are #fault's alone. A repeat of the last line told is not
  // told again, until a settling ends with every read answered or finds
  // nothing owed: the line is known by its name, the class and the count
  // both, and by the last one alone, so a read that fails another way, or
  // with another count, is told, and so is the first line when it comes
  // again after that one (transport, 429, transport, 429: four lines).
  // What onFault throws is dropped, as #fault drops it.
  #unsettled(cause: unknown, count: number): void {
    if (this.#stopped) return;
    const told = new OwedUnsettled(cause, count);
    if (told.name === this.#unsettledTold) return;
    this.#unsettledTold = told.name;
    try {
      this.#fn.onFault(faultOf(cause) ?? "internal", told);
    } catch {
      // The round goes on all the same.
    }
  }

  // One output of the stream: hera was heard now, and a message is applied
  // as the frame its name says.
  //
  // - A log event: #event.
  // - `counts`, `health` and `fleet`: a change that carries the frame.
  //   Nothing of them is stored, and they move no cursor (7.4).
  // - A frame of any other name: the cursor moves to its `id:` when that is a
  //   whole number.
  // - A message that cannot be read as its frame: the cursor moves to its
  //   `id:` in the same way, and it is counted when its name is a log
  //   event's. Where it is an `item` event that still names its item, what
  //   the cache keeps of that item is marked with the cursor.
  //
  // Each message applied reports one change, which carries nothing when the
  // message brought nothing a change names. A store that fails lets its
  // error out to stream.ts, which ends the stream: the cursor has not moved,
  // the `store` fault is set (#round), and the sync after the delay reads on
  // from the cursor.
  async #output(output: SseOutput, signal: AbortSignal): Promise<void> {
    this.#connect({ lastHeardMs: this.#fn.now() });
    if (output.kind === "comment") return;
    const message = output.message;
    let frame: StreamFrame;
    try {
      frame = decodeFrame(message);
    } catch {
      await this.#unreadable(message);
      return;
    }
    switch (frame.kind) {
      case "event": await this.#event(frame.event, signal); return;
      case "counts": this.#report({ counts: frame.counts }); return;
      case "health": this.#report({ health: frame.health }); return;
      case "fleet": this.#report({ fleet: frame.frame }); return;
      case "other":
        await this.#advanceTo(message.id);
        this.#report({});
        return;
    }
  }

  // A message of the stream that decodeFrame could not read. An `item` event
  // among them whose envelope cannot be read may still name its item
  // (wire/events.ts): hera has sent a later state of that item, so what the
  // cache keeps of it is marked, in the write that moves the cursor past the
  // event, and the change names the item, among its `unread` too, as for a
  // snapshot that could not be read (#event). One that moves no cursor, the engine having taken its
  // seq already, marks nothing.
  //
  // Nor does one whose `id:` spells no seq, the frame having no `id:` line
  // or one that is no whole number (seqOf): nothing says where the cursor
  // would go, and a mark is written only with the cursor, so such a frame is
  // passed over, counted like any event that cannot be read, with what the
  // cache keeps of its item left as it was. That is accepted: hera's gateway
  // writes `id:` with the seq on every event of the log it streams (C2.4;
  // gateway/agent_inbox/api/reads.py), so a frame without one is not hera's,
  // and an item's next event, or the next sync, brings its later state.
  async #unreadable(message: SseMessage): Promise<void> {
    const itemId = unreadItemOf(message);
    const taken = await this.#advanceTo(message.id, itemId);
    if (isKnown(KNOWN.eventType, message.event ?? "")) this.#count(1);
    this.#report(taken && itemId !== null ? { items: [itemId], unread: [itemId] } : {});
  }

  // One event of the stream. An `item` event whose snapshot could not be
  // read marks what the cache keeps of its item, is counted, and names the
  // item in its change, among its `unread` too. One whose seq is not above the engine's own
  // place was taken by this engine already, from its sync, and reported
  // then: it is left alone, and nothing is reported. Else it is taken
  // (#take): an item and a device are written with the cursor in one
  // transaction (cache.ts) unless another tab has stored the event already,
  // and every other event moves the cursor alone; then the change, which is
  // reported whichever tab wrote, and for an item the check of its served
  // digest. After a `roster` event the change carries the whole roster, as
  // the cache now holds it.
  async #event(event: WireEvent, signal: AbortSignal): Promise<void> {
    const { seq, payload } = event;
    if (seq <= (await this.#place()).cursor) return;
    switch (payload.type) {
      case "item":
        await this.#take(seq, { item: payload.item });
        this.#report({ items: [payload.item.id], snapshots: [payload.item] });
        await this.#checkDigests([payload.item], signal);
        return;
      case "roster":
        await this.#take(seq, { device: payload.device });
        this.#report({ roster: await this.#kept(this.#cache.roster()) });
        return;
      case "message":
        await this.#take(seq, {});
        this.#report({ messages: [payload.message] });
        return;
      case "hold":
        await this.#take(seq, {});
        this.#report({ holds: [payload.hold] });
        return;
      case "unknown":
        await this.#take(seq, {});
        this.#report({});
        return;
      case "undecodable":
        // A snapshot that could not be read: what the cache keeps of its item is marked, with the cursor.
        await this.#take(seq, payload.itemId === null ? {} : { superseded: payload.itemId });
        this.#count(1);
        this.#report(payload.itemId === null ? {} : { items: [payload.itemId], unread: [payload.itemId] });
        return;
    }
  }

  // Takes the event `seq` of the stream, which is above the engine's place:
  // what it changes is written with the cursor, unless the cache is at `seq`
  // or past it already, by another tab's write (7.8). Either way the engine's
  // place becomes `seq`. Throws CacheMoved where the cache was replaced or
  // emptied under the engine, with nothing written.
  async #take(seq: number, change: { item?: Item; device?: Device; superseded?: string }): Promise<void> {
    const at = await this.#place();
    const found = await this.#kept(this.#cache.applyEvent(seq, change, at));
    if (movedUnder(at, found)) throw new CacheMoved();
    this.#at = { epoch: at.epoch, cursor: seq };
  }

  // Moves the engine's place, and the cursor with it, to the seq that `id`
  // spells, a frame's `id:`, when it spells one above the place, and resolves
  // with whether it did. What the cache keeps of the item `superseded`, when
  // one is given, is marked in the same write.
  async #advanceTo(id: string | null, superseded: string | null = null): Promise<boolean> {
    const seq = seqOf(id);
    if (seq === null || seq <= (await this.#place()).cursor) return false;
    await this.#take(seq, superseded === null ? {} : { superseded });
    return true;
  }

  // C5.1's check, while it is on (7.6 item 5): each item's served digest
  // against the one the page computes. A withheld item has none to compute.
  async #checkDigests(items: readonly Item[], signal: AbortSignal): Promise<void> {
    for (const item of items) {
      if (signal.aborted || !this.#fn.checkDigests()) return;
      if (await servedDigestDiffers(item)) this.#fn.onDigestMismatch(item.id);
    }
  }

  // What the cache resolves `work` with. A cache that rejects is a failure
  // of the store, and is marked as one; one that rejects because a record of
  // it cannot be read is marked as that, since it has a way out.
  async #kept<T>(work: Promise<T>): Promise<T> {
    try {
      return await work;
    } catch (error) {
      throw error instanceof DecodeError ? new CacheUnreadable(error) : new StoreFailure(error);
    }
  }

  // Sets the fault `kind`, and tells onFault of it with `error`, unless that
  // fault stands already, for either half, or the engine has stopped. It
  // never throws: what onFault or a listener of the connection throws has
  // nowhere further to go.
  //
  // `ofStream` says which half of a round set it, and so what ends it: a
  // fault of the stream's half, its opening or a frame, stands until a stream
  // next opens, and any other until a sync reaches head.
  #fault(kind: FaultKind, error: unknown, ofStream: boolean = false): void {
    if (this.#stopped) return;
    const stood = this.#faults.sync === kind || this.#faults.stream === kind;
    this.#faults[ofStream ? "stream" : "sync"] = kind;
    try {
      if (!stood) this.#fn.onFault(kind, error);
    } catch {
      // The fault is set all the same.
    }
    try {
      this.#connect({ fault: this.#faults.sync ?? kind });
    } catch {
      // The connection holds the fault already: a cell takes its value before it tells its listeners.
    }
  }

  // Does what stands outside a round's own try: a set of a cell, or a
  // report. What a listener throws there is the `internal` fault, and the
  // engine goes on.
  #guarded(act: () => void): void {
    try {
      act();
    } catch (error) {
      this.#fault("internal", error);
    }
  }

  // Takes one of a round's states, unless the machine stands there already.
  // A round whose loop was aborted takes none, and ends here: the page may
  // have been hidden while the round read the cache, and the state is then
  // `hidden` until the page is shown again.
  #enter(next: Exclude<SyncState, { name: "backoff" }>, signal: AbortSignal): void {
    signal.throwIfAborted();
    if (this.state.get().name !== next.name) this.state.set(next);
  }

  // The connection with `part` in place of its own; the listeners are told only when something differs.
  #connect(part: Partial<Connection>): void {
    const now = this.connection.get();
    const next = { ...now, ...part };
    if (next.lastHeardMs !== now.lastHeardMs || next.lastSyncedMs !== now.lastSyncedMs || next.refusalLine !== now.refusalLine || next.clockOff !== now.clockOff
      || next.fault !== now.fault) this.connection.set(next);
  }

  // Reports a change that carries `part` and nothing else, unless the engine has stopped.
  #report(part: Partial<SyncChange>): void {
    if (!this.#stopped) this.#fn.onChange(changeOf(part));
  }

  // Counts `more` events that could not be read, unless the engine has stopped.
  #count(more: number): void {
    if (more > 0 && !this.#stopped) this.unreadable.set(this.unreadable.get() + more);
  }
}
