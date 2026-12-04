# gateway/tests/test_store.py
import json, stat
import sqlite3
from contextlib import closing
from pathlib import Path
from agent_inbox.store import (open_store, put_item, get_item, events_after, compact, compacted_through,
                               prune, meta_get, head_seq)
import pytest
from agent_inbox.clock import ts
from agent_inbox.pairing import confirm_pairing, roster
from tests.helpers import point_of
from agent_inbox.model import blank_item, blank_message, snapshot
from agent_inbox.store import (append_event, due_returns, get_messages, items_by_ids, meta_set, open_items,
                               put_message, return_at, set_return_at, txn)

KEY = bytes(range(32))
T0 = 1794090000.0
DAY = 86400.0

def d1():
    item = json.loads((Path(__file__).parent / "fixtures/item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="")
    return item

def test_open_store_modes_and_wal(tmp_path):
    with closing(open_store(tmp_path / "s" / "inbox.sqlite3")) as db:  # in a directory that open_store makes
        assert stat.S_IMODE((tmp_path / "s").stat().st_mode) == 0o700
        assert stat.S_IMODE((tmp_path / "s" / "inbox.sqlite3").stat().st_mode) == 0o600
        assert db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
        # Amended for the coordinator's rulings on Task 10d, on Task 29 (in 30c), on Tasks 32 to 34 (in 35c) and on
        # Tasks 36 and 37 (in 40c): the schema is version 5; amended for work/mac: version 6.
        # amended for work/mac: version 6 adds roster_guard
        # amended for phase 2C: version 7 adds the notifier's tables
        # amended for phase 2D: version 8 adds steward_lines
        # amended for phase 2D: version 9 adds declarations
        # amended for the web plan: version 10 adds pair_codes.name
        # amended for web push: version 11 adds the three push tables
        # amended for the parity pass's Task 8: version 12 adds audit.write_id
        assert meta_get(db, "schema_version") == "12" and head_seq(db) == 0

def test_put_item_revs_and_events(store):
    a = put_item(store, d1(), T0, KEY)
    assert (a["rev"], a["seq"], a["tag"]) == (1, 1, "4eb450bb3e22b520")
    assert a["display_digest"] == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    assert put_item(store, a, T0 + 1, KEY)["seq"] == 1
    b = put_item(store, {**a, "state": "held", "stream": None}, T0 + 2, KEY)
    assert (b["rev"], b["seq"]) == (2, 2)
    events = events_after(store, 0, 500)
    assert [(e["seq"], e["type"]) for e in events] == [(1, "item"), (2, "item")]
    assert events[1]["at"] == "2026-11-07T22:20:02.000Z" and events[1]["data"]["context"] is None
    assert events[1]["data"]["seq"] == 2
    assert get_item(store, "qna:2b3b5c56de32")["context"].startswith("I compared")

def test_positron_event_is_withheld(store):
    put_item(store, {**d1(), "positron": True}, T0, KEY)
    data = events_after(store, 0, 1)[0]["data"]
    assert data["withheld"] is True and data["ask"] is None and data["options"] is None

def test_compaction_keeps_open_items_latest_event(store):
    put_item(store, d1(), T0, KEY)                                            # seq 1, open
    other = {**d1(), "id": "qna:9f3c0d1e2a4b"}
    other["native"] = {**other["native"], "router_id": "9f3c0d1e2a4b"}
    c = put_item(store, other, T0, KEY)                                        # seq 2
    put_item(store, {**c, "state": "answered", "stream": None}, T0 + 1, KEY)   # seq 3, closed
    assert compact(store, T0 + 31 * DAY) == 2
    assert [e["seq"] for e in events_after(store, 0, 500)] == [1]
    assert compacted_through(store) == 3
    assert head_seq(store) == 3

def test_prune_deletes_items_closed_thirty_days(store):
    a = put_item(store, d1(), T0, KEY)
    put_item(store, {**a, "state": "answered", "stream": None}, T0, KEY)
    assert prune(store, T0 + 29 * DAY) == 0
    assert prune(store, T0 + 31 * DAY) == 1 and get_item(store, a["id"]) is None


# The brief's five tests end here. The ones below cover the rest of the store's interface.

CHAT = "chat:48d63b54-1793914207"
JOHN = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
DEVICE = "7c1e2b9a40d3"


def poll(n, **fields):
    item = blank_item(f"qna:{n:012x}", "poll", "menu")
    item.update({"since": "2026-11-07T22:08:10.000Z", "ask": f"Ship build {n}?", "context": "the whole context",
                 "stream": "rest", **fields})
    return item


def said(sender, message_id, text, ask=None):
    message = blank_message(CHAT, message_id, sender, "2026-11-07T22:08:10.000Z")
    message.update(text=text, ask=ask)
    return message


def closed_at(db, item_id):
    return db.execute("SELECT closed_at FROM items WHERE id = ?", (item_id,)).fetchone()[0]


def test_reopening_keeps_the_rows_and_another_schema_version_is_refused(tmp_path):
    (tmp_path / "s").mkdir(mode=0o755)
    path = tmp_path / "s" / "inbox.sqlite3"
    path.touch(mode=0o644)
    with closing(open_store(path)) as db:
        a = put_item(db, d1(), T0, KEY)
        assert stat.S_IMODE((tmp_path / "s").stat().st_mode) == 0o700
        for name in ("inbox.sqlite3", "inbox.sqlite3-wal", "inbox.sqlite3-shm"):  # the WAL holds item text too
            assert stat.S_IMODE((tmp_path / "s" / name).stat().st_mode) == 0o600
    with closing(open_store(path)) as db:
        # amended for work/mac: version 6 adds roster_guard, and the version after it is refused
        # amended for phase 2C: version 7 adds the notifier's tables
        # amended for phase 2D: version 8 adds steward_lines, and the version after it is refused
        # amended for phase 2D: version 9 adds declarations, and the version after that is the one refused
        # amended for the web plan: version 10 adds pair_codes.name
        # amended for web push: version 11 adds the three push tables, and the version after it is the one refused
        # amended for the parity pass's Task 8: version 12 adds audit.write_id, and the version after it is refused
        assert get_item(db, a["id"]) == a and head_seq(db) == 1 and meta_get(db, "schema_version") == "12"
        meta_set(db, "schema_version", "13")
    with pytest.raises(RuntimeError):  # the store closes the connection it refuses
        open_store(path)


# The coordinator's ruling on Task 10d: version 1 was amended in place when the rekey's two columns joined pair_codes,
# so a version 1 store made before that lacks them and one made since has them; schema version 2 brings both to one.

# Version 1 as Task 5 committed it (734d2b4), verbatim, before Task 10d.
SCHEMA_V1 = """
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
  device_id TEXT);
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
# And as Task 10d left it (995cfd7), still numbered 1.
SCHEMA_V1_AMENDED = SCHEMA_V1.replace("  device_id TEXT);", "  device_id TEXT, comparison_code TEXT, roster_key BLOB);")


def columns(db):
    """Every table's columns as SQLite reports them (position, name, type, not null, default, key), table by table."""
    tables = [row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table' "
                                           "AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    return {table: [tuple(row) for row in db.execute(f"PRAGMA table_info({table})")] for table in tables}


@pytest.mark.parametrize("ddl", [SCHEMA_V1, SCHEMA_V1_AMENDED], ids=["made before Task 10d", "made since"])
def test_a_version_1_store_opens_as_version_2_with_the_rekey_columns_and_its_rows(tmp_path, ddl):
    # Amended for the coordinator's rulings on Task 29 (in 30c), on Tasks 32 to 34 (in 35c) and on Tasks 36 and 37 (in
    # 40c): it opens at version 5, by way of versions 2, 3 and 4; amended for work/mac: at version 6, by way of 5.
    assert SCHEMA_V1_AMENDED.count("roster_key BLOB);") == 1
    path = tmp_path / "inbox.sqlite3"
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(ddl)
        db.execute("INSERT INTO meta VALUES ('schema_version', '1')")
        db.execute("INSERT INTO pair_codes (code_sha256, expires_at, rekey) VALUES (?, ?, ?)", ("ab" * 32, T0, DEVICE))
    with closing(open_store(tmp_path / "new" / "inbox.sqlite3")) as new:
        made_at_2 = (meta_get(new, "schema_version"), columns(new))
    # amended for work/mac: version 6 adds roster_guard
    # amended for phase 2C: version 7 adds the notifier's tables
    # amended for phase 2D: version 8 adds steward_lines
    # amended for phase 2D: version 9 adds declarations
    # amended for the web plan: version 10 adds pair_codes.name
    # amended for web push: version 11 adds the three push tables
    # amended for the parity pass's Task 8: version 12 adds audit.write_id
    assert made_at_2[0] == "12"
    with closing(open_store(path)) as db:
        # the same columns, in the same order, as a store made at this version, and the rows it had
        assert (meta_get(db, "schema_version"), columns(db)) == made_at_2
        assert [dict(row) for row in db.execute("SELECT * FROM pair_codes")] == [{
            "code_sha256": "ab" * 32, "expires_at": T0, "rekey": DEVICE, "used_at": None, "device_id": None,
            "comparison_code": None, "roster_key": None,
            "roster_guard": None,  # amended for work/mac: version 6 adds roster_guard
            "name": None}]  # amended for the web plan: version 10 adds pair_codes.name
    with closing(open_store(path)) as db:  # opened again, at version 2 now, it is left as it is
        assert (meta_get(db, "schema_version"), columns(db)) == made_at_2


def test_txn_commits_whole_or_rolls_back_whole(store):
    with pytest.raises(KeyError):
        with txn(store):
            meta_set(store, "compacted_through", "7")
            append_event(store, "roster", DEVICE, {"device_id": DEVICE}, T0)
            raise KeyError("stop")
    assert (meta_get(store, "compacted_through"), head_seq(store), store.in_transaction) == (None, 0, False)
    with txn(store):
        meta_set(store, "note", "1")
        meta_set(store, "note", "2")
    assert meta_get(store, "note") == "2" and meta_get(store, "absent") is None


# The coordinator's ruling on Tasks 6 and 10: txn nests, so a change and its audit record are written in one
# transaction. An inner call joins the open one through a savepoint.

def test_an_inner_txn_joins_the_open_one_and_commits_or_rolls_back_with_it(store, tmp_path):
    with closing(open_store(tmp_path / "inbox.sqlite3")) as other:  # opened first: open_store writes
        with txn(store):
            meta_set(store, "outer", "1")
            with txn(store):
                with txn(store):
                    meta_set(store, "inner", "1")
            assert store.in_transaction and meta_get(other, "inner") is None  # nothing committed on its own
        assert (meta_get(other, "outer"), meta_get(other, "inner")) == ("1", "1")
    with pytest.raises(KeyError):
        with txn(store):
            meta_set(store, "outer", "2")
            with txn(store):
                meta_set(store, "inner", "2")
            raise KeyError("after the inner block")
    assert (meta_get(store, "outer"), meta_get(store, "inner"), store.in_transaction) == ("1", "1", False)


def test_a_failure_inside_an_inner_txn_undoes_that_block_alone_and_is_raised(store):
    with txn(store):
        meta_set(store, "before", "1")
        with pytest.raises(KeyError):
            with txn(store):
                meta_set(store, "inner", "1")
                with txn(store):
                    meta_set(store, "innermost", "1")
                raise KeyError("in the inner block")
        assert store.in_transaction
        with txn(store):
            meta_set(store, "after", "1")
    assert [meta_get(store, key) for key in ("before", "inner", "innermost", "after")] == ["1", None, None, "1"]
    assert not store.in_transaction


def test_when_sqlite_has_rolled_the_whole_transaction_back_the_blocks_own_error_is_raised(store):
    # SQLite ends a transaction itself on some failures, a full disk among them; the inner block then has no
    # savepoint to return to, and its error, not a missing savepoint's, reaches the caller.
    with pytest.raises(KeyError):
        with txn(store):
            meta_set(store, "outer", "1")
            with txn(store):
                store.execute("ROLLBACK")  # as SQLite does on SQLITE_FULL
                raise KeyError("disk full")
    assert (meta_get(store, "outer"), store.in_transaction) == (None, False)


def test_append_event_returns_its_seq_and_takes_only_c21_types(store):
    assert append_event(store, "roster", DEVICE, {"device_id": DEVICE}, T0) == 1
    assert append_event(store, "hold", "qna:2b3b5c56de32", {"state": "held"}, T0 + 0.5) == 2
    with pytest.raises(ValueError):
        append_event(store, "counts", None, {"unread": 1}, T0)
    assert events_after(store, 0, 500) == [
        {"seq": 1, "at": "2026-11-07T22:20:00.000Z", "type": "roster", "data": {"device_id": DEVICE}},
        {"seq": 2, "at": "2026-11-07T22:20:00.500Z", "type": "hold", "data": {"state": "held"}}]
    assert [e["seq"] for e in events_after(store, 1, 500)] == [2]
    assert [e["seq"] for e in events_after(store, 0, 1)] == [1]
    assert events_after(store, 2, 500) == [] and head_seq(store) == 2


def test_only_seq_and_rev_are_ignored_and_the_store_fills_digest_and_tag(store):
    a = put_item(store, d1(), T0, KEY)
    assert put_item(store, {**a, "seq": 99, "rev": 42, "display_digest": "", "tag": ""}, T0 + 1, KEY) == a
    b = put_item(store, {**a, "marks": {**a["marks"], "still_open": True}}, T0 + 2, KEY)  # not in the digest
    assert (b["seq"], b["rev"], b["display_digest"]) == (2, 2, a["display_digest"])
    c = put_item(store, {**b, "ask": "Write both migrations?"}, T0 + 3, KEY)
    assert (c["seq"], c["rev"], c["tag"]) == (3, 3, a["tag"]) and c["display_digest"] != a["display_digest"]
    assert get_item(store, a["id"]) == c and head_seq(store) == 3


def test_a_withheld_form_never_replaces_the_stored_item(store):
    a = put_item(store, d1(), T0, KEY)
    with pytest.raises(ValueError):
        put_item(store, snapshot({**a, "positron": True}), T0 + 1, KEY)
    assert get_item(store, a["id"]) == a and head_seq(store) == 1


def test_closed_at_is_set_when_the_stream_empties_and_cleared_when_it_returns(store):
    a = put_item(store, poll(1), T0, KEY)
    assert closed_at(store, a["id"]) is None
    a = put_item(store, {**a, "state": "held", "stream": None}, T0 + 1, KEY)
    a = put_item(store, {**a, "state": "sending"}, T0 + 2, KEY)
    assert closed_at(store, a["id"]) == T0 + 1
    a = put_item(store, {**a, "state": "open", "stream": "rest"}, T0 + 3, KEY)  # an undo
    assert closed_at(store, a["id"]) is None
    put_item(store, {**a, "state": "answered", "stream": None}, T0 + 4, KEY)
    assert closed_at(store, a["id"]) == T0 + 4
    put_item(store, poll(2, state="policy", stream=None), T0 + 5, KEY)  # stored out of the stream from the first
    assert closed_at(store, poll(2)["id"]) == T0 + 5


def test_open_items_and_items_by_ids_are_whole(store):
    rows = [("open", "rest"), ("held", None), ("sending", None), ("awaiting_confirmation", None),
            ("answered", None), ("marked_read", None), ("uncertain", "blocking")]
    for n, (state, stream) in enumerate(rows, 1):
        put_item(store, poll(n, state=state, stream=stream), T0, KEY)
    opened = open_items(store)
    assert [i["id"] for i in opened] == [poll(n)["id"] for n in (1, 2, 3, 4, 7)]
    assert opened[0]["context"] == "the whole context" and opened[0]["tag"] != ""
    got = items_by_ids(store, [poll(3)["id"], "qna:00000000000f", poll(1)["id"], poll(3)["id"]])
    assert [i["id"] for i in got] == [poll(3)["id"], poll(1)["id"]] and got[0] == get_item(store, poll(3)["id"])
    assert items_by_ids(store, []) == []


def test_prune_spares_items_still_in_flight(store):
    for n, state in enumerate(("held", "sending", "awaiting_confirmation", "marked_read", "answered"), 1):
        put_item(store, poll(n, state=state, stream=None), T0, KEY)
    assert prune(store, T0 + 31 * DAY) == 2
    assert [i["id"] for i in open_items(store)] == [poll(n)["id"] for n in (1, 2, 3)]
    assert get_item(store, poll(4)["id"]) is None and get_item(store, poll(5)["id"]) is None


def test_compaction_ages_out_any_type_but_each_unclosed_items_latest_item_event(store):
    append_event(store, "roster", DEVICE, {"device_id": DEVICE}, T0)                     # seq 1
    a = put_item(store, poll(1), T0, KEY)                                                # seq 2
    a = put_item(store, {**a, "ask": "Ship build 1 today?"}, T0 + 1, KEY)                # seq 3, a's latest
    append_event(store, "hold", a["id"], {"state": "cancelled"}, T0 + 2)                 # seq 4, names a too
    put_item(store, poll(2, state="marked_read", stream=None), T0, KEY)                  # seq 5, not closed
    put_item(store, poll(3), T0 + 20 * DAY, KEY)                                         # seq 6, young
    assert compact(store, T0 + 31 * DAY) == 3
    assert [e["seq"] for e in events_after(store, 0, 500)] == [3, 5, 6]
    assert (compacted_through(store), head_seq(store)) == (4, 6)
    assert compact(store, T0 + 31 * DAY) == 0 and compacted_through(store) == 4


def test_compaction_never_lowers_its_mark(store):
    a = put_item(store, poll(1), T0, KEY)                                                # seq 1, open
    b = put_item(store, poll(2), T0, KEY)                                                # seq 2
    put_item(store, {**b, "state": "answered", "stream": None}, T0, KEY)                 # seq 3, closed
    assert compact(store, T0 + 31 * DAY) == 2 and compacted_through(store) == 3
    put_item(store, {**a, "state": "answered", "stream": None}, T0 + 31 * DAY, KEY)      # seq 4: a closes
    assert compact(store, T0 + 40 * DAY) == 1                                            # only seq 1 goes
    assert [e["seq"] for e in events_after(store, 0, 500)] == [4]
    assert (compacted_through(store), head_seq(store)) == (3, 4)


def test_prune_keeps_a_year_of_audit_from_an_unbroken_base_and_ten_minutes_of_nonces(store):
    # Amended for the coordinator's ruling on Task 36 (in 40c): the records are a chain that links, since prune
    # verifies the run it is about to cut and cuts none that does not.
    hashes = {}
    for seq, at in ((1, T0), (2, T0 + 100 * DAY), (3, T0 + DAY)):  # 3 was written by a clock running behind
        hashes[seq] = append_audit(store, audit_body("answer", at), at)[1]
    now = T0 + 367 * DAY
    for nonce, age in (("A" * 22, 700), ("B" * 22, 500)):
        store.execute("INSERT INTO seen_nonces VALUES (?, ?, ?)", (f"{DEVICE}.sig", nonce, now - age))
    assert prune(store, now) == 0  # it counts items; 1 and 3 are older than a year, but 3 follows 2, which is not
    assert [r[0] for r in store.execute("SELECT seq FROM audit ORDER BY seq")] == [2, 3]
    assert (meta_get(store, "audit_base_seq"), meta_get(store, "audit_base_hash")) == ("1", hashes[1])
    assert [r[0] for r in store.execute("SELECT nonce FROM seen_nonces")] == ["B" * 22]
    prune(store, T0 + 466 * DAY)
    assert store.execute("SELECT COUNT(*) FROM audit").fetchone()[0] == 0
    assert (meta_get(store, "audit_base_seq"), meta_get(store, "audit_base_hash")) == ("3", hashes[3])


def test_due_returns_follow_return_at_across_writes(store):
    a = put_item(store, poll(1, state="marked_read", stream=None), T0, KEY)
    set_return_at(store, a["id"], T0 + 4 * 3600)
    assert due_returns(store, T0 + 4 * 3600 - 1) == []
    put_item(store, {**a, "ask": "Ship build 1 now?"}, T0 + 60, KEY)  # a write leaves the return time alone
    assert due_returns(store, T0 + 4 * 3600) == [a["id"]]
    set_return_at(store, a["id"], None)
    assert due_returns(store, T0 + 5 * 3600) == []


def test_put_message_numbers_the_gateways_own_and_upserts_by_source_key(store):
    reply = put_message(store, said("agent", None, "Both files are ready."), T0, "reply:777", False)
    assert (reply["message_id"], reply["seq"], reply["rev"]) == ("m-1", 1, 1)
    assert put_message(store, said("agent", None, "Both files are ready."), T0 + 1, "reply:777", False) == reply
    edited = put_message(store, said("agent", None, "Both files are merged."), T0 + 2, "reply:777", False)
    assert (edited["message_id"], edited["seq"], edited["rev"]) == ("m-1", 2, 2)
    john = put_message(store, said("john", JOHN, "Merge them."), T0 + 3, f"turn:app:{DEVICE}:{JOHN}", False)
    assert (john["message_id"], john["seq"], john["rev"]) == (JOHN, 3, 1)
    events = events_after(store, 0, 500)
    assert [(e["seq"], e["type"], e["data"]["message_id"]) for e in events] == [
        (1, "message", "m-1"), (2, "message", "m-1"), (3, "message", JOHN)]
    assert events[1]["data"] == edited and events[1]["at"] == ts(T0 + 2)


def test_get_messages_pages_newest_first_by_at_then_seq(store):  # one `at` for all, so their seqs order them
    first = put_message(store, said("agent", None, "Which file?"), T0, "disc:41", False)               # seq 1
    john = put_message(store, said("john", JOHN, "File 2."), T0 + 1, f"turn:app:{DEVICE}:{JOHN}", False)  # seq 2
    reply = put_message(store, said("agent", None, "Done."), T0 + 2, f"reply:app:{DEVICE}:{JOHN}", False)  # seq 3
    assert get_messages(store, CHAT, None, 10) == ([reply, john, first], False)
    assert get_messages(store, CHAT, None, 2) == ([reply, john], True)
    assert get_messages(store, CHAT, 2, 10) == ([first], False)
    assert get_messages(store, "chat:ffffffff-1793914207", None, 10) == ([], False)
    edited = put_message(store, said("agent", None, "Which file, 1 or 2?"), T0 + 3, "disc:41", False)  # seq 4
    assert get_messages(store, CHAT, None, 10) == ([edited, reply, john], False)  # a change makes it the newest
    assert get_messages(store, CHAT, 4, 10) == ([reply, john], False)


def test_a_positron_message_event_is_withheld_and_the_store_keeps_the_text(store):
    put_message(store, said("agent", None, "I rotated the key. Ship it?", ask="Ship it?"), T0, "reply:778", True)
    data = events_after(store, 0, 1)[0]["data"]
    assert (data["withheld"], data["text"], data["ask"], data["message_id"]) == (True, None, None, "m-1")
    (stored,), more = get_messages(store, CHAT, None, 10)
    assert (stored["withheld"], stored["text"], stored["ask"], more) == (False, "I rotated the key. Ship it?",
                                                                         "Ship it?", False)


# The coordinator's rulings on Tasks 25c and 29 (applied in Task 30c): schema version 3 indexes the holds that the hold
# manager polls and the ones the engine's listener looks up by item, and a marked-read item's return is read back.

SCHEMA_V2 = SCHEMA_V1_AMENDED  # version 2 is version 1 as Task 10d left it, numbered 2


def indexes(db):
    return sorted((row[0], row[1]) for row in db.execute(
        "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'holds' AND sql IS NOT NULL"))


def test_a_version_2_store_opens_as_version_3_with_the_holds_indexes_and_its_rows(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(SCHEMA_V2)
        db.execute("INSERT INTO meta VALUES ('schema_version', '2')")
        db.execute("INSERT INTO holds VALUES ('h1', ?, 'answer', 'qna:2b3b5c56de32', NULL, 'held', ?, NULL, NULL, ?)",
                   (DEVICE, T0 + 3, T0))
    with closing(open_store(tmp_path / "new" / "inbox.sqlite3")) as new:
        made = (meta_get(new, "schema_version"), columns(new), indexes(new))
    # amended for the rulings on Tasks 32 to 34 (in 35c) and on Tasks 36 and 37 (in 40c): it opens at version 5, by
    # way of versions 3 and 4; amended for work/mac: at version 6, by way of 5
    # amended for work/mac: version 6 adds roster_guard
    # amended for phase 2C: version 7 adds the notifier's tables
    # amended for phase 2D: version 8 adds steward_lines
    # amended for phase 2D: version 9 adds declarations
    # amended for the web plan: version 10 adds pair_codes.name
    # amended for web push: version 11 adds the three push tables
    # amended for the parity pass's Task 8: version 12 adds audit.write_id
    assert made[0] == "12" and [name for name, _ in made[2]] == ["holds_held_due", "holds_target"]
    for _ in range(2):  # and opened again, at version 12 now (amended for W7's Task 8), it is left as it is
        with closing(open_store(path)) as db:
            assert (meta_get(db, "schema_version"), columns(db), indexes(db)) == made
            assert [tuple(row) for row in db.execute("SELECT hold_id, state, due_at FROM holds")] == [
                ("h1", "held", T0 + 3)]


@pytest.mark.parametrize("query,index", [
    ("SELECT hold_id FROM holds WHERE state = 'held' AND due_at <= ? ORDER BY due_at, rowid", "holds_held_due"),
    ("SELECT hold_id FROM holds WHERE state = 'held' AND target = ? ORDER BY due_at, rowid", "holds_target"),
])
def test_the_hold_managers_looks_read_an_index_not_the_whole_table(store, query, index):
    plan = " ".join(row[3] for row in store.execute("EXPLAIN QUERY PLAN " + query, (T0,)))
    assert f"USING INDEX {index}" in plan


def test_return_at_reads_back_the_return_set_on_an_item(store):
    a = put_item(store, poll(1, state="marked_read", stream=None), T0, KEY)
    assert (return_at(store, a["id"]), return_at(store, "qna:ffffffffffff")) == (None, None)
    set_return_at(store, a["id"], T0 + 4 * 3600)
    put_item(store, {**a, "ask": "Ship build 1 now?"}, T0 + 60, KEY)  # a write of the item leaves it alone
    assert return_at(store, a["id"]) == T0 + 4 * 3600
    set_return_at(store, a["id"], None)
    assert return_at(store, a["id"]) is None


# The review of Task 30c: version 3 keeps a page's kind in `native.kind`, which withdrawal reads, so a store of
# version 2 gives each item it holds the key as it opens: a page the kind that version 2 read back from what the page
# was shaped as, and any other item null, as the shapers of version 3 leave it.

from agent_inbox.readers.scanstate import Page, host_of
from agent_inbox.shape.pages import shape_pipe, shape_page
from tests.helpers import version_2_store

ARES = "0a1b2c3d-1794000000"
ITEM_COLUMNS = "SELECT id, seq, rev, tag, display_digest, closed_at FROM items ORDER BY id"


def page_item(n, kind, where, detail, session_id=""):
    """The item `shape_page` makes of a page of `kind` that the catalog has no session for, keyed by `n`."""
    key = f"{n:x}" * 64
    page = Page(key, "page:" + key[:32], where, host_of(where), kind, detail, session_id, None, None)
    return shape_page(page, session=None, positron_hosts=(), first_seen=T0)


def test_a_version_2_store_gives_each_item_the_native_kind_of_version_3_and_changes_nothing_else(tmp_path):
    pages = [
        page_item(1, "question", "local/ares-pipeline", "Shall I go on?", ARES),  # prose: a chat
        page_item(2, "question", "local/ares-pipeline", "Bash command\n\n  make deploy\n\nDo you want to proceed?",
                  ARES),  # a permission dialog
        page_item(3, "question", "clio/list", "Which one?"),  # no session to name: a notice that needs the pane
        page_item(4, "stall", "local/ares-pipeline", "No meaningful pane progress for the policy threshold.", ARES),
        page_item(5, "steward", "steward",
                  "conductor-nix-steward STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)"),
        page_item(6, "error", "clio/fallback/~/.local/bin/agent-deck", "ssh: timed out"),
    ]
    assert [page["kind"] for page in pages] == ["chat", "yesno", "notice", "notice", "notice", "notice"]
    items = [*pages, poll(1), shape_pipe("router-changed", 1, "The router changed.", T0, "hera")]
    kinds = ["question", "question", "question", "stall", "steward", "error", None, None]
    path = version_2_store(tmp_path / "inbox.sqlite3", items, T0)
    with closing(sqlite3.connect(path)) as db:
        db.row_factory = sqlite3.Row
        before = [get_item(db, item["id"]) for item in items]
        events = events_after(db, 0, 100)
        kept = [tuple(row) for row in db.execute(ITEM_COLUMNS)]
    assert not any("kind" in item["native"] for item in before) and len(events) == len(items)
    for _ in range(2):  # and opened again, at version 12 now (amended for W7's Task 8), left as it is
        with closing(open_store(path)) as db:
            # amended for work/mac: version 6 adds roster_guard
            # amended for phase 2C: version 7 adds the notifier's tables
            # amended for phase 2D: version 8 adds steward_lines
            # amended for phase 2D: version 9 adds declarations
            # amended for the web plan: version 10 adds pair_codes.name
            # amended for web push: version 11 adds the three push tables
            # amended for the parity pass's Task 8: version 12 adds audit.write_id
            assert meta_get(db, "schema_version") == "12"
            assert [get_item(db, item["id"]) for item in items] == [
                {**item, "native": {**item["native"], "kind": kind}} for item, kind in zip(before, kinds)]
            assert events_after(db, 0, 100) == events and head_seq(db) == len(items)  # the log as it was written
            assert [tuple(row) for row in db.execute(ITEM_COLUMNS)] == kept


# The coordinator's rulings on Tasks 32, 33 and 34 (applied in Task 35c): schema version 4 gives each hold its `note`, the
# Mark read's reason or the D-n undo's decision, and its `prior_state`, the state its items had when it held them, and
# each conductor send its `hold_id` and `device_id`, so that a send's record names its hold after a restart too.

ADDED_IN_4 = {"holds": ["note", "prior_state"], "conductor_sends": ["hold_id", "device_id"]}
SCHEMA_V3 = SCHEMA_V2 + """
CREATE INDEX holds_held_due ON holds (due_at) WHERE state = 'held';
CREATE INDEX holds_target ON holds (target);
"""


def test_a_new_store_is_version_4_and_its_holds_and_sends_carry_the_new_columns_last(store):
    # Amended for the coordinator's rulings on Tasks 36 and 37 (in 40c): the store is version 5, whose own column
    # follows version 4's in the sends; amended for work/mac: version 6, whose own column follows in the devices.
    # amended for work/mac: version 6 adds roster_guard
    # amended for phase 2C: version 7 adds the notifier's tables
    # amended for phase 2D: version 8 adds steward_lines
    # amended for phase 2D: version 9 adds declarations
    # amended for the web plan: version 10 adds pair_codes.name
    # amended for web push: version 11 adds the three push tables
    # amended for the parity pass's Task 8: version 12 adds audit.write_id
    assert meta_get(store, "schema_version") == "12"
    for table, added in ADDED_IN_4.items():
        names = [row[1] for row in store.execute(f"PRAGMA table_info({table})")]
        names = names[:-1] if table == "conductor_sends" else names
        assert names[-2:] == added and all(row[2] == "TEXT" for row in store.execute(f"PRAGMA table_info({table})")
                                           if row[1] in added)


def test_a_version_3_store_opens_as_version_4_with_the_new_columns_and_its_rows(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(SCHEMA_V3)
        db.execute("INSERT INTO meta VALUES ('schema_version', '3')")
        db.execute("INSERT INTO holds VALUES ('h1', ?, 'read', 'qna:2b3b5c56de32', NULL, 'held', ?, NULL, NULL, ?)",
                   (DEVICE, T0 + 3, T0))
        db.execute("INSERT INTO conductor_sends VALUES ('s1', 'sid', 'chat:sid', NULL, NULL, 'digest', 'digest', "
                   "NULL, NULL, 'sending', NULL)")
    with closing(open_store(tmp_path / "new" / "inbox.sqlite3")) as new:
        made = (meta_get(new, "schema_version"), columns(new), indexes(new))
    # amended for work/mac: version 6 adds roster_guard
    # amended for phase 2C: version 7 adds the notifier's tables
    # amended for phase 2D: version 8 adds steward_lines
    # amended for phase 2D: version 9 adds declarations
    # amended for the web plan: version 10 adds pair_codes.name
    # amended for web push: version 11 adds the three push tables
    # amended for the parity pass's Task 8: version 12 adds audit.write_id
    assert made[0] == "12"  # amended for the rulings on Tasks 36 and 37 (in 40c): by way of version 4
    for _ in range(2):  # and opened again, at version 12 now (amended for W7's Task 8), it is left as it is
        with closing(open_store(path)) as db:
            assert (meta_get(db, "schema_version"), columns(db), indexes(db)) == made
            assert [tuple(row) for row in db.execute("SELECT hold_id, state, note, prior_state FROM holds")] == [
                ("h1", "held", None, None)]
            assert [tuple(row) for row in db.execute("SELECT send_id, state, hold_id, device_id FROM "
                                                     "conductor_sends")] == [("s1", "sending", None, None)]


# Task 36: what prune keeps besides the items, the audit and the nonces (the coordinator's rulings on Tasks 29 and 34,
# carried to Task 36): 30 days of settled holds, of the conductor route's sends, of the Not a question reports, and of
# the chat messages whose chat the store still holds.

def hold_row(db, hold_id, state, created_at):
    db.execute("INSERT INTO holds (hold_id, device_id, op, target, targets, state, due_at, answer_id, reason, "
               "created_at, note, prior_state) VALUES (?, ?, 'read', 'qna:2b3b5c56de32', NULL, ?, ?, NULL, NULL, ?, "
               "NULL, NULL)",
               (hold_id, DEVICE, state, created_at + 3, created_at))


def send_row(db, send_id, state, sent_at, hold_id):
    db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, item_id, op, prompt, baseline, "
               "sent_at, state, reply_message_id, hold_id, device_id) VALUES (?, '48d63b54-1793914207', ?, NULL, NULL, "
               "'message', 'John''s words', NULL, ?, ?, NULL, ?, ?)", (send_id, CHAT, sent_at, state, hold_id, DEVICE))


def test_prune_drops_settled_holds_thirty_days_old_and_keeps_pending_ones(store):
    for hold_id, state, at in (("h1", "held", T0), ("h2", "applied", T0), ("h3", "cancelled", T0 + 2 * DAY),
                               ("h4", "dropped", T0)):
        hold_row(store, hold_id, state, at)
    prune(store, T0 + 31 * DAY)
    assert [row[0] for row in store.execute("SELECT hold_id FROM holds ORDER BY hold_id")] == ["h1", "h3"]


def test_prune_drops_the_conductor_routes_settled_sends_thirty_days_old(store):
    hold_row(store, "old", "applied", T0)
    hold_row(store, "young", "applied", T0 + 2 * DAY)
    for send_id, state, sent_at, hold_id in (
            ("replied", "replied", T0, "old"),          # sent 31 days ago
            ("refused", "refused", None, "old"),         # never sent: its hold tells its age
            ("refused-young", "refused", None, "young"),
            ("held-young", "held", T0 + 2 * DAY, "old"),  # sent 29 days ago, though its hold is older
            ("sent", "sent", T0, "old"),                  # in flight, whatever its age
            ("sending", "sending", None, "old"),
            ("ageless", "uncertain", None, None)):        # nothing tells its age
        send_row(store, send_id, state, sent_at, hold_id)
    prune(store, T0 + 31 * DAY)
    assert [row[0] for row in store.execute("SELECT send_id FROM conductor_sends ORDER BY send_id")] == [
        "ageless", "held-young", "refused-young", "sending", "sent"]
    assert [row[0] for row in store.execute("SELECT hold_id FROM holds")] == ["young"]


def test_prune_drops_the_messages_of_a_chat_the_store_no_longer_holds(store):
    chat = put_item(store, {**blank_item(CHAT, "chat", "discussion"), "since": "2026-11-07T22:08:10.000Z",
                            "stream": "rest"}, T0, KEY)
    other = "chat:9a8b7c6d-1793914207"
    put_message(store, said("agent", None, "kept"), T0, "turn:1", False)
    put_message(store, {**said("agent", None, "orphan"), "chat_id": other}, T0, "reply:send:s1", False)
    prune(store, T0)
    assert [row[0] for row in store.execute("SELECT chat_id FROM messages")] == [CHAT]
    put_item(store, {**chat, "state": "answered", "stream": None}, T0, KEY)
    prune(store, T0 + 31 * DAY)                                          # the chat goes, and its messages with it
    assert get_item(store, CHAT) is None and store.execute("SELECT COUNT(*) FROM messages").fetchone()[0] == 0


def test_prune_drops_the_not_a_question_reports_thirty_days_old(store):
    for item_id, at in (("page:" + "a" * 32, T0), ("page:" + "b" * 32, T0 + 2 * DAY)):
        store.execute("INSERT INTO noise VALUES (?, NULL, 'local/x', ?, ?)", (item_id, DEVICE, at))
    prune(store, T0 + 31 * DAY)
    assert [row[0] for row in store.execute("SELECT item_id FROM noise")] == ["page:" + "b" * 32]


# Task 36, its review: the rest of what the coordinator's ruling on Task 5 names (answers, refresh requests and expired
# pairing codes), and the audit records that prune keeps whatever their age (the ruling on Task 10).

from agent_inbox.audit import append_audit, approvals, audit_body, audit_summaries, verify_chain
from agent_inbox.store import audit_kept

PHONE, PAD, GONE = "aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc"


def answer_row(db, answer_id, target, created_at, op="answer"):
    db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
               "payload, signature, created_at) VALUES (?, ?, ?, ?, ?, NULL, 'applied', '{}', ?, NULL, ?)",
               (DEVICE, answer_id, op, target, "0" * 64, json.dumps({"condition": "John's words"}), created_at))


def device_row(db, device_id, state, build=None):
    db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, roster_key, "
               "comparison_code, created_at, paired_at, approved_by, build) "
               "VALUES (?, 'iPhone', 'ios', 'secure-enclave', ?, '[]', ?, ?, NULL, ?, NULL, NULL, ?)",
               (device_id, state, (device_id + ".sig").encode(), (device_id + ".roster").encode(), T0,
                None if build is None else json.dumps({"commit": build, "profile_expires_at": None})))


def test_prune_drops_answers_thirty_days_old_unless_the_item_or_the_chat_they_went_to_is_open(store):
    put_item(store, poll(1), T0, KEY)                                                   # in the stream
    put_item(store, poll(2, state="sending", stream=None), T0, KEY)                     # in flight
    put_item(store, poll(3, state="answered", stream=None), T0 + 29 * DAY, KEY)         # closed, kept 30 days more
    put_item(store, {**blank_item(CHAT, "chat", "discussion"), "since": "2026-11-07T22:08:10.000Z",
                     "stream": "rest"}, T0, KEY)                                        # a chat still open
    for answer_id, target, at, op in (
            ("open", poll(1)["id"], T0, "answer"), ("in-flight", poll(2)["id"], T0, "answer"),
            ("closed", poll(3)["id"], T0, "answer"), ("closed-young", poll(3)["id"], T0 + 2 * DAY, "answer"),
            ("gone", poll(4)["id"], T0, "answer"), ("chat", CHAT, T0, "message"),
            ("chat-gone", "chat:9a8b7c6d-1793914207", T0, "message")):
        answer_row(store, answer_id, target, at, op)
    prune(store, T0 + 31 * DAY)
    assert [row[0] for row in store.execute("SELECT answer_id FROM answers ORDER BY answer_id")] == [
        "chat", "closed-young", "in-flight", "open"]


def test_prune_drops_the_refresh_requests_thirty_days_old(store):
    for request_id, at, state in (("r1", T0, "done"), ("r2", T0, "pending"), ("r3", T0 + 2 * DAY, "done")):
        store.execute("INSERT INTO refresh_requests VALUES (?, ?, ?, ?)", (request_id, DEVICE, at, state))
    prune(store, T0 + 31 * DAY)
    assert [row[0] for row in store.execute("SELECT request_id FROM refresh_requests")] == ["r3"]


def test_prune_drops_expired_pair_codes_unless_their_device_is_pending_or_their_rekey_waits(store):
    device_row(store, PHONE, "active")
    device_row(store, PAD, "pending")
    for code, expires_at, rekey, used_at, device_id, roster_key in (
            ("unused", T0 + 1, None, None, None, None),
            ("last-second", T0, None, None, None, None),                  # valid through its last second
            ("expired", T0 - 1, None, None, None, None),
            ("paired", T0 - 1, None, T0 - 100, PHONE, None),
            ("pending", T0 - 1, None, T0 - 100, PAD, None),                # agent-inbox pair may still look for it
            ("pending-gone", T0 - 1, None, T0 - 100, GONE, None),          # its device dropped
            ("rekey-unused", T0 - 1, PHONE, None, None, None),
            ("rekey-waiting", T0 - 1, PHONE, T0 - 100, PHONE, b"key")):  # expire_pending drops it
        store.execute("INSERT INTO pair_codes (code_sha256, expires_at, rekey, used_at, device_id, comparison_code, "
                      "roster_key) VALUES (?, ?, ?, ?, ?, NULL, ?)", (code, expires_at, rekey, used_at, device_id,
                                                                       roster_key))
    prune(store, T0)
    assert [row[0] for row in store.execute("SELECT code_sha256 FROM pair_codes ORDER BY code_sha256")] == [
        "last-second", "pending", "rekey-waiting", "unused"]


def test_prune_keeps_each_active_devices_newest_pair_confirm_and_newest_approval_of_the_build_it_runs(store):
    device_row(store, PHONE, "active", "1" * 40)
    device_row(store, PAD, "active", "dev")
    device_row(store, GONE, "revoked", "2" * 40)
    old = T0 - 400 * DAY

    def record(op, **fields):
        return append_audit(store, audit_body(op, old, **fields), old)
    record("pair-confirm", device_id=PHONE, by="terminal", state="active")                          # 1
    record("pair-confirm", device_id=PHONE, by="terminal", state="active", roster_key_sha256="0" * 64)  # 2, its rekey
    record("pair-confirm", device_id=PAD, by="terminal", state="active")                            # 3
    record("pair-confirm", device_id=GONE, by="terminal", state="active")                           # 4, revoked
    record("build-approve", commit="1" * 40, by="terminal", verdict="accepted")                     # 5, older
    record("build-approve", commit="1" * 40, by="terminal", verdict="accepted")                     # 6, newest
    record("build-approve", commit="1" * 40, by="terminal", verdict="refused")                      # 7, no approval
    record("build-approve", commit="2" * 40, by="terminal", verdict="accepted")                     # 8, run by none
    _, base = record("answer", device_id=PHONE, answer_id=JOHN, verdict="accepted")                 # 9
    append_audit(store, audit_body("answer", T0, device_id=PHONE, answer_id=JOHN), T0)              # 10, young
    digests = dict(store.execute("SELECT seq, body_sha256 FROM audit").fetchall())
    prune(store, T0)
    assert [row[0] for row in store.execute("SELECT seq FROM audit ORDER BY seq")] == [2, 3, 6, 10]
    assert (meta_get(store, "audit_base_seq"), meta_get(store, "audit_base_hash")) == ("9", base)
    assert audit_kept(store) == {seq: digests[seq] for seq in (2, 3, 6)}  # each it leaves below the base, named
    assert verify_chain(store) == (True, None, 4)
    served = audit_summaries(store, after=0)  # a device verifies from the base and is never served one kept below it
    assert ([r["seq"] for r in served["records"]], served["base"], served["head"]) == ([10], {"seq": 9, "hash": base},
                                                                                       10)
    assert [body["seq"] for body in approvals(store, "build-approve")] == [6]
    assert append_audit(store, {"op": "pair"}, T0)[0] == 11 and verify_chain(store) == (True, None, 5)
    prune(store, T0)  # the chain's run of old records is gone already: nothing changes
    assert [row[0] for row in store.execute("SELECT seq FROM audit ORDER BY seq")] == [2, 3, 6, 10, 11]
    assert meta_get(store, "audit_base_seq") == "9" and audit_kept(store) == {seq: digests[seq] for seq in (2, 3, 6)}
    assert verify_chain(store) == (True, None, 5)
    store.execute("UPDATE devices SET build = ? WHERE device_id = ?",
                  (json.dumps({"commit": "3" * 40, "profile_expires_at": None}), PHONE))
    store.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (PAD,))
    prune(store, T0)  # once no active device needs them, the next prune lets them go
    assert [row[0] for row in store.execute("SELECT seq FROM audit ORDER BY seq")] == [2, 10, 11]
    assert audit_kept(store) == {2: digests[2]}
    assert verify_chain(store) == (True, None, 3) and approvals(store, "build-approve") == []
    assert append_audit(store, {"op": "pair"}, T0 + 1)[0] == 12 and verify_chain(store) == (True, None, 4)


def test_a_record_of_a_kept_kind_or_a_build_that_is_no_json_fails_no_prune(store):
    device_row(store, PHONE, "active", "1" * 40)
    device_row(store, PAD, "active")
    store.execute("UPDATE devices SET build = 'not json' WHERE device_id = ?", (PAD,))
    store.execute("INSERT INTO audit (seq, at, op, device_id, body, body_sha256, hash) "
                  "VALUES (1, ?, 'build-approve', NULL, 'not json', ?, ?)", (ts(T0 - 400 * DAY), "0" * 64, "1" * 64))
    put_item(store, {**poll(1), "state": "answered", "stream": None}, T0 - 40 * DAY, KEY)
    assert prune(store, T0) == 1
    # Amended for the coordinator's ruling on Task 36 (in 40c): the run that prune would cut does not link, so it
    # cuts nothing of the audit, for the verify to report, and the rest of the prune proceeds.
    assert store.execute("SELECT COUNT(*) FROM audit").fetchone()[0] == 1 and meta_get(store, "audit_base_seq") is None
    assert audit_kept(store) == {} and verify_chain(store) == (False, 1, 1)


def test_a_build_that_is_no_json_fails_no_prune_on_a_chain_that_links(store):
    # The coordinator's ruling on Task 40c (its test gap at the test above): the build half on a chain that links, so
    # that prune cuts its run and reads each active device's build through _KEPT_AUDIT's json_valid guard, which keeps
    # the newest approval of the build that a device runs and lets the rest go.
    device_row(store, PHONE, "active", "1" * 40)
    device_row(store, PAD, "active")
    store.execute("UPDATE devices SET build = 'not json' WHERE device_id = ?", (PAD,))
    old = T0 - 400 * DAY
    for commit in ("1" * 40, "2" * 40):
        append_audit(store, audit_body("build-approve", old, commit=commit, by="terminal", verdict="accepted"), old)
    _, base = append_audit(store, audit_body("answer", old, device_id=PHONE, answer_id=JOHN, verdict="accepted"), old)
    digests = dict(store.execute("SELECT seq, body_sha256 FROM audit").fetchall())
    prune(store, T0)
    assert [row[0] for row in store.execute("SELECT seq FROM audit ORDER BY seq")] == [1]
    assert (meta_get(store, "audit_base_seq"), meta_get(store, "audit_base_hash")) == ("3", base)
    assert audit_kept(store) == {1: digests[1]} and verify_chain(store) == (True, None, 1)


# Task 40c: schema version 5 (the coordinator's rulings on Tasks 36 and 37): each device keeps the build last judged,
# `judged_build`, null after pairing; the audit is indexed by its op, so that the health's and the checks' reads of one
# kind of record read the index; and each conductor send keeps its own stamp, `created_at`, which a send of version 4
# takes from its `sent_at`, else from its hold's `created_at`, else from the migration's time.

import time as time_module

SCHEMA_V4 = (SCHEMA_V3
             .replace("answer_id TEXT, reason TEXT, created_at REAL NOT NULL);",
                      "answer_id TEXT, reason TEXT, created_at REAL NOT NULL, note TEXT, prior_state TEXT);")
             .replace("sent_at REAL, state TEXT NOT NULL, reply_message_id TEXT);",
                      "sent_at REAL, state TEXT NOT NULL, reply_message_id TEXT, hold_id TEXT, device_id TEXT);"))
APPROVALS = "SELECT body FROM audit WHERE op = ? ORDER BY seq"  # `audit.approvals`' query


def audit_indexes(db):
    return [tuple(row) for row in db.execute("SELECT name, sql FROM sqlite_master WHERE type = 'index' "
                                             "AND tbl_name = 'audit' AND sql IS NOT NULL")]


# What version 12 adds to the audit's indexes, in SCHEMA's order: the index of `write_id`, by which a write's id is
# found spent (`audit.write_named`), and those of `answer_id` and `message_id`, each led by the device, by which the
# first record that names an answer's or a message's id in a device's name is found (`first_record_naming`; C3.1).
AUDIT_INDEXES_OF_12 = [
    ("audit_write", "CREATE INDEX audit_write ON audit (write_id) WHERE write_id IS NOT NULL"),
    ("audit_answer", "CREATE INDEX audit_answer ON audit (device_id, answer_id) WHERE answer_id IS NOT NULL"),
    ("audit_message", "CREATE INDEX audit_message ON audit (device_id, message_id) WHERE message_id IS NOT NULL")]


def test_a_new_store_is_version_5_with_the_judged_build_the_sends_stamp_and_the_audits_op_index(store):
    # amended for work/mac: the name keeps version 5's introduction, and the assertions follow the current version, 6,
    # which adds roster_guard
    # amended for phase 2C: version 7 adds the notifier's tables
    # amended for phase 2D: version 8 adds steward_lines
    # amended for phase 2D: version 9 adds declarations
    # amended for the web plan: version 10 adds pair_codes.name
    # amended for web push: version 11 adds the three push tables
    # amended for the parity pass's Task 8: version 12 adds audit.write_id
    assert meta_get(store, "schema_version") == "12"
    # amended for work/mac: version 6 adds roster_guard, last in the devices
    assert [row[1] for row in store.execute("PRAGMA table_info(devices)")][-3:] == ["build", "judged_build",
                                                                                   "roster_guard"]
    assert [row[1] for row in store.execute("PRAGMA table_info(conductor_sends)")][-1] == "created_at"
    # amended for the first review of the parity pass's Task 8: version 12 adds the index of the audit's write_id too
    # amended for the fix wave's Task 50: and the two by which an answer's or a message's id is found bound
    assert audit_indexes(store) == [("audit_op", "CREATE INDEX audit_op ON audit (op)"), *AUDIT_INDEXES_OF_12]
    plan = " ".join(row[3] for row in store.execute("EXPLAIN QUERY PLAN " + APPROVALS, ("build-approve",)))
    assert "USING INDEX audit_op" in plan and "TEMP B-TREE" not in plan


def test_a_version_4_store_opens_as_version_5_with_the_index_and_each_sends_own_stamp(tmp_path):
    assert SCHEMA_V4 != SCHEMA_V3 and SCHEMA_V4.count("note TEXT, prior_state TEXT);") == 1
    path = tmp_path / "inbox.sqlite3"
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(SCHEMA_V4)
        db.execute("INSERT INTO meta VALUES ('schema_version', '4')")
        db.execute("INSERT INTO holds VALUES ('h1', ?, 'message', ?, NULL, 'applied', ?, NULL, NULL, ?, NULL, NULL)",
                   (DEVICE, CHAT, T0 + 3, T0))
        for send_id, sent_at, hold_id in (("sent", T0 + 9, "h1"), ("held", None, "h1"), ("gone", None, "h2"),
                                          ("none", None, None)):
            db.execute("INSERT INTO conductor_sends VALUES (?, 'sid', ?, NULL, NULL, 'digest', 'digest', NULL, ?, "
                       "'refused', NULL, ?, ?)", (send_id, CHAT, sent_at, hold_id, DEVICE))
        db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, roster_key, "
                   "created_at, build) VALUES (?, 'iPhone', 'ios', 'secure-enclave', 'active', '[]', X'01', X'02', ?, "
                   "?)", (DEVICE, T0, json.dumps({"commit": "dev", "profile_expires_at": None})))
    with closing(open_store(tmp_path / "new" / "inbox.sqlite3")) as new:
        made = (meta_get(new, "schema_version"), columns(new), audit_indexes(new))
    before = time_module.time()
    with closing(open_store(path)) as db:
        after = time_module.time()
        assert (meta_get(db, "schema_version"), columns(db), audit_indexes(db)) == made
        stamps = dict(db.execute("SELECT send_id, created_at FROM conductor_sends").fetchall())
        assert (stamps["sent"], stamps["held"]) == (T0 + 9, T0)  # its own sent_at, else its hold's
        assert before <= stamps["gone"] <= after and before <= stamps["none"] <= after  # else the migration's time
        assert db.execute("SELECT judged_build FROM devices").fetchone()[0] is None  # judged at its next sync
    with closing(open_store(path)) as db:  # opened again, at version 12 now (amended for W7's Task 8), left as it is
        assert (meta_get(db, "schema_version"), columns(db), audit_indexes(db)) == made
        assert dict(db.execute("SELECT send_id, created_at FROM conductor_sends").fetchall()) == stamps


