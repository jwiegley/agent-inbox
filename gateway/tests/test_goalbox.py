"""pi-goal-x's proposal dialog read from a screen's lines (`executors.goalbox`; the contracts' C8.23): held to the
real captures of `fixtures/goal_draft.json`, every one of them, and to what the reader must refuse."""
import json
import re
from pathlib import Path

import pytest

from agent_inbox.executors import goalbox
from agent_inbox.executors.goalbox import Box
from tests import goalboxes
from tests.goalboxes import AUDITOR, HINT, RULE, dialog, rows, screen

CAPTURED = json.loads((Path(__file__).parent / "fixtures" / "goal_draft.json").read_text())
SCREENS = CAPTURED["screens"]
GONE = ("after-", "confirmed", "continued", "settled")  # the dialog has closed
CUT = ("draft3-24", "draft3-16", "draft3-10", "draft-7", "draft-50x40")  # it is there, and not whole


def expected(name: str) -> Box | str | None:
    """What the capture `name` shows, by its name (the fixture's `about`)."""
    if any(part in name for part in GONE):
        return None
    if name.startswith(CUT):
        return "hint"
    pointer = 2 if name == "draft-40-before-continue" else 1 if name.endswith(("-back", "-auditor-off")) \
        else int(re.search(r"-p([123])", name).group(1))
    return Box("sisyphus" if name.startswith("sis") else "goal", pointer, name != "sis-40-auditor-off")


@pytest.mark.parametrize("name", sorted(SCREENS))
def test_every_capture_reads_as_what_it_shows(name):
    assert goalbox.read(SCREENS[name]) == expected(name)
    whole = expected(name) if isinstance(expected(name), Box) else None
    assert goalbox.read_box(SCREENS[name]) == whole


def test_the_captures_hold_each_kind_of_reading():
    seen = [expected(name) for name in SCREENS]
    assert sum(isinstance(one, Box) for one in seen) == 48 and seen.count("hint") == 7 and seen.count(None) == 20
    assert {(one.kind, one.pointer) for one in seen if isinstance(one, Box)} == {
        (kind, pointer) for kind in ("goal", "sisyphus") for pointer in (1, 2, 3)}


@pytest.mark.parametrize("name, cut, drawn", [
    ("draft-24-p1", slice(8, 22), dialog("goal", 1, True)),
    ("draft-24-p3", slice(8, 22), dialog("goal", 3, True)),
    ("draft-14-p2", slice(2, 12), dialog("goal", 2, True, middle=goalboxes.TASKS[:2], tight=True)),
    ("sis-14-p1", slice(2, 12), dialog("sisyphus", 1, True, middle=goalboxes.TASKS[:2], tight=True)),
    ("sis-40-auditor-off", slice(26, 38), dialog("sisyphus", 1, False)[2:]),
])
def test_the_drawing_is_the_captured_dialog_line_for_line(name, cut, drawn):
    assert SCREENS[name][cut] == drawn


def test_a_drawn_dialog_reads_as_drawn():
    for kind in ("goal", "sisyphus"):
        for pointer in (1, 2, 3):
            for auditor in (True, False):
                for tight in (False, True):
                    lines = screen(dialog(kind, pointer, auditor, tight=tight))
                    assert goalbox.read(lines) == Box(kind, pointer, auditor), (kind, pointer, auditor, tight)
    assert goalbox.read(screen(dialog(width=60))) == Box("goal", 1, True)  # a narrower pane, the hint still whole


def test_trailing_spaces_change_nothing():
    assert goalbox.read([line + "   " for line in screen(dialog("goal", 2, False))]) == Box("goal", 2, False)


def test_no_dialog_is_none():
    assert goalbox.read(goalboxes.composer()) is None
    assert goalbox.read([]) is None and goalbox.read(["", "  "]) is None
    assert goalbox.read_box(goalboxes.composer()) is None


def test_the_auditor_line_missing_or_changed_reads_as_not_known():
    assert goalbox.read(screen(dialog("goal", 1, None))) == Box("goal", 1, None)
    other = [line.replace("Auditor enabled", "Auditor paused") for line in screen(dialog())]
    assert goalbox.read(other) == Box("goal", 1, None)
    far = dialog()  # the auditor's line is the one right above the rows, and none further up
    far[far.index(AUDITOR[True]) + 1:far.index(AUDITOR[True]) + 1] = ["", "", "", ""]
    assert goalbox.read(screen(far)) == "rows"


def changed(drawn: list[str], old: str, new: str) -> list[str]:
    assert sum(old in line for line in drawn) == 1
    return [line.replace(old, new) for line in drawn]


