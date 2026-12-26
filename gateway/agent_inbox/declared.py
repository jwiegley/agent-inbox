"""Declared questions in the engine (design §4.4, §12.4 E; contracts C8.12; G-20): the store's row for each record
judged, the sweep of hera's spool that begins a tick's reading, and the judging of the records that wait, which the
engine mixes in (`Declared`).

Each record ends in exactly one verdict, accepted or dropped, and its id is then a row of the store's `declarations`,
so that a file that could not be removed, or that is written again under the same id, is passed over. `sweep` reads
the spool and drops what is malformed or out of its time; the records it returns wait, each still its file in the
spool, for what its session says next. A dropped record changes nothing, and its row holds no text.

**The judging** (`Declared._judge_declarations`, C8.12's steps 3 to 5), once a tick, every time of it the snapshot's:
- **Binding.** While hera's last listing failed, every record waits. Else a record is its session's when hera's own
  listing holds exactly one session under the record's tmux session, neither stopped nor archived: none, or more than
  one, is `unbound`, and a conductor's session takes none, `conductor`.
- **Waiting.** At most WAITING_MOST records of one session wait: of more, those with the latest `at` are `too_many`.
- **The session's next ask decides**, a menu or a response, whichever a record meets first; within a tick the menus
  are judged before the responses (`_judge_by_cards`, then `_judge_session`).
- **A menu.** The first `qna:` card of source `menu` of the session whose router row was created at or after the
  record's `at` decides every record declared by then. It is read from the store, not from the tick's own
  registrations, so that a restart between the card and the judging loses nothing. The record that the card answers
  (its ask held word for word, no multi-question form, every declared option answering to one of the card's) is
  accepted, the one with the latest `at` of more than one, and decorates that card; the others are `not_asked`.
  While the router's store cannot be read, no card decides.
- **A completed response.** The session's last response is read at each tick, by the version of the
  one kept. Once its timestamp is at or after a record's `at`, one `question` read of the session, made at most once
  in QUESTION_PACE_S, confirms it: `completed`, with a body that holds the response. Then the record whose ask that
  body holds word for word is accepted, the one with the latest `at` where it holds more than one, and every other
  record that the response could decide is `not_asked`. A record declared after the response waits for the next.
- **Positive evidence only** (C1.8). A response with no timestamp, a read of it that failed, an identity that could
  not be had, a `question` read that is `pending` or `held`, a launcher that failed, and a body that does not hold
  the response each prove nothing: the record waits, and is read again.

An accepted declaration with options is its `ask:` item (`shape.declared.shape_ask`), written with its row, which
keeps the record and what the response was known by, so that the later parts of this module can tell when the
session has moved on.

**One with no options is its session's chat's** (`Declared._accept_chat`; C8.12, "Prose with no options"): the chat
takes the response as the agent's next message, unless the scanner's page of the question came first and is the
chat's newest already, and from then on carries what was declared (`shape.declared.decorate_chat`), which the engine
puts on at every write of the chat (`Engine._store`, by `standing`). The row keeps what the decoration sets as it
stood before it (`prior`, the fields of `shape.declared.PRIOR`), which is taken once, at the acceptance, from the
chat with nothing declared on it: a second declaration on a chat that still carries one ends the first (`end`) and
takes the chat with the first's decoration off, so that what is put back is never a declared chat's fields. No row
keeps a risk (the coordinator's ruling on Task 7b): a decoration only raises the chat's risk, and wherever one is
taken off the risk is the chat's own for the agent message that is then its newest, read from the chat as it stands
(`shape.declared.undecorate`, `own_risk`), so that no ending can lower it. A declaration that makes
the chat notify is an arrival of its own (`notify.policy.arrive_again`), whether or not it changed the chat.

**The cap** (`capped`; C8.12, "The cap on time-sensitive declarations"; the coordinator's ruling 11): at most one open
item of a session is time-sensitive by declaration. Each acceptance judges it first in its transaction, against the
store as it then stands, before it ends or supersedes anything, so that a declaration that ends the session's
time-sensitive one is itself taken without it. A capped declaration is taken as it states in everything else: its
row keeps `capped`, by which its `ask:` item was shaped and its card or its chat is decorated at every later write
(`shape.declared.overlay`), and `declare.capped` is logged with the record's id and its session's.

**Beside a native menu the card is decorated** (`Declared._accept_card`; C8.12): the declaration makes no item. Its
row is the verdict `card` with the card's id and the router row that it matched, and the engine's one write
(`Engine._store`) then puts on the card what the record states (`shape.declared.decorate_card`), at the acceptance
and at every later write of the card while that row is its current one.

**One wait, one row** (C8.12). While a session has an `ask:` item whose declaration stands, open or marked read
(`_standing_asks`), or a declaration stands on its chat, the scanner's own sight of the same question makes nothing
more:
- a prose question's page of the session that is the declared question's own, by its letters and its window, is
  taken by the `ask:` item, which keeps its key, its location and the kind `question`,
  or by the declared chat, where it is the page of the declared message, for rule 3; it adds no
  message and makes no `page:` item (`Declared._takes_page`). A page of another question is any prose
  question's, and an `ask:` item whose declaration has ended takes none; but a pass begun before a declared
  question ended saw it while it stood, and its page of that question makes nothing either, whenever the pass is
  read (`_seen_while_asked`; CC-215);
- a `qna:` card of source `prose-yesno` from a router row created at or after the declared question's `since`
  (`asked_since`) is stored closed, `superseded`, by the engine's registration, and one open already at the
  acceptance closes the same way (`Declared._supersede_prose_cards`);
- at an `ask:` item's acceptance, the chat whose newest agent message is that question's page, come first
  (`_page_came_first`), leaves the stream `superseded` (`Declared._supersede_chat`);
- while an `ask:` item's declaration stands, the chat whose newest agent message is the response that asked, come
  to it as the reply that the direct route matched to a send, a message of John's that the session answered with
  the question, leaves the stream `superseded` too, at the tick's evidence, whichever of the reply and the
  acceptance came first (`Declared._supersede_asked_chat`). It comes back with the session's next agent message,
  the reply to the poll's own answer among them (`executors.conductor._replied`).

**How a declared question leaves** when John does not answer it in the app (`Declared._declared_evidence`; C8.12;
C1.8's rule 5, its second half), once a tick, in withdrawal's order, for each declaration that stands as an `ask:`
item or on a chat. While hera's last listing failed nothing of it is judged, and no session is read.
- **What ends a declaration with nothing closed.** Its item gone from the store; an `ask:` item that its own answer
  or other evidence closed; and one left `uncertain`, whose label may have been typed: nothing more is read of the
  session for it, and it stays until John marks it read. An item `sending` or `awaiting_confirmation` is its
  answer's: it is never closed here, and its declaration stands meanwhile. So it does while an answer that could not
  be delivered is kept for it, `delivering` or `undelivered` (C8.21): the next try, or John's act on the notice, needs
  the declaration, and the evidence below closes such an item as an open one, whose answer is then let go
  (`redelivery`).
- **John's own words** (`johns_words`): the newest of his messages in the session's chat that were sent, by the app or
  from a notification; a newer one of his that was not, or that came another way, hides none of them. Sent after the
  question's `since`, it closes each `ask:` item of the session that is `open`, `held` under a hold still pending, or
  keeps an answer not delivered, as `answered`, `answered_text`, at the send's time, with his message as C3.1's winner,
  which the row keeps (`end`, `winner_of`); the hold is dropped in the close's own transaction, by the engine's
  listeners, with that winner's line. An item `refused` or marked read is left to the session's own evidence. Made
  after the acceptance, it ends what was declared on the chat, which stays where it is, `derived` again.
- **A chat's decoration ends** too when the agent's next message has joined it, its newest being no longer the
  declared one, nor the page that came first, nor one that the chat held already, nor the declared response itself
  reaching the chat again as the reply to a send in flight or as a discussion's turn (`_said_more`, `_come_again`),
  and when the chat has left the stream: its fields are put back (`_undecorated`).
- **The session ended**: hera's listing no longer holds it, or holds it `stopped`: `resolved_elsewhere`,
  `session_ended`, a declared chat undecorated.
- **The session moved on** (`stands`): `session output` is read at each tick by the version that the row keeps, and
  `unchanged` says that the response stands. Any other answer proves nothing by itself: one `question` read, at most
  once in QUESTION_PACE_S for a session, then says whether the response that asked is still the session's last,
  and a versionless read prompts it only when its time or its content differs from those kept. That one read
  serves every declared question of its session in its tick: the judging's read for a record that waits is the
  evidence for the session's older question too, which the pace would else keep unread for as long as the record
  waits (`_question_read`). Once the session
  has moved on, and while no send of the gateway's to it is in flight, an `ask:` item leaves `resolved_elsewhere`,
  `resolved_in_session`, and a declared chat `resolved_elsewhere`, `answered_in_pane`, undecorated.
- **The session asked again**: at an acceptance, as an `ask:` item or on the chat, every other `ask:` item of the
  session leaves `resolved_elsewhere`, `superseded` (`Declared._supersede_asks`), after the cap was judged.
- **Which items the closes apply to**: one that is `open`, `held`, or `refused` in its run, as rule 7's do, or that
  keeps an answer not delivered (`_closable`). A `marked_read` item's declaration stands and is read on, so that Mark
  read ends nothing, and the item goes on taking its question's page and superseding its prose yes/no card meanwhile
  (`_waits`); where the session's evidence would close an open item, a `marked_read` one stays so and its declaration
  ends, which spends its return (rule 8) and makes a later answer from the history taken. No winner is known for any
  close but John's own words.

Nothing a declaration says is logged: `declare.dropped` carries the record's id, the reason, one of DROP_REASONS, and
for `malformed` the field, one of `readers.declarations.FAILURES`, never a name or a value that the record chose; and
`declare.accepted` the record's id, its session's id, the verdict, and the names of what the record states
(`Declaration.stated`)."""
import copy
import hashlib
import json
import re
import sqlite3
from dataclasses import dataclass

