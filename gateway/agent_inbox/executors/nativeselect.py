"""The native executor for a select dialog that a script's call opened (CC-231; `readers.selectscreen`): John's
answer to its item, or Auto-approve's Confirm of a goal draft's proposal (John's J254 of 2026-12-21), given in the
dialog by the gateway itself, as a goal draft's own dialog is answered (`executors.nativegoal`).

**What it types.** Down, Up and Enter, each by tmux's name of it, at the pane that the first look named; and, only
where the dialog toggles pi-goal-x's completion auditor and its line says disabled, the auditor's own key,
`selectbox.AUDITOR_KEY`, once, as tmux sends that one character literally (`native.Terminal.type`). Nothing else,
ever: no Escape, which cancels; no digit; no text. ARROWS_MOST arrows are the most of one answer.

Under the session's lock, which every executor shares:

1. **The session's own record is read afresh.** The item's call must wait there with no result, and wait alone, as
   the reader saw it: not waiting, the answer ends as `changed`, the item `Answered at the terminal`; waiting
   beside another, or a record that cannot be read, nothing is sent.
2. **The terminal is looked at**, and the dialog read whole (`executors.selectbox.read`). It must be the item's
   dialog, by the question's id that it makes under that call (`selectscreen.select_call`), and the question that
   the item shows, word for word, as its shaper shapes it now, with an option under the key chosen. Anything else
   gets no key: no dialog (`no_box`), another dialog or one not whole (`other_box`), another question
   (`changed`).
3. **It must stand the same twice before the first key** (as `executors.nativechecks.stands`; C8.16): STANDS_S
   after that look a second look must show the same dialog, every word, the pointer and the auditor where they
   were, and the record, read after it, the call waiting still. And just before the first key, after that read
   (an ssh command for another host's session) and the store's two writes, one look more must show it so again
   (`_ready`): a key, the auditor's least of all, is never sent on a look older than those. Else nothing is
   sent: the look's own reason for a dialog that is gone or another, `dialog_moved` for one that changed
   meanwhile, someone being at the terminal.
4. **The auditor is on before any row is moved to** (J254: "that should always be enabled"): where the dialog has
   the auditor's line and it says disabled, its key is sent once, and the screen must show, within
   `native.LOOKS_MOST` looks, the same dialog, the pointer where it was, and the line saying enabled. Else nothing
   more is sent: `auditor_off`, which is not tried again by itself.
5. **The pointer is moved by what is seen** (`executors.nativegoal`, step 3): one arrow toward the chosen row, a
   look, and the pointer must be seen on another row, in the same dialog whole; where it lands is where the next
   step starts. Where it stands on the chosen row already, one arrow away is sent first, Down, or Up from the last
   row, so that the dialog is seen to take keys. A look that shows anything else stops the answer before the next
   key (`arrow_sent`, `arrow_stuck`, or `arrow_moved` with the row that the pointer was left on).
6. **Before Enter** the record is read again, the call waiting still, and the screen looked at once more: the same
   dialog, the pointer on the chosen row, the auditor on where the dialog has one (an auditor turned off at the
   terminal meanwhile is `dialog_moved`). Then Enter.
7. **What came of it.** The screen is looked at, and no key is sent whatever it shows: this dialog gone at two
   looks in a row, a pane with no dialog of the frame or another dialog in it, or else a result of the call in the
   record, says that Enter was taken: `sent`, `dialog_closed`. The call's result is the script's, and says nothing
   of the row taken. A dialog that is there still with no result, and a look that could not be had, are
   `uncertain`, never a success: so is the same dialog asked again at once, which no look can tell from this one
   standing. The reader is told of the Enter, and the store keeps it (`selectscreen.answered`), so that the
   dialog asked again is another question, with an item of its own, after a restart too.

The audit's records and the settling of an answer whose executor was cut off are `executors.native`'s own; the
outcome's record counts the arrows, and the auditor's key as `toggles`.
"""
import asyncio

