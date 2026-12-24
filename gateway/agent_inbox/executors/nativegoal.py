"""The native executor for a goal draft's dialog (the contracts' C8.23): John's answer to the item of a Pi
session's pending `propose_goal_draft` call, given in pi-goal-x's own dialog by the gateway itself, as a Pi
session's own question is answered in its box and a Claude session's in its dialog (`executors.native`).

**What it types.** Down, Up and Enter, each by tmux's name of it, at the pane that the first look named, and
nothing else, ever, but the auditor's own key, `a`, once before a Confirm where its line says disabled (John's J254,
"that should always be enabled"; CC-260): no Escape, which cancels the draft; no digit and no text. ARROWS_MOST arrows
are the most of one answer.

Under the session's lock, which every executor shares:

1. **The session's own record is read afresh.** The item's call must be pending there still, a goal draft's
   (`readers.pinative.judge`): pending no more ends the answer as `changed`, the item `Answered at the terminal`;
   a record that cannot be read sends nothing.
2. **The terminal is looked at**, and the dialog read as pi-goal-x draws it (`executors.goalbox.read`). It must be
   whole: the header of the record's kind of draft, the three rows under their own labels with the pointer on one
   of them, the line of the default keys, and Pi's foot under it. Anything else gets no key: no dialog there,
   rows that a short pane cut off, a line of keys that a narrow pane cut or that names other keys, other labels,
   another layout or version. And the draft with what the screen says of the auditor must be the question that
   the item shows, word for word, as its shaper shapes it now; but a Confirm, which turns the auditor on in any
   case, goes though the item says off and the dialog on, as after a try that stopped behind it, and though the
   item was made with no line seen and the dialog draws it by now.
3. **The pointer is moved by what is seen.** Before each key the pointed row is the one that the last look
   showed; one arrow is sent toward the row that John chose, the screen is looked at again, and the pointer must
   be seen on ANOTHER row than before, in a dialog that is whole still: so the dialog is known to take keys.
   Where it lands is where the next step starts from, whatever row that is. Where the pointer stands on the
   chosen row already, one arrow away from it is sent first, Down, or Up from the last row, so that it is seen to
   leave and come back. A look that shows anything else stops the answer before the next key. Then, for Confirm, the
   auditor (`_auditor_on`), once the arrows have shown that the dialog takes keys: a letter would stay in an editor.
4. **Before Enter** the record is read again, the same call pending still by its id, and the screen is looked at
   once more: the dialog whole, the same header, the pointer on the chosen row, and for Confirm no auditor's line
   that says disabled. Then Enter.
5. **The record says what came of it** (`readers.pinative.goal_result_of`), read from the call's result by its
   one fixed line: the row's own outcome, `recorded` under the code of what was done (DONE), the item `answered`;
   a Confirm that pi-goal-x then refused, by the fixed head of its result, `refused` as `not_done` with that
   class's line, the item closed `not_done`, since its call has its result and no dialog is left to answer; any
   other result, another row's own line among them, and none in time: `uncertain`, never a success.

A stop after an arrow says that one was sent, and which row the pointer was left on where that is not the row it
stood on, as for a Claude session's dialog. The audit's records and the settling of an answer whose executor was
cut off are `executors.native`'s own.
"""
import asyncio
import dataclasses

from agent_inbox.context import Context
from agent_inbox.executors import goalbox, native, ownsubmit
from agent_inbox.executors.native import (_ANSWERED, _GONE, _NOT_DONE, _NOT_SENT, _UNCERTAIN, Terminal, _Stop,
                                          read_now, unseen)
from agent_inbox.logrule import log_event
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.pinative import GoalAsked
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.shape.goaldraft import shape_goal_draft
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item

ARROWS_MOST = 6  # the arrows of one answer at the most (the coordinator's ruling of 2026-12-04)
# What the record says came of each row, where it is that row's own outcome, and the receipt's code for it
# (`vocab.RECEIPTS`, `recorded`): a Confirm makes a goal, or for a tweak changes one.
DONE = {pinative.GOAL_CREATED: "goal_created", pinative.GOAL_TWEAKED: "goal_changed",
        pinative.GOAL_CONTINUED: "draft_kept", pinative.GOAL_CANCELLED: "draft_discarded"}


