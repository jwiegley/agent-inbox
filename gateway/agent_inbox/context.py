"""The context that the gateway's parts share (design §12.2): its configuration, its store, its clock, its keys and
its switches. Every other field has a default, so that a context made with these seven alone still builds;
`attach_health` gives it the gateway's health (Task 36)."""
import asyncio
import sqlite3
from collections.abc import Awaitable, Callable
import os
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from agent_inbox.bus import Bus
from agent_inbox.clock import Clock
from agent_inbox.config import Config
from agent_inbox.drain import Drain
from agent_inbox.executors.locks import SessionLocks
from agent_inbox.limits import AddressLimiter, DeviceRequests, Switches
from agent_inbox.readers.catalog import Catalog
from agent_inbox.readers.discussions import Turn
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.run import RunResult, TextResult, run_json, run_text
from agent_inbox.routercopy import CopyGuard

if TYPE_CHECKING:  # the engine and the holds take a context, so their modules are imported only for the annotations
    from agent_inbox.api.static import Bundle
    from agent_inbox.asksmodel import AsksReader
    from agent_inbox.engine import Engine
    from agent_inbox.fleet import FleetCollector
    from agent_inbox.health import Health
    from agent_inbox.holds import Holds
    from agent_inbox.notify.notifier import Notifier
    from agent_inbox.notify.webpush import Vapid
    from agent_inbox.readers.pinative import PiNative
    from agent_inbox.sources import Sources


@dataclass
class SendPolls:
    """What the direct route keeps, for the life of the process, of the sends whose replies it still reads
    (`executors.conductor.match_replies`; CC-185). None of it is stored: a start begins each again."""
    # By the send's id, the run of read listings of its host that lacked its session: the time the run was first
    # seen, the time of the last listing counted, and how many were (`executors.conductor._session_gone`).
    absent: dict[str, tuple[float, float | None, int]] = field(default_factory=dict)
    failing: set[str] = field(default_factory=set)  # the sends whose last poll failed, each logged once for it
    # By the session's id, the monotonic time at which its sends of the gateway's own way were last polled: those to one
    # session in one round, so that what each of them finds is written in its order (`_poll_due`; CC-235).
    own: dict[str, float] = field(default_factory=dict)
    started: float | None = None  # the monotonic time of the process's first reading of the replies
    at_start: frozenset[str] | None = None  # the sends that it found still read; None until it has looked for them
    let_go_at_start: int = 0  # how many of those were let go since
    summed: bool = False  # once `conductor.start_judged` has said so


