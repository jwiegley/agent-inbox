# gateway/tests/test_fleet_reads.py
# The fleet's two session reads (C3.7, CC-53, CC-54; C3.2's fourth and fifth budgets): the on-screen read,
# `GET /v1/sessions?ids=`, and a session's detail, `GET /v1/sessions/{session_id}`, each served from the said read's
# cache and the session's row. And a steward's detail (CC-55), `GET /v1/stewards/{name}`, served from the steward's
# files as the collector holds them, with DIGEST.md read only for `?digest=1`, on the details' budget.
import asyncio
import json
import logging
import os
from dataclasses import replace
import pytest
from agent_inbox import fleet as collector
from agent_inbox import sources
from agent_inbox.api import fleet as fleet_api
from agent_inbox.api.app import build_app
from agent_inbox.clock import parse_ts, ts
from agent_inbox.limits import AddressLimiter
from agent_inbox.readers import said, stewards
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.run import RunResult
from agent_inbox.sources import Snapshot
from tests.helpers import (ARES, CTX_NOW, LEDGER, NIX, POSITRON, client_for, contract_blocks, enrol, example_fleet,
                           fake_runner, make_ctx, run, session_item, signed, until)
from tests.test_reads import ANDORIA, CLIO, MALFORMED, NIX_ROW, director_row, listed_catalog, refusal, remote_catalog

SAID = "Pushed a59751f: the ledger check now reads both archive formats."
LEDGER_ROW = {"id": LEDGER, "title": "ledger-semantics", "tool": "claude", "group": "my-sessions", "status": "running",
              "substate": "background-work", "last_activity_at": "2026-11-12T22:19:01Z",
              "background_work": {"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s"}}
OUT = ("session", "output")
NOT_LISTED = {"code": "session_not_listed", "reason": "Session not listed.", "args": {}, "retry_after_s": None}
ARCHIVED = "aaaaaaa1-1794000001"  # a session hera lists `archived`
TOKEN = "ghp_" + "A1b2C3d4" * 5  # a GitHub token's shape, which the sanitizer masks as `ghp_⟨masked 44⟩C3d4`
# Times that fail `clock.ts`, which no reader keeps (`clock.carried`) and no call may fail on (F2 of the review).
UNPRINTABLE = [1e18, -1e18, float("nan"), float("inf"), 253402300799.9996, -62135600400.0]

def get(ctx, c, d, path, query="", scalar=1, method="GET"):
    return signed(c, method, path, query=query, keyid=d + ".sig", scalar=scalar, created=int(ctx.clock.now()))

def hera_lists(ctx, *rows, listed_at=None):
    """Make the context's catalog one whose listing of hera is `rows` alone, got at `listed_at`, or at the clock's
    time with none given, and which names no conductor."""
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner({("list",): list(rows)}, []))
    run(catalog.refresh_local())
    if listed_at is not None:
        catalog.set_hosts({"hera": HostState(True, ctx.clock.now(), listed_at)})
    ctx.catalog = catalog

def test_the_onscreen_read_serves_c3_7s_example_from_its_cache(tmp_path):        # ruling 20; M21 and M5 of the review
    # The example's session is the one the snapshot's example lists on andoria-08 (`example_fleet`): a remote's row,
    # which carries no background_work, so that its doing line is its `substate_detail` as it stands (C11.9), and its
    # last response is read through `remote andoria-08`. Its row on hera, with background_work, reads the other form.
    ctx = example_fleet(tmp_path).ctx; d = enrol(ctx); calls = []
    ctx.run = fake_runner({("remote", "andoria-08", "session", "output"): {
        "content": SAID + "\n\nNext: the index.", "content_version": "v1", "timestamp": "2026-11-12T21:39:12Z"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.clock.t = parse_ts("2026-11-12T22:19:40.000Z"); await get(ctx, c, d, "/v1/sessions", f"ids={LEDGER}")
            ctx.clock.t = parse_ts("2026-11-12T22:20:05.000Z")
            body = await (await get(ctx, c, d, "/v1/sessions", f"ids={LEDGER},ffffffff-1,{LEDGER}")).json()
            assert body == json.loads(contract_blocks("3.7")[0]) and len(calls) == 1      # an unknown id left out, each once
            assert calls[0][0][1:] == ["remote", "andoria-08", "session", "output", "--json", LEDGER]
            assert list(body) == ["sessions", "at"] and list(body["sessions"][0]) == ["id", "said", "said_at", "doing", "as_of"]
            assert body["sessions"][0]["doing"] == "workflow ledger-check 3/5 · 6m12s"
    run(go())
    ctx.catalog = listed_catalog(ctx, [], LEDGER_ROW)                            # the same work as hera would list it
    async def on_hera():
        async with client_for(build_app(ctx)) as c:
            return (await (await get(ctx, c, d, "/v1/sessions", f"ids={LEDGER}")).json())["sessions"][0]
    assert run(on_hera()) == {**json.loads(contract_blocks("3.7")[0])["sessions"][0],
                              "doing": "workflow: ledger-check · 3/5 · 6m12s"} and len(calls) == 1

def test_the_session_detail_serves_c3_7s_example(tmp_path):
    example = json.loads(contract_blocks("3.7")[3])
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); calls = []
    # hera lists ares-pipeline alone (ARES, claude, my-sessions, waiting, last active 2026-11-12T22:08:10Z), its listing got
    # at 22:20:11Z (set_hosts); the store holds qna:2b3b5c56de32, a poll of its in the blocking run; `session output`
    # answers {"content": example["last_response"]["text"], "content_version": "v", "timestamp": "2026-11-12T22:08:09Z"}
    hera_lists(ctx, {"id": ARES, "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "status": "waiting",
                     "last_activity_at": "2026-11-12T22:08:10Z"}, listed_at=parse_ts("2026-11-12T22:20:11.000Z"))
    session_item(ctx, "qna:2b3b5c56de32", "poll", "menu", ARES, "2026-11-12T22:08:10.000Z", stream="blocking")
    ctx.run = fake_runner({OUT: {"content": example["last_response"]["text"], "content_version": "v",
                                 "timestamp": "2026-11-12T22:08:09Z"}}, calls)
    ctx.clock.t = parse_ts("2026-11-12T22:20:12.000Z")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, f"/v1/sessions/{ARES}")).json()
            assert body == example and list(body) == list(example)
            assert body["session"] == (await (await get(ctx, c, d, "/v1/fleet")).json())["sessions"][0]   # the snapshot's row
            assert [argv[1:] for argv, _ in calls] == [["session", "output", "--json", ARES]]
    run(go())

