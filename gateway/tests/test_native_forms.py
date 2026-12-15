"""A session's own call of several questions as one item, answered a question at a time (the contracts' C8.18):
where its dialog stands, kept by the gateway (`formsteps`), and the item's shape at each step, C1.2's Form, for a
Claude session's `AskUserQuestion` call and for a Pi session's batch."""
import dataclasses

import pytest

from agent_inbox import formsteps
from agent_inbox.formsteps import FORMS, FORMS_MOST, Progress, fit, read_forms, write_form
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.claudenative import Question
from agent_inbox.readers.pinative import Reading
from agent_inbox.shape import claudeask, piask
from agent_inbox.shape.claudeask import shape_claude_ask
from agent_inbox.shape.piask import shape_pi_ask
from agent_inbox.store import get_item, meta_get, meta_set, txn
from agent_inbox.vocab import (ANSWER_IN_PANE, NO_TERMINAL, REVIEW_ASK, SEVERAL_QUESTIONS, SUBMIT_ANSWERS,
                               TYPED_ANSWER)
from tests.helpers import make_ctx, stands
from tests.test_claudeasks import CLAUDE
from tests.test_piasks import PI, SID, T0, engine_of, tick

COLOUR = Question("Which colour?", "Colour", (("Red", "Warm."), ("Green", None), ("Blue", "Cool.")), False)
SIZE = Question("Which size?", "Size", (("Small", None), ("Large", "The full size.")), False,
                previews=("+--+\n|  |\n+--+", None))
ASKED = claudenative.Asked("toolu_q", T0 - 30, (COLOUR, SIZE))
BATCH = pinative.Asked("call_1", T0 - 30, "Before the release:", "Two things.", (),
                       (("Which colour?", "It shows in the header.", (("Red", "Warm."), ("Green", None),
                                                                     ("Blue", "Cool."))),
                        ("Which size?", None, (("Small", None), ("Large", "The full size.")))),
                       batch_multiple=(False, False))
ID = piask.native_id(SID, "toolu_q")


def claude(progress=None, asked=ASKED, session=CLAUDE):
    return shape_claude_ask(session, asked, positron_hosts=(), first_seen=T0, progress=progress)


def pi(progress=None, asked=BATCH, session=PI):
    return shape_pi_ask(session, asked, positron_hosts=(), first_seen=T0, progress=progress)


def options(item):
    return [(one["key"], one["label"], one["description"], one["enabled"]) for one in item["options"]]


# Where the dialog stands.

def test_the_progress_of_a_form_is_kept_in_the_store_by_its_item(tmp_path):
    ctx = make_ctx(tmp_path)
    assert read_forms(ctx.db) == {}
    with txn(ctx.db):
        write_form(ctx.db, "page:a", Progress(2, ("Green", None)))
        write_form(ctx.db, "page:b", Progress(3, (None, "Small")))
    assert read_forms(ctx.db) == {"page:a": Progress(2, ("Green", None)), "page:b": Progress(3, (None, "Small"))}
    with txn(ctx.db):
        write_form(ctx.db, "page:a", Progress(3, ("Green", "Large")))  # written again, it is the newest
    assert list(read_forms(ctx.db)) == ["page:b", "page:a"]
    assert read_forms(ctx.db)["page:a"] == Progress(3, ("Green", "Large"))


