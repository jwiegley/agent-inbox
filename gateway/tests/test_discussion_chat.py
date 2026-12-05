# gateway/tests/test_discussion_chat.py
import json
import pytest
from agent_inbox.api.app import build_app
from agent_inbox.executors.discussion import submit_payload
from agent_inbox.model import blank_item
from agent_inbox.readers.run import RunResult
from agent_inbox.store import put_item, get_item, get_messages
from tests.helpers import run, client_for, signed, make_ctx, enrol, fake_runner, real_launcher

NOW = 1794090010
CHAT = "chat:c3d4e5f6-1794010000"
DISC = "9a8b7c6d5e4f3a2b1c0d9e8f"

def chat(ctx, route="discussion", tool="claude"):
    item = blank_item(CHAT, "chat", "discussion")
    item.update(since="2026-11-07T22:08:10.000Z", stream="rest")
    item["asker"].update(session_id="c3d4e5f6-1794010000", title="ingest-worker-3", tool=tool)
    item["chat"] = {"session_id": "c3d4e5f6-1794010000", "route": route, "binding": DISC, "turn": "john", "parked": False,
                    "live_line": None, "quick_replies": [], "last_agent_at": "2026-11-07T22:08:10.000Z"}
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)

def send(c, d, text, **kw):
    b = {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "text": text, "as_command": False, "confirm": None, "hold_ms": 0, **kw}
    return signed(c, "POST", f"/v1/chats/{CHAT}/messages", body=json.dumps(b).encode(), keyid=d + ".sig", scalar=1, created=NOW)

def test_payload():
    assert submit_payload(DISC, "Append speed most.", "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d") == {
        "discussion_id": DISC, "body": "Append speed most.", "event_id": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"}
    event = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"                   # C8.4's fourth key, the handover
    assert submit_payload(DISC, "x", event, "other") == {"discussion_id": DISC, "body": "x", "event_id": event,
                                                         "shown": "other"}
    assert "shown" not in submit_payload(DISC, "x", event)

def test_message_is_held_then_submitted(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); d = enrol(ctx); calls = []
    ctx.run = fake_runner({"discussion-submit": {"status": "saved", "reason": None, "state": "received",
                           "event_id": f"app:{d}:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "discussion_id": DISC}}, calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await send(c, d, "Append speed most, size least.\u200b")
            assert (r.status, (await r.json())["message_id"]) == (202, "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d")
            await ctx.holds.tick(NOW)
            assert json.loads(calls[0][1]) == {"discussion_id": DISC, "body": "Append speed most, size least.",
                                               "event_id": f"app:{d}:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"}
            (msg,), _ = get_messages(ctx.db, CHAT, None, 10)
            assert (msg["from"], msg["via"], msg["delivery"]["state"], msg["delivery"]["line"]) == ("john", "app", "saved", "Saved")
    run(go())

def test_a_message_through_the_real_launcher_is_saved_and_its_call_is_recorded_calling_first(tmp_path):
    # M61 of the whole-branch review: John's turn carried through the real launcher to R2, `ctx.run` the real run_json
    # and the approved copy a stub that answers as C8.4's R2 does (`real_launcher`).
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); chat(ctx); d = enrol(ctx)
    real_launcher(ctx, tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # held, so that the hold's tick awaits its applier's call, which a hold of 0 sets going on a task of its own
            assert (await send(c, d, "Append speed most, size least.", hold_ms=3000)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    (msg,), _ = get_messages(ctx.db, CHAT, None, 10)
    assert (msg["delivery"]["state"], msg["delivery"]["line"]) == ("saved", "Saved")
    calls = ctx.db.execute("SELECT body FROM audit WHERE op = 'discussion-call' ORDER BY seq").fetchall()
    assert [(json.loads(row["body"])["status"], json.loads(row["body"])["reason"]) for row in calls] == [
        ("calling", None), ("saved", None)]

@pytest.mark.parametrize("text,kw,code", [(" ", {}, "empty_text"), ("é" * 4001, {}, "text_too_long"),
                                          ("/compact", {}, "confirm_command")])
def test_refusals(tmp_path, text, kw, code):
    ctx = make_ctx(tmp_path); chat(ctx); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await send(c, d, text, **kw)).json())["error"]["code"] == code
    run(go())

def test_pane_route_and_submit_failures(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx, route="pane"); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await send(c, d, "Hello")).json())["error"]["code"] == "needs_pane"
    run(go())
    ctx2 = make_ctx(tmp_path / "b"); chat(ctx2); d2 = enrol(ctx2)
    async def timed_out(argv, **kw):
        return RunResult(None, None, 0, "0" * 64, True)
    ctx2.run = timed_out
    ctx2.find_turn = lambda event: None
    async def go2():
        async with client_for(build_app(ctx2)) as c:
            assert (await send(c, d2, "Hello")).status == 202
            await ctx2.holds.tick(NOW)
            (msg,), _ = get_messages(ctx2.db, CHAT, None, 10)
            assert msg["delivery"]["state"] == "refused"
    run(go2())

def test_done_and_parked(tmp_path):
    ctx = make_ctx(tmp_path); chat(ctx); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/chats/{CHAT}/done", body=b'{"hold_ms": 0}', keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 202
            await ctx.holds.tick(NOW)
            item = get_item(ctx.db, CHAT)
            assert (item["state"], item["reason"]["text"]) == ("done_for_now", "Done for now 14:20")
    run(go())


# Beyond the brief: the message's acceptance, its record and its 202; idempotency; the hold's end without effect
# (undo, a drop, a restart, the switches at apply time); each of R2's outcomes and the read that settles a submit that
# told nothing; the copy and the discussion path; the session's lock; the engine's taking over of the message by its
# turn's source key, the remote line among it; a Positron chat; Send again; and Done for now with its park.

import asyncio
import hashlib
import logging

from agent_inbox import ids
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import submit_turn
from agent_inbox.launch import data_dir
from agent_inbox.lifecycle import close
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.readers.routerstore import RouterUnavailable
from agent_inbox.routercopy import COPY_KEY, current
from agent_inbox.store import events_after, put_message, txn
from tests.fakes import FakeSources
from tests.helpers import discussion_store_of, make_discussion_db, set_capabilities
from agent_inbox import copycaps

SID = "c3d4e5f6-1794010000"
MID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
OTHER_MID = "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"
TEXT = "Append speed most, size least."
HOLD_KEYS = ["hold_id", "due_at", "op", "target", "answer_id", "message_id", "replayed"]  # C3.1's 202, in its order
DELIVERY_KEYS = ["state", "wait", "line", "hold_id", "due_at", "saved_at", "sent_at", "replied_at", "resend"]  # C2.2
SIG_KEYS = ("keyid", "signature", "signature_input", "content_digest")
PAUSED_LINE = "This cannot be sent from the inbox: the director's router is not approved on hera. Use the session's terminal"

def saved_reply(d, mid=MID, status="saved", reason=None):
    return {"status": status, "reason": reason, "state": "received", "event_id": f"app:{d}:{mid}",
            "discussion_id": DISC}

def result_of(data, code=0, timed_out=False):
    stdout = json.dumps(data).encode()
    return RunResult(code, data if code == 0 else None, len(stdout), hashlib.sha256(stdout).hexdigest(), timed_out)

def setup(tmp_path, **kw):
    ctx = make_ctx(tmp_path); chat(ctx, **kw); d = enrol(ctx); ctx.calls = []
    ctx.run = fake_runner({"discussion-submit": saved_reply(d)}, ctx.calls)
    return ctx, d

def post(c, d, path, payload):
    return signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=d + ".sig", scalar=1, created=NOW)

