// The sync engine (the design, 7.4): what keeps the cache in step with hera
// while the page is visible. It catches up with `GET /v1/sync` until the page
// it reads reaches hera's head (C2.4), replaces the cache from the open items
// when hera says the cursor is too far behind (C2.5; 7.3), follows the stream
// from the cursor, and when the stream ends waits out reconnect.ts's delay
// and begins again with a sync.
//
// The machine, from 7.4. The engine starts `hidden`.
//
// - `hidden`, on setVisible(true): `syncing`.
// - Any state but `unpaired`, on setVisible(false): whatever is on its way is
//   aborted, the stream included; `hidden`.
// - `syncing`, on a page short of head: the next page is asked.
// - `syncing`, on a page that reaches head: `connecting`.
// - `syncing` or `connecting`, on the round's first 410 `resync`: `resyncing`.
// - `resyncing`, once the open items have replaced the cache: `syncing`.
// - `connecting`, when the stream opens, which is hera's 200 with the content
//   type `text/event-stream` and no other answer: `live`.
// - `live`, when the stream ends for any reason but the engine's own abort:
//   `backoff`.
// - `syncing`, `resyncing` or `connecting`, on 403 `device_revoked`:
//   onRevoked is awaited, a change with `revoked` is reported, and the state
//   is `unpaired`, for good.
// - The same three, on 401 `signature_stale`: the clock mark is set;
//   `backoff`.
// - The same three, on any other refusal: hera's line is kept; `backoff`.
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
// delays and tries again, and a sync that reaches head clears the fault.
// Nothing a listener throws ends the loop while the page is visible.
//
// A round is one sync and the stream that follows it, from `syncing` to the
// next `backoff`. It resyncs once at most: a second 410 in the round, the
// sync's or the stream's, is a refusal like any other, so that a hera that
// answers every cursor with 410 is asked again after a delay and not at once.
//
// The gateway decides every state and every number (C1.1, C2.6): the engine
// stores what hera sends, as cache.ts keeps it, and reports each thing it
// applied as one SyncChange. It verifies no audit record, keeps no journal,
// watches no roster and sets no badge: it hands each page's audit page and
// roster to the change for the modules that do.
import { servedDigestDiffers } from "../digest";
import { Cell } from "../observe";
import type { Cache } from "../store/cache";
import { DecodeError } from "../wire/decode";
import type { Device } from "../wire/device";
import { KNOWN, isKnown } from "../wire/enums";
import type { ChatMessage, FleetFrame, Hold, WireEvent } from "../wire/events";
import type { Health } from "../wire/health";
import type { Item } from "../wire/item";
import type { AuditPage, Counts } from "../wire/sync";
import { GatewayError } from "./client";
import type { GatewayClient } from "./client";
import { openItems, sync } from "./endpoints";
import { ReconnectPolicy } from "./reconnect";
import { decodeFrame } from "./sse";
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

// What the page's console is given for a fault: its kind and the error's
// name. The message is added only for the two errors of this client whose
// message holds a call or a place and never a value; any other error's may
// hold what hera sent, a Positron item's text among it, which no log may
// hold (C1.6).
export function faultReport(kind: FaultKind, error: unknown): string {
  const what = error instanceof Error ? error.name : typeof error;
  const safe = error instanceof GatewayError || error instanceof DecodeError;
  return "sync fault (" + kind + "): " + what + (safe ? ": " + error.message : "");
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
  // null again once a sync reaches head.
  refusalLine: string | null;
  // True from a 401 signature_stale until a sync reaches head: the device's
  // clock differs from hera's by more than a minute (7.4).
  clockOff: boolean;
  // The fault that stands, from the failure that set it until a sync reaches head; null while there is none.
  fault: FaultKind | null;
}

// What one page, one resync, one message of the stream or a revocation
// changed, for the screens to refresh. Every key is there; one that the
// change does not carry is empty, null or false.
export interface SyncChange {
  // The ids of the items read, each once, in the order they came. An item
  // that has left the unread stream is named too: the cache has dropped it.
  items: string[];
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
  // The time, in milliseconds since 1970.
  now: () => number;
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
  // Told each fault once, when it is set and not while it stands, with the
  // error that set it: for the page's console, through faultReport. Nothing
  // is told when left out.
  onFault?: (kind: FaultKind, error: unknown) => void;
  // The last audit seq the device verified, which each page is asked from; 0 when left out.
  auditAfter?: () => Promise<number>;
  // Whether C5.1's check of the served digests is on (7.6 item 5): asked before each item; off when left out.
  checkDigests?: () => boolean;
  // Told the id of each item whose served digest is not the one the page computes.
  onDigestMismatch?: (itemId: string) => void;
}

