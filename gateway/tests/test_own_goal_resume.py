"""John's own `/goal-resume`, a message sent through the Inbox into a Pi session whose goal is paused or blocked
(CC-234; `executors.goalresume`, "His own"): its typing the first try, proved by the goal's new continuation event,
sent again where none comes, and said once, on the message, where three did nothing. It goes into Pi's own editor, at
work too (CC-235). The session is `tests.test_suggested_answer`'s, its file a real one and its pane scripted."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.executors import conductor, goalresume
from agent_inbox.executors.discussion import app_event, stored_message, turn_key
from agent_inbox.readers import pinative
from agent_inbox.receipts import HA_DEVICE
from agent_inbox.store import get_item
from agent_inbox.suggested import RESUME
from tests import test_suggested_answer as poll
from tests import test_warden_answer as held
from tests import test_warden_reading as hold
from tests.helpers import client_for, run, settled, signed
from tests.pipanes import PiEditor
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
    poll.restarted(ctx, tmp_path / "pi")  # a new reader and a new engine: the entry is the store's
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
    ([header(), result(status="complete"), user("Go on."), said_pi("Done.")], RESUME), (BLOCKED, RESUME + " now")])
def test_no_goal_a_finished_one_and_a_longer_command_are_as_they_were(tmp_path, entries, text):
    ctx, deck, _ = made(tmp_path, entries, taken=False)
    says(ctx, text)
    assert deck.sent == [text] and kept(ctx) == []


@pytest.mark.parametrize("lost", [False, True])
def test_one_into_a_turn_at_work_is_followed_to_that_turns_end(tmp_path, lost):
    ctx, deck, _ = made(tmp_path, [header(), resumed(0), paused(), user("Go on.")], taken=not lost,
                        session=dataclasses.replace(PI, status="running"))
    deck.editor.working = True
    says(ctx)
    tick(ctx, 3600)
    assert deck.sent == [RESUME] and len(kept(ctx)) == 1 and line(ctx) == SENT
    deck.editor.working, deck.taken = False, True
    deck.ends(said_pi("The page is done."))
    tick(ctx, 5)
    assert deck.sent == [RESUME] * (2 if lost else 1) and kept(ctx) == [] and line(ctx) == SENT


@pytest.mark.parametrize("stands", ["a dialog", "scrolled", "a question"])
@pytest.mark.parametrize("entry", [False, True])                     # and beside the entry of a reply before it
def test_one_that_nothing_could_type_at_work_waits_for_the_turns_end(tmp_path, stands, entry):
    """He presses Resume, here or for all, while the session works on his answer: nothing of it comes back to him."""
    call = poll.assistant(poll.ask_user()) if stands == "a question" else hold.calls(hold.call("b1"))
    done = poll.ask_ended() if stands == "a question" else hold.ran("b1")
    if entry:
        ctx, deck, item = made(tmp_path, poll.VENDOR, turn=[], taken=False)
        poll.answer(ctx, item, "1")
        deck.taken, before = True, deck.sent[:]
    else:
        ctx, deck, _ = made(tmp_path, [header(), resumed(0), paused(), user("Go on.")])
        before = []
    deck.entries.append(call)                                        # (not read by the reader's own rounds yet)
    deck.save()
    if stands != "a question":
        deck.editor.dialog, deck.editor.mode = (["", " a dialog", ""], "0 0") if stands == "a dialog" else (None, "1 0")
    says(ctx, park=True)
    assert deck.sent == before and line(ctx) == SENT and [one["tries"] for one in kept(ctx)] == [0]
    assert get_item(ctx.db, f"chat:{SID}")["stream"] is None
    deck.editor.dialog, deck.editor.mode = None, "0 0"
    tick(ctx, 60)
    assert deck.sent == before                                       # the turn runs, and is let run
    deck.ends(done, said_pi("The page is done."))
    tick(ctx, 5)
    assert deck.sent == [*before, RESUME] and kept(ctx) == [] and line(ctx) == SENT


def test_a_long_turn_in_which_the_paused_goals_own_tool_ran_loses_none_of_his(tmp_path):
    """`set_goal_tasks` moves the time at which the goal's state began, once the tail holds nothing older of it."""
    ctx, deck, _ = made(tmp_path, [header(), result(updatedAt=ts(poll.LATER - 3600)), user("Go on.")], taken=False)
    says(ctx)                                                        # into the turn, and lost
    deck.taken = True
    deck.ends(*poll.big(8)[:-1], result(tool="set_goal_tasks", status="paused", updatedAt=ts(ctx.clock.t + 20)),
              said_pi("Updated."))
    tick(ctx, 40)
    reading = ctx.pinative.readings()[SID][0]
    assert (reading.event, reading.said) == (None, None) and deck.sent == [RESUME] * 2 and kept(ctx) == []


def test_one_that_a_draft_keeps_out_at_rest_is_his_still(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED)
    deck.editor.draft = "Half a thought"
    says(ctx, park=True)
    assert deck.sent == [] and kept(ctx) == [] and get_item(ctx.db, f"chat:{SID}")["stream"] is not None
    assert line(ctx) == ("held_unsent", "Not sent: a menu or a draft is open in the session")


