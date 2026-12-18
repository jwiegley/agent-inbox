# gateway/tests/test_item_writes.py
import json
from agent_inbox.api.app import build_app
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, get_item
from agent_inbox.cli import main
from tests.helpers import REQUIRED_KEYS, run, client_for, signed, make_ctx, enrol, records

NOW = 1794090010

def add(ctx, item_id, kind, **kw):
    item = blank_item(item_id, kind, "page" if kind == "notice" else "menu")
    item.update(since="2026-11-07T22:08:10.000Z", stream="rest", **kw)
    item["native"]["dedupe_key"] = "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae"
    item["native"]["location"] = "local/ares-pipeline"
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def post(c, d, path, payload):
    return signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=d + ".sig", scalar=1, created=NOW)

def chat_by(via):
    """An item's escapes whose Chat is enabled by `via`, as a shaper gives it (C1.2), and no other escape."""
    return {"reply": None, "chat": {"enabled": True, "via": via, "reason": None}, "more": None, "drop": None}

def test_read_noise_and_return(tmp_path, capsys):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, "qna:000000000001", "poll"); add(ctx, "page:" + "4" * 32, "notice"); add(ctx, "chat:0a1b2c3d-1794000000", "chat")
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, "/v1/items/qna:000000000001/read", {"read": True, "reason": "noise", "hold_ms": 0})
            assert r.status == 202
            await ctx.holds.tick(NOW)
            item = get_item(ctx.db, "qna:000000000001")
            assert (item["state"], item["reason"]["code"]) == ("marked_read", "noise")
            r = await post(c, d, "/v1/items/chat:0a1b2c3d-1794000000/read", {"read": True, "reason": "read", "hold_ms": 0})
            assert (await r.json())["error"]["code"] == "use_done"
            r = await post(c, d, "/v1/items/read", {"ids": ["page:" + "4" * 32, "qna:000000000001"], "hold_ms": 0})
            assert (await r.json())["error"]["code"] == "notices_only"
            r = await post(c, d, "/v1/items/read", {"ids": ["page:" + "4" * 32], "hold_ms": 0})
            assert r.status == 202
            await ctx.holds.tick(NOW)
            assert get_item(ctx.db, "page:" + "4" * 32)["state"] == "marked_read"
    run(go())
    assert main(["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "noise", "--json"]) == 0
    (report,) = json.loads(capsys.readouterr().out)
    assert (report["item_id"], report["location"]) == ("qna:000000000001", "local/ares-pipeline")

def test_reply_and_chat(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    # Task 5b: an ordinary session's item opens its session's chat by the direct route (C3.3; the ruling 1 of phase 2A)
    add(ctx, "qna:000000000001", "poll", escapes=chat_by("conductor"),
        asker={**blank_item("qna:000000000001", "poll", "menu")["asker"], "session_id": "0a1b2c3d-1794000000"})
    add(ctx, "stq:nix-steward:nix-4", "poll", escapes=chat_by("conductor"), asker={"session_id": "5e6f7a8b-1794003600",
        "title": "nix-steward", "tool": "claude", "host": "hera", "group": "conductor", "conductor": "nix-steward",
        "steward": "nix-steward", "topic": "nix-config"})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, "/v1/items/stq:nix-steward:nix-4/chat", {})
            assert (r.status, await r.json()) == (200, {"chat_id": "chat:5e6f7a8b-1794003600", "created": True})
            r = await post(c, d, "/v1/items/qna:000000000001/chat", {})
            assert (r.status, await r.json()) == (200, {"chat_id": "chat:0a1b2c3d-1794000000", "created": True})
    run(go())


# Beyond the brief: Mark read, Not a question and unread as holds, with their returns, undo and restart; what may be
# marked; a batch of notices as one hold; the records of every call; no typed token spent; Reply's checks; Chat on an
# item; and the noise command.

import pytest
from pathlib import Path
from agent_inbox.api import writes
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.lifecycle import close, counts, reopen
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.store import return_at, set_return_at
from tests.fakes import FakeSources
from tests.helpers import router_row

TZ = "America/Los_Angeles"
QNA = "qna:000000000001"
PAGE = "page:" + "4" * 32
CHAT = "chat:0a1b2c3d-1794000000"
STQ = "stq:nix-steward:nix-4"
STEWARD_CHAT = "chat:5e6f7a8b-1794003600"
DEDUPE = "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae"
MESSAGE_ID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
OTHER_MESSAGE_ID, THIRD_MESSAGE_ID = "5d3a0b2f-9c4e-4a7b-8d2f-3e4a5b6c7d8e", "6e4b1c3a-0d5f-4b8c-9e3a-4f5b6c7d8e9f"
FIX = Path(__file__).parent / "fixtures"
HOLD_KEYS = ["hold_id", "due_at", "op", "target", "answer_id", "message_id", "replayed"]  # C3.1's 202, in its order
SIG_KEYS = ("keyid", "signature", "signature_input", "content_digest")

def read(c, d, item_id, read_=True, reason="read", hold_ms=3000):
    return post(c, d, f"/v1/items/{item_id}/read", {"read": read_, "reason": reason, "hold_ms": hold_ms})

def unread(c, d, item_id, hold_ms=3000):
    return read(c, d, item_id, False, None, hold_ms)

def reply(c, d, item_id, text, **kw):
    return post(c, d, f"/v1/items/{item_id}/reply",
                {"message_id": MESSAGE_ID, "text": text, "display_digest": "0" * 64, "hold_ms": 3000, **kw})

async def refusal(r):
    return r.status, (await r.json())["error"]["code"]

def noise_rows(ctx):
    return [tuple(row) for row in ctx.db.execute("SELECT item_id, dedupe_key, location, device_id, at FROM noise")]

def hold_states(ctx):
    return [row["state"] for row in ctx.db.execute("SELECT state FROM holds ORDER BY rowid")]

def rewrite(ctx, item_id, **changes):
    return put_item(ctx.db, {**get_item(ctx.db, item_id), **changes}, float(NOW), ctx.tag_key)

from tests.helpers import until  # the whole-branch review's M64

# Mark read and Not a question.

def test_mark_read_holds_the_item_out_of_the_stream_then_marks_it_read_with_its_return(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll"); add(ctx, PAGE, "notice")
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await read(c, d, QNA)
            got = await r.json()
            assert r.status == 202 and list(got) == HOLD_KEYS
            assert got == {"hold_id": got["hold_id"], "due_at": ts(NOW + 3), "op": "read", "target": QNA,
                           "answer_id": None, "message_id": None, "replayed": False}
            held = get_item(ctx.db, QNA)
            assert (held["state"], held["stream"], held["reason"]) == ("held", None, None)
            assert await ctx.holds.tick(NOW + 2) == []
            await ctx.holds.tick(NOW + 3)
            await read(c, d, PAGE)
            await ctx.holds.tick(NOW + 3)
    run(go())
    item, notice = get_item(ctx.db, QNA), get_item(ctx.db, PAGE)
    marked = {"code": "marked_read", "text": "Marked read", "at": ts(NOW)}
    assert (item["state"], item["stream"], item["reason"]) == ("marked_read", None, marked)
    assert return_at(ctx.db, QNA) == NOW + 1800  # a question comes back once, 30 minutes on (§4.7; J241)
    assert notice["state"] == "marked_read" and return_at(ctx.db, PAGE) is None  # a notice never does
    assert noise_rows(ctx) == [] and hold_states(ctx) == ["applied", "applied"]

@pytest.mark.parametrize("kind,reason,after", [
    ("poll", "read", 1800), ("yesno", "read", 1800),  # J241 (CC-205): a question's 30 minutes
    ("chat", "read", 14400),                          # a prose chat keeps §4.7's 4 hours
    ("notice", "read", None),                         # "Notices are unchanged"
    ("poll", "noise", None), ("yesno", "noise", None), ("chat", "noise", None),  # Not a question: nothing waits on him
])
def test_the_return_that_a_mark_read_keeps_is_its_kinds(tmp_path, kind, reason, after):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, PAGE, kind)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, PAGE, reason=reason)).status == 202
            assert [hold["op"] for hold in await ctx.holds.tick(NOW + 3)] == ["read"]
    run(go())
    item = get_item(ctx.db, PAGE)
    assert (item["kind"], item["state"], item["reason"]["code"]) == (
        kind, "marked_read", "noise" if reason == "noise" else "marked_read")
    assert return_at(ctx.db, PAGE) == (None if after is None else NOW + after)

def test_a_return_set_already_stands_and_an_item_back_once_comes_back_no_more(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll"); add(ctx, "qna:000000000002", "poll")
    set_return_at(ctx.db, QNA, NOW + 600.0)  # set by a Mark read before an unread from the history
    rewrite(ctx, "qna:000000000002", marks={**blank_item(QNA, "poll", "menu")["marks"], "returned": True})
    async def go():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, QNA)
            await read(c, d, "qna:000000000002")
            await ctx.holds.tick(NOW + 3)
    run(go())
    assert return_at(ctx.db, QNA) == NOW + 600.0
    assert get_item(ctx.db, "qna:000000000002")["state"] == "marked_read"
    assert return_at(ctx.db, "qna:000000000002") is None

def test_not_a_question_records_the_pages_key_and_place_and_cancels_any_return(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    set_return_at(ctx.db, QNA, NOW + 600.0)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, QNA, reason="noise")
            assert noise_rows(ctx) == []  # nothing is reported while the hold may still be undone
            await ctx.holds.tick(NOW + 3)
    run(go())
    item = get_item(ctx.db, QNA)
    assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("marked_read", "noise", "Noise")
    assert return_at(ctx.db, QNA) is None  # Not a question says that nothing waits on John
    assert noise_rows(ctx) == [(QNA, DEDUPE, "local/ares-pipeline", d, float(NOW))]

