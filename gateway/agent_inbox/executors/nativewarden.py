"""The native executor for pi-warden's approval dialog (John's word of 2026-12-04): John's answer to the item of
a held call that pi-warden asks about in its confirm mode, given in pi-warden's own dialog by the gateway itself,
as a goal draft's dialog is answered (`executors.nativegoal`).

**What it types.** Down, Up and Enter, each by tmux's name of it, at the pane that the first look named, and
nothing else, ever: no Escape and no Ctrl-C, which the dialog takes for No; no letter and no digit, which it
ignores; no text. One arrow is the most of one answer (ARROWS_MOST), and no key at all follows Enter.

Under the session's lock, which every executor shares:

1. **The session's own record is read afresh.** The item's call must stand there still as the dialog needs it:
   a call of the newest assistant's message, with no result (`readers.wardenheld.Turn.waiting`). A record that
   shows it so no more ends the answer as `changed`, the item `Answered at the terminal`; a record that cannot
   be read sends nothing.
2. **The terminal is looked at**, and the dialog read as pi-warden draws it (`executors.wardenbox.read`). It must
   be whole: both rules, pi-warden's title with nothing after it, the two rows with the pointer on one, the
   default keys' line, the fixed line of the judgments, Pi's foot under it. And its body must be the item's
   call and no other waiting call's (`wardenbox.asked_by`): two held calls of one message are two dialogs, and
   only the body says which one stands. Anything else gets no key. And the call with what the dialog says must
   be the question that the item shows, word for word, as its shaper shapes it now.
3. **The pointer.** For Yes it must be on Yes; for No, on No. Where it is not, ONE arrow is sent toward the row,
   Up for Yes and Down for No, the screen is looked at again, and the pointer must be seen there, in the same
   dialog whole. The dialog opens with the pointer on Yes, so a Yes takes no arrow and a No takes Down.
4. **Before Enter** the record is read again, the same call with no result still, and the screen is looked at
   once more: the dialog whole, the same body, the pointer on the chosen row. Then Enter.
5. **What came of it.** The screen is looked at, and no key is sent whatever it shows: this call's dialog gone
   at two looks in a row, a pane with no dialog or with ANOTHER call's dialog in it, says that Enter was taken.
   The other call's dialog is another question, with an item of its own, and gets no key from this answer under
   any condition. Then the record is read for the call's result. A No is `recorded` where the record holds
   pi-warden's own result of it, which begins with DECLINED's words. A Yes is `recorded` where the record holds
   the call's own result, the tool having run; a result of pi-warden's own after a Yes is `uncertain`. With no
   result yet, as while a command still runs, or while a second dialog of the same message stands, which keeps
   every result of the message back, the dialog seen gone is the answer `sent`, `Sent: the dialog closed`
   (`dialog_closed`; the coordinator's ruling of 2026-12-04: a line of its own, not the limit menu's). A
   dialog that is there still, and a look that could not be had, with no result: `uncertain`, never a success.

A stop after the arrow says that one was sent, and which row the pointer was left on where that is not the row
it stood on. The audit's records and the settling of an answer whose executor was cut off are
`executors.native`'s own.
"""
import asyncio

from agent_inbox.context import Context
from agent_inbox.executors import native, wardenbox
from agent_inbox.executors.native import _ANSWERED, _GONE, _NOT_SENT, _UNCERTAIN, Terminal, _Stop, read_now, unseen
from agent_inbox.executors.wardenbox import NO, YES, Box
from agent_inbox.logrule import log_event
from agent_inbox.readers import pinative, wardenscreen
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.wardenheld import CONFIRM_CALL, WardenAsked
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardendialog import shape_warden_dialog

ARROWS_MOST = 1  # the arrows of one answer at the most: the dialog has two rows
TOWARD = {YES: "Up", NO: "Down"}  # the arrow that takes the pointer to a row from the other
DONE = "dialog_closed"  # the receipt's code of an answer whose dialog was seen gone, its result not yet in the record
DECLINED = "pi-warden: the user declined this {tool} call"  # what pi-warden's result of a No begins with
OWN_HEADS = ("pi-warden: ", "pi-warden held ", "pi-warden blocked ")  # and what any result of its own begins with
RESULT_READS = 3  # the reads of the record for the call's result after Enter, `native.CONFIRM_EVERY_S` apart


