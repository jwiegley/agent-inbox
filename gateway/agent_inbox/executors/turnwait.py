"""A message of John's that waits for its session's turn to end and then goes, once (CC-234; the coordinator's design
note of 2026-12-22, which CC-235 builds on): the step by which `/goal-resume` follows a reply that an agent suggested
(`executors.suggestedsend`; John's J264: "submitting that text should also, as a second message afterward, send the
text `/goal-resume` as a second follow-up submission").

**Why it waits.** pi-warden judges a held call that is tried again by the newest prompt of the user's
(`latestUserPrompt` of its 2.6.1): the reply must be that prompt when the agent tries the call again, in the reply's
own turn. `/goal-resume` is a command of pi-goal-x's, which writes no message of the user's: sent while the reply's
turn runs, Pi runs it at once (its `prompt`, "Handle extension commands first (execute immediately, even during
streaming)"), and pi-goal-x's resume during host work waits for settlement; sent before the reply was taken, its
continuation could run first, under the older prompt, and the call be held again. So it goes only once the reply's
turn has ended, the session at its prompt, and nothing asked.

**Kept** (`keep`): as a message of the session's chat, John's, written by the gateway (GATEWAY_DEVICE) in his name,
its delivery `waiting` with C11.4's line `Waits for the session's turn to end`, stored under its turn's key as any
message of his is, with its row of `answers`, op `message` and no hold, whose payload keeps the route `conductor`,
`as_command` where the text reads as one, and what it waits for (`waits`): `after`, the text of the message whose
turn it follows; `goal`, that the session's goal must still be paused when it goes; and `item`, the item that says
its outcome. He sees it in the chat, and a restart loses nothing: the row is the state, found again at each tick.

**May it go now** (`may_go`), by the session's own record, read afresh: the session is listed and not halted; its
record says nothing pending, no question, no call at work, no opening of Pi's question bridge; the newest of its
messages is the assistant's, ended by itself (`stop`), and the newest of the user's among the lines read is `after`
(none at all is no other); the message is `waiting` still; and, where it says so, the goal is paused or blocked by
the record (`/goal-resume` resumes either; a goal complete or limited by its budget does not resume). A turn that
runs is NOT_YET, looked at again at a later tick; every other no is a stop (STOPS), whose line is the message's and
the item's: a question came first; the session went on (another message of the user's came first, or the turn ended
in an error or was aborted); the goal is not paused any more; the session stopped. And one whose turn has not ended
within WAIT_MOST_S of its making stops `expired`, a failure.

**Sent once** (`_try`): the message goes from `waiting` to `sending` in the one transaction that reads it so, and is
carried by the direct route's executor of John's messages (`executors.conductor.send_message`), as a message whose
hold fell due is (`api.chats._apply_message`): the same send, its row of `conductor_sends`, its settle and its lines,
with this module's look again under the session's lock (`before`). A refusal before any key because the session was
working at that moment puts the message back to `waiting`; a send cut off by a restart is settled from its row as any
message's is (`conductor.settle_cut_off_message`), and never sent again.

**What follows** is said once, on the item (`_said`): the reply's own line and `; then /goal-resume` where it went;
or the stop's line (`vocab.AFTER_REPLY`); and a failure, a send refused or left uncertain or a wait that expired, as
the item's reason `not_done` with its line (`vocab.AFTER_REPLY_FAILED`), which is also the one notification (J261:
none says that a write went, and a failure does). A command typed into Pi writes no prompt of the user's, so its
send stays `uncertain` by the record; `/goal-resume` is then known by the goal's own continuation event, its state
`active` in the record within RESUME_CONFIRM_S, and its message says `Sent; the session took it`.
"""
import asyncio
import hashlib
import json

from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.executors import conductor
from agent_inbox.executors.discussion import app_event, delivery, record_delivery, stored_message, turn_key
from agent_inbox.ids import new_uuid
from agent_inbox.lifecycle import close
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.readers import pinative, wardenheld
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.scanstate import HERA
from agent_inbox.receipts import GATEWAY_DEVICE, new_receipt
from agent_inbox.sanitize import looks_like_command
from agent_inbox.shape import escapes
from agent_inbox.shape.fleet import busy, halted
from agent_inbox.store import get_item, put_item, put_message, txn
from agent_inbox.vocab import AFTER_REPLY, AFTER_REPLY_FAILED, DELIVERY

