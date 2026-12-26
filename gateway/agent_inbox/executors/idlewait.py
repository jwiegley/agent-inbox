"""Return into pi-idle-check's dialog that nobody answered (CC-266; John's J277 of 2026-12-25: "If I'm not around and
such a message stays on the screen for longer than five minutes [...] then I just want you to always send a return into
that session so that it continues"; the contracts' C8.17). Pi withholds a line that is entered into a session which has
sat idle, and asks whether to send it, to compact first or to open a new session. Enter sends it as it is.

The reader keeps in which panes the dialog stands and since when (`readers.pinative.PiNative.idles`). At each tick
`due` begins, for each that has stood STANDS_S untouched, one press, under the session's lock and its question permit:
the record is read anew and must show no turn at work (`_quiet`), since a box that a turn opens over the dialog has the
keys, and at rest none opens; the pane is looked at anew; and where it shows that same dialog ONE Enter goes, only while
the cursor stands where that look saw it. Lines that tick on the screen move the cursor: an Enter that tmux held back
for that has all of this again, `conductor.OWN_IDLE_TRIES` times at the most, and none follows one that went or may have
gone. No letter is ever typed: `c` compacts, and `C` opens a new session. Whatever came of it, the dialog's time begins
again, so that one which still stands is tried again no sooner than STANDS_S later.

`_stands` is the rule of when, asked by `due` and again right before the key. "Not around" is told by the terminals
attached to the session alone: a key of his at one begins the five minutes again. The dialog does not say whose line it
holds back, so one that he entered himself and left is sent too. Nothing is stored, and a restart begins the time anew.
The log has one line of each press, and the audit one record (AUDIT_OP) of an Enter that went or may have gone; neither
has a word of the pane."""
import asyncio
import re

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import zoned_seconds
from agent_inbox.context import Context
from agent_inbox.executors import conductor, goalresume, native, pibox, questionlock
from agent_inbox.flags import flagged_at
from agent_inbox.logrule import log_event
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import PRESENT_WITHIN_S, Session
from agent_inbox.shape.fleet import halted
from agent_inbox.vocab import GatewayError

STANDS_S = 300.0
AUDIT_OP = "pi-idle-entered"
_TASKS: dict[str, asyncio.Task] = {}
_UNITS = {"d": 86400, "h": 3600, "m": 60, "s": 1}


def due(ctx: Context, sessions: dict[str, Session], now: float) -> list[asyncio.Task]:
    """Begin the press of each dialog that has stood its time (the module's docstring), one a session at a time."""
    idles = getattr(ctx.pinative, "idles", dict)()
    tasks = []
    for session_id, (line, *_) in idles.items():
        if session_id not in _TASKS and _stands(ctx, sessions.get(session_id), now):
            task = _TASKS[session_id] = ctx.drain.carry(_press(ctx, session_id, line))
            task.add_done_callback(lambda _done, one=session_id: _TASKS.pop(one, None))
            tasks.append(task)
    return tasks


def _stands(ctx: Context, session: Session | None, now: float) -> bool:
    """Whether the dialog noted of the session is to have its Enter now: a listed Pi session, neither archived
    nor halted nor flagged, gateway.toml's `pi_idle_send` not `hold`, no switch against writes, and STANDS_S since its
    time began and since the last key at a terminal of the session's. Where a terminal is attached, that is counted up
    to its host's last listing, which alone tells of a key: one of a moment ago is in none yet. A terminal's stamp that
    lies PRESENT_WITHIN_S or more ahead tells nothing, as for `present`."""
    if session is None or session.tool != "pi" or session.archived or halted(session) \
            or ctx.cfg.pi_idle_send != "send" or flagged_at(ctx.db, session.id) is not None:
        return False
    _, since, _ = ctx.pinative.idles().get(session.id, (None, now, now))
    touched = [at for at in session.viewer_activity if at - now < PRESENT_WITHIN_S]
    host = ctx.catalog.hosts().get(session.host) if session.viewer_activity else None
    if min(now, now if host is None else host.listed_at or 0.0) - max([since, *touched]) < STANDS_S:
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


def _quiet(reading: pinative.Reading, lines: list, line: str, first: float, now: float) -> bool:
    """Whether the record `lines`, read now as `reading`, shows no turn at work behind the dialog of `line`, first seen
    at `first`: its newest turn has ended (`Reading.rests`), or died: Pi was killed in it and opened again, and its
    newest message is older than the idle time that the dialog tells of, which began after it. (Its first sight alone
    would not say so: a turn may have begun between the dialog and that.) And where something other than a message came
    after the newest one, a doorbell's word or a goal's going on, it may have begun a turn that has said nothing yet:
    not within STANDS_S of it."""
    if reading.state == "unknown":
        return False
    idle = sum(int(count) * _UNITS[unit] for count, unit in re.findall(r"(\d+)([dhms])", line.partition(";")[0]))
    for entry in map(pinative._entry, reversed(lines)):
        if entry is None or entry.get("type") not in ("message", "custom_message"):
            continue
        at = zoned_seconds(entry.get("timestamp"))
        if entry["type"] == "message":
            last = pinative._Last()  # as the session stood before such words, which began no turn in all that time
            last.note(entry)
            return reading.rests or last.rests or (at is not None and at <= first - idle)
        if at is None or now - at < STANDS_S:
            return False
    return reading.rests


async def _entered(ctx: Context, session_id: str, line: str) -> str:
    """`sent`, `unsure` where the Enter's command did not say whether it went, or why no key was sent."""
    session = ctx.catalog.session(session_id)
    terminal = None if session is None else conductor._pi_terminal(ctx, session)
    if terminal is None:
        return "no_terminal"
    async with questionlock.permit(ctx, session) as ready:
        if not ready:
            return "locked"
        for _ in range(conductor.OWN_IDLE_TRIES):
            reading, lines = await native.read_now(ctx, session, goalresume._destination(ctx, session))
            now = ctx.clock.now()
            if not _quiet(reading, lines, line, ctx.pinative.idles().get(session_id, (None, now, now))[2], now):
                return "at_work"
            screen = await terminal.look()
            shown, why = native.box_on(screen, pibox.idle_line)
            at = native.cursor_of(screen)
            if why is not None or shown != line or at is None:
                return why or "changed"
            if not _stands(ctx, ctx.catalog.session(session_id), ctx.clock.now()):
                return "not_now"
            sent = await terminal.enter(at)
            if not terminal.moved:
                outcome = "sent" if sent else "unsure"
                append_audit(ctx.db, audit_body(AUDIT_OP, ctx.clock.now(), session_id=session_id, outcome=outcome),
                             ctx.clock.now())
                return outcome
            await asyncio.sleep(conductor.OWN_IDLE_EVERY_S)
        return "moved"
