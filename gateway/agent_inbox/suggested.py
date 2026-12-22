"""A reply that an agent tells John to send, word for word, in order to go on (CC-234): the recognizer, which reads the
text of a session's newest message, whatever its tool's.

John's J264 of 2026-12-22, of a Pi session that pi-warden held: "it's actually showing me the text I should reply
with in order to respond to this situation and unblock. [...] turn this into a question and show it to me as a poll:
to either send the exact approval text it's asking for or to stay blocked." And his J265 of the same day, which
widened it: "In fact, anytime you see text like this in a response, or in this general category of "say this for me
to resume" sort of thing, present this to me as a poll question that I can answer which will then resume the goal."

**What is read** is the text of one message: the session's newest, a turn's end with nothing after it, which each
tool's reader finds in its own record (`readers.pinative`, `readers.claudenative`, `readers.codexnative`) and hands
here with the message's own id (`Suggested`). A suggested reply is an INSTRUCTION immediately followed by a QUOTE:

- **The instruction** stands at the start of a clause: of its line, past a list item's marker, or after a sentence's
  end, a colon, a semicolon or a comma and white space. It is `say`, `reply`, `respond`, `send`, `type` or `tell me`,
  with `please` before it or not, then up to four plain words and a colon (`Please reply:`, `To continue, please
  reply:`, `Please reply directly in chat:`, `To make progress now, say:`, `tell me here:`); or `reply with` or
  `respond with`, whose quote follows on its line. Any case. None is read inside a block of code or a blockquote.
- **The quote**, on the instruction's own line right after it: a string in straight or curly double quotes, a code
  span of two words or more, or a span in bold (`**...**`); it ends its line, or its sentence, the text after it
  beginning with white space after the quote's own `.`, `!` or `?`, or with one of `.`, `!`, `;` and `:`. Or, where
  the instruction ends its line, the next line that is not blank: a blockquote, its lines with their `>` and the one
  space after it taken off; a fenced block of code, its info string none or `text`, of two words or more; or a line
  that is one such quote and nothing else.

**The reply** is the quote's own text, verbatim: the quote marks off, the markdown inside kept, as it is to be
typed. A message suggests at most REPLIES_MOST replies, the same text once. A message is none where any reply that
it suggests is empty, longer than REPLY_MOST, of more than one line, begins with `/` or `!` (a command of the
composer's), or holds what the cleaning of a session's text would change (`_cleaned`), since what is typed must be
what the poll shows; nor where it suggests more than REPLIES_MOST. Such a message stays the session's chat.

**Read off hera's records of 2026-12-22** (CC-234's surveys, words read only of the sessions that agent-deck lists
outside Positron, every other by its structure alone): of the agent's own requests to be told something word for
word, the forms were a blockquote after `Please reply:` or `To continue, please reply:` (two, of which one was
answered with the quote to the letter and one with its backticks dropped), the words in bold on the instruction's
line (`Please reply directly in chat: **...**`, `Please reply: **...**`, `NEED: Please reply in chat: **...**`,
three), `Reply with "..."` (two), and `tell me here: "..."` (one); and John's own example of J265, `To make progress
now, say: "..."`. Other turns' ends that look alike are none: `Paste this into ...:` and `Please tell that session:`
ask him to put words somewhere else; `answer with \\`in_reply_to\\`` names a field, which a code span of one word is;
and a quote that some other words follow, as `Reply with "..." (or tell me ...)`, is a part of a longer answer.
"""
import re
from dataclasses import dataclass

from agent_inbox.sanitize import sanitize, strip_ansi

REPLY_CALL = "suggested-reply:"  # the head of the id that the item of a message's replies goes by
REPLIES_MOST = 3  # the replies of one message at the most: one with more is the session's chat (J265)
REPLY_MOST = 500  # the characters of one reply at the most, as a typed Reply's (`sanitize.exact_line`)
COMMANDS = ("/", "!")  # what begins a line that a session's composer runs as a command
SEND_OP = "suggested"  # the op of the direct route's send of a reply, or of his own words (`executors.suggestedsend`)

_VERB = r"(?:say|reply|respond|send|type|tell[ \t]+me)"
# The instruction: at a clause's start, `please` or not, then a verb, up to four plain words and a colon; or `reply
# with` and `respond with`, whose quote follows on the line
_INSTRUCTION = re.compile(
    r"(?:^[ \t]*(?:[-*+][ \t]+|\d{1,2}[.)][ \t]+)?|(?<=[.!?:;,])[ \t]+)(?:please[ \t]+)?"
    rf"(?:(?P<said>{_VERB}(?:[ \t]+[A-Za-z\u2019']+){{0,4}}[ \t]*:)|(?P<with>(?:reply|respond)[ \t]+with)(?=[ \t]))",
    re.IGNORECASE)
