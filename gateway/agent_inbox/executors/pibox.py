"""pi-ask-user's box as a terminal shows it (the contracts' C8.15): what the gateway reads of a session's screen
before it sends a key to it, and again before it sends Enter. It reads; it detects nothing. Whether a question is
open, and what it asks, is the session's own record's to say (`readers.pinative`); the screen is looked at only to
be sure that the keys about to be sent will land in that question's box, on the row that was meant.

The forms here are pi-ask-user 0.17's own (its `index.ts` and `single-select-layout.ts`), read from its source
and held to real captures (`tests/fixtures/pi_tall_box.json` among them):

- **The frame** (`BoxBorderTop`, `frameBodyLines`, `BoxBorderBottom`): a top line that begins `TOP`, the frame's
  title `ask_user`; body lines, each between `LEFT` and `RIGHT`; a bottom line from `BOTTOM` to its corner. A batch's
  page has another title, and an overlay's box does not begin its line, so neither is read: each is answered at the
  terminal.
- **The frame cut off** (CC-183; Pi 1.8.0's full screen, its default: `createChatViewport`, and pi-tui's
  `allocateStackSizes`, `layoutComponent` and `paintBox`): the box stands in the editor's place of a dock under the
  transcript, and where the dock is taller than the pane's rows less one, each thing in it is given fewer rows, in
  proportion, and its FIRST lines are painted into them. The frame then has no bottom line, and its last body
  lines may be missing too, row by row; Pi's foot follows it at once. Such a frame is read where what the reader
  needs stands above the cut (`_framed`, `_rows`, `_editor`). One thing is painted otherwise: a box that holds the
  cursor, as the editor of a typed answer does, keeps the cursor's line as its last, and loses its TOP for it; that
  is no frame here, and is not read.
- **The prompt** (`buildPromptLines`): the question's lines, and after them its context or the one line that stands
  for a context folded away.
- **The list** (`WrappedSingleSelectList.buildListLines`, `renderSingleSelectRows`): a line `Filter: ` and what was
  typed, or `type to filter` while nothing was; then a row for each option, `<pointer> <number>. <title>`, the
  pointer an arrow on the highlighted row and a space on the others, a title's later lines and, where the list
  shows them, its description's under it, indented; then, where the call allows them, the row that turns a comment
  on, `[ ]` or the same with a tick, and the row `Type something.`, each wrapped onto more lines where the list
  is narrower than its words (the list of a wide box in a pane of 88 to 104 columns wraps the comment's; CC-190);
  and, where the rows do not all fit, the
  highlighted one's neighbours alone and a last line `(<row>/<rows>)`: the row that the pointer is on, from 1,
  and how many rows the list has. The window is the pointer's row, then the rows after it that fit, then those
  before it: so it may show no option at all, the pointer standing on one of the two rows after them, and it
  mostly shows neither of those rows while the pointer stands on an option (CC-184; `fits`, `UNSEEN`). A wide box
  shows the list at the left of a line down the middle (`SPLIT`) and the highlighted option's description at its
  right, which is not read.
- **A filter that matches no option** (CC-190; `buildListLines`): the list shows the options that what was typed
  matches, numbered anew from 1, and where it matches none the line `No matching options` (`NO_MATCH`) stands
  under the filter's in their place, the comment's row and the typed answer's after it where the box has them,
  the pointer on the first of those. It is read as that box, with its filter's text and no option
  (`Box.unmatched`), and is never one that a key is sent to (`fits`: `filter`). A digit lands so, as the
  filter's whole text, wherever the list shows fewer options than the digit when the key arrives (`handleInput`:
  a digit moves the pointer only to an option that the list shows, and is typed text otherwise).
  The line stands in the same CELL of each of the list's lines. A title with a character two cells wide, an
  emoji or a CJK character, is one character fewer in the captured text of its line, so the line down the
  middle is found by cells and not by its place in the text (`_place`; CC-190).
- **The two layouts** (`renderInlineLayout`, `renderOverlayLayout`): the first is prompt, a blank line, the list,
  a blank line, the keys, and is as tall as they are. The second is the one of a box whose context was OPENED
  (ctrl+e, or the setting that opens it), held to 85 lines in a hundred of the pane's rows: the prompt cut to the
  room it has, a cut line marked with an arrow at its start; a blank line; the list within a budget of rows, three
  to eight; and the keys RIGHT under the list, two lines of them at the most. So the list ends at a blank line or
  at the first line of its keys (`KEYS`), and a highlighted option whose own lines fill the list's room is shown
  alone and cut there, with nothing to mark it (`fits`).

A multi-select list has no `Filter: ` line, and is not read. The editor of a typed answer has none either, and
is read by itself (`read_editor`; C8.19). Pi's own editor, which is no box, is read here too (`composer`; CC-235).

Every comparison of words is made with all white space taken out of both sides, since the box wraps what it shows
at the width it has (`squeezed`).
"""
import re
import unicodedata
from dataclasses import dataclass, field

