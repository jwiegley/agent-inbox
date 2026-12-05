# gateway/tests/test_session_chats.py
"""Chats with any session that the catalog lists (phase 2A, Task 5a; the coordinator's ruling 1; C1.2, C3.4, C8.6,
C8.9): `POST /v1/chats` opens an empty chat for hera's sessions and the remotes', its route `discussion` where the
director has bound one, else `conductor`, the direct route; a message on the direct route to a host whose last listing
failed is `host_unreachable`, after the chat's checks and before the text's; a discussion chat takes no text while the
copy lacks R2; and John's message, once it goes `sending`, brings an empty chat into the stream.

Task 5b: Send again (C3.4, CC-20) takes C3.4's checks in their order, holds a new message under `resend_id` with the
original's text, and sends it by the route that held the original: the direct route's own by the direct route, and a
discussion's turn held before its send as a new turn of that discussion, by R2, never by the direct route (John's
decision of 2026-11-14); and Chat on an item without a hold (C3.3) opens its session's chat,
unheld, while a held via is `item_changed` and a disabled Chat `chat_unavailable`."""
import dataclasses
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors import discussion
from agent_inbox.executors.discussion import delivery
from agent_inbox.launch import LAUNCHER
from agent_inbox.model import blank_item, blank_message
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.readers.run import RunResult
from agent_inbox.lifecycle import close, reopen
from agent_inbox.server import startup
from agent_inbox.shape.escapes import card_escapes
from agent_inbox.store import get_item, prune, put_item, put_message, txn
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


def direct(calls, sends=None, submits=None):
    """A stand-in for `run_json` that notes each call as `(argv, stdin)`: the launcher's `identity` answers with the
    session it is asked of, its `transcript` with a pending read, its `discussion-submit` as R2 does (C8.4), by the
    next of `submits`, a status and a reason, else `saved`, for the event and the discussion it was given; and
    agent-deck's send by the next of `sends`, else as one typed and submitted. Any other call is a KeyError, the
    test's mistake."""
    async def runner(argv, *, stdin=None, timeout, env=None):
        calls.append((list(argv), stdin))
        if str(LAUNCHER) in argv:
            if argv[-1] == "identity":
                return result({"session": json.loads(stdin)["session"]["id"], "tool": "claude", "thread": "t-1"})
            if argv[-1] == "discussion-submit":
                asked = json.loads(stdin)
                status, reason = submits.pop(0) if submits else ("saved", None)
                return result({"status": status, "reason": reason, "event_id": asked["event_id"],
                               "discussion_id": asked["discussion_id"],
                               "state": "received" if status == "saved" else None})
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
    programs answer as `direct` does, agent-deck's sends by `ctx.sends` and R2's submits by `ctx.submits` while each
    holds any."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.calls = []; ctx.sends = []; ctx.submits = []
    ctx.run = direct(ctx.calls, ctx.sends, ctx.submits)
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


def submits(ctx):
    """Each submit to R2, the launcher's `discussion-submit`, as the object it was given on stdin (C8.4)."""
    return [json.loads(stdin) for argv, stdin in ctx.calls if str(LAUNCHER) in argv and argv[-1] == "discussion-submit"]


def direct_sends(ctx):
    """How many sends the direct route has made or begun: its rows of `conductor_sends`."""
    return ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0]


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
    # three messages, to three chats, each under an id of its own (C3.1; the fix wave's Task 50)
    unknown, hera, andoria = calls(ctx, d, ("/v1/chats/chat:ffffffff-1794000000/messages", msg(text="")),
                                   (f"/v1/chats/chat:{WORKER}/messages", msg(text="", mid=RESEND)),
                                   (f"/v1/chats/chat:{REMOTE}/messages", msg(text="", mid=RESEND_2)))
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
    """The device's burst of typed operations spent but for `left` (§13.9; CC-146), the original message having
    taken one of them."""
    from agent_inbox.limits import TYPED_BURST
    for _ in range(TYPED_BURST - 1 - left):
        ctx.switches.take_typed(d, False, float(NOW))


def unreachable(ctx, host):
    hosts = ctx.catalog.hosts()
    ctx.catalog.set_hosts({**hosts, host: HostState(False, NOW - 60, hosts[host].listed_at)})


