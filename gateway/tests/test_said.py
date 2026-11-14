# gateway/tests/test_said.py
# The said read (C3.7, CC-53, CC-54, C10.1): one `session output` a session, its floor, its caps and its queue behind
# them, its wait and its health; and the one reader of `session output` that it shares with the engine (`sources`).
import asyncio
import dataclasses
import json
import logging
import pytest
from agent_inbox.readers import said as said_module
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.said import (DETAIL_FRESH_S, FLOOR_S, HERA_AT_ONCE, REMOTE_AT_ONCE, RESPONSE_MOST, Said,
                                      SaidReader)
from agent_inbox.sources import VERSION, Output, read_output
from tests.fakes import FIXTURES
from tests.helpers import CTX_NOW, fake_runner, make_ctx, run, until
from tests.test_engine_register import live
from tests.test_reads import ANDORIA, CLIO, remote_catalog

ARES = "0a1b2c3d-1794000000"  # catalog_list.json's worker, ares-pipeline, on hera
NIX = "5e6f7a8b-1794003600"  # conductor-nix-steward's session, on hera
LINE = "Pushed a59751f: the ledger check now reads both archive formats."
REPLY = {"success": True, "content": f"\x1b[1m\n\n  {LINE}\x1b[0m\nmore\n",
         "content_version": "v1", "timestamp": "2026-11-12T21:39:12Z"}
TEXT = f"\n\n  {LINE}\nmore\n"  # REPLY's content as it is kept and served: no escape sequences
OUT = ("session", "output")
REMOTE_OUT = ("remote", "andoria-08", "session", "output")   # a remote's call begins with `remote <name>` (`session_call`)
TOKEN = "ghp_" + "A1b2C3d4" * 5  # a GitHub token's shape, which the sanitizer masks as `ghp_⟨masked 44⟩C3d4`

def kept(said, text, version=None, at=None, as_of=CTX_NOW, truncated=False):
    return Said(said, text, truncated, version, at, as_of)

def fleet_of(ctx, hera=0, andoria=0, clio=False):
    """Make the context's catalog one that lists `hera` sessions on hera and `andoria` on andoria-08, and with `clio`
    one on clio, whose last listing failed; the sessions of hera and those of andoria-08, each in its order."""
    row = json.loads((FIXTURES / "catalog_list.json").read_text())[0]
    rows = lambda first, n: [{**row, "id": f"{first + i:08x}-1794000000"} for i in range(n)]
    replies = {("list",): rows(0x1000, hera), ("remote", "list"): [{"name": "andoria-08"}, {"name": "clio"}][:2 if clio else 1],
               ("remote", "sessions", "andoria-08"): {"sessions": rows(0x2000, andoria), "errors": []},
               ("remote", "sessions", "clio"): {"sessions": [{**row, "id": CLIO}], "errors": []}}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    run(catalog.refresh_local()); run(catalog.refresh_remotes())
    replies[("remote", "sessions", "clio")] = {"sessions": [], "errors": [{"name": "clio", "error": "ssh: timed out"}]}
    run(catalog.refresh_remotes())
    ctx.catalog = catalog
    return ([catalog.session(r["id"]) for r in rows(0x1000, hera)], [catalog.session(r["id"]) for r in rows(0x2000, andoria)])

# The one reader of `session output` (the ruling on Task 7): `sources.read_output`, for the engine and the said read.

@pytest.mark.parametrize("known,answer,reads", [
    (None, REPLY, Output("read", REPLY["content"], "v1", 1794519552.0)),
    ("v1", REPLY, Output("read", REPLY["content"], "v1", 1794519552.0)),
    (None, {"content": "x", "timestamp": ""}, Output("read", "x", None, None)),
    (None, {"content": "x", "timestamp": "2026-11-12T13:39:12"}, Output("read", "x", None, None)),       # names no zone
    (None, {"content": "x", "content_version": "v", "timestamp": "2026-11-12T13:39:12-08:00"}, Output("read", "x", "v", 1794519552.0)),
    (None, {"content": ""}, Output("read", "", None, None)),                                              # it has no last response
    ("v1", {"unchanged": True, "content_version": "v1"}, Output("unchanged", None, "v1", None)),
    ("v1", {"unchanged": True, "content_version": "v1", "content": "x"}, Output("unchanged", None, "v1", None)),   # it says unchanged first
    ("v1", {"unchanged": True, "content_version": "v9"}, Output("unconfirmed")),                         # another version than the one kept
    ("v1", {"unchanged": True}, Output("unconfirmed")), (None, {"unchanged": True, "content_version": "v1"}, Output("unconfirmed")),
    (None, {"unchanged": True}, Output("unconfirmed")),
    ("v1", {"unchanged": "true", "content_version": "v1"}, Output("failed")),
    (None, {"success": True}, Output("failed")), (None, "junk", Output("failed")), (None, {"content": 7}, Output("failed")),
    (None, RunResult(1, {"success": False, "error": "failed to get response"}, 0, "0" * 64, False), Output("failed")),
    (None, RunResult(None, None, 0, "0" * 64, True), Output("failed")),
    ("v1", RunResult(1, {"content": "x", "content_version": "v"}, 0, "0" * 64, False), Output("failed"))])   # an exit other than 0