async def _gate(ctx: Context, item: dict, session: Session, destination: str | None) -> tuple[pinative.Reading, str]:
    """The session's record as it reads now, and the id of the item's call, which it shows with no result (the
    module's step 1); or the stop: `gone` where the record shows the call so no more, `not_sent` where the
    record cannot be read."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    waiting = reading.waiting if reading.state == "none" else ()
    mine = [call_id for call_id, _, _ in waiting if native_id(session.id, CONFIRM_CALL + call_id) == item["id"]]
    if len(mine) != 1:
        raise _Stop(_GONE)
    return reading, mine[0]


def _whole(screen: list[str] | None, reading: pinative.Reading, call_id: str) -> Box:
    """The dialog of the call `call_id` that a look's `screen` shows whole; or the stop that says why it shows
    none: a look that failed or a pane in a mode of tmux's own, as `native.unseen` says them; `no_box` for no
    dialog there; `other_box` for one that is not whole, another title's, or one whose body is not this call's
    and no other waiting call's of `reading`."""
    why = unseen(screen)
    if why is not None:
        raise _Stop(_NOT_SENT, why)
    box = wardenbox.read(screen[1:])
    if box is None:
        raise _Stop(_NOT_SENT, "no_box")
    if not isinstance(box, Box) or wardenbox.asked_by(box, reading.waiting) != call_id:
        raise _Stop(_NOT_SENT, "other_box")
    return box


def _read(lines: list[str], reading: pinative.Reading, call_id: str) -> str:
    """The reader's verdict of a screen's `lines` for the dialog of the call `call_id`, for the line of a stop
    (`native.looked`, `native.whole_word`; CC-216): the dialog is the call's own where its body is this call's
    among those that wait in `reading`, as `_whole` has it."""
    return native.whole_word(wardenbox.read(lines),
                             lambda box: wardenbox.asked_by(box, reading.waiting) == call_id)


def _shown(ctx: Context, item: dict, session: Session, asked: WardenAsked | None, row: int) -> bool:
    """Whether the call `asked`, with what its dialog says, is the question that `item` shows, with the row
    `row` one of its two: its ask, its command, its context and its options' labels are what its shaper makes
    of it now, and a tap answers it."""
    if asked is None or row not in (YES, NO):
        return False
    fresh = shape_warden_dialog(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())
    labels = [(one["key"], one["label"]) for one in item["options"] or ()]
    return (fresh["marks"]["needs_pane"] is None
            and (item["ask"], item["command"], item["context"]) == (fresh["ask"], fresh["command"], fresh["context"])
            and labels == [(one["key"], one["label"]) for one in fresh["options"]])


async def _arrow(terminal: Terminal, reading: pinative.Reading, call_id: str, wanted: int) -> None:
    """Send the one arrow toward the row `wanted`, and see the pointer on it, in this call's dialog whole
    still, within `native.LOOKS_MOST` looks `native.SETTLE_S` apart: a pane may draw the pointer a look late.
    Or stop `not_sent`: `arrow_stuck` where the dialog is whole and its pointer is not there, and before the key
    where an arrow was sent already; `arrow_sent` where the last look showed anything else, so that where the
    arrow went is not known."""
    if terminal.arrows >= ARROWS_MOST:
        raise _Stop(_NOT_SENT, "arrow_stuck")
    screen = await terminal.arrow(TOWARD[wanted])
    whole = False
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        try:
            box = _whole(screen, reading, call_id)
        except _Stop:
            whole = False
            continue
        whole, terminal.pointer = True, box.pointer
        if box.pointer == wanted:
            return
    raise _Stop(_NOT_SENT, "arrow_stuck" if whole else "arrow_sent")


async def _closed(terminal: Terminal, reading: pinative.Reading, call_id: str) -> bool:
    """After Enter: whether the screen is seen without this call's dialog at two looks in a row, within
    `native.LOOKS_MOST` looks `native.SETTLE_S` apart (the module's step 5): a pane that shows no dialog at all,
    or one that shows another waiting call's dialog whole. One look can fall between two drawings of the screen,
    so one proves nothing; nor does a look that could not be had, a part of a dialog, or a dialog that could
    still be this call's. No key is sent."""
    gone = 0
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
        screen = await terminal.look()
        box = None if unseen(screen) is not None else wardenbox.read(screen[1:])
        other = isinstance(box, Box) and wardenbox.asked_by(box, reading.waiting) not in (None, call_id)
        gone = gone + 1 if unseen(screen) is None and (box is None or other) else 0
        if gone == 2:
            return True
    return False


def _result_text(lines: list, call_id: str) -> str | None:
    """The text of the newest result of the call `call_id` among the record's `lines`; None where they hold
    none."""
    message = pinative._result_message(lines, call_id)
    if message is None:
        return None
    content = message.get("content")
    return content if isinstance(content, str) else "".join(
        block["text"] for block in content if isinstance(block, dict) and isinstance(block.get("text"), str)
    ) if isinstance(content, list) else ""


async def _came(ctx: Context, session: Session, destination: str | None, call_id: str) -> str | None:
    """After Enter: the text of the call's result, once the session's record holds one; None for none within
    RESULT_READS reads `native.CONFIRM_EVERY_S` apart."""
    for read in range(RESULT_READS):
        if read:
            await asyncio.sleep(native.CONFIRM_EVERY_S)
        _, lines = await read_now(ctx, session, destination)
        text = _result_text(lines, call_id)
        if text is not None:
            return text
    return None


def outcome_of(wanted: int, tool: str, result: str | None, closed: bool) -> tuple[str, str | None]:
    """What an answer that sent Enter on the row `wanted` came to (the module's step 5), as the outcome and the
    receipt's code: by the call's `result` in the record, None for none yet, and whether this call's dialog was
    seen gone, `closed`."""
    if result is not None:
        declined = result.startswith(DECLINED.format(tool=tool))
        if wanted == NO:
            return (_ANSWERED, None) if declined else (_UNCERTAIN, None)
        return (_UNCERTAIN, None) if result.startswith(OWN_HEADS) else (_ANSWERED, None)
    return (_ANSWERED, DONE) if closed else (_UNCERTAIN, None)


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                      destination: str | None) -> dict:
    """Carry `answer`, John's choice of a row of the dialog's item `item`, to the dialog of the Pi session
    `session` (the module's docstring), and return the receipt that the answer then has."""
    item_id = item["id"]
    called, stood, why, done, reading, call_id = False, None, None, None, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            wanted = int(answer["choice"])
            reading, call_id = await _gate(ctx, item, session, destination)
            box = _whole(await terminal.look(), reading, call_id)
            asked = wardenscreen.asked_of(reading, call_id, box.said)
            if not _shown(ctx, item, session, asked, wanted):
                raise _Stop(_NOT_SENT, "changed")
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, stood = True, box.pointer
            if box.pointer != wanted:
                await _arrow(terminal, reading, call_id, wanted)
            # The screen cannot tell this call's dialog from one of the same call made again: the record can.
            blind = True  # until the record, read again, shows the call: a stop there is the record's (CC-191)
            try:
                reading, again = await _gate(ctx, item, session, destination)
                blind = False
                last = _whole(await terminal.look(), reading, again)
            except _Stop as stop:
                if not terminal.arrows:  # nothing was sent: the stop is what it would have been at the first look
                    stop.blind = blind
                    raise
                raise _Stop(_NOT_SENT, "arrow_sent", blind=blind) from None
            terminal.pointer = last.pointer
            if again != call_id or last.said != box.said:
                raise _Stop(_NOT_SENT, "arrow_sent" if terminal.arrows else "changed")
            if last.pointer != wanted:
                raise _Stop(_NOT_SENT, "arrow_stuck" if terminal.arrows else "changed")
            await terminal.enter()
            closed = await _closed(terminal, reading, call_id)
            outcome, done = outcome_of(wanted, box.tool, await _came(ctx, session, destination, call_id), closed)
    except _Stop as stop:
        why, pointer = stop.why, None
        # An arrow left the pointer on another row than the one it stood on: a bare Enter at the terminal would
        # take that row, so the answer names it.
        if terminal.arrows and stop.outcome == _NOT_SENT and terminal.pointer not in (None, stood):
            why, pointer = "arrow_moved", terminal.pointer
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  arrows=terminal.arrows, blind=stop.blind,
                  **native.looked(terminal, None if reading is None else
                                  lambda lines: _read(lines, reading, call_id)))
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if called else None, arrows=terminal.arrows)
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), why=why, digits=terminal.digits,
                         arrows=terminal.arrows, done=done)
