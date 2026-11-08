"""The item store (design §12.6): one SQLite file in WAL mode holding the items, the chat messages and the
append-only event log that sync serves (C2.1, C2.4), beside the tables that later parts of the gateway fill.
Compaction and pruning keep the log to 30 days, save each open item's latest event, closed items to 30 days and
the audit to a year (C2.5, design §12.9).

An item or a message is written in one transaction with the event that announces it, so neither is ever stored
without the other. Both are stored whole, text included, for the calls of C1.6 that serve it; their events carry
only the forms C2.1 and C1.6 allow.
"""
import json
import os
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from agent_inbox.clock import ts
from agent_inbox.model import CLOSED_STATES, display_digest, snapshot, tag_of, withhold_message

SCHEMA_VERSION = "2"

# Version 2. Later tasks use these names; none adds a table. A used pair code keeps the comparison code its POST was
# shown, and a rekey's code also the new roster key, which waits there for the terminal (C6.4; the coordinator's
# ruling on Task 10): the two columns of `pair_codes` that version 2 adds to version 1.
SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE items (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, rev INTEGER NOT NULL, kind TEXT NOT NULL,
  source TEXT NOT NULL, state TEXT NOT NULL, stream TEXT, since TEXT NOT NULL, host TEXT NOT NULL,
  session_id TEXT, positron INTEGER NOT NULL, tag TEXT NOT NULL UNIQUE, display_digest TEXT NOT NULL,
  closed_at REAL, return_at REAL, data TEXT NOT NULL);
CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, type TEXT NOT NULL,
  target TEXT, data TEXT NOT NULL);
CREATE INDEX events_target ON events (target, seq);
CREATE TABLE messages (chat_id TEXT NOT NULL, message_id TEXT NOT NULL, source_key TEXT UNIQUE,
  seq INTEGER NOT NULL, rev INTEGER NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (chat_id, message_id));
CREATE TABLE answers (device_id TEXT NOT NULL, answer_id TEXT NOT NULL, op TEXT NOT NULL,
  target TEXT NOT NULL, binding_sha256 TEXT NOT NULL, hold_id TEXT, state TEXT NOT NULL,
  receipt TEXT NOT NULL, payload TEXT NOT NULL, signature TEXT, created_at REAL NOT NULL,
  PRIMARY KEY (device_id, answer_id));
CREATE TABLE holds (hold_id TEXT PRIMARY KEY, device_id TEXT NOT NULL, op TEXT NOT NULL,
  target TEXT NOT NULL, targets TEXT, state TEXT NOT NULL, due_at REAL NOT NULL,
  answer_id TEXT, reason TEXT, created_at REAL NOT NULL);
CREATE TABLE devices (device_id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL,
  key_storage TEXT NOT NULL, state TEXT NOT NULL, awaiting TEXT NOT NULL, sig_key BLOB NOT NULL,
  roster_key BLOB NOT NULL, comparison_code TEXT, created_at REAL NOT NULL, paired_at REAL,
  revoked_at REAL, approved_by TEXT, build TEXT);
CREATE TABLE enrolled_keys (key_sha256 TEXT PRIMARY KEY, device_id TEXT NOT NULL);
CREATE TABLE pair_codes (code_sha256 TEXT PRIMARY KEY, expires_at REAL NOT NULL, rekey TEXT, used_at REAL,
  device_id TEXT, comparison_code TEXT, roster_key BLOB);
CREATE TABLE seen_nonces (keyid TEXT NOT NULL, nonce TEXT NOT NULL, seen_at REAL NOT NULL,
  PRIMARY KEY (keyid, nonce));
CREATE TABLE checks (name TEXT PRIMARY KEY, episode INTEGER NOT NULL, open INTEGER NOT NULL,
  opened_at REAL, cleared_at REAL);
CREATE TABLE noise (item_id TEXT NOT NULL, dedupe_key TEXT, location TEXT, device_id TEXT NOT NULL, at REAL NOT NULL);
CREATE TABLE conductor_sends (send_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, chat_id TEXT NOT NULL,
  message_id TEXT, item_id TEXT, op TEXT NOT NULL, prompt TEXT NOT NULL, baseline TEXT,
  sent_at REAL, state TEXT NOT NULL, reply_message_id TEXT);