def test_one_answer_of_session_output_reads_as_one_of_four(tmp_path, known, answer, reads):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; ares = ctx.catalog.session(ARES)
    got = run(read_output(ctx.cfg, fake_runner({OUT: answer}, calls), ares, known))
    assert got == reads
    assert calls[0][0][1:] == ["session", "output", "--json", *(["--if-version", known] if known else []), ARES]

def test_a_remotes_session_output_is_asked_through_its_remote(tmp_path):
    ctx = make_ctx(tmp_path); remote_catalog(ctx); calls = []
    got = run(read_output(ctx.cfg, fake_runner({REMOTE_OUT: REPLY}, calls), ctx.catalog.session(ANDORIA), "v0"))
    assert got.outcome == "read"
    assert calls[0][0][1:] == ["remote", "andoria-08", "session", "output", "--json", "--if-version", "v0", ANDORIA]

AGENT_DECKS = "v1-0a1b2c3d4e5f6071-482133-1794519552123456789"  # agent-deck's own form: `v1-<path hash>-<size>-<mtime ns>`
OUT_OF_FORM = ["v\x00x", "-rf", "--json", "a b", "v1\n", "é", "x" * 129, "", 7, None, ["v1"]]

@pytest.mark.parametrize("version", [AGENT_DECKS, "0123456789abcdef", "v1", "x" * 128])
def test_a_content_version_in_agent_decks_form_is_kept_and_sent_back(tmp_path, version):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; ares = ctx.catalog.session(ARES)
    ctx.run = fake_runner({OUT: {"content": "x", "content_version": version}}, calls); reader = SaidReader(ctx)
    async def go():
        await reader.ensure([ares], fresh_s=FLOOR_S); ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
    run(go())
    assert VERSION.fullmatch(version) and reader.get(ARES).version == version
    assert calls[1][0][1:] == ["session", "output", "--json", "--if-version", version, ARES]

@pytest.mark.parametrize("version", OUT_OF_FORM)
def test_a_content_version_out_of_agent_decks_form_is_neither_kept_nor_sent_back(tmp_path, version):
    # The said read's and the engine's: the response is read, with no version, so the next read is a whole one.
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; ares = ctx.catalog.session(ARES)
    answer = {"content": "x", "content_version": version}
    ctx.run = fake_runner({OUT: answer}, calls); reader = SaidReader(ctx)
    async def go():
        await reader.ensure([ares], fresh_s=FLOOR_S); ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert reader.get(ARES) == kept("x", "x", None, None, CTX_NOW + 60)
    run(go())
    assert [argv[1:] for argv, _ in calls] == [["session", "output", "--json", ARES]] * 2
    seen = []
    cfg, src = live(tmp_path / "engine", fake_runner({OUT: answer}, seen))
    assert [run(src.last_response(ares)) for _ in range(2)] == ["x", "x"]
    assert [argv[1:] for argv, _ in seen] == [["session", "output", "--json", ARES]] * 2
    got = run(read_output(cfg, fake_runner({OUT: REPLY}, seen), ares, version if isinstance(version, str) else None))
    assert got.outcome == "read" and seen[-1][0][1:] == ["session", "output", "--json", ARES]   # nor is one handed in sent

# What the said read keeps of it.

