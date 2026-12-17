"""The native executor for a question that takes several options (CC-179, "CHOICE"; the contracts' C8.16, "A
question that takes several options"): John's answer to a Claude session's `AskUserQuestion` call whose one
question has `multiSelect` true, the options that he checked, given in Claude Code's dialog of boxes by the
gateway itself.

The item's `select` is `many` (`shape.claudeask`), and its answer names the keys of the options checked, ascending
(C3.3's `choices`). The dialog is another than the dialog of one choice (`executors.claudebox.Checks`): under the
line of tabs each option has a box, a digit toggles its option's box while the pointer stands on an option's row,
and nothing is submitted until Enter is pressed on the row `Submit` and again on the review's `Submit answers`. So
a digit IS sent here, where the dialog of one choice never takes one, and each is seen to do what was meant
before the next key.
Under the session's lock, as every answer of the native executor's (`executors.native`):

1. **The record is read afresh.** The call must be pending still, of one question that takes several, and the
   item must be what it shapes now: the question, the options in order, an enabled option under each key
   (`changed`; a record that cannot be read, `no_record`; a call that is pending no more, the item `Answered at
   the terminal`).
2. **The terminal is looked at**, and the dialog of boxes read whole (`_seen`): the line of tabs with the
   question's header, the question's opening words, every option's row with its label and description in order,
   the typed answer's row with its box unchecked and empty, the pointer on one row, down to the foot. Anything
   else sends nothing: `no_box`, `other_box`, `typed_into`, `scrolled`, `no_terminal`. A dialog whose top or foot
   is off the screen is not read.
3. **A box found checked before a key of the gateway's** means that someone is answering at the terminal:
   nothing is sent (`boxes_checked`), and the answer ends there, undelivered. It is not kept for another try
   (`vocab.NOT_DELIVERED_FINAL`): kept, it fired at the first retry after the boxes were clear, also when he
   had cleared them himself to answer there. The question comes back while its call is pending (C8.21).
4. **The dialog must be seen to stand twice before the first key** (`stands`): STANDS_S after that look a
   second look must show the same dialog, no box checked and the pointer where it was, and the record, read
   after that look, the call pending still. Else nothing is sent: the look's own reason for a dialog that is
   gone, `dialog_moved` for one that changed, which ends the answer as `boxes_checked` does.
5. **A digit is sent only while the last look shows the pointer on an option's row**, the one place where a
   digit was captured toggling a box: on the typed answer's row a digit may be typed. A pointer found under the
   options is brought up to them first, by Up, a row a key, each seen to land (`to_options`); an Up that is not
   seen to land sends no digit (`arrow_stuck`, `arrow_sent`).
6. **Each chosen option is toggled by its digit, ascending, one at a time**, and after each the screen must show,
   within LOOKS_MOST looks, exactly the boxes toggled so far checked and no other, and the pointer on an option's
   row still (`toggle`). After the last the screen is looked at once more: the checked boxes are exactly the
   chosen ones, and the pointer is on an option's row still.
7. **The pointer is brought to the row `Submit`** by Down, a row a key, each seen to land with the boxes as they
   were (`to_action`). **The record is read again**: pending still. Then Enter.
8. **The review must stand** with this question, the labels chosen joined by `, ` in their order, and the
   pointer on `Submit answers` (`_reviewed`). The record is read once more, and then Enter. **As Claude Code
   2.1.346 draws it** (2026-12-16) the dialog of one such question has no review: the Enter of step 7, on
   `Submit`, answers the call at once (`claudebox.Checks.submits`), so this step falls away there. What it
   proved is proved before that Enter: every look of step 7 showed exactly the chosen boxes checked, the last
   with the pointer on `Submit`, and the record was read after it.
9. **The record's result confirms it, and nothing else does**: the call's result must hold this question alone
   with exactly that string, and no error. That is `recorded`, the item `answered`. Any other, or none in time:
   `uncertain`.

**A stop after a key of the gateway's** leaves boxes checked in a dialog that still waits, so it says how many
were last seen checked and that he must finish or clear it at the terminal (`boxes_left`), or, where the screen
could not be read after the key, that a box may be checked (`box_unseen`). Neither is tried again by itself
(`vocab.NOT_DELIVERED_FINAL`): a dialog half checked is never walked again unseen, and a later answer meets step 3.
The audit's record of `boxes_left` keeps that count as its `pointer`. A call that the record shows answered
meanwhile is gone as ever. An Enter on `Submit` after which neither the review nor the dialog can be seen is
`uncertain`.

Never sent: Space, Tab, Escape, an arrow other than step 5's Ups and step 7's Downs; a
digit while the pointer is not seen on an option's row, or of an option that was not chosen; Enter on any row but
`Submit` and `Submit answers`; or anything to the typed answer's row, which is not used with boxes. The order of
the answer is the order of the toggles, which is ascending, so the review and the result hold the labels in the
options' order.

`stands`, `check_all`, `to_action` and `still` serve a form's step too (`executors.nativeform`; C8.18), whose row is
`Next`, or at the form's last question the word that the dialog's version has there, `Submit` until 2.1.336 and
`Next` as 2.1.346 draws it (`claudebox.action_of`; the capture `form-last-multi-on-next` of 2026-12-16): Enter on
either opens what follows, the next question or the review, and submits nothing.

A label that holds a comma or a double quote stands as its JSON string in the review and in the result
(`claudenative.joined`). A question with a label that holds a backslash, a line's end or white space at an end is
not answered here (`shape.claudeask`): how Claude Code writes such a label was never captured. Claude Code submits
a dialog with no box checked, the result then holding the question with the empty string: the gateway never sends
Enter to a review that does not show the labels chosen, and takes no result but the one that holds exactly them.
"""
import asyncio
from dataclasses import dataclass

