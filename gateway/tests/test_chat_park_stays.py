# gateway/tests/test_chat_park_stays.py
"""A chat that came back for a parked message which did not reach its session stays (C3.4, C1.8, CC-180; the
coordinator's rule of 2026-12-09): it is a row until John puts it down or writes in it, or its session answers.
No rule of the engine's ticks takes it out meanwhile, whatever the session's state: not a question of the session
that stands in the stream, not a session that is stopped or gone, not a turn that reads the agent's, not a newest
agent turn that asks nothing, and not a prose question that has left its pane. Each rule is run for ten minutes of
the clock, a tick every five seconds, as the engine runs them."""
import asyncio
import dataclasses
import json
import logging
import sqlite3
import sys
import uuid

import pytest

from agent_inbox import engine as engine_module
from agent_inbox.api.app import build_app
from agent_inbox.api.writes import bind_write
from agent_inbox.clock import ts
from agent_inbox.currency import stands_undelivered
from agent_inbox.devfleet import fake_cli, wardenfleet
from agent_inbox.engine import Engine
from agent_inbox.executors import discussion
from agent_inbox.executors.conductor import match_replies
from agent_inbox.lifecycle import close
from agent_inbox.model import blank_message
from agent_inbox.readers.catalog import HostState
from agent_inbox.receipts import new_receipt
from agent_inbox.store import events_after, get_item, get_messages, open_items, put_item, put_message, txn
from tests import test_discussion_chat as bound
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, fake_runner, run, signed
from tests.test_currency import read_of
from tests.test_declared_accept import (ARES, ARGV, ASK, BODY, SESSIONS, declare, failures, moved, page_pass, said,
                                        scene, tick_at)
from tests.test_declared_chat import AT_PROMPT
from tests.test_declared_leave import asked_in_a_reply
from tests.test_declared_chat import CHAT as DECLARED
from tests.test_declared_chat import accepted_chat
from tests.test_chat_park import (CHAT, PATH, in_the_stream, johns, lifecycle, newest_seq, opened, parking, stopped,
                                  streams_of)
from tests.test_conductor_route import NOT_FOUND, answering, completed, failed
from tests.test_devfleet import decoy_tmux, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_devfleet_warden import gateway_over
from tests.test_devfleet_warden import tick as fleet_tick
from tests.test_session_chats import (MID, NOW, WORKER, WORKER_PAGE, a_pass, agent_deck_sends, an_engine, calls, msg,
                                      result, tick)

OTHER_MID = "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"
# The stand-in catalog of the fixture fleet's gateway (`tests.test_devfleet_warden.gateway_over`) serves no fleet
# view, which the engine logs at each tick; nothing of these cases reads it.
HARNESS_OWN = ("engine.fleet_failed",)


@pytest.fixture(autouse=True)
def no_rule_failed(caplog):
    """A rule of the tick that raised would be logged and its item left where it is, which is what these cases
    look for: so each ends with no event in its log whose name ends `failed`, but the harness's own."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    yield
    assert [name for name in failures(caplog) if name not in HARNESS_OWN] == []
MINUTES = 10
EVERY_S = 5.0  # the engine's own pace (`engine.TICK_S`)


def listed_at(at):
    """Both hosts' listings got at `at`: each tick reads a listing of its own, as a gateway that runs does."""
    return {"hera": HostState(True, 0.0, at), "andoria-08": HostState(True, 0.0, at)}


def ten_minutes(ctx, engine, start, chat_id=CHAT, **over):
    """Ten minutes of the engine's ticks from `start`, each over a new listing: when the chat first stood out of
    the stream, as seconds from `start`, and None where it never did."""
    for step in range(1, int(MINUTES * 60 / EVERY_S) + 1):
        at = start + step * EVERY_S
        tick(ctx, engine, at, hosts=listed_at(at), **over)
        if get_item(ctx.db, chat_id)["stream"] is None:
            return step * EVERY_S
    return None


