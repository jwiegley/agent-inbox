# gateway/tests/test_stores.py
import sqlite3
from contextlib import closing
import pytest
from agent_inbox.readers import routerstore
from agent_inbox.readers.routerstore import RouterUnavailable, connect_ro, table_columns
from tests.helpers import make_router_db, router_row

# Beyond the brief's nine: the helper, the join, the causes, the retry's cadence, the path, the requests, the schema.

def test_a_store_that_cannot_be_read_names_its_cause(tmp_path):
    gone = tmp_path / "gone.sqlite3"
    junk, barred = tmp_path / "junk.sqlite3", tmp_path / "barred.sqlite3"
    for path in (junk, barred):
        path.write_bytes(b"not a database, " * 64)
    barred.chmod(0)  # there, but SQLite cannot open it
    causes = ((gone, "missing"), (tmp_path / "no-such-dir" / "q.sqlite3", "missing"), (junk, "unreadable"),
              (tmp_path, "unreadable"), (barred, "unreadable"))
    for path, cause in causes:
        with pytest.raises(RouterUnavailable) as e:
            table_columns(path)
        assert e.value.cause == cause and str(e.value) == cause
    assert not gone.exists()  # mode=ro creates nothing

def test_a_lock_is_retried_after_0_2_0_4_and_0_8_seconds(tmp_path, monkeypatch):
    waits = []
    monkeypatch.setattr(routerstore.time, "sleep", waits.append)
    store = make_router_db(tmp_path / "q.sqlite3", [])
    with closing(sqlite3.connect(store, isolation_level=None)) as writer:
        writer.execute("BEGIN EXCLUSIVE")
        with pytest.raises(RouterUnavailable) as e:
            table_columns(store)
        assert e.value.cause == "locked" and waits == [0.2, 0.4, 0.8]
    waits.clear()
    with closing(sqlite3.connect(store, isolation_level=None)) as writer:
        def commit_meanwhile(seconds):  # the writer's commit ends during the first wait
            waits.append(seconds)
            writer.execute("ROLLBACK")
        monkeypatch.setattr(routerstore.time, "sleep", commit_meanwhile)
        writer.execute("BEGIN EXCLUSIVE")
        assert table_columns(store) and waits == [0.2]
    with closing(connect_ro(store)) as ro:
        assert ro.execute("PRAGMA busy_timeout").fetchone() == (500,)  # each try waits 0.5 s on a lock

@pytest.mark.parametrize("folder", ["a#b", "a?b", "a%41b"])
def test_the_path_cannot_end_early_and_drop_mode_ro(tmp_path, folder):
    (tmp_path / folder).mkdir()
    db = make_router_db(tmp_path / folder / "q.sqlite3", [router_row()])
    assert "questions" in table_columns(db)
    with closing(connect_ro(db)) as ro, pytest.raises(sqlite3.OperationalError):
        ro.execute("DELETE FROM questions")
    assert [p.name for p in tmp_path.iterdir()] == [folder]  # nothing made beside it

def test_table_columns_names_each_table_and_its_columns_in_order(tmp_path):
    db = make_router_db(tmp_path / "q.sqlite3", [])
    assert table_columns(db) == {
        "questions": [("id", "TEXT"), ("location", "TEXT"), ("identity", "TEXT"), ("snapshot", "TEXT"),
                      ("fingerprint", "TEXT"), ("status", "TEXT"), ("created", "REAL"), ("reply", "TEXT"),
                      ("result", "TEXT")],
        "messages": [("message", "TEXT"), ("question", "TEXT"), ("channel", "TEXT")],
        "presentation": [("question", "TEXT"), ("status", "TEXT")],
        "submissions": [("question", "TEXT"), ("choice", "INTEGER"), ("enter_sent", "INTEGER")]}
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
