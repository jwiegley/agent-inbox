# gateway/tests/test_said.py
# The said read (C3.7, CC-53, CC-54, C10.1): one `session output` a session, its floor, its caps, its wait and its health.
import asyncio
import dataclasses
import json
import logging
import pytest
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.said import DETAIL_FRESH_S, FLOOR_S, HERA_AT_ONCE, REMOTE_AT_ONCE, Said, SaidReader
from tests.helpers import CTX_NOW, fake_runner, make_ctx, run, until
from tests.test_reads import ANDORIA, CLIO, remote_catalog

ARES = "0a1b2c3d-1794000000"  # catalog_list.json's worker, ares-pipeline, on hera
NIX = "5e6f7a8b-1794003600"  # conductor-nix-steward's session, on hera
REPLY = {"success": True, "content": "\x1b[1m\n\n  Pushed a59751f: the ledger check now reads both archive formats.\x1b[0m\nmore\n",
         "content_version": "v1", "timestamp": "2026-11-12T21:39:12Z"}
OUT = ("session", "output")
REMOTE_OUT = ("remote", "andoria-08", "session", "output")   # a remote's call begins with `remote <name>` (`session_call`)

def test_a_session_is_read_once_in_sixty_seconds_and_then_by_its_version(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; replies = {OUT: REPLY}
    ctx.run = fake_runner(replies, calls); reader = SaidReader(ctx); ares = ctx.catalog.session(ARES)
    async def go():
        await reader.ensure([ares, ares], fresh_s=FLOOR_S); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert [argv[1:] for argv, _ in calls] == [["session", "output", "--json", ARES]]
        assert reader.get(ARES) == Said(REPLY["content"], "v1", 1794519552.0, CTX_NOW)
        ctx.clock.advance(59.5); await reader.ensure([ares], fresh_s=FLOOR_S); assert len(calls) == 1
        ctx.clock.advance(0.5); replies[OUT] = {"success": True, "unchanged": True, "content_version": "v1"}
        await reader.ensure([ares], fresh_s=FLOOR_S)
        assert calls[1][0][1:] == ["session", "output", "--json", "--if-version", "v1", ARES]
        assert reader.get(ARES) == Said(REPLY["content"], "v1", 1794519552.0, CTX_NOW + 60)   # the kept line, the new as_of
        ctx.clock.advance(10); await reader.ensure([ares], fresh_s=DETAIL_FRESH_S); assert len(calls) == 3   # the detail's 10 s
        replies[OUT] = {"success": True, "unchanged": True, "content_version": "v9"}          # another version than the one kept
        ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert reader.get(ARES).content == REPLY["content"]                                   # the cache as it was
        ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert calls[-1][0][1:] == ["session", "output", "--json", ARES]                      # and the next read whole
    run(go())

FAILED = RunResult(1, {"success": False, "error": "failed to get response"}, 0, "0" * 64, False)

@pytest.mark.parametrize("reply,kept", [
    ({"content": "x", "timestamp": ""}, Said("x", None, None, CTX_NOW)),
    ({"content": "x", "timestamp": "2026-11-12T13:39:12"}, Said("x", None, None, CTX_NOW)),           # names no zone
    ({"content": "x", "content_version": "v", "timestamp": "2026-11-12T13:39:12-08:00"}, Said("x", "v", 1794519552.0, CTX_NOW)),
    ({"content": ""}, Said(None, None, None, CTX_NOW)),                                               # it has no last response
    ({"success": True}, None), ("junk", None), (FAILED, None), (RunResult(None, None, 0, "0" * 64, True), None),
    (RunResult(1, {"content": "x", "content_version": "v"}, 0, "0" * 64, False), None)])                # an exit other than 0
def test_what_one_read_keeps(tmp_path, reply, kept):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); ctx.run = fake_runner({OUT: reply}, []); reader = SaidReader(ctx)
    run(reader.ensure([ctx.catalog.session(ARES)], fresh_s=FLOOR_S))
    assert reader.get(ARES) == kept

