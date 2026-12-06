"""The gateway's process (design §4.7, §12.1, §12.2, §12.11, §18; contracts C2.3, C2.4, C3.1, C6.3, C8.2, C8.4; UX-16):
its context, the recovery at its start of what a stop left in flight, and its serving under launchd.

`build_context` makes the one context that every part shares: the store, the tag key read once, the TLS identity and
its pin, the switches, the router copy's guard, the catalog, the transcripts, the engine's sources (which the context
takes too, so that the fleet reads the stewards' files through the engine's reader), the engine, the holds, attached to
the engine as its listener, the health with its notices, and, where gateway.toml holds a carrier's configuration, Home
Assistant's or web push's, the notifier, with the webhook's address and the VAPID key, each read once (C7.6, C7.10). In
`loopback` mode (C0.1, CC-76) there is no TLS identity and no pin (`pin_of`).

`startup` settles, before any hold is applied and before anything is served, what the stop left in flight, each thing
from its owner's record and never by a new call (§4.7, UX-16), in this order:
1. Every hold still pending is dropped, `Not sent: gateway restarted` (`Holds.drop_pending_at_start`), each op's
   `on_drop` told of it: the modules that register the ops' appliers are imported here, so `appliers.HOLD_APPLIERS`
   is whole by then. A drop that cannot be made is raised, and the start goes no further. Then each message of
   John's still `in_hold`, its hold no longer `held`, was never sent, and is refused `Not sent: gateway restarted`,
   its text back in the composer, its hold dropped if its applier was cut off (`_settle_in_hold`).
2. Each send of the conductor route cut off is settled from its row (`executors.conductor.settle_cut_off`), John's
   message that it carried with it; then each card left `sending` from its router row
   (`executors.router.settle_cut_off`), and each held Chat that closed its card answered, now or before the stop, with
   its chat still to open on the question (`api.dialog.sweep_recorded`); each steward answer whose executor was cut off
   from DECISIONS.md and then its send's row (`executors.steward.settle_cut_off`); each declared poll's answer whose
   executor was cut off from its send's row alone (`executors.declared.settle_cut_off`); each answer to a Pi
   session's own question whose executor was cut off, from the audit's records of it
   (`executors.native.settle_cut_off`; C8.15); each message of John's still
   `sending` from its route's record (`_settle_messages`); and last each answer from a notification that was accepted
   and never handed to its executor, its row of `answers` still `accepted`, which no owner's record names, refused
   `Not sent`, its item back in its run where it is still `sending` (`api.ha.settle_unsent`; the coordinator's ruling
   on the notifier's Task 11b). A thing that cannot be settled is logged and keeps no other from its settle; one
   whose record says nothing yet is left to the engine, whose ticks read the same records.
3. Each item still `held` is settled (`Holds.settle_cut_off`): through the applied hold that holds it, whose applier
   wrote nothing, dropped as a restart, `Not sent: gateway restarted`, the item back; or `uncertain` alone when no hold
   held or applied names it; and each applied steward call that no send names is dropped so too.
4. Then the pending devices and rekeys past their 10 minutes go (`pairing.expire_pending`), the log is compacted and
   the store pruned, the audit chain is verified, outside any transaction, a break logged as `audit.broken` with its
   seq and refusing nothing, and the router copy's files and stores are checked against it.
5. Last, the notifier, in the four parts of its start (`_start_notifier`), each where it applies: `home_assistant`,
   where gateway.toml holds no key of Home Assistant's, what Home Assistant's notifier left open is ended
   (`notifier.settle_unconfigured`); `push_key`, where there is a VAPID key, the subscriptions made under another
   are removed (`push.adopt_key`, C7.10); `push_off`, where there is none, an open `push-down` is cleared, since
   nothing is down while nothing is sent; and `queues`, where there is a notifier, it takes up the queues that the
   stop left (`Notifier.at_start`, C7.9). Each part is tried whatever came of the others, and a failure of one is
   logged as `startup.notifier_failed` by its name, `part`; the start goes on.
Each settle of steps 2 and 3 is its owner's own, written as the owner writes its outcome, with the audit record of what
the stop cut off in the same transaction (§12.9): `router-call` and `discussion-call` with the reason `cut_off`, made
only for a call in flight at the stop, its `calling` record with no outcome after it (`audit.last_call`; an answer or
a message with no call in flight is settled exactly and takes no record), `conductor-send` and `steward-answer` with
the code `cut_off`, and `hold-drop` with the code `restart`, so that no trail of an answer, a message or a hold ends at
its `hold-apply`. It returns `{"holds_dropped", "sends_settled", "pending_expired"}`: the holds dropped,
the items and messages that it took out of `sending`, and the devices and rekeys that `expire_pending` dropped.

`serve` holds the state directory's lock while it serves, so that a second serve of it starts nothing (`serve_lock`),
and, once the catalog has listed hera's sessions and the conductors (`first_listing`), serves one app, so one set of
reads with one read budget for each device, on each of hera's two addresses that can be bound, trying one that cannot
again every LISTEN_RETRY_S, and failing at once, before the recovery, when neither can (`api.app.start_listeners`,
`api.app.check_bindable`), or in `loopback` mode on 127.0.0.1 alone, in plain HTTP, with no TLS identity made or read
(C0.1, CC-76), and runs the loops: the engine's tick every 5 s, which checks the copy's stores, matches the
conductor route's replies, settles the steward answers and John's discussion messages left `sending`, the one
scheduler of each (ruling F-10); the catalog's three cadences; the fleet collector's two reads of agent-mail; the
holds; the reader of the Pi and the Claude sessions' own files (`readers.pinative.PiNative.run`, C8.13, C8.14); the
notifier's step, where there is a notifier; the answer intake's look at what its tasks left (`api.ha.run`),
where gateway.toml holds Home Assistant's keys; the refresh results and the pending devices every minute;
compaction and pruning every hour; and the listeners' retry. It stops on SIGTERM, or SIGINT at a terminal: it stops
listening first, ending the event streams at once (`end_streams_at_shutdown`), and gives a request still at work
`api.app.SHUTDOWN_TIMEOUT_S` before it is cancelled; then it gives the loops WIND_DOWN_S to end, the holds' appliers at
work among them, the holds beginning no further hold, and with them the tasks that carry the answers and replies
accepted from a notification (`Context.ha_tasks`), and cuts off what is left, which the next start settles. All of
it fits the 60 s that the LaunchAgent gives a stop (`ExitTimeOut`) before launchd kills the gateway (the coordinator's
ruling on Task 38, in 40c; M40 of the whole-branch review)."""
import asyncio
import contextlib
import fcntl
import functools
import json
import os
import signal
import sqlite3
import ssl
from collections.abc import Callable, Coroutine, Iterator
from pathlib import Path

