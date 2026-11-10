"""The steward's grammar (design §6.4, §7.4, §13.11; contracts C8.6, C11.6; steward/CLAUDE.md:296-319): what of John's
text a steward takes as his answer, what it takes as a control, and so whether text bound for it may go as an
instruction.

A steward takes its grammar wherever it is typed, in its pane, on Discord or from the app (§13.11), so every line of a
text is checked, not only the first, and the check fails closed (C8.6). A line in the answer grammar is refused
outright, `use_answer_bar`, since an answer goes only through the answer path; a line that is a control needs
John's confirmation of its effect, `confirm_control` with C11.6's line, unless the text's `confirm` names that control.
The text checked is the text as it would be typed, the sanitizer's output (C0.4: CR made LF, the invisible characters
gone), read in two ways, at LF alone and at every line boundary Python knows, U+2028 and U+2029 among them, since
whoever reads the text may take any of them for one or for none: a line that either reading finds is checked, so that
the check fails closed where the readings differ, and `nix-4`, U+2028, `a` is an answer as `nix-4 a` is (the
coordinator's ruling on Task 32, in 35c). A line is read past the marks that it may begin with, a list's, a quote's, a
heading's or emphasis, since a reader takes `- pause`, `> pause` and `**pause**` for `pause`: a control's word so, and
an answer's line so, without the emphasis that closes it, so that `- nix-4 a`, `> nix-4 a`, `**nix-4 a**` and
`1. nix-4 A` are answers as `nix-4 a` is (the coordinator's rulings on Task 32, in 35c, and on Task 35c, in 40d).
"""
import re

from agent_inbox.sanitize import sanitize
from agent_inbox.vocab import CONTROL_EFFECTS, GatewayError, line

# C8.6's three answer patterns, verbatim, case-insensitive: `<q-id> <letter>`, with a condition or not, `<q-id> more`
# and `<q-id> drop`; `digest`; and `rate <q-id or D-n> useful` or `noise`. Each is matched against a whole line.
ANSWER_PATTERNS: tuple[re.Pattern[str], ...] = tuple(re.compile(pattern, re.IGNORECASE) for pattern in (
    r"^\s*[a-z0-9-]+-[0-9]+\s+(?:[a-z](?:\s.*)?|more|drop)\s*$",
    r"^\s*digest\s*$",
    r"^\s*rate\s+(?:[a-z0-9-]+-[0-9]+|d-[0-9]+)\s+(?:useful|noise)\s*$",
))
# C8.6's controls, each by its own word, as C11.6 keys their effects: `drop <name>` is `drop`, `D-<n> undo` is `undo`.
CONTROLS: tuple[str, ...] = ("channel", "purpose", "members", "add", "drop", "pause", "resume", "close", "undo")
_FIRST_WORD_ALONE = frozenset(CONTROLS) - {"drop", "undo"}  # a control by its line's first word, whatever follows
# A line's first word, its letters, digits and inner hyphens, and the rest of the line: punctuation after the word ends
# it, so `Pause.` is `pause`, and a hyphen inside it does not, so `close-up` is no `close`.
_WORD = re.compile(r"(\w+(?:-\w+)*)(.*)", re.DOTALL)
# The marks a line may begin with that a reader takes for no part of its first word: a list's (`-`, `*`, `+`, `1.`,
# `1)`), a quote's (`>`), a heading's (`#`), and emphasis (`*`, `_`, `~`, a backtick), each with its white space.
_LEADING_MARKS = re.compile(r"(?:(?:[-+*>#_~`]|[0-9]+[.)](?=\s))\s*)+")
_CLOSING_MARKS = "*_~`"  # the emphasis that may close a line, `**nix-4 a**`'s, which a reader takes for no part of it
_DECISION = re.compile(r"d-([0-9]+)", re.IGNORECASE)  # the `D-<n>` that begins `D-<n> undo`


def in_answer_grammar(text: str) -> bool:
    """Whether a line of `text`, as it would be typed, is in the steward's answer grammar (C8.6), as it stands or read
    past its marks (`_unmarked`): an answer, which goes only through the answer path, wherever it stands in the
    text."""
    return _answers(_lines(text))


