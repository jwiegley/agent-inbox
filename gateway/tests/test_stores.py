# gateway/tests/test_stores.py
import sqlite3
from contextlib import closing
import pytest
from agent_inbox.readers import routerstore
from agent_inbox.readers.routerstore import RouterUnavailable, connect_ro, table_columns
from agent_inbox.readers.discussions import read_discussions, ACTIVE, Discussion, Turn
from tests.helpers import make_router_db, router_row, make_discussion_db

def test_locked_store_raises_after_retries(tmp_path):
    db = make_discussion_db(tmp_path / "d.sqlite3", [], [])
    with closing(sqlite3.connect(db, isolation_level=None)) as writer:
        writer.execute("BEGIN EXCLUSIVE")
        with pytest.raises(RouterUnavailable) as e:
            read_discussions(db)
        assert e.value.cause == "locked"
        writer.execute("ROLLBACK")
        assert read_discussions(db) == ([], [])

def test_discussions_with_and_without_r2_columns(tmp_path):
    d = {"id": "9a8b7c6d5e4f3a2b1c0d9e8f", "location": "local/ingest-worker-3", "identity": {"session": "c3d4e5f6-1794010000"},
         "context": "Which constraints matter to you?", "state": "active", "thread": None, "created": 1794089000.0}
    t = {"event": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "discussion": d["id"], "body": "Append speed.",
         "state": "received", "created": 1794089100.0}
    old = make_discussion_db(tmp_path / "a.sqlite3", [d], [t])
    (disc,), (turn,) = read_discussions(old)
    assert disc.state == "active" and turn.wait is None and turn.hold is None
    new = make_discussion_db(tmp_path / "b.sqlite3", [d], [{**t, "wait": "queue-source", "wait_at": 1794089160.0}], r2=True)
    assert [turn.wait for turn in read_discussions(new)[1]] == ["queue-source"]

# Beyond the brief's nine: the helper, the join, the causes, the retry's cadence, the path, the requests, the schema.

def test_a_store_that_cannot_be_read_names_its_cause(tmp_path):
    reads = (table_columns, read_discussions)
    gone = tmp_path / "gone.sqlite3"
    junk, barred = tmp_path / "junk.sqlite3", tmp_path / "barred.sqlite3"
    for path in (junk, barred):
        path.write_bytes(b"not a database, " * 64)
    barred.chmod(0)  # there, but SQLite cannot open it
    causes = ((gone, "missing"), (tmp_path / "no-such-dir" / "q.sqlite3", "missing"), (junk, "unreadable"),
              (tmp_path, "unreadable"), (barred, "unreadable"))
    for read in reads:
        for path, cause in causes:
            with pytest.raises(RouterUnavailable) as e:
                read(path)
            assert e.value.cause == cause and str(e.value) == cause
    assert not gone.exists()  # mode=ro creates nothing

def test_a_store_without_the_tables_is_unreadable(tmp_path):
    empty = tmp_path / "empty.sqlite3"
    sqlite3.connect(empty).close()  # a database file that holds no table
    with pytest.raises(RouterUnavailable) as e:
        read_discussions(empty)
    assert e.value.cause == "unreadable"
    assert table_columns(empty) == {}

def test_a_lock_is_retried_after_0_2_0_4_and_0_8_seconds(tmp_path, monkeypatch):
    waits = []
    monkeypatch.setattr(routerstore.time, "sleep", waits.append)
    discussions = make_discussion_db(tmp_path / "d.sqlite3", [], [])
    with closing(sqlite3.connect(discussions, isolation_level=None)) as writer:
        writer.execute("BEGIN EXCLUSIVE")
        with pytest.raises(RouterUnavailable) as e:
            read_discussions(discussions)  # the discussion store's reads take the same retries
        assert e.value.cause == "locked" and waits == [0.2, 0.4, 0.8]
    waits.clear()
    with closing(sqlite3.connect(discussions, isolation_level=None)) as writer:
        def commit_meanwhile(seconds):  # the writer's commit ends during the first wait
            waits.append(seconds)
            writer.execute("ROLLBACK")
        monkeypatch.setattr(routerstore.time, "sleep", commit_meanwhile)
        writer.execute("BEGIN EXCLUSIVE")
        assert read_discussions(discussions) == ([], []) and waits == [0.2]
    with closing(connect_ro(discussions)) as ro:
        assert ro.execute("PRAGMA busy_timeout").fetchone() == (500,)  # each try waits 0.5 s on a lock

@pytest.mark.parametrize("folder", ["a#b", "a?b", "a%41b"])
def test_the_path_cannot_end_early_and_drop_mode_ro(tmp_path, folder):
    (tmp_path / folder).mkdir()
    db = make_router_db(tmp_path / folder / "q.sqlite3", [router_row()])
    assert "questions" in table_columns(db)
    with closing(connect_ro(db)) as ro, pytest.raises(sqlite3.OperationalError):
        ro.execute("DELETE FROM questions")
    assert [p.name for p in tmp_path.iterdir()] == [folder]  # nothing made beside it