def test_an_undone_mark_read_puts_the_item_back_and_reports_nothing(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            hold = await (await read(c, d, QNA, reason="noise")).json()
            r = await signed(c, "DELETE", f"/v1/holds/{hold['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
            assert await ctx.holds.tick(NOW + 3) == []
            return hold["hold_id"]
    hold_id = run(go())
    item = get_item(ctx.db, QNA)
    assert (item["state"], item["stream"]) == ("open", "rest") and noise_rows(ctx) == []
    assert return_at(ctx.db, QNA) is None and hold_states(ctx) == ["cancelled"]
    # amended for the coordinator's ruling on Task 32 (in 35c): the reason travels with the hold, no module keeps it
    assert ctx.db.execute("SELECT note FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()["note"] == "noise"

def test_a_restart_drops_a_pending_mark_read_and_the_item_is_back(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            return (await (await read(c, d, QNA, reason="noise")).json())["hold_id"]
    hold_id = run(go())
    assert ctx.holds.drop_pending_at_start(NOW + 1) == 1
    item = get_item(ctx.db, QNA)
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("open", "rest", "Not sent: gateway restarted")
    # amended for the coordinator's ruling on Task 32 (in 35c): no module keeps the reason, which the hold carries
    assert run(ctx.holds.tick(NOW + 3)) == [] and noise_rows(ctx) == [] and hold_states(ctx) == ["dropped"]
    assert ctx.db.execute("SELECT note FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()["note"] == "noise"

def test_a_read_hold_that_no_read_call_placed_takes_no_effect_and_its_item_is_back(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    # held, and back once already after Mark read: the mark stays when it is back (the review of Task 32)
    rewrite(ctx, QNA, state="held", stream=None, marks={**get_item(ctx.db, QNA)["marks"], "returned": True})
    ctx.holds.place(d, "read", QNA, 0, float(NOW))  # off the loop: the next tick applies it, with no reason kept
    assert [hold["op"] for hold in run(ctx.holds.tick(NOW))] == ["read"]
    item = get_item(ctx.db, QNA)
    assert (item["state"], item["stream"], return_at(ctx.db, QNA)) == ("open", "rest", None) and noise_rows(ctx) == []
    assert item["marks"]["returned"] is True

def test_an_item_that_resolves_during_its_mark_read_keeps_its_own_end(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="")
    put_item(ctx.db, item, float(NOW), ctx.tag_key)
    discord = RouterRow(**router_row(status="recorded", reply="1435990000000000000", choice=2))
    engine = Engine(ctx, FakeSources(now=NOW + 1, router_rows=[discord], stewards={}))
    ctx.holds.attach(engine)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, item["id"], reason="noise")
            await engine.tick()  # answered on Discord inside the hold
            assert await ctx.holds.tick(NOW + 3) == []
    run(go())
    assert get_item(ctx.db, item["id"])["state"] == "answered_on_discord"
    assert hold_states(ctx) == ["dropped"] and noise_rows(ctx) == []

def test_a_held_or_sending_item_takes_no_read_and_one_that_left_the_stream_none_either(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    answer = {"answer_id": MESSAGE_ID, "by": "app", "device_id": d, "via": None, "path": "screen", "choice": "1",
              "condition": None, "text": None, "given_at": ts(NOW - 5), "hold_id": None, "due_at": None,
              "receipt": {"state": "sending", "code": None, "text": "Sending 1", "at": ts(NOW)}, "decision": None}
    add(ctx, QNA, "poll")
    rewrite(ctx, QNA, state="sending", stream=None, answer=answer)
    add(ctx, "qna:000000000002", "poll")
    add(ctx, "qna:000000000003", "poll")
    rewrite(ctx, "qna:000000000003", **close(get_item(ctx.db, "qna:000000000003"), "resolved_elsewhere",
                                             "question_gone", NOW, TZ))
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await read(c, d, QNA)
            got = await r.json()
            assert (r.status, got["error"]["code"], got["winner"]["by"], got["winner"]["device_id"]) == (
                409, "already_answered", "app", d)
            assert await refusal(await unread(c, d, QNA)) == (409, "already_answered")
            assert (await read(c, d, "qna:000000000002")).status == 202  # now held by its own Mark read
            assert await refusal(await read(c, d, "qna:000000000002", reason="noise")) == (409, "already_answered")
            assert await refusal(await read(c, d, "qna:000000000003")) == (409, "already_answered")
    run(go())
    assert get_item(ctx.db, QNA)["state"] == "sending" and hold_states(ctx) == ["held"]

@pytest.mark.parametrize("payload,status,code", [
    ({"read": "yes", "reason": "read", "hold_ms": 0}, 400, "malformed"),
    ({"read": True, "reason": "noisy", "hold_ms": 0}, 400, "malformed"),
    ({"read": True, "reason": None, "hold_ms": 0}, 400, "malformed"),
    ({"read": False, "reason": "read", "hold_ms": 0}, 400, "malformed"),
    ({"reason": "read", "hold_ms": 0}, 400, "malformed"),
    ({"read": True, "reason": "read"}, 422, "invalid_hold"),
    ({"read": True, "reason": "read", "hold_ms": 10001}, 422, "invalid_hold"),
    ({"read": True, "reason": "read", "hold_ms": True}, 422, "invalid_hold")])
def test_a_read_body_out_of_c3_3s_shape_is_refused_and_nothing_is_held(tmp_path, payload, status, code):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await post(c, d, f"/v1/items/{QNA}/read", payload)) == (status, code)
    run(go())
    assert hold_states(ctx) == [] and get_item(ctx.db, QNA)["state"] == "open"

def test_the_switches_and_the_item_come_before_the_hold(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await read(c, d, "qna:00000000000f")) == (404, "not_found")
            assert await refusal(await read(c, d, "nothing")) == (404, "not_found")
            assert await refusal(await unread(c, d, CHAT)) == (404, "not_found")
            ctx.cfg.kill_switch_path.write_text("")
            assert await refusal(await read(c, d, QNA)) == (503, "writes_disabled")
            assert await refusal(await post(c, d, "/v1/items/read", {"ids": [QNA], "hold_ms": 0})) == (
                503, "writes_disabled")
    run(go())
    assert hold_states(ctx) == []

def test_mark_read_takes_no_typed_token(tmp_path):
    # §13.9: a device's typed operations come 5 at once; Mark read types nothing, so six in a row are all held
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    ids = [f"qna:00000000000{n}" for n in range(1, 7)]
    for item_id in ids:
        add(ctx, item_id, "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            return [(await read(c, d, item_id)).status for item_id in ids]
    assert run(go()) == [202] * 6

# Unread.

def test_unread_brings_a_marked_read_item_back_once_its_hold_is_over_and_an_undo_leaves_it_read(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, QNA)
            await ctx.holds.tick(NOW + 3)
            got = await (await unread(c, d, QNA)).json()
            assert (got["op"], got["target"]) == ("unread", QNA)
            assert get_item(ctx.db, QNA)["state"] == "marked_read"  # the hold leaves it as it is, out of the stream
            r = await signed(c, "DELETE", f"/v1/holds/{got['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200 and get_item(ctx.db, QNA)["state"] == "marked_read"
            await unread(c, d, QNA)
            await ctx.holds.tick(NOW + 3)
    run(go())
    item = get_item(ctx.db, QNA)
    assert (item["state"], item["stream"], item["reason"], item["marks"]["returned"]) == ("open", "rest", None, False)
    assert hold_states(ctx) == ["applied", "cancelled", "applied"]

def test_an_item_back_once_keeps_its_mark_through_an_unread_so_it_comes_back_no_more(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    rewrite(ctx, QNA, marks={**get_item(ctx.db, QNA)["marks"], "returned": True})
    async def go():
        async with client_for(build_app(ctx)) as c:
            for call in (read, unread, read):
                await call(c, d, QNA)
                await ctx.holds.tick(NOW + 3)
    run(go())
    item = get_item(ctx.db, QNA)
    assert (item["state"], item["marks"]["returned"], return_at(ctx.db, QNA)) == ("marked_read", True, None)

def test_a_missed_menu_read_then_unread_has_reply_and_chat_present_and_disabled_again(tmp_path):
    # the review of Task 3, I1: Mark read gives the menu its listed session's chat, unheld; back by Mark unread, no tick
    # re-shapes an open missed menu, so reopen gives it its own escapes again
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    off = {"enabled": False, "via": None, "reason": "Answer at the terminal: the session on hera"}
    menu = "menu:0a1b2c3d-1794000000"
    add(ctx, menu, "poll", asker={**blank_item(menu, "poll", "menu")["asker"], "session_id": "0a1b2c3d-1794000000"},
        escapes={"reply": off, "chat": off, "more": None, "drop": None})
    async def go():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, menu)
            await ctx.holds.tick(NOW + 3)
            assert get_item(ctx.db, menu)["escapes"]["chat"]["via"] == "conductor"
            await unread(c, d, menu)
            await ctx.holds.tick(NOW + 3)
    run(go())
    item = get_item(ctx.db, menu)
    assert (item["state"], item["escapes"]) == ("open", {"reply": off, "chat": off, "more": None, "drop": None})

def test_unread_applies_only_to_a_marked_read_item(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    add(ctx, "qna:000000000002", "poll")
    rewrite(ctx, "qna:000000000002", **close(get_item(ctx.db, "qna:000000000002"), "answered", "answered", NOW, TZ,
                                             key="1", secs=9))
    async def go():
        async with client_for(build_app(ctx)) as c:
            # amended for M52 of the whole-branch review: an item no longer marked read has changed, which C3.3 names
            # `item_changed`; it needs no pane
            assert await refusal(await unread(c, d, QNA)) == (409, "item_changed")
            assert await refusal(await unread(c, d, "qna:000000000002")) == (409, "item_changed")
            await read(c, d, QNA)  # held by a Mark read: in flight, which an unread meets as an answer would
            assert await refusal(await unread(c, d, QNA)) == (409, "already_answered")
    run(go())
    assert hold_states(ctx) == ["held"]
    assert ctx.switches.breaker()["tripped"] is False  # no strike: no display digest was compared

def test_an_unread_that_finds_its_item_no_longer_marked_read_changes_nothing(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, QNA, hold_ms=0)
            await until(lambda: get_item(ctx.db, QNA)["state"] == "marked_read")
            await unread(c, d, QNA)
            # an answer from the history holds the item inside the unread's hold (§4.7: it stays answerable there)
            rewrite(ctx, QNA, state="held", stream=None, reason=None,
                    answer=own_answer(d, "held", "Answered 1 · Undo", hold_id=MESSAGE_ID))
            answered = get_item(ctx.db, QNA)
            await ctx.holds.tick(NOW + 3)
            return answered
    answered = run(go())
    assert get_item(ctx.db, QNA) == answered and hold_states(ctx) == ["applied", "applied"]

# A batch of notices.

def test_a_batch_of_notices_is_one_hold_and_one_undo(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    pages = ["page:" + str(n) * 32 for n in (4, 5, 6)]
    for page_id in pages:
        add(ctx, page_id, "notice")
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, "/v1/items/read", {"ids": pages + [pages[0]], "hold_ms": 3000})
            got = await r.json()
            assert r.status == 202 and list(got) == HOLD_KEYS
            assert (got["op"], got["target"], got["answer_id"], got["message_id"]) == (
                "read-batch", pages[0], None, None)
            assert [get_item(ctx.db, page_id)["state"] for page_id in pages] == ["held"] * 3
            r = await signed(c, "DELETE", f"/v1/holds/{got['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert (await r.json())["state"] == "cancelled"
            # amended for the coordinator's ruling on Task 32 (in 35c): the notices' states travel with the hold
            row = ctx.db.execute("SELECT prior_state FROM holds").fetchone()
            assert sorted(json.loads(row["prior_state"])) == sorted(pages)
    run(go())
    assert [(get_item(ctx.db, page_id)["state"], get_item(ctx.db, page_id)["stream"]) for page_id in pages] == [
        ("open", "rest")] * 3
    (targets,) = [json.loads(row["targets"]) for row in ctx.db.execute("SELECT targets FROM holds")]
    assert targets == pages

def test_a_batch_marks_each_notice_still_held_and_passes_over_one_that_left_its_hold(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    pages = ["page:" + str(n) * 32 for n in (4, 5)]
    for page_id in pages:
        add(ctx, page_id, "notice")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, "/v1/items/read", {"ids": pages, "hold_ms": 3000})).status == 202
            # the second clears inside the hold, and passes out of it; no notice's resolving drops the batch's hold
            rewrite(ctx, pages[1], **close(get_item(ctx.db, pages[1]), "cleared", "cleared", NOW, TZ, variant=1))
            await ctx.holds.tick(NOW + 3)
    run(go())
    first, second = (get_item(ctx.db, page_id) for page_id in pages)
    assert (first["state"], first["reason"]["text"], return_at(ctx.db, pages[0])) == (
        "marked_read", "Marked read", None)
    assert (second["state"], second["reason"]["code"]) == ("cleared", "cleared") and noise_rows(ctx) == []

@pytest.mark.parametrize("payload,status,code", [
    ({"ids": [], "hold_ms": 0}, 400, "malformed"),
    ({"ids": ["page:" + "4" * 32] * 201, "hold_ms": 0}, 400, "malformed"),
    ({"ids": "page:" + "4" * 32, "hold_ms": 0}, 400, "malformed"),
    ({"ids": [7], "hold_ms": 0}, 400, "malformed"),
    ({"ids": ["page:" + "4" * 32]}, 422, "invalid_hold"),
    ({"ids": ["page:" + "4" * 32, "page:" + "7" * 32], "hold_ms": 0}, 404, "not_found"),
    ({"ids": ["page:" + "4" * 32, "oops"], "hold_ms": 0}, 404, "not_found"),
    ({"ids": ["page:" + "4" * 32, CHAT], "hold_ms": 0}, 422, "notices_only"),
    ({"ids": ["page:" + "4" * 32, "page:" + "5" * 32], "hold_ms": 0}, 409, "already_answered"),
    ({"ids": ["page:" + "4" * 32, "page:" + "6" * 32], "hold_ms": 0}, 409, "already_answered")])
def test_a_batch_that_cannot_mark_every_notice_marks_none(tmp_path, payload, status, code):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, "page:" + "4" * 32, "notice"); add(ctx, CHAT, "chat")
    add(ctx, "page:" + "5" * 32, "notice")
    rewrite(ctx, "page:" + "5" * 32, state="held", stream=None)
    add(ctx, "page:" + "6" * 32, "notice")
    rewrite(ctx, "page:" + "6" * 32, **close(get_item(ctx.db, "page:" + "6" * 32), "cleared", "cleared", NOW, TZ))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await post(c, d, "/v1/items/read", payload)) == (status, code)
    run(go())
    assert hold_states(ctx) == [] and get_item(ctx.db, "page:" + "4" * 32)["state"] == "open"

def test_a_batch_takes_notices_marked_read_already(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, PAGE, "notice")
    async def go():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, PAGE)
            await ctx.holds.tick(NOW + 3)
            assert (await post(c, d, "/v1/items/read", {"ids": [PAGE], "hold_ms": 3000})).status == 202
            await ctx.holds.tick(NOW + 3)
    run(go())
    assert get_item(ctx.db, PAGE)["state"] == "marked_read" and hold_states(ctx) == ["applied", "applied"]

# The records.

def test_each_read_and_each_refusal_is_recorded_with_the_requests_signature(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll"); add(ctx, PAGE, "notice"); add(ctx, CHAT, "chat")
    async def go():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, QNA, reason="noise")
            await read(c, d, CHAT)
            await unread(c, d, PAGE)
            r = await signed(c, "POST", f"/v1/items/{QNA}/read", body=b"{", keyid=d + ".sig", scalar=1, created=NOW)
            assert await refusal(r) == (400, "malformed")
            await post(c, d, "/v1/items/read", {"ids": [PAGE], "hold_ms": 3000})
            await post(c, d, "/v1/items/read", {"ids": [CHAT], "hold_ms": 3000})
    run(go())
    reads, unreads, batches = records(ctx, "read"), records(ctx, "unread"), records(ctx, "read-batch")
    assert [(r["verdict"], r.get("code"), r["target"], r["reason"]) for r in reads] == [
        ("accepted", None, QNA, "noise"), ("refused", "use_done", CHAT, "read"), ("refused", "malformed", QNA, None)]
    assert [(r["verdict"], r.get("code"), r["target"], r["reason"]) for r in unreads] == [
        ("refused", "item_changed", PAGE, None)]  # amended for M52 of the whole-branch review
    assert [(r["verdict"], r.get("code"), r["target"], r["targets"]) for r in batches] == [
        ("accepted", None, PAGE, [PAGE]), ("refused", "notices_only", CHAT, [CHAT])]
    assert all(r["device_id"] == d and r["keyid"] == d + ".sig" and all(r[key] for key in SIG_KEYS)
               for r in reads + unreads + batches)
    (place,) = [r for r in records(ctx, "hold-place") if r["hold_op"] == "read"]
    assert place["keyid"] == d + ".sig"

# Reply. Amended for Task 9 of the dialog plan: a Reply takes the item's checks before its text's (C3.3), so that a
# steward question, whose `escapes.reply` is via `steward-condition`, is `use_answer_bar` whatever the text, its
# condition travelling on the answer call (CC-19), and an item whose Reply is not enabled is `not_answerable`; the
# Reply's own checks and its applier are tests/test_reply.py's.

STEWARD_REPLY = {"reply": {"enabled": True, "via": "steward-condition", "reason": None}, "chat": None, "more": None,
                 "drop": None}

@pytest.mark.parametrize("text", ["nix-4 a", "Thanks.\nnix-4 B only if CI passes", "digest", "rate D-3 noise",
                                  "nix-4\u200b more",
                                  # the coordinator's ruling on Task 35c (in 40d): read past a leading mark
                                  "- nix-4 a", "> nix-4 a", "**nix-4 a**", "1. nix-4 A"])
def test_a_reply_to_a_steward_question_is_use_the_answer_bar(tmp_path, text):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    add(ctx, QNA, "poll"); add(ctx, STQ, "poll", escapes=STEWARD_REPLY)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # two Replies, to two items, each under an id of its own (C3.1; the fix wave's Task 50)
            return [await refusal(await reply(c, d, item_id, text, message_id=mid))
                    for item_id, mid in ((STQ, MESSAGE_ID), (QNA, OTHER_MESSAGE_ID))]
    assert run(go()) == [(422, "use_answer_bar"), (422, "not_answerable")]
    assert hold_states(ctx) == []

@pytest.mark.parametrize("kw,status,code", [
    ({"message_id": MESSAGE_ID.upper()}, 400, "malformed"),
    ({"message_id": None}, 400, "malformed"),
    ({"text": 7}, 400, "malformed"),
    ({"display_digest": "x" * 64}, 400, "malformed"),
    ({"hold_ms": 10001}, 422, "invalid_hold"),
    # amended for Task 9 of the dialog plan: an item whose Reply is not enabled refuses before the text is read (C3.3)
    ({"text": " \n\t"}, 422, "not_answerable"),
    ({"text": "x" * 4001}, 422, "not_answerable"),
    ({"text": "\t" * 16001}, 422, "not_answerable"),
    ({"text": "x" * 70000}, 413, "too_large"),  # past the 64 KiB of a body from the app, before authentication
    ({"text": "pause"}, 422, "not_answerable"),  # a control is no answer
    ({"text": "x" * 4000}, 422, "not_answerable")])
def test_reply_refusals(tmp_path, kw, status, code):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    text, rest = kw.get("text", "Use file (2)."), {key: value for key, value in kw.items() if key != "text"}
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await reply(c, d, QNA, text, **rest)) == (status, code)
    run(go())

def test_a_reply_to_an_item_held_or_decided_names_the_winner_and_the_switches_come_first(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll"); add(ctx, "qna:000000000002", "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            # three Replies, to three items, each under an id of its own (C3.1; the fix wave's Task 50)
            assert await refusal(await reply(c, d, "qna:00000000000f", "Use file (2).")) == (404, "not_found")
            await read(c, d, QNA)
            assert await refusal(await reply(c, d, QNA, "Use file (2).", message_id=OTHER_MESSAGE_ID)) == (
                409, "already_answered")
            ctx.cfg.kill_switch_path.write_text("")
            assert await refusal(await reply(c, d, "qna:000000000002", "Use file (2).", message_id=THIRD_MESSAGE_ID)) == (
                503, "writes_disabled")
    run(go())
    got = records(ctx, "reply")
    assert [(r["verdict"], r["code"], r["target"], r["message_id"]) for r in got] == [
        ("refused", "not_found", "qna:00000000000f", MESSAGE_ID),
        ("refused", "already_answered", QNA, OTHER_MESSAGE_ID),
        ("refused", "writes_disabled", "qna:000000000002", THIRD_MESSAGE_ID)]
    assert all(r["device_id"] == d and r["keyid"] == d + ".sig" for r in got)

# Chat on an item.

def test_a_steward_questions_chat_is_its_stewards_conductor_chat_made_once(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    add(ctx, STQ, "poll", escapes=chat_by("conductor"))
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await (await post(c, d, f"/v1/items/{STQ}/chat", {})).json()
            second = await (await post(c, d, f"/v1/items/{STQ}/chat", {})).json()
            return first, second
    assert run(go()) == ({"chat_id": STEWARD_CHAT, "created": True}, {"chat_id": STEWARD_CHAT, "created": False})
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["kind"], chat["source"], chat["chat"]["route"], chat["chat"]["turn"]) == (
        "chat", "conductor", "conductor", "john")
    assert (chat["state"], chat["stream"], chat["since"], chat["positron"]) == ("open", "rest", ts(NOW), False)
    assert (chat["asker"]["title"], chat["asker"]["steward"], chat["asker"]["topic"]) == (
        "nix-steward", "nix-steward", "nix-config")
    assert [(r["verdict"], r["target"], r["chat_id"], r["created"]) for r in records(ctx, "chat")] == [
        ("accepted", STQ, STEWARD_CHAT, True), ("accepted", STQ, STEWARD_CHAT, False)]

def test_an_item_whose_session_has_a_discussion_chat_opens_that_chat(tmp_path):
    # Task 5b: the session's chat as `POST /v1/chats` opens it, the stored one while the catalog lists the session
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    chat = blank_item(CHAT, "chat", "discussion")
    chat.update(since="2026-11-07T22:08:10.000Z", stream="rest")
    chat["chat"] = {"session_id": "0a1b2c3d-1794000000", "route": "pane", "binding": None, "turn": "john",
                    "parked": False, "live_line": None, "quick_replies": [], "last_agent_at": None}
    put_item(ctx.db, chat, float(NOW), ctx.tag_key)
    add(ctx, QNA, "poll", escapes=chat_by("discussion"),
        asker={**blank_item(QNA, "poll", "menu")["asker"], "session_id": "0a1b2c3d-1794000000"})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, f"/v1/items/{QNA}/chat", {})
            return r.status, await r.json()
    assert run(go()) == (200, {"chat_id": CHAT, "created": False})

def test_a_conductor_chat_is_no_discussion_chat_for_another_item_of_its_session(tmp_path):
    # C3.3: a steward question opens its steward's chat; a notice from the steward's own session, which offers no Chat
    # (Task 5b: `escapes.chat` null), opens none
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    add(ctx, STQ, "poll", escapes=chat_by("conductor"))
    add(ctx, PAGE, "notice", asker={**blank_item(PAGE, "notice", "page")["asker"], "session_id": "5e6f7a8b-1794003600"})
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await post(c, d, f"/v1/items/{STQ}/chat", {})).json())["created"] is True
            return await refusal(await post(c, d, f"/v1/items/{PAGE}/chat", {}))
    assert run(go()) == (422, "chat_unavailable")

def test_chat_on_an_item_with_no_chat_to_open_is_unavailable(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)  # no catalog: no steward's session is known, and no session is listed
    add(ctx, STQ, "poll", escapes=chat_by("conductor"))
    add(ctx, PAGE, "notice", escapes=chat_by("conductor"), asker={**blank_item(PAGE, "notice", "page")["asker"],
                                                                  "session_id": "0a1b2c3d-1794000000"})
    async def go():
        async with client_for(build_app(ctx)) as c:
            return [await refusal(await post(c, d, f"/v1/items/{item_id}/chat", {}))
                    for item_id in (STQ, PAGE, "qna:00000000000f")] + [
                await refusal(await signed(c, "POST", f"/v1/items/{STQ}/chat", body=b"[]", keyid=d + ".sig", scalar=1,
                                           created=NOW))]
    assert run(go()) == [(422, "chat_unavailable"), (422, "chat_unavailable"), (404, "not_found"), (400, "malformed")]
    assert get_item(ctx.db, STEWARD_CHAT) is None
    assert [r["code"] for r in records(ctx, "chat")] == ["chat_unavailable", "chat_unavailable", "not_found",
                                                         "malformed"]

# What a Mark read that takes no effect leaves, in each state that Mark read takes (the review of Task 32): an open
# item is held out of the stream and comes back open; every other is left as it was while held, so that an undo, a
# drop at apply time and a restart leave it so, with its own answer's Check, its Not applied badge, its refusal or its
# return. An item that came back once keeps that mark, and a batch's hold outlives its first notice.

TAKEN = ("open", "uncertain", "not_applied", "refused", "marked_read")  # the states `_markable` lets Mark read take
D1 = "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a"  # item_d1.json's display digest

def own_answer(d, state, text, hold_id=None):
    """The device's own answer to the item, its receipt in `state` with `text`, as its hold or its owner left it."""
    return {"answer_id": MESSAGE_ID, "by": "app", "device_id": d, "via": None, "path": "screen", "choice": "1",
            "condition": None, "text": None, "given_at": ts(NOW - 60), "hold_id": hold_id, "due_at": None,
            "receipt": {"state": state, "code": None, "text": text, "at": ts(NOW)}, "decision": None}

def in_state(ctx, d, item_id, state):
    """`item_id`, added open, as `state` leaves it, one of the states Mark read takes: uncertain, not applied and
    refused each in its run, with the device's own answer whose outcome is unknown, that a default beat, or that the
    router refused; and marked read, with the return that Mark read set. The item as stored."""
    item = get_item(ctx.db, item_id)
    if state == "uncertain":
        item = {**close(item, "uncertain", "uncertain", NOW, TZ),
                "answer": own_answer(d, "uncertain", "Uncertain: check the session")}
    elif state == "not_applied":
        item = {**close(item, "not_applied", "not_applied", NOW, TZ, hhmm="17:00", default="hold", key="1"),
                "answer": own_answer(d, "not_applied", "Default applied 17:00Z: hold; your 1 was not applied")}
    elif state == "refused":
        item = {**close(item, "refused", "refused", NOW, TZ),
                "answer": own_answer(d, "refused", "Changed or answered at the terminal; nothing sent")}
    elif state == "marked_read":
        item = close(item, "marked_read", "marked_read", NOW, TZ)
        set_return_at(ctx.db, item_id, NOW + 14400.0)
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def as_it_was(item):
    """What an item keeps through a write that took no effect: its state, its run, its reason, its answer, its marks."""
    return {key: item[key] for key in ("state", "stream", "reason", "answer", "marks")}

def undo(c, d, hold):
    return signed(c, "DELETE", f"/v1/holds/{hold['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)

# Amended for the coordinator's ruling on Task 32 (in 35c): an item of its run, open, uncertain, not applied or refused,
# is held out of the stream while the undo strip shows (C1.4), its state and its reason kept in the hold's
# `prior_state`, and an undo, a drop or a restart gives them back, never `open` for one that was not; an item marked
# read already is left as it is while held, never written.

@pytest.mark.parametrize("reason", writes.READ_REASONS)
@pytest.mark.parametrize("state", TAKEN)
def test_an_undone_mark_read_leaves_the_item_as_it_was_in_each_state_it_takes(tmp_path, state, reason):
    # The review's probes A (Not a question from the history, undone) and B (an uncertain answer's Mark read, undone)
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    before, back_at = in_state(ctx, d, QNA, state), return_at(ctx.db, QNA)
    async def go():
        async with client_for(build_app(ctx)) as c:
            hold = await (await read(c, d, QNA, reason=reason)).json()
            held = get_item(ctx.db, QNA)
            if state == "marked_read":  # out of the stream already: left as it is while held, never written
                assert held == before
            else:  # out of the stream while the undo strip shows (C1.4)
                assert (held["state"], held["stream"], held["reason"], held["answer"]) == (
                    "held", None, None, before["answer"])
            assert (await undo(c, d, hold)).status == 200
            assert await ctx.holds.tick(NOW + 3) == []
    run(go())
    after = get_item(ctx.db, QNA)
    assert as_it_was(after) == as_it_was(before) and (state != "marked_read" or after == before)
    assert return_at(ctx.db, QNA) == back_at and noise_rows(ctx) == [] and hold_states(ctx) == ["cancelled"]

@pytest.mark.parametrize("state", TAKEN)
def test_a_restart_inside_a_mark_reads_hold_leaves_the_item_as_it_was_in_each_state_it_takes(tmp_path, state):
    # The review's probe D: a restart drops the hold; only an item the hold held out of the stream comes back to it
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    before, back_at = in_state(ctx, d, QNA, state), return_at(ctx.db, QNA)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, QNA, reason="noise")).status == 202
    run(go())
    assert ctx.holds.drop_pending_at_start(NOW + 1) == 1
    after = get_item(ctx.db, QNA)
    if state == "open":  # back in the stream with the restart's reason (C1.4, UX-16)
        restarted = {"code": "not_sent_restart", "text": "Not sent: gateway restarted", "at": ts(NOW + 1)}
        assert as_it_was(after) == {**as_it_was(before), "reason": restarted}
    elif state == "marked_read":
        assert after == before
    else:  # back in the state it had, with its reason (the hold's `prior_state`), never `open`
        assert as_it_was(after) == as_it_was(before)
    assert return_at(ctx.db, QNA) == back_at and noise_rows(ctx) == [] and hold_states(ctx) == ["dropped"]

@pytest.mark.parametrize("state", TAKEN)
def test_a_mark_read_that_falls_due_while_writes_are_disabled_leaves_the_item_as_it_was(tmp_path, state):
    # §13.10: the kill switch refuses every write, so the hold is dropped Not sent when it falls due (Task 29's ruling)
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    before, back_at = in_state(ctx, d, QNA, state), return_at(ctx.db, QNA)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, QNA)).status == 202
            ctx.cfg.kill_switch_path.write_text("")
            assert await ctx.holds.tick(NOW + 3) == []
    run(go())
    after = get_item(ctx.db, QNA)
    assert as_it_was(after) == as_it_was(before) and (state != "marked_read" or after == before)
    assert return_at(ctx.db, QNA) == back_at and hold_states(ctx) == ["dropped"]

