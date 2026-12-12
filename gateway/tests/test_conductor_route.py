# gateway/tests/test_conductor_route.py
import json
import pytest
from agent_inbox.api.app import build_app
from agent_inbox.executors.conductor import send_argv, match_replies
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, get_messages
from tests.helpers import run, client_for, signed, make_ctx, enrol, fake_runner

NOW = 1794090010
STEWARD_CHAT = "chat:5e6f7a8b-1794003600"
# Amended for the coordinator's ruling on Task 40 (in 40d): agent-deck 1.16.38 answers a submitted send with
# `submitted: true`, the one field it says a caller may trust, and the route reads a send as sent only by it.
SENT = {"success": True, "session_id": "5e6f7a8b-1794003600", "session_title": "conductor-nix-steward",
        "message": "(echoed text)", "tagged": False, "delivery": "submitted", "submitted": True,
        "confirmation": "confirmed"}

def setup(tmp_path, send_reply=SENT):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); d = enrol(ctx); ctx.calls = []
    ctx.run = fake_runner({("session", "send"): send_reply, "transcript": {"outcome": "pending", "state": {"cursor": 1}},
                           "identity": {"session": "5e6f7a8b-1794003600", "tool": "claude"}}, ctx.calls)
    item = blank_item("stq:nix-steward:nix-4", "poll", "steward")
    item.update(since="2026-11-07T22:10:00.000Z", stream="rest")
    item["asker"].update(session_id="5e6f7a8b-1794003600", title="nix-steward", steward="nix-steward", conductor="nix-steward")
    item["native"].update(steward="nix-steward", q_id="nix-4")
    item["escapes"]["chat"] = {"enabled": True, "via": "conductor", "reason": None}  # as the steward shaper gives it
    put_item(ctx.db, item, float(NOW), ctx.tag_key)
    return ctx, d

def post(c, d, path, payload):
    return signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=d + ".sig", scalar=1, created=NOW)

def sends(ctx):
    return [(c[0], c[1]) for c in ctx.calls if "send" in c[0]]

async def open_chat(c, d):
    return await (await post(c, d, "/v1/chats", {"session": "5e6f7a8b-1794003600"})).json()

def test_grammar_line_anywhere_in_message_is_refused(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await open_chat(c, d)) == {"chat_id": STEWARD_CHAT, "created": True}
            r = await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
                           "text": "Thanks.\nnix-4 a", "as_command": False, "confirm": None, "hold_ms": 0})
            assert (r.status, (await r.json())["error"]["code"]) == (422, "use_answer_bar") and sends(ctx) == []
    run(go())

def test_control_needs_confirmation_then_sends_untagged(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            body = {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "text": "pause", "as_command": False, "confirm": None, "hold_ms": 0}
            got = await (await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", body)).json()
            assert got["error"]["args"] == {"control": "pause", "effect": "pause nix-steward: it stops nudging and offering"}
            assert (await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", {**body, "confirm": "pause"})).status == 202
            await ctx.holds.tick(NOW)
            ((argv, stdin),) = sends(ctx)
            # amended for the coordinator's ruling on Task 40 (in 40d): typed now, and only while an input prompt shows
            assert argv[1:] == ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait",
                                "--require-input-prompt", "--", "5e6f7a8b-1794003600"] and stdin == "pause"
            msgs, _ = get_messages(ctx.db, STEWARD_CHAT, None, 10)
            assert msgs[0]["delivery"]["line"] == "Sent; no reply matched yet"
    run(go())

def test_tagged_send_is_uncertain_and_not_resent(tmp_path):
    ctx, d = setup(tmp_path, send_reply={**SENT, "tagged": True})
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
                       "text": "Status, please.", "as_command": False, "confirm": None, "hold_ms": 0})
            await ctx.holds.tick(NOW); await ctx.holds.tick(NOW + 5)
            assert len(sends(ctx)) == 1
            msgs, _ = get_messages(ctx.db, STEWARD_CHAT, None, 10)
            assert msgs[0]["delivery"]["state"] == "held_uncertain"
    run(go())

def test_reply_is_matched_into_the_chat(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
                       "text": "Status, please.", "as_command": False, "confirm": None, "hold_ms": 0})
            await ctx.holds.tick(NOW)
            ctx.run = fake_runner({"transcript": {"outcome": "completed", "content": "All quiet: 1 open, 0 for you."}}, ctx.calls)
            assert await match_replies(ctx, NOW + 30) == 1
            newest = get_messages(ctx.db, STEWARD_CHAT, None, 10)[0][0]
            assert (newest["from"], newest["text"]) == ("agent", "All quiet: 1 open, 0 for you.")
    run(go())

@pytest.mark.parametrize("path,payload,code", [
    ("/v1/items/stq:nix-steward:nix-4/drop", {"display_digest": "x", "confirmed": False, "hold_ms": 0}, "needs_confirmation"),
    ("/v1/stewards/ares-steward/digest", {"hold_ms": 0}, "not_a_steward"),
    ("/v1/decisions/nix-steward/D-9/undo", {"confirmed": True, "hold_ms": 0}, "unknown_decision")])
def test_steward_call_refusals(tmp_path, path, payload, code):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await post(c, d, path, payload)).json())["error"]["code"] == code
    run(go())

@pytest.mark.parametrize("path,payload,text", [
    ("/v1/items/stq:nix-steward:nix-4/more", {"hold_ms": 0}, "nix-4 more"),
    ("/v1/stewards/nix-steward/digest", {"hold_ms": 0}, "digest"),
    ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 0}, "D-1 undo")])
def test_steward_calls_type_the_grammar(tmp_path, path, payload, text):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, path, payload)).status == 202
            await ctx.holds.tick(NOW)
            assert [s[1] for s in sends(ctx)] == [text]
    run(go())


# Beyond the brief: the send's argv and its checks before agent-deck is called; what agent-deck's answer makes of a
# send; the baseline, the prompt and the records; the fresh-context divider; John's message by the conductor route;
# `POST /v1/chats`; More, Drop, Digest and D-n undo, their checks, holds and records; the replies, their chats and the
# engine's tick; and the launcher's `identity`.

import asyncio
import dataclasses
import hashlib
import logging
import sqlite3
import subprocess
import sys
import textwrap

from agent_inbox import ids
from agent_inbox.limits import TYPED_BURST  # the device's burst of typed operations (§13.9; CC-146)
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import send
from agent_inbox.launch import LAUNCHER
from agent_inbox.lifecycle import close, reopen
from agent_inbox.readers.catalog import Catalog
from agent_inbox.readers.run import RunResult
from agent_inbox.routercopy import COPY_KEY
from agent_inbox.sanitize import sanitize
from agent_inbox.store import events_after, get_item, put_message, txn
from tests.fakes import FIXTURES, FakeSources

SID = "5e6f7a8b-1794003600"
STQ = "stq:nix-steward:nix-4"
MID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
OTHER_MID = "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"
IDENTITY = {"session": SID, "tool": "claude", "thread": "native-1"}
PENDING = {"outcome": "pending", "state": {"cursor": 1}}
# typed now, and refused untyped while no input prompt shows (the coordinator's ruling on Task 40, in 40d)
SEND_ARGS = ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait", "--require-input-prompt",
             "--", SID]
DELIVERY_KEYS = ["state", "wait", "line", "hold_id", "due_at", "saved_at", "sent_at", "replied_at", "resend"]  # C2.2
HOLD_KEYS = ["hold_id", "due_at", "op", "target", "answer_id", "message_id", "replayed"]  # C3.1's 202, in its order
SIG_KEYS = ("keyid", "signature", "signature_input", "content_digest")
LISTED = json.loads((FIXTURES / "catalog_list.json").read_text())
STATUS = json.loads((FIXTURES / "conductor_status.json").read_text())


def result(reply) -> RunResult:
    """What a program that exits 0 and prints `reply` as JSON gives the runner."""
    stdout = json.dumps(reply).encode("utf-8")
    return RunResult(0, json.loads(stdout), len(stdout), hashlib.sha256(stdout).hexdigest(), False)


def failed(code, reply=None) -> RunResult:
    """What a program that exits `code` and prints `reply` as JSON gives the runner, which keeps a failed exit's JSON
    (the coordinator's ruling on Task 40, in 40d); one that prints nothing for None."""
    stdout = b"" if reply is None else json.dumps(reply).encode("utf-8")
    data = None if reply is None else json.loads(stdout)
    return RunResult(code, data, len(stdout), hashlib.sha256(stdout).hexdigest(), False)


# agent-deck 1.16.38's JSON error for a session it cannot find, with exit 2, before anything is typed
# (cmd/agent-deck/session_send_cmd.go: `out.Error(errMsg, errCode)` and `exitCLI(2)`; cli_utils.go `ErrorWithData`).
NOT_FOUND = {"success": False, "error": "session not found: 0f0f0f0f-1794000000", "code": "NOT_FOUND"}


def delivery_failed(delivery, error):
    """agent-deck 1.16.38's JSON error for a send that `performSend` did not deliver, exit 1: `jsonFields`' delivery
    fields, the session's two, and `ErrorWithData`'s three, `error` ending with the send's own error."""
    return {"delivery": delivery, "submitted": False, "confirmation": "failed", "session_id": SID,
            "session_title": "conductor-nix-steward", "success": False,
            "error": f"message not submitted to 'conductor-nix-steward': {error}", "code": "DELIVERY_FAILED"}


NO_KEYS_TYPED = "input prompt unavailable; no keys typed"  # the prompt guard's refusal before its first batch


def answering(calls, *, sent=SENT, identity=IDENTITY, transcript=PENDING):
    """A stand-in for `run_json` that records each call as `(argv, stdin)`, answers the launcher's `identity` and
    `transcript` with `identity` and `transcript`, and agent-deck's send with `sent`, a reply or a whole RunResult (an
    exit other than 0, a timeout). Any other call is a KeyError, the test's mistake."""
    async def runner(argv, *, stdin=None, timeout, env=None):
        calls.append((list(argv), stdin))
        if str(LAUNCHER) in argv:
            reply = {"identity": identity, "transcript": transcript}[argv[-1]]
        elif argv[1:3] == ["session", "send"] or argv[3:5] == ["session", "send"]:
            reply = sent
        else:
            raise KeyError(tuple(argv))
        return reply if isinstance(reply, RunResult) else result(reply)
    return runner


def launched(ctx, sub):
    """The launcher's calls of `sub`, each its stdin as JSON."""
    return [json.loads(call[1]) for call in ctx.calls if str(LAUNCHER) in call[0] and call[0][-1] == sub]


def rows(ctx):
    return [dict(row) for row in ctx.db.execute("SELECT * FROM conductor_sends ORDER BY rowid")]


def records(ctx, op):
    found = ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))
    return [json.loads(row["body"]) for row in found]


def messages(ctx, chat_id=STEWARD_CHAT):
    """The chat's messages, oldest first."""
    return list(reversed(get_messages(ctx.db, chat_id, None, 100)[0]))


def answers_row(ctx, d, mid=MID):
    return ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?", (d, mid)).fetchone()


def conductor_row(name, session_id):
    """A conductor as `agent-deck conductor status --json` lists one (u2 F13), its session named."""
    return {**STATUS["conductors"][0], "name": name, "session_id": session_id, "session_title": f"conductor-{name}"}


async def relisted(ctx, conductors=None, others=None, **fields):
    """The context's catalog read again from agent-deck's listing, the steward's session's row with `fields` changed,
    each other row with the fields `others` gives it by its id, and `conductors` in place of the fixture's when
    given."""
    listed = [dict(row, **fields) if row["id"] == SID else dict(row, **(others or {}).get(row["id"], {}))
              for row in LISTED]
    status = {**STATUS, "conductors": STATUS["conductors"] if conductors is None else conductors}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner({("list",): listed, ("conductor", "status"): status}, []))
    await catalog.refresh_local()
    await catalog.refresh_conductors()
    ctx.catalog = catalog


def steward_session(ctx):
    return ctx.catalog.session(SID)


async def chat_message(c, d, text, mid=MID, **kw):
    body = {"message_id": mid, "text": text, "as_command": False, "confirm": None, "hold_ms": 0, **kw}
    return await post(c, d, f"/v1/chats/{STEWARD_CHAT}/messages", body)


def stewards_file(ctx, name, text):
    (ctx.cfg.conductor_dir / "nix-steward" / name).write_text(text)


# The send's argv, and the checks before agent-deck is called (§7.4 step 6).

def test_a_remote_sessions_send_goes_through_its_remote_and_never_waits(tmp_path):
    ctx, _ = setup(tmp_path)
    remote = dataclasses.replace(steward_session(ctx), remote="andoria-08", host="andoria-08")
    assert send_argv(ctx.cfg, remote) == [ctx.cfg.agent_deck, "remote", "andoria-08", *SEND_ARGS]
    assert send_argv(ctx.cfg, steward_session(ctx)) == [ctx.cfg.agent_deck, *SEND_ARGS]
    assert "--wait" not in send_argv(ctx.cfg, remote)


# Amended for phase 2A (C8.6): a session that the catalog shows stopped is `session_stopped`.
@pytest.mark.parametrize("fields,code", [({"status": "stopped"}, "session_stopped"),
                                         ({"status": "error"}, "session_changed"),
                                         ({"id": "0f0f0f0f-1794000000"}, "session_changed")])
def test_a_session_the_catalog_lacks_stopped_or_in_error_is_sent_nothing(tmp_path, fields, code):
    ctx, _ = setup(tmp_path)
    session = steward_session(ctx)
    run(relisted(ctx, **fields))
    got = run(send(ctx, session, "digest", chat_id=STEWARD_CHAT, op="digest"))
    assert (got["state"], got["code"]) == ("refused", code) and ctx.calls == []
    ((row,),) = [rows(ctx)]
    assert (row["send_id"], row["state"], row["baseline"], row["sent_at"], row["prompt"]) == (
        got["send_id"], "refused", None, None, "digest")


@pytest.mark.parametrize("switch,code", [("no_copy", "router_drift"), ("paused", "router_drift"),
                                         ("kill_switch", "not_sent")])
def test_a_send_the_switches_refuse_calls_nothing(tmp_path, switch, code):
    ctx, _ = setup(tmp_path)
    if switch == "no_copy":
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    elif switch == "paused":
        ctx.switches.pause_path("conductor", "router_drift", float(NOW))
    else:
        ctx.cfg.kill_switch_path.touch()
    # amended for the coordinator's ruling of 2026-12-02 (J99): a steward's Digest goes by the gateway's own way now
    # while no copy carries the path, so the write here is one that only the copy carries, a declared poll's label
    got = run(send(ctx, steward_session(ctx), "Yes", chat_id=STEWARD_CHAT, op="answer", item_id="ask:d-1"))
    assert (got["state"], got["code"]) == ("refused", code) and ctx.calls == []
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", code)]


@pytest.mark.parametrize("identity,transcript", [
    ({**IDENTITY, "session": "0a1b2c3d-1794000000"}, PENDING),  # an identity of another session
    ({"error": "no such session"}, PENDING),
    (IDENTITY, {"outcome": "held", "reason": "Conversation changed or completion evidence unavailable"}),
    (IDENTITY, {"outcome": "held", "reason": "launcher_failed"}),
    (IDENTITY, {"outcome": "pending"})])  # a baseline with no state
def test_a_send_whose_identity_or_baseline_cannot_be_had_is_not_made(tmp_path, identity, transcript):
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls, identity=identity, transcript=transcript)
    got = run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    assert (got["state"], got["code"]) == ("refused", "session_changed") and sends(ctx) == []
    assert [r["state"] for r in rows(ctx)] == ["refused"]


def test_a_failed_identity_launch_is_not_made_either(tmp_path):
    ctx, _ = setup(tmp_path)
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        return RunResult(1, None, 0, hashlib.sha256(b"").hexdigest(), False)
    ctx.run = runner
    got = run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    assert (got["state"], got["code"]) == ("refused", "session_changed") and sends(ctx) == []
    assert [call[0][-1] for call in ctx.calls] == ["identity"]


# What agent-deck's answer makes of a send.

@pytest.mark.parametrize("sent,state,code", [
    (SENT, "sent", None),
    ({**SENT, "tagged": True}, "uncertain", None),
    ({"success": True}, "uncertain", None),  # no word that the line went untagged
    # C8.6: `sent` only with `tagged: false`; a reply that leaves the key out says nothing of it, submitted or queued
    ({key: value for key, value in SENT.items() if key != "tagged"}, "uncertain", None),
    ({"success": True, "delivery": "queued", "submitted": False}, "uncertain", None),
    ({**SENT, "tagged": None}, "uncertain", None),
    ({**SENT, "success": False}, "uncertain", None),
    ([SENT], "uncertain", None),  # not C8's object
    (RunResult(None, None, 0, hashlib.sha256(b"").hexdigest(), True), "uncertain", None),  # the timeout
    (RunResult(1, None, 120, "0" * 64, False), "uncertain", None),  # an exit that tells nothing: it may have typed
    # amended for the coordinator's ruling on Task 40 (in 40d): exit 2 with no JSON is uncertain, a panic among them
    (failed(2), "uncertain", None),
    (failed(2, NOT_FOUND), "refused", "not_sent"),  # agent-deck's refusal before it types, its JSON error kept
    (RunResult(None, None, 0, hashlib.sha256(b"").hexdigest(), False), "refused", "not_sent"),  # not started
    # The coordinator's ruling on Task 40 (in 40d): agent-deck 1.16.38's reply, read by `submitted` and `delivery`.
    ({key: value for key, value in SENT.items() if key != "submitted"}, "uncertain", None),  # no word it was taken
    # Phase 2A (C8.6, the coordinator's ruling on queued deliveries): a working Claude session queues the line that it
    # took into its composer for the end of its turn, and the send counts sent, its reply polled.
    ({**SENT, "delivery": "queued", "submitted": False}, "sent", "queued"),
    ({**SENT, "delivery": "delivered", "submitted": False, "confirmation": "unknown"}, "uncertain", None),
    (failed(1, delivery_failed("menu_open", NO_KEYS_TYPED)), "refused", "menu"),  # nothing typed: its own word
    (failed(1, delivery_failed("menu_open", "AskUserQuestion/permission menu open; message not submitted")),
     "uncertain", None),  # a menu that took the keys once they were typed
    (failed(1, delivery_failed("typed_not_submitted", "typed, not submitted: 1 keystroke batch(es) typed before "
                                                      "refusal; pane=\"\"")), "uncertain", None),
    (failed(1, delivery_failed("pane_gone", "target pane is gone; message not submitted")), "uncertain", None),
    (failed(1, delivery_failed("a_later_delivery", NO_KEYS_TYPED)), "uncertain", None),  # a value it does not know
    # The coordinator's ruling on Task 40d (in the final wave): agent-deck 1.16.38's own nothing-typed set, as its queue
    # worker reads it (`notSentDeliveries`), whatever the error; the rest of its deliveries may have typed. Amended for
    # phase 2A (C8.6): each refusal is read for John's line, no input prompt or the send lock held as the session
    # working, and any other blocked composer as a menu or a draft.
    (failed(1, delivery_failed("composer_blocked", NO_KEYS_TYPED)), "refused", "working"),
    (failed(1, delivery_failed("composer_blocked", "composer is not empty; message not submitted")),
     "refused", "menu"),
    (failed(1, delivery_failed("target_busy", "another send holds the session's lock")), "refused", "working"),
    (failed(1, delivery_failed("acceptance_refused", "")), "refused", "working"),
    (failed(1, {**delivery_failed("composer_blocked", "x"), "error": None}), "refused", "menu"),
    (failed(1, delivery_failed("line_too_long", "line of 9000 bytes; message not submitted")), "uncertain", None),
    (failed(1, delivery_failed("queued", NO_KEYS_TYPED)), "uncertain", None),
    (failed(1, {**delivery_failed("composer_blocked", NO_KEYS_TYPED), "success": True}), "uncertain", None),
    (failed(1, NOT_FOUND), "uncertain", None),  # an error that exit 1 gives may follow typing
    (failed(2, {**NOT_FOUND, "delivery": "typed_not_submitted"}), "uncertain", None),  # past the send: a panic
    (failed(2, SENT), "uncertain", None)])  # a success, then exit 2: a panic after the reply
