"""A select dialog in pi-goal-x's questionnaire frame, read from a screen's lines (CC-231; John's J259 of
2026-12-21): the frame that pi-goal-x's shared questionnaire draws for a question of one choice, its proposal of a
goal draft among them, read here for what it shows and not for whose call it is, so that a dialog which a script's
call opened can be put to John as the poll that it is (`readers.selectscreen`).

Read as pi-goal-x 0.37.1 draws it (`questionnaire/render.ts`, a question's tab of a call of one question;
`goal-questionnaire.ts`, `showProposalDialog`, which asks its proposal through that tab) and as the captures of its
proposal dialog hold it (`tests/fixtures/goal_draft.json`, a Pi 1.8.0 pane and pi-goal-x 0.35.1, the same frame),
and held to them line for line (`tests.test_selectbox`). It is the frame that `executors.questbox` reads of one
question and `executors.goalbox` of the proposal, for a call of the tool that asks: their fixed lines are theirs.

**What is drawn**, at the foot of the pane, above Pi's own few lines: a rule of the pane's width; the question's
line, its words after one space; the lines of its context, as many as the pane leaves room for; where the dialog
toggles pi-goal-x's completion auditor, its line (AUDITOR) and a blank line; a blank line; the numbered rows, a row
a line, the pointer `> ` before one of them and a star after the recommended one's label, each label a title and,
after DASH, a description; a blank line; the line of the keys, HINT, with AUDITOR_HINT after it where the auditor's
line is drawn; and a closing rule of the same width. A dialog cut to a short pane has no blank line in it and
fewer of its context's lines; its rows are the same.

**A dialog taller than its pane** (CC-258; seen of pi-goal-x 0.39.4 in Pi 1.11.0). pi-goal-x takes out the blank lines
between the question and the rows, then the auditor's line, though the keys' line still names its key, and then the
context's lines, from the last (`goal-dialog-fit.ts`, `fitOptionsInFrame`); of a proposal with tasks it takes out
all of the context but the tasks (TASKS_HEADS). Nothing on the screen says so: `Box.cut` does, wherever the context
may not be whole, and the item says it (`shape.selectdialog`). And Pi cuts such a dialog from the bottom where
something of its own stands over it: the closing rule goes, and Pi's foot stands right under the keys' line.

**What is refused.** `read` gives the box only where the screen shows the frame whole: the keys' line once, reading
the default keys; under it the closing rule, and under that nothing but Pi's foot, or that foot right under the keys
(`questbox.footed`); above it, the nearest rule, of the same width, with nothing but the dialog between; the
question's line under that rule; the rows numbered from 1 on as many lines, two to ROWS_MOST of them, since a
pointer that has nowhere to go cannot be seen to take a key (`executors.nativeselect`), the pointer on exactly one
and the star on one at the most, never on the row of his own answer (OWN), which is the last where the question
takes one; at most one blank line between the rows and the keys, and at most GAP_MOST between the auditor's line and
the rows; and the auditor's line where the keys' line names its key, but in a dialog with no blank line left, and
nowhere else. A line over the rows that reads as a row makes them none that can be told apart. Anything else that
shows the keys' line, or the head of it that a narrow pane cut, is named by why it is not whole: `hint`, `foot`,
`frame`, `tabs`, `rows`, `pointer`, `auditor`. A screen with no such line shows none, None: a call of several
questions, the editor of his own answer and pi-goal-x's task list each draw other keys, and are none of this
reader's.

**Where a part stands** (`at_foot`). pi-goal-x cuts the keys' line to the pane's width (`render.ts`, `add`), and
with the auditor's key it is 59 columns, so a narrower pane never shows the frame whole; nor does one that wraps a
row's label. Such a part still stands where a dialog stands: its keys' line, whole or cut, directly over a rule with
nothing under that but Pi's foot, or directly over that foot. A line that a session's work printed never stands so,
since Pi's editor and its two rules stand under it. Every part that `read` names after its foot's check, `frame` to
`auditor`, stands so. `question_at_foot` gives the question's line of what stands there, a part's too, by which a
part of another dialog is told from one of the question that stood (`readers.selectscreen`).

**Whose question it is** is never this reader's to say: what it reads is what the dialog shows, the words of its
question, its context and its rows, and where the pointer and the auditor stand (`readers.selectscreen`).
"""
import re
from dataclasses import dataclass

