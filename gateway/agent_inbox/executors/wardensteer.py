"""The executor for a call that pi-warden held in its steer mode (John's word of 2026-12-04): John's answer to the
item of a hold (`shape.wardenhold`), given as pi-warden itself takes it: ONE message into the session's chat,
Approve's fixed text, Decline's, or his own words, sent by the direct route that carries his chat messages
(`executors.conductor.send`, op `warden`). No dialog is open for such a hold, so no key is ever sent to one:
nothing here types an arrow, a digit, Enter or Escape.

When the answer's hold falls due its applier has set the item `sending` and handed the answer to
`executors.native`, which hands every answer to a hold's item on to `send_choice`. The send then waits for the
session's lock, which every executor shares, and under it, once the session is read again in the catalog and
before anything is typed (`send`'s `before`), in this order, the first failure ending the answer with nothing
sent:

1. **The answer is still wanted**: the item holds it in `sending` still.
2. **The session's own record is read afresh** (`executors.native.read_now`), never from what the background
   reader keeps. The hold must stand there still, the same one by its id: a record that shows it no more, the
   user having answered at the terminal or the session having gone on, ends the answer as `changed`, the item
   `Answered at the terminal`, or `Session moved on` where nobody answered; a record that cannot be read sends
   nothing. While a turn that began by itself runs, the goal's checkpoint, a mail, a background command's end, the hold
   stands and the answer waits, `working`, for the session's prompt (CC-274): pi-warden does not count the first message
   typed into such a turn (its `beforeAgentStartFired`). So does one to a hold with a ticket for SETTLE_S after the
   turn's end, since a goal's checkpoint follows within half a second.
3. **The hold is the question that the item shows**, as its shaper shapes it now, its ask, its command, its
   context and its options word for word: he approved what he read.
4. **The message is one that may be typed**: what the option that he chose says it sends, which must be the
   shaper's own fixed text of the hold as it is read now (`shape.wardenhold.text_of`); or his own words, where
   they begin with neither `!` nor `/`, which Pi's composer would run as a command. That last is judged before
   the lock: such words are never typed, whatever the record says.
5. **The audit's `calling` record** is written, as before any key of a native answer.

Then the direct route sends the message once, by its own rules, and its own guards refuse it with nothing typed
while a question of its own is open, or another writer stands before it. (Not for its listing or Pi's editor saying
that the session works: the turn is over by the record, and its last hooks may run still; CC-235.) The message is
never sent again by this executor; an answer that was not sent is John's still, kept and tried again as any
answer of his that could not be delivered (C8.21).

**The record confirms it.** After a send that typed, the session's record is read until it shows a newer message of
the user's than the newest before the send (`executors.goalresume.taken`): one that begins with the text that was sent
(`executors.goalresume.delivered`) is `recorded`, the item `answered`; any other, or none within
`native.HOOKS_S`, since Pi takes it only once the turn's last hooks have run, is `uncertain`, never a success. What
pi-warden then makes of the reply is the session's to say, in its chat: an approval releases one held call when the
agent retries it, or holds it at its next gate, whose code Approve then sends with this one's
(`readers.standing`, "A call of two gates"). After any answer that the record showed, a Decline too since John's J271
(CC-247), a goal of the session's that the record said was paused or blocked is resumed once that turn has ended
(`executors.goalresume.keep`; CC-234). The reply to the answer is the agent's turn as any other is, a row only where
it asks (`currency.johns_write`).

| What happened | Receipt | Item |
|---|---|---|
| the record shows the message | `recorded` | `answered` |
| the hold stood no more, nothing sent | `refused`, `changed` | `resolved_elsewhere`, `Answered at the terminal` or `Session moved on` |
| nothing was sent | `refused`, `not_sent`, and why | kept for another try (C8.21) |
| the message was typed and the record does not confirm it | `uncertain` | `uncertain` |

The audit's records and the settling of an answer whose executor was cut off are `executors.native`'s own; the
send's row, its record and its reply are the direct route's.
"""
import asyncio