@pytest.mark.parametrize("state", TAKEN)
def test_a_mark_read_marks_each_state_it_takes_read_and_keeps_the_items_own_answer(tmp_path, state):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    before = in_state(ctx, d, QNA, state)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, QNA)).status == 202
            assert [hold["op"] for hold in await ctx.holds.tick(NOW + 3)] == ["read"]
    run(go())
    after = get_item(ctx.db, QNA)
    assert (after["state"], after["stream"], after["reason"]) == (
        "marked_read", None, {"code": "marked_read", "text": "Marked read", "at": ts(NOW)})
    assert after["answer"] == before["answer"] and after["marks"] == before["marks"]
    # a question comes back once, 30 minutes on (J241), and a return set already stands, here the 4 hours of an
    # item marked read before J241 (§4.7; Task 25c; CC-205)
    assert return_at(ctx.db, QNA) == NOW + (14400.0 if state == "marked_read" else 1800.0)

@pytest.mark.parametrize("state,meanwhile,left", [
    ("marked_read", "answered", "held"),  # an answer from the history holds it inside the re-mark's hold (§4.7)
    ("marked_read", "returned", "open"),  # Mark read's return comes due inside the hold (rule 8)
    # amended for the coordinator's ruling on Task 32 (in 35c): a refused item that Mark read holds takes no answer
    # meanwhile (`already_answered`), so it leaves its hold only on the engine's evidence
    ("refused", "settled", "answered"),
    ("uncertain", "settled", "answered")])  # the router's row settles the uncertain answer (rule 1)
