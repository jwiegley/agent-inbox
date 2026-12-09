"""pi-goal-x's questionnaire and its task list confirmation as questions of the Inbox (C8.29; CC-159): the
record's witness, a `goal_questionnaire` or a `set_goal_tasks` call with no result, and the screen's, the dialog
whole and of that call's own words (`readers.goaldialogs`); what the background reader then keeps; and the item.

The screens and the calls are a real pi-goal-x's (`fixtures/goal_dialogs.json`)."""
import dataclasses
import importlib
import shutil
import subprocess
import types

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import questbox, tasksbox
from agent_inbox.readers import goaldialogs, pinative
from agent_inbox.readers.goaldialogs import QUEST_CALL, TASKS_CALL, QuestAsked, TasksAsked, on_screen
from agent_inbox.readers.pinative import DIALOG_UNREAD, DIALOG_UNREAD_AFTER_S, PiNative, Reading
from agent_inbox.shape import goalask
from agent_inbox.shape.piask import REVIEW_ASK, native_id
from agent_inbox.vocab import SUBMIT_ANSWERS
from agent_inbox.store import get_item, open_items
from tests.fakes import FakeSources
from tests.goalpanes import (EXTENSION, FIRST_KEYS, MANY, MANY_KEYS, ONE, ONE_KEYS, PAGED, TASKS, TASKS_KEYS, THIRTY,
                             TWO, WIDE, GoalPane, installed, paged, paged_recorded, quest, recorded, screen, tasks)
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID
from tests.wardenboxes import call, calling, ran

AT = 1796004600.0


def waiting(*blocks):
    return Reading("none", waiting=tuple((block["id"], block["name"], block["arguments"]) for block in blocks),
                   waiting_at=AT)


def seen(name, *blocks, size="120x50"):
    return on_screen(waiting(*blocks), screen(name, size))


# The calls that were captured are the ones that these tests make.

def test_the_tests_calls_are_the_captured_ones():
    def made(name, tool):
        return [block["arguments"] for one in recorded(name) if one.get("type") == "message"
                and one["message"]["role"] == "assistant" for block in one["message"]["content"]
                if block.get("name") == tool]
    assert made("one-open", "goal_questionnaire") == [{"questions": [ONE]}]
    assert made("many-open", "goal_questionnaire") == [{"questions": MANY}]
    assert made("tasks-open", "set_goal_tasks") == [{"tasks": TASKS, "change_summary": "First plan"}]
    assert made("tasks-confirmed-then-long", "set_goal_tasks") == [{"tasks": THIRTY}]


# The questionnaire.

@pytest.mark.parametrize("size", ["120x50", "80x30"])
def test_a_question_of_a_call_of_one_is_that_calls_question(size):
    reading, cause = seen("one-open", quest("q1"), size=size)
    assert cause is None and reading == Reading("pending", QuestAsked(
        QUEST_CALL + "q1#1", AT, 1, 1, ONE["question"], ONE["context"], tuple(ONE["options"]), 1))
    assert reading.asked.pointer == 2
    assert seen("one-bottom", quest("q1"))[0].asked.pointer == 4               # the row of his own answer


def test_the_tools_old_name_is_known_with_its_one_question_as_its_own_arguments():
    """Up to pi-goal-x 0.34.1 the tool of one question was `goal_question`, its question the arguments
    themselves; both calls of the fleet's records bear that name (the coordinator's count of 2026-12-06)."""
    flat = {key: ONE[key] for key in ("question", "options", "recommended")}
    old = {"type": "toolCall", "id": "q7", "name": "goal_question", "arguments": flat}
    reading, cause = on_screen(waiting(old), screen("one-open"))
    assert cause is None and reading.asked == QuestAsked(QUEST_CALL + "q7#1", AT, 1, 1, ONE["question"], None,
                                                         tuple(ONE["options"]), 1)
    assert on_screen(waiting(dict(old, arguments=dict(flat, allow_custom=False))), screen("one-open"))[1] == "match"
    assert on_screen(waiting(dict(old, arguments={"questions": [ONE]})), screen("one-open"))[1] == "match"
    assert on_screen(waiting(dict(old, arguments=flat)), screen("many-open"))[1] == "match"     # it asks one alone
    assert on_screen(waiting(dict(old, arguments=flat)), screen("own-editor")) == (pinative.unknown("screen-unfit"),
                                                                                  "typed")
    assert on_screen(waiting(dict(quest("q1"), arguments=flat)), screen("one-open"))[1] == "match"   # nor the new flat
    assert on_screen(waiting(dict(old, name="goal_questions")), screen("one-open")) == (None, "no-dialog")


@pytest.mark.parametrize("size", ["120x50", "80x30"])
def test_a_tab_of_several_questions_is_the_question_whose_words_it_shows(size):
    first, cause = seen("many-open", quest("q2", *MANY), size=size)
    assert cause is None and first.asked == QuestAsked(QUEST_CALL + "q2#1", AT, 1, 3, MANY[0]["question"], None,
                                                       ("The scratch store", "The archive store"), 0)
    third, _ = seen("many-q3", quest("q2", *MANY), size=size)
    assert third.asked == QuestAsked(QUEST_CALL + "q2#3", AT, 3, 3, MANY[2]["question"], MANY[2]["context"],
                                     ("Keep them", "Remove them"), None)
    assert third.asked.pointer == 1 and third.asked.own is False and first.asked.own is True


def test_the_review_is_a_question_once_every_question_is_answered():
    reading, cause = seen("many-submit", quest("q2", *MANY))
    assert cause is None and reading.asked == QuestAsked(
        QUEST_CALL + "q2#4", AT, 4, 3, None, None, (),
        answers=("The scratch store", "(wrote) Fixture notes, one page", "Remove them"))
    assert seen("many-submit-unanswered", quest("q2", *MANY)) == (pinative.unknown("screen-unfit"), "unanswered")


