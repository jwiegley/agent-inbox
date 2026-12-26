# gateway/tests/test_discussion_chat.py
import json
import pytest
from agent_inbox.api.app import build_app
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, get_item, get_messages
from tests.helpers import run, client_for, signed, make_ctx, enrol, records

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

@pytest.mark.parametrize("text,kw,code", [(" ", {}, "empty_text"), ("é" * 4001, {}, "text_too_long"),
                                          ("/compact", {}, "confirm_command")])
def test_refusals(tmp_path, text, kw, code):
    ctx = make_ctx(tmp_path); chat(ctx); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await send(c, d, text, **kw)).json())["error"]["code"] == code
    run(go())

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
# (undo, a drop, a restart, the switches at apply time); the engine's taking over of the message by its
# turn's source key, the remote line among it; a Positron chat; Send again; and Done for now with its park. The chat is
# one that a discussion binds, and every message goes by the direct route (CC-271).


import dataclasses

from agent_inbox import ids
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.lifecycle import close
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.store import events_after, put_message, txn
from tests.fakes import FakeSources
from tests import test_session_chats as session_chats
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)
from tests.test_session_chats import agent_deck_sends

SID = "c3d4e5f6-1794010000"
MID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
OTHER_MID = "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"
TEXT = "Append speed most, size least."
HOLD_KEYS = ["hold_id", "due_at", "op", "target", "answer_id", "message_id", "replayed"]  # C3.1's 202, in its order
DELIVERY_KEYS = ["state", "wait", "line", "hold_id", "due_at", "saved_at", "sent_at", "replied_at", "resend"]  # C2.2
SIG_KEYS = ("keyid", "signature", "signature_input", "content_digest")

def setup(tmp_path, **kw):
    """`tests.test_session_chats`' context, whose catalog lists the session and whose agent-deck takes each send, with
    the chat already in the store, bound to its discussion."""
    ctx, d = session_chats.setup(tmp_path); chat(ctx, **kw)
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

def sends(ctx):
    """agent-deck's sends, each `(argv, stdin)`: nothing is submitted to the director."""
    return agent_deck_sends(ctx)

def answers_row(ctx, d, mid=MID):
    return ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?", (d, mid)).fetchone()

def rewrite(ctx, item_id, **changes):
    return put_item(ctx.db, {**get_item(ctx.db, item_id), **changes}, float(NOW), ctx.tag_key)

def turn(d, state="received", mid=MID, **changes):
    fields = {"event": f"app:{d}:{mid}", "discussion": DISC, "body": TEXT, "state": state, "created": NOW + 1.0,
              "result": None, "wait": None, "wait_at": None, "sent_at": None, "hold": None, "request": None}
    return Turn(**{**fields, **changes})

def as_a_turn(ctx, d):
    """John's message, in its hold, made a turn of the discussion's, `saved` with the director, as the store may still
    keep one of his from before CC-271: its hold then sends nothing."""
    (stored,) = johns(ctx)
    put_message(ctx.db, {**stored, "binding": DISC, "delivery": {**stored["delivery"], "state": "saved", "line": "Saved"}},
                float(NOW), f"turn:app:{d}:{MID}", False)

def refuse_at_the_call(ctx):
    """The kill switch, set while the next send reads its session, so that nothing is typed: `Not sent`."""
    inner = ctx.run
    async def switched(argv, **kw):
        if "output" in argv:
            ctx.cfg.kill_switch_path.write_text("")
        return await inner(argv, **kw)
    ctx.run = switched

def events(ctx, kind):
    return [event["data"] for event in events_after(ctx.db, 0, 500) if event["type"] == kind]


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
            stored["binding"], stored["at"], stored["withheld"]) == (MID, "app", d, TEXT, "plain", None, ts(NOW), False)
    assert list(stored["delivery"]) == DELIVERY_KEYS
    assert stored["delivery"] == {"state": "in_hold", "wait": None, "line": None, "hold_id": body["hold_id"],
                                  "due_at": body["due_at"], "saved_at": None, "sent_at": None, "replied_at": None,
                                  "resend": False}
    key = ctx.db.execute("SELECT source_key FROM messages WHERE message_id = ?", (MID,)).fetchone()["source_key"]
    assert key == f"turn:app:{d}:{MID}"  # the key that the chat shaper gives a turn of that event (Task 22)
    assert events(ctx, "message")[-1]["delivery"]["state"] == "in_hold"
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["stream"]) == ("open", "rest")  # replying leaves the chat where it is (§7.3)
    assert sends(ctx) == []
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

