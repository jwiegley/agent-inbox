// John's answers, from the tap to their outcome (S6.5 to S6.8, S9.5, C3.1,
// C3.3, C11.2): the hold and its Undo, the strip, and the device's own marks
// of what is on its way and what waits. AnswerFlow.swift, carried, for an
// answer and its Undo; the outbox's sends, a Reply, a held Chat and the other
// writes of an item join this file with the tasks that build them.
//
// Every answer is held on hera for `holdMs()`, read at each tap, so that the
// setting reaches it (S6.6). The strip shows the device's line at the tap,
// then hera's: the 202's `receipt.text`, a refusal's `error.reason` or a
// dropped hold's `reason.text`, as they stand (C11.0). An outcome or a
// refusal shows for 2 s.
//
// The digest an answer carries is the digest of the version John was shown,
// computed here from that version's own document (the design, 7.6): `answer`
// takes a Shown<Item>, which only the screen's copies make, and digests no
// other object. The digest hera served is never read here, and never sent.
//
// An item is `sending` from the tap until its answer settles: until its
// receipt reaches a final state, or hera refuses it. Each write on its way is
// tracked by itself, so that one write on an item never settles another's. A
// second answer to an item that is sending or queued is refused, since hera
// takes one answer to an item.
//
// A write settles once, by whichever comes first of what can settle it:
// hera's answer to its call or to its Undo, its hold's end, or its answer's
// final receipt. An answer to a steward's question settles on `sent`, and the
// flow then watches for the receipt the steward's turn leaves, and shows that
// line for 2 s when a sync brings it, as it shows a card's. The strip offers
// Undo only for a write that can still be undone, and no longer once its
// Undo is under way. An answer whose Undo John asked for before a 202 that
// never came back, one whose 2xx could not be read, and a lost answer that
// may not wait in the outbox, may be held on hera all the same: the hold
// hera reported while its call was out, or else a later sync, decides it.
//
// What a failed call means: only one that got no answer may have reached
// hera. One that was never sent, its target refused or its request never
// built or signed, is refused at once: nothing is queued and nothing is
// marked uncertain.
//
// The outbox is a database, so what it holds is read after each write the
// flow makes to it, and the flow's writes to it go one after another, in the
// order asked. Everything from a tap up to its line on the strip waits for
// nothing: the checks, the marks and the strip are done before the tap's
// first wait, so that the line shows in the frame of the tap.
//
// The flow belongs to one pairing. Once it is closed (`close`), it refuses
// every answer with C11.1's `device_revoked` line before anything is signed,
// sends and keeps nothing, and drops every reply that comes back for a call
// made before.
import { digestDocument, digestOf } from "../digest";
import * as L from "../lines";
import { GatewayError } from "../net/client";
import type { GatewayClient } from "../net/client";
import { answer as answerCall, answerBody, cancelHold } from "../net/endpoints";
import type { AnswerParts, AnswerPath, Endpoint } from "../net/endpoints";
import { Cell } from "../observe";
import type { LockPort } from "../ports";
import type { DraftStore } from "../store/drafts";
import type { Outbox, OutboxEntry } from "../store/outbox";
import type { Hold } from "../wire/events";
import { newUuid } from "../wire/ids";
import { hasUnknownValues } from "../wire/item";
import type { Item, Receipt } from "../wire/item";
import type { JsonValue } from "../wire/json";
import type { Refusal } from "../wire/refusal";
import { formatWireTime, parseWireTime } from "../wire/time";
import type { HoldAccepted } from "../wire/writes";
import { deviceCanAct } from "./canAct";
import type { Shown } from "./copies";
import { OUTCOME_MS } from "./strip";
import type { Strip, StripTone } from "./strip";

// What became of a tap (S6.5, S6.6, S9.5).
// - held: hera took the write and holds it for its Undo window under `holdId` (C3.1).
// - queued: the answer waits in the outbox until hera answers (S9.5).
// - refused: nothing is held, and `line` is why: the device's own line
//   (C11.1) or hera's `error.reason`, as it stands.
// - uncertain: the device cannot tell what hera holds. hera's 2xx could not
//   be read, or its call got no answer and the answer may not wait in the
//   outbox, or John asked to undo it before a 202 that never came. There is
//   no Undo to offer, a sync settles it, and `line` says so.
export type FlowResult = { type: "held"; holdId: string } | { type: "queued" } | { type: "refused"; line: string } | { type: "uncertain"; line: string };

// What became of John's Undo.
// - undone: hera dropped the write, or the answer left the outbox.
// - waiting: it will be dropped once its 202 comes back or a sync shows its hold.
// - refused: hera or the connection refused it, and `line` is the strip's, as `Too late to undo: already sent.`
// - nothing: there was nothing to undo.
export type UndoOutcome = { type: "undone" } | { type: "waiting" } | { type: "refused"; line: string } | { type: "nothing" };

// The device's own marks of its writes (stream/local.ts takes them as they
// are): the items with a write on its way and the line each one's bar reads,
// the items whose answer waits in the outbox, the line of each that waits
// for John's review, and how many of those there are by run.
export interface FlowMarks { sending: ReadonlySet<string>; queued: ReadonlySet<string>; sendingLines: ReadonlyMap<string, string>;
  reviewLines: ReadonlyMap<string, string>; notSent: { blocking: number; rest: number } }

// What the flow is given. `holdMs` and `offline` are read at every tap; `now`
// stamps `given_at` and times the strip; `timeZone` is the zone of the clock
// times its lines show; `deviceId` is this device's, which a hold it placed
// names, and with null the flow takes any device's hold on its item for its
// own; `newId` makes an answer's id, a new UUID unless given.
export interface FlowDeps { client: Pick<GatewayClient, "call">; outbox: Outbox; drafts: DraftStore; locks: LockPort; holdMs: () => number;
  offline: () => boolean; now: () => number; timeZone: string; deviceId: string | null; newId?: () => string }

// The receipt states an answer settles in (C1.2): every state after `sending`.
const FINAL_RECEIPTS: ReadonlySet<string> = new Set(["recorded", "awaiting_confirmation", "unconfirmed", "uncertain", "refused", "sent", "applied",
  "not_applied", "dropped", "cancelled"]);

// How long after an answer's request began a sync must have been served for
// its item, shown without that answer, to say hera never took it: a sync
// served sooner may come before hera took a slow request. The bound compares
// hera's `server_time` with the request's start by the device's clock.
const LOST_BOUND_MS = 60_000;

