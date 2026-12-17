"""Host-local exclusion between controlled keyboard input and broker publication."""
import asyncio
from contextlib import asynccontextmanager
from contextvars import ContextVar

from agent_inbox.ids import SESSION_ID
from agent_inbox.readers import pinative


# A command may outlive a separate permit connection. Track outstanding
# dispatches across nested calls and retries; a later success cannot erase one.
_pending = ContextVar("pi_writer_pending", default=None)


async def dispatch(command, completed):
    pending = _pending.get()
    if pending is None:
        return await command
    ticket = object()
    pending.add(ticket)
    result = await command
    if completed(result):
        pending.remove(ticket)
    return result


def deck_completed(result):
    # --no-wait: Pi can report an unverified *application* outcome even
    # after a successful synchronous write. Never accept queued work.
    data = result.data
    return (result.code == 0 and not result.timed_out and isinstance(data, dict)
            and data.get("success") is True and data.get("tagged") is False
            and (data.get("submitted") is True or data.get("delivery") in ("unverified", "delivered"))
            and data.get("delivery") not in ("queued", "queued_socket"))


@asynccontextmanager
async def permit(ctx, session):
    """A writer holds the pipe through dispatch, never just through inspection.

    SSH must reach the catalogued host. Missing helpers, contention and
    malformed or late handshakes never authorize an unguarded attempt.
    """
    if session.tool != 'pi' or session.host not in ctx.question_hosts:
        yield True
        return
    if not SESSION_ID.fullmatch(session.id):
        yield False
        return
    argv = ['pi-question-client', 'permit', session.id]
    if session.host != 'hera':
        dest = ctx.catalog.destination(session.host) if ctx.catalog else None
        if not dest or not pinative.DESTINATION.fullmatch(dest):
            yield False
            return
        argv = [pinative.SSH, *pinative.SSH_OPTIONS, dest, *argv]
    proc = None
    try:
        try:
            proc = await asyncio.create_subprocess_exec(*argv, stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.DEVNULL, limit=128)
            ready = await asyncio.wait_for(proc.stdout.readline(), 8) == b'ready\n' and proc.returncode is None
        except (OSError, TimeoutError, ValueError):
            ready = False
        pending = set()
        token = _pending.set(pending)
        try:
            yield ready
        finally:
            _pending.reset(token)
        if ready and not pending and proc.returncode is None:
            # No dispatch, or every command positively completed.
            try:
                proc.stdin.write(b'!')
                await proc.stdin.drain()
            except (OSError, RuntimeError):
                pass
    finally:
        if proc:
            proc.stdin.close()
            try:
                await asyncio.wait_for(proc.wait(), 2)
            except TimeoutError:
                if proc.returncode is None:
                    proc.kill()
                await proc.wait()
