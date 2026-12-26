"""A reply that an agent tells John to send, word for word, in order to go on (CC-234): the recognizer, which reads the
text of a session's newest message, whatever its tool's.

John's J264 of 2026-12-22, of a Pi session that pi-warden held: "it's actually showing me the text I should reply
with in order to respond to this situation and unblock. [...] turn this into a question and show it to me as a poll:
to either send the exact approval text it's asking for or to stay blocked." And his J265 of the same day, which
widened it: "In fact, anytime you see text like this in a response, or in this general category of "say this for me
to resume" sort of thing, present this to me as a poll question that I can answer which will then resume the goal."

**What is read** is the text of one message, the session's newest, a turn's end with nothing after it, which each
tool's reader finds in its own record (`readers.pinative`, `readers.claudenative`, `readers.codexnative`) and hands
here with the message's own id (`Suggested`); and of it only its last TAIL characters, and no line longer than LINE:
every real ask stood in the last 1,900 characters of its message. A suggested reply is an ASK followed by a QUOTE:

1. **The ask** is a verb, `say`, `reply`, `respond`, `answer`, `send`, `type`, `write`, `tell me`, or `confirm` with
   `with` or `by`, or `by saying`, `with replying` and the like (_ASK), that opens its clause or that a word leads to
   (`please`, `then`, `just`, `you can`, `suggested`; _OPENS), with a colon or without one. What stands between it
   and the quote is linking words (`with`, `here`, `exactly`, `something like`, `one of these`, `this message`; _LINK)
   or a few plain words and a colon (_JOINS). Bold on the ask is taken off (`**Reply:** "x"` reads `Reply: "x"`;
   `_unbolded`). A bare `type:`, `send:`, `write:` or `answer:` that a list's item opens, with words after it, is a
   field's label and no ask (`- Type: **positive integer**`), but for `Send:` and an approval in double quotes
   (`2. Send: "Yes, delete it"`; CC-274); one whose sentence begins in another place (`In the
   titan session, say ...`, `On titan, type: ...`; _AWAY) asks for words that go there, and none is taken. Nor is
   one that stands in a quotation (an odd number of backticks or double quotes before it in its sentence), that is
   denied (`don't just say "yes"`; _NOT), or that tells what an agent did (`I verified it by sending "x"`; _TOLD).
2. **The quote**: words in double quotes, straight or curly; in single quotes; in bold; in code (_QUOTE). A quote in
   bold, in quotes and in code loses each pair that encloses it whole (`**"I approve `x`."**` is `I approve `x`.`).
   In code it is a sentence of two words or more, or one word of _ONE, or `/goal-resume`; a bold one that ends in a
   colon is a label. What follows the quote on its line does not matter, unless it is a part of a longer answer
   (`"x" and which account`; _PART), which makes it none. Every quote that `or` joins to the first is a reply too
   (`Reply "merge" to merge it, or "hold" to keep it`; _OR), so is each of a list of them (`"a", "b" or "c"`), and
   so is the next in the same marks that `or`, `and`, a comma, a semicolon, `/` or `|` leads to within _GLOSS
   characters, whatever stands between (`_next`): a reply too many leaves the choice to John, and one missed would
   let Auto-approve make it. An ask that says `one of` where one reply was read makes the message none (_CHOICE).
3. **Below the ask**, where it ends its line with a colon (a few words and bold allowed after it): a blockquote, one
   paragraph whose soft breaks are spaces and whose last line may be lazy, two paragraphs being none; a fenced block
   of no info string or of text, one line of two words or more; a line that is one quote alone; or a list whose items
   each begin with a quote, the first of each item taken (`then reply with one of these:` over `- **"Approve all"**:
   both`). Quotes below joined by a line `or` are replies too.
   Words with no quote at all, after the colon to the end of the line, or as the one paragraph below it, are the reply
   where they are one sentence that begins as an approval does (`_approves`; `Please send this as a separate message:`
   over `I approve ...`; CC-274).
4. **An offer is no ask**: a message all of whose asks stand in sentences that only offer something (`If you want it
   undone, say ...`, `To roll it back, reply ...`; _OFFER), more work after a finished job among it (`I can also file
   it; just say "go"`), suggests nothing. `To continue, reply ...`, `To approve, ...` and the like are asks.
5. **`/goal-resume`**: before or after another reply it is dropped, since the gateway resumes the goal itself; alone it
   is the reply; `/goal-resume <words>` is its words, and where these approve, or are `confirm` and a code of
   pi-warden's, no ask need stand before it: the words of its line, a fenced block's too, or of its sentence (_WITH;
   CC-274). Any other reply that begins with `/` or `!`, a command of the
   composer's, makes the message none, and so does one that a composer takes as its own (`exit`; _LEAVE), and one
   that ends in a backslash, after which Pi's Enter breaks the line and sends nothing (measured on a real Pi).
6. **What is offered**: the replies in their order, each once, REPLIES_MOST at the most: a message that suggests more
   is none, and so is one with a blank to fill in (`approve <host>`; _BLANK), and one with a reply longer than
   REPLY_MOST or that the cleaning of a session's text would change (`_cleaned`), since what is typed must be what the
   poll shows. Such a message stays the session's chat.

Nothing is read inside a block of code, one that began before the tail among them (`_open_fence`), or a blockquote: an
ask there is a quotation of one. The rule was read off the real records of John's sessions on hera and held to written
cases (`tests/test_suggested.py`); none of their words is the repository's.
"""
import re
from dataclasses import dataclass

