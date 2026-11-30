"""pi-ask-user's box as a terminal shows it (the contracts' C8.15): what the gateway reads of a session's screen
before it sends a key to it, and again before it sends Enter. It reads; it detects nothing. Whether a question is
open, and what it asks, is the session's own record's to say (`readers.pinative`); the screen is looked at only to
be sure that the keys about to be sent will land in that question's box, on the row that was meant.

The forms here are pi-ask-user 0.17's own (its `index.ts` and `single-select-layout.ts`), read from its source:

- **The frame** (`BoxBorderTop`, `frameBodyLines`, `BoxBorderBottom`): a top line that begins `TOP`, the frame's
  title `ask_user`; body lines, each between `LEFT` and `RIGHT`; a bottom line from `BOTTOM` to its corner. A batch's
  page has another title, and an overlay's box does not begin its line, so neither is read: each is answered at the
  terminal.
- **The prompt** (`buildPromptLines`): the question's lines, and after them its context or the one line that stands
  for a context folded away.
- **The list** (`WrappedSingleSelectList.buildListLines`, `renderSingleSelectRows`): a line `Filter: ` and what was
  typed, or `type to filter` while nothing was; then a row for each option, `<pointer> <number>. <title>`, the
  pointer an arrow on the highlighted row and a space on the others, a title's later lines and, where the list
  shows them, its description's under it, indented; then, where the call allows them, the row that turns a comment
  on, `[ ]` or the same with a tick, and the row `Type something.`; and, where the rows do not all fit, the
  highlighted one's neighbours alone and a last line `(<row>/<rows>)`. A wide box shows the list at the left of a
  line down the middle (`SPLIT`) and the highlighted option's description at its right, which is not read.

A multi-select list and the editor of a typed answer have no `Filter: ` line, and are not read either.

Every comparison of words is made with all white space taken out of both sides, since the box wraps what it shows
at the width it has (`squeezed`).
"""
import re
from dataclasses import dataclass

from agent_inbox.readers.pinative import Asked

TOP = "\u256d\u2500 ask_user \u2500"  # the top line's beginning: its corner, a rule, the frame's title, a rule
TOP_END = "\u256e"
LEFT, RIGHT = "\u2502 ", " \u2502"  # what a body line stands between
BOTTOM, BOTTOM_END = "\u2570", "\u256f"
SPLIT = " \u2502"  # the line down the middle of a wide box, after the list's column
POINTER = "\u2192"
FILTER = "Filter: "
NO_FILTER = "type to filter"  # what the filter's line shows while nothing was typed
COMMENT = "Add extra context after selection"  # the comment row's label (COMMENT_TOGGLE_LABEL)
FREEFORM = "Type something."  # the typed answer's row
OPENING_MOST = 60  # the characters of a question, white space apart, that its box must begin with
_ROW = re.compile(rf"({POINTER}| ) (\d{{1,2}})\. (.*)")
_SPECIAL = re.compile(rf"({POINTER}| ) {{3}}(\S.*)")
_COMMENT = re.compile(rf"\[( |\u2713)\] {re.escape(COMMENT)}")
_WINDOW = re.compile(r" {2}\((\d+)/(\d+)\)")
_WHITE = re.compile(r"\s+")
# The dialog that an extension of John's Pi puts in the composer's place when a line is entered into a session that
# has sat idle (seen on hera, 2026-11-30; `tests/fixtures/pi_idle.json`): its two lines, and how many lines of Pi's
# own foot may stand under them. Enter there sends the line as it is.
IDLE = re.compile(r"Session idle for (?:\d+[dhms])+; \d+(?:\.\d+)?% context exceeds \d+(?:\.\d+)?%")
IDLE_KEYS = "Enter send \u00b7 c compact + send \u00b7 C new session + send \u00b7 Esc cancel"
IDLE_BELOW_MOST = 4


def squeezed(text: str) -> str:
    """`text` with all its white space taken out: what two renderings of the same words have in common, however
    each wraps them."""
    return _WHITE.sub("", text)


@dataclass(frozen=True)
class Row:
    """One row of the list: `number`, an option's, as the box numbers it, or None for the comment's row and the
    typed answer's; `text`, its words squeezed, the title's and under it the description's where the list shows
    one; and whether the pointer is on it."""
    number: int | None
    text: str
    selected: bool


@dataclass(frozen=True)
class Box:
    """The single-select box on a screen: `prompt`, the words above its list, squeezed, which begin with its
    question's; `query`, what its filter holds, empty while nothing was typed; `rows`, in the screen's order;
    `comment`, None where it has no comment row, and else whether the comment is turned on; `freeform`, whether it
    has the typed answer's row; and `window`, None while every row is shown, and else the number of rows that the
    box says it has, of which the screen shows some."""
    prompt: str
    query: str
    rows: tuple[Row, ...]
    comment: bool | None
    freeform: bool
    window: int | None

    def highlighted(self) -> int | None:
        """The number of the option that the pointer is on; None where it is on no option, or on more than one
        row."""
        marked = [row for row in self.rows if row.selected]
        return marked[0].number if len(marked) == 1 else None


