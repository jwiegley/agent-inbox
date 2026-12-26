# gateway/tests/test_direct_reply.py
"""A message of John's in a chat that a discussion binds goes by the direct route, as in every chat (CC-271; John's
decision of 2026-11-15, J6; contracts C1.2, C3.4, C8.3, C8.4, C8.6, CC-75; S2, S5 and S9 of the whole-branch review).

Whatever message the body says the chat showed, it is typed at the session's prompt, under the direct route's own checks,
with no binding and nothing submitted to the director, and so is its Send again. At the send, under the session's lock,
the direct route types nothing into such a session while a turn of its discussions is unsettled: the message is held with
Send again. And withdrawal's rule 5 counts the request of every send of the gateway's own among those that the chat
knows, so that John's own message does not close his chat as `Answered at the terminal`."""
import json
import logging
import sqlite3
from contextlib import closing

import pytest

from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor
from agent_inbox.model import blank_message
from agent_inbox.store import get_item, put_item, put_message, txn
from tests.helpers import discussion_store_of, events, make_ctx, run, set_capabilities
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)
from tests.test_engine_withdraw import DISCUSSION, T0, chat_sources, slot_after, turn
from tests.test_session_chats import (AGAIN, BOUND, DISC, MID, NOW, ORIGINAL, RESEND, WORKER, WORKING,
                                      agent_deck_sends, calls, held_original, message, msg, records, resend_path, setup,
                                      unreachable)

# Test helpers
CHAT = f"chat:{BOUND}"
OTHER = "0f1e2d3c4b5a69788796a5b4"                       # another discussion than the chat binds
DISCORD_EVENT = "1435990000000000123"                    # a Discord turn's event
HANDOVER = Capabilities(r1=True, r2=True, handover=True)
MESSAGES = f"/v1/chats/{CHAT}/messages"
PAGE = "prose:" + "a" * 64                                   # a prose question's page, outside the discussion
SEND_REPLY = "reply:send:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"   # the session's reply to a send of the direct route's
DECLARED = "declared:" + "b" * 32                            # a declared question's response
TEXT = "Append speed most."
APP_TURN = "app:7c1e2b9a40d3:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
SECOND = "9f3a4b5c-6d7e-4f8a-9b0c-1d2e3f4a5b6c"
SESSION = DISCUSSION.identity["session"]                     # the session of `test_engine_withdraw`'s chat: BOUND

def bound_chat(tmp_path, caps=None):
    """`setup`'s context with BOUND's chat opened, and the copy's capabilities `caps` where given."""
    ctx, d = setup(tmp_path)
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    if caps is not None:
        set_capabilities(ctx, caps)
    return ctx, d

def said(ctx, key, at, *, binding=DISC, sender="agent", chat_id=CHAT):
    """A message stored under the source key `key` at `at`, the agent's unless `sender` says otherwise: its id."""
    stored = blank_message(chat_id, None, sender, ts(at))
    stored.update(text="words", binding=binding)
    with txn(ctx.db):
        return put_message(ctx.db, stored, at, key, False)["message_id"]

def payload(ctx, write_id):
    return json.loads(ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (write_id,)).fetchone()["payload"])

def named(shown, **over):
    return {**msg(**over), "shown_message_id": shown}

def paged(tmp_path, key=PAGE, caps=HANDOVER):
    """BOUND's chat under a copy of `caps`, holding its discussion's opening and, after it, a message stored under
    `key`, the chat's newest: the context, the device, the id of the
    opening and the id of that message."""
    ctx, d = bound_chat(tmp_path, caps)
    opening = said(ctx, f"disc:{DISC}", NOW - 600)
    return ctx, d, opening, said(ctx, key, NOW - 60, binding=None)

def turn_row(ctx, tmp_path, event, state, *, of=DISC, hold=None, created=NOW - 30):
    """A turn written into the discussion store, as the director's worker or R2 leaves one."""
    with closing(sqlite3.connect(discussion_store_of(ctx.cfg, tmp_path))) as db, db:
        db.execute("INSERT INTO turns (event, discussion, body, state, created, hold) VALUES (?, ?, ?, ?, ?, ?)",
                   (event, of, "Yes.", state, created, hold))

def sends_of(ctx):
    return [tuple(row) for row in ctx.db.execute("SELECT op, session_id, message_id, state FROM conductor_sends")]