from agent_inbox.readers.pinative import Asked

TOP = "\u256d\u2500 ask_user \u2500"  # the top line's beginning: its corner, a rule, the frame's title, a rule
TOP_END = "\u256e"
LEFT, RIGHT = "\u2502 ", " \u2502"  # what a body line stands between
BOTTOM, BOTTOM_END = "\u2570", "\u256f"
SPLIT = " \u2502"  # the line down the middle of a wide box, after the list's column
POINTER = "\u2192"
FILTER = "Filter: "
NO_FILTER = "type to filter"  # what the filter's line shows while nothing was typed
NO_MATCH = "No matching options"  # the list's first line while what was typed matches no option (CC-190)
KEYS = "type filter \u2022"  # how the line of the list's keys begins (`updateHelpText`, a single-select list's)
BATCH_HINT = "tab/shift+tab questions \u2022 "  # what a batch's page puts before the keys of every mode
COMMENT = "Add extra context after selection"  # the comment row's label (COMMENT_TOGGLE_LABEL)
FREEFORM = "Type something."  # the typed answer's row
OPENING_MOST = 60  # the characters of a question, white space apart, that its box must begin with
_ROW = re.compile(rf"({POINTER}| ) (\d{{1,2}})\. (.*)")
_SPECIAL = re.compile(rf"({POINTER}| ) {{3}}(\S.*)")
_COMMENT = re.compile(r"\[( |\u2713)\] (\S.*)")  # the comment row's tick and the first line of its label
_WINDOW = re.compile(r" {2}\((\d+)/(\d+)\)")
_WHITE = re.compile(r"\s+")
# The dialog that an extension of John's Pi puts in the composer's place when a line is entered into a session that
# has sat idle (seen on hera, 2026-11-30; `tests/fixtures/pi_idle.json`): its two lines, each cut
# off where the pane is narrower, the second at IDLE_KEYS_LEAST characters at the least; and how many lines of Pi's own
# foot and of other extensions' may stand under them. Enter there sends the line as it is; `c` compacts the session, and
# `C` opens a new one. IDLE_BEGINS is what any such line begins with (`executors.conductor._own_way`).
IDLE_BEGINS = "Session idle for "
IDLE = re.compile(IDLE_BEGINS + r"(?:\d+[dhms])+; \S+ context\b.*")
IDLE_KEYS = "Enter send \u00b7 c compact + send \u00b7 C new session + send \u00b7 Esc cancel"
IDLE_KEYS_LEAST = len("Enter send \u00b7 c compact + send")
IDLE_BELOW_MOST = 12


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
    question's; `query`, what its filter holds, empty while nothing was typed, and one space for a filter that
    holds white space alone, which its line cannot show; `rows`, in the screen's order;
    `comment`, None where it has no comment row, and else whether the comment is turned on; `freeform`, whether it
    has the typed answer's row; and `window`, None while every row is shown, and else the number of rows that the
    box says it has, of which the screen shows some, with `at`, the row that its line says the pointer is on,
    from 1 (`(<at>/<window>)`; CC-184). `unmatched` says that the list shows `No matching options` where its
    options would stand: what its filter holds matches none, and its rows are then the comment's and the typed
    answer's alone, or none at all (CC-190)."""
    prompt: str
    query: str
    rows: tuple[Row, ...]
    comment: bool | None
    freeform: bool
    window: int | None
    at: int | None = None
    unmatched: bool = False

    def highlighted(self) -> int | None:
        """The number of the option that the pointer is on; None where it is on no option, or on more than one
        row."""
        marked = [row for row in self.rows if row.selected]
        return marked[0].number if len(marked) == 1 else None


