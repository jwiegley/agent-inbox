"""The native executor for a typed answer (the contracts' C8.19; John's word of 2026-11-30): John's own words as
the answer to a session's own question of one, typed into the question's box by the gateway itself.

The item's Reply is enabled, via `native-text`, where the inbox answers the call and its box has the row of a typed
answer (`shape.piask.shape_native`): Claude Code's dialog of one question, `Type something.`, the row after the last
option (`Type something else` as 2.1.346 draws it), and pi-ask-user's box with options, whose last row it is. The
dialog of a question whose options have previews has no such row. The Reply is C3.3's own call, held, signed and undone as any; its text is the line as John
wrote it, or it is refused there (`sanitize.exact_line`). When its hold falls due, under the session's lock, the
steps are the native executor's (`executors.native`), with these for the text:

1. **The record is read afresh**, and the item must be what it shapes now, its Reply enabled.
2. **The terminal is looked at.** The box must be this question's, and its typed answer's row must hold nothing:
   a row, or an editor, that already holds words gets no key at all (`typed_into`).
3. **The typed answer's row is reached by keys that submit nothing, and seen.** In Claude Code's dialog the
   pointer is walked there by Down, a row a key, as to an option; where it stands there already, Down and Up, so
   that it is seen to move, or, where the row is the dialog's last, as Claude Code 2.1.346 draws it, Up and Down
   (`claude_to_typed`). In pi-ask-user's box the pointer is put on option 1 by its digit, as an option is
   chosen, and one Up, which wraps to the list's last row, is seen to bring it to `Type something.`; Enter there
   opens the `Custom response` editor and submits nothing, and the editor must be seen open and empty
   (`no_editor` where it is not, and `uncertain` where the record then holds a result of the call). An editor that
   stands open and empty already, as an earlier Reply left it, is used as it is.
4. **The text is typed as one literal argument** of a fixed tmux command aimed at the pane's own id, and on
   another host as a line of the step's standard input that no shell expands (`native.type_argv`, `REMOTE_TYPE`).
   Then the screen must show it: the row, under the pointer, or the editor, holding exactly the text, compared
   with white space taken out, since both wrap it at spaces.
5. **What is not seen as typed is never entered.** Where the row or editor shows a part of the text, as many
   Backspaces as the text has characters are sent at once, straight after the typing, while the cursor still
   stands at the text's end, and the row or editor must then be seen empty: `refused`, `draft_mismatch`, C11.2's
   `Not sent: the typed text did not match; nothing entered`. Where it shows NOTHING of the text after the
   keys, nothing was seen taken out, and the answer says that text may stand in the box (`text_left`), never
   that nothing was entered; the Backspaces follow the text only into pi-ask-user's editor, where an empty
   editor is known to take none (`_Text.wipes_empty`), and no key goes into Claude Code's row. Where it shows
   other words, cannot be read, or is not seen empty after the Backspaces, nothing more is sent, and the answer
   says that text may stand in the box (`text_left`). The pointer never leaves Claude Code's typed row between
   the typing and Enter: once it has, the cursor there stands at the text's start, and neither Backspace nor
   more text does what it should.
6. **The record is read again before Enter**; where it no longer shows the call, no Enter is sent, and the
   screen is looked at again: the text is erased as above only where that look shows this question's row or
   editor holding it still, and where the box is gone with its call, or is another's, no key goes at all
   (`text_left`). Then Enter.
7. **The record confirms it, not the screen**, with the text exactly: Claude Code's `toolUseResult.answers` holding
   the question with the text and nothing else; pi-ask-user's result of the kind `freeform`, not cancelled, its
   text `User answered: <text>`. That is `recorded`, the item `answered`, C1.5's `Answered (text)`. Any other
   result, or none in time, is `uncertain`.

Escape is never sent, so a pi-ask-user editor that a stopped Reply left open stays open, empty: the next Reply
uses it, and an option tapped meanwhile is told that the question is not on the screen. The audit's records are
the native executor's, with the count of characters typed and of Backspaces sent, and never a word of the text.

**A Pi question with no options** (CC-166; John's J189) has no box of pi-ask-user's: it is asked in Pi's own
input form (`pibox.read_input`), whose one line is the answer, open from the first. The steps are the same, with
these differences. Step 2: the form must be on the screen from its first rule to its line of keys (its second
rule may be cut off, as Pi's full screen cuts one; CC-183) and the words over its line the call's question
and context, all of them and nothing else (`other_box` where they are another's), and its line must show
nothing. Step 3 falls away: no key is sent before the text. Step 4: the line never wraps and shows a long text's
end alone, so a text that it does not show whole is typed in parts, each no longer than half of what the line
shows and none ending in a space, and after each part the line must show exactly the end of all that was typed
so far, which the part and the join with what was seen before it are both in; no more than PARTS_MOST parts, and
a text that would need more in the pane as it is gets no key (`at_terminal`). Step 5: the line shows what was
typed so far as it should, or it is erased, by as many Backspaces as characters were typed, where the line shows
a part of them, and nothing more is typed. Step 6 the same; a call that the record shows over leaves `gone`, and
a record that cannot be read `no_record`, once the text is seen erased. Enter on this form's EMPTY line would
cancel the question, and so would Escape: neither is ever sent, Enter only after the text was seen.

A question of a call of several takes his words by the same steps, read on its own tab or page, and the dialog
then goes on to its next question (`executors.nativeform`, "A typed answer on a step"; C8.18): `_typed` and
`_erased` here are what it types and takes out with.

**An option's tap at the editor** (CC-196; John's J237). Where pi-ask-user's box stands at its editor of a typed
answer, empty, no list is on the screen to choose from, and Escape, which would bring it back, is never sent. The
item then says that a tap on an option is typed (`options_via`, `shape.piask.shape_native`), and such a tap is
carried as his typed answer, that option's label, by the steps above: the agent receives words, and no selection.
`send_tap` is the applier's executor of every answer to a session's own question. For a lone tap on an option of
an item that says so, enabled and with a label that is typed whole (`shape.piask.types_whole`), it looks at the
pane once, by a command that sends no key, before the native executor has the answer: where that look shows the
question's editor, empty, still, the answer goes on with the label as its text; where it read the pane and shows
anything else, the list come back among it, the answer goes on as the choice it is, and at the list is the
selection, sent by its digit. The look chooses the path and proves nothing: each path makes its own proofs
afterwards, under the session's lock. A look that read no pane chooses none (CC-203): one that failed, was cut
off at its bound or shows a dead pane, a pane scrolled back, and anything that raised while the path was
chosen. No key is sent then, by either path: the choice's own look, a moment on, might find the editor, and
would end the tap `at_editor`, which is tried no more. The answer is kept, `unbegun`, or `scrolled` for a pane
scrolled back, and at its next try is looked at again (C8.21); the log says `native.tap_unread`. For an answer
that is typed the steps differ in this alone: step 3 opens no editor. A tap whose text path finds the box no
longer at its editor, the list having come back between the two looks, sends no key (`unbegun`, or what the
look says is there instead), is kept, and at its next try is looked at again. An editor that holds words takes
nothing (`typed_into`), as for a Reply. An item that does not say so, a box at its list as the reader last saw
it, is looked at for no path and held by no failure of one: its tap is the native executor's as it ever was,
and one that finds the editor is told `at_editor`.
"""
import asyncio
import dataclasses
from collections.abc import Callable
from dataclasses import dataclass

