"""A form that says all its questions at once, so that it can be answered whole (the contracts' C8.30, C1.2's
Form, C1.6): `form.questions` of the item of a Claude session's `AskUserQuestion` call and of a Pi session's batch,
field by field, at the first step and at a later one; the forms that say none; where a Positron session's
questions are withheld, and which reads serve them; the form's digest; and the vectors that the gateway and the
page both hold to, `fixtures/form_whole.json`, which is made here from what the gateway serves (`vectors`,
`dumped`), so that the file cannot drift from the code.

Every word of every question here is made up: no session's record was read."""
import copy
import dataclasses
import json
import re
from pathlib import Path

import pytest

from agent_inbox import ids
from agent_inbox.api.app import build_app
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.formsteps import Progress, write_form
from agent_inbox.model import contextless, form_digest, form_doc, option, snapshot, withhold
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.claudenative import Question, joined
from agent_inbox.readers.pinative import Reading
from agent_inbox.route import Routes, routed
from agent_inbox.shape.cards import join_claude, shape_card
from agent_inbox.shape.claudeask import shape_claude_ask
from agent_inbox.shape.piask import ALL_QUESTIONS, native_id, shape_pi_ask
from agent_inbox.store import get_item, txn
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL
from tests.helpers import (BUNDLE_ID, client_for, contract_blocks, contract_section, enrol, make_ctx, run, signed,
                           stands)
from tests.test_cards import R1R2, SESSION, TRANSCRIPT, row
from tests.test_form_answer import ID as STEPPED_ID
from tests.test_form_answer import made, tap
from tests.test_native_forms import claude as stepped_claude
from tests.test_piasks import BASE, T0, Readings, listing
from tests.test_route import ctx_of

FIX = Path(__file__).parent / "fixtures"
VECTORS = FIX / "form_whole.json"

# A Claude session's call of three questions: one of one option, one of several, and one whose tenth option the
# dialog takes no digit for, so that it is listed and disabled.
PAINT = Question("Which paint for the garden shed?", "Paint",
                 (("Moss green", "Hides the lichen."), ("Barn red", None), ("Slate grey", "Shows the dust.")), False)
TOOLS = Question("Which tools go in the crate?", "Tools",
                 (("Hammer", None), ("Spirit level", "The short one."), ("Tape measure", None)), True)
SHELF = Question("Which shelf takes the jars?", "Shelf",
                 tuple((f"Shelf {number}", "Above the window." if number == 10 else None)
                       for number in range(1, 11)), False)
ASKED = claudenative.Asked("toolu_shed", T0 - 30, (PAINT, TOOLS, SHELF))
# A Pi session's batch of two: the second takes his own words, and its words make it protected.
BATCH = pinative.Asked("call_picnic", T0 - 20, "Before the picnic:", "Two small things.", (),
                       (("Which basket for the picnic?", "It rides on the bicycle.",
                         (("Wicker", None), ("Canvas", "Folds flat."))),
                        ("Shall I drop the old list of guests?", None,
                         (("Keep it", "For next year."), ("Drop it", None)))),
                       batch_multiple=(False, False), batch_freeform=(False, True))
GARDEN = dataclasses.replace(BASE, id="6c7d8e9f-1794000700", tool="claude", title="shed-notes", group="Personal",
                             status="waiting")
BENCH = dataclasses.replace(GARDEN, id="7d8e9f6c-1794000800", title="bench-plans", group="Positron/sheds")
PICNIC = dataclasses.replace(BASE, id="8e9f6c7d-1794000900", tool="pi", title="picnic-list", group="Personal",
                             status="waiting")
CLAUDE_ID, POSITRON_ID = native_id(GARDEN.id, "toolu_shed"), native_id(BENCH.id, "toolu_shed")
PI_ID = native_id(PICNIC.id, "call_picnic")
QUESTION_KEYS = ["ask", "context", "options", "select", "typed", "risk", "done", "answered"]
LISTED = ALL_QUESTIONS.partition("{")[0]  # how the list of answers so far begins, in an item's own context
SYNC = "after=0&limit=500&audit_after=0&build=" + BUNDLE_ID  # C2.4's query: the log from its start


def claude(progress=None, asked=ASKED, session=GARDEN):
    return shape_claude_ask(session, asked, positron_hosts=(), first_seen=T0, progress=progress)


def pi(progress=None, asked=BATCH, session=PICNIC):
    return shape_pi_ask(session, asked, positron_hosts=(), first_seen=T0, progress=progress)