def read_box(screen: list[str]) -> Box | None:
    """The single-select box that `screen` shows, a pane's lines top to bottom as tmux captures them: the last
    frame titled `ask_user` that begins its line, whole, top to bottom, on the screen; or cut off below, with no
    bottom line, where the prompt, the one line of the filter and the list up to its END stand in it above the
    cut (`_framed`, `_rows`). A box whose filter matches no option is read too, with no option (`Box.unmatched`;
    CC-190), and cut off wherever its frame is under the line that says so. None where there is none, and where
    it is there and cannot be read as one: no filter's line, a row in no form of the list's, or a frame cut off
    before its list was seen to end."""
    tops = [index for index, line in enumerate(screen) if line.startswith(TOP) and line.endswith(TOP_END)]
    if not tops:
        return None
    return _box(*_framed(screen[tops[-1] + 1:]))


def _framed(under: list[str]) -> tuple[list[str], bool]:
    """The body of the frame whose top line `under` follows, each line without the frame's sides, and whether the
    frame is WHOLE: its bottom line stands under them. A frame that is not whole is cut off: its lines stop at a
    line that is none of its own, or at the screen's end. Pi's full screen (pi-tui's `layoutComponent` and
    `paintBox`, by `allocateStackSizes`) gives a box that is taller than the room under the transcript the rows
    that there are, and paints its FIRST lines into them: the frame then loses its bottom line, and after it its
    last body lines, row by row, and what stands under it on the screen is the next thing of Pi's own, its foot.
    The body of a cut frame is the lines that were seen, and nothing says how many were not."""
    body = []
    for line in under:
        if line.startswith(BOTTOM) and line.endswith(BOTTOM_END):
            return body, True
        if not (line.startswith(LEFT) and line.endswith(RIGHT) and len(line) >= len(LEFT) + len(RIGHT)):
            break
        body.append(line[len(LEFT):-len(RIGHT)])
    return body, False


def _box(body: list[str], whole: bool) -> Box | None:
    """The single-select box that a frame's `body` holds (`read_box`), the frame `whole` or cut off below
    (`_framed`); None where it is none."""
    filters = [index for index, line in enumerate(body) if line.startswith(FILTER)]
    if len(filters) != 1:
        return None
    at = filters[0]
    column = _column(body[at])
    if column == 0:
        return None
    # The line down the middle stands in one CELL of every line of the list, which is not one place in every
    # line's text: a character two cells wide before it is one character of a capture (`_place`; CC-190)
    rows = _rows(body[at + 1:], None if column is None else cells(body[at][:column]), whole)
    if rows is None:
        return None
    query = (body[at] if column is None else body[at][:column]).rstrip()[len(FILTER):]
    found, comment, freeform, window, pointed, unmatched = rows
    # While nothing was typed the line shows NO_FILTER. One that shows nothing holds white space, which matches
    # every option and is typed text all the same: such a filter is in use, and is read as one space (CC-190).
    return Box(squeezed("".join(body[:at])), "" if query == NO_FILTER else query or " ", tuple(found), comment,
               freeform, window, pointed, unmatched)


def _column(line: str) -> int | None:
    """Where the line down the middle of a wide box stands in `line`, the filter's: None for a box with none, whose
    list has the whole width; 0 for a line that cannot be told. The list's column is padded to its width, so the
    line down the middle is the last `SPLIT` that a run of spaces, or the filter's own words, stands before."""
    if SPLIT not in line:
        return None
    column = line.index(SPLIT)
    return column if line[column + len(SPLIT):column + len(SPLIT) + 1] in ("", " ") else 0


def _wide(character: str) -> int:
    """The cells of a terminal that `character` takes: two for one that is wide or full width by its East Asian
    width, as an emoji and a CJK character are; none for a mark that combines with the character before it; and
    else one. Left so by decision: a sequence that a terminal draws otherwise than its characters' widths add up
    to (an emoji joined to another, a flag) is miscounted, and its row is then not read, never read wrongly."""
    if unicodedata.combining(character) or unicodedata.category(character) in ("Mn", "Me"):
        return 0
    return 2 if unicodedata.east_asian_width(character) in ("W", "F") else 1


def cells(text: str) -> int:
    """The cells that `text` takes on a terminal's line (`_wide`)."""
    return sum(_wide(character) for character in text)