def test_a_mark_read_passes_over_an_item_that_left_the_state_it_found_it_in(tmp_path, state, meanwhile, left):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    in_state(ctx, d, QNA, state)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, QNA, reason="noise")).status == 202
            item = get_item(ctx.db, QNA)
            if meanwhile == "answered":
                rewrite(ctx, QNA, state="held", stream=None, reason=None,
                        answer=own_answer(d, "held", "Answered 1 · Undo", hold_id=MESSAGE_ID))
            elif meanwhile == "returned":
                rewrite(ctx, QNA, **reopen(item, returned=True))
            else:
                rewrite(ctx, QNA, **close(item, "answered", "answered", NOW, TZ, key="1", secs=9))
            changed = get_item(ctx.db, QNA)
            assert [hold["op"] for hold in await ctx.holds.tick(NOW + 3)] == ["read"]
            return changed
    changed = run(go())
    assert get_item(ctx.db, QNA) == changed and changed["state"] == left and noise_rows(ctx) == []

def test_an_uncertain_answer_still_refuses_a_second_after_its_mark_read_is_undone(tmp_path):
    # The review's probe B, by the answer call itself: an uncertain answer is never retried (C1.4), and its Check stays
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    card = json.loads((FIX / "item_d1.json").read_text())
    card.update(seq=0, rev=0, display_digest="", tag="")
    stored = put_item(ctx.db, card, float(NOW), ctx.tag_key)
    put_item(ctx.db, {**close(stored, "uncertain", "uncertain", NOW, TZ),
                      "answer": own_answer(d, "uncertain", "Uncertain: check the session")}, float(NOW), ctx.tag_key)
    second = {"answer_id": "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "choice": "2", "condition": None,
              "display_digest": D1, "given_at": ts(NOW), "hold_ms": 3000, "outbox": False, "path": "screen"}
    async def go():
        async with client_for(build_app(ctx)) as c:
            hold = await (await read(c, d, card["id"])).json()
            assert (await undo(c, d, hold)).status == 200
            r = await post(c, d, f"/v1/items/{card['id']}/answer", second)
            got = await r.json()
            return r.status, got["error"]["code"], got["winner"]["by"], got["winner"]["device_id"]
    assert run(go()) == (409, "already_answered", "app", d)
    item = get_item(ctx.db, card["id"])
    assert (item["state"], item["stream"], item["reason"]["text"]) == (
        "uncertain", "blocking", "Uncertain: check the session")
    assert counts([item], set())["check"] == 1  # "1 to check" (C2.6)

def test_an_item_back_once_keeps_its_mark_through_an_undo_a_drop_and_a_restart_and_comes_back_no_more(tmp_path):
    # The review's probe C: one return per item, which `marks.returned` records (the coordinator's ruling on Task 24)
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    rewrite(ctx, QNA, marks={**get_item(ctx.db, QNA)["marks"], "returned": True})  # back once already (rule 8)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await undo(c, d, await (await read(c, d, QNA)).json())).status == 200
            assert get_item(ctx.db, QNA)["marks"]["returned"] is True
            await read(c, d, QNA)
            ctx.cfg.kill_switch_path.write_text("")
            assert await ctx.holds.tick(NOW + 3) == []  # dropped at apply time
            ctx.cfg.kill_switch_path.unlink()
            assert get_item(ctx.db, QNA)["marks"]["returned"] is True
            await read(c, d, QNA)
    run(go())
    assert ctx.holds.drop_pending_at_start(NOW + 4) == 1
    item = get_item(ctx.db, QNA)
    assert (item["state"], item["stream"], item["marks"]["returned"]) == ("open", "rest", True)
    async def again():
        async with client_for(build_app(ctx)) as c:
            await read(c, d, QNA)
            await ctx.holds.tick(NOW + 3)
    run(again())
    item = get_item(ctx.db, QNA)
    assert (item["state"], item["marks"]["returned"], return_at(ctx.db, QNA)) == ("marked_read", True, None)
    assert hold_states(ctx) == ["cancelled", "dropped", "dropped", "applied"]

def test_a_batch_outlives_its_first_notice_resolving_and_marks_the_rest_read(tmp_path):
    # The review's probe G: the engine's listener names the first notice, the batch's target, when it resolves
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    pages = ["page:" + str(n) * 32 for n in (4, 5, 6)]
    for page_id in pages:
        add(ctx, page_id, "notice")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, "/v1/items/read", {"ids": pages, "hold_ms": 3000})).status == 202
            rewrite(ctx, pages[0], **close(get_item(ctx.db, pages[0]), "cleared", "cleared", NOW, TZ, variant=1))
            assert ctx.holds.drop_for_target(pages[0], None, float(NOW + 1)) == []  # as the listener calls it
            assert hold_states(ctx) == ["held"]
            assert [hold["op"] for hold in await ctx.holds.tick(NOW + 3)] == ["read-batch"]
    run(go())
    assert [get_item(ctx.db, page_id)["state"] for page_id in pages] == ["cleared", "marked_read", "marked_read"]
    assert hold_states(ctx) == ["applied"]

def test_a_batch_passes_over_a_notice_that_another_write_holds_since(tmp_path):
    # Marked read when the batch took it, it was unread and held by a Mark read of its own inside the batch's hold
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    pages = ["page:" + str(n) * 32 for n in (4, 5)]
    for page_id in pages:
        add(ctx, page_id, "notice")
    in_state(ctx, d, pages[1], "marked_read")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, "/v1/items/read", {"ids": pages, "hold_ms": 3000})).status == 202
            assert get_item(ctx.db, pages[1])["state"] == "marked_read"  # left as it is while held
            rewrite(ctx, pages[1], state="held", stream=None, reason=None)
            assert [hold["op"] for hold in await ctx.holds.tick(NOW + 3)] == ["read-batch"]
    run(go())
    assert [get_item(ctx.db, page_id)["state"] for page_id in pages] == ["marked_read", "held"]

