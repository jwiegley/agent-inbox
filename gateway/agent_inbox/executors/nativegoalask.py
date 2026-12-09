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

**One Confirm for a task list's whole review** (CC-176; John's answer of 2026-12-08, J195, "One Confirm
(Recommended)"). Where the reader made the review one item (`readers.goaldialogs`, "The whole review as one
question"), its `Confirm task list` is one answer of his and a walk of the gateway's through every page, from
the first: Enter on the first row of each page, the last page's confirming the list (`_walk`).

**No walk begins at a later page than the first** (the coordinator's ruling on the review of CC-176,
2026-12-09). A look bears out the page that stands and no other, so a walk begun at page 3 would confirm a review
whose pages 1 and 2 nothing held to the screen, and the record's word of them need not be what pi-goal-x drew.
The reader makes the whole review's item of the first page alone, and so reads every look of an answer
(`_standing`): where a later page stands when his answer comes, the screen shows that page's own question, not
the item's, and nothing is sent, `other_box`, for Confirm and for Keep alike. Only the walk's own looks, once it
has turned a page of its own, read a later page as the review's (`walked`): it began at the first and held every
page before that one to the same review. The rule of the walk, which is all of its safety:

**before EACH Enter**, with no key between these and it,

1. the session's record is read afresh, and must show the item's call as it was: a call of the newest
   assistant's message, with no result, the one `set_goal_tasks` call that waits, and no script's call beside
   it; and what it says of the goal's own tasks is taken afresh from that read;
2. the pane is looked at afresh, and what it shows is read by the reader's own rule with that fresh record
   (`readers.goaldialogs.on_screen`): the dialog whole, and EVERY line of the page that stands equal to the
   line that the review's text, rendered anew from that record and wrapped as the dialog wraps, has at that
   place of that page; the dialog's count of pages the count that the text makes;
3. that reading must be the question that the walk began with (`_same`): the same call, the same text of the
   whole review, line for line, the same count of pages; and its page must be the EXPECTED one, the first and
   one more for each Enter since;
4. the pointer must be on the page's first row. On the first page it is brought there by arrows, each seen to
   land, as any answer's is; every later page opens with it there, and one that shows it elsewhere is not
   passed;
5. the item's ask, context and options, as he was shown them, must be what the shaper makes of that reading
   now (`_shown`): so the page that stands is, line for line, the page that the item's content makes at that
   place;
6. from the second Enter on: the answer is still the item's own, unsettled, as it was seen to be before the
   answer's first key, and the walk is no older than WALK_MOST_S.

Any difference ends the walk there, with no further key. After an Enter on a page that is not the last, the
next key waits until a look shows the same review at the next page; a dialog seen at the next page that does not
read as that page of the review ends the walk too.

**What a walk comes to.** Before any page is turned, an arrow of its own sent or not: as any answer,
`not_sent` by its cause's own line (`vocab.NATIVE_NOT_SENT`, every cause that this module names a key of it),
kept for another try (C8.21). Ended after it turned a page, with every Enter seen to have turned its own:
`native._STOPPED`, the receipt `refused`, `review_stopped`, with the page that it stopped at, one line whatever
stopped it, the cause the audit's alone. The whole review's item then closes, in that one step: the page that
stands is no first page, so it is that page's own question, whose item the reader's next read makes, and he
goes on from there a page at a time, or at the terminal. The answer is NEVER kept for another try: one answer of
his, one walk. Where the walk, after it turned a page, finds the call answered (step 1), the review was
finished at the terminal under it: `native._FINISHED`, `refused`, `review_finished`, which says how by the
call's own result where the record has one, confirmed by SET's beginning, kept by KEPT, and no more than that it
ended otherwise (`_finished`); never that nothing was confirmed, which the gateway does not know. An Enter whose
page was not seen turned, the page standing, another page, no dialog, a look that could not be had: `uncertain`,
as a page's item is. The last page's Enter is read by the call's own result, as the whole list's is: `recorded`
only by SET's beginning. While it walks, the answer's receipt says the page that it is at (`native.progress`,
`sending`, `turning`), and no page that it passes is an item of its own (`piasks`, "One call, one form"). The
audit's record of the outcome keeps `enters`, the Enters sent, `step`, the page, and the cause; never a word.

