"""The sender (design §9.5; C7.5, C7.7, C7.8, C7.9; CC-65): the queue of what is owed to Home Assistant, which the
store keeps in `ha_queue`, and the one place that posts it.

A row of the queue says what to post and holds none of it: the tag, what it is (an item's own notification, a
replacement, the summary or a clear), the level a card's place gave it, the code and the values of a replacement's
line, and when it was wanted. It holds no nonce and no text of an item: the caller's `compose` makes the body, and
issues its nonces, at each attempt, so a restart loses nothing and nothing secret waits on disk. Posts go one at a
time, in the order wanted; one that is not accepted keeps its place and is tried again after 5, 10, 20 and 40 s and
then every 60 s, and nothing behind it goes meanwhile. An attempt that ends in any error of its own, its body's
making among them, is an attempt not accepted, with the cause `error`: it is counted and backed off as any other, so
that no error can have the head tried at every step or keep an outage from being said.

Each body that Home Assistant accepts is written at once and in one transaction: its tag's `notifications` row and
the item's `notified` (C7.5), the day's count (C7.8), and one `ha-notify` record; and each row dropped unposted is
such a record too (C7.7). An attempt that failed is none: it is one log line, which names the tag, what the row was
and the cause, and nothing of a body. Where the store does not take the record of a body that was accepted, a store
that is full or locked, the sender keeps it in memory and tries the record alone again, after the same waits, and
posts nothing meanwhile: that body is on the phone, and it is never posted a second time for want of its record,
short of a restart.

The sender keeps what it knows of Home Assistant under three keys of `meta`, so that every instance of it agrees and
a restart keeps them: the day's count; C7.8's outage, which opens when a post has gone unaccepted through 120 s or a
start finds notifications unsent, and ends with the first post accepted, or when the queue has emptied with none,
since no post is unaccepted then; and `ha-down`'s time (C7.9), the failure or the failed-notify report that opened
it. Which items notify, and what an outage does to those queued, is the policy's: it gives the sender its `compose`
and its `on_outage`."""
import json
import sqlite3
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.health import Notices
from agent_inbox.logrule import log_event
from agent_inbox.notify.compose import buttons_served, encode
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.store import meta_get, meta_set, notification, set_notified, txn

if TYPE_CHECKING:  # the context will name the notifier, so its module is imported only for the annotations
    from agent_inbox.context import Context

RETRY_S = (5.0, 10.0, 20.0, 40.0)  # C7.9: a post that is not accepted is tried again after each of these in turn
RETRY_THEN_S = 60.0  # C7.9: and then this often
DOWN_AFTER_S = 120.0  # C7.9: `ha-down` opens once a post has gone unaccepted this long since its first failure
REPORT_DOWN_S = 600.0  # C7.9: and stays open this long after a report read as `notify_failed` (C7.4)
LIMIT = 500  # C7.8: the relay's limit for a device in a day, which C10.1's `notifier.limit` says
SUMMARIES_FROM = 300  # C7.8: the mode `summaries`, from this many bodies accepted in a UTC day
HEALTH_ONLY_FROM = 450  # C7.8: the mode `health_only`

_WHATS = ("item", "replacement", "summary", "clear")  # C7.9: what a row of the queue is to post

DAY_KEY = "ha_day"  # meta: the day's count, `{"day": "<UTC date>", "n": <bodies accepted that day>}`
# meta: Home Assistant's outage (C7.8), `{"open", "failed_at", "ended_at"}`: whether one is open; while unaccepted
# posts hold it open, the first failure of their run, null for one that a start alone opened; and when the last one
# ended, null before any has.
OUTAGE_KEY = "ha_outage"
# meta: `ha-down` (C7.9), `{"since", "report_at"}`: the failure or the report that opened the episode, which is its
# time while either condition holds and is left as it was once neither does; and the arrival of the latest report
# read as a failed notify.
DOWN_KEY = "ha_down"
_NO_OUTAGE = {"open": False, "failed_at": None, "ended_at": None}
_NEVER_DOWN = {"since": None, "report_at": None}