from agent_inbox.clock import parse_ts
from agent_inbox.context import Context
from agent_inbox.executors import goalresume, native
from agent_inbox.executors.conductor import send
from agent_inbox.executors.native import _ANSWERED, _GONE, _NOT_SENT, _UNCERTAIN, read_now
from agent_inbox.logrule import log_event
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.wardenheld import SEND_OP, WardenHeld
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardenhold import sent_by, shape_warden_hold, text_of
from agent_inbox.vocab import NATIVE_NOT_SENT

COMMANDS = ("!", "/")  # what begins a line that Pi's composer takes for a command, and that is never typed
SETTLE_S = 2.0  # how long after a turn's end the answer to a hold with a ticket may go
_GONE_CODE = "gone"  # `before`'s code for a hold that stands no more
_MOVED_CODE = "moved_on"  # and for one that nobody answered, its session having gone on by itself (CC-256)
_SETTLED = "settled"  # and for an answer that something else settled while it waited


def _shown(ctx: Context, item: dict, session: Session, asked: WardenHeld) -> bool:
    """Whether the hold `asked` is the question that `item` shows: its ask, its command, its context and its
    options, key for key, label for label and description for description, are what its shaper makes of the
    hold now, and a tap answers it."""
    fresh = shape_warden_hold(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())
    options = [(one["key"], one["label"], one["description"]) for one in item["options"] or ()]
    return (fresh["marks"]["needs_pane"] is None
            and (item["ask"], item["command"], item["context"]) == (fresh["ask"], fresh["command"], fresh["context"])
            and options == [(one["key"], one["label"], one["description"]) for one in fresh["options"]])


def _message(item: dict, answer: dict) -> str | None:
    """The message that `answer` sends: his own words, where the answer carries them and they are no command of
    Pi's composer; else what the option that he chose says it sends, under its label (`shape.wardenhold.sent_by`),
    so that what is typed is what he read. None for neither."""
    words = answer.get("text")
    if words is not None:
        return None if not words.strip() or words.lstrip().startswith(COMMANDS) else words
    return sent_by(next((one["description"] for one in item["options"] or ()
                         if one["key"] == answer.get("choice")), None))


def waits(ctx: Context, item: dict, session: Session, reading: pinative.Reading) -> bool:
    """Whether an answer to the hold's item `item` waits by `reading`, the session's record read now: the hold stands
    under a turn that began by itself, or it has a ticket and its turn ended less than SETTLE_S ago (the module's
    step 2)."""
    if reading.standing is not None and native_id(session.id, reading.standing.call_id) == item["id"]:
        return True
    asked, over = reading.asked, reading.stopped if reading.ended is None else reading.ended
    return (reading.state == "pending" and isinstance(asked, WardenHeld)
            and native_id(session.id, asked.call_id) == item["id"]
            and over is not None and abs(ctx.clock.now() - over) < SETTLE_S and any(call.ticket for call in asked.calls))


def _stands(ctx: Context, item: dict, session: Session, reading: pinative.Reading, answer: dict,
            text: str) -> str | None:
    """Why the message `text` may not be sent for `answer` by what `reading`, the session's record read now,
    shows, as `send`'s `before` says it; None where it may (the module's steps 2 to 4)."""
    if reading.state == "unknown":
        return "no_record"
    asked = reading.asked
    if reading.standing is not None and native_id(session.id, reading.standing.call_id) == item["id"]:
        return "working"
    if reading.state != "pending" or not isinstance(asked, WardenHeld) \
            or native_id(session.id, asked.call_id) != item["id"]:
        return _MOVED_CODE if reading.went_on_from(parse_ts(item["since"])) else _GONE_CODE
    if not _shown(ctx, item, session, asked):
        return "changed"
    if answer.get("text") is None and text != text_of(asked, int(answer["choice"])):
        return "changed"  # an option's message is the shaper's own fixed text of this hold, and no other
    return "working" if waits(ctx, item, session, reading) else None


