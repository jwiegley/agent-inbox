"""pi-goal-x's questionnaire, read from a screen's lines (the contracts' C8.29; CC-159): the dialog that its tool
`goal_questionnaire` opens in a Pi session while a goal is being drafted, one question or several. Read as
pi-goal-x 0.35.6 draws it in a Pi 1.8.0 pane, from real captures (`tests/fixtures/goal_dialogs.json`) and its
source (`questionnaire/render.ts`), and held to the captures line for line (`tests.test_questbox`).

**What is drawn**, at the foot of the pane, above Pi's own few lines: a rule of the pane's width; for a call of
several questions the line of the tabs, a mark and `q1`, `q2`... for each question, ticked once it is answered,
and `Submit` after them, and a blank line; and then one of three things, with a closing rule under it:

- **a question's tab**: its words, the lines of its context, a blank line, its numbered rows with the pointer
  `> ` before one and a star after the recommended one, the last of them the row of his own answer where the
  question allows one (OWN), a blank line, and the line of the keys, HINT_ONE for one question and HINT_MANY for
  several;
- **the editor of his own answer**, for a question with no options and after Enter on the row OWN: the line
  `Your answer:`, the editor between two rules of its own, and the keys' line EDITOR_HINT;
- **the review**, the last tab of several questions: `Ready to submit`, a line for each question with its
  answer or `(unanswered)`, and READY or the line of what is unanswered, over HINT_MANY.

The tab that is shown is told by a colour, which a screen's lines do not hold: which question a tab's lines
are is the caller's to tell, by the call's own words (`readers.goaldialogs`).

**A dialog taller than its pane** (CC-258; seen of pi-goal-x 0.39.4 in Pi 1.11.0) loses the blank lines over its
rows and then lines of its context, from the end (`goal-dialog-fit.ts`, `fitOptionsInFrame`), so its rows stand
right under what is left of the context. And Pi gives the dialog fewer lines than it drew, cut from the bottom,
where something of Pi's stands over it: the closing rule goes first, and Pi's foot stands right under the keys.

**What is refused.** `read` gives the box only where the screen shows the dialog whole: the closing rule with
nothing under it but Pi's foot, or the foot right under the keys' line, which holds the dialog to the end of the
pane as the rule does, since Pi's editor draws rules of its own; the keys' line whole and reading the default keys,
a rule above it, the tabs' line whole where there is one, and under it a tab's rows numbered from 1 with the pointer
on exactly one, or the review, or the editor. Anything else that shows a part of one is named by why it is not
whole: `hint`, `frame`, `foot`, `tabs`, `rows`, `pointer`, `review`. A screen with no keys' line of the dialog's
shows none, None. pi-goal-x's proposal dialog is the same frame under other keys (`executors.goalbox.HINT`), and is
none of this reader's.
"""
import re
from dataclasses import dataclass

RULE = "\u2500"
RULE_LEAST = 20  # a rule is a line of RULE alone, this long at the least
HINT_ONE = " \u2191\u2193 navigate \u2022 Enter select \u2022 Esc cancel"
HINT_MANY = (" TAB / \u2192/Shift+TAB / \u2190 navigate \u2022 \u2191\u2193 select \u2022 Enter confirm "
             "\u2022 Esc cancel")
EDITOR_HINT = " Enter to submit \u2022 Esc to cancel"
EDITOR_HEAD = " Your answer:"
OWN = "Write your own answer..."  # the row of his own answer, the last of a question that allows one
STAR = " \u2605"  # after the recommended row's label
POINTER = "> "
REVIEW_HEAD = " Ready to submit"
READY = " Press Enter to submit"  # the review's line once every question is answered
UNANSWERED = "(unanswered)"
WROTE = "(wrote) "  # before an answer of his own words, in the review
TABS = re.compile(r" \u2190 ((?: [\u25a1\u25a0] q[1-9][0-9]?  )+) \u2713 Submit  \u2192")  # the tabs' line, whole
TICKED = "\u25a0"
ROW = re.compile(r"(> |  )([1-9][0-9]?)\. (.*)")
ANSWER = re.compile(r" q([1-9][0-9]?): (.*)")
FOOT_MOST = 4  # the lines of Pi's own under the dialog, at the most
SELECT, EDITOR, REVIEW = "select", "editor", "review"


@dataclass(frozen=True)
class Box:
    """The dialog as a screen shows it whole. `kind`: SELECT, a question's tab; EDITOR, the editor of his own
    answer; REVIEW, the review. `tabs`: for a call of several questions, whether each is answered, by its mark;
    None for a call of one. For SELECT: `head`, the lines of the question's words and its context, as drawn;
    `rows`, each row's label with every white space taken out, a wrapped one joined; `pointer`, the row that is
    pointed, from 1; `starred`, the row with the star, None for none. For REVIEW: `answers`, for each question
    what its line shows after its name, UNANSWERED among them; and `ready`, whether the review says that Enter
    submits."""
    kind: str
    tabs: tuple[bool, ...] | None = None
    head: tuple[str, ...] = ()
    rows: tuple[str, ...] = ()
    pointer: int | None = None
    starred: int | None = None
    answers: tuple[str, ...] = ()
    ready: bool = False


