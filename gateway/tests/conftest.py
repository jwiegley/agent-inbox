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
