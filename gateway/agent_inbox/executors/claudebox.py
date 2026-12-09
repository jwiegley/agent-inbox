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
between arrows that ends in `Submit`, and are not read: each is answered at the terminal. Nor is the review of
answers that such a dialog ends with, nor a dialog whose top or foot is off the screen.

**A digit is never sent to this dialog.** In it a digit chooses its option AND submits, at once, so no key that
moves the pointer could be told from one that answers. The pointer is moved with Down and Up, which submit nothing.

Every comparison of words is made with all white space taken out of both sides, since the dialog wraps what it
shows at the width it has (`pibox.squeezed`).
"""
import dataclasses
import re
from dataclasses import dataclass

from agent_inbox.executors.pibox import OPENING_MOST, squeezed
from agent_inbox.readers.claudenative import Question

POINTER = "\u276f"
BAR = "\u2502 "  # what each line of a question that wraps stands behind
BARE = BAR.rstrip()  # a line of such a question that holds no words: the blank line between two paragraphs
FREEFORM = "Type something."  # the typed answer's row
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


@dataclass(frozen=True)
class Box:
    """The dialog of one question on a screen: `header` and `prompt`, its header's and its question's words,
    squeezed; `rows`, its options' in the screen's order, numbered from 1; `typed` and `chat`, the numbers of the
    typed answer's row and of `Chat about this`, the two after the options; and `pointed`, the numbers of the rows
    that the pointer is on, those two among them. `preview` says that it is the dialog of a question whose
    options have previews: its rows hold the labels alone, it has no typed answer's row, `typed` None, and
    `chat` is the number after its last option's, the row that Down from that option reaches."""
    header: str
    prompt: str
    rows: tuple[Row, ...]
    typed: int | None
    chat: int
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
             if index and _HEADER.fullmatch(line) and _RULE.fullmatch(screen[index - 1])]
    if not heads:
        return None
    at = heads[-1]
    box = _dialog(squeezed(_HEADER.fullmatch(screen[at])[1]), screen[at + 1:])
    return None if box is None else dataclasses.replace(box, title=_HEADER.fullmatch(screen[at])[1].strip())


def _dialog(header: str, under: list[str]) -> Box | None:
    """The dialog of one question from `under`, the screen's lines under its header's line, or under the line of
    tabs of a dialog of several: the blank line, the question, the rows, to the foot (`read_box`). A line of the
    question that is the bar alone (`BARE`) is one of its lines, behind the bar and empty: the blank line between
    two paragraphs, which adds nothing to its words, wherever it stands."""
    lines = iter(under)
    asked = _asked_of(lines)
    if asked is None:
        return None
    prompt, words = asked
    rest = list(lines)
    if rest and BOX_TOP in rest[0]:
        return _with_previews(header, prompt, rest)
    lines = iter(rest)
    found: list[list] = []  # each [number, squeezed text, selected, the row's own words, its later lines]
    for line in lines:  # the rows, to the rule after them
        if _RULE.fullmatch(line):
            break
        if (row := _ROW.fullmatch(line)) is not None:
            found.append([int(row[2]), squeezed(row[3]), row[1] == POINTER, row[3], []])
        elif (more := _MORE.fullmatch(line)) is not None and found:
            found[-1][1] += squeezed(more[1])
            found[-1][4].append(more[1].strip())
        else:
            return None
    else:
        return None
    last = _ROW.fullmatch(next(lines, None) or "")
    if last is None or next(lines, None) != "":
        return None
    foot = next(lines, None) or ""
    if not (foot.startswith(FOOT) and foot.endswith(FOOT_END)):
        return None
    if len(found) < 2 or [row[0] for row in found] != list(range(1, len(found) + 1)):
        return None
    typed = found.pop()  # the last numbered row above the rule: its placeholder, or the words typed into it
    if last[3] != CHAT or int(last[2]) != typed[0] + 1:
        return None
    pointed = [row[0] for row in (*found, typed) if row[2]] + ([int(last[2])] if last[1] == POINTER else [])
    held = None if typed[3] == FREEFORM and typed[1] == squeezed(FREEFORM) else typed[1]
    rows = tuple(Row(number, text, selected, own.strip(), " ".join(later) or None)
                 for number, text, selected, own, later in found)
    return Box(header, prompt, rows, typed[0], int(last[2]), tuple(pointed), typed_text=held, question=words)


