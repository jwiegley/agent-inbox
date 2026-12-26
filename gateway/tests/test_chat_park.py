# gateway/tests/test_chat_park.py
"""A message that parks its chat (C3.4, CC-180; John's J198 and J199 of 2026-12-08): `park` on John's message
closes the chat as Done for now does, in the transaction that accepts the message, so that a message which only sets
a session going lists no chat while the session works, and the session's reply brings the chat back once."""
import dataclasses
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.executors import discussion
from agent_inbox.executors.conductor import match_replies
from agent_inbox.lifecycle import close, reopen
from agent_inbox.notify.policy import level_of
from agent_inbox.store import events_after, get_item, get_messages, put_item, txn
from agent_inbox.engine import Engine
from agent_inbox.readers.catalog import Catalog
from agent_inbox.server import startup
from tests import test_discussion_chat as bound
from tests.fakes import FakeSources
from tests.helpers import client_for, enrol, fake_runner, run, signed
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)
from tests.test_conductor_route import NOT_FOUND, answering, completed, failed
from tests.test_session_chats import (LISTED, MID, NOW, SENT, STATUS, WORKER, WORKING, agent_deck_sends, an_engine,
                                      calls, msg, records, result, setup, spend_typed, tick)

CHAT = f"chat:{WORKER}"
PATH = f"/v1/chats/{CHAT}/messages"
OTHER_MID = "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"
RESUME = "/goal-resume"


def parking(text="Why did you stop?", *, park=True, **fields):
    """C3.4's body of a message of `text` that says `park`, with `fields` over the rest."""
    return {**msg(text, hold_ms=0), "park": park, **fields}


def opened(tmp_path):
    """A context whose worker's chat the open call has just made: empty, and out of the stream."""
    ctx, d = setup(tmp_path)
    ((status, body),) = calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert (status, body) == (200, {"chat_id": CHAT, "created": True})
    return ctx, d


def in_the_stream(ctx):
    """The worker's chat brought into its run of the stream, as an agent's message leaves one, and returned."""
    with txn(ctx.db):
        return put_item(ctx.db, reopen(get_item(ctx.db, CHAT)), float(NOW), ctx.tag_key)


def lifecycle(ctx):
    chat = get_item(ctx.db, CHAT)
    return chat["state"], chat["stream"], (chat["reason"] or {}).get("code"), chat["chat"]["parked"]


def listed(ctx, d, scalar=1):
    """The ids of the open items that the device `d` is served (C3.2), as a page that loads anew reads them."""
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/items", keyid=d + ".sig", scalar=scalar, created=NOW, query="state=open")
            assert r.status == 200
            return [item["id"] for item in (await r.json())["items"]]
    return run(go())


def streams_of(ctx, after=0):
    """The `stream` of each `item` event of the worker's chat after the seq `after`, oldest first."""
    return [e["data"]["stream"] for e in events_after(ctx.db, after, 500) if e["type"] == "item"
            and e["data"]["id"] == CHAT]


def newest_seq(ctx):
    return ctx.db.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()[0]


def arrivals(ctx):
    return ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals WHERE item_id = ?", (CHAT,)).fetchone()[0]


def replied(ctx, text, at):
    """The direct route's polls at `at`, the worker's session having completed a turn that said `text`: how many
    replies were matched."""
    ctx.run = answering(ctx.calls, identity={"session": WORKER, "tool": "claude", "thread": "t-1"},
                        transcript=completed(text))
    return run(match_replies(ctx, at))


# The gap between the two calls: a chat that nobody has written into is no row (C3.4).

def test_a_chat_that_the_open_call_makes_is_no_row_on_any_device(tmp_path):
    ctx, d = setup(tmp_path)
    other = enrol(ctx, 3)
    before = newest_seq(ctx)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert lifecycle(ctx) == ("done_for_now", None, None, False)
    assert CHAT not in listed(ctx, d) and CHAT not in listed(ctx, other, scalar=3)
    assert streams_of(ctx, before) == [None] and arrivals(ctx) == 0


# What `park` does.

