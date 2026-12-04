# gateway/tests/test_sync.py
import asyncio, json
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, compact
from agent_inbox.pairing import revoke_device
from agent_inbox.api.app import build_app
from tests.helpers import run, client_for, signed, make_ctx, enrol

NOW = 1794090010

def add(ctx, n, positron=False):
    item = blank_item(f"qna:{n:012x}", "poll", "menu")
    item.update(since="2026-11-07T22:08:10.000Z", ask="Run the tests?", positron=positron, stream="rest")
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def test_sync_pages_to_head_and_withholds_positron(tmp_path):
    # The development gateway, whose device's `dev` build passes the build check, so that no sync here raises a notice
    # of its own: the coordinator's ruling on Task 37 (in 40c), that a sync judges the build its device reports
    # whenever it differs from the one judged last (`devices.judged_build`, null after pairing), so that the build a
    # device paired with is judged at its first sync, which on production raises the notice (tests/test_builds.py).
    ctx = make_ctx(tmp_path, "dev")
    add(ctx, 1); add(ctx, 2); add(ctx, 3, positron=True)
    d = enrol(ctx)                                   # two roster events, seq 4 and 5
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/sync", query="after=0&limit=2&audit_after=0&build=dev", keyid=d + ".sig", scalar=1, created=NOW)
            body = await r.json()
            assert (r.status, [e["seq"] for e in body["events"]], body["next"], body["head"], body["more"]) == (200, [1, 2], 2, 5, True)
            assert body["counts"]["unread"] == 3 and [x["device_id"] for x in body["roster"]] == [d]
            r = await signed(c, "GET", "/v1/sync", query="after=2&limit=500&audit_after=0&build=dev", keyid=d + ".sig", scalar=1, created=NOW)
            body = await r.json()
            assert (body["next"], body["more"]) == (5, False) and body["events"][0]["data"]["ask"] is None
            assert [e["type"] for e in body["events"]] == ["item", "roster", "roster"]
            assert body["server_time"] == "2026-11-07T22:20:10.000Z"
    run(go())

def test_too_old_cursor_gets_410(tmp_path):
    ctx = make_ctx(tmp_path)
    a = add(ctx, 1)
    put_item(ctx.db, {**a, "state": "answered", "stream": None}, float(NOW), ctx.tag_key)
    compact(ctx.db, NOW + 31 * 86400.0)              # compacted through seq 2
    d = enrol(ctx)                                   # seq 3 and 4
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/sync", query="after=0&limit=500&audit_after=0&build=dev", keyid=d + ".sig", scalar=1, created=NOW)
            body = await r.json()
            assert (r.status, body["error"]["code"]) == (410, "resync") and body["error"]["args"]["head"] == 4
    run(go())

