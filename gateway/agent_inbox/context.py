"""The context that the gateway's parts share (design §12.2): its configuration, its store, its clock, its keys and
its switches. Later tasks each add the field they name, with a default, so that a context made with these seven
alone still builds."""
import sqlite3
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from agent_inbox.bus import Bus
from agent_inbox.clock import Clock
from agent_inbox.config import Config
from agent_inbox.executors.locks import SessionLocks
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.readers.catalog import Catalog
from agent_inbox.readers.discussions import Turn
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.run import RunResult, run_json
from agent_inbox.routercopy import CopyGuard

if TYPE_CHECKING:  # the engine and the holds take a context, so their modules are imported only for the annotations
    from agent_inbox.engine import Engine
    from agent_inbox.holds import Holds
    from agent_inbox.sources import Sources


@dataclass
class Context:
    cfg: Config
    db: sqlite3.Connection
    clock: Clock
    tag_key: bytes  # the key of C7.1's tags
    pin: str  # the leaf certificate's pin (CC-2), the comparison code's last line (C6.3)
    switches: Switches
    addresses: AddressLimiter  # requests per source address, before authentication (§12.7 check 0)
    copy: CopyGuard | None = None  # the router copy's checks and C10.1's router_copy (§12.1)
    engine: Engine | None = None  # registration and withdrawal (§12.2 item 4)
    catalog: Catalog | None = None  # agent-deck's sessions, hosts and conductors (§10.7)
    bus: Bus = field(default_factory=Bus)  # wakes the event streams, and ends a revoked device's (C2.4)
    presence: dict[str, dict] = field(default_factory=dict)  # each device's latest report, by its id (CC-16)
    health: Callable[[], dict] = lambda: {}  # C10.1's snapshot, for sync and the stream; Task 36 gives the live one
    keepalive_s: float = 15.0  # C2.4: a stream with nothing to send sends a comment line this often
    run: Callable[..., Awaitable[RunResult]] = run_json  # the subprocess runner that every call path uses (§12.2)
    holds: Holds | None = None  # the undo holds (§6.6): placed by the writes, applied as they fall due
    locks: SessionLocks = field(default_factory=SessionLocks)  # one write at a time for each session (§12.2 item 5)
    # The router's row by its id, read off the event loop, for the router executor's waits and settles (C8.2); None
    # reads the router's store in `launch.data_dir` with `readers.routerstore.read_row`.
    read_row: Callable[[str], RouterRow | None] | None = None
    # The discussion store's turn by its event, read off the event loop, for the discussion executor's settle of a
    # submit that told nothing (C8.4); None reads the discussion store in `launch.data_dir` with
    # `readers.discussions.find_turn`.
    find_turn: Callable[[str], Turn | None] | None = None
    # The engine's sources, which whoever makes the engine (Task 38) gives the context too: the fleet reads the
    # stewards' files through them (CC-22; the coordinator's ruling on Task 28). None reads no steward's files.
    sources: Sources | None = None
    # The gateway's notices (§8.1, C11.8): `raise_notice(check, **args)` raises the notice of `check` with the arguments
    # of its ask, as the settle of a steward's answer raises `not-applied` with `q_id` and `key` (Task 35, UX-4). A
    # no-op until Task 36 gives the live one.
    raise_notice: Callable[..., None] = lambda check, **args: None