def test_the_editor_of_his_own_answer_is_no_question_that_a_tap_answers():
    for name in ("bare-open", "own-editor", "many-q2-editor", "many-q2-typed", "many-tab"):
        assert seen(name, quest("q2", *MANY)) == (pinative.unknown("screen-unfit"), "typed"), name


def test_a_dialog_of_other_words_than_the_calls_is_no_question():
    other = dict(ONE, question="Which store?")
    assert seen("one-open", quest("q1", other)) == (pinative.unknown("screen-unfit"), "match")
    for changed in (dict(ONE, options=ONE["options"][:2]), dict(ONE, options=[*ONE["options"], "A fourth"]),
                    dict(ONE, options=["The scratch store", "The archive shop", "Both stores"]),
                    dict(ONE, recommended=0), dict(ONE, allow_custom=False), {"question": ONE["question"]}):
        assert seen("one-open", quest("q1", changed))[1] == "match", changed
    assert seen("one-open", quest("q2", *MANY))[1] == "match"                 # several questions, and no tabs
    assert seen("many-open", quest("q1", MANY[0]))[1] == "match"              # one question, and tabs
    assert seen("many-open", quest("q2", *MANY[:2]))[1] == "match"            # two questions, three tabs
    assert seen("many-submit", quest("q2", *MANY[:2]))[1] == "match"
    assert seen("many-open", quest("q2", MANY[0], MANY[0], MANY[2]))[1] == "match"   # which of the two it is
    assert seen("one-open", quest("q1", ONE), quest("q9", ONE))[1] == "match"        # nor which call's


def test_an_option_that_the_tool_drops_is_none_and_a_recommendation_out_of_range_is_none():
    blanks = dict(ONE, options=["The scratch store", "  ", "The archive store", "", "Both stores"])
    assert seen("one-open", quest("q1", blanks))[0].asked.options == tuple(ONE["options"])
    assert seen("many-q3", quest("q2", MANY[0], MANY[1], dict(MANY[2], recommended=7)))[1] is None


@pytest.mark.parametrize("arguments", [None, {}, {"questions": []}, {"questions": "x"}, {"questions": [7]},
                                       {"questions": [{"question": 7}]}, {"questions": [dict(ONE, options="x")]},
                                       {"questions": [dict(ONE, options=[7])]}])
def test_arguments_that_the_tool_would_refuse_are_no_questions(arguments):
    assert goaldialogs.questions_of(arguments) is None
    block = {"type": "toolCall", "id": "q1", "name": "goal_questionnaire", "arguments": arguments}
    assert on_screen(waiting(block), screen("one-open"))[1] == "match"


def test_a_pane_with_no_dialog_and_calls_of_other_tools_say_nothing():
    assert seen("cancelled", quest("q1")) == (None, "no-dialog")
    assert seen("one-open", call("c1")) == (None, "no-dialog")                # a questionnaire that no call asks
    assert seen("tasks-open", call("c1")) == (None, "no-dialog")
    assert seen("tasks-open", quest("q1")) == (None, "no-dialog")
    assert seen("one-open", tasks("s1")) == (None, "no-dialog")
    assert on_screen(Reading("none"), screen("one-open")) == (None, "no-dialog")


def test_a_questionnaire_that_is_not_whole_is_unfit_by_its_cause():
    drawn = [line for line in screen("one-open") if line != questbox.HINT_ONE]
    drawn.insert(len(drawn) - 3, " TAB / \u2192/Shift+TAB / \u2190 navigate \u2022 \u2191\u2193 select \u2022 Enter "
                                 "confirm \u2022 Esc cancel")
    assert on_screen(waiting(quest("q1")), drawn) == (pinative.unknown("screen-unfit"), "tabs")


# The task list.

@pytest.mark.parametrize("size", ["120x50", "80x30"])
def test_the_task_lists_dialog_is_the_calls_question(size):
    reading, cause = seen("tasks-open", tasks("s1", change_summary="First plan"), size=size)
    assert cause is None and reading.asked == TasksAsked(
        TASKS_CALL + "s1", AT, ("[ ] t1: Write the index page", "[ ] t2: Run the fixture's checks",
                                "  [ ] t2a: Check the links"), False)
    assert reading.asked.pointer == 1 and seen("tasks-down", tasks("s1"), size=size)[0].asked.pointer == 2
    gated, _ = seen("tasks-kept", tasks("s1", block_completion=True))
    assert gated.asked.gate is True and gated.asked != reading.asked
    assert seen("tasks-kept", tasks("s1"))[1] == "match"                      # the dialog says the gate, the call none
    assert seen("tasks-open", tasks("s1", block_completion=True))[1] == "match"


def test_a_long_task_list_is_matched_by_the_lines_shown_and_the_count_left_out():
    reading, cause = seen("tasks-confirmed-then-long", tasks("s1", THIRTY))
    assert cause is None and len(reading.asked.lines) == 30
    assert seen("tasks-confirmed-then-long", tasks("s1", THIRTY[:29]))[1] == "match"
    assert seen("tasks-confirmed-then-long", tasks("s1", [*THIRTY[:13], {"id": "t14", "title": "Another"},
                                                          *THIRTY[14:]]))[1] == "match"
    assert seen("tasks-confirmed-then-long", tasks("s1", THIRTY), size="80x30") \
        == (pinative.unknown("screen-unfit"), "frame")


def test_a_cut_line_is_matched_by_its_beginning_and_by_nothing_else():
    long = [{"id": "t1", "title": "Write the index page of the fixture's notes, with every made-up heading in it"},
            *TASKS[1:]]
    drawn = screen("tasks-open")
    at = next(index for index, line in enumerate(drawn) if "[ ] t1: Write the index page" in line)
    start = drawn[at].index("[ ] t1:")
    shown = ("[ ] t1: " + long[0]["title"])[:59] + "\u2026"                    # the box's sixty columns of it
    cut = [*drawn[:at], drawn[at][:start] + shown + drawn[at][start + 60:], *drawn[at + 1:]]
    assert len(cut[at]) == len(drawn[at]) and tasksbox.read(cut).body[0] == shown
    assert on_screen(waiting(tasks("s1", long)), cut)[1] is None
    other = [{"id": "t1", "title": "Write another page of the fixture's notes, with every made-up heading"}, *TASKS[1:]]
    assert on_screen(waiting(tasks("s1", other)), cut)[1] == "match"