def _place(line: str, cell: int) -> int | None:
    """Where in `line`, a captured line's text, the character stands that begins at the cell `cell`, from 0: a
    capture gives a character of two cells once, so the place is fewer than `cell` by the wide characters before
    it. None where no character begins there: the line is shorter, or one of two cells lies across it."""
    at = 0
    for index, character in enumerate(line):
        width = _wide(character)
        if at >= cell and width:
            return index if at == cell else None
        at += width
    return None


def frame_width(screen: list[str]) -> int | None:
    """The cells that the last frame titled `ask_user` on `screen` is wide, by its top line, which begins its line:
    the frame of one question or of a batch, whatever stands in it and whether or not it can be read. None where
    the screen shows none. An inline box is as wide as its pane."""
    tops = [line for line in screen if line.startswith(TOP[:-2]) and line.endswith(TOP_END)]
    return cells(tops[-1]) if tops else None


def _keys(left: str) -> bool:
    """Whether `left`, a body line, begins the list's line of keys: one column in, KEYS, or on a batch's page the
    page's own hint (BATCH_HINT). The line stands right under the list where the box's height is limited."""
    words = squeezed(left)
    return left[:1] == " " and left[1:2] not in ("", " ") \
        and (words.startswith(squeezed(KEYS)) or words.startswith(squeezed(BATCH_HINT)))


def _rows(lines: list[str], column: int | None,
          whole: bool) -> tuple[list[Row], bool | None, bool, int | None, int | None, bool] | None:
    """The rows of the list in `lines`, the body after the filter's line, read up to the list's END: a blank line;
    the first line of the list's keys, which stands right under the list in the height-limited layout (`_keys`);
    or in a wide box the first line that the line down the middle does not cross: `column` is the cell of that
    line, None for a box with none (`_place`). With them: the comment row's
    state, whether the typed answer's row is there, the window and the row that its line names, and whether the
    list's first line says that the filter matches no option (NO_MATCH; CC-190), which is then a list of no
    option. None for a line in no form of the list's:
    under the window's line too, which is the list's last, nothing stands but what ends the list. And None for a
    frame cut off below (`whole` false) whose lines stop before the list was seen to end: at its window's line,
    or at one of the ends above. A whole frame's list may run to the frame's bottom. A list of no option is read
    cut off too, wherever its lines stop under the line that says so: no key is sent to it, whatever its rows.

    The comment's row is its tick and its label, whole, on one line or wrapped onto more by words, as a list
    narrower than the row draws it (`buildItemBlocks`; CC-190): its later lines stand under it, indented as the
    row is, and it is the comment's row only once the label is whole."""
    found: list[list] = []  # each [number, squeezed text, selected, kind]
    comment, freeform, window, pointed, unmatched = None, False, None, None, False
    label = wanted = squeezed(COMMENT)  # the comment row's label as read so far, whole while no row is half read
    ended = whole
    for index, line in enumerate(lines):
        if column is None:
            left = line.rstrip()
            if not left or _keys(left):
                ended = True
                break
        else:
            place = _place(line, column)
            if place is None or line[place:place + len(SPLIT)] != SPLIT:
                ended = True
                break
            left = line[:place].rstrip()
            if not left:
                ended = True  # the list's lines are over, and the description at the right is longer
                continue
        if window is not None:
            return None  # nothing follows the window's line
        if index == 0 and left == NO_MATCH:
            unmatched = True  # the filter matches no option: the rows after the options follow, or nothing
            continue
        later = _SPECIAL.fullmatch(left) if label != wanted else None
        if label != wanted and (later is None or later[1] != " " or not wanted.startswith(label + squeezed(later[2]))):
            return None  # a comment's row whose label is not whole, and no later line of it
        if later is not None:
            label += squeezed(later[2])  # the comment row's label, wrapped
        elif (row := _ROW.fullmatch(left)) is not None:
            found.append([int(row[2]), squeezed(row[3]), row[1] == POINTER, "option"])
        elif (special := _SPECIAL.fullmatch(left)) is not None:
            toggle = _COMMENT.fullmatch(special[2])
            if toggle is not None and comment is None and not freeform and wanted.startswith(squeezed(toggle[2])):
                comment, label = toggle[1] != " ", squeezed(toggle[2])
                found.append([None, "", special[1] == POINTER, "comment"])
            elif special[2].startswith(FREEFORM) and not freeform:
                freeform = True
                found.append([None, "", special[1] == POINTER, "freeform"])
            elif found and found[-1][3] == "freeform" and special[1] == " ":
                continue  # the typed answer's row, wrapped
            else:
                return None
        elif (shown := _WINDOW.fullmatch(left)) is not None:
            pointed, window = int(shown[1]), int(shown[2])
        elif left.startswith("     ") and found and found[-1][3] == "option":
            found[-1][1] += squeezed(left)  # a title's later line, or its description's
        else:
            return None
    cut = not ended and window is None  # a cut frame, and nothing that ends its list above the cut
    if unmatched:
        # No key is ever sent to such a list, so the rows under its line need not all be seen: it is read cut
        # off anywhere under that line. But an option under the line that says none matches is no list's form.
        if any(kind == "option" for _, _, _, kind in found) or (label != wanted and not cut):
            return None
    elif cut or label != wanted:
        # And a comment's row whose label is not whole. Left so by decision: a window of one row that shows the
        # wrapped row's first line alone is not read, and is answered at the terminal.
        return None
    return ([Row(number, text, selected) for number, text, selected, _ in found], comment, freeform, window, pointed,
            unmatched)


