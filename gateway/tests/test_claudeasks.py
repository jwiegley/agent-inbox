"""A Claude session's open `AskUserQuestion` call as an item (the contracts' C8.14): the same row that a Pi session's
`ask_user` call has (C8.13), under the same rules, made of what the call's own questions say."""
import dataclasses

import pytest

from agent_inbox.clock import ts
from agent_inbox.currency import QUESTION_QUIET_S, asks, judged_for_asking
from agent_inbox.engine import Engine
from agent_inbox.lifecycle import counts
from agent_inbox.model import snapshot
from agent_inbox.piasks import is_native
from agent_inbox.readers.claudenative import Asked, Question
from agent_inbox.readers.pinative import NONE, Reading, call_key, unknown
from agent_inbox.shape.claudeask import MULTIPLE, answerable, shape_claude_ask
from agent_inbox.shape.piask import OPTIONS_MOST, native_id
from agent_inbox.store import get_item, open_items, put_item
from agent_inbox.vocab import (ANSWER_IN_PANE, NEEDS_PANE_FOR_NOW, NO_TERMINAL, SEVERAL_CHOICES, SEVERAL_QUESTIONS,
                               TYPED_ANSWER)
from agent_inbox.withdrawal import asks as holds_place
from tests.helpers import make_ctx, run
from tests.test_piasks import ASKED as PI_ASKED
from tests.test_piasks import (PI, AFTER, BASE, CHAT, DISCUSSION, SID, T0, Readings, card, chat_events, close_card, listing,
                               rowed, state_of, tick)

CLAUDE = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal", status="waiting")
STOPPED = {SID: dataclasses.replace(CLAUDE, status="stopped")}
RESUMED = {SID: dataclasses.replace(CLAUDE, substate="idle-at-empty-prompt")}
STORE = Question("Which store?", "Store", (("SQLite", "One file."), ("Postgres", None)), False)
DAYS = Question("Which days?", "Days", (("Mon", None), ("Tue", "The second.")), True)
ASKED = Asked("toolu_q", T0 - 30, (STORE,))
ID = native_id(SID, "toolu_q")
ONLY = {"sessions": {SID: CLAUDE}}

def shaped(session=CLAUDE, asked=ASKED, **more):
    return shape_claude_ask(session, asked, positron_hosts=more.pop("positron_hosts", ()), first_seen=T0, **more)


# The item's shape.

def test_a_call_of_one_question_is_a_poll_in_the_blocking_run_with_that_questions_options_and_its_header():
    item = shaped()
    assert item["id"] == ID == "page:" + call_key(SID, "toolu_q")[:32]
    assert (item["kind"], item["source"], item["shape"]) == ("poll", "menu", "derived")
    assert item["asker"]["tool"] == "claude" and item["asker"]["session_id"] == SID
    assert (item["ask"], item["context"], item["context_format"]) == ("Which store?", "Store", "markdown")
    # One question that one choice answers: a tap answers it (C8.16), and only words of John's own do not.
    assert item["options"] == [
        {"key": "1", "label": "SQLite", "description": "One file.", "recommended": False, "enabled": True,
         "disabled_reason": None},
        {"key": "2", "label": "Postgres", "description": None, "recommended": False, "enabled": True,
         "disabled_reason": None}]
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["marks"]["needs_pane"] is None
    # and John may type his own answer into its `Type something.` row (C8.19); Chat is not the inbox's
    assert item["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None,
                              "tool_use_id": "toolu_q", "steward": None, "q_id": None, "discussion_ids": [],
                              "request_id": None, "dedupe_key": None, "location": None, "kind": "question"}
    assert item["since"] == ts(T0 - 30) and item["positron"] is False and item["chat"] is None
    assert is_native(item) and holds_place(item)


def one(**fields):
    return Asked("toolu_q", None, (dataclasses.replace(STORE, **fields),))