def test_a_question_with_no_options_has_no_tab_of_rows_whatever_a_screen_draws():
    drawn = [line for line in screen("one-open") if not line.startswith(("  1. ", "> 2. ", "  3. "))]
    drawn = [("> 1. " + questbox.OWN) if line == "  4. " + questbox.OWN else line for line in drawn]
    bare = {"question": ONE["question"], "context": ONE["context"]}
    assert questbox.read(drawn).rows == (questbox.squeezed(questbox.OWN),)
    assert on_screen(waiting(quest("q1", bare)), drawn)[1] == "match"


def test_a_task_list_of_other_tasks_than_the_calls_is_no_question():
    for listed in (TASKS[:2], [*TASKS, {"id": "t3", "title": "More"}],
                   [TASKS[0], dict(TASKS[1], title="Run other checks"), TASKS[2]],
                   [TASKS[0], TASKS[1], {"id": "t2a", "title": "Check the links"}]):          # no child: no indent
        assert seen("tasks-open", tasks("s1", listed))[1] == "match", listed
    assert seen("tasks-open", tasks("s1"), tasks("s2"))[1] == "match"         # which call's it is


def test_the_task_lines_are_the_tools_own_rendering():
    lines = goaldialogs.task_lines({"tasks": [
        {"id": " a ", "title": " First "}, {"id": "b", "title": "Second", "lightweight_subtasks": True},
        {"id": "c", "title": "Third", "parent_id": "b", "verification_contract": "seen"},
        {"id": "d", "title": "Fourth", "parent_id": "c"}, {"id": "e", "title": "Fifth", "parent_id": " a "}]})
    assert lines == (["[ ] a: First", "  [ ] e: Fifth", "[ ] b: Second (lightweight)", "  [ ] c: Third",
                      "    [ ] d: Fourth"], False)
    assert goaldialogs.task_lines({"tasks": TASKS, "block_completion": True})[1] is True
    for refused in (None, {}, {"tasks": "x"}, {"tasks": [7]}, {"tasks": [{"id": "a"}]},
                    {"tasks": [{"id": "", "title": "x"}]},
                    {"tasks": [{"id": "a", "title": "x"}, {"id": "a", "title": "y"}]},
                    {"tasks": [{"id": "a", "title": "x", "parent_id": "z"}]},
                    {"tasks": [{"id": "a", "title": "x", "parent_id": "b"},
                               {"id": "b", "title": "y", "parent_id": "a"}]},
                    {"tasks": [{"id": "a", "title": "x", "parent_id": 7}]}):
        assert goaldialogs.task_lines(refused) is None, refused


# The background reader, and the item.

def made(tmp_path, block, keys, at, **more):
    ctx = make_ctx(tmp_path / "state")
    pane = GoalPane(tmp_path / "pi", block, keys, at, **more)
    ctx.catalog = Catalog(PI)
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return ctx, pane


def read(ctx, rounds=2):
    """The reader's rounds: the first reads the call with no result, and the second looks at the pane."""
    async def go():
        for _ in range(rounds):
            await ctx.pinative.refresh_local()
        from agent_inbox.readers import wardenscreen
        wardenscreen.stop(ctx.pinative)
    run(go())
    return ctx.pinative.readings()[SID][0]


def item_of(ctx):
    run(ctx.engine.tick())
    found = open_items(ctx.db)
    assert len(found) == 1, [item["id"] for item in found]
    return found[0]


def test_the_reader_keeps_a_questionnaires_question_at_the_second_reading_and_the_engine_makes_its_item(tmp_path):
    ctx, pane = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    assert read(ctx, 1).state == "none"                                       # the call with no result: no look yet
    reading = read(ctx, 1)
    assert reading.state == "pending" and reading.asked.call_id == QUEST_CALL + "q1#1"
    item = item_of(ctx)
    assert item["id"] == native_id(SID, QUEST_CALL + "q1#1") and goalask.is_quest(item) and not goalask.is_tasks(item)
    assert item["ask"] == ONE["question"] and item["context"] == ONE["context"]
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [
        ("1", "The scratch store", True), ("2", "The archive store", True), ("3", "Both stores", True)]
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert item["marks"]["needs_pane"] is None


def test_a_tab_of_several_says_which_question_it_is_and_the_review_shows_the_answers(tmp_path):
    ctx, pane = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-q3")
    read(ctx)
    item = item_of(ctx)
    assert item["ask"] == MANY[2]["question"]
    assert item["context"] == "Question 3 of 3\n\n" + MANY[2]["context"]
    assert [one["label"] for one in item["options"]] == ["Keep them", "Remove them"]
    pane.at = "many-submit"
    read(ctx, 1)
    item = item_of(ctx)
    review = goalask.shape_quest(PI, ctx.pinative.readings()[SID][0].asked, positron_hosts=(), first_seen=AT)
    assert review["id"] == native_id(SID, QUEST_CALL + "q2#4") and review["ask"] == REVIEW_ASK
    assert review["context"] == "- q1: The scratch store\n- q2: (wrote) Fixture notes, one page\n- q3: Remove them"
    assert [one["label"] for one in review["options"]] == [SUBMIT_ANSWERS]