from agent_inbox import piasks
from agent_inbox.context import Context
from agent_inbox.executors import claudebox, native, pibox
from agent_inbox.executors.native import (_GONE, _MISMATCH, _NOT_SENT, _UNCERTAIN, LOOKS_MOST, Terminal, _Stop,
                                          box_on, read_now)
from agent_inbox.executors.pibox import line_shows, squeezed
from agent_inbox.logrule import log_event
from agent_inbox.model import SELECT_MANY, broker_owned
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.shape import claudeask, piask, wardenhold
from agent_inbox.shape.piask import NATIVE_TEXT, native_id

_WALKED = ("arrow_stuck", "arrow_sent", "wrong_row", "digit_typed")  # the stops that a key of the walk may name


class _Done(Exception):
    """The answer ends here with an outcome that is no stop of the walk's: `outcome`."""

    def __init__(self, outcome: str) -> None:
        super().__init__(outcome)
        self.outcome = outcome


# Claude Code's dialog.

def _claude_box(screen: list[str] | None, asked: claudenative.Asked) -> tuple[claudebox.Box | None, str | None]:
    """The dialog of the call's one question on `screen`, whatever its typed answer's row holds; or why there is
    none to type into."""
    box, why = box_on(screen, claudebox.read_box)
    if box is None:
        return None, why
    unfit = claudebox.fits(dataclasses.replace(box, typed_text=None), asked.questions[0])
    return (box, None) if unfit is None else (None, "other_box")


