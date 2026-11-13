"""The notifier's policy (design §9.1, §9.2, §12.11; C7.8; CC-64), its first part: which items notify, the 20 s that
each waits first, what presence holds back, and what turning the notifier on does to what was already waiting.

What the policy remembers of an item is its row of `ha_arrivals`, beside the queue and outside the item as it is
served, so that a restart loses none of it: `seen_at`, the moment the store was first seen to hold the item in the
unread stream as one that notifies, from which its 20 s run; `held`, once presence has held it back; and `state`,
`waiting` until the item falls due or never will, and `settled` from then on. A row is never made `waiting` again,
which is why an item notifies once: one that comes back into the stream finds its row settled.

The moment the notifier last turned on is `meta.ha_on_since`, absent while it is off. Whatever was in the stream at
that moment, with a row or without one, is settled then and never falls due.
"""
import json
import sqlite3
from typing import TYPE_CHECKING

from agent_inbox.clock import parse_ts
from agent_inbox.readers import catalog
from agent_inbox.store import get_item, meta_get, meta_set, txn

if TYPE_CHECKING:  # the context names the notifier, and the notifier's sender is what a due item is queued with
    from agent_inbox.context import Context
    from agent_inbox.notify.sender import Sender

DEBOUNCE_S = 20.0  # C7.8: an item's notification falls due this long after its arrival
PRESENCE_S = 60.0  # C7.8, CC-16: a device in front whose last touch is under this old means John is at the app

ON_SINCE_KEY = "ha_on_since"  # meta: the moment the notifier last turned on (C7.8), absent while it is off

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
    `settled`, and its own notification is queued with `sender` in the same transaction, `time-sensitive` for such
    an item and `active` otherwise, those that fall due together in the order of their `since`, ties by id. Nothing
    is written while nothing changes."""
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
    with txn(db):
        db.executemany("UPDATE ha_arrivals SET held = 1 WHERE item_id = ?", [(item_id,) for item_id in held])
        db.executemany("UPDATE ha_arrivals SET state = 'settled' WHERE item_id = ?",
                       [(item_id,) for item_id in over] + [(item["id"],) for item, _ in due])
        for item, level in due:
            sender.enqueue(item["tag"], "item", now, level="time-sensitive" if level == "time-sensitive" else "active")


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
