"""Fixtures the test modules share. Each is added by the task that first needs it and reused, never redefined."""
import collections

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


@pytest.fixture
def no_waits(monkeypatch):
    """An answer typed into a pane waits for nothing (`executors.native.SETTLE_S`, `CONFIRM_EVERY_S`): for the test
    that names this, or for every test of a module that says `pytestmark = pytest.mark.usefixtures("no_waits")`. A
    module whose waits are others defines its own fixture of this name."""
    from agent_inbox.executors import native
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


@pytest.fixture(autouse=True)
def quick_commits(request, monkeypatch):
    """A store that a test opens waits for no flush of the whole drive (`store.FULL_FSYNC`, false for the test):
    the full sync that the gateway ships with is 11 ms a commit against 0.1 ms, 62% of this suite's clock when it
    was measured (2026-12-04), and the one drive is every other suite's too. Every test but those of
    `tests/test_store.py`, which opens its stores as shipped and holds the two pragmas to that. A store opened by
    a process that a test starts is as shipped as well: the constant is this process's alone."""
    if request.module.__name__.rpartition(".")[2] == "test_store":
        return
    from agent_inbox import store
    monkeypatch.setattr(store, "FULL_FSYNC", False)


@pytest.fixture(autouse=True)
def settled_at_once(request, monkeypatch):
    """The waits that settle whose row a box is before anything of it is shown (J91; `piasks.SETTLE_LOCAL_S`,
    `SETTLE_REMOTE_S`, `SETTLE_PASS_S`) are none in every test but those of a module that says `WAITS = True`, as
    `tests/test_one_row.py`, whose subject they are: every other test is of the rules once that is known, and
    registers what it gives the engine at its first tick, as before."""
    if getattr(request.module, "WAITS", False):
        return
    from agent_inbox import piasks
    for bound in ("SETTLE_LOCAL_S", "SETTLE_REMOTE_S", "SETTLE_PASS_S"):
        monkeypatch.setattr(piasks, bound, 0.0)


@pytest.fixture(autouse=True)
def no_commands_counted(monkeypatch):
    """No command of another test is in the runner's count of the hour (`readers.run._ran`): the first command after
    the hour turns would else log that count (`run.hour`) in whichever test runs then."""
    from agent_inbox.readers import run
    monkeypatch.setattr(run, "_ran", collections.Counter())