# Each case meets its own refusal with every later check failing too, so that the order is pinned on both sides.
@pytest.mark.parametrize("chat,payload,after,status,code", [
    (f"chat:{REMOTE}", {"resend_id": RESEND.upper(), "hold_ms": 11000}, ("kill",), 400, "malformed"),
    (UNKNOWN_CHAT, {"resend_id": RESEND, "hold_ms": 11000}, ("kill",), 422, "invalid_hold"),
    (UNKNOWN_CHAT, AGAIN, ("kill",), 503, "writes_disabled"),
    (UNKNOWN_CHAT, AGAIN, ("drift",), 404, "not_found"),  # the conductor path's pause refuses none (J84): the chat's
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


def held_original(ctx, d, chat_id, binding=DISC):
    """ORIGINAL stored in `chat_id` as a discussion's turn held before its send leaves it: John's message from `d`,
    its `binding` the discussion that the turn was of, `held_unsent` with Send again; and the chat, which a call
    made empty, in the stream, as a chat with a turn of John's is."""
    chat = put_item(ctx.db, reopen(get_item(ctx.db, chat_id)), NOW, ctx.tag_key)
    original = {**blank_message_of(chat_id, ORIGINAL, d), "text": ORIGINAL_TEXT, "binding": binding}
    original["delivery"].update(state="held_unsent", line="Held: nothing sent", resend=True)
    with txn(ctx.db):
        put_message(ctx.db, original, NOW, f"turn:app:{d}:{ORIGINAL}", chat["positron"])


def test_send_again_of_a_discussions_message_is_a_new_turn_of_that_discussion_and_never_the_direct_routes(tmp_path):
    # John's decision of 2026-11-14 (C3.4): after a hold before any send on the discussion route, Send again retries
    # the discussion, by R2, under a turn key of its own; nothing of it goes by the direct route
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    chat_id = f"chat:{BOUND}"
    held_original(ctx, d, chat_id)
    first, replay = calls(ctx, d, (resend_path(chat_id), AGAIN), (resend_path(chat_id), AGAIN))
    assert first[0] == 202 and replay == (202, {**first[1], "replayed": True})
    new = message(ctx, RESEND)
    assert (new["delivery"]["state"], new["binding"], new["text"], new["delivery"]["resend"]) == (
        "in_hold", DISC, ORIGINAL_TEXT, False)                    # held as a first send is, for the same discussion
    row = ctx.db.execute("SELECT op, target, payload FROM answers WHERE answer_id = ?", (RESEND,)).fetchone()
    assert (row["op"], row["target"], json.loads(row["payload"])) == (
        "resend", chat_id, {"route": "discussion", "resend_of": ORIGINAL, "hold_ms": 3000, "shown": "other",
                            "shown_kind": "none"})          # no key and no agent message in the chat (C3.4, CC-74)
    assert submits(ctx) == [] and message(ctx, ORIGINAL)["delivery"]["resend"] is False
    calls(ctx, d, tick=NOW + 4)                                   # the hold falls due: one submit, a turn of its own
    assert submits(ctx) == [{"discussion_id": DISC, "body": ORIGINAL_TEXT, "event_id": f"app:{d}:{RESEND}"}]
    sent = message(ctx, RESEND)["delivery"]
    assert (sent["state"], sent["line"], sent["resend"]) == ("saved", "Saved", False)
    assert agent_deck_sends(ctx) == [] and direct_sends(ctx) == 0 and launcher_calls(ctx) == [ctx.calls[-1]]
    assert [(r["status"], r["discussion_id"], r["message_id"]) for r in records(ctx, "discussion-call")] == [
        ("calling", DISC, RESEND), ("saved", DISC, RESEND)]
    ((status, body),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 0}), tick=NOW + 8)
    assert (status, body["error"]["code"]) == (409, "resend_unavailable") and len(submits(ctx)) == 1   # once a tap


def test_send_again_goes_to_the_messages_own_discussion_and_what_r2_refuses_is_not_sent(tmp_path):
    # the chat is the direct route's by now, its discussion closed: the retry is still that discussion's, R2 refuses
    # it, and nothing is typed by the direct route in its place
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))             # a chat that binds no discussion
    chat_id = f"chat:{WORKER}"
    assert (get_item(ctx.db, chat_id)["chat"]["route"], get_item(ctx.db, chat_id)["chat"]["binding"]) == ("conductor", None)
    held_original(ctx, d, chat_id)
    ctx.submits.append(("refused", "discussion_inactive"))
    assert calls(ctx, d, (resend_path(chat_id), AGAIN), tick=NOW + 4)[0][0] == 202
    assert submits(ctx) == [{"discussion_id": DISC, "body": ORIGINAL_TEXT, "event_id": f"app:{d}:{RESEND}"}]
    refused_ = message(ctx, RESEND)["delivery"]
    assert (refused_["state"], refused_["line"], refused_["resend"]) == ("refused", "Not sent", False)
    assert agent_deck_sends(ctx) == [] and direct_sends(ctx) == 0


