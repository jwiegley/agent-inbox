"""What the approved router copy carries (C8.9; design §12.1): which of R1, R2, R6 and R8 its code holds, and apart
from R8's one-time answers, R8's No, then chat, learnt from the copy's own markers by the launcher's `capabilities`
(C8.7), never from its commit's message or its date. They are read when a copy is approved and at each start, kept
with the approved commit in `meta.router_copy` as `"capabilities": {"r1", "r2", "r6", "r8", "no_then_chat"}`, and
shown in the health snapshot (C10.1). Whatever cannot be read carries none, so that the gateway fails closed: a card
whose route the copy lacks keeps `Needs the pane for now`, and a record of other keys, one kept before No, then chat
had its own, carries none until the next start reads the copy again."""
import asyncio
import json
import sqlite3
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from agent_inbox.config import Config
from agent_inbox.launch import call_launcher
from agent_inbox.logrule import log_event
from agent_inbox.readers.run import run_json
from agent_inbox.store import meta_get, meta_set, txn

if TYPE_CHECKING:  # the context's module reads the router copy's, which reads this one
    from agent_inbox.context import Context

READ_TIMEOUT_S = 30  # the launcher's `capabilities`, which imports the copy and reads no store


@dataclass(frozen=True)
class Capabilities:
    r1: bool = False  # discord_qna defines app_main
    r2: bool = False  # direct_threads defines submit_main
    r6: bool = False  # discord_qna.APP_OPS holds text and chat
    r8: bool = False  # discord_qna.APP_ONE_TIME is True: a permission dialog's one-time Yes and No by op answer
    no_then_chat: bool = False  # discord_qna.APP_OPS holds no-then-chat

    def as_json(self) -> dict:
        return asdict(self)


NONE = Capabilities()
KEYS = frozenset(NONE.as_json())


def parse(data: object) -> Capabilities:
    """The capabilities that `data` gives, when it is an object of exactly the five keys, each a bool; else NONE."""
    if not isinstance(data, dict) or data.keys() != KEYS or not all(type(value) is bool for value in data.values()):
        return NONE
    return Capabilities(**data)


def read(cfg: Config, copy_dir: Path) -> Capabilities:
    """The capabilities of the copy at `copy_dir`, by the launcher's `capabilities`; NONE for a launcher that fails,
    times out, cannot be started, or prints anything but C8.9's object. Synchronous, with an event loop of its own:
    it is called only off the gateway's loop, in a thread for the phone's approval and the start's refresh, and at
    the terminal, which has none."""
    call = call_launcher(cfg, copy_dir, "capabilities", None, READ_TIMEOUT_S, run=run_json)
    try:
        result = asyncio.run(call)
    except Exception as error:
        call.close()  # never awaited when asyncio.run refused it
        log_event("copycaps.unread", error=type(error).__name__.lower())
        return NONE
    if result.code != 0:
        log_event("copycaps.unread", code=result.code, timed_out=result.timed_out)
        return NONE
    return parse(result.data)


def of(db: sqlite3.Connection) -> Capabilities:
    """The approved copy's capabilities as `meta.router_copy` keeps them; NONE with no copy or no readable record."""
    from agent_inbox.routercopy import COPY_KEY  # the router copy's module reads this one, so it comes in here
    try:
        record = json.loads(meta_get(db, COPY_KEY) or "null")
    except ValueError:
        return NONE
    return parse(record.get("capabilities")) if isinstance(record, dict) else NONE


async def refresh(ctx: "Context") -> Capabilities:
    """Read the approved copy's capabilities again, off the event loop, and write them into its record; what was
    written, NONE with no copy approved, when nothing is written. A copy whose files do not match their hashes
    (`routercopy.verify`) is never run, as the guard never runs one, and carries none. When another commit is approved
    while the copy is read, its approval wrote its own capabilities, and nothing is written here."""
    from agent_inbox import routercopy  # the router copy's module reads this one, so it comes in here
    info = routercopy.current(ctx.db, ctx.cfg)
    if info is None:
        return NONE
    caps = await asyncio.to_thread(read, ctx.cfg, info.dir) if routercopy.verify(info) else NONE
    with txn(ctx.db):
        record = json.loads(meta_get(ctx.db, routercopy.COPY_KEY) or "null")
        if isinstance(record, dict) and record.get("commit") == info.commit:
            meta_set(ctx.db, routercopy.COPY_KEY,
                     json.dumps({**record, "capabilities": caps.as_json()}, separators=(",", ":")))
    return caps