@pytest.mark.parametrize("asked,session,why", [
    (ASKED, CLAUDE, None),
    (Asked("toolu_q", None, (STORE, STORE)), CLAUDE, SEVERAL_QUESTIONS),   # two of the same words: no form
    (Asked("toolu_q", None, (STORE, DAYS)), CLAUDE, None),           # a form, one of its steps of boxes (CC-179)
    (Asked("toolu_q", None, (DAYS,)), CLAUDE, None),                 # boxes, which the inbox answers (CC-179)
    (Asked("toolu_q", None, ()), CLAUDE, ANSWER_IN_PANE),
    (one(header=None), CLAUDE, ANSWER_IN_PANE),                      # its dialog's header cannot be known
    (one(options=STORE.options[:1]), CLAUDE, ANSWER_IN_PANE),
    (one(options=()), CLAUDE, ANSWER_IN_PANE),
    (one(options=(("SQLite", None), ("\x00", "nothing left of its label"))), CLAUDE, ANSWER_IN_PANE),
    (one(previews=("a = 1", None)), CLAUDE, None),                   # drawn beside the list, and read there (C8.16)
    (one(previews=("a = 1", "b = 2"), multiple=True), CLAUDE, SEVERAL_CHOICES),
    (one(unlisted=True), CLAUDE, ANSWER_IN_PANE),                    # the dialog has a row that the item has not
    (one(options=tuple((f"Option {n}", None) for n in range(OPTIONS_MOST + 1))), CLAUDE, ANSWER_IN_PANE),
    (ASKED, dataclasses.replace(CLAUDE, tmux_session=None), NO_TERMINAL),
    (ASKED, dataclasses.replace(CLAUDE, tmux_session="-t evil"), NO_TERMINAL),
])
def test_only_a_call_of_one_question_that_one_choice_answers_is_answered_from_the_inbox(asked, session, why):
    assert answerable(session, asked) == why
    item = shaped(session, asked)
    assert item["marks"]["needs_pane"] == why
    assert all(option["enabled"] is (why is None) and option["disabled_reason"] == why for option in item["options"])
    # the dialog with previews has no typed row, and the typed row of a dialog of boxes is not used (CC-179)
    typed = why is None and not asked.questions[0].previews and not asked.questions[0].multiple
    assert item["escapes"]["reply"] == ({"enabled": True, "via": "native-text", "reason": None} if typed
                                        else {"enabled": False, "via": None, "reason": why or TYPED_ANSWER})
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": why or TYPED_ANSWER}


def test_an_option_after_the_ninth_is_not_answered_from_the_inbox():
    item = shaped(asked=one(options=tuple((f"Option {n}", None) for n in range(1, 12))))
    assert [option["enabled"] for option in item["options"]] == [True] * 9 + [False] * 2
    assert item["options"][9]["disabled_reason"] == ANSWER_IN_PANE and item["marks"]["needs_pane"] is None


def test_the_previews_of_a_questions_options_are_served_in_its_context_each_under_its_options_number():
    sketch = "+---+\n| a |\n+---+"
    item = shaped(asked=one(previews=(sketch, None)))
    assert item["context_format"] == "markdown" and item["context"] == (
        "Store\n\nPreviews\n\n**1. SQLite**\n\n```text\n+---+\n| a |\n+---+\n```")
    assert [option["description"] for option in item["options"]] == ["One file.", None]   # the options as ever
    both = shaped(asked=one(previews=("x = 1\n", "  y\n\n  z  \n")))["context"]
    assert both.endswith("**1. SQLite**\n\n```text\nx = 1\n```\n\n**2. Postgres**\n\n```text\n  y\n\n  z\n```")
    assert shaped(asked=one(previews=()))["context"] == "Store"
    # cleaned as every text of the session's is, fenced past any backticks of its own, and cut
    dirty = shaped(asked=one(previews=("a\x1b[31m b\x00\n``` c ````", None)))["context"]
    assert "\x1b" not in dirty and "\x00" not in dirty and "`````text\na b\n``` c ````\n`````" in dirty
    long = shaped(asked=one(previews=("\n".join(f"line {n}" for n in range(200)), None)))["context"]
    assert long.count("\n") < 80 and long.endswith("line 59\n...\n```")
    wide = shaped(asked=one(previews=("w" * 9000, None)))["context"]
    assert len(wide) < 4200 and wide.endswith("\n...\n```")


