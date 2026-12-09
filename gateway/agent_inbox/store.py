"""The item store (design §12.6): one SQLite file in WAL mode holding the items, the chat messages and the
append-only event log that sync serves (C2.1, C2.4), beside the tables that later parts of the gateway fill.
Compaction and pruning keep the log to 30 days, save each open item's latest event, closed items to 30 days and
the audit to a year, save the records that an active device still needs (C2.5, design §12.9; `prune`).

An item or a message is written in one transaction with the event that announces it, so neither is ever stored
without the other. Both are stored whole, text included, for the calls of C1.6 that serve it; their events carry
only the forms C2.1 and C1.6 allow.
"""
import base64
import json
import os
import sqlite3
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import quote

from agent_inbox.canonical import sha256_hex
from agent_inbox.clock import is_timestamp, parse_ts, ts
from agent_inbox.logrule import log_event
from agent_inbox.model import CLOSED_STATES, display_digest, select_of, snapshot, tag_of, withhold_message

SCHEMA_VERSION = "12"
BUSY_TIMEOUT_S = 5.0  # how long a connection to the store waits out another's lock before it is `database is locked`
# Whether a store's commits and checkpoints are synced with F_FULLFSYNC (`open_store`): true, as shipped. The
# test suite alone sets it false, in its own process (`tests/conftest.py`): the full sync is a flush of the whole
# drive at every commit, most of the suite's clock, and no test but the store's own is of it. Nothing of the
# gateway sets it, and a process that a test starts has it true.
FULL_FSYNC = True

# Version 12. Later tasks use these names; none adds a table. A used pair code keeps the comparison code its POST was
# shown, and a rekey's code also the new roster key, which waits there for the terminal (C6.4; the coordinator's
# ruling on Task 10): the two columns of `pair_codes` that version 2 adds to version 1. The holds still pending are
# indexed by their due time, which the hold manager polls four times a second, and every hold by its item, which the
# engine's listener looks up for each item it closes: the two indexes that version 3 adds (the coordinator's ruling on
# Task 29), so that neither look reads the whole table, 30 days of holds (`prune`). Version 3's items also carry
# `native.kind`, a page's kind as the scanner paged it (the coordinator's ruling on Task 26), which `_migrate_from_2`
# gives the items of a version 2 store. Version 4 gives each hold its `note`, what the write itself carries that no
# other column holds, the reason of a Mark read or the decision of a D-n undo, and its `prior_state`, the state and
# the reason each of its items had when the hold took it, which an undo or a restart gives back; and each conductor
# send its `hold_id` and `device_id`, so that the record of a send cut off names its hold after a restart too (the
# coordinator's rulings on Tasks 32, 33 and 34): the four columns that version 4 adds to version 3. Version 5 gives each
# device its `judged_build`, the build a sync last judged, null after pairing, so that the build a device paired with is
# judged at its first sync; each conductor send its own stamp, `created_at`, by which prune ages a send whose hold is
# gone; and the audit an index on its op, which the health's and the checks' reads of one kind of record take (the
# coordinator's rulings on Tasks 36 and 37, in 40c): the two columns and the index that version 5 adds to version 4.
# Version 6 gives each device, and each rekey's code, its `roster_guard`, what guards its roster key (C6.2, C6.5; null,
# for a device or a rekey stored before it, read as `biometry`): the two columns that version 6 adds to version 5.
# Version 7 adds the notifier's four tables (C7.5; the notifier plan's decisions 1 and 2): `ha_nonces`, the hash of each
# nonce issued, with its two indexes, by tag and by item, for the voiding; `notifications`, what was sent under each
# tag; `ha_queue`, the posts still owed to Home Assistant; and `ha_arrivals`, what the notifier keeps of each item it
# has seen: the moment its debounce runs from, whether presence held it back, and how it last stood. Version 8 adds
# `steward_lines`, the decision-89 signal's (C8.11; `agent_inbox.stewardlines`): one row for each line of a steward's
# question that counts, by the steward, the q-id and the SHA-256 of the line, with when the gateway first read it, the
# dedupe keys of its pages as a JSON list of at most 8, and whether it was judged missed. It holds no text, and
# nothing prunes it: the report's days go back as far as John asks. Version 9 adds `declarations`, one row for each
# declared question's record that the gateway has judged (C8.12; `agent_inbox.declared`), by the record's id: the
# session it was bound to, the record's `at`, its `verdict`, `item`, `card`, `chat` or `dropped`, the `reason` of a
# drop, the item it made or decorated, when it was judged, and for an accepted one the `record` itself as JSON, null
# for a dropped one, whose row holds no text; then the columns that the later parts of that module fill for an
# accepted one, null until then, `response`, `router_id`, `prior`, `winner` and `ended_at`, and `capped`, 0 unless
# C8.12's cap took the declaration's time-sensitivity. Version 10 adds the name that `agent-inbox pair` gives a web
# device (C6.2), kept with its pairing code as `pair_codes.name`, last in its table: null for a code issued without
# one, and in every row of a version 9 store. Version 11 adds web push's three tables (C7.5; the web app's design,
# 10.3), what a push device keeps for itself where Home Assistant has version 7's: `push_subscriptions`, one row for
# each device whose browser has subscribed, with the push service's address for it, a bearer address that this column
# alone holds, the browser's two keys, when the service last accepted a message for it, and the device's own outage;
# `push_queue`, the messages still owed to each device, `ha_queue`'s columns from `tag` to `first_failed_at` with the
# device before them and, after them, the number of the decision that made the row and whether its acceptance is to
# count toward the day; and `push_cards`, what stands under each tag on each device, by the device and the tag. No
# row of the three holds a word of an item. Version 12 adds the audit's `write_id`, last in its table: the id of the
# device's making that a signed write names which is no answer and no message (C3.1), copied from the record's body as
# its `answer_id` and `message_id` are, null in a record that names none and in every record of a version 11 store,
# so that a sync's summary serves it beside the two (C2.4) and a device holds each such write to its journal; and an
# index on it, of the records that name one, by which a write's id is found spent (`audit.write_named`; C3.1). And it
# adds two more indexes of the audit, of the records that name an `answer_id` and of those that name a `message_id`,
# each led by the record's device, by which the first record that names an answer's or a message's id in a device's
# name is found, the record that binds the id (`first_record_naming`; C3.1; the fix wave's Task 50).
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
  answer_id TEXT, reason TEXT, created_at REAL NOT NULL, note TEXT, prior_state TEXT);
CREATE INDEX holds_held_due ON holds (due_at) WHERE state = 'held';
CREATE INDEX holds_target ON holds (target);
CREATE TABLE devices (device_id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL,
  key_storage TEXT NOT NULL, state TEXT NOT NULL, awaiting TEXT NOT NULL, sig_key BLOB NOT NULL,
  roster_key BLOB NOT NULL, comparison_code TEXT, created_at REAL NOT NULL, paired_at REAL,
  revoked_at REAL, approved_by TEXT, build TEXT, judged_build TEXT, roster_guard TEXT);
CREATE TABLE enrolled_keys (key_sha256 TEXT PRIMARY KEY, device_id TEXT NOT NULL);
CREATE TABLE pair_codes (code_sha256 TEXT PRIMARY KEY, expires_at REAL NOT NULL, rekey TEXT, used_at REAL,
  device_id TEXT, comparison_code TEXT, roster_key BLOB, roster_guard TEXT, name TEXT);
CREATE TABLE seen_nonces (keyid TEXT NOT NULL, nonce TEXT NOT NULL, seen_at REAL NOT NULL,
  PRIMARY KEY (keyid, nonce));
