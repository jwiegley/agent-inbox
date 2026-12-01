"""The native executor for a call of several questions (the contracts' C8.18; John's word of 2026-11-30): John's
answers to a Claude session's `AskUserQuestion` call of two to four questions, or to a Pi session's batch, given in
the session's own dialog by the gateway itself, one question a tap.

The item is a form (`shape.piask.shape_form`): at each step it shows one question with its options, and at the
last the review with one option, `Submit answers`. Where the dialog stands is kept in the store (`formsteps`),
since the session's record says only that the call is pending. Each tap is one answer of the app's, held, signed,
audited and settled as the answer to a call of one question is (`executors.native`, whose steps these are), under
the session's lock:

1. **The record is read afresh.** The call must be pending still, and the item must be what the record and the
   kept step shape now (`_standing`): the same question, the same options, the same step.
2. **The terminal is looked at**, and the dialog read as the tool draws it: Claude Code's line of tabs with the tab
   that is shown, or its review (`claudebox.read_tabs`); pi-ask-user's frame with its page or its review
   (`pibox.read_batch`). A screen that shows no such dialog of this call's questions sends nothing.
3. **The dialog must stand where the item does.** Where it shows another question, or the review, or a review
   with other answers than the item showed, nothing is sent: the kept step is put where the dialog is, with
   the answers that the screen shows, the item is written anew there, and the answer says so (`other_step`).
   John then answers what he sees. A review that shows an answer which is no option of its question, a typed
   answer or a question skipped, is left to the terminal (`at_terminal`).
4. **A question's step** moves the pointer to the option and sees it there, as in a dialog of one question: by
   arrows in Claude Code's, never a digit, which there chooses and submits at once; by the option's digit in
   pi-ask-user's. The record is read again, and then Enter. Enter there submits nothing: it records the choice
   and shows the next question, or the review. So the proof is the screen's: within LOOKS_MOST looks the question's
   tab must be ticked and another step shown. That is `chosen`: the receipt `sent`, `chosen`, with C11.2's
   `Chosen {n} of {m}`, the item back `open` at the step that the dialog now shows, and where that is the review,
   with every answer as the review shows it. Anything else after Enter is `uncertain`.
5. **The review's step** submits. In Claude Code's review the pointer must be on `Submit answers`, and is seen to
   move first: Down to `Cancel` and Up again, so that a frame which no longer answers gets no Enter; a stop
   between the two says that the pointer was left on row 2. pi-ask-user's review has no pointer, and takes Enter
   alone, only while it shows every question answered. The record is read again, then Enter.
6. **The record confirms the submit, never the screen**: the call's result must hold every question with the
   option that the review showed for it and nothing else (`toolUseResult.answers`; pi-ask-user's
   `details.answers`, a selection each). That is `recorded`, the item `answered`. Any other result, or none in
   time, is `uncertain`.

Never sent: a digit to Claude Code's dialog, Tab or an arrow between tabs, Escape, Ctrl-C, Enter on `Cancel`, or
Enter on a Pi review that would submit with a question skipped. A dialog half answered and then left is as it
would be at the terminal: the session waits on it.

The audit's records are the native executor's own, `native-answer`, with the step answered (`step`).
"""
import asyncio
import dataclasses
from collections.abc import Callable
from dataclasses import dataclass

from agent_inbox import piasks
from agent_inbox.context import Context
from agent_inbox.executors import claudebox, native, pibox
from agent_inbox.executors.native import (_CHOSEN, _GONE, _NOT_SENT, _UNCERTAIN, ARROWS_MOST, LOOKS_MOST, Terminal,
                                          _Stop, box_on, read_now)
from agent_inbox.logrule import log_event
from agent_inbox.formsteps import Progress, fit, read_forms
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.shape import claudeask, piask
from agent_inbox.shape.piask import native_id


@dataclass(frozen=True)
class Seen:
    """What a look shows of a call's dialog of several questions: `answered`, whether each question is, as its tab
    or its title's mark says; `at`, the question whose tab or page is shown, from 0, None for the review and for
    what cannot be told; `box`, that question's box; `unfit`, why no key may be sent to what is shown, None where
    one may; `on_review`, whether the review is shown, with `review`, the label of the option that it shows for
    each question, None where it cannot be read so, and `submit`, the row that its pointer is on, 1 for the row
    that submits."""
    answered: tuple[bool, ...]
    at: int | None = None
    box: object | None = None
    unfit: str | None = None
    on_review: bool = False
    review: tuple[str, ...] | None = None
    submit: int | None = None