def row_of(key, label, description=None, reason=None):
    """An option as an item serves it: enabled, or disabled with `reason`."""
    return option(key, label, description, enabled=reason is None, disabled_reason=reason)


def progress_of(form):
    return [(question["done"], question["answered"]) for question in form["questions"]]


def unanswered(form):
    """The questions of `form` without what moves with its step: `done` and `answered`."""
    return [{key: value for key, value in question.items() if key not in ("done", "answered")}
            for question in form["questions"]]


# A Claude session's call (C8.14), field by field.

def test_a_claude_form_says_every_question_of_its_call_at_its_first_step():
    item = claude()
    assert list(item["form"]) == ["step", "steps", "review", "questions"]
    assert stands(item["form"]) == {"step": 1, "steps": 4, "review": False}
    questions = item["form"]["questions"]
    assert all(list(question) == QUESTION_KEYS for question in questions)
    assert questions == [
        {"ask": "Which paint for the garden shed?", "context": "Paint",
         "options": [row_of("1", "Moss green", "Hides the lichen."), row_of("2", "Barn red"),
                     row_of("3", "Slate grey", "Shows the dust.")],
         "select": None, "typed": True, "risk": "routine", "done": False, "answered": None},
        {"ask": "Which tools go in the crate?", "context": "Tools",
         "options": [row_of("1", "Hammer"), row_of("2", "Spirit level", "The short one."),
                     row_of("3", "Tape measure")],
         "select": "many", "typed": False, "risk": "routine", "done": False, "answered": None},  # boxes: no words
        {"ask": "Which shelf takes the jars?", "context": "Shelf",
         "options": [*(row_of(str(number), f"Shelf {number}") for number in range(1, 10)),
                     row_of("10", "Shelf 10", "Above the window.", ANSWER_IN_PANE)],  # no digit reaches the tenth
         "select": None, "typed": True, "risk": "routine", "done": False, "answered": None}]
    # All else of the item is its first step's, as it was: an older page sees no other item.
    assert (item["ask"], item["options"], item["select"]) == (PAINT.question, questions[0]["options"], None)
    assert item["native"]["question_index"] == 0
    assert item["context"] == "Paint\n\n**All 3 questions**\n\n1. Which paint for the garden shed? *this question*\n" \
                              "2. Which tools go in the crate?\n3. Which shelf takes the jars?"


