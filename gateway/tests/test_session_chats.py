# gateway/tests/test_session_chats.py
"""Chats with any session that the catalog lists (phase 2A, Task 5a; the coordinator's ruling 1; C1.2, C3.4, C8.6,
C8.9): `POST /v1/chats` opens an empty chat for hera's sessions and the remotes', its route `discussion` where the
director has bound one, else `conductor`, the direct route; a message on the direct route to a host whose last listing
failed is `host_unreachable`, after the chat's checks and before the text's; a discussion chat takes no text while the
copy lacks R2; and John's message, once it goes `sending`, brings an empty chat into the stream.

Task 5b: Send again (C3.4, CC-20) takes C3.4's checks in their order, holds a new message under `resend_id` with the
original's text, and sends it by the direct route; and Chat on an item without a hold (C3.3) opens its session's chat,
unheld, while a held via is `item_changed` and a disabled Chat `chat_unavailable`."""
import dataclasses
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import delivery
from agent_inbox.launch import LAUNCHER
from agent_inbox.model import blank_item, blank_message
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.readers.run import RunResult
from agent_inbox.lifecycle import close
from agent_inbox.server import startup
from agent_inbox.shape.escapes import card_escapes
from agent_inbox.store import get_item, put_item, put_message, txn
from tests.fakes import FIXTURES, FakeSources
from tests.helpers import (client_for, discussion_store_of, enrol, fake_runner, make_ctx, make_discussion_db, run,
                           set_capabilities, signed)

NOW = 1794090010
WORKER = "0a1b2c3d-1794000000"  # hera's ares-pipeline, a session of no conductor's
REMOTE = "5e6f7a8b-1794000000"  # andoria-08's andoria-job
BOUND = "c3d4e5f6-1794010000"  # hera's ingest-worker-3, whose questions the director bound as a discussion
STEWARD = "5e6f7a8b-1794003600"  # hera's conductor-nix-steward
DISC = "9a8b7c6d5e4f3a2b1c0d9e8f"
MID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
LISTED = json.loads((FIXTURES / "catalog_list.json").read_text())
STATUS = json.loads((FIXTURES / "conductor_status.json").read_text())
SENT = {"success": True, "tagged": False, "delivery": "submitted", "submitted": True}


def result(reply) -> RunResult:
    stdout = json.dumps(reply).encode("utf-8")
    return RunResult(0, json.loads(stdout), len(stdout), "", False)


def refused(reply) -> RunResult:
    """agent-deck's JSON error for a send that it refused, exit 1."""
    stdout = json.dumps(reply).encode("utf-8")
    return RunResult(1, json.loads(stdout), len(stdout), "", False)


# agent-deck 1.16.38's refusal before typing while no input prompt shows: the session working (C8.6)
WORKING = refused({"success": False, "delivery": "composer_blocked", "submitted": False, "code": "DELIVERY_FAILED",
                   "error": "message not submitted: input prompt unavailable; no keys typed"})


def direct(calls, sends=None):
    """A stand-in for `run_json` that notes each call as `(argv, stdin)`: the launcher's `identity` answers with the
    session it is asked of, its `transcript` with a pending read, and agent-deck's send by the next of `sends`, else as
    one typed and submitted. Any other call is a KeyError, the test's mistake."""
    async def runner(argv, *, stdin=None, timeout, env=None):
        calls.append((list(argv), stdin))
        if str(LAUNCHER) in argv:
            if argv[-1] == "identity":
                return result({"session": json.loads(stdin)["session"]["id"], "tool": "claude", "thread": "t-1"})
            return result({"outcome": "pending", "state": {"cursor": 1}})
        if "send" in argv:
            return sends.pop(0) if sends else result(SENT)
        raise KeyError(tuple(argv))
    return runner


async def fleet(ctx, *, remote=True):
    """The context's catalog: hera's fixture listing with ingest-worker-3 added, and the remote andoria-08 listing
    andoria-job, or nothing when not `remote`."""
    worker = next(row for row in LISTED if row["id"] == WORKER)
    hera = [*LISTED, {**worker, "id": BOUND, "title": "ingest-worker-3"}]
    andoria = [{**worker, "id": REMOTE, "title": "andoria-job"}] if remote else []
    replies = {("list",): hera, ("conductor", "status"): STATUS, ("remote", "list"): [{"name": "andoria-08"}],
               ("remote", "sessions"): {"sessions": andoria, "errors": []}}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    await catalog.refresh_local()
    await catalog.refresh_remotes()
    await catalog.refresh_conductors()
    ctx.catalog = catalog


