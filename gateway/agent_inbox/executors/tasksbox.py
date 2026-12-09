"""pi-goal-x's task list confirmation, read from a screen's lines (the contracts' C8.29; CC-159): the dialog that
its tool `set_goal_tasks` opens in a Pi session, in which the user lets a new task list replace the goal's or
keeps the one it has. Read as pi-goal-x 0.35.6 draws it in a Pi 1.8.0 pane, from real captures
(`tests/fixtures/goal_dialogs.json`) and its source (`goal-task-confirmation.ts`, `widgets/choice-dialog.ts`), and
held to the captures line for line (`tests.test_tasksbox`); and as the build of 0.35.6 that hera installs since
2026-12-06 draws it, a page at a time (CC-171; "A page", below).

**What is drawn.** A box of its own border in the middle of the pane, over whatever the pane showed there, of
four parts with a rule between them: the title, TITLE; the proposal, its head HEAD, or HEAD_GATED for a list
that must be done before the goal completes, a blank line, and the tasks, a line each, a subtask indented under
its task, of which the box shows the first BODY_MOST lines of the proposal and then how many it leaves out
(MORE); the two rows, ROWS, the pointer before one of them and that row's description under it; and the line of
the keys, which begins KEYS and may be cut.

**A page** (CC-171). nix-config's patches of pi-goal-x 0.35.6 make the confirmation a review that hides no line:
the text of the review, the goal's own list with its progress and then the proposed one, is wrapped at 30
columns and shown PAGE_LINES lines at a time, a dialog a page, one after another. A page is the same box with
three differences. Its title ends with its number and the pages' count, `(2/5)`. Its second part is the page's
own lines and nothing else: PAGE_LINES of them on every page but the last, which has one at the least; no head,
no blank line under one, none left out, and none ever cut. And on every page but the last the first row is NEXT,
with NEXT_DESCRIPTION under it while it is pointed: Enter on it opens the next page, its pointer on its first
row again; the last page has the two rows of ROWS. `Keep current tasks` on any page keeps the list. The build
opens no dialog in a pane of fewer than 18 rows or 50 columns: its tool answers at once that the list is kept
(captured: `fixtures/goal_tasks_paged.json`, under `small`).

**Columns, not characters.** A line of the box is cut at the columns of its border, and a character that takes
two columns of the pane, an ideograph or an emoji, is one character of the screen's line: so every line is laid
out a column at a time first (`_cells`), a wide character's second column empty and a character of no width with
the one before it, by `unicodedata`'s word of each.

**What is refused.** `read` gives the box only where the screen shows it whole: its top border, every line of
it between its two sides at the same columns, its four parts, its bottom border; the title; the head; the two
rows as ROWS has them with the pointer on exactly one, and under that one its own description or the beginning
of it; the keys' line beginning with the default keys. For a page: a number from 1 to the count, the lines'
count that the page's place allows, and the first row that it allows. Anything else under such a top border is
named by why it is not whole: `frame`, `title`, `body`, `rows`, `pointer`, `hint`. A screen with no such border
shows none, None. Whose list the box holds is the caller's to tell, by the call's own tasks
(`readers.goaldialogs`).
"""
import re
import unicodedata
from dataclasses import dataclass

TOP = re.compile("\u250c(\u2500{20,})\u2510")
SIDE, LEFT, RIGHT, RULE, BOTTOM_LEFT, BOTTOM_RIGHT = "\u2502", "\u251c", "\u2524", "\u2500", "\u2514", "\u2518"
PAD = "  "
TITLE = "Task list confirmation"
HEAD, HEAD_GATED = "Proposed task list:", "Proposed task list (blockCompletion enabled):"
ROWS = ("Confirm task list", "Keep current tasks")  # the two rows, in the dialog's order: each is its number, from 1
CONFIRM, KEEP = 1, 2
DESCRIPTIONS = ("Replace the current task list with this structure.", "Leave the existing task list unchanged.")
POINTER, UNPOINTED = "\u25b8 ", "  "
KEYS = "Enter to select  \u00b7  \u2191\u2193 to navigate"  # what the default keys' line begins with
CUT = "\u2026"
MORE = re.compile(r"\+([1-9][0-9]*) more lines?")
BODY_MOST = 16  # the lines of the proposal that the box shows, its head and the blank line under it among them
# A page of the review (the module's "A page"): the title's end, the first row of a page that is not the last with
# its description, and the lines of a page
TITLE_PAGE = re.compile(re.escape(TITLE) + r" \(([1-9][0-9]*)/([1-9][0-9]*)\)")
NEXT, NEXT_DESCRIPTION = "Next page", "Continue reviewing the task changes."
PAGE_LINES = 4
FILL = "\x00"  # the second column of a character that takes two, where a line is searched a column a character


@dataclass(frozen=True)
class Box:
    """The dialog as a screen shows it whole: `pointer`, the row that is pointed, CONFIRM or KEEP; `body`, the
    proposal's lines after its head, as drawn, a cut one ending in CUT; `more`, how many lines of the proposal
    the box says it leaves out; `gate`, whether the head says that the list must be done before the goal
    completes. For a page of the review (the module's "A page"): `page`, its number from 1, and `pages`, their
    count; `body`, the page's own lines, a blank one empty; and no `more` and no `gate`, which a page's own lines
    say or do not."""
    pointer: int
    body: tuple[str, ...]
    more: int
    gate: bool
    page: int | None = None
    pages: int | None = None

    def highlighted(self) -> int:
        """The row that the pointer is on, as every box of the native executors says it."""
        return self.pointer

    @property
    def last(self) -> bool | None:
        """Whether this page is the review's last, whose first row confirms the list; None for the whole list's
        dialog, which is no page."""
        return None if self.page is None else self.page == self.pages