def test_requests_join_once_and_a_part_migrated_store_reads(tmp_path):
    identity = {"session": "c3d4e5f6-1794010000"}
    d = {"id": "9a8b7c6d5e4f3a2b1c0d9e8f", "location": "local/ingest-worker-3", "identity": identity,
         "context": "Which constraints matter to you?", "state": "active", "thread": "1435990000000000001",
         "created": 1794089000.0, "request": "req-owner"}
    first = {"event": "1435990000000000002", "discussion": d["id"], "body": "Append speed.", "state": "done",
             "created": 1794089100.0, "result": "Noted.", "request": "req-1"}
    second = {"event": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "discussion": d["id"],
              "body": "Size least.", "state": "received", "created": 1794089200.0}
    db = make_discussion_db(tmp_path / "d.sqlite3", [d], [second, first])
    discussions, turns = read_discussions(db)
    assert discussions == [Discussion(id=d["id"], location="local/ingest-worker-3", identity=identity,
                                      context="Which constraints matter to you?", state="active",
                                      thread="1435990000000000001", created=1794089000.0, request="req-owner")]
    assert turns == [Turn(event=first["event"], discussion=d["id"], body="Append speed.", state="done",
                          created=1794089100.0, result="Noted.", wait=None, wait_at=None, sent_at=None, hold=None,
                          request="req-1"),
                     Turn(event=second["event"], discussion=d["id"], body="Size least.", state="received",
                          created=1794089200.0, result=None, wait=None, wait_at=None, sent_at=None, hold=None,
                          request=None)]  # oldest first, each turn once
    assert ACTIVE == ("new", "opening", "active")
    with closing(sqlite3.connect(db)) as writer, writer:  # R2's migration seen half done: wait and sent_at only
        writer.execute("ALTER TABLE turns ADD COLUMN wait TEXT")
        writer.execute("ALTER TABLE turns ADD COLUMN sent_at REAL")
        writer.execute("UPDATE turns SET wait='queue-prior', sent_at=1794089300")
    turn = read_discussions(db)[1][0]
    assert (turn.wait, turn.sent_at, turn.wait_at, turn.hold) == ("queue-prior", 1794089300.0, None, None)

def test_table_columns_names_each_table_and_its_columns_in_order(tmp_path):
    db = make_router_db(tmp_path / "q.sqlite3", [])
    assert table_columns(db) == {
        "questions": [("id", "TEXT"), ("location", "TEXT"), ("identity", "TEXT"), ("snapshot", "TEXT"),
                      ("fingerprint", "TEXT"), ("status", "TEXT"), ("created", "REAL"), ("reply", "TEXT"),
                      ("result", "TEXT")],
        "messages": [("message", "TEXT"), ("question", "TEXT"), ("channel", "TEXT")],
        "presentation": [("question", "TEXT"), ("status", "TEXT")],
        "submissions": [("question", "TEXT"), ("choice", "INTEGER"), ("enter_sent", "INTEGER")]}
    r2 = table_columns(make_discussion_db(tmp_path / "d.sqlite3", [], [], r2=True))
    assert sorted(r2) == ["discussions", "posts", "request_owners", "turn_requests", "turns"]
    assert r2["turns"][-4:] == [("wait", "TEXT"), ("wait_at", "REAL"), ("sent_at", "REAL"), ("hold", "TEXT")]
    with closing(sqlite3.connect(db)) as writer, writer:  # AUTOINCREMENT makes SQLite's own sqlite_sequence
        writer.execute("CREATE TABLE counted (n INTEGER PRIMARY KEY AUTOINCREMENT, note)")
        writer.execute("INSERT INTO counted (note) VALUES ('x')")
    columns = table_columns(db)
    assert "sqlite_sequence" not in columns and columns["counted"] == [("n", "INTEGER"), ("note", "")]

# The store and the copy that the suite's own contexts take (`tests.helpers.make_ctx`).

import gc
import json
import threading

from agent_inbox.clock import ts
from agent_inbox.routercopy import COPY_FILES, current
from agent_inbox.store import meta_get
from tests.helpers import APPROVED_COPY, CTX_NOW as T0, make_ctx, run

APP = "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"


def test_make_ctx_approves_a_copy_whose_checks_run_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    async def no_calls(argv, **kw):
        raise AssertionError("the copy's checks run no program")
    ctx.run = no_calls
    info = current(ctx.db, ctx.cfg)
    assert (info.commit, info.dir, sorted(info.sha256)) == (APPROVED_COPY, tmp_path / "router" / APPROVED_COPY,
                                                            sorted(COPY_FILES))
    assert json.loads(meta_get(ctx.db, "router_copy"))["approved_by"] == "terminal"
    assert ctx.copy.check_files(T0) is True and run(ctx.copy.check_stores(T0)) == []
    # amended for Task 2 of the dialog plan: the slice-1 copy's markers, R1 and R2 (C8.9, C10.1)
    assert ctx.copy.status() == {"commit": APPROVED_COPY, "approved_at": ts(T0), "commits_since": 0,
                                 "files_changed": 0, "drift": False,
                                 "capabilities": {"r1": True, "r2": True, "r6": False, "r8": False,
                                                  "no_then_chat": False, "handover": False}}
    assert ctx.switches.paused() == [] and ctx.db.execute("SELECT COUNT(*) FROM audit").fetchone()[0] == 0


def test_a_context_freed_in_another_thread_has_its_store_closed_in_the_thread_that_opened_it(tmp_path):
    # A context is in a cycle with its Holds, so the collector frees it in whatever thread sets it off; SQLite lets only
    # the opening thread close the store, so the next make_ctx closes it (and the finalizer raises nothing).
    holder = [make_ctx(tmp_path / "a")]
    db = holder[0].db
    def free():
        holder.clear()
        gc.collect()
    worker = threading.Thread(target=free)
    worker.start()
    worker.join()
    assert db.execute("SELECT 1").fetchone()[0] == 1
    make_ctx(tmp_path / "b")
    with pytest.raises(sqlite3.ProgrammingError):
        db.execute("SELECT 1")