def setup(tmp_path):
    """A context of the fixture fleet whose catalog lists the worker, ingest-worker-3 and the steward on hera and
    andoria-job on andoria-08, whose discussion store binds ingest-worker-3 to an active discussion, and whose
    programs answer as `direct` does, agent-deck's sends by `ctx.sends` while it holds any."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.calls = []; ctx.sends = []
    ctx.run = direct(ctx.calls, ctx.sends)
    run(fleet(ctx))
    store = discussion_store_of(ctx.cfg, tmp_path)
    store.parent.mkdir(parents=True)
    make_discussion_db(store, [{"id": DISC, "location": "local/ingest-worker-3", "identity": {"session": BOUND},
                                "context": "Which layout?", "state": "active", "created": NOW - 600.0}], [], r2=True)
    return ctx, d


def post(c, d, path, payload):
    return signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=d + ".sig", scalar=1, created=NOW)


def msg(text="Append speed most.", mid=MID, hold_ms=3000):
    return {"message_id": mid, "text": text, "as_command": False, "confirm": None, "hold_ms": hold_ms}


def calls(ctx, d, *requests, tick=None):
    """Each of `requests`, `(path, payload)`, posted in turn, as `(status, body)`; then the holds' tick at `tick`."""
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = []
            for path, payload in requests:
                r = await post(c, d, path, payload)
                got.append((r.status, await r.json()))
            if tick is not None:
                await ctx.holds.tick(tick)
            return got
    return run(go())


def launcher_calls(ctx):
    return [call for call in ctx.calls if str(LAUNCHER) in call[0]]


def agent_deck_sends(ctx):
    return [call for call in ctx.calls if str(LAUNCHER) not in call[0] and "send" in call[0]]


def records(ctx, op):
    found = ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))
    return [json.loads(row["body"]) for row in found]


def empty_fields(chat):
    return (chat["state"], chat["stream"], chat["reason"], chat["chat"]["turn"], chat["since"])


def test_any_listed_session_opens_an_empty_chat_on_the_direct_route(tmp_path):
    ctx, d = setup(tmp_path)
    first, again = calls(ctx, d, ("/v1/chats", {"session": WORKER}), ("/v1/chats", {"session": WORKER}))
    assert first == (200, {"chat_id": f"chat:{WORKER}", "created": True})
    assert again == (200, {"chat_id": f"chat:{WORKER}", "created": False})
    chat = get_item(ctx.db, f"chat:{WORKER}")
    assert (chat["kind"], chat["source"], chat["chat"]["route"], chat["chat"]["binding"]) == (
        "chat", "conductor", "conductor", None)
    assert empty_fields(chat) == ("done_for_now", None, None, "john", ts(NOW))
    assert chat["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}
    assert (chat["asker"]["session_id"], chat["asker"]["title"], chat["asker"]["host"], chat["asker"]["conductor"],
            chat["positron"]) == (WORKER, "ares-pipeline", "hera", None, False)
    assert [(r["verdict"], r["target"], r["created"]) for r in records(ctx, "chat")] == [
        ("accepted", f"chat:{WORKER}", True), ("accepted", f"chat:{WORKER}", False)]
    assert ctx.calls == []  # it types nothing


def test_a_remote_session_opens_and_an_unlisted_one_does_not(tmp_path):
    ctx, d = setup(tmp_path)
    remote, unlisted, bad = calls(ctx, d, ("/v1/chats", {"session": REMOTE}),
                                  ("/v1/chats", {"session": "ffffffff-1794000000"}),
                                  ("/v1/chats", {"session": "not an id"}))
    assert remote == (200, {"chat_id": f"chat:{REMOTE}", "created": True})
    chat = get_item(ctx.db, f"chat:{REMOTE}")
    assert (chat["source"], chat["chat"]["route"], chat["asker"]["host"], chat["asker"]["title"]) == (
        "conductor", "conductor", "andoria-08", "andoria-job")
    assert (unlisted[0], unlisted[1]["error"]["code"]) == (422, "chat_unavailable")
    assert (bad[0], bad[1]["error"]["code"]) == (400, "malformed")
    assert get_item(ctx.db, "chat:ffffffff-1794000000") is None


def test_a_bound_session_opens_its_discussion_chat(tmp_path):
    ctx, d = setup(tmp_path)
    assert calls(ctx, d, ("/v1/chats", {"session": BOUND}))[0] == (200, {"chat_id": f"chat:{BOUND}", "created": True})
    chat = get_item(ctx.db, f"chat:{BOUND}")
    assert (chat["source"], chat["chat"]["route"], chat["chat"]["binding"]) == ("conductor", "discussion", DISC)
    assert chat["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}
    assert empty_fields(chat) == ("done_for_now", None, None, "john", ts(NOW))


def test_a_conductors_session_opens_its_conductors_chat_empty(tmp_path):
    ctx, d = setup(tmp_path)
    assert calls(ctx, d, ("/v1/chats", {"session": STEWARD}))[0][0] == 200
    chat = get_item(ctx.db, f"chat:{STEWARD}")
    assert (chat["asker"]["steward"], chat["asker"]["conductor"], chat["chat"]["route"]) == (
        "nix-steward", "nix-steward", "conductor")
    assert empty_fields(chat) == ("done_for_now", None, None, "john", ts(NOW))


def test_a_discussion_chat_takes_no_text_without_r2(tmp_path):
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    set_capabilities(ctx, Capabilities(True, False, False, False))
    ((status, body),) = calls(ctx, d, (f"/v1/chats/chat:{BOUND}/messages", msg(text="Append speed most.")))
    assert (status, body["error"]["code"]) == (422, "needs_pane") and launcher_calls(ctx) == []
    set_capabilities(ctx, Capabilities(True, True, False, False))  # with R2, it takes text
    assert calls(ctx, d, (f"/v1/chats/chat:{BOUND}/messages", msg()))[0][0] == 202


def test_host_unreachable_comes_after_the_chats_checks_and_before_the_texts(tmp_path):
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}), ("/v1/chats", {"session": REMOTE}))
    hosts = ctx.catalog.hosts()
    ctx.catalog.set_hosts({**hosts, "hera": HostState(False, NOW - 60, hosts["hera"].listed_at)})
    unknown, hera, andoria = calls(ctx, d, ("/v1/chats/chat:ffffffff-1794000000/messages", msg(text="")),
                                   (f"/v1/chats/chat:{WORKER}/messages", msg(text="")),
                                   (f"/v1/chats/chat:{REMOTE}/messages", msg(text="")))
    assert (unknown[0], unknown[1]["error"]["code"]) == (404, "not_found")  # the chat's checks first
    assert (hera[0], hera[1]["error"]["code"]) == (503, "host_unreachable")  # then the host, before the empty text
    assert hera[1]["error"]["reason"] == "hera unreachable: answer when it is back."
    assert andoria[1]["error"]["code"] == "empty_text"  # another host's chat is not held up by hera's
    assert [r["code"] for r in records(ctx, "message")] == ["not_found", "host_unreachable", "empty_text"]
    assert ctx.calls == []


