"""pi-warden's approval dialog, witnessed by the record and the screen together (John's word of 2026-12-04): the
part of the background reader (`readers.pinative.PiNative`) that finds the dialog which pi-warden opens in its
confirm mode.

**Why both.** While the dialog stands, the session's record shows the held call as it shows any call at work:
the newest assistant's message, the call in it, no result (`readers.wardenheld`). pi-warden writes nothing until
the answer. And a screen alone proves nothing: words of a session's own can draw anything. So a call is a
question only where the record shows it with no result AND the screen shows pi-warden's dialog whole
(`executors.wardenbox.read`) AND the dialog's body is that call's and no other's (`wardenbox.asked_by`).

**When the pane is looked at.** Most calls with no result are commands that run, and a look at a remote's pane
is one more ssh command. So the pane is looked at only once the same calls have stood with no result at two
readings in a row: the first reading of them says what the record says, `none`, and the next looks. While the
calls stand, each round looks again, by one command that sends no key (`executors.native.Terminal.look`). Where
the store holds an item of one of those calls open, or with John's answer to it on its way (`_stands`), as after
the gateway's restart, the first reading is `unknown`, `screen-unread`, which closes nothing: the look decides
(CC-237).

**The second reading comes soon, for a session of this host** (the coordinator's ruling of 2026-12-04: a held
call blocks its session, and its row came a whole round after its dialog). The first reading of such calls
starts a timer of that session's own, SOON_S; when it ends the session's record is read again
(`PiNative.record_now`), and where it shows the same calls with no result still, the pane is looked at and the
reading kept is what that look gives, as a round's is (`_again`). A command that ended meanwhile, other calls,
a turn that is over: no look, and the next round reads the record as ever. A round that reads the session
first takes the timer's place, and so does anything else that this reader makes of the session meanwhile: a
timer writes only while it is still the session's own, asked again after everything that it awaited. A
session that the catalog lists no more is neither read nor looked at. So the item of a held call comes SOON_S
and a look after the round that first reads its call, and no longer a round after it. A session of another
host has no timer here: its second reading is its host's early read, SOON_S after the read that first shows
the calls, by the host's own one command (`readers.pinative.PiNative.refresh_early`; CC-151).

**What a look gives** (`screened`):

- no dialog in the pane: the record's own reading, `none`. The command runs, or the dialog was answered.
- the dialog whole, its body one waiting call's: `pending`, with that call and what the dialog says
  (`readers.wardenheld.WardenAsked`). Two held calls of one message are two dialogs, one after the other, and
  two questions.
- a part of a dialog that is not whole, its foot cut off by a short pane, its title wrapped by a narrow one or
  going on (`/warden test`'s `(demo)`), other rows, other keys; the same selector under any other title; a
  dialog whose body is no waiting call's, or two calls': `unknown`, `screen-unfit`. Nothing is shown that
  cannot be answered (J99), and the session is one of Health's unread sessions, `dialog_unread`, once
  `pinative.DIALOG_UNREAD_AFTER_S` have passed since the first such look of those calls, as for a goal draft's
  dialog: it waits on John, and no item says so.
- no dialog of pi-warden's, and none of pi-goal-x's that its readers make a question of
  (`readers.goaldialogs`): a select dialog in their questionnaire's frame, a script's among them, is what
  `readers.selectscreen` makes of it (CC-231).
- a look that failed, a pane in a mode of tmux's own, no terminal that the gateway may look at: where the
  reading kept till now was one of these calls' dialog, or the store holds an item of one of them open
  (`_stands`) and the session is not one that died (`_died`), `unknown`, `screen-unread`, which closes nothing,
  however many such looks come in a row; else
  the record's own reading, `none`, as before there was any look: the record does not say that a dialog is there
  at all. Neither is counted toward Health: a session that merely runs a command is none
  that waits on him.

The log has one line when a session's waiting calls are first not seen as a question for a cause,
`pinative.warden_unseen`, with the session's id and the cause and no word of a call.
"""
import asyncio
from typing import TYPE_CHECKING

from agent_inbox.logrule import log_event
from agent_inbox.readers import goaldialogs, selectscreen
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.scanstate import HERA
from agent_inbox.readers.wardenheld import CONFIRM_CALL, WardenAsked, command_of, path_of

if TYPE_CHECKING:  # the reader's own module imports this one inside a function
    from agent_inbox.readers.pinative import PiNative, Reading

NO_DIALOG = "no-dialog"  # the cause of a look that read the pane and found no dialog in it at all
# How long after the first reading of calls with no result a session of this host is read again, and its pane
# looked at where they wait still. Long enough that most commands have ended, and cost no look; short beside a
# round, since a call that pi-warden holds blocks its session until John answers.
SOON_S = 3.0
_UNREAD = ("no_terminal", "scrolled", "look-failed")  # the causes that are a look's, and say nothing of a dialog
_UNSEEN, _LOOK_FAILED = "pinative.warden_unseen", "pinative.look_failed"  # the log's events of this module's looks