# Rule 9, the session is gone: stopped in the listing, and lacking from it.

def test_a_chat_back_for_a_message_that_a_stopped_session_did_not_take_stays_though_the_session_stays_stopped(tmp_path):
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    stopped(ctx)
    calls(ctx, d, tick=NOW + 4)
    assert johns(ctx)["state"] == "session_stopped" and lifecycle(ctx) == ("open", "rest", None, False)
    assert ten_minutes(ctx, an_engine(ctx), NOW + 4.0) is None
    assert lifecycle(ctx) == ("open", "rest", None, False)


def test_a_chat_back_for_a_message_not_sent_stays_though_its_session_is_gone_from_the_listing(tmp_path):
    ctx, d = opened(tmp_path)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking()), tick=NOW)
    assert johns(ctx)["state"] == "refused" and lifecycle(ctx) == ("open", "rest", None, False)
    gone = {key: session for key, session in ctx.catalog.sessions().items() if key != WORKER}
    assert ten_minutes(ctx, an_engine(ctx), float(NOW), sessions=gone) is None


def test_a_chat_that_no_undelivered_message_holds_leaves_with_its_stopped_session_as_before(tmp_path):
    # The control: rule 9 is as it was for a chat that stands in the stream for anything else.
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    stopped(ctx)
    left = ten_minutes(ctx, an_engine(ctx), float(NOW))
    assert left is not None and left <= 130.0 and lifecycle(ctx)[:3] == ("resolved_elsewhere", None, "session_ended")


def test_a_chat_that_was_a_row_again_before_the_message_failed_stays_for_it_too(tmp_path):
    # Something else brought the chat into the stream during the hold: the failure reopens nothing, and the chat
    # stands for the message all the same.
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    in_the_stream(ctx)
    stopped(ctx)
    calls(ctx, d, tick=NOW + 4)
    chat = get_item(ctx.db, CHAT)
    assert johns(ctx)["state"] == "session_stopped" and stands_undelivered(ctx.db, chat) is True
    assert ten_minutes(ctx, an_engine(ctx), NOW + 4.0) is None


# Rule 10, by its turn: another message of his in the chat still waits for its reply.

def two_messages(tmp_path):
    """A context whose worker's chat holds a parked message that was sent and waits for its reply, and a second
    that was not sent, which brought the chat back: its turn is the agent's, for the first."""
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, parking("Why did you stop?")), tick=NOW)
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True) and len(agent_deck_sends(ctx)) == 1
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking("/goal-resume", message_id=OTHER_MID, as_command=True)), tick=NOW)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["turn"]) == ("open", "rest", "agent")
    return ctx, d


def test_a_chat_back_for_a_message_not_sent_stays_while_an_earlier_message_of_his_waits_for_its_reply(tmp_path):
    ctx, d = two_messages(tmp_path)
    assert ten_minutes(ctx, an_engine(ctx), float(NOW)) is None


def test_the_sessions_answer_ends_the_stay_and_the_chat_is_judged_as_any_again(tmp_path):
    ctx, d = two_messages(tmp_path)
    assert stands_undelivered(ctx.db, get_item(ctx.db, CHAT)) is True
    ctx.run = answering(ctx.calls, identity={"session": WORKER, "tool": "claude", "thread": "t-1"},
                        transcript=completed("I stopped at the review step."))
    assert run(match_replies(ctx, NOW + 30)) == 1
    chat = get_item(ctx.db, CHAT)
    assert chat["stream"] is not None and stands_undelivered(ctx.db, chat) is False  # a row for the answer now