def test_a_question_that_takes_several_options_says_so_in_plain_words():
    item = shaped(asked=Asked("toolu_q", None, (DAYS,)))
    assert item["ask"] == "Which days?" and item["context"] == "Days\n\n" + MULTIPLE
    assert MULTIPLE == "More than one option may be chosen."
    assert [option["label"] for option in item["options"]] == ["Mon", "Tue"]
    bare = shaped(asked=Asked("toolu_q", None, (dataclasses.replace(DAYS, header=None),)))
    assert bare["context"] == MULTIPLE
    plain = shaped(asked=Asked("toolu_q", None, (dataclasses.replace(STORE, header=None),)))
    assert (plain["context"], plain["context_format"]) == (None, None) and plain["since"] == ts(T0)


def test_a_call_of_several_questions_is_one_item_the_first_its_ask_and_all_of_them_its_context():
    third = Question("Ship today?", None, (), False)
    item = shaped(asked=Asked("toolu_q", None, (STORE, DAYS, third)))
    assert item["id"] == ID and item["ask"] == "Which store?" and item["options"] == []
    assert item["context_format"] == "markdown" and item["context"] == (
        "1. Store: Which store?\n\n   - SQLite: One file.\n   - Postgres\n\n"
        "2. Days: Which days?\n\n   More than one option may be chosen.\n\n   - Mon\n   - Tue: The second.\n\n"
        "3. Ship today?")


def test_a_call_whose_input_gave_no_question_still_says_that_one_is_open():
    item = shaped(asked=Asked("toolu_q", T0 + 3600, ()))
    assert (item["ask"], item["context"], item["options"]) == ("A question is open at the terminal", None, [])
    assert item["since"] == ts(T0)                                   # a far clock ahead never puts it in the future


def test_every_text_of_the_call_is_sanitized_and_no_more_options_shown_than_can_be_numbered():
    dirty = Question("Which\x1b[0m store?\r\nNow\x07?", "St\x00ore ghp_" + "a" * 36,
                     (("SQ\x00Lite", "One\u202e file."), ("\x00", "nothing left of its label")), True)
    item = shaped(asked=Asked("toolu\x1b[31m_q\x00", None, (dirty,)))
    assert item["ask"] == "Which store?\nNow?" and "ghp_" + "a" * 36 not in item["context"]
    assert item["context"].startswith("Store ") and item["context"].endswith(MULTIPLE)
    assert [(one["label"], one["description"]) for one in item["options"]] == [("SQLite", "One file.")]
    assert item["native"]["tool_use_id"] == "toolu_q"
    listed = shaped(asked=Asked("toolu_q", None, (dirty, STORE)))["context"]
    assert "ghp_" + "a" * 36 not in listed and "   - SQLite: One file." in listed
    many = dataclasses.replace(STORE, options=tuple((f"Option {n}", None) for n in range(OPTIONS_MOST + 5)))
    assert len(shaped(asked=Asked("toolu_q", None, (many,)))["options"]) == OPTIONS_MOST


def test_a_positron_sessions_words_are_withheld_wherever_the_item_is_pushed(tmp_path):
    work = dataclasses.replace(CLAUDE, group="Positron/builds")
    assert shaped(work)["positron"] is True and shaped(positron_hosts=("hera",))["positron"] is True
    ctx = make_ctx(tmp_path)
    pushed = snapshot(put_item(ctx.db, {**shaped(work), "stream": "blocking"}, T0, ctx.tag_key))
    assert pushed["withheld"] is True and (pushed["ask"], pushed["context"], pushed["options"]) == (None, None, None)