def rows_of(last: bool | None) -> tuple[tuple[str, str], tuple[str, str]]:
    """The dialog's two rows, each with its description: of a page that is not the last (`last` False), NEXT and
    `Keep current tasks`; of the last page and of the whole list's dialog, ROWS."""
    confirm = (NEXT, NEXT_DESCRIPTION) if last is False else (ROWS[0], DESCRIPTIONS[0])
    return confirm, (ROWS[1], DESCRIPTIONS[1])


def _cells(line: str) -> list[str]:
    """`line` a column at a time (the module's "Columns, not characters"): each character at its column, the
    second column of one that takes two empty, and one of no width with the character before it."""
    if line.isascii():
        return list(line)
    cells: list[str] = []
    for char in line:
        if unicodedata.combining(char) or unicodedata.category(char) in ("Mn", "Me", "Cf"):
            if cells:
                cells[-1] += char
        elif unicodedata.east_asian_width(char) in ("W", "F"):
            cells.extend((char, ""))
        else:
            cells.append(char)
    return cells


def _parts(lines: list[str]) -> list[list[str]] | None:
    """The box's parts under its last top border, each the text between its two sides, a line each; None for a
    screen with no such border, and an empty list for a box that is not whole. The sides are found by their
    columns (`_cells`)."""
    drawn = [_cells(line) for line in lines]
    flat = ["".join(cell[:1] or FILL for cell in cells) for cells in drawn]  # a column a character
    tops = [(at, found) for at, line in enumerate(flat) for found in [TOP.search(line)] if found is not None]
    if not tops:
        return None
    at, found = tops[-1]
    left, right = found.start(), found.end() - 1
    rule = LEFT + RULE * (right - left - 1) + RIGHT
    parts: list[list[str]] = [[]]
    for cells, line in zip(drawn[at + 1:], flat[at + 1:]):
        cut = line[left:right + 1]
        if cut == BOTTOM_LEFT + RULE * (right - left - 1) + BOTTOM_RIGHT:
            return parts
        if cut == rule:
            parts.append([])
        elif len(cut) == right - left + 1 and cut[0] == SIDE and cut[-1] == SIDE:
            parts[-1].append("".join(cells[left + 1:right]).rstrip())
        else:
            return []
    return []


def _own(shown: str, whole: str) -> bool:
    """Whether `shown` is `whole`, or the beginning of it where the box cut it."""
    return shown == whole or (shown.endswith(CUT) and len(shown) > 1 and whole.startswith(shown[:-1]))


def read(lines: list[str]) -> Box | str | None:
    """What `lines`, a screen's, show of the dialog: the box where it is whole (the module's docstring); why it
    is not, where a top border of one is there; None where none is."""
    parts = _parts([line.rstrip() for line in lines])
    if parts is None:
        return None
    if len(parts) != 4:
        return "frame"
    title, body, rows, keys = parts
    page = pages = None
    if title != [PAD + TITLE]:
        numbered = TITLE_PAGE.fullmatch(title[0][len(PAD):]) if len(title) == 1 and title[0].startswith(PAD) else None
        if numbered is None or int(numbered[1]) > int(numbered[2]):
            return "title"
        page, pages = int(numbered[1]), int(numbered[2])
    if page is not None:  # a page's own lines: four of them, or on the last page one to four
        if not 1 <= len(body) <= PAGE_LINES or (page < pages and len(body) != PAGE_LINES) \
                or not all(not line or line.startswith(PAD) for line in body):
            return "body"
        listed, more, gate = [line[len(PAD):] for line in body], 0, False
    else:
        if len(body) < 2 or body[0] not in (PAD + HEAD, PAD + HEAD_GATED) or body[1] \
                or not all(line.startswith(PAD) for line in body[2:]):
            return "body"
        listed, more, gate = [line[len(PAD):] for line in body[2:]], 0, body[0] == PAD + HEAD_GATED
        left_out = MORE.fullmatch(listed[-1]) if listed else None
        if left_out is not None:
            listed, more = listed[:-1], int(left_out[1])
    pointed, at = [], 0
    for number, (label, description) in enumerate(rows_of(None if page is None else page == pages), 1):
        if at < len(rows) and rows[at] == PAD + POINTER + label:
            pointed.append(number)
            if at + 1 >= len(rows) or not rows[at + 1].startswith(PAD * 3) \
                    or not _own(rows[at + 1][len(PAD * 3):], description):
                return "rows"
            at += 2
        elif at < len(rows) and rows[at] == PAD + UNPOINTED + label:
            at += 1
        else:
            return "rows"
    if at != len(rows):
        return "rows"
    if len(pointed) != 1:
        return "pointer"
    if len(keys) != 1 or not keys[0].startswith(PAD + KEYS):
        return "hint"
    return Box(pointed[0], tuple(listed), more, gate, page, pages)


def read_box(lines: list[str]) -> Box | None:
    """The dialog that `lines` show whole, for `executors.native.box_on`; None for none and for one not whole."""
    found = read(lines)
    return found if isinstance(found, Box) else None
