# gateway/tests/test_chat_park_undo.py
"""His Undo of a message that parked its chat brings the chat back as it stood (C3.4, C1.8, CC-181; John's J206 and
J210 of 2026-12-09): since a message sent from the chat's own screen may park too, a typed message goes with his
hold, and its Undo is on the strip. The chat that was a row before the message is a row again, as it was, and
stays one; a chat that was no row stays out; and a message that he took back is no message for the rules that
read his newest one."""
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.currency import stands_undelivered, waits_on_held
from agent_inbox.devfleet import fake_cli, wardenfleet
from agent_inbox.engine import Engine, _fold_kept
from agent_inbox.executors import discussion
from agent_inbox.executors.conductor import match_replies
from agent_inbox.lifecycle import close
from agent_inbox.model import blank_message
from agent_inbox.server import startup
from agent_inbox.store import events_after, get_item, get_messages, open_items, put_item, put_message, txn
from tests import test_discussion_chat as bound
from tests import test_fold_kept as fold
from tests.fakes import FakeSources
from tests.helpers import client_for, enrol, make_ctx, run, signed
from tests.test_chat_park import (CHAT, PATH, in_the_stream, johns, lifecycle, listed, newest_seq, opened, parking,
                                  stopped, streams_of)
from tests.test_chat_park_stays import EVERY_S, MINUTES, listed_at, posted, ten_minutes
from tests.test_conductor_route import answering, completed
from tests.test_devfleet import decoy_tmux, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_devfleet_warden import gateway_over
from tests.test_devfleet_warden import tick as fleet_tick
from tests.test_session_chats import MID, NOW, WORKER, agent_deck_sends, an_engine, calls, msg, tick

OTHER_MID = "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"


def undone(ctx, d, hold_id, at=NOW + 1):
    """His Undo of the hold `hold_id`, by the signed call, and the holds' tick after it: the call's status."""
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "DELETE", f"/v1/holds/{hold_id}", keyid=d + ".sig", scalar=1, created=NOW,
                             query="write_id=" + str(uuid.uuid4()))
            await ctx.holds.tick(at + 4)
            return r.status
    return run(go())


def parked_and_undone(ctx, d, **fields):
    """A parked message of his, held, and his Undo of it: the chat as the park left it, before the Undo."""
    ((status, accepted),) = calls(ctx, d, (PATH, parking(hold_ms=3000, **fields)))
    assert status == 202
    parked = get_item(ctx.db, CHAT)
    assert undone(ctx, d, accepted["hold_id"]) == 200
    return parked


def whole(chat):
    """Everything of a chat's item but what any write moves: its seq and rev."""
    return {key: value for key, value in chat.items() if key not in ("seq", "rev")}


# A chat that was a row before the message is a row again, as it was.

def test_his_undo_of_a_parked_message_brings_back_the_chat_that_was_a_row_as_it_stood(tmp_path):
    ctx, d = opened(tmp_path)
    other = enrol(ctx, 3, 4)
    own = {"enabled": True, "via": "conductor", "reason": None}  # its own escape, as a shaper gives a chat one
    with txn(ctx.db):
        chat = in_the_stream(ctx)
        before = put_item(ctx.db, {**chat, "escapes": {**chat["escapes"], "chat": own}}, float(NOW), ctx.tag_key)
    assert (before["state"], before["stream"], before["chat"]["turn"], before["chat"]["parked"]) == (
        "open", "rest", "john", False)
    parked = parked_and_undone(ctx, d)
    assert (parked["state"], parked["stream"], parked["chat"]["parked"]) == ("done_for_now", None, True)
    assert parked["escapes"] == before["escapes"]  # a chat keeps its own at a close: nothing of them to put back
    after = get_item(ctx.db, CHAT)
    assert whole(after) == whole(before)  # its state, no reason, its run, its turn, its escapes, not parked
    assert (after["state"], after["stream"], after["reason"], after["chat"]["parked"]) == ("open", "rest", None, False)
    assert johns(ctx)["state"] == "cancelled" and agent_deck_sends(ctx) == []
    assert CHAT in listed(ctx, d) and CHAT in listed(ctx, other, scalar=3)