from agent_inbox.sanitize import sanitize, strip_ansi

REPLY_CALL = "suggested-reply:"  # the head of the id that the item of a message's replies goes by
REPLIES_MOST = 3  # the replies of one message at the most: one with more is the session's chat (J265)
REPLY_MOST = 500  # the characters of one reply at the most, as a typed Reply's (`sanitize.exact_line`)
TAIL = 4000  # the characters of a message that are read, from its end
LINE = 1200  # the characters of one line at the most: a longer one is read as an empty one
RESUME = "/goal-resume"  # pi-goal-x's command that resumes a goal
RESUMABLE = ("paused", "blocked")  # the states of a goal that it resumes (`readers.goalstate`)
COMMANDS = ("/", "!")  # what begins a line that a session's composer runs as a command
SEND_OP = "suggested"  # the op of the direct route's send of a reply, or of his own words (`executors.suggestedsend`)

_WORDS = r"(?:say|reply|respond|answer|send|type|write|tell[ \t]+me|confirm(?=[ \t]+(?:with|by)\b))"
_ING = r"(?:saying|replying|responding|answering|sending|typing|writing|telling[ \t]+me)"
_ASK = re.compile(rf"\b(?:{_WORDS}|(?:by|with)[ \t]+{_ING})\b", re.IGNORECASE)
# What stands before the verb: nothing, a mark, or a word that leads to it
_OPENS = re.compile(
    r"(?:^|[^\w\s\"'`\u201c\u201d\u2018\u2019-]|(?<!\w)-|-(?=[ \t])|\b(?:please|then|and|or|either|just|simply|"
    r"suggested|you|you[ \t]+(?:can|could|may|to)(?:[ \t]+(?:also|just|simply|either))?))[ \t]*$", re.IGNORECASE)
_LINK = (r"(?:[ \t]+(?:with|by|back|here|directly|exactly|just|only|in|the|this|that|chat|something|like|me|simply|"
         r"either|one|any|of|these|those|following|words?|message|text|phrase|sentence|line|reply|verbatim|session|a|"
         r"as|follows|below|replying|saying))*")
_JOINS = re.compile(rf"{_LINK}[ \t]*:?[ \t]*|(?:[ \t]+[A-Za-z\u2019']+){{0,6}}[ \t]*:[ \t]*", re.IGNORECASE)
_QUOTE = re.compile(
    r'\*\*[ \t]*(?:"(?P<a>[^"\n]+)"|\u201c(?P<b>[^\u201c\u201d\n]+)\u201d)[ \t]*[.,;:!]?\*\*'
    r'|"(?P<c>[^"\n]+)"|\u201c(?P<d>[^\u201c\u201d\n]+)\u201d'
    r"|(?<!\w)['\u2018](?P<e>[^'\u2018\u2019\n]+)['\u2019](?!\w)"
    r"|\*\*(?P<bold>[^*\n]+)\*\*|`(?P<code>[^`\n]+)`")