def held_with_send_again(ctx, message_id):
    got = message(ctx, message_id)["delivery"]
    return (got["state"], got["line"], got["resend"]) == ("held_unsent", "Held: nothing sent", True)

# The route.

@pytest.mark.parametrize("caps", [None, HANDOVER])                           # whatever copy is approved
@pytest.mark.parametrize("shows", ["missing", "null", "opening", "page", "unknown", 7])
def test_a_message_in_a_bound_chat_is_typed_by_the_direct_route_whatever_it_says_the_chat_showed(tmp_path, shows, caps):
    ctx, d, opening, page = paged(tmp_path, caps=caps)
    ctx.switches.pause_path("discussion", "router_drift", float(NOW))        # no path of the copy's is asked for
    shown = {"null": None, "opening": opening, "page": page, "unknown": "m-999999"}.get(shows, shows)
    ((status, _),) = calls(ctx, d, (MESSAGES, msg() if shows == "missing" else named(shown)))
    got = payload(ctx, MID)
    assert status == 202 and got["route"] == "conductor" and not {"shown", "shown_kind"} & set(got)
    assert message(ctx, MID)["binding"] is None                              # no turn of the discussion's
    calls(ctx, d, tick=NOW + 4)
    ((argv, stdin),) = agent_deck_sends(ctx)
    assert argv[-1] == BOUND and "--no-tag" in argv and stdin == TEXT        # typed bare at the session's prompt
    assert records(ctx, "discussion-call") == [] and sends_of(ctx) == [("message", BOUND, MID, "sent")]
    sent = message(ctx, MID)["delivery"]
    assert (sent["state"], sent["line"]) == ("sent", "Sent; no reply matched yet")
    chat = get_item(ctx.db, CHAT)
    assert (chat["chat"]["route"], chat["chat"]["binding"], chat["state"]) == ("discussion", DISC, "open")


def _host_down(ctx):
    unreachable(ctx, "hera")

def _a_stewards(ctx):
    chat = get_item(ctx.db, CHAT)
    with txn(ctx.db):
        put_item(ctx.db, {**chat, "asker": {**chat["asker"], "steward": "nix-steward"}}, NOW, ctx.tag_key)

def _killed(ctx):
    ctx.cfg.kill_switch_path.write_text("")

@pytest.mark.parametrize("fault,text,status,code", [
    (_host_down, TEXT, 503, "host_unreachable"),                 # C3.4's check of the direct route's host
    (_killed, TEXT, 503, "writes_disabled"),                     # the kill switch; the path's pause refuses none (J84)
    (_a_stewards, "nix-4 a", 422, "use_answer_bar"),             # the steward's grammar (C8.6, SEC-1)
    (_a_stewards, "pause", 422, "confirm_control"),
])
def test_a_direct_reply_meets_the_direct_routes_own_checks_before_its_hold(tmp_path, fault, text, status, code):
    ctx, d, opening, page = paged(tmp_path)
    fault(ctx)
    ((got, body),) = calls(ctx, d, (MESSAGES, named(page, text=text)))
    assert (got, body["error"]["code"]) == (status, code)
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0 and ctx.calls == []

# Send again.

def test_send_again_of_a_direct_reply_is_the_direct_routes(tmp_path):
    ctx, d, _, page = paged(tmp_path)
    ctx.sends.append(WORKING)                                                # agent-deck refuses before typing
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    held = message(ctx, MID)["delivery"]
    assert (held["state"], held["line"], held["resend"]) == ("held_unsent", "Not sent: the session is working", True)
    newer = said(ctx, f"reply:{DISCORD_EVENT}", NOW + 5)                     # whatever the chat shows by then
    ((status, _),) = calls(ctx, d, (resend_path(CHAT), {**AGAIN, "shown_message_id": newer}), tick=NOW + 10)
    got = payload(ctx, RESEND)
    assert status == 202 and got == {"route": "conductor", "resend_of": ORIGINAL, "hold_ms": 3000}
    assert message(ctx, RESEND)["binding"] is None
    assert sends_of(ctx) == [("message", BOUND, MID, "refused"), ("resend", BOUND, RESEND, "sent")]
    assert [stdin for _, stdin in agent_deck_sends(ctx)] == [TEXT, TEXT]

