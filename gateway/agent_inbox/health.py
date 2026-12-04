"""The gateway's health (design §8.1, §12.9, §12.10, §16.1; contracts C0.5, C10.1, C11.8): its own notices, the checks
that raise and clear them at each engine tick, the daily reconciliation of the scanner's delivery receipts with the
items, C10.1's health snapshot, which sync, the event streams and the freshness line take (C10.2), and the measurements
that `agent-inbox report` prints.

A notice is an item, `pipe:<check>:<episode>` (C0.5), shaped by `shape.pages.shape_pipe`, whose ask is C11.8's line
for its check (`vocab.NOTICE_ASKS`), and which leaves the stream through `lifecycle.close` as every item does.
`Notices` keeps each check's episodes in the store's `checks` table, never in the process, so that every instance of it
agrees and a restart keeps them. Most checks watch a condition: its notice is raised once when the condition arises, its
ask kept up to date while it lasts, and it is cleared, `Running again`, once the condition has gone (§8.3); the next
time it arises is the next episode. Two watch events, `not-applied` and `answer-unsigned`: each event is an episode
of its own, which ends as it begins, so that a second event never rewrites the first one's notice (`Notices.once`).
The reconciliation's `reconcile` watches a day's missing pages, which can clear only while the day is reconciled: once
the day has ended with pages still missing, its notice stays, as an event's does, until John reads it, for a day
at most from then (`Notices.settle`; C1.8's rule 12). Every health notice is time-sensitive but `router-changed` and
`pi-unread-<host>` (§8.1, C8.13; `shape_pipe`).

`Health` runs the checks over each tick's snapshot (`evaluate`), raises the events that others report through the
context (`raise_notice`, `breaker_tripped`), and serves C10.1's snapshot (`snapshot`), every key of it present and
null where nothing is known yet (CC-3). The snapshot is read again for every sync and every round of each stream,
which send a health frame only when it differs from the last one but for its `at` (the coordinator's ruling on Task
27), so it changes only when something it reports does: the scanner's silence is given in whole minutes, as the
freshness line shows it.

The reconciliation (§12.10) compares the receipts of the pages that Discord confirmed on a local day with the items
the gateway holds, after each new `state.json` and once more at local midnight for the day that ended, or at the first
check after it when the gateway was down at midnight, each day between too, the seven before today at most, since the
day it is on is kept in `meta`; each day's
result is kept in `meta`, where the report reads it, and a day with pages that reached Discord but not the app raises
the `reconcile` notice, which a day that ends with pages still missing leaves in the stream until John reads it. The
scanner never prunes its receipts, so each day counts only the receipts sent that day, and only those sent since the
gateway first checked its health: the first start imports only what is still open (§12.11), and a page that Discord
took before it was never the app's to hold.

Nothing here serves a session's words but through `shape_pipe`, which sanitizes each ask, and the measurements report
counts and times, never an item's text or a session's title (C1.6)."""
import asyncio
import functools
import json
import math
import os
import sqlite3
from collections import Counter
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

from agent_inbox import settings, stewardlines
from agent_inbox.audit import CALLING, approvals
from agent_inbox.builds import last_refreshes
from agent_inbox.clock import parse_ts, ts
from agent_inbox.gitrepo import GitFailed, resolve_commit
from agent_inbox.holds import restate_held
from agent_inbox.ids import COMMIT, ITEM_ID
from agent_inbox.lifecycle import SAID_SQL, close, stream_of
from agent_inbox.limits import PAUSE_CAUSE
from agent_inbox.logrule import log_event
from agent_inbox.model import CLOSED_STATES
from agent_inbox.pairing import roster
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.pinative import DIALOG_UNREAD, UNREAD_AFTER_S
from agent_inbox.readers.routerstore import winner_of
from agent_inbox.readers.scanstate import Receipt, StateView, host_of
from agent_inbox.readers.stewards import StewardFiles
from agent_inbox.receipts import HA_DEVICE
from agent_inbox.routercopy import NO_COPY
from agent_inbox.shape import escapes
from agent_inbox.shape.pages import PI_UNREAD, shape_pipe
from agent_inbox.shape.risk import percent
from agent_inbox.sources import ROUTER_WINDOW_S, Snapshot
from agent_inbox.store import DAY, IN_FLIGHT_STATES, get_item, meta_get, meta_set, put_item, txn
from agent_inbox.vocab import FLEET_SOURCES, NOTICE_ASKS, NOTICE_ASKS_ONE, VIA_WORDS, line

if TYPE_CHECKING:  # the context names this module's Health, so it is imported only for the annotations
    from agent_inbox.context import Context
    from agent_inbox.fleet import FleetCollector

SILENT_AFTER_S = 300  # §8.1: the scanner's notice, this long after its last pass completed
UNREACHABLE_AFTER_S = 900  # §8.1: a host's notice, once it has been unreachable this long with open items
PI_UNREAD_AFTER_S = UNREAD_AFTER_S  # C8.13: a remote's notice, once the reader has failed to read it this long
# C10.1's `notifier.push` while no device holds a push subscription (C7.10), and with no push sender at all.
PUSH_OFF = {"state": "off", "devices": 0}
# C10.1's `notifier` while the notifier is off: with no configuration for it, or an iPhone that is not active (C7.7).
# Its `device` is null, Home Assistant's path naming none while it is off, and its `push` a copy of PUSH_OFF.
NOTIFIER_OFF = {"state": "off", "since": None, "sent_today": 0, "limit": 500, "mode": "normal", "device": None,
                "push": dict(PUSH_OFF)}