class _Moved(Exception):
    """The dialog stands elsewhere than the item: nothing is sent, and `progress` is where it stands."""

    def __init__(self, progress: Progress) -> None:
        super().__init__("moved")
        self.progress = progress


# Claude Code's dialog.

def _claude_seen(lines: list[str], asked: claudenative.Asked) -> Seen | None:
    tabs = claudebox.read_tabs(lines)
    if tabs is None:
        return None
    answered = tuple(ticked for _, ticked in tabs.headers)
    if not claudebox.headed(tabs, asked.questions):
        return Seen(answered, unfit="other_box")
    if tabs.review is not None:
        return Seen(answered, on_review=True, review=claudebox.reviewed(tabs, asked.questions), submit=tabs.submit)
    at = claudebox.shown_tab(tabs, asked.questions)
    if at is None:
        return Seen(answered, unfit="other_box")
    box = dataclasses.replace(tabs.box, header=claudebox.squeezed(asked.questions[at].header or ""))
    return Seen(answered, at, box, None if claudebox.fits(box, asked.questions[at]) is None else "other_box")


def _claude_tab(lines: list[str], asked: claudenative.Asked, index: int) -> claudebox.Box | None:
    """The dialog of the question `index` where the screen shows its tab, read as a dialog of one question is."""
    seen = _claude_seen(lines, asked)
    return seen.box if seen is not None and seen.at == index else None


async def _claude_point(terminal: Terminal, asked: claudenative.Asked, index: int, wanted: int,
                        stood: int | None) -> None:
    await native.walk(terminal, asked.questions[index], wanted, stood,
                      lambda lines: _claude_tab(lines, asked, index))


async def _claude_prove(terminal: Terminal, asked: claudenative.Asked, seen: Seen,
                        answers: tuple[str | None, ...]) -> None:
    """Bring the review's pointer to `Submit answers` and see it MOVE there: from that row, Down to `Cancel` and
    Up again; from `Cancel`, Up. Or stop `not_sent` (`_review_step`)."""
    at = seen.submit
    if at is None:
        raise _Stop(_NOT_SENT, "other_box")
    if at == 1:
        at = await _review_step(terminal, asked, answers, "Down", 2)
    if at != 1:
        await _review_step(terminal, asked, answers, "Up", 1)


async def _review_step(terminal: Terminal, asked: claudenative.Asked, answers: tuple[str | None, ...], key: str,
                       to: int) -> int:
    """Send the arrow `key`, and see the review's pointer on the row `to`, the review still showing `answers`,
    within LOOKS_MOST looks SETTLE_S apart; or stop `not_sent`, `arrow_stuck` where the review stands and its
    pointer is elsewhere, `arrow_sent` where it does not or could not be looked at."""
    if terminal.arrows >= ARROWS_MOST:
        raise _Stop(_NOT_SENT, "arrow_stuck")
    screen = await terminal.arrow(key)
    stands = False
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        seen, _ = box_on(screen, lambda lines: _claude_seen(lines, asked))
        stands = seen is not None and seen.on_review and seen.review == answers
        if stands:
            terminal.pointer = seen.submit
            if seen.submit == to:
                return to
    raise _Stop(_NOT_SENT, "arrow_stuck" if stands else "arrow_sent")


def _claude_said(lines: list, asked: claudenative.Asked, answers: tuple[str, ...]) -> bool | None:
    """Whether the transcript's `lines` hold the call's result and it gives every question the label in `answers`
    and nothing else, with no error; None while they hold none."""
    result = claudenative.result_of(lines, asked.call_id)
    if result is None:
        return None
    wanted = {question.question: label for question, label in zip(asked.questions, answers)}
    return result["answers"] == wanted and not result["error"]


# pi-ask-user's batch.

def _page(asked: pinative.Asked, index: int) -> pinative.Asked:
    """The question `index` of a batch as a call of one question, for the box of its page."""
    question, context, options = asked.batch[index]
    return pinative.Asked(asked.call_id, asked.asked_at, question, context, options)


def _pi_seen(lines: list[str], asked: pinative.Asked) -> Seen | None:
    batch = pibox.read_batch(lines)
    if batch is None:
        return None
    if len(batch.answered) != len(asked.batch):
        return Seen(batch.answered, unfit="other_box")
    if batch.page is None:
        return Seen(batch.answered, on_review=True, review=pibox.reviewed(batch, asked.batch), submit=1)
    unfit = "other_box" if batch.box is None else pibox.fits(batch.box, _page(asked, batch.page))
    return Seen(batch.answered, batch.page, batch.box,
                None if unfit is None else "typed_into" if unfit in ("filter", "comment") else "other_box")