def test_a_parked_message_lists_no_chat_while_the_session_works_and_its_reply_brings_the_chat_back_once(tmp_path):
    ctx, d = opened(tmp_path)
    other = enrol(ctx, 3)
    before = newest_seq(ctx)
    ((status, accepted),) = calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert status == 202 and accepted["message_id"] == MID
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True)  # in the accepting transaction, unsent yet
    assert agent_deck_sends(ctx) == [] and CHAT not in listed(ctx, d)
    calls(ctx, d, tick=NOW + 4)
    ((argv, stdin),) = agent_deck_sends(ctx)
    assert argv[-1] == WORKER and stdin == "Why did you stop?"
    chat = get_item(ctx.db, CHAT)
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True) and chat["chat"]["turn"] == "agent"
    assert chat["reason"]["text"].startswith("Done for now ")
    assert CHAT not in listed(ctx, d) and CHAT not in listed(ctx, other, scalar=3)  # a page loaded anew, either device
    assert set(streams_of(ctx, before)) == {None}  # no event of it ever put it into a run of the stream
    assert level_of(chat) is None and arrivals(ctx) == 0  # nothing notifies of his own message
    assert replied(ctx, "I stopped at the review step. Shall I go on?", NOW + 30) == 1
    assert lifecycle(ctx) == ("open", "rest", None, False)
    assert CHAT in listed(ctx, d) and CHAT in listed(ctx, other, scalar=3)
    john, agent = reversed(get_messages(ctx.db, CHAT, None, 100)[0])
    assert (john["delivery"]["state"], agent["text"]) == ("replied", "I stopped at the review step. Shall I go on?")
    assert replied(ctx, "More words.", NOW + 60) == 0 and lifecycle(ctx) == ("open", "rest", None, False)  # once


def test_a_parked_message_takes_a_chat_out_of_the_stream_before_its_hold_falls_due(tmp_path):
    ctx, d = opened(tmp_path)
    assert in_the_stream(ctx)["stream"] == "rest" and CHAT in listed(ctx, d)
    before = newest_seq(ctx)
    ((status, _),) = calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert status == 202 and agent_deck_sends(ctx) == []  # held: nothing is sent yet
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True)
    assert CHAT not in listed(ctx, d) and streams_of(ctx, before)[-1] is None
    (message,) = get_messages(ctx.db, CHAT, None, 100)[0]
    assert (message["delivery"]["state"], message["text"]) == ("in_hold", "Why did you stop?")
    calls(ctx, d, tick=NOW + 4)
    assert len(agent_deck_sends(ctx)) == 1 and lifecycle(ctx) == ("done_for_now", None, "done_for_now", True)


def test_a_parked_message_in_a_chat_done_for_now_parks_it_and_leaves_its_reason(tmp_path):
    ctx, d = opened(tmp_path)
    done = close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", NOW - 600, ctx.cfg.tz)
    with txn(ctx.db):
        put_item(ctx.db, done, float(NOW - 600), ctx.tag_key)
    calls(ctx, d, (PATH, parking()))
    chat = get_item(ctx.db, CHAT)
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True)
    assert chat["reason"] == done["reason"]  # the time he put it down, and not this message's


# A chat that he is just putting away (CC-242). Resume all appears as he leaves the last row, so its press comes within
# the seconds of that row's own Undo.

DONE = f"/v1/chats/{CHAT}/done"


def putting_away(write_id):
    return {"write_id": write_id, "hold_ms": 5000}


def hold_states(ctx):
    return [tuple(row) for row in ctx.db.execute("SELECT op, state FROM holds ORDER BY rowid")]


@pytest.mark.parametrize("park", [True, False])
def test_his_message_to_a_chat_that_he_is_just_putting_away_takes_that_as_done(tmp_path, park):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    (done, sent) = calls(ctx, d, (DONE, putting_away(OTHER_MID)), (PATH, parking(RESUME, as_command=True, park=park)),
                         tick=NOW)
    assert (done[0], sent[0]) == (202, 202)
    assert hold_states(ctx) == [("done", "applied"), ("message", "applied")]
    assert lifecycle(ctx)[:3] == ("done_for_now", None, "done_for_now")
    ((_, stdin),) = agent_deck_sends(ctx)
    assert stdin == RESUME
    calls(ctx, d, tick=NOW + 6)  # when the Done would have fallen due: nothing more
    assert lifecycle(ctx)[:3] == ("done_for_now", None, "done_for_now") and len(agent_deck_sends(ctx)) == 1


