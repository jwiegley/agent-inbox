"""Currency (design section 4.8; contracts C1.4, C1.5, C1.8's rules 9 to 12; John's decision of 2026-11-29, J82): the
Inbox page holds only what is current and can be acted on. An item stays in the stream only while its session still
exists on its host and is not stopped, while the turn that asked is still its session's newest, while it asks John
something, and while a notice says what is still true and is no more than a day old; one that fails a rule leaves the
stream by itself and is listed in the history with its reason. Nothing is deleted, and no state is new: a question or a
chat leaves as `resolved_elsewhere`, a notice as `cleared`.

The rules are private methods of the engine, which mixes this class in beside `withdrawal.Withdrawal`, and the tick
applies them once withdrawal's eight are done (`_current`), to the items that are `open` in the stream and to no
other. Nothing leaves on doubt (design section 4.8):

- an item that is `held`, `sending`, `awaiting_confirmation`, `uncertain` or `not_applied` is never judged, nor is
  one with a write of John's in flight (`in_flight`): a hold that stands on it, a send of the direct route's to its
  session that is being typed, or a message of his in its chat that has not yet been sent. A close would drop that
  hold as answered in the pane, and take from the page the one place that says what became of his words;
- a host whose last listing was not got, a host that no listing names, and a single listing that lacks a session
  each say nothing of that session (`Currency._session_gone`).

Rule 9, the session is gone (`_session_gone`): the item's session is absent, its host's last listing got and two
clean listings in a row lacking it, or the listing shows it archived, stopped or queued, in each case for
GONE_AFTER_S from the first listing that showed so, which covers a row that did not parse and a restart. A session
in error exists. The reason is `session_ended`. An item that left so comes back when its session is listed again
and its source still holds its question open (`_session_back`), since a host that listed nothing for a while took
no question away; a chat comes back as any chat does, when its agent speaks again.

Rule 10, the session has moved on: the turn that asked is no longer its session's newest. A chat whose turn is the
agent's has had John's answer, from the app or from Discord, and its session works on it: it leaves as `moved_on`
and comes back when the agent speaks again (`_stale`). And the read that withdrawal's rule 5 makes of an open
discussion chat's session, once a minute, shows a session that went on by itself (`went_on`,
`Withdrawal._chat_read`): at work again under a request that the chat knows, having said more under it, or under a
newer request that John did not type.

Rule 11, nothing asked (`asks`; John's decision of 2026-12-01, J93): a chat is in the stream only where its newest
agent turn "is really, genuinely asking me an actual question that needs my long-form response", and leaves as
`nothing_asked` otherwise: a report, a status line, an offer of further work, a question that a yes or a no
settles, a choice among options that the turn names. The judgment is strict, and a turn is shown only on a
confident yes. The fixed rule is `asksrule.needs_words`: the turn's last sentence is an open question, no
sign-off, no request for a go-ahead and no choice, and the turn is not laid out as a report. It judges the chat
that a discussion binds and the chat whose newest agent message is a prose question that the scanner paged and
the engine folded into it (`judged_for_asking`): the scanner's pages were most of what J93 calls useless, a
session's status lines among them. Such a page is shown as well where it ends in a yes or no, a request for a
go-ahead, a choice or a question's box (`asksrule.closed_ask`): the scanner pages what no card and no discussion
carries, so its session's chat is the one place where such a question can reach him, and he wants to see those.
But a page under the scanner's own note of a box or a form, `(... box: answer in the session.)`, asks nothing by
this rule, whatever it reads (BOX_NOTED; J123, J99, J148; the coordinator's ruling of 2026-12-04): the note says
that only the session's terminal answers it, so its chat's row had no button and was his only to mark. Its
session is said to wait in Health instead (`Currency._note_boxes`; C10.1's `dialog_unread`). A
declared chat is not judged: what a session declared, it asks. Nor is a chat of the direct route's own, which
holds John's own conversation with a session and comes back with any reply to an ask of his. And no chat is judged
while its newest agent turn is the reply to a message that John himself sent from the app (`answers_john`; the
coordinator's ruling 11): that reply always brings the chat back, on every route, and the chat then leaves by
Done for now, by rule 9, or by rule 10 when its session goes on to something else.

Where gateway.toml says `asks_model = "jev"`, a model reads the turn in place of the fixed rule (`asksmodel`; the
coordinator's rulings 1 to 3, and J93 for what it is asked and its bar): never for a Positron item, never in
development, never awaited in the tick, and one number for a turn, kept in the store. Until a turn's reading is
back nothing is known of it: an open chat stays, and a chat out of the stream waits there.

Rule 12, a notice past its day (`Currency._expired`): a notice stays only while what it reports is still true,
and an event's notice, which nothing ever clears, for no longer than NOTICE_DAY_S. It leaves as `cleared`,
`expired`. A notice whose condition is still open never expires, however old: a gateway's own notice whose
episode is open, a page that the latest pass still lists, and a held key whose hold the pass still carries. (A
stall is no item, and one stored before J92 leaves by withdrawal's rule 6.) Nor does a security notice
(SECURITY_CHECKS; the coordinator's ruling 5), open, settled or an event's, nor the notice of an answer of John's
that was not applied (NEVER_EXPIRE).

Nothing enters the stream to leave it at once (the coordinator's ruling 10): a chat that one of these rules keeps
out (`Currency._kept_out`) is stored closed when it is new, and neither an agent's new message, nor the direct
route's reply, nor a prose question that the scanner paged brings it back (`Withdrawal._chat_evidence`,
`executors.conductor._replied`, `Currency._folding`).
"""
import copy
import json
import re
import sqlite3
from collections.abc import Iterable, Mapping
from typing import TYPE_CHECKING

from agent_inbox.asksrule import CLOSED_CLAUSES, OPEN_QUESTION, WORDS_CLAUSES, closed_clause, words_clause
from agent_inbox.clock import parse_ts
from agent_inbox.executors.discussion import undelivered
from agent_inbox.lifecycle import close, reopen
from agent_inbox.logrule import log_event
from agent_inbox.notify.policy import arrive_again, level_of
from agent_inbox.readers.scanstate import location_clean
from agent_inbox.readers.wardenheld import SEND_OP as WARDEN_OP
from agent_inbox.receipts import writer_of
from agent_inbox.shape.chats import shown_digest
from agent_inbox.shape.fleet import halted
from agent_inbox.shape.pages import local_only
from agent_inbox.sources import Snapshot
from agent_inbox.store import IN_FLIGHT_STATES, get_item, meta_get, meta_set, newest_message, open_items, txn
from agent_inbox.suggested import SEND_OP as SUGGESTED_OP

if TYPE_CHECKING:  # the context's own module needs nothing of this one
    from agent_inbox.context import Context

