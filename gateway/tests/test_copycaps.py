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
import pytest
from agent_inbox.engine import Engine
from agent_inbox.readers.run import RunResult
from tests.fakes import FakeSources

def test_parse_fails_closed():
    # amended for Task 1 of the handover plan: C8.9's object has six keys, `handover` the last
    assert parse({"r1": True, "r2": True, "r6": True, "r8": True, "no_then_chat": True, "handover": False}) == (
        Capabilities(True, True, True, True, True))
    for bad in (None, [], {"r1": True},
                {"r1": 1, "r2": True, "r6": True, "r8": True, "no_then_chat": False, "handover": False},
                {"r1": True, "r2": True, "r6": True, "r8": True, "no_then_chat": True, "handover": False, "r9": True},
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
        "r1": True, "r2": True, "r6": True, "r8": False, "no_then_chat": False, "handover": False}

def test_no_copy_carries_none(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = 'router_copy'")
    assert of(ctx.db) == NONE
    assert CopyGuard(ctx.db, ctx.cfg, ctx.switches).status() == NO_COPY
    assert NO_COPY["capabilities"] == {"r1": False, "r2": False, "r6": False, "r8": False, "no_then_chat": False,
                                       "handover": False}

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
    assert json.loads(meta_get(ctx.db, COPY_KEY)) == {**before, "capabilities": {
        "r1": True, "r2": True, "r6": True, "r8": True, "no_then_chat": False, "handover": False}}

def test_a_refresh_that_cannot_read_records_none_and_is_made_again(tmp_path, monkeypatch):
    # C8.9: a copy whose capabilities cannot be read carries none, and the engine reads them again, a minute apart,
    # until one read succeeds; then no more
    ctx = make_ctx(tmp_path)
    vendored(ctx)
    reads, answers = [], [None, None, Capabilities(True, True, True, True, True)]
    def read(cfg, copy_dir):
        reads.append(copy_dir)
        return answers[len(reads) - 1]
    monkeypatch.setattr(copycaps, "read", read)
    assert run(copycaps.refresh(ctx)) == NONE and of(ctx.db) == NONE and copycaps.unread(ctx.db) is True
    engine = Engine(ctx, FakeSources(now=CTX_NOW))
    run(engine.tick())  # the engine's first tick reads again at once: it failed again
    assert (len(reads), of(ctx.db), copycaps.unread(ctx.db)) == (2, NONE, True)
    ctx.clock.advance(55)
    run(engine.tick())
    assert len(reads) == 2  # not within a minute of the last attempt
    ctx.clock.advance(5)
    run(engine.tick())
    assert (len(reads), of(ctx.db), copycaps.unread(ctx.db)) == (3, Capabilities(True, True, True, True, True), False)
    assert "capabilities_unread" not in json.loads(meta_get(ctx.db, COPY_KEY))
    ctx.clock.advance(600)
    run(engine.tick())
    assert len(reads) == 3  # read once for the approved commit

def test_a_read_that_finds_no_marker_is_a_reading_and_is_not_made_again(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    vendored(ctx)
    reads = []
    monkeypatch.setattr(copycaps, "read", lambda cfg, copy_dir: reads.append(copy_dir) or NONE)
    assert run(copycaps.refresh(ctx)) == NONE and copycaps.unread(ctx.db) is False
    engine = Engine(ctx, FakeSources(now=CTX_NOW))
    run(engine.tick())
    ctx.clock.advance(120)
    run(engine.tick())
    assert len(reads) == 1 and of(ctx.db) == NONE

def test_a_start_whose_read_fails_loses_the_capabilities_only_until_the_engine_reads_them(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    vendored(ctx)
    set_capabilities(ctx, Capabilities(True, True, True, True, True))
    answers = [None, Capabilities(True, True, True, True, True)]
    monkeypatch.setattr(copycaps, "read", lambda cfg, copy_dir: answers.pop(0))
    run(startup(ctx))
    assert of(ctx.db) == NONE  # fails closed while they cannot be read
    run(Engine(ctx, FakeSources(now=CTX_NOW)).tick())
    assert of(ctx.db) == Capabilities(True, True, True, True, True)

def test_an_approval_whose_read_fails_is_recorded_unread_and_the_engine_reads_it(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    info = CopyInfo(OTHER_COPY, ctx.cfg.router_copy_dir / OTHER_COPY, {name: "0" * 64 for name in COPY_FILES})
    monkeypatch.setattr(routercopy, "_checked_copy", lambda cfg, approved, commit, by, *, listed_only: (
        info, True, None))  # the launcher failed at the approval
    routercopy.approve(ctx.db, ctx.cfg, OTHER_COPY, "terminal", CTX_NOW, listed_only=False)
    assert of(ctx.db) == NONE and copycaps.unread(ctx.db) is True
    (info.dir / "director").mkdir(parents=True)
    for name in COPY_FILES:
        (info.dir / "director" / name).write_bytes(b"")
    monkeypatch.setattr(routercopy, "verify", lambda copy: True)
    monkeypatch.setattr(copycaps, "read", lambda cfg, copy_dir: Capabilities(True, True, True, False))
    run(Engine(ctx, FakeSources(now=CTX_NOW)).tick())
    assert of(ctx.db) == Capabilities(True, True, True, False) and copycaps.unread(ctx.db) is False

def test_the_engine_makes_no_read_in_development_while_the_fleets_tmux_directory_is_absent(tmp_path, monkeypatch):
    # the launcher runs nothing then, and would log `launch.no_tmux_dir` at each attempt
    ctx = make_ctx(tmp_path, "dev")
    vendored(ctx)
    reads = []
    monkeypatch.setattr(copycaps, "read", lambda cfg, copy_dir: reads.append(copy_dir))
    with txn(ctx.db):
        meta_set(ctx.db, COPY_KEY, json.dumps({**json.loads(meta_get(ctx.db, COPY_KEY)), "capabilities_unread": True}))
    engine = Engine(ctx, FakeSources(now=CTX_NOW))
    run(engine.tick())
    assert reads == [] and not ctx.cfg.tmux_tmpdir.is_dir()
    ctx.cfg.tmux_tmpdir.mkdir(parents=True)  # the fleet comes up: read at the next tick
    run(engine.tick())
    assert len(reads) == 1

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
    assert copycaps.read(cfg, copy) is None  # no interpreter: the launcher could not be started
    (conductor / "venv" / "bin").mkdir(parents=True)
    (conductor / "venv" / "bin" / "python3").symlink_to(sys.executable)
    assert copycaps.read(cfg, copy) == Capabilities(True, True, True, False)
    (copy / "director" / "direct_threads.py").write_text("raise ImportError('broken')\n")
    assert copycaps.read(cfg, copy) is None  # the launcher failed

@pytest.mark.parametrize("printed", [None, [], "r1", {"r1": True}, {"r1": 1, "r2": True, "r6": True, "r8": True,
                                                                      "no_then_chat": False, "handover": False}])
def test_a_launcher_that_exits_0_with_anything_but_c8_9s_object_is_a_failed_read_and_is_logged(tmp_path, monkeypatch,
                                                                                               caplog, printed):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    async def launcher(cfg, copy_dir, sub, payload, timeout, run):
        return RunResult(0, printed, 2, "0" * 64, False)
    monkeypatch.setattr(copycaps, "call_launcher", launcher)
    assert copycaps.read(ctx.cfg, tmp_path) is None
    assert [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"] == [
        "copycaps.unread"]

def test_a_read_that_keeps_failing_is_logged_once_and_again_when_its_failure_changes(tmp_path, monkeypatch, caplog):
    # the engine reads an unread record again once a minute: a launcher that keeps failing says so once in the
    # process, and again only when it fails otherwise, or fails again after a read that succeeded
    caplog.set_level("INFO", logger="agent_inbox")
    monkeypatch.setattr(copycaps, "_UNREAD_LOGGED", None)
    ctx = make_ctx(tmp_path)
    exited, timed_out = RunResult(1, None, 0, "0" * 64, False), RunResult(None, None, 0, "0" * 64, True)
    read = RunResult(0, NONE.as_json(), 2, "0" * 64, False)
    results = [exited] * 3 + [read] + [exited] * 2 + [timed_out] * 2 + [OSError("no interpreter")] * 2 + [
        RunResult(0, [], 2, "0" * 64, False), RunResult(0, [], 2, "0" * 64, False)]
    async def launcher(cfg, copy_dir, sub, payload, timeout, run):
        result = results.pop(0)
        if isinstance(result, Exception):
            raise result
        return result
    monkeypatch.setattr(copycaps, "call_launcher", launcher)
    def said():
        lines = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
        assert {line["event"] for line in lines} == {"copycaps.unread"}
        return [{key: value for key, value in line.items() if key not in ("at", "event")} for line in lines]
    got = [copycaps.read(ctx.cfg, tmp_path) for _ in range(11)]
    assert got == [None] * 3 + [NONE] + [None] * 7
    assert said() == [{"code": 1, "timed_out": False}, {"code": 1, "timed_out": False},  # again after the read
                      {"code": None, "timed_out": True}, {"error": "oserror"}, {"code": 0, "shape": "list"}]
    assert copycaps.read(ctx.cfg, tmp_path / "another") is None and results == []
    assert said()[5:] == [{"code": 0, "shape": "list"}]  # another copy's failure is its own

def test_a_launcher_that_prints_six_false_markers_is_a_reading(tmp_path, monkeypatch, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    async def launcher(cfg, copy_dir, sub, payload, timeout, run):
        return RunResult(0, NONE.as_json(), 2, "0" * 64, False)
    monkeypatch.setattr(copycaps, "call_launcher", launcher)
    assert copycaps.read(ctx.cfg, tmp_path) == NONE and not caplog.records


# Phase 2D, Task 1: C8.9's markers, pinned on every surface that reports them (the coordinator's ruling 1). Amended
# for Task 1 of the handover plan: six markers, `handover` the last, and a record of five keys carries none.

import re
from pathlib import Path

import launcher
from tests.helpers import contract_blocks, contract_section

def test_every_surface_reports_c8_9s_six_markers_and_no_other():
    c89 = contract_section("8.9")  # the text of the contracts' section, by its number
    named = re.findall(r"^- `([a-z0-9_]+)`: ", c89, flags=re.M)
    assert named == ["r1", "r2", "r6", "r8", "no_then_chat", "handover"]
    assert list(NONE.as_json()) == named                                    # the record and the health snapshot (C10.1)
    assert list(json.loads(contract_blocks("10.1")[0])["router_copy"]["capabilities"]) == named
    assert '{"r1", "r2", "r6", "r8", "no_then_chat", "handover"}' in Path(launcher.__file__).read_text()  # its own word

def test_a_record_kept_before_handover_was_a_marker_carries_none():
    five = {"r1": True, "r2": True, "r6": True, "r8": True, "no_then_chat": True}
    assert parse(five) == NONE                                              # until the next start reads the copy again
    assert parse({**five, "handover": True}) == Capabilities(True, True, True, True, True, True)
    assert parse({**five, "handover": 1}) == NONE and parse({**five, "handover": True, "r9": True}) == NONE