def test_a_message_from_another_device_waits_for_the_undo_of_the_one_that_is_putting_the_chat_away(tmp_path):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    other = enrol(ctx, 3)
    calls(ctx, d, (DONE, putting_away(OTHER_MID)))

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", PATH, keyid=other + ".sig", scalar=3, created=NOW,
                             body=json.dumps(parking()).encode())
            got = await r.json()
            return r.status, got["error"]["code"], got["winner"]["by"], got["winner"]["device_id"]
    assert run(go()) == (409, "already_answered", "app", d)
    assert hold_states(ctx) == [("done", "held")] and lifecycle(ctx)[0] == "held"


def test_a_parked_message_leaves_a_chat_that_left_for_another_reason_as_it_left(tmp_path):
    ctx, d = opened(tmp_path)
    left = close(in_the_stream(ctx), "resolved_elsewhere", "nothing_asked", NOW - 600, ctx.cfg.tz)
    with txn(ctx.db):
        put_item(ctx.db, left, float(NOW - 600), ctx.tag_key)
    calls(ctx, d, (PATH, parking()), tick=NOW)
    chat = get_item(ctx.db, CHAT)
    assert lifecycle(ctx) == ("resolved_elsewhere", None, "nothing_asked", False) and chat["reason"] == left["reason"]
    assert len(agent_deck_sends(ctx)) == 1
    assert replied(ctx, "Resumed.", NOW + 30) == 1 and lifecycle(ctx) == ("open", "rest", None, False)


def test_a_command_is_parked_as_any_message_and_typed_as_it_is(tmp_path):
    ctx, d = opened(tmp_path)
    ((status, _),) = calls(ctx, d, (PATH, parking(RESUME, as_command=True)), tick=NOW)
    assert status == 202 and lifecycle(ctx) == ("done_for_now", None, "done_for_now", True)
    ((_, stdin),) = agent_deck_sends(ctx)
    assert stdin == RESUME