@pytest.mark.parametrize("step", [1, 2, 3])
def test_each_question_is_what_the_item_is_at_that_questions_own_step(step):
    """`ask`, `options`, `select`, `typed` and `risk` of a question are the item's own at that step; its context
    is the item's without the list of the answers so far."""
    whole = claude()["form"]["questions"]
    at = claude(Progress(step, (None, None, None)))
    question = whole[step - 1]
    assert (question["ask"], question["options"], question["select"]) == (at["ask"], at["options"], at["select"])
    assert question["risk"] == at["risk"]["level"]
    assert question["typed"] is (at["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None})
    assert LISTED in at["context"] and at["context"].startswith(question["context"] + "\n\n" + LISTED)
    assert LISTED not in question["context"]


def test_a_questions_context_holds_its_options_previews_and_such_a_question_takes_no_words():
    size = stepped_claude()["form"]["questions"][1]                  # `test_native_forms`'s call: Size has a preview
    assert size["context"] == "Size\n\nPreviews\n\n**1. Small**\n\n```text\n+--+\n|  |\n+--+\n```"
    assert size["typed"] is False and size["select"] is None


def test_a_later_step_says_which_questions_are_done_and_the_answer_kept_for_each():
    first = claude()["form"]
    boxes = joined(["Hammer", "Tape measure"])                      # as the dialog's review joins the labels
    assert boxes == "Hammer, Tape measure"
    later = claude(Progress(3, ("Barn red", boxes, None)))
    assert stands(later["form"]) == {"step": 3, "steps": 4, "review": False} and later["ask"] == SHELF.question
    assert progress_of(later["form"]) == [(True, "Barn red"), (True, boxes), (False, None)]  # an option; boxes
    assert unanswered(later["form"]) == unanswered(first)           # nothing else of a question moves with the step
    # his own words, typed into the question's row
    words = claude(Progress(2, ("The green tin from the loft", None, None), (True, False, False)))
    assert progress_of(words["form"]) == [(True, "The green tin from the loft"), (False, None), (False, None)]
    # an answer that was not kept: chosen at the terminal, where the gateway never saw it
    unseen = claude(Progress(3, (None, boxes, None)))
    assert progress_of(unseen["form"]) == [(True, None), (True, boxes), (False, None)]
    # an answer kept for a question that is not before the step, a dialog that went back: not said
    back = claude(Progress(1, (None, boxes, None)))
    assert progress_of(back["form"]) == [(False, None)] * 3
    assert progress_of(first) == [(False, None)] * 3


# A Pi session's batch (C8.13), field by field.

def test_a_pi_batch_says_every_question_with_the_calls_heading_over_its_own_context():
    item = pi()
    assert stands(item["form"]) == {"step": 1, "steps": 3, "review": False}
    questions = item["form"]["questions"]
    assert all(list(question) == QUESTION_KEYS for question in questions)
    assert questions == [
        {"ask": "Which basket for the picnic?",
         "context": "Before the picnic:\n\nTwo small things.\n\nIt rides on the bicycle.",
         "options": [row_of("1", "Wicker"), row_of("2", "Canvas", "Folds flat.")],
         "select": None, "typed": False, "risk": "routine", "done": False, "answered": None},
        {"ask": "Shall I drop the old list of guests?", "context": "Before the picnic:\n\nTwo small things.",
         "options": [row_of("1", "Keep it", "For next year."), row_of("2", "Drop it")],
         "select": None, "typed": True, "risk": "protected", "done": False, "answered": None}]
    # The item's own risk is its step's alone: routine at the first question, protected at the second.
    assert item["risk"]["level"] == "routine"
    second = pi(Progress(2, ("Wicker", None)))
    assert second["risk"] == {"level": "protected", "rule": "vocab:drop", "context_word": None}
    assert (second["ask"], second["options"]) == (questions[1]["ask"], questions[1]["options"])
    assert second["escapes"]["reply"]["enabled"] is True and LISTED not in questions[1]["context"]


def test_a_pi_batchs_later_step_says_the_first_question_done_with_its_answer():
    second = pi(Progress(2, ("Wicker", None)))
    assert stands(second["form"]) == {"step": 2, "steps": 3, "review": False}
    assert progress_of(second["form"]) == [(True, "Wicker"), (False, None)]
    assert unanswered(second["form"]) == unanswered(pi()["form"])
    assert progress_of(pi(Progress(2, (None, None)))["form"]) == [(True, None), (False, None)]
    words = pi(Progress(2, ("The one with the lid", None), (True, False)))
    assert progress_of(words["form"]) == [(True, "The one with the lid"), (False, None)]


def test_a_batch_whose_call_says_nothing_of_typed_answers_takes_no_words_at_any_question():
    silent = pi(asked=dataclasses.replace(BATCH, batch_freeform=()))
    assert [question["typed"] for question in silent["form"]["questions"]] == [False, False]
    assert silent["escapes"]["reply"]["enabled"] is False


# The forms that say no questions.

def test_a_form_at_its_review_says_no_questions():
    for review in (claude(Progress(4, ("Barn red", "Hammer", "Shelf 2"))), pi(Progress(3, ("Wicker", "Keep it")))):
        steps = review["form"]["steps"]
        assert review["form"] == {"step": steps, "steps": steps, "review": True, "questions": None}
        assert [one["label"] for one in review["options"]] == ["Submit answers"]


def test_a_call_that_is_no_form_has_no_form_to_say_questions():
    one = claude(asked=claudenative.Asked("toolu_shed", T0 - 30, (PAINT,)))
    assert one["form"] is None and one["ask"] == PAINT.question
    # five questions: more than a Claude call's dialog takes, so one item that the terminal answers
    five = claude(asked=claudenative.Asked("toolu_shed", T0 - 30, (PAINT, TOOLS, SHELF, PAINT, TOOLS)))
    assert five["form"] is None and five["options"] == []
    several = pi(asked=dataclasses.replace(BATCH, batch_multiple=(False, True)))
    assert several["form"] is None and several["options"] == []


def test_a_router_cards_form_says_no_questions_at_a_step_or_at_its_review():
    two = copy.deepcopy(TRANSCRIPT)
    two["pending_questions"][0]["questions"].append(
        {"question": "Which crate?", "header": "Crate", "multiSelect": False,
         "options": [{"label": "Oak", "description": ""}, {"label": "Pine", "description": ""}]})
    step = shape_card(row(), join=join_claude(row().snapshot, two), session=SESSION, positron_hosts=(), caps=R1R2)
    assert step["form"] == {"step": 1, "steps": 3, "review": False, "questions": None}
    review = row(id="3c4d5e6f7a8b", snapshot={
        "body": "", "question": "Ready to submit your answers?", "options": {"1": "Submit answers", "2": "Cancel"},
        "selected": 1, "confirmation": True, "fingerprint": "d" * 64})
    last = shape_card(review, join=join_claude(review.snapshot, two, review=True), session=SESSION,
                      positron_hosts=(), caps=R1R2, first_id="2b3b5c56de32", first_created=1794089290.0)
    assert last["form"] == {"step": 3, "steps": 3, "review": True, "questions": None}
    for item in (step, last):
        with pytest.raises(ValueError):
            form_doc(item)


# What does not answer it leaves its questions said.

def test_a_form_of_a_session_with_no_terminal_says_its_questions_each_option_disabled_as_its_step_has_them():
    item = claude(session=dataclasses.replace(GARDEN, tmux_session=None))
    assert item["marks"]["needs_pane"] == NO_TERMINAL
    questions = item["form"]["questions"]
    assert [question["ask"] for question in questions] == [PAINT.question, TOOLS.question, SHELF.question]
    assert all(one == {**one, "enabled": False, "disabled_reason": NO_TERMINAL}
               for question in questions for one in question["options"])
    assert [question["typed"] for question in questions] == [False, False, False]
    assert questions[0]["options"] == item["options"] and item["escapes"]["reply"]["enabled"] is False


def test_a_closed_route_disables_the_items_own_options_and_never_its_questions():
    item = {**claude(), "stream": "blocking"}
    closed = Routes(off=True, router=True, conductor=True)
    shown = routed(closed, ctx_of(), item, T0)
    line = "Answers are switched off on hera. Answer at the terminal: shed-notes on hera"
    assert shown["marks"]["needs_pane"] == line
    assert [(one["enabled"], one["disabled_reason"]) for one in shown["options"]] == [(False, line)] * 3
    assert shown["escapes"]["reply"] == {"enabled": False, "via": "native-text", "reason": line}
    assert shown["form"] == item["form"]                             # every question as its shaper made it
    assert [one["enabled"] for one in shown["form"]["questions"][0]["options"]] == [True, True, True]
    assert shown["form"]["questions"][0]["typed"] is True
    assert routed(Routes(router=True, conductor=True), ctx_of(), shown, T0) == item   # and open again, as it was


# Withholding (C1.6), and the context that only the whole read serves.

def test_withhold_takes_a_forms_questions_and_leaves_where_it_stands():
    item = claude(Progress(2, ("Barn red", None, None)), session=BENCH)
    original = copy.deepcopy(item)
    assert item["positron"] is True and len(item["form"]["questions"]) == 3
    withheld = withhold(item)
    assert item == original                                          # a copy: the stored item keeps its questions
    assert withheld["form"] == {"step": 2, "steps": 4, "review": False, "questions": None}
    assert withheld["withheld"] is True and withhold(withheld) == withheld
    assert not any(word in json.dumps(withheld) for word in ("paint", "Barn red", "Hammer", "Shelf", "Tools"))
    with pytest.raises(ValueError):
        form_doc(withheld)
    # A form that says none is left as it is, a stored one of before the key among them: nothing is added.
    for form in ({"step": 3, "steps": 3, "review": True, "questions": None}, {"step": 1, "steps": 3, "review": False}):
        assert withhold({**item, "form": form})["form"] == form


def test_only_the_whole_item_holds_a_questions_context():
    item = claude()
    original = copy.deepcopy(item)
    bare = contextless(item)
    assert item == original and bare["context"] is None
    assert [question["context"] for question in bare["form"]["questions"]] == [None, None, None]
    expected = copy.deepcopy(original)
    expected["context"] = None
    for question in expected["form"]["questions"]:
        question["context"] = None
    assert bare == expected                                          # the contexts, and nothing else
    assert snapshot(item) == bare and snapshot(item)["withheld"] is False
    assert form_digest(bare) == form_digest(item)                    # the digest does not cover a context
    work = claude(session=BENCH)
    assert snapshot(work)["form"] == {"step": 1, "steps": 4, "review": False, "questions": None}
    assert contextless(work)["form"]["questions"][0]["ask"] == PAINT.question   # the words stay: it withholds none
    for other in (claude(Progress(4, (None, None, None))),
                  claude(asked=claudenative.Asked("toolu_shed", None, (PAINT,)))):
        assert contextless(other) == {**other, "context": None}      # a review, and an item that is no form


# The form's digest (C8.30).

def test_the_forms_digest_is_over_every_questions_ask_its_options_keys_and_labels_its_select_and_its_typed():
    item = {**claude(), "withheld": False}
    assert form_doc(item) == {"v": 1, "id": CLAUDE_ID, "questions": [
        {"ask": "Which paint for the garden shed?",
         "options": [{"key": "1", "label": "Moss green"}, {"key": "2", "label": "Barn red"},
                     {"key": "3", "label": "Slate grey"}], "select": None, "typed": True},
        {"ask": "Which tools go in the crate?",
         "options": [{"key": "1", "label": "Hammer"}, {"key": "2", "label": "Spirit level"},
                     {"key": "3", "label": "Tape measure"}], "select": "many", "typed": False},
        {"ask": "Which shelf takes the jars?",
         "options": [{"key": str(number), "label": f"Shelf {number}"} for number in range(1, 11)],  # the disabled too
         "select": None, "typed": True}]}
    assert form_digest(item) == sha256_hex(canonical_json(form_doc(item)))
    assert re.fullmatch(r"[0-9a-f]{64}", form_digest(item))
    # It is the same at every step: what is done and what was answered are no part of what he chooses by.
    assert form_digest(claude(Progress(3, ("Barn red", "Hammer", None)))) == form_digest(item)


def changed(item, change):
    other = copy.deepcopy(item)
    change(other)
    return form_digest(other)


def test_the_digest_changes_with_what_it_covers_and_with_nothing_else():
    item = claude()
    digest = form_digest(item)

    def questions(one):
        return one["form"]["questions"]
    covered = {
        "the item's id": lambda one: one.update(id="page:" + "0" * 32),
        "a question's words": lambda one: questions(one)[1].update(ask="Which tools go in the box?"),
        "an option's label": lambda one: questions(one)[0]["options"][1].update(label="Barn Red"),
        "an option's key": lambda one: questions(one)[0]["options"][1].update(key="4"),
        "a disabled option's label": lambda one: questions(one)[2]["options"][9].update(label="Shelf ten"),
        "the options' order": lambda one: questions(one)[0]["options"].reverse(),
        "an option less": lambda one: questions(one)[2]["options"].pop(),
        "one option or several": lambda one: questions(one)[1].update(select=None),
        "whether it takes his words": lambda one: questions(one)[0].update(typed=False),
        "the questions' order": lambda one: questions(one).reverse(),
        "a question less": lambda one: questions(one).pop(),
    }
    for what, change in covered.items():
        assert changed(item, change) != digest, what
    left_out = {
        "a description": lambda one: questions(one)[0]["options"][0].update(description="Other words."),
        "an option disabled": lambda one: questions(one)[0]["options"][0].update(enabled=False, disabled_reason="x"),
        "a recommendation": lambda one: questions(one)[0]["options"][0].update(recommended=True),
        "a context": lambda one: questions(one)[0].update(context=None),
        "a level of risk": lambda one: questions(one)[0].update(risk="protected"),
        "what is done": lambda one: questions(one)[0].update(done=True, answered="Barn red"),
        "where the form stands": lambda one: one["form"].update(step=2),
        "the item's own ask": lambda one: one.update(ask="Another", options=[], context=None),
    }
    for what, change in left_out.items():
        assert changed(item, change) == digest, what


def test_an_item_that_says_no_questions_has_no_form_digest():
    for item in (claude(Progress(4, (None, None, None))),                           # at its review
                 claude(asked=claudenative.Asked("toolu_shed", None, (PAINT,))),     # no form
                 {**claude(), "form": {"step": 1, "steps": 4, "review": False}},     # a form stored before the key
                 {**claude(), "withheld": True},                                     # the flag alone is enough
                 snapshot(claude(session=BENCH))):                                   # withheld
        with pytest.raises(ValueError):
            form_doc(item)
        with pytest.raises(ValueError):
            form_digest(item)


# As the gateway serves it: the engine's items, read by the calls of C3.2 and C2.4.

def served(tmp_path):
    """The three forms as an engine registers them, the Pi batch at its second question, and each as the reads
    serve it to a paired device: `(ctx, reads)`, `reads` by the read's name and then by the item's id."""
    ctx = make_ctx(tmp_path)
    ctx.pinative = Readings()
    device = enrol(ctx)
    with txn(ctx.db):
        write_form(ctx.db, PI_ID, Progress(2, ("Wicker", None)))
    ctx.pinative.now = {GARDEN.id: (Reading("pending", ASKED), T0), BENCH.id: (Reading("pending", ASKED), T0),
                        PICNIC.id: (Reading("pending", BATCH), T0)}
    run(Engine(ctx, listing(T0, {session.id: session for session in (GARDEN, BENCH, PICNIC)})).tick())
    stored = {item_id: get_item(ctx.db, item_id) for item_id in (CLAUDE_ID, POSITRON_ID, PI_ID)}

    async def go():
        async def get(path, query=""):
            reply = await signed(client, "GET", path, query=query, keyid=device + ".sig", scalar=1, created=int(T0))
            assert reply.status == 200, await reply.text()
            return await reply.json()

        async with client_for(build_app(ctx)) as client:
            events = [event for event in (await get("/v1/sync", SYNC))["events"] if event["type"] == "item"]
            return {
                "event": {event["data"]["id"]: event["data"] for event in events},
                "whole": {item_id: (await get(f"/v1/items/{item_id}"))["item"] for item_id in stored},
                "open": {item["id"]: item for item in (await get("/v1/items", "state=open"))["items"]},
                "ids": {item["id"]: item for item in (await get("/v1/items", "ids=" + ",".join(stored)))["items"]},
                "tag": {item_id: (await get("/v1/items", "tag=" + item["tag"]))["item"]
                        for item_id, item in stored.items()}}
    return ctx, run(go())


def contexts(item):
    return [question["context"] for question in item["form"]["questions"]]


def test_the_whole_read_serves_every_question_with_its_context_a_positron_sessions_too(tmp_path):
    ctx, reads = served(tmp_path)
    for item_id in (CLAUDE_ID, POSITRON_ID, PI_ID):
        whole = reads["whole"][item_id]
        assert whole == get_item(ctx.db, item_id) and whole["withheld"] is False
    assert reads["whole"][POSITRON_ID]["positron"] is True
    assert contexts(reads["whole"][CLAUDE_ID]) == contexts(reads["whole"][POSITRON_ID]) == ["Paint", "Tools", "Shelf"]
    assert contexts(reads["whole"][PI_ID]) == ["Before the picnic:\n\nTwo small things.\n\nIt rides on the bicycle.",
                                               "Before the picnic:\n\nTwo small things."]
    assert unanswered(reads["whole"][POSITRON_ID]["form"]) == unanswered(claude()["form"])
    assert progress_of(reads["whole"][PI_ID]["form"]) == [(True, "Wicker"), (False, None)]   # at the kept step
    # The store's `select` of the item is `one` or `many`; a question's is null or `many`.
    assert (reads["whole"][CLAUDE_ID]["select"], reads["whole"][CLAUDE_ID]["form"]["questions"][0]["select"]) == (
        "one", None)


@pytest.mark.parametrize("read", ["event", "open", "tag"])
def test_events_and_lists_serve_no_questions_context_and_no_question_of_a_positron_session(tmp_path, read):
    _, reads = served(tmp_path)
    for item_id in (CLAUDE_ID, PI_ID):                               # a personal session's: all but the contexts
        item, whole = reads[read][item_id], reads["whole"][item_id]
        assert item == contextless(whole) and item["context"] is None and item["withheld"] is False
        assert set(contexts(item)) == {None} and len(item["form"]["questions"]) == len(whole["form"]["questions"])
        assert form_digest(item) == form_digest(whole)
    work = reads[read][POSITRON_ID]
    assert work["withheld"] is True and (work["ask"], work["options"], work["context"]) == (None, None, None)
    assert work["form"] == {"step": 1, "steps": 4, "review": False, "questions": None}
    assert work["display_digest"] == reads["whole"][POSITRON_ID]["display_digest"]
    text = json.dumps(work)
    assert not any(word in text for word in ("paint", "Moss", "Hammer", "Shelf", "Tools", "bench-plans"))


def test_the_rows_on_screen_serve_a_positron_forms_questions_without_their_contexts(tmp_path):
    _, reads = served(tmp_path)
    for item_id in (CLAUDE_ID, POSITRON_ID, PI_ID):                  # one of C1.6's four calls: the words, no context
        assert reads["ids"][item_id] == contextless(reads["whole"][item_id])
    work = reads["ids"][POSITRON_ID]
    assert work["withheld"] is False and work["form"]["questions"][0]["ask"] == PAINT.question
    assert contexts(work) == [None, None, None]


def test_the_log_holds_no_questions_context_and_no_word_of_a_positron_form(tmp_path):
    ctx, _ = served(tmp_path)
    rows = [json.loads(row["data"]) for row in ctx.db.execute("SELECT data FROM events WHERE type = 'item'")]
    assert sorted(row["id"] for row in rows) == sorted((CLAUDE_ID, POSITRON_ID, PI_ID))
    for data in rows:
        questions = data["form"]["questions"]
        assert data["context"] is None
        assert (questions is None) is (data["id"] == POSITRON_ID)
        assert all(question["context"] is None for question in questions or ())
        if data["id"] == POSITRON_ID:
            assert data["withheld"] is True and "paint" not in json.dumps(data)
    assert not any(words in json.dumps(rows) for words in ("Two small things", "rides on the bicycle"))


# An item stored before `questions` was said is answered a step at a time as it was.

def test_a_step_of_a_form_stored_without_its_questions_is_answered_as_before(tmp_path):
    ctx, pane = made(tmp_path)
    item = get_item(ctx.db, STEPPED_ID)
    assert len(item["form"]["questions"]) == 2
    before = {**item, "form": stands(item["form"])}                  # as a gateway of before the key stored it
    with txn(ctx.db):
        ctx.db.execute("UPDATE items SET data = ? WHERE id = ?", (json.dumps(before), STEPPED_ID))
    assert "questions" not in get_item(ctx.db, STEPPED_ID)["form"]
    assert tap(ctx, "2", STEPPED_ID) == 202
    assert pane.keys == ["Down", "Enter"] and pane.ticked == [True, False]
    after = get_item(ctx.db, STEPPED_ID)
    assert after["answer"]["receipt"]["code"] == "chosen" and stands(after["form"])["step"] == 2
    assert progress_of(after["form"]) == [(True, "Green"), (False, None)]   # shaped anew, it says them


# The vectors (C8.30): `fixtures/form_whole.json`, which the page's tests read too.

GIVEN_AT = ts(T0 + 12)
CLAUDE_ANSWERS = [{"choice": "2"}, {"choices": ["1", "3"]}, {"text": "The top one, by the window"}]
PI_ANSWERS = [{"choice": "1"}]                                       # from its second question: the first is done


def written(item, answer_id, answers):
    """A body of `POST /v1/items/{id}/answer` that answers the form of `item`, the whole read's, from where it
    stands, as the page would send it by a press on the screen."""
    return {"answer_id": answer_id, "given_at": GIVEN_AT, "hold_ms": 3000, "outbox": False, "path": "screen",
            "display_digest": item["display_digest"], "choice": None, "condition": None,
            "form": {"from": item["form"]["step"], "digest": form_digest(item), "answers": answers}}


def hashed(item):
    return {"digest": form_digest(item), "canonical": canonical_json(form_doc(item)).decode("utf-8")}


def vectors(tmp_path):
    """What the file holds, made from what the gateway serves: for the Claude form (`claude`) and the Pi batch
    (`pi`), the item as an event serves it (`event`) and as the read of one item serves it (`whole`), the form's
    digest (`digest`), the canonical JSON that it is the SHA-256 of (`canonical`), and a body that answers it
    whole (`write`); for the same Claude form of a Positron session (`positron`), `event`, withheld, `whole`,
    `digest` and `canonical`."""
    _, reads = served(tmp_path)
    claude_whole, pi_whole = reads["whole"][CLAUDE_ID], reads["whole"][PI_ID]
    return {
        "claude": {"event": reads["event"][CLAUDE_ID], "whole": claude_whole, **hashed(claude_whole),
                   "write": written(claude_whole, "3f2b8c1d-6a4e-4f7b-9c0d-5e1a2b3c4d5e", CLAUDE_ANSWERS)},
        "positron": {"event": reads["event"][POSITRON_ID], "whole": reads["whole"][POSITRON_ID],
                     **hashed(reads["whole"][POSITRON_ID])},
        "pi": {"event": reads["event"][PI_ID], "whole": pi_whole, **hashed(pi_whole),
               "write": written(pi_whole, "8a1c2e3f-4b5d-4c6e-8f70-1a2b3c4d5e6f", PI_ANSWERS)}}


def dumped(doc):
    """The file's text of `doc`."""
    return json.dumps(doc, indent=1, ensure_ascii=True) + "\n"


def test_the_vector_file_is_what_the_gateway_serves(tmp_path):
    made_now = vectors(tmp_path)
    assert json.loads(VECTORS.read_text()) == made_now
    assert VECTORS.read_text() == dumped(made_now)
    assert VECTORS.read_bytes().isascii()


def test_the_vectors_digests_are_the_sha_256_of_their_canonical_json_and_of_both_served_forms():
    held = json.loads(VECTORS.read_text())
    assert list(held) == ["claude", "positron", "pi"]
    assert list(held["claude"]) == list(held["pi"]) == ["event", "whole", "digest", "canonical", "write"]
    assert list(held["positron"]) == ["event", "whole", "digest", "canonical"]
    for name in ("claude", "pi"):
        one = held[name]
        assert sha256_hex(one["canonical"].encode("utf-8")) == one["digest"]
        assert canonical_json(json.loads(one["canonical"])) == one["canonical"].encode("utf-8")
        assert form_digest(one["event"]) == form_digest(one["whole"]) == one["digest"]   # no context in it
        assert one["event"] == contextless(one["whole"])
    work = held["positron"]
    assert sha256_hex(work["canonical"].encode("utf-8")) == work["digest"] == form_digest(work["whole"])
    assert work["event"]["withheld"] is True and work["event"]["form"]["questions"] is None
    assert work["digest"] != held["claude"]["digest"]                # the same questions of another item
    # What the Claude form holds: a question of several, one that takes words, a disabled option.
    questions = held["claude"]["whole"]["form"]["questions"]
    assert [(question["select"], question["typed"]) for question in questions] == [
        (None, True), ("many", False), (None, True)]
    assert [one["key"] for question in questions for one in question["options"] if not one["enabled"]] == ["10"]
    assert [question["done"] for question in held["pi"]["whole"]["form"]["questions"]] == [True, False]
    assert [question["risk"] for question in held["pi"]["whole"]["form"]["questions"]] == ["routine", "protected"]


@pytest.mark.parametrize("name", ["claude", "pi"])
def test_the_vectors_write_answers_each_question_from_the_forms_step_as_that_question_takes_it(name):
    one = json.loads(VECTORS.read_text())[name]
    item, body = one["whole"], one["write"]
    assert list(body) == ["answer_id", "given_at", "hold_ms", "outbox", "path", "display_digest", "choice",
                          "condition", "form"]
    assert ids.UUID4.fullmatch(body["answer_id"]) and body["given_at"] == GIVEN_AT
    assert (body["hold_ms"], body["outbox"], body["path"], body["choice"], body["condition"]) == (
        3000, False, "screen", None, None)
    assert body["display_digest"] == item["display_digest"] and "choices" not in body
    form = body["form"]
    assert list(form) == ["from", "digest", "answers"]
    assert form["from"] == item["form"]["step"] and form["digest"] == one["digest"]
    asked = item["form"]["questions"][form["from"] - 1:]
    assert len(form["answers"]) == len(asked)
    for answer, question in zip(form["answers"], asked):
        (kind, value), = answer.items()                              # exactly one of the three
        enabled = [option["key"] for option in question["options"] if option["enabled"]]
        if kind == "choice":
            assert question["select"] is None and value in enabled
        elif kind == "choices":
            assert question["select"] == "many" and value and value == [key for key in enabled if key in value]
        else:
            assert kind == "text" and question["typed"] is True and 1 <= len(value) <= 500
    kinds = [next(iter(answer)) for answer in form["answers"]]
    assert kinds == (["choice", "choices", "text"] if name == "claude" else ["choice"])


def test_the_contracts_say_the_questions_keys_the_digests_document_and_the_vectors_digests():
    section = contract_section("8.30")
    assert re.findall(r"^\| `([a-z]+)` \| (?:string|bool|\[Option\]) \| (?:yes|no) \|", section, re.M) == QUESTION_KEYS
    (block,) = contract_blocks("8.30")
    said, made_here = json.loads(block), form_doc(claude())
    assert list(said) == list(made_here) == ["v", "id", "questions"] and said["v"] == made_here["v"] == 1
    assert list(said["questions"][0]) == list(made_here["questions"][0]) == ["ask", "options", "select", "typed"]
    assert list(said["questions"][0]["options"][0]) == list(made_here["questions"][0]["options"][0])
    held = json.loads(VECTORS.read_text())
    for name, one in held.items():
        assert re.search(rf"^\| `{name}` \|.*\| `{one['digest']}` \|$", section, re.M), name
    assert "gateway/tests/fixtures/form_whole.json" in section