def test_a_session_is_read_once_in_sixty_seconds_and_then_by_its_version(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; replies = {OUT: REPLY}
    ctx.run = fake_runner(replies, calls); reader = SaidReader(ctx); ares = ctx.catalog.session(ARES)
    async def go():
        await reader.ensure([ares, ares], fresh_s=FLOOR_S); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert [argv[1:] for argv, _ in calls] == [["session", "output", "--json", ARES]]
        assert reader.get(ARES) == kept(LINE, TEXT, "v1", 1794519552.0)
        ctx.clock.advance(59.5); await reader.ensure([ares], fresh_s=FLOOR_S); assert len(calls) == 1
        ctx.clock.advance(0.5); replies[OUT] = {"success": True, "unchanged": True, "content_version": "v1"}
        await reader.ensure([ares], fresh_s=FLOOR_S)
        assert calls[1][0][1:] == ["session", "output", "--json", "--if-version", "v1", ARES]
        assert reader.get(ARES) == kept(LINE, TEXT, "v1", 1794519552.0, CTX_NOW + 60)        # the kept line, the new as_of
        ctx.clock.advance(10); await reader.ensure([ares], fresh_s=DETAIL_FRESH_S); assert len(calls) == 3   # the detail's 10 s
    run(go())

def test_an_unchanged_answer_of_another_version_drops_the_response_kept_as_the_engines_reader_does(tmp_path):
    # The ruling on Task 7: the case in which the two readers differed follows `sources` (the ruling on Task 25 there).
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; replies = {OUT: REPLY}
    ctx.run = fake_runner(replies, calls); reader = SaidReader(ctx); ares = ctx.catalog.session(ARES)
    async def read():
        ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
    async def go():
        await read(); assert reader.get(ARES).said == LINE
        replies[OUT] = {"success": True, "unchanged": True, "content_version": "v9"}          # another version than the one kept
        await read(); assert reader.get(ARES) is None and reader.status_of_source() == "ok"   # dropped; and no failed read
        replies[OUT] = REPLY; await read(); assert reader.get(ARES).said == LINE
        replies[OUT] = {"success": True, "unchanged": True}                                    # and one that names no version
        await read(); assert reader.get(ARES) is None
        await read()
        assert [argv[2:-1] for argv, _ in calls] == [["output", "--json"], ["output", "--json", "--if-version", "v1"],
                                                     ["output", "--json"], ["output", "--json", "--if-version", "v1"],
                                                     ["output", "--json"]]                     # each next read whole
    run(go())

FAILED = RunResult(1, {"success": False, "error": "failed to get response"}, 0, "0" * 64, False)

@pytest.mark.parametrize("reply,entry", [
    ({"content": "x", "timestamp": ""}, kept("x", "x")),
    ({"content": "x", "timestamp": "2026-11-12T13:39:12"}, kept("x", "x")),                          # names no zone
    ({"content": "x", "content_version": "v", "timestamp": "2026-11-12T13:39:12-08:00"}, kept("x", "x", "v", 1794519552.0)),
    ({"content": ""}, kept(None, None)),                                                             # it has no last response
    ({"content": "\x1b[0m\n \n"}, kept(None, "\n \n")),                                              # no line of it holds more
    ({"content": "Pins " + TOKEN + "\r\nmore\u202e\n"}, kept("Pins ghp_⟨masked 44⟩C3d4", "Pins ghp_⟨masked 44⟩C3d4\nmore\n")),
    ({"content": "line\n" * 13107 + "tail" * 100}, kept("line", "line\n" * 13107, truncated=True)),  # 65,535 bytes of lines, then more
    ({"content": "é" * 40000}, kept("é" * 199 + "…", "é" * 32768, truncated=True)),
    ({"success": True}, None), ("junk", None), (FAILED, None), (RunResult(None, None, 0, "0" * 64, True), None),
    (RunResult(1, {"content": "x", "content_version": "v"}, 0, "0" * 64, False), None)])                # an exit other than 0
def test_what_one_read_keeps_is_what_is_served_sanitized_and_cut(tmp_path, reply, entry):     # CC-24; §12.2 item 2
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); ctx.run = fake_runner({OUT: reply}, []); reader = SaidReader(ctx)
    run(reader.ensure([ctx.catalog.session(ARES)], fresh_s=FLOOR_S))
    assert reader.get(ARES) == entry and RESPONSE_MOST == 65536
    assert entry is None or entry.text is None or len(entry.text.encode()) <= RESPONSE_MOST

