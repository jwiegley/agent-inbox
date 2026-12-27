"""The chats of sessions and of conductors, and what a prose message asks (design §7 and §6.3; contracts C1.2).

A chat is one item for each agent-deck session, `chat:<session>` (§7.1). `shape_conductor_chat` makes the chat that opens
a steward's or a conductor's session to John by the conductor route (§7.8), and `shape_session_chat` the chat of any
other session (the coordinator's ruling 1 of phase 2A); the messages of the direct route, which the wire names
`conductor`, are its executor's (`executors.conductor`). Until CC-276 the questions that the director bound as
discussions filled a chat too, from the director's store; what the gateway stored of them stays in the history.

The shapers read no stored state: a chat that John closed, or that was answered in the pane, comes back when its newest
agent message does (§7.3, C1.4), and the engine keeps the lifecycle. The session's title and `substate_detail` are
sanitized here before they are shaped (§12.2 item 2, C0.4). Neither is pane text, so neither passes through
`strip_ansi`.
"""
import re

from agent_inbox.ids import SESSION_ID, STEWARD
from agent_inbox.model import blank_item
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.stewards import StewardFiles
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.common import asker_block, chat_block, names_terminal
from agent_inbox.shape.escapes import route_escape
from agent_inbox.vocab import ANSWER_IN_PANE

RETENTION_S = 30 * 86400  # §12.9: item content is kept 30 days

# §6.3, as the coordinator ruled on Task 22. A prose message breaks, whatever its punctuation, at a blank line, before a
# list item (`- `, `* `, `+ `, `<n>. `) and before a blockquote, and around a heading and a table row, each of which is
# a line of its own; within what is left, after a `.`, `!` or `?` that white space follows, with the closing emphasis
# and quote characters between them, which stay with the sentence they close. A sentence is a question when it ends in
# `?` seen through those closers. The lines from a fence to the fence that closes it are code, and hold no sentence
# (the coordinator's ruling on Task 25c).
_CLOSERS = "*_\"')»"
_SENTENCE_END = re.compile(rf"[.!?][{re.escape(_CLOSERS)}]*(?=\s)")
# A period that ends no sentence (M9 of the whole-branch review): an abbreviation's, compared without its case
# (`e.g.`), and the last of a token whose periods join letters or digits (`v1.2.`) unless the next word begins with a
# capital (`_ends_sentence`); each word is read without the brackets, quotes and emphasis that may open it.
_ABBREVIATIONS = ("e.g", "i.e", "etc", "vs", "cf", "dr", "mr", "mrs", "ms")
_DOTTED = re.compile(r"\w+(?:\.\w+)+")
_OPENERS = "([{\"'*_«"
_LIST_ITEM = re.compile(r"[ \t]*(?:[-*+]|[0-9]+\.)[ \t]")
_ONE_LINE = re.compile(r"[ \t]*(?:#{1,6}(?:[ \t]|$)|\|)")  # a heading or a table row
_FENCE = re.compile(r"[ \t]*```")
_QUOTED = re.compile(r"[ \t]*>")
_QUOTE_MARKS = re.compile(r"^[ \t]*(?:>[ \t]?)+", re.MULTILINE)  # a blockquote's markers, at the start of each line
_MARKER = re.compile(r"\A(?:[-*+]|#{1,6})[ \t]+")  # a list item's or a heading's marker, which no ask keeps
_OPENING_EMPHASIS = re.compile(r"^[*_]+(?=\S)")
_CLOSING_EMPHASIS = re.compile(r"(?<=\S)[*_]+$")
# §7.2's loose rule for a yes/no question: an ask that starts with one of these, in any case, as whole words with a run
# of white space between them.
_YES_NO_OPENERS = ("Shall I", "Should I", "Do you want", "Would you like", "Can I", "May I", "Is it okay", "Proceed")
_LOOSE_YES_NO = re.compile("(?:" + "|".join(r"\s+".join(map(re.escape, opener.split())) for opener in _YES_NO_OPENERS)
                           + r")\b", re.IGNORECASE)


def _blocks(text: str) -> list[tuple[int, str]]:
    """`text` cut where a prose message breaks whatever its punctuation, each block with where it starts in `text`: at a
    blank line; before a list item and before a blockquote that follows a line outside it; and before and after a
    heading and a table row. A fence, and every line up to the fence that closes it, or to the end where none does, is
    code and in no block. A block's lines follow one another in `text`, so the block is `text` from where it starts."""
    blocks: list[list[tuple[int, str]]] = [[]]
    fenced, start = False, 0
    for line in text.split("\n"):
        at, start = start, start + len(line) + 1
        if _FENCE.match(line):
            fenced = not fenced
            blocks.append([])
            continue
        if fenced:
            continue
        if not line.strip():
            blocks.append([])
            continue
        alone = _ONE_LINE.match(line) is not None
        quote = _QUOTED.match(line) is not None and not (blocks[-1] and _QUOTED.match(blocks[-1][-1][1]))
        if alone or quote or _LIST_ITEM.match(line):
            blocks.append([])
        blocks[-1].append((at, line))
        if alone:
            blocks.append([])
    return [(lines[0][0], "\n".join(line for _, line in lines)) for lines in blocks if lines]