def test_his_own_next_message_ends_the_stay(tmp_path):
    ctx, d = opened(tmp_path)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking()), tick=NOW)
    assert stands_undelivered(ctx.db, get_item(ctx.db, CHAT)) is True
    calls(ctx, d, (PATH, msg("Then tell me why.", mid=OTHER_MID, hold_ms=0)), tick=NOW)
    chat = get_item(ctx.db, CHAT)
    assert stands_undelivered(ctx.db, chat) is False and chat["chat"]["turn"] == "agent"
    left = ten_minutes(ctx, an_engine(ctx), float(NOW))  # he wrote in it: it leaves by its turn, as any chat does
    assert left == EVERY_S and lifecycle(ctx)[:3] == ("resolved_elsewhere", None, "moved_on")


@pytest.mark.parametrize("key,ends", [("reply:send:made-up", True), ("prose:made-up", True), (None, True),
                                      ("shown:9a8b7c6d5e4f3a2b1c0d9e8f:0f0f", False)])
def test_an_agents_own_message_after_his_ends_the_stay_and_the_directors_word_about_a_hold_does_not(tmp_path, key,
                                                                                                 ends):
    ctx, d = opened(tmp_path)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking()), tick=NOW)
    said = blank_message(CHAT, None, "agent", ts(NOW + 30))
    said.update(text="Made-up words of the session.")
    with txn(ctx.db):
        put_message(ctx.db, said, NOW + 30.0, key, False)
    assert stands_undelivered(ctx.db, get_item(ctx.db, CHAT)) is (not ends)


def test_a_chat_stands_for_no_message_that_brought_nothing_back(tmp_path):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    assert stands_undelivered(ctx.db, get_item(ctx.db, CHAT)) is False  # no message of his at all
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, msg(hold_ms=0)), tick=NOW)  # one that did not park, refused: the chat stays as any
    assert johns(ctx)["state"] == "refused" and stands_undelivered(ctx.db, get_item(ctx.db, CHAT)) is False


def test_done_for_now_puts_it_down_and_nothing_brings_it_back(tmp_path):
    ctx, d = opened(tmp_path)
    ctx.sends.append(failed(2, NOT_FOUND))
    calls(ctx, d, (PATH, parking()), tick=NOW)
    ((status, _),) = calls(ctx, d, (f"/v1/chats/{CHAT}/done", {"hold_ms": 0}), tick=NOW)
    assert status == 202 and lifecycle(ctx)[:3] == ("done_for_now", None, "done_for_now")
    engine, seq = an_engine(ctx), newest_seq(ctx)
    for step in range(1, 25):
        tick(ctx, engine, NOW + step * EVERY_S, hosts=listed_at(NOW + step * EVERY_S))
    assert lifecycle(ctx)[:3] == ("done_for_now", None, "done_for_now") and set(streams_of(ctx, seq)) <= {None}


# Withdrawal's rule 3: the chat's prose question has left its pane.

def asking_in_its_pane(ctx):
    """The worker's chat in the stream on a prose question that the scanner paged at its pane, as the engine's fold
    leaves one (`engine._with_prose`): the question's place and kind in `native`, which rule 3 reads."""
    chat = in_the_stream(ctx)
    with txn(ctx.db):
        return put_item(ctx.db, {**chat, "native": {**chat["native"], "kind": "question",
                                                    "location": "local/ares-pipeline"}}, float(NOW), ctx.tag_key)


@pytest.mark.parametrize("parked", [True, False])
def test_a_chat_back_for_a_message_not_sent_stays_though_its_prose_question_has_left_the_pane(tmp_path, parked):
    ctx, d = opened(tmp_path)
    engine = an_engine(ctx)
    assert asking_in_its_pane(ctx)["native"]["kind"] == "question"
    if parked:
        ctx.sends.append(failed(2, NOT_FOUND))
        calls(ctx, d, (PATH, parking()), tick=NOW)
        assert johns(ctx)["state"] == "refused"
    assert lifecycle(ctx) == ("open", "rest", None, False)
    tick(ctx, engine, NOW + 120.0, state=a_pass(1), hosts=listed_at(NOW + 120.0))  # a clean pass: no question there
    if parked:
        assert lifecycle(ctx) == ("open", "rest", None, False)
        assert ten_minutes(ctx, engine, NOW + 120.0) is None
    else:  # the control: rule 3 is as it was for a chat that no undelivered message holds
        assert lifecycle(ctx)[:3] == ("resolved_elsewhere", None, "answered_in_pane")


