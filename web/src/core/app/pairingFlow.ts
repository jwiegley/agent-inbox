// The pairing flow (the design, 5.2 and 5.4): from a pairing code to a key
// hera has taken. It ports the native app's PairingFlow as 5.2 changes it: one
// key, no probe, no roster key and no rekey, a tap before anything is sent,
// and a wait that a reload takes up again.
//
// 1. A code is offered, from the page's fragment or from pasted text. Nothing
//    is sent: the step is `ready`, and says whether a pairing would replace
//    the key the page keeps.
// 2. The tap. Persistent storage is asked for (5.4); a key is made and staged
//    as the pending one; `POST /v1/pair` goes, signed by that key under
//    `pair:` (C4.4).
// 3. hera's 202 carries the comparison code, which the page computes for
//    itself from the code, the key and its own origin. Codes that differ end
//    the attempt. Codes that match name the pending key: the device id, the
//    time of the POST and the six digits, from which a reloaded page resumes.
// 4. The wait. John compares the code and confirms at hera's terminal;
//    meanwhile the page asks `GET /v1/sync` every 2 s, signed by the pending
//    key under the device's id, which hera answers 403 `device_pending`.
//    600 s after the POST hera drops a device that is still pending, and
//    only such a one: so at the lapse the page asks before it drops the key,
//    and a device hera took while the page slept is committed. Only an
//    answer of hera's drops the key then; while none comes, the page asks on
//    for as long as it is shown, and hidden it lets the wait go, key kept,
//    for the next show to take up. A key that cannot ask at all is dropped
//    then, with the keys' line.
// 5. An answer hera gives only to a device it has taken, a 200 or a 410
//    `resync`, is the proof. Then, and only then, the pending key becomes the
//    active one, in one transaction with the wipe a new pairing brings
//    (commitPairing of store/db.ts). The commit is for the device hera
//    answered: a pending record of any other is not made the page's key.
//
// So the key of a working pairing, and its stores, stay as they were through
// every way an attempt can fail, and a key hera may never confirm is never
// the page's own (the plan's Review Focus 3). Every way an attempt ends
// unpaired drops its pending key.
//
// The key store is every tab's of the browser (7.8). The pending record is
// held by one flow, the one that staged it or last took its wait up, and a
// flow names and drops only the record it holds: what another tab's flow
// keeps there is that flow's business, whatever this one fails at.
//
// And the browser makes one pairing at a time: a flow holds the exclusive
// lock `pairing` (core/ports.ts) from its tap, or from the open at which it
// took a wait up, until its commit, its failure or its lapse, or until its
// page is hidden past the lapse with no answer of hera's. A tab that is
// offered a code while another holds the lock touches nothing, and says that
// a pairing is under way in another window; a tab opened meanwhile leaves the
// wait to the tab that holds it, and looks again each time it is shown, so
// that a wait whose own tab was closed is taken up by a tab that is still
// open. The link of a flow's own wait, offered to it again, is left alone.
//
// The step changes at once, with what the flow is about; the key store
// follows. No method here rejects: what fails is a step with its line, and
// what a listener of the step throws ends nothing.
import { comparisonCode } from "../crypto/comparison";
import { generateKey } from "../crypto/key";
import type { KeyStore, NewKey, PendingKey, PendingRef } from "../crypto/key";
import { groupCode, notAPairingLink, pairingCodesDiffer, pairingHeraDidNotAnswer, pairingInAnotherWindow, pairingKeysUnusable, pairingLapsed } from "../lines";
import { GatewayError } from "../net/client";
import type { GatewayClient, Identity } from "../net/client";
import { pair, sync } from "../net/endpoints";
import { Cell } from "../observe";
import { LOCK_PAIRING } from "../ports";
import type { LockPort } from "../ports";
import { commitPairing } from "../store/db";
import type { Commit } from "../store/db";
import { toHex, utf8 } from "../wire/hex";
import { newUuid } from "../wire/ids";
import { isHerasOwn } from "../wire/refusal";
import { codeFromPaste } from "./pairLink";

// Where a pairing is.
// - idle: no code, nothing in flight.
// - ready: a code waits for the tap; `replacing` when the page keeps an
//   active key, which the pairing would replace (`Replace this browser's
//   pairing?`).
// - posting: from the tap to hera's answer to the POST.
// - confirm: the wait. `code` is the comparison code as shown, `239 620`;
//   `line` is hera's own while it answers `device_pending`, null before its
//   first such answer.
// - paired: hera took the device and the key is the active one.
// - failed: `line` says why, hera's own or one of lines.ts.
export type PairingStep =
  | { name: "idle" }
  | { name: "ready"; replacing: boolean }
  | { name: "posting" }
  | { name: "confirm"; code: string; line: string | null }
  | { name: "paired" }
  | { name: "failed"; line: string };