async def _claude_reach(terminal: Terminal, asked: claudenative.Asked, screen: list[str] | None) -> int | None:
    """Bring the pointer to the typed answer's row of the dialog that `screen` shows, empty, and see it there
    (`native.walk`); the row that the pointer stood on is returned. Or stop `not_sent`, with nothing typed."""
    box, why = _claude_box(screen, asked)
    if box is None:
        raise _Stop(_NOT_SENT, why)
    if box.typed is None:
        raise _Stop(_NOT_SENT, "at_terminal")
    if box.typed_text is not None:
        raise _Stop(_NOT_SENT, "typed_into")
    await claude_to_typed(terminal, asked.questions[0], box, claudebox.read_box)
    return box.highlighted()


async def claude_to_typed(terminal: Terminal, question: claudenative.Question, box: claudebox.Box, read) -> None:
    """Bring the pointer of Claude Code's dialog `box`, of `question`, which `read` reads of a screen's lines, to
    its typed answer's row, and see it move there (`native.walk`). Where it stands on that row already and the
    row is the dialog's last, as Claude Code 2.1.346 draws it with no `Chat about this` under it (`Box.chat` None;
    a capture of 2026-12-16 shows Down there leaving the pointer where it is), it is seen to move by Up to the row
    over it, an option's, and then Down. Or stop `not_sent` (`native._step`). From the first row an Up would
    reach this row at one key, since it goes round to the dialog's last (the capture `up-on-first`); it is not
    sent: every key here moves the pointer to the row next to it, so that a key which is lost, or lands in
    another dialog, is seen by the row that the pointer is then on."""
    stood = box.highlighted()
    if stood == box.typed and box.chat is None:
        stood = await native._step(terminal, question, "Up", box.typed - 1, read)
    await native.walk(terminal, question, box.typed, stood, read)


def _claude_holds(screen: list[str] | None, asked: claudenative.Asked) -> str | None:
    """The words that the typed answer's row shows, squeezed, the pointer on it, in this question's dialog: the
    empty text for its placeholder; None where the screen shows no such row to read."""
    box, _ = _claude_box(screen, asked)
    if box is None or box.typed is None or box.highlighted() != box.typed:
        return None
    return box.typed_text or ""


def _claude_said(lines: list, asked: claudenative.Asked, text: str) -> bool | None:
    result = claudenative.result_of(lines, asked.call_id)
    if result is None:
        return None
    return result["answers"] == {asked.questions[0].question: text} and not result["error"]


# pi-ask-user's box and its editor.

def _pi_editor(screen: list[str] | None, asked: pinative.Asked) -> str | None:
    """The words that the editor of a typed answer shows, squeezed, where `screen` shows this question's editor;
    None where it shows none."""
    return native.pi_editor(screen, asked)


async def _pi_reach(ctx: Context, session: Session, destination: str | None, terminal: Terminal,
                    asked: pinative.Asked, screen: list[str] | None) -> int | None:
    """Open the editor of a typed answer, empty, from the box that `screen` shows, and see it open (the module's
    step 3); nothing is sent where it stands open and empty already. The option that the pointer stood on is
    returned. Or stop `not_sent`, with nothing typed."""
    held = _pi_editor(screen, asked)
    if held is not None:
        if held:
            raise _Stop(_NOT_SENT, "typed_into")
        return None
    box, why = box_on(screen, pibox.read_box)
    if box is None:
        raise _Stop(_NOT_SENT, why)
    unfit = native._pi_unfit(box, asked, terminal)
    if unfit is not None:
        raise _Stop(_NOT_SENT, unfit)
    if not pibox.typed_row(box, asked):
        raise _Stop(_NOT_SENT, "at_terminal")
    stood = box.highlighted()
    # A comment's row that the window hides (CC-184) is seen by the Up that follows: with the pointer on the
    # typed row it stands right over it, so no key is added for it (`native._peek` is the same two keys).
    await native._choose(terminal, asked, 1, stood, peek=False)
    screen = await terminal.arrow("Up")
    fits, unfit = False, None
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        box, _ = box_on(screen, pibox.read_box)
        unfit = None if box is None else native._pi_unfit(box, asked, terminal)
        fits = box is not None and unfit is None
        if fits and pibox.on_freeform(box):
            break
    else:
        # A comment's row that this look showed ticked, over the typed row, is the box's own refusal (CC-184)
        raise _Stop(_NOT_SENT, "arrow_stuck" if fits else unfit if unfit == "typed_into" else "arrow_sent")
    if terminal.comment == native.OWED:
        # The pointer is on the typed row and the comment's row, which the count says is there, is not over it:
        # the list has one row of room. Its state cannot be seen, and no Enter follows a state that is owed.
        raise _Stop(_NOT_SENT, "at_terminal")
    await terminal.enter()  # on the typed answer's row, seen: it opens the editor and submits nothing
    for _ in range(LOOKS_MOST):
        await asyncio.sleep(native.SETTLE_S)
        if _pi_editor(await terminal.look(), asked) == "":
            return stood
    _, lines = await read_now(ctx, session, destination)
    if pinative.result_of(lines, asked.call_id) is not None:
        raise _Done(_UNCERTAIN)  # the Enter answered something after all: never a `not sent`
    raise _Stop(_NOT_SENT, "no_editor")


