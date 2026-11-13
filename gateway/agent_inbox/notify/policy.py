"""The notifier's policy (design §9.1, §9.2, §12.11; C7.8; CC-57, CC-64). Its first part: which items notify, the
20 s that each waits first, what presence holds back, and what turning the notifier on does to what was already
waiting. Its second: what a blocking item that falls due gets, a place of its group's window and so a notification of
its own, or a part in the one summary, by the day's mode.

What the policy remembers of an item is its row of `ha_arrivals`, beside the queue and outside the item as it is
served, so that a restart loses none of it: `seen_at`, the moment the store was first seen to hold the item in the
unread stream as one that notifies, from which its 20 s run; `held`, once presence has held it back; and `state`,
`waiting` until the item falls due or never will, and `settled` from then on. A row is never made `waiting` again,
which is why an item notifies once: one that comes back into the stream finds its row settled.

The rest of what it remembers is under keys of `meta`. The moment the notifier last turned on is `ha_on_since`,
absent while it is off: whatever was in the stream at that moment, with a row or without one, is settled then and
never falls due. The windows still open are `ha_windows`. And `ha_summary_owed` is there while the mode
`health_only` has held a summary back.

An item that joins the summary is told from the others by its `notifications` row, whose `result` is `summarized`:
the summary counts those of them that are still in the unread stream, each time its body is made. The summary's own
row, under its own tag, says when Home Assistant last accepted one and whether it stands on the phone.
"""
import json
import sqlite3
from typing import TYPE_CHECKING

from agent_inbox.clock import parse_ts
from agent_inbox.model import group_of, summary_tag
from agent_inbox.notify.compose import compose_summary
from agent_inbox.readers import catalog
from agent_inbox.store import get_item, meta_get, meta_set, notification, set_notified, txn

if TYPE_CHECKING:  # the context names the notifier, and the notifier's sender is what a due item is queued with
    from agent_inbox.context import Context
    from agent_inbox.notify.sender import Sender

DEBOUNCE_S = 20.0  # C7.8: an item's notification falls due this long after its arrival
PRESENCE_S = 60.0  # C7.8, CC-16: a device in front whose last touch is under this old means John is at the app
WINDOW_S = 180.0  # C7.8: a group's window lasts this long from the moment it opens
PLACES = 5  # C7.8: a window's places, the first `active` and the second to the fifth `passive`
SUMMARY_GAP_S = 180.0  # C7.8: a summary is `passive` while the one that stands was accepted under this long ago
HEALTH_ONLY_GAP_S = 3600.0  # C7.8: in the mode `health_only` the summary is posted at most once in this long

ON_SINCE_KEY = "ha_on_since"  # meta: the moment the notifier last turned on (C7.8), absent while it is off
# meta: the windows still open (C7.8), `{"<group>": {"opened_at": <the moment it opened>, "taken": <its places
# taken>}}`.
WINDOWS_KEY = "ha_windows"
# meta: the moment of the first join for which the mode `health_only` posted no summary (C7.8), absent while none is
# owed: the summary is queued when the 3,600 s since the last one accepted end.
OWED_KEY = "ha_summary_owed"

_BLOCKING_KINDS = ("poll", "yesno", "chat")  # C7.8: the kinds that notify for being blocking
_HA_DOWN = "pipe:ha-down:"  # the one health notice that is never sent: Home Assistant cannot carry word of its failure


def level_of(item: dict) -> str | None:
    """Whether `item` notifies, and as what, by C7.8's table: `time-sensitive` while its `time_sensitive.value` is
    true; else `blocking` while its `blocking.value` is true and it is a `poll`, a `yesno` or a `chat`; else None.
    None too for an item out of the unread stream, and for an `ha-down` notice."""
    if item["stream"] is None or item["id"].startswith(_HA_DOWN):
        return None
    if item["time_sensitive"]["value"]:
        return "time-sensitive"
    if item["blocking"]["value"] and item["kind"] in _BLOCKING_KINDS:
        return "blocking"
    return None