_OR = re.compile(r"[^\"\u201c`*\n.!?]{0,80}?(?:,[ \t]*|[ \t]+|^)or[ \t]+(?:(?:just|simply|please)[ \t]+)?"
                 rf"(?:{_WORDS}[ \t]+)?(?:with[ \t]+)?", re.IGNORECASE)
_JOINED = re.compile(r"(?:\b(?:or|and)|[,;/|])[ \t]*(?:(?:or|just|simply|please)[ \t]+)*"
                     rf"(?:{_WORDS}[ \t]+)?(?:with[ \t]+)?$", re.IGNORECASE)
_ELSE = re.compile(rf"\bor[ \t]+(?:(?:just|simply|please)[ \t]+)*(?:{_WORDS}[ \t]+)?(?:with[ \t]+)?$", re.IGNORECASE)
_GLOSS = 120  # the characters at the most between a reply and the next of its list
_PART = re.compile(r"[ \t]*(?:,[ \t]*)?(?:and[ \t]+(?:which|what|whether|how|where|who|the|your|a|tell|give|say|"
                   r"include|name)|followed[ \t]+by|plus|where[ \t]+\w[ \t]+(?:is|stands|names))\b", re.IGNORECASE)
_BLANK = re.compile(r"<[^\W\d_][\w -]*>")  # a placeholder in a reply, `<host>`, which John would have to fill in
_CHOICE = re.compile(r"\b(?:one|any|either)[ \t]+of\b", re.IGNORECASE)  # an ask that says there are several
_AWAY = re.compile(r"(?:in|on|at|from|inside)\b(?![^,]*\b(?:chat|here|reply|response)\b)[^,]*,", re.IGNORECASE)
_OFFER = re.compile(
    r"(?:if|should)[ \t]+you(?:['\u2019]d|[ \t]+(?:ever|would|do[ \t]+not|don['\u2019]t|never))?[ \t]+(?:ever[ \t]+)?"
    r"(?:want|wish|like|prefer|rather|need|decide|change)"
    r"|if[ \t]+(?:it|that|this)(?:['\u2019]d|[ \t]+would)[ \t]+help|if[ \t]+(?:useful|helpful)|optionally\b"
    r"|(?:i(?:['\u2019]m|[ \t]+am)[ \t]+)?happy[ \t]+to[ \t]+(?!(?:continue|proceed|resume|go[ \t]+on)\b)"
    r"|i[ \t]+(?:can|could)[ \t]+also\b"
    r"|to[ \t]+(?!(?:continue|proceed|approve|authori[sz]e|allow|resume|go[ \t]+(?:on|ahead)|unblock|restart|retry|"
    r"make|confirm|move|let|release|finish|start|begin|grant|permit|accept|clear|unlock|get|publish|push|merge|deploy|"
    r"run|apply|answer|reply|do[ \t]+(?:so|that|this))\b)\w+[^,]*,", re.IGNORECASE)
_LABEL = re.compile(r"[ \t]*(?:[-*+][ \t]+|\d{1,2}[.)][ \t]+)?$")  # all that stands before a field's label
_BARE = ("type", "send", "write", "answer")  # the verbs that a field's label may be
_NOT = re.compile(r"(?:n['\u2019]t|\bnot|\bnever)(?:[ \t]+(?:just|simply))?[ \t]*$", re.IGNORECASE)  # an ask denied
_TOLD = re.compile(r"(?:i|we)\b", re.IGNORECASE)  # who did it, before `by sending`: a report, and no ask
_LEAVE = frozenset(("exit", "quit", "clear", "logout"))  # what a composer may take as its own command
_ONE = frozenset(("yes", "no", "go", "approve", "approved", "continue", "proceed", "ok", "okay", "done", "ready", "merge",
                  "confirm", "confirmed", "skip", "stop", "retry", "resume", "publish", "push", "hold", "wait",
                  "applied", "none"))  # the one words that a reply in code may be