# work/mac (C6.2, C6.5): version 6 gives each device, and each rekey waiting in its code's row, its roster_guard, last
# in their tables; a device stored before it reads as biometry.
# amended for phase 2C: version 7 adds the notifier's tables
# amended for phase 2D: version 8 adds steward_lines; the name keeps the version it was written at, and the assertions follow the current one
def test_a_version_5_store_opens_at_version_7_and_its_devices_read_as_biometry(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(path)) as db, db:
        db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, roster_key, "
                   "created_at) VALUES (?, 'iPhone', 'ios', 'secure-enclave', 'active', '[]', ?, ?, ?)",
                   (DEVICE, point_of(1), point_of(2), T0))
        # A rekey of the device that waits for the terminal across the upgrade: its code's row has no guard.
        db.execute("INSERT INTO pair_codes (code_sha256, expires_at, rekey, used_at, device_id, comparison_code, "
                   "roster_key) VALUES ('c0de', ?, ?, ?, ?, '239620', ?)", (T0 + 300, DEVICE, T0, DEVICE, point_of(3)))
        db.execute("ALTER TABLE devices DROP COLUMN roster_guard")
        db.execute("ALTER TABLE pair_codes DROP COLUMN roster_guard")
        # amended for phase 2C: version 7 adds the notifier's tables, which a version 5 store has none of
        # amended for phase 2D: version 8 adds steward_lines, which it has not either, nor version 9's declarations
        # amended for web push: version 11 adds the three push tables, which it has not either
        for table in ("ha_nonces", "notifications", "ha_queue", "ha_arrivals", "steward_lines", "declarations",
                      "push_subscriptions", "push_queue", "push_cards"):
            db.execute(f"DROP TABLE {table}")
        meta_set(db, "schema_version", "5")
    with closing(open_store(path)) as db:
        # amended for phase 2C: version 7 adds the notifier's tables
        # amended for phase 2D: version 8 adds steward_lines
        # amended for phase 2D: version 9 adds declarations
        # amended for the web plan: version 10 adds pair_codes.name
        # amended for web push: version 11 adds the three push tables
        # amended for the parity pass's Task 8: version 12 adds audit.write_id
        assert meta_get(db, "schema_version") == "12"
        assert "roster_guard" in {r["name"] for r in db.execute("PRAGMA table_info(devices)")}
        assert "roster_guard" in {r["name"] for r in db.execute("PRAGMA table_info(pair_codes)")}
        assert [d["roster_guard"] for d in roster(db)] == ["biometry"]
        made = columns(db)
        # The waiting rekey, its guard null, is confirmed as biometry, and the record names it so.
        confirm_pairing(db, DEVICE, T0 + 1)
        assert [d["roster_guard"] for d in roster(db)] == ["biometry"]
        confirmed = json.loads(db.execute("SELECT body FROM audit WHERE op = 'pair-confirm'").fetchone()[0])
        assert confirmed["roster_guard"] == "biometry"
    with closing(open_store(path)) as db:  # opened again, at version 12 now (amended for W7's Task 8), left as it is
        # amended for phase 2C: version 7 adds the notifier's tables
        # amended for phase 2D: version 8 adds steward_lines
        # amended for phase 2D: version 9 adds declarations
        # amended for the web plan: version 10 adds pair_codes.name
        # amended for web push: version 11 adds the three push tables
        # amended for the parity pass's Task 8: version 12 adds audit.write_id
        assert meta_get(db, "schema_version") == "12" and columns(db) == made
        assert [d["roster_guard"] for d in roster(db)] == ["biometry"]