# Each case meets its own refusal with every later check failing too, as for the direct route's (above). A
# discussion's Send again takes a first send's checks: the `discussion` path's pause, and the copy's R2; and neither
# the session's listing nor its host's reach, which are the direct route's.
@pytest.mark.parametrize("chat,payload,after,status,code", [
    (f"chat:{BOUND}", {"resend_id": RESEND.upper(), "hold_ms": 11000}, ("kill",), 400, "malformed"),
    (f"chat:{BOUND}", {"resend_id": RESEND, "hold_ms": 11000}, ("kill",), 422, "invalid_hold"),
    (f"chat:{BOUND}", AGAIN, ("kill", "drift"), 503, "writes_disabled"),
    # The discussion path's pause refuses none (J84): the Send again goes by the direct route, the gateway's own way,
    # and meets that route's checks, the chat's first
    (f"chat:{BOUND}", AGAIN, ("drift", "done"), 409, "already_answered"),
    (f"chat:{BOUND}", AGAIN, ("drift", "unlist"), 422, "resend_needs_pane"),
    (f"chat:{BOUND}", AGAIN, ("drift", "unreachable"), 503, "host_unreachable"),
    (f"chat:{BOUND}", AGAIN, ("drift",), 202, None),
    (f"chat:{BOUND}", AGAIN, ("done", "taken", "no_r2"), 409, "already_answered"),
    (f"chat:{BOUND}", AGAIN, ("taken", "no_r2", "rate"), 409, "resend_unavailable"),
    (f"chat:{BOUND}", AGAIN, ("no_r2", "rate"), 422, "needs_pane"),
    (f"chat:{BOUND}", AGAIN, ("rate",), 429, "device_rate"),
    (f"chat:{BOUND}", AGAIN, ("conductor_drift", "unreachable"), 202, None),    # neither of them is its own
    (f"chat:{BOUND}", AGAIN, ("unlist",), 202, None),                           # nor is the session's listing
])
def test_send_again_of_a_discussions_message_checks_in_order(tmp_path, chat, payload, after, status, code):
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    held_original(ctx, d, chat)
    if "taken" in after:
        original = message(ctx, ORIGINAL)
        with txn(ctx.db):
            put_message(ctx.db, {**original, "delivery": {**original["delivery"], "resend": False}}, NOW,
                        f"turn:app:{d}:{ORIGINAL}", False)
    offered = message(ctx, ORIGINAL)["delivery"]["resend"]
    if "done" in after:
        assert calls(ctx, d, (f"/v1/chats/{chat}/done", {"hold_ms": 10000}))[0][0] == 202
    if "unlist" in after:
        ctx.catalog = None                                         # a context with no catalog lists no session
    if "unreachable" in after:
        unreachable(ctx, "hera")
    if "kill" in after:
        ctx.cfg.kill_switch_path.write_text("")
    if "drift" in after:
        ctx.switches.pause_path("discussion", "router_drift", float(NOW))
    if "conductor_drift" in after:
        ctx.switches.pause_path("conductor", "router_drift", float(NOW))
    if "no_r2" in after:
        set_capabilities(ctx, Capabilities(True, False, False, False))
    if "rate" in after:
        from agent_inbox.limits import TYPED_BURST                 # the device's whole burst of typed operations
        for _ in range(TYPED_BURST):                               # (§13.9; CC-146)
            ctx.switches.take_typed(d, False, float(NOW))
    placed = holds(ctx)
    ((got_status, body),) = calls(ctx, d, (resend_path(chat), payload))
    assert (got_status, None if got_status == 202 else body["error"]["code"]) == (status, code)
    (record,) = records(ctx, "resend")
    if status == 202:
        assert holds(ctx) == placed + 1 and record["verdict"] == "accepted"
        return
    assert holds(ctx) == placed and message(ctx, ORIGINAL)["delivery"]["resend"] is offered
    assert submits(ctx) == [] and agent_deck_sends(ctx) == []
    assert (record["verdict"], record["code"], record["resend_of"]) == ("refused", code, ORIGINAL)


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
        "held_unsent", "Held: nothing sent", True)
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
    assert message(ctx, RESEND)["delivery"]["state"] == "saved"
    # after the submit: again shaped, by this engine and by a fresh one, as at a start
    assert reshaped(ctx, d, engine, NOW + 6, "waiting")["resend"] is False
    run(Engine(ctx, held_turn_sources(ctx, d, NOW + 8, status="running")).tick())
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is False
    ((status, body),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 0}), tick=NOW + 12)
    assert (status, body["error"]["code"]) == (409, "resend_unavailable")
    assert [turn["event_id"] for turn in submits(ctx)] == [f"app:{d}:{RESEND}"]  # submitted once, to its discussion
    assert agent_deck_sends(ctx) == [] and direct_sends(ctx) == 0             # and never typed by the direct route


def resend_rows(ctx):
    return ctx.db.execute("SELECT count(*) FROM answers WHERE op = 'resend'").fetchone()[0]


def test_a_send_again_stands_past_its_month_while_the_chat_stores_its_original(tmp_path):
    # the prune deletes a row of `answers` 30 days after it was written once its chat is out of the stream, and a Send
    # again stands by its row alone: the row is kept while the chat still stores the message that it sent again, so
    # that the original is never offered, and never typed, a second time (C3.4)
    ctx, d = setup(tmp_path)
    engine, chat_id = held_turn(ctx, d)
    assert calls(ctx, d, (resend_path(chat_id), AGAIN), tick=NOW + 4)[0][0] == 202
    day = 86400
    with txn(ctx.db):  # Done for now, 25 days on: out of the stream, and kept for 30 days more
        put_item(ctx.db, close(get_item(ctx.db, chat_id), "done_for_now", "done_for_now", NOW + 25 * day, ctx.cfg.tz),
                 NOW + 25 * day, ctx.tag_key)
        ctx.db.execute("INSERT INTO answers SELECT device_id, ?, 'message', target, binding_sha256, NULL, state, "
                       "receipt, '{}', NULL, created_at FROM answers WHERE op = 'resend'", (MID,))
    assert prune(ctx.db, NOW + 31 * day) == 0
    assert resend_rows(ctx) == 1  # and a message's row of the same age went, as before
    assert ctx.db.execute("SELECT count(*) FROM answers WHERE op = 'message'").fetchone()[0] == 0
    assert reshaped(ctx, d, engine, NOW + 6, "running")["resend"] is False
    ((status, body),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 0}), tick=NOW + 12)
    assert (status, body["error"]["code"]) == (409, "resend_unavailable")
    assert [turn["event_id"] for turn in submits(ctx)] == [f"app:{d}:{RESEND}"]  # submitted once, to its discussion
    assert agent_deck_sends(ctx) == [] and direct_sends(ctx) == 0             # and never typed by the direct route
    assert prune(ctx.db, NOW + 56 * day) == 1  # the chat goes, its messages with it, and then the row
    assert resend_rows(ctx) == 0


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
    assert (status, body["error"]["code"]) == (409, "resend_unavailable") and len(submits(ctx)) == 1
    assert agent_deck_sends(ctx) == []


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
        # the start read the copy's capabilities again, which this test's launcher does not answer: as approved, with R2
        set_capabilities(ctx, Capabilities(True, True, False, False))
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is True
    assert reshaped(ctx, d, engine, NOW + 6, "waiting")["resend"] is True  # and a reshape leaves it offered
    ((status, got),) = calls(ctx, d, (resend_path(chat_id), {"resend_id": RESEND_2, "hold_ms": 0}), tick=NOW + 8)
    assert status == 202, got
    assert [turn["event_id"] for turn in submits(ctx)] == [f"app:{d}:{RESEND_2}"]
    assert agent_deck_sends(ctx) == [] and reshaped(ctx, d, engine, NOW + 10, "running")["resend"] is False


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