def present(ctx: Context, item: dict, now: float) -> bool:
    """Whether John is where he would see `item` without a notification (§9.2): at its session, one of whose viewers
    was active within 60 s (`readers.catalog.present`), or at the app on any device, in front with a touch under
    60 s old (CC-16). A touch stamped 60 s or more ahead of `now` is none, as a viewer's activity so stamped is none,
    so that a device's bad clock cannot hold a notification back for good; and neither is a report without a touch."""
    session_id = item["asker"]["session_id"]
    session = None if ctx.catalog is None or session_id is None else ctx.catalog.session(session_id)
    if session is not None and catalog.present(session, now):
        return True
    return any(report["foreground"] and report["touched_at"] is not None
               and abs(now - parse_ts(report["touched_at"])) < PRESENCE_S for report in ctx.presence.values())


def turn_off(db: sqlite3.Connection) -> None:
    """The notifier is off: the moment it was on is forgotten, in a transaction of its own, so that the next time it
    is on it turns on afresh (C7.8). Nothing is written while that moment is forgotten already."""
    if meta_get(db, ON_SINCE_KEY) is not None:
        with txn(db):
            db.execute("DELETE FROM meta WHERE key = ?", (ON_SINCE_KEY,))


def turn_on(db: sqlite3.Connection, now: float) -> None:
    """The notifier is on at `now`. Where it was off before, that moment is kept and, in the same transaction, what
    waited meanwhile is settled, so that none of it falls due (C7.8, §12.11): every row still `waiting`, and every
    item now in the unread stream that has no row, which takes one that is `settled`. Nothing is written while the
    notifier was on already."""
    if meta_get(db, ON_SINCE_KEY) is not None:
        return
    with txn(db):
        meta_set(db, ON_SINCE_KEY, repr(now))
        db.execute("UPDATE ha_arrivals SET state = 'settled' WHERE state = 'waiting'")
        for item in _unseen(db):
            _note(db, item, now, "settled")


def note_arrivals(db: sqlite3.Connection, now: float) -> None:
    """Each item in the unread stream that notifies (`level_of`) and has no row yet takes one, `waiting`, its 20 s
    running from `now` (C7.8). Nothing is written while there is none."""
    arrived = [item for item in _unseen(db) if level_of(item) is not None]
    if arrived:
        with txn(db):
            for item in arrived:
                _note(db, item, now, "waiting")


def fall_due(ctx: Context, sender: Sender, now: float) -> None:
    """Judge each `waiting` row at `now` (C7.8). An item that is gone, out of the stream or notifies no longer is
    `settled`, with nothing sent. One whose 20 s have not passed waits. A blocking one that John is present for
    (`present`) is marked `held` and waits; a time-sensitive one is never held back. Any other falls due: its row is
    `settled` and, in the same transaction, a time-sensitive item's own notification is queued with `sender`,
    `time-sensitive` whatever the mode, and a blocking item either takes a place, its own notification queued at the
    place's level, or joins the summary (`_place`, `join_summary`). Those that fall due together are taken in the
    order of their `since`, ties by id. Nothing is written while nothing changes, and the bus is told when an item
    joined, since its `notified` changed."""
    db = ctx.db
    over, held, due = [], [], []
    for row in db.execute("SELECT item_id, seen_at, held FROM ha_arrivals WHERE state = 'waiting'").fetchall():
        item = get_item(db, row["item_id"])
        level = None if item is None else level_of(item)
        if level is None:
            over.append(row["item_id"])
        elif now - row["seen_at"] < DEBOUNCE_S:
            continue
        elif level == "blocking" and present(ctx, item, now):
            if not row["held"]:
                held.append(row["item_id"])
        else:
            due.append((item, level))
    if not (over or held or due):
        return
    due.sort(key=lambda entry: (entry[0]["since"], entry[0]["id"]))
    mode = sender.mode(now)
    joined = False
    with txn(db):
        db.executemany("UPDATE ha_arrivals SET held = 1 WHERE item_id = ?", [(item_id,) for item_id in held])
        db.executemany("UPDATE ha_arrivals SET state = 'settled' WHERE item_id = ?",
                       [(item_id,) for item_id in over] + [(item["id"],) for item, _ in due])
        for item, level in due:
            place = "time-sensitive" if level == "time-sensitive" else _place(ctx, item, now, mode)
            if place is None:
                join_summary(ctx, item, now)
                joined = True
            else:
                sender.enqueue(item["tag"], "item", now, level=place)
    if joined:
        ctx.bus.notify()


