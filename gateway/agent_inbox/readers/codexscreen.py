"""Codex's approval dialogs, witnessed by the record and the screen together (the contracts' C8.28): the part of
the reader of Codex sessions (`readers.codexnative.CodexRecords`) that finds the dialog in which Codex asks
whether a command may run, or a patch be applied.

**Why both.** While the dialog stands, the session's record shows its call as it shows any call at work: a
`function_call` of the newest turn with no output (`readers.codexnative`). Codex writes nothing of the asking.
And a screen alone proves nothing: words of a session's own can draw anything. So a call is a question only where
the record shows it with no output AND no other call waits beside it AND the screen shows the dialog whole
(`executors.codexbox.read_approval`) AND the dialog's body is that call's own (`codexbox.asked_by`).

**When the pane is looked at.** Only where a call of the tool that runs commands, EXEC_TOOL, waits: Codex asks
of no other call in this dialog that was seen. Most such calls are commands that run, so the pane is looked at
only once the same calls have stood with no output at two readings in a row: the first reading of them says
what the record says, `none`, and starts a timer of that session's own, SOON_S, after which the record is read
again and, where the same calls wait still, the pane is looked at, by one command that sends no key
(`executors.native.Terminal.look`). A round that reads the session first takes the timer's place. While the
calls stand, each round looks again.

**What a look gives** (`screened`):

- no dialog in the pane: the record's own reading, `none`. The command runs, or the dialog was answered.
- the dialog whole, one call waiting, the body its own: `pending`, with that call and what the dialog says
  (`readers.codexnative.CodexApproval`).
- a dialog whole while more than one call waits: `unknown`, `screen-unfit`, by the cause `several`. Codex
  writes no output of any call of a message while a dialog of one of them stands, so the calls of one message
  wait together, and the body alone does not say safely which of them a dialog is (`codexbox.asked_by`): such
  a dialog is answered at the terminal.
- a dialog that is not whole, its body cut by a short pane, its title wrapped by a narrow one; a dialog of the
  same frame under any other title; one whose body is not the waiting call's own: `unknown`,
  `screen-unfit`. Nothing is shown that cannot be answered (J99), and the session is one of Health's unread
  sessions, `dialog_unread`, once `pinative.DIALOG_UNREAD_AFTER_S` have passed since the first such look of
  those calls: it waits on John, and no item says so.
- a look that failed, a pane in a mode of tmux's own, no terminal that the gateway may look at: where the
  reading kept till now was one of these calls' dialog, whose item may stand, `unknown`, `screen-unread`, which
  closes nothing; else the record's own reading. Neither is counted toward Health.

The log has one line when a session's waiting calls are first not seen as a question for a cause,
`codexnative.dialog_unseen`, with the session's id and the cause and no word of a call.
"""
import asyncio
from typing import TYPE_CHECKING

from agent_inbox.ids import TMUX_NAME
from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.codexnative import APPROVAL_CALL, EXEC_TOOL, TOOL, CodexApproval
from agent_inbox.readers.scanstate import HERA

if TYPE_CHECKING:  # the reader's own modules import this one inside a function
    from agent_inbox.executors.codexbox import Approval
    from agent_inbox.readers.codexnative import CodexRecords
    from agent_inbox.readers.pinative import PiNative, Reading

NO_DIALOG = "no-dialog"  # the cause of a look that read the pane and found no dialog in it at all
SOON_S = 3.0  # how long after the first reading of waiting calls the session is read again, and its pane looked at
_UNREAD = ("no_terminal", "scrolled", "look-failed")  # the causes that are a look's, and say nothing of a dialog


def asked_of(reading: "Reading", call_id: str, box: "Approval") -> CodexApproval | None:
    """The question of the waiting call `call_id` of `reading`, under the dialog `box`; None where the reading
    shows no such call. The command, the reason and the patch are the record's own; the environment's word is
    the screen's; a command's directory is the record's, its call's `workdir` under the turn's own; and a
    patch's destinations are the screen's whole paths, each said as the record has it where the two agree
    (`codexbox.destination`; CC-174)."""
    from agent_inbox.executors import codexbox  # which imports the reader's module
    for waiting_id, _, arguments in reading.waiting:
        if waiting_id == call_id and isinstance(arguments, dict) and isinstance(arguments.get("cmd"), str):
            reason = arguments.get("justification")
            reason = reason if isinstance(reason, str) and reason.strip() else None
            directory = codexbox.directory_of(arguments.get("workdir"), reading.where)
            if box.kind == "edits":
                files = codexbox.files_of(arguments["cmd"]) or ()
                paths = codexbox.placed(codexbox.destinations_of(box) or (), files) or ()
                where = tuple(codexbox.destination(path, file, directory) for path, file in zip(paths, files))
                return CodexApproval(APPROVAL_CALL + call_id, reading.waiting_at, "edits", arguments["cmd"], files,
                                     reason, None, destinations=where)
            said = codexbox.command_of(box)
            return CodexApproval(APPROVAL_CALL + call_id, reading.waiting_at, "command", arguments["cmd"], (),
                                 reason, None if said is None else said[0], directory=directory)
    return None


def _waiting(reading: "Reading") -> tuple[str, ...]:
    """The ids of the calls of EXEC_TOOL that `reading`, a record's own, shows with no output, in their order."""
    return tuple(call_id for call_id, tool, _ in (reading.waiting if reading.state == "none" else ())
                 if tool == EXEC_TOOL)