def _sentences(block: str) -> list[tuple[int, str]]:
    """`block`'s sentences, each trimmed, with where each starts in `block`: it breaks after each `.`, `!` or `?` that
    white space follows, closing characters and all, so a `?` inside a word or a URL ends none, but for a period that
    ends an abbreviation or a dotted token (`_ends_sentence`)."""
    cuts = [0, *(end.end() for end in _SENTENCE_END.finditer(block) if _ends_sentence(block, end)), len(block)]
    found = []
    for start, end in zip(cuts, cuts[1:]):
        piece = block[start:end]
        if sentence := piece.strip():
            found.append((start + len(piece) - len(piece.lstrip()), sentence))
    return found


def _ends_sentence(block: str, end: re.Match[str]) -> bool:
    """Whether the mark that `end` found in `block` (`_SENTENCE_END`) ends a sentence: a `!` or a `?` does, and a
    period does unless it ends one of `_ABBREVIATIONS`, as `e.g.` and `Dr.` do; the last period of a token whose
    periods join letters or digits, a file name's, a version's, a domain's or a decimal's, ends one only when the next
    word begins with a capital, so that `README.md. Shall I commit?` is two sentences and `v1.2. now` and `U.S. builds`
    one each (M9 of the whole-branch review, and the residual round's ruling on its dotted tokens). Each word is read
    without the brackets, quotes and emphasis that may open it."""
    at = end.start()
    if block[at] != ".":
        return True
    words = block[:at].split()
    word = words[-1].lstrip(_OPENERS) if words else ""
    if word.lower() in _ABBREVIATIONS:
        return False
    if not _DOTTED.fullmatch(word):
        return True
    following = block[end.end():].split(maxsplit=1)
    return bool(following) and following[0].lstrip(_OPENERS)[:1].isupper()


def _ask_at(text: str | None) -> tuple[str, int, int] | None:
    """The ask of a prose message (`prose_parts`), and where its sentence starts and ends in `text`; None for no text,
    and for a text with no question sentence."""
    if not text:
        return None
    found = [(at + start, sentence) for at, block in _blocks(text) for start, sentence in _sentences(block)]
    for start, sentence in reversed(found):
        if sentence.rstrip(_CLOSERS).endswith("?"):
            bare = _MARKER.sub("", _QUOTE_MARKS.sub("", sentence).strip())
            return _CLOSING_EMPHASIS.sub("", _OPENING_EMPHASIS.sub("", bare)), start, start + len(sentence)
    return None


def prose_parts(text: str | None) -> tuple[str | None, str | None]:
    """The ask of a prose message and everything before it, its context (§6.3; the coordinator's rulings on Tasks 22
    and 25c). The ask is the message's last sentence that ends in `?`, the `?` seen through closing emphasis and quote
    characters, which need not be the message's last sentence. A sentence never reaches back past a blank line, a list
    item, a blockquote's start, a heading or a table row, so a plan, a list or a heading before the question is no part
    of it, and none is taken from inside a code fence. The ask is the sentence as it was written, but for the
    blockquote's markers on its lines, a list item's or a heading's marker, and the emphasis that opens and closes it.
    Its context is the text before its sentence, trimmed, None where nothing comes before it. (None, None) for no text,
    and for a text with no such sentence."""
    found = _ask_at(text)
    if found is None:
        return None, None
    ask, start, _ = found
    return ask, text[:start].strip() or None


def around_ask(text: str | None) -> str | None:
    """The words of a prose message that its risk reads beside its ask, as its context (§6.3, §4.6): the message with
    the ask's sentence removed, what stands before it and what stands after it, trimmed, None where nothing does, so
    that no word after the ask goes unread (M8 of the whole-branch review); the whole message where it asks nothing;
    None for no text. What an item serves as its context is not this."""
    found = _ask_at(text)
    if found is None:
        return text or None
    _, start, end = found
    return "\n".join(part for part in (text[:start].strip(), text[end:].strip()) if part) or None


def prose_ask(text: str | None) -> str | None:
    """The ask of a prose message (`prose_parts`); the rest of the message is its context. None for no text, and for a
    text with no question sentence."""
    return prose_parts(text)[0]