CREATE TABLE checks (name TEXT PRIMARY KEY, episode INTEGER NOT NULL, open INTEGER NOT NULL,
  opened_at REAL, cleared_at REAL);
CREATE TABLE noise (item_id TEXT NOT NULL, dedupe_key TEXT, location TEXT, device_id TEXT NOT NULL, at REAL NOT NULL);
CREATE TABLE conductor_sends (send_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, chat_id TEXT NOT NULL,
  message_id TEXT, item_id TEXT, op TEXT NOT NULL, prompt TEXT NOT NULL, baseline TEXT,
  sent_at REAL, state TEXT NOT NULL, reply_message_id TEXT, hold_id TEXT, device_id TEXT, created_at REAL);
CREATE TABLE refresh_requests (request_id TEXT PRIMARY KEY, device_id TEXT NOT NULL,
  requested_at REAL NOT NULL, state TEXT NOT NULL);
CREATE TABLE audit (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, op TEXT NOT NULL, device_id TEXT,
  answer_id TEXT, message_id TEXT, body TEXT NOT NULL, body_sha256 TEXT NOT NULL, hash TEXT NOT NULL,
  write_id TEXT);
CREATE INDEX audit_op ON audit (op);
CREATE INDEX audit_write ON audit (write_id) WHERE write_id IS NOT NULL;
CREATE INDEX audit_answer ON audit (device_id, answer_id) WHERE answer_id IS NOT NULL;
CREATE INDEX audit_message ON audit (device_id, message_id) WHERE message_id IS NOT NULL;
CREATE TABLE ha_nonces (hash TEXT PRIMARY KEY, item_id TEXT NOT NULL, tag TEXT NOT NULL, choice TEXT NOT NULL,
  kind TEXT NOT NULL, auth INTEGER NOT NULL, destructive INTEGER NOT NULL, display_digest TEXT NOT NULL,
  issued_at REAL NOT NULL, expires_at REAL NOT NULL, state TEXT NOT NULL);
CREATE INDEX ha_nonces_tag ON ha_nonces (tag, state);
CREATE INDEX ha_nonces_item ON ha_nonces (item_id, state);
CREATE TABLE notifications (tag TEXT PRIMARY KEY, item_id TEXT, level TEXT, buttons TEXT NOT NULL,
  first_at REAL, last_at REAL, count INTEGER NOT NULL, result TEXT NOT NULL, cleared_at REAL,
  display_digest TEXT);
CREATE TABLE ha_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL, what TEXT NOT NULL,
  level TEXT, line TEXT, wanted_at REAL NOT NULL, attempts INTEGER NOT NULL, next_at REAL NOT NULL,
  first_failed_at REAL);
CREATE TABLE ha_arrivals (item_id TEXT PRIMARY KEY, seen_at REAL NOT NULL, state TEXT NOT NULL,
  held INTEGER NOT NULL, still_open INTEGER NOT NULL, closed_at REAL);
CREATE TABLE steward_lines (steward TEXT NOT NULL, q TEXT NOT NULL, line_sha256 TEXT NOT NULL,
  first_read REAL NOT NULL, keys TEXT NOT NULL, missed INTEGER NOT NULL, PRIMARY KEY (steward, q, line_sha256));
CREATE TABLE declarations (id TEXT PRIMARY KEY, session_id TEXT, at REAL NOT NULL, verdict TEXT NOT NULL,
  reason TEXT, item_id TEXT, judged_at REAL NOT NULL, record TEXT, response TEXT, router_id TEXT,
  capped INTEGER NOT NULL DEFAULT 0, prior TEXT, winner TEXT, ended_at REAL);
CREATE TABLE push_subscriptions (device_id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, p256dh BLOB NOT NULL,
  auth BLOB NOT NULL, created_at REAL NOT NULL, last_ok_at REAL, state TEXT NOT NULL,
  outage_open INTEGER NOT NULL, failed_at REAL, ended_at REAL);
CREATE TABLE push_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, tag TEXT NOT NULL,
  what TEXT NOT NULL, level TEXT, line TEXT, wanted_at REAL NOT NULL, attempts INTEGER NOT NULL,
  next_at REAL NOT NULL, first_failed_at REAL, decision INTEGER NOT NULL, counts INTEGER NOT NULL);
CREATE TABLE push_cards (device_id TEXT NOT NULL, tag TEXT NOT NULL, item_id TEXT, level TEXT,
  first_at REAL, last_at REAL, count INTEGER NOT NULL, result TEXT NOT NULL, closed_at REAL,
  PRIMARY KEY (device_id, tag));
