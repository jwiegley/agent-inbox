"""Claude Code's `AskUserQuestion` dialog as a terminal shows it (the contracts' C8.16): what the gateway reads of a
session's screen before it sends a key to it, and again before it sends Enter. It reads; it detects nothing.
Whether a question is open, and what it asks, is the session's own transcript's to say (`readers.claudenative`);
the screen is looked at only to be sure that the keys about to be sent will land in that question's dialog, on the
row that was meant.

Claude Code's source is not read here: the forms are those of real dialogs of Claude Code 2.1.329, as tmux captured
them (`tests/fixtures/claude_boxes.json`). The dialog of ONE question that takes ONE choice, top to bottom:

- a rule across the pane, a line of `RULE` alone;
- the header, a space, an empty ballot box and the question's `header`;
- a blank line; the question, on one line, or wrapped onto several, each then behind a bar (`BAR`), and where it
  has several paragraphs, a line that holds the bar alone between two of them (`BARE`; seen on 2026-12-01, the
  screen's `paragraphs-1` built in that capture's layout); a blank line;
- a row for each option, `<pointer> <number>. <label>`, the pointer `POINTER` on the highlighted row and a space
  on the others, and under it the option's description, indented, wrapped onto as many lines as it takes;
- the row of the typed answer, numbered after the last option, `Type something.`, or the words typed into it,
  which wrap under it as a description does (C8.19);
- a rule; the row `Chat about this`, numbered after that; a blank line;
- the foot, a line that begins `Enter to select` and ends `Esc to cancel`.

**A question whose options have previews** is drawn otherwise, and is read too: the rows stand in a column at
the left, each `<pointer> <number>. <label>` with no description, a label too long for the column going on at the
next line under it; beside them, from the first row's line down, a box holds the pointed option's preview, and a
line of notes follows it; there is no row of a typed answer; and `Chat about this` stands under the rule with no
number. While the pointer is on `Chat about this` the list keeps its mark on the option it last stood on, so the
pointer is then that row's alone. Only the column of the list is read: what the box holds is not.

A dialog of several questions, and one whose question takes several choices, have another header, a row of tabs
between arrows that ends in `Submit`. Neither is a dialog of one question, and `read_box` gives None for each;
they are read by `read_tabs` ("A dialog of several questions", C8.18, and "A question that takes several
options", CC-179, below): the line of tabs, and under it the tab that is shown, as the dialog of one question or
as the dialog of boxes, or the review of answers that such a dialog ends with. A dialog whose top or foot is off
the screen is read by neither: with its line of tabs still on the screen, `read_tabs` gives that line and
nothing under it.

**A digit is never sent to this dialog.** In it a digit chooses its option AND submits, at once, so no key that
moves the pointer could be told from one that answers. The pointer is moved with Down and Up, which submit nothing.

**The dialog as Claude Code 2.1.346 draws it** (captures of 2026-12-16, a scratch session's at 108 columns:
`tests/fixtures/claude_dialog_346.json`) is read too, beside the one above, which a session keeps until it is
started anew. Every line of it that holds anything stands two columns in (`INDENT`), and top to bottom it is:

- a rule across the pane, from the pane's first column;
- the header, `Ask`, a middle dot and the question's `header`; a blank line;
- the question, on one line, or wrapped onto several, each behind the bar, the bar alone between two of its
  paragraphs (the capture `paragraphs-long-label`), and NO blank line under it;
- the options' rows and their descriptions as before, then the typed answer's row, `Type something else`;
- a blank line and the foot, which begins with the arrows, `to navigate`, and ends `esc to cancel`.

No line of those captures reaches the pane's last three columns (`_Layout.edge`): a line that would is wrapped
before them, a question's, a description's and a label's alike (the captures of 2.1.351 measure the edge itself,
below). **A label too long for its row** goes on at the next line,
set in exactly as far as the description that follows it (`paragraphs-long-label`), so the screen alone does not
say where the label ends. The row's words are compared whole, label and description squeezed together, so the
row is its option's all the same (`fits`). What the row is read to hold by itself is its line as the label and
the lines under it as the description, and it says whether that is known (`Row.whole`): it is where the first
word of the line under the row's would have stood on the row's own line had it been the label's, and it is not
where that line is full, which a label that wraps and a label that ends at the edge over a description both
leave. A question read from such a screen with no call to hold it to is then not read (`asked_on`).

There is no rule under the rows and no `Chat about this`: the typed answer's row is the dialog's last, and
`Box.chat` is None. **A question that takes several options** has that same header and no line of tabs, a box
before each label, `[ ]` or the box checked, its descriptions four columns further in, a box on the typed answer's
row too, and under that the row `Submit` with no number; it is read as the dialog of boxes (`Checks`, which
`read_tabs` gives with the one header), and is no dialog of one choice. **A dialog of several questions** has in
the header's place the line of tabs, `Ask`, each question's header, a check mark after one that is answered, and
`Submit`, with nothing to mark the tab that is shown but its colour; under it the question's dialog, or the
review: a line for each question, its header, a colon and its answer, or `Not answered`, and the two rows `Submit
answers` and `Cancel`. A tab that is shown again after its question was answered has a check mark after the label
of the option taken, which is no word of the label. **No question with previews is drawn so, and none is read**:
the `AskUserQuestion` of Claude Code 2.1.346, as it is managed on hera, refuses a call that gives an option a
preview, before any dialog is drawn, `InputValidationError: Only an option's label and description are shown
here, not previews.` (the capture `preview-rejected`, 2026-12-16), so no capture holds one, and a screen that
showed a preview's box under this header would be no dialog that is known.

What the captures show of its keys: Down on the typed answer's row, the last, leaves the pointer there. **Up on
the first row takes the pointer round to that last row** (`up-on-first`), where Enter would submit what the row
holds. So no key of the gateway's is an Up sent while the pointer stands on the first row: an Up is sent only
from a row that has one over it, and is seen to land on that one (`native.walk`, `nativetext.claude_to_typed`,
`nativechecks.to_options`, and in the review `nativeform._claude_prove`, from `Cancel`). The typed answer's row
shows the words typed into it in the place of `Type something else`; in the dialog of boxes an option's digit
toggles its box while the pointer stands on an option's row, as before; and Enter on the row `Submit` of a dialog
of ONE question that takes several options answers the call at once, with no review (`Checks.submits`). **In a
dialog of several questions the row under the boxes is `Next` at every step, the last among them**
(`form-last-multi-on-next`), where the earlier layout has `Submit` at the last (`action_of`); Enter on it goes on,
to the next question or, from the last, to the review (`form-last-multi-review`). **The review's pointer goes
round at both ends**: Down on `Submit answers` takes it to `Cancel` and Up on `Cancel` back, the two keys that
prove the review live before its Enter (`nativeform._claude_prove`; the captures `review-pointer-cancel` and
`review-pointer-cancel-up`); Down on `Cancel` takes it round to `Submit answers`, and Up on `Submit answers`
round to `Cancel` (`review-pointer-cancel-down`, `review-pointer-submit-up`), and neither is ever sent.

**Claude Code 2.1.351 draws that same dialog** (captures of 2026-12-17, the day hera's build moved to it, made
with the keys and the words of those above, at 108 columns: `tests/fixtures/claude_dialog_351.json`). Each of the
33 screens of a dialog that the fixture of 2.1.346 holds came out line for line, the tool's refusal of previews
word for word, and the transcript gained the same results (`claude_results_351.json`). Nothing here reads it
otherwise, and nothing tells the two apart. What its captures add is a measure of the edge (`edge-rows`, and
`edge-rows-120` in a pane of 120 columns): a label's line and a description's reach the pane's last column but
two, 106 cells of 108 and 118 of 120, and a line that would end one cell further is wrapped before its last word;
a question's line reaches there too (`paragraphs-long-label-120`), and words typed into the typed answer's row
are wrapped a cell sooner (`single-typed-long`). No capture of 2.1.346 holds a line that says whether it wrapped
a label or a description there or a cell sooner. So `_Layout.edge` stays three: `_whole` takes a row's line to
hold one cell less than this dialog writes to, calls a row not known whose word had room by that one cell, and
never calls one known that is not.

Every comparison of words is made with all white space taken out of both sides, since the dialog wraps what it
shows at the width it has (`pibox.squeezed`).
"""
import dataclasses
import re
from dataclasses import dataclass