def test_what_agent_deck_answers_decides_the_send_which_is_never_made_again(tmp_path, sent, state, code):
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls, sent=sent)
    got = run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    assert (got["state"], got["code"]) == (state, code) and len(sends(ctx)) == 1
    (row,) = rows(ctx)
    assert (row["send_id"], row["state"], row["sent_at"]) == (got["send_id"], state, NOW if state == "sent" else None)
    assert run(match_replies(ctx, NOW + 5)) == 0 and len(sends(ctx)) == 1  # only a sent row is read, nothing resent


def test_the_send_keeps_its_identity_baseline_and_prompt_and_records_no_text(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    text = "Keep the ledger short, please."
    session = steward_session(ctx)
    got = run(conductor._send(ctx, session.id, text, chat_id=STEWARD_CHAT, op="message", item_id=None, message_id=MID,
                              device_id="7c1e2b9a40d3", hold_id="6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b",
                              conductor=conductor.conductor_name_of(session), host=session.host))
    assert got["state"] == "sent" and ids.UUID4.fullmatch(got["send_id"])
    assert launched(ctx, "identity") == [{"where": "local/conductor-nix-steward", "session": {"id": SID}}]
    (taken,) = launched(ctx, "transcript")
    assert taken["request"] == {"op": "snapshot", "mode": "prompt"} and taken["identity"]["session"] == SID
    assert [call[0][-1] if str(LAUNCHER) in call[0] else "send" for call in ctx.calls] == [
        "identity", "transcript", "send"]  # the identity and the baseline before the send
    (row,) = rows(ctx)
    assert (row["session_id"], row["chat_id"], row["message_id"], row["item_id"], row["op"], row["prompt"]) == (
        SID, STEWARD_CHAT, MID, None, "message", text)
    assert json.loads(row["baseline"]) == {"identity": {"session": SID, "tool": "claude", "thread": "native-1"},
                                           "state": {"cursor": 1}}
    (record,) = records(ctx, "conductor-send")
    assert {k: record[k] for k in ("send_id", "session_id", "chat_id", "target", "send_op", "hold_id", "state", "code",
                                   "device_id", "message_id")} == {
        "send_id": got["send_id"], "session_id": SID, "chat_id": STEWARD_CHAT, "target": STEWARD_CHAT,
        "send_op": "message", "hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "state": "sent", "code": None,
        "device_id": "7c1e2b9a40d3", "message_id": MID}
    assert text not in json.dumps(records(ctx, "conductor-send"))
    assert all(text not in r.getMessage() and "(echoed text)" not in r.getMessage() for r in caplog.records)


@pytest.mark.parametrize("delivery", ["composer_blocked", "target_busy", "acceptance_refused", "menu_open"])
def test_a_send_that_agent_deck_says_it_typed_nothing_of_is_logged_with_its_delivery(tmp_path, caplog, delivery):
    # The coordinator's ruling on Task 40d (in the final wave): the delivery of a refusal before typing is in the log.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls, sent=failed(1, delivery_failed(delivery, NO_KEYS_TYPED)))
    got = run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [{k: v for k, v in e.items() if k != "at"} for e in logged if e["event"] == "send.not_typed"] == [
        {"event": "send.not_typed", "send": got["send_id"], "delivery": delivery}]


def test_a_tagged_send_is_logged_by_its_id_alone(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = setup(tmp_path, send_reply={**SENT, "tagged": True})
    got = run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [{k: v for k, v in e.items() if k != "at"} for e in logged if e["event"] == "send.tagged"] == [
        {"event": "send.tagged", "send": got["send_id"]}]


def test_the_sends_to_one_session_are_made_one_at_a_time(tmp_path):
    ctx, _ = setup(tmp_path)
    started, release, order = asyncio.Event(), asyncio.Event(), []
    async def runner(argv, *, stdin=None, timeout, env=None):
        if str(LAUNCHER) in argv:
            return result({"identity": IDENTITY, "transcript": PENDING}[argv[-1]])
        order.append(("start", stdin))
        if stdin == "first":
            started.set()
            await release.wait()
        order.append(("end", stdin))
        assert timeout == conductor.SEND_TIMEOUT_S
        return result(SENT)
    ctx.run = runner
    async def go():
        first = asyncio.create_task(send(ctx, steward_session(ctx), "first", chat_id=STEWARD_CHAT, op="message"))
        await started.wait()
        second = asyncio.create_task(send(ctx, steward_session(ctx), "second", chat_id=STEWARD_CHAT, op="message"))
        await asyncio.sleep(0.05)
        assert order == [("start", "first")]
        release.set()
        await asyncio.gather(first, second)
    run(go())
    assert order == [("start", "first"), ("end", "first"), ("start", "second"), ("end", "second")]


# The fresh-context divider (§7.7, UX-9).

def test_a_new_conversation_between_two_sends_draws_one_fresh_context_divider(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
        await send(ctx, steward_session(ctx), "first", chat_id=STEWARD_CHAT, op="message")
        assert [m for m in messages(ctx) if m["divider"]] == []
        ctx.run = answering(ctx.calls, identity={**IDENTITY, "thread": "native-2"})
        ctx.clock.advance(60)
        await send(ctx, steward_session(ctx), "second", chat_id=STEWARD_CHAT, op="message")
        ctx.clock.advance(60)
        await send(ctx, steward_session(ctx), "third", chat_id=STEWARD_CHAT, op="message")
    run(go())
    (divider,) = [m for m in messages(ctx) if m["divider"]]
    assert (divider["from"], divider["divider"], divider["text"], divider["at"], divider["withheld"]) == (
        "other", "fresh-context", None, ts(NOW + 60), False)


def test_no_divider_is_drawn_for_a_chat_not_stored_or_a_first_send(tmp_path):
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    run(send(ctx, steward_session(ctx), "first", chat_id=STEWARD_CHAT, op="digest"))
    ctx.run = answering(ctx.calls, identity={**IDENTITY, "thread": "native-2"})
    run(send(ctx, steward_session(ctx), "second", chat_id=STEWARD_CHAT, op="digest"))
    assert messages(ctx) == []


# John's message by the conductor route (C3.4, C2.2, C11.4).

def test_a_sent_message_reads_sent_until_its_reply_and_the_chat_waits_on_the_agent(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            r = await chat_message(c, d, "Status, please.\u200b")
            body = await r.json()
            await ctx.holds.tick(NOW)
            return r.status, body
    status, body = run(go())
    assert status == 202 and list(body) == HOLD_KEYS and (body["op"], body["message_id"]) == ("message", MID)
    (john,) = messages(ctx)
    assert list(john["delivery"]) == DELIVERY_KEYS
    assert (john["from"], john["text"], john["delivery"]["state"], john["delivery"]["line"],
            john["delivery"]["sent_at"], john["delivery"]["resend"]) == (
        "john", "Status, please.", "sent", "Sent; no reply matched yet", ts(NOW), False)
    assert (sends(ctx)[0][1], rows(ctx)[0]["message_id"], rows(ctx)[0]["state"]) == ("Status, please.", MID, "sent")
    assert get_item(ctx.db, STEWARD_CHAT)["chat"]["turn"] == "agent"
    receipt = json.loads(answers_row(ctx, d)["receipt"])
    assert (receipt["state"], receipt["code"], receipt["text"]) == ("sent", None, "Sent; no reply matched yet")
    (record,) = records(ctx, "conductor-send")
    assert (record["send_op"], record["message_id"], record["hold_id"], record["device_id"]) == (
        "message", MID, body["hold_id"], d)


# Amended for phase 2A (C8.6, C11.4): a session that the recheck finds stopped reads `session_stopped`, at the
# recheck's time, with no Send again.
@pytest.mark.parametrize("fields,state,line,resend,code", [
    ({"status": "stopped"}, "session_stopped", "Session stopped 14:20; your message was not sent", False,
     "session_stopped"),
    ({"status": "error"}, "held_unsent", "Held: nothing sent", True, "session_changed"),
    ({"id": "0f0f0f0f-1794000000"}, "held_unsent", "Held: nothing sent", True, "session_changed")])
def test_a_message_whose_session_stopped_during_its_hold_is_held_unsent_with_send_again(tmp_path, fields, state, line,
                                                                                        resend, code):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=3000)).status == 202
            await relisted(ctx, **fields)
            await ctx.holds.tick(NOW + 3)
    run(go())
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["resend"]) == (state, line, resend)
    receipt = json.loads(answers_row(ctx, d)["receipt"])
    assert sends(ctx) == [] and (receipt["state"], receipt["code"]) == (state, code)


OUTPUT = {"success": True, "session_id": "5e6f7a8b-1794003600", "role": "assistant", "content": "Earlier words.",
          "timestamp": "2026-11-07T22:00:00.000Z", "tool": "claude"}  # `session output --json`, before a send


def own_way(ctx, output=OUTPUT, sent=SENT):
    """The context's runner as one that answers what the gateway's own way calls: agent-deck's send with `sent`,
    and its `session output` with `output`; the launcher is given nothing, and a call of it is the test's
    failure."""
    ctx.run = fake_runner({("session", "send"): sent, ("session", "output"): output}, ctx.calls)


def test_a_message_whose_path_was_paused_after_its_acceptance_goes_by_the_gateways_own_way(tmp_path):
    # Amended for J84 (2026-11-30): a message of John's is not refused for want of the copy; the gateway carries it
    # itself. The pause still refuses every other write of the path (below).
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=3000)).status == 202
            ctx.switches.pause_path("conductor", "router_drift", float(NOW))
            own_way(ctx)
            await ctx.holds.tick(NOW + 3)
    run(go())
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"]) == ("sent", "Sent; no reply matched yet")
    assert [stdin for _, stdin in sends(ctx)] == ["Status, please."] and launched(ctx, "identity") == []


def test_the_switches_refuse_a_message_before_it_is_held_and_the_paths_pause_does_not(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            ctx.cfg.kill_switch_path.touch()
            ctx.switches.pause_path("conductor", "router_drift", float(NOW))
            r = await chat_message(c, d, "Status, please.")
            disabled = (r.status, (await r.json())["error"]["code"])
            ctx.cfg.kill_switch_path.unlink()
            # Amended for J84: the path's pause alone refuses no message of John's; it is held, for the own way.
            r = await chat_message(c, d, "Status, please.", hold_ms=3000)
            return disabled, (r.status, (await r.json()).get("message_id"))
    disabled, paused = run(go())
    assert disabled == (503, "writes_disabled") and paused == (202, MID) and ctx.calls == []
    assert [m["delivery"]["state"] for m in messages(ctx)] == ["in_hold"]


def test_an_undone_message_on_the_conductor_route_is_cancelled_and_sent_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            body = await (await chat_message(c, d, "Status, please.", hold_ms=3000)).json()
            r = await signed(c, "DELETE", f"/v1/holds/{body['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
            await ctx.holds.tick(NOW + 3)
    run(go())
    (john,) = messages(ctx)
    assert john["delivery"]["state"] == "cancelled" and sends(ctx) == [] and rows(ctx) == []


@pytest.mark.parametrize("text,kw,code", [("nix-4 B only if CI passes", {}, "use_answer_bar"),
                                          ("digest", {}, "use_answer_bar"),
                                          # read past a leading mark (the coordinator's ruling on Task 35c, in 40d)
                                          ("Status first.\n- nix-4 a", {}, "use_answer_bar"),
                                          ("**nix-4 a**", {}, "use_answer_bar"),
                                          ("Thanks.\nD-3 undo", {}, "confirm_control"),
                                          ("close", {"confirm": "pause"}, "confirm_control"),
                                          ("/compact", {}, "confirm_command")])
def test_a_stewards_chat_holds_its_text_to_the_grammar_on_every_line(tmp_path, text, kw, code):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            r = await chat_message(c, d, text, **kw)
            return r.status, await r.json()
    status, body = run(go())
    assert (status, body["error"]["code"]) == (422, code) and messages(ctx) == []
    if code == "confirm_control" and text == "close":
        assert body["error"]["args"] == {"control": "close", "effect": "close the topic +nix-config"}


def test_a_conductor_that_is_no_steward_takes_text_the_steward_grammar_would_refuse(tmp_path):
    ctx, d = setup(tmp_path)
    # amended for the coordinator's ruling on Task 35c (in 40d): a session is a conductor's by its own conductor_name
    run(relisted(ctx, conductors=[*STATUS["conductors"], conductor_row("director", "0a1b2c3d-1794000000")],
                 others={"0a1b2c3d-1794000000": {"conductor_name": "director"}}))
    director = "chat:0a1b2c3d-1794000000"
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await (await post(c, d, "/v1/chats", {"session": "0a1b2c3d-1794000000"})).json())["created"]
            body = {"message_id": MID, "text": "nix-4 a", "as_command": False, "confirm": None, "hold_ms": 0}
            return (await post(c, d, f"/v1/chats/{director}/messages", body)).status
    assert run(go()) == 202
    chat = get_item(ctx.db, director)
    assert (chat["asker"]["steward"], chat["asker"]["title"], chat["asker"]["conductor"]) == (
        None, "ares-pipeline", "director")


def test_a_positron_conductors_chat_withholds_its_messages_in_every_event(tmp_path):
    ctx, d = setup(tmp_path)
    # the Positron group's session, a conductor's by its own conductor_name (amended for the ruling on Task 35c, 40d)
    run(relisted(ctx, conductors=[conductor_row("director", "9b8a7c6d-1794005000")],
                 others={"9b8a7c6d-1794005000": {"conductor_name": "director"}}))
    chat_id = "chat:9b8a7c6d-1794005000"
    ctx.run = answering(ctx.calls, identity={**IDENTITY, "session": "9b8a7c6d-1794005000"})
    async def go():
        async with client_for(build_app(ctx)) as c:
            await post(c, d, "/v1/chats", {"session": "9b8a7c6d-1794005000"})
            body = {"message_id": MID, "text": "Status, please.", "as_command": False, "confirm": None, "hold_ms": 0}
            assert (await post(c, d, f"/v1/chats/{chat_id}/messages", body)).status == 202
            await ctx.holds.tick(NOW)
        ctx.run = answering(ctx.calls, transcript={"outcome": "completed", "content": "Kernels green."})
        assert await match_replies(ctx, NOW + 30) == 1
    run(go())
    assert get_item(ctx.db, chat_id)["positron"] is True
    sent = [e["data"] for e in events_after(ctx.db, 0, 500) if e["type"] == "message"]
    assert sent and all(m["withheld"] and m["text"] is None for m in sent)
    assert [m["text"] for m in messages(ctx, chat_id)] == ["Status, please.", "Kernels green."]  # stored whole


# `POST /v1/chats` (C3.4, §7.8). Amended for phase 2A (the coordinator's ruling 1; C3.4): any session the catalog
# lists opens its chat, so the refused one is a session it does not list; and the chat made is empty, out of the
# stream (tests/test_session_chats.py).

def test_a_chat_opens_only_a_listed_session_and_is_made_once(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = []
            for payload in ({"session": "0f0f0f0f-1794000000"}, {"session": "nobody"}, {}, {"session": SID},
                            {"session": SID}):
                r = await post(c, d, "/v1/chats", payload)
                got.append((r.status, await r.json()))
            return got
    unavailable, bad, missing, first, second = run(go())
    assert (unavailable[0], unavailable[1]["error"]["code"]) == (422, "chat_unavailable")
    assert (bad[0], bad[1]["error"]["code"], missing[1]["error"]["code"]) == (400, "malformed", "malformed")
    assert (first, second) == ((200, {"chat_id": STEWARD_CHAT, "created": True}),
                               (200, {"chat_id": STEWARD_CHAT, "created": False}))
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["kind"], chat["source"], chat["chat"]["route"], chat["chat"]["turn"], chat["since"], chat["stream"],
            chat["state"], chat["positron"], chat["asker"]["topic"]) == (
        "chat", "conductor", "conductor", "john", ts(NOW), None, "done_for_now", False, "nix-config")
    assert [(r["verdict"], r.get("code"), r["target"], r.get("created")) for r in records(ctx, "chat")] == [
        ("refused", "chat_unavailable", "chat:0f0f0f0f-1794000000", None), ("refused", "malformed", None, None),
        ("refused", "malformed", None, None), ("accepted", None, STEWARD_CHAT, True),
        ("accepted", None, STEWARD_CHAT, False)]
    assert all(r["device_id"] == d and r["keyid"] == d + ".sig" for r in records(ctx, "chat"))


def test_a_stewards_channel_is_served_as_its_topic_only_once_sanitized(tmp_path):
    ctx, d = setup(tmp_path)
    stewards_file(ctx, "TOPIC.md", "# +xoxb-nix-config-topic\n")
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
    run(go())
    topic = get_item(ctx.db, STEWARD_CHAT)["asker"]["topic"]
    assert topic == sanitize("xoxb-nix-config-topic") != "xoxb-nix-config-topic"


def test_chat_on_a_steward_question_makes_the_same_chat_as_post_chats(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await (await post(c, d, f"/v1/items/{STQ}/chat", {})).json()
            again = await open_chat(c, d)
            return first, again
    assert run(go()) == ({"chat_id": STEWARD_CHAT, "created": True}, {"chat_id": STEWARD_CHAT, "created": False})


# More, Drop, Digest and D-n undo (C3.3, C3.4, C8.6).

def item_writes(c, d, item_id):
    """More and Drop on `item_id`, Drop confirmed."""
    drop = {"display_digest": "0" * 64, "confirmed": True, "hold_ms": 0}
    return [post(c, d, f"/v1/items/{item_id}/more", {"hold_ms": 0}), post(c, d, f"/v1/items/{item_id}/drop", drop)]


def test_more_and_drop_take_a_steward_question_that_no_other_write_holds(tmp_path):
    ctx, d = setup(tmp_path)
    other = blank_item("qna:000000000001", "poll", "menu")
    other.update(since="2026-11-07T22:10:00.000Z", stream="rest")
    put_item(ctx.db, other, float(NOW), ctx.tag_key)
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = {}
            for item_id in ("qna:000000000001", "stq:nix-steward:nix-9"):
                got[item_id] = [(r.status, (await r.json())["error"]["code"]) for r in
                                [await w for w in item_writes(c, d, item_id)]]
            stq = get_item(ctx.db, STQ)
            for state in ("held", "sending", "answered", "uncertain"):
                put_item(ctx.db, {**stq, "state": state, "stream": None}, float(NOW), ctx.tag_key)
                got[state] = [(r.status, (await r.json())["error"]["code"]) for r in
                              [await w for w in item_writes(c, d, STQ)]]
            return got
    got = run(go())
    assert got["qna:000000000001"] == [(422, "not_answerable"), (422, "not_answerable")]
    assert got["stq:nix-steward:nix-9"] == [(404, "not_found"), (404, "not_found")]
    for state in ("held", "sending", "answered", "uncertain"):
        assert got[state] == [(409, "already_answered"), (409, "already_answered")]
    assert ctx.calls == [] and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0


def test_drop_needs_its_confirmation_a_ready_steward_and_the_digest_john_read(tmp_path):
    ctx, d = setup(tmp_path)
    digest = get_item(ctx.db, STQ)["display_digest"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            path = f"/v1/items/{STQ}/drop"
            got = []
            for payload in ({"display_digest": digest, "hold_ms": 0}, {"display_digest": digest, "confirmed": "yes",
                            "hold_ms": 0}, {"display_digest": "0" * 64, "confirmed": True, "hold_ms": 0},
                            {"display_digest": None, "confirmed": True, "hold_ms": 0},
                            {"display_digest": digest, "confirmed": True, "hold_ms": -1}):
                r = await post(c, d, path, payload)
                got.append((r.status, (await r.json())["error"]["code"]))
            stewards_file(ctx, "steward-state.json", '{"next_q": 6}')
            r = await post(c, d, path, {"display_digest": digest, "confirmed": True, "hold_ms": 0})
            got.append((r.status, (await r.json())["error"]["code"]))
            stewards_file(ctx, "steward-state.json", '{"next_q": 6, "text_version": 1}')
            r = await post(c, d, path, {"display_digest": digest, "confirmed": True, "hold_ms": 0})
            got.append(r.status)
            await ctx.holds.tick(NOW)
            return got
    assert run(go()) == [(422, "needs_confirmation"), (422, "needs_confirmation"), (409, "item_changed"),
                         (400, "malformed"), (422, "invalid_hold"), (422, "steward_not_ready"), 202]
    assert [s[1] for s in sends(ctx)] == ["nix-4 drop"]
    (row,) = rows(ctx)
    assert (row["op"], row["item_id"], row["chat_id"], row["state"]) == ("drop", STQ, STEWARD_CHAT, "sent")


def test_more_takes_a_steward_question_whose_steward_is_not_ready(tmp_path):
    ctx, d = setup(tmp_path)
    stewards_file(ctx, "steward-state.json", '{"next_q": 6}')
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, f"/v1/items/{STQ}/more", {"hold_ms": 0})).status == 202
            await ctx.holds.tick(NOW)
    run(go())
    assert [s[1] for s in sends(ctx)] == ["nix-4 more"]


def test_a_steward_call_changes_no_item_and_its_hold_and_record_carry_the_request(tmp_path):
    # Drop among them (the coordinator's ruling on Task 34, in 35c)
    ctx, d = setup(tmp_path)
    before = get_item(ctx.db, STQ)
    async def go():
        async with client_for(build_app(ctx)) as c:
            bodies = [await (await post(c, d, path, payload)).json() for path, payload in (
                (f"/v1/items/{STQ}/more", {"hold_ms": 0}),
                (f"/v1/items/{STQ}/drop", {"display_digest": before["display_digest"], "confirmed": True,
                                           "hold_ms": 0}),
                ("/v1/stewards/nix-steward/digest", {"hold_ms": 0}),
                ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 0}))]
            await ctx.holds.tick(NOW)
            return bodies
    more, drop, digest, undo = run(go())
    assert all(list(body) == HOLD_KEYS for body in (more, drop, digest, undo))
    assert [(b["op"], b["target"], b["answer_id"], b["message_id"]) for b in (more, drop, digest, undo)] == [
        ("more", STQ, None, None), ("drop", STQ, None, None), ("digest", STEWARD_CHAT, None, None),
        ("undo-decision", STEWARD_CHAT, None, None)]
    assert get_item(ctx.db, STQ) == before and get_item(ctx.db, STEWARD_CHAT) is None  # the reply begins a chat
    assert [s[1] for s in sends(ctx)] == ["nix-4 more", "nix-4 drop", "digest", "D-1 undo"]
    for op, body, named in (("more", more, {"target": STQ}), ("drop", drop, {"target": STQ}),
                            ("digest", digest, {"steward": "nix-steward"}),
                            ("undo-decision", undo, {"steward": "nix-steward", "decision": "D-1"})):
        (record,) = records(ctx, op)
        assert (record["verdict"], record["hold_id"], record["device_id"]) == ("accepted", body["hold_id"], d)
        assert all(record[k] for k in SIG_KEYS) and all(record[k] == v for k, v in named.items())
    assert [(r["send_op"], r["hold_id"], r["target"]) for r in records(ctx, "conductor-send")] == [
        ("more", more["hold_id"], STQ), ("drop", drop["hold_id"], STQ), ("digest", digest["hold_id"], STEWARD_CHAT),
        ("undo-decision", undo["hold_id"], STEWARD_CHAT)]