def test_a_questions_words_of_the_vocabulary_protect_its_item_which_is_still_the_questionnaires(tmp_path):
    risky = dict(ONE, options=["The scratch store", "The archive store", "Both stores"],
                 question="Which fixture store should the notes go to?")
    block = quest("q1", risky)
    ctx, pane = made(tmp_path, block, ONE_KEYS, "one-open")
    read(ctx)
    item = item_of(ctx)
    assert item["risk"]["level"] == "routine"
    block["arguments"]["questions"][0]["context"] = "Then git push the notes."   # a word in the context is a mark
    assert goalask.shape_quest(PI, dataclasses.replace(ctx.pinative.readings()[SID][0].asked, context="git push it"),
                               positron_hosts=(), first_seen=AT)["risk"] == {
        "level": "routine", "rule": None, "context_word": "git push"}
    pushed = dataclasses.replace(ctx.pinative.readings()[SID][0].asked, options=("Push it", "Keep it"))
    shaped = goalask.shape_quest(PI, pushed, positron_hosts=(), first_seen=AT)
    assert shaped["risk"]["level"] == "protected" and goalask.is_quest(shaped)


def test_the_reader_keeps_the_task_lists_question_and_its_item_is_risky_by_a_rule_of_its_own(tmp_path):
    ctx, pane = made(tmp_path, tasks("s1", change_summary="First plan"), TASKS_KEYS, "tasks-open", draft=False)
    reading = read(ctx)
    assert reading.state == "pending" and reading.asked.call_id == TASKS_CALL + "s1"
    item = item_of(ctx)
    assert goalask.is_tasks(item) and not goalask.is_quest(item)
    assert item["ask"] == "Task list confirmation"
    assert item["context"] == "First plan\n\n- [ ] t1: Write the index page\n- [ ] t2: Run the fixture's checks\n" \
                              "  - [ ] t2a: Check the links"
    assert [(one["key"], one["label"], one["description"]) for one in item["options"]] == [
        ("1", "Confirm task list", "Replace the current task list with this structure."),
        ("2", "Keep current tasks", "Leave the existing task list unchanged.")]
    assert item["risk"] == {"level": "risky", "rule": goalask.TASKS_RULE, "context_word": None}


def test_a_dialog_that_cannot_be_answered_from_the_inbox_makes_no_item_and_reaches_health(tmp_path):
    ctx, pane = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-q2-editor")
    reading = read(ctx)
    assert reading == pinative.unknown("screen-unfit")
    run(ctx.engine.tick())
    assert open_items(ctx.db) == []
    assert ctx.pinative.unread_sessions(ctx.clock.now()) == []
    ctx.clock.advance(DIALOG_UNREAD_AFTER_S)
    read(ctx, 1)
    assert [(one["session_id"], one["cause"]) for one in ctx.pinative.unread_sessions(ctx.clock.now())] == [
        (SID, DIALOG_UNREAD)]
    pane.at = "many-q3"                                                       # he typed his answer at the terminal
    assert read(ctx, 1).state == "pending" and ctx.pinative.unread_sessions(ctx.clock.now()) == []


def test_a_tab_that_he_left_at_the_terminal_takes_its_item_out_and_the_tab_shown_has_its_own(tmp_path):
    ctx, pane = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-q3")
    read(ctx)
    third = item_of(ctx)["id"]
    pane.at = "many-open"                                                     # he went back to the first question
    read(ctx, 1)
    first = item_of(ctx)
    assert first["id"] == native_id(SID, QUEST_CALL + "q2#1") != third
    gone = get_item(ctx.db, third)
    assert (gone["state"], gone["stream"]) == ("resolved_elsewhere", None)    # Answered at the terminal
    pane.at = None                                                            # and then cancelled it there
    pane.entries.append(ran("q2", "goal_questionnaire", "The user cancelled the questionnaire."))
    pane.save()
    read(ctx, 1)
    run(ctx.engine.tick())
    assert open_items(ctx.db) == [] and get_item(ctx.db, first["id"])["state"] == "resolved_elsewhere"


def test_a_look_that_fails_closes_no_item_of_these_dialogs(tmp_path):
    ctx, pane = made(tmp_path, tasks("s1"), TASKS_KEYS, "tasks-open", draft=False)
    assert read(ctx).state == "pending"
    pane.fail = {"look"}
    assert read(ctx, 1) == pinative.unknown("screen-unread")                  # which closes nothing
    pane.fail = set()
    pane.at = None
    assert read(ctx, 1).state == "none"


# The task list as the build that hera installs draws it since 2026-12-06: a page of the review at a time (CC-171;
# `fixtures/goal_tasks_paged.json`). Until then every such dialog read `unknown`, by the cause `title`.

PROPOSED = ('- "t1": "Write the index page"', '- "t2": "Run the fixture\'s checks"', '  - "t2a": "Check the links"')
FIRST_PAGE = ("Current completion gate: disab", "led", "", "Proposed completion gate: disa")


def paged_seen(name, *blocks, size="120x50"):
    return on_screen(waiting(*blocks), paged(name, size))


def test_the_installed_builds_task_list_is_a_question_and_no_dialog_unread():
    assert paged_seen("first-1", tasks("s1", change_summary="First plan"))[1] is None


def test_the_paged_captures_calls_are_the_ones_that_these_tests_make():
    def made_at(name, tool="set_goal_tasks"):
        return [block["arguments"] for one in paged_recorded(name) if one.get("type") == "message"
                and one["message"]["role"] == "assistant" for block in one["message"]["content"]
                if block.get("name") == tool]
    assert made_at("first-1") == [{"tasks": TASKS, "change_summary": "First plan"}]
    assert made_at("first-kept") == [{"tasks": TASKS, "block_completion": True}]
    assert made_at("gated-confirmed") == [{"tasks": THIRTY, "change_summary": "A long plan"}]
    assert made_at("long-escaped") == [{"tasks": WIDE, "block_completion": False}]
    assert made_at("wide-kept-midway") == [{"tasks": TWO}]
    assert made_at("allwide-1") == [{"tasks": WIDE, "block_completion": True}]


