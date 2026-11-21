// When a session's and a steward's detail is read (S10.5, S10.6; C3.7), and
// what a reply with nothing read leaves of the detail held. FleetDetailPace
// and SessionDetail's three members of Side/FleetDetails.swift, carried, less
// what the Swift keeps for a cancelled task: a web read has no task to
// cancel.
//
// A detail is read when its view opens, again 30 s after its last read began
// while it is shown, and when a read of the snapshot changes the session's
// row; a detail whose own read hera refused with a 429 that names a wait,
// when that wait ends; and a session's that came back with nothing read of
// its last response, 5 s after that reply, three times in one showing. A
// steward's DIGEST.md is asked for only on John's word, and once more when
// hera refused that ask with a 429.
//
// The pace holds no session's or steward's words, only which details were
// asked for and when. A detail is named by its shownKey (shown.ts), and a
// waiting digest by its steward's name. A time is a number of milliseconds on
// the device's clock, handed in: nothing here reads a clock or starts a
// timer.
import type { SessionDetail } from "../wire/fleet";

// How long after a read's start the same detail is read again while it is shown.
export const DETAIL_AGAIN_MS = 30_000;
// How long after a reply with nothing read the same detail is read again:
// hera's own call waits up to 5 s on the read it began, so by then that read
// has most often ended.
export const DETAIL_EARLY_MS = 5_000;
// How many such early reads one showing of a detail makes. The sessions'
// details and the stewards' share one budget of 30 reads a minute (C3.2),
// which a standing early read would spend.
export const DETAIL_EARLY_MOST = 3;
// How long a digest's ask that hera refused with a 429 waits before it is
// made again when the refusal names no wait: a detail's own pace.
export const DIGEST_AGAIN_MS = 30_000;

// hera has not read the session's last response: `last_response` and `as_of`
// are both null (C3.7: `as_of` is null when no read has been made). So it is
// while the read hera began for this call still waits its turn or runs after
// the call's 5 s, after a read that failed, and for a session never read, as
// on a host that was unreachable all along. It says nothing of what the
// session said.
export function lastResponseNotRead(detail: SessionDetail): boolean {
  return detail.last_response === null && detail.as_of === null;
}

// The detail says that the session has no last response (C11.10): hera read
// the session and it has none. A session not read yet (`lastResponseNotRead`)
// shows no such line, which would say of it what nobody has seen.
export function showsNoLastResponse(detail: SessionDetail): boolean {
  return detail.last_response === null && detail.as_of !== null;
}

// `reply` as the model keeps it over `held`, the detail it had of the
// session. A reply with nothing read never takes away a last response already
// held, as when hera's said read dropped its entry and has not read again
// yet: the held response stays, with its said line and the `as_of` of the
// read that brought them, so that it greys by that read's age against this
// reply's `at`; the row, the doing line and `at` are this reply's. Any other
// reply is kept as it came.
export function keeping(reply: SessionDetail, held: SessionDetail | null): SessionDetail {
  if (!lastResponseNotRead(reply) || held === null || held.last_response === null) return reply;
  return { session: reply.session, said: held.said, said_at: held.said_at, doing: reply.doing, last_response: held.last_response, as_of: held.as_of, at: reply.at };
}

// When each detail is read: which reads are on their way, when each detail's
// last read began, how long a 429 asked it to wait, and which came back with
// nothing read.
export class FleetDetailPace {
  // The details whose reads are on their way. `reset()` keeps them: a read begun before a purge is still on its way.
  readonly #onTheirWay = new Set<string>();
  // The device's clock when each detail's last read began; no entry before its first one and after `reset()`.
  readonly #began = new Map<string, number>();
  // When hera last refused a read of each detail with a 429, and for how long
  // it asked that detail to wait; `ownRead` when a refused read was the
  // detail's own, and not only the ask for its DIGEST.md.
  readonly #limited = new Map<string, { atMs: number; forMs: number; ownRead: boolean }>();
  // The sessions whose rows a read of the snapshot changed while their details' reads were on their way.
  readonly #rowsChanged = new Set<string>();
  // The device's clock when each detail's last reply came with nothing read
  // of the session's last response (`notRead`); no entry once another read of
  // it has begun.
  readonly #notRead = new Map<string, number>();
  // How many reads of each detail began early after such a reply, in its showing (`hidden` ends one).
  readonly #earlyReads = new Map<string, number>();
  // The stewards whose DIGEST.md John asked for and hera refused with a 429,
  // by name: when it refused, and for how long it asked to wait. The ask is
  // made again once, when that wait ends (`digestsDue`).
  readonly #digestWaits = new Map<string, { atMs: number; forMs: number }>();

  // A read of the detail `key` is on its way.
  isOnItsWay(key: string): boolean {
    return this.#onTheirWay.has(key);
  }