def test_a_message_brings_an_empty_chat_into_the_stream(tmp_path):
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    ((status, _),) = calls(ctx, d, (f"/v1/chats/chat:{WORKER}/messages", msg()))
    assert status == 202
    assert get_item(ctx.db, f"chat:{WORKER}")["state"] == "done_for_now"  # held: it is still empty
    calls(ctx, d, tick=NOW + 4)
    chat = get_item(ctx.db, f"chat:{WORKER}")
    assert (chat["state"], chat["stream"], chat["reason"]) == ("open", "rest", None)
    assert chat["chat"]["turn"] == "agent"  # sent, and its reply awaited
    ((argv, stdin),) = agent_deck_sends(ctx)
    assert argv[-1] == WORKER and stdin == "Append speed most."


def test_an_undone_message_leaves_the_chat_empty(tmp_path):
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    ((_, accepted),) = calls(ctx, d, (f"/v1/chats/chat:{WORKER}/messages", msg()))
    async def undo():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "DELETE", f"/v1/holds/{accepted['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
            await ctx.holds.tick(NOW + 4)
    run(undo())
    chat = get_item(ctx.db, f"chat:{WORKER}")
    assert empty_fields(chat) == ("done_for_now", None, None, "john", ts(NOW)) and ctx.calls == []


def test_a_chat_done_for_now_by_john_is_not_reopened_by_his_message(tmp_path):
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    done = close(get_item(ctx.db, f"chat:{WORKER}"), "done_for_now", "done_for_now", NOW, ctx.cfg.tz)
    with txn(ctx.db):
        put_item(ctx.db, done, NOW, ctx.tag_key)
    calls(ctx, d, (f"/v1/chats/chat:{WORKER}/messages", msg()), tick=NOW + 4)
    chat = get_item(ctx.db, f"chat:{WORKER}")
    assert (chat["state"], chat["reason"]["code"]) == ("done_for_now", "done_for_now")  # only an empty chat comes in
    assert len(agent_deck_sends(ctx)) == 1