_ITEM = re.compile(r"^[ \t]*(?:[-*+]|\d{1,2}[.)])[ \t]+")
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[ \t]*$")
_INFO = ("", "text", "txt", "plaintext", "markdown", "md")  # the info strings of a fence whose text is a reply
_QUOTED, _MARK = re.compile(r"^ {0,3}>"), re.compile(r"^ {0,3}> ?")
_BOLD = re.compile(r"\*\*([^*\n]+)\*\*")
_BLOCK = re.compile(r"^ {0,3}(?:[-*+][ \t]|\d{1,2}[.)][ \t]|#|```|~~~|>|\||---|\*\*)")  # a block that a paragraph is not
_SENTENCE = re.compile(r"(?<=[.!?:])[ \t]+")
_WHOLE = re.compile(r"(?<=[.!?])[ \t]+")  # what ends a sentence with its colons in it
_BELOW = re.compile(r"(?:[ \t]+[^\s.!?]+){0,12}[ \t]*:(?:\*\*)?[ \t]*")  # what may follow an ask that ends its line
# What an approval begins with, past a `Yes,` or an `I`: it approves, or it only tells the agent to go on, `go` alone as
# the whole reply. `done`, `applied`, `switch` and the like say that he did or chose something, and are none.
_LETS_GO_ON = re.compile(r"(?:approve|authori[sz]e|allow|permit|proceed|go\s+ahead|yes|continue|resume|retry|restart|"
                         r"go\s+on|keep\s+going|/goal-resume)\b|go[.!]?\Z", re.IGNORECASE)
