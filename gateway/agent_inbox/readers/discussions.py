"""The discussion store, `director/direct-threads.sqlite3` (design §12.2 item 1; contracts C8.3 and C8.4), read and
never written. Its reads are the router reader's (`routerstore.read_ro`): read-only, retried on a lock, and a store
that cannot be read raises `routerstore.RouterUnavailable`. R2 adds four columns to `turns` by migration (C8.4); a
store that lacks one reads it as None. A discussion's later messages and the messages shown after its holds, the rows
of `surface_messages` and `shown_messages`, are read with the receipts of their Discord posts (C8.3, "Later messages
and messages shown after a hold"); a store that lacks one of those tables, as one made before AR1, holds no row of it.
A turn's, a discussion's or a row's text is kept as the director wrote it; whoever serves it sanitizes it first (§12.2
item 2)."""
import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path

from agent_inbox.readers.routerstore import json_object, read_ro

ACTIVE = ("new", "opening", "active")  # C8.3: a discussion in any other state is inactive
R2_COLUMNS = ("wait", "wait_at", "sent_at", "hold")  # C8.4

# A discussion and the native request that asked it; request_owners is keyed by discussion, so each comes once.
_DISCUSSIONS = ("SELECT d.id, d.location, d.identity, d.context, d.state, d.thread, d.created, o.request "
                "FROM discussions d LEFT JOIN request_owners o ON o.discussion = d.id ORDER BY d.created, d.id")
# C8.3's two tables of rows, each with the kind its rows are and its receipts' keys begin with.
_ROW_TABLES = (("later", "surface_messages"), ("shown", "shown_messages"))
# The receipts of the rows' Discord posts, keyed `<kind>:<discussion>:<digest>:<n>`, one for each part of a post:
# these rows and these columns of `posts`, and nothing else of the table (C8.3). GLOB compares case as it stands.
_RECEIPTS = "SELECT key, state, message FROM posts WHERE key GLOB 'later:*' OR key GLOB 'shown:*'"
_MESSAGE_ID = re.compile(r"[0-9]+")  # a Discord message id


@dataclass(frozen=True)
class Row:
    """A message of a session's that is no turn's reply and reaches Discord by a post of the director's own (C8.3)."""
    kind: str  # `later`, a row of `surface_messages`, or `shown`, one of `shown_messages`
    discussion: str
    digest: str  # 16 hex
    request: str  # the native request the message stands under
    context: str  # the message's words
    created: float  # Unix seconds: when the director made the row
    posted: bool  # Discord holds every part of its post: it has a receipt, and each is `done` with a message id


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
    rows: tuple[Row, ...] = ()  # its later and shown messages, oldest first by (created, kind, digest)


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


def _discussion(record: tuple, rows: tuple[Row, ...]) -> Discussion:
    discussion_id, location, identity, context, state, thread, created, request = record
    return Discussion(discussion_id, location, json_object(identity), context, state, thread, float(created), request,
                      rows)


def _turn(record: tuple) -> Turn:
    event, discussion, body, state, created, result, wait, wait_at, sent_at, hold, request = record
    return Turn(event, discussion, body, state, float(created), result, wait,
                None if wait_at is None else float(wait_at), None if sent_at is None else float(sent_at), hold, request)


def _rows(db: sqlite3.Connection) -> dict[str, tuple[Row, ...]]:
    """Each discussion's rows of C8.3's two tables, oldest first by `(created, kind, digest)`, each with whether
    Discord holds its post: it has a receipt, and every receipt of it, the rows of `posts` whose key is the row's
    `<kind>:<discussion>:<digest>` and a last `:<n>`, is `done` with a message id of digits alone. A store that lacks
    one of the two tables holds no row of it, and one that lacks `posts` no receipt."""
    present = {name for name, in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    receipts: dict[str, list[bool]] = {}
    if "posts" in present:
        for key, state, message in db.execute(_RECEIPTS):
            held = state == "done" and isinstance(message, str) and _MESSAGE_ID.fullmatch(message) is not None
            receipts.setdefault(key.rpartition(":")[0], []).append(held)
    found: dict[str, list[Row]] = {}
    for kind, table in _ROW_TABLES:
        if table not in present:
            continue
        for discussion, digest, request, context, created in db.execute(
                f"SELECT discussion, digest, request, context, created FROM {table}"):
            parts = receipts.get(f"{kind}:{discussion}:{digest}", [])
            found.setdefault(discussion, []).append(
                Row(kind, discussion, digest, request, context, float(created), bool(parts) and all(parts)))
    return {discussion: tuple(sorted(rows, key=lambda row: (row.created, row.kind, row.digest)))
            for discussion, rows in found.items()}


def read_discussions(path: Path) -> tuple[list[Discussion], list[Turn]]:
    """Every discussion, with its rows, and every turn of the store at `path`, each once and oldest first, read in one
    transaction so that all of it agrees."""
    def read(db: sqlite3.Connection) -> tuple[list[Discussion], list[Turn]]:
        rows = _rows(db)
        discussions = [_discussion(record, rows.get(record[0], ())) for record in db.execute(_DISCUSSIONS)]
        return discussions, [_turn(record) for record in db.execute(_turns(db) + " ORDER BY t.created, t.event")]
    return read_ro(path, read)


def find_turn(path: Path, event: str) -> Turn | None:
    """The turn whose event is `event`, or None when the store holds none. C8.4 settles a submit whose outcome is
    unknown by it, so a store that cannot be read raises rather than answer None."""
    def read(db: sqlite3.Connection) -> Turn | None:
        record = db.execute(_turns(db) + " WHERE t.event = ?", (event,)).fetchone()
        return None if record is None else _turn(record)
    return read_ro(path, read)
