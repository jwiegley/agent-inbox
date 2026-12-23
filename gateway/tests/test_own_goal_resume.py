"""John's own `/goal-resume`, a message sent through the Inbox into a Pi session whose goal is paused or blocked
(CC-234; `executors.goalresume`, "His own"): its typing the first try, proved by the goal's new continuation event,
sent again where none comes, and said once, on the message, where three did nothing. The session is
`tests.test_suggested_answer`'s, its file a real one and agent-deck scripted."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor, goalresume
from agent_inbox.executors.discussion import app_event, stored_message, turn_key
from agent_inbox.receipts import HA_DEVICE
from agent_inbox.store import get_item
from agent_inbox.suggested import RESUME
from tests import test_suggested_answer as poll
from tests import test_warden_answer as held
from tests.helpers import client_for, run, settled, signed
from tests.test_goal_state import result
from tests.test_piasks import PI, SID
from tests.test_pinative import header, user
from tests.test_suggested import said_pi
from tests.test_suggested_answer import RESUME_ONLY, STOPPED_AT, kept, made, no_waits, paused, resumed, tick  # noqa: F401

BLOCKED = [header(), resumed(0), paused(), user("Go on."), said_pi("The fixture is missing.")]
LOST = ("held_uncertain", "Not done: /goal-resume went three times and the goal did not go on; look at the session")


def says(ctx, text=RESUME, *, park=False):
    """His message in the session's chat, through the signed API, its send waited for."""
    ctx.message = str(uuid.uuid4())
    body = {"message_id": ctx.message, "text": text, "as_command": text.lstrip().startswith("/"), "confirm": None,
            "hold_ms": 0, **({"park": True} if park else {})}

    async def go():
        async with client_for(build_app(ctx)) as client:
            for path, given in (("/v1/chats", {"session": SID}), (f"/v1/chats/chat:{SID}/messages", body)):
                got = await signed(client, "POST", path, body=json.dumps(given).encode(), keyid=ctx.device + ".sig",
                                   scalar=1, created=int(ctx.clock.now()))
                assert got.status in (200, 201, 202), await got.text()
            await settled(ctx, ctx.device, ctx.message)
    run(go())


def line(ctx):
    given = stored_message(ctx.db, turn_key(app_event(ctx.device, ctx.message)))["delivery"]
    return given["state"], given["line"]


SENT = ("sent", "Sent; no reply matched yet")


def test_his_command_that_is_taken_is_proved_at_once_and_nothing_is_said(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED)
    deck.on_send = lambda text: deck.typed(text.strip())  # Pi trims a line
    says(ctx, f"  {RESUME} ")
    (entry,) = kept(ctx)
    assert (entry["tries"], entry["typed_at"], entry["since"]) == (1, ctx.clock.t, "ev000000") and line(ctx) == SENT
    tick(ctx)
    assert kept(ctx) == []
    tick(ctx, 3700)
    assert [one.strip() for one in deck.sent] == [RESUME] and line(ctx) == SENT


@pytest.mark.parametrize("entries", [
    BLOCKED, [header(), user("Go on."), said_pi("Blocked."), result()],  # stopped by the goal's own call
    [header(), paused(), user("Go on."), said_pi("Half", stop="aborted")], STOPPED_AT])  # and beside a poll for it
def test_a_command_that_is_lost_goes_again_and_the_event_after_the_second_ends_it(tmp_path, entries):
    ctx, deck, _ = made(tmp_path, entries, taken=False)
    says(ctx)
    tick(ctx, 29)
    assert deck.sent == [RESUME] and len(kept(ctx)) == 1
    deck.taken = True
    tick(ctx, 2)
    assert deck.sent == [RESUME] * 2 and kept(ctx) == [] and line(ctx) == SENT
    tick(ctx, 60)
    assert deck.sent == [RESUME] * 2


