"""The sessions' locks (design §12.2 item 5): one write at a time for each session, whichever executor carries it, so
that one session's answers and messages reach it in the order they fell due and never interleave in its pane."""
import asyncio


class SessionLocks:
    """A lock for each session that a write has gone to, made at its first use and kept: the sessions are agent-deck's,
    a few dozen at most, so the table stays small."""

    def __init__(self) -> None:
        self._locks: dict[str, asyncio.Lock] = {}

    def lock(self, session_id: str) -> asyncio.Lock:
        """The lock of `session_id`, the same lock at every call for the same session."""
        lock = self._locks.get(session_id)
        if lock is None:
            lock = self._locks[session_id] = asyncio.Lock()
        return lock
