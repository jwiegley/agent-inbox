"""A series of questions that comes through Pi's question bridge is a form as any other series is (CC-245; John's J270 of
2026-12-23: "Each question should be its own card, and if that question is a poll-type question, then the buttons for
that card should also appear in the inbox pane. [...] There should only be one approach here."): `shape.piask` says its
questions in `form.questions` (C8.30), at the first, and the page asks them one at a time, on the row and on the screen.
Its write is the bridge's as before, one answer a question under its `opening` (`api.writes._check_form`). The scripted
session is test_bridge_tap's. Every word here is made up."""
import copy

import pytest

from agent_inbox import questionbridge as bridge
from agent_inbox.executors import ownsubmit
from agent_inbox.model import blank_item, contextless, form_digest, snapshot
from agent_inbox.shape.piask import TYPED_ANSWER
from agent_inbox.store import get_item, put_item, txn
from tests.helpers import CTX_NOW, run
from tests.test_bridge_tap import GOAL_DRAFT, TASK_LIST, made, native_records, question, shaped, spec_of, tap, whole

pytestmark = pytest.mark.usefixtures("no_waits")

KEYS = {"ask", "context", "options", "select", "typed", "risk", "done", "answered"}  # a Question's, C8.30


def series(**more):
    """Three questions as pi-ask-user asks them through the bridge: each of one choice, with his own words and Skip."""
    one, two, three = (question(words, options, allowFreeform=True, allowSkip=True) for words, options in (
        ("Which colour?", ("Red", "Blue")), ("Which size?", ("Small", "Large", "Any")), ("Which day?", ("Monday", "Friday"))))
    one["options"][0]["description"] = "As the others are."
    two["context"] = "The sizes are in stock."
    return spec_of("ask_user", one, two, three, **more)


# What the item of a series says.

def test_a_series_is_a_form_at_its_first_question_that_says_every_question():
    spec = series(heading="Three things to settle")
    item = shaped(spec)
    assert (item["form"]["step"], item["form"]["steps"], item["form"]["review"]) == (1, 4, False)
    asked = item["form"]["questions"]
    assert [set(one) for one in asked] == [KEYS] * 3
    assert [one["ask"] for one in asked] == ["Which colour?", "Which size?", "Which day?"]
    assert [one["context"] for one in asked] == ["Three things to settle",
                                                 "Three things to settle\n\nThe sizes are in stock.", "Three things to settle"]
    assert [[(o["key"], o["label"], o["description"], o["enabled"]) for o in one["options"]] for one in asked] == [
        [("1", "Red", "As the others are.", True), ("2", "Blue", None, True)],
        [("1", "Small", None, True), ("2", "Large", None, True), ("3", "Any", None, True)],
        [("1", "Monday", None, True), ("2", "Friday", None, True)]]
    assert [(one["select"], one["typed"], one["done"], one["answered"]) for one in asked] == [(None, True, False, None)] * 3


def test_the_items_own_fields_are_its_first_questions_as_a_forms_step_has_them():
    spec = series(heading="Three things to settle")
    item = shaped(spec)
    first = item["form"]["questions"][0]
    assert (item["ask"], item["context"], item["options"]) == (first["ask"], first["context"], first["options"])
    assert item["context_format"] == "markdown" and item["native"]["question_index"] == 0
    assert item["direct"]["spec"] == spec and item["marks"]["needs_pane"] is None
    # Its answer is the whole form's: no Reply of one line, which the gateway would type
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}


def test_a_change_of_the_items_own_options_changes_no_question_of_the_form():
    # A closed route disables the item's own options where they stand, and never `questions` (C8.30).
    item = shaped(series())
    item["options"][0].update(enabled=False, disabled_reason="Replies are paused")
    assert item["form"]["questions"][0]["options"][0]["enabled"] is True


def test_each_question_has_its_own_flags_and_every_option_past_the_ninth_is_enabled():
    spec = spec_of("ask_user", question("Which of these?", [f"Part {n}" for n in range(1, 12)], allowMultiple=True),
                   question("What else?", (), allowFreeform=True), question("Go on?", ("Yes", "No")))
    many, words, plain = shaped(spec)["form"]["questions"]
    assert many["select"] == "many" and many["typed"] is False and len(many["options"]) == 11
    assert all(one["enabled"] for one in many["options"])
    assert words["options"] == [] and words["typed"] is True and words["select"] is None
    assert plain["typed"] is False and plain["select"] is None


def test_a_series_whose_first_question_takes_several_is_of_several_there():
    item = shaped(spec_of("ask_user", question(allowMultiple=True), question("Go on?", ("Yes", "No"))))
    assert item["select"] == "many" and item["form"]["questions"][0]["select"] == "many"


@pytest.mark.parametrize("spec", [spec_of("ask_user", question(allowMultiple=True)),
                                  spec_of("ask_user", question(options=(), allowFreeform=True))],
                         ids=["several choices", "his words alone"])
def test_one_question_that_no_tap_answers_is_a_form_of_that_question(spec):
    item = shaped(spec)
    assert (item["form"]["step"], item["form"]["steps"], len(item["form"]["questions"])) == (1, 2, 1)


@pytest.mark.parametrize("spec", [spec_of(), spec_of("warden"), spec_of("ask_user", question(allowFreeform=True, allowComment=True)),
                                  GOAL_DRAFT, TASK_LIST], ids=["one choice", "warden", "words and a note", "goal draft", "task list"])
def test_a_question_that_one_tap_answers_is_no_form(spec):
    item = shaped(spec)
    assert item["form"] is None and item["options"] and item["native"]["question_index"] is None