# Task 40c, the prune (the coordinator's rulings on Task 36): a conductor send whose hold is gone is aged by its own
# stamp; a kept list nested past the parser is a corrupt value; and the run that the audit's prune cuts must link, or
# it cuts nothing of the audit and logs `audit.chain_broken`, the rest of the prune proceeding.

import logging
from agent_inbox.audit import chain_link
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.executors import conductor


def test_a_send_whose_hold_is_gone_is_pruned_thirty_days_after_its_own_stamp(store):
    for send_id, created_at in (("old", T0), ("young", T0 + 2 * DAY)):
        store.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, state, hold_id, "
                      "created_at) VALUES (?, 'sid', ?, 'message', 'John''s words', 'refused', 'gone', ?)",
                      (send_id, CHAT, created_at))
    attempt = conductor._Send("sid", CHAT, "message", None, JOHN, DEVICE, "gone")
    with txn(store):
        conductor._insert(store, "fresh", attempt, "John's words", T0 + 3 * DAY)
    assert store.execute("SELECT created_at FROM conductor_sends WHERE send_id = 'fresh'").fetchone()[0] == T0 + 3 * DAY
    store.execute("UPDATE conductor_sends SET state = 'refused' WHERE send_id = 'fresh'")
    prune(store, T0 + 31 * DAY)
    assert [row[0] for row in store.execute("SELECT send_id FROM conductor_sends ORDER BY send_id")] == [
        "fresh", "young"]


