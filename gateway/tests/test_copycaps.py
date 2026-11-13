# gateway/tests/test_copycaps.py
import json, sys
from contextlib import closing
from agent_inbox import copycaps, routercopy
from agent_inbox.config import load_config
from agent_inbox.copycaps import NONE, Capabilities, of, parse
from agent_inbox.routercopy import COPY_FILES, COPY_KEY, NO_COPY, CopyGuard, CopyInfo
from agent_inbox.server import startup
from agent_inbox.store import meta_get, meta_set, open_store, txn
from tests.helpers import APPROVED_COPY, CTX_NOW, make_ctx, run, set_capabilities

def test_parse_fails_closed():
    assert parse({"r1": True, "r2": True, "r6": True, "r8": True, "no_then_chat": True}) == Capabilities(
        True, True, True, True, True)
    for bad in (None, [], {"r1": True}, {"r1": 1, "r2": True, "r6": True, "r8": True, "no_then_chat": False},
                {"r1": True, "r2": True, "r6": True, "r8": True, "no_then_chat": True, "r9": True},
                # amended for Task 8's ruling: a record of the four markers, kept before No, then chat had its own,
                # carries none until the next start reads the copy again
                {"r1": True, "r2": True, "r6": True, "r8": True}):
        assert parse(bad) == NONE

OTHER_COPY = "89abcdef" * 5  # a commit of C0.5's form, not make_ctx's APPROVED_COPY

