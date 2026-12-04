"""pi-warden's approval dialog, read from a screen's lines (John's word of 2026-12-04): the dialog that pi-warden
opens in a Pi session in its confirm mode, and in which John lets a held tool call run or blocks it. It is Pi's
own Yes/No selector, which Pi and other extensions use for other questions too, under pi-warden's own title. Read
as pi-warden 2.6.1 draws it in a Pi 1.8.0 pane, from real captures (`tests/fixtures/warden_confirm.json`), and held
to them line for line (`tests.test_wardenbox`): nothing here is taken from a description of the dialog.

**What is drawn.** In the editor's place, above Pi's own few lines: a rule of the pane's width; a blank line; the
title, ` warden: allow this <tool> call?`, with nothing after the question mark; under it, with no line between,
what pi-warden says of the call: the command that it would run, cut at 500 characters, or its tool and the path
that it would write, then a blank line, `Why: ` and its reasons, a line of `Jev: ` where a judge judged, and one
fixed line, JUDGMENTS; a blank line; the two rows, Yes and No, the pointer before one of them; a blank line; the
line of the keys, HINT; a blank line; and a closing rule. Every line of the dialog has one space before it, and
the pane wraps what is longer than itself.

**What is refused.** `read` gives the box only where the screen shows the dialog whole: both rules, the title
whole on its own line under the first, exactly the two rows with the pointer on exactly one, the keys' line whole
and reading the default keys, what is said ending in JUDGMENTS, and under the closing rule nothing but Pi's foot.
Anything else that shows a part of such a dialog is named by why it is not whole: `head`, a title that is cut,
wrapped or goes on, as `/warden test`'s does (`(demo)`); `hint`, `frame`, `foot`, `rows`, `pointer`, `judgments`;
and `other`, the same selector under any other title. So a dialog whose foot a short pane cut off, one that a
narrow pane wrapped the title of, rebound keys, another version's layout and every other Yes/No question are
refused, and no key is ever sent to one (`executors.nativewarden`). A screen that shows no title of pi-warden's
and no keys' line of the selector shows no dialog at all, None.

**Which call it is for** is said by the body alone (`asked_by`): while a dialog stands the session's record shows
the call as it shows any running one, and with two held calls of one message both are pending under either's
dialog. The body must be exactly one pending call's: a command's, equal to the call's own up to pi-warden's cut,
whatever the pane made of its lines and its spaces; or a write's or an edit's, its tool and a path that is the
call's own as pi-warden shows one, from the project, from the home directory or whole. No match and two matches
are both no call.
"""
import posixpath
import re
from dataclasses import dataclass

from agent_inbox.readers.wardenheld import command_of, path_of

RULE = "\u2500"
RULE_LEAST = 20  # a rule is a line of RULE alone, this long at the least
TITLE = re.compile(r" warden: allow this ([A-Za-z0-9_-]{1,64}) call\?")  # the title's line, whole: its tool
TITLE_HEAD = " warden: allow this "  # what every title of pi-warden's begins with, a cut or a longer one among them
ROWS = ("Yes", "No")  # the two rows, in the dialog's order: what each does is its number here, from 1
YES, NO = 1, 2
POINTER, UNPOINTED = " \u2192 ", "   "
HINT = " \u2191\u2193 navigate  enter select  escape/ctrl+c cancel"  # the default keys' line
JUDGMENTS = "Judgments are model output, not authorization. Yes runs the tool; No blocks it and tells the agent."
WHY, JEV = "Why: ", "Jev: "  # what the line of the reasons begins with, and a judge's line
CLIP = 500  # pi-warden's cut of a command (its CONFIRM_TEXT_LIMIT), counted as JavaScript counts a text's length
CUT = "\u2026"
OUTSIDE, NEW = "(outside the project)", "(new file)"  # what pi-warden says after a path, in this order
FOOT_MOST = 4  # the lines of Pi's own under the closing rule, at the most


@dataclass(frozen=True)
class Box:
    """The dialog as a screen shows it whole: `tool`, by its title; `pointer`, the row that is pointed, from 1;
    `said`, the lines between the title and the rows, each without the dialog's one space before it, as the pane
    drew them."""
    tool: str
    pointer: int
    said: tuple[str, ...]

    def highlighted(self) -> int:
        """The row that the pointer is on, as every box of the native executors says it."""
        return self.pointer


def _rule(line: str) -> bool:
    return len(line) >= RULE_LEAST and set(line) == {RULE}


def _squeezed(text: str) -> str:
    """`text` without its white space: what a pane's wrapping, which takes a space or none, leaves alike."""
    return "".join(text.split())