def test_a_bound_session_takes_the_direct_route_while_the_discussion_store_cannot_be_read(tmp_path):
    ctx, d = setup(tmp_path)
    discussion_store_of(ctx.cfg, tmp_path).unlink()  # no store to read: no binding known
    assert calls(ctx, d, ("/v1/chats", {"session": BOUND}))[0][0] == 200
    chat = get_item(ctx.db, f"chat:{BOUND}")
    assert (chat["chat"]["route"], chat["chat"]["binding"]) == ("conductor", None)


def test_a_stored_chat_whose_session_is_no_longer_listed_is_unavailable(tmp_path):
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": REMOTE}))
    run(fleet(ctx, remote=False))
    ((status, body),) = calls(ctx, d, ("/v1/chats", {"session": REMOTE}))
    assert (status, body["error"]["code"]) == (422, "chat_unavailable")
    assert get_item(ctx.db, f"chat:{REMOTE}") is not None  # kept as it was


# Send again (C3.4, CC-20; the coordinator's rulings 1 and 2 of phase 2A).

ORIGINAL = MID
ORIGINAL_TEXT = "Append speed most."
RESEND = "7d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a"
RESEND_2 = "8e2f3a4b-5c6d-4e7f-9a8b-0c1d2e3f4a5b"
UNKNOWN_CHAT = "chat:ffffffff-1794000000"
AGAIN = {"resend_id": RESEND, "hold_ms": 3000}


class _Any:
    def __eq__(self, other):
        return True


ANY = _Any()


def message(ctx, message_id):
    """The stored message `message_id`, whole."""
    row = ctx.db.execute("SELECT data FROM messages WHERE message_id = ?", (message_id,)).fetchone()
    return json.loads(row["data"])


def holds(ctx):
    return ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0]


def not_sent_original(ctx, d, *, session=REMOTE, sent=False):
    """John's message ORIGINAL in `session`'s chat, opened by `POST /v1/chats`, sent at its hold's end: agent-deck
    refuses it before typing, the session working, so that it is `held_unsent` with Send again; or, when `sent`, it is
    sent, and offers none."""
    if not sent:
        ctx.sends.append(WORKING)
    calls(ctx, d, ("/v1/chats", {"session": session}), (f"/v1/chats/chat:{session}/messages", msg(ORIGINAL_TEXT)),
          tick=NOW + 4)
    return f"chat:{session}"


def resend_path(chat_id, mid=ORIGINAL):
    return f"/v1/chats/{chat_id}/messages/{mid}/resend"


def spend_typed(ctx, d, left=0):
    """The device's burst of five typed operations spent but for `left` (§13.9), the original message having taken
    one of them."""
    for _ in range(4 - left):
        ctx.switches.take_typed(d, False, float(NOW))


def unreachable(ctx, host):
    hosts = ctx.catalog.hosts()
    ctx.catalog.set_hosts({**hosts, host: HostState(False, NOW - 60, hosts[host].listed_at)})


# Each case meets its own refusal with every later check failing too, so that the order is pinned on both sides.
@pytest.mark.parametrize("chat,payload,after,status,code", [
    (f"chat:{REMOTE}", {"resend_id": RESEND.upper(), "hold_ms": 11000}, ("kill",), 400, "malformed"),
    (UNKNOWN_CHAT, {"resend_id": RESEND, "hold_ms": 11000}, ("kill",), 422, "invalid_hold"),
    (UNKNOWN_CHAT, AGAIN, ("kill",), 503, "writes_disabled"),
    (UNKNOWN_CHAT, AGAIN, ("drift",), 503, "router_drift"),  # the conductor path's pause, before the chat
    (UNKNOWN_CHAT, AGAIN, ("unlist", "unreachable"), 404, "not_found"),
    (f"chat:{REMOTE}", AGAIN, ("done", "unlist"), 409, "already_answered"),
    (f"chat:{REMOTE}", AGAIN, ("sent", "unlist", "unreachable"), 409, "resend_unavailable"),
    (f"chat:{REMOTE}", AGAIN, ("unlist", "unreachable"), 422, "resend_needs_pane"),
    (f"chat:{REMOTE}", AGAIN, ("unreachable", "rate"), 503, "host_unreachable"),
    (f"chat:{REMOTE}", AGAIN, ("rate",), 429, "device_rate"),  # the device's rate comes last (§13.9)
])
def test_send_again_checks_in_order(tmp_path, chat, payload, after, status, code):
    ctx, d = setup(tmp_path)
    not_sent_original(ctx, d, sent="sent" in after)
    offered = message(ctx, ORIGINAL)["delivery"]["resend"]
    if "done" in after:
        assert calls(ctx, d, (f"/v1/chats/chat:{REMOTE}/done", {"hold_ms": 10000}))[0][0] == 202
    if "unlist" in after:
        run(fleet(ctx, remote=False))
    if "unreachable" in after:
        unreachable(ctx, "andoria-08")
    if "kill" in after:
        ctx.cfg.kill_switch_path.write_text("")
    if "drift" in after:
        ctx.switches.pause_path("conductor", "router_drift", float(NOW))
    if "rate" in after:
        spend_typed(ctx, d)
    placed = holds(ctx)
    ((got_status, body),) = calls(ctx, d, (resend_path(chat), payload))
    assert (got_status, body["error"]["code"]) == (status, code)
    assert holds(ctx) == placed and message(ctx, ORIGINAL)["delivery"]["resend"] is offered
    assert len(agent_deck_sends(ctx)) == 1 and ctx.db.execute(
        "SELECT COUNT(*) FROM messages WHERE message_id = ?", (RESEND,)).fetchone()[0] == 0
    (record,) = records(ctx, "resend")
    assert (record["verdict"], record["code"], record["resend_of"], record["device_id"]) == ("refused", code,
                                                                                          ORIGINAL, d)