def message(c, d, text=TEXT, mid=MID, hold_ms=3000, chat_id=CHAT, **kw):
    return post(c, d, f"/v1/chats/{chat_id}/messages",
                {"message_id": mid, "text": text, "as_command": False, "confirm": None, "hold_ms": hold_ms, **kw})

def done(c, d, hold_ms=3000, chat_id=CHAT):
    return post(c, d, f"/v1/chats/{chat_id}/done", {"hold_ms": hold_ms})

def undo(c, d, hold_id):
    return signed(c, "DELETE", f"/v1/holds/{hold_id}", keyid=d + ".sig", scalar=1, created=NOW)

async def refusal(r):
    return r.status, (await r.json())["error"]["code"]

def johns(ctx, chat_id=CHAT):
    return [m for m in get_messages(ctx.db, chat_id, None, 50)[0] if m["from"] == "john"]

def delivery(ctx, chat_id=CHAT):
    (m,) = johns(ctx, chat_id)
    return m["delivery"]

def records(ctx, op):
    rows = ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))
    return [json.loads(row["body"]) for row in rows]

def launcher_calls(ctx):
    return [call for call in ctx.calls if call[0][-1] == "discussion-submit"]

def answers_row(ctx, d, mid=MID):
    return ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?", (d, mid)).fetchone()

def rewrite(ctx, item_id, **changes):
    return put_item(ctx.db, {**get_item(ctx.db, item_id), **changes}, float(NOW), ctx.tag_key)

def turn(d, state="received", mid=MID, **changes):
    fields = {"event": f"app:{d}:{mid}", "discussion": DISC, "body": TEXT, "state": state, "created": NOW + 1.0,
              "result": None, "wait": None, "wait_at": None, "sent_at": None, "hold": None, "request": None}
    return Turn(**{**fields, **changes})

def events(ctx, kind):
    return [event["data"] for event in events_after(ctx.db, 0, 500) if event["type"] == kind]

from tests.helpers import until  # the whole-branch review's M64

# The message's acceptance (C3.1, C3.4).

def test_an_accepted_message_is_stored_at_once_in_its_hold_under_its_turns_source_key(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await message(c, d, TEXT + "\u200b")
            return r.status, await r.json()
    status, body = run(go())
    assert status == 202 and list(body) == HOLD_KEYS
    assert (body["op"], body["target"], body["answer_id"], body["message_id"], body["replayed"]) == (
        "message", CHAT, None, MID, False)
    assert body["due_at"] == ts(NOW + 3) and ids.UUID4.fullmatch(body["hold_id"])
    (stored,) = johns(ctx)
    assert (stored["message_id"], stored["via"], stored["device_id"], stored["text"], stored["format"],
            stored["binding"], stored["at"], stored["withheld"]) == (MID, "app", d, TEXT, "plain", DISC, ts(NOW), False)
    assert list(stored["delivery"]) == DELIVERY_KEYS
    assert stored["delivery"] == {"state": "in_hold", "wait": None, "line": None, "hold_id": body["hold_id"],
                                  "due_at": body["due_at"], "saved_at": None, "sent_at": None, "replied_at": None,
                                  "resend": False}
    key = ctx.db.execute("SELECT source_key FROM messages WHERE message_id = ?", (MID,)).fetchone()["source_key"]
    assert key == f"turn:app:{d}:{MID}"  # the chat shaper's key for the turn R2 will insert (Task 22)
    assert events(ctx, "message")[-1]["delivery"]["state"] == "in_hold"
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["stream"]) == ("open", "rest")  # replying leaves the chat where it is (§7.3)
    assert launcher_calls(ctx) == []
    row = answers_row(ctx, d)
    assert (row["op"], row["target"], row["hold_id"], row["state"]) == ("message", CHAT, body["hold_id"], "in_hold")
    (record,) = records(ctx, "message")
    assert (record["device_id"], record["message_id"], record["target"], record["hold_id"], record["verdict"]) == (
        d, MID, CHAT, body["hold_id"], "accepted")
    assert all(record[name] for name in SIG_KEYS) and TEXT not in json.dumps(record)
    (placed,) = records(ctx, "hold-place")
    assert (placed["hold_op"], placed["target"], placed["answer_id"]) == ("message", CHAT, None)

def test_a_message_sent_again_under_its_id_replays_and_other_text_is_a_mismatch(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await (await message(c, d)).json()
            again = await message(c, d)
            assert again.status == 202
            replay = await again.json()
            assert replay == {**first, "replayed": True}
            assert await refusal(await message(c, d, "Size most.")) == (422, "idempotency_mismatch")
    run(go())
    assert len(johns(ctx)) == 1 and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 1
    assert [(r["verdict"], r.get("replayed"), r.get("code")) for r in records(ctx, "message")] == [
        ("accepted", None, None), ("accepted", True, None), ("refused", None, "idempotency_mismatch")]

def test_a_message_id_bound_to_another_op_is_a_mismatch(tmp_path):
    ctx, d = setup(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, "
                       "receipt, payload, signature, created_at) VALUES (?, ?, 'answer', 'qna:000000000001', ?, NULL, "
                       "'held', '{}', '{}', NULL, ?)", (d, MID, "0" * 64, float(NOW)))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await message(c, d)) == (422, "idempotency_mismatch")
    run(go())
    assert johns(ctx) == []

def test_a_refused_message_binds_no_id_so_the_app_may_confirm_the_command(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await message(c, d, "/compact")) == (422, "confirm_command")
            r = await message(c, d, "/compact", as_command=True)
            assert (r.status, (await r.json())["replayed"]) == (202, False)
    run(go())
    assert johns(ctx)[0]["text"] == "/compact"

@pytest.mark.parametrize("text,tool,kw,code", [
    ("!ls", "claude", {}, "confirm_command"),
    ("  /compact", "claude", {}, "confirm_command"),  # as the composer reads it: its first non-blank character
    ("/compact", None, {}, "confirm_command"),  # a session whose tool is unknown
    ("/compact", "codex", {}, "confirm_command"),  # Codex's and Pi's composers take a leading `/` or `!` too
    ("!ls", "pi", {}, "confirm_command"),
    ("  !ls", "gemini", {}, "confirm_command"),  # and a tool the gateway does not know by name fails closed
    ("!ls", "claude", {"as_command": True}, None),
    ("/compact", "codex", {"as_command": True}, None),
    ("Run /compact later.", "claude", {}, None),
    ("Run /compact later.", "pi", {}, None),
])
def test_a_command_to_any_session_needs_as_command(tmp_path, text, tool, kw, code):
    ctx, d = setup(tmp_path, tool=tool)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await message(c, d, text, **kw)
            return r.status if code is None else await refusal(r)
    assert run(go()) == (202 if code is None else (422, code))

@pytest.mark.parametrize("payload,status,code", [
    ({"message_id": MID.upper()}, 400, "malformed"),
    ({"message_id": None}, 400, "malformed"),
    ({"text": 5}, 400, "malformed"),
    ({"as_command": "yes"}, 400, "malformed"),
    ({"as_command": None}, 400, "malformed"),
    ({"confirm": 1}, 400, "malformed"),
    ({"hold_ms": 10_001}, 422, "invalid_hold"),
    ({"hold_ms": True}, 422, "invalid_hold"),
    ({"hold_ms": None}, 422, "invalid_hold"),
])
def test_a_message_body_out_of_c3_4s_shape_is_refused_and_nothing_is_held(tmp_path, payload, status, code):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = {"message_id": MID, "text": TEXT, "as_command": False, "confirm": None, "hold_ms": 0, **payload}
            return await refusal(await post(c, d, f"/v1/chats/{CHAT}/messages", body))
    assert run(go()) == (status, code)
    assert johns(ctx) == [] and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0

