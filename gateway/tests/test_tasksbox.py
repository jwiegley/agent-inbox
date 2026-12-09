"""pi-goal-x's task list confirmation as a screen shows it (`executors.tasksbox`; C8.29), held line for line to
the captures of a real one (`fixtures/goal_dialogs.json`: pi-goal-x 0.35.6 in Pi 1.8.0, two sizes of pane), and
to those of the build that hera installs since 2026-12-06, which draws it a page at a time
(`fixtures/goal_tasks_paged.json`; CC-171)."""
import pytest

from agent_inbox.executors import tasksbox
from agent_inbox.executors.tasksbox import CONFIRM, KEEP, Box, read
from tests.goalpanes import PAGED, PANES, paged, screen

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


# The paged drawing (CC-171): a page of four lines of the review at a time, its number and their count in the title.

FIRST = ("Current completion gate: disab", "led", "", "Proposed completion gate: disa")
SECOND = ("bled", '- "t1": "Write the index page"', '- "t2": "Run the fixture\'s che', 'cks"')
THIRD = ('  - "t2a": "Check the links"',)


@pytest.mark.parametrize("size", tuple(PAGED))
def test_a_page_is_read_with_its_number_its_lines_and_its_pointer(size):
    assert read(paged("first-1", size)) == Box(CONFIRM, FIRST, 0, False, 1, 3)
    assert read(paged("first-1-down", size)) == Box(KEEP, FIRST, 0, False, 1, 3)
    assert read(paged("first-2", size)) == Box(CONFIRM, SECOND, 0, False, 2, 3)
    assert read(paged("first-3", size)) == Box(CONFIRM, THIRD, 0, False, 3, 3)
    assert read(paged("first-3-down", size)) == Box(KEEP, THIRD, 0, False, 3, 3)
    assert read(paged("long-18", size)).pages == 18 and read(paged("long-1", size)).page == 1
    assert tasksbox.read_box(paged("first-2", size)) == read(paged("first-2", size))
    assert [read(paged(name, size)).last for name in ("first-1", "first-2", "first-3")] == [False, False, True]
    assert read(screen("tasks-open", size)).page is None and read(screen("tasks-open", size)).last is None


def test_the_pointer_goes_round_on_a_page_as_in_the_whole_list():
    assert read(paged("first-1-down-down")) == Box(CONFIRM, FIRST, 0, False, 1, 3)
    assert read(paged("first-1-up")) == Box(KEEP, FIRST, 0, False, 1, 3)


def test_a_line_keeps_the_spaces_that_it_begins_with_and_a_wide_character_takes_two_columns():
    assert read(paged("long-1")).body == (
        "Current completion gate: enabl", "ed", '- "t1": "Write the index page"', ' [complete] evidence: "written')
    assert read(paged("allwide-3")).body == (
        '- "w2": "Caf\u00e9 page \u2014 check the', ' accents\u2026" (lightweight)',
        '  - "w2a": "\u6f22\u5b57\u306e\u30da\u30fc\u30b8\u3092\u78ba\u304b', '\u3081\u308b fixture page"')
    assert read(paged("allwide-4")).body == (
        '- "w3": "Mark it done \u2705 and s', 'ay \\"so\\" with a back\\\\slash"', '- "w4": "A  title   with    ru',
        "ns     of      spaces       in")
    assert read(paged("allwide-5")).body == ('        it         here"',)


def test_a_character_of_no_width_takes_no_column_wherever_it_stands():
    drawn = paged("allwide-3")
    marked = [line.replace("Caf\u00e9", "Cafe\u0301") for line in drawn]        # the accent as a mark of its own
    assert marked != drawn and read(marked).body[0] == '- "w2": "Cafe\u0301 page \u2014 check the'
    assert read(["\u200b" + line for line in drawn]) == read(drawn)            # at a line's beginning, before any other
    after = [line.replace("\u78ba\u304b", "\u78ba\u304b\u200d") for line in drawn]   # and after a wide character
    assert after != drawn and read(after).body[2].endswith("\u78ba\u304b\u200d")


def test_a_pane_of_the_least_size_shows_a_page_whole_and_a_smaller_one_no_dialog():
    assert read(paged("small-pane", "50x18")) == Box(CONFIRM, FIRST, 0, False, 1, 3)
    assert read(paged("small-pane", "80x17")) is None and read(paged("small-pane", "49x30")) is None


@pytest.mark.parametrize("name", ["fresh", "first-kept", "long-escaped", "allwide-confirmed"])
def test_a_screen_after_the_last_page_shows_none_or_the_next_calls_first_page(name):
    found = read(paged(name))
    assert found is None or (isinstance(found, Box) and found.page == 1), name
    assert read(paged("fresh")) is None and read(paged("allwide-confirmed")) is None


def test_a_page_that_is_not_whole_is_named_by_why():
    first, last = paged("first-1"), paged("first-3")
    for title in ("(0/3)", "(4/3)", "(1/0)", "(01/3)", "(1/03)", "(1 of 3)", "(1/3)x", "1/3"):
        assert read(changed(first, "Task list confirmation (1/3)" + " " * 6,
                            f"Task list confirmation {title}".ljust(34))) == "title", title
    assert read(changed(first, "\u25b8 Next page" + " " * 8, "\u25b8 Confirm task list")) == "rows"   # before the last
    assert read(changed(last, "\u25b8 Confirm task list", "\u25b8 Next page" + " " * 8)) == "rows"    # the last page
    assert read(changed(first, "Continue reviewing the task changes." + " " * 14,
                        "Replace the current task list with this structure.")) == "rows"      # the other row's words
    assert read(changed(first, "Proposed completion gate: disa", None)) == "body"            # three lines, not the last
    assert read(changed(last, '  - "t2a": "Check the links"', None)) == "body"                # the last page, and none
    five = next(index for index, line in enumerate(first) if "Proposed completion gate: disa" in line)
    assert read([*first[:five], first[five], *first[five:]]) == "body"                         # five lines
    only = next(index for index, line in enumerate(last) if '  - "t2a": "Check the links"' in line)
    assert isinstance(read([*last[:only], *[last[only]] * 4, *last[only + 1:]]), Box)          # four on the last page
    assert read([*last[:only], *[last[only]] * 5, *last[only + 1:]]) == "body"                 # and never five
    assert read(changed(first, "  Keep current tasks", "\u25b8 Keep current tasks")) == "rows"
    assert read(changed(first, "\u25b8 Next page", "  Next page")) == "rows"                 # a description, no pointer
    keys = "Enter to select  \u00b7  \u2191\u2193 to navigate"
    assert read(changed(first, keys, "x to select  \u00b7  jk to navigate".ljust(len(keys)))) == "hint"
    assert read(changed(first, "\u2514" + "\u2500" * 20, None)) == "frame"
    other = '  - "t2b": "Check the rest" '.ljust(28)
    assert isinstance(read(changed(last, '  - "t2a": "Check the links"', other)), Box)
    whole = paged("first-2")
    assert read(changed(whole, 'cks"', None)) == "body" and isinstance(read(whole), Box)