def test_the_kill_switch_comes_before_the_chat_and_no_path_of_the_copys_is_asked_for(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.copy.check_files = lambda now: False
    ctx.switches.pause_path("discussion", "router_drift", NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            ctx.cfg.kill_switch_path.write_text("")
            assert await refusal(await message(c, d, mid=OTHER_MID, chat_id="chat:0a1b2c3d-1794000001")) == (
                503, "writes_disabled")
            ctx.cfg.kill_switch_path.unlink()
            assert (await message(c, d)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    (john,) = johns(ctx)
    assert john["binding"] is None and john["delivery"]["state"] == "sent" and len(sends(ctx)) == 1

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

@pytest.mark.parametrize("route,code", [("pane", "needs_pane"), ("discussion", None)])
def test_only_a_pane_chat_takes_no_text(tmp_path, route, code):
    # a discussion's route with no discussion bound any more is typed into its session as any other
    ctx, d = setup(tmp_path)
    rewrite(ctx, CHAT, chat={**get_item(ctx.db, CHAT)["chat"], "route": route, "binding": None})
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await message(c, d)
            return r.status if code is None else await refusal(r)
    assert run(go()) == (202 if code is None else (422, code))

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
    assert sends(ctx) == [] and answers_row(ctx, d)["state"] == "cancelled"
    assert get_item(ctx.db, CHAT)["state"] == "open"

def test_a_restart_inside_the_hold_drops_the_message_not_sent_and_submits_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
    run(go())
    assert ctx.holds.drop_pending_at_start(NOW + 1) == 1
    assert run(ctx.holds.tick(NOW + 4)) == [] and sends(ctx) == []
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
    assert sends(ctx) == [] and (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", "Not sent")

def test_a_message_whose_chat_resolves_during_its_hold_is_not_sent(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
    run(go())
    assert len(ctx.holds.drop_for_target(CHAT, None, float(NOW + 1))) == 1  # as the engine's listener drops it
    assert run(ctx.holds.tick(NOW + 4)) == [] and sends(ctx) == []
    assert (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", "Not sent")

def test_a_message_hold_that_no_message_call_placed_takes_no_effect(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.holds.place(d, "message", CHAT, 0, float(NOW))  # off the loop, and with no message behind it
    assert [hold["op"] for hold in run(ctx.holds.tick(NOW))] == ["message"]
    assert sends(ctx) == [] and johns(ctx) == []

@pytest.mark.parametrize("change", ["chat_gone", "not_in_hold"])
def test_a_message_that_cannot_be_carried_when_its_hold_falls_due_is_sent_nothing(tmp_path, change):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            with txn(ctx.db):
                if change == "chat_gone":
                    ctx.db.execute("DELETE FROM items WHERE id = ?", (CHAT,))
                else:  # left its hold some other way: not the applier's to send
                    (stored,) = johns(ctx)
                    put_message(ctx.db, {**stored, "delivery": {**stored["delivery"], "state": "saved"}}, float(NOW),
                                f"turn:app:{d}:{MID}", False)
            assert [hold["op"] for hold in await ctx.holds.tick(NOW + 4)] == ["message"]
    run(go())
    assert sends(ctx) == []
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
    assert delivery(ctx)["state"] == "sent" and get_item(ctx.db, CHAT)["state"] == "done_for_now"

# The engine takes the message over by its turn's source key (Task 25): one copy, and the remote line (§7.4 step 7).

def remote_session():
    return Session(id=SID, title="ingest-worker-3", host="andoria-08", remote="andoria-08", tool="claude",
                   status="waiting", substate=None, substate_detail=None, group="my-sessions", conductor_name=None,
                   claude_session_id=None, codex_session_id=None, tmux_session=None, transcript_path=None,
                   last_activity_at=None, viewer_activity=())

def discussion(host="andoria-08"):
    return Discussion(id=DISC, location=f"{host}/ingest-worker-3", identity={"session": SID},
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

# A Positron chat (C1.6).

def test_a_positron_chats_message_is_stored_whole_and_announced_withheld(tmp_path):
    ctx, d = setup(tmp_path)
    session = dataclasses.replace(ctx.catalog.session(SID), group="Positron")   # the chat follows its session's group
    ctx.catalog.session = lambda session_id: session if session_id == SID else None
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

# Send again (C3.4, CC-20), under a first send's checks, of a turn that the discussion held before its send too.

def held_unsent(ctx, d, resend=True, binding=None):
    (stored,) = johns(ctx)
    put_message(ctx.db, {**stored, "binding": binding, "delivery": {
        **stored["delivery"], "state": "held_unsent", "resend": resend, "line": "Held: nothing sent"}}, float(NOW), f"turn:app:{d}:{MID}", False)

def resend(c, d, payload, mid=MID, chat_id=CHAT):
    return post(c, d, f"/v1/chats/{chat_id}/messages/{mid}/resend", payload)

@pytest.mark.parametrize("offered,mid,chat_id,payload,status,code", [
    (False, MID, CHAT, {"resend_id": OTHER_MID, "hold_ms": 3000}, 409, "resend_unavailable"),
    (True, OTHER_MID, CHAT, {"resend_id": OTHER_MID, "hold_ms": 3000}, 409, "resend_unavailable"),
    (True, MID, "chat:0a1b2c3d-1794000000", {"resend_id": OTHER_MID, "hold_ms": 3000}, 404, "not_found"),
    (True, MID, CHAT, {"resend_id": OTHER_MID.upper(), "hold_ms": 3000}, 400, "malformed"),
    (True, MID, CHAT, {"resend_id": OTHER_MID, "hold_ms": -1}, 422, "invalid_hold"),
])
def test_send_again_is_unavailable_unless_offered(tmp_path, offered, mid, chat_id, payload, status, code):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
            held_unsent(ctx, d, resend=offered)
            return await refusal(await resend(c, d, payload, mid=mid, chat_id=chat_id))
    assert run(go()) == (status, code)
    assert len(sends(ctx)) == 1 and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 1
    (record,) = records(ctx, "resend")
    assert (record["verdict"], record["code"], record["resend_of"], record["device_id"]) == ("refused", code, mid, d)
    assert record["message_id"] == (OTHER_MID if code != "malformed" else None) and all(record[n] for n in SIG_KEYS)

def test_send_again_of_a_discussions_turn_is_typed_with_no_binding(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d)
            await ctx.holds.tick(NOW + 4)
            held_unsent(ctx, d, binding=DISC)
            r = await resend(c, d, {"resend_id": OTHER_MID, "hold_ms": 3000})
            assert r.status == 202 and (await r.json())["message_id"] == OTHER_MID
            assert len(sends(ctx)) == 1                           # held first, as a first send is
            await ctx.holds.tick(NOW + 8)
    run(go())
    assert [stdin for _, stdin in sends(ctx)] == [TEXT, TEXT]
    original, new = sorted(johns(ctx), key=lambda m: m["message_id"] != MID)
    assert (original["delivery"]["resend"], new["message_id"], new["binding"], new["delivery"]["state"]) == (
        False, OTHER_MID, None, "sent")
    assert (answers_row(ctx, d, OTHER_MID)["op"], answers_row(ctx, d, OTHER_MID)["state"]) == ("resend", "sent")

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
    assert sends(ctx) == []  # nothing is typed into the session (§7.3)
    (record,) = records(ctx, "done")
    assert (record["device_id"], record["target"], record["verdict"]) == (d, CHAT, "accepted")
    assert all(record[name] for name in SIG_KEYS)

@pytest.mark.parametrize("submitted,parked", [("sent", True), ("held_unsent", False), ("in_hold", True)])
def test_done_with_a_turn_of_johns_unfinished_parks_the_chat(tmp_path, submitted, parked):
    ctx, d = setup(tmp_path)
    if submitted == "held_unsent":
        ctx.sends.append(session_chats.WORKING)            # agent-deck types nothing
    async def go():
        async with client_for(build_app(ctx)) as c:
            await message(c, d, hold_ms=1000 if submitted != "in_hold" else 9000)
            await done(c, d, hold_ms=2000)
            await ctx.holds.tick(NOW + 4)
    run(go())
    item = get_item(ctx.db, CHAT)
    assert (item["state"], item["chat"]["parked"], delivery(ctx)["state"]) == ("done_for_now", parked, submitted)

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
    assert sends(ctx) == [] and (delivery(ctx)["state"], delivery(ctx)["line"]) == ("refused", "Not sent")
    assert [(h["state"], (h["reason"] or {}).get("code")) for h in events(ctx, "hold")] == [
        ("held", None), ("applied", None), ("dropped", "not_sent")]
    assert json.loads(answers_row(ctx, d)["receipt"])["code"] == "not_sent"

# The coordinator's rulings on Task 33 (applied in Task 35c): a Done refused because a Done for now is pending names
# the device's own hold, never the pane; and a chat done for now and parked on a turn of John's is unparked when that
# turn settles with no reply to come.

def test_a_done_refused_while_a_done_is_pending_names_the_devices_own_hold(tmp_path):
    # A message from the device that placed it is refused no more (CC-242), and one from another names it too:
    # `test_chat_park`'s two cases of a chat that he is just putting away.
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await done(c, d, hold_ms=5000)).status == 202
            first = await done(c, d)
            return first.status, await first.json()
    status, got = run(go())
    assert (status, got["error"]["code"], got["error"]["reason"]) == (
        409, "already_answered", "Already answered on iPhone.")
    assert got["winner"] == {"by": "app", "device_id": d, "via": None, "choice": None, "at": ts(NOW)}

@pytest.mark.parametrize("end", ["not sent", "undo"])
def test_a_turn_that_ends_with_no_reply_to_come_unparks_the_chat_done_for_now(tmp_path, end):
    ctx, d = setup(tmp_path)
    ctx.sends.append(session_chats.WORKING)            # agent-deck types nothing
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
        "done_for_now", False, "cancelled" if end == "undo" else "held_unsent")
