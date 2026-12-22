"""A select dialog in pi-goal-x's questionnaire frame, read from a screen's lines (CC-231; `executors.selectbox`):
held to the real captures of the frame, pi-goal-x's proposal of a goal draft (`fixtures/goal_draft.json`) and its
questionnaire of one question (`fixtures/goal_dialogs.json`), to a pane whose words are masked as the evidence of
CC-231 came, and to every way of not being that frame whole."""
import dataclasses
import re

import pytest

from agent_inbox.executors import goalbox, questbox, selectbox
from tests.selectpanes import (DRAFT, DRAFT_OPTIONS, DRAFTS, QUEST, QUESTS, RULE, SISYPHUS, Dialog, frame, screen)

ASKS = ("Confirm Goal Draft", "Confirm Sisyphus Goal Draft")


def captured(name: str, size: str = "120x50") -> list[str]:
    """A capture of the proposal by its name, or else of the questionnaire."""
    if name in DRAFTS:
        return list(DRAFTS[name])
    return list(next(run["screen"] for run in QUESTS[size] if run["name"] == name))


def drawn_part(lines: list[str]) -> list[str]:
    """A screen's lines from the frame's top rule to its closing rule."""
    rules = [at for at, line in enumerate(lines) if line and set(line) == {RULE}]
    return lines[rules[-2]:rules[-1] + 1]


KEPT = ("navigate", "Enter", "select", "Esc", "cancel")  # the keys' words, which the evidence's masking kept


def masked(text: str) -> str:
    """`text` with its words masked to x's as the evidence of CC-231 came: each run of letters of three or more
    `xxx`, a shorter one as many x's as it has letters, digits and the keys' words (KEPT) as they are."""
    return re.sub(r"[A-Za-z]+", lambda found: found[0] if found[0] in KEPT else "x" * min(3, len(found[0])), text)


# The drawing is the capture's.

@pytest.mark.parametrize("name, pointer", [("draft-40-p1", 1), ("draft-40-p2", 2), ("draft-40-p3", 3),
                                           ("draft-90-p1", 1)])
def test_the_drawing_is_the_captured_proposal_line_for_line(name, pointer):
    assert frame(DRAFT, pointer) == drawn_part(captured(name))


def test_the_drawing_is_the_captured_sisyphus_proposal_with_its_auditor_off():
    lines = captured("sis-40-auditor-off")
    context = tuple(lines[6:29])
    assert frame(dataclasses.replace(SISYPHUS, context=context, auditor=False), 1) == drawn_part(lines)
    assert frame(dataclasses.replace(SISYPHUS, context=context), 1) == drawn_part(captured("sis-40-p1"))


@pytest.mark.parametrize("name, pointer", [("one-open", 2), ("one-down", 3), ("one-up-up", 1), ("one-bottom", 4)])
def test_the_drawing_is_the_captured_questionnaire_of_one_question(name, pointer):
    assert frame(QUEST, pointer) == drawn_part(captured(name))


@pytest.mark.parametrize("name, pointer", [("draft-50x40-p1", 1), ("draft-50x40-p2", 2)])
def test_the_drawing_in_a_pane_of_50_columns_is_the_capture_its_keys_line_cut(name, pointer):
    """pi-goal-x cuts the lines of its own to the pane's width (`render.ts`, `add`): the keys' line here."""
    lines = captured(name)
    assert frame(dataclasses.replace(DRAFT, context=tuple(lines[6:29])), pointer, width=50) == drawn_part(lines)


# What is read.

def test_every_whole_proposal_reads_as_goalbox_reads_it_and_no_other():
    whole = 0
    for name, lines in DRAFTS.items():
        box, own = selectbox.read(lines), goalbox.read(lines)
        if isinstance(own, goalbox.Box):
            whole += 1
            assert isinstance(box, selectbox.Box), name
            assert (box.pointer, box.auditor, box.options, box.recommended, box.own) == (
                own.pointer, own.auditor, DRAFT_OPTIONS, 1, False), name
            assert box.question == ("Confirm Sisyphus Goal Draft" if own.kind == "sisyphus" else "Confirm Goal Draft")
        else:
            assert not isinstance(box, selectbox.Box), name
    assert whole > 40


def test_the_proposal_reads_its_question_context_rows_star_pointer_and_auditor():
    box = selectbox.read(captured("draft-40-p2"))
    assert box == selectbox.Box("Confirm Goal Draft", DRAFT.context, DRAFT_OPTIONS, 1, False, 2, True)
    assert box.context[0] == "Budget: none" and box.context[-1] == "[ ] t2: Run the scratch tests"
    assert selectbox.read(captured("sis-40-auditor-off")).auditor is False
    assert box.rows == 3 and box.frame == selectbox.read(captured("draft-40-p3")).frame