// A sync page whose `next` neither reached `head` nor moved past the cursor: asking again from the same cursor would loop.
class SyncStalled extends Error {}

// The cache failed: `cause` is what it rejected with.
class StoreFailure extends Error {
  constructor(cause: unknown) {
    super("the store failed", { cause });
  }
}

// What is told of a failure of the store: the store's own error, not the wrapping that marks it.
function causeOf(error: unknown): unknown {
  return error instanceof StoreFailure ? error.cause : error;
}

// The fault that `error` is, when a round or its stream failed with it; null
// for a failure that is none: hera's refusal, no answer, no pairing, the
// caller's abort.
function faultOf(error: unknown): FaultKind | null {
  if (error instanceof StoreFailure) return "store";
  if (error instanceof SyncStalled) return "decode";
  if (error instanceof GatewayError) {
    if (error.kind === "decoding") return "decode";
    // A target the client would not send is the client's own error.
    return error.kind === "target" ? "internal" : null;
  }
  return "internal";
}

// What follows a failure: the cache is replaced and the round goes on, the delay is waited, or the loop ends.
type Step = "resync" | "backoff" | "over";

// A change that carries `part` and nothing else.
function changeOf(part: Partial<SyncChange>): SyncChange {
  return { items: [], messages: [], holds: [], counts: null, health: null, roster: null, fleet: null, audit: null, serverTime: null, resynced: false, revoked: false, ...part };
}

// The ids of the items, each once, in the order they first came.
function idsOf(items: readonly Item[]): string[] {
  return [...new Set(items.map((item) => item.id))];
}