def test_a_response_is_sanitized_once_a_read_and_never_at_a_serve_and_nothing_of_it_is_kept_beside_what_is_served(tmp_path, monkeypatch):
    made = []; make = said_module.kept_of
    monkeypatch.setattr(said_module, "kept_of", lambda content: made.append(len(content)) or make(content))
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); ares = ctx.catalog.session(ARES)
    long = "Pins " + TOKEN + "\n" + "word " * 200_000                     # a megabyte, a token in its first line
    replies = {OUT: {"content": long, "content_version": "v1"}}; ctx.run = fake_runner(replies, []); reader = SaidReader(ctx)
    async def go():
        await reader.ensure([ares], fresh_s=FLOOR_S); entry = reader.get(ARES)
        assert made == [len(long)] and entry.said == "Pins ghp_⟨masked 44⟩C3d4" and entry.truncated
        assert len(entry.text.encode()) <= RESPONSE_MOST and TOKEN not in repr(entry) and len(repr(entry)) < RESPONSE_MOST + 1000
        replies[OUT] = {"unchanged": True, "content_version": "v1"}
        for _ in range(3):
            ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert made == [len(long)] and reader.get(ARES) == dataclasses.replace(entry, as_of=CTX_NOW + 180)
    run(go())

def test_a_session_no_longer_listed_or_archived_is_dropped_with_its_floor(tmp_path):
    ctx = make_ctx(tmp_path); calls = []; ctx.run = fake_runner({OUT: REPLY}, calls); reader = SaidReader(ctx)
    row = json.loads((FIXTURES / "catalog_list.json").read_text())[0]
    listing = {("list",): [{**row, "id": ARES}, {**row, "id": NIX}], ("remote", "list"): []}
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(listing, []))
    async def go():
        await ctx.catalog.refresh_local(); ares, nix = ctx.catalog.session(ARES), ctx.catalog.session(NIX)
        await reader.ensure([ares, nix], fresh_s=FLOOR_S); assert reader.get(ARES) and reader.get(NIX) and len(calls) == 2
        listing[("list",)] = [{**row, "id": ARES, "archived": True}]; await ctx.catalog.refresh_local()
        assert reader.get(ARES) and reader.get(NIX)                         # held until a call finds them gone
        await reader.ensure([], fresh_s=FLOOR_S)
        assert reader.get(ARES) is None and reader.get(NIX) is None and len(calls) == 2
        listing[("list",)] = [{**row, "id": ARES}, {**row, "id": NIX}]; await ctx.catalog.refresh_local()
        await reader.ensure([ares, nix], fresh_s=FLOOR_S); assert len(calls) == 4   # listed again: read at once, and whole
        assert all(argv[1:-1] == ["session", "output", "--json"] for argv, _ in calls)
        listing[("list",)] = RunResult(1, None, 0, "0" * 64, False); await ctx.catalog.refresh_local()
        await reader.ensure([], fresh_s=FLOOR_S); assert reader.get(ARES) and reader.get(NIX)   # a failed listing drops none
    run(go())

def test_a_session_whose_host_the_catalog_does_not_name_is_not_read(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); calls = []; ctx.run = fake_runner({OUT: REPLY}, calls); reader = SaidReader(ctx)
    gone = dataclasses.replace(ctx.catalog.session(ARES), host="gone", remote="gone")
    run(reader.ensure([gone], fresh_s=FLOOR_S))
    assert calls == [] and reader.get(ARES) is None and reader.in_flight() == 0 == reader.queued()

# R3 of the dashboard's residual round: a session the catalog does not list, or lists archived, is not read at all,
# and the floor of one that a call names is not dropped by that call.

def listed_fleet(ctx, n=2):
    """Make the context's catalog one whose `list` is answered from the listing given back, which a test changes and
    reads again (`refresh_local`): `n` sessions on hera, the first two ARES and NIX, in the rows given back."""
    row = json.loads((FIXTURES / "catalog_list.json").read_text())[0]
    rows = [{**row, "id": one} for one in (ARES, NIX, *(f"{0x3000 + i:08x}-1794000000" for i in range(n - 2)))]
    listing = {("list",): list(rows), ("remote", "list"): []}
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(listing, [])); run(ctx.catalog.refresh_local())
    return listing, rows

