"""`helpers.make_ctx`: a context freed in another thread than the one that opened its store."""
import gc
import sqlite3
import threading

import pytest

from tests.helpers import make_ctx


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