def test_the_switches_come_before_the_chat_and_the_discussion_path_only_for_its_route(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.switches.pause_path("discussion", "router_drift", NOW)
            kept = get_item(ctx.db, CHAT)["chat"]
            rewrite(ctx, CHAT, chat={**kept, "route": "pane"})
            assert await refusal(await message(c, d)) == (422, "needs_pane")  # a pane chat takes no path
            ctx.cfg.kill_switch_path.write_text("")
            assert await refusal(await message(c, d, chat_id="chat:0a1b2c3d-1794000000")) == (503, "writes_disabled")
            ctx.cfg.kill_switch_path.unlink()
            rewrite(ctx, CHAT, chat=kept)
            # Amended for J84: while its discussion's path is paused a message is not refused. It is accepted for
            # the direct route, which the gateway carries itself, and is no turn of the discussion.
            r = await message(c, d, hold_ms=3000)
            assert r.status == 202
    run(go())
    (john,) = johns(ctx)
    assert john["binding"] is None and john["delivery"]["state"] == "in_hold"
    row = ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (john["message_id"],)).fetchone()
    assert json.loads(row["payload"])["route"] == "conductor"

def test_a_copy_whose_files_do_not_match_does_not_refuse_the_message_which_goes_direct(tmp_path):
    # Amended for J84: the copy is not the only route for a message of John's.
    ctx, d = setup(tmp_path)
    ctx.copy.check_files = lambda now: False
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await message(c, d, hold_ms=3000)
            assert r.status == 202
    run(go())
    (john,) = johns(ctx)
    assert john["binding"] is None and ctx.calls == []

@pytest.mark.parametrize("chat_id,state,status,code", [
    ("chat:0a1b2c3d-1794000000", None, 404, "not_found"),  # no such chat
    ("qna:000000000001", None, 404, "not_found"),  # an item that is no chat
    (CHAT, "held", 409, "already_answered"),  # Done for now's hold is the pending write
])
def test_a_message_needs_a_chat_that_no_hold_holds(tmp_path, chat_id, state, status, code):
    ctx, d = setup(tmp_path)
    if chat_id.startswith("qna:"):
        put_item(ctx.db, {**blank_item(chat_id, "poll", "menu"), "since": ts(NOW), "stream": "rest"}, float(NOW),
                 ctx.tag_key)
    if state is not None:
        rewrite(ctx, CHAT, state=state, stream=None)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await refusal(await message(c, d, chat_id=chat_id))
    assert run(go()) == (status, code)

@pytest.mark.parametrize("route,binding", [("pane", None), ("discussion", None)])
def test_a_chat_with_no_discussion_to_bind_takes_no_text_in_this_build(tmp_path, route, binding):
    # a pane route has no text path; a discussion route with no binding has nowhere to submit (the conductor route
    # carries its text by agent-deck, tests/test_conductor_route.py)
    ctx, d = setup(tmp_path)
    rewrite(ctx, CHAT, chat={**get_item(ctx.db, CHAT)["chat"], "route": route, "binding": binding})
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await refusal(await message(c, d))
    assert run(go()) == (422, "needs_pane")

def test_a_refused_message_spends_no_typed_token_and_one_past_the_burst_is_device_rate(tmp_path):
    from agent_inbox.limits import TYPED_BURST                       # the device's burst (§13.9; CC-146)
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(5):
                assert await refusal(await message(c, d, " ", mid=ids.new_uuid())) == (422, "empty_text")
            for _ in range(TYPED_BURST):
                assert (await message(c, d, mid=ids.new_uuid())).status == 202
            assert await refusal(await message(c, d, mid=ids.new_uuid())) == (429, "device_rate")
    run(go())

def test_each_refusal_is_recorded_with_the_requests_signature(tmp_path):
    ctx, d = setup(tmp_path, route="pane")
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await post(c, d, f"/v1/chats/{CHAT}/messages", {"message_id": "nope", "text": TEXT})
    run(go())
    assert [(r["code"], r["message_id"], r["target"], r["device_id"]) for r in records(ctx, "message")] == [
        ("needs_pane", MID, CHAT, d), ("malformed", None, CHAT, d)]
    assert all(r["verdict"] == "refused" and all(r[name] for name in SIG_KEYS) for r in records(ctx, "message"))

# The hold's end without effect: the hold's on_drop settles the message (C2.2, C3.1).

