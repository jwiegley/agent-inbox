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
   between the two says that the pointer was left on row 2. Each of the two keys is captured in the review as
   Claude Code 2.1.346 draws it (`review-pointer-cancel`, `review-pointer-cancel-up`, 2026-12-16), whose pointer
   goes round at both ends: Down is never sent on `Cancel`, nor Up on `Submit answers`. pi-ask-user's review has
   no pointer, and takes Enter alone, only while it shows every question answered. The record is read again,
   then Enter.
6. **The record confirms the submit, never the screen**: the call's result must hold every question with the
   option that the review showed for it and nothing else (`toolUseResult.answers`; pi-ask-user's
   `details.answers`, a selection each). That is `recorded`, the item `answered`. Any other result, or none in
   time, is `uncertain`.

Never sent: a digit to Claude Code's dialog, Tab or an arrow between tabs, Escape, Ctrl-C, Enter on `Cancel`, or
Enter on a Pi review that would submit with a question skipped. A dialog half answered and then left is as it
would be at the terminal: the session waits on it.

The audit's records are the native executor's own, `native-answer`, with the step answered (`step`).

**A typed answer on a step** (John's words of 2026-12-03: "there's no way for me to respond by providing a more
free-form answer"; C8.19). A question's step takes his own words where that question's own dialog has the row of
a typed answer: a tab of Claude Code's dialog whose options have no previews, which is the dialog of one question
with `Type something.` after its last option; and a page of pi-ask-user's batch whose entry does not say
`allowFreeform` false, which is the box of one question (its `AskComponent`) with `Type something.` as its list's
last row. The item's Reply is enabled there, via `native-text`, and its text comes here in the answer. Steps 1
to 3 are as above. Then, in place of the pointer's walk to an option, the text's own steps, each as
`executors.nativetext` has it for a dialog of one question, read on the tab or the page:

- the row is reached by keys that record nothing, and seen: Down, a row a key, in the tab; in the page the
  pointer on option 1 by its digit, one Up to the list's last row, and Enter there, which opens the page's
  editor, seen open and empty. A row or an editor that holds words already gets no key (`typed_into`); an editor
  that stands open and empty is used as it is;
- the text is typed as one literal argument and must be seen there exactly; what is not seen as typed is taken
  out again and never entered (`draft_mismatch`, or `text_left`), but a row or an editor that shows nothing of
  it gets no Backspace here, where an empty one's taking of it was not measured (`text_left`);
- the record is read again, and where it no longer shows the call the screen is looked at before any Backspace,
  which goes only where the step's row holds the text still; then Enter, which records the words as that
  question's answer and shows the next question or the review, and submits nothing. The proof is the screen's,
  as for an option: the question's tab or mark ticked, and another step shown. Then `chosen`, the item back
  `open` at that step.

**A step of boxes** (CC-179). A question of a Claude session's call that takes several options is a step whose
item's `select` is `many`, and whose answer names the options checked (`choices`). Steps 1 to 3 are as above, the
tab read as the dialog of boxes is (`claudebox.Checks`); a box found checked before a key sends nothing
(`boxes_checked`), and a tab drawn without boxes none either (`other_box`). The dialog must be seen to stand the
same at a second look, the record read after it (`nativechecks.stands`), and a pointer found under the options is
brought up to them. Then each chosen option is toggled by its digit and seen, the boxes are seen once more, the
pointer is brought to `Next` (at the form's last question the row says `Submit` as Claude Code drew it until
2.1.336, and `Next` there too as 2.1.346 draws it, by the capture `form-last-multi-on-next` of 2026-12-16; the tab
is held to the one that its place and its version have: `claudebox.action_of`) and seen there, the record is read
again, and Enter goes on:
`executors.nativechecks`' own steps 4 to 7, with its stops after a key (`boxes_left`, `box_unseen`). The proof is
the screen's, as for any step: the question's tab ticked and another step shown. What is kept for the step is the
labels chosen, joined by `, ` in their order, a label that holds a comma or a double quote as its JSON string,
which is how the review shows them and the record's result holds them (`claudenative.joined`); a review that
shows the boxes of a question checked in another order, as at the terminal, is read with that order
(`claudebox.joined_of`).

What was typed is kept with the step (`formsteps.Progress.typed`), so that the review is read with it: a review
that shows exactly those words for that question is the one the item shows, and any other words there, typed at
the terminal, leave it to the terminal as before. The record confirms the submit with the words: Claude Code's
`answers` gives the question the text, as it gives an option's label; pi-ask-user's entry is `answered` by a
response of the kind `freeform` with the text. Pi's part rests on its source as read (0.17.2: `BatchAskComponent`,
`AskComponent.showFreeformMode`, `handleEditorSubmit`, `updateHelpText`) and on the captures of a page and of the
editor; Claude Code's on the captures of a tab and of the typed row of a dialog of one question, and on real
records of calls of several questions that give one of them words that are no option's. No capture holds a tab's
typed row being entered: what the screen then shows is what proves it, and anything else is `uncertain`.

**A form answered whole** (C8.30; John's J221 of 2026-12-14). One answer of the app's may carry an answer for
every question from the form's step on (`send_form`; the answer's `form`: `from`, `digest`, `answers`). It is
entered by the steps above and by no other key, a question after another, under ONE hold of the session's lock,
from the first look to the review's proof. Before each question, as before a step:

- the record is read afresh, and the form that the call shapes now must have the digest that the answer names,
  each answer one that its question takes now (`_carried`): a call that is gone ends it `changed`, and other
  words, another option under a key, a question that takes no words any more send nothing (`not_sent`,
  `changed`);
- the terminal is looked at, through a terminal of its own for each question, and the dialog must stand where
  the store keeps the form (`_placed`), as for a step;
- and every question from the answer's first up to there must hold the answer that this answer carries for it,
  by what was kept when it was entered: the option's label, the labels of the boxes joined, his words with
  their mark (`_holds`). So a try that follows a stop goes on from the question where the dialog stands and
  types none twice, and a dialog that stands anywhere else, or holds another answer, gets no key: the kept step
  is put where the dialog is, and the answer ends `other_step`. Within one try every question entered is at a
  later step than the one before it: a dialog that a proved question leaves at that question or before it, as
  Tab at the terminal brings one back, gets no key more, so that the try ends by its own rule.