def test_a_kept_list_nested_past_the_parser_names_no_record_and_fails_no_verify_and_no_prune(store):
    meta_set(store, "audit_kept", "[" * 1_000_000 + "]" * 1_000_000)
    put_item(store, {**poll(1), "state": "answered", "stream": None}, T0 - 40 * DAY, KEY)
    assert audit_kept(store) == {} and verify_chain(store) == (True, None, 0)
    assert prune(store, T0) == 1


def test_a_kept_kind_rewritten_in_the_run_to_be_cut_stops_the_audits_prune_and_nothing_else(store, caplog):
    # The reviewer's O2: rewritten whole, digest and all, while still in the chain, the forged approval breaks its
    # link; a prune that cut the run would name it below the base by its forged digest, and the verify would pass.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    device_row(store, PHONE, "active", "f" * 40)
    old = T0 - 400 * DAY
    append_audit(store, audit_body("pair-confirm", old, device_id=PHONE, by="terminal", state="active"), old)  # 1
    append_audit(store, audit_body("build-approve", old, commit="a" * 40, by="terminal", verdict="accepted"), old)
    append_audit(store, audit_body("answer", old, device_id=PHONE, answer_id=JOHN, verdict="accepted"), old)  # 3
    append_audit(store, {"op": "pair"}, T0)                                                                  # 4
    forged = canonical_json({**audit_body("build-approve", old, commit="f" * 40, by="terminal",
                                          verdict="accepted"), "seq": 2})
    store.execute("UPDATE audit SET body = ?, body_sha256 = ?, hash = ? WHERE seq = 2",
                  (forged.decode("utf-8"), sha256_hex(forged), chain_link("0" * 64, sha256_hex(forged))))
    assert verify_chain(store) == (False, 2, 4)
    put_item(store, {**poll(1), "state": "answered", "stream": None}, T0 - 40 * DAY, KEY)
    store.execute("INSERT INTO noise VALUES ('page:x', NULL, 'local/x', ?, ?)", (DEVICE, T0 - 40 * DAY))
    assert prune(store, T0) == 1                                                      # the item went
    assert store.execute("SELECT COUNT(*) FROM noise").fetchone()[0] == 0           # and the old report
    assert [row[0] for row in store.execute("SELECT seq FROM audit ORDER BY seq")] == [1, 2, 3, 4]  # the audit stays
    assert (meta_get(store, "audit_base_seq"), meta_get(store, "audit_kept")) == (None, None)
    assert verify_chain(store) == (False, 2, 4)                                     # for the verify to report
    assert [(json.loads(r.getMessage())["event"], json.loads(r.getMessage())["seq"]) for r in caplog.records
            if r.name == "agent_inbox"] == [("audit.chain_broken", 2)]


