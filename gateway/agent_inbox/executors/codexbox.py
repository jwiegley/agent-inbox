"""Codex's `request_user_input` dialog, read from a screen's lines (the contracts' C8.27): the dialog in which a
Codex session asks its user one question and waits. Read as Codex CLI 0.172.0 draws it, from real captures
(`tests/fixtures/codex_question.json`), and held to them line for line (`tests.test_codexbox`): nothing here is
taken from a description of the dialog.

**What is drawn**, at the foot of the pane, each line two spaces in: the head, `Question 1/1 (1 unanswered)`; the
question, wrapped at the pane's width; a blank line; a row for each option, `<pointer> <number>. <label>` and its
description after it in a column of its own, wrapped under itself, the pointer U+203A before one row; one more
row of the client's own, NONE_LABEL with NONE_DESCRIPTION; a blank line; and the keys' line, FOOT, with nothing
under it but blank lines.

**What is refused.** `read` gives the box only where the screen shows the dialog whole. Anything else that
shows a part of one is named by why it is not: `foot`, a keys' line that is not FOOT whole and last, as a narrow
pane wraps it, as a short pane writes it when it cuts rows off (`option 1/4 | ...`), and as the dialog writes it
while its notes take the keys; `several`, one of several questions, which the dialog asks on tabs; `head`,
`question`, `rows`, `pointer`. No key is ever sent to such a dialog (`executors.nativecodex`). A screen with no
head of the dialog's and no keys' line of it shows no dialog at all, None.

**Whose question it is** (`says`). The words are a terminal's drawing, so the record is their witness: the
dialog is a call's only where its question and each row are the call's own question and options, label and
description, each compared with all white space taken out on both sides, and its last row the client's own.
"""
import re
from dataclasses import dataclass

from agent_inbox.readers.claudenative import Question

POINTER = "\u203a"
HEAD = re.compile(r"  Question (\d+)/(\d+) \((\d+) unanswered\)")
FOOT = "  tab to add notes | enter to submit answer | esc to interrupt"  # the keys' line of one question, whole
_FOOTISH = re.compile(r"enter to submit (?:answer|all)|^\s*esc to interrupt\s*$")  # a part of any keys' line of it
NONE_LABEL, NONE_DESCRIPTION = "None of the above", "Optionally, add details in notes (tab)"
NONE_ROW = f"{NONE_LABEL}   {NONE_DESCRIPTION}"  # the client's own row, as the capture of a short label draws it
ROWS_MOST = 12  # the rows of a dialog that is read, at the most
LOOKED = 80  # the lines above the keys' line among which the head is looked for
_ROW = re.compile(rf"  ({POINTER}| ) (\d{{1,2}})\. (\S.*)")
_MORE = re.compile(r" {5,}\S.*")  # a row's line after its first: what the pane wrapped


@dataclass(frozen=True)
class Box:
    """The dialog as a screen shows it whole: `question`, its words, a wrapped line joined to the one before by
    a space; `rows`, each row's words after its number, as the pane drew them, a wrapped line joined so too;
    `pointer`, the row that is pointed at, from 1."""
    question: str
    rows: tuple[str, ...]
    pointer: int


def read(lines: list[str]) -> Box | str | None:
    """The dialog that `lines`, a pane's lines, show whole; why a part of one is not whole (the module's
    docstring); None where they show none."""
    last = len(lines)
    while last and not lines[last - 1].strip():
        last -= 1
    shown = lines[:last]
    heads = [index for index, line in enumerate(shown) if HEAD.fullmatch(line.rstrip())]
    if not shown or (not heads and not any(_FOOTISH.search(line) for line in shown[-3:])):
        return None
    if heads:
        number, of, unanswered = (int(part) for part in HEAD.fullmatch(shown[heads[-1]].rstrip()).groups())
        if of != 1:
            return "several"
        if (number, unanswered) != (1, 1):
            return "head"
    if shown[-1].rstrip() != FOOT:
        return "foot"
    if not heads or len(shown) - heads[-1] > LOOKED:
        return "head"
    body = [line.rstrip() for line in shown[heads[-1] + 1:-1]]
    first = next((index for index, line in enumerate(body) if _ROW.fullmatch(line)), None)
    if first is None or not body or body[-1] != "":
        return "rows"
    asked = [line.strip() for line in body[:first]]
    if len(asked) < 2 or asked[-1] != "" or not all(asked[:-1]):
        return "question"
    rows, pointed = [], []
    for line in body[first:-1]:
        row = _ROW.fullmatch(line)
        if row is not None and int(row[2]) == len(rows) + 1:
            rows.append(row[3])
            if row[1] == POINTER:
                pointed.append(len(rows))
        elif row is None and rows and _MORE.fullmatch(line):
            rows[-1] += " " + line.strip()
        else:
            return "rows"
    if not 2 <= len(rows) <= ROWS_MOST:
        return "rows"
    if len(pointed) != 1:
        return "pointer"
    return Box(" ".join(asked[:-1]), tuple(rows), pointed[0])


def read_box(lines: list[str]) -> Box | None:
    """`read`, with a dialog that is not whole as none."""
    box = read(lines)
    return box if isinstance(box, Box) else None


def _squeezed(text: str | None) -> str:
    return "".join((text or "").split())


def says(box: Box, question: Question) -> bool:
    """Whether the dialog `box` asks `question`, a call's own (the module's "Whose question it is"): the same
    question, a row for each of its options in their order, label and description, and the client's own row
    last; each compared with all white space taken out."""
    return (_squeezed(box.question) == _squeezed(question.question) and len(box.rows) == len(question.options) + 1
            and all(_squeezed(row) == _squeezed(label) + _squeezed(description)
                    for row, (label, description) in zip(box.rows, question.options))
            and _squeezed(box.rows[-1]) == _squeezed(NONE_ROW))