def test_a_proposal_cut_to_a_short_pane_reads_with_what_it_shows():
    """A pane of fourteen rows: no blank line in the frame, and the context cut to its tasks."""
    box = selectbox.read(captured("draft-14-p1"))
    assert box.context == ("Tasks proposed for confirmation:", "[ ] t1: Write the index file")
    assert (box.options, box.pointer, box.auditor) == (DRAFT_OPTIONS, 1, True)


def test_the_questionnaire_of_one_question_reads_without_the_row_of_his_own_answer():
    box = selectbox.read(captured("one-open"))
    assert box == selectbox.Box(QUEST.question, QUEST.context, QUEST.options, 2, True, 2, None)
    assert box.rows == 4 and selectbox.read(captured("one-bottom")).pointer == 4   # the pointer on his own row


@pytest.mark.parametrize("name", ["many-open", "many-q3", "many-q2-editor", "many-submit", "bare-open",
                                  "own-editor", "tasks-open", "tasks-down", "fresh", "cancelled"])
def test_several_questions_an_editor_a_review_and_a_task_list_are_none_of_this_frame(name):
    assert selectbox.read(captured(name)) is None


def test_a_rows_title_is_its_label_before_the_first_dash_and_its_description_after_it():
    dialog = Dialog("Pick one", (), (("One", None), ("Two", "the second \u2014 of two"), ("Three \u2014", None)))
    box = selectbox.read(screen(frame(dialog, 1)))
    assert box.options == (("One", None), ("Two", "the second \u2014 of two"), ("Three \u2014", None))


def test_a_masked_pane_reads_as_its_frame():
    """The evidence of CC-231 was a pane whose words were masked and whose frame was kept: so is this one, made
    of a capture. Its question, context and rows read as masked; the frame's own lines are what tell it."""
    lines = captured("draft-40-p1")
    kept = {*goalbox.AUDITOR, goalbox.HINT}
    shown = [line if line in kept or (line and set(line) == {RULE}) else masked(line) for line in lines]
    box = selectbox.read(shown)
    assert box.question == "xxx xxx xxx" and box.options == (("xxx", "xxx xxx xxx xxx"), ("xxx xxx", "xxx xxx"),
                                                              ("xxx", "xxx xxx xxx"))
    assert (box.recommended, box.pointer, box.auditor, len(box.context)) == (1, 1, True, 23)


def test_a_pane_masked_whole_is_refused_by_its_keys_line():
    """Masked as the evidence came, the frame's fixed words too, the keys' line reads no default keys."""
    shown = [line if line and set(line) == {RULE} else masked(line) for line in captured("draft-40-p1")]
    assert shown[36].startswith(selectbox.HINT_HEAD) and selectbox.read(shown) == "hint"


# What is refused.

def drafted(pointer=1, **change) -> list[str]:
    return screen(frame(dataclasses.replace(DRAFT, **change), pointer))


def test_a_keys_line_cut_by_a_narrow_pane_is_named_hint():
    assert selectbox.read(captured("draft-50x40-p1")) == "hint"


def test_two_keys_lines_are_named_hint():
    lines = drafted()
    assert selectbox.read([*lines[:10], selectbox.HINT, *lines[10:]]) == "hint"


@pytest.mark.parametrize("cut", ["rule", "foot", "ruled_foot"])
def test_a_frame_whose_foot_is_not_pis_is_named_foot(cut):
    lines = drafted()
    if cut == "rule":
        lines[-3] = ""
    elif cut == "foot":
        lines += ["one", "two", "three"]
    else:
        lines += [RULE * 120]
    assert selectbox.read(lines) == "foot" and not selectbox.at_foot(lines)


def test_the_keys_line_whole_or_cut_stands_at_the_foot_over_a_rule_with_pis_foot_alone_under_it():
    """Where a dialog stands (`selectbox.at_foot`): the frame whole, and pi-goal-x's keys' line cut by a pane of
    50 columns; and every part that `read` names after its foot's check."""
    assert selectbox.at_foot(drafted()) and selectbox.at_foot(captured("draft-50x40-p1"))
    lines = drafted(pointer=2)
    lines[[at for at, line in enumerate(lines) if line.startswith("  3. ")][0]] = "> 3. Cancel \u2014 discard this draft"
    assert selectbox.read(lines) == "pointer" and selectbox.at_foot(lines)
    assert not selectbox.at_foot([]) and not selectbox.at_foot([selectbox.HINT])
    assert not selectbox.at_foot([*drafted()[:-3], ""])                        # its rule gone, and its foot