def test_a_version_4_stores_builds_checked_become_its_devices_judged_builds(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    build = {"commit": "a" * 40, "profile_expires_at": None}
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(SCHEMA_V4)
        db.execute("INSERT INTO meta VALUES ('schema_version', '4')")
        db.execute("INSERT INTO meta VALUES ('build_checked', ?)", (json.dumps({DEVICE: build, "ffffffffffff": build}),))
        for device_id in (DEVICE, "eeeeeeeeeeee"):
            db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, "
                       "roster_key, created_at, build) VALUES (?, 'iPhone', 'ios', 'secure-enclave', 'active', '[]', "
                       "?, ?, ?, ?)", (device_id, device_id.encode(), device_id.encode(), T0, json.dumps(build)))
    with closing(open_store(path)) as db:
        judged = dict(db.execute("SELECT device_id, judged_build FROM devices ORDER BY device_id").fetchall())
        assert (json.loads(judged[DEVICE]), judged["eeeeeeeeeeee"]) == (build, None)  # checked, and never checked
        assert meta_get(db, "build_checked") is None


# M45 of the whole-branch review (the coordinator's ruling): on macOS fsync does not flush the drive's cache, so a
# commit made before an act (a hold, an outcome, a call record) is made durable with F_FULLFSYNC, the WAL's checkpoints
# too.
def test_open_store_syncs_its_commits_and_checkpoints_fully(store):
    assert store.execute("PRAGMA fullfsync").fetchone()[0] == 1
    assert store.execute("PRAGMA checkpoint_fullfsync").fetchone()[0] == 1