# A stored chat follows the catalog (C1.2, C1.6; design §7.4 step 6, SEC-1). A chat is stamped when it is made, by a
# call or by the fold of a prose question, and no shaper reads a chat of the direct route again: the engine's tick, a
# call that opens the chat and a call that writes into it each read the catalog's row of its session first. So a
# steward's own session's chat is its steward's whoever made it; a chat made with no text path while the catalog
# lacked its session takes the direct route once it is listed; a session regrouped into Positron has its later
# messages withheld; and a prose question waits for its host's first listing.

from agent_inbox.executors.conductor import empty
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.shape.chats import shape_session_chat
from agent_inbox.store import events_after, get_messages, open_items

RAW_PASS = json.loads((FIXTURES / "state_pass.json").read_text())["last_full_monitor_pass"]
HERA_LISTED = {"hera": HostState(True, 0.0, float(NOW))}
BOTH_LISTED = {**HERA_LISTED, "andoria-08": HostState(True, 0.0, float(NOW))}
STEWARDS_PAGE = {"where": "local/conductor-nix-steward", "status": "waiting",
                 "question": "The ledger and the channel disagree about nix-4.\n\nWhich of the two should I trust?"}
REMOTE_PAGE = {"where": "andoria-08/andoria-job", "status": "waiting",
               "question": "The job finished with two warnings.\n\nShall I file them or fix them now?"}
WORKER_PAGE = {"where": "local/ares-pipeline", "status": "waiting",
               "question": "The pipeline is rebuilt.\n\nWhich stage should I run first, and why?"}
RECORDED = {"local/conductor-nix-steward": STEWARD, "andoria-08/andoria-job": REMOTE, "local/ares-pipeline": WORKER}
SECRET = "Positron words that no event may carry."


def a_pass(number, *questions):
    """A scanner's pass that pages `questions` as prose questions, its record naming each fixture session."""
    raw = {**RAW_PASS, "timestamp": f"2026-11-07T14:{20 + number}:40", "questions": list(questions),
           "completed_at": f"2026-11-07T14:{20 + number}:50", "stalled_sessions": [], "steward_alerts": [],
           "errors": [], "actions": [], "session_ids": RECORDED}
    return StateView(number, parse_pass(raw, "America/Los_Angeles"), {}, {})


def tick(ctx, engine, at, *, state=None, sessions=None, hosts=BOTH_LISTED):
    """One tick of `engine` at `at`, its catalog listing `sessions`, the context's own when not given, with `hosts`
    as their listings stand; over the pass `state` when one is given, read as changed, else over none."""
    listed = ctx.catalog.sessions() if sessions is None else sessions
    engine.sources = FakeSources(now=at, router_rows=[], sessions=listed, hosts=hosts, state=state or engine.state,
                                 state_changed=state is not None)
    engine.state = engine.sources.state
    run(engine.tick())


def an_engine(ctx):
    engine = Engine(ctx, FakeSources(now=float(NOW)))
    engine.state = None
    return engine


async def relisted(ctx, hera=lambda row: row, andoria=None):
    """The context's catalog listed again: each of hera's fixture rows as `hera` gives it, and andoria-08 listing
    `andoria`, its andoria-job when not given."""
    worker = next(row for row in LISTED if row["id"] == WORKER)
    theirs = [{**worker, "id": REMOTE, "title": "andoria-job"}] if andoria is None else andoria
    replies = {("list",): [hera(row) for row in LISTED], ("conductor", "status"): STATUS,
               ("remote", "list"): [{"name": "andoria-08"}], ("remote", "sessions"): {"sessions": theirs, "errors": []}}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    await catalog.refresh_local()
    await catalog.refresh_remotes()
    await catalog.refresh_conductors()
    ctx.catalog = catalog


def message_events(ctx, chat_id):
    return [event["data"] for event in events_after(ctx.db, 0, 1000)
            if event["type"] == "message" and event["data"]["chat_id"] == chat_id]


def stewards_asker(ctx):
    asker = get_item(ctx.db, f"chat:{STEWARD}")["asker"]
    return asker["title"], asker["conductor"], asker["steward"], asker["topic"]