from agent_inbox.executors.pibox import OPENING_MOST, cells, squeezed
from agent_inbox.readers.claudenative import JOIN, Question, joinable, joined

POINTER = "\u276f"
BAR = "\u2502 "  # what each line of a question that wraps stands behind
BARE = BAR.rstrip()  # a line of such a question that holds no words: the blank line between two paragraphs
FREEFORM = "Type something."  # the typed answer's row
FREEFORM_BOX = "Type something"  # and that of a dialog of boxes, which has a box of its own and no period
CHAT = "Chat about this"
FOOT, FOOT_END = "Enter to select", "Esc to cancel"
RULE_LEAST = 20  # the least width of a rule: a pane narrower than this shows no dialog that is read
_RULE = re.compile(rf"\u2500{{{RULE_LEAST},}}(?: \S.*)?")  # the last rule of a pane may end in the session's name
_HEADER = re.compile(r" \u2610 (\S.*)")
_ROW = re.compile(rf"({POINTER}| ) (\d{{1,2}})\. (\S.*)")
_MORE = re.compile(r" {5}(\S.*)")  # a label's later line, or a description's
BOX_TOP = "\u250c"  # the corner at which the preview's box begins, on the first row's line
_BOX_TOP = re.compile(r"\u250c\u2500+\u2510?")
_BESIDE = ("\u250c", "\u2502", "\u2514", "Notes: ")  # what stands beside the list, in the preview's column
_LABEL_MORE = re.compile(r" {4}(\S.*)")  # a label's later line, in the list's column
_CHAT_ROW = re.compile(rf"({POINTER}| ) {re.escape(CHAT)}")


@dataclass(frozen=True)
class _Layout:
    """How one version of Claude Code draws the dialog, where the two that are read differ (the module's
    docstring), the later one's lines read without their indent (`_undented`): `freeform` and `freeform_box`,
    what the typed answer's row shows while it holds no words, in the dialog of one choice and in the dialog of
    boxes; `foot`, how the foot begins and ends; `gap`, whether a blank line stands between the question and the
    rows; `chat`, whether a rule and the row `Chat about this` stand under the rows; and `taken`, what stands
    after the label of the option that a tab's question was answered with, when its tab is shown again, the empty
    text where nothing is known to; and `edge`, the columns at the pane's right that a row's line is taken not
    to reach, a line that would being wrapped before them, None where no capture says (`_whole`)."""
    freeform: str
    freeform_box: str
    foot: tuple[str, str]
    gap: bool
    chat: bool
    taken: str = ""
    edge: int | None = None


INDENT = "  "  # what Claude Code 2.1.346 sets every line of the dialog in by, the rule over it apart
FREEFORM_346 = "Type something else"  # its typed answer's row, with a box before it in a dialog of boxes
FOOT_346, FOOT_END_346 = "\u2191/\u2193 to navigate", "esc to cancel"
_HEADER_346 = re.compile(r"  Ask \u00b7 (\S.*)")
_OUTSIDE = "\x00"  # in the place of a line that does not stand behind the indent: it is in no form of the dialog's
_UNTIL_336 = _Layout(FREEFORM, FREEFORM_BOX, (FOOT, FOOT_END), True, True)  # 2.1.329 to 2.1.336, as captured
_FROM_346 = _Layout(FREEFORM_346, FREEFORM_346, (FOOT_346, FOOT_END_346), False, False, " \u2714", 3)