from aiohttp import web

from agent_inbox import copycaps
from agent_inbox.api import chats, dialog, ha, writes
from agent_inbox.api.app import Listeners, build_app, check_bindable, start_listeners
from agent_inbox.asksmodel import AsksReader
from agent_inbox.audit import verify_chain
from agent_inbox.builds import read_results
from agent_inbox.clock import Clock
from agent_inbox.config import Config, StatePaths, ensure_state_dir, load_tag_key, load_vapid_key, load_webhook
from agent_inbox.context import Context
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor, declared, discussion, native, router, steward
from agent_inbox.executors.discussion import delivery
from agent_inbox.fleet import FleetCollector
from agent_inbox.health import Health, Notices
from agent_inbox.holds import Holds
from agent_inbox.redelivery import Redelivery
from agent_inbox.launch import data_dir
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.logrule import log_event, setup_logging
from agent_inbox.notify import policy, push
from agent_inbox.notify.notifier import Notifier, settle_unconfigured
from agent_inbox.notify.webpush import Vapid
from agent_inbox.pairing import expire_pending, roster
from agent_inbox.readers import claudenative, codexnative
from agent_inbox.readers.codexnative import CodexRecords
from agent_inbox.readers.catalog import Catalog
from agent_inbox.readers.piheld import HeldRecords
from agent_inbox.readers.pinative import PiNative, remember_in, remembered, roots_of
from agent_inbox.readers.discussions import find_turn
from agent_inbox.readers.routerstore import read_row
from agent_inbox.readers.transcripts import Transcripts
from agent_inbox.receipts import writer_sql
from agent_inbox.routercopy import STORES, CopyGuard, current
from agent_inbox.sources import LiveSources
from agent_inbox.store import compact, get_item, open_store, prune, txn
from agent_inbox.tlsid import TlsPaths, ensure_tls, leaf_pin, server_context
from agent_inbox.vocab import RECEIPTS

# The modules whose import registers the held ops' appliers (`appliers.HOLD_APPLIERS`, Tasks 31 to 35, and the dialog
# plan's Reply in `dialog`): imported here, so that the startup's drop tells each op's `on_drop` of its holds, and no
# due hold is dropped as having no applier, whether or not the app is built first (the coordinator's rulings on Tasks
# 30c, 31 and 33).
APPLIER_MODULES = (writes, chats, dialog)

RESULTS_S = 60.0  # the refresh results are read, and the pending devices dropped, this often
MAINTENANCE_S = 3600.0  # the log is compacted and the store pruned this often
LISTEN_RETRY_S = 30.0  # a listener whose address could not be bound is tried again this often (M25 and M69)
STREAMS_END_S = 2.0  # at shutdown, an event stream that the bus does not end within this is cancelled
# At a stop, the loops are given this long to end before what is left is cut off, within ExitTimeOut's 60 s beside the
# listeners' 12 s (M40 of the whole-branch review): a discussion submit, whose R2 is given 25 s, ends within it, and so
# does a call of R1 or of agent-deck that finishes within it, though each is given 90 s; one still at work then is cut
# off, and the next start settles it.
WIND_DOWN_S = 35.0
STOP_SIGNALS = (signal.SIGTERM, signal.SIGINT)  # launchd's stop, and Ctrl-C at a terminal
SERVE_LOCK = "serve.lock"  # in the state directory: held by the one `serve` of that directory while it serves
_RESTARTED = RECEIPTS[("dropped", "restart")]  # "Not sent: gateway restarted", C11.2's line for the code `restart`


class AlreadyServing(RuntimeError):
    """Another `agent-inbox serve` holds the state directory's lock (`serve_lock`): this one serves nothing."""


@contextlib.contextmanager
def serve_lock(cfg: StatePaths) -> Iterator[None]:
    """Hold an exclusive lock on the state directory's `serve.lock` (`fcntl.flock`), made mode 0600 when it is
    missing, for as long as the block runs, so that one `serve` alone recovers a stop and serves from one state
    directory (the coordinator's ruling on Task 38, in 40c); the development gateway, whose state directory is its own,
    has its own lock. The lock is the open file's, so it goes with the process however it ends. A lock that another
    process holds is AlreadyServing, its text naming the file; one that cannot be taken otherwise is that OSError."""
    path = cfg.state_dir / SERVE_LOCK
    fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise AlreadyServing(f"another agent-inbox serve holds {path}") from None
        yield
    finally:
        os.close(fd)