def test_a_session_the_catalog_does_not_list_or_lists_archived_is_not_read(tmp_path):
    ctx = make_ctx(tmp_path); calls = []; ctx.run = fake_runner({OUT: REPLY}, calls); reader = SaidReader(ctx)
    listing, rows = listed_fleet(ctx); ares, nix = ctx.catalog.session(ARES), ctx.catalog.session(NIX)
    listing[("list",)] = [{**rows[0], "archived": True}]; run(ctx.catalog.refresh_local())   # ARES archived, NIX gone
    async def go():
        for _ in range(5):                                             # as it stood: a read at every call, 0 s apart
            await reader.ensure([ares, nix], fresh_s=FLOOR_S)
        assert calls == [] and reader.in_flight() == 0 == reader.queued()
        assert reader.get(ARES) is None and reader.get(NIX) is None
    run(go())

def test_the_floor_of_a_session_no_longer_listed_is_kept_by_the_call_that_names_it(tmp_path):
    ctx = make_ctx(tmp_path); calls = []; ctx.run = fake_runner({OUT: REPLY}, calls); reader = SaidReader(ctx)
    listing, rows = listed_fleet(ctx); ares = ctx.catalog.session(ARES)
    async def go():
        await reader.ensure([ares], fresh_s=FLOOR_S); assert len(calls) == 1 and reader.get(ARES)
        listing[("list",)] = rows[1:]; await ctx.catalog.refresh_local()
        ctx.clock.advance(10); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert len(calls) == 1 and reader.get(ARES) is None            # not read; its entry dropped, its floor kept
        listing[("list",)] = rows; await ctx.catalog.refresh_local()
        ctx.clock.advance(10); await reader.ensure([ares], fresh_s=FLOOR_S); assert len(calls) == 1   # 20 s after its read
        ctx.clock.advance(40); await reader.ensure([ares], fresh_s=FLOOR_S)
        assert [argv[1:] for argv, _ in calls] == [["session", "output", "--json", ARES]] * 2   # at its floor, and whole
    run(go())

def test_a_queued_read_whose_session_left_the_listing_or_was_archived_meanwhile_is_not_made(tmp_path):
    ctx = make_ctx(tmp_path); release = asyncio.Event(); calls = []
    listing, rows = listed_fleet(ctx, n=10); ten = [ctx.catalog.session(r["id"]) for r in rows]
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv[-1]); await release.wait()
        return RunResult(0, {"content": "late"}, 1, "0" * 64, False)
    ctx.run = hung; reader = SaidReader(ctx)
    async def go():
        await reader.ensure(ten, fresh_s=FLOOR_S, wait_s=0.01); assert len(calls) == HERA_AT_ONCE and reader.queued() == 2
        unlisted = dataclasses.replace(ten[0], id="ffffffff-1794000000")
        await reader.ensure([unlisted], fresh_s=FLOOR_S, wait_s=0.01); assert reader.queued() == 2   # one not listed takes no turn
        listing[("list",)] = [*rows[:8], {**rows[8], "archived": True}]; await ctx.catalog.refresh_local()
        release.set(); await until(lambda: reader.in_flight() == 0 == reader.queued(), timeout=60)
        assert calls == [s.id for s in ten[:8]] and all(reader.get(s.id) is None for s in ten[8:])
        listing[("list",)] = rows; await ctx.catalog.refresh_local()
        await reader.ensure(ten, fresh_s=FLOOR_S, wait_s=60); assert calls[8:] == [s.id for s in ten[8:]]   # no floor left of it
    run(go())

# R4 of the residual round: a read that ends once its session has left the listing, or been archived, keeps nothing.