def _asked_of(lines) -> tuple[str, str] | None:
    """The question that stands at the head of `lines`, an iterator over the screen's lines under a dialog's
    header or its line of tabs, which is left after the blank line under the question: its words squeezed, and
    as they are drawn, wrapped lines joined by a space. None where they do not begin with a blank line and a
    question in its form (`_dialog`)."""
    if next(lines, None) != "":
        return None
    asked = []
    for line in lines:  # the question, to the blank line after it
        if line == "":
            break
        asked.append(line)
    else:
        return None
    barred = [line.startswith(BAR) or line == BARE for line in asked]
    if not asked or (any(barred) and not all(barred)) or (not any(barred) and (len(asked) != 1 or asked[0][0] == " ")):
        return None
    # Each line's own words: a line behind the bar without it, and the bar alone, a paragraph's end, none.
    parts = [(line[len(BAR):] if is_barred else line).strip() for line, is_barred in zip(asked, barred)]
    prompt = squeezed("".join(parts))
    if not prompt:
        return None  # bars alone: a question of no words
    return prompt, " ".join(part for part in parts if part)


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
READY = "Ready to submit your answers?"  # the line over them, in the captures of Claude Code 2.1.336 (2026-12-09)


@dataclass(frozen=True)
class Tabs:
    """The dialog of several questions on a screen: `headers`, each tab's header as the line of tabs shows it, with
    whether it is ticked, answered; and then one of two. `box`, the tab that is shown, read as the dialog of one
    question is, its own header not known from the screen, since the line of tabs marks the tab that is shown
    by its colour alone (`shown_tab` knows it by its question). Or `review`, the review of the answers, each
    question's words with its answer's, squeezed, and `submit`, the row that the pointer is on there, 1 for
    `Submit answers` and 2 for `Cancel`, None for neither or both. Or `checks`, the tab of a question that takes
    several options, its boxes (`Checks`; CC-179): a dialog of ONE such question has the line of tabs too, with
    its one header. All None for a screen that shows the line of tabs over anything else."""
    headers: tuple[tuple[str, bool], ...]
    box: Box | None
    review: tuple[tuple[str, str], ...] | None
    submit: int | None
    checks: "Checks | None" = None


def read_tabs(screen: list[str]) -> Tabs | None:
    """The dialog of several questions that `screen` shows: the last line of tabs on the screen that stands under
    a rule, and what stands under it. None where there is no such line."""
    heads = [index for index, line in enumerate(screen)
             if index and TABS.fullmatch(line) and _RULE.fullmatch(screen[index - 1])]
    if not heads:
        return None
    at = heads[-1]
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


def _review(lines: list[str]) -> tuple[tuple[tuple[str, str], ...] | None, int | None]:
    """The review's questions with their answers, and the row that its pointer is on; (None, None) where it
    cannot be read: a blank line, each question on a line of its own and any later lines of it, its answer under
    it, a blank line, the line READY and a blank line where the program draws them (2.1.336 does, and 2.1.329
    did not: until this was read, a review drawn so was no review, and a form's submit there was left to the
    terminal), and the two rows, `1. Submit answers` and `2. Cancel`. A question of several paragraphs has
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
    if first == READY:  # Claude Code 2.1.336 asks so over the two rows, a blank line after it; 2.1.329 did not
        first = next(rest, None) if next(rest, None) == "" else None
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
    call's, each question in its place by its opening words, or where an answer is not the label of exactly one
    of its question's options, as a typed answer is not. But where `typed` gives words for a question, the ones
    that the gateway itself typed as its answer (C8.19), and the review shows exactly those, the answer is those
    words."""
    if tabs.review is None or not headed(tabs, questions) or len(tabs.review) != len(questions):
        return None
    answers = []
    for index, ((asked, answer), question) in enumerate(zip(tabs.review, questions)):
        words = squeezed(question.question or "")
        if not words or not asked.startswith(words[:OPENING_MOST]):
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

JOIN = ", "  # what stands between the labels of the options chosen, in the review and in the call's result
QUOTE = '"'  # about a label that holds a comma, there (a capture of 2026-12-09)


def joinable(label: str) -> bool:
    """Whether it is known how the answer's string holds `label`: not a label that holds a double quote, which
    was seen drawn in the dialog and never submitted."""
    return QUOTE not in label


