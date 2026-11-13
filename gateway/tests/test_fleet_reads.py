# gateway/tests/test_fleet_reads.py
# The fleet's two session reads (C3.7, CC-53, CC-54; C3.2's fourth and fifth budgets): the on-screen read,
# `GET /v1/sessions?ids=`, and a session's detail, `GET /v1/sessions/{session_id}`, each served from the said read's
# cache and the session's row.
import asyncio
import json
import logging
import pytest
from agent_inbox.api import fleet as fleet_api
from agent_inbox.api.app import build_app
from agent_inbox.clock import parse_ts, ts
from agent_inbox.limits import AddressLimiter
from agent_inbox.readers import said
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.run import RunResult
from tests.helpers import (ARES, CTX_NOW, LEDGER, NIX, POSITRON, client_for, contract_blocks, enrol, fake_runner,
                           make_ctx, run, session_item, signed, until)
from tests.test_reads import ANDORIA, CLIO, MALFORMED, listed_catalog, refusal, remote_catalog

SAID = "Pushed a59751f: the ledger check now reads both archive formats."
LEDGER_ROW = {"id": LEDGER, "title": "ledger-semantics", "tool": "claude", "group": "my-sessions", "status": "running",
              "substate": "background-work", "last_activity_at": "2026-11-12T22:19:01Z",
              "background_work": {"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s"}}
OUT = ("session", "output")
NOT_LISTED = {"code": "session_not_listed", "reason": "Session not listed.", "args": {}, "retry_after_s": None}
ARCHIVED = "aaaaaaa1-1794000001"  # a session hera lists `archived`
TOKEN = "ghp_" + "A1b2C3d4" * 5  # a GitHub token's shape, which the sanitizer masks as `ghp_⟨masked 44⟩C3d4`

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

def test_the_onscreen_read_serves_c3_7s_example_from_its_cache(tmp_path):        # ruling 20
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); calls = []
    ctx.catalog = listed_catalog(ctx, [], LEDGER_ROW)    # on hera here: only a hera row carries background_work (see the open items)
    ctx.run = fake_runner({("session", "output"): {"content": SAID + "\n\nNext: the index.", "content_version": "v1",
                                                   "timestamp": "2026-11-12T21:39:12Z"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.clock.t = parse_ts("2026-11-12T22:19:40.000Z"); await get(ctx, c, d, "/v1/sessions", f"ids={LEDGER}")
            ctx.clock.t = parse_ts("2026-11-12T22:20:05.000Z")
            body = await (await get(ctx, c, d, "/v1/sessions", f"ids={LEDGER},ffffffff-1,{LEDGER}")).json()
            assert body == json.loads(contract_blocks("3.7")[0]) and len(calls) == 1      # an unknown id left out, each once
            assert list(body) == ["sessions", "at"] and list(body["sessions"][0]) == ["id", "said", "said_at", "doing", "as_of"]
    run(go())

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
    ctx.addresses = AddressLimiter(burst=200)   # 64 requests from one address at a standing clock: its 60 at once are not what this test counts
    ctx.run = fake_runner({("session", "output"): {"content": SAID, "content_version": "v"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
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
            assert len(calls) == 1
            detail = await (await get(ctx, c, d, f"/v1/sessions/{ANDORIA}")).json()   # and the detail waits no longer
            assert (detail["said"], detail["last_response"], detail["as_of"]) == (None, None, None) and len(calls) == 1
            release.set(); await until(lambda: ctx.fleet.said.in_flight() == 0, timeout=60)
            body = await (await get(ctx, c, d, "/v1/sessions", f"ids={ANDORIA}")).json()
            assert body["sessions"][0]["said"] == SAID and len(calls) == 1
    run(go())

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