def grammar_refusals(ctx, d, chat_id=f"chat:{STEWARD}"):
    """What the steward's chat answers to a line of its answer grammar, to a control, and to an instruction."""
    letter, control, plain = calls(ctx, d, *[(f"/v1/chats/{chat_id}/messages", msg(text, mid)) for text, mid in (
        ("nix-4 a", MID), ("close", "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"),
        ("Trust the ledger.", "5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c"))])
    return [(status, body.get("error", {}).get("code")) for status, body in (letter, control, plain)]


GRAMMAR = [(422, "use_answer_bar"), (422, "confirm_control"), (202, None)]


def test_a_prose_question_of_a_stewards_own_session_makes_the_stewards_chat(tmp_path):
    ctx, d = setup(tmp_path)
    tick(ctx, an_engine(ctx), NOW + 60.0, state=a_pass(1, STEWARDS_PAGE))
    folded = get_item(ctx.db, f"chat:{STEWARD}")
    assert (folded["state"], folded["stream"], folded["chat"]["route"]) == ("open", "rest", "conductor")
    assert folded["ask"] == "Which of the two should I trust?"
    assert stewards_asker(ctx) == ("nix-steward", "nix-steward", "nix-steward", "nix-config")
    assert calls(ctx, d, ("/v1/chats", {"session": STEWARD})) == [(200, {"chat_id": folded["id"], "created": False})]
    assert grammar_refusals(ctx, d) == GRAMMAR


def test_the_fold_and_the_call_make_the_same_stewards_chat(tmp_path):
    ctx, d = setup(tmp_path / "call")
    calls(ctx, d, ("/v1/chats", {"session": STEWARD}))
    by_call = get_item(ctx.db, f"chat:{STEWARD}")
    other, _ = setup(tmp_path / "fold")
    tick(other, an_engine(other), NOW + 60.0, state=a_pass(1, STEWARDS_PAGE))
    by_fold = get_item(other.db, f"chat:{STEWARD}")
    assert by_fold["asker"] == by_call["asker"] and by_fold["positron"] == by_call["positron"]
    assert (by_fold["escapes"], by_fold["chat"]["route"]) == (by_call["escapes"], by_call["chat"]["route"])


def stored_unnamed(ctx, **asker):
    """The steward's chat as a maker that did not know its steward stored it: its session's title, no steward."""
    session = ctx.catalog.session(STEWARD)
    chat = empty(shape_session_chat(STEWARD, session, host="hera", route="conductor", binding=None,
                                    positron_hosts=()), float(NOW))
    chat["asker"].update(asker)
    with txn(ctx.db):
        put_item(ctx.db, chat, float(NOW), ctx.tag_key)
    assert stewards_asker(ctx)[2] is None


@pytest.mark.parametrize("asker", [{}, {"conductor": None}])
def test_a_stewards_chat_stored_without_its_steward_takes_the_grammar_and_is_given_its_name(tmp_path, asker):
    ctx, d = setup(tmp_path)
    stored_unnamed(ctx, **asker)
    assert grammar_refusals(ctx, d) == GRAMMAR
    assert stewards_asker(ctx)[:3] == ("nix-steward", "nix-steward", "nix-steward")  # named at the first call
    tick(ctx, an_engine(ctx), NOW + 5.0)
    assert stewards_asker(ctx) == ("nix-steward", "nix-steward", "nix-steward", "nix-config")


def test_the_tick_names_a_stewards_chat_stored_without_its_steward(tmp_path):
    ctx, d = setup(tmp_path)
    stored_unnamed(ctx)
    tick(ctx, an_engine(ctx), NOW + 5.0)
    assert stewards_asker(ctx) == ("nix-steward", "nix-steward", "nix-steward", "nix-config")
    rev = get_item(ctx.db, f"chat:{STEWARD}")["rev"]
    tick(ctx, an_engine(ctx), NOW + 10.0)
    assert get_item(ctx.db, f"chat:{STEWARD}")["rev"] == rev  # written once


def test_a_chat_whose_asker_names_a_steward_takes_the_grammar_though_the_catalog_lost_its_session(tmp_path):
    # the union at the tap: the stored asker's conductor is of a steward's form, and no row is left to repair it by
    ctx, d = setup(tmp_path)
    stored_unnamed(ctx)
    run(relisted(ctx, hera=lambda row: {**row, "id": "ffffffff-1794000000"} if row["id"] == STEWARD else row))
    assert ctx.catalog.session(STEWARD) is None
    assert grammar_refusals(ctx, d)[:2] == GRAMMAR[:2] and stewards_asker(ctx)[2] is None


def pane_chat(ctx, engine):
    """andoria-job's prose question folded while andoria-08's listing lacks the session: a chat with no text path."""
    hera_only = {sid: s for sid, s in ctx.catalog.sessions().items() if sid != REMOTE}
    tick(ctx, engine, NOW + 60.0, state=a_pass(1, REMOTE_PAGE), sessions=hera_only)
    chat = get_item(ctx.db, f"chat:{REMOTE}")
    assert (chat["chat"]["route"], chat["positron"], chat["marks"]["needs_pane"], chat["escapes"]["chat"]["enabled"],
            chat["asker"]["title"], chat["asker"]["tool"]) == ("pane", True, "Answer at the terminal", False,
                                                               "andoria-job", None)
    return chat