def _undented(lines: list[str]) -> list[str]:
    """The lines under the header of a dialog that Claude Code 2.1.346 drew, each without the indent that it stands
    behind; a blank line as it is; and a line that does not stand behind it, as the rule that ends a pane does
    not, made one that is in no form of the dialog's (`_OUTSIDE`)."""
    return [line[len(INDENT):] if line.startswith(INDENT) else line if line == "" else _OUTSIDE for line in lines]


@dataclass(frozen=True)
class Row:
    """One option's row: its number, as the dialog numbers it; `text`, its words squeezed, the label's and under
    it the description's; and whether the pointer is on it."""
    number: int
    text: str
    selected: bool
    # The row's own words as the dialog draws them, for a reader with no call to take them from (C8.20): the
    # row's line, and under it its later lines, each joined by a space. They take no part in a comparison.
    label: str = dataclasses.field(default="", compare=False)
    description: str | None = dataclasses.field(default=None, compare=False)
    # Whether `label` is known to be the label whole, and `description` so the description. False where the
    # row's line is full to the edge at which the dialog wraps, so that the line under it may be the label's
    # own (`_whole`); True for a row of the earlier layout, which is not judged.
    whole: bool = dataclasses.field(default=True, compare=False)


@dataclass(frozen=True)
class Box:
    """The dialog of one question on a screen: `header` and `prompt`, its header's and its question's words,
    squeezed; `rows`, its options' in the screen's order, numbered from 1; `typed` and `chat`, the numbers of the
    typed answer's row and of `Chat about this`, the two after the options; and `pointed`, the numbers of the rows
    that the pointer is on, those two among them. `preview` says that it is the dialog of a question whose
    options have previews: its rows hold the labels alone, it has no typed answer's row, `typed` None, and
    `chat` is the number after its last option's, the row that Down from that option reaches. A dialog that
    Claude Code 2.1.346 drew has no `Chat about this`: its `chat` is None, and its typed answer's row is its
    last."""
    header: str
    prompt: str
    rows: tuple[Row, ...]
    typed: int | None
    chat: int | None
    pointed: tuple[int, ...]
    preview: bool = False
    # The words that the typed answer's row holds, squeezed, its later lines with its first; None while it shows
    # its placeholder, FREEFORM, and for a dialog with no such row (C8.19).
    typed_text: str | None = None
    # The header's and the question's own words as drawn, wrapped lines joined by a space (C8.20).
    title: str = dataclasses.field(default="", compare=False)
    question: str = dataclasses.field(default="", compare=False)

    def highlighted(self) -> int | None:
        """The number of the row that the pointer is on, an option's or one of the two after them; None where it
        is on none, or on more than one."""
        return self.pointed[0] if len(self.pointed) == 1 else None


def read_box(screen: list[str]) -> Box | None:
    """The dialog of one question that `screen` shows, a pane's lines top to bottom as tmux captures them, each
    without the spaces at its end: the last header on the screen that stands under a rule, read down to its foot.
    None where there is none, and where it is there and cannot be read as one: a line in no form of the dialog's,
    a number out of its order, or no foot."""
    heads = [index for index, line in enumerate(screen)
             if index and (_HEADER.fullmatch(line) or _HEADER_346.fullmatch(line))
             and _RULE.fullmatch(screen[index - 1])]
    if not heads:
        return None
    at = heads[-1]
    if (head := _HEADER_346.fullmatch(screen[at])) is not None:
        # As 2.1.346 draws it a question that takes several options has this header too: the boxes first, as
        # under a line of tabs (`read_tabs`), and a dialog of boxes is no dialog of one choice.
        under = _undented(screen[at + 1:])
        box = None if _checks(under, _FROM_346) is not None else _dialog(squeezed(head[1]), under, _FROM_346,
                                                                         len(screen[at - 1]))
    else:
        head = _HEADER.fullmatch(screen[at])
        box = _dialog(squeezed(head[1]), screen[at + 1:])
    return None if box is None else dataclasses.replace(box, title=head[1].strip())


def _dialog(header: str, under: list[str], layout: _Layout = _UNTIL_336, width: int = 0) -> Box | None:
    """The dialog of one question from `under`, the screen's lines under its header's line, or under the line of
    tabs of a dialog of several: the blank line, the question, the rows, to the foot (`read_box`), as `layout`
    has them, the lines of 2.1.346's without their indent (`_undented`). A line of the question that is the bar
    alone (`BARE`) is one of its lines, behind the bar and empty: the blank line between two paragraphs, which
    adds nothing to its words, wherever it stands. `width` is the pane's, as the rule over the dialog gives it,
    by which a row says whether its label is known whole (`_whole`); 0 where it is not known."""
    asked = _asked_of(under, layout)
    if asked is None:
        return None
    prompt, words, at = asked
    rest = under[at:]
    if rest and BOX_TOP in rest[0]:  # options with previews: read as 2.1.336 drew them, and no later form is known
        return _with_previews(header, prompt, rest) if layout.chat else None
    lines = iter(rest)
    # each [number, squeezed text, selected, the row's own words, its later lines, the cells of its line]
    found: list[list] = []
    for line in lines:  # the rows, to the rule after them, or to the blank line where no rule follows them
        if _RULE.fullmatch(line) if layout.chat else line == "":
            break
        if (row := _ROW.fullmatch(line)) is not None:
            # The mark of the option that this tab's question was answered with is no word of its label
            label = row[3].removesuffix(layout.taken).rstrip() or row[3] if layout.taken else row[3]
            found.append([int(row[2]), squeezed(label), row[1] == POINTER, label, [], cells(line)])
        elif (more := _MORE.fullmatch(line)) is not None and found:
            found[-1][1] += squeezed(more[1])
            found[-1][4].append(more[1].strip())
        else:
            return None
    else:
        return None
    last = None
    if layout.chat:
        last = _ROW.fullmatch(next(lines, None) or "")
        if last is None or next(lines, None) != "":
            return None
    foot = next(lines, None) or ""
    if not (foot.startswith(layout.foot[0]) and foot.endswith(layout.foot[1])):
        return None
    if len(found) < 2 or [row[0] for row in found] != list(range(1, len(found) + 1)):
        return None
    typed = found.pop()  # the last numbered row of the rows: its placeholder, or the words typed into it
    if last is not None and (last[3] != CHAT or int(last[2]) != typed[0] + 1):
        return None
    chat = None if last is None else int(last[2])
    pointed = [row[0] for row in (*found, typed) if row[2]] + ([chat] if last is not None and last[1] == POINTER
                                                               else [])
    held = None if typed[3] == layout.freeform and typed[1] == squeezed(layout.freeform) else typed[1]
    rows = tuple(Row(number, text, selected, own.strip(), " ".join(later) or None,
                     _whole(long, later, layout, width))
                 for number, text, selected, own, later, long in found)
    return Box(header, prompt, rows, typed[0], chat, tuple(pointed), typed_text=held, question=words)