**What the walk cannot close**, and C8.29 writes down: between its look at a page and its Enter, a key of his
own at the terminal. His Enter there turns the page, and the gateway's then lands on the page after it, unseen:
the walk does not see the expected page next, sends no further key, and the answer is `uncertain`, never a
success, but that one Enter is sent.

`Keep current tasks` of such an item is one Enter on the second row of the first page, as a page's is.

The review of a questionnaire is the gateway's own to submit (`executors.ownsubmit`): its answer comes here as
any other, by the gateway's pseudo device. The audit's records and the settling of an answer whose executor was
cut off are `executors.native`'s own.
"""
import asyncio
import dataclasses

from agent_inbox.context import Context
from agent_inbox.executors import native, questbox, tasksbox
from agent_inbox.executors.native import (_ANSWERED, _FINISHED, _GONE, _NOT_SENT, _STOPPED, _UNCERTAIN, Terminal, _Stop,
                                          read_now, unseen)
from agent_inbox.executors.nativewarden import DONE, RESULT_READS, _result_text
from agent_inbox.executors.tasksbox import CONFIRM, KEEP
from agent_inbox.logrule import log_event
from agent_inbox.readers import goaldialogs, pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.goaldialogs import NO_DIALOG, QuestAsked, ReviewAsked, TasksAsked
from agent_inbox.shape import goalask
from agent_inbox.shape.piask import native_id

KEYS = ("Down", "Up", "Enter")  # every key that this executor sends
ARROWS_MOST = 9  # the arrows of one answer at the most: an item's options are no more
SET, KEPT = "Task list set and confirmed.", "Task list kept unchanged."  # the tool's own word of each choice
ANSWER = "**A:** "  # what the questionnaire's result writes before each answer
BETWEEN = "\n\n---\n\n"  # and between two questions
# How long one answer's walk through a review's pages may go on before it stops between two of them (the module's
# "One Confirm"): well under `native.SENDING_BOUND_S`, after which a settle would take the answer from it
WALK_MOST_S = 120.0


def _same(found: object, asked: QuestAsked | TasksAsked | ReviewAsked) -> bool:
    """Whether `found`, what a look read, is the question `asked` where it stood: the same question, and for a
    task list's whole review, which is one question whichever page stands, at the same page too."""
    return found == asked and getattr(found, "page", None) == getattr(asked, "page", None)


