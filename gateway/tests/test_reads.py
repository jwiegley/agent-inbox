# gateway/tests/test_reads.py
from agent_inbox.model import blank_item
from agent_inbox.store import put_item
from agent_inbox.readers.run import RunResult
from agent_inbox.api.app import build_app
from tests.helpers import run, client_for, signed, make_ctx, enrol, fake_runner

NOW = 1794090010

def add(ctx, n, positron=False, state="open"):
    item = blank_item(f"qna:{n:012x}", "poll", "menu")
    item.update(since="2026-11-07T22:08:10.000Z", ask=f"Ship build {n}?", context="the whole context", positron=positron, state=state,
                stream="rest" if state == "open" else None,
                reason=None if state == "open" else {"code": "answered", "text": "Answered 1 · 9 s", "at": "2026-11-07T22:19:00.000Z"})
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def get(c, d, path, query=""):
    return signed(c, "GET", path, query=query, keyid=d + ".sig", scalar=1, created=NOW)

def test_open_ids_and_one(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, 1); add(ctx, 2, positron=True); add(ctx, 3, state="answered")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/items", "state=open")).json()
            assert [i["id"] for i in body["items"]] == ["qna:000000000001", "qna:000000000002"] and body["head"] == 5
            assert body["items"][1]["withheld"] and body["items"][1]["ask"] is None and body["items"][0]["context"] is None
            body = await (await get(c, d, "/v1/items", "ids=qna:000000000002")).json()
            assert body["items"][0]["ask"] == "Ship build 2?" and body["items"][0]["withheld"] is False and body["items"][0]["context"] is None
            body = await (await get(c, d, "/v1/items/qna:000000000002")).json()
            assert body["item"]["context"] == "the whole context"
            r = await get(c, d, "/v1/items/qna:00000000000f")
            assert (r.status, (await r.json())["error"]["code"]) == (404, "not_found")
    run(go())

def test_history_searches_positron_text_but_withholds_it(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, 4, positron=True, state="answered"); add(ctx, 5, state="answered")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/history", "since=2026-11-07T00:00:00.000Z&q=build%204&limit=100")).json()
            assert [i["id"] for i in body["items"]] == ["qna:000000000004"] and body["items"][0]["ask"] is None
    run(go())