def _pi_said(lines: list, asked: pinative.Asked, text: str) -> bool | None:
    result = pinative.result_of(lines, asked.call_id)
    if result is None:
        return None
    return (result["kind"] == "freeform" and result["cancelled"] is False and result["comment"] is None
            and result["text"] == f"User answered: {text}")


# Pi's own input form, of a question with no options (CC-166).

PARTS_MOST = 20  # the parts that a text is typed in at the most: each is a command, and a look, of its own


def _pi_form(screen: list[str] | None, asked: pinative.Asked) -> tuple[pibox.Input | None, str | None]:
    """This question's input form on `screen`, whatever its line holds; or why there is none to type into:
    `box_on`'s reasons, and `other_box` for the form of other words than the call's."""
    form, why = box_on(screen, pibox.read_input)
    if form is None:
        return None, why
    return (form, None) if pibox.asks(form, asked) else (None, "other_box")


def _parts(text: str, width: int) -> list[str]:
    """`text` as it is typed into the form's line in a pane of `width` columns: whole where the line shows it
    whole; else in parts of half of what the line shows at the most, in order, none of them ending in a space,
    which no screen shows at a line's end: a cut that would fall after a space steps back over the whole run of
    them, and they begin the next part. (A Reply's text holds no run of two, `sanitize.exact_line`; the rule does
    not lean on that.) A part that would be spaces alone is left as it is cut, and is then not seen as typed."""
    if line_shows(text, width) == text:
        return [text]
    most, parts, start = max(2, (width - 3) // 2), [], 0
    while start < len(text):
        end = cut = min(len(text), start + most)
        while cut < len(text) and cut > start and text[cut - 1] == " ":
            cut -= 1
        end = cut if cut > start else end
        parts.append(text[start:end])
        start = end
    return parts


def _typeable(parts: list[str]) -> bool:
    """Whether `parts`, a text as it would be typed into the form's line, can all be typed: no more than
    PARTS_MOST of them, and each one that the terminal's own command takes (`native.type_argv`), so that none is
    found untypeable after others went."""
    try:
        return len(parts) <= PARTS_MOST and all(native.type_argv("%0", part) for part in parts) \
            and all(native.remote_type_stdin(part) for part in parts)
    except ValueError:
        return False


async def _line_erased(terminal: Terminal, asked: pinative.Asked, typed: str, shown: str | None) -> bool:
    """Take out again what the gateway itself typed into the form's line, `typed`, straight after it typed it:
    where the line shows a part of it, as many Backspaces as it has characters, and whether the line was then seen
    empty; true at once where it shows nothing, and false, with no key sent, where it shows other words or cannot
    be read."""
    if shown == "":
        return True
    if shown is None or shown not in typed:
        return False
    screen = await terminal.wipe(len(typed))
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        form, _ = _pi_form(screen, asked)
        if form is not None and form.text == "":
            return True
    return False


async def _line_typed(terminal: Terminal, asked: pinative.Asked, text: str, width: int) -> None:
    """Type `text` into the form's line, in its parts (`_parts`), and after each see the line show exactly the
    end of all that was typed so far, in a pane still `width` columns wide, within LOOKS_MOST looks SETTLE_S
    apart; or end the answer with nothing entered and no further part typed: `draft_mismatch` where what was
    typed was seen taken out again, and `not_sent`, `text_left`, where it may stand in the form."""
    typed = ""
    for part in _parts(text, width):
        screen = await terminal.type(part)
        typed += part
        shown = None
        for look in range(LOOKS_MOST):
            if look:
                await asyncio.sleep(native.SETTLE_S)
                screen = await terminal.look()
            form, _ = _pi_form(screen, asked)
            shown = None if form is None else form.text
            if form is not None and form.width == width and shown == line_shows(typed, width):
                break
        else:
            if shown == "":
                # The keys went and the line is empty, in a form just read as this call's: Pi stalled, or
                # a far step that timed out here and may yet run there. The Backspaces go all the same: behind
                # the text in the pane's own queue where this host's tmux sent it, and an empty line takes none.
                # But nothing was SEEN taken out, so it is not said that nothing was entered.
                await terminal.wipe(len(typed))
                raise _Stop(_NOT_SENT, "text_left")
            if await _line_erased(terminal, asked, typed, shown):
                raise _Done(_MISMATCH)
            raise _Stop(_NOT_SENT, "text_left")


@dataclass(frozen=True)
class _Text:
    """How one tool's box takes a typed answer: `kind`, the type of its calls; `answerable`, why the inbox does
    not answer a call; `holds`, the words that a screen shows in the typed answer's row or editor; `said`, what
    the record says came of the call; `way`, the tool's lines of a stop (`native._Way`); and `wipes_empty`,
    whether Backspace into the typed answer's EMPTY row or editor is KNOWN to do nothing, so that the Backspaces
    may follow a text that was typed and not seen (`_typed`).

    It is known of pi-ask-user's editor of a typed answer alone: on a real Pi 1.8.0 with pi-ask-user 0.17.2
    under a scripted provider (2026-12-08), 1, 40 and 300 Backspaces in one command into the empty editor left
    the screen as it was and wrote nothing, and the editor then took text, lost its last characters to
    Backspace, and gave the text as the call's answer. It was not measured for Claude Code's row, whose dialog
    only a model's call opens, nor for the page of a batch or the tab of a call of several."""
    kind: type
    answerable: Callable
    holds: Callable
    said: Callable
    way: native._Way
    wipes_empty: bool = False


_CLAUDE = _Text(claudenative.Asked, claudeask.answerable, _claude_holds, _claude_said, native._CLAUDE)
_PI = _Text(pinative.Asked, piask.answerable, _pi_editor, _pi_said, native._PI, wipes_empty=True)


# The answer.

async def _standing(ctx: Context, item: dict, session: Session, destination: str | None, tool: _Text,
                    tap: tuple[str, str] | None = None) -> object:
    """The item's call as the session's record now holds it, pending; or the stop: `gone` where the record shows
    it pending no more, and `not_sent` where the record cannot be read, or the item is not what the call shapes
    now, a call of one question that the inbox answers, with its Reply enabled for a typed answer. For an
    option's tap that is typed as its label (CC-196), `tap` is the option's key and that label, and the call
    must shape that option still, enabled, under that key, the label its own title to the letter (`_title`)."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    if reading.state != "pending" or native_id(session.id, reading.asked.call_id) != item["id"]:
        raise _Stop(_GONE)
    asked = reading.asked
    if not isinstance(asked, tool.kind) or tool.answerable(session, asked) is not None:
        raise _Stop(_NOT_SENT, "changed")
    shaped = piasks.shaped(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now())
    reply = shaped["escapes"]["reply"]
    labels = [option["label"] for option in shaped["options"]]
    if (shaped["form"] is not None or not reply["enabled"] or reply["via"] != NATIVE_TEXT
            or (item["ask"], [option["label"] for option in item["options"]]) != (shaped["ask"], labels)):
        raise _Stop(_NOT_SENT, "changed")
    if tap is not None and _title(asked, shaped, tap[0]) != tap[1]:
        raise _Stop(_NOT_SENT, "changed")
    return asked


async def _erased(terminal: Terminal, tool: _Text, asked: object, text: str, shown: str | None) -> bool:
    """Take the gateway's own text out again, straight after it typed it: where the row or editor shows a part of
    it, as many Backspaces as it has characters, and whether the row or editor was then seen empty; false, with
    no key sent, where it shows nothing (`_typed` judges that itself), other words, or cannot be read."""
    if not shown or not squeezed(text).startswith(shown):
        return False
    screen = await terminal.wipe(len(text))
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        if tool.holds(screen, asked) == "":
            return True
    return False


async def _typed(terminal: Terminal, tool: _Text, asked: object, text: str) -> None:
    """Type `text` and see the row or editor hold exactly it, within LOOKS_MOST looks SETTLE_S apart (the module's
    steps 4 and 5); or end the answer with nothing entered: `draft_mismatch` where a part of the text was seen
    and then seen taken out again, and `not_sent`, `text_left`, where it may stand in the box, a row or editor
    that showed NOTHING of it among them."""
    screen = await terminal.type(text)
    shown = None
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        shown = tool.holds(screen, asked)
        if shown == squeezed(text):
            return
    if shown == "":
        # The keys went and the row or editor is empty, in a box just read as this call's: the tool stalled, or
        # a far step that timed out here may yet run there. As in Pi's input form (`_line_typed`), the
        # Backspaces go all the same, behind the text in the pane's own queue, but only where an empty editor is
        # known to take none (`_Text.wipes_empty`); and nothing was SEEN taken out, so it is not said that
        # nothing was entered.
        if getattr(tool, "wipes_empty", False):
            await terminal.wipe(len(text))
        raise _Stop(_NOT_SENT, "text_left")
    if await _erased(terminal, tool, asked, text, shown):
        raise _Done(_MISMATCH)
    raise _Stop(_NOT_SENT, "text_left")


def _read(lines: list[str], tool: _Text, asked: object) -> str:
    """The reader's verdict of a screen's `lines` for the box that a typed answer to the call `asked` goes into,
    for the line of a stop (`native.looked`; CC-216). Claude Code's dialog and pi-ask-user's box are read as for
    a tap (`native._claude_read`, `native._pi_read`), so a row that holds words is `typed` and a box at its
    editor `editor`. A Pi question with no options has Pi's own input form (`pibox.read_input`): `fits` for the
    call's form with nothing on its line, `typed` where its line holds words, `question` for a form of other
    words than the call's; and where no form is read, `unread_frame` where a frame of pi-ask-user's stands on
    the screen and `no_frame` where none does."""
    if tool is _CLAUDE:
        return native._claude_read(lines, asked)
    if asked.options:
        return native._pi_read(lines, asked)
    form = pibox.read_input(lines)
    if form is None:
        return "unread_frame" if pibox.frame_width(lines) is not None else "no_frame"
    return "question" if not pibox.asks(form, asked) else "typed" if form.text else "fits"


def _said_of(blind: bool, terminal: Terminal, tool: _Text, asked: object) -> dict:
    """What the line of a typed answer's end says beside its cause and its counts of keys (CC-191, CC-216;
    `native.looked`): what the last look showed, read for this call's box (`_read`), None where the answer ended
    before it had the call; `step`, None, a question of one; `blind`; and the Backspaces sent, with whether the
    look after the one that took a digit back showed the filter empty (`native._point`)."""
    word = None if asked is None else lambda lines: _read(lines, tool, asked)
    return {"step": None, "blind": blind, "erased": terminal.erased, "cleared": terminal.cleared,
            **native.looked(terminal, word)}


async def send_text(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                    destination: str | None) -> dict:
    """Carry `answer`, John's Reply to the item of a session's own question, whose `text` is the line to type,
    to the question's box (the module's docstring), and return the receipt that the Reply then has. `terminal`
    and `destination` are the native executor's, which checked the item, its Reply and the session before it
    handed the answer over. An answer that `send_tap` marked `label` is an option's tap, its `text` that
    option's label: it is typed only into the editor that stands open and empty already (CC-196)."""
    tool = _CLAUDE if session.tool == "claude" else _PI
    way, item_id, text = tool.way, item["id"], answer["text"]
    label = answer.get("label") is True
    called, stood, asked, form = False, None, None, None
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            asked = await _standing(ctx, item, session, destination, tool,
                                    (answer["choice"], text) if label else None)
            screen = await terminal.look()
            # Before any key: a box that is not this question's, or that holds words already, gets none.
            if tool is _CLAUDE:
                box, why = _claude_box(screen, asked)
                unready = why if box is None else "at_terminal" if box.typed is None \
                    else "typed_into" if box.typed_text is not None else None
            elif not asked.options:  # Pi's own input form, of a question with no options (CC-166)
                form, why = _pi_form(screen, asked)
                unready = why if form is None else "typed_into" if form.text \
                    else None if _typeable(_parts(text, form.width)) else "at_terminal"
            else:
                held = _pi_editor(screen, asked)
                box, why = (None, None) if held is not None else box_on(screen, pibox.read_box)
                unready = ("typed_into" if held else None) if held is not None else why if box is None \
                    else native._pi_unfit(box, asked, terminal) \
                    or (None if pibox.typed_row(box, asked) else "at_terminal")
                if label and held is None and unready is None:
                    # The list stands there again, the call's own: no editor is opened for a tap, which is the
                    # selection it is at its next try (`send_tap`)
                    unready = "unbegun"
            if unready is not None:
                raise _Stop(_NOT_SENT, unready)
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            called = True
            if tool is _CLAUDE:
                stood = await _claude_reach(terminal, asked, screen)
            elif form is None:
                stood = await _pi_reach(ctx, session, destination, terminal, asked, screen)
            if form is not None:
                await _line_typed(terminal, asked, text, form.width)
            else:
                await _typed(terminal, tool, asked, text)
            # The screen cannot tell this call's box from the same question asked again: the record can.
            reading, _ = await read_now(ctx, session, destination)
            if reading.state != "pending" or reading.asked.call_id != asked.call_id:
                # The box may be gone with its call, answered or cancelled at the terminal: the Backspaces go only
                # where a look NOW shows this question's box holding the text still, and else nothing goes
                screen = await terminal.look()
                # Each stop here is the record's, whatever the screen shows: its line says so (`blind`; CC-191)
                if form is None:
                    shown = tool.holds(screen, asked)
                    gone = shown == squeezed(text) and await _erased(terminal, tool, asked, text, shown)
                    raise _Stop(_NOT_SENT, way.blind if gone else "text_left", blind=True)
                now, _ = _pi_form(screen, asked)
                if now is None or now.width != form.width or now.text != line_shows(text, form.width) \
                        or not await _line_erased(terminal, asked, text, now.text):
                    raise _Stop(_NOT_SENT, "text_left", blind=True)
                if reading.state == "unknown":
                    raise _Stop(_NOT_SENT, "no_record", blind=True)
                raise _Stop(_GONE, blind=True)  # no key but the text's own was sent, and it was seen taken out again
            await terminal.enter()
            outcome = await native._confirmed(ctx, session, destination, asked, text, tool.said)
    except _Done as done:
        # An end that is no stop of the walk's, `uncertain` or the text taken out again, says what the last look
        # showed as a stop does, and names no cause (CC-216)
        outcome = done.outcome
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=outcome, cause=None,
                  digits=terminal.digits, arrows=terminal.arrows, typed=terminal.typed,
                  **_said_of(False, terminal, tool, asked))
    except _Stop as stop:
        why, pointer = stop.why, None
        # A key of the walk that left the pointer on another row than it stood on: the answer names the row.
        if stop.why in _WALKED and terminal.digits + terminal.arrows and stop.outcome == _NOT_SENT \
                and terminal.pointer not in way.unnamed(stood, stood):
            why, pointer = way.moved, terminal.pointer
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  digits=terminal.digits, arrows=terminal.arrows, typed=terminal.typed,
                  **_said_of(stop.blind, terminal, tool, asked))
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if called else None, arrows=terminal.arrows,
                             more={"typed": terminal.typed, "erased": terminal.erased})
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=terminal.digits,
                         arrows=terminal.arrows, more={"typed": terminal.typed, "erased": terminal.erased})