def test_approval_keeps_the_copys_capabilities_and_status_shows_them(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    monkeypatch.setattr(copycaps, "read", lambda cfg, d: Capabilities(True, True, True, False))
    info = CopyInfo(OTHER_COPY, ctx.cfg.router_copy_dir / OTHER_COPY, {name: "0" * 64 for name in COPY_FILES})
    monkeypatch.setattr(routercopy, "_checked_copy", lambda cfg, approved, commit, by, *, listed_only: (
        info, True, copycaps.read(cfg, info.dir)))
    routercopy.approve(ctx.db, ctx.cfg, OTHER_COPY, "terminal", CTX_NOW, listed_only=False)
    assert of(ctx.db) == Capabilities(True, True, True, False)
    assert CopyGuard(ctx.db, ctx.cfg, ctx.switches).status()["capabilities"] == {
        "r1": True, "r2": True, "r6": True, "r8": False, "no_then_chat": False}

def test_no_copy_carries_none(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = 'router_copy'")
    assert of(ctx.db) == NONE
    assert CopyGuard(ctx.db, ctx.cfg, ctx.switches).status() == NO_COPY
    assert NO_COPY["capabilities"] == {"r1": False, "r2": False, "r6": False, "r8": False, "no_then_chat": False}

def test_an_unreadable_record_carries_none(tmp_path):
    ctx = make_ctx(tmp_path)
    record = json.loads(meta_get(ctx.db, COPY_KEY))
    with txn(ctx.db):
        meta_set(ctx.db, COPY_KEY, json.dumps({**record, "capabilities": "x"}))
    assert of(ctx.db) == NONE
    with txn(ctx.db):
        meta_set(ctx.db, COPY_KEY, "not JSON")
    assert of(ctx.db) == NONE

def test_make_ctx_serves_the_slice_1_copys_markers(tmp_path):
    ctx = make_ctx(tmp_path)
    assert of(ctx.db) == Capabilities(True, True, False, False)
    set_capabilities(ctx, Capabilities(True, True, True, True))
    assert of(ctx.db) == Capabilities(True, True, True, True)
    assert json.loads(meta_get(ctx.db, COPY_KEY))["commit"] == APPROVED_COPY


# The approved copy re-read at each start (C8.9). make_ctx records APPROVED_COPY's six files as empty ones, which a
# copy must hold, matching, before anything of it is run.

def vendored(ctx):
    """APPROVED_COPY's six files written under the router copies' directory, each empty, as make_ctx's record says."""
    director = ctx.cfg.router_copy_dir / APPROVED_COPY / "director"
    director.mkdir(parents=True)
    for name in COPY_FILES:
        (director / name).write_bytes(b"")
    return director

def test_start_refreshes_the_capabilities_of_the_approved_commit(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    vendored(ctx)
    copies = []
    def read(cfg, copy_dir):
        copies.append(copy_dir)
        return Capabilities(True, True, True, True)
    monkeypatch.setattr(copycaps, "read", read)
    before = json.loads(meta_get(ctx.db, COPY_KEY))
    run(startup(ctx))
    assert copies == [ctx.cfg.router_copy_dir / APPROVED_COPY]
    assert json.loads(meta_get(ctx.db, COPY_KEY)) == {**before, "capabilities": {"r1": True, "r2": True, "r6": True,
                                                                                 "r8": True, "no_then_chat": False}}

def test_a_refresh_that_cannot_read_records_none(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    vendored(ctx)
    monkeypatch.setattr(copycaps, "read", lambda cfg, copy_dir: NONE)
    assert run(copycaps.refresh(ctx)) == NONE and of(ctx.db) == NONE

def test_a_refresh_never_runs_a_copy_whose_files_differ(tmp_path, monkeypatch):
    # as CopyGuard.check_stores never runs one: make_ctx's copy is not vendored at all, and here one file is edited
    ctx = make_ctx(tmp_path)
    def read(cfg, copy_dir):
        raise AssertionError("a copy that does not verify was run")
    monkeypatch.setattr(copycaps, "read", read)
    assert run(copycaps.refresh(ctx)) == NONE and of(ctx.db) == NONE
    set_capabilities(ctx, Capabilities(True, True, False, False))
    (vendored(ctx) / "discord_qna.py").write_text("edited\n")
    assert run(copycaps.refresh(ctx)) == NONE and of(ctx.db) == NONE

def test_a_refresh_with_no_copy_writes_nothing(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = 'router_copy'")
    monkeypatch.setattr(copycaps, "read", lambda cfg, copy_dir: Capabilities(True, True, True, True))
    assert run(copycaps.refresh(ctx)) == NONE and meta_get(ctx.db, COPY_KEY) is None

def test_a_refresh_leaves_alone_a_copy_approved_while_it_read(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    vendored(ctx)
    other = {"commit": OTHER_COPY, "sha256": {name: "0" * 64 for name in COPY_FILES}, "approved_at": "x",
             "approved_by": "terminal", "audit_seq": 1, "capabilities": NONE.as_json()}
    def read(cfg, copy_dir):  # John approves another commit at the terminal meanwhile, by a connection of its own
        with closing(open_store(cfg.store_path)) as terminal, txn(terminal):
            meta_set(terminal, COPY_KEY, json.dumps(other))
        return Capabilities(True, True, True, True)
    monkeypatch.setattr(copycaps, "read", read)
    run(copycaps.refresh(ctx))
    assert json.loads(meta_get(ctx.db, COPY_KEY)) == other


# read: the launcher's `capabilities` from the copy, under the conductor venv's interpreter.

def test_read_runs_the_launcher_on_the_copy_and_fails_closed(tmp_path):
    conductor = tmp_path / "conductor"
    (tmp_path / "gateway.toml").write_text(f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nconductor_dir = "{conductor}"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    copy = tmp_path / "router" / "abc"
    (copy / "director").mkdir(parents=True)
    stubs = {"monitor_sessions.py": "", "direct_threads.py": "def submit_main(): pass\n",
             "discord_qna.py": "APP_OPS = ('answer', 'text', 'chat')\ndef app_main(): pass\n"}
    for name, text in stubs.items():
        (copy / "director" / name).write_text(text)
    assert copycaps.read(cfg, copy) == NONE  # no interpreter: the launcher could not be started
    (conductor / "venv" / "bin").mkdir(parents=True)
    (conductor / "venv" / "bin" / "python3").symlink_to(sys.executable)
    assert copycaps.read(cfg, copy) == Capabilities(True, True, True, False)
    (copy / "director" / "direct_threads.py").write_text("raise ImportError('broken')\n")
    assert copycaps.read(cfg, copy) == NONE  # the launcher failed