def take_place(db: sqlite3.Connection, group: str, now: float, *, mode: str) -> str | None:
    """The level of the next place of `group`'s window at `now` (C7.8), which is taken with it, in the caller's
    transaction where there is one: `active` for the first and `passive` for the second to the fifth; None, and
    nothing written, when the five are taken or, in the mode `summaries`, the one. A window lasts 180 s from the
    moment it opened, and where the group has none open one opens at `now`: the windows that have ended, any
    group's, are dropped from `meta.ha_windows` then, so that the value holds only the windows still open. A place
    once taken is never given again, whatever comes of the post it was taken for. The mode `health_only`, in which
    no item takes a place, is tried by the caller before this (`_place`)."""
    with txn(db):
        kept = meta_get(db, WINDOWS_KEY)
        windows = {} if kept is None else json.loads(kept)
        window = windows.get(group)
        if window is None or now - window["opened_at"] >= WINDOW_S:
            windows = {name: other for name, other in windows.items() if now - other["opened_at"] < WINDOW_S}
            window = windows[group] = {"opened_at": now, "taken": 0}
        if window["taken"] >= (1 if mode == "summaries" else PLACES):
            return None
        window["taken"] += 1
        meta_set(db, WINDOWS_KEY, json.dumps(windows))
        return "active" if window["taken"] == 1 else "passive"


def join_summary(ctx: Context, item: dict, now: float) -> None:
    """`item` joins the summary at `now` (C7.8), in the caller's transaction: its `notifications` row, and so its
    `notified`, is C7.5's for an item with no notification of its own, the result `summarized`, `first_at` the
    moment it joined, no level, no button, nothing counted. The summary's row is queued with the notifier's sender,
    so that it is posted for this join, but in the mode `health_only` while Home Assistant accepted a summary under
    3,600 s ago: nothing is posted then, and one is owed from the first such join (`queue_owed_summary`)."""
    db, sender, tag = ctx.db, ctx.notifier.sender, summary_tag(ctx.tag_key)
    with txn(db):
        set_notified(db, item["tag"], item["id"], now, ctx.tag_key, level=None, buttons=[], first_at=now, last_at=None,
                     count=0, result="summarized", cleared_at=None)
        age = _summary_age(db, tag, now)
        if sender.mode(now) == "health_only" and age is not None and age < HEALTH_ONLY_GAP_S:
            if meta_get(db, OWED_KEY) is None:
                meta_set(db, OWED_KEY, repr(now))
        else:
            sender.enqueue(tag, "summary", now)
            db.execute("DELETE FROM meta WHERE key = ?", (OWED_KEY,))  # the one queued is the one that was owed


def queue_owed_summary(ctx: Context, sender: Sender, now: float) -> None:
    """Each step, after what falls due: where a summary is owed (`join_summary`) and the 3,600 s since Home Assistant
    last accepted one have ended at `now`, it is owed no longer, and its row is queued if an item that joined
    meanwhile is still in the unread stream (C7.8). Nothing is written while none is owed or the time has not come."""
    db = ctx.db
    owed = meta_get(db, OWED_KEY)
    if owed is None:
        return
    tag = summary_tag(ctx.tag_key)
    age = _summary_age(db, tag, now)
    if age is not None and age < HEALTH_ONLY_GAP_S:
        return
    with txn(db):
        db.execute("DELETE FROM meta WHERE key = ?", (OWED_KEY,))
        if any(row["joined_at"] >= float(owed) for row in summarized(db)):
            sender.enqueue(tag, "summary", now)


