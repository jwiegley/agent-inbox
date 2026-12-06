"""The native executor for a Codex session's question (the contracts' C8.27): John's answer to the item of a
`request_user_input` call, given in the call's own dialog by the gateway itself, as a Claude session's dialog is
answered (`executors.native`, C8.16).

**What it types.** Down, Up and Enter (KEYS), each by tmux's name of it, at the pane that the first look named, and
nothing else, ever. No digit: in this dialog a digit takes its row and submits it at once, with no look between
(seen on Codex CLI 0.172.0). No Escape, which interrupts the session's turn; no Tab, which opens the dialog's
notes; no letter and no text. No key at all follows Enter.

Under the session's lock, which every executor shares:

1. **The session's own record is read afresh** (`readers.codexnative.CodexRecords.record_now`): the item's call
   must be pending there still, by its id. A record that shows it so no more ends the answer as `changed`, the
   item `Answered at the terminal`; a record that cannot be read sends nothing.
2. **The terminal is looked at**, and the dialog read as Codex draws it (`executors.codexbox.read`). It must be
   whole, and its question and its rows the call's own, the record's (`codexbox.says`): anything else gets no
   key. And the call must be the question that the item shows, word for word, as its shaper shapes it now.
3. **The pointer** is moved by Down and Up alone, one key at a time, by the row that each look shows it on:
   one arrow toward the chosen row, a look, and the pointer must be seen on the row that the arrow was sent
   for, in the same dialog whole. Where it stands on the chosen row already it is first moved one row away and
   back, to a neighbour that is an option of the call's: that is what proves that the dialog takes keys.
   **No arrow puts the pointer on the client's own row**, the last, `None of the above`: the real pointer goes
   round both ways, so every arrow is one between two options of the call's, and a pointer that was left on
   that last row is brought off it by Up, onto the last option.
4. **Before Enter** the record is read again, the same call pending by its id, of the same process and file,
   and the screen is looked at once more: the dialog whole, that call's own, the pointer on the chosen row.
   Then Enter.
5. **The record says what came of it.** The call's output, as the dialog's own result has it, must name this
   question, by its id, answered with the chosen option's label and no other: `recorded`. Any other output, an
   interrupted question's among them, and none within `native.CONFIRM_S`: `uncertain`, never a success.

A stop after an arrow says that one was sent, and which row the pointer was left on where that is not the row
it stood on. The audit's records and the settling of an answer whose executor was cut off are
`executors.native`'s own.
"""
import asyncio

from agent_inbox.context import Context
from agent_inbox.executors import codexbox, native
from agent_inbox.executors.codexbox import Box
from agent_inbox.executors.native import _ANSWERED, _GONE, _NOT_SENT, _UNCERTAIN, Terminal, _Stop, read_now, unseen
from agent_inbox.logrule import log_event
from agent_inbox.readers import codexnative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.codexnative import ASK_CALL, CodexAsked
from agent_inbox.shape.codexask import shape_codex_ask
from agent_inbox.shape.piask import native_id

KEYS = ("Down", "Up", "Enter")  # every key that this executor sends


async def _gate(ctx: Context, item: dict, session: Session, destination: str | None) -> CodexAsked:
    """The item's call as the session's record now shows it, pending (the module's step 1); or the stop: `gone`
    where the record shows it so no more, `not_sent` where the record cannot be read."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    asked = reading.asked if reading.state == "pending" else None
    if not isinstance(asked, CodexAsked) or native_id(session.id, asked.call_id) != item["id"]:
        raise _Stop(_GONE)
    return asked


def _whole(screen: list[str] | None, asked: CodexAsked) -> Box:
    """The dialog of the call `asked` that a look's `screen` shows whole; or the stop that says why it shows
    none: a look that failed or a pane in a mode of tmux's own, as `native.unseen` says them; `no_box` for no
    dialog there; `other_box` for one that is not whole, or whose words are not this call's."""
    why = unseen(screen)
    if why is not None:
        raise _Stop(_NOT_SENT, why)
    box = codexbox.read(screen[1:])
    if box is None:
        raise _Stop(_NOT_SENT, "no_box")
    if not isinstance(box, Box) or len(asked.questions) != 1 or not codexbox.says(box, asked.questions[0]):
        raise _Stop(_NOT_SENT, "other_box")
    return box


def _shown(ctx: Context, item: dict, session: Session, asked: CodexAsked, row: int) -> bool:
    """Whether the call `asked` is the question that `item` shows, with the row `row` one of its options: its
    ask, its context and its options are what its shaper makes of the call now, and a tap answers it."""
    fresh = shape_codex_ask(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())

    def rows(of: dict) -> list[tuple]:
        return [(one["key"], one["label"], one["description"]) for one in of["options"] or ()]
    return (fresh["marks"]["needs_pane"] is None and 1 <= row <= len(asked.questions[0].options)
            and (item["ask"], item["context"]) == (fresh["ask"], fresh["context"]) and rows(item) == rows(fresh))


