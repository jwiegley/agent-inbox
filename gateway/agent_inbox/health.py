"""The gateway's health (design §8.1, §12.9, §12.10, §16.1; contracts C0.5, C10.1, C11.8): its own notices, the checks
that raise and clear them at each engine tick, C10.1's health snapshot, which sync, the event streams and the freshness
line take (C10.2), and the measurements that `agent-inbox report` prints.

A notice is an item, `pipe:<check>:<episode>` (C0.5), shaped by `shape.pages.shape_pipe`, whose ask is C11.8's line
for its check (`vocab.NOTICE_ASKS`), and which leaves the stream through `lifecycle.close` as every item does.
`Notices` keeps each check's episodes in the store's `checks` table, never in the process, so that every instance of it
agrees and a restart keeps them. Most checks watch a condition: its notice is raised once when the condition arises, its
ask kept up to date while it lasts, and it is cleared, `Running again`, once the condition has gone (§8.3); the next
time it arises is the next episode. One watches events, `not-applied`: each event is an episode
of its own, which ends as it begins, so that a second event never rewrites the first one's notice (`Notices.once`).
Every health notice is time-sensitive but `router-changed` and
`pi-unread-<host>` (§8.1, C8.13; `shape_pipe`).

`Health` runs the checks over each tick's snapshot (`evaluate`), raises the events that others report through the
context (`raise_notice`, `breaker_tripped`), and serves C10.1's snapshot (`snapshot`), every key of it present and
null where nothing is known yet (CC-3). The snapshot is read again for every sync and every round of each stream,
which send a health frame only when it differs from the last one but for its `at` (the coordinator's ruling on Task
27), so it changes only when something it reports does: the scanner's silence is given in whole minutes, as the
freshness line shows it.

The scanner may miss a menu that stands in a pane (§4.3 row 19); how many it missed today is in the snapshot's
`scanner`, and the report counts those of its days.

Nothing here serves a session's words but through `shape_pipe`, which sanitizes each ask, and the measurements report
counts and times, never an item's text or a session's title (C1.6)."""
import asyncio
import functools
import json
import math
import os
import sqlite3
from collections import Counter
from datetime import datetime, time
from pathlib import Path
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

from agent_inbox import settings, stewardlines
from agent_inbox.clock import parse_ts, ts
from agent_inbox.gitrepo import GitFailed, resolve_commit
from agent_inbox.holds import restate_held
from agent_inbox.ids import COMMIT, ITEM_ID
from agent_inbox.lifecycle import UNLISTED_SQL, close, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import CLOSED_STATES
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.pinative import DIALOG_UNREAD, UNREAD_AFTER_S
from agent_inbox.readers.scanstate import StateView, host_of
from agent_inbox.readers.stewards import StewardFiles
from agent_inbox.routercopy import NO_COPY
from agent_inbox.shape import escapes
from agent_inbox.shape.pages import PI_UNREAD, shape_pipe
from agent_inbox.shape.risk import percent
from agent_inbox.sources import Snapshot
from agent_inbox.store import DAY, IN_FLIGHT_STATES, get_item, put_item, txn
from agent_inbox.vocab import FLEET_SOURCES, NOTICE_ASKS, NOTICE_ASKS_ONE, line

if TYPE_CHECKING:  # the context names this module's Health, so it is imported only for the annotations
    from agent_inbox.context import Context
    from agent_inbox.fleet import FleetCollector

SILENT_AFTER_S = 300  # §8.1: the scanner's notice, this long after its last pass completed
UNREACHABLE_AFTER_S = 900  # §8.1: a host's notice, once it has been unreachable this long with open items
# C10.1's `notifier.push` while no device holds a push subscription (C7.10), and with no push sender at all.
PUSH_OFF = {"state": "off", "devices": 0}
# C10.1's `notifier` while the notifier is off: with no configuration for it, or an iPhone that is not active (C7.7).
# Its `device` is null, Home Assistant's path naming none while it is off, and its `push` a copy of PUSH_OFF.
NOTIFIER_OFF = {"state": "off", "since": None, "sent_today": 0, "limit": 500, "mode": "normal", "device": None,
                "push": dict(PUSH_OFF)}
_NOT_READ = "unreadable"  # C10.1's state of a source that no snapshot has read yet
_GATEWAY_DIR = Path(__file__).resolve().parents[1]  # the gateway's code, whose commit the snapshot names
# The environment variable by which an install that is no git checkout, a packaged gateway's, names the commit it was
# built from (C10.1's `gateway.commit`, CC-81): its unit sets it.
COMMIT_ENV = "AGENT_INBOX_COMMIT"