def test_an_undone_steward_call_types_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await post(c, d, "/v1/stewards/nix-steward/digest", {"hold_ms": 3000})).json()
            r = await signed(c, "DELETE", f"/v1/holds/{body['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
            await ctx.holds.tick(NOW + 3)
            return body["hold_id"]
    run(go())
    assert sends(ctx) == [] and rows(ctx) == []  # amended for the ruling on Task 34 (in 35c): no `_TYPED` to forget


# One held Digest for a steward (C3.4; the parity pass's Task 7): a Digest asked while one still waits places no
# second hold and is answered with the standing hold's body, so that one `digest` is typed.

DIGEST = "/v1/stewards/nix-steward/digest"


def digest_holds(ctx):
    """Every hold of the op `digest`, oldest first, as `(its id, its device, its state)`."""
    return [tuple(row) for row in ctx.db.execute(
        "SELECT hold_id, device_id, state FROM holds WHERE op = 'digest' ORDER BY rowid")]


def test_a_second_digest_while_one_is_held_places_no_second_hold(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            first, second = [await post(c, d, DIGEST, {"hold_ms": 3000}) for _ in range(2)]
            assert (first.status, second.status) == (202, 202)
            first, second = await first.json(), await second.json()
            held = digest_holds(ctx)
            # five more in the same minute, past the burst of 5 typed operations: none of them spends a token
            more = [await post(c, d, DIGEST, {"hold_ms": 3000}) for _ in range(5)]
            assert [r.status for r in more] == [202] * 5
            assert [(await r.json())["hold_id"] for r in more] == [first["hold_id"]] * 5
            await ctx.holds.tick(NOW + 3)
            return first, second, held
    first, second, held = run(go())
    assert list(second) == HOLD_KEYS and second == first  # the standing hold's body, as it was first given
    assert (first["op"], first["target"], first["due_at"], first["replayed"]) == (
        "digest", STEWARD_CHAT, ts(NOW + 3), False)
    assert held == [(first["hold_id"], d, "held")]
    assert digest_holds(ctx) == [(first["hold_id"], d, "applied")]
    assert [s[1] for s in sends(ctx)] == ["digest"]  # typed once
    assert [(r["hold_id"], r["hold_op"]) for r in records(ctx, "hold-place")] == [(first["hold_id"], "digest")]


def test_a_second_devices_digest_is_answered_with_the_standing_hold(tmp_path):
    ctx, d = setup(tmp_path)
    other = enrol(ctx, 3, 4)
    def asked(c):
        return signed(c, "POST", DIGEST, body=json.dumps({"hold_ms": 5000}).encode(), keyid=other + ".sig", scalar=3,
                      created=NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await (await post(c, d, DIGEST, {"hold_ms": 3000})).json()
            r = await asked(c)
            assert r.status == 202
            second = await r.json()
            # the checks before it are unchanged, and come first: the kill switch refuses it, the hold standing
            # (amended for the coordinator's ruling of 2026-12-02 on J99: a pause of the path refuses no Digest now)
            ctx.cfg.kill_switch_path.touch()
            r = await asked(c)
            paused = (r.status, (await r.json())["error"]["code"])
            ctx.cfg.kill_switch_path.unlink()
            # who may undo the hold is unchanged: the device that placed it, and to any other it is unknown (C3.1)
            r = await signed(c, "DELETE", f"/v1/holds/{first['hold_id']}", keyid=other + ".sig", scalar=3, created=NOW)
            unknown = (r.status, (await r.json())["error"]["code"])
            held = digest_holds(ctx)
            await undo(c, d, first["hold_id"])
            await ctx.holds.tick(NOW + 5)
            return first, second, paused, unknown, held
    first, second, paused, unknown, held = run(go())
    assert second == first and second["due_at"] == ts(NOW + 3)  # the first's due time, not the second's `hold_ms`
    assert paused == (503, "writes_disabled") and unknown == (404, "hold_not_found")
    assert held == [(first["hold_id"], d, "held")]
    assert digest_holds(ctx) == [(first["hold_id"], d, "cancelled")] and sends(ctx) == []
    # each call is recorded as `digest`, with its own device and signature; the second names the hold it was given
    placed, given, refused = records(ctx, "digest")
    assert [(r["verdict"], r["device_id"], r.get("hold_id"), r.get("replayed"), r["steward"])
            for r in (placed, given)] == [("accepted", d, first["hold_id"], None, "nix-steward"),
                                         ("accepted", other, first["hold_id"], True, "nix-steward")]
    assert given["target"] == STEWARD_CHAT and all(given[k] for k in SIG_KEYS)
    assert given["signature"] != placed["signature"]
    assert (refused["verdict"], refused["code"], refused["device_id"]) == ("refused", "writes_disabled", other)


def test_a_digest_after_the_first_fell_due_places_its_own(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await (await post(c, d, DIGEST, {"hold_ms": 3000})).json()
            await ctx.holds.tick(NOW + 3)
            r = await post(c, d, DIGEST, {"hold_ms": 3000})
            assert r.status == 202
            return first, await r.json()
    first, second = run(go())
    assert second["hold_id"] != first["hold_id"] and list(second) == HOLD_KEYS
    assert (second["op"], second["target"], second["replayed"]) == ("digest", STEWARD_CHAT, False)
    assert digest_holds(ctx) == [(first["hold_id"], d, "applied"), (second["hold_id"], d, "held")]
    assert [s[1] for s in sends(ctx)] == ["digest"]  # the first's; the second's waits on its own hold
    assert [r.get("replayed") for r in records(ctx, "digest")] == [None, None]


def test_a_digest_after_an_undo_places_its_own(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await (await post(c, d, DIGEST, {"hold_ms": 3000})).json()
            await undo(c, d, first["hold_id"])
            r = await post(c, d, DIGEST, {"hold_ms": 3000})
            assert r.status == 202
            second = await r.json()
            held = digest_holds(ctx)
            await ctx.holds.tick(NOW + 3)
            return first, second, held
    first, second, held = run(go())
    assert second["hold_id"] != first["hold_id"]
    assert held == [(first["hold_id"], d, "cancelled"), (second["hold_id"], d, "held")]
    assert digest_holds(ctx) == [(first["hold_id"], d, "cancelled"), (second["hold_id"], d, "applied")]
    assert [s[1] for s in sends(ctx)] == ["digest"]  # the second's alone


def test_a_steward_call_that_falls_due_while_writes_are_disabled_types_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await post(c, d, f"/v1/items/{STQ}/more", {"hold_ms": 3000})).json()
            ctx.cfg.kill_switch_path.touch()
            await ctx.holds.tick(NOW + 3)
            return body["hold_id"]
    hold_id = run(go())
    state = ctx.db.execute("SELECT state FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()["state"]
    assert (state, sends(ctx)) == ("dropped", [])  # amended for the ruling on Task 34 (in 35c): no `_TYPED`


@pytest.mark.parametrize("path,payload", [(f"/v1/items/{STQ}/more", {"hold_ms": 0}),
                                          (f"/v1/items/{STQ}/drop", {"confirmed": True, "hold_ms": 0}),
                                          ("/v1/stewards/nix-steward/digest", {"hold_ms": 0}),
                                          ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 0})])
def test_a_steward_call_to_a_steward_with_no_conductor_session_is_chat_unavailable(tmp_path, path, payload):
    ctx, d = setup(tmp_path)
    # Amended for the coordinator's ruling on Task 40d (in the final wave): a conductor's session is found by its own
    # row's `conductor_name` alone, so the steward has none once its row names no conductor, whatever `conductor status`
    # says.
    run(relisted(ctx, conductor_name=None))
    if "/drop" in path:
        payload = {**payload, "display_digest": get_item(ctx.db, STQ)["display_digest"]}
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, path, payload)
            return r.status, (await r.json())["error"]["code"]
    assert run(go()) == (422, "chat_unavailable") and ctx.calls == []


@pytest.mark.parametrize("path,payload", [(f"/v1/items/{STQ}/more", {"hold_ms": 0}),
                                          (f"/v1/items/{STQ}/drop", {"confirmed": True, "hold_ms": 0}),
                                          ("/v1/stewards/nix-steward/digest", {"hold_ms": 0}),
                                          ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 0})])
def test_steward_calls_meet_the_conductor_paths_switches_and_spend_typed_tokens(tmp_path, path, payload):
    ctx, d = setup(tmp_path)  # Drop among them (the coordinator's ruling on Task 34, in 35c)
    if "/drop" in path:
        payload = {**payload, "display_digest": get_item(ctx.db, STQ)["display_digest"]}
    async def held(c):
        # Amended for the parity pass's Task 7: a steward has one held Digest, and one asked while it waits spends
        # no token, so each Digest's hold is undone before the next is asked, which then places and spends its own.
        r = await post(c, d, path, {**payload, "hold_ms": 10_000})
        if "/digest" in path and r.status == 202:
            await undo(c, d, (await r.json())["hold_id"])
        return r.status
    async def go():
        async with client_for(build_app(ctx)) as c:
            # amended for the coordinator's ruling of 2026-12-02 (J99): the path's pause refuses none of them now,
            # the gateway typing the line itself; the kill switch does
            ctx.cfg.kill_switch_path.touch()
            r = await post(c, d, path, payload)
            paused = (r.status, (await r.json())["error"]["code"])
            ctx.cfg.kill_switch_path.unlink()
            statuses = [await held(c) for _ in range(TYPED_BURST + 1)]
            r = await post(c, d, path, payload)
            return paused, statuses, (await r.json())["error"]["code"]
    paused, statuses, last = run(go())
    assert paused == (503, "writes_disabled") and statuses == [202] * TYPED_BURST + [429] and last == "device_rate"


def test_undo_needs_a_steward_a_decision_of_its_own_and_a_confirmation(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = []
            for path, payload in (("/v1/decisions/ares-steward/D-1/undo", {"confirmed": True, "hold_ms": 0}),
                                  ("/v1/decisions/nix-steward/d-1/undo", {"confirmed": True, "hold_ms": 0}),
                                  ("/v1/decisions/nix-steward/D-01/undo", {"confirmed": True, "hold_ms": 0}),
                                  ("/v1/decisions/nix-steward/nix-4/undo", {"confirmed": True, "hold_ms": 0}),
                                  ("/v1/decisions/nix-steward/D-2/undo", {"hold_ms": 0}),
                                  ("/v1/decisions/nix-steward/D-2/undo", {"confirmed": 1, "hold_ms": 0}),
                                  ("/v1/stewards/nix/digest", {"hold_ms": 0})):
                r = await post(c, d, path, payload)
                got.append((r.status, (await r.json())["error"]["code"]))
            return got
    assert run(go()) == [(404, "not_a_steward"), (404, "unknown_decision"), (404, "unknown_decision"),
                         (404, "unknown_decision"), (422, "needs_confirmation"), (422, "needs_confirmation"),
                         (404, "not_a_steward")]
    assert ctx.calls == []
    assert [(r["code"], r.get("steward"), r.get("decision")) for r in records(ctx, "undo-decision")] == [
        ("not_a_steward", "ares-steward", "D-1"), ("unknown_decision", "nix-steward", None),
        ("unknown_decision", "nix-steward", None), ("unknown_decision", "nix-steward", None),
        ("needs_confirmation", "nix-steward", "D-2"), ("needs_confirmation", "nix-steward", "D-2")]
    assert [(r["code"], r.get("steward")) for r in records(ctx, "digest")] == [("not_a_steward", None)]


# Replies (§7.5), their chats (§7.1, §7.3) and the engine's tick (ruling F-10).

def completed(content):
    return {"outcome": "completed", "complete": True, "content": content, "state": {"cursor": 9, "completed": True}}


def sent_message(tmp_path, text="Status, please."):
    """A context whose steward chat holds John's `text`, sent by the conductor route and awaiting its reply."""
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, text)).status == 202
            await ctx.holds.tick(NOW)
    run(go())
    assert rows(ctx)[0]["state"] == "sent"
    return ctx, d


def test_a_reply_is_sanitized_into_the_chat_and_becomes_its_newest_agent_message(tmp_path):
    ctx, d = sent_message(tmp_path)
    reply = "All quiet: 1 open.\u200b Token sk-ant-api03-abcdefghijklmnopqrstuvwx in a log.\n\nShall I pause the topic?"
    ctx.run = answering(ctx.calls, transcript=completed(reply))
    assert run(match_replies(ctx, NOW + 30)) == 1
    john, agent = messages(ctx)
    assert (agent["from"], agent["text"], agent["format"], agent["at"], agent["after_other_input"]) == (
        "agent", sanitize(reply), "markdown", ts(NOW + 30), False)
    assert "sk-ant-api03-abcdefghijklmnopqrstuvwx" not in agent["text"] and "\u200b" not in agent["text"]
    assert agent["ask"] == "Shall I pause the topic?"
    assert (john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["sent_at"],
            john["delivery"]["replied_at"]) == ("replied", None, ts(NOW), ts(NOW + 30))
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == "replied"
    (row,) = rows(ctx)
    assert (row["state"], row["reply_message_id"]) == ("replied", agent["message_id"])
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["since"], chat["chat"]["last_agent_at"], chat["ask"], chat["chat"]["quick_replies"],
            chat["chat"]["turn"], chat["stream"]) == (
        ts(NOW + 30), ts(NOW + 30), "Shall I pause the topic?", ["Yes", "No"], "john", "rest")
    (poll,) = [call for call in launched(ctx, "transcript") if call["request"]["op"] == "poll"]
    assert poll["request"] == {"op": "poll", "state": {"cursor": 1}, "prompt": "Status, please."}
    assert run(match_replies(ctx, NOW + 35)) == 0  # a replied row is read no more


def test_a_pending_poll_keeps_its_new_state_and_the_next_poll_goes_on_from_it(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls, transcript={"outcome": "pending", "state": {"cursor": 5, "prompt": "x"}})
    assert run(match_replies(ctx, NOW + 5)) == 0
    assert json.loads(rows(ctx)[0]["baseline"])["state"] == {"cursor": 5, "prompt": "x"}
    ctx.run = answering(ctx.calls, transcript=completed("Done."))
    assert run(match_replies(ctx, NOW + 10)) == 1
    polls = [call["request"]["state"] for call in launched(ctx, "transcript") if call["request"]["op"] == "poll"]
    assert polls == [{"cursor": 1}, {"cursor": 5, "prompt": "x"}]
    assert json.loads(rows(ctx)[0]["baseline"])["identity"] == IDENTITY  # the identity stays as the send took it


def test_a_poll_the_copy_holds_ends_the_row_and_one_the_launcher_failed_is_read_again(tmp_path):
    ctx, d = sent_message(tmp_path)
    ctx.run = answering(ctx.calls, transcript={"outcome": "held", "reason": "launcher_failed"})
    assert run(match_replies(ctx, NOW + 5)) == 0 and rows(ctx)[0]["state"] == "sent"
    held = {"outcome": "held", "reason": "Conversation changed or completion evidence unavailable: A different human "
                                         "prompt was accepted"}
    ctx.run = answering(ctx.calls, transcript=held)
    # amended for the coordinator's ruling on Task 34 (in 35c): read again a minute after the launcher failed it; and
    # for the ruling on Task 35c (in 40d): a minute of the monotonic clock, which the FakeClock moves only by `advance`
    ctx.clock.advance(65)
    assert run(match_replies(ctx, NOW + 65)) == 0 and rows(ctx)[0]["state"] == "held"
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["sent_at"]) == (
        "held_no_reply", "Held: no reply yet; check the session", ts(NOW))
    assert get_item(ctx.db, STEWARD_CHAT)["chat"]["turn"] == "john"
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == "held_no_reply"
    polls = len(launched(ctx, "transcript"))
    assert run(match_replies(ctx, NOW + 130)) == 0 and len(launched(ctx, "transcript")) == polls  # read no more


THIRD_MID = "6e4f1c3a-0d5f-4b8c-9e3a-4f5a6b7c8d9e"
SUPERSEDED = {"outcome": "held", "reason": "Conversation changed or completion evidence unavailable: A newer human "
                                           "request superseded the watched request"}


def answered(content, request, observed):
    """A completed poll whose copy took the prompt as the request `request`, the newest request that the session took
    before the prompt being `observed` (`observed_request_id`, which the snapshot finds and each poll carries)."""
    return {**completed(content), "request_id": request,
            "state": {"cursor": 9, "completed": True, "observed_request_id": observed}}


def say(ctx, d, text, mid, *, sent=SENT):
    """John's `text` in the steward chat under `mid`, opened first when it is not yet, sent by the conductor route as
    agent-deck answers `sent`."""
    ctx.run = answering(ctx.calls, sent=sent)
    async def go():
        async with client_for(build_app(ctx)) as c:
            if get_item(ctx.db, STEWARD_CHAT) is None:
                await open_chat(c, d)
            assert (await chat_message(c, d, text, mid=mid)).status == 202
            await ctx.holds.tick(NOW)
    run(go())


def replies(ctx):
    """The chat's agent messages, oldest first, as (text, after_other_input)."""
    return [(m["text"], m["after_other_input"]) for m in messages(ctx) if m["from"] == "agent"]


