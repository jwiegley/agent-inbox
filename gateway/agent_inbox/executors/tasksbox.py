"""pi-goal-x's task list confirmation, read from a screen's lines (the contracts' C8.27; CC-159): the dialog that
its tool `set_goal_tasks` opens in a Pi session, in which the user lets a new task list replace the goal's or
keeps the one it has. Read as pi-goal-x 0.35.6 draws it in a Pi 1.8.0 pane, from real captures
(`tests/fixtures/goal_dialogs.json`) and its source (`goal-task-confirmation.ts`, `widgets/choice-dialog.ts`), and
held to the captures line for line (`tests.test_tasksbox`).

**What is drawn.** A box of its own border in the middle of the pane, over whatever the pane showed there, of
four parts with a rule between them: the title, TITLE; the proposal, its head HEAD, or HEAD_GATED for a list
that must be done before the goal completes, a blank line, and the tasks, a line each, a subtask indented under
its task, of which the box shows the first BODY_MOST lines of the proposal and then how many it leaves out
(MORE); the two rows, ROWS, the pointer before one of them and that row's description under it; and the line of
the keys, which begins KEYS and may be cut.

**What is refused.** `read` gives the box only where the screen shows it whole: its top border, every line of
it between its two sides at the same columns, its four parts, its bottom border; the title; the head; the two
rows as ROWS has them with the pointer on exactly one, and under that one its own description or the beginning
of it; the keys' line beginning with the default keys. Anything else under such a top border is named by why
it is not whole: `frame`, `title`, `body`, `rows`, `pointer`, `hint`. A screen with no such border shows none,
None. Whose list the box holds is the caller's to tell, by the call's own tasks (`readers.goaldialogs`).
"""
import re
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


@dataclass(frozen=True)
class Box:
    """The dialog as a screen shows it whole: `pointer`, the row that is pointed, CONFIRM or KEEP; `body`, the
    proposal's lines after its head, as drawn, a cut one ending in CUT; `more`, how many lines of the proposal
    the box says it leaves out; `gate`, whether the head says that the list must be done before the goal
    completes."""
    pointer: int
    body: tuple[str, ...]
    more: int
    gate: bool

    def highlighted(self) -> int:
        """The row that the pointer is on, as every box of the native executors says it."""
        return self.pointer


def _parts(lines: list[str]) -> list[list[str]] | None:
    """The box's parts under its last top border, each the text between its two sides, a line each; None for a
    screen with no such border, and an empty list for a box that is not whole."""
    tops = [(at, found) for at, line in enumerate(lines) for found in [TOP.search(line)] if found is not None]
    if not tops:
        return None
    at, found = tops[-1]
    left, right = found.start(), found.end() - 1
    rule = LEFT + RULE * (right - left - 1) + RIGHT
    parts: list[list[str]] = [[]]
    for line in lines[at + 1:]:
        cut = line[left:right + 1]
        if cut == BOTTOM_LEFT + RULE * (right - left - 1) + BOTTOM_RIGHT:
            return parts
        if cut == rule:
            parts.append([])
        elif len(cut) == right - left + 1 and cut[0] == SIDE and cut[-1] == SIDE:
            parts[-1].append(cut[1:-1].rstrip())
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
    if title != [PAD + TITLE]:
        return "title"
    if len(body) < 2 or body[0] not in (PAD + HEAD, PAD + HEAD_GATED) or body[1] \
            or not all(line.startswith(PAD) for line in body[2:]):
        return "body"
    listed, more = [line[len(PAD):] for line in body[2:]], 0
    left_out = MORE.fullmatch(listed[-1]) if listed else None
    if left_out is not None:
        listed, more = listed[:-1], int(left_out[1])
    pointed, at = [], 0
    for number, label in enumerate(ROWS, 1):
        if at < len(rows) and rows[at] == PAD + POINTER + label:
            pointed.append(number)
            if at + 1 >= len(rows) or not rows[at + 1].startswith(PAD * 3) \
                    or not _own(rows[at + 1][len(PAD * 3):], DESCRIPTIONS[number - 1]):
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
    return Box(pointed[0], tuple(listed), more, body[0] == PAD + HEAD_GATED)


def read_box(lines: list[str]) -> Box | None:
    """The dialog that `lines` show whole, for `executors.native.box_on`; None for none and for one not whole."""
    found = read(lines)
    return found if isinstance(found, Box) else None