from agent_inbox.clock import parse_ts, ts
from agent_inbox.context import Context
from agent_inbox.currency import _letters, stands_undelivered
from agent_inbox.executors.conductor import (DECLARED_KEY, REPLY_KEY, _with_reply, empty, following, made_chat,
                                             reply_request, same_response)
from agent_inbox.executors.discussion import stored_message
from agent_inbox.lifecycle import reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.notify.policy import arrive_again
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.declarations import FAILURES, FILES_A_TICK, Declaration, Spool, parse
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import HERA, Page
from agent_inbox.receipts import HA_DEVICE
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.declared import PRIOR, answers_to, holds_ask, shape_ask, undecorate
from agent_inbox.shape.common import named
from agent_inbox.shape.escapes import session_chat_escape
from agent_inbox.shape.pages import prose_message
from agent_inbox.sources import Output, Snapshot, Sources
from agent_inbox.store import IN_FLIGHT_STATES, get_item, newest_message, put_message, txn
from agent_inbox.withdrawal import _BROUGHT_BACK, is_open, send_in_flight

AHEAD_S = 60.0  # a record whose `at` is more than this ahead of the gateway's clock is expired
WAIT_S = 600.0  # a record waits this long from its `at` for its session to ask, and is expired after
WAITING_MOST = 4  # the records of one session that wait at once
QUESTION_PACE_S = 10.0  # one `question` read of a session in this long, for its declarations
_PROSE_KEY = "prose:"  # the source key of a prose question's page in its chat, before the page's key (`prose_message`)
_MENU, _PROSE_YESNO = "menu", "prose-yesno"  # the card sources (C1.3): what decides a record, what one wait supersedes
_SUPERSEDED = ("open", "held")  # the states a prose yes/no card is closed from, with `refused` in its run, as rule 7's
_KEPT = ("delivering", "undelivered")  # the states of an item while its answer, not delivered, is kept (C8.21)
_ANSWERS = ("sending", "awaiting_confirmation")  # the states of an item that is its answer's: never closed here
# C2.2's delivery states of a message of John's that was sent, each with its `sent_at`: on its way to a reply, replied
# to, and sent with no reply matched. One held uncertain may not have landed, and proves nothing.
_SENT = ("sent", "replied", "held_no_reply")
# In a row's `response`: the timestamp of the last versionless `session output` read that found the response standing,
# kept only where it is not the response's own `timestamp`, which is the question's `since` and never moves (`stands`).
_READ_TIMESTAMP = "read_timestamp"
_GATEWAY_MESSAGE = re.compile(r"m-([0-9]+)")  # C2.2: the id of a message the gateway made, with its first event's seq
DROP_REASONS = ("malformed", "expired", "unbound", "conductor", "too_many", "not_asked")  # C8.12's, in its order


def judged(db: sqlite3.Connection, record_id: str) -> bool:
    """Whether the record of this id has its verdict, accepted or dropped: the store holds its row."""
    return db.execute("SELECT 1 FROM declarations WHERE id = ?", (record_id,)).fetchone() is not None


def standing(db: sqlite3.Connection, item_id: str) -> sqlite3.Row | None:
    """The accepted declaration that stands on the item `item_id`, its row whole: one whose verdict is `item`, `card`
    or `chat`, whose item is this one, and that has not ended; the newest by when it was judged where there is more
    than one. None for an item that no declaration stands on."""
    return db.execute("SELECT * FROM declarations WHERE item_id = ? AND verdict IN ('item', 'card', 'chat') "
                      "AND ended_at IS NULL ORDER BY judged_at DESC, rowid DESC LIMIT 1", (item_id,)).fetchone()


def end(db: sqlite3.Connection, declaration_id: str, now: float, *, winner: dict | None = None) -> None:
    """End the declaration `declaration_id` at `now`, in the caller's transaction: it stands on its item no longer
    (`standing`). `winner` is C3.1's winner of the item where its close names one, kept as JSON; None for none."""
    db.execute("UPDATE declarations SET ended_at = ?, winner = ? WHERE id = ?",
               (now, None if winner is None else json.dumps(winner, ensure_ascii=False), declaration_id))


def winner_of(db: sqlite3.Connection, item: dict) -> dict | None:
    """C3.1's winner of `item`, an `ask:` item that a message of John's closed, `answered` with the reason
    `answered_text` (C8.12): the winner that the item's declaration kept when that close ended it (`end`), his
    device's or a notification's, with no choice, at the send. None for an item that left any other way, whose
    winner is not known, and for one that its own answer decided."""
    if (item["reason"] or {}).get("code") != "answered_text":
        return None
    row = db.execute("SELECT winner FROM declarations WHERE item_id = ? AND verdict = 'item' AND winner IS NOT NULL",
                     (item["id"],)).fetchone()
    return None if row is None else json.loads(row["winner"])


def capped(db: sqlite3.Connection, session_id: str) -> bool:
    """Whether C8.12's cap takes the time-sensitivity of a declaration of the session `session_id` accepted now: an
    open item of the session is time-sensitive by declaration, its `time_sensitive.how` `declared`, which only an
    `ask:` item, a decorated card and the session's chat have. Open is C8.12's "Which items count as open", as
    `store.open_items` reads it: in the unread stream, or out of it `held`, `sending` or `awaiting_confirmation`. An
    item marked read does not count, nor one that left the stream any other way, nor one whose time-sensitivity no
    declaration gave. It is asked only for a declaration that states `--time-sensitive`, and is the one place that
    judges the cap, the one to change should the ruling be reversed (the coordinator's ruling 11)."""
    return db.execute(
        "SELECT 1 FROM items WHERE session_id = ? "
        "AND (stream IS NOT NULL OR state IN (SELECT value FROM json_each(?))) "
        "AND CASE WHEN json_valid(data) THEN json_extract(data, '$.time_sensitive.how') END = 'declared' LIMIT 1",
        (session_id, json.dumps(IN_FLIGHT_STATES))).fetchone() is not None


def _session_items(db: sqlite3.Connection, prefix: str, session_id: str) -> list[dict]:
    """The stored items of the session `session_id` whose id begins with `prefix`, `qna:` say, whole, in the order
    of their last change."""
    rows = db.execute("SELECT data FROM items WHERE id >= ? AND id < ? AND session_id = ? ORDER BY seq",
                      (prefix, prefix[:-1] + ";", session_id))
    return [json.loads(row["data"]) for row in rows]


def _waits(item: dict) -> bool:
    """Whether `item`, an `ask:` item, is still its question's one row (C8.12, "One wait, one row"): open, as
    `capped` reads it (`withdrawal.is_open`), or marked read, which puts it away until its return and ends
    nothing: its declaration stands and is read on, and it returns as the same row."""
    return is_open(item) or item["state"] == "marked_read"


def _standing_asks(db: sqlite3.Connection, session_id: str) -> list[dict]:
    """The `ask:` items of the session `session_id` whose declared question stands (C8.12, "One wait, one row"):
    each that still waits (`_waits`) and whose declaration has not ended (`standing`), the one last written first.
    An item whose declaration has ended is none of them, whatever its state: one left `uncertain`, which stays in
    the stream until John marks it read, and one marked read whose session has moved on since."""
    found = [item for item in _session_items(db, "ask:", session_id)
             if _waits(item) and standing(db, item["id"]) is not None]
    return found[::-1]


def asked_since(db: sqlite3.Connection, session_id: str) -> float | None:
    """The `since` of the declared question that stands for the session `session_id` (C8.12, "One wait, one row"):
    the timestamp of the response that asked, as the declaration's row keeps it, of a declaration that has not
    ended whose `ask:` item still waits, open or marked read (`_waits`), or that stands on the session's chat; the
    earliest where more than one stands, and None while the session has no declared question."""
    rows = db.execute("SELECT verdict, item_id, response FROM declarations WHERE session_id = ? "
                      "AND verdict IN ('item', 'chat') AND ended_at IS NULL", (session_id,)).fetchall()
    found = []
    for row in rows:
        if row["verdict"] == "item":
            item = get_item(db, row["item_id"])
            if item is None or not _waits(item):
                continue
        found.append(json.loads(row["response"])["timestamp"])
    return min(found, default=None)


def _judged_among(db: sqlite3.Connection, record_ids: list[str]) -> set[str]:
    """Those of `record_ids` that are judged (`judged`), in one read of the store."""
    rows = db.execute("SELECT id FROM declarations WHERE id IN (SELECT value FROM json_each(?))",
                      (json.dumps(record_ids),))
    return {row["id"] for row in rows}


def drop(ctx: Context, spool: Spool, record_id: str, reason: str, now: float, *, session_id: str | None = None,
         field: str | None = None) -> None:
    """Drop the record `record_id` for `reason`, one of DROP_REASONS: write its row, the verdict `dropped` with the
    reason, the session it was bound to when one is known, when it was judged, `now`, and no record; then remove its
    file from `spool`; then log `declare.dropped` with the id, the reason and, for `malformed`, `field`, the name of
    its first failure. The row's `at` is the record's own, read from its file while that still holds a record that
    C8.12 takes, as a record that waited does, and `now` for one that could not be read so.

    A record already judged keeps the verdict it has: its file is removed again, and nothing is written or logged. A
    reason outside DROP_REASONS, a `malformed` without a field of `FAILURES`, and a field given for any other reason
    are a ValueError, before anything is written or removed, so that neither the row nor the log can hold a text."""
    if reason not in DROP_REASONS:
        raise ValueError("a drop's reason is one of C8.12's six")
    if not (field in FAILURES if reason == "malformed" else field is None):
        raise ValueError("a malformed record is dropped with the field of its first failure, and no other with one")
    at = now
    data = spool.read(record_id)
    if data is not None:
        try:
            at = parse(data, record_id).at
        except ValueError:
            pass
    with txn(ctx.db):
        first = ctx.db.execute("INSERT OR IGNORE INTO declarations (id, session_id, at, verdict, reason, judged_at) "
                               "VALUES (?, ?, ?, 'dropped', ?, ?)",
                               (record_id, session_id, at, reason, now)).rowcount == 1
    spool.remove(record_id)
    if first:
        log_event("declare.dropped", id=record_id, reason=reason, **({} if field is None else {"field": field}))


def sweep(ctx: Context, spool: Spool, now: float) -> list[Declaration]:
    """One tick's reading of `spool`: the records that wait, by `(at, id)`, the order they are judged in whatever the
    order of their files' names, which are random (C8.12).

    Over the spool's ids, in name order: one already judged is passed over, and its file removed again; of the rest
    the first FILES_A_TICK are read, and the others left as they are for the next tick. A file that gives no bytes, as
    a directory under a record's name, is dropped `malformed` with the field `file`, and its id is then a judged one,
    passed over at every later tick though the entry cannot be removed. A record that fails a check is dropped
    `malformed` with the name of the first (`readers.declarations.failure`). One whose `at` is more than AHEAD_S after
    `now`, or more than WAIT_S before it, is dropped `expired`, whenever it is read. The rest wait: each is still its
    file, read again at the next tick, so that a restart loses none and counts its WAIT_S from the same `at`."""
    record_ids = spool.names()
    done = _judged_among(ctx.db, record_ids) if record_ids else set()
    for record_id in record_ids:
        if record_id in done:
            spool.remove(record_id)
    waiting = []
    for record_id in [record_id for record_id in record_ids if record_id not in done][:FILES_A_TICK]:
        data = spool.read(record_id)
        if data is None:
            drop(ctx, spool, record_id, "malformed", now, field="file")
            continue
        try:
            declaration = parse(data, record_id)
        except ValueError as failed:
            drop(ctx, spool, record_id, "malformed", now, field=failed.args[0])
            continue
        if declaration.at - now > AHEAD_S or now - declaration.at > WAIT_S:
            drop(ctx, spool, record_id, "expired", now)
        else:
            waiting.append(declaration)
    return sorted(waiting, key=lambda declaration: (declaration.at, declaration.id))


@dataclass(frozen=True)
class Reading:
    """What a `question` read of a session says for its declared questions (`reading`)."""
    kind: str  # `completed`, `pending` or `nothing`
    request_id: str | None = None  # of a `completed` read: the request that the response answers
    message_id: str | None = None  # of a `completed` read: the response's own message
    body: str | None = None  # of a `completed` read: the response whole, every text block of it, as written


def reading(result: dict) -> Reading:
    """What `result`, a `question` read (`Sources.question`), means for a declared question: the one place that says
    so, and the one function to change should a Pi or Codex questionnaire report otherwise than C8.12 assumes (the
    coordinator's ruling 13, whose second check stays open).

    `completed` with a `request_id`, a `message_id` and a `body` that are each text is `Reading("completed", ...)`:
    the session's last response, complete. `pending` is `Reading("pending")`: the session is at work, or a question
    of its own is open. `held`, a launcher's failure, a `completed` read that lacks one of the three, and anything
    else are `Reading("nothing")`, which proves nothing."""
    outcome = result.get("outcome") if isinstance(result, dict) else None
    if outcome == "pending":
        return Reading("pending")
    if outcome == "completed":
        request_id, message_id, body = result.get("request_id"), result.get("message_id"), result.get("body")
        if isinstance(request_id, str) and isinstance(message_id, str) and isinstance(body, str):
            return Reading("completed", request_id, message_id, body)
    return Reading("nothing")


def _holds_response(content: str | None, body: str) -> bool:
    """Whether `body`, a `question` read's message whole, holds `content`, the response as `session output` gave it,
    each run of white space made one space in both (C8.12): agent-deck gives the last text block of a Claude message,
    and the reader all its text blocks. A response of no text, or of white space alone, is held by nothing, since
    every body would hold it, and that confirms no response."""
    found = " ".join((content or "").split())
    return bool(found) and found in " ".join(body.split())


def _sha256(text: str) -> str:
    """The SHA-256 of `text` as UTF-8, in hex; a lone surrogate, which JSON can carry, is encoded as it stands, as
    the log's hashes encode one (`logrule`), so that no response fails to hash."""
    return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()


def _sent_words(db: sqlite3.Connection, chat_id: str) -> sqlite3.Cursor:
    """John's messages in the chat `chat_id` that were sent by the app or from a notification, the newest first, as
    `store.newest_message` places them, by `at`, ties by `seq`; each row's `data` is the message whole. Such a
    message is `from` john, `via` `app` or `ha`, its delivery one of `_SENT` with its `sent_at`. Every other
    message of his is left out, so that none of them, however new, hides one that was sent: one still in its hold,
    cancelled, held unsent, on its way or held uncertain, and one that came by Discord or was typed in the pane."""
    return db.execute("SELECT data FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'john' "
                      "AND json_extract(data, '$.via') IN ('app', 'ha') "
                      "AND json_extract(data, '$.delivery.state') IN (SELECT value FROM json_each(?)) "
                      "AND json_extract(data, '$.delivery.sent_at') IS NOT NULL ORDER BY at DESC, seq DESC",
                      (chat_id, json.dumps(_SENT)))


def johns_words(db: sqlite3.Connection, row: sqlite3.Row) -> dict | None:
    """C3.1's winner where John has answered the declared question of `row`, a declaration's row, in his own words
    (C8.12), and None where he has not: the one test for it, the tick's and the answer's.

    His words are the newest of his sent messages in the session's chat (`_sent_words`): from the app or from a
    notification, whichever route carries it, its delivery past `in_hold` and `sending` and saying that it was sent
    (`_SENT`, with its `sent_at`), and the newest of those that count for the question. For a declaration with an
    `ask:` item one counts when it was sent after the question's `since`, the timestamp of the response that asked,
    whenever it was made; for one on a chat, when it was made after the acceptance, as John's next message in the
    chat. A newer message of his that was not sent, or that came any other way, by Discord or typed in the pane,
    hides none of these; it names no winner that C8.12 gives, and is left to the session's own evidence. The
    winner is `by` `app` with the message's device, for a message `via` `app`; or, for a reply from a notification,
    a message `via` `ha` (C7.7), `by` `ha` with no device and the via, `iphone` or `watch`, that its write's row of
    `answers` keeps under the pseudo device, None where the row keeps none; no choice; `at` the send, the message's
    `delivery.sent_at`."""
    on_chat = row["verdict"] == "chat"
    since = row["judged_at"] if on_chat else json.loads(row["response"])["timestamp"]
    message = None
    for found in _sent_words(db, f"chat:{row['session_id']}"):
        sent = json.loads(found["data"])
        if parse_ts(sent["at"] if on_chat else sent["delivery"]["sent_at"]) > since:
            message = sent
        if message is not None or on_chat:  # on a chat the newest, by `at`, decides for every one made before it
            break
    if message is None:
        return None
    sent_at = message["delivery"]["sent_at"]
    if message["via"] == "app":
        return {"by": "app", "device_id": message["device_id"], "via": None, "choice": None, "at": sent_at}
    write = db.execute("SELECT CASE WHEN json_valid(payload) THEN json_extract(payload, '$.via') END AS via "
                       "FROM answers WHERE device_id = ? AND answer_id = ?",
                       (HA_DEVICE, message["message_id"])).fetchone()
    via = None if write is None else write["via"]
    return {"by": "ha", "device_id": None, "via": via if isinstance(via, str) else None, "choice": None,
            "at": sent_at}


