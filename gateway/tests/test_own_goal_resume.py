"""John's own `/goal-resume`, a message sent through the Inbox into a Pi session whose goal is paused or blocked
(CC-234; `executors.goalresume`, "His own"): its typing the first try, proved by the goal's new continuation event,
sent again where none comes, and said once, on the message, where three did nothing. One that he presses while a turn
runs goes once that is over (CC-235). The session is `tests.test_suggested_answer`'s, its file a real one and agent-deck
scripted."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.executors import conductor, goalresume, suggestedsend
from agent_inbox.executors.discussion import app_event, stored_message, turn_key
from agent_inbox.receipts import HA_DEVICE
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_items
from agent_inbox.suggested import REPLY_CALL, RESUME, SEND_OP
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
AT_WORK = BLOCKED[:-1]
RUNS = dataclasses.replace(PI, status="running")
BROKEN = ("held_uncertain", "Not done: the turn whose end /goal-resume waited for was broken off")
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


@pytest.mark.parametrize("works", [False, True])                     # and so are those of one pressed in a turn
def test_three_lost_tries_are_said_once_on_his_message_and_a_restart_between_loses_nothing(tmp_path, works):
    ctx, deck, _ = made(tmp_path, BLOCKED, taken=False, session=RUNS if works else PI)
    says(ctx, park=True)
    if works:
        ends(ctx)
        tick(ctx, 5)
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


# Pressed while a turn runs (CC-235).

def at(ctx, entry, dt):
    """`entry`, written `dt` seconds after now."""
    return {**entry, "timestamp": ts(ctx.clock.t + dt)}


def goes_on(deck, *entries):
    deck.entries += entries
    deck.save()


def ends(ctx, status="waiting"):
    ctx.catalog.listed[SID] = dataclasses.replace(PI, status=status)
    ctx.sources.sessions = {SID: ctx.catalog.listed[SID]}


@pytest.mark.parametrize("seen_by", ["the listing", "the record", "the editor"])
@pytest.mark.parametrize("entry", [False, True])                     # and beside the entry of a reply before it
def test_one_pressed_while_a_turn_runs_types_nothing_and_goes_once_that_is_over(tmp_path, seen_by, entry):
    """He presses Resume, here or for all, while the session works on his answer: nothing of it comes back to him."""
    ctx, deck, item = made(tmp_path, poll.VENDOR if entry else AT_WORK, turn=[])
    if entry:
        poll.answer(ctx, item, "1")
    before = deck.sent[:]
    if seen_by == "the listing":
        ends(ctx, "running")
    elif seen_by == "the record":
        goes_on(deck, hold.calls(hold.call("b1")))                   # (not read by the reader's own rounds yet)
    else:
        ctx.run_text = PiEditor(held.PANE, working=True).local
    says(ctx, park=True)
    assert deck.sent == before and line(ctx) == SENT and [one["tries"] for one in kept(ctx)] == [0]
    assert get_item(ctx.db, f"chat:{SID}")["stream"] is None
    tick(ctx, 5)
    assert deck.sent == before                                       # the turn runs, and is let run
    ctx.run_text = deck.local
    ends(ctx)
    goes_on(deck, *([hold.ran("b1")] if seen_by == "the record" else []), said_pi("The page is done."))
    tick(ctx, 5)
    assert deck.sent == [*before, RESUME] and kept(ctx) == [] and line(ctx) == SENT


def test_a_question_that_ends_the_turn_he_pressed_it_in_waits_for_his_answer(tmp_path):
    """He has not seen it, and pi-goal-x sets the goal going over it (measured on a real Pi)."""
    ctx, deck, _ = made(tmp_path, AT_WORK, turn=[said_pi("Done.")], session=RUNS)
    says(ctx, park=True)
    ends(ctx)
    goes_on(deck, said_pi("Pi Warden held it again.\n\nPlease reply:\n\n> Approve it again."))
    tick(ctx, 60)
    item = get_item(ctx.db, native_id(SID, REPLY_CALL + deck.entries[-1]["id"]))
    assert deck.sent == [] and len(kept(ctx)) == 1 and item["stream"] is not None
    poll.answer(ctx, item, "1")
    tick(ctx)
    assert deck.sent == ["Approve it again.", RESUME] and kept(ctx) == []


def test_a_request_for_the_very_command_that_ends_that_turn_is_answered_by_it(tmp_path):
    ctx, deck, _ = made(tmp_path, AT_WORK, session=RUNS)
    says(ctx, park=True)
    ends(ctx)
    goes_on(deck, said_pi(RESUME_ONLY))
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == [] and open_items(ctx.db) == []


def test_the_paused_goals_own_tool_and_words_at_the_terminal_lose_no_resume(tmp_path):
    """`set_goal_tasks` moves the time at which the goal's state began, once the tail holds nothing older of it."""
    ctx, deck, _ = made(tmp_path, [header(), result(updatedAt=ts(poll.LATER - 3600)), user("Go on.")], session=RUNS)
    says(ctx, park=True)
    goes_on(deck, held.typed("And the letter."), *poll.big(8)[:-1],
            result(tool="set_goal_tasks", status="paused", updatedAt=ts(ctx.clock.t + 20)))
    tick(ctx, 5)
    assert deck.sent == [] and len(kept(ctx)) == 1
    ends(ctx)
    goes_on(deck, said_pi("Both are done."))
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []


LETTER = "And the letter."


def adds(tmp_path, own, words=LETTER):
    """A session at work, whose goal is to be resumed after its turn: after a reply of his, or by his own press; and
    then words of his that Pi has queued."""
    ctx, deck, item = made(tmp_path, AT_WORK if own else poll.VENDOR, turn=[], session=RUNS if own else PI)
    if own:
        says(ctx, park=True)
    else:
        poll.answer(ctx, item, "1")
    sent, pane = deck.sent[:], PiEditor(held.PANE, working=True)
    ctx.run_text = pane.local
    ctx.clock.t += 5
    says(ctx, words)
    assert pane.entered == [words] and deck.sent == sent and [one["after"] for one in kept(ctx)] == [words]
    ctx.run_text = PiEditor(held.PANE).local
    return ctx, deck, sent, item


@pytest.mark.parametrize("own", [False, True])
@pytest.mark.parametrize("words, recorded", [
    (LETTER, LETTER), ("And the letter. #high", LETTER), ("And:\n\tthe letter.", "And:\n    the letter.")])
def test_words_that_he_adds_in_that_turn_make_the_goal_wait_for_theirs(tmp_path, own, words, recorded):
    """Dropped by them, the goal would stay paused, and nobody would say so. The record holds them without the tag
    that pi-smart-router takes, and with four spaces for a tab."""
    ctx, deck, sent, item = adds(tmp_path, own, words)
    goes_on(deck, hold.calls(hold.call("b1")), hold.ran("b1"))
    tick(ctx, 60)
    assert deck.sent == sent and len(kept(ctx)) == 1                 # queued still
    goes_on(deck, held.typed(recorded), said_pi("The page and the letter are done."))
    ends(ctx)
    tick(ctx, 5)
    assert deck.sent == [*sent, RESUME] and kept(ctx) == []
    tick(ctx, goalresume.LAST_S)
    assert deck.sent == [*sent, RESUME]


@pytest.mark.parametrize("own", [False, True])
@pytest.mark.parametrize("last, dt", [
    (said_pi("The page is done."), -3), (said_pi("The page is done."), 3), (said_pi("", stop="aborted"), -3)])
def test_words_that_pi_takes_long_after_that_turn_are_waited_for_too(tmp_path, own, last, dt):
    """Its last hooks run before that, or a compaction, for more than ten seconds after the turn's end; also one that he
    typed at the terminal, which broke the turn off before he wrote."""
    ctx, deck, sent, item = adds(tmp_path, own)
    goes_on(deck, at(ctx, last, dt))
    ends(ctx)
    for _ in range(3):
        tick(ctx, 5)
    assert deck.sent == sent and len(kept(ctx)) == 1
    goes_on(deck, held.typed(LETTER), said_pi("And the letter is."))
    ctx.clock.t = ctx.sources.now = ctx.clock.t + 5
    run(ctx.engine.tick())                                           # the reply's poll has read them, the reader not yet
    assert deck.sent == sent and len(kept(ctx)) == 1
    tick(ctx, 5)
    assert deck.sent == [*sent, RESUME]