def test_send_again_holds_a_new_message_and_sends_it_by_the_direct_route(tmp_path):
    ctx, d = setup(tmp_path)
    chat_id = not_sent_original(ctx, d)
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is True
    first, replay = calls(ctx, d, (resend_path(chat_id), AGAIN), (resend_path(chat_id), AGAIN))
    status, body = first
    assert status == 202 and body == {"hold_id": ANY, "due_at": ANY, "op": "resend", "target": chat_id,
                                      "answer_id": None, "message_id": RESEND, "replayed": False}
    assert list(body) == ["hold_id", "due_at", "op", "target", "answer_id", "message_id", "replayed"]
    assert replay == (202, {**body, "replayed": True})  # bound to the device's resend_id: no second hold
    new = message(ctx, RESEND)
    assert (new["delivery"]["state"], new["delivery"]["hold_id"], new["text"]) == ("in_hold", body["hold_id"],
                                                                                   ORIGINAL_TEXT)
    assert (new["from"], new["via"], new["device_id"], new["binding"]) == ("john", "app", d, None)
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is False
    assert [r["verdict"] for r in records(ctx, "resend")] == ["accepted", "accepted"]
    async def undo():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "DELETE", f"/v1/holds/{body['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
    run(undo())
    assert message(ctx, RESEND)["delivery"]["state"] == "cancelled"
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is True  # offered again
    ((status, again),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 3000}), tick=NOW + 8)
    assert status == 202 and again["message_id"] == RESEND_2
    sent = message(ctx, RESEND_2)["delivery"]
    assert (sent["state"], sent["line"], sent["resend"]) == ("sent", ANY, False)
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is False
    refused_send, resent = agent_deck_sends(ctx)
    assert resent == (refused_send[0], ORIGINAL_TEXT) and resent[0][-1] == REMOTE  # the same session, by agent-deck
    row = ctx.db.execute("SELECT op, message_id, device_id, hold_id, state FROM conductor_sends ORDER BY rowid DESC "
                         "LIMIT 1").fetchone()
    assert tuple(row) == ("resend", RESEND_2, d, again["hold_id"], "sent")


def test_send_again_takes_a_typed_operations_token(tmp_path):
    ctx, d = setup(tmp_path)
    chat_id = not_sent_original(ctx, d)
    spend_typed(ctx, d, left=1)  # one token of the burst, which the accepted Send again spends
    first, other = calls(ctx, d, (resend_path(chat_id), AGAIN), (f"/v1/chats/{chat_id}/messages", msg(mid=RESEND_2)))
    assert first[0] == 202 and (other[0], other[1]["error"]["code"]) == (429, "device_rate")


