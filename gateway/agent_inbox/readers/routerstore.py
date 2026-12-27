"""How the director's stores are read (design §12.2 item 1), and never written.

Every read is one read transaction on one short read-only connection, closed at once: `mode=ro`, so that nothing can
be written through it and no file is made, and never `immutable`, which would have SQLite take no lock and read a
store in the middle of a commit. The director's stores keep SQLite's rollback journal, so a writer that commits
refuses readers for a moment: a lock is retried after 0.2 s, 0.4 s and 0.8 s, and once those are spent the store is
`locked`."""
import json
import os
import sqlite3
import time
from collections.abc import Callable
from contextlib import closing
from pathlib import Path
from urllib.parse import quote


BUSY_TIMEOUT_S = 0.5  # how long one attempt waits on a lock before SQLite gives up
RETRY_DELAYS_S = (0.2, 0.4, 0.8)  # the waits before the three retries after a lock


class RouterUnavailable(Exception):
    """A director store that could not be read, by `cause`: `locked` (still locked once the retries are spent),
    `missing` (no file at the path) or `unreadable` (anything else: no database, a table it lacks, or a row that is
    not what the director writes)."""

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
