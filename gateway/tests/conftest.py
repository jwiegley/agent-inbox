"""Fixtures the test modules share. Each is added by the task that first needs it and reused, never redefined."""
import pytest

from agent_inbox.store import open_store


@pytest.fixture
def store(tmp_path):
    """The store at `tmp_path / "inbox.sqlite3"`, the path `cfg.store_path` names when the state directory is
    `tmp_path`, open for the test and closed when it ends, pass or fail. A connection a test leaves open is closed
    by the garbage collector at no fixed time, and its ResourceWarning, under `-W error`, fails whichever test is
    running then."""
    db = open_store(tmp_path / "inbox.sqlite3")
    yield db
    db.close()


@pytest.fixture
def stores_closed(request, monkeypatch):
    """Close every store that a test of the requesting module opens through that module's `open_store` once the test
    ends, pass or fail: a connection that the garbage collector closes at no fixed time fails whichever test runs then
    under `-W error`. The tests call `open_store` as written; for each test, the module's name is bound to a wrapper
    that keeps what the real one returns (`request.module`), so that a module takes it whole with
    `pytestmark = pytest.mark.usefixtures("stores_closed")`."""
    opened = []
    real = request.module.open_store

    def open_and_keep(path, *names):  # and the environment an opener names (M29 of the whole-branch review)
        db = real(path, *names)
        opened.append(db)
        return db

    monkeypatch.setattr(request.module, "open_store", open_and_keep)
    yield
    for db in opened:
        db.close()