CREATE TABLE refresh_requests (request_id TEXT PRIMARY KEY, device_id TEXT NOT NULL,
  requested_at REAL NOT NULL, state TEXT NOT NULL);
CREATE TABLE audit (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, op TEXT NOT NULL, device_id TEXT,
  answer_id TEXT, message_id TEXT, body TEXT NOT NULL, body_sha256 TEXT NOT NULL, hash TEXT NOT NULL);
"""

# What version 2 adds to a version 1 store: the rekey's two columns of `pair_codes`, as SCHEMA declares them. Task 10d
# added them to version 1 in place, so a version 1 store made since has them already (the coordinator's ruling on
# Task 10d).
_ADDED_IN_2 = (("pair_codes", "comparison_code", "TEXT"), ("pair_codes", "roster_key", "BLOB"))

EVENT_TYPES = frozenset({"item", "message", "hold", "roster"})  # C2.1

# C1.4's states with a null `stream` whose answer is still on its way: the item is out of the stream but not done
# with, so it counts as open and is never pruned.
IN_FLIGHT_STATES = ("held", "sending", "awaiting_confirmation")

DAY = 86400.0
EVENTS_KEPT_S = 30 * DAY  # C2.5
CLOSED_ITEMS_KEPT_S = 30 * DAY  # design §12.9: 30 days for item content
AUDIT_KEPT_S = 365 * DAY  # design §12.9: one year for the audit
NONCES_KEPT_S = 600.0  # C4.3: the nonce cache keeps entries 10 minutes

# Every column of `items` but `return_at`, which only `set_return_at` writes, so a write of the item keeps it.
_UPSERT_ITEM = """
INSERT INTO items (id, seq, rev, kind, source, state, stream, since, host, session_id, positron, tag, display_digest,
                   closed_at, data)
VALUES (:id, :seq, :rev, :kind, :source, :state, :stream, :since, :host, :session_id, :positron, :tag,
        :display_digest, :closed_at, :data)
ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, rev = excluded.rev, kind = excluded.kind, source = excluded.source,
  state = excluded.state, stream = excluded.stream, since = excluded.since, host = excluded.host,
  session_id = excluded.session_id, positron = excluded.positron, tag = excluded.tag,
  display_digest = excluded.display_digest, closed_at = excluded.closed_at, data = excluded.data
"""

_UPSERT_MESSAGE = """
INSERT INTO messages (chat_id, message_id, source_key, seq, rev, at, data)
VALUES (:chat_id, :message_id, :source_key, :seq, :rev, :at, :data)
ON CONFLICT (source_key) DO UPDATE SET chat_id = excluded.chat_id, seq = excluded.seq, rev = excluded.rev,
  at = excluded.at, data = excluded.data
