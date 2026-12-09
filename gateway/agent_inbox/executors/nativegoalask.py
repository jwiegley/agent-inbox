"""The native executor for pi-goal-x's questionnaire and its task list confirmation (the contracts' C8.29; CC-159):
John's answer to the item of a tab of the one, or of the other, given in pi-goal-x's own dialog by the gateway
itself, as pi-warden's dialog is answered (`executors.nativewarden`).

**What it types.** Down, Up and Enter (KEYS), each by tmux's name of it, at the pane that the first look named, and
nothing else, ever: no Escape, which cancels either dialog; no Tab and no arrow between tabs; no letter, no digit
and no text, so the row of his own answer and its editor are never entered. ARROWS_MOST arrows are the most of
one answer, and no key at all follows Enter.

Under the session's lock, which every executor shares:

1. **The session's own record is read afresh.** The item's call must stand there still as its dialog needs it:
   a call of the newest assistant's message, with no result. A record that shows it so no more ends the answer
   as `gone`, the item `Answered at the terminal`; a record that cannot be read sends nothing.
2. **The terminal is looked at**, and what it shows must be the item's question: the dialog whole, of this
   call's own words, at this tab (`readers.goaldialogs.on_screen`, which is what made the item). No dialog there
   is `no_box`; another tab, the editor, another call's, a dialog not whole, `other_box`. And the question with
   what the dialog says must be what the item shows, word for word, as its shaper shapes it now, the row chosen
   one of its own.
3. **The pointer** is brought to the row a key at a time, Down or Up, and after each key the screen must show
   the same question with the pointer one row on: within `native.LOOKS_MOST` looks. A pointer that did not move
   is `arrow_stuck`; one that went elsewhere, or a screen that shows anything else, ends the answer too, and the
   answer says where the pointer was left. The review has one row and takes no arrow.
4. **Before Enter** the record is read again and the screen looked at once more: the same question, the pointer
   on the chosen row. Then Enter.
5. **What came of it** is looked for with no key sent. For a tab of several questions, the screen: the same
   call's dialog with this question ticked and another tab shown says that Enter was taken, `sent`, with
   `dialog_closed`; the record says nothing until the review is submitted. For the last answer of a
   questionnaire, one question's or the review's, and for the task list: the dialog seen gone at two looks in a
   row, and then the call's result in the record. The questionnaire's result must give the chosen option as
   the question's whole answer, and a review's every answer that the review showed; the task list's must be
   the tool's own word of that choice, SET's beginning for Confirm and KEPT for Keep. That is `recorded`. Any
   other result is `uncertain`: a cancel, another answer, a list that the tool then would not apply. With no
   result yet and the dialog seen gone, `sent`, `dialog_closed`; with the dialog there still, or a look that
   could not be had, `uncertain`, never a success.

**A page of a task list's review** (CC-171) is answered as any of these, a page an answer: the item is the page
that the dialog shows, and its first row, on every page but the last, is `Next page`. Enter on it writes nothing
to the record and opens the next page, so what came of it is the screen's alone to say, as for a tab: the same
call's dialog seen at the page after this one is `sent`, `dialog_closed`, and the next page is then a question
of its own, with its own item and his own answer. Anything else after that Enter is `uncertain`: the page
standing as it was, another page, a dialog gone, a result. The last page's first row and `Keep current tasks`
on any page end the call, and are read by its result as the whole list's are.

The review of a questionnaire is the gateway's own to submit (`executors.ownsubmit`): its answer comes here as
any other, by the gateway's pseudo device. The audit's records and the settling of an answer whose executor was
cut off are `executors.native`'s own.
"""
import asyncio

from agent_inbox.context import Context
from agent_inbox.executors import native, questbox
from agent_inbox.executors.native import _ANSWERED, _GONE, _NOT_SENT, _UNCERTAIN, Terminal, _Stop, read_now, unseen
from agent_inbox.executors.nativewarden import DONE, RESULT_READS, _result_text
from agent_inbox.executors.tasksbox import CONFIRM, KEEP
from agent_inbox.logrule import log_event
from agent_inbox.readers import goaldialogs, pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.goaldialogs import NO_DIALOG, QuestAsked, TasksAsked
from agent_inbox.shape import goalask
from agent_inbox.shape.piask import native_id