@pytest.mark.parametrize("query", ["", "ids=", "ids=" + ",".join([ARES] * 51), "ids=0A1B2C3D-1794000000", f"ids={ARES},",
                                   f"ids={ARES}&ids={ARES}", f"id={ARES}", f"ids=,{ARES}", f"ids={ARES}%0A",
                                   f"ids=chat:{ARES}", f"ids={ARES}%20{NIX}"])
def test_an_onscreen_query_out_of_form_is_malformed_and_spends_nothing(tmp_path, query):
    # 400 `malformed` thirty-one times over, then a good read still answers 200 (32 requests a case: under the address
    # limiter's 60 at once, which every request spends before it is authenticated, `api/app.py:333`)
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); calls = []
    ctx.run = fake_runner({OUT: {"content": SAID, "content_version": "v"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(31):
                assert await refusal(await get(ctx, c, d, "/v1/sessions", query)) == (400, MALFORMED)
            assert calls == []
            assert (await get(ctx, c, d, "/v1/sessions", f"ids={ARES}")).status == 200 and len(calls) == 1
    run(go())

def test_each_read_has_its_own_budget_and_two_devices_cost_one_call_a_session(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d1 = enrol(ctx); d2 = enrol(ctx, 3, 4); calls = []
    ctx.addresses = AddressLimiter(burst=200)   # 104 requests from one address at a standing clock: its 60 at once are not what this test counts
    ctx.run = fake_runner({("session", "output"): {"content": SAID, "content_version": "v"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(40):                 # the snapshot itself is not paced (C3.2; M36 of the review): more reads
                assert (await get(ctx, c, d1, "/v1/fleet")).status == 200   # than any budget holds, and none of one spent
            for _ in range(30):
                assert (await get(ctx, c, d1, "/v1/sessions", f"ids={ARES}")).status == 200
            r = await get(ctx, c, d1, "/v1/sessions", f"ids={ARES}")
            assert (r.status, (await r.json())["error"]["code"]) == (429, "rate_limited")
            assert (await get(ctx, c, d2, "/v1/sessions", f"ids={ARES},{NIX}", scalar=3)).status == 200   # the other device's own
            assert sorted(argv[-1] for argv, _ in calls) == [ARES, NIX]                # one call a session, for both devices
            for _ in range(30):                                                         # the fifth budget, untouched by the fourth
                assert (await get(ctx, c, d1, f"/v1/sessions/{ARES}")).status == 200
            assert (await get(ctx, c, d1, f"/v1/sessions/{ARES}")).status == 429
            assert (await get(ctx, c, d1, "/v1/items", "state=open")).status == 200     # and the item reads by neither
            assert len(calls) == 2                                                      # the details read within their 10 s
    run(go())

def test_a_read_beyond_its_budget_says_when_and_one_more_is_taken_every_two_seconds(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.addresses = AddressLimiter(burst=200)
    ctx.run = fake_runner({OUT: {"content": SAID, "content_version": "v"}}, [])
    wait = (429, {"code": "rate_limited", "reason": "Too many requests: wait 2 s.", "args": {"n": 2}, "retry_after_s": 2})
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path, query in (("/v1/sessions", f"ids={ARES}"), (f"/v1/sessions/{ARES}", "")):
                for _ in range(30):
                    assert (await get(ctx, c, d, path, query)).status == 200
                assert await refusal(await get(ctx, c, d, path, query)) == wait
            ctx.clock.advance(1.999)
            assert (await get(ctx, c, d, "/v1/sessions", f"ids={ARES}")).status == 429   # a refusal spent nothing
            ctx.clock.advance(0.001)
            for path, query in (("/v1/sessions", f"ids={ARES}"), (f"/v1/sessions/{ARES}", "")):
                assert [(await get(ctx, c, d, path, query)).status for _ in range(2)] == [200, 429]
    run(go())

def test_a_session_not_listed_an_archived_one_and_an_id_out_of_form(tmp_path):
    # GET /v1/sessions/ffffffff-1: 404 `session_not_listed`, "Session not listed."; an archived row's id: the same, and it is
    # left out of ?ids=; /v1/sessions/NOT-AN-ID: 400 `malformed`; none of the three spends the budget or runs a program
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); calls = []
    ctx.addresses = AddressLimiter(burst=200)   # 66 requests at a standing clock
    ctx.run = fake_runner({OUT: {"content": SAID, "content_version": "v"}}, calls)
    ctx.catalog = listed_catalog(ctx, [], {"id": ARCHIVED, "title": "ares-archive", "tool": "claude", "group": "my-sessions",
                                           "status": "stopped", "archived": True})
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(11):                       # thirty-three refusals: more than the budget, had any spent of it
                assert await refusal(await get(ctx, c, d, "/v1/sessions/ffffffff-1")) == (404, NOT_LISTED)
                assert await refusal(await get(ctx, c, d, f"/v1/sessions/{ARCHIVED}")) == (404, NOT_LISTED)
                assert await refusal(await get(ctx, c, d, "/v1/sessions/NOT-AN-ID")) == (400, MALFORMED)
            assert calls == []
            body = await (await get(ctx, c, d, "/v1/sessions", f"ids={ARCHIVED},{ARES}")).json()
            assert [row["id"] for row in body["sessions"]] == [ARES] and [argv[-1] for argv, _ in calls] == [ARES]
            assert [(await get(ctx, c, d, f"/v1/sessions/{ARES}")).status for _ in range(31)] == [200] * 30 + [429]
    run(go())

def test_with_no_catalog_no_session_is_listed_and_a_head_request_reads_none(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx); calls = []; ctx.run = fake_runner({}, calls)
    async def unlisted():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(ctx, c, d, f"/v1/sessions/{ARES}")) == (404, NOT_LISTED)
            assert await (await get(ctx, c, d, "/v1/sessions", f"ids={ARES}")).json() == {
                "sessions": [], "at": "2026-11-07T22:20:10.000Z"}
    run(unlisted())
    remote_catalog(ctx)                                                             # ARES is listed now
    async def head():
        async with client_for(build_app(ctx)) as c:
            for path, query in (("/v1/sessions", f"ids={ARES}"), (f"/v1/sessions/{ARES}", "")):
                assert (await get(ctx, c, d, path, query, method="HEAD")).status == 404   # no HEAD beside either GET
    run(head())
    assert calls == []

def test_fifty_ids_are_read_and_the_listed_ones_served_in_the_order_asked_each_once(tmp_path):
    assert fleet_api.IDS_MOST == 50                                                 # CC-24
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); calls = []
    ctx.run = fake_runner({OUT: {"content": SAID, "content_version": "v"}}, calls)
    unknown = [f"{n:08x}-1794000000" for n in range(46)]
    async def go():
        async with client_for(build_app(ctx)) as c:
            query = "ids=" + ",".join([NIX, *unknown, ARES, NIX, POSITRON])
            body = await (await get(ctx, c, d, "/v1/sessions", query)).json()
            assert [row["id"] for row in body["sessions"]] == [NIX, ARES, POSITRON]
            assert [argv[-1] for argv, _ in calls] == [NIX, ARES, POSITRON]         # read in that order, each once
    run(go())

def test_an_unreachable_hosts_session_is_served_from_its_listing_and_never_read(tmp_path):
    ctx = make_ctx(tmp_path); remote_catalog(ctx); d = enrol(ctx); calls = []; ctx.run = fake_runner({}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, f"/v1/sessions/{CLIO}")).json()
            assert (body["session"]["status"], body["said"], body["last_response"], body["as_of"]) == ("unreachable", None, None, None)
            listed = await (await get(ctx, c, d, "/v1/sessions", f"ids={CLIO}")).json()
            assert listed["sessions"] == [{"id": CLIO, "said": None, "said_at": None, "doing": None, "as_of": None}] and calls == []
    run(go())

def test_the_onscreen_read_answers_while_a_read_still_runs(tmp_path, monkeypatch):   # Review Focus 3
    monkeypatch.setattr(said, "WAIT_S", 0.01)            # the route's wait, shortened; the read itself is held by the event
    ctx = make_ctx(tmp_path); remote_catalog(ctx); d = enrol(ctx); release = asyncio.Event(); calls = []
    async def hung(argv, *, stdin=None, timeout, env=None):
        calls.append(argv); await release.wait()
        return RunResult(0, {"content": SAID, "content_version": "v"}, 1, "0" * 64, False)
    ctx.run = hung
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(3):                                                      # three asks, one read
                body = await (await get(ctx, c, d, "/v1/sessions", f"ids={ANDORIA}")).json()
                assert body["sessions"] == [{"id": ANDORIA, "said": None, "said_at": None, "doing": None, "as_of": None}]
                ctx.clock.advance(60)                              # each past the floor: it is the read in flight that says no
            assert len(calls) == 1
            detail = await (await get(ctx, c, d, f"/v1/sessions/{ANDORIA}")).json()   # and the detail waits no longer
            assert (detail["said"], detail["last_response"], detail["as_of"]) == (None, None, None) and len(calls) == 1
            release.set(); await until(lambda: ctx.fleet.said.in_flight() == 0, timeout=60)
            body = await (await get(ctx, c, d, "/v1/sessions", f"ids={ANDORIA}")).json()   # due again by now: read by its version
            assert body["sessions"][0]["said"] == SAID and len(calls) == 2 and calls[1][6:8] == ["--if-version", "v"]
    run(go())

def test_each_session_read_waits_the_said_reads_five_seconds_for_its_sessions_reads(tmp_path, monkeypatch):   # M32; CC-53
    # WAIT_S is 5 s; each route hands it to the said read as it stands at the call (here shortened), and the call then
    # waits all of it for a read that never ends. The bound is a least time, which no load breaks.
    assert said.WAIT_S == 5.0
    monkeypatch.setattr(said, "WAIT_S", 0.5)
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); asked = []; never = asyncio.Event()
    ensure = said.SaidReader.ensure
    async def spied(self, sessions, **how):
        asked.append(how); return await ensure(self, sessions, **how)
    monkeypatch.setattr(said.SaidReader, "ensure", spied)
    async def hung(argv, *, stdin=None, timeout, env=None):
        await never.wait()
    ctx.run = hung
    async def go():
        loop = asyncio.get_running_loop()
        async with client_for(build_app(ctx)) as c:
            for path, query in (("/v1/sessions", f"ids={ARES}"), (f"/v1/sessions/{ARES}", "")):
                began = loop.time(); response = await get(ctx, c, d, path, query)
                assert response.status == 200 and loop.time() - began >= 0.49
            await ctx.fleet.said.aclose()
    run(go())
    assert asked == [{"fresh_s": said.FLOOR_S, "wait_s": 0.5}, {"fresh_s": said.DETAIL_FRESH_S, "wait_s": 0.5}]

def test_a_response_is_sanitized_when_it_is_read_and_not_again_at_each_serve(tmp_path, monkeypatch):   # M4 and M15 of the review
    cleaned = []; clean = said.sanitize
    monkeypatch.setattr(said, "sanitize", lambda text: cleaned.append(text) or clean(text))
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); calls = []
    ctx.run = fake_runner({OUT: {"content": f"Pins {TOKEN}\nmore", "content_version": "v1"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(3):
                listed = await (await get(ctx, c, d, "/v1/sessions", f"ids={ARES}")).json()
                assert listed["sessions"][0]["said"] == f"Pins {MASKED}"; ctx.clock.advance(2)
            body = await (await get(ctx, c, d, f"/v1/sessions/{ARES}")).json()
            assert (body["said"], body["last_response"]["text"]) == (f"Pins {MASKED}", f"Pins {MASKED}\nmore")
    run(go())
    assert len(calls) == 1 and cleaned == [f"Pins {TOKEN}\nmore"]                 # one read, sanitized once, served four times

def test_the_detail_reads_again_at_ten_seconds_and_the_onscreen_read_at_sixty(tmp_path):   # CC-54, CC-53
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); calls = []
    replies = {OUT: {"content": SAID + "\nmore", "content_version": "v1"}}; ctx.run = fake_runner(replies, calls)
    async def detail(c):
        return await (await get(ctx, c, d, f"/v1/sessions/{ARES}")).json()
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await detail(c); replies[OUT] = {"unchanged": True, "content_version": "v1"}
            ctx.clock.advance(9.5); assert await detail(c) == {**first, "at": ts(CTX_NOW + 9.5)} and len(calls) == 1
            ctx.clock.advance(0.5); again = await detail(c)
            assert calls[1][0][1:] == ["session", "output", "--json", "--if-version", "v1", ARES]
            assert again == {**first, "as_of": ts(CTX_NOW + 10), "at": ts(CTX_NOW + 10)}     # the kept response, the new as_of
            assert (first["said"], first["last_response"]) == (SAID, {"text": SAID + "\nmore", "format": "markdown", "at": None, "truncated": False})
            ctx.clock.advance(59.5); await get(ctx, c, d, "/v1/sessions", f"ids={ARES}"); assert len(calls) == 2
            ctx.clock.advance(0.5); body = await (await get(ctx, c, d, "/v1/sessions", f"ids={ARES}")).json()
            assert len(calls) == 3 and body["sessions"][0]["as_of"] == ts(CTX_NOW + 70) == body["at"]
    run(go())

def test_at_is_the_clock_once_the_wait_is_over_and_the_details_row_is_the_one_read_before_it(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    working = {**LEDGER_ROW, "id": ARES}
    before, after = listed_catalog(ctx, [], working), listed_catalog(ctx, [], {**working, "background_work": None})
    async def slow(argv, *, stdin=None, timeout, env=None):
        ctx.clock.advance(2); ctx.catalog = after        # the read takes its time, and hera is listed again meanwhile
        return RunResult(0, {"content": SAID, "content_version": "v"}, 1, "0" * 64, False)
    ctx.catalog = before; ctx.run = slow
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, f"/v1/sessions/{ARES}")).json()
            assert (body["said"], body["as_of"], body["at"]) == (SAID, ts(CTX_NOW + 2), ts(CTX_NOW + 2))
            assert (body["session"]["reason"]["code"], body["doing"]) == (     # the row and its doing line, of one listing
                "background_workflow", "workflow: ledger-check · 3/5 · 6m12s")
            ctx.clock.advance(60)
            body = await (await get(ctx, c, d, "/v1/sessions", f"ids={ARES}")).json()
            assert (body["sessions"][0]["as_of"], body["at"]) == (ts(CTX_NOW + 64), ts(CTX_NOW + 64))
    run(go())

def test_what_a_session_said_and_does_is_served_sanitized(tmp_path):                # C0.4; §12.2 item 2
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    hera_lists(ctx, {"id": ARES, "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "status": "running",
                     "substate": "running", "substate_detail": "deploys\x1b[31m with\u200b  " + TOKEN})
    ctx.run = fake_runner({OUT: {"content": "\x1b[1m\n  Pins " + TOKEN + "\x1b[0m\r\nmore\u202e\n", "content_version": "v"}}, [])
    async def go():
        async with client_for(build_app(ctx)) as c:
            listed = (await (await get(ctx, c, d, "/v1/sessions", f"ids={ARES}")).json())["sessions"][0]
            assert (listed["said"], listed["doing"]) == ("Pins ghp_⟨masked 44⟩C3d4", "deploys[31m with ghp_⟨masked 44⟩C3d4")
            body = await (await get(ctx, c, d, f"/v1/sessions/{ARES}")).json()
            assert (body["said"], body["doing"]) == (listed["said"], listed["doing"])
            assert body["last_response"]["text"] == "\n  Pins ghp_⟨masked 44⟩C3d4\nmore\n"
    run(go())

# F12 of the app's whole-branch review: the on-screen read's `doing` names a session's own work, so that the row of
# a session at its prompt over a doorbell shows what it said; its detail serves the doing line either way.
@pytest.mark.parametrize("row,code,line", [
    ({"status": "waiting", "substate": "watching", "substate_detail": "1 watching · Wait for the build marker",
      "background_work": {"kind": "watcher", "task": "Wait for the build marker", "source": "transcript"}},
     "at_prompt_watcher", "watcher armed"),
    ({"status": "waiting", "substate": "watching"}, "at_prompt_watcher", "watcher armed"),
    ({"status": "waiting", "substate": "background-work", "background_work": {"kind": "monitor", "count": 1}},
     "at_prompt_monitor", "monitor"),
    ({"status": "running", "substate": "background-work", "substate_detail": "bash Ring the mail doorbell",
      "background_work": {"kind": "bash", "task": "Ring the mail doorbell", "elapsed": "1h 2m"}},
     "at_prompt_shell", "background shell · 1h 2m"),
    # a turn running over a watcher: the reason says nothing of the watcher, and the row shows what was said all the same
    ({"status": "running", "substate": "running", "background_work": {"kind": "watcher"}}, "turn_running", "watcher armed")])
def test_the_onscreen_read_has_no_doing_line_for_a_shell_a_monitor_or_a_watcher_alone_and_the_detail_keeps_it(
        tmp_path, row, code, line):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    hera_lists(ctx, {"id": ARES, "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", **row})
    ctx.run = fake_runner({OUT: {"content": SAID + "\nmore", "content_version": "v", "timestamp": "2026-11-12T21:39:12Z"}}, [])
    async def go():
        async with client_for(build_app(ctx)) as c:
            listed = await (await get(ctx, c, d, "/v1/sessions", f"ids={ARES}")).json()
            assert listed["sessions"] == [{"id": ARES, "said": SAID, "said_at": "2026-11-12T21:39:12.000Z", "doing": None,
                                           "as_of": ts(CTX_NOW)}]
            body = await (await get(ctx, c, d, f"/v1/sessions/{ARES}")).json()
            assert (body["session"]["reason"]["code"], body["said"], body["said_at"], body["doing"]) == (
                code, SAID, "2026-11-12T21:39:12.000Z", line)
    run(go())

def test_a_positron_sessions_words_are_served_by_these_two_reads_alone(tmp_path):   # C1.6: two of its six calls
    # POSITRON's row with substate_detail "running tests", `session output` answering "Positron secret plan\nmore":
    # ?ids= gives said "Positron secret plan" and doing "running tests"; the detail gives last_response.text whole;
    # json.dumps of GET /v1/fleet's body holds neither "secret plan" nor "running tests", and its title whole
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    hera_lists(ctx, {"id": POSITRON, "title": "positron-eval-harness", "tool": "claude", "group": "Positron",
                     "status": "running", "substate": "running", "substate_detail": "running tests"})
    ctx.run = fake_runner({OUT: {"content": "Positron secret plan\nmore", "content_version": "v"}}, [])
    async def go():
        async with client_for(build_app(ctx)) as c:
            listed = await (await get(ctx, c, d, "/v1/sessions", f"ids={POSITRON}")).json()
            assert [(row["said"], row["doing"]) for row in listed["sessions"]] == [("Positron secret plan", "running tests")]
            body = await (await get(ctx, c, d, f"/v1/sessions/{POSITRON}")).json()
            assert (body["said"], body["doing"], body["last_response"]["text"]) == (
                "Positron secret plan", "running tests", "Positron secret plan\nmore")
            assert (body["session"]["title"], body["session"]["positron"]) == ("positron-eval-harness", True)
            fleet = await (await get(ctx, c, d, "/v1/fleet")).json(); text = json.dumps(fleet)
            assert "secret plan" not in text and "running tests" not in text
            assert (fleet["sessions"][0]["title"], fleet["sessions"][0]["positron"]) == ("positron-eval-harness", True)
    run(go())

@pytest.mark.parametrize("bad", UNPRINTABLE)
def test_a_responses_time_that_c0_3_cannot_carry_is_served_as_no_time(tmp_path, monkeypatch, bad):   # F2 of the review
    # `session output`'s reader keeps no such time; were one handed on, both reads serve the response without it
    monkeypatch.setattr(sources, "parse_time", lambda text: bad)
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    ctx.run = fake_runner({OUT: {"content": SAID + "\nmore", "content_version": "v", "timestamp": "2026-11-12T21:39:12Z"}}, [])
    async def go():
        async with client_for(build_app(ctx)) as c:
            listed = await get(ctx, c, d, "/v1/sessions", f"ids={ARES}"); detail = await get(ctx, c, d, f"/v1/sessions/{ARES}")
            assert (listed.status, detail.status) == (200, 200)
            assert (await listed.json())["sessions"] == [{"id": ARES, "said": SAID, "said_at": None, "doing": None, "as_of": ts(CTX_NOW)}]
            body = await detail.json()
            assert (body["said"], body["said_at"], body["as_of"]) == (SAID, None, ts(CTX_NOW))
            assert body["last_response"] == {"text": SAID + "\nmore", "format": "markdown", "at": None, "truncated": False}
    run(go())

def test_no_log_line_carries_a_title_a_said_line_or_a_response(tmp_path, caplog):    # Review Focus 4
    # caplog at INFO for "agent_inbox"; GET /v1/fleet, ?ids=LEDGER and the detail of LEDGER, as the first test sets them up:
    # caplog.text holds none of "ledger-semantics", "ledger-check", "Pushed", "archive formats"; and one record's event is
    # "fleet.said_read" with "session": LEDGER and "code": "read"
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    ctx.catalog = listed_catalog(ctx, [], LEDGER_ROW)
    ctx.run = fake_runner({OUT: {"content": SAID + "\n\nNext: the index.", "content_version": "v1",
                                 "timestamp": "2026-11-12T21:39:12Z"}}, [])
    async def go():
        async with client_for(build_app(ctx)) as c:
            fleet = await (await get(ctx, c, d, "/v1/fleet")).json()
            listed = await (await get(ctx, c, d, "/v1/sessions", f"ids={LEDGER}")).json()
            return json.dumps([fleet, listed, await (await get(ctx, c, d, f"/v1/sessions/{LEDGER}")).json()])
    served = run(go())
    words = ("ledger-semantics", "ledger-check", "Pushed", "archive formats")
    assert all(word in served for word in words) and not any(word in caplog.text for word in words)
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [(e["session"], e["host"], e["code"]) for e in events if e["event"] == "fleet.said_read"] == [(LEDGER, "hera", "read")]


# A steward's detail (C3.7, CC-55).

STEWARD_KEYS = {"status": None, "stale": False, "paused_since": None, "open_questions": [], "purpose": None}
MEMBERS = [{"name": "nix-worker-1", "host": "hera", "harness": "claude"},                # the fixture's TOPIC.md
           {"name": "nix", "host": "hera", "harness": "claude"}, {"name": "pi", "host": "hera", "harness": "pi"}]
DECISIONS = [                                                                            # its DECISIONS.md, the last line first
    {"decision": "D-3", "at": "2026-11-05T22:00:57.000Z", "q_id": None, "letter": None, "option": "one KDA path",
     "by": "worker", "who": "glm-5.3-flash, asserted (reports John in its own pane)"},
    {"decision": "D-2", "at": "2026-11-07T23:00:00.000Z", "q_id": "nix-3", "letter": "B", "option": "follow unstable",
     "by": "john", "who": "John, in my session (pane, Discord or app, not distinguishable), 20261107T230000Z"},
    {"decision": "D-1", "at": "2026-11-06T07:14:04.000Z", "q_id": "nix-1", "letter": "A", "option": "wait",
     "by": "default", "who": "steward default"}]
MASKED = "ghp_⟨masked 44⟩C3d4"  # TOKEN as the sanitizer serves it
NOT_A_STEWARD = {"code": "not_a_steward", "reason": "No such steward.", "args": {}, "retry_after_s": None}

def test_the_steward_detail_serves_its_conductor_its_members_and_its_newest_decisions(tmp_path):
    assert (collector.DIGEST_MOST, collector.DECISIONS_MOST) == (32 * 1024, 5)   # CC-24
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, "/v1/stewards/nix-steward")).json()
            fleet = await (await get(ctx, c, d, "/v1/fleet")).json()
            assert list(body) == ["conductor", "members", "decisions", "digest"] and body["conductor"] == fleet["conductors"][0]
            assert body["members"] == MEMBERS and body["decisions"] == DECISIONS
            assert [list(row) for row in body["decisions"]] == [["decision", "at", "q_id", "letter", "option", "by", "who"]] * 3
            assert body["digest"] is None
    run(go())

def test_only_the_last_five_decisions_and_digest_md_only_when_asked(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); nix = ctx.cfg.conductor_dir / "nix-steward"
    with (nix / "DECISIONS.md").open("a") as f:
        f.write("".join(f"D-{n} 20261107T23{n:02d}00Z - - opt {n} | by: someone else | post: - | mail: -\n" for n in range(4, 9)))
    async def go():
        async with client_for(build_app(ctx)) as c:
            read = lambda query="": get(ctx, c, d, "/v1/stewards/nix-steward", query)
            body = await (await read()).json()
            assert [(x["decision"], x["by"]) for x in body["decisions"]] == [("D-8", "other"), ("D-7", "other"), ("D-6", "other"),
                                                                             ("D-5", "other"), ("D-4", "other")]
            assert (await (await read("digest=1")).json())["digest"] is None                 # no DIGEST.md
            (nix / "DIGEST.md").write_text("# Digest\n\n- token " + TOKEN + "\n"); os.utime(nix / "DIGEST.md", (1794090000, 1794090000))
            assert (await (await read()).json())["digest"] is None                           # read only when asked
            assert (await (await read("digest=1")).json())["digest"] == {
                "text": "# Digest\n\n- token " + MASKED + "\n", "at": "2026-11-07T22:20:00.000Z", "truncated": False}
            (nix / "DIGEST.md").write_text("line\n" * 8000)                                  # 40,000 bytes
            got = (await (await read("digest=1")).json())["digest"]
            assert (got["text"], got["truncated"]) == ("line\n" * 6553, True)                # the last line end within 32 KiB
            assert list(got) == ["text", "at", "truncated"]
    run(go())

def test_a_digest_longer_than_the_reads_bound_is_truncated_whatever_is_left_of_it(tmp_path, monkeypatch):
    # a DIGEST.md of more bytes than one read takes, whose start, once sanitized, is within the cap: still `truncated`
    monkeypatch.setattr(stewards, "DIGEST_READ_MOST", 12)
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    (ctx.cfg.conductor_dir / "nix-steward" / "DIGEST.md").write_text("# Digest\n\nand a great deal more\n")
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = (await (await get(ctx, c, d, "/v1/stewards/nix-steward", "digest=1")).json())["digest"]
            assert (got["text"], got["truncated"]) == ("# Digest\n\nan", True)
    run(go())

@pytest.mark.parametrize("bad", UNPRINTABLE)
def test_a_decision_and_a_digest_whose_time_c0_3_cannot_carry_are_left_out_and_the_detail_answers(tmp_path, monkeypatch, bad):
    # F2 of the review: the reader keeps no line so stamped; were one handed on, it is none of the decisions served, and
    # a DIGEST.md whose mtime is no such time is one that cannot be read
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); mtime = [1794090000.0]
    monkeypatch.setattr(collector, "read_digest", lambda steward_dir: stewards.Digest("# Digest\n", mtime[0], True))
    def fed(at):
        files = dict(run(ctx.sources.stewards())); nix = files["nix-steward"]
        files["nix-steward"] = replace(nix, decisions=(*nix.decisions[:-1], replace(nix.decisions[-1], at=at)))
        ctx.fleet.feed(Snapshot(ctx.clock.now(), [], "ok", ([], []), None, False, files, ctx.catalog.sessions(), ctx.catalog.hosts()))
    async def detail():
        async with client_for(build_app(ctx)) as c:
            response = await get(ctx, c, d, "/v1/stewards/nix-steward", "digest=1")
            assert response.status == 200
            return await response.json()
    fed(parse_ts(DECISIONS[0]["at"])); shown = run(detail())
    assert shown["decisions"] == DECISIONS and shown["digest"] == {"text": "# Digest\n", "at": "2026-11-07T22:20:00.000Z", "truncated": False}
    fed(bad); mtime[0] = bad
    assert run(detail()) == {**shown, "decisions": DECISIONS[1:], "digest": None}

