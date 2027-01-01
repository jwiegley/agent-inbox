"""The executor of a message's suggested replies (CC-234; John's J264 and J265 of 2026-12-22): John's answer to the
poll that `shape.suggestedask` makes, carried into the session as ONE message of his, or as nothing.

- **Stay blocked** sends nothing: the item is answered at once, its receipt `✓ Nothing sent` (`applied`), and
  nothing comes back for the message, no poll and no chat row (`piasks.NativeAsks._suggestion`).
- **A reply**, at its option's tap, or **his own words**, his `Submit custom response` (the item's Reply), go as one
  message into the session's chat by the direct route that carries his chat messages (`executors.conductor.send`,
  op SEND_OP), whatever the session's tool. His words that begin with `!` or `/` are never typed: Pi's composer
  would run them as a command (the Reply's call refuses them first, `api.dialog`).

When the answer falls due its applier has set the item `sending` and handed it to `executors.native`, which hands
every answer to such an item on here. The send waits for the session's lock, and under it, before anything is typed
(`send`'s `before`), in this order, the first failure ending the answer with nothing sent:

1. **The answer is still wanted**: the item holds it in `sending` still.
2. **The session's own record is read afresh** (`executors.native.read_now`). The message must stand there still,
   suggesting what it did: a record that shows it no more, John having answered at the terminal or the session having
   gone on, ends the answer as `changed`, the item `Answered at the terminal`, or `Session moved on` where the record
   shows that nobody answered; a record that cannot be read sends nothing. While a turn that began by itself runs in a
   Pi session, the request stands and the answer waits, `working`, for the session's prompt (`readers.standing`;
   CC-274).
3. **The poll is the one that the item shows**, as its shaper shapes it now, word for word: he chose what he read.
4. **The text is the reply of the option that he chose**, the record's own at its place, or his own words.
5. **The audit's `calling` record** is written, as before any key of a native answer.

Then the direct route sends the message once, by its own rules and with its own guards, the listing's `running`
refusing nothing of this op, since the record read under the lock showed the turn over (`conductor._own_way`). The
record confirms it: the first message after the asking one is the user's, beginning with the text sent
(`followed`, read by the session's tool; `goalresume.delivered`), or, in a Pi session, one of the user's newer than the
newest before the send does (`goalresume.taken`), within `native.CONFIRM_S`; else the answer is
`uncertain`, never a success. A reply that is `/goal-resume` alone is offered only while the session's goal is paused
or blocked (`piasks`), goes no sooner than `goalresume.SETTLE_S` after the message's own time (else not sent, kept
and tried again), and is known by a new continuation event of the goal's, as the gateway's own is
(`goalresume.resumed`).

**Then `/goal-resume`** (J264): after any other reply of a Pi session that went or is uncertain, where the record
said that its goal was paused or blocked when it was typed, the session's entry is kept (`goalresume.keep`), and the
goal is resumed once the reply's turn has ended. A Claude or a Codex session gets the reply alone. An answer of his
that was not sent is his still, kept and tried again as any answer of his that could not be delivered (C8.21);
Auto-approve's is never tried again.

| What happened | Receipt | Item |
|---|---|---|
| Stay blocked | `applied`, `stayed` | `answered` |
| the record shows the message after the asking one | `recorded` | `answered` |
| the message stood no more, nothing sent | `refused`, `changed` | `resolved_elsewhere`, `Answered at the terminal` |
| nothing was sent | `refused`, `not_sent`, and why | kept for another try (C8.21) |
| the message was typed and the record does not confirm it | `uncertain` | `uncertain` |
"""
import asyncio

from agent_inbox.clock import parse_ts
from agent_inbox.context import Context
from agent_inbox.executors import goalresume, native
from agent_inbox.executors.conductor import send
from agent_inbox.executors.native import _ANSWERED, _GONE, _NOT_SENT, _UNCERTAIN, read_now
from agent_inbox.logrule import log_event
from agent_inbox.readers import pinative, wardenheld
from agent_inbox.readers.catalog import Session
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.suggestedask import reply_of, shape_suggested, stays
from agent_inbox.suggested import COMMANDS, REPLY_CALL, RESUME, SEND_OP, Suggested
from agent_inbox.vocab import NATIVE_NOT_SENT

STAYED = "stayed"  # the receipt's code of Stay blocked (`vocab.RECEIPTS`)
_GONE_CODE = "gone"  # `before`'s code for a message that stands no more
_MOVED_CODE = "moved_on"  # and for one that nobody answered, its session having gone on by itself
_SETTLED = "settled"  # and for an answer that something else settled while it waited