Then the question's own keys, the record read again, Enter and the screen's proof, each as above. What was proved
is written at once, with what the answer begins next, in one transaction (`native.stepped`): the kept step, the
question's `chosen` record, the `calling` record of the next, and the receipt `sending`, `entered`. After the
last question the review is read as a step reads it: it must show, for every question from the answer's first,
the answer entered, and for a question before that the answer that was kept for it (`_still_kept`; where none was
kept, one answered at the terminal, the review's own word is taken, as a step takes it). It is then submitted by
this answer itself, never by the gateway's own (`ownsubmit`), and confirmed by the record: `recorded`, the item
closed at its review. Every stop is the step's own, at the question where it happens: what was entered before it
stays entered in the dialog, as at the terminal.
"""
import asyncio
import dataclasses
from collections.abc import Callable
from dataclasses import dataclass, field
from types import SimpleNamespace

from agent_inbox import piasks
from agent_inbox.context import Context
from agent_inbox.executors import claudebox, native, nativechecks, nativetext, pibox
from agent_inbox.executors.native import (_ANSWERED, _CHOSEN, _GONE, _NOT_SENT, _UNCERTAIN, ARROWS_MOST, LOOKS_MOST,
                                          Terminal, _Stop, box_on, read_now)
from agent_inbox.executors.pibox import squeezed
from agent_inbox.logrule import log_event
from agent_inbox.model import SELECT_MANY, form_digest
from agent_inbox.formsteps import Progress, fit, read_forms, typed_of
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.shape import claudeask, piask
from agent_inbox.shape.piask import NATIVE_TEXT, native_id


@dataclass(frozen=True)
class Seen:
    """What a look shows of a call's dialog of several questions: `answered`, whether each question is, as its tab
    or its title's mark says; `at`, the question whose tab or page is shown, from 0, None for the review and for
    what cannot be told; `box`, that question's box; `unfit`, why no key may be sent to what is shown, None where
    one may; `on_review`, whether the review is shown, with `review`, the label of the option that it shows for
    each question, or his own words where the gateway typed them (`Progress.texts`), None where it cannot be read
    so, and `submit`, the row that its pointer is on, 1 for the row that submits. `editor` is the words that the
    editor of a typed answer holds, squeezed, where a Pi batch's page stands in it (C8.19): it has no `box`
    then, and no option of it can be chosen."""
    answered: tuple[bool, ...]
    at: int | None = None
    box: object | None = None
    unfit: str | None = None
    on_review: bool = False
    review: tuple[str, ...] | None = None
    submit: int | None = None
    editor: str | None = None


class _Moved(Exception):
    """The dialog stands elsewhere than the item: nothing is sent, and `progress` is where it stands."""

    def __init__(self, progress: Progress) -> None:
        super().__init__("moved")
        self.progress = progress


# Claude Code's dialog.

def _claude_seen(lines: list[str], asked: claudenative.Asked, texts: tuple = ()) -> Seen | None:
    tabs = claudebox.read_tabs(lines)
    if tabs is None:
        return None
    answered = tuple(ticked for _, ticked in tabs.headers)
    if not claudebox.headed(tabs, asked.questions):
        return Seen(answered, unfit="other_box")
    if tabs.review is not None:
        return Seen(answered, on_review=True, review=claudebox.reviewed(tabs, asked.questions, texts),
                    submit=tabs.submit)
    if tabs.checks is not None:  # the tab of a question that takes several options: its boxes (CC-179)
        fitting = [index for index, question in enumerate(asked.questions) if question.multiple
                   and claudebox.fits_checks(tabs.checks, question) in (None, "pointer", "typed")]
        if len(fitting) != 1:
            return Seen(answered, unfit="other_box")
        unfit = claudebox.fits_checks(tabs.checks, asked.questions[fitting[0]])
        if tabs.checks.action != claudebox.action_of(asked.questions, fitting[0], tabs.checks):
            unfit = "action"  # the row under the boxes is not this step's, as this dialog's version has it
        return Seen(answered, fitting[0], tabs.checks,
                    None if unfit is None else "typed_into" if unfit == "typed" else "other_box")
    at = claudebox.shown_tab(tabs, asked.questions)
    if at is None:
        # A tab whose typed answer's row holds words is this call's still: told so, and no key goes to it.
        held = [index for index in range(len(asked.questions)) if _claude_typing(lines, asked, index) is not None]
        return Seen(answered, held[0], unfit="typed_into") if len(held) == 1 else Seen(answered, unfit="other_box")
    box = dataclasses.replace(tabs.box, header=claudebox.squeezed(asked.questions[at].header or ""))
    return Seen(answered, at, box, None if claudebox.fits(box, asked.questions[at]) is None else "other_box")


def _claude_typing(lines: list[str], asked: claudenative.Asked, index: int) -> claudebox.Box | None:
    """The dialog of the question `index` where the screen shows its tab, whatever its typed answer's row holds
    (C8.19): the tab's dialog as it is read, this question's but for those words."""
    tabs = claudebox.read_tabs(lines)
    if tabs is None or tabs.box is None or not claudebox.headed(tabs, asked.questions):
        return None
    question = asked.questions[index]
    box = dataclasses.replace(tabs.box, header=claudebox.squeezed(question.header or ""))
    return box if claudebox.fits(dataclasses.replace(box, typed_text=None), question) in (None, "pointer") else None


def _claude_holds(screen: list[str] | None, asked: claudenative.Asked, index: int) -> str | None:
    """The words that the typed answer's row of the question's tab shows, squeezed, the pointer on it: the empty
    text for its placeholder; None where the screen shows no such row to read."""
    box, _ = box_on(screen, lambda lines: _claude_typing(lines, asked, index))
    if box is None or box.typed is None or box.highlighted() != box.typed:
        return None
    return box.typed_text or ""


async def _claude_reach(ctx: Context, session: Session, destination: str | None, terminal: Terminal,
                        asked: claudenative.Asked, index: int, seen: Seen) -> int | None:
    """Bring the pointer to the typed answer's row of the tab that `seen` shows, empty, and see it there, as in
    the dialog of one question (`nativetext`'s step 3; `native.walk`); the row that the pointer stood on is
    returned. Or stop `not_sent`, with nothing typed."""
    box = seen.box
    await nativetext.claude_to_typed(terminal, asked.questions[index], box,
                                     lambda lines: _claude_tab(lines, asked, index))
    return box.highlighted()


def _claude_tab(lines: list[str], asked: claudenative.Asked, index: int) -> claudebox.Box | None:
    """The dialog of the question `index` where the screen shows its tab, read as a dialog of one question is."""
    seen = _claude_seen(lines, asked)
    return seen.box if seen is not None and seen.at == index else None


async def _claude_point(terminal: Terminal, asked: claudenative.Asked, index: int, wanted: int,
                        stood: int | None) -> None:
    await native.walk(terminal, asked.questions[index], wanted, stood,
                      lambda lines: _claude_tab(lines, asked, index))


async def _claude_prove(terminal: Terminal, asked: claudenative.Asked, seen: Seen, progress: Progress) -> None:
    """Bring the review's pointer to `Submit answers` and see it MOVE there: from that row, Down to `Cancel` and
    Up again; from `Cancel`, Up. Or stop `not_sent` (`_review_step`)."""
    at = seen.submit
    if at is None:
        raise _Stop(_NOT_SENT, "other_box")
    if at == 1:
        at = await _review_step(terminal, asked, progress, "Down", 2)
    if at != 1:
        await _review_step(terminal, asked, progress, "Up", 1)


async def _review_step(terminal: Terminal, asked: claudenative.Asked, progress: Progress, key: str, to: int) -> int:
    """Send the arrow `key`, and see the review's pointer on the row `to`, the review still showing the answers
    that `progress` keeps, within LOOKS_MOST looks SETTLE_S apart; or stop `not_sent`, `arrow_stuck` where the
    review stands and its pointer is elsewhere, `arrow_sent` where it does not or could not be looked at."""
    answers, texts = progress.answers, progress.texts()
    if terminal.arrows >= ARROWS_MOST:
        raise _Stop(_NOT_SENT, "arrow_stuck")
    screen = await terminal.arrow(key)
    stands = False
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        seen, _ = box_on(screen, lambda lines: _claude_seen(lines, asked, texts))
        stands = seen is not None and seen.on_review and seen.review == answers
        if stands:
            terminal.pointer = seen.submit
            if seen.submit == to:
                return to
    raise _Stop(_NOT_SENT, "arrow_stuck" if stands else "arrow_sent")


def _claude_said(lines: list, asked: claudenative.Asked, progress: Progress) -> bool | None:
    """Whether the transcript's `lines` hold the call's result and it gives every question the answer that
    `progress` keeps for it, an option's label or his own words, which the record gives alike, and nothing else,
    with no error; None while they hold none."""
    result = claudenative.result_of(lines, asked.call_id)
    if result is None:
        return None
    wanted = {question.question: answer for question, answer in zip(asked.questions, progress.answers)}
    return result["answers"] == wanted and not result["error"]


def _claude_read(lines: list[str], asked: claudenative.Asked, index: int) -> str:
    """The reader's verdict of a screen's `lines` for the step `index` of the call `asked`, from 0, its review
    the step after its last question, as a word of `logrule.READS` (`native.looked`; CC-191)."""
    seen = _claude_seen(lines, asked)
    if seen is None:
        return "no_frame"
    if seen.on_review:
        return "review"
    if seen.at is None:
        return "unread_frame"  # tabs that are not this call's, or a tab that cannot be told
    if seen.at != index:
        return "other_page"
    box, question = seen.box, asked.questions[seen.at]
    if isinstance(box, claudebox.Checks):
        return claudebox.fits_checks(box, question) or "fits"
    if isinstance(box, claudebox.Box):
        return claudebox.fits(box, question) or "fits"
    return "typed" if seen.unfit == "typed_into" else "unread_frame"


# pi-ask-user's batch.

def _page(asked: pinative.Asked, index: int) -> pinative.Asked:
    """The question `index` of a batch as a call of one question, for the box of its page: with whether the
    page has the typed answer's row, where the call says it of each question (`Asked.batch_freeform`), by which
    a window of the page's rows is counted (`pibox.fits`; CC-183)."""
    question, context, options = asked.batch[index]
    freeform = asked.batch_freeform[index] if len(asked.batch_freeform) == len(asked.batch) else True
    return pinative.Asked(asked.call_id, asked.asked_at, question, context, options, freeform=freeform)


def _pi_seen(lines: list[str], asked: pinative.Asked, texts: tuple = ()) -> Seen | None:
    batch = pibox.read_batch(lines)
    if batch is None:
        return None
    if len(batch.answered) != len(asked.batch):
        return Seen(batch.answered, unfit="other_box")
    if batch.page is None:
        return Seen(batch.answered, on_review=True, review=pibox.reviewed(batch, asked.batch, texts), submit=1)
    if batch.box is None and batch.editor is not None and batch.page < len(asked.batch):
        # The page stands in the editor of a typed answer: this question's, by its opening words, or another's.
        opening = pibox.squeezed(asked.batch[batch.page][0] or "")[:pibox.OPENING_MOST]
        if opening and batch.editor.prompt.startswith(opening):
            return Seen(batch.answered, batch.page, None, "typed_into" if batch.editor.text else "other_box",
                        editor=batch.editor.text)
    unfit = "other_box" if batch.box is None else pibox.fits(batch.box, _page(asked, batch.page))
    # A page whose window hides a comment's row is the call's, its row's state owed before an Enter (CC-184)
    return Seen(batch.answered, batch.page, batch.box, None if unfit in (None, pibox.UNSEEN)
                else "typed_into" if unfit in ("filter", "comment") else "other_box")


def _pi_read(lines: list[str], asked: pinative.Asked, index: int) -> str:
    """The reader's verdict of a screen's `lines` for the step `index` of the batch `asked`, from 0, its review
    the step after its last question, as a word of `logrule.READS` (`native.looked`; CC-191)."""
    batch = pibox.read_batch(lines)
    if batch is None:
        return "unread_frame" if pibox.frame_width(lines) is not None else "no_frame"
    if len(batch.answered) != len(asked.batch):
        return "question"  # a batch of another count of questions: not this call's
    if batch.page is None:
        return "review"
    if batch.page != index:
        return "other_page"
    if batch.box is None:
        return "editor" if batch.editor is not None else "unread_frame"
    return pibox.fits(batch.box, _page(asked, batch.page)) or "fits"


def _pi_tab(lines: list[str], asked: pinative.Asked, index: int) -> pibox.Box | None:
    """The box of the page of the question `index`, where the screen shows that page of this call's batch."""
    batch = pibox.read_batch(lines)
    return batch.box if batch is not None and batch.page == index and len(batch.answered) == len(asked.batch) \
        else None


async def _pi_point(terminal: Terminal, asked: pinative.Asked, index: int, wanted: int, stood: int | None) -> None:
    await native._choose(terminal, _page(asked, index), wanted, stood, lambda lines: _pi_tab(lines, asked, index))


async def _pi_prove(terminal: Terminal, asked: pinative.Asked, seen: Seen, progress: Progress) -> None:
    """pi-ask-user's review has no pointer to move: it takes Enter alone, while it shows every question answered,
    which the look that read it has seen."""


def _pi_said(lines: list, asked: pinative.Asked, progress: Progress) -> bool | None:
    """Whether the file's `lines` hold the call's result and it gives every question the answer that `progress`
    keeps for it and nothing else, not cancelled: the one title, a selection, or, for a question that he answered
    in his own words, those words, a response of the kind `freeform`; None while they hold none."""
    result = pinative.batch_result_of(lines, asked.call_id)
    if result is None:
        return None
    texts = progress.texts()
    return (result["answers"] == tuple(None if text is not None else (answer,)
                                       for answer, text in zip(progress.answers, texts))
            and result["typed"] == texts and result["cancelled"] is False)


def _pi_holds(screen: list[str] | None, asked: pinative.Asked, index: int) -> str | None:
    """The words that the editor of a typed answer shows, squeezed, where the screen shows the page of the
    question `index` of this call's batch in that editor; None where it shows none."""
    seen, _ = box_on(screen, lambda lines: _pi_seen(lines, asked))
    return seen.editor if seen is not None and seen.at == index else None


async def _pi_reach(ctx: Context, session: Session, destination: str | None, terminal: Terminal,
                    asked: pinative.Asked, index: int, seen: Seen) -> int | None:
    """Open the editor of a typed answer of the page that `seen` shows, empty, and see it open, as in the box of
    one question (`nativetext`'s step 3): the pointer put on option 1 by its digit, one Up, which wraps to the
    list's last row, seen to bring it to `Type something.`, and Enter there, which opens the editor and records
    nothing. An editor that stands open and empty already is used as it is. The option that the pointer stood on
    is returned. Or stop `not_sent`, with nothing typed; and where Enter was sent and no editor is seen, `uncertain`
    where the batch has gone on from the page or the record holds a result, since Enter then took a row."""
    if seen.editor is not None:
        return None
    page, box = _page(asked, index), seen.box
    stood = box.highlighted()

    def read(lines: list[str]) -> pibox.Box | None:
        return _pi_tab(lines, asked, index)
    await native._choose(terminal, page, 1, stood, read, peek=False)   # the Up that follows is the look (CC-184)
    screen = await terminal.arrow("Up")
    fits, unfit = False, None
    for look in range(LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        box, _ = box_on(screen, read)
        unfit = None if box is None else native._pi_unfit(box, page, terminal)
        fits = box is not None and unfit is None
        if fits and pibox.on_freeform(box):
            break
    else:
        raise _Stop(_NOT_SENT, "arrow_stuck" if fits else unfit if unfit == "typed_into" else "arrow_sent")
    if terminal.comment == native.OWED:  # the comment's row is not over the typed one: one row of room
        raise _Stop(_NOT_SENT, "at_terminal")
    await terminal.enter()  # on the typed answer's row, seen: it opens the page's editor and records nothing
    for _ in range(LOOKS_MOST):
        await asyncio.sleep(native.SETTLE_S)
        screen = await terminal.look()
        if _pi_holds(screen, asked, index) == "":
            return stood
    after, _ = box_on(screen, lambda lines: _pi_seen(lines, asked))
    _, lines = await read_now(ctx, session, destination)
    if pinative.batch_result_of(lines, asked.call_id) is not None or after is None or after.on_review \
            or after.at != index or (len(after.answered) > index and after.answered[index]):
        raise nativetext._Done(_UNCERTAIN)  # the Enter took a row after all, or cannot be seen not to have
    raise _Stop(_NOT_SENT, "no_editor")


@dataclass(frozen=True)
class _Form:
    """How one tool's dialog of several questions is answered: `kind`, the type of its calls; `ready`, whether a
    call is one answered so; `labels`, each question's options' labels as the record names them; `seen`, what a
    look shows; `point`, the keys that bring the pointer to an option of the question shown; `prove`, those of
    the review before its Enter; `said`, what the record says came of the call; `way`, the tool's lines of a
    stop (`native._Way`); and for a typed answer (C8.19), `takes`, whether the box of the question shown has the
    row of one, `reach`, the keys that bring that row or its editor up, empty, and `holds`, the words that a
    screen shows in it; and `read`, the reader's verdict of a screen at a step, for the line of a stop."""
    kind: type
    ready: Callable
    labels: Callable
    seen: Callable
    point: Callable
    prove: Callable
    said: Callable
    way: native._Way
    takes: Callable
    reach: Callable
    holds: Callable
    read: Callable


_CLAUDE = _Form(claudenative.Asked, claudeask.as_form,
                lambda asked: [[label for label, _ in question.options] for question in asked.questions],
                _claude_seen, _claude_point, _claude_prove, _claude_said, native._CLAUDE,
                lambda box, asked, index: box.typed is not None, _claude_reach, _claude_holds, _claude_read)
_PI = _Form(pinative.Asked, piask.as_form,
            lambda asked: [[title for title, _ in options] for _, _, options in asked.batch],
            _pi_seen, _pi_point, _pi_prove, _pi_said, native._PI,
            lambda box, asked, index: pibox.typed_row(box, _page(asked, index)), _pi_reach, _pi_holds, _pi_read)


# The step.

def _same(item: dict, shaped: dict) -> bool:
    """Whether `item` is the item that the record and the kept step shape now, in all that John chose by."""
    def rows(one: dict) -> list:
        return [(option["key"], option["label"], option["enabled"]) for option in one["options"]]

    def many(one: dict) -> bool:
        return one.get("select") == SELECT_MANY

    def stands(one: dict) -> tuple:  # where the form stands; what `form.questions` says is not this step's (C8.30)
        return tuple(one["form"].get(key) for key in ("step", "steps", "review"))
    return (item["ask"], stands(item), rows(item), many(item), item["marks"]["needs_pane"]) == (
        shaped["ask"], stands(shaped), rows(shaped), many(shaped), None)


def _shaper(ctx: Context, session: Session, asked: object, progress: Progress) -> dict:
    return piasks.shaped(session, asked, positron_hosts=ctx.cfg.positron_hosts, first_seen=ctx.clock.now(),
                         progress=progress)


async def _pending(ctx: Context, item: dict, session: Session, destination: str | None,
                   form: _Form) -> tuple[object, Progress]:
    """The item's call as the session's record now holds it, pending, one that is answered as a form, and the
    step that the store keeps for it (the module's step 1); or the stop: `gone` where the record shows it pending
    no more, and `not_sent` where the record cannot be read (`no_record`) or the call is no such form
    (`changed`)."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state == "unknown":
        raise _Stop(_NOT_SENT, "no_record")
    if reading.state != "pending" or native_id(session.id, reading.asked.call_id) != item["id"]:
        raise _Stop(_GONE)
    asked = reading.asked
    if not isinstance(asked, form.kind) or not form.ready(asked):
        raise _Stop(_NOT_SENT, "changed")
    return asked, fit(read_forms(ctx.db).get(item["id"]), len(form.labels(asked)))


async def _standing(ctx: Context, item: dict, session: Session, destination: str | None, answer: dict,
                    form: _Form) -> tuple[object, Progress]:
    """The item's call as the session's record now holds it, pending, and the step that the store keeps for it
    (the module's step 1; `_pending`); or the stop: `gone` where the record shows it pending no more, and
    `not_sent` where the record cannot be read, or the item is not what the call and the kept step shape now,
    with an enabled option under John's key."""
    asked, progress = await _pending(ctx, item, session, destination, form)
    shaped = _shaper(ctx, session, asked, progress)
    if answer.get("text") is not None:  # his own words: by the step's Reply, enabled for a typed answer (C8.19)
        reply = shaped["escapes"]["reply"]
        offered = reply["enabled"] and reply["via"] == NATIVE_TEXT
    else:  # an option's key, or at a step that takes several, the keys of those that he checked (CC-179)
        several = answer.get("choices")
        enabled = [option["key"] for option in shaped["options"] if option["enabled"]]
        offered = all(key in enabled for key in ([answer["choice"]] if several is None else several))
    if not _same(item, shaped) or not offered:
        raise _Stop(_NOT_SENT, "changed")
    return asked, progress


def _synced(progress: Progress, seen: Seen, count: int) -> Progress:
    """The kept step put where the dialog stands, as `seen` shows it: at the review, with the answers that it
    shows where it can be read; at a question, with each answer kept that the dialog still shows answered."""
    typed = progress.typed or (False,) * len(progress.answers)
    if seen.on_review:
        if seen.review is None:
            return Progress(count + 1, progress.answers, progress.typed)
        # A typed answer stays one only while the review shows the words that were kept for it.
        return Progress(count + 1, seen.review, typed_of(
            flag and shown == kept for flag, shown, kept in zip(typed, seen.review, progress.answers)))
    return Progress(seen.at + 1, tuple(kept if done else None for kept, done in zip(progress.answers, seen.answered)),
                    typed_of(flag and done for flag, done in zip(typed, seen.answered)))


async def _still(ctx: Context, session: Session, destination: str | None, asked: object, terminal: Terminal,
                 form: _Form) -> None:
    """Before Enter: the record must show this call pending still, since a screen cannot tell this call's dialog
    from the same questions asked again. Or stop `not_sent`, with the tool's line of a stop after its keys where
    any was sent, and else `no_record`."""
    reading, _ = await read_now(ctx, session, destination)
    if reading.state != "pending" or reading.asked.call_id != asked.call_id:
        raise _Stop(_NOT_SENT, form.way.blind if terminal.digits + terminal.arrows else "no_record", blind=True)


async def _advanced(terminal: Terminal, form: _Form, asked: object, index: int, texts: tuple = ()) -> Seen | None:
    """After Enter on an option of the question `index`, or on his own words typed there: what the screen shows
    once that question is ticked and another step is shown, within LOOKS_MOST looks SETTLE_S apart; None where
    it never shows that. `texts` are the typed answers that a review may show (`Progress.texts`)."""
    for _ in range(LOOKS_MOST):
        await asyncio.sleep(native.SETTLE_S)
        seen, _ = box_on(await terminal.look(), lambda lines: form.seen(lines, asked, texts))
        if seen is not None and len(seen.answered) > index and seen.answered[index] \
                and (seen.on_review or (seen.at is not None and seen.at != index)):
            return seen
    return None


@dataclass
class _Tried:
    """What an answer has done at the step that it is at, for the line of a stop there: `called`, whether a
    `calling` record of the answer stands open; `counted`, the step and how many questions the call asks; `stood`,
    the row that the pointer stood on before a key, and `wanted`, the option meant; `sent`, what the keys of a
    step of boxes have left in the dialog (CC-179)."""
    called: bool = False
    counted: tuple[int, int] | None = None
    stood: int | None = None
    wanted: int | None = None
    sent: nativechecks.Sent = field(default_factory=nativechecks.Sent)


async def _placed(terminal: Terminal, form: _Form, asked: object, progress: Progress) -> Seen:
    """Look at the terminal, and hold the dialog to where the store keeps the form (the module's steps 2 and 3):
    what the look shows, the dialog standing at the kept step, and at the review showing the answers kept. Or
    the stop, with no key sent: what the look says of a screen that shows no such dialog; `_Moved` where the
    dialog stands at another step, or its review shows other answers; `at_terminal` for a review that cannot be
    read."""
    count, texts = len(form.labels(asked)), progress.texts()
    seen, why = box_on(await terminal.look(), lambda lines: form.seen(lines, asked, texts))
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
    return seen


async def _fit(ctx: Context, session: Session, destination: str | None, terminal: Terminal, form: _Form,
               asked: object, progress: Progress, seen: Seen, text: str | None,
               boxes: tuple[int, ...] | None) -> None:
    """Before a key of a question's step: the box that `seen` shows must be one that this answer's keys are for,
    his words `text`, the options `boxes` checked, or one option. Or the stop, with no key sent. A review has no
    such box, and passes."""
    if progress.step == len(form.labels(asked)) + 1:
        return
    # A page that stands in its editor, open and empty, takes his words as it is; one that holds words,
    # and every other unfit, gets no key.
    if seen.unfit is not None and not (text is not None and seen.editor == ""):
        raise _Stop(_NOT_SENT, seen.unfit)
    # And a box that shows no row of a typed answer, whatever the call says of it, takes none; but a
    # Pi page that shows a window of its rows has the row where the call gives it one (CC-184).
    if text is not None and seen.editor is None and not form.takes(seen.box, asked, progress.step - 1):
        raise _Stop(_NOT_SENT, "at_terminal")
    if form is _PI and isinstance(seen.box, pibox.Box):
        # What this first look says of a comment's row: seen unticked, or hidden by the window and owed
        native._noted(terminal, seen.box, pibox.fits(seen.box, _page(asked, progress.step - 1)))
    if boxes is not None:
        # A step of boxes whose tab is not drawn with boxes is no dialog that these keys are for
        if not isinstance(seen.box, claudebox.Checks):
            raise _Stop(_NOT_SENT, "other_box")
        # Boxes found checked: someone is answering at the terminal, and nothing is sent
        if seen.box.checked():
            raise _Stop(_NOT_SENT, "boxes_checked")
        # And the dialog must stand the same at a second look, the record read after it, before a key
        await nativechecks.stands(ctx, session, destination, terminal, asked, progress.step - 1, seen.box)


async def _submitted(ctx: Context, session: Session, destination: str | None, terminal: Terminal, form: _Form,
                     asked: object, progress: Progress, seen: Seen, tried: _Tried, wanted: int) -> str:
    """The review's step (the module's steps 5 and 6): its pointer proved on the row that submits, the record
    read again, Enter, and what the record then says came of the call: `answered`, or `uncertain`."""
    tried.wanted, tried.stood = wanted, seen.submit
    await form.prove(terminal, asked, seen, progress)
    await _still(ctx, session, destination, asked, terminal, form)
    await terminal.enter()
    return await native._confirmed(ctx, session, destination, asked, progress, form.said)


async def _entered(ctx: Context, session: Session, destination: str | None, terminal: Terminal, form: _Form,
                   asked: object, progress: Progress, seen: Seen, tried: _Tried, *, choice: int | None = None,
                   boxes: tuple[int, ...] | None = None, text: str | None = None) -> tuple[str, Progress | None]:
    """A question's step (the module's step 4, and its typed answer's and its boxes'): the answer brought into
    the dialog as `seen` shows it, one option `choice`, the options `boxes` checked, or his words `text`; the
    record read again; Enter; and the screen's proof (`_advanced`). `chosen` with where the dialog then stands,
    the answer kept for its question, or `uncertain` with nothing."""
    labels, way = form.labels(asked), form.way
    count, index = len(labels), progress.step - 1
    if boxes is not None:
        # A step of boxes (`nativechecks`, whose steps 5 to 7 these are): each chosen option toggled
        # by its digit and seen, the boxes seen once more, the pointer brought to `Next`
        checks = await nativechecks.check_all(terminal, asked, index, boxes, tried.sent, seen.box)
        await nativechecks.to_action(terminal, asked, index, checks, boxes, tried.sent)
        await nativechecks.still(ctx, session, destination, asked)
        chosen = claudebox.joined(labels[index][number - 1] for number in boxes)
    elif text is None:
        tried.wanted, tried.stood = choice, seen.box.highlighted()
        await form.point(terminal, asked, index, choice, tried.stood)
        await _still(ctx, session, destination, asked, terminal, form)
        chosen = labels[index][choice - 1]
    else:
        holder = SimpleNamespace(holds=lambda screen, asked: form.holds(screen, asked, index))
        tried.stood = await form.reach(ctx, session, destination, terminal, asked, index, seen)
        await nativetext._typed(terminal, holder, asked, text)
        # The screen cannot tell this call's dialog from the same questions asked again: the record can.
        reading, _ = await read_now(ctx, session, destination)
        if reading.state != "pending" or reading.asked.call_id != asked.call_id:
            # The dialog may be gone with its call: as for a question of one (`nativetext.send_text`),
            # the Backspaces go only where a look NOW shows this step's row holding the text still
            shown = holder.holds(await terminal.look(), asked)
            gone = shown == squeezed(text) and await nativetext._erased(terminal, holder, asked, text, shown)
            raise _Stop(_NOT_SENT, way.blind if gone else "text_left", blind=True)
        chosen = text
    await terminal.enter()
    answers = tuple(chosen if at == index else kept for at, kept in enumerate(progress.answers))
    typed = typed_of((text is not None) if at == index else flag for at, flag in enumerate(
        progress.typed or (False,) * count))
    given = Progress(progress.step, answers, typed)
    shown = await _advanced(terminal, form, asked, index, given.texts())
    return (_UNCERTAIN, None) if shown is None else (_CHOSEN, _synced(given, shown, count))


def _said_of(blind: bool, terminal: Terminal, form: _Form, asked: object, tried: _Tried) -> dict:
    """What the line of a form's stop says beside its cause (CC-191; `native.looked`): `step`, the question that
    the answer was at, from 1, the review the step after the last, None where it stopped before it knew; what
    the last look of that step's terminal showed, read for that step; `blind`, the stop's own, and false for an
    end that is no stop of the walk's (`nativetext._Done`; CC-216); and the Backspaces sent, with whether the
    look after the one that took a digit back showed the filter empty (`native._point`). The counts of keys on
    the same line are that step's terminal's alone, since each question is keyed through a terminal of its
    own."""
    step = tried.counted[0] if tried.counted is not None else None
    word = None if asked is None or step is None else lambda lines: form.read(lines, asked, step - 1)
    return {"step": step, "blind": blind, "erased": terminal.erased, "cleared": terminal.cleared,
            **native.looked(terminal, word)}


def _left(stop: _Stop, terminal: Terminal, way: native._Way, tried: _Tried, text: str | None,
          boxes: tuple[int, ...] | None) -> tuple[str | None, int | None]:
    """The line of the stop `stop` and the row or the count that it names: a key that moved the pointer left it
    on another row than the one it stood on (and, in a Pi box, than the one meant): a bare Enter at the terminal
    would take that row, so the answer names it. For a typed answer, only a key of the walk to its row names
    one, as for a box of one question (`nativetext`). A step of boxes names no row: after a digit boxes may
    stand checked, and its line says how many were seen (`boxes_left`); an Up that brought the pointer to the
    options checked none."""
    why, pointer = stop.why, None
    named = stop.why in nativetext._WALKED if text is not None else True
    if boxes is not None:
        pointer = tried.sent.checked if why == "boxes_left" else None
    elif named and terminal.digits + terminal.arrows and stop.outcome == _NOT_SENT \
            and terminal.pointer not in way.unnamed(tried.stood, tried.stood if text is not None else tried.wanted):
        why, pointer = way.moved, terminal.pointer
    return why, pointer


async def send_step(ctx: Context, item: dict, answer: dict, session: Session, terminal: Terminal,
                    destination: str | None) -> dict:
    """Carry `answer`, John's tap on one step of the form `item`, or his own words as the answer to a question's
    step (its `text`; the module's "A typed answer on a step"), to the dialog of `session` (the module's
    docstring), and return the receipt that the answer then has. `terminal` and `destination` are the native
    executor's, which checked the item, the choice or the Reply, and the session before it handed the answer
    over."""
    form = _CLAUDE if session.tool == "claude" else _PI
    way, item_id, text = form.way, item["id"], answer.get("text")
    asked, tried = None, _Tried()
    boxes = None if answer.get("choices") is None else tuple(int(key) for key in answer["choices"])
    more = None if text is None else (lambda: {"typed": terminal.typed, "erased": terminal.erased})
    try:
        async with ctx.locks.lock(session.id):
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            asked, progress = await _standing(ctx, item, session, destination, answer, form)
            count = len(form.labels(asked))
            tried.counted = (progress.step, count)
            seen = await _placed(terminal, form, asked, progress)
            review = progress.step == count + 1
            await _fit(ctx, session, destination, terminal, form, asked, progress, seen, text, boxes)
            # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed for it.
            if not native._unsettled(ctx.db, item_id, answer):
                log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
                return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
            if not native._calling(ctx, item_id, answer):
                raise _Stop(_NOT_SENT, "unbegun")
            tried.called = True
            if review:
                outcome, after = await _submitted(ctx, session, destination, terminal, form, asked, progress, seen,
                                                  tried, int(answer["choice"])), None
            else:
                outcome, after = await _entered(
                    ctx, session, destination, terminal, form, asked, progress, seen, tried, boxes=boxes, text=text,
                    choice=None if boxes is not None or text is not None else int(answer["choice"]))
    except nativetext._Done as done:
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=done.outcome, cause=None,
                  digits=terminal.digits, arrows=terminal.arrows, typed=terminal.typed,
                  **_said_of(False, terminal, form, asked, tried))
        return native._write(ctx, item_id, answer, done.outcome, ctx.clock.now(), digits=terminal.digits,
                             arrows=way.arrows(terminal), step=tried.counted, more=None if more is None else more())
    except _Moved as moved:
        log_event("native.other_step", target=item_id, answer=answer["answer_id"], step=moved.progress.step)
        return native._write(ctx, item_id, answer, _NOT_SENT, ctx.clock.now(), why="other_step",
                             progress=moved.progress,
                             shaped=lambda: _shaper(ctx, session, asked, moved.progress))
    except _Stop as stop:
        why, pointer = _left(stop, terminal, way, tried, text, boxes)
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  digits=terminal.digits, arrows=terminal.arrows,
                  **_said_of(stop.blind, terminal, form, asked, tried))
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if tried.called else None, arrows=way.arrows(terminal),
                             step=tried.counted if tried.called else None, more=None if more is None else more())
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=terminal.digits,
                         arrows=way.arrows(terminal), step=tried.counted, progress=after,
                         shaped=None if after is None else lambda: _shaper(ctx, session, asked, after),
                         more=None if more is None else more())