RECONCILE_FROM = "reconcile_from"  # meta: when the gateway first checked its health, from which receipts count
DAY_KEY = "reconciliation:"  # meta: a day's reconciliation, under this and its local date, `YYYY-MM-DD`
RECONCILED_DAY = "reconcile_day"  # meta: the local day the reconciliation is on, each day before it settled
RECONCILE_DAYS = 7  # the reconciliation's window: the ended days a check reconciles at most, those before today
CHECKED_KEY = "unsigned_checked"  # meta: the router rows' `app:` replies checked, as `[row, reply]` pairs
_UNDONE_OPS = ("hold-cancel", "hold-drop")  # the records that end an answer's hold untaken (`_judged`)
# The records of an answer kept for another try, or whose tries ended, with nothing sent (`redelivery`; C8.21)
_KEPT_OPS = ("answer-wait", "answer-undelivered")
# The records of an answer that the gateway applied (`_judged`): its hold's `hold-apply`, and its call of R1 begun,
# `router-call` with the status `calling`, which only an applied hold's applier makes; and, of the call, its outcome's
# record, `router-call` with R1's status and `replayed`.
_APPLIED_OPS = ("hold-apply", "router-call")
# The record that signs a reply of each of C8.1's paths, and the write's op in `answers` (`_judged`): an answer's
# `answer` record for the three ways of answering a card, a Reply's `reply` for R6's `text`, and a held Chat's `chat`
# for R6's and R8's `chat` (C8.8). A path is signed by its own op alone, so that an answer's id under a Reply's path,
# or a Reply's under a held Chat's, signs nothing.
_SIGNED_BY = {"screen": "answer", "swipe": "answer", "keyboard": "answer", "text": "reply", "chat": "chat"}
_NOT_READ = "unreadable"  # C10.1's state of a source that no snapshot has read yet
_GATEWAY_DIR = Path(__file__).resolve().parents[1]  # the gateway's code, whose commit the snapshot names
# The environment variable by which an install that is no git checkout, a packaged gateway's, names the commit it was
# built from (C10.1's `gateway.commit`, CC-81): its unit sets it.
COMMIT_ENV = "AGENT_INBOX_COMMIT"