// How often the wait asks, after the last answer (C6.3).
export const POLL_MS = 2_000;
// How long hera keeps a pending device after its POST (C6.3; the design, 5.2).
export const PENDING_MS = 600_000;

export interface PairingDeps {
  // The page's database, which the commit writes: the nine stores in one transaction.
  db: IDBDatabase;
  keys: KeyStore;
  // The browser's locks, shared by its tabs and windows: the flow asks for `pairing` alone.
  locks: LockPort;
  // The page's own origin, as `location.origin` spells it: it goes in the pairing body and into the comparison code.
  origin: string;
  // The bundle id, 64 hex, which the pairing body and every poll report.
  bundle: string;
  // A client that signs as `identity`: the attempt's own key, under `pair:`
  // and then under the device id of hera's 202. It is never the page's
  // client, whose key is the active one.
  clientFor: (identity: Identity) => Pick<GatewayClient, "call">;
  // The time, in milliseconds since 1970.
  now: () => number;
  // Resolves once `ms` have passed; rejects, and leaves nothing behind, when `signal` aborts first.
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  // Whether the page is shown now. Past a pairing's lapse a wait that hera
  // has not answered asks on only while it is: wake() tells the flow to
  // look, and a wait it finds hidden is let go, for the resume of the next
  // show to take up.
  shown: () => boolean;
  // Asks the browser for persistent storage (5.4). It is called within the tap, and its answer is not waited for; what it answers is read elsewhere.
  persist: () => Promise<boolean>;
  // hera has taken the device, and the stores are about to change: whatever
  // works for the pairing in force ends here. Nothing is committed before it
  // has resolved.
  beforeCommit: () => Promise<void>;
  // The key of `deviceId` is the active one, and the stores are a new pairing's.
  onPaired: (deviceId: string) => Promise<void>;
  // hera took the device and the key store holds no key of it, pending or
  // active: nothing was committed, and the stores are as they were. Whatever
  // beforeCommit ended may begin again.
  onUncommitted: () => Promise<void>;
  // Makes a pairing's key; crypto/key.ts's generateKey unless given.
  generateKey?: () => Promise<NewKey>;
}

// The functions of PairingDeps, each to be called with no receiver.
type Functions = Required<Pick<PairingDeps, "clientFor" | "now" | "sleep" | "shown" | "persist" | "beforeCommit" | "onPaired" | "onUncommitted" | "generateKey">>;

// The page's own functions refuse to run as members of another object, the
// one that holds them here included. So each function is taken out of `deps`
// once and called by its own name, as client.ts does.
function detached(deps: PairingDeps): Functions {
  const { clientFor, now, sleep, shown, persist, beforeCommit, onPaired, onUncommitted, generateKey: makeKey = generateKey } = deps;
  return {
    clientFor: (identity) => clientFor(identity),
    now: () => now(),
    sleep: (ms, signal) => sleep(ms, signal),
    shown: () => shown(),
    persist: () => persist(),
    beforeCommit: () => beforeCommit(),
    onPaired: (deviceId) => onPaired(deviceId),
    onUncommitted: () => onUncommitted(),
    generateKey: () => makeKey(),
  };
}

// One thing the flow is about: an offer being read, or an attempt, from its
// tap or from a resume to the way it ends. There is one at a time; the next
// ends it, and work that was begun for it sees, after each wait, that it is
// the flow's no more.
interface Turn {
  // Ends the turn's call or its wait.
  readonly stop: AbortController;
  // True once hera has taken the device: nothing ends the turn then.
  committing: boolean;
  // Ends the wait between two polls, or two commits, at once; null while none is waited.
  wake: (() => void) | null;
  // The pending record the turn holds: the one it staged, or the one whose
  // wait it took up. Null while it holds none, and once the key is the active one.
  own: PendingRef | null;
  // The digest of the one-time code the turn's pairing was posted with; null where it is not known.
  link: string | null;
  // The turn's request for the lock `pairing`, from the moment it is made:
  // it resolves with the way to let the lock go, or with null where the lock
  // was not given. Null while the turn has asked for none, and once the turn
  // has left. Whoever ends the turn lets go of what the request gives,
  // answered or still on its way.
  lock: Promise<Release | null> | null;
}

