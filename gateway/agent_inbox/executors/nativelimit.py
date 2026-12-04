"""The native executor for a Claude session's rate-limit options menu (the contracts' C8.24; John's J149): John's
answer to the item of the menu that Claude Code opens when a session has hit its usage limit, given in that menu
by the gateway itself, as a session's own question is answered in its dialog (`executors.native`).

**What it types.** Down, Up and Enter (KEYS), each by tmux's name of it, at the pane that the first look named, and
nothing else, ever: no digit, which in this menu takes its row AND confirms at once; no Escape, which cancels the
menu; no text. ARROWS_MOST arrows are the most of one answer.

**Which rows it takes.** Only a row that the gateway knows by its label as the screen draws it
(`shape.limitmenu.typed`): the one that stops and waits, the one that waits there and continues by itself, and
the one that calls that off. The item offers no other, and whatever an answer names, Enter is sent only while
the pointer is seen on a row of those under the label that the item showed. The row that adds funds is never
taken, nor any row that this list does not know.

Under the session's lock, which every executor shares:

1. **The session's own transcript is read afresh.** Its newest record of the conversation must be the limit's
   notice that the item is made of still (`readers.claudenative.judge`, the reading's `limit`), with no question
   of the session's own open: a conversation that went on ends the answer as `changed`, the item `Answered at the
   terminal`; a transcript that cannot be read sends nothing.
2. **The terminal is looked at**, and the menu read as Claude Code draws it (`executors.limitbox.read`). It must be
   whole, under its own title, and its rows, with the notice, must be the question that the item shows, row for
   row, as its shaper shapes it now: the rows are made when the menu opens, and a menu drawn again with other
   rows, or in another order, gets no key.
3. **The pointer is moved by what is seen, and never onto a row that the gateway does not know.** A look that
   stops the answer leaves the pointer where the last arrow put it, one bare Enter at the terminal from taking
   that row, and one row of this menu spends money. So each arrow is one that puts the pointer on the chosen
   row or on a row known by its label (`shape.limitmenu.way`): up to it, down to it, or down from the last row
   round to the first, as the real menu goes, where the plain way would cross a row that is not known. Up is
   never sent from the first row, where the real menu was seen to stay and another might go round. After each
   arrow the screen is looked at again, and the pointer must be seen on ANOTHER row than before, in a menu
   that is whole still and whose rows are the same; a look that shows anything else stops the answer before
   the next key, and so does a pointer seen where no such way leads on. A row that can be come to only over
   a row which is not known is none that the item offers (`shape.limitmenu.reaches`).
   Where the pointer stands on the chosen row already, one arrow first takes it away to a neighbour that is
   known, up before down (`shape.limitmenu.aside`), so that it is seen to leave and come back: the menu takes
   no key for a moment after its rows change, and this shows that it takes them now. **Where neither neighbour
   is known, no arrow is sent at all**: the pointer seen on the chosen row at two looks in a row,
   `native.SETTLE_S` apart, with the same rows, is the proof before Enter. That the menu takes keys is then
   unproved, and an Enter that it does not take ends as `uncertain`, with nothing chosen: the lesser risk,
   beside a pointer left on the row that adds funds.
4. **Before Enter** the transcript is read again, the same notice its newest record still, and the screen is
   looked at once more: the menu whole, the same rows, the pointer on the chosen row. Then Enter.
5. **The screen says what came of it.** The transcript gains nothing when a row of this menu is taken, as a real
   one showed on 2026-12-04, so nothing is `recorded`: the menu seen gone from the screen, at two looks in a
   row, is the answer `sent`, `Sent: the menu closed`, the item `answered`; a menu that is there still, and a
   look that could not be had, are `uncertain`, never a success.

A stop after an arrow says that one was sent, and which row the pointer was left on where that is not the row it
stood on. The audit's records and the settling of an answer whose executor was cut off are `executors.native`'s
own.
"""
import asyncio