"""


def open_store(path: Path) -> sqlite3.Connection:
    """Open the store at `path`, making it if need be. Its directory is made mode 0700 and the file 0600, whatever
    modes they had, before SQLite opens it; SQLite gives the WAL and shared-memory files the database's mode. The
    connection is in WAL mode with `isolation_level=None`, so that only `txn` begins transactions. A new store
    takes the schema and `meta.schema_version`; a version 1 store is brought to version 2 (`_migrate_from_1`), in
    the transaction that reads its version; a store of any other version is refused with a RuntimeError."""
    path = Path(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    path.parent.chmod(0o700)
    os.close(os.open(path, os.O_RDWR | os.O_CREAT, 0o600))
    path.chmod(0o600)
    db = sqlite3.connect(path, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA busy_timeout=5000")
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA foreign_keys=ON")
    with txn(db):
        if db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").fetchone() is None:
            for statement in SCHEMA.split(";"):
                if statement.strip():
                    db.execute(statement)
            meta_set(db, "schema_version", SCHEMA_VERSION)
        elif meta_get(db, "schema_version") == "1":
            _migrate_from_1(db)
    version = meta_get(db, "schema_version")
    if version != SCHEMA_VERSION:
        db.close()
        raise RuntimeError(f"the store has schema version {version}; this gateway reads version {SCHEMA_VERSION}")
    return db


def _migrate_from_1(db: sqlite3.Connection) -> None:
    """Bring a version 1 store to version 2, inside the caller's transaction: add each column of `_ADDED_IN_2` that
    its table lacks, after the columns it has, as SCHEMA places it, then record version 2. Its rows are kept, the
    new columns null in them."""
    for table, column, declared in _ADDED_IN_2:
        if column not in {row["name"] for row in db.execute(f"PRAGMA table_info({table})")}:
            db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {declared}")
    meta_set(db, "schema_version", "2")


@contextmanager
def txn(db: sqlite3.Connection) -> Iterator[sqlite3.Connection]:
    """One write transaction: `BEGIN IMMEDIATE`, which takes the write lock at once, then a commit, or a rollback
    when the block raises. A call inside an open transaction joins it through a savepoint: when its block raises,
    what the block wrote is rolled back and the error raised on, and otherwise the outer commit commits it with the
    rest. So a change and its audit record, each written in a `txn`, are committed together or not at all.

    A block must not await: on a connection that tasks share, another task's `txn` would join it meanwhile."""
    if db.in_transaction:
        # SQLite matches a savepoint by the most recent of its name, so one name serves every depth.
        db.execute("SAVEPOINT txn")
        try:
            yield db
        except BaseException:
            if db.in_transaction:  # SQLite ends the whole transaction itself on some failures, a full disk among them
                db.execute("ROLLBACK TO SAVEPOINT txn")
                db.execute("RELEASE SAVEPOINT txn")
            raise
        db.execute("RELEASE SAVEPOINT txn")
        return
    db.execute("BEGIN IMMEDIATE")
    try:
        yield db
        db.execute("COMMIT")
    except BaseException:
        if db.in_transaction:  # SQLite rolls some failures back itself, a full disk among them
            db.execute("ROLLBACK")
        raise


def meta_get(db: sqlite3.Connection, key: str) -> str | None:
    row = db.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return None if row is None else row["value"]


def meta_set(db: sqlite3.Connection, key: str, value: str) -> None:
    db.execute("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
               (key, value))


def append_event(db: sqlite3.Connection, type: str, target: str | None, data: dict, now: float) -> int:
    """Append one event of C2.1 and return its seq. `target` says what the event is about, for the store's own use
    and never served: an `item` event's item id, which compaction reads, and a `message` event's chat id."""
    if type not in EVENT_TYPES:
        raise ValueError(f"an event's type is item, message, hold or roster, not {type!r}")
    cursor = db.execute("INSERT INTO events (at, type, target, data) VALUES (?, ?, ?, ?)",
                        (ts(now), type, target, _json(data)))
    return cursor.lastrowid


def put_item(db: sqlite3.Connection, item: dict, now: float, tag_key: bytes) -> dict:
    """Store `item` whole and announce it, and return the item as stored. The store fills `display_digest` (C5.1)
    and `tag` (C7.1) from the item as given, so a withheld form, which has lost the words the digest covers, is
    refused with a ValueError rather than stored over the item. When nothing but `seq` and `rev` differs from the
    stored item, that item is returned and nothing is appended. Otherwise the item takes the next `rev` and one
    `item` event, whose seq becomes its own and whose data is its snapshot (C2.1, C1.6). `closed_at` is set when
    the item's `stream` becomes null and cleared when it returns."""
    item = {**item, "display_digest": display_digest(item), "tag": tag_of(item["id"], tag_key)}
    with txn(db):
        row = db.execute("SELECT rev, closed_at, data FROM items WHERE id = ?", (item["id"],)).fetchone()
        if row is not None:
            stored = json.loads(row["data"])
            if _same_but_seq_and_rev(item, stored):
                return stored
        seq = append_event(db, "item", item["id"], {}, now)  # a placeholder, until the snapshot knows its seq
        item.update(seq=seq, rev=1 if row is None else row["rev"] + 1)
        db.execute("UPDATE events SET data = ? WHERE seq = ?", (_json(snapshot(item)), seq))
        if item["stream"] is not None:
            closed_at = None
        else:  # out of the stream, since this write or since an earlier one that took it out
            closed_at = row["closed_at"] if row is not None and row["closed_at"] is not None else now
        data = _json(item)
        db.execute(_UPSERT_ITEM, {
            "id": item["id"], "seq": seq, "rev": item["rev"], "kind": item["kind"], "source": item["source"],
            "state": item["state"], "stream": item["stream"], "since": item["since"], "host": item["asker"]["host"],
            "session_id": item["asker"]["session_id"], "positron": int(item["positron"]), "tag": item["tag"],
            "display_digest": item["display_digest"], "closed_at": closed_at, "data": data})
    return json.loads(data)