def on_freeform(box: Box) -> bool:
    """Whether the pointer of `box` is on the typed answer's row, and on that row alone: the list's last row,
    after the options and the comment's row, where the box has one (C8.19)."""
    marked = [index for index, row in enumerate(box.rows) if row.selected]
    return box.freeform and marked == [len(box.rows) - 1] and box.rows[-1].number is None


def on_comment(box: Box) -> bool:
    """Whether the pointer of `box` is on the row that turns a comment on, and on that row alone: the row after the
    options, before the typed answer's where the box has one (CC-184). Enter and Space there tick and untick it,
    and choose nothing."""
    marked = [index for index, row in enumerate(box.rows) if row.selected]
    place = len(box.rows) - 1 - box.freeform
    return place >= 0 and marked == [place] and box.rows[place].number is None


def on_last(box: Box, asked: Asked) -> bool:
    """Whether the pointer of `box`, the box of the call `asked`, is on the list's LAST row, where one Up from
    option 1 brings it (`handleInput`: the list goes round): the typed answer's row, or, for a call that takes no
    typed answer, the comment's (CC-184)."""
    return on_freeform(box) if asked.freeform else not box.freeform and on_comment(box)


def typed_row(box: Box, asked: Asked) -> bool:
    """Whether `box`, the box of the call `asked` (`fits`), has the typed answer's row: it shows it; or it shows a
    window of its rows, which may leave the row out, and the call gives it one, which `fits` has then counted."""
    return box.freeform or (box.window is not None and asked.freeform)


# The editor of a typed answer (C8.19): pi-ask-user's freeform mode (`showFreeformMode`), read from its source and
# from real captures. In the same frame, under the prompt: the line `Custom response`, a blank line, a rule, the
# editor's lines, a rule, a blank line, and the line of keys, which begins `enter submit` and a dot, and which a
# narrow box wraps onto a second line (seen at 64 columns).

EDITOR = "Custom response"
EDITOR_KEYS = "enter submit \u2022 "
# A batch's page puts its own hint before the keys of every mode (`setBatchChrome`, `updateHelpText`), the
# editor's among them: as a real capture of a page shows it before the list's keys (`fixtures/pi_batch.json`).
BATCH_EDITOR_KEYS = BATCH_HINT + EDITOR_KEYS
_EDITOR_RULE = re.compile(r"\u2500{8,}")


@dataclass(frozen=True)
class Editor:
    """The editor of a typed answer on a screen: `prompt`, the words above it, squeezed, which begin with its
    question's; and `text`, the words that it holds, squeezed, its lines one text; empty while it holds none."""
    prompt: str
    text: str


def read_editor(screen: list[str]) -> Editor | None:
    """The editor of a typed answer that `screen` shows: the last frame titled `ask_user` that begins its line,
    whole on the screen or cut off under the editor's second rule (`_editor`), where its body is the editor's
    (above). None where there is none, and for the editor of a comment, whose title and keys are others."""
    tops = [index for index, line in enumerate(screen) if line.startswith(TOP) and line.endswith(TOP_END)]
    if not tops:
        return None
    return _editor(*_framed(screen[tops[-1] + 1:]), EDITOR_KEYS, 3)


