"""The conductor route (design §7.4 step 6, §7.5, §7.7, §7.8, §12.8; contracts C2.2, C3.3, C3.4, C8.3, C8.6, C11.4):
John's chat messages to a conductor or a steward, and the lines of the steward's own grammar that the app's steward
calls type (`<q-id> more`, `<q-id> drop`, `digest`, `D-<n> undo`; C8.6), each sent into the session by agent-deck,
`session send --json --no-tag --message-file -`, and the reply that the session's transcript gives each, matched into
the session's chat.

`send` makes a send once, under the session's lock, which every executor shares, so that a session takes one send at a
time (§7.4 step 6, §12.2 item 5). Its row of `conductor_sends` is written first, `sending`, before anything is awaited.
Then, under the lock, in this order: the session is read again in the catalog, which must list it, and neither stopped
nor in error (`session_changed`, nothing sent); the write must be allowed on the `conductor` path, a copy approved and
the kill switch, the breaker and the path's pause open (`router_drift`, or `not_sent` for the kill switch and the
breaker); and the session's identity is taken, the approved copy's own `direct_threads.identity_for` (C8.3) through
the launcher's `identity`, and then a `snapshot` baseline of its transcript with that identity (§7.5), both kept in the
send's row just before agent-deck is called, while the row is still `sending`. An identity made of the catalog's fields
would fail the copy's `Live.validate`, and no reply would join; a send whose identity or baseline cannot be had is not
made (`session_changed`), since no reply to it could be matched. The chat then takes a `fresh-context` divider when the
session's `claude_session_id`, as the identity names it, is not the one that the last send to the session took its
identity in (§7.7, UX-9): agent-deck's listing as the copy reads it at the send, which the gateway's catalog follows up
to 10 s behind, so that no restart between two sends goes unseen. The text goes on stdin, and no log holds it or
agent-deck's echo of it (`message`).

What agent-deck answers decides the send. It is `sent` only when it says `success: true` and `tagged: false`, since a
tagged line counts as a peer's (SEC-5); a tagged one (logged `send.tagged`), a timeout, a stdout out of that form and an
exit other than 2 are `uncertain`, since the text may have landed; and an exit of 2, which agent-deck gives only for a
refusal before it types anything (a session it cannot find, an argument it refuses), or a program that could not be
started, is `refused`, `not_sent`. The runner hides a failed exit's stdout, so the exit is all that names the refusal.
No send is ever made again (§7.4). Every call of `send` is a row of `conductor_sends` and a `conductor-send` record,
refused ones included, the record naming the op and the hold that carried it, never text. A send's outcome is written in
one transaction: its row, its record, John's message that it carries, while that is still `sending` as its applier left
it, with the message's row of `answers`, and the chat's turn.

A send cut off between its `sending` row and its settle, by a restart, a crash, the task's cancellation or a failure,
is settled from its row (`settle_cut_off`), never sent again, its record's code `cut_off`: with its baseline kept,
`uncertain`, since the text may have landed, and John's message `Held: input may have landed; check the session`
(§7.6); with none, `refused`, `not_sent`, since agent-deck was never called, and John's message `Not sent`. The
engine's tick settles each such row whose send this process no longer awaits (`match_replies`), and one whose call of
agent-deck has run past its timeout and a grace for the kill and the reap; the gateway's startup settles every one,
since a new process awaits none.

`match_replies` reads, at each engine tick, each `sent` row's transcript from its baseline for the turn that answers its
prompt (`poll`, as the discussion worker reads one, §7.5), its new state kept as the row's baseline while the turn is
still pending, as the worker keeps it, and with it the request that the copy took the prompt as (`request_id`), once a
poll gives it. A completed turn is the agent's message in the session's chat, its text sanitized first (§12.2 item 2,
C0.4), under the source key `reply:send:<send_id>`, and the row turns `replied`. A reply to More or Digest begins the
steward's chat when it has none (§7.1); a reply to John's own asks, his message, More and Digest, brings a chat done for
now back to the stream (§7.3); any reply is the chat's newest agent message, its `since`, its ask and its chips (C1.1,
C1.2).

The reply is marked `after_other_input` when the poll saw another human request first (§7.5, C2.2): the newest request
that the session took before the prompt, which the copy's snapshot finds and each poll carries in its state
(`observed_request_id`, as rule 5 of withdrawal reads it), is not the request of the gateway's previous send to the
session, so a human request that the gateway did not send came between the two. That previous send is the newest one
before it that may have typed something, agent-deck called for it and no refusal its outcome; when no poll gave its
request, or there is none, nothing marks the reply, since any request would then read as other input (rule 5 makes no
read then either). Other input after the baseline is never passed over: the copy's poll takes only the watched prompt
as the first human request after the baseline, and holds when another comes before it or after it
(`thread_transcript.py`'s `_accept`). A poll that the copy holds ends the row, `held`, since no reply can be matched
from that baseline any more, and John's message reads `Held: no reply yet; check the session`; a read that the
launcher failed is made again at the next tick. While a send to a chat waits for its reply the chat's turn is the
agent's.

A chat's messages, the reply, a divider and John's own, are stored withheld in their events when the chat is Positron's
(C1.6; the coordinator's ruling on Task 22: a conductor's chat is Positron's exactly when `is_positron` says so for its
session), and when the chat is not stored, which the gateway can then not tell.
"""
import copy
import json
import sqlite3
from dataclasses import dataclass
from pathlib import Path

