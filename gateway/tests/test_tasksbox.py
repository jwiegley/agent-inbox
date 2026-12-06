"""pi-goal-x's task list confirmation as a screen shows it (`executors.tasksbox`; C8.27), held line for line to
the captures of a real one (`fixtures/goal_dialogs.json`: pi-goal-x 0.35.6 in Pi 1.8.0, two sizes of pane)."""
import pytest

from agent_inbox.executors import tasksbox
from agent_inbox.executors.tasksbox import CONFIRM, KEEP, Box, read
from tests.goalpanes import PANES, screen

BODY = ("[ ] t1: Write the index page", "[ ] t2: Run the fixture's checks", "  [ ] t2a: Check the links")
SIZES = tuple(PANES)


@pytest.mark.parametrize("size", SIZES)
def test_the_dialog_is_read_with_its_list_and_its_pointer(size):
    assert read(screen("tasks-open", size)) == Box(CONFIRM, BODY, 0, False)
    assert read(screen("tasks-down", size)) == Box(KEEP, BODY, 0, False)
    assert read(screen("tasks-down-down", size)) == Box(CONFIRM, BODY, 0, False)      # it goes round
    assert read(screen("tasks-up", size)) == Box(KEEP, BODY, 0, False)
    assert read(screen("tasks-kept", size)) == Box(CONFIRM, BODY, 0, True)            # with block_completion


def test_a_long_list_is_read_with_how_many_lines_it_leaves_out():
    box = read(screen("tasks-confirmed-then-long"))
    assert box == Box(CONFIRM, tuple(f"[ ] t{n}: Made-up step {n} of the fixture's plan" for n in range(1, 15)), 16,
                      False)


def test_a_dialog_that_a_short_pane_cut_is_not_whole():
    assert read(screen("tasks-confirmed-then-long", "80x30")) == "frame"              # its rows are not there


@pytest.mark.parametrize("size", SIZES)
@pytest.mark.parametrize("name", ["fresh", "one-open", "many-open", "many-submit", "bare-open", "tasks-escaped",
                                  "cancelled"])
def test_a_screen_with_no_such_dialog_shows_none(size, name):
    assert read(screen(name, size)) is None and tasksbox.read_box(screen(name, size)) is None


def changed(lines, old, new):
    at = [index for index, line in enumerate(lines) if old in line]
    assert len(at) == 1, (old, len(at))
    return [*lines[:at[0]], *([lines[at[0]].replace(old, new)] if new is not None else []), *lines[at[0] + 1:]]


def test_a_dialog_that_is_not_whole_is_named_by_why():
    drawn = screen("tasks-open")
    assert read(changed(drawn, "Task list confirmation", "Task list confirmed?  ")) == "title"
    unpointed = changed(drawn, "\u25b8 Confirm task list", "  Confirm task list")
    assert read(unpointed) == "rows"                                                  # a description under no pointer
    assert read(changed(unpointed, "Replace the current task list with this structure.", None)) == "pointer"
    assert read(changed(drawn, "  Keep current tasks", "\u25b8 Keep current tasks")) == "rows"  # a pointer with none
    both = changed(drawn, "  Keep current tasks", "\u25b8 Keep current tasks")
    at = next(index for index, line in enumerate(both) if "\u25b8 Keep current tasks" in line)
    under = screen("tasks-down")[at]                                                  # where that one drew it
    assert "Leave the existing task list unchanged." in under
    assert read([*both[:at + 1], under, *both[at + 1:]]) == "pointer"                 # two pointers
    assert read(changed(drawn, "  Keep current tasks", "  Keep the old tasks")) == "rows"
    assert read(changed(drawn, "\u25b8 Confirm task list", "\u25b8 Confirm the list ")) == "rows"
    assert read(changed(drawn, "Replace the current task list with this structure.",
                        "Remove the current task list and its structure.   ")) == "rows"
    keys = "Enter to select  \u00b7  \u2191\u2193 to navigate"
    assert read(changed(drawn, keys, "x to select  \u00b7  jk to navigate".ljust(len(keys)))) == "hint"
    assert read(changed(drawn, "Proposed task list:", "Another task list: ")) == "body"
    assert read(changed(drawn, "\u2514" + "\u2500" * 20, None)) == "frame"              # no bottom
    assert read(changed(drawn, "[ ] t1: Write the index page", None)) == Box(CONFIRM, BODY[1:], 0, False)
    cut = [line[:60] for line in drawn]                                               # the pane's right side gone
    assert read(cut) is None
    short = changed(drawn, "[ ] t2: Run the fixture's checks", None)
    assert isinstance(read(short), Box)
    one = next(index for index, line in enumerate(drawn) if "[ ] t2: Run the fixture's checks" in line)
    assert read([*drawn[:one], drawn[one][:40], *drawn[one + 1:]]) == "frame"         # one line of it with no sides
    whole = "Replace the current task list with this structure."
    assert read(changed(drawn, whole, "Remove the curr\u2026".ljust(len(whole)))) == "rows"      # cut, and not its own
    assert isinstance(read(changed(drawn, whole, "Replace the curr\u2026".ljust(len(whole)))), Box)
    half = [line if "\u250c" in line else line[:70] for line in drawn]
    assert read(half) == "frame"
    assert tasksbox.read_box(half) is None and tasksbox.read_box(drawn) == read(drawn)


def test_the_description_under_the_pointed_row_may_be_cut_and_must_be_its_own():
    narrow = screen("tasks-open", "80x30")
    assert any("with this str\u2026" in line for line in narrow) and isinstance(read(narrow), Box)
    assert read(changed(screen("tasks-down"), "Leave the existing task list unchanged.",
                        "Replace the current task list with this")) == "rows"