def test_stream_replays_then_goes_live_and_closes_on_revoke(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx); ctx.keepalive_s = 0.2   # roster events 1 and 2
    add(ctx, 1)                                                          # seq 3
    async def frame(resp):
        lines = []
        while (line := (await resp.content.readline()).decode()) != "\n":
            lines.append(line.rstrip("\n"))
        return lines
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/stream", query="after=2", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.headers["Content-Type"].startswith("text/event-stream")
            first = await frame(r)
            assert first[:2] == ["id: 3", "event: item"] and json.loads(first[2][6:])["seq"] == 3
            add(ctx, 2); ctx.bus.notify()                                # seq 4
            seen = [await frame(r) for _ in range(3)]
            assert ["id: 4", "event: item"] in [f[:2] for f in seen]
            assert any(f[0].startswith(": keepalive") or f[0] == "event: counts" for f in seen)
            revoke_device(ctx.db, d, "terminal", NOW); ctx.bus.close_device(d)
            await asyncio.wait_for(r.content.read(), 2)
            assert r.content.at_eof()
            r = await signed(c, "POST", "/v1/presence", body=b'{"foreground": true, "touched_at": "2026-11-07T22:20:09.000Z"}',
                             keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 403
    run(go())

def test_presence(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/presence", body=b'{"foreground": true, "touched_at": "2026-11-07T22:20:09.000Z"}',
                             keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 204 and ctx.presence[d] == {"foreground": True, "touched_at": "2026-11-07T22:20:09.000Z"}
    run(go())

# Beyond the brief's four: the sync's keys, its query and the build it keeps, the cursor's bounds, the roster's
# rekey_pending, C1.6 on every event served, the counts, the stream's frames, its replay, its ends and its failures,
# presence, the engine's word to the bus, and the bus.

import contextlib
import pytest
import aiohttp
from aiohttp import web
from yarl import URL
from agent_inbox.api import reads
from agent_inbox.api.reads import current_counts, sse_event, sse_frame, sync_body
from agent_inbox.audit import append_audit, audit_body, audit_summaries
from agent_inbox.bus import Bus
from agent_inbox.canonical import sha256_hex
from agent_inbox.engine import Engine
from agent_inbox.ids import new_token
from agent_inbox.logrule import setup_logging
from agent_inbox.model import blank_message
from agent_inbox.pairing import begin_pairing, confirm_pairing, issue_pair_code, roster
from agent_inbox.readers.catalog import Catalog
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.store import compacted_through, events_after, get_item, head_seq, prune, put_message
from agent_inbox.vocab import GatewayError
from tests.fakes import FakeSources
from tests.helpers import b64url, fake_runner, point_of, router_row, sign_headers

B = "b" * 40  # a build's commit, so that a refused sync can be seen to have kept nothing
MALFORMED = {"code": "malformed", "reason": "Malformed request.", "args": {}, "retry_after_s": None}

def get(c, d, path, query, scalar=1):
    return signed(c, "GET", path, query=query, keyid=d + ".sig", scalar=scalar, created=NOW)

async def next_frame(resp):
    """The next frame of a stream, as its lines without the blank line that ends it."""
    lines = []
    while (line := (await resp.content.readline()).decode()) != "\n":
        if not line:
            raise EOFError("the stream ended")
        lines.append(line.rstrip("\n"))
    return lines

async def frames(resp, n):
    # Each frame is one that must come, so each is given a loaded hera's time for it (M39 of the dashboard's
    # whole-branch review): no test waits here for a frame that must not come.
    return [await asyncio.wait_for(next_frame(resp), 60) for _ in range(n)]

def test_a_sync_answers_c24s_keys_in_order_with_the_audit_after_the_devices_checkpoint(tmp_path):
    # The development gateway, whose device's `dev` build passes the build check (Task 37), so that no sync here
    # raises a notice of its own; on production the first sync would (tests/test_builds.py).
    ctx = make_ctx(tmp_path, "dev"); d = enrol(ctx)                # audit records 1 and 2, events 1 and 2
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await get(c, d, "/v1/sync", "after=0&limit=500&audit_after=1&build=dev")).json()
            assert list(body) == ["events", "next", "head", "more", "audit", "roster", "counts", "health",
                                  "server_time"]
            assert body["audit"] == audit_summaries(ctx.db, 1)
            assert ([x["seq"] for x in body["audit"]["records"]], body["audit"]["head"], body["audit"]["more"],
                    body["audit"]["base"]) == ([2], 2, False, {"seq": 0, "hash": "0" * 64})
            assert body["roster"] == [{**roster(ctx.db)[0], "rekey_pending": False}]
            assert body["counts"] == {"unread": 0, "blocking": 0, "rest": 0, "questions": 0, "chats": 0, "notices": 0,
                                      "badge": 0, "check": 0, "unreachable": {}}
            assert body["health"] == {}
            ctx.health = lambda: {"gateway": {"env": "prod"}}
            r = await get(c, d, "/v1/sync", "after=2&audit_after=2&build=dev")       # limit: 500 when not given
            body = await r.json()
            assert (r.status, body["events"], body["next"], body["head"], body["more"]) == (200, [], 2, 2, False)
            assert (body["audit"]["records"], body["health"]) == ([], {"gateway": {"env": "prod"}})
            body = await (await get(c, d, "/v1/sync", "after=0&limit=2&audit_after=2&build=dev")).json()
            assert ([e["seq"] for e in body["events"]], body["next"], body["more"]) == ([1, 2], 2, False)  # a full page
    run(go())

@pytest.mark.parametrize("query", [
    f"limit=500&audit_after=0&build={B}",                        # no cursor
    f"after=0&limit=500&build={B}",                              # no checkpoint
    "after=0&limit=500&audit_after=0",                           # no build
    f"after=&limit=500&audit_after=0&build={B}",
    f"after=-1&limit=500&audit_after=0&build={B}",
    f"after=%2B1&limit=500&audit_after=0&build={B}",             # +1
    f"after=1.0&limit=500&audit_after=0&build={B}",
    f"after=1_0&limit=500&audit_after=0&build={B}",
    f"after=%EF%BC%91&limit=500&audit_after=0&build={B}",        # a fullwidth 1, which int() would take
    f"after=9007199254740992&limit=500&audit_after=0&build={B}",  # 2^53, past C0.3's integers
    f"after=0&after=0&limit=500&audit_after=0&build={B}",        # given twice
    f"after=0&limit=0&audit_after=0&build={B}",
    f"after=0&limit=501&audit_after=0&build={B}",
    f"after=0&limit=ten&audit_after=0&build={B}",
    f"after=0&limit=500&audit_after=-1&build={B}",
    "after=0&limit=500&audit_after=0&build=DEV",
    "after=0&limit=500&audit_after=0&build=" + "B" * 40,         # a commit is lowercase hex
    "after=0&limit=500&audit_after=0&build=" + "b" * 39,
    f"after=0&limit=500&audit_after=0&build={B}&build=dev",
    f"after=0&limit=500&audit_after=0&build={B}&profile_expires=2026-11-14",
    f"after=0&limit=500&audit_after=0&build={B}&profile_expires=1794690010",
])
def test_a_sync_whose_query_is_out_of_c24s_shape_is_malformed_and_keeps_nothing(tmp_path, query):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    before = roster(ctx.db)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/sync", query)
            assert (r.status, (await r.json())["error"]) == (400, MALFORMED)
    run(go())
    assert roster(ctx.db) == before

def test_a_sync_keeps_the_build_its_device_reports_and_appends_no_event(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    second = enrol(ctx, 4, 5)                                     # approved by the first (Task 31)
    # B is approved, so that the build reported raises no build-unapproved notice (Task 37's check, which
    # tests/test_builds.py tests): the report itself appends no event.
    append_audit(ctx.db, audit_body("build-approve", NOW, commit=B, by="terminal", verdict="accepted"), NOW)
    expires = "2026-11-14T22:20:00.000Z"
    async def go():
        async with client_for(build_app(ctx)) as c:
            head = head_seq(ctx.db)
            r = await get(c, d, "/v1/sync", f"after=0&limit=500&audit_after=0&build={B}&profile_expires={expires}")
            mine, theirs = (await r.json())["roster"]
            assert mine["build"] == {"commit": B, "profile_expires_at": expires} == roster(ctx.db)[0]["build"]
            assert (theirs["device_id"], theirs["build"]) == (second, {"commit": "dev", "profile_expires_at": None})
            assert head_seq(ctx.db) == head
            r = await get(c, d, "/v1/sync", "after=0&limit=500&audit_after=0&build=dev")  # the Simulator: no profile
            assert (await r.json())["roster"][0]["build"] == {"commit": "dev", "profile_expires_at": None}
            assert roster(ctx.db)[0]["build"] == {"commit": "dev", "profile_expires_at": None}
    run(go())

def test_resync_takes_the_compaction_mark_never_the_oldest_event_kept_and_refuses_a_cursor_past_the_head(tmp_path):
    # The coordinator's ruling on Task 5: an open item's latest event is kept below the mark, so a cursor between it
    # and the mark would miss what compaction deleted. A cursor past the head is none this store gave.
    # The development gateway, whose device's `dev` build passes the build check (Task 37), so that no sync here
    # raises a notice of its own; on production the first sync would (tests/test_builds.py).
    ctx = make_ctx(tmp_path, "dev")
    add(ctx, 2)                                                   # seq 1, open: compaction keeps it
    a = add(ctx, 1)                                               # seq 2
    put_item(ctx.db, {**a, "state": "answered", "stream": None}, float(NOW), ctx.tag_key)  # seq 3
    compact(ctx.db, NOW + 31 * 86400.0)
    assert (compacted_through(ctx.db), [e["seq"] for e in events_after(ctx.db, 0, 10)]) == (3, [1])
    enrol(ctx)                                                    # seq 4 and 5
    device = roster(ctx.db)[0]
    reporting = {**device, "build": {"commit": B, "profile_expires_at": None}}
    for after in (0, 1, 2, 6):
        with pytest.raises(GatewayError) as e:
            sync_body(ctx, reporting, after, 500, 0)
        assert (e.value.code, e.value.args_) == ("resync", {"oldest": 3, "head": 5})
    assert roster(ctx.db) == [device]                             # a refused sync keeps no build
    assert [e["seq"] for e in sync_body(ctx, device, 3, 500, 0)["events"]] == [4, 5]
    assert sync_body(ctx, device, 5, 500, 0)["events"] == []

def test_the_roster_says_while_a_rekey_waits_for_the_terminal(tmp_path):
    # The coordinator's ruling on Task 10d: sync's roster carries C6.5's rekey_pending, which the app's rekey flow
    # waits on until it turns false with a new roster key.
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    body = {"code": issue_pair_code(ctx.db, ctx.cfg, ctx.pin, NOW, rekey=d).code, "name": "iPhone", "platform": "ios",
            "model": "iPhone17,1", "os": "26.2", "key_storage": "secure-enclave", "sig_key": b64url(point_of(1)),
            "roster_key": b64url(point_of(6)), "build": None, "rekey": d}
    begin_pairing(ctx.db, ctx.cfg, body, d + ".sig", ctx.pin, NOW)
    device = roster(ctx.db)[0]
    (entry,) = sync_body(ctx, device, 0, 500, 0)["roster"]
    assert (entry["rekey_pending"], entry["roster_key_sha256"]) == (True, sha256_hex(point_of(2)))
    # amended for M2 and M47 of the whole-branch review (the coordinator's ruling): the roster's Device carries
    # rekey_pending itself, so sync's roster is the roster
    assert list(entry) == list(roster(ctx.db)[0]) and entry == roster(ctx.db)[0]
    confirm_pairing(ctx.db, d, NOW)
    (entry,) = sync_body(ctx, device, 0, 500, 0)["roster"]
    assert (entry["rekey_pending"], entry["roster_key_sha256"]) == (False, sha256_hex(point_of(6)))

def test_every_event_is_served_withheld_while_its_item_is_positrons_now_or_gone(tmp_path):
    ctx = make_ctx(tmp_path)
    a = add(ctx, 1)                                               # seq 1, written with its text
    b = add(ctx, 2)                                               # seq 2
    kept = add(ctx, 3)                                            # seq 3, never Positron's
    chat = blank_item("chat:0a1b2c3d-1794000000", "chat", "discussion")
    chat.update(since="2026-11-07T22:08:10.000Z", ask="Shall I push?", stream="rest")
    chat = put_item(ctx.db, chat, float(NOW), ctx.tag_key)       # seq 4
    message = blank_message(chat["id"], None, "agent", "2026-11-07T22:08:10.000Z")
    message.update(text="The tests pass. Shall I push?", ask="Shall I push?")
    put_message(ctx.db, message, float(NOW), "turn:1", False)     # seq 5, written with its text
    enrol(ctx)                                                    # seq 6 and 7
    put_item(ctx.db, {**a, "positron": True}, float(NOW), ctx.tag_key)     # seq 8: item 1 is Positron's now
    put_item(ctx.db, {**chat, "positron": True}, float(NOW), ctx.tag_key)  # seq 9: and so is the chat
    put_item(ctx.db, {**b, "state": "answered", "stream": None}, float(NOW), ctx.tag_key)  # seq 10
    prune(ctx.db, NOW + 31 * 86400.0)                             # item 2 is gone, so the gateway cannot tell
    assert get_item(ctx.db, b["id"]) is None and events_after(ctx.db, 0, 1)[0]["data"]["ask"] == "Run the tests?"
    events = {e["seq"]: e["data"] for e in sync_body(ctx, roster(ctx.db)[0], 0, 500, 0)["events"]}
    for seq in (1, 8):
        assert (events[seq]["positron"], events[seq]["withheld"], events[seq]["ask"], events[seq]["options"],
                events[seq]["display_digest"]) == (True, True, None, None, a["display_digest"])
    for seq in (2, 10, 4, 9):
        assert (events[seq]["withheld"], events[seq]["ask"]) == (True, None)
    assert (events[5]["withheld"], events[5]["text"], events[5]["ask"]) == (True, None, None)
    assert (events[3]["withheld"], events[3]["ask"], events[3]["display_digest"]) == (False, "Run the tests?",
                                                                                     kept["display_digest"])

# J91, the design's point 6: each `item` event says which of its item's keys changed from the version before, so
# that a page can tell a version that changes what it shows from one that does not, without inferring it.

OTHER = ("roster", None)  # what `changes` says of an event that is no item's: its `changed` is null


def versions(tmp_path):
    """An item written four times, seq 1 to 4: new; its words changed; its context alone changed; and closed. On
    the development gateway, where a sync raises no notice of the device's build. (Amended for CC-133: the
    context changes while the item is in the stream, since one out of it then writes no event.)"""
    ctx = make_ctx(tmp_path, "dev")
    one = add(ctx, 1)
    two = put_item(ctx.db, {**one, "ask": "Run them all?"}, NOW + 1.0, ctx.tag_key)
    three = put_item(ctx.db, {**two, "context": "more of the pane"}, NOW + 2.0, ctx.tag_key)
    four = put_item(ctx.db, {**three, "state": "answered", "stream": None}, NOW + 3.0, ctx.tag_key)
    assert put_item(ctx.db, {**four, "context": "and more of it"}, NOW + 4.0, ctx.tag_key)["seq"] == 4   # CC-133
    enrol(ctx)                                                    # seq 5 and 6, the roster's
    return ctx


def changes(ctx, after=0, limit=500):
    return {e["seq"]: e["changed"] if e["type"] == "item" else (e["type"], e["changed"])
            for e in sync_body(ctx, roster(ctx.db)[0], after, limit, 0)["events"]}


def test_an_item_event_names_the_keys_that_changed_from_the_version_before_and_null_for_a_new_item(tmp_path):
    ctx = versions(tmp_path)
    assert changes(ctx) == {1: None, 2: ["ask", "display_digest"], 3: [], 4: ["state", "stream"],
                            5: OTHER, 6: OTHER}                   # `seq` and `rev` never: every version changes them
    events = sync_body(ctx, roster(ctx.db)[0], 0, 500, 0)["events"]
    assert all(list(event) == ["seq", "at", "type", "data", "changed"] for event in events)   # C0.2: on every event
    assert events_after(ctx.db, 0, 500)[1].keys() == {"seq", "at", "type", "data"}   # nothing of it is stored


def test_the_keys_that_changed_are_the_same_wherever_a_page_of_events_begins_and_on_the_stream(tmp_path):
    ctx = versions(tmp_path)
    assert changes(ctx, after=1, limit=1) == {2: ["ask", "display_digest"]}   # the version before is not in the page
    assert changes(ctx, after=2) == {3: [], 4: ["state", "stream"], 5: OTHER, 6: OTHER}
    device = roster(ctx.db)[0]["device_id"]
    paged = reads._page(ctx, device, device + ".sig", 1)                      # as a stream sends them
    assert [e["changed"] for e in paged] == [["ask", "display_digest"], [], ["state", "stream"], None, None]
    frame = sse_event(paged[0]).decode()
    assert json.loads(frame.split("data: ", 1)[1])["changed"] == ["ask", "display_digest"]


def test_a_version_whose_version_before_the_log_no_longer_holds_says_null(tmp_path):
    ctx = versions(tmp_path)
    ctx.db.execute("DELETE FROM events WHERE seq = 2")            # as compaction deletes an old version (C2.5)
    assert changes(ctx) == {1: None, 3: None, 4: ["state", "stream"], 5: OTHER, 6: OTHER}


def test_the_keys_that_changed_are_those_of_the_item_as_it_is_served(tmp_path):
    ctx = make_ctx(tmp_path, "dev")
    one = add(ctx, 1, positron=True)
    two = put_item(ctx.db, {**one, "ask": "Run them all?"}, NOW + 1.0, ctx.tag_key)
    put_item(ctx.db, {**two, "positron": False}, NOW + 2.0, ctx.tag_key)       # the store says it is no longer Positron's
    enrol(ctx)
    # The first two were written withheld, and the log holds no word of them: no key says which words changed, and
    # the digest, which is served, says that they did. The third is served with its words, which the version
    # before it did not carry.
    served = changes(ctx)
    assert (served[1], served[2]) == (None, ["display_digest"])
    assert served[3] == ["positron", "withheld", "ask", "options"]
    put_item(ctx.db, {**get_item(ctx.db, one["id"]), "positron": True}, NOW + 3.0, ctx.tag_key)
    # Positron's now: every version is served withheld, and none differs from the one before but by the digest
    assert [said for said in changes(ctx).values() if said != OTHER] == [None, ["display_digest"], [], []]


def test_counts_take_the_hosts_whose_last_listing_failed_as_unreachable(tmp_path):
    ctx = make_ctx(tmp_path)
    for n, host, run_ in ((1, "hera", "blocking"), (2, "clio", "blocking"), (3, "clio", "rest"), (4, "hera", "rest")):
        item = blank_item(f"qna:{n:012x}", "poll", "menu", host)
        item.update(since="2026-11-07T22:08:10.000Z", ask="Run the tests?", stream=run_,
                    blocking={"value": run_ == "blocking", "how": None, "blocks": None})
        put_item(ctx.db, item, float(NOW), ctx.tag_key)
    assert current_counts(ctx) == {"unread": 4, "blocking": 2, "rest": 2, "questions": 4, "chats": 0, "notices": 0,
                                   "badge": 2, "check": 0, "unreachable": {}}
    replies = {("list",): [], ("remote", "list"): [{"name": "clio"}],
               ("remote", "sessions"): {"sessions": None, "errors": [{"error": "ssh: connection refused"}]}}
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    run(ctx.catalog.refresh_local()); run(ctx.catalog.refresh_remotes())
    assert current_counts(ctx) == {"unread": 4, "blocking": 2, "rest": 2, "questions": 4, "chats": 0, "notices": 0,
                                   "badge": 1, "check": 0, "unreachable": {"clio": 2}}

def test_a_frame_is_compact_json_on_one_line_its_text_written_as_it_is():
    event = {"seq": 1043, "at": "2026-11-07T22:10:02.000Z", "type": "item",
             "data": {"id": "qna:7d0e4b1c9a2f", "ask": "Ship it, João?"}}
    assert sse_event(event) == ('id: 1043\nevent: item\ndata: {"seq":1043,"at":"2026-11-07T22:10:02.000Z",'
                                '"type":"item","data":{"id":"qna:7d0e4b1c9a2f","ask":"Ship it, João?"}}\n\n').encode()
    tally = {"unread": 45, "blocking": 13, "rest": 32, "questions": 10, "chats": 21, "notices": 14, "badge": 10,
             "check": 1, "unreachable": {"clio": 11}}
    assert sse_frame("counts", tally) == (b'event: counts\ndata: {"unread":45,"blocking":13,"rest":32,"questions":10,'
                                          b'"chats":21,"notices":14,"badge":10,"check":1,"unreachable":{"clio":11}}'
                                          b'\n\n')
    # JSON escapes CR and LF; NEL and the line and paragraph separators are escaped too, since a reader that splits
    # text into lines by Unicode's rules would break the data line at them. The JSON still decodes to the same text.
    text = "one\ntwo\rthree\u0085four\u2028five\u2029six"
    frame = sse_frame("health", {"text": text})
    assert frame == b'event: health\ndata: {"text":"one\\ntwo\\rthree\\u0085four\\u2028five\\u2029six"}\n\n'
    assert len(frame.decode().splitlines()) == 3 and json.loads(frame.decode().splitlines()[1][6:]) == {"text": text}

def test_a_stream_is_refused_before_it_starts_from_a_cursor_it_cannot_serve(tmp_path):
    ctx = make_ctx(tmp_path)
    a = add(ctx, 1)
    put_item(ctx.db, {**a, "state": "answered", "stream": None}, float(NOW), ctx.tag_key)
    compact(ctx.db, NOW + 31 * 86400.0)                           # compacted through seq 2
    d = enrol(ctx)                                                # seq 3 and 4
    async def go():
        async with client_for(build_app(ctx)) as c:
            for after in (1, 5):
                r = await get(c, d, "/v1/stream", f"after={after}")
                assert (r.status, r.headers["Content-Type"]) == (410, "application/json; charset=utf-8")
                assert (await r.json())["error"] == {"code": "resync", "reason": "Too far behind: reloading.",
                                                     "args": {"oldest": 2, "head": 4}, "retry_after_s": None}
            for query in ("", "after=-1", "after=x", "after=2&after=3"):
                r = await get(c, d, "/v1/stream", query)
                assert (r.status, (await r.json())["error"]) == (400, MALFORMED)
            r = await signed(c, "HEAD", "/v1/stream", query="after=2", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 404                                # a stream with no body to send is no call
    run(go())

def test_a_stream_replays_from_its_cursor_in_pages_whatever_last_event_id_says(tmp_path, monkeypatch):
    monkeypatch.setattr(reads, "PAGE", 2)
    # The development gateway, whose device's `dev` build passes the build check (Task 37), so that no sync here
    # raises a notice of its own; on production the first sync would (tests/test_builds.py).
    ctx = make_ctx(tmp_path, "dev"); d = enrol(ctx)              # seq 1 and 2
    add(ctx, 1); add(ctx, 2, positron=True); add(ctx, 3)        # seq 3 to 5
    ctx.keepalive_s = 0.1
    async def go():
        async with client_for(build_app(ctx)) as c:
            headers = sign_headers("GET", "/v1/stream", "after=1", b"", d + ".sig", 1, NOW, new_token())
            r = await c.get(URL("/v1/stream?after=1", encoded=True), headers={**headers, "Last-Event-ID": "4"})
            got = await frames(r, 7)
            assert [f[:2] for f in got[:4]] == [["id: 2", "event: roster"], ["id: 3", "event: item"],
                                                ["id: 4", "event: item"], ["id: 5", "event: item"]]
            assert [json.loads(f[2][6:]) for f in got[:4]] == sync_body(ctx, roster(ctx.db)[0], 1, 500, 0)["events"]
            assert json.loads(got[2][2][6:])["data"]["ask"] is None             # item 2 is Positron's
            assert got[4] == ["event: counts", "data: " + json.dumps(current_counts(ctx), separators=(",", ":"))]
            assert got[5] == ["event: health", "data: {}"]
            assert got[6] == [": keepalive 2026-11-07T22:20:10.000Z"]          # the gateway's clock
    run(go())

def test_a_live_stream_sends_counts_and_health_only_when_they_change(tmp_path):
    # Amended for the coordinator's ruling on Task 27 (in 30c): the health is compared without its `at`, which moves
    # with every snapshot, so a frame goes out only when something else in it changed.
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    health = {"at": "2026-11-07T22:20:10.000Z", "writes": {"enabled": True}}
    ctx.health = lambda: dict(health)
    ctx.keepalive_s = 30.0                                        # only the bus wakes it within the test
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/stream", "after=2")
            assert [f[0] for f in await frames(r, 2)] == ["event: counts", "event: health"]
            health["at"] = "2026-11-07T22:20:15.000Z"; ctx.bus.notify()
            assert await frames(r, 1) == [[": keepalive 2026-11-07T22:20:10.000Z"]]  # nothing else changed
            health["writes"] = {"enabled": False}; ctx.bus.notify()
            assert await frames(r, 1) == [["event: health",
                                           'data: {"at":"2026-11-07T22:20:15.000Z","writes":{"enabled":false}}']]
            add(ctx, 1); ctx.bus.notify()                         # seq 3
            item, tally = await frames(r, 2)
            assert (item[:2], tally[0]) == (["id: 3", "event: item"], "event: counts")
            assert json.loads(tally[1][6:]) == current_counts(ctx) and current_counts(ctx)["unread"] == 1
    run(go())

def test_an_event_written_while_a_round_went_out_is_sent_without_waiting_for_the_bus(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)                     # seq 1 and 2
    ctx.keepalive_s = 30.0                                        # only the bus would wake it within the test
    def health():
        if head_seq(ctx.db) == 2:
            add(ctx, 1)                                           # seq 3, written mid-round, with no word on the bus
        return {}
    ctx.health = health
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/stream", "after=2")
            assert [f[0] for f in await frames(r, 4)] == ["event: counts", "event: health", "id: 3", "event: counts"]
    run(go())

def test_closing_a_device_on_the_bus_ends_its_streams_and_no_others(tmp_path):
    ctx = make_ctx(tmp_path); first = enrol(ctx)                  # seq 1 and 2
    second = enrol(ctx, 4, 5)                                     # seq 3 to 5: the first approves it
    ctx.keepalive_s = 30.0                                        # only the bus can end it within the test
    async def go():
        async with client_for(build_app(ctx)) as c:
            mine = await get(c, first, "/v1/stream", "after=5")
            theirs = await get(c, second, "/v1/stream", "after=5", 4)
            await frames(mine, 2); await frames(theirs, 2)
            ctx.bus.close_device(second)                          # the store still holds it active
            assert await asyncio.wait_for(theirs.content.read(), 2) == b"" and theirs.content.at_eof()
            add(ctx, 1); ctx.bus.notify()                         # seq 6
            assert ["id: 6", "event: item"] in [f[:2] for f in await frames(mine, 3)]  # after a keepalive
    run(go())

def test_a_revocation_by_another_device_ends_the_revoked_devices_stream_at_once(tmp_path):
    ctx = make_ctx(tmp_path); first = enrol(ctx)                  # seq 1 and 2
    second = enrol(ctx, 4, 5)                                     # seq 3 to 5: the first approves it
    ctx.keepalive_s = 30.0                                        # only the bus can end it within the test
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, second, "/v1/stream", "after=5", scalar=4)
            assert [f[0] for f in await frames(r, 2)] == ["event: counts", "event: health"]
            revoked = await signed(c, "POST", f"/v1/devices/{second}/revoke", keyid=first + ".roster", scalar=2,
                                   created=NOW, body=b'{"confirmed": true}')
            assert revoked.status == 200 and ctx.bus.is_closed(second) and not ctx.bus.is_closed(first)
            assert await asyncio.wait_for(r.content.read(), 2) == b""  # nothing more, its own revocation included
            assert r.content.at_eof()
    run(go())

def test_a_revocation_at_the_terminal_ends_the_stream_at_its_next_wake(tmp_path):
    # `agent-inbox revoke` runs in a process of its own, whose bus is not this one: the stream finds the device revoked
    # in the store when it next wakes.
    ctx = make_ctx(tmp_path); d = enrol(ctx); ctx.keepalive_s = 0.1
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/stream", "after=2")
            await frames(r, 2)
            revoke_device(ctx.db, d, "terminal", NOW)              # seq 3
            rest = await asyncio.wait_for(r.content.read(), 2)
            assert r.content.at_eof() and b"id: 3" not in rest and not ctx.bus.is_closed(d)
    run(go())

def big(ctx, n):
    """An item whose event is about 20 KB. Three hundred of them, about 6 MB, are four times what the buffers between
    a stream and a reader that stopped reading take on hera (1.5 to 1.8 MB), so that the stream's round, a page of
    them, waits on a write."""
    item = blank_item(f"qna:{n:012x}", "poll", "menu")
    item.update(since="2026-11-07T22:08:10.000Z", ask="x" * 20000, stream="rest")
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def ids_in(raw):
    """The ids of the frames in a stream's bytes, in order."""
    return [int(line[4:]) for line in raw.decode().split("\n") if line.startswith("id: ")]

def test_a_revocation_while_a_stalled_reader_holds_a_round_ends_the_stream_before_its_next_frame(tmp_path):
    # The review's probe: the revocation lands while the round waits on a write to a reader that stopped reading, when
    # no word on the bus reaches the stream. It sends no frame after that write, so nothing more of its page, nothing
    # of the revocation and nothing written after it, and it ends at once, not at its next keepalive.
    ctx = make_ctx(tmp_path); first = enrol(ctx)                  # seq 1 and 2
    second = enrol(ctx, 4, 5)                                     # seq 3 to 5: the first approves it
    ctx.keepalive_s = 30.0                                        # only the revocation can end it within the test
    for n in range(1, 301):
        big(ctx, n)                                               # seq 6 to 305: one page
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, second, "/v1/stream", "after=5", scalar=4)
            assert await r.content.readline() == b"id: 6\n"
            await asyncio.sleep(0.5)                              # the stream fills the buffers and waits on a write
            revoked = await signed(c, "POST", f"/v1/devices/{second}/revoke", keyid=first + ".roster", scalar=2,
                                   created=NOW, body=b'{"confirmed": true}')
            assert (revoked.status, head_seq(ctx.db)) == (200, 306)
            add(ctx, 999); ctx.bus.notify()                       # seq 307, written after the revocation
            rest = await asyncio.wait_for(r.content.read(), 2)
            assert r.content.at_eof()
            return ids_in(rest)
    sent = run(go())
    assert sent == list(range(7, sent[-1] + 1)) and sent[-1] < 305  # the page stopped where the revocation found it

def test_a_revocation_at_the_terminal_during_a_round_ends_the_stream_after_the_page_it_was_sending(tmp_path,
                                                                                                  monkeypatch):
    # The terminal's revocation reaches no bus, and the stream reads the store after it reads each page: it sends the
    # rest of the page it was sending, written before the revocation, then nothing more, the revocation included.
    monkeypatch.setattr(reads, "PAGE", 50)
    ctx = make_ctx(tmp_path); d = enrol(ctx)                     # seq 1 and 2
    ctx.keepalive_s = 30.0                                        # only the revocation can end it within the test
    for n in range(1, 301):
        big(ctx, n)                                               # seq 3 to 302, in pages of 3 to 52, 53 to 102...
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/stream", "after=2")
            assert await r.content.readline() == b"id: 3\n"
            await asyncio.sleep(0.5)                              # the stream fills the buffers and waits on a write
            revoke_device(ctx.db, d, "terminal", NOW)              # seq 303
            add(ctx, 999); ctx.bus.notify()                       # seq 304, written after the revocation
            rest = await asyncio.wait_for(r.content.read(), 2)
            assert r.content.at_eof() and not ctx.bus.is_closed(d)
            return ids_in(rest)
    sent = run(go())
    assert sent == list(range(4, sent[-1] + 1)) and sent[-1] < 302 and (sent[-1] - 2) % 50 == 0

def test_a_page_read_as_the_terminal_revokes_its_device_is_never_sent(tmp_path, monkeypatch):
    # The stream reads each page before the device's state: had it read the state first, a revocation committed
    # between the two reads would let the page out, the revocation's own event included.
    ctx = make_ctx(tmp_path); d = enrol(ctx)                     # seq 1 and 2
    ctx.keepalive_s = 30.0                                        # only the revocation can end it within the test
    read, armed = reads.events_after, []
    def events_after(db, after, limit):
        if armed and limit == reads.PAGE:                         # a page's read, not the one-event look before a wait
            armed.clear()
            revoke_device(ctx.db, d, "terminal", NOW)              # seq 4, committed just before the page is read
        return read(db, after, limit)
    monkeypatch.setattr(reads, "events_after", events_after)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/stream", "after=2")
            await frames(r, 2)                                    # the counts and the health
            armed.append(True); add(ctx, 1); ctx.bus.notify()     # seq 3
            assert await asyncio.wait_for(r.content.read(), 2) == b"" and r.content.at_eof()
    run(go())

@pytest.mark.parametrize("left", ["counts", "health", "keepalive", "nothing"])
def test_a_device_closed_on_the_bus_while_its_round_goes_out_gets_no_further_frame(tmp_path, left):
    # `close_device` lands while the round's frames go out, when the stream waits on no bus: the stream ends before
    # the next frame, the counts, the health or the keepalive that the round had left, or before its wait when it had
    # none left; and it ends quietly, since a revocation is no fault. The close comes from the hosts that the counts
    # read, or from the health, which is read after the counts.
    ctx = make_ctx(tmp_path); d = enrol(ctx)                     # seq 1 and 2
    ctx.keepalive_s = 30.0                                        # only the bus can end it within the test
    setup_logging(tmp_path / "gateway.log")
    closing, closer = [], "hosts" if left == "counts" else "health"
    def close(where):
        if closing and where == closer:
            ctx.bus.close_device(d)                               # the store still holds it active
            return True
        return False
    class Hosts:
        def hosts(self):
            close("hosts")
            return {}
    def health():
        closed = close("health")
        return {"at": "2026-11-07T22:20:15.000Z"} if closed and left == "health" else {}
    ctx.catalog, ctx.health = Hosts(), health
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/stream", "after=2")
            await frames(r, 2)                                    # the counts and the health
            closing.append(True)
            if left != "keepalive":
                add(ctx, 1)                                       # seq 3: its frame goes out first, then the counts
            ctx.bus.notify()
            rest = await asyncio.wait_for(r.content.read(), 2)
            return [frame.split("\n")[0] for frame in rest.decode().split("\n\n") if frame]
    assert run(go()) == {"counts": ["id: 3"], "health": ["id: 3", "event: counts"], "keepalive": [],
                         "nothing": ["id: 3", "event: counts"]}[left]
    assert (tmp_path / "gateway.log").read_text() == ""

def test_a_fault_once_the_stream_began_ends_it_and_logs_only_its_class(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    setup_logging(tmp_path / "gateway.log")
    def health():
        raise RuntimeError("Push the fix to ares-pipeline?")
    ctx.health = health
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/stream", "after=0")
            rest = await asyncio.wait_for(r.content.read(), 2)
            assert (r.status, rest.count(b"\n\n")) == (200, 3)    # two roster events and the counts, then the end
    run(go())
    raw = (tmp_path / "gateway.log").read_text()
    lines = [json.loads(line) for line in raw.splitlines()]
    assert lines == [{"at": lines[0]["at"], "event": "stream.failed", "device": d, "error": "runtimeerror"}]
    assert "Push" not in raw

def test_a_stream_whose_device_went_away_ends_quietly_at_its_next_write(tmp_path):
    # The gateway's own runner, unlike the test server, does not cancel a handler whose client has gone, so the stream
    # learns of it when a write finds the connection closed.
    ctx = make_ctx(tmp_path); d = enrol(ctx); ctx.keepalive_s = 0.05
    setup_logging(tmp_path / "gateway.log")
    async def go():
        runner = web.AppRunner(build_app(ctx))
        await runner.setup()
        try:
            await web.TCPSite(runner, "127.0.0.1", 0).start()
            port = runner.addresses[0][1]
            headers = sign_headers("GET", "/v1/stream", "after=2", b"", d + ".sig", 1, NOW, new_token())
            async with aiohttp.ClientSession() as session:
                async with session.get(URL(f"http://127.0.0.1:{port}/v1/stream?after=2", encoded=True),
                                       headers=headers) as r:
                    await frames(r, 2)
            # The handler, unless it has ended already, waits for the bus, and ends on its own at its next keepalive.
            await asyncio.wait_for(asyncio.gather(*(asyncio.all_tasks() - {asyncio.current_task()})), 2)
        finally:
            await runner.cleanup()
    run(go())
    assert (tmp_path / "gateway.log").read_text() == ""

@pytest.mark.parametrize("body", [
    b"{}", b'{"foreground": 1, "touched_at": null}', b'{"foreground": "true", "touched_at": null}',
    b'{"foreground": null, "touched_at": null}', b'{"foreground": true, "touched_at": "2026-11-07"}',
    b'{"foreground": true, "touched_at": 1794090009}', b'{"foreground": true, "touched_at": ""}', b"[]", b"{"])
def test_a_presence_report_out_of_cc16s_shape_is_malformed(tmp_path, body):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/presence", body=body, keyid=d + ".sig", scalar=1, created=NOW)
            assert (r.status, (await r.json())["error"]) == (400, MALFORMED)
    run(go())
    assert ctx.presence == {}

def test_presence_keeps_each_devices_latest_report_alone_and_records_nothing(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    records = ctx.db.execute("SELECT COUNT(*) FROM audit").fetchone()[0]
    async def post(c, body):
        r = await signed(c, "POST", "/v1/presence", body=body, keyid=d + ".sig", scalar=1, created=NOW)
        return r.status, await r.read()
    async def go():
        async with client_for(build_app(ctx)) as c:
            report = b'{"foreground": true, "touched_at": "2026-11-07T22:20:09.000Z", "model": "x"}'
            assert await post(c, report) == (204, b"")
            assert ctx.presence == {d: {"foreground": True, "touched_at": "2026-11-07T22:20:09.000Z"}}
            assert await post(c, b'{"foreground": false, "touched_at": null}') == (204, b"")
            assert ctx.presence == {d: {"foreground": False, "touched_at": None}}
            assert await post(c, b'{"foreground": true}') == (204, b"")  # a missing key reads as null (CC-3)
            assert ctx.presence == {d: {"foreground": True, "touched_at": None}}
    run(go())
    assert ctx.db.execute("SELECT COUNT(*) FROM audit").fetchone()[0] == records

def test_the_engine_wakes_the_streams_after_a_tick_that_wrote_and_only_then(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=NOW, router_rows=[RouterRow(**router_row())]))
    async def go():
        woken = asyncio.create_task(ctx.bus.wait(30))
        await asyncio.sleep(0)
        head = head_seq(ctx.db)
        await engine.tick()
        assert head_seq(ctx.db) > head
        await asyncio.wait_for(woken, 1)
        idle = asyncio.create_task(ctx.bus.wait(30))
        await asyncio.sleep(0)
        head = head_seq(ctx.db)
        await engine.tick()
        await asyncio.sleep(0)
        assert head_seq(ctx.db) == head and not idle.done()
        idle.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await idle
    run(go())

def test_a_tick_that_fails_after_writing_still_wakes_the_streams(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=NOW, router_rows=[RouterRow(**router_row())]))
    async def withdraw(snap):
        raise RuntimeError("a rule failed")
    engine._withdraw = withdraw                                   # after registration has written
    async def go():
        woken = asyncio.create_task(ctx.bus.wait(30))
        await asyncio.sleep(0)
        with pytest.raises(RuntimeError):
            await engine.tick()
        await asyncio.wait_for(woken, 1)
    run(go())

def test_the_bus_wakes_every_waiter_at_the_next_notify_and_closes_a_device_for_good():
    bus = Bus()
    bus.notify()                                                  # no one waits, and nothing is kept for later
    async def go():
        loop = asyncio.get_running_loop()
        started = loop.time()
        await bus.wait(0.05)
        assert loop.time() - started >= 0.04
        waiters = [asyncio.create_task(bus.wait(30)) for _ in range(2)]
        await asyncio.sleep(0)
        bus.notify()
        await asyncio.wait_for(asyncio.gather(*waiters), 1)
        waiter = asyncio.create_task(bus.wait(30))
        await asyncio.sleep(0)
        assert not bus.is_closed("7c1e2b9a40d3")
        bus.close_device("7c1e2b9a40d3")
        await asyncio.wait_for(waiter, 1)
        assert bus.is_closed("7c1e2b9a40d3") and not bus.is_closed("aaaaaaaaaaaa")
    run(go())


# The coordinator's rulings on Task 27 (applied in Task 30c): the roster's calls wake the streams, a replay that a
# compaction overtakes ends for the app's resync, a gone item's events say nothing false of it, and a revocation
# clears the device's presence.

from agent_inbox.pairing import confirm_pairing as confirm

def ipad(ctx, sig=4, roster_key=5):
    """C6.2's body for an iPad with the keys whose private scalars are `sig` and `roster_key`, under a fresh code."""
    return json.dumps({"code": issue_pair_code(ctx.db, ctx.cfg, ctx.pin, NOW).code, "name": "iPad",
                       "platform": "ipados", "model": "iPad16,3", "os": "26.2", "key_storage": "secure-enclave",
                       "sig_key": b64url(point_of(sig)), "roster_key": b64url(point_of(roster_key)),
                       "build": {"commit": "dev", "profile_expires_at": None}, "rekey": None}).encode()

def test_a_pairing_an_approval_and_a_revocation_wake_the_other_streams_at_once(tmp_path):
    ctx = make_ctx(tmp_path); first = enrol(ctx)                  # seq 1 and 2
    third = enrol(ctx, 7, 8)                                      # seq 3 to 5: a device to revoke
    ctx.keepalive_s = 30.0                                        # only the bus wakes it within the test
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, first, "/v1/stream", "after=5")
            await frames(r, 2)                                    # the counts and the health
            paired = await signed(c, "POST", "/v1/pair", keyid="pair:" + b64url(point_of(4)), scalar=4, created=NOW,
                                  body=ipad(ctx))
            second = (await paired.json())["device_id"]
            assert [f[:2] for f in await frames(r, 1)] == [["id: 6", "event: roster"]]
            confirm(ctx.db, second, NOW)                          # seq 7, at the terminal, which reaches no bus
            approved = await signed(c, "POST", f"/v1/devices/{second}/approve", keyid=first + ".roster", scalar=2,
                                    created=NOW, body=b"{}")
            assert approved.status == 200
            assert [f[:2] for f in await frames(r, 2)] == [["id: 7", "event: roster"], ["id: 8", "event: roster"]]
            revoked = await signed(c, "POST", f"/v1/devices/{third}/revoke", keyid=first + ".roster", scalar=2,
                                   created=NOW, body=b'{"confirmed": true}')
            assert revoked.status == 200
            assert [f[:2] for f in await frames(r, 1)] == [["id: 9", "event: roster"]]
    run(go())

