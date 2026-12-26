"""Return into pi-idle-check's dialog that nobody answered (CC-266; John's J277 of 2026-12-25: "If I'm not around and
such a message stays on the screen for longer than five minutes [...] then I just want you to always send a return into
that session so that it continues"; the contracts' C8.17). Pi withholds a line that is entered into a session which has
sat idle, and asks whether to send it, to compact first or to open a new session. Enter sends it as it is.

The reader keeps in which panes the dialog stands and since when (`readers.pinative.PiNative.idles`). At each tick
`due` begins, for each that has stood STANDS_S untouched, one press: under the session's lock and its question permit
the pane is looked at anew, and where it shows that same dialog ONE Enter goes, only while the cursor stands where that
look saw it. No letter is ever typed: `c` compacts, and `C` opens a new session. Whatever came of it, the dialog's time
begins again, so that one which still stands is tried again no sooner than STANDS_S later.

`_stands` is the whole rule, asked by `due` and again right before the key. "Not around" is told by the terminals
attached to the session alone: a key of his at one begins the five minutes again. The dialog does not say whose line it
holds back, so one that he entered himself and left is sent too. Nothing is stored, and a restart begins the time anew.
The log has one line of each press, and the audit one record (AUDIT_OP) of an Enter that went or may have gone; neither
has a word of the pane."""
import asyncio

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.context import Context
from agent_inbox.executors import conductor, native, pibox, questionlock
from agent_inbox.flags import flagged_at
from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import PRESENT_WITHIN_S, Session
from agent_inbox.shape.fleet import halted
from agent_inbox.vocab import GatewayError

STANDS_S = 300.0
AUDIT_OP = "pi-idle-entered"
_TASKS: dict[str, asyncio.Task] = {}


def due(ctx: Context, sessions: dict[str, Session], now: float) -> list[asyncio.Task]:
    """Begin the press of each dialog that has stood its time (the module's docstring), one a session at a time."""
    idles = getattr(ctx.pinative, "idles", dict)()
    tasks = []
    for session_id, (line, _) in idles.items():
        if session_id not in _TASKS and _stands(ctx, sessions.get(session_id), now):
            task = _TASKS[session_id] = ctx.drain.carry(_press(ctx, session_id, line))
            task.add_done_callback(lambda _done, one=session_id: _TASKS.pop(one, None))
            tasks.append(task)
    return tasks


def _stands(ctx: Context, session: Session | None, now: float) -> bool:
    """Whether the dialog noted of the session is to have its Enter now: a listed Pi session, neither archived
    nor halted nor flagged, no call of its record waiting (`conductor._mid_call`), gateway.toml's `pi_idle_send` not
    `hold`, no switch against writes, and STANDS_S since the dialog was first seen and since the last key at a terminal
    of the session's. A terminal's stamp that lies PRESENT_WITHIN_S or more ahead tells nothing, as for `present`."""
    if session is None or session.tool != "pi" or session.archived or halted(session) \
            or ctx.cfg.pi_idle_send != "send" or flagged_at(ctx.db, session.id) is not None:
        return False
    _, since = ctx.pinative.idles().get(session.id, (None, now))
    touched = [at for at in session.viewer_activity if at - now < PRESENT_WITHIN_S]
    if now - max([since, *touched]) < STANDS_S \
            or conductor._mid_call(ctx.pinative.readings().get(session.id)):
        return False
    try:
        ctx.switches.check_writes(now)
    except GatewayError:
        return False
    return True


async def _press(ctx: Context, session_id: str, line: str) -> None:
    """One press, and its line in the log."""
    why = "failed"
    try:
        async with ctx.locks.lock(session_id):
            why = await _entered(ctx, session_id, line)
    except Exception as error:
        why = type(error).__name__.lower()
    finally:
        ctx.pinative.idle_since(session_id, ctx.clock.now())
        log_event("idlewait.enter", session=session_id, outcome=why)


async def _entered(ctx: Context, session_id: str, line: str) -> str:
    """`sent`, `unsure` where the Enter's command did not say that it went, or why no key was sent."""
    session = ctx.catalog.session(session_id)
    terminal = None if session is None else conductor._pi_terminal(ctx, session)
    if terminal is None:
        return "no_terminal"
    async with questionlock.permit(ctx, session) as ready:
        if not ready:
            return "locked"
        screen = await terminal.look()
        shown, why = native.box_on(screen, pibox.idle_line)
        at = native.cursor_of(screen)
        if why is not None or shown != line or at is None:
            return why or "changed"
        if not _stands(ctx, ctx.catalog.session(session_id), ctx.clock.now()):
            return "not_now"
        outcome = "sent" if await terminal.enter(at) else "unsure"
        append_audit(ctx.db, audit_body(AUDIT_OP, ctx.clock.now(), session_id=session_id, outcome=outcome),
                     ctx.clock.now())
        return outcome
