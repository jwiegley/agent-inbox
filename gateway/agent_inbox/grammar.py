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

The check reads a line as loosely as its reader may, so that whatever a reader takes for an answer is one (the
whole-branch review's finding on grammar.py:107, ruled with its verifier's amended fix, and the coordinator's ruling on
Task 40d's wrappers): past an addressee, `name:` or `@name` (`nix-steward: nix-4 A`), as the bridge reads a conductor's
name before a message; a q-id and its letter, `more` or `drop` with any run of characters that are neither letters nor
digits between them and after the word (`nix-4: a`, `nix-4 (a)`, `**nix-4** a`, `nix-4 **a**`, `nix-4 A, please`); and
`digest` and `rate` without their trailing punctuation (`digest.`), though `digest please` is no answer. A control's
word is read out of the emphasis or code that wraps it (`**D-4** undo`, `**drop** nix-worker-1`). The invisible
characters between or inside the tokens are the sanitizer's to remove (C0.4 forbids every format character).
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
_OPENING_RUN = re.compile(r"[*_~`]+$")  # the emphasis or code mark that opens a line's first word, `**drop pi**`'s
_WRAPPED = re.compile(r"([*_~`]+)(.+?)\1", re.DOTALL)  # a name in a balanced emphasis or code wrapper, `**pi**`
_DECISION = re.compile(r"d-([0-9]+)", re.IGNORECASE)  # the `D-<n>` that begins `D-<n> undo`
# A q-id's line as its reader may take it, failing closed: any run of characters that are neither letters nor digits
# may stand between the q-id and its letter, `more` or `drop`, and the word ends at the first character that is neither,
# as `_WORD` ends a control's word. So punctuation, a dash, brackets, quotes (an iPhone types curly ones), emphasis and
# a combining mark around the letter or after it leave the line an answer, while `nix-4 is done`, `nix-4 (see the log)`
# and `nix-4, 5 and 6 are done` stay instructions.
_LOOSE_ANSWER = re.compile(r"^\s*[a-z0-9-]+-[0-9]+[^a-z0-9]+(?:[a-z]|more|drop)(?:[^a-z0-9].*)?$",
                           re.IGNORECASE | re.DOTALL)
_DIGEST_OR_RATE = ANSWER_PATTERNS[1:]  # C8.6's `digest` and `rate`, read again without the line's trailing punctuation
# An addressee that may begin a line, as the bridge reads a conductor's name before a message (`<name>:`, in any case,
# white space before the colon or none), and `@name` with or without its colon, read for any name, so that no list of
# the conductors has to reach the check.
_ADDRESSEE = re.compile(r"(?:@?[^\W_][\w.-]*\s*:|@[^\W_][\w.-]*)\s*")


def in_answer_grammar(text: str) -> bool:
    """Whether a line of `text`, as it would be typed, is in the steward's answer grammar (C8.6), as it stands or in any
    reading of it that a reader may take (`_readings`, `_is_answer`): an answer, which goes only through the answer
    path, wherever it stands in the text."""
    return _answers(_lines(text))


def control_of(line: str) -> tuple[str, dict] | None:
    """The control that `line` is, by its first word (C8.6), and its arguments, else None. A line whose first word, in
    any case, is `channel`, `purpose`, `members`, `add`, `pause`, `resume` or `close` is that control, whatever follows
    it, with no arguments; `drop` followed by a name gives `("drop", {"name": ...})`, the name all that follows the
    word, its white space made single spaces, since that is whom the steward is asked to drop; and `D-<n> undo` gives
    `("undo", {"n": "<n>"})`. `drop` with no name is no control, and `<q-id> drop` is an answer. The first word is read
    past the line's leading marks (`_LEADING_MARKS`), and without the emphasis that closes it, so that `- pause`,
    `> pause`, `**pause**` and `_pause_` are `pause` (the coordinator's ruling on Task 32, in 35c); and each word out of
    the emphasis or code that wraps it, so that `**D-4** undo` and `D-4 **undo**` are `undo`, and `**drop** pi` and
    `**drop pi**` drop `pi` (the coordinator's ruling on Task 40d's wrappers). A drop's name is read out of a balanced
    wrapper alone, and only of one that wraps something (`_unwrapped`), so that any name after `drop` is a drop, one
    made of marks alone as `drop *` included (the residual round's ruling on the final fix wave's re-review)."""
    stripped = line.strip()
    marks = _LEADING_MARKS.match(stripped)
    word = _WORD.match(stripped if marks is None else stripped[marks.end():])
    if word is None:
        return None
    first, rest = word[1].rstrip("_"), word[2].lstrip(_CLOSING_MARKS)  # `**drop** pi`, `**D-4** undo`
    if first.casefold() in _FIRST_WORD_ALONE:
        return first.casefold(), {}
    followed = rest[:1].isspace()  # by another word, which `drop` and `D-<n>` need
    if first.casefold() == "drop":
        name = " ".join(rest.split())
        return ("drop", {"name": _unwrapped(name, "" if marks is None else marks[0])}) if followed and name else None
    decision = _DECISION.fullmatch(first)
    second = _WORD.match(rest.strip().lstrip(_CLOSING_MARKS)) if decision is not None and followed else None
    if second is not None and second[1].casefold() == "undo":
        return "undo", {"n": decision[1]}
    return None


def _unwrapped(name: str, marks: str) -> str:
    """`name`, a drop's, out of the balanced wrappers of emphasis or code that a reader takes for no part of it: the
    run that closes the line as `marks`, the line's leading marks, opened it (`**drop pi**`), and the run around the
    name itself (`drop **pi**`, ``drop `*` ``), each taken off only when what it wraps is not empty, so that a name of
    marks alone, `*` in `drop *`, is the name as typed."""
    opened = _OPENING_RUN.search(marks)
    closing = "" if opened is None else opened[0][::-1]
    if closing and name.endswith(closing) and len(name) > len(closing):
        name = name[:-len(closing)].rstrip()
    wrapped = _WRAPPED.fullmatch(name)
    return name if wrapped is None else wrapped[2]


def check_steward_text(text: str, confirm: str | None, *, steward: str, topic: str | None, tz: str) -> None:
    """Refuse text bound for `steward` that is not an instruction (C8.6, C3.4): 422 `use_answer_bar` when a line of it
    is in the answer grammar, whatever `confirm` says, since no confirmation makes an answer of a chat message; else 422
    `confirm_control` for the first of its lines that is a control `confirm` does not name, with `args.control`, the
    control's word, and `args.effect`, its line of C11.6 for `steward` and its topic, the channel `topic` without its
    `+`. A topic not known, as while the topic is closed, leaves its name out of `close`'s effect. A text with two
    controls takes two messages, since `confirm` names one control and a confirmation names its effect. Each line is
    read in every reading a reader may take (`_readings`), the answer grammar's and the controls' alike, so that
    `nix-steward: pause` is `pause`."""
    lines = _lines(text)
    if _answers(lines):
        raise GatewayError("use_answer_bar")
    for each in lines:
        for reading in _readings(each):
            found = control_of(reading)
            if found is not None and found[0] != confirm:
                control, args = found
                raise GatewayError("confirm_control", control=control,
                                   effect=_effect(control, args, steward, topic, tz))


def _lines(text: str) -> list[str]:
    """The lines of `text` as it would be typed (C0.4), each stripped of its white space, by both readings of a line,
    at LF alone and at every line boundary that `str.splitlines` knows, those of the first reading first, each line
    once: a line either reading finds is checked, so that the check fails closed where they differ."""
    typed = sanitize(text)
    return list(dict.fromkeys(each.strip() for each in (*typed.split("\n"), *typed.splitlines())))


def _answers(lines: list[str]) -> bool:
    """Whether one of `lines` is, whole, in the answer grammar, as it stands or in any of its readings (`_readings`):
    by C8.6's patterns verbatim, by the loose reading of a q-id's line (`_LOOSE_ANSWER`), or, for `digest` and `rate`,
    without the line's trailing punctuation (`_untrailed`)."""
    return any(_is_answer(reading) for line in lines for reading in _readings(line))


def _is_answer(reading: str) -> bool:
    return (any(pattern.fullmatch(reading) for pattern in ANSWER_PATTERNS)
            or _LOOSE_ANSWER.fullmatch(reading) is not None
            or any(pattern.fullmatch(_untrailed(reading)) for pattern in _DIGEST_OR_RATE))


def _readings(line: str) -> list[str]:
    """`line`, stripped, and the readings of it that a reader may take, each once: past its leading marks and without
    the emphasis that closes it (`_unmarked`), past an addressee (`_addressed`), and past both in either order, so that
    `- nix-steward: **nix-4** a` and `nix-steward: - nix-4 a` are read as `nix-4** a` and `nix-4 a`. A fixed number of
    readings, each made in one pass, so that a long line costs no more than a few passes over it."""
    unmarked, addressed = _unmarked(line), _addressed(line)
    return list(dict.fromkeys((line, unmarked, addressed, _unmarked(addressed), _addressed(unmarked),
                               _unmarked(_addressed(unmarked)))))


def _addressed(line: str) -> str:
    """`line`, stripped, past the addressee that it may begin with (`_ADDRESSEE`), or as it stands."""
    found = _ADDRESSEE.match(line)
    return line if found is None else line[found.end():].strip()


def _untrailed(line: str) -> str:
    """`line` without the characters at its end that are neither letters nor digits: `digest.` read as `digest`."""
    end = len(line)
    while end and not line[end - 1].isalnum():
        end -= 1
    return line[:end]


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