def test_a_goal_draft_of_other_titles_is_a_form_of_both_and_none_is_answered_unseen():
    spec = copy.deepcopy(GOAL_DRAFT)
    spec["questions"][1]["question"] = "Another auditor"
    item = shaped(spec)
    assert [one["ask"] for one in item["form"]["questions"]] == [one["question"] for one in spec["questions"]]
    assert {one["risk"] for one in item["form"]["questions"]} == {"risky"}


def test_each_question_has_its_own_risk_and_the_item_that_of_its_first():
    spec = spec_of("ask_user", question("Which colour?", ("Red", "Blue")), question("Delete the branch?", ("Yes", "No")))
    item = shaped(spec)
    assert [one["risk"] for one in item["form"]["questions"]] == ["routine", "protected"]
    assert item["risk"]["level"] == "routine"


def test_a_list_and_an_event_say_the_questions_without_their_contexts_and_without_the_bridges_block():
    item = {**blank_item("page:x", "poll", "menu", "hera"), **shaped(series(heading="Three things to settle"))}
    listed = contextless(item)
    assert [one["ask"] for one in listed["form"]["questions"]] == ["Which colour?", "Which size?", "Which day?"]
    assert {one["context"] for one in listed["form"]["questions"]} == {None} and "direct" not in listed
    item["positron"] = True
    assert snapshot(item)["form"] == {"step": 1, "steps": 4, "review": False, "questions": None}


# Its answers.

def test_the_whole_answer_of_a_series_goes_through_the_bridge_as_before(tmp_path):
    ctx, pane, item = made(tmp_path, spec=series())
    answers = [{"choices": ["2"]}, {"text": "Whatever fits.\nAsk Ada."}, {"skip": True}]
    status, said = whole(ctx, item, answers)
    assert status == 202 and said["settled"]["state"] == "recorded" and pane.submitted == [answers]
    assert get_item(ctx.db, item["id"])["state"] == "answered"
    assert pane.result().startswith("User answered 2 of 3 questions:")


@pytest.mark.parametrize("over", [{}, {"choices": ["1"]}, {"path": "keyboard"}], ids=["an option", "several", "a key"])
def test_one_option_answers_no_series_and_nothing_is_sent(tmp_path, over):
    ctx, pane, item = made(tmp_path, spec=series())
    status, said = tap(ctx, item, None if "choices" in over else "1", **over)
    assert (status, said["error"]["code"]) == (422, "page_outdated")
    assert pane.calls == [] and native_records(ctx) == [] and get_item(ctx.db, item["id"])["state"] == "open"


def test_a_page_from_before_it_that_answers_it_as_any_other_form_is_asked_to_reload(tmp_path):
    ctx, pane, item = made(tmp_path, spec=series())
    form = {"from": 1, "digest": form_digest(item), "answers": [{"choice": "2"}, {"choice": "1"}, {"text": "Any day."}]}
    status, said = tap(ctx, item, None, form=form)
    assert (status, said["error"]["code"], said["error"]["reason"]) == (
        422, "page_outdated", "Reload the page to answer this question.")
    assert pane.calls == [] and native_records(ctx) == [] and get_item(ctx.db, item["id"])["state"] == "open"


def test_the_write_of_a_series_counts_as_its_riskiest_question(tmp_path, monkeypatch):
    from agent_inbox.api import writes
    spec = spec_of("ask_user", question("Which colour?", ("Red", "Blue")), question("Delete the branch?", ("Yes", "No")))
    ctx, _, item = made(tmp_path, spec=spec)
    given = {"form": {"v": 1, "opening": item["direct"]["opening"], "answers": [{"choices": ["1"]}, {"choices": ["2"]}]},
             "display_digest": item["display_digest"], "path": "screen", "outbox": False, "hold_ms": 3000}
    assert writes._check_form(ctx, item, given, None, None, CTX_NOW)[1] == "protected"


def test_auto_approve_takes_no_series_not_even_one_whose_first_question_it_would():
    spec = spec_of("ask_user", question("Go on?", ("Approve", "Cancel")), question("And then?", ("Approve", "Cancel")))
    item = {**blank_item("page:x", "poll", "menu", "hera"), **shaped(spec), "state": "open"}
    assert ownsubmit.approve_only(item, protected=True) is None and ownsubmit.submit_only(item) is None


def test_a_series_stored_before_becomes_a_form_at_the_next_round_and_stays_the_same_item(tmp_path):
    ctx, _, item = made(tmp_path, spec=series())
    before = copy.deepcopy(item)
    before["form"], before["options"], before["native"]["question_index"] = None, [], None
    with txn(ctx.db):
        put_item(ctx.db, before, ctx.clock.now(), ctx.tag_key)
    run(ctx.engine.tick())
    after = get_item(ctx.db, item["id"])
    assert after["form"] == item["form"] and after["state"] == "open" and after["since"] == item["since"]


def test_every_answer_that_the_bridge_takes_of_a_question_is_one_that_its_form_offers():
    # `typed`, `select` and the options are the specification's own flags: what the page offers by them the bridge takes.
    spec = spec_of("ask_user", question(allowMultiple=True, allowFreeform=True), question("And?", ("Yes",), allowSkip=True))
    many, plain = shaped(spec)["form"]["questions"]
    assert many["typed"] and many["select"] == "many"
    bridge.resolve(spec, [{"choices": ["1", "2"], "text": "Both."}, {"skip": True}])
    with pytest.raises(ValueError):
        bridge.resolve(spec, [{"choices": ["1"]}, {"text": "No words here."}])
    assert plain["typed"] is False