def asked_of(reading: "Reading", call_id: str, said: tuple[str, ...]) -> WardenAsked | None:
    """The question of the waiting call `call_id` of `reading`, under a dialog that says `said`; None where the
    reading shows no such call."""
    for waiting_id, tool, arguments in reading.waiting:
        if waiting_id == call_id and isinstance(tool, str):
            return WardenAsked(CONFIRM_CALL + call_id, reading.waiting_at, tool, command_of(tool, arguments),
                               path_of(tool, arguments), tuple(said))
    return None


async def screened(reader: "PiNative", session: Session, reading: "Reading") -> "Reading | None":
    """The reading to keep for `session`, a Pi session, in place of `reading`, its record's own, where that
    shows calls with no result (the module's docstring); None for any other reading, which the reader goes on
    with as before."""
    from agent_inbox.readers.pinative import unknown  # which imports this module inside a function
    ids = _waiting(reading)
    reader._warden_soon.pop(session.id, None)  # this reading takes the place of whatever a timer would read
    if not ids:
        reader._warden_waiting.pop(session.id, None)
        return None
    reader._scripted[session.id] = reading  # the file as it is: the pane is looked at again while the calls wait
    if reader._warden_waiting.get(session.id) != ids:  # first read so: most such calls are commands that run
        reader._warden_waiting[session.id] = ids
        _seen(reader, session, CONFIRM_CALL + ",".join(ids), None, _UNSEEN)
        if session.host == HERA:  # and this host's session is read again soon, not a round later
            reader._warden_soon[session.id] = asyncio.get_running_loop().create_task(_again(reader, session, ids))
        return unknown("screen-unread") if _stands(reader, session, ids) else reading
    found, cause = await _look(reader, session, reading, _on_screen, _LOOK_FAILED)
    return _kept(reader, session, reading, ids, found, cause)


def _stands(reader: "PiNative", session: Session, ids: tuple[str, ...], head: str = CONFIRM_CALL) -> bool:
    """Whether the store holds open, or with its answer on its way, an item of `session` that is of one of the
    waiting calls `ids` (CC-237): pi-warden's dialog's, under `head`, or Codex's under its own; one of pi-goal-x's
    two; or a select dialog's. What a reader has not seen, after its start or for want of a look, closes none."""
    from agent_inbox.store import open_items  # which imports the reader's module
    db = getattr(getattr(reader, "_ctx", None), "db", None)
    if db is None:
        return False
    for item in open_items(db):
        call = item["native"].get("tool_use_id")
        if item["asker"]["session_id"] == session.id and isinstance(call, str) and any(
                call == head + call_id or goaldialogs.call_of(call) == call_id
                or selectscreen._of_call(call, call_id) for call_id in ids):
            return True
    return False


def _waiting(reading: "Reading") -> tuple[str, ...]:
    """The ids of the calls that `reading`, a record's own, shows with no result, in their order."""
    return tuple(call_id for call_id, _, _ in (reading.waiting if reading.state == "none" else ()))


async def _again(reader: "PiNative", session: Session, ids: tuple[str, ...]) -> None:
    """The timer of `session`, one of this host's, begun at the first reading of the calls `ids` with no result
    (the module's docstring): after SOON_S its record is read again, and where the same calls wait still its
    pane is looked at and the reading kept is that look's. It reads and writes only while it is the session's
    own timer still, asked after each thing that it awaited: a round that read the session meanwhile, a session
    that the reader forgot and the reader's end each take that from it. A session that the catalog lists no
    more, or as another tool's, is left alone."""
    me = asyncio.current_task()

    def mine() -> bool:
        return reader._warden_soon.get(session.id) is me
    try:
        await asyncio.sleep(SOON_S)
        catalog = reader._ctx.catalog
        listed = session if catalog is None else catalog.session(session.id)
        if not mine() or listed is None or listed.tool != "pi" or listed.host != HERA:
            return
        reading, _ = await reader.record_now(listed)
        if not mine() or _waiting(reading) != ids:  # a result, other calls, a turn that is over: the round's to read
            return
        found, cause = await _look(reader, listed, reading, _on_screen, _LOOK_FAILED)
        if not mine():
            return
        reader._scripted[session.id] = reading
        reader._keep(session.id, _kept(reader, listed, reading, ids, found, cause))
        reader._at[session.id] = reader._ctx.clock.now()
    except Exception as error:  # a timer that fails is the next round's to make good
        log_event("pinative.soon_failed", session=session.id, error=type(error).__name__.lower())
    finally:
        if mine():
            del reader._warden_soon[session.id]