from agent_inbox.context import Context
from agent_inbox.executors import native, nativechecks, ownsubmit, selectbox
from agent_inbox.executors.native import _ANSWERED, _GONE, _NOT_SENT, _UNCERTAIN, Terminal, _Stop, read_now, unseen
from agent_inbox.logrule import log_event
from agent_inbox.readers import pinative, selectscreen
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.selectscreen import SelectAsked
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.selectdialog import shape_select_dialog
from agent_inbox.store import get_item

ARROWS_MOST = selectbox.ROWS_MOST - 1  # the arrows of one answer at the most: from the first row to the last
DONE = "dialog_closed"  # the receipt's code of an answer whose dialog was seen gone (`vocab.RECEIPTS`, `sent`)
STANDS_S = nativechecks.STANDS_S  # between the two looks before the first key (the module's step 3)
RESULT_READS = 3  # the reads of the record for the call's result after Enter, `native.CONFIRM_EVERY_S` apart
# The item's waiting call as the record shows it: its id, its tool, when its message was written, and the sequence
# under which the item's question was asked (`readers.selectscreen`, "The sequence")
Call = tuple[str, str, float | None, int]


def _named(item: dict, call_id: object) -> bool:
    """Whether the waiting call `call_id` is the one that the item's question names after its head, whole or as
    far as the item keeps it (`shape.piask.CALL_ID_MOST`)."""
    named = selectscreen.call_of(item["native"].get("tool_use_id"))
    return named is not None and isinstance(call_id, str) and call_id.startswith(named)


async def _gate(ctx: Context, item: dict, session: Session, destination: str | None) -> Call:
    """The item's call as the session's record shows it now, its id, its tool and when its message was written,
    with the item's own sequence: waiting, and alone (the module's step 1); or the stop: `gone` where it waits no
    more, `not_sent` where it waits beside another call or the record cannot be read."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    waiting = reading.waiting if reading.state == "none" else ()
    if not any(_named(item, call_id) for call_id, _, _ in waiting):
        raise _Stop(_GONE)
    call = selectscreen.waiting_call(reading)
    if call is None:
        raise _Stop(_NOT_SENT, "changed")
    return call[0], call[1], reading.waiting_at, selectscreen.seq_of(item["native"]["tool_use_id"]) or 1


def _whole(screen: list[str] | None, session: Session, item: dict,
           call: Call) -> tuple[selectbox.Box, SelectAsked]:
    """The item's dialog that a look's `screen` shows whole, under the waiting call `call`, and the question that
    it asks there; or the stop that says why it shows none: a look that failed or a pane in a mode of tmux's own,
    as `native.unseen` says them; `no_box` for no dialog of the frame; `other_box` for one that is not whole, or
    whose question is not the item's."""
    why = unseen(screen)
    if why is not None:
        raise _Stop(_NOT_SENT, why)
    box = selectbox.read(screen[1:])
    if box is None:
        raise _Stop(_NOT_SENT, "no_box")
    if not isinstance(box, selectbox.Box):
        raise _Stop(_NOT_SENT, "other_box")
    asked = selectscreen.asked_on(call[0], call[1], call[2], box, call[3])
    if native_id(session.id, asked.call_id) != item["id"]:
        raise _Stop(_NOT_SENT, "other_box")
    return box, asked


def _read(lines: list[str], session: Session, item: dict, call: Call) -> str:
    """The reader's verdict of a screen's `lines` for the item's dialog, for the line of a stop (`native.looked`,
    `native.whole_word`; CC-216): the dialog is the item's own where its question is the item's, as `_whole` has
    it."""
    return native.whole_word(selectbox.read(lines), lambda box: native_id(
        session.id, selectscreen.select_call(call[0], box, call[3])) == item["id"])


def _shown(ctx: Context, item: dict, session: Session, asked: SelectAsked, row: int) -> bool:
    """Whether `asked` is the question that `item` shows, with an option under the key `row`: its ask, its context
    and its options' keys, labels and descriptions are what its shaper makes of it now, and a tap answers it."""
    fresh = shape_select_dialog(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())

    def options(of: dict) -> list[tuple]:
        return [(one["key"], one["label"], one["description"]) for one in of["options"] or ()]
    return (fresh["marks"]["needs_pane"] is None and 1 <= row <= len(asked.options)
            and (item["ask"], item["context"]) == (fresh["ask"], fresh["context"]) and options(item) == options(fresh))