def test_a_single_mark_read_is_still_dropped_when_its_item_resolves(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, PAGE, "notice")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, PAGE)).status == 202
            rewrite(ctx, PAGE, **close(get_item(ctx.db, PAGE), "cleared", "cleared", NOW, TZ, variant=1))
            assert [hold["op"] for hold in ctx.holds.drop_for_target(PAGE, None, float(NOW + 1))] == ["read"]
    run(go())
    assert get_item(ctx.db, PAGE)["state"] == "cleared" and hold_states(ctx) == ["dropped"]

# The noise command.

def test_the_noise_command_lists_the_reports_in_time_order_since_a_time(tmp_path, capsys):
    ctx = make_ctx(tmp_path)
    ctx.db.executemany("INSERT INTO noise VALUES (?, ?, ?, ?, ?)", [
        (PAGE, DEDUPE, "local/ares-pipeline", "aaaaaaaaaaaa", float(NOW + 60)),
        (QNA, None, None, "aaaaaaaaaaaa", float(NOW))])
    state = ["--env", "prod", "--state-dir", str(tmp_path)]
    assert main([*state, "noise", "--json"]) == 0
    assert json.loads(capsys.readouterr().out) == [
        {"item_id": QNA, "dedupe_key": None, "location": None, "at": ts(NOW)},
        {"item_id": PAGE, "dedupe_key": DEDUPE, "location": "local/ares-pipeline", "at": ts(NOW + 60)}]
    assert main([*state, "noise", "--json", "--since", ts(NOW + 60)]) == 0
    assert [report["item_id"] for report in json.loads(capsys.readouterr().out)] == [PAGE]
    assert main([*state, "noise"]) == 0
    assert capsys.readouterr().out.splitlines() == [f"{ts(NOW)} {QNA} - -",
                                                    f"{ts(NOW + 60)} {PAGE} {DEDUPE} local/ares-pipeline"]
    with pytest.raises(SystemExit) as e:
        main([*state, "noise", "--since", "yesterday"])
    assert e.value.code == 2 and "--since: not a timestamp" in capsys.readouterr().err

def test_the_noise_command_reads_only_and_makes_no_store(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text(REQUIRED_KEYS)
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "noise", "--json"]) == 1
    assert "cannot read" in capsys.readouterr().err and not (tmp_path / "inbox.sqlite3").exists()

# The coordinator's rulings on Task 32 (applied in Task 35c): the Mark read's reason and its items' states travel with
# its hold, which an applier in any process reads; and an item already reported as noise is reported once.

def test_a_mark_read_takes_its_reason_and_its_items_states_from_its_hold(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    before = in_state(ctx, d, QNA, "uncertain")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, QNA, reason="noise")).status == 202
    run(go())
    row = ctx.db.execute("SELECT note, prior_state FROM holds").fetchone()
    assert (row["note"], json.loads(row["prior_state"])) == (
        "noise", {QNA: {"state": "uncertain", "reason": before["reason"]}})
    # a hold placed by no call of this process, as one read back from the store is, with its reason and its states
    other = "qna:000000000002"
    add(ctx, other, "poll")
    rewrite(ctx, other, state="held", stream=None)
    ctx.holds.place(d, "read", other, 0, float(NOW), note="noise",
                    prior_state={other: {"state": "open", "reason": None}})
    run(ctx.holds.tick(NOW + 3))
    assert (get_item(ctx.db, other)["state"], get_item(ctx.db, other)["reason"]["code"]) == ("marked_read", "noise")
    assert (get_item(ctx.db, QNA)["state"], get_item(ctx.db, QNA)["reason"]["code"]) == ("marked_read", "noise")
    assert [row[0] for row in noise_rows(ctx)] == [other, QNA]

def test_a_second_not_a_question_on_an_item_already_reported_writes_no_second_report(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, QNA, "poll")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, QNA, reason="noise", hold_ms=0)).status == 202
            await ctx.holds.tick(NOW)
            assert (await read(c, d, QNA, reason="noise", hold_ms=0)).status == 202  # from the history, again
            await ctx.holds.tick(NOW + 1)
    run(go())
    assert get_item(ctx.db, QNA)["reason"]["code"] == "noise" and hold_states(ctx) == ["applied", "applied"]
    assert noise_rows(ctx) == [(QNA, DEDUPE, "local/ares-pipeline", d, float(NOW))]


from agent_inbox.model import option

STEWARD_ASKER = {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "tool": "claude", "host": "hera",
                 "group": "conductor", "conductor": "nix-steward", "steward": "nix-steward", "topic": "nix-config"}

# M4 and M50 of the whole-branch review: an item that a Mark read or a batch read holds, with no answer of its own in
# flight, is held by that write, and every call that it refuses names that hold's device as C3.1's winner, by `app`,
# with no choice, at the hold's created_at, as a Done for now names its own (`chats._chat_taken`), never an unknown
# winner and the pane's line: an answer, another read, a reply, More and Drop alike.

def answer_body(item, **kw):
    return {"answer_id": "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e", "choice": "1", "condition": None,
            "display_digest": item["display_digest"], "given_at": ts(NOW), "outbox": False, "path": "screen",
            "hold_ms": 3000, **kw}


def test_each_write_refused_by_a_mark_reads_hold_names_the_reads_device(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx)
    add(ctx, QNA, "poll", options=[option("1", "Strict"), option("2", "Permissive")])
    stq = add(ctx, STQ, "poll", options=[option("A", "pin")], asker={**STEWARD_ASKER})
    stq["native"].update(steward="nix-steward", q_id="nix-4")
    put_item(ctx.db, stq, float(NOW), ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = []
            for item_id in (QNA, STQ):
                assert (await read(c, d, item_id)).status == 202
            placed = {row["target"]: row["created_at"] for row in ctx.db.execute("SELECT target, created_at FROM holds")}
            for item_id, path, payload in (
                    (QNA, f"/v1/items/{QNA}/answer", answer_body(get_item(ctx.db, QNA))),
                    (QNA, f"/v1/items/{QNA}/read", {"read": True, "reason": "noise", "hold_ms": 0}),
                    (QNA, f"/v1/items/{QNA}/reply", {"message_id": MESSAGE_ID, "text": "Use file (2).",
                                                     "display_digest": "0" * 64, "hold_ms": 0}),
                    (STQ, f"/v1/items/{STQ}/more", {"hold_ms": 0}),
                    (STQ, f"/v1/items/{STQ}/drop", {"display_digest": get_item(ctx.db, STQ)["display_digest"],
                                                    "confirmed": True, "hold_ms": 0})):
                r = await post(c, d, path, payload)
                body = await r.json()
                got.append((r.status, body["error"]["code"], body["winner"], placed[item_id]))
            return got
    for status, code, winner, placed in run(go()):
        assert (status, code) == (409, "already_answered")
        assert winner == {"by": "app", "device_id": d, "via": None, "choice": None, "at": ts(placed)}


def test_a_notice_that_a_batch_read_holds_names_the_batchs_device(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    add(ctx, PAGE, "notice"); add(ctx, "page:" + "5" * 32, "notice")
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, "/v1/items/read", {"ids": [PAGE, "page:" + "5" * 32], "hold_ms": 3000})
            assert r.status == 202
            r = await read(c, d, "page:" + "5" * 32)  # the batch's second notice, not its target
            return r.status, await r.json()
    status, body = run(go())
    (placed,) = [row["created_at"] for row in ctx.db.execute("SELECT created_at FROM holds")]
    assert (status, body["error"]["code"], body["winner"]) == (
        409, "already_answered", {"by": "app", "device_id": d, "via": None, "choice": None, "at": ts(placed)})


def test_an_uncertain_item_with_an_old_answer_held_by_a_mark_read_names_the_read_not_the_old_answer(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    old = {"answer_id": "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", "by": "app", "device_id": "0123456789ab", "via": None,
           "path": "screen", "choice": "2", "condition": None, "text": None, "given_at": ts(NOW - 600),
           "hold_id": None, "due_at": None, "receipt": None, "decision": None}
    add(ctx, QNA, "poll", state="uncertain", answer=old, options=[option("1", "Strict"), option("2", "Permissive")])
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await read(c, d, QNA)).status == 202
            r = await post(c, d, f"/v1/items/{QNA}/answer", answer_body(get_item(ctx.db, QNA)))
            return r.status, await r.json()
    status, body = run(go())
    (placed,) = [row["created_at"] for row in ctx.db.execute("SELECT created_at FROM holds")]
    assert (status, body["winner"]) == (
        409, {"by": "app", "device_id": d, "via": None, "choice": None, "at": ts(placed)})


# The parity pass's Task 8 (John's J54; C2.4, C3.1): every signed write that is no answer and no message names an id
# of the device's making, `write_id`, a lowercase UUID v4, in its body or, for a DELETE, in its query. A write that
# names none is `malformed`, and the record of one that names it keeps it with the device, in the audit's own column,
# which a sync's summary serves, so that the device holds each write recorded in its name to its journal as it holds
# an answer and a message. The cases are the writes the page makes: More, Drop, Not a question, Mark read and its
# batch, Mark unread, a decision's undo, Done for now, Digest, the Undo of a hold, the router's Approve, and web push's
# three writes, the subscription put, the subscription removed and the test. `GET /v1/push` writes nothing and names
# none.

from contextlib import closing, nullcontext
from agent_inbox.audit import audit_summaries
from agent_inbox.context import Context
from agent_inbox.clock import FakeClock
from agent_inbox.devfleet import fakepush, review
from agent_inbox.executors.conductor import conductor_session, new_chat
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.store import open_store
from tests.helpers import push_ctx
from tests.test_conductor_route import setup as steward_ctx
from tests.test_devfleet_review import approved

WRITE = "9b2d6f4e-1a3c-4e5f-8a7b-6c5d4e3f2a1b"
READ_ITEM = "qna:000000000002"
HELD = {"hold_ms": 3000}
WRITES = {  # each write, by the name John knows it by: how it is staged, and the op its record takes
    "more": ("steward", "more"), "drop": ("steward", "drop"), "not a question": ("steward", "read"),
    "mark read": ("steward", "read"), "mark read, a batch": ("steward", "read-batch"),
    "mark unread": ("steward", "unread"), "a decision's undo": ("steward", "undo-decision"),
    "done for now": ("steward", "done"), "digest": ("steward", "digest"),
    "the undo of a hold": ("steward", "hold-cancel"), "approve": ("review", "router-approve"),
    "a push subscription put": ("push", "push-subscribe"),
    "a push subscription removed": ("push", "push-unsubscribe"), "a push test": ("push", "push-test"),
    # the fix wave's Task 50: a chat opened with no hold, by its session and from an item
    "a chat opened": ("steward", "chat"), "chat on an item": ("steward", "chat"),
    # Auto-approve set (C3.8, C8.22): the gateway's own setting, set in the signing device's name
    "auto-approve set": ("setting", "auto-approve-set")}


def staged(tmp_path, name):
    """The write `name` of WRITES, staged so that hera takes it: its context, the device that signs it, and its call
    as hera is to be asked, `(method, path, body)`, the body without its `write_id` and None for a DELETE. A context
    is closed by its own finalizer, the review's store by the caller (`closing`)."""
    rig, _ = WRITES[name]
    if rig == "push":
        ctx, _, (d,) = push_ctx(tmp_path)
        return ctx, d, {"a push subscription put": ("PUT", "/v1/push/subscription", fakepush.new_subscription(ctx.cfg)),
                        "a push subscription removed": ("DELETE", "/v1/push/subscription", None),
                        "a push test": ("POST", "/v1/push/test", {})}[name]
    if rig == "review":
        store = open_store(tmp_path / "inbox.sqlite3")
        _, _, cfg = approved(tmp_path, store)
        ctx = Context(cfg=cfg, db=store, clock=FakeClock(float(NOW)), tag_key=bytes(range(32)),
                      switches=Switches(store, cfg), addresses=AddressLimiter())
        d = enrol(ctx)
        return ctx, d, ("POST", "/v1/router/approve", {"commit": review.change(cfg)["head"]})
    if rig == "setting":
        ctx = make_ctx(tmp_path / "s")
        return ctx, enrol(ctx), ("POST", "/v1/settings/auto-approve", {"enabled": True})
    ctx, d = steward_ctx(tmp_path)
    add(ctx, QNA, "poll"); add(ctx, PAGE, "notice"); add(ctx, READ_ITEM, "poll")
    in_state(ctx, d, READ_ITEM, "marked_read")
    # the steward's chat, open in its run, as Chat on its question makes it (C3.3)
    put_item(ctx.db, new_chat("nix-steward", conductor_session(ctx, "nix-steward"), None, float(NOW)), float(NOW),
             ctx.tag_key)
    if name == "the undo of a hold":
        return ctx, d, ("DELETE", f"/v1/holds/{ctx.holds.place(d, 'more', STQ, 3000, float(NOW))['hold_id']}", None)
    return ctx, d, {
        "more": ("POST", f"/v1/items/{STQ}/more", HELD),
        "drop": ("POST", f"/v1/items/{STQ}/drop", {"display_digest": get_item(ctx.db, STQ)["display_digest"],
                                                   "confirmed": True, **HELD}),
        "not a question": ("POST", f"/v1/items/{QNA}/read", {"read": True, "reason": "noise", **HELD}),
        "mark read": ("POST", f"/v1/items/{QNA}/read", {"read": True, "reason": "read", **HELD}),
        "mark read, a batch": ("POST", "/v1/items/read", {"ids": [PAGE], **HELD}),
        "mark unread": ("POST", f"/v1/items/{READ_ITEM}/read", {"read": False, "reason": None, **HELD}),
        "a decision's undo": ("POST", "/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, **HELD}),
        "done for now": ("POST", f"/v1/chats/{STEWARD_CHAT}/done", HELD),
        "digest": ("POST", "/v1/stewards/nix-steward/digest", HELD),
        "a chat opened": ("POST", "/v1/chats", {"session": "5e6f7a8b-1794003600"}),
        "chat on an item": ("POST", f"/v1/items/{STQ}/chat", {})}[name]


def write(c, ctx, d, call, write_id, query=None):
    """`call` of `staged`, signed by `d` and sent as written here (`bare`): its `write_id` in the body, or for a
    DELETE in the query, and with None no id at all. `query` is a DELETE's query whole, in place of the one made from
    `write_id`."""
    method, path, body = call
    signer = {"keyid": d + ".sig", "scalar": 1, "created": int(ctx.clock.now())}
    if method == "DELETE":
        return signed(c, method, path, query=query or ("" if write_id is None else f"write_id={write_id}"), bare=True,
                      **signer)
    payload = body if write_id is None else {**body, "write_id": write_id}
    return signed(c, method, path, body=json.dumps(payload).encode(), bare=True, **signer)


def since(ctx, seq):
    """The bodies of the audit's records after `seq`, oldest first."""
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE seq > ? ORDER BY seq",
                                                              (seq,))]