# A tool_use_id as `thread_transcript.py` reads one: Claude's `toolu_`, then the characters of the reader's TOKEN,
# `[A-Za-z0-9_.-]`, 160 in all at most (director/thread_transcript.py:36).
_TOOL_USE_ID = re.compile(r"toolu_[A-Za-z0-9_.-]{1,154}")
_READS = ("pending", "completed")  # `thread_transcript.py`'s outcomes of a `question` read that read the transcript
GONE_AFTER_S = 120.0  # rule 9: a session is gone once the listings have shown it gone for this long, and twice
# A message of John's that its route has yet to type into its session (C2.2's delivery states): in its hold, being
# sent, or saved with the director, whose worker has not sent it yet.
_ON_ITS_WAY = ("in_hold", "sending", "saved", "waiting", "not_picked_up")
_LEFT_WITH_SESSION = ("resolved_elsewhere", "cleared")  # the states rule 9 leaves an item in
NOTICE_DAY_S = 86400.0  # rule 12: an event's notice, and one whose condition is no longer known open, leaves this old
# The gateway's notices that never expire (the coordinator's ruling 5, and for `ha-refused`, the one sign of a forged
# call, the ruling on this module's first report): each says that something John did not do was done in his name
# or to his gateway, and stays until he reads it or its condition clears.
SECURITY_CHECKS = ("roster-unseen", "breaker", "ha-refused")
# Every notice of the gateway's that never expires: the three, and `not-applied`, which says that an answer of John's
# own did not take (the coordinator's ruling on the review of 8c4abc88): he must come to know it, however late.
NEVER_EXPIRE = (*SECURITY_CHECKS, "not-applied", "not-delivered")
_SEND_REPLY = "reply:send:"  # the source key's head of a reply to a send of the direct route's (`SEND_REPLY_KEY`)
_APP_TURN_REPLY = "reply:app:"  # and of the reply to a discussion's turn whose event is the app's (C8.4)
_APP_TURN = "turn:app:"  # and of such a turn's own message, John's (`executors.discussion.turn_key`)
_PROSE = "prose:"  # and of a prose question that the scanner paged and the engine folded into the chat (CC-9)
PAGED_LETTERS_LEAST = 16  # a page of fewer letters and digits than this is no evidence of the reply it stands in
_SHOWN = "shown:"  # and of a message that the director showed after a hold (C8.3)
READING_BACK_S = 3600.0  # rule 11: a chat stored closed while the model's reading was to come is looked at this long
# One row for one question: a chat that a question of its session took out comes back no sooner than this after a
# question of the session last stood, so that one call's item follows another without the chat showing between them. It
# is the reader of Pi's files' pace for a remote.
QUESTION_QUIET_S = 30.0
UNDER_QUESTION = "chats_under_question"  # meta's key: the ids of the chats that a question of their session took out
# A row of `items` that is a question of its session standing (`Currency._note_questions`), its one parameter
# IN_FLIGHT_STATES as JSON
QUESTION = ("(stream IS NOT NULL OR state IN (SELECT value FROM json_each(?))) AND id >= 'page:' AND id < 'page;' "
            "AND json_extract(data, '$.native.tool_use_id') IS NOT NULL")


def in_flight(db: sqlite3.Connection, item: dict) -> bool:
    """Whether a write of John's to `item` is on its way, so that no rule of currency may close the item under it: a
    hold that stands on it, whatever its op, a message's and a Done for now's among them; a send of the direct
    route's to its session that agent-deck is called for now, `sending`; or, for a chat, a message of John's in it
    that has not been typed into its session yet (`_ON_ITS_WAY`). A message that was sent, and waits for its reply,
    is not in flight: the session works on it (rule 10)."""
    if db.execute("SELECT 1 FROM holds WHERE target = ? AND state = 'held' LIMIT 1", (item["id"],)).fetchone():
        return True
    session_id = item["asker"]["session_id"]
    if session_id is not None and db.execute("SELECT 1 FROM conductor_sends WHERE session_id = ? AND "
                                             "state = 'sending' LIMIT 1", (session_id,)).fetchone():
        return True
    if item["chat"] is None:
        return False
    return db.execute("SELECT 1 FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'john' AND "
                      "json_extract(data, '$.delivery.state') IN (SELECT value FROM json_each(?)) LIMIT 1",
                      (item["id"], json.dumps(_ON_ITS_WAY))).fetchone() is not None


def _dicts(value: object) -> bool:
    return isinstance(value, list) and all(isinstance(entry, dict) for entry in value)


def _pending_calls(transcript: dict) -> list[dict] | None:
    """The pending AskUserQuestion calls of a `question` result, as `thread_transcript.py` gives them: each with its
    `tool_use_id`, in the form the reader gives one (`_TOOL_USE_ID`), and its `questions`; each question with its
    text, its `options` and, if it has one, its boolean `multiSelect`, as Claude wrote it; each option with a `label`
    and, if it has one, a `description`. The texts, the labels and the descriptions are text. A held read has none,
    nor has the launcher's failure, which lacks the key. None for anything else: a result in another shape joins
    nothing, so that no item serves an id the reader would not have given."""
    calls = transcript.get("pending_questions", [])
    if not (_dicts(calls) and all(isinstance(call.get("tool_use_id"), str)
                                  and _TOOL_USE_ID.fullmatch(call["tool_use_id"]) and _dicts(call.get("questions"))
                                  for call in calls)):
        return None
    for question in (question for call in calls for question in call["questions"]):
        if not (isinstance(question.get("question"), str) and isinstance(question.get("multiSelect", False), bool)
                and _dicts(question.get("options"))
                and all(isinstance(choice.get("label"), str) and isinstance(choice.get("description"), str | None)
                        for choice in question["options"])):
            return None
    return calls


def pending_calls(result: dict) -> list[dict] | None:
    """The calls that a `question` read shows pending, for `went_on`: the read's `pending_questions`
    when it read the transcript, its `outcome` `pending` or `completed`, and names them, in the reader's form
    (`_pending_calls`), an empty list for a transcript with no call pending. None for anything else, which
    proves nothing of any call: a held read, the launcher's failure, any other outcome, a result that lacks the key,
    and a list out of the reader's form."""
    if result.get("outcome") not in _READS or "pending_questions" not in result:
        return None
    return _pending_calls(result)


def went_on(result: dict, chat: dict, said: dict[str, tuple[str, str, str]]) -> bool:
    """Whether `result`, a `question` read of the session of the open chat `chat` whose newest request is one that
    the chat knows, shows that the session went on by itself since it asked (rule 10):

    - its `outcome` is `pending` with no call pending, `pending_questions` an empty list in the reader's form
      (`pending_calls`): it is at work again, with no question of its own open. A read that shows a
      call pending proves nothing here, since that question has an item of its own, or is this one;
    - its `outcome` is `completed` under a `request_id` and a `message_id` other than those of the first such read
      made since the chat's newest agent message, which `said` keeps by the chat's id with the chat's `since`: it
      has said more under the same request, and stopped again. The first read after a new agent message proves
      nothing, and is what the next is held against; so a session that said more before that read is not found
      out by this, and nothing is guessed of it.

    A `held` read, a launcher's failure and a `completed` read that names no message prove nothing."""
    if result.get("outcome") == "pending":
        return pending_calls(result) == []
    request, message = result.get("request_id"), result.get("message_id")
    if result.get("outcome") != "completed" or not (isinstance(request, str) and isinstance(message, str)):
        return False
    now_said = (chat["since"], request, message)
    before = said.get(chat["id"])
    if before is None or before[0] != chat["since"]:
        said[chat["id"]] = now_said
        return False
    return before != now_said


