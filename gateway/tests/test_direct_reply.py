# gateway/tests/test_direct_reply.py
"""A reply under a message that the director does not know goes by the direct route (phase 2E's fix wave; John's
decision of 2026-11-15, J6, as the coordinator's ruling 22 builds it; contracts C1.2, C3.4, C7.3, C8.3, C8.4, C8.6,
CC-75; S2, S4 to S7 and S9 of the whole-branch review).

In a chat that a discussion binds, while the approved copy carries the handover, a message whose capture is of the
direct route's kind, the message named being none of the director's and the chat's newest agent message at
acceptance, is typed at the session's prompt by the direct route, under that route's own checks, with no binding and
nothing submitted to the director; every other capture of `other` is submitted and held as before. Send again is
judged the same way at its own tap. At the send, under the session's lock, the direct route types nothing into such a
session while a turn of its discussions is unsettled, or a discussion message of the gateway's own is on its way:
the message is held with Send again. A direct-routed message logs no `handover.held`. And withdrawal's rule 5
counts the request of every send of the gateway's own among those that the chat knows, so that John's own message
does not close his chat as `Answered at the terminal`."""
import json
import logging
import sqlite3
from contextlib import closing

import pytest

from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor, discussion
from agent_inbox.logrule import log_event
from agent_inbox.store import get_item, get_messages, put_item, txn
from tests.helpers import discussion_store_of, make_ctx, run, set_capabilities
from tests.test_engine_withdraw import DISCUSSION, T0, chat_sources, slot_after, turn
from tests.test_handover import (CHAT, DISCORD_EVENT, HANDOVER, MESSAGES, OTHER, bound_chat, events, named, payload,
                                 said)
from tests.test_session_chats import (AGAIN, BOUND, DISC, MID, NOW, ORIGINAL, RESEND, WORKER, WORKING,
                                      agent_deck_sends, calls, direct_sends, held_original, held_turn_sources, message,
                                      msg, records, resend_path, submits, unreachable)

# Test helpers
PAGE = "prose:" + "a" * 64                                   # a prose question's page, outside the discussion
SEND_REPLY = "reply:send:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"   # the session's reply to a send of the direct route's
DECLARED = "declared:" + "b" * 32                            # a declared question's response
TEXT = "Append speed most."
APP_TURN = "app:7c1e2b9a40d3:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"
SECOND = "9f3a4b5c-6d7e-4f8a-9b0c-1d2e3f4a5b6c"
SESSION = DISCUSSION.identity["session"]                     # the session of `test_engine_withdraw`'s chat: BOUND