def test_a_replay_that_a_compaction_overtakes_ends_with_resync(tmp_path, monkeypatch):
    # The compaction deletes events after the stream's cursor while it replays: the replay would pass over them unseen,
    # so the stream ends, and the app's sync before it reconnects meets 410 `resync` (C2.5).
    monkeypatch.setattr(reads, "PAGE", 2)
    ctx = make_ctx(tmp_path); d = enrol(ctx)                     # seq 1 and 2
    for n in (1, 2, 3):
        item = add(ctx, n)                                        # seq 3, 5 and 7
        put_item(ctx.db, {**item, "state": "answered", "stream": None}, float(NOW), ctx.tag_key)  # 4, 6 and 8
    ctx.keepalive_s = 30.0                                        # only the end can end it within the test
    setup_logging(tmp_path / "gateway.log")
    read, armed = reads.events_after, [True]
    def events_after(db, after, limit):
        if armed and (after, limit) == (4, reads.PAGE):          # the replay's third page
            armed.clear()
            compact(ctx.db, NOW + 31 * 86400.0)                   # every event deleted, through seq 8
        return read(db, after, limit)
    monkeypatch.setattr(reads, "events_after", events_after)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await get(c, d, "/v1/stream", "after=0")
            rest = await asyncio.wait_for(r.content.read(), 2)
            assert r.content.at_eof()
            return ids_in(rest)
    assert run(go()) == [1, 2, 3, 4]
    lines = [json.loads(line) for line in (tmp_path / "gateway.log").read_text().splitlines()]
    assert lines == [{"at": lines[0]["at"], "event": "stream.ended", "device": d, "code": "resync"}]

