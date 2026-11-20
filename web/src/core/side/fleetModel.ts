// The fleet as the dashboard holds it (S10; C2.4, C3.7, C1.6): the snapshot
// of `GET /v1/fleet`, and when it is read again. FleetModel of
// Side/FleetModel.swift, carried: what is held, what is shown, when the
// snapshot is read, and `forget()`.
//
// The snapshot is read only while a fleet view is shown: when one opens, on a
// return to the front, on reconnection, on a `fleet` frame whose revision is
// not the held snapshot's, and every 30 s counted from the last read's
// start, so that the ages and the grey stay true on a quiet fleet. While
// none is shown nothing of a frame is kept or acted on.
//
// The fleet serves every title whole, a Positron session's included, the
// on-screen read every session's said line and doing text, and the details a
// last response, the members, the decisions and a digest. So all of it lives
// in this model, in memory, and nowhere else: the model is handed no
// database, and `forget()` drops it whole at every purge of Positron text
// (C1.6, S13.13). A reply is kept only in the epoch its read began in.
//
// What a failed call means is read in one place, the answer flow's `call`,
// which this model is handed: it takes no client and catches no error of
// one. For a read:
// - accepted: hera's answer, kept.
// - refused, hera's own refusal: its `error.reason` as it stands.
// - refused by something between the page and hera, lost, or answered in a
//   form this build cannot read: the connection's line, `offlineLine()`.
// - unsent, or dropped because the pairing ended: nothing is kept, no line
//   is shown, and no read follows it.
import type { AnswerFlow } from "../item/answerFlow";
import { fleet } from "../net/endpoints";
import { Cell } from "../observe";
import type { FleetFrame } from "../wire/events";
import type { Conductor, FleetHost, FleetSession, FleetSnapshot, FleetTopic, SessionDetail, SessionRead, StewardDetail, StewardDigest } from "../wire/fleet";
import { isHerasOwn } from "../wire/refusal";
import { parseWireTime } from "../wire/time";
import type { FleetClock } from "./clock";
import { sessionRow } from "./rows";
import type { FleetRow } from "./rows";
import { shownKey } from "./shown";
import type { FleetShown } from "./shown";

// How long after the last read's start a tick reads the snapshot again (C2.4).
const SNAPSHOT_EVERY_MS = 30_000;

// What the model is handed.
// - call: the answer flow's `call`, through which every read goes.
// - now: the device's clock, in milliseconds.
// - offlineLine: the connection's line (C11.7), for a call that got no
//   answer that could be read.
// - mayRead: whether the page may show Positron text now. No read begins
//   while it says no.
// - onFault: handed what a listener of `state` throws, so that no listener
//   stops a read's keeping, the clock's move or a purge.
export interface FleetDeps {
  call: AnswerFlow["call"];
  now: () => number;
  offlineLine: () => string;
  mayRead: () => boolean;
  onFault?: (error: unknown) => void;
}

// A steward's DIGEST.md as John last asked for it: on its way, its text,
// absent on hera, or why its read failed.
export type DigestState = { type: "loading" } | { type: "text"; digest: StewardDigest } | { type: "absent" } | { type: "failed"; line: string };

// What the model holds. A state is set whole, once for each change, and one
// that was read stays what it was: its maps are replaced, never changed in
// place.
export interface FleetState {
  // The snapshot as last read; null before the first read and after a purge. A read that fails leaves it as it was.
  snapshot: FleetSnapshot | null;
  // The device's clock when `snapshot` was read; null when `snapshot` is.
  readAtMs: number | null;
  // Each row's said and doing lines as the on-screen read last served them, by the session's id.
  reads: ReadonlyMap<string, SessionRead>;
  // The `at` of the on-screen read that served each of `reads`.
  readsAt: ReadonlyMap<string, string>;
  // Why the snapshot's last read failed, and that read's alone: hera's
  // `error.reason` as it stands, or the connection's line. Null after a read
  // that was kept. No ask for the rows' lines, no detail's read and no chat's
  // opening sets it.
  line: string | null;
  // Each session's detail as last read, by the session's id.
  sessionDetails: ReadonlyMap<string, SessionDetail>;
  // Each steward's detail as last read, by the steward's name.
  stewardDetails: ReadonlyMap<string, StewardDetail>;
  // Each steward's DIGEST.md as John last asked for it, by the steward's name.
  digests: ReadonlyMap<string, DigestState>;
  // Why a detail's last read failed, by the detail's shownKey.
  detailLines: ReadonlyMap<string, string>;
  // Counts the purges (`forget()`). A reply is kept only while this is what it was when its read began.
  epoch: number;
  // Counts the moves of the clock (`clockMoved()`), so that a view that reads it is drawn again as the clock moves.
  ticks: number;
}