from agent_inbox.context import Context
from agent_inbox.executors import claudebox, native
from agent_inbox.executors.native import _GONE, _NOT_SENT, _UNCERTAIN, LOOKS_MOST, Terminal, _Stop, box_on, read_now
from agent_inbox.executors.pibox import squeezed
from agent_inbox.logrule import log_event
from agent_inbox.model import SELECT_MANY
from agent_inbox.readers import claudenative
from agent_inbox.readers.catalog import Session
from agent_inbox.shape import claudeask
from agent_inbox.shape.piask import native_id, served

# Between the two looks that must show the dialog the same before the first key (the module's step 4). The pane
# of a dialog that Escape had closed still showed it 0.8 s later (the capture run1, its last screen, read as the
# dialog of boxes whole), so one look ties no key to a dialog that is live: a digit sent after it could land in
# the session's composer.
STANDS_S = 1.5


@dataclass
class Sent:
    """What the gateway's keys have left in the dialog: the boxes last seen checked, for `boxes_left`'s line."""
    checked: int = 0


def _seen(screen: list[str] | None, asked: claudenative.Asked, index: int = 0) -> tuple[object | None, str | None]:
    """The dialog of boxes of the question `index` of `asked` that `screen`, a look's lines, shows whole (the
    module's step 2), or None with why it is not read as that: what `native.box_on` says of a look that shows
    no line of tabs, `other_box` for tabs or a question that are not this call's and for a row under the boxes
    that is not the one this question's has in the dialog as it is drawn (`claudebox.action_of`), and
    `typed_into` for a typed answer's row that is checked or holds words."""
    tabs, why = box_on(screen, claudebox.read_tabs)
    if tabs is None:
        return None, why
    if tabs.checks is None or not claudebox.headed(tabs, asked.questions):
        return None, "other_box"
    unfit = claudebox.fits_checks(tabs.checks, asked.questions[index])
    if unfit is not None:
        return None, "typed_into" if unfit == "typed" else "other_box"
    if tabs.checks.action != claudebox.action_of(asked.questions, index, tabs.checks):
        return None, "other_box"
    return tabs.checks, None