# Registration and withdrawal: the engine's rules of a call's item, with a Claude session's call.

def engine_of(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.pinative = Readings()
    return ctx, Engine(ctx, listing(T0, **ONLY))


def pending(asked=ASKED):
    return Reading("pending", asked)


def kept():
    """A reading of a call that is kept for the terminal, which a card that can be answered is the row before:
    a question whose dialog has a row that the item does not list (since CC-179 a question that takes several
    options is no such call by that alone)."""
    return pending(Asked("toolu_q", T0 - 30, (dataclasses.replace(DAYS, unlisted=True),)))


def step(ctx, engine, at, reading=None, **more):
    tick(ctx, engine, at, reading, **{**ONLY, **more})


def talk(ctx, engine, at, reading=None):
    """One tick with the session's discussion bound."""
    discussion = dataclasses.replace(DISCUSSION, location="local/claude-work")
    step(ctx, engine, at, reading, discussions=([discussion], []), router_rows=[])


def test_an_open_call_becomes_one_item_in_the_blocking_run_and_one_of_the_questions(tmp_path):
    ctx, engine = engine_of(tmp_path)
    step(ctx, engine, T0, pending())
    assert state_of(ctx, ID) == ("open", "blocking", None)
    item = get_item(ctx.db, ID)
    assert (item["ask"], item["context"], item["asker"]["tool"]) == ("Which store?", "Store", "claude")
    assert len(item["options"]) == 2 and item["native"]["tool_use_id"] == "toolu_q"
    got = counts(open_items(ctx.db), set())
    assert (got["questions"], got["chats"], got["notices"], got["blocking"]) == (1, 0, 0, 1)
    rev = item["rev"]
    step(ctx, engine, T0 + 5, pending())
    assert get_item(ctx.db, ID)["rev"] == rev and len(open_items(ctx.db)) == 1


@pytest.mark.parametrize("reading", [None, unknown("no-turn-start"), unknown("stale-path"), unknown("no-path"), NONE])
def test_a_read_that_proves_nothing_and_one_that_finds_no_call_open_nothing(tmp_path, reading):
    ctx, engine = engine_of(tmp_path)
    step(ctx, engine, T0, reading)
    assert open_items(ctx.db) == []


@pytest.mark.parametrize("cause", ["no-turn-start", "bad-line", "stale-path", "path-refused", "remote-timeout"])
def test_a_read_that_proves_nothing_closes_nothing(tmp_path, cause):
    ctx, engine = engine_of(tmp_path)
    step(ctx, engine, T0, pending())
    for dt in (5, 60, 3600):
        step(ctx, engine, T0 + dt, unknown(cause))
    step(ctx, engine, T0 + 3605, None)
    assert state_of(ctx, ID) == ("open", "blocking", None)


def test_an_answer_or_a_dismissal_in_the_pane_closes_the_item_as_answered_there(tmp_path):
    ctx, engine = engine_of(tmp_path)
    step(ctx, engine, T0, pending())
    told = []
    engine.listeners.append(lambda item_id, winner: told.append((item_id, winner["by"])))
    step(ctx, engine, T0 + 5, NONE)                                  # the call's result is in the transcript
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "answered_in_pane") and told == [(ID, "pane")]
    step(ctx, engine, T0 + 10, NONE)
    assert open_items(ctx.db) == []


def test_the_session_going_on_to_another_call_closes_the_first_and_opens_the_second(tmp_path):
    ctx, engine = engine_of(tmp_path)
    step(ctx, engine, T0, pending())
    step(ctx, engine, T0 + 5, pending(Asked("toolu_r", None, (DAYS,))))
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "answered_in_pane")
    assert [item["ask"] for item in open_items(ctx.db)] == ["Which days?"]