def stood(ctx):
    """What a refused write must leave as it was: the holds, the items' states, the device's push subscription, and
    the approved copy and the approved build."""
    return ([tuple(row) for row in ctx.db.execute("SELECT hold_id, state FROM holds ORDER BY rowid")],
            [tuple(row) for row in ctx.db.execute("SELECT id, state FROM items ORDER BY id")],
            [tuple(row) for row in ctx.db.execute("SELECT device_id, endpoint FROM push_subscriptions")],
            [tuple(row) for row in ctx.db.execute("SELECT device_id, what FROM push_queue")],
            ctx.db.execute("SELECT value FROM meta WHERE key = 'router_copy'").fetchone()["value"],
            [row["value"] for row in ctx.db.execute("SELECT value FROM meta WHERE key = 'build_approved'")],
            [row["value"] for row in ctx.db.execute("SELECT value FROM meta WHERE key = 'auto_approve'")])


@pytest.mark.parametrize("name", WRITES)
def test_a_write_without_its_id_is_refused(tmp_path, name):
    ctx, d, call = staged(tmp_path, name)
    before, head = stood(ctx), audit_summaries(ctx.db, 0)["head"]
    not_ids = (None, WRITE.upper(), WRITE.replace("-4e5f-", "-1e5f-"), WRITE[:-1], 7)  # none, and four out of form
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = [await refusal(await write(c, ctx, d, call, write_id)) for write_id in not_ids]
            if call[0] == "DELETE":  # a query that names it twice names no one id
                got.append(await refusal(await write(c, ctx, d, call, None, f"write_id={WRITE}&write_id={WRITE}")))
            return got
    with closing(ctx.db) if WRITES[name][0] == "review" else nullcontext():
        assert set(run(go())) == {(400, "malformed")}
        assert stood(ctx) == before  # nothing held, marked, approved, subscribed, removed or queued
        # each refusal that hera records names the device and no id; web push's calls record none (C7.10)
        refused = since(ctx, head)
        assert all((r["verdict"], r["code"], r["write_id"]) == ("refused", "malformed", None) for r in refused)
        assert len(refused) == (0 if WRITES[name][0] == "push" else len(not_ids) + (call[0] == "DELETE"))
        assert all(r["device_id"] == d for r in refused)


@pytest.mark.parametrize("name", WRITES)
def test_each_signed_write_is_recorded_with_its_device_and_its_id(tmp_path, name):
    ctx, d, call = staged(tmp_path, name)
    op, head = WRITES[name][1], audit_summaries(ctx.db, 0)["head"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await write(c, ctx, d, call, WRITE)
            return r.status, await r.json()
    with closing(ctx.db) if WRITES[name][0] == "review" else nullcontext():
        status, answer = run(go())
        assert status in (200, 202), answer
        served = audit_summaries(ctx.db, head)["records"]
        (record,) = [r for r in served if r["op"] == op]
        assert (record["device_id"], record["write_id"], record["answer_id"], record["message_id"]) == (
            d, WRITE, None, None)
        (body,) = [b for b in since(ctx, head) if b["op"] == op]
        assert (body["device_id"], body["write_id"], body["keyid"]) == (d, WRITE, d + ".sig")
        assert body.get("verdict", "accepted") == "accepted"  # a subscription's records name no verdict (C7.10)
        # and no record of the call names another id: each names the write's, or none
        assert {r["write_id"] for r in served} <= {WRITE, None} and all(r["device_id"] == d for r in served)


# The first review of Task 8 (C3.1, "The write's id"; C2.4): an id is new for each write, and hera holds a device to
# it. A sync serves a device the ids of its own records, so a holder of a copied key reads one there, which the
# device's journal holds, and would write under it unseen: so an id that a record already names in the device's name,
# an accepted write's or a refusal's, is spent, and a write under it is `malformed` with the body's shape, whatever
# the write. The page makes a new id for every call it builds and never sends one twice.

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.ids import new_uuid

THEIRS = "5d3c1b2a-4f6e-4a8b-9c0d-1e2f3a4b5c6d"
OTHER_DEVICE = "0123456789ab"


@pytest.mark.parametrize("name", WRITES)
def test_a_write_under_an_id_its_device_named_before_is_refused(tmp_path, name):
    ctx, d, call = staged(tmp_path, name)
    now = ctx.clock.now()
    # an earlier request of this device's whose record names WRITE, a refusal's; and one of another device's, THEIRS
    append_audit(ctx.db, audit_body("read", now, device_id=d, write_id=WRITE, target=QNA, verdict="refused",
                                    code="not_found"), now)
    append_audit(ctx.db, audit_body("read", now, device_id=OTHER_DEVICE, write_id=THEIRS, target=QNA,
                                    verdict="accepted"), now)
    before, head = stood(ctx), audit_summaries(ctx.db, 0)["head"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            spent = await refusal(await write(c, ctx, d, call, WRITE))
            left = stood(ctx), since(ctx, head)
            first = await write(c, ctx, d, call, THEIRS)  # another device's id is this device's to name, once
            taken = first.status, await first.json()
            return spent, left, taken, await refusal(await write(c, ctx, d, call, THEIRS))
    with closing(ctx.db) if WRITES[name][0] == "review" else nullcontext():
        spent, (after, refused), (status, answer), again = run(go())
        assert spent == (400, "malformed") and after == before  # nothing held, marked, approved, subscribed or queued
        # the refusal's record names the device and the id, as any refusal's does; web push's calls record none (C7.10)
        assert [(r["verdict"], r["code"], r["device_id"], r["write_id"]) for r in refused] == (
            [] if WRITES[name][0] == "push" else [("refused", "malformed", d, WRITE)])
        assert status in (200, 202), answer
        assert again == (400, "malformed")  # and that call's own record spent it


def test_a_write_under_the_id_of_another_write_that_a_sync_served_is_refused(tmp_path):
    # The finding's own case: John marks an item read; the id of that write is served to his device by a sync, in
    # its name; and a write of another kind is sent under it, as a holder of a copied key would send one.
    ctx, d, mark = staged(tmp_path, "mark read")
    lost = "7e6d5c4b-3a29-4180-9f0e-1d2c3b4a5968"
    calls = [("POST", "/v1/stewards/nix-steward/digest", HELD), ("POST", f"/v1/items/{STQ}/more", HELD),
             ("POST", "/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, **HELD}),
             ("POST", "/v1/items/read", {"ids": [PAGE], **HELD})]
    async def go():
        async with client_for(build_app(ctx)) as c:
            marked = await write(c, ctx, d, mark, WRITE)
            assert marked.status == 202
            hold = (await marked.json())["hold_id"]
            # a Mark read that hera refused, of an item it does not hold: its refusal's record names its id too
            assert await refusal(await write(c, ctx, d, ("POST", "/v1/items/qna:ffffffffffff/read", mark[2]), lost)) == (
                404, "not_found")
            served = {r["write_id"] for r in audit_summaries(ctx.db, 0)["records"] if r["device_id"] == d} - {None}
            assert served == {WRITE, lost}  # what a sync serves the device, and so the holder of its key
            before = stood(ctx)
            got = [await refusal(await write(c, ctx, d, call, spent)) for call in calls for spent in (WRITE, lost)]
            # nor is the mark undone under its own id: the Undo is a write, and names an id of its own
            got.append(await refusal(await write(c, ctx, d, ("DELETE", f"/v1/holds/{hold}", None), WRITE)))
            assert stood(ctx) == before
            # each of them is taken under an id of its own
            fresh = [(await write(c, ctx, d, call, new_uuid())).status for call in calls]
            undone = (await write(c, ctx, d, ("DELETE", f"/v1/holds/{hold}", None), new_uuid())).status
            return got, fresh, undone
    got, fresh, undone = run(go())
    assert got == [(400, "malformed")] * 9
    assert (fresh, undone) == ([202, 202, 202, 202], 200)


# The fix wave's Task 50 (the whole-branch review's G1; C2.4, C3.1, "The first record binds"): an answer's and a
# message's id is bound by the first record that names it in its device's name, a refusal's among them. A sync serves
# a device the ids of its own records, a refused answer's too, and the device's journal holds each as its own: so
# under an id that hera refused and bound to nothing, a holder of a copied key could answer any item, or type any
# text into a session, in the device's name and unseen. A refusal's record therefore keeps the hash of the binding
# tuple it refused, and where `answers` holds no row for an id, a request under it goes on only as what that first
# record refused: John's own answer, sent again after a pause. Any other tuple or op, and any request under an id
# whose first record keeps no hash, a body refused out of its shape or a write accepted and since pruned, is
# `idempotency_mismatch`, recorded, with nothing held and nothing sent.

from agent_inbox.store import txn
from tests import test_answer as answers_rig
from tests import test_session_chats as chats_rig

BOUND_ID = "6f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b"
FRESH_ID = "7a2f3e4d-5c6b-4a89-9b7c-6d5e4f3a2b1c"
PAUSED_SESSION = "0a1b2c3d-1794000000"  # ares-pipeline, D1's session
OTHER_SESSION = "c3d4e5f6-1794010000"


def held_and_bound(ctx):
    """What a refused answer or message must leave empty: the holds and the ids bound in `answers`."""
    return ([row["hold_id"] for row in ctx.db.execute("SELECT hold_id FROM holds")],
            [row["answer_id"] for row in ctx.db.execute("SELECT answer_id FROM answers")])


def test_an_id_a_refusal_named_is_bound_to_what_was_refused(tmp_path):
    ctx, d, _ = answers_rig.setup(tmp_path)
    # another card, of a session that no pause holds, which the device could answer under an id of its own
    elsewhere = {**get_item(ctx.db, answers_rig.ITEM)["asker"], "session_id": OTHER_SESSION, "title": "ingest-worker-3"}
    digest = answers_rig.card(ctx, 2, asker=elsewhere)
    for _ in range(3):  # the router's third refusal pauses answers to the session, until 20 s from now
        ctx.switches.note_refusal(PAUSED_SESSION, NOW - 580)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await answers_rig.post(c, d, answer_id=BOUND_ID)) == (503, "target_paused")
            head = audit_summaries(ctx.db, 0)["head"]
            # the id, which a sync serves, under another item's answer and under another choice of the same item
            other = await refusal(await answers_rig.post_to(c, d, "qna:000000000002", answer_id=BOUND_ID,
                                                            display_digest=digest))
            left = held_and_bound(ctx), get_item(ctx.db, "qna:000000000002")["state"], since(ctx, head)
            ctx.clock.advance(30)  # the pause lifted
            changed = await refusal(await answers_rig.post(c, d, answer_id=BOUND_ID, choice="2"))
            between = held_and_bound(ctx)
            again = await answers_rig.post(c, d, answer_id=BOUND_ID)  # John's own answer, as he gave it
            taken = again.status, await again.json()
            # and the other item is answered under an id of its own, as it could be all along
            fresh = await answers_rig.post_to(c, d, "qna:000000000002", answer_id=FRESH_ID, display_digest=digest)
            return other, left, changed, between, taken, fresh.status
    other, (nothing, state, refused), changed, between, (status, accepted), fresh = run(go())
    assert other == (422, "idempotency_mismatch") and nothing == ([], []) and state == "open"
    assert [(r["op"], r["verdict"], r["code"], r["device_id"], r["answer_id"], r["target"]) for r in refused] == [
        ("answer", "refused", "idempotency_mismatch", d, BOUND_ID, "qna:000000000002")]  # recorded as such
    assert changed == (422, "idempotency_mismatch") and between == ([], [])
    assert (status, accepted["answer_id"], accepted["replayed"], accepted["target"]) == (
        202, BOUND_ID, False, answers_rig.ITEM)
    assert fresh == 202 and answers_rig.routed(ctx) == []  # nothing sent: both holds still wait
    # each refusal's record keeps the hash of the tuple it refused, the first of them the one that binds
    hashes = [r.get("binding_sha256") for r in answers_rig.records(ctx) if r["answer_id"] == BOUND_ID]
    assert len(hashes) == 4 and hashes[3] is None and len({hashes[0], hashes[1], hashes[2]}) == 3
    assert hashes[0] == writes.binding_sha256(answers_rig.ITEM, "1", None, answers_rig.D1, "screen")


def test_a_message_id_a_refusal_named_is_bound_to_the_text_that_was_refused(tmp_path):
    ctx, d = chats_rig.setup(tmp_path)
    chat, path = f"chat:{chats_rig.WORKER}", f"/v1/chats/chat:{chats_rig.WORKER}/messages"
    first, other = chats_rig.msg("Append speed most."), chats_rig.msg("Delete the release branch.")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, "/v1/chats", {"session": chats_rig.WORKER})).status == 200
            # The kill switch, since the path's pause refuses no message any more (J84)
            ctx.cfg.kill_switch_path.write_text("")
            assert await refusal(await post(c, d, path, first)) == (503, "writes_disabled")
            # while the switch stands it is the switch that answers, as C3.1 orders the checks
            paused = await refusal(await post(c, d, path, other))
            ctx.cfg.kill_switch_path.unlink()
            head = audit_summaries(ctx.db, 0)["head"]
            changed = await refusal(await post(c, d, path, other))
            left = held_and_bound(ctx), since(ctx, head)
            again = await post(c, d, path, first)  # John's own words, as he wrote them
            taken = again.status, await again.json()
            replayed = (await (await post(c, d, path, first)).json())["replayed"]
            return paused, changed, left, taken, replayed, await refusal(await post(c, d, path, other))
    paused, changed, (nothing, refused), (status, accepted), replayed, bound = run(go())
    assert paused == (503, "writes_disabled")
    assert changed == (422, "idempotency_mismatch") and nothing == ([], [])  # no hold placed
    assert [(r["op"], r["verdict"], r["code"], r["device_id"], r["message_id"], r["target"]) for r in refused] == [
        ("message", "refused", "idempotency_mismatch", d, chats_rig.MID, chat)]
    assert (status, accepted["message_id"], accepted["replayed"]) == (202, chats_rig.MID, False)
    assert replayed is True and bound == (422, "idempotency_mismatch")  # and from its 202 on, bound in `answers`
    texts = [json.loads(row["data"])["text"] for row in ctx.db.execute("SELECT data FROM messages WHERE chat_id = ?",
                                                                       (chat,))]
    assert texts == ["Append speed most."] and chats_rig.agent_deck_sends(ctx) == []  # nothing of the other typed
    kept = [r.get("binding_sha256") for r in chats_rig.records(ctx, "message") if r["verdict"] == "refused"]
    assert kept[0] == writes.binding_sha256(chat, "Append speed most.") and None not in kept


# The other three calls that the first record binds (the first review of Task 50): a Reply, a held Chat and a Send
# again each make their own call of `held_to_its_first_record`, so each has the three steps of its own, and the hash
# its refusal's record keeps. A held Chat and a Reply type John's text into a session's dialog, and a Send again
# types a message's text into its session: under an id that a sync has served, none of them carries another.

from tests import test_held_chat as held_rig
from tests import test_reply as reply_rig

OTHER_TEXT = "Delete the release branch."


def paused_for_20s(ctx, session_id):
    """Answers to `session_id` paused until 20 s from now: the router's third refusal within 600 s (the design,
    13.9)."""
    for _ in range(3):
        ctx.switches.note_refusal(session_id, NOW - 580)


def test_a_replys_id_a_refusal_named_is_bound_to_the_text_that_was_refused(tmp_path):
    ctx, d = reply_rig.menu_ctx(tmp_path)
    menu, mid, digest = reply_rig.MENU_ID, reply_rig.MID, get_item(ctx.db, reply_rig.MENU_ID)["display_digest"]
    paused_for_20s(ctx, get_item(ctx.db, menu)["asker"]["session_id"])
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await reply_rig.reply(c, d, reply_rig.body_for(ctx))) == (503, "target_paused")
            # while the pause stands it is the pause that answers, as C3.1 orders the checks
            paused = await refusal(await reply_rig.reply(c, d, reply_rig.body_for(ctx, text=OTHER_TEXT)))
            ctx.clock.advance(30)  # the pause lifted
            head = audit_summaries(ctx.db, 0)["head"]
            changed = await refusal(await reply_rig.reply(c, d, reply_rig.body_for(ctx, text=OTHER_TEXT)))
            # nor does the id go as a held Chat on the item, another op
            chat = await refusal(await post(c, d, f"/v1/items/{menu}/chat", {
                "message_id": mid, "display_digest": digest, "text": None, "as_command": False, "hold_ms": 3000}))
            left = held_and_bound(ctx), get_item(ctx.db, menu)["state"], since(ctx, head)
            again = await reply_rig.reply(c, d, reply_rig.body_for(ctx))  # John's own line, as he wrote it
            return paused, changed, chat, left, again.status, await again.json()
    paused, changed, chat, (nothing, state, refused), status, accepted = run(go())
    assert paused == (503, "target_paused")
    assert changed == (422, "idempotency_mismatch") and chat == (422, "idempotency_mismatch")
    assert nothing == ([], []) and state == "open"  # no hold placed, and the menu still asks
    assert [(r["op"], r["verdict"], r["code"], r["device_id"], r["message_id"], r["target"]) for r in refused] == [
        ("reply", "refused", "idempotency_mismatch", d, mid, menu),
        ("chat", "refused", "idempotency_mismatch", d, mid, menu)]  # recorded as such
    assert (status, accepted["message_id"], accepted["replayed"], accepted["op"]) == (202, mid, False, "reply")
    assert get_item(ctx.db, menu)["answer"]["text"] == reply_rig.TEXT  # the line that was signed first, and no other
    assert reply_rig.holds(ctx) == [{"op": "reply", "target": menu, "state": "held"}]
    assert reply_rig.router_payloads(ctx) == []  # nothing typed: the one hold still waits
    # each refusal's record keeps the hash of the tuple it refused, the first of them the one that binds
    kept = [r.get("binding_sha256") for r in reply_rig.records(ctx, "reply") if r["verdict"] == "refused"]
    assert kept == [writes.binding_sha256(menu, reply_rig.TEXT, digest)] + [
        writes.binding_sha256(menu, OTHER_TEXT, digest)] * 2
    (as_chat,) = [r for r in reply_rig.records(ctx, "chat") if r["verdict"] == "refused"]
    assert as_chat["binding_sha256"] == writes.binding_sha256(menu, None, digest)


def test_a_held_chats_id_a_refusal_named_is_bound_to_what_was_refused(tmp_path):
    ctx, d = held_rig.setup(tmp_path)
    mid, menu, dialog = held_rig.MID, held_rig.MENU_ID, held_rig.PERMISSION_ID
    digest = get_item(ctx.db, dialog)["display_digest"]
    no_then_chat = lambda text: held_rig.chat_of(ctx, dialog, text=text)  # John's text, typed into the dialog's No
    paused_for_20s(ctx, held_rig.WORKER)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await post(c, d, *no_then_chat(held_rig.TEXT))) == (503, "target_paused")
            # while the pause stands it is the pause that answers, as C3.1 orders the checks
            paused = await refusal(await post(c, d, *no_then_chat(OTHER_TEXT)))
            ctx.clock.advance(30)  # the pause lifted
            head = audit_summaries(ctx.db, 0)["head"]
            # the id, which a sync serves, under another text for the same dialog and under another item's Chat
            changed = await refusal(await post(c, d, *no_then_chat(OTHER_TEXT)))
            other = await refusal(await post(c, d, *held_rig.chat_of(ctx, menu)))
            left = (held_and_bound(ctx), [get_item(ctx.db, item)["state"] for item in (dialog, menu)],
                    get_item(ctx.db, held_rig.CHAT), since(ctx, head))
            again = await post(c, d, *no_then_chat(held_rig.TEXT))  # John's own Chat, as he made it
            taken = again.status, await again.json()
            # and the menu's Chat goes under an id of its own, as it could all along
            fresh = await post(c, d, *held_rig.chat_of(ctx, menu, message_id=held_rig.OTHER_MID))
            return paused, changed, other, left, taken, fresh.status
    paused, changed, other, (nothing, states, chat, refused), (status, accepted), fresh = run(go())
    assert paused == (503, "target_paused")
    assert changed == (422, "idempotency_mismatch") and other == (422, "idempotency_mismatch")
    assert nothing == ([], []) and states == ["open", "open"] and chat is None  # no hold placed, no chat made
    assert [(r["op"], r["verdict"], r["code"], r["device_id"], r["message_id"], r["target"]) for r in refused] == [
        ("chat", "refused", "idempotency_mismatch", d, mid, dialog),
        ("chat", "refused", "idempotency_mismatch", d, mid, menu)]  # recorded as such
    assert (status, accepted["message_id"], accepted["replayed"], accepted["target"], accepted["chat_id"]) == (
        202, mid, False, dialog, held_rig.CHAT)
    assert get_item(ctx.db, dialog)["answer"]["text"] == held_rig.TEXT  # the text that was signed first, and no other
    assert fresh == 202 and held_rig.holds(ctx) == [{"op": "chat", "target": dialog, "state": "held"},
                                                    {"op": "chat", "target": menu, "state": "held"}]
    # nothing typed: both holds still wait
    assert ctx.programs.launched("router") == [] and ctx.programs.agent_deck_sends() == []
    # each refusal's record keeps the hash of the tuple it refused, the first of them the one that binds
    kept = [r.get("binding_sha256") for r in held_rig.records(ctx, "chat") if r["verdict"] == "refused"]
    assert kept == [writes.binding_sha256(dialog, held_rig.TEXT, digest)] + [
        writes.binding_sha256(dialog, OTHER_TEXT, digest)] * 2 + [
        writes.binding_sha256(menu, None, get_item(ctx.db, menu)["display_digest"])]


