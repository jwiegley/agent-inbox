"""The context that the gateway's parts share (design §12.2): its configuration, its store, its clock, its keys and
its switches. Later tasks each add the field they name, with a default, so that a context made with these seven
alone still builds."""
import sqlite3
from dataclasses import dataclass

from agent_inbox.clock import Clock
from agent_inbox.config import Config
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.routercopy import CopyGuard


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