def test_a_token_in_a_members_cell_or_a_decisions_option_or_who_is_served_masked(tmp_path):   # C3.7
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); nix = ctx.cfg.conductor_dir / "nix-steward"
    with (nix / "TOPIC.md").open("a") as f:
        f.write(f"| {TOKEN} | hera | claude |\n| {TOKEN} | {TOKEN} | {TOKEN} |\n")   # two more rows of its Members table
    with (nix / "DECISIONS.md").open("a") as f:
        f.write(f"D-4 20261107T230400Z - - opt {TOKEN} | by: {TOKEN}, asserted | post: - | mail: -\n")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, "/v1/stewards/nix-steward")).json()
            assert body["members"][3] == {"name": MASKED, "host": "hera", "harness": "claude"}
            assert body["members"][4] == {"name": MASKED, "host": MASKED, "harness": MASKED}   # each cell (M19, M34)
            assert (body["decisions"][0]["decision"], body["decisions"][0]["option"], body["decisions"][0]["by"],
                    body["decisions"][0]["who"]) == ("D-4", "opt " + MASKED, "worker", MASKED + ", asserted")
            assert TOKEN not in json.dumps(body)
    run(go())

def test_a_credential_that_straddles_a_cap_is_masked_before_the_cut(tmp_path):   # M34 of the review: sanitized, then cut
    # Cut first, a credential across the cap would lose its tail and be a shape no masker knows: half of it in clear.
    # DIGEST.md at 32 KiB, with no line end within it, so that the cut falls inside the credential's place; a row's
    # `substate_detail` at 200 characters, with a token across the cap, and with a key word and its value on two lines
    # across it, which is a credential only once the lines are joined. (A purpose at 500 is tests/test_fleet.py's.)
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    (ctx.cfg.conductor_dir / "nix-steward" / "DIGEST.md").write_text("x" * 32740 + " token " + TOKEN + " and more")
    named = ctx.catalog                                                          # the fixture's, which names the steward
    row = {"title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "status": "running", "substate": "running"}
    hera_lists(ctx, {**row, "id": ARES, "substate_detail": "w " * 90 + TOKEN},
               {**row, "id": NIX, "substate_detail": "w " * 85 + "deploy --password\nhunter2hunter2abc"})
    listing, ctx.catalog = ctx.catalog, named
    async def go():
        async with client_for(build_app(ctx)) as c:
            digest = (await (await get(ctx, c, d, "/v1/stewards/nix-steward", "digest=1")).json())["digest"]
            assert (digest["text"], digest["truncated"]) == ("x" * 32740 + " token ghp_⟨masked 44⟩C3", True)
            assert len(digest["text"].encode()) == collector.DIGEST_MOST
            ctx.catalog = listing
            ares, nix = (await (await get(ctx, c, d, "/v1/sessions", f"ids={ARES},{NIX}")).json())["sessions"]
            assert ares["doing"] == "w " * 90 + MASKED and len(ares["doing"]) == 199
            assert nix["doing"] == "w " * 85 + "deploy --password hunt⟨masked…" and len(nix["doing"]) == 200   # the mask, cut
    run(go())

def test_a_token_where_a_decisions_q_id_and_letter_stand_is_served_masked_too(tmp_path):      # C3.7
    # the reader keeps whatever word stands in a q-id's or a letter's place; `-` is still null, and a q-id as it is
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    with (ctx.cfg.conductor_dir / "nix-steward" / "DECISIONS.md").open("a") as f:
        f.write(f"D-4 20261107T230400Z {TOKEN} {TOKEN} opt | by: steward default | post: - | mail: -\n")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, "/v1/stewards/nix-steward")).json()
            assert [(x["decision"], x["q_id"], x["letter"]) for x in body["decisions"]] == [
                ("D-4", MASKED, MASKED), ("D-3", None, None), ("D-2", "nix-3", "B"), ("D-1", "nix-1", "A")]
            assert TOKEN not in json.dumps(body)
    run(go())