def test_no_more_forms_are_kept_than_the_bound_and_a_value_out_of_its_form_is_none(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        for number in range(FORMS_MOST + 3):
            write_form(ctx.db, f"page:{number}", Progress(1, (None, None)))
    kept = read_forms(ctx.db)
    assert len(kept) == FORMS_MOST and "page:2" not in kept and f"page:{FORMS_MOST + 2}" in kept
    for value in ("{not json", "[]", '{"page:a": 7}', '{"page:a": {"step": "1", "answers": []}}',
                  '{"page:a": {"step": 1, "answers": [3]}}', '{"page:a": {"step": true, "answers": [null]}}'):
        with txn(ctx.db):
            meta_set(ctx.db, FORMS, value)
        assert read_forms(ctx.db) == {}
    assert meta_get(ctx.db, FORMS) is not None


def test_progress_that_does_not_fit_the_calls_questions_starts_again():
    assert fit(None, 2) == Progress(1, (None, None))
    assert fit(Progress(3, ("Green", "Small")), 2) == Progress(3, ("Green", "Small"))
    assert fit(Progress(4, ("Green", "Small")), 2) == fit(Progress(0, (None, None)), 2) == Progress(1, (None, None))
    assert fit(Progress(1, (None,)), 2) == Progress(1, (None, None))  # another call's count of questions


# A Claude session's call (C8.14).

def test_a_claude_call_of_several_questions_is_a_form_whose_first_step_is_its_first_question():
    item = claude()
    assert item["id"] == ID and (item["kind"], item["source"]) == ("poll", "menu")
    assert stands(item["form"]) == {"step": 1, "steps": 3, "review": False}
    assert item["native"]["question_index"] == 0 and item["native"]["tool_use_id"] == "toolu_q"
    assert item["ask"] == "Which colour?" and item["marks"]["needs_pane"] is None
    assert options(item) == [("1", "Red", "Warm.", True), ("2", "Green", None, True), ("3", "Blue", "Cool.", True)]
    assert item["context_format"] == "markdown" and item["context"] == (
        "Colour\n\n**All 2 questions**\n\n1. Which colour? *this question*\n2. Which size?")
    # Its Reply: his own words to this question, typed into its tab's own row (C8.19; `test_form_typed`).
    assert item["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}


def test_its_next_step_shows_the_next_question_with_its_previews_and_the_answers_so_far():
    item = claude(Progress(2, ("Green", None)))
    assert stands(item["form"]) == {"step": 2, "steps": 3, "review": False} and item["native"]["question_index"] == 1
    assert item["ask"] == "Which size?"
    assert options(item) == [("1", "Small", None, True), ("2", "Large", "The full size.", True)]
    assert item["context"] == (
        "Size\n\nPreviews\n\n**1. Small**\n\n```text\n+--+\n|  |\n+--+\n```\n\n"
        "**All 2 questions**\n\n1. Which colour? **Green**\n2. Which size? *this question*")
    # a question answered at the terminal, whose answer the gateway never saw
    assert claude(Progress(2, (None, None)))["context"].endswith(
        "1. Which colour? *answered at the terminal*\n2. Which size? *this question*")


def test_its_last_step_is_the_review_with_one_option_that_submits():
    item = claude(Progress(3, ("Green", "Large")))
    assert item["form"] == {"step": 3, "steps": 3, "review": True, "questions": None}
    assert item["native"]["question_index"] == 2
    assert item["ask"] == REVIEW_ASK == "Submit these answers?"
    assert options(item) == [("1", SUBMIT_ANSWERS, None, True)] and SUBMIT_ANSWERS == "Submit answers"
    assert item["context"] == "**All 2 questions**\n\n1. Which colour? **Green**\n2. Which size? **Large**"
    assert item["marks"]["needs_pane"] is None


def test_the_step_of_another_count_of_questions_starts_at_the_first():
    assert stands(claude(Progress(4, ("a", "b", "c")))["form"]) == {"step": 1, "steps": 3, "review": False}


@pytest.mark.parametrize("questions,why", [
    ((COLOUR, SIZE), None),
    ((COLOUR, dataclasses.replace(SIZE, multiple=True)), SEVERAL_QUESTIONS),
    ((COLOUR, dataclasses.replace(SIZE, header=None)), SEVERAL_QUESTIONS),
    ((COLOUR, dataclasses.replace(SIZE, options=SIZE.options[:1], previews=())), SEVERAL_QUESTIONS),
    ((COLOUR, dataclasses.replace(SIZE, unlisted=True)), SEVERAL_QUESTIONS),
    ((COLOUR, dataclasses.replace(COLOUR, header="Again")), SEVERAL_QUESTIONS),  # which of the two a screen shows
    ((COLOUR, SIZE, COLOUR, SIZE, COLOUR), SEVERAL_QUESTIONS),
])
def test_a_claude_call_of_several_is_answered_only_where_each_question_is_one_that_one_choice_answers(
        questions, why):
    asked = claudenative.Asked("toolu_q", None, questions)
    assert claudeask.answerable(CLAUDE, asked) == why
    item = claude(asked=asked)
    assert item["marks"]["needs_pane"] == why
    if why is not None:                                              # as before: one item, nothing to tap
        assert item["form"] is None and item["options"] == [] and item["ask"] == "Which colour?"


def test_a_form_of_a_session_with_no_terminal_is_shown_as_a_form_and_disabled():
    item = claude(session=dataclasses.replace(CLAUDE, tmux_session=None))
    assert item["marks"]["needs_pane"] == NO_TERMINAL
    assert stands(item["form"]) == {"step": 1, "steps": 3, "review": False}
    assert [one["enabled"] for one in item["options"]] == [False, False, False]


# A Pi session's batch (C8.13).

def test_a_pi_batch_is_a_form_whose_steps_are_its_questions_each_with_its_own_context():
    item = pi()
    assert stands(item["form"]) == {"step": 1, "steps": 3, "review": False} and item["native"]["question_index"] == 0
    assert item["ask"] == "Which colour?" and item["marks"]["needs_pane"] is None
    assert options(item) == [("1", "Red", "Warm.", True), ("2", "Green", None, True), ("3", "Blue", "Cool.", True)]
    assert item["context"] == (
        "Before the release:\n\nTwo things.\n\nIt shows in the header.\n\n"
        "**All 2 questions**\n\n1. Which colour? *this question*\n2. Which size?")
    second = pi(Progress(2, ("Green", None)))
    assert second["ask"] == "Which size?" and second["form"]["step"] == 2
    assert second["context"] == (
        "Before the release:\n\nTwo things.\n\n**All 2 questions**\n\n1. Which colour? **Green**\n"
        "2. Which size? *this question*")
    review = pi(Progress(3, ("Green", "Small")))
    assert review["form"] == {"step": 3, "steps": 3, "review": True, "questions": None} and review["ask"] == REVIEW_ASK
    assert options(review) == [("1", SUBMIT_ANSWERS, None, True)]


def batch(*entries, multiple=None, **more):
    return dataclasses.replace(BATCH, batch=entries,
                               batch_multiple=tuple(multiple or (False,) * len(entries)), **more)


@pytest.mark.parametrize("asked,why", [
    (BATCH, None),
    (batch(*BATCH.batch, multiple=(False, True)), SEVERAL_QUESTIONS),
    (batch(BATCH.batch[0], ("Ship today?", None, ())), SEVERAL_QUESTIONS),     # a typed answer's page
    (batch(BATCH.batch[0], ("Ship today?", None, (("Yes", None),))), SEVERAL_QUESTIONS),
    (batch(BATCH.batch[0], BATCH.batch[0]), SEVERAL_QUESTIONS),
    (batch(BATCH.batch[0]), SEVERAL_QUESTIONS),
    (dataclasses.replace(BATCH, overlay=True), SEVERAL_QUESTIONS),
    (dataclasses.replace(BATCH, batch_multiple=()), SEVERAL_QUESTIONS),          # no word on its choices
])
def test_a_pi_batch_is_answered_only_where_each_question_is_one_that_one_choice_answers(asked, why):
    assert piask.answerable(PI, asked) == why
    item = pi(asked=asked)
    assert item["marks"]["needs_pane"] == why
    if why is not None:
        assert item["form"] is None and item["options"] == []
    assert piask.answerable(dataclasses.replace(PI, tmux_session="-bad"), BATCH) == NO_TERMINAL


# The engine: the item is at the step that the store keeps.

def test_the_engine_registers_the_form_at_the_step_that_the_store_keeps(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, Reading("pending", BATCH))
    item_id = piask.native_id(SID, "call_1")
    item = get_item(ctx.db, item_id)
    assert (item["state"], item["stream"]) == ("open", "blocking")
    assert stands(item["form"]) == {"step": 1, "steps": 3, "review": False} and item["ask"] == "Which colour?"
    with txn(ctx.db):
        write_form(ctx.db, item_id, Progress(2, ("Green", None)))
    tick(ctx, engine, T0 + 5, Reading("pending", BATCH))
    item = get_item(ctx.db, item_id)
    assert item["form"]["step"] == 2 and item["ask"] == "Which size?" and item["state"] == "open"
    assert [one["label"] for one in item["options"]] == ["Small", "Large"]
    assert formsteps.FORMS == "native_forms" and ANSWER_IN_PANE  # the store's key