def _pi_tab(lines: list[str], asked: pinative.Asked, index: int) -> pibox.Box | None:
    """The box of the page of the question `index`, where the screen shows that page of this call's batch."""
    batch = pibox.read_batch(lines)
    return batch.box if batch is not None and batch.page == index and len(batch.answered) == len(asked.batch) \
        else None


async def _pi_point(terminal: Terminal, asked: pinative.Asked, index: int, wanted: int, stood: int | None) -> None:
    await native._choose(terminal, _page(asked, index), wanted, stood, lambda lines: _pi_tab(lines, asked, index))


async def _pi_prove(terminal: Terminal, asked: pinative.Asked, seen: Seen, answers: tuple[str | None, ...]) -> None:
    """pi-ask-user's review has no pointer to move: it takes Enter alone, while it shows every question answered,
    which the look that read it has seen."""


def _pi_said(lines: list, asked: pinative.Asked, answers: tuple[str, ...]) -> bool | None:
    """Whether the file's `lines` hold the call's result and it gives every question the one title in `answers`,
    a selection each and nothing else, not cancelled; None while they hold none."""
    result = pinative.batch_result_of(lines, asked.call_id)
    if result is None:
        return None
    return result["answers"] == tuple((title,) for title in answers) and result["cancelled"] is False


@dataclass(frozen=True)
class _Form:
    """How one tool's dialog of several questions is answered: `kind`, the type of its calls; `ready`, whether a
    call is one answered so; `labels`, each question's options' labels as the record names them; `seen`, what a
    look shows; `point`, the keys that bring the pointer to an option of the question shown; `prove`, those of
    the review before its Enter; `said`, what the record says came of the call; and `way`, the tool's lines of a
    stop (`native._Way`)."""
    kind: type
    ready: Callable
    labels: Callable
    seen: Callable
    point: Callable
    prove: Callable
    said: Callable
    way: native._Way


_CLAUDE = _Form(claudenative.Asked, claudeask.as_form,
                lambda asked: [[label for label, _ in question.options] for question in asked.questions],
                _claude_seen, _claude_point, _claude_prove, _claude_said, native._CLAUDE)
_PI = _Form(pinative.Asked, piask.as_form,
            lambda asked: [[title for title, _ in options] for _, _, options in asked.batch],
            _pi_seen, _pi_point, _pi_prove, _pi_said, native._PI)


# The step.

def _same(item: dict, shaped: dict) -> bool:
    """Whether `item` is the item that the record and the kept step shape now, in all that John chose by."""
    def rows(one: dict) -> list:
        return [(option["key"], option["label"], option["enabled"]) for option in one["options"]]
    return (item["ask"], item["form"], rows(item), item["marks"]["needs_pane"]) == (
        shaped["ask"], shaped["form"], rows(shaped), None)


def _shaper(ctx: Context, session: Session, asked: object, progress: Progress) -> dict:
    return piasks.shaped(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now(),
                         progress=progress)


async def _standing(ctx: Context, item: dict, session: Session, destination: str | None, answer: dict,
                    form: _Form) -> tuple[object, Progress]:
    """The item's call as the session's record now holds it, pending, and the step that the store keeps for it
    (the module's step 1); or the stop: `gone` where the record shows it pending no more, and `not_sent` where
    the record cannot be read, or the item is not what the call and the kept step shape now, with an enabled
    option under John's key."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    if reading.state != "pending" or native_id(session.id, reading.asked.call_id) != item["id"]:
        raise _Stop(_GONE)
    asked = reading.asked
    if not isinstance(asked, form.kind) or not form.ready(asked):
        raise _Stop(_NOT_SENT, "changed")
    progress = fit(read_forms(ctx.db).get(item["id"]), len(form.labels(asked)))
    shaped = _shaper(ctx, session, asked, progress)
    if not _same(item, shaped) or not any(option["key"] == answer["choice"] and option["enabled"]
                                          for option in shaped["options"]):
        raise _Stop(_NOT_SENT, "changed")
    return asked, progress


def _synced(progress: Progress, seen: Seen, count: int) -> Progress:
    """The kept step put where the dialog stands, as `seen` shows it: at the review, with the answers that it
    shows where it can be read; at a question, with each answer kept that the dialog still shows answered."""
    if seen.on_review:
        return Progress(count + 1, progress.answers if seen.review is None else seen.review)
    return Progress(seen.at + 1, tuple(kept if done else None for kept, done in zip(progress.answers, seen.answered)))


async def _still(ctx: Context, session: Session, destination: str | None, asked: object, terminal: Terminal,
                 form: _Form) -> None:
    """Before Enter: the record must show this call pending still, since a screen cannot tell this call's dialog
    from the same questions asked again. Or stop `not_sent`, with the tool's line of a stop after its keys where
    any was sent, and else `no_record`."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state != "pending" or reading.asked.call_id != asked.call_id:
        raise _Stop(_NOT_SENT, form.way.blind if terminal.digits + terminal.arrows else "no_record")


