// The fleet as the dashboard holds it (S10; C2.4, C3.7, C1.6): the snapshot
// of `GET /v1/fleet`, and when it is read again; the said and doing lines of
// the rows on screen, which `GET /v1/sessions?ids=` serves, and when they are
// asked for; and a session's and a steward's detail, with a steward's
// DIGEST.md on John's word. FleetModel of Side/FleetModel.swift and its
// details of Side/FleetDetails.swift, carried: what is held, what is shown,
// when the snapshot is read, the on-screen read, the details, the chat a row
// opens, and `forget()`.
//
// The snapshot is read only while a fleet view is shown: when one opens, on a
// return to the front, on reconnection and once more 5 s after it, on a
// `fleet` frame whose revision is not the held snapshot's, and every 30 s
// counted from the last read's start, so that the ages and the grey stay
// true on a quiet fleet. While none is shown nothing of a frame is kept or
// acted on.
//
// The rows' lines are asked for only while the Fleet itself is shown and a
// snapshot is held: when the set of rows on screen changes, or a read of the
// snapshot changes one of them, at most once every 2 s, again 30 s after the
// last ask, and 10 s after one that was not served failed (FleetVisible of
// visible.ts, which holds the pace).
//
// A session's detail (`GET /v1/sessions/{session_id}`: its row, its said and
// doing lines and its whole last response) and a steward's
// (`GET /v1/stewards/{name}`: its Conductor, its members and its newest
// decisions) are read when their view opens, once the snapshot's read has
// ended; again every 30 s while they are shown; when a read of the snapshot
// changes the session's row; and a session's that came back with nothing read
// of its last response, 5 s after that reply, three times in one showing
// (FleetDetailPace of detailPace.ts, which holds the pace). A steward's
// DIGEST.md is read only when John asks for it, and once more when hera
// refused that ask with a 429.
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
//
// A detail's read that fails keeps what is held, and says why on that
// detail's own line, `detailLines`, never on the Fleet's `line`:
// - accepted: the detail, kept, and its line taken away. A session's detail
//   is kept only where it is of the session asked for (its `session.id`,
//   C3.7): one that names another is no answer that could be read, and
//   nothing of it is kept under either id.
// - refused by hera with a 429: no line, and one that stood goes; with a wait
//   named, no read of that detail begins before the wait is over, and the
//   detail is read when it ends.
// - any other refusal of hera's: its `error.reason` as it stands,
//   `Session not listed.` and `No such steward.` among them.
// - refused by something between the page and hera, lost, answered in a
//   form this build cannot read, or answered for another session than the
//   one asked for: the connection's line.
// - unsent, or dropped because the pairing ended: nothing changes, and no
//   read follows it.
//
// An ask for a DIGEST.md is a state of its own, a `DigestState`, and touches
// neither line:
// - accepted: the digest's text, or `absent` when the reply has none.
// - refused by hera with a 429, at John's own ask: the entry stays `loading`,
//   and the ask is made again once, when the wait the refusal names has
//   ended, 30 s on when it names none. A wait it names holds the steward's
//   own detail too.
// - a second 429, and any other refusal of hera's: `failed`, with its
//   `error.reason` as it stands.
// - refused by something between the page and hera, lost, or answered in a
//   form this build cannot read: `failed`, with the connection's line.
// - unsent, or dropped because the pairing ended: the entry goes, so that
//   John's next tap asks again.
//
// An ask for the rows' lines shows no line, whatever it comes to (C3.7):
// - accepted: each session it serves has its lines replaced.
// - refused by hera with a 429 that names a wait: no ask goes before the wait
//   is over.
// - lost, a 5xx, or a 429 that names no wait: the rows are asked for again
//   10 s after it failed.
// - any other refusal, and an answer in a form this build cannot read: the
//   rows are asked for again at their 30 s.
// - unsent, or dropped because the pairing ended: nothing changes, and no
//   wait begins.
//
// The chat with a session (`POST /v1/chats`, S7.8, C3.4) is opened by the
// session's own `startChat`, which this model is handed, once at a time for
// one session: an asking made while another for the same session is out is
// given that one. What the asking came to is the caller's, with the line to
// show when no chat came of it: nothing of it is held here once it has its
// answer, and no line of it is the Fleet's.
import type { SessionChatOpened } from "../chat/sessionChat";
import { failedLine } from "../item/answerFlow";
import type { AnswerFlow, CallResult } from "../item/answerFlow";
import * as L from "../lines";
import { fleet, sessionDetail, sessionsRead, stewardDetail } from "../net/endpoints";
import type { Endpoint } from "../net/endpoints";
import { Cell } from "../observe";
import type { FleetFrame } from "../wire/events";
import { sameContent } from "../wire/fleet";
import type { Conductor, FleetHost, FleetSession, FleetSnapshot, FleetTopic, SessionDetail, SessionRead, StewardDetail, StewardDigest } from "../wire/fleet";
import { isHerasOwn } from "../wire/refusal";
import { parseWireTime } from "../wire/time";
import { clockOld, heldIsGrey, readIsGrey } from "./clock";
import type { FleetClock } from "./clock";
import { DIGEST_AGAIN_MS, FleetDetailPace, keeping, lastResponseNotRead } from "./detailPace";
import { sessionRow } from "./rows";
import type { FleetRow } from "./rows";
import { shownKey } from "./shown";
import type { FleetShown } from "./shown";
import { FleetVisible } from "./visible";