@pytest.mark.parametrize("path,query,refused", [
    ("/v1/stewards/ares-1", "", (404, "not_a_steward")), ("/v1/stewards/zzz-steward", "", (404, "not_a_steward")),
    ("/v1/stewards/director", "", (404, "not_a_steward")), ("/v1/stewards/ops", "digest=1", (404, "not_a_steward")),
    ("/v1/stewards/nix-steward", "digest=2", (400, "malformed")), ("/v1/stewards/nix-steward", "digest=1&x=1", (400, "malformed")),
    ("/v1/stewards/nix-steward", "x=1", (400, "malformed")), ("/v1/stewards/nix-steward", "digest=1&digest=1", (400, "malformed")),
    ("/v1/stewards/nix-steward", "digest", (400, "malformed")), ("/v1/stewards/nix-steward", "digest=%31", (400, "malformed")),
    ("/v1/stewards/zzz-steward", "digest=2", (400, "malformed"))])               # the query is checked first
def test_the_steward_details_refusals(tmp_path, path, query, refused):
    # each (status, error.code); and thirty-one of them spend nothing: the next good read answers 200 (32 requests a
    # case, under the address limiter's 60 at once). `conductor status` names the director and a conductor that is
    # neither beside the steward: each is a conductor, and no steward.
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    ctx.catalog = listed_catalog(ctx, [{"name": "director"}, NIX_ROW, {"name": "ops"}], director_row())
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(31):
                response = await get(ctx, c, d, path, query)
                assert (response.status, (await response.json())["error"]["code"]) == refused
            assert (await get(ctx, c, d, "/v1/stewards/nix-steward")).status == 200
    run(go())