def joined(labels) -> str:
    """The answer that a question which takes several options is given by the options of `labels`, in their
    order: as the review shows it and as the call's result holds it, the labels joined by JOIN, and a label that
    holds a comma between double quotes (seen: `Beta ledger, "Gamma index of the fixture, whose label runs
    on"`)."""
    return JOIN.join(QUOTE + label + QUOTE if "," in label else label for label in labels)


def joined_of(answer: str, question: Question) -> str | None:
    """The answer that `answer`, a review's line of a question that takes several options, squeezed, shows: the
    labels of one or more of the question's options, no option twice, joined (`joined`) in the order that the
    line has them, which is the order in which they were checked. None where the line is no such join, of a
    label that holds a double quote among it (`joinable`), and where it is more than one such join."""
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
FREEFORM_BOX = "Type something"  # the typed answer's row of this dialog, which has a box of its own and no period
SUBMIT_ROW, NEXT_ROW = "Submit", "Next"  # the row under it: of the last question or the only one, and of another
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
    says which a question's is); `chat`, the number of `Chat about this`; and `pointed`, where the
    pointer is, the rows' numbers and ACTION for the row that has none."""
    prompt: str
    rows: tuple[Checked, ...]
    typed: int
    typed_checked: bool
    typed_text: str | None
    action: str
    chat: int
    pointed: tuple[int, ...]

    def highlighted(self) -> int | None:
        """Where the pointer is: an option's number, the typed row's, the chat row's, or ACTION; None where it
        is on no row, or on more than one."""
        return self.pointed[0] if len(self.pointed) == 1 else None

    def checked(self) -> tuple[int, ...]:
        """The numbers of the options whose boxes are checked, ascending."""
        return tuple(row.number for row in self.rows if row.checked)


def _checks(under: list[str]) -> Checks | None:
    """The dialog of checkboxes from `under`, the screen's lines under its line of tabs: the blank line, the
    question, a blank line, the options' rows each with its box and its description under it, the typed
    answer's row with a box of its own, the row SUBMIT_ROW or NEXT_ROW, a rule, `Chat about this`, a blank line
    and the foot. None where it cannot be read as one: a line in no form of its own, a number out of its order,
    fewer than two options, no foot."""
    lines = iter(under)
    asked = _asked_of(lines)
    if asked is None:
        return None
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
    if action is None or _RULE.fullmatch(next(lines, None) or "") is None:
        return None
    last = _ROW.fullmatch(next(lines, None) or "")
    if last is None or next(lines, None) != "":
        return None
    foot = next(lines, None) or ""
    if not (foot.startswith(FOOT) and foot.endswith(FOOT_END)):
        return None
    if len(found) < 3 or [row[0] for row in found] != list(range(1, len(found) + 1)):
        return None
    typed = found.pop()  # the last numbered row above the action's: its placeholder, or the words typed into it
    if last[3] != CHAT or int(last[2]) != typed[0] + 1:
        return None
    pointed = [row[0] for row in (*found, typed) if row[3]] + ([ACTION] if action[1] == POINTER else []) \
        + ([int(last[2])] if last[1] == POINTER else [])
    held = None if typed[4] == FREEFORM_BOX else typed[1]
    return Checks(asked[0], tuple(Checked(number, text, checked, selected)
                                  for number, text, checked, selected, _ in found),
                  typed[0], typed[2], held, action[2], int(last[2]), tuple(pointed))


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


def action_of(questions: tuple, index: int) -> str:
    """The word of the row under the boxes of the question `index` of a call's `questions`, by the captures:
    NEXT_ROW where another question follows it, SUBMIT_ROW at a form's last question and at a call's only one.
    Enter on either submits nothing: it shows the next question, or the review."""
    return NEXT_ROW if index + 1 < len(questions) else SUBMIT_ROW


def asked_on(box: Box | None) -> Question | None:
    """The question that the dialog `box` asks, by its own words as it draws them, for a session whose transcript
    holds no call to read them from (C8.20): its question, its header, and each option's label, the row's own
    line, with its description, the lines under it. None for no dialog, for one with previews, whose rows hold
    no description and whose other previews no screen shows, and for one whose typed answer's row holds words.
    A label long enough to wrap cannot be told from a description here: whoever uses the question holds it to
    another witness of its words."""
    if box is None or box.preview or box.typed is None or box.typed_text is not None or not box.rows \
            or not box.title or not box.question:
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