def _shown(ctx: Context, item: dict, session: Session, asked: Suggested) -> bool:
    """Whether the replies `asked` are the poll that `item` shows: its ask, its command, its context and its
    options, key for key, label for label and description for description, are what its shaper makes of them now,
    and a tap answers it."""
    fresh = shape_suggested(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())
    options = [(one["key"], one["label"], one["description"]) for one in item["options"] or ()]
    return (fresh["marks"]["needs_pane"] is None
            and (item["ask"], item["command"], item["context"]) == (fresh["ask"], fresh["command"], fresh["context"])
            and options == [(one["key"], one["label"], one["description"]) for one in fresh["options"]])


def _message(item: dict, answer: dict) -> str | None:
    """The message that `answer` sends: his own words, where the answer carries them and they are no command of the
    composer's; else the reply of the option that he chose, as its label gives it (`shape.suggestedask.reply_of`).
    None for neither."""
    words = answer.get("text")
    if words is not None:
        return None if not words.strip() or words.lstrip().startswith(COMMANDS) else words
    return reply_of(item, answer.get("choice"))


def _stands(ctx: Context, item: dict, session: Session, reading: pinative.Reading, answer: dict,
            text: str) -> str | None:
    """Why `text` may not be sent for `answer` by what `reading`, the session's record read now, shows, as `send`'s
    `before` says it; None where it may (the module's steps 2 to 4)."""
    if reading.state == "unknown":
        return "no_record"
    asked = reading.asked
    if reading.standing is not None and native_id(session.id, reading.standing.call_id) == item["id"]:
        return "working"
    if reading.state != "pending" or not isinstance(asked, Suggested) \
            or native_id(session.id, asked.call_id) != item["id"]:
        return _MOVED_CODE if reading.went_on_from(parse_ts(item["since"])) else _GONE_CODE
    if not _shown(ctx, item, session, asked):
        return "changed"
    if answer.get("text") is None:
        place = int(answer["choice"]) - 1 if str(answer.get("choice")).isdigit() else -1
        if not 0 <= place < len(asked.replies) or asked.replies[place] != text:
            return "changed"
    if text == RESUME and asked.asked_at is not None and ctx.clock.now() - asked.asked_at < goalresume.SETTLE_S:
        return "working"  # a command typed just after the turn's end is lost (`goalresume`): not yet
    return None


def followed(lines: list, tool: str, message_id: str) -> str | None:
    """What followed the message `message_id` in a Claude or a Codex session's record, `lines` its lines in order, by
    the record's tool: the text of the user's message, where the first message of the conversation after it is the
    user's; the empty text where it is the agent's; None while nothing follows it, and where the lines do not hold it."""
    return (_followed_codex if tool == "codex" else _followed_claude)(lines, message_id)


def _followed_claude(lines: list, message_id: str) -> str | None:
    """`followed` of a Claude transcript: the first line of the user's after the last of the turn `message_id`."""
    found, after = False, None
    for line in lines:
        entry = pinative._entry_of(line, pinative.LINE_MOST)
        if entry is None or entry.get("isSidechain") is True or entry.get("isMeta") is True:
            continue
        message = entry.get("message")
        if not isinstance(message, dict):
            continue
        if entry.get("type") == "assistant":
            if message.get("id") == message_id:
                found, after = True, None
            elif found and after is None:
                after = ""
        elif entry.get("type") == "user" and found and after is None:
            content = message.get("content")
            after = content if isinstance(content, str) else wardenheld._text(content) if isinstance(content, list) \
                and all(isinstance(one, dict) and one.get("type") == "text" for one in content) else ""
    return after if found else None


def _followed_codex(lines: list, turn_id: str) -> str | None:
    """`followed` of a Codex rollout: the first message of the user's after the turn `turn_id` completed, or, where
    the lines begin after it, the first among them (`codexnative.SAID`)."""
    found, seen = False, False
    for line in lines:
        entry = pinative._entry_of(line, pinative.LINE_MOST)
        payload = entry.get("payload") if entry is not None else None
        if entry is None or entry.get("type") != "event_msg" or not isinstance(payload, dict):
            continue
        if payload.get("type") == "task_complete" and payload.get("turn_id") == turn_id:
            found, seen = True, True
            continue
        item = payload.get("item") if payload.get("type") == "item_completed" else None
        if isinstance(item, dict) and item.get("type") == "UserMessage" and isinstance(item.get("content"), list):
            said = "\n".join(block["text"] for block in item["content"]
                              if isinstance(block, dict) and isinstance(block.get("text"), str))
            return said if found or not seen else None
    return None