def serving(paths: StatePaths) -> bool:
    """Whether a gateway serves the state directory of `paths`: whether another process holds its `serve.lock`
    (`serve_lock`), which a shared lock taken without waiting on it tells, released at once. No lock file is no
    gateway; one is never made here. A lock file that cannot be opened otherwise is that OSError. While the shared lock
    is held, a `serve` starting that instant finds the directory taken and exits, and launchd starts it again a
    ThrottleInterval later."""
    try:
        fd = os.open(paths.state_dir / SERVE_LOCK, os.O_RDONLY)
    except FileNotFoundError:
        return False
    try:
        fcntl.flock(fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
    except BlockingIOError:
        return True
    finally:
        os.close(fd)
    return False


def tls_identity(cfg: Config, now: float) -> TlsPaths:
    """The gateway's TLS identity in its state directory, made where it is missing, its leaf issued again when hera's
    addresses in gateway.toml have changed (`tlsid.ensure_tls`, CC-2): its pin is the context's, and its leaf the one
    that the listeners present."""
    return ensure_tls(cfg.tls_dir, (cfg.lan, cfg.wg), now)


def pin_of(cfg: Config, now: float) -> str | None:
    """The pin of the gateway's TLS identity (CC-2), the identity made where it is missing (`tls_identity`), in
    `addresses` mode; None in `loopback` mode (C0.1, CC-76), where the gateway has no TLS identity, and nothing is made
    or read."""
    return None if cfg.listen == "loopback" else leaf_pin(tls_identity(cfg, now))


def build_context(cfg: Config, clock: Clock | None = None, *, tls: TlsPaths | None = None) -> Context:
    """The gateway's one context over `cfg` (design §12.2): the state directory made mode 0700; the store; the tag key,
    read once, from the login keychain in production (`config.load_tag_key`); the TLS identity and the pin of its leaf
    (`tls_identity`); the switches and the address limiter; the router copy's guard; the catalog; the router's row and
    the discussion store's turn read from the live director directory (`launch.data_dir`); the transcripts, read
    through the approved copy (`_approved_copy_dir`); the engine's sources, which the context takes as its own too
    (CC-22: the fleet reads the stewards' files through them); the fleet collector, which the engine feeds (C3.7);
    the engine; the holds, the engine's listener; the health, with its notices (`Context.attach_health`); and the
    notifier, where gateway.toml holds a carrier's configuration, Home Assistant's (C7.6) or web push's (C7.10): the
    webhook's address and the VAPID key are each read once (`config.load_webhook`, `config.load_vapid_key`), beside
    the tag key and before the store is opened, so that an address that is refused, or a key that cannot be read,
    stops the start with no connection open. The context's `vapid` is the key with `push_contact`
    (`webpush.Vapid`), None without one; and there is a notifier where there is a webhook or a key, its push sender
    made where there is a key (`push.PushSender`), so that web push alone is a whole configuration (C7.10). With
    neither there is no notifier, and the store forgets that
    one was ever on, so that a later start with the keys turns it on afresh (C7.8); what else a notifier left in the
    store is the startup's to end (`_start_notifier`). Nothing is run: the context's
    subprocesses begin with the loops (`serve`). `clock` is the wall clock unless given. `tls` is the TLS identity of a
    caller that has made the state directory and the identity itself, as `serve` does, once each a start (the
    coordinator's ruling on Task 38, in 40c): neither is made again here.

    In `loopback` mode (C0.1, CC-76) there is no TLS identity: the state directory is made where `tls` is None, no
    identity is made or read whatever `tls` is, and the context's pin is None."""
    clock = clock or Clock()
    loopback = cfg.listen == "loopback"
    if tls is None:
        ensure_state_dir(cfg)
        if not loopback:
            tls = tls_identity(cfg, clock.now())
    tag_key = load_tag_key(cfg)
    hook = load_webhook(cfg)
    vapid_key = load_vapid_key(cfg)
    pin = None if loopback else leaf_pin(tls)
    db = open_store(cfg.store_path, cfg.env)
    switches = Switches(db, cfg)
    ctx = Context(cfg=cfg, db=db, clock=clock, tag_key=tag_key, pin=pin, switches=switches,
                  addresses=AddressLimiter.of(cfg))
    ctx.copy = CopyGuard(db, cfg, switches)
    ctx.catalog = Catalog(cfg, clock)
    director = data_dir(cfg)
    ctx.read_row = functools.partial(read_row, director / STORES["router"])
    ctx.find_turn = functools.partial(find_turn, director / STORES["discussion"])
    ctx.sources = LiveSources(cfg, ctx.catalog, Transcripts(cfg, functools.partial(_approved_copy_dir, ctx)))
    ctx.fleet = FleetCollector(ctx)
    ctx.engine = Engine(ctx, ctx.sources)
    if cfg.env == "prod" and cfg.asks_model == "jev":  # never in development, whatever its file says (C1.8, rule 11)
        ctx.asks = AsksReader(ctx)
    # Each Pi session's own record of its open question (C8.13), and each Claude session's (C8.14): a remote is read
    # only by production's gateway, the development fleet's remote being no host that ssh reaches. A Pi session of
    # this host whose own process holds its record open outside Pi's directory is read there (CC-134). And each
    # Codex session's of this host (C8.27), from the rollout that its own process holds open.
    ctx.pinative = PiNative(ctx, roots=roots_of(cfg), claude_roots=claudenative.roots_of(cfg),
                            remote=cfg.env == "prod", worked=remembered(db), remember=remember_in(db),
                            held=HeldRecords(), codex=CodexRecords(codexnative.roots_of(cfg)))
    ctx.holds = Holds(ctx)
    ctx.holds.attach(ctx.engine)
    ctx.attach_health(Health(ctx))
    ctx.vapid = None if vapid_key is None else Vapid(vapid_key, cfg.push_contact)
    if hook is None and ctx.vapid is None:
        policy.turn_off(db)
    else:
        ctx.notifier = Notifier(ctx, hook, push=None if ctx.vapid is None else push.PushSender(ctx, ctx.vapid))
    return ctx


def _approved_copy_dir(ctx: Context) -> Path | None:
    """The approved copy's directory, which the transcript reads run from (C8.7), as the approval stands when a read is
    made; None before the first approval, so that each read is held at once, with no launcher spawned
    (`readers.transcripts.Transcripts`; the coordinator's ruling on Task 38, in 40c)."""
    info = current(ctx.db, ctx.cfg)
    return None if info is None else info.dir


# The startup (§4.7, UX-16).

async def startup(ctx: Context) -> dict:
    """What a stop left in flight, settled from each owner's record and never by a new call, then the store's
    upkeep and its checks, and last the notifier's queue, in the module docstring's order; `{"holds_dropped",
    "sends_settled", "pending_expired"}`.
    Everything is read and written at the clock's time when the start began, but the discussion executor's settle of a
    message, which reads the discussion store off the event loop and stamps what it writes at the clock's time taken
    before it reads it (`executors.discussion.settle_cut_off`). A failure of the upkeep, the checks or the notifier's
    start is logged, and the start goes on: the paths the copy's checks hold stay paused as the store keeps them."""
    now = ctx.clock.now()
    holds_dropped = ctx.holds.drop_pending_at_start(now)
    _log_unreadable(ctx)
    in_hold = _settle_in_hold(ctx, now)
    in_flight = _in_flight(ctx)
    cut_off = conductor.settle_cut_off(ctx, now)
    await _settle_cards(ctx, now)
    await _settle_steward_answers(ctx, now)
    _settle_declared_answers(ctx, now)
    _settle_native_answers(ctx, now)
    await _settle_messages(ctx, now)
    _settle_unsent(ctx, now)
    sends_settled = len(in_flight - _in_flight(ctx))
    held = _settle_held(ctx, now)
    pending_expired = _upkeep(ctx, now)
    _verify_audit(ctx)
    await _check_copy(ctx, now)
    _start_notifier(ctx, now)
    log_event("server.recovered", holds_dropped=holds_dropped, in_hold_not_sent=in_hold, sends_settled=sends_settled,
              sends_cut_off=cut_off, held_settled=held, pending_expired=pending_expired)
    return {"holds_dropped": holds_dropped, "sends_settled": sends_settled, "pending_expired": pending_expired}


def _settle_in_hold(ctx: Context, now: float) -> int:
    """Each message of John's still `in_hold` once every pending hold is dropped (`Holds.drop_pending_at_start`), its
    hold therefore not `held`: applied, its applier cut off before it moved the message `sending`, which it does before
    its first await, so that nothing was sent; dropped, its `on_drop` having failed; or gone. Each is refused `Not
    sent: gateway restarted`, its text back in the composer, with C11.2's code `restart`, as a restart's drop of its
    hold gives it (UX-16; the coordinator's rulings on Task 38 and on Task 40c), by the chat module's own settle of a
    message, which that drop makes (`api.chats.settle`): on the message, announced withheld for a Positron chat or one
    no longer stored, and on its row of `answers`, the chat's `parked` as the turn's end leaves it
    (`discussion.repark`); and an applied hold is dropped with it, after `applied`
    (`Holds.drop_cut_off`), so that the hold's trail ends at its `hold-drop`. Each in a transaction of its own: one that
    cannot be settled, its row's data read whole among it, is logged as `startup.settle_failed` and keeps no other from
    its settle, and a row whose data is not JSON is passed over (`_json_at`), as `_log_unreadable` logs it. How many
    were."""
    rows = ctx.db.execute("SELECT chat_id, message_id, source_key, data FROM messages "
                          f"WHERE {_json_at('data', '$.delivery.state')} = 'in_hold' ORDER BY seq").fetchall()
    settled = 0
    for row in rows:
        try:
            message = json.loads(row["data"])
            hold_id = message["delivery"]["hold_id"]
            with txn(ctx.db):
                hold = None if hold_id is None else ctx.db.execute("SELECT state FROM holds WHERE hold_id = ?",
                                                                   (hold_id,)).fetchone()
                if hold is not None and hold["state"] == "held":  # the loop's to apply: none is, after the drop
                    continue
                chats.settle(ctx, row["source_key"], message, get_item(ctx.db, row["chat_id"]),
                             delivery("refused", _RESTARTED), "restart", now)
                if hold is not None and hold["state"] == "applied":
                    ctx.holds.drop_cut_off(hold_id, now)
            settled += 1
        except Exception as error:
            log_event("startup.settle_failed", chat=row["chat_id"], message=row["message_id"],
                      error=type(error).__name__.lower())
    if settled:
        ctx.bus.notify()
    return settled


def _json_at(column: str, path: str) -> str:
    """SQL for the value at `path` in the JSON of `column`, as the startup's queries read a message: NULL for a row
    whose data is not JSON, on which json_extract would raise for the whole statement, in a CASE, since SQLite may
    evaluate an AND's terms in any order (M27 of the whole-branch review)."""
    return f"CASE WHEN json_valid({column}) THEN json_extract({column}, '{path}') END"


def _log_unreadable(ctx: Context) -> None:
    """Each row of `messages` whose data is not JSON, logged once at the start as `startup.row_unreadable`, by its chat
    and its id: the startup's settles pass over it (`_json_at`), and nothing else of the start depends on it. A
    read that fails is logged as `startup.settle_failed`, and the start goes on."""
    try:
        rows = ctx.db.execute("SELECT chat_id, message_id FROM messages WHERE NOT json_valid(data) ORDER BY seq")
        for row in rows.fetchall():
            log_event("startup.row_unreadable", table="messages", chat=row["chat_id"], message=row["message_id"])
    except Exception as error:
        log_event("startup.settle_failed", work="unreadable", error=type(error).__name__.lower())


def _in_flight(ctx: Context) -> set[str]:
    """What is in flight: each item `sending`, by its id, and each message `sending`, by its source key, a row whose
    data is not JSON passed over."""
    items = ctx.db.execute("SELECT id FROM items WHERE state = 'sending'")
    messages = ctx.db.execute(
        f"SELECT source_key FROM messages WHERE {_json_at('data', '$.delivery.state')} = 'sending'")
    return {row[0] for row in items} | {row[0] for row in messages}


def _sending(ctx: Context, prefix: str) -> list[dict]:
    """The items `sending` whose ids begin with `prefix`, in the order of their last change."""
    return [json.loads(row["data"]) for row in ctx.db.execute(
        "SELECT data FROM items WHERE state = 'sending' AND id LIKE ? ORDER BY seq", (prefix + "%",))]


async def _settle_cards(ctx: Context, now: float) -> None:
    """Each card left `sending`, settled from its router row by the router executor's settle of a call cut off
    (`executors.router.settle_cut_off`), which reads the row off the event loop and writes the answer's receipt, the
    item's state and the call's record in one transaction. One that cannot be settled is logged, and keeps no other
    from its settle. Then the sweep of the held Chats (`dialog.sweep_recorded`, C3.3): each that a settle here has
    just closed `answered` from its row, and each that an earlier run closed so and stopped or failed before the
    chat's write, opens its session's chat on the question, with the baseline that its applier kept with the write,
    if it took one, and for a No, then chat the row's word on whether R8 typed John's text, else unknown, which
    holds John's message uncertain (the coordinator's ruling on Task 8)."""
    for item in _sending(ctx, "qna:"):
        try:
            await router.settle_cut_off(ctx, item, now)
        except Exception as error:
            log_event("startup.settle_failed", item=item["id"], error=type(error).__name__.lower())
    try:
        await dialog.sweep_recorded(ctx, now)
    except Exception as error:
        log_event("startup.settle_failed", work="held_chats", error=type(error).__name__.lower())


async def _settle_steward_answers(ctx: Context, now: float) -> None:
    """Each steward answer still `sending` whose executor the stop cut off, settled by its steward's DECISIONS.md and
    then by its send's row, which the conductor route's settle has settled first (`executors.steward.settle_cut_off`;
    the coordinator's ruling on Task 35, in 35c), and the `not-applied` notice that a default stamped after the send
    raises, once that write has landed. The stewards' files are read once, by the engine's reader; a read that fails
    settles each answer by its send's row alone. An answer that was sent, its receipt `sent`, waits on the steward's
    next turn, which the engine's settle reads at each tick (`executors.steward.settle`)."""
    items = _sending(ctx, "stq:")
    if not items:
        return
    try:
        stewards = {} if ctx.sources is None else await ctx.sources.stewards()
    except Exception as error:
        log_event("steward.read_failed", error=type(error).__name__.lower())
        stewards = {}
    for item in items:
        try:
            settled = steward.settle_cut_off(ctx, item, stewards.get(item["native"]["steward"]), now)
        except Exception as error:
            log_event("startup.settle_failed", item=item["id"], error=type(error).__name__.lower())
            continue
        notice = None if settled is None else settled[1]
        if notice is not None:
            try:
                ctx.raise_notice(notice[0], **notice[1])
            except Exception as error:
                log_event("steward.notice_failed", check=notice[0], error=type(error).__name__.lower())


def _settle_declared_answers(ctx: Context, now: float) -> None:
    """Each declared poll's answer still `sending` whose executor the stop cut off, settled from its send's row,
    which the conductor route's settle has settled first (`executors.declared.settle_cut_off`; C8.12; the
    coordinator's ruling on Task 10's parked finding): `Not sent`, its item back `open` in its run, where nothing
    was typed, and `Uncertain: check the session` where that cannot be known; never sent again. An answer from a
    notification that was never handed to its executor, its row still `accepted`, is left for the intake's settle
    (`_settle_unsent`). One that cannot be settled is logged, and keeps no other from its settle."""
    for item in _sending(ctx, "ask:"):
        try:
            declared.settle_cut_off(ctx, item, now)
        except Exception as error:
            log_event("startup.settle_failed", item=item["id"], error=type(error).__name__.lower())


def _settle_native_answers(ctx: Context, now: float) -> None:
    """Each answer to a Pi session's own question still `sending` whose executor the stop cut off, settled from the
    audit's records of it (`executors.native.settle_cut_off`; C8.15): `Not sent`, its item back `open` in its run,
    where no key was sent, and `Uncertain: check the session` where one may have been; never sent again. One that
    cannot be settled is logged, and keeps no other from its settle."""
    for item in _sending(ctx, "page:"):
        try:
            native.settle_cut_off(ctx, item, now)
        except Exception as error:
            log_event("startup.settle_failed", item=item["id"], error=type(error).__name__.lower())


async def _settle_messages(ctx: Context, now: float) -> None:
    """Each message of John's still `sending`, settled by the route that its row of `answers` names, from that route's
    record: a discussion's from its turn's row in the discussion store (`executors.discussion.settle_cut_off`, C8.4),
    and a conductor's that no send of the conductor route names, which agent-deck was therefore never called for, as
    the route settles a send cut off before its baseline (`executors.conductor.settle_cut_off_message`), and so is a No,
    then chat's, whose row of `answers` is the held Chat's (op `chat`) and names no route, since its text goes only by
    the direct route (C3.3); the conductor
    route's settle gave each message that a send carried its delivery already. A discussion's message whose call began
    less than R2's bound ago, whose turn the stopped gateway's R2 may insert yet, stays `sending` until the engine's
    tick settles it once the bound has passed (`executors.discussion.settle_left`). One that cannot be settled, its
    row's data and its route read among it, is logged, and keeps no other from its settle."""
    for row in _sending_messages(ctx):
        chat_id = row["chat_id"]
        try:
            message = json.loads(row["data"])
            route = None if row["payload"] is None else json.loads(row["payload"]).get("route")
            if row["op"] == "chat":
                conductor.settle_cut_off_message(ctx, chat_id, message, now)
            elif route == "discussion":
                await discussion.settle_cut_off(ctx, chat_id, message)
            elif route == "conductor":
                conductor.settle_cut_off_message(ctx, chat_id, message, now)
            else:
                log_event("startup.message_unrouted", chat=chat_id, message=row["message_id"])
        except Exception as error:
            log_event("startup.settle_failed", chat=chat_id, message=row["message_id"],
                      error=type(error).__name__.lower())


def _settle_unsent(ctx: Context, now: float) -> None:
    """Each answer from a notification that the stop left accepted and never handed to its executor, its row of
    `answers` still `accepted`: its task was cut off before its first write, so nothing was typed, and no owner's
    record names it. Each is refused `Not sent`, its item, where that is still `sending` with it, back in its run,
    where it takes an answer again (`api.ha.settle_unsent`; the coordinator's ruling on the notifier's Task 11b),
    after the owners' own settles, so that a card whose router row has gone on without the answer has followed that
    row first (`_settle_cards`). The notifier's first step then says the line under the tag. A settle that fails
    whole is logged, and the start goes on."""
    try:
        ha.settle_unsent(ctx, now)
    except Exception as error:
        log_event("startup.settle_failed", work="ha_answers", error=type(error).__name__.lower())


def _sending_messages(ctx: Context) -> list[sqlite3.Row]:
    """The row of each message of John's still `sending`, in the order of their last change: its chat, its id, its
    data, and the op and the payload of its row of `answers`, a message's or a Send again's, which names its route (a
    Send again's the route that held its original, C3.4), or the held Chat's whose No, then chat wrote it, which
    names none, each None when it has none; a row whose data is not JSON passed over (`_json_at`). The row of `answers` is the one that the
    store keeps under the message's writer, the pseudo device for a reply from a notification, which serves no device
    (`receipts.writer_sql`, C7.7)."""
    return ctx.db.execute(
        "SELECT m.chat_id, m.message_id, m.data, a.op, a.payload FROM messages AS m LEFT JOIN answers AS a "
        f"ON a.device_id = CASE WHEN json_valid(m.data) THEN {writer_sql('m.data')} END "
        "AND a.answer_id = m.message_id "
        "AND a.op IN ('message', 'resend', 'chat') "
        f"WHERE {_json_at('m.data', '$.delivery.state')} = 'sending' ORDER BY m.seq").fetchall()


def _settle_held(ctx: Context, now: float) -> int:
    """Each item still `held`, settled (`Holds.settle_cut_off`): through the applied hold that holds it, whose applier
    the stop cut off before it wrote anything, that hold dropped after `applied` as a restart, `Not sent: gateway
    restarted`, its record `hold-drop` with the code `restart`, the item back (M41 of the whole-branch review); and
    `uncertain` alone, logged as `holds.unheld`, when no hold held or applied names it (the coordinator's ruling on Task
    38, in 40c); and how many. A settle that fails whole is logged, and the start goes on."""
    try:
        return ctx.holds.settle_cut_off(now)
    except Exception as error:
        log_event("startup.settle_failed", work="held", error=type(error).__name__.lower())
        return 0


def _upkeep(ctx: Context, now: float) -> int:
    """The pending devices and rekeys dropped 10 minutes after their POST (C6.3), the log compacted (C2.5) and the
    store pruned (§12.9), each guarded so that one that fails is logged and keeps no other from its turn; how many
    pending devices and rekeys went, 0 when that failed."""
    expired = 0
    for name, work in (("expire_pending", expire_pending), ("compact", compact), ("prune", prune)):
        try:
            done = work(ctx.db, now)
        except Exception as error:
            log_event("server.work_failed", work=name, error=type(error).__name__.lower())
            continue
        if name == "expire_pending":
            expired = done
    return expired


def _verify_audit(ctx: Context) -> None:
    """The audit chain verified from its base to its head (`audit.verify_chain`), which opens its own transaction, so
    that it runs outside any: a break is logged as `audit.broken` with the seq of the first record that does not hold,
    and a verify that fails as `audit.verify_failed`, and the gateway serves all the same, the audit refusing nothing
    (the review of Task 6). `agent-inbox audit verify` says the same at a terminal."""
    try:
        ok, broken, _ = verify_chain(ctx.db)
    except Exception as error:
        log_event("audit.verify_failed", error=type(error).__name__.lower())
        return
    if not ok:
        log_event("audit.broken", seq=broken)


def _start_notifier(ctx: Context, now: float) -> None:
    """The notifier's start, in its parts, each where it applies and each tried whatever came of the others.

    `home_assistant`: where gateway.toml holds no key of Home Assistant's, whether or not there is a notifier, no
    step will ever post to Home Assistant, so what its notifier left open is ended here, once: Home Assistant's
    outage forgotten and `ha-down` cleared, an open `ha-refused` and `ha-limit` settled, the queue dropped
    (`notifier.settle_unconfigured`; rulings-2c.md, 13).

    `push_key`: where there is a VAPID key, it is kept as the key that the subscriptions stand under, and those made
    under another are removed (`push.adopt_key`; C7.10), before anything is sent to one.

    `push_off`: where there is none, web push is not configured and there is no push sender, whose upkeep alone
    brings `push-down` up to its condition: an open `push-down` is cleared here, `Running again`, as Home
    Assistant's notice is where its keys are gone, since nothing is down while nothing is sent (S1 of the
    whole-branch review; C7.10). Nothing is written while none is open, and the subscriptions stay as they are, each
    with its own outage, for a start that finds `push_contact` again.

    `queues`: where there is a notifier, it takes up the queues that the stop left (`Notifier.at_start`, C7.9): each
    row falls due, and Home Assistant's rows other than clears raise `ha-unsent`, where the notifier is on as the
    last run left it.

    The parts are independent, one carrier's failure at the start being none of the other's (M6 and M13 of the
    whole-branch review): each has a try of its own, a failure is logged as `startup.notifier_failed` with the
    part's name, the parts after it are tried all the same, and the gateway serves: the notifier's steps go on from
    the queues as they stand, and the next start tries again."""
    parts: list[tuple[str, Callable[[], object]]] = []
    if ctx.cfg.ha is None:
        parts.append(("home_assistant", lambda: settle_unconfigured(ctx, now)))
    if ctx.vapid is not None:
        parts.append(("push_key", lambda: push.adopt_key(ctx.db, ctx.vapid.public_b64, now)))
    else:
        parts.append(("push_off", lambda: Notices(ctx).clear("push-down", now)))
    if ctx.notifier is not None:
        parts.append(("queues", lambda: ctx.notifier.at_start(now)))
    for part, start in parts:
        try:
            start()
        except Exception as error:
            log_event("startup.notifier_failed", part=part, error=type(error).__name__.lower())


async def _check_copy(ctx: Context, now: float) -> None:
    """The router copy's files checked against their hashes and the live stores against its schema
    (`CopyGuard.check_files`, `CopyGuard.check_stores`), each settling the write paths, then its capabilities read
    again (C8.9, `copycaps.refresh`); a check that fails is logged as `startup.copy_check_failed` with what it checked,
    and the paths and the capabilities stay as the store holds them. A read of the capabilities that fails is no such
    failure: it records none, so that the gateway fails closed, marked unread, and the engine reads them again."""
    if ctx.copy is None:
        return
    try:
        ctx.copy.check_files(now)
    except Exception as error:
        log_event("startup.copy_check_failed", check="files", error=type(error).__name__.lower())
    try:
        await ctx.copy.check_stores(now)
    except Exception as error:
        log_event("startup.copy_check_failed", check="stores", error=type(error).__name__.lower())
    try:
        await copycaps.refresh(ctx)
    except Exception as error:
        log_event("startup.copy_check_failed", check="capabilities", error=type(error).__name__.lower())


# Serving (§12.1, §12.2).

async def serve(cfg: Config) -> None:
    """The gateway, as `agent-inbox serve` and its LaunchAgent run it: the state directory, made once; its lock, held
    while it serves (`serve_lock`), before anything of a stop is recovered or the store opened, so that a second serve
    of the same directory is AlreadyServing and touches nothing, not even the log of the one that serves; the store's
    environment, checked at once, so that a store of the other environment's is refused, WrongEnvironment, before the
    TLS identity or the tag key is made or read (the residual round's ruling on M29's README sentence); its log
    (`logrule.setup_logging`); the TLS identity, made once, in `addresses` mode alone; the context (`build_context`);
    and then `serve_context` with the identity's leaf, or in `loopback` mode with none, its listener plain HTTP (C0.1,
    CC-76), until SIGTERM. Once it returns, what is still at work in the event loop, an applier the
    wind-down cut off among it, is cancelled and waited for, so that nothing touches the store once it is closed."""
    ensure_state_dir(cfg)
    with serve_lock(cfg):
        open_store(cfg.store_path, cfg.env).close()  # the store's environment, `store.WrongEnvironment` when not ours
        setup_logging(cfg.log_path)
        clock = Clock()
        tls = None if cfg.listen == "loopback" else tls_identity(cfg, clock.now())
        ctx = build_context(cfg, clock, tls=tls)
        try:
            await serve_context(ctx, None if tls is None else server_context(tls))
        finally:
            rest = asyncio.all_tasks() - {asyncio.current_task()}
            for task in rest:
                task.cancel()
            await asyncio.gather(*rest, return_exceptions=True)
            ctx.db.close()


async def serve_context(ctx: Context, ssl_ctx: ssl.SSLContext | None) -> None:
    """Serve `ctx`, made by `build_context`, until SIGTERM or SIGINT: the app built first, so that every held op has its
    applier (`api.app.build_app`), with its streams' end at shutdown (`end_streams_at_shutdown`); a check that one of
    hera's addresses at least can be bound, before anything is recovered, so that a start that could serve nothing
    fails at once, an OSError, and launchd starts it again at no cost (`api.app.check_bindable`; M25 of the
    whole-branch review); the start's recovery (`startup`); the catalog's first listing of hera's sessions and the
    conductors (`first_listing`); then the app on each of hera's two addresses that can be bound, one app for both
    (`api.app.start_listeners`), presenting `ssl_ctx`, or in `loopback` mode on 127.0.0.1 alone, in plain HTTP,
    `ssl_ctx` None (C0.1, CC-76), logged as `server.started` with the recovery's counts; and the
    loops (see the module's docstring), among them the retry, every LISTEN_RETRY_S, of a listener whose address could
    not be bound (`_rebind`; the coordinator's ruling on M25 and M69). A stop is heard from before the startup, and a
    stop heard during it or during the first listing serves nothing. At a stop the listeners close
    first, so that no request is taken while the loops wind down, and no further answer from a notification is
    accepted, so that the tasks that carry those accepted are all there to be waited for (`_wind_down`). A loop that
    ends before the stop, which none does unless it fails, ends the serving too, logged as `server.loop_failed`, and
    is raised as a RuntimeError, so that launchd starts the gateway again."""
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for signum in STOP_SIGNALS:
        loop.add_signal_handler(signum, stop.set)
    try:
        app = build_app(ctx)
        end_streams_at_shutdown(app, ctx)
        check_bindable(ctx.cfg)
        report = await startup(ctx)
        if stop.is_set():
            return
        await first_listing(ctx)
        if stop.is_set():
            return
        listeners = await start_listeners(app, ctx.cfg, ssl_ctx)
        log_event("server.started", **report)
        loops = {name: asyncio.create_task(work) for name, work in _loops(ctx, stop, listeners).items()}
        try:
            await _until_stop(stop, loops)
        finally:
            try:
                await listeners.cleanup()
            finally:  # a cleanup that fails, an `on_shutdown` hook's among them, still winds the loops down
                stop.set()
                await _wind_down(loops, dict(ctx.ha_tasks))
        log_event("server.stopped")
    finally:
        for signum in STOP_SIGNALS:
            loop.remove_signal_handler(signum)


async def first_listing(ctx: Context) -> None:
    """hera's sessions and the conductors read once, together, after the start's recovery and before the loops begin,
    each within the catalog's own bound, `readers.catalog.LIST_TIMEOUT_S`, so that the engine's first tick finds the
    sessions it shapes, and marks no item Positron's for want of its session, nor shapes one for want of its
    conductor's (M24 and M71 of the whole-branch review): the restart's open items are shaped again as they were. A
    listing that fails leaves the catalog as it was, logged as `catalog.refresh_failed`, and the catalog's loop reads
    again at its cadence. Each remote's listing is the loop's alone, since a remote that is down holds its call to
    `readers.catalog.REMOTE_TIMEOUT_S`."""
    if ctx.catalog is None:
        return
    done = await asyncio.gather(ctx.catalog.refresh_local(), ctx.catalog.refresh_conductors(), return_exceptions=True)
    for source, result in zip(("local", "conductors"), done):
        if isinstance(result, Exception):
            log_event("catalog.refresh_failed", source=source, error=type(result).__name__.lower())


def _loops(ctx: Context, stop: asyncio.Event, listeners: Listeners) -> dict[str, Coroutine]:
    """The loops, by name, each running until `stop` is set: the engine's tick every 5 s, which settles the discussion
    messages that a start left `sending` once R2's bound has passed (`executors.discussion.settle_left`); the
    catalog's three cadences, hera's sessions every 10 s, each remote's every 60 s and the conductors every 30 s
    (§10.7); the fleet collector's, agent-mail's `channels` every 60 s and its `doctor` every 300 s, the said reads
    still running closed at its end (C3.7; `fleet.FleetCollector.run`); the holds, each applied at its due time; the
    reader of the Pi and the Claude sessions' own files, hera's every 10 s and each remote's every 30 s, where the
    context has one (`readers.pinative.PiNative.run`, C8.13, C8.14); the
    notifier's step, where the context has a notifier (`Notifier.run`); the answer intake's look at what its tasks
    left, every `api.ha.LOOK_S` (`api.ha.run`), only where gateway.toml holds Home Assistant's keys, a notifier of
    web push alone having no intake; every minute the refresh script's results
    (C9.3) and the pending devices and rekeys past their 10 minutes (C6.3); every hour the log's compaction (C2.5) and
    the store's pruning (§12.9); and every LISTEN_RETRY_S each of `listeners` whose address could not be bound, tried
    again (`_rebind`)."""
    def results(now: float) -> None:
        read_results(ctx.db, ctx.cfg, ctx.health_checks.notices, now)

    def expire(now: float) -> None:
        expire_pending(ctx.db, now)

    def compacted(now: float) -> None:
        compact(ctx.db, now)

    def pruned(now: float) -> None:
        prune(ctx.db, now)

    loops = {"engine": ctx.engine.run(stop), "catalog": ctx.catalog.run(stop), "fleet": ctx.fleet.run(stop),
            "holds": ctx.holds.run(stop),
            # the tries of the answers of John's that were not delivered, each when it is due (C8.21)
            "redelivery": Redelivery(ctx).run(stop),
             "minute": _every(stop, RESULTS_S, ctx.clock, {"read_results": results, "expire_pending": expire}),
             "hour": _every(stop, MAINTENANCE_S, ctx.clock, {"compact": compacted, "prune": pruned}),
             "listeners": _rebind(stop, listeners)}
    if ctx.pinative is not None:
        loops["pinative"] = ctx.pinative.run(stop)
    if ctx.notifier is not None:
        loops["notifier"] = ctx.notifier.run(stop)
    if ctx.cfg.ha is not None:
        loops["ha"] = ha.run(ctx, stop)
    return loops


async def _rebind(stop: asyncio.Event, listeners: Listeners) -> None:
    """Every LISTEN_RETRY_S until `stop` is set, each listener whose address could not be bound, WireGuard's while its
    tunnel is down, tried again, each try logged (`api.app.Listeners.retry`), until it binds. A try that fails other
    than by its bind is logged as `server.work_failed`, and the next period tries again."""
    while True:
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), LISTEN_RETRY_S)
        if stop.is_set():
            return
        if listeners.missing:
            try:
                await listeners.retry()
            except Exception as error:
                log_event("server.work_failed", work="listeners", error=type(error).__name__.lower())