@pytest.mark.parametrize("gone", ["archived", "no longer listed"])
@pytest.mark.parametrize("answer", [{"content": "late", "content_version": "v2"}, {"unchanged": True, "content_version": "v1"}])
def test_a_read_that_ends_after_its_session_was_dropped_does_not_put_the_entry_back(tmp_path, answer, gone):
    ctx = make_ctx(tmp_path); release = asyncio.Event(); release.set(); calls = []; replies = [REPLY, answer]
    listing, rows = listed_fleet(ctx); ares = ctx.catalog.session(ARES)
    async def held(argv, *, stdin=None, timeout, env=None):
        reply = replies[len(calls)]; calls.append(argv); await release.wait()
        return RunResult(0, reply, 1, "0" * 64, False)
    ctx.run = held; reader = SaidReader(ctx)
    async def go():
        await reader.ensure([ares], fresh_s=FLOOR_S); assert reader.get(ARES).version == "v1"
        release.clear(); ctx.clock.advance(60)
        await reader.ensure([ares], fresh_s=FLOOR_S, wait_s=0.01); assert reader.in_flight() == 1   # its second read runs
        listing[("list",)] = [{**rows[0], "archived": True}, rows[1]] if gone == "archived" else rows[1:]
        await ctx.catalog.refresh_local()
        await reader.ensure([], fresh_s=FLOOR_S); assert reader.get(ARES) is None                  # a call finds it gone
        release.set(); await until(lambda: reader.in_flight() == 0 == reader.queued(), timeout=60)
        assert len(calls) == 2 and reader.get(ARES) is None                                        # and the read's end leaves it so
    run(go())

def test_a_runner_that_raises_is_a_failed_read_and_leaves_no_read_behind(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); reader = SaidReader(ctx)
    async def boom(argv, *, stdin=None, timeout, env=None):
        raise RuntimeError("boom: secret")
    ctx.run = boom
    run(reader.ensure([ctx.catalog.session(ARES)], fresh_s=FLOOR_S))
    assert reader.get(ARES) is None and reader.in_flight() == 0 == reader.queued()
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
        ctx.clock.advance(60); replies[OUT] = {"success": True, "unchanged": True, "content_version": "v9"}
        await reader.ensure([ares], fresh_s=FLOOR_S)
    run(go())
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    reads = [{k: v for k, v in e.items() if k != "at"} for e in events if e["event"] == "fleet.said_read"]
    assert sorted(reads[:2], key=lambda e: e["host"]) == [
        {"event": "fleet.said_read", "session": ANDORIA, "host": "andoria-08", "code": "failed"},
        {"event": "fleet.said_read", "session": ARES, "host": "hera", "code": "read"}]
    assert reads[2:] == [{"event": "fleet.said_read", "session": ARES, "host": "hera", "code": "unchanged"},
                         {"event": "fleet.said_read", "session": ARES, "host": "hera", "code": "unconfirmed"}]
    assert "Pushed" not in caplog.text and "ledger" not in caplog.text and "failed to get response" not in caplog.text

def test_a_read_that_fails_leaves_the_cache_and_three_of_two_hera_sessions_say_unreadable(tmp_path):
    ctx = make_ctx(tmp_path); remote_catalog(ctx); replies = {OUT: REPLY, REMOTE_OUT: FAILED}; ctx.run = fake_runner(replies, [])
    reader = SaidReader(ctx); ares, nix, remote = (ctx.catalog.session(i) for i in (ARES, NIX, ANDORIA))
    async def read(*sessions):
        ctx.clock.advance(60); await reader.ensure(sessions, fresh_s=FLOOR_S)
    async def go():
        assert reader.status_of_source() == "ok"                       # before any call
        await read(ares); entry = reader.get(ARES); replies[OUT] = FAILED
        await read(ares); await read(ares); await read(ares)
        assert reader.get(ARES) == entry and reader.status_of_source() == "ok"      # three, but of one session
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

# The caps, and the queue behind them (F1 of the whole-branch review): a read that cannot start waits its turn.