async def _standing(ctx: Context, item: dict, session: Session, destination: str | None, terminal: Terminal, *,
                    walked: bool = False) -> tuple[pinative.Reading, QuestAsked | TasksAsked | ReviewAsked]:
    """The session's record as it reads now, and the item's question as the pane shows it now, with its pointer
    (the module's steps 1 and 2); or the stop that says why not. `walked` is for the walk alone, once it has
    turned a page: a later page of a whole review is then read as that review's (`readers.goaldialogs.on_screen`),
    which no look of any other answer's is."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    call = goaldialogs.call_of(item["native"]["tool_use_id"])
    if reading.state != "none" or call not in [call_id for call_id, _, _ in reading.waiting]:
        raise _Stop(_GONE)
    if item["native"]["tool_use_id"].startswith(goaldialogs.PAGE_CALL):
        # A page's item is held to its page as it was made, by its place (CC-171), whatever this read knows of
        # the goal's own tasks that the reader's did not: another host's record is read further back here
        reading = dataclasses.replace(reading, tasks=None)
    screen = await terminal.look()
    why = unseen(screen)
    if why is not None:
        raise _Stop(_NOT_SENT, why)
    found, cause = goaldialogs.on_screen(reading, screen[1:], walked=walked)
    if cause == NO_DIALOG:
        raise _Stop(_NOT_SENT, "no_box")
    if cause is not None or native_id(session.id, found.asked.call_id) != item["id"]:
        raise _Stop(_NOT_SENT, "other_box")
    return reading, found.asked


def _shown(ctx: Context, item: dict, session: Session, asked: QuestAsked | TasksAsked | ReviewAsked,
           row: int) -> bool:
    """Whether `asked` is the question that `item` shows, with the row `row` one of its own: its ask, its
    context and its options are what its shaper makes of it now, and a tap answers it."""
    shape = goalask.shape_review if isinstance(asked, ReviewAsked) else \
        goalask.shape_tasks if isinstance(asked, TasksAsked) else goalask.shape_quest
    fresh = shape(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())
    titled = [(one["key"], one["label"], one["description"]) for one in item["options"] or ()]
    return (fresh["marks"]["needs_pane"] is None and 1 <= row <= len(titled)
            and (item["ask"], item["context"]) == (fresh["ask"], fresh["context"])
            and titled == [(one["key"], one["label"], one["description"]) for one in fresh["options"]])


async def _arrow(terminal: Terminal, reading: pinative.Reading, asked: QuestAsked | TasksAsked | ReviewAsked,
                 key: str, to: int) -> None:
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
        stands = cause is None and _same(found.asked, asked)
        if stands:
            terminal.pointer = found.asked.pointer
            if found.asked.pointer == to:
                return
    raise _Stop(_NOT_SENT, "arrow_stuck" if stands else "arrow_sent")


async def _after(terminal: Terminal, reading: pinative.Reading,
                 asked: QuestAsked | TasksAsked | ReviewAsked) -> tuple[bool, bool]:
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


async def _turned(terminal: Terminal, reading: pinative.Reading, asked: ReviewAsked, page: int) -> bool:
    """After the walk's Enter on the page `page` of the review `asked`, not its last, with no key sent: whether
    a look shows the same review at the page after it, within `native.LOOKS_MOST` looks `native.SETTLE_S` apart.
    Where the last look showed the dialog at that next page and not as that page of the review, the walk is
    stopped: the Enter turned its page, and the page that stands is not the one to pass. Anything else, the
    page standing as it was, another page, no dialog, a look that could not be had, is False: not seen turned."""
    other = False
    for look in range(native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
        screen = await terminal.look()
        if unseen(screen) is not None:
            other = False
            continue
        found, cause = goaldialogs.on_screen(reading, screen[1:], walked=True)
        if cause is None and found.asked == asked and found.asked.page == page + 1:
            return True
        box = tasksbox.read(screen[1:])
        other = isinstance(box, tasksbox.Box) and (box.page, box.pages) == (page + 1, asked.pages)
    if other:
        raise _Stop(_STOPPED, "other_page")
    return False


async def _finished(ctx: Context, session: Session, destination: str | None, call_id: str) -> str:
    """How a review ended whose call a read under the walk found answered, by one read more of the session's
    record: a key of `vocab.REVIEW_FINISHED`. `confirmed` only by SET's beginning in the call's own result,
    `kept` only by KEPT; a result of any other word, and none that the read finds, is `ended`: the gateway says
    what it knows, and no more."""
    _, lines = await read_now(ctx, session, destination)
    text = _result_text(lines, call_id)
    if text is None:
        return "ended"
    return "confirmed" if text.startswith(SET) else "kept" if text == KEPT else "ended"


async def _walk(ctx: Context, item: dict, answer: dict, session: Session, destination: str | None,
                terminal: Terminal, reading: pinative.Reading, asked: ReviewAsked,
                walk: dict) -> tuple[str, str | None]:
    """Carry `Confirm task list` through every page that is left of the review `asked`, which `reading` and a
    look showed standing as the item shows it (the module's "One Confirm"): the outcome and the receipt's code.
    `walk` is told the page that it is at and the Enters that it sent, for whoever writes what it came to.

    A stop before any page is turned is any answer's, `not_sent` by its cause's own line, an arrow's among them.
    Once a page was turned, every stop is the walk's own: `native._STOPPED` with its cause, which the audit
    keeps and no receipt says, or, where the call was found answered, `native._FINISHED` with how."""
    if asked.page != 1:  # never from a later page, whatever read it as the whole review's (the module's "One Confirm")
        raise _Stop(_NOT_SENT, "other_box")
    at = asked.pointer
    while at != CONFIRM:  # on the page that stands, as any answer's row is reached
        await _arrow(terminal, reading, asked, "Up", at - 1)
        at -= 1
    page, began = asked.page, ctx.clock.monotonic()
    while True:
        turned = walk["enters"] > 0
        try:
            # Before each Enter (the module's six): nothing is sent between these and the key.
            if turned and ctx.clock.monotonic() - began > WALK_MOST_S:
                raise _Stop(_STOPPED, "slow")
            reading, last = await _standing(ctx, item, session, destination, terminal, walked=turned)
            terminal.pointer = last.pointer
            if last == asked and last.page != page:  # the same review at another page than the expected one
                if turned:
                    walk["page"] = last.page  # where it now stands
                raise _Stop(_STOPPED, "other_page") if turned else _Stop(_NOT_SENT, "other_box")
            if not _same(last, dataclasses.replace(asked, page=page)):
                raise _Stop(_NOT_SENT, "changed")
            if last.pointer != CONFIRM:
                raise _Stop(_STOPPED, "pointer") if turned else \
                    _Stop(_NOT_SENT, "arrow_stuck" if terminal.arrows else "changed")
            if not _shown(ctx, item, session, last, CONFIRM):
                raise _Stop(_NOT_SENT, "changed")
            if turned and not native._unsettled(ctx.db, item["id"], answer):
                raise _Stop(_STOPPED, "settled")
        except _Stop as stop:
            if turned and stop.outcome == _GONE:  # answered at the terminal under the walk: said as the record says it
                call = goaldialogs.call_of(asked.call_id)
                raise _Stop(_FINISHED, await _finished(ctx, session, destination, call)) from None
            if turned and stop.outcome == _NOT_SENT:
                raise _Stop(_STOPPED, stop.why) from None
            if stop.outcome == _GONE and terminal.arrows:  # an arrow went: never "no input sent"
                raise _Stop(_NOT_SENT, "arrow_sent") from None
            raise
        await terminal.enter()
        walk["enters"] += 1
        if last.last:  # the last page's: what came of it is the tool's own result's to say
            closed, _ = await _after(terminal, reading, asked)
            result = await _came(ctx, session, destination, goaldialogs.call_of(asked.call_id))
            return tasks_outcome(CONFIRM, result, closed)
        walk["page"] = page + 1  # where a stop from here on leaves the review: the next page was seen
        if not await _turned(terminal, reading, asked, page):
            walk["page"] = page
            return _UNCERTAIN, None
        page += 1
        native.progress(ctx, item["id"], answer, "turning", n=page, m=asked.pages)


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                      destination: str | None) -> dict:
    """Carry `answer`, John's choice of a row of the item `item`, to pi-goal-x's dialog in the pane of the Pi
    session `session` (the module's docstring), and return the receipt that the answer then has."""
    item_id = item["id"]
    called, stood, why, done = False, None, None, None
    walk: dict | None = None  # of the Confirm of a whole review: the page that it is at, the pages, its Enters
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
            if isinstance(asked, ReviewAsked) and wanted == CONFIRM:
                walk = {"page": asked.page, "pages": asked.pages, "enters": 0}
                outcome, done = await _walk(ctx, item, answer, session, destination, terminal, reading, asked, walk)
                log_event("native.review_walked", target=item_id, answer=answer["answer_id"], outcome=outcome,
                          enters=walk["enters"], pages=asked.pages)
                return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=terminal.digits,
                                     arrows=terminal.arrows, done=done, step=(walk["page"], asked.pages),
                                     more={"enters": walk["enters"]})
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
            if not _same(last, asked):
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
                if isinstance(asked, ReviewAsked):  # Keep, on whichever page: the tool's own word of it
                    outcome, done = tasks_outcome(wanted, result, closed)
                elif isinstance(asked, TasksAsked):
                    outcome, done = tasks_outcome(wanted, result, closed, asked.last)
                elif asked.question is None:
                    outcome, done = review_outcome(asked.answers, result, closed)
                elif asked.of == 1:
                    outcome, done = quest_outcome(asked.options[wanted - 1], result, closed)
                else:  # a tab of several that neither moved on nor closed with a result of its own
                    outcome, done = _UNCERTAIN, None
    except _Stop as stop:
        why, pointer = stop.why, None
        if stop.outcome in (_STOPPED, _FINISHED):
            # A walk that turned a page, every Enter of it seen to turn its own: ended at the page that it is
            # at, its item closed with that, and never begun again by a retry (the module's "One Confirm").
            log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome,
                      cause=why, arrows=terminal.arrows, enters=walk["enters"])
            return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why,
                                 digits=terminal.digits, arrows=terminal.arrows,
                                 step=(walk["page"], walk["pages"]), more={"enters": walk["enters"]})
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