KEYS = ("Down", "Up", "Enter")  # every key that this executor sends
ARROWS_MOST = 9  # the arrows of one answer at the most: an item's options are no more
SET, KEPT = "Task list set and confirmed.", "Task list kept unchanged."  # the tool's own word of each choice
ANSWER = "**A:** "  # what the questionnaire's result writes before each answer
BETWEEN = "\n\n---\n\n"  # and between two questions


async def _standing(ctx: Context, item: dict, session: Session, destination: str | None,
                    terminal: Terminal) -> tuple[pinative.Reading, QuestAsked | TasksAsked]:
    """The session's record as it reads now, and the item's question as the pane shows it now, with its pointer
    (the module's steps 1 and 2); or the stop that says why not."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    call = goaldialogs.call_of(item["native"]["tool_use_id"])
    if reading.state != "none" or call not in [call_id for call_id, _, _ in reading.waiting]:
        raise _Stop(_GONE)
    screen = await terminal.look()
    why = unseen(screen)
    if why is not None:
        raise _Stop(_NOT_SENT, why)
    found, cause = goaldialogs.on_screen(reading, screen[1:])
    if cause == NO_DIALOG:
        raise _Stop(_NOT_SENT, "no_box")
    if cause is not None or native_id(session.id, found.asked.call_id) != item["id"]:
        raise _Stop(_NOT_SENT, "other_box")
    return reading, found.asked


def _shown(ctx: Context, item: dict, session: Session, asked: QuestAsked | TasksAsked, row: int) -> bool:
    """Whether `asked` is the question that `item` shows, with the row `row` one of its own: its ask, its
    context and its options are what its shaper makes of it now, and a tap answers it."""
    shape = goalask.shape_tasks if isinstance(asked, TasksAsked) else goalask.shape_quest
    fresh = shape(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())
    titled = [(one["key"], one["label"], one["description"]) for one in item["options"] or ()]
    return (fresh["marks"]["needs_pane"] is None and 1 <= row <= len(titled)
            and (item["ask"], item["context"]) == (fresh["ask"], fresh["context"])
            and titled == [(one["key"], one["label"], one["description"]) for one in fresh["options"]])


async def _arrow(terminal: Terminal, reading: pinative.Reading, asked: QuestAsked | TasksAsked, key: str,
                 to: int) -> None:
    """Send the arrow `key`, and see the pointer on the row `to`, in the same question whole still, as a look
    reads it of the record's `reading`, within
    `native.LOOKS_MOST` looks `native.SETTLE_S` apart. Or stop `not_sent`: `arrow_stuck` where the question
    stands and its pointer is not there, and before the key where ARROWS_MOST were sent already; `arrow_sent`
    where the last look showed anything else, so that where the arrow went is not known."""
    if terminal.arrows >= ARROWS_MOST:
        raise _Stop(_NOT_SENT, "arrow_stuck")
    screen = await terminal.arrow(key)
    stands = False
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        found, cause = (None, "unseen") if unseen(screen) is not None else \
            goaldialogs.on_screen(reading, screen[1:])
        stands = cause is None and found.asked == asked
        if stands:
            terminal.pointer = found.asked.pointer
            if found.asked.pointer == to:
                return
    raise _Stop(_NOT_SENT, "arrow_stuck" if stands else "arrow_sent")


async def _after(terminal: Terminal, reading: pinative.Reading,
                 asked: QuestAsked | TasksAsked) -> tuple[bool, bool]:
    """After Enter, with no key sent: whether this call's dialog is seen gone at two looks in a row, and whether,
    for a tab of several questions, the same call's dialog is seen with this question ticked and another tab
    shown, or, for a page of a task list's review, the same call's dialog at the page after it; within
    `native.LOOKS_MOST` looks `native.SETTLE_S` apart. One look can fall between two drawings of the screen, so
    one proves no dialog gone."""
    gone = 0
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
        screen = await terminal.look()
        if unseen(screen) is not None:
            gone = 0
            continue
        found, cause = goaldialogs.on_screen(reading, screen[1:])
        gone = gone + 1 if cause == NO_DIALOG else 0
        if gone == 2:
            return True, False
        box = questbox.read(screen[1:]) if isinstance(asked, QuestAsked) and asked.question is not None else None
        if isinstance(box, questbox.Box) and box.tabs is not None and len(box.tabs) == asked.of \
                and box.tabs[asked.step - 1] and not (cause is None and found.asked == asked):
            return False, True
        # A page is tied only where one task list waits (`readers.goaldialogs`): the page seen is that call's.
        if isinstance(asked, TasksAsked) and asked.page is not None and cause is None \
                and isinstance(found.asked, TasksAsked) and found.asked.page == asked.page + 1:
            return False, True
    return False, False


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


def quest_outcome(label: str, result: str | None, closed: bool) -> tuple[str, str | None]:
    """What Enter on the option `label` of a call of one question came to, as the outcome and the receipt's
    code: by the call's `result`, None for none yet, which must end with that option as the question's whole
    answer, and whether the dialog was seen gone, `closed`."""
    if result is not None:
        return (_ANSWERED if BETWEEN not in result and result.endswith("\n" + ANSWER + label) else _UNCERTAIN), None
    return (_ANSWERED, DONE) if closed else (_UNCERTAIN, None)


def review_outcome(answers: tuple[str, ...], result: str | None, closed: bool) -> tuple[str, str | None]:
    """What Enter on the review that showed `answers` came to: by the call's `result`, which must give each
    question, in their order, the answer that the review showed for it, his own words without the review's mark
    of them."""
    if result is not None:
        parts = result.split(BETWEEN)
        wanted = [answer.removeprefix(questbox.WROTE) for answer in answers]
        said = len(parts) == len(wanted) and all(part.endswith("\n" + ANSWER + answer)
                                                 for part, answer in zip(parts, wanted))
        return (_ANSWERED if said else _UNCERTAIN), None
    return (_ANSWERED, DONE) if closed else (_UNCERTAIN, None)


def tasks_outcome(wanted: int, result: str | None, closed: bool, last: bool | None = None) -> tuple[str, str | None]:
    """What Enter on the row `wanted` of the task list's dialog came to: by the call's `result`, the tool's own
    word of that choice. `last` is False for a page of a review that is not its last: its first row turns the
    page, which no result and no dialog gone ever says, so that Enter on it is never read here as a success."""
    if last is False and wanted == CONFIRM:
        return _UNCERTAIN, None
    if result is not None:
        said = result.startswith(SET) if wanted == CONFIRM else wanted == KEEP and result == KEPT
        return (_ANSWERED if said else _UNCERTAIN), None
    return (_ANSWERED, DONE) if closed else (_UNCERTAIN, None)


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                      destination: str | None) -> dict:
    """Carry `answer`, John's choice of a row of the item `item`, to pi-goal-x's dialog in the pane of the Pi
    session `session` (the module's docstring), and return the receipt that the answer then has."""
    item_id = item["id"]
    called, stood, why, done = False, None, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            wanted = int(answer["choice"])
            reading, asked = await _standing(ctx, item, session, destination, terminal)
            if not _shown(ctx, item, session, asked, wanted):
                raise _Stop(_NOT_SENT, "changed")
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, stood = True, asked.pointer
            at = asked.pointer
            while at is not None and at != wanted:  # the review has no pointer, and one row
                to = at + (1 if wanted > at else -1)
                await _arrow(terminal, reading, asked, "Down" if wanted > at else "Up", to)
                at = to
            # The screen cannot tell this call's dialog from one of the same call made again: the record can.
            try:
                reading, last = await _standing(ctx, item, session, destination, terminal)
            except _Stop:
                if not terminal.arrows:  # nothing was sent: the stop is what it would have been at the first look
                    raise
                raise _Stop(_NOT_SENT, "arrow_sent") from None
            terminal.pointer = last.pointer
            if last != asked:
                raise _Stop(_NOT_SENT, "arrow_sent" if terminal.arrows else "changed")
            if last.pointer is not None and last.pointer != wanted:
                raise _Stop(_NOT_SENT, "arrow_stuck" if terminal.arrows else "changed")
            await terminal.enter()
            closed, moved = await _after(terminal, reading, asked)
            # A tab's answer, and a page's turning: Keep on a page shows no next page, whatever a look then shows.
            if moved and (isinstance(asked, QuestAsked) or (asked.last is False and wanted == CONFIRM)):
                outcome, done = _ANSWERED, DONE
            else:
                result = await _came(ctx, session, destination, goaldialogs.call_of(asked.call_id))
                if isinstance(asked, TasksAsked):
                    outcome, done = tasks_outcome(wanted, result, closed, asked.last)
                elif asked.question is None:
                    outcome, done = review_outcome(asked.answers, result, closed)
                elif asked.of == 1:
                    outcome, done = quest_outcome(asked.options[wanted - 1], result, closed)
                else:  # a tab of several that neither moved on nor closed with a result of its own
                    outcome, done = _UNCERTAIN, None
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