# A form answered whole (C8.30).

@dataclass(frozen=True)
class _One:
    """One answer of a form answered whole, as it is entered: exactly one of `choice`, its option's number,
    `boxes`, the numbers of the options checked, ascending, and `text`, his own words; and `kept`, what the store
    keeps of it once it is entered (`Progress.answers`): the option's label as the record names it, the labels
    joined as the review joins them, or the words."""
    kept: str
    choice: int | None = None
    boxes: tuple[int, ...] | None = None
    text: str | None = None


def _carried(ctx: Context, session: Session, asked: object, form: _Form, whole: dict) -> tuple[_One, ...]:
    """The answers that `whole` carries, the `form` of an answer of a whole form, one for each question from its
    `from` on, held to the call `asked` as the record holds it NOW; or the stop `changed`, with no key sent. The
    form that the call shapes now, one that the inbox answers, must have the digest that the answer names
    (`model.form_digest`: every question's words, its options' keys and labels, whether it takes several and
    whether it takes his words), and as many questions from `from` on as there are answers. And each answer must
    be one that its question takes now: one enabled option's key for a question of one; the keys of enabled
    options, in their order and none twice, for a question that takes several; words where it takes words."""
    labels = form.labels(asked)
    shaped = _shaper(ctx, session, asked, Progress(1, (None,) * len(labels)))
    questions, first = (shaped["form"] or {}).get("questions"), whole["from"] - 1
    if questions is None or shaped["marks"]["needs_pane"] is not None or form_digest(shaped) != whole["digest"] \
            or len(whole["answers"]) != len(questions) - first:
        raise _Stop(_NOT_SENT, "changed")
    carried = []
    for index, (question, answer) in enumerate(zip(questions[first:], whole["answers"]), first):
        enabled = [option["key"] for option in question["options"] if option["enabled"]]
        many, one = question["select"] == SELECT_MANY, None
        if answer.get("text") is not None:
            if question["typed"] is True:
                one = _One(answer["text"], text=answer["text"])
        elif answer.get("choices") is not None:
            keys = answer["choices"]
            if many and keys and [key for key in enabled if key in keys] == keys:
                boxes = tuple(int(key) for key in keys)
                one = _One(claudebox.joined(labels[index][number - 1] for number in boxes), boxes=boxes)
        elif not many and answer.get("choice") in enabled:
            one = _One(labels[index][int(answer["choice"]) - 1], choice=int(answer["choice"]))
        if one is None:
            raise _Stop(_NOT_SENT, "changed")
        carried.append(one)
    return tuple(carried)