def stop(reader: "PiNative") -> None:
    """End every timer of `reader`'s, at its own end."""
    for timer in reader._warden_soon.values():
        timer.cancel()
    reader._warden_soon.clear()


async def _look(reader: "PiNative", session: Session, reading: "Reading", on_screen, event: str
                ) -> tuple["Reading | None", str | None]:
    """`on_screen`, a module's own `_on_screen`, with a look that fails for any reason as one that could not be
    had, logged as `event`."""
    from agent_inbox.readers.pinative import unknown  # which imports this module inside a function
    try:
        return await on_screen(reader, session, reading)
    except Exception as error:
        log_event(event, session=session.id, error=type(error).__name__.lower())
        return unknown("screen-unread"), "look-failed"


def _kept(reader: "PiNative", session: Session, reading: "Reading", ids: tuple[str, ...],
          found: "Reading | None", cause: str | None) -> "Reading":
    """The reading to keep for `session` once a look at its pane gave `found` for `cause` (`_on_screen`), in
    place of `reading`, its record's own, which shows the calls `ids` with no result; and the note of it for the
    log and for Health (`_seen`)."""
    from agent_inbox.readers.pinative import Reading  # which imports this module inside a function
    _seen(reader, session, CONFIRM_CALL + ",".join(ids), cause, _UNSEEN)
    if cause in _UNREAD:  # nothing was seen: a dialog's item that stands is not closed by it, and nothing else is said
        kept = reader._readings.get(session.id)
        stood = kept is not None and kept.state == "pending" and (
            (isinstance(kept.asked, WardenAsked) and kept.asked.call_id in {CONFIRM_CALL + call_id for call_id in ids})
            or goaldialogs.call_of(getattr(kept.asked, "call_id", "")) in ids  # or one of pi-goal-x's two
            or selectscreen.call_of(getattr(kept.asked, "call_id", "")) in ids)  # or a select dialog's (CC-231)
        return found if stood or (_stands(reader, session, ids) and not _died(session, cause)) else reading
    return found if isinstance(found, Reading) else reading


def _died(session: Session, cause: str | None) -> bool:
    """Whether `session` died, as far as a look can tell: its pane gave no terminal, and agent-deck lists it `error`
    (a pane gone with no exit code; every waiting dialog of a host after its reboot). Its dialog's item is then held
    by nothing (`_stands`), and leaves as before CC-237."""
    return cause == "no_terminal" and session.status == "error"


def _seen(reader: "PiNative", session: Session, key: str, cause: str | None, event: str) -> None:
    """Note what a look made of the waiting calls `key` of `session`: the log's one line for a new cause, `event`,
    and, for a cause that is a dialog's own, the beginning of the run that Health counts
    (`PiNative.unread_sessions`); a question, a pane with no dialog and a look that could not be had each end
    such a run."""
    if cause is None or cause == NO_DIALOG:
        reader._goal_unseen.pop(session.id, None)
        reader._goal_unread.pop(session.id, None)
        return
    if reader._goal_unseen.get(session.id) != (key, cause):
        reader._goal_unseen[session.id] = (key, cause)
        log_event(event, session=session.id, cause=cause)
    if cause in _UNREAD:
        reader._goal_unread.pop(session.id, None)
    elif reader._goal_unread.get(session.id, ("",))[0] != key:  # these calls' first look of the kind
        reader._goal_unread[session.id] = (key, reader._ctx.clock.now(), session.host)


async def _on_screen(reader: "PiNative", session: Session, reading: "Reading") -> tuple["Reading | None", str | None]:
    """What the session's pane gives now of the waiting calls of `reading` (`screened`): the reading to keep,
    None for the record's own, and why it is no question, None where it is one."""
    from agent_inbox.executors import native, wardenbox  # which import the reader's module
    from agent_inbox.readers.pinative import Reading, unknown
    seen, destination = reader._pane(session)
    if not seen:
        return unknown("screen-unread"), "no_terminal"
    screen = await native.Terminal(reader._ctx, session, destination).look()
    why = native.unseen(screen)
    if why is not None:
        return unknown("screen-unread"), why
    box = wardenbox.read(screen[1:])
    if box is None:  # none of pi-warden's: one of pi-goal-x's two, where a call of its tools waits (C8.29), or else
        # a select dialog in their frame, a script's among them (CC-231)
        return selectscreen.after(reader, session, reading, screen[1:], *goaldialogs.on_screen(reading, screen[1:]))
    if isinstance(box, str):
        return unknown("screen-unfit"), box
    call_id = wardenbox.asked_by(box, reading.waiting)
    asked = None if call_id is None else asked_of(reading, call_id, box.said)
    if asked is None:
        return unknown("screen-unfit"), "match"
    return Reading("pending", asked), None