from agent_inbox.context import Context
from agent_inbox.executors import limitbox, native
from agent_inbox.executors.native import _ANSWERED, _GONE, _NOT_SENT, _UNCERTAIN, Terminal, _Stop, read_now, unseen
from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.claudenative import LIMIT_CALL, Limit, LimitAsked
from agent_inbox.shape.limitmenu import aside, shape_limit_menu, typed, way
from agent_inbox.shape.piask import native_id

KEYS = ("Down", "Up", "Enter")  # every key that this executor sends
ARROWS_MOST = 12  # the arrows of one answer at the most: a menu of `limitbox.ROWS_MOST` rows, crossed once
DONE = "menu_closed"  # the receipt's code of an answer whose menu was seen gone after Enter (`vocab.RECEIPTS`, `sent`)


async def _gate(ctx: Context, item: dict, session: Session, destination: str | None) -> Limit:
    """The limit that the item is made of, as the session's transcript holds it now, its newest record of the
    conversation still (the module's step 1); or the stop: `gone` where the conversation went on or shows
    another limit; `not_sent` where the transcript cannot be read."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    limit = reading.limit  # which no reading has beside a question of the session's own (`claudenative.judge`)
    if limit is None or native_id(session.id, LIMIT_CALL + limit.record_id) != item["id"]:
        raise _Stop(_GONE)
    return limit


def _whole(screen: list[str] | None) -> limitbox.Box:
    """The menu that a look's `screen` shows whole, under its own title; or the stop that says why it shows
    none: a look that failed or a pane in a mode of tmux's own, as `native.unseen` says them; `no_box` for no
    menu there; `other_box` for one that is not whole, or a dialog of the same frame under another title."""
    why = unseen(screen)
    if why is not None:
        raise _Stop(_NOT_SENT, why)
    box = limitbox.read(screen[1:])
    if box is None:
        raise _Stop(_NOT_SENT, "no_box")
    if not isinstance(box, limitbox.Box) or box.title != limitbox.TITLE:
        raise _Stop(_NOT_SENT, "other_box")
    return box


def _shown(ctx: Context, item: dict, session: Session, limit: Limit, box: limitbox.Box, row: int) -> bool:
    """Whether the menu `box`, under the notice of `limit`, is the question that `item` shows, with the row `row`
    one that a tap takes: its ask, its context and its options, label for label and each as enabled, are what
    its shaper makes of the menu now, and the row's own label is one that the gateway knows."""
    asked = LimitAsked(LIMIT_CALL + limit.record_id, limit.at, limit.said, box.title, box.rows, box.pointer)
    fresh = shape_limit_menu(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())
    options = [(one["key"], one["label"], one["enabled"]) for one in item["options"] or ()]
    # Only a row known by its label is enabled (`limitmenu.typed`), and none is in an item that says where to
    # answer it.
    return (1 <= row <= len(box.rows) and fresh["options"][row - 1]["enabled"]
            and (item["ask"], item["context"]) == (fresh["ask"], fresh["context"])
            and options == [(one["key"], one["label"], one["enabled"]) for one in fresh["options"]])


async def _arrow(terminal: Terminal, rows: tuple[str, ...], key: str, was: int) -> int:
    """Send the arrow `key`, and return the row that the pointer is then seen on, in the menu whole still with
    the rows `rows`: it must be seen on another row than `was`, within `native.LOOKS_MOST` looks
    `native.SETTLE_S` apart. Or stop `not_sent`: `arrow_stuck` where the menu is whole and its pointer has not
    moved, and before the key where ARROWS_MOST were sent already; `arrow_sent` where the last look showed
    anything else, other rows among it, so that where the arrow went is not known."""
    if terminal.arrows >= ARROWS_MOST:
        raise _Stop(_NOT_SENT, "arrow_stuck")
    screen = await terminal.arrow(key)
    whole = False
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        try:
            box = _whole(screen)
        except _Stop:
            whole = False
            continue
        if box.rows != rows:
            whole = False
            continue
        whole, terminal.pointer = True, box.pointer
        if box.pointer != was:
            return box.pointer
    raise _Stop(_NOT_SENT, "arrow_stuck" if whole else "arrow_sent")