WAITING = "waiting"
WAITS = DELIVERY[("waiting", "turn-end")]
NOT_YET = "not_yet"  # `may_go`'s word for a turn that runs: looked at again at a later tick
STOPS = ("question", "went_on", "not_paused", "stopped")  # `may_go`'s stops, each a line (`vocab.DELIVERY`)
RESUMABLE = ("paused", "blocked")  # the goal's states that pi-goal-x's `/goal-resume` resumes
WAIT_MOST_S = 6 * 3600.0  # how long a message waits for its turn's end at the most
RESUME_CONFIRM_S = 30.0  # how long the record is read for the goal's continuation after `/goal-resume`
RESUME_EVERY_S = 1.0
_WORKING = DELIVERY[("held_unsent", "working")]
_TASKS: dict[str, asyncio.Task] = {}  # the tries that a task of this process carries, by the message's id


def keep(ctx: Context, chat: dict, text: str, waits: dict, now: float) -> str:
    """Keep `text` as a message of `chat` that waits for its session's turn to end (the module's "Kept"), in one
    transaction, and return its id. `waits` is what it waits for: `after`, `goal` and `item`."""
    message_id = new_uuid()
    message = blank_message(chat["id"], message_id, "john", ts(now))
    message.update(via="app", device_id=GATEWAY_DEVICE, text=text, delivery=delivery(WAITING, WAITS))
    payload = {"route": "conductor", "as_command": looks_like_command(text), "confirm": None, "hold_ms": 0,
               "park": False, "waits": waits}
    binding = hashlib.sha256(f"turnwait:{chat['id']}:{message_id}".encode()).hexdigest()
    from agent_inbox.api.writes import bind_write  # the one statement that binds a write
    with txn(ctx.db):
        put_message(ctx.db, message, now, _key(message_id), chat["positron"])
        bind_write(ctx.db, GATEWAY_DEVICE, message_id, "message", chat["id"], binding, None,
                   new_receipt(WAITING, None, None, now), payload, None, now)
    ctx.bus.notify()
    log_event("turnwait.kept", chat=chat["id"], message=message_id)
    return message_id


def _key(message_id: str) -> str:
    """The source key of a message that the gateway keeps in John's name (`discussion.turn_key`)."""
    return turn_key(app_event(GATEWAY_DEVICE, message_id))


def turn_of(lines: list, after: str) -> str | None:
    """Of a Pi record's `lines`: None where its newest message is the assistant's, ended by itself, and the newest of
    the user's among them is `after` or there is none; NOT_YET where the turn goes on; `went_on` where another
    message of the user's is the newest of his, or the turn ended otherwise than by itself."""
    newest, said = None, None
    for line in lines:
        entry = pinative._entry(line)
        message = entry.get("message") if entry is not None and entry.get("type") == "message" else None
        if not isinstance(message, dict):
            continue
        newest = message
        if message.get("role") == "user":
            said = wardenheld._text(message.get("content"))
    if newest is None:
        return NOT_YET
    if said is not None and said.strip() != after.strip():
        return "went_on"
    if newest.get("role") != "assistant" or newest.get("stopReason") == "toolUse":
        return NOT_YET
    return None if newest.get("stopReason") == "stop" else "went_on"


def may_go(session: Session | None, reading: pinative.Reading, lines: list, waits: dict, goal: object) -> str | None:
    """Whether the waiting message of `waits` may go now (the module's "May it go now"): None where it may; NOT_YET
    where the turn goes on; else the stop's code. `reading` and `lines` are the session's record read afresh, and
    `goal` its goal as the record last said it (`readers.goalstate.Goal`, None for none)."""
    if session is None or halted(session):
        return "stopped"
    if reading.state == "unknown":
        return NOT_YET
    if reading.state == "pending" or reading.opening is not None:
        return "question"
    if reading.waiting or busy(session):
        return NOT_YET
    turn = turn_of(lines, waits.get("after") or "")
    if turn is not None:
        return turn
    if waits.get("goal") and getattr(goal, "state", None) not in RESUMABLE:
        return "not_paused"
    return None