# The suite's own clock (the coordinator's ruling of 2026-12-04): the full sync is a flush of the whole drive at
# every commit, 62% of the suite's time, so `tests/conftest.py` turns it off for every module but this one
# (`store.FULL_FSYNC`). Here the store is as shipped, which the case above holds; and it is the constant, and
# nothing else, that the two pragmas follow.
def test_the_full_sync_is_on_as_shipped_and_only_a_test_turns_it_off(tmp_path, monkeypatch):
    import subprocess
    import sys
    from agent_inbox import store as shipped
    assert shipped.FULL_FSYNC is True                                # in this module no fixture has set it
    said = subprocess.run([sys.executable, "-c", "from agent_inbox import store; print(store.FULL_FSYNC)"],
                          cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, timeout=60)
    assert (said.returncode, said.stdout.strip()) == (0, "True")     # nor has anything in a process of its own
    monkeypatch.setattr(shipped, "FULL_FSYNC", False)
    with closing(open_store(tmp_path / "quick.sqlite3")) as db:
        assert db.execute("PRAGMA fullfsync").fetchone()[0] == 0
        assert db.execute("PRAGMA checkpoint_fullfsync").fetchone()[0] == 0
        assert db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"   # and nothing else of the store changes
        assert db.execute("PRAGMA synchronous").fetchone()[0] == 2        # SQLite's own default, FULL
    monkeypatch.setattr(shipped, "FULL_FSYNC", True)
    with closing(open_store(tmp_path / "quick.sqlite3")) as db:     # the same store, opened as shipped again
        assert db.execute("PRAGMA fullfsync").fetchone()[0] == 1
        assert db.execute("PRAGMA checkpoint_fullfsync").fetchone()[0] == 1


# Phase 2C, the notifier's store (C7.5; the plan's decisions 1 and 2): version 7 adds the nonces' table with its two
# indexes, the notifications', the queue's and the arrivals'; a notification's row is written with its item's
# `notified`; and prune takes a nonce 30 days after its expiry and the notifier's rows of an item that is gone.
from agent_inbox.store import SCHEMA_VERSION, notification, set_notified


def every_index(db):
    return sorted((row[0], row[1]) for row in db.execute(
        "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL"))