_PAST = re.compile(r"(?:yes,\s*)?(?:i\b\s*)?", re.IGNORECASE)
_CONFIRMS = re.compile(r"confirm(?:[ \t]+[0-9a-f]{6})+[.!]?\Z", re.IGNORECASE)
_WITH = re.compile(r"(?<![\w`/.])/goal-resume[ \t]+(?P<words>[^\s`].*)")
_SENDS = re.compile(r"[ \t]*(?:\*\*)?(?:\"(?P<a>[^\"\n]+)\"|\u201c(?P<b>[^\u201d\n]+)\u201d)")
_OR_LINE = re.compile(r"(?:\*\*)?or(?:,?[ \t]+[\w ]{0,40})?[:,]?(?:\*\*)?", re.IGNORECASE)
_COLON = re.compile(rf"(?:{_LINK}|(?:[ \t]+[A-Za-z\u2019']+){{0,6}})[ \t]*:[ \t]+", re.IGNORECASE)
_THEN = re.compile(r"[ \t]*,?[ \t]*(?:and[ \t]+)?then[ \t]+")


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
    tells none, asks only by offers, or suggests one that may not be typed as it stands, or more than REPLIES_MOST."""
    found = _asked(said)
    if all(found.values()):  # nothing asked, or offers alone
        return None
    out: list[str] = []
    for text in found:
        text = text[len(RESUME) + 1:].strip() if text.startswith(RESUME + " ") else text
        if text not in out:
            out.append(text)
    if len(out) > 1:
        out = [text for text in out if text != RESUME]  # the gateway resumes the goal itself
    if not 0 < len(out) <= REPLIES_MOST or not all(map(_typable, out)) or any(map(_unfinished, out)):
        return None
    return tuple(out)


def lets_go_on(text: str) -> bool:
    """Whether the reply `text` begins as one that approves or only tells the agent to go on (_LETS_GO_ON)."""
    return _LETS_GO_ON.match(_PAST.sub("", text, count=1)) is not None


def _approves(text: str) -> bool:
    """Whether `text` begins as an approval does: `lets_go_on`, or with a `yes` to whatever was asked."""
    return lets_go_on(text) or text[:3].lower() == "yes" and not text[3:4].isalnum()


def _approves_in_quotes(line: str, at: int) -> bool:
    """Whether what stands at `at` in `line` is, in double quotes, words that begin as an approval does."""
    found = _SENDS.match(line, at)
    return found is not None and _approves((found["a"] or found["b"]).strip())


def _unquoted(words: str) -> str | None:
    """The reply that `words` are with no quote around them: one sentence that begins as an approval does."""
    words = words.strip()
    return words if words and len(_WHOLE.split(words)) == 1 and not words.endswith((":", "?")) \
        and _approves(words) else None


def _paragraph(lines: list[str], number: int) -> str | None:
    """`_unquoted` of the one plain paragraph that stands from the line `number` on, blank lines passed over."""
    while number < len(lines) and not lines[number].strip():
        number += 1
    said = []
    while number < len(lines) and lines[number].strip():
        if _BLOCK.match(lines[number]):
            return None
        said.append(lines[number].strip())
        number += 1
    return _unquoted(" ".join(said))


def _resumes_with(line: str) -> str | None:
    """The words after `/goal-resume` in `line` where they are a reply (the module's 5): all of a line that it begins,
    else its sentence's."""
    found = _WITH.search(line)
    if found is None:
        return None
    words = found["words"].strip()
    words = words if not line[:found.start()].strip() else _WHOLE.split(words)[0]
    return words if _approves(words) or _CONFIRMS.match(words) else None


def _unfinished(text: str) -> bool:
    """Whether `text`, a reply, has a blank for John to fill in, outside code (_BLANK)."""
    return _BLANK.search(re.sub(r"`[^`]*`", "", text)) is not None


def _typable(text: str) -> bool:
    """Whether `text`, a reply, may be typed as it stands (the module's 5 and 6)."""
    return (bool(text) and len(text) <= REPLY_MOST and "\n" not in text and _cleaned(text) == text
            and (text == RESUME or not text.startswith(COMMANDS)) and not text.endswith("\\")
            and text.lower().strip(".!") not in _LEAVE)


def _cleaned(text: str) -> str:
    """`text` as a session's text is served (`shape.piask.served`): a reply that this changes is not typed, since the
    poll would show other words than the session's."""
    return sanitize(strip_ansi(text)).strip()


def _asked(said: str) -> dict[str, bool]:
    """Each reply that `said` asks for, in order, with whether every sentence that asks for it only offers it; none
    where an ask says that there are several and one was read."""
    lines = [line if len(line) <= LINE else "" for line in said[-TAIL:].split("\n")]
    found: dict[str, bool] = {}
    fence = _open_fence(said[:-TAIL]) if len(said) > TAIL else None
    for number, raw in enumerate(lines):
        shut = _FENCE.match(raw)
        words = None if _QUOTED.match(raw) else _resumes_with(raw)
        if words is not None and (fence is None or raw.lstrip().startswith(RESUME)):
            found[words] = False
        if fence is not None:  # inside a block of code, which only its own fence closes
            if shut and shut[1][0] == fence[0] and len(shut[1]) >= len(fence) and not shut[2]:
                fence = None
            continue
        if shut:
            fence = shut[1]
            continue
        if _QUOTED.match(raw):
            continue
        line, at, asked, offer, several, got = _unbolded(raw), 0, None, False, False, []
        for ask in _ASK.finditer(line):
            head = line[:ask.start()]
            if ask.start() < at or not (ask[0][:2].lower() in ("by", "wi") or _OPENS.search(head)):
                continue
            before = _ITEM.sub("", head, count=1)
            own = _WHOLE.split(before)[-1]  # its sentence, as far as the ask
            if own.count("`") % 2 or (own.count('"') + own.count("\u201c") + own.count("\u201d")) % 2 \
                    or _NOT.search(head) or (ask[0][:2].lower() in ("by", "wi") and _TOLD.match(own)):
                continue  # a quotation of an ask, one denied, or a report
            if ask[0].lower() in _BARE and line[ask.end():ask.end() + 1] == ":" and _LABEL.fullmatch(head) \
                    and line[ask.end() + 1:].strip() \
                    and not (ask[0].lower() == "send" and _approves_in_quotes(line, ask.end() + 1)):
                continue  # a field's label
            sentence = _SENTENCE.split(before)[-1]
            if _AWAY.match(sentence):
                continue  # words to be said somewhere else
            offer = bool(_OFFER.match(sentence) or _OFFER.match(own)) and RESUME not in line[ask.end():]
            got, end = _run(line[ask.end():], ask[0])
            asked = ask.end() + end
            at = max(at, asked if end else 0)
            quote = _QUOTE.search(line, ask.end())
            several = _CHOICE.search(line, ask.end(), len(line) if quote is None else quote.start()) is not None
            if several and len(got) == 1:
                return {}  # the others were not read
            for text in got:
                found[text] = found.get(text, True) and offer
        if asked is not None and _BELOW.fullmatch(line[asked:]):
            below = _below(lines, number + 1, several)
            if several and len(below) == 1:
                return {}
            for text in below:
                found[text] = found.get(text, True) and offer
            if not below and not got and not several:
                text = _paragraph(lines, number + 1)
                if text is not None:
                    found[text] = found.get(text, True) and offer
        elif asked is not None and not got and not several:
            colon = _COLON.match(line, asked)
            text = None if colon is None else _unquoted(line[colon.end():])
            if text is not None:
                found[text] = found.get(text, True) and offer
    return found


def _open_fence(said: str) -> str | None:
    """The fence of the block of code that stands open at the end of `said`, the part of a message before its tail."""
    fence = None
    for raw in said.split("\n"):
        shut = _FENCE.match(raw)
        if fence is None:
            fence = shut[1] if shut else None
        elif shut and shut[1][0] == fence[0] and len(shut[1]) >= len(fence) and not shut[2]:
            fence = None
    return fence


def _unbolded(line: str) -> str:
    """`line` with the bold marks off its asks: `**Reply:** "x"` reads as `Reply: "x"`; a quote in bold, which stands
    where a quote does after an ask, keeps its own."""
    out, at = "", 0
    for span in _BOLD.finditer(line):
        out += line[at:span.start()]
        at = span.end()
        asks = list(_ASK.finditer(out))
        quoted = asks and _JOINS.fullmatch(out[asks[-1].end():])  # it stands where a quote does
        out += span[1] if _ASK.search(span[1]) and not quoted else span[0]
    return out + line[at:]


def _text(found: re.Match[str], *, code: bool = True, bold: bool = True) -> str | None:
    """The words of the quote `found`; None where it is a name, a label or a command, and no reply."""
    kind, text = next((kind, value.strip()) for kind, value in found.groupdict().items() if value is not None)
    if kind == "bold" and (not bold or text.endswith(":")):
        return None
    inner = re.fullmatch(r"`([^`]+)`", text) if kind != "code" else None
    if inner:
        kind, text = "code", inner[1].strip()
    if kind == "code" and text != RESUME and not (len(text.split()) > 1 and code) \
            and text.lower().strip(".!") not in _ONE:
        return None
    return text if re.match(r"[\w(#@$`~]", text) or text == RESUME or text.startswith(RESUME + " ") else None


def _run(rest: str, verb: str) -> tuple[list[str], int]:
    """The replies that open `rest`, the words after an ask of `verb`: its quote and those that `or` joins to it; and
    where they end in `rest`, 0 for none."""
    out, at, quote = [], 0, _QUOTE.search(rest)
    if quote is None or quote.start() == 0 or not _JOINS.fullmatch(rest[:quote.start()]):
        return [], 0
    sends = verb.lower().startswith(("send", "type", "write"))
    if sends and re.match(r"[ \t]+me\b", rest) and ":" not in rest[:quote.start()]:
        return [], 0  # `send me **the log**`: something to give, and no words to send
    while quote is not None:
        text = _text(quote, code=not sends, bold=not verb.lower().startswith("send") or ":" in rest[:quote.start()])
        if text is None:
            break
        out.append(text)
        at = quote.end()
        following = _QUOTE.search(rest, at)
        listed = following is not None and rest[at:following.start()].strip() == "," \
            and re.search(r"\bor[ \t]+[\"\u201c`*']", rest[following.end():])
        joined = _next(rest, at, quote)
        if joined is not None:
            following = joined
        elif following is not None and not listed and not _OR.fullmatch(rest[at:following.start()]):
            then = _THEN.match(rest[at:]) if text == RESUME else None
            following = _QUOTE.match(rest, at + then.end()) if then else None
        quote = following
    if len(out) == 1 and out[0] != RESUME and _PART.match(rest[at:]):
        return [], at  # a part of a longer answer
    return out, at


def _next(rest: str, at: int, last: re.Match[str]) -> re.Match[str] | None:
    """The next reply after `at`, `last` being the one before it, with a few words between: the first quote in
    `last`'s own kind of marks, where a word or a mark of a list leads to it (_JOINED), passing over other marks and
    code that is no reply; or one in other marks, no code, that an `or` leads to (_ELSE)."""
    kind = rest[last.start():last.start() + 2] if rest[last.start()] == "*" else rest[last.start()]
    for one in _QUOTE.finditer(rest, at):
        if one.start() - at > _GLOSS:
            return None
        between = rest[at:one.start()]
        if rest.startswith(kind, one.start()):
            if kind == "`" and _text(one) is None:
                continue
            return one if _JOINED.search(between) else None
        if one["code"] is None and _ELSE.search(between):
            return one
    return None


def _blockquote(lines: list[str], number: int) -> tuple[str | None, int]:
    """The one paragraph of the blockquote at the line `number`, its soft breaks as spaces and its last line lazy;
    None for more than one paragraph; and the line after it."""
    said = []
    while number < len(lines) and lines[number].strip() \
            and (_QUOTED.match(lines[number]) or not _BLOCK.match(lines[number])):
        line = lines[number]
        said.append(_MARK.sub("", line, count=1).strip() if _QUOTED.match(line) else line.strip())
        number += 1
    while said and not said[-1]:
        said.pop()
    if not said or "" in said or any(_BLOCK.match(line) for line in said):
        return None, number
    return " ".join(said), number


def _below(lines: list[str], number: int, several: bool = False) -> list[str]:
    """The replies that stand from the line `number` on, under an ask that ended its line with a colon (the module's
    3): blockquotes, fenced blocks and lines of one quote, each joined to the one before by a line `or`; or one list.
    Where the ask said that there are `several`, blockquotes one after another are each a reply, and one of several
    lines, which may be as many replies, makes none."""
    out: list[str] = []
    while True:
        while number < len(lines) and not lines[number].strip():
            number += 1
        if number == len(lines):
            return out
        line = lines[number]
        fence = _FENCE.match(line)
        if _QUOTED.match(line):
            first = number
            text, number = _blockquote(lines, number)
            if text is None or (several and number - first > 1):
                return []
            out.append(text)
        elif fence:
            shut = next((one for one in range(number + 1, len(lines)) if lines[one].strip() == fence[1]), None)
            inside = [] if shut is None or fence[2].lower() not in _INFO \
                else [one.strip() for one in lines[number + 1:shut] if one.strip()]
            if len(inside) != 1 or len(inside[0].split()) < 2:
                return out
            out.append(inside[0])
            number = shut + 1
        elif _ITEM.match(line) and not out:
            while number < len(lines) and _ITEM.match(lines[number]):
                rest = " " + lines[number][_ITEM.match(lines[number]).end():]
                quote = _QUOTE.match(rest, 1)
                if quote is not None and quote["bold"] is None:
                    out += _run(rest, "reply")[0]
                number += 1
                while number < len(lines) and (not lines[number].strip() or lines[number][:1] in " \t") \
                        and not _ITEM.match(lines[number]):
                    number += 1
            return out
        else:
            quote = _QUOTE.match(line.strip())
            text = None if quote is None or line.strip()[quote.end():].strip(" .!") else _text(quote)
            if text is None:
                return out
            out.append(text)
            number += 1
        while number < len(lines) and not lines[number].strip():
            number += 1
        if number == len(lines):
            return out
        if several and _QUOTED.match(lines[number]):
            continue
        if not _OR_LINE.fullmatch(lines[number].strip()):
            return out
        number += 1