def _goal(ctx: Context, session: Session, reading: pinative.Reading) -> object:
    """The session's goal: as its record read afresh tells it, else as the reader keeps it."""
    if reading.told is not None:
        return reading.goal
    try:
        return None if ctx.pinative is None else ctx.pinative.goals().get(session.id)
    except Exception:
        return None


def waiting_rows(db) -> list:
    """The rows of `answers` of the messages that the gateway keeps waiting, or whose outcome it has still to say on
    their item, oldest first."""
    return db.execute("SELECT answer_id, target, state, payload, created_at FROM answers WHERE device_id = ? AND "
                      "op = 'message' AND CASE WHEN json_valid(payload) THEN json_type(payload, '$.waits') END = "
                      "'object' AND CASE WHEN json_valid(payload) THEN json_extract(payload, '$.said') END IS NULL "
                      "ORDER BY created_at", (GATEWAY_DEVICE,)).fetchall()


def due(ctx: Context, native: dict, now: float) -> list[asyncio.Task]:
    """Each tick (`engine._tick`): each message that waits, looked at by the reader's reading of its session as it
    stands, and tried by a task of its own (`_try`) where its turn may have ended or a question stands; one that has
    waited WAIT_MOST_S stopped `expired`; and one that is waiting no more and whose outcome was not said, its try cut
    off by a restart, said now by its delivery. The tasks begun are returned."""
    tasks = []
    for row in waiting_rows(ctx.db):
        message_id = row["answer_id"]
        if message_id in _TASKS:
            continue
        message = stored_message(ctx.db, _key(message_id))
        state = None if message is None else (message["delivery"] or {}).get("state")
        if state not in (WAITING, "sending"):
            _said_by(ctx, row, message, now)
            continue
        if state != WAITING:
            continue
        if now - row["created_at"] > WAIT_MOST_S:
            stop(ctx, message_id, "expired", now)
            continue
        chat = get_item(ctx.db, row["target"])
        session_id = None if chat is None or chat["chat"] is None else chat["chat"]["session_id"]
        reading = native.get(session_id, (None, 0.0))[0]
        if reading is None or reading.state == "unknown" or (reading.state == "none" and reading.waiting):
            continue
        task = _TASKS[message_id] = ctx.drain.carry(_try(ctx, message_id))
        task.add_done_callback(lambda _done, one=message_id: _TASKS.pop(one, None))
        tasks.append(task)
    return tasks


async def _try(ctx: Context, message_id: str) -> None:
    """One try of the waiting message `message_id` (the module's "Sent once")."""
    try:
        await _tried(ctx, message_id)
    except Exception as error:
        log_event("turnwait.failed", message=message_id, error=type(error).__name__.lower())