def _whole(long: int, later: list[str], layout: _Layout, width: int) -> bool:
    """Whether the line of an option's row holds its label whole, so that `later`, the lines under it, are its
    description: `long` is how many cells the row's line takes as `_dialog` reads it, and `width` the pane's, a
    terminal wrapping by cells and a capture giving a character of two cells once (`pibox.cells`). The dialog
    wraps a line before the pane's last `layout.edge` columns, at a space, and a label's later line is set in as
    a description's is, so only this is known: where the first word of the line under the row's would have stood
    on the row's own line with a space before it, that line was not wrapped, and what follows is the description.
    Where it would not have, the line under it is the label's own or the first of a description under a label
    that ends at the edge, and which is not known: False. True with no line under the row; and True, as before,
    for a layout whose edge no capture gives and for a pane whose width is not known, which judge nothing. The
    edge is the captures' of 2.1.346 at 108 columns, taken to hold at any width. Those of 2.1.351, at 108 and at
    120 columns, show a row's line reach one cell further than it allows (the module's docstring): the room
    counted here is then one cell short of the dialog's own, which can make this False where the label is whole
    and never True where it is not."""
    if not later or layout.edge is None or not width:
        return True
    room = width - layout.edge - len(INDENT)  # the most that a line may hold, read without its indent
    return long + 1 + cells(later[0].split()[0]) <= room


def _asked_of(under: list[str], layout: _Layout = _UNTIL_336) -> tuple[str, str, int] | None:
    """The question that stands at the head of `under`, the screen's lines under a dialog's header or its line of
    tabs: its words squeezed; as they are drawn, wrapped lines joined by a space; and where in `under` the rows
    begin. None where they do not begin with a blank line and a question in its form (`_dialog`). Where the
    layout has a blank line under the question, the question is every line to that one; where it has none
    (2.1.346), the lines behind the bar, or with none behind it the one line."""
    if not under or under[0] != "":
        return None
    if layout.gap:
        end = next((index for index in range(1, len(under)) if under[index] == ""), None)
        if end is None:
            return None
        rows = end + 1
    else:
        end = 1
        while end < len(under) and (under[end].startswith(BAR) or under[end] == BARE):
            end += 1
        rows = end = max(end, 2)  # behind no bar: the one line
    asked = under[1:end]
    barred = [line.startswith(BAR) or line == BARE for line in asked]
    if not asked or (any(barred) and not all(barred)) \
            or (not any(barred) and (len(asked) != 1 or asked[0][:1] in ("", " ", _OUTSIDE))):
        return None
    # Each line's own words: a line behind the bar without it, and the bar alone, a paragraph's end, none.
    parts = [(line[len(BAR):] if is_barred else line).strip() for line, is_barred in zip(asked, barred)]
    prompt = squeezed("".join(parts))
    if not prompt:
        return None  # bars alone: a question of no words
    return prompt, " ".join(part for part in parts if part), rows


def _with_previews(header: str, prompt: str, lines: list[str]) -> Box | None:
    """The dialog of a question whose options have previews, from `lines`, the screen after the blank line under
    its question (the module's docstring); None where it cannot be read as one. The list's column ends where the
    preview's box begins on the first row's line, and each later line is read in that column alone, while what
    stands beside it is the box, the line of notes, or nothing."""
    column = lines[0].index(BOX_TOP)
    if _BOX_TOP.fullmatch(lines[0][column:]) is None:
        return None
    found: list[list] = []  # each [number, squeezed label, selected]
    rest = iter(lines)
    for line in rest:
        if _RULE.fullmatch(line):
            break
        left, beside = line[:column].rstrip(), line[column:]
        if beside and not beside.startswith(_BESIDE):
            return None
        if not left:
            continue
        if (row := _ROW.fullmatch(left)) is not None:
            found.append([int(row[2]), squeezed(row[3]), row[1] == POINTER])
        elif (more := _LABEL_MORE.fullmatch(left)) is not None and found:
            found[-1][1] += squeezed(more[1])
        else:
            return None
    else:
        return None
    last = _CHAT_ROW.fullmatch(next(rest, None) or "")
    if last is None or next(rest, None) != "":
        return None
    foot = next(rest, None) or ""
    if not (foot.startswith(FOOT) and foot.endswith(FOOT_END)):
        return None
    if len(found) < 2 or [row[0] for row in found] != list(range(1, len(found) + 1)):
        return None
    chat = len(found) + 1
    # On `Chat about this` the list keeps the mark of the option that the pointer left: the pointer is the row's
    pointed = (chat,) if last[1] == POINTER else tuple(number for number, _, selected in found if selected)
    return Box(header, prompt, tuple(Row(number, text, selected and last[1] != POINTER)
                                     for number, text, selected in found), None, chat, pointed, preview=True)


# A dialog of several questions (C8.18).