async def stands(ctx: Context, sources: Sources, row: sqlite3.Row, session: Session, *, now: float,
                 read_at: dict[str, float] | None, shortcut: bool = True,
                 readings: dict[str, tuple[float, Reading]] | None = None) -> bool | None:
    """Whether the response that asked the declared question of `row`, an accepted declaration's row, is still the
    last of `session` (C8.12, "The session moved on"): True, it stands; False, the session has moved on; None,
    nothing proved. It reads no clock: `now` is the caller's time for the pace, and `read_at` the pace itself, each
    session's last `question` read by its id, which the caller keeps; None for no pace.

    `session output` is read by the `content_version` that the row keeps (`Sources.output`). `unchanged` says that
    the response stands. A read that `failed`, or that is `unconfirmed`, proves nothing. Any other answer proves
    nothing by itself, since the version moves with any record appended to the transcript. Where the read carries
    no version, as a Pi session's, the tick takes the response as standing while its timestamp and the SHA-256 of
    its content are those that the row keeps of the last read that found it standing, and never for a read that
    carries no timestamp, which proves nothing by its content alone; that shortcut is the tick's alone, and a
    caller that gives `shortcut` false, the answer's check under the session's lock, has none: there only
    `unchanged` stands without a `question` read (C8.12, "The answer", step 2). Otherwise the session's
    identity and one `question` read are taken, with a `read_at` at most once in QUESTION_PACE_S for the session, an
    identity that could not be had counting as the read made.

    `readings`, where the caller keeps it, is each session's last `question` read for a declaration with the time
    it was made at, the judging's of a record that waits (`Declared._judge_session`) or an earlier call's of this
    function: a call that the pace holds back takes the one made at this same `now`, in the same tick, since one
    read is the same evidence for every declared question of its session, and so the judging's reads, which come
    first in each tick, starve no declaration that stands. With none made at `now`, None is the answer of a call
    that the pace holds back.

    By that read (`reading`): `completed` with the row's `request_id` and `message_id`, the response stands;
    `pending`, or `completed` with another request or another message, the session has moved on; anything else
    proves nothing. Where the response stands by a `question` read that this call made itself, after its own
    `session output` read, that `session output` read is then the one kept, the row's `response` taking its
    `content_version`, or where it has none the hash of its content and, where it has one that differs from the
    response's own, its timestamp (`read_timestamp`; the row's `timestamp` is the question's `since` and never
    moves), so that the next read is `unchanged`, or the tick's shortcut holds, again. Where it stands by a read
    taken from `readings`, nothing is kept: that read was made before this call's `session output` read, which may
    already show the session past the response, so the row's `response` stays as it is, the next read is not
    `unchanged`, and a `question` read made after it decides."""
    kept = json.loads(row["response"])
    out = await sources.output(session, kept["content_version"])
    if out.outcome == "unchanged":
        return True
    if out.outcome != "read":
        return None
    content_sha256 = _sha256(out.content or "") if out.version is None else None
    if shortcut and out.version is None and out.timestamp is not None and (out.timestamp, content_sha256) == (
            kept.get(_READ_TIMESTAMP, kept["timestamp"]), kept["content_sha256"]):
        return True
    read, own = None, False
    last = None if read_at is None else read_at.get(session.id)
    if last is not None and now - last < QUESTION_PACE_S:
        made_at, read = (readings or {}).get(session.id, (None, None))
        if made_at != now:
            return None
    else:
        if read_at is not None:
            read_at[session.id] = now
        identity = await sources.identity(session)
        if identity is None:
            return None
        read, own = reading(await sources.question(identity, session.tool)), True
        if readings is not None:
            readings[session.id] = (now, read)
    if read.kind == "pending":
        return False
    if read.kind != "completed":
        return None
    if (read.request_id, read.message_id) != (kept["request_id"], kept["message_id"]):
        return False
    if not own:
        return True
    known = {**kept, "content_version": out.version, "content_sha256": content_sha256}
    known.pop(_READ_TIMESTAMP, None)
    if out.version is None and out.timestamp is not None and out.timestamp != kept["timestamp"]:
        known[_READ_TIMESTAMP] = out.timestamp
    if known != kept:
        with txn(ctx.db):
            ctx.db.execute("UPDATE declarations SET response = ? WHERE id = ?",
                           (json.dumps(known, ensure_ascii=False), row["id"]))
    return True


def _closable(item: dict) -> bool:
    """Whether `item` is in a state that the evidence of this module closes it from, as rule 7 closes a card (C1.8):
    `open`, `held`, or `refused` in its run; or with an answer kept that was not delivered (`_KEPT`; C8.21), which no
    try has in hand while the item is in either state."""
    return item["state"] in (*_SUPERSEDED, *_KEPT) or (item["state"] == "refused" and item["stream"] is not None)


def _hold_pending(db: sqlite3.Connection, item_id: str) -> bool:
    """Whether a hold that names the item `item_id`, as its target or among a batch's, is still pending."""
    return db.execute("SELECT 1 FROM holds WHERE state = 'held' AND (target = ? OR EXISTS (SELECT 1 FROM "
                      "json_each(holds.targets) WHERE value = ?)) LIMIT 1", (item_id, item_id)).fetchone() is not None


def _said_more(db: sqlite3.Connection, row: sqlite3.Row) -> bool:
    """Whether the agent's next message has joined the chat of `row`, a declaration that stands on that chat, since
    its acceptance (C8.12: what was declared ends "when the agent's next message joins it"): the chat's newest agent
    message is neither the declared one, nor the declared response itself come again by another route
    (`_come_again`), nor one that the chat held already when the declared one joined.

    The declared message is the response that the acceptance stored under `declared:<the record's id>`. It may have
    joined behind a newer message, one that the gateway stamped when it read it (`_with_response`), which is no
    next message: a message joined after the declared one when its first event did, the seq that the id of a
    message of the gateway's keeps (`_first_seq`), and one whose id keeps none proves nothing. Where the scanner's
    page of the question came first, no response was stored, and the declared message is that page, the chat's
    newest at the acceptance: a prose question's page read from the response's timestamp on (`_page_came_first`)
    and no later than the acceptance; any other newest message has joined since. A chat with no agent message
    proves nothing."""
    newest = newest_message(db, row["item_id"], "agent")
    if newest is None:
        return False
    source_key, message = newest
    declared = stored_message(db, f"{DECLARED_KEY}{row['id']}")
    if declared is None:
        return not (_page_came_first(newest, json.loads(row["response"])["timestamp"])
                    and parse_ts(message["at"]) <= row["judged_at"])
    if source_key == f"{DECLARED_KEY}{row['id']}" or _come_again(db, row, declared, source_key, message):
        return False
    joined, since = _first_seq(message), _first_seq(declared)
    return joined is not None and since is not None and joined > since


def _come_again(db: sqlite3.Connection, row: sqlite3.Row, declared: dict, source_key: str, message: dict) -> bool:
    """Whether `message`, an agent's message of the chat stored under `source_key`, is the response that the
    declaration `row` made the chat's message, `declared`, reaching the chat again by one of its ordinary routes
    (the coordinator's ruling on Task 9's parked finding): the reply that the direct route matched to a send in
    flight, John's message or a poll's answer that the session answered with the declared question, or a bound
    chat's discussion turn of it. Such a message holds the declared response's own words and is not the agent's
    next message.

    A prose question's page, in the pane's format, is never one: the scanner's sight of the declared question is
    `_takes_page`'s, and a page that is folded is another asking. A message at the declared message's own time,
    the response's timestamp, is that response. Else `executors.conductor.same_response` decides: for the reply to
    a send whose poll named its request, by that request against the one that the row keeps, so that the same words
    said again in answer to a later request are a next message; for any other, by its words."""
    if message["format"] == "pane":
        return False
    if message["at"] == declared["at"]:
        return True
    request = reply_request(db, source_key[len(REPLY_KEY):]) if source_key.startswith(REPLY_KEY) else None
    return same_response(json.loads(row["response"])["request_id"], request, declared["text"], message["text"])


def _first_seq(message: dict) -> int | None:
    """The seq of the first event of `message`, a chat message that the gateway made, which its id keeps for good
    (C2.2: `m-` and that seq); None for a message under any other id."""
    found = _GATEWAY_MESSAGE.fullmatch(message["message_id"])
    return None if found is None else int(found[1])


def _undecorated(chat: dict, row: sqlite3.Row) -> dict:
    """`chat` with the decoration of `row`, the declaration that stood on it, taken off, as a copy: the fields of
    PRIOR by the row's `prior`, and the risk the chat's own as the chat now stands (`shape.declared.undecorate`)."""
    return undecorate(chat, json.loads(row["prior"]))