@dataclass
class Context:
    cfg: Config
    db: sqlite3.Connection
    clock: Clock
    tag_key: bytes  # the key of C7.1's tags
    switches: Switches
    addresses: AddressLimiter  # requests per source address, before authentication (§12.7 check 0)
    warden_question_hosts: frozenset[str] = field(default_factory=lambda: frozenset(
        os.environ.get("AGENT_INBOX_WARDEN_QUESTION_HOSTS", "").split(",")) & {"hera", "clio", "titan"})
    question_hosts: frozenset[str] = field(default_factory=lambda: frozenset(
        os.environ.get("AGENT_INBOX_QUESTION_HOSTS", "").split(",")) & {"hera", "clio", "titan"})
    drain: Drain = field(init=False)
    copy: CopyGuard | None = None  # the router copy's checks and C10.1's router_copy (§12.1)
    engine: Engine | None = None  # registration and withdrawal (§12.2 item 4)
    catalog: Catalog | None = None  # agent-deck's sessions, hosts and conductors (§10.7)
    bus: Bus = field(default_factory=Bus)  # wakes the event streams, and ends a revoked device's (C2.4)
    presence: dict[str, dict] = field(default_factory=dict)  # each device's latest report, by its id (CC-16)
    # Rule 11's clause last logged for each item, by its id (`currency.asks`): what `asks.decided` is held against
    asks_decided: dict[str, str] = field(default_factory=dict)
    # The sessions that wait at a box which the scanner noted and no item carries, by their ids, each with when
    # that was first seen and its host (`currency.Currency._note_boxes`): Health's, as `dialog_unread` (C10.1)
    boxes_unread: dict[str, tuple[float, str]] = field(default_factory=dict)
    # C10.1's snapshot, for sync and the stream; `attach_health` gives the live one.
    health: Callable[[], dict] = lambda: {}
    keepalive_s: float = 15.0  # C2.4: a stream with nothing to send sends a comment line this often
    run: Callable[..., Awaitable[RunResult]] = run_json  # the subprocess runner that every call path uses (§12.2)
    run_text: Callable[..., Awaitable[TextResult]] = run_text  # the same runner for agent-mail's two calls (C3.7)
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
    # The fleet collector (§12.2 item 8; C3.7): the snapshot `GET /v1/fleet` serves and its `fleet_rev`, which the
    # engine feeds at the end of each tick. None feeds none; `api.app.build_app` gives a context without one its own.
    fleet: FleetCollector | None = None
    # The gateway's notices (§8.1, C11.8): `raise_notice(check, **args)` raises the notice of `check` with the arguments
    # of its ask, as the settle of a steward's answer raises `not-applied` with `q_id` and `key` (Task 35, UX-4). A
    # no-op until `attach_health` gives the live one.
    raise_notice: Callable[..., None] = lambda check, **args: None
    # The gateway's health (Task 36): its checks, which the engine runs at each tick, and its notices. None runs no
    # check; `attach_health` sets it.
    health_checks: Health | None = None
    # The notifier (C7.6): None while gateway.toml holds no configuration for it, and nothing is then notified.
    notifier: Notifier | None = None
    # The tasks that carry the answers and the replies accepted from a notification to their owners (`api.ha`), by
    # the `answer_id`, each from its start until it ends: a stop waits for them with the loops
    # (`server._wind_down`), and the settle of what such a task left passes over one still at work. And the answers
    # whose task failed and whose settle failed too, each with its item, kept for the intake's next look
    # (`api.ha.settle_left`). Neither outlives the process: a start settles what a stop left from the store. The
    # tasks of the gateway's own answers, a form's review that it submits by itself, are kept here too, by their
    # `answer_id` (`executors.ownsubmit.dispatch`), so that a stop waits for them as for the others.
    ha_tasks: dict[str, asyncio.Task] = field(default_factory=dict)
    ha_unsettled: dict[str, str] = field(default_factory=dict)
    # True once a production gateway took a request that carried no forwarded address (C0.7,
    # CC-77), which hera's nginx before it never sends: logged once, as `proxy.no_forwarded_address`, when it turns,
    # and it stays so until the next start. A browser's own request, which carries `Sec-Fetch-Site` and no `Origin`
    # that is gateway.toml's `origin`, and a call of `/v1/ha/*` never turn it (`api.app._client`): a dropped header
    # shows at the client's first POST, and a GET alone shows nothing.
    unforwarded: bool = False
    # The web client's bundle, which the static routes serve (C0.7, CC-78): `api.app.build_app` gives a context
    # without one the bundle under `web_root`.
    bundle: Bundle | None = None
    # The signed requests of each device, counted once a request is verified (C3.1, CC-77).
    device_requests: DeviceRequests = field(default_factory=DeviceRequests)
    # Web push's key and its contact (C7.10, CC-87): what a browser subscribes under and what signs each push's
    # token. None while web push is not configured: a browser's read of its subscription and its making of one
    # then answer `push_off` (`api.push`).
    vapid: Vapid | None = None
    # The model's readings of the chats' newest agent turns (the contracts' C1.8, rule 11): None while gateway.toml's
    # `asks_model` is `off`, as it always is in development, and the fixed rule alone then says what asks.
    asks: AsksReader | None = None
    # The reader of the Pi sessions' own files (C8.13), which keeps in the background what each listed Pi session's
    # file says of a pending `ask_user` call: None reads none, and no such call is then an item.
    pinative: PiNative | None = None
    # The direct route's own notes of the sends it still reads (CC-185): which sessions the listings lack, which
    # polls fail, and what the start found.
    polls: SendPolls = field(default_factory=SendPolls)

    def __post_init__(self) -> None:
        self.drain = Drain(self.cfg.maintenance_path)

    def attach_health(self, health: Health) -> None:
        """Make `health` the gateway's (Task 36): its snapshot at the clock's time as `health`, which sync and the event
        streams serve (C10.1); its notice of an event as `raise_notice`; its `breaker` notice told of each trip of the
        switches (`Switches.on_trip`); and its checks, which the engine runs at each tick, as `health_checks`."""
        self.health = lambda: health.snapshot(self.clock.now())
        self.raise_notice = health.raise_notice
        self.switches.on_trip = health.breaker_tripped
        self.health_checks = health
