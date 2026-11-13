"""The router's store, `director/discord-qna.sqlite3` (design §12.2 item 1; contracts C8.1), read and never written.

Every read is one read transaction on one short read-only connection, closed at once: `mode=ro`, so that nothing can
be written through it and no file is made, and never `immutable`, which would have SQLite take no lock and read a
store in the middle of a commit. The director's stores keep SQLite's rollback journal, so a writer that commits
refuses readers for a moment: a lock is retried after 0.2 s, 0.4 s and 0.8 s, and once those are spent the store is
`locked`. The discussion store's reader reads through `read_ro` too. A row's text is kept as the router wrote it;
whoever serves it sanitizes it first (§12.2 item 2)."""
import json
import os
import re
import sqlite3
import time
from collections.abc import Callable, Iterable
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote

from agent_inbox.ids import DEVICE_ID, UUID4

BUSY_TIMEOUT_S = 0.5  # how long one attempt waits on a lock before SQLite gives up
RETRY_DELAYS_S = (0.2, 0.4, 0.8)  # the waits before the three retries after a lock

# C8.1's winners, by the row's `reply`: a Discord message or interaction id is all digits; R1's are C8.2's `message`,
# with C8.8's paths, `text` for a Reply and `chat` for a held Chat, a No, then chat's among them.
_DISCORD = re.compile(r"[0-9]+")
_APP = re.compile(rf"app:({DEVICE_ID.pattern}):(screen|swipe|keyboard|text|chat):({UUID4.pattern})")
_HA = re.compile(rf"app:ha:(iphone|watch):({UUID4.pattern})")

# A row and its keyed choice, as the router itself joins them (discord_qna.py:685), in RouterRow's order.
_ROWS = ("SELECT q.id, q.location, q.identity, q.snapshot, q.fingerprint, q.status, q.created, q.reply, q.result, "
         "s.choice FROM questions q LEFT JOIN submissions s ON s.question = q.id")


@dataclass(frozen=True)
class RouterRow:
    id: str  # 12 hex
    location: str  # local/<title> or <remote>/<title>
    identity: dict  # the session the card is bound to (C8.1)
    snapshot: dict  # the menu as the router parsed it, its options keyed "1", "2", ...
    fingerprint: str
    status: str  # C8.1's seven
    created: float  # Unix seconds
    reply: str | None  # who answered, read by winner_of
    result: str | None
    choice: int | None  # the option the router keyed, from `submissions`: how a Discord winner's key is known


class RouterUnavailable(Exception):
    """A director store that could not be read, by `cause`: `locked` (still locked once the retries are spent),
    `missing` (no file at the path) or `unreadable` (anything else: no database, a table it lacks, or a row that is
    not what the director writes). The discussion store's reads raise it too."""

    def __init__(self, cause: str):
        super().__init__(cause)
        self.cause = cause


def connect_ro(path: Path) -> sqlite3.Connection:
    """A read-only connection to the SQLite file at `path`. The path is percent-encoded in the URI: a `?`, `#` or `%`
    left bare would end it early or change it, and SQLite would open some other file read-write, making it if need
    be."""
    return sqlite3.connect(f"file:{quote(str(path))}?mode=ro", uri=True, timeout=BUSY_TIMEOUT_S)


def json_object(text: object) -> dict:
    """The JSON object a column holds as text; a ValueError or TypeError for anything else."""
    value = json.loads(text)
    if not isinstance(value, dict):
        raise ValueError("not a JSON object")
    return value