def get_item(db: sqlite3.Connection, item_id: str) -> dict | None:
    """The item whole, its context included, or None."""
    row = db.execute("SELECT data FROM items WHERE id = ?", (item_id,)).fetchone()
    return None if row is None else json.loads(row["data"])


def open_items(db: sqlite3.Connection) -> list[dict]:
    """Every open item, whole, in the order of their last change: those in the stream, and those out of it while
    their answer is on its way."""
    # json_each takes a whole list as one parameter, here and in the queries below
    rows = db.execute("SELECT data FROM items WHERE stream IS NOT NULL OR state IN (SELECT value FROM json_each(?)) "
                      "ORDER BY seq", (json.dumps(IN_FLIGHT_STATES),))
    return [json.loads(row["data"]) for row in rows]


def items_by_ids(db: sqlite3.Connection, ids: list[str]) -> list[dict]:
    """The stored items among `ids`, whole, in the order asked and each once; an unknown id is left out."""
    rows = db.execute("SELECT id, data FROM items WHERE id IN (SELECT value FROM json_each(?))", (json.dumps(ids),))
    found = {row["id"]: json.loads(row["data"]) for row in rows}
    return [found[item_id] for item_id in dict.fromkeys(ids) if item_id in found]


def put_message(db: sqlite3.Connection, message: dict, now: float, source_key: str, positron: bool) -> dict:
    """Store a chat message (C2.2) whole under `source_key`, the place it was read from, and return it as stored,
    by `put_item`'s rule: when nothing but `seq` and `rev` differs, the stored message is returned and nothing is
    appended; otherwise the next `rev` and one `message` event, whose data is the message, withheld when
    `positron` (C1.6). A message keeps the id it was first stored with (C2.2: it never changes), and a new one the
    gateway made, which arrives with `message_id` None, takes `m-<seq of its first event>`."""
    with txn(db):
        row = db.execute("SELECT message_id, rev, data FROM messages WHERE source_key = ?", (source_key,)).fetchone()
        if row is not None:
            message = {**message, "message_id": row["message_id"]}
            stored = json.loads(row["data"])
            if _same_but_seq_and_rev(message, stored):
                return stored
        seq = append_event(db, "message", message["chat_id"], {}, now)  # a placeholder, as in put_item
        message_id = f"m-{seq}" if message["message_id"] is None else message["message_id"]
        message = {**message, "message_id": message_id, "seq": seq, "rev": 1 if row is None else row["rev"] + 1}
        db.execute("UPDATE events SET data = ? WHERE seq = ?",
                   (_json(withhold_message(message) if positron else message), seq))
        data = _json(message)
        db.execute(_UPSERT_MESSAGE, {"chat_id": message["chat_id"], "message_id": message_id,
                                     "source_key": source_key, "seq": seq, "rev": message["rev"],
                                     "at": message["at"], "data": data})
    return json.loads(data)


def get_messages(db: sqlite3.Connection, chat_id: str, before: int | None, limit: int) -> tuple[list[dict], bool]:
    """A page of a chat's messages, whole, newest first (CC-21): the `limit` with the highest `seq` below `before`,
    or the highest of all when it is None, and whether older ones remain."""
    rows = db.execute("SELECT data FROM messages WHERE chat_id = :chat AND (:before IS NULL OR seq < :before) "
                      "ORDER BY seq DESC LIMIT :n", {"chat": chat_id, "before": before, "n": limit + 1}).fetchall()
    return [json.loads(row["data"]) for row in rows[:limit]], len(rows) > limit


def set_return_at(db: sqlite3.Connection, item_id: str, at: float | None) -> None:
    """When a marked-read item comes back to the stream (C1.4: after Mark read's 4 hours), or None for never."""
    db.execute("UPDATE items SET return_at = ? WHERE id = ?", (at, item_id))


def due_returns(db: sqlite3.Connection, now: float) -> list[str]:
    """The ids of the items whose `return_at` has come, the earliest first."""
    rows = db.execute("SELECT id FROM items WHERE return_at <= ? ORDER BY return_at, id", (now,))
    return [row["id"] for row in rows]


