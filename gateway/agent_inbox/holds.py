"""The undo hold (design §6.6, §4.7, §12.2 item 5; contracts C2.3, C3.1, C3.3, C11.2; CC-17): every write John makes in
the app waits on the gateway, persisted with its due time, before it takes effect, and the device that placed it can
undo it until then.

A hold moves from `held` to `applied`, `cancelled` or `dropped`, each time by one conditional UPDATE of its row
(`WHERE hold_id = ? AND state = 'held'`), so that a cancel, a drop and the loop that applies holds as they fall due
never both win. One move leaves `applied`, made the same way: a hold whose applier sent nothing, and says so
(`appliers.NotSent`), is dropped after it, `not_sent`, as a drop leaves its items and its answer (`_unsent`; the
coordinator's ruling on Tasks 30c and 31, in 35c), so that a write that took no effect never reads applied. A write
whose outcome is unknown stays applied: a chat message whose submit told nothing while the discussion store could not
be read stays `sending`, since R2 may have saved the turn, and no drop follows (the coordinator's ruling on Task 33, in
35c). Each move is one `hold` event (C2.1) and one audit record (`hold-place`, `hold-apply`, `hold-cancel` or
`hold-drop`), written in the transaction that makes it (§12.9). A record holds ids and codes, never text, and the record
of a move that a request made keeps the request's signature.

- `tick` applies each hold due, in due order, by its deadline on the monotonic clock, which `place` keeps in memory, so
  that a step of the wall clock neither delays a hold nor brings it forward; its persisted due time stays for C2.3's
  display and the restart's drop, and decides for a hold this manager did not place. The hold is marked `applied`
  before its op's applier (`appliers.HOLD_APPLIERS`) is awaited, so that it is never applied twice. An applier that
  raises is logged by its class name alone, and never tried again (§4.7): while an item is still `held` by its hold, it
  wrote nothing, since every applier moves its items out of `held` before its first await, and its hold is dropped
  after `applied`, `not_sent`, as a drop leaves its items and its answer; else whether the write took effect is
  unknown, the items it left `sending` become `uncertain`, with that receipt, and the hold is recorded as
  `hold-uncertain` with the error's class as its code (M41 of the whole-branch review). A hold that may not take
  effect when it falls due is dropped instead, `Not sent`, and never applied: one whose device the roster no longer
  holds active (code `revoked`: a revocation voids the device's writes, C3.6, §13.8); one that falls due while the
  kill switch or the breaker stands (`not_sent`: §13.10 refuses every write); and one whose op has no applier
  (`not_sent`), which can take no effect (the coordinator's ruling on Task 29). An applier that sent nothing has its
  hold dropped after `applied`, `not_sent`, with the line it gives; a drop that cannot be written is an applier's
  failure too, settled by what it left (the coordinator's ruling on Task 35c, in 40d). A hold of 0 is applied by the
  call that placed it, without waiting for the loop's next look (C3.1: it takes effect at once).
- `cancel` undoes a hold for the device that placed it (C3.3). `standing` names the hold of an op on a target that
  still waits, for a call that places no second one beside it (C3.4's Digest).
- `drop_for_target` drops the holds on an item that resolved on outside evidence during its hold, as the engine's
  listener (`attach`), saying why by the winner's line of C11.1 (§6.8); an answer of the app's that the winner names as
  its own is no answer that lost, and its hold is left, and so is a batch's, whose op's applier passes over each of its
  items that left it (`Applier.drop_when_resolved`). `drop_pending_at_start` drops every hold still pending when the
  gateway starts, as `Not sent: gateway restarted`, so that a hold that fell due while the gateway was down is settled
  from the store and never applied by guess (C3.1, UX-16); each in a transaction of its own, so that one whose items
  cannot be read is dropped alone, its op's `on_drop` told of it even so. `settle_cut_off` then settles each item
  still `held`, whose hold's applier the stop cut off before it wrote anything, by dropping that hold after `applied`,
  `restart`, the item back as a restart's drop gives it back, and one that no hold holds, its newest hold ended or
  none naming it, `uncertain` alone; and it drops an applied steward call that no send's row names, whose applier the
  stop cut off before it typed; and `drop_cut_off` drops an applied hold whose applier wrote nothing, as the start
  finds a message's left `in_hold`.

A cancel or a drop returns each item the hold names to its run of the stream only while the hold holds it (`_holds`):
while the item is still `held`, so that one the engine has closed meanwhile stays closed, and held by this hold, the
newest that names it and holds what it names, so that one another write holds stays held: never by the hold of an op
that holds no item (`Applier.holds_target` false), never while an answer given later holds it (the review of Task
34), and never while a later Mark read or Done holds it, which carries no answer of its own (the residual round's
ruling on the final fix wave's re-review).
After a restart it comes back with the reason `not_sent_restart`. The item keeps its `marks.returned`, so that one
that came back once after Mark read comes back no more. The answer the hold carries takes the receipt `cancelled`, or
`dropped` with the drop's code (`resolved`, `restart`, `revoked` or `not_sent`) and text, on its row of `answers` and
on its item, and a drop's reason is that same code and text. The op's `on_drop` hook, when it has one, is told of the
hold in the same transaction. A write that appends an event wakes the event streams (`Bus.notify`).
"""
import asyncio
import contextlib
import copy
import json
import sqlite3
from typing import TYPE_CHECKING

from agent_inbox import redelivery
from agent_inbox.appliers import HOLD_APPLIERS, NotSent, apply_hold, holds_target, on_drop
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.ids import new_uuid
from agent_inbox.lifecycle import close, reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import broker_owned
from agent_inbox.pairing import roster
from agent_inbox.receipts import GATEWAY_DEVICE, holds_answer, new_receipt, record_receipt, with_receipt
from agent_inbox.shape import escapes
from agent_inbox.store import append_event, get_item, head_seq, items_by_ids, put_item, txn
from agent_inbox.vocab import RECEIPTS, GatewayError, already_answered_line

if TYPE_CHECKING:  # the engine takes a context, so its module is imported here only for the annotation
    from agent_inbox.engine import Engine

HOLD_MS_MOST = 10_000  # C3.1: `hold_ms` is an integer from 0 to 10,000, the 0-to-5 s setting doubled under VoiceOver
OPS = ("answer", "reply", "chat", "more", "drop", "read", "unread", "read-batch", "message", "resend", "done",
       "digest", "undo-decision", "flag")  # C2.3, and the flag's (CC-248)
POLL_S = 0.25  # `run` looks for holds due this often, so a hold takes effect at most this long after its due time
# Every op's bound: an applier writes its first transaction, its items out of `held` or its send's row, before its first
# await, within the store's busy timeout; a hold applied here this long ago whose applier wrote nothing is settled as a
# start settles one (`_settle_left`; M14 of the whole-branch review).
APPLIED_BOUND_S = 30.0
# The lines of a drop, C11.2's `dropped` rows, one source for each (M55 of the whole-branch review): a write that took
# no effect, `not_sent` and `revoked`'s "Not sent"; the restart's "Not sent: gateway restarted"; and a resolved drop's
# "Not sent", the head of C11.2's `resolved` row, which `resolved_line` follows with C11.1's winner line, lowered.
_DROPPED = {code: text for (state, code), text in RECEIPTS.items() if state == "dropped"}
_NOT_SENT = _DROPPED["not_sent"]
_RESTARTED = _DROPPED["restart"]
_RESOLVED_HEAD = _DROPPED["resolved"].partition(": ")[0]
_UNCERTAIN = RECEIPTS[("uncertain", None)]  # "Uncertain: check the session"
# C8.6's steward calls that change no item: their applier, the conductor route's, writes the send's row of
# `conductor_sends`, naming the hold, before it types anything (`executors.conductor.apply_typed`), so that an applied
# one that no send's row names was cut off before anything was typed (`settle_cut_off`).
_TYPED = ("more", "drop", "digest", "undo-decision")


