"""A series of questions that comes through Pi's question bridge is a form as any other series is (CC-245; John's J270 of
2026-12-23: "Each question should be its own card, and if that question is a poll-type question, then the buttons for
that card should also appear in the inbox pane. [...] There should only be one approach here."): `shape.piask` says its
questions in `form.questions` (C8.30), at the first, and the page asks them one at a time, on the row and on the screen.
Its write is the bridge's as before, one answer a question under its `opening` (`api.writes._check_form`). The scripted
session is test_bridge_tap's. Every word here is made up."""
import copy
import json
import logging

import pytest

from agent_inbox import piasks, questionbridge as bridge
from agent_inbox.executors import ownsubmit
from agent_inbox.model import blank_item, contextless, snapshot
from agent_inbox.readers.run import RunResult
from agent_inbox.shape.piask import TYPED_ANSWER, asks_its_call
from agent_inbox.store import get_item, put_item, txn
from tests.helpers import CTX_NOW, events, run
from tests.test_bridge_tap import (GOAL_DRAFT, TASK_LIST, made, native_records, question, reply, shaped, spec_of, tap,
                                   whole)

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


def test_an_answered_series_closes_at_its_review_which_lists_what_he_answered(tmp_path):
    ctx, _, item = made(tmp_path, spec=series(heading="Three things to settle"))
    assert whole(ctx, item, [{"choices": ["2"]}, {"text": "Whatever fits.\nAsk Ada."}, {"skip": True}])[0] == 202
    closed = get_item(ctx.db, item["id"])
    assert closed["state"] == "answered" and closed["ask"] == "Submit these answers?"
    assert closed["form"] == {"step": 4, "steps": 4, "review": True, "questions": None}
    assert [one["label"] for one in closed["options"]] == ["Submit answers"]
    assert closed["context"] == ("Three things to settle\n\n**All 3 questions**\n\n1. Which colour? **Blue**\n"
                                 "2. Which size? **Whatever fits. Ask Ada.**\n3. Which day? **Skipped**")


def test_its_review_joins_the_boxes_his_words_and_his_note(tmp_path):
    spec = spec_of("ask_user", question("Which of these?", ("Hammer", "Saw", "File"), allowMultiple=True, allowFreeform=True,
                                        allowComment=True), question("Go on?", ("Yes", "No")))
    ctx, _, item = made(tmp_path, spec=spec)
    assert whole(ctx, item, [{"choices": ["1", "3"], "text": "And nails.", "comment": "By noon."}, {"choices": ["1"]}])[0] == 202
    closed = get_item(ctx.db, item["id"])
    assert (item["select"], closed["select"]) == ("many", "one")
    assert closed["context"] == (
        "**All 2 questions**\n\n1. Which of these? **Hammer, File \u00b7 And nails. \u00b7 By noon.**\n2. Go on? **Yes**")


def test_a_series_that_was_not_sent_stands_at_its_first_question_again(tmp_path, monkeypatch):
    ctx, pane, item = made(tmp_path, spec=series())
    monkeypatch.setattr(bridge, "owns_route", lambda *_: False)
    assert whole(ctx, item, ANSWERS)[1]["settled"]["state"] == "refused"
    back = get_item(ctx.db, item["id"])
    assert (back["state"], back["form"], back["ask"]) == ("open", item["form"], item["ask"]) and pane.submitted == []


def test_a_form_of_one_question_closes_as_that_question(tmp_path):
    ctx, _, item = made(tmp_path, spec=spec_of("ask_user", question("Which of these?", ("Hammer", "Saw"), allowMultiple=True)))
    assert whole(ctx, item, [{"choices": ["1", "2"]}])[0] == 202
    closed = get_item(ctx.db, item["id"])
    assert closed["state"] == "answered" and (closed["ask"], closed["form"]) == (item["ask"], item["form"])


def answering(pane, *said):
    """The session's client, whose first answers to `describe` are `said`, one after another, and then its owner's."""
    left = list(said)

    async def run_(argv, *, stdin=None, **more):
        if left and stdin is not None and json.loads(stdin)["op"] == "describe":
            pane.calls.append("describe")
            return left.pop(0)
        return await pane.run(argv, stdin=stdin, **more)
    return run_


CHANGED, FAILED, LOCAL = reply({"state": "changed"}), RunResult(1, None, 0, "", False), reply({"state": "local"})
ANSWERS = [{"choices": ["1"]}, {"choices": ["2"]}, {"skip": True}]


@pytest.mark.parametrize("slow", [CHANGED, FAILED], ids=["changed", "no answer"])
def test_an_owner_slow_for_a_moment_is_asked_again_and_no_answer_of_the_series_is_lost(tmp_path, slow):
    # The owner asks agent-deck about its session before each reply, for 2.5 s at the most, and says `changed` where
    # that takes longer (CC-242). At the delivery that cost him every answer: the row came back at its first question.
    ctx, pane, item = made(tmp_path, spec=series())
    pane.calls.clear()
    ctx.run = answering(pane, slow)
    assert whole(ctx, item, ANSWERS)[1]["settled"]["state"] == "recorded"
    assert pane.submitted == [ANSWERS] and pane.calls == ["describe", "describe", "submit"]


@pytest.mark.parametrize("said", [(CHANGED, CHANGED), (FAILED, FAILED), (LOCAL,)], ids=["changed", "no answer", "local"])
def test_one_that_says_so_twice_or_is_answered_there_takes_nothing(tmp_path, said):
    ctx, pane, item = made(tmp_path, spec=series())
    pane.calls.clear()
    ctx.run = answering(pane, *said)
    assert whole(ctx, item, ANSWERS)[1]["settled"]["state"] == "refused"
    assert get_item(ctx.db, item["id"])["state"] == "resolved_elsewhere"
    assert pane.submitted == [] and pane.calls == ["describe"] * len(said)


@pytest.mark.parametrize("over", [{}, {"choices": ["1"]}, {"path": "keyboard"}], ids=["an option", "several", "a key"])
def test_one_option_answers_no_series_and_nothing_is_sent(tmp_path, over):
    ctx, pane, item = made(tmp_path, spec=series())
    status, said = tap(ctx, item, None if "choices" in over else "1", **over)
    assert (status, said["error"]["code"]) == (422, "page_outdated")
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


def test_a_form_that_does_not_ask_its_call_is_logged_once_by_its_id_alone(tmp_path, monkeypatch, caplog):
    # CC-259: the page asks no such series and says `Answer at the terminal`, so the log says it too
    caplog.set_level(logging.INFO, logger="agent_inbox")
    faults = lambda: [one for one in events(caplog) if one["event"] == "piasks.form_fault"]  # noqa: E731
    ctx, _, item = made(tmp_path / "right", spec=series())
    assert item["form"] and faults() == []
    real = piasks._shaped

    def wrong(*args, **more):
        item = real(*args, **more)
        item["form"]["questions"][1]["ask"] = "Which other size?"
        return item
    monkeypatch.setattr(piasks, "_shaped", wrong)
    ctx, _, item = made(tmp_path / "wrong", spec=series())
    run(ctx.engine.tick())
    assert [{key: one[key] for key in one if key != "at"} for one in faults()] == [
        {"event": "piasks.form_fault", "item": item["id"]}]


@pytest.mark.parametrize("change", [
    lambda item: item.update(form=None),
    lambda item: item["form"]["questions"].pop(),
    lambda item: item["form"]["questions"][0].update(ask="Which other colour?"),
    lambda item: item["form"]["questions"][0].update(typed=False),
    lambda item: item["form"]["questions"][0].update(select="many"),
    lambda item: item["form"]["questions"][0]["options"].reverse(),
    lambda item: item["form"]["questions"][0]["options"][0].update(label="Green")])
def test_a_form_asks_its_call_only_to_the_letter(change):
    item = copy.deepcopy(shaped(series()))
    assert asks_its_call(item)
    change(item)
    assert not asks_its_call(item)


def test_an_item_that_one_tap_answers_and_one_of_no_bridge_have_no_form_to_ask():
    assert asks_its_call(shaped(spec_of("ask_user", question()))) and asks_its_call(shaped(GOAL_DRAFT))
    assert asks_its_call(blank_item("page:x", "poll", "menu", "hera"))


def test_every_answer_that_the_bridge_takes_of_a_question_is_one_that_its_form_offers():
    # `typed`, `select` and the options are the specification's own flags: what the page offers by them the bridge takes.
    spec = spec_of("ask_user", question(allowMultiple=True, allowFreeform=True), question("And?", ("Yes",), allowSkip=True))
    many, plain = shaped(spec)["form"]["questions"]
    assert many["typed"] and many["select"] == "many"
    bridge.resolve(spec, [{"choices": ["1", "2"], "text": "Both."}, {"skip": True}])
    with pytest.raises(ValueError):
        bridge.resolve(spec, [{"choices": ["1"]}, {"text": "No words here."}])
    assert plain["typed"] is False