// The line of an Undo that hera could not be asked, or whose answer waits
// for a sync: C11.7's `Offline`, in its bare form, since the flow is told
// whether hera is heard (`offline`) and not when it last was.
const OFFLINE_LINE = L.offline(null);

const NO_FLOW_MARKS: FlowMarks = { sending: new Set(), queued: new Set(), sendingLines: new Map(), reviewLines: new Map(), notSent: { blocking: 0, rest: 0 } };

// The `{title}` of the strip's lines: the asker's title as hera sent it,
// `Positron item` while a Positron item's text is withheld, and the item's id
// when the item gives no title. A personal item cut to its withheld form
// keeps its title.
export function stripTitle(item: Item): string {
  return item.withheld && item.positron ? L.positronItem : item.asker.title ?? item.id;
}

// The strip's tone for a receipt's state (S6.5).
function toneOf(state: string): StripTone {
  if (state === "recorded" || state === "applied") return "success";
  return state === "unconfirmed" || state === "uncertain" ? "warning" : "neutral";
}

// Whether an answer to `item` may wait in the outbox: routine, and not a Positron item's (S9.5).
function mayWait(item: Item): boolean {
  return item.risk.level === "routine" && !item.positron;
}

// A write of the flow's, from the tap until it can no longer be undone and its hold has settled.
class TrackedWrite {
  // The items it makes `sending`; none for an answer queued at the tap.
  readonly marks: readonly string[];
  // The answer's id.
  readonly answerId: string;
  // The answer's option key: the bar's `Sending {key}` while it is on its way.
  readonly key: string;
  // What the strip names for it: the item at the tap, then the 202's `target` (C3.1).
  target: string;
  // hera's hold and its end, once the 202 is back.
  holdId: string | null = null;
  dueAtMs: number | null = null;
  // For an answer in the outbox: its id there, and until when Undo takes it back.
  outboxId: string | null = null;
  queuedUntilMs: number | null = null;
  // John asked to undo it, and that is not settled yet: the Undo is under way.
  undoRequested = false;
  // The line a second answer to its item is refused with while it is on its
  // way: the device's at the tap, then the 202's `receipt.text`.
  line = "";
  // hera may hold it under a hold the device has not learned, and a sync
  // decides it: its Undo was asked before a 202 that did not come back or
  // could not be read, or it is a lost answer that may not wait.
  holdUnknown = false;
  // For a write waiting for the reply to its call: the hold hera has
  // meanwhile reported for it, by the hold itself or by the item's answer. An
  // Undo that then waits for a sync takes it at once.
  heldBeforeReply: { holdId: string; dueAtMs: number | null } | null = null;
  // When its request began, by the device's clock; null for an answer queued
  // at the tap, which never left the device.
  requestedAtMs: number | null = null;

  constructor(marks: readonly string[], answerId: string, key: string, target: string) {
    this.marks = marks;
    this.answerId = answerId;
    this.key = key;
    this.target = target;
  }

  // Whether hera may hold it under a hold the device has not been told of
  // while its call is out: no 202 yet, nor waiting for a sync, and not an
  // answer queued at the tap; a lost answer under the Queued strip is.
  get mayBeHeldUnseen(): boolean {
    return this.holdId === null && !this.holdUnknown && this.requestedAtMs !== null;
  }

  // On its way to hera, with no 202 yet: an answer whose 202 will not come, and which waits for a sync, is not.
  get awaitsAcceptance(): boolean {
    return this.holdId === null && this.outboxId === null && !this.holdUnknown;
  }

  // Whether Undo can still take it back at `nowMs`: a queued answer while
  // its strip shows, a hold before its `due_at`, and a write whose 202 has
  // not come back.
  inWindow(nowMs: number): boolean {
    if (this.outboxId !== null) return this.queuedUntilMs !== null && nowMs < this.queuedUntilMs;
    return this.dueAtMs === null || nowMs < this.dueAtMs;
  }
}

// What a call came to.
// - accepted: hera's answer, read.
// - refused: hera answered outside 2xx.
// - unreadable: hera answered 2xx, and its body could not be read as the call's answer: hera took the write.
// - lost: no answer came. The request may or may not have reached hera.
// - unsent: nothing was sent: the target was refused, or the request could not be built or signed.
// - dropped: the pairing ended, before the call or before its reply, which is then shown, kept and sent on nowhere.
type CallResult<R> = { type: "accepted"; value: R } | { type: "refused"; status: number; refusal: Refusal } | { type: "unreadable" } | { type: "lost" }
  | { type: "unsent" } | { type: "dropped" };

// What the outbox held when it was last read: its answers, those of them
// that wait for John's review, and their number by run.
interface Waiting { answers: readonly OutboxEntry[]; review: readonly OutboxEntry[]; notSent: { blocking: number; rest: number } }

// What a tap came to before its first wait: an outcome there and then; an
// answer on its way into the outbox; or a write begun, with the document its
// digest is of and what its body says beside the digest.
type Tap = { type: "done"; result: FlowResult } | { type: "entering"; entered: Promise<FlowResult> }
  | { type: "begun"; write: TrackedWrite; covered: JsonValue; parts: AnswerParts };

const QUEUED: FlowResult = { type: "queued" };
const UNDONE: UndoOutcome = { type: "undone" };
const WAITING: UndoOutcome = { type: "waiting" };
const NOTHING: UndoOutcome = { type: "nothing" };

function refused(line: string): { type: "refused"; line: string } {
  return { type: "refused", line };
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const member of a) if (!b.has(member)) return false;
  return true;
}

function sameMap(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of a) if (b.get(key) !== value) return false;
  return true;
}

function sameMarks(a: FlowMarks, b: FlowMarks): boolean {
  return sameSet(a.sending, b.sending) && sameSet(a.queued, b.queued) && sameMap(a.sendingLines, b.sendingLines)
    && sameMap(a.reviewLines, b.reviewLines) && a.notSent.blocking === b.notSent.blocking && a.notSent.rest === b.notSent.rest;
}

function sameStrip(a: Strip | null, b: Strip | null): boolean {
  if (a === null || b === null) return a === b;
  return a.text === b.text && a.undoable === b.undoable && a.tone === b.tone && a.target === b.target && a.untilMs === b.untilMs && a.holdId === b.holdId;
}