class Holds:
    """The holds in the context's store: placed by the writes, applied as they fall due (`tick`, `run`), cancelled by
    the device that placed them, and dropped on outside evidence, at a restart, or for a revoked device."""

    def __init__(self, ctx: Context) -> None:
        self.ctx = ctx
        self._running: set[asyncio.Task] = set()  # the loop's looks, and the appliers of holds of 0, still at work
        # Each pending hold that this manager placed, by its id: when it falls due on the context's monotonic clock
        # (M39 of the whole-branch review). None outlives the process: a restart drops every pending hold.
        self._deadlines: dict[str, float] = {}
        # Each hold this manager applied, by its id, when, on the monotonic clock, until a look after APPLIED_BOUND_S
        # has looked at it; those whose applier is at work, from its start to its end (`_apply`); and those whose failed
        # applier's settle failed too, with what settles them, for the next look (`_settle_left`; M14 of the
        # whole-branch review).
        self._applied: dict[str, float] = {}
        self._applying: set[str] = set()
        self._unsettled: dict[str, tuple[dict, str, str]] = {}
        # The stop that `run` serves until: once it is set, no hold is begun (M40 of the whole-branch review).
        self._stop: asyncio.Event | None = None

    def attach(self, engine: Engine) -> None:
        """Hear `engine`: each item that it takes out of `open`, `held` or `sending` on outside evidence drops the holds
        on that item (`drop_for_target`), with the winner the engine names, at the clock's time, since a listener is
        told none."""
        def heard(item_id: str, winner: dict | None) -> None:
            self.drop_for_target(item_id, winner, self.ctx.clock.now())
        engine.listeners.append(heard)

    def place(self, device_id: str, op: str, target: str, hold_ms: int, now: float, *, answer_id: str | None = None,
              targets: list[str] | None = None, request_sig: dict | None = None, note: str | None = None,
              prior_state: dict | None = None) -> dict:
        """A new hold on `device_id`'s write `op` to `target`, an item or a chat id, and to `targets` for a batch, due
        `hold_ms` after `now`: C2.3's Hold, persisted with its due time and announced. `answer_id` is the id the write
        was accepted under, whose receipt a cancel or a drop sets; `request_sig` is the signature of the request that
        placed it, which its record keeps. `note` is what the write carries that no other column holds, which its
        applier reads from the hold, never from the process (the Mark read's reason, the D-n undo's decision), and
        `prior_state` the state and the reason of each item that the write takes `held`, by its id, which an undo, a
        drop or a restart gives back (`_release`). Its deadline is kept on the monotonic clock, `hold_ms` after `now`
        read on it (`_monotonic_at`), which decides when it falls due (`tick`); the due time persisted is the wall
        clock's, for C2.3. A hold of 0 is due at once and takes effect at once (C3.1): placed
        from the event loop, as every call places one, it has a tick of its own as soon as the placing call next yields,
        its transaction committed by then, so that it waits for no look of the loop's (the coordinator's ruling on Task
        29); placed off the loop, as a test may, it waits for the next tick, due already. A `hold_ms` that is not an
        integer from 0 to 10,000 is `invalid_hold`, and nothing is placed; an op outside C2.3's is a ValueError."""
        if isinstance(hold_ms, bool) or not isinstance(hold_ms, int) or not 0 <= hold_ms <= HOLD_MS_MOST:
            raise GatewayError("invalid_hold")
        if op not in OPS:
            raise ValueError(f"a hold's op is one of C2.3's, not {op!r}")
        hold_id, db = new_uuid(), self.ctx.db
        with txn(db):
            db.execute("INSERT INTO holds (hold_id, device_id, op, target, targets, state, due_at, answer_id, reason, "
                       "created_at, note, prior_state) VALUES (?, ?, ?, ?, ?, 'held', ?, ?, NULL, ?, ?, ?)",
                       (hold_id, device_id, op, target, None if targets is None else json.dumps(list(targets)),
                        now + hold_ms / 1000, answer_id, now, note,
                        None if prior_state is None else json.dumps(prior_state, ensure_ascii=False)))
            row = self._row(hold_id)
            hold = self._announce(row, now)
            self._record("hold-place", row, now, request_sig=request_sig, verdict="accepted")
        self._deadlines[hold_id] = self._monotonic_at(now) + hold_ms / 1000
        self.ctx.bus.notify()
        if hold_ms == 0:
            with contextlib.suppress(RuntimeError):  # no loop runs: the next tick applies it
                asyncio.get_running_loop().call_soon(self._take_effect, hold_id, now)
        return hold

    def standing(self, op: str, target: str) -> dict | None:
        """The hold of the op `op` on `target` that still waits, as C2.3's Hold, whichever device placed it; None while
        none does. A hold waits while it is `held`: one applied as it fell due, undone or dropped waits no longer, so
        that this never names a hold that can no longer take effect or be undone. Of several, the first in due order.
        It reads and changes nothing: who may undo the hold it names is `cancel`'s rule."""
        pending = self._pending("AND op = ? AND target = ?", (op, target))
        return _hold_json(self._row(pending[0])) if pending else None

    async def at_once(self, op: str, target: str, device_id: str, now: float) -> None:
        """The hold of the op `op` that `device_id` placed on `target`, where one still waits, begun now and not when it
        falls due, its applier awaited: his next act on the same thing leaves its Undo behind (CC-242). Another
        device's hold waits on, and one that may not take effect is dropped as at its time (`_begin`)."""
        pending = [] if self._stopping() else self._pending("AND op = ? AND target = ? AND device_id = ?",
                                                            (op, target, device_id))
        for hold_id in pending:
            if (hold := self._begin(hold_id, now)) is not None:
                await self._apply(hold)

    def cancel(self, hold_id: str, device_id: str, now: float, *, request_sig: dict | None = None) -> dict:
        """Undo the hold `hold_id` for `device_id`, the device that placed it, while it is held, and return C3.3's body,
        `{"hold_id", "state": "cancelled", "op", "target"}`: its items back in the stream and its answer's receipt
        `cancelled`, which has no line (C11.2: the strip closes). A hold cancelled already answers the same body again
        and changes nothing. An unknown hold, or another device's, is `hold_not_found`, and so is one the gateway
        dropped, before it took effect or after its applier sent nothing, which leaves nothing to undo; one that has
        taken effect, or whose outcome is unknown, is `hold_applied`. The record of a cancel, a repeat's included, names
        the verdict `accepted` and keeps `request_sig`; a refusal is its caller's to record."""
        db = self.ctx.db
        with txn(db):
            row = self._row(hold_id)
            if row is None or row["device_id"] != device_id:
                raise GatewayError("hold_not_found")
            cancelled = self._take(hold_id, "cancelled")
            if not cancelled and row["state"] != "cancelled":
                raise GatewayError("hold_applied" if row["state"] == "applied" else "hold_not_found")
            row = self._row(hold_id)
            if cancelled:
                self._release(row, new_receipt("cancelled", None, None, now), now)
                self._announce(row, now)
            self._record("hold-cancel", row, now, request_sig=request_sig, verdict="accepted", replayed=not cancelled)
        if cancelled:
            self.ctx.bus.notify()
        return {"hold_id": row["hold_id"], "state": row["state"], "op": row["op"], "target": row["target"]}

    def drop_for_target(self, target: str, winner: dict | None, now: float) -> list[dict]:
        """Drop the holds still pending on `target`, an item that resolved during its hold on outside evidence (C3.1,
        §6.8), in due order, and return each as dropped, with the reason `resolved`. Its text says why: `Not sent: `
        and C11.1's line for `winner` (`already_answered_line`, given the winner's default and the item's Positron
        flag, an item no longer stored taken as Positron's), its first letter lowered and its closing period dropped,
        as `Not sent: already answered at the terminal (B)`; or `Not sent` alone, for no winner or one that C11.1 has no
        line for. A winner that names an answer of the app's, its device and its id, as rule 1 does when it settles an
        item from its router row, is that answer's own outcome, and that answer's hold is left in place (the
        coordinator's ruling on Task 26). A hold whose op's applier passes over each item of its hold that left it
        (`Applier.drop_when_resolved` false), a batch of notices read, is left too: its target is only the first of its
        items, and one item's end is no reason to drop the others' (the review of Task 32). The engine tells of every
        item it closes, and most have no hold: for those, nothing takes the store's write lock."""
        db = self.ctx.db
        where, params = "AND target = ?", (target,)
        if kept := [op for op, applier in HOLD_APPLIERS.items() if not applier.drop_when_resolved]:
            where, params = where + " AND op NOT IN (SELECT value FROM json_each(?))", params + (json.dumps(kept),)
        if (own := _own_answer(winner)) is not None:
            where, params = where + " AND NOT (device_id = ? AND answer_id IS ?)", params + own
        if not self._pending(where, params):
            return []
        with txn(db):
            text = self.resolved_line(winner, target)
            dropped = [hold for hold_id in self._pending(where, params)
                       if (hold := self._drop(hold_id, "resolved", text, now)) is not None]
        if dropped:
            self.ctx.bus.notify()
        return dropped

    def drop_pending_at_start(self, now: float) -> int:
        """Drop every hold still pending, whatever its due time, as `Not sent: gateway restarted` (code `restart`), and
        return how many: the gateway's first act at a start, before any hold is applied. The items still held come
        back to the stream with the reason `not_sent_restart` (C1.5, UX-16). Each hold is settled in a transaction of
        its own, so that one whose items or answer cannot be read or written, a malformed row among them, loses no
        other's: it is logged as `holds.restart_failed` with the error's class, and dropped alone, its items and its
        answer left as they are, since no hold may stay pending to be applied by guess (the coordinator's ruling on
        Task 29), its op's `on_drop` told of it even so (`_told`; the coordinator's ruling on Tasks 30c and 31, in
        35c). A drop that cannot be made even so is raised, and the start goes no further."""
        dropped = 0
        for hold_id in self._pending():
            try:
                with txn(self.ctx.db):
                    dropped += self._drop(hold_id, "restart", _RESTARTED, now, restart=True) is not None
            except Exception as error:
                log_event("holds.restart_failed", hold=hold_id, error=type(error).__name__.lower())
                with txn(self.ctx.db):
                    dropped += self._drop(hold_id, "restart", _RESTARTED, now, release=False) is not None
        if dropped:
            self.ctx.bus.notify()
        return dropped

    async def tick(self, now: float) -> list[dict]:
        """Apply every hold due at `now`, in due order, each marked `applied` before its applier is awaited (`_begin`,
        `_apply`), and return them as their appliers got them: C2.3's Hold with the `answer_id` it was placed under, its
        `note` and its `prior_state` (`_as_given`). A hold that another tick, a cancel or a drop has moved meanwhile is
        passed over. Due-ness is the monotonic clock's (`_due`). First the holds that earlier looks left settled
        nothing of are settled (`_settle_left`). Once the stop that `run` serves until is set, no further hold is begun:
        each is left `held`, for the next start to drop, `Not sent: gateway restarted`, rather than begun only to be
        cut off at the wind-down (M40 of the whole-branch review)."""
        self._settle_left(now)
        applied = []
        for hold_id in self._due(now):
            if self._stopping():
                break
            hold = self._begin(hold_id, now)
            if hold is not None:
                applied.append(hold)
                await self._apply(hold)
        return applied

    async def run(self, stop: asyncio.Event) -> None:
        """Apply the holds as they fall due, looking every POLL_S until `stop` is set, then wait for the appliers still
        at work. Each look is a tick of its own, which the next look does not wait for: an owner that takes its time
        over one write (a router call may take 90 s, a discussion submit 25 s) holds up no other hold, which takes
        effect at its due time and can no longer be undone after it (§6.6), while each session's writes keep their
        order by the executors' locks (§12.2 item 5). A tick that fails is logged, and the next look tries again. The
        appliers that the calls began for holds of 0 are waited for too. Once `stop` is set, no hold is begun, by a
        look or by a hold of 0 (`tick`, `_take_effect`)."""
        self._stop = stop
        while not stop.is_set():
            self._spawn(self._tick_logged(self.ctx.clock.now()))
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), POLL_S)
        if self._running:
            await asyncio.wait(set(self._running))

    def _due(self, now: float) -> list[str]:
        """The ids of the holds still pending that are due at `now`, in due order, ties in the order they were placed:
        by the deadline that `place` kept on the monotonic clock, or, for a hold this manager did not place, by its
        persisted due time, both read against `now` on the monotonic clock (`_monotonic_at`). The deadlines of holds
        no longer pending are forgotten."""
        at = self._monotonic_at(now)
        due, pending = [], set()
        for row in self.ctx.db.execute("SELECT hold_id, due_at, rowid FROM holds WHERE state = 'held'"):
            pending.add(row["hold_id"])
            deadline = self._deadlines.get(row["hold_id"])
            if (deadline if deadline is not None else self._monotonic_at(row["due_at"])) <= at:
                due.append((deadline if deadline is not None else self._monotonic_at(row["due_at"]), row["rowid"],
                            row["hold_id"]))
        self._deadlines = {hold_id: deadline for hold_id, deadline in self._deadlines.items() if hold_id in pending}
        return [hold_id for _, _, hold_id in sorted(due)]

    def _monotonic_at(self, now: float) -> float:
        """The context's monotonic reading at `now`, a time of the wall clock: its own reading when `now` is the wall
        clock's reading, as every call of the gateway's makes it, and else the one as far from it as `now` is from the
        wall clock's, as a test's look at another time reads it."""
        return self.ctx.clock.monotonic() + (now - self.ctx.clock.now())

    def _spawn(self, work) -> None:
        """Run `work` as a task of the hold manager's own, which `run` waits for before it ends."""
        task = self.ctx.drain.carry(work)
        self._running.add(task)
        task.add_done_callback(self._running.discard)

    def _stopping(self) -> bool:
        """Whether the stop that `run` serves until is set, after which no hold is begun."""
        return self._stop is not None and self._stop.is_set()

    def _take_effect(self, hold_id: str, now: float) -> None:
        """A hold of 0's own tick, which its placing call asked for (`place`): the hold begun at `now`, unless something
        moved it meanwhile, or the stop is set, which leaves it `held` for the next start's drop, and its applier set to
        work. A failure is logged as a look's is."""
        if self._stopping():
            return
        try:
            hold = self._begin(hold_id, now)
        except Exception as error:
            log_event("holds.tick_failed", error=type(error).__name__.lower())
            return
        if hold is not None:
            self._spawn(self._apply(hold))

    async def _tick_logged(self, now: float) -> None:
        """`tick` for `run`, a failure logged by its class name alone."""
        try:
            await self.tick(now)
        except Exception as error:
            log_event("holds.tick_failed", error=type(error).__name__.lower())

    def _begin(self, hold_id: str, now: float) -> dict | None:
        """Mark the hold `hold_id` applied at `now`, if it is still pending, and return it as its applier gets it; None
        otherwise. A hold that may not take effect at `now` (`_void`) is dropped instead, `Not sent`, and None
        returned."""
        db = self.ctx.db
        with txn(db):
            row = self._row(hold_id)
            if row is None or row["state"] != "held":
                return None
            if (void := self._void(row, now)) is not None:
                # An answer that falls due while the kill switch or the breaker stands is kept for another try
                # (C8.21): the switch's own code is its cause.
                self._drop(hold_id, void, _DROPPED[void], now, kept=self._switched_off(now) if void == "not_sent"
                           else None)
                hold = None
            elif not self._take(hold_id, "applied"):
                return None
            else:
                row = self._row(hold_id)
                self._announce(row, now)
                hold = _as_given(row)
                self._record("hold-apply", row, now)
                self._applied[hold_id] = self._monotonic_at(now)
        self.ctx.bus.notify()
        return hold

    def _void(self, row: sqlite3.Row, now: float) -> str | None:
        """Why the hold in `row` may not take effect at `now`, as its drop's code, or None when it may: `revoked` for a
        device that the roster no longer holds active; `not_sent` while the kill switch or the breaker stands, since
        each refuses every write (§13.10), the path that an op's applier takes being the applier's own to check, as the
        router executor checks the router's; and `not_sent` for an op that no applier takes, logged as
        `holds.no_applier`, since it can take no effect (the coordinator's ruling on Task 29)."""
        refusal = self.write_refusal(row["device_id"], now)
        if refusal:
            return refusal
        if row["op"] not in HOLD_APPLIERS:
            log_event("holds.no_applier", hold=row["hold_id"], op=row["op"])
            return "not_sent"
        return None

    def write_refusal(self, device_id: str, now: float) -> str | None:
        """Recheck the roster and global switches after any wait before dispatch: `revoked` for a device that the
        roster no longer holds active, an id that it holds no device under among them (`_revoked`); `not_sent`
        while the kill switch or the breaker stands. The gateway's own answer, Auto-approve's (C8.22), is written
        under the pseudo device `receipts.GATEWAY_DEVICE`, which is no device of the roster and the id of no
        device's request: no device gave it, so none can have been revoked since, and the switches alone are asked
        of it (CC-222; the coordinator's ruling of 2026-12-20 on J246). Every other id meets both, as before."""
        if device_id != GATEWAY_DEVICE and self._revoked(device_id):
            return "revoked"
        return "not_sent" if self._switched_off(now) else None

    def _switched_off(self, now: float) -> str | None:
        """The code under which every write is refused at `now`, the kill switch's or the breaker's (§13.10); None
        while neither stands."""
        try:
            self.ctx.switches.check_writes(now)
        except GatewayError as refusal:
            return refusal.code
        return None

    async def _apply(self, hold: dict) -> None:
        """Await `hold`'s applier. One that says it sent nothing (`appliers.NotSent`) has its hold dropped after
        `applied` (`_unsent`). One that raises, or whose drop cannot be written, which runs inside the same guard (the
        coordinator's ruling on Task 35c, in 40d), is logged by its class name alone, since what it says may quote a
        session, and settled by what it left (`_settle_failure`): dropped `not_sent` while an item is still `held` by
        it, else its items in flight `uncertain`; a settle that fails too is kept for the next look (`_settle_or_keep`).
        It is never tried again, and the task of a hold of 0 ends with nothing to retrieve. The event streams are woken
        once anything was written, by the applier, by `_unsent` or by the settle. While the applier is at work, its hold
        is passed over by the look's settle of the holds applied here (`_applying`, `_settle_left`)."""
        head = head_seq(self.ctx.db)
        text = _NOT_SENT
        self._applying.add(hold["hold_id"])
        try:
            try:
                outcome = await apply_hold(self.ctx, hold)
                if isinstance(outcome, NotSent):
                    text = outcome.text
                    self._unsent(hold, outcome, self.ctx.clock.now())
            except Exception as error:
                log_event("holds.apply_failed", hold=hold["hold_id"], op=hold["op"], error=type(error).__name__.lower())
                self._settle_or_keep(hold, self.ctx.clock.now(), type(error).__name__.lower(), text)
        finally:
            self._applying.discard(hold["hold_id"])
            if head_seq(self.ctx.db) != head:
                self.ctx.bus.notify()

    def _settle_or_keep(self, hold: dict, now: float, code: str, text: str) -> None:
        """`_settle_failure`, or, when that fails too, its hold kept for the next look to settle (`_unsettled`,
        `_settle_left`), logged as `holds.uncertain_failed` with the error's class, so that its item never stays `held`
        and out of the stream until a restart (M14 of the whole-branch review)."""
        try:
            self._settle_failure(hold, now, code, text)
        except Exception as error:
            log_event("holds.uncertain_failed", hold=hold["hold_id"], op=hold["op"], error=type(error).__name__.lower())
            self._unsettled[hold["hold_id"]] = (hold, code, text)
        else:
            self._unsettled.pop(hold["hold_id"], None)

    def drain_pending(self) -> int:
        """Applied holds awaiting an outcome check or retry of a failed settlement."""
        return len(self._applied.keys() | self._unsettled.keys())

    def _settle_left(self, now: float) -> None:
        """At each look, at `now`: each hold whose failed applier's settle failed too, settled again and kept while that
        fails (`_settle_or_keep`); and each hold that this manager applied APPLIED_BOUND_S or more ago on the monotonic
        clock and whose applier is no longer at work, looked at once (`_settle_unwritten`). One that cannot be looked at
        is logged as `holds.settle_failed` and looked at again at the next look."""
        for hold, code, text in list(self._unsettled.values()):
            self._settle_or_keep(hold, now, code, text)
        at = self._monotonic_at(now)
        for hold_id, applied_at in list(self._applied.items()):
            if at - applied_at < APPLIED_BOUND_S or hold_id in self._applying or hold_id in self._unsettled:
                continue
            try:
                self._settle_unwritten(hold_id, now)
            except Exception as error:
                log_event("holds.settle_failed", hold=hold_id, error=type(error).__name__.lower())
                continue
            del self._applied[hold_id]

    def _settle_unwritten(self, hold_id: str, now: float) -> None:
        """In a transaction of its own, at `now`: the hold `hold_id`, if it is still `applied` and its applier wrote
        nothing, an item still `held` by it (`_holds_any`) or, a steward call (`_TYPED`), no send's row naming it,
        dropped after `applied`, `not_sent`, its items back in their run, as a start drops it `restart`
        (`settle_cut_off`); any other is left as it is, its applier's outcome its owner's."""
        with txn(self.ctx.db):
            row = self._row(hold_id)
            if row is None or row["state"] != "applied":
                return
            unsent = row["op"] in _TYPED and self.ctx.db.execute(
                "SELECT 1 FROM conductor_sends WHERE hold_id = ? LIMIT 1", (hold_id,)).fetchone() is None
            if unsent or self._holds_any(_as_given(row)):
                self._drop(hold_id, "not_sent", _NOT_SENT, now, moving="applied")

    def _settle_failure(self, hold: dict, now: float, code: str, text: str) -> None:
        """The hold of an applier that failed, or whose drop could not be written, settled at `now` in one transaction
        by what the applier left (M41 of the whole-branch review): while an item is still `held` by it
        (`_holds_any`), the applier wrote nothing, since each moves its items out of `held` before its first await, and
        the hold is dropped after `applied`, `not_sent` with `text`, the line its applier gave when it gave one, its
        items back in their run and its answer `dropped` as any drop leaves them (`_drop`); else whether the write took
        effect is unknown, and its items in flight are `uncertain`, its record naming `code`, the failure's class
        (`_uncertain`)."""
        with txn(self.ctx.db):
            if self._holds_any(hold):
                self._drop(hold["hold_id"], "not_sent", text, now, moving="applied")
            else:
                self._uncertain(hold, now, code)

    def _holds_any(self, hold: dict) -> bool:
        """Whether `hold`, as its applier got it, still holds any of the items it names, `held` (`_holds`)."""
        targets = [hold["target"], *(hold["targets"] or ())]
        return any(item["state"] == "held" and self._holds(hold, item) for item in items_by_ids(self.ctx.db, targets))

    def _unsent(self, hold: dict, outcome: NotSent, now: float) -> None:
        """The hold of an applier that sent nothing, dropped after `applied` at `now` in one transaction, code
        `not_sent` with `outcome`'s line, as any drop is (`_drop`): its items back in their run while it holds them,
        its answer's receipt `dropped`, its op's `on_drop` told, and its `hold-drop` record (the coordinator's ruling
        on Tasks 30c and 31, in 35c). A hold that something moved meanwhile is left as it is."""
        with txn(self.ctx.db):
            self._drop(hold["hold_id"], "not_sent", outcome.text, now, moving="applied")

    def settle_cut_off(self, now: float) -> int:
        """At a start, once every pending hold is dropped (`drop_pending_at_start`): each item still `held`, settled;
        and how many items moved. Each applier moves its items out of `held` before its first await, so an item still
        `held` at a start is one whose hold was applied but whose applier the stop cut off before it wrote anything:
        that hold (`_holding`) is dropped after `applied`, `restart`, `Not sent: gateway restarted`, its items back as
        the restart's drop of a pending hold gives them back, and its answer `dropped` (`drop_cut_off`; M41 of the
        whole-branch review). An item `held` that no hold holds (`_holding`), one whose newest hold ended, as one that
        the drop of its hold at this start could not give back (`drop_pending_at_start`'s drop alone), however an
        older hold of it stands, or one that no hold names, whose hold an earlier failure left and the prune took, is
        settled `uncertain` alone (`_unheld`), logged as `holds.unheld`, with no receipt and no
        hold's record, since no hold names an answer for it (the coordinator's ruling on Task 38, in 40c), so that it
        is no longer out of the stream for good. Then each applied steward call (`_TYPED`) that no send's row names,
        whose applier the stop cut off before it typed anything, is dropped the same way. Each hold, and each item
        settled alone, is settled in a transaction of its own, so that one that cannot be is logged as
        `holds.cut_off_failed` and keeps no other from its settle."""
        db = self.ctx.db
        holding: dict[str, int] = {}
        unheld: list[str] = []
        for row in db.execute("SELECT id FROM items WHERE state = 'held' ORDER BY seq").fetchall():
            hold = self._holding(row["id"])
            if hold is None:
                log_event("holds.unheld", item=row["id"])
                unheld.append(row["id"])
            elif hold["state"] == "applied":  # a pending one is the loop's to apply, and none is pending after the drop
                holding[hold["hold_id"]] = holding.get(hold["hold_id"], 0) + 1
        untyped = [row["hold_id"] for row in db.execute(
            "SELECT hold_id FROM holds WHERE state = 'applied' AND op IN (SELECT value FROM json_each(?)) "
            "AND NOT EXISTS (SELECT 1 FROM conductor_sends WHERE conductor_sends.hold_id = holds.hold_id) "
            "ORDER BY rowid",
            (json.dumps(_TYPED),))]
        settled = 0
        for hold_id in [*holding, *untyped]:
            try:
                settled += holding.get(hold_id, 0) if self.drop_cut_off(hold_id, now) is not None else 0
            except Exception as error:
                log_event("holds.cut_off_failed", hold=hold_id, error=type(error).__name__.lower())
        for item_id in unheld:
            try:
                settled += self._unheld(item_id, now)
            except Exception as error:
                log_event("holds.cut_off_failed", item=item_id, error=type(error).__name__.lower())
        return settled

    def drop_cut_off(self, hold_id: str, now: float) -> dict | None:
        """At a start, the hold `hold_id`, `applied`, whose applier the stop cut off before it wrote anything: an item
        still `held` by it (`settle_cut_off`), a message still `in_hold` (`server._settle_in_hold`), a steward call that
        no send's row names. Dropped after `applied`, code `restart`, `Not sent: gateway restarted`, in the caller's
        transaction or one of its own, its items back as the restart's drop of a pending hold gives them back
        (`_drop`), so that its trail ends at its `hold-drop`; and as dropped, or None for a hold no longer applied."""
        with txn(self.ctx.db):
            return self._drop(hold_id, "restart", _RESTARTED, now, restart=True, moving="applied")

    def _holding(self, item_id: str) -> sqlite3.Row | None:
        """The hold that holds the item `item_id`, `held`: the newest hold that names it and holds the items it names
        (`_newest`), while that hold is still `held` or `applied`; None when there is none, or when the newest ended,
        cancelled or dropped, which leaves the item held by none, an older hold included (the residual round's ruling
        on the final fix wave's re-review: an applied answer's hold never stands in for a Mark read dropped alone)."""
        row = self._newest(item_id)
        return row if row is not None and row["state"] in ("held", "applied") else None

    def _newest(self, item_id: str) -> sqlite3.Row | None:
        """The newest hold that names the item `item_id`, as its target or among a batch's targets, whose op holds the
        items it names (`appliers.holds_target`), whatever its state; None for none. An item takes a second write only
        while the first holds none of it (the coordinator's ruling on Task 29), so this is the one write that can hold
        it; a hold that holds no item, a chat's message or a More among them, may be placed beside it, and is passed
        over."""
        for row in self.ctx.db.execute(
                "SELECT * FROM holds WHERE target = ? OR EXISTS (SELECT 1 FROM json_each(holds.targets) "
                "WHERE value = ?) ORDER BY rowid DESC", (item_id, item_id)):
            if holds_target(row["op"]):
                return row
        return None

    def _unheld(self, item_id: str, now: float) -> int:
        """At a start, the item `item_id`, `held` though no hold holds it (`settle_cut_off`, `_holding`),
        `uncertain` at `now`, in a transaction of its own; 1 when it moved, 0 when it was no longer `held`."""
        db = self.ctx.db
        with txn(db):
            item = get_item(db, item_id)
            if item is None or item["state"] != "held":
                return 0
            put_item(db, close(item, "uncertain", "uncertain", now, self.ctx.cfg.tz, reach=self._reach(item)), now,
                     self.ctx.tag_key)
        return 1

    def _uncertain(self, hold: dict, now: float, code: str) -> None:
        """After a failed applier that wrote, its hold holding no item still `held` (`_settle_failure`), at `now`: each
        item of `hold` that the hold left in flight in state `uncertain`, which keeps it in its run with a Check badge
        (C1.4), its answer's receipt `uncertain` on the item and on the answer's row while that is unsettled: one
        `sending` with the hold's own answer, as its applier leaves it before its first await, and one still `held` by
        the hold (`_holds`), which its caller drops instead in the same transaction. An item
        the applier settled before it failed is left as it is, and so is one in flight with another write, as an answer
        given to a question while its More waits (the review of Task 34). The record, `hold-uncertain`, names `code`,
        the failed applier's error's class, so that the answer's trail does not end at `hold-apply` (§12.9; the
        coordinator's ruling on Task 29). A start settles what a stop cut off by drops instead (`settle_cut_off`)."""
        receipt = new_receipt("uncertain", None, _UNCERTAIN, now)
        db = self.ctx.db
        with txn(db):
            for item in items_by_ids(db, [hold["target"], *(hold["targets"] or ())]):
                if ((item["state"] == "held" and self._holds(hold, item))
                        or (item["state"] == "sending" and holds_answer(item, hold["device_id"], hold["answer_id"]))):
                    out = close(item, "uncertain", "uncertain", now, self.ctx.cfg.tz, reach=self._reach(item))
                    put_item(db, with_receipt(out, hold["device_id"], hold["answer_id"], receipt), now,
                             self.ctx.tag_key)
            record_receipt(db, hold["device_id"], hold["answer_id"], receipt, unsettled_only=True)
            self._record("hold-uncertain", self._row(hold["hold_id"]), now, code=code)

    def _drop(self, hold_id: str, code: str, text: str, now: float, *, restart: bool = False,
              release: bool = True, moving: str = "held", kept: str | None = None) -> dict | None:
        """Drop the hold `hold_id`, if it is still pending, or with `moving` `applied` if it is applied, in the
        caller's transaction, and return it as dropped, its reason `{code, text, at}`: its items and its answer as
        `_release` leaves them, the answer's receipt `dropped` with the same code and text; with `release` false, the
        hold alone, for one whose items cannot be read, its op's `on_drop` told even so (`_told`). None for a hold no
        longer `moving`."""
        reason = {"code": code, "text": text, "at": ts(now)}
        if not self._take(hold_id, "dropped", reason, moving=moving):
            return None
        row = self._row(hold_id)
        if release:
            self._release(row, new_receipt("dropped", code, text, now), now, restart=restart,
                          kept="restart" if restart else kept)
        else:
            self._told(row)
        hold = self._announce(row, now)
        self._record("hold-drop", row, now, code=code)
        return hold

    def _told(self, row: sqlite3.Row) -> None:
        """The op's `on_drop` hook told of the hold in `row`, dropped alone, in a savepoint of the caller's transaction:
        what the op left waiting on the hold is settled even when its items cannot be read (the coordinator's ruling on
        Tasks 30c and 31, in 35c). A hook that fails on such a hold, as a malformed one may make it, is logged as
        `holds.on_drop_failed` with the error's class, its own writes undone, and the drop stands."""
        try:
            with txn(self.ctx.db):
                on_drop(self.ctx, _as_given(row))
        except Exception as error:
            log_event("holds.on_drop_failed", hold=row["hold_id"], error=type(error).__name__.lower())

    def _release(self, row: sqlite3.Row, receipt: dict, now: float, *, restart: bool = False,
                 kept: str | None = None) -> None:
        """After a cancel or a drop, in the caller's transaction: each item that the hold in `row` names back in its run
        of the stream while the hold holds it, still `held` (`_holds`), in the state and with the reason it had when the
        write took it, as the hold records them (`prior_state`), so that a Mark read of an uncertain, a not applied or a
        refused item gives it back as it was, never `open` (the coordinator's ruling on Task 32, in 35c); an item that
        was open, or that the hold records nothing of, back `open`, after a restart with the reason `not_sent_restart`,
        which `reopen` leaves to its caller (the ruling S2130-11); each with its `marks.returned` as the hold found it,
        since a write that took no effect puts back the item it held, one that came back once after Mark read
        included, which comes back no more (the coordinator's ruling on Task 24; the review of Task 32); the hold's
        answer given `receipt`, on its item and on its row of `answers`, and on its item held no more, its `hold_id`
        and `due_at` None as an applied answer's are (C1.2: "while held"; M10 and M13 of phase 2D's whole-branch
        review), whatever state the item is in by then, one that the engine closed during the hold included; and the
        op's `on_drop` hook told of the hold as it now is, with the `answer_id` it was placed under
        (`appliers.on_drop`).

        With `kept`, the cause of a drop that took no word of John's back, a start's (`restart`) or a switch's, the
        hold of an answer, or of his own words for a question's box (`redelivery.OPS`), gives its item back to no
        one: the answer is kept, and tried again by the gateway itself (`redelivery.keep`; C8.21, J90), the item
        `delivering` and the answer's receipt `retrying` with that cause, never `Not sent: gateway restarted`."""
        db = self.ctx.db
        prior = {} if row["prior_state"] is None else json.loads(row["prior_state"])
        answer_kept = False
        for item in items_by_ids(db, [row["target"], *(_targets(row) or ())]):
            out = item
            # A direct opening requires a fresh device decision after an unsent hold is dropped.
            if kept is not None and not broker_owned(item) and row["op"] in redelivery.OPS and item["state"] == "held" \
                    and self._holds(row, item) and holds_answer(item, row["device_id"], row["answer_id"]):
                redelivery.keep(self.ctx, item, {"device_id": row["device_id"], "answer_id": row["answer_id"],
                                                 "hold_id": row["hold_id"]}, kept, now)
                answer_kept = True
                continue
            if item["state"] == "held" and self._holds(row, item):
                had = prior.get(item["id"])
                if had is not None and had["state"] != "open":
                    out = _as_it_was(item, had)
                else:
                    out = reopen(item, returned=item["marks"]["returned"])
                    if restart:
                        out = close(out, "open", "not_sent_restart", now, self.ctx.cfg.tz, reach=self._reach(out))
            answered = with_receipt(out, row["device_id"], row["answer_id"], receipt)
            if answered is not out:  # the hold's own answer, a copy: no hold of it is left to undo
                answered["answer"].update(hold_id=None, due_at=None)
            out = answered
            if out is not item:
                put_item(db, out, now, self.ctx.tag_key)
        if not answer_kept:
            record_receipt(db, row["device_id"], row["answer_id"], receipt)
        on_drop(self.ctx, _as_given(row))

    def _reach(self, item: dict) -> dict:
        """`lifecycle.close`'s reach for `item`'s session (`escapes.reach`)."""
        return escapes.reach(self.ctx.db, self.ctx.catalog, item["asker"]["session_id"])

    def _holds(self, hold: sqlite3.Row | dict, item: dict) -> bool:
        """Whether `item`, `held`, is held by `hold`, a row of `holds` or the Hold its applier got: only when the hold's
        op holds the items it names (`appliers.holds_target`) and it is the newest hold that names the item and holds
        what it names (`_newest`), whatever its state, since an item takes a second write only while the first holds
        none of it (the coordinator's ruling on Task 29: a write on a `held` item is refused). So an item that a later
        write holds is that write's, a Mark read's or a Done's that carries no answer of its own included, never an
        earlier answer's whose `hold_id` it still holds, stale or None (the residual round's ruling on the final fix
        wave's re-review); and an answer given while a hold that holds nothing waits, as a More, holds its item."""
        if not holds_target(hold["op"]):
            return False
        newest = self._newest(item["id"])
        return newest is not None and newest["hold_id"] == hold["hold_id"]

    def resolved_line(self, winner: dict | None, target: str) -> str:
        """The text of a drop on `target`, which resolved during its hold with `winner` (`drop_for_target`), and the
        line of an answer from a notification that `winner` had beaten to `target` (C11.5; the notifier's `resolved`):
        the head of C11.2's `resolved` row, `Not sent`, alone for no winner, and else followed by C11.1's line for the
        winner, lowered, which for the pane's is that row whole. A winner that is no C3.1 winner, or whose line cannot
        be printed, is a fault of the gateway's own, logged as `holds.bad_winner` with the error's class (the
        coordinator's ruling on Task 29), and gives `Not sent`."""
        if winner is None:
            return _RESOLVED_HEAD
        item = get_item(self.ctx.db, target)
        names = {device["device_id"]: device["name"] for device in roster(self.ctx.db)}
        try:
            said = already_answered_line(winner, names, self.ctx.cfg.tz, default=winner.get("default"),
                                         positron=True if item is None else item["positron"])
        except (AttributeError, KeyError, TypeError, ValueError) as error:  # no dict, a `by` outside C1.2's, no line
            log_event("holds.bad_winner", target=target, error=type(error).__name__.lower())
            return _RESOLVED_HEAD
        return f"{_RESOLVED_HEAD}: {said[:1].lower()}{said[1:].removesuffix('.')}"

    def _take(self, hold_id: str, state: str, reason: dict | None = None, *, moving: str = "held") -> bool:
        """Move the hold `hold_id` from `moving`, `held` but for `_unsent`'s move, to `state`, with `reason`, by
        the one conditional UPDATE that every move makes, and say whether this call moved it: a hold that another call
        moved first stays as it left it."""
        cursor = self.ctx.db.execute(
            "UPDATE holds SET state = ?, reason = ? WHERE hold_id = ? AND state = ?",
            (state, None if reason is None else json.dumps(reason, ensure_ascii=False), hold_id, moving))
        return cursor.rowcount == 1

    def _pending(self, where: str = "", params: tuple = ()) -> list[str]:
        """The ids of the holds still pending, those that `where` (an `AND` clause, filled from `params`) keeps, in due
        order, ties in the order they were placed."""
        return [row["hold_id"] for row in self.ctx.db.execute(
            f"SELECT hold_id FROM holds WHERE state = 'held' {where} ORDER BY due_at, rowid", params)]

    def _row(self, hold_id: str) -> sqlite3.Row | None:
        return self.ctx.db.execute("SELECT * FROM holds WHERE hold_id = ?", (hold_id,)).fetchone()

    def _announce(self, row: sqlite3.Row, now: float) -> dict:
        """Append the `hold` event that carries the hold in `row` as it now is (C2.1), and return the hold."""
        hold = _hold_json(row)
        append_event(self.ctx.db, "hold", row["hold_id"], hold, now)
        return hold

    def _record(self, op: str, row: sqlite3.Row, now: float, *, request_sig: dict | None = None,
                **fields: object) -> None:
        """The audit record of a move of the hold in `row`, as it now is: its ids, the op it holds as `hold_op`, and
        `fields`, which are codes, never text; and `request_sig`, the signature of the request that made the move."""
        append_audit(self.ctx.db, audit_body(op, now, request_sig=request_sig, device_id=row["device_id"],
                                             hold_id=row["hold_id"], hold_op=row["op"], target=row["target"],
                                             targets=_targets(row), answer_id=row["answer_id"], **fields), now)

    def _revoked(self, device_id: str) -> bool:
        """Whether the roster no longer holds the device active: revoked, or not there at all, which fails closed (the
        coordinator's ruling on Task 29), since a write is accepted only from an active device."""
        row = self.ctx.db.execute("SELECT state FROM devices WHERE device_id = ?", (device_id,)).fetchone()
        return row is None or row["state"] != "active"