"""

# What version 2 adds to a version 1 store: the rekey's two columns of `pair_codes`, as SCHEMA declares them. Task 10d
# added them to version 1 in place, so a version 1 store made since has them already (the coordinator's ruling on
# Task 10d).
_ADDED_IN_2 = (("pair_codes", "comparison_code", "TEXT"), ("pair_codes", "roster_key", "BLOB"))
# What version 3 adds to a version 2 store: the holds' two indexes, as SCHEMA declares them, and `native.kind` in
# each item (`_kind_in_version_2`).
_ADDED_IN_3 = tuple(statement.strip() for statement in SCHEMA.split(";") if "CREATE INDEX holds_" in statement)
# What version 4 adds to a version 3 store: the holds' two columns and the conductor sends' two, as SCHEMA declares
# them, last in their tables.
_ADDED_IN_4 = (("holds", "note", "TEXT"), ("holds", "prior_state", "TEXT"), ("conductor_sends", "hold_id", "TEXT"),
               ("conductor_sends", "device_id", "TEXT"))
# What version 5 adds to a version 4 store: the devices' column and the sends' one, as SCHEMA declares them, last in
# their tables, and the audit's index (`_migrate_from_4`).
_ADDED_IN_5 = (("devices", "judged_build", "TEXT"), ("conductor_sends", "created_at", "REAL"))
_INDEXED_IN_5 = tuple(statement.strip() for statement in SCHEMA.split(";") if "CREATE INDEX audit_op" in statement)
# What version 6 adds to a version 5 store: the roster guard of the devices and of the rekeys' codes, as SCHEMA
# declares them, last in their tables (`_migrate_from_5`).
_ADDED_IN_6 = (("devices", "roster_guard", "TEXT"), ("pair_codes", "roster_guard", "TEXT"))
# What version 7 adds to a version 6 store: the notifier's four tables and the nonces' two indexes, each statement as
# SCHEMA declares it, taken by the name it makes and in SCHEMA's order, a table before its indexes
# (`_migrate_from_6`).
_MADE_IN_7 = frozenset({"ha_nonces", "ha_nonces_tag", "ha_nonces_item", "notifications", "ha_queue", "ha_arrivals"})
_ADDED_IN_7 = tuple(statement.strip() for statement in SCHEMA.split(";")
                    if statement.strip() and statement.split()[2] in _MADE_IN_7)
# What version 8 adds to a version 7 store: the steward lines' table, as SCHEMA declares it (`_migrate_from_7`).
_ADDED_IN_8 = tuple(statement.strip() for statement in SCHEMA.split(";") if "CREATE TABLE steward_lines" in statement)
# What version 9 adds to a version 8 store: the declarations' table, as SCHEMA declares it (`_migrate_from_8`).
_ADDED_IN_9 = tuple(statement.strip() for statement in SCHEMA.split(";") if "CREATE TABLE declarations" in statement)
# What version 10 adds to a version 9 store: the name kept with a pairing code, as SCHEMA declares it, last in its
# table (`_migrate_from_9`).
_ADDED_IN_10 = (("pair_codes", "name", "TEXT"),)
# What version 11 adds to a version 10 store: web push's three tables, each statement as SCHEMA declares it, taken by
# the table it makes and in SCHEMA's order (`_migrate_from_10`).
_ADDED_IN_11 = tuple(statement.strip() for statement in SCHEMA.split(";")
                     if any(f"CREATE TABLE {table} (" in statement
                            for table in ("push_subscriptions", "push_queue", "push_cards")))
# What version 12 adds to a version 11 store: the audit's `write_id`, as SCHEMA declares it, last in its table, and
# three indexes of the audit, that column's and the two of the ids that the first record binds, each statement as
# SCHEMA declares it and in SCHEMA's order (`_migrate_from_11`).
_ADDED_IN_12 = (("audit", "write_id", "TEXT"),)
_INDEXED_IN_12 = tuple(statement.strip() for statement in SCHEMA.split(";")
                       if any(f"CREATE INDEX {index} ON" in statement
                              for index in ("audit_write", "audit_answer", "audit_message")))
# How version 2 told a stale steward STATUS page and a stall page from an error page: by the scanner's `where` for the
# one and its own line for the other, which a page's notice holds as its ask. They are version 2's, so they are kept
# here as it wrote them and never imported: a later scanner that words a stall otherwise changes no item stored then.
_V2_STEWARD_WHERE = "steward"
_V2_STALL_ASK = "No meaningful pane progress for the policy threshold."

EVENT_TYPES = frozenset({"item", "message", "hold", "roster"})  # C2.1

# C1.4's states with a null `stream` whose answer is still on its way: the item is out of the stream but not done
# with, so it counts as open and is never pruned.
# `delivering` and `undelivered` are those of an answer of John's that was not delivered (C8.21): kept for another
# try, and, once the tries ended, until he says what becomes of it or the question goes.
IN_FLIGHT_STATES = ("held", "sending", "awaiting_confirmation", "delivering", "undelivered")

DAY = 86400.0
EVENTS_KEPT_S = 30 * DAY  # C2.5
CLOSED_ITEMS_KEPT_S = 30 * DAY  # design §12.9: 30 days for item content
AUDIT_KEPT_S = 365 * DAY  # design §12.9: one year for the audit
DECLARATIONS_KEPT_S = 30 * DAY  # C8.12: a declaration's row is pruned 30 days after its verdict
NONCES_KEPT_S = 600.0  # C4.3: the nonce cache keeps entries 10 minutes
HA_NONCES_KEPT_S = 30 * DAY  # C7.5: a notification's nonce keeps its row 30 days after it expires

# The ids a body may name, its record's columns too: the device, and the id of its own under which the device signed
# what the record tells of, an answer's, a message's, or that of a write which is neither (C3.1's `write_id`).
AUDIT_ID_COLUMNS = ("device_id", "answer_id", "message_id", "write_id")

# The audit records that prune keeps whatever their age (the coordinator's ruling on Task 10, carried to Tasks 36 and
# 38): each active device's newest `pair-confirm`, the terminal's confirmation that its pairing passed, which the
# health's `roster-unseen` looks for, and the newest `build-approve` of each commit that an active device runs, not
# refused, so that a build approved over a year ago stays approved while it is installed. They stay below the chain's
# base, out of its links, until no active device needs them, each named by its seq and digest in `meta.audit_kept`
# (`audit_kept`), from which `audit.verify_chain` vouches for them. A field of a body or of a build is read only from
# one that is JSON, which json_extract would otherwise refuse, failing the whole prune.
KEPT_AUDIT_OPS = ("pair-confirm", "build-approve")
# The records prune deals with, its own: those above the base it starts from (`:old`), the chain's, and those below it
# that it left there itself (`:left`, their seqs: `left_by_prune`). The rule weighs only these, so that a record written
# below the base since can never displace one that prune keeps.
_PRUNES = "(seq > :old OR seq IN (SELECT value FROM json_each(:left)))"
_BODY_COMMIT = "(CASE WHEN json_valid(body) THEN json_extract(body, '$.commit') END)"
_KEPT_AUDIT = f"""
SELECT MAX(seq) FROM audit WHERE {_PRUNES} AND op = 'pair-confirm'
  AND device_id IN (SELECT device_id FROM devices WHERE state = 'active') GROUP BY device_id
UNION ALL
SELECT MAX(seq) FROM audit WHERE {_PRUNES} AND op = 'build-approve'
  AND (CASE WHEN json_valid(body) THEN json_extract(body, '$.verdict') END) IS NOT 'refused'
  AND {_BODY_COMMIT} IN (SELECT CASE WHEN json_valid(build) THEN json_extract(build, '$.commit') END FROM devices
                        WHERE state = 'active')
  GROUP BY {_BODY_COMMIT}