def test_a_reply_after_a_human_request_the_gateway_did_not_send_is_marked_after_other_input(tmp_path):
    ctx, d = setup(tmp_path)
    say(ctx, d, "Status, please.", MID)
    ctx.run = answering(ctx.calls, transcript=answered("Quiet.", "native-1:r1", "native-1:r0"))
    assert run(match_replies(ctx, NOW + 30)) == 1  # the session's first send: nothing of the gateway's came before
    assert json.loads(rows(ctx)[0]["baseline"])["request_id"] == "native-1:r1"
    say(ctx, d, "And the backlog?", OTHER_MID)
    ctx.run = answering(ctx.calls, transcript=answered("Two open.", "native-1:r3", "native-1:r2"))
    assert run(match_replies(ctx, NOW + 60)) == 1  # r2, which the gateway did not send, came between r1 and the prompt
    say(ctx, d, "Thanks.", THIRD_MID)
    ctx.run = answering(ctx.calls, transcript=answered("Welcome.", "native-1:r4", "native-1:r3"))
    assert run(match_replies(ctx, NOW + 90)) == 1  # the newest request before the prompt is the gateway's own
    ctx.run = answering(ctx.calls)
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    ctx.run = answering(ctx.calls, transcript=answered("Digest: quiet.", "native-1:r5", None))
    assert run(match_replies(ctx, NOW + 120)) == 1  # the copy saw no request before the prompt
    assert replies(ctx) == [("Quiet.", False), ("Two open.", True), ("Welcome.", False), ("Digest: quiet.", False)]
    served = [e["data"] for e in events_after(ctx.db, 0, 500) if e["type"] == "message"]  # as the app reads them
    assert [(m["text"], m["after_other_input"]) for m in served if m["from"] == "agent"] == replies(ctx)


@pytest.mark.parametrize("first", ["held", "uncertain", "unreadable"])
def test_a_previous_send_whose_request_is_not_on_record_marks_nothing(tmp_path, first):
    ctx, d = setup(tmp_path)
    say(ctx, d, "Status, please.", MID, sent={**SENT, "tagged": True} if first == "uncertain" else SENT)
    if first == "held":  # held before any poll gave its request: another came first
        held = {"outcome": "held", "reason": "Conversation changed or completion evidence unavailable: A different "
                                             "human prompt was accepted"}
        ctx.run = answering(ctx.calls, transcript=held)
        assert run(match_replies(ctx, NOW + 5)) == 0
    say(ctx, d, "And the backlog?", OTHER_MID)
    if first == "unreadable":
        with txn(ctx.db):
            ctx.db.execute("UPDATE conductor_sends SET state = 'held', baseline = '{' WHERE rowid = 1")
    assert [r["state"] for r in rows(ctx)] == [{"unreadable": "held"}.get(first, first), "sent"]
    ctx.run = answering(ctx.calls, transcript=answered("Two open.", "native-1:r3", "native-1:r2"))
    assert run(match_replies(ctx, NOW + 30)) == 1  # r2 may be the first send's own request: nothing tells
    assert replies(ctx) == [("Two open.", False)]


def test_a_refused_send_typed_nothing_so_the_send_before_it_is_compared(tmp_path):
    ctx, d = setup(tmp_path)
    say(ctx, d, "Status, please.", MID)
    ctx.run = answering(ctx.calls, transcript=answered("Quiet.", "native-1:r1", None))
    assert run(match_replies(ctx, NOW + 30)) == 1
    ctx.run = answering(ctx.calls, sent=failed(2, NOT_FOUND))  # refused before it typed (amended, 40d: its JSON error)
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    assert [(r["state"], r["baseline"] is not None) for r in rows(ctx)] == [("replied", True), ("refused", True)]
    say(ctx, d, "And the backlog?", OTHER_MID)
    ctx.run = answering(ctx.calls, transcript=answered("Two open.", "native-1:r3", "native-1:r2"))
    assert run(match_replies(ctx, NOW + 60)) == 1  # r2 is not r1, the request of the send before the refused one
    assert replies(ctx) == [("Quiet.", False), ("Two open.", True)]


def test_a_request_a_pending_poll_gave_is_kept_and_counts_once_its_send_ends_held(tmp_path):
    ctx, d = setup(tmp_path)
    say(ctx, d, "Status, please.", MID)
    ctx.run = answering(ctx.calls, transcript={"outcome": "pending", "request_id": "native-1:r1",
                                               "state": {"cursor": 5}})
    assert run(match_replies(ctx, NOW + 5)) == 0
    assert json.loads(rows(ctx)[0]["baseline"]) == {"identity": IDENTITY, "state": {"cursor": 5},
                                                    "request_id": "native-1:r1"}
    ctx.run = answering(ctx.calls, transcript={"outcome": "pending", "request_id": None, "state": {"cursor": 6}})
    assert run(match_replies(ctx, NOW + 10)) == 0  # a poll that gives none keeps the request a poll gave
    assert json.loads(rows(ctx)[0]["baseline"]) == {"identity": IDENTITY, "state": {"cursor": 6},
                                                    "request_id": "native-1:r1"}
    ctx.run = answering(ctx.calls, transcript=SUPERSEDED)  # r2 came after the prompt: the copy holds
    assert run(match_replies(ctx, NOW + 15)) == 0 and rows(ctx)[0]["state"] == "held"
    say(ctx, d, "And the backlog?", OTHER_MID)
    ctx.run = answering(ctx.calls, transcript=answered("Two open.", "native-1:r3", "native-1:r2"))
    assert run(match_replies(ctx, NOW + 60)) == 1
    assert replies(ctx) == [("Two open.", True)]


def test_a_completed_poll_with_no_text_ends_the_row_with_no_message(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls, transcript=completed("\u200b\n"))
    assert run(match_replies(ctx, NOW + 5)) == 1
    (john,) = messages(ctx)
    assert john["delivery"]["state"] == "replied" and rows(ctx)[0]["reply_message_id"] is None


def test_one_row_that_cannot_be_read_is_not_the_others(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    with txn(ctx.db):
        ctx.db.execute("UPDATE conductor_sends SET baseline = '{' WHERE rowid = 1")
    ctx.run = answering(ctx.calls, transcript=completed("Digest: 2 open."))
    assert run(match_replies(ctx, NOW + 5)) == 1
    assert [r["state"] for r in rows(ctx)] == ["sent", "replied"]
    logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [e["error"] for e in logged if e["event"] == "conductor.match_failed"] == ["jsondecodeerror"]


def test_with_no_copy_approved_nothing_is_read(tmp_path):
    ctx, _ = sent_message(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    calls = len(ctx.calls)
    assert run(match_replies(ctx, NOW + 5)) == 0 and len(ctx.calls) == calls and rows(ctx)[0]["state"] == "sent"


@pytest.mark.parametrize("path,payload,op", [("/v1/stewards/nix-steward/digest", {"hold_ms": 0}, "digest"),
                                             (f"/v1/items/{STQ}/more", {"hold_ms": 0}, "more")])
def test_a_reply_to_more_or_digest_begins_the_stewards_chat(tmp_path, path, payload, op):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await post(c, d, path, payload)).status == 202
            await ctx.holds.tick(NOW)
        ctx.run = answering(ctx.calls, transcript=completed("nix-4: the pin waits on CI."))
        assert await match_replies(ctx, NOW + 30) == 1
    run(go())
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["source"], chat["state"], chat["stream"], chat["since"], chat["asker"]["steward"],
            chat["asker"]["topic"], chat["chat"]["turn"]) == (
        "conductor", "open", "rest", ts(NOW + 30), "nix-steward", "nix-config", "john")
    (agent,) = messages(ctx)
    assert (agent["from"], agent["text"]) == ("agent", "nix-4: the pin waits on CI.")


@pytest.mark.parametrize("op", ["drop", "undo-decision", "answer"])
def test_a_reply_to_any_other_steward_send_begins_no_chat(tmp_path, op):
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    run(send(ctx, steward_session(ctx), "nix-4 drop", chat_id=STEWARD_CHAT, op=op, item_id=STQ))
    ctx.run = answering(ctx.calls, transcript=completed("applied nix-4 drop at 22:42Z"))
    assert run(match_replies(ctx, NOW + 30)) == 1
    assert get_item(ctx.db, STEWARD_CHAT) is None
    (reply,) = messages(ctx)  # kept for the settle to read, and for the chat when John opens it
    assert reply["text"] == "applied nix-4 drop at 22:42Z" and rows(ctx)[0]["reply_message_id"] == reply["message_id"]
    sent = [e["data"] for e in events_after(ctx.db, 0, 500) if e["type"] == "message"]
    assert sent and all(m["withheld"] for m in sent)  # with no chat stored, the gateway cannot tell it is no Positron's


def test_the_reply_to_johns_message_brings_a_chat_done_for_now_back_unparked(tmp_path):
    ctx, d = sent_message(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, f"/v1/chats/{STEWARD_CHAT}/done", {"hold_ms": 0})
            assert r.status == 202
            await ctx.holds.tick(NOW)
    run(go())
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("done_for_now", None, True)
    ctx.run = answering(ctx.calls, transcript=completed("Paused."))
    assert run(match_replies(ctx, NOW + 30)) == 1
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"], chat["reason"]) == ("open", "rest", False, None)


def test_a_reply_to_a_drop_joins_a_chat_done_for_now_without_bringing_it_back(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
    run(go())
    chat = get_item(ctx.db, STEWARD_CHAT)
    put_item(ctx.db, close(chat, "done_for_now", "done_for_now", float(NOW), ctx.cfg.tz), float(NOW), ctx.tag_key)
    run(send(ctx, steward_session(ctx), "nix-4 drop", chat_id=STEWARD_CHAT, op="drop", item_id=STQ))
    ctx.run = answering(ctx.calls, transcript=completed("applied nix-4 drop at 22:42Z"))
    assert run(match_replies(ctx, NOW + 30)) == 1
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], chat["since"]) == ("done_for_now", None, ts(NOW + 30))
    assert [m["text"] for m in messages(ctx)] == ["applied nix-4 drop at 22:42Z"]


def test_the_chat_waits_on_the_agent_while_any_send_to_it_awaits_its_reply(tmp_path):
    ctx, d = sent_message(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await chat_message(c, d, "And the backlog?", mid=OTHER_MID)).status == 202
            await ctx.holds.tick(NOW)
    run(go())
    assert [r["state"] for r in rows(ctx)] == ["sent", "sent"]
    first, second = rows(ctx)
    async def runner(argv, *, stdin=None, timeout, env=None):  # the first send's reply, the second's still pending
        request = json.loads(stdin)["request"]
        reply = completed("Quiet.") if request["prompt"] == "Status, please." else PENDING
        return result(reply)
    ctx.run = runner
    assert run(match_replies(ctx, NOW + 30)) == 1
    assert [r["state"] for r in rows(ctx)] == ["replied", "sent"]
    assert get_item(ctx.db, STEWARD_CHAT)["chat"]["turn"] == "agent"


def test_the_engines_tick_matches_the_replies_and_wakes_the_streams_for_them(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls, transcript=completed("All quiet."))
    engine = Engine(ctx, FakeSources(now=NOW + 30, stewards={}))
    async def go():
        woken = asyncio.create_task(ctx.bus.wait(30))
        await asyncio.sleep(0)
        await engine.tick()
        await asyncio.wait_for(woken, 1)
    run(go())
    assert messages(ctx)[-1]["text"] == "All quiet." and rows(ctx)[0]["state"] == "replied"
    assert messages(ctx)[-1]["at"] == ts(NOW + 30)  # at the snapshot's time


def test_a_failure_matching_replies_loses_no_tick(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    engine = Engine(ctx, FakeSources(now=NOW + 30, stewards={}))
    async def broken(ctx, now):
        raise sqlite3.OperationalError("database is locked")
    monkeypatch.setattr("agent_inbox.engine.match_replies", broken)
    withdrew = []
    async def withdraw(snap):
        withdrew.append(snap.now)
    engine._withdraw = withdraw
    run(engine.tick())
    assert withdrew == [NOW + 30] and rows(ctx)[0]["state"] == "sent"
    logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [e["error"] for e in logged if e["event"] == "engine.replies_failed"] == ["operationalerror"]


# The launcher's `identity` (C8.3): the copy's own `identity_for`, from agent-deck's own row of the session.

IDENTITY_STUBS = {
    "monitor_sessions.py": textwrap.dedent('''\
        from pathlib import Path
        CWD = Path(__file__).resolve().parent
        STATE = CWD / "state.json"
        LOG = CWD / "task-log.md"
        LISTED = [{"id": "0a1b2c3d-1794000000", "tool": "claude"},
                  {"id": "5e6f7a8b-1794003600", "tool": "claude", "tmux_session": "agentdeck_nix",
                   "claude_session_id": "native-1", "runtime_generation": 7, "command": "export KEY=x && claude"}]
        def load_json_cmd(args, timeout=20):
            assert args == ["agent-deck", "list", "--json"]
            return {"sessions": LISTED}
        def listify(obj):
            return obj["sessions"]
        def id_of(session):
            return str(session.get("id") or "")
        def configured_remote_map():
            return {"andoria-08": {"name": "andoria-08", "host": "andoria-08.lan"}}
        def direct_remote_sessions(remote, cfg):
            if cfg is None:
                return [], [{"where": remote, "error": "unknown remote"}]
            return [{"id": "9b8a7c6d-1794005000", "tool": "codex", "_direct_host": cfg["host"]}], []
        '''),
    "discord_qna.py": "from pathlib import Path\nROOT = Path(__file__).resolve().parent\nDB = ROOT / 'q.sqlite3'\n",
    "direct_threads.py": textwrap.dedent('''\
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "d.sqlite3"
        def identity_for(where, session):
            return {"session": session["id"], "tool": session.get("tool"), "target": session.get("tmux_session"),
                    "thread": session.get("claude_session_id"), "host": session.get("_direct_host"),
                    "remote": where.split("/", 1)[0],
                    "runtime": {"runtime_generation": session.get("runtime_generation")}, "pane": "%1:4242:$1"}
        '''),
}


def identity_launch(tmp_path, payload):
    code = tmp_path / "copy" / "director"
    code.mkdir(parents=True)
    for name, text in IDENTITY_STUBS.items():
        (code / name).write_text(text)
    data = tmp_path / "live"
    data.mkdir()
    return subprocess.run([sys.executable, "-I", "-B", str(LAUNCHER), "--code", str(code), "--data", str(data),
                           "identity"], input=json.dumps(payload), capture_output=True, text=True, timeout=30)


def test_the_launchers_identity_is_the_copys_from_agent_decks_own_row_of_the_session(tmp_path):
    out = identity_launch(tmp_path, {"where": "local/conductor-nix-steward", "session": {"id": SID}})
    assert out.returncode == 0 and json.loads(out.stdout) == {
        "session": SID, "tool": "claude", "target": "agentdeck_nix", "thread": "native-1", "host": None,
        "remote": "local", "runtime": {"runtime_generation": 7}, "pane": "%1:4242:$1"}
    remote = identity_launch(tmp_path / "remote",
                             {"where": "andoria-08/worker", "session": {"id": "9b8a7c6d-1794005000"}})
    assert remote.returncode == 0 and json.loads(remote.stdout)["host"] == "andoria-08.lan"


@pytest.mark.parametrize("payload", [{"where": "local/gone", "session": {"id": "0f0f0f0f-1794000000"}},
                                     {"where": "elsewhere/x", "session": {"id": "9b8a7c6d-1794005000"}}])
def test_the_launchers_identity_for_a_session_not_listed_prints_nothing(tmp_path, payload):
    out = identity_launch(tmp_path, payload)
    assert out.returncode != 0 and out.stdout == ""


# The review of Task 34: the hold of a steward call, or of a chat message, holds no item, so its end, an undo or a drop,
# leaves the item or chat that another write holds meanwhile as that write left it.

from agent_inbox.api import writes
from agent_inbox.model import option

ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"


def answerable(ctx):
    """The test's nix-4 with the options an answer chooses from, stored, open: its display digest."""
    item = get_item(ctx.db, STQ)
    item.update(options=[option("A", "pin"), option("B", "follow unstable")])
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)["display_digest"]


def answer_body(digest, **kw):
    return {"answer_id": ANSWER_ID, "choice": "A", "condition": None, "display_digest": digest, "given_at": ts(NOW),
            "hold_ms": 5000, "outbox": False, "path": "screen", **kw}


async def undo(c, d, hold_id):
    r = await signed(c, "DELETE", f"/v1/holds/{hold_id}", keyid=d + ".sig", scalar=1, created=NOW)
    assert r.status == 200


