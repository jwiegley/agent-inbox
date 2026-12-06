"""A Codex session's open `request_user_input` call as an item (the contracts' C8.27): a question of one, shaped as
a Claude session's is, that a tap answers; and every other form of the call, which says the whole question and
why it is answered at the terminal."""
import dataclasses

from agent_inbox.executors import ownsubmit
from agent_inbox.piasks import is_native
from agent_inbox.readers.claudenative import Question
from agent_inbox.readers.codexnative import ASK_CALL, CodexAsked
from agent_inbox.readers.pinative import NONE, Reading, call_key
from agent_inbox.shape.codexask import is_question, shape_codex_ask
from agent_inbox.store import get_item
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SEVERAL_QUESTIONS, TYPED_ANSWER
from tests.test_piasks import PI, SID, T0, WORK, engine_of, state_of, tick

CODEX = dataclasses.replace(PI, tool="codex", title="codex-work")
COLOUR = Question("Which colour for the made-up fixture?", "Colour",
                  (("Blue (Recommended)", "The made-up blue one."), ("Green", "The made-up green one.")), False)
SIZE = Question("Which size?", "Size", (("Small", None), ("Large", None)), False)
ASKED = CodexAsked(ASK_CALL + "call_q", T0 - 30, (COLOUR,), ("colour",))
ID = "page:" + call_key(SID, ASK_CALL + "call_q")[:32]


def shaped(session=CODEX, asked=ASKED, **more):
    return shape_codex_ask(session, asked, positron_hosts=more.pop("positron_hosts", ()), first_seen=T0, **more)


def of(*questions, ids=None):
    return shaped(asked=dataclasses.replace(ASKED, questions=questions, ids=ids or tuple("q" for _ in questions)))


def test_a_question_of_one_is_a_poll_of_the_calls_own_options_that_a_tap_answers():
    item = shaped()
    assert item["id"] == ID and (item["kind"], item["source"], item["shape"]) == ("poll", "menu", "derived")
    assert item["ask"] == "Which colour for the made-up fixture?" and item["context"] == "Colour"
    assert item["options"] == [
        {"key": "1", "label": "Blue (Recommended)", "description": "The made-up blue one.", "recommended": False,
         "enabled": True, "disabled_reason": None},
        {"key": "2", "label": "Green", "description": "The made-up green one.", "recommended": False,
         "enabled": True, "disabled_reason": None}]                  # and no row of the client's own
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["marks"]["needs_pane"] is None and item["form"] is None and item["command"] is None
    assert item["native"]["tool_use_id"] == ASK_CALL + "call_q" and item["native"]["kind"] == "question"
    assert is_question(item) and is_native(item)
    assert item["asker"]["tool"] == "codex" and item["asker"]["session_id"] == SID


def test_it_takes_no_typed_answer_and_no_chat():
    item = shaped()
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}


def test_a_call_of_several_questions_says_them_all_and_is_answered_at_the_terminal():
    item = of(COLOUR, SIZE)
    assert item["marks"]["needs_pane"] == SEVERAL_QUESTIONS and item["options"] == []
    assert item["ask"] == COLOUR.question
    assert "1. Colour: Which colour for the made-up fixture?" in item["context"]
    assert "2. Size: Which size?" in item["context"] and "- Small" in item["context"]
    assert item["escapes"]["reply"]["reason"] == SEVERAL_QUESTIONS


def test_a_call_that_no_tap_can_answer_says_so():
    assert of()["marks"]["needs_pane"] == ANSWER_IN_PANE and of()["options"] == []
    one = of(dataclasses.replace(COLOUR, options=COLOUR.options[:1]))
    assert one["marks"]["needs_pane"] == ANSWER_IN_PANE and [row["enabled"] for row in one["options"]] == [False]
    blank = of(dataclasses.replace(COLOUR, options=(("\x1b[0m", None), ("Green", None))))
    assert blank["marks"]["needs_pane"] == ANSWER_IN_PANE
    many = of(dataclasses.replace(COLOUR, options=tuple((f"Option {n}", None) for n in range(12))))
    assert many["marks"]["needs_pane"] == ANSWER_IN_PANE             # more rows than the dialog is read with
    assert shaped(session=dataclasses.replace(CODEX, tmux_session=None))["marks"]["needs_pane"] == NO_TERMINAL


def test_a_word_of_the_vocabulary_in_an_option_protects_it_and_a_positron_session_marks_it():
    risky = of(dataclasses.replace(COLOUR, options=(("git push --force", None), ("Wait", None))))
    assert risky["risk"]["level"] == "protected" and risky["risk"]["rule"].startswith("vocab:")
    assert shaped(session=dataclasses.replace(WORK, tool="codex"), positron_hosts=())["positron"] is True


def test_an_item_of_another_call_is_no_codex_question():
    other = dataclasses.replace(ASKED, call_id="call_q")
    assert not is_question(shaped(asked=other))


def test_the_engine_makes_the_item_of_a_pending_reading_and_takes_it_when_the_call_has_its_output(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, Reading("pending", ASKED), sessions={SID: CODEX})
    item = get_item(ctx.db, ID)
    assert state_of(ctx, ID) == ("open", "blocking", None) and is_question(item)
    assert item["ask"] == COLOUR.question and item["asker"]["tool"] == "codex"
    tick(ctx, engine, T0 + 10, NONE, sessions={SID: CODEX})
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "answered_in_pane")


def test_auto_approve_takes_a_codex_question_only_as_it_takes_any_sessions_own():
    yes_no = Question("Go on with the made-up step?", "Go on", (("Yes", None), ("No", None)), False)
    plain = dict(of(yes_no), state="open")
    assert ownsubmit.approve_only(plain) == "1"
    assert ownsubmit.approve_only(dict(shaped(), state="open")) is None  # Blue and Green: no approval