def test_send_again_of_a_turn_the_director_held_goes_direct(tmp_path):
    ctx, d, _, page = paged(tmp_path)
    held_original(ctx, d, CHAT)
    ((status, _),) = calls(ctx, d, (resend_path(CHAT), {**AGAIN, "shown_message_id": page}))
    got = payload(ctx, RESEND)
    assert status == 202 and got == {"route": "conductor", "resend_of": ORIGINAL, "hold_ms": 3000}
    assert message(ctx, RESEND)["binding"] is None
    calls(ctx, d, tick=NOW + 4)
    assert sends_of(ctx) == [("resend", BOUND, RESEND, "sent")]
    assert [stdin for _, stdin in agent_deck_sends(ctx)] == [TEXT]

@pytest.mark.parametrize("fault,code", [(_host_down, "host_unreachable"), (_killed, "writes_disabled"),
                                        (_a_stewards, "use_answer_bar")])
def test_a_send_again_that_goes_direct_meets_the_direct_routes_checks(tmp_path, fault, code):
    ctx, d, _, page = paged(tmp_path)
    held_original(ctx, d, CHAT)
    with txn(ctx.db):                                                        # words that a steward's grammar refuses
        ctx.db.execute("UPDATE messages SET data = json_set(data, '$.text', 'nix-4 a') WHERE message_id = ?",
                       (ORIGINAL,))
    fault(ctx)
    ((status, body),) = calls(ctx, d, (resend_path(CHAT), {**AGAIN, "shown_message_id": page}))
    assert body["error"]["code"] == code and ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0
    assert message(ctx, ORIGINAL)["delivery"]["resend"] is True

# One writer at a time (S2 of the whole-branch review).

@pytest.mark.parametrize("event,state", [
    (APP_TURN, "received"),                  # S2's probes A and A2: a turn waits in the queue
    (APP_TURN, "submitting"),
    (APP_TURN, "waiting"),                   # probe E: the turn was sent, and the session works on it
    (DISCORD_EVENT, "received"), (DISCORD_EVENT, "waiting"),     # a Discord turn's counts as much
])
def test_the_direct_route_types_nothing_while_a_turn_of_the_sessions_discussions_is_unsettled(tmp_path, caplog, event,
                                                                                              state):
    # The director reads bare words typed meanwhile as the waiting turn's own send, or holds the turn that waits
    # (S2's probes on 77796b7): so the sequence ends held here, with nothing typed, and Send again is John's.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, _, page = paged(tmp_path)
    turn_row(ctx, tmp_path, event, state)
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    assert held_with_send_again(ctx, MID) and agent_deck_sends(ctx) == []
    assert sends_of(ctx) == [("message", BOUND, MID, "refused")]
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "turn_unsettled")]
    assert ctx.db.execute("SELECT baseline FROM conductor_sends").fetchone()["baseline"] is None   # never begun
    assert [(e["op"], e["cause"]) for e in events(caplog) if e["event"] == "conductor.one_writer"] == [
        ("message", "turn")]

@pytest.mark.parametrize("state,hold", [("done", None), ("ready", None), ("notice", None), ("held", "not-sent"),
                                        ("held", "uncertain"), ("held", "no-reply")])
def test_a_settled_turn_holds_nothing_back(tmp_path, state, hold):
    ctx, d, _, page = paged(tmp_path)
    turn_row(ctx, tmp_path, DISCORD_EVENT, state, hold=hold)
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    assert sends_of(ctx) == [("message", BOUND, MID, "sent")] and len(agent_deck_sends(ctx)) == 1

def test_an_unsettled_turn_of_another_sessions_discussion_holds_nothing_back(tmp_path):
    ctx, d, _, page = paged(tmp_path)
    with closing(sqlite3.connect(discussion_store_of(ctx.cfg, tmp_path))) as db, db:
        db.execute("INSERT INTO discussions (id, location, identity, context, state, created) VALUES (?, ?, ?, ?, ?, ?)",
                   (OTHER, "local/ares-pipeline", json.dumps({"session": WORKER}), "Which host?", "active", NOW - 500))
    turn_row(ctx, tmp_path, DISCORD_EVENT, "waiting", of=OTHER)
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    assert sends_of(ctx) == [("message", BOUND, MID, "sent")]

