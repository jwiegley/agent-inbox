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

A multi-select list has no `Filter: ` line, and is not read. The editor of a typed answer has none either, and
is read by itself (`read_editor`; C8.19).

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
    body = _framed(screen[tops[-1] + 1:])
    return None if body is None else _box(body)


def _framed(under: list[str]) -> list[str] | None:
    """The body of the frame whose top line `under` follows, each line without the frame's sides; None for a line
    out of the frame, and for a frame with no bottom line, which runs off the screen."""
    body = []
    for line in under:
        if line.startswith(BOTTOM) and line.endswith(BOTTOM_END):
            return body
        if not (line.startswith(LEFT) and line.endswith(RIGHT) and len(line) >= len(LEFT) + len(RIGHT)):
            return None
        body.append(line[len(LEFT):-len(RIGHT)])
    return None


def _box(body: list[str]) -> Box | None:
    """The single-select box that a frame's `body` holds (`read_box`); None where it is none."""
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


def on_freeform(box: Box) -> bool:
    """Whether the pointer of `box` is on the typed answer's row, and on that row alone: the list's last row,
    after the options and the comment's row, where the box has one (C8.19)."""
    marked = [index for index, row in enumerate(box.rows) if row.selected]
    return box.freeform and marked == [len(box.rows) - 1] and box.rows[-1].number is None \
        and box.window is None


# The editor of a typed answer (C8.19): pi-ask-user's freeform mode (`showFreeformMode`), read from its source and
# from real captures. In the same frame, under the prompt: the line `Custom response`, a blank line, a rule, the
# editor's lines, a rule, a blank line, and the line of keys, which begins `enter submit` and a dot, and which a
# narrow box wraps onto a second line (seen at 64 columns).

EDITOR = "Custom response"
EDITOR_KEYS = "enter submit \u2022 "
# A batch's page puts its own hint before the keys of every mode (`setBatchChrome`, `updateHelpText`), the
# editor's among them: as a real capture of a page shows it before the list's keys (`fixtures/pi_batch.json`).
BATCH_EDITOR_KEYS = "tab/shift+tab questions \u2022 " + EDITOR_KEYS
_EDITOR_RULE = re.compile(r"\u2500{8,}")


@dataclass(frozen=True)
class Editor:
    """The editor of a typed answer on a screen: `prompt`, the words above it, squeezed, which begin with its
    question's; and `text`, the words that it holds, squeezed, its lines one text; empty while it holds none."""
    prompt: str
    text: str


def read_editor(screen: list[str]) -> Editor | None:
    """The editor of a typed answer that `screen` shows: the last frame titled `ask_user` that begins its line
    and is whole on the screen, where its body is the editor's (above). None where there is none, and for the
    editor of a comment, whose title and keys are others."""
    tops = [index for index, line in enumerate(screen) if line.startswith(TOP) and line.endswith(TOP_END)]
    if not tops:
        return None
    body = _framed(screen[tops[-1] + 1:])
    return None if body is None else _editor(body, EDITOR_KEYS, 3)


def _editor(body: list[str], keys: str, most: int) -> Editor | None:
    """The editor of a typed answer that a frame's `body` holds (`read_editor`), its line of keys beginning
    with `keys`, on `most` lines at the most, since a narrow box wraps it, and a batch's, the longer, sooner: a
    box of one question's own, or a batch's page's; None where it is none."""
    lines = [line.rstrip() for line in body]
    titles = [index for index, line in enumerate(lines) if line == " " + EDITOR]
    rules = [index for index, line in enumerate(lines) if _EDITOR_RULE.fullmatch(line)]
    if len(titles) != 1 or len(rules) != 2:
        return None
    title, (first, second) = titles[0], rules
    under = [line for line in lines[second + 1:] if line]  # the line of keys, which a narrow box wraps onto more
    if first != title + 2 or lines[title + 1] or not under \
            or not squeezed("".join(under)).startswith(squeezed(keys)) or lines[second + 1] or len(under) > most:
        return None
    return Editor(squeezed("".join(lines[:title])), squeezed("".join(lines[first + 1:second])))


# Pi's own input form (C8.19; CC-166): what pi-ask-user asks a question that has NO options by, whatever the call
# says of a typed answer (its `execute`: `ctx.ui.input(prompt)`, the prompt the question and, where the call gives
# one, a blank line, `Context:` and the context). It is no box of pi-ask-user's and has no frame: Pi draws it where
# its own editor stands, between two rules as wide as the pane (real captures of Pi 1.8.0,
# `tests/fixtures/pi_input_form.json`). Under the first rule a blank line and the prompt, each line one column in,
# wrapped by words; a blank line; the line of the answer, `>` and after a space what was typed; a blank line; the
# line of its keys, one column in; a blank line; the second rule; and under that Pi's own foot.
#
# The line of the answer is ONE line and never wraps (pi-tui's `Input.render`, and the captures): it shows a text
# whole up to three characters fewer than the pane has columns, and of a longer one, the cursor at its end, its
# last so many. Nothing on the screen says which of the two it shows (`line_shows`).
#
# Enter on an empty line CANCELS the question, and so does Escape; arrows change nothing; Backspace takes the
# last character out, and nothing on an empty line. A form taller than its pane shows neither its first rule nor
# its line of keys (seen at 16 rows), and is not read.