def test_the_question_of_what_stands_at_the_foot_is_the_line_under_its_top_rule_a_parts_too():
    lines = drafted()
    assert selectbox.question_at_foot(lines) == "Confirm Goal Draft"
    assert selectbox.question_at_foot(captured("draft-50x40-p1")) == "Confirm Goal Draft"
    top = next(at for at, line in enumerate(lines) if line == RULE * 120)
    assert selectbox.question_at_foot([*lines[:top], RULE * 80, *lines[top + 1:]]) is None     # another rule's
    assert selectbox.question_at_foot([*lines[:top + 1], "", *lines[top + 2:]]) is None         # no line of words
    assert selectbox.question_at_foot([*drafted()[:-3], ""]) is None                            # not at the foot


def test_a_top_rule_of_another_width_or_none_is_named_frame():
    lines = drafted()
    top = next(at for at, line in enumerate(lines) if line == RULE * 120)
    assert selectbox.read([*lines[:top], RULE * 80, *lines[top + 1:]]) == "frame"
    assert selectbox.read(lines[top + 1:]) == "frame"


def test_tabs_under_the_rule_are_named_tabs():
    lines = drafted(auditor=None)
    top = next(at for at, line in enumerate(lines) if line == RULE * 120)
    lines.insert(top + 1, " \u2190  \u25a1 q1   \u25a1 q2   \u2713 Submit  \u2192")
    assert questbox.TABS.fullmatch(lines[top + 1]) and selectbox.read(lines) == "tabs"


@pytest.mark.parametrize("rows", [
    ["  2. One", "> 3. Two"],                                     # not from 1
    ["  1. One", "> 3. Two"],                                     # a number left out
    ["> 1. One \u2605", "  2. Two \u2605"],                       # two stars
    ["> 1. One", "  2. Write your own answer... \u2605"],         # the star on his own row
    ["> 1. Write your own answer..."],                            # his own row alone: nothing to choose
    ["> 1. One \u2605"],                                          # one row: no pointer seen to take a key
    ["> 1.  ", "  2. Two"],                                       # a row with no title
])
def test_rows_that_are_not_the_frames_are_named_rows(rows):
    lines = drafted(auditor=None)
    first = next(at for at, line in enumerate(lines) if line.startswith("> 1. "))
    assert selectbox.read([*lines[:first], *rows, *lines[first + 3:]]) == "rows"


def test_a_line_over_the_rows_that_reads_as_a_row_leaves_them_untold():
    """Cut to a short pane, the frame has no blank line over its rows: a context's line that reads as a row
    then stands right over them, and which lines are the dialog's is not known."""
    lines = drafted(auditor=None, context=("Steps:", "  2. Run the scratch tests"))
    lines = [line for line in lines if line]
    assert selectbox.read(lines) == "rows"


@pytest.mark.parametrize("pointers", [[], [1, 2]])
def test_a_pointer_on_no_row_or_on_two_is_named_pointer(pointers):
    lines = drafted()
    for number in (1, 2, 3):
        at = next(at for at, line in enumerate(lines) if line[2:].startswith(f"{number}. "))
        lines[at] = ("> " if number in pointers else "  ") + lines[at][2:]
    assert selectbox.read(lines) == "pointer"


def test_an_auditors_line_and_its_key_go_together_or_the_frame_is_named_auditor():
    lines = drafted()
    keys = next(at for at, line in enumerate(lines) if line == goalbox.HINT)
    assert selectbox.read([*lines[:keys], selectbox.HINT, *lines[keys + 1:]]) == "auditor"  # a line, no key
    plain = drafted(auditor=None)
    keys = next(at for at, line in enumerate(plain) if line == selectbox.HINT)
    assert selectbox.read([*plain[:keys], goalbox.HINT, *plain[keys + 1:]]) == "auditor"   # a key, no line
    toggle = next(at for at, line in enumerate(lines) if line in goalbox.AUDITOR)
    assert selectbox.read([*lines[:toggle + 1], "", *lines[toggle + 1:]]) == "auditor"     # three blank lines


def test_ten_rows_are_none_that_a_key_can_choose():
    dialog = Dialog("Pick one", (), tuple((f"Option {number}", None) for number in range(1, 11)))
    assert selectbox.read(screen(frame(dialog, 1))) == "rows"
    assert isinstance(selectbox.read(screen(frame(dataclasses.replace(dialog, options=dialog.options[:9]), 9))),
                      selectbox.Box)


def test_the_frames_fixed_lines_are_pi_goal_xs():
    assert goalbox.HINT == selectbox.HINT + selectbox.AUDITOR_HINT and questbox.HINT_ONE == selectbox.HINT
    assert all(f"'{selectbox.AUDITOR_KEY}'" in line for line in goalbox.AUDITOR)
    assert tuple(header.strip() for header in goalbox.HEADERS) == ASKS