@pytest.mark.parametrize("size", ["120x50", "80x30"])
def test_a_page_of_the_review_is_the_calls_question_at_that_page(size):
    reading, cause = paged_seen("first-1", tasks("s1", change_summary="First plan"), size=size)
    assert cause is None and reading == Reading("pending", TasksAsked(
        goaldialogs.PAGE_CALL + "1#s1", AT, PROPOSED, False, page=1, pages=3, shown=FIRST_PAGE))
    assert reading.asked.pointer == 1 and reading.asked.summary == "First plan"
    assert paged_seen("first-1-down", tasks("s1"), size=size)[0].asked.pointer == 2
    second = paged_seen("first-2", tasks("s1"), size=size)[0].asked
    assert (second.call_id, second.page, second.pages) == (goaldialogs.PAGE_CALL + "2#s1", 2, 3)
    assert second != reading.asked and second.lines == PROPOSED
    third = paged_seen("first-3", tasks("s1"), size=size)[0].asked
    assert (third.call_id, third.shown) == (goaldialogs.PAGE_CALL + "3#s1", ('  - "t2a": "Check the links"',))
    assert paged_seen("small-pane", tasks("s1"), size="50x18")[0].asked == dataclasses.replace(reading.asked)


def test_the_gate_that_a_page_shows_must_be_the_calls_own_word_of_it():
    gated, cause = paged_seen("gated-1", tasks("s1", block_completion=True))
    assert cause is None and gated.asked.gate is True and gated.asked.page == 1
    assert paged_seen("gated-1", tasks("s1"))[1] == "match"                 # a call with no word of it keeps the goal's
    assert paged_seen("gated-1", tasks("s1", block_completion=False))[1] == "match"
    assert paged_seen("first-1", tasks("s1", block_completion=True))[1] == "match"
    assert paged_seen("first-1", tasks("s1", block_completion=False))[1] is None
    kept, cause = paged_seen("long-3", tasks("s1", THIRTY))                  # the goal's gate, kept by a call with none
    assert cause is None and kept.asked.gate is False
    assert kept.asked.shown[2:] == ("Proposed completion gate: enab", "led")
    assert paged_seen("long-3", tasks("s1", THIRTY, block_completion=True))[1] is None
    assert paged_seen("long-3", tasks("s1", THIRTY, block_completion=False))[1] == "match"
    assert paged_seen("long-1", tasks("s1", THIRTY, block_completion="yes"))[1] == "match"  # no word the tool takes


def test_a_page_is_the_calls_by_its_place_and_by_every_line_of_the_proposal_that_it_shows():
    for name, page in (("long-1", 1), ("long-2", 2), ("long-3", 3), ("long-4", 4), ("long-5", 5), ("long-17", 17),
                       ("long-18", 18)):
        reading, cause = paged_seen(name, tasks("s1", THIRTY))
        assert cause is None and (reading.asked.page, reading.asked.pages) == (page, 18), name
        assert reading.asked.call_id == f"{goaldialogs.PAGE_CALL}{page}#s1" and len(reading.asked.lines) == 30
    renamed = [THIRTY[0], dict(THIRTY[1], title="Made-up step 2 of another plan"), *THIRTY[2:]]
    assert paged_seen("long-4", tasks("s1", renamed))[1] == "match"           # a line that the page shows
    assert paged_seen("long-5", tasks("s1", renamed))[1] is None              # and a page that does not show it
    assert paged_seen("long-18", tasks("s1", THIRTY[:29]))[1] == "match"      # the last page ends the proposal
    assert paged_seen("long-17", tasks("s1", THIRTY[:29]))[1] is None         # a page before it cannot say where
    more = [*THIRTY, *({"id": f"u{n}", "title": "One more made-up step"} for n in range(6))]
    assert paged_seen("long-2", tasks("s1", more))[1] == "match"            # a proposal that eighteen pages cannot hold
    assert paged_seen("long-2", tasks("s1", THIRTY[:29]))[1] is None          # the goal's own lines: by its place alone
    assert paged_seen("first-1", tasks("s1", TASKS[:2]))[1] == "match"        # two pages' worth is not three pages
    assert paged_seen("first-2", tasks("s1", [TASKS[1], TASKS[2], TASKS[0]]))[1] == "match"
    assert paged_seen("first-2", tasks("s1", [TASKS[0], TASKS[2], TASKS[1]]))[1] is None     # the same tree
    assert paged_seen("long-4", tasks("s1"))[1] is None                       # by its place alone, of any call's
    assert paged_seen("long-18", tasks("s1"))[1] == "match" and paged_seen("long-3", tasks("s1"))[1] == "match"
    assert paged_seen("first-3", tasks("s1", [*TASKS[:2], {"id": "t2a", "title": "Check the links"}]))[1] == "match"
    longer = [{"id": "t0", "title": "One more"}, *TASKS]                   # its last line is the page's, a line too far
    assert paged_seen("first-3", tasks("s1", longer))[1] == "match"
    assert paged_seen("first-1", tasks("s1"), tasks("s2"))[1] == "match"      # which call's it is
    assert paged_seen("first-1", tasks("s1"), tasks("s1"))[1] == "match"      # nor two calls of one id
    assert paged_seen("first-1", tasks("s1", "x"))[1] == "match"
    assert paged_seen("first-1", quest("q1"))[1] == "no-dialog"


@pytest.mark.parametrize("size", ["120x50", "80x30"])
def test_words_that_are_not_ascii_alone_wrap_as_the_dialog_wrapped_them(size):
    names = [run["name"] for run in PAGED[size] if run["name"].startswith("allwide-") and run["name"][-1].isdigit()]
    assert len(names) >= 4 and "allwide-5" in names
    for name in names:
        reading, cause = paged_seen(name, tasks("s1", WIDE, block_completion=True), size=size)
        assert cause is None and (reading.asked.page, reading.asked.pages) == (int(name[-1]), 5), name
    reading, cause = paged_seen("wide-4", tasks("s1", WIDE, block_completion=False), size=size)
    assert cause is None and (reading.asked.page, reading.asked.pages) == (4, 6)
    assert reading.asked.lines[0] == '- "w1": "Move the notes \u2192 the archive store" contract: "The index lists ' \
                                     'all three pages"'
    assert reading.asked.lines[3] == '- "w3": "Mark it done \u2705 and say \\"so\\" with a back\\\\slash"'


def test_a_line_wraps_at_thirty_columns_and_nothing_of_it_is_dropped():
    wrapped = goaldialogs.wrapped
    assert wrapped("Current completion gate: disabled") == ["Current completion gate: disab", "led"]
    assert wrapped("") == [""] and wrapped("x" * 30) == ["x" * 30] and wrapped("x" * 31) == ["x" * 30, "x"]
    assert wrapped("x" * 61) == ["x" * 30, "x" * 30, "x"]
    assert wrapped("x" * 29 + "\u6f22y") == ["x" * 29, "\u6f22y"]            # a wide character never straddles the edge
    assert wrapped("x" * 28 + "\u6f22y") == ["x" * 28 + "\u6f22", "y"]
    assert wrapped("e\u0301" * 31) == ["e\u0301" * 30, "e\u0301"]            # a mark stays with its letter
    assert wrapped("x" * 30 + "\u0301y") == ["x" * 30 + "\u0301", "y"]
    assert wrapped("a" + " " * 40 + "b") == ["a" + " " * 29, " " * 11 + "b"]
    assert wrapped("ab   ") == ["ab   "] and wrapped("x" * 30 + "  ") == ["x" * 30, "  "]
    line = '- "w4": "A  title   with    runs     of      spaces       in        it         here"'
    assert "".join(wrapped(line)) == line


def test_the_proposed_lines_are_the_paged_tools_own_rendering():
    lines = goaldialogs.paged_lines({"tasks": [
        {"id": " a ", "title": " First "}, {"id": "b", "title": "Second", "lightweight_subtasks": True},
        {"id": "c", "title": "Third", "parent_id": "b", "verification_contract": " seen "},
        {"id": "d", "title": "Fourth", "parent_id": "c", "verification_contract": "  "},
        {"id": "e", "title": "Fifth", "parent_id": " a "}]})
    assert lines == ['- "a": "First"', '  - "e": "Fifth"', '- "b": "Second" (lightweight)',
                     '  - "c": "Third" contract: "seen"', '    - "d": "Fourth"']
    assert goaldialogs.paged_lines({"tasks": []}) == []
    assert goaldialogs.paged_lines({"tasks": [{"id": 'q"1', "title": 'Say "so"\\ and\tmore\nlines'}]}) == [
        '- "q\\"1": "Say \\"so\\"\\\\ and\\tmore\\nlines"']
    # what the dialog's own cleaning of the review's text escapes besides: a control and a mark of direction
    assert goaldialogs.paged_lines({"tasks": [{"id": "x", "title": "a\x7fb\u202ec\x01d"}]}) == [
        '- "x": "a\\u007fb\\u202ec\\u0001d"']
    for refused in (None, {}, {"tasks": "x"}, {"tasks": [7]}, {"tasks": [{"id": "a"}]},
                    {"tasks": [{"id": "", "title": "x"}]},
                    {"tasks": [{"id": "a", "title": "x"}, {"id": "a", "title": "y"}]},
                    {"tasks": [{"id": "a", "title": "x", "parent_id": "z"}]},
                    {"tasks": [{"id": "a", "title": "x", "parent_id": "b"},
                               {"id": "b", "title": "y", "parent_id": "a"}]},
                    {"tasks": [{"id": "a", "title": "x", "parent_id": 7}]},
                    {"tasks": [{"id": "a", "title": "x", "verification_contract": 7}]},
                    {"tasks": [{"id": "a", "title": "x", "lightweight_subtasks": True}]},   # a parent's alone
                    {"tasks": [{"id": f"t{n}", "title": "x"} for n in range(51)]}):
        assert goaldialogs.paged_lines(refused) is None, refused


def test_a_pages_question_names_its_call_and_its_page_whatever_the_calls_id_holds():
    assert goaldialogs.call_of(goaldialogs.PAGE_CALL + "2#s1") == "s1"
    assert goaldialogs.call_of(goaldialogs.PAGE_CALL + "12#a#b:c") == "a#b:c"
    assert goaldialogs.call_of(TASKS_CALL + "2#s1") == "2#s1"                 # the whole list's: the call's id as it is
    for none in ("s1", "#s1", "x#s1", "0#s1", "02#s1", "2#"):
        assert goaldialogs.call_of(goaldialogs.PAGE_CALL + none) is None, none
    reading, _ = paged_seen("first-2", tasks("a#b:c"))
    assert reading.asked.call_id == goaldialogs.PAGE_CALL + "2#a#b:c"
    assert goaldialogs.call_of(reading.asked.call_id) == "a#b:c"


def test_a_page_that_is_not_whole_and_a_page_under_a_scripts_call_are_unfit_by_their_cause():
    drawn = paged("first-1")
    at = next(index for index, line in enumerate(drawn) if "Task list confirmation (1/3)" in line)
    broken = [*drawn[:at], drawn[at].replace("(1/3)", "(4/3)"), *drawn[at + 1:]]
    assert on_screen(waiting(tasks("s1")), broken) == (pinative.unknown("screen-unfit"), "title")
    script = call("c1", "codemode", code="await tools.set_goal_tasks({})")
    assert on_screen(waiting(script), paged("first-2")) == (pinative.unknown("screen-unfit"), "script")
    assert on_screen(waiting(script), paged("allwide-confirmed")) == (None, "no-dialog")


# Whose dialog it is, where the record cannot say (the review of CC-171, 2026-12-08). Staged on a real Pi under a
# scripted provider: of one message that holds a `codemode` call whose script calls set_goal_tasks and a direct
# set_goal_tasks call, the first call's dialog stands while BOTH calls show no result, the script's where it is first.

SCRIPT = call("k1", "codemode", code="const r = await tools.set_goal_tasks({tasks: []});\nreturn r;")
UNFIT = pinative.unknown("screen-unfit")


def test_a_task_dialog_is_a_scripts_wherever_a_scripts_call_waits_too_and_is_tied_to_no_direct_call():
    for blocks in ((SCRIPT, tasks("s1")), (tasks("s1"), SCRIPT)):             # in either order of the message
        for name in ("long-2", "long-17", "first-1", "first-3"):              # by its place alone, and by its words
            assert paged_seen(name, *blocks) == (UNFIT, "script"), name
    assert paged_seen("long-18", SCRIPT, tasks("s1", THIRTY)) == (UNFIT, "script")
    assert paged_seen("long-18", tasks("s1", THIRTY))[1] is None              # the same page, with no script waiting
    # the whole list's dialog too: of a list over fourteen lines the box shows the first alone
    assert seen("tasks-confirmed-then-long", SCRIPT, tasks("s1", THIRTY)) == (UNFIT, "script")
    assert seen("tasks-open", tasks("s1"), SCRIPT) == (UNFIT, "script")
    assert seen("tasks-open", tasks("s1"), call("k2", "bash", command="ls"))[1] is None     # any other tool's call
    assert seen("cancelled", SCRIPT, tasks("s1")) == (None, "no-dialog")      # and no dialog is no dialog
    broken = [line.replace("(1/3)", "(4/3)") for line in paged("first-1")]
    assert on_screen(waiting(SCRIPT, tasks("s1")), broken) == (UNFIT, "title")   # not whole: by its own cause
    assert seen("one-open", SCRIPT, quest("q1"))[1] is None                   # a question's tab is tied by every word


def test_a_page_is_no_question_while_two_task_lists_wait_whichever_it_would_be_tied_to():
    more = [*THIRTY, *({"id": f"u{n}", "title": "One more made-up step"} for n in range(6))]
    assert paged_seen("long-2", tasks("s1", THIRTY))[1] is None
    assert paged_seen("long-2", tasks("s2", more))[1] == "match"
    assert paged_seen("long-2", tasks("s1", THIRTY), tasks("s2", more)) == (UNFIT, "match")   # one fits, by its place
    assert paged_seen("long-4", tasks("s1", THIRTY), tasks("s2", more)) == (UNFIT, "match")   # and by its words
    assert paged_seen("long-18", tasks("s2"), tasks("s1", THIRTY)) == (UNFIT, "match")
    assert paged_seen("first-1", tasks("s1"), tasks("s2", THIRTY)) == (UNFIT, "match")
    # the whole list's dialog is tied by the lines that it shows, as it was: of two lists, the one whose lines they are
    reading, cause = seen("tasks-open", tasks("s1"), tasks("s2", THIRTY))
    assert cause is None and reading.asked.call_id == TASKS_CALL + "s1"
    assert seen("tasks-open", tasks("s1"), tasks("s2"))[1] == "match"


def test_a_scripts_review_beside_a_direct_call_makes_no_item_and_reaches_health(tmp_path):
    """The reviewer's sequence: one message holds a script's call and a direct call of three tasks, and the pane
    shows the last page of another list's review, as the script's own dialog would. No item of the direct call."""
    ctx, pane = made(tmp_path, tasks("s1"), FIRST_KEYS, "long-18", draft=False, screens=paged)
    pane.entries[-1] = calling(SCRIPT, tasks("s1"))
    pane.save()
    assert read(ctx) == UNFIT
    run(ctx.engine.tick())
    assert open_items(ctx.db) == [] and ctx.pinative.unread_sessions(ctx.clock.now()) == []
    pane.at = "long-2"                                                        # nor at a page of the goal's own tasks
    assert read(ctx, 1) == UNFIT
    ctx.clock.advance(DIALOG_UNREAD_AFTER_S)
    read(ctx, 1)
    run(ctx.engine.tick())
    assert open_items(ctx.db) == []
    assert [(one["session_id"], one["cause"]) for one in ctx.pinative.unread_sessions(ctx.clock.now())] == [
        (SID, DIALOG_UNREAD)]


def test_the_reader_keeps_a_pages_question_and_its_item_shows_the_page_and_the_whole_proposal(tmp_path):
    ctx, pane = made(tmp_path, tasks("s1", change_summary="First plan"), FIRST_KEYS, "first-1", draft=False,
                     screens=paged)
    reading = read(ctx)
    assert reading.state == "pending" and reading.asked.call_id == goaldialogs.PAGE_CALL + "1#s1"
    item = item_of(ctx)
    assert item["id"] == native_id(SID, goaldialogs.PAGE_CALL + "1#s1")
    assert goalask.is_tasks(item) and not goalask.is_quest(item)
    assert item["ask"] == "Task list confirmation"
    proposed = 'Proposed tasks:\n- "t1": "Write the index page"\n- "t2": "Run the fixture\'s checks"\n' \
               '  - "t2a": "Check the links"'
    assert item["context"] == "First plan\n\nPage 1 of 3:\nCurrent completion gate: disab\nled\n\nProposed " \
                              "completion gate: disa\n\n" + proposed
    assert [(one["key"], one["label"], one["description"], one["enabled"]) for one in item["options"]] == [
        ("1", "Next page", "Continue reviewing the task changes.", True),
        ("2", "Keep current tasks", "Leave the existing task list unchanged.", True)]
    assert item["risk"] == {"level": "risky", "rule": goalask.TASKS_RULE, "context_word": None}
    pane.at = "first-3"                                                       # he went on at the terminal
    read(ctx, 1)
    last = item_of(ctx)
    assert last["id"] == native_id(SID, goaldialogs.PAGE_CALL + "3#s1")
    assert last["context"] == 'First plan\n\nPage 3 of 3:\n  - "t2a": "Check the links"\n\n' + proposed
    assert [(one["label"], one["description"]) for one in last["options"]] == [
        ("Confirm task list", "Replace the current task list with this structure."),
        ("Keep current tasks", "Leave the existing task list unchanged.")]
    assert last["risk"] == item["risk"] and goalask.is_tasks(last)
    gone = get_item(ctx.db, item["id"])
    assert (gone["state"], gone["stream"]) == ("resolved_elsewhere", None)    # Answered at the terminal