def test_a_gone_items_events_are_withheld_and_say_nothing_false_of_it(tmp_path):
    # Its text is withheld, since the gateway cannot tell whose it was, but it is not said to be Positron's.
    ctx = make_ctx(tmp_path)
    gone = add(ctx, 2)                                            # seq 1, written with its text
    put_item(ctx.db, {**gone, "state": "answered", "stream": None}, float(NOW), ctx.tag_key)  # seq 2
    prune(ctx.db, NOW + 31 * 86400.0)
    enrol(ctx)
    events = sync_body(ctx, roster(ctx.db)[0], 0, 500, 0)["events"]
    for event in events[:2]:
        data = event["data"]
        assert (data["id"], data["positron"], data["withheld"], data["ask"], data["display_digest"]) == (
            gone["id"], False, True, None, gone["display_digest"])

def test_a_revocation_clears_the_revoked_devices_presence(tmp_path):
    ctx = make_ctx(tmp_path); first = enrol(ctx)
    second = enrol(ctx, 4, 5)                                     # the first approves it (Task 31)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for device, scalar in ((first, 1), (second, 4)):
                r = await signed(c, "POST", "/v1/presence", body=b'{"foreground": true, "touched_at": null}',
                                 keyid=device + ".sig", scalar=scalar, created=NOW)
                assert r.status == 204
            r = await signed(c, "POST", f"/v1/devices/{second}/revoke", keyid=first + ".roster", scalar=2,
                             created=NOW, body=b'{"confirmed": true}')
            assert r.status == 200
    run(go())
    assert list(ctx.presence) == [first]


