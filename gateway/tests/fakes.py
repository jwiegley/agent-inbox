"""Stand-ins for the gateway's live parts, for tests. Each name is added by the task that first needs it and extended,
never redefined."""
import copy
from collections.abc import Iterable
from pathlib import Path

from agent_inbox.readers.catalog import HostState, Session
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import StateView
from agent_inbox.readers.stewards import StewardFiles, StewardReader
from agent_inbox.readers.transcripts import LAUNCHER_FAILED
from agent_inbox.sources import Snapshot

FIXTURES = Path(__file__).parent / "fixtures"
_EMPTY = object()  # a store that was read and holds nothing, as against None, a store that could not be read


class FakeSources:
    """A `Sources` whose snapshot fields, transcript, last responses and panes the test sets directly. Each snapshot is
    made of the fields as they stand when it is taken, `now` included, whatever time the engine asks at; the router ids
    asked for are recorded but read nothing. The router's store and the discussion store hold nothing unless they are
    given, and None for either is a store that could not be read. Its stewards' files, `steward_files`, are the fixture
    conductor's, as Task 16's reader reads them, unless `stewards=` is given, and `stewards()` reads them as they stand
    (the Sources protocol's, which the engine's settle reads after the replies; Task 35c); its discussions and turns,
    `discussion_rows`, are `discussions=` as given, and `discussions()` reads them as they stand (the Sources
    protocol's, which rule 5 reads again after its `question` read; the whole-branch review's F12); `question` is what
    every transcript read gives, the launcher's failure when it is not given; `last_responses` and `panes` map a session
    id to its text, a session not named having none. `rows_again` (phase 2D, Task 2), the router's rows read again
    in the middle of a tick, gives those of `rows_now` that it is asked for once a test has set it, None for a store
    that could not be read then, and until then those of `router_rows` as they stand. Every call but `stewards()` is
    appended to `calls`, as its name and arguments."""

    def __init__(self, *, now: float, router_rows: list[RouterRow] | None = _EMPTY, router_source: str = "ok",
                 discussions: tuple[list[Discussion], list[Turn]] | None = _EMPTY, state: StateView | None = None,
                 state_changed: bool = False, stewards: dict[str, StewardFiles] | None = None,
                 sessions: dict[str, Session] | None = None, hosts: dict[str, HostState] | None = None,
                 discussion_source: str = "ok", state_source: str = "ok", question: dict | None = None,
                 last_responses: dict[str, str] | None = None, panes: dict[str, str] | None = None) -> None:
        self.now = now
        self.router_rows = [] if router_rows is _EMPTY else router_rows
        self.router_source = router_source
        self.discussion_rows = ([], []) if discussions is _EMPTY else discussions
        self.state = state
        self.state_changed = state_changed
        self.steward_files = StewardReader(FIXTURES / "conductor").scan() if stewards is None else stewards
        self.sessions = {} if sessions is None else sessions
        self.hosts = {} if hosts is None else hosts
        self.discussion_source = discussion_source
        self.state_source = state_source
        self.transcript = dict(LAUNCHER_FAILED) if question is None else question
        self.last_responses = {} if last_responses is None else last_responses
        self.panes = {} if panes is None else panes
        self.rows_now: list[RouterRow] | None = _EMPTY  # what `rows_again` reads, once a test sets it
        self.calls: list[tuple] = []

    def with_stewards(self, stewards: dict[str, StewardFiles]) -> "FakeSources":
        """A copy of these sources that holds `stewards` as its stewards' files, every other field as it stands here,
        and that records its own calls."""
        other = copy.copy(self)
        other.steward_files = stewards
        other.calls = []
        return other

    async def snapshot(self, now: float, router_ids: Iterable[str] = ()) -> Snapshot:
        self.calls.append(("snapshot", now, tuple(router_ids)))
        return self.snapshot_now()

    def snapshot_now(self) -> Snapshot:
        """The snapshot of the fields as they stand, made without awaiting and recording no call (Task 36), for a test
        that hands one to a check itself."""
        return Snapshot(self.now, self.router_rows, self.router_source, self.discussion_rows, self.state,
                        self.state_changed, self.steward_files, self.sessions, self.hosts, self.discussion_source,
                        self.state_source)

    async def question(self, identity: dict, tool: str | None) -> dict:
        self.calls.append(("question", identity, tool))
        return self.transcript

    async def last_response(self, session: Session) -> str | None:
        self.calls.append(("last_response", session.id))
        return self.last_responses.get(session.id)

    async def pane(self, session: Session) -> str | None:
        self.calls.append(("pane", session.id))
        return self.panes.get(session.id)

    async def stewards(self) -> dict[str, StewardFiles]:
        return self.steward_files

    async def discussions(self) -> tuple[list[Discussion], list[Turn]] | None:
        self.calls.append(("discussions",))
        return self.discussion_rows

    async def rows_again(self, ids: list[str]) -> list[RouterRow] | None:
        self.calls.append(("rows_again", tuple(ids)))
        rows = self.router_rows if self.rows_now is _EMPTY else self.rows_now
        return None if rows is None else [row for row in rows if row.id in ids]