def _holds(progress: Progress, carried: tuple[_One, ...], first: int) -> bool:
    """Whether every question from the answer's first, `first` from 0, up to the kept step holds the answer that
    the answer carries for it, as the store keeps one: the label, the joined labels, or his words with their
    mark that they were typed."""
    typed = progress.typed or (False,) * len(progress.answers)
    return all(progress.answers[index] == one.kept and typed[index] is (one.text is not None)
               for index, one in enumerate(carried, first) if index < progress.step - 1)


def _still_kept(progress: Progress, after: Progress, first: int) -> Progress:
    """`after`, where the dialog was seen to stand once a question was entered, with each question before the
    answer's first, `first` from 0, holding still what `progress` kept for it, where it kept an answer. A review's
    own word of such a question is taken only where nothing was kept, a question answered at the terminal, as a
    step takes it; where an answer was kept, John was shown that one, so a review that shows another there is
    one that shows other answers than are kept, and is not submitted (`_placed`)."""
    was = progress.typed or (False,) * len(progress.answers)
    now = after.typed or (False,) * len(after.answers)
    held = [index < first and kept is not None for index, kept in enumerate(progress.answers)]
    return Progress(after.step,
                    tuple(kept if stays else seen for stays, kept, seen in zip(held, progress.answers, after.answers)),
                    typed_of(flag if stays else seen for stays, flag, seen in zip(held, was, now)))