# An option's tap, where the box stands at its editor (CC-196; John's J237).

def _title(asked: object, shaped: dict, key: object) -> str | None:
    """The words that a tap on the option `key` is typed as, by the call `asked` of a Pi session and `shaped`,
    the item that it shapes: that option's label, where the item has the option enabled under that key, and its
    label is one that the gateway types, the session's own title of the option to the letter and a line typed
    as it stands (`piask.types_whole`). None for any other key, option or call."""
    if not isinstance(asked, pinative.Asked) or len(asked.options) != len(shaped["options"] or ()):
        return None
    for (title, _), option in zip(asked.options, shaped["options"]):
        if option["key"] == key:
            return option["label"] if option["enabled"] is True and piask.types_whole(option["label"], title) \
                else None
    return None


def _label(ctx: Context, item: dict, session: Session, answer: dict) -> tuple[str, pinative.Asked] | None:
    """The words that `answer` is typed as where the box of its question stands at its empty editor of a typed
    answer still, with the call as the reader last read it; None for an answer that is never typed so. It is
    typed so only where it is a lone tap on an option, no answer of words, of several options or of a whole
    form; `item` says that its options are carried so (`options_via`: the reader's last look saw the box at its
    empty editor) and is a Pi session's own question of one, no form, no question of several options, none that
    the page asks itself and none that pi-warden held, which the inbox answers and whose Reply the gateway types
    itself (its box has the row of a typed answer); the reader holds that call pending; and the option's label
    is one that the gateway types (`_title`). Nothing is read or looked at for it."""
    choice, reply = answer.get("choice"), item["escapes"]["reply"] or {}
    if (item.get("options_via") != NATIVE_TEXT
            or not isinstance(choice, str) or answer.get("choices") is not None or answer.get("form") is not None
            or answer.get("text") is not None or session.tool != "pi" or not piasks.is_native(item)
            or broker_owned(item) or item["form"] is not None or item.get("select") == SELECT_MANY
            or wardenhold.is_hold(item) or item["marks"]["needs_pane"] is not None
            or reply.get("enabled") is not True or reply.get("via") != NATIVE_TEXT or ctx.pinative is None):
        return None
    reading, _ = ctx.pinative.readings().get(session.id) or (None, None)
    asked = None if reading is None or reading.state != "pending" else reading.asked
    if not isinstance(asked, pinative.Asked) or native_id(session.id, asked.call_id) != item["id"]:
        return None
    label = _title(asked, item, choice)
    return None if label is None else (label, asked)