export class AnswerFlow {
  // The line about John's latest write, or null.
  readonly strip = new Cell<Strip | null>(null);
  // The device's marks of its writes. Each of the two cells is set whole, once for a change.
  readonly marks = new Cell<FlowMarks>(NO_FLOW_MARKS);

  readonly #deps: FlowDeps;
  // The writes that can still be undone or are waiting for their hold to settle, oldest first.
  #writes: TrackedWrite[] = [];
  // The writes whose items are `sending`, oldest first, each by itself.
  #onTheirWay: TrackedWrite[] = [];
  // The strip as it stands, and the write whose own line it shows, null while it shows an outcome or a refusal.
  #shown: Strip | null = null;
  #stripOwner: TrackedWrite | null = null;
  // Holds that ended before the 202 that names them came back, kept while a
  // write waits for its 202: with a short hold the stream can bring the
  // hold's end before the answer to the call that placed it.
  readonly #earlyEnds = new Map<string, Hold>();
  // The holds the flow has learned are its own, from a 202 or by taking one
  // for an answer whose hold it did not know: a later answer never takes one
  // of them for its own, as a lagging stream could have it do.
  readonly #ownHolds = new Set<string>();
  // The answers of this device's that settled on the receipt `sent`, a
  // steward's letter typed and not yet applied (C1.2), by answer id, each
  // with its item's id. Memory only, ids alone.
  readonly #awaitingSteward = new Map<string, string>();
  // What the outbox held when the flow last read it.
  #waiting: Waiting = { answers: [], review: [], notSent: { blocking: 0, rest: 0 } };
  // The items whose answer, queued at the tap, is on its way into the outbox.
  readonly #entering = new Set<string>();
  // The flow's writes to the outbox, each after the one before.
  #outboxTail: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(deps: FlowDeps) {
    this.#deps = deps;
  }

  // Reads the outbox: the items queued and those waiting for review, an earlier visit's among them.
  start(): Promise<void> {
    return this.#inOutbox(async () => {}, () => undefined);
  }

  // The items whose answer the flow must learn from a sync though no write
  // marks them: each steward's question whose answer of this device's is
  // `sent` and not yet applied. Whoever feeds `itemsChanged` feeds their
  // snapshots beside those of the items in `sending`.
  get itemsToWatch(): ReadonlySet<string> {
    return new Set(this.#awaitingSteward.values());
  }

  // Answers the version `shown` with the option `key`, and `condition` for a
  // steward's, under a new answer id unless `answerId` gives one.
  //
  // The device refuses, before anything is sent and in this order: a closed
  // flow, with no strip (`This device was revoked.`); an item that holds a
  // value this build does not know (`Answer in the pane.`, checked before
  // the item's risk is read, so that an unknown risk level is never taken for
  // routine); a risky or protected item from a swipe (C11.1's `risky_path`);
  // an item the device cannot act on, or has no document to digest (`Answer
  // in the pane.`); and an item whose answer waits in the outbox, or that has
  // a write on its way, with that answer's or that write's line and no strip.
  //
  // While hera cannot be reached, a routine answer to an item that is not
  // Positron's goes to the outbox, with the same version, and the strip reads
  // `Queued: sends when hera answers` with Undo for 2 s; any other is refused
  // with C11.1's `risky_outbox` line, and nothing is kept. Otherwise the
  // strip reads `Answered {key} \u00B7 {title} \u00B7 Undo` at once, the item is
  // `sending`, and the answer goes with `given_at` now, `hold_ms` and the
  // digest of the version's document.
  //
  // hera's refusal shows its `error.reason` for 2 s, and the item leaves
  // `sending`. A call that gets no answer goes to the outbox under the same
  // answer id and `given_at`, when the answer may wait there, so that a 202
  // lost on its way back is replayed, never doubled; any other is uncertain
  // until a sync settles it. A 2xx that cannot be read settles uncertain.
  // When John asked to undo it before a 202 that never came, it does not wait
  // in the outbox: hera may hold it, so the Undo waits for a sync.
  async answer(shown: Shown<Item>, key: string, condition: string | null, path: AnswerPath, answerId?: string): Promise<FlowResult> {
    // Up to the strip nothing waits.
    const tap = this.#changing(() => this.#tap(shown, key, condition, path, answerId));
    if (tap.type === "done") return tap.result;
    if (tap.type === "entering") return tap.entered;
    const { write, covered, parts } = tap;
    const item = shown.item;

    let digest: string;
    try {
      digest = await digestOf(covered);
    } catch {
      return this.#changing(() => this.#unsent(write));
    }
    const reply = await this.#call(() => answerCall(item.id, answerBody(parts, digest), parts.answer_id));
    switch (reply.type) {
      case "accepted": {
        const undoNow = this.#changing(() => this.#accept(write, reply.value));
        if (undoNow) await this.#cancel(write);
        return { type: "held", holdId: reply.value.hold_id };
      }
      case "refused": {
        const line = reply.refusal.error.reason;
        return this.#changing(() => {
          this.#end(write);
          return write.undoRequested ? refused(line) : this.#refuse(line, item.id);
        });
      }
      case "unreadable":
        return this.#changing(() => this.#unreadable(write));
      case "lost":
        if (write.undoRequested) return this.#changing(() => this.#awaitSync(write, OFFLINE_LINE, "neutral"));
        return this.#lost(write, shown, parts);
      case "unsent":
        return this.#changing(() => this.#unsent(write));
      case "dropped":
        return this.#changing(() => {
          this.#end(write);
          return refused(L.deviceRevoked);
        });
    }
  }

  // Undoes the newest write that can still be undone: a hold before its
  // `due_at`, with `DELETE /v1/holds/{id}`, or, when its 202 has not come
  // back, as soon as it does; or an answer queued while hera could not be
  // reached, which leaves the outbox. Once hera has dropped the hold, its
  // item leaves `sending`. hera's refusal shows its `error.reason`, which for
  // a hold already applied is `Too late to undo: already sent.`
  //
  // The strip stops offering Undo at the tap. While a write's Undo is under
  // way, that write keeps Undo's place, so that a second tap before it is
  // settled undoes nothing older. A queued answer the store cannot remove
  // keeps its write, its strip and Undo, so that John can take it back again.
  // A lost answer under the Queued strip may be held on hera: it leaves the
  // outbox, and its Undo waits for a sync, its item `sending` again.
  async undo(): Promise<UndoOutcome> {
    if (this.#closed) return NOTHING;
    const nowMs = this.#deps.now();
    // The write whose Undo the strip offers, which is not the newest once a
    // refusal has taken a newer write's strip, else the newest that can still
    // be undone.
    const owner = this.#stripOwner;
    const offered = this.#shown?.undoable === true && owner !== null && this.#isTracked(owner) && owner.inWindow(nowMs) ? owner : null;
    const write = offered ?? this.#newest((one) => one.undoRequested || one.inWindow(nowMs));
    if (write === null || write.undoRequested) return NOTHING;
    write.undoRequested = true;

    const outboxId = write.outboxId;
    if (outboxId !== null && write.requestedAtMs === null) {
      // Queued at the tap: it never left the device, and only leaves the outbox.
      return this.#inOutbox(() => this.#deps.outbox.remove(outboxId), (removed) => {
        if (this.#closed) return NOTHING;
        if (!removed) {
          write.undoRequested = false;
          return refused(L.queued);
        }
        this.#forget(write);
        return UNDONE;
      });
    }
    if (outboxId !== null) {
      // A live answer whose call was lost: hera may hold it. It leaves the
      // outbox, and its Undo waits for a sync, its item `sending` again.
      this.#changing(() => {
        write.outboxId = null;
        write.queuedUntilMs = null;
        this.#onTheirWay.push(write);
        this.#awaitSync(write, OFFLINE_LINE, "neutral");
      });
      await this.#inOutbox(() => this.#deps.outbox.remove(outboxId), () => undefined);
      return WAITING;
    }
    this.#changing(() => {
      if (this.#stripOwner === write) this.#clearStrip();
    });
    // Without its 202 the write has no hold to name yet: the 202 sends the DELETE.
    return this.#cancel(write);
  }

  // What a sync shows of the flow's answers. The feed is the snapshot of
  // every item in `sending` and of `itemsToWatch` after each change, changed
  // or not, in the stream or out of it. `serverTime` is hera's `server_time`
  // on the page that brought the device to hera's head, so that `items` shows
  // all hera held when it served that page; null for an earlier page of a
  // catch-up, a frame of the stream, or a feed with no page.
  //
  // Each answer in `sending` whose receipt, matched by its answer id, has
  // reached a final state settles: the item leaves `sending`, and the strip
  // shows the receipt's text for 2 s, in its tone, unless a newer write's
  // Undo strip is live.
  //
  // An answer whose hold the device does not know learns its fate from its
  // item's `answer`. One whose Undo waits: held under a hold the item names,
  // its DELETE goes at once; past its hold, it can no longer be undone, the
  // strip says `Too late to undo: already sent.`, and its receipt settles it.
  // A lost answer that may not wait, which John has not asked to undo: a hold
  // the item names is taken as its own with no DELETE, and past its hold its
  // receipt settles it. Either is dropped by an item without that answer, but
  // only when `serverTime` is at least 60 s after its request began, the lost
  // one with C11.1's `risky_outbox` line. An answer still waiting for the
  // reply to its call keeps the hold its item's `answer` names for it.
  //
  // An answer to a steward's question that settled on `sent` settles a
  // second time when its receipt moves on: the strip shows that receipt's
  // text for 2 s, unless a newer write's Undo strip is live.
  itemsChanged(items: readonly Item[], serverTime: string | null): void {
    const serverMs = serverTime === null ? null : parseWireTime(serverTime);
    this.#changing(() => {
      for (const item of items) {
        for (const write of [...this.#writes]) if (write.holdUnknown && write.marks.includes(item.id)) this.#learn(write, item, serverMs);
        const answer = item.answer;
        if (answer === null) continue;
        const holdId = answer.hold_id;
        if (holdId !== null) {
          const dueAtMs = answer.due_at === null ? null : parseWireTime(answer.due_at);
          for (const write of this.#writes)
            if (write.mayBeHeldUnseen && write.marks.includes(item.id) && write.answerId === answer.answer_id) write.heldBeforeReply = { holdId, dueAtMs };
        }
        const answerId = answer.answer_id;
        if (answerId === null || !FINAL_RECEIPTS.has(answer.receipt.state)) continue;
        if (this.#onTheirWay.some((write) => write.answerId === answerId && write.marks.includes(item.id))) this.#settle(item.id, answerId, answer.receipt);
      }
      for (const item of items) this.#stewardSettled(item);
    });
  }

  // Settles the flow's writes whose holds ended (C2.3). The feed is the holds
  // each change brought, not stored ones. An applied hold can no longer be
  // undone, and its answer's item leaves `sending` when its receipt settles.
  // A cancelled hold clears its strip, and a dropped one shows its
  // `reason.text` for 2 s, unless a newer write's Undo strip is live; either
  // way its item leaves `sending`. A settled write's Undo strip goes with it.
  //
  // A held answer hold on the item of an answer whose hold the device does
  // not know, placed by this device, is taken for that answer's, and its
  // DELETE goes at once where its Undo waits; another device's is never
  // taken. A held answer hold on the item of an answer still waiting for the
  // reply to its call is kept for that answer, on the same terms, and a
  // cancelled end of the hold kept lets go of it. A hold the flow has learned
  // is its own is never taken again for a later answer. Other holds the flow
  // did not place are passed over.
  //
  // `serverTime` is as `itemsChanged` takes it, and decides nothing here so
  // far: an answer is dropped by what its item says, never by its holds.
  holdsChanged(holds: readonly Hold[], serverTime: string | null): void {
    this.#changing(() => {
      for (const hold of holds) {
        const own = this.#writes.find((write) => write.holdId === hold.hold_id);
        if (own !== undefined) {
          this.#ended(own, hold);
        } else if (hold.state === "held") {
          if (this.#ownHolds.has(hold.hold_id)) continue;
          const dueAtMs = parseWireTime(hold.due_at);
          const waiting = this.#writes.find((write) => write.holdUnknown && this.#places(write, hold));
          if (waiting !== undefined) this.#takeHold(waiting, hold.hold_id, dueAtMs);
          else for (const write of this.#writes) if (write.mayBeHeldUnseen && this.#places(write, hold)) write.heldBeforeReply = { holdId: hold.hold_id, dueAtMs };
        } else {
          if (hold.state === "cancelled")
            for (const write of this.#writes) if (write.heldBeforeReply?.holdId === hold.hold_id) write.heldBeforeReply = null;
          if (this.#writes.some((write) => write.awaitsAcceptance)) this.#earlyEnds.set(hold.hold_id, hold);
        }
      }
    });
  }

  // Ends a strip whose time has come.
  tick(nowMs: number): void {
    this.#changing(() => {
      if (this.#shown !== null && this.#shown.untilMs !== null && nowMs >= this.#shown.untilMs) this.#clearStrip();
    });
  }

  // The pairing ended: from now on the flow refuses every answer with
  // C11.1's `device_revoked` line before anything is signed, sends and keeps
  // nothing, and drops every reply that comes back for a call made before.
  // What it tracked, its marks and its strip go at once.
  close(): void {
    this.#changing(() => {
      this.#closed = true;
      this.#writes = [];
      this.#onTheirWay = [];
      this.#earlyEnds.clear();
      this.#awaitingSteward.clear();
      this.#entering.clear();
      this.#waiting = { answers: [], review: [], notSent: { blocking: 0, rest: 0 } };
      this.#clearStrip();
    });
  }

  // The tap, up to its line on the strip: `answer` says in which order.
  #tap(shown: Shown<Item>, key: string, condition: string | null, path: AnswerPath, answerId: string | undefined): Tap {
    const item = shown.item;
    const done = (result: FlowResult): Tap => ({ type: "done", result });
    if (this.#closed) return done(refused(L.deviceRevoked));
    if (hasUnknownValues(item)) return done(this.#refuse(L.answerInThePane, item.id));
    if (path === "swipe" && item.risk.level !== "routine") return done(this.#refuse(L.riskyPath, item.id));
    const covered = deviceCanAct(item) ? digestDocument(item) : null;
    if (covered === null) return done(this.#refuse(L.answerInThePane, item.id));
    const waits = this.#queuedLine(item.id);
    if (waits !== null) return done(refused(waits));
    const first = this.#onTheirWay.find((write) => write.marks.includes(item.id));
    if (first !== undefined) return done(refused(first.line));

    const nowMs = this.#deps.now();
    const parts: AnswerParts = { answer_id: answerId ?? (this.#deps.newId ?? newUuid)(), choice: key, condition, given_at: formatWireTime(nowMs),
      hold_ms: this.#deps.holdMs(), outbox: false, path };
    if (this.#deps.offline()) {
      if (!mayWait(item)) return done(this.#refuse(L.riskyOutbox, item.id));
      return { type: "entering", entered: this.#queue(shown, parts) };
    }
    const write = new TrackedWrite([item.id], parts.answer_id, key, item.id);
    this.#begin(write, L.answered(key, stripTitle(item)));
    return { type: "begun", write, covered, parts };
  }

  // Keeps the answer in the outbox, hera being out of reach at the tap. The
  // strip says so at once, with Undo for 2 s, and the item is `queued` while
  // the entry is on its way into the store; should the store refuse it, the
  // strip says the answer was not kept, with C11.1's `risky_outbox` line.
  #queue(shown: Shown<Item>, parts: AnswerParts): Promise<FlowResult> {
    const item = shown.item;
    const untilMs = this.#deps.now() + OUTCOME_MS;
    const write = new TrackedWrite([], parts.answer_id, parts.choice, item.id);
    write.outboxId = parts.answer_id;
    write.queuedUntilMs = untilMs;
    this.#writes.push(write);
    this.#entering.add(item.id);
    this.#show({ text: L.queued, undoable: true, tone: "neutral", target: item.id, untilMs, holdId: null }, write);
    return this.#inOutbox(() => this.#enter(shown, parts), (entered) => {
      this.#entering.delete(item.id);
      if (this.#closed) return refused(L.deviceRevoked);
      if (entered) return QUEUED;
      const undoing = write.undoRequested;
      this.#forget(write);
      return undoing ? refused(L.riskyOutbox) : this.#refuse(L.riskyOutbox, item.id);
    });
  }

  // The call of `write`, a live answer John has not asked to undo, got no
  // answer: hera may hold it all the same. An answer that may wait in the
  // outbox goes there under the same answer id and `given_at`, and the same
  // write keeps it, its request's start and the hold hera reported meanwhile
  // under the Queued strip, its item no longer `sending`. Any other answer,
  // and one the outbox cannot take, is never kept there: it is uncertain.
  #lost(write: TrackedWrite, shown: Shown<Item>, parts: AnswerParts): Promise<FlowResult> {
    const item = shown.item;
    if (!mayWait(item)) return Promise.resolve(this.#changing(() => this.#lostUncertain(write)));
    return this.#inOutbox(() => this.#enter(shown, parts), (entered) => {
      if (this.#closed) return refused(L.deviceRevoked);
      // While the entry went into the store, a sync settled the answer, or
      // John asked to undo it: either way it does not wait to go again.
      const settled = !this.#isTracked(write);
      if ((settled || write.undoRequested) && entered) void this.#inOutbox(() => this.#deps.outbox.remove(parts.answer_id), () => undefined);
      if (settled) return { type: "uncertain", line: L.uncertain };
      if (write.undoRequested) return this.#awaitSync(write, OFFLINE_LINE, "neutral");
      if (!entered) return this.#lostUncertain(write);
      const untilMs = this.#deps.now() + OUTCOME_MS;
      this.#stopSending(write);
      write.outboxId = parts.answer_id;
      write.queuedUntilMs = untilMs;
      if (!this.#undoStripIsLive(write)) this.#show({ text: L.queued, undoable: true, tone: "neutral", target: item.id, untilMs, holdId: null }, write);
      return QUEUED;
    });
  }

  // `write`, a lost answer that may not wait in the outbox: hera may hold it
  // and apply it, so it is neither queued nor refused. It is tracked with its
  // hold unknown, its item stays `sending`, and the strip shows C11.2's
  // uncertain line for 2 s, unless a newer write's Undo strip is live. A hold
  // hera reported while the call was out is taken as its own at once, with no
  // DELETE, since John asked for no Undo; else a sync decides it.
  #lostUncertain(write: TrackedWrite): FlowResult {
    write.holdUnknown = true;
    if (write.heldBeforeReply !== null) this.#takeHold(write, write.heldBeforeReply.holdId, write.heldBeforeReply.dueAtMs);
    if (!this.#undoStripIsLive(write)) this.#showOutcome(L.uncertain, "warning", write.target);
    return { type: "uncertain", line: L.uncertain };
  }

  // `write` was never sent: it is over, and the strip says for 2 s that the
  // device could not answer it, unless John asked to undo it meanwhile.
  #unsent(write: TrackedWrite): FlowResult {
    this.#end(write);
    return write.undoRequested ? refused(L.answerInThePane) : this.#refuse(L.answerInThePane, write.target);
  }

  // hera answered `write` with a 2xx the device could not read. hera holds
  // it, under a hold the device does not know, so it settles uncertain: no
  // Undo, and C11.2's uncertain line for 2 s. The answer stays `sending`
  // until a sync settles it by its receipt, and an Undo John asked for
  // meanwhile waits for that sync.
  #unreadable(write: TrackedWrite): FlowResult {
    if (write.undoRequested) return this.#awaitSync(write, L.uncertain, "warning");
    this.#forget(write);
    return this.#showUncertain(L.uncertain, "warning", write.target, write);
  }

  // John asked to undo `write` before a 202 that did not come back, or could
  // not be read. hera may hold it and apply it, so it is neither queued nor
  // dropped: it stays, its item `sending` and its Undo pending, and the strip
  // shows `line` for 2 s, unless another write's Undo strip is live. A later
  // sync decides it, unless hera reported the hold while the call was out:
  // the write then takes that hold at once, and its DELETE goes.
  #awaitSync(write: TrackedWrite, line: string, tone: StripTone): FlowResult {
    write.holdUnknown = true;
    const result = this.#showUncertain(line, tone, write.target, write);
    if (write.heldBeforeReply !== null) this.#takeHold(write, write.heldBeforeReply.holdId, write.heldBeforeReply.dueAtMs);
    return result;
  }

  // hera's 202 for `write`: the hold's id and end, the receipt's text in
  // place of the device's line, the 202's `target`; then what is already
  // known of how the hold ends, a receipt already final (a replay) or a hold
  // that ended before the 202. Says whether the Undo John asked for meanwhile
  // is to be sent now: a hold that ended dropped or cancelled leaves nothing
  // to undo; any other is asked to be dropped, and hera's answer says whether
  // it was, or why not.
  #accept(write: TrackedWrite, accepted: HoldAccepted): boolean {
    const dueAtMs = accepted.due_at === null ? null : parseWireTime(accepted.due_at);
    const receipt = accepted.receipt;
    if (dueAtMs === null) {
      this.#acceptedLongAgo(write, accepted);
      return false;
    }
    write.holdId = accepted.hold_id;
    write.dueAtMs = dueAtMs;
    write.target = accepted.target;
    this.#ownHolds.add(accepted.hold_id);
    if (receipt !== null && receipt.text !== null) write.line = receipt.text;
    if (this.#stripOwner === write && this.#shown !== null)
      this.#show({ text: receipt?.text ?? this.#shown.text, undoable: true, tone: "neutral", target: accepted.target, untilMs: dueAtMs,
        holdId: accepted.hold_id }, write);
    const early = this.#takeEarlyEnd(accepted.hold_id);
    const itemId = write.marks[0];
    if (receipt !== null && FINAL_RECEIPTS.has(receipt.state) && itemId !== undefined) this.#settle(itemId, write.answerId, receipt);
    if (early !== null) this.#ended(write, early);
    return write.undoRequested && early?.state !== "dropped" && early?.state !== "cancelled";
  }

  // hera's replay of `write` whose hold it no longer keeps (`due_at` null):
  // the hold ended long ago, so the write can no longer be undone and shows
  // no countdown. It settles by its receipt when that is final, and otherwise
  // stays `sending` until a sync settles it. The strip shows the receipt's
  // text, or the write's own line, as an outcome for 2 s, unless a newer
  // write's Undo strip is live.
  #acceptedLongAgo(write: TrackedWrite, accepted: HoldAccepted): void {
    const receipt = accepted.receipt;
    write.target = accepted.target;
    this.#takeEarlyEnd(accepted.hold_id);
    if (receipt !== null && receipt.text !== null) write.line = receipt.text;
    const itemId = write.marks[0];
    if (receipt !== null && FINAL_RECEIPTS.has(receipt.state) && itemId !== undefined) {
      this.#settle(itemId, write.answerId, receipt);
      return;
    }
    this.#forget(write);
    if (!this.#undoStripIsLive(null)) this.#showOutcome(write.line, "neutral", accepted.target);
  }

  // The end kept for the hold `holdId`, which is then kept no longer, or
  // null; and none is kept once no write waits for its 202.
  #takeEarlyEnd(holdId: string): Hold | null {
    const early = this.#earlyEnds.get(holdId) ?? null;
    this.#earlyEnds.delete(holdId);
    if (!this.#writes.some((write) => write.awaitsAcceptance)) this.#earlyEnds.clear();
    return early;
  }

  // Asks hera to drop `write`'s hold, and settles the device's side by its
  // answer. A 2xx says hera dropped it, whether or not its body can be read.
  // 409 `hold_applied`: the hold took effect, and the write can no longer be
  // undone. 404 `hold_not_found`: hera holds nothing for it, so no end or
  // receipt will come, and it ends. Any other refusal is of the request
  // itself, and a DELETE that got no answer may not have reached hera: the
  // hold stands, to be undone again while it can, or settled by its end.
  async #cancel(write: TrackedWrite): Promise<UndoOutcome> {
    const holdId = write.holdId;
    if (holdId === null) return WAITING;
    write.undoRequested = true;
    const reply = await this.#call(() => cancelHold(holdId));
    return this.#changing((): UndoOutcome => {
      switch (reply.type) {
        case "accepted":
        case "unreadable":
          this.#end(write);
          return UNDONE;
        case "refused": {
          const line = reply.refusal.error.reason;
          if (reply.status === 409) this.#forget(write);
          else if (reply.status === 404) this.#end(write);
          else write.undoRequested = false;
          this.#showLate(line, "neutral", write.target, write);
          return reply.status === 404 ? UNDONE : refused(line);
        }
        case "lost":
        case "unsent":
          write.undoRequested = false;
          this.#showLate(OFFLINE_LINE, "neutral", write.target, write);
          return refused(OFFLINE_LINE);
        case "dropped":
          return NOTHING;
      }
    });
  }

  // What `item`, as of hera's `serverMs`, says of `write`, an answer whose
  // hold the device does not know: held, past its hold, or not hera's at all,
  // which only a sync served at least 60 s after the request began can say.
  #learn(write: TrackedWrite, item: Item, serverMs: number | null): void {
    const answer = item.answer;
    if (answer === null || answer.answer_id !== write.answerId) {
      if (serverMs === null || write.requestedAtMs === null || serverMs < write.requestedAtMs + LOST_BOUND_MS) return;
      this.#end(write);
      if (!write.undoRequested && !this.#undoStripIsLive(null)) this.#showOutcome(L.riskyOutbox, "neutral", item.id);
      return;
    }
    if (answer.hold_id !== null) {
      this.#takeHold(write, answer.hold_id, answer.due_at === null ? null : parseWireTime(answer.due_at));
      return;
    }
    // Past its hold: it can no longer be undone, and its receipt settles it.
    this.#forget(write);
    if (!write.undoRequested) return;
    // The Undo comes too late, and the strip says so. A receipt that is final already settles the answer here.
    if (FINAL_RECEIPTS.has(answer.receipt.state)) this.#stopSending(write);
    this.#showOutcome(L.tooLateToUndo, "neutral", item.id);
  }

  // `write`, whose hold the device did not know, learns the hold hera keeps
  // it under, which is the flow's own from now on; a write whose Undo waits
  // is undone at once, as it would have been when its 202 came back.
  #takeHold(write: TrackedWrite, holdId: string, dueAtMs: number | null): void {
    if (!write.holdUnknown) return;
    write.holdUnknown = false;
    write.holdId = holdId;
    write.dueAtMs = dueAtMs;
    this.#ownHolds.add(holdId);
    if (write.undoRequested) void this.#cancel(write);
  }

  // Whether `hold`, a held hold the flow has not learned is its own, can be
  // `write`'s: an answer's, on its item, and placed by this device, wherever
  // the flow knows the device's id, so that a lost answer that sends no
  // DELETE never takes another device's answer as its own.
  #places(write: TrackedWrite, hold: Hold): boolean {
    if (hold.op !== "answer" || !write.marks.includes(hold.target)) return false;
    return this.#deps.deviceId === null || hold.device_id === this.#deps.deviceId;
  }

  // `write`'s hold ended as `hold` says, unless the write has settled already.
  #ended(write: TrackedWrite, hold: Hold): void {
    if (!this.#isTracked(write)) return;
    if (hold.state === "applied") {
      // It took effect: it can no longer be undone, and its item leaves `sending` when its receipt settles.
      this.#forget(write);
    } else if (hold.state === "cancelled") {
      this.#end(write);
    } else if (hold.state === "dropped") {
      this.#end(write);
      if (hold.reason !== null && !this.#undoStripIsLive(null)) this.#showOutcome(hold.reason.text, "neutral", hold.target);
    }
  }

  // The answer `answerId` to `itemId` settled with `receipt`: its writes
  // leave `sending` and can no longer be undone, and no other write on the
  // item is touched. One that settled on `sent` is watched on for the receipt
  // the steward's turn leaves.
  #settle(itemId: string, answerId: string, receipt: Receipt): void {
    this.#onTheirWay = this.#onTheirWay.filter((write) => write.answerId !== answerId);
    for (const write of this.#writes.filter((one) => one.answerId === answerId)) this.#forget(write);
    if (receipt.state === "sent") this.#awaitingSteward.set(answerId, itemId);
    if (receipt.text === null || this.#undoStripIsLive(null)) return;
    this.#showOutcome(receipt.text, toneOf(receipt.state), itemId);
  }

  // `item`, a steward's question whose answer of this device's settled on
  // `sent`, as a sync shows it now. While the receipt is `sent` still,
  // nothing: the steward has not had its turn. Once it has moved on, the
  // receipt's line shows for 2 s, unless a newer write's Undo strip is live,
  // and the answer is watched no longer. An item that no longer holds that
  // answer, another having taken its place, says nothing of it, and it is
  // let go.
  #stewardSettled(item: Item): void {
    for (const [answerId, itemId] of [...this.#awaitingSteward]) {
      if (itemId !== item.id) continue;
      const answer = item.answer;
      if (answer === null || answer.answer_id !== answerId) {
        this.#awaitingSteward.delete(answerId);
        continue;
      }
      const receipt = answer.receipt;
      if (receipt.state === "sent" || !FINAL_RECEIPTS.has(receipt.state)) continue;
      this.#awaitingSteward.delete(answerId);
      if (receipt.text !== null && !this.#undoStripIsLive(null)) this.#showOutcome(receipt.text, toneOf(receipt.state), item.id);
    }
  }

  // The write's life

  // The tap: `write` is tracked, its item is `sending`, and the strip shows
  // `line`, with Undo, until hera says when the hold ends. Its request begins now.
  #begin(write: TrackedWrite, line: string): void {
    write.line = line;
    write.requestedAtMs = this.#deps.now();
    this.#writes.push(write);
    this.#onTheirWay.push(write);
    this.#show({ text: line, undoable: true, tone: "neutral", target: write.target, untilMs: null, holdId: null }, write);
  }

  // `write` is over: it is no longer tracked, and its item leaves `sending`.
  // A write that has settled already is left as it is.
  #end(write: TrackedWrite): void {
    if (!this.#isTracked(write)) return;
    this.#forget(write);
    this.#stopSending(write);
  }

  // `write` can no longer be undone or settled by its hold, and the strip no longer offers its Undo.
  #forget(write: TrackedWrite): void {
    this.#writes = this.#writes.filter((one) => one !== write);
    if (this.#stripOwner === write) this.#clearStrip();
  }

  // Whether `write` is still tracked: neither settled nor taken back.
  #isTracked(write: TrackedWrite): boolean {
    return this.#writes.includes(write);
  }

  // `write` is no longer on its way: its item leaves `sending` unless another write on its way marks it.
  #stopSending(write: TrackedWrite): void {
    this.#onTheirWay = this.#onTheirWay.filter((one) => one !== write);
  }

  // The newest tracked write that `wanted` holds of, or null.
  #newest(wanted: (write: TrackedWrite) => boolean): TrackedWrite | null {
    for (let i = this.#writes.length - 1; i >= 0; i -= 1) {
      const write = this.#writes[i];
      if (write !== undefined && wanted(write)) return write;
    }
    return null;
  }

  // The strip

  #show(strip: Strip, owner: TrackedWrite | null): void {
    this.#shown = strip;
    this.#stripOwner = owner;
  }

  // Shows `text` for 2 s, without Undo.
  #showOutcome(text: string, tone: StripTone, target: string): void {
    this.#show({ text, undoable: false, tone, target, untilMs: this.#deps.now() + OUTCOME_MS, holdId: null }, null);
  }

  // Shows `line`, which comes late about `about`, for 2 s, unless the strip offers another write's live Undo, which it never replaces.
  #showLate(line: string, tone: StripTone, target: string, about: TrackedWrite): void {
    if (!this.#undoStripIsLive(about)) this.#showOutcome(line, tone, target);
  }

  // Shows `line` about `about` as `showLate` does, and says the device cannot tell what hera holds.
  #showUncertain(line: string, tone: StripTone, target: string, about: TrackedWrite): FlowResult {
    this.#showLate(line, tone, target, about);
    return { type: "uncertain", line };
  }

  // Shows `line` for 2 s, and refuses with it.
  #refuse(line: string, target: string): FlowResult {
    this.#showOutcome(line, "neutral", target);
    return refused(line);
  }

  #clearStrip(): void {
    this.#shown = null;
    this.#stripOwner = null;
  }

  // Whether the strip offers Undo for a write other than `besides`, and its
  // time is not up: a line that comes late never replaces it. With null, a
  // live Undo strip is any write's.
  #undoStripIsLive(besides: TrackedWrite | null): boolean {
    const strip = this.#shown;
    if (strip === null || !strip.undoable || this.#stripOwner === null || this.#stripOwner === besides) return false;
    return strip.untilMs === null || this.#deps.now() < strip.untilMs;
  }

  // The marks and the cells

  // Runs `change`, and then sets each cell once, where what it holds differs
  // from what stands now. Nothing else sets a cell, and no change is made
  // inside another.
  #changing<T>(change: () => T): T {
    try {
      return change();
    } finally {
      this.#publish();
    }
  }

  #publish(): void {
    try {
      if (!sameStrip(this.strip.get(), this.#shown)) this.strip.set(this.#shown);
    } finally {
      const marks = this.#marksNow();
      if (!sameMarks(this.marks.get(), marks)) this.marks.set(marks);
    }
  }

  // The marks as the writes on their way and the outbox's entries make them.
  // An item's line in `sendingLines` is that of the oldest write on its way
  // to it: `Sending {key}`.
  #marksNow(): FlowMarks {
    const sending = new Set<string>(), sendingLines = new Map<string, string>();
    for (const write of this.#onTheirWay) {
      for (const itemId of write.marks) {
        sending.add(itemId);
        if (!sendingLines.has(itemId)) sendingLines.set(itemId, L.sending(write.key));
      }
    }
    const queued = new Set(this.#entering), reviewLines = new Map<string, string>();
    for (const entry of this.#waiting.answers) queued.add(entry.target);
    for (const entry of this.#waiting.review) {
      const line = this.#reviewLine(entry);
      if (line !== null) reviewLines.set(entry.target, line);
    }
    return { sending, queued, sendingLines, reviewLines, notSent: { ...this.#waiting.notSent } };
  }

  // The line of an answer that waits for John's review, `Answer 1, given 14:02 offline`; null for an entry without its key or its time.
  #reviewLine(entry: OutboxEntry): string | null {
    const givenAt = parseWireTime(entry.given_at);
    return entry.key === null || givenAt === null ? null : L.notSentAnswer(entry.key, L.hm(givenAt, this.#deps.timeZone));
  }

  // The line a second answer to `itemId` is refused with while an answer to
  // it waits in the outbox: `Queued: sends when hera answers`, or, once it
  // waits for John's review, its line there. null when none waits.
  #queuedLine(itemId: string): string | null {
    if (this.#entering.has(itemId)) return L.queued;
    if (!this.#waiting.answers.some((entry) => entry.target === itemId)) return null;
    const reviewed = this.#waiting.review.find((entry) => entry.target === itemId);
    return (reviewed === undefined ? null : this.#reviewLine(reviewed)) ?? L.queued;
  }

  // The outbox

  // Puts the answer into the outbox, as the version `shown` and `parts` say it.
  #enter(shown: Shown<Item>, parts: AnswerParts): Promise<void> {
    return this.#deps.outbox.enqueueAnswer(shown, { key: parts.choice, condition: parts.condition, path: parts.path, answerId: parts.answer_id,
      givenAt: parts.given_at, holdMs: parts.hold_ms });
  }

  // One write to the outbox, after those asked before it, and the read of
  // what the outbox then holds; `after` is told whether the write was made,
  // and runs with the marks' update, as one change. A read that fails leaves
  // the marks as they were.
  #inOutbox<T>(write: () => Promise<void>, after: (made: boolean) => T): Promise<T> {
    const run = async (): Promise<T> => {
      let made = true;
      try {
        await write();
      } catch {
        made = false;
      }
      const held = await this.#readOutbox();
      return this.#changing(() => {
        if (held !== null && !this.#closed) this.#waiting = held;
        return after(made);
      });
    };
    const result = this.#outboxTail.then(run);
    this.#outboxTail = result.then(() => undefined, () => undefined);
    return result;
  }

  // What the outbox holds now; null when it cannot be read.
  async #readOutbox(): Promise<Waiting | null> {
    const outbox = this.#deps.outbox, nowMs = this.#deps.now();
    try {
      const [all, review, notSent] = await Promise.all([outbox.all(), outbox.review(nowMs), outbox.notSentCounts(nowMs)]);
      return { answers: all.filter((entry) => entry.kind === "answer"), review, notSent };
    } catch {
      return null;
    }
  }

  // Calls

  // Makes the call `endpoint` builds, and says what it came to. Only a call
  // that got no answer may have reached hera unseen: one whose target was
  // refused, and one that failed before it was signed, or as it was built,
  // was never sent. The flow gives a call no signal, so none is aborted; one
  // that were would be read as lost, since its request may have gone.
  async #call<R>(endpoint: () => Endpoint<R>): Promise<CallResult<R>> {
    if (this.#closed) return { type: "dropped" };
    let reply: CallResult<R>;
    try {
      reply = { type: "accepted", value: await this.#deps.client.call(endpoint()) };
    } catch (error) {
      if (!(error instanceof GatewayError)) reply = { type: "unsent" };
      else if (error.kind === "notPaired") return { type: "dropped" };
      else if (error.kind === "refused" && error.status !== null && error.refusal !== null) reply = { type: "refused", status: error.status, refusal: error.refusal };
      else if (error.kind === "decoding") reply = { type: "unreadable" };
      else if (error.kind === "target") reply = { type: "unsent" };
      else reply = { type: "lost" };
    }
    return this.#closed ? { type: "dropped" } : reply;
  }
}