def read_box(screen: list[str]) -> Box | None:
    """The single-select box that `screen` shows, a pane's lines top to bottom as tmux captures them: the last
    frame titled `ask_user` that begins its line and is whole, top to bottom, on the screen. None where there is
    none, and where it is there and cannot be read as one: a body line out of the frame, no filter's line, or a
    row in no form of the list's."""
    tops = [index for index, line in enumerate(screen) if line.startswith(TOP) and line.endswith(TOP_END)]
    if not tops:
        return None
    body = []
    for line in screen[tops[-1] + 1:]:
        if line.startswith(BOTTOM) and line.endswith(BOTTOM_END):
            break
        if not (line.startswith(LEFT) and line.endswith(RIGHT) and len(line) >= len(LEFT) + len(RIGHT)):
            return None
        body.append(line[len(LEFT):-len(RIGHT)])
    else:
        return None  # no bottom line: the box runs off the screen
    filters = [index for index, line in enumerate(body) if line.startswith(FILTER)]
    if len(filters) != 1:
        return None
    at = filters[0]
    column = _column(body[at])
    if column == 0:
        return None
    rows = _rows(body[at + 1:], column)
    if rows is None:
        return None
    query = (body[at] if column is None else body[at][:column]).rstrip()[len(FILTER):]
    found, comment, freeform, window = rows
    return Box(squeezed("".join(body[:at])), "" if query == NO_FILTER else query, tuple(found), comment, freeform,
               window)


def _column(line: str) -> int | None:
    """Where the line down the middle of a wide box stands in `line`, the filter's: None for a box with none, whose
    list has the whole width; 0 for a line that cannot be told. The list's column is padded to its width, so the
    line down the middle is the last `SPLIT` that a run of spaces, or the filter's own words, stands before."""
    if SPLIT not in line:
        return None
    column = line.index(SPLIT)
    return column if line[column + len(SPLIT):column + len(SPLIT) + 1] in ("", " ") else 0


def _rows(lines: list[str], column: int | None) -> tuple[list[Row], bool | None, bool, int | None] | None:
    """The rows of the list in `lines`, the body after the filter's line, read up to the list's end: a blank line,
    or in a wide box the first line that the line down the middle does not cross. With them: the comment row's
    state, whether the typed answer's row is there, and the window. None for a line in no form of the list's."""
    found: list[list] = []  # each [number, squeezed text, selected, kind]
    comment, freeform, window = None, False, None
    for line in lines:
        if column is None:
            left = line.rstrip()
            if not left:
                break
        else:
            if line[column:column + len(SPLIT)] != SPLIT:
                break
            left = line[:column].rstrip()
            if not left:
                continue  # the description at the right is longer than the list
        if window is not None:
            return None  # nothing follows the window's line
        if (row := _ROW.fullmatch(left)) is not None:
            found.append([int(row[2]), squeezed(row[3]), row[1] == POINTER, "option"])
        elif (special := _SPECIAL.fullmatch(left)) is not None:
            toggle = _COMMENT.fullmatch(special[2])
            if toggle is not None and comment is None and not freeform:
                comment = toggle[1] != " "
                found.append([None, "", special[1] == POINTER, "comment"])
            elif special[2].startswith(FREEFORM) and not freeform:
                freeform = True
                found.append([None, "", special[1] == POINTER, "freeform"])
            elif found and found[-1][3] == "freeform" and special[1] == " ":
                continue  # the typed answer's row, wrapped
            else:
                return None
        elif (shown := _WINDOW.fullmatch(left)) is not None:
            window = int(shown[2])
        elif left.startswith("     ") and found and found[-1][3] == "option":
            found[-1][1] += squeezed(left)  # a title's later line, or its description's
        else:
            return None
    return [Row(number, text, selected) for number, text, selected, _ in found], comment, freeform, window


def idle_prompt(screen: list[str]) -> bool:
    """Whether `screen`, a pane's lines top to bottom, shows Pi's idle dialog as what takes the next key: the
    line that says how long the session sat idle and the line of its keys right under it, once on the screen,
    and under them nothing but blank lines and Pi's own foot, IDLE_BELOW_MOST lines at the most, none of them a
    frame's. The line that was entered is not on the screen while the dialog stands, so the screen cannot say
    whose it is: the caller knows that by having looked before it typed (`executors.conductor._own_way`)."""
    lines = [line.rstrip() for line in screen]
    found = [index for index in range(len(lines) - 1)
             if IDLE.fullmatch(lines[index]) and lines[index + 1] == IDLE_KEYS]
    if len(found) != 1:
        return False
    below = [line for line in lines[found[0] + 2:] if line]
    return len(below) <= IDLE_BELOW_MOST and not any(line[0] in (TOP[0], LEFT[0], BOTTOM) for line in below)


def fits(box: Box, asked: Asked) -> str | None:
    """Why `box` is not the box of the call `asked`, as it must be before a key is sent; None where it is. In
    order: `filter`, something was typed into its filter, so its numbers are not the call's; `question`, it does
    not begin with the question's opening words, OPENING_MOST characters of them at the most; `options`, its rows
    are not the call's options, each under its own number with its own title, in order and all of them, or, where
    the box shows a window of them, those it shows, with as many rows in all as the call gives it; `comment`, a
    comment is turned on, so that Enter would open its editor and choose nothing; `pointer`, the pointer is on no
    row, or on more than one."""
    if box.query:
        return "filter"
    question = squeezed(asked.question or "")
    if not question or not box.prompt.startswith(question[:OPENING_MOST]):
        return "question"
    options = [row for row in box.rows if row.number is not None]
    numbers = [row.number for row in options]
    if not options or numbers != list(range(numbers[0], numbers[0] + len(numbers))) \
            or numbers[-1] > len(asked.options):
        return "options"
    for row in options:
        title, description = asked.options[row.number - 1]
        if row.text not in (squeezed(title), squeezed(title) + squeezed(description or "")):
            return "options"
    rows = len(asked.options) + (box.comment is not None) + box.freeform
    if (box.window is None and numbers != list(range(1, len(asked.options) + 1))) \
            or (box.window is not None and box.window != rows):
        return "options"
    if box.comment:
        return "comment"
    if sum(row.selected for row in box.rows) != 1:
        return "pointer"
    return None