# The `fleet` frame (C2.4, CC-52; the dashboard's Task 9): `{"fleet_rev", "at"}` alone, with no `id:`, to every stream
# when the collector's revision moves, at most one in 10 s to a stream, the newest revision; none when a stream opens.

from agent_inbox.readers.catalog import HostState
from tests.fakes import FIXTURES

async def next_event(resp):
    """The next frame that is no comment."""
    while True:
        (frame,) = await frames(resp, 1)
        if not frame[0].startswith(":"):
            return frame

async def no_fleet_frame(ctx, resp):
    """Show that the stream `resp` has no `fleet` frame to send: two items are stored, one after the other, and every
    frame up to the second one's event is read. A round sends its events first and a `fleet` frame last (C2.4), so
    a frame that the first item's round sent stands behind that item's event and its `counts`, which are read before
    the second item is stored, and ahead of the second item's event: reading one item alone could never see it (M31
    of the dashboard's whole-branch review)."""
    async def stored(n):
        """Store item `n`, wake the streams, and give the frames up to and with its event."""
        add(ctx, n); ctx.bus.notify(); got = []
        while not got or got[-1][1:2] != ["event: item"]:
            got.extend(await frames(resp, 1))
        return got
    first = await stored(1)
    tally = await next_event(resp)                            # the first item's round has gone on past its events
    assert tally[0] == "event: counts"
    assert not any(frame[0] == "event: fleet" for frame in [*first, *await stored(2)])