INPUT_KEYS = "enter submit  escape/ctrl+c cancel"  # the form's line of keys, by Pi's own bindings as they ship
INPUT_MARK = ">"  # what the line of the answer begins with (pi-tui's `Input`, its prompt)
INPUT_BELOW_MOST = 6  # the lines of Pi's own foot under the form, at the most
INPUT_CONTEXT = "Context:"  # what pi-ask-user puts between a question and its context
_INPUT_RULE = re.compile(r"\u2500{8,}")


@dataclass(frozen=True)
class Input:
    """Pi's input form on a screen: `prompt`, the words over its line, squeezed; `text`, what its line shows, as
    it shows it, empty while it shows nothing; and `width`, the pane's columns, by the form's own rules."""
    prompt: str
    text: str
    width: int


def read_input(screen: list[str]) -> Input | None:
    """The input form that `screen` shows, a pane's lines top to bottom as tmux captures them: the last line of
    the form's keys on the screen, where the form stands about it whole (above), with no more than
    INPUT_BELOW_MOST lines under its second rule, none of them a rule's or a frame's. None where there is none,
    and where it cannot be read as one."""
    lines = [line.rstrip() for line in screen]
    found = [index for index, line in enumerate(lines) if line == " " + INPUT_KEYS]
    if not found or found[-1] < 5 or found[-1] + 2 >= len(lines):
        return None
    keys = found[-1]
    answer, rule = lines[keys - 2], lines[keys + 2]
    if lines[keys - 1] or lines[keys - 3] or lines[keys + 1] or _INPUT_RULE.fullmatch(rule) is None \
            or not (answer == INPUT_MARK or answer.startswith(INPUT_MARK + " ")):
        return None
    below = [line for line in lines[keys + 3:] if line]
    if len(below) > INPUT_BELOW_MOST or any(line[0] in (TOP[0], LEFT[0], BOTTOM, rule[0]) for line in below):
        return None
    over = [index for index in range(keys - 3) if lines[index] == rule]
    if not over:
        return None
    prompt = lines[over[-1] + 1:keys - 3]
    if len(prompt) < 2 or prompt[0] or not prompt[1] or any(line and not line.startswith(" ") for line in prompt):
        return None
    return Input(squeezed("".join(prompt)), answer[len(INPUT_MARK) + 1:], len(rule))


def asks(form: Input, asked: Asked) -> bool:
    """Whether `form` is the form of the call `asked`: a call of one question with no options, the words over
    the form's line being the call's question and, where it has one, `Context:` and its context, all of them and
    nothing else."""
    question, context = squeezed(asked.question or ""), squeezed(asked.context or "")
    if not question or asked.options or asked.batch:
        return False
    return form.prompt == question + (squeezed(INPUT_CONTEXT) + context if context else "")


def line_shows(text: str, width: int) -> str:
    """What the form's line shows of `text` in a pane of `width` columns, the cursor at the text's end: `text`
    whole up to three characters fewer than the pane has columns, and else its last so many."""
    return text if len(text) <= width - 3 else text[3 - width:]


# A batch of questions (C8.18): pi-ask-user's `BatchAskComponent`, read from its source and from real captures.

# The frame's top line of a batch: its title, `ask_user`, a heading after a dot where the call gave one, a mark for
# each question, its number, ticked once answered and in brackets while its page is shown, and `review`, in
# brackets while the review is shown (`updateChrome`).
_BATCH_TOP = re.compile(r"\u256d\u2500 ask_user(?: \u00b7 .*?)? ((?:\[?[1-9]\u2713?\]? )+)\u00b7 (\[review\]|review) "
                        r"\u2500*\u256e")
_PAGE = re.compile(r"(\[)?([1-9])(\u2713)?(\])?")
REVIEW = "Review answers"
_REVIEWED = re.compile(r"(\u2713|\u25cb) ([1-9])\. (\S.*)")  # a question of the review, answered or not
_ANSWER = re.compile(r" {3}\u2192 (\S.*)")  # and its answer under it
REVIEW_HINT = "enter submit \u2022"  # how the review's line of keys begins while every question is answered