def test_an_undone_message_is_cancelled_with_its_text_and_nothing_is_submitted(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            hold = await (await message(c, d)).json()
            assert (await undo(c, d, hold["hold_id"])).status == 200
            assert await ctx.holds.tick(NOW + 4) == []
    run(go())
    (stored,) = johns(ctx)
    assert (stored["delivery"]["state"], stored["delivery"]["line"], stored["text"]) == ("cancelled", None, TEXT)
    assert (stored["delivery"]["hold_id"], stored["delivery"]["due_at"]) == (None, None)
    assert launcher_calls(ctx) == [] and answers_row(ctx, d)["state"] == "cancelled"
    assert get_item(ctx.db, CHAT)["state"] == "open"

def test_a_restart_inside_the_hold_drops_the_message_not_sent_and_submits_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
    run(go())
    assert ctx.holds.drop_pending_at_start(NOW + 1) == 1
    assert run(ctx.holds.tick(NOW + 4)) == [] and launcher_calls(ctx) == []
    assert (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", "Not sent: gateway restarted")
    row = answers_row(ctx, d)
    assert (row["state"], json.loads(row["receipt"])["code"]) == ("refused", "restart")
    assert events(ctx, "message")[-1]["delivery"]["line"] == "Not sent: gateway restarted"

def test_a_message_that_falls_due_while_writes_are_disabled_is_not_sent(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            ctx.cfg.kill_switch_path.write_text("")
            assert await ctx.holds.tick(NOW + 4) == []
    run(go())
    assert launcher_calls(ctx) == [] and (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", "Not sent")

def test_a_message_whose_chat_resolves_during_its_hold_is_not_sent(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
    run(go())
    assert len(ctx.holds.drop_for_target(CHAT, None, float(NOW + 1))) == 1  # as the engine's listener drops it
    assert run(ctx.holds.tick(NOW + 4)) == [] and launcher_calls(ctx) == []
    assert (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", "Not sent")

def test_a_message_hold_that_no_message_call_placed_takes_no_effect(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.holds.place(d, "message", CHAT, 0, float(NOW))  # off the loop, and with no message behind it
    assert [hold["op"] for hold in run(ctx.holds.tick(NOW))] == ["message"]
    assert launcher_calls(ctx) == [] and johns(ctx) == []

@pytest.mark.parametrize("change", ["no_executor", "chat_gone", "not_in_hold"])
def test_a_message_that_cannot_be_carried_when_its_hold_falls_due_is_sent_nothing(tmp_path, change):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            with txn(ctx.db):
                if change == "no_executor":  # a route that no executor of this build carries: the pane's
                    ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.route', 'pane')")
                elif change == "chat_gone":
                    ctx.db.execute("DELETE FROM items WHERE id = ?", (CHAT,))
                else:  # left its hold some other way: not the applier's to send
                    (stored,) = johns(ctx)
                    put_message(ctx.db, {**stored, "delivery": {**stored["delivery"], "state": "saved"}}, float(NOW),
                                f"turn:app:{d}:{MID}", False)
            assert [hold["op"] for hold in await ctx.holds.tick(NOW + 4)] == ["message"]
    run(go())
    assert launcher_calls(ctx) == []
    assert delivery(ctx)["state"] == ("saved" if change == "not_in_hold" else "refused")
    if change != "not_in_hold":
        assert (delivery(ctx)["line"], answers_row(ctx, d)["state"]) == ("Not sent", "refused")
    if change == "chat_gone":  # a chat the gateway can no longer tell is taken as Positron's (C1.6)
        assert events(ctx, "message")[-1]["withheld"] is True

def test_a_chat_done_for_now_takes_a_message_and_stays_done_until_the_reply(tmp_path):
    ctx, d = setup(tmp_path)
    # Amended for phase 2A (C3.4, the plan's decision 6): John's Done for now gives the chat its reason, which tells it
    # apart from a chat that a call made empty, and which his message brings into the stream as it goes `sending`.
    put_item(ctx.db, close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", NOW, ctx.cfg.tz), float(NOW),
             ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await message(c, d)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert delivery(ctx)["state"] == "saved" and get_item(ctx.db, CHAT)["state"] == "done_for_now"

# R2's outcomes (C8.4).

def test_a_saved_message_reads_saved_and_its_call_is_recorded_without_text(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    ((argv, stdin),) = launcher_calls(ctx)
    copy_dir = current(ctx.db, ctx.cfg).dir
    assert argv[argv.index("--code") + 1] == str(copy_dir / "director")  # the approved copy (S2130-05, C8.7)
    assert json.loads(stdin) == {"discussion_id": DISC, "body": TEXT, "event_id": f"app:{d}:{MID}"}
    assert delivery(ctx) == {"state": "saved", "wait": None, "line": "Saved", "hold_id": None, "due_at": None,
                             "saved_at": ts(NOW), "sent_at": None, "replied_at": None, "resend": False}
    assert [m["delivery"]["state"] for m in events(ctx, "message")] == ["in_hold", "sending", "saved"]
    assert answers_row(ctx, d)["state"] == "saved"
    # amended for the coordinator's ruling on Task 40c: each submit is recorded `calling` before it begins
    calling, record = records(ctx, "discussion-call")
    named = ("device_id", "message_id", "target", "discussion_id", "status", "reason")
    assert {name: calling[name] for name in named} == {
        "device_id": d, "message_id": MID, "target": CHAT, "discussion_id": DISC, "status": "calling", "reason": None}
    assert {name: record[name] for name in named} == {
        "device_id": d, "message_id": MID, "target": CHAT, "discussion_id": DISC, "status": "saved", "reason": None}
    assert TEXT not in json.dumps(records(ctx, "discussion-call") + records(ctx, "message"))
    assert all(TEXT not in record.getMessage() for record in caplog.records)

@pytest.mark.parametrize("reason", ["discussion_inactive", "unknown_discussion", "event_conflict", None])
def test_r2s_refusal_keeps_the_text_for_the_composer_and_reads_not_sent(tmp_path, reason):
    ctx, d = setup(tmp_path)
    ctx.run = fake_runner({"discussion-submit": saved_reply(d, status="refused", reason=reason)}, ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    (stored,) = johns(ctx)
    assert (stored["delivery"]["state"], stored["delivery"]["line"], stored["text"]) == ("refused", "Not sent", TEXT)
    assert len(launcher_calls(ctx)) == 1
    assert json.loads(answers_row(ctx, d)["receipt"])["code"] == (reason or "not_sent")
    # amended for the coordinator's ruling on Task 40c: each submit is recorded `calling` before it begins
    assert [(r["status"], r["reason"]) for r in records(ctx, "discussion-call")] == [("calling", None),
                                                                                    ("refused", reason)]

def test_a_duplicate_reads_saved(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = fake_runner({"discussion-submit": {**saved_reply(d, status="duplicate"), "state": "waiting"}}, ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert (delivery(ctx)["state"], delivery(ctx)["line"]) == ("saved", "Saved")

@pytest.mark.parametrize("result,reason", [
    (result_of({}, code=1), "exit"),
    (RunResult(None, None, 0, hashlib.sha256(b"").hexdigest(), True), "timeout"),
    (result_of({"status": "saved"}), "malformed"),  # names no event
    (result_of({"status": "saved", "reason": None, "event_id": f"app:7c1e2b9a40d3:{MID}"}), "malformed"),  # another's
    (result_of({"status": "stored", "reason": None, "event_id": None}), "malformed"),
    (result_of(["saved"]), "malformed"),
])
@pytest.mark.parametrize("found,state", [(True, "saved"), (False, "refused")])
def test_a_submit_that_tells_nothing_is_settled_by_the_turns_row_and_never_called_again(tmp_path, result, reason,
                                                                                         found, state):
    ctx, d = setup(tmp_path)
    looked = []
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        return result
    ctx.run = runner
    ctx.find_turn = lambda event: looked.append(event) or (turn(d) if found else None)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
            await ctx.holds.tick(NOW + 30)
    run(go())
    assert len(launcher_calls(ctx)) == 1 and looked == [f"app:{d}:{MID}"]
    assert delivery(ctx)["state"] == state
    assert delivery(ctx)["line"] == ("Saved" if found else "Not sent")
    # amended for the coordinator's ruling on Task 40c: each submit is recorded `calling` before it begins
    assert [(r["status"], r["reason"]) for r in records(ctx, "discussion-call")] == [("calling", None),
                                                                                    ("error", reason)]

def test_the_turns_row_is_read_from_the_discussion_store_beside_the_router_store(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = fake_runner({"discussion-submit": {}}, ctx.calls)  # no object of C8.4's shape
    store = discussion_store_of(ctx.cfg, tmp_path)
    store.parent.mkdir(parents=True)
    make_discussion_db(store, [{"id": DISC, "location": "local/ingest-worker-3", "identity": {"session": SID},
                                "context": "Which?", "state": "active", "created": NOW - 600.0}],
                       [{"event": f"app:{d}:{MID}", "discussion": DISC, "body": TEXT, "state": "received",
                         "created": NOW + 1.0}], r2=True)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert store.parent != data_dir(ctx.cfg) and delivery(ctx)["state"] == "saved"  # never the live conductor's

# A store that cannot be read after a submit that told nothing says neither saved nor refused. Amended for the
# coordinator's ruling on Task 33 (in 35c), which takes back the ruling on Task 14's drop: the message stays `sending`
# and its hold applied, since R2 may have saved the turn, and a row that R2 did insert takes the message over at the
# engine's next read of the store; no `Not sent` is told of a turn that may have been sent.

def busy_store(looked, cause="locked"):
    """A `find_turn` whose discussion store cannot be read, by `cause`, noting each event it is asked for."""
    def unreadable(event):
        looked.append(event)
        raise RouterUnavailable(cause)
    return unreadable

@pytest.mark.parametrize("cause", ["locked", "missing", "unreadable"])
def test_a_store_that_cannot_be_read_after_a_failed_submit_leaves_the_message_sending_and_its_hold_applied(
        tmp_path, caplog, cause):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = setup(tmp_path)
    ctx.run = fake_runner({"discussion-submit": {}}, ctx.calls)
    looked = []
    ctx.find_turn = busy_store(looked, cause)
    async def go():
        async with client_for(build_app(ctx)) as c:
            hold = await (await message(c, d)).json()
            await ctx.holds.tick(NOW + 4)
            await ctx.holds.tick(NOW + 30)
            assert await refusal(await undo(c, d, hold["hold_id"])) == (409, "hold_applied")  # it may have landed
            return hold
    hold = run(go())
    assert len(launcher_calls(ctx)) == 1 and looked == [f"app:{d}:{MID}"]  # never called again, nor read again
    assert (delivery(ctx)["state"], delivery(ctx)["line"]) == ("sending", "Sending")
    assert johns(ctx)[0]["text"] == TEXT
    assert [m["delivery"]["state"] for m in events(ctx, "message")] == ["in_hold", "sending"]
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == "sending"
    assert [(h["hold_id"], h["state"], h["reason"]) for h in events(ctx, "hold")] == [
        (hold["hold_id"], "held", None), (hold["hold_id"], "applied", None)]
    assert records(ctx, "hold-drop") == [] and records(ctx, "hold-uncertain") == []  # no drop, and no failure
    # amended for the coordinator's ruling on Task 40c: each submit is recorded `calling` before it begins
    assert [(r["status"], r["reason"]) for r in records(ctx, "discussion-call")] == [("calling", None),
                                                                                    ("error", "malformed")]
    assert get_item(ctx.db, CHAT)["state"] == "open"  # a chat is uncertain only for a turn held after its send (§7.6)
    logged = [json.loads(record.getMessage()) for record in caplog.records]
    assert {"event": "discussion.turn_unread", "chat": CHAT, "message": MID, "cause": cause}.items() <= next(
        entry for entry in logged if entry["event"] == "discussion.turn_unread").items()
    assert all(TEXT not in record.getMessage() for record in caplog.records)

def test_done_for_now_after_a_store_busy_submit_parks_the_chat_on_the_message_still_sending(tmp_path):
    # Amended for the coordinator's ruling on Task 33 (in 35c): the message stays `sending`, a turn of John's left
    # unfinished (UX-9), so Done for now parks the chat on it, as on any turn whose reply is still to come
    ctx, d = setup(tmp_path)
    ctx.run = fake_runner({"discussion-submit": {}}, ctx.calls)
    ctx.find_turn = busy_store([])
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d, hold_ms=1000)
            await done(c, d, hold_ms=2000)
            await ctx.holds.tick(NOW + 4)  # the message's hold falls due first, and its applier ends before Done's
    run(go())
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["chat"]["parked"]) == ("done_for_now", True)
    assert delivery(ctx)["state"] == "sending"

def test_a_message_the_engine_settled_while_the_submit_ran_keeps_its_hold_when_the_store_is_busy(tmp_path):
    # the engine read the turn's row meanwhile, so R2 saved the turn: the hold took effect, and nothing drops it
    ctx, d = setup(tmp_path)
    key = f"turn:app:{d}:{MID}"
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        (stored,) = johns(ctx)
        put_message(ctx.db, {**stored, "delivery": {**stored["delivery"], "state": "sent", "line": "Sent 14:20:11"}},
                    float(NOW), key, False)
        return result_of({}, code=1)
    ctx.run = runner
    ctx.find_turn = busy_store([])
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert (delivery(ctx)["state"], delivery(ctx)["line"]) == ("sent", "Sent 14:20:11")
    assert ctx.db.execute("SELECT state FROM holds").fetchone()["state"] == "applied"
    assert records(ctx, "hold-drop") == [] and records(ctx, "hold-uncertain") == []

def test_a_message_whose_path_was_paused_after_its_acceptance_calls_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            ctx.switches.pause_path("discussion", "router_drift", NOW)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert launcher_calls(ctx) == [] and (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", PAUSED_LINE)
    assert json.loads(answers_row(ctx, d)["receipt"])["code"] == "router_drift"

@pytest.mark.parametrize("change", ["no_copy", "files"])
def test_a_copy_gone_or_changed_after_acceptance_refuses_router_drift_with_nothing_called(tmp_path, change):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            if change == "no_copy":
                with txn(ctx.db):
                    ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
            else:
                ctx.copy.check_files = lambda now: False
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert launcher_calls(ctx) == [] and (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", PAUSED_LINE)

def test_the_submit_runs_under_the_sessions_lock_with_r2s_timeout(tmp_path):
    ctx, d = setup(tmp_path)
    seen = []
    async def runner(argv, *, stdin=None, timeout, env=None):
        seen.append((ctx.locks.lock(SID).locked(), timeout, argv[-1]))
        return result_of(saved_reply(d))
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert seen == [(True, 25.0, "discussion-submit")] and not ctx.locks.lock(SID).locked()

def test_the_turns_of_one_session_are_submitted_one_at_a_time_in_the_order_they_fell_due(tmp_path):
    ctx, d = setup(tmp_path)
    order, gate = [], asyncio.Event()
    async def runner(argv, *, stdin=None, timeout, env=None):
        mid = json.loads(stdin)["event_id"].rsplit(":", 1)[1]
        order.append(("begin", mid))
        if mid == MID:
            await gate.wait()
        order.append(("end", mid))
        return result_of(saved_reply(d, mid=mid))
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d, hold_ms=1000)
            await message(c, d, "Keep it greppable.", mid=OTHER_MID, hold_ms=2000)
            first = asyncio.ensure_future(ctx.holds.tick(NOW + 1))
            await until(lambda: order == [("begin", MID)])
            second = asyncio.ensure_future(ctx.holds.tick(NOW + 2))  # another look of the loop's, which waits its turn
            await until(lambda: sorted(m["delivery"]["state"] for m in johns(ctx)) == ["sending", "sending"])
            await asyncio.sleep(0.01)
            assert order == [("begin", MID)]  # the second is sending, but waits at the session's lock
            gate.set()
            await asyncio.gather(first, second)
    run(go())
    assert order == [("begin", MID), ("end", MID), ("begin", OTHER_MID), ("end", OTHER_MID)]
    assert [m["delivery"]["state"] for m in johns(ctx)] == ["saved", "saved"]

def test_a_message_the_engine_settled_while_the_submit_ran_keeps_what_the_engine_gave_it(tmp_path):
    ctx, d = setup(tmp_path)
    key = f"turn:app:{d}:{MID}"
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        (stored,) = johns(ctx)  # the engine's read of the turn, sent already, while R2's reply was on its way
        put_message(ctx.db, {**stored, "delivery": {**stored["delivery"], "state": "sent", "line": "Sent 14:20:11"}},
                    float(NOW), key, False)
        return result_of(saved_reply(d))
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert (delivery(ctx)["state"], delivery(ctx)["line"]) == ("sent", "Sent 14:20:11")

@pytest.mark.parametrize("switched,state,line,called", [(False, "saved", "Saved", 1), (True, "refused", "Not sent", 0)])
def test_submit_turn_returns_the_delivery_it_wrote(tmp_path, switched, state, line, called):
    # the hold manager drops a hold that falls due under the kill switch; one it set going first meets it at the call
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
    run(go())
    (stored,) = johns(ctx)
    sending = put_message(ctx.db, {**stored, "delivery": {**stored["delivery"], "state": "sending"}}, float(NOW),
                          f"turn:app:{d}:{MID}", False)
    if switched:
        ctx.cfg.kill_switch_path.write_text("")
    got = run(submit_turn(ctx, get_item(ctx.db, CHAT), sending))
    assert got == delivery(ctx) and (got["state"], got["line"]) == (state, line)
    assert len(launcher_calls(ctx)) == called

def test_a_message_gone_while_its_submit_ran_is_made_again_nowhere(tmp_path):
    ctx, d = setup(tmp_path)
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM messages")
        return result_of(saved_reply(d))
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert johns(ctx) == [] and answers_row(ctx, d)["state"] == "saved"

# The engine takes the message over by its turn's source key (Task 25): one copy, and the remote line (§7.4 step 7).

def remote_session():
    return Session(id=SID, title="ingest-worker-3", host="andoria-08", remote="andoria-08", tool="claude",
                   status="waiting", substate=None, substate_detail=None, group="my-sessions", conductor_name=None,
                   claude_session_id=None, codex_session_id=None, tmux_session=None, transcript_path=None,
                   last_activity_at=None, viewer_activity=(), parent_session_id=None)

def discussion():
    return Discussion(id=DISC, location="andoria-08/ingest-worker-3", identity={"session": SID},
                      context="Which constraints matter to you for the archive format?", state="active", thread=None,
                      created=NOW - 600.0, request="r1")

def test_the_engine_takes_the_message_over_by_its_turn_and_makes_no_second_copy(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    fake = FakeSources(now=float(NOW + 6), router_rows=[], stewards={}, sessions={SID: remote_session()},
                       discussions=([discussion()], [turn(d, "waiting", sent_at=NOW + 5.0)]))
    engine = Engine(ctx, fake)
    run(engine.tick())
    (john,) = johns(ctx)
    assert (john["message_id"], john["text"], john["delivery"]["state"], john["delivery"]["line"]) == (
        MID, TEXT, "sent", "Sent 14:20:15 · outcome may be unconfirmed")  # remote_delivery_proven is false
    fake.discussion_rows = ([discussion()], [turn(d, "done", sent_at=NOW + 5.0, result="Done: day segments in JSONL.")])
    run(engine.tick())
    page, _ = get_messages(ctx.db, CHAT, None, 10)
    assert [(m["from"], m["text"]) for m in page] == [
        ("agent", "Done: day segments in JSONL."), ("john", TEXT),
        ("agent", "Which constraints matter to you for the archive format?")]  # by `at`, newest first
    assert page[1]["delivery"]["state"] == "replied" and page[1]["message_id"] == MID

def test_a_turn_that_r2_saved_after_all_takes_the_message_still_sending_over_at_the_engines_next_read(tmp_path):
    # the gateway could not tell after a busy store: a row that R2 did insert settles the message, its hold applied
    # (amended for the coordinator's ruling on Task 33, in 35c)
    ctx, d = setup(tmp_path)
    ctx.run = fake_runner({"discussion-submit": {}}, ctx.calls)
    ctx.find_turn = busy_store([])
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert delivery(ctx)["state"] == "sending"
    fake = FakeSources(now=float(NOW + 6), router_rows=[], stewards={}, sessions={SID: remote_session()},
                       discussions=([discussion()], [turn(d, "waiting", sent_at=NOW + 5.0)]))
    run(Engine(ctx, fake).tick())
    (john,) = johns(ctx)  # one copy, under the turn's source key
    assert (john["message_id"], john["text"], john["delivery"]["state"], john["delivery"]["line"]) == (
        MID, TEXT, "sent", "Sent 14:20:15 · outcome may be unconfirmed")
    assert ctx.db.execute("SELECT state FROM holds").fetchone()["state"] == "applied"

# A Positron chat (C1.6).

def test_a_positron_chats_message_is_stored_whole_and_announced_withheld(tmp_path):
    ctx, d = setup(tmp_path)
    rewrite(ctx, CHAT, positron=True)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
            r = await signed(c, "GET", f"/v1/chats/{CHAT}/messages", keyid=d + ".sig", scalar=1, created=NOW)
            return await r.json()
    page = run(go())
    assert [m["text"] for m in page["messages"]] == [TEXT] and johns(ctx)[0]["text"] == TEXT
    announced = events(ctx, "message")
    assert len(announced) == 3 and all(m["withheld"] and m["text"] is None and m["ask"] is None for m in announced)

# Send again (C3.4, CC-20) of a discussion's message: a new turn of the same discussion, by R2 (John's decision of
# 2026-11-14), under a first send's checks. This context has no catalog, which a discussion's Send again never reads.

def held_unsent(ctx, d, resend=True):
    (stored,) = johns(ctx)
    put_message(ctx.db, {**stored, "delivery": {**stored["delivery"], "state": "held_unsent", "resend": resend,
                                                "line": "Held: nothing sent"}},
                float(NOW), f"turn:app:{d}:{MID}", False)

def resend(c, d, payload, mid=MID, chat_id=CHAT):
    return post(c, d, f"/v1/chats/{chat_id}/messages/{mid}/resend", payload)

@pytest.mark.parametrize("offered,mid,chat_id,payload,status,code", [
    ("no_r2", MID, CHAT, {"resend_id": OTHER_MID, "hold_ms": 3000}, 422, "needs_pane"),
    (False, MID, CHAT, {"resend_id": OTHER_MID, "hold_ms": 3000}, 409, "resend_unavailable"),
    (True, OTHER_MID, CHAT, {"resend_id": OTHER_MID, "hold_ms": 3000}, 409, "resend_unavailable"),
    (True, MID, "chat:0a1b2c3d-1794000000", {"resend_id": OTHER_MID, "hold_ms": 3000}, 404, "not_found"),
    (True, MID, CHAT, {"resend_id": OTHER_MID.upper(), "hold_ms": 3000}, 400, "malformed"),
    (True, MID, CHAT, {"resend_id": OTHER_MID, "hold_ms": -1}, 422, "invalid_hold"),
])
def test_send_again_needs_the_pane_while_the_copy_lacks_r2_and_is_unavailable_unless_offered(tmp_path, offered, mid,
                                                                                             chat_id, payload, status,
                                                                                             code):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
            held_unsent(ctx, d, resend=bool(offered))
            if offered == "no_r2":                                # offered, and the approved copy has R2 no longer
                set_capabilities(ctx, copycaps.Capabilities(r1=True))
            return await refusal(await resend(c, d, payload, mid=mid, chat_id=chat_id))
    assert run(go()) == (status, code)
    assert len(launcher_calls(ctx)) == 1 and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 1
    (record,) = records(ctx, "resend")
    assert (record["verdict"], record["code"], record["resend_of"], record["device_id"]) == ("refused", code, mid, d)
    assert record["message_id"] == (OTHER_MID if code != "malformed" else None) and all(record[n] for n in SIG_KEYS)

def test_send_again_of_a_discussions_message_is_submitted_to_its_discussion_under_its_own_event(tmp_path):
    ctx, d = setup(tmp_path)
    async def r2(argv, *, stdin=None, timeout, env=None):        # R2, saving each turn under the event it is given
        ctx.calls.append((list(argv), stdin))
        return result_of({**saved_reply(d), "event_id": json.loads(stdin)["event_id"]})
    ctx.run = r2
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
            held_unsent(ctx, d)
            r = await resend(c, d, {"resend_id": OTHER_MID, "hold_ms": 3000})
            assert r.status == 202 and (await r.json())["message_id"] == OTHER_MID
            assert len(launcher_calls(ctx)) == 1                  # held first, as a first send is
            await ctx.holds.tick(NOW + 8)
    run(go())
    first, again = [json.loads(stdin) for _, stdin in launcher_calls(ctx)]
    assert again == {"discussion_id": DISC, "body": TEXT, "event_id": f"app:{d}:{OTHER_MID}"} and first["body"] == TEXT
    original, new = sorted(johns(ctx), key=lambda m: m["message_id"] != MID)
    assert (original["delivery"]["resend"], new["message_id"], new["binding"], new["delivery"]["state"]) == (
        False, OTHER_MID, DISC, "saved")
    assert (answers_row(ctx, d, OTHER_MID)["op"], answers_row(ctx, d, OTHER_MID)["state"]) == ("resend", "saved")
    assert ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0     # nothing by the direct route

def test_send_again_meets_the_kill_switch_first(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
            held_unsent(ctx, d)
            ctx.cfg.kill_switch_path.write_text("")
            return await refusal(await resend(c, d, {"resend_id": OTHER_MID, "hold_ms": 3000}))
    assert run(go()) == (503, "writes_disabled")

# Done for now (C3.4, §7.3, UX-9).

def test_done_holds_the_chat_out_of_the_stream_and_then_closes_it_unparked(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await done(c, d)
            body = await r.json()
            assert r.status == 202 and list(body) == HOLD_KEYS
            assert (body["op"], body["target"], body["answer_id"], body["message_id"]) == ("done", CHAT, None, None)
            held = get_item(ctx.db, CHAT)
            assert (held["state"], held["stream"], held["reason"]) == ("held", None, None)
            await ctx.holds.tick(NOW + 4)
    run(go())
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["stream"], item["chat"]["parked"]) == ("done_for_now", None, False)
    assert (item["reason"]["code"], item["reason"]["text"]) == ("done_for_now", "Done for now 14:20")
    assert launcher_calls(ctx) == []  # nothing is typed into the session (§7.3)
    (record,) = records(ctx, "done")
    assert (record["device_id"], record["target"], record["verdict"]) == (d, CHAT, "accepted")
    assert all(record[name] for name in SIG_KEYS)

@pytest.mark.parametrize("submitted,parked", [("saved", True), ("refused", False), ("in_hold", True)])
def test_done_with_a_turn_of_johns_unfinished_parks_the_chat(tmp_path, submitted, parked):
    ctx, d = setup(tmp_path)
    if submitted == "refused":
        ctx.run = fake_runner({"discussion-submit": saved_reply(d, status="refused", reason="discussion_inactive")},
                              ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d, hold_ms=1000 if submitted != "in_hold" else 9000)
            await done(c, d, hold_ms=2000)
            await ctx.holds.tick(NOW + 4)
    run(go())
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["chat"]["parked"], delivery(ctx)["state"]) == ("done_for_now", parked, submitted)

def test_a_parked_chat_comes_back_unread_with_its_turns_reply(tmp_path):
    ctx, d = setup(tmp_path)
    fake = FakeSources(now=float(NOW), router_rows=[], stewards={}, sessions={SID: remote_session()},
                       discussions=([discussion()], []))
    engine = Engine(ctx, fake)
    run(engine.tick())  # the chat's opening question, which the engine registered before John wrote
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d, hold_ms=1000)
            await done(c, d, hold_ms=2000)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert get_item(ctx.db, CHAT)["chat"]["parked"] is True
    fake.now, fake.discussion_rows = float(NOW + 6), ([discussion()], [turn(d, "waiting", sent_at=NOW + 5.0)])
    run(engine.tick())  # John's turn sent: no agent message yet, so the chat stays parked
    assert (get_item(ctx.db, CHAT)["state"], get_item(ctx.db, CHAT)["chat"]["parked"]) == ("done_for_now", True)
    fake.discussion_rows = ([discussion()], [turn(d, "done", sent_at=NOW + 5.0, result="Done. Shall I go on?")])
    run(engine.tick())
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["stream"], item["chat"]["parked"]) == ("open", "rest", False)

def test_an_undone_done_puts_the_chat_back_and_a_restart_too(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            hold = await (await done(c, d)).json()
            assert (await undo(c, d, hold["hold_id"])).status == 200
            assert await ctx.holds.tick(NOW + 4) == []
            assert (get_item(ctx.db, CHAT)["state"], get_item(ctx.db, CHAT)["stream"]) == ("open", "rest")
            await done(c, d)
    run(go())
    assert ctx.holds.drop_pending_at_start(NOW + 5) == 1
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("open", "rest", "Not sent: gateway restarted")

@pytest.mark.parametrize("chat_id,state,status,code", [
    ("chat:0a1b2c3d-1794000000", None, 404, "not_found"),
    (CHAT, "held", 409, "already_answered"),
    (CHAT, "done_for_now", 409, "already_answered"),  # out of the stream already
])
def test_done_needs_a_chat_in_the_stream_that_no_hold_holds(tmp_path, chat_id, state, status, code):
    ctx, d = setup(tmp_path)
    if state is not None:
        rewrite(ctx, CHAT, state=state, stream=None)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await refusal(await done(c, d, chat_id=chat_id))
    assert run(go()) == (status, code)
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
    (record,) = records(ctx, "done")
    assert (record["verdict"], record["code"], record["target"]) == ("refused", code, chat_id)

def test_done_types_nothing_so_it_takes_no_path_and_no_token_but_meets_the_kill_switch(tmp_path):
    ctx, d = setup(tmp_path)
    other, stored = "chat:0a1b2c3d-1794000000", get_item(ctx.db, CHAT)
    put_item(ctx.db, {**stored, "id": other, "seq": 0, "rev": 0, "display_digest": "", "tag": "",
                      "asker": {**stored["asker"], "session_id": "0a1b2c3d-1794000000"},
                      "chat": {**stored["chat"], "session_id": "0a1b2c3d-1794000000"}}, float(NOW), ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.switches.pause_path("discussion", "router_drift", NOW)
            assert (await done(c, d)).status == 202
            ctx.switches.resume_path("discussion")
            for _ in range(5):
                assert (await message(c, d, mid=ids.new_uuid(), chat_id=other)).status == 202
            ctx.cfg.kill_switch_path.write_text("")
            assert await refusal(await done(c, d, chat_id=other)) == (503, "writes_disabled")
    run(go())

def test_an_uncertain_chat_is_done_and_an_undo_leaves_it_uncertain(tmp_path):
    ctx, d = setup(tmp_path)
    rewrite(ctx, CHAT, state="uncertain")
    async def go():
        async with client_for(build_app(ctx)) as c:
            hold = await (await done(c, d)).json()
            assert get_item(ctx.db, CHAT)["state"] == "uncertain"  # its Check stays while the hold is pending
            await undo(c, d, hold["hold_id"])
            assert get_item(ctx.db, CHAT)["state"] == "uncertain"
            await done(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert get_item(ctx.db, CHAT)["state"] == "done_for_now"


# The coordinator's ruling on Task 31 (applied in Task 35c): a message's refusal for its length names its own limit.

def test_a_message_too_long_is_refused_naming_its_limit_of_4000(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await message(c, d, text="é" * 4001)
            return r.status, (await r.json())["error"]
    status, error = run(go())
    assert (status, error["code"], error["reason"], error["args"]) == (
        422, "text_too_long", "Too long: at most 4000 characters.", {"n": 4000})

# The coordinator's ruling on Tasks 30c and 31 (applied in Task 35c): a message that its applier sends nothing, its chat
# no longer stored when its hold falls due, has its hold dropped `not_sent`, and the hold's `on_drop` settles it.

def test_a_message_whose_chat_is_gone_when_its_hold_falls_due_is_dropped_not_sent(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            ctx.db.execute("DELETE FROM items WHERE id = ?", (CHAT,))
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert launcher_calls(ctx) == [] and (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", "Not sent")
    assert [(h["state"], (h["reason"] or {}).get("code")) for h in events(ctx, "hold")] == [
        ("held", None), ("applied", None), ("dropped", "not_sent")]
    assert json.loads(answers_row(ctx, d)["receipt"])["code"] == "not_sent"

# The coordinator's rulings on Task 33 (applied in Task 35c): a Done refused because a Done for now is pending names
# the device's own hold, never the pane; and a chat done for now and parked on a turn of John's is unparked when that
# turn settles with no reply to come.

def test_a_done_or_a_message_refused_while_a_done_is_pending_names_the_devices_own_hold(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await done(c, d, hold_ms=5000)).status == 202
            first = await done(c, d)
            second = await message(c, d)
            return (first.status, await first.json()), (second.status, await second.json())
    (status, got), (message_status, message_got) = run(go())
    assert (status, got["error"]["code"], got["error"]["reason"]) == (
        409, "already_answered", "Already answered on iPhone.")
    assert got["winner"] == {"by": "app", "device_id": d, "via": None, "choice": None, "at": ts(NOW)}
    assert (message_status, message_got["winner"]["by"], message_got["winner"]["device_id"]) == (409, "app", d)

@pytest.mark.parametrize("end", ["refused", "undo"])
def test_a_turn_that_ends_with_no_reply_to_come_unparks_the_chat_done_for_now(tmp_path, end):
    ctx, d = setup(tmp_path)
    ctx.run = fake_runner({"discussion-submit": saved_reply(d, status="refused", reason="discussion_inactive")},
                          ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            hold = await (await message(c, d, hold_ms=5000)).json()
            await done(c, d, hold_ms=1000)
            await ctx.holds.tick(NOW + 2)  # Done for now first, its message still in its hold
            assert get_item(ctx.db, CHAT)["chat"]["parked"] is True
            if end == "undo":
                assert (await undo(c, d, hold["hold_id"])).status == 200
            else:
                await ctx.holds.tick(NOW + 6)
    run(go())
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["chat"]["parked"], delivery(ctx)["state"]) == (
        "done_for_now", False, "cancelled" if end == "undo" else "refused")


# The coordinator's ruling on Task 40c: a submit writes its `calling` record before it begins, and one whose record
# cannot be written is not made, the message refused Not sent with its text kept for the composer.

import sqlite3
from agent_inbox.executors import discussion as discussion_module

def test_a_submit_whose_calling_record_cannot_be_written_is_not_made_and_reads_not_sent(tmp_path, monkeypatch,
                                                                                       caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = setup(tmp_path)
    real = discussion_module.append_audit
    def broken(db, body, now):
        if body.get("status") == "calling":
            raise sqlite3.OperationalError("database is locked")
        return real(db, body, now)
    monkeypatch.setattr(discussion_module, "append_audit", broken)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    (stored,) = johns(ctx)
    assert (stored["delivery"]["state"], stored["delivery"]["line"], stored["text"]) == ("refused", "Not sent", TEXT)
    assert (launcher_calls(ctx), records(ctx, "discussion-call")) == ([], [])  # nothing submitted, nothing recorded
    logged = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [(e["chat"], e["message"], e["error"]) for e in logged if e["event"] == "discussion.calling_unrecorded"] == [
        (CHAT, MID, "operationalerror")]


# M21, M28 and M43 of the whole-branch review (the coordinator's ruling): a message whose submit told nothing while the
# discussion store could not be read is no longer left `sending` until the next start. The engine's tick settles each
# discussion message `sending` that no executor of this process holds, once R2's bound has passed since its call's
# `calling` record, as the start settles one; a message that its executor still carries is left to it.

@pytest.mark.parametrize("saved", [False, True])
def test_a_submit_that_told_nothing_on_a_busy_store_is_settled_by_the_engines_tick_once_the_store_reads(tmp_path,
                                                                                                      saved):
    ctx, d = setup(tmp_path)
    ctx.run = fake_runner({"discussion-submit": {}}, ctx.calls)  # no object of C8.4's shape: it told nothing
    store, looked = {"busy": True}, []
    def find(event):
        looked.append(event)
        if store["busy"]:
            raise RouterUnavailable("locked")
        return turn(d) if saved else None
    ctx.find_turn = find
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert (delivery(ctx)["state"], len(looked)) == ("sending", 1)  # the executor's own look, at a busy store
    engine = Engine(ctx, FakeSources(now=float(NOW), router_rows=[], stewards={}, discussions=([], [])))
    ctx.clock.advance(10)
    run(engine.tick())
    assert (delivery(ctx)["state"], len(looked)) == ("sending", 1)  # within R2's bound: no look
    ctx.clock.advance(discussion_module.CUT_OFF_BOUND_S)
    run(engine.tick())
    assert (delivery(ctx)["state"], len(looked)) == ("sending", 2)  # the store still busy: it says neither
    store["busy"] = False
    run(engine.tick())
    assert (delivery(ctx)["state"], delivery(ctx)["line"]) == (("saved", "Saved") if saved else ("refused", "Not sent"))
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == ("saved" if saved else "refused")
    assert [(r["status"], r["reason"]) for r in records(ctx, "discussion-call")] == [("calling", None),
                                                                                    ("error", "malformed")]
    assert len(launcher_calls(ctx)) == 1 and ctx.db.execute("SELECT state FROM holds").fetchone()["state"] == "applied"
    run(engine.tick())
    assert len(looked) == 3  # settled: never looked for again

def test_the_engines_tick_leaves_a_message_its_executor_still_carries_and_settles_one_no_call_began(tmp_path):
    ctx, d = setup(tmp_path)
    looked = []
    ctx.find_turn = lambda event: looked.append(event)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await message(c, d, "Keep it greppable.", mid=OTHER_MID)
        stored = {m["message_id"]: m for m in johns(ctx)}
        sending = put_message(ctx.db, {**stored[MID], "delivery": {**stored[MID]["delivery"], "state": "sending"}},
                              float(NOW), f"turn:app:{d}:{MID}", False)
        put_message(ctx.db, {**stored[OTHER_MID], "delivery": {**stored[OTHER_MID]["delivery"], "state": "sending"}},
                    float(NOW), f"turn:app:{d}:{OTHER_MID}", False)  # its applier was cut off: no executor, no call
        engine = Engine(ctx, FakeSources(now=float(NOW), router_rows=[], stewards={}, discussions=([], [])))
        async with ctx.locks.lock(SID):  # another write holds the session: MID's executor waits for its lock
            carried = asyncio.ensure_future(submit_turn(ctx, get_item(ctx.db, CHAT), sending))
            await asyncio.sleep(0.01)
            ctx.clock.advance(3600)
            await engine.tick()
            states = {m["message_id"]: m["delivery"]["state"] for m in johns(ctx)}
            assert states == {MID: "sending", OTHER_MID: "refused"}  # the one carried left to its executor
        return await carried
    got = run(go())
    assert (got["state"], len(launcher_calls(ctx)), looked) == ("saved", 1, [])


# F1's runtime diagnostics (the residual round's ruling on the final fix wave's re-review of slice D): a copy approved
# before R2 landed has no `direct_threads.submit_main`, and the launcher's `discussion-submit` ends with its own exit,
# COPY_LACKS_R2, having run nothing of the copy's; the executor logs it as `discussion.copy_lacks_r2` and refuses the
# message Not sent at once, without reading the discussion store for a turn that nothing inserted.

def test_a_message_that_a_copy_without_r2_could_not_submit_is_not_sent_and_no_row_is_read(tmp_path, caplog):
    from agent_inbox.executors.discussion import COPY_LACKS_R2
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = setup(tmp_path)
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        return RunResult(COPY_LACKS_R2, None, 0, hashlib.sha256(b"").hexdigest(), False)
    ctx.run = runner
    def unread(event):
        raise AssertionError("no turn is looked for after a submit that a copy without R2 could not make")
    ctx.find_turn = unread
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    (stored,) = johns(ctx)
    assert (stored["delivery"]["state"], stored["delivery"]["line"], stored["text"]) == ("refused", "Not sent", TEXT)
    assert len(launcher_calls(ctx)) == 1
    assert [(r["status"], r["reason"]) for r in records(ctx, "discussion-call")] == [("calling", None),
                                                                                    ("error", "copy_lacks_r2")]
    assert [e["message"] for e in (json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox")
            if e["event"] == "discussion.copy_lacks_r2"] == [MID]