def test_a_send_agains_id_a_refusal_named_is_bound_to_the_message_that_was_refused(tmp_path):
    ctx, d = chats_rig.setup(tmp_path)
    again_id, other_id = chats_rig.RESEND, chats_rig.RESEND_2
    remote, worker = f"chat:{chats_rig.REMOTE}", f"chat:{chats_rig.WORKER}"
    # two messages of John's that were not sent, the session working, in two chats: each offers Send again
    ctx.sends.extend([chats_rig.WORKING, chats_rig.WORKING])
    chats_rig.calls(ctx, d, ("/v1/chats", {"session": chats_rig.REMOTE}),
                    (f"/v1/chats/{remote}/messages", chats_rig.msg(chats_rig.ORIGINAL_TEXT)),
                    ("/v1/chats", {"session": chats_rig.WORKER}),
                    (f"/v1/chats/{worker}/messages", chats_rig.msg(OTHER_TEXT, mid=other_id)), tick=NOW + 4)
    assert [chats_rig.message(ctx, m)["delivery"]["resend"] for m in (chats_rig.ORIGINAL, other_id)] == [True, True]
    first, another = chats_rig.resend_path(remote), chats_rig.resend_path(worker, other_id)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # The kill switch, since the path's pause refuses no Send again any more (J84)
            ctx.cfg.kill_switch_path.write_text("")
            assert await refusal(await post(c, d, first, chats_rig.AGAIN)) == (503, "writes_disabled")
            # while the switch stands it is the switch that answers, as C3.4 orders the checks
            paused = await refusal(await post(c, d, another, chats_rig.AGAIN))
            ctx.cfg.kill_switch_path.unlink()
            head, placed = audit_summaries(ctx.db, 0)["head"], held_and_bound(ctx)
            typed = chats_rig.agent_deck_sends(ctx)
            # the id, which a sync serves, under the other chat's message, and as a message's own id, another op
            changed = await refusal(await post(c, d, another, chats_rig.AGAIN))
            message = await refusal(await post(c, d, f"/v1/chats/{remote}/messages",
                                               chats_rig.msg(OTHER_TEXT, mid=again_id)))
            left = (held_and_bound(ctx) == placed, chats_rig.agent_deck_sends(ctx) == typed, since(ctx, head),
                    [chats_rig.message(ctx, m)["delivery"]["resend"] for m in (chats_rig.ORIGINAL, other_id)])
            again = await post(c, d, first, chats_rig.AGAIN)  # John's own Send again, of the message he chose
            taken = again.status, await again.json()
            # and the other chat's message is sent again under an id of its own, as it could be all along
            fresh = await post(c, d, another, {"resend_id": FRESH_ID, "hold_ms": 3000})
            return paused, changed, message, left, taken, fresh.status, len(typed)
    paused, changed, message, (no_hold, none_typed, refused, offered), (status, accepted), fresh, typed = run(go())
    assert paused == (503, "writes_disabled")
    assert changed == (422, "idempotency_mismatch") and message == (422, "idempotency_mismatch")
    assert no_hold and none_typed and offered == [True, True]  # no hold placed, nothing sent, both still offered
    assert [(r["op"], r["verdict"], r["code"], r["device_id"], r["message_id"], r.get("resend_of"), r["target"])
            for r in refused] == [
        ("resend", "refused", "idempotency_mismatch", d, again_id, other_id, worker),
        ("message", "refused", "idempotency_mismatch", d, again_id, None, remote)]  # recorded as such
    assert (status, accepted["message_id"], accepted["replayed"], accepted["target"]) == (202, again_id, False, remote)
    new = chats_rig.message(ctx, again_id)
    assert (new["chat_id"], new["text"]) == (remote, chats_rig.ORIGINAL_TEXT)  # the message chosen first, no other
    assert fresh == 202 and len(chats_rig.agent_deck_sends(ctx)) == typed == 2  # nothing sent: both holds still wait
    # each refusal's record keeps the hash of the tuple it refused, the first of them the one that binds
    kept = [r.get("binding_sha256") for r in chats_rig.records(ctx, "resend") if r["verdict"] == "refused"]
    assert kept == [writes.binding_sha256(remote, chats_rig.ORIGINAL)] + [
        writes.binding_sha256(worker, other_id)] * 2
    (as_message,) = [r for r in chats_rig.records(ctx, "message") if r["verdict"] == "refused"]
    assert as_message["binding_sha256"] == writes.binding_sha256(remote, OTHER_TEXT)


def test_a_malformed_bodys_id_is_spent(tmp_path):
    ctx, d, _ = answers_rig.setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # a body out of its shape, whose id is in its form, so that its refusal's record names it
            assert await refusal(await answers_rig.post(c, d, answer_id=BOUND_ID, choice=1)) == (400, "malformed")
            (malformed,) = answers_rig.records(ctx)
            spent = await refusal(await answers_rig.post(c, d, answer_id=BOUND_ID))
            left = held_and_bound(ctx), get_item(ctx.db, answers_rig.ITEM)["state"]
            # nor does it go as a message, a reply or a held chat: an id is one write's
            other = await refusal(await post(c, d, f"/v1/items/{answers_rig.ITEM}/reply", {
                "message_id": BOUND_ID, "text": "Use file (2).", "display_digest": answers_rig.D1, "hold_ms": 3000}))
            fresh = (await answers_rig.post(c, d, answer_id=FRESH_ID)).status
            return malformed, spent, left, other, fresh
    malformed, spent, left, other, fresh = run(go())
    assert (malformed["answer_id"], malformed["code"], "binding_sha256" in malformed) == (BOUND_ID, "malformed", False)
    assert spent == (422, "idempotency_mismatch") and left == (([], []), "open")
    assert other == (422, "idempotency_mismatch") and fresh == 202


def test_an_id_whose_row_of_answers_was_pruned_is_spent(tmp_path):
    # The corner the same lookup closes: an answer accepted under an id, and its row of `answers` gone since, as prune
    # deletes it 30 days after it was made once its item has left the stream, while the journal may still hold the id.
    ctx, d, _ = answers_rig.setup(tmp_path)
    digest = answers_rig.card(ctx, 2)  # another card, open
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await answers_rig.post(c, d, answer_id=BOUND_ID, hold_ms=0)).status == 202
            await ctx.holds.tick(NOW)
            with txn(ctx.db):
                ctx.db.execute("DELETE FROM answers")
            placed = held_and_bound(ctx)[0]
            under_it = await refusal(await answers_rig.post_to(c, d, "qna:000000000002", answer_id=BOUND_ID,
                                                               display_digest=digest))
            same = await refusal(await answers_rig.post(c, d, answer_id=BOUND_ID))  # nor the same answer once more
            return under_it, same, held_and_bound(ctx) == (placed, []), get_item(ctx.db, "qna:000000000002")["state"]
    assert run(go()) == ((422, "idempotency_mismatch"), (422, "idempotency_mismatch"), True, "open")


def test_an_id_refused_then_accepted_and_pruned_is_spent(tmp_path):
    # Task 50's parked corner (W7's Task 61): the id's FIRST record is a refusal that keeps the request's own hash, the
    # request was then accepted and applied, and its row of `answers` has gone as prune deletes it. The first record
    # alone would let the same request go on and be applied a second time; the record of its acceptance spends the id.
    ctx, d, _ = answers_rig.setup(tmp_path)
    for _ in range(3):  # the router's third refusal pauses answers to the session, until 20 s from now
        ctx.switches.note_refusal(PAUSED_SESSION, NOW - 580)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await answers_rig.post(c, d, answer_id=BOUND_ID, hold_ms=0)) == (503, "target_paused")
            ctx.clock.advance(30)  # the pause lifted
            assert (await answers_rig.post(c, d, answer_id=BOUND_ID, hold_ms=0)).status == 202  # John's own, again
            await ctx.holds.tick(NOW + 30)
            sent = len(answers_rig.routed(ctx))
            with txn(ctx.db):
                ctx.db.execute("DELETE FROM answers")
            placed = held_and_bound(ctx)[0]
            same = await refusal(await answers_rig.post(c, d, answer_id=BOUND_ID, hold_ms=0))
            await ctx.holds.tick(NOW + 31)
            return sent, same, held_and_bound(ctx) == (placed, []), len(answers_rig.routed(ctx))
    assert run(go()) == (1, (422, "idempotency_mismatch"), True, 1)


def test_a_message_refused_then_accepted_and_pruned_is_not_typed_again(tmp_path):
    # The same corner for a message, where no item's state stands in the way: Task 50's re-review saw the text typed a
    # second time. Refused while the kill switch was set, accepted on John's re-send, the row of `answers` gone since.
    ctx, d = chats_rig.setup(tmp_path)
    chat, path = f"chat:{chats_rig.WORKER}", f"/v1/chats/chat:{chats_rig.WORKER}/messages"
    first = chats_rig.msg("Append speed most.")
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, "/v1/chats", {"session": chats_rig.WORKER})).status == 200
            ctx.cfg.kill_switch_path.write_text("")
            assert await refusal(await post(c, d, path, first)) == (503, "writes_disabled")
            ctx.cfg.kill_switch_path.unlink()
            assert (await post(c, d, path, first)).status == 202  # John's own words, again
            with txn(ctx.db):
                ctx.db.execute("DELETE FROM answers")
            placed = held_and_bound(ctx)[0]
            return await refusal(await post(c, d, path, first)), held_and_bound(ctx) == (placed, [])
    assert run(go()) == ((422, "idempotency_mismatch"), True)
    assert [json.loads(row["data"])["text"] for row in ctx.db.execute(
        "SELECT data FROM messages WHERE chat_id = ?", (chat,))] == ["Append speed most."]


def test_a_chat_opened_with_no_hold_names_its_write(tmp_path):
    ctx, d = steward_ctx(tmp_path)
    opened, on_item = "8b3a4f5e-6d7c-4b9a-8c8d-7e6f5a4b3c2d", "9c4b5a6f-7e8d-4cab-9d9e-8f7a6b5c4d3e"
    head = audit_summaries(ctx.db, 0)["head"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            by_session = await post(c, d, "/v1/chats", {"session": "5e6f7a8b-1794003600", "write_id": opened})
            by_item = await post(c, d, f"/v1/items/{STQ}/chat", {"write_id": on_item})
            return [(r.status, await r.json()) for r in (by_session, by_item)]
    assert run(go()) == [(200, {"chat_id": STEWARD_CHAT, "created": True}),
                         (200, {"chat_id": STEWARD_CHAT, "created": False})]
    served = [r for r in audit_summaries(ctx.db, head)["records"] if r["op"] == "chat"]
    assert [(r["device_id"], r["write_id"], r["answer_id"], r["message_id"]) for r in served] == [
        (d, opened, None, None), (d, on_item, None, None)]  # the record's summary, as a sync serves it (C2.4)
    assert [(b["device_id"], b["write_id"], b["target"], b["verdict"]) for b in records(ctx, "chat")] == [
        (d, opened, STEWARD_CHAT, "accepted"), (d, on_item, STQ, "accepted")]