"""

# C1.2's Notified, its seven fields in their order: the columns of `notifications` that its item serves as `notified`
# (C7.5), the three times among them, which the row keeps as Unix seconds and the item as C0.3's timestamps.
NOTIFIED_FIELDS = ("level", "buttons", "first_at", "last_at", "count", "result", "cleared_at")
_NOTIFIED_TIMES = ("first_at", "last_at", "cleared_at")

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


def open_ro(path: Path) -> sqlite3.Connection:
    """A read-only connection to the store at `path`, for a read off the event loop, as the history's search is: the
    path percent-encoded in the URI, so that a `?`, `#` or `%` in it names no other file, `mode=ro`, so that a store not
    there is never made and no row is written, its rows `sqlite3.Row`s and its transactions begun only by the caller,
    as `open_store`'s are, and the store's own busy timeout, so that a read waits out a lock as the store's own
    connection does (the coordinator's ruling on Tasks 30c and 31, in 35c). A WAL store that has no sidecar files,
    closed by its last writer, gains its `-wal` and `-shm` files at such a read all the same, and keeps them (the
    coordinator's ruling on Task 39, in 40d): the gateway's own reads never meet one, since it holds its store open
    while it serves, and a read that must make nothing beside a store reads it `immutable=1` while it has none."""
    db = sqlite3.connect(f"file:{quote(str(path))}?mode=ro", uri=True, timeout=BUSY_TIMEOUT_S, isolation_level=None)
    db.row_factory = sqlite3.Row
    return db


class WrongEnvironment(RuntimeError):
    """A store that its `meta.env` names as another environment's than its opener's (`open_store`)."""


def open_store(path: Path, env: str | None = None) -> sqlite3.Connection:
    """Open the store at `path`, making it if need be. Its directory is made mode 0700 and the file 0600, whatever
    modes they had, before SQLite opens it; SQLite gives the WAL and shared-memory files the database's mode. The
    connection is in WAL mode with `isolation_level=None`, so that only `txn` begins transactions, and syncs its
    commits and checkpoints with F_FULLFSYNC (while FULL_FSYNC is true, as it is but in a test). A new store
    takes the schema and `meta.schema_version`; a version 1 store is brought to version 2 (`_migrate_from_1`), a
    version 2 store to version 3 (`_migrate_from_2`), a version 3 store to version 4 (`_migrate_from_3`), a version
    4 store to version 5 (`_migrate_from_4`), a version 5 store to version 6 (`_migrate_from_5`), a version 6 store
    to version 7 (`_migrate_from_6`), a version 7 store to version 8 (`_migrate_from_7`), a version 8 store to
    version 9 (`_migrate_from_8`), a version 9 store to version 10 (`_migrate_from_9`), a version 10 store to
    version 11 (`_migrate_from_10`) and a version 11 store to version 12 (`_migrate_from_11`), one step after another,
    in the transaction that reads its version; a store of any other version is refused with a RuntimeError.

    `env` is the opener's environment, `prod` or `dev`, which the store keeps as `meta.env` from its making, or from
    the first opener that names one, for a store made by one that named none, as a test's is (M29 of the whole-branch
    review, ruled by the coordinator): a store whose `meta.env` names the other is refused before anything is
    migrated or written, WrongEnvironment, so that the development gateway, whose devices hold software keys, never
    pairs into or serves production's store, nor the reverse. An opener that names none checks nothing."""
    path = Path(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    path.parent.chmod(0o700)
    os.close(os.open(path, os.O_RDWR | os.O_CREAT, 0o600))
    path.chmod(0o600)
    db = sqlite3.connect(path, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute(f"PRAGMA busy_timeout={round(BUSY_TIMEOUT_S * 1000)}")
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("PRAGMA foreign_keys=ON")
    # On macOS, fsync leaves a commit in the drive's cache, and an act that follows it (a hold, an outcome, a call
    # record) would outlive it at a power cut; F_FULLFSYNC flushes it, at a commit and at a checkpoint (M45 of the
    # whole-branch review). The store commits a few times a second at most. FULL_FSYNC is true wherever the
    # gateway runs.
    db.execute(f"PRAGMA fullfsync={'ON' if FULL_FSYNC else 'OFF'}")
    db.execute(f"PRAGMA checkpoint_fullfsync={'ON' if FULL_FSYNC else 'OFF'}")
    with txn(db):
        made = db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'").fetchone() is not None
        kept = meta_get(db, "env") if made else None
        if env is not None and kept not in (None, env):
            pass  # another environment's store: refused below, nothing migrated or written
        elif not made:
            for statement in SCHEMA.split(";"):
                if statement.strip():
                    db.execute(statement)
            meta_set(db, "schema_version", SCHEMA_VERSION)
        else:
            if meta_get(db, "schema_version") == "1":
                _migrate_from_1(db)
            if meta_get(db, "schema_version") == "2":
                _migrate_from_2(db)
            if meta_get(db, "schema_version") == "3":
                _migrate_from_3(db)
            if meta_get(db, "schema_version") == "4":
                _migrate_from_4(db, time.time())
            if meta_get(db, "schema_version") == "5":
                _migrate_from_5(db)
            if meta_get(db, "schema_version") == "6":
                _migrate_from_6(db)
            if meta_get(db, "schema_version") == "7":
                _migrate_from_7(db)
            if meta_get(db, "schema_version") == "8":
                _migrate_from_8(db)
            if meta_get(db, "schema_version") == "9":
                _migrate_from_9(db)
            if meta_get(db, "schema_version") == "10":
                _migrate_from_10(db)
            if meta_get(db, "schema_version") == "11":
                _migrate_from_11(db)
        if env is not None and kept is None:
            meta_set(db, "env", env)
    if env is not None and kept not in (None, env):
        db.close()
        raise WrongEnvironment(f"the store {path} is the {kept} gateway's, not the {env} gateway's: give --env {kept}, "
                               f"or the {env} gateway's own --state-dir")
    version = meta_get(db, "schema_version")
    if version != SCHEMA_VERSION:
        db.close()
        raise RuntimeError(f"the store has schema version {version}; this gateway reads version {SCHEMA_VERSION}")
    return db


def _migrate_from_1(db: sqlite3.Connection) -> None:
    """Bring a version 1 store to version 2, inside the caller's transaction: add each column of `_ADDED_IN_2` that
    its table lacks (`_add_columns`), then record version 2."""
    _add_columns(db, _ADDED_IN_2)
    meta_set(db, "schema_version", "2")


def _add_columns(db: sqlite3.Connection, added: tuple[tuple[str, str, str], ...]) -> None:
    """In the caller's transaction, each `(table, column, declared type)` of `added` that its table lacks, after the
    columns it has, as SCHEMA places it. Its rows are kept, the new columns null in them."""
    for table, column, declared in added:
        if column not in {row["name"] for row in db.execute(f"PRAGMA table_info({table})")}:
            db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {declared}")


def _migrate_from_2(db: sqlite3.Connection) -> None:
    """Bring a version 2 store to version 3, inside the caller's transaction: make the holds' two indexes of
    `_ADDED_IN_3`, as SCHEMA declares them, give each item that lacks it the `native.kind` of version 3
    (`_kind_in_version_2`), then record version 3. Its rows are kept, each item with its `seq`, `rev`, digest and tag,
    since the key is no part of what the digest covers (C5.1); and the log is kept as it was written, as every event
    is, so an item's events carry the key from its next change on (the review of Task 30c)."""
    for statement in _ADDED_IN_3:
        db.execute(statement)
    for row in db.execute("SELECT id, data FROM items").fetchall():
        item = json.loads(row["data"])
        if "kind" not in item["native"]:
            item["native"]["kind"] = _kind_in_version_2(item)
            db.execute("UPDATE items SET data = ? WHERE id = ?", (_json(item), row["id"]))
    meta_set(db, "schema_version", "3")


def _migrate_from_3(db: sqlite3.Connection) -> None:
    """Bring a version 3 store to version 4, inside the caller's transaction: add each column of `_ADDED_IN_4` that its
    table lacks (`_add_columns`), then record version 4. A hold or a send of version 3 keeps its row, its new columns
    null: no note, no prior state, and no hold or device named."""
    _add_columns(db, _ADDED_IN_4)
    meta_set(db, "schema_version", "4")


def _migrate_from_4(db: sqlite3.Connection, now: float) -> None:
    """Bring a version 4 store to version 5, inside the caller's transaction: add each column of `_ADDED_IN_5` that its
    table lacks (`_add_columns`) and make the audit's index, as SCHEMA declares them, then record version 5. A device
    keeps its row, its `judged_build` the build that version 4 kept as checked last for it, by its id, in
    `meta.build_checked`, which goes, and else null, so that its next sync judges the build it reports (the
    coordinator's ruling on Task 37, in 40c); and each send takes its own stamp, `created_at`: its `sent_at`, else its
    hold's `created_at`, else `now`, the migration's time, so that prune can age it once its hold is gone (the
    coordinator's ruling on Task 36, in 40c)."""
    _add_columns(db, _ADDED_IN_5)
    for statement in _INDEXED_IN_5:
        db.execute(statement)
    db.execute("UPDATE devices SET judged_build = (SELECT checked.value FROM meta, json_each(CASE WHEN "
               "json_valid(meta.value) AND json_type(meta.value) = 'object' THEN meta.value ELSE '{}' END) AS checked "
               "WHERE meta.key = 'build_checked' AND checked.key = devices.device_id AND checked.type = 'object')")
    db.execute("DELETE FROM meta WHERE key = 'build_checked'")
    db.execute("UPDATE conductor_sends SET created_at = COALESCE(sent_at, (SELECT created_at FROM holds "
               "WHERE holds.hold_id = conductor_sends.hold_id), ?) WHERE created_at IS NULL", (now,))
    meta_set(db, "schema_version", "5")


def _migrate_from_5(db: sqlite3.Connection) -> None:
    """Bring a version 5 store to version 6, inside the caller's transaction: add each column of `_ADDED_IN_6` that its
    table lacks (`_add_columns`), then record version 6. A device or a waiting rekey of version 5 keeps its row, its
    `roster_guard` null, which reads as `biometry`, the guard of every device that version 5 paired (C6.2)."""
    _add_columns(db, _ADDED_IN_6)
    meta_set(db, "schema_version", "6")


def _migrate_from_6(db: sqlite3.Connection) -> None:
    """Bring a version 6 store to version 7, inside the caller's transaction: make the notifier's four tables and the
    nonces' two indexes of `_ADDED_IN_7`, as SCHEMA declares them, then record version 7. Its rows are kept as they
    were: no item of version 6 was notified, so each keeps its `notified` null, with its `seq` and `rev`."""
    for statement in _ADDED_IN_7:
        db.execute(statement)
    meta_set(db, "schema_version", "7")


def _migrate_from_7(db: sqlite3.Connection) -> None:
    """Bring a version 7 store to version 8, inside the caller's transaction: make the steward lines' table of
    `_ADDED_IN_8`, as SCHEMA declares it, then record version 8. The table begins empty: a line counts only from the
    gateway's first read of it in a fresh record (C8.11), so that a store of version 7 has none to carry over. Its
    other rows are kept as they were."""
    for statement in _ADDED_IN_8:
        db.execute(statement)
    meta_set(db, "schema_version", "8")


def _migrate_from_8(db: sqlite3.Connection) -> None:
    """Bring a version 8 store to version 9, inside the caller's transaction: make the declarations' table of
    `_ADDED_IN_9`, as SCHEMA declares it, then record version 9. The table begins empty: no record was judged before
    the gateway read the spool (C8.12), so that a store of version 8 has none to carry over. Its other rows are kept
    as they were."""
    for statement in _ADDED_IN_9:
        db.execute(statement)
    meta_set(db, "schema_version", "9")


def _migrate_from_9(db: sqlite3.Connection) -> None:
    """Bring a version 9 store to version 10, inside the caller's transaction: add each column of `_ADDED_IN_10` that
    its table lacks (`_add_columns`), then record version 10. A pairing code of version 9 keeps its row, its `name`
    null, as a code issued without one has it (C6.2)."""
    _add_columns(db, _ADDED_IN_10)
    meta_set(db, "schema_version", "10")


def _migrate_from_10(db: sqlite3.Connection) -> None:
    """Bring a version 10 store to version 11, inside the caller's transaction: make web push's three tables of
    `_ADDED_IN_11`, as SCHEMA declares them, then record version 11. Each begins empty: no browser subscribed before
    the gateway served the calls that subscribe one (C7.10), so that a store of version 10 has no subscription, nothing
    queued and no card to carry over. Its other rows are kept as they were."""
    for statement in _ADDED_IN_11:
        db.execute(statement)
    meta_set(db, "schema_version", "11")


def _migrate_from_11(db: sqlite3.Connection) -> None:
    """Bring a version 11 store to version 12, inside the caller's transaction: add each column of `_ADDED_IN_12` that
    its table lacks (`_add_columns`) and make each index of `_INDEXED_IN_12`, as SCHEMA declares it, where the store
    lacks it as well, then record version 12. An audit record of version 11 keeps its row, its body, its digest and
    its hash, so that the chain links as it did and a device's checkpoint stands; its `write_id` is null, as its body
    names none, which is what the verify holds the column to (`audit_record_whole`), so that column's index holds
    none of them, and the two of `answer_id` and `message_id` take each record that names one, as it stands."""
    _add_columns(db, _ADDED_IN_12)
    made = {row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}
    for statement in _INDEXED_IN_12:
        if statement.split()[2] not in made:  # CREATE INDEX <name>: as a column is added only where it is lacking
            db.execute(statement)
    meta_set(db, "schema_version", "12")


def _kind_in_version_2(item: dict) -> str | None:
    """The `native.kind` of an item that a version 2 store holds: for a `page:` item the kind that version 2's
    withdrawal read back from what the page was shaped as, `question` for one shaped as a question or as a notice that
    needs the pane, `steward` for a notice at the scanner's `steward`, `stall` for one whose ask is the scanner's line
    for a stall, and `error` for any other notice; so that the item is read as version 2 read it, an error whose text is
    that line reading as a stall, as it did there. Any other item takes null, as version 3's shapers leave it."""
    if not item["id"].startswith("page:"):
        return None
    if item["kind"] != "notice" or item["marks"]["needs_pane"] is not None:
        return "question"
    if item["native"]["location"] == _V2_STEWARD_WHERE:
        return "steward"
    return "stall" if item["ask"] == _V2_STALL_ASK else "error"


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


def audit_kept(db: sqlite3.Connection) -> dict[int, str]:
    """The audit records that prune left below the chain's base, by seq, each with its `body_sha256`, as prune names
    them in `meta.audit_kept` (`_prune_audit`): those that `audit.verify_chain` requires the records below the base to
    be, and none before a prune leaves one. A value that is not a JSON list of [seq, digest] pairs names none, one
    nested past the parser's depth included (the coordinator's ruling on Task 36, in 40c), and an entry that is not
    such a pair is passed over, so that what it would have named is no record prune left there."""
    value = meta_get(db, "audit_kept")
    try:
        pairs = [] if value is None else json.loads(value)
    except (ValueError, RecursionError):
        return {}
    if not isinstance(pairs, list):
        return {}
    return {pair[0]: pair[1] for pair in pairs
            if isinstance(pair, list) and len(pair) == 2 and type(pair[0]) is int and isinstance(pair[1], str)}


def audit_record_whole(row: sqlite3.Row) -> bool:
    """Whether an audit record's body hashes to its `body_sha256` and is an object whose seq, op and ids its columns
    repeat. The query hands over the body as the bytes stored (`CAST(body AS BLOB)`), so that whatever was written
    there is hashed as it stands rather than raising."""
    if sha256_hex(row["body"]) != row["body_sha256"]:
        return False
    try:
        body = json.loads(row["body"])
    except ValueError:  # rewritten whole, digest and link included, as something that is not JSON
        return False
    return isinstance(body, dict) and all(row[name] == body.get(name) for name in ("seq", "op", *AUDIT_ID_COLUMNS))


def left_by_prune(row: sqlite3.Row, named: dict[int, str]) -> bool:
    """Whether `row`, an audit record at or below the chain's base, is one that prune left there: `named`
    (`audit_kept`) names its seq with its `body_sha256`, it is of a kind that prune keeps whatever its age
    (`KEPT_AUDIT_OPS`), and it is whole (`audit_record_whole`). The verify passes such a record below the base, and
    no other (`audit.verify_chain`); prune deals with such a record as its own, and leaves any other as it found it."""
    return (named.get(row["seq"]) == row["body_sha256"] and row["op"] in KEPT_AUDIT_OPS
            and audit_record_whole(row))


def first_record_naming(db: sqlite3.Connection, device_id: str, named: str) -> sqlite3.Row | None:
    """The first record of the audit, by its seq, that names `named` in `device_id`'s name as an answer's id or as a
    message's, with its `seq`, its `op` and its `body`; None where no record of that device names it. It is the
    record that binds the id (C3.1, "The first record binds"; `api.writes.held_to_its_first_record`). The two columns
    are one id space: a reply's and a held chat's record name the id as `message_id` and their hold's as `answer_id`
    (C2.4), so both are asked. An id is its device's: another device's record of it is not looked at. Each column is
    read by its own index, which the device leads (`audit_answer`, `audit_message`), and one row of each, the lowest
    seq, so that the read costs the same however many records name the id; it goes back as far as the audit does,
    which prune cuts after a year. A record that names the id as a write's (`write_id`) is none of these
    (`audit.write_named`)."""
    found = [db.execute(f"SELECT seq, op, body FROM audit WHERE device_id = ? AND {column} = ? ORDER BY seq LIMIT 1",
                        (device_id, named)).fetchone() for column in ("answer_id", "message_id")]
    return min((row for row in found if row is not None), key=lambda row: row["seq"], default=None)


def accepted_under(db: sqlite3.Connection, device_id: str, named: str) -> bool:
    """Whether any record of the audit that names `named` in `device_id`'s name, as an answer's id or as a message's,
    is other than a refusal's: the record of a write that was accepted under the id, its own or its hold's. Such a
    record spends the id (C3.1, "The first record binds"; `api.writes.held_to_its_first_record`; W7's Task 61): after
    a refusal, an acceptance and the pruning of its row of `answers`, the first record alone, the refusal's, would let
    the same request be applied again. A refusal's record never spends an id, whatever it refused, so that a
    stranger's tries under John's id cannot shut out John's own request sent again. Each column is read by its own
    index, as `first_record_naming` reads it, and the read stops at the first such record. A body that is no JSON,
    which the gateway never writes, counts as one."""
    return any(db.execute(
        f"SELECT 1 FROM audit WHERE device_id = ? AND {column} = ? AND NOT (json_valid(body) "
        "AND COALESCE(json_extract(body, '$.verdict'), '') = 'refused') LIMIT 1",
        (device_id, named)).fetchone() is not None for column in ("answer_id", "message_id"))


def append_event(db: sqlite3.Connection, type: str, target: str | None, data: dict, now: float) -> int:
    """Append one event of C2.1 and return its seq. `target` says what the event is about, for the store's own use
    and never served: an `item` event's item id, which compaction reads, and a `message` event's chat id."""
    if type not in EVENT_TYPES:
        raise ValueError(f"an event's type is item, message, hold or roster, not {type!r}")
    cursor = db.execute("INSERT INTO events (at, type, target, data) VALUES (?, ?, ?, ?)",
                        (ts(now), type, target, _json(data)))
    return cursor.lastrowid


def put_item(db: sqlite3.Connection, item: dict, now: float, tag_key: bytes) -> dict:
    """Store `item` whole and announce it, and return the item as stored. The store fills `display_digest` (C5.1),
    `tag` (C7.1) and `select` (C1.1; `model.select_of`) from the item as given, so a withheld form, which has lost
    the words the digest covers, is
    refused with a ValueError rather than stored over the item. When nothing but `seq` and `rev` differs from the
    stored item, that item is returned and nothing is appended. Otherwise the item takes the next `rev` and one
    `item` event, whose seq becomes its own and whose data is its snapshot (C2.1, C1.6). `closed_at` is set when
    the item's `stream` becomes null and cleared when it returns.

    But an item that is out of the stream, and stays out, is stored with no event where its snapshot is the same
    (C2.1; the coordinator's ruling of 2026-12-04): what changed is nothing that an event carries, its context,
    or for a Positron item its words, and an event of it would be a frame to every open page for a row that
    shows none of it. The item keeps its `seq` and its `rev`, and the store holds what was given."""
    item = {**item, "select": select_of(item), "display_digest": display_digest(item),
            "tag": tag_of(item["id"], tag_key)}
    with txn(db):
        row = db.execute("SELECT rev, closed_at, data FROM items WHERE id = ?", (item["id"],)).fetchone()
        if row is not None:
            stored = json.loads(row["data"])
            if _same_but_seq_and_rev(item, stored):
                return stored
            # (the snapshot holds the stream, so one that is the same was out of it before too)
            if item["stream"] is None and _same_but_seq_and_rev(snapshot(item), snapshot(stored)):
                quiet = {**item, "seq": stored["seq"], "rev": stored["rev"]}
                db.execute("UPDATE items SET data = ? WHERE id = ?", (_json(quiet), item["id"]))
                return json.loads(_json(quiet))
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


def item_by_tag(db: sqlite3.Connection, tag: str) -> dict | None:
    """The item whole that the store holds under `tag` (C7.1), in any state, or None: a tag is one item's at most,
    since the column is unique, and the summary's tag is no item's."""
    row = db.execute("SELECT data FROM items WHERE tag = ?", (tag,)).fetchone()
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
    """A page of a chat's messages, whole, newest first (CC-21), and whether older ones remain. A message's place is
    its `at`, when it was written, ties by `seq`: a change to a message takes a new seq, and an order by seq would move
    John's message past the reply it had when his delivery changed after it (the coordinator's ruling on Task 5). The
    page is the newest `limit` of all when `before` is None. Else `before` is a seq of a message of the chat, as a
    device read it, and the page holds the newest `limit` of those placed before that message: it is found by the seq
    it has, or by the event that carried it under that seq when it has changed since, which kept its `at`. A seq that
    names no message of the chat has none before it."""
    at = None
    if before is not None:
        at = _message_at(db, chat_id, before)
        if at is None:
            return [], False
    rows = db.execute("SELECT data FROM messages WHERE chat_id = :chat "
                      "AND (:at IS NULL OR at < :at OR (at = :at AND seq < :before)) "
                      "ORDER BY at DESC, seq DESC LIMIT :n",
                      {"chat": chat_id, "at": at, "before": before, "n": limit + 1}).fetchall()
    return [json.loads(row["data"]) for row in rows[:limit]], len(rows) > limit


def holds_message(db: sqlite3.Connection, source_key: str) -> bool:
    """Whether the store holds a chat message under `source_key`."""
    return db.execute("SELECT 1 FROM messages WHERE source_key = ?", (source_key,)).fetchone() is not None


def newest_message(db: sqlite3.Connection, chat_id: str, sender: str) -> tuple[str, dict] | None:
    """The chat's newest message from `sender` (C2.2's `from`), placed as `get_messages` places it, by its `at`, ties by
    `seq`: its source key, and the message whole; None when the chat has none."""
    row = db.execute("SELECT source_key, data FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = ? "
                     "ORDER BY at DESC, seq DESC LIMIT 1", (chat_id, sender)).fetchone()
    return None if row is None else (row["source_key"], json.loads(row["data"]))


def _message_at(db: sqlite3.Connection, chat_id: str, seq: int) -> str | None:
    """The `at` of the chat's message that has `seq`, or that its `message` event of that seq carried; None when
    neither is the chat's."""
    row = db.execute("SELECT at FROM messages WHERE chat_id = ? AND seq = ?", (chat_id, seq)).fetchone()
    if row is not None:
        return row["at"]
    row = db.execute("SELECT data FROM events WHERE seq = ? AND type = 'message' AND target = ?",
                     (seq, chat_id)).fetchone()
    return None if row is None else json.loads(row["data"])["at"]


def history_page(db: sqlite3.Connection, since: float, q: str | None, limit: int,
                 cursor: str | None) -> tuple[list[dict], str | None]:
    """A page of the history (C3.2, design §5.4), and the cursor of the next page, None when no item follows it: the
    items out of the stream that carry a reason, whole, newest `reason.at` first and ties by id, the greater first;
    those whose `reason.at` is at or after `since`, and that come after `cursor`'s item when a cursor is given. A `q`
    that holds any text keeps only the items that hold it in a text, any string the stored item holds, its context and
    a Positron item's text included (§13.13), its case folded on both sides; a key of the item is no text of it. The
    cursor is opaque: base64url, unpadded, of the JSON of the last item's `[reason.at, id]`. A text that is not one
    such is a ValueError."""
    after_at, after_id = (None, None) if cursor is None else history_position(cursor)
    needle = q.casefold() if q else None
    rows = db.execute(
        "SELECT data FROM (SELECT id, data, json_extract(data, '$.reason.at') AS left_at FROM items "
        "WHERE stream IS NULL) WHERE left_at >= :since "
        "AND (:at IS NULL OR left_at < :at OR (left_at = :at AND id < :id)) ORDER BY left_at DESC, id DESC LIMIT :n",
        {"since": ts(since), "at": after_at, "id": after_id, "n": -1 if needle else limit + 1})
    page: list[dict] = []
    try:
        for row in rows:
            item = json.loads(row["data"])
            if needle is None or _holds_text(item, needle):
                page.append(item)
                if len(page) > limit:
                    break
    finally:
        rows.close()
    if len(page) <= limit:
        return page, None
    last = page[limit - 1]
    return page[:limit], _history_cursor(last["reason"]["at"], last["id"])


def _history_cursor(at: str, item_id: str) -> str:
    return base64.urlsafe_b64encode(_json([at, item_id]).encode("utf-8")).rstrip(b"=").decode("ascii")


def history_position(cursor: str) -> tuple[str, str]:
    """The `[reason.at, id]` that `_history_cursor` wrote into `cursor`; a ValueError for any other text. The history
    call decodes its cursor with it before it reads a page, since only a cursor is the device's fault (the
    coordinator's ruling on Task 28)."""
    try:
        at, item_id = json.loads(base64.b64decode(cursor + "=" * (-len(cursor) % 4), altchars=b"-_", validate=True))
    except (ValueError, TypeError, RecursionError):  # not base64, UTF-8 or JSON, nested past the parser, or no pair
        raise ValueError("not a history cursor") from None
    if not (is_timestamp(at) and isinstance(item_id, str)):
        raise ValueError("not a history cursor")
    return at, item_id


def _holds_text(value: object, needle: str) -> bool:
    """Whether any string within `value`, an item or a part of one, holds `needle`, once its case is folded."""
    if isinstance(value, str):
        return needle in value.casefold()
    if isinstance(value, dict):
        return any(_holds_text(part, needle) for part in value.values())
    if isinstance(value, list):
        return any(_holds_text(part, needle) for part in value)
    return False


def set_return_at(db: sqlite3.Connection, item_id: str, at: float | None) -> None:
    """When a marked-read item comes back to the stream (C1.4: after Mark read's 4 hours), or None for never."""
    db.execute("UPDATE items SET return_at = ? WHERE id = ?", (at, item_id))


def return_at(db: sqlite3.Connection, item_id: str) -> float | None:
    """When the item comes back to the stream (`set_return_at`), or None for never, and for an item the store lacks:
    what Mark read passes on to `lifecycle.mark_read`, so that a return already set stands (the coordinator's ruling on
    Task 25c)."""
    row = db.execute("SELECT return_at FROM items WHERE id = ?", (item_id,)).fetchone()
    return None if row is None else row["return_at"]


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


def written_at(db: sqlite3.Connection, item: dict) -> float | None:
    """When `item` took its stored form: the time of its latest event, whose seq it carries, which compaction keeps
    while the item is open (C2.5); None when the log does not hold it. A card's entry into `sending`, from which
    withdrawal's rule 1 and the router executor's settle at startup count R1's 90 s (§4.7, P-F3)."""
    events = events_after(db, item["seq"] - 1, 1)
    return parse_ts(events[0]["at"]) if events and events[0]["seq"] == item["seq"] else None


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
    """Delete what has outlived its keeping, and return the number of items deleted. An item goes 30 days after it left
    the stream, unless it is in flight (design §12.9), and with it the chat messages of a chat the store no longer
    holds. What else holds John's words or a session's goes after 30 days as well, as item content does (the
    coordinator's rulings on Tasks 5, 29 and 34): an answer's or a message's row of `answers`, the condition John typed
    among what it keeps, by when it was given, unless the item or the chat it went to is still open (`open_items`), as
    that item is kept then, the same words in its answer, and unless it is a Send again's row (`resend`) whose chat
    still stores the message that it names as its `resend_of`, since the row is what says that the message was sent
    again, and the message would offer Send again once more without it (C3.4); a hold no longer pending, by when it
    was placed; a send of the conductor route no longer in flight, its prompt John's text, by when it was sent, or,
    sent never, by when its hold was placed, or, its hold gone, by its own stamp, `created_at` (the coordinator's
    ruling on Task 36, in 40c), a send that none of these tells being kept; a Not a question report; and a refresh
    request, by when it was made. A pairing code goes once it has expired, unless the device that it paired is still
    pending, as while `agent-inbox pair` still looks for it, or its rekey still waits for the terminal, which
    `pairing.expire_pending` drops 10 minutes after its POST. Audit records go after a year, the oldest first: the run
    of records older than a year that follows the chain's base goes, and the last of them is kept as C2.4's
    `audit.base` in `meta.audit_base_seq` and `meta.audit_base_hash`; but the records that prune keeps whatever their
    age (`KEPT_AUDIT_OPS`) stay below the base, out of the chain's links, while an active device needs them, each
    named by its seq and digest in `meta.audit_kept` beside the base. A record below the base that prune did not leave
    there as it is now is left as it was found, for the verify to report, and a run to be cut that does not link is
    not cut (`_prune_audit`). Nonces go 600 s after they were seen. Of the notifier's rows (C7.5), the hash of a
    notification's nonce goes 30 days after the nonce expired, whatever became of its item, so that a late tap is
    `nonce_expired` or `nonce_used` for a month and `nonce_invalid` after; and a `notifications` row and an
    `ha_arrivals` row go once the store no longer holds their item, the summary's row, which names none, staying. A
    declaration's row (C8.12) goes 30 days after its verdict, `judged_at`: a dropped one then, and an accepted one
    only once the item that it made or decorated is no longer open (`open_items`' reading), so that the record which
    the shaper applies to an open item, and the id that keeps its file from being read again, last as long as it. Of
    web push's rows (C7.5), a `push_cards` row goes once the store no longer holds its item, as a `notifications` row
    does, a device's summary row, which names none, staying; and every `push_cards` and `push_queue` row of a device
    that has no `push_subscriptions` row goes, since nothing is owed to, and nothing stands on, a browser that is not
    subscribed."""
    with txn(db):
        deleted = db.execute("DELETE FROM items WHERE stream IS NULL AND closed_at < ? "
                             "AND state NOT IN (SELECT value FROM json_each(?))",
                             (now - CLOSED_ITEMS_KEPT_S, json.dumps(IN_FLIGHT_STATES))).rowcount
        db.execute("DELETE FROM messages WHERE chat_id NOT IN (SELECT id FROM items)")
        db.execute("DELETE FROM answers WHERE created_at < ? AND target NOT IN (SELECT id FROM items "
                   "WHERE stream IS NOT NULL OR state IN (SELECT value FROM json_each(?))) "
                   "AND NOT (op = 'resend' AND EXISTS (SELECT 1 FROM messages AS m WHERE m.chat_id = answers.target "
                   "AND m.message_id = CASE WHEN json_valid(answers.payload) THEN "
                   "json_extract(answers.payload, '$.resend_of') END))",
                   (now - CLOSED_ITEMS_KEPT_S, json.dumps(IN_FLIGHT_STATES)))
        # The sends first, while the holds that tell the age of a send never sent are still there.
        db.execute("DELETE FROM conductor_sends WHERE state NOT IN ('sending', 'sent') AND COALESCE(sent_at, "
                   "(SELECT created_at FROM holds WHERE holds.hold_id = conductor_sends.hold_id), created_at) < ?",
                   (now - CLOSED_ITEMS_KEPT_S,))
        db.execute("DELETE FROM holds WHERE state != 'held' AND created_at < ?", (now - CLOSED_ITEMS_KEPT_S,))
        db.execute("DELETE FROM noise WHERE at < ?", (now - CLOSED_ITEMS_KEPT_S,))
        db.execute("DELETE FROM refresh_requests WHERE requested_at < ?", (now - CLOSED_ITEMS_KEPT_S,))
        db.execute("DELETE FROM pair_codes WHERE expires_at < ? AND roster_key IS NULL AND NOT EXISTS (SELECT 1 "
                   "FROM devices WHERE devices.device_id = pair_codes.device_id AND devices.state = 'pending')", (now,))
        _prune_audit(db, now)
        db.execute("DELETE FROM seen_nonces WHERE seen_at < ?", (now - NONCES_KEPT_S,))
        db.execute("DELETE FROM ha_nonces WHERE expires_at + ? < ?", (HA_NONCES_KEPT_S, now))
        db.execute("DELETE FROM notifications WHERE item_id IS NOT NULL AND item_id NOT IN (SELECT id FROM items)")
        db.execute("DELETE FROM ha_arrivals WHERE item_id NOT IN (SELECT id FROM items)")
        db.execute("DELETE FROM declarations WHERE judged_at < ? AND (verdict = 'dropped' OR item_id IS NULL "
                   "OR item_id NOT IN (SELECT id FROM items WHERE stream IS NOT NULL "
                   "OR state IN (SELECT value FROM json_each(?))))",
                   (now - DECLARATIONS_KEPT_S, json.dumps(IN_FLIGHT_STATES)))
        db.execute("DELETE FROM push_cards WHERE (item_id IS NOT NULL AND item_id NOT IN (SELECT id FROM items)) "
                   "OR device_id NOT IN (SELECT device_id FROM push_subscriptions)")
        db.execute("DELETE FROM push_queue WHERE device_id NOT IN (SELECT device_id FROM push_subscriptions)")
    return deleted


def _prune_audit(db: sqlite3.Connection, now: float) -> None:
    """In the caller's transaction, the audit's part of `prune`. Only a run that follows the base goes, so the chain
    still links from its base to the head where a clock ran behind and a record younger than a year precedes an older
    one; the records kept below the base, all older than a year when the run that held them went, are no part of it.
    Prune deals only with its own records (`_PRUNES`): the chain's, above the base it starts from, and those it left
    below that base (`left_by_prune`). Of these, each at or below the new base goes unless the rule keeps it
    (`_KEPT_AUDIT`), so a record kept below the base goes once no active device needs it, at the next prune, and those
    that stay are named afresh in `meta.audit_kept`. Any other record below the base, one prune never left there or
    not as it left it, it leaves as it found it; and what `meta.audit_kept` named there that prune no longer finds as
    it left it, it goes on naming as it was. So the verify goes on reporting each break below the base that it
    reported before the prune. And the run it is about to cut is verified first (`audit.verify_chain` through the new
    base): a run that does not link, such as one whose record of a kept kind was rewritten whole while still in the
    chain, which the cut would name below the base by its forged digest, is not cut, and nothing of the audit changes;
    the break is logged as `audit.chain_broken` with its seq, for the verify to go on reporting, and the rest of the
    prune proceeds (the coordinator's ruling on Task 36, in 40c; the reviewer's O2)."""
    from agent_inbox.audit import verify_chain  # the audit's module reads the store's, so it comes in here
    value = meta_get(db, "audit_base_seq")
    old = 0 if value is None else int(value)
    named = audit_kept(db)
    left = [row["seq"] for row in db.execute(f"SELECT seq, op, {', '.join(AUDIT_ID_COLUMNS)}, CAST(body AS BLOB) "
                                             "AS body, body_sha256 FROM audit WHERE seq <= ?", (old,))
            if left_by_prune(row, named)]
    lost = {seq: digest for seq, digest in named.items() if seq <= old and seq not in left}
    (young,) = db.execute("SELECT MIN(seq) FROM audit WHERE seq > ? AND at >= ?",
                          (old, ts(now - AUDIT_KEPT_S))).fetchone()
    last = db.execute("SELECT seq, hash FROM audit WHERE seq > :base AND (:young IS NULL OR seq < :young) "
                      "ORDER BY seq DESC LIMIT 1", {"base": old, "young": young}).fetchone()
    base = old
    if last is not None:
        ok, broken, _ = verify_chain(db, through=last["seq"])
        if not ok:
            log_event("audit.chain_broken", seq=broken)
            return
        meta_set(db, "audit_base_seq", str(last["seq"]))
        meta_set(db, "audit_base_hash", last["hash"])
        base = last["seq"]
    own = {"old": old, "left": json.dumps(left), "base": base}
    db.execute(f"DELETE FROM audit WHERE seq <= :base AND {_PRUNES} AND seq NOT IN ({_KEPT_AUDIT})", own)
    kept = {row["seq"]: row["body_sha256"]
            for row in db.execute(f"SELECT seq, body_sha256 FROM audit WHERE seq <= :base AND {_PRUNES}", own)}
    meta_set(db, "audit_kept", json.dumps(sorted([seq, digest] for seq, digest in {**lost, **kept}.items()),
                                          separators=(",", ":")))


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


def notification(db: sqlite3.Connection, tag: str) -> sqlite3.Row | None:
    """The `notifications` row of `tag` (C7.5), an item's or the summary's, or None when nothing was sent under it."""
    return db.execute("SELECT * FROM notifications WHERE tag = ?", (tag,)).fetchone()


def set_notified(db: sqlite3.Connection, tag: str, item_id: str | None, now: float, tag_key: bytes,
                 **fields: object) -> None:
    """In the caller's transaction, make or change the `notifications` row of `tag` (C7.5) and bring its item's
    `notified` (C1.2) up to it. `fields` are the columns to set, any of `NOTIFIED_FIELDS` and `display_digest`, the
    times as Unix seconds and `buttons` a list; a column not named keeps what the row has, and in a new row is null,
    but `buttons`, `[]`, and `count`, 0. A row has a `result`, so a new row made without one is a ValueError, as is
    a field that is no such column. A new row takes `item_id`, None for the summary's, and a row keeps the one it was
    made with, since a tag is its item's for good (C7.1): for a row that stands, `item_id` is that item's or None,
    and any other is a ValueError. So is an `item_id`, the row's own or a new row's, that names an item the store
    holds under another tag. Nothing is written by a call that is refused.

    When the row's item is one the store holds, that item is written (`put_item`, at `now`, its tag by `tag_key`)
    with `notified` the row's seven fields, the times as C0.3's timestamps: so each change to the seven is a change
    to the item, one `rev` and one event, and a change to `display_digest` alone is none. It is the row's own item
    that is written, whatever the caller gave: a caller that gives the tag alone leaves no item's `notified` stale
    (the coordinator's ruling on the notifier's Task 2)."""
    unknown = sorted(fields.keys() - {*NOTIFIED_FIELDS, "display_digest"})
    if unknown:
        raise ValueError(f"no column of a notification's row: {', '.join(unknown)}")
    with txn(db):
        row = notification(db, tag)
        if row is not None:
            if item_id is not None and item_id != row["item_id"]:
                raise ValueError("a tag is its item's for good: the row of this tag is another item's, or no item's")
            item_id = row["item_id"]
        item = None if item_id is None else get_item(db, item_id)
        if item is not None and item["tag"] != tag:
            raise ValueError("no tag of the item it is given for")
        kept = {"item_id": item_id, "level": None, "buttons": "[]", "first_at": None, "last_at": None, "count": 0,
                "result": None, "cleared_at": None, "display_digest": None} if row is None else dict(row)
        values = {**kept, **fields, "tag": tag}
        if "buttons" in fields:
            values["buttons"] = _json(fields["buttons"])
        if values["result"] is None:
            raise ValueError("a notification's row has a result")
        db.execute("INSERT OR REPLACE INTO notifications (tag, item_id, level, buttons, first_at, last_at, count, "
                   "result, cleared_at, display_digest) VALUES (:tag, :item_id, :level, :buttons, :first_at, :last_at, "
                   ":count, :result, :cleared_at, :display_digest)", values)
        if item is not None:
            notified = {name: values[name] for name in NOTIFIED_FIELDS}
            notified["buttons"] = json.loads(values["buttons"])
            for name in _NOTIFIED_TIMES:
                if notified[name] is not None:
                    notified[name] = ts(notified[name])
            put_item(db, {**item, "notified": notified}, now, tag_key)
