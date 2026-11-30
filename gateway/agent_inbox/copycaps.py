"""What the approved router copy carries (C8.9; design §12.1): which of R1, R2, R6 and R8 its code holds, and apart
from R8's one-time answers, R8's No, then chat, and whether its R2 takes the handover of what the chat showed (C8.4),
each learnt from the copy's own six markers by the launcher's `capabilities` (C8.7), never from its commit's message
or its date. They are read when a copy is approved and at each start, kept with the approved commit in
`meta.router_copy` as `"capabilities": {"r1", "r2", "r6", "r8", "no_then_chat", "handover"}`, and shown in the health
snapshot (C10.1). Whatever cannot be read carries none, so that the gateway fails closed: a card whose route the copy
lacks keeps `The inbox cannot answer this yet: the director's router is not approved`, and a record of other keys, one kept before No, then chat or before the handover
had its own, carries none until the next start reads the copy again. A read that failed, the launcher not started,
timed out, exited otherwise than 0 or printing anything but C8.9's object, is told apart from one that found no
marker: it records none and marks the record unread (`UNREAD`), and the engine makes it again, no more often than
every RETRY_S, until one read succeeds for the approved commit (`pending`), so that one launcher failure at a start or
at an approval does not leave every router card needing the pane until the next start. A read that keeps failing in
one way is logged once in the process, not once a minute."""
import asyncio
import json
import sqlite3
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from agent_inbox.config import Config
from agent_inbox.launch import call_launcher, development_env
from agent_inbox.logrule import log_event
from agent_inbox.readers.run import run_json
from agent_inbox.store import meta_get, meta_set, txn

if TYPE_CHECKING:  # the context's module reads the router copy's, which reads this one
    from agent_inbox.context import Context

READ_TIMEOUT_S = 30  # the launcher's `capabilities`, which imports the copy and reads no store
RETRY_S = 60.0  # a read that failed is made again by the engine no more often than this (`pending`)
UNREAD = "capabilities_unread"  # the record's mark, `true`, of capabilities that could not be read: none, for now
# The failed read that `read` last logged, the copy's directory and the failure's fields, None after a read that
# succeeded: the same failure of the same copy is logged once in the process, and again only when it changes
_UNREAD_LOGGED: tuple | None = None


@dataclass(frozen=True)
class Capabilities:
    r1: bool = False  # discord_qna defines app_main
    r2: bool = False  # direct_threads defines submit_main
    r6: bool = False  # discord_qna.APP_OPS holds text and chat
    r8: bool = False  # discord_qna.APP_ONE_TIME is True: a permission dialog's one-time Yes and No by op answer
    no_then_chat: bool = False  # discord_qna.APP_OPS holds no-then-chat
    handover: bool = False  # direct_threads.APP_HANDOVER is True: R2 takes `shown` and binds by it (C8.4)

    def as_json(self) -> dict:
        return asdict(self)


NONE = Capabilities()
KEYS = frozenset(NONE.as_json())


def _shaped(data: object) -> bool:
    """Whether `data` is C8.9's object: exactly the six keys, each a bool."""
    return isinstance(data, dict) and data.keys() == KEYS and all(type(value) is bool for value in data.values())


def parse(data: object) -> Capabilities:
    """The capabilities that `data` gives, when it is an object of exactly the six keys, each a bool; else NONE."""
    return Capabilities(**data) if _shaped(data) else NONE


def read(cfg: Config, copy_dir: Path) -> Capabilities | None:
    """The capabilities of the copy at `copy_dir`, by the launcher's `capabilities`, NONE for a copy that carries no
    marker; or None for a read that failed, logged as `copycaps.unread` (`_unread`): a launcher that fails, times out
    or cannot be started, and one that exits 0 and prints anything but C8.9's object. Synchronous, with an event loop
    of its own: it is called only off the gateway's loop, in a thread for the phone's approval, the start's refresh
    and the engine's, and at the terminal, which has none."""
    global _UNREAD_LOGGED
    call = call_launcher(cfg, copy_dir, "capabilities", None, READ_TIMEOUT_S, run=run_json)
    try:
        result = asyncio.run(call)
    except Exception as error:
        call.close()  # never awaited when asyncio.run refused it
        return _unread(copy_dir, error=type(error).__name__.lower())
    if result.code != 0:
        return _unread(copy_dir, code=result.code, timed_out=result.timed_out)
    if not _shaped(result.data):
        return _unread(copy_dir, code=0, shape=type(result.data).__name__.lower())
    _UNREAD_LOGGED = None
    return parse(result.data)