async def _every(stop: asyncio.Event, period: float, clock: Clock, works: dict[str, Callable[[float], None]]) -> None:
    """Each of `works`, by its name, every `period` seconds until `stop` is set, the first a period after the serving
    began, at the clock's time. A work that fails is logged as `server.work_failed` with its name, and the next round
    tries it again."""
    while True:
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), period)
        if stop.is_set():
            return
        now = clock.now()
        for name, work in works.items():
            try:
                work(now)
            except Exception as error:
                log_event("server.work_failed", work=name, error=type(error).__name__.lower())


async def _until_stop(stop: asyncio.Event, loops: dict[str, asyncio.Task]) -> None:
    """Wait until `stop` is set, or until a loop ends before it, which is logged as `server.loop_failed`, its error's
    class with it, and raised as a RuntimeError."""
    waiting = asyncio.ensure_future(stop.wait())
    try:
        done, _ = await asyncio.wait([waiting, *loops.values()], return_when=asyncio.FIRST_COMPLETED)
    finally:
        waiting.cancel()
        await asyncio.gather(waiting, return_exceptions=True)
    ended = [name for name, task in loops.items() if task in done]
    if ended and not stop.is_set():
        task = loops[ended[0]]
        error = None if task.cancelled() else task.exception()
        log_event("server.loop_failed", loop=ended[0], error=None if error is None else type(error).__name__.lower())
        raise RuntimeError(f"the gateway's {ended[0]} loop ended before the stop")


