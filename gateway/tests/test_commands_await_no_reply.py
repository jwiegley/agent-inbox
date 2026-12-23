"""CC-252: no reply is matched to a command. A send's reply is looked for after its own prompt in the session's record, and
a command that the session takes itself, `/goal-pause` say, writes none. So it leaves the chat's turn John's, and holds
back no question of the session's, though agent-deck calls it submitted and its send is polled for an hour. What is
matched is matched as before: a line that begins as a command and goes as a message, and a send whose reply is looked for
in another way. The session is `tests.test_suggested_answer`'s, its file a real one and agent-deck scripted."""
import json
import uuid

import pytest

from agent_inbox.executors import conductor
from agent_inbox.executors.discussion import app_event, stored_message, turn_key
from agent_inbox.store import get_item, txn
from agent_inbox.withdrawal import send_in_flight
from tests import test_own_goal_resume as own
from tests import test_warden_answer as held
from tests.test_engine_register import PROSE_PAGE, PROSE_SESSION, ProseFleet, johns_answer_sent, open_ids
from tests.test_piasks import SID
from tests.test_suggested import said_pi
from tests.test_suggested_answer import VERIFIED, kept, no_waits, tick  # noqa: F401
from tests.test_resume_after_answers import CHAT, RESUME, chat_that


def submitted(tmp_path, words, *, writes=(), reply="Which store shall the index use?"):
    """`(ctx, deck)`: his `words` sent from the chat of a paused goal's session, which asks him; agent-deck says that it
    submitted them, and the session's record gains `writes`."""
    ctx, deck = chat_that(tmp_path, reply)
    deck.on_send, deck.reply = (lambda _text: deck.entries.extend(writes)), dict(VERIFIED)
    own.says(ctx, words)
    return ctx, deck


def turn(ctx):
    return get_item(ctx.db, CHAT)["chat"]["turn"]


def states(ctx):
    return [row["state"] for row in ctx.db.execute("SELECT state FROM conductor_sends ORDER BY rowid")]


@pytest.mark.parametrize("words", ["/goal-pause", "  /compact now", "/goal Tidy the index"])
def test_a_command_leaves_the_turn_his_and_holds_nothing_back(tmp_path, words):
    ctx, _ = submitted(tmp_path, words)
    for dt in (0, 5, 60, 1200):
        tick(ctx, dt)
        chat = get_item(ctx.db, CHAT)
        assert (chat["stream"], chat["ask"], turn(ctx)) == ("rest", "Which store shall the index use?", "john")
        assert states(ctx)[-1] == "sent" and not send_in_flight(ctx.db, SID)  # polled still, and waited for by none


def test_his_words_after_a_command_answer_the_question_that_stands(tmp_path):
    """While the command read as waiting, the chat's turn was the agent's, and they started no resume."""
    ctx, deck = submitted(tmp_path, "/goal-pause")
    deck.on_send, deck.reply = deck.typed, dict(held.UNVERIFIED)
    own.says(ctx, "The scratch store.")
    tick(ctx, 1)
    assert deck.sent == ["/goal-pause", "The scratch store.", RESUME] and kept(ctx) == []


def test_a_line_that_begins_as_a_command_and_goes_as_a_message_waits_for_its_reply_and_has_it(tmp_path):
    """Pi takes a command that it does not know for words: its record shows the line as the user's message."""
    words = "/etc/hosts has an old line: which one?"
    ctx, deck = submitted(tmp_path, words, writes=[held.typed(words)])
    tick(ctx, 1)
    assert turn(ctx) == "agent" and send_in_flight(ctx.db, SID)
    deck.entries.append(said_pi("The second one. Shall I take it out?"))
    deck.save()
    tick(ctx, 5)
    assert (states(ctx)[-1], turn(ctx), get_item(ctx.db, CHAT)["ask"]) == ("replied", "john", "Shall I take it out?")
    given = stored_message(ctx.db, turn_key(app_event(ctx.device, ctx.message)))["delivery"]
    assert given["state"] == "replied" and not send_in_flight(ctx.db, SID)


def row(ctx, prompt, state, baseline):
    """A send of his to the scanner's session as its row stands (its id its own: a failed poll is remembered by it)."""
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, baseline, sent_at, state, "
                       "created_at) VALUES (?, ?, ?, 'message', ?, ?, ?, ?, ?)",
                       (str(uuid.uuid4()), PROSE_SESSION, f"chat:{PROSE_SESSION}", prompt, json.dumps(baseline),
                        ctx.clock.now(), state, ctx.clock.now()))


RECORD = {"own_way": True, "state": {"at": None, "version": None, "after": "0011"}}


@pytest.mark.parametrize("prompt, state, baseline, waits", [
    ("/goal-pause", "sent", RECORD, False),
    ("!ls", "sent", RECORD, False),
    ("/goal-pause", "sending", RECORD, True),  # it is on its way
    ("Durability first.", "sent", RECORD, True),
    ("/etc/hosts?", "sent", {**RECORD, "state": {**RECORD["state"], "reply": {"asked": True}}}, True),  # its prompt was seen
    ("/goal-pause", "sent", {**RECORD, "state": {**RECORD["state"], "reply": {"asked": False}}}, False),
    ("/review", "sent", {"identity": {"tool": "claude"}, "state": {"cursor": 4}}, True),  # the approved copy's to match
    ("/review", "sent", {"own_way": True, "state": {"at": "t", "version": "v"}}, True)])  # and agent-deck's last output
def test_which_sends_wait_for_a_reply(tmp_path, prompt, state, baseline, waits):
    fleet = ProseFleet(tmp_path)
    row(fleet.ctx, prompt, state, baseline)
    assert send_in_flight(fleet.ctx.db, PROSE_SESSION) is waits
    assert conductor._turn_of(fleet.ctx.db, f"chat:{PROSE_SESSION}") == ("agent" if waits and state == "sent" else "john")
    fleet.tick([PROSE_PAGE])
    assert (open_ids(fleet.ctx) == []) is waits  # the question that the scanner paged


def test_a_send_with_no_baseline_that_can_be_read_waits_as_before(tmp_path):
    fleet = ProseFleet(tmp_path)
    johns_answer_sent(fleet, {"outcome": "pending", "state": {"cursor": 2}})
    for broken in ("{", None):
        fleet.ctx.db.execute("UPDATE conductor_sends SET prompt = '/goal-pause', baseline = ?", (broken,))
        assert send_in_flight(fleet.ctx.db, PROSE_SESSION)