TABS = re.compile(r"\u2190  ((?:[\u2610\u2612] \S.*?  )+)\u2714 Submit  \u2192")
_TAB = re.compile(r"([\u2610\u2612]) (\S.*?)  (?=[\u2610\u2612]|$)")
TICKED = "\u2612"
REVIEW = "Review your answers"
_ASKED = re.compile(r" \u25cf (\S.*)")  # a question of the review
_ASKED_MORE = re.compile(r" {3}(?!\u2192 )(\S.*)")  # its later line
_GIVEN = re.compile(r" {3}\u2192 (\S.*)")  # and the answer under it
_GIVEN_MORE = re.compile(r" {3,}(?!\u2192 )(\S.*)")  # the later line of an answer that wraps, set in under it
# What each line of a question of several paragraphs stands behind in the review, the bar alone between two of
# them (a capture of 2026-12-01, the screen's `paras-review`): what follows it is the line as any question's.
REVIEW_BAR = " " + BARE
SUBMIT, CANCEL = "Submit answers", "Cancel"  # the review's two rows, 1 and 2
# The line that Claude Code 2.1.336 draws between the review's answers and its two rows, a blank line under it
# (captures of 2026-12-09, the screens `v336-two-review` and `v336-one-review`); 2.1.329 drew none.
READY = "Ready to submit your answers?"
# The line of tabs as Claude Code 2.1.346 draws it (the module's docstring): `Ask`, each header, three spaces after
# each, a check mark after one that is answered, and `Submit`.
TABS_346 = re.compile(r"  Ask  (\S.*?)   Submit")
_TAB_GAP, _TAB_DONE = "   ", " \u2714"


@dataclass(frozen=True)
class Tabs:
    """The dialog of several questions on a screen: `headers`, each tab's header as the line of tabs shows it, with
    whether it is ticked, answered; and then one of two. `box`, the tab that is shown, read as the dialog of one
    question is, its own header not known from the screen, since the line of tabs marks the tab that is shown
    by its colour alone (`shown_tab` knows it by its question). Or `review`, the review of the answers, each
    question's words with its answer's, squeezed, and `submit`, the row that the pointer is on there, 1 for
    `Submit answers` and 2 for `Cancel`, None for neither or both. Or `checks`, the tab of a question that takes
    several options, its boxes (`Checks`; CC-179): a dialog of ONE such question has the line of tabs too, with
    its one header. All None for a screen that shows the line of tabs over anything else.

    As Claude Code 2.1.346 draws it, a dialog of ONE question that takes several options has no line of tabs: it
    is read here all the same, its `headers` the one header of its own line, never ticked. And its review names
    each question by its header, not by its words: `by_header` says so, and each pair of `review` then begins
    with the header, squeezed (`asks`)."""
    headers: tuple[tuple[str, bool], ...]
    box: Box | None
    review: tuple[tuple[str, str], ...] | None
    submit: int | None
    checks: "Checks | None" = None
    by_header: bool = False


def read_tabs(screen: list[str]) -> Tabs | None:
    """The dialog of several questions that `screen` shows: the last line of tabs on the screen that stands under
    a rule, and what stands under it. None where there is no such line. The header of a dialog of one question as
    Claude Code 2.1.346 draws it is such a line where boxes stand under it, and else none."""
    heads = [index for index, line in enumerate(screen)
             if index and (TABS.fullmatch(line) or TABS_346.fullmatch(line) or _HEADER_346.fullmatch(line))
             and _RULE.fullmatch(screen[index - 1])]
    if not heads:
        return None
    at = heads[-1]
    if TABS.fullmatch(screen[at]) is None:
        return _tabs_346(screen[at], _undented(screen[at + 1:]), len(screen[at - 1]))
    listed = TABS.fullmatch(screen[at])[1]
    headers = tuple((tab[2], tab[1] == TICKED) for tab in _TAB.finditer(listed))
    if "".join(f"{mark} {name}  " for mark, name in ((TICKED if ticked else "\u2610", name)
                                                      for name, ticked in headers)) != listed:
        return None
    under = screen[at + 1:]
    if len(under) > 1 and under[0] == "" and under[1] == REVIEW:
        review, submit = _review(under[2:])
        return Tabs(headers, None, review, submit)
    # The boxes first: a dialog of boxes whose options have no descriptions has the lines of a dialog of one
    # choice too, its row `Submit` in the place of a typed answer's later line, and would be read as one whose
    # labels begin with their boxes.
    checks = _checks(under)
    return Tabs(headers, None if checks is not None else _dialog("", under), None, None, checks)


def _tabs_346(line: str, under: list[str], width: int = 0) -> Tabs | None:
    """`read_tabs` for a dialog that Claude Code 2.1.346 drew: `line`, its line of tabs, or the header of a dialog
    of one question, and `under`, the lines under it without their indent, in a pane `width` columns wide. None
    for that header over anything but boxes, and for a line of tabs out of its form. The boxes under a line of
    tabs have the row `Next` at the dialog's last question too (`Checks.ends`)."""
    if (head := _HEADER_346.fullmatch(line)) is not None:
        checks = _checks(under, _FROM_346)
        return None if checks is None else Tabs(((head[1].strip(), False),), None, None, None,
                                                dataclasses.replace(checks, submits=True))
    headers = tuple((name.removesuffix(_TAB_DONE), name.endswith(_TAB_DONE))
                    for name in TABS_346.fullmatch(line)[1].split(_TAB_GAP))
    if any(not name or name != name.strip() for name, _ in headers):
        return None
    review, submit = _review_346(under, headers)
    if review is not None:
        return Tabs(headers, None, review, submit, by_header=True)
    checks = _checks(under, _FROM_346)  # the boxes first, as under the earlier line of tabs
    if checks is not None:
        return Tabs(headers, None, None, None, dataclasses.replace(checks, ends=NEXT_ROW))
    return Tabs(headers, _dialog("", under, _FROM_346, width), None, None, None)