def squeezed(text: str) -> str:
    """`text` with every white space taken out: what a wrapped line and its words have in common."""
    return "".join(text.split())


def _rule(line: str) -> bool:
    return len(line) >= RULE_LEAST and set(line) == {RULE}


def footed(lines: list[str], under: int) -> bool:
    """Whether nothing but Pi's foot stands in `lines`, a screen's, from the line `under` on, the first under a
    dialog's keys: a closing rule and then the foot or nothing; or, of a dialog that lost its rule (the module's "A
    dialog taller than its pane"), the foot right there. Pi's editor under words that only look like a dialog has
    rules, and a pane that ends with the keys' line may have cut anything: neither is a foot."""
    closed = under < len(lines) and _rule(lines[under])
    foot = [line for line in lines[under + closed:] if line]
    if len(foot) > FOOT_MOST or any(map(_rule, foot)):
        return False
    return closed or (under < len(lines) and lines[under] != "")


def read(lines: list[str]) -> Box | str | None:
    """What `lines`, a screen's, show of the dialog: the box where it is whole (the module's docstring); why it
    is not, where a part of one is there; None where none is."""
    lines = [line.rstrip() for line in lines]
    hints = [at for at, line in enumerate(lines) if line in (HINT_ONE, HINT_MANY, EDITOR_HINT)]
    if not hints:
        return "hint" if any(TABS.fullmatch(line) for line in lines) else None
    hint = hints[-1]
    under = hint + 1
    if lines[hint] == EDITOR_HINT and under < len(lines) and not lines[under]:
        under += 1  # the editor's keys stand a blank line over the rule
    if not footed(lines, under):
        return "foot"
    top = next((at for at in range(hint - 1, -1, -1) if _rule(lines[at])), None)
    if top is None:
        return "frame"
    body, tabs = lines[top + 1:hint], None
    if lines[hint] != HINT_ONE:  # several questions, or an editor, which has one line of keys for both
        found = TABS.fullmatch(body[0]) if body else None
        if found is not None:
            if len(body) < 2 or body[1]:
                return "tabs"
            marks = found[1].split()[::2]
            if found[1].split()[1::2] != [f"q{number}" for number in range(1, len(marks) + 1)]:
                return "tabs"
            tabs, body = tuple(mark == TICKED for mark in marks), body[2:]
        elif lines[hint] == HINT_MANY:
            return "tabs"
    elif body and TABS.fullmatch(body[0]):
        return "tabs"
    if lines[hint] == EDITOR_HINT:
        return Box(EDITOR, tabs) if EDITOR_HEAD in body else "frame"
    if not body or (body[-1] and "" in body):  # no blank line over the keys, in a dialog that has others
        return "rows"
    if tabs is not None and body[0] == REVIEW_HEAD:
        return _review(body, tabs)
    return _select(body if body[-1] else body[:-1], tabs)


def _review(body: list[str], tabs: tuple[bool, ...]) -> Box | str:
    """The review of `body`, the lines between the tabs' and the keys', the last of them blank."""
    if len(body) != len(tabs) + 5 or body[1] or body[-3] or body[-1]:
        return "review"
    answers = []
    for number, line in enumerate(body[2:-3], 1):
        found = ANSWER.fullmatch(line)
        if found is None or int(found[1]) != number:
            return "review"
        answers.append(found[2])
    if tuple(answer != UNANSWERED for answer in answers) != tabs:
        return "review"
    return Box(REVIEW, tabs, answers=tuple(answers), ready=body[-2] == READY)


def _select(body: list[str], tabs: tuple[bool, ...] | None) -> Box | str:
    """A question's tab of `body`, the lines between the top rule, or the tabs' line, and the blank line over
    the keys' line. In a dialog that lost its blank lines (the module's "A dialog taller than its pane") the rows
    begin at the last line that reads as the first; whose they are is held to the call's own (`goaldialogs`)."""
    first = len(body)
    while first > 0 and body[first - 1]:
        first -= 1
    spaced = first > 0
    if not spaced:
        first = next((at for at in range(len(body) - 1, 0, -1)
                      for found in [ROW.fullmatch(body[at])] if found is not None and found[2] == "1"), 0)
    if first == 0 or first == len(body):  # no line over the rows, or no row
        return "rows"
    rows, pointed, starred = [], [], None
    for line in body[first:]:
        found = ROW.fullmatch(line)
        if found is not None:
            if int(found[2]) != len(rows) + 1:  # a row out of its number: not the dialog as it draws itself
                return "rows"
            rows.append(found[3])
            if found[1] == POINTER:
                pointed.append(len(rows))
        elif rows:
            rows[-1] += " " + line  # a label that the pane wrapped
        else:
            return "rows"
    for number, label in enumerate(rows, 1):
        if label.endswith(STAR):
            if starred is not None:
                return "rows"
            starred, rows[number - 1] = number, label[:-len(STAR)]
    if len(pointed) != 1:
        return "pointer"
    return Box(SELECT, tabs, tuple(body[:first - spaced]), tuple(map(squeezed, rows)), pointed[0], starred)