@dataclass(frozen=True)
class Batch:
    """A batch's prompt on a screen: `answered`, whether each question is, in order; `page`, the question whose
    page is shown, from 0, with `box`, that page's box, None where it cannot be read as a single-select one; or,
    `page` None, the review: `review`, each question's number, its words and its answer's, squeezed, None for a
    review that cannot be read, that shows a question unanswered, or whose line of keys is not the one of a
    review with every question answered. `editor` is the editor of a typed answer where the page shown stands
    in it (C8.19; a page is the box of one question, and has its modes), with no `box` then."""
    answered: tuple[bool, ...]
    page: int | None
    box: Box | None
    review: tuple[tuple[int, str, str], ...] | None
    editor: Editor | None = None


def read_batch(screen: list[str]) -> Batch | None:
    """The batch that `screen` shows: the last frame on it whose top line is a batch's, whole on the screen. None
    where there is none, where its title marks no page as shown or more than one, the review among them, and
    where the frame runs off the screen."""
    tops = [index for index, line in enumerate(screen) if _BATCH_TOP.fullmatch(line)]
    if not tops:
        return None
    title = _BATCH_TOP.fullmatch(screen[tops[-1]])
    marks = [_PAGE.fullmatch(word) for word in title[1].split()]
    if None in marks or any((mark[1] is None) != (mark[4] is None) for mark in marks) \
            or [int(mark[2]) for mark in marks] != list(range(1, len(marks) + 1)):
        return None
    shown = [index for index, mark in enumerate(marks) if mark[1] is not None]
    on_review = title[2] == "[review]"
    if len(shown) + on_review != 1:
        return None
    body = _framed(screen[tops[-1] + 1:])
    if body is None:
        return None
    answered = tuple(mark[3] is not None for mark in marks)
    if on_review:
        return Batch(answered, None, None, _review(body))
    box = _box(body)
    return Batch(answered, shown[0], box, None, None if box is not None else _editor(body, BATCH_EDITOR_KEYS, 4))


def _review(body: list[str]) -> tuple[tuple[int, str, str], ...] | None:
    """The review's questions with their answers, from the frame's body: the line `Review answers`, any heading,
    a blank line, each question on a line of its own with any later lines of it and its answer under it, a blank
    line, and the line of keys of a review with every question answered. None for anything else. An answer long
    enough to wrap, as words of John's own may be, has its later lines under its first, whatever stands before
    their words: they are the lines after an answer that begin no question."""
    lines = [line.rstrip() for line in body]
    if not lines or lines[0] != REVIEW or "" not in lines:
        return None
    rest = iter(lines[lines.index("") + 1:])
    found: list[list] = []
    for line in rest:
        if line == "":
            break
        if (asked := _REVIEWED.fullmatch(line)) is not None:
            if asked[1] != "\u2713":
                return None
            found.append([int(asked[2]), squeezed(asked[3]), ""])
        elif (given := _ANSWER.fullmatch(line)) is not None and found and not found[-1][2]:
            found[-1][2] = squeezed(given[1])
        elif found and not found[-1][2] and not line.startswith(" "):
            found[-1][1] += squeezed(line)  # the question's later line
        elif found and found[-1][2]:
            found[-1][2] += squeezed(line)  # the answer's later line
        else:
            return None
    else:
        return None
    if not (next(rest, "") or "").startswith(REVIEW_HINT) or not found or not all(answer for _, _, answer in found):
        return None
    return tuple((number, asked, answer) for number, asked, answer in found)


def reviewed(batch: Batch, questions: tuple, typed: tuple = ()) -> tuple[str, ...] | None:
    """The answers that the batch's review shows, the title of an option of each of the call's `questions`
    (`Asked.batch`) in their order; None where the screen shows no review that can be read, where its questions
    are not the call's, each under its number by its opening words, or where an answer is not the title of
    exactly one of its question's options, as a typed answer and an answer with a comment are not. But where
    `typed` gives words for a question, the ones that the gateway itself typed as its answer (C8.19), and the
    review shows exactly those, the answer is those words."""
    if batch.review is None or len(batch.review) != len(questions) or len(batch.answered) != len(questions):
        return None
    answers = []
    for index, ((number, asked, answer), (question, _, options)) in enumerate(zip(batch.review, questions), 1):
        words = squeezed(question or "")
        if number != index or not words or not asked.startswith(words[:OPENING_MOST]):
            return None
        own = typed[index - 1] if index <= len(typed) else None
        titles = [title for title, _ in options if squeezed(title) == answer]
        if own is not None and squeezed(own) == answer:
            answers.append(own)
        elif len(titles) == 1:
            answers.append(titles[0])
        else:
            return None
    return tuple(answers)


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
