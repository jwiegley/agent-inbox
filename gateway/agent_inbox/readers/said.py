"""The said read (design §10.3, §10.7; contracts C3.7, CC-53, CC-54, C10.1): each session's last response, read by
`agent-deck session output --json` for the rows on screen and for a session's detail, and kept until the next read.

Nothing here runs on a timer: a read is asked for only by `SaidReader.ensure`, which the two session reads call, so
that only a session someone is looking at is read. A session is read at most once in the caller's `fresh_s` (FLOOR_S
for the on-screen read, DETAIL_FRESH_S for the detail), counted from when its last read began; after the first read
by `--if-version`, which agent-deck answers from a stat alone while the transcript has not moved (`sources.read_output`,
the one reader of that call, which the engine shares). At most REMOTE_AT_ONCE reads of remotes' sessions and
HERA_AT_ONCE of hera's run at once: a read that is due while its kind is at its cap waits its turn behind those asked
for before it, so that every row of a screen that stands still is read in turn (the whole-branch review's F1). A
session on a host whose last listing failed is not read, nor is one that the catalog does not list, or lists archived;
and `ensure` waits at most its `wait_s` for the reads of the sessions it names, which then finish into the cache.

What is kept of a response is what is served of it (`kept_of`; §12.2 item 2, CC-24): its said line and its text,
stripped of its escape sequences, sanitized and cut to RESPONSE_MOST, made once, when it is read, off the event
loop; the response as agent-deck gave it is not kept. An entry is dropped once the catalog no longer lists its
session. Nothing of a response is logged: a read's log line holds the session's id, its host and one of four codes
(SEC-11)."""
import asyncio
import dataclasses
from collections import deque
from collections.abc import Iterable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import HostState, Session
from agent_inbox.sanitize import cut, cut_bytes, sanitize, strip_ansi
from agent_inbox.sources import Output, read_output

if TYPE_CHECKING:  # the context is taken only for the annotations
    from agent_inbox.context import Context

FLOOR_S = 60.0  # CC-53: the on-screen read reads a session at most once in this, for all devices together
DETAIL_FRESH_S = 10.0  # CC-54: the detail reads a session again when its last read is this old
WAIT_S = 5.0  # the longest a call waits for the reads of its sessions
REMOTE_AT_ONCE = 4  # the most reads of remotes' sessions running at once
HERA_AT_ONCE = 8  # and of hera's
SAID_MOST = 200  # CC-24: the most characters of a said line
RESPONSE_MOST = 64 * 1024  # and the most bytes of UTF-8 of a last response
_HEALTH_READS = 3  # C10.1: `sources.session_output` goes by this many of the last reads of hera's sessions


@dataclass(frozen=True)
class Said:
    """A session's last response, as one read left it and as it is served (`kept_of`)."""
    said: str | None  # C3.7's `said`, its said line; None when the session has no last response, or no line holds more
    text: str | None  # the response, sanitized, cut at RESPONSE_MOST; None when the session has none
    truncated: bool  # whether that cut it
    version: str | None  # its `content_version`, which the next read asks after; None when agent-deck named none
    at: float | None  # its `timestamp`, Unix seconds (`catalog.parse_time`); None for none, and for one with no zone
    as_of: float  # when the read it comes from was made


def said_line(content: str | None) -> str | None:
    """C3.7's `said` of a last response as agent-deck gave it: the first line holding more than white space of the
    text with its escape sequences removed and sanitized, its ends trimmed, cut at SAID_MOST; None when the session
    has no last response, or no line of it holds more."""
    return None if content is None else _first_line(sanitize(strip_ansi(content)))


def _first_line(clean: str) -> str | None:
    for line in clean.split("\n"):
        if line.strip():
            return cut(line.strip(), SAID_MOST)
    return None


def kept_of(content: str) -> tuple[str | None, str | None, bool]:
    """What is kept of a last response as agent-deck gave it: its said line (`said_line`); its text with its escape
    sequences removed and sanitized, cut at the last line end within RESPONSE_MOST bytes (`sanitize.cut_bytes`); and
    whether that cut it. The whole of it is sanitized, once, and then cut, so that the cut counts a mask as it is
    shown. A text of no characters is how a session with no last response reads: no line and no text."""
    if not content:
        return None, None, False
    clean = sanitize(strip_ansi(content))
    text, truncated = cut_bytes(clean, RESPONSE_MOST)
    return _first_line(clean), text, truncated