# Rule 11, nothing asked, and rule 10 by the shaper's turn: a chat that a discussion binds.

def reporting():
    """The bound session's discussion, its opening a report that asks nothing."""
    return dataclasses.replace(bound.discussion(), context="The archive job finished. Two files were written.")


def test_a_bound_chat_back_for_a_turn_held_unsent_stays_though_its_newest_agent_turn_asks_nothing(tmp_path):
    ctx, d = bound.setup(tmp_path)
    fake = FakeSources(now=float(NOW), router_rows=[], stewards={}, sessions={bound.SID: bound.remote_session()},
                       discussions=([reporting()], []), hosts=listed_at(float(NOW)))
    engine = Engine(ctx, fake)
    run(engine.tick())
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await bound.message(c, d, hold_ms=1000, park=True)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    left = []
    for step in range(1, int(MINUTES * 60 / EVERY_S) + 1):
        fake.now = NOW + 4 + step * EVERY_S
        fake.hosts = listed_at(fake.now)
        fake.discussion_rows = ([reporting()], [bound.turn(d, state="held", hold="not-sent")])
        run(engine.tick())
        chat = get_item(ctx.db, bound.CHAT)
        if chat["stream"] is None:
            left.append((step * EVERY_S, (chat["reason"] or {}).get("code")))
            break
    assert johns(ctx, bound.CHAT)["state"] == "held_unsent" and left == []
    assert stands_undelivered(ctx.db, get_item(ctx.db, bound.CHAT)) is True
    # The director sends the turn after all: the message went, the stay is over, and the chat leaves by its turn.
    fake.now += EVERY_S
    fake.discussion_rows = ([reporting()], [bound.turn(d, state="waiting", sent_at=fake.now - 1.0)])
    run(engine.tick())
    chat = get_item(ctx.db, bound.CHAT)
    assert johns(ctx, bound.CHAT)["state"] == "sent" and stands_undelivered(ctx.db, chat) is False
    assert (chat["stream"], (chat["reason"] or {}).get("code")) == (None, "moved_on")


def test_a_held_turn_whose_bringing_back_fails_is_stored_with_it_or_not_at_all_and_the_next_tick_brings_it(
        tmp_path, monkeypatch):
    # No wait longer than a tick, and none for ever: the turn's delivery and the chat's return are one transaction,
    # so that a tick which cannot bring the chat back has not stored the delivery either, and the next one does both.
    ctx, d = bound.setup(tmp_path)
    fake = FakeSources(now=float(NOW), router_rows=[], stewards={}, sessions={bound.SID: bound.remote_session()},
                       discussions=([bound.discussion()], []), hosts=listed_at(float(NOW)))
    engine = Engine(ctx, fake)
    run(engine.tick())
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await bound.message(c, d, hold_ms=1000, park=True)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    real, failing = engine_module.back_undelivered, []
    def once(*args, **kwargs):
        if not failing:
            failing.append(True)
            raise sqlite3.OperationalError("database is locked")
        return real(*args, **kwargs)
    monkeypatch.setattr(engine_module, "back_undelivered", once)
    monkeypatch.setattr(sys.modules[__name__], "HARNESS_OWN", ("engine.fleet_failed", "message.failed"))
    fake.now, fake.discussion_rows = NOW + 9.0, ([bound.discussion()], [bound.turn(d, state="held", hold="not-sent")])
    run(engine.tick())
    assert failing and johns(ctx, bound.CHAT)["state"] != "held_unsent"  # not stored without the chat's return
    assert get_item(ctx.db, bound.CHAT)["stream"] is None
    fake.now = NOW + 14.0
    run(engine.tick())
    chat = get_item(ctx.db, bound.CHAT)
    assert johns(ctx, bound.CHAT)["state"] == "held_unsent" and (chat["state"], chat["stream"]) == ("open", "rest")