async def send_form(ctx: Context, item: dict, answer: dict, session: Session, destination: str | None) -> dict:
    """Carry `answer`, the one answer to the form `item` that answers it whole (its `form`; the module's "A form
    answered whole"), to the dialog of `session`, and return the receipt that the answer then has. `destination`
    is the native executor's, which checked the item and the session before it handed the answer over.

    It is a loop around what a step is made of (`_pending`, `_placed`, `_fit`, `_entered`, `_submitted`), a round
    a question and a last one for the review, and it ends as a step ends, by the same write (`native._write`):
    the review's `recorded`; `uncertain` after an Enter that was not proved; `other_step`, the item put where the
    dialog is; and every stop that sent nothing more, kept for another try or ended as its cause has it (C8.21).
    Its rounds are bounded by its own rule: each is at a later step than the one before it.
    Between two questions `native.stepped` writes what was proved and what begins. A `calling` record of the
    answer stands open from its first key on, so a stop in a later round that sends no key writes its outcome's
    record all the same, with the keys of that round, none."""
    form = _CLAUDE if session.tool == "claude" else _PI
    way, item_id, whole = form.way, item["id"], answer["form"]
    first = whole["from"] - 1
    asked, tried, one, after = None, _Tried(), None, None
    entered = None  # the last question that this run entered, from 0: every round after it is at a later step
    terminal = Terminal(ctx, session, destination)

    def kept() -> dict:
        log_event("native.settled_elsewhere", target=item_id, answer=answer["answer_id"])
        return native._kept(ctx.db, answer["device_id"], answer["answer_id"])

    def more() -> dict | None:  # of a typed answer, the characters typed and the Backspaces: counts, never words
        return None if one is None or one.text is None else {"typed": terminal.typed, "erased": terminal.erased}

    def text_and_boxes() -> tuple:
        return (None, None) if one is None else (one.text, one.boxes)
    try:
        async with ctx.locks.lock(session.id):
            while True:
                if not native._unsettled(ctx.db, item_id, answer):
                    return kept()
                asked, progress = await _pending(ctx, item, session, destination, form)
                count = len(form.labels(asked))
                tried.counted, tried.stood, tried.wanted = (progress.step, count), None, None
                tried.sent = nativechecks.Sent()
                carried = _carried(ctx, session, asked, form, whole)
                seen = await _placed(terminal, form, asked, progress)
                at = progress.step - 1
                # The dialog stands where the store keeps the form. It is this answer's to go on with only where
                # that is at or after its first question, every question between holding what it carries; and
                # only after every question that this run has entered, so that no question is typed twice by
                # this rule and not by the dialog's going on: a dialog that a proved step left at that question
                # or before it, as Tab at the terminal brings one back, gets no key.
                if at < first or not _holds(progress, carried, first) or (entered is not None and at <= entered):
                    raise _Moved(_synced(progress, seen, count))
                one = None if at == count else carried[at - first]
                await _fit(ctx, session, destination, terminal, form, asked, progress, seen, *text_and_boxes())
                # Settled while this waited, as the tick settles an answer held past its bound: nothing is typed.
                if not native._unsettled(ctx.db, item_id, answer):
                    return kept()
                if not tried.called and not native._calling(ctx, item_id, answer):
                    raise _Stop(_NOT_SENT, "unbegun")
                tried.called = True
                if one is None:  # the review, which lists what was entered: submitted by this answer itself
                    outcome, after = await _submitted(ctx, session, destination, terminal, form, asked, progress,
                                                      seen, tried, 1), progress
                    break
                outcome, after = await _entered(ctx, session, destination, terminal, form, asked, progress, seen,
                                                tried, choice=one.choice, boxes=one.boxes, text=one.text)
                if outcome != _CHOSEN:
                    break
                after = _still_kept(progress, after, first)
                if not native.stepped(ctx, item_id, answer, ctx.clock.now(), progress=after, step=tried.counted,
                                      digits=terminal.digits, arrows=way.arrows(terminal), more=more()):
                    return native._kept(ctx.db, answer["device_id"], answer["answer_id"])
                # The next question is looked at and keyed through a terminal of its own: the arrows of one answer
                # are counted a terminal (ARROWS_MOST), and a form's questions are not one answer's rows. The
                # `calling` record that stands open is that step's from here, whatever stops it, its record's
                # read among them.
                terminal, one, entered = Terminal(ctx, session, destination), None, at
                tried.counted, tried.stood, tried.wanted = (after.step, count), None, None
    except nativetext._Done as done:
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=done.outcome, cause=None,
                  digits=terminal.digits, arrows=terminal.arrows, typed=terminal.typed,
                  **_said_of(False, terminal, form, asked, tried))
        return native._write(ctx, item_id, answer, done.outcome, ctx.clock.now(), digits=terminal.digits,
                             arrows=way.arrows(terminal), step=tried.counted, more=more())
    except _Moved as moved:
        stands = moved.progress
        log_event("native.other_step", target=item_id, answer=answer["answer_id"], step=stands.step)
        return native._write(ctx, item_id, answer, _NOT_SENT, ctx.clock.now(), why="other_step", progress=stands,
                             digits=terminal.digits if tried.called else None, arrows=way.arrows(terminal),
                             step=tried.counted if tried.called else None,
                             shaped=lambda: _shaper(ctx, session, asked, stands))
    except _Stop as stop:
        why, pointer = _left(stop, terminal, way, tried, *text_and_boxes())
        log_event("native.stopped", target=item_id, answer=answer["answer_id"], outcome=stop.outcome, cause=why,
                  digits=terminal.digits, arrows=terminal.arrows,
                  **_said_of(stop.blind, terminal, form, asked, tried))
        return native._write(ctx, item_id, answer, stop.outcome, ctx.clock.now(), why=why, pointer=pointer,
                             digits=terminal.digits if tried.called else None, arrows=way.arrows(terminal),
                             step=tried.counted if tried.called else None, more=more())
    # The review's submit, confirmed by the record or not; or a question's Enter that the screen did not prove.
    return native._write(ctx, item_id, answer, outcome, ctx.clock.now(), digits=terminal.digits,
                         arrows=way.arrows(terminal), step=tried.counted, more=more(),
                         shaped=(lambda: _shaper(ctx, session, asked, after)) if outcome == _ANSWERED else None)
