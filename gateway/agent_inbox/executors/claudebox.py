"""Claude Code's `AskUserQuestion` dialog as a terminal shows it (the contracts' C8.16): what the gateway reads of a
session's screen before it sends a key to it, and again before it sends Enter. It reads; it detects nothing.
Whether a question is open, and what it asks, is the session's own transcript's to say (`readers.claudenative`);
the screen is looked at only to be sure that the keys about to be sent will land in that question's dialog, on the
row that was meant.

Claude Code's source is not read here: the forms are those of real dialogs of Claude Code 2.1.329, as tmux captured
them (`tests/fixtures/claude_boxes.json`). The dialog of ONE question that takes ONE choice, top to bottom:

- a rule across the pane, a line of `RULE` alone;
- the header, a space, an empty ballot box and the question's `header`;
- a blank line; the question, on one line, or wrapped onto several, each then behind a bar (`BAR`); a blank line;
- a row for each option, `<pointer> <number>. <label>`, the pointer `POINTER` on the highlighted row and a space
  on the others, and under it the option's description, indented, wrapped onto as many lines as it takes;
- the row of the typed answer, numbered after the last option, `Type something.`;
- a rule; the row `Chat about this`, numbered after that; a blank line;
- the foot, a line that begins `Enter to select` and ends `Esc to cancel`.

A dialog of several questions, and one whose question takes several choices, have another header, a row of tabs
between arrows that ends in `Submit`, and are not read: each is answered at the terminal. Nor is the review of
answers that such a dialog ends with, nor a dialog whose top or foot is off the screen.

**A digit is never sent to this dialog.** In it a digit chooses its option AND submits, at once, so no key that
moves the pointer could be told from one that answers. The pointer is moved with Down and Up, which submit nothing.

Every comparison of words is made with all white space taken out of both sides, since the dialog wraps what it
shows at the width it has (`pibox.squeezed`).
"""
import re
from dataclasses import dataclass

from agent_inbox.executors.pibox import OPENING_MOST, squeezed
from agent_inbox.readers.claudenative import Question

POINTER = "\u276f"
BAR = "\u2502 "  # what each line of a question that wraps stands behind
FREEFORM = "Type something."  # the typed answer's row
CHAT = "Chat about this"
FOOT, FOOT_END = "Enter to select", "Esc to cancel"
RULE_LEAST = 20  # the least width of a rule: a pane narrower than this shows no dialog that is read
_RULE = re.compile(rf"\u2500{{{RULE_LEAST},}}(?: \S.*)?")  # the last rule of a pane may end in the session's name
_HEADER = re.compile(r" \u2610 (\S.*)")
_ROW = re.compile(rf"({POINTER}| ) (\d{{1,2}})\. (\S.*)")
_MORE = re.compile(r" {5}(\S.*)")  # a label's later line, or a description's


@dataclass(frozen=True)
class Row:
    """One option's row: its number, as the dialog numbers it; `text`, its words squeezed, the label's and under
    it the description's; and whether the pointer is on it."""
    number: int
    text: str
    selected: bool


@dataclass(frozen=True)
class Box:
    """The dialog of one question on a screen: `header` and `prompt`, its header's and its question's words,
    squeezed; `rows`, its options' in the screen's order, numbered from 1; `typed` and `chat`, the numbers of the
    typed answer's row and of `Chat about this`, the two after the options; and `pointed`, the numbers of the rows
    that the pointer is on, those two among them."""
    header: str
    prompt: str
    rows: tuple[Row, ...]
    typed: int
    chat: int
    pointed: tuple[int, ...]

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
    lines = iter(screen[at + 1:])
    if next(lines, None) != "":
        return None
    asked = []
    for line in lines:  # the question, to the blank line after it
        if line == "":
            break
        asked.append(line)
    else:
        return None
    barred = [line.startswith(BAR) for line in asked]
    if not asked or (any(barred) and not all(barred)) or (not any(barred) and (len(asked) != 1 or asked[0][0] == " ")):
        return None
    prompt = squeezed("".join(line[len(BAR):] if line.startswith(BAR) else line for line in asked))
    found: list[list] = []  # each [number, squeezed text, selected, the row's own words]
    for line in lines:  # the rows, to the rule after them
        if _RULE.fullmatch(line):
            break
        if (row := _ROW.fullmatch(line)) is not None:
            found.append([int(row[2]), squeezed(row[3]), row[1] == POINTER, row[3]])
        elif (more := _MORE.fullmatch(line)) is not None and found:
            found[-1][1] += squeezed(more[1])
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
    typed = found.pop()
    if typed[3] != FREEFORM or typed[1] != squeezed(FREEFORM):  # its own line alone: nothing wraps under it
        return None
    if last[3] != CHAT or int(last[2]) != typed[0] + 1:
        return None
    pointed = [row[0] for row in (*found, typed) if row[2]] + ([int(last[2])] if last[1] == POINTER else [])
    return Box(squeezed(_HEADER.fullmatch(screen[at])[1]), prompt,
               tuple(Row(number, text, selected) for number, text, selected, _ in found), typed[0], int(last[2]),
               tuple(pointed))


def fits(box: Box, question: Question) -> str | None:
    """Why `box` is not the dialog of the call's one `question`, as it must be before a key is sent; None where it
    is. In order: `question`, its header is not the question's, or it does not begin with the question's opening
    words, OPENING_MOST characters of them at the most; `options`, its rows are not the question's options, each
    under its own number with its own label and, where it has one, its description, in order and all of them;
    `pointer`, the pointer is on no row, or on more than one."""
    words = squeezed(question.question or "")
    if not words or box.header != squeezed(question.header or "") or not box.prompt.startswith(words[:OPENING_MOST]):
        return "question"
    if len(box.rows) != len(question.options):
        return "options"
    for row, (label, description) in zip(box.rows, question.options):
        if not squeezed(label or "") or row.text != squeezed(label) + squeezed(description or ""):
            return "options"
    if box.highlighted() is None:
        return "pointer"
    return None
