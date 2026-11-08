"""The discussion store, `director/direct-threads.sqlite3` (design §12.2 item 1; contracts C8.3 and C8.4), read and
never written. Its reads are the router reader's (`routerstore.read_ro`): read-only, retried on a lock, and a store
that cannot be read raises `routerstore.RouterUnavailable`. R2 adds four columns to `turns` by migration (C8.4); a
store that lacks one reads it as None. A turn's or a discussion's text is kept as the director wrote it; whoever
serves it sanitizes it first (§12.2 item 2)."""
import sqlite3
from dataclasses import dataclass
from pathlib import Path

from agent_inbox.readers.routerstore import json_object, read_ro

ACTIVE = ("new", "opening", "active")  # C8.3: a discussion in any other state is inactive
R2_COLUMNS = ("wait", "wait_at", "sent_at", "hold")  # C8.4

# A discussion and the native request that asked it; request_owners is keyed by discussion, so each comes once.
_DISCUSSIONS = ("SELECT d.id, d.location, d.identity, d.context, d.state, d.thread, d.created, o.request "
                "FROM discussions d LEFT JOIN request_owners o ON o.discussion = d.id ORDER BY d.created, d.id")


@dataclass(frozen=True)
class Discussion:
    id: str  # 24 hex
    location: str  # local/<title> or <remote>/<title>
    identity: dict  # the session the discussion is bound to
    context: str  # the question it began with
    state: str  # new, opening or active (ACTIVE); any other state is inactive
    thread: str | None  # its Discord thread
    created: float  # Unix seconds
    request: str | None  # the native request that asked it, from `request_owners`


@dataclass(frozen=True)
class Turn:
    event: str  # a Discord message id (all digits), or R2's `app:...` event id
    discussion: str
    body: str
    state: str  # C8.3's seven
    created: float  # Unix seconds
    result: str | None  # the matched reply for ready and done; the hold's reason for held
    wait: str | None  # R2: why a received turn waits (queue-prior, queue-source, queue-editor)
    wait_at: float | None  # R2: the worker's last tick that recorded `wait`
    sent_at: float | None  # R2: when the send returned
    hold: str | None  # R2: with state held, not-sent, uncertain or no-reply
    request: str | None  # the request its send made, from `turn_requests`


def _turns(db: sqlite3.Connection) -> str:
    """The query for turns with their requests (turn_requests is keyed by event, so each turn comes once), naming
    each of R2's columns the store has and NULL for each it lacks."""
    present = {name for _, name, *_ in db.execute("PRAGMA table_info(turns)")}
    r2 = ", ".join(f"t.{name}" if name in present else f"NULL AS {name}" for name in R2_COLUMNS)
    return (f"SELECT t.event, t.discussion, t.body, t.state, t.created, t.result, {r2}, r.request "
            "FROM turns t LEFT JOIN turn_requests r ON r.event = t.event")


def _discussion(record: tuple) -> Discussion:
    discussion_id, location, identity, context, state, thread, created, request = record
    return Discussion(discussion_id, location, json_object(identity), context, state, thread, float(created), request)


def _turn(record: tuple) -> Turn:
    event, discussion, body, state, created, result, wait, wait_at, sent_at, hold, request = record
    return Turn(event, discussion, body, state, float(created), result, wait,
                None if wait_at is None else float(wait_at), None if sent_at is None else float(sent_at), hold, request)


def read_discussions(path: Path) -> tuple[list[Discussion], list[Turn]]:
    """Every discussion and every turn of the store at `path`, each once and oldest first, read in one transaction so
    that the two lists agree."""
    def read(db: sqlite3.Connection) -> tuple[list[Discussion], list[Turn]]:
        discussions = [_discussion(record) for record in db.execute(_DISCUSSIONS)]
        return discussions, [_turn(record) for record in db.execute(_turns(db) + " ORDER BY t.created, t.event")]
    return read_ro(path, read)


def find_turn(path: Path, event: str) -> Turn | None:
    """The turn whose event is `event`, or None when the store holds none. C8.4 settles a submit whose outcome is
    unknown by it, so a store that cannot be read raises rather than answer None."""
    def read(db: sqlite3.Connection) -> Turn | None:
        record = db.execute(_turns(db) + " WHERE t.event = ?", (event,)).fetchone()
        return None if record is None else _turn(record)
    return read_ro(path, read)