// Lets go of the lock `pairing`, and resolves once it is free again. A second call changes nothing.
type Release = () => Promise<void>;

// The SHA-256 of a one-time code, in hex: what a pending record keeps of the
// link it was posted with, the code itself being spent and kept nowhere.
async function linkOf(code: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(code))));
}

// hera's own refusal, or null: no answer, an answer that cannot be read, or
// an answer outside 2xx that brought no body of C0.6's. That last one came
// from something between the page and hera, and is no word of hera's.
function refusalOf(error: unknown): { status: number | null; code: string; reason: string } | null {
  if (!(error instanceof GatewayError) || error.refusal === null || !isHerasOwn(error.refusal)) return null;
  return { status: error.status, code: error.refusal.error.code, reason: error.refusal.error.reason };
}

// The line for a POST that failed: hera's refusal as it stands (C11.1); no
// answer of hera's, or one that cannot be read; and anything else, which the
// key threw before a request was made.
function lineForPost(error: unknown): string {
  const refusal = refusalOf(error);
  if (refusal !== null) return refusal.reason;
  return error instanceof GatewayError ? pairingHeraDidNotAnswer : pairingKeysUnusable;
}

// Whether a call that brought no word of hera's may have asked hera at all,
// by the client's kinds (net/client.ts). A request was made, or may have
// been, for `transport` (no answer, or none in time), `decoding` (a 2xx that
// cannot be read), `refused` (here an answer outside 2xx with no body of
// hera's) and `aborted` (the caller gave the call up, perhaps on its way).
// None was made for `target` and `notPaired`, which the client throws before
// it signs: a pairing's client is never ended, so its `notPaired` is a device
// with no id to sign under. And none for an error that is no GatewayError:
// the key's own, thrown as it stands when it cannot sign.
function mayHaveAsked(error: unknown): boolean {
  return error instanceof GatewayError && error.kind !== "target" && error.kind !== "notPaired";
}

// What a poll that was not answered 2xx says of the pending device.
// - pending: hera keeps it, and `line` is hera's.
// - taken: a 410 `resync` is an answer hera gives only to a device it has taken.
// - lapsed: hera no longer knows the key, or has revoked the device.
// - refused: any other refusal of hera's, with its line.
// - silent: a request was made, or may have been, and no answer of hera's
//   came. Nothing is known, and the poll is made again.
// - unasked: no request was made, so hera can answer nothing. Until the
//   lapse the poll is made again as after silence; past it, the wait ends.
type Poll = { is: "pending"; line: string } | { is: "taken" } | { is: "lapsed" } | { is: "refused"; line: string } | { is: "silent" } | { is: "unasked" };

function pollOf(error: unknown): Poll {
  const refusal = refusalOf(error);
  if (refusal === null) return mayHaveAsked(error) ? { is: "silent" } : { is: "unasked" };
  const { status, code, reason } = refusal;
  if (status === 403 && code === "device_pending") return { is: "pending", line: reason };
  if (status === 410 && code === "resync") return { is: "taken" };
  if ((status === 401 && code === "unknown_key") || (status === 403 && code === "device_revoked")) return { is: "lapsed" };
  return { is: "refused", line: reason };
}

export class PairingFlow {
  // Where the pairing is. A listener is told each step as it is taken.
  readonly step: Cell<PairingStep> = new Cell<PairingStep>({ name: "idle" });

  readonly #db: IDBDatabase;
  readonly #keys: KeyStore;
  readonly #locks: LockPort;
  readonly #origin: string;
  readonly #bundle: string;
  readonly #fn: Functions;
  // This flow among the browser's: what the pending record it holds names as its flow.
  readonly #id: string = newUuid();
  // The one-time code that waits for its tap; null once an attempt has taken it, or it is forgotten.
  #code: string | null = null;
  // What the flow is about now; null while nothing is in flight.
  #turn: Turn | null = null;
  // Settles once every turn of this flow that has ended has left: its
  // pending key dropped and its lock, or its request for one, let go.
  #leaving: Promise<void> = Promise.resolve();

  constructor(deps: PairingDeps) {
    this.#db = deps.db;
    this.#keys = deps.keys;
    this.#locks = deps.locks;
    this.#origin = deps.origin;
    this.#bundle = deps.bundle;
    this.#fn = detached(deps);
  }