def test_the_chat_that_his_undo_brought_back_arrives_nothing_and_takes_no_send(tmp_path):
    ctx, d = opened(tmp_path)
    blocking = {"value": True, "how": "declared", "blocks": None}
    with txn(ctx.db):
        before = put_item(ctx.db, {**in_the_stream(ctx), "blocking": blocking, "stream": "blocking"}, float(NOW),
                          ctx.tag_key)
    rows = ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0]
    parked_and_undone(ctx, d)
    after = get_item(ctx.db, CHAT)
    assert (after["state"], after["stream"]) == ("open", "blocking") and whole(after) == whole(before)
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0] == rows  # his own taking back: no arrival
    calls(ctx, d, tick=NOW + 30)
    assert agent_deck_sends(ctx) == []


@pytest.mark.parametrize("state,code", [("uncertain", "uncertain")])
def test_a_chat_that_stood_in_its_run_in_another_state_comes_back_in_that_state_with_its_reason(tmp_path, state,
                                                                                               code):
    ctx, d = opened(tmp_path)
    with txn(ctx.db):
        before = put_item(ctx.db, close(in_the_stream(ctx), state, code, NOW - 60, ctx.cfg.tz), float(NOW - 60),
                          ctx.tag_key)
    assert before["stream"] == "rest"
    parked_and_undone(ctx, d)
    assert whole(get_item(ctx.db, CHAT)) == whole(before)


# It stays back: the first tick, and ten minutes of them, as the same chat with no message stays.

@pytest.mark.parametrize("typed", [True, False])
def test_the_chat_that_his_undo_brought_back_stays_through_the_ticks_as_one_he_never_wrote_in(tmp_path, typed):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    if typed:
        parked_and_undone(ctx, d)
    seq, engine = newest_seq(ctx), an_engine(ctx)
    tick(ctx, engine, NOW + 5.0, hosts=listed_at(NOW + 5.0))  # the first tick after his Undo
    assert lifecycle(ctx) == ("open", "rest", None, False)
    assert ten_minutes(ctx, engine, NOW + 5.0) is None
    assert set(streams_of(ctx, seq)) <= {"rest"}  # and no event ever took it out


@pytest.mark.parametrize("typed", [True, False])
def test_a_bound_chat_that_his_undo_brought_back_stays_through_the_ticks_as_one_he_never_wrote_in(tmp_path, typed):
    ctx, d = bound.setup(tmp_path)
    fake = FakeSources(now=float(NOW), router_rows=[], stewards={}, sessions={bound.SID: bound.remote_session()},
                       discussions=([bound.discussion()], []), hosts=listed_at(float(NOW)))
    engine = Engine(ctx, fake)
    run(engine.tick())
    before = get_item(ctx.db, bound.CHAT)
    assert before["stream"] == "rest"
    if typed:
        async def go():
            async with client_for(build_app(ctx)) as c:
                r = await bound.message(c, d, hold_ms=3000, park=True)
                hold_id = (await r.json())["hold_id"]
                assert get_item(ctx.db, bound.CHAT)["stream"] is None
                assert (await bound.undo(c, d, hold_id)).status == 200
                await ctx.holds.tick(NOW + 5)
        run(go())
        assert whole(get_item(ctx.db, bound.CHAT)) == whole(before) and bound.launcher_calls(ctx) == []
    for step in range(1, int(MINUTES * 60 / EVERY_S) + 1):
        fake.now = NOW + step * EVERY_S
        fake.hosts = listed_at(fake.now)
        run(engine.tick())
        chat = get_item(ctx.db, bound.CHAT)
        assert (chat["state"], chat["stream"]) == ("open", "rest"), (step * EVERY_S, chat["reason"])


def test_the_chat_comes_back_unparked_though_an_earlier_message_of_his_still_waits_for_its_reply(tmp_path):
    # His turn is unfinished still, for the earlier message, so the turn's end leaves `parked` as it is: the Undo
    # itself takes it off a chat that is a row again.
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, msg(hold_ms=0)), tick=NOW)  # sent, awaiting its reply: the chat a row, its turn the agent's
    before = get_item(ctx.db, CHAT)
    assert (before["stream"], before["chat"]["turn"], before["chat"]["parked"]) == ("rest", "agent", False)
    parked = parked_and_undone(ctx, d, message_id=OTHER_MID)
    assert parked["chat"]["parked"] is True
    assert whole(get_item(ctx.db, CHAT)) == whole(before)