@pytest.mark.parametrize("why, drawn", [
    ("rows", changed(dialog(), "create this goal now", "create this goal")),  # another label
    ("rows", changed(dialog(), "Continue chatting", "Keep chatting")),
    ("rows", changed(dialog(), "discard this draft", "discard the draft")),
    ("rows", changed(dialog(), " \u2605", "")),  # the first row without its star
    ("rows", changed(dialog(), "keep refining", "keep refining \u2605")),  # the star on another row
    ("rows", changed(dialog(), "  2. ", "  4. ")),  # another number
    ("rows", [line for line in dialog() if not line.startswith("  2. ")]),  # a row gone
    ("rows", [*dialog()[:-3], "  4. Something else", *dialog()[-3:]]),  # a fourth row
    ("rows", [*dialog()[:-2], "", *dialog()[-2:]]),  # more than one blank line before the hint
    ("rows", [*dialog()[:-2], "", "", *dialog()[-2:]]),
    ("rows", [*dialog()[:-4], "", *dialog()[-4:]]),  # a blank line between two rows
    ("pointer", dialog(pointer=None)),
    ("pointer", changed(dialog(pointer=1), "  2. ", "> 2. ")),  # two rows pointed
    ("hint", changed(dialog(), "\u2191\u2193 navigate", "j/k navigate")),  # rebound keys
    ("hint", changed(dialog(), "Enter select", "enter select")),
    ("hint", changed(dialog(), " \u2022 a toggle auditor", "")),
    ("hint", changed(dialog(), "a toggle auditor", "a togg\u2026")),  # cut by a narrow pane
    ("hint", [*dialog()[:-2], HINT, *dialog()[-2:]]),  # twice
    ("foot", [*dialog()[:-1], "Some", "words", "said"]),  # no closing rule, and more under it than Pi's foot
    ("foot", [*dialog(), RULE * 120, ""]),  # an editor under it: this is no dialog at the foot of the pane
    ("head", changed(dialog(), "Confirm Goal Draft", "Confirm Goal Plan")),  # another header
    ("head", changed(dialog(), " Confirm Goal Draft", "Confirm Goal Draft")),  # not as drawn
    ("head", dialog()[1:]),  # no rule above the header
    ("head", [dialog()[0], "", *dialog()[1:]]),  # nor right above it
    ("frame", [*dialog()[:3], RULE * 120, *dialog()[3:]]),  # a rule inside it
])
def test_a_dialog_that_is_not_whole_is_refused_with_why(why, drawn):
    assert goalbox.read(screen(drawn)) == why
    assert goalbox.read_box(screen(drawn)) is None


def test_the_foot_is_pi_s_own_few_lines():
    assert goalbox.read(screen(dialog(), foot=("a", "b", "c", "d"))) == Box("goal", 1, True)
    assert goalbox.read(screen(dialog(), foot=("a", "b", "c", "d", "e"))) == "foot"
    assert goalbox.read(screen(dialog(), foot=("a", "", "b", "", "c", "", "d", ""))) == Box("goal", 1, True)
    assert goalbox.read(screen(dialog(), foot=())) == Box("goal", 1, True)


def test_a_draft_taller_than_its_pane_has_no_closing_rule_and_no_auditor_line():
    """CC-258 (J273): pi-goal-x 0.39.4 in Pi 1.11.0 shortens such a dialog; Pi's foot stands right under the keys."""
    for kind in ("goal", "sisyphus"):
        for pointer in (1, 2, 3):
            cut = dialog(kind, pointer, None, middle=("\u2502   Its words, cut",))
            cut = [line for at, line in enumerate(cut[:-1]) if line or at > 5]  # as drawn: no blank line over the rows
            assert goalbox.read(screen(cut)) == Box(kind, pointer, None), (kind, pointer)
    assert goalbox.read(screen(dialog()[:-1])) == Box("goal", 1, True)


def test_with_no_closing_rule_the_foot_holds_the_dialog_to_the_end_of_the_pane():
    cut = dialog()[:-1]
    assert goalbox.read(screen(cut, foot=())) == "foot"  # nothing under it: the pane's own end may have cut it
    assert goalbox.read(screen(cut, foot=("a", "b", "c", "d", "e"))) == "foot"
    assert goalbox.read([*cut, "", *goalboxes.composer()]) == "foot"  # words that a session printed, the editor under them


def test_a_dialog_that_pi_cut_above_its_keys_line_is_read_by_its_rows_over_pis_foot():
    """CC-258: seen of a tweak at 108x87 under the goal's panel, and of a draft under four lines of an extension's."""
    whole = dialog(auditor=None, pointer=2)[:-1]
    assert whole[-1] == HINT and whole[-2] == ""
    for cut in (whole[:-1], whole[:-2]):  # the blank line over the keys' line, or not even that
        assert goalbox.read(screen(cut)) == Box("goal", 2, None)
        assert goalbox.read(screen(cut, foot=("~/proj",))) == Box("goal", 2, None)
        assert goalbox.read(screen(cut, foot=())) == "hint"  # nothing under it
        assert goalbox.read(screen(cut, foot=("a", "b", "c", "d", "e"))) == "foot"
        assert goalbox.read([*cut, *goalboxes.composer()]) in ("hint", "foot")  # printed words, the editor under them
        assert goalbox.read(screen([*cut, " j/k navigate \u2022 Enter select"])) == "hint"  # other keys
    assert goalbox.read(screen(whole[:-3])) == "hint"  # the last row cut off as well


def test_a_short_rule_is_no_rule():
    short = [RULE * (goalbox.RULE_LEAST - 1) if line == RULE * 120 else line for line in dialog()]
    assert goalbox.read(screen(short)) == "head"
    least = [RULE * goalbox.RULE_LEAST if line == RULE * 120 else line for line in dialog()]
    assert goalbox.read(screen(least)) == Box("goal", 1, True)


def test_an_older_header_above_does_not_stand_for_the_dialog():
    """Words of the session's own above the dialog, a header and rows among them, are not the dialog: the last
    header is, and what is under the last hint."""
    stale = [RULE * 120, " Confirm Sisyphus Goal Draft", *rows(3), ""]
    assert goalbox.read(screen(dialog("goal", 2, True), above=tuple(stale))) == Box("goal", 2, True)
    said = (" Confirm Sisyphus Goal Draft", *rows(3), "")  # with no rule over it: no header at all
    assert goalbox.read(screen(dialog("goal", 2, True), above=said)) == Box("goal", 2, True)


def test_a_dialog_drawn_above_the_editor_is_refused():
    """A whole dialog in the transcript, the editor under it, is words that a session printed: no dialog."""
    assert goalbox.read([*dialog(), "", *goalboxes.composer()]) == "foot"