def test_every_row_of_a_still_screen_gets_its_line_in_turn_with_eight_of_heras_and_four_remote_reads_at_once(tmp_path):
    ctx = make_ctx(tmp_path); hera, andoria = fleet_of(ctx, hera=30, andoria=12); screen = [*hera, *andoria]
    calls = []; running = {False: 0, True: 0}; most = {False: 0, True: 0}
    async def answer(argv, *, stdin=None, timeout, env=None):
        remote = argv[1] == "remote"; calls.append(argv[-1])
        running[remote] += 1; most[remote] = max(most[remote], running[remote])
        await asyncio.sleep(0); await asyncio.sleep(0)                  # the loop turns, so that reads overlap
        running[remote] -= 1
        return RunResult(0, {"content": "said by " + argv[-1], "content_version": "v"}, 1, "0" * 64, False)
    ctx.run = answer; reader = SaidReader(ctx)
    async def go():
        await reader.ensure(screen, fresh_s=FLOOR_S, wait_s=60)        # the first ask: every row, in the order asked
        assert calls[:8] == [s.id for s in hera[:8]] and [c for c in calls if c in {s.id for s in hera}] == [s.id for s in hera]
        assert [c for c in calls if c in {s.id for s in andoria}] == [s.id for s in andoria]
        assert all(reader.get(s.id).said == "said by " + s.id for s in screen) and len(calls) == 42
        assert most == {False: HERA_AT_ONCE, True: REMOTE_AT_ONCE} == {False: 8, True: 4}
        for _ in range(20):                                             # ten minutes of the app's asks, 30.2 s apart
            ctx.clock.advance(30.2); await reader.ensure(screen, fresh_s=FLOOR_S, wait_s=60)
        counts = {s.id: calls.count(s.id) for s in screen}
        assert set(counts.values()) == {11} and most == {False: 8, True: 4}   # every row alike: at each second ask
        assert all(reader.get(s.id).as_of == ctx.clock.now() for s in screen) and reader.queued() == 0
    run(go())

def test_a_hung_remote_costs_one_read_each_four_at_once_and_the_call_answers_without_it(tmp_path):    # Review Focus 3
    ctx = make_ctx(tmp_path); _, six = fleet_of(ctx, andoria=6, clio=True); release = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv); await release.wait()
        return RunResult(0, {"content": "late", "content_version": "v"}, 1, "0" * 64, False)
    ctx.run = hung; reader = SaidReader(ctx); clio = ctx.catalog.session(CLIO)
    async def go():
        await reader.ensure([clio], fresh_s=FLOOR_S, wait_s=0.01)      # asked alone, under every cap
        assert calls == [] and reader.in_flight() == 0 == reader.queued()                       # clio's listing failed: not read
        await reader.ensure([clio, *six], fresh_s=FLOOR_S, wait_s=0.01)                         # returns though no read ended
        assert len(calls) == REMOTE_AT_ONCE == reader.in_flight() and all(reader.get(s.id) is None for s in six)
        assert [argv[-1] for argv in calls] == [s.id for s in six[:4]] and reader.queued() == 2   # the other two wait their turn
        assert all(argv[1:3] == ["remote", "andoria-08"] for argv in calls)
        ctx.clock.advance(60)                                            # past the floor: only the read in flight says no
        await reader.ensure(six, fresh_s=FLOOR_S, wait_s=0.01)
        assert len(calls) == 4 == reader.in_flight() and reader.queued() == 2                   # none twice, none past the cap
        release.set(); await until(lambda: reader.in_flight() == 0 == reader.queued(), timeout=60)
        assert [argv[-1] for argv in calls] == [s.id for s in six]                              # the two took their turn, unasked
        assert all(reader.get(s.id).said == "late" for s in six)                                # each finished into the cache
        await reader.ensure(six, fresh_s=FLOOR_S, wait_s=60)             # the four that began 60 s ago are due, by their version
        assert [argv[-1] for argv in calls[6:]] == [s.id for s in six[:4]] and all("--if-version" in argv for argv in calls[6:])
        await reader.aclose()
    run(go())

def test_a_read_held_behind_the_cap_is_floored_from_when_it_began_not_from_when_it_was_asked(tmp_path):
    ctx = make_ctx(tmp_path); _, five = fleet_of(ctx, andoria=5); release = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv[-1]); await release.wait()
        return RunResult(0, {"content": "late"}, 1, "0" * 64, False)
    ctx.run = hung; reader = SaidReader(ctx)
    async def go():
        await reader.ensure(five, fresh_s=FLOOR_S, wait_s=0.01); assert len(calls) == 4 and reader.queued() == 1
        ctx.clock.advance(45); release.set(); await until(lambda: reader.in_flight() == 0 == reader.queued(), timeout=60)
        assert calls[4] == five[4].id                                   # it began 45 s after it was asked
        ctx.clock.advance(15); await reader.ensure(five, fresh_s=FLOOR_S, wait_s=60)
        assert calls[5:] == [s.id for s in five[:4]]                    # the four are due at 60 s; the fifth 45 s later
        ctx.clock.advance(45); await reader.ensure(five, fresh_s=FLOOR_S, wait_s=60); assert calls[9:] == [five[4].id]
    run(go())