# The plan's test, amended in the build: each connection is closed, since one left open fails whichever test runs when
# the garbage collector meets it, under `-W error`; and the store is compared whole with one made at version 7, and
# opened a second time, as the migrations' tests above do.
# amended for phase 2D: version 8 adds steward_lines, which a version 6 store has not either: it opens at version 8, by way of 7
# amended for phase 2D: version 9 adds declarations, which it has not either: it opens at version 9, by way of 7 and 8
# amended for web push: version 11 adds the three push tables, which it has not either: it opens at version 11
def test_a_version_6_store_gains_the_notifiers_four_tables(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(tmp_path / "new" / "inbox.sqlite3")) as new:
        made = (columns(new), every_index(new))
    with closing(open_store(path)) as db:
        with txn(db):
            item = put_item(db, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0,
                            bytes(range(32)))
            for table in ("ha_nonces", "notifications", "ha_queue", "ha_arrivals", "steward_lines", "declarations",
                          "push_subscriptions", "push_queue", "push_cards"):
                db.execute(f"DROP TABLE {table}")
            meta_set(db, "schema_version", "6")
    for _ in range(2):  # and opened again, at version 12 now (amended for W7's Task 8), it is left as it is
        with closing(open_store(path)) as db:
            # amended for the web plan: version 10 adds pair_codes.name
            # amended for web push: version 11 adds the three push tables
            # amended for the parity pass's Task 8: version 12 adds audit.write_id
            assert meta_get(db, "schema_version") == "12" == SCHEMA_VERSION
            tables = {row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            assert {"ha_nonces", "notifications", "ha_queue", "ha_arrivals"} <= tables
            names = {row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}
            assert {"ha_nonces_tag", "ha_nonces_item"} <= names
            kept = get_item(db, "qna:2b3b5c56de32")
            assert (kept["seq"], kept["rev"], kept["tag"], kept["notified"]) == (item["seq"], item["rev"], item["tag"],
                                                                                 None)
            assert [row["name"] for row in db.execute("PRAGMA table_info(notifications)")] == [
                "tag", "item_id", "level", "buttons", "first_at", "last_at", "count", "result", "cleared_at",
                "display_digest"]
            # every table's columns and every index as a store made at this version has them
            assert (columns(db), every_index(db)) == made

def test_set_notified_writes_the_row_and_the_items_seven_fields(store):
    key = bytes(range(32))
    with txn(store):
        item = put_item(store, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0, key)
        set_notified(store, item["tag"], item["id"], 30.0, key, level="active", buttons=["1", "later", "open"],
                     first_at=30.0, last_at=30.0, count=1, result="sent", display_digest=item["display_digest"])
    served = get_item(store, item["id"])
    assert served["rev"] == item["rev"] + 1
    assert served["notified"] == {"level": "active", "buttons": ["1", "later", "open"], "first_at": ts(30.0),
                                  "last_at": ts(30.0), "count": 1, "result": "sent", "cleared_at": None}
    with txn(store):
        set_notified(store, item["tag"], item["id"], 31.0, key, display_digest="0" * 64)   # none of the seven
    assert get_item(store, item["id"])["rev"] == served["rev"]
    with txn(store):                                                                     # the summary's row: no item
        set_notified(store, "52594a91128aeb51", None, 31.0, key, result="sent", count=1, last_at=31.0)
    assert notification(store, "52594a91128aeb51")["item_id"] is None

def test_set_notified_refuses_a_new_row_without_a_result_and_a_field_that_is_no_column(store):
    key = bytes(range(32))
    with pytest.raises(ValueError, match="has a result"), txn(store):
        set_notified(store, "52594a91128aeb51", None, 30.0, key, count=1)
    with pytest.raises(ValueError, match="no column of a notification's row: sent_at, state"), txn(store):
        set_notified(store, "52594a91128aeb51", None, 30.0, key, result="sent", state="sent", sent_at=30.0)
    assert notification(store, "52594a91128aeb51") is None
    with txn(store):                                                # a new row's defaults, and a later change's keeping
        set_notified(store, "52594a91128aeb51", None, 30.0, key, result="summarized", first_at=30.0)
        set_notified(store, "52594a91128aeb51", None, 31.0, key, level="passive")
    assert dict(notification(store, "52594a91128aeb51")) == {
        "tag": "52594a91128aeb51", "item_id": None, "level": "passive", "buttons": "[]", "first_at": 30.0,
        "last_at": None, "count": 0, "result": "summarized", "cleared_at": None, "display_digest": None}

# The coordinator's ruling on Task 2 (the notifier's ledger, "Rulings on Tasks 1 to 12"): a row's item is the row's own.
def two_notified(store, key):
    """Two polls stored, the first with its `notifications` row, `sent`: both as stored."""
    with txn(store):
        first = put_item(store, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0, key)
        other = put_item(store, {**blank_item("qna:aaaaaaaaaaaa", "poll", "menu"), "since": ts(1.0)}, 1.0, key)
        set_notified(store, first["tag"], first["id"], 30.0, key, result="sent", count=1, last_at=30.0)
    return first, other

def test_set_notified_with_a_tag_alone_writes_the_rows_own_item(store):
    key = bytes(range(32))
    first, other = two_notified(store, key)
    with txn(store):
        set_notified(store, first["tag"], None, 31.0, key, result="replaced", count=2, last_at=31.0)
    served = get_item(store, first["id"])["notified"]
    assert (served["result"], served["count"], served["last_at"]) == ("replaced", 2, ts(31.0))   # none left stale
    assert notification(store, first["tag"])["item_id"] == first["id"]

def test_set_notified_refuses_an_item_that_is_not_the_rows(store):
    key = bytes(range(32))
    first, other = two_notified(store, key)
    with pytest.raises(ValueError, match="a tag is its item's for good"), txn(store):
        set_notified(store, first["tag"], other["id"], 31.0, key, result="cleared", cleared_at=31.0)
    assert notification(store, first["tag"])["result"] == "sent"
    assert get_item(store, other["id"])["notified"] is None and get_item(store, first["id"])["notified"]["result"] == "sent"
    with txn(store):                                                                     # the summary's row names none
        set_notified(store, "52594a91128aeb51", None, 31.0, key, result="sent", count=1, last_at=31.0)
    with pytest.raises(ValueError, match="a tag is its item's for good"), txn(store):
        set_notified(store, "52594a91128aeb51", other["id"], 32.0, key, result="cleared", cleared_at=32.0)
    assert get_item(store, other["id"])["notified"] is None

def test_set_notified_refuses_an_item_whose_tag_is_another(store):
    key = bytes(range(32))
    first, other = two_notified(store, key)
    with pytest.raises(ValueError, match="no tag of the item"), txn(store):               # a new row, the wrong tag
        set_notified(store, "0123456789abcdef", other["id"], 31.0, key, result="sent", count=1, last_at=31.0)
    assert notification(store, "0123456789abcdef") is None and get_item(store, other["id"])["notified"] is None
    with txn(store):                                                # a row left under a tag that is not its item's
        store.execute("INSERT INTO notifications (tag, item_id, buttons, count, result) VALUES "
                      "('0123456789abcdef', ?, '[]', 1, 'sent')", (other["id"],))
    with pytest.raises(ValueError, match="no tag of the item"), txn(store):
        set_notified(store, "0123456789abcdef", other["id"], 32.0, key, result="cleared", cleared_at=32.0)
    assert get_item(store, other["id"])["notified"] is None
    assert notification(store, "0123456789abcdef")["result"] == "sent"

def test_prune_drops_a_nonce_thirty_days_after_it_expires(store):
    with txn(store):
        store.execute("INSERT INTO ha_nonces VALUES ('a', 'qna:2b3b5c56de32', 't', '1', 'answer', 0, 0, 'd', 0, 86400, "
                      "'used')")
    prune(store, 86400 + 2592000 - 1)
    assert store.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 1
    prune(store, 86400 + 2592000 + 1)
    assert store.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 0

def test_prune_drops_the_notifiers_rows_of_an_item_the_store_no_longer_holds(store):
    key = bytes(range(32))
    with txn(store):
        kept = put_item(store, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0, key)
        set_notified(store, kept["tag"], kept["id"], 30.0, key, result="sent", count=1, last_at=30.0)
        set_notified(store, "52594a91128aeb51", None, 31.0, key, result="sent", count=1, last_at=31.0)   # the summary's
        store.execute("INSERT INTO notifications (tag, item_id, buttons, count, result) VALUES "
                      "('0000000000000000', 'qna:aaaaaaaaaaaa', '[]', 1, 'sent')")       # its item is gone
        for item_id in (kept["id"], "qna:aaaaaaaaaaaa"):
            store.execute("INSERT INTO ha_arrivals VALUES (?, 1.0, 'settled', 0, 0, NULL)", (item_id,))
    prune(store, 60.0)
    assert [r["tag"] for r in store.execute("SELECT tag FROM notifications ORDER BY tag")] == sorted(
        [kept["tag"], "52594a91128aeb51"])                                              # item_id NULL stays
    assert [r["item_id"] for r in store.execute("SELECT item_id FROM ha_arrivals")] == [kept["id"]]


# Phase 2D, the decision-89 signal's store (C8.11; the plan's Task 5): version 8 adds `steward_lines`, one row for each
# line that counts, by its steward, its q-id and the SHA-256 of the line, with no column that could hold the line.
# amended for Task 6: version 9 adds declarations, which a version 7 store has not either: it opens at version 9, by
# way of 8
# amended for web push: version 11 adds the three push tables, which it has not either: it opens at version 11
def test_a_version_7_store_gains_the_steward_lines_table_empty(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(tmp_path / "new" / "inbox.sqlite3")) as new:
        made = (columns(new), every_index(new))
    with closing(open_store(path)) as db:
        with txn(db):
            item = put_item(db, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0,
                            bytes(range(32)))
            db.execute("DROP TABLE steward_lines")
            db.execute("DROP TABLE declarations")
            for table in ("push_subscriptions", "push_queue", "push_cards"):
                db.execute(f"DROP TABLE {table}")
            meta_set(db, "schema_version", "7")
    for _ in range(2):  # and opened again, at version 12 now (amended for W7's Task 8), it is left as it is
        with closing(open_store(path)) as db:
            # amended for the web plan: version 10 adds pair_codes.name
            # amended for web push: version 11 adds the three push tables
            # amended for the parity pass's Task 8: version 12 adds audit.write_id
            assert meta_get(db, "schema_version") == "12" == SCHEMA_VERSION
            # each column as SQLite reports it: its name, its type, NOT NULL, and its place in the primary key
            assert [(row["name"], row["type"], row["notnull"], row["pk"])
                    for row in db.execute("PRAGMA table_info(steward_lines)")] == [
                ("steward", "TEXT", 1, 1), ("q", "TEXT", 1, 2), ("line_sha256", "TEXT", 1, 3),
                ("first_read", "REAL", 1, 0), ("keys", "TEXT", 1, 0), ("missed", "INTEGER", 1, 0)]
            assert db.execute("SELECT COUNT(*) FROM steward_lines").fetchone()[0] == 0
            kept = get_item(db, "qna:2b3b5c56de32")
            assert (kept["seq"], kept["rev"], kept["tag"]) == (item["seq"], item["rev"], item["tag"])
            # every table's columns and every index as a store made at this version has them
            assert (columns(db), every_index(db)) == made


def test_a_line_has_one_row_by_its_steward_its_question_and_its_hash(store):
    row = ("nix-steward", "nix-4", "a" * 64, 1.0, "[]", 0)
    with txn(store):
        store.execute("INSERT INTO steward_lines VALUES (?, ?, ?, ?, ?, ?)", row)
        store.execute("INSERT INTO steward_lines VALUES (?, ?, ?, ?, ?, ?)", (*row[:2], "b" * 64, *row[3:]))
    with pytest.raises(sqlite3.IntegrityError), txn(store):
        store.execute("INSERT INTO steward_lines VALUES (?, ?, ?, ?, ?, ?)", row)
    assert store.execute("SELECT COUNT(*) FROM steward_lines").fetchone()[0] == 2


# Phase 2D, the declared questions' store (C8.12; the plan's Task 6): version 9 adds `declarations`, one row for each
# record judged, by the record's id. `tests/test_declarations_read.py` holds what writes the rows and what prunes them.
# Each column as SQLite reports it: its name, its type, NOT NULL, its default, and its place in the primary key.
DECLARATION_COLUMNS = [
    ("id", "TEXT", 0, None, 1), ("session_id", "TEXT", 0, None, 0), ("at", "REAL", 1, None, 0),
    ("verdict", "TEXT", 1, None, 0), ("reason", "TEXT", 0, None, 0), ("item_id", "TEXT", 0, None, 0),
    ("judged_at", "REAL", 1, None, 0), ("record", "TEXT", 0, None, 0), ("response", "TEXT", 0, None, 0),
    ("router_id", "TEXT", 0, None, 0), ("capped", "INTEGER", 1, "0", 0), ("prior", "TEXT", 0, None, 0),
    ("winner", "TEXT", 0, None, 0), ("ended_at", "REAL", 0, None, 0)]


# amended for web push: version 11 adds the three push tables, which a version 8 store has not either: it opens at
# version 11
def test_a_version_8_store_gains_the_declarations_table_empty(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(tmp_path / "new" / "inbox.sqlite3")) as new:
        made = (columns(new), every_index(new))
    with closing(open_store(path)) as db:
        with txn(db):
            item = put_item(db, {**blank_item("qna:2b3b5c56de32", "poll", "menu"), "since": ts(1.0)}, 1.0,
                            bytes(range(32)))
            db.execute("INSERT INTO steward_lines VALUES ('nix-steward', 'nix-4', ?, 1.0, '[]', 0)", ("a" * 64,))
            db.execute("DROP TABLE declarations")
            for table in ("push_subscriptions", "push_queue", "push_cards"):
                db.execute(f"DROP TABLE {table}")
            meta_set(db, "schema_version", "8")
    for _ in range(2):  # and opened again, at version 12 now (amended for W7's Task 8), it is left as it is
        with closing(open_store(path)) as db:
            # amended for the web plan: version 10 adds pair_codes.name
            # amended for web push: version 11 adds the three push tables
            # amended for the parity pass's Task 8: version 12 adds audit.write_id
            assert meta_get(db, "schema_version") == "12" == SCHEMA_VERSION
            assert [(row["name"], row["type"], row["notnull"], row["dflt_value"], row["pk"])
                    for row in db.execute("PRAGMA table_info(declarations)")] == DECLARATION_COLUMNS
            assert db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == 0
            kept = get_item(db, "qna:2b3b5c56de32")
            assert (kept["seq"], kept["rev"], kept["tag"]) == (item["seq"], item["rev"], item["tag"])
            assert db.execute("SELECT COUNT(*) FROM steward_lines").fetchone()[0] == 1  # version 8's rows as they were
            # every table's columns and every index as a store made at this version has them
            assert (columns(db), every_index(db)) == made


def test_a_record_judged_has_one_row_by_its_id_and_is_capped_only_when_it_is_written_so(store):
    record_id = "3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14"
    dropped = "INSERT INTO declarations (id, at, verdict, reason, judged_at) VALUES (?, 1.0, 'dropped', 'expired', 2.0)"
    with txn(store):
        store.execute(dropped, (record_id,))
    with pytest.raises(sqlite3.IntegrityError), txn(store):
        store.execute(dropped, (record_id,))
    assert [tuple(row) for row in store.execute("SELECT * FROM declarations")] == [
        (record_id, None, 1.0, "dropped", "expired", None, 2.0, None, None, None, 0, None, None, None)]


# The web plan, the name kept with a pairing code (C6.2; the plan's Task 8): version 10 adds `pair_codes.name`, last in
# its table, null for a code issued without one and in every row of a version 9 store.
# amended for web push: version 11 adds the three push tables, which a version 9 store has not either: it opens at
# version 11, by way of 10; the name keeps the version it was written at
def test_a_version_9_store_gains_the_pair_codes_name_at_version_10(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(path)) as new:
        made = (meta_get(new, "schema_version"), columns(new))
        with txn(new):                                       # a version 9 store: the column gone, a code in it
            new.execute("ALTER TABLE pair_codes DROP COLUMN name")
            new.execute("INSERT INTO pair_codes (code_sha256, expires_at) VALUES ('c0de', 1.0)")
            for table in ("push_subscriptions", "push_queue", "push_cards"):
                new.execute(f"DROP TABLE {table}")
            meta_set(new, "schema_version", "9")
    # amended for web push: version 11 adds the three push tables
    # amended for the parity pass's Task 8: version 12 adds audit.write_id
    assert made[0] == "12"
    with closing(open_store(path)) as db:
        assert (meta_get(db, "schema_version"), columns(db)) == made
        assert db.execute("SELECT name FROM pair_codes WHERE code_sha256 = 'c0de'").fetchone()["name"] is None


# Web push, the store of the second carrier (C7.5; the web app's design, 10.3, "The store, to the column"; the push
# plan's Task 5): version 11 adds `push_subscriptions`, `push_queue` and `push_cards`, last in SCHEMA, each empty in a
# version 10 store, and prune takes a card whose item is gone and the rows of a device that has no subscription.
PUSH_TABLES = {
    "push_subscriptions": ["device_id", "endpoint", "p256dh", "auth", "created_at", "last_ok_at", "state",
                           "outage_open", "failed_at", "ended_at"],
    "push_queue": ["id", "device_id", "tag", "what", "level", "line", "wanted_at", "attempts", "next_at",
                   "first_failed_at", "decision", "counts"],
    "push_cards": ["device_id", "tag", "item_id", "level", "first_at", "last_at", "count", "result", "closed_at"]}


def push_columns(db):
    return {table: [row["name"] for row in db.execute(f"PRAGMA table_info({table})")] for table in PUSH_TABLES}


def test_a_version_10_store_gains_the_three_push_tables_at_version_11(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(path)) as new:
        # amended for the parity pass's Task 8: version 12 adds audit.write_id
        assert meta_get(new, "schema_version") == "12" and push_columns(new) == PUSH_TABLES
        assert [row["name"] for row in new.execute("PRAGMA table_info(push_cards)") if row["pk"]] == [
            "device_id", "tag"]
        with txn(new):                                       # a version 10 store: the three gone
            for table in PUSH_TABLES:
                new.execute(f"DROP TABLE {table}")
            meta_set(new, "schema_version", "10")
    with closing(open_store(path)) as db:
        # amended for the parity pass's Task 8: version 12 adds audit.write_id
        assert meta_get(db, "schema_version") == "12" and push_columns(db) == PUSH_TABLES
        assert all(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0 for table in PUSH_TABLES)


def test_prune_drops_a_push_card_whose_item_is_gone_and_the_rows_of_a_device_with_no_subscription(tmp_path,
                                                                                                  store):
    with txn(store):
        store.execute("INSERT INTO push_subscriptions VALUES ('aaaaaaaaaaaa', 'e', x'04', x'00', 1.0, NULL, 'ok', 0, "
                      "NULL, NULL)")
        for device in ("aaaaaaaaaaaa", "bbbbbbbbbbbb"):      # the second has no subscription
            store.execute("INSERT INTO push_cards VALUES (?, '0123456789abcdef', NULL, 'active', 1.0, 1.0, 1, "
                          "'sent', NULL)", (device,))
            store.execute("INSERT INTO push_cards VALUES (?, 'fedcba9876543210', 'qna:000000000001', NULL, 1.0, "
                          "NULL, 0, 'summarized', NULL)", (device,))
            store.execute("INSERT INTO push_queue (device_id, tag, what, wanted_at, attempts, next_at, decision, "
                          "counts) VALUES (?, '0123456789abcdef', 'summary', 1.0, 0, 1.0, 1, 0)", (device,))
    prune(store, 2.0)
    assert [tuple(row) for row in store.execute("SELECT device_id, tag FROM push_cards")] == [
        ("aaaaaaaaaaaa", "0123456789abcdef")]                # the summary's row, which names no item, stays
    assert [row["device_id"] for row in store.execute("SELECT device_id FROM push_queue")] == ["aaaaaaaaaaaa"]


# The parity pass's Task 8 (John's J54; C2.4, C3.1): version 12 adds `audit.write_id`, last in its table, the id of
# the device's making that a signed write names which is no answer and no message. A record of a version 11 store
# keeps its row, its body and its hash, its `write_id` null as its body names none, so that the chain a device has
# verified links on as it did; and prune keeps a kept record's column as it finds it.
def test_a_version_11_store_gains_the_audits_write_id_at_version_12(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    device, answer = "7c1e2b9a40d3", "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
    with closing(open_store(path)) as new:
        made = (meta_get(new, "schema_version"), columns(new), audit_indexes(new))
        assert made[0] == "12" == SCHEMA_VERSION
        # the column's index, by which a write's id is found spent (`audit.write_named`; C3.1), and, since the fix
        # wave's Task 50, the two by which an id's first record is found (`first_record_naming`)
        assert made[2][-3:] == AUDIT_INDEXES_OF_12
        assert [row["name"] for row in new.execute("PRAGMA table_info(audit)")] == [
            "seq", "at", "op", "device_id", "answer_id", "message_id", "body", "body_sha256", "hash", "write_id"]
        append_audit(new, audit_body("pair-confirm", 1.0, device_id=device), 1.0)
        append_audit(new, audit_body("answer", 2.0, device_id=device, answer_id=answer, verdict="accepted"), 2.0)
        kept = [tuple(row) for row in new.execute("SELECT seq, at, op, device_id, answer_id, message_id, body, "
                                                  "body_sha256, hash FROM audit ORDER BY seq")]
        with txn(new):                                       # a version 11 store: the column gone, two records in it
            for name, _ in AUDIT_INDEXES_OF_12:              # with version 12's indexes, the column's gone first
                new.execute(f"DROP INDEX {name}")
            new.execute("ALTER TABLE audit DROP COLUMN write_id")
            meta_set(new, "schema_version", "11")
    for _ in range(2):                                       # and opened again, at version 12 now, left as it is
        with closing(open_store(path)) as db:
            assert (meta_get(db, "schema_version"), columns(db), audit_indexes(db)) == made
            assert [tuple(row) for row in db.execute("SELECT seq, at, op, device_id, answer_id, message_id, body, "
                                                     "body_sha256, hash FROM audit ORDER BY seq")] == kept
            assert [row["write_id"] for row in db.execute("SELECT write_id FROM audit ORDER BY seq")] == [None, None]
            assert verify_chain(db) == (True, None, 2)
            assert [record["write_id"] for record in audit_summaries(db, after=0)["records"]] == [None, None]