async def screened(records: "CodexRecords", reader: "PiNative", session: Session, reading: "Reading") -> "Reading":
    """The reading to keep for `session`, a Codex session, in place of `reading`, its record's own (the
    module's docstring)."""
    ids = _waiting(reading)
    records._soon.pop(session.id, None)  # this reading takes the place of whatever a timer would read
    if not ids:
        records._asking.pop(session.id, None)
        _seen(reader, session, "", None)
        return reading
    if records._asking.get(session.id) != ids:  # first read so: most such calls are commands that run
        records._asking[session.id] = ids
        _seen(reader, session, APPROVAL_CALL + ",".join(ids), None)
        records._soon[session.id] = asyncio.get_running_loop().create_task(_again(records, reader, session, ids))
        return reading
    found, cause = await _look(reader, session, reading)
    return _kept(reader, session, reading, ids, found, cause)


async def _again(records: "CodexRecords", reader: "PiNative", session: Session, ids: tuple[str, ...]) -> None:
    """The timer of `session`, begun at the first reading of the calls `ids` with no output: after SOON_S its
    record is read again, and where the same calls wait still its pane is looked at and the reading kept is
    that look's. It reads and writes only while it is the session's own timer still, asked after each thing
    that it awaited. A session that the catalog lists no more, or as another tool's, is left alone."""
    me = asyncio.current_task()

    def mine() -> bool:
        return records._soon.get(session.id) is me
    try:
        await asyncio.sleep(SOON_S)
        catalog = reader._ctx.catalog
        listed = session if catalog is None else catalog.session(session.id)
        if not mine() or listed is None or listed.tool != TOOL or listed.host != HERA:
            return
        reading = await asyncio.to_thread(records.read, listed)
        if not mine() or _waiting(reading) != ids:  # an output, other calls, a turn that is over: the round's to read
            return
        found, cause = await _look(reader, listed, reading)
        if not mine():
            return
        reader._readings[session.id] = _kept(reader, listed, reading, ids, found, cause)
        reader._at[session.id] = reader._ctx.clock.now()
    except Exception as error:  # a timer that fails is the next round's to make good
        log_event("codexnative.soon_failed", session=session.id, error=type(error).__name__.lower())
    finally:
        if mine():
            del records._soon[session.id]


async def _look(reader: "PiNative", session: Session, reading: "Reading") -> tuple["Reading | None", str | None]:
    """`_on_screen`, with a look that fails for any reason as one that could not be had."""
    from agent_inbox.readers.pinative import unknown  # which imports the reader's module
    try:
        return await _on_screen(reader, session, reading)
    except Exception as error:
        log_event("codexnative.look_failed", session=session.id, error=type(error).__name__.lower())
        return unknown("screen-unread"), "look-failed"


def _kept(reader: "PiNative", session: Session, reading: "Reading", ids: tuple[str, ...],
          found: "Reading | None", cause: str | None) -> "Reading":
    """The reading to keep for `session` once a look at its pane gave `found` for `cause` (`_on_screen`), in
    place of `reading`, its record's own, which shows the calls `ids` with no output; and the note of it for
    the log and for Health (`_seen`)."""
    from agent_inbox.readers.pinative import Reading
    _seen(reader, session, APPROVAL_CALL + ",".join(ids), cause)
    if cause in _UNREAD:  # nothing was seen: a dialog's item that stands is not closed by it, and nothing else is said
        kept = reader._readings.get(session.id)
        stood = kept is not None and kept.state == "pending" and isinstance(kept.asked, CodexApproval) \
            and kept.asked.call_id in {APPROVAL_CALL + call_id for call_id in ids}
        return found if stood else reading
    return found if isinstance(found, Reading) else reading


def _seen(reader: "PiNative", session: Session, key: str, cause: str | None) -> None:
    """Note what a look made of the waiting calls `key` of `session`: the log's one line for a new cause, and,
    for a cause that is a dialog's own, the beginning of the run that Health counts
    (`PiNative.unread_sessions`); a question, a pane with no dialog and a look that could not be had each end
    such a run."""
    if cause is None or cause == NO_DIALOG:
        reader._goal_unseen.pop(session.id, None)
        reader._goal_unread.pop(session.id, None)
        return
    if reader._goal_unseen.get(session.id) != (key, cause):
        reader._goal_unseen[session.id] = (key, cause)
        log_event("codexnative.dialog_unseen", session=session.id, cause=cause)
    if cause in _UNREAD:
        reader._goal_unread.pop(session.id, None)
    elif reader._goal_unread.get(session.id, ("",))[0] != key:  # these calls' first look of the kind
        reader._goal_unread[session.id] = (key, reader._ctx.clock.now(), session.host)


async def _on_screen(reader: "PiNative", session: Session, reading: "Reading") -> tuple["Reading | None", str | None]:
    """What the session's pane gives now of the waiting calls of `reading` (`screened`): the reading to keep,
    None for the record's own, and why it is no question, None where it is one."""
    from agent_inbox.executors import codexbox, native  # which import the reader's module
    from agent_inbox.readers.pinative import Reading, unknown
    if not isinstance(session.tmux_session, str) or TMUX_NAME.fullmatch(session.tmux_session) is None:
        return unknown("screen-unread"), "no_terminal"
    screen = await native.Terminal(reader._ctx, session, None).look()
    why = native.unseen(screen)
    if why is not None:
        return unknown("screen-unread"), why
    box = codexbox.read_approval(screen[1:])
    if box is None:
        return None, NO_DIALOG
    if isinstance(box, str):
        return unknown("screen-unfit"), box
    if len(reading.waiting) != 1:
        return unknown("screen-unfit"), "several"
    call_id = codexbox.asked_by(box, reading.waiting)
    asked = None if call_id is None else asked_of(reading, call_id, box)
    if asked is None:
        return unknown("screen-unfit"), "match"
    return Reading("pending", asked), None