async def _advanced(terminal: Terminal, form: _Form, asked: object, index: int) -> Seen | None:
    """After Enter on an option of the question `index`: what the screen shows once that question is ticked and
    another step is shown, within LOOKS_MOST looks SETTLE_S apart; None where it never shows that."""
    for _ in range(LOOKS_MOST):
        await asyncio.sleep(native.SETTLE_S)
        seen, _ = box_on(await terminal.look(), lambda lines: form.seen(lines, asked))
        if seen is not None and len(seen.answered) > index and seen.answered[index] \
                and (seen.on_review or (seen.at is not None and seen.at != index)):
            return seen
    return None


async def send_step(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                    destination: str | None) -> dict:
    """Carry `answer`, John's tap on one step of the form `item`, to the dialog of `session` (the module's
    docstring), and return the receipt that the answer then has. `terminal` and `destination` are the native
    executor's, which checked the item, the choice and the session before it handed the answer over."""
    form = _CLAUDE if session.tool == "claude" else _PI
    way, item_id = form.way, item["id"]
    called, stood, wanted, asked, counted = False, None, None, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            asked, progress = await _standing(ctx, item, session, destination, answer, form)
            labels = form.labels(asked)
            count = len(labels)
            counted = (progress.step, count)
            seen, why = box_on(await terminal.look(), lambda lines: form.seen(lines, asked))
            if seen is None:
                raise _Stop(_NOT_SENT, why)
            if not seen.on_review and seen.at is None:
                raise _Stop(_NOT_SENT, seen.unfit or "other_box")
            if (count if seen.on_review else seen.at) != progress.step - 1:
                raise _Moved(_synced(progress, seen, count))
            review = progress.step == count + 1
            if review and seen.review is None:
                raise _Stop(_NOT_SENT, "at_terminal")
            if review and seen.review != progress.answers:
                raise _Moved(_synced(progress, seen, count))
            if not review and seen.unfit is not None:
                raise _Stop(_NOT_SENT, seen.unfit)
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, wanted = True, int(answer["choice"])
            if review:
                stood = seen.submit
                await form.prove(terminal, asked, seen, progress.answers)
                await _still(ctx, session, destination, asked, terminal, form)
                await terminal.enter()
                outcome = await native._confirmed(ctx, session, destination, asked, progress.answers, form)
                after = None
            else:
                index, stood = progress.step - 1, seen.box.highlighted()
                await form.point(terminal, asked, index, wanted, stood)
                await _still(ctx, session, destination, asked, terminal, form)
                await terminal.enter()
                shown = await _advanced(terminal, form, asked, index)
                outcome, after = _UNCERTAIN, None
                if shown is not None:
                    answers = tuple(labels[index][wanted - 1] if at == index else kept
                                    for at, kept in enumerate(progress.answers))
                    outcome, after = _CHOSEN, _synced(Progress(progress.step, answers), shown, count)
    except _Moved as moved:
        log_event("native.other_step", target=item_id, answer=answer["answer_id"], step=moved.progress.step)
        return native._write(ctx, item_id, answer, _NOT_SENT, ctx.clock.now(), why="other_step",
                             progress=moved.progress,
                             shaped=lambda: _shaper(ctx, session, asked, moved.progress))
    except _Stop as stop:
        why, pointer = stop.why, None
        # A key that moved the pointer left it on another row than the one it stood on (and, in a Pi box, than
        # the one meant): a bare Enter at the terminal would take that row, so the answer names it.
        if terminal.digits + terminal.arrows and stop.outcome == _NOT_SENT \
                and terminal.pointer not in way.unnamed(stood, wanted):
            why, pointer = way.moved, terminal.pointer
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  digits=terminal.digits, arrows=terminal.arrows)
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if called else None, arrows=way.arrows(terminal),
                             step=counted if called else None)
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=terminal.digits,
                         arrows=way.arrows(terminal), step=counted, progress=after,
                         shaped=None if after is None else lambda: _shaper(ctx, session, asked, after))