# A chat that was no row before the message stays out, as it was.

def test_his_undo_leaves_a_chat_that_a_call_made_empty_again(tmp_path):
    ctx, d = opened(tmp_path)
    before = get_item(ctx.db, CHAT)
    assert (before["state"], before["stream"], before["reason"]) == ("done_for_now", None, None)
    parked = parked_and_undone(ctx, d)
    assert parked["reason"]["code"] == "done_for_now"
    assert whole(get_item(ctx.db, CHAT)) == whole(before)  # empty, as an undone message that parked nothing leaves it
    calls(ctx, d, (PATH, msg(mid=OTHER_MID, hold_ms=0)), tick=NOW)
    assert lifecycle(ctx) == ("open", "rest", None, False)  # and his next message brings it in, as an empty chat's does


def test_his_undo_leaves_a_chat_that_he_had_put_down_where_he_put_it(tmp_path):
    ctx, d = opened(tmp_path)
    with txn(ctx.db):
        before = put_item(ctx.db, close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", NOW - 600,
                                        ctx.cfg.tz), float(NOW - 600), ctx.tag_key)
    parked = parked_and_undone(ctx, d)
    assert parked["chat"]["parked"] is True and parked["reason"] == before["reason"]
    assert whole(get_item(ctx.db, CHAT)) == whole(before)


def test_his_undo_leaves_a_chat_that_left_for_another_reason_as_it_left(tmp_path):
    ctx, d = opened(tmp_path)
    with txn(ctx.db):
        before = put_item(ctx.db, close(in_the_stream(ctx), "resolved_elsewhere", "nothing_asked", NOW - 600,
                                        ctx.cfg.tz), float(NOW - 600), ctx.tag_key)
    parked_and_undone(ctx, d)
    assert whole(get_item(ctx.db, CHAT)) == whole(before)


# A chat that moved during the hold is left where it then is.

@pytest.mark.parametrize("moved", ["a row again", "put down again", "left for another reason"])
def test_his_undo_puts_back_only_a_chat_that_is_still_as_the_message_parked_it(tmp_path, moved):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    ((_, accepted),) = calls(ctx, d, (PATH, parking(hold_ms=3000)))
    parked = get_item(ctx.db, CHAT)
    with txn(ctx.db):
        if moved == "a row again":  # an agent's message, say
            now = in_the_stream(ctx)
        elif moved == "put down again":  # by another Done for now, at another time
            now = put_item(ctx.db, close(in_the_stream(ctx), "done_for_now", "done_for_now", NOW + 2, ctx.cfg.tz),
                           float(NOW + 2), ctx.tag_key)
            assert now["reason"] != parked["reason"]
        else:
            now = put_item(ctx.db, close(in_the_stream(ctx), "resolved_elsewhere", "answered_in_pane", NOW + 2,
                                         ctx.cfg.tz), float(NOW + 2), ctx.tag_key)
    assert undone(ctx, d, accepted["hold_id"]) == 200
    after = get_item(ctx.db, CHAT)
    assert (after["state"], after["stream"], after["reason"]) == (now["state"], now["stream"], now["reason"])
    assert johns(ctx)["state"] == "cancelled"


# Nothing else of park changes.

def test_a_replay_after_his_undo_is_the_first_answer_and_parks_nothing_anew(tmp_path):
    ctx, d = opened(tmp_path)
    before = in_the_stream(ctx)
    ((_, first),) = calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert undone(ctx, d, first["hold_id"]) == 200
    ((status, replay),) = calls(ctx, d, (PATH, parking(hold_ms=3000)))
    assert (status, replay) == (202, {**first, "replayed": True})
    assert whole(get_item(ctx.db, CHAT)) == whole(before) and agent_deck_sends(ctx) == []
    assert len(get_messages(ctx.db, CHAT, None, 100)[0]) == 1


def test_a_parked_message_that_is_sent_leaves_the_chat_put_down_until_its_reply(tmp_path):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    calls(ctx, d, (PATH, parking(hold_ms=3000)), tick=NOW + 4)
    assert lifecycle(ctx) == ("done_for_now", None, "done_for_now", True) and len(agent_deck_sends(ctx)) == 1
    ctx.run = answering(ctx.calls, identity={"session": WORKER, "tool": "claude", "thread": "t-1"},
                        transcript=completed("Resumed."))
    assert run(match_replies(ctx, NOW + 30)) == 1 and lifecycle(ctx) == ("open", "rest", None, False)