def test_with_no_catalog_no_steward_is_named_and_there_is_no_head_beside_the_get(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)                                      # no catalog: nothing names a steward
    async def unnamed():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(ctx, c, d, "/v1/stewards/nix-steward", "digest=1")) == (404, NOT_A_STEWARD)
    run(unnamed())
    ctx = make_ctx(tmp_path / "fleet", with_fixture_fleet=True); d = enrol(ctx)
    async def head():
        async with client_for(build_app(ctx)) as c:
            assert (await get(ctx, c, d, "/v1/stewards/nix-steward", method="HEAD")).status == 404   # no HEAD beside the GET
    run(head())

def test_a_steward_whose_files_cannot_be_read_is_served_with_nulls(tmp_path):    # Review Focus 5
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    ctx.catalog = listed_catalog(ctx, [NIX_ROW, {"name": "ares-steward"}])       # named by conductor status, with no directory
    nix = ctx.cfg.conductor_dir / "nix-steward"
    (nix / "STATUS").write_text("20261107T2219"); (nix / "TOPIC.md").write_text("# +nix-config\n")
    (nix / "steward-state.json").write_text('{"text_version": 1, "paused": true}'); (nix / "DIGEST.md").write_bytes(b"\xff\xfe")
    async def go():
        async with client_for(build_app(ctx)) as c:
            ares = await (await get(ctx, c, d, "/v1/stewards/ares-steward", "digest=1")).json()
            assert (ares["conductor"]["steward"], ares["members"], ares["decisions"], ares["digest"]) == (STEWARD_KEYS, [], [], None)
            got = await (await get(ctx, c, d, "/v1/stewards/nix-steward", "digest=1")).json()
            assert (got["conductor"]["steward"], got["members"], got["digest"]) == (STEWARD_KEYS, [], None) and len(got["decisions"]) == 3
    run(go())

def test_the_detail_budget_is_the_session_details_too(tmp_path, monkeypatch):
    # thirty steward details, then a session detail of the same device: 429 `rate_limited`; and so is a steward's, which
    # then reads no DIGEST.md
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d1 = enrol(ctx); d2 = enrol(ctx, 3, 4); read = []
    ctx.run = fake_runner({OUT: {"content": SAID, "content_version": "v"}}, [])
    kept = collector.read_digest
    monkeypatch.setattr(collector, "read_digest", lambda steward_dir: read.append(steward_dir.name) or kept(steward_dir))
    (ctx.cfg.conductor_dir / "nix-steward" / "DIGEST.md").write_text("# Digest\n")
    wait = (429, {"code": "rate_limited", "reason": "Too many requests: wait 2 s.", "args": {"n": 2}, "retry_after_s": 2})
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(30):
                assert (await get(ctx, c, d1, "/v1/stewards/nix-steward")).status == 200
            assert await refusal(await get(ctx, c, d1, f"/v1/sessions/{ARES}")) == wait
            assert await refusal(await get(ctx, c, d1, "/v1/stewards/nix-steward", "digest=1")) == wait and read == []
            assert (await get(ctx, c, d1, "/v1/sessions", f"ids={ARES}")).status == 200          # the fourth budget, untouched
            assert (await get(ctx, c, d2, "/v1/stewards/nix-steward", scalar=3)).status == 200   # the other device's own
            ctx.clock.advance(2)
            body = await (await get(ctx, c, d1, "/v1/stewards/nix-steward", "digest=1")).json()
            assert body["digest"]["text"] == "# Digest\n" and read == ["nix-steward"]            # one read for the one asked
            assert (await get(ctx, c, d1, f"/v1/sessions/{ARES}")).status == 429                 # which spent what two seconds gave
    run(go())

