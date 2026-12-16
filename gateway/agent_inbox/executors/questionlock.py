"""Host-local exclusion between controlled keyboard input and broker publication."""
import asyncio
from contextlib import asynccontextmanager

from agent_inbox.ids import SESSION_ID
from agent_inbox.readers import pinative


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
        yield ready
        if ready and proc.returncode is None:
            # Only normal return from the dispatcher releases the host's durable
            # writer fence. Cancellation, EOF and loss of SSH must fail closed.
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