def test_a_discussion_store_that_cannot_be_read_holds_the_direct_reply(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, _, page = paged(tmp_path)                                        # held is the safe side
    discussion_store_of(ctx.cfg, tmp_path).unlink()
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    assert held_with_send_again(ctx, MID) and agent_deck_sends(ctx) == []
    assert [e["cause"] for e in events(caplog) if e["event"] == "conductor.one_writer"] == ["unread"]

def test_the_check_is_made_at_the_send_under_the_sessions_lock_and_send_again_types_once_the_turn_has_settled(tmp_path):
    # The verifier's second precision: a fresh read at the send, not at acceptance. The turn arrives during the
    # undo hold, after the message was accepted; and once it has settled, Send again goes through.
    ctx, d, _, page = paged(tmp_path)
    calls(ctx, d, (MESSAGES, named(page)))
    turn_row(ctx, tmp_path, DISCORD_EVENT, "received")
    locked = []
    inner = ctx.sources.discussions

    async def reading():
        locked.append(ctx.locks.lock(BOUND).locked())
        return await inner()
    ctx.sources.discussions = reading
    calls(ctx, d, tick=NOW + 4)
    assert held_with_send_again(ctx, MID) and locked == [True]
    with closing(sqlite3.connect(discussion_store_of(ctx.cfg, tmp_path))) as db, db:
        db.execute("UPDATE turns SET state = 'done'")
    calls(ctx, d, (resend_path(CHAT), AGAIN), tick=NOW + 10)
    assert sends_of(ctx) == [("message", BOUND, MID, "refused"), ("resend", BOUND, RESEND, "sent")]
    assert [stdin for _, stdin in agent_deck_sends(ctx)] == [TEXT]

@pytest.mark.parametrize("caps", [HANDOVER, Capabilities(r1=True, r2=True, r6=True, r8=True, no_then_chat=True)])
def test_every_sender_of_the_direct_route_into_a_bound_session_waits_its_turn(tmp_path, caps):
    # The verifier's second precision again: placed at the send, the check covers the label of a declared poll's
    # chosen option, which the direct route types bare into a bound session too (C8.12). And it holds with or
    # without the handover (R4 of the fix wave's return; C8.6): the label was typed bare before the marker was, and
    # the director's reading of bare words that reach a waiting turn's transcript is older than the handover.
    ctx, d, _, page = paged(tmp_path, caps=caps)
    turn_row(ctx, tmp_path, DISCORD_EVENT, "waiting")
    sent = run(conductor.send(ctx, ctx.catalog.session(BOUND), "Yes", chat_id=CHAT, op="answer",
                              item_id="ask:" + "c" * 32))
    assert (sent["state"], sent["code"]) == ("refused", "turn_unsettled") and agent_deck_sends(ctx) == []

def test_a_chat_that_no_discussion_binds_is_sent_to_as_before(tmp_path):
    # The bound: no change to a chat that no discussion binds. The store is not read for it at all.
    ctx, d = bound_chat(tmp_path, HANDOVER)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    reads = []

    async def reading():
        reads.append(1)
    ctx.sources.discussions = reading
    calls(ctx, d, (f"/v1/chats/chat:{WORKER}/messages", named(None)), tick=NOW + 4)
    assert sends_of(ctx) == [("message", WORKER, MID, "sent")] and reads == []

# Rule 5 knows the gateway's own sends (J-4; ruling 22's fifth bullet; S5 with its verifier's changes).

OPENING_TURN = [turn("1435990000000000000", T0 - 3000, "native:r2")]
JOHNS = "native:johns-direct-prompt"                         # the request that the session took John's own send as

def own_send(ctx, state, *, request=None, baseline=True, send_id="s-1"):
    """A row of the direct route's for a send into the chat's session: `state`, with a baseline, which says that
    agent-deck was called for it, unless `baseline` is false, and with the request that a poll gave it, if any."""
    kept = {"identity": {}, "state": {}, **({} if request is None else {"request_id": request})}
    with txn(ctx.db):
        ctx.db.execute("INSERT OR REPLACE INTO conductor_sends (send_id, session_id, chat_id, op, prompt, baseline, "
                       "state, created_at) VALUES (?, ?, ?, 'message', 'Append speed most.', ?, ?, ?)",
                       (send_id, SESSION, CHAT, json.dumps(kept) if baseline else None, state, T0 + 1))

def read_at(ctx, engine, at, observed):
    """The engine's tick at `at`, its `question` read of the chat's session finding `observed` as the newest
    request: the chat's state then, and its reason's text."""
    engine.sources = chat_sources(at, OPENING_TURN, observed)
    run(engine.tick())
    chat = get_item(ctx.db, CHAT)
    return chat["state"], (chat["reason"] or {}).get("text")

def open_chat_of(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, chat_sources(T0, OPENING_TURN))
    run(engine.tick())
    assert get_item(ctx.db, CHAT)["state"] == "open"
    return ctx, engine, slot_after(CHAT, T0)

@pytest.mark.parametrize("state", ["sending", "sent"])
def test_rule_5_leaves_the_chat_open_through_johns_own_direct_message_and_through_its_reply(tmp_path, monkeypatch,
                                                                                           state):
    # S5's probe as its test: the minute read finds the request of John's own direct-route message, which no
    # discussion and no turn owns. While the send's request is not on record the chat is not judged; once a poll
    # gave it, it is a request that the chat knows, whatever the send's state, so that the read a minute after the
    # reply does not close the chat either. A request that nothing of the gateway's sent still closes it.
    ctx, engine, at = open_chat_of(tmp_path)
    if state == "sending":                                                   # agent-deck is called for it now
        monkeypatch.setitem(conductor._FLIGHTS, "s-1", conductor._Flight(conductor._Send(SESSION, CHAT, "message",
                                                                                         None, None, None, None)))
    own_send(ctx, state)
    assert read_at(ctx, engine, at, JOHNS) == ("open", None)
    own_send(ctx, "replied", request=JOHNS)                                  # the reply is matched
    assert read_at(ctx, engine, at + 60, JOHNS) == ("open", None)
    assert read_at(ctx, engine, at + 120, "native:typed-in-the-pane") == ("resolved_elsewhere", "Answered at the terminal")

@pytest.mark.parametrize("state", ["sent", "uncertain", "held", "replied"])
def test_a_send_that_may_have_typed_with_no_request_on_record_leaves_the_chat_unjudged(tmp_path, state):
    # ... as a turn past `received` whose request is not on record does (`_unjudged`): any request would read as
    # one the gateway did not send. A send held `uncertain`, or held for want of a reply, is in that case too.
    ctx, engine, at = open_chat_of(tmp_path)
    own_send(ctx, state)
    assert read_at(ctx, engine, at, "native:whatever-it-was") == ("open", None)
    own_send(ctx, state, request=JOHNS)                                      # judged again once it is on record
    assert read_at(ctx, engine, at + 60, "native:typed-in-the-pane")[0] == "resolved_elsewhere"

@pytest.mark.parametrize("state,baseline", [("refused", False), ("refused", True)])
def test_a_send_that_typed_nothing_shields_nothing(tmp_path, state, baseline):
    # The guard is for what the gateway may have typed: a send refused before agent-deck typed is no request of
    # anyone's, and the chat is judged as before.
    ctx, engine, at = open_chat_of(tmp_path)
    own_send(ctx, state, baseline=baseline)
    assert read_at(ctx, engine, at, "native:typed-in-the-pane") == ("resolved_elsewhere", "Answered at the terminal")

def test_a_send_into_another_session_says_nothing_of_this_chat(tmp_path):
    ctx, engine, at = open_chat_of(tmp_path)
    own_send(ctx, "sent")
    with txn(ctx.db):
        ctx.db.execute("UPDATE conductor_sends SET session_id = ?", (WORKER,))
    assert read_at(ctx, engine, at, "native:typed-in-the-pane")[0] == "resolved_elsewhere"

# The chat's turn while a send of the direct route's waits for its reply (R6 of the fix wave's return).

@pytest.mark.parametrize("caps", [HANDOVER, None])
def test_a_bound_chats_turn_stays_the_agents_while_a_direct_send_of_the_chat_awaits_its_reply(tmp_path, caps):
    # The send's own settle gives the chat to the agent (`conductor._turn_follows`), and the shaper, which reads
    # the discussion store alone, gives it back to John unless a turn of a discussion is unfinished: a working
    # session moves its row at once, so the chat read as John's turn while his direct reply was being answered.
    ctx, engine, at = open_chat_of(tmp_path)
    if caps is not None:
        set_capabilities(ctx, caps)
    own_send(ctx, "sent", request=JOHNS)
    with txn(ctx.db):
        conductor._turn_follows(ctx, CHAT, T0 + 2)                           # as the send's settle leaves the chat
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "agent"
    run(Engine(ctx, chat_sources(T0 + 5, OPENING_TURN)).tick())              # a restart: the chat is shaped again
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "agent"
    own_send(ctx, "replied", request=JOHNS)                                  # its reply is matched
    run(Engine(ctx, chat_sources(T0 + 10, OPENING_TURN)).tick())
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "john"