def quick_replies(ask: str | None) -> list[str]:
    """The chips of a chat (§7.2): `["Yes", "No"]` when the ask, as `prose_ask` finds it, starts, in any case, with
    `Shall I`, `Should I`, `Do you want`, `Would you like`, `Can I`, `May I`, `Is it okay` or `Proceed`, as whole
    words; else `[]`."""
    return ["Yes", "No"] if ask and _LOOSE_YES_NO.match(ask) else []


def _live_line(session: Session | None) -> str | None:
    """C1.2's `live_line`: agent-deck's `substate_detail`, sanitized, while the session's status is `running`, else
    None."""
    if session is None or session.status != "running" or not session.substate_detail:
        return None
    return sanitize(session.substate_detail) or None


@names_terminal
def shape_session_chat(session_id: str, session: Session | None, *, host: str,
                       positron_hosts: tuple[str, ...]) -> dict:
    """The `chat:` item of the session `session_id` that a call opens when the store holds none and the session is no
    conductor's (C3.4; the coordinator's ruling 1 of phase 2A), all of it but `seq`, `rev`, `display_digest` and
    `tag`, which the store fills: source `conductor`, the wire's name for the gateway's direct route, its `route`
    C1.2's: `conductor`, that route, while `session`, the catalog's row, is given, else `pane`, no route for John's
    text; and `escapes.chat` that route's (`escapes.route_escape`). The asker is its row, sanitized (`asker_block`), named by `session_id` always, on `host`. The chat has
    no message yet, so no ask and no chips, and it is John's turn. A `pane` route is marked as a native menu is. A chat on a Positron session is Positron's, and a session the catalog lacks
    counts as Positron (`is_positron`). `since` is left None, as `shape_conductor_chat` leaves it, for the caller to
    set (`executors.conductor.empty`). A session id outside C0.5 is a ValueError."""
    if not SESSION_ID.fullmatch(session_id):
        raise ValueError("a chat's id is C0.5's chat:<session>")
    item = blank_item(f"chat:{session_id}", "chat", "conductor", host)
    item["asker"].update(asker_block(session), session_id=session_id)
    item["positron"] = is_positron(session, host, positron_hosts)
    route = "pane" if session is None else "conductor"
    item["escapes"]["chat"] = route_escape(route)
    item["chat"] = chat_block(session_id, route, turn="john", live_line=_live_line(session),
                              quick_replies=[], last_agent_at=None)
    if route == "pane":
        item["marks"]["needs_pane"] = ANSWER_IN_PANE
    return item


@names_terminal
def shape_conductor_chat(name: str, session: Session, *, steward: StewardFiles | None) -> dict:
    """The `chat:` item that opens the session of conductor `name` to John by the conductor route (§7.8), all of it but
    `seq`, `rev`, `display_digest` and `tag`, which the store fills. `steward` is the steward's files, None for a
    conductor that is none or one whose files were not read.

    The chat has no ask yet, and it is John's turn. A steward is shown
    under its own name (C1.2), its topic is its channel, sanitized as every served string is, since a channel name can
    hold what the sanitizer masks (as `shape_steward_question` serves it), and the app pins the steward's questions in
    its chat by `asker.steward`, which is its name whenever `name` is one (C0.5), files read or not; any other conductor
    is shown by its session's title, else by its name. The chat is Positron's by the session's group, as §13.13 says of
    any item: a Positron group, and a row that names no group, which the gateway cannot tell apart from one (the
    coordinator's ruling on Task 22); by the group alone, since no Positron-only host is named here and a conductor is a
    session of hera's own. `since` is left None: the chat has no agent message yet and the shaper no clock, so the
    caller sets `since` before the item is stored, as C1.1 asks (`executors.conductor.new_chat`). The messages of the
    route, which a send and its matched reply make, are its executor's (`executors.conductor`). A session id outside
    C0.5 is a ValueError."""
    if not SESSION_ID.fullmatch(session.id):
        raise ValueError("a chat's id is C0.5's chat:<session>")
    conductor = sanitize(name)
    steward_name = conductor if STEWARD.fullmatch(conductor) else None
    item = blank_item(f"chat:{session.id}", "chat", "conductor", session.host)
    title = steward_name or (sanitize(session.title) if session.title else None) or conductor
    item["asker"].update(asker_block(session))
    item["asker"].update(title=title, conductor=conductor, steward=steward_name,
                         topic=None if steward is None or steward.channel is None else sanitize(steward.channel))
    item["positron"] = is_positron(session, session.host, ())
    item["escapes"]["chat"] = {"enabled": True, "via": "conductor", "reason": None}
    item["chat"] = chat_block(session.id, "conductor", turn="john", live_line=_live_line(session),
                              quick_replies=[], last_agent_at=None)
    return item
