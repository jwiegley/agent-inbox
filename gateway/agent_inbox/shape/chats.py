"""Chats from discussions and from conductors, and the messages of a discussion chat (design §7 and §6.3; contracts
C1.2, C2.2, C8.3, C8.4 and C11.4).

A chat is one item for each agent-deck session, `chat:<session>` (§7.1). `shape_discussion_chat` makes the chat of a
session whose long-form questions the director bound as discussions, and the messages that fill it: each discussion's
opening question, John's turns, and the replies that the bridge's worker matched to them (§7.4 and §7.5). The gateway
never sends a discussion turn itself, so such a chat is read from the discussion store alone, and each of its messages
is named by exactly one source key, `disc:<discussion>`, `turn:<event>` or `reply:<event>`, by which the store upserts
it (Task 5). While the approved copy carries the marker `handover` (C8.9), the chat also holds the session's later
messages and the messages shown after a hold, the director's rows that Discord holds the posts of, each under the
source key `later:<discussion>:<digest>` or `shown:<discussion>:<digest>` (C8.3, "Later messages and messages shown
after a hold"; `row_messages`). `shape_conductor_chat` makes the chat that opens a steward's or a conductor's session
to John by the conductor route (§7.8), which has no discussion and no turn row, and `shape_session_chat` the chat of
any other session that a call opens, by the route C1.2's rule gives it (the coordinator's ruling 1 of phase 2A); the
messages of the direct route, which the wire names `conductor`, are its executor's (`executors.conductor`).

The shapers read no stored state: a chat that John closed, or that was answered in the pane, comes back when its newest
agent message does (§7.3, C1.4), and the engine keeps the lifecycle. What a session or John wrote is sanitized here,
before it is shaped, read or assessed (§12.2 item 2, C0.4): the discussion's context and location, each turn's body and
result, and the session's title and `substate_detail`. None of it is pane text, so none passes through `strip_ansi`. A
message's format is set here, `markdown` for the agent's and `plain` for John's, and is not left to `blank_message`'s
default.
"""
import hashlib
import re

from agent_inbox.clock import ts
from agent_inbox.ids import DEVICE_ID, SESSION_ID, STEWARD, UUID4
from agent_inbox.model import blank_item, blank_message
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.discussions import Discussion, Row, Turn
from agent_inbox.readers.scanstate import host_of
from agent_inbox.readers.stewards import StewardFiles
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.common import asker_block, chat_block, names_terminal
from agent_inbox.shape.escapes import route_escape
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import ANSWER_IN_PANE, DELIVERY, line

WAIT_SHOWN_S = 60  # C2.2: a received turn is `waiting`, not `saved`, once it is this old and a wait is recorded
NOT_PICKED_UP_S = 120  # C2.2: a received turn older than this, with no worker tick this recent, is not picked up
RETENTION_S = 30 * 86400  # §12.9: item content is kept 30 days; a turn older than that is never registered

# C8.3's turn states, as John's turn sees them. While a turn is in the first set the session still owes its reply; in
# the second it has given it. `notice` is a turn the session has answered whose Discord notice is still to post, and the
# gateway reads it exactly as `done` (C8.3). A `held` turn is in neither: it waits for John to look at it (§7.6).
_UNFINISHED = ("received", "submitting", "waiting")
_ANSWERED = ("ready", "done", "notice")
# The discussion states R2's submit accepts (C8.4): the states a chat is bound in, with `new` while the director moves
# the discussion to a thread (`binds`)
BINDABLE = ("opening", "active")
_WAITS = ("queue-prior", "queue-source", "queue-editor")  # the reasons R2 records for a received turn that waits (C8.4)
_HOLDS = {"not-sent": "held_unsent", "uncertain": "held_uncertain", "no-reply": "held_no_reply"}  # R2's hold reasons
# A hold that followed a send, as the director counts one (`held_before(sent=True)`; C8.4): a turn in one of these
# states whose `hold` is not `_NEVER_SENT`, one with no kind on its row among them. `notice` is here the state of a
# Discord turn's hold whose notice is still to post, which the director counts with the held ones.
_HOLD_STATES = ("held", "notice")
_NEVER_SENT = "not-sent"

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
# A turn's event (C8.4): a Discord message id is all digits; the app's is `app:<device>:<message id>`, or from a
# notification `app:ha:<iphone|watch>:<message id>`, the message id a lowercase version 4 UUID.
_DISCORD_EVENT = re.compile(r"[0-9]+")
_APP_EVENT = re.compile(rf"app:(?:({DEVICE_ID.pattern})|ha:(?:iphone|watch)):({UUID4.pattern})")
_ROW_DIGEST = re.compile(r"[0-9a-f]{16}")  # C8.3: the digest of a later or a shown message's row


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