def _editor(body: list[str], whole: bool, keys: str, most: int) -> Editor | None:
    """The editor of a typed answer that a frame's `body` holds (`read_editor`), its line of keys beginning
    with `keys`, on `most` lines at the most, since a narrow box wraps it, and a batch's, the longer, sooner: a
    box of one question's own, or a batch's page's; None where it is none. The keys stand under the second rule
    after a blank line, or right under it where the box's height is limited (`renderOverlayLayout`: a context
    opened; CC-183). A frame cut off below (`whole` false; `_framed`) is the editor's where the title and BOTH
    rules stand above the cut, so that the words between them are all of them; what is seen under the second
    rule is then still the editor's keys, and nothing else."""
    lines = [line.rstrip() for line in body]
    titles = [index for index, line in enumerate(lines) if line == " " + EDITOR]
    rules = [index for index, line in enumerate(lines) if _EDITOR_RULE.fullmatch(line)]
    if len(titles) != 1 or len(rules) != 2:
        return None
    title, (first, second) = titles[0], rules
    under = [line for line in lines[second + 1:] if line]  # the line of keys, which a narrow box wraps onto more
    if first != title + 2 or lines[title + 1] or (not under and whole) \
            or (under and not squeezed("".join(under)).startswith(squeezed(keys))) or len(under) > most:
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
# last character out, and nothing on an empty line.
#
# In a pane with too little room (CC-183): Pi's full screen paints the form's first rows, so a form that is a row
# or two too tall has no second rule, or neither that nor the blank line over it, and is read by its first rule
# and its line of keys. A form taller still holds the cursor, on the line of its answer, below its room: that
# line is then kept as its last and the form's TOP is lost instead, so that neither its first rule nor its line of
# keys is on the screen (seen at 16 rows, and at 80 by 24 with a long context); it is not read.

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
    the form's keys on the screen, where the form stands about it (above) from its first rule to that line, with
    no more than INPUT_BELOW_MOST lines under its second rule, or under its keys where that rule was cut off,
    none of them a rule's or a frame's. None where there is none, and where it cannot be read as one."""
    lines = [line.rstrip() for line in screen]
    found = [index for index, line in enumerate(lines) if line == " " + INPUT_KEYS]
    if not found or found[-1] < 5:
        return None
    keys = found[-1]
    answer = lines[keys - 2]
    over = [index for index in range(keys - 3) if _INPUT_RULE.fullmatch(lines[index])]
    if lines[keys - 1] or lines[keys - 3] or not over \
            or not (answer == INPUT_MARK or answer.startswith(INPUT_MARK + " ")):
        return None
    rule = lines[over[-1]]
    # Under the keys a blank line and the second rule, the first one's like; or, where the form is taller than
    # the room that Pi's full screen has for it and its last rows are not painted (CC-183), the blank line alone,
    # or nothing of the form's. What follows is Pi's foot in both.
    under = lines[keys + 1:]
    below = [line for line in (under[2:] if under[:2] == ["", rule] else under) if line]
    if len(below) > INPUT_BELOW_MOST or any(line[0] in (TOP[0], LEFT[0], BOTTOM, rule[0]) for line in below):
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
    """The batch that `screen` shows: the last frame on it whose top line is a batch's. None where there is none,
    where its title marks no page as shown or more than one, the review among them, and for a review whose frame
    has no bottom line. A page's frame may be cut off below as the box of one question may (`read_box`,
    `_editor`): its `box` and its `editor` are then None where the cut left too little."""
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
    body, whole = _framed(screen[tops[-1] + 1:])
    if on_review and not whole:
        return None  # the review is read whole: its last line says what its Enter does
    answered = tuple(mark[3] is not None for mark in marks)
    if on_review:
        return Batch(answered, None, None, _review(body))
    box = _box(body, whole)  # a page is the box of one question, cut off as one is (`read_box`; CC-183)
    return Batch(answered, shown[0], box, None,
                 None if box is not None else _editor(body, whole, BATCH_EDITOR_KEYS, 4))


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


def idle_line(screen: list[str]) -> str | None:
    """The first line of Pi's idle dialog where `screen`, a pane's lines top to bottom, shows it as what takes the next
    key, else None: the line that says how long the session sat idle and the line of its keys right under it, the last
    such pair on the screen, since a transcript may quote one above, and under them nothing but blank lines, Pi's own
    foot and what extensions draw there, IDLE_BELOW_MOST lines at the most, none of them a frame's or an edge of Pi's
    editor (_EDGE). The line is the same as long as one dialog stands. The words that were entered are not on the
    screen meanwhile, so it cannot say whose they are: a caller knows that by having looked before it typed
    (`executors.conductor._own_way`), or does not need to (`executors.idlewait`)."""
    lines = [line.rstrip() for line in screen]
    found = [index for index in range(len(lines) - 1) if IDLE.fullmatch(lines[index])
             and len(lines[index + 1]) >= IDLE_KEYS_LEAST and IDLE_KEYS.startswith(lines[index + 1])]
    below = [line for line in lines[found[-1] + 2:] if line] if found else []
    if not found or len(below) > IDLE_BELOW_MOST \
            or any(line[0] in (TOP[0], LEFT[0], BOTTOM) or _EDGE.fullmatch(line) for line in below):
        return None
    return lines[found[-1]]


def idle_prompt(screen: list[str]) -> bool:
    """Whether `screen` shows Pi's idle dialog (`idle_line`): False, and not None, where it shows none, since
    `executors.native.box_on` takes None for a screen that says nothing."""
    return idle_line(screen) is not None


# Pi's own editor (CC-235). Pi draws its text between two EDGES, lines of a rule as wide as the pane (real captures of
# Pi 1.10.0 and 1.11.0, `tests/fixtures/pi_editor.json`). The upper one carries Pi's spinner and its word while Pi
# works, and `<n> more` after an arrow where the text has lines above those that are shown. Whether the editor takes the
# keys is told by the terminal's CURSOR, hidden or not: at the end of the text, on the line over the lower edge. No
# frame tells it: a dialog drawn over the transcript leaves the empty editor on the screen, and the cursor where the
# last line drawn ended, at the pane's last column maybe.
_EDGE = re.compile(r"\u2500\u2500.{16,}\u2500\u2500")
_HIDDEN = re.compile(r" \u2191 \d+ more ")
# What Pi shows in place of a long paste, more than ten lines or 1,000 characters of it (`Editor.handlePaste`)
_MARK = re.compile(r"\s*\[paste #\d+ \+?(\d+) (lines|chars)\]")
_TONES = re.compile("[\U0001f3fb-\U0001f3ff]")  # an emoji's skin tone, which is drawn in the emoji's own cells
MARGIN_MOST = 3  # the columns that Pi leaves free at the editor's side, at the most (its `editorPaddingX`)


@dataclass(frozen=True)
class Composer:
    """Pi's own editor on a screen: `text`, the lines that it shows, as one text, empty for an editor that holds
    nothing; `cut`, whether the text has lines above them that it does not show; and `working`, whether Pi is at work
    by the editor's upper edge, which then carries its spinner and a word."""
    text: str
    cut: bool
    working: bool = field(default=False, compare=False)