def test_one_that_the_end_of_a_turn_lost_is_typed_all_the_same_and_goes_again_once_pi_rests(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    deck.editor.working = True                                       # pi-warden's judge still runs, which loses it
    says(ctx)
    assert deck.sent == [RESUME] and line(ctx) == SENT
    deck.taken = True
    tick(ctx, 31)
    assert deck.sent == [RESUME] and kept(ctx)[0]["tries"] == 1      # the gateway's own try waits for Pi's rest
    deck.editor.working = False
    tick(ctx, 31)
    assert deck.sent == [RESUME] * 2 and kept(ctx) == [] and line(ctx) == SENT


def test_one_that_was_left_in_the_editor_is_entered_by_the_next_try_and_not_typed_again(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED)
    deck.editor.fail.add("enter")
    says(ctx)
    assert deck.sent == [] and deck.editor.draft == RESUME and line(ctx) == SENT
    deck.editor.fail.clear()
    tick(ctx, 31)
    assert deck.sent == [RESUME] and deck.editor.did.count("paste") == 1 and kept(ctx) == []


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


def test_a_goal_that_went_on_and_was_blocked_anew_beyond_the_tail_is_left(tmp_path):
    ctx, deck, _ = made(tmp_path, [header(), result(updatedAt=ts(poll.LATER - 3600)), user("Go on."),
                                   said_pi("The fixture is missing.")], taken=False)
    says(ctx)
    deck.entries += [resumed(7), *poll.big(8)[:-1], result(updatedAt=ts(ctx.clock.t + 20))]
    deck.save()
    tick(ctx, 60)
    reading = ctx.pinative.readings()[SID][0]
    assert (reading.event, reading.said_id) == (None, None) and deck.sent == [RESUME] and kept(ctx) == []


def test_another_command_of_his_through_the_inbox_ends_it(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    deck.on_send = lambda text: None
    says(ctx)
    says(ctx, "/goal-pause")
    tick(ctx, 31)
    assert deck.sent == [RESUME, "/goal-pause"] and kept(ctx) == []


def test_three_tries_are_judged_only_by_a_reading_made_since_the_last(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    says(ctx)
    tick(ctx, 31)
    tick(ctx, 31)
    assert deck.sent == [RESUME] * 3
    refresh = ctx.pinative.refresh_local

    async def away():
        return None
    ctx.pinative.refresh_local = away
    tick(ctx, 60)
    assert line(ctx) == SENT and len(kept(ctx)) == 1 and deck.sent == [RESUME] * 3
    ctx.pinative.refresh_local = refresh
    deck.entries.append(resumed(8))  # the third was taken after all
    deck.save()
    tick(ctx, 60)
    assert line(ctx) == SENT and kept(ctx) == []


@pytest.mark.parametrize("stop", ["error", "length"])
def test_a_turn_that_failed_is_over_for_his_own_command(tmp_path, stop):
    ctx, deck, _ = made(tmp_path, [header(), paused(), user("Go on."), said_pi("Half", stop=stop)], taken=False)
    says(ctx)
    tick(ctx, 31)
    assert deck.sent == [RESUME] * 2


def test_a_goal_that_the_record_calls_active_is_not_followed(tmp_path):
    ctx, deck, _ = made(tmp_path, [header(), resumed(1), user("Go on."), said_pi("Overloaded.")], taken=False)
    says(ctx)
    tick(ctx, 31)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_a_reading_made_before_his_command_says_nothing_of_it(tmp_path):
    """At the reader's last round the goal was at work; it was blocked since, and he resumes it at once."""
    ctx, deck, _ = made(tmp_path, [header(), resumed(1), user("Go on."), said_pi("Working.")], taken=False)
    deck.entries += [held.typed("How far are you?"), result(), said_pi("Blocked: the fixture is missing.")]
    deck.save()
    ctx.clock.t = ctx.sources.now = ctx.clock.t + 3
    says(ctx)
    run(ctx.engine.tick())  # before the reader's next round
    assert len(kept(ctx)) == 1
    tick(ctx, 31)
    assert deck.sent == [RESUME] * 2


def test_a_restart_and_a_failed_listing_of_its_host_lose_no_retry(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False)
    says(ctx)
    poll.restarted(ctx, tmp_path / "pi")
    assert len(kept(ctx)) == 1
    tick(ctx, 31)
    assert deck.sent == [RESUME] * 2
    hosts = ctx.catalog.hosts()
    ctx.catalog.hosts = lambda: {name: dataclasses.replace(one, reachable=False) for name, one in hosts.items()}
    tick(ctx, 31)
    assert ctx.pinative.goals() == {} and len(kept(ctx)) == 1 and deck.sent == [RESUME] * 2
    ctx.catalog.hosts = lambda: hosts
    tick(ctx, 31)
    assert deck.sent == [RESUME] * 3


def test_his_command_holds_no_turn(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED)
    says(ctx)
    assert held.sends(ctx)[-1]["state"] == "uncertain" and conductor._turn_of(ctx.db, f"chat:{SID}") == "john"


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
    deck.on_send, pane = lambda text: None, PiEditor(held.PANE)

    async def there(argv, *, stdin=None, **more):  # its record by the reader's script, and its pane by the pane's own
        if argv[0] == pinative.SSH and stdin != pinative.REMOTE_SCRIPT:
            return await pane.remote(argv, stdin=stdin, **more)
        return await deck.run(argv, stdin=stdin, **more)

    def entered(text):
        deck.sent.append(text)
        deck.on_send(text)
        deck.save()
    ctx.run, pane.on_enter = there, entered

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