def _review_346(lines: list[str], headers: tuple) -> tuple[tuple[tuple[str, str], ...] | None, int | None]:
    """The review as Claude Code 2.1.346 draws it, from `lines`, the lines under its line of tabs without their
    indent: each question's header, squeezed, with its answer, and the row that its pointer is on; (None, None)
    where it cannot be read as one with every question answered. A blank line; a line for each of `headers` in
    their order, the header, a colon, two spaces or more and the answer; a blank line; the two rows, `1. Submit
    answers` and `2. Cancel`; a blank line and the foot. A question whose tab is not ticked has no answer,
    whatever its line says (it says `Not answered`), and a review with one is not read. An answer long enough to
    wrap is read with its later lines, each set in to where the answers begin, as the capture `form-review-long`
    has one, or further; a review that draws them otherwise is not read at all."""
    rest = iter(lines)
    if next(rest, None) != "":
        return None, None
    found: list[list[str]] = []  # each [the header, squeezed, its answer]
    column = None
    for line in rest:
        if line == "":
            break
        name = headers[len(found)][0] if len(found) < len(headers) else None
        if name is not None and line.startswith(name + ":  ") and line[len(name) + 1:].strip():
            start = len(line) - len(line[len(name) + 1:].lstrip())
            if column is not None and start != column:
                return None, None  # the answers stand in one column
            column = start
            found.append([squeezed(name), squeezed(line[start:])])
        elif found and column is not None and line.startswith(" " * column) and line.strip():
            found[-1][1] += squeezed(line)
        else:
            return None, None
    else:
        return None, None
    rows = [_ROW.fullmatch(next(rest, None) or ""), _ROW.fullmatch(next(rest, None) or "")]
    gap, foot = next(rest, None), next(rest, None) or ""
    if None in rows or [(row[2], row[3]) for row in rows] != [("1", SUBMIT), ("2", CANCEL)] \
            or len(found) != len(headers) or not all(ticked for _, ticked in headers) \
            or gap != "" or not (foot.startswith(FOOT_346) and foot.endswith(FOOT_END_346)):
        return None, None
    pointed = [int(row[2]) for row in rows if row[1] == POINTER]
    return tuple((asked, answer) for asked, answer in found), pointed[0] if len(pointed) == 1 else None


def asks(tabs: Tabs, at: int, question: Question) -> bool:
    """Whether the line `at` of the review that `tabs` shows, from 0, is the one of `question`: by the question's
    opening words, OPENING_MOST characters of them at the most, or, where the review names its questions by their
    headers (2.1.346), by its header."""
    named = tabs.review[at][0]
    if tabs.by_header:
        return bool(named) and named == squeezed(question.header or "")
    words = squeezed(question.question or "")
    return bool(words) and named.startswith(words[:OPENING_MOST])


def _review(lines: list[str]) -> tuple[tuple[tuple[str, str], ...] | None, int | None]:
    """The review's questions with their answers, and the row that its pointer is on; (None, None) where it
    cannot be read: a blank line, each question on a line of its own and any later lines of it, its answer under
    it, a blank line, then, as 2.1.336 draws it, the line READY and a blank line under it, and the two rows,
    `1. Submit answers` and `2. Cancel`. A question of several paragraphs has
    every line of its own behind a bar (`REVIEW_BAR`), the bar alone between two paragraphs, and its answer behind
    none; a question's lines are all behind the bar or none of them is. An answer long enough to wrap, as words of
    John's own may be, is read with its later lines, each set in under its first; no capture holds one, and a
    review that draws them otherwise is not read at all."""
    rest = iter(lines)
    if next(rest, None) != "":
        return None, None
    found: list[list] = []  # each [the question, squeezed, its answer, whether its lines stand behind the bar]
    for line in rest:
        if line == "":
            break
        behind = line == REVIEW_BAR or line.startswith(REVIEW_BAR + " ")
        if behind:
            line = line[len(REVIEW_BAR):]
        asking = bool(found) and not found[-1][1]  # under a question that has no answer yet
        if (asked := _ASKED.fullmatch(line)) is not None:
            found.append([squeezed(asked[1]), "", behind])
        elif behind and not line.strip() and asking and found[-1][2]:
            continue  # the bar alone: the blank line between two paragraphs
        elif not behind and (given := _GIVEN.fullmatch(line)) is not None and asking:
            found[-1][1] = squeezed(given[1])
        elif (more := _ASKED_MORE.fullmatch(line)) is not None and asking and found[-1][2] == behind:
            found[-1][0] += squeezed(more[1])
        elif not behind and (more := _GIVEN_MORE.fullmatch(line)) is not None and found and found[-1][1]:
            found[-1][1] += squeezed(more[1])
        else:
            return None, None
    else:
        return None, None
    first = next(rest, None)
    if first == READY:  # 2.1.336: that line and a blank one stand over the rows
        if next(rest, None) != "":
            return None, None
        first = next(rest, None)
    rows = [_ROW.fullmatch(first or ""), _ROW.fullmatch(next(rest, None) or "")]
    if None in rows or [(row[2], row[3]) for row in rows] != [("1", SUBMIT), ("2", CANCEL)] \
            or not found or not all(answer for _, answer, _ in found):
        return None, None
    pointed = [int(row[2]) for row in rows if row[1] == POINTER]
    return tuple((asked, answer) for asked, answer, _ in found), pointed[0] if len(pointed) == 1 else None


def headed(tabs: Tabs, questions: tuple[Question, ...]) -> bool:
    """Whether the tabs are the call's questions' own: as many, each header the question's, in order."""
    return len(tabs.headers) == len(questions) and all(
        squeezed(name) == squeezed(question.header or "") and squeezed(name)
        for (name, _), question in zip(tabs.headers, questions))


def shown_tab(tabs: Tabs, questions: tuple[Question, ...]) -> int | None:
    """Which of the call's `questions` the dialog shows, from 0; None where it shows the review or cannot be
    read, where its tabs are not the call's questions' own, and where the question shown is not exactly one of
    them, by its words and its options (`fits`, the pointer apart)."""
    if tabs.box is None or not headed(tabs, questions):
        return None
    fitting = [index for index, question in enumerate(questions)
               if fits(dataclasses.replace(tabs.box, header=squeezed(question.header or "")), question)
               in (None, "pointer")]
    return fitting[0] if len(fitting) == 1 else None