def restate_held(db: sqlite3.Connection, item_id: str, had: dict) -> bool:
    """In the caller's transaction: the newest hold still pending that holds the item `item_id`, by an op that holds
    the items it names (`appliers.holds_target`), its target or among a batch's targets, told that the item had `had`,
    its state and reason, when the hold took it (`prior_state`), so that an undo, a drop or a restart gives the item
    `had` back (`Holds._release`); and whether such a hold was found. A notice whose condition clears while a Mark read
    holds it is given back so, cleared (`health.Notices.clear`; the coordinator's ruling on Task 36, in 40c)."""
    for row in db.execute("SELECT hold_id, op, prior_state FROM holds WHERE state = 'held' AND (target = ? OR EXISTS "
                          "(SELECT 1 FROM json_each(holds.targets) WHERE value = ?)) ORDER BY rowid DESC",
                          (item_id, item_id)).fetchall():
        if holds_target(row["op"]):
            prior = {} if row["prior_state"] is None else json.loads(row["prior_state"])
            db.execute("UPDATE holds SET prior_state = ? WHERE hold_id = ?",
                       (json.dumps({**prior, item_id: had}, ensure_ascii=False), row["hold_id"]))
            return True
    return False


def _hold_json(row: sqlite3.Row) -> dict:
    """A row of `holds` as C2.3's Hold, every key in C2.3's order."""
    return {"hold_id": row["hold_id"], "device_id": row["device_id"], "op": row["op"], "target": row["target"],
            "targets": _targets(row), "state": row["state"], "due_at": ts(row["due_at"]),
            "reason": None if row["reason"] is None else json.loads(row["reason"])}