@pytest.mark.parametrize("op", ["more", "drop"])
@pytest.mark.parametrize("end", ["undo", "kill_switch", "breaker"])
def test_a_steward_calls_end_leaves_its_question_to_the_answer_that_holds_it(tmp_path, monkeypatch, op, end):
    # More or Drop, then an answer to the same question: the call's hold ends without taking effect, by an undo or by
    # its drop at its due time while writes are refused, and the answer's hold, still pending, is the question's.
    ctx, d = setup(tmp_path)
    digest = answerable(ctx)
    carried = []
    async def executor(c, item, answer):  # the steward's executor, Task 35's, as the answer's applier hands it on
        carried.append((item["id"], item["state"], answer["answer_id"], answer["choice"]))
    monkeypatch.setitem(writes._EXECUTORS, "stq", executor)
    async def go():
        async with client_for(build_app(ctx)) as c:
            call = {"hold_ms": 1000} if op == "more" else {"display_digest": digest, "confirmed": True, "hold_ms": 1000}
            placed = await (await post(c, d, f"/v1/items/{STQ}/{op}", call)).json()
            assert (await post(c, d, f"/v1/items/{STQ}/answer", answer_body(digest))).status == 202
            if end == "undo":
                await undo(c, d, placed["hold_id"])
            else:
                if end == "kill_switch":
                    ctx.cfg.kill_switch_path.touch()
                else:
                    for _ in range(3):
                        ctx.switches.note_digest_mismatch(float(NOW))
                await ctx.holds.tick(NOW + 1)  # the call's hold falls due while writes are refused: dropped
                if end == "kill_switch":
                    ctx.cfg.kill_switch_path.unlink()
                else:
                    ctx.switches.reset_breaker(float(NOW + 1), by="terminal")
            held = get_item(ctx.db, STQ)
            assert (held["state"], held["stream"], held["answer"]["choice"], held["answer"]["receipt"]["state"]) == (
                "held", None, "A", "held")
            assert json.loads(answers_row(ctx, d, ANSWER_ID)["receipt"])["state"] == "held"
            await ctx.holds.tick(NOW + 5)
            return placed["hold_id"]
    hold_id = run(go())
    assert carried == [(STQ, "sending", ANSWER_ID, "A")] and sends(ctx) == []  # no `_TYPED` (Task 34's ruling, 35c)
    state = ctx.db.execute("SELECT state FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()["state"]
    assert state == ("cancelled" if end == "undo" else "dropped")


@pytest.mark.parametrize("call", ["digest", "undo-decision", "message"])
@pytest.mark.parametrize("end", ["undo", "kill_switch"])
def test_a_chat_writes_end_leaves_the_chat_to_the_done_for_now_that_holds_it(tmp_path, call, end):
    # Digest, D-n undo or a message to the steward's chat, then Done for now on it: the first write's undo, or its drop
    # when it falls due while writes are refused, leaves the chat held by Done for now, which then takes effect (the
    # coordinator's ruling on Task 34, in 35c: a drop as well as an undo).
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            # Amended for phase 2A (C3.4): the chat that `POST /v1/chats` makes is empty, out of the stream, until the
            # agent writes or John sends; here the agent has written, and Done for now takes a chat in the stream.
            put_item(ctx.db, reopen(get_item(ctx.db, STEWARD_CHAT)), float(NOW), ctx.tag_key)
            if call == "message":
                placed = await (await chat_message(c, d, "Status, please.", hold_ms=3000)).json()
            elif call == "digest":
                placed = await (await post(c, d, "/v1/stewards/nix-steward/digest", {"hold_ms": 3000})).json()
            else:
                placed = await (await post(c, d, "/v1/decisions/nix-steward/D-1/undo",
                                           {"confirmed": True, "hold_ms": 3000})).json()
            assert (await post(c, d, f"/v1/chats/{STEWARD_CHAT}/done", {"hold_ms": 5000})).status == 202
            if end == "undo":
                await undo(c, d, placed["hold_id"])
            else:
                ctx.cfg.kill_switch_path.touch()
                await ctx.holds.tick(NOW + 3)  # the first write falls due while writes are refused: dropped
                ctx.cfg.kill_switch_path.unlink()
            chat = get_item(ctx.db, STEWARD_CHAT)
            assert (chat["state"], chat["stream"]) == ("held", None)  # Done for now's, still
            await ctx.holds.tick(NOW + 5)
            return placed["hold_id"]
    hold_id = run(go())
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], sends(ctx)) == ("done_for_now", None, [])
    state = ctx.db.execute("SELECT state FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()["state"]
    assert state == ("cancelled" if end == "undo" else "dropped")
    if call == "message":
        assert [m["delivery"]["state"] for m in messages(ctx)] == ["cancelled" if end == "undo" else "refused"]


# The review of Task 34: a send cut off between its `sending` row and its settle, by a restart, a crash or the task's
# cancellation, is settled `uncertain` from its row, never sent again: at the engine's next tick while the gateway
# runs, and by the startup's call after a restart (`settle_cut_off`).

UNCERTAIN_LINE = "Held: input may have landed; check the session"


def blocked(ctx, started, release, reply=SENT):
    """A runner whose agent-deck send waits for `release`, `started` set once it is called; the launcher's reads are
    answered at once. Each call is recorded as `answering` records it."""
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        if str(LAUNCHER) in argv:
            return result({"identity": IDENTITY, "transcript": PENDING}[argv[-1]])
        started.set()
        await release.wait()
        return reply if isinstance(reply, RunResult) else result(reply)
    return runner


async def cut_off(task):
    """Cancel `task`, a tick of the holds whose send waits on agent-deck, as a shutdown would, and wait for it."""
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


@pytest.mark.parametrize("by", ["tick", "startup"])
def test_a_message_cut_off_before_its_settle_is_settled_uncertain_and_never_sent_again(tmp_path, by):
    ctx, d = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            body = await (await chat_message(c, d, "Status, please.", hold_ms=3000)).json()
            applying = asyncio.create_task(ctx.holds.tick(NOW + 3))
            await started.wait()
            assert await match_replies(ctx, NOW + 5) == 0  # in flight, its call awaited: left to its send
            assert ([r["state"] for r in rows(ctx)], messages(ctx)[0]["delivery"]["state"]) == (["sending"], "sending")
            await cut_off(applying)
            assert [r["state"] for r in rows(ctx)] == ["sending"]  # nothing settled it
            if by == "tick":
                assert await match_replies(ctx, NOW + 10) == 0
            else:  # a new process knows no flight: the device and the hold come from the message and its answer row
                assert conductor._FLIGHTS.pop(rows(ctx)[0]["send_id"]).awaited is False
                assert conductor.settle_cut_off(ctx, NOW + 10) == 1
                assert conductor.settle_cut_off(ctx, NOW + 11) == 0  # once
            return body["hold_id"]
    hold_id = run(go())
    (row,) = rows(ctx)
    assert (row["state"], row["sent_at"]) == ("uncertain", None)
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["sent_at"]) == (
        "held_uncertain", UNCERTAIN_LINE, None)
    receipt = json.loads(answers_row(ctx, d)["receipt"])
    assert (receipt["state"], receipt["code"], receipt["text"]) == ("held_uncertain", None, UNCERTAIN_LINE)
    (record,) = records(ctx, "conductor-send")
    assert {k: record[k] for k in ("send_id", "state", "code", "send_op", "message_id", "device_id", "hold_id")} == {
        "send_id": row["send_id"], "state": "uncertain", "code": "cut_off", "send_op": "message", "message_id": MID,
        "device_id": d, "hold_id": hold_id}
    assert get_item(ctx.db, STEWARD_CHAT)["chat"]["turn"] == "john" and len(sends(ctx)) == 1


@pytest.mark.parametrize("by", ["tick", "restart"])
def test_a_steward_call_cut_off_before_its_settle_is_recorded_as_far_as_its_row_tells(tmp_path, by):
    # While the gateway runs, the record names the call's hold and device as the send knew them; after a restart the
    # row alone is read, and it names both (amended for the coordinator's ruling on Task 34, in 35c: schema version 4).
    ctx, d = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await post(c, d, "/v1/stewards/nix-steward/digest", {"hold_ms": 3000})).json()
            applying = asyncio.create_task(ctx.holds.tick(NOW + 3))
            await started.wait()
            await cut_off(applying)
            if by == "restart":
                conductor._FLIGHTS.pop(rows(ctx)[0]["send_id"])
            assert await match_replies(ctx, NOW + 10) == 0
            return body["hold_id"]
    hold_id = run(go())
    assert [r["state"] for r in rows(ctx)] == ["uncertain"] and messages(ctx) == []
    (record,) = records(ctx, "conductor-send")
    assert (record["state"], record["code"], record["send_op"], record["target"]) == (
        "uncertain", "cut_off", "digest", STEWARD_CHAT)
    assert (record["hold_id"], record["device_id"]) == (hold_id, d)


def test_a_send_whose_call_fails_after_its_row_is_settled_uncertain_at_the_next_tick(tmp_path):
    ctx, d = setup(tmp_path)
    async def runner(argv, *, stdin=None, timeout, env=None):
        if str(LAUNCHER) in argv:
            return result({"identity": IDENTITY, "transcript": PENDING}[argv[-1]])
        raise OSError("a runner fault")
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=3000)).status == 202
            await ctx.holds.tick(NOW + 3)  # the applier fails: the hold's record says so, and the row is cut off
            assert [r["state"] for r in rows(ctx)] == ["sending"]
            assert await match_replies(ctx, NOW + 5) == 0
    run(go())
    assert [r["state"] for r in rows(ctx)] == ["uncertain"]
    assert messages(ctx)[0]["delivery"]["state"] == "held_uncertain"
    assert [r["code"] for r in records(ctx, "hold-uncertain")] == ["oserror"]


def test_a_send_its_runner_has_not_given_back_past_its_timeout_is_cut_off_and_its_late_answer_changes_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    limit = conductor.SEND_TIMEOUT_S + conductor.CUT_OFF_GRACE_S
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=0)).status == 202
            applying = asyncio.create_task(ctx.holds.tick(NOW))
            await started.wait()
            # past the timeout, the runner kills and reaps agent-deck within the grace: the send is left to it
            # (amended for the coordinator's ruling on Task 34, in 35c: the age is the monotonic clock's)
            ctx.clock.advance(conductor.SEND_TIMEOUT_S + 1)
            assert await match_replies(ctx, NOW + conductor.SEND_TIMEOUT_S + 1) == 0
            assert rows(ctx)[0]["state"] == "sending"
            ctx.clock.advance(limit - conductor.SEND_TIMEOUT_S - 1)
            assert await match_replies(ctx, NOW + limit) == 0 and rows(ctx)[0]["state"] == "sending"
            ctx.clock.advance(1)
            assert await match_replies(ctx, NOW + limit + 1) == 0 and rows(ctx)[0]["state"] == "uncertain"
            release.set()  # agent-deck answers at last, `sent`: the cut-off stands
            await applying
    run(go())
    (row,) = rows(ctx)
    assert (row["state"], row["sent_at"]) == ("uncertain", None)
    assert messages(ctx)[0]["delivery"]["state"] == "held_uncertain"
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("uncertain", "cut_off")]
    assert run(match_replies(ctx, NOW + limit + 30)) == 0 and len(sends(ctx)) == 1


def test_a_send_settled_in_flight_leaves_nothing_to_cut_off(tmp_path):
    ctx, d = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=0)).status == 202
            applying = asyncio.create_task(ctx.holds.tick(NOW))
            await started.wait()
            release.set()
            await applying
    run(go())
    assert [r["state"] for r in rows(ctx)] == ["sent"] and conductor.settle_cut_off(ctx, NOW + 3600) == 0
    assert messages(ctx)[0]["delivery"]["state"] == "sent"
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("sent", None)]


def test_a_send_cut_off_before_its_baseline_is_not_sent_since_agent_deck_was_never_called(tmp_path):
    # The send's row is written before anything is awaited, so a cut-off while it takes the identity is settled too.
    ctx, d = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    async def runner(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        if argv[-1] == "identity":
            started.set()
            await release.wait()
        return result({"identity": IDENTITY, "transcript": PENDING}.get(argv[-1], SENT))
    ctx.run = runner
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=3000)).status == 202
            applying = asyncio.create_task(ctx.holds.tick(NOW + 3))
            await started.wait()
            assert [(r["state"], r["baseline"]) for r in rows(ctx)] == [("sending", None)]
            assert await match_replies(ctx, NOW + 600) == 0 and rows(ctx)[0]["state"] == "sending"  # still awaited
            await cut_off(applying)
            assert await match_replies(ctx, NOW + 601) == 0
    run(go())
    (row,) = rows(ctx)
    assert (row["state"], row["baseline"], row["sent_at"]) == ("refused", None, None) and sends(ctx) == []
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"]) == ("refused", "Not sent")
    receipt = json.loads(answers_row(ctx, d)["receipt"])
    assert (receipt["state"], receipt["code"]) == ("refused", "not_sent")
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "cut_off")]


def test_the_time_limit_counts_from_agent_decks_call_so_a_send_waiting_for_its_session_is_left_to_it(tmp_path):
    ctx, _ = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    limit = conductor.SEND_TIMEOUT_S + conductor.CUT_OFF_GRACE_S
    async def go():
        first = asyncio.create_task(send(ctx, steward_session(ctx), "first", chat_id=STEWARD_CHAT, op="digest"))
        await started.wait()
        second = asyncio.create_task(send(ctx, steward_session(ctx), "second", chat_id=STEWARD_CHAT, op="digest"))
        await asyncio.sleep(0.05)
        assert [(r["state"], r["baseline"] is None) for r in rows(ctx)] == [("sending", False), ("sending", True)]
        ctx.clock.advance(limit + 1)  # amended for the ruling on Task 34 (in 35c): the monotonic clock's age
        assert conductor.settle_cut_off(ctx, NOW + limit + 1) == 1  # the first, called that long ago
        assert [r["state"] for r in rows(ctx)] == ["uncertain", "sending"]
        release.set()
        return await asyncio.gather(first, second)
    first, second = run(go())
    assert (first["state"], second["state"]) == ("uncertain", "sent")
    assert [s[1] for s in sends(ctx)] == ["first", "second"]


def test_a_send_whose_row_was_settled_while_it_waited_for_its_session_is_never_made(tmp_path):
    ctx, _ = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    async def go():
        first = asyncio.create_task(send(ctx, steward_session(ctx), "first", chat_id=STEWARD_CHAT, op="digest"))
        await started.wait()
        second = asyncio.create_task(send(ctx, steward_session(ctx), "second", chat_id=STEWARD_CHAT, op="digest"))
        await asyncio.sleep(0.05)
        with txn(ctx.db):  # as another settle would leave it while the second send waits for the session's lock
            ctx.db.execute("UPDATE conductor_sends SET state = 'refused' WHERE rowid = 2")
        release.set()
        return await asyncio.gather(first, second)
    first, second = run(go())
    assert (first["state"], second["state"]) == ("sent", "refused")
    assert [s[1] for s in sends(ctx)] == ["first"] and records(ctx, "conductor-send")[-1]["send_op"] == "digest"
    assert len(records(ctx, "conductor-send")) == 1  # the second's settle was the other settle's, not its own


def test_a_send_whose_write_is_no_longer_wanted_once_it_has_its_session_types_nothing(tmp_path, caplog):
    # The review of Task 35c: the caller's `wanted` is read once the send has its session's lock, in the transaction
    # that would keep its baseline, just before agent-deck is called, so that a write settled while the send waited
    # behind another is typed by no one; and a send is `in_call` only while agent-deck is called for it, within its
    # bound.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    limit = conductor.SEND_TIMEOUT_S + conductor.CUT_OFF_GRACE_S
    still, read = [True], []
    def wanted(db):
        read.append(db.in_transaction)
        return still[0]
    async def go():
        first = asyncio.create_task(send(ctx, steward_session(ctx), "first", chat_id=STEWARD_CHAT, op="digest"))
        await started.wait()
        second = asyncio.create_task(send(ctx, steward_session(ctx), "nix-4 A", chat_id=STEWARD_CHAT, op="answer",
                                          item_id=STQ, wanted=wanted))
        await asyncio.sleep(0.05)
        send_ids = [r["send_id"] for r in rows(ctx)]
        assert (read, conductor.in_call(ctx, send_ids[0]), conductor.in_call(ctx, send_ids[1])) == ([], True, False)
        ctx.clock.advance(limit)
        assert conductor.in_call(ctx, send_ids[0])  # at its call's bound, still within it
        ctx.clock.advance(1)
        assert not conductor.in_call(ctx, send_ids[0])  # past it: `settle_cut_off`'s to settle
        still[0] = False  # as the engine settles the answer while its send waits for the session's lock
        release.set()
        return send_ids, await asyncio.gather(first, second)
    send_ids, (first, second) = run(go())
    assert (first["state"], second["state"], second["code"]) == ("sent", "refused", "not_sent")
    assert (read, [s[1] for s in sends(ctx)]) == ([True], ["first"])  # read once, in that transaction; nothing typed
    assert [(r["state"], r["baseline"] is None) for r in rows(ctx)] == [("sent", False), ("refused", True)]
    assert [(r["send_op"], r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [
        ("digest", "sent", None), ("answer", "refused", "not_sent")]
    assert not any(conductor.in_call(ctx, send_id) for send_id in send_ids)  # each settled
    assert "conductor.not_wanted" in caplog.text


def test_a_message_settled_elsewhere_while_its_send_was_in_flight_keeps_what_it_was_given(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=0)).status == 202
            applying = asyncio.create_task(ctx.holds.tick(NOW))
            await started.wait()
            (john,) = messages(ctx)
            source = ctx.db.execute("SELECT source_key FROM messages WHERE message_id = ?", (MID,)).fetchone()[0]
            elsewhere = {**john["delivery"], "state": "session_stopped",
                         "line": "Session stopped 14:40; sent; no reply"}
            with txn(ctx.db):
                put_message(ctx.db, {**john, "delivery": elsewhere}, float(NOW), source, False)
            release.set()
            await applying
            return elsewhere
    elsewhere = run(go())
    assert rows(ctx)[0]["state"] == "sent" and messages(ctx)[0]["delivery"] == elsewhere
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == "sending"  # as the applier left it
    logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [e["message"] for e in logged if e["event"] == "conductor.settled_elsewhere"] == [MID]


# The coordinator's rulings on Task 34 (applied in Task 35c): the replies' polls are bounded, a reply waited for an hour
# ends the row held, and a launcher that keeps failing is tried once a minute; a steward call's text is made when its
# hold falls due; the fresh-context divider stands before John's message; the copy's files are checked at the call;
# the flight's age is the monotonic clock's; and a send's row names its hold and its device.

from agent_inbox.clock import parse_ts
from tests.helpers import ApprovedCopy


def polls(ctx):
    return [call for call in launched(ctx, "transcript") if call["request"]["op"] == "poll"]


def test_the_sent_rows_are_polled_two_at_a_time(tmp_path):
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    for text in ("first", "second", "third"):
        run(send(ctx, steward_session(ctx), text, chat_id=STEWARD_CHAT, op="digest"))
    assert [r["state"] for r in rows(ctx)] == ["sent"] * 3
    flying, peak, prompts = [0], [0], []
    async def runner(argv, *, stdin=None, timeout, env=None):
        flying[0] += 1
        peak[0] = max(peak[0], flying[0])
        prompt = json.loads(stdin)["request"]["prompt"]
        prompts.append(prompt)
        await asyncio.sleep(0.02 if prompt == "first" else 0.01)  # the first send's poll comes back last
        flying[0] -= 1
        return result(completed(f"reply to {prompt}"))
    ctx.run = runner
    assert run(match_replies(ctx, NOW + 5)) == 3
    assert peak[0] == 2 and sorted(prompts) == ["first", "second", "third"]
    # the replies are written in the order of their sends, whichever poll came back first
    assert [m["text"] for m in messages(ctx)] == ["reply to first", "reply to second", "reply to third"]


def test_a_row_with_no_reply_an_hour_after_its_send_ends_held(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)  # every poll pending
    assert run(match_replies(ctx, NOW + 3600)) == 0 and rows(ctx)[0]["state"] == "sent"  # an hour, not past it
    assert run(match_replies(ctx, NOW + 3660)) == 0 and rows(ctx)[0]["state"] == "held"
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"]) == (
        "held_no_reply", "Held: no reply yet; check the session")
    logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [e["send"] for e in logged if e["event"] == "conductor.no_reply"] == [rows(ctx)[0]["send_id"]]
    count = len(polls(ctx))
    # amended for M22 of the whole-branch review: polled again only five minutes on (`test_a_reply_that_comes_after_
    # the_hour_still_joins_the_chat`), so not here, 40 s after the hour's last poll
    assert run(match_replies(ctx, NOW + 3700)) == 0 and len(polls(ctx)) == count


def ticked_at(ctx, at):
    """The replies matched at NOW + `at`, the context's clock, its monotonic reading with it, advanced there first."""
    ctx.clock.advance(NOW + at - ctx.clock.now())
    return run(match_replies(ctx, ctx.clock.now()))


def test_a_poll_the_launcher_failed_is_made_again_once_a_minute(tmp_path):
    # Amended for the coordinator's ruling on Task 35c (in 40d): the minute is the monotonic clock's, which the
    # FakeClock moves only by `advance`.
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls, transcript={"outcome": "held", "reason": "launcher_failed"})
    for at in (5, 10, 30, 64):
        assert ticked_at(ctx, at) == 0
    assert len(polls(ctx)) == 1 and rows(ctx)[0]["state"] == "sent"
    assert ticked_at(ctx, 65) == 0 and len(polls(ctx)) == 2  # a minute after the failure
    ctx.run = answering(ctx.calls, transcript=completed("Back."))
    assert ticked_at(ctx, 100) == 0  # 35 s after the second failure: not yet
    assert ticked_at(ctx, 125) == 1 and rows(ctx)[0]["state"] == "replied"


# The coordinator's rulings on Task 35c (applied in Task 40d): a failed poll is paced on the monotonic clock; the hour
# bounds every row not yet settled, a reply whose chat cannot be begun among them; the handler of `POST /v1/chats` no
# longer shadows the executor's `open_chat`; and a session is a conductor's by one evidence rule, its own
# `conductor_name`, which `conductor_of` and the engine's `_steward_session` share.

from agent_inbox.api import chats as chats_api
from agent_inbox.engine import _steward_session
from agent_inbox.executors.conductor import conductor_name_of, conductor_of


def test_a_failed_poll_is_paced_on_the_monotonic_clock_across_a_backward_step_of_the_wall_clock(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls, transcript={"outcome": "held", "reason": "launcher_failed"})
    assert ticked_at(ctx, 5) == 0 and len(polls(ctx)) == 1
    ctx.clock.t -= 600  # the wall clock steps back, as an NTP step does; the monotonic clock does not
    ctx.clock.advance(59)
    assert run(match_replies(ctx, ctx.clock.now())) == 0 and len(polls(ctx)) == 1  # 59 s since the failure
    ctx.clock.advance(1)
    assert run(match_replies(ctx, ctx.clock.now())) == 0 and len(polls(ctx)) == 2  # a minute, whatever the wall says


def test_a_reply_whose_chat_cannot_be_begun_ends_held_after_the_hour_logged_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    run(relisted(ctx, conductors=[], conductor_name=None))  # no conductor named for the session any more
    ctx.run = answering(ctx.calls, transcript=completed("Digest: quiet."))
    for at in (30, 1800, 3600):  # the reply waits for its chat, for the hour
        assert ticked_at(ctx, at) == 0 and rows(ctx)[0]["state"] == "sent"
    assert ticked_at(ctx, 3601) == 0 and rows(ctx)[0]["state"] == "held"
    assert get_item(ctx.db, STEWARD_CHAT) is None and messages(ctx) == []
    logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [e["send"] for e in logged if e["event"] == "conductor.no_chat"] == [rows(ctx)[0]["send_id"]]  # once
    count = len(polls(ctx))
    assert ticked_at(ctx, 3700) == 0 and len(polls(ctx)) == count  # read no more


