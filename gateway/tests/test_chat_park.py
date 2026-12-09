# gateway/tests/test_chat_park.py
"""A message that parks its chat (C3.4, CC-180; John's J198 and J199 of 2026-12-08): `park` on John's message
closes the chat as Done for now does, in the transaction that accepts the message, so that a message which only sets
a session going lists no chat while the session works, and the session's reply brings the chat back once."""
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.executors.conductor import match_replies
from agent_inbox.lifecycle import close, reopen
from agent_inbox.notify.policy import level_of
from agent_inbox.store import events_after, get_item, get_messages, put_item, txn
from agent_inbox.engine import Engine
from tests import test_discussion_chat as bound
from tests.fakes import FakeSources
from tests.helpers import client_for, enrol, run, signed
from tests.test_conductor_route import answering, completed
from tests.test_session_chats import (MID, NOW, WORKER, agent_deck_sends, calls, msg, records, setup, spend_typed)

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
    other = enrol(ctx, 3, 4)
    before = newest_seq(ctx)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert lifecycle(ctx) == ("done_for_now", None, None, False)
    assert CHAT not in listed(ctx, d) and CHAT not in listed(ctx, other, scalar=3)
    assert streams_of(ctx, before) == [None] and arrivals(ctx) == 0


# What `park` does.

def test_a_parked_message_lists_no_chat_while_the_session_works_and_its_reply_brings_the_chat_back_once(tmp_path):
    ctx, d = opened(tmp_path)
    other = enrol(ctx, 3, 4)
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
    # The discussion route, whose replies the engine's ticks read (withdrawal's rule 5): as the case of Done for
    # now with his turn unfinished, `test_a_parked_chat_comes_back_unread_with_its_turns_reply`, with the one call.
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
            await ctx.holds.tick(NOW + 4)
            return parked
    parked = run(go())
    assert (parked["state"], parked["stream"], parked["chat"]["parked"]) == ("done_for_now", None, True)
    assert len(bound.launcher_calls(ctx)) == 1  # his turn, handed to the director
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


# What a parked message leaves when it comes to nothing: as a chat that he put down by Done for now (UX-9).

def test_an_undone_parked_message_leaves_the_chat_done_for_now_and_parked_no_longer(tmp_path):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    ((_, accepted),) = calls(ctx, d, (PATH, parking(hold_ms=3000)))
    async def undo():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "DELETE", f"/v1/holds/{accepted['hold_id']}", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
            await ctx.holds.tick(NOW + 4)
    run(undo())
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", False) and agent_deck_sends(ctx) == []
    (message,) = get_messages(ctx.db, CHAT, None, 100)[0]
    assert message["delivery"]["state"] == "cancelled"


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