def human_request(result: dict) -> str | None:
    """The newest request that John typed, as a `question` read's `state` names it beside the newest request of any
    kind (`withdrawal._observed_request`): the two differ only by a record that he did not type, as a task's
    notification (C8.3). None for a read that names none, as an older copy's."""
    state = result.get("state")
    human = state.get("human_request_id") if isinstance(state, dict) else None
    return human if isinstance(human, str) and human else None


def judged_for_asking(item: dict) -> bool:
    """Whether `item` is one that rule 11 judges (J93): the chat of a session whose questions the director bound as
    discussions (`source` `discussion`), and a chat of any source while its newest agent message is a prose
    question that the scanner paged and the engine folded into it (`folded_question`; CC-9), but neither while a
    declaration decorates it (`shape` `declared`; C8.12). A steward's question and a notice are never
    judged, nor is a chat of the direct route's own while it holds only John's own conversation with its
    session."""
    return (item["chat"] is not None and item["shape"] != "declared"
            and (item["source"] == "discussion" or folded_question(item)))


def folded_question(chat: dict) -> bool:
    """Whether the newest agent message of `chat` is a prose question that the scanner paged and the engine folded
    into it (`native.kind` `question`; CC-9): the scanner's own reading of what its session shows, a box among it."""
    return chat["native"].get("kind") == "question"


def answers_john(db: sqlite3.Connection, chat: dict, key: str | None = None, *, said: str | None = None,
                 words: str | None = None, discussions: Iterable[object] | None = None) -> bool:
    """Whether the newest agent turn of `chat` is the reply to a message that John himself sent from the app (the
    coordinator's ruling 11): he asked for it and waits on it, so it is shown whether or not it asks. The gateway
    knows it by the source key that the reply is stored under, which names what it answers (C2.2, C8.3, C8.6):

    - `reply:<event>` with an event of the app's, `app:<device>:<message id>` or a notification's
      `app:ha:<iphone|watch>:<message id>` (C8.4): the reply that the discussion's worker matched to a turn which
      the app submitted. A turn whose event is a Discord message's id was written on Discord, and its reply is no
      reply to a message from the app;
    - `reply:send:<send id>` (`executors.discussion.SEND_REPLY_KEY`; `...:end` for a second one, CC-235) of a send
      of the direct route's that typed a write of John's (`johns_write`): his message, a Send again, More, Digest,
      an answer or a drop typed to a steward, and a declared poll's label. The reply to
      his answer to an ask of the agent's own words, a suggested reply's or a held call's (CC-234) answers no message of
      his, nor does one to a send that the store lacks;
    - `shown:<discussion>:<digest>`, a message that the director showed after a hold (C8.3), where it is the
      recovery post of a turn of his from the app that ended held: the late answer to his own message, which the
      worker could match to no turn. The director names such a row by `shape.chats.shown_digest` of the turn's
      event and the row's words, so the row answers him where its digest is that of a message of his in this
      chat, stored under `turn:app:...`, whose delivery is held. The digest is over the words as the director
      wrote them: `words`, where the caller has them, else those of the row of that key among `discussions`,
      the tick's, else the stored message's text, which is the same wherever the sanitizer changed nothing.

    And a page of such a reply is that reply still (J93): where the newest agent message is a prose question that
    the scanner paged (`prose:<page key>`), the chat's newest agent message that is no page is read in its place
    while the page is a part of it, its letters and digits, PAGED_LETTERS_LEAST of them at least, standing among
    that message's, as the pane wraps a message and the scanner pages one paragraph of it. So the scanner's own
    reading of the answer that John waits on does not take that answer from him.

    `key` is the source key of the chat's newest agent message where the caller has it, as before the message is
    stored, and `said` then that message's text; else the store's newest agent message of the chat is read. False
    for a chat with none."""
    text = said
    if key is None:
        newest = newest_message(db, chat["id"], "agent")
        if newest is None:
            return False
        key, text = newest[0], newest[1]["text"]
    if key.startswith(_PROSE):
        paged = _paged_from(db, chat["id"], text)
        if paged is None:
            return False
        key, text = paged
    if key.startswith(_SEND_REPLY):
        row = db.execute("SELECT op, message_id FROM conductor_sends WHERE send_id = ?",
                         (key.removeprefix(_SEND_REPLY).partition(":")[0],)).fetchone()  # (`...:end`; CC-235)
        return row is not None and johns_write(row["op"])
    if key.startswith(_SHOWN):
        return _shown_for_his_hold(db, chat, key, words, discussions, text)
    return key.startswith(_APP_TURN_REPLY)


def _letters(text: str | None) -> str:
    """The letters and digits of `text`, in order, case folded: what a pane keeps of a message however it wraps it
    and whatever markdown it renders (as the engine's fold reads a page against a reply)."""
    return "".join(ch for ch in (text or "").casefold() if ch.isalnum())


def _paged_from(db: sqlite3.Connection, chat_id: str, page: str | None) -> tuple[str, str | None] | None:
    """The source key and the text of the newest agent message of the chat `chat_id` that is no page of the
    scanner's, where the page `page` is a part of it (`answers_john`); None where the chat has no such message,
    where the page has fewer than PAGED_LETTERS_LEAST letters and digits, and where they do not stand among the
    message's."""
    letters = _letters(page)
    if len(letters) < PAGED_LETTERS_LEAST:
        return None
    row = db.execute("SELECT source_key, data FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = "
                     "'agent' AND source_key IS NOT NULL AND substr(source_key, 1, 6) != ? "
                     "ORDER BY at DESC, seq DESC LIMIT 1", (chat_id, _PROSE)).fetchone()
    if row is None:
        return None
    text = json.loads(row["data"])["text"]
    return (row["source_key"], text) if letters in _letters(text) else None


def _shown_for_his_hold(db: sqlite3.Connection, chat: dict, key: str, words: str | None,
                        discussions: Iterable[object] | None, text: str | None) -> bool:
    """Whether the `shown:` row of `key` is the recovery post of a held turn of John's from the app in `chat`
    (`answers_john`)."""
    _, _, named = key.partition(":")
    discussion_id, _, digest = named.rpartition(":")
    if words is None:
        words = next((row.context for discussion in discussions or () if discussion.id == discussion_id
                      for row in discussion.rows if row.kind == "shown" and row.digest == digest), None)
    if words is None and text is None:
        stored = db.execute("SELECT data FROM messages WHERE source_key = ? AND chat_id = ?",
                            (key, chat["id"])).fetchone()
        text = None if stored is None else json.loads(stored["data"])["text"]
    words = text if words is None else words
    if not words:
        return False
    his = db.execute("SELECT source_key FROM messages WHERE chat_id = ? AND source_key >= ? AND source_key < ? AND "
                     "json_extract(data, '$.from') = 'john' AND "
                     "substr(json_extract(data, '$.delivery.state'), 1, 5) = 'held_'",
                     (chat["id"], _APP_TURN, _APP_TURN[:-1] + ";")).fetchall()
    return any(shown_digest(row["source_key"].removeprefix("turn:"), words) == digest for row in his)