// What a page's events hold, in the page's order. A `roster` event is passed
// over, the page's `roster` being the whole roster, and so is an event of a
// type this build does not list. An event whose envelope or data could not be
// read is counted.
function readEvents(events: readonly (WireEvent | null)[]): { items: Item[]; messages: ChatMessage[]; holds: Hold[]; unreadable: number } {
  const items: Item[] = [];
  const messages: ChatMessage[] = [];
  const holds: Hold[] = [];
  let unreadable = 0;
  for (const event of events) {
    if (event === null) {
      unreadable += 1;
      continue;
    }
    const payload = event.payload;
    switch (payload.type) {
      case "item": items.push(payload.item); break;
      case "message": messages.push(payload.message); break;
      case "hold": holds.push(payload.hold); break;
      case "undecodable": unreadable += 1; break;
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
type Functions = Required<Pick<SyncDeps, "now" | "sleep" | "onChange" | "onRevoked" | "onFault" | "auditAfter" | "checkDigests" | "onDigestMismatch">>;

// The page's own functions refuse to run as members of another object, the
// one that holds them here included. So each function is taken out of `deps`
// once and called by its own name, as client.ts does.
function detached(deps: SyncDeps): Functions {
  const { now, sleep, onChange, onRevoked, onFault, auditAfter, checkDigests, onDigestMismatch } = deps;
  return {
    now: () => now(),
    sleep: (ms, signal) => sleep(ms, signal),
    onChange: (change) => onChange(change),
    onRevoked: () => onRevoked(),
    onFault: (kind, error) => onFault?.(kind, error),
    auditAfter: async () => (auditAfter === undefined ? 0 : auditAfter()),
    checkDigests: () => checkDigests !== undefined && checkDigests(),
    onDigestMismatch: (itemId) => onDigestMismatch?.(itemId),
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

  constructor(deps: SyncDeps) {
    const { client, cache, build, lastSyncedMs, now, setTimeout, clearTimeout } = deps;
    this.#client = client;
    this.#cache = cache;
    this.#build = build;
    this.#fn = detached(deps);
    // stream.ts takes each of these out and calls it by its own name.
    this.#streamDeps = { client, now, setTimeout, clearTimeout };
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

  // Aborts everything and leaves the state as it is. The engine does nothing more.
  stop(): void {
    this.#stopped = true;
    this.#visible?.abort();
    this.#visible = null;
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
    // Whether the round has replaced the cache already, and begins there.
    let resynced = false;
    while (!signal.aborted && !this.#over()) {
      // How long the round's stream was open; null when none opened.
      let lived: number | null = null;
      let step: Step = "backoff";
      try {
        try {
          lived = await this.#round(signal, resynced);
        } catch (error) {
          step = await this.#failed(error, signal, !resynced);
        }
      } catch (error) {
        this.#fault("internal", error);
      }
      if (step === "over") return;
      if (step === "resync") {
        resynced = true;
        continue;
      }
      resynced = false;
      if (signal.aborted) return;
      await this.#delay(delays.delayMs(lived), signal);
    }
  }

  // One round: the resync when the round is owed one, the sync, and the
  // stream from the cursor until it ends, by the loop's own abort or
  // otherwise. Resolves with how long the stream was open. Throws whatever
  // failed before a stream opened, which is the signal's reason when the loop
  // was aborted before one did. A stream that ended because a frame of it
  // could not be applied leaves its fault set, unless the loop was aborted
  // meanwhile.
  async #round(signal: AbortSignal, resyncFirst: boolean): Promise<number> {
    if (resyncFirst) await this.#resync(signal);
    this.#enter({ name: "syncing" });
    await this.#catchUp(signal);
    this.#enter({ name: "connecting" });
    const after = await this.#kept(this.#cache.cursor());
    const end = await followStream(this.#streamDeps, after, () => this.#enter({ name: "live" }), (output) => this.#output(output, signal), signal);
    if (!end.opened) throw end.error;
    if (end.reason === "handler" && !signal.aborted) {
      const kind = faultOf(end.error);
      if (kind !== null) this.#fault(kind, causeOf(end.error));
    }
    return end.livedMs;
  }

  // What follows the failure `error`, with what it shows set: the clock mark
  // for a signature refused for its time, hera's line for any other refusal,
  // and the fault for a failure that is one. A failure of a loop that was
  // aborted is no news of hera, and no fault.
  async #failed(error: unknown, signal: AbortSignal, mayResync: boolean): Promise<Step> {
    if (signal.aborted) return "over";
    if (error instanceof GatewayError && error.kind === "refused" && error.refusal !== null) {
      const { code, reason } = error.refusal.error;
      if (error.status === 410 && code === "resync" && mayResync) return "resync";
      if (error.status === 403 && code === "device_revoked") return this.#revoked();
      if (error.status === 401 && code === "signature_stale") this.#connect({ clockOff: true });
      else this.#connect({ refusalLine: reason });
      return "backoff";
    }
    const kind = faultOf(error);
    if (kind !== null) this.#fault(kind, causeOf(error));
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
      this.#fault("store", error);
      return "backoff";
    }
    if (this.#stopped) return "over";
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

  // Catches up: page after page of `GET /v1/sync` from the cache's cursor,
  // until one reaches hera's head.
  //
  // A page's write is `applyPage` from the cursor it was asked from. When the
  // cursor is no longer there, a frame of another tab's stream or its sync
  // moved it while the page was on its way (7.8): the page may be older than
  // what is kept, so nothing of it is written or reported, and it is asked
  // again from the new cursor. A page whose `next` neither reached `head` nor
  // moved past the cursor is not written either, and ends the sync.
  //
  // After the write: the events that could not be read are counted, the
  // change is reported, and the served digests are checked while that check
  // is on. A write that landed is reported even when the page went hidden
  // meanwhile, since no later sync brings its events again.
  async #catchUp(signal: AbortSignal): Promise<void> {
    for (;;) {
      const after = await this.#kept(this.#cache.cursor());
      const auditAfter = await this.#fn.auditAfter();
      const page = await this.#client.call(sync({ after, auditAfter, build: this.#build }), signal);
      const atHead = page.next === page.head;
      if (!atHead && page.next <= after) throw new SyncStalled();
      const { items, messages, holds, unreadable } = readEvents(page.events);
      const now = this.#fn.now();
      const written = await this.#kept(this.#cache.applyPage({ items, next: page.next, counts: page.counts, health: page.health, roster: page.roster, syncedAt: atHead ? now : null }, after));
      if (written) {
        this.#count(unreadable);
        this.#report({ items: idsOf(items), messages, holds, counts: page.counts, health: page.health, roster: page.roster, audit: page.audit, serverTime: atHead ? page.server_time : null });
      }
      signal.throwIfAborted();
      if (!written) continue;
      if (atHead) this.#connect({ lastHeardMs: now, lastSyncedMs: now, refusalLine: null, clockOff: false, fault: null });
      await this.#checkDigests(items, signal);
      signal.throwIfAborted();
      if (atHead) return;
    }
  }

  // After a 410 (C2.5; the design, 7.3): the open items hera lists replace
  // the cache's snapshots, and the cursor becomes the `head` they were read
  // with, so nothing falls between. No history is read, since the page keeps
  // none. The items that could not be read become the unreadable count.
  async #resync(signal: AbortSignal): Promise<void> {
    this.#enter({ name: "resyncing" });
    const open = await this.#client.call(openItems(), signal);
    const items = open.items.filter((item): item is Item => item !== null);
    await this.#kept(this.#cache.replaceAll(items, open.head, this.#fn.now()));
    if (!this.#stopped) this.unreadable.set(open.items.length - items.length);
    this.#report({ items: idsOf(items), resynced: true });
    signal.throwIfAborted();
    await this.#checkDigests(items, signal);
    signal.throwIfAborted();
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
  //   event's.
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

  // A message of the stream that decodeFrame could not read.
  async #unreadable(message: SseMessage): Promise<void> {
    await this.#advanceTo(message.id);
    if (isKnown(KNOWN.eventType, message.event ?? "")) this.#count(1);
    this.#report({});
  }

  // One event of the stream. One whose seq the cursor has passed was applied
  // already, by a sync or by another tab, from a snapshot that may be newer:
  // it is left alone, and nothing is reported. Else an item and a device are
  // written with the cursor in one transaction (cache.ts), and every other
  // event moves the cursor alone; then the change, and for an item the check
  // of its served digest. After a `roster` event the change carries the
  // whole roster, as the cache now holds it.
  async #event(event: WireEvent, signal: AbortSignal): Promise<void> {
    const { seq, payload } = event;
    if (seq <= (await this.#kept(this.#cache.cursor()))) return;
    switch (payload.type) {
      case "item":
        if (!(await this.#kept(this.#cache.applyEvent(seq, { item: payload.item })))) return;
        this.#report({ items: [payload.item.id] });
        await this.#checkDigests([payload.item], signal);
        return;
      case "roster":
        if (!(await this.#kept(this.#cache.applyEvent(seq, { device: payload.device })))) return;
        this.#report({ roster: (await this.#kept(this.#cache.read())).roster });
        return;
      case "message":
        await this.#kept(this.#cache.advance(seq));
        this.#report({ messages: [payload.message] });
        return;
      case "hold":
        await this.#kept(this.#cache.advance(seq));
        this.#report({ holds: [payload.hold] });
        return;
      case "unknown":
        await this.#kept(this.#cache.advance(seq));
        this.#report({});
        return;
      case "undecodable":
        await this.#kept(this.#cache.advance(seq));
        this.#count(1);
        this.#report({});
        return;
    }
  }

  // Moves the cursor to the seq that `id` spells, a frame's `id:`, when it spells one; the cache moves it forward only.
  async #advanceTo(id: string | null): Promise<void> {
    const seq = seqOf(id);
    if (seq !== null) await this.#kept(this.#cache.advance(seq));
  }

  // C5.1's check, while it is on (7.6 item 5): each item's served digest
  // against the one the page computes. A withheld item has none to compute.
  async #checkDigests(items: readonly Item[], signal: AbortSignal): Promise<void> {
    for (const item of items) {
      if (signal.aborted || !this.#fn.checkDigests()) return;
      if (await servedDigestDiffers(item)) this.#fn.onDigestMismatch(item.id);
    }
  }

  // What the cache resolves `work` with. A cache that rejects is a failure of the store, and is marked as one.
  async #kept<T>(work: Promise<T>): Promise<T> {
    try {
      return await work;
    } catch (error) {
      throw new StoreFailure(error);
    }
  }

  // Sets the fault `kind`, and tells onFault of it with `error`, unless that
  // fault stands already or the engine has stopped. It never throws: what
  // onFault or a listener of the connection throws has nowhere further to go.
  #fault(kind: FaultKind, error: unknown): void {
    if (this.#stopped) return;
    try {
      if (this.connection.get().fault !== kind) this.#fn.onFault(kind, error);
    } catch {
      // The fault is set all the same.
    }
    try {
      this.#connect({ fault: kind });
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

  // Takes one of the states that carry nothing, unless the machine stands there already.
  #enter(next: Exclude<SyncState, { name: "backoff" }>): void {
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