# Withdrawal's rule 5, the read of an open bound chat's session once a minute: a session that reads at work again
# under a request the chat knows "went on" (rule 10), which a held turn's wait excuses and a refused one's did not.

@pytest.mark.parametrize("parked", [True, False])
def test_a_bound_chat_back_for_a_turn_that_r2_refused_stays_though_its_session_reads_at_work_again(tmp_path, parked):
    ctx, d = bound.setup(tmp_path)
    at_work = read_of("pending", "r1", human="r1")  # under the discussion's own request, which the chat knows
    fake = FakeSources(now=float(NOW), router_rows=[], stewards={}, sessions={bound.SID: bound.remote_session()},
                       discussions=([bound.discussion()], []), hosts=listed_at(float(NOW)), question=at_work)
    engine = Engine(ctx, fake)
    run(engine.tick())
    ctx.run = fake_runner({"discussion-submit": bound.saved_reply(d, status="refused", reason="discussion_inactive")},
                          ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await bound.message(c, d, hold_ms=1000, park=parked)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    chat = get_item(ctx.db, bound.CHAT)
    assert johns(ctx, bound.CHAT)["state"] == "refused" and (chat["state"], chat["stream"]) == ("open", "rest")
    left = None
    for step in range(1, int(MINUTES * 60 / EVERY_S) + 1):
        fake.now = NOW + 4 + step * EVERY_S
        fake.hosts = listed_at(fake.now)
        run(engine.tick())
        chat = get_item(ctx.db, bound.CHAT)
        if chat["stream"] is None:
            left = (chat["reason"] or {}).get("code")
            break
    assert any(call[0] == "question" for call in fake.calls)  # rule 5 did read the session
    assert left == (None if parked else "moved_on")  # and the control: as before for a message that parked nothing


@pytest.mark.parametrize("read,leaves", [
    (read_of("pending", "r9", human="r1"), None),  # a request that is no human's, under one the chat knows: it went on
    (read_of("pending", "r9", human="r9"), "answered_in_pane"),  # he typed at the terminal himself: his own word
    (read_of("pending", "r9"), "answered_in_pane"),  # and so where the read cannot say who did, as before
])
def test_rule_5_takes_such_a_bound_chat_out_only_for_a_request_typed_at_the_terminal(tmp_path, read, leaves):
    ctx, d = bound.setup(tmp_path)
    fake = FakeSources(now=float(NOW), router_rows=[], stewards={}, sessions={bound.SID: bound.remote_session()},
                       discussions=([bound.discussion()], []), hosts=listed_at(float(NOW)), question=read)
    engine = Engine(ctx, fake)
    run(engine.tick())
    ctx.run = fake_runner({"discussion-submit": bound.saved_reply(d, status="refused", reason="discussion_inactive")},
                          ctx.calls)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await bound.message(c, d, hold_ms=1000, park=True)).status == 202
            await ctx.holds.tick(NOW + 4)
    run(go())
    assert get_item(ctx.db, bound.CHAT)["stream"] == "rest"
    left = None
    for step in range(1, int(MINUTES * 60 / EVERY_S) + 1):
        fake.now = NOW + 4 + step * EVERY_S
        fake.hosts = listed_at(fake.now)
        run(engine.tick())
        chat = get_item(ctx.db, bound.CHAT)
        if chat["stream"] is None:
            left = (chat["reason"] or {}).get("code")
            break
    assert any(call[0] == "question" for call in fake.calls) and left == leaves


# A chat that a declaration stands on (C8.12) is judged by the declaration's own rule, which closed it at once for a
# session that ended and for one that moved on.

