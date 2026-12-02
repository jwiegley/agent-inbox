"""The native executor for a question read from the terminal's screen (the contracts' C8.20): John's answer to a
Code Mode Claude session's dialog, whose transcript holds no `AskUserQuestion` line until the dialog is answered.

Such a session makes the call from a script (`readers.claudenative.Dispatch`), so the item's words are what the
dialog drew, read by the background reader at two looks a round apart and held to the script's own code
(`readers.pinative.PiNative._screened`). The item says so on its face. Its answer is given by the arrows and Enter
of a Claude dialog of one question (`executors.native`, C8.16), with the transcript's part taken by what a Code Mode
transcript does hold:

1. **The transcript is read afresh**: it must still show the script that asks, unfinished, with as many answers
   gained as when the item was made, the item's id being made of the script's call and the dialog's number. A
   transcript that shows it no more ends the answer as `changed`, the item `Answered at the terminal`.
2. **The terminal is looked at**, and the dialog read as it is drawn. The script's code must hold its question,
   its header and every label, white space apart (`claudenative.witnessed`; `changed` where it does not), and it
   must be the item's own question with the item's own options, in order (`other_box`).
3. **The pointer is walked to the option by Down and Up**, seen after each, and where it stands there already is
   seen to move away and back. No digit is ever sent.
4. **The transcript is read again before Enter**: the same script, the same count of answers. Then Enter.
5. **The transcript's after-the-fact line confirms it, and nothing else does**: the virtual result that it gains,
   the next after those counted, must hold this question with the option's label and nothing else. That is
   `recorded`, the item `answered`. Any other, or none in time: `uncertain`.

What is weaker here than for a call that the transcript holds: the words are a terminal's drawing, so a wrapped
line's spacing is inferred and a label long enough to wrap cannot be told from a description, which the script's
code is the second witness against; there is no call id before the answer, so a dialog is known by its script and
its place in it; and that a dialog is open at all is known from the screen. So this executor refuses what it
cannot hold to both witnesses, and never types: a typed answer is not taken for such an item.
"""
from agent_inbox.context import Context
from agent_inbox.executors import claudebox, native
from agent_inbox.executors.native import _GONE, _NOT_SENT, Terminal, _Stop, box_on, read_now
from agent_inbox.executors.pibox import squeezed
from agent_inbox.logrule import log_event
from agent_inbox.readers import claudenative
from agent_inbox.readers.catalog import Session
from agent_inbox.shape import claudeask
from agent_inbox.shape.piask import native_id, served


async def _gate(ctx: Context, item: dict, session: Session, destination: str | None) -> object:
    """The script that asks, as the session's transcript shows it now, where the dialog that it may have open is
    the item's own, by the script's call and the answers gained since (the module's step 1); or the stop: `gone`
    where the transcript shows no such script, or another dialog's turn, and `not_sent` where it cannot be read."""
    reading, _ = await read_now(ctx, session, destination)
    dispatch = reading.dispatch
    if dispatch is None and reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    if dispatch is None or reading.state == "pending" or native_id(
            session.id, f"{dispatch.call_id}{claudenative.SCREEN_MARK}{dispatch.answered + 1}") != item["id"]:
        raise _Stop(_GONE)
    return dispatch


def _shown(item: dict, session: Session, question: claudenative.Question, number: int) -> bool:
    """Whether `question`, as the screen draws it, is the question that `item` shows, one that the inbox answers,
    with an option under the number `number`."""
    asked = claudenative.Asked(item["native"]["tool_use_id"], None, (question,), screen=True)
    shown = [option["label"] for option in item["options"]]
    return (claudeask.answerable(session, asked) is None and len(question.options) == len(shown)
            and number <= len(shown) and served(question.question) == item["ask"]
            and all(served(label) == text for (label, _), text in zip(question.options, shown)))


def _said(lines: list, asked: tuple, wanted: int) -> bool | None:
    """Whether the transcript's `lines` hold the answer that this dialog's Enter made, and it is the option
    `wanted` of this question and nothing else: the virtual result after those that the script had gained
    (`claudenative.virtual_answers`), its one question this one by its words, its answers that question's alone
    with the option's label. None while the transcript holds no such result."""
    dispatch, question = asked
    gained = claudenative.virtual_answers(lines, dispatch.call_id)
    if len(gained) <= dispatch.answered:
        return None
    result = gained[dispatch.answered]
    questions = [one.get("question") for one in result["questions"] if isinstance(one, dict)]
    return (len(questions) == 1 and isinstance(questions[0], str)
            and squeezed(questions[0]) == squeezed(question.question)
            and result["answers"] == {questions[0]: question.options[wanted - 1][0]})


class _Witness:
    """What `native._confirmed` asks of a way: what the record says came of the call."""
    said = staticmethod(_said)


async def send_choice(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                      destination: str | None) -> dict:
    """Carry `answer`, John's choice of an option of the item `item`, whose question was read from the screen of
    the Code Mode session `session`, to its dialog (the module's docstring), and return the receipt that the
    answer then has."""
    way, item_id = native._CLAUDE, item["id"]
    called, stood, wanted = False, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            dispatch = await _gate(ctx, item, session, destination)
            box, why = box_on(await terminal.look(), claudebox.read_box)
            if box is None:
                raise _Stop(_NOT_SENT, why)
            question = claudebox.asked_on(box)
            if question is None or claudebox.fits(box, question) is not None:
                raise _Stop(_NOT_SENT, "typed_into" if box.typed_text is not None else "other_box")
            if not claudenative.witnessed(dispatch.code, question):
                raise _Stop(_NOT_SENT, "changed")
            if not _shown(item, session, question, int(answer["choice"])):
                raise _Stop(_NOT_SENT, "other_box")
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called, stood, wanted = True, box.highlighted(), int(answer["choice"])
            await native.walk(terminal, question, wanted, stood, claudebox.read_box)
            # The screen cannot tell this dialog from the script's next one: the transcript's count can.
            try:
                again = await _gate(ctx, item, session, destination)
            except _Stop:
                raise _Stop(_NOT_SENT, way.blind) from None
            if again != dispatch:
                raise _Stop(_NOT_SENT, way.blind)
            await terminal.enter()
            outcome = await native._confirmed(ctx, session, destination, (dispatch, question), wanted, _Witness)
    except _Stop as stop:
        why, pointer = stop.why, None
        if terminal.arrows and stop.outcome == _NOT_SENT and terminal.pointer not in way.unnamed(stood, wanted):
            why, pointer = way.moved, terminal.pointer
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  arrows=terminal.arrows)
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if called else None, arrows=terminal.arrows)
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=terminal.digits,
                         arrows=terminal.arrows)