@functools.cache
def gateway_commit() -> str | None:
    """The gateway's commit, read once a process (C10.1's `gateway.commit`, CC-81), in both
    environments: COMMIT_ENV's value where the variable is set and is exactly 40 lowercase hex characters
    (`ids.COMMIT`, whole), and git is then not asked at all; otherwise the commit that the gateway's code is checked
    out at, None when git cannot tell. A value that is set and is anything else, the empty text included, is ignored
    and logged once, as `health.commit_ignored` with no field: the value is never logged."""
    named = os.environ.get(COMMIT_ENV)
    if named is not None:
        if COMMIT.fullmatch(named):
            return named
        log_event("health.commit_ignored")
    try:
        return resolve_commit(_GATEWAY_DIR, "HEAD")
    except GitFailed:
        return None


# The notices (§8.1, C11.8).

def _ask(check: str, tz: str, **args: object) -> str:
    """C11.8's ask for `check`, `host-<host>`'s line and `pi-unread-<host>`'s for any host, filled from `args`
    (`vocab.line`); for an `n` of
    1, the row's form for one where it gives one (`vocab.NOTICE_ASKS_ONE`). A check outside C11.8 is a KeyError, and
    so is a placeholder with no value."""
    if args.get("n") == 1 and check in NOTICE_ASKS_ONE:
        return line(NOTICE_ASKS_ONE[check], tz, **args)
    key = "host" if check.startswith("host-") else "pi-unread" if check.startswith(PI_UNREAD) else check
    return line(NOTICE_ASKS[key], tz, **args)


def _item_id(check: str, episode: int) -> str:
    return f"pipe:{check}:{episode}"


class Notices:
    """The gateway's notices, each check's episodes kept in the store's `checks` table: `open` raises a condition's
    notice, or keeps the one raised up to date; `clear` ends it; `once` raises an event's; `settle` ends a condition's
    episode that can no longer clear, its notice left as an event's. Each write announces itself on the bus, so that
    the event streams send it at once, whoever raised it (a request's breaker trip, the notifier's outage). A call that
    changes nothing writes nothing and takes no write lock: the checks run every 5 s."""

    def __init__(self, ctx: Context) -> None:
        self.ctx = ctx

    def open(self, check: str, now: float, *, notice_action: str | None = None, **args: object) -> dict:
        """The notice of `check`'s open episode, as stored: a new episode, `pipe:<check>:<n>`, `n` one past the last,
        when none is open (or its item is gone, as after a month marked read), raised at `now`, and else the open one
        with its ask, C11.8's line filled from `args`, updated in place, its `since` and its state kept, so that a
        notice John marked read stays read. `notice_action` is C1.1's, `review-router` for `router-changed`. A check
        outside C11.8, or whose id is not C0.5's, is a KeyError or a ValueError (`shape_pipe`), and nothing is
        written."""
        ask = _ask(check, self.ctx.cfg.tz, **args)
        row = self._row(check)
        shown = self._shown(check, row)
        if shown is not None:
            fresh = shape_pipe(check, row["episode"], ask, now, self.ctx.cfg.name, notice_action)
            kept = ("ask", "notice_action")
            if all(fresh[key] == shown[key] for key in kept):
                return shown
            with txn(self.ctx.db):
                written = put_item(self.ctx.db, {**shown, **{key: fresh[key] for key in kept}}, now, self.ctx.tag_key)
        else:
            with txn(self.ctx.db):
                written = self._begin(check, row, ask, now, notice_action)
        self.ctx.bus.notify()
        return written

    def once(self, check: str, now: float, **args: object) -> dict:
        """The notice of one event of `check` (`not-applied`), as stored: a new
        episode, raised at `now`, which ends as it begins, so that the next event of the check is a notice of its own
        and never rewrites this one, which stays in the stream until John reads it, for a day at most unless it is a
        security notice (`currency.Currency._expired`; C1.8's rule 12). Refused as `open` refuses."""
        ask = _ask(check, self.ctx.cfg.tz, **args)
        with txn(self.ctx.db):
            written = self._begin(check, self._row(check), ask, now, None)
            self.ctx.db.execute("UPDATE checks SET open = 0, cleared_at = ? WHERE name = ?", (now, check))
        self.ctx.bus.notify()
        return written

    def settle(self, check: str, now: float, **args: object) -> dict:
        """The notice of `check`'s open episode, as stored, for a condition that can no longer clear: its ask brought
        up to date from `args`, its `since` and its state kept, and its episode ended at `now`, so that it stays in the
        stream until John reads it, as an event's does (`once`), for a day at most from `now`, one he marked read
        staying read, and the next time the condition arises is a new episode. With no episode open, or its item
        gone, it is `once`. Refused as `open` refuses."""
        ask = _ask(check, self.ctx.cfg.tz, **args)
        row = self._row(check)
        shown = self._shown(check, row)
        if shown is None:
            return self.once(check, now, **args)
        fresh = shape_pipe(check, row["episode"], ask, now, self.ctx.cfg.name, shown["notice_action"])
        with txn(self.ctx.db):
            written = shown if fresh["ask"] == shown["ask"] else put_item(self.ctx.db, {**shown, "ask": fresh["ask"]},
                                                                           now, self.ctx.tag_key)
            self.ctx.db.execute("UPDATE checks SET open = 0, cleared_at = ? WHERE name = ?", (now, check))
        self.ctx.bus.notify()
        return written

    def clear(self, check: str, now: float) -> None:
        """End `check`'s open episode at `now`: its notice, while it is still in the stream, closed `cleared` with
        C1.5's `Running again {time}` (`lifecycle.close`, variant 1), and its episode marked ended either way, so that
        the next time the condition arises it is a new one. A notice that a pending Mark read holds is closed
        `cleared` too, and the hold told that it had that state and reason (`holds.restate_held`), so that an Undo, a
        drop or a restart gives it back cleared, and its Mark read, finding it no longer held, leaves it so (the
        coordinator's ruling on Task 36, in 40c). A notice John marked read keeps its reason. Nothing is written while
        no episode is open."""
        row = self._row(check)
        if row is None or not row["open"]:
            return
        db = self.ctx.db
        with txn(db):
            db.execute("UPDATE checks SET open = 0, cleared_at = ? WHERE name = ?", (now, check))
            item = get_item(db, _item_id(check, row["episode"]))
            if item is not None and (item["stream"] is not None or item["state"] == "held"):
                out = close(item, "cleared", "cleared", now, self.ctx.cfg.tz, variant=1,
                            reach=escapes.reach(db, self.ctx.catalog, item["asker"]["session_id"]))
                if item["stream"] is not None or restate_held(db, item["id"], {"state": out["state"],
                                                                               "reason": out["reason"]}):
                    put_item(db, out, now, self.ctx.tag_key)
        self.ctx.bus.notify()

    def open_checks(self) -> set[str]:
        """The checks whose episode is open."""
        return {row["name"] for row in self.ctx.db.execute("SELECT name FROM checks WHERE open = 1")}

    def _row(self, check: str) -> sqlite3.Row | None:
        return self.ctx.db.execute("SELECT episode, open FROM checks WHERE name = ?", (check,)).fetchone()

    def _shown(self, check: str, row: sqlite3.Row | None) -> dict | None:
        """The stored notice of `check`'s open episode; None while none is open, or its item is gone."""
        return None if row is None or not row["open"] else get_item(self.ctx.db, _item_id(check, row["episode"]))

    def _begin(self, check: str, row: sqlite3.Row | None, ask: str, now: float, notice_action: str | None) -> dict:
        """In the caller's transaction: `check`'s next episode, its notice shaped and stored in the stream, and the
        episode recorded open."""
        episode = 1 if row is None else row["episode"] + 1
        item = shape_pipe(check, episode, ask, now, self.ctx.cfg.name, notice_action)
        item["stream"] = stream_of(item)
        written = put_item(self.ctx.db, item, now, self.ctx.tag_key)
        self.ctx.db.execute("INSERT INTO checks (name, episode, open, opened_at, cleared_at) VALUES (?, ?, 1, ?, NULL) "
                            "ON CONFLICT (name) DO UPDATE SET episode = excluded.episode, open = 1, "
                            "opened_at = excluded.opened_at, cleared_at = NULL", (check, episode, now))
        return written