  // Whether a tick at `nowMs` reads the detail `key` again: it has not been
  // read since the last `reset()`, or 30 s have passed since its last read
  // began, or the device's clock was set back behind that; and while a 429
  // that named a wait holds it whose own read was not served: it is then read
  // as soon as `begin` lets it, when that wait ends, and not 30 s after the
  // refused read began. A wait that only its digest's ask was given holds the
  // detail too, but its own read was served, so it keeps its 30 s: read at
  // that wait's end, it would take the one token hera has earned by then
  // from under the digest's retry.
  //
  // And early, while `mayBeEarly`: 5 s after a reply that came with nothing
  // read (`notRead`), or with the clock set back behind that reply, until
  // three reads of this showing have begun early; after them the detail keeps
  // its 30 s. `mayBeEarly` is the caller's word that hera can read the
  // session now.
  isDue(key: string, nowMs: number, mayBeEarly: boolean = false): boolean {
    const began = this.#began.get(key);
    if (began === undefined || this.#limited.get(key)?.ownRead === true) return true;
    const since = nowMs - began;
    if (since < 0 || since >= DETAIL_AGAIN_MS) return true;
    const replied = this.#notRead.get(key);
    if (!mayBeEarly || replied === undefined || (this.#earlyReads.get(key) ?? 0) >= DETAIL_EARLY_MOST) return false;
    const waited = nowMs - replied;
    return waited < 0 || waited >= DETAIL_EARLY_MS;
  }

  // Whether a read of the detail `key` may begin at `nowMs`, which it then
  // does: none while one of it is on its way, and none within the wait a 429
  // asked for (`rateLimited`).
  //
  // A device clock set back stops nothing: a wait holds only while `nowMs` is
  // at or after the 429's time and less than its wait after it.
  //
  // A read that begins after a reply with nothing read, and before the 30 s
  // since the read that brought it, is one of its showing's early reads,
  // whoever asked for it: the tick, a view that opened or a row that changed.
  begin(key: string, nowMs: number): boolean {
    if (this.#onTheirWay.has(key)) return false;
    const limited = this.#limited.get(key);
    if (limited !== undefined) {
      const waited = nowMs - limited.atMs;
      if (waited >= 0 && waited < limited.forMs) return false;
    }
    const before = this.#began.get(key);
    if (this.#notRead.has(key) && before !== undefined && nowMs - before < DETAIL_AGAIN_MS) this.#earlyReads.set(key, (this.#earlyReads.get(key) ?? 0) + 1);
    this.#notRead.delete(key);
    this.#onTheirWay.add(key);
    this.#began.set(key, nowMs);
    this.#limited.delete(key);
    return true;
  }

  // The read of the detail `key` that was on its way has ended. It answers
  // whether its row was changed meanwhile (`rowChanged`), which it then no
  // longer is.
  end(key: string): boolean {
    this.#onTheirWay.delete(key);
    return this.#rowsChanged.delete(key);
  }

  // A read of the snapshot changed the row of the detail `key` while its detail's read was on its way.
  rowChanged(key: string): void {
    this.#rowsChanged.add(key);
  }

  // hera refused a read of the detail `key` at `nowMs` with a 429 and asked
  // for `forMs` (its `retry_after_s`): no read of it begins before then.
  // `ownRead` says that the refused read was the detail's own, which is then
  // due when the wait ends (`isDue`); a digest's ask says no, and leaves a
  // detail whose own read is still unserved as due as it was, by hera's newer
  // wait.
  rateLimited(key: string, forMs: number, nowMs: number, ownRead: boolean): void {
    this.#limited.set(key, { atMs: nowMs, forMs, ownRead: ownRead || this.#limited.get(key)?.ownRead === true });
  }

  // The reply to the read of the detail `key` came at `nowMs` with nothing
  // read of the session's last response (`lastResponseNotRead`): the detail
  // is due again early (`isDue`).
  notRead(key: string, nowMs: number): void {
    this.#notRead.set(key, nowMs);
  }

  // The last view that showed the detail `key` has gone: its showing has ended, and the next one has its own early reads.
  hidden(key: string): void {
    this.#notRead.delete(key);
    this.#earlyReads.delete(key);
  }

  // hera refused the ask for the DIGEST.md of the steward `name` at `nowMs` with a 429: it is made again `forMs` later.
  digestWaits(name: string, forMs: number, nowMs: number): void {
    this.#digestWaits.set(name, { atMs: nowMs, forMs });
  }

  // The stewards whose refused ask for DIGEST.md is due again at `nowMs`, by
  // name, sorted, each given once: its wait has ended, or the device's clock
  // was set back behind the refusal.
  digestsDue(nowMs: number): string[] {
    const due: string[] = [];
    for (const [name, wait] of this.#digestWaits) {
      const waited = nowMs - wait.atMs;
      if (waited < 0 || waited >= wait.forMs) due.push(name);
    }
    for (const name of due) this.#digestWaits.delete(name);
    return due.sort();
  }

  // Forgets every read's time, every wait, a digest's too, every changed row
  // and every reply with nothing read, so that each shown detail is read at
  // the next tick. The reads on their way stay on their way, and the early
  // reads each showing has made stay counted: a purge begins no new showing.
  reset(): void {
    this.#began.clear();
    this.#limited.clear();
    this.#rowsChanged.clear();
    this.#notRead.clear();
    this.#digestWaits.clear();
  }
}