def head_seq(db: sqlite3.Connection) -> int:
    """The seq a device syncs up to: the newest event's, and never below `compacted_through`, since compaction
    may have deleted the newest. A seq only increases (C2.1), and a device repeats its sync until `next` equals
    the head (C2.4), so a head below a seq already served would hold it there."""
    (newest,) = db.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()
    return max(newest, compacted_through(db))


def events_after(db: sqlite3.Connection, after: int, limit: int) -> list[dict]:
    """At most `limit` events after seq `after`, oldest first, as C2.1's envelopes."""
    rows = db.execute("SELECT seq, at, type, data FROM events WHERE seq > ? ORDER BY seq LIMIT ?", (after, limit))
    return [{"seq": row["seq"], "at": row["at"], "type": row["type"], "data": json.loads(row["data"])}
            for row in rows]


def compact(db: sqlite3.Connection, now: float) -> int:
    """C2.5: delete the events older than 30 days, except, for each item in none of the closed states, its latest
    `item` event, the one that carries its snapshot. The highest seq deleted goes into `meta.compacted_through`,
    which never goes down. Returns the number of events deleted."""
    doomed = ("FROM events WHERE at < ? AND seq NOT IN ("
              "SELECT MAX(e.seq) FROM events AS e JOIN items AS i ON i.id = e.target "
              "WHERE e.type = 'item' AND i.state NOT IN (SELECT value FROM json_each(?)) GROUP BY e.target)")
    params = (ts(now - EVENTS_KEPT_S), json.dumps(sorted(CLOSED_STATES)))
    with txn(db):
        (highest,) = db.execute("SELECT MAX(seq) " + doomed, params).fetchone()
        if highest is None:
            return 0
        deleted = db.execute("DELETE " + doomed, params).rowcount
        meta_set(db, "compacted_through", str(max(highest, compacted_through(db))))
    return deleted


def compacted_through(db: sqlite3.Connection) -> int:
    """The highest seq compaction has deleted, 0 before any: a cursor below it has missed events."""
    value = meta_get(db, "compacted_through")
    return 0 if value is None else int(value)


def prune(db: sqlite3.Connection, now: float) -> int:
    """Delete what has outlived its keeping, and return the number of items deleted. An item goes 30 days after it
    left the stream, unless it is in flight (design §12.9). Audit records go after a year, the oldest first, once
    the last of them is kept as C2.4's `audit.base` in `meta.audit_base_seq` and `meta.audit_base_hash`. Nonces
    go 600 s after they were seen."""
    with txn(db):
        deleted = db.execute("DELETE FROM items WHERE stream IS NULL AND closed_at < ? "
                             "AND state NOT IN (SELECT value FROM json_each(?))",
                             (now - CLOSED_ITEMS_KEPT_S, json.dumps(IN_FLIGHT_STATES))).rowcount
        # Only a run from the first record goes, so the chain still links from its base to the head where a clock
        # ran behind and a record younger than a year precedes an older one.
        (young,) = db.execute("SELECT MIN(seq) FROM audit WHERE at >= ?", (ts(now - AUDIT_KEPT_S),)).fetchone()
        last = db.execute("SELECT seq, hash FROM audit WHERE :young IS NULL OR seq < :young ORDER BY seq DESC LIMIT 1",
                          {"young": young}).fetchone()
        if last is not None:
            meta_set(db, "audit_base_seq", str(last["seq"]))
            meta_set(db, "audit_base_hash", last["hash"])
            db.execute("DELETE FROM audit WHERE seq <= ?", (last["seq"],))
        db.execute("DELETE FROM seen_nonces WHERE seen_at < ?", (now - NONCES_KEPT_S,))
    return deleted


def _json(doc: dict) -> str:
    """The text a row or an event keeps: compact JSON, its text as written rather than escaped to ASCII."""
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def _same_but_seq_and_rev(new: dict, stored: dict) -> bool:
    """Whether two items, or two messages, differ in nothing but `seq` and `rev`. They are compared as JSON, where
    `true` is not `1`, as it is to Python's `==`."""
    def rest(doc: dict) -> str:
        return json.dumps({k: v for k, v in doc.items() if k not in ("seq", "rev")}, sort_keys=True,
                          ensure_ascii=False, allow_nan=False)
    return rest(new) == rest(stored)