def test_a_call_whose_session_was_seen_stopped_is_over_though_its_transcript_still_shows_it_open(tmp_path):
    # A session killed inside the dialog leaves the call with no result for good.
    ctx, engine = engine_of(tmp_path)
    step(ctx, engine, T0, pending())
    step(ctx, engine, T0 + 5, None, sessions=STOPPED)
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "session_ended")
    for dt in (10, 60, AFTER, 2 * AFTER):                            # resumed: its transcript is as it was
        step(ctx, engine, T0 + dt, pending(), sessions=RESUMED)
        assert state_of(ctx, ID)[2] == "session_ended" and open_items(ctx.db) == [], dt
    step(ctx, engine, T0 + 3 * AFTER, pending(Asked("toolu_r", None, (DAYS,))), sessions=RESUMED)
    assert state_of(ctx, native_id(SID, "toolu_r")) == ("open", "blocking", None)


def test_while_a_card_that_a_tap_answers_stands_the_call_has_no_item_and_takes_one_when_the_card_goes(tmp_path):
    ctx, engine = engine_of(tmp_path)
    rowed(ctx)                                                       # the router is approved: a tap answers the card
    step(ctx, engine, T0, kept())                                    # and none answers the call's own item
    step(ctx, engine, T0 + 5, kept())
    assert state_of(ctx, ID) is None and [item["id"] for item in open_items(ctx.db)] == ["qna:00000000aaaa"]
    close_card(ctx, T0 + 7)
    step(ctx, engine, T0 + 10, kept(), read_at=T0 + 6)               # read before the card was seen gone
    assert state_of(ctx, ID) is None
    step(ctx, engine, T0 + 20, kept(), read_at=T0 + 12)
    assert state_of(ctx, ID) == ("open", "blocking", None)


def test_a_card_that_was_shown_first_and_that_a_tap_answers_keeps_the_row_from_a_call_that_one_answers_too(tmp_path):
    # Until 2026-12-01 the call's item took the row from any card. A row that is shown is not replaced by another
    # that does no more (J91): the card stays, and the call has no item beside it.
    ctx, engine = engine_of(tmp_path)
    rowed(ctx)
    step(ctx, engine, T0, pending())
    assert state_of(ctx, ID) is None
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)


def test_a_card_that_cannot_be_answered_gives_way_to_the_calls_item_which_says_the_whole_question(tmp_path):
    # As on the live fleet of 2026-11-30: the director's router is not approved, so its card of a Claude session's
    # dialog can be answered no more than the call's own item, which says the whole question and says why.
    ctx, engine = engine_of(tmp_path)
    made = card(ctx)
    put_item(ctx.db, {**made, "marks": {**made["marks"], "needs_pane": NEEDS_PANE_FOR_NOW}}, T0, ctx.tag_key)
    step(ctx, engine, T0, pending())
    assert state_of(ctx, ID) == ("open", "blocking", None)
    assert state_of(ctx, "qna:00000000aaaa") == ("resolved_elsewhere", None, "superseded")
    assert [item["id"] for item in open_items(ctx.db)] == [ID]
    step(ctx, engine, T0 + 5, pending())
    assert state_of(ctx, ID) == ("open", "blocking", None) and state_of(ctx, "qna:00000000aaaa")[2] == "superseded"


def test_a_card_that_arrives_after_the_calls_item_takes_its_place_and_gives_it_back_when_it_goes(tmp_path):
    ctx, engine = engine_of(tmp_path)
    step(ctx, engine, T0, kept())
    assert state_of(ctx, ID) == ("open", "blocking", None)
    rowed(ctx)
    step(ctx, engine, T0 + 5, kept())
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "superseded")
    assert [item["id"] for item in open_items(ctx.db)] == ["qna:00000000aaaa"]
    close_card(ctx, T0 + 12)
    step(ctx, engine, T0 + 15, kept(), read_at=T0 + 11)
    assert state_of(ctx, ID)[2] == "superseded"
    step(ctx, engine, T0 + 20, kept())
    assert state_of(ctx, ID) == ("open", "blocking", None)
    assert get_item(ctx.db, ID)["context"] == "Days\n\n" + MULTIPLE