def test_a_positron_stewards_purpose_members_and_decisions_are_served_whole(tmp_path, caplog):   # C1.6
    # the steward's session listed in the group "Positron": conductor.steward.purpose, members, decisions and DIGEST.md as
    # any steward's, its session marked `positron` in the snapshot; and no log line holds any of them
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    row = {"id": NIX, "title": "conductor-nix-steward", "group": "Positron", "tool": "claude", "status": "waiting",
           "conductor_name": "nix-steward"}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(
        {("list",): [row], ("conductor", "status"): {"enabled": True, "conductors": [NIX_ROW]}}, []))
    run(catalog.refresh_local()); run(catalog.refresh_conductors()); ctx.catalog = catalog
    (ctx.cfg.conductor_dir / "nix-steward" / "DIGEST.md").write_text("# Digest\n\nThe pin holds until Friday.\n")
    purpose = "Keep every host's Nix configuration building and pinned (John, in this pane, 20261107T213000Z)"
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(ctx, c, d, "/v1/stewards/nix-steward", "digest=1")).json()
            fleet = await (await get(ctx, c, d, "/v1/fleet")).json()
            assert [(row["id"], row["positron"]) for row in fleet["sessions"]] == [(NIX, True)]
            assert body["conductor"] == fleet["conductors"][0] and body["conductor"]["session_id"] == NIX
            assert (body["conductor"]["steward"]["purpose"], body["members"], body["decisions"]) == (purpose, MEMBERS, DECISIONS)
            assert body["digest"]["text"] == "# Digest\n\nThe pin holds until Friday.\n"
    run(go())
    assert not any(word in caplog.text for word in ("Keep every host", "nix-worker-1", "follow unstable", "until Friday"))