async def _delivered(ctx: Context, session: Session, destination: str | None, asked: Suggested, text: str,
                     before: str | None) -> bool:
    """After a send that typed: whether the session's record shows, as the message that followed the asking one, the
    user's with the text `text`, or a Pi session's as one after the user's of the id `before`, within
    `native.CONFIRM_S`, read every `native.CONFIRM_EVERY_S`, `native.CONFIRM_READS_MOST` times at the most and twice at the least. Any other message there is no."""
    loop = asyncio.get_running_loop()
    began = loop.time()
    message_id = asked.call_id[len(REPLY_CALL):]
    for read in range(native.CONFIRM_READS_MOST):
        if read:
            if read > 1 and loop.time() - began >= native.CONFIRM_S:
                break
            await asyncio.sleep(native.CONFIRM_EVERY_S)
        _, lines = await read_now(ctx, session, destination)
        if asked.tool == "pi":
            taken = goalresume.taken(lines, before, text)
        else:
            said = followed(lines, asked.tool, message_id)
            taken = None if said is None else goalresume.delivered(said, text)
        if taken is not None:
            return taken
    return False


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: object,
                      destination: str | None) -> dict:
    """Carry `answer`, John's answer to the poll `item`, into the session `session` (the module's docstring), and
    return the receipt that the answer then has. `terminal` is the native executors' own and is not used: no pane
    is looked at and no key is sent but the message's."""
    item_id = item["id"]
    if not native._unsettled(ctx.db, item_id, answer):
        log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
        return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
    if answer.get("text") is None and stays(item, answer.get("choice")):  # Stay blocked: nothing is sent
        log_event("suggested.stayed", target=item_id, answer=answer["answer_id"])
        goalresume.drop(ctx.db, session.id)
        return native._write(ctx, item_id, answer, _ANSWERED, ctx.clock.now(), done=STAYED)
    text = _message(item, answer)
    if text is None:  # no option of the item's, or words that the composer would run: never typed
        return _stopped(ctx, item_id, answer, "at_terminal", called=False)
    called = []  # filled once `before` has let the send go on, its `calling` record written

    async def before(current: Session) -> str | None:
        """`send`'s `before`, under the session's lock: the code that ends the answer with nothing sent, None where
        the message may go."""
        if not native._unsettled(ctx.db, item_id, answer):
            return _SETTLED
        reading, _ = await read_now(ctx, current, destination)
        refused = _stands(ctx, item, current, reading, answer, text)
        if refused is not None:
            return refused
        if not native._unsettled(ctx.db, item_id, answer):
            return _SETTLED
        if not native._calling(ctx, item_id, answer):
            return "unbegun"
        called.append((reading.asked, goalresume.resumable(ctx, current, reading), reading.event, reading.said_id))
        return None

    sent = await send(ctx, session, text, chat_id=f"chat:{session.id}", op=SEND_OP, item_id=item_id,
                      device_id=answer["device_id"], wanted=lambda db: native._unsettled(db, item_id, answer),
                      before=before)
    if sent["state"] == "refused" or not called:
        if sent["code"] == _SETTLED:
            log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
            return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
        return _stopped(ctx, item_id, answer, sent["code"], called=bool(called))
    asked, goal, since, before_id = called[0]
    if text == RESUME:  # the command alone, known by the goal's own event
        known = await goalresume.resumed(ctx, session, destination, since) \
            or goalresume.holds(ctx.catalog.session(session.id))  # taken, and held until its jobs have ended
    else:
        # the goal resumed once this reply's turn has ended, where it was paused or blocked; kept before the look, so
        # that a gateway stopped meanwhile finds it again
        goalresume.keep(ctx, item_id, session, text, goal, since, ctx.clock.now())
        known = await _delivered(ctx, session, destination, asked, text, before_id)
        if known:
            goalresume.shown(ctx, item_id, session, ctx.clock.now())
    if not known:
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=_UNCERTAIN, cause=None,
                  arrows=0)
        return native._write(ctx, item_id, answer, _UNCERTAIN, ctx.clock.now(), digits=0)
    return native._write(ctx, item_id, answer, _ANSWERED, ctx.clock.now(), digits=0)


def _stopped(ctx: Context, item_id: str, answer: dict, code: str | None, *, called: bool) -> dict:
    """The outcome of an answer that sent nothing, by the code that stopped it, `before`'s or the direct route's: the
    message gone, `changed`; else `not_sent` under that code where the answers' lines know it, and as stopped before
    any key where they do not."""
    outcome = _GONE if code in (_GONE_CODE, _MOVED_CODE) else _NOT_SENT
    why = (None if code == _GONE_CODE else code) if outcome == _GONE else code if code in NATIVE_NOT_SENT else "unbegun"
    log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=outcome, cause=why, arrows=0)
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), why=why, digits=0 if called else None)