def composer(screen: list[str], column: int, row: int) -> Composer | None:
    """Pi's own editor on `screen`, a pane's lines top to bottom without their trailing spaces, where it takes the
    keys: the last two edges, with the terminal's cursor, at `column` and `row`, each from 0, on the line over the
    lower one at the end of what stands there; else None. An empty line does not show Pi's margin, nor a line the space
    that it ends in, so the cursor may be that far past the characters that are seen; and one cell more for each that a
    selector makes an emoji, which `cells` counts as one."""
    edges = [index for index, line in enumerate(screen) if _EDGE.fullmatch(line)]
    if len(edges) < 2 or not edges[-2] < row == edges[-1] - 1:
        return None
    past = column - cells(_TONES.sub("", screen[row]))
    if not 0 <= past <= MARGIN_MOST + screen[row].count("\ufe0f"):
        return None
    above = _HIDDEN.sub("", screen[edges[-2]])
    return Composer("\n".join(screen[edges[-2] + 1:edges[-1]]), above != screen[edges[-2]], above.strip("\u2500") != "")


def drafted(screen: list[str]) -> bool:
    """Whether something stands between the last two edges on `screen`: a line that is half written, wherever the cursor
    is in it, or a dialog in the editor's place. What is typed then goes behind it, or into it."""
    edges = [index for index, line in enumerate(screen) if _EDGE.fullmatch(line)]
    return len(edges) > 1 and any(screen[edges[-2] + 1:edges[-1]])