def _on_option(checks: claudebox.Checks) -> bool:
    """Whether the pointer stands on an option's row: the one place where a digit was captured toggling a box.
    Under the options are the typed answer's row, where a digit may be typed, the row with no number, and `Chat
    about this`."""
    return 1 <= (checks.highlighted() or 0) <= len(checks.rows)


async def stands(ctx: Context, session: Session, destination: str | None, terminal: Terminal,
                 asked: claudenative.Asked, index: int, first: claudebox.Checks) -> None:
    """Before the first key of an answer of boxes (the module's step 4): STANDS_S after the look that showed
    `first`, the dialog of the question `index`, a second look must show the same dialog, with no box checked and
    its pointer where it was, and the record, read after that look, the call pending still. Or stop, with nothing
    sent: what the look says of a dialog that is gone, `boxes_checked`, `dialog_moved`, `no_record`, or the call
    gone."""
    await asyncio.sleep(STANDS_S)
    checks, why = _seen(await terminal.look(), asked, index)
    if checks is None:
        raise _Stop(_NOT_SENT, why)
    if checks.checked():
        raise _Stop(_NOT_SENT, "boxes_checked")
    if checks != first:
        raise _Stop(_NOT_SENT, "dialog_moved")
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    if reading.state != "pending" or reading.asked.call_id != asked.call_id:
        raise _Stop(_GONE)


async def to_options(terminal: Terminal, asked: claudenative.Asked, index: int,
                     checks: claudebox.Checks) -> claudebox.Checks:
    """Bring the pointer up to an option's row, where `checks` shows it under them (the module's step 5): by Up,
    a row a key, from `Chat about this` to the row with no number, from that to the typed answer's row, from that
    to the last option, as the captures show Up moving; after each the dialog must show the pointer on the row
    meant and no box checked, within LOOKS_MOST looks. Or stop: no digit is sent, and no box was checked by the
    gateway (`arrow_stuck`, `arrow_sent`, `boxes_checked`). No Up is sent while the pointer stands on an
    option's row, the first among them, from which Up goes round to a row under the options (the captures of
    2026-12-09, and `up-on-first` of 2026-12-16 for the dialog of one choice)."""
    rows = [len(checks.rows), checks.typed, claudebox.ACTION, checks.chat]
    while not _on_option(checks):
        to = rows[rows.index(checks.highlighted()) - 1]
        screen = await terminal.arrow("Up")
        seen = None
        for look in range(LOOKS_MOST):
            if look:
                await asyncio.sleep(native.SETTLE_S)
                screen = await terminal.look()
            seen, _ = _seen(screen, asked, index)
            if seen is not None and (seen.checked() or seen.highlighted() == to):
                break
        if seen is None:
            raise _Stop(_NOT_SENT, "arrow_sent")
        if seen.checked():
            raise _Stop(_NOT_SENT, "boxes_checked")
        if seen.highlighted() != to:
            raise _Stop(_NOT_SENT, "arrow_stuck")
        checks = seen
    return checks


async def toggle(terminal: Terminal, asked: claudenative.Asked, index: int, number: int, before: tuple[int, ...],
                 sent: Sent) -> claudebox.Checks:
    """Send the digit of the option `number` of the question `index`, and see its box and no other turn: within
    LOOKS_MOST looks SETTLE_S apart the dialog must show exactly the options of `before` and that one checked,
    and the pointer on an option's row still, where the next digit may be sent. Or stop (the module's "A stop
    after a key"). Whoever calls it has seen the pointer on an option's row."""
    screen = await terminal.digit(str(number))
    wanted, checks = tuple(sorted({*before, number})), None
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        checks, _ = _seen(screen, asked, index)
        if checks is not None:
            sent.checked = len(checks.checked())
            if checks.checked() == wanted and _on_option(checks):
                return checks
    raise _Stop(_NOT_SENT, "box_unseen" if checks is None else "boxes_left")