@dataclass(frozen=True)
class Composed:
    """One body, made for one attempt: `body` as C7.2 has it, the hashes of the nonces its buttons carry, for the
    audit, and, for an item's own notification, the item's id and its `display_digest` as the body shows it."""
    body: dict
    nonce_hashes: tuple[str, ...] = ()
    item_id: str | None = None
    display_digest: str | None = None


# What makes a row's body: a row of the queue and the time, to the body to post now; None for a row that is no longer
# wanted, which is then dropped unposted (C7.9).
Compose = Callable[[sqlite3.Row, float], Composed | None]


def drop_queue(db: sqlite3.Connection, now: float, *, tag: str | None = None,
               what: str | None = None) -> list[sqlite3.Row]:
    """Drop the queue's rows unposted, those of `tag` and those that are `what` where either is given, in the caller's
    transaction, and return them, oldest first. Each is one `ha-notify` record with the result `dropped` (C7.7)."""
    with txn(db):
        rows = db.execute("SELECT * FROM ha_queue WHERE (:tag IS NULL OR tag = :tag) AND (:what IS NULL OR "
                          "what = :what) ORDER BY id", {"tag": tag, "what": what}).fetchall()
        for row in rows:
            _drop(db, row, now)
    return rows


def _drop(db: sqlite3.Connection, row: sqlite3.Row, now: float) -> None:
    """In the caller's transaction: take `row` out of the queue unposted, and say so in the audit. Nothing was
    composed for it, so the record has no nonce, and its level is the row's own, a card's."""
    db.execute("DELETE FROM ha_queue WHERE id = ?", (row["id"],))
    append_audit(db, _record(row, now, level=row["level"], nonce_hashes=(), result="dropped"), now)


def _record(row: sqlite3.Row, now: float, *, level: str | None, nonce_hashes: tuple[str, ...], result: str) -> dict:
    """The `ha-notify` record of `row` (C7.7): its tag, what it was, the level, the hashes of the nonces its body
    carried, and the result, `sent` or `dropped`. It is no device's."""
    return audit_body("ha-notify", now, device_id=None, tag=row["tag"], what=row["what"], level=level,
                      nonces=list(nonce_hashes), result=result)


def _utc_day(now: float) -> str:
    return datetime.fromtimestamp(now, UTC).date().isoformat()