def test_a_parked_message_of_a_discussions_chat_keeps_it_out_until_its_turns_reply(tmp_path):
    # A turn of the discussion's, as the store may keep one from before CC-271, whose reply the engine's ticks read.
    ctx, d = bound.setup(tmp_path)
    fake = FakeSources(now=float(NOW), router_rows=[], stewards={}, sessions={bound.SID: bound.remote_session()},
                       discussions=([bound.discussion()], []))
    engine = Engine(ctx, fake)
    run(engine.tick())  # the chat's opening question: the chat is a row
    assert get_item(ctx.db, bound.CHAT)["stream"] is not None
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await bound.message(c, d, hold_ms=1000, park=True)).status == 202
            parked = get_item(ctx.db, bound.CHAT)
            bound.as_a_turn(ctx, d)
            await ctx.holds.tick(NOW + 4)
            return parked
    parked = run(go())
    assert (parked["state"], parked["stream"], parked["chat"]["parked"]) == ("done_for_now", None, True)
    assert bound.sends(ctx) == []
    fake.now, fake.discussion_rows = float(NOW + 6), ([bound.discussion()], [bound.turn(d, "waiting",
                                                                                    sent_at=NOW + 5.0)])
    run(engine.tick())  # his turn sent and no agent message yet: out still
    chat = get_item(ctx.db, bound.CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("done_for_now", None, True)
    fake.discussion_rows = ([bound.discussion()], [bound.turn(d, "done", sent_at=NOW + 5.0,
                                                              result="Done. Shall I go on?")])
    run(engine.tick())
    chat = get_item(ctx.db, bound.CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("open", "rest", False)


# A body without the key, and one that says no (C0.2, CC-3).

@pytest.mark.parametrize("said", [{}, {"park": None}, {"park": False}])
def test_a_message_that_does_not_park_is_a_message_as_before(tmp_path, said):
    ctx, d = opened(tmp_path)
    ((status, accepted),) = calls(ctx, d, (PATH, {**msg(), **said}))
    assert status == 202 and lifecycle(ctx) == ("done_for_now", None, None, False)  # empty until it is sent
    calls(ctx, d, tick=NOW + 4)
    assert lifecycle(ctx) == ("open", "rest", None, False) and CHAT in listed(ctx, d)
    assert list(accepted) == ["hold_id", "due_at", "op", "target", "answer_id", "message_id", "replayed"]


@pytest.mark.parametrize("said", [{}, {"park": False}])
def test_a_message_that_does_not_park_leaves_a_chat_in_the_stream_there(tmp_path, said):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    calls(ctx, d, (PATH, {**msg(hold_ms=0), **said}), tick=NOW)
    assert lifecycle(ctx) == ("open", "rest", None, False) and len(agent_deck_sends(ctx)) == 1


@pytest.mark.parametrize("park", ["true", "", 1, 0, [], {}, [True]])
def test_a_park_that_is_no_boolean_is_malformed(tmp_path, park):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    ((status, body),) = calls(ctx, d, (PATH, parking(park=park)), tick=NOW)
    assert (status, body["error"]["code"]) == (400, "malformed")
    assert lifecycle(ctx) == ("open", "rest", None, False)
    assert get_messages(ctx.db, CHAT, None, 100)[0] == [] and agent_deck_sends(ctx) == []


def test_the_answer_to_a_parked_message_is_a_messages_own(tmp_path):
    ctx, d = opened(tmp_path)
    ((status, accepted),) = calls(ctx, d, (PATH, parking()))
    assert status == 202
    assert list(accepted) == ["hold_id", "due_at", "op", "target", "answer_id", "message_id", "replayed"]
    assert (accepted["op"], accepted["target"], accepted["message_id"], accepted["replayed"]) == (
        "message", CHAT, MID, False)


# A refusal parks nothing.

def refused_by_the_rate(ctx, d):
    spend_typed(ctx, d, left=-1)  # every token of the device's burst


@pytest.mark.parametrize("body,before,status,code", [
    (parking(RESUME), None, 422, "confirm_command"),                # a command not said to be one
    (parking("   "), None, 422, "empty_text"),
    (parking(), refused_by_the_rate, 429, "device_rate"),             # the last check before the acceptance
])
def test_a_parked_message_that_is_refused_parks_nothing(tmp_path, body, before, status, code):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    if before is not None:
        before(ctx, d)
    seq = newest_seq(ctx)
    ((got, answer),) = calls(ctx, d, (PATH, body), tick=NOW)
    assert (got, answer["error"]["code"]) == (status, code)
    assert lifecycle(ctx) == ("open", "rest", None, False) and streams_of(ctx, seq) == []
    assert CHAT in listed(ctx, d) and agent_deck_sends(ctx) == []


# A replay is the same answer, and parks nothing anew: the key is no part of what the id is bound to.

@pytest.mark.parametrize("again", [True, False, None])
def test_a_replay_of_a_parked_message_is_the_same_answer_and_parks_nothing_anew(tmp_path, again):
    ctx, d = opened(tmp_path)
    ((_, first),) = calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True)
    in_the_stream(ctx)  # as its reply would bring it back
    ((status, replay),) = calls(ctx, d, (PATH, parking(hold_ms=3000, park=again)))
    assert (status, replay) == (202, {**first, "replayed": True})
    assert lifecycle(ctx) == ("open", "rest", None, False)
    assert len(get_messages(ctx.db, CHAT, None, 100)[0]) == 1


def test_a_replay_that_parks_does_not_park_a_message_first_sent_without_it(tmp_path):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    ((_, first),) = calls(ctx, d, (PATH, msg(hold_ms=3000)))
    ((status, replay),) = calls(ctx, d, (PATH, parking(text=msg()["text"], hold_ms=3000)))
    assert (status, replay) == (202, {**first, "replayed": True})
    assert lifecycle(ctx) == ("open", "rest", None, False)


# The record (design 12.9): the flag's value, and no word of the text.

@pytest.mark.parametrize("said,kept", [({"park": True}, True), ({"park": False}, False), ({"park": None}, False),
                                       ({}, False)])
def test_the_messages_record_keeps_whether_it_parked_and_no_word_of_its_text(tmp_path, said, kept):
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, {**msg("A made-up sentence of his.", hold_ms=0), **said}))
    record = records(ctx, "message")[-1]
    assert (record["verdict"], record["park"], record["message_id"], record["target"]) == ("accepted", kept, MID, CHAT)
    assert "made-up" not in json.dumps(record)
    row = ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (MID,)).fetchone()
    assert json.loads(row["payload"])["park"] is kept