@pytest.mark.parametrize("was", ["a row", "empty"])
def test_a_dropped_hold_is_no_undo_and_brings_the_chat_back_as_an_undelivered_message_does(tmp_path, was):
    # A restart's drop of the hold: `refused`, `Not sent: gateway restarted`, and the chat a row, open, whatever it
    # was before, standing for the message (CC-180), as before this rule.
    ctx, d = opened(tmp_path)
    if was == "a row":
        in_the_stream(ctx)
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    run(startup(ctx))
    assert (johns(ctx)["state"], johns(ctx)["line"]) == ("refused", "Not sent: gateway restarted")
    chat = get_item(ctx.db, CHAT)
    assert lifecycle(ctx) == ("open", "rest", None, False) and stands_undelivered(ctx.db, chat) is True


def test_the_writes_row_keeps_what_the_chat_was_and_no_word_of_the_text(tmp_path):
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    calls(ctx, d, (PATH, parking("A made-up sentence of his.", hold_ms=3000)))
    payload = json.loads(ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (MID,)).fetchone()[0])
    assert payload["park"] is True and "made-up" not in json.dumps(payload)
    assert payload["park_from"] == {"state": "open", "reason": None, "left": get_item(ctx.db, CHAT)["reason"]}
    calls(ctx, d, (PATH, msg("Another made-up sentence.", mid=OTHER_MID)))  # one that does not park keeps none
    other = json.loads(ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?", (OTHER_MID,)).fetchone()[0])
    assert "park_from" not in other


# A message that he took back is no message of his for the rules that read his newest one.

def test_a_chat_back_for_a_message_that_did_not_go_stays_though_he_types_another_and_takes_it_back(tmp_path):
    ctx, d = opened(tmp_path)
    calls(ctx, d, (PATH, parking(hold_ms=3000)))
    stopped(ctx)
    calls(ctx, d, tick=NOW + 4)  # the first: not sent, its session stopped; the chat is back and stands for it
    chat = get_item(ctx.db, CHAT)
    assert johns_states(ctx) == ["session_stopped"] and stands_undelivered(ctx.db, chat) is True
    ctx.clock.t = NOW + 10
    ((status, accepted),) = calls(ctx, d, (PATH, {**parking(message_id=OTHER_MID, hold_ms=3000)}))
    assert status == 202  # typed from the chat's own screen, and taken back
    assert undone(ctx, d, accepted["hold_id"], at=NOW + 10) == 200
    assert johns_states(ctx) == ["cancelled", "session_stopped"]
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"]) == ("open", "rest") and stands_undelivered(ctx.db, chat) is True
    assert ten_minutes(ctx, an_engine(ctx), NOW + 14.0) is None  # rule 9 would take it at 125 s


def johns_states(ctx, chat_id=CHAT):
    return [m["delivery"]["state"] for m in get_messages(ctx.db, chat_id, None, 100)[0] if m["from"] == "john"]


def a_message_of_his(ctx, chat_id, at, state, line=None):
    """In the store, by hand: a message of John's in `chat_id` at `at`, its delivery `state`."""
    device, message_id = "7c1e2b9a40d3", str(uuid.uuid4())
    message = blank_message(chat_id, message_id, "john", ts(at))
    message.update(via="app", device_id=device, text="Made-up words.", delivery=discussion.delivery(state, line))
    with txn(ctx.db):
        put_message(ctx.db, message, at, discussion.turn_key(discussion.app_event(device, message_id)), False)


@pytest.mark.parametrize("newer,waits", [(None, True), ("cancelled", True), ("sent", False), ("refused", False)])
def test_a_turn_of_his_that_ended_held_is_waited_on_though_a_later_message_of_his_was_taken_back(tmp_path, newer,
                                                                                               waits):
    ctx, _ = bound.setup(tmp_path)
    a_message_of_his(ctx, bound.CHAT, NOW + 10, "held_no_reply", "Held: no reply yet; check the session")
    if newer is not None:
        a_message_of_his(ctx, bound.CHAT, NOW + 20, newer)
    assert waits_on_held(ctx.db, get_item(ctx.db, bound.CHAT)) is waits


@pytest.mark.parametrize("state,kept", [("cancelled", True), ("in_hold", False), ("sent", False)])
def test_a_bound_chat_keeps_the_page_it_reads_from_though_he_typed_after_it_and_took_the_line_back(tmp_path, state,
                                                                                               kept):
    # `engine._fold_kept`: a message of his after the page lets the fold go, and with it the chat's reading, by
    # which rule 11 judges it. One that he took back is none.
    ctx = make_ctx(tmp_path)
    stored, shaped = fold.folded(ctx)
    fold.message(ctx, "prose:k1", fold.PAGED)
    a_message_of_his(ctx, fold.HERE, fold.PAGED + 5, state)
    out = _fold_kept(ctx.db, stored, shaped, [])
    assert (out["native"]["kind"] == "question") is kept and (out is shaped) is (not kept)


# The fixture fleet's own Pi session, held by pi-warden with no dialog: its chat back for a Resume that did not go,
# then a line typed in that chat and taken back, beside the hold's own row.

def test_the_fixture_fleets_held_pi_session_keeps_its_chat_through_a_typed_line_that_he_takes_back(fleet_up, tmp_path,
                                                                                                 monkeypatch):
    cfg = fleet_up
    wardenfleet.hold(cfg, steer=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    ctx.switches.pause_path("conductor", "router_drift", ctx.clock.now())  # as with no approved copy: the own way
    fleet_tick(ctx)
    (hold,) = open_items(ctx.db)
    ctx.device, chat_id = enrol(ctx), f"chat:{session.id}"
    directory = cfg.state_dir / fake_cli.SEND_FAILS  # the fleet's one-use switch, written as the page's case does
    directory.mkdir(mode=0o700, exist_ok=True)
    (directory / session.id).write_text("")
    assert posted(ctx, "/v1/chats", {"session": session.id, "write_id": str(uuid.uuid4())})[0] == 200
    resume = {"message_id": str(uuid.uuid4()), "text": "/goal-resume", "as_command": True, "confirm": None,
              "hold_ms": 0, "shown_message_id": None, "park": True}
    assert posted(ctx, f"/v1/chats/{chat_id}/messages", resume)[0] == 202
    before = get_item(ctx.db, chat_id)
    assert (before["state"], before["stream"]) == ("open", "rest") and stands_undelivered(ctx.db, before) is True

    async def typed_and_taken_back():
        async with client_for(build_app(ctx)) as c:
            body = {"message_id": str(uuid.uuid4()), "text": "A made-up line, typed in the chat.", "as_command": False,
                    "confirm": None, "hold_ms": 3000, "shown_message_id": None, "park": True}
            r = await signed(c, "POST", f"/v1/chats/{chat_id}/messages", body=json.dumps(body).encode(),
                             keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            assert r.status == 202
            parked = get_item(ctx.db, chat_id)
            r = await signed(c, "DELETE", "/v1/holds/" + (await r.json())["hold_id"], keyid=ctx.device + ".sig",
                             scalar=1, created=int(ctx.clock.now()), query="write_id=" + str(uuid.uuid4()))
            assert r.status == 200
            return parked
    parked = run(typed_and_taken_back())
    assert (parked["state"], parked["stream"]) == ("done_for_now", None)
    seq = newest_seq(ctx)
    assert whole(get_item(ctx.db, chat_id)) == whole(before)
    for step in range(1, int(MINUTES * 60 / EVERY_S) + 1):
        ctx.clock.t += EVERY_S
        fleet_tick(ctx)
        chat = get_item(ctx.db, chat_id)
        assert (chat["state"], chat["stream"]) == ("open", "rest"), (step * EVERY_S, chat["reason"])
    assert get_item(ctx.db, hold["id"])["stream"] is not None  # the session's question stood all the while
    assert all(e["data"]["stream"] is not None for e in events_after(ctx.db, seq, 5000)
               if e["type"] == "item" and e["data"]["id"] == chat_id)
    assert sorted(m["delivery"]["state"] for m in get_messages(ctx.db, chat_id, None, 9)[0]) == [
        "cancelled", "held_uncertain"]