def waits_on_held(db: sqlite3.Connection, chat: dict) -> bool:
    """Whether `chat` shows a message of John's that ended held and that the session has not answered: his newest
    message in it that he did not take back (`his_newest`) is held (C2.2's `held_unsent`, `held_uncertain`,
    `held_no_reply`) and no message of the agent's own stands after it, as the chat lists them (`at`, then `seq`).
    A message that the director showed after a hold, a `shown:` row (C8.3), is none: it is the director's word
    about the hold, the recovery post among them, and lands while the session may still be at work on his message,
    so it does not end the wait (the re-review of the first fix). The chat came back to the stream for that hold's
    line (C1.8's rule 10), and while it stands
    so a session that is at work under a request the chat knows is, as far as anyone can tell, still at work on
    his own message: rule 5's read does not take that for a session that went on (`Withdrawal._chat_read`). Read
    from the store, so a restart loses nothing of it."""
    his = his_newest(db, chat["id"])
    if his is None or not str((his["delivery"] or {}).get("state")).startswith("held_"):
        return False
    return _none_of_the_agents_after(db, chat, his)


def _none_of_the_agents_after(db: sqlite3.Connection, chat: dict, his: dict) -> bool:
    """Whether no message of the agent's own stands after `his`, a message of John's in `chat`, as the chat lists
    them (`at`, then `seq`); a message that the director showed after a hold, a `shown:` row, is none."""
    after = db.execute(
        "SELECT 1 FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'agent' AND "
        "(source_key IS NULL OR substr(source_key, 1, 6) != ?) AND (at > ? OR (at = ? AND seq > ?)) LIMIT 1",
        (chat["id"], _SHOWN, his["at"], his["at"], his["seq"])).fetchone()
    return after is None


def his_newest(db: sqlite3.Connection, chat_id: str) -> dict | None:
    """The chat's newest message of John's that he did not take back, placed as a chat lists its messages (`at`,
    then `seq`): one that his Undo `cancelled` (C2.2) was never sent and is no message of his for the rules that
    read his newest one (`waits_on_held`, `stands_undelivered`, `engine._fold_kept`; CC-181), so that a line which
    he typed and took back leaves a chat standing for what it stood for. None when the chat has none."""
    row = db.execute("SELECT data FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'john' AND "
                     "COALESCE(json_extract(data, '$.delivery.state'), '') != 'cancelled' "
                     "ORDER BY at DESC, seq DESC LIMIT 1", (chat_id,)).fetchone()
    return None if row is None else json.loads(row["data"])


def stands_undelivered(db: sqlite3.Connection, chat: dict) -> bool:
    """Whether `chat` stands in the stream for a message of John's that parked it and did not reach its session
    (C3.4, C1.8; CC-180; the coordinator's rule of 2026-12-09): his newest message in it is one whose
    delivery says so (`executors.discussion.undelivered`) and that brought the chat back, its row of `answers`
    marked `park_back` (`executors.discussion.back_undelivered`), and no message of the agent's own stands after
    it, as the chat lists them (`at`, then `seq`), a message that the director showed after a hold being none
    (`waits_on_held`). He pressed a link, was told that it was sent, and the chat came back to say that it did not
    go: while it stands so it is a row until he puts it down or writes in it, or its session answers, and no rule
    of the tick takes it out, whatever the session's state (`Currency._current`, and withdrawal's rules 3 and 5).
    His own Done for now closes it by its own call, his next message is then his newest, and the session's answer
    stands after it: each ends this, and the chat is judged as any again. Read from the store, so a restart loses
    nothing of it."""
    his = his_newest(db, chat["id"])
    if his is None or not undelivered(his["delivery"]):
        return False
    row = db.execute("SELECT CASE WHEN json_valid(payload) THEN json_extract(payload, '$.park_back') END AS back "
                     "FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'message'",
                     (writer_of(his), his["message_id"])).fetchone()
    if row is None or row["back"] != 1:
        return False
    return _none_of_the_agents_after(db, chat, his)


def johns_write(op: str) -> bool:
    """Whether a send of the direct route's, by its `op`, typed a write of John's own into
    its session: every send but an
    answer to a question that the agent asked in its own words, a reply that it suggested or his own in its place
    (`suggested.SEND_OP`), and an answer to a call that pi-warden held (`readers.wardenheld.SEND_OP`), which carry
    the agent's ask on and no message of his: the reply to it is judged as the agent's any turn is (CC-234), so a
    report that asks nothing makes no row."""
    return op not in (SUGGESTED_OP, WARDEN_OP)


# The clause of rule 11 that decided for an item (`asks_by`), a code of this fixed list, in the rule's own order:
# an item that the rule does not judge; the director's notice of a goal draft; the reply to a message of John's
# own; a page's closed ask, by its form (`asksrule.CLOSED_CLAUSES`); the fixed rule's reading for the words that a
# turn needs (`asksrule.WORDS_CLAUSES`: `open_question` asks, each other names the clause that the turn failed);
# and the model's reading, yes, no, or still to come.
BOX_NOTED = "page_box_note"  # the closed clause of a page under the scanner's note of a box or a form
CLAUSES: tuple[str, ...] = ("not_judged", "local_only", "reply_to_john", *CLOSED_CLAUSES, *WORDS_CLAUSES,
                            "model_yes", "model_no", "model_pending")
DECIDED_MOST = 2000  # the items whose last logged clause is remembered (`asks`), the oldest forgotten first


def asks(ctx: "Context", item: dict, said: str | None = None, key: str | None = None, *,
         sessions: Mapping[str, object] | None = None, discussions: Iterable[object] | None = None) -> bool | None:
    """Whether `item` asks John a question that needs his own written answer (rule 11; `asks_by`, which says all
    of it), and the log's line of the clause that decided: `asks.decided`, with the item's id and the clause's
    code, one of CLAUSES, and nothing else, no word of the turn, no title and no length. The line is written when
    the clause for that item is not the one last logged for it, so a chat judged at every tick has one line for
    each change of what decides for it, and one more after a restart. By it the rows that John dismisses are
    counted by clause, with no word of any session read (the coordinator's ruling of 2026-12-04, on J137)."""
    asked, clause = asks_by(ctx, item, said, key, sessions=sessions, discussions=discussions)
    logged = ctx.asks_decided
    if logged.get(item["id"]) != clause:
        logged[item["id"]] = clause
        for old in list(logged)[:max(0, len(logged) - DECIDED_MOST)]:
            del logged[old]
        log_event("asks.decided", item=item["id"], clause=clause)
    return asked