# What a tap is kept for where the look for its path read no pane, by `native.unseen`'s word for that look.
_UNREAD = {"no_terminal": "unbegun", "scrolled": "scrolled"}


async def _looked(ctx: Context, item: dict, session: Session, answer: dict,
                  asked: pinative.Asked) -> tuple[bool, str | None]:
    """What one look at the pane of `session`, by a command that sends no key, says of the box of the question
    of `asked`: whether it shows that question's editor of a typed answer, empty (`native.pi_editor`); and, for a
    look that read no pane, why (`native.unseen`): `no_terminal` for one that failed, was cut off at its bound or
    shows a dead pane, and `scrolled` for a pane in a mode of tmux's own. Such a look says nothing of the box,
    neither that it stands at its editor nor that it does not. False and no word for a look that read the pane
    and shows anything else, and for an answer that the native executor would send no key for
    (`native._terminal`), whose pane is not looked at. It says which path the answer takes and proves nothing:
    the path's own looks do, under the session's lock."""
    try:
        terminal, _ = native._terminal(ctx, item, session, answer)
    except _Stop:
        return False, None
    screen = await terminal.look()
    unread = native.unseen(screen)
    if unread is not None:
        return False, unread
    return _pi_editor(screen, asked) == "", None


async def send_tap(ctx: Context, item: dict, answer: dict) -> dict:
    """`native.send_native_answer` of `answer`, the app's answer to the session's own question `item` as its
    applier hands it over, after one look at the pane for a lone tap on an option of an item that says its
    options are typed (`_label`): where that look shows the question's box at its editor of a typed answer,
    empty, still, the answer goes on with the label as its `text`, marked `label`, and is typed there as his
    words (`send_text`; CC-196, John's J237); where it read the pane and shows anything else, the answer goes on
    as it came, the choice that it is. No pane is looked at for any other answer, and an item that does not say
    that its options are typed goes straight on: nothing here can hold its answer.

    The look is made under the session's lock, as every command of an answer's is, and not for an answer that
    was settled while it waited for the lock: no command is run for that one. The lock is let go before the
    native executor has the answer, which takes it again for its own steps. While the answer waits and the pane
    is looked at it is this process's (`native._SENDING`), as while it is carried, so that no tick settles it as
    cut off.

    A look that read no pane chooses no path (CC-203; `_looked`), and neither does anything that raises while
    the path is chosen, in `_label` and `_title` as in the look: the answer is not handed on, no key is sent,
    and it is kept for its next try (`native._write`, C8.21), `unbegun`, or `scrolled` where the look showed a
    pane scrolled back. Handed on as the choice it came as, it could find the editor at the choice's own look
    and end `at_editor`, a cause that is tried no more, for a box that takes the tap. The log says
    `native.tap_unread`, with the cause, the look's word (`logrule.READS`) and the error's class."""
    if item.get("options_via") != NATIVE_TEXT:
        return await native.send_native_answer(ctx, item, answer)
    session_id = item["asker"]["session_id"]
    session = None if ctx.catalog is None or session_id is None else ctx.catalog.session(session_id)
    sending, label, kept = (answer["device_id"], answer["answer_id"]), None, None
    try:
        found = None if session is None else _label(ctx, item, session, answer)
        if found is not None:
            native._SENDING[sending] = ctx.clock.monotonic()
            async with ctx.locks.lock(session.id):
                if native._unsettled(ctx.db, item["id"], answer):
                    typed, unread = await _looked(ctx, item, session, answer, found[1])
                    if unread is not None:
                        kept = _UNREAD[unread]
                        log_event("native.tap_unread", target=item["id"], answer=answer["answer_id"], cause=kept,
                                  read="scrolled" if unread == "scrolled" else "no_look", error=None)
                    elif typed:
                        label = found[0]
    except Exception as error:
        label, kept = None, "unbegun"
        log_event("native.tap_unread", target=item["id"], answer=answer["answer_id"], cause=kept, read=None,
                  error=type(error).__name__.lower())
    finally:
        native._SENDING.pop(sending, None)  # the native executor takes it again at once, with no wait between
    if kept is not None:
        return native._write(ctx, item["id"], answer, _NOT_SENT, ctx.clock.now(), why=kept)
    if label is None:
        return await native.send_native_answer(ctx, item, answer)
    log_event("native.tap_as_label", target=item["id"], answer=answer["answer_id"], typed=len(label))
    return await native.send_native_answer(ctx, item, {**answer, "text": label, "label": True})