# A parked message that did not reach its session brings the chat back (the coordinator's ruling of 2026-12-09):
# he pressed a link and saw it sent, and must learn that it did not go. C2.2's delivery states, each by its name.

def johns(ctx, chat_id=CHAT):
    (message,) = [m for m in get_messages(ctx.db, chat_id, None, 100)[0] if m["from"] == "john"]
    return message["delivery"]


def johns_seq(ctx, chat_id=CHAT):
    (message,) = [m for m in get_messages(ctx.db, chat_id, None, 100)[0] if m["from"] == "john"]
    return message["seq"]


def stopped(ctx):
    """The catalog read again, the worker's session stopped in agent-deck's listing."""
    async def go():
        listed = [dict(row, status="stopped") if row["id"] == WORKER else row for row in LISTED]
        catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner({("list",): listed, ("conductor", "status"): STATUS}, []))
        await catalog.refresh_local()
        await catalog.refresh_conductors()
        ctx.catalog = catalog
    run(go())


@pytest.mark.parametrize("sent,before,state,line", [
    (WORKING, None, "held_unsent", "Not sent: the session is working"),          # agent-deck typed nothing
    (failed(2, NOT_FOUND), None, "refused", "Not sent"),                         # a session agent-deck cannot find
    (None, stopped, "session_stopped", "Session stopped 14:20; your message was not sent"),
    (result({**SENT, "tagged": True}), None, "held_uncertain", "Held: input may have landed; check the session"),
])
@pytest.mark.parametrize("was", ["empty", "in the stream"])
def test_a_parked_message_that_did_not_reach_its_session_brings_the_chat_back(tmp_path, sent, before, state, line, was):
    ctx, d = opened(tmp_path)
    if was == "in the stream":
        in_the_stream(ctx)
    if sent is not None:
        ctx.sends.append(sent)
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True)
    if before is not None:
        before(ctx)
    calls(ctx, d, tick=NOW + 4)
    assert (johns(ctx)["state"], johns(ctx)["line"]) == (state, line)
    assert lifecycle(ctx) == ("open", "rest", None, False) and CHAT in listed(ctx, d)
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "john"
    engine = an_engine(ctx)
    for at in (NOW + 10.0, NOW + 70.0, NOW + 130.0):  # no rule of the engine's ticks takes it out again
        tick(ctx, engine, at)
        assert lifecycle(ctx) == ("open", "rest", None, False), at


def test_a_parked_message_whose_hold_a_restart_drops_brings_the_chat_back(tmp_path):
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True)
    run(startup(ctx))
    assert (johns(ctx)["state"], johns(ctx)["line"]) == ("refused", "Not sent: gateway restarted")
    assert lifecycle(ctx) == ("open", "rest", None, False) and agent_deck_sends(ctx) == []


def test_a_message_that_did_not_park_brings_no_chat_back_when_it_is_not_sent(tmp_path):
    # Only the message that parked the chat brings it back: one sent into a chat that he had put down himself
    # leaves it there, as before.
    ctx, d = opened(tmp_path)
    done = close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", NOW - 600, ctx.cfg.tz)
    with txn(ctx.db):
        put_item(ctx.db, done, float(NOW - 600), ctx.tag_key)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, msg()), tick=NOW + 4)
    assert johns(ctx)["state"] == "refused" and lifecycle(ctx) == ("done_for_now", None, "done_for_now", False)