def stand_undelivered(ctx, chat_id, at, *, park_back=True):
    """In the store, by hand: a message of John's in `chat_id` that parked the chat, was refused after its
    acceptance and brought the chat back, as `api.chats` and `executors.discussion.back_undelivered` leave one."""
    device, message_id = "7c1e2b9a40d3", str(uuid.uuid4())
    message = blank_message(chat_id, message_id, "john", ts(at))
    message.update(via="app", device_id=device, text="/goal-resume", delivery=discussion.delivery("refused", "Not sent"))
    with txn(ctx.db):
        put_message(ctx.db, message, at, discussion.turn_key(discussion.app_event(device, message_id)), False)
        bind_write(ctx.db, device, message_id, "message", chat_id, "0" * 64, str(uuid.uuid4()),
                   new_receipt("refused", "not_sent", "Not sent", at),
                   {"route": "conductor", "park": True, **({"park_back": True} if park_back else {})}, None, at)


@pytest.mark.parametrize("ended", ["not_listed", "stopped", "moved_on"])
@pytest.mark.parametrize("holds", [True, False])
def test_a_declared_chat_back_for_a_message_not_sent_stays_though_its_session_ends_or_moves_on(tmp_path, ended,
                                                                                            holds):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    assert get_item(ctx.db, DECLARED)["stream"] == "blocking"
    stand_undelivered(ctx, DECLARED, CTX_NOW + 6, park_back=holds)
    assert stands_undelivered(ctx.db, get_item(ctx.db, DECLARED)) is holds
    if ended == "moved_on":
        moved(sources, {"outcome": "completed", "request_id": "r2", "message_id": "m2", "body": "Something later."})
    else:
        sources.sessions = {key: one for key, one in SESSIONS.items() if key != ARES} if ended == "not_listed" else {
            **SESSIONS, ARES: dataclasses.replace(SESSIONS[ARES], status="stopped")}
    left = None
    for step in range(1, int(MINUTES * 60 / EVERY_S) + 1):
        at = CTX_NOW + 6 + step * EVERY_S
        sources.hosts = {"hera": HostState(True, 0.0, at)}
        tick_at(ctx, engine, sources, at)
        chat = get_item(ctx.db, DECLARED)
        if chat["stream"] is None:
            left = (step * EVERY_S, (chat["reason"] or {}).get("code"))
            break
    if holds:
        assert left is None
    else:  # the control: a message that brought no chat back holds none
        assert left is not None and left[0] <= 130.0


# "One wait, one row" at a declared question's acceptance (C8.12): the session's chat left as `superseded` under the
# new `ask:` item, where its newest agent message was that question's page, or the reply that asked it.

@pytest.mark.parametrize("holds", [True, False])
def test_a_chat_back_for_a_message_not_sent_stays_beside_the_ask_item_of_its_sessions_declared_question(tmp_path,
                                                                                                    holds):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 5)
    tick_at(ctx, engine, sources, CTX_NOW + 6)
    assert get_item(ctx.db, DECLARED)["state"] == "open"  # the page came first, folded into the chat
    stand_undelivered(ctx, DECLARED, CTX_NOW + 7, park_back=holds)
    sources.state_changed = False
    said(sources, BODY, at=CTX_NOW + 4)
    tick_at(ctx, engine, sources, CTX_NOW + 11)
    chat, ask = get_item(ctx.db, DECLARED), get_item(ctx.db, "ask:" + made["id"])
    assert ask["stream"] is not None  # the declared question is a row of its own either way
    assert (chat["state"], (chat["reason"] or {}).get("code")) == (
        ("open", None) if holds else ("resolved_elsewhere", "superseded"))


