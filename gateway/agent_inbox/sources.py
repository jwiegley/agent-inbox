"""What the engine reads (design §12.2 item 1, §4.8; contracts C8.1, C8.3, C8.12, C10.1): one snapshot of its sources a
tick, and the reads it makes of one session when it needs them; the stewards' files, which the fleet (CC-22) reads
through the engine's sources (`Context.sources`), so that the two share one reader and its last good reads (C8.5; the
coordinator's ruling on Task 28); and the spool of declared questions that these sources read (C8.12), which the
engine takes from them and never names itself.

`LiveSources` reads the router's store, the discussion store and `state.json` from `launch.data_dir(cfg)`, and the
stewards' files, each in a thread, off the event loop: a store's read waits out a writer's lock for up to 1.4 s
(`routerstore.read_ro`), and a tick must not hold the loop meanwhile. A store that cannot be read is `None` in the
snapshot, with its cause in C10.1's terms, never an empty store, so that nothing reads its rows as gone (§4.8). The
sessions and the hosts are the catalog's, which keeps itself fresh (Task 13). Everything here is read as its source
wrote it; the shapers sanitize it (§12.2 item 2).
"""
import asyncio
import math
import re
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from agent_inbox.config import Config
from agent_inbox.launch import data_dir, development_env
from agent_inbox.readers.catalog import LIST_TIMEOUT_S, REMOTE_TIMEOUT_S, Catalog, HostState, Session, parse_time
from agent_inbox.readers.declarations import Spool, spool_dir
from agent_inbox.readers.discussions import Discussion, Turn, read_discussions
from agent_inbox.readers.routerstore import RouterRow, RouterUnavailable, read_rows
from agent_inbox.readers.run import RunResult, run_json
from agent_inbox.readers.scanstate import StateReader, StateView
from agent_inbox.readers.stewards import StewardFiles, StewardReader
from agent_inbox.readers.transcripts import Transcripts

ROUTER_STORE = "discord-qna.sqlite3"
DISCUSSION_STORE = "direct-threads.sqlite3"
STATE_FILE = "state.json"
ROUTER_WINDOW_S = 7 * 86400  # the router rows read by age; an older row is read only when an open item names it
# A `content_version` as agent-deck gives one (`v1-<path hash>-<size>-<mtime ns>`): one word of these characters,
# which begins with none that a flag begins with. It goes back to agent-deck on a command line, so no other is kept.
VERSION = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:+/=-]{0,127}")


@dataclass(frozen=True)
class Snapshot:
    now: float
    router_rows: list[RouterRow] | None  # None when the store could not be read
    router_source: str  # C10.1's `sources.router_store`: ok, locked or unreadable
    discussions: tuple[list[Discussion], list[Turn]] | None  # None when the store could not be read
    state: StateView | None  # the latest good view of state.json; None before any read of it worked
    state_changed: bool  # this snapshot read a new state.json
    stewards: dict[str, StewardFiles]
    sessions: dict[str, Session]
    hosts: dict[str, HostState]
    discussion_source: str = "ok"  # C10.1's `sources.discussion_store`: ok, locked or unreadable
    state_source: str = "ok"  # C10.1's `sources.state_json`: ok, stale (the last good view stands) or unreadable


class Sources(Protocol):
    async def snapshot(self, now: float, router_ids: Iterable[str] = ()) -> Snapshot:
        """The sources as they stand at `now`; `router_ids` are the router rows that open items name (§4.8)."""

    async def question(self, identity: dict, tool: str | None) -> dict:
        """`thread_transcript.py`'s `question` for the session that `identity` binds (Task 17)."""

    async def last_response(self, session: Session) -> str | None:
        """The session's last response, as agent-deck parses it from its transcript; None when there is none."""

    async def pane(self, session: Session) -> str | None:
        """The session's pane as it stands, escape sequences and all; None when it could not be captured."""

    async def stewards(self) -> dict[str, StewardFiles]:
        """The stewards' files as they stand, by the reader that the snapshots read them with."""

    async def discussions(self) -> tuple[list[Discussion], list[Turn]] | None:
        """The discussions and their turns as they stand, read together, as a snapshot reads them; None for a store
        that could not be read."""

    async def rows_again(self, ids: list[str]) -> list[RouterRow] | None:
        """The router rows that `ids` name, as they stand now, at any age, and no other row; None for a store that
        could not be read."""

    async def output(self, session: Session, known: str | None) -> Output:
        """The session's last response as `session output --json` gives it now (`read_output`), asked after by
        `known`, the `content_version` of the response that the caller keeps, or in full with None."""

    async def identity(self, session: Session) -> dict | None:
        """The launcher's `identity` for the session (C8.3), which a `question` read of it takes; None while no copy is
        approved, and when the launcher fails or names another session."""

    def spool(self) -> Spool:
        """The spool of declared questions that these sources read (C8.12): the engine never names one."""