def clear_summary(ctx: Context, sender: Sender, now: float) -> None:
    """Each step, after what falls due: a clear is queued for the summary's tag while a summary stands on the phone,
    its `notifications` row's `result` being `sent`, and none of its items is left in the unread stream (C7.8).
    Nothing is written while that is not so, or while such a clear is queued already."""
    tag = summary_tag(ctx.tag_key)
    stands = notification(ctx.db, tag)
    if stands is None or stands["result"] != "sent" or summarized(ctx.db):
        return
    if any(row["tag"] == tag for row in sender.queued("clear")):
        return
    with txn(ctx.db):
        sender.enqueue(tag, "clear", now)


def summary(ctx: Context, now: float) -> dict | None:
    """The summary's body for an attempt at `now` (C7.2, C7.8), or None when no item that joined it is still in the
    unread stream, so that there is nothing to say. `{n}` counts those items. The host is named only when all of
    them are on one host and none of them is Positron's, whose own notification withholds it (C1.6). The level is
    `passive` while a summary stands that Home Assistant accepted under 180 s ago, and `active` otherwise: when the
    last one accepted is that old or more, when none ever was, and when the last was cleared since."""
    db = ctx.db
    rows = summarized(db)
    if not rows:
        return None
    hosts = {row["host"] for row in rows}
    host = next(iter(hosts)) if len(hosts) == 1 and not any(row["positron"] for row in rows) else None
    stands = notification(db, summary_tag(ctx.tag_key))
    quiet = stands is not None and stands["result"] == "sent" and now - stands["last_at"] < SUMMARY_GAP_S
    return compose_summary(ctx.tag_key, n=len(rows), host=host, level="passive" if quiet else "active")


def summarized(db: sqlite3.Connection) -> list[sqlite3.Row]:
    """The items that joined the summary and are still in the unread stream (C7.8), each as its `host`, whether it
    is Positron's (`positron`) and the moment it joined (`joined_at`)."""
    return db.execute("SELECT items.host, items.positron, notifications.first_at AS joined_at FROM notifications "
                      "JOIN items ON items.id = notifications.item_id "
                      "WHERE notifications.result = 'summarized' AND items.stream IS NOT NULL").fetchall()


def _place(ctx: Context, item: dict, now: float, mode: str) -> str | None:
    """The due decision for the blocking `item` at `now`, in the day's `mode` (C7.8), in the caller's transaction:
    the level of the place it takes, for a notification of its own, or None for an item that joins the summary. The
    mode is tried before the window: in `health_only` no item takes a place or opens a window."""
    if mode == "health_only":
        return None
    return take_place(ctx.db, group_of(item["asker"]["session_id"], ctx.tag_key), now, mode=mode)


def _summary_age(db: sqlite3.Connection, tag: str, now: float) -> float | None:
    """How long ago, at `now`, Home Assistant accepted the latest summary, under `tag`; None while it never has."""
    row = notification(db, tag)
    return None if row is None or row["last_at"] is None else now - row["last_at"]


def _unseen(db: sqlite3.Connection) -> list[dict]:
    """The items in the unread stream that have no row of `ha_arrivals`, whole, oldest change first."""
    rows = db.execute("SELECT data FROM items WHERE stream IS NOT NULL AND id NOT IN (SELECT item_id FROM ha_arrivals) "
                      "ORDER BY seq").fetchall()
    return [json.loads(row["data"]) for row in rows]


def _note(db: sqlite3.Connection, item: dict, now: float, state: str) -> None:
    """In the caller's transaction: `item`'s row, first seen at `now` and in `state`, not held, with the item's
    `marks.still_open` as it stands and no close dealt with."""
    db.execute("INSERT INTO ha_arrivals (item_id, seen_at, state, held, still_open, closed_at) "
               "VALUES (?, ?, ?, 0, ?, NULL)", (item["id"], now, state, int(bool(item["marks"]["still_open"]))))
