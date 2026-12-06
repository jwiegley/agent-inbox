"""pi-goal-x's questionnaire as a screen shows it (`executors.questbox`; C8.29), held line for line to the
captures of a real one (`fixtures/goal_dialogs.json`: pi-goal-x 0.35.6 in Pi 1.8.0, two sizes of pane)."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors import goalbox, questbox
from agent_inbox.executors.questbox import EDITOR, REVIEW, SELECT, Box, read, squeezed

FIXTURES = Path(__file__).parent / "fixtures"
PANES = json.loads((FIXTURES / "goal_dialogs.json").read_text())["panes"]
SIZES = tuple(PANES)
STORES = tuple(map(squeezed, ("The scratch store", "The archive store", "Both stores", questbox.OWN)))
TWO = tuple(map(squeezed, ("The scratch store", "The archive store", questbox.OWN)))
KEEP = tuple(map(squeezed, ("Keep them", "Remove them")))
ASK = " Which fixture store should the notes go to?"
CONTEXT = ("The notes are three made-up pages.", "", "Only one store is indexed.")


def screen(name, size="120x50"):
    return list(next(run["screen"] for run in PANES[size] if run["name"] == name))


@pytest.mark.parametrize("size", SIZES)
def test_a_question_of_a_call_of_one_is_read_with_its_rows_its_pointer_and_its_star(size):
    assert read(screen("one-open", size)) == Box(SELECT, None, (ASK, *CONTEXT), STORES, 2, 2)
    assert read(screen("one-down", size)) == Box(SELECT, None, (ASK, *CONTEXT), STORES, 3, 2)
    assert read(screen("one-up-up", size)) == Box(SELECT, None, (ASK, *CONTEXT), STORES, 1, 2)
    assert read(screen("one-bottom", size)) == Box(SELECT, None, (ASK, *CONTEXT), STORES, 4, 2)   # it does not wrap
    assert read(screen("own-row", size)).pointer == 4


@pytest.mark.parametrize("size", SIZES)
def test_a_tab_of_several_questions_is_read_with_which_are_answered(size):
    assert read(screen("many-open", size)) == Box(SELECT, (False, False, False), (ASK,), TWO, 1, 1)
    third = read(screen("many-q3", size))
    assert third == Box(SELECT, (True, True, False), (" Keep the old pages?",
                                                      "Removing them cannot be undone in the fixture."), KEEP, 1, None)


@pytest.mark.parametrize("size", SIZES)
def test_the_editor_of_his_own_answer_is_read_as_one_whatever_stands_in_it(size):
    assert read(screen("bare-open", size)) == Box(EDITOR)                    # a question with no options
    assert read(screen("own-editor", size)) == Box(EDITOR)                   # under the options, after Enter on OWN
    assert read(screen("many-q2-editor", size)) == Box(EDITOR, (True, False, False))
    assert read(screen("many-q2-typed", size)) == Box(EDITOR, (True, False, False))
    assert read(screen("many-tab", size)) == Box(EDITOR, (False, False, False))


@pytest.mark.parametrize("size", SIZES)
def test_the_review_is_read_with_each_answer_and_whether_enter_submits(size):
    assert read(screen("many-submit", size)) == Box(
        REVIEW, (True, True, True), answers=("The scratch store", "(wrote) Fixture notes, one page", "Remove them"),
        ready=True)
    assert read(screen("many-submit-unanswered", size)) == Box(
        REVIEW, (False, False, False), answers=(questbox.UNANSWERED,) * 3, ready=False)


@pytest.mark.parametrize("size", SIZES)
@pytest.mark.parametrize("name", ["fresh", "no-draft", "cancelled", "draft-cancelled", "tasks-open", "tasks-down",
                                  "tasks-kept", "tasks-confirmed-then-long", "tasks-escaped"])
def test_a_screen_with_no_questionnaire_shows_none(size, name):
    assert read(screen(name, size)) is None


def test_the_proposal_dialog_is_none_of_this_readers_nor_this_dialog_of_that_ones():
    drafts = json.loads((FIXTURES / "goal_draft.json").read_text())["screens"]
    whole = [lines for lines in drafts.values() if goalbox.read_box(lines) is not None]
    assert len(whole) > 5 and all(read(lines) is None for lines in whole)
    for size in SIZES:
        for run in PANES[size]:
            assert goalbox.read(run["screen"]) is None, run["name"]


def changed(lines, old, new):
    at = [index for index, line in enumerate(lines) if line == old]
    assert len(at) == 1, (old, len(at))
    return [*lines[:at[0]], *new, *lines[at[0] + 1:]]


def test_a_dialog_that_is_not_whole_is_named_by_why():
    one, many, review = screen("one-open"), screen("many-open"), screen("many-submit")
    rule = questbox.RULE * 120
    assert read(changed(one, questbox.HINT_ONE, [questbox.HINT_ONE[:-9] + "\u2026"])) is None      # the keys' line cut
    assert read(changed(many, questbox.HINT_MANY, [questbox.HINT_MANY[:-9] + "\u2026"])) == "hint"  # under tabs
    assert read(changed(one, questbox.HINT_ONE, [" \u2191\u2193 navigate \u2022 Enter select \u2022 q cancel"])) is None
    last = max(index for index, line in enumerate(one) if line == rule)
    assert read([*one[:last], *one[last + 1:]]) == "foot"                      # no closing rule
    assert read([*one, "a", "b", "c"]) == "foot"                               # more under it than Pi's foot
    assert read([*one[:last + 1], rule, *one[last + 1:]]) == "foot"            # another frame under it
    first = min(index for index, line in enumerate(one) if line == rule)
    assert read([line for index, line in enumerate(one) if index != first and not goalbox._rule(line)
                 or index == last]) == "frame"
    assert read(changed(one, "  3. Both stores", ["  4. Both stores"])) == "rows"
    assert read(changed(one, "> 2. The archive store \u2605", ["  2. The archive store \u2605"])) == "pointer"
    assert read(changed(one, "  3. Both stores", ["> 3. Both stores"])) == "pointer"
    assert read(changed(one, "  3. Both stores", ["  3. Both stores \u2605"])) == "rows"       # two stars
    tabs = next(line for line in many if questbox.TABS.fullmatch(line))
    assert read(changed(many, tabs, [tabs[:-4] + "\u2026"])) == "tabs"
    assert read(changed(many, tabs, [tabs.replace("q2", "q5")])) == "tabs"
    assert read(changed(many, tabs, [tabs, "words"])) == "tabs"                # no blank line under the tabs
    assert read(changed(one, ASK, [tabs, "", ASK])) == "tabs"                  # tabs over one question's keys
    assert read(changed(many, tabs, ["words"])) == "tabs"                      # several questions' keys, no tabs
    assert read(changed(review, " q2: (wrote) Fixture notes, one page", [" q4: x"])) == "review"
    assert read(changed(review, " q3: Remove them", [" q3: " + questbox.UNANSWERED])) == "review"   # ticked, though
    assert read(changed(review, " q3: Remove them", [])) == "review"
    assert read(changed(review, questbox.READY, [" Unanswered: q3"])).ready is False


def test_a_label_that_the_pane_wrapped_is_one_row():
    one = changed(screen("one-open"), "  3. Both stores", ["  3. Both stores and every", "other made-up store"])
    assert read(one).rows[2] == squeezed("Both stores and every other made-up store")
    assert read(changed(screen("one-open"), "  1. The scratch store", ["words", "  1. The scratch store"])) \
        == "rows"                                                              # words where the first row stands
    assert read(changed(screen("one-open"), "  3. Both stores", ["  3. Both stores", "  7. made-up"])) == "rows"


def test_trailing_blanks_of_a_pane_change_nothing():
    lines = [line + "   " for line in screen("many-open")]
    assert read(lines) == read(screen("many-open")) and questbox.read_box(lines) == read(lines)
    assert questbox.read_box(screen("fresh")) is None
    assert questbox.read_box(changed(screen("one-open"), "  3. Both stores", ["  4. Both stores"])) is None