def _unread(copy_dir: Path, **failure: object) -> None:
    """A failed read of the capabilities of the copy at `copy_dir`, logged as `copycaps.unread` with `failure`, its
    fields, unless the last failed read logged was this copy's with the same fields and no read has succeeded since
    (`_UNREAD_LOGGED`): the engine makes a failed read again every RETRY_S, so one that keeps failing in one way says
    so once in the process, and again when it fails otherwise."""
    global _UNREAD_LOGGED
    logged = (str(copy_dir), tuple(sorted(failure.items(), key=lambda field: field[0])))
    if logged != _UNREAD_LOGGED:
        log_event("copycaps.unread", **failure)
        _UNREAD_LOGGED = logged


def recorded(caps: Capabilities | None) -> dict:
    """What a copy's record keeps of a read of its capabilities (`read`): `capabilities`, and for a read that failed,
    `caps` None, none of them and the mark that they are unread (`UNREAD`), so that the gateway fails closed and the
    engine reads them again (`pending`)."""
    return {"capabilities": NONE.as_json(), UNREAD: True} if caps is None else {"capabilities": caps.as_json()}


def of(db: sqlite3.Connection) -> Capabilities:
    """The approved copy's capabilities as `meta.router_copy` keeps them; NONE with no copy or no readable record."""
    from agent_inbox.routercopy import COPY_KEY  # the router copy's module reads this one, so it comes in here
    try:
        record = json.loads(meta_get(db, COPY_KEY) or "null")
    except ValueError:
        return NONE
    return parse(record.get("capabilities")) if isinstance(record, dict) else NONE


def unread(db: sqlite3.Connection) -> bool:
    """Whether the approved copy's record is marked as one whose capabilities could not be read (`UNREAD`): by a read
    that failed at its approval, the phone's or the terminal's, at a start or at the engine's tick."""
    from agent_inbox.routercopy import COPY_KEY  # the router copy's module reads this one, so it comes in here
    try:
        record = json.loads(meta_get(db, COPY_KEY) or "null")
    except ValueError:
        return False
    return isinstance(record, dict) and record.get(UNREAD) is True


def pending(ctx: "Context") -> bool:
    """Whether the engine is to read the approved copy's capabilities again now (`refresh`): its record is marked
    unread, and a read can be made at all, which in development it cannot while the fleet's tmux directory is absent,
    the launcher then running nothing and logging so at each call (`launch.call_launcher`)."""
    return unread(ctx.db) and (development_env(ctx.cfg) is None or ctx.cfg.tmux_tmpdir.is_dir())


async def refresh(ctx: "Context") -> Capabilities:
    """Read the approved copy's capabilities again, off the event loop, and write them into its record; what was
    written, NONE with no copy approved, when nothing is written. A read that failed writes none and marks the record
    unread, for the engine to make it again (`recorded`, `pending`); one that succeeded takes the mark away. A copy
    whose files do not match their hashes (`routercopy.verify`) is never run, as the guard never runs one, and
    carries none, unmarked: nothing of it is read again until its files match and a start or an approval reads it.
    When another commit is approved while the copy is read, its approval wrote its own capabilities, and nothing is
    written here."""
    from agent_inbox import routercopy  # the router copy's module reads this one, so it comes in here
    info = routercopy.current(ctx.db, ctx.cfg)
    if info is None:
        return NONE
    caps = await asyncio.to_thread(read, ctx.cfg, info.dir) if routercopy.verify(info) else NONE
    with txn(ctx.db):
        record = json.loads(meta_get(ctx.db, routercopy.COPY_KEY) or "null")
        if isinstance(record, dict) and record.get("commit") == info.commit:
            kept = {key: value for key, value in record.items() if key != UNREAD}
            meta_set(ctx.db, routercopy.COPY_KEY, json.dumps({**kept, **recorded(caps)}, separators=(",", ":")))
    return NONE if caps is None else caps