async def to_action(terminal: Terminal, asked: claudenative.Asked, index: int, checks: claudebox.Checks,
                    wanted: tuple[int, ...], sent: Sent) -> claudebox.Checks:
    """Bring the pointer to the row that submits or goes on, from the option's row where `checks` shows it: by
    Down, a row a key, through the options and the typed answer's row. After each key the dialog must show the
    pointer on the row meant and the boxes of `wanted` checked still, within LOOKS_MOST looks. Or stop (the
    module's "A stop after a key"). The rows are eleven at the most, so the arrows are ten."""
    rows = [*range(1, checks.typed + 1), claudebox.ACTION]
    while checks.highlighted() != claudebox.ACTION:
        to = rows[rows.index(checks.highlighted()) + 1]
        screen = await terminal.arrow("Down")
        seen = None
        for look in range(LOOKS_MOST):
            if look:
                await asyncio.sleep(native.SETTLE_S)
                screen = await terminal.look()
            seen, _ = _seen(screen, asked, index)
            if seen is not None:
                sent.checked = len(seen.checked())
                if seen.checked() != wanted or seen.highlighted() == to:
                    break
        if seen is None or seen.checked() != wanted or seen.highlighted() != to:
            raise _Stop(_NOT_SENT, "box_unseen" if seen is None else "boxes_left")
        checks = seen
    return checks


async def check_all(terminal: Terminal, asked: claudenative.Asked, index: int, wanted: tuple[int, ...],
                    sent: Sent, checks: claudebox.Checks) -> claudebox.Checks:
    """From `checks`, the dialog as the look before the first key showed it: bring the pointer to an option's
    row where it is not on one (`to_options`), toggle each option of `wanted`, ascending, by its digit, each seen
    (`toggle`), and then look once more at the dialog whole: exactly those boxes are checked, the pointer on an
    option's row still (the module's steps 5 and 6). The dialog as that look shows it, or stop (the module's "A
    stop after a key")."""
    await to_options(terminal, asked, index, checks)
    for done, number in enumerate(wanted):
        await toggle(terminal, asked, index, number, wanted[:done], sent)
    checks, _ = _seen(await terminal.look(), asked, index)
    if checks is None:
        raise _Stop(_NOT_SENT, "box_unseen")
    sent.checked = len(checks.checked())
    if checks.checked() != wanted or not _on_option(checks):
        raise _Stop(_NOT_SENT, "boxes_left")
    return checks


def _shown(item: dict, session: Session, asked: object, wanted: tuple[int, ...]) -> bool:
    """Whether `asked`, the session's pending call, is the question of boxes that `item` shows, one that the
    inbox answers, with an option under each number of `wanted`."""
    if not isinstance(asked, claudenative.Asked) or asked.screen or len(asked.questions) != 1 \
            or not asked.questions[0].multiple or claudeask.answerable(session, asked) is not None:
        return False
    only, shown = asked.questions[0], [option["label"] for option in item["options"]]
    return (item.get("select") == SELECT_MANY and item["form"] is None and len(only.options) == len(shown)
            and max(wanted) <= len(shown) and served(only.question) == item["ask"]
            and all(served(label) == text for (label, _), text in zip(only.options, shown)))


async def _standing(ctx: Context, item: dict, session: Session, destination: str | None,
                    wanted: tuple[int, ...]) -> claudenative.Asked:
    """The item's call as the session's record now holds it, pending (the module's step 1); or the stop."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    if reading.state != "pending" or native_id(session.id, reading.asked.call_id) != item["id"]:
        raise _Stop(_GONE)
    if not _shown(item, session, reading.asked, wanted):
        raise _Stop(_NOT_SENT, "changed")
    return reading.asked


async def still(ctx: Context, session: Session, destination: str | None, asked: claudenative.Asked) -> None:
    """Before an Enter, after keys of the gateway's: the record must show this call pending still, which a
    screen cannot say of the same question asked again. A call that it shows pending no more is gone, answered
    or dismissed at the terminal; a record that cannot be read leaves the boxes as they are (`boxes_left`)."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "boxes_left")
    if reading.state != "pending" or reading.asked.call_id != asked.call_id:
        raise _Stop(_GONE)