def read(lines: list[str]) -> Box | str | None:
    """What `lines`, a screen's, show of the dialog: the box where it is whole (the module's docstring); why it
    is not, where a part of one is there; None where none is."""
    lines = [line.rstrip() for line in lines]
    heads = [at for at, line in enumerate(lines)
             if at >= 2 and TITLE.fullmatch(line) and lines[at - 1] == "" and _rule(lines[at - 2])]
    if not heads:
        if any(line.startswith(TITLE_HEAD) for line in lines):
            return "head"
        return "other" if HINT in lines else None
    head = heads[-1]
    hints = [at for at in range(head + 1, len(lines)) if lines[at] == HINT]
    if len(hints) != 1:
        return "hint"
    hint = hints[0]
    foot = [line for line in lines[hint + 3:] if line]
    if hint + 2 >= len(lines) or lines[hint + 1] != "" or not _rule(lines[hint + 2]) or len(foot) > FOOT_MOST \
            or any(map(_rule, foot)):
        return "foot"
    if hint - 4 <= head or lines[hint - 1] != "" or lines[hint - 4] != "":
        return "rows"
    pointed = []
    for number, label in enumerate(ROWS, 1):
        row = lines[hint - 3 + number - 1]
        if row == POINTER + label:
            pointed.append(number)
        elif row != UNPOINTED + label:
            return "rows"
    said = lines[head + 1:hint - 4]
    if any(_rule(line.strip()) or (line and not line.startswith(" ")) for line in said):
        return "frame"
    if not _squeezed("".join(said)).endswith(_squeezed(JUDGMENTS)) or _judgments_at(said) is None:
        return "judgments"
    if len(pointed) != 1:
        return "pointer"
    return Box(TITLE.fullmatch(lines[head])[1], pointed[0], tuple(line[1:] for line in said))


def read_box(lines: list[str]) -> Box | None:
    """The dialog that `lines` show whole, for `executors.native.box_on`; None for none and for one not whole."""
    found = read(lines)
    return found if isinstance(found, Box) else None


def _judgments_at(said: list[str] | tuple[str, ...]) -> int | None:
    """Where JUDGMENTS begins among `said`, the lines that end in it, however the pane wrapped it: the index of
    its first line; None where no run of whole lines at the end is it."""
    wanted = _squeezed(JUDGMENTS)
    for at in range(len(said) - 1, -1, -1):
        tail = _squeezed("".join(said[at:]))
        if tail == wanted:
            return at
        if len(tail) > len(wanted):
            return None
    return None


def said_of(box: Box) -> tuple[str, str | None, str | None]:
    """What the dialog `box` says, apart: its body, the lines over the reasons as the pane drew them; the
    reasons' line, from `Why: ` on, its wrapped lines joined by a space; and a judge's line, from `Jev: ` on,
    likewise, None where there is none. The reasons begin at the last line of `Why: ` that stands under a blank
    line; with none, all that is said is the body."""
    end = _judgments_at(box.said)
    said = box.said[:end]
    starts = [at for at, line in enumerate(said) if line.startswith(WHY) and at > 0 and said[at - 1] == ""]
    if not starts:
        return "\n".join(said).strip("\n"), None, None
    why = starts[-1]
    jev = next((at for at in range(why + 1, len(said)) if said[at].startswith(JEV)), len(said))
    judged = " ".join(line.strip() for line in said[jev:] if line.strip()) or None
    return ("\n".join(said[:why - 1]).strip("\n"), " ".join(line.strip() for line in said[why:jev] if line.strip()),
            judged)


def clipped(command: str) -> str:
    """`command` as pi-warden's dialog shows one (its `clip`): whole where it is CLIP long at the most, else its
    first CLIP and CUT; the length counted in UTF-16 units, as JavaScript counts it."""
    units = command.encode("utf-16-le", "surrogatepass")
    if len(units) <= 2 * CLIP:
        return command
    return units[:2 * CLIP].decode("utf-16-le", "replace") + CUT


def _same_path(shown: str, path: str) -> bool:
    """Whether `shown`, the path that the dialog says, its white space out, is the call's own `path` as
    pi-warden shows one (its `displayPath`): from the project, from the home directory, `~`, or whole. The two
    are the same where, each without what it begins at, one is the other or ends in it at a path's own
    boundary: the gateway knows neither the session's directory nor its home."""
    mine = _squeezed(posixpath.normpath(path)).lstrip("/")
    while mine.startswith("../"):
        mine = mine[3:]
    theirs = shown.removeprefix("~").lstrip("/")
    if not mine or not theirs:
        return False
    return mine == theirs or mine.endswith("/" + theirs) or theirs.endswith("/" + mine)


def _says(box: Box, tool: object, arguments: object) -> bool:
    """Whether the body of `box` is the call of `tool` with `arguments` (the module's docstring)."""
    if tool != box.tool:
        return False
    end = _judgments_at(box.said)
    body = _squeezed("".join(box.said[:end]))
    command, path = command_of(box.tool, arguments), path_of(box.tool, arguments)
    reasons = _squeezed(WHY)
    if command is not None and path is None:
        return body.startswith(_squeezed(clipped(command)) + reasons)
    if path is None or command is not None or not body.startswith(box.tool):
        return False
    at = body.find(reasons, len(box.tool))
    if at < 0:
        return False
    shown = body[len(box.tool):at].removesuffix(_squeezed(NEW)).removesuffix(_squeezed(OUTSIDE))
    return _same_path(shown, path)


def asked_by(box: Box, calls: tuple[tuple[str, object, object], ...]) -> str | None:
    """The id of the one call among `calls`, each its id, its tool and its arguments, that the dialog `box` is
    for, by its body; None where none is, and where more than one is."""
    found = [call_id for call_id, tool, arguments in calls if _says(box, tool, arguments)]
    return found[0] if len(found) == 1 else None