def _in_range(db: sqlite3.Connection, query: str, prefix: str, *params: object) -> list[sqlite3.Row]:
    """`query`'s rows for the items whose id has `prefix`, `qna:` say, its `{ids}` the id's range, which reads the
    primary key's index rather than every item."""
    return db.execute(query.format(ids=f"id >= '{prefix}' AND id < '{prefix[:-1]};'"), params).fetchall()


def _day_began(now: float, tz: str) -> float:
    """The first instant of the local day in `tz` that `now` falls in, in Unix seconds."""
    zone = ZoneInfo(tz)
    return datetime.combine(datetime.fromtimestamp(now, zone).date(), time(), zone).timestamp()


def _missed_menus(db: sqlite3.Connection, start: float) -> int:
    """The menus that the scanner missed (`menu:`, §4.3 row 19) and that began waiting at `start` or since."""
    return _in_range(db, "SELECT COUNT(*) FROM items WHERE {ids} AND since >= ?", "menu:", ts(start))[0][0]


# The snapshot (C10.1).

def _whole_minutes(seconds: float) -> int:
    """`seconds`, never below 0, in whole minutes, as seconds."""
    return 60 * int(max(0.0, seconds) // 60)


def _scanner(state: StateView | None, now: float, missed_menus: int) -> dict:
    """C10.1's `scanner`, from the latest good view of `state.json`: its last pass's completion, whether that pass
    listed every host it tried, its silence at `now` in whole minutes, and the hosts it listed and failed, null and
    empty before any pass is known (CC-3); and `missed_menus`, as given (`_missed_menus`)."""
    p = None if state is None else state.pass_result
    if p is None:
        return {"last_pass_at": None, "last_pass_ok": None, "silent_s": None, "hosts_ok": [], "hosts_failed": [],
                "missed_menus": missed_menus}
    covered = {host_of(where) for where in p.session_ids} | p.failed_hosts
    return {"last_pass_at": ts(p.completed_at), "last_pass_ok": not p.failed_hosts,
            "silent_s": _whole_minutes(now - p.completed_at), "hosts_ok": sorted(covered - p.failed_hosts),
            "hosts_failed": sorted(p.failed_hosts), "missed_menus": missed_menus}


def _open_by_host(db: sqlite3.Connection) -> dict[str, tuple[int, int]]:
    """For each host with any, the rows of the unread stream and those of its blocking run (C2.6's run counts),
    which count nothing that a conductor or a steward asks or says (`lifecycle.said`)."""
    rows = db.execute("SELECT host, COUNT(*) AS rows, SUM(stream = 'blocking') AS blocking FROM items "
                      f"WHERE stream IS NOT NULL AND NOT {UNLISTED_SQL} GROUP BY host")
    return {row["host"]: (row["rows"], row["blocking"]) for row in rows}


def _hosts(hosts: dict[str, HostState], counts: dict[str, tuple[int, int]]) -> list[dict]:
    """C10.1's `hosts`: each host the catalog has tried, in its order, whether its last listing was got and since when,
    and its rows of the unread stream (`_open_by_host`)."""
    return [{"host": host, "reachable": state.reachable, "since": ts(state.since),
             "open_items": counts.get(host, (0, 0))[0], "blocking_items": counts.get(host, (0, 0))[1]}
            for host, state in hosts.items()]


def _unread_sessions(reader: object | None, now: float, boxes: dict[str, tuple[float, str]] | None) -> list[dict]:
    """C10.1's `unread_sessions`: the listed Pi sessions whose own record the reader of them cannot read, as it
    says them at `now` (`readers.pinative.PiNative.unread_sessions`), each `since` as a timestamp; none with no
    reader. It is said here and is no notice: a session that never had a turn is one of them, and would page for
    nothing.

    And, with or without a reader, each session of `boxes`: one that waits at a box or a form which the scanner
    noted under its page and which no item carries (`Context.boxes_unread`, the engine's;
    `currency.Currency._note_boxes`), under the cause `dialog_unread`, since the tick that first saw it. A
    session that the reader names already is named once, by the reader's own cause. The longest unread first,
    and then by id."""
    unread = [] if reader is None else list(reader.unread_sessions(now))
    named = {one["session_id"] for one in unread}
    unread += [{"session_id": session_id, "host": host, "cause": DIALOG_UNREAD, "since": since}
               for session_id, (since, host) in (boxes or {}).items() if session_id not in named]
    return [{**one, "since": ts(one["since"])} for one in sorted(unread, key=lambda one: (one["since"], one["session_id"]))]


def _stewards_source(stewards: dict[str, StewardFiles]) -> str:
    """C10.1's `sources.stewards`: `unreadable` while any steward's LEDGER.md cannot be read, where its questions are
    kept (C8.5), else `ok`."""
    return "unreadable" if any(files.ledger is None for files in stewards.values()) else "ok"


def _fleet_sources(fleet: FleetCollector | None, now: float) -> dict[str, str]:
    """C10.1's three sources of the fleet at `now`, in the vocabulary's order (`vocab.FLEET_SOURCES`): the topics and
    hera's mail pause as the collector's mail reader last read them (`MailReader.channels_status`, `doctor_status`),
    and the said reads (`SaidReader.status_of_source`). With no collector nothing of agent-mail was read, and no said
    read failed: `unreadable`, `unreadable` and `ok`."""
    states = {"channels": _NOT_READ if fleet is None else fleet.mail.channels_status(now),
              "mail_doctor": _NOT_READ if fleet is None else fleet.mail.doctor_status(now),
              "session_output": "ok" if fleet is None else fleet.said.status_of_source()}
    return {name: states[name] for name in FLEET_SOURCES}


def _executors(db: sqlite3.Connection) -> dict:
    """C10.1's `executors`, the writes each executor carries now: the conductor route's, its sends still `sending`."""
    (conductor,) = db.execute("SELECT COUNT(*) FROM conductor_sends WHERE state = 'sending'").fetchone()
    return {"conductor": conductor}


def _web(ctx: Context) -> dict:
    """C10.1's `web` (C0.7): the id of the bundle
    that the gateway serves, as its `build.json` names it (`Bundle.bundle_id`), None where the context has no bundle
    yet or the bundle no id, and `origin`, gateway.toml's, where the page is reached. A page learns of an update from
    a `bundle` that is not its own. Production's id is the one read at the start; development's costs one `stat` of
    `build.json` at each read."""
    return {"bundle": None if ctx.bundle is None else ctx.bundle.bundle_id(), "origin": ctx.cfg.origin}


def _proxy(ctx: Context) -> str:
    """C10.1's `proxy`: `no_forwarded_address` once a production request has come without the header that hera's
    nginx always sends (C0.7, CC-77; `Context.unforwarded`), until the next start, and `ok` otherwise."""
    return "no_forwarded_address" if ctx.unforwarded else "ok"


# The checks (§8.1).

class Health:
    """The gateway's health checks, its notices (`notices`) and C10.1's snapshot. `Context.attach_health` makes one the
    context's: the engine then runs `evaluate` at each tick, sync and the streams serve `snapshot`, and the steward
    executor's settle and the switches raise their notices through it."""

    def __init__(self, ctx: Context) -> None:
        self.ctx = ctx
        self.notices = Notices(ctx)
        self._started = ctx.clock.now()  # the gateway's start, `gateway.started_at`
        self._commit: str | None = None
        self._commit_read = False
        self._state: StateView | None = None  # the latest good view of state.json, as the last check read it
        self._sources: dict | None = None  # C10.1's sources but the catalog, as the last check read them
        self._hosts: dict[str, HostState] = {}  # the hosts as the last check read them, while there is no catalog
        self._confirmed: set[str] = set()  # the devices whose `pair-confirm` record has been found
        self._unnamed: set[str] = set()  # the hosts logged as `health.host_unnamed`, once each
        self._missed: int | None = None  # the menus that the scanner missed today, at the last tick
        self._counts: dict[str, tuple[int, int]] | None = None  # each host's rows of the stream at the last tick
        self._executors: dict | None = None  # C10.1's `executors` at the last tick

    async def evaluate(self, snapshot: Snapshot, now: float) -> None:
        """Run every check over `snapshot`, read at `now`, each in a guard of its own, so that one that fails is logged
        as `health.check_failed` and keeps no other from its turn, after the reads that the snapshot serves until the
        next tick (`_read_for_snapshot`). The first run reads the gateway's commit, off the event loop."""
        if not self._commit_read:
            self._commit, self._commit_read = await asyncio.to_thread(gateway_commit), True
        self._state, self._hosts = snapshot.state, dict(snapshot.hosts)
        self._sources = {"router_store": snapshot.router_source, "discussion_store": snapshot.discussion_source,
                         "state_json": snapshot.state_source, "stewards": _stewards_source(snapshot.stewards)}
        for name, check in (("snapshot", self._read_for_snapshot), ("scanner-silent", self._scanner_silent),
                            ("host", self._unreachable_hosts), ("pi-unread", self._pi_unread),
                            ("router", self._router_copy), ("breaker", self._breaker),
                            ("roster-unseen", self._unseen_devices)):
            try:
                check(snapshot, now)
            except Exception as error:
                log_event("health.check_failed", check=name, error=type(error).__name__.lower())

    def raise_notice(self, check: str, **args: object) -> None:
        """The notice of an event that a part of the gateway reports, at the clock's time: `not-applied` with `q_id` and
        `key`, from the settle of a steward's answer (Task 35, UX-4); each event is a notice of its own
        (`Notices.once`)."""
        self.notices.once(check, self.ctx.clock.now(), **args)

    def breaker_tripped(self, cause: str, now: float) -> None:
        """`Switches.on_trip`: the breaker tripped for `cause` at `now`, its `breaker` notice raised. The trip is told
        from the request that tripped it, maybe inside its transaction, so a notice that cannot be written is logged
        and never fails the request; the next check raises it."""
        try:
            self.notices.open("breaker", now, cause=cause)
        except Exception as error:
            log_event("health.notice_failed", check="breaker", error=type(error).__name__.lower())

    def snapshot(self, now: float) -> dict:
        """C10.1's health snapshot at `now`, every key present: the scanner and the sources as the last check read them,
        `unreadable` before any, the fleet's three as its collector's readers stand (`_fleet_sources`), and after them
        the Pi sessions whose own record cannot be read (`_unread_sessions`), from the reader's memory; each host's
        state, the catalog's as it stands, and its rows of the stream; the write switches; the router copy as its
        guard reports it (`CopyGuard.status`); the notifier as it reports itself (`Notifier.health`), off where the
        context has none; the executors' writes in hand; Auto-approve as the store holds it (`settings.auto_approve`;
        C8.22), and its second box (`settings.auto_approve_protected`; CC-222), each one read by the store's key, so
        that every page hears a change of either by its next health frame; `session_flags`, true, that this gateway has
        the flag on a session (CC-248); and, last, the web mode's two, `web`, the bundle served and its origin (`_web`),
        and `proxy`, whether every request came with its forwarded address (`_proxy`). It is read for every sync and
        every round of each stream, so what it reads of the store is index-backed or served from the engine's last tick:
        the hosts' rows, the missed menus and the executors' writes, the messages' scan among them, as the last check
        read them (`_read_for_snapshot`), and read here only before the first (the coordinator's ruling on Task 36, in
        40c)."""
        db, switches = self.ctx.db, self.ctx.switches
        catalog = self.ctx.catalog
        read = self._sources or {}
        kill, breaker = switches.kill_switch_on(), switches.breaker()
        counts = _open_by_host(db) if self._counts is None else self._counts
        missed = _missed_menus(db, _day_began(now, self.ctx.cfg.tz)) if self._missed is None else self._missed
        return {
            "at": ts(now),
            "gateway": {"env": self.ctx.cfg.env, "commit": self._commit, "started_at": ts(self._started)},
            "scanner": _scanner(self._state, now, missed),
            "hosts": _hosts(self._hosts if catalog is None else catalog.hosts(), counts),
            "sources": {"router_store": read.get("router_store", _NOT_READ),
                        "discussion_store": read.get("discussion_store", _NOT_READ),
                        "state_json": read.get("state_json", _NOT_READ),
                        "catalog": _NOT_READ if catalog is None else catalog.status_of_source(),
                        "stewards": read.get("stewards", _NOT_READ),
                        **_fleet_sources(self.ctx.fleet, now)},
            "unread_sessions": _unread_sessions(self.ctx.pinative, now, self.ctx.boxes_unread),
            "writes": {"enabled": not kill and not breaker["tripped"] and not self.ctx.drain.state().closed,
                       "kill_switch": kill, "breaker": breaker, "paused": switches.paused(),
                       "maintenance": self.ctx.drain.state().closed, "maintenance_id": self.ctx.drain.marker_id()},
            "router_copy": dict(NO_COPY) if self.ctx.copy is None else self.ctx.copy.status(),
            "notifier": ({**NOTIFIER_OFF, "push": dict(PUSH_OFF)} if self.ctx.notifier is None
                         else self.ctx.notifier.health(now)),
            "executors": _executors(db) if self._executors is None else dict(self._executors),
            "auto_approve": settings.auto_approve(db),
            "auto_approve_protected": settings.auto_approve_protected(db),
            "session_flags": True,  # this gateway flags sessions (C8.31; CC-248): a page hides no row by a flag without it
            "web": _web(self.ctx),
            "proxy": _proxy(self.ctx),
        }

    def _read_for_snapshot(self, snap: Snapshot, now: float) -> None:
        """The reads of the store that the snapshot serves until the next tick (`snapshot`): each host's rows of the
        stream, which the host check reads too, the executors' writes in hand, and the menus that the scanner missed
        today."""
        self._counts, self._executors = _open_by_host(self.ctx.db), _executors(self.ctx.db)
        self._missed = _missed_menus(self.ctx.db, _day_began(now, self.ctx.cfg.tz))

    def _scanner_silent(self, snap: Snapshot, now: float) -> None:
        """`scanner-silent` while the scanner's last pass completed 300 s or more ago, or, with no pass known, while the
        gateway has run that long without one."""
        p = None if snap.state is None else snap.state.pass_result
        since = self._started if p is None else p.completed_at
        if now - since >= SILENT_AFTER_S:
            self.notices.open("scanner-silent", now)
        else:
            self.notices.clear("scanner-silent", now)

    def _makes_id(self, check: str, host: str) -> bool:
        """Whether `check`, a check of the host `host`, makes an id of C0.5; a host whose check makes none is logged
        once a process, as `health.host_unnamed`."""
        if ITEM_ID.fullmatch(_item_id(check, 1)):
            return True
        if host not in self._unnamed:
            self._unnamed.add(host)
            log_event("health.host_unnamed", host=host)
        return False

    def _unreachable_hosts(self, snap: Snapshot, now: float) -> None:
        """`host-<host>` once a host has been unreachable for 900 s with rows in the stream, its count kept up to date
        while the host stays unreachable, and cleared once a listing of it is got again or its rows of the stream reach
        0 (the coordinator's ruling on Task 36, in 40c). A host the snapshot does not name says nothing, since a
        catalog that has not listed it since a restart knows nothing of it, and a host whose check would make no id of
        C0.5 has no notice, and is logged once a process. The rows are those the tick read for the snapshot."""
        counts = _open_by_host(self.ctx.db) if self._counts is None else self._counts
        raised = self.notices.open_checks()
        for host, state in snap.hosts.items():
            check = f"host-{host}"
            n = counts.get(host, (0, 0))[0]
            if state.reachable or n == 0:
                self.notices.clear(check, now)
                continue
            if check not in raised and now - state.since < UNREACHABLE_AFTER_S:
                continue
            if not self._makes_id(check, host):
                continue
            self.notices.open(check, now, host=host, n=n)

    def _pi_unread(self, snap: Snapshot, now: float) -> None:
        """`pi-unread-<host>` once the reader of the Pi and the Claude sessions' own files has failed to read a
        remote for UNREAD_AFTER_S (C8.13; `readers.pinative.PiNative.failing`: its ssh command timed out, failed,
        printed no document, or had no destination), with the time the failures began; cleared at the first round
        that is got, or once the host has no session left that its command could read. One episode a host, however
        many rounds fail, so that the Health page says it once; a host whose check would make no id of C0.5 has no
        notice, and is logged once a process, as an unreachable host's is. With no reader nothing is raised, and
        what was is cleared."""
        reader = self.ctx.pinative
        failing = {} if reader is None else reader.failing()
        for check in self.notices.open_checks():
            if check.startswith(PI_UNREAD) and check.removeprefix(PI_UNREAD) not in failing:
                self.notices.clear(check, now)
        for host, since in failing.items():
            if now - since < UNREAD_AFTER_S:
                continue
            check = PI_UNREAD + host
            if not self._makes_id(check, host):
                continue
            self.notices.open(check, now, host=host, time=ts(since))

    def _router_copy(self, snap: Snapshot, now: float) -> None:
        """`router-changed`, which is not time-sensitive, while the director has committed changes to the copy's files
        since the approved commit, with its `review-router` action (§12.1). That the copy has drifted, or that none is
        approved, is no notice since CC-271, no answer of John's going through it: the snapshot's `router_copy` says
        so, and a `router-drift` notice from before is cleared."""
        status = dict(NO_COPY) if self.ctx.copy is None else self.ctx.copy.status()
        self.notices.clear("router-drift", now)
        if status["commits_since"] > 0:
            self.notices.open("router-changed", now, notice_action="review-router", n=status["files_changed"],
                              m=status["commits_since"])
        else:
            self.notices.clear("router-changed", now)

    def _breaker(self, snap: Snapshot, now: float) -> None:
        """`breaker` while the breaker is tripped, with its cause, cleared once it is reset (C3.6)."""
        breaker = self.ctx.switches.breaker()
        if breaker["tripped"]:
            self.notices.open("breaker", now, cause=breaker["cause"])
        else:
            self.notices.clear("breaker", now)

    def _unseen_devices(self, snap: Snapshot, now: float) -> None:
        """`roster-unseen` while an active device has no `pair-confirm` record, the terminal's confirmation that every
        pairing passes (C6.3), naming each such device, in the roster's order, however long ago it was enrolled: the
        prune keeps each active device's newest `pair-confirm` whatever its age (`store.KEPT_AUDIT_OPS`). One whose
        record was found once is not looked for again."""
        unseen = []
        for row in self.ctx.db.execute("SELECT device_id, name FROM devices WHERE state = 'active' "
                                       "ORDER BY rowid").fetchall():
            if row["device_id"] in self._confirmed:
                continue
            if self.ctx.db.execute("SELECT 1 FROM audit WHERE op = 'pair-confirm' AND device_id = ? LIMIT 1",
                                   (row["device_id"],)).fetchone() is not None:
                self._confirmed.add(row["device_id"])
                continue
            unseen.append(row["name"])
        if unseen:
            self.notices.open("roster-unseen", now, name=", ".join(unseen))
        else:
            self.notices.clear("roster-unseen", now)


# The measurements (§16.1, "Measurement from the first day").

def _nearest_rank(ordered: list[int], share: int) -> int | None:
    """The `share` percentile of `ordered` by the nearest rank; None of nothing."""
    return ordered[math.ceil(share * len(ordered) / 100) - 1] if ordered else None


def _spread(waits: list[int]) -> dict:
    ordered = sorted(waits)
    return {"count": len(ordered), "median_s": _nearest_rank(ordered, 50), "p90_s": _nearest_rank(ordered, 90)}


def _wait(since: str, until: str) -> int:
    """The whole seconds from one C0.3 time to another, never below 0."""
    return max(0, round(parse_ts(until) - parse_ts(since)))


def _prose_waits(db: sqlite3.Connection, start: str) -> tuple[list[int], int]:
    """The waits, in whole seconds, of the idle prose questions that began waiting at or after `start`, a C0.3 time,
    and wait no more, and how many still wait (design §4.5, §16.1). A prose question lives where the engine puts it:
    - a question of a session that the catalog or the scanner's record names is a message of that session's chat,
      one for each asking, under `prose:<key>` and `prose:<key>:<n>` (`engine._fold_prose`). Its wait runs from the
      message's time to whichever comes first: John's next message in the chat; the chat's leaving the stream, by
      its first event after the asking that shows it out of the stream and not merely held, else by its reason's
      time while it is out of the stream now; or the session's next message in the chat, a question answered where
      no pass saw it leave. One with none of these, its chat in the stream, still waits.
    - a `page:` item of kind `chat`, as the store may hold from before the fold, counts as it always did, from its
      `since` to its `reason.at`, and waits while it is in the stream; but not one that closed `superseded`, whose
      question is its chat's message from then on, at the page's own first read.
    A question for which the fold stores no message of its own is not counted: a page that is the reply the direct
    route has just matched (`engine._asks_again`), and one paged while a send to its session awaits its reply, until a
    later pass folds it."""
    ended, waiting = [], 0
    pages = _in_range(db, "SELECT stream, since, json_extract(data, '$.reason.at') AS left_at FROM items WHERE {ids} "
                          "AND kind = 'chat' AND since >= ? AND COALESCE(json_extract(data, '$.reason.code'), '') != "
                          "'superseded'", "page:", start)
    for row in pages:
        if row["stream"] is not None:
            waiting += 1
        elif row["left_at"] is not None:
            ended.append(_wait(row["since"], row["left_at"]))
    held = json.dumps(sorted(IN_FLIGHT_STATES))
    asked = db.execute("SELECT chat_id, seq, at FROM messages WHERE source_key >= 'prose:' AND source_key < 'prose;' "
                       "AND at >= ? ORDER BY at, seq", (start,)).fetchall()
    for row in asked:
        chat_id, at = row["chat_id"], row["at"]
        (johns,) = db.execute("SELECT MIN(at) FROM messages WHERE chat_id = ? AND at > ? AND "
                              "json_extract(data, '$.from') = 'john'", (chat_id, at)).fetchone()
        (theirs,) = db.execute("SELECT MIN(at) FROM messages WHERE chat_id = ? AND seq != ? AND (at > ? OR (at = ? "
                               "AND seq > ?)) AND json_extract(data, '$.from') = 'agent'",
                               (chat_id, row["seq"], at, at, row["seq"])).fetchone()
        (left,) = db.execute("SELECT MIN(at) FROM events WHERE target = ? AND type = 'item' AND seq > ? AND "
                             "json_extract(data, '$.stream') IS NULL AND json_extract(data, '$.state') NOT IN "
                             "(SELECT value FROM json_each(?))", (chat_id, row["seq"], held)).fetchone()
        chat = db.execute("SELECT stream, json_extract(data, '$.reason.at') AS left_at FROM items WHERE id = ?",
                          (chat_id,)).fetchone()
        if left is None and chat is not None and chat["stream"] is None and (chat["left_at"] or "") >= at:
            left = chat["left_at"]
        ends = [end for end in (johns, theirs, left) if end is not None]
        if ends:
            ended.append(_wait(at, min(ends)))
        elif chat is not None and chat["stream"] is not None:
            waiting += 1
    return ended, waiting


def measurements(db: sqlite3.Connection, now: float, days: int) -> dict:
    """What `agent-inbox report` prints (§16.1), over the last `days` days before `now`: `resolve_times`, for each
    source the closed items (C1.4) that left the stream in that time, their number and the median and p90 of the
    seconds from `since` to `reason.at`; `prose_waits`, the waits of the idle prose questions that began waiting in
    it and wait no more, with how many still wait (`_prose_waits`); `noise`, the Not a question reports made in it;
    `missed_menus`, the menus the scanner missed that began in it; `risk`, the items that began in it and ask something
    (all but notices), with each level's count, the protected share and the rules that fired, the most frequent first;
    and `steward_lines`, the decision-89 signal's counts of the stewards' lines first read in it (`stewardlines.report`,
    C8.11). Counts and times only: no item's text and no session's title."""
    start = now - days * DAY
    closed = db.execute("SELECT source, since, json_extract(data, '$.reason.at') AS left_at FROM items "
                        "WHERE stream IS NULL AND state IN (SELECT value FROM json_each(?)) "
                        "AND json_extract(data, '$.reason.at') >= ?", (json.dumps(sorted(CLOSED_STATES)), ts(start)))
    by_source: dict[str, list[int]] = {}
    for row in closed:
        by_source.setdefault(row["source"], []).append(_wait(row["since"], row["left_at"]))
    prose_ended, prose_waiting = _prose_waits(db, ts(start))
    (noise,) = db.execute("SELECT COUNT(*) FROM noise WHERE at >= ?", (start,)).fetchone()
    levels: Counter[str] = Counter()
    rules: Counter[str] = Counter()
    for row in db.execute("SELECT json_extract(data, '$.risk.level') AS level, "
                          "json_extract(data, '$.risk.rule') AS rule FROM items WHERE kind != 'notice' AND since >= ?",
                          (ts(start),)):
        levels[row["level"]] += 1
        if row["rule"] is not None:
            rules[row["rule"]] += 1
    asking = sum(levels.values())
    return {
        "resolve_times": {source: _spread(waits) for source, waits in sorted(by_source.items())},
        "prose_waits": {**_spread(prose_ended), "waiting": prose_waiting},
        "noise": {"count": noise},
        "missed_menus": _missed_menus(db, start),
        "risk": {"items": asking, "protected": levels["protected"], "risky": levels["risky"],
                 "share_protected": percent(levels["protected"], asking),
                 "by_rule": dict(sorted(rules.items(), key=lambda item: (-item[1], item[0])))},
        "steward_lines": stewardlines.report(db, start),
    }