def fleet_stream(tmp_path):
    """A fixture-fleet context with one device, whose catalog lists hera from `rows`, the fixture's three, the second
    at a workflow's fourth step; the device; the rows; and `move(title)`: hera listed again with its first session
    retitled, and the fleet built, as the engine's tick builds it."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.keepalive_s = 30.0   # only the bus wakes it
    rows = json.loads((FIXTURES / "catalog_list.json").read_text())
    rows[1]["background_work"] = {"kind": "workflow", "task": "t", "step": 4, "steps": 5, "elapsed": "7m"}
    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner({("list",): rows}, []))
    async def move(title):
        rows[0]["title"] = title; await ctx.catalog.refresh_local(); ctx.fleet.refresh(ctx.clock.now())
    return ctx, d, rows, move

def test_the_frames_gap_is_cc52s_ten_seconds():
    assert reads.FLEET_FRAME_GAP_S == 10.0

def test_a_fleet_frame_follows_each_move_at_most_one_in_ten_seconds(tmp_path):
    ctx, d, rows, move = fleet_stream(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await move("a")                                   # revision 1, before the stream opens
            r = await get(c, d, "/v1/stream", "after=2")
            assert [f[0] for f in await frames(r, 2)] == ["event: counts", "event: health"]    # a stream that opens gets none
            await move("b")                                   # the collector wakes the bus itself
            assert await next_event(r) == ["event: fleet", 'data: {"fleet_rev":2,"at":"2026-11-07T22:20:10.000Z"}']   # no id:
            await move("c"); await move("d")                  # revisions 3 and 4, inside the 10 s
            ctx.clock.advance(10); ctx.bus.notify()
            assert await next_event(r) == ["event: fleet", 'data: {"fleet_rev":4,"at":"2026-11-07T22:20:20.000Z"}']   # the newest alone
            ctx.fleet.refresh(ctx.clock.now()); ctx.clock.advance(10)
            await no_fleet_frame(ctx, r)                      # no move, no frame, though its ten seconds have ended
    run(go())

def test_a_frame_held_back_goes_out_when_its_ten_seconds_end_with_no_word_on_the_bus(tmp_path):
    # The plan's Decision 9: a stream that holds a frame back wakes when the gap ends, whatever its keepalive. The gap
    # is counted on the monotonic clock, which this test alone moves: first all of it but a quarter of a second.
    ctx, d, rows, move = fleet_stream(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await move("a")
            r = await get(c, d, "/v1/stream", "after=2")
            await frames(r, 2)
            await move("b")
            assert (await next_event(r))[1] == 'data: {"fleet_rev":2,"at":"2026-11-07T22:20:10.000Z"}'
            ctx.clock.advance(reads.FLEET_FRAME_GAP_S - 0.25); await move("c")              # held back: 0.25 s of the gap are left
            assert await frames(r, 1) == [[": keepalive 2026-11-07T22:20:19.750Z"]]   # the round that held it back
            ctx.clock.advance(0.25)                           # the gap ends, and nothing tells the bus
            assert await next_event(r) == ["event: fleet", 'data: {"fleet_rev":3,"at":"2026-11-07T22:20:20.000Z"}']
    run(go())

def test_a_move_after_a_rounds_frames_went_out_is_framed_without_waiting_for_the_bus(tmp_path, monkeypatch):
    # The revision moves once the round has looked at it and before the stream waits, as when a tick ends while a frame
    # goes out: its word on the bus wakes no stream, and the frame follows all the same, not a keepalive later.
    ctx, d, rows, move = fleet_stream(tmp_path)
    read, armed = reads.events_after, [True]
    def events_after(db, after, limit):
        if armed and limit == 1:                              # the round's last look at the log, before its wait
            armed.clear()
            hera = ctx.catalog.hosts()["hera"]
            ctx.catalog.set_hosts({"hera": HostState(True, hera.since - 60, hera.listed_at)})
            ctx.fleet.refresh(ctx.clock.now())                # revision 2
        return read(db, after, limit)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await move("a")
            monkeypatch.setattr(reads, "events_after", events_after)
            r = await get(c, d, "/v1/stream", "after=2")
            tally, health, fleet = await frames(r, 3)
            assert (tally[0], health[0]) == ("event: counts", "event: health")
            assert fleet == ["event: fleet", 'data: {"fleet_rev":2,"at":"2026-11-07T22:20:10.000Z"}']
    run(go())

def test_no_frame_follows_a_listing_that_changes_only_activity(tmp_path):    # Review Focus 2
    ctx, d, rows, move = fleet_stream(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await move("a")                                   # revision 1
            r = await get(c, d, "/v1/stream", "after=2")
            await frames(r, 2)
            for row in rows:
                row["last_activity_at"] = "2026-11-07T22:20:09Z"
            rows[1]["background_work"].update(step=5, elapsed="8m12s")
            await ctx.catalog.refresh_local(); ctx.fleet.refresh(ctx.clock.now())    # hera listed again, the fleet built
            ctx.clock.advance(10)
            await no_fleet_frame(ctx, r); assert ctx.fleet.rev == 1
            assert ctx.catalog.session(rows[1]["id"]).last_activity_at == NOW - 1    # the listing was read
    run(go())

def test_a_revoked_device_gets_no_fleet_frame(tmp_path):
    ctx, d, rows, move = fleet_stream(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await move("a")
            r = await get(c, d, "/v1/stream", "after=2")
            await frames(r, 2)
            ctx.bus.close_device(d); await move("b")
            rest = await asyncio.wait_for(r.content.read(), 60)   # the stream's end, which must come (M39)
            assert r.content.at_eof() and ctx.fleet.rev == 2
            assert not any(line.startswith(b"event: fleet") for line in rest.split(b"\n"))
    run(go())

def test_a_context_with_no_collector_sends_no_fleet_frame(tmp_path):
    ctx, d, rows, move = fleet_stream(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            collector, ctx.fleet = ctx.fleet, None            # the app is built: the stream finds no collector
            r = await get(c, d, "/v1/stream", "after=2")
            await frames(r, 2)
            rows[0]["title"] = "a"; await ctx.catalog.refresh_local(); collector.refresh(ctx.clock.now())
            ctx.clock.advance(10)
            assert collector.rev == 1
            await no_fleet_frame(ctx, r)
    run(go())