  // Takes a pairing code, from the page's fragment or from pasted text.
  // Nothing is sent: the step becomes `ready`, and waits for the tap.
  //
  // While `posting`, and once hera has taken the device, the offer is
  // ignored. So is the link of the flow's own wait, opened or pasted again:
  // the wait goes on. Any other code offered while `confirm` replaces the
  // wait: the poll stops, the pending key the wait held is dropped, the lock
  // is let go, and the step is `ready` for the new code.
  //
  // While another tab or window of the browser is pairing, the offer touches
  // nothing, and the step is `failed` with the line that says so. Whether one
  // is, is asked only once this flow's own turns have left: the lock that a
  // turn of this flow still holds on its way out, or has asked for and not
  // yet been given, is no other window's.
  async offer(code: string): Promise<void> {
    let link: string | null;
    try {
      link = await linkOf(code);
    } catch {
      // A browser that cannot hash knows no link again, and makes no key either.
      link = null;
    }
    const step = this.step.get().name;
    if (step === "posting" || this.#turn?.committing === true) return;
    const before = this.#turn;
    if (before !== null && before.own !== null && link !== null && before.link === link) return;
    const turn = this.#take();
    this.#code = code;
    if (before !== null) void this.#leave(before);
    await this.#leaving;
    if (!this.#isCurrent(turn)) return;
    const free = await this.#pairingIsFree();
    if (!this.#isCurrent(turn)) return;
    if (!free) {
      this.#turn = null;
      this.#code = null;
      this.#show({ name: "failed", line: pairingInAnotherWindow });
      return;
    }
    let replacing: boolean;
    try {
      replacing = (await this.#keys.active()) !== null;
    } catch {
      // Whether a key would be replaced cannot be read, and John is not asked to pair on a guess.
      await this.#fail(turn, pairingKeysUnusable);
      return;
    }
    if (this.#turn !== turn) return;
    this.#turn = null;
    this.#show({ name: "ready", replacing });
  }

  // Takes pasted text: a bare code, or the page's own pairing link, is
  // offered as a code from the fragment is. Any other text is
  // `Not a pairing link.` while no attempt runs, and leaves an attempt that
  // runs as it is: one that is posted, and one that holds a pending key,
  // whether its code is shown or hera is asked a last time at an open.
  async paste(text: string): Promise<void> {
    const code = codeFromPaste(text, this.#origin);
    if (code !== null) {
      await this.offer(code);
      return;
    }
    const before = this.#turn;
    if (this.step.get().name === "posting" || (before !== null && before.own !== null)) return;
    before?.stop.abort();
    this.#turn = null;
    this.#code = null;
    this.#show({ name: "failed", line: notAPairingLink });
    if (before !== null) await this.#leave(before);
  }

  // Asks the browser for persistent storage, and waits for no answer: a
  // browser that puts the question to its user (Firefox) answers when he
  // does, which may be never, and the pairing goes on meanwhile. Whatever it
  // answers or rejects with, and whatever the asking throws, the pairing is
  // the same; Settings says which holds.
  #askToPersist(): void {
    try {
      void this.#fn.persist().catch(() => undefined);
    } catch {
      // The pairing goes on.
    }
  }

  // The tap, from `ready` only: asks for the lock `pairing` and for
  // persistent storage, whose answer it does not wait for, makes the key and
  // stages it as the pending one, posts the pairing, and checks hera's
  // comparison code against the page's own. It resolves when the wait has
  // begun, in `confirm`, or the attempt has failed; the wait goes on by
  // itself. Where another tab or window holds the lock, the attempt ends at
  // once with the line that says so: no key is made and nothing is sent.
  async pair(): Promise<void> {
    const code = this.#code;
    if (this.step.get().name !== "ready" || code === null) return;
    const turn = this.#take();
    this.#code = null;
    this.#show({ name: "posting" });
    // The browser's one pairing is this flow's from the tap, if it is no other's.
    const locking = this.#acquire();
    turn.lock = locking;
    // Asked within the tap, which is the user's gesture (5.4), and not waited for.
    this.#askToPersist();
    const release = await locking;
    if (!this.#isCurrent(turn)) {
      // The turn ended before the lock was its own: nothing else lets it go.
      await release?.();
      return;
    }
    if (release === null) {
      await this.#fail(turn, pairingInAnotherWindow);
      return;
    }
    let key: NewKey;
    let own: string;
    let mine: PendingRef;
    try {
      key = await this.#fn.generateKey();
      own = await comparisonCode(code, key.point, this.#origin);
      turn.link = await linkOf(code);
      if (this.#turn !== turn) return;
      // Held from before the write is asked for, so that whatever ends the turn meanwhile drops the key after it.
      mine = { point: key.point, flow: this.#id };
      turn.own = mine;
      await this.#keys.stage(key, this.#id);
    } catch {
      await this.#fail(turn, pairingKeysUnusable);
      return;
    }
    if (this.#turn !== turn) return;
    const identity: Identity = { deviceId: null, privateKey: key.privateKey, point: key.point };
    const postedAt = this.#fn.now();
    let deviceId: string;
    let heras: string;
    try {
      const request = pair({ code, sigKey: key.point, origin: this.#origin, bundle: this.#bundle });
      const accepted = await this.#fn.clientFor(identity).call(request, turn.stop.signal);
      deviceId = accepted.device_id;
      heras = accepted.comparison_code;
    } catch (error) {
      await this.#fail(turn, lineForPost(error));
      return;
    }
    if (this.#turn !== turn) return;
    if (heras !== own) {
      // Another key was enrolled under this code, or the page is served under another name than hera knows.
      await this.#fail(turn, pairingCodesDiffer);
      return;
    }
    try {
      await this.#keys.accepted(mine, deviceId, postedAt, own, turn.link);
    } catch {
      // A pending key without its device id could never be committed, and one that is another flow's is not this attempt's.
      await this.#fail(turn, pairingKeysUnusable);
      return;
    }
    if (this.#turn !== turn) return;
    this.#show({ name: "confirm", code: groupCode(own), line: null });
    void this.#wait(turn, { ...identity, deviceId }, deviceId, postedAt);
  }

  // At each open of the page: takes up a wait that a reload interrupted, and
  // holds its pending record, and the lock, from then on. A pending key that
  // hera named less than 600 s ago resumes its wait, in `confirm` with the
  // code it kept. For one named longer ago hera is asked, the code not
  // shown again: a device hera took meanwhile is committed, and any other
  // answer of hera's drops the key, with the lapse's line (#wait). That last
  // look goes on after this has resolved. A key hera never named is dropped,
  // and the step stays as it was.
  //
  // A pending key whose lock another tab or window holds is that tab's
  // pairing, on its way: this open touches nothing. That tab may be closed
  // before hera answers, and its wait left with no page to ask. So the page
  // calls this again each time it is shown, and it runs from the step that
  // says a pairing is under way in another window as it does from `idle`:
  // once the lock is free, the wait is taken up here. The line of another
  // window is then true no more, and gives way: to the code, or past the
  // lapse to `idle`, as a reload would show it. It gives way to `idle` too
  // where the look finds no wait to take up and no window pairing: the lock
  // was this flow's for the asking, shared where no record is kept and
  // exclusive where one is, so the line is proved false. While the lock is
  // another's the line stands. From any other step, and while anything is in
  // flight, it does nothing.
  //
  // A wait this flow let go of while its page was hidden (#park) is taken up
  // here as any other, at the next show. The lock that wait still holds on
  // its way out is no other window's, so the look begins once this flow's
  // own turns have left.
  async resume(): Promise<void> {
    const from = this.step.get();
    const elsewhere = from.name === "failed" && from.line === pairingInAnotherWindow;
    if ((from.name !== "idle" && !elsewhere) || this.#turn !== null) return;
    const turn = this.#take();
    await this.#leaving;
    if (!this.#isCurrent(turn)) return;
    const kept = await this.#readPending();
    if (!this.#isCurrent(turn)) return;
    if (kept === null) {
      // No wait to take up. Whether a window is pairing all the same is asked as an offer asks it.
      const free = elsewhere && (await this.#pairingIsFree());
      if (!this.#isCurrent(turn)) return;
      this.#turn = null;
      if (free) this.#show({ name: "idle" });
      return;
    }
    const locking = this.#acquire();
    turn.lock = locking;
    const release = await locking;
    if (!this.#isCurrent(turn)) {
      await release?.();
      return;
    }
    if (release === null) {
      this.#turn = null;
      return;
    }
    // Read again, the lock held: the flow that had it may have ended meanwhile, and taken its record with it.
    const pending = await this.#readPending();
    // Whatever took the turn's place meanwhile let go of what the turn held then, and no more.
    if (!this.#isCurrent(turn)) {
      await this.#leave(turn);
      return;
    }
    if (pending === null) {
      this.#turn = null;
      // The lock is this flow's and nothing waits: no window is pairing.
      if (elsewhere) this.#show({ name: "idle" });
      await this.#leave(turn);
      return;
    }
    const { deviceId, postedAt, code } = pending;
    // The record as it was read, which is what this open takes up or drops: one written since is not it.
    const read: PendingRef = { point: pending.point, flow: pending.flow };
    if (deviceId === null || postedAt === null || code === null) {
      this.#turn = null;
      if (elsewhere) this.#show({ name: "idle" });
      await this.#drop(read);
      await this.#leave(turn);
      return;
    }
    const mine: PendingRef = { point: pending.point, flow: this.#id };
    let taken: boolean;
    try {
      taken = await this.#keys.adopt(read, this.#id);
    } catch {
      taken = false;
    }
    // Whatever took the turn's place meanwhile dropped nothing: the record stays for the next open.
    if (!this.#isCurrent(turn)) {
      await this.#leave(turn);
      return;
    }
    if (!taken) {
      // The record changed under the open, or could not be written: it is not this flow's.
      this.#turn = null;
      if (elsewhere) this.#show({ name: "idle" });
      await this.#leave(turn);
      return;
    }
    turn.own = mine;
    turn.link = pending.link;
    // Past the lapse the wait is its last look alone, and the code is not shown for it.
    if (this.#fn.now() - postedAt < PENDING_MS) this.#show({ name: "confirm", code: groupCode(code), line: null });
    else if (elsewhere) this.#show({ name: "idle" });
    void this.#wait(turn, { deviceId, privateKey: pending.privateKey, point: pending.point }, deviceId, postedAt);
  }

  // Ends whatever is in flight: the wait stops, the pending key it held is
  // dropped, the lock is let go, the code is forgotten, and the step is
  // `idle`. Once hera has taken the device it does nothing: the commit is
  // never given up.
  async cancel(): Promise<void> {
    if (this.#turn?.committing === true) return;
    const before = this.#turn;
    before?.stop.abort();
    this.#turn = null;
    this.#code = null;
    this.#show({ name: "idle" });
    if (before !== null) await this.#leave(before);
  }

  // Asks at once, as when the page comes back to the front: the wait between
  // two polls ends now. Past the lapse a wait looks first at whether its page
  // is shown: it asks if it is, and lets itself go if it is not (#park).
  wake(): void {
    this.#turn?.wake?.();
  }

  // Takes the step `next`, and tells its listeners. What a listener throws
  // goes nowhere: the step is taken all the same (observe.ts), every listener
  // was told, and whatever the flow does after the step is still done, the
  // leaving of a turn above all, since a lock that is not let go holds back
  // every later pairing of the browser.
  #show(next: PairingStep): void {
    try {
      this.step.set(next);
    } catch {
      // A screen's own error is the screen's.
    }
  }

  // Whether `turn` is still what the flow is about.
  #isCurrent(turn: Turn): boolean {
    return this.#turn === turn;
  }

  // A new turn in place of the one before it, which is ended.
  #take(): Turn {
    this.#turn?.stop.abort();
    const turn: Turn = { stop: new AbortController(), committing: false, wake: null, own: null, link: null, lock: null };
    this.#turn = turn;
    return turn;
  }

  // Ends `turn` unpaired with `line`, unless it is the flow's no more: the
  // step first, then the pending key it may hold.
  async #fail(turn: Turn, line: string): Promise<void> {
    if (this.#turn !== turn) return;
    this.#turn = null;
    this.#code = null;
    this.#show({ name: "failed", line });
    await this.#leave(turn);
  }

  // Ends `turn` with its key kept, unless it is the flow's no more: the wait
  // of a page that is hidden past the lapse, which hera has not answered. The
  // pending record stays as it is, held by no turn; the lock is let go, so
  // that the browser's other tabs are not held back by a page no one looks
  // at; and the step is `idle`, the code shown no more, as a reload past the
  // lapse would have it. The resume of the next show takes the wait up and
  // asks. The leaving is begun before the step is told, so that a look made
  // at once waits for it (#leaving).
  async #park(turn: Turn): Promise<void> {
    if (this.#turn !== turn) return;
    this.#turn = null;
    turn.own = null;
    const left = this.#leave(turn);
    if (this.step.get().name !== "idle") this.#show({ name: "idle" });
    await left;
  }

  // What a turn that ended leaves behind: the pending key it held is dropped,
  // and then the lock is let go, so that the browser's next pairing finds
  // neither. A lock the turn has asked for and not yet been given is waited
  // for, and let go as soon as it is given. It resolves once the lock is
  // free, and never rejects; and the flow's next offer waits for it (#leaving).
  #leave(turn: Turn): Promise<void> {
    const left = this.#left(turn);
    this.#leaving = Promise.all([this.#leaving, left]).then(() => undefined);
    return left;
  }

  async #left(turn: Turn): Promise<void> {
    const own = turn.own;
    turn.own = null;
    if (own !== null) await this.#drop(own);
    const lock = turn.lock;
    turn.lock = null;
    if (lock !== null) await (await lock)?.();
  }

  // The pending record, or null: none is kept, or the store cannot be read.
  async #readPending(): Promise<PendingKey | null> {
    try {
      return await this.#keys.pending();
    } catch {
      return null;
    }
  }

  // Asks for the lock `pairing`, exclusively and without waiting (7.8). It
  // resolves with the way to let the lock go, which itself resolves once the
  // lock is free again; or with null where another tab or window of the
  // browser holds it, and where the browser will not say, since a pairing
  // that cannot know it is the only one is not begun.
  #acquire(): Promise<Release | null> {
    return new Promise((resolve) => {
      let letGo: () => void = () => {};
      const kept = new Promise<void>((done) => {
        letGo = done;
      });
      let asked: Promise<void>;
      try {
        asked = this.#locks.request(LOCK_PAIRING, { mode: "exclusive", ifAvailable: true }, async (granted) => {
          if (!granted) {
            resolve(null);
            return;
          }
          resolve(async () => {
            letGo();
            // The request settles once the lock has been let go.
            await asked.catch(() => undefined);
          });
          await kept;
        });
      } catch {
        resolve(null);
        return;
      }
      // A request that settles without having called back granted nothing; once it has, this changes nothing.
      asked.then(() => resolve(null), () => resolve(null));
    });
  }

  // Whether no tab or window of the browser is pairing now: the lock is
  // asked for, shared and without waiting, and let go at once. A pairing
  // holds it exclusively, which refuses this; another tab that asks the same
  // at the same moment holds it shared, beside this one, and is not read as
  // a pairing. A flow asks this only once its own turns have left (#leaving).
  async #pairingIsFree(): Promise<boolean> {
    try {
      return await this.#locks.request(LOCK_PAIRING, { mode: "shared", ifAvailable: true }, async (granted) => granted);
    } catch {
      return false;
    }
  }

  // Deletes the pending record `ref` means, where the store still holds that one.
  async #drop(ref: PendingRef): Promise<void> {
    try {
      await this.#keys.dropPending(ref);
    } catch {
      // A key that could not be dropped is met again at the next open, by resume, or gives way to the next key staged.
    }
  }

  // Step 4: asks hera whether it has taken the device, at once and then
  // every POLL_MS after the last answer, until hera's proof, a refusal that
  // ends the attempt, or 600 s after the POST by the page's clock. A poll no
  // one answers changes nothing and is made again, so that a blip of the
  // network neither ends the wait nor drops a key hera may be taking. The
  // 600 s are looked at between two polls: one on its way at that moment is
  // heard out first, and hera's proof in it still counts.
  //
  // The lapse asks hera. The page's 600 s may have passed while it was
  // suspended or discarded, its timers standing still, and hera may have
  // taken the device meanwhile; hera drops only a device still pending. So a
  // poll made at or after the 600 s drops the key only on an answer of
  // hera's: its proof commits the key; a device still pending, one hera no
  // longer knows or has revoked, and any other refusal of hera's drop it,
  // with the lapse's line. No answer is silence then as before: the fetch
  // failed, the call timed out, or what answered was not hera. A phone that
  // wakes long after the tap often has no network for its first request. So
  // the key is kept and the poll is made again, every POLL_MS for as long as
  // the page is shown, and the first answer of hera's is decisive. A page
  // that is hidden asks no more, sets no timer and holds no lock: the turn
  // ends there with its key kept (#park), and the resume of the next show
  // takes the wait up again.
  //
  // A poll that was never sent is no silence (mayHaveAsked): hera can answer
  // nothing, however often the page tries. Past the lapse one such try ends
  // the wait with the keys' line, and drops the key and the lock.
  async #wait(turn: Turn, identity: Identity, deviceId: string, postedAt: number): Promise<void> {
    // Nothing of the log is wanted, only whether hera answers the device.
    const poll = sync({ after: 0, limit: 1, auditAfter: 0, build: this.#bundle });
    // When hera drops the pending device, by the page's clock.
    const lapsesAt = postedAt + PENDING_MS;
    while (this.#turn === turn) {
      const lapsed = this.#fn.now() >= lapsesAt;
      let answer: Poll;
      try {
        await this.#fn.clientFor(identity).call(poll, turn.stop.signal);
        answer = { is: "taken" };
      } catch (error) {
        answer = pollOf(error);
      }
      if (this.#turn !== turn) return;
      if (lapsed && answer.is === "unasked") {
        // Nothing was asked, and nothing will be: the key that cannot ask goes, as a POST's does (lineForPost).
        await this.#fail(turn, pairingKeysUnusable);
        return;
      }
      if (lapsed && answer.is !== "taken" && answer.is !== "silent") {
        await this.#fail(turn, pairingLapsed);
        return;
      }
      switch (answer.is) {
        case "taken":
          await this.#commit(turn, deviceId);
          return;
        case "lapsed":
          await this.#fail(turn, pairingLapsed);
          return;
        case "refused":
          // hera's fault, or anything else it refuses for, is not its word that the device is active.
          await this.#fail(turn, answer.line);
          return;
        case "pending": {
          const step = this.step.get();
          if (step.name === "confirm" && step.line !== answer.line) this.#show({ ...step, line: answer.line });
          break;
        }
        case "silent":
        case "unasked":
          break;
      }
      if (lapsed) {
        // Past the lapse, and nothing known: asked again while the page is shown, and let go once it is hidden.
        if (this.#fn.shown()) await this.#nap(turn, POLL_MS, turn.stop.signal);
        if (this.#turn === turn && !this.#fn.shown()) {
          await this.#park(turn);
          return;
        }
      } else {
        // Never past the moment the pairing lapses.
        await this.#nap(turn, Math.min(POLL_MS, lapsesAt - this.#fn.now()), turn.stop.signal);
      }
    }
  }

  // Step 5: hera has taken `deviceId`. From here nothing ends the turn.
  // beforeCommit is awaited, then the pending key of that device is made the
  // active one and the other stores are emptied, in one transaction; while
  // either rejects it is tried again every POLL_MS, and never given up, since
  // hera holds the key. Until the commit resolves the active key is whatever
  // it was.
  //
  // A commit that was made says what it found. The key is the active one,
  // by this commit or by another tab's that waited on the same key: the step
  // is `paired`. Or the store holds no key of the device, the pending record
  // being gone or another attempt's: no later try could find one, so the
  // attempt ends with the keys' line, and the app is told that nothing changed.
  async #commit(turn: Turn, deviceId: string): Promise<void> {
    turn.committing = true;
    const found = await this.#committed(turn, deviceId);
    this.#turn = null;
    if (found === "other") {
      this.#code = null;
      this.#show({ name: "failed", line: pairingKeysUnusable });
      // A record that is still the turn's is not the device's, and goes; another attempt's stays.
      await this.#leave(turn);
      try {
        await this.#fn.onUncommitted();
      } catch {
        // The attempt is over whatever the app could not do after it.
      }
      return;
    }
    turn.own = null;
    this.#show({ name: "paired" });
    // The pairing is made: the lock is free for the browser's next.
    await this.#leave(turn);
    try {
      await this.#fn.onPaired(deviceId);
    } catch {
      // The pairing stands whatever the app could not do after it.
    }
  }

  // What the commit for `deviceId` found, once one was made.
  async #committed(turn: Turn, deviceId: string): Promise<Commit> {
    let prepared = false;
    for (;;) {
      try {
        if (!prepared) await this.#fn.beforeCommit();
        prepared = true;
        return await commitPairing(this.#db, deviceId);
      } catch {
        // Only wake() cuts this wait short: the end of a turn does not reach a commit.
        await this.#nap(turn, POLL_MS, null);
      }
    }
  }

  // Waits `ms`, or until wake(), or until `until` aborts, whichever is first.
  async #nap(turn: Turn, ms: number, until: AbortSignal | null): Promise<void> {
    if (until?.aborted === true) return;
    const napping = new AbortController();
    const end = (): void => napping.abort();
    until?.addEventListener("abort", end, { once: true });
    turn.wake = end;
    try {
      await this.#fn.sleep(Math.max(0, ms), napping.signal);
    } catch {
      // Cut short, by wake() or by the turn's end: whoever waited looks again.
    } finally {
      turn.wake = null;
      until?.removeEventListener("abort", end);
    }
  }
}