def on_the_direct_route(ctx):
    chat = get_item(ctx.db, f"chat:{REMOTE}")
    return (chat["chat"]["route"], chat["positron"], chat["marks"]["needs_pane"], chat["escapes"]["chat"],
            chat["asker"]["title"], chat["asker"]["tool"], chat["asker"]["group"], chat["asker"]["host"])


DIRECT = ("conductor", False, None, {"enabled": True, "via": "conductor", "reason": None}, "andoria-job", "claude",
          "my-sessions", "andoria-08")


@pytest.mark.parametrize("closed", [False, True])
def test_a_pane_chat_takes_the_direct_route_at_the_first_tick_that_lists_its_session(tmp_path, closed):
    ctx, d = setup(tmp_path)
    engine = an_engine(ctx)
    chat = pane_chat(ctx, engine)
    if closed:
        with txn(ctx.db):
            put_item(ctx.db, close(chat, "resolved_elsewhere", "answered_in_pane", NOW + 70.0, "America/Los_Angeles"),
                     NOW + 70.0, ctx.tag_key)
    tick(ctx, engine, NOW + 75.0)  # no new pass: the listing alone
    assert on_the_direct_route(ctx) == DIRECT
    after = get_item(ctx.db, chat["id"])
    assert (after["state"], after["ask"]) == ("resolved_elsewhere" if closed else "open", chat["ask"])
    ((status, _),) = calls(ctx, d, (f"/v1/chats/{chat['id']}/messages", msg()))
    assert status == 202


def test_a_pane_chat_refuses_text_while_its_session_is_unlisted(tmp_path):
    ctx, d = setup(tmp_path)
    chat = pane_chat(ctx, an_engine(ctx))
    run(relisted(ctx, andoria=[]))
    ((status, body),) = calls(ctx, d, (f"/v1/chats/{chat['id']}/messages", msg()))
    assert (status, body["error"]["code"]) == (422, "needs_pane") and on_the_direct_route(ctx)[0] == "pane"


@pytest.mark.parametrize("call", ["open", "message"])
def test_a_call_gives_a_pane_chat_the_direct_route_before_any_tick(tmp_path, call):
    ctx, d = setup(tmp_path)
    chat = pane_chat(ctx, an_engine(ctx))
    with txn(ctx.db):
        put_item(ctx.db, close(chat, "resolved_elsewhere", "answered_in_pane", NOW + 70.0, "America/Los_Angeles"),
                 NOW + 70.0, ctx.tag_key)
    request = ("/v1/chats", {"session": REMOTE}) if call == "open" else (f"/v1/chats/{chat['id']}/messages", msg())
    ((status, body),) = calls(ctx, d, request)
    assert (status, body.get("created")) == ((200, False) if call == "open" else (202, None))
    assert on_the_direct_route(ctx) == DIRECT


def test_a_prose_question_waits_for_the_first_listing_of_its_host(tmp_path):
    # at a start the remotes are listed after the engine's first tick: folded then, the question would be a chat
    # with no text path, withheld as a Positron item's
    ctx, d = setup(tmp_path)
    idle = {**next(row for row in LISTED if row["id"] == WORKER), "id": REMOTE, "title": "andoria-job",
            "substate": "idle-at-empty-prompt"}  # at its prompt, so that its question is prose once it is listed
    run(relisted(ctx, andoria=[idle]))
    engine = an_engine(ctx)
    hera_only = {sid: s for sid, s in ctx.catalog.sessions().items() if sid != REMOTE}
    tick(ctx, engine, NOW + 60.0, state=a_pass(1, REMOTE_PAGE, STEWARDS_PAGE), sessions=hera_only, hosts=HERA_LISTED)
    assert get_item(ctx.db, f"chat:{REMOTE}") is None  # andoria-08 was never listed: its question waits
    assert get_item(ctx.db, f"chat:{STEWARD}")["stream"] == "rest"  # hera's is folded as ever
    # and nothing stands in for the one that waits: no `page:` item, no other chat
    assert [item["id"] for item in open_items(ctx.db) if item["id"][:4] != "stq:"] == [f"chat:{STEWARD}"]
    tick(ctx, engine, NOW + 65.0, sessions=hera_only, hosts=HERA_LISTED)
    assert get_item(ctx.db, f"chat:{REMOTE}") is None
    tick(ctx, engine, NOW + 70.0)  # the first listing arrives: folded at that tick, with no new pass
    assert on_the_direct_route(ctx) == DIRECT
    (message,) = get_messages(ctx.db, f"chat:{REMOTE}", None, 100)[0]
    assert message["text"] == REMOTE_PAGE["question"] and not message_events(ctx, f"chat:{REMOTE}")[0]["withheld"]
    tick(ctx, engine, NOW + 75.0)
    assert len(get_messages(ctx.db, f"chat:{REMOTE}", None, 100)[0]) == 1


