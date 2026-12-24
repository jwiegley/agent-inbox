"""CC-235 and CC-247 together: words that John sends into the turn that his answer set going. The goal waits for theirs,
as after a reply, though he answers another question before Pi has taken them; and it goes on over no question that
comes with the reply to them, as after any words of his in the chat."""
import pytest

from agent_inbox.executors import conductor, goalresume
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.suggested import RESUME
from tests import test_own_goal_resume as own
from tests import test_warden_answer as held
from tests import test_warden_reading as hold
from tests.helpers import run
from tests.pipanes import PiEditor
from tests.test_piasks import PI, SID
from tests.test_resume_after_answers import (CHAT, answer, asked, at, chat_that, goes_on, kept,  # noqa: F401
                                             no_program, waits)
from tests.test_suggested import VENDOR_REPLY, said_pi
from tests.test_suggested_answer import VENDOR, made, no_waits, tick  # noqa: F401

LETTER = "And the letter."


def queued(ctx, deck, words=LETTER):
    """`words` of his, sent while a command of the session's runs: Pi queues them, and the command ends."""
    goes_on(deck, hold.calls(hold.call("b1")))
    own.ends(ctx, "running")
    pane = PiEditor(held.PANE, working=True)
    looks, ctx.run_text = ctx.run_text, pane.local
    tick(ctx, 5)
    own.says(ctx, words)
    assert pane.entered == [words]
    goes_on(deck, hold.ran("b1"))
    ctx.run_text = looks


def adds(tmp_path, follows="a call"):
    """`(ctx, deck)`: a question answered, the goal paused, and in that turn words of his that Pi has queued."""
    if follows == "a call":
        ctx, deck, item = asked(tmp_path)
        answer(ctx, item, "1")
        assert waits(ctx) == [(item["id"], "", 0)]
    elif follows == "a suggested reply":
        ctx, deck, item = made(tmp_path, VENDOR, turn=[])
        answer(ctx, item, "1")
        assert waits(ctx) == [(item["id"], VENDOR_REPLY, 0)]
    else:
        ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
        deck.turn = []
        own.says(ctx, "The scratch store.", park=True)
        assert waits(ctx) == [(CHAT, "The scratch store.", 0)]
    deck.sent.clear()
    queued(ctx, deck)
    assert deck.sent == [] and waits(ctx) == [(CHAT, LETTER, 0)]
    return ctx, deck


def takes(ctx, deck, reply, dt=0):
    """Pi takes those words, and `reply` ends their turn, `dt` seconds from now."""
    goes_on(deck, at(ctx, held.typed(LETTER), dt), at(ctx, said_pi(reply), dt))
    own.ends(ctx)


def test_words_added_to_an_answers_turn_are_waited_for(tmp_path):
    ctx, deck = adds(tmp_path)
    ctx.run_text = PiEditor(held.PANE).local
    tick(ctx, 60)
    assert deck.sent == [] and len(kept(ctx)) == 1
    deck.goes_on(held.typed(LETTER), said_pi("The page and the letter are done."))
    own.ends(ctx)
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []


@pytest.mark.parametrize("taken", [False, True])                     # taken, that answer's entry is the later one
def test_a_question_answered_before_pi_took_the_added_words_leaves_the_entry_waiting_for_them(tmp_path, taken):
    ctx, deck = adds(tmp_path)
    if taken:
        deck.goes_on(held.typed(LETTER))
    deck.asks("call_2")
    ctx.run_text = deck.local
    own.ends(ctx)
    tick(ctx, 1)
    answer(ctx, get_item(ctx.db, native_id(SID, "call_2")), "1")
    assert [one["after"] for one in kept(ctx)] == ["" if taken else LETTER]
    deck.goes_on(*[held.typed(LETTER)] * (not taken), said_pi("The page and the letter are done."))
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_the_six_hours_begin_anew_with_them(tmp_path):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    said = get_item(ctx.db, item["id"])["reason"]
    tick(ctx, goalresume.LAST_S - 60)
    queued(ctx, deck)
    tick(ctx, goalresume.LAST_S - 60)
    takes(ctx, deck, "The page and the letter are done.", -20)
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == [] and get_item(ctx.db, item["id"])["reason"] == said