from agent_inbox import routercopy
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.config import Config
from agent_inbox.context import Context
from agent_inbox.executors.discussion import app_event, delivery, record_delivery, stored_message, turn_key
from agent_inbox.ids import STEWARD, new_uuid
from agent_inbox.launch import call_launcher, development_env
from agent_inbox.lifecycle import reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.stewards import StewardFiles
from agent_inbox.readers.transcripts import LAUNCHER_FAILED, TIMEOUT_S, Transcripts
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.chats import prose_parts, quick_replies, shape_conductor_chat
from agent_inbox.shape.risk import assess
from agent_inbox.store import get_item, put_item, put_message, txn
from agent_inbox.vocab import DELIVERY, RECEIPTS, REFUSALS, GatewayError
# Rule 5's own, so that each has one copy: the chats that a reply brings back, and the reading of the newest request
# that a read of the copy found in the session's transcript.
from agent_inbox.withdrawal import _BROUGHT_BACK, _observed_request

SEND_TIMEOUT_S = 90.0  # agent-deck's send waits for a ready composer before it types; a send that runs past this is
#                        uncertain and never made again (§7.4)
CUT_OFF_GRACE_S = 30.0  # past SEND_TIMEOUT_S, ample for the runner to kill and reap agent-deck: a send still awaited
#                         then is cut off (`settle_cut_off`)
REFUSED_EXIT = 2  # agent-deck's exit for a refusal before it types: a session it cannot find, an argument it refuses
_GONE = ("stopped", "deleted", "error")  # a session no longer active, as the copy's `Live.validate` reads one
_BEGINS = ("more", "digest")  # the sends whose reply begins the steward's chat when it has none (§7.1)
_JOHNS = ("message", "more", "digest")  # John's own asks, whose reply brings a chat done for now back (§7.3, §7.8)
_DIVIDER = "fresh-context"  # C2.2: "Fresh context 14:40", which the app composes from the message's `at`
_SENT_LINE = DELIVERY[("sent", "conductor")]  # "Sent; no reply matched yet"
_UNCERTAIN_LINE = DELIVERY[("held_uncertain", None)]  # "Held: input may have landed; check the session"
_UNSENT_LINE = DELIVERY[("held_unsent", None)]  # "Held: the session changed; nothing sent"
_NO_REPLY_LINE = DELIVERY[("held_no_reply", None)]  # "Held: no reply yet; check the session"
_NOT_SENT = RECEIPTS[("refused", "not_sent")]  # C11.2's plain "Not sent"
# C11.1's line for a write paused on the conductor path, as C11.4's lines print theirs, without a closing period.
_PAUSED = REFUSALS["router_drift"][1].format(path="conductor").removesuffix(".")


def send_argv(cfg: Config, session: Session) -> list[str]:
    """agent-deck's send to `session`, its text on stdin (`--message-file -`), untagged and answered as JSON, through
    `remote <name>` for a remote's session (§7.4 step 7), with `--` before the session's id (SEC-10). Never `--wait`,
    whose output can be the previous turn's (§7.5)."""
    prefix = [] if session.remote is None else ["remote", session.remote]
    return [cfg.agent_deck, *prefix, "session", "send", "--json", "--no-tag", "--message-file", "-", "--", session.id]


async def send(ctx: Context, session: Session, text: str, *, chat_id: str, op: str, item_id: str | None = None,
               message_id: str | None = None, device_id: str | None = None, hold_id: str | None = None,
               send_id: str | None = None) -> dict:
    """Send `text`, as it is to be typed, to `session` once, for the hold `hold_id` of `device_id`'s write `op` (C2.3),
    its reply to come in the chat `chat_id`, and return `{"state", "code", "send_id"}`: `sent`; `uncertain`; or
    `refused`, its code C11.2's `session_changed`, `router_drift` or `not_sent`; and for a send that `settle_cut_off`
    settled meanwhile, the state that it gave the row, with no code. `send_id` names the send's row of
    `conductor_sends`, which a refused send has too: a new id, or the one that the caller gives, which it may keep
    before the call, as the steward executor keeps it on the answer's row, so that an answer whose send is cut off is
    settled from that row. `session` names the session as the caller knows it; what is read again, and sent to, is the
    catalog's row of it now (see the module's docstring). `item_id` is the item that the send concerns, a steward
    question's, and `message_id` John's message that it carries; both go into the send's row and its record."""
    return await _send(ctx, session.id, text, chat_id=chat_id, op=op, item_id=item_id, message_id=message_id,
                       device_id=device_id, hold_id=hold_id, send_id=send_id)


@dataclass(frozen=True)
class _Send:
    """What one call of `send` is for, as its row and its record name it."""
    session_id: str
    chat_id: str
    op: str
    item_id: str | None
    message_id: str | None
    device_id: str | None
    hold_id: str | None


@dataclass
class _Flight:
    """A send of this process between its `sending` row and its settle: what it is for, when agent-deck was called for
    it, None before, and whether the send is still awaited. One that ends unsettled, cut off by a cancellation or a
    failure, stays here, no longer awaited, until `settle_cut_off` settles its row as it knew it."""
    attempt: _Send
    called_at: float | None = None
    awaited: bool = True


# The sends of this process that have a `sending` row and no settle yet, by their ids. None outlives the process: a
# restart's sends are settled from their rows alone.
_FLIGHTS: dict[str, _Flight] = {}


async def _send(ctx: Context, session_id: str, text: str, *, chat_id: str, op: str, item_id: str | None,
                message_id: str | None, device_id: str | None, hold_id: str | None, send_id: str | None = None) -> dict:
    """`send` for the session `session_id`: its row of `conductor_sends`, `sending` with no baseline yet, written
    before anything is awaited, so that the send is settled from it wherever it is cut off (`settle_cut_off`); then
    the send itself, under the session's lock (`_locked`). The row's id is `send_id`, else a new one."""
    attempt = _Send(session_id, chat_id, op, item_id, message_id, device_id, hold_id)
    send_id = send_id or new_uuid()
    with txn(ctx.db):
        _insert(ctx.db, send_id, attempt, text)
    flight = _FLIGHTS[send_id] = _Flight(attempt)
    try:
        settled = await _locked(ctx, send_id, attempt, text, flight)
    finally:  # a send that ends otherwise than by its settle leaves its row to `settle_cut_off`
        flight.awaited = False
    _FLIGHTS.pop(send_id, None)
    return settled


async def _locked(ctx: Context, send_id: str, attempt: _Send, text: str, flight: _Flight) -> dict:
    """The send whose row is `send_id`, under its session's lock, and its outcome (`_settle`): the checks, each a
    refusal with nothing typed, then the identity and the baseline, kept in the row with the fresh-context divider
    (`_baselined`), and last agent-deck's call, made once."""
    async with ctx.locks.lock(attempt.session_id):
        now = ctx.clock.now()
        current = None if ctx.catalog is None else ctx.catalog.session(attempt.session_id)
        if current is None or current.status in _GONE:
            return _settle(ctx, send_id, attempt, "refused", "session_changed", now)
        try:
            copy_dir = _conductor_copy(ctx, now)
        except GatewayError as refusal:
            code = "router_drift" if refusal.code == "router_drift" else "not_sent"
            return _settle(ctx, send_id, attempt, "refused", code, now)
        identity = await _identity(ctx, copy_dir, current)
        taken = None if identity is None else await Transcripts(ctx.cfg, lambda: copy_dir, run=ctx.run).snapshot(
            identity, current.tool)
        if taken is None or taken.get("outcome") == "held" or not isinstance(taken.get("state"), dict):
            log_event("conductor.no_baseline", session=attempt.session_id, op=attempt.op)
            return _settle(ctx, send_id, attempt, "refused", "session_changed", ctx.clock.now())
        if not _baselined(ctx, send_id, attempt, {"identity": identity, "state": taken["state"]}):
            # settled meanwhile, never to be made: `_settle` returns what that settle gave the row
            return _settle(ctx, send_id, attempt, "refused", "not_sent", ctx.clock.now())
        flight.called_at = ctx.clock.now()
        result = await ctx.run(send_argv(ctx.cfg, current), stdin=text, timeout=SEND_TIMEOUT_S,
                               env=development_env(ctx.cfg))
        state, code = _outcome(result, send_id)
        return _settle(ctx, send_id, attempt, state, code, ctx.clock.now())


def _baselined(ctx: Context, send_id: str, attempt: _Send, baseline: dict) -> bool:
    """In one transaction, before agent-deck is called, and only while the send's row is still `sending`, so that a
    send settled meanwhile is never made: the chat's fresh-context divider (`_fresh_context`), and the row's baseline,
    the identity and the snapshot's state, which a cut-off row's settle reads as the send having gone so far that it
    may have been typed. Whether the row was still `sending`."""
    with txn(ctx.db):
        if ctx.db.execute("SELECT 1 FROM conductor_sends WHERE send_id = ? AND state = 'sending'",
                          (send_id,)).fetchone() is None:
            return False
        _fresh_context(ctx, attempt.chat_id, attempt.session_id, baseline["identity"].get("thread"), ctx.clock.now())
        ctx.db.execute("UPDATE conductor_sends SET baseline = ? WHERE send_id = ?",
                       (json.dumps(baseline, ensure_ascii=False), send_id))
    return True


def _conductor_copy(ctx: Context, now: float) -> Path:
    """The approved copy's directory, whose code takes the identity and reads the transcripts, once the switches allow
    a write on the `conductor` path: `router_drift` for the path while no copy is approved, as the paths are settled
    then (`routercopy._settle`: no copy holds all three paths), and `Switches.check_writes`' own refusals."""
    info = routercopy.current(ctx.db, ctx.cfg)
    if info is None:
        raise GatewayError("router_drift", path="conductor")
    ctx.switches.check_writes(now, path="conductor")
    return info.dir


def _where(session: Session) -> str:
    """The session's place as the scanner names it, `local/<title>` or `<remote>/<title>`, whose first part tells the
    copy where the session lives (C8.1)."""
    return f"{session.remote or 'local'}/{session.title or session.id}"


async def _identity(ctx: Context, copy_dir: Path, session: Session) -> dict | None:
    """The session's identity as the copy's `direct_threads.identity_for` makes it from agent-deck's own row of the
    session (the launcher's `identity`, C8.3), or None when the launcher fails or names another session."""
    payload = {"where": _where(session), "session": {"id": session.id}}
    result = await call_launcher(ctx.cfg, copy_dir, "identity", payload, TIMEOUT_S, run=ctx.run)
    data = result.data
    if result.code != 0 or not isinstance(data, dict) or data.get("session") != session.id:
        log_event("conductor.no_identity", session=session.id, code=result.code)
        return None
    return data


def _outcome(result: RunResult, send_id: str) -> tuple[str, str | None]:
    """What agent-deck's answer makes of a send (see the module's docstring), as (state, code). Nothing of its stdout
    but `success` and `tagged` is read."""
    if result.timed_out:
        return "uncertain", None
    if result.code is None:  # the program could not be started: nothing was typed
        return "refused", "not_sent"
    if result.code == REFUSED_EXIT:
        return "refused", "not_sent"
    data = result.data
    if result.code != 0 or not isinstance(data, dict) or data.get("success") is not True:
        return "uncertain", None
    if data.get("tagged") is not False:
        if data.get("tagged") is True:
            log_event("send.tagged", send=send_id)
        return "uncertain", None
    return "sent", None


def _insert(db: sqlite3.Connection, send_id: str, attempt: _Send, text: str) -> None:
    """The send's row of `conductor_sends`, in the caller's transaction, `sending`: its prompt the text typed, which a
    poll must match; its baseline, the identity and the snapshot's state (§7.5), is kept in it later (`_baselined`), and
    with it the request that a poll gives (`_learned`)."""
    db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, item_id, op, prompt, baseline, "
               "sent_at, state, reply_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'sending', NULL)",
               (send_id, attempt.session_id, attempt.chat_id, attempt.message_id, attempt.item_id, attempt.op, text))


def _record(ctx: Context, send_id: str, attempt: _Send, state: str, code: str | None, now: float) -> None:
    """The `conductor-send` record of a send, in the caller's transaction: its ids, the op and the hold, the outcome and
    its code, never text (§12.9)."""
    append_audit(ctx.db, audit_body("conductor-send", now, device_id=attempt.device_id, message_id=attempt.message_id,
                                    send_id=send_id, session_id=attempt.session_id, chat_id=attempt.chat_id,
                                    target=attempt.item_id or attempt.chat_id, send_op=attempt.op,
                                    hold_id=attempt.hold_id, state=state, code=code), now)


def _settle(ctx: Context, send_id: str, attempt: _Send, state: str, code: str | None, now: float) -> dict:
    """A send's outcome written in one transaction: its row, with its `sent_at` when it was sent, and what its end
    writes (`_ended`); a refusal's row keeps the baseline it had, none when the refusal came before it. A row that
    `settle_cut_off` settled meanwhile keeps what that gave it, which is returned."""
    with txn(ctx.db):
        if not _move(ctx.db, send_id, state, now if state == "sent" else None):
            log_event("conductor.cut_off_before", send=send_id)
            row = ctx.db.execute("SELECT state FROM conductor_sends WHERE send_id = ?", (send_id,)).fetchone()
            return {"state": row["state"], "code": None, "send_id": send_id}
        _ended(ctx, send_id, attempt, state, code, now)
    return {"state": state, "code": code, "send_id": send_id}


def _move(db: sqlite3.Connection, send_id: str, state: str, sent_at: float | None) -> bool:
    """In the caller's transaction: the send's row moved out of `sending` to `state`, and whether this call moved
    it, so that a send is settled once, by its own call or by `settle_cut_off`."""
    return db.execute("UPDATE conductor_sends SET state = ?, sent_at = ? WHERE send_id = ? AND state = 'sending'",
                      (state, sent_at, send_id)).rowcount == 1


def _ended(ctx: Context, send_id: str, attempt: _Send, state: str, code: str | None, now: float, *,
           recorded: str | None = None) -> None:
    """In the caller's transaction, once the send's row is settled: its record, its code `recorded` when given, else
    `code`; John's message that it carries, given the delivery its outcome makes (`_johns_outcome`); and the turn of
    its chat, the agent's while a send to it waits for its reply."""
    _record(ctx, send_id, attempt, state, recorded or code, now)
    _johns_outcome(ctx, attempt, state, code, now)
    _turn_follows(ctx, attempt.chat_id, now)


def _turn_of(db: sqlite3.Connection, chat_id: str) -> str:
    """The chat's turn as its sends make it (C1.2): the agent's while a send to it waits for its reply, else John's."""
    waiting = db.execute("SELECT 1 FROM conductor_sends WHERE chat_id = ? AND state = 'sent' LIMIT 1",
                         (chat_id,)).fetchone() is not None
    return "agent" if waiting else "john"


def _turn_follows(ctx: Context, chat_id: str, now: float) -> None:
    """In the caller's transaction: the stored chat's turn as its sends now make it (`_turn_of`)."""
    chat = get_item(ctx.db, chat_id)
    turn = _turn_of(ctx.db, chat_id)
    if chat is not None and chat["chat"] is not None and chat["chat"]["turn"] != turn:
        out = copy.deepcopy(chat)
        out["chat"]["turn"] = turn
        put_item(ctx.db, out, now, ctx.tag_key)


def _fresh_context(ctx: Context, chat_id: str, session_id: str, thread: str | None, now: float) -> None:
    """In the caller's transaction: a `fresh-context` divider in the stored chat when `thread`, the session's
    `claude_session_id` as the identity of this send names it, is not the conversation that the last send to the
    session took its identity in, both known (§7.7, UX-9): the conductor route binds no identity, so the divider is how
    John sees that the session no longer holds what was said before. It is keyed by that last send, so that one change
    is drawn once, however many sends meet it."""
    last = ctx.db.execute("SELECT send_id, baseline FROM conductor_sends WHERE session_id = ? AND baseline IS NOT NULL "
                          "ORDER BY rowid DESC LIMIT 1", (session_id,)).fetchone()
    if last is None:
        return
    before = json.loads(last["baseline"])["identity"].get("thread")
    if before is None or thread is None or before == thread:
        return
    key = f"fresh-context:{last['send_id']}"
    chat = get_item(ctx.db, chat_id)
    if chat is None or stored_message(ctx.db, key) is not None:
        return
    divider = blank_message(chat_id, None, "other", ts(now))
    divider["divider"] = _DIVIDER
    put_message(ctx.db, divider, now, key, chat["positron"])


# John's message by the conductor route (C3.4, C2.2, C11.4): the executor of the chat's `conductor` route.

async def send_message(ctx: Context, chat: dict, message: dict) -> dict | None:
    """Send John's `message`, `sending` as its applier left it, to the session of `chat` (`send`), and return the
    message's delivery as the send left it, None for a message no longer stored: `sent`, `Sent; no reply matched yet`;
    `held_uncertain` when the text may have landed; `held_unsent` when nothing was sent because the session stopped or
    changed, its text kept with Send again (§7.7); and `refused` otherwise, `Answers paused on conductor until you
    approve the refresh` or `Not sent`. The send writes it, with its outcome, on the message's row of `answers` and on
    the message while that is still `sending` (`_johns_outcome`)."""
    bound = ctx.db.execute("SELECT hold_id FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'message'",
                           (message["device_id"], message["message_id"])).fetchone()
    await _send(ctx, chat["chat"]["session_id"], message["text"], chat_id=chat["id"], op="message", item_id=None,
                message_id=message["message_id"], device_id=message["device_id"],
                hold_id=None if bound is None else bound["hold_id"])
    stored = stored_message(ctx.db, turn_key(app_event(message["device_id"], message["message_id"])))
    return None if stored is None else stored["delivery"]


def _delivery_of(state: str, code: str | None, now: float) -> tuple[dict, str | None]:
    """The delivery of John's message after a send whose outcome is `state` and `code`, and the code its row of
    `answers` keeps."""
    if state == "sent":
        return {**delivery("sent", _SENT_LINE), "sent_at": ts(now)}, None
    if state == "uncertain":
        return delivery("held_uncertain", _UNCERTAIN_LINE), None
    if code == "session_changed":
        return {**delivery("held_unsent", _UNSENT_LINE), "resend": True}, code
    return delivery("refused", _PAUSED if code == "router_drift" else _NOT_SENT), code


def _johns_outcome(ctx: Context, attempt: _Send, state: str, code: str | None, now: float) -> None:
    """In the caller's transaction: John's message that the send carries, if any, given the delivery of the send's
    outcome (`_delivery_of`), on the message and on its row of `answers`, while the message is still `sending`, as its
    applier left it; a message settled meanwhile keeps what it was given, and its row of `answers` with it."""
    if attempt.message_id is None or attempt.device_id is None:
        return
    given, kept = _delivery_of(state, code, now)
    key = turn_key(app_event(attempt.device_id, attempt.message_id))
    stored = stored_message(ctx.db, key)
    if stored is not None and (stored["delivery"] or {}).get("state") != "sending":
        log_event("conductor.settled_elsewhere", chat=attempt.chat_id, message=attempt.message_id)
        return
    record_delivery(ctx.db, attempt.device_id, attempt.message_id, given, kept, now)
    if stored is not None:
        chat = get_item(ctx.db, attempt.chat_id)
        put_message(ctx.db, {**stored, "delivery": given}, now, key, True if chat is None else chat["positron"])


# The steward calls' sends (C3.3, C3.4): More, Drop, Digest and D-n undo.

@dataclass(frozen=True)
class _Typed:
    """What a steward call's hold types once it falls due: the text, to the session, about the item."""
    session: Session
    text: str
    item_id: str | None


# Each steward call still held, by its hold's id. No column of the hold carries the text, and none needs to: no hold
# outlives the gateway's process, a restart dropping every hold still pending (C3.1), and an applied hold is never
# applied again. The applier takes it; the hold's `on_drop` lets it go when the hold ends without taking effect.
_TYPED: dict[str, _Typed] = {}


def queue_typed(hold_id: str, session: Session, text: str, *, item_id: str | None = None) -> None:
    """Keep what the hold `hold_id` of a steward call types when it falls due: `text` to `session`, its reply to come in
    the session's chat. Its caller keeps it before it yields, so that a hold of 0, which takes effect only then, finds
    it."""
    _TYPED[hold_id] = _Typed(session, text, item_id)


async def apply_typed(ctx: Context, hold: dict) -> None:
    """`HOLD_APPLIERS` of `more`, `drop`, `digest` and `undo-decision`: the text that its call queued sent once
    (`send`), changing no item (§6.6: More answers nothing, and a Drop, a Digest or an undo is the steward's to apply);
    the outcome is the send's row and record. A hold that this process queued no text for types nothing."""
    typed = _TYPED.pop(hold["hold_id"], None)
    if typed is None:
        log_event("conductor.not_queued", hold=hold["hold_id"], op=hold["op"])
        return
    await send(ctx, typed.session, typed.text, chat_id=f"chat:{typed.session.id}", op=hold["op"],
               item_id=typed.item_id, device_id=hold["device_id"], hold_id=hold["hold_id"])


def forget_typed(ctx: Context, hold: dict) -> None:
    """The `on_drop` of a steward call: a hold that ended without taking effect types nothing."""
    _TYPED.pop(hold["hold_id"], None)


# The chat (C1.2, §7.8).

def new_chat(name: str, session: Session, files: StewardFiles | None, now: float) -> dict:
    """The chat that opens the session of the conductor `name` (`shape_conductor_chat`, with the steward's files for its
    topic), begun `now`: `since` set, which the shaper leaves to its caller and the store refuses null (C1.1), and in
    the run that `open` puts it in. `POST /v1/chats`, Chat on a steward question and a first reply to More or Digest
    each make it so."""
    chat = shape_conductor_chat(name, session, steward=files)
    chat["since"] = ts(now)
    chat["stream"] = stream_of(chat)
    return chat


async def _first_chat(ctx: Context, session_id: str, now: float) -> dict | None:
    """The chat that a reply to More or Digest begins (§7.1), for the steward of `session_id`: named as the catalog's
    conductors name its session, else as the session names its conductor, with the steward's files read off the event
    loop. None while the catalog lacks the session or its conductor's name."""
    session = None if ctx.catalog is None else ctx.catalog.session(session_id)
    if session is None:
        return None
    name = next((row["name"] for row in ctx.catalog.conductors() if row["session_id"] == session_id),
                session.conductor_name)
    if name is None:
        return None
    files = None
    if ctx.sources is not None and STEWARD.fullmatch(name):
        files = (await ctx.sources.stewards()).get(name)
    return new_chat(name, session, files, now)


# Sends cut off before their settle (§7.4, §7.6).

def settle_cut_off(ctx: Context, now: float) -> int:
    """Settle each send cut off between its `sending` row and its settle, at `now`, and return how many: every row
    still `sending` but one whose send this process still awaits, unless agent-deck was called for it more than
    SEND_TIMEOUT_S and CUT_OFF_GRACE_S ago. Each is settled once, never sent again, in a transaction of its own
    (`_cut_off`), so that one that cannot be written is logged and keeps no other from its settle. The engine's tick
    calls it (`match_replies`), and the gateway's startup, before it applies a hold or serves, settles every such row
    by it, since a new process awaits none."""
    settled = 0
    for row in ctx.db.execute("SELECT * FROM conductor_sends WHERE state = 'sending' ORDER BY rowid").fetchall():
        flight = _FLIGHTS.get(row["send_id"])
        if flight is not None and flight.awaited and (
                flight.called_at is None or now - flight.called_at <= SEND_TIMEOUT_S + CUT_OFF_GRACE_S):
            continue
        try:
            settled += _cut_off(ctx, row, None if flight is None else flight.attempt, now)
        except Exception as error:  # one row that cannot be settled is not the others'
            log_event("conductor.cut_off_failed", send=row["send_id"], error=type(error).__name__.lower())
            continue
        _FLIGHTS.pop(row["send_id"], None)
    return settled


def _cut_off(ctx: Context, row: sqlite3.Row, attempt: _Send | None, now: float) -> int:
    """One cut-off send settled in one transaction, 1 when this call settled it, its record's code `cut_off`: with a
    baseline, which is kept just before agent-deck is called, `uncertain`, since the text may have landed, and John's
    message `Held: input may have landed; check the session`; with none, `refused`, `not_sent`, since agent-deck was
    never called, and John's message `Not sent`. `attempt` is what this process knew of the send, else what its row
    and John's message tell (`_attempt_of`)."""
    state, code = ("refused", "not_sent") if row["baseline"] is None else ("uncertain", None)
    with txn(ctx.db):
        if not _move(ctx.db, row["send_id"], state, None):
            return 0
        _ended(ctx, row["send_id"], attempt or _attempt_of(ctx.db, row), state, code, now, recorded="cut_off")
    log_event("conductor.cut_off", send=row["send_id"], op=row["op"], state=state)
    return 1


def _attempt_of(db: sqlite3.Connection, row: sqlite3.Row) -> _Send:
    """What a send that no process awaits was for, as its row names it, with the device and the hold of John's
    message that it carries, from the message and its row of `answers`; a steward call's row names neither."""
    device_id = hold_id = None
    if row["message_id"] is not None:
        found = db.execute("SELECT data FROM messages WHERE chat_id = ? AND message_id = ?",
                           (row["chat_id"], row["message_id"])).fetchone()
        device_id = None if found is None else json.loads(found["data"])["device_id"]
        bound = None if device_id is None else db.execute(
            "SELECT hold_id FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'message'",
            (device_id, row["message_id"])).fetchone()
        hold_id = None if bound is None else bound["hold_id"]
    return _Send(row["session_id"], row["chat_id"], row["op"], row["item_id"], row["message_id"], device_id, hold_id)


# Replies (§7.5).

async def match_replies(ctx: Context, now: float) -> int:
    """Settle the sends cut off before their settle (`settle_cut_off`), then read each `sent` row's transcript for its
    reply, oldest send first, and return how many rows turned `replied` (see the module's docstring). The reads go
    through `Transcripts` from the approved copy; with none approved, nothing is read. A row that cannot be read or
    written is logged and left for the next tick."""
    settle_cut_off(ctx, now)
    rows = ctx.db.execute("SELECT * FROM conductor_sends WHERE state = 'sent' ORDER BY sent_at, rowid").fetchall()
    if not rows:
        return 0
    info = routercopy.current(ctx.db, ctx.cfg)
    if info is None:
        return 0
    transcripts = Transcripts(ctx.cfg, lambda: info.dir, run=ctx.run)
    replied = 0
    for row in rows:
        try:
            replied += await _match(ctx, transcripts, row, now)
        except Exception as error:  # one row that cannot be read is not the others'
            log_event("conductor.match_failed", send=row["send_id"], error=type(error).__name__.lower())
    return replied


async def _match(ctx: Context, transcripts: Transcripts, row: sqlite3.Row, now: float) -> int:
    """One row's poll and what it makes of the row: 1 when the row turned `replied`, else 0."""
    baseline = json.loads(row["baseline"])
    identity = baseline["identity"]
    result = await transcripts.poll(identity, identity.get("tool"), baseline["state"], row["prompt"])
    outcome = result.get("outcome")
    if outcome == "completed" and isinstance(result.get("content"), str):
        return await _replied(ctx, row, sanitize(result["content"]), now, baseline=_learned(baseline, result),
                              observed=_observed_request(result))
    if outcome == "pending" and isinstance(result.get("state"), dict):
        with txn(ctx.db):
            ctx.db.execute("UPDATE conductor_sends SET baseline = ? WHERE send_id = ? AND state = 'sent'",
                           (json.dumps({**_learned(baseline, result), "state": result["state"]}, ensure_ascii=False),
                            row["send_id"]))
        return 0
    if outcome == "held" and result.get("reason") == LAUNCHER_FAILED["reason"]:
        log_event("conductor.poll_failed", send=row["send_id"])
        return 0
    _unmatched(ctx, row, now)
    return 0


def _learned(baseline: dict, result: dict) -> dict:
    """The row's `baseline` with the request that the copy took its prompt as, when the poll `result` gives one
    (`request_id`), kept for the replies to the session's later sends (`_after_other_input`); a poll that gives none
    keeps the one that an earlier poll gave."""
    request = result.get("request_id")
    return {**baseline, "request_id": request} if isinstance(request, str) and request else baseline


def _after_other_input(db: sqlite3.Connection, row: sqlite3.Row, observed: str | None) -> bool:
    """Whether the reply to the send `row` follows other input (§7.5, C2.2), read in the caller's transaction: the
    newest request that the session took before the send's prompt, `observed`, is not the request of the gateway's
    previous send to the session, the newest before this one that may have typed something (agent-deck called for it,
    which its baseline tells, and no refusal its outcome), so that a human request the gateway did not send came between
    the two. False when the copy saw no request before the prompt, when there is no previous send, and when no poll gave
    its request, or its row cannot be read, since any request would then read as other input."""
    if observed is None:
        return False
    previous = db.execute("SELECT baseline FROM conductor_sends WHERE session_id = ? AND baseline IS NOT NULL "
                          "AND state != 'refused' AND rowid < (SELECT rowid FROM conductor_sends WHERE send_id = ?) "
                          "ORDER BY rowid DESC LIMIT 1", (row["session_id"], row["send_id"])).fetchone()
    if previous is None:
        return False
    try:
        known = json.loads(previous["baseline"]).get("request_id")
    except (ValueError, AttributeError):  # a row that cannot be read tells nothing, and keeps no reply from its chat
        return False
    return isinstance(known, str) and known != observed


async def _replied(ctx: Context, row: sqlite3.Row, text: str, now: float, *, baseline: dict,
                   observed: str | None) -> int:
    """The reply, `text` sanitized already, written in one transaction: the agent's message in the chat, when it says
    anything, marked `after_other_input` when the poll saw another human request first, the newest before the prompt
    being `observed` (`_after_other_input`), in a chat that a reply to More or Digest begins when there is none; John's
    message, `replied`; the chat, its newest agent message this one; and the row, `replied`, its baseline `baseline`,
    which keeps the request that the poll gave. A first chat whose session the catalog lacks waits for the next
    tick."""
    made = None
    if get_item(ctx.db, row["chat_id"]) is None and row["op"] in _BEGINS:
        made = await _first_chat(ctx, row["session_id"], now)
        if made is None:
            log_event("conductor.no_chat", send=row["send_id"], session=row["session_id"])
            return 0
    db = ctx.db
    with txn(db):
        if not _still_sent(db, row["send_id"]):
            return 0
        chat = get_item(db, row["chat_id"])
        if chat is None and made is not None:
            chat = put_item(db, made, now, ctx.tag_key)
        positron = True if chat is None else chat["positron"]
        reply = None
        if text.strip():
            message = blank_message(row["chat_id"], None, "agent", ts(now))
            message.update(text=text, format="markdown", ask=prose_parts(text)[0],
                           after_other_input=_after_other_input(db, row, observed))
            reply = put_message(db, message, now, f"reply:send:{row['send_id']}", positron)
        _johns_delivery(ctx, row, "replied", None, now, positron)
        db.execute("UPDATE conductor_sends SET state = 'replied', reply_message_id = ?, baseline = ? WHERE send_id = ?",
                   (None if reply is None else reply["message_id"], json.dumps(baseline, ensure_ascii=False),
                    row["send_id"]))
        if chat is not None and chat["chat"] is not None:
            put_item(db, _with_reply(chat, reply, _turn_of(db, row["chat_id"]), bring_back=row["op"] in _JOHNS), now,
                     ctx.tag_key)
    return 1


def _unmatched(ctx: Context, row: sqlite3.Row, now: float) -> None:
    """A row whose poll the copy held, or answered out of form: no reply can be matched from its baseline any more, so
    the row ends `held`, John's message reads `Held: no reply yet; check the session`, and the chat's turn follows."""
    log_event("conductor.unmatched", send=row["send_id"])
    with txn(ctx.db):
        if not _still_sent(ctx.db, row["send_id"]):
            return
        ctx.db.execute("UPDATE conductor_sends SET state = 'held' WHERE send_id = ?", (row["send_id"],))
        chat = get_item(ctx.db, row["chat_id"])
        _johns_delivery(ctx, row, "held_no_reply", _NO_REPLY_LINE, now, True if chat is None else chat["positron"])
        _turn_follows(ctx, row["chat_id"], now)


def _still_sent(db: sqlite3.Connection, send_id: str) -> bool:
    """Whether the send's row still awaits its reply, read in the caller's transaction, so that a row is ended once."""
    return db.execute("SELECT 1 FROM conductor_sends WHERE send_id = ? AND state = 'sent'",
                      (send_id,)).fetchone() is not None


def _johns_delivery(ctx: Context, row: sqlite3.Row, state: str, line: str | None, now: float, positron: bool) -> None:
    """In the caller's transaction: John's message that the row carried, if any, in `state` with `line`, its send's time
    kept and, once replied, the reply's; on the message and on its row of `answers`."""
    if row["message_id"] is None:
        return
    found = ctx.db.execute("SELECT source_key, data FROM messages WHERE chat_id = ? AND message_id = ?",
                           (row["chat_id"], row["message_id"])).fetchone()
    if found is None:
        return
    message = json.loads(found["data"])
    given = {**delivery(state, line), "sent_at": (message["delivery"] or {}).get("sent_at"),
             "replied_at": ts(now) if state == "replied" else None}
    put_message(ctx.db, {**message, "delivery": given}, now, found["source_key"], positron)
    record_delivery(ctx.db, message["device_id"], message["message_id"], given, None, now)


def _with_reply(chat: dict, reply: dict | None, turn: str, *, bring_back: bool) -> dict:
    """`chat` with `reply`, its newest agent message, as a copy (C1.1, C1.2): its `since` and `last_agent_at` the
    reply's time, its ask the reply's, with the chips and the risk that ask gives, as a discussion chat takes them from
    its newest agent message (Task 22); its `turn`; and, for a reply to John's own ask, back in the stream when it was
    done for now or answered in the pane (§7.3), no longer parked. A reply with no text changes only the turn and
    that."""
    out = copy.deepcopy(chat)
    out["chat"]["turn"] = turn
    if reply is not None:
        ask, before = prose_parts(reply["text"])
        out.update(since=reply["at"], ask=ask,
                   risk=assess(ask=ask, options=[], command=None, context=before if ask is not None else reply["text"]))
        out["chat"].update(last_agent_at=reply["at"], quick_replies=quick_replies(ask))
    if bring_back and out["state"] in _BROUGHT_BACK:
        out = reopen(out)
    out["stream"] = stream_of(out)
    return out