@pytest.mark.parametrize("hosts", [HERA_LISTED, {**HERA_LISTED, "andoria-08": HostState(False, float(NOW), None)}])
def test_a_host_never_listed_holds_its_question_no_longer_than_the_first_round(tmp_path, hosts):
    ctx, d = setup(tmp_path)
    engine = an_engine(ctx)
    hera_only = {sid: s for sid, s in ctx.catalog.sessions().items() if sid != REMOTE}
    tick(ctx, engine, NOW + 60.0, state=a_pass(1, REMOTE_PAGE), sessions=hera_only, hosts=hosts)
    tick(ctx, engine, NOW + 90.0, sessions=hera_only, hosts=hosts)
    assert get_item(ctx.db, f"chat:{REMOTE}") is None  # 30 s on: the remotes' first round may still be out
    tick(ctx, engine, NOW + 95.0, sessions=hera_only, hosts=hosts)
    chat = get_item(ctx.db, f"chat:{REMOTE}")
    assert (chat["chat"]["route"], chat["stream"], chat["positron"]) == ("pane", "rest", True)
    tick(ctx, engine, NOW + 100.0, sessions=hera_only, hosts=hosts)  # folded once, and the pass read no more
    assert len(get_messages(ctx.db, f"chat:{REMOTE}", None, 100)[0]) == 1 and engine._pages_wait is False


def test_a_host_unlisted_after_the_first_round_gets_its_pane_chat_at_once(tmp_path):
    ctx, d = setup(tmp_path)
    engine = an_engine(ctx)
    hera_only = {sid: s for sid, s in ctx.catalog.sessions().items() if sid != REMOTE}
    tick(ctx, engine, float(NOW), sessions=hera_only, hosts=HERA_LISTED)
    tick(ctx, engine, NOW + 60.0, state=a_pass(1, REMOTE_PAGE), sessions=hera_only, hosts=HERA_LISTED)
    assert get_item(ctx.db, f"chat:{REMOTE}")["chat"]["route"] == "pane"


def regrouped(group):
    """The worker's row in `group`, idle at its prompt, so that a question it is paged with is prose."""
    return lambda row: {**row, "group": group, "substate": "idle-at-empty-prompt"} if row["id"] == WORKER else row


@pytest.mark.parametrize("by", ["tick", "open", "message"])
def test_a_chat_follows_its_session_into_positron(tmp_path, by):
    # C1.6: from the regroup on, every message of the chat is stored whole and served withheld
    ctx, d = setup(tmp_path)
    engine = an_engine(ctx)
    chat_id = f"chat:{WORKER}"
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert get_item(ctx.db, chat_id)["positron"] is False
    run(relisted(ctx, hera=regrouped("Positron")))
    if by == "tick":
        tick(ctx, engine, NOW + 5.0)
    elif by == "open":
        calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert get_item(ctx.db, chat_id)["positron"] is (by != "message")
    ((status, _),) = calls(ctx, d, (f"/v1/chats/{chat_id}/messages", msg(SECRET)), tick=NOW + 4)
    assert status == 202 and get_item(ctx.db, chat_id)["positron"] is True
    stored = get_messages(ctx.db, chat_id, None, 100)[0]
    assert [m["text"] for m in stored if m["from"] == "john"] == [SECRET]  # whole in the store
    pushed = message_events(ctx, chat_id)
    assert pushed and all(event["withheld"] and event["text"] is None for event in pushed)
    assert SECRET not in json.dumps(events_after(ctx.db, 0, 1000))


def test_a_reply_and_a_prose_question_after_the_regroup_are_withheld(tmp_path):
    ctx, d = setup(tmp_path)
    engine = an_engine(ctx)
    chat_id = f"chat:{WORKER}"
    calls(ctx, d, ("/v1/chats", {"session": WORKER}), (f"/v1/chats/{chat_id}/messages", msg()), tick=NOW + 4)
    before = len(message_events(ctx, chat_id))
    run(relisted(ctx, hera=regrouped("Positron/kernels")))
    real = ctx.run
    async def replying(argv, **kw):
        if argv[-1] == "transcript" and json.loads(kw["stdin"])["request"]["op"] == "poll":
            return result({"outcome": "completed", "content": SECRET})
        return await real(argv, **kw)
    ctx.run = replying
    tick(ctx, engine, NOW + 60.0)  # the tick that learns of the regroup is the tick that matches the reply
    assert [m["text"] for m in get_messages(ctx.db, chat_id, None, 100)[0] if m["from"] == "agent"] == [SECRET]
    tick(ctx, engine, NOW + 120.0, state=a_pass(1, WORKER_PAGE))  # and then the session's prose question, folded
    assert sorted(m["text"] for m in get_messages(ctx.db, chat_id, None, 100)[0] if m["from"] == "agent") == [
        SECRET, WORKER_PAGE["question"]]
    later = message_events(ctx, chat_id)[before:]
    assert len(later) >= 3 and all(event["withheld"] and event["text"] is None for event in later)
    everything = json.dumps(events_after(ctx.db, 0, 1000))
    assert SECRET not in everything and "Which stage should I run first" not in everything


def test_a_chat_follows_its_session_out_of_positron(tmp_path):
    ctx, d = setup(tmp_path)
    run(relisted(ctx, hera=regrouped("Positron")))
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert get_item(ctx.db, f"chat:{WORKER}")["positron"] is True
    run(relisted(ctx))
    tick(ctx, an_engine(ctx), NOW + 5.0)
    assert get_item(ctx.db, f"chat:{WORKER}")["positron"] is False