async def _wind_down(loops: dict[str, asyncio.Task], carried: dict[str, asyncio.Task] | None = None) -> None:
    """Once `stop` is set: the loops given WIND_DOWN_S to end, the holds' appliers at work among what they wait for,
    and each loop still at work then cancelled and waited for, logged as `server.cut_off` with its name. An applier
    that is cut off so leaves its write in flight, which the next start settles from its owner's record.

    `carried` is the tasks that carry the answers and the replies accepted from a notification, by their ids
    (`Context.ha_tasks`), as they stand once the listeners have closed: they are given the same WIND_DOWN_S, beside
    the loops, so that a call of R1 or of agent-deck at work for one ends as an applier's does, and one still at
    work then is cancelled and waited for, logged as `server.cut_off` with its answer's id. What it left, the next
    start settles (M7 of the whole-branch review)."""
    carried = carried or {}
    _, late = await asyncio.wait([*loops.values(), *carried.values()], timeout=WIND_DOWN_S)
    for name, task in loops.items():
        if task in late:
            log_event("server.cut_off", loop=name)
            task.cancel()
    for answer_id, task in carried.items():
        if task in late:
            log_event("server.cut_off", answer=answer_id)
            task.cancel()
    await asyncio.gather(*loops.values(), *carried.values(), return_exceptions=True)