def stewards_dir(cfg: Config) -> Path:
    """Where the stewards' directories are: the conductor's own in production, and in development the fixture fleet's
    under the state directory (Task 39), as `launch.data_dir` places the director's data, since a development
    gateway's `conductor_dir` is the real one, kept for the router copy's git objects."""
    if cfg.env == "prod":
        return cfg.conductor_dir
    return cfg.state_dir / "fleet" / "conductor"


def _cause(error: RouterUnavailable) -> str:
    """A store's state in C10.1's terms: `locked` while a writer held it past the retries, else `unreadable`, which
    is also a store not there at all."""
    return "locked" if error.cause == "locked" else "unreadable"


class LiveSources:
    """The sources on hera, or in the development fleet. One snapshot at a time: `state.json` keeps its reader's
    stamp, and the engine's ticks never overlap."""

    def __init__(self, cfg: Config, catalog: Catalog, transcripts: Transcripts, run=run_json,
                 spool: Path | None = None) -> None:
        self._cfg, self._catalog, self._transcripts, self._run = cfg, catalog, transcripts, run
        # The declared questions' spool (C8.12): the configuration's own (`spool_dir`), which in production is under
        # the home, unless one is given, as every test's is.
        self._spool = Spool(spool_dir(cfg) if spool is None else spool)
        director = data_dir(cfg)
        self._router_path = director / ROUTER_STORE
        self._discussion_path = director / DISCUSSION_STORE
        self._state = StateReader(director / STATE_FILE, cfg.tz)
        self._stewards = StewardReader(stewards_dir(cfg))
        self._responses: dict[str, tuple[str, str]] = {}  # each session's last response, by its content_version

    async def snapshot(self, now: float, router_ids: Iterable[str] = ()) -> Snapshot:
        """Read every source once: the router rows created in the last 7 days and every row `router_ids` names, the
        discussions and their turns, `state.json` when its stamp has moved, and the stewards' files."""
        try:
            rows = await asyncio.to_thread(read_rows, self._router_path, now - ROUTER_WINDOW_S, list(router_ids))
            router_source = "ok"
        except RouterUnavailable as error:
            rows, router_source = None, _cause(error)
        try:
            discussions = await asyncio.to_thread(read_discussions, self._discussion_path)
            discussion_source = "ok"
        except RouterUnavailable as error:
            discussions, discussion_source = None, _cause(error)
        view = await asyncio.to_thread(self._state.read)
        stewards = await self.stewards()
        return Snapshot(now, rows, router_source, discussions, self._state.last_good, view is not None, stewards,
                        self._catalog.sessions(), self._catalog.hosts(), discussion_source, self._state.status)

    async def question(self, identity: dict, tool: str | None) -> dict:
        return await self._transcripts.question(identity, tool)

    async def last_response(self, session: Session) -> str | None:
        """The session's last response by `read_output`, asked after by the `content_version` of the response kept
        once a read has given one: an `unchanged` answer gives the response kept, and one that does not confirm it
        drops it, so that the next call reads in full. None when the call fails or gives no text."""
        known = self._responses.get(session.id)
        got = await read_output(self._cfg, self._run, session, None if known is None else known[0])
        if got.outcome == "unchanged":
            return known[1]
        if got.outcome == "read" and got.version is not None:
            self._responses[session.id] = (got.version, got.content)
        elif got.outcome != "failed":  # unconfirmed, or a response not parsed from one transcript file, with no version
            self._responses.pop(session.id, None)
        return got.content

    async def pane(self, session: Session) -> str | None:
        return await capture_pane(self._cfg, self._run, session)

    async def stewards(self) -> dict[str, StewardFiles]:
        """`StewardReader.scan` in a thread, off the event loop. The snapshots and the fleet each call it, and their
        scans may overlap, as the reader allows."""
        return await asyncio.to_thread(self._stewards.scan)

    async def discussions(self) -> tuple[list[Discussion], list[Turn]] | None:
        """The discussion store's discussions and turns, read in one transaction in a thread, off the event loop
        (`readers.discussions.read_discussions`), as `snapshot` reads them, for withdrawal's rule 5 to read again once
        its `question` read is back (the whole-branch review's F12); None for a store that could not be read, never an
        empty one (§4.8)."""
        try:
            return await asyncio.to_thread(read_discussions, self._discussion_path)
        except RouterUnavailable:
            return None

    async def rows_again(self, ids: list[str]) -> list[RouterRow] | None:
        """The router's rows that `ids` name, read now in a thread, off the event loop, for withdrawal's rule 7 to
        read a card's row again once its `question` read is back (C1.8): `read_rows` with a cutoff past every row, so
        that only the rows named are read. None for a store that could not be read, never an empty one (§4.8)."""
        try:
            return await asyncio.to_thread(read_rows, self._router_path, math.inf, list(ids))
        except RouterUnavailable:
            return None

    async def output(self, session: Session, known: str | None) -> Output:
        """`read_output` for the session, by these sources' runner: the answer as it came, nothing of it kept here,
        since its caller keeps the response that `known` names."""
        return await read_output(self._cfg, self._run, session, known)

    async def identity(self, session: Session) -> dict | None:
        """The session's identity from the approved copy (`Transcripts.identity`): None while none is approved."""
        return await self._transcripts.identity(session)

    def spool(self) -> Spool:
        return self._spool