def test_send_again_replays_whatever_the_chat_is_now_and_binds_its_id_to_its_original(tmp_path):
    # idempotency comes before the chat's checks (C3.4): a replay answers 202 though a Done for now holds the chat
    # since, and the same `resend_id` for another message, or for a write that is no Send again, is a mismatch
    ctx, d = setup(tmp_path)
    chat_id = not_sent_original(ctx, d)
    other = "9f3a4b5c-6d7e-4f8a-9b0c-1d2e3f4a5b6c"
    ((status, first),) = calls(ctx, d, (resend_path(chat_id), AGAIN))
    assert status == 202 and calls(ctx, d, (f"/v1/chats/{chat_id}/done", {"hold_ms": 10000}))[0][0] == 202
    assert get_item(ctx.db, chat_id)["state"] == "held"
    replay, another, message_id = calls(ctx, d, (resend_path(chat_id), AGAIN), (resend_path(chat_id, other), AGAIN),
                                        (resend_path(chat_id), {"resend_id": ORIGINAL, "hold_ms": 3000}))
    assert replay == (202, {**first, "replayed": True})
    assert (another[0], another[1]["error"]["code"]) == (422, "idempotency_mismatch")
    assert (message_id[0], message_id[1]["error"]["code"]) == (422, "idempotency_mismatch")  # bound to a message
    assert [(r["verdict"], r.get("replayed"), r.get("code")) for r in records(ctx, "resend")] == [
        ("accepted", None, None), ("accepted", True, None), ("refused", None, "idempotency_mismatch"),
        ("refused", None, "idempotency_mismatch")]


def test_send_again_on_a_discussion_chat_goes_by_the_direct_route(tmp_path):
    # C3.4: whatever the chat's route; the message takes the direct route's delivery and binds no discussion
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    chat_id = f"chat:{BOUND}"
    chat = get_item(ctx.db, chat_id)
    original = {**blank_message_of(chat_id, ORIGINAL, d), "text": ORIGINAL_TEXT, "binding": DISC}
    original["delivery"].update(state="held_unsent", line="Held: the session changed; nothing sent", resend=True)
    with txn(ctx.db):
        put_message(ctx.db, original, NOW, f"turn:app:{d}:{ORIGINAL}", chat["positron"])
    ((status, _),) = calls(ctx, d, (resend_path(chat_id), AGAIN), tick=NOW + 4)
    assert status == 202
    new = message(ctx, RESEND)
    assert (new["delivery"]["state"], new["binding"], new["text"]) == ("sent", None, ORIGINAL_TEXT)
    ((argv, stdin),) = agent_deck_sends(ctx)
    assert argv[-1] == BOUND and stdin == ORIGINAL_TEXT


def blank_message_of(chat_id, message_id, device_id):
    """John's message `message_id` in `chat_id` from `device_id`, by the app, with no text and a blank delivery."""
    out = blank_message(chat_id, message_id, "john", ts(NOW))
    out.update(via="app", device_id=device_id, delivery=delivery("held_unsent", None))
    return out


# Send again of a discussion turn held before its send, whose message the engine shapes again from R2's row whenever
# the chat's read moves, and at each start (C3.4: the original's `resend` turns false at acceptance, and back to true
# only if the hold is undone or dropped).

def held_turn_sources(ctx, d, now, *, status="waiting"):
    """The engine's sources at `now`: BOUND's discussion with John's turn ORIGINAL held `not-sent` by R2, and the
    catalog's sessions, BOUND's row in `status`, so that a change of it moves the chat's read."""
    discussion = Discussion(id=DISC, location="local/ingest-worker-3", identity={"session": BOUND},
                            context="Which layout?", state="active", thread=None, created=NOW - 3600, request="r1")
    held = Turn(event=f"app:{d}:{ORIGINAL}", discussion=DISC, body=ORIGINAL_TEXT, state="held", created=NOW - 100,
                result=None, wait=None, wait_at=None, sent_at=None, hold="not-sent", request=None)
    sessions = dict(ctx.catalog.sessions())
    sessions[BOUND] = dataclasses.replace(sessions[BOUND], status=status)
    return FakeSources(now=now, router_rows=[], discussions=([discussion], [held]), stewards={}, sessions=sessions,
                       hosts=ctx.catalog.hosts())


def held_turn(ctx, d):
    """An engine that has shaped BOUND's chat with the held turn, which offers Send again; and the chat's id."""
    engine = Engine(ctx, held_turn_sources(ctx, d, NOW))
    run(engine.tick())
    offered = message(ctx, ORIGINAL)["delivery"]
    assert (offered["state"], offered["line"], offered["resend"]) == (
        "held_unsent", "Held: the session changed; nothing sent", True)
    return engine, f"chat:{BOUND}"


def reshaped(ctx, d, engine, now, status):
    """The engine's tick at `now` with BOUND's row moved to `status`, which shapes the chat's messages again."""
    engine.sources = held_turn_sources(ctx, d, now, status=status)
    run(engine.tick())
    return message(ctx, ORIGINAL)["delivery"]