from agent_inbox.executors import goalbox, questbox

RULE = "\u2500"
RULE_LEAST = 20  # a rule is a line of RULE alone, this long at the least
HINT = questbox.HINT_ONE  # the default keys' line of a question of one choice
HINT_HEAD = " \u2191\u2193 navigate \u2022"  # what that line begins with, where a narrow pane cut the rest
AUDITOR_HINT = " \u2022 a toggle auditor"  # after it, where the dialog toggles the auditor (`goalbox.HINT`)
AUDITOR = goalbox.AUDITOR  # the auditor's line, by what it says: True for enabled
AUDITOR_KEY = "a"  # the key that toggles it, as its line and the keys' line name it
ROW = re.compile(r"(> |  )([1-9])\. (.+)")
POINTER = "> "
STAR = " \u2605"  # after the recommended row's label
DASH = " \u2014 "  # between a label's title and its description
OWN = questbox.OWN  # the row of his own answer, which opens the dialog's editor and chooses nothing
ROWS_MOST = 9  # the rows of a dialog that is read: a key of the item's is one digit
GAP_MOST = 2  # the blank lines between the auditor's line and the rows, at the most
# What the context of a proposal begins with where pi-goal-x kept its tasks alone: whole, it begins with the budget
TASKS_HEADS = ("Tasks proposed for confirmation:", "\u250c\u2500 TASKS \u2500")


@dataclass(frozen=True)
class Box:
    """The frame as a screen shows it whole: `question`, its line's words; `context`, the lines between that line
    and the auditor's line, or the rows' blank lines where it has none, as the pane drew them; `options`, each
    row's title and description, None for none, in the dialog's order, the row of his own answer left out;
    `recommended`, the starred row, from 1, None for none; `own`, whether the last row is his own answer's;
    `pointer`, the row that the pointer is on, from 1, his own answer's among them; `auditor`, what the auditor's
    line says, True for enabled, None where the dialog draws none."""
    question: str
    context: tuple[str, ...]
    options: tuple[tuple[str, str | None], ...]
    recommended: int | None
    own: bool
    pointer: int
    auditor: bool | None
    cut: bool = False  # the context may be shortened (the module's "A dialog taller than its pane")
    unshown: bool = False  # the keys toggle the auditor and its line was taken out: what it says is not known

    @property
    def toggles(self) -> bool:
        """Whether the dialog toggles the auditor, its line shown or not."""
        return self.auditor is not None or self.unshown

    @property
    def rows(self) -> int:
        """The rows on the screen, his own answer's among them: where the pointer can stand."""
        return len(self.options) + self.own

    @property
    def frame(self) -> tuple:
        """What the dialog is, wherever its pointer stands and whatever its auditor says: its words, its rows,
        its star, and whether it toggles the auditor at all."""
        return self.question, self.context, self.options, self.recommended, self.own, self.toggles


def _rule(line: str) -> bool:
    return len(line) >= RULE_LEAST and set(line) == {RULE}


def _titled(label: str) -> tuple[str, str | None]:
    """A row's label as its title and its description: before and after its first DASH, all of it a title where
    it has none."""
    title, dash, description = label.partition(DASH)
    return (title, description) if dash else (label, None)