async def capture_pane(cfg: Config, run: Callable[..., Awaitable[RunResult]], session: Session) -> str | None:
    """`agent-deck session output --pane --json` for the session, by `run`: its tmux pane, unstripped. None when the
    call fails or gives no text. The engine reads a pane for a menu the scanner missed, and the app for its Pane view
    (C3.2)."""
    result = await session_call(cfg, run, session, ["session", "output", "--pane", "--json", session.id])
    content = result.data.get("content") if result.code == 0 and isinstance(result.data, dict) else None
    return content if isinstance(content, str) else None


@dataclass(frozen=True)
class Output:
    """One answer of `session output --json`, as `read_output` reads it."""
    outcome: str  # `read`, `unchanged`, `unconfirmed` or `failed`
    content: str | None = None  # the response, as agent-deck gave it, for `read`; "" when the session has none
    version: str | None = None  # its `content_version` in VERSION's form, for `read`, and the one asked after, for
    # `unchanged`; None when agent-deck named none, or one out of that form
    timestamp: float | None = None  # its `timestamp`, Unix seconds (`catalog.parse_time`), for `read`; None for none


async def read_output(cfg: Config, run: Callable[..., Awaitable[RunResult]], session: Session,
                      known: str | None) -> Output:
    """`agent-deck session output --json <id>` for the session, by `run`: its last response, as agent-deck parses it
    from its transcript. The one reader of that call, for the engine (`LiveSources.last_response`) and for the said
    read (`readers.said`). With `known`, the `content_version` of the response the caller keeps, the call is made with
    `--if-version <known>`: while the transcript has not moved, agent-deck answers `{"unchanged": true}` from a stat
    alone and logs no read. `known` is sent only in VERSION's form. The answer is one of four:

    - `read`: exit 0 with a `content` that is text, with its version and its time;
    - `unchanged`: exit 0 with `unchanged` true, naming `known`: the response the caller keeps stands;
    - `unconfirmed`: exit 0 with `unchanged` true and any other version, or none, or with no `known` asked after: the
      answer says nothing of the response kept, which the caller drops, so that its next call reads in full;
    - `failed`: anything else, another exit, a timeout, a program not started, or JSON with neither: the caller
      keeps what it had."""
    known = known if known is not None and VERSION.fullmatch(known) else None
    result = await session_call(cfg, run, session,
                                ["session", "output", "--json", *(["--if-version", known] if known else []),
                                 session.id])
    data = result.data
    if result.code != 0 or not isinstance(data, dict):
        return Output("failed")
    version = data.get("content_version")
    version = version if isinstance(version, str) and VERSION.fullmatch(version) else None
    if data.get("unchanged") is True:
        return Output("unchanged", version=known) if known is not None and version == known else Output("unconfirmed")
    content = data.get("content")
    if not isinstance(content, str):
        return Output("failed")
    return Output("read", content, version, parse_time(data.get("timestamp")))


async def session_call(cfg: Config, run: Callable[..., Awaitable[RunResult]], session: Session,
                       args: list[str]) -> RunResult:
    """agent-deck with `args`, by `run`, through `remote <name>` for a remote's session, which is given the longer
    wait of a call over ssh; in development with `launch.development_env`, so that it reaches the fixture fleet."""
    prefix = [] if session.remote is None else ["remote", session.remote]
    return await run([cfg.agent_deck, *prefix, *args],
                     timeout=LIST_TIMEOUT_S if session.remote is None else REMOTE_TIMEOUT_S, env=development_env(cfg))