def way_of(stands: int, wanted: int, options: int) -> list[tuple[str, int]]:
    """The arrows that bring the pointer from the row `stands` to the row `wanted`, one of `options` options of
    the call's, each with the row that it must be seen on next (the module's step 3). None of those rows is the
    client's own, the row after the last option: from there the first arrow is Up, onto the last option; and a
    pointer that stands on the chosen row goes one row away and back, down to the next option, or up from the
    last."""
    if stands == wanted:
        away = wanted + 1 if wanted < options else wanted - 1
        return [("Down", away), ("Up", wanted)] if away > wanted else [("Up", away), ("Down", wanted)]
    steps: list[tuple[str, int]] = []
    while stands != wanted:  # from the client's own row too, which is under every option: Up, onto the last
        key, stands = ("Down", stands + 1) if wanted > stands else ("Up", stands - 1)
        steps.append((key, stands))
    return steps


async def _arrow(terminal: Terminal, asked: CodexAsked, key: str, to: int) -> None:
    """Send the arrow `key`, and see the pointer on the row `to`, in this call's dialog whole still, within
    `native.LOOKS_MOST` looks `native.SETTLE_S` apart: a pane may draw the pointer a look late. Or stop
    `not_sent`: `arrow_stuck` where the dialog is whole and its pointer is not there; `arrow_sent` where the
    last look showed anything else, so that where the arrow went is not known."""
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
        if box.pointer == to:
            return
    raise _Stop(_NOT_SENT, "arrow_stuck" if whole else "arrow_sent")


async def _came(ctx: Context, session: Session, destination: str | None, call_id: str) -> str | None:
    """After Enter: the output of the call, once the session's record holds one; None for none within
    `native.CONFIRM_READS_MOST` reads `native.CONFIRM_EVERY_S` apart."""
    for read in range(native.CONFIRM_READS_MOST):
        if read:
            await asyncio.sleep(native.CONFIRM_EVERY_S)
        _, lines = await read_now(ctx, session, destination)
        output = codexnative.result_of(lines, call_id)
        if output is not None:
            return output
    return None


def outcome_of(asked: CodexAsked, wanted: int, output: str | None) -> str:
    """What an answer that sent Enter on the row `wanted` came to (the module's step 5), by the call's `output`
    in the record, None for none: `answered` only where it names this question, by its id, answered with that
    option's label alone."""
    said = codexnative.answers_of(output)
    label = asked.questions[0].options[wanted - 1][0]
    return _ANSWERED if said == {asked.ids[0]: (label,)} else _UNCERTAIN


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                      destination: str | None) -> dict:
    """Carry `answer`, John's choice of an option of the question's item `item`, to the dialog of the Codex
    session `session` (the module's docstring), and return the receipt that the answer then has."""
    item_id = item["id"]
    called, stood, why = False, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            wanted = int(answer["choice"])
            asked = await _gate(ctx, item, session, destination)
            box = _whole(await terminal.look(), asked)
            if not _shown(ctx, item, session, asked, wanted):
                raise _Stop(_NOT_SENT, "changed")
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, stood = True, box.pointer
            terminal.pointer = box.pointer
            for key, to in way_of(box.pointer, wanted, len(asked.questions[0].options)):
                await _arrow(terminal, asked, key, to)
            # The screen cannot tell this call's dialog from one of the same question asked again: the record can.
            try:
                again = await _gate(ctx, item, session, destination)
                last = _whole(await terminal.look(), again)
            except _Stop:
                raise _Stop(_NOT_SENT, "arrow_sent") from None  # an arrow was sent: every way has one at least
            terminal.pointer = last.pointer
            if last.pointer != wanted:
                raise _Stop(_NOT_SENT, "arrow_stuck")
            await terminal.enter()
            output = await _came(ctx, session, destination, asked.call_id.removeprefix(ASK_CALL))
            outcome = outcome_of(asked, wanted, output)
    except _Stop as stop:
        why, pointer = stop.why, None
        # An arrow left the pointer on another row than the one it stood on: a bare Enter at the terminal would
        # take that row, so the answer names it.
        if terminal.arrows and stop.outcome == _NOT_SENT and terminal.pointer not in (None, stood):
            why, pointer = "arrow_moved", terminal.pointer
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  arrows=terminal.arrows)
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if called else None, arrows=terminal.arrows)
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), why=why, digits=terminal.digits,
                         arrows=terminal.arrows)