async def _walk(terminal: Terminal, rows: tuple[str, ...], wanted: int, stood: int) -> None:
    """Bring the pointer to the row `wanted` from `stood`, the row that the first look showed it on, by the row
    that each look shows (the module's step 3), each arrow one that puts it on no row which the gateway does
    not know (`limitmenu.way`). Where it stands on the row already, one arrow first takes it away to a
    neighbour that the gateway knows (`limitmenu.aside`), and where neither neighbour is one, no arrow is sent
    at all. Or stop `not_sent`: as `_arrow` does, and `arrow_stuck` where an arrow left the pointer on a row
    from which there is no such way on."""
    at = stood
    if at == wanted:
        key = aside(rows, at)
        if key is None:
            return
        at = await _arrow(terminal, rows, key, at)  # seen to leave the row, and then to come back: the menu takes keys
    while at != wanted:
        key = way(rows, at, wanted)
        if key is None:
            raise _Stop(_NOT_SENT, "arrow_stuck")
        at = await _arrow(terminal, rows, key, at)


def _may_enter(last: limitbox.Box, rows: tuple[str, ...], wanted: int) -> str | None:
    """Why Enter is not sent at `last`, the menu as the look before it shows it whole (the module's step 4);
    None where it is: `arrow_sent` for other rows than `rows`, those that the walk began with; `arrow_stuck`
    for a pointer that is not on the row `wanted`, and for a row whose label is none that a tap takes."""
    if last.rows != rows:
        return "arrow_sent"
    if last.pointer != wanted or not typed(last.rows[wanted - 1]):
        return "arrow_stuck"
    return None


async def _closed(terminal: Terminal) -> bool:
    """After Enter: whether the screen is seen with no menu in it at two looks in a row, within
    `native.LOOKS_MOST` looks `native.SETTLE_S` apart (the module's step 5). One look can fall between two
    drawings of the screen, so one proves nothing; nor does a look that could not be had."""
    gone = 0
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
        screen = await terminal.look()
        gone = gone + 1 if unseen(screen) is None and limitbox.read(screen[1:]) is None else 0
        if gone == 2:
            return True
    return False


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                      destination: str | None) -> dict:
    """Carry `answer`, John's choice of a row of the menu's item `item`, to the menu of the Claude session
    `session` (the module's docstring), and return the receipt that the answer then has."""
    item_id = item["id"]
    called, stood, why, done = False, None, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            wanted = int(answer["choice"])
            limit = await _gate(ctx, item, session, destination)
            box = _whole(await terminal.look())
            if not _shown(ctx, item, session, limit, box, wanted):
                raise _Stop(_NOT_SENT, "changed")
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, stood, rows = True, box.pointer, box.rows
            await _walk(terminal, rows, wanted, stood)
            if not terminal.arrows:  # no arrow was sent: the look before Enter is a settle after the first
                await asyncio.sleep(native.SETTLE_S)
            try:  # the conversation may have gone on meanwhile: the transcript says, the screen cannot
                await _gate(ctx, item, session, destination)
                last = _whole(await terminal.look())
            except _Stop:
                if not terminal.arrows:  # nothing was sent: the stop is what it would have been at the first look
                    raise
                raise _Stop(_NOT_SENT, "arrow_sent") from None
            terminal.pointer = last.pointer
            unfit = _may_enter(last, rows, wanted)
            if unfit is not None:  # with no arrow sent, a menu that is not as the first look showed it
                raise _Stop(_NOT_SENT, unfit if terminal.arrows else "changed")
            await terminal.enter()
            if await _closed(terminal):
                outcome, done = _ANSWERED, DONE
            else:
                outcome = _UNCERTAIN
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
                         arrows=terminal.arrows, done=done)