async def _reviewed(terminal: Terminal, asked: claudenative.Asked, answer: str) -> bool:
    """After Enter on `Submit`: whether the review stands with this call's one question, `answer` as its answer
    and the pointer on `Submit answers`, within LOOKS_MOST looks SETTLE_S apart (the module's step 8). False
    where the last look could not be read as the line of tabs at all, so that what the Enter did is not known;
    and the stop where it shows the review otherwise, or the dialog still."""
    question, tabs = asked.questions[0], None
    for _ in range(LOOKS_MOST):
        await asyncio.sleep(native.SETTLE_S)
        tabs, _ = box_on(await terminal.look(), claudebox.read_tabs)
        if tabs is not None and tabs.review is not None and claudebox.headed(tabs, asked.questions) \
                and len(tabs.review) == 1 and claudebox.asks(tabs, 0, question) \
                and tabs.review[0][1] == squeezed(answer) and tabs.submit == 1:
            return True
    if tabs is None:
        return False
    raise _Stop(_NOT_SENT, "boxes_left")


def _said(lines: list, asked: claudenative.Asked, answer: str) -> bool | None:
    """Whether the transcript's `lines` hold the call's result and it gives the call's one question `answer`, the
    labels chosen joined in their order, and nothing else, with no error; None while they hold none."""
    result = claudenative.result_of(lines, asked.call_id)
    if result is None:
        return None
    return result["answers"] == {asked.questions[0].question: answer} and not result["error"]


async def send_choices(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                       destination: str | None) -> dict:
    """Carry `answer`, the options that John checked of the item `item`, whose question takes several (its
    `choices`), to the dialog of boxes of `session` (the module's docstring), and return the receipt that the
    answer then has. `terminal` and `destination` are the native executor's, which checked the item, the keys and
    the session before it handed the answer over."""
    item_id, sent, called = item["id"], Sent(), False
    wanted = tuple(int(key) for key in answer["choices"])
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            asked = await _standing(ctx, item, session, destination, wanted)
            checks, why = _seen(await terminal.look(), asked)
            if checks is None:
                raise _Stop(_NOT_SENT, why)
            if checks.checked():
                raise _Stop(_NOT_SENT, "boxes_checked")
            await stands(ctx, session, destination, terminal, asked, 0, checks)
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called = True
            checks = await check_all(terminal, asked, 0, wanted, sent, checks)
            checks = await to_action(terminal, asked, 0, checks, wanted, sent)
            await still(ctx, session, destination, asked)
            await terminal.enter()  # on `Submit`, seen under the pointer: it opens the review and submits nothing
            said = claudebox.joined(asked.questions[0].options[number - 1][0] for number in wanted)
            outcome = _UNCERTAIN
            if checks.submits:  # but as 2.1.346 draws the dialog that Enter answered the call: no review follows
                outcome = await native._confirmed(ctx, session, destination, asked, said, _said)
            elif await _reviewed(terminal, asked, said):
                await still(ctx, session, destination, asked)
                await terminal.enter()
                outcome = await native._confirmed(ctx, session, destination, asked, said, _said)
    except _Stop as stop:
        why = stop.why  # after a key of the gateway's, every stop that sent nothing more is `boxes_left` or `box_unseen`
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  digits=terminal.digits, arrows=terminal.arrows)
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why,
                             pointer=sent.checked if why == "boxes_left" else None,
                             digits=terminal.digits if called else None, arrows=terminal.arrows)
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=terminal.digits,
                         arrows=terminal.arrows)
