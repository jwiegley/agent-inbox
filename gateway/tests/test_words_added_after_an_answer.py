"""CC-235 and CC-247 together: words that John sends into the turn that his answer to a call set going. The goal waits
for theirs, as after a reply, though he answers another question before Pi has taken them."""
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.suggested import RESUME
from tests import test_own_goal_resume as own
from tests import test_warden_answer as held
from tests import test_warden_reading as hold
from tests.pipanes import PiEditor
from tests.test_piasks import SID
from tests.test_resume_after_answers import answer, asked, kept, no_program, waits  # noqa: F401
from tests.test_suggested import said_pi
from tests.test_suggested_answer import no_waits, tick  # noqa: F401

LETTER = "And the letter."


def adds(tmp_path):
    """`(ctx, deck)`: a question answered, the goal paused, and in that turn words of his that Pi has queued."""
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    assert waits(ctx) == [(item["id"], "", 0)]
    deck.goes_on(hold.calls(hold.call("b1")))
    own.ends(ctx, "running")
    pane = PiEditor(held.PANE, working=True)
    ctx.run_text = pane.local
    tick(ctx, 5)
    own.says(ctx, LETTER)
    assert pane.entered == [LETTER] and deck.sent == [] and [one["after"] for one in kept(ctx)] == [LETTER]
    deck.goes_on(hold.ran("b1"))
    return ctx, deck


def test_words_added_to_an_answers_turn_are_waited_for(tmp_path):
    ctx, deck = adds(tmp_path)
    ctx.run_text = PiEditor(held.PANE).local
    tick(ctx, 60)
    assert deck.sent == [] and len(kept(ctx)) == 1
    deck.goes_on(held.typed(LETTER), said_pi("The page and the letter are done."))
    own.ends(ctx)
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_a_question_answered_before_pi_took_the_added_words_leaves_the_entry_waiting_for_them(tmp_path):
    ctx, deck = adds(tmp_path)
    deck.asks("call_2")
    ctx.run_text = deck.local
    own.ends(ctx)
    tick(ctx, 1)
    answer(ctx, get_item(ctx.db, native_id(SID, "call_2")), "1")
    assert [one["after"] for one in kept(ctx)] == [LETTER]
    deck.goes_on(held.typed(LETTER), said_pi("The page and the letter are done."))
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []
