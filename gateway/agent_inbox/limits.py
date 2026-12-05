"""Rate limits and switches (design §12.7 checks 0 and 3, §13.9, §13.10): the requests per source address, which
every request passes before authentication; in the web mode the signed requests of each device, which every verified
request passes whatever address it came by (C3.1, CC-77); the pace of each device's item, history, pane, on-screen and
detail reads, and its one capture of a pane in flight; and the switches every write passes: the typed operations per
device, the global breaker, the kill switch, the write paths paused for router drift (C10.1's `writes.paused`) and the
sessions whose answers are paused after the router refused them.

The breaker and the paused paths are kept in the store's `meta` table, so they hold across a restart, and each trip
and reset of the breaker is recorded in the audit with the change (§12.9); `meta` also counts the breaker's resets, by
which a gateway follows one made by another process (`Switches`). The kill switch is a file that only the terminal
sets or clears. The buckets, the captures in flight, the counts that trip the breaker and the sessions' pauses
are kept in memory, and start again at a restart.
"""
import json
import math
import os
import sqlite3
from collections import deque
from collections.abc import Callable, Iterator
from contextlib import contextmanager

from agent_inbox import ids
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.config import Config
from agent_inbox.store import meta_get, meta_set, txn
from agent_inbox.vocab import GatewayError

BUCKETS_MOST = 1024  # the addresses' buckets kept before those that are full again are dropped (`AddressLimiter`)
ADDRESS_BURST_PART = 5  # C3.1: an address's burst is this part of its requests a minute, 240 of production's 1200
DEVICE_PER_MINUTE, DEVICE_BURST = 600, 120  # C3.1: a device's signed requests in `loopback` mode (`DeviceRequests`)
# §13.9, as CC-146 raised them (John's J168, J81): he walks his list at an answer a second, a list of pi-warden's
# approvals and permission prompts among them, which are risky answers each
TYPED_PER_MINUTE, TYPED_BURST = 60, 30  # a device's typed operations
RISKY_PER_MINUTE, RISKY_BURST = 30, 15  # a device's risky answers
# §13.9, C3.2: a device's item reads, its pane reads, its on-screen reads and its detail reads, each (`ReadPacer`)
READS_PER_MINUTE, READS_BURST = 30, 30
HISTORY_PER_MINUTE, HISTORY_BURST = 10, 10  # a device's history pages (the coordinator's ruling on Task 28)
PANE_GAP_PER_MINUTE = 60  # C3.2: a device's pane reads one a second, a bucket that holds one
IN_FLIGHT_RETRY_S = 1  # the `retry_after_s` of a pane read refused while the device's capture is in flight
BREAKER_MINUTE_MAX = 120  # typed operations across devices within 60 s; one more trips the breaker
BREAKER_HOUR_MAX = 1200  # and within 3,600 s: above twenty minutes of a device's own rate, or it would undo that rate
# Roster failures, digest mismatches, or answers from a notification refused for the secret or the source, that trip it
STRIKES, STRIKES_WITHIN_S = 3, 600
REFUSALS, REFUSALS_WITHIN_S = 3, 600  # the router's refusals for one session that pause answers to it
TARGET_PAUSE_S = 600  # for this long from the refusal that made them three
PATHS = ("router", "discussion", "conductor")  # C10.1's write paths, in its order
PAUSE_CAUSE = "router_drift"  # C10.1's one cause for a paused path
UNTRIPPED = {"tripped": False, "since": None, "cause": None}
RESETS_KEY = "breaker_resets"  # in `meta`: how many times the breaker has been reset, a decimal count, absent for 0
MS_PER_MINUTE = 60_000


class TokenBucket:
    """`burst` tokens to begin with and at most, and `per_minute` more each minute, earned continuously; an
    operation spends one. The level is kept in whole units, a token being 60,000 of them and each millisecond earning
    `per_minute`, so that a boundary is decided exactly and never by a sum of fractions. A clock that steps back
    earns nothing for the step and costs nothing either."""

    def __init__(self, per_minute: int, burst: int) -> None:
        self.per_minute, self.burst = per_minute, burst
        self._level = burst * MS_PER_MINUTE
        self._last_ms: int | None = None

    def can_take(self, now: float) -> bool:
        """Whether a token is there at `now`, spending none."""
        ms = round(now * 1000)
        if self._last_ms is not None:
            earned = max(0, ms - self._last_ms) * self.per_minute
            self._level = min(self.burst * MS_PER_MINUTE, self._level + earned)
        self._last_ms = ms
        return self._level >= MS_PER_MINUTE

    def take(self, now: float) -> bool:
        """Spend a token at `now` if there is one, and say whether there was."""
        if not self.can_take(now):
            return False
        self._level -= MS_PER_MINUTE
        return True

    def wait_s(self, now: float) -> float:
        """The seconds from `now` until a token is there, 0 when one is there now; it spends none."""
        if self.can_take(now):
            return 0.0
        return math.ceil((MS_PER_MINUTE - self._level) / self.per_minute) / 1000

    def full(self, now: float) -> bool:
        """Whether the bucket holds its whole burst at `now`, spending none."""
        self.can_take(now)  # earns what is due up to `now`
        return self._level >= self.burst * MS_PER_MINUTE


class AddressLimiter:
    """Requests per source address, counted before authentication (§12.7 check 0, SEC-17): `per_minute` a minute
    with bursts of `burst`, in a bucket for each address. The address is the peer's in `addresses` mode and the
    client's, as hera's nginx forwards it, in `loopback` mode (C0.7, CC-77), where it may be any address that reaches
    that nginx and, from a process on hera, any address at all. So the buckets are kept bounded: when an address
    that has no bucket arrives while there are BUCKETS_MOST or more, every bucket that is full again is dropped. A
    full bucket and no bucket limit alike, since a bucket is made full, so no address gains by the drop."""

    def __init__(self, per_minute: int = 1200, burst: int = 240) -> None:
        self.per_minute, self.burst = per_minute, burst
        self._buckets: dict[str, TokenBucket] = {}

    @classmethod
    def of(cls, cfg: Config) -> "AddressLimiter":
        """The limiter of the gateway that runs under `cfg` (C3.1's Caps): the configuration's `address_per_minute`
        a minute, which is 1200 in production and wherever gateway.toml names none, and development's own number
        where its file gives one (C4.6), with bursts of a fifth of it, in whole requests."""
        return cls(cfg.address_per_minute, cfg.address_per_minute // ADDRESS_BURST_PART)

    def take(self, address: str, now: float) -> bool:
        """Spend a request of `address` at `now` if it has one, and say whether it had; before that, the drop of the
        full buckets where `address` would be one more than BUCKETS_MOST."""
        if address not in self._buckets and len(self._buckets) >= BUCKETS_MOST:
            self._buckets = {known: bucket for known, bucket in self._buckets.items() if not bucket.full(now)}
        return _bucket(self._buckets, address, self.per_minute, self.burst).take(now)


class DeviceRequests:
    """The signed requests of each device in `loopback` mode (C3.1, CC-77; the web app's design, 5.6 row 7):
    DEVICE_PER_MINUTE a minute with bursts of DEVICE_BURST, in a bucket for each device. Behind hera's nginx an address
    is what a header says, and a process on hera writes the header as it likes (C0.7); a device's key no header
    changes, so this is the limit that no header evades. `api.app` counts a request here once it is verified and its
    nonce taken, so that nothing but the device's own keys spends its requests. The buckets are kept in memory, one
    for each device that has signed since the start, and start again at a restart; the paced reads stand beside them,
    each on a budget of its own (`ReadPacer`)."""

    def __init__(self) -> None:
        self._buckets: dict[str, TokenBucket] = {}

    def take(self, device_id: str, now: float) -> None:
        """Count one request of the device at `now`, or refuse it as `rate_limited`, its `n` and `retry_after_s` the
        whole seconds until one would be taken, and spend nothing."""
        _take_all([_bucket(self._buckets, device_id, DEVICE_PER_MINUTE, DEVICE_BURST)], now)


class ReadPacer:
    """§13.9's paced reads, for each device (the coordinator's ruling on Task 11): its item reads, 30 a minute with a
    minute's worth at once; its history pages, apart from those, 10 a minute likewise, since a page with a search reads
    every item out of the stream (the coordinator's ruling on Task 28); and its pane reads, apart from both, 30 a
    minute likewise and no two within a second (C3.2). The pane has a budget of its own because the app reads it every
    2 s while it is shown (§6.9), which is all of 30 a minute. The fleet's reads have two more (C3.2's fourth and
    fifth): the on-screen read, 30 a minute likewise, and the details, a session's and a steward's together, 30 a
    minute likewise, so that an inspector that follows the selection (§11) never spends the item reads. A read beyond
    its budget is `rate_limited`, its `n` and `retry_after_s` the whole seconds until it would be taken, and spends
    nothing. A device has one capture of a pane in flight at a time (`pane_read`). The buckets and the captures in
    flight are kept in memory, one set for each device, and start again at a restart; a pacer counts only the reads
    of whoever made it, so each budget is taken from one pacer alone (`api.reads`, `api.fleet`)."""

    def __init__(self) -> None:
        self._items: dict[str, TokenBucket] = {}
        self._history: dict[str, TokenBucket] = {}
        self._panes: dict[str, TokenBucket] = {}
        self._pane_gaps: dict[str, TokenBucket] = {}
        self._onscreen: dict[str, TokenBucket] = {}
        self._details: dict[str, TokenBucket] = {}
        self._capturing: set[str] = set()  # the devices whose capture of a pane is in flight

    def take_item_read(self, device_id: str, now: float) -> None:
        """Count one item read of the device at `now`, or refuse it."""
        _take_all([_bucket(self._items, device_id, READS_PER_MINUTE, READS_BURST)], now)

    def take_history_page(self, device_id: str, now: float) -> None:
        """Count one page of the history read by the device at `now`, or refuse it."""
        _take_all([_bucket(self._history, device_id, HISTORY_PER_MINUTE, HISTORY_BURST)], now)

    def take_pane_read(self, device_id: str, now: float) -> None:
        """Count one pane read of the device at `now`, or refuse it."""
        _take_all([_bucket(self._panes, device_id, READS_PER_MINUTE, READS_BURST),
                   _bucket(self._pane_gaps, device_id, PANE_GAP_PER_MINUTE, 1)], now)

    def take_onscreen_read(self, device_id: str, now: float) -> None:
        """Count one on-screen read of the device (`GET /v1/sessions?ids=`) at `now`, or refuse it."""
        _take_all([_bucket(self._onscreen, device_id, READS_PER_MINUTE, READS_BURST)], now)

    def take_detail_read(self, device_id: str, now: float) -> None:
        """Count one detail read by the device, a session's or a steward's, at `now`, or refuse it."""
        _take_all([_bucket(self._details, device_id, READS_PER_MINUTE, READS_BURST)], now)

    @contextmanager
    def pane_read(self, device_id: str, now: float) -> Iterator[None]:
        """One pane read of the device at `now`, its capture in flight while the block runs, however the block ends. A
        read while another capture of the device's is in flight is refused `rate_limited` with `retry_after_s` 1 and
        spends nothing (the coordinator's ruling on Task 28), so that captures of a host that hangs, each given up to
        30 s over ssh, never pile up; any other read is counted as `take_pane_read` counts it, or refused."""
        if device_id in self._capturing:
            raise GatewayError("rate_limited", retry_after_s=IN_FLIGHT_RETRY_S, n=IN_FLIGHT_RETRY_S)
        self.take_pane_read(device_id, now)
        self._capturing.add(device_id)
        try:
            yield
        finally:
            self._capturing.discard(device_id)


class Switches:
    """The switches of the write path. `on_trip(cause, now)` is told when the breaker trips, once the trip is
    written, for the `breaker` notice (C11.8); it may be set after the switches are made.

    The counts toward a trip are in memory, each process's own, while a reset may be another process's, the
    terminal's `agent-inbox breaker reset` (C3.6, CC-83). So every reset bumps the count `meta.breaker_resets`, in
    the transaction that clears the breaker, and the switches remember the count they last saw: wherever they are
    about to count toward a trip, and at every read of the breaker, they read it again, and where it has moved they
    first forget what they hold toward a trip, the typed operations of the minute and the hour and the three kinds
    of strikes (`_follow_resets`). Nothing of this asks what the breaker was last read as, so a reset is followed
    whether or not these switches ever read the breaker tripped. The count seen is the store's at the start: a
    gateway follows no reset made before it started, having counted nothing then."""

    def __init__(self, db: sqlite3.Connection, cfg: Config,
                 on_trip: Callable[[str, float], None] | None = None) -> None:
        self.db, self.cfg, self.on_trip = db, cfg, on_trip
        self._typed: dict[str, TokenBucket] = {}
        self._risky: dict[str, TokenBucket] = {}
        self._minute = _Latest(BREAKER_MINUTE_MAX + 1, 60)
        self._hour = _Latest(BREAKER_HOUR_MAX + 1, 3600)
        self._roster = _Latest(STRIKES, STRIKES_WITHIN_S)
        self._digest = _Latest(STRIKES, STRIKES_WITHIN_S)
        self._ha = _Latest(STRIKES, STRIKES_WITHIN_S)
        self._resets_seen = _resets(db)  # the count of resets at the latest look (`_follow_resets`)
        # One entry for each session the router has refused an answer to since the gateway started: refusals are
        # rare (a question that changed in the pane), so the tables stay small.
        self._refusals: dict[str, _Latest] = {}
        self._target_until: dict[str, float] = {}

    def kill_switch_on(self) -> bool:
        """Whether the kill switch is set (§13.10): whether anything is at `cfg.kill_switch_path`, a link to nothing
        included, looked at afresh on each call. A path that cannot be looked at counts as set, so writes stay
        refused while hera cannot tell."""
        try:
            os.lstat(self.cfg.kill_switch_path)
        except FileNotFoundError:
            return False
        except OSError:
            pass
        return True

    def check_writes(self, now: float, path: str | None = None) -> None:
        """Refuse a write while a switch stands against it, in this order: `writes_disabled` while the kill switch is
        set, `breaker_tripped` while the breaker is, and `router_drift`, with `args.path`, while `path` is paused.
        `path` is one of C10.1's three, or None for a write that takes none of them; any other is a ValueError. None of
        the three switches depends on `now`, the time of the write."""
        if path is not None:
            _check_path(path)
        if self.kill_switch_on():
            raise GatewayError("writes_disabled")
        if self.breaker()["tripped"]:
            raise GatewayError("breaker_tripped")
        if path is not None and path in self._paused_paths():
            raise GatewayError("router_drift", path=path)

    def take_typed(self, device_id: str, risky: bool, now: float) -> None:
        """Count one typed operation of a device (§13.9): an answer, a reply, a chat message or a steward send. It
        spends a token of the device's 60 a minute, with bursts of 30, and when `risky`, for a risky answer, one of
        its 30 a minute, with bursts of 15, as well; a protected answer counts only in the first limit (§13.9), so
        it comes with `risky` false. Without the tokens it is `device_rate`, and spends neither. A spent operation
        counts toward the breaker, which trips at more than 120 typed operations across devices within 60 s or more
        than 1200 within 3,600 s. The operation that trips it is taken all the same: the next write meets the breaker. A reset
        made since the switches last looked is followed first (`_follow_resets`)."""
        self._follow_resets()
        buckets = [_bucket(self._typed, device_id, TYPED_PER_MINUTE, TYPED_BURST)]
        if risky:
            buckets.append(_bucket(self._risky, device_id, RISKY_PER_MINUTE, RISKY_BURST))
        if not all(bucket.can_take(now) for bucket in buckets):
            raise GatewayError("device_rate")
        for bucket in buckets:
            bucket.take(now)
        over_minute, over_hour = self._minute.add(now), self._hour.add(now)
        if over_minute:
            self._trip("rate-minute", now)
        elif over_hour:
            self._trip("rate-hour", now)

    def note_roster_failure(self, now: float) -> None:
        """Count a request whose `roster` signature failed; the third within 600 s trips the breaker (§13.9). A
        reset made since the switches last looked is followed first, as before each count of a strike."""
        self._follow_resets()
        if self._roster.add(now):
            self._trip("roster", now)

    def note_digest_mismatch(self, now: float) -> None:
        """Count an answer refused for its display digest; the third within 600 s trips the breaker (§13.9)."""
        self._follow_resets()
        if self._digest.add(now):
            self._trip("digest", now)

    def note_ha_refusal(self, now: float) -> None:
        """Count a call of `/v1/ha/answer` refused for its secret or its source, `ha_secret` or `ha_source` (C7.7);
        the third within 600 s trips the breaker, with the cause `ha-refused` (§13.9)."""
        self._follow_resets()
        if self._ha.add(now):
            self._trip("ha-refused", now)

    def breaker(self) -> dict:
        """C10.1's `writes.breaker`, as `meta.breaker` keeps it: `tripped`, `since`, the C0.3 time of the trip, and
        `cause`, `rate-minute`, `rate-hour`, `roster`, `digest` or `ha-refused`, the two null while it is not
        tripped. A reset made since the switches last looked is followed first (`_follow_resets`), here as before
        each count toward a trip."""
        self._follow_resets()
        value = meta_get(self.db, "breaker")
        return dict(UNTRIPPED) if value is None else json.loads(value)

    def reset_breaker(self, now: float, *, by: str, request_sig: dict | None = None) -> dict:
        """Clear the tripped breaker, as an enrolled device does with its `roster` key (C3.6), and return it as it
        then is. `by` is who cleared it, which its record names: the device's id, or `terminal`; any other is a
        ValueError (the coordinator's ruling on Task 11). The record names its verdict, `accepted`, and keeps
        `request_sig`, the signature of a device's request (`audit_body`). The count of resets,
        `meta.breaker_resets`, goes up by one in the same transaction, so that the reset, its record and its count
        are committed together or not at all; by that count the counts behind the trip start again, here and in
        every other process that holds switches on this store (`_follow_resets`), so the operations that tripped it
        do not trip it at once again. A breaker that is not tripped is `breaker_not_tripped`, and nothing is
        written, the count included. The kill switch is never touched here: no device clears it (§13.10)."""
        if by != "terminal" and not ids.DEVICE_ID.fullmatch(by):
            raise ValueError(f"a breaker is reset by the terminal or by a device's id, not {by!r}")
        with txn(self.db):
            if not self.breaker()["tripped"]:
                raise GatewayError("breaker_not_tripped")
            meta_set(self.db, "breaker", _json(UNTRIPPED))
            meta_set(self.db, RESETS_KEY, str(_resets(self.db) + 1))
            append_audit(self.db, audit_body("breaker", now, request_sig=request_sig, tripped=False, by=by,
                                             verdict="accepted"), now)
        return self.breaker()

    def pause_path(self, path: str, cause: str, now: float) -> None:
        """Pause the writes on `path`, one of C10.1's `router`, `discussion` and `conductor`, for `cause`, which C10.1
        makes `router_drift`; any other path or cause is a ValueError. A path paused already keeps the time its
        pause began. The pause is kept in `meta.paused_paths` until `resume_path`."""
        _check_path(path)
        if cause != PAUSE_CAUSE:
            raise ValueError(f"a write path is paused for {PAUSE_CAUSE}, not {cause!r}")
        with txn(self.db):
            paused = self._paused_paths()
            if path not in paused:
                paused[path] = {"cause": cause, "since": ts(now)}
                meta_set(self.db, "paused_paths", _json(paused))

    def resume_path(self, path: str) -> None:
        """Let the writes on `path` go on again; a path that is not paused stays as it is."""
        _check_path(path)
        with txn(self.db):
            paused = self._paused_paths()
            if paused.pop(path, None) is not None:
                meta_set(self.db, "paused_paths", _json(paused))

    def paused(self) -> list[dict]:
        """C10.1's `writes.paused`: each paused path, with its cause and the C0.3 time its pause began, in C10.1's
        order of the paths."""
        paused = self._paused_paths()
        return [{"path": path, **paused[path]} for path in PATHS if path in paused]

    def note_refusal(self, session_id: str, now: float) -> None:
        """Count the router's refusal of an answer to a session (§13.9: a router refusal pauses answers to that
        session, not every write). The third within 600 s pauses answers to the session for 600 s from itself."""
        refusals = self._refusals.get(session_id)
        if refusals is None:
            refusals = self._refusals[session_id] = _Latest(REFUSALS, REFUSALS_WITHIN_S)
        if refusals.add(now):
            self._target_until[session_id] = now + TARGET_PAUSE_S

    def target_paused(self, session_id: str, now: float) -> bool:
        """Whether answers to the session are paused at `now`; the caller refuses one as `target_paused`."""
        return now < self._target_until.get(session_id, now)

    def _trip(self, cause: str, now: float) -> None:
        """Trip the breaker for `cause`: `meta.breaker` and its audit record in one transaction, then `on_trip`. The
        record names no verdict, since no request asked for the trip. A breaker tripped already keeps the time and the
        cause of its trip, and nothing is written or told. Called while the caller holds a transaction open, the trip
        joins it and commits only with it, though `on_trip` is told at once."""
        with txn(self.db):
            if self.breaker()["tripped"]:
                return
            meta_set(self.db, "breaker", _json({"tripped": True, "since": ts(now), "cause": cause}))
            append_audit(self.db, audit_body("breaker", now, tripped=True, cause=cause), now)
        if self.on_trip is not None:
            self.on_trip(cause, now)

    def _follow_resets(self) -> None:
        """Follow the resets of the breaker made since these switches last looked, by this process or another: where
        `meta.breaker_resets` is not the count last seen, forget the counts toward a trip, the typed operations of
        the minute and the hour and the three kinds of strikes, so that what tripped the breaker does not trip it at
        once again after its reset; and take the count read as the one seen. The count moves only with a reset, in
        the reset's own transaction, so nothing is forgotten without one. It is compared for inequality: where a
        reset made inside a caller's transaction was read here and then rolled back with it, the count read next is
        the older one, and is followed likewise.

        The residue (C3.6): the look and the count that follows it are two steps, so a reset that another process, the
        terminal's, commits between a strike's look here and that strike's own count is not followed in time. The
        strike is counted with the strikes held from before the reset, and where it is then the third within 600 s
        it trips the breaker again, that one strike after the reset. It fails closed: the trip's own read of the
        breaker follows the reset and forgets the counts, and a second reset clears it."""
        resets = _resets(self.db)
        if resets != self._resets_seen:
            self._resets_seen = resets
            for latest in (self._minute, self._hour, self._roster, self._digest, self._ha):
                latest.clear()

    def _paused_paths(self) -> dict[str, dict]:
        value = meta_get(self.db, "paused_paths")
        return {} if value is None else json.loads(value)


def make_kill_switch(cfg: Config) -> bool:
    """Set the kill switch, as `agent-inbox disable` does (§13.10): make the file `cfg.kill_switch_path`, empty and
    mode 0600 whatever the umask, and say whether it was made. Something at the path already, a link to nothing
    included, is the switch on, and is left as it is. Nothing here touches the store: `disable` records the change
    once the file is made, so that a store that cannot be opened or written never stands in the way of the stop."""
    try:
        fd = os.open(cfg.kill_switch_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        return False
    try:
        os.fchmod(fd, 0o600)
    finally:
        os.close(fd)
    return True


class _Latest:
    """The times of the latest `n` events, which tell whether `n` of them fell within `span` seconds."""

    def __init__(self, n: int, span: float) -> None:
        self.span = span
        self._times: deque[float] = deque(maxlen=n)

    def add(self, now: float) -> bool:
        """Note an event at `now`, and say whether it makes `n` within the `span` seconds that end with it."""
        self._times.append(now)
        return len(self._times) == self._times.maxlen and now - self._times[0] < self.span

    def clear(self) -> None:
        self._times.clear()


def _bucket(buckets: dict[str, TokenBucket], key: str, per_minute: int, burst: int) -> TokenBucket:
    """The bucket of `key`, made full on first use."""
    bucket = buckets.get(key)
    if bucket is None:
        bucket = buckets[key] = TokenBucket(per_minute, burst)
    return bucket


def _take_all(buckets: list[TokenBucket], now: float) -> None:
    """Spend a token of each of `buckets` at `now`; when one of them has none, spend none and refuse the request as
    `rate_limited`, with the whole seconds until each has one as its `n` and its `retry_after_s`."""
    wait = max(bucket.wait_s(now) for bucket in buckets)
    if wait > 0:
        seconds = math.ceil(wait)
        raise GatewayError("rate_limited", retry_after_s=seconds, n=seconds)
    for bucket in buckets:
        bucket.take(now)


def _resets(db: sqlite3.Connection) -> int:
    """How many times the breaker has been reset, as `meta.breaker_resets` counts it: 0 where the store has no such
    key, as before its first reset and in a store that an earlier build kept."""
    value = meta_get(db, RESETS_KEY)
    return 0 if value is None else int(value)


def _check_path(path: str) -> None:
    if path not in PATHS:
        raise ValueError(f"a write path is router, discussion or conductor, not {path!r}")


def _json(doc: dict) -> str:
    return json.dumps(doc, separators=(",", ":"))