@pytest.mark.parametrize("holds", [True, False])
def test_a_chat_back_for_a_message_not_sent_stays_though_its_newest_reply_is_a_declared_poll(tmp_path, holds):
    ctx, engine, sources, spool, made = asked_in_a_reply(tmp_path)
    tick_at(ctx, engine, sources, CTX_NOW + 5)  # the reply is matched first: the chat is a row
    assert get_item(ctx.db, DECLARED)["stream"] == "blocking"
    stand_undelivered(ctx, DECLARED, CTX_NOW + 7, park_back=holds)
    said(sources, BODY, at=CTX_NOW + 4)
    tick_at(ctx, engine, sources, CTX_NOW + 10)
    chat = get_item(ctx.db, DECLARED)
    assert get_item(ctx.db, "ask:" + made["id"])["stream"] is not None
    assert (chat["state"], (chat["reason"] or {}).get("code")) == (
        ("open", None) if holds else ("resolved_elsewhere", "superseded"))


# The fixture fleet's own Pi session, held by pi-warden with no dialog (`dev-fleet warden --steer`), as the page's
# case stands it: the hold's item is a question of the session in the stream, and "one row for one question" took
# the chat out at the first tick after it came back.

def posted(ctx, path, payload):
    """`payload` posted by the context's device, and then every hold applied and every send of the direct route's
    ended: `(status, body)`."""
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=ctx.device + ".sig", scalar=1,
                             created=int(ctx.clock.now()))
            got = (r.status, await r.json())
            async with asyncio.timeout(20):
                while (ctx.db.execute("SELECT 1 FROM holds WHERE state = 'held'").fetchone()
                       or ctx.db.execute("SELECT 1 FROM conductor_sends WHERE state = 'sending'").fetchone()
                       or ctx.db.execute("SELECT 1 FROM messages WHERE json_extract(data, '$.delivery.state') IN "
                                         "('in_hold', 'sending')").fetchone()):
                    await asyncio.sleep(0.02)
            return got
    return run(go())


def test_the_fixture_fleets_held_pi_session_keeps_the_chat_of_a_resume_that_did_not_go(fleet_up, tmp_path,
                                                                                     monkeypatch):
    cfg = fleet_up
    wardenfleet.hold(cfg, steer=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    ctx.switches.pause_path("conductor", "router_drift", ctx.clock.now())  # as with no approved copy: the own way
    fleet_tick(ctx)
    (hold,) = open_items(ctx.db)
    assert hold["id"].startswith("page:") and hold["stream"] is not None  # the session's question, a row
    ctx.device, chat_id = enrol(ctx), f"chat:{session.id}"
    directory = cfg.state_dir / fake_cli.SEND_FAILS  # the fleet's one-use switch, written as the page's case does
    directory.mkdir(mode=0o700, exist_ok=True)
    (directory / session.id).write_text("")
    assert posted(ctx, "/v1/chats", {"session": session.id, "write_id": str(uuid.uuid4())})[0] == 200
    status, _ = posted(ctx, f"/v1/chats/{chat_id}/messages", {
        "message_id": str(uuid.uuid4()), "text": "/goal-resume", "as_command": True, "confirm": None, "hold_ms": 0,
        "shown_message_id": None, "park": True})
    assert status == 202
    chat = get_item(ctx.db, chat_id)
    assert johns(ctx, chat_id)["state"] == "held_uncertain" and (chat["state"], chat["stream"]) == ("open", "rest")
    seq = newest_seq(ctx)
    for step in range(1, int(MINUTES * 60 / EVERY_S) + 1):
        ctx.clock.t += EVERY_S
        fleet_tick(ctx)
        chat = get_item(ctx.db, chat_id)
        assert (chat["state"], chat["stream"]) == ("open", "rest"), (step * EVERY_S, chat["reason"])
    assert get_item(ctx.db, hold["id"])["stream"] is not None  # the question stood all the while
    assert all(e["data"]["stream"] is not None for e in events_after(ctx.db, seq, 5000)
               if e["type"] == "item" and e["data"]["id"] == chat_id)
    assert not (directory / session.id).exists() and [m["from"] for m in get_messages(ctx.db, chat_id, None, 9)[0]] \
        == ["john"]