def reviewed(tabs: Tabs, questions: tuple[Question, ...], typed: tuple = ()) -> tuple[str, ...] | None:
    """The answers that the review shows, the label of an option of each of the call's `questions` in their
    order; None where the dialog shows no review that can be read, where its tabs or its questions are not the
    call's, each question in its place by its opening words or its header (`asks`), or where an answer is not the
    label of exactly one
    of its question's options, as a typed answer is not. But where `typed` gives words for a question, the ones
    that the gateway itself typed as its answer (C8.19), and the review shows exactly those, the answer is those
    words."""
    if tabs.review is None or not headed(tabs, questions) or len(tabs.review) != len(questions):
        return None
    answers = []
    for index, ((_, answer), question) in enumerate(zip(tabs.review, questions)):
        if not asks(tabs, index, question):
            return None
        own = typed[index] if index < len(typed) else None
        labels = [label for label, _ in question.options if squeezed(label) == answer]
        if own is not None and squeezed(own) == answer:
            answers.append(own)
        elif question.multiple:
            several = joined_of(answer, question)
            if several is None:
                return None
            answers.append(several)
        elif len(labels) == 1:
            answers.append(labels[0])
        else:
            return None
    return tuple(answers)


# A question that takes several options (CC-179).

def joined_of(answer: str, question: Question) -> str | None:
    """The answer that `answer`, a review's line of a question that takes several options, squeezed, shows: the
    labels of one or more of the question's options, no option twice, joined (`joined`) in the order that the
    line has them, which is the order in which they were checked. None where the line is no such join, a label
    whose writing is not known being none of its parts (`joinable`), and where it is more than one such join."""
    labels = [label for label, _ in question.options]
    found: list[tuple[int, ...]] = []
    between = squeezed(JOIN)

    def walk(at: int, used: tuple[int, ...]) -> None:
        for index, label in enumerate(labels):
            word = squeezed(joined([label])) if squeezed(label) and joinable(label) else ""
            if index in used or not word or not answer.startswith(word, at) or len(found) > 1:
                continue
            end = at + len(word)
            if end == len(answer):
                found.append((*used, index))
            elif answer.startswith(between, end):
                walk(end + len(between), (*used, index))
    walk(0, ())
    return joined(labels[index] for index in found[0]) if len(found) == 1 else None


CHECK = "\u2714"  # in a box that is checked
SUBMIT_ROW, NEXT_ROW = "Submit", "Next"  # the row under it: `action_of` says which a question's is
ACTION = 0  # where the pointer is on that row, which has no number
_BOXED = re.compile(rf"({POINTER}| ) (\d{{1,2}})\. \[( |{CHECK})\] (\S.*)")
_BOXED_MORE = re.compile(r" {9}(\S.*)")  # a description's line, set in under its label
_ACTION_ROW = re.compile(rf"({POINTER}| ) {{4}}({SUBMIT_ROW}|{NEXT_ROW})")


@dataclass(frozen=True)
class Checked:
    """One option's row of a dialog of checkboxes: its number, its words squeezed, the label's and under it the
    description's, whether its box is checked, and whether the pointer is on it."""
    number: int
    text: str
    checked: bool
    selected: bool


@dataclass(frozen=True)
class Checks:
    """The dialog of a question that takes several options, as it stands under the line of tabs (the module's
    "A question that takes several options"): `prompt`, the question's words, squeezed; `rows`, its options' in
    the screen's order, numbered from 1; `typed`, the number of the typed answer's row, after them, with
    `typed_checked`, whether that row's box is checked, and `typed_text`, the words that it holds, squeezed, None
    while it shows its placeholder; `action`, the word of the row under it, SUBMIT_ROW or NEXT_ROW (`action_of`
    says which a question's is); `chat`, the number of `Chat about this`, None for a dialog that has no such
    row (2.1.346), whose last row is the one with no number; and `pointed`, where the pointer is, the rows'
    numbers and ACTION for the row that has none. `submits` says that Enter on the row SUBMIT_ROW answers the call
    at once: the dialog of ONE question as Claude Code 2.1.346 draws it, which has no review after it. `ends` is
    the word that the row has at the last question of the dialog that this one stands in, as the version that
    drew it has it: SUBMIT_ROW, but NEXT_ROW under the line of tabs that 2.1.346 draws, whose every step goes on
    by `Next` (the capture `form-last-multi-on-next`)."""
    prompt: str
    rows: tuple[Checked, ...]
    typed: int
    typed_checked: bool
    typed_text: str | None
    action: str
    chat: int | None
    pointed: tuple[int, ...]
    submits: bool = False
    ends: str = SUBMIT_ROW

    def highlighted(self) -> int | None:
        """Where the pointer is: an option's number, the typed row's, the chat row's, or ACTION; None where it
        is on no row, or on more than one."""
        return self.pointed[0] if len(self.pointed) == 1 else None

    def checked(self) -> tuple[int, ...]:
        """The numbers of the options whose boxes are checked, ascending."""
        return tuple(row.number for row in self.rows if row.checked)