def test_a_proposal_of_no_task_has_no_list_under_its_page():
    asked = TasksAsked(goaldialogs.PAGE_CALL + "1#s1", AT, (), False, page=1, pages=1,
                       shown=("Current completion gate: disab", "led", "", "Proposed completion gate: disa"))
    shaped = goalask.shape_tasks(PI, asked, positron_hosts=(), first_seen=AT)
    assert shaped["context"] == "Page 1 of 1:\nCurrent completion gate: disab\nled\n\nProposed completion gate: disa"
    assert [one["label"] for one in shaped["options"]] == ["Confirm task list", "Keep current tasks"]
    assert goaldialogs.paged_lines({"tasks": []}) == [] and goalask.is_tasks(shaped)


def test_a_gated_proposal_says_so_on_every_page_and_a_page_that_matches_no_call_reaches_health(tmp_path):
    block = tasks("s1", block_completion=True)
    ctx, pane = made(tmp_path, block, FIRST_KEYS, "gated-2", draft=False, screens=paged)
    assert read(ctx).state == "pending"
    assert item_of(ctx)["context"].endswith('  - "t2a": "Check the links"\n\n' + goalask.GATED)
    pane.at = "long-18"                                                       # another call's page: no item of this one
    assert read(ctx, 1) == pinative.unknown("screen-unfit")
    ctx.clock.advance(DIALOG_UNREAD_AFTER_S)
    read(ctx, 1)
    assert [(one["session_id"], one["cause"]) for one in ctx.pinative.unread_sessions(ctx.clock.now())] == [
        (SID, DIALOG_UNREAD)]


# Which build a live case runs (`tests/test_goal_dialogs_live.py`): the one that the running system installs.

def test_the_installed_build_is_the_systems_one_and_several_are_never_guessed_among():
    one, two = "/nix/store/" + "0" * 32 + "-pi-goal-x-0.35.6", "/nix/store/" + "1" * 32 + "-pi-goal-x-0.35.6"
    others = "/nix/store/" + "2" * 32 + "-pi-goal-x-0.35.6.lock\n/nix/store/" + "3" * 32 + "-pi-warden-2.6.1\n" \
             "/nix/store/" + "4" * 32 + "-pi-goal-x-source\n/nix/store/" + "5" * 32 + "-pi-goal-x-0.35.6-doc/x\n" \
             "/nix/store/" + "6" * 31 + "-pi-goal-x-0.35.6\n /nix/store/" + "7" * 32 + "-pi-goal-x-0.35.6\n"
    assert installed(others) is None and installed("") is None
    assert installed(f"{others}{one}\n") == f"{one}/{EXTENSION}"
    assert installed(f"{one}\n{one}\n") == f"{one}/{EXTENSION}"                # the same path twice is one build
    with pytest.raises(AssertionError, match="holds 2 builds of pi-goal-x"):
        installed(f"{two}\n{others}{one}\n")                                  # the first by name would be a guess


@pytest.mark.parametrize("module", ["tests.test_goal_live", "tests.test_goal_dialogs_live"])
def test_each_live_case_of_pi_goal_x_takes_the_systems_build_and_fails_where_there_are_several(module, tmp_path,
                                                                                              monkeypatch):
    """Both real-program cases of pi-goal-x's dialogs, the draft's and the questionnaire's with the task list's,
    ask the running system which build it installs, and take none of the store's by name."""
    live, base = importlib.import_module(module), tmp_path.resolve()
    pi = base / "pi/bin/pi"
    faux = base / "pi/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/dist" \
                  "/providers/faux.js"
    for made in (pi, faux):
        made.parent.mkdir(parents=True)
        made.write_text("")
    one, two = "/nix/store/" + "0" * 32 + "-pi-goal-x-0.35.6", "/nix/store/" + "1" * 32 + "-pi-goal-x-0.35.1"
    listing, asked = {"out": f"{two}\n{one}\n", "code": 0}, []

    def run(argv, **how):
        asked.append(argv)
        return types.SimpleNamespace(returncode=listing["code"], stdout=listing["out"], stderr="no such path")
    monkeypatch.setenv("AGENT_INBOX_GOAL_LIVE", "1")
    monkeypatch.delenv("AGENT_INBOX_GOAL_LIVE_EXT", raising=False)
    monkeypatch.setattr(shutil, "which", lambda name: str(pi) if name == "pi" else f"/bin/{name}")
    monkeypatch.setattr(subprocess, "run", run)

    def took():
        """What `parts` came to: the parts, why it failed, or why it skipped. A skip is caught here, so that it
        is never this test's own."""
        try:
            return live.parts()
        except AssertionError as failed:
            return f"failed: {failed}"
        except pytest.skip.Exception as skipped:
            return f"skipped: {skipped}"
    skipped = "skipped: pi-ai's scripted provider or pi-goal-x's extension not found"
    assert took() == "failed: /run/current-system holds 2 builds of pi-goal-x; name one with AGENT_INBOX_GOAL_LIVE_EXT"
    assert asked == [["nix-store", "-q", "--requisites", "/run/current-system"]]
    listing["out"] = f"{one}\n"
    assert took() == skipped                                                  # the one build, which this store lacks
    listing["out"] = ""
    assert took() == skipped                                                  # a system with none: never the store's
    listing["code"] = 1
    assert took() == "failed: the closure of /run/current-system could not be listed: no such path"
    named = base / "goal.ts"
    named.write_text("")
    monkeypatch.setenv("AGENT_INBOX_GOAL_LIVE_EXT", str(named))
    assert took() == (str(pi), str(faux), str(named)) and len(asked) == 4     # named: the system is not asked
    monkeypatch.delenv("AGENT_INBOX_GOAL_LIVE_EXT")
    monkeypatch.setattr(shutil, "which", lambda name: None if name == "nix-store" else str(pi))
    assert took() == skipped and len(asked) == 4                              # no store to ask: a skip, and no guess
    monkeypatch.setenv("AGENT_INBOX_GOAL_LIVE", "0")
    assert took() == "skipped: asked for with AGENT_INBOX_GOAL_LIVE=1"