def pasted(text: str) -> str:
    """`text` as it is pasted into Pi's editor: without the white space at its ends, which Pi takes off as it is
    entered; and with a space after a last backslash, since Enter right after one breaks the line and sends nothing."""
    text = text.strip()
    return text + " " if text.endswith("\\") else text


def holds(editor: Composer, text: str) -> bool:
    """Whether `editor` shows `text`, pasted into it while it was empty, and nothing else, white space apart: all of
    it; its end, where the editor hides the lines above; or Pi's mark of a long paste with the text's own count, of
    its lines or of its characters, which Pi counts as JavaScript does and with four spaces for a tab."""
    shown, wanted, mark = squeezed(editor.text), squeezed(text), _MARK.fullmatch(editor.text)
    if mark is not None and shown != wanted:
        units = text.replace("\t", "    ").encode("utf-16-le", "surrogatepass")
        return int(mark[1]) == (text.count("\n") + 1 if mark[2] == "lines" else len(units) // 2)
    return shown == wanted or (editor.cut and shown != "" and wanted.endswith(shown))


UNSEEN = "unseen"  # `fits`: the call's box, with a comment's row that its window does not show


def fits(box: Box, asked: Asked) -> str | None:
    """Why `box` is not the box of the call `asked`, as it must be before a key is sent; None where it is. In
    order: `filter`, something was typed into its filter, so its numbers are not the call's, or it shows no
    option at all for it (`Box.unmatched`; CC-190); `question`, it does
    not begin with the question's opening words, OPENING_MOST characters of them at the most; `options`, its rows
    are not the call's options, each under its own number with its own title, in order and all of them, or, where
    the box shows a window of them, those it shows, with as many rows in all as the call gives it (below); `comment`,
    a comment is turned on, so that Enter would open its editor and choose nothing; `pointer`, the pointer is on no
    row, or on more than one. And one answer that is no refusal: UNSEEN, the call's box by all of that, whose
    window does not show a comment's row that its count says it has, so that the row's state is owed before an
    Enter (CC-184; `executors.native._peek`). An option that a window shows ALONE may be cut off at the list's room
    (`renderSingleSelectRows`: the highlighted one's own lines, as many as fit): it is the call's by its number,
    its whole title, and a beginning of its description."""
    if box.query or box.unmatched:
        return "filter"
    question = squeezed(asked.question or "")
    if not question or not box.prompt.startswith(question[:OPENING_MOST]):
        return "question"
    options = [row for row in box.rows if row.number is not None]
    numbers = [row.number for row in options]
    if options:
        if numbers != list(range(numbers[0], numbers[0] + len(numbers))) or numbers[-1] > len(asked.options):
            return "options"
    elif not box.rows:
        return "options"  # no row at all; and no option: the call's only as a window of the list's last rows (below)
    alone = box.window is not None and len(box.rows) == 1
    for row in options:
        title, description = asked.options[row.number - 1]
        full = squeezed(title) + squeezed(description or "")
        if row.text not in (squeezed(title), full) \
                and not (alone and row.text.startswith(squeezed(title)) and full.startswith(row.text)):
            return "options"
    # A window shows the pointer's row, the rows after it that fit and then those before it, so the rows after
    # the options may be out of it, or be all that it shows. The typed answer's row is the call's to say
    # (`Asked.freeform`). The comment's is not the record's: it is counted where the window shows it, and where
    # the count says that it is there and the window does not show it, the box is the call's with that row's
    # state UNSEEN. And the window's own line names the row that the pointer is on, which must be the row that
    # shows the pointer: an option under its number, the comment's row after the options, the typed row last.
    rows = len(asked.options) + (box.comment is not None) + asked.freeform
    marked = [index for index, row in enumerate(box.rows) if row.selected]
    owed = False
    if box.window is None:
        if numbers != list(range(1, len(asked.options) + 1)):
            return "options"
    else:
        owed = box.comment is None and box.window == rows + 1 and box.freeform <= asked.freeform
        if box.window != rows and not owed:
            return "options"
        if len(marked) == 1:
            row = box.rows[marked[0]]
            place = row.number or (box.window if box.freeform and marked[0] == len(box.rows) - 1
                                   else len(asked.options) + 1)
            if box.at != place:
                return "options"
    if box.comment:
        return "comment"
    if len(marked) != 1:
        return "pointer"
    return UNSEEN if owed else None
