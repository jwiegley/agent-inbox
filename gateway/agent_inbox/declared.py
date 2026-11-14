"""Declared questions in the engine (design §4.4, §12.4 E; contracts C8.12; G-20). This is the module's first part:
the store's row for each record judged, and the sweep of hera's spool that begins a tick's reading.

Each record ends in exactly one verdict, accepted or dropped, and its id is then a row of the store's `declarations`,
so that a file that could not be removed, or that is written again under the same id, is passed over. `sweep` reads
the spool and drops what is malformed or out of its time; the records it returns wait, each still its file in the
spool, for what its session says next, which later parts of this module judge. A dropped record changes nothing, and
its row holds no text.

Nothing a declaration says is logged: `declare.dropped` carries the record's id, the reason, one of DROP_REASONS, and
for `malformed` the field, one of `readers.declarations.FAILURES`, never a name or a value that the record chose."""
import json
import sqlite3

from agent_inbox.context import Context
from agent_inbox.logrule import log_event
from agent_inbox.readers.declarations import FAILURES, FILES_A_TICK, Declaration, Spool, parse
from agent_inbox.store import txn

AHEAD_S = 60.0  # a record whose `at` is more than this ahead of the gateway's clock is expired
WAIT_S = 600.0  # a record waits this long from its `at` for its session to ask, and is expired after
DROP_REASONS = ("malformed", "expired", "unbound", "conductor", "too_many", "not_asked")  # C8.12's, in its order


def judged(db: sqlite3.Connection, record_id: str) -> bool:
    """Whether the record of this id has its verdict, accepted or dropped: the store holds its row."""
    return db.execute("SELECT 1 FROM declarations WHERE id = ?", (record_id,)).fetchone() is not None


def _judged_among(db: sqlite3.Connection, record_ids: list[str]) -> set[str]:
    """Those of `record_ids` that are judged (`judged`), in one read of the store."""
    rows = db.execute("SELECT id FROM declarations WHERE id IN (SELECT value FROM json_each(?))",
                      (json.dumps(record_ids),))
    return {row["id"] for row in rows}


def drop(ctx: Context, spool: Spool, record_id: str, reason: str, now: float, *, session_id: str | None = None,
         field: str | None = None) -> None:
    """Drop the record `record_id` for `reason`, one of DROP_REASONS: write its row, the verdict `dropped` with the
    reason, the session it was bound to when one is known, when it was judged, `now`, and no record; then remove its
    file from `spool`; then log `declare.dropped` with the id, the reason and, for `malformed`, `field`, the name of
    its first failure. The row's `at` is the record's own, read from its file while that still holds a record that
    C8.12 takes, as a record that waited does, and `now` for one that could not be read so.

    A record already judged keeps the verdict it has: its file is removed again, and nothing is written or logged. A
    reason outside DROP_REASONS, a `malformed` without a field of `FAILURES`, and a field given for any other reason
    are a ValueError, before anything is written or removed, so that neither the row nor the log can hold a text."""
    if reason not in DROP_REASONS:
        raise ValueError("a drop's reason is one of C8.12's six")
    if not (field in FAILURES if reason == "malformed" else field is None):
        raise ValueError("a malformed record is dropped with the field of its first failure, and no other with one")
    at = now
    data = spool.read(record_id)
    if data is not None:
        try:
            at = parse(data, record_id).at
        except ValueError:
            pass
    with txn(ctx.db):
        first = ctx.db.execute("INSERT OR IGNORE INTO declarations (id, session_id, at, verdict, reason, judged_at) "
                               "VALUES (?, ?, ?, 'dropped', ?, ?)",
                               (record_id, session_id, at, reason, now)).rowcount == 1
    spool.remove(record_id)
    if first:
        log_event("declare.dropped", id=record_id, reason=reason, **({} if field is None else {"field": field}))


def sweep(ctx: Context, spool: Spool, now: float) -> list[Declaration]:
    """One tick's reading of `spool`: the records that wait, by `(at, id)`, the order they are judged in whatever the
    order of their files' names, which are random (C8.12).

    Over the spool's ids, in name order: one already judged is passed over, and its file removed again; of the rest
    the first FILES_A_TICK are read, and the others left as they are for the next tick. A file that gives no bytes, as
    a directory under a record's name, is dropped `malformed` with the field `file`, and its id is then a judged one,
    passed over at every later tick though the entry cannot be removed. A record that fails a check is dropped
    `malformed` with the name of the first (`readers.declarations.failure`). One whose `at` is more than AHEAD_S after
    `now`, or more than WAIT_S before it, is dropped `expired`, whenever it is read. The rest wait: each is still its
    file, read again at the next tick, so that a restart loses none and counts its WAIT_S from the same `at`."""
    record_ids = spool.names()
    done = _judged_among(ctx.db, record_ids) if record_ids else set()
    for record_id in record_ids:
        if record_id in done:
            spool.remove(record_id)
    waiting = []
    for record_id in [record_id for record_id in record_ids if record_id not in done][:FILES_A_TICK]:
        data = spool.read(record_id)
        if data is None:
            drop(ctx, spool, record_id, "malformed", now, field="file")
            continue
        try:
            declaration = parse(data, record_id)
        except ValueError as failed:
            drop(ctx, spool, record_id, "malformed", now, field=failed.args[0])
            continue
        if declaration.at - now > AHEAD_S or now - declaration.at > WAIT_S:
            drop(ctx, spool, record_id, "expired", now)
        else:
            waiting.append(declaration)
    return sorted(waiting, key=lambda declaration: (declaration.at, declaration.id))