def paged(tmp_path, key=PAGE, caps=HANDOVER):
    """BOUND's chat under a copy of `caps`, holding its discussion's opening and, after it, a message stored under
    `key`, which the director does not hold and which is the chat's newest: the context, the device, the id of the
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

# The route (J-2; ruling 22's first three bullets).

@pytest.mark.parametrize("key", [PAGE, SEND_REPLY, DECLARED])
def test_a_reply_under_a_message_the_director_does_not_hold_is_typed_by_the_direct_route(tmp_path, key):
    ctx, d, _, page = paged(tmp_path, key)
    ((status, _),) = calls(ctx, d, (MESSAGES, named(page)))
    got = payload(ctx, MID)                                                  # settled at acceptance, before the hold
    assert status == 202 and (got["route"], got["shown"], got["shown_kind"]) == ("conductor", "other", "not_directors")
    assert message(ctx, MID)["binding"] is None                              # no turn of the discussion's
    calls(ctx, d, tick=NOW + 4)
    ((argv, stdin),) = agent_deck_sends(ctx)
    assert argv[-1] == BOUND and "--no-tag" in argv and stdin == TEXT        # typed bare at the session's prompt
    assert submits(ctx) == [] and records(ctx, "discussion-call") == []      # nothing submitted to the director
    assert sends_of(ctx) == [("message", BOUND, MID, "sent")]
    sent = message(ctx, MID)["delivery"]
    assert (sent["state"], sent["line"]) == ("sent", "Sent; no reply matched yet")
    assert "handed_over" not in payload(ctx, MID)
    chat = get_item(ctx.db, CHAT)
    assert (chat["chat"]["route"], chat["chat"]["binding"], chat["state"]) == ("discussion", DISC, "open")

@pytest.mark.parametrize("case,kind", [
    ("null", "none"),                # the chat listed none: an old outbox entry, a Positron chat's text forgotten
    ("unknown", "unknown"),          # an id of no agent message of this chat
    ("not_newest", "not_newest"),    # a page that the session has since spoken after
    ("unnamed", "unnamed"),          # a director's key out of form
])
def test_every_other_capture_of_other_is_submitted_and_left_to_the_director(tmp_path, case, kind):
    # Ruling 22's second bullet, with ruling 17 and C3.4's "never put to a message that came after its tap": only the
    # positive match goes direct. Each of these is handed over as `other`, which the director holds.
    ctx, d, opening, page = paged(tmp_path)
    if case == "not_newest":
        said(ctx, f"reply:{DISCORD_EVENT}", NOW - 30)
    if case == "unnamed":
        page = said(ctx, f"later:{DISC}:0123", NOW - 20)
    shown = {"null": None, "unknown": "m-999999"}.get(case, page)
    calls(ctx, d, (MESSAGES, named(shown)), tick=NOW + 4)
    got = payload(ctx, MID)
    assert (got["route"], got["shown"], got["shown_kind"], got["handed_over"]) == ("discussion", "other", kind, True)
    assert submits(ctx) == [{"discussion_id": DISC, "body": TEXT, "event_id": f"app:{d}:{MID}", "shown": "other"}]
    assert agent_deck_sends(ctx) == [] and direct_sends(ctx) == 0 and message(ctx, MID)["binding"] == DISC

def test_a_null_under_a_directors_question_is_never_typed_by_the_direct_route(tmp_path):
    # S4 and S6: the chips are tappable before the chat has listed its messages, and the app then names none. The
    # chat's own newest agent message is the discussion's question here, and nothing may be typed bare under it.
    ctx, d = bound_chat(tmp_path, HANDOVER)
    said(ctx, f"disc:{DISC}", NOW - 600)
    calls(ctx, d, (MESSAGES, named(None)), tick=NOW + 4)
    assert payload(ctx, MID)["route"] == "discussion" and agent_deck_sends(ctx) == []
    assert [turn["shown"] for turn in submits(ctx)] == ["other"]

@pytest.mark.parametrize("caps", [None, Capabilities(r1=True, r2=True, r6=True, r8=True, no_then_chat=True)])
def test_without_the_marker_nothing_is_routed_by_the_capture(tmp_path, caps):
    # J6 applies only while the copy carries the handover (C3.4): a copy without it takes three keys, and the turn
    # goes by the 20 s rule as before, whatever the capture's kind.
    ctx, d, _, page = paged(tmp_path, caps=caps)
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    got = payload(ctx, MID)
    assert (got["route"], got["shown_kind"]) == ("discussion", "not_directors") and "handed_over" not in got
    assert submits(ctx) == [{"discussion_id": DISC, "body": TEXT, "event_id": f"app:{d}:{MID}"}]
    assert agent_deck_sends(ctx) == [] and message(ctx, MID)["binding"] == DISC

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
    # S5 and S9: the kind is settled before the route's checks run, so that the checks are the direct route's. The
    # same message under the discussion's own question goes to its discussion, which has none of these.
    ctx, d, opening, page = paged(tmp_path)
    fault(ctx)
    ((got, body),) = calls(ctx, d, (MESSAGES, named(page, text=text)))
    assert (got, body["error"]["code"]) == (status, code)
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0 and ctx.calls == []
    if code == "writes_disabled":
        ctx.cfg.kill_switch_path.unlink()
    said(ctx, f"reply:{DISCORD_EVENT}", NOW - 5)                             # the director's own is the newest again
    assert calls(ctx, d, (MESSAGES, msg(text=text)))[0][0] == 202 and payload(ctx, MID)["route"] == "discussion"

def test_the_discussion_paths_pause_refuses_neither_a_direct_reply_nor_a_turn_which_then_goes_direct(tmp_path):
    # Amended for J84: a message that would be a turn of the discussion goes by the direct route while the
    # discussion's path is paused, carried by the gateway itself, and binds no discussion.
    ctx, d, opening, page = paged(tmp_path)
    ctx.switches.pause_path("discussion", "router_drift", float(NOW))
    turned, taken = calls(ctx, d, (MESSAGES, named(opening, mid=SECOND)), (MESSAGES, named(page)))
    assert turned[0] == 202 and payload(ctx, SECOND)["route"] == "conductor" and message(ctx, SECOND)["binding"] is None
    assert taken[0] == 202 and payload(ctx, MID)["route"] == "conductor"

def test_a_replay_is_checked_on_the_path_its_row_keeps_and_captures_nothing_anew(tmp_path):
    # S9's verifier, point 4: once the capture decides the route, a bound id is read first, and its replay goes by
    # the route that its row keeps, whatever the chat has taken since.
    ctx, d, opening, page = paged(tmp_path)
    calls(ctx, d, (MESSAGES, named(page)))
    newer = said(ctx, f"reply:{DISCORD_EVENT}", NOW + 1)                     # the director's reply joins during the hold
    ctx.switches.pause_path("discussion", "router_drift", float(NOW))        # the path that a fresh capture would take
    ((status, again),) = calls(ctx, d, (MESSAGES, named(newer)))
    assert (status, again["replayed"]) == (202, True)
    got = payload(ctx, MID)
    assert (got["route"], got["shown_kind"]) == ("conductor", "not_directors")
    ctx.switches.pause_path("conductor", "router_drift", float(NOW))         # its own path's pause refuses no replay
    ((status, again),) = calls(ctx, d, (MESSAGES, named(newer)))             # either (J84): the row answers
    assert (status, again["replayed"]) == (202, True) and payload(ctx, MID)["route"] == "conductor"

def test_a_tick_during_a_direct_replys_send_leaves_it_as_its_executor_wrote_it(tmp_path):
    # M5: the row's route says which settle is the message's. A payload that still said `discussion` would have the
    # engine's settle of the messages left `sending` write this one Not sent while agent-deck types it.
    ctx, d, _, page = paged(tmp_path)
    inner, seen = ctx.run, []

    async def watching(argv, **kw):
        if "send" in argv:
            seen.append((await discussion.settle_left(ctx), message(ctx, MID)["delivery"]["state"]))
        return await inner(argv, **kw)
    ctx.run = watching
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    assert seen == [(0, "sending")] and message(ctx, MID)["delivery"]["state"] == "sent"

@pytest.mark.parametrize("names, kind, route", [("the run's newest", "not_directors", "conductor"),
                                                ("one left out", "not_newest", "discussion")])
def test_a_reply_that_names_a_page_of_a_run_is_taken_and_bound_as_before(tmp_path, names, kind, route):
    """CC-257: an older open page shows, and names, what a read of the chat now leaves out."""
    ctx, d, opening, older = paged(tmp_path, "prose:0123456789ab")
    newest = said(ctx, "prose:0123456789ab:1", NOW - 30, binding=None)
    assert [one["message_id"] for one in get_messages(ctx.db, CHAT, None, 10)[0]] == [newest, opening]
    ((status, _),) = calls(ctx, d, (MESSAGES, named(newest if names == "the run's newest" else older)))
    got = payload(ctx, MID)
    assert (status, got["route"], got["shown"], got["shown_kind"]) == (202, route, "other", kind)

# Send again (J-2; J1 stands, and a Send again is judged at its own tap).

def test_send_again_of_a_direct_reply_is_the_direct_routes(tmp_path):
    ctx, d, _, page = paged(tmp_path)
    ctx.sends.append(WORKING)                                                # agent-deck refuses before typing
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    held = message(ctx, MID)["delivery"]
    assert (held["state"], held["line"], held["resend"]) == ("held_unsent", "Not sent: the session is working", True)
    newer = said(ctx, f"reply:{DISCORD_EVENT}", NOW + 5)                     # whatever the chat shows by then
    ((status, _),) = calls(ctx, d, (resend_path(CHAT), {**AGAIN, "shown_message_id": newer}), tick=NOW + 10)
    got = payload(ctx, RESEND)
    assert status == 202 and got == {"route": "conductor", "resend_of": ORIGINAL, "hold_ms": 3000}   # nothing captured
    assert message(ctx, RESEND)["binding"] is None and submits(ctx) == []
    assert sends_of(ctx) == [("message", BOUND, MID, "refused"), ("resend", BOUND, RESEND, "sent")]
    assert [stdin for _, stdin in agent_deck_sends(ctx)] == [TEXT, TEXT]

def test_send_again_of_a_turn_the_director_held_goes_direct_where_the_chat_now_ends_with_a_message_he_does_not_hold(
        tmp_path):
    # Ruling 22: Send again is judged at its own acceptance as a message is. A row captured as `other` before the
    # change keeps no distinction and stays held (S6's verifier, point 4), and its Send again captures anew: where
    # the chat then ends with a page, no turn of the discussion could ever be bound, and the words go direct.
    ctx, d, _, page = paged(tmp_path)
    held_original(ctx, d, CHAT)
    ((status, _),) = calls(ctx, d, (resend_path(CHAT), {**AGAIN, "shown_message_id": page}))
    got = payload(ctx, RESEND)
    assert status == 202 and (got["route"], got["shown"], got["shown_kind"], got["resend_of"]) == (
        "conductor", "other", "not_directors", ORIGINAL)
    assert message(ctx, RESEND)["binding"] is None
    calls(ctx, d, tick=NOW + 4)
    assert submits(ctx) == [] and sends_of(ctx) == [("resend", BOUND, RESEND, "sent")]
    assert [stdin for _, stdin in agent_deck_sends(ctx)] == [TEXT]

@pytest.mark.parametrize("shown,kind", [("opening", "own_discussion"), (None, "none"), ("m-999999", "unknown")])
def test_send_again_of_a_turn_the_director_held_stays_its_discussions_otherwise(tmp_path, shown, kind):
    ctx, d, opening, page = paged(tmp_path)                                  # J1: the route that held the original
    held_original(ctx, d, CHAT)
    body = {**AGAIN, "shown_message_id": opening if shown == "opening" else shown}
    calls(ctx, d, (resend_path(CHAT), body), tick=NOW + 4)
    got = payload(ctx, RESEND)
    assert (got["route"], got["shown_kind"]) == ("discussion", kind) and message(ctx, RESEND)["binding"] == DISC
    assert len(submits(ctx)) == 1 and agent_deck_sends(ctx) == []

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

# One writer at a time (J-3; ruling 22's fourth bullet; S2 with its verifier's three precisions).

@pytest.mark.parametrize("event,state", [
    (APP_TURN, "received"),                  # S2's probes A and A2: a handed-over turn waits in the queue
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
    assert held_with_send_again(ctx, MID) and agent_deck_sends(ctx) == [] and submits(ctx) == []
    assert sends_of(ctx) == [("message", BOUND, MID, "refused")]
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "turn_unsettled")]
    assert ctx.db.execute("SELECT baseline FROM conductor_sends").fetchone()["baseline"] is None   # never begun
    log_event("test.listening")
    heard = [e["event"] for e in events(caplog)]
    assert "test.listening" in heard and "handover.held" not in heard        # J-5: no hold of the director's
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

@pytest.mark.parametrize("state", ["in_hold", "sending", "saved"])
def test_the_direct_route_types_nothing_while_a_discussion_message_of_the_gateways_own_is_on_its_way(tmp_path, caplog,
                                                                                                     state):
    # The verifier's first precision: the gateway's own discussion messages that the director's store does not yet
    # show count too. Here John's message under the opening stands so, and his reply under the page falls due.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, opening, page = paged(tmp_path)
    said(ctx, f"turn:{APP_TURN}", NOW - 5, sender="john")
    with txn(ctx.db):
        ctx.db.execute("UPDATE messages SET data = json_set(data, '$.delivery', json(?)) WHERE source_key = ?",
                       (json.dumps(discussion.delivery(state, None)), f"turn:{APP_TURN}"))
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    assert held_with_send_again(ctx, MID) and agent_deck_sends(ctx) == []
    assert [e["cause"] for e in events(caplog) if e["event"] == "conductor.one_writer"] == ["own"]

def test_a_saved_message_whose_turn_the_directors_store_shows_settled_holds_nothing_back(tmp_path):
    # ... "and not yet in the director's store": a message still read `saved`, up to a tick behind its turn, is
    # judged by the turn's own state once the store shows the turn.
    ctx, d, opening, page = paged(tmp_path)
    said(ctx, f"turn:{APP_TURN}", NOW - 5, sender="john")
    with txn(ctx.db):
        ctx.db.execute("UPDATE messages SET data = json_set(data, '$.delivery', json(?)) WHERE source_key = ?",
                       (json.dumps(discussion.delivery("saved", "Saved")), f"turn:{APP_TURN}"))
    turn_row(ctx, tmp_path, APP_TURN, "done")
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

def test_a_discussion_turn_is_submitted_while_a_direct_send_awaits_its_reply(tmp_path):
    # The verifier's third precision, pinned as accepted: the other order is not held. A turn handed over under the
    # director's own question while a direct-route send to the session is `sent` with no reply matched is submitted
    # as any turn; where it has the very words of that send, the director's native check may take the send for it
    # (S2's reverse probe). Holding the submit would refuse every answer to the director's question for as long as
    # the session works on the direct reply.
    ctx, d, opening, page = paged(tmp_path)
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    assert sends_of(ctx) == [("message", BOUND, MID, "sent")]
    calls(ctx, d, (MESSAGES, named(opening, mid=SECOND)), tick=NOW + 10)
    assert [turn["event_id"] for turn in submits(ctx)] == [f"app:{d}:{SECOND}"]
    assert message(ctx, SECOND)["delivery"]["state"] == "saved"

# The log (J-5).

def test_a_direct_routed_message_is_never_logged_as_a_hold_of_the_directors(tmp_path, caplog):
    # `handover.held` counts the director's holds alone. A direct-routed message that its own route holds, here by
    # agent-deck's refusal, is no turn, was handed over to nobody, and is logged nothing of it at any tick.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, _, page = paged(tmp_path)
    ctx.sends.append(WORKING)
    calls(ctx, d, (MESSAGES, named(page)), tick=NOW + 4)
    assert message(ctx, MID)["delivery"]["state"] == "held_unsent"
    for now in (NOW + 10, NOW + 20):
        run(Engine(ctx, held_turn_sources(ctx, d, now)).tick())
    got = payload(ctx, MID)
    assert "handed_over" not in got and "held_logged" not in got
    log_event("test.listening")
    heard = [e["event"] for e in events(caplog)]
    assert "test.listening" in heard and "handover.held" not in heard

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