def control_of(line: str) -> tuple[str, dict] | None:
    """The control that `line` is, by its first word (C8.6), and its arguments, else None. A line whose first word, in
    any case, is `channel`, `purpose`, `members`, `add`, `pause`, `resume` or `close` is that control, whatever follows
    it, with no arguments; `drop` followed by a name gives `("drop", {"name": ...})`, the name all that follows the
    word, its white space made single spaces, since that is whom the steward is asked to drop; and `D-<n> undo` gives
    `("undo", {"n": "<n>"})`. `drop` with no name is no control, and `<q-id> drop` is an answer. The first word is read
    past the line's leading marks (`_LEADING_MARKS`), and without the emphasis that closes it, so that `- pause`,
    `> pause`, `**pause**` and `_pause_` are `pause` (the coordinator's ruling on Task 32, in 35c)."""
    stripped = line.strip()
    marks = _LEADING_MARKS.match(stripped)
    word = _WORD.match(stripped if marks is None else stripped[marks.end():])
    if word is None:
        return None
    first, rest = word[1].rstrip("_"), word[2]
    if first.casefold() in _FIRST_WORD_ALONE:
        return first.casefold(), {}
    followed = rest[:1].isspace()  # by another word, which `drop` and `D-<n>` need
    if first.casefold() == "drop":
        return ("drop", {"name": " ".join(rest.split())}) if followed and rest.strip() else None
    decision = _DECISION.fullmatch(first)
    second = _WORD.match(rest.lstrip()) if decision is not None and followed else None
    if second is not None and second[1].casefold() == "undo":
        return "undo", {"n": decision[1]}
    return None


def check_steward_text(text: str, confirm: str | None, *, steward: str, topic: str | None, tz: str) -> None:
    """Refuse text bound for `steward` that is not an instruction (C8.6, C3.4): 422 `use_answer_bar` when a line of it
    is in the answer grammar, whatever `confirm` says, since no confirmation makes an answer of a chat message; else 422
    `confirm_control` for the first of its lines that is a control `confirm` does not name, with `args.control`, the
    control's word, and `args.effect`, its line of C11.6 for `steward` and its topic, the channel `topic` without its
    `+`. A topic not known, as while the topic is closed, leaves its name out of `close`'s effect. A text with two
    controls takes two messages, since `confirm` names one control and a confirmation names its effect."""
    lines = _lines(text)
    if _answers(lines):
        raise GatewayError("use_answer_bar")
    for each in lines:
        found = control_of(each)
        if found is not None and found[0] != confirm:
            control, args = found
            raise GatewayError("confirm_control", control=control, effect=_effect(control, args, steward, topic, tz))


def _lines(text: str) -> list[str]:
    """The lines of `text` as it would be typed (C0.4), each stripped of its white space, by both readings of a line,
    at LF alone and at every line boundary that `str.splitlines` knows, those of the first reading first, each line
    once: a line either reading finds is checked, so that the check fails closed where they differ."""
    typed = sanitize(text)
    return list(dict.fromkeys(each.strip() for each in (*typed.split("\n"), *typed.splitlines())))


def _answers(lines: list[str]) -> bool:
    """Whether one of `lines` is, whole, in the answer grammar, as it stands or read past its marks (`_unmarked`)."""
    return any(pattern.fullmatch(each) for line in lines for each in (line, _unmarked(line))
               for pattern in ANSWER_PATTERNS)


def _unmarked(line: str) -> str:
    """`line`, stripped, read past the marks that it may begin with (`_LEADING_MARKS`) and without the emphasis that
    closes it (`_CLOSING_MARKS`), as `control_of` reads a control's word, so that a line that a reader takes for an
    answer is one (the coordinator's ruling on Task 35c, in 40d)."""
    marks = _LEADING_MARKS.match(line)
    return (line if marks is None else line[marks.end():]).rstrip(_CLOSING_MARKS).strip()


def _effect(control: str, args: dict, steward: str, topic: str | None, tz: str) -> str:
    """C11.6's effect line of `control`, filled from its arguments, the steward and its topic."""
    template = CONTROL_EFFECTS[control]
    if topic is None:
        template = template.replace(" +{topic}", "")
    return line(template, tz, steward=steward, topic=topic, **args)
