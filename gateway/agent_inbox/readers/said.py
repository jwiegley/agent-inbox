"""The said read (design §10.3, §10.7; contracts C3.7, CC-53, CC-54, C10.1): each session's last response, read by
`agent-deck session output --json` for the rows on screen and for a session's detail, and kept until the next read.

Nothing here runs on a timer: a read is started only by `SaidReader.ensure`, which the two session reads call, so that
only a session someone is looking at is read. A session is read at most once in the caller's `fresh_s` (FLOOR_S for the
on-screen read, DETAIL_FRESH_S for the detail), counted from when its last read began; after the first read by
`--if-version`, which agent-deck answers from a stat alone while the transcript has not moved. At most REMOTE_AT_ONCE
reads of remotes' sessions and HERA_AT_ONCE of hera's run at once; a session on a host whose last listing failed is
not read; and `ensure` waits at most its `wait_s` for the reads it started, which then finish into the cache.

The response is kept as agent-deck gave it; whoever serves it strips and sanitizes it first (`shape.fleet.said_line`,
`response_block`; §12.2 item 2). Nothing of it is logged: a read's log line holds the session's id, its host and one
of three codes (SEC-11)."""
import asyncio
import dataclasses
from collections import deque
from collections.abc import Iterable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import Session, parse_time
from agent_inbox.readers.run import RunResult
from agent_inbox.sources import session_call

if TYPE_CHECKING:  # the context is taken only for the annotations
    from agent_inbox.context import Context

FLOOR_S = 60.0  # CC-53: the on-screen read reads a session at most once in this, for all devices together
DETAIL_FRESH_S = 10.0  # CC-54: the detail reads a session again when its last read is this old
WAIT_S = 5.0  # the longest a call waits for the reads it started
REMOTE_AT_ONCE = 4  # the most reads of remotes' sessions in flight
HERA_AT_ONCE = 8  # and of hera's
_HEALTH_READS = 3  # C10.1: `sources.session_output` goes by this many of the last reads of hera's sessions


@dataclass(frozen=True)
class Said:
    """A session's last response, as one read left it."""
    content: str | None  # as agent-deck gave it, unstripped and unsanitized; None when the session has none
    version: str | None  # its `content_version`, which the next read asks after; None when agent-deck named none
    at: float | None  # its `timestamp`, Unix seconds (`catalog.parse_time`); None for none, and for one with no zone
    as_of: float  # when the read it comes from was made


class SaidReader:
    """The last responses read so far, by session, and the reads in flight. An entry stays until a later read of its
    session takes its place: a read that fails leaves it as it was, and nothing is dropped for a session that ends."""

    def __init__(self, ctx: Context) -> None:
        self._ctx = ctx
        self._cache: dict[str, Said] = {}
        self._began: dict[str, float] = {}  # when each session's last read began, by the monotonic clock
        self._reads: dict[str, tuple[bool, asyncio.Task[None]]] = {}  # in flight: whether a remote's, and its task
        # The last reads of hera's sessions that ended, each as its session and whether it succeeded.
        self._outcomes: deque[tuple[str, bool]] = deque(maxlen=_HEALTH_READS)

    async def ensure(self, sessions: Iterable[Session], *, fresh_s: float, wait_s: float = WAIT_S) -> None:
        """Start a read of each of `sessions` that is due one, each session once and in the order given, and wait at
        most `wait_s` for the reads this call started; a read still running then is left to finish into the cache, and
        `get` gives what the cache holds meanwhile.

        A session is passed over when its host's last listing was not got; when a read of it is in flight; when its
        last read began under `fresh_s` ago; or when the reads in flight of its kind, a remote's or hera's, are at
        their cap."""
        catalog = self._ctx.catalog
        hosts = {} if catalog is None else catalog.hosts()
        now = self._ctx.clock.monotonic()
        started: list[asyncio.Task[None]] = []
        for session in sessions:
            remote = session.remote is not None
            host, began = hosts.get(session.host), self._began.get(session.id)
            if (host is None or not host.reachable or session.id in self._reads
                    or (began is not None and now - began < fresh_s)
                    or self._in_flight_of(remote) >= (REMOTE_AT_ONCE if remote else HERA_AT_ONCE)):
                continue
            self._began[session.id] = now
            task = asyncio.create_task(self._read(session))
            self._reads[session.id] = (remote, task)
            task.add_done_callback(lambda _, session_id=session.id: self._reads.pop(session_id, None))
            started.append(task)
        if started:
            await asyncio.wait(started, timeout=wait_s)

    def _in_flight_of(self, remote: bool) -> int:
        return sum(1 for is_remote, _ in self._reads.values() if is_remote == remote)

    async def _read(self, session: Session) -> None:
        """One read of `session`, by `--if-version` when the entry kept names a version. Whatever its end, the task
        ends without an error: a runner that raises is a failed read, and neither its error's class nor its text is
        kept or logged. A read that is cancelled is no outcome: it changes nothing and logs nothing."""
        kept = self._cache.get(session.id)
        version = None if kept is None else kept.version
        try:
            result = await session_call(self._ctx.cfg, self._ctx.run, session,
                                        ["session", "output", "--json", *(["--if-version", version] if version else []),
                                         session.id])
            code = self._keep(session.id, kept, result)
        except Exception:
            code = "failed"
        if session.remote is None:
            self._outcomes.append((session.id, code != "failed"))
        log_event("fleet.said_read", session=session.id, host=session.host, code=code)

    def _keep(self, session_id: str, kept: Said | None, result: RunResult) -> str:
        """Keep what one read of the session gave, `kept` its entry when the read began, and name the outcome:

        - `unchanged`, for exit 0 with `unchanged` true: the entry kept with this read's time as its `as_of` when the
          answer names the version kept; else the entry with no version, its `as_of` as it was, since the answer says
          nothing of that response, so that the next read is whole;
        - `read`, for exit 0 with a `content` that is text: a new entry, its content None for a text of no characters,
          which is how a session with no last response reads;
        - `failed`, for anything else: another exit, a timeout, a program not started, or JSON with neither. The
          cache is left as it was."""
        data = result.data
        if result.code != 0 or not isinstance(data, dict):
            return "failed"
        version = data.get("content_version")
        version = version if isinstance(version, str) and version else None
        if data.get("unchanged") is True:
            if kept is not None:
                same = kept.version is not None and version == kept.version
                self._cache[session_id] = (dataclasses.replace(kept, as_of=self._ctx.clock.now()) if same
                                           else dataclasses.replace(kept, version=None))
            return "unchanged"
        content = data.get("content")
        if not isinstance(content, str):
            return "failed"
        self._cache[session_id] = Said(content or None, version, parse_time(data.get("timestamp")),
                                       self._ctx.clock.now())
        return "read"

    def get(self, session_id: str) -> Said | None:
        """The session's entry as the last read that succeeded left it; None before one."""
        return self._cache.get(session_id)

    def status_of_source(self) -> str:
        """C10.1's `sources.session_output`: `unreadable` while the last three reads of hera's sessions, made for two
        sessions or more, all failed; `ok` otherwise, and before any read. A remote's reads are not counted."""
        failed = len(self._outcomes) == _HEALTH_READS and not any(ok for _, ok in self._outcomes)
        return "unreadable" if failed and len({session_id for session_id, _ in self._outcomes}) >= 2 else "ok"

    def in_flight(self) -> int:
        """How many reads are running."""
        return len(self._reads)

    async def aclose(self) -> None:
        """Cancel the reads still running, which kills each one's child (`run_json`), and wait until they have gone."""
        tasks = [task for _, task in self._reads.values()]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
