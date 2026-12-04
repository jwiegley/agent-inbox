"""Claude Code's rate-limit options menu, read from a screen's lines (the contracts' C8.24): held to real captures
(`tests/fixtures/limit_menu.json`), line for line."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors import limitbox
from agent_inbox.executors.limitbox import Box, read, read_box

SCREENS = json.loads((Path(__file__).parent / "fixtures" / "limit_menu.json").read_text())
HEIGHT = 44  # the lines of the pane that the captures were taken in


def pane(capture, height=HEIGHT):
    """A pane of `height` lines with `capture` at its foot, as Claude Code draws its dialog there."""
    return [""] * (height - len(capture)) + list(capture)


SCRATCH, LIMIT, TRUST, PROMPT = (pane(SCREENS[name]) for name in ("scratch", "limit", "trust", "prompt"))
NARROW_40, NARROW_30, SHORT_16, SHORT_7 = (SCREENS[name] for name in ("narrow-40", "narrow-30", "short-16", "short-7"))
STOP, WAIT, FUNDS = ("Stop and wait for limit to reset", "Wait here, then continue automatically at Dec 8 at 6pm",
                     "Add funds to continue with usage credits")


def pointed(screen, number):
    """`screen` with its pointer on the row `number`: as the dialog draws a row that is pointed and one that is not."""
    out = []
    for line in screen:
        row = limitbox._ROW.fullmatch(line)
        if row is not None:
            line = f"  {limitbox.POINTER if int(row[2]) == number else ' '} {row[2]}. {row[3]}"
        out.append(line)
    return out


def test_the_menu_of_a_session_at_its_limit_is_read_whole():
    assert read(LIMIT) == Box("What do you want to do?", (STOP, WAIT, FUNDS), 1)
    assert read(pointed(LIMIT, 3)) == Box("What do you want to do?", (STOP, WAIT, FUNDS), 3)
    assert read(LIMIT).highlighted() == 1 and read_box(LIMIT) == read(LIMIT)


def test_the_real_capture_of_the_menu_is_read_whole():
    box = read(SCRATCH)
    assert isinstance(box, Box) and box.title == "What do you want to do?" and box.pointer == 1
    assert box.rows[0] == STOP and len(box.rows) == 2
    assert read([line + "   " for line in SCRATCH]) == box          # as tmux pads a line, or does not
    assert read(["a session's own words", "", *SCRATCH]) == box     # what stands above the rule is not read


def test_a_narrow_panes_menu_is_not_whole_and_is_never_no_menu():
    assert read(pane(NARROW_40)) == "rows"                           # its rows wrap
    assert read(pane(NARROW_30)) == "foot"                           # and its foot too: a menu all the same
    assert read_box(pane(NARROW_30)) is None
    assert read(pane(NARROW_30[1:])) == "foot" and read(pane(NARROW_30[-2:])) == "foot"   # with its rule out of sight
    assert read(["  Enter to the room.", *PROMPT]) is None           # a session's own words, far above the foot


def test_a_short_panes_menu_is_not_whole_though_its_frame_is():
    assert len(SHORT_16) == 16 and read(SHORT_16) == "short"         # the real one: one row of two, and no sign of it
    assert read(SHORT_7) == "foot"                                   # the foot cut off: a menu all the same
    assert read(pane(SHORT_16[10:], 17)) == Box("What do you want to do?", (STOP,), 1)   # one row, room for two


@pytest.mark.parametrize("capture, rows, least", [("limit", 3, 34), ("scratch", 2, 26)])
def test_a_menu_is_whole_only_in_a_pane_that_would_show_one_row_more(capture, rows, least):
    """The real menu showed both of its two rows from 17 lines up and one below: 8.5 lines of pane a row."""
    menu = SCREENS[capture][-(rows + 5):]
    assert len(read(pane(menu, least)).rows) == rows and read(pane(menu, least - 1)) == "short"
    assert limitbox.LINES_FOR_TWO == 17


def test_another_dialog_and_no_dialog_are_none():
    assert read(TRUST) is None and read(PROMPT) is None and read([]) is None and read(["", ""]) is None
    assert read_box(TRUST) is None


@pytest.mark.parametrize("change, why", [
    (lambda s: [line for line in s if set(line) != {limitbox.RULE}], "head"),            # no rule over the title
    (lambda s: [("\u2594" * 12 if set(line) == {limitbox.RULE} else line) for line in s], "head"),   # too short a rule
    (lambda s: [line for line in s if "What do you" not in line], "head"),               # no title under it
    (lambda s: [*s, "  more of the pane"], "foot"),                                      # something under the foot
    (lambda s: [("    2. Stop" if line.startswith("    3.") else line) for line in s], "rows"),   # out of order
    (lambda s: [("       and its second line" if line.startswith("    3.") else line) for line in s], "rows"),
    (lambda s: [line for line in s if ". " not in line or "What" in line], "rows"),      # no row at all
    (lambda s: [line.replace(limitbox.POINTER, " ") for line in s], "pointer"),          # no row pointed
    (lambda s: [("  " + limitbox.POINTER + line[3:] if line.startswith("    2.") else line) for line in s], "pointer"),
    (lambda s: s[1:-6] + ["  A title", "x"] + s[-6:], "frame"),                           # a line under the title
    (lambda s: [(" " + line if "What do you" in line else line) for line in s], "frame"),   # a title out of its place
    (lambda s: [""] * 100 + s[:-2] + [f"    {n}. Another row" for n in range(4, 14)] + s[-2:], "rows"),   # too many
])
def test_a_menu_that_is_not_whole_says_why(change, why):
    assert read(change(LIMIT)) == why and read_box(change(LIMIT)) is None


def test_the_frame_reads_any_title_and_the_caller_holds_it_to_its_own():
    other = [("  Your trial has ended" if "What do you" in line else line) for line in LIMIT]
    assert read(other).title == "Your trial has ended" and limitbox.TITLE == "What do you want to do?"