// How long after the last read's start a tick reads the snapshot again (C2.4).
const SNAPSHOT_EVERY_MS = 30_000;
// How long after a reconnection the snapshot is read once more (W7's Task
// 26). The read made at the reconnection may be answered before hera has
// listed its own sessions again, and its rows are then as of the stop, grey
// by their age, until the next read: 30 s on, without this one.
export const RECONNECT_AGAIN_MS = 5_000;
// The status of the refusal that may name a wait, its `retry_after_s`.
const TOO_MANY_REQUESTS = 429;
// The least status of a refusal that says hera could not serve the call.
const SERVER_ERROR = 500;
// The Fleet itself, the one screen whose rows are asked for.
const THE_FLEET: FleetShown = { type: "fleet" };
// The status of a session whose host hera cannot reach: hera reads no session
// of such a host (C3.7), so its detail is not asked for early.
const UNREACHABLE = "unreachable";
// A steward's DIGEST.md on its way.
const LOADING: DigestState = { type: "loading" };

// A screen that shows a detail: a session's or a steward's.
type DetailShown = Extract<FleetShown, { type: "session" | "steward" }>;

// A call that came to an answer the model reads as a failure, and shows a line for.
type Failed = Exclude<CallResult<never>, { type: "accepted" | "unsent" | "dropped" }>;

// Whether a call that failed was refused by hera with a 429, its own word.
function isPaced(reply: Failed): reply is Extract<Failed, { type: "refused" }> {
  return reply.type === "refused" && reply.status === TOO_MANY_REQUESTS && isHerasOwn(reply.refusal);
}

// `lines` without the line of the detail `key`; `lines` itself when it holds none.
function withoutLine(lines: ReadonlyMap<string, string>, key: string): ReadonlyMap<string, string> {
  if (!lines.has(key)) return lines;
  const rest = new Map(lines);
  rest.delete(key);
  return rest;
}

// What the model is handed.
// - call: the answer flow's `call`, through which every read goes.
// - startChat: asks hera for the chat of a session, the session's own
//   `startChat`: the chat's id and no line, or no chat and the line to show.
// - now: the device's clock, in milliseconds.
// - offlineLine: the connection's line (C11.7), for a call that got no
//   answer that could be read.
// - mayRead: whether the page may show Positron text now. No read begins
//   while it says no.
// - onFault: handed what a listener of `state` throws, so that no listener
//   stops a read's keeping, the clock's move or a purge.
export interface FleetDeps {
  call: AnswerFlow["call"];
  startChat: (sessionId: string) => Promise<SessionChatOpened>;
  now: () => number;
  offlineLine: () => string;
  mayRead: () => boolean;
  onFault?: (error: unknown) => void;
}

