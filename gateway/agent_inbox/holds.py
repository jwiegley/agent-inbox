"""The undo hold (design §6.6, §4.7, §12.2 item 5; contracts C2.3, C3.1, C3.3, C11.2; CC-17): every write John makes in
the app waits on the gateway, persisted with its due time, before it takes effect, and the device that placed it can
undo it until then.

A hold moves from `held` to `applied`, `cancelled` or `dropped`, each time by one conditional UPDATE of its row
(`WHERE hold_id = ? AND state = 'held'`), so that a cancel, a drop and the loop that applies holds as they fall due
never both win. Each move is one `hold` event (C2.1) and one audit record (`hold-place`, `hold-apply`, `hold-cancel` or
`hold-drop`), written in the transaction that makes it (§12.9). A record holds ids and codes, never text, and the record
of a move that a request made keeps the request's signature.

- `tick` applies each hold due, in due order: the hold is marked `applied` before its op's applier
  (`api.writes.HOLD_APPLIERS`) is awaited, so that it is never applied twice. An applier that raises is logged by its
  class name alone, and the items it left `held` or `sending` become `uncertain`, with that receipt: whether the write
  took effect is unknown, so it is never tried again (§4.7). A hold whose device has been revoked by then is dropped
  instead, `Not sent`: a revocation voids the device's writes (C3.6, §13.8).
- `cancel` undoes a hold for the device that placed it (C3.3).
- `drop_for_target` drops the holds on an item that resolved on outside evidence during its hold, as the engine's
  listener (`attach`), saying why by the winner's line of C11.1 (§6.8). `drop_pending_at_start` drops every hold still
  pending when the gateway starts, as `Not sent: gateway restarted`, so that a hold that fell due while the gateway was
  down is settled from the store and never applied by guess (C3.1, UX-16).

A cancel or a drop returns each item the hold names to its run of the stream only while the item is still `held`, so
that one the engine has closed meanwhile stays closed; after a restart, with the reason `not_sent_restart`. The answer
the hold carries takes the receipt `cancelled`, or `dropped` with the drop's code (`resolved`, `restart` or `revoked`)
and text, on its row of `answers` and on its item, and a drop's reason is that same code and text. A write that appends
an event wakes the event streams (`Bus.notify`).
"""
import asyncio
import contextlib
import copy
import json
import sqlite3
from typing import TYPE_CHECKING

from agent_inbox.api.writes import apply_hold
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.ids import new_uuid
from agent_inbox.lifecycle import close, reopen
from agent_inbox.logrule import log_event
from agent_inbox.pairing import roster
from agent_inbox.store import append_event, get_item, head_seq, items_by_ids, put_item, txn
from agent_inbox.vocab import RECEIPTS, GatewayError, already_answered_line

if TYPE_CHECKING:  # the engine takes a context, so its module is imported here only for the annotation
    from agent_inbox.engine import Engine

HOLD_MS_MOST = 10_000  # C3.1: `hold_ms` is an integer from 0 to 10,000, the 0-to-5 s setting doubled under VoiceOver
OPS = ("answer", "reply", "more", "drop", "read", "unread", "read-batch", "message", "resend", "done", "digest",
       "undo-decision")  # C2.3
POLL_S = 0.25  # `run` looks for holds due this often, so a hold takes effect at most this long after its due time
_IN_FLIGHT = ("held", "sending")  # the states of an item, and of a receipt, whose write is still on its way
_NOT_SENT = RECEIPTS[("refused", "not_sent")]  # C11.2's and C11.5's plain "Not sent"
_RESTARTED = RECEIPTS[("dropped", "restart")]  # "Not sent: gateway restarted"
_UNCERTAIN = RECEIPTS[("uncertain", None)]  # "Uncertain: check the session"


