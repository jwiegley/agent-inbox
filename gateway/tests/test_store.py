# gateway/tests/test_store.py
import json, stat
from pathlib import Path
from agent_inbox.store import (open_store, put_item, get_item, events_after, compact, compacted_through,
                               prune, meta_get, head_seq)
import pytest
from agent_inbox.clock import ts
from agent_inbox.model import blank_item, blank_message, snapshot
from agent_inbox.store import (append_event, due_returns, get_messages, items_by_ids, meta_set, open_items,
                               put_message, set_return_at, txn)


@pytest.fixture(autouse=True)
def stores_closed_after_each_test(monkeypatch):
    """Close every store a test opens once the test ends, pass or fail. A connection left open is closed by the
    garbage collector at no fixed time, and its ResourceWarning, under `-W error`, fails whichever test is running
    then. The tests call `open_store` as written: for each test the name is bound to a wrapper that keeps what the
    real one returns. A connection that `open_store` opens and does not return is never kept, so a leak of its own
    still shows under `-W error`."""
    opened = []
    real = open_store

    def open_and_keep(path):
        db = real(path)
        opened.append(db)
        return db

    monkeypatch.setitem(globals(), "open_store", open_and_keep)
    yield
    for db in opened:
        db.close()


KEY = bytes(range(32))
T0 = 1794090000.0
DAY = 86400.0