def test_a_chat_whose_session_the_catalog_does_not_list_keeps_its_flag(tmp_path):
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    rev = get_item(ctx.db, f"chat:{WORKER}")["rev"]
    tick(ctx, an_engine(ctx), NOW + 5.0, sessions={})
    chat = get_item(ctx.db, f"chat:{WORKER}")
    assert (chat["positron"], chat["rev"]) == (False, rev)


# The conductor that a chat was accepted for (C8.6): by the one evidence rule, never by whatever name a row carried.
# agent-deck 1.16.38 emits neither of these rows: its `remote sessions` rows carry no `conductor_name`, and hera's
# listing omits an empty one. They guard against a later agent-deck that forwards the field.

@pytest.mark.parametrize("session_id,listing", [
    (REMOTE, {"andoria": [{**next(row for row in LISTED if row["id"] == WORKER), "id": REMOTE,
                           "title": "andoria-job", "conductor_name": "andoria-cond"}]}),
    (WORKER, {"hera": lambda row: {**row, "conductor_name": ""} if row["id"] == WORKER else row}),
])
def test_a_row_that_names_a_conductor_it_is_not_still_takes_johns_message(tmp_path, session_id, listing):
    ctx, d = setup(tmp_path)
    run(relisted(ctx, **listing))
    chat_id = f"chat:{session_id}"
    opened, sent = calls(ctx, d, ("/v1/chats", {"session": session_id}), (f"/v1/chats/{chat_id}/messages", msg()),
                         tick=NOW + 4)
    assert (opened[0], sent[0], get_item(ctx.db, chat_id)["chat"]["route"]) == (200, 202, "conductor")
    (row,) = ctx.db.execute("SELECT state FROM conductor_sends").fetchall()
    ((argv, stdin),) = agent_deck_sends(ctx)
    assert (row["state"], stdin, argv[-1]) == ("sent", "Append speed most.", session_id)
    assert (argv[1:3] == ["remote", "andoria-08"]) is (session_id == REMOTE)


def test_a_discussion_chat_that_no_tick_shapes_any_more_follows_its_session_into_positron(tmp_path):
    # a chat that its discussions made, none of them active now: the engine shapes it no more, and its flag still
    # follows the catalog
    ctx, d = setup(tmp_path)
    chat = blank_item(f"chat:{WORKER}", "chat", "discussion")
    chat.update(since=ts(NOW), stream="rest")
    chat["asker"].update(session_id=WORKER, title="ares-pipeline")
    chat["chat"] = {"session_id": WORKER, "route": "discussion", "binding": None, "turn": "john", "live_line": None,
                    "quick_replies": [], "last_agent_at": None, "parked": False}
    with txn(ctx.db):
        put_item(ctx.db, chat, float(NOW), ctx.tag_key)
    run(relisted(ctx, hera=regrouped("Positron")))
    tick(ctx, an_engine(ctx), NOW + 5.0)
    after = get_item(ctx.db, chat["id"])
    assert (after["positron"], after["source"], after["chat"]["route"], after["asker"]["title"]) == (
        True, "discussion", "discussion", "ares-pipeline")  # the flag alone


def test_each_chat_follows_the_catalog_by_its_own_positron_rule(tmp_path):
    # a conductor's or a steward's chat is Positron's by its session's group alone; any other session's by a
    # Positron-only host too (C1.6)
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": STEWARD}), ("/v1/chats", {"session": WORKER}),
          ("/v1/chats", {"session": REMOTE}))
    ctx.cfg = dataclasses.replace(ctx.cfg, positron_hosts=("hera",))
    tick(ctx, an_engine(ctx), NOW + 5.0)
    assert [get_item(ctx.db, f"chat:{sid}")["positron"] for sid in (STEWARD, WORKER, REMOTE)] == [False, True, False]


def sending_again(ctx, d):
    """A discussion's Send again of ORIGINAL in BOUND's chat as a stop leaves one that its applier had moved
    `sending` before any submit: the message RESEND `sending`, its hold applied, no `discussion-call` recorded."""
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    chat_id = f"chat:{BOUND}"
    held_original(ctx, d, chat_id)
    ((_, body),) = calls(ctx, d, (resend_path(chat_id), AGAIN))
    new = message(ctx, RESEND)
    with txn(ctx.db):
        put_message(ctx.db, {**new, "delivery": {**new["delivery"], "state": "sending", "hold_id": None}}, NOW,
                    f"turn:app:{d}:{RESEND}", False)
        ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (body["hold_id"],))
    return chat_id


@pytest.mark.parametrize("by", ["start", "tick"])
def test_a_discussions_send_again_left_sending_is_settled_as_a_discussions_message_never_the_direct_routes(tmp_path, by):
    # its route is its row's: the discussion's settle, from the turn's row and the audit, at a start and at the
    # engine's tick; no `conductor-send` record is made of it, and nothing is submitted or typed
    ctx, d = setup(tmp_path)
    sending_again(ctx, d)
    if by == "start":
        run(startup(ctx))
    else:
        assert run(discussion.settle_left(ctx)) == 1
    settled = message(ctx, RESEND)["delivery"]
    assert (settled["state"], settled["line"]) == ("refused", "Not sent")   # no submit was ever begun for it
    assert submits(ctx) == [] and agent_deck_sends(ctx) == [] and direct_sends(ctx) == 0
    assert records(ctx, "conductor-send") == []