def test_pane_is_masked_and_paced(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    calls = []
    ctx.run = fake_runner({("session", "output"): {"success": True, "role": "pane",
        "content": "\x1b[1mBuild\x1b[0m ghp_" + "A1b2C3d4" * 5 + "\nline 2"}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/sessions/0a1b2c3d-1794000000/pane")).json()
            assert body["text"] == "Build ghp_⟨masked 44⟩C3d4\nline 2" and body["lines"] == 2
            assert calls[0][0][1:] == ["session", "output", "--pane", "--json", "0a1b2c3d-1794000000"]
            r = await get(c, d, "/v1/sessions/0a1b2c3d-1794000000/pane")
            assert (r.status, (await r.json())["error"]["code"]) == (429, "rate_limited")
            r = await get(c, d, "/v1/sessions/ffffffff-1794000000/pane")
            assert (await r.json())["error"]["code"] == "not_found"
    run(go())

def test_fleet_lists_conductors(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/fleet")).json()
            (nix,) = [x for x in body["conductors"] if x["name"] == "nix-steward"]
            assert (nix["role"], nix["answers_enabled"], nix["text_version"], nix["chat_id"]) == (
                "steward", True, 1, "chat:5e6f7a8b-1794003600")
    run(go())


# Beyond the brief's four: the item reads' queries and forms (C3.2, C1.6), the device's pacing of item and pane reads
# (§13.9, C3.2), the history's bound, order, pages and search, the chat messages' order and pages (CC-21), the pane's
# host, call, failures and lines, the fleet's conductors (CC-22), the context's runner and the fixture fleet.

import base64
import json
import re
from urllib.parse import quote
import pytest
from agent_inbox.clock import parse_ts
from agent_inbox.limits import TokenBucket
from agent_inbox.model import blank_message, option, snapshot, summary_tag
from agent_inbox.readers.catalog import Catalog
from agent_inbox.readers.run import run_json
from agent_inbox.readers.stewards import StewardReader
from agent_inbox.store import events_after, get_item, head_seq, history_page, put_message
from tests.fakes import FIXTURES
from tests.helpers import CTX_NOW, enrol_web, fixture_catalog, fixture_sources, session_item

MALFORMED = {"code": "malformed", "reason": "Malformed request.", "args": {}, "retry_after_s": None}
UNKNOWN_TAG = {"code": "unknown_tag", "reason": "No item for that notification.", "args": {}, "retry_after_s": None}
AT = "2026-11-07T22:19:00.000Z"  # when the closed items below left the stream, unless they say otherwise
PANE = "/v1/sessions/0a1b2c3d-1794000000/pane"  # the fixture fleet's ares-pipeline, on hera
ANDORIA, CLIO = "1a2b3c4d-1794000001", "2b3c4d5e-1794000002"  # sessions of two remotes, the second unreachable
CHAT = "chat:0a1b2c3d-1794000000"
JOHN = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"  # a message id of John's
EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
NIX_ROW = json.loads((FIXTURES / "conductor_status.json").read_text())["conductors"][0]


def item(n, host="hera", **fields):
    """The brief's open poll `n`, asked on `host`, with `fields` changed."""
    made = blank_item(f"qna:{n:012x}", "poll", "menu", host)
    made.update(since="2026-11-07T22:08:10.000Z", ask=f"Ship build {n}?", context="the whole context", stream="rest")
    made.update(fields)
    return made


def closed(n, at=AT, **fields):
    """Poll `n` answered, out of the stream since `at`."""
    return item(n, state="answered", stream=None, reason={"code": "answered", "text": "Answered 1 · 9 s", "at": at},
                **fields)


def keep(ctx, *items):
    return [put_item(ctx.db, made, float(NOW), ctx.tag_key) for made in items]


def read(c, device, path, query="", scalar=1, method="GET"):
    return signed(c, method, path, query=query, keyid=device + ".sig", scalar=scalar, created=NOW)


async def refusal(response):
    return response.status, (await response.json())["error"]


def said(sender, message_id, text, at):
    message = blank_message(CHAT, message_id, sender, at)
    message.update(text=text)
    return message


def b64(text):
    return base64.urlsafe_b64encode(text.encode()).rstrip(b"=").decode()


# The item reads (C3.2, C1.6).

def test_the_open_items_are_snapshots_of_every_item_not_done_with_read_with_the_head(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)                                    # seq 1 and 2
    keep(ctx, item(1), item(2, positron=True), item(3, state="held", stream=None), closed(4),
         item(5, state="uncertain", reason={"code": "uncertain", "text": "Uncertain: check the session", "at": AT}))
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/items", "state=open")).json()
            assert list(body) == ["items", "head"] and body["head"] == head_seq(ctx.db) == 7
            assert body["items"] == [snapshot(get_item(ctx.db, f"qna:{n:012x}")) for n in (1, 2, 3, 5)]
            assert body["items"][1]["withheld"] and body["items"][1]["options"] is None
            assert all(made["context"] is None for made in body["items"])
    run(go())

def test_ids_serves_the_rows_text_set_without_the_context_in_the_order_asked_each_once(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    keep(ctx, item(1), item(2, positron=True, options=[option("1", "Ship it")]), closed(3, positron=True))
    async def go():
        async with client_for(build_app(ctx)) as c:
            query = "ids=" + ",".join(f"qna:{n:012x}" for n in (3, 1, 3, 15, 2))
            body = await (await get(c, d, "/v1/items", query)).json()
            assert body == {"items": [{**get_item(ctx.db, f"qna:{n:012x}"), "context": None} for n in (3, 1, 2)]}
            assert [(made["withheld"], made["ask"]) for made in body["items"]] == [
                (False, "Ship build 3?"), (False, "Ship build 1?"), (False, "Ship build 2?")]
            assert body["items"][2]["options"][0]["label"] == "Ship it"
            fifty = "ids=" + ",".join(f"qna:{n:012x}" for n in range(1, 51))  # CC-24's most
            body = await (await get(c, d, "/v1/items", fifty)).json()
            assert [made["id"] for made in body["items"]] == [f"qna:{n:012x}" for n in (1, 2, 3)]
    run(go())

def test_one_item_is_served_whole_a_positron_ones_text_and_context_with_it(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    (stored,) = keep(ctx, closed(2, positron=True, options=[option("1", "Ship it")]))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await (await get(c, d, "/v1/items/qna:000000000002")).json() == {"item": stored}
    run(go())
    assert (stored["withheld"], stored["ask"], stored["context"]) == (False, "Ship build 2?", "the whole context")

@pytest.mark.parametrize("query", [
    "", "state=closed", "state=open&state=open", "state=open&ids=qna:000000000001", "ids=", "ids=qna:000000000001,",
    "ids=,qna:000000000001", "ids=qna:000000000001&ids=qna:000000000002",
    "ids=" + ",".join(f"qna:{n:012x}" for n in range(1, 52))])
def test_an_items_query_that_names_neither_both_one_twice_or_more_than_50_ids_is_malformed(tmp_path, query):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(c, d, "/v1/items", query)) == (400, MALFORMED)
    run(go())

def test_item_reads_are_paced_for_each_device_at_30_a_minute_and_a_malformed_one_spends_nothing(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    e = enrol(ctx, 4)  # active: the first device approves it (Task 31)
    keep(ctx, item(1))
    reads = [("/v1/items", "state=open"), ("/v1/items", "ids=qna:000000000001"), ("/v1/items/qna:000000000001", ""),
             ("/v1/items/qna:00000000000f", "")]
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(3):  # refused before it is paced
                assert (await get(c, d, "/v1/items", "state=shut")).status == 400
            assert [(await get(c, d, *reads[n % 4])).status for n in range(30)] == [200, 200, 200, 404] * 7 + [200, 200]
            assert await refusal(await get(c, d, "/v1/items", "state=open")) == (429, {
                "code": "rate_limited", "reason": "Too many requests: wait 2 s.", "args": {"n": 2}, "retry_after_s": 2})
            assert (await read(c, e, "/v1/items/qna:000000000001", scalar=4)).status == 200  # each device its own
            ctx.clock.advance(1.999)
            assert (await get(c, d, "/v1/items/qna:000000000001")).status == 429
            ctx.clock.advance(0.001)  # one read more every 2 s
            assert (await get(c, d, "/v1/items/qna:000000000001")).status == 200
            assert (await get(c, d, "/v1/items/qna:000000000001")).status == 429
    run(go())


# The read by tag (C3.2, CC-84; the design of 2026-11-16, 5.6 row 17).

def test_a_tag_finds_its_item_in_any_state_as_a_snapshot_and_never_a_positron_items_words(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    stored = keep(ctx, item(1), closed(2), item(3, positron=True, options=[option("1", "Ship it")]))
    async def go():
        async with client_for(build_app(ctx)) as c:
            for made in stored:
                body = await (await get(c, d, "/v1/items", "tag=" + made["tag"])).json()
                assert body == {"item": snapshot(get_item(ctx.db, made["id"]))}, made["id"]
            assert body["item"]["withheld"] is True and body["item"]["options"] is None      # E27: the snapshot form
            assert body["item"]["context"] is None and "Ship build 3?" not in json.dumps(body)
            for tag in ("0" * 16, summary_tag(ctx.tag_key)):                                 # no item's; the summary's
                assert await refusal(await get(c, d, "/v1/items", "tag=" + tag)) == (404, UNKNOWN_TAG)
    run(go())


@pytest.mark.parametrize("query", [
    "tag=", "tag=0123456789abcde", "tag=0123456789abcdef0", "tag=0123456789ABCDEF", "tag=qna:000000000001",
    "tag=0123456789abcdef&tag=0123456789abcdef", "tag=0123456789abcdef&state=open",
    "tag=0123456789abcdef&ids=qna:000000000001"])
def test_a_tag_out_of_form_or_beside_state_or_ids_is_malformed(tmp_path, query):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(c, d, "/v1/items", query)) == (400, MALFORMED)
    run(go())


def test_a_read_by_tag_spends_an_item_read_and_a_malformed_one_none(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    (made,) = keep(ctx, item(1))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await refusal(await get(c, d, "/v1/items", "tag=x")))[0] == 400
            for _ in range(29):
                assert (await get(c, d, "/v1/items", "tag=" + made["tag"])).status == 200
            assert (await get(c, d, "/v1/items", "tag=" + "0" * 16)).status == 404           # the 30th: it spent one
            r = await get(c, d, "/v1/items", "state=open")
            assert (r.status, (await r.json())["error"]["code"]) == (429, "rate_limited")    # the item reads' budget
    run(go())


def test_the_web_mode_serves_the_read_by_tag_to_a_browser_as_the_addresses_mode_does(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol_web(ctx)                                # its one key signs it
    (made,) = keep(ctx, item(1, positron=True))
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/items", "tag=" + made["tag"])
            assert (r.status, await r.json()) == (200, {"item": snapshot(get_item(ctx.db, made["id"]))})
            assert await refusal(await get(c, d, "/v1/items", "tag=" + "0" * 16)) == (404, UNKNOWN_TAG)
    run(go())


def test_a_buckets_wait_is_above_nothing_exactly_while_it_holds_no_token():
    bucket = TokenBucket(7, 1)  # 7 a minute leaves a part of a millisecond's earning, which 30 and 60 never do
    assert bucket.take(CTX_NOW) and bucket.wait_s(CTX_NOW) == 8.572
    assert (bucket.wait_s(CTX_NOW + 8.571), bucket.can_take(CTX_NOW + 8.571)) == (0.001, False)
    assert (bucket.wait_s(CTX_NOW + 8.572), bucket.can_take(CTX_NOW + 8.572)) == (0.0, True)


# The pane (C3.2, §6.9).

def remote_catalog(ctx, conductors=()):
    """A catalog of hera's fixture sessions, ANDORIA on andoria-08 and CLIO on clio, whose last listing failed, and of
    `conductors` as agent-deck's rows."""
    rows = json.loads((FIXTURES / "catalog_list.json").read_text())
    replies = {("list",): rows, ("remote", "list"): [{"name": "andoria-08"}, {"name": "clio"}],
               ("remote", "sessions", "andoria-08"): {"sessions": [{**rows[0], "id": ANDORIA}], "errors": []},
               ("remote", "sessions", "clio"): {"sessions": [{**rows[0], "id": CLIO}], "errors": []},
               ("conductor", "status"): {"conductors": list(conductors)}}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    run(catalog.refresh_local())
    run(catalog.refresh_remotes())
    replies[("remote", "sessions", "clio")] = {"sessions": [], "errors": [{"name": "clio", "error": "ssh: timed out"}]}
    run(catalog.refresh_remotes())
    run(catalog.refresh_conductors())
    ctx.catalog = catalog

def test_pane_reads_are_one_a_second_and_30_a_minute_for_each_device_apart_from_its_item_reads(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    ctx.run = fake_runner({("session", "output"): {"success": True, "role": "pane", "content": "$ make test"}}, [])
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await get(c, d, PANE)).status == 200  # at 0 s
            ctx.clock.advance(0.5)
            assert await refusal(await get(c, d, PANE)) == (429, {
                "code": "rate_limited", "reason": "Too many requests: wait 1 s.", "args": {"n": 1}, "retry_after_s": 1})
            assert [(await get(c, d, "/v1/items", "state=open")).status for _ in range(30)] == [200] * 30
            ctx.clock.advance(0.5)
            statuses = []
            for _ in range(59):  # at 1 s to 59 s
                statuses.append((await get(c, d, PANE)).status)
                ctx.clock.advance(1)
            assert statuses == [200] * 58 + [429]  # a burst of 30, then one every 2 s
            assert (await get(c, d, PANE)).status == 200  # at 60 s
    run(go())

def test_a_remote_sessions_pane_is_read_through_its_remote_and_a_down_hosts_not_at_all(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx); remote_catalog(ctx)
    calls = []
    async def runner(argv, *, stdin=None, timeout, env=None):
        calls.append((argv, timeout))
        ctx.clock.advance(2)  # the capture takes its time
        return RunResult(0, {"success": True, "role": "pane", "content": "remote\n"}, 1, "0" * 64, False)
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(c, d, f"/v1/sessions/{CLIO}/pane")) == (503, {
                "code": "host_unreachable", "reason": "clio unreachable: answer when it is back.",
                "args": {"host": "clio"}, "retry_after_s": None})
            assert calls == []
            body = await (await get(c, d, f"/v1/sessions/{ANDORIA}/pane")).json()  # the refusal spent no pacing
            assert (body["text"], body["lines"], body["captured_at"]) == ("remote\n", 1, "2026-11-07T22:20:12.000Z")
            assert (await get(c, d, PANE)).status == 200
    run(go())
    deck = ctx.cfg.agent_deck
    assert calls == [([deck, "remote", "andoria-08", "session", "output", "--pane", "--json", ANDORIA], 30),
                     ([deck, "session", "output", "--pane", "--json", "0a1b2c3d-1794000000"], 15)]

@pytest.mark.parametrize("result", [
    RunResult(1, None, 0, EMPTY_SHA256, False),  # agent-deck failed
    RunResult(None, None, 0, EMPTY_SHA256, True),  # it timed out
    RunResult(0, {"success": True, "role": "pane"}, 2, "0" * 64, False),  # it gave no text
    RunResult(0, ["$ make test"], 2, "0" * 64, False)])  # it gave no object
def test_a_pane_that_could_not_be_captured_is_answered_as_its_host_unreachable(tmp_path, result):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    async def runner(argv, *, stdin=None, timeout, env=None):
        return result
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(c, d, PANE)) == (503, {
                "code": "host_unreachable", "reason": "hera unreachable: answer when it is back.",
                "args": {"host": "hera"}, "retry_after_s": None})
    run(go())

@pytest.mark.parametrize("content,text,lines", [
    ("", "", 0), ("one line", "one line", 1), ("two\nlines\n", "two\nlines\n", 2),
    ("\x1b]0;a title\x07zero\U0000200bwidth\r\nCR\rends", "zerowidth\nCR\nends", 3),
    ("one\U00002028row", "one\U00002028row", 1)])  # a pane's rows end with LF, and the sanitizer keeps U+2028
def test_the_pane_is_its_capture_cleaned_with_its_session_its_time_and_its_lines(tmp_path, content, text, lines):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.clock.advance(0.25)
    ctx.run = fake_runner({("session", "output"): {"success": True, "role": "pane", "content": content}}, [])
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/sessions/9b8a7c6d-1794005000/pane")).json()  # a Positron session's
            assert list(body) == ["session_id", "text", "captured_at", "lines"]
            assert body == {"session_id": "9b8a7c6d-1794005000", "text": text,
                            "captured_at": "2026-11-07T22:20:10.250Z", "lines": lines}
    run(go())

def test_a_session_the_catalog_does_not_list_has_no_pane_and_a_head_request_reads_none(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def runner(argv, *, stdin=None, timeout, env=None):
        raise AssertionError("nothing is run")
    ctx.run = runner
    async def unknown():
        async with client_for(build_app(ctx)) as c:  # no catalog: no session is known
            assert (await refusal(await get(c, d, PANE)))[0] == 404
    run(unknown())
    ctx.catalog = fixture_catalog(ctx.cfg, ctx.clock)
    async def head():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, PANE, method="HEAD")).status == 404
    run(head())


# The history (C3.2, §5.4).

def test_the_history_is_the_items_out_of_the_stream_with_a_reason_newest_first_from_since(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    keep(ctx, closed(1, "2026-11-06T23:59:59.999Z"), closed(2, "2026-11-07T00:00:00.000Z"), closed(3),
         closed(4, positron=True), closed(5, "2026-11-07T10:00:00.000Z"), item(6),
         item(7, state="uncertain", reason={"code": "uncertain", "text": "Uncertain: check the session", "at": AT}),
         item(8, state="held", stream=None))
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/history", "since=2026-11-07T00:00:00.000Z")).json()
            assert list(body) == ["items", "next_cursor", "head"]
            assert (body["next_cursor"], body["head"]) == (None, head_seq(ctx.db))
            assert body["items"] == [snapshot(get_item(ctx.db, f"qna:{n:012x}")) for n in (4, 3, 5, 2)]
            assert body["items"][0]["withheld"] and body["items"][0]["ask"] is None
            body = await (await get(c, d, "/v1/history")).json()  # no since: no bound
            assert [made["id"] for made in body["items"]] == [f"qna:{n:012x}" for n in (4, 3, 5, 2, 1)]
    run(go())

def test_the_history_pages_by_its_cursor_with_or_without_a_search_and_ends_with_none(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    ats = ("2026-11-07T22:19:00.000Z", "2026-11-07T22:19:00.000Z", "2026-11-07T21:00:00.000Z",
           "2026-11-07T23:00:00.000Z", "2026-11-07T21:00:00.000Z")
    keep(ctx, *(closed(n, at, ask=("Ship" if n % 2 else "Hold") + f" build {n}?") for n, at in enumerate(ats, 1)))
    async def pages(c, query, limit):
        found, cursor = [], None
        while True:
            body = await (await get(c, d, "/v1/history", f"{query}&limit={limit}"
                                    + ("" if cursor is None else f"&cursor={cursor}"))).json()
            found.append([made["id"][-1] for made in body["items"]])
            if (cursor := body["next_cursor"]) is None:
                return found
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await pages(c, "since=2026-11-07T00:00:00.000Z", 2) == [["4", "2"], ["1", "5"], ["3"]]
            assert await pages(c, "q=ship", 1) == [["1"], ["5"], ["3"]]
            assert await pages(c, "q=ship", 3) == [["1", "5", "3"]]
    run(go())

def test_the_history_serves_100_items_unless_asked_for_more_and_200_at_most(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    keep(ctx, *(closed(n) for n in range(1, 202)))
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await (await get(c, d, "/v1/history")).json()
            assert len(first["items"]) == 100 and first["next_cursor"] is not None
            most = await (await get(c, d, "/v1/history", "limit=200")).json()
            rest = await (await get(c, d, "/v1/history", f"limit=200&cursor={most['next_cursor']}")).json()
            assert (len(most["items"]), [made["id"] for made in rest["items"]], rest["next_cursor"]) == (
                200, ["qna:000000000001"], None)
    run(go())

@pytest.mark.parametrize("query", [
    "limit=0", "limit=201", "limit=ten", "limit=1&limit=2", "since=yesterday", "since=2026-11-07T00:00:00Z",
    "since=2026-11-07T00:00:00.000Z&since=2026-11-07T00:00:00.000Z", "q=a&q=b", "cursor=", "cursor=!!",
    "cursor=a&cursor=b", "cursor=" + b64("[1, 2]"), "cursor=" + b64("{}"), "cursor=" + b64(json.dumps([AT])),
    "cursor=" + b64(json.dumps(["at noon", "qna:000000000001"])), "cursor=" + b64(json.dumps([AT, 1]))])
def test_a_history_query_out_of_its_bounds_is_malformed(tmp_path, query):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(c, d, "/v1/history", query)) == (400, MALFORMED)
    run(go())

def test_the_history_search_folds_case_and_reads_every_text_of_the_item_and_none_of_its_keys(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    keep(ctx, closed(1, ask="Déployer le noyau ?"), closed(2, context="the WHOLE story of ÉTÉ"),
         closed(3, positron=True, ask="Rotate the signing key?"), closed(4, host="clio"),
         closed(5, options=[option("1", "Merge it now"), option("2", "Rename the Straße")]))
    async def found(c, q):
        body = await (await get(c, d, "/v1/history", "q=" + quote(q))).json()
        return [made["id"][-1] for made in body["items"]]
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await found(c, "DÉPLOYER") == ["1"]
            assert await found(c, "whole story of été") == ["2"]  # the context, which no snapshot carries
            assert await found(c, "SIGNING KEY") == ["3"]  # a Positron item's text, searched on hera
            assert await found(c, "clio") == ["4"] and await found(c, "qna:000000000002") == ["2"]
            assert await found(c, "merge IT") == ["5"] and await found(c, "STRASSE") == ["5"]  # folded, not lowered
            assert await found(c, "escapes") == [] and await found(c, "positron") == []  # keys, and no text
            assert await found(c, "") == ["5", "4", "3", "2", "1"]
    run(go())

def test_history_page_gives_whole_items_and_a_base64url_cursor_that_it_alone_reads(store):
    for n, at in ((1, AT), (2, AT), (3, "2026-11-07T21:00:00.000Z")):
        put_item(store, closed(n, at), float(NOW), bytes(range(32)))
    (first,), cursor = history_page(store, 0.0, None, 1, None)
    assert (first["id"], first["context"]) == ("qna:000000000002", "the whole context")
    assert re.fullmatch(r"[A-Za-z0-9_-]+", cursor)
    (second,), after = history_page(store, 0.0, None, 1, cursor)
    assert second["id"] == "qna:000000000001" and history_page(store, 0.0, None, 1, cursor)[1] == after
    assert history_page(store, parse_ts(AT) + 0.001, None, 5, None) == ([], None)
    assert history_page(store, parse_ts(AT), "build 3", 5, None) == ([], None)  # 3 left the stream before since
    for bad in ("", "not a cursor", cursor + "!", cursor[:4] + "****" + cursor[4:]):  # base64url and nothing else
        with pytest.raises(ValueError):
            history_page(store, 0.0, None, 1, bad)


# The chat messages (C3.2, CC-21).

def test_chat_messages_are_served_newest_first_by_when_each_was_written_with_their_text(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    turn = f"turn:app:{d}:{JOHN}"
    asked = put_message(ctx.db, said("agent", None, "Which file?", "2026-11-07T22:00:00.000Z"), NOW, "disc:1", True)
    john = put_message(ctx.db, said("john", JOHN, "File 2.", "2026-11-07T22:01:00.000Z"), NOW, turn, True)
    reply = put_message(ctx.db, said("agent", None, "Done.", "2026-11-07T22:02:00.000Z"), NOW, f"reply:{turn}", True)
    tied = put_message(ctx.db, said("agent", None, "Also done.", "2026-11-07T22:02:00.000Z"), NOW, "reply:2", True)
    john = put_message(ctx.db, {**john, "delivery": {"state": "replied"}}, NOW, turn, True)  # changed after the reply
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, f"/v1/chats/{CHAT}/messages")).json()
            assert body == {"messages": [tied, reply, john, asked], "more": False}
    run(go())
    assert john["seq"] > tied["seq"] > reply["seq"]
    assert all(message["withheld"] is False and message["text"] for message in (tied, reply, john, asked))
    assert all(e["data"]["text"] is None for e in events_after(ctx.db, 0, 100) if e["type"] == "message")

def test_chat_messages_page_back_from_a_messages_seq_and_from_one_it_had_before_a_change(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    m1, m2, m3, m4 = (put_message(ctx.db, said("agent", None, f"Message {n}.", f"2026-11-07T22:0{n}:00.000Z"), NOW,
                                  f"disc:{n}", False) for n in (1, 2, 3, 4))
    async def page(c, query):
        return await (await get(c, d, f"/v1/chats/{CHAT}/messages", query)).json()
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await page(c, "limit=2") == {"messages": [m4, m3], "more": True}
            assert await page(c, f"before={m3['seq']}&limit=2") == {"messages": [m2, m1], "more": False}
            new2 = put_message(ctx.db, {**m2, "text": "Message 2, edited."}, NOW, "disc:2", False)
            new3 = put_message(ctx.db, {**m3, "text": "Message 3, edited."}, NOW, "disc:3", False)
            assert await page(c, "") == {"messages": [m4, new3, new2, m1], "more": False}
            assert await page(c, f"before={m3['seq']}") == {"messages": [new2, m1], "more": False}  # its event's
            assert await page(c, f"before={new3['seq']}") == {"messages": [new2, m1], "more": False}
            assert await page(c, f"before={m1['seq']}") == {"messages": [], "more": False}
            (other,) = keep(ctx, item(1))  # an item's event names no message of the chat, nor another chat's message
            elsewhere = put_message(ctx.db, {**said("agent", None, "Hello.", "2026-11-07T22:09:00.000Z"),
                                             "chat_id": "chat:9b8a7c6d-1794005000"}, NOW, "disc:9", False)
            for before in (other["seq"], elsewhere["seq"], 9999):
                assert await page(c, f"before={before}") == {"messages": [], "more": False}
    run(go())

def test_chat_messages_come_100_a_page_unless_asked_for_more_and_200_at_most(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    sent = [put_message(ctx.db, said("agent", None, f"Message {n}.", f"2026-11-07T22:{n // 60:02d}:{n % 60:02d}.000Z"),
                        NOW, f"disc:{n}", False) for n in range(201)]
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await (await get(c, d, f"/v1/chats/{CHAT}/messages")).json()
            assert (first["messages"], first["more"]) == (sent[:-101:-1], True)
            most = await (await get(c, d, f"/v1/chats/{CHAT}/messages", "limit=200")).json()
            rest = await (await get(c, d, f"/v1/chats/{CHAT}/messages",
                                    f"limit=200&before={most['messages'][-1]['seq']}")).json()
            assert (len(most["messages"]), most["more"], rest) == (200, True, {"messages": [sent[0]], "more": False})
    run(go())

@pytest.mark.parametrize("query", ["limit=0", "limit=201", "limit=all", "limit=1&limit=2", "before=0", "before=-1",
                                   "before=x", "before=1&before=2"])
def test_a_messages_query_out_of_its_bounds_is_malformed(tmp_path, query):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(c, d, f"/v1/chats/{CHAT}/messages", query)) == (400, MALFORMED)
    run(go())


# The fleet (C3.2, CC-22; the coordinator's rulings on Task 16).

def test_the_fleet_lists_the_director_and_the_stewards_each_with_every_key_and_its_title_cleaned(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    # Amended for the residual round's ruling on the conductor-status clause: the director's session, and its title,
    # are the listing's session that agent-deck names the director's, whatever `conductor status` says of it.
    ctx.catalog = listed_catalog(ctx, [
        {"name": "director", "running": False, "session_id": "9b8a7c6d-1794005000", "session_title": "a decoy"},
        NIX_ROW,
        {"name": "ares-steward", "running": False, "session_id": None, "session_title": None},
        {"name": "ares-1", "running": True, "session_id": "3c4d5e6f-1794000003", "session_title": "ares-1"}],
        director_row("conductor-director\U0000200b ghp_" + "A1b2C3d4" * 5))
    # Two stewards, each with an open question of its own (M35 of the dashboard's whole-branch review): each lists its
    # own `stq:` items and not the other's.
    session_item(ctx, "stq:nix-steward:nix-4", "poll", "steward", "5e6f7a8b-1794003600", "2026-11-07T22:10:40.000Z",
                 stream="blocking")
    session_item(ctx, "stq:ares-steward:ares-1", "poll", "steward", "0a1b2c3d-1794000000", "2026-11-07T22:09:00.000Z",
                 stream="blocking")
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/fleet")).json()
            # Amended for the dashboard's Task 8: the snapshot's seven keys (C3.7), and each Conductor with `steward`.
            assert list(body) == ["fleet_rev", "at", "sources", "hosts", "sessions", "conductors", "topics"]
            assert (body["fleet_rev"], body["at"]) == (1, "2026-11-07T22:20:10.000Z")
            assert body["conductors"] == [
                {"name": "director", "role": "director", "session_id": "0d1e2c3f-1793990000",
                 "title": "conductor-director ghp_⟨masked 44⟩C3d4", "host": "hera", "topic": None,
                 "text_version": None, "text_ok": None, "answers_enabled": False, "running": True,
                 "chat_id": "chat:0d1e2c3f-1793990000", "steward": None},
                {"name": "nix-steward", "role": "steward", "session_id": "5e6f7a8b-1794003600", "title": "nix-steward",
                 "host": "hera", "topic": "nix-config", "text_version": 1, "text_ok": True, "answers_enabled": True,
                 "running": True, "chat_id": "chat:5e6f7a8b-1794003600",
                 # the fixture's STATUS, stamped twenty minutes after the test clock, so not stale
                 "steward": {"status": {"at": "2026-11-07T22:40:00.000Z", "tick": 15, "open": 2, "active": 1,
                                        "waiting_john": 1, "last_post_at": "2026-11-07T22:00:00.000Z",
                                        "doorbell": "ok"},
                             "stale": False, "paused_since": None, "open_questions": ["stq:nix-steward:nix-4"],
                             "purpose": "Keep every host's Nix configuration building and pinned (John, in this "
                                        "pane, 20261107T213000Z)"}},
                {"name": "ares-steward", "role": "steward", "session_id": None, "title": "ares-steward",
                 "host": "hera", "topic": None, "text_version": None, "text_ok": None, "answers_enabled": False,
                 "running": False, "chat_id": None,
                 # its files were not read
                 "steward": {"status": None, "stale": False, "paused_since": None,
                             "open_questions": ["stq:ares-steward:ares-1"], "purpose": None}}]
    run(go())

def test_a_stewards_answers_follow_its_gate_and_its_text_version_is_steward_state_jsons(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    nix = ctx.cfg.conductor_dir / "nix-steward"
    async def steward(c):
        (found,) = (await (await get(c, d, "/v1/fleet")).json())["conductors"]
        return found["topic"], found["text_version"], found["text_ok"], found["answers_enabled"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await steward(c) == ("nix-config", 1, True, True)
            (nix / "CLAUDE.md").write_text("# The steward's text\n\nIt has no version line.\n")
            assert await steward(c) == ("nix-config", 1, False, False)  # it reads a text without S2 and S3
            (nix / "CLAUDE.md").write_text("# The steward\nText version: 2\n")
            assert await steward(c) == ("nix-config", 1, True, True)  # the version served is steward-state.json's
            (nix / "steward-state.json").write_text('{"text_version": "1", "closed": true}')
            assert await steward(c) == (None, 1, True, False)  # its topic closed
            (nix / "steward-state.json").write_text('{"text_version": 0}')
            assert await steward(c) == ("nix-config", 0, True, False)
    run(go())

def test_the_fleets_rev_moves_only_when_its_conductors_change_and_its_at_is_the_gateways_clock(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    async def fleet(c):
        body = await (await get(c, d, "/v1/fleet")).json()
        return body["fleet_rev"], body["at"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await fleet(c) == (1, "2026-11-07T22:20:10.000Z")
            ctx.clock.advance(5)
            assert await fleet(c) == (1, "2026-11-07T22:20:15.000Z")
            (ctx.cfg.conductor_dir / "nix-steward" / "CLAUDE.md").write_text("# The steward\n")
            assert await fleet(c) == (2, "2026-11-07T22:20:15.000Z")
            assert await fleet(c) == (2, "2026-11-07T22:20:15.000Z")
    run(go())

def test_a_conductor_is_on_its_sessions_host_and_no_stewards_files_are_read_while_none_is_named(tmp_path,
                                                                                                  monkeypatch):
    # Amended for the residual round's ruling on the conductor-status clause: a conductor's session is the listing's
    # that agent-deck names the conductor's, and a remote's session is never a conductor's, so the director that
    # `conductor status` puts on andoria-08 has no session there, and is served on hera with no chat.
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    remote_catalog(ctx, [{"name": "director", "running": False, "session_id": ANDORIA, "session_title": None}])
    ctx.sources = fixture_sources(ctx)  # the engine's, through which the fleet would read them (Task 30c)
    def unread(self):
        raise AssertionError("no steward is named, so no steward's files are read")
    monkeypatch.setattr(StewardReader, "scan", unread)
    async def go():
        async with client_for(build_app(ctx)) as c:
            (director,) = (await (await get(c, d, "/v1/fleet")).json())["conductors"]
            assert (director["host"], director["title"], director["running"], director["chat_id"]) == (
                "hera", "director", False, None)
    run(go())

def director_row(title="conductor-director", status="idle", session_id="0d1e2c3f-1793990000"):
    """A row of hera's `list --json` that agent-deck names the director's conductor session."""
    return {"id": session_id, "title": title, "group": "conductor", "tool": "claude", "status": status,
            "conductor_name": "director", "last_activity_at": "2026-11-06T19:15:08-08:00", "viewers": []}


def listed_catalog(ctx, conductors, *rows, enabled=True):
    """A catalog that has read the fixture fleet's sessions and `rows` as hera's listing, and `conductors` as
    `conductor status`'s rows, with `enabled`, so that hera is reachable."""
    listing = [*json.loads((FIXTURES / "catalog_list.json").read_text()), *rows]
    status = {"enabled": enabled, "conductors": conductors}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner({("list",): listing, ("conductor", "status"): status}, []))
    run(catalog.refresh_local())
    run(catalog.refresh_conductors())
    return catalog


# The residual round's ruling on the conductor-status clause: each conductor's session is the listing's session that
# agent-deck names the conductor's (`executors.conductor.conductor_session`, the one evidence rule), its title and
# whether it runs that session's, so that the fleet never points the app at a chat whose sends would type elsewhere;
# `conductor status` supplies `enabled` and the conductors' names alone, and with `enabled` false every conductor is
# served with no session, so with no chat.

def test_the_fleet_takes_each_conductors_session_and_title_from_the_listing_whatever_conductor_status_says(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    d = enrol(ctx)
    status = [{"name": "director", "running": True, "session_id": "9b8a7c6d-1794005000", "session_title": "a decoy"},
              {**NIX_ROW, "session_id": "0a1b2c3d-1794000000", "running": False}]
    async def fleet(c):
        return {found["name"]: (found["session_id"], found["title"], found["running"], found["chat_id"])
                for found in (await (await get(c, d, "/v1/fleet")).json())["conductors"]}
    idle, stopped, unnamed = (listed_catalog(ctx, status, director_row()),
                              listed_catalog(ctx, status, director_row(status="stopped")),  # it runs as its row says
                              listed_catalog(ctx, status))  # the listing names no session the director's
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.catalog = idle
            assert await fleet(c) == {
                "director": ("0d1e2c3f-1793990000", "conductor-director", True, "chat:0d1e2c3f-1793990000"),
                "nix-steward": ("5e6f7a8b-1794003600", "nix-steward", True, "chat:5e6f7a8b-1794003600")}
            ctx.catalog = stopped
            assert (await fleet(c))["director"] == (
                "0d1e2c3f-1793990000", "conductor-director", False, "chat:0d1e2c3f-1793990000")
            ctx.catalog = unnamed
            assert (await fleet(c))["director"] == (None, "director", False, None)
    run(go())


def test_with_conductors_not_enabled_the_fleet_serves_each_with_no_session(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    d = enrol(ctx)
    ctx.catalog = listed_catalog(ctx, [{"name": "director"}, NIX_ROW], director_row(), enabled=False)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return (await (await get(c, d, "/v1/fleet")).json())["conductors"]
    assert [(found["name"], found["session_id"], found["title"], found["host"], found["running"], found["chat_id"])
            for found in run(go())] == [("director", None, "director", "hera", False, None),
                                        ("nix-steward", None, "nix-steward", "hera", False, None)]


def test_with_no_catalog_the_fleet_has_no_conductors(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # Amended for the dashboard's Task 8: the snapshot whole (C3.7), each source unread and nothing listed.
            assert await (await get(c, d, "/v1/fleet")).json() == {
                "fleet_rev": 1, "at": "2026-11-07T22:20:10.000Z",
                "sources": {"conductors": {"period_s": 30, "as_of": None}, "stewards": {"period_s": 10, "as_of": None},
                            "channels": {"period_s": 60, "as_of": None, "truncated": False},
                            "mail_doctor": {"period_s": 300, "as_of": None}},
                "hosts": [], "sessions": [], "conductors": [], "topics": []}
    run(go())


# The context's runner and the fixture fleet.

from agent_inbox.context import Context


def test_the_context_runs_programs_with_run_json_unless_given_another(tmp_path):
    # Amended for the whole-branch review's M57: `make_ctx` gives its context a runner that refuses every program, so
    # that a test opts in to one; a Context given no runner runs programs with run_json.
    assert {field.name: field.default for field in dataclasses.fields(Context)}["run"] is run_json
    with pytest.raises(KeyError):
        run(make_ctx(tmp_path).run(["agent-deck", "list", "--json"], timeout=15))

def test_the_fixture_fleet_is_a_copy_of_the_conductor_fixtures_and_a_catalog_of_the_fixture_sessions(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    copy, fixtures = tmp_path / "conductor", FIXTURES / "conductor"
    assert ctx.cfg.conductor_dir == copy
    assert sorted(p.relative_to(copy) for p in copy.rglob("*")) == sorted(p.relative_to(fixtures)
                                                                         for p in fixtures.rglob("*"))
    assert sorted(ctx.catalog.sessions()) == ["0a1b2c3d-1794000000", "5e6f7a8b-1794003600", "9b8a7c6d-1794005000"]
    # amended for the residual round's ruling on the conductor-status clause: the catalog keeps the conductors' names
    assert ctx.catalog.conductors() == ["nix-steward"] and ctx.catalog.hosts()["hera"].reachable
    run(ctx.catalog.refresh_local())  # a refresh reads the fixture again, and nothing of the live agent-deck
    assert sorted(ctx.catalog.sessions()) == ["0a1b2c3d-1794000000", "5e6f7a8b-1794003600", "9b8a7c6d-1794005000"]
    (copy / "nix-steward" / "STATUS").write_text("written by a test\n")
    assert (fixtures / "nix-steward" / "STATUS").read_text().startswith("20261107T224000Z")


# The coordinator's rulings on Task 28 (applied in Task 30c): the history is read in a thread on a read-only connection
# of its own and paced at 10 pages a minute; only its cursor is the device's to blame; a device has one capture of a
# pane in flight at a time; and the fleet reads the stewards' files through the engine's sources, with no reader of its
# own.

import asyncio
import sqlite3
import threading
from agent_inbox.api import reads
from agent_inbox.store import history_position, txn

def test_the_history_is_read_in_a_thread_on_a_read_only_connection_while_the_loop_answers_others(tmp_path,
                                                                                                monkeypatch):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    with txn(ctx.db):
        keep(ctx, *(closed(n) for n in range(1, 4001)))
    seen, answered, real = [], threading.Event(), reads.history_page
    def gated(db, *args):
        seen.append((db is ctx.db, threading.current_thread() is threading.main_thread()))
        with pytest.raises(sqlite3.OperationalError, match="readonly"):
            db.execute("DELETE FROM items")
        assert answered.wait(5), "the loop answered nothing while the search ran"
        return real(db, *args)
    monkeypatch.setattr(reads, "history_page", gated)
    async def search(c):
        return await (await get(c, d, "/v1/history", "q=no+such+text")).json()
    async def go():
        async with client_for(build_app(ctx)) as c:
            searching = asyncio.create_task(search(c))
            while not seen:
                await asyncio.sleep(0.01)
            other = await asyncio.wait_for(get(c, d, "/v1/items", "state=open"), 5)  # while the search waits
            assert other.status == 200
            answered.set()
            assert await searching == {"items": [], "next_cursor": None, "head": head_seq(ctx.db)}
    run(go())
    assert seen == [(False, False)]

def test_a_chats_messages_are_read_in_a_thread_and_the_loop_answers_others_meanwhile(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    kept = put_message(ctx.db, said("agent", None, "Hello.", "2026-11-07T22:01:00.000Z"), NOW, "disc:1", False)
    seen, answered, real = [], threading.Event(), reads.get_messages
    def gated(db, *args):
        seen.append((db is ctx.db, threading.current_thread() is threading.main_thread()))
        assert answered.wait(5), "the loop answered nothing while the chat was read"
        return real(db, *args)
    monkeypatch.setattr(reads, "get_messages", gated)
    async def go():
        async with client_for(build_app(ctx)) as c:
            reading = asyncio.create_task(get(c, d, f"/v1/chats/{CHAT}/messages"))
            while not seen:
                await asyncio.sleep(0.01)
            assert (await asyncio.wait_for(get(c, d, "/v1/items", "state=open"), 5)).status == 200
            answered.set()
            assert await (await reading).json() == {"messages": [kept], "more": False}
    run(go())
    assert seen == [(False, False)]

def test_the_newest_message_that_a_page_heard_of_is_the_newest_that_it_then_reads(tmp_path):
    """CC-257: of a run it is the newest that is served, at every length of the run."""
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for n in range(4):
                put_message(ctx.db, said("agent", None, "Shall I go on?", f"2026-11-07T22:01:{10 * n:02d}.000Z"), NOW,
                            "prose:0123456789ab" + (f":{n}" if n else ""), False)
                heard = [e["data"] for e in events_after(ctx.db, 0, 100) if e["type"] == "message"][-1]
                body = await (await get(c, d, f"/v1/chats/{CHAT}/messages")).json()
                assert body == {"messages": [heard], "more": False}
    run(go())

def test_the_history_is_paced_at_10_pages_a_minute_for_each_device_and_a_malformed_page_spends_nothing(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    e = enrol(ctx, 4)  # active: the first device approves it (Task 31)
    keep(ctx, closed(1))
    async def go():
        async with client_for(build_app(ctx)) as c:
            for query in ("cursor=!!", "limit=0", "since=yesterday"):  # refused before it is paced
                assert (await get(c, d, "/v1/history", query)).status == 400
            assert [(await get(c, d, "/v1/history")).status for _ in range(10)] == [200] * 10
            assert await refusal(await get(c, d, "/v1/history")) == (429, {
                "code": "rate_limited", "reason": "Too many requests: wait 6 s.", "args": {"n": 6}, "retry_after_s": 6})
            assert (await read(c, e, "/v1/history", scalar=4)).status == 200  # each device its own
            assert (await get(c, d, "/v1/items", "state=open")).status == 200  # apart from its item reads
            ctx.clock.advance(5.999)
            assert (await get(c, d, "/v1/history")).status == 429
            ctx.clock.advance(0.001)  # one page more every 6 s
            assert (await get(c, d, "/v1/history")).status == 200
            assert (await get(c, d, "/v1/history")).status == 429
    run(go())

def test_a_fault_in_the_stored_history_is_the_gateways_and_only_a_cursor_is_malformed(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    keep(ctx, closed(1), closed(2))
    with txn(ctx.db):  # JSON5, which SQLite reads and Python's json does not: no row that the gateway writes
        ctx.db.execute("UPDATE items SET data = ? WHERE id = 'qna:000000000001'",
                       (f"{{reason: {{at: '{AT}'}}, id: 'qna:000000000001',}}",))
    cursor = b64(json.dumps([AT, "qna:000000000002"]))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(c, d, "/v1/history", f"cursor={cursor}")) == (500, {
                "code": "internal", "reason": "Gateway error: nothing sent.", "args": {}, "retry_after_s": None})
            assert await refusal(await get(c, d, "/v1/history", "cursor=" + b64("[1, 2]"))) == (400, MALFORMED)
    run(go())
    assert history_position(cursor) == (AT, "qna:000000000002")
    with pytest.raises(ValueError):
        history_position(b64("[1, 2]"))

def test_a_second_pane_read_while_the_devices_capture_is_in_flight_is_refused_and_spends_nothing(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    e = enrol(ctx, 4)  # active: the first device approves it (Task 31)
    gate = {}
    async def runner(argv, *, stdin=None, timeout, env=None):
        gate["started"].set()
        await gate["release"].wait()
        return RunResult(0, {"success": True, "role": "pane", "content": "$ make test"}, 1, "0" * 64, False)
    ctx.run = runner
    async def pane(c, device, scalar):
        return (await read(c, device, PANE, scalar=scalar)).status
    async def go():
        gate.update(started=asyncio.Event(), release=asyncio.Event())
        async with client_for(build_app(ctx)) as c:
            try:
                first = asyncio.create_task(pane(c, d, 1))
                await asyncio.wait_for(gate["started"].wait(), 5)
                ctx.clock.advance(2)  # the pace alone would take another read now
                assert await refusal(await asyncio.wait_for(get(c, d, PANE), 5)) == (429, {
                    "code": "rate_limited", "reason": "Too many requests: wait 1 s.", "args": {"n": 1},
                    "retry_after_s": 1})
                gate["started"].clear()
                other = asyncio.create_task(pane(c, e, 4))
                await asyncio.wait_for(gate["started"].wait(), 5)  # another device's capture is in flight beside it
            finally:
                gate["release"].set()
            assert (await first, await other) == (200, 200)
            assert (await get(c, d, PANE)).status == 200  # the refusal spent none of the device's pace
    run(go())

def test_a_capture_that_fails_ends_its_flight(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    async def runner(argv, *, stdin=None, timeout, env=None):
        raise OSError("agent-deck went away")
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await get(c, d, PANE)).status == 500
            ctx.clock.advance(1)
            assert (await get(c, d, PANE)).status == 500  # not refused as in flight
    run(go())

def test_the_fleet_reads_the_stewards_files_through_the_engines_sources_and_makes_no_reader_of_its_own(tmp_path,
                                                                                                      monkeypatch):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    made = []
    # Amended for the dashboard's Task 8: the fleet is the collector's (`agent_inbox.fleet`), which makes none either.
    monkeypatch.setattr("agent_inbox.fleet.StewardReader", lambda *args: made.append(args), raising=False)
    async def nix(c):
        (found,) = (await (await get(c, d, "/v1/fleet")).json())["conductors"]
        return found["topic"], found["text_version"], found["text_ok"], found["answers_enabled"]
    read_files = ctx.sources.stewards
    async def none_read():
        return {}
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await nix(c) == ("nix-config", 1, True, True)
            ctx.sources.stewards = none_read  # the engine's sources read no steward's files
            assert await nix(c) == (None, None, None, False)
            ctx.sources.stewards = read_files
            assert await nix(c) == ("nix-config", 1, True, True)
            ctx.sources = None  # a context with no sources reads none
            assert await nix(c) == (None, None, None, False)
    run(go())
    assert made == []


# The coordinator's rulings on Tasks 30c, 31 and 34 (applied in Task 35c): the history's read-only connection comes from
# the store's own opener, with the store's busy timeout; and the fleet serves a steward's topic sanitized.

import dataclasses
import time
from contextlib import closing
from agent_inbox.sanitize import sanitize
from agent_inbox.store import BUSY_TIMEOUT_S, open_ro, open_store

def test_a_history_read_waits_out_a_lock_held_on_the_store_as_the_stores_own_connection_does(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(path)) as db:
        put_item(db, closed(1), float(NOW), bytes(range(32)))
        head = head_seq(db)
    holder = sqlite3.connect(path, isolation_level=None, timeout=5)
    holder.execute("PRAGMA locking_mode=EXCLUSIVE")  # a connection that keeps the file's lock after its write
    holder.execute("BEGIN IMMEDIATE")
    holder.execute("INSERT INTO meta VALUES ('held', '1')")
    holder.execute("COMMIT")
    got = []
    def read():
        try:
            got.append(reads._history(path, 0.0, None, 10, None))
        except sqlite3.Error as error:
            got.append(error)
    reader = threading.Thread(target=read)
    reader.start()
    time.sleep(1.0)  # past the router store's half second, well inside the store's five
    holder.close()
    reader.join(10)
    ((page, next_cursor, read_head),) = got
    assert ([item["id"] for item in page], next_cursor, read_head) == (["qna:000000000001"], None, head)
    assert BUSY_TIMEOUT_S == 5.0

def test_the_stores_read_only_opener_makes_no_store_and_writes_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    with closing(open_ro(ctx.cfg.store_path)) as db:
        assert db.execute("SELECT value FROM meta WHERE key = 'schema_version'").fetchone()["value"] == "12"
        with pytest.raises(sqlite3.OperationalError, match="readonly"):
            db.execute("DELETE FROM items")
    with pytest.raises(sqlite3.OperationalError):
        open_ro(tmp_path / "no-such-store.sqlite3").execute("SELECT 1")
    assert not (tmp_path / "no-such-store.sqlite3").exists()

def test_the_fleet_serves_a_stewards_topic_sanitized(tmp_path):
    # The reader takes only an agent-mail name from TOPIC.md's heading; the fleet cleans the topic all the same, as the
    # steward's chat does (`shape.chats`), whatever reader gives it.
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    read, dirty = ctx.sources.stewards, "nix\x1b[31m-config\u202e"
    async def with_a_dirty_topic():
        return {name: dataclasses.replace(files, channel=dirty) for name, files in (await read()).items()}
    ctx.sources.stewards = with_a_dirty_topic
    async def go():
        async with client_for(build_app(ctx)) as c:
            (found,) = (await (await get(c, d, "/v1/fleet")).json())["conductors"]
            return found["topic"]
    assert run(go()) == sanitize(dirty) == "nix[31m-config"