@pytest.mark.parametrize("own", [False, True])
@pytest.mark.parametrize("dt", [5, 0])                               # or while the gateway is at the send of the words
def test_an_escape_before_pi_took_the_added_words_ends_it(tmp_path, monkeypatch, own, dt):
    paste = conductor._into_editor

    async def takes_time(ctx, *rest):
        ctx.clock.t += 0.6
        return await paste(ctx, *rest)
    monkeypatch.setattr(conductor, "_into_editor", takes_time)
    ctx, deck, sent, item = adds(tmp_path, own)
    dt -= 0.3
    said = None if own else get_item(ctx.db, item["id"])["reason"]
    goes_on(deck, at(ctx, said_pi("Half", stop="aborted"), dt))
    ends(ctx)
    hosts = ctx.catalog.hosts()
    ctx.catalog.hosts = lambda: {name: dataclasses.replace(one, listed_at=ctx.clock.t) for name, one in hosts.items()}
    for seconds in (*[5] * 6, goalresume.LAST_S, goalresume.LAST_S):  # a few seconds later the words are held
        tick(ctx, seconds)
    assert deck.sent == sent and kept(ctx) == [] and (own or get_item(ctx.db, item["id"])["reason"] == said)


@pytest.mark.parametrize("own", [False, True])
@pytest.mark.parametrize("asks", [False, True])                      # or later, to the request that holds it back
def test_his_next_words_at_rest_make_a_resume_that_has_not_gone_wait_for_their_turn(tmp_path, own, asks):
    ctx, deck, item = made(tmp_path, AT_WORK if own else poll.VENDOR, turn=[], session=RUNS if own else PI)
    if own:
        says(ctx, park=True)
    else:
        poll.answer(ctx, item, "1")
    sent = deck.sent[:]
    goes_on(deck, at(ctx, said_pi("Held.\n\nPlease reply:\n\n> Approve it again." if asks else "The page is done."), 0))
    ends(ctx)
    tick(ctx, 120 if asks else 3)
    assert deck.sent == sent
    says(ctx, "What is next?")
    assert deck.sent == [*sent, "What is next?"] and len(kept(ctx)) == 1
    tick(ctx, 60)
    goes_on(deck, said_pi("The letter."))
    tick(ctx, 5)
    assert deck.sent == [*sent, "What is next?", RESUME] and kept(ctx) == []


def test_a_command_of_his_at_rest_ends_a_resume_that_has_not_gone(tmp_path):
    ctx, deck, _ = made(tmp_path, AT_WORK, turn=[], session=RUNS)
    says(ctx, park=True)
    goes_on(deck, said_pi("The page is done."))
    ends(ctx)
    says(ctx, "/goal-pause")
    assert deck.sent == ["/goal-pause"] and kept(ctx) == []


@pytest.mark.parametrize("own", [False, True])
def test_added_words_that_did_not_go_end_nothing(tmp_path, own):
    """A dialog opened as they came, say, and they read `Held`."""
    ctx, deck, item = made(tmp_path, AT_WORK if own else poll.VENDOR, turn=[], session=RUNS if own else PI)
    if own:
        says(ctx, park=True)
    else:
        poll.answer(ctx, item, "1")
    sent, pane = deck.sent[:], PiEditor(held.PANE, working=True)
    pane.lost, ctx.run_text = True, pane.local
    says(ctx, LETTER)
    assert line(ctx)[0] == "held_uncertain" and pane.entered == [] and len(kept(ctx)) == 1
    ctx.run_text = deck.local
    goes_on(deck, said_pi("The page is done."))
    ends(ctx)
    tick(ctx, 5)
    assert deck.sent == [*sent, RESUME]


def test_words_that_he_adds_before_the_record_shows_the_reply_are_waited_for_too(tmp_path, monkeypatch):
    ctx, deck, item = made(tmp_path, poll.VENDOR, turn=[])
    seen = suggestedsend._delivered

    async def then(*args):
        goalresume.follow(ctx.db, SID, LETTER, ctx.clock.t)          # as `conductor._own_way` does under the lock
        return await seen(*args)
    monkeypatch.setattr(suggestedsend, "_delivered", then)
    poll.answer(ctx, item, "1")
    tick(ctx, 5)
    assert len(kept(ctx)) == 1
    goes_on(deck, held.typed(LETTER), said_pi("Both are done."))
    tick(ctx, 5)
    assert deck.sent[1:] == [RESUME]