async def _tried(ctx: Context, message_id: str) -> None:
    from agent_inbox.executors.native import read_now  # the executor of a session's own question
    row = ctx.db.execute("SELECT target, payload FROM answers WHERE device_id = ? AND answer_id = ?",
                         (GATEWAY_DEVICE, message_id)).fetchone()
    message = stored_message(ctx.db, _key(message_id))
    if row is None or message is None or (message["delivery"] or {}).get("state") != WAITING:
        return
    waits = json.loads(row["payload"])["waits"]
    chat = get_item(ctx.db, row["target"])
    session = None if ctx.catalog is None or chat is None else ctx.catalog.session(chat["chat"]["session_id"])
    if session is None:
        return  # not listed now: looked at again, until its wait expires
    destination = _destination(ctx, session)
    reading, lines = await read_now(ctx, session, destination)
    why = may_go(session, reading, lines, waits, _goal(ctx, session, reading))
    if why == NOT_YET:
        return
    if why is not None:
        stop(ctx, message_id, why, ctx.clock.now())
        return
    now = ctx.clock.now()
    with txn(ctx.db):  # waiting to sending, once
        message = stored_message(ctx.db, _key(message_id))
        if message is None or (message["delivery"] or {}).get("state") != WAITING:
            return
        sending = delivery("sending", DELIVERY[("sending", None)])
        message = put_message(ctx.db, {**message, "delivery": sending}, now, _key(message_id), chat["positron"])
        record_delivery(ctx.db, GATEWAY_DEVICE, message_id, sending, None, now)
    ctx.bus.notify()
    stopped: list[str] = []

    async def before(current: Session) -> str | None:
        """The look again under the session's lock: a stop's code ends the send with nothing typed."""
        reading, lines = await read_now(ctx, current, destination)
        why = may_go(current, reading, lines, waits, _goal(ctx, current, reading))
        if why is None:
            return None
        stopped.append(why)
        return "working" if why == NOT_YET else "menu" if why == "question" else "session_changed"

    given = await conductor.send_message(ctx, chat, message, before=before)
    now = ctx.clock.now()
    state = (given or {}).get("state")
    if state == "held_unsent" and (stopped == [NOT_YET] or (given or {}).get("line") == _WORKING):
        _back(ctx, message_id, chat, now)  # nothing was typed while it worked: it waits again
        return
    if stopped and stopped[0] != NOT_YET:
        stop(ctx, message_id, stopped[0], now, sent=False)
        return
    if state == "held_uncertain" and waits.get("goal") and await _resumed(ctx, session, destination):
        _taken(ctx, message_id, chat, ctx.clock.now())
    _said_by(ctx, _row(ctx, message_id), stored_message(ctx.db, _key(message_id)), ctx.clock.now())


def _destination(ctx: Context, session: Session) -> str | None:
    """Where ssh reaches a session of another host, None for hera's (`executors.native._terminal`'s rule)."""
    if session.host == HERA:
        return None
    destination = ctx.catalog.destination(session.host)
    return destination if destination is not None and pinative.DESTINATION.fullmatch(destination) else None


async def _resumed(ctx: Context, session: Session, destination: str | None) -> bool:
    """Whether the session's record shows its goal resumed, `active` (the goal's continuation event, which
    pi-goal-x writes at each `/goal-resume`; `readers.goalstate`), within RESUME_CONFIRM_S."""
    from agent_inbox.executors.native import read_now  # the executor of a session's own question
    loop = asyncio.get_running_loop()
    began = loop.time()
    while True:
        reading, _ = await read_now(ctx, session, destination)
        if reading.told is not None and getattr(reading.goal, "state", None) == "active":
            return True
        if loop.time() - began >= RESUME_CONFIRM_S:
            return False
        await asyncio.sleep(RESUME_EVERY_S)


def _row(ctx: Context, message_id: str):
    return ctx.db.execute("SELECT answer_id, target, state, payload, created_at FROM answers WHERE device_id = ? "
                          "AND answer_id = ?", (GATEWAY_DEVICE, message_id)).fetchone()


def _back(ctx: Context, message_id: str, chat: dict, now: float) -> None:
    """The message, refused before any key while its session worked, waiting again."""
    with txn(ctx.db):
        message = stored_message(ctx.db, _key(message_id))
        if message is None:
            return
        waiting = delivery(WAITING, WAITS)
        put_message(ctx.db, {**message, "delivery": waiting}, now, _key(message_id), chat["positron"])
        record_delivery(ctx.db, GATEWAY_DEVICE, message_id, waiting, None, now)
    ctx.bus.notify()
    log_event("turnwait.waits_again", message=message_id)


def _taken(ctx: Context, message_id: str, chat: dict, now: float) -> None:
    """The command's message, left `held_uncertain` by its send, `sent` once its session's record showed it taken."""
    with txn(ctx.db):
        message = stored_message(ctx.db, _key(message_id))
        if message is None or (message["delivery"] or {}).get("state") != "held_uncertain":
            return
        sent = {**delivery("sent", DELIVERY[("sent", "taken")]), "sent_at": ts(now)}
        put_message(ctx.db, {**message, "delivery": sent}, now, _key(message_id), chat["positron"])
        record_delivery(ctx.db, GATEWAY_DEVICE, message_id, sent, "taken", now)
    ctx.bus.notify()