def test_a_parked_message_not_sent_brings_back_a_chat_that_had_left_for_another_reason(tmp_path):
    ctx, d = opened(tmp_path)
    left = close(in_the_stream(ctx), "resolved_elsewhere", "nothing_asked", NOW - 600, ctx.cfg.tz)
    with txn(ctx.db):
        put_item(ctx.db, left, float(NOW - 600), ctx.tag_key)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking()), tick=NOW)
    assert johns(ctx)["state"] == "refused" and lifecycle(ctx) == ("open", "rest", None, False)


def test_the_chat_that_an_undelivered_parked_message_brings_back_arrives_for_the_notifier_where_it_notifies(tmp_path):
    ctx, d = opened(tmp_path)
    blocking = {"value": True, "how": "declared", "blocks": None}  # a chat that notifies, as a declaration makes one
    with txn(ctx.db):
        put_item(ctx.db, {**in_the_stream(ctx), "blocking": blocking}, float(NOW), ctx.tag_key)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert arrivals(ctx) == 0
    calls(ctx, d, tick=NOW + 4)
    assert lifecycle(ctx)[:2] == ("open", "blocking")
    assert [tuple(row) for row in ctx.db.execute("SELECT state, seen_at FROM ha_arrivals WHERE item_id = ?",
                                                 (CHAT,))] == [("waiting", float(NOW))]  # the context's clock


def test_an_undelivered_parked_message_of_a_chat_that_does_not_notify_arrives_nothing(tmp_path):
    ctx, d = opened(tmp_path)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking()), tick=NOW)
    assert lifecycle(ctx) == ("open", "rest", None, False) and arrivals(ctx) == 0


@pytest.mark.parametrize("state,line,says", [
    ("held_unsent", "Held: nothing sent", True),
    ("held_unsent", "Not sent: the session is working", True),
    ("held_uncertain", "Held: input may have landed; check the session", True),
    ("refused", "Not sent", True),
    ("refused", "Not sent: gateway restarted", True),
    ("session_stopped", "Session stopped 14:20; your message was not sent", True),
    ("session_stopped", "Session stopped 14:20; sent; no reply", False),
    ("held_no_reply", "Held: no reply yet; check the session", False),
    ("cancelled", None, False),
    ("replied", None, False),
    ("in_hold", None, False), ("sending", "Sending", False), ("saved", "Saved", False),
    ("waiting", "Waiting for your previous message", False),
    ("not_picked_up", "Not yet picked up: check the bridge", False),
    ("sent", "Sent; no reply matched yet", False),
])
def test_which_of_a_messages_deliveries_say_that_it_did_not_reach_its_session(state, line, says):
    # C2.2's states, each by its name: the four that bring a parked chat back, and every other
    assert discussion.undelivered(discussion.delivery(state, line)) is says


def test_no_delivery_at_all_says_nothing():
    assert discussion.undelivered(None) is False


@pytest.mark.parametrize("meanwhile", ["in the stream", "held"])
def test_an_undelivered_parked_message_leaves_a_chat_that_is_a_row_already_or_held_as_it_is(tmp_path, meanwhile):
    ctx, d = opened(tmp_path)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    blocking = {"value": True, "how": "declared", "blocks": None}
    chat = {**get_item(ctx.db, CHAT), "blocking": blocking}
    with txn(ctx.db):  # something else moved the chat during the hold
        put_item(ctx.db, reopen(chat) if meanwhile == "in the stream" else {**chat, "state": "held", "reason": None},
                 float(NOW + 1), ctx.tag_key)
    before, seq = get_item(ctx.db, CHAT), newest_seq(ctx)
    calls(ctx, d, tick=NOW + 4)
    after = get_item(ctx.db, CHAT)
    assert johns(ctx)["state"] == "refused" and arrivals(ctx) == 0
    assert (after["state"], after["stream"], after["reason"]) == (before["state"], before["stream"], before["reason"])
    assert streams_of(ctx, seq) in ([], [before["stream"]])  # at most its turn's own rewrite, in the same place


# A chat that a discussion binds: a send that was refused, and the director's row of a turn as the engine reads it.