async def _stands(ctx: Context, session: Session, destination: str | None, terminal: Terminal, item: dict,
                  call: Call, first: selectbox.Box) -> None:
    """Before the first key (the module's step 3): STANDS_S after the look that showed `first`, a second look must
    show the same dialog, every word, its pointer and its auditor where they were, and the record, read after
    that look, the call waiting still. Or stop, with nothing sent: the look's own reason, `dialog_moved`, or the
    record's."""
    await asyncio.sleep(STANDS_S)
    box, _ = _whole(await terminal.look(), session, item, call)
    if box != first:
        raise _Stop(_NOT_SENT, "dialog_moved")
    if (await _gate(ctx, item, session, destination))[0] != call[0]:
        raise _Stop(_GONE)


async def _ready(terminal: Terminal, session: Session, item: dict, call: Call, first: selectbox.Box) -> None:
    """Just before the first key, the auditor's or an arrow (the module's step 3): one look more, which must show
    the dialog as the first look showed it, every word, its pointer and its auditor. The record's read and the
    store's two writes since the second look may have taken a while, an ssh command among them. Or stop, with
    nothing sent: the look's own reason, or `dialog_moved`."""
    box, _ = _whole(await terminal.look(), session, item, call)
    if box != first:
        raise _Stop(_NOT_SENT, "dialog_moved")


async def _auditor_on(terminal: Terminal, session: Session, item: dict, call: Call,
                      first: selectbox.Box) -> None:
    """Turn the auditor on where the dialog has its line and it says disabled (the module's step 4): its key once,
    and the same dialog seen with the pointer where it was and the line saying enabled, within `native.LOOKS_MOST`
    looks `native.SETTLE_S` apart. Or stop `not_sent`, `auditor_off`, with no other key sent."""
    if first.auditor is not False:
        return
    screen = await terminal.type(selectbox.AUDITOR_KEY)
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        try:
            box, _ = _whole(screen, session, item, call)
        except _Stop:
            continue
        if box.auditor is True and box.pointer == first.pointer:
            return
    raise _Stop(_NOT_SENT, "auditor_off")


async def _arrow(terminal: Terminal, session: Session, item: dict, call: Call, key: str,
                 was: int) -> int:
    """Send the arrow `key`, and return the row that the pointer is then seen on, in the dialog whole still: it
    must be seen on another row than `was`, within `native.LOOKS_MOST` looks `native.SETTLE_S` apart. Or stop
    `not_sent`: `arrow_stuck` where the dialog is whole and its pointer has not moved, and before the key where
    ARROWS_MOST were sent already; `arrow_sent` where the last look showed anything else, so that where the arrow
    went is not known."""
    if terminal.arrows >= ARROWS_MOST:
        raise _Stop(_NOT_SENT, "arrow_stuck")
    screen = await terminal.arrow(key)
    whole = False
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        try:
            box, _ = _whole(screen, session, item, call)
        except _Stop:
            whole = False
            continue
        whole, terminal.pointer = True, box.pointer
        if box.pointer != was:
            return box.pointer
    raise _Stop(_NOT_SENT, "arrow_stuck" if whole else "arrow_sent")


async def _walk(terminal: Terminal, session: Session, item: dict, call: Call, rows: int,
                wanted: int, stood: int) -> None:
    """Bring the pointer to the row `wanted` from `stood`, the row that the looks before the first key showed it
    on, by the row that each look shows (the module's step 5); or stop `not_sent` (`_arrow`). The pointer never
    goes round: Up on the first row and Down on the last leave it there."""
    at = stood
    if at == wanted:  # seen to leave the row and come back: the dialog takes keys
        at = await _arrow(terminal, session, item, call, "Down" if wanted < rows else "Up", at)
    while at != wanted:
        at = await _arrow(terminal, session, item, call, "Down" if at < wanted else "Up", at)


async def _closed(terminal: Terminal, session: Session, item: dict, call: Call) -> bool:
    """After Enter: whether the screen is seen without the item's dialog at two looks in a row, within
    `native.LOOKS_MOST` looks `native.SETTLE_S` apart (the module's step 7): a pane that shows no dialog of the
    frame, or one that shows another dialog whole. One look can fall between two drawings of the screen, so one
    proves nothing; nor does a look that could not be had, or a part of a dialog. No key is sent."""
    gone = 0
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
        screen = await terminal.look()
        box = None if unseen(screen) is not None else selectbox.read(screen[1:])
        other = isinstance(box, selectbox.Box) and native_id(
            session.id, selectscreen.select_call(call[0], box, call[3])) != item["id"]
        gone = gone + 1 if unseen(screen) is None and (box is None or other) else 0
        if gone == 2:
            return True
    return False


async def _came(ctx: Context, session: Session, destination: str | None, call_id: str) -> bool:
    """After Enter: whether the session's record holds a result of the call, within RESULT_READS reads
    `native.CONFIRM_EVERY_S` apart."""
    for read in range(RESULT_READS):
        if read:
            await asyncio.sleep(native.CONFIRM_EVERY_S)
        _, lines = await read_now(ctx, session, destination)
        if pinative._result_message(lines, call_id) is not None:
            return True
    return False


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                      destination: str | None) -> dict:
    """Carry `answer`, John's choice of a row of the item `item`, or Auto-approve's, to the select dialog of the
    Pi session `session` (the module's docstring), and return the receipt that the answer then has."""
    item_id = item["id"]
    called, stood, why, done, call = False, None, None, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            wanted = int(answer["choice"])
            call = await _gate(ctx, item, session, destination)
            first, asked = _whole(await terminal.look(), session, item, call)
            if not _shown(ctx, item, session, asked, wanted):
                raise _Stop(_NOT_SENT, "changed")
            await _stands(ctx, session, destination, terminal, item, call, first)
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if answer["device_id"] == GATEWAY_DEVICE and not ownsubmit.approving(ctx.db, get_item(ctx.db, item_id)):
                raise _Stop(_NOT_SENT, "unbegun")  # the setting turned off, or the session flagged, while it waited
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, stood = True, first.pointer
            await _ready(terminal, session, item, call, first)
            await _auditor_on(terminal, session, item, call, first)
            await _walk(terminal, session, item, call, first.rows, wanted, stood)
            # The screen cannot tell this call's dialog from the same dialog under it again: the record can.
            try:
                await _gate(ctx, item, session, destination)
            except _Stop:  # the record's stop, whatever the screen shows: its line says so (`blind`; CC-191)
                raise _Stop(_NOT_SENT, "arrow_sent", blind=True) from None
            try:
                last, _ = _whole(await terminal.look(), session, item, call)
            except _Stop:
                raise _Stop(_NOT_SENT, "arrow_sent") from None
            terminal.pointer = last.pointer
            if last.auditor is False:  # turned off at the terminal meanwhile: no row is taken so (J254)
                raise _Stop(_NOT_SENT, "dialog_moved")
            if last.pointer != wanted:
                raise _Stop(_NOT_SENT, "arrow_stuck")
            await terminal.enter()
            # This question's sequence is over: the same dialog asked again under the call is another question
            selectscreen.answered(ctx.pinative, session.id, asked.call_id)
            closed = await _closed(terminal, session, item, call)
            outcome, done = (_ANSWERED, DONE) if closed or await _came(ctx, session, destination, call[0]) \
                else (_UNCERTAIN, None)
    except _Stop as stop:
        why, pointer = stop.why, None
        # An arrow left the pointer on another row than the one it stood on: a bare Enter at the terminal would
        # take that row, so the answer names it.
        if terminal.arrows and stop.outcome == _NOT_SENT and terminal.pointer not in (None, stood):
            why, pointer = "arrow_moved", terminal.pointer
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  arrows=terminal.arrows, toggles=terminal.typed, blind=stop.blind,
                  **native.looked(terminal, None if call is None else lambda lines: _read(lines, session, item, call)))
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if called else None, arrows=terminal.arrows,
                             more={"toggles": terminal.typed})
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=terminal.digits,
                         arrows=terminal.arrows, done=done, more={"toggles": terminal.typed})