// A steward's DIGEST.md as John last asked for it: on its way, or refused
// with a 429 and asked for again when that wait ends; its text, cut by hera
// at 32 KiB, and its time; absent, the steward having none or hera being
// unable to read it; or why the ask failed, hera's `error.reason` as it
// stands or the connection's line, which the detail's Digest section shows
// beside the button John asked by.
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
  // Each screen that is shown, by its shownKey, and how many views show it: two views may show the same one.
  readonly #shown = new Map<string, { what: FleetShown; views: number }>();
  // The read on its way, with the read `#again` asks to follow it; null when none is.
  #reading: Promise<void> | null = null;
  // A read was asked for while one was on its way: one more follows it.
  #again = false;
  // The device's clock when the last read began; null before the first one and after a purge.
  #lastReadBeganMs: number | null = null;
  // The device's clock at the last reconnection, while the read that follows it RECONNECT_AGAIN_MS on is still owed; null once that read is made, and while none is owed.
  #reconnectedAtMs: number | null = null;
  // The session rows each Fleet view has on screen, in screen order, the
  // views in the order they first told theirs. A view that shows none is not
  // listed.
  #rowsByView: { view: string; ids: readonly string[] }[] = [];
  // When the rows on screen are asked for, and which of them.
  readonly #visible = new FleetVisible();
  // An ask for the rows on screen is on its way: none begins until it has ended.
  #asking = false;
  // When each detail is read, and which reads are on their way.
  readonly #detailPace = new FleetDetailPace();
  // A snapshot has been read that the shown sessions' details have not been
  // held against yet (`#loadDetailsOfChangedRows`).
  #rowsUnchecked = false;
  // Each asking for a session's chat that hera has yet to answer, by the
  // session's id (`openChat`). An entry goes when its asking has its answer:
  // nothing of an answer is kept, and a purge has nothing here to drop.
  readonly #chatsAsked = new Map<string, Promise<SessionChatOpened>>();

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

  // The sessions and the stewards whose details are shown, the sessions first, each kind by its name.
  #shownDetails(): DetailShown[] {
    const sessions: string[] = [], stewards: string[] = [];
    for (const { what } of this.#shown.values()) {
      if (what.type === "session") sessions.push(what.id);
      else if (what.type === "steward") stewards.push(what.name);
    }
    return [...sessions.sort().map((id): DetailShown => ({ type: "session", id })), ...stewards.sort().map((name): DetailShown => ({ type: "steward", name }))];
  }

  // A view that shows `what` has opened: it is counted, and the snapshot is
  // read (C2.4). A session's or a steward's view then has its detail read
  // (C3.7), once the snapshot's read has ended, while the view is still
  // shown. Last, as after every read of the snapshot, the sessions whose rows
  // it changed have theirs read again.
  async show(what: FleetShown): Promise<void> {
    const key = shownKey(what);
    this.#shown.set(key, { what, views: (this.#shown.get(key)?.views ?? 0) + 1 });
    await this.#readSnapshot();
    if (this.isShown(what)) await this.#loadDetail(what);
    await this.#loadDetailsOfChangedRows();
  }

  // A view that showed `what` has gone. What is held stays; it is read again
  // only while another view is shown. A view that goes twice takes no
  // other's place. With the last view of a detail its showing ends, and the
  // next one has its own early reads.
  hide(what: FleetShown): void {
    const key = shownKey(what), shown = this.#shown.get(key);
    if (shown === undefined) return;
    if (shown.views > 1) {
      this.#shown.set(key, { what: shown.what, views: shown.views - 1 });
      return;
    }
    this.#shown.delete(key);
    this.#detailPace.hidden(key);
  }

  // The Fleet view named `view` has the rows of the sessions `ids` on
  // screen, in screen order; `[]` when it has none, which drops that view's
  // rows alone. Two Fleet views can show at once, the list and another
  // window's, so each view's rows are kept under its own name. The next
  // `readDue` asks for what is due of them.
  rowsShown(ids: readonly string[], view: string): void {
    const place = this.#rowsByView.findIndex((told) => told.view === view);
    if (ids.length === 0) {
      if (place >= 0) this.#rowsByView.splice(place, 1);
    } else if (place >= 0) this.#rowsByView[place] = { view, ids: [...ids] };
    else this.#rowsByView.push({ view, ids: [...ids] });
  }

  // The sessions whose rows are on screen: the views' rows in the order the
  // views first told theirs, each id once.
  #rowsOnScreen(): string[] {
    return [...new Set(this.#rowsByView.flatMap((told) => told.ids))];
  }

  // When the snapshot is read.

  // Reads the snapshot, shown or not, and returns once it has been read, and
  // once the details of the shown sessions whose rows that read changed have
  // been read again (`#loadDetailsOfChangedRows`). There are never two reads
  // of the snapshot at once: a call while one is on its way waits for it and
  // for one more after it, since what the first brings may be older than
  // what the caller asked for. No read begins while `mayRead()` says no.
  async refresh(): Promise<void> {
    await this.#readSnapshot();
    await this.#loadDetailsOfChangedRows();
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

  // The connection came back: the snapshot is read while a fleet view is
  // shown, at once, and once more by the tick that finds RECONNECT_AGAIN_MS
  // passed since (`readDue`), whatever was read between. A reconnection
  // while no view is shown reads nothing, then or later.
  async reconnected(): Promise<void> {
    if (!this.showing) return;
    this.#reconnectedAtMs = this.#deps.now();
    await this.refresh();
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
  // frames, so that a quiet fleet neither freezes nor greys (C3.7), and
  // once RECONNECT_AGAIN_MS after a reconnection (`reconnected`); then a
  // DIGEST.md whose refused ask's wait has ended, and each shown detail
  // that is due (`#loadDueDetails`); and then the rows on screen are asked
  // for their lines when that is due (`#askForRows`). It returns once those
  // reads have ended.
  //
  // `nowMs` is the clock as the tick began. A read may take seconds, so the
  // clock is read again after each wait: what follows the snapshot's read
  // is judged, and paced, by the time it is made at, and not by a time that
  // read has left behind.
  //
  // A read owed after a reconnection is owed to the views that stood then:
  // a tick that finds none shown lets it go, since the next view's own
  // opening reads.
  async readDue(nowMs: number): Promise<void> {
    if (!this.showing) {
      this.#reconnectedAtMs = null;
      return;
    }
    const again = this.#isOwedAfterReconnection(nowMs);
    if (again) this.#reconnectedAtMs = null;
    if (again || this.#snapshotIsDue(nowMs)) await this.refresh();
    await this.#loadDueDetails(this.#deps.now());
    await this.#askForRows(this.#deps.now());
  }

  // Whether a tick at `nowMs` makes the read a reconnection owes: one is
  // owed, and RECONNECT_AGAIN_MS have passed since that reconnection, or
  // the clock was set back behind it.
  #isOwedAfterReconnection(nowMs: number): boolean {
    if (this.#reconnectedAtMs === null) return false;
    const since = nowMs - this.#reconnectedAtMs;
    return since < 0 || since >= RECONNECT_AGAIN_MS;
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
  // next tick reads again; and resets the pace of the rows' asks and of the
  // details' reads, a digest's wait with them. The session calls it at every
  // purge of Positron text (C1.6, S13.13). The views that are shown stay
  // counted and their rows stay told, and a read that is on its way, of the
  // snapshot, of the rows, of a detail or of a digest, keeps nothing when it
  // arrives.
  //
  // The model's own fields go first and the state is set after them, guarded:
  // a listener that throws stops nothing of it.
  forget(): void {
    this.#lastReadBeganMs = null;
    this.#visible.reset();
    this.#detailPace.reset();
    this.#rowsUnchecked = false;
    const held = this.state.get();
    this.#set(nothingHeld(held.epoch + 1, held.ticks));
  }

  // The chat.

  // Asks hera for the chat with the session `sessionId` and gives what the
  // asking came to: the chat's id with no line, or no chat with the line to
  // show (S7.8).
  //
  // It always asks hera (`startChat`, `POST /v1/chats` with the session,
  // C3.4), whatever `chat_id` the snapshot has for the session: that is what
  // makes sure that hera holds the chat the page then opens. A conductor
  // that the fleet lists with no session has no chat to open: null gets
  // `chatUnavailable`, and nothing is sent.
  //
  // hera is asked once at a time for one session's chat: an asking for a
  // session whose asking is still out is given that same asking, and so its
  // answer, since every `POST /v1/chats` makes or reopens a chat at hera. So
  // the Fleet's C, a detail's C and a detail's foot, pressed while the first
  // is on its way, post once. Another session's asking is its own.
  //
  // Nothing is kept of it: the asking is forgotten when it has its answer,
  // whatever that was, and the next one asks hera again. `line` is the
  // snapshot's read's alone, and an opening neither sets it nor takes it
  // away.
  openChat(sessionId: string | null): Promise<SessionChatOpened> {
    if (sessionId === null) return Promise.resolve({ chatId: null, line: L.chatUnavailable });
    const out = this.#chatsAsked.get(sessionId);
    if (out !== undefined) return out;
    const forget = (): void => {
      if (this.#chatsAsked.get(sessionId) === asking) this.#chatsAsked.delete(sessionId);
    };
    const asking: Promise<SessionChatOpened> = this.#askChat(sessionId).finally(forget);
    this.#chatsAsked.set(sessionId, asking);
    return asking;
  }

  // The session's own `startChat` for `sessionId`, begun in a turn of its
  // own, so that what it throws before its first wait is the asking's too.
  async #askChat(sessionId: string): Promise<SessionChatOpened> {
    return this.#deps.startChat(sessionId);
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
  // were. A snapshot that changes a row on screen makes the rows' next ask
  // due at its 2 s pace (`#changesARowOnScreen`), before it is kept, and one
  // that is kept is one the shown sessions' details are still to be held
  // against. It answers whether another read may follow it: none does after
  // a call that was never sent, or once the pairing has ended.
  async #read(): Promise<boolean> {
    const began = this.state.get().epoch;
    this.#lastReadBeganMs = this.#deps.now();
    const reply = await this.#deps.call(() => fleet());
    if (reply.type === "unsent" || reply.type === "dropped") return false;
    const held = this.state.get();
    if (held.epoch !== began) return true;
    if (reply.type === "accepted") {
      if (this.#changesARowOnScreen(reply.value)) this.#visible.rowsChanged();
      this.#rowsUnchecked = true;
      this.#set({ ...held, snapshot: reply.value, readAtMs: this.#deps.now(), line: null });
    } else this.#set({ ...held, line: this.#lineOf(reply) });
    return true;
  }

  // The line for a read that failed with `reply`: hera's own refusal is its
  // `error.reason` as it stands (`failedLine`, the one reader of it); a refusal that is not hera's own, a call
  // that got no answer and an answer this build cannot read are the
  // connection's line.
  #lineOf(reply: Failed): string {
    return failedLine(reply) ?? this.#deps.offlineLine();
  }

  // The on-screen read.

  // Whether `read`, a snapshot just read, lists a session whose row is on
  // screen with another content than the held snapshot does, its ages apart
  // (`sameContent`): the lines last served for that row are then of the row
  // as it was, and are asked for again without waiting out the 30 s. A row
  // that comes or goes changes the set the views tell, which is asked for by
  // itself.
  #changesARowOnScreen(read: FleetSnapshot): boolean {
    const held = this.state.get().snapshot;
    if (held === null) return false;
    const onScreen = new Set(this.#rowsOnScreen());
    if (onScreen.size === 0) return false;
    const before = new Map<string, FleetSession>();
    for (const session of held.sessions) if (onScreen.has(session.id) && !before.has(session.id)) before.set(session.id, session);
    return read.sessions.some((session) => {
      const was = before.get(session.id);
      return was !== undefined && !sameContent(was, session);
    });
  }

  // Asks for the lines of the rows on screen (`GET /v1/sessions?ids=`, C3.7)
  // when the pace says an ask is due at `nowMs`: only while the Fleet itself
  // is shown, a snapshot is held and `mayRead()` holds, and never while
  // another ask is on its way. A tick that asks for none starts no pace.
  //
  // It never rejects, whatever a dep throws: the fault is handed on, and the
  // next tick finds no ask on its way.
  async #askForRows(nowMs: number): Promise<void> {
    if (this.#asking || !this.isShown(THE_FLEET) || this.state.get().snapshot === null || !this.#deps.mayRead()) return;
    const ids = this.#visible.due(this.#rowsOnScreen(), nowMs);
    if (ids === null) return;
    this.#asking = true;
    try {
      await this.#ask(ids);
    } catch (error) {
      this.#deps.onFault?.(error);
    } finally {
      this.#asking = false;
    }
  }

  // One `GET /v1/sessions?ids=`, read as the head of this file has it. Its
  // reply is kept only in the epoch the ask began in: after a purge it
  // changes nothing held, and begins no wait. Each session it serves has its
  // entry of `reads` replaced, with the reply's `at` in `readsAt`; a session
  // it does not serve keeps what it had. An ask that fails leaves the lines
  // as they were, and no ask touches `line`.
  async #ask(ids: readonly string[]): Promise<void> {
    const began = this.state.get().epoch;
    const reply = await this.#deps.call(() => sessionsRead(ids));
    const held = this.state.get();
    if (held.epoch !== began) return;
    if (reply.type === "accepted") {
      // It served none of them: nothing held changes, and no state is set.
      if (reply.value.sessions.length === 0) return;
      const reads = new Map(held.reads), readsAt = new Map(held.readsAt);
      for (const read of reply.value.sessions) {
        reads.set(read.id, read);
        readsAt.set(read.id, reply.value.at);
      }
      this.#set({ ...held, reads, readsAt });
    } else if (reply.type === "lost") {
      this.#visible.notServed(this.#deps.now());
    } else if (reply.type === "refused") {
      const waitS = reply.refusal.error.retry_after_s;
      if (reply.status === TOO_MANY_REQUESTS && waitS !== null && isHerasOwn(reply.refusal)) this.#visible.rateLimited(waitS * 1000, this.#deps.now());
      else if (reply.status === TOO_MANY_REQUESTS || reply.status >= SERVER_ERROR) this.#visible.notServed(this.#deps.now());
    }
  }

  // The details.

  // Reads the detail of the session `id` (`GET /v1/sessions/{session_id}`)
  // and returns once it has been read, as the head of this file has it.
  //
  // No read begins while `mayRead()` says no, while one of this detail is on
  // its way, or within the wait a 429 asked this detail for. The reply is
  // kept only in the epoch the read began in: after a purge it changes
  // nothing. One that fails keeps what is held and says why in
  // `detailLines`.
  //
  // A reply with nothing read of the session's last response
  // (`lastResponseNotRead`) takes away no last response already held
  // (`keeping`), and makes the detail due again 5 s on, three times in one
  // showing, while hera can read the session (`#mayBeReadEarly`).
  //
  // When a read of the snapshot changed the session's row while this read
  // was on its way, what it brought may be the row as it was: the detail is
  // then read once more, if it is still not as its row is.
  //
  // It never rejects, whatever a dep throws: the fault is handed on, and no
  // read is left on its way.
  async loadSession(id: string): Promise<void> {
    const key = shownKey({ type: "session", id });
    try {
      let again: boolean;
      do {
        const rowChanged = await this.#load(key, () => sessionDetail(id), (reply, held) => {
          if (lastResponseNotRead(reply)) this.#detailPace.notRead(key, this.#deps.now());
          return { ...held, sessionDetails: new Map(held.sessionDetails).set(id, keeping(reply, held.sessionDetails.get(id) ?? null)) };
        }, (reply) => reply.session.id === id);
        again = rowChanged && this.#rowDiffersFromDetail(id);
      } while (again);
    } catch (error) {
      this.#deps.onFault?.(error);
    }
  }

  // Reads the detail of the steward `name` (`GET /v1/stewards/{name}`,
  // without its digest) and returns once it has been read, under
  // `loadSession`'s rules.
  async loadSteward(name: string): Promise<void> {
    try {
      await this.#load(shownKey({ type: "steward", name }), () => stewardDetail(name, false), (reply, held) =>
        ({ ...held, stewardDetails: new Map(held.stewardDetails).set(name, reply) }));
    } catch (error) {
      this.#deps.onFault?.(error);
    }
  }

  // Reads DIGEST.md of the steward `name` (`GET /v1/stewards/{name}?digest=1`),
  // which only John's word asks for.
  //
  // The steward's entry in `digests` is `loading` meanwhile, from before this
  // returns its promise; then its text, or `absent` when the reply's digest
  // is null. Of the reply only the digest is kept: the steward's detail
  // stays as its own read left it, and so does its line, which is of the
  // detail's read alone.
  //
  // hera counts the ask against the details' budget like any detail's read
  // (C3.2), so it may refuse John's own ask with a 429. His tap must not
  // vanish: the entry then stays `loading`, and the ask is made again once,
  // when the wait the refusal names has ended, or 30 s on when it names none
  // (`#loadDueDetails`). Any other failure, and a second 429, is a state of
  // its own, `failed`, with hera's reason or the connection's line.
  //
  // No ask begins while `mayRead()` says no, or while one for this steward is
  // on its way or waits to be made again. It never rejects, whatever the call
  // throws: the fault is handed on, and no entry is left `loading`.
  async readDigest(name: string): Promise<void> {
    if (!this.#deps.mayRead() || this.state.get().digests.get(name)?.type === LOADING.type) return;
    await this.#askForDigest(name, false);
  }

  // Whether the last response of the session `id` is grey at `nowMs` by the
  // device's clock (C3.7): the snapshot was read more than 90 s ago, which
  // greys every value; or the detail's read is more than 180 s older than
  // the reply that served it (`readIsGrey`), as for a session whose host is
  // unreachable; or that reply is more than 90 s behind the held snapshot
  // (`heldIsGrey`), as a row's last line is: a detail is kept after its view
  // has gone and while its reads fail, and what it holds is then not the
  // session's last response now. A session with no detail held has no last
  // response to grey by its read.
  lastResponseIsGrey(id: string, nowMs: number): boolean {
    const clock = this.clock(nowMs);
    if (clock !== null && clockOld(clock)) return true;
    const { sessionDetails, snapshot } = this.state.get(), detail = sessionDetails.get(id);
    if (detail === undefined) return false;
    return readIsGrey(detail.as_of, detail.at) || (snapshot !== null && heldIsGrey(detail.at, snapshot.at));
  }

  // One read of the detail `key` from `endpoint`, read as the head of this
  // file has it; `keep` gives the state that holds its reply, and `own`,
  // where it is given, says whether a reply hera served is of what was asked
  // for: one that is not is kept of nothing, and read as an answer this build
  // cannot read. It answers whether the reply was kept and a read of the
  // snapshot changed the detail's row while it was on its way.
  //
  // A reply that is kept takes the detail's line away in the same set. A 429
  // of hera's has no line, and one that stood goes; with a wait named it
  // holds that detail's reads for it, after which the detail, whose own read
  // it was, is read at the next tick; one that names no wait holds nothing,
  // and the detail is read again at its 30 s. None of them touches the
  // Fleet's own `line`.
  //
  // Whatever the call does, the read is no longer on its way once it has
  // ended.
  async #load<D>(key: string, endpoint: () => Endpoint<D>, keep: (reply: D, held: FleetState) => FleetState, own?: (reply: D) => boolean): Promise<boolean> {
    if (!this.#deps.mayRead() || !this.#detailPace.begin(key, this.#deps.now())) return false;
    const began = this.state.get().epoch;
    let reply: CallResult<D>, rowChanged = false;
    try {
      reply = await this.#deps.call(endpoint);
    } finally {
      rowChanged = this.#detailPace.end(key);
    }
    const held = this.state.get();
    if (held.epoch !== began || reply.type === "unsent" || reply.type === "dropped") return false;
    // A reply for another session than the one asked for is no answer of what was asked.
    const failed: Exclude<CallResult<D>, { type: "unsent" | "dropped" }> = reply.type === "accepted" && own !== undefined && !own(reply.value) ? { type: "unreadable" } : reply;
    if (failed.type === "accepted") {
      const kept = keep(failed.value, held);
      this.#set({ ...kept, detailLines: withoutLine(kept.detailLines, key) });
      return rowChanged;
    }
    if (isPaced(failed)) {
      const waitS = failed.refusal.error.retry_after_s;
      if (waitS !== null) this.#detailPace.rateLimited(key, waitS * 1000, this.#deps.now(), true);
      if (held.detailLines.has(key)) this.#set({ ...held, detailLines: withoutLine(held.detailLines, key) });
    } else {
      const line = this.#lineOf(failed);
      if (held.detailLines.get(key) !== line) this.#set({ ...held, detailLines: new Map(held.detailLines).set(key, line) });
    }
    return false;
  }

  // One ask for the DIGEST.md of the steward `name`: John's own, or, `again`,
  // the one made after a 429's wait, which is not made a third time. The
  // reply is kept only in the epoch the ask began in.
  //
  // A wait hera names at John's own ask is the steward's detail's too, whose
  // reads it holds as a refused read of its own would; but that wait's end
  // makes the detail due no sooner, since its own read was not the one
  // refused.
  //
  // It never rejects, whatever a dep throws: the fault is handed on, and the
  // entry goes, so that none is left `loading` with no ask behind it.
  async #askForDigest(name: string, again: boolean): Promise<void> {
    this.#setDigest(name, LOADING);
    const began = this.state.get().epoch;
    try {
      const reply = await this.#deps.call(() => stewardDetail(name, true));
      if (this.state.get().epoch !== began) return;
      if (reply.type === "accepted") this.#setDigest(name, reply.value.digest === null ? { type: "absent" } : { type: "text", digest: reply.value.digest });
      else if (reply.type === "unsent" || reply.type === "dropped") this.#setDigest(name, null);
      else if (isPaced(reply) && !again) {
        const waitS = reply.refusal.error.retry_after_s, now = this.#deps.now();
        if (waitS !== null) this.#detailPace.rateLimited(shownKey({ type: "steward", name }), waitS * 1000, now, false);
        this.#detailPace.digestWaits(name, waitS === null ? DIGEST_AGAIN_MS : waitS * 1000, now);
      } else this.#setDigest(name, { type: "failed", line: this.#lineOf(reply) });
    } catch (error) {
      if (this.state.get().epoch === began) this.#setDigest(name, null);
      this.#deps.onFault?.(error);
    }
  }

  // The entry of the steward `name` in `digests` is `digest`, and none for
  // null. An entry that is `loading` already, and one that is not there to
  // take away, set no state.
  #setDigest(name: string, digest: DigestState | null): void {
    const held = this.state.get(), has = held.digests.get(name);
    if (digest === null ? has === undefined : digest.type === LOADING.type && has?.type === LOADING.type) return;
    const digests = new Map(held.digests);
    if (digest === null) digests.delete(name);
    else digests.set(name, digest);
    this.#set({ ...held, digests });
  }

  // When a detail is read.

  // Reads the detail that the screen `what` shows; the Fleet and a topic have none.
  async #loadDetail(what: FleetShown): Promise<void> {
    if (what.type === "session") await this.loadSession(what.id);
    else if (what.type === "steward") await this.loadSteward(what.name);
  }

  // The clock moved to `nowMs`.
  //
  // First each DIGEST.md whose ask hera refused with a 429 is asked for
  // again, once, when its wait has ended, while `mayRead()` holds. John's own
  // ask goes before the details: hera counts both against one budget, which
  // has earned one token by the end of the wait it named, and a detail's
  // read made first would take it, so that the retry met a second 429 and
  // his tap ended as a failure.
  //
  // Then each detail that is shown is read again once 30 s have passed since
  // its last read began, at once when it has not been read since the last
  // purge, when the wait of its own refused read has ended, and 5 s after a
  // reply that came with nothing read while hera can read the session
  // (`FleetDetailPace.isDue`). One that hera refuses in its turn is read
  // when its own wait ends.
  async #loadDueDetails(nowMs: number): Promise<void> {
    if (this.#deps.mayRead()) {
      for (const name of this.#detailPace.digestsDue(nowMs)) {
        if (this.state.get().digests.get(name)?.type === LOADING.type) await this.#askForDigest(name, true);
      }
    }
    for (const what of this.#shownDetails()) {
      if (this.isShown(what) && this.#detailPace.isDue(shownKey(what), nowMs, this.#mayBeReadEarly(what))) await this.#loadDetail(what);
    }
  }

  // Whether hera can read now what the detail `what` came back without: a
  // session's, while its row, the snapshot's or else the detail's own, is not
  // `unreachable`. hera reads no session of an unreachable host (C3.7), so
  // asking early for one would spend the details' budget on the same answer.
  #mayBeReadEarly(what: DetailShown): boolean {
    if (what.type !== "session") return false;
    const row = this.session(what.id) ?? this.state.get().sessionDetails.get(what.id)?.session ?? null;
    return row !== null && row.status !== UNREACHABLE;
  }

  // After a read of the snapshot: each shown session whose row is no longer
  // its detail's `session` in anything but its ages has its detail read again
  // (C3.7). A snapshot is held against the details once, whoever waited for
  // its read.
  //
  // A detail whose read is on its way is not read beside it: the row's
  // change is noted, and that read looks again when it ends (`loadSession`).
  async #loadDetailsOfChangedRows(): Promise<void> {
    if (!this.#rowsUnchecked) return;
    this.#rowsUnchecked = false;
    for (const what of this.#shownDetails()) {
      if (what.type !== "session" || !this.#rowDiffersFromDetail(what.id)) continue;
      const key = shownKey(what);
      if (this.#detailPace.isOnItsWay(key)) this.#detailPace.rowChanged(key);
      else await this.loadSession(what.id);
    }
  }

  // Whether the session `id` is shown, listed and held, and its row differs
  // from its detail's `session` in more than its ages (`sameContent`). A
  // session the snapshot no longer lists has no row to differ: its detail's
  // next read, at the 30 s, says so.
  #rowDiffersFromDetail(id: string): boolean {
    if (!this.isShown({ type: "session", id })) return false;
    const row = this.session(id), detail = this.state.get().sessionDetails.get(id);
    return row !== null && detail !== undefined && !sameContent(row, detail.session);
  }
}