def bound_engine(tmp_path, *, remote=True):
    """A context whose bound chat stands in the stream on its opening question, with its engine and its sources, its
    session on andoria-08 when `remote`, else on hera."""
    ctx, d = bound.setup(tmp_path)
    session, host = (bound.remote_session(), "andoria-08") if remote else (ctx.catalog.session(bound.SID), "local")
    fake = FakeSources(now=float(NOW), router_rows=[], stewards={}, sessions={bound.SID: session},
                       discussions=([bound.discussion(host)], []))
    engine = Engine(ctx, fake)
    run(engine.tick())
    assert get_item(ctx.db, bound.CHAT)["stream"] is not None
    return ctx, d, engine, fake


def bound_parked(ctx, d, *, turned=True):
    """John's parked message accepted for the bound chat, made a turn of its discussion's when `turned`
    (`bound.as_a_turn`), and its hold applied: the chat as that leaves it."""
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await bound.message(c, d, hold_ms=1000, park=True)).status == 202
            if turned:
                bound.as_a_turn(ctx, d)
            await ctx.holds.tick(NOW + 4)
    run(go())
    chat = get_item(ctx.db, bound.CHAT)
    return chat["state"], chat["stream"], chat["chat"]["parked"]


def test_a_parked_message_refused_at_its_send_brings_a_bound_chat_back(tmp_path):
    ctx, d, _, _ = bound_engine(tmp_path, remote=False)
    bound.refuse_at_the_call(ctx)
    assert bound_parked(ctx, d, turned=False) == ("open", "rest", False)
    assert johns(ctx, bound.CHAT)["state"] == "refused"


@pytest.mark.parametrize("row,state,back", [
    ({"state": "held", "hold": "not-sent"}, "held_unsent", True),
    ({"state": "held", "hold": "uncertain"}, "held_uncertain", True),
    ({"state": "held", "hold": None}, "held_uncertain", True),            # a hold that says nothing reads uncertain
    ({"state": "held", "hold": "no-reply", "sent_at": NOW + 5.0}, "held_no_reply", False),  # sent: silence is no failure
    ({"state": "waiting", "sent_at": NOW + 5.0}, "sent", False),
    ({"state": "received"}, "saved", False),
])
def test_a_parked_turn_that_the_director_holds_unsent_brings_the_chat_back_once(tmp_path, row, state, back):
    ctx, d, engine, fake = bound_engine(tmp_path)
    assert bound_parked(ctx, d) == ("done_for_now", None, True)
    fake.now, fake.discussion_rows = float(NOW + 6), ([bound.discussion()], [bound.turn(d, **row)])
    run(engine.tick())
    chat = get_item(ctx.db, bound.CHAT)
    assert johns(ctx, bound.CHAT)["state"] == state
    assert (chat["stream"] is not None, chat["state"]) == (back, "open" if back else "done_for_now")
    assert chat["chat"]["parked"] is (not back)  # a turn's row unparks nothing by itself, as before
    if back:
        fake.now = float(NOW + 66)
        run(engine.tick())  # it stays for the hold's line: no rule of the tick takes it out again
        assert get_item(ctx.db, bound.CHAT)["stream"] is not None
        with txn(ctx.db):  # he puts it down himself: the same row of the turn brings it back no second time
            put_item(ctx.db, close(get_item(ctx.db, bound.CHAT), "done_for_now", "done_for_now", NOW + 70,
                                   ctx.cfg.tz), float(NOW + 70), ctx.tag_key)
        again = bound.turn(d, **{**row, "created": NOW + 2.0})  # the row read anew: the message is written again
        fake.now, fake.discussion_rows = float(NOW + 126), ([bound.discussion()], [again])
        seq = johns_seq(ctx, bound.CHAT)
        run(engine.tick())
        assert johns_seq(ctx, bound.CHAT) > seq and johns(ctx, bound.CHAT)["state"] == state
        assert get_item(ctx.db, bound.CHAT)["stream"] is None


