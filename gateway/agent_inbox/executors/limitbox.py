"""Claude Code's rate-limit options menu, read from a screen's lines (the contracts' C8.24): the dialog in which a
session that has hit its usage limit asks what to do, and that `/rate-limit-options` opens. Read as Claude Code
2.1.333 draws it at the foot of a pane, from real captures (`tests/fixtures/limit_menu.json`), and held to them
line for line (`tests.test_limitbox`). It reads; it detects nothing: whether a session is at its limit is its own
transcript's to say (`readers.claudenative`).

**What is drawn**, in place of the session's prompt, and so the last thing on the screen:

- a rule across the pane, a line of RULE alone;
- the title, two spaces and its words (TITLE for this menu; the dialog is a frame that Claude Code uses for
  others too, with other titles);
- a blank line; a row for each choice, `  <pointer> <number>. <label>`, the pointer POINTER on the pointed row
  and a space on the others, numbered from 1; a blank line;
- the foot, FOOT.

A row that cannot be chosen is drawn as any other, in another colour, which a capture's text does not hold, and
the pointer can stand on it. The rows are made when the menu opens: which there are, their order and their
words differ from one limit to the next, so they are read as drawn and never assumed.

**What is refused.** `read` gives the box only where the screen shows the dialog whole: the rule, the title under
it, nothing between the title and the rows but one blank line, rows numbered in their order with the pointer on
exactly one, the foot, and nothing under the foot. A part of one is named by why it is not whole: `head`,
`frame`, `rows`, `pointer`, `foot`, `short`. A screen with no foot of this frame's, no start of one among its
last lines and no rule of the frame's shows no such dialog, None: another dialog's foot is indented otherwise,
as the folder trust prompt's is.

**A narrow pane and a short one**, as a real menu was seen in each on 2026-12-04. In a narrow pane the rows wrap
(`rows`), and in one narrower than the foot the foot wraps too: the start of a foot among the screen's last lines is a menu
that is not whole (`foot`), never no menu. In a short pane the foot is cut off first, and the rule that stands
with no foot under it is the same (`foot`). And **a pane that is merely short shows fewer rows than the menu
has, under a frame that is whole, with nothing that says so**: a menu of two rows showed both in a pane of 17
lines and more, LINES_FOR_TWO, and the first alone in one of 16 and fewer. How it cuts a longer menu was not
seen. So a box of n rows is whole only in a pane that would show one row more by that measure, taken as lines
in proportion to rows: a pane of at least LINES_FOR_TWO lines for every two of n + 1 rows, which is 26 lines
for a menu of two rows and 34 for one of three. Under that it is `short`. The screen read must therefore be the
pane's whole, each of its lines.

**A digit is never sent to this dialog** (`executors.nativelimit`): it chooses its row and confirms at once.
"""
import re
from dataclasses import dataclass

RULE = "\u2594"
RULE_LEAST = 20  # a rule is a line of RULE alone, this long at the least
TITLE = "What do you want to do?"  # the title of the rate-limit options menu
POINTER = "\u276f"
FOOT = "  Enter to confirm \u00b7 Esc to cancel"
FOOT_HEAD = "  Enter to"  # how a foot that a narrow pane wrapped begins
FOOT_WITHIN = 3  # and among how many of the screen's last lines that hold anything it is looked for
ROWS_MOST = 12  # the rows of a menu that is read, at the most
LINES_FOR_TWO = 17  # the lines of the shortest pane in which a real menu showed two rows (the module's docstring)
_TITLE = re.compile(r"  (\S.*)")
_ROW = re.compile(rf"  ({POINTER}| ) (\d{{1,2}})\. (\S.*)")


@dataclass(frozen=True)
class Box:
    """The dialog as a screen shows it whole: `title`, its title's words; `rows`, its rows' labels as drawn, in
    their order, the first numbered 1; `pointer`, the number of the row that is pointed."""
    title: str
    rows: tuple[str, ...]
    pointer: int

    def highlighted(self) -> int:
        """The row that the pointer is on, as every box of the native executors says it."""
        return self.pointer


def _rule(line: str) -> bool:
    return len(line) >= RULE_LEAST and set(line) == {RULE}


def read(lines: list[str]) -> Box | str | None:
    """What `lines`, a screen's, show of the dialog: the box where it is whole (the module's docstring); why it
    is not, where a part of one is there; None where none is."""
    lines = [line.rstrip() for line in lines]
    feet = [at for at, line in enumerate(lines) if line == FOOT]
    if not feet:
        last = [line for line in lines if line][-FOOT_WITHIN:]
        cut = any(line.startswith(FOOT_HEAD) for line in last) or any(set(line) == {RULE} for line in lines)
        return "foot" if cut else None
    foot = feet[-1]
    if any(lines[foot + 1:]):
        return "foot"
    at = foot - 1
    if at < 0 or lines[at] != "":
        return "rows"
    rows: list[tuple[bool, int, str]] = []
    at -= 1
    while at >= 0 and (found := _ROW.fullmatch(lines[at])) is not None:
        rows.append((found[1] == POINTER, int(found[2]), found[3]))
        at -= 1
    rows.reverse()
    if not rows or len(rows) > ROWS_MOST or [number for _, number, _ in rows] != list(range(1, len(rows) + 1)):
        return "rows"
    if at < 0 or lines[at] != "":
        return "rows" if at >= 0 and lines[at].startswith("  ") and not _rule(lines[at]) else "frame"
    title = _TITLE.fullmatch(lines[at - 1]) if at >= 1 else None
    if title is None:
        return "head" if at < 1 or not lines[at - 1] or _rule(lines[at - 1]) else "frame"
    if at < 2 or not _rule(lines[at - 2]):
        return "head"
    pointed = [number for is_pointed, number, _ in rows if is_pointed]
    if len(pointed) != 1:
        return "pointer"
    if 2 * len(lines) < LINES_FOR_TWO * (len(rows) + 1):  # a pane that may be showing fewer rows than there are
        return "short"
    return Box(title[1], tuple(label for _, _, label in rows), pointed[0])


def read_box(lines: list[str]) -> Box | None:
    """The dialog that `lines` show whole, for `executors.native.box_on`; None for none and for one not whole."""
    found = read(lines)
    return found if isinstance(found, Box) else None