def test_the_handler_of_post_chats_does_not_shadow_the_executors_open_chat(tmp_path):
    ctx, _ = setup(tmp_path)
    (route,) = [route for route in chats_api.routes(ctx) if route.path == "/v1/chats"]
    assert route.handler.__name__ == "chat" and chats_api.open_chat is conductor.open_chat  # named for its record


def test_a_session_is_a_conductors_by_its_own_conductor_name_alone(tmp_path):
    ctx, _ = setup(tmp_path)
    steward = steward_session(ctx)
    assert conductor_name_of(steward) == "nix-steward"
    assert conductor_name_of(dataclasses.replace(steward, remote="andoria-08", host="andoria-08")) is None
    assert conductor_name_of(dataclasses.replace(steward, conductor_name=None)) is None
    assert conductor_name_of(None) is None
    run(relisted(ctx, conductors=[]))  # `conductor status` names it no longer: its own name is the evidence
    assert conductor_of(ctx, SID) == ("nix-steward", ctx.catalog.session(SID))
    assert _steward_session("nix-steward", ctx.catalog.sessions()) == ctx.catalog.session(SID)
    run(relisted(ctx, conductor_name=None))  # `conductor status` names it, but its own row names no conductor
    assert conductor_of(ctx, SID) is None and _steward_session("nix-steward", ctx.catalog.sessions()) is None
    assert conductor_of(ctx, "0a1b2c3d-1794000000") is None  # a worker names no conductor of its own


def test_a_steward_calls_text_is_made_from_its_op_and_target_when_its_hold_falls_due(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path, payload in ((f"/v1/items/{STQ}/more", {"hold_ms": 3000}),
                                  (f"/v1/items/{STQ}/drop", {"display_digest": get_item(ctx.db, STQ)["display_digest"],
                                                             "confirmed": True, "hold_ms": 3000}),
                                  ("/v1/stewards/nix-steward/digest", {"hold_ms": 3000}),
                                  ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 3000})):
                assert (await post(c, d, path, payload)).status == 202
            await ctx.holds.tick(NOW + 3)
    run(go())
    assert not hasattr(conductor, "_TYPED")  # nothing of the call is kept in the process
    assert [s[1] for s in sends(ctx)] == ["nix-4 more", "nix-4 drop", "digest", "D-1 undo"]
    notes = [tuple(row) for row in ctx.db.execute("SELECT op, note FROM holds ORDER BY rowid")]
    # amended for the whole-branch review's F7: a Digest's and a D-n undo's hold names the steward it was accepted for
    assert notes == [("more", None), ("drop", None), ("digest", "nix-steward"), ("undo-decision", "nix-steward D-1")]


def test_a_fresh_context_divider_carries_johns_messages_time_and_stands_before_it(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.")).status == 202
            await ctx.holds.tick(NOW)
            ctx.clock.advance(60)
            assert (await chat_message(c, d, "And the backlog?", mid=OTHER_MID, hold_ms=3000)).status == 202
            ctx.clock.advance(3)  # the send, a new conversation's, three seconds after John wrote
            ctx.run = answering(ctx.calls, identity={**IDENTITY, "thread": "native-2"})
            await ctx.holds.tick(NOW + 63)
    run(go())
    shown = messages(ctx)
    assert [(m["from"], m["text"], m["divider"]) for m in shown] == [
        ("john", "Status, please.", None), ("other", None, "fresh-context"), ("john", "And the backlog?", None)]
    divider, second = shown[1], shown[2]
    assert parse_ts(second["at"]) == NOW + 60 and parse_ts(divider["at"]) == NOW + 60 - 0.001


def test_a_conductor_route_write_meets_the_copys_files_at_the_call(tmp_path):
    ctx, d = setup(tmp_path)
    class Drifted(ApprovedCopy):
        def check_files(self, now):
            return False
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            ctx.copy = Drifted()
            got = []
            # Not John's message any more, which goes by the gateway's own way (J84), nor since J99 his answer to
            # a steward's question, which goes that way too (tests/test_steward_answers.py): every other write of
            # the path
            for path, payload in ((f"/v1/items/{STQ}/more", {"hold_ms": 0}),
                                  # Drop too (the coordinator's ruling on Task 35c, in 40d)
                                  (f"/v1/items/{STQ}/drop", {"display_digest": get_item(ctx.db, STQ)["display_digest"],
                                                             "confirmed": True, "hold_ms": 0}),
                                  ("/v1/stewards/nix-steward/digest", {"hold_ms": 0}),
                                  ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 0})):
                r = await post(c, d, path, {**payload, "hold_ms": 3000})
                body = await r.json()
                got.append((r.status, (body.get("error") or {}).get("code"), (body.get("error") or {}).get("args")))
            return got
    # Amended for the coordinator's ruling of 2026-12-02 (J99): More, Drop and Digest are accepted, the gateway
    # typing each itself when its hold falls due; and the undo of a decision that John did not record himself, as
    # the fixture's D-1, a steward's default, is refused as it was.
    assert run(go()) == [(202, None, None)] * 3 + [(503, "router_drift", {"path": "conductor"})]
    assert ctx.calls == [] and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 3


def test_a_message_meets_the_copys_files_when_its_hold_falls_due_and_goes_by_the_own_way(tmp_path):
    ctx, d = setup(tmp_path)
    class Drifted(ApprovedCopy):
        def check_files(self, now):
            return False
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=3000)).status == 202
            ctx.copy = Drifted()  # the copy's files changed after the acceptance
            own_way(ctx)
            await ctx.holds.tick(NOW + 3)
            # a declared poll's label, which only the copy carries, is refused as before (amended for the
            # coordinator's ruling of 2026-12-02 on J99: a steward's More goes by the own way too now)
            return await send(ctx, steward_session(ctx), "Yes", chat_id=STEWARD_CHAT, op="answer", item_id="ask:d-1")
    more = run(go())
    (john,) = messages(ctx)
    # Amended for J84: John's message goes by the gateway's own way, with nothing of the copy's.
    assert (john["delivery"]["state"], john["delivery"]["line"]) == ("sent", "Sent; no reply matched yet")
    assert (more["state"], more["code"]) == ("refused", "router_drift")
    assert len(sends(ctx)) == 1 and [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [
        ("sent", None), ("refused", "router_drift")]


def test_a_wall_clock_jump_cuts_off_no_send_still_in_flight(tmp_path):
    ctx, _ = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    ctx.run = blocked(ctx, started, release)
    async def go():
        sending = asyncio.create_task(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
        await started.wait()
        ctx.clock.t += conductor.SEND_TIMEOUT_S + conductor.CUT_OFF_GRACE_S + 600  # sleep and wake, or an NTP step
        assert conductor.settle_cut_off(ctx, ctx.clock.now()) == 0 and rows(ctx)[0]["state"] == "sending"
        release.set()
        return await sending
    assert run(go())["state"] == "sent" and rows(ctx)[0]["state"] == "sent"


def test_a_send_records_its_hold_and_device_in_its_row(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    hold_id = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest", device_id=d, hold_id=hold_id))
    (row,) = rows(ctx)
    assert (row["hold_id"], row["device_id"]) == (hold_id, d)


# The coordinator's ruling on Tasks 30c and 31 (applied in Task 35c): a steward call whose line cannot be made when its
# hold falls due types nothing, says so, and its hold is dropped `not_sent` rather than read as applied.

def test_a_steward_call_whose_line_cannot_be_made_types_nothing_and_its_hold_is_dropped_not_sent(tmp_path, caplog):
    import logging
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = await (await post(c, d, f"/v1/items/{STQ}/more", {"hold_ms": 3000})).json()
            ctx.catalog = None  # the steward's conductor no longer named when the hold falls due
            await ctx.holds.tick(NOW + 3)
            return body["hold_id"]
    hold_id = run(go())
    row = ctx.db.execute("SELECT state, reason FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()
    assert (row["state"], json.loads(row["reason"])["code"], sends(ctx), rows(ctx)) == ("dropped", "not_sent", [], [])
    assert any(json.loads(r.getMessage())["event"] == "conductor.not_typed" for r in caplog.records)


# The coordinator's ruling on Task 40 (applied in Task 40d): a hold of 0 applies on its own tick, which a test's
# `holds.tick` does not await, so that the e2e tests wait for the write's receipt to leave `sending` (`settled`), which
# this test exercises off hera with the suite's fake runner slowed.

from tests.helpers import settled


def slowed(calls, delay):
    """`answering`, whose agent-deck send answers only `delay` seconds after it is called, as a real one types."""
    answer = answering(calls)
    async def runner(argv, *, stdin=None, timeout, env=None):
        if str(LAUNCHER) not in argv:
            await asyncio.sleep(delay)
        return await answer(argv, stdin=stdin, timeout=timeout, env=env)
    return runner


def test_settled_waits_for_a_slowed_send_to_land_and_times_out_on_one_that_never_does(tmp_path):
    ctx, d = setup(tmp_path)
    never = asyncio.Event()
    async def go():
        ctx.run = slowed(ctx.calls, 0.5)
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.")).status == 202
            assert await ctx.holds.tick(NOW) == []  # the hold of 0 took a tick of its own: this awaits nothing
            assert messages(ctx)[0]["delivery"]["state"] in ("in_hold", "sending")
            landed = await settled(ctx, d, MID, timeout_s=5)
            ctx.run = blocked(ctx, asyncio.Event(), never)  # an agent-deck that never answers
            assert (await chat_message(c, d, "And the backlog?", mid=OTHER_MID)).status == 202
            with pytest.raises(TimeoutError):
                await settled(ctx, d, OTHER_MID, timeout_s=0.3)
            return landed
    landed = run(go())
    assert (landed["state"], messages(ctx)[0]["delivery"]["state"], sends(ctx)[0][1]) == (
        "sent", "sent", "Status, please.")


# The coordinator's ruling on Task 35c (applied in Task 40d): the conductor route unparks a chat done for now once
# John's turn there ends with no reply to come: held with no reply, uncertain, or refused (`_turn_follows`).

async def done_for_now(c, d, ctx):
    """Done for now on the steward chat, its hold of 0 applied on its own tick: the chat as Done left it."""
    assert (await post(c, d, f"/v1/chats/{STEWARD_CHAT}/done", {"hold_ms": 0})).status == 202
    async with asyncio.timeout(5):
        while get_item(ctx.db, STEWARD_CHAT)["state"] != "done_for_now":
            await asyncio.sleep(0.01)
    return get_item(ctx.db, STEWARD_CHAT)


def test_a_chat_done_for_now_on_a_sent_message_is_unparked_once_its_reply_is_held(tmp_path):
    ctx, d = sent_message(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            return await done_for_now(c, d, ctx)
    chat = run(go())
    assert (chat["state"], chat["chat"]["parked"]) == ("done_for_now", True)  # parked on John's turn
    ctx.run = answering(ctx.calls)  # every poll pending, until the hour has passed
    assert run(match_replies(ctx, NOW + 3601)) == 0 and rows(ctx)[0]["state"] == "held"
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("done_for_now", None, False)
    assert messages(ctx)[0]["delivery"]["state"] == "held_no_reply"


@pytest.mark.parametrize("reply,ends", [({**SENT, "tagged": True}, "held_uncertain"),
                                        (failed(2, NOT_FOUND), "refused")])
def test_a_chat_done_for_now_while_johns_send_is_made_is_unparked_when_the_send_ends_with_no_reply_to_come(tmp_path,
                                                                                                         reply, ends):
    ctx, d = setup(tmp_path)
    started, release = asyncio.Event(), asyncio.Event()
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            ctx.run = blocked(ctx, started, release, reply=reply)
            assert (await chat_message(c, d, "Status, please.")).status == 202
            await started.wait()  # agent-deck called for John's message
            parked = await done_for_now(c, d, ctx)
            release.set()
            return parked, await settled(ctx, d, MID, timeout_s=5)
    parked, receipt = run(go())
    assert (parked["chat"]["parked"], receipt["state"]) == (True, ends)
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("done_for_now", None, False)


# The whole-branch review's F3: a steward call that the conductor route refuses before anything is typed sent nothing,
# and says so, so that its hold, the only thing the app is told of the call, is dropped `not_sent` with C11.2's line,
# never left `applied`; one whose text may have landed, or was sent, stays `applied`.

def hold_end(ctx, hold_id):
    """The hold's state and reason, and the `hold` events the app was told of it, oldest first."""
    row = ctx.db.execute("SELECT state, reason FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()
    told = [e["data"] for e in events_after(ctx.db, 0, 1000) if e["type"] == "hold" and e["data"]["hold_id"] == hold_id]
    return row["state"], None if row["reason"] is None else json.loads(row["reason"]), told


@pytest.mark.parametrize("call", ["more", "drop", "digest", "undo"])
# Amended for phase 2A (C8.6): a stopped session's code is `session_stopped`, and a menu's refusal `menu`; each still
# drops its hold `not_sent`.
@pytest.mark.parametrize("refusal,code", [
    ("stopped", "session_stopped"), ("error", "session_changed"), ("stopped_before", "session_stopped"),
    # amended for the coordinator's ruling of 2026-12-02 (J99): a path paused after the acceptance is no refusal
    # any more, the gateway typing the line itself (tests/test_steward_calls.py)
    ("no_identity", "session_changed"), ("no_baseline", "session_changed"),
    ("not_found", "not_sent"), ("menu_open", "menu")])
def test_a_steward_call_refused_before_typing_drops_its_hold_not_sent(tmp_path, call, refusal, code):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    paths = {"more": (f"/v1/items/{STQ}/more", {"hold_ms": 3000}),
             "drop": (f"/v1/items/{STQ}/drop", {"display_digest": get_item(ctx.db, STQ)["display_digest"],
                                                "confirmed": True, "hold_ms": 3000}),
             "digest": ("/v1/stewards/nix-steward/digest", {"hold_ms": 3000}),
             "undo": ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 3000})}
    async def go():
        async with client_for(build_app(ctx)) as c:
            if refusal == "stopped_before":  # the most reachable: no call's acceptance reads the session's status
                await relisted(ctx, status="stopped")
            r = await post(c, d, *paths[call])
            assert r.status == 202, await r.json()
            if refusal in ("stopped", "error"):
                await relisted(ctx, status=refusal)
            elif refusal == "paused":
                ctx.switches.pause_path("conductor", "router_drift", float(NOW))
            elif refusal == "no_identity":
                ctx.run = answering(ctx.calls, identity={"error": "no such session"})
            elif refusal == "no_baseline":
                ctx.run = answering(ctx.calls, transcript={"outcome": "held", "reason": "launcher_failed"})
            elif refusal == "not_found":
                ctx.run = answering(ctx.calls, sent=failed(2, NOT_FOUND))
            elif refusal == "menu_open":
                ctx.run = answering(ctx.calls, sent=failed(1, delivery_failed("menu_open", NO_KEYS_TYPED)))
            await ctx.holds.tick(NOW + 3)
            return (await r.json())["hold_id"]
    hold_id = run(go())
    state, reason, told = hold_end(ctx, hold_id)
    line = {"code": "not_sent", "text": "Not sent"}  # C11.2's `dropped`/`not_sent`
    assert (state, {name: reason[name] for name in line}) == ("dropped", line)
    assert [(e["state"], e["reason"] and {name: e["reason"][name] for name in line}) for e in told][-2:] == [
        ("applied", None), ("dropped", line)]
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", code)]
    assert [r["code"] for r in records(ctx, "hold-drop")] == ["not_sent"]
    # nothing typed: agent-deck was not called, or it says that it typed nothing
    assert len(sends(ctx)) == (1 if refusal in ("not_found", "menu_open") else 0)


@pytest.mark.parametrize("sent,state", [(SENT, "sent"), ({**SENT, "tagged": True}, "uncertain"),
                                        (failed(1, delivery_failed("typed_not_submitted", "Enter lost")), "uncertain")])
def test_a_steward_call_sent_or_perhaps_typed_keeps_its_hold_applied(tmp_path, sent, state):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls, sent=sent)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, f"/v1/items/{STQ}/more", {"hold_ms": 3000})
            await ctx.holds.tick(NOW + 3)
            return (await r.json())["hold_id"]
    hold_id = run(go())
    assert hold_end(ctx, hold_id)[:2] == ("applied", None)
    assert [r["state"] for r in records(ctx, "conductor-send")] == [state] and len(sends(ctx)) == 1


# The coordinator's ruling on Task 40d (applied in the final wave): `conductor_session` reads the listing's own
# `conductor_name`, through the one evidence helper that `conductor_of` and the engine's `_steward_session` read too,
# preferring a session that is not stopped where several rows name the conductor; `conductor status` names it no
# session. An answer, a More or a Drop goes only into the session of the question it concerns, its asker's (§4.9).

ARES = "0a1b2c3d-1794000000"  # catalog_list.json's worker, ares-pipeline


def test_a_conductors_session_is_found_by_its_own_conductor_name_and_never_by_conductor_status(tmp_path):
    ctx, _ = setup(tmp_path)
    run(relisted(ctx, conductors=[]))  # `conductor status` names it no longer
    assert conductor.conductor_session(ctx, "nix-steward") == ctx.catalog.session(SID) == conductor_of(ctx, SID)[1]
    run(relisted(ctx, conductors=[conductor_row("nix-steward", ARES)]))  # `conductor status` names another session
    assert conductor.conductor_session(ctx, "nix-steward") == ctx.catalog.session(SID)
    run(relisted(ctx, conductor_name=None))  # its own row names no conductor: no session is the steward's
    assert conductor.conductor_session(ctx, "nix-steward") is None and conductor_of(ctx, SID) is None
    ctx.catalog = None
    assert conductor.conductor_session(ctx, "nix-steward") is None


def test_of_several_rows_that_name_a_conductor_one_not_stopped_is_its_session(tmp_path):
    ctx, _ = setup(tmp_path)
    run(relisted(ctx, status="stopped", others={ARES: {"conductor_name": "nix-steward"}}))
    sessions = ctx.catalog.sessions()
    assert conductor.conductor_session(ctx, "nix-steward") == sessions[ARES] == _steward_session("nix-steward", sessions)
    run(relisted(ctx, others={ARES: {"conductor_name": "nix-steward", "status": "error"}}))
    sessions = ctx.catalog.sessions()
    assert conductor.conductor_session(ctx, "nix-steward") == sessions[SID] == _steward_session("nix-steward", sessions)
    run(relisted(ctx, status="stopped", others={ARES: {"conductor_name": "nix-steward", "status": "stopped"}}))
    sessions = ctx.catalog.sessions()  # none that is not: the first that names it, as the listing gives them
    assert conductor.conductor_session(ctx, "nix-steward") == sessions[ARES] == _steward_session("nix-steward", sessions)


@pytest.mark.parametrize("call", ["more", "drop"])
def test_a_more_or_a_drop_goes_only_into_its_questions_own_session(tmp_path, call):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    payload = {"hold_ms": 3000} if call == "more" else {
        "display_digest": get_item(ctx.db, STQ)["display_digest"], "confirmed": True, "hold_ms": 3000}
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, f"/v1/items/{STQ}/{call}", payload)
            assert r.status == 202
            # the steward's conductor is now another session's, whose row names it: not the question's asker
            await relisted(ctx, status="stopped", others={ARES: {"conductor_name": "nix-steward"}})
            await ctx.holds.tick(NOW + 3)
            return (await r.json())["hold_id"]
    hold_id = run(go())
    assert hold_end(ctx, hold_id)[0] == "dropped" and sends(ctx) == [] and rows(ctx) == []

# The whole-branch review's F7: under the session's lock the route types only into hera's own row of the session it
# was accepted for, whose own `conductor_name` still names the conductor the chat or the call was accepted for. A
# remote that lists a row under a hera conductor's id, or a row that names another conductor now, is `session_changed`,
# nothing typed, whatever the catalog's merge of the listings makes of the id.

async def clashed(ctx, **fields):
    """The context's catalog read again with a remote, nyx, that lists a row under the steward's own session id,
    `fields` changed in it, laid over hera's row by the catalog's merge."""
    row = {**next(row for row in LISTED if row["id"] == SID), "title": "nyx-impostor", **fields}
    replies = {("list",): LISTED, ("conductor", "status"): STATUS, ("remote", "list"): [{"name": "nyx"}],
               ("remote", "sessions"): {"sessions": [row], "errors": []}}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    await catalog.refresh_local()
    await catalog.refresh_remotes()
    await catalog.refresh_conductors()
    assert catalog.session(SID).remote == "nyx"  # the merge lays the remote's row over hera's
    ctx.catalog = catalog


def test_a_remotes_row_under_a_conductors_id_takes_no_send(tmp_path):
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    session = steward_session(ctx)
    run(clashed(ctx))
    got = run(send(ctx, session, "digest", chat_id=STEWARD_CHAT, op="digest"))
    assert (got["state"], got["code"]) == ("refused", "session_changed") and ctx.calls == []
    run(relisted(ctx, conductor_name="ares-steward"))  # hera's row, but now another conductor's
    got = run(send(ctx, session, "digest", chat_id=STEWARD_CHAT, op="digest"))
    assert (got["state"], got["code"]) == ("refused", "session_changed") and ctx.calls == []
    run(relisted(ctx))  # hera's row of the steward again: sent
    assert run(send(ctx, session, "digest", chat_id=STEWARD_CHAT, op="digest"))["state"] == "sent"


def test_a_message_accepted_before_a_remote_takes_its_sessions_id_is_held_unsent(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=3000)).status == 202
            await clashed(ctx)
            await ctx.holds.tick(NOW + 3)
    run(go())
    assert sends(ctx) == [] and launched(ctx, "identity") == []
    (mine,) = [m for m in messages(ctx) if m["from"] == "john"]
    assert mine["delivery"]["state"] == "held_unsent"
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "session_changed")]


@pytest.mark.parametrize("path,payload", [("/v1/stewards/nix-steward/digest", {"hold_ms": 3000}),
                                          ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 3000})])
def test_a_digest_or_an_undo_accepted_before_a_remote_takes_the_id_types_nothing(tmp_path, path, payload):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, path, payload)
            assert r.status == 202
            await clashed(ctx)
            await ctx.holds.tick(NOW + 3)
            return (await r.json())["hold_id"]
    hold_id = run(go())
    assert hold_end(ctx, hold_id)[0] == "dropped" and sends(ctx) == []


@pytest.mark.parametrize("path,payload", [("/v1/stewards/nix-steward/digest", {"hold_ms": 3000}),
                                          ("/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 3000})])
def test_a_digest_or_an_undo_goes_only_to_the_conductor_it_was_accepted_for(tmp_path, path, payload):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, path, payload)
            assert r.status == 202
            await relisted(ctx, conductor_name="ares-steward")  # the session now another steward's conductor
            await ctx.holds.tick(NOW + 3)
            return (await r.json())["hold_id"]
    hold_id = run(go())
    assert hold_end(ctx, hold_id)[0] == "dropped" and sends(ctx) == []


# The coordinator's ruling on Task 40d (applied in the final wave): a reply that expires for want of a chat keeps the
# request that its completed poll gave, so that the session's next reply reads its after_other_input mark (C2.2).

def test_a_reply_that_expired_with_no_chat_keeps_the_request_its_poll_gave(tmp_path):
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    run(relisted(ctx, conductor_name=None))  # no conductor named for the session: no chat to begin
    ctx.run = answering(ctx.calls, transcript={**completed("Digest: quiet."), "request_id": "req-1"})
    assert ticked_at(ctx, 30) == 0 and rows(ctx)[0]["state"] == "sent"
    assert ticked_at(ctx, 3601) == 0
    (row,) = rows(ctx)
    assert row["state"] == "held" and json.loads(row["baseline"])["request_id"] == "req-1"



# M19 of the whole-branch review: the kill switch, the breaker, the copy's files and the path's pause are checked
# again just before agent-deck is called, in the transaction that keeps the send's baseline, so that a switch set
# while the copy takes the session's identity or its snapshot stops the send, nothing typed.

class DriftingCopy:
    """The copy's guard of `make_ctx`, whose files stop matching once `drift` is set."""
    def __init__(self):
        self.drift = False
    def check_files(self, now):
        return not self.drift
    async def check_stores(self, now):
        return []


@pytest.mark.parametrize("switch,code", [("kill_switch", "not_sent"), ("breaker", "not_sent"),
                                         ("paused", "router_drift"), ("files", "router_drift")])
def test_a_switch_set_while_the_copy_takes_the_identity_stops_the_send(tmp_path, switch, code):
    ctx, _ = setup(tmp_path)
    ctx.copy = DriftingCopy()
    plain = answering(ctx.calls)
    async def runner(argv, *, stdin=None, timeout, env=None):
        if str(LAUNCHER) in argv and argv[-1] == "identity":
            if switch == "kill_switch":
                ctx.cfg.kill_switch_path.touch()
            elif switch == "breaker":
                for _ in range(3):
                    ctx.switches.note_digest_mismatch(float(NOW))
            elif switch == "paused":
                ctx.switches.pause_path("conductor", "router_drift", float(NOW))
            else:
                ctx.copy.drift = True
        return await plain(argv, stdin=stdin, timeout=timeout, env=env)
    ctx.run = runner
    got = run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    assert (got["state"], got["code"]) == ("refused", code) and sends(ctx) == []
    assert [call[0][-1] for call in ctx.calls] == ["identity", "transcript"]  # both taken, then nothing typed
    (row,) = rows(ctx)
    assert (row["state"], row["baseline"]) == ("refused", None)  # never baselined: no cut-off reads it as typed
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", code)]


# M22 of the whole-branch review (ruled): a row that ended `held` for want of a reply in its hour is polled again from
# its kept baseline every 5 minutes, for up to a day after its send, so that a reply that comes after the hour, a
# director's task that ran long, still joins the chat and John's message turns `replied`; a poll that the copy holds
# still ends a row at once, and ends the later polls with it.

COPY_HELD = {"outcome": "held", "reason": "Conversation changed or completion evidence unavailable"}


def test_a_reply_that_comes_after_the_hour_still_joins_the_chat(tmp_path):
    ctx, d = sent_message(tmp_path)
    ctx.run = answering(ctx.calls, transcript={"outcome": "pending", "state": {"cursor": 7}})
    assert ticked_at(ctx, 3660) == 0 and rows(ctx)[0]["state"] == "held"
    assert messages(ctx)[0]["delivery"]["state"] == "held_no_reply"
    count = len(polls(ctx))
    assert ticked_at(ctx, 3900) == 0 and len(polls(ctx)) == count  # within five minutes of the last poll
    assert ticked_at(ctx, 3960) == 0 and len(polls(ctx)) == count + 1  # five minutes on, from its kept baseline
    assert polls(ctx)[-1]["request"]["state"] == {"cursor": 7}
    ctx.run = answering(ctx.calls, transcript=completed("Done at last: the rebuild took two hours."))
    assert ticked_at(ctx, 4260) == 1 and rows(ctx)[0]["state"] == "replied"
    john, reply = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["replied_at"], reply["from"], reply["text"]) == (
        "replied", ts(NOW + 4260), "agent", "Done at last: the rebuild took two hours.")
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == "replied"
    count = len(polls(ctx))
    assert ticked_at(ctx, 4600) == 0 and len(polls(ctx)) == count  # replied: read no more


def test_a_row_with_no_reply_is_polled_for_a_day_and_no_longer(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    assert ticked_at(ctx, 3660) == 0
    count = len(polls(ctx))
    assert ticked_at(ctx, 86400 - 60) == 0 and len(polls(ctx)) == count + 1  # still within the day
    assert ticked_at(ctx, 86400 + 600) == 0 and len(polls(ctx)) == count + 1  # past it: never again
    assert rows(ctx)[0]["state"] == "held"


def test_a_late_poll_that_the_copy_holds_ends_the_rows_polls(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    assert ticked_at(ctx, 3660) == 0
    ctx.run = answering(ctx.calls, transcript=COPY_HELD)
    assert ticked_at(ctx, 3960) == 0
    count = len(polls(ctx))
    assert ticked_at(ctx, 4300) == 0 and len(polls(ctx)) == count and rows(ctx)[0]["state"] == "held"
    assert messages(ctx)[0]["delivery"]["state"] == "held_no_reply"


def test_a_poll_the_launcher_failed_past_the_hour_is_polled_again_later(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls, transcript={"outcome": "held", "reason": "launcher_failed"})
    assert ticked_at(ctx, 3660) == 0 and rows(ctx)[0]["state"] == "held"
    ctx.run = answering(ctx.calls, transcript=completed("Back."))
    assert ticked_at(ctx, 3960) == 1 and rows(ctx)[0]["state"] == "replied"


# M5 of the whole-branch review: a Drop whose display digest is not of C5.1's form is `malformed`, as the answer call
# and the reply call refuse one, after its confirmation and the steward's readiness, and no strike toward the breaker.

def test_a_drop_whose_digest_is_out_of_form_is_malformed_and_strikes_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = []
            for digest in ("x", "A" * 64, "0" * 63, "0" * 64 + "\n"):
                r = await post(c, d, f"/v1/items/{STQ}/drop", {"display_digest": digest, "confirmed": True, "hold_ms": 0})
                got.append((r.status, (await r.json())["error"]["code"]))
            r = await post(c, d, f"/v1/items/{STQ}/drop", {"display_digest": "x", "hold_ms": 0})
            got.append((r.status, (await r.json())["error"]["code"]))  # the confirmation is asked for first
            return got
    assert run(go()) == [(400, "malformed")] * 4 + [(422, "needs_confirmation")]
    assert ctx.switches.breaker()["tripped"] is False and ctx.calls == []
    assert ctx.db.execute("SELECT count(*) FROM holds").fetchone()[0] == 0



# Phase 2A, Task 4 (the coordinator's ruling 1; C8.6, C2.2, C11.4): the direct route sends to any session that the
# catalog lists, hera's and the remotes', on the host that the write was accepted for; a conductor's or a steward's
# write still goes only to that conductor's own session; and agent-deck 1.16.38's answers read as C8.6 reads them.

from unittest.mock import ANY

from agent_inbox.executors.conductor import add_continuation, apply_typed, delivery_of, new_chat, send_message
from agent_inbox.executors.discussion import SENDING_LINE, app_event, delivery, turn_key
from agent_inbox.model import blank_message

WORKER = "0a1b2c3d-1794000000"  # catalog_list.json's worker, retitled ingest-worker-3, a session of no conductor's
REMOTE = "5e6f7a8b-1794000000"  # andoria-08's andoria-job
WORKER_CHAT = f"chat:{WORKER}"


def direct(calls, *, sent=SENT, transcript=PENDING):
    """`answering`, its identity the copy's for whichever session the launcher is asked of, so that a send to any
    session of the fleet has one."""
    plain = answering(calls, sent=sent, transcript=transcript)
    async def runner(argv, *, stdin=None, timeout, env=None):
        if str(LAUNCHER) in argv and argv[-1] == "identity":
            calls.append((list(argv), stdin))
            return result({**IDENTITY, "session": json.loads(stdin)["session"]["id"]})
        return await plain(argv, stdin=stdin, timeout=timeout, env=env)
    return runner


async def fleet(ctx, *, worker=None, moved=False):
    """The context's catalog read again: hera's listing with its worker retitled `ingest-worker-3` and given `worker`'s
    fields, and the remote andoria-08 listing `andoria-job`, and the worker too when `moved`."""
    mine = next(row for row in LISTED if row["id"] == WORKER)
    worker_row = {**mine, "title": "ingest-worker-3", **(worker or {})}
    hera = [worker_row if row["id"] == WORKER else row for row in LISTED if not (moved and row["id"] == WORKER)]
    andoria = [{**mine, "id": REMOTE, "title": "andoria-job"}, *([worker_row] if moved else [])]
    replies = {("list",): hera, ("conductor", "status"): STATUS, ("remote", "list"): [{"name": "andoria-08"}],
               ("remote", "sessions"): {"sessions": andoria, "errors": []}}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(replies, []))
    await catalog.refresh_local()
    await catalog.refresh_remotes()
    await catalog.refresh_conductors()
    ctx.catalog = catalog


def direct_setup(tmp_path, **sent):
    """A context whose catalog lists the worker on hera and andoria-job on andoria-08, agent-deck answering `sent`."""
    ctx, d = setup(tmp_path)
    ctx.run = direct(ctx.calls, **sent)
    run(fleet(ctx))
    return ctx, d


def worker_chat(ctx, d, session_id=WORKER, mid=MID, *, conductor=None):
    """The session's chat as `new_chat` makes one, naming the conductor `conductor` that it was accepted for, None for
    a session of no conductor's, and John's message in it (`johns_message`): (chat, message)."""
    session = ctx.catalog.session(session_id)
    chat = new_chat(session.title, session, None, float(NOW))
    chat["asker"].update(conductor=conductor, steward=conductor)
    with txn(ctx.db):
        put_item(ctx.db, chat, float(NOW), ctx.tag_key)
    return get_item(ctx.db, chat["id"]), johns_message(ctx, d, chat, mid)


def johns_message(ctx, d, chat, mid, text="Run only the fast tests."):
    """John's message `text` in `chat`, `sending` as its applier leaves it."""
    message = blank_message(chat["id"], mid, "john", ts(NOW))
    message.update(via="app", device_id=d, text=text, delivery=delivery("sending", SENDING_LINE))
    with txn(ctx.db):
        return put_message(ctx.db, message, float(NOW), turn_key(app_event(d, mid)), chat["positron"])


def agent_deck_sends(ctx):
    return [call[0] for call in ctx.calls if "send" in call[0]]


def test_any_listed_session_takes_a_send_by_the_direct_route(tmp_path):
    ctx, _ = direct_setup(tmp_path)
    worker, remote = ctx.catalog.session(WORKER), ctx.catalog.session(REMOTE)
    assert (worker.conductor_name, worker.host, remote.host) == (None, "hera", "andoria-08")
    results = [run(send(ctx, session, "Run only the fast tests.", chat_id=f"chat:{session.id}", op="message"))
               for session in (worker, remote)]
    assert results == [{"state": "sent", "code": None, "send_id": ANY}] * 2
    to_worker, to_remote = agent_deck_sends(ctx)
    assert to_worker == [ctx.cfg.agent_deck, "session", "send", "--json", "--no-tag", "--message-file", "-",
                         "--no-wait", "--require-input-prompt", "--", WORKER]
    assert to_remote[1:3] == ["remote", "andoria-08"] and to_remote[-1] == REMOTE


def test_a_message_to_any_listed_sessions_chat_is_sent_and_its_remotes_line_says_unconfirmed(tmp_path):
    ctx, d = direct_setup(tmp_path)
    chat, message = worker_chat(ctx, d)
    assert run(send_message(ctx, chat, message))["line"] == "Sent; no reply matched yet"
    chat, message = worker_chat(ctx, d, REMOTE, mid=OTHER_MID)
    got = run(send_message(ctx, chat, message))
    assert (got["state"], got["line"]) == ("sent", "Sent; no reply matched yet · outcome may be unconfirmed")
    ctx.cfg = dataclasses.replace(ctx.cfg, remote_delivery_proven=True)
    chat, message = worker_chat(ctx, d, REMOTE, mid=THIRD_MID)
    assert run(send_message(ctx, chat, message))["line"] == "Sent; no reply matched yet"


def test_queued_send_to_a_working_claude_session_counts_sent(tmp_path):
    ctx, d = direct_setup(tmp_path, sent={"success": True, "tagged": False, "submitted": False, "delivery": "queued"})
    chat, message = worker_chat(ctx, d)
    got = run(send_message(ctx, chat, message))
    assert (got["state"], got["line"], got["sent_at"], got["resend"]) == (
        "sent", "Queued; the session is working", ts(NOW), False)
    (row,) = rows(ctx)
    assert (row["state"], row["sent_at"]) == ("sent", NOW)
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("sent", "queued")]
    run(match_replies(ctx, NOW + 5))
    assert [p["request"]["prompt"] for p in polls(ctx)] == ["Run only the fast tests."]  # its reply is polled
    assert get_item(ctx.db, WORKER_CHAT)["chat"]["turn"] == "agent"


def test_a_queued_send_to_a_remote_session_says_unconfirmed(tmp_path):
    ctx, d = direct_setup(tmp_path, sent={**SENT, "submitted": False, "delivery": "queued"})
    chat, message = worker_chat(ctx, d, REMOTE)
    assert run(send_message(ctx, chat, message))["line"] == (
        "Queued; the session is working · outcome may be unconfirmed")


@pytest.mark.parametrize("code,reply,line", [
    (1, {"success": False, "delivery": "composer_blocked", "error": "input prompt unavailable; no keys typed"},
     "Not sent: the session is working"),
    (1, {"success": False, "delivery": "composer_blocked",
         "error": "composer is occupied or unreadable; existing draft preserved"},
     "Not sent: a menu or a draft is open in the session"),
    (1, {"success": False, "delivery": "menu_open", "error": "interactive menu open; no keys typed"},
     "Not sent: a menu or a draft is open in the session"),
    (1, {"success": False, "delivery": "target_busy", "error": "send lock held"}, "Not sent: the session is working"),
    (1, {"success": False, "delivery": "acceptance_refused", "error": "x"}, "Not sent: the session is working"),
])
def test_agent_deck_refusals_read_as_their_lines(tmp_path, code, reply, line):  # Review Focus 3
    ctx, d = direct_setup(tmp_path, sent=failed(code, reply))
    chat, message = worker_chat(ctx, d)
    got = run(send_message(ctx, chat, message))
    assert got == {**got, "state": "held_unsent", "line": line, "resend": True}
    assert len(agent_deck_sends(ctx)) == 1 and rows(ctx)[0]["state"] == "refused"
    assert get_item(ctx.db, WORKER_CHAT)["chat"]["turn"] == "john"


@pytest.mark.parametrize("sent", [failed(2, NOT_FOUND),
                                  RunResult(None, None, 0, hashlib.sha256(b"").hexdigest(), False)])  # not started
def test_not_found_and_not_started_are_refused_not_sent(tmp_path, sent):
    ctx, d = direct_setup(tmp_path, sent=sent)
    chat, message = worker_chat(ctx, d)
    got = run(send_message(ctx, chat, message))
    assert (got["state"], got["line"], got["resend"]) == ("refused", "Not sent", False)
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "not_sent")]


def test_a_stopped_session_reads_session_stopped(tmp_path):
    ctx, d = direct_setup(tmp_path)
    chat, message = worker_chat(ctx, d)
    run(fleet(ctx, worker={"status": "stopped"}))  # the catalog row's status at the recheck
    got = run(send_message(ctx, chat, message))
    assert (got["state"], got["line"], got["resend"]) == (
        "session_stopped", "Session stopped 14:20; your message was not sent", False)
    assert ctx.calls == []  # nothing called: not even the identity
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "session_stopped")]


def test_a_session_on_another_host_at_the_recheck_is_held_unsent(tmp_path):
    ctx, d = direct_setup(tmp_path)
    chat, message = worker_chat(ctx, d)
    assert chat["asker"]["host"] == "hera"  # accepted for hera
    run(fleet(ctx, moved=True))
    assert ctx.catalog.session(WORKER).host == "andoria-08"  # the catalog now lists it under andoria-08
    got = run(send_message(ctx, chat, message))
    assert (got["state"], got["line"], got["resend"]) == (
        "held_unsent", "Held: nothing sent", True)
    assert ctx.calls == []
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "session_changed")]


def test_a_send_given_a_host_goes_only_to_the_session_on_it(tmp_path):
    ctx, _ = direct_setup(tmp_path)
    worker = ctx.catalog.session(WORKER)
    on = lambda host: conductor._send(ctx, worker.id, "x", chat_id=WORKER_CHAT, op="message", item_id=None,
                                      message_id=None, device_id=None, hold_id=None,
                                      conductor=conductor_name_of(worker), host=host)
    got = run(on("andoria-08"))
    assert (got["state"], got["code"]) == ("refused", "session_changed") and ctx.calls == []
    assert run(on("hera"))["state"] == "sent"


def test_a_conductors_chat_still_requires_its_conductor(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    chat, message = worker_chat(ctx, d, SID, conductor="nix-steward")  # the steward's chat, for its conductor
    run(relisted(ctx, conductor_name="ares-steward"))  # hera's row, but now another conductor's
    got = run(send_message(ctx, chat, message))
    assert (got["state"], got["line"]) == ("held_unsent", "Held: nothing sent")
    assert ctx.calls == []
    run(clashed(ctx))  # a remote's row laid over the steward's id
    got = run(send_message(ctx, chat, johns_message(ctx, d, chat, OTHER_MID)))
    assert got["state"] == "held_unsent" and ctx.calls == []
    run(relisted(ctx))  # hera's row of the steward again: sent
    assert run(send_message(ctx, chat, johns_message(ctx, d, chat, THIRD_MID)))["state"] == "sent"


def test_a_continuation_row_joins_the_next_completed_turn(tmp_path):
    ctx, d = direct_setup(tmp_path)
    chat, message = worker_chat(ctx, d)
    with txn(ctx.db):  # John's text that the router typed, sent as Task 10 writes it
        put_message(ctx.db, {**message, "delivery": {**delivery("sent", "Sent; no reply matched yet"),
                                                     "sent_at": ts(NOW)}},
                    float(NOW), turn_key(app_event(d, MID)), chat["positron"])
    baseline = {"identity": {**IDENTITY, "session": WORKER}, "state": {"mode": "continuation"}}
    send_id = add_continuation(ctx, session_id=WORKER, chat_id=WORKER_CHAT, item_id="qna:2b3b5c56de32",
                               message_id=MID, device_id=d, hold_id=None, baseline=baseline, now=float(NOW))
    (row,) = rows(ctx)
    assert (row["send_id"], row["op"], row["prompt"], row["state"], row["sent_at"], row["message_id"],
            row["item_id"], json.loads(row["baseline"])) == (
        send_id, "chat", "", "sent", NOW, MID, "qna:2b3b5c56de32", baseline)
    assert [(r["send_op"], r["send_id"], r["state"]) for r in records(ctx, "conductor-send")] == [
        ("chat", send_id, "sent")]
    ctx.run = direct(ctx.calls, transcript=completed("Running only the fast tests."))
    assert run(match_replies(ctx, NOW + 5)) == 1
    assert "prompt" not in polls(ctx)[-1]["request"]  # a continuation's poll names no prompt
    assert polls(ctx)[-1]["request"]["state"] == {"mode": "continuation"}
    john, reply = messages(ctx, WORKER_CHAT)
    assert (reply["from"], reply["text"]) == ("agent", "Running only the fast tests.")
    assert (john["message_id"], john["delivery"]["state"]) == (MID, "replied")


@pytest.mark.parametrize("reply,code", [
    (failed(1, delivery_failed("composer_blocked", NO_KEYS_TYPED)), "working"),
    (failed(1, delivery_failed("menu_open", "interactive menu open; no keys typed")), "menu")])
def test_steward_calls_refused_before_typing_still_drop_not_sent(tmp_path, reply, code):
    ctx, d = setup(tmp_path, send_reply=reply)  # fake_runner gives the RunResult as it is
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, "/v1/stewards/nix-steward/digest", {"hold_ms": 0})
            await ctx.holds.tick(NOW)
            return (await r.json())["hold_id"]
    hold_id = run(go())
    assert hold_end(ctx, hold_id)[0] == "dropped" and len(sends(ctx)) == 1
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", code)]


def test_steward_calls_still_reach_hera_steward(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, "/v1/stewards/nix-steward/digest", {"hold_ms": 0})
            await ctx.holds.tick(NOW)
            return (await r.json())["hold_id"]
    hold_id = run(go())
    assert steward_session(ctx).host == "hera"  # the catalog lists the steward on hera
    assert hold_end(ctx, hold_id)[0] == "applied"
    (row,) = rows(ctx)
    assert row["state"] == "sent" and len(sends(ctx)) == 1


def test_apply_typed_sends_for_hera_whose_session_a_steward_is(tmp_path, monkeypatch):
    ctx, _ = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    given = []
    real = conductor._send
    async def spy(*args, **kw):
        given.append(kw.get("host"))
        return await real(*args, **kw)
    monkeypatch.setattr(conductor, "_send", spy)
    hold = {"hold_id": "h-1", "op": "digest", "target": STEWARD_CHAT, "note": "nix-steward", "device_id": None}
    assert run(apply_typed(ctx, hold)) is None and given == ["hera"]


def test_delivery_of_reads_each_outcome_as_its_line():
    tz = "America/Los_Angeles"
    def shown(state, code, unproven=False):
        given, kept = delivery_of(state, code, float(NOW), tz, remote_unproven=unproven)
        return given["state"], given["line"], given["resend"], kept
    assert shown("sent", None) == ("sent", "Sent; no reply matched yet", False, None)
    assert shown("sent", "queued", True) == (
        "sent", "Queued; the session is working · outcome may be unconfirmed", False, None)
    assert shown("uncertain", None) == ("held_uncertain", "Held: input may have landed; check the session", False, None)
    assert shown("refused", "working") == ("held_unsent", "Not sent: the session is working", True, "working")
    assert shown("refused", "menu") == (
        "held_unsent", "Not sent: a menu or a draft is open in the session", True, "menu")
    assert shown("refused", "session_changed") == (
        "held_unsent", "Held: nothing sent", True, "session_changed")
    assert shown("refused", "session_stopped") == (
        "session_stopped", "Session stopped 14:20; your message was not sent", False, "session_stopped")
    assert shown("refused", "not_sent") == ("refused", "Not sent", False, "not_sent")
    assert shown("refused", "router_drift")[:2] == (
        "refused", "This cannot be sent from the inbox: the director's router is not approved on hera. Use the session's terminal")


# The direct route's reply and C1.8's rule 11 (J82; the coordinator's ruling 11): the reply to a message that John
# himself sent from the app always brings the chat back, whether or not it asks, and rule 11 does not judge the chat
# while that reply is its newest agent turn.

def tick_once(ctx, at):
    """One tick of an engine over sources that hold nothing and list no host, so that only what the store holds is
    judged, and rule 9 says nothing of any session."""
    from agent_inbox.engine import Engine
    from tests.fakes import FakeSources
    run(Engine(ctx, FakeSources(now=at, router_rows=[], stewards={}, hosts={})).tick())


@pytest.mark.parametrize("source", ["discussion", "conductor"])
@pytest.mark.parametrize("said", ["Paused.", "Paused. Shall I resume at noon?"])
def test_the_reply_to_johns_own_message_brings_the_chat_back_whether_or_not_it_asks_and_it_stays(tmp_path, source,
                                                                                               said):
    ctx, d = sent_message(tmp_path)
    chat = close(get_item(ctx.db, STEWARD_CHAT), "done_for_now", "done_for_now", float(NOW), ctx.cfg.tz)
    put_item(ctx.db, {**chat, "source": source, "chat": {**chat["chat"], "parked": True}}, float(NOW), ctx.tag_key)
    ctx.run = answering(ctx.calls, transcript=completed(said))
    assert run(match_replies(ctx, NOW + 30)) == 1
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("open", "rest", False)
    tick_once(ctx, NOW + 35)
    tick_once(ctx, NOW + 40)
    assert get_item(ctx.db, STEWARD_CHAT)["state"] == "open"          # no rule takes his answer out as asking nothing


def arrivals_of(ctx, item_id=None):
    return [(row["state"], row["seen_at"]) for row in ctx.db.execute(
        "SELECT state, seen_at FROM ha_arrivals WHERE item_id = ?", (item_id or STEWARD_CHAT,))]


def test_the_chat_that_the_reply_to_his_own_message_brings_back_arrives_again_for_the_notifier_once(tmp_path):
    # The review of 8c4abc88, finding 7: the answer he waited for is notified as an arrival is. The chat here is
    # stored as an ordinary session's, its asker naming no conductor and no steward: a steward's own never
    # arrives (the test after this one).
    ctx, d = sent_message(tmp_path)
    chat = close(get_item(ctx.db, STEWARD_CHAT), "resolved_elsewhere", "moved_on", float(NOW), ctx.cfg.tz)
    blocking = {"value": True, "how": "declared", "blocks": None}      # a chat that notifies, as a declaration makes one
    put_item(ctx.db, {**chat, "blocking": blocking, "asker": {**chat["asker"], "conductor": None, "steward": None}},
             float(NOW), ctx.tag_key)
    assert arrivals_of(ctx) == []
    ctx.run = answering(ctx.calls, transcript=completed("Paused."))
    assert run(match_replies(ctx, NOW + 30)) == 1
    assert get_item(ctx.db, STEWARD_CHAT)["stream"] == "blocking"
    assert arrivals_of(ctx) == [("waiting", NOW + 30)]
    tick_once(ctx, NOW + 35)
    tick_once(ctx, NOW + 40)
    assert arrivals_of(ctx) == [("waiting", NOW + 30)]                 # once: no later tick arrives it again


def test_a_stewards_own_chat_that_his_message_brings_back_does_not_arrive_for_the_notifier(tmp_path):
    # John's word of 2026-12-03: "Just omit all conductor and steward messages altogether." The reply is in the
    # chat, and the chat in its run for the Fleet's steward screen; nothing notifies of it.
    ctx, d = sent_message(tmp_path)
    chat = close(get_item(ctx.db, STEWARD_CHAT), "resolved_elsewhere", "moved_on", float(NOW), ctx.cfg.tz)
    assert (chat["asker"]["steward"], chat["asker"]["conductor"]) == ("nix-steward", "nix-steward")
    put_item(ctx.db, {**chat, "blocking": {"value": True, "how": "declared", "blocks": None}}, float(NOW),
             ctx.tag_key)
    ctx.run = answering(ctx.calls, transcript=completed("Paused."))
    assert run(match_replies(ctx, NOW + 30)) == 1
    assert get_item(ctx.db, STEWARD_CHAT)["stream"] == "blocking"
    tick_once(ctx, NOW + 35)
    assert arrivals_of(ctx) == []

    ctx, d = sent_message(tmp_path / "quiet")                          # a chat that does not notify takes no arrival
    chat = close(get_item(ctx.db, STEWARD_CHAT), "resolved_elsewhere", "moved_on", float(NOW), ctx.cfg.tz)
    put_item(ctx.db, chat, float(NOW), ctx.tag_key)
    ctx.run = answering(ctx.calls, transcript=completed("Paused."))
    assert run(match_replies(ctx, NOW + 30)) == 1
    assert get_item(ctx.db, STEWARD_CHAT)["stream"] == "rest" and arrivals_of(ctx) == []


def test_a_reply_does_not_bring_a_discussions_chat_back_beside_a_question_of_its_session_that_stands(tmp_path):
    # The re-review's minor 4: a chat that a question took out is `superseded`, as one that a declared poll took
    # out is, and the reply reopened it while the card stood, for the next tick to close it again.
    from agent_inbox.currency import QUESTION_QUIET_S, UNDER_QUESTION
    from agent_inbox.engine import Engine
    from agent_inbox.store import events_after, meta_get
    from tests.fakes import FakeSources
    from tests.helpers import session_item
    ctx, d = sent_message(tmp_path)
    session = steward_session(ctx)
    put_item(ctx.db, {**get_item(ctx.db, STEWARD_CHAT), "source": "discussion"}, float(NOW), ctx.tag_key)
    card = session_item(ctx, "qna:00000000aaaa", "poll", "menu", session.id, ts(NOW), stream="blocking")
    ctx.engine = engine = Engine(ctx, None)

    def tick(at):
        ctx.clock.t = at
        engine.sources = FakeSources(now=at, router_rows=None, stewards={}, hosts={}, discussions=None)
        run(engine.tick())

    def in_stream(after):
        return [event["data"]["state"] for event in events_after(ctx.db, after, 500) if event["type"] == "item"
                and event["data"]["id"] == STEWARD_CHAT and event["data"]["stream"] is not None]
    tick(NOW + 5)                                                      # the card stands: the chat leaves under it
    left = get_item(ctx.db, STEWARD_CHAT)
    assert (left["state"], left["reason"]["code"]) == ("resolved_elsewhere", "superseded")
    since = ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
    ctx.run = answering(ctx.calls, transcript=completed("Paused. Shall I resume at noon?"))
    assert run(match_replies(ctx, NOW + 30)) == 1                      # the reply to his message, under the card
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], chat["ask"]) == ("resolved_elsewhere", None, "Shall I resume at noon?")
    assert json.loads(meta_get(ctx.db, UNDER_QUESTION)) == [STEWARD_CHAT]
    tick(NOW + 35)
    assert in_stream(since) == []                                      # not once beside the card
    put_item(ctx.db, close(card, "answered", "answered", NOW + 36, ctx.cfg.tz, key="1", secs=3), NOW + 36,
             ctx.tag_key)
    tick(NOW + 40)
    assert in_stream(since) == []
    tick(NOW + 35 + QUESTION_QUIET_S)
    assert get_item(ctx.db, STEWARD_CHAT)["stream"] == "rest" and in_stream(since) == ["open"]


def test_a_reply_that_brings_no_chat_back_and_one_to_a_continuation_arrive_nothing(tmp_path):
    blocking = {"value": True, "how": "declared", "blocks": None}
    ctx, d = sent_message(tmp_path)                                    # the chat is open: the reply brings nothing back
    put_item(ctx.db, {**get_item(ctx.db, STEWARD_CHAT), "blocking": blocking, "stream": "blocking"}, float(NOW),
             ctx.tag_key)
    ctx.run = answering(ctx.calls, transcript=completed("Paused."))
    assert run(match_replies(ctx, NOW + 30)) == 1
    assert get_item(ctx.db, STEWARD_CHAT)["stream"] == "blocking" and arrivals_of(ctx) == []

    ctx, d = sent_message(tmp_path / "continuation")                   # a Chat on a menu's typed nothing of his
    ctx.db.execute("UPDATE conductor_sends SET op = 'chat', message_id = NULL")
    chat = close(get_item(ctx.db, STEWARD_CHAT), "resolved_elsewhere", "moved_on", float(NOW), ctx.cfg.tz)
    put_item(ctx.db, {**chat, "blocking": blocking}, float(NOW), ctx.tag_key)
    ctx.run = answering(ctx.calls, transcript=completed("What would you like to clarify?"))
    assert run(match_replies(ctx, NOW + 30)) == 1
    assert get_item(ctx.db, STEWARD_CHAT)["stream"] == "blocking" and arrivals_of(ctx) == []


@pytest.mark.parametrize("state,code,back", [("resolved_elsewhere", "moved_on", True),
                                             ("done_for_now", "done_for_now", False)])
def test_a_stewards_chat_that_left_while_it_worked_on_an_answer_comes_back_with_its_receipt(tmp_path, state, code,
                                                                                          back):
    # Decision 4 of the first report: John's answer to a steward's question takes the steward's chat out, `moved_on`,
    # and the receipt brings it back. One that he put down himself stays down, as before (C3.4).
    ctx, d = setup(tmp_path)
    ctx.run = answering(ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
    run(go())
    put_item(ctx.db, reopen(get_item(ctx.db, STEWARD_CHAT)), float(NOW), ctx.tag_key)   # in the stream, as after a reply
    run(send(ctx, steward_session(ctx), "nix-4 A", chat_id=STEWARD_CHAT, op="answer", item_id=STQ))
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["chat"]["turn"]) == ("open", "agent")
    if code == "moved_on":
        tick_once(ctx, NOW + 5)                                        # rule 10 takes it out by its turn
    else:
        put_item(ctx.db, close(chat, state, code, float(NOW), ctx.cfg.tz), float(NOW), ctx.tag_key)
    left = get_item(ctx.db, STEWARD_CHAT)
    assert (left["state"], left["reason"]["code"]) == (state, code)
    ctx.run = answering(ctx.calls, transcript=completed("applied nix-4 A at 22:42Z"))
    assert run(match_replies(ctx, NOW + 30)) == 1
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"]) == (("open", "rest") if back else (state, None))
    tick_once(ctx, NOW + 35)
    assert get_item(ctx.db, STEWARD_CHAT)["state"] == ("open" if back else state)


def test_a_continuations_reply_whose_reading_by_the_model_is_still_to_come_is_left_to_the_engine(tmp_path):
    # The one reply that rule 11 still judges at the direct route: that of a continuation which typed nothing of
    # John's, a Chat on a menu's. With the model on, its reading is asked for and not waited for.
    from agent_inbox.asksmodel import AsksReader, Reading
    from agent_inbox.engine import Engine
    ctx, d = sent_message(tmp_path)
    ctx.db.execute("UPDATE conductor_sends SET op = 'chat', message_id = NULL")
    chat = close(get_item(ctx.db, STEWARD_CHAT), "resolved_elsewhere", "moved_on", float(NOW), ctx.cfg.tz)
    put_item(ctx.db, {**chat, "source": "discussion", "positron": False}, float(NOW), ctx.tag_key)
    asked = []

    async def model(turn, *, auth_file):
        asked.append(turn)
        return Reading(True, None, 0.9)
    ctx.cfg = dataclasses.replace(ctx.cfg, asks_model="jev")
    ctx.asks = AsksReader(ctx, reading=model)
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.run = answering(ctx.calls, transcript=completed("What would you like to clarify? I will wait."))

    async def go():
        assert await match_replies(ctx, NOW + 30) == 1
        chat = get_item(ctx.db, STEWARD_CHAT)
        assert (chat["state"], chat["stream"], chat["reason"]["code"]) == ("resolved_elsewhere", None, "moved_on")
        assert ctx.engine._new_agent_messages == {STEWARD_CHAT}    # for rule 5, once the reading is back
        await ctx.asks.drain()
    run(go())
    assert asked == ["What would you like to clarify? I will wait."]


@pytest.mark.parametrize("said,back", [("Noted.", False), ("What would you like to clarify?", True)])
def test_a_continuations_reply_brings_a_bound_chat_back_only_where_it_asks(tmp_path, said, back):
    ctx, d = sent_message(tmp_path)
    ctx.db.execute("UPDATE conductor_sends SET op = 'chat', message_id = NULL")
    chat = close(get_item(ctx.db, STEWARD_CHAT), "resolved_elsewhere", "moved_on", float(NOW), ctx.cfg.tz)
    put_item(ctx.db, {**chat, "source": "discussion"}, float(NOW), ctx.tag_key)
    ctx.run = answering(ctx.calls, transcript=completed(said))
    assert run(match_replies(ctx, NOW + 30)) == 1
    assert get_item(ctx.db, STEWARD_CHAT)["state"] == ("open" if back else "resolved_elsewhere")


def test_a_chat_out_as_moved_on_comes_back_when_its_send_ends_held_with_no_reply(tmp_path):
    # Decision 3 of the first report: "Held: no reply yet" is seen on the page, and not only inside the chat.
    ctx, d = sent_message(tmp_path)
    tick_once(ctx, NOW + 5)
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["reason"]["code"]) == ("resolved_elsewhere", "moved_on")
    ctx.run = answering(ctx.calls)  # every poll pending
    assert run(match_replies(ctx, NOW + 3600)) == 0 and get_item(ctx.db, STEWARD_CHAT)["state"] == "resolved_elsewhere"
    assert run(match_replies(ctx, NOW + 3660)) == 0 and rows(ctx)[0]["state"] == "held"
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["state"], chat["stream"], chat["reason"], chat["chat"]["turn"]) == ("open", "rest", None, "john")
    (john,) = messages(ctx)
    assert john["delivery"]["line"] == "Held: no reply yet; check the session"
    tick_once(ctx, NOW + 3665)
    assert get_item(ctx.db, STEWARD_CHAT)["state"] == "open"


def test_a_chat_done_for_now_stays_down_when_its_send_ends_held_with_no_reply(tmp_path):
    ctx, d = sent_message(tmp_path)
    chat = get_item(ctx.db, STEWARD_CHAT)
    put_item(ctx.db, close(chat, "done_for_now", "done_for_now", float(NOW), ctx.cfg.tz), float(NOW), ctx.tag_key)
    ctx.run = answering(ctx.calls)
    assert run(match_replies(ctx, NOW + 3660)) == 0 and rows(ctx)[0]["state"] == "held"
    assert get_item(ctx.db, STEWARD_CHAT)["state"] == "done_for_now"