def test_send_again_of_a_discussion_turn_is_offered_once_whatever_the_engine_shapes(tmp_path):
    ctx, d = setup(tmp_path)
    engine, chat_id = held_turn(ctx, d)
    ((status, _),) = calls(ctx, d, (resend_path(chat_id), AGAIN))
    assert status == 202 and message(ctx, ORIGINAL)["delivery"]["resend"] is False
    # during the hold: the session's row moves, the chat is shaped again, and the original still offers nothing
    assert reshaped(ctx, d, engine, NOW + 1, "running")["resend"] is False
    ((status, body),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 3000}), tick=NOW + 4)
    assert (status, body["error"]["code"]) == (409, "resend_unavailable")
    assert message(ctx, RESEND)["delivery"]["state"] == "sent"
    # after the send: again shaped, by this engine and by a fresh one, as at a start
    assert reshaped(ctx, d, engine, NOW + 6, "waiting")["resend"] is False
    run(Engine(ctx, held_turn_sources(ctx, d, NOW + 8, status="running")).tick())
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is False
    ((status, body),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 0}), tick=NOW + 12)
    assert (status, body["error"]["code"]) == (409, "resend_unavailable")
    assert [stdin for _, stdin in agent_deck_sends(ctx)] == [ORIGINAL_TEXT]  # typed once


def test_a_stale_offer_is_no_second_send_again(tmp_path):
    # the stored flag put back by hand, as any writer of the message might: the call's own look at the Send again that
    # stands refuses it
    ctx, d = setup(tmp_path)
    _, chat_id = held_turn(ctx, d)
    assert calls(ctx, d, (resend_path(chat_id), AGAIN), tick=NOW + 4)[0][0] == 202
    original = message(ctx, ORIGINAL)
    with txn(ctx.db):
        put_message(ctx.db, {**original, "delivery": {**original["delivery"], "resend": True}}, NOW + 5,
                    f"turn:app:{d}:{ORIGINAL}", False)
    ((status, body),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 0}), tick=NOW + 8)
    assert (status, body["error"]["code"]) == (409, "resend_unavailable") and len(agent_deck_sends(ctx)) == 1


@pytest.mark.parametrize("ended", ["undo", "restart"])
def test_send_again_undone_or_dropped_is_offered_again_and_stays_so(tmp_path, ended):
    ctx, d = setup(tmp_path)
    engine, chat_id = held_turn(ctx, d)
    ((_, body),) = calls(ctx, d, (resend_path(chat_id), AGAIN))
    assert reshaped(ctx, d, engine, NOW + 1, "running")["resend"] is False
    if ended == "undo":
        async def undo():
            async with client_for(build_app(ctx)) as c:
                r = await signed(c, "DELETE", f"/v1/holds/{body['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
                assert r.status == 200
        run(undo())
    else:
        run(startup(ctx))
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is True
    assert reshaped(ctx, d, engine, NOW + 6, "waiting")["resend"] is True  # and a reshape leaves it offered
    ((status, _),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 0}), tick=NOW + 8)
    assert status == 202 and [stdin for _, stdin in agent_deck_sends(ctx)] == [ORIGINAL_TEXT]
    assert reshaped(ctx, d, engine, NOW + 10, "running")["resend"] is False


def test_a_restart_drops_send_again_and_offers_the_original_again(tmp_path):
    ctx, d = setup(tmp_path)
    chat_id = not_sent_original(ctx, d)
    assert calls(ctx, d, (resend_path(chat_id), AGAIN))[0][0] == 202
    run(startup(ctx))
    dropped = message(ctx, RESEND)["delivery"]
    assert (dropped["state"], dropped["line"]) == ("refused", "Not sent: gateway restarted")
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is True and len(agent_deck_sends(ctx)) == 1


def test_a_restart_settles_send_again_left_sending_with_no_send(tmp_path):
    # its applier moved it `sending` and the stop came before its send's row: settled Not sent, never sent
    ctx, d = setup(tmp_path)
    chat_id = not_sent_original(ctx, d)
    ((_, body),) = calls(ctx, d, (resend_path(chat_id), AGAIN))
    new = message(ctx, RESEND)
    with txn(ctx.db):
        put_message(ctx.db, {**new, "delivery": {**new["delivery"], "state": "sending", "hold_id": None}}, NOW,
                    f"turn:app:{d}:{RESEND}", False)
        ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (body["hold_id"],))
    run(startup(ctx))
    settled = message(ctx, RESEND)["delivery"]
    assert (settled["state"], settled["line"]) == ("refused", "Not sent") and len(agent_deck_sends(ctx)) == 1
    (cut,) = [r for r in records(ctx, "conductor-send") if r["code"] == "cut_off"]
    assert (cut["message_id"], cut["hold_id"], cut["send_op"]) == (RESEND, body["hold_id"], "resend")


# Chat on an item without a hold (C3.3; CC-46).