def test_a_queued_read_whose_hosts_listing_failed_meanwhile_is_not_made(tmp_path):
    ctx = make_ctx(tmp_path); _, six = fleet_of(ctx, andoria=6); release = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv[-1]); await release.wait()
        return RunResult(0, {"content": "late"}, 1, "0" * 64, False)
    ctx.run = hung; reader = SaidReader(ctx)
    async def go():
        await reader.ensure(six, fresh_s=FLOOR_S, wait_s=0.01); assert len(calls) == 4 and reader.queued() == 2
        ctx.catalog.set_hosts({**ctx.catalog.hosts(), "andoria-08": HostState(False, ctx.clock.now(), None)})
        release.set(); await until(lambda: reader.in_flight() == 0 == reader.queued(), timeout=60)
        assert calls == [s.id for s in six[:4]] and all(reader.get(s.id) is None for s in six[4:])
        ctx.catalog.set_hosts({**ctx.catalog.hosts(), "andoria-08": HostState(True, ctx.clock.now(), ctx.clock.now())})
        await reader.ensure(six, fresh_s=FLOOR_S, wait_s=60); assert calls[4:] == [s.id for s in six[4:]]   # and no floor is left of it
    run(go())

def test_at_most_eight_reads_of_heras_sessions_run_at_once(tmp_path):
    ctx = make_ctx(tmp_path); nine, (andoria,) = fleet_of(ctx, hera=9, andoria=1); never = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv); await never.wait()
    ctx.run = hung; reader = SaidReader(ctx)
    async def go():
        await reader.ensure(nine, fresh_s=FLOOR_S, wait_s=0.01)
        assert len(calls) == HERA_AT_ONCE == reader.in_flight() and all(reader.get(s.id) is None for s in nine)
        assert all(argv[1:3] == ["session", "output"] for argv in calls) and reader.queued() == 1   # none through a remote
        await reader.ensure([*nine, andoria], fresh_s=FLOOR_S, wait_s=0.01)
        assert len(calls) == 9 == reader.in_flight() and andoria.id in calls[-1]                # hera's cap holds no remote's read back
        ctx.clock.advance(60); await reader.ensure([andoria], fresh_s=FLOOR_S, wait_s=0.01)
        assert len(calls) == 9 and reader.queued() == 1           # under its cap and past its floor, but its read still runs
        await reader.aclose(); assert reader.in_flight() == 0 == reader.queued()                # cancelled, none having ended
        assert len(calls) == 9                                                                  # the queued one with them, unread
        assert all(reader.get(s.id) is None for s in nine) and reader.status_of_source() == "ok"   # and a cancelled read is no outcome
    run(go())

# The wait (M1 of the whole-branch review): a call waits for the reads of its sessions, whoever started them.

def test_a_call_waits_for_a_read_of_its_session_that_another_call_started(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); release = asyncio.Event(); calls = []
    async def held(argv, *, stdin=None, timeout, env=None):
        calls.append(argv); await release.wait()
        return RunResult(0, {"content": "late", "content_version": "v"}, 1, "0" * 64, False)
    ctx.run = held; reader = SaidReader(ctx); ares, nix = ctx.catalog.session(ARES), ctx.catalog.session(NIX)
    async def go():
        await reader.ensure([ares], fresh_s=FLOOR_S, wait_s=0.01)      # the on-screen read's, still running
        assert reader.get(ARES) is None and len(calls) == 1
        detail = asyncio.create_task(reader.ensure([ares], fresh_s=DETAIL_FRESH_S, wait_s=600))   # a detail opened meanwhile
        other = asyncio.create_task(reader.ensure([nix], fresh_s=DETAIL_FRESH_S, wait_s=0.01))    # another session's, with its own read
        await other; assert len(calls) == 2 and not detail.done()      # it started nothing of ARES, and waits for that read
        release.set(); await asyncio.wait_for(detail, 60)
        assert reader.get(ARES).said == "late" and len(calls) == 2     # served what the other call's read gave
        release.clear(); ctx.clock.advance(60); await reader.ensure([ares], fresh_s=FLOOR_S, wait_s=0.01)
        await reader.ensure([ares], fresh_s=DETAIL_FRESH_S, wait_s=0.01)   # and for no longer than its own wait
        assert len(calls) == 3 and reader.in_flight() == 1
        await reader.aclose()
    run(go())
