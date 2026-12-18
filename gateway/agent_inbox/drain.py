"""Event-loop-local admission and completion accounting for gateway cutovers.

A lease covers one admitted operation until its outcome is known. An
operation that starts work that can outlive it must give that work a separate
lease before scheduling it. Cancellation is not completion evidence.
"""
import asyncio
import os
import sqlite3
import stat
from uuid import UUID, uuid4
from collections.abc import Callable, Coroutine
from contextvars import copy_context
from pathlib import Path
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any, Iterator, TypeVar

T = TypeVar("T")

# Counts only; do not put item content, device identities or signatures in evidence.
_PENDING = {
    "holds": "SELECT count(*) FROM holds WHERE state IN ('held','applying','delivering')",
    "items": "SELECT count(*) FROM items WHERE state IN ('held','sending','delivering')",
    "answers": "SELECT count(*) FROM answers WHERE state IN ('held','sending','delivering','accepted','calling','queued')",
    "conductor": "SELECT count(*) FROM conductor_sends WHERE state IN ('sending','sent','held')",
    "messages": "SELECT count(*) FROM messages WHERE CASE WHEN json_valid(data) "
                "THEN json_extract(data,'$.delivery.state') IN ('in_hold','sending','delivering') ELSE 1 END",
    "retries": "SELECT count(*) FROM meta, json_each(meta.value) WHERE meta.key='answer_waits'",
    "checks": "SELECT count(*) FROM checks WHERE open=1",
    # These subsets explain persistent counts; they do not waive them from the gate.
    "conductor_held": "SELECT count(*) FROM conductor_sends WHERE state='held'",
    "answers_accepted": "SELECT count(*) FROM answers WHERE state='accepted'",
}


def marker_identity(raw: bytes) -> str | None:
    """Accept only the canonical ID written by the maintenance command."""
    try:
        text = raw.decode("ascii")
        identity = str(UUID(text[:-1]))
    except (UnicodeError, ValueError):
        return None
    return identity if text == identity + "\n" else None


def durable_pending(db: sqlite3.Connection) -> dict[str, int]:
    """Read pending work inside the caller's single SQLite transaction.

    No historical exception is implicit. A database error is not a zero count.
    """
    if not db.in_transaction:
        raise RuntimeError("drain counts require a read transaction")
    return {name: db.execute(sql).fetchone()[0] for name, sql in _PENDING.items()}


@dataclass(frozen=True)
class DrainState:
    closed: bool
    admitted: int
    pending: int
    interrupted: int

    @property
    def accounted_idle(self) -> bool:
        """Only tracked work is idle; independent producers must also be stopped."""
        return self.closed and self.pending == 0 and self.interrupted == 0


class Drain:
    """Single event-loop owner; admission and accounting never suspend."""

    def __init__(self, marker: Path | None = None) -> None:
        self._marker = marker
        self._instance = str(uuid4())
        self._closed = False
        self._admitted = 0
        self._effects_started = 0
        self._pending = 0
        self._interrupted = 0

    def close(self) -> None:
        self._closed = True

    def _admission_closed(self) -> bool:
        if self._closed:
            return True
        if self._marker is None:
            return False
        try:
            self._marker.lstat()
        except FileNotFoundError:
            return False
        except OSError:
            return True  # inability to establish absence must not admit new work
        return True

    def state(self) -> DrainState:
        return DrainState(self._admission_closed(), self._admitted, self._pending, self._interrupted)

    def marker_id(self) -> str | None:
        if self._marker is None:
            return None
        try:
            fd = os.open(self._marker, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            try:
                if not stat.S_ISREG(os.fstat(fd).st_mode):
                    return None
                return marker_identity(os.read(fd, 38))
            finally:
                os.close(fd)
        except OSError:
            return None

    def evidence(self, db: sqlite3.Connection) -> dict:
        """Process-bound partial evidence, not authorization to stop the gateway."""
        state = self.state()
        return {
            "pid": os.getpid(), "instance": self._instance, "marker_id": self.marker_id(), "admission_closed": state.closed,
            "admitted": state.admitted, "effects_started": self._effects_started,
            "pending": state.pending, "interrupted": state.interrupted,
            "durable_pending": durable_pending(db),
        }

    def admit(self) -> "Effect | None":
        if self._admission_closed():
            return None
        self._admitted += 1
        return self._begin()

    def carry(self, work: Coroutine[Any, Any, T]) -> asyncio.Task[T]:
        """Track a continuation of already admitted work, even after close."""
        effect = self._begin()
        try:
            task = asyncio.create_task(work)
        except BaseException:
            work.close()
            effect.finish(known=False)
            raise

        def completed(done: asyncio.Task[T]) -> None:
            effect.finish(known=not done.cancelled() and done.exception() is None)

        task.add_done_callback(completed)
        return task

    async def in_thread(self, work: Callable[[], T]) -> T:
        """Keep an executor worker counted even if its awaiter is cancelled."""
        effect = self._begin()
        try:
            future = asyncio.get_running_loop().run_in_executor(None, copy_context().run, work)
        except BaseException:
            effect.finish(known=False)
            raise

        def returned(done: asyncio.Future[T]) -> None:
            if not done.cancelled():
                done.exception()  # outcome belongs to the caller, not the worker lease
            effect.finish(known=not done.cancelled())

        future.add_done_callback(returned)
        return await asyncio.shield(future)

    def _begin(self) -> "Effect":
        self._effects_started += 1
        self._pending += 1
        return Effect(self)


class Effect:
    """Explicit lifetime of an operation or one of its delegated effects."""

    def __init__(self, drain: Drain) -> None:
        self._drain = drain
        self._done = False

    def delegate(self) -> "Effect":
        if self._done:
            raise RuntimeError("cannot delegate from a finished effect")
        return self._drain._begin()

    def finish(self, *, known: bool) -> None:
        if self._done:
            raise RuntimeError("effect already finished")
        self._done = True
        self._drain._pending -= 1
        if not known:
            self._drain._interrupted += 1

    @contextmanager
    def track(self) -> Iterator["Effect"]:
        """Normal return marks completion; an escaping error fails closed."""
        try:
            yield self
        except BaseException:
            self.finish(known=False)
            raise
        else:
            self.finish(known=True)