def expected(asked: GoalAsked, row: int) -> str:
    """What the record says came of the call where the row `row` was taken and did what it says."""
    if row == goalbox.CONFIRM:
        return pinative.GOAL_TWEAKED if asked.mode == "tweak" else pinative.GOAL_CREATED
    return {goalbox.CONTINUE: pinative.GOAL_CONTINUED, goalbox.CANCEL: pinative.GOAL_CANCELLED}[row]


async def _gate(ctx: Context, item: dict, session: Session, destination: str | None) -> GoalAsked:
    """The item's call as the session's record holds it now, pending and a goal draft's (the module's step 1);
    or the stop: `gone` where the record shows it pending no more, `not_sent` where the record cannot be read."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    if reading.state != "pending" or not isinstance(reading.asked, GoalAsked) \
            or native_id(session.id, reading.asked.call_id) != item["id"]:
        raise _Stop(_GONE)
    return reading.asked


def _whole(screen: list[str] | None, asked: GoalAsked) -> goalbox.Box:
    """The dialog of the draft `asked` that a look's `screen` shows whole; or the stop that says why it shows
    none: a look that failed or a pane in a mode of tmux's own, as `native.unseen` says them; `no_box` for no
    dialog there; `other_box` for one that is not whole, or whose header is not the record's kind of draft."""
    why = unseen(screen)
    if why is not None:
        raise _Stop(_NOT_SENT, why)
    box = goalbox.read(screen[1:])
    if box is None:
        raise _Stop(_NOT_SENT, "no_box")
    if not isinstance(box, goalbox.Box) or box.kind != goalbox.kind_of(asked.mode):
        raise _Stop(_NOT_SENT, "other_box")
    return box


def _read(lines: list[str], asked: GoalAsked) -> str:
    """The reader's verdict of a screen's `lines` for the dialog of the draft `asked`, for the line of a stop
    (`native.looked`, `native.whole_word`; CC-216): the dialog is the call's own where its header is the record's
    kind of draft, as `_whole` has it."""
    return native.whole_word(goalbox.read(lines), lambda box: box.kind == goalbox.kind_of(asked.mode))


def _shown(ctx: Context, item: dict, session: Session, asked: GoalAsked, box: goalbox.Box, row: int) -> bool:
    """Whether the draft `asked`, with what `box` says of the auditor, is the question that `item` shows, with
    the row `row` among its options: its ask, its context and its options' labels are what its shaper makes of
    the draft now, and a tap answers it. For Confirm, which turns the auditor on in any case, the item may also have
    been made with no line of it seen, where the dialog draws one now, or with it off, where it is on now."""
    says = [box.auditor]
    if row == goalbox.CONFIRM and box.auditor is not None:
        says += [None, False]
    ways = [shape_goal_draft(session, dataclasses.replace(asked, auditor=one),
                             positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now()) for one in says]
    fresh = next((one for one in ways if one["context"] == item["context"]), ways[0])
    labels = [(one["key"], one["label"]) for one in item["options"] or ()]
    return (fresh["marks"]["needs_pane"] is None and 1 <= row <= len(goalbox.LABELS)
            and (item["ask"], item["context"]) == (fresh["ask"], fresh["context"])
            and labels == [(one["key"], one["label"]) for one in fresh["options"]])


async def _arrow(terminal: Terminal, asked: GoalAsked, key: str, was: int) -> int:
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
            box = _whole(screen, asked)
        except _Stop:
            whole = False
            continue
        whole, terminal.pointer = True, box.pointer
        terminal.auditor_off |= box.auditor is False
        if box.pointer != was:
            return box.pointer
    raise _Stop(_NOT_SENT, "arrow_stuck" if whole else "arrow_sent")


async def _walk(terminal: Terminal, asked: GoalAsked, wanted: int, stood: int) -> None:
    """Bring the pointer to the row `wanted` from `stood`, the row that the first look showed it on, by the row
    that each look shows (the module's step 3); or stop `not_sent` (`_arrow`)."""
    at = stood
    if at == wanted:  # seen to leave the row and come back: the dialog takes keys
        at = await _arrow(terminal, asked, "Down" if wanted < len(goalbox.LABELS) else "Up", at)
    while at != wanted:
        at = await _arrow(terminal, asked, "Down" if at < wanted else "Up", at)


async def _auditor_on(terminal: Terminal, asked: GoalAsked) -> None:
    """With the pointer on Confirm (the module's step 3): turn the auditor on where the last look's line says
    disabled, its key once, and see the same dialog with the pointer where it was and the line saying enabled,
    within `native.LOOKS_MOST` looks `native.SETTLE_S` apart; or stop `not_sent`, `auditor_off`. So too, with no
    key, where the line said disabled at any look before (`Terminal.auditor_off`) and is not drawn any more. A dialog
    that never drew it goes on."""
    box = _whole(terminal.last, asked)
    if box.auditor is None and terminal.auditor_off:
        raise _Stop(_NOT_SENT, "auditor_off")
    if box.auditor is not False:
        return
    screen = await terminal.type(goalbox.AUDITOR_KEY)
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        try:
            seen = _whole(screen, asked)
        except _Stop:
            continue
        if seen.auditor is True and seen.pointer == box.pointer:
            return
    raise _Stop(_NOT_SENT, "auditor_off")


async def _came(ctx: Context, session: Session, destination: str | None, asked: GoalAsked) -> str | None:
    """After Enter: what the session's record says came of the call (`pinative.goal_result_of`), once it holds
    the call's result; None for none within `native.CONFIRM_S`, read every `native.CONFIRM_EVERY_S`,
    `native.CONFIRM_READS_MOST` times at the most and twice at the least."""
    loop = asyncio.get_running_loop()
    began = loop.time()
    for read in range(native.CONFIRM_READS_MOST):
        if read:
            if read > 1 and loop.time() - began >= native.CONFIRM_S:
                break
            await asyncio.sleep(native.CONFIRM_EVERY_S)
        _, lines = await read_now(ctx, session, destination)
        came = pinative.goal_result_of(lines, asked.call_id, plain=asked.plain)
        if came is not None:
            return came
    return None


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                      destination: str | None) -> dict:
    """Carry `answer`, John's choice of a row of the goal draft's item `item` or Auto-approve's, to the dialog of the Pi
    session `session` (the module's docstring), and return the receipt that the answer then has."""
    item_id = item["id"]
    called, stood, why, done, asked = False, None, None, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            wanted = int(answer["choice"])
            asked = await _gate(ctx, item, session, destination)
            box = _whole(await terminal.look(), asked)
            if not _shown(ctx, item, session, asked, box, wanted):
                raise _Stop(_NOT_SENT, "changed")
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if answer["device_id"] == GATEWAY_DEVICE and not ownsubmit.approving(ctx.db, get_item(ctx.db, item_id)):
                raise _Stop(_NOT_SENT, "unbegun")  # the setting turned off, or the session flagged, while it waited
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, stood, terminal.auditor_off = True, box.pointer, box.auditor is False
            await _walk(terminal, asked, wanted, stood)
            if wanted == goalbox.CONFIRM:
                await _auditor_on(terminal, asked)
            # The screen cannot tell this call's dialog from the same draft proposed again: the record can.
            try:
                await _gate(ctx, item, session, destination)
            except _Stop:  # the record's stop, whatever the screen shows: its line says so (`blind`; CC-191)
                raise _Stop(_NOT_SENT, "arrow_sent", blind=True) from None
            try:
                last = _whole(await terminal.look(), asked)
            except _Stop:
                raise _Stop(_NOT_SENT, "arrow_sent") from None
            terminal.pointer = last.pointer
            if wanted == goalbox.CONFIRM and last.auditor is False:  # turned off at the terminal meanwhile
                raise _Stop(_NOT_SENT, "dialog_moved")
            if last.pointer != wanted:
                raise _Stop(_NOT_SENT, "arrow_stuck")
            await terminal.enter()
            came = await _came(ctx, session, destination, asked)
            if came == expected(asked, wanted):
                outcome, done = _ANSWERED, DONE[came]
            elif came in pinative.GOAL_NOT_DONE.values():
                outcome, why = _NOT_DONE, came
            else:
                outcome = _UNCERTAIN
    except _Stop as stop:
        why, pointer = stop.why, None
        # An arrow left the pointer on another row than the one it stood on: a bare Enter at the terminal would
        # take that row, so the answer names it.
        if terminal.arrows and stop.outcome == _NOT_SENT and terminal.pointer not in (None, stood):
            why, pointer = "arrow_moved", terminal.pointer
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  arrows=terminal.arrows, toggles=terminal.typed, blind=stop.blind,
                  **native.looked(terminal, None if asked is None else lambda lines: _read(lines, asked)))
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if called else None, arrows=terminal.arrows,
                             more={"toggles": terminal.typed})
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), why=why, digits=terminal.digits,
                         arrows=terminal.arrows, done=done, more={"toggles": terminal.typed})