async def _delivered(ctx: Context, session: Session, destination: str | None, before: str | None, text: str) -> bool:
    """After a send that typed: whether the session's record shows the text `text` as a message of the user's after the
    one of the id `before`, within `native.HOOKS_S`, read every `native.CONFIRM_EVERY_S`, six times
    `native.CONFIRM_READS_MOST` at the most and twice at the least. Any other message of the user's there is no."""
    loop = asyncio.get_running_loop()
    began = loop.time()
    for read in range(native.CONFIRM_READS_MOST * 6):
        if read:
            if read > 1 and loop.time() - began >= native.HOOKS_S:
                break
            await asyncio.sleep(native.CONFIRM_EVERY_S)
        _, lines = await read_now(ctx, session, destination)
        taken = goalresume.taken(lines, before, text)
        if taken is not None:
            return taken
    return False


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: object,
                      destination: str | None) -> dict:
    """Carry `answer`, John's answer to the hold's item `item`, into the chat of the Pi session `session` (the
    module's docstring), and return the receipt that the answer then has. `terminal` is the native executors'
    own and is not used: no pane is looked at and no key is sent."""
    item_id = item["id"]
    if not native._unsettled(ctx.db, item_id, answer):
        log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
        return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
    text = _message(item, answer)
    if text is None:  # no option of the item's, or words that Pi's composer would run: never typed
        return _stopped(ctx, item_id, answer, "at_terminal", called=False)
    called = []  # filled once `before` has let the send go on, its `calling` record written

    async def before(current: Session) -> str | None:
        """`send`'s `before`, under the session's lock: the code that ends the answer with nothing sent, None
        where the message may go."""
        if not native._unsettled(ctx.db, item_id, answer):
            return _SETTLED
        reading, _ = await read_now(ctx, current, destination)
        refused = _stands(ctx, item, current, reading, answer, text)
        if refused is not None:
            return refused
        # Settled while the record was read, as the tick settles an answer held past its bound: nothing is typed.
        if not native._unsettled(ctx.db, item_id, answer):
            return _SETTLED
        if not native._calling(ctx, item_id, answer):
            return "unbegun"
        called.append((reading.said_id, goalresume.resumable(ctx, current, reading), reading.event))
        return None

    sent = await send(ctx, session, text, chat_id=f"chat:{session.id}", op=SEND_OP, item_id=item_id,
                      device_id=answer["device_id"], wanted=lambda db: native._unsettled(db, item_id, answer),
                      before=before)
    if sent["state"] == "refused" or not called:
        if sent["code"] == _SETTLED:
            log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
            return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
        return _stopped(ctx, item_id, answer, sent["code"], called=bool(called))
    before_id, goal, event = called[0]
    outcome = _ANSWERED if await _delivered(ctx, session, destination, before_id, text) else _UNCERTAIN
    if outcome != _ANSWERED:
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=outcome, cause=None, arrows=0)
    else:
        try:  # an answer that the record showed, a Decline too: the goal resumed once its turn has ended (CC-234, CC-247)
            goalresume.keep(ctx, item_id, session, text, goal, event, ctx.clock.now(), known=True)
        except Exception as error:  # its failure costs the answer nothing
            log_event("warden.keep_failed", target=item_id, error=type(error).__name__.lower())
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=0)


def _stopped(ctx: Context, item_id: str, answer: dict, code: str | None, *, called: bool) -> dict:
    """The outcome of an answer that sent nothing, by the code that stopped it, `before`'s or the direct route's:
    the hold gone, `changed`; else `not_sent` under that code where the answers' lines know it, and as stopped
    before any key where they do not."""
    outcome = _GONE if code in (_GONE_CODE, _MOVED_CODE) else _NOT_SENT
    why = (None if code == _GONE_CODE else code) if outcome == _GONE else code if code in NATIVE_NOT_SENT else "unbegun"
    log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=outcome, cause=why, arrows=0)
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), why=why, digits=0 if called else None)