def test_three_lost_tries_are_said_once_on_his_message_and_a_restart_between_loses_nothing(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    says(ctx, park=True)
    tick(ctx, 31)
    ctx.engine = Engine(ctx, ctx.sources)  # a restart: the entry is the store's
    goalresume._TASKS.clear()
    tick(ctx, 31)
    assert deck.sent == [RESUME] * 3 and line(ctx) == SENT
    tick(ctx, 31)
    assert deck.sent == [RESUME] * 3 and kept(ctx) == [] and line(ctx) == LOST
    assert get_item(ctx.db, f"chat:{SID}")["stream"] is not None  # brought back, for the line to be seen
    seq = ctx.db.execute("SELECT seq, rev FROM messages WHERE message_id = ?", (ctx.message,)).fetchone()
    tick(ctx, 60)
    assert tuple(seq) == tuple(ctx.db.execute("SELECT seq, rev FROM messages WHERE message_id = ?",
                                              (ctx.message,)).fetchone())


@pytest.mark.parametrize("meanwhile", [
    [held.typed("Go on."), said_pi("Going on.")],  # his own words again, the very text of the message before
    [resumed(9), said_pi("The goal goes on."), paused()]])  # resumed at the terminal, and stopped again
def test_what_he_writes_or_resumes_meanwhile_ends_it_with_nothing_said(tmp_path, meanwhile):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    says(ctx)
    deck.entries += meanwhile
    deck.save()
    tick(ctx, 60)
    assert deck.sent == [RESUME] and kept(ctx) == [] and line(ctx) == SENT


@pytest.mark.parametrize("entries, text", [
    ([header(), user("Go on."), said_pi("Done.")], RESUME),
    ([header(), paused(), resumed(1), user("Go on."), said_pi("Done.")], RESUME), (BLOCKED, RESUME + " now")])
def test_no_goal_an_active_one_and_a_longer_command_are_as_they_were(tmp_path, entries, text):
    ctx, deck, _ = made(tmp_path, entries, taken=False)
    says(ctx, text)
    assert deck.sent == [text] and kept(ctx) == []


def test_a_question_that_opens_holds_the_next_try_back_and_so_do_ten_seconds(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    says(ctx)
    late = said_pi("One more thing.")
    late["timestamp"] = ts(ctx.clock.t + 28)
    deck.entries.append(late)
    deck.save()
    tick(ctx, 31)
    assert deck.sent == [RESUME]
    deck.entries.append(poll.assistant(poll.ask_user()))
    deck.save()
    tick(ctx, 60)
    assert deck.sent == [RESUME] and len(kept(ctx)) == 1


def test_a_reply_from_a_notification_is_told_once_more_by_its_own_line(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    says(ctx)
    row = ctx.db.execute("SELECT * FROM messages WHERE message_id = ?", (ctx.message,)).fetchone()
    ctx.db.execute("UPDATE messages SET source_key = ? WHERE message_id = ?",
                   (turn_key(conductor.write_event(ctx.db, HA_DEVICE, ctx.message)), ctx.message))
    ctx.db.execute("UPDATE answers SET device_id = ?, payload = json_set(payload, '$.lined', 'none') "
                   "WHERE answer_id = ?", (HA_DEVICE, ctx.message))
    conductor.not_resumed(ctx, row["chat_id"], HA_DEVICE, ctx.message, LOST[1], ctx.clock.now())
    assert ctx.db.execute("SELECT json_extract(payload, '$.lined') FROM answers WHERE answer_id = ?",
                          (ctx.message,)).fetchone()[0] is None  # which `notify.policy.say_outcomes` then says


def test_another_hosts_session_is_followed_through_its_own_host(tmp_path):
    ctx, deck, _ = held.made(tmp_path, far=True, entries=BLOCKED)
    ctx.clock.t = ctx.sources.now = poll.LATER
    deck.on_send = lambda text: None

    def round_of(dt):
        ctx.clock.t = ctx.sources.now = ctx.clock.t + dt

        async def go():
            await ctx.pinative.refresh_remotes()
            await ctx.engine.tick()
            for task in list(goalresume._TASKS.values()):
                await task
        run(go())
    round_of(0)
    says(ctx)
    assert deck.sent == [RESUME] and len(kept(ctx)) == 1
    deck.on_send = lambda text: deck.entries.append(resumed(5))
    round_of(31)
    assert deck.sent == [RESUME] * 2 and kept(ctx) == [] and line(ctx) == SENT


def test_a_press_that_names_no_message_is_followed_and_given_up_in_silence(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    reading = ctx.pinative.readings()[SID][0]
    assert not goalresume.typed(ctx, dataclasses.replace(PI, tool="claude"), reading, ctx.clock.t)
    assert goalresume.typed(ctx, PI, reading, ctx.clock.t)
    for _ in range(3):
        tick(ctx, 31)
    assert deck.sent == [RESUME] * 2 and kept(ctx) == []  # its typing was the first of the three