def test_the_sessions_discussion_chat_is_out_of_the_stream_while_the_question_stands(tmp_path):
    ctx, engine = engine_of(tmp_path)
    step(ctx, engine, T0, pending())
    talk(ctx, engine, T0 + 5, pending())
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "superseded") and chat_events(ctx) == []
    talk(ctx, engine, T0 + 10, NONE)                                 # answered in the pane
    assert state_of(ctx, ID)[2] == "answered_in_pane"
    talk(ctx, engine, T0 + 15, NONE)
    assert chat_events(ctx) == []
    talk(ctx, engine, T0 + 10 + QUESTION_QUIET_S, NONE)
    assert state_of(ctx, CHAT) == ("open", "rest", None) and chat_events(ctx) == ["open"]


def test_the_rules_of_currency_take_it_for_a_question_and_never_judge_what_it_asks(tmp_path):
    ctx, engine = engine_of(tmp_path)
    empty = Asked("toolu_e", None, ())
    step(ctx, engine, T0, pending(empty))
    item = get_item(ctx.db, native_id(SID, "toolu_e"))
    assert judged_for_asking(item) is False and asks(ctx, item) is True
    for dt in (60, 3600, 2 * 86400):
        step(ctx, engine, T0 + dt, pending(empty))
    assert state_of(ctx, native_id(SID, "toolu_e")) == ("open", "blocking", None)


def test_a_pi_sessions_call_and_a_claude_sessions_are_each_shaped_as_their_own(tmp_path):
    other = "2b3c4d5e-1794000700"
    ctx, engine = engine_of(tmp_path)
    ctx.clock.t = T0
    ctx.pinative.now = {SID: (pending(), T0), other: (Reading("pending", PI_ASKED), T0)}
    engine.sources = listing(T0, sessions={SID: CLAUDE, other: dataclasses.replace(PI, id=other)})
    run(engine.tick())
    assert get_item(ctx.db, ID)["context"] == "Store"
    assert get_item(ctx.db, native_id(other, "call_1"))["context"] == "Two would do."


def test_a_question_whose_options_have_previews_takes_no_typed_answer_since_its_dialog_has_no_such_row():
    previewed = dataclasses.replace(STORE, previews=("+--+", None))
    item = shaped(asked=Asked("toolu_q", None, (previewed,)))
    assert item["marks"]["needs_pane"] is None and all(option["enabled"] for option in item["options"])
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}


# A question read from the terminal's screen (C8.20): a Code Mode session's, whose transcript holds no call.

def test_an_item_read_from_the_screen_says_so_on_its_face_and_takes_no_typed_answer():
    from agent_inbox.shape.claudeask import READ_FROM_SCREEN
    seen = Asked("toolu_r#1", T0 - 30, (STORE,), screen=True)
    item = shaped(asked=seen)
    assert item["id"] == native_id(SID, "toolu_r#1") and item["native"]["tool_use_id"] == "toolu_r#1"
    assert item["ask"] == "Which store?" and item["marks"]["needs_pane"] is None
    assert [(one["label"], one["enabled"]) for one in item["options"]] == [("SQLite", True), ("Postgres", True)]
    assert READ_FROM_SCREEN == "Read from the terminal's screen"
    assert item["context"] == f"*{READ_FROM_SCREEN}*\n\nStore" and item["context_format"] == "markdown"
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}
    assert is_native(item) and shaped()["context"] == "Store"        # a call read from the transcript has no mark
    # what the inbox does not answer when it is read from a screen is not shown from a screen at all
    for questions in ((DAYS,), (STORE, STORE)):
        assert answerable(CLAUDE, Asked("toolu_r#1", None, questions, screen=True)) is not None
