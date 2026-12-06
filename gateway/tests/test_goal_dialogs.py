"""pi-goal-x's questionnaire and its task list confirmation as questions of the Inbox (C8.29; CC-159): the
record's witness, a `goal_questionnaire` or a `set_goal_tasks` call with no result, and the screen's, the dialog
whole and of that call's own words (`readers.goaldialogs`); what the background reader then keeps; and the item.

The screens and the calls are a real pi-goal-x's (`fixtures/goal_dialogs.json`)."""
import dataclasses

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
from tests.goalpanes import (MANY, MANY_KEYS, ONE, ONE_KEYS, TASKS, TASKS_KEYS, THIRTY, GoalPane, quest, recorded,
                             screen, tasks)
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID
from tests.wardenboxes import call, ran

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