// A model that holds nothing, in the epoch `epoch` and after `ticks` moves of the clock.
function nothingHeld(epoch: number, ticks: number): FleetState {
  return { snapshot: null, readAtMs: null, reads: new Map(), readsAt: new Map(), line: null, sessionDetails: new Map(), stewardDetails: new Map(),
    digests: new Map(), detailLines: new Map(), epoch, ticks };
}

export class FleetModel {
  // What is held. Only this model sets it.
  readonly state: Cell<FleetState> = new Cell(nothingHeld(0, 0));

  readonly #deps: FleetDeps;
  // How many views show each screen, by its shownKey: two views may show the same one.
  readonly #shown = new Map<string, number>();
  // The read on its way, with the read `#again` asks to follow it; null when none is.
  #reading: Promise<void> | null = null;
  // A read was asked for while one was on its way: one more follows it.
  #again = false;
  // The device's clock when the last read began; null before the first one and after a purge.
  #lastReadBeganMs: number | null = null;

  constructor(deps: FleetDeps) {
    this.#deps = deps;
  }

  // Sets the state. What a listener throws is handed to `onFault`: the state
  // is set all the same, and whoever changed it goes on.
  #set(next: FleetState): void {
    try {
      this.state.set(next);
    } catch (error) {
      this.#deps.onFault?.(error);
    }
  }

  // What is held.

  // Nothing of the fleet is in memory: no snapshot, no line of a row, no detail, no digest and no detail's line.
  get isEmpty(): boolean {
    const held = this.state.get();
    return held.snapshot === null && held.reads.size === 0 && held.readsAt.size === 0 && held.sessionDetails.size === 0 && held.stewardDetails.size === 0
      && held.digests.size === 0 && held.detailLines.size === 0;
  }

  // The session `id` as the snapshot lists it; null for one it does not list.
  session(id: string): FleetSession | null {
    return this.state.get().snapshot?.sessions.find((session) => session.id === id) ?? null;
  }

  // The host named `name` as the snapshot lists it; null for a host it does not list.
  host(name: string): FleetHost | null {
    return this.state.get().snapshot?.hosts.find((host) => host.host === name) ?? null;
  }

  // The conductor named `name` as the snapshot lists it; null for one it does not list.
  conductor(name: string): Conductor | null {
    return this.state.get().snapshot?.conductors.find((conductor) => conductor.name === name) ?? null;
  }

  // The topic of `channel`, given without its `+`, as the snapshot lists it; null for one it does not list.
  topic(channel: string): FleetTopic | null {
    return this.state.get().snapshot?.topics.find((topic) => topic.channel === channel) ?? null;
  }

  // The two clocks an age of the held snapshot is counted on, at `nowMs` by
  // the device's clock; null without a snapshot.
  clock(nowMs: number): FleetClock | null {
    const { snapshot, readAtMs } = this.state.get();
    if (snapshot === null || readAtMs === null) return null;
    // A decoded snapshot's `at` is a wire time; one that named no moment would have no clock to count on.
    const atMs = parseWireTime(snapshot.at);
    return atMs === null ? null : { atMs, readAtMs, nowMs };
  }

  // The row of `session`, one the snapshot lists, as the Fleet's list draws
  // it, at `nowMs` by the device's clock; null while no snapshot is held to
  // count its age from. Its last line is the on-screen read's alone, `reads`
  // with `readsAt`: a session's detail that the model holds gives the row
  // nothing.
  fleetRow(session: FleetSession, nowMs: number, timeZone: string): FleetRow | null {
    const clock = this.clock(nowMs);
    if (clock === null) return null;
    const { reads, readsAt } = this.state.get();
    return sessionRow({ session, host: this.host(session.host), read: reads.get(session.id) ?? null, readAt: readsAt.get(session.id) ?? null, clock, timeZone });
  }

  // What is shown.

  // A fleet view is shown.
  get showing(): boolean {
    return this.#shown.size > 0;
  }

  // Whether a view shows `what`.
  isShown(what: FleetShown): boolean {
    return this.#shown.has(shownKey(what));
  }

  // A view that shows `what` has opened: it is counted, and the snapshot is read (C2.4).
  async show(what: FleetShown): Promise<void> {
    const key = shownKey(what);
    this.#shown.set(key, (this.#shown.get(key) ?? 0) + 1);
    await this.#readSnapshot();
  }

  // A view that showed `what` has gone. What is held stays; it is read again
  // only while another view is shown. A view that goes twice takes no
  // other's place.
  hide(what: FleetShown): void {
    const key = shownKey(what), count = this.#shown.get(key);
    if (count === undefined) return;
    if (count > 1) this.#shown.set(key, count - 1);
    else this.#shown.delete(key);
  }

  // When the snapshot is read.

  // Reads the snapshot, shown or not, and returns once it has been read.
  // There are never two reads at once: a call while one is on its way waits
  // for it and for one more after it, since what the first brings may be
  // older than what the caller asked for. No read begins while `mayRead()`
  // says no.
  async refresh(): Promise<void> {
    await this.#readSnapshot();
  }

  // The stream brought a `fleet` frame: while a fleet view is shown, the
  // snapshot is read when the frame's revision is not the held snapshot's. A
  // lower one counts too, since a restart of the gateway begins the count
  // again (C2.4). Nothing of the frame is kept.
  async frame(frame: FleetFrame): Promise<void> {
    if (!this.showing || frame.fleet_rev === this.state.get().snapshot?.fleet_rev) return;
    await this.refresh();
  }

  // The page returned to the front: the snapshot is read while a fleet view is shown.
  async cameToFront(): Promise<void> {
    if (this.showing) await this.refresh();
  }

  // The connection came back: the snapshot is read while a fleet view is shown.
  async reconnected(): Promise<void> {
    if (this.showing) await this.refresh();
  }

  // The clock moved: the views that read `ticks` are drawn again, with the
  // ages and the grey the device's clock gives now (C3.7). It reads nothing
  // and waits for nothing, so it is called every second whatever read is on
  // its way: while hera does not answer, the ages go on, and every value
  // greys once the snapshot was read more than 90 s ago.
  clockMoved(): void {
    const held = this.state.get();
    this.#set({ ...held, ticks: held.ticks + 1 });
  }

  // What is due at `nowMs` is read: while a fleet view is shown, the
  // snapshot once 30 s have passed since the last read began, whatever the
  // frames, so that a quiet fleet neither freezes nor greys (C3.7). It
  // returns once that read has ended.
  async readDue(nowMs: number): Promise<void> {
    if (this.showing && this.#snapshotIsDue(nowMs)) await this.refresh();
  }

  // Whether a tick at `nowMs` reads the snapshot: no read has begun since
  // the last purge, or 30 s have passed since the last one began, or the
  // clock was set back behind it, so that no read waits for the clock to
  // catch up with where it was.
  #snapshotIsDue(nowMs: number): boolean {
    if (this.#lastReadBeganMs === null) return true;
    const since = nowMs - this.#lastReadBeganMs;
    return since < 0 || since >= SNAPSHOT_EVERY_MS;
  }

  // Drops everything held, at once and with nothing awaited: the snapshot,
  // its time, the rows' lines and their times, the details, the digests, the
  // line and the details' lines, and the time of the last read, so that the
  // next tick reads again. The session calls it at every purge of Positron
  // text (C1.6, S13.13). The views that are shown stay counted, and a read
  // that is on its way keeps nothing when it arrives.
  //
  // The model's own fields go first and the state is set after them, guarded:
  // a listener that throws stops nothing of it.
  forget(): void {
    this.#lastReadBeganMs = null;
    const held = this.state.get();
    this.#set(nothingHeld(held.epoch + 1, held.ticks));
  }

  // The read.

  // The snapshot's read, as `refresh()` describes it.
  async #readSnapshot(): Promise<void> {
    if (this.#reading !== null) {
      this.#again = true;
      await this.#reading;
      return;
    }
    if (!this.#deps.mayRead()) return;
    const reading = this.#readUntilNoneIsAsked();
    this.#reading = reading;
    await reading;
  }

  // Reads the snapshot, and again for as long as a read was asked for while
  // one was on its way, the last read said to go on, and `mayRead()` allows.
  // It never rejects, whatever a dep throws: the fault is handed on, and the
  // next call finds no read on its way.
  async #readUntilNoneIsAsked(): Promise<void> {
    try {
      let goOn: boolean;
      do {
        this.#again = false;
        goOn = await this.#read();
      } while (this.#again && goOn && this.#deps.mayRead());
    } catch (error) {
      this.#deps.onFault?.(error);
    } finally {
      this.#again = false;
      this.#reading = null;
    }
  }

  // One `GET /v1/fleet`, read as the head of this file has it. Its reply is
  // kept only in the epoch the read began in: after a purge it changes
  // nothing. A read that fails leaves the snapshot and its time as they
  // were. It answers whether another read may follow it: none does after a
  // call that was never sent, or once the pairing has ended.
  async #read(): Promise<boolean> {
    const began = this.state.get().epoch;
    this.#lastReadBeganMs = this.#deps.now();
    const reply = await this.#deps.call(() => fleet());
    if (reply.type === "unsent" || reply.type === "dropped") return false;
    const held = this.state.get();
    if (held.epoch !== began) return true;
    if (reply.type === "accepted") this.#set({ ...held, snapshot: reply.value, readAtMs: this.#deps.now(), line: null });
    else if (reply.type === "refused" && isHerasOwn(reply.refusal)) this.#set({ ...held, line: reply.refusal.error.reason });
    else this.#set({ ...held, line: this.#deps.offlineLine() });
    return true;
  }
}
