"""Stand-ins for the gateway's live parts, for tests. Each name is added by the task that first needs it and extended,
never redefined."""
import copy
from pathlib import Path

from agent_inbox.readers.catalog import HostState, Session
from agent_inbox.readers.declarations import Spool
from agent_inbox.readers.scanstate import StateView
from agent_inbox.readers.stewards import StewardFiles, StewardReader
from agent_inbox.sources import Output, Snapshot

FIXTURES = Path(__file__).parent / "fixtures"


class FakeSources:
    """A `Sources` whose snapshot fields, transcript, last responses and panes the test sets directly. Each snapshot is
    made of the fields as they stand when it is taken, `now` included, whatever time the engine asks at. Its stewards' files, `steward_files`, are the fixture
    conductor's, as Task 16's reader reads them, unless `stewards=` is given, and `stewards()` reads them as they stand
    (the Sources protocol's, which the engine's settle reads after the replies; Task 35c); `question` is what
    every `question` read gives, `nothing` when it is not given; `last_responses` and `panes` map a session
    id to its text, a session not named having none. Phase 2D's Task 7a adds what a
    declared question is judged by: `spool()`, the spool at `spool=`, which with none given lists nothing and touches
    no file system, so that no test's engine reads a spool that its test did not make; `outputs`, each session's
    `session output` read by its id, a failed read for a session not named; and `transcripts`, what a
    `question` read gives for a session, `question` as given for any other, so that two
    sessions can say different things. Every call but `stewards()` and `spool()` is appended to `calls`, as its name
    and arguments."""

    def __init__(self, *, now: float, state: StateView | None = None,
                 state_changed: bool = False, stewards: dict[str, StewardFiles] | None = None,
                 sessions: dict[str, Session] | None = None, hosts: dict[str, HostState] | None = None,
                 state_source: str = "ok", question: dict | None = None,
                 last_responses: dict[str, str] | None = None, panes: dict[str, str] | None = None,
                 spool: Path | None = None) -> None:
        self.now = now
        self.state = state
        self.state_changed = state_changed
        self.steward_files = StewardReader(FIXTURES / "conductor").scan() if stewards is None else stewards
        self.sessions = {} if sessions is None else sessions
        self.hosts = {} if hosts is None else hosts
        self.state_source = state_source
        self.transcript = {"outcome": "nothing"} if question is None else question
        self.last_responses = {} if last_responses is None else last_responses
        self.panes = {} if panes is None else panes
        self.outputs: dict[str, Output] = {}  # by session id: what `output` reads
        self.transcripts: dict[str, dict] = {}  # by session id: what `question` reads
        self._spool = Spool(spool)
        self.calls: list[tuple] = []

    def with_stewards(self, stewards: dict[str, StewardFiles]) -> "FakeSources":
        """A copy of these sources that holds `stewards` as its stewards' files, every other field as it stands here,
        and that records its own calls."""
        other = copy.copy(self)
        other.steward_files = stewards
        other.calls = []
        return other

    async def snapshot(self, now: float) -> Snapshot:
        self.calls.append(("snapshot", now))
        return self.snapshot_now()

    def snapshot_now(self) -> Snapshot:
        """The snapshot of the fields as they stand, made without awaiting and recording no call (Task 36), for a test
        that hands one to a check itself."""
        return Snapshot(self.now, self.state, self.state_changed, self.steward_files, self.sessions, self.hosts,
                        self.state_source)

    async def question(self, session: Session) -> dict:
        self.calls.append(("question", session.id))
        return self.transcripts.get(session.id, self.transcript)

    async def last_response(self, session: Session) -> str | None:
        self.calls.append(("last_response", session.id))
        return self.last_responses.get(session.id)

    async def pane(self, session: Session) -> str | None:
        self.calls.append(("pane", session.id))
        return self.panes.get(session.id)

    async def stewards(self) -> dict[str, StewardFiles]:
        return self.steward_files

    async def output(self, session: Session, known: str | None) -> Output:
        self.calls.append(("output", session.id, known))
        return self.outputs.get(session.id, Output("failed"))

    def spool(self) -> Spool:
        return self._spool