def _as_given(row: sqlite3.Row) -> dict:
    """The hold in `row` as its op's applier and its `on_drop` hook get it: C2.3's Hold, with the `answer_id` it was
    placed under, its `note` and its items' `prior_state` (`Holds.place`)."""
    return {**_hold_json(row), "answer_id": row["answer_id"], "note": row["note"],
            "prior_state": None if row["prior_state"] is None else json.loads(row["prior_state"])}


def _as_it_was(item: dict, had: dict) -> dict:
    """`item`, held by a write that took no effect, as a copy in the state and with the reason it `had` when the write
    took it (`prior_state`), in its run of the stream again, its answer and its marks as they are."""
    out = copy.deepcopy(item)
    out.update(state=had["state"], reason=had["reason"])
    out["stream"] = stream_of(out)
    return out


def _targets(row: sqlite3.Row) -> list[str] | None:
    return None if row["targets"] is None else json.loads(row["targets"])


def _own_answer(winner: dict | None) -> tuple[str, str] | None:
    """The device and the answer id of the app's answer that `winner` names, as rule 1 names the answer whose router
    row it reads (`winner_of`'s `app`); None for any other winner."""
    if not isinstance(winner, dict) or winner.get("by") != "app":
        return None
    device_id, answer_id = winner.get("device_id"), winner.get("answer_id")
    return (device_id, answer_id) if isinstance(device_id, str) and isinstance(answer_id, str) else None