class Holds:
    """The holds in the context's store: placed by the writes, applied as they fall due (`tick`, `run`), cancelled by
    the device that placed them, and dropped on outside evidence, at a restart, or for a revoked device."""

    def __init__(self, ctx: Context) -> None:
        self.ctx = ctx

    def attach(self, engine: Engine) -> None:
        """Hear `engine`: each item that it takes out of `open`, `held` or `sending` on outside evidence drops the holds
        on that item (`drop_for_target`), with the winner the engine names, at the clock's time, since a listener is
        told none."""
        def heard(item_id: str, winner: dict | None) -> None:
            self.drop_for_target(item_id, winner, self.ctx.clock.now())
        engine.listeners.append(heard)

    def place(self, device_id: str, op: str, target: str, hold_ms: int, now: float, *, answer_id: str | None = None,
              targets: list[str] | None = None, request_sig: dict | None = None) -> dict:
        """A new hold on `device_id`'s write `op` to `target`, an item or a chat id, and to `targets` for a batch, due
        `hold_ms` after `now`: C2.3's Hold, persisted with its due time and announced. `answer_id` is the id the write
        was accepted under, whose receipt a cancel or a drop sets; `request_sig` is the signature of the request that
        placed it, which its record keeps. A hold of 0 is due at once (C3.1). A `hold_ms` that is not an integer from
        0 to 10,000 is `invalid_hold`, and nothing is placed; an op outside C2.3's is a ValueError."""
        if isinstance(hold_ms, bool) or not isinstance(hold_ms, int) or not 0 <= hold_ms <= HOLD_MS_MOST:
            raise GatewayError("invalid_hold")
        if op not in OPS:
            raise ValueError(f"a hold's op is one of C2.3's, not {op!r}")
        hold_id, db = new_uuid(), self.ctx.db
        with txn(db):
            db.execute("INSERT INTO holds (hold_id, device_id, op, target, targets, state, due_at, answer_id, reason, "
                       "created_at) VALUES (?, ?, ?, ?, ?, 'held', ?, ?, NULL, ?)",
                       (hold_id, device_id, op, target, None if targets is None else json.dumps(list(targets)),
                        now + hold_ms / 1000, answer_id, now))
            row = self._row(hold_id)
            hold = self._announce(row, now)
            self._record("hold-place", row, now, request_sig=request_sig, verdict="accepted")
        self.ctx.bus.notify()
        return hold

    def cancel(self, hold_id: str, device_id: str, now: float, *, request_sig: dict | None = None) -> dict:
        """Undo the hold `hold_id` for `device_id`, the device that placed it, while it is held, and return C3.3's body,
        `{"hold_id", "state": "cancelled", "op", "target"}`: its items back in the stream and its answer's receipt
        `cancelled`, which has no line (C11.2: the strip closes). A hold cancelled already answers the same body again
        and changes nothing. An unknown hold, or another device's, is `hold_not_found`, and so is one the gateway
        dropped, which never took effect and leaves nothing to undo; one that has taken effect is `hold_applied`. The
        record of a cancel, a repeat's included, names the verdict `accepted` and keeps `request_sig`; a refusal is its
        caller's to record."""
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
                self._release(row, _receipt("cancelled", None, None, now), now)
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
        as `Not sent: already answered in the pane (B)`; or `Not sent` alone, for no winner or one that C11.1 has no
        line for. The engine tells of every item it closes, and most have no hold: for those, nothing takes the store's
        write lock."""
        db = self.ctx.db
        if not self._pending("AND target = ?", (target,)):
            return []
        with txn(db):
            text = self._resolved(winner, target)
            dropped = [hold for hold_id in self._pending("AND target = ?", (target,))
                       if (hold := self._drop(hold_id, "resolved", text, now)) is not None]
        if dropped:
            self.ctx.bus.notify()
        return dropped

    def drop_pending_at_start(self, now: float) -> int:
        """Drop every hold still pending, whatever its due time, as `Not sent: gateway restarted` (code `restart`), and
        return how many: the gateway's first act at a start, before any hold is applied. The items still held come
        back to the stream with the reason `not_sent_restart` (C1.5, UX-16). All go in one transaction, so a start that
        cannot settle every hold settles none."""
        with txn(self.ctx.db):
            dropped = [hold_id for hold_id in self._pending()
                       if self._drop(hold_id, "restart", _RESTARTED, now, restart=True) is not None]
        if dropped:
            self.ctx.bus.notify()
        return len(dropped)

    async def tick(self, now: float) -> list[dict]:
        """Apply every hold due at `now`, in due order, each marked `applied` before its applier is awaited (`_begin`,
        `_apply`), and return them as their appliers got them: C2.3's Hold with the `answer_id` it was placed under. A
        hold that another tick, a cancel or a drop has moved meanwhile is passed over."""
        applied = []
        for hold_id in self._pending("AND due_at <= ?", (now,)):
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
        order by the executors' locks (§12.2 item 5). A tick that fails is logged, and the next look tries again."""
        running: set[asyncio.Task] = set()
        while not stop.is_set():
            task = asyncio.create_task(self._tick_logged(self.ctx.clock.now()))
            running.add(task)
            task.add_done_callback(running.discard)
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), POLL_S)
        if running:
            await asyncio.wait(running)

    async def _tick_logged(self, now: float) -> None:
        """`tick` for `run`, a failure logged by its class name alone."""
        try:
            await self.tick(now)
        except Exception as error:
            log_event("holds.tick_failed", error=type(error).__name__.lower())

    def _begin(self, hold_id: str, now: float) -> dict | None:
        """Mark the hold `hold_id` applied at `now`, if it is still pending, and return it as its applier gets it; None
        otherwise. A hold whose device has been revoked since it was placed is dropped instead, `Not sent` (code
        `revoked`), and None returned."""
        db = self.ctx.db
        with txn(db):
            row = self._row(hold_id)
            if row is None or row["state"] != "held":
                return None
            if self._revoked(row["device_id"]):
                self._drop(hold_id, "revoked", _NOT_SENT, now)
                hold = None
            elif not self._take(hold_id, "applied"):
                return None
            else:
                row = self._row(hold_id)
                hold = {**self._announce(row, now), "answer_id": row["answer_id"]}
                self._record("hold-apply", row, now)
        self.ctx.bus.notify()
        return hold

    async def _apply(self, hold: dict) -> None:
        """Await `hold`'s applier. One that raises is logged by its class name alone, since what it says may quote a
        session, and leaves the write's outcome unknown: the hold's items it left `held` or `sending` become
        `uncertain`, with that receipt, and so does its answer's row while its receipt is still `held` or `sending`
        (`_uncertain`). It is never tried again. An op with no applier is handled the same way (`apply_hold`'s
        KeyError), although nothing ran. The event streams are woken once the applier has written anything."""
        head = head_seq(self.ctx.db)
        try:
            await apply_hold(self.ctx, hold)
        except Exception as error:
            log_event("holds.apply_failed", hold=hold["hold_id"], op=hold["op"], error=type(error).__name__.lower())
            self._uncertain(hold, self.ctx.clock.now())
        finally:
            if head_seq(self.ctx.db) != head:
                self.ctx.bus.notify()

    def _uncertain(self, hold: dict, now: float) -> None:
        """After a failed applier, at `now`: each item of `hold` still `held` or `sending` in state `uncertain`, which
        keeps it in its run with a Check badge (C1.4), its answer's receipt `uncertain` on the item and on the answer's
        row while that is unsettled. An item the applier settled before it failed is left as it is."""
        receipt = _receipt("uncertain", None, _UNCERTAIN, now)
        db = self.ctx.db
        with txn(db):
            for item in items_by_ids(db, [hold["target"], *(hold["targets"] or ())]):
                if item["state"] in _IN_FLIGHT:
                    out = close(item, "uncertain", "uncertain", now, self.ctx.cfg.tz)
                    put_item(db, _with_receipt(out, hold["device_id"], hold["answer_id"], receipt), now,
                             self.ctx.tag_key)
            self._answer_receipt(hold["device_id"], hold["answer_id"], receipt, unsettled_only=True)

    def _drop(self, hold_id: str, code: str, text: str, now: float, *, restart: bool = False) -> dict | None:
        """Drop the hold `hold_id`, if it is still pending, in the caller's transaction, and return it as dropped, its
        reason `{code, text, at}`: its items and its answer as `_release` leaves them, the answer's receipt `dropped`
        with the same code and text. None for a hold no longer pending."""
        reason = {"code": code, "text": text, "at": ts(now)}
        if not self._take(hold_id, "dropped", reason):
            return None
        row = self._row(hold_id)
        self._release(row, {"state": "dropped", **reason}, now, restart=restart)
        hold = self._announce(row, now)
        self._record("hold-drop", row, now, code=code)
        return hold

    def _release(self, row: sqlite3.Row, receipt: dict, now: float, *, restart: bool = False) -> None:
        """After a cancel or a drop, in the caller's transaction: each item that the hold in `row` names back in its run
        of the stream while it is still `held`, after a restart with the reason `not_sent_restart`, which `reopen`
        leaves to its caller (the ruling S2130-11); and the hold's answer given `receipt`, on its item and on its row of
        `answers`."""
        db = self.ctx.db
        for item in items_by_ids(db, [row["target"], *(_targets(row) or ())]):
            out = item
            if item["state"] == "held":
                out = reopen(item)
                if restart:
                    out = close(out, "open", "not_sent_restart", now, self.ctx.cfg.tz)
            out = _with_receipt(out, row["device_id"], row["answer_id"], receipt)
            if out is not item:
                put_item(db, out, now, self.ctx.tag_key)
        self._answer_receipt(row["device_id"], row["answer_id"], receipt)

    def _answer_receipt(self, device_id: str, answer_id: str | None, receipt: dict, *,
                        unsettled_only: bool = False) -> None:
        """Give the answer `answer_id` of `device_id` `receipt` on its row of `answers`, if it has one, with the
        receipt's state in the row's `state`; with `unsettled_only`, only while the row's receipt is `held` or
        `sending`."""
        if answer_id is None:
            return
        unsettled = " AND json_extract(receipt, '$.state') IN ('held', 'sending')" if unsettled_only else ""
        self.ctx.db.execute(
            f"UPDATE answers SET state = ?, receipt = ? WHERE device_id = ? AND answer_id = ?{unsettled}",
            (receipt["state"], json.dumps(receipt, ensure_ascii=False), device_id, answer_id))

    def _resolved(self, winner: dict | None, target: str) -> str:
        """The text of a drop on `target`, which resolved during its hold with `winner` (`drop_for_target`)."""
        if not isinstance(winner, dict):
            return _NOT_SENT
        item = get_item(self.ctx.db, target)
        names = {device["device_id"]: device["name"] for device in roster(self.ctx.db)}
        try:
            said = already_answered_line(winner, names, self.ctx.cfg.tz, default=winner.get("default"),
                                         positron=True if item is None else item["positron"])
        except (KeyError, TypeError, ValueError):  # a `by` outside C1.2's, or a winner whose line cannot be printed
            return _NOT_SENT
        return f"{_NOT_SENT}: {said[:1].lower()}{said[1:].removesuffix('.')}"

    def _take(self, hold_id: str, state: str, reason: dict | None = None) -> bool:
        """Move the hold `hold_id` from `held` to `state`, with `reason`, by the one conditional UPDATE that every move
        makes, and say whether this call moved it: a hold that another call moved first stays as it left it."""
        cursor = self.ctx.db.execute(
            "UPDATE holds SET state = ?, reason = ? WHERE hold_id = ? AND state = 'held'",
            (state, None if reason is None else json.dumps(reason, ensure_ascii=False), hold_id))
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
        return any(device["device_id"] == device_id and device["state"] == "revoked" for device in roster(self.ctx.db))


def _hold_json(row: sqlite3.Row) -> dict:
    """A row of `holds` as C2.3's Hold, every key in C2.3's order."""
    return {"hold_id": row["hold_id"], "device_id": row["device_id"], "op": row["op"], "target": row["target"],
            "targets": _targets(row), "state": row["state"], "due_at": ts(row["due_at"]),
            "reason": None if row["reason"] is None else json.loads(row["reason"])}


def _targets(row: sqlite3.Row) -> list[str] | None:
    return None if row["targets"] is None else json.loads(row["targets"])


def _receipt(state: str, code: str | None, text: str | None, now: float) -> dict:
    """A receipt of C1.2: `{state, code, text, at}`."""
    return {"state": state, "code": code, "text": text, "at": ts(now)}


def _with_receipt(item: dict, device_id: str, answer_id: str | None, receipt: dict) -> dict:
    """`item` with `receipt` as its answer's, as a copy, when its answer is the one `device_id` gave under `answer_id`;
    else `item` itself."""
    answer = item["answer"]
    if answer_id is None or answer is None or (answer.get("device_id"), answer.get("answer_id")) != (device_id,
                                                                                                     answer_id):
        return item
    out = copy.deepcopy(item)
    out["answer"]["receipt"] = dict(receipt)
    return out