def read(lines: list[str]) -> Box | str | None:
    """What `lines`, a screen's, show of the frame: the box where it is whole (the module's docstring); why it is
    not, where a part of one is there; None where none is."""
    lines = [line.rstrip() for line in lines]
    hints = [at for at, line in enumerate(lines) if line in (HINT, HINT + AUDITOR_HINT)]
    if not hints:
        return "hint" if any(line.startswith(HINT_HEAD) for line in lines) else None
    if len(hints) != 1:
        return "hint"
    hint = hints[0]
    toggles = lines[hint] != HINT
    close = hint + 1
    if not questbox.footed(lines, close):
        return "foot"
    top = next((at for at in range(hint - 1, -1, -1) if _rule(lines[at])), None)
    if top is None or (_rule(lines[close]) and len(lines[top]) != len(lines[close])):
        return "frame"
    if questbox.TABS.fullmatch(lines[top + 1]):
        return "tabs"
    end = hint - 1 if lines[hint - 1] == "" else hint  # one blank line over the keys, or none where it was cut
    first = end
    while first > top + 1 and ROW.fullmatch(lines[first - 1]):
        first -= 1
    found = [ROW.fullmatch(line) for line in lines[first:end]]
    if len(found) < 2 or [int(row[2]) for row in found] != list(range(1, len(found) + 1)):
        return "rows"  # one row or none, or a line over them that reads as a row: which are the dialog's is not known
    labels = [row[3] for row in found]
    pointed = [number for number, row in enumerate(found, 1) if row[1] == POINTER]
    starred = [number for number, label in enumerate(labels, 1) if label.endswith(STAR)]
    labels = [label[:-len(STAR)] if number in starred else label for number, label in enumerate(labels, 1)]
    own = labels[-1] == OWN
    if len(starred) > 1 or (own and starred == [len(labels)]):
        return "rows"
    options = tuple(map(_titled, labels[:-1] if own else labels))
    if any(not title.strip() for title, _ in options):
        return "rows"
    above = first - 1
    while above > top and lines[above] == "":
        above -= 1
    if above <= top or not lines[top + 1].startswith(" ") or not lines[top + 1].strip():
        return "frame"  # no question's line under the rule
    auditor = AUDITOR.get(lines[above])
    tight = "" not in lines[top + 1:first]  # no blank line left between the question and the rows
    unshown = toggles and auditor is None and tight
    if toggles != (auditor is not None or unshown) \
            or (auditor is not None and (above == top + 1 or first - 1 - above > GAP_MOST)):
        return "auditor"
    if len(pointed) != 1:
        return "pointer"
    context = lines[top + 2:above] if auditor is not None else lines[top + 2:above + 1]
    cut = unshown or (tight and not toggles) or (toggles and bool(context) and context[0].startswith(TASKS_HEADS))
    return Box(lines[top + 1][1:], tuple(context), options, starred[0] if starred else None, own, pointed[0],
               auditor, cut, unshown)


def _keys_at_foot(lines: list[str]) -> int | None:
    """Where in `lines`, each stripped on the right, the keys' line stands as a dialog's does (`at_foot`); None
    where it stands so nowhere."""
    return next((at for at, line in enumerate(lines[:-1])
                 if line.startswith(HINT_HEAD) and questbox.footed(lines, at + 1)), None)


def at_foot(lines: list[str]) -> bool:
    """Whether `lines`, a screen's, show the keys' line, whole or cut by a narrow pane, where a dialog's stands:
    directly over a rule or Pi's foot, with nothing under it but that foot (the module's "Where a part stands")."""
    return _keys_at_foot([line.rstrip() for line in lines]) is not None


def question_at_foot(lines: list[str]) -> str | None:
    """The question's line of the dialog that stands at the foot of `lines`, a screen's (`at_foot`), whole or a part
    of one: the line under the nearest rule over its keys' line, as wide as the rule under them where there is one,
    its words after one space; None where no dialog stands there, or no such line shows."""
    lines = [line.rstrip() for line in lines]
    keys = _keys_at_foot(lines)
    top = None if keys is None else next((at for at in range(keys - 1, -1, -1) if _rule(lines[at])), None)
    if top is None or (_rule(lines[keys + 1]) and len(lines[top]) != len(lines[keys + 1])) or top + 1 >= keys:
        return None
    line = lines[top + 1]
    return line[1:] if line.startswith(" ") and line.strip() else None


def read_box(lines: list[str]) -> Box | None:
    """The frame that `lines` show whole; None for none and for one not whole."""
    found = read(lines)
    return found if isinstance(found, Box) else None