# The quotes that may follow it on its line, each its text as the group `q`: double quotes, straight or curly; a code
# span; and a span in bold
_QUOTES = (
    ("quoted", re.compile(r'"(?P<q>[^"\n]+)"')),
    ("quoted", re.compile("\u201c(?P<q>[^\u201c\u201d\n]+)\u201d")),
    ("code", re.compile(r"`(?P<q>[^`\n]+)`")),
    ("bold", re.compile(r"\*\*(?P<q>[^*\n]+)\*\*")),
)
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[ \t]*$")
_QUOTED = re.compile(r"^ {0,3}>")
_MARK = re.compile(r"^ {0,3}> ?")
_ENDS = re.compile(r"[.!;:](?:[ \t]|$)")  # what may follow a quote that ends its sentence
_INFO = ("", "text")  # the info strings of a fence whose text is a reply


@dataclass(frozen=True)
class Suggested:
    """The replies that a session's newest message tells John to send (the module's docstring): `call_id`,
    REPLY_CALL and the message's own id, by which its item is named; `asked_at`, the message's time; `said`, its
    whole text; `replies`, each as it is to be typed, in the message's order; and `tool`, the session's."""
    call_id: str
    asked_at: float | None
    said: str
    replies: tuple[str, ...]
    tool: str


def suggestion(message_id: object, asked_at: float | None, said: object, tool: str) -> Suggested | None:
    """The `Suggested` of a message of the id `message_id` whose text is `said`, where it suggests replies
    (`replies`); None for any other, and for a message with no id."""
    if not isinstance(message_id, str) or not message_id or not isinstance(said, str):
        return None
    found = replies(said)
    return None if found is None else Suggested(REPLY_CALL + message_id, asked_at, said, found, tool)


def replies(said: str) -> tuple[str, ...] | None:
    """The replies that the text `said` tells John to send (the module's docstring), in its order; None where it
    tells none, more than REPLIES_MOST, or one that may not be typed as it stands."""
    lines = said.split("\n")
    found: list[str] = []
    fence = None
    for number, line in enumerate(lines):
        opened = _FENCE.match(line)
        if fence is not None:  # inside a block of code, which only its own fence closes
            if opened and opened[1][0] == fence[0] and len(opened[1]) >= len(fence) and not opened[2]:
                fence = None
            continue
        if opened:
            fence = opened[1]
            continue
        if _QUOTED.match(line):
            continue
        for instruction in _INSTRUCTION.finditer(line):
            rest = line[instruction.end():]
            text = _inline(rest) if rest.strip() else _below(lines, number + 1)
            if text is None:
                continue
            if not _typable(text):
                return None
            if text not in found:
                found.append(text)
    return tuple(found) if 0 < len(found) <= REPLIES_MOST else None


def _inline(rest: str) -> str | None:
    """The quote that opens `rest`, the words of a line after its instruction, where it ends its line or its sentence
    there; None for none."""
    rest = rest.lstrip(" \t")
    for kind, quote in _QUOTES:
        found = quote.match(rest)
        if found is None:
            continue
        text, after = found["q"], rest[found.end():]
        if kind == "code" and len(text.split()) < 2:
            return None  # a name, not a sentence
        if not after.strip() or _ENDS.match(after) or (text.rstrip()[-1:] in ".!?" and after[:1] in " \t"):
            return text
        return None
    return None


def _below(lines: list[str], start: int) -> str | None:
    """The quote that stands on the lines from `start` on, past blank ones, where an instruction ended its line: a
    blockquote, a fenced block of text, or a line that is one quote alone; None for none."""
    while start < len(lines) and not lines[start].strip():
        start += 1
    if start == len(lines):
        return None
    first = lines[start]
    if _QUOTED.match(first):
        quoted = []
        for line in lines[start:]:
            if not _QUOTED.match(line):
                break
            quoted.append(_MARK.sub("", line, count=1))
        return "\n".join(quoted).strip()
    opened = _FENCE.match(first)
    if opened:
        if opened[2].lower() not in _INFO:
            return None
        inside = []
        for line in lines[start + 1:]:
            closing = _FENCE.match(line)
            if closing and closing[1][0] == opened[1][0] and len(closing[1]) >= len(opened[1]) and not closing[2]:
                text = "\n".join(inside).strip()
                return text if len(text.split()) >= 2 else None
            inside.append(line)
        return None  # a block never closed
    whole = _inline(first)
    return whole if whole is not None and _alone(first) else None


def _alone(line: str) -> bool:
    """Whether `line` is one quote and nothing more, but the `.` or `!` that may end it."""
    line = line.strip()
    return any(quote.fullmatch(line.rstrip(".!")) for _, quote in _QUOTES)


def _typable(text: str) -> bool:
    """Whether `text`, a reply, may be typed as it stands (the module's docstring)."""
    return (bool(text) and len(text) <= REPLY_MOST and "\n" not in text and not text.startswith(COMMANDS)
            and _cleaned(text) == text)


def _cleaned(text: str) -> str:
    """`text` as a session's text is served (`shape.piask.served`): a reply that this changes is not typed, since the
    poll would show other words than the session's."""
    return sanitize(strip_ansi(text)).strip()