class Declared:
    """The judging of the declared questions that wait, and of those accepted the evidence by which they leave
    (`_declared_evidence`), mixed into the engine as its private methods, as `Withdrawal` is. It uses the engine's
    context and sources, its `_store`, its `_bound` and its `_close`. What it keeps between ticks
    (`_declared_begin`) is in memory and costs nothing to lose but a read."""

    def _declared_begin(self) -> None:
        """What is kept between ticks, made empty: each session's last response as a `read` gave it, by which the next
        read asks (`--if-version`), when each session's last `question` read for a declaration was made and what
        it said, and when each router row of the last read of the router's store was created."""
        self._outputs: dict[str, Output] = {}  # by session id: its last `read` Output
        self._question_at: dict[str, float] = {}  # by session id: the time of its last `question` read
        # By session id: that last `question` read with the time it was made at, the judging's or `stands`'s own,
        # which serves every declared question of the session judged at that same time (`stands`).
        self._question_read: dict[str, tuple[float, Reading]] = {}
        # By router row id: when the row was created, as the last read of the router's store gave it, by which an
        # acceptance knows the prose yes/no cards that came after its question (`_supersede_prose_cards`).
        self._row_created: dict[str, float] = {}

    async def _judge_declarations(self, snap: Snapshot) -> None:
        """One tick's judging of the spool that the engine's sources read (`Sources.spool`): the sweep, which drops
        what is malformed or out of its time whatever hera's listing says; then, unless hera's last listing failed,
        the binding of each record that waits, and the judging of each session's by its next ask: first by the
        menus' cards (`_judge_by_cards`), and then, for the records that no card decided, by the session's next
        response (`_judge_session`), which is read for no session whose records the cards decided. Every time it
        judges by is `snap.now`."""
        spool = self.sources.spool()
        swept = sweep(self.ctx, spool, snap.now)
        if snap.router_rows is not None:
            self._row_created = {row.id: row.created for row in snap.router_rows}
        hera = snap.hosts.get(HERA)
        if hera is None or not hera.reachable:
            return
        bound = self._bind(spool, swept, snap)
        self._judge_by_cards(snap, {session.id: records for session, records in bound})
        for session, records in bound:
            if records:
                await self._judge_session(spool, session, records, snap.now)

    def _judge_by_cards(self, snap: Snapshot, waiting: dict[str, list[Declaration]]) -> None:
        """Judge the bound records of `waiting`, by session id and each list by `(at, id)`, by their sessions' menus
        (C8.12's step 5, "A menu"); each record that a card decides is taken out of its list, and the rest are left
        for the session's response. With the router's store unread (`snap.router_rows` None) it does nothing.

        The card that decides a record is the first `qna:` item of source `menu` whose asker is the record's
        session and whose current router row, among the snapshot's, was created at or after the record's `at`, by
        `(created, id)`: read from the store, whatever its state, and not from this tick's registrations, so that
        a restart between the card and the judging loses nothing. It decides every record of the session with an
        `at` at or before its row's `created`. Of those, the ones that the card answers (`_answered`) are
        candidates: the one with the latest `at`, ties the greater id, is accepted and decorates the card
        (`_accept_card`), and each of the others is dropped `not_asked`, as all are when there is no candidate. A
        record declared after that card meets the next one, in the same tick."""
        if snap.router_rows is None:
            return
        rows = {row.id: row for row in snap.router_rows}
        spool = self.sources.spool()
        for session_id, records in waiting.items():
            cards = sorted(((row.created, row.id, item) for item in _session_items(self.ctx.db, "qna:", session_id)
                            if item["source"] == _MENU
                            and (row := rows.get(item["native"]["router_id"])) is not None),
                           key=lambda card: card[:2])
            while records:
                first = next((card for card in cards if card[0] >= records[0].at), None)
                if first is None:
                    break
                created, row_id, item = first
                decided = [declaration for declaration in records if declaration.at <= created]
                asked = [declaration for declaration in decided if _answered(declaration, item)]
                accepted = max(asked, key=lambda declaration: (declaration.at, declaration.id), default=None)
                if accepted is not None:
                    self._accept_card(spool, accepted, snap.sessions[session_id], item, rows[row_id], snap.now)
                for declaration in decided:
                    if declaration is not accepted:
                        drop(self.ctx, spool, declaration.id, "not_asked", snap.now, session_id=session_id)
                records[:] = [declaration for declaration in records if declaration.at > created]

    def _accept_card(self, spool: Spool, declaration: Declaration, session: Session, item: dict, row: RouterRow,
                     now: float) -> None:
        """Accept `declaration`, which the menu's card `item` of `session` answers, `row` the card's current router
        row (C8.12, "Beside a native menu"): in one transaction, as `_accept`'s is, the cap judged first
        (`capped`), for a declaration that states `--time-sensitive`, against the session's items as the store
        then holds them; then its row, the verdict `card` with the session, the card's id, the router row that it
        matched, when it was judged, the record and the cap, and no response, since no response asked; and the
        card stored again by the engine's one write (`_store`), which decorates it by that row
        (`shape.declared.overlay`). No item is made. Then its file is removed, and `declare.accepted` logged with
        the record's id, the session's, the verdict and the names of what it states, and after it
        `declare.capped` where the cap took its time-sensitivity. A record already judged keeps the verdict it
        has: its file is removed again, and nothing is written or logged."""
        with txn(self.ctx.db):
            first = not judged(self.ctx.db, declaration.id)
            capped_now = first and declaration.time_sensitive and capped(self.ctx.db, session.id)
            if first:
                _keep(self.ctx.db, declaration, session, "card", item["id"], now, None, capped=capped_now,
                      router_id=row.id)
                self._store(item, item, now)
        spool.remove(declaration.id)
        if first:
            log_event("declare.accepted", id=declaration.id, session=session.id, verdict="card",
                      **dict.fromkeys(declaration.stated(), True))
        if capped_now:
            log_event("declare.capped", id=declaration.id, session=session.id)

    def _bind(self, spool: Spool, waiting: list[Declaration],
              snap: Snapshot) -> list[tuple[Session, list[Declaration]]]:
        """Each session with the records of `waiting` that are its own and still wait, by `(at, id)` as `waiting` is
        (C8.12's steps 3 and 4). A record is bound to the one session of hera's own listing, a row of no remote, whose
        `tmux_session` is the record's, neither `stopped` nor `archived`: with none, or more than one, it is dropped
        `unbound`; and with one that the listing names a conductor's (a `conductor_name` that is not empty, as
        `executors.conductor.conductor_name_of` reads one), `conductor`. Of a session's records, those past the
        first WAITING_MOST are dropped `too_many`, the latest `at` first."""
        own = [session for session in snap.sessions.values()
               if session.remote is None and session.status != "stopped" and not session.archived]
        bound: dict[str, tuple[Session, list[Declaration]]] = {}
        for declaration in waiting:
            sessions = [session for session in own if session.tmux_session == declaration.tmux_session]
            if len(sessions) != 1:
                drop(self.ctx, spool, declaration.id, "unbound", snap.now)
            elif sessions[0].conductor_name:
                drop(self.ctx, spool, declaration.id, "conductor", snap.now, session_id=sessions[0].id)
            else:
                bound.setdefault(sessions[0].id, (sessions[0], []))[1].append(declaration)
        for session, records in bound.values():
            for declaration in reversed(records[WAITING_MOST:]):
                drop(self.ctx, spool, declaration.id, "too_many", snap.now, session_id=session.id)
            del records[WAITING_MOST:]
        return list(bound.values())

    async def _response(self, session: Session) -> Output | None:
        """The session's last response, read now by the version of the one kept (`Sources.output`); None for a read
        that gives none. A `read` is kept in the place of the one before it; `unchanged` says that the one kept
        stands, and is it; `unconfirmed` says nothing of the one kept, which is dropped, so that the next read is made
        in full; and after a read that `failed` the one kept is kept, and nothing is given."""
        kept = self._outputs.get(session.id)
        out = await self.sources.output(session, None if kept is None else kept.version)
        if out.outcome == "unchanged":
            return kept
        if out.outcome == "read":
            self._outputs[session.id] = out
            return out
        if out.outcome == "unconfirmed":
            self._outputs.pop(session.id, None)
        return None

    async def _judge_session(self, spool: Spool, session: Session, records: list[Declaration], now: float) -> None:
        """Judge `records`, those of `session` that no card decided, by its last response (C8.12's step 5, "A completed
        response"). The response decides the records whose `at` its timestamp is at or after; with none, or with no
        timestamp, no further read is made. For them the session's identity and one `question` read are taken, at
        most once in QUESTION_PACE_S for the session, an identity that could not be had counting as the read made;
        the read is kept with its time (`_question_read`) for the declared questions of the session that stand,
        which the tick's withdrawal judges after this and whose own read the pace would hold back (`stands`).
        Only a read that is `completed` (`reading`) with a body that holds the response (`_holds_response`) decides:
        of those records, the ones whose ask the body holds word for word (`holds_ask`) are candidates, the one with
        the latest `at`, ties the greater id, is accepted (`_accept`), and each of the others is dropped `not_asked`,
        as all are when there is no candidate."""
        out = await self._response(session)
        if out is None or out.timestamp is None:
            return
        decided = [declaration for declaration in records if declaration.at <= out.timestamp]
        if not decided:
            return
        last = self._question_at.get(session.id)
        if last is not None and now - last < QUESTION_PACE_S:
            return
        self._question_at[session.id] = now
        identity = await self.sources.identity(session)
        if identity is None:
            return
        read = reading(await self.sources.question(identity, session.tool))
        self._question_read[session.id] = (now, read)
        if read.kind != "completed" or not _holds_response(out.content, read.body):
            return
        asked = [declaration for declaration in decided if holds_ask(declaration.ask, read.body)]
        accepted = max(asked, key=lambda declaration: (declaration.at, declaration.id), default=None)
        if accepted is not None:
            self._accept(spool, accepted, session, out, read, now)
        for declaration in decided:
            if declaration is not accepted:
                drop(self.ctx, spool, declaration.id, "not_asked", now, session_id=session.id)

    def _accept(self, spool: Spool, declaration: Declaration, session: Session, out: Output, read: Reading,
                now: float) -> None:
        """Accept `declaration`, which `session`'s response `out` asked, as `read` confirmed (C8.12): in one
        transaction its row, the verdict with the session, the item, when it was judged, the record
        (`Declaration.as_json`) and what the response was known by, its timestamp, its request and its message, its
        `content_version`, and the SHA-256 of its content only where the read carried no version; and what it makes.
        The cap is judged first in that transaction (`capped`), for a declaration that states `--time-sensitive`,
        against the session's items as the store then holds them, before anything of this acceptance is written,
        and the row keeps it. With options the declaration makes its `ask:` item (`shape_ask`), the verdict `item`;
        with none it is its session's chat's (`_accept_chat`), the verdict `chat`; each without its time-sensitivity
        where the cap takes it, and as it states in everything else. In the same transaction the scanner's and the
        router's own sight of the question, come first, leaves (C8.12, "One wait, one row"): each prose yes/no card
        of the session from a router row created at or after the response's timestamp
        (`_supersede_prose_cards`), and, for an `ask:` item, the chat whose newest agent message is the
        question's page (`_supersede_chat`). And every other `ask:` item of the session leaves, superseded: the
        session asked again (`_supersede_asks`), after the cap was judged (C8.12, "When it is judged"). Then its
        file is removed, and
        `declare.accepted` logged with the record's id, the session's, the verdict and the names of what it states,
        and after it `declare.capped`, with the record's id and the session's, where the cap took its
        time-sensitivity. A record already judged keeps the verdict it has: its file is removed again, and nothing
        is written or logged."""
        response = {"timestamp": out.timestamp, "request_id": read.request_id, "message_id": read.message_id,
                    "content_version": out.version,
                    "content_sha256": _sha256(out.content) if out.version is None else None}
        verdict = "item" if declaration.options else "chat"
        with txn(self.ctx.db):
            first = not judged(self.ctx.db, declaration.id)
            capped_now = first and declaration.time_sensitive and capped(self.ctx.db, session.id)
            if first and declaration.options:
                item = shape_ask(declaration, session=session, since=out.timestamp, body=read.body,
                                 positron_hosts=self.ctx.cfg.positron_hosts, bound=self._bound(session.id),
                                 capped=capped_now)
                _keep(self.ctx.db, declaration, session, verdict, item["id"], now, response, capped=capped_now)
                self._store(item, None, now)
                self._supersede_chat(session.id, out.timestamp, now)
            elif first:
                self._accept_chat(declaration, session, out, read, response, now, capped_now)
            if first:
                self._supersede_prose_cards(session.id, out.timestamp, now)
                self._supersede_asks(session.id, f"ask:{declaration.id}", now)
        spool.remove(declaration.id)
        if first:
            log_event("declare.accepted", id=declaration.id, session=session.id, verdict=verdict,
                      **dict.fromkeys(declaration.stated(), True))
        if capped_now:
            log_event("declare.capped", id=declaration.id, session=session.id)

    def _accept_chat(self, declaration: Declaration, session: Session, out: Output, read: Reading, response: dict,
                     now: float, capped_now: bool) -> None:
        """In `_accept`'s transaction: `declaration`, which has no options, made its session's chat's (C8.12, "Prose
        with no options"). `capped_now` is the cap as `_accept` judged it, before anything here: with it the chat is
        decorated without the declaration's time-sensitivity, though the declaration whose time-sensitivity capped
        it is the one that this ends.

        The chat is the stored `chat:<session>` as the catalog's row of its session now has it
        (`executors.conductor.following`), or, where the store holds none, one made now as a call's is
        (`made_chat`, `empty`), by the direct route until the tick's discussions shape it. A declaration that still
        stands on it (`standing`) is ended first (`end`), and its decoration taken off: the fields of PRIOR by its
        own `prior`, and the risk the chat's own as the chat now stands, since another message may be the newest by
        now than at the first's acceptance (`undecorate`). Then the response joins the chat as the agent's
        message (`_with_response`), stored under `declared:<the record's id>`: its text the `question` read's body,
        sanitized as every text of a session's is (C0.4), in Markdown, its ask the declared ask, at the response's
        timestamp. None is added where the scanner's page of the question came first (`_page_came_first`): that
        page is the declared message, and the chat stays as the page left it.

        The row is the verdict `chat` with the chat's id and, as `prior`, the fields of PRIOR as the chat then has
        them, nothing declared on it; the risk is none of them. The chat's risk at this point is its own for its
        newest agent message, in each of the three cases: the response's, read by `_with_response`, where the
        response joins as the newest; the page's, as its fold left it, where the page came first; and that of a
        message newer than the response, as its maker left it, where the response joins behind it. The declaration
        adds its floor to that and no more, so that no acceptance lowers the risk that the chat's own rules give
        its newest message (C8.12: raised, never lowered), and ending this declaration reads the chat's own again
        for the message that is then its newest (`shape.declared.undecorate`). The chat is
        written by the engine's one write (`_store`), which decorates it by the new row, the cap that the row keeps
        with it. Where the declaration makes the chat notify, saying `--blocking`, or `--time-sensitive` within the
        cap, the chat arrives again for the notifier, its row there set back to waiting in this transaction and
        never removed (`notify.policy.arrive_again`; C7.8), also where the write changed nothing of it, as where the
        page came first to a chat that carried the same already. One that says
        `--time-sensitive` alone and is capped makes the chat notify nothing, and is no arrival."""
        db, chat_id = self.ctx.db, f"chat:{session.id}"
        chat = before = get_item(db, chat_id)
        if chat is None:
            chat = empty(made_chat(session, None, now, binding=None, positron_hosts=self.ctx.cfg.positron_hosts), now)
        else:
            chat = following(chat, session, None, positron_hosts=self.ctx.cfg.positron_hosts)
        stands = standing(db, chat_id)
        if stands is not None:
            chat = undecorate(chat, json.loads(stands["prior"]))
            end(db, stands["id"], now)
        message = None
        if not _page_came_first(newest_message(db, chat_id, "agent"), out.timestamp):
            message = blank_message(chat_id, None, "agent", ts(out.timestamp))
            message.update(text=sanitize(read.body), format="markdown", ask=declaration.ask)
            chat = _with_response(chat, message)
        _keep(db, declaration, session, "chat", chat_id, now, response, capped=capped_now,
              prior={key: chat[key] for key in PRIOR})
        written = self._store(chat, before, now)
        if message is not None:
            put_message(db, message, now, f"{DECLARED_KEY}{declaration.id}", written["positron"])
        if declaration.blocking or (declaration.time_sensitive and not capped_now):
            arrive_again(db, chat_id, now)

    def _supersede_prose_cards(self, session_id: str, since: float, now: float) -> None:
        """Each `qna:` item of source `prose-yesno` of the session `session_id` whose current router row was
        created at or after `since`, the declared question's, closed `resolved_elsewhere`, `superseded`, with no
        winner (C8.12, "One wait, one row": "one already open when the declaration is accepted closes the same
        way"), from `open`, `held`, or `refused` in its run, as rule 7 closes a card; one whose answer is being sent
        is its executor's. A row's `created` is the one that the last read of the router's store gave
        (`_row_created`): a card whose row no read of this process has held is left as it is."""
        for item in _session_items(self.ctx.db, "qna:", session_id):
            created = self._row_created.get(item["native"]["router_id"])
            if (item["source"] == _PROSE_YESNO and created is not None and created >= since
                    and _closable(item)):
                self._close(item, "resolved_elsewhere", "superseded", now, None)

    def _supersede_chat(self, session_id: str, since: float, now: float) -> None:
        """At the acceptance of an `ask:` item whose question was asked at `since`: the session's chat, in the
        stream, whose newest agent message is that question's page, come first (`_page_came_first`), closed
        `resolved_elsewhere`, `superseded` (C8.12, "One wait, one row"), with no winner. It comes back with the
        session's next agent message (§7.3). Any other newest message leaves the chat as it is, and so does a
        chat that stands for a message of John's which did not reach the session (`currency.stands_undelivered`;
        CC-180): it stays a row beside the question's own."""
        chat_id = f"chat:{session_id}"
        chat = get_item(self.ctx.db, chat_id)
        if (chat is not None and chat["stream"] is not None and not stands_undelivered(self.ctx.db, chat)
                and _page_came_first(newest_message(self.ctx.db, chat_id, "agent"), since)):
            self._close(chat, "resolved_elsewhere", "superseded", now, None)

    def _supersede_asked_chat(self, row: sqlite3.Row, now: float) -> dict | None:
        """One wait, one row (C8.12), for `row`, a declaration with its `ask:` item, once this tick's evidence has
        judged it: while it still stands, its session's chat, in the stream, whose newest agent message is the
        response that asked, come to the chat as the reply that the direct route matched to a send (a message of
        John's that the session answered with the declared question), closed `resolved_elsewhere`, `superseded`,
        with no winner, as the chat whose newest message is the question's page is at the acceptance
        (`_supersede_chat`); the chat as written, else None. The reply stays the chat's message, and the chat comes
        back with the session's next agent message (§7.3).

        The reply is that response by `executors.conductor.same_response`: by the request that its send's poll
        named against the one that the row keeps, where both are known, and else by its words, the item's context
        being the response whole. It is judged at each tick while the declaration stands, after the replies are
        matched, so that it holds whichever came first, the reply or the acceptance. A chat out of the stream, one
        whose newest agent message came any other way, and a chat of a declaration that has ended are left as they
        are."""
        db, chat_id = self.ctx.db, f"chat:{row['session_id']}"
        stood, chat = standing(db, row["item_id"]), get_item(db, chat_id)
        if stood is None or stood["id"] != row["id"] or chat is None or chat["stream"] is None:
            return None
        if stands_undelivered(db, chat):  # it says that a message of his did not go: a row beside the poll's (CC-180)
            return None
        newest, item = newest_message(db, chat_id, "agent"), get_item(db, row["item_id"])
        if newest is None or item is None or not newest[0].startswith(REPLY_KEY):
            return None
        source_key, message = newest
        if not same_response(json.loads(row["response"])["request_id"], reply_request(db, source_key[len(REPLY_KEY):]),
                             item["context"], message["text"]):
            return None
        return self._close(chat, "resolved_elsewhere", "superseded", now, None)

    def _supersede_asks(self, session_id: str, accepted: str | None, now: float) -> None:
        """In an acceptance's transaction, once its cap is judged: the session `session_id` asked again, so every
        `ask:` item of it but `accepted`, the one that this acceptance made, None for one on the chat, leaves (C8.12,
        "The session asked again"). One that is `open`, `held`, `refused` in its run, or keeps an answer not delivered
        (`_closable`) closes `resolved_elsewhere`, `superseded`, with no winner, and its declaration ends; one marked
        read stays so, and its declaration ends, so that it returns no more. Any other is left as it is: one whose
        answer is being sent is its answer's, and the tick's evidence ends the rest."""
        db = self.ctx.db
        for item in _session_items(db, "ask:", session_id):
            if item["id"] == accepted or not (_closable(item) or item["state"] == "marked_read"):
                continue
            if _closable(item):
                self._close(item, "resolved_elsewhere", "superseded", now, None)
            stood = standing(db, item["id"])
            if stood is not None:
                end(db, stood["id"], now)

    async def _declared_evidence(self, snap: Snapshot) -> None:
        """C1.8's rule 5, its second half (C8.12, "How a declared question leaves"): each declaration that stands
        as an `ask:` item or on a chat, the oldest first, judged by the tick's snapshot, every time of it
        `snap.now`: ended, and its item closed, where John answered in his own words, where its session ended, and
        where its session moved on (`_ask_evidence`, `_declared_chat_evidence`). A card's decoration is not judged
        here: it lasts while its card's router row is the one it matched. While hera's last listing failed nothing
        is judged, and no session is read. Each declaration is judged in a guard of its own, which logs
        `withdraw.failed` with its item's id."""
        hera = snap.hosts.get(HERA)
        if hera is None or not hera.reachable:
            return
        rows = self.ctx.db.execute("SELECT * FROM declarations WHERE verdict IN ('item', 'chat') AND ended_at IS NULL "
                                   "ORDER BY judged_at, rowid").fetchall()
        for row in rows:
            try:
                judge = self._ask_evidence if row["verdict"] == "item" else self._declared_chat_evidence
                await judge(row, snap)
                if row["verdict"] == "item":
                    self._supersede_asked_chat(row, snap.now)
            except Exception as error:  # one declaration that cannot be judged is not the others'
                log_event("withdraw.failed", item=row["item_id"], error=type(error).__name__.lower())

    async def _ask_evidence(self, row: sqlite3.Row, snap: Snapshot) -> dict | None:
        """One tick's evidence for `row`, a declaration that stands with its `ask:` item: the item as written where
        it closed, else None. The first of these:
        - the item is gone from the store, or in a state that neither stands nor is closed from, `answered`,
          `resolved_elsewhere`, `refused` out of the stream or `uncertain` among them: the declaration ends, and
          nothing is closed;
        - the item is `sending` or `awaiting_confirmation`, its answer's: nothing, and the declaration stands;
        - an `open` item is first served its own escapes again (`_ask_escapes`), which closes nothing;
        - John's own words (`johns_words`), for an item `open`, `held` under a hold still pending
          (`_hold_pending`), or that keeps an answer not delivered (`_KEPT`): closed `answered`, `answered_text`,
          at the send's time, with his message as the winner, which the ending keeps; the listeners drop the
          hold as the close tells them, in the same transaction;
        - the session ended, hera's listing lacking it or holding it `stopped`: `session_ended` (`_ask_leaves`);
        - the session moved on (`stands`, paced by the engine's `_question_at`), with no send of the gateway's to
          it in flight (`withdrawal.send_in_flight`): `resolved_in_session`. The read is awaited, so the item and
          its declaration are read again from the store after it, and nothing is closed unless both still stand."""
        db, now = self.ctx.db, snap.now
        item = get_item(db, row["item_id"])
        if item is None or not (_closable(item) or item["state"] in (*_ANSWERS, "marked_read")):
            with txn(db):
                end(db, row["id"], now)
            return None
        if item["state"] in _ANSWERS:
            return None
        if item["state"] == "open":
            item = self._ask_escapes(item, now)
        if item["state"] in ("open", *_KEPT) or (item["state"] == "held" and _hold_pending(db, item["id"])):
            winner = johns_words(db, row)
            if winner is not None:
                with txn(db):
                    closed = self._close(item, "answered", "answered_text", parse_ts(winner["at"]), winner)
                    end(db, row["id"], now, winner=winner)
                return closed
        session = snap.sessions.get(row["session_id"])
        if session is None or session.status == "stopped":
            return self._ask_leaves(row, item, "session_ended", now)
        still = await stands(self.ctx, self.sources, row, session, now=now, read_at=self._question_at,
                             readings=self._question_read)
        if still is not False or send_in_flight(db, row["session_id"]):
            return None
        item, stood = get_item(db, row["item_id"]), standing(db, row["item_id"])
        if item is None or stood is None or not (_closable(item) or item["state"] == "marked_read"):
            return None
        return self._ask_leaves(stood, item, "resolved_in_session", now)

    def _ask_escapes(self, item: dict, now: float) -> dict:
        """`item`, an `open` `ask:` item whose declaration stands, with the escapes that C8.12's table gives it,
        written where they differ from those it has, and the item as it then is: no Reply, and its Chat its
        session's chat, unheld, by this tick's catalog and bindings (`_reach`; `shape.escapes.session_chat_escape`).
        An `ask:` item is shaped once, at its acceptance, and nothing shapes it again, so this is what gives one
        that came back into its run, by Mark read's return or by Mark unread, its Chat again, which the return left
        present and disabled (`shape.escapes.reopened_escapes`; C1.2), and what makes an open item's Chat follow its
        session's binding. While hera's last listing failed no declaration is judged, and the Chat stays as it is."""
        wanted = named({**item["escapes"], "reply": None, "chat": session_chat_escape(**self._reach(item))},
                       item["asker"], item["positron"])
        if wanted == item["escapes"]:
            return item
        with txn(self.ctx.db):
            return self._store({**item, "escapes": wanted}, item, now)

    def _ask_leaves(self, row: sqlite3.Row, item: dict, code: str, now: float) -> dict | None:
        """The `ask:` item `item` of the declaration `row` leaves on its session's own evidence, for the reason
        `code`, in one transaction: closed `resolved_elsewhere` with no winner, and its declaration ended; but an
        item marked read stays so, and only its declaration ends, which spends its return and makes a later answer
        from the history taken. The item as written, None for one marked read."""
        with txn(self.ctx.db):
            closed = None
            if item["state"] != "marked_read":
                closed = self._close(item, "resolved_elsewhere", code, now, None)
            end(self.ctx.db, row["id"], now)
        return closed

    async def _declared_chat_evidence(self, row: sqlite3.Row, snap: Snapshot) -> dict | None:
        """One tick's evidence for `row`, a declaration that stands on its session's chat: the chat as written where
        it changed, else None. The first of these:
        - the chat is gone from the store: the declaration ends;
        - the declared question is the chat's no longer: the chat has left the stream, neither in it nor held
          under a write of John's still pending (`withdrawal.is_open`); John's next message in it was sent
          (`johns_words`); or the agent's next message has joined it (`_said_more`). The
          declaration ends and the chat, where it is, is `derived` again (`_undecorated`);
        - the chat's own write is on its way, `sending`: nothing, and the declaration stands; and so while the
          chat stands for a message of John's that parked it and did not reach the session
          (`currency.stands_undelivered`; CC-180), whatever the session does or is;
        - the session ended: the chat leaves the stream `resolved_elsewhere`, `session_ended`, undecorated
          (`_chat_leaves`);
        - the session moved on (`stands`), with no send of the gateway's to it in flight: `resolved_elsewhere`,
          `answered_in_pane`, undecorated, the chat and its declaration read again after the read."""
        db, now = self.ctx.db, snap.now
        chat = get_item(db, row["item_id"])
        if chat is None:
            with txn(db):
                end(db, row["id"], now)
            return None
        if not is_open(chat) or johns_words(db, row) is not None or _said_more(db, row):
            with txn(db):
                end(db, row["id"], now)
                return self._store(_undecorated(chat, row), chat, now)
        if chat["state"] in _ANSWERS or stands_undelivered(db, chat):
            return None
        session = snap.sessions.get(row["session_id"])
        if session is None or session.status == "stopped":
            return self._chat_leaves(row, chat, "session_ended", now)
        still = await stands(self.ctx, self.sources, row, session, now=now, read_at=self._question_at,
                             readings=self._question_read)
        if still is not False or send_in_flight(db, row["session_id"]):
            return None
        chat, stood = get_item(db, row["item_id"]), standing(db, row["item_id"])
        if chat is None or stood is None or stood["id"] != row["id"] or not _closable(chat):
            return None
        return self._chat_leaves(stood, chat, "answered_in_pane", now)

    def _chat_leaves(self, row: sqlite3.Row, chat: dict, code: str, now: float) -> dict:
        """The chat `chat`, which the declaration `row` stands on, leaves the stream `resolved_elsewhere` for the
        reason `code`, with no winner, in one transaction: the declaration ended first, so that the engine's write
        decorates the chat no more, and the chat closed as it is with the decoration off (`_undecorated`). It comes
        back with the session's next agent message (§7.3). The chat as written."""
        with txn(self.ctx.db):
            end(self.ctx.db, row["id"], now)
            return self._close(_undecorated(chat, row), "resolved_elsewhere", code, now, None)

    def _takes_page(self, page: Page, session_id: str, snap: Snapshot) -> bool:
        """Whether a declared question of the session `session_id` takes `page`, a prose question's page of that
        session (C8.12, "One wait, one row"), having written what it takes; the page then adds no message to the
        chat and makes no `page:` item. A declared question takes only the page of its own question, and each
        knows that page in the same way, by its letters and its window, as the page of a question that a matched
        reply already brought is known to be its reply's (the engine's `_asks_again`): the page's letters and
        digits stand among those of the response that asked, since the pane wraps the message and renders its
        markdown and the scanner pages the question's paragraph alone; and no pass begun after that response has
        read the location cleanly and found no question there, which would show that the question left the pane.

        An `ask:` item of the session whose declaration stands, open or marked read (`_standing_asks`), the one
        last written first: the response is the item's context, said at its `since`. The item takes the page's
        key, its location and the kind `question` in `native`, as a steward's question keeps its page's; rule 3 never reads them of an
        `ask:` item, which leaves by C8.12's evidence alone. An item marked read takes its page still, so that
        Mark read holds as for any poll: the question that John put away comes back as no chat row at the
        scanner's next pass, and as one row at its return. An item whose declaration has ended takes none.

        Else, with a declaration standing on the session's chat (`standing`), the response is the one that the
        declaration made the chat's message: it must be the chat's newest from the agent, with no page having yet
        taken the chat's kind. The chat then takes the same three, as the engine's `_asking_at` gives them, for
        rule 3 and for the engine's `_folded`. It is not brought back by them when John has put it down: the page
        is no new message of the session's (§7.3).

        A page of anything else, the session's next question among them, which may be paged before the gateway
        has read the response that asks it, is no declared question's, and is folded as any prose question's.
        Either taking is written only when it changes. False for a session with no declared question.

        But a page that no standing question takes is still a declared question's own, and makes nothing, where
        the pass that pages it began before that question's declaration ended (`_seen_while_asked`; CC-215): the
        scanner saw the question while it stood, and its pass, which is read again whenever `state.json` is
        written, says nothing of what the session asks since. Nothing is written for it. `snap` holds the pass,
        as it does wherever the engine registers pages."""
        from agent_inbox.engine import _asks_again, _clean_passes  # the engine's, which imports this module
        db = self.ctx.db
        location, chat_id = sanitize(page.where), f"chat:{session_id}"
        clean_at = _clean_passes(db).get(location)
        _, paged = prose_message(page, chat_id, snap.now)
        letters = _letters(paged["text"])

        def own(words: str | None, said_at: float) -> bool:
            """Whether the page is that of a question asked in `words` at `said_at`: its letters among theirs, and
            no clean pass with no question there begun after `said_at`."""
            return (bool(letters) and letters in _letters(words or "")
                    and not (clean_at is not None and clean_at > said_at))

        def pages(item: dict) -> bool:
            """Whether the page is that of the question that the `ask:` item `item` asks: its letters among the
            item's context's, and no clean pass with no question there begun after the item's `since`."""
            return own(item["context"], parse_ts(item["since"]))

        taker = next((item for item in _standing_asks(db, session_id) if pages(item)), None)
        if taker is None:
            taker, stands = get_item(db, chat_id), standing(db, chat_id)
            if taker is None or stands is None or not _asks_again(
                    taker, newest_message(db, chat_id, "agent"), paged["text"], clean_at,
                    key=f"{DECLARED_KEY}{stands['id']}"):
                return _seen_while_asked(db, session_id, snap.state.pass_result.started_at, own)
        native = {**taker["native"], "location": location, "kind": "question", "dedupe_key": page.key}
        if native != taker["native"]:
            self._store({**taker, "native": native}, taker, snap.now)
        return True