def age_text(seconds: float) -> str:
    """An age as C11.4's `{age}` prints it: whole minutes below an hour (`12 min`), else hours and minutes (`2 h 5 min`,
    `1 h 0 min`). A negative age, which a clock that is behind makes, is `0 min`."""
    minutes = max(0, int(seconds // 60))
    return f"{minutes} min" if minutes < 60 else f"{minutes // 60} h {minutes % 60} min"


def delivery_of(turn: Turn, now: float, tz: str, *, remote_unproven: bool = False, session: Session | None = None,
                absent: bool = False) -> dict:
    """C2.2's Delivery of John's message from R2's row of its turn, with the line of C11.4. Every key is there: `state`,
    `wait` (R2's reason, while the state is `waiting`), `line` (None for `replied`, which has none), `hold_id` and
    `due_at` (the gateway's own hold, which a turn row does not know), `saved_at`, `sent_at` (None until the send
    returned), `replied_at` (None: C8.4 records no completion time) and `resend`. `session` is the catalog's row for
    the turn's session, None when the catalog lacks it, and `absent` says that the last two listings of the session's
    host that the catalog got lacked it, its last listing among them, so that it is gone from the host: one listing
    alone may predate the session, or have a row of it that did not parse (the coordinator's ruling on Task 25c).

    A `received` turn is tested in this order. It is `session_stopped` when the catalog lists its session as
    `stopped`, or when it is `absent` (§7.6, the coordinator's ruling on Task 22): nothing was sent and nothing is
    offered again, and the line's time is the session's last activity, else the turn's `created`, since the catalog
    keeps no time of the stop. It is `not_picked_up` when it is older than 120 s and the worker's last tick that
    recorded a wait, `wait_at`, is absent or 120 s old or more. It is `waiting` when a wait that R2 records is set
    and the turn is 60 s old or more, its age counted from `created`; the line of `queue-source` carries that age.
    Otherwise it is `saved`. The other states map one to one: `submitting` is `sending`; `waiting`, the turn sent and
    awaiting its completion, is `sent`, whose line says `outcome may be unconfirmed` while `remote_unproven`, but
    `session_stopped`, `Session stopped {time}; sent; no reply`, when its session is stopped or `absent` as a
    received turn's is, its time the session's last activity, else the turn's send (M7 and M49 of the whole-branch
    review); `ready`, `done` and `notice` are `replied`; and `held` maps by its `hold`. A `held` turn from before R2
    has no `hold`, and a hold or a state that R2 and C8.3 do not list is not understood either: each reads
    `held_uncertain`, the line that tells John to check the session and never offers a resend. The sent line's time
    is the turn's `sent_at`, else, for a row that `reconcile()` moved without a send or one sent before R2, its
    `created`."""
    age = now - turn.created
    variant = None
    stopped = session.status == "stopped" if session is not None else absent
    if turn.state == "received":
        beating = turn.wait_at is not None and now - turn.wait_at < NOT_PICKED_UP_S  # the worker is on the turn
        if stopped:
            state, variant = "session_stopped", "not-sent"
        elif age > NOT_PICKED_UP_S and not beating:
            state = "not_picked_up"
        elif turn.wait in _WAITS and age >= WAIT_SHOWN_S:
            state, variant = "waiting", turn.wait
        else:
            state = "saved"
    elif turn.state == "submitting":
        state = "sending"
    elif turn.state == "waiting":
        if stopped:  # sent, and its session gone before it answered: no reply will come (M7, M49)
            state, variant = "session_stopped", "sent"
        else:
            state, variant = "sent", "remote-unproven" if remote_unproven else "discussion"
    elif turn.state in _ANSWERED:
        state = "replied"
    else:
        state = _HOLDS.get(turn.hold, "held_uncertain")
    template = DELIVERY.get((state, variant))
    sent = turn.created if turn.sent_at is None else turn.sent_at
    gone = (session.last_activity_at if session is not None and session.last_activity_at is not None
            else sent if variant == "sent" else turn.created)
    return {"state": state, "wait": variant if state == "waiting" else None,
            "line": None if template is None else line(template, tz, age=age_text(age), time_s=ts(sent),
                                                       time=ts(gone)),
            "hold_id": None, "due_at": None, "saved_at": ts(turn.created),
            "sent_at": None if turn.sent_at is None else ts(turn.sent_at), "replied_at": None,
            "resend": state == "held_unsent"}


def _origin(event: str) -> tuple[str | None, str | None, str | None]:
    """`(via, device_id, message_id)` of John's message by its turn's event (C8.4): `discord` for a Discord message id;
    `app` for the app's `app:<device>:<message id>`, with the device and the message id; `ha` for a notification's
    `app:ha:<iphone|watch>:<message id>`, with the message id. An event that starts `app:` but is in no such form is
    still the app's, with no id taken from it, since no id may be made of what is not one (C0.5); the store gives such a
    message its own. Any other event has no origin."""
    if _DISCORD_EVENT.fullmatch(event):
        return "discord", None, None
    if app := _APP_EVENT.fullmatch(event):
        return ("app" if app[1] else "ha"), app[1], app[2]
    return ("app" if event.startswith("app:") else None), None, None


def _agent_message(chat_id: str, at: float, text: str, discussion: str) -> dict:
    """The agent's message of `text`, sanitized already, at `at` and of `discussion`, rendered as Markdown (§7.2), with
    the question it ends with as its ask."""
    message = blank_message(chat_id, None, "agent", ts(at))
    message.update(text=text, format="markdown", ask=prose_ask(text), binding=discussion)
    return message


def _john_message(chat_id: str, turn: Turn, text: str, delivery: dict) -> dict:
    """John's message of `turn`, its `text` sanitized already, as he typed it (plain), with its delivery. The gateway
    makes no message id for it, but takes the app's from the event, the part John's device made."""
    via, device_id, message_id = _origin(turn.event)
    message = blank_message(chat_id, message_id, "john", ts(turn.created))
    message.update(via=via, device_id=device_id, text=text, format="plain", binding=turn.discussion, delivery=delivery)
    return message


def _reply_text(turn: Turn) -> str:
    """The agent's reply that `turn` makes, sanitized: its result once it is `ready`, `done` or `notice`; "" while it
    is in any other state, and for a result that is empty or blank once sanitized, which makes no message."""
    text = sanitize(turn.result) if turn.state in _ANSWERED and turn.result else ""
    return text if text.strip() else ""


def _reply_at(turn: Turn) -> float:
    """When the reply of `turn` is: its send, else, for a row without one, its making, since C8.4 records no
    completion time."""
    return turn.created if turn.sent_at is None else turn.sent_at


def _folded(text: str) -> str:
    """`text` with each run of white space one space and none at its ends, as the director compares a message's
    words (C8.4)."""
    return " ".join(text.split())


def shown_digest(event: str, context: str) -> str:
    """The digest that the director gives the message it shows for the hold of the turn `event`, whose words are
    `context` as the director wrote them (`show_current`; C8.3): the first 16 hex characters of SHA-256 over the
    event, a line feed and the words, in UTF-8. A `shown` row's `digest` is that of the turn it was shown for, so the
    row of a hold is known by it, and by nothing else that the store keeps."""
    return hashlib.sha256(f"{event}\n{context}".encode()).hexdigest()[:16]


def row_messages(discussion: Discussion, turns: list[Turn], now: float) -> list[Row]:
    """The rows of `discussion` that make a message of its chat, oldest first (C8.3, "Later messages and messages
    shown after a hold"); `turns` are that discussion's, of any age, and a turn of another is not read.

    A row counts while Discord holds every part of its post (`posted`) and its digest is 16 lowercase hex, any
    other naming no message; and one older than the 30 days a turn is registered for makes none. Each `later` row
    that counts makes one. A `shown` row that counts makes none where its `request` is that of the message before
    it and its `context` has, white space folded, that message's words: the session's current message after a hold
    is most often the chat's last again. The message before it is the newest, at or before the row's `created`,
    among the discussion's opening (at its `created`, under its request), each reply that the shaper makes of
    `turns` (at its send, under its turn's request), each `later` row that counts, and each `shown` row before it
    that made a message; of two at one time, the one that the chat lists last, as the chat's own newest message is
    taken (`shape_discussion_chat`). It is judged whatever its age: `turns` are not cut at the 30 days, nor are the
    rows that stand before a shown one, since the message that a row repeats is always older than the row, and a
    row judged against the last 30 days alone would cease to be equal, and so become a message, once the reply it
    repeats had passed them (S3 of phase 2E's whole-branch review); the 30 days cut only what is returned. Where
    no shown row that counts is inside the 30 days, none can be returned, one past them being only ever the message
    before a later shown row, so the later rows inside them are returned and no reply is read: the engine reads a
    discussion's rows at every tick once it is past its 30 days, and a reply is sanitized to be read. The
    texts are compared as the director wrote them, before the sanitizer, as the director itself compares them
    (C8.4). Only `shown` rows collapse, and only onto a message of the discussion's own, the director's: the
    director records no later message that repeats an opening or a reply, and a message that the chat holds from
    another source, a prose page's or a direct-route reply's, is not read here (ruling 7). A shown row that made a
    message because the later row it repeats was not yet posted keeps its message in the store when that row's
    post is done, so both then stand in the chat: accepted, the store dropping no message.

    A row counts by its post where its discussion now stands, and a shown row there collapses onto no opening and
    no reply that does not stand in the discussion's thread (`Discussion.elsewhere`; C8.3, "A discussion moved to
    a thread"), one posted in another channel or one whose post in the thread Discord does not hold yet: the
    director moves a discussion from the main channel to a thread and counts a question by its post in the thread
    alone, so the message shown there after a hold is the one that a reply can be put to, whatever it repeats, and
    it makes its message for Send again to name.

    And a shown row always makes its message, whatever it repeats, where it is the message shown for a hold that
    followed a send, the recovery post (C8.3, "The message shown for a hold after a send always joins the chat"):
    its `digest` is `shown_digest` of its own words and the event of a turn of the discussion, among `turns`, that
    is `held`, or `notice`, with a `hold` other than `not-sent`, as the director counts such a hold. After that hold
    the director types a reply from the inbox only where it names that message or a newer one (C8.4), so the chat
    must hold it for the app to draw and name. A hold before which nothing was typed keeps the rule above: its
    shown row makes none where it repeats the message before it. The recovery post that made its message is the
    message before each shown row after it, as every shown row that made one is."""
    cutoff = now - RETENTION_S
    counted = [row for row in discussion.rows if row.posted and _ROW_DIGEST.fullmatch(row.digest)]
    if not any(row.kind == "shown" and row.created >= cutoff for row in counted):  # no reply is sanitized for it
        return [row for row in counted if row.kind == "later" and row.created >= cutoff]
    replies = sorted((t for t in turns if t.discussion == discussion.id and _reply_text(t)),
                     key=lambda t: (t.created, t.event))
    sent_holds = [t.event for t in turns
                  if t.discussion == discussion.id and t.state in _HOLD_STATES and t.hold != _NEVER_SENT]
    # Each message that the chat shows of the discussion, in the chat's order, a shown row's joining as it is made:
    # (its time, its request, its words as the director wrote them, the director's name of an opening or an answer).
    before = [(discussion.created, discussion.request, discussion.context, f"opening:{discussion.id}"),
              *((_reply_at(t), t.request, t.result, f"answer:{t.event}") for t in replies),
              *((row.created, row.request, row.context, None) for row in counted if row.kind == "later")]
    made = []
    for row in counted:  # oldest first, so a shown row that made a message stands before each one after it
        if row.kind == "shown":
            earlier = sorted((entry for entry in before if entry[0] <= row.created), key=lambda entry: entry[0])
            if earlier:
                _, request, words, name = earlier[-1]  # the stable sort leaves the last of equal times last
                if (request == row.request and _folded(words) == _folded(row.context)
                        and name not in discussion.elsewhere
                        and not any(shown_digest(event, row.context) == row.digest for event in sent_holds)):
                    continue
            before.append((row.created, row.request, row.context, None))
        made.append(row)
    return [row for row in made if row.created >= cutoff]


def _live_line(session: Session | None) -> str | None:
    """C1.2's `live_line`: agent-deck's `substate_detail`, sanitized, while the session's status is `running`, else
    None."""
    if session is None or session.status != "running" or not session.substate_detail:
        return None
    return sanitize(session.substate_detail) or None


def binds(discussion: Discussion) -> bool:
    """Whether `discussion` binds its session's chat (C1.2): it is `opening` or `active`, the states that R2's
    submit accepts; or it is `new` because the director is moving it from the main channel to a thread
    (`Discussion.moving`; C8.3, "A discussion moved to a thread"). Such a discussion may hold turns that are not
    settled, and is `new` only until its thread's creation is claimed: its chat stays bound, so that a reply
    written meanwhile is the discussion's, which R2 refuses as `discussion_inactive` and which reads Not sent, and
    is never typed by the direct route beside the director's own writer (C8.6). Any other discussion that is `new`
    was never published, and binds nothing."""
    return discussion.state in BINDABLE or discussion.moving


def newest_binding(discussions: list[Discussion]) -> Discussion | None:
    """The discussion that John's text goes to, C1.2's `chat.binding`: the newest of `discussions` that binds the
    chat (`binds`), by creation and then by id: one in state `opening` or `active`, the states that R2's submit
    accepts, or one that is `new` while the director moves it to a thread; any other that is `new` is never bound.
    None for none."""
    bindable = [d for d in discussions if binds(d)]
    return max(bindable, key=lambda d: (d.created, d.id)) if bindable else None


def chat_route(binding: str | None, listed: bool) -> str:
    """C1.2's `chat.route`: `discussion` while the chat holds an active discussion binding, else `conductor`, the
    gateway's direct route, while the catalog lists the session, else `pane`, no text path."""
    if binding is not None:
        return "discussion"
    return "conductor" if listed else "pane"


@names_terminal
def shape_discussion_chat(session_id: str, discussions: list[Discussion], turns: list[Turn], *, session: Session | None,
                          positron_hosts: tuple[str, ...], tz: str, now: float, remote_unproven: bool = False,
                          absent_from: frozenset[str] = frozenset(),
                          handover: bool = False) -> tuple[dict, list[tuple[str, dict]]]:
    """The `chat:` item of a session, all of it but `seq`, `rev`, `display_digest` and `tag`, which the store fills, and
    its messages as `(source key, message)` pairs.

    `discussions` are the session's, in any state, and `turns` those of their turns; a turn of another discussion, and a
    turn older than the 30-day cutoff, is left out. `session` is the catalog's row, None when it lacks one, and
    `remote_unproven` says that delivery to remote hosts is not yet proven, which holds for the chat of a remote
    session, by the catalog's row and, with none, by a location that is not `local/` (§7.4 step 7). `absent_from` are
    the hosts whose last two listings that the catalog got, its last listing among them, lacked the session, as the
    engine counts them: a saved turn of a session that the catalog lists `stopped`, or that is absent from the chat's
    host, reads `session_stopped` (`delivery_of`). A session id outside C0.5 is a ValueError, and so is a chat with no
    discussion.

    The messages are each discussion's opening question, oldest first (`disc:<id>`), then each turn in the order it was
    made: John's text (`turn:<event>`) and, once the turn is `ready`, `done` or `notice` and has a result, the result as
    the agent's reply (`reply:<event>`). A reply is at its turn's `sent_at`, else its `created`, since C8.4 records no
    completion time; an opening question is at its discussion's `created`. With `handover`, which says that the
    approved copy carries the marker of that name (C8.9), the session's later messages and the messages shown after
    a hold follow them (C8.3, "Later messages and messages shown after a hold"): each row of a discussion that makes
    a message (`row_messages`) is one agent message of its discussion, its text the row's `context`, sanitized, at
    the row's `created`, under the source key `later:<discussion>:<digest>` or `shown:<discussion>:<digest>`.
    Without it no row is shown. `since` and `chat.last_agent_at` are the newest agent message's time, among
    openings, replies and those rows' messages, and the item's `ask` that message's ask, from which the chips come:
    the newest of what the discussion store holds, which is all that a shaper reads. A chat may hold a newer
    message of another source, and while the copy carries the marker the engine stores the chat reading from that
    one (`engine._reading_newest`).
    The risk is `assess` over that ask, no options and no command, with the message as its context but for the ask's
    sentence, what stands before it and after it, the whole message where it asks nothing (`around_ask`; §6.3, §4.6,
    C1.2; the coordinator's ruling on Task 25c, and M8 of the whole-branch review).

    `chat.binding` is the newest discussion in state `opening` or `active`, the states that R2's submit accepts
    (`newest_binding`); one that is `new` fills the chat but is never bound, unless it is `new` because the director
    is moving it to a thread (`binds`). The route is C1.2's rule (`chat_route`):
    `discussion` while a discussion is bound; else `conductor`, the direct route, while `session`, the catalog's row,
    is given; else `pane`, no route for John's text, so that a message gets 422 `needs_pane` (C3.4), and the chat is
    marked as a native menu is. `escapes.chat` is the route's (`escapes.route_escape`). The turn is the agent's while
    any of John's turns is unfinished. A chat on a Positron session is Positron's, and a session the catalog lacks
    counts as Positron (Task 13's `is_positron`)."""
    if not SESSION_ID.fullmatch(session_id):
        raise ValueError("a chat's id is C0.5's chat:<session>")
    if not discussions:
        raise ValueError("a discussion chat is shaped from at least one discussion")
    chat_id = f"chat:{session_id}"
    ordered = sorted(discussions, key=lambda d: (d.created, d.id))
    known = {d.id for d in ordered}
    registered = sorted((t for t in turns if t.discussion in known and t.created >= now - RETENTION_S),
                        key=lambda t: (t.created, t.event))
    bound = newest_binding(ordered)
    current = bound or ordered[-1]  # the discussion that places the chat: the one John's text goes to, else the newest
    location = sanitize(current.location)
    remote = session.remote is not None if session is not None else not location.startswith("local/")
    absent = host_of(location) in absent_from

    messages: list[tuple[str, dict]] = []
    agent: list[tuple[float, dict]] = []  # each agent message with its time
    for discussion in ordered:
        opening = _agent_message(chat_id, discussion.created, sanitize(discussion.context), discussion.id)
        messages.append((f"disc:{discussion.id}", opening))
        agent.append((discussion.created, opening))
    for t in registered:
        delivery = delivery_of(t, now, tz, remote_unproven=remote_unproven and remote, session=session, absent=absent)
        messages.append((f"turn:{t.event}", _john_message(chat_id, t, sanitize(t.body), delivery)))
        if text := _reply_text(t):
            at = _reply_at(t)
            reply = _agent_message(chat_id, at, text, t.discussion)
            messages.append((f"reply:{t.event}", reply))
            agent.append((at, reply))
    if handover:  # C8.3: without the marker no row is shown
        for discussion in ordered:
            for row in row_messages(discussion, turns, now):  # every turn, of any age: the collapse is judged so
                message = _agent_message(chat_id, row.created, sanitize(row.context), row.discussion)
                messages.append((f"{row.kind}:{row.discussion}:{row.digest}", message))
                agent.append((row.created, message))
    newest = sorted(agent, key=lambda entry: entry[0])[-1][1]  # the stable sort leaves the last of equal times last

    item = blank_item(chat_id, "chat", "discussion", host_of(location))
    # The asker is the catalog's session, else what the discussion says: its location's title and its identity's tool.
    item["asker"].update(asker_block(session, location, current.identity), session_id=session_id)
    item["positron"] = is_positron(session, item["asker"]["host"], positron_hosts)

    item.update(since=newest["at"], ask=newest["ask"], fingerprint=None if bound is None else bound.id,
                risk=assess(ask=newest["ask"], options=[], command=None, context=around_ask(newest["text"])))
    route = chat_route(None if bound is None else bound.id, session is not None)
    item["escapes"]["chat"] = route_escape(route)
    item["native"].update(discussion_ids=[d.id for d in ordered], request_id=current.request, location=location)
    item["chat"] = chat_block(session_id, route, binding=None if bound is None else bound.id,
                              turn="agent" if any(t.state in _UNFINISHED for t in registered) else "john",
                              live_line=_live_line(session), quick_replies=quick_replies(newest["ask"]),
                              last_agent_at=newest["at"])
    if route == "pane":
        item["marks"]["needs_pane"] = ANSWER_IN_PANE
    return item, messages


@names_terminal
def shape_session_chat(session_id: str, session: Session | None, *, host: str, route: str, binding: str | None,
                       positron_hosts: tuple[str, ...]) -> dict:
    """The `chat:` item of the session `session_id` that a call opens when the store holds none and the session is no
    conductor's (C3.4; the coordinator's ruling 1 of phase 2A), all of it but `seq`, `rev`, `display_digest` and
    `tag`, which the store fills: source `conductor`, the wire's name for the gateway's direct route, its `route`
    `route` with `binding` the discussion bound, None on the direct route and the pane's (the caller's, by C1.2's rule,
    `chat_route`), and `escapes.chat` that route's (`escapes.route_escape`). `session` is the catalog's row, None when
    it lacks one; the asker is its row, sanitized (`asker_block`), named by `session_id` always, on `host`. The chat has
    no message yet, so no ask and no chips, and it is John's turn; `native.discussion_ids` holds the binding. A `pane`
    route is marked as a native menu is. A chat on a Positron session is Positron's, and a session the catalog lacks
    counts as Positron (`is_positron`). `since` is left None, as `shape_conductor_chat` leaves it, for the caller to
    set (`executors.conductor.empty`). A session id outside C0.5 is a ValueError."""
    if not SESSION_ID.fullmatch(session_id):
        raise ValueError("a chat's id is C0.5's chat:<session>")
    item = blank_item(f"chat:{session_id}", "chat", "conductor", host)
    item["asker"].update(asker_block(session), session_id=session_id)
    item["positron"] = is_positron(session, host, positron_hosts)
    item["escapes"]["chat"] = route_escape(route)
    item["native"]["discussion_ids"] = [] if binding is None else [binding]
    item["chat"] = chat_block(session_id, route, binding=binding, turn="john", live_line=_live_line(session),
                              quick_replies=[], last_agent_at=None)
    if route == "pane":
        item["marks"]["needs_pane"] = ANSWER_IN_PANE
    return item


@names_terminal
def shape_conductor_chat(name: str, session: Session, *, steward: StewardFiles | None) -> dict:
    """The `chat:` item that opens the session of conductor `name` to John by the conductor route (§7.8), all of it but
    `seq`, `rev`, `display_digest` and `tag`, which the store fills. `steward` is the steward's files, None for a
    conductor that is none or one whose files were not read.

    The route binds no discussion, so the chat has no binding and no ask, and it is John's turn. A steward is shown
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
    item["chat"] = chat_block(session.id, "conductor", binding=None, turn="john", live_line=_live_line(session),
                              quick_replies=[], last_agent_at=None)
    return item