PROSE_YESNO_ID = "qna:0000000000a1"
MENU_WITH_R6 = "qna:0000000000a2"
PERMISSION_WITHOUT_R8 = "qna:0000000000a3"
UNLISTED_PROSE = "qna:0000000000a4"
CAPS = Capabilities(True, True, True, False)


def card(ctx, item_id, kind, source, snapshot, *, session=WORKER):
    """A router card of `source` from `session`, its escapes as the shaper gives them with CAPS, its row pending."""
    item = blank_item(item_id, kind, source)
    item.update(since=ts(NOW), stream="rest")
    item["asker"].update(session_id=session, title="ares-pipeline", tool="claude")
    listed = ctx.catalog.session(session) is not None
    item["escapes"] = card_escapes(source, snapshot, joined=True, multi_select=False, tool="claude", listed=listed,
                                   bound=False, caps=CAPS, row_pending=True)
    with txn(ctx.db):
        put_item(ctx.db, item, float(NOW), ctx.tag_key)
    return item


def test_chat_on_an_item_opens_its_sessions_chat_unheld(tmp_path):
    ctx, d = setup(tmp_path)
    card(ctx, PROSE_YESNO_ID, "yesno", "prose-yesno", {"options": {}})
    card(ctx, MENU_WITH_R6, "poll", "menu", {"options": {"1": "Yes", "2": "Type something.", "3": "Chat about this"},
                                             "escapes": {"text": "2", "chat": "3"}})
    card(ctx, PERMISSION_WITHOUT_R8, "yesno", "permission", {"options": {"1": "Yes", "2": "No"},
                                                             "one_time": {"yes": "1", "no": "2"}})
    assert get_item(ctx.db, MENU_WITH_R6)["escapes"]["chat"]["via"] == "router-chat"
    prose, menu, permission, again, own = calls(
        ctx, d, (f"/v1/items/{PROSE_YESNO_ID}/chat", {}), (f"/v1/items/{MENU_WITH_R6}/chat", {}),
        (f"/v1/items/{PERMISSION_WITHOUT_R8}/chat", {}), (f"/v1/items/{PROSE_YESNO_ID}/chat", {}),
        (f"/v1/items/chat:{WORKER}/chat", {}))
    assert prose == (200, {"chat_id": f"chat:{WORKER}", "created": True})
    assert (menu[0], menu[1]["error"]["code"]) == (409, "item_changed")
    assert (permission[0], permission[1]["error"]["code"]) == (422, "chat_unavailable")
    assert again == (200, {"chat_id": f"chat:{WORKER}", "created": False})
    assert own == (200, {"chat_id": f"chat:{WORKER}", "created": False})  # a chat opens itself
    chat = get_item(ctx.db, f"chat:{WORKER}")
    assert (chat["chat"]["route"], empty_fields(chat)) == ("conductor", ("done_for_now", None, None, "john", ts(NOW)))
    assert [(r["verdict"], r.get("code"), r["target"]) for r in records(ctx, "chat")] == [
        ("accepted", None, PROSE_YESNO_ID), ("refused", "item_changed", MENU_WITH_R6),
        ("refused", "chat_unavailable", PERMISSION_WITHOUT_R8), ("accepted", None, PROSE_YESNO_ID),
        ("accepted", None, f"chat:{WORKER}")]
    assert ctx.calls == [] and holds(ctx) == 0  # it types nothing and holds nothing


def test_chat_on_an_item_of_an_unlisted_session_or_with_a_body_is_refused(tmp_path):
    ctx, d = setup(tmp_path)
    card(ctx, UNLISTED_PROSE, "yesno", "prose-yesno", {"options": {}})
    with txn(ctx.db):  # its escape as shaped while the session was listed; the catalog lists it no more
        stored = get_item(ctx.db, UNLISTED_PROSE)
        stored["asker"]["session_id"] = "ffffffff-1794000000"
        put_item(ctx.db, stored, float(NOW), ctx.tag_key)
    card(ctx, PROSE_YESNO_ID, "yesno", "prose-yesno", {"options": {}})
    unlisted, held_body = calls(ctx, d, (f"/v1/items/{UNLISTED_PROSE}/chat", {}),
                                (f"/v1/items/{PROSE_YESNO_ID}/chat", {"message_id": MID, "text": None}))
    assert (unlisted[0], unlisted[1]["error"]["code"]) == (422, "chat_unavailable")
    assert (held_body[0], held_body[1]["error"]["code"]) == (400, "malformed")  # the held body, without its digest
    assert get_item(ctx.db, f"chat:{WORKER}") is None and get_item(ctx.db, "chat:ffffffff-1794000000") is None