def _seen_while_asked(db: sqlite3.Connection, session_id: str, began: float, own) -> bool:
    """Whether a prose question's page of the session `session_id`, of a pass begun at `began`, is the page of a
    declared question of that session that takes it no longer, seen while that question stood (CC-215; C8.12, "One
    wait, one row"). `own(words, said_at)` is `Declared._takes_page`'s test of the page against a question asked
    in `words` at `said_at`, by its letters and its window, the same as while the question stands.

    A declared question is asked from the response that asked it until its declaration ends, and a pass begun
    before that end saw it inside that time, whenever the gateway reads the pass: an `ask:` item's question, by
    the item's context and its `since`, whose declaration ended after `began`; and a declared chat's, by the
    message that its acceptance stored under `declared:<the record's id>`, whose declaration ended after `began`.
    An `ask:` item that its own answer closed waits no longer (`_standing_asks`) before its declaration is ended,
    which the tick's evidence does after the tick's pages, and not at all while hera's last listing failed
    (`Declared._declared_evidence`): its question ended when the item stopped waiting, the time of its reason, so
    that a listing that fails for long passes over no pass begun after that (`_stopped_after`). A chat's
    declaration that stands is `_takes_page`'s own, and a declared chat whose message is the page that came first
    holds that page by its key, as any chat does (the engine's `_folded`). A pass begun at or after the end is a
    new sight of the pane, and its page of the same words a new asking, folded as any prose question's.

    `began` is the pass's start as the scanner wrote it, to the whole second (`readers.scanstate`), and the ends
    are the gateway's own clock: a pass begun in the second in which a question ended reads as begun before the
    end, and its page of that question waits for the pass after it."""
    rows = db.execute("SELECT id, verdict, item_id, ended_at FROM declarations WHERE session_id = ? AND ((verdict = "
                      "'item' AND (ended_at IS NULL OR ended_at > ?)) OR (verdict = 'chat' AND ended_at > ?))",
                      (session_id, began, began)).fetchall()
    for row in rows:
        if row["verdict"] == "item":
            asked = get_item(db, row["item_id"])
            if asked is not None and row["ended_at"] is None and not _stopped_after(asked, began):
                continue
            said = None if asked is None else (asked["context"], parse_ts(asked["since"]))
        else:
            asked = stored_message(db, f"{DECLARED_KEY}{row['id']}")
            said = None if asked is None else (asked["text"], parse_ts(asked["at"]))
        if said is not None and own(*said):
            return True
    return False