@pytest.mark.parametrize("row,line", [
    ({"state": "received"}, "your message was not sent"),
    ({"state": "waiting", "sent_at": NOW + 5.0}, "sent; no reply"),
])
def test_a_parked_turn_that_the_director_still_has_for_a_stopped_session_brings_no_chat_back(tmp_path, row, line):
    # The discussion route's `session_stopped` is no end of the turn: the director has it still, and sends it when
    # the session is back. A chat with such a turn leaves by its turn (C1.8's rule 10), parked or not, so nothing
    # is brought in to leave at once: no event of the chat puts it into the stream.
    ctx, d, engine, fake = bound_engine(tmp_path)
    assert bound_parked(ctx, d) == ("done_for_now", None, True)
    before = newest_seq(ctx)
    gone = dataclasses.replace(bound.remote_session(), status="stopped")
    fake.now, fake.sessions = float(NOW + 6), {bound.SID: gone}
    fake.discussion_rows = ([bound.discussion()], [bound.turn(d, **row)])
    run(engine.tick())
    delivery = johns(ctx, bound.CHAT)
    assert delivery["state"] == "session_stopped" and delivery["line"].endswith(line)
    assert get_item(ctx.db, bound.CHAT)["stream"] is None
    assert all(e["data"]["stream"] is None for e in events_after(ctx.db, before, 500)
               if e["type"] == "item" and e["data"]["id"] == bound.CHAT)


# A Positron session's chat (C1.6): parked and brought back as any, and nothing of its words in an event or a log.

POSITRON = "9b8a7c6d-1794005000"  # the Positron group's session of the fixture listing


@pytest.mark.parametrize("sent,ends", [(None, "replied"), (failed(2, NOT_FOUND), "refused")])
def test_a_positron_sessions_chat_is_parked_and_brought_back_with_no_word_of_it_in_an_event_or_a_log(tmp_path, caplog,
                                                                                                   sent, ends):
    ctx, d = setup(tmp_path)
    chat_id, asked, said = f"chat:{POSITRON}", "Why did the made-up kernel job stop?", "Made-up kernels wait on a rebase."
    if sent is not None:
        ctx.sends.append(sent)
    with caplog.at_level("DEBUG"):
        calls(ctx, d, ("/v1/chats", {"session": POSITRON}))
        ((status, _),) = calls(ctx, d, (f"/v1/chats/{chat_id}/messages", parking(asked, hold_ms=3000)))
        chat = get_item(ctx.db, chat_id)
        assert status == 202 and chat["positron"] is True
        assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("done_for_now", None, True)
        calls(ctx, d, tick=NOW + 4)
        if sent is None:
            ctx.run = answering(ctx.calls, identity={"session": POSITRON, "tool": "claude", "thread": "t-1"},
                                transcript=completed(said))
            assert run(match_replies(ctx, NOW + 30)) == 1
    chat = get_item(ctx.db, chat_id)
    assert (chat["state"], chat["stream"] is not None, chat["chat"]["parked"]) == ("open", True, False)
    stored = list(reversed(get_messages(ctx.db, chat_id, None, 100)[0]))
    assert stored[0]["delivery"]["state"] == ends and stored[0]["text"] == asked  # stored whole, served withheld
    events = events_after(ctx.db, 0, 500)
    sent_messages = [e["data"] for e in events if e["type"] == "message"]
    assert sent_messages and all(m["withheld"] and m["text"] is None for m in sent_messages)
    told = json.dumps(events) + caplog.text + json.dumps(records(ctx, "message"))
    assert "made-up" not in told.lower() and "kernel" not in told.lower()


# What a parked message leaves when it was sent and got no reply: as a chat that he put down by Done for now
# (UX-9). Silence is no failure. His own Undo of one brings the chat back as it stood (CC-181), which
# tests/test_chat_park_undo.py holds; until then it left the chat done for now, and a case here pinned that.
def test_a_parked_message_that_gets_no_reply_in_its_hour_leaves_the_chat_out_and_parked_no_longer(tmp_path):
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, parking()), tick=NOW)
    ctx.run = answering(ctx.calls, identity={"session": WORKER, "tool": "claude", "thread": "t-1"})  # each poll pending
    assert run(match_replies(ctx, NOW + 3601)) == 0
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", False)
    (message,) = get_messages(ctx.db, CHAT, None, 100)[0]
    assert message["delivery"]["state"] == "held_no_reply"


def test_the_time_of_a_parked_chats_close_is_the_acceptances(tmp_path):
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert get_item(ctx.db, CHAT)["reason"]["at"] == ts(NOW)
