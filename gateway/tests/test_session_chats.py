# gateway/tests/test_session_chats.py
"""Chats with any session that the catalog lists (phase 2A, Task 5a; the coordinator's ruling 1; C1.2, C3.4, C8.6,
C8.9): `POST /v1/chats` opens an empty chat for hera's sessions and the remotes', its route `discussion` where the
director has bound one, else `conductor`, the direct route; a message on the direct route to a host whose last listing
failed is `host_unreachable`, after the chat's checks and before the text's; a discussion chat takes no text while the
copy lacks R2; and John's message, once it goes `sending`, brings an empty chat into the stream."""
import json

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.launch import LAUNCHER
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.run import RunResult
from agent_inbox.lifecycle import close
from agent_inbox.store import get_item, put_item, txn
from tests.fakes import FIXTURES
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


def direct(calls):
    """A stand-in for `run_json` that notes each call as `(argv, stdin)`: the launcher's `identity` answers with the
    session it is asked of, its `transcript` with a pending read, and agent-deck's send as one typed and submitted. Any
    other call is a KeyError, the test's mistake."""
    async def runner(argv, *, stdin=None, timeout, env=None):
        calls.append((list(argv), stdin))
        if str(LAUNCHER) in argv:
            if argv[-1] == "identity":
                return result({"session": json.loads(stdin)["session"]["id"], "tool": "claude", "thread": "t-1"})
            return result({"outcome": "pending", "state": {"cursor": 1}})
        if "send" in argv:
            return result(SENT)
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
    programs answer as `direct` does."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.calls = []
    ctx.run = direct(ctx.calls)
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
