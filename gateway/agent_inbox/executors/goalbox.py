"""pi-goal-x's proposal dialog, read from a screen's lines (the contracts' C8.23): the dialog that its tool
`propose_goal_draft` opens in a Pi session, and in which John confirms a goal draft, keeps refining it, or cancels
it. Read as pi-goal-x 0.35.1 draws it in a Pi 1.8.0 pane, from real captures (`tests/fixtures/goal_draft.json`),
and held to them line for line (`tests.test_goalbox`): nothing here is taken from a description of the dialog.

**What is drawn.** At the foot of the pane, above Pi's own few lines: a rule of the pane's width; the header, one
of HEADERS, a sisyphus draft's own or every other draft's (a tweak's is the plain one); the draft's words, which
this reader does not read; the auditor's line, one of AUDITOR; the three numbered rows, in LABELS' order, the
pointer `> ` before one of them and a star after the first; the line of the keys, HINT; and a closing rule. A
dialog cut to a short pane has no blank line in it and fewer of the draft's words; its rows are the same. A draft
taller than its pane loses the auditor's line and the closing rule (seen of pi-goal-x 0.39.4 in Pi 1.11.0; CC-258):
Pi's foot stands right under the keys' line then. Pi cuts the dialog from below by what stands over it, a goal's
panel or another extension's lines, so that the keys' line goes too where there are more of those: the foot stands
under the rows then (`_cut_off`), and the arrows, seen to move the pointer before Enter, are the proof of the keys.

**What is refused.** `read` gives the box only where the screen shows the dialog whole enough to answer: the header
under its rule, the three rows as LABELS has them with the pointer on exactly one, the keys' line whole and
reading the default keys, or cut off as above, and under it nothing but the closing rule and Pi's foot, or the foot
alone, which holds the
dialog to the end of the pane as the rule does: no editor of Pi's stands under it. Anything else that shows a part
of a dialog is named by why it is not whole: `head`, `hint`, `frame`, `foot`, `rows`, `pointer`. So other labels,
another language, rebound keys, a keys' line that a narrow pane cut, a dialog whose rows a short pane cut off, a
dialog that words of a session's own imitate above the editor, and every other layout or version are refused,
and no key is ever sent to one (`executors.nativegoal`). A screen that shows neither a header nor a keys' line
shows no dialog at all, None.

The auditor's line is read for what it says and never required: a box whose line is not one of AUDITOR says
nothing of the auditor.
"""
from dataclasses import dataclass

RULE = "\u2500"
RULE_LEAST = 20  # a rule is a line of RULE alone, this long at the least
HEADERS = {" Confirm Goal Draft": "goal", " Confirm Sisyphus Goal Draft": "sisyphus"}  # the header's line: its kind
# The three rows' labels, in the dialog's order: what each row does is its number here, from 1.
LABELS = ("Confirm \u2014 create this goal now", "Continue chatting \u2014 keep refining",
          "Cancel \u2014 discard this draft")
CONFIRM, CONTINUE, CANCEL = 1, 2, 3
STAR = " \u2605"  # after the first row's label
POINTER, UNPOINTED = "> ", "  "
HINT = " \u2191\u2193 navigate \u2022 Enter select \u2022 Esc cancel \u2022 a toggle auditor"  # the default keys' line
AUDITOR = {" \u25cf Auditor enabled  (press 'a' to toggle)": True,
           " \u25cb Auditor disabled  (press 'a' to toggle)": False}
AUDITOR_KEY = "a"  # toggles the auditor
GAP_MOST = 2  # the blank lines between the rows and what stands above them, at the most
FOOT_MOST = 4  # the lines of Pi's own under the closing rule, at the most


@dataclass(frozen=True)
class Box:
    """The dialog as a screen shows it whole: `kind`, by its header, `sisyphus` or `goal`; `pointer`, the row
    that is pointed, from 1; `auditor`, what its line says, None where the screen has no such line."""
    kind: str
    pointer: int
    auditor: bool | None


def kind_of(mode: str) -> str:
    """The header's kind of a draft whose record says the mode `mode`: a sisyphus draft has its own header, and a
    new goal and a tweak share the plain one."""
    return "sisyphus" if mode == "sisyphus" else "goal"


def _rule(line: str) -> bool:
    return len(line) >= RULE_LEAST and set(line) == {RULE}


def _cut_off(lines: list[str], head: int) -> int | None:
    """Where Pi's foot begins in a dialog that Pi cut from below, its keys' line gone with its closing rule
    (CC-258): the first line under the third row that is not blank, one blank line between them at the most. None
    where no third row stands, where nothing is under it, and where what is there begins with a space, as the
    dialog's own keys' line does and no line of Pi's foot: other keys, another language or a cut line of the keys."""
    rows = [at for at in range(head + 1, len(lines)) if lines[at][len(POINTER):] == f"{len(LABELS)}. {LABELS[-1]}"]
    under = [at for at in range(rows[-1] + 1, len(lines)) if lines[at]] if rows else []
    if not under or under[0] - rows[-1] > 2 or any(lines[at].startswith(" ") for at in under):
        return None
    return under[0]


def read(lines: list[str]) -> Box | str | None:
    """What `lines`, a screen's, show of the dialog: the box where it is whole (the module's docstring); why it
    is not, where a part of one is there; None where none is."""
    lines = [line.rstrip() for line in lines]
    heads = [at for at, line in enumerate(lines) if line in HEADERS and at > 0 and _rule(lines[at - 1])]
    if not heads:
        return "head" if HINT in lines else None
    head = heads[-1]
    hints = [at for at in range(head + 1, len(lines)) if lines[at] == HINT]
    if len(hints) > 1:
        return "hint"
    hint = hints[0] if hints else _cut_off(lines, head)
    if hint is None:
        return "hint"
    if any(_rule(line) for line in lines[head + 1:hint]):
        return "frame"
    closed = bool(hints) and hint + 1 < len(lines) and _rule(lines[hint + 1])
    foot = [line for line in lines[hint + bool(hints) + closed:] if line]
    if len(foot) > FOOT_MOST or any(map(_rule, foot)) or not (closed or foot):
        return "foot"
    last = hint - 1 if lines[hint - 1] else hint - 2  # one blank line before the keys' line, or none
    first = last - len(LABELS) + 1
    if first <= head:
        return "rows"
    pointed = []
    for number, label in enumerate(LABELS, 1):
        row = f"{number}. {label}{STAR if number == 1 else ''}"
        if lines[first + number - 1] == POINTER + row:
            pointed.append(number)
        elif lines[first + number - 1] != UNPOINTED + row:
            return "rows"
    above = first - 1
    while above > head and not lines[above]:
        above -= 1
    if first - 1 - above > GAP_MOST:
        return "rows"
    if len(pointed) != 1:
        return "pointer"
    return Box(HEADERS[lines[head]], pointed[0], AUDITOR.get(lines[above]))


def read_box(lines: list[str]) -> Box | None:
    """The dialog that `lines` show whole, for `readers.goaldialogs`; None for none and for one not whole."""
    found = read(lines)
    return found if isinstance(found, Box) else None