def d1():
    item = json.loads((Path(__file__).parent / "fixtures/item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="")
    return item

def test_open_store_modes_and_wal(tmp_path):
    db = open_store(tmp_path / "s" / "inbox.sqlite3")
    assert stat.S_IMODE((tmp_path / "s").stat().st_mode) == 0o700
    assert stat.S_IMODE((tmp_path / "s" / "inbox.sqlite3").stat().st_mode) == 0o600
    assert db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
    assert meta_get(db, "schema_version") == "1" and head_seq(db) == 0

def test_put_item_revs_and_events(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, d1(), T0, KEY)
    assert (a["rev"], a["seq"], a["tag"]) == (1, 1, "4eb450bb3e22b520")
    assert a["display_digest"] == "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"
    assert put_item(db, a, T0 + 1, KEY)["seq"] == 1
    b = put_item(db, {**a, "state": "held", "stream": None}, T0 + 2, KEY)
    assert (b["rev"], b["seq"]) == (2, 2)
    events = events_after(db, 0, 500)
    assert [(e["seq"], e["type"]) for e in events] == [(1, "item"), (2, "item")]
    assert events[1]["at"] == "2026-11-07T22:20:02.000Z" and events[1]["data"]["context"] is None
    assert events[1]["data"]["seq"] == 2
    assert get_item(db, "qna:2b3b5c56de32")["context"].startswith("I compared")

def test_positron_event_is_withheld(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    put_item(db, {**d1(), "positron": True}, T0, KEY)
    data = events_after(db, 0, 1)[0]["data"]
    assert data["withheld"] is True and data["ask"] is None and data["options"] is None

def test_compaction_keeps_open_items_latest_event(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    put_item(db, d1(), T0, KEY)                                            # seq 1, open
    other = {**d1(), "id": "qna:9f3c0d1e2a4b"}
    other["native"] = {**other["native"], "router_id": "9f3c0d1e2a4b"}
    c = put_item(db, other, T0, KEY)                                        # seq 2
    put_item(db, {**c, "state": "answered", "stream": None}, T0 + 1, KEY)   # seq 3, closed
    assert compact(db, T0 + 31 * DAY) == 2
    assert [e["seq"] for e in events_after(db, 0, 500)] == [1]
    assert compacted_through(db) == 3
    assert head_seq(db) == 3

def test_prune_deletes_items_closed_thirty_days(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, d1(), T0, KEY)
    put_item(db, {**a, "state": "answered", "stream": None}, T0, KEY)
    assert prune(db, T0 + 29 * DAY) == 0
    assert prune(db, T0 + 31 * DAY) == 1 and get_item(db, a["id"]) is None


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
    db = open_store(path)
    a = put_item(db, d1(), T0, KEY)
    assert stat.S_IMODE((tmp_path / "s").stat().st_mode) == 0o700
    for name in ("inbox.sqlite3", "inbox.sqlite3-wal", "inbox.sqlite3-shm"):  # the WAL holds item text too
        assert stat.S_IMODE((tmp_path / "s" / name).stat().st_mode) == 0o600
    db.close()
    db = open_store(path)
    assert get_item(db, a["id"]) == a and head_seq(db) == 1 and meta_get(db, "schema_version") == "1"
    meta_set(db, "schema_version", "2")
    db.close()
    with pytest.raises(RuntimeError):
        open_store(path)


def test_txn_commits_whole_or_rolls_back_whole(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    with pytest.raises(KeyError):
        with txn(db):
            meta_set(db, "compacted_through", "7")
            append_event(db, "roster", DEVICE, {"device_id": DEVICE}, T0)
            raise KeyError("stop")
    assert (meta_get(db, "compacted_through"), head_seq(db), db.in_transaction) == (None, 0, False)
    with txn(db):
        meta_set(db, "note", "1")
        meta_set(db, "note", "2")
    assert meta_get(db, "note") == "2" and meta_get(db, "absent") is None


def test_append_event_returns_its_seq_and_takes_only_c21_types(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    assert append_event(db, "roster", DEVICE, {"device_id": DEVICE}, T0) == 1
    assert append_event(db, "hold", "qna:2b3b5c56de32", {"state": "held"}, T0 + 0.5) == 2
    with pytest.raises(ValueError):
        append_event(db, "counts", None, {"unread": 1}, T0)
    assert events_after(db, 0, 500) == [
        {"seq": 1, "at": "2026-11-07T22:20:00.000Z", "type": "roster", "data": {"device_id": DEVICE}},
        {"seq": 2, "at": "2026-11-07T22:20:00.500Z", "type": "hold", "data": {"state": "held"}}]
    assert [e["seq"] for e in events_after(db, 1, 500)] == [2] and [e["seq"] for e in events_after(db, 0, 1)] == [1]
    assert events_after(db, 2, 500) == [] and head_seq(db) == 2


def test_only_seq_and_rev_are_ignored_and_the_store_fills_digest_and_tag(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, d1(), T0, KEY)
    assert put_item(db, {**a, "seq": 99, "rev": 42, "display_digest": "", "tag": ""}, T0 + 1, KEY) == a
    b = put_item(db, {**a, "marks": {**a["marks"], "still_open": True}}, T0 + 2, KEY)  # not in the digest
    assert (b["seq"], b["rev"], b["display_digest"]) == (2, 2, a["display_digest"])
    c = put_item(db, {**b, "ask": "Write both migrations?"}, T0 + 3, KEY)
    assert (c["seq"], c["rev"], c["tag"]) == (3, 3, a["tag"]) and c["display_digest"] != a["display_digest"]
    assert get_item(db, a["id"]) == c and head_seq(db) == 3


def test_a_withheld_form_never_replaces_the_stored_item(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, d1(), T0, KEY)
    with pytest.raises(ValueError):
        put_item(db, snapshot({**a, "positron": True}), T0 + 1, KEY)
    assert get_item(db, a["id"]) == a and head_seq(db) == 1


def test_closed_at_is_set_when_the_stream_empties_and_cleared_when_it_returns(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, poll(1), T0, KEY)
    assert closed_at(db, a["id"]) is None
    a = put_item(db, {**a, "state": "held", "stream": None}, T0 + 1, KEY)
    a = put_item(db, {**a, "state": "sending"}, T0 + 2, KEY)
    assert closed_at(db, a["id"]) == T0 + 1
    a = put_item(db, {**a, "state": "open", "stream": "rest"}, T0 + 3, KEY)  # an undo
    assert closed_at(db, a["id"]) is None
    put_item(db, {**a, "state": "answered", "stream": None}, T0 + 4, KEY)
    assert closed_at(db, a["id"]) == T0 + 4
    put_item(db, poll(2, state="policy", stream=None), T0 + 5, KEY)  # stored out of the stream from the first
    assert closed_at(db, poll(2)["id"]) == T0 + 5


def test_open_items_and_items_by_ids_are_whole(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    rows = [("open", "rest"), ("held", None), ("sending", None), ("awaiting_confirmation", None),
            ("answered", None), ("marked_read", None), ("uncertain", "blocking")]
    for n, (state, stream) in enumerate(rows, 1):
        put_item(db, poll(n, state=state, stream=stream), T0, KEY)
    opened = open_items(db)
    assert [i["id"] for i in opened] == [poll(n)["id"] for n in (1, 2, 3, 4, 7)]
    assert opened[0]["context"] == "the whole context" and opened[0]["tag"] != ""
    got = items_by_ids(db, [poll(3)["id"], "qna:00000000000f", poll(1)["id"], poll(3)["id"]])
    assert [i["id"] for i in got] == [poll(3)["id"], poll(1)["id"]] and got[0] == get_item(db, poll(3)["id"])
    assert items_by_ids(db, []) == []


def test_prune_spares_items_still_in_flight(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    for n, state in enumerate(("held", "sending", "awaiting_confirmation", "marked_read", "answered"), 1):
        put_item(db, poll(n, state=state, stream=None), T0, KEY)
    assert prune(db, T0 + 31 * DAY) == 2
    assert [i["id"] for i in open_items(db)] == [poll(n)["id"] for n in (1, 2, 3)]
    assert get_item(db, poll(4)["id"]) is None and get_item(db, poll(5)["id"]) is None


def test_compaction_ages_out_any_type_but_each_unclosed_items_latest_item_event(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    append_event(db, "roster", DEVICE, {"device_id": DEVICE}, T0)                     # seq 1
    a = put_item(db, poll(1), T0, KEY)                                                # seq 2
    a = put_item(db, {**a, "ask": "Ship build 1 today?"}, T0 + 1, KEY)                # seq 3, a's latest
    append_event(db, "hold", a["id"], {"state": "cancelled"}, T0 + 2)                 # seq 4, names a too
    put_item(db, poll(2, state="marked_read", stream=None), T0, KEY)                  # seq 5, not closed
    put_item(db, poll(3), T0 + 20 * DAY, KEY)                                         # seq 6, young
    assert compact(db, T0 + 31 * DAY) == 3
    assert [e["seq"] for e in events_after(db, 0, 500)] == [3, 5, 6]
    assert (compacted_through(db), head_seq(db)) == (4, 6)
    assert compact(db, T0 + 31 * DAY) == 0 and compacted_through(db) == 4


def test_compaction_never_lowers_its_mark(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, poll(1), T0, KEY)                                                # seq 1, open
    b = put_item(db, poll(2), T0, KEY)                                                # seq 2
    put_item(db, {**b, "state": "answered", "stream": None}, T0, KEY)                 # seq 3, closed
    assert compact(db, T0 + 31 * DAY) == 2 and compacted_through(db) == 3
    put_item(db, {**a, "state": "answered", "stream": None}, T0 + 31 * DAY, KEY)      # seq 4: a closes
    assert compact(db, T0 + 40 * DAY) == 1                                            # only seq 1 goes
    assert [e["seq"] for e in events_after(db, 0, 500)] == [4]
    assert (compacted_through(db), head_seq(db)) == (3, 4)


def test_prune_keeps_a_year_of_audit_from_an_unbroken_base_and_ten_minutes_of_nonces(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    for seq, at in ((1, T0), (2, T0 + 100 * DAY), (3, T0 + DAY)):  # 3 was written by a clock running behind
        db.execute("INSERT INTO audit (seq, at, op, body, body_sha256, hash) VALUES (?, ?, 'answer', '{}', ?, ?)",
                   (seq, ts(at), "0" * 64, f"{seq:064x}"))
    now = T0 + 367 * DAY
    for nonce, age in (("A" * 22, 700), ("B" * 22, 500)):
        db.execute("INSERT INTO seen_nonces VALUES (?, ?, ?)", (f"{DEVICE}.sig", nonce, now - age))
    assert prune(db, now) == 0  # it counts items; 1 and 3 are older than a year, but 3 follows 2, which is not
    assert [r[0] for r in db.execute("SELECT seq FROM audit ORDER BY seq")] == [2, 3]
    assert (meta_get(db, "audit_base_seq"), meta_get(db, "audit_base_hash")) == ("1", f"{1:064x}")
    assert [r[0] for r in db.execute("SELECT nonce FROM seen_nonces")] == ["B" * 22]
    prune(db, T0 + 466 * DAY)
    assert db.execute("SELECT COUNT(*) FROM audit").fetchone()[0] == 0
    assert (meta_get(db, "audit_base_seq"), meta_get(db, "audit_base_hash")) == ("3", f"{3:064x}")


def test_due_returns_follow_return_at_across_writes(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    a = put_item(db, poll(1, state="marked_read", stream=None), T0, KEY)
    set_return_at(db, a["id"], T0 + 4 * 3600)
    assert due_returns(db, T0 + 4 * 3600 - 1) == []
    put_item(db, {**a, "ask": "Ship build 1 now?"}, T0 + 60, KEY)  # a write leaves the return time alone
    assert due_returns(db, T0 + 4 * 3600) == [a["id"]]
    set_return_at(db, a["id"], None)
    assert due_returns(db, T0 + 5 * 3600) == []


def test_put_message_numbers_the_gateways_own_and_upserts_by_source_key(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    reply = put_message(db, said("agent", None, "Both files are ready."), T0, "reply:777", False)
    assert (reply["message_id"], reply["seq"], reply["rev"]) == ("m-1", 1, 1)
    assert put_message(db, said("agent", None, "Both files are ready."), T0 + 1, "reply:777", False) == reply
    edited = put_message(db, said("agent", None, "Both files are merged."), T0 + 2, "reply:777", False)
    assert (edited["message_id"], edited["seq"], edited["rev"]) == ("m-1", 2, 2)
    john = put_message(db, said("john", JOHN, "Merge them."), T0 + 3, f"turn:app:{DEVICE}:{JOHN}", False)
    assert (john["message_id"], john["seq"], john["rev"]) == (JOHN, 3, 1)
    events = events_after(db, 0, 500)
    assert [(e["seq"], e["type"], e["data"]["message_id"]) for e in events] == [
        (1, "message", "m-1"), (2, "message", "m-1"), (3, "message", JOHN)]
    assert events[1]["data"] == edited and events[1]["at"] == ts(T0 + 2)


def test_get_messages_pages_newest_first_by_seq(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    first = put_message(db, said("agent", None, "Which file?"), T0, "disc:41", False)               # seq 1
    john = put_message(db, said("john", JOHN, "File 2."), T0 + 1, f"turn:app:{DEVICE}:{JOHN}", False)  # seq 2
    reply = put_message(db, said("agent", None, "Done."), T0 + 2, f"reply:app:{DEVICE}:{JOHN}", False)  # seq 3
    assert get_messages(db, CHAT, None, 10) == ([reply, john, first], False)
    assert get_messages(db, CHAT, None, 2) == ([reply, john], True)
    assert get_messages(db, CHAT, 2, 10) == ([first], False)
    assert get_messages(db, "chat:ffffffff-1793914207", None, 10) == ([], False)
    edited = put_message(db, said("agent", None, "Which file, 1 or 2?"), T0 + 3, "disc:41", False)  # seq 4
    assert get_messages(db, CHAT, None, 10) == ([edited, reply, john], False)  # a change makes it the newest
    assert get_messages(db, CHAT, 4, 10) == ([reply, john], False)


def test_a_positron_message_event_is_withheld_and_the_store_keeps_the_text(tmp_path):
    db = open_store(tmp_path / "inbox.sqlite3")
    put_message(db, said("agent", None, "I rotated the key. Ship it?", ask="Ship it?"), T0, "reply:778", True)
    data = events_after(db, 0, 1)[0]["data"]
    assert (data["withheld"], data["text"], data["ask"], data["message_id"]) == (True, None, None, "m-1")
    (stored,), more = get_messages(db, CHAT, None, 10)
    assert (stored["withheld"], stored["text"], stored["ask"], more) == (False, "I rotated the key. Ship it?",
                                                                         "Ship it?", False)