def asks_by(ctx: "Context", item: dict, said: str | None = None, key: str | None = None, *,
            sessions: Mapping[str, object] | None = None,
            discussions: Iterable[object] | None = None) -> tuple[bool | None, str]:
    """Whether `item` asks John a question that needs his own written answer, and the clause that decided, one
    of CLAUSES. The first of the two is what follows says, of `asks`; the second names the way by which it was
    reached: `not_judged`; `local_only`; `reply_to_john`; a page's closed ask by its form (`page_...`); the fixed
    rule's clause for a turn that it decides, `open_question` where it asks and else the clause that the turn
    failed; and the model's, `model_yes`, `model_no`, or `model_pending` with None. A turn that the model is not
    given, and one whose call failed, has the fixed rule's clause.

    Whether `item` asks John a question that needs his own written answer (rule 11; J93): True for every item
    that the rule does not judge (`judged_for_asking`), and for a chat whose newest agent turn answers a message
    that John himself sent from the app (`answers_john`, with `key`, that turn's source key where the caller has
    it, and `discussions`, the tick's, for a shown row's own words), which is shown whatever it asks and is never
    given to the model. So is a page of the scanner's (`folded_question`) that ends in a yes or no, a request for
    a go-ahead, a choice or a question's box (`asksrule.closed_ask`): no card and no discussion carries what the
    scanner pages, and the form of such a question is read here, with no model. But a page under the scanner's
    own note of a box or a form asks nothing, False under the clause `page_box_note`, whatever else it reads:
    only the session's terminal answers it (the module's rule 11). For any other judged item, the
    fixed rule's reading of its newest agent turn (`asksrule.needs_words`), unless the context has the model's
    reader (`Context.asks`, there only where gateway.toml says `asks_model = "jev"`): then the model's verdict
    for that turn where its number is kept (`asksmodel.AsksReader.verdict`); the fixed rule's for a turn that is
    never sent, one too long or one that carries a secret-looking sign, and, for now, for one whose call failed;
    and None while that turn's reading is still to come, which this call asks for and never waits for. `said` is
    the turn's text where the caller has it, as before its message is stored; else the text of the chat's newest
    agent message in the store, and where the store holds none, the item's `ask`.

    The model is given nothing of a Positron item (C1.6), nor of a session that the catalog does not list now,
    whatever the item's stored flag says, since that flag is the session's as the chat was last shaped and the
    gateway cannot tell whose work an unlisted session's is: `sessions` is the listing of the caller's tick, by
    session id, and with none given the context's catalog is asked, a context with no catalog listing none. Nor is
    it given anything by a gateway that is not production's, whatever reader its context holds, nor a turn of no
    words. The fixed rule decides each at once.

    Before any of that, a judged item whose newest agent turn is the director's notice that it could not verify a
    Pi session's goal draft (`shape.pages.local_only`; John's J148 of 2026-12-04) asks nothing, whatever its
    source and whatever the form of what stands before the director's words: the model is never asked, and the
    notice is the reply to no message of John's. So a chat that stood on one leaves as `nothing_asked`, and no
    reading brings it back."""
    if not judged_for_asking(item):
        return True, "not_judged"
    turn = said
    if turn is None:
        newest = newest_message(ctx.db, item["id"], "agent")
        turn = item["ask"] if newest is None else newest[1]["text"]
    if local_only(turn):
        return False, "local_only"
    if answers_john(ctx.db, item, key, said=said if key is not None else None, discussions=discussions):
        return True, "reply_to_john"
    said = turn
    closed = closed_clause(said) if folded_question(item) else None
    if closed == BOX_NOTED:  # the scanner's own note of a box: only the session's terminal answers it (J123)
        return False, closed
    if closed is not None:
        return True, closed
    words = words_clause(said)
    fixed = words == OPEN_QUESTION
    if ctx.asks is None or ctx.cfg.env != "prod" or ctx.cfg.asks_model != "jev" or item["positron"]:
        return fixed, words
    if sessions is None:
        sessions = {} if ctx.catalog is None else ctx.catalog.sessions()
    if item["asker"]["session_id"] not in sessions:
        return fixed, words
    if not said or not said.strip():
        return fixed, words
    asked = ctx.asks.verdict(said, fixed)
    if asked is None:
        return None, "model_pending"
    if not ctx.asks.by_model(said):
        return asked, words  # a turn that is never sent, or whose call failed: the fixed rule decided
    return asked, "model_yes" if asked else "model_no"


class Currency:
    """The rules of currency, mixed into the engine as its private methods. They use the engine's context, its
    `_store`, `_close` and `_held_open`. What they keep between ticks is in memory and costs nothing to lose but a
    wait begun again: for each session that the listings show gone, when that was first seen, the listing last
    counted, and how many clean listings in a row have shown it."""

    def _currency_begin(self) -> None:
        self._gone: dict[str, tuple[float, float, int]] = {}  # by session id: first seen gone, last listing, the run
        self._gone_judged: set[str] = set()  # the sessions judged in this tick: the others' runs are forgotten
        self._questions_now: frozenset[str] = frozenset()  # the sessions with a question in the stream, this tick
        self._question_seen: dict[str, float] = {}  # by session id: the last tick at which one of its questions stood
        self._questions_since: float | None = None  # the first tick that looked: nothing is known of before it
        # by session id, the page's key and place of the box that it is said to wait at (`_note_boxes`)
        self._boxes_noted: dict[str, tuple[str, str]] = {}

    def _note_questions(self, snap: Snapshot) -> None:
        """Note, once a tick and before the chats are registered, the sessions that have a question standing: the
        item of a session's own call (C8.13), in the stream or with its answer on
        its way. One query, whatever the number of chats."""
        rows = self.ctx.db.execute(f"SELECT DISTINCT session_id FROM items WHERE session_id IS NOT NULL AND {QUESTION}",
                                   (json.dumps(IN_FLIGHT_STATES),))
        self._questions_now = frozenset(row["session_id"] for row in rows)
        if self._questions_since is None:
            self._questions_since = snap.now
        for session_id in self._questions_now:
            self._question_seen[session_id] = snap.now
        self._question_seen = {session_id: at for session_id, at in self._question_seen.items()
                               if snap.now - at < 10 * QUESTION_QUIET_S}

    def _note_boxes(self, snap: Snapshot) -> None:
        """Note, once a tick and after the pages and the sessions' own calls are registered, the sessions that
        wait at a box which no item carries (`Context.boxes_unread`; C10.1's `dialog_unread`, the coordinator's
        ruling of 2026-12-04 on J123): a listed session of which the scanner's latest pass pages a question
        under its own note of a box or a form (`pages.box_noted`), that page the newest agent message of the
        session's chat, as the fold left it. Such a page makes no row (`asks_by`), so this is where the session
        is said to wait.

        A session is in at the first tick that finds it so, and that tick's time is kept. It is out when a pass
        reads the page's place cleanly and lists the page no more, when another page takes its place, which
        begins its own count, when a question of the session stands, a call's own item, or a reading
        shows a call of it pending, and when the catalog lists the session no more. A pass that lists no page
        there because it could not read the place takes nothing out, nor does a tick with no pass to read.

        The log has one line for each such box, `chat.box_unread`: the chat's id, the reader's reading of the
        session then, a code of `piasks.BOX_WHY`, and the note's own word, `box` or
        `form`; no word of the page. By it the boxes that no item carried are counted by why none did."""
        from agent_inbox.shape.pages import box_noted  # which imports the fixed rule's module, as this one does
        from agent_inbox.withdrawal import _as_served  # which imports this module
        waits = self.ctx.boxes_unread
        p = None if snap.state is None else snap.state.pass_result

        def asked(session_id: str) -> bool:  # `_pending` is the engine's other mixin's (`piasks.NativeAsks`)
            return session_id in self._questions_now or self._pending(session_id) is not None
        found: dict[str, tuple[str, str, str]] = {}  # by session id: the page's key, its place and its note
        for page in () if p is None else p.pages:
            note = box_noted(page)
            if note is None or page.owner not in snap.sessions or asked(page.owner):
                continue
            chat = get_item(self.ctx.db, f"chat:{page.owner}")  # which holds a discussion's page never
            if chat is not None and folded_question(chat) and chat["native"].get("dedupe_key") == page.key:
                found[page.owner] = (page.key, chat["native"]["location"], note)
        for session_id in list(waits):
            key, location = self._boxes_noted[session_id]
            # no pass to read, or one that listed no page there because it could not read the place: nothing is known
            unread = p is None or not location_clean(_as_served(p), location)
            if (session_id not in snap.sessions or asked(session_id)
                    or not (unread or found.get(session_id, (None,))[0] == key)):
                del waits[session_id], self._boxes_noted[session_id]
        for session_id, (key, location, note) in found.items():
            if session_id in waits:
                continue
            session = snap.sessions[session_id]
            waits[session_id] = (snap.now, session.host)
            self._boxes_noted[session_id] = (key, location)
            log_event("chat.box_unread", item=f"chat:{session_id}", note=note,
                      why=self._unclaimed(session, p.started_at))

    def _under_question(self, chat: dict, now: float, *, entering: bool) -> bool:
        """Whether a question of its session keeps `chat` out of the stream (C1.8, "One row for one question"):
        only a chat that a discussion binds, `source` `discussion`, and one whose newest agent message is a prose
        question that the scanner paged (`folded_question`), which is the scanner's reading of the same box. An
        open chat leaves only while a question of its session stands, as this tick noted (`_note_questions`). A
        chat that would enter or come back (`entering`) is kept out for longer, so that it does not show between
        two rows of one box: also while a question of the session stood under QUESTION_QUIET_S ago; and while the
        reader of Pi's files shows a call of the session pending.

        And every chat of a session whose reading shows a call that pi-warden held waiting on the user
        (`piasks.NativeAsks._warden_holds`): there the agent's question is its own prose, the newest message of
        the chat whatever brought it there, the reply to a message that John sent from the Inbox among it, and
        the hold's item is that question's one row. So too a message that suggests replies (CC-234): its poll is
        its one row, and once he has acted on the poll the chat stays out as long as that message is the
        session's newest, whether or not it would enter (`piasks.NativeAsks._acted_on`)."""
        session_id = chat["chat"]["session_id"]
        if session_id is None or not (chat["source"] == "discussion" or folded_question(chat)
                                      or self._warden_holds(session_id)):  # the engine's other mixin's
            return False
        if self._acted_on(session_id):  # his act on the poll of the session's newest message ended its ask (CC-234)
            return True
        if session_id in self._questions_now:
            return True
        if not entering:
            return False
        last = self._question_seen.get(session_id)
        if last is not None and now - last < QUESTION_QUIET_S:
            return True
        return self._pending(session_id) is not None  # the engine's other mixin's (`piasks.NativeAsks`)

    def _taken_out(self) -> list[str]:
        """The ids of the chats that a question of their session took out, as meta keeps them, oldest first."""
        try:
            kept = json.loads(meta_get(self.ctx.db, UNDER_QUESTION) or "[]")
        except ValueError:
            return []
        return [chat_id for chat_id in kept if isinstance(chat_id, str)] if isinstance(kept, list) else []

    def _note_taken_out(self, chat_id: str, *, out: bool) -> None:
        """In the caller's transaction, or its own: note that the chat `chat_id` was taken out by a question of its
        session (`out`), or is so no longer."""
        kept = self._taken_out()
        if (chat_id in kept) == out:
            return
        kept = [*kept, chat_id] if out else [one for one in kept if one != chat_id]
        with txn(self.ctx.db):
            meta_set(self.ctx.db, UNDER_QUESTION, json.dumps(kept, separators=(",", ":")))

    def question_holds(self, chat: dict, now: float) -> bool:
        """Whether a question of its session keeps `chat`, a chat out of the stream, from coming back now
        (`_under_question`), noting it, where one does, as a chat that comes back when the question has gone
        (`_question_back`). For whatever would bring a chat back outside the tick's own rules: the direct route's
        reply (`executors.conductor._replied`)."""
        held = self._under_question(chat, now, entering=True)
        if held:
            self._note_taken_out(chat["id"], out=True)
        return held

    def _question_back(self, snap: Snapshot) -> None:
        """Each chat that a question of its session kept out, back in the stream once no question of the session
        keeps it out (`_under_question`) and the ordinary rules have it current (`_kept_out`): its newest turn
        still asks, or answers a message of John's own. The chats are those noted in the store: one that the
        question took out of the stream, `superseded`, and one that was out already, done for now or resolved
        elsewhere for whatever reason, when something that would have brought it back came under the question, an
        agent's new message (`Withdrawal._chat_evidence`) or the direct route's reply (`question_holds`). A chat
        whose return waits on something that may pass, its turn the agent's or its reading by the model still to
        come, stays noted, so that a turn which ends held brings it back here (C1.8's rule 10 looks for
        `moved_on`, which a chat that a question took out is not). One that the ordinary rules keep out for good,
        asking nothing or its session gone, is forgotten, and comes back as any chat does; so is one that
        something else has since brought back. A chat that was out already and comes back with the answer to a
        message of John's own, and notifies, arrives again for the notifier, as it would have without the
        question (C7.9). What is kept is in the store, so a restart loses none; but what stood a moment before a
        restart is not known after it, so none comes back until QUESTION_QUIET_S have passed since the first
        tick."""
        from agent_inbox.withdrawal import _BROUGHT_BACK  # which imports this module
        if self._questions_since is None or snap.now - self._questions_since < QUESTION_QUIET_S:
            return
        for chat_id in self._taken_out():
            try:
                chat = get_item(self.ctx.db, chat_id)
                if chat is None or chat["chat"] is None or chat["state"] not in _BROUGHT_BACK:
                    self._note_taken_out(chat_id, out=False)
                    continue
                back = reopen(chat)
                code, waits = self._kept_out(back, snap)
                if waits:
                    continue
                with txn(self.ctx.db):
                    if code is None:
                        stored = self._store(back, chat, snap.now)
                        if ((chat["reason"] or {}).get("code") != "superseded" and level_of(stored) is not None
                                and answers_john(self.ctx.db, stored, discussions=(
                                    None if snap.discussions is None else snap.discussions[0]))):
                            arrive_again(self.ctx.db, chat_id, snap.now)
                    self._note_taken_out(chat_id, out=False)
            except Exception as error:
                log_event("withdraw.failed", item=chat_id, error=type(error).__name__.lower())

    def _current(self, snap: Snapshot) -> None:
        """The rules of currency over the items that are `open` in the stream, each item in a guard of its own, and
        then the return of what left with a session that is listed again (`_session_back`)."""
        for item in open_items(self.ctx.db):
            if item["state"] != "open" or item["stream"] is None:
                continue
            try:
                found = self._stale(item, snap)
                if found is None or in_flight(self.ctx.db, item):
                    continue
                if item["chat"] is not None and stands_undelivered(self.ctx.db, item):
                    continue  # back for his message that did not go: a row until he or its session ends it
                state, code = found
                with txn(self.ctx.db):
                    self._close(item, state, code, snap.now, None)
                    # A discussion's chat that a question of its session took out comes back when the question
                    # has gone. A folded question's does not: what it asked was the question's own box, so it
                    # comes back as any chat does, with its session's next message or the scanner's next asking.
                    if code == "superseded" and item["source"] == "discussion":
                        self._note_taken_out(item["id"], out=True)
            except Exception as error:  # one item that no rule can read is not the others'
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
        self._session_back(snap)
        self._question_back(snap)
        self._reading_back(snap)
        self._gone = {session_id: run for session_id, run in self._gone.items() if session_id in self._gone_judged}
        self._gone_judged = set()

    def _stale(self, item: dict, snap: Snapshot) -> tuple[str, str] | None:
        """The state and C1.5's code that `item`, `open` in the stream, leaves with by the first rule of currency
        that it fails; None while it is current, and while nothing says otherwise."""
        if self._session_gone(item, snap):
            return ("cleared" if item["kind"] == "notice" else "resolved_elsewhere"), "session_ended"
        if item["chat"] is not None:
            code, _ = self._kept_out(item, snap, gone=False, entering=False)
            return None if code is None else ("resolved_elsewhere", code)
        if item["kind"] == "notice" and self._expired(item, snap):
            return "cleared", "expired"
        return None

    def _expired(self, notice: dict, snap: Snapshot) -> bool:
        """Whether `notice`, an open notice, is past its day (rule 12): its condition is not known to be open, and
        NOTICE_DAY_S has passed since it began to stand as an event's notice does.

        A gateway's own notice, `pipe:<check>:<episode>`: never one of NEVER_EXPIRE; never while its episode is
        the check's open one (`health.Notices.open`); else a day from its `since`, or, for a condition that was
        settled (`health.Notices.settle`), which leaves its notice as an event's, from the settling, the episode's
        `cleared_at`, so that a notice that stood for days as a condition has its day as an event's too.

        A page, `page:<key>`: never while its condition stands as far as the scanner says (`_page_stands`), nor
        while that cannot be told, as on a pass that could not read the page's place; else a day from its `since`.
        Any other notice never expires."""
        prefix, _, rest = notice["id"].partition(":")
        begun = parse_ts(notice["since"])
        if prefix == "pipe":
            check, _, episode = rest.rpartition(":")
            if check in NEVER_EXPIRE:
                return False
            row = self.ctx.db.execute("SELECT episode, open, cleared_at FROM checks WHERE name = ?",
                                      (check,)).fetchone()
            if row is not None and str(row["episode"]) == episode:
                if row["open"]:
                    return False
                begun = max(begun, row["cleared_at"] or begun)
        elif prefix != "page" or self._page_stands(notice, snap) is not False:
            return False
        return snap.now - begun > NOTICE_DAY_S

    def _page_stands(self, page: dict, snap: Snapshot) -> bool | None:
        """Whether the condition of `page`, a `page:` notice, still stands by what the scanner last said, or None
        where that cannot be told: it stands while the latest pass lists its page, and a held key's while that
        pass's `recovery_holds` carry its hold, None while they are out of their form (C8.10); with no pass read,
        None. A pass that does not list the page says
        that its condition is gone only where it read the page's place: None where it did not read the page's
        location cleanly (`location_clean`, as rule 6 asks it, by the location as the item holds it), its host
        not listed or an error at the place itself, and for a stale steward's page where the pass's check of the
        stewards failed whole. Such a pass lists no page there because it could not look, and the next may list
        it again."""
        from agent_inbox.withdrawal import _STEWARD_CHECK, _as_served  # which imports this module
        kind = page["native"]["kind"]
        p = None if snap.state is None else snap.state.pass_result
        if p is None:
            return None
        if page["id"] in {listed.item_id for listed in p.pages}:
            return True
        served, location = _as_served(p), page["native"]["location"]
        if not location or not location_clean(served, location):
            return None
        if kind == "steward" and _STEWARD_CHECK in served.failed_locations:
            return None
        if kind == "held":
            return None if p.holds is None else page["native"]["dedupe_key"] in p.holds
        return False

    def _kept_out(self, chat: dict, snap: Snapshot, *, gone: bool | None = None, said: str | None = None,
                  key: str | None = None, entering: bool = True) -> tuple[str | None, bool]:
        """What keeps `chat`, a `chat:` item, out of the stream, as C1.5's code, and whether its entering waits on
        something that may pass with no new message of the agent's: `session_ended`, its session gone (`gone`,
        read here when not given); `superseded`, a question of its session standing in the stream, or, for a chat
        that would enter (`entering`, false only for an open chat), one that stood a moment ago
        (`_under_question`; "One row for one question"), which passes when the question goes; `moved_on`, its
        turn the agent's, which passes when that turn is finished, unless a declaration stands on it, whose own
        rule judges it (C8.12); `nothing_asked`, its newest agent turn asking nothing that needs John's own
        written answer (`asks`, with `said` and `key`, that turn's text and its source key where the caller has
        them; J93), which a reply to a message of John's own from the app never is (`answers_john`). (None, True)
        says that nothing is known against the chat yet, but that the model's reading of its newest turn is still
        to come: an open chat stays, since nothing leaves on doubt, and one out of the stream waits there, since
        nothing enters to leave at once. (None, False) for a chat that may be in the stream.

        It is asked of an open chat by `_stale`, of a new chat before it is first stored (`_entering`), of a
        chat that an agent's new message would bring back (`Withdrawal._chat_evidence`), and of one that a paged
        prose question would bring in (`_folding`)."""
        from agent_inbox.declared import standing  # the engine's other mixin's module, which imports withdrawal's
        if self._session_gone(chat, snap) if gone is None else gone:
            return "session_ended", False
        if self._under_question(chat, snap.now, entering=entering):
            return "superseded", True
        if chat["chat"]["turn"] == "agent" and standing(self.ctx.db, chat["id"]) is None:
            return "moved_on", True
        asked = asks(self.ctx, chat, said, key, sessions=snap.sessions,
                     discussions=None if snap.discussions is None else snap.discussions[0])
        if asked is None:
            return None, True
        return (None, False) if asked else ("nothing_asked", False)

    def _entering(self, chat: dict, snap: Snapshot, said: str | None = None, key: str | None = None) -> dict:
        """`chat`, a new chat that the store does not hold yet, as it is first stored: as it is, in the stream, or
        closed `resolved_elsewhere` for the reason that keeps it out (`_kept_out`), so that a chat which is not
        current is listed in the history and never shown in the stream (the coordinator's ruling 10). One whose
        reading by the model is still to come is stored closed as asking nothing meanwhile, and enters once the
        reading says that it asks (`Withdrawal._chat_evidence`, which registration notes it for, and
        `_reading_back` after a restart). `said` and `key` are its newest agent turn's text and source key, which
        the store does not hold yet."""
        code, waits = self._kept_out(chat, snap, said=said, key=key)
        if code is None and not waits:
            return chat
        if code == "superseded":  # it enters once no question of its session stands (`_question_back`)
            self._note_taken_out(chat["id"], out=True)
        return close(chat, "resolved_elsewhere", code or "nothing_asked", snap.now, self.ctx.cfg.tz,
                     reach=self._reach(chat))

    def _folding(self, folded: dict, before: dict | None, snap: Snapshot, said: str | None = None,
                 key: str | None = None) -> dict:
        """`folded`, a chat with a prose question of the scanner's folded into it (`engine._with_prose`,
        `engine._asking_at`), as it is stored, `before` what the store held of it, None for a new chat: as it is
        where the fold brought it nowhere, and where the chat was in the stream already, which `_stale` judges at
        the tick's end; else as it is only where it is current (`_kept_out`), so that a page that asks nothing
        which needs John's own words never shows its chat for a tick (J93; the coordinator's ruling 10). A new
        chat that is not current is stored closed `resolved_elsewhere` for the reason that keeps it out, as
        `_entering` stores one. A chat that was out of the stream stays as it left, in its state and with its
        reason, as a discussion's chat that takes a report does, and is parked no longer unless its entering
        waits. The message is the chat's all the same, and the chat is reached from the Fleet. One whose entering
        waits on something that may pass, the model's reading or a turn of the agent's, is noted for rule 5 to
        bring in where it is then current (`Withdrawal._chat_evidence`; `_reading_back` after a restart); one
        that a question of its session keeps out is not, as a folded question that such a question took out is
        not (`_current`): what it asked was that question's own box. `said` and `key` are the page's text and the
        source key that its message will have, where the store does not hold the message yet."""
        if folded["stream"] is None or (before is not None and before["stream"] is not None):
            return folded
        code, waits = self._kept_out(folded, snap, said=said, key=key)
        if code is None and not waits:
            return folded
        if waits and code != "superseded":
            self._new_agent_messages.add(folded["id"])
        if before is None:
            return close(folded, "resolved_elsewhere", code or "nothing_asked", snap.now, self.ctx.cfg.tz,
                         reach=self._reach(folded))
        out = copy.deepcopy(folded)
        out.update(state=before["state"], stream=before["stream"], reason=copy.deepcopy(before["reason"]),
                   escapes=copy.deepcopy(before["escapes"]))
        out["marks"]["returned"] = before["marks"]["returned"]
        out["chat"]["parked"] = before["chat"]["parked"] and waits
        return out

    def _reading_back(self, snap: Snapshot) -> None:
        """While the model reads (`Context.asks`): each chat that left as `nothing_asked` in the last
        READING_BACK_S and that asks after all, by the verdict now kept for its newest agent turn, back in the
        stream where it is current. That is a chat stored closed while its reading was still to come, whose note
        a restart lost; its verdict is asked for again here where the store keeps none. With no reader nothing is
        read: a chat that the fixed rule took out comes back when its agent speaks again and asks."""
        if self.ctx.asks is None:
            return
        rows = self.ctx.db.execute(
            "SELECT data FROM items WHERE stream IS NULL AND state = 'resolved_elsewhere' AND id >= 'chat:' AND "
            "id < 'chat;' AND closed_at >= ? AND json_extract(data, '$.reason.code') = 'nothing_asked' ORDER BY seq",
            (snap.now - READING_BACK_S,)).fetchall()
        for row in rows:
            chat = json.loads(row["data"])
            try:
                back = reopen(chat)
                if self._kept_out(back, snap) == (None, False):
                    self._store(back, chat, snap.now)
            except Exception as error:
                log_event("withdraw.failed", item=chat["id"], error=type(error).__name__.lower())

    def _session_gone(self, item: dict, snap: Snapshot) -> bool:
        """Whether the session of `item` is gone (rule 9): the catalog lacks it, or lists it archived, stopped or
        queued (`shape.fleet.halted`), by a listing of its host that was got, and has shown so in two clean listings
        or more in a row, for GONE_AFTER_S from the first of them. Each clean listing counts once, by the time it
        was got, however many ticks read it; a listing that was not got, and a host that no listing names, neither
        count nor break the run; and a listing that shows the session there, in any other status, `error` among
        them, starts it over. False for an item of no session, a gateway's own notice among them."""
        session_id = item["asker"]["session_id"]
        if not session_id:
            return False
        self._gone_judged.add(session_id)
        session = snap.sessions.get(session_id)
        if session is not None and not (session.archived or halted(session)):
            self._gone.pop(session_id, None)
            return False
        host = snap.hosts.get(item["asker"]["host"] if session is None else session.host)
        if host is None or not host.reachable or host.listed_at is None:
            return False
        first, counted, run = self._gone.get(session_id, (snap.now, None, 0))
        if counted != host.listed_at:
            counted, run = host.listed_at, run + 1
        self._gone[session_id] = (first, counted, run)
        return run >= 2 and snap.now - first >= GONE_AFTER_S

    def _session_back(self, snap: Snapshot) -> None:
        """Each item that left with its session, `session_ended`, whose session a listing of its host that was got
        names again, neither archived nor halted, and whose source still holds its question open
        (`Withdrawal._held_open`: a steward's ledger, the pass's pages, a session's menu, a
        declaration that stands), back in the stream. One whose source let it go, or cannot be read, stays out,
        and so does a chat, which comes back when its agent speaks again (design section 7.3)."""
        listed = [session.id for session in snap.sessions.values() if not (session.archived or halted(session))
                  and (host := snap.hosts.get(session.host)) is not None and host.reachable]
        rows = self.ctx.db.execute(
            "SELECT data FROM items WHERE stream IS NULL AND state IN (SELECT value FROM json_each(?)) AND session_id "
            "IN (SELECT value FROM json_each(?)) AND json_extract(data, '$.reason.code') = 'session_ended' "
            "ORDER BY seq", (json.dumps(_LEFT_WITH_SESSION), json.dumps(listed))).fetchall()
        for row in rows:
            item = json.loads(row["data"])
            try:
                if item["chat"] is None and self._held_open(item, snap):
                    self._store(reopen(item), item, snap.now)
            except Exception as error:
                log_event("withdraw.failed", item=item["id"], error=type(error).__name__.lower())