@pytest.mark.parametrize("last", [said_pi("Half", stop="aborted"), said_pi("", stop="error")])
def test_a_turn_that_is_broken_off_after_his_press_ends_it_and_one_before_it_does_not(tmp_path, last):
    ctx, deck, _ = made(tmp_path, AT_WORK, session=RUNS)
    says(ctx, park=True)
    ends(ctx)
    goes_on(deck, at(ctx, last, 5))
    tick(ctx, 60)
    aborted = last["message"]["stopReason"] == "aborted"             # Escape, or a pause at the terminal
    assert deck.sent == ([] if aborted else [RESUME]) and kept(ctx) == [] and line(ctx) == (BROKEN if aborted else SENT)
    ctx, deck, _ = made(tmp_path / "before", [*AT_WORK, last], session=RUNS)  # as the listing says for a while still
    says(ctx, park=True)                                             # pressed because of it
    assert deck.sent == [] and len(kept(ctx)) == 1
    ends(ctx)
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_a_goal_tool_that_ends_no_turn_sends_nothing_into_it(tmp_path):
    """pi-goal-x refuses the call, whose result looks like the goal's own stop: Pi's editor says that the turn runs."""
    ctx, deck, _ = made(tmp_path, AT_WORK, session=RUNS)
    says(ctx, park=True)
    ctx.run_text = PiEditor(held.PANE, working=True).local
    goes_on(deck, at(ctx, result(), 5))
    tick(ctx, 20)
    assert deck.sent == [] and [one["tries"] for one in kept(ctx)] == [0]
    ctx.run_text = deck.local
    ends(ctx)
    goes_on(deck, at(ctx, said_pi("Done: please review page two."), 5))
    tick(ctx, 31)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_with_a_goal_at_work_or_none_it_is_refused_as_before(tmp_path):
    for name, entries in (("active", [header(), resumed(1), user("Go on.")]), ("none", [header(), user("Go on.")])):
        ctx, deck, _ = made(tmp_path / name, entries, session=RUNS)
        says(ctx)
        assert deck.sent == [] and kept(ctx) == []
        assert line(ctx) == ("held_unsent", "Not sent: the session is working")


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


def test_another_command_of_his_ends_one_that_he_pressed_while_a_turn_ran_too(tmp_path):
    ctx, deck, _ = made(tmp_path, AT_WORK, session=RUNS)
    deck.on_send = lambda text: None
    says(ctx, park=True)
    ends(ctx)
    goes_on(deck, at(ctx, said_pi("Done."), 0))
    says(ctx, "/goal-pause")                                         # within the ten seconds after the turn's end
    tick(ctx, 60)
    assert deck.sent == ["/goal-pause"] and kept(ctx) == []


def test_a_resume_waits_for_his_words_at_rest_while_a_slow_hook_has_them_still(tmp_path):
    """The goal's own turn would come before theirs."""
    ctx, deck, item = made(tmp_path, poll.VENDOR)
    poll.answer(ctx, item, "1")
    deck.on_send = lambda text: None
    says(ctx, LETTER)
    tick(ctx, 60)
    assert deck.sent[1:] == [LETTER] and len(kept(ctx)) == 1
    deck.on_send = deck.typed
    goes_on(deck, held.typed(LETTER), said_pi("The letter is done."))
    tick(ctx, 5)
    assert deck.sent[1:] == [LETTER, RESUME] and kept(ctx) == []


def test_the_gateways_own_command_into_a_call_that_waits_is_refused_and_makes_no_entry_of_his(tmp_path):
    ctx, deck, _ = made(tmp_path, [*AT_WORK, hold.calls(hold.call("b1"))])
    got = run(conductor.send(ctx, PI, RESUME, chat_id=f"chat:{SID}", op=SEND_OP))
    assert (got["state"], got["code"]) == ("refused", "working") and deck.sent == [] and kept(ctx) == []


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


def test_his_command_holds_no_turn_though_agent_deck_calls_it_submitted(tmp_path):
    ctx, deck, _ = made(tmp_path, BLOCKED)
    deck.reply = dict(poll.VERIFIED)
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