def test_an_unchanged_answer_never_takes_the_place_of_the_response_kept(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; reader = SaidReader(ctx); ares = ctx.catalog.session(ARES)
    replies = {OUT: {"success": True, "unchanged": True, "content_version": "v1"}}; ctx.run = fake_runner(replies, calls)
    async def read():
        ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
    async def go():
        await read(); assert reader.get(ARES) is None and reader.status_of_source() == "ok"   # with none kept, none is made
        replies[OUT] = REPLY; await read(); kept = reader.get(ARES)
        replies[OUT] = {"success": True, "unchanged": True, "content_version": "v1", "content": ""}   # it says unchanged first
        await read(); assert reader.get(ARES) == dataclasses.replace(kept, as_of=kept.as_of + 60)
        replies[OUT] = {"success": True, "unchanged": True}                                    # and one that names no version
        await read(); assert reader.get(ARES) == dataclasses.replace(kept, as_of=kept.as_of + 60, version=None)
        assert [argv[2:-1] for argv, _ in calls] == [["output", "--json"]] * 2 + [["output", "--json", "--if-version", "v1"]] * 2
    run(go())

def test_a_session_whose_host_the_catalog_does_not_name_is_not_read(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; ctx.run = fake_runner({OUT: REPLY}, calls); reader = SaidReader(ctx)
    gone = dataclasses.replace(ctx.catalog.session(ARES), host="gone", remote="gone")
    run(reader.ensure([gone], fresh_s=FLOOR_S))
    assert calls == [] and reader.get(ARES) is None and reader.in_flight() == 0

def test_a_runner_that_raises_is_a_failed_read_and_leaves_no_read_behind(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); reader = SaidReader(ctx)
    async def boom(argv, *, stdin=None, timeout, env=None):
        raise RuntimeError("boom: secret")
    ctx.run = boom
    run(reader.ensure([ctx.catalog.session(ARES)], fresh_s=FLOOR_S))
    assert reader.get(ARES) is None and reader.in_flight() == 0
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [(e["session"], e["code"]) for e in events if e["event"] == "fleet.said_read"] == [(ARES, "failed")]
    assert "boom" not in caplog.text and "runtimeerror" not in caplog.text.lower()

def test_each_read_logs_its_session_its_host_and_its_outcome_and_nothing_it_read(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path); remote_catalog(ctx); replies = {OUT: REPLY, REMOTE_OUT: FAILED}
    ctx.run = fake_runner(replies, []); reader = SaidReader(ctx); ares, remote = ctx.catalog.session(ARES), ctx.catalog.session(ANDORIA)
    async def go():
        await reader.ensure([ares, remote], fresh_s=FLOOR_S)
        ctx.clock.advance(60); replies[OUT] = {"success": True, "unchanged": True, "content_version": "v1"}
        await reader.ensure([ares], fresh_s=FLOOR_S)
    run(go())
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    reads = [{k: v for k, v in e.items() if k != "at"} for e in events if e["event"] == "fleet.said_read"]
    assert reads == [{"event": "fleet.said_read", "session": ARES, "host": "hera", "code": "read"},
                     {"event": "fleet.said_read", "session": ANDORIA, "host": "andoria-08", "code": "failed"},
                     {"event": "fleet.said_read", "session": ARES, "host": "hera", "code": "unchanged"}]
    assert "Pushed" not in caplog.text and "ledger" not in caplog.text and "failed to get response" not in caplog.text

def test_a_read_that_fails_leaves_the_cache_and_three_of_two_hera_sessions_say_unreadable(tmp_path):
    ctx = make_ctx(tmp_path); remote_catalog(ctx); replies = {OUT: REPLY, REMOTE_OUT: FAILED}; ctx.run = fake_runner(replies, [])
    reader = SaidReader(ctx); ares, nix, remote = (ctx.catalog.session(i) for i in (ARES, NIX, ANDORIA))
    async def read(*sessions):
        ctx.clock.advance(60); await reader.ensure(sessions, fresh_s=FLOOR_S)
    async def go():
        assert reader.status_of_source() == "ok"                       # before any call
        await read(ares); kept = reader.get(ARES); replies[OUT] = FAILED
        await read(ares); await read(ares); await read(ares)
        assert reader.get(ARES) == kept and reader.status_of_source() == "ok"       # three, but of one session
        await read(remote); await read(remote); await read(remote)     # each answered FAILED, by REMOTE_OUT
        assert reader.get(ANDORIA) is None and reader.status_of_source() == "ok"    # a remote's failures are not health's
        await read(nix); assert reader.status_of_source() == "unreadable"           # the last three: ares, ares, nix
        replies[OUT] = REPLY; await read(nix); assert reader.status_of_source() == "ok"
    run(go())

def test_a_remotes_failed_reads_are_none_of_the_last_three(tmp_path):
    ctx = make_ctx(tmp_path); remote_catalog(ctx); ctx.run = fake_runner({OUT: FAILED, REMOTE_OUT: FAILED}, [])
    reader = SaidReader(ctx); ares, nix, remote = (ctx.catalog.session(i) for i in (ARES, NIX, ANDORIA))
    async def go():
        await reader.ensure([ares, remote, nix], fresh_s=FLOOR_S)      # three failures of three sessions, two of them hera's
        ctx.clock.advance(60); await reader.ensure([remote], fresh_s=FLOOR_S)
        assert reader.status_of_source() == "ok"
        ctx.clock.advance(60); await reader.ensure([remote, ares], fresh_s=FLOOR_S)
        assert reader.status_of_source() == "unreadable"               # hera's third: ares, nix, ares
    run(go())

def test_a_hung_remote_costs_one_read_each_and_the_call_answers_without_it(tmp_path):    # Review Focus 3
    ctx = make_ctx(tmp_path); remote_catalog(ctx); release = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv); await release.wait()
        return RunResult(0, {"content": "late", "content_version": "v"}, 1, "0" * 64, False)
    ctx.run = hung; reader = SaidReader(ctx)
    six = [dataclasses.replace(ctx.catalog.session(ANDORIA), id=f"{n:08x}-1794000000") for n in range(6)]
    async def go():
        await reader.ensure([*six, ctx.catalog.session(CLIO)], fresh_s=FLOOR_S, wait_s=0.01)   # returns though no read ended
        assert len(calls) == REMOTE_AT_ONCE == reader.in_flight() and all(reader.get(s.id) is None for s in six)
        assert not any(CLIO in argv for argv in calls)                                          # clio's listing failed: not read
        assert all(argv[1:3] == ["remote", "andoria-08"] for argv in calls)
        await reader.ensure(six, fresh_s=FLOOR_S, wait_s=0.01); assert len(calls) == 4          # none twice, none past the cap
        release.set(); await until(lambda: reader.in_flight() == 0, timeout=60)
        assert reader.get(six[0].id).content == "late"                                          # it finished into the cache
        await reader.ensure(six, fresh_s=FLOOR_S, wait_s=0.01); assert len(calls) == 6          # the two the cap held back
        await reader.aclose()
    run(go())

def test_at_most_eight_reads_of_heras_sessions_run_at_once(tmp_path):
    ctx = make_ctx(tmp_path); remote_catalog(ctx); never = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv); await never.wait()
    ctx.run = hung; reader = SaidReader(ctx)
    nine = [dataclasses.replace(ctx.catalog.session(ARES), id=f"{n:08x}-1794000000") for n in range(9)]
    async def go():
        await reader.ensure(nine, fresh_s=FLOOR_S, wait_s=0.01)
        assert len(calls) == HERA_AT_ONCE == reader.in_flight() and all(reader.get(s.id) is None for s in nine)
        assert all(argv[1:3] == ["session", "output"] for argv in calls)                        # none through a remote
        await reader.ensure([*nine, ctx.catalog.session(ANDORIA)], fresh_s=FLOOR_S, wait_s=0.01)
        assert len(calls) == 9 == reader.in_flight() and ANDORIA in calls[-1]                   # hera's cap holds no remote's read back
        ctx.clock.advance(60); await reader.ensure([ctx.catalog.session(ANDORIA)], fresh_s=FLOOR_S, wait_s=0.01)
        assert len(calls) == 9                                    # under its cap and past its floor, but its read still runs
        await reader.aclose(); assert reader.in_flight() == 0                                   # cancelled, none having ended
        assert all(reader.get(s.id) is None for s in nine) and reader.status_of_source() == "ok"   # and a cancelled read is no outcome
    run(go())