@pytest.mark.parametrize("follows", ["a call", "a suggested reply", "his words in the chat"])
def test_the_goal_goes_on_over_no_question_that_comes_with_the_reply_to_them(tmp_path, follows):
    ctx, deck = adds(tmp_path, follows)
    takes(ctx, deck, "The letter is done. Which port shall the page listen on?")
    for dt in (1, 60, goalresume.LAST_S, 60):  # as long as it stands
        tick(ctx, dt)
    chat = get_item(ctx.db, CHAT)
    assert chat["ask"] == "Which port shall the page listen on?" and chat["stream"] is not None
    assert deck.sent == [] and waits(ctx) == [(CHAT, LETTER, 0)]
    deck.turn = [said_pi("Port 8765 it is.")]
    own.says(ctx, "On 8765.", park=True)
    tick(ctx, 1)
    assert deck.sent == ["On 8765.", RESUME] and kept(ctx) == []


async def due(ctx):
    """How many resumes a tick lets go, with no reply looked for in it."""
    tasks = goalresume.due(ctx, ctx.pinative.readings(), {SID: PI}, ctx.clock.t)
    for task in tasks:
        await task
    return len(tasks)


def test_the_reply_to_them_is_waited_for_until_it_is_in_the_chat(tmp_path):
    """Another host's replies are looked for twice a minute, and the reader may have seen the turn's end before."""
    ctx, deck = adds(tmp_path)
    takes(ctx, deck, "The page and the letter are done.")
    run(ctx.pinative.refresh_local())
    ctx.clock.t += 60
    assert run(due(ctx)) == 0 and len(kept(ctx)) == 1
    run(conductor.match_replies(ctx, ctx.clock.t))
    assert run(due(ctx)) == 1 and deck.sent == [RESUME]


@pytest.mark.parametrize("last, goes", [("Which port shall the page listen on?", 0), ("The page is done.", 1)])
def test_so_are_the_last_words_of_a_turn_that_took_his_answer(tmp_path, last, goes):
    """The first words after it have answered it, in a turn that was another's."""
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    goes_on(deck, held.typed("You have mail."))
    queued(ctx, deck)
    goes_on(deck, held.typed(LETTER), hold.calls({"type": "text", "text": "The scratch store it is."}, hold.call("b2")))
    tick(ctx, 5)
    assert own.line(ctx) == ("replied", None)
    goes_on(deck, hold.ran("b2"), at(ctx, said_pi(last)))
    own.ends(ctx)
    run(ctx.pinative.refresh_local())
    ctx.clock.t += 60
    assert run(due(ctx)) == 0 and len(kept(ctx)) == 1
    run(conductor.match_replies(ctx, ctx.clock.t))
    assert run(due(ctx)) == goes and deck.sent == [RESUME] * goes


def test_a_resume_after_them_that_is_never_taken_is_said_once_under_them(tmp_path):
    ctx, deck = adds(tmp_path)
    item, deck.taken = get_item(ctx.db, native_id(SID, "call_1")), False
    takes(ctx, deck, "The page and the letter are done.")
    for _ in range(6):
        tick(ctx, 31)
    assert deck.sent == [RESUME] * 3 and kept(ctx) == []
    assert own.line(ctx) == own.LOST and get_item(ctx.db, item["id"])["reason"] == item["reason"]


def test_his_answer_in_the_chat_that_goes_into_other_work_is_followed_too(tmp_path):
    """The agent has asked him, the goal paused, and another session's mail has it at work as he answers."""
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    goes_on(deck, held.typed("You have mail."))
    queued(ctx, deck)
    assert waits(ctx) == [(CHAT, LETTER, 0)]
    tick(ctx, 60)
    assert deck.sent == [] and len(kept(ctx)) == 1
    takes(ctx, deck, "The scratch store it is.", -20)
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []
