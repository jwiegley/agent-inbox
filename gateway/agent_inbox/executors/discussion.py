"""The discussion executor (design §7.4, §7.6, §12.2 item 5, §12.8; contracts C2.2, C8.4, C8.7, C11.4): John's chat
message carried into its discussion's queue by R2, `direct_threads.submit`, which the launcher's `discussion-submit`
subcommand runs from the approved router copy (C8.7), under the session's lock, so that one session's turns are saved in
the order John sent them.

The gateway never sends a discussion turn itself (§7.4): R2 inserts the `turns` row that Discord's `receive()` inserts,
and the bridge's worker delivers it. From then on the engine maps the turn's row to the message's delivery (Task 25),
since the message is stored under the source key that the chat shaper gives the turn, `turn:<event>` (Task 22), and the
shaper's message takes it over by that key: one source key for each message, so that no second copy is made.

Before the call the write must be allowed through the copy, as the router executor checks it (`router.writable_copy`):
the copy approved, its directory the launcher's `--code` (S2130-05), its files intact, and the switches open on the
`discussion` path, which also hold the path while a store has drifted from the copy (the coordinator's rulings on Tasks
18, 20c, 30 and 33). A write they refuse calls nothing: its delivery is `refused`, with C11.1's paused line for the
`discussion` path, or `Not sent` for the kill switch and the breaker, as the hold manager drops a hold that meets them.

R2 answers with C8.4's object on its stdout: `saved` and `duplicate` are `saved`, and `refused` is `refused`, `Not
sent`, the message keeping its text for the composer. A copy approved before R2 landed, which has no
`direct_threads.submit_main`, makes the launcher exit COPY_LACKS_R2 having submitted nothing: that is logged as
`discussion.copy_lacks_r2` and is `Not sent` at once, no row read (the residual round's ruling on F1's runtime
diagnostics). A call that tells nothing, an exit other than 0, a stdout that is
not C8.4's object for this message's event, or the 25 s timeout, is never made again: the turn's event is looked up
read-only in the discussion store (`find_turn`), which is safe since a submit inserts and never types and the
executor's own launcher has exited, or been killed and reaped, by then (C8.4). A row is `saved`, none is `refused`. A
store that cannot be read then says neither, and its cause is logged: the message stays `sending`, as its applier left
it, and its hold applied, since R2 may have saved the turn, so that no `Not sent` is told of a turn that may have been
sent (the coordinator's ruling on Task 33, in 35c, which takes back the drop of the ruling on Task 14); a row that R2
did insert takes the message over at the engine's next read of the store. Every call is recorded in the audit as
`discussion-call` twice, with the discussion, never text (§12.9): before it begins, under the session's lock, with the
status `calling`, in a transaction of its own, and a call whose `calling` record cannot be written is not made, the
message refused `Not sent` with nothing submitted; and once it returns, with R2's status and reason (the coordinator's
ruling on Task 40c).

The gateway's startup settles a message left `sending` from its turn's row in the same way (`settle_cut_off`), by the
newest call that the audit records for it (`audit.last_call`), and so does the engine's tick for each one that no
executor of this process holds (`settle_left`), so that a message whose submit told nothing on a store that could not
be read waits for no later start (the coordinator's ruling on M21, M28 and M43 of the whole-branch review); save that
the settle never assumes the stopped gateway's
launcher dead, as the router executor's settle at startup never does for a call in flight (the coordinator's ruling on
Task 38, in 40c): outside launchd, at a terminal, a child may outlive the gateway, and only under launchd does the
process group die with the job, since the plist leaves `AbandonProcessGroup` false. So a message that no `calling`
record names, R2 never called for it, is `Not sent` at once, and a turn not found is `Not sent` only once R2's bound
has passed since the call's `calling` record (CUT_OFF_BOUND_S), a younger message waiting it out. A call that a stop
cut off before it was heard, its `calling` record with no outcome after it, takes its outcome record, once, at the
settle that finds it so, with the status `error` and the reason `cut_off`, as `_reply` names a call that gave no
reply.

The delivery written goes on the message only while the message is still as its applier left it, by its `seq`: one
that the engine settled meanwhile from the turn's own row keeps what the engine gave it, and its hold, which took
effect, stays applied. It goes on the message's row of `answers` too (`record_delivery`), which says how far the gateway
carried the message.

A reply from a notification (C7.3, C7.7) is John's message with `via` `ha` and no device. The store keeps its write
under the pseudo device (`receipts.writer_of`), which is where its row of `answers`, its `discussion-call` records and
its place in `_SUBMITTING` stand, and its turn's event is `app:ha:<via>:<answer_id>` (`ha_event`, `event_of`), the
via the one that its row of `answers` keeps.

The handover of what the chat showed (C3.4, C8.4, CC-74). The acceptance of a message in a chat that a discussion
binds settles, in its own transaction and never after, the director's name for the message that John's chat showed
(`capture`, `name_of`) and keeps it with its kind in the payload of the write's row of `answers`, as `shown` and
`shown_kind`. The submit reads it from that row (`handover_of`) and sends it as C8.4's fourth key only while the
approved copy carries the marker `handover` (C8.9), as the copy's record reads when the submit is made, since a copy
without it refuses a fourth key as `bad_request`; the row is then marked `handed_over` in the transaction of the
`calling` record, before the launcher is called. A handed-over turn that the director holds before its send is logged
once, `handover.held`, by its ids and its kind alone (`note_held`), the row marked `held_logged`.

The kind also says which route carries the write (C1.2, C3.4, CC-75; John's decision of 2026-11-15). A message that
John wrote under a message the director does not hold, a prose question's page, a reply of the direct route or a
declared question's response, while that message is the chat's newest agent message, could be bound to no question
of the discussion: its kind is `not_directors`, and while the copy carries the handover it never comes here
(`routed_direct`): the direct route types it at the session's prompt (`executors.conductor`), with no binding and
nothing submitted. Every other write that names no question of the director's, a null, an id of no agent message of
the chat, a message that is the chat's newest no longer and a director's key out of form, is submitted with `other`
and held by the director, under a kind of its own, so that the log counts each."""
import asyncio
import copy
import functools
import json
import re
import sqlite3
from dataclasses import dataclass

from agent_inbox import copycaps, ids, routercopy
from agent_inbox.audit import CALLING, append_audit, audit_body, last_call
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.executors.router import writable_copy  # the three routes' one check of the copy and the path
from agent_inbox.launch import call_launcher, data_dir
from agent_inbox.lifecycle import reopen
from agent_inbox.logrule import log_event
from agent_inbox.notify.policy import arrive_again, level_of
from agent_inbox.readers.discussions import find_turn
from agent_inbox.readers.routerstore import RouterUnavailable
from agent_inbox.readers.run import RunResult
from agent_inbox.receipts import HA_DEVICE, new_receipt, record_receipt, writer_of, writer_sql
from agent_inbox.store import get_item, newest_message, put_item, put_message, txn
from agent_inbox.vocab import DELIVERY, RECEIPTS, REFUSALS, GatewayError

R2_TIMEOUT_S = 25.0  # C8.4: R2's timeout; a submit inserts its row and types nothing
CUT_OFF_GRACE_S = 10.0  # past R2_TIMEOUT_S, ample for an orphaned R2's insert, which waits 3 s on a lock, to land
# R2's bound: a submit whose `calling` record was written this long ago is no longer at work, its launcher killed at
# its timeout or, orphaned, done by then, so that a turn the discussion store does not hold then it never will
# (`settle_cut_off`; the coordinator's rulings on Task 38 and on Task 40c).
CUT_OFF_BOUND_S = R2_TIMEOUT_S + CUT_OFF_GRACE_S

# The launcher's exit of `discussion-submit` from a copy without R2, whose `direct_threads` has no `submit_main`
# (launcher.py's COPY_LACKS_R2): nothing of the copy's was called, so no turn was inserted (the residual round's ruling
# on F1's runtime diagnostics).
COPY_LACKS_R2 = 4
_LACKS_R2 = "copy_lacks_r2"  # the gateway's reason for such a call, in its `discussion-call` record and its log
_STATUSES = ("saved", "duplicate", "refused")  # R2's (C8.4)
_CODE = re.compile(r"[a-z][a-z0-9_]{0,39}")  # a reason as R2 names one: a code, never text
# C8.4's one pattern of `shown`, matched against the whole text (`fullmatch`): the director's own name for the message
# that John's chat showed, a discussion's opening, the session's answer to the turn of an event, Discord's or the
# inbox's, a later message, a message shown after a hold, or `other`.
SHOWN = re.compile(r"opening:[0-9a-f]{24}"
                   rf"|answer:(?:[0-9]+|app:(?:[0-9a-f]{{12}}|ha:(?:iphone|watch)):{ids.UUID4.pattern})"
                   r"|(?:later|shown):[0-9a-f]{24}:[0-9a-f]{16}|other")
SHOWN_MESSAGE_ID = re.compile(r"m-[1-9][0-9]{0,18}")  # C3.4's `shown_message_id`: `m-` and a seq (C2.2)
_OTHER = "other"  # the name of a message that the director does not hold, and of none (C3.4, C8.4)
# The kind of a capture whose message is none of the director's and is the chat's newest agent message at acceptance:
# the one that the direct route carries in a chat that a discussion binds (C3.4; John's decision of 2026-11-15)
NOT_DIRECTORS = "not_directors"
# The source key's head of a reply to a send of the direct route's, `<it><send_id>` (`executors.conductor.REPLY_KEY`,
# which is this): the direct route's own, and none of the director's rows, whatever its `reply:` says (`directors`)
SEND_REPLY_KEY = "reply:send:"
# The source key's head of a message shown after a hold (`shape.chats.shape_discussion_chat`; C8.3): the one message
# that only the client's own naming of it may name (`capture`)
_SHOWN_KEY = "shown:"
_SAVED_LINE = DELIVERY[("saved", None)]  # "Saved"
# The lines that John's message takes on its way, defined here once for the routes and the chat calls (the coordinator's
# ruling on Task 33, in 35c): C11.2's plain "Not sent", which the app reads "Not sent · Send", and C11.4's "Sending".
NOT_SENT_LINE = RECEIPTS[("refused", "not_sent")]
SENDING_LINE = DELIVERY[("sending", None)]
# The delivery states of John's message while its turn is unfinished (C2.2): the gateway's own before R2 or agent-deck
# has the turn, and those of R2's received, submitting and sent turns and of the conductor route's sent ones, whose
# reply is still to come (§7.3, UX-9). A chat done for now while one is unfinished is parked on it.
UNFINISHED = ("in_hold", "sending", "saved", "waiting", "not_picked_up", "sent")
# C11.1's line for a write paused on the discussion path, as C11.4's lines print theirs, without a closing period.
_PAUSED = REFUSALS["router_drift"][1].format(path="discussion").removesuffix(".")


@dataclass(frozen=True)
class _Outcome:
    state: str  # the delivery's state: `saved` or `refused`
    line: str  # its line (C11.4)
    code: str | None  # why it was refused: R2's reason, or the gateway's own code; None if saved


_SAVED = _Outcome("saved", _SAVED_LINE, None)
_REFUSED = _Outcome("refused", NOT_SENT_LINE, "not_sent")

# The messages of John's that an executor of this process carries to R2 (`submit_turn`), by the device that the store
# keeps each under (`receipts.writer_of`) and its message id, from its start to its end, however it ends: the engine's
# settle of the messages left `sending` passes each over (`settle_left`). None outlives the process, so that after a
# restart every message still `sending` is settled from its records.
_SUBMITTING: set[tuple[str, str]] = set()
_HA_VIA = "iphone"  # C7.3: the via of a tap that no Watch is named for, and of a write whose row keeps none


def app_event(device_id: str, message_id: str) -> str:
    """The event of John's turn from the app's device `device_id` (C8.4): `app:<device>:<message_id>`."""
    return f"app:{device_id}:{message_id}"


def ha_event(via: str, answer_id: str) -> str:
    """The event of John's reply from a notification (C8.4, C7.3): `app:ha:<via>:<answer_id>`, `via` `iphone` or
    `watch` and `answer_id` the id the gateway gave the reply, its `message_id`."""
    return f"app:{HA_DEVICE}:{via}:{answer_id}"


def write_event(db: sqlite3.Connection, writer: str | None, message_id: str) -> str:
    """The event of John's turn whose write the store keeps under `writer` and `message_id`, as a send's row or a
    message names it (`receipts.writer_of`): for the pseudo device, `ha_event` with the via that the write's row of
    `answers` keeps in its payload, the iPhone's for a row that keeps none or is gone; else `app_event`."""
    if writer != HA_DEVICE:
        return app_event(writer, message_id)
    row = db.execute("SELECT CASE WHEN json_valid(payload) THEN json_extract(payload, '$.via') END AS via "
                     "FROM answers WHERE device_id = ? AND answer_id = ?", (HA_DEVICE, message_id)).fetchone()
    via = None if row is None else row["via"]
    return ha_event(via if isinstance(via, str) else _HA_VIA, message_id)


def event_of(db: sqlite3.Connection, message: dict) -> str:
    """The event of the turn that John's `message` is (C8.4): for one from a notification, its `via` `ha`,
    `app:ha:<via>:<message_id>` with the via that its row of `answers` (`ha`, `message_id`) keeps in its payload;
    else `app:<device>:<message_id>` (`write_event` of the message's writer). Its source key is `turn_key` of it."""
    return write_event(db, writer_of(message), message["message_id"])


def turn_key(event: str) -> str:
    """The source key of John's message in the turn whose event is `event`: the chat shaper's own for that turn,
    `turn:<event>` (`shape.chats.shape_discussion_chat`), so that the message stored at its acceptance is the one that
    the shaper's message takes over once R2 has saved the turn."""
    return f"turn:{event}"


def delivery(state: str, line: str | None, *, hold_id: str | None = None, due_at: str | None = None,
             saved_at: str | None = None) -> dict:
    """C2.2's Delivery as the gateway sets it, every key in its order, with `hold_id` and `due_at` only while the
    gateway's hold holds the message: no wait, no send and no reply, which only R2's row of the turn tells, through the
    engine, and no Send again, which only a turn held before its send offers."""
    return {"state": state, "wait": None, "line": line, "hold_id": hold_id, "due_at": due_at, "saved_at": saved_at,
            "sent_at": None, "replied_at": None, "resend": False}


def stored_message(db: sqlite3.Connection, source_key: str) -> dict | None:
    """The chat message stored under `source_key`, whole, or None."""
    row = db.execute("SELECT data FROM messages WHERE source_key = ?", (source_key,)).fetchone()
    return None if row is None else json.loads(row["data"])


def record_delivery(db: sqlite3.Connection, device_id: str, message_id: str, given: dict, code: str | None,
                    now: float) -> None:
    """In the caller's transaction: the message's row of `answers`, keyed by the device that the store keeps it under
    (`receipts.writer_of` of the message) and its id, given its delivery `given` as a receipt is given
    (`receipts.record_receipt`): its state, and its line, with `code` the reason of a refusal or a drop. No replay
    returns it, since C3.4's 202 carries no receipt; it says how far the gateway carried the message, which the
    engine's reading of the turn's row takes on from there."""
    record_receipt(db, device_id, message_id, new_receipt(given["state"], code, given["line"], now))


def name_of(source_key: str) -> str:
    """The director's name (C8.4's `shown`) for the chat message stored under `source_key`, by the row it was read
    from (C3.4, C8.3): `opening:<discussion>` for a discussion's opening, `disc:<discussion>`; `answer:<event>` for
    the session's reply to the turn of that event, `reply:<event>`; a `later:` or `shown:` key as it stands; and
    `other` for any other key, and for a name that C8.4's pattern does not match, so that nothing is kept that R2
    would refuse as `bad_request`."""
    kind, _, rest = source_key.partition(":")
    name = {"disc": f"opening:{rest}", "reply": f"answer:{rest}", "later": source_key, "shown": source_key}.get(kind)
    return name if name is not None and SHOWN.fullmatch(name) else _OTHER


def directors(source_key: str) -> bool:
    """Whether the chat message stored under `source_key` is of one of the director's row kinds (C3.4, C8.3): a
    discussion's opening, `disc:`, a later message, `later:`, a message shown after a hold, `shown:`, or a turn's
    reply, `reply:<event>`. A reply to a send of the gateway's own, `reply:send:<send_id>`
    (`executors.conductor.REPLY_KEY`), is the direct route's and none of them, and so is every other key: a prose
    question's page, a declared question's response, the line of a held Chat."""
    return source_key.startswith(("disc:", "later:", "shown:")) or (
        source_key.startswith("reply:") and not source_key.startswith(SEND_REPLY_KEY))


def capture(db: sqlite3.Connection, chat_id: str, discussion: str, named: bool,
            message_id: str | None) -> dict[str, str]:
    """What the chat `chat_id` showed when John sent a turn of `discussion`, read from `messages` alone and kept by
    the transaction that accepts the write, never after (C3.4): `{"shown", "shown_kind"}`, the director's name for
    the message named (`name_of`) and the kind of the capture, by which the acceptance routes the write (J6;
    `routed_direct`) and the gateway's log counts the director's holds (C8.4). With `named`, the body gave
    `shown_message_id`, and the message is this chat's agent message whose id is `message_id`. Without, a body with
    no such key or a notification's reply (C7.3), it is the chat's newest agent message as the chat lists its
    messages, by `at`, then `seq`; but never a message shown after a hold, `shown:`. After a hold that followed a
    send the director types a reply only where it names the message shown for that hold or a newer one, the name
    being its proof that the reply was written after that message (C8.4), and the gateway's own newest at
    acceptance proves nothing of the kind: a body kept in an outbox, or a reply typed under a notification, may
    have been written before the message was shown. So where that newest is a shown message nothing is named,
    neither it nor the message before it, which the session may have moved past: `other`, of the kind `none`, as
    for a chat that holds no agent message, which the director holds.

    A message of one of the director's row kinds (`directors`) is named, and its kind is `another_discussion` where
    its `binding` is not `discussion`, its name handed over as it is, for the director to hold (C8.4), else
    `own_discussion`; one whose name C8.4's pattern refuses is `other`, `unnamed`. A message of any other source is
    `other` to the director, who does not hold it, and its kind is `not_directors` where it is the chat's newest
    agent message now, the one case that goes by the direct route (John's decision of 2026-11-15), and `not_newest`
    where the chat has taken an agent message since. Where no message is found the name is `other` too: `none` for
    a null, for a chat that holds no agent message and, without the client's naming, for one whose newest is a
    message shown after a hold; and `unknown` for an id of no agent message of this chat."""
    newest = newest_message(db, chat_id, "agent")
    if not named:
        found = None if newest is None or newest[0].startswith(_SHOWN_KEY) else newest
    elif message_id is None:
        found = None
    else:
        row = db.execute("SELECT source_key, data FROM messages WHERE chat_id = ? AND message_id = ? "
                         "AND json_extract(data, '$.from') = 'agent'", (chat_id, message_id)).fetchone()
        found = None if row is None else (row["source_key"], json.loads(row["data"]))
    if found is None:
        return {"shown": _OTHER, "shown_kind": "unknown" if named and message_id is not None else "none"}
    if not directors(found[0]):
        stands = newest is not None and newest[1]["message_id"] == found[1]["message_id"]
        return {"shown": _OTHER, "shown_kind": NOT_DIRECTORS if stands else "not_newest"}
    shown = name_of(found[0])
    if shown == _OTHER:
        return {"shown": _OTHER, "shown_kind": "unnamed"}
    return {"shown": shown, "shown_kind": "own_discussion" if found[1]["binding"] == discussion
            else "another_discussion"}


def routed_direct(db: sqlite3.Connection, captured: dict[str, str]) -> bool:
    """Whether a write whose capture is `captured` goes by the direct route though a discussion binds its chat
    (C1.2, C3.4; John's decision of 2026-11-15): its kind is `not_directors`, the message that John wrote under
    being one that the director does not hold and the chat's newest agent message at acceptance, and the approved
    copy carries the handover (C8.9). Without the marker nothing is routed by a capture: the turn goes to its
    discussion with three keys, by the 20 s rule, as before."""
    return captured["shown_kind"] == NOT_DIRECTORS and copycaps.of(db).handover


def handover_of(db: sqlite3.Connection, message: dict) -> str | None:
    """The `shown` that the row of `answers` of the write of John's `message` keeps in its payload, as its acceptance
    captured it (`capture`); None for a row that is gone or keeps none, a direct route's or one accepted before the
    capture was."""
    row = db.execute("SELECT CASE WHEN json_valid(payload) THEN json_extract(payload, '$.shown') END AS shown "
                     "FROM answers WHERE device_id = ? AND answer_id = ?",
                     (writer_of(message), message["message_id"])).fetchone()
    return row["shown"] if row is not None and isinstance(row["shown"], str) else None


def note_held(db: sqlite3.Connection, chat_id: str, message: dict) -> bool:
    """For John's `message` in the chat `chat_id`, whose turn the director holds before its send (`held_unsent`): the
    line `handover.held`, logged once for a message, and whether it was (C8.4). One conditional update of the row of
    `answers` of the message's write, a message's or a Send again's, marks it `held_logged` where a submit marked it
    `handed_over` and no line was logged for it yet; where that changed the row, the line is logged, with the chat,
    the message, the turn's discussion, the message's `binding`, and the kind that the row keeps from its capture,
    ids and a kind alone. So it is once across reshapes and restarts, and a row that no submit handed over, as one
    whose turn went to a copy without the marker, is logged nothing."""
    with txn(db):
        marked = db.execute(
            "UPDATE answers SET payload = json_set(payload, '$.held_logged', json('true')) "
            "WHERE device_id = ? AND answer_id = ? AND op IN ('message', 'resend') "
            "AND CASE WHEN json_valid(payload) THEN json_extract(payload, '$.handed_over') END = 1 "
            "AND CASE WHEN json_valid(payload) THEN json_extract(payload, '$.held_logged') END IS NOT 1 "
            "RETURNING json_extract(payload, '$.shown_kind') AS kind",
            (writer_of(message), message["message_id"])).fetchone()
    if marked is None:
        return False
    log_event("handover.held", chat=chat_id, message=message["message_id"], discussion=message["binding"],
              kind=marked["kind"])
    return True


def submit_payload(discussion_id: str, body: str, event_id: str, shown: str | None = None) -> dict:
    """C8.4's stdin: the discussion the turn goes to, John's text as the gateway sanitized it, and the turn's event;
    and `shown`, what the chat showed as the acceptance captured it, the fourth key, only where it is not None: a
    copy without the handover takes three keys alone (C8.9)."""
    payload = {"discussion_id": discussion_id, "body": body, "event_id": event_id}
    return payload if shown is None else {**payload, "shown": shown}


async def submit_turn(ctx: Context, chat: dict, message: dict) -> dict:
    """Carry John's `message`, `sending` as its applier left it, to R2 for the discussion that it was accepted for, its
    `binding`, `chat.binding` at the time (C1.2), under the lock of `chat`'s session, and return the message's new
    delivery: `saved` for R2's `saved` and `duplicate`; `refused` for any refusal, the text kept for the composer; and
    after a call that told nothing, `saved` when the discussion store holds the turn's row and `refused` when it holds
    none. R2 is called once at most. A store that cannot be read then says neither: nothing is written, the message
    stays `sending` and its hold applied, and its delivery as its applier left it is returned (the coordinator's ruling
    on Task 33, in 35c). A message that the engine settled meanwhile keeps what it was given, and that delivery is
    returned. While it runs, the message is this process's (`_SUBMITTING`), which the engine's settle of the messages
    left `sending` passes over (`settle_left`)."""
    event = event_of(ctx.db, message)
    carried = (writer_of(message), message["message_id"])
    _SUBMITTING.add(carried)
    try:
        async with ctx.locks.lock(chat["chat"]["session_id"]):
            outcome = await _carry(ctx, chat, message, event)
            if outcome is None:
                return message["delivery"]
            return _write(ctx, chat["id"], message, outcome, ctx.clock.now())
    finally:  # however it ends: a message that it left `sending` is the engine's to settle
        _SUBMITTING.discard(carried)


async def _carry(ctx: Context, chat: dict, message: dict, event: str) -> _Outcome | None:
    """The message, the turn of `event`, to R2 and what came of it, None when that cannot be told (`_by_row`): one
    call, and its two `discussion-call` records, `calling` before it (`_calling`) and its outcome's after it; none at
    all when the write is not allowed through the copy (`_refused`), and none, Not sent, when its `calling` record
    cannot be written, so that no call of R2 goes unrecorded (the coordinator's ruling on Task 40c). What the write's
    row keeps of what the chat showed (`handover_of`) goes to R2 as C8.4's fourth key only while the copy carries the
    handover (C8.9), read here, under the session's lock, once the copy is checked, as its record reads when the
    submit is made; the row is then marked as handed over with the `calling` record, and a submit whose mark cannot
    be written is not made either."""
    try:
        copy_dir = writable_copy(ctx, ctx.clock.now(), path="discussion")
    except GatewayError as refusal:
        return _refused(refusal)
    shown = handover_of(ctx.db, message) if copycaps.of(ctx.db).handover else None
    if not _calling(ctx, chat["id"], message, ctx.clock.now(), handed_over=shown is not None):
        return _REFUSED
    payload = submit_payload(message["binding"], message["text"], event, shown)
    result = await call_launcher(ctx.cfg, copy_dir, "discussion-submit", payload, R2_TIMEOUT_S, run=ctx.run)
    status, reason = _reply(result, event)
    _record_call(ctx, chat["id"], message, status, reason, ctx.clock.now())
    if status in ("saved", "duplicate"):
        return _SAVED
    if status == "refused":
        log_event("discussion.refused", chat=chat["id"], message=message["message_id"], reason=reason)
        return _Outcome("refused", NOT_SENT_LINE, reason or "not_sent")
    if reason == _LACKS_R2:  # a copy approved before R2 landed: nothing submitted, so no row is read for it
        log_event("discussion.copy_lacks_r2", chat=chat["id"], message=message["message_id"])
        return _REFUSED
    return await _by_row(ctx, chat["id"], message["message_id"], event)


def _record_call(ctx: Context, chat_id: str, message: dict, status: str, reason: str | None, now: float) -> None:
    """The `discussion-call` record of a submit of John's `message` to its discussion, its `binding`, for the chat
    `chat_id`, in the caller's transaction when it has one (§12.9): the ids, R2's status and reason, or the gateway's
    for a call that gave none of C8.4's shape (`_reply`; `cut_off` for one that a stop cut off, `settle_cut_off`),
    never text."""
    append_audit(ctx.db, audit_body("discussion-call", now, device_id=writer_of(message),
                                    message_id=message["message_id"], target=chat_id,
                                    discussion_id=message["binding"], status=status, reason=reason), now)


def _calling(ctx: Context, chat_id: str, message: dict, now: float, *, handed_over: bool = False) -> bool:
    """The `calling` record of a submit of John's `message` about to begin at `now`, for the chat `chat_id`, in a
    transaction of its own (§12.9): the ids, the discussion, the status `calling` (`audit.CALLING`) and no reason,
    never text; and whether it was written. With `handed_over`, the submit sending C8.4's fourth key, the same
    transaction marks the write's row of `answers` as handed over, `handed_over` true in its payload (C3.4), so that
    the mark and the record are written together or not at all. One that cannot be written is logged as
    `discussion.calling_unrecorded` by its error's class."""
    try:
        with txn(ctx.db):
            append_audit(ctx.db, audit_body("discussion-call", now, device_id=writer_of(message),
                                            message_id=message["message_id"], target=chat_id,
                                            discussion_id=message["binding"], status=CALLING, reason=None), now)
            if handed_over:
                ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.handed_over', json('true')) "
                               "WHERE device_id = ? AND answer_id = ?", (writer_of(message), message["message_id"]))
    except Exception as error:  # a store locked past its busy timeout, or full: the submit is not made
        log_event("discussion.calling_unrecorded", chat=chat_id, message=message["message_id"],
                  error=type(error).__name__.lower())
        return False
    return True


async def settle_cut_off(ctx: Context, chat_id: str, message: dict) -> dict | None:
    """John's `message` in the chat `chat_id`, left `sending` with no executor of this process at work on it, settled
    from its turn's row as a submit that told nothing is (`_by_row`), never by a new call (§4.7, UX-16), by the newest
    submit that the audit records for it (`audit.last_call`), at the clock's time taken before the store is read, so
    that a read begun before R2's bound passed is judged as made then (the coordinator's ruling on Task 40c): the
    message's new delivery, or None while it stays `sending`. With no `calling` record, R2 was never called for it, and
    it is `refused`, `Not sent`, at once, the store unread. With one, it is `saved` when the discussion store holds the
    turn, and `Not sent` when it holds none once R2's bound, CUT_OFF_BOUND_S, has passed since that record, the
    submit's start; a younger one stays `sending`, since a stopped gateway's R2 may outlive it and insert the turn yet
    (the coordinator's ruling on Task 38, in 40c), and a row that R2 inserts meantime takes it over at the engine's next
    read of the store, as its source key is the turn's; and so does one whose store cannot be read. A submit whose
    `calling` record has no outcome after it, cut off before it was heard, takes its outcome record, status `error`
    and reason `cut_off`, with what is written (`_write`), or alone while the message stays `sending`, so that a later
    settle finds the submit heard and makes no second record of it (`_record_cut_off`)."""
    now = ctx.clock.now()
    call = last_call(ctx.db, "discussion-call", writer_of(message), message_id=message["message_id"])
    if call is None:
        outcome = _REFUSED  # no submit was ever begun for it
    else:
        outcome = await _by_row(ctx, chat_id, message["message_id"], event_of(ctx.db, message))
        if outcome is _REFUSED and now - call.began_at < CUT_OFF_BOUND_S:
            outcome = None  # R2 may insert the turn yet: the message waits out its bound
    if outcome is None:
        with txn(ctx.db):
            _record_cut_off(ctx, chat_id, message, now)
        return None
    return _write(ctx, chat_id, message, outcome, now, cut_off=True)


async def settle_left(ctx: Context) -> int:
    """Each message of John's that the discussion route carries, still `sending`, that no executor of this process
    holds (`_SUBMITTING`), settled as the start settles one (`settle_cut_off`): at once when no `calling` record names
    it, R2 never called for it, and else once R2's bound, CUT_OFF_BOUND_S, has passed since that record, so that a
    message whose submit told nothing on a store that could not be read, or that a start left `sending`, waits for no
    later start (the coordinator's ruling on M21, M28 and M43 of the whole-branch review). The engine's tick runs it;
    how many it settled. One that cannot be settled is logged as `discussion.settle_failed`, and keeps no other from its
    settle."""
    settled = 0
    for chat_id, message in _left_sending(ctx.db):
        if (writer_of(message), message["message_id"]) in _SUBMITTING:
            continue
        try:
            call = last_call(ctx.db, "discussion-call", writer_of(message), message_id=message["message_id"])
            if call is not None and ctx.clock.now() - call.began_at < CUT_OFF_BOUND_S:
                continue
            settled += await settle_cut_off(ctx, chat_id, message) is not None
        except Exception as error:  # one message that cannot be settled is not the others'
            log_event("discussion.settle_failed", chat=chat_id, message=message["message_id"],
                      error=type(error).__name__.lower())
    return settled


def _left_sending(db: sqlite3.Connection) -> list[tuple[str, dict]]:
    """Each message of John's still `sending` that the discussion route carries, a first send's or a Send again's
    (C3.4), as its row of `answers` names the route, in the order of their last change: its chat and the message.
    The row is the one that the store keeps under
    the message's writer (`receipts.writer_sql`), the pseudo device for a reply from a notification. A row that is no
    JSON names nothing, and is passed over."""
    rows = db.execute(
        "SELECT m.chat_id, m.data FROM messages AS m JOIN answers AS a ON a.op IN ('message', 'resend') "
        "AND a.answer_id = m.message_id "
        f"AND a.device_id = CASE WHEN json_valid(m.data) THEN {writer_sql('m.data')} END "
        "WHERE CASE WHEN json_valid(m.data) THEN json_extract(m.data, '$.delivery.state') END = 'sending' "
        "AND CASE WHEN json_valid(a.payload) THEN json_extract(a.payload, '$.route') END = 'discussion' "
        "ORDER BY m.seq").fetchall()
    return [(row["chat_id"], json.loads(row["data"])) for row in rows]


def _record_cut_off(ctx: Context, chat_id: str, message: dict, now: float) -> None:
    """In the caller's transaction: the outcome record of the submit of John's `message` that was cut off before it
    was heard, status `error`, reason `cut_off`, while the newest `calling` record of the message has no outcome after
    it (`audit.last_call`): never for a submit that never began, nor a second for one heard, by its executor or by a
    settle before this one."""
    call = last_call(ctx.db, "discussion-call", writer_of(message), message_id=message["message_id"])
    if call is not None and call.outcome is None:
        _record_call(ctx, chat_id, message, "error", "cut_off", now)


def _refused(refusal: GatewayError) -> _Outcome:
    """A write not allowed through the copy, nothing called: `router_drift`, with its paused line for the `discussion`
    path; else the kill switch's or the breaker's refusal, `Not sent`."""
    if refusal.code == "router_drift":
        return _Outcome("refused", _PAUSED, "router_drift")
    return _REFUSED


def _reply(result: RunResult, event: str) -> tuple[str, str | None]:
    """R2's reply as C8.4 prints it, `(status, reason)`: a status of its three, and a reason that is null or a code,
    for `event`, this message's; nothing else is read. A call that gave none is `error`, with the gateway's reason:
    `timeout`; `copy_lacks_r2` for the launcher's exit COPY_LACKS_R2, a copy without R2; `exit` for any other exit
    but 0 or a program that did not start; `malformed` for any other stdout, one for another event among them."""
    if result.timed_out:
        return "error", "timeout"
    if result.code == COPY_LACKS_R2:
        return "error", _LACKS_R2
    if result.code != 0:
        return "error", "exit"
    data = result.data
    if not (isinstance(data, dict) and data.get("status") in _STATUSES and data.get("event_id") == event
            and (data.get("reason") is None or (isinstance(data["reason"], str) and _CODE.fullmatch(data["reason"])))):
        return "error", "malformed"
    return data["status"], data.get("reason")


async def _by_row(ctx: Context, chat_id: str, message_id: str, event: str) -> _Outcome | None:
    """What the turn whose event is `event` makes of a submit that told nothing, read off the event loop, since a read
    waits out a lock: a row is `saved`, and none is `refused` (C8.4). A store that cannot be read says neither, since
    whether R2 saved the turn is unknown: it is logged, by its cause, and None is returned, the message left `sending`
    (the coordinator's ruling on Task 33, in 35c)."""
    finder = ctx.find_turn or functools.partial(find_turn, data_dir(ctx.cfg) / routercopy.STORES["discussion"])
    try:
        found = await asyncio.to_thread(finder, event)
    except RouterUnavailable as error:
        log_event("discussion.turn_unread", chat=chat_id, message=message_id, cause=error.cause)
        return None
    return _REFUSED if found is None else _SAVED


def _write(ctx: Context, chat_id: str, message: dict, outcome: _Outcome, now: float, *, cut_off: bool = False) -> dict:
    """The delivery of `outcome` written, in one transaction, and returned: on the message's row of `answers`, and on
    the message while it is still as its applier left it, its `seq` unchanged, announced withheld for a Positron chat,
    and for a chat no longer stored, which the gateway can no longer tell (C1.6), and the chat's `parked` as the turn's
    end leaves it (`repark`); with `cut_off`, at a settle of a message left `sending`, the record of the submit cut off
    (`_record_cut_off`). A message that changed meanwhile, which only the engine's reading of the turn's row does,
    keeps what it was given, and that delivery is returned: R2 saved that turn, so its hold took effect."""
    given = delivery(outcome.state, outcome.line, saved_at=ts(now) if outcome.state == "saved" else None)
    key = turn_key(event_of(ctx.db, message))
    db = ctx.db
    with txn(db):
        if cut_off:
            _record_cut_off(ctx, chat_id, message, now)
        record_delivery(db, writer_of(message), message["message_id"], given, outcome.code, now)
        stored = stored_message(db, key)
        if stored is None or stored["seq"] != message["seq"]:
            log_event("discussion.settled_elsewhere", chat=chat_id, message=message["message_id"])
            return given if stored is None else stored["delivery"]
        current = get_item(db, chat_id)
        put_message(db, {**stored, "delivery": given}, now, key, True if current is None else current["positron"])
        back_undelivered(ctx, chat_id, writer_of(message), message["message_id"], given, now)
        repark(ctx, chat_id, now)
    return given


def unfinished(db: sqlite3.Connection, chat_id: str) -> bool:
    """Whether a turn of John's in the chat is unfinished (§7.3, UX-9): a message of his, from the app or elsewhere,
    whose delivery is still on its way (`UNFINISHED`), its reply still to come."""
    return db.execute("SELECT 1 FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'john' "
                      "AND json_extract(data, '$.delivery.state') IN (SELECT value FROM json_each(?)) LIMIT 1",
                      (chat_id, json.dumps(UNFINISHED))).fetchone() is not None


# C2.2's delivery states of a message of John's that hera cannot say reached its session (CC-180; the coordinator's
# ruling of 2026-12-09): held before anything was typed; held where the text may or may not have landed, which no
# reply is matched to after; and refused after its acceptance, a dropped hold's among them. With them
# `session_stopped` under the line that says it was not sent (`_STOPPED_UNSENT`). Not among them: `held_no_reply` and
# `session_stopped` under the line that says it was sent, which reached the session and got no reply; `cancelled`,
# his own Undo; `replied`; and every state on its way (`UNFINISHED`), `not_picked_up` among those.
UNDELIVERED = ("held_unsent", "held_uncertain", "refused")
_STOPPED_UNSENT = DELIVERY[("session_stopped", "not-sent")].rpartition("}")[2]  # "; your message was not sent"
_BACK = ("done_for_now", "resolved_elsewhere")  # the states that a chat is brought back from (`withdrawal._BROUGHT_BACK`)


def undelivered(given: dict | None) -> bool:
    """Whether the delivery `given` of a message of John's says that it did not reach its session, or that hera
    cannot say that it did (`UNDELIVERED`; C2.2): the end that brings back a chat which the message parked
    (`back_undelivered`)."""
    if not given:
        return False
    stopped = given["state"] == "session_stopped" and (given["line"] or "").endswith(_STOPPED_UNSENT)
    return given["state"] in UNDELIVERED or stopped


def back_undelivered(ctx: Context, chat_id: str, device_id: str | None, message_id: str | None, given: dict | None,
                     now: float) -> None:
    """In the caller's transaction, once John's message that the store keeps under `device_id` and `message_id`
    (`receipts.writer_of`) has been given the delivery `given`: where that says the message did not reach its
    session (`undelivered`) and the message is one that parked its chat (C3.4's `park`, kept in its row of
    `answers`; CC-180), the chat `chat_id`, out of the stream, comes back into its run, unparked (`lifecycle.reopen`),
    so that the line under his message is seen: he pressed a link, and must learn that it did not go. A chat that
    notifies as it then stands arrives again for the notifier, as one that a reply to his own message brings back
    (`notify.policy.arrive_again`). Once for a message: its row is marked `park_back`, so that a delivery written
    again in the same state, as the engine's shaping of a turn's row writes one, brings back no chat that he has
    put down since. A message that parked nothing, a Send again's and a notification's reply among them, brings
    nothing back. A chat that something else brought into the stream meanwhile is left where it is, its message's
    row marked all the same: the mark is what says that the chat stands for the message, and while it does no
    rule of the tick takes the chat out (`currency.stands_undelivered`; CC-180)."""
    if device_id is None or message_id is None or not undelivered(given):
        return
    row = ctx.db.execute("SELECT CASE WHEN json_valid(payload) THEN json_extract(payload, '$.park') END AS park, "
                         "CASE WHEN json_valid(payload) THEN json_extract(payload, '$.park_back') END AS back "
                         "FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'message'",
                         (device_id, message_id)).fetchone()
    if row is None or row["park"] != 1 or row["back"] == 1:
        return
    chat = get_item(ctx.db, chat_id)
    if chat is None or chat["chat"] is None:
        return
    ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.park_back', json('true')) WHERE device_id = ? "
                   "AND answer_id = ?", (device_id, message_id))
    if chat["state"] not in _BACK:  # a row already, which now stands for the message as one brought back does
        return
    back = put_item(ctx.db, reopen(chat), now, ctx.tag_key)
    if level_of(back) is not None:
        arrive_again(ctx.db, chat_id, now)
    log_event("park.undelivered", chat=chat_id, message=message_id, state=given["state"])


def still_parked(db: sqlite3.Connection, chat: dict) -> bool:
    """Whether the stored `chat`, parked on a turn of John's when it was done for now, is parked still: while a turn of
    his is unfinished (`unfinished`), so that one refused, undone, or ended with no reply to come unparks it (UX-9;
    the coordinator's ruling on Task 33, in 35c)."""
    return chat["chat"]["parked"] and unfinished(db, chat["id"])


def repark(ctx: Context, chat_id: str, now: float) -> None:
    """In the caller's transaction, once a turn of John's in the chat `chat_id` has settled: the stored chat's
    `parked` as his turns now leave it (`still_parked`), written when that changed it."""
    chat = get_item(ctx.db, chat_id)
    if chat is not None and chat["chat"] is not None and chat["chat"]["parked"] != still_parked(ctx.db, chat):
        out = copy.deepcopy(chat)
        out["chat"]["parked"] = False
        put_item(ctx.db, out, now, ctx.tag_key)