def _stopped_after(item: dict, began: float) -> bool:
    """Whether `item`, an `ask:` item that waits no longer and whose declaration has not ended, stopped waiting
    after `began` (`_seen_while_asked`; CC-215): its reason, which every close of an item stamps
    (`lifecycle.close`), is later than `began`. An item with no reason has no time at which it is known to have
    stopped, and proves nothing. An item that still waits is never asked this to any effect: its declaration
    stands, and `Declared._takes_page` has already put the page to it by the same test."""
    at = (item["reason"] or {}).get("at")
    return at is not None and parse_ts(at) > began


def _keep(db: sqlite3.Connection, declaration: Declaration, session: Session, verdict: str, item_id: str, now: float,
          response: dict | None, *, capped: bool, prior: dict | None = None, router_id: str | None = None) -> None:
    """In the caller's transaction: the row of `declaration`, accepted at `now` with `verdict`, `item`, `card` or
    `chat`: its session, its own `at`, the item it made or decorated, the record (`Declaration.as_json`), what the
    response that asked was known by (`response`; None for a card, which a menu asked and no response), and for a
    chat what stood on it before (`prior`), each as JSON; for a card the router row that it matched (`router_id`),
    while which is the card's current row the decoration lasts; and `capped`, whether the cap took its
    time-sensitivity at the acceptance, which every later decoration by this row reads
    (`shape.declared.overlay`)."""
    db.execute("INSERT INTO declarations (id, session_id, at, verdict, item_id, judged_at, record, response, capped, "
               "prior, router_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
               (declaration.id, session.id, declaration.at, verdict, item_id, now,
                json.dumps(declaration.as_json(), ensure_ascii=False),
                None if response is None else json.dumps(response, ensure_ascii=False),
                int(capped), None if prior is None else json.dumps(prior, ensure_ascii=False), router_id))