class SaidReader:
    """The last responses read so far, by session, and the reads asked for. An entry stays until a later read of its
    session takes its place, or until a call finds that the catalog no longer lists its session, after which no read
    of that session puts one back: a read that fails leaves it as it was."""

    def __init__(self, ctx: Context) -> None:
        self._ctx = ctx
        self._cache: dict[str, Said] = {}
        self._began: dict[str, float] = {}  # when each session's last read began to run, by the monotonic clock
        self._reads: dict[str, asyncio.Task[None]] = {}  # each session's read asked for: waiting its turn, or running
        self._running: set[str] = set()  # the sessions whose read has taken its turn and runs
        # The caps, as the semaphores of the loop that runs the reads: made when a read first needs one.
        self._gates: tuple[asyncio.AbstractEventLoop, dict[bool, asyncio.Semaphore]] | None = None
        # The last reads of hera's sessions that ended, each as its session and whether it succeeded.
        self._outcomes: deque[tuple[str, bool]] = deque(maxlen=_HEALTH_READS)

    async def ensure(self, sessions: Iterable[Session], *, fresh_s: float, wait_s: float = WAIT_S) -> None:
        """Ask for a read of each of `sessions` that is due one, each session once and in the order given, and wait
        at most `wait_s` for the reads of those sessions, whichever call asked for them (the whole-branch review's
        M1); a read still waiting or running then is left to finish into the cache, and `get` gives what the cache
        holds meanwhile.

        A session is due a read unless the catalog does not list it, or lists it archived (`_listed`), its host's
        last listing was not got, a read of it is already asked for, or its last read began under `fresh_s` ago. A
        read that is due is queued: it runs at once while fewer reads of its kind, a remote's or hera's, run than
        their cap, and else when its turn comes, in the order asked.

        First, the entries of the sessions that the catalog no longer lists, or lists archived, are dropped, with
        the floors of those among them that this call does not name (`_forget`)."""
        catalog = self._ctx.catalog
        hosts = {} if catalog is None else catalog.hosts()
        listed = {} if catalog is None else catalog.sessions()
        sessions = list(sessions)
        self._forget(listed, {session.id for session in sessions})
        now = self._ctx.clock.monotonic()
        asked: dict[str, asyncio.Task[None]] = {}
        for session in sessions:
            task = self._reads.get(session.id)
            began = self._began.get(session.id)
            read = _listed(listed, session.id) and _reachable(hosts, session)
            if task is None and read and (began is None or now - began >= fresh_s):
                task = self._reads[session.id] = asyncio.create_task(self._turn(session))
                task.add_done_callback(lambda done, session_id=session.id: self._ended(session_id, done))
            if task is not None:
                asked[session.id] = task
        if asked:
            await asyncio.wait(asked.values(), timeout=wait_s)

    def _forget(self, listed: dict[str, Session], named: set[str]) -> None:
        """Drop what is kept of each session that `listed`, the catalog's sessions, no longer names, or names
        archived: its entry, and its floor unless a read of it is still asked for or the call names it (`named`, the
        ids of its sessions), so that no caller that goes on naming such a session can have it read at every call. A
        listing that failed leaves the catalog's sessions as they were, so it drops none."""
        for session_id in [one for one in self._cache if not _listed(listed, one)]:
            del self._cache[session_id]
        for session_id in [one for one in self._began
                           if not _listed(listed, one) and one not in self._reads and one not in named]:
            del self._began[session_id]

    def _ended(self, session_id: str, task: asyncio.Task[None]) -> None:
        if self._reads.get(session_id) is task:
            del self._reads[session_id]

    def _gate(self, remote: bool) -> asyncio.Semaphore:
        """The cap of the reads of one kind, a remote's or hera's, as a semaphore of the running loop: asyncio's
        wakes its waiters in the order they came."""
        loop = asyncio.get_running_loop()
        if self._gates is None or self._gates[0] is not loop:
            self._gates = (loop, {True: asyncio.Semaphore(REMOTE_AT_ONCE), False: asyncio.Semaphore(HERA_AT_ONCE)})
        return self._gates[1][remote]

    async def _turn(self, session: Session) -> None:
        """Wait for the session's turn under its kind's cap, then read it. Its floor counts from here, where the
        read begins to run, not from when it was asked for, so that a read held back is not also floored for the
        time it waited. A session whose host's listing failed while it waited is not read, nor is one that left the
        catalog's listing, or was archived, meanwhile."""
        async with self._gate(session.remote is not None):
            catalog = self._ctx.catalog
            if (catalog is None or not _listed(catalog.sessions(), session.id)
                    or not _reachable(catalog.hosts(), session)):
                return
            self._began[session.id] = self._ctx.clock.monotonic()
            self._running.add(session.id)
            try:
                await self._read(session)
            finally:
                self._running.discard(session.id)

    async def _read(self, session: Session) -> None:
        """One read of `session`, by `--if-version` when the entry kept names a version. Whatever its end, the task
        ends without an error: a runner that raises is a failed read, and neither its error's class nor its text is
        kept or logged. A read that is cancelled is no outcome: it changes nothing and logs nothing."""
        kept = self._cache.get(session.id)
        try:
            got = await read_output(self._ctx.cfg, self._ctx.run, session, None if kept is None else kept.version)
            await self._keep(session.id, kept, got)
            code = got.outcome
        except Exception:
            code = "failed"
        if session.remote is None:
            self._outcomes.append((session.id, code != "failed"))
        log_event("fleet.said_read", session=session.id, host=session.host, code=code)

    async def _keep(self, session_id: str, kept: Said | None, got: Output) -> None:
        """Keep what one read of the session gave (`sources.read_output`), `kept` its entry when the read began:

        - `read`: a new entry, what `kept_of` makes of the response, made in a thread, since a response may be long;
        - `unchanged`: the entry kept, with this read's time as its `as_of`;
        - `unconfirmed`: no entry: the answer says nothing of the response kept, which is dropped, as the engine's
          reader drops its own (`LiveSources.last_response`), so that the next read is whole;
        - `failed`: the cache as it was.

        An entry is kept only for a session that the catalog still lists, and not as archived, when the read ends:
        a read that ends after its session was dropped (`_forget`) does not put the entry back."""
        if got.outcome == "read":
            said, text, truncated = await asyncio.to_thread(kept_of, got.content)
            entry = Said(said, text, truncated, got.version, got.timestamp, self._ctx.clock.now())
        elif got.outcome == "unchanged":
            entry = dataclasses.replace(kept, as_of=self._ctx.clock.now())
        else:
            if got.outcome == "unconfirmed":
                self._cache.pop(session_id, None)
            return
        catalog = self._ctx.catalog
        if catalog is not None and _listed(catalog.sessions(), session_id):
            self._cache[session_id] = entry

    def get(self, session_id: str) -> Said | None:
        """The session's entry as the last read that succeeded left it; None before one."""
        return self._cache.get(session_id)

    def status_of_source(self) -> str:
        """C10.1's `sources.session_output`: `unreadable` while the last three reads of hera's sessions, made for two
        sessions or more, all failed; `ok` otherwise, and before any read. A remote's reads are not counted."""
        failed = len(self._outcomes) == _HEALTH_READS and not any(ok for _, ok in self._outcomes)
        return "unreadable" if failed and len({session_id for session_id, _ in self._outcomes}) >= 2 else "ok"

    def in_flight(self) -> int:
        """How many reads are running: those that have taken their turn."""
        return len(self._running)

    def queued(self) -> int:
        """How many reads wait their turn behind a cap."""
        return len(self._reads) - len(self._running)

    async def aclose(self) -> None:
        """Cancel the reads asked for, those waiting their turn and those running, which kills each running one's
        child (`run_json`), and wait until they have gone."""
        tasks = list(self._reads.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


def _listed(listed: dict[str, Session], session_id: str) -> bool:
    """Whether `listed`, the catalog's sessions, names the session, and not as archived."""
    session = listed.get(session_id)
    return session is not None and not session.archived


def _reachable(hosts: dict[str, HostState], session: Session) -> bool:
    """Whether the last listing of the session's host was got; False for a host the catalog does not name."""
    host = hosts.get(session.host)
    return host is not None and host.reachable
