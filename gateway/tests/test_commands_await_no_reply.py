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
from agent_inbox.lifecycle import close
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.withdrawal import send_in_flight
from tests import test_own_goal_resume as own
from tests import test_warden_answer as held
from tests.helpers import run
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


HOUR = conductor.NO_REPLY_S + 10
NO_REPLY = ("held_no_reply", "Held: no reply yet; check the session")


@pytest.mark.parametrize("words", ["/goal-pause", "  /compact now"])
def test_a_commands_hour_ends_in_silence(tmp_path, words):
    """CC-255: no reply was to come, so none is said to be missing. Its chat stands as it did, and it is polled no
    more."""
    ctx, _ = submitted(tmp_path, words)
    tick(ctx, 5)
    stood = get_item(ctx.db, CHAT)
    assert own.line(ctx) == ("sent", "Sent; no reply matched yet")
    tick(ctx, HOUR)
    assert states(ctx)[-1] == "replied" and own.line(ctx) == ("replied", None)
    assert get_item(ctx.db, CHAT) == stood
    polled = ctx.db.execute("SELECT baseline FROM conductor_sends ORDER BY rowid DESC LIMIT 1").fetchone()["baseline"]
    assert "late" not in json.loads(polled)


def test_a_commands_end_brings_back_no_chat_and_sets_no_turn(tmp_path):
    """Both are for a reply that was waited for. The turn here is another's, a discussion's of the same chat, say."""
    ctx, _ = submitted(tmp_path, "/goal-pause")
    tick(ctx, 5)
    chat = close(get_item(ctx.db, CHAT), "resolved_elsewhere", "moved_on", ctx.clock.now(), ctx.cfg.tz)
    put_item(ctx.db, {**chat, "chat": {**chat["chat"], "turn": "agent"}}, ctx.clock.now(), ctx.tag_key)
    ctx.clock.t += HOUR
    run(conductor.match_replies(ctx, ctx.clock.now()))
    left = get_item(ctx.db, CHAT)
    assert states(ctx)[-1] == "replied" and own.line(ctx) == ("replied", None)
    assert (left["state"], left["stream"], left["reason"]["code"], left["chat"]["turn"]) == (
        "resolved_elsewhere", None, "moved_on", "agent")


def test_a_chat_put_away_with_a_command_waits_no_longer_than_its_hour(tmp_path):
    ctx, _ = submitted(tmp_path, "/goal-pause")
    chat = close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", ctx.clock.now(), ctx.cfg.tz)
    put_item(ctx.db, {**chat, "chat": {**chat["chat"], "parked": True}}, ctx.clock.now(), ctx.tag_key)
    tick(ctx, 5)
    assert get_item(ctx.db, CHAT)["chat"]["parked"] is True
    tick(ctx, HOUR)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["chat"]["parked"]) == ("done_for_now", None, False)


@pytest.mark.parametrize("words, shown", [("/etc/hosts has an old line: which one?", "at once"),
                                          ("/etc/hosts has an old line: which one?", "at the last read"),
                                          ("The scratch store.", "at once"), ("The scratch store.", "never")])
def test_a_message_that_has_no_reply_in_its_hour_is_held_as_before(tmp_path, words, shown):
    ctx, deck = submitted(tmp_path, words, writes=[held.typed(words)] if shown == "at once" else [])
    tick(ctx, 5)
    if shown == "at the last read":
        deck.entries.append(held.typed(words))
        deck.save()
    tick(ctx, HOUR)
    assert states(ctx)[-1] == "held" and own.line(ctx) == NO_REPLY and turn(ctx) == "john"


@pytest.mark.parametrize("read, ends", [(True, ("replied", None)), (False, NO_REPLY)])
def test_a_command_whose_host_went_away_ends_by_what_its_record_had_shown(tmp_path, read, ends):
    """Not read since the send, whether the line went as a message is not known, and a reply may stand there."""
    ctx, _ = submitted(tmp_path, "/review the index")
    if read:
        tick(ctx, 5)
    ctx.catalog.listed = {}
    ctx.clock.t += HOUR
    run(conductor.match_replies(ctx, ctx.clock.now()))
    assert states(ctx)[-1] == ("replied" if read else "held") and own.line(ctx) == ends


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