def _answered(declaration: Declaration, card: dict) -> bool:
    """Whether the menu's card `card` answers `declaration` (C8.12's step 5, "A menu"): its ask holds the declared
    ask word for word (`holds_ask`), it is no multi-question form, and every declared option answers to one of its
    options, no two to the same (`shape.declared.answers_to`)."""
    return (holds_ask(declaration.ask, card["ask"]) and card["form"] is None
            and answers_to(declaration, card["options"]) is not None)


def _page_came_first(newest: tuple[str, dict] | None, asked_at: float) -> bool:
    """Whether the scanner's page of a declared question came before its declaration's acceptance (C8.12, "One wait,
    one row"): the chat's newest agent message, `newest` (`store.newest_message`), is a prose question's page, in
    the pane's format and kept under its page's key (CC-9), that the gateway first read at or after `asked_at`, the
    timestamp of the response that asked. It is known by that time and by being the newest, never by its text, which
    is the pane's and may be wrapped."""
    if newest is None:
        return False
    source_key, message = newest
    return (message["format"] == "pane" and source_key.startswith(_PROSE_KEY)
            and parse_ts(message["at"]) >= asked_at)


def _with_response(chat: dict, message: dict) -> dict:
    """`chat` with `message`, the response that asked a declared question, as the agent's message, as a copy (C8.12):
    John's turn, and back in its run when it was done for now or answered in the pane (§7.3). While no agent message
    of the chat is newer, it joins as the reply to an ask of John's own does (`executors.conductor._with_reply`): the
    chat's `since` and newest agent message its time, the chat's ask, chips and own risk its own (C1.1, C1.2), and an
    earlier prose question's hold on withdrawal's rule 3 ended (CC-9). A response older than the chat's newest agent
    message, one that the gateway stamped when it read it, joins behind that message, which the chat goes on
    showing."""
    newest = chat["chat"]["last_agent_at"]
    if newest is None or parse_ts(message["at"]) >= parse_ts(newest):
        return _with_reply(chat, message, "john", bring_back=True)
    out = copy.deepcopy(chat)
    out["chat"]["turn"] = "john"
    if out["state"] in _BROUGHT_BACK:
        out = reopen(out)
    out["stream"] = stream_of(out)
    return out