def stop(ctx: Context, message_id: str, code: str, now: float, *, sent: bool = True) -> None:
    """The waiting message `message_id` not sent, for `code`, a stop of STOPS or `expired`: its delivery `refused`
    with the stop's line, on the message and on its row; and its outcome said on its item. `sent` False where the
    send itself settled the message already, refused before any key: its line is the stop's all the same."""
    row = _row(ctx, message_id)
    message = stored_message(ctx.db, _key(message_id))
    if row is None or message is None:
        return
    chat = get_item(ctx.db, row["target"])
    with txn(ctx.db):
        refused = delivery("refused", DELIVERY[("refused", code)])
        put_message(ctx.db, {**message, "delivery": refused}, now, _key(message_id),
                    True if chat is None else chat["positron"])
        record_delivery(ctx.db, GATEWAY_DEVICE, message_id, refused, code, now)
    ctx.bus.notify()
    log_event("turnwait.stopped", message=message_id, code=code, sent=sent)
    _said(ctx, row, "expired" if code == "expired" else code, now, failed=code == "expired")


def _said_by(ctx: Context, row, message: dict | None, now: float) -> None:
    """The outcome of a message that is waiting no more said on its item by its delivery: `sent` or `replied`, the
    command taken; a refusal of the gateway's own look, its stop (said by `stop` already); anything else a failure,
    with its line."""
    if row is None:
        return
    given = (message or {}).get("delivery") or {}
    state, line = given.get("state"), given.get("line")
    if state in ("sent", "replied"):
        _said(ctx, row, "resumed", now)
        return
    stops = {DELIVERY[("refused", code)]: code for code in STOPS}
    if state == "refused" and line in stops:
        _said(ctx, row, stops[line], now)
        return
    if state == "held_uncertain":
        _said(ctx, row, "uncertain", now, failed=True)
        return
    _said(ctx, row, "unsent", now, failed=True, line=line or DELIVERY[("held_unsent", None)])


def _said(ctx: Context, row, code: str, now: float, *, failed: bool = False, line: str | None = None) -> None:
    """Say once, on the item that the waiting message of `row` follows, what came of it (`say`), and mark the row
    said, so that it is said no more."""
    payload = json.loads(row["payload"])
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.said', ?) WHERE device_id = ? AND "
                       "answer_id = ?", (code, GATEWAY_DEVICE, row["answer_id"]))
        say(ctx, (payload.get("waits") or {}).get("item"), code, now, failed=failed, line=line)
    log_event("turnwait.said", message=row["answer_id"], code=code, failed=failed)


def say(ctx: Context, item_id: str | None, code: str, now: float, *, failed: bool = False,
        line: str | None = None) -> None:
    """In the caller's transaction, or its own: say on the answered item `item_id` what followed its reply (the
    module's "What follows"): after its reason's own line, `; ` and AFTER_REPLY's line of `code`; or for a failure,
    the reason `not_done` with AFTER_REPLY_FAILED's line, `line` filling it, and its one notification."""
    with txn(ctx.db):
        stored = None if item_id is None else get_item(ctx.db, item_id)
        if stored is None or stored["stream"] is not None or stored["reason"] is None:
            return
        if failed:
            reason = AFTER_REPLY_FAILED[code].format(line=(line or "").rstrip("."))
            reach = escapes.reach(ctx.db, ctx.catalog, stored["asker"]["session_id"])
            item = put_item(ctx.db, close(stored, stored["state"], "not_done", now, ctx.cfg.tz, reach=reach,
                                          reason=reason), now, ctx.tag_key)
            if ctx.notifier is not None:
                ctx.notifier.send_line(item["tag"], "withdrawn", now)
        else:
            reason = {**stored["reason"], "text": f"{stored['reason']['text']}; {AFTER_REPLY[code]}"}
            put_item(ctx.db, {**stored, "reason": reason}, now, ctx.tag_key)
    ctx.bus.notify()
