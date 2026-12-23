"""pi-goal-x's dialogs taller than their panes, as pi-goal-x 0.39.4 in Pi 1.11.0 draws them (CC-258), held to the real
captures of `fixtures/goal_tall.json`: a dialog there loses its blank lines, lines of its context, a proposal's
auditor's line and, by Pi's own layout, its closing rule."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors import goalbox, questbox, selectbox
from agent_inbox.executors.questbox import EDITOR, OWN, SELECT, squeezed
from agent_inbox.readers import goaldialogs, selectscreen
from agent_inbox.readers.pinative import Reading
from agent_inbox.shape import selectdialog
from tests.selectpanes import DRAFT, DRAFT_OPTIONS, FOOT, RULE, frame, screen
from tests.test_piasks import PI
from tests.wardenboxes import composer

TALL = json.loads((Path(__file__).parent / "fixtures" / "goal_tall.json").read_text())["screens"]
ASK = "Which fixture store should the notes go to?"
STORES = ["The scratch store", "The archive store", "Both stores"]
LONG = "\n".join(f"- Made-up rule {n}: the scratch store keeps its fixture page {n} as it stands, and the index names "
                 "it once." for n in range(1, 101))
QUEST = {"question": ASK, "options": STORES, "recommended": 1, "context": LONG}
QUESTS = [QUEST, {"question": "What should the page be called?", "context": LONG},
          {"question": "Keep the old pages?", "options": ["Keep them", "Remove them"], "allow_custom": False}]
UNRULED = ("quest-one", "quest-one-down", "quest-one-own", "quest-one-editor", "quest-many", "quest-many-editor",
           "script-quest", "script-draft", "draft")


def keys_at(lines):
    return max(at for at, line in enumerate(lines)
               if line in (questbox.HINT_ONE, questbox.HINT_MANY, questbox.EDITOR_HINT, goalbox.HINT))


@pytest.mark.parametrize("name", UNRULED)
def test_the_captures_have_no_closing_rule_and_pis_foot_under_the_keys(name):
    under = [line for line in TALL[name][keys_at(TALL[name]) + 1:] if line]
    assert 1 <= len(under) <= 2 and not any(map(goalbox._rule, under))


@pytest.mark.parametrize("name, pointer", [("quest-one", 2), ("quest-one-down", 3), ("quest-one-own", 4),
                                           ("quest-one-ruled", 2)])
def test_a_tall_question_is_the_records_with_its_whole_context(name, pointer):
    box = questbox.read(TALL[name])
    assert (box.kind, box.rows, box.pointer, box.starred) == (SELECT, tuple(map(squeezed, (*STORES, OWN))), pointer, 2)
    waiting = Reading("none", waiting=(("q1", "goal_questionnaire", {"questions": [QUEST]}),), waiting_at=1.0)
    reading, why = goaldialogs.on_screen(waiting, TALL[name])
    assert why is None and reading.state == "pending"
    assert (reading.asked.question, reading.asked.context, reading.asked.pointer) == (ASK, LONG, pointer)


@pytest.mark.parametrize("name", ["quest-many", "quest-many-ruled"])
def test_a_tall_tab_of_several_questions_is_the_records(name):
    waiting = Reading("none", waiting=(("q1", "goal_questionnaire", {"questions": QUESTS}),), waiting_at=1.0)
    reading, why = goaldialogs.on_screen(waiting, TALL[name])
    assert why is None and (reading.asked.step, reading.asked.of, reading.asked.context) == (1, 3, LONG)


@pytest.mark.parametrize("name", ["quest-one-editor", "quest-many-editor"])
def test_a_tall_editor_is_read_as_one(name):
    assert questbox.read(TALL[name]).kind == EDITOR


@pytest.mark.parametrize("name", ["script-quest", "script-draft", "script-draft-ruled", "tweak-tasks-ruled",
                                  "quest-one-ruled", "draft"])
def test_a_tall_select_dialog_is_read_and_known_to_be_shortened(name):
    box = selectbox.read(TALL[name])
    assert isinstance(box, selectbox.Box) and box.cut and selectbox.at_foot(TALL[name])
    assert selectbox.question_at_foot(TALL[name]) == box.question
    if "draft" in name:
        assert (box.question, box.options, box.pointer, box.auditor, box.toggles, box.unshown) == (
            "Confirm Goal Draft", DRAFT_OPTIONS, 1, None, True, True)


def item_of(lines):
    asked = selectscreen.asked_on("k1", "codemode", 1.0, selectbox.read(lines))
    return selectdialog.shape_select_dialog(PI, asked, positron_hosts=(), first_seen=1.0)


def test_the_item_of_a_shortened_dialog_says_so_and_auto_approve_leaves_it_to_him():
    item = item_of(TALL["script-draft"])
    assert selectdialog.SHORTENED in item["context"] and selectdialog.confirms(item) is None
    whole = item_of(screen(frame(DRAFT, 1)))
    assert selectdialog.SHORTENED not in whole["context"] and selectdialog.confirms(whole) == "1"


def test_a_draft_whose_keys_line_is_gone_is_read_by_its_rows_and_by_the_drafts_reader_alone():
    assert goalbox.read(TALL["draft-keys-gone"]) == goalbox.Box("goal", 1, None)
    assert selectbox.read(TALL["draft-keys-gone"]) is None


@pytest.mark.parametrize("name", UNRULED)
def test_the_same_words_above_pis_editor_are_no_dialog(name):
    """What a session printed: the dialog's own lines, and Pi's editor, whose rules are no foot, under them."""
    said = TALL[name][:keys_at(TALL[name]) + 1]
    for lines in ([*said, *composer()], [*said, "", *composer()], [*said, RULE * 108, *composer()], said,
                  [*said, "", *FOOT]):
        found = questbox.read(lines), selectbox.read(lines)
        assert all(one is None or isinstance(one, str) for one in found) or (
            lines[-len(FOOT):] == list(FOOT) and name.endswith("editor")), (name, found)
        assert not selectbox.at_foot(lines)