class Sender:
    """The queue and its one poster. `compose` makes a row's body at each attempt; `post` gives one body, as it is
    posted, to the webhook, and raises `NotAccepted` when it was not taken; `on_outage(now)` is told when an outage
    of Home Assistant's opens (C7.9), in the transaction that opens it. The three are plain attributes, which a
    caller may replace."""

    def __init__(self, ctx: Context, compose: Compose, post: Callable[[bytes], Awaitable[None]], *,
                 on_outage: Callable[[float], None] = lambda now: None) -> None:
        self.ctx = ctx
        self.compose = compose
        self.post = post
        self.on_outage = on_outage
        self.notices = Notices(ctx)
        # What the store would not take, kept here until it does (F6 of the notifier's whole-branch review): the body
        # that Home Assistant accepted and whose record failed, with its row and the moment it was accepted; how many
        # writes of the sender's have failed in a row; and the moment before which a pump tries nothing, the next of
        # C7.9's waits after each of them. A restart forgets all three.
        self._owed: tuple[sqlite3.Row, Composed, float] | None = None
        self._store_failures = 0
        self._not_before = 0.0

    # The queue (C7.9).

    def enqueue(self, tag: str, what: str, now: float, *, level: str | None = None, line: dict | None = None) -> None:
        """Queue one post under `tag`, wanted at `now`, in the caller's transaction: `what` is `item`, with the
        `level` of its place, `replacement`, with `line` the code of its line of C11.5 and what that line takes,
        `summary` or `clear`. The queue keeps one card a tag: an `item` row takes the place of a queued `item` row
        of its tag, which keeps its place in the order and its run of failures and takes the new level; and a
        `replacement` removes one, dropped unposted, since the line is all that is wanted of the tag now. At most one
        `summary` row and one `clear` row stand for a tag: a second leaves the first as it is. Anything else as
        `what` is a ValueError."""
        if what not in _WHATS:
            raise ValueError(f"a row of the queue is an item, a replacement, a summary or a clear, not {what!r}")
        db = self.ctx.db
        line_text = None if line is None else json.dumps(line, separators=(",", ":"))
        with txn(db):
            if what == "replacement":
                drop_queue(db, now, tag=tag, what="item")
            elif what == "item":
                if db.execute("UPDATE ha_queue SET level = ?, line = ? WHERE tag = ? AND what = 'item'",
                              (level, line_text, tag)).rowcount:
                    return
            elif db.execute("SELECT 1 FROM ha_queue WHERE tag = ? AND what = ?", (tag, what)).fetchone() is not None:
                return
            db.execute("INSERT INTO ha_queue (tag, what, level, line, wanted_at, attempts, next_at) "
                       "VALUES (?, ?, ?, ?, ?, 0, ?)", (tag, what, level, line_text, now, now))

    def queued(self, what: str | None = None) -> list[sqlite3.Row]:
        """The queue's rows, or those that are `what`, oldest first."""
        return self.ctx.db.execute("SELECT * FROM ha_queue WHERE (:what IS NULL OR what = :what) ORDER BY id",
                                   {"what": what}).fetchall()

    def drop(self, *, tag: str | None = None, what: str | None = None) -> list[sqlite3.Row]:
        """`drop_queue` at the context's clock: the rows removed, in the caller's transaction."""
        return drop_queue(self.ctx.db, self.ctx.clock.now(), tag=tag, what=what)

    async def pump(self, now: float) -> int:
        """Post what is due, one body at a time in the order wanted, and return how many Home Assistant accepted.

        The queue's oldest row is taken while its `next_at` has come by `now`, the step's time. A replacement or a
        clear for a tag under which nothing was ever accepted, and a row that `compose` gives no body for, is dropped
        unposted. An accepted body is written (`_accepted`) and the next row tried. A refused one ends the round,
        since posts go in order: its row keeps its place for its next attempt (`_refused`). So does an attempt that
        any error ends, in the making of the body or in the post, with the cause `error`: nothing but a cancellation
        leaves an attempt uncounted. Whatever the round did, an attempt due or not, the head's run of failures is
        then looked at for the outage it may open, and an outage with nothing left queued is ended (`_watch`).

        What an attempt came to is stamped with the clock's time when it ended, not the step's: a post may take its
        10 s, and several may go in one round, so the waits of C7.9 run from the refusal, and `last_at`, the record
        and a nonce's issue from the moment each was (`_moment`).

        A body goes to `post` with no transaction of the sender's open: `compose` has written what it issued by
        then, and what the post came to is written after it. Where that write fails for an accepted body, the body
        is kept and its record alone is tried again at later pumps, before anything else is posted (`_recorded`);
        and while a write of the sender's has just failed, a pump before the next of C7.9's waits does nothing."""
        db = self.ctx.db
        accepted = 0
        if now < self._not_before:
            return accepted
        if self._owed is not None:
            if not self._recorded(*self._owed, now):
                return accepted
            accepted += 1
        while (row := self._head()) is not None and row["next_at"] <= now:
            try:
                wanted = row["what"] not in ("replacement", "clear") or self._card_stands(row["tag"])
                composed = self.compose(row, self._moment(now)) if wanted else None
                body = None if composed is None else encode(composed.body)
            except Exception as error:
                self._refused(row, self._moment(now), "error", error)
                break
            if composed is None:
                with txn(db):
                    _drop(db, row, self._moment(now))
                continue
            try:
                await self.post(body)
            except NotAccepted as refusal:
                self._refused(row, self._moment(now), refusal.cause)
                break
            except Exception as error:
                self._refused(row, self._moment(now), "error", error)
                break
            if not self._recorded(row, composed, self._moment(now), now):
                break
            accepted += 1
        self._watch(self._moment(now))
        return accepted

    def at_start(self, now: float) -> int:
        """What a start does with the queue it finds (C7.9), and the number of its rows other than clears: every row
        falls due at `now`, whatever its last attempt left it; and with any row other than a clear, the event
        `ha-unsent` is raised, its `{n}` their number, and Home Assistant's outage opens, or stays open, with
        `on_outage(now)` told, as when unaccepted posts open one."""
        db = self.ctx.db
        with txn(db):
            db.execute("UPDATE ha_queue SET next_at = ?", (now,))
            n = db.execute("SELECT COUNT(*) FROM ha_queue WHERE what != 'clear'").fetchone()[0]
            if n:
                self.notices.once("ha-unsent", now, n=n)
                self._open_outage(now, None)
        return n

    # The day (C7.8).

    def sent_today(self, now: float) -> int:
        """The notify bodies that Home Assistant accepted in the UTC day of `now`: an item's, a replacement and a
        summary alike, and no clear (C7.8, C10.1). The store keeps it, so a restart does."""
        kept = meta_get(self.ctx.db, DAY_KEY)
        day = {} if kept is None else json.loads(kept)
        return day["n"] if day.get("day") == _utc_day(now) else 0

    def mode(self, now: float) -> str:
        """C7.8's mode at `now`, by the day's count: `normal`, `summaries` from 300, `health_only` from 450."""
        n = self.sent_today(now)
        return "health_only" if n >= HEALTH_ONLY_FROM else "summaries" if n >= SUMMARIES_FROM else "normal"

    # The outage and `ha-down` (C7.8, C7.9).

    def outage(self) -> bool:
        """Whether Home Assistant's outage, as C7.8 reads it, is open: from its opening, by 120 s of unaccepted posts
        or by a start that found notifications unsent, until a post is accepted or nothing is left queued. A report
        opens none."""
        return self._outage()["open"]

    def outage_ended_at(self) -> float | None:
        """When the last outage ended, by a post accepted or by the queue's emptying; None while none has."""
        return self._outage()["ended_at"]

    def note_failed_report(self, now: float) -> None:
        """A report read as `notify_failed` came at `now` (C7.4): `ha-down` is open for the 600 s from it (C7.9). It
        is the episode's time where it opens the episode, and changes nothing of that time where one is open."""
        db = self.ctx.db
        with txn(db):
            since = self.down_since(now)
            meta_set(db, DOWN_KEY, json.dumps({"since": now if since is None else since, "report_at": now}))

    def down_since(self, now: float) -> float | None:
        """C7.9's `{time}` of `ha-down` and C10.1's `notifier.since`: the first failure of the unaccepted posts, or
        the arrival of the failed-notify report, whichever opened the episode; None while it is not open, which is
        while neither holds: no post has gone unaccepted through 120 s, and no such report came within the 600 s
        before `now`."""
        down = self._down()
        reported = down["report_at"] is not None and now - down["report_at"] < REPORT_DOWN_S
        return down["since"] if reported or self._outage()["failed_at"] is not None else None

    def check_down(self, now: float) -> None:
        """Bring the `ha-down` notice up to C7.9's two conditions at `now`: opened with the episode's time where one
        holds, kept while one does, and cleared, `Running again`, once neither does. Called at every step, it writes
        nothing while nothing changes."""
        since = self.down_since(now)
        if since is None:
            self.notices.clear("ha-down", now)
        else:
            self.notices.open("ha-down", now, time=ts(since))

    # What follows is the sender's own.

    def _head(self) -> sqlite3.Row | None:
        """The queue's oldest row, the one whose turn it is."""
        return self.ctx.db.execute("SELECT * FROM ha_queue ORDER BY id LIMIT 1").fetchone()

    def _card_stands(self, tag: str) -> bool:
        """Whether a body was ever accepted under `tag`, so that a replacement or a clear has something to act on."""
        row = notification(self.ctx.db, tag)
        return row is not None and row["count"] > 0

    def _accepted(self, row: sqlite3.Row, composed: Composed, now: float) -> None:
        """Home Assistant took `row`'s body at `now`. In one transaction: the row leaves the queue; the tag's
        `notifications` row, and with it the item's `notified`, says what now stands on the phone (C7.5); the day's
        count grows, but for a clear; the `ha-notify` record is written; and an open outage ends. Then the bus is
        told, since the item changed.

        A notify body gives the row its level and its buttons, the latest's, and counts: a card or the summary with
        the result `sent`, the time of the first body accepted under the tag kept, no clear standing, and the digest
        the body shows; a replacement, which has no button, with `replaced`. A clear sets `cleared` and its time and
        leaves the rest. A row that stands keeps its item, and a new one takes the body's, none for the summary. A
        body accepted after its row was dropped, as by a revocation in mid-post, is written all the same: it is on
        the phone."""
        db, tag, what, body = self.ctx.db, row["tag"], row["what"], composed.body
        with txn(db):
            db.execute("DELETE FROM ha_queue WHERE id = ?", (row["id"],))
            stands = notification(db, tag)
            if what == "clear":
                level, fields = None, {"result": "cleared", "cleared_at": now}
            else:
                level, count = body["level"], 0 if stands is None else stands["count"]
                fields = {"level": level, "buttons": buttons_served(body), "last_at": now, "count": count + 1,
                          "result": "replaced" if what == "replacement" else "sent"}
                if what != "replacement":
                    fields.update(first_at=stands["first_at"] if count else now, cleared_at=None,
                                  display_digest=composed.display_digest)
                meta_set(db, DAY_KEY, json.dumps({"day": _utc_day(now), "n": self.sent_today(now) + 1}))
            set_notified(db, tag, composed.item_id if stands is None else stands["item_id"], now, self.ctx.tag_key,
                         **fields)
            append_audit(db, _record(row, now, level=level, nonce_hashes=composed.nonce_hashes, result="sent"), now)
            self._end_outage(now)
        self.ctx.bus.notify()

    def _moment(self, now: float) -> float:
        """The time of what has just happened in a pump begun at `now`: the clock's, which a post that took its time
        has moved on, and never earlier than the step's own."""
        return max(now, self.ctx.clock.now())

    def _recorded(self, row: sqlite3.Row, composed: Composed, at: float, now: float) -> bool:
        """Write that Home Assistant took `row`'s body at `at` (`_accepted`), and say whether the store took it.
        Where it did not, whatever the write raised, the body is kept with its row and its time, so that the next
        pump tries this record again and posts nothing before it, the pumps are held off for the next of C7.9's
        waits (`_hold`), and one log line says the tag, what the row was and the error's class. The record is the
        same however late it is written: the time is the acceptance's."""
        try:
            self._accepted(row, composed, at)
        except Exception as error:
            self._owed = (row, composed, at)
            self._hold(self._moment(now))
            log_event("ha.record_failed", tag=row["tag"], what=row["what"], error=type(error).__name__.lower())
            return False
        self._owed, self._store_failures, self._not_before = None, 0, 0.0
        return True

    def _hold(self, now: float) -> None:
        """A write of the sender's failed at `now`: no pump tries anything before the next of C7.9's waits, 5, 10, 20
        and 40 s and then 60 s, by the failures in a row. It is kept in memory, the store being what failed."""
        wait = RETRY_S[self._store_failures] if self._store_failures < len(RETRY_S) else RETRY_THEN_S
        self._store_failures += 1
        self._not_before = now + wait

    def _refused(self, row: sqlite3.Row, now: float, cause: str, error: Exception | None = None) -> None:
        """`row`'s body was not accepted at `now`, refused by Home Assistant or ended by `error`, an error of the
        attempt's own (`cause` is then `error`): the row keeps its place, with one attempt more, the first failure
        of its run kept, and its next attempt after the next of C7.9's waits. The log says the tag, what the row was
        and the cause, with the error's class where there is one, and nothing else; the audit says nothing of an
        attempt that failed. Where the store does not take the row's change, the wait is kept in memory instead
        (`_hold`), so that the head is not tried again at the next step."""
        wait = RETRY_S[row["attempts"]] if row["attempts"] < len(RETRY_S) else RETRY_THEN_S
        try:
            with txn(self.ctx.db):
                self.ctx.db.execute("UPDATE ha_queue SET attempts = attempts + 1, next_at = ?, "
                                    "first_failed_at = COALESCE(first_failed_at, ?) WHERE id = ?",
                                    (now + wait, now, row["id"]))
        except Exception:
            self._hold(now)
        else:
            self._store_failures = 0
        failed = {} if error is None else {"error": type(error).__name__.lower()}
        log_event("ha.post_failed", tag=row["tag"], what=row["what"], cause=cause, **failed)

    def _watch(self, now: float) -> None:
        """Open the outage, once, when the post whose turn it is has gone unaccepted through 120 s since the first
        failure of its run (C7.9): that failure is then `ha-down`'s. And end an open one when nothing is queued: the
        rows that failed were dropped unposted, their items gone from the stream, so no post is unaccepted any more
        and no later one need be accepted first (M3 of the whole-branch review). It ends as by an accepted post,
        with its return's 180 s (C7.8), and the upkeep then clears `ha-down` unless a failed report holds it."""
        head = self._head()
        if head is None:
            if self._outage()["open"]:
                with txn(self.ctx.db):
                    self._end_outage(now)
            return
        if head["first_failed_at"] is None or now - head["first_failed_at"] < DOWN_AFTER_S:
            return
        if self._outage()["failed_at"] is None:
            with txn(self.ctx.db):
                self._open_outage(now, head["first_failed_at"])

    def _open_outage(self, now: float, failed_at: float | None) -> None:
        """In the caller's transaction: Home Assistant's outage is open from `now`, and `on_outage(now)` is told, so
        that what it does with the queued cards is done with the opening or not at all. `failed_at` is the first
        failure of the unaccepted posts that open it, which is `ha-down`'s time unless a report has the episode open
        already; None for a start's, which is no `ha-down` (C7.9) and leaves an open outage's failure as it was."""
        db, outage = self.ctx.db, self._outage()
        if failed_at is None:
            failed_at = outage["failed_at"]
        elif self.down_since(now) is None:
            meta_set(db, DOWN_KEY, json.dumps({**self._down(), "since": failed_at}))
        meta_set(db, OUTAGE_KEY, json.dumps({"open": True, "failed_at": failed_at, "ended_at": outage["ended_at"]}))
        self.on_outage(now)

    def _end_outage(self, now: float) -> None:
        """In the caller's transaction: an open outage ends at `now`, and with it what unaccepted posts held of
        `ha-down`. Nothing is written while none is open."""
        if self._outage()["open"]:
            meta_set(self.ctx.db, OUTAGE_KEY, json.dumps({"open": False, "failed_at": None, "ended_at": now}))

    def _outage(self) -> dict:
        kept = meta_get(self.ctx.db, OUTAGE_KEY)
        return _NO_OUTAGE if kept is None else json.loads(kept)

    def _down(self) -> dict:
        kept = meta_get(self.ctx.db, DOWN_KEY)
        return _NEVER_DOWN if kept is None else json.loads(kept)