def _checks(under: list[str], layout: _Layout = _UNTIL_336) -> Checks | None:
    """The dialog of checkboxes from `under`, the screen's lines under its line of tabs: the blank line, the
    question, a blank line, the options' rows each with its box and its description under it, the typed
    answer's row with a box of its own, the row SUBMIT_ROW or NEXT_ROW, a rule, `Chat about this`, a blank line
    and the foot. None where it cannot be read as one: a line in no form of its own, a number out of its order,
    fewer than two options, no foot. As `layout` has it for 2.1.346: the lines without their indent, under the
    header where the dialog is of one question, no blank line under the question, and under the row with no
    number a blank line and the foot, with no rule and no `Chat about this`; and none with a preview's box
    beside its first row, which no dialog that 2.1.346 draws has (`_dialog`)."""
    asked = _asked_of(under, layout)
    if asked is None:
        return None
    if not layout.chat and BOX_TOP in "".join(under[asked[2]:asked[2] + 1]):
        return None  # options with previews: no later form is known, and the tool refuses the call
    lines = iter(under[asked[2]:])
    found: list[list] = []  # each [number, squeezed text, checked, selected, the row's own words]
    action = None
    for line in lines:  # the rows, to the row that submits or goes on
        if (row := _BOXED.fullmatch(line)) is not None:
            found.append([int(row[2]), squeezed(row[4]), row[3] == CHECK, row[1] == POINTER, row[4]])
        elif (more := _BOXED_MORE.fullmatch(line)) is not None and found:
            found[-1][1] += squeezed(more[1])
        elif (action := _ACTION_ROW.fullmatch(line)) is not None:
            break
        else:
            return None
    if action is None:
        return None
    last = None
    if layout.chat:
        if _RULE.fullmatch(next(lines, None) or "") is None:
            return None
        last = _ROW.fullmatch(next(lines, None) or "")
        if last is None:
            return None
    if next(lines, None) != "":
        return None
    foot = next(lines, None) or ""
    if not (foot.startswith(layout.foot[0]) and foot.endswith(layout.foot[1])):
        return None
    if len(found) < 3 or [row[0] for row in found] != list(range(1, len(found) + 1)):
        return None
    typed = found.pop()  # the last numbered row above the action's: its placeholder, or the words typed into it
    if last is not None and (last[3] != CHAT or int(last[2]) != typed[0] + 1):
        return None
    chat = None if last is None else int(last[2])
    pointed = [row[0] for row in (*found, typed) if row[3]] + ([ACTION] if action[1] == POINTER else []) \
        + ([chat] if last is not None and last[1] == POINTER else [])
    held = None if typed[4] == layout.freeform_box else typed[1]
    return Checks(asked[0], tuple(Checked(number, text, checked, selected)
                                  for number, text, checked, selected, _ in found),
                  typed[0], typed[2], held, action[2], chat, tuple(pointed))


def fits_checks(checks: Checks, question: Question) -> str | None:
    """Why `checks` is not the dialog of `question`, one that takes several options, as it must be before a key
    is sent; None where it is. In order, as `fits` has them: `question`, it does not begin with the question's
    opening words; `options`, its rows are not the question's options, each under its own number with its own
    label and description, in order and all of them; `typed`, its typed answer's row is checked or holds words;
    `pointer`, the pointer is on no row, or on more than one. Its header is the line of tabs' to say (`headed`)."""
    words = squeezed(question.question or "")
    if not words or not checks.prompt.startswith(words[:OPENING_MOST]):
        return "question"
    if len(checks.rows) != len(question.options):
        return "options"
    for row, (label, description) in zip(checks.rows, question.options):
        if not squeezed(label or "") or row.text != squeezed(label or "") + squeezed(description or ""):
            return "options"
    if checks.typed_checked or checks.typed_text is not None:
        return "typed"
    if checks.highlighted() is None:
        return "pointer"
    return None


def action_of(questions: tuple, index: int, checks: Checks) -> str:
    """The word of the row under the boxes of the question `index` of a call's `questions`, in the dialog that
    `checks` was read of, by the captures: NEXT_ROW where another question follows it; at the last question, or
    the only one, the word that the dialog's version has there (`Checks.ends`): SUBMIT_ROW as 2.1.336 draws a
    dialog and as 2.1.346 draws the dialog of ONE question, NEXT_ROW at the last step of a dialog of several as
    2.1.346 draws it. Enter on the row of a dialog of several submits nothing: it shows the next question, or
    the review. Enter on SUBMIT_ROW of 2.1.346's dialog of one question answers the call (`Checks.submits`)."""
    return NEXT_ROW if index + 1 < len(questions) else checks.ends


def asked_on(box: Box | None) -> Question | None:
    """The question that the dialog `box` asks, by its own words as it draws them, for a session whose transcript
    holds no call to read them from (C8.20): its question, its header, and each option's label, the row's own
    line, with its description, the lines under it. None for no dialog, for one with previews, whose rows hold
    no description and whose other previews no screen shows, and for one whose typed answer's row holds words.
    A label long enough to wrap cannot be told from a description here. As 2.1.346 draws the dialog, a row
    whose line is full to the wrap's edge may hold such a label (`Row.whole`), and a dialog with one is not read
    as a question at all: None, so that it stays the terminal's and no item shows half a label as the whole,
    which no result of the call would then confirm. A row of the earlier layout is not judged so: whoever uses
    its question holds it to another witness of its words."""
    if box is None or box.preview or box.typed is None or box.typed_text is not None or not box.rows \
            or not box.title or not box.question or not all(row.whole for row in box.rows):
        return None
    return Question(box.question, box.title, tuple((row.label, row.description) for row in box.rows), False)


def fits(box: Box, question: Question) -> str | None:
    """Why `box` is not the dialog of the call's one `question`, as it must be before a key is sent; None where it
    is. In order: `question`, its header is not the question's, or it does not begin with the question's opening
    words, OPENING_MOST characters of them at the most; `options`, its rows are not the question's options, each
    under its own number with its own label and, where it has one, its description, in order and all of them, or
    in a dialog with previews its label alone; or it is a dialog with previews and the question has none, or the
    other way about; `typed`, its typed answer's row holds words, which Enter on that row would send, and which
    a text typed there would join (C8.19); `pointer`, the pointer is on no row, or on more than one."""
    words = squeezed(question.question or "")
    if not words or box.header != squeezed(question.header or "") or not box.prompt.startswith(words[:OPENING_MOST]):
        return "question"
    if len(box.rows) != len(question.options) or box.preview != bool(question.previews):
        return "options"
    for row, (label, description) in zip(box.rows, question.options):
        shown = squeezed(label or "") + ("" if box.preview else squeezed(description or ""))
        if not squeezed(label or "") or row.text != shown:
            return "options"
    if box.typed_text is not None:
        return "typed"
    if box.highlighted() is None:
        return "pointer"
    return None