def end_streams_at_shutdown(app: web.Application, ctx: Context) -> None:
    """End `app`'s open event streams (C2.4) when it shuts down, before aiohttp's own wait for its handlers,
    `api.app.SHUTDOWN_TIMEOUT_S`, which was a minute (the review of Task 27): each stream is noted as it begins, the
    one response of `text/event-stream`; at shutdown every device's streams are closed on the bus (`Bus.close_device`),
    which ends each stream before its next frame as a revocation does, its response finished; and a stream that has
    not ended within STREAMS_END_S, as one whose write waits on a reader that stopped reading, is cancelled. The app's
    devices reconnect to the gateway once it is back, and sync from their cursors."""
    streams: set[asyncio.Task] = set()

    async def begun(request: web.Request, response: web.StreamResponse) -> None:
        task = asyncio.current_task()
        if response.content_type == "text/event-stream" and task is not None:
            streams.add(task)
            task.add_done_callback(streams.discard)

    async def ended(app: web.Application) -> None:
        for device in roster(ctx.db):
            ctx.bus.close_device(device["device_id"])
        if not streams:
            return
        _, late = await asyncio.wait(set(streams), timeout=STREAMS_END_S)
        for task in late:  # aiohttp's shutdown, which follows, waits for each as it ends
            task.cancel()

    app.on_response_prepare.append(begun)
    app.on_shutdown.append(ended)