def read_ro[T](path: Path, read: Callable[[sqlite3.Connection], T]) -> T:
    """`read(db)` inside one read transaction on a connection of `connect_ro`, so that all its statements see one
    state of the store, the connection closed as soon as it returns. A lock is retried after each of RETRY_DELAYS_S,
    and is `locked` once they are spent; any other failure is `missing` or `unreadable` at once, a ValueError or
    TypeError from `read` (a row the director never writes) included. It sleeps between tries, so a caller on the
    event loop runs it in a thread."""
    for delay in (*RETRY_DELAYS_S, None):
        try:
            with closing(connect_ro(path)) as db:
                db.execute("BEGIN")
                return read(db)
        except sqlite3.Error as error:
            code = getattr(error, "sqlite_errorcode", None)
            primary = None if code is None else code & 0xFF  # an extended code carries its primary in the low byte
            if primary not in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                gone = primary == sqlite3.SQLITE_CANTOPEN and not os.path.exists(path)
                raise RouterUnavailable("missing" if gone else "unreadable") from error
            if delay is None:
                raise RouterUnavailable("locked") from error
        except (ValueError, TypeError, RecursionError) as error:
            raise RouterUnavailable("unreadable") from error
        time.sleep(delay)


def _router_row(record: tuple) -> RouterRow:
    """A row of `_ROWS` as the router writes it: `identity` and `snapshot` JSON objects, `created` a number."""
    row_id, location, identity, snapshot, fingerprint, status, created, reply, result, choice = record
    return RouterRow(row_id, location, json_object(identity), json_object(snapshot), fingerprint, status,
                     float(created), reply, result, choice)


def read_rows(path: Path, created_after: float, ids: Iterable[str] = ()) -> list[RouterRow]:
    """The rows created after `created_after`, and the rows `ids` names at any age, each once, oldest first. The
    cutoff keeps a row whose item the gateway has pruned from coming back as new, since the ids are those of the
    items still open (§4.8)."""
    named = json.dumps(list(ids))  # taken once: a retry must not find an iterator spent
    query = _ROWS + " WHERE q.created > ? OR q.id IN (SELECT value FROM json_each(?)) ORDER BY q.created, q.id"
    return read_ro(path, lambda db: [_router_row(record) for record in db.execute(query, (created_after, named))])


def read_row(path: Path, qid: str) -> RouterRow | None:
    """The row whose id is `qid`, or None when the store holds none."""
    def read(db: sqlite3.Connection) -> RouterRow | None:
        record = db.execute(_ROWS + " WHERE q.id = ?", (qid,)).fetchone()
        return None if record is None else _router_row(record)
    return read_ro(path, read)


def winner_of(reply: str | None) -> dict | None:
    """Who answered a card, by its `reply` (C8.1): None while no one has; `discord` for a Discord message or
    interaction id; `policy` for the standing policy; `app`, with its device, path and answer id, for C8.2's
    `app:<device>:<path>:<answer_id>`; `ha`, with its source and answer id, for `app:ha:<iphone|watch>:<answer_id>`;
    and `unknown` for anything else, an `app:` reply not of C8.2's shape included, since its parts cannot be trusted
    to name a device or an answer."""
    if reply is None:
        return None
    if _DISCORD.fullmatch(reply):
        return {"by": "discord"}
    if reply.startswith("policy:"):
        return {"by": "policy"}
    if app := _APP.fullmatch(reply):
        return {"by": "app", "device_id": app[1], "path": app[2], "answer_id": app[3]}
    if ha := _HA.fullmatch(reply):
        return {"by": "ha", "via": ha[1], "answer_id": ha[2]}
    return {"by": "unknown"}


def table_columns(path: Path) -> dict[str, list[tuple[str, str]]]:
    """Each table of the store at `path`, by name, with its columns in order as (name, declared type), from `PRAGMA
    table_info`. SQLite's own `sqlite_` tables are left out, as the launcher's `schema` leaves them out, so that the
    two compare."""
    def read(db: sqlite3.Connection) -> dict[str, list[tuple[str, str]]]:
        tables = [name for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
                  if not name.startswith("sqlite_")]
        return {table: db.execute("SELECT name, type FROM pragma_table_info(?) ORDER BY cid", (table,)).fetchall()
                for table in tables}
    return read_ro(path, read)