@functools.cache
def gateway_commit() -> str | None:
    """The gateway's commit, read once a process (C10.1's `gateway.commit`, CC-81), in both modes and both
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


def _with_context(item: dict, context: str | None) -> dict:
    """`item`, a notice as `shape_pipe` made it, with its `context` (C1.1), as its caller cleaned it, as an ask is
    cleaned, its escape sequences stripped and then sanitized once, so that it keeps the bound the caller cut it to
    (the coordinator's ruling on Task 40c), and its `context_format` `pane`, monospaced, as a build's lines are; or
    neither, null, for no context or one that keeps nothing visible."""
    if context is not None and context.strip():
        item.update(context=context, context_format="pane")
    else:
        item.update(context=None, context_format=None)
    return item


class Notices:
    """The gateway's notices, each check's episodes kept in the store's `checks` table: `open` raises a condition's
    notice, or keeps the one raised up to date; `clear` ends it; `once` raises an event's; `settle` ends a condition's
    episode that can no longer clear, its notice left as an event's. Each write announces itself on the bus, so that
    the event streams send it at once, whoever raised it (a request's breaker trip, a refresh result). A call that
    changes nothing writes nothing and takes no write lock: the checks run every 5 s."""

    def __init__(self, ctx: Context) -> None:
        self.ctx = ctx

    def open(self, check: str, now: float, *, notice_action: str | None = None, context: str | None = None,
             **args: object) -> dict:
        """The notice of `check`'s open episode, as stored: a new episode, `pipe:<check>:<n>`, `n` one past the last,
        when none is open (or its item is gone, as after a month marked read), raised at `now`, and else the open one
        with its ask, C11.8's line filled from `args`, updated in place, its `since` and its state kept, so that a
        notice John marked read stays read. `notice_action` is C1.1's, `review-router` for `router-changed` and
        `review-builds` for `refresh-failed`; `context` is the item's own (C1.1), monospaced text that the caller has
        cleaned as the ask is (`builds._detail`), the build's last lines for `refresh-failed` (C9.3), or None. A check
        outside C11.8, or whose id is not C0.5's, is a KeyError or a ValueError (`shape_pipe`), and nothing is
        written."""
        ask = _ask(check, self.ctx.cfg.tz, **args)
        row = self._row(check)
        shown = self._shown(check, row)
        if shown is not None:
            fresh = _with_context(shape_pipe(check, row["episode"], ask, now, self.ctx.cfg.name, notice_action),
                                  context)
            kept = ("ask", "notice_action", "context", "context_format")
            if all(fresh[key] == shown[key] for key in kept):
                return shown
            with txn(self.ctx.db):
                written = put_item(self.ctx.db, {**shown, **{key: fresh[key] for key in kept}}, now, self.ctx.tag_key)
        else:
            with txn(self.ctx.db):
                written = self._begin(check, row, ask, now, notice_action, context)
        self.ctx.bus.notify()
        return written

    def once(self, check: str, now: float, *, notice_action: str | None = None, context: str | None = None,
             **args: object) -> dict:
        """The notice of one event of `check` (`not-applied`, `answer-unsigned`, `build-unapproved`), as stored: a new
        episode, raised at `now`, which ends as it begins, so that the next event of the check is a notice of its own
        and never rewrites this one, which stays in the stream until John reads it, for a day at most unless it is a
        security notice (`currency.Currency._expired`; C1.8's rule 12). `notice_action` and `context` are
        as `open` takes them, `review-builds` and the device and its build for `build-unapproved`. Refused as `open`
        refuses."""
        ask = _ask(check, self.ctx.cfg.tz, **args)
        with txn(self.ctx.db):
            written = self._begin(check, self._row(check), ask, now, notice_action, context)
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

    def opened_at(self, check: str) -> float | None:
        """When `check`'s open episode was raised, in Unix seconds; None while none is open."""
        row = self.ctx.db.execute("SELECT opened_at FROM checks WHERE name = ? AND open = 1", (check,)).fetchone()
        return None if row is None else row["opened_at"]

    def _row(self, check: str) -> sqlite3.Row | None:
        return self.ctx.db.execute("SELECT episode, open FROM checks WHERE name = ?", (check,)).fetchone()

    def _shown(self, check: str, row: sqlite3.Row | None) -> dict | None:
        """The stored notice of `check`'s open episode; None while none is open, or its item is gone."""
        return None if row is None or not row["open"] else get_item(self.ctx.db, _item_id(check, row["episode"]))

    def _begin(self, check: str, row: sqlite3.Row | None, ask: str, now: float, notice_action: str | None,
               context: str | None = None) -> dict:
        """In the caller's transaction: `check`'s next episode, its notice shaped, with `context` (`_with_context`),
        and stored in the stream, and the episode recorded open."""
        episode = 1 if row is None else row["episode"] + 1
        item = _with_context(shape_pipe(check, episode, ask, now, self.ctx.cfg.name, notice_action), context)
        item["stream"] = stream_of(item)
        written = put_item(self.ctx.db, item, now, self.ctx.tag_key)
        self.ctx.db.execute("INSERT INTO checks (name, episode, open, opened_at, cleared_at) VALUES (?, ?, 1, ?, NULL) "
                            "ON CONFLICT (name) DO UPDATE SET episode = excluded.episode, open = 1, "
                            "opened_at = excluded.opened_at, cleared_at = NULL", (check, episode, now))
        return written


# The daily reconciliation (§12.10).

def reconcile_day(receipts: dict[str, Receipt], item_ids: set[str], qna_ids: dict[str, str], chat_ids: dict[str, str],
                  page_keys_today: set[str], menu_items_today: int, day: date, tz: str, *,
                  page_items: dict[str, str] | None = None) -> dict:
    """C10.1's `reconciliation` of the local `day` in `tz`: `discord_pages`, the receipts sent that day; `app_items`,
    those whose page has an item among `item_ids`: a page with a `question_id` the item that `qna_ids` names for it
    (a router card's own, or its form's, the form's first id included), one with a `discussion_id` the chat that
    `chat_ids` names, and any other the item that `page_items` names for its key, a steward's question whose Q line it
    paged or a declared question's `ask:` item that took it (C8.12), else its own, `page:` and the key's first 32
    hex; `missing`, the rest; `app_only`, the keys of `page_keys_today`, the day's pages that the app holds, that no
    receipt names; and `missed_menus`, as given."""
    zone = ZoneInfo(tz)
    held = page_items or {}
    sent = [receipt for receipt in receipts.values() if datetime.fromtimestamp(receipt.sent_at, zone).date() == day]

    def item_of(receipt: Receipt) -> str | None:
        if receipt.question_id:
            return qna_ids.get(receipt.question_id)
        if receipt.discussion_id:
            return chat_ids.get(receipt.discussion_id)
        return held.get(receipt.key, "page:" + receipt.key[:32])

    reached = sum(1 for receipt in sent if item_of(receipt) in item_ids)
    return {"date": day.isoformat(), "discord_pages": len(sent), "app_items": reached, "missing": len(sent) - reached,
            "app_only": len(page_keys_today - receipts.keys()), "missed_menus": menu_items_today}


def _day_bounds(day: date, tz: str) -> tuple[float, float]:
    """The first instant of the local `day` and of the next, in Unix seconds."""
    zone = ZoneInfo(tz)
    return (datetime.combine(day, time(), zone).timestamp(),
            datetime.combine(day + timedelta(days=1), time(), zone).timestamp())


def _local_day(t: float, tz: str) -> date:
    return datetime.fromtimestamp(t, ZoneInfo(tz)).date()


def _ended_days(kept: date | None, own: date | None, today: date) -> list[date]:
    """The ended days that the first check of `today` reconciles, oldest first (`Health._reconcile`): each from `kept`,
    the day the reconciliation was on, to yesterday, the RECONCILE_DAYS before today at most; and `own`, the day of a
    `reconcile` episode still open from before, when it is before today."""
    days = set()
    if kept is not None:
        first = max(kept, today - timedelta(days=RECONCILE_DAYS))
        days |= {first + timedelta(days=n) for n in range((today - first).days)}
    if own is not None and own < today:
        days.add(own)
    return sorted(days)


def _in_range(db: sqlite3.Connection, query: str, prefix: str, *params: object) -> list[sqlite3.Row]:
    """`query`'s rows for the items whose id has `prefix`, `qna:` say, its `{ids}` the id's range, which reads the
    primary key's index rather than every item."""
    return db.execute(query.format(ids=f"id >= '{prefix}' AND id < '{prefix[:-1]};'"), params).fetchall()


def _qna_ids(db: sqlite3.Connection, since: float) -> dict[str, str]:
    """The router rows the `qna:` items stand for, by row id: each card's own, its form's current step, and every step
    that an event of the item since `since` showed as current, so that a form's middle tab, which the item names no
    more, still counts as the form's (§4.3 row 12)."""
    ids: dict[str, str] = {}
    for row in _in_range(db, "SELECT id, json_extract(data, '$.native.router_id') AS step FROM items WHERE {ids}",
                         "qna:"):
        ids[row["id"].removeprefix("qna:")] = row["id"]
        if row["step"]:
            ids.setdefault(row["step"], row["id"])
    for row in db.execute("SELECT DISTINCT target, json_extract(data, '$.native.router_id') AS step FROM events "
                          "WHERE type = 'item' AND target >= 'qna:' AND target < 'qna;' AND at >= ?", (ts(since),)):
        if row["step"]:
            ids.setdefault(row["step"], row["target"])
    return ids


def _chat_ids(db: sqlite3.Connection) -> dict[str, str]:
    """The chats, by each discussion that one binds (C1.2's `native.discussion_ids`)."""
    rows = db.execute("SELECT items.id AS chat, bound.value AS discussion FROM items, "
                      "json_each(items.data, '$.native.discussion_ids') AS bound "
                      "WHERE items.id >= 'chat:' AND items.id < 'chat;'")
    return {row["discussion"]: row["chat"] for row in rows}


# The items that hold a page of the scanner's which is no `page:` item, by their ids' prefixes: a steward's question,
# whose Q line the page paged, and a declared question's `ask:` item, which took the page of its prose question
# (C8.12, "One wait, one row"); and the events of those items, as a condition on an event's target.
_HOLDERS = ("stq:", "ask:")
_HOLDER_EVENTS = "(" + " OR ".join(f"(target >= '{prefix}' AND target < '{prefix[:-1]};')" for prefix in _HOLDERS) + ")"


def _held_pages(db: sqlite3.Connection, since: float) -> dict[str, str]:
    """The pages that a steward's question or a declared question's `ask:` item holds (`_HOLDERS`), by the page's
    key: the one each `stq:` and each `ask:` item shows now, and each that an event of the item since `since`
    showed, since a newer page of the question takes the place of the last. So a Discord receipt for the page that
    an `ask:` item took is matched to that item, and counts neither as `missing` nor toward the `reconcile` notice
    (C8.12, C10.1)."""
    held: dict[str, str] = {}
    for prefix in _HOLDERS:
        for row in _in_range(db, "SELECT id, json_extract(data, '$.native.dedupe_key') AS key FROM items WHERE {ids}",
                             prefix):
            if row["key"]:
                held[row["key"]] = row["id"]
    for row in db.execute("SELECT DISTINCT target, json_extract(data, '$.native.dedupe_key') AS key FROM events "
                          f"WHERE type = 'item' AND {_HOLDER_EVENTS} AND at >= ?", (ts(since),)):
        if row["key"]:
            held.setdefault(row["key"], row["target"])
    return held


def _held_first_in(db: sqlite3.Connection, start: float, end: float) -> set[str]:
    """The keys of the pages that a steward's question or a declared question's `ask:` item holds (`_HOLDERS`) whose
    first showing falls between `start` and `end`: each key that an `stq:` or an `ask:` item's events show, by the
    first event that showed it, so that a question's page counts on the day the app first held it, and a newer page
    of the question on the day it took the place of the last. The events are read from the reconciliation's window,
    the RECONCILE_DAYS before `start`, to `end`, and never all that the log keeps, so a page shown before the window
    counts on the day it was first shown within it, as one whose first event compaction deleted counts on the day of
    its first event kept (the coordinator's ruling on Task 40c)."""
    rows = db.execute("SELECT json_extract(data, '$.native.dedupe_key') AS key, MIN(at) AS first FROM events "
                      f"WHERE type = 'item' AND {_HOLDER_EVENTS} AND at >= ? AND at < ? "
                      "GROUP BY key", (ts(start - RECONCILE_DAYS * DAY), ts(end)))
    return {row["key"] for row in rows if row["key"] and ts(start) <= row["first"] < ts(end)}


def _since_in(db: sqlite3.Connection, prefix: str, start: float, end: float, what: str) -> list[sqlite3.Row]:
    """`what` of each item with `prefix` whose `since` falls between `start` and `end`."""
    return _in_range(db, f"SELECT {what} FROM items WHERE {{ids}} AND since >= ? AND since < ?", prefix, ts(start),
                     ts(end))


def _reconciled(db: sqlite3.Connection, state: StateView, day: date, tz: str) -> dict:
    """The reconciliation of the local `day` (`reconcile_day`), from `state`'s receipts and what the store holds, kept
    in `meta` as that day's, in its own transaction, and returned. Only the receipts sent since `meta.reconcile_from`
    count, and a page key that an earlier receipt names is no page of the app's alone. The day's pages that the app
    holds are the `page:` items that began waiting that day, the steward Q-line pages that its `stq:` items first held
    that day, and the pages of declared questions that its `ask:` items first held that day (`_held_first_in`; the
    coordinator's ruling on Task 36, in 40c; C8.12)."""
    start, end = _day_bounds(day, tz)
    since = meta_get(db, RECONCILE_FROM)
    counted = {key: receipt for key, receipt in state.receipts.items()
               if since is None or receipt.sent_at >= float(since)}
    earlier = state.receipts.keys() - counted.keys()
    pages = {row["key"] for row in _since_in(db, "page:", start, end,
                                             "json_extract(data, '$.native.dedupe_key') AS key") if row["key"]}
    pages |= _held_first_in(db, start, end)
    (menus,) = _since_in(db, "menu:", start, end, "COUNT(*)")[0]
    got = reconcile_day(counted, {row["id"] for row in db.execute("SELECT id FROM items")}, _qna_ids(db, start - DAY),
                        _chat_ids(db), pages - earlier, menus, day, tz, page_items=_held_pages(db, start - DAY))
    with txn(db):
        meta_set(db, DAY_KEY + got["date"], json.dumps(got, separators=(",", ":")))
    return got


# The snapshot (C10.1).

def _whole_minutes(seconds: float) -> int:
    """`seconds`, never below 0, in whole minutes, as seconds."""
    return 60 * int(max(0.0, seconds) // 60)


def _scanner(state: StateView | None, now: float) -> dict:
    """C10.1's `scanner`, from the latest good view of `state.json`: its last pass's completion, whether that pass
    listed every host it tried, its silence at `now` in whole minutes, and the hosts it listed and failed; null and
    empty before any pass is known (CC-3)."""
    p = None if state is None else state.pass_result
    if p is None:
        return {"last_pass_at": None, "last_pass_ok": None, "silent_s": None, "hosts_ok": [], "hosts_failed": []}
    covered = {host_of(where) for where in p.session_ids} | p.failed_hosts
    return {"last_pass_at": ts(p.completed_at), "last_pass_ok": not p.failed_hosts,
            "silent_s": _whole_minutes(now - p.completed_at), "hosts_ok": sorted(covered - p.failed_hosts),
            "hosts_failed": sorted(p.failed_hosts)}


def _open_by_host(db: sqlite3.Connection) -> dict[str, tuple[int, int]]:
    """For each host with any, the rows of the unread stream and those of its blocking run (C2.6's run counts),
    which count nothing that a conductor or a steward asks or says (`lifecycle.said`)."""
    rows = db.execute("SELECT host, COUNT(*) AS rows, SUM(stream = 'blocking') AS blocking FROM items "
                      f"WHERE stream IS NOT NULL AND NOT {SAID_SQL} GROUP BY host")
    return {row["host"]: (row["rows"], row["blocking"]) for row in rows}


def _hosts(hosts: dict[str, HostState], counts: dict[str, tuple[int, int]]) -> list[dict]:
    """C10.1's `hosts`: each host the catalog has tried, in its order, whether its last listing was got and since when,
    and its rows of the unread stream (`_open_by_host`)."""
    return [{"host": host, "reachable": state.reachable, "since": ts(state.since),
             "open_items": counts.get(host, (0, 0))[0], "blocking_items": counts.get(host, (0, 0))[1]}
            for host, state in hosts.items()]


def _unread_sessions(reader: object | None, now: float, boxes: dict[str, tuple[float, str]] | None = None) -> list[dict]:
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
    """C10.1's `executors`, the writes each executor carries now: the router's, cards `sending`; the discussion's,
    John's messages `sending` that no conductor send carries; the conductor route's, its sends still `sending`."""
    (router,) = _in_range(db, "SELECT COUNT(*) FROM items WHERE {ids} AND state = 'sending'", "qna:")[0]
    (discussion,) = db.execute(
        "SELECT COUNT(*) FROM messages WHERE json_extract(data, '$.delivery.state') = 'sending' "
        "AND message_id NOT IN (SELECT message_id FROM conductor_sends WHERE message_id IS NOT NULL)").fetchone()
    (conductor,) = db.execute("SELECT COUNT(*) FROM conductor_sends WHERE state = 'sending'").fetchone()
    return {"router": router, "discussion": discussion, "conductor": conductor}


def _builds(db: sqlite3.Connection, env: str) -> list[dict]:
    """C10.1's `builds`: each active device's build as it last reported it (C6.5), and whether its commit is one that a
    `build-approve` record approved, however long ago, since the prune keeps the newest approval of each build an
    active device runs (`store.KEPT_AUDIT_OPS`), or, on the development gateway, a development build (`dev`); and its
    last refresh as the refresh script's results told it (`builds.last_refreshes`), null before any. A device of
    platform `web` is passed over: its build is its bundle's id, which no approval judges and no refresh installs
    (C9.4, CC-80), and the roster shows it (C6.5)."""
    approved = {body.get("commit") for body in approvals(db, "build-approve")}
    refreshed = last_refreshes(db)
    builds = []
    for device in roster(db):
        if device["state"] != "active" or device["platform"] == "web":
            continue
        build = device["build"] or {}
        commit = build.get("commit")
        builds.append({"device_id": device["device_id"], "name": device["name"], "commit": commit,
                       "profile_expires_at": build.get("profile_expires_at"),
                       "approved": commit is not None and (commit in approved or (env == "dev" and commit == "dev")),
                       "last_refresh": refreshed.get(device["device_id"])})
    return builds


def _web(ctx: Context) -> dict | None:
    """C10.1's `web`: None in `addresses` mode, which serves no page; in `loopback` mode (C0.7) the id of the bundle
    that the gateway serves, as its `build.json` names it (`Bundle.bundle_id`), None where the context has no bundle
    yet or the bundle no id, and `origin`, gateway.toml's, where the page is reached. A page learns of an update from
    a `bundle` that is not its own. Production's id is the one read at the start; development's costs one `stat` of
    `build.json` at each read."""
    if ctx.cfg.listen != "loopback":
        return None
    return {"bundle": None if ctx.bundle is None else ctx.bundle.bundle_id(), "origin": ctx.cfg.origin}


def _proxy(ctx: Context) -> str | None:
    """C10.1's `proxy`: None in `addresses` mode, which reads no forwarded header; in `loopback` mode
    `no_forwarded_address` once a production request has come without the header that hera's nginx always sends (C0.7,
    CC-77; `Context.unforwarded`), until the next start, and `ok` otherwise."""
    if ctx.cfg.listen != "loopback":
        return None
    return "no_forwarded_address" if ctx.unforwarded else "ok"


# The checks (§8.1).

# What John answers at the terminal while a path is paused for want of an approved copy, by the path, in C10.1's
# order: the `router-drift` notice's `{what}` (`_at_the_terminal`). His chat messages and his answers to a steward's
# question go by the gateway's own way meanwhile (C8.17), so they are not named.
_PAUSED_WHAT = {"router": "cards", "conductor": "declared polls", "discussion": "replies to a discussion"}


def _at_the_terminal(paths: list[str]) -> str:
    """The things answered at the terminal while `paths` are paused, as the notice's line lists them: `cards`,
    `cards and declared polls`, `cards, declared polls and replies to a discussion`."""
    named = [_PAUSED_WHAT[path] for path in _PAUSED_WHAT if path in paths] or [_PAUSED_WHAT["router"]]
    return named[0] if len(named) == 1 else ", ".join(named[:-1]) + " and " + named[-1]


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
        self._reconciliation: dict | None = None  # C10.1's `reconciliation`, as it last ran
        self._counts: dict[str, tuple[int, int]] | None = None  # each host's rows of the stream at the last tick
        self._executors: dict | None = None  # C10.1's `executors` at the last tick

    async def evaluate(self, snapshot: Snapshot, now: float) -> None:
        """Run every check over `snapshot`, read at `now`, each in a guard of its own, so that one that fails is logged
        as `health.check_failed` and keeps no other from its turn, after the reads that the snapshot serves until the
        next tick (`_read_for_snapshot`). The first run reads the gateway's commit, off the event loop, and records in
        `meta` when the reconciliation's receipts begin (`RECONCILE_FROM`)."""
        if not self._commit_read:
            self._commit, self._commit_read = await asyncio.to_thread(gateway_commit), True
        if meta_get(self.ctx.db, RECONCILE_FROM) is None:
            with txn(self.ctx.db):
                meta_set(self.ctx.db, RECONCILE_FROM, repr(now))
        self._state, self._hosts = snapshot.state, dict(snapshot.hosts)
        self._sources = {"router_store": snapshot.router_source, "discussion_store": snapshot.discussion_source,
                         "state_json": snapshot.state_source, "stewards": _stewards_source(snapshot.stewards)}
        for name, check in (("snapshot", self._read_for_snapshot), ("scanner-silent", self._scanner_silent),
                            ("host", self._unreachable_hosts), ("pi-unread", self._pi_unread),
                            ("router", self._router_copy), ("breaker", self._breaker), ("reconcile", self._reconcile),
                            ("answer-unsigned", self._unsigned_answers), ("roster-unseen", self._unseen_devices)):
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
        context has none; the executors' writes in hand; each active device's build; the latest reconciliation,
        null before the first; Auto-approve as the store holds it (`settings.auto_approve`; C8.22), one read by
        the store's key, so that every page hears a change of it by its next health frame; and, last, the web
        mode's two, `web`, the bundle served and its origin (`_web`), and
        `proxy`, whether every request came with its forwarded address (`_proxy`), both null in `addresses` mode.
        It is read for every sync and every round of each stream, so what it reads of the store is index-backed, the
        builds' approvals by the audit's index on its op, or served from the engine's last tick: the hosts' rows and
        the executors' writes, the messages' scan among them, as the last check read them (`_read_for_snapshot`), and
        read here only before the first (the coordinator's ruling on Task 36, in 40c)."""
        db, switches = self.ctx.db, self.ctx.switches
        catalog = self.ctx.catalog
        read = self._sources or {}
        kill, breaker = switches.kill_switch_on(), switches.breaker()
        counts = _open_by_host(db) if self._counts is None else self._counts
        return {
            "at": ts(now),
            "gateway": {"env": self.ctx.cfg.env, "commit": self._commit, "started_at": ts(self._started)},
            "scanner": _scanner(self._state, now),
            "hosts": _hosts(self._hosts if catalog is None else catalog.hosts(), counts),
            "sources": {"router_store": read.get("router_store", _NOT_READ),
                        "discussion_store": read.get("discussion_store", _NOT_READ),
                        "state_json": read.get("state_json", _NOT_READ),
                        "catalog": _NOT_READ if catalog is None else catalog.status_of_source(),
                        "stewards": read.get("stewards", _NOT_READ),
                        **_fleet_sources(self.ctx.fleet, now)},
            "unread_sessions": _unread_sessions(self.ctx.pinative, now, self.ctx.boxes_unread),
            "writes": {"enabled": not kill and not breaker["tripped"], "kill_switch": kill, "breaker": breaker,
                       "paused": switches.paused()},
            "router_copy": dict(NO_COPY) if self.ctx.copy is None else self.ctx.copy.status(),
            "notifier": ({**NOTIFIER_OFF, "push": dict(PUSH_OFF)} if self.ctx.notifier is None
                         else self.ctx.notifier.health(now)),
            "executors": _executors(db) if self._executors is None else dict(self._executors),
            "builds": _builds(db, self.ctx.cfg.env),
            "reconciliation": self._reconciliation,
            "auto_approve": settings.auto_approve(db),
            "web": _web(self.ctx),
            "proxy": _proxy(self.ctx),
        }

    def _read_for_snapshot(self, snap: Snapshot, now: float) -> None:
        """The reads of the store that the snapshot serves until the next tick (`snapshot`): each host's rows of the
        stream, which the host check reads too, and the executors' writes in hand."""
        self._counts, self._executors = _open_by_host(self.ctx.db), _executors(self.ctx.db)

    def _scanner_silent(self, snap: Snapshot, now: float) -> None:
        """`scanner-silent` while the scanner's last pass completed 300 s or more ago, or, with no pass known, while the
        gateway has run that long without one."""
        p = None if snap.state is None else snap.state.pass_result
        since = self._started if p is None else p.completed_at
        if now - since >= SILENT_AFTER_S:
            self.notices.open("scanner-silent", now)
        else:
            self.notices.clear("scanner-silent", now)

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
            if not ITEM_ID.fullmatch(_item_id(check, 1)):
                if host not in self._unnamed:
                    self._unnamed.add(host)
                    log_event("health.host_unnamed", host=host)
                continue
            self.notices.open(check, now, host=host, n=n)

    def _pi_unread(self, snap: Snapshot, now: float) -> None:
        """`pi-unread-<host>` once the reader of the Pi and the Claude sessions' own files has failed to read a
        remote for PI_UNREAD_AFTER_S (`readers.pinative.PiNative.failing`: its ssh command timed out, failed,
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
            if now - since < PI_UNREAD_AFTER_S:
                continue
            check = PI_UNREAD + host
            if not ITEM_ID.fullmatch(_item_id(check, 1)):
                if host not in self._unnamed:
                    self._unnamed.add(host)
                    log_event("health.host_unnamed", host=host)
                continue
            self.notices.open(check, now, host=host, time=ts(since))

    def _router_copy(self, snap: Snapshot, now: float) -> None:
        """`router-drift` while the router copy's guard reports drift or a write path is paused for it, which holds
        every path before the first approval, the paths named in C10.1's order; and `router-changed`, which is not
        time-sensitive, while the director has committed changes to the copy's files since the approved commit, with
        its `review-router` action (§12.1)."""
        status = dict(NO_COPY) if self.ctx.copy is None else self.ctx.copy.status()
        paths = [entry["path"] for entry in self.ctx.switches.paused() if entry["cause"] == PAUSE_CAUSE]
        if status["drift"] or paths:
            self.notices.open("router-drift", now, what=_at_the_terminal(paths))
        else:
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

    def _reconcile(self, snap: Snapshot, now: float) -> None:
        """The reconciliation of the local day, after each new `state.json`, and at the first check of a new day, once
        more for each day that has ended since (`_ended_days`): every day from the one the reconciliation was on, which
        `meta.reconcile_day` keeps (RECONCILED_DAY), to yesterday, the RECONCILE_DAYS before today at most, so that the
        days that ended while the gateway was down, across one midnight or several, are reconciled at the next check
        (M15 of the whole-branch review), and the day of a `reconcile` episode still open from before (the coordinator's
        ruling on Task 36, in 40c). The ended days are settled and the day advanced in one transaction, so that a check
        that fails after them settles none of them twice (the reviewer's N2): the episode's own day as `_day_ended`
        says, and the pages missing on the days with no episode of their own told by one notice, which carries their
        total and ends as it begins (`Notices.once`). `reconcile` while today's has pages missing from the app, with
        their number, today's reconciliation made again at each check until it has been made once. A day's notice
        outlives its day while its pages are still missing. Nothing is reconciled before `state.json` has been read
        once."""
        if snap.state is None:
            return
        db, tz = self.ctx.db, self.ctx.cfg.tz
        today = _local_day(now, tz)
        kept = meta_get(db, RECONCILED_DAY)
        if kept != today.isoformat():
            raised = self.notices.opened_at("reconcile")
            own = None if raised is None else _local_day(raised, tz)
            with txn(db):
                gap = 0
                for day in _ended_days(None if kept is None else date.fromisoformat(kept), own, today):
                    final = _reconciled(db, snap.state, day, tz)
                    if day == own:
                        self._day_ended(final, now)
                    else:
                        gap += final["missing"]
                if gap > 0:
                    self.notices.once("reconcile", now, n=gap)
                meta_set(db, RECONCILED_DAY, today.isoformat())
        if (snap.state_changed or self._reconciliation is None
                or self._reconciliation["date"] != today.isoformat()):
            self._reconciliation = _reconciled(db, snap.state, today, tz)
            if self._reconciliation["missing"] > 0:
                self.notices.open("reconcile", now, n=self._reconciliation["missing"])
            else:
                self.notices.clear("reconcile", now)

    def _day_ended(self, final: dict, now: float) -> None:
        """The `reconcile` notice of the day that has ended on which its open episode was raised, `final` the day's
        last reconciliation: the day is reconciled no more, so its count is final and its condition can no longer clear
        (§8.3, §12.10). The episode is kept, with the final number, until John reads it (`Notices.settle`) while pages
        are still missing, and cleared once none is. A day with no episode of its own, its receipts first read after
        its midnight or the gateway down across it, is told by the one notice of the days between (`_reconcile`)."""
        if final["missing"] > 0:
            self.notices.settle("reconcile", now, n=final["missing"])
        else:
            self.notices.clear("reconcile", now)

    def _unsigned_answers(self, snap: Snapshot, now: float) -> None:
        """An `answer-unsigned` notice for each router row whose reply names the app (§12.9, SEC-8) and that no answer
        of the app's accounts for: `app:<device>:<path>:<answer_id>` that no answer of that device and id signs for
        that row (`_judged`); `app:ha:<via>:<answer_id>`, an answer from a notification, where the store holds no
        answer of the pseudo device `ha` and that id to that row's question (C7.7; `_from_cards`); and an `app:`
        reply of neither form. Each row is checked once for each reply, the rows the engine has read at this tick, and
        the pairs checked are kept in `meta.unsigned_checked` (CHECKED_KEY), each with the notice it raised in one
        transaction, so that a restart raises nothing twice (the coordinator's ruling on Task 36, in 40c); a pair is
        forgotten once its row leaves the rows the engine reads, those created in the last 7 days
        (`sources.ROUTER_WINDOW_S`) and those an open item names. A pair that nothing yet refuses, while its row has
        keyed no option or its answer's call of R1 has no outcome recorded, is judged again at the next tick and not
        kept (the residual round's ruling on F6's extras). A store that could not be read is checked at the next tick,
        and a tick that finds nothing new writes nothing."""
        if snap.router_rows is None:
            return
        db = self.ctx.db
        rows = {(row.id, row.reply): row.choice for row in snap.router_rows
                if row.reply and row.reply.startswith("app:")}
        present = set(rows)
        value = meta_get(db, CHECKED_KEY)
        checked = set() if value is None else {(row_id, reply) for row_id, reply in json.loads(value)}
        kept = checked & present
        fresh = sorted(present - kept)
        if not fresh and kept == checked:
            return
        with txn(db):
            signed, unjudged = _judged(db, {key: rows[key] for key in fresh}, now)
            for key in fresh:
                if key in unjudged:
                    continue
                if key not in signed:
                    self.notices.once("answer-unsigned", now, name=self._named(winner_of(key[1])))
                kept.add(key)
            if kept != checked:
                meta_set(db, CHECKED_KEY, json.dumps(sorted([row_id, reply] for row_id, reply in kept),
                                                     separators=(",", ":")))

    def _named(self, who: dict) -> str:
        """The device an unsigned answer was recorded in the name of: an app device by its name in the roster, else by
        its id; a notification's by the iPhone or the Watch it names; and the app itself for a reply out of C8.2's
        form."""
        if who["by"] == "app":
            row = self.ctx.db.execute("SELECT name FROM devices WHERE device_id = ?", (who["device_id"],)).fetchone()
            return f"device {who['device_id']}" if row is None else row["name"]
        if who["by"] == "ha":
            return VIA_WORDS.get(who["via"], who["via"])
        return "app"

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


def _judged(db: sqlite3.Connection, keys: dict[tuple[str, str], int | None],
            now: float) -> tuple[set[tuple[str, str]], set[tuple[str, str]]]:
    """Of `keys`, the router rows' `(row, reply)` pairs, each with the option the router keyed for its row
    (`RouterRow.choice`, from `submissions`) or None, those whose `app:<device>:<path>:<answer_id>` reply an answer of
    the app's signs, with those whose `app:ha:<via>:<answer_id>` reply is an answer from a notification that the
    store holds (`_from_cards`, C7.7), and those that are judged again later; every other is unsigned.

    An answer signs (the coordinator's ruling on Task 36, in 40c, and the residual round's on F6's extras): an `answer`
    record of that device and id, or for a reply by the path `text` the Reply's `reply` record and by the path `chat`
    the held Chat's `chat` record, each named by its `message_id` (`_SIGNED_BY`; C3.3, C8.8), so that the gateway's
    own R6 and R8 writes are signed as its answers are, and a path is signed by no other op's record;
    whose verdict is `accepted` and whose target is that row's item, `qna:<row>`, or the
    form's item that showed the row as its current step over the router rows' window (`_qna_ids`), so that a reply
    copied onto another row is signed by nothing; that the gateway applied after the first such record, a `hold-apply`
    or `calling` record of the answer following it (`_APPLIED_OPS`), since R1 is called for an answer only once its
    hold is applied, so that a reply seen while the answer is still held is one that no call of the gateway's wrote,
    and is unsigned at once, no premature signature kept (the whole-branch review's F6); which the audit does not show
    undone after that first record; whose calls of R1 none was a replay, `replayed` true on its outcome's record, since
    the gateway calls R1 a second time only after a `publishing` refusal, which writes no reply, so that a replay is a
    reply that another process wrote first in the answer's name; and whose own choice, the option its row of `answers`
    carries, is the one that the router keyed for the row, which a reply that another process wrote with another
    option is not; a Reply's or a held Chat's is the number of the row that the snapshot marked when the write was
    accepted, compared wherever its row of `answers` holds one. The audit names an undone answer by the record that
    ended its hold untaken, whose `device_id` and
    `answer_id` are the answer's (`_UNDONE_OPS`): `hold-cancel`, John's Undo (C3.3), and `hold-drop`, the gateway's
    Not sent, after which R1 was never called for it, an applied hold's included. Once undone an answer stays so, a
    replay's record after the undo included, since a replay places no hold again.

    An answer that was kept for another try with nothing sent (C8.21), an `answer-wait` or `answer-undelivered`
    record of it with no call of R1 begun after it, signs nothing either: the gateway wrote no reply in its name.

    A pair that none of these refuses is judged again later, and not signed yet, while its row has keyed no option, as
    while R1 is at work, or once it failed before it keyed one, or while its answer's newest call of R1 has no outcome
    recorded, or no call was made: what keys the row, and the call's `replayed`, may yet refuse it."""
    whose = {key: winner_of(key[1]) for key in keys}
    named = {key: who for key, who in whose.items() if who["by"] == "app"}
    cards = {key: who["answer_id"] for key, who in whose.items() if who["by"] == "ha"}
    if not named and not cards:
        return set(), set()
    steps = _qna_ids(db, now - ROUTER_WINDOW_S)
    signed, unjudged = _from_cards(db, cards, steps), set()
    answers = {key: (who["device_id"], who["answer_id"]) for key, who in named.items()}
    if not answers:
        return signed, unjudged
    ids = json.dumps(sorted({answer_id for _, answer_id in answers.values()}))
    accepted: dict[tuple[str, str, str], list[tuple[int, object]]] = {}  # by device, id and the record's op
    for row in db.execute("SELECT seq, op, device_id, COALESCE(answer_id, message_id) AS answer_id, body FROM audit "
                          "WHERE (op = 'answer' AND answer_id IN (SELECT value FROM json_each(?1))) OR "
                          "(op IN ('reply', 'chat') AND message_id IN (SELECT value FROM json_each(?1))) ORDER BY seq",
                          (ids,)):
        body = json.loads(row["body"])
        if body.get("verdict") == "accepted":
            accepted.setdefault((row["device_id"], row["answer_id"], row["op"]), []).append(
                (row["seq"], body.get("target")))
    undone = {(row["device_id"], row["answer_id"]): row["seq"] for row in db.execute(
        "SELECT device_id, answer_id, MAX(seq) AS seq FROM audit WHERE op IN (SELECT value FROM json_each(?)) "
        "AND answer_id IN (SELECT value FROM json_each(?)) GROUP BY device_id, answer_id",
        (json.dumps(_UNDONE_OPS), ids))}
    # An answer that was kept for another try with nothing sent (C8.21): the seq of its newest such record. While no
    # call of R1 was begun after it, no call of the gateway's wrote a reply in its name, as after a `hold-drop`.
    kept = {(row["device_id"], row["answer_id"]): row["seq"] for row in db.execute(
        "SELECT device_id, answer_id, MAX(seq) AS seq FROM audit WHERE op IN (SELECT value FROM json_each(?)) "
        "AND answer_id IN (SELECT value FROM json_each(?)) GROUP BY device_id, answer_id",
        (json.dumps(_KEPT_OPS), ids))}
    called: dict[tuple[str, str], int] = {}  # the seq of the answer's newest call of R1 begun
    applied: dict[tuple[str, str], int] = {}
    replayed: set[tuple[str, str]] = set()
    heard: dict[tuple[str, str], bool] = {}  # whether the answer's newest call of R1 has its outcome recorded
    for row in db.execute("SELECT seq, op, device_id, answer_id, json_extract(body, '$.status') AS status, "
                          "json_extract(body, '$.replayed') AS replayed FROM audit "
                          "WHERE op IN (SELECT value FROM json_each(?)) "
                          "AND answer_id IN (SELECT value FROM json_each(?)) ORDER BY seq",
                          (json.dumps(_APPLIED_OPS), ids)):
        answer = (row["device_id"], row["answer_id"])
        if row["op"] == "hold-apply" or row["status"] == CALLING:
            applied[answer] = max(row["seq"], applied.get(answer, 0))
        if row["op"] == "router-call":
            heard[answer] = row["status"] != CALLING
            if row["status"] == CALLING:
                called[answer] = row["seq"]
            if row["replayed"] == 1:
                replayed.add(answer)
    chosen = {(row["device_id"], row["answer_id"], row["op"]): row["choice"] for row in db.execute(
        "SELECT device_id, answer_id, op, json_extract(payload, '$.choice') AS choice FROM answers "
        "WHERE op IN ('answer', 'reply', 'chat') AND answer_id IN (SELECT value FROM json_each(?))", (ids,))}
    for key, answer in answers.items():
        targets = {"qna:" + key[0], steps.get(key[0])}
        op = _SIGNED_BY[named[key]["path"]]
        records = [seq for seq, target in accepted.get((*answer, op), ()) if target in targets]
        keyed, own = keys[key], chosen.get((*answer, op))
        other_row = keyed is not None and own != str(keyed) and not (op != "answer" and own is None)
        if (not records or not undone.get(answer, 0) < min(records) < applied.get(answer, 0)
                or answer in replayed or other_row or kept.get(answer, 0) > called.get(answer, 0)):
            continue
        if keyed is None or not heard.get(answer, False):
            unjudged.add(key)
        else:
            signed.add(key)
    return signed, unjudged


def _from_cards(db: sqlite3.Connection, cards: dict[tuple[str, str], str],
                steps: dict[str, str]) -> set[tuple[str, str]]:
    """Of `cards`, the router rows' `(row, reply)` pairs whose reply is `app:ha:<via>:<answer_id>`, each with that
    `answer_id`, those that are the gateway's own (C7.7): the store holds the answer (`ha`, `<answer_id>`), op
    `answer`, which the intake keeps for each tap of an answer button that it accepted and for nothing else
    (`api.ha`), and that answer's target is the row's item, `qna:<row>`, or the form's item that showed the row as
    its current step (`steps`, `_qna_ids`), as an app's answer is judged, so that a reply copied onto another row is
    signed by nothing. An answer from a notification has no hold and no device's signature, so nothing of the audit
    is read for it, and none waits to be judged again: the gateway makes the `answer_id` and binds it in `answers`
    before it calls R1, which alone writes the reply."""
    if not cards:
        return set()
    held = {row["answer_id"]: row["target"] for row in db.execute(
        "SELECT answer_id, target FROM answers WHERE device_id = ? AND op = 'answer' "
        "AND answer_id IN (SELECT value FROM json_each(?))", (HA_DEVICE, json.dumps(sorted(set(cards.values())))))}
    return {key for key, answer_id in cards.items()
            if answer_id in held and held[answer_id] in ("qna:" + key[0], steps.get(key[0]))}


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


def measurements(db: sqlite3.Connection, tz: str, now: float, days: int) -> dict:
    """What `agent-inbox report` prints (§16.1), over the last `days` days before `now`: `resolve_times`, for each
    source the closed items (C1.4) that left the stream in that time, their number and the median and p90 of the
    seconds from `since` to `reason.at`; `prose_waits`, the waits of the idle prose questions that began waiting in
    it and wait no more, with how many still wait (`_prose_waits`); `noise`, the Not a question reports made in it;
    `missed_menus`, the menus the scanner missed that began in it; `risk`, the items that began in it and ask something
    (all but notices), with each level's count, the protected share and the rules that fired, the most frequent first;
    `reconciliation`, each kept day's reconciliation from the local day the time began, oldest first; and
    `steward_lines`, the decision-89 signal's counts of the stewards' lines first read in it (`stewardlines.report`,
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
    (menus,) = _in_range(db, "SELECT COUNT(*) FROM items WHERE {ids} AND since >= ?", "menu:", ts(start))[0]
    levels: Counter[str] = Counter()
    rules: Counter[str] = Counter()
    for row in db.execute("SELECT json_extract(data, '$.risk.level') AS level, "
                          "json_extract(data, '$.risk.rule') AS rule FROM items WHERE kind != 'notice' AND since >= ?",
                          (ts(start),)):
        levels[row["level"]] += 1
        if row["rule"] is not None:
            rules[row["rule"]] += 1
    asking = sum(levels.values())
    kept = db.execute("SELECT value FROM meta WHERE key >= ? AND key <= ? ORDER BY key",
                      (DAY_KEY + _local_day(start, tz).isoformat(), DAY_KEY + _local_day(now, tz).isoformat()))
    return {
        "resolve_times": {source: _spread(waits) for source, waits in sorted(by_source.items())},
        "prose_waits": {**_spread(prose_ended), "waiting": prose_waiting},
        "noise": {"count": noise},
        "missed_menus": menus,
        "risk": {"items": asking, "protected": levels["protected"], "risky": levels["risky"],
                 "share_protected": percent(levels["protected"], asking),
                 "by_rule": dict(sorted(rules.items(), key=lambda item: (-item[1], item[0])))},
        "reconciliation": [json.loads(row["value"]) for row in kept],
        "steward_lines": stewardlines.report(db, start),
    }
