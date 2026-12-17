"""A Claude session's question whose transcript line is late, read from its terminal's screen (CC-178; the
contracts' C8.20): the part of the reader (`readers.pinative.PiNative._screened`) for a Claude session whose
transcript reads `none` while the router holds an open card of a menu for it.

**Why.** Claude Code writes the line of an `AskUserQuestion` call to the session's transcript when it chooses to,
and was seen (2.1.336, a session mirrored by Remote Control, 2026-12-08) to write one more than seven minutes after
its dialog opened, by every sign only together with its result. Until the line is there the transcript reads as it
did before the question: `none`, rightly, of the file as it stands. The call's own item is then never made, and
John sees no question that he can answer, though the dialog stands in the pane and the scanner has made its card.

**When the pane is looked at.** Only for a Claude session with no script that asks (a Code Mode session's dialog
is `_screened`'s own), whose transcript reads `none`, and for which the engine has said that the router holds an
open card of a menu (`PiNative.menus`); and, once a question was read so, for as long as its dialog stands,
whatever comes of the card. One command a round that sends no key (`executors.native.Terminal.look`), under the
rules of a Code Mode session's dialog:

- no dialog in the pane: the transcript's own reading, `none`. The card is of something else, or is over.
- a look that failed, a pane in a mode of tmux's own, a tmux name out of its form: `unknown`, `screen-unread`.
- a dialog that is none of one question with a typed answer's row that holds nothing, so a dialog of several
  questions, of a question that takes several options, of options with previews, or with words typed into it:
  `unknown`, `screen-unfit`. It stays the terminal's, under the scanner's card.
- a dialog seen so for the first time, or another than the last look showed: `unknown`, `screen-once`.
- the same dialog as the look before: `pending`, with the question as the screen draws it
  (`executors.claudebox.asked_on`), marked as read from the screen (`claudenative.Asked.screen`). Its call's id is
  made of the card's row and the dialog's words (`claudenative.menu_call`), so a gateway started anew gives the
  same dialog the same item; its time is the card's.

A dialog whose top or foot is off the screen is no dialog that is read (`executors.claudebox`), and no label of a
dialog is held to a second witness here, as a Code Mode session's is held to its script: in the layout before
Claude Code 2.1.346 a label long enough to wrap is shown with its later lines as its description; in 2.1.346's, a
dialog with a row whose label may not end on its first line (`claudebox.Row.whole`) is not read from the screen
alone at all (`screen-unfit`, CC-193). Every word shown is the dialog's own, and the answer
chooses a row by its number, which the screen is looked at for again before a key is sent
(`executors.nativescreen.send_menu`).

**One row, whichever comes first.** The question read from the screen is kept with the dialog that it was read of.
When the transcript then shows a call pending whose one question is that dialog's (`claudebox.fits`), the line has
come: the question that is published stays the one read from the screen, id and words, so its item is neither
closed nor made again, and the pane is looked at no more, since the transcript now says that the call stands.
When that call is pending no longer, or where the line came together with its result so that the transcript
never showed it pending, the reading is the transcript's again and the item goes as an answered call's does. A
pending call that is not the dialog's is read as the transcript has it. A transcript that shows its call pending
with nothing kept, as nearly every question's does, is read as ever, and its pane is never looked at.

The log has one line when a question is first read so, `pinative.menu_from_screen`, with the session's id, the
card's, the card's age in seconds, the count of options and the length of the question; and one when the line of
such a question comes while it stands, `pinative.menu_row_joined`, with how many seconds after the card was made.
"""
from typing import TYPE_CHECKING

from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import Session

if TYPE_CHECKING:  # the reader's own module imports this one inside a function
    from agent_inbox.readers.pinative import PiNative, Reading


def forget(reader: "PiNative", session_id: str) -> None:
    """Drop what is kept of a question of the session read from its screen, and of the last look."""
    reader._menu_seen.pop(session_id, None)
    reader._menu_kept.pop(session_id, None)


async def screened(reader: "PiNative", session: Session, reading: "Reading") -> "Reading":
    """The reading to keep for the Claude session `session` in place of `reading`, its transcript's own, which
    shows no script that asks (the module's docstring)."""
    from agent_inbox.executors import claudebox  # which imports the reader's module
    from agent_inbox.readers import claudenative
    from agent_inbox.readers.pinative import Reading, unknown
    kept = reader._menu_kept.get(session.id)  # the question published, its dialog, and whether its line has come
    if reading.state == "pending":
        asked = reading.asked
        if kept is None or not isinstance(asked, claudenative.Asked) or len(asked.questions) != 1 \
                or claudebox.fits(kept[1], asked.questions[0]) is not None:
            forget(reader, session.id)
            return reading
        if not kept[2]:
            reader._menu_kept[session.id] = (kept[0], kept[1], True)
            log_event("pinative.menu_row_joined", session=session.id, card=claudenative.menu_card(kept[0].call_id),
                      late=int(reader._ctx.clock.now() - kept[0].asked_at))
        reader._scripted[session.id] = reading  # the transcript's own, which the next round is judged by
        return Reading("pending", kept[0])
    if reading.state != "none":
        return reading  # nothing is known of the transcript: nothing is made of the screen, and nothing dropped
    if kept is not None and kept[2]:  # its call is pending no more: answered, or dismissed
        forget(reader, session.id)
        kept = None
    card = reader._menu_cards.get(session.id)
    if kept is None and card is None:
        reader._menu_seen.pop(session.id, None)
        return reading
    reader._scripted[session.id] = reading
    try:
        box, said = await reader._claude_dialog(session)
    except Exception as error:
        log_event("pinative.look_failed", session=session.id, error=type(error).__name__.lower())
        box, said = None, unknown("screen-unread")
    if box is None:
        reader._menu_seen.pop(session.id, None)
        if said.state != "none":
            return said  # nothing was seen: what is kept stands
        reader._menu_kept.pop(session.id, None)
        return reading
    question = claudebox.asked_on(box)
    if kept is not None and kept[0].questions[0] == question:
        return Reading("pending", kept[0])
    reader._menu_kept.pop(session.id, None)  # another dialog than the one kept
    if card is None:
        reader._menu_seen.pop(session.id, None)
        return reading
    if reader._menu_seen.get(session.id) != question:
        reader._menu_seen[session.id] = question
        return unknown("screen-once")
    asked = claudenative.Asked(claudenative.menu_call(card[0], question), card[1], (question,), screen=True)
    reader._menu_kept[session.id] = (asked, box, False)
    log_event("pinative.menu_from_screen", session=session.id, card=card[0],
              age=int(reader._ctx.clock.now() - card[1]), options=len(question.options),
              chars=len(question.question))
    return Reading("pending", asked)
