"""The app's dialog with a session through its menu (design §6.9; contracts C3.3, C8.8, CC-50): John's Reply, typed into
a Claude menu's "Type something." row by R6 once its hold falls due.

`POST /v1/items/{item_id}/reply` (`accept_reply`) takes `{"message_id", "text", "display_digest", "hold_ms"}` through
C3.3's checks, the first failure its refusal, in this order: the body's shape and `hold_ms`; the switches, as an
answer's (`writes._check_switches`); idempotency, by the device and the `message_id` over the item, the text and the
digest (C3.1, CC-18), a replay answering 202 with its current receipt; the item, `not_found`, and one held, claimed or
decided, `already_answered` with the winner; its `escapes.reply`, `use_answer_bar` via `steward-condition`, since a
steward's condition travels on the answer call (CC-19), else `not_answerable` unless it is enabled via `router-text`;
the display digest, `item_changed`, which counts toward the breaker (§13.9); the text, one line of 1 to 2,000
characters (`sanitize.one_line`: `empty_text`, `text_too_long`, `one_line`); and last the device's rate, a typed
operation. What the checks read of the router, the card's row, is read off the event loop before them, and nothing is
awaited from the first check that reads the store to the write, as for an answer.

Accepted, in one transaction: the hold, op `reply`; the item `held`, its answer the Reply's, by its path `text`, its
choice the "Type something." row's number as the router row's snapshot marks it now (C8.1's `escapes.text`), its text
the line as it will be typed, and `given_at` the time of acceptance, since a Reply never comes from the outbox; the
Reply's row of `answers`, bound to its tuple, with its receipt and the request's signature; and the `reply` record,
which holds ids and never the text (§12.9).

The Reply's applier (`HOLD_APPLIERS["reply"]`) sets the item `sending`, C11.4's `Sending`, before anything is awaited,
and then carries the text to the router as R6's op `text` (`executors.router.send_router_op`), which writes the outcome
(C8.8): `recorded` closes the item `answered`, `Answered (text)`, and a draft that did not verify puts it back `open` in
its run. A Reply whose item no longer holds it is sent nothing (`NOT_SENT`), as an answer's applier does.

This module imports what it takes from `writes` at its top and nothing from `chats`; `writes` imports it only inside
its handlers, and `server` imports it beside both, so that its appliers are registered at startup (`APPLIER_MODULES`).
"""
import copy
import json
import sqlite3

from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import request_sig
from agent_inbox.api.writes import (_DIGEST, _already_answered, _check_switches, _evidence, _hold_body, _hold_ms,
                                    _paused_line, _row_of, _sending, _taken, bind_write, binding_sha256, replay_bound)
from agent_inbox.appliers import HOLD_APPLIERS, NOT_SENT, Applier, NotSent
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.executors.router import read_router_row, send_router_op
from agent_inbox.lifecycle import stream_of
from agent_inbox.logrule import log_event
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.receipts import holds_answer, line_receipt, new_receipt, record_receipt
from agent_inbox.sanitize import one_line
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import HELD_UNTITLED, SENDING_LINE, GatewayError, line


async def accept_reply(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict) -> dict:
    """C3.3's Reply to `item_id`: its checks in their order, then its acceptance or its replay, C3.1's 202 body with the
    `message_id` and the Reply's receipt. The owner's evidence and the card's router row are read first, off the event
    loop; from the switches on nothing is awaited."""
    message_id, text, digest, hold_ms = _reply_given(body)
    row, files = await _evidence(ctx, item_id)
    marked = await _marked_row(ctx, item_id, row)
    now = ctx.clock.now()
    item = get_item(ctx.db, item_id)
    _check_switches(ctx, item_id, item, now)
    binding = binding_sha256(item_id, text, digest)
    bound = ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?",
                           (device_id, message_id)).fetchone()
    if bound is not None:
        return _replay(ctx, request, bound, binding, now)
    if item is None:
        raise GatewayError("not_found")
    row = _row_of(item, row)
    if _taken(item, row, files, now):
        raise _already_answered(ctx.db, item, row, files, now)
    escape = item["escapes"]["reply"] or {}
    if escape.get("via") == "steward-condition":
        raise GatewayError("use_answer_bar")
    if not escape.get("enabled") or escape.get("via") != "router-text":
        raise GatewayError("not_answerable")
    if digest != item["display_digest"]:
        ctx.switches.note_digest_mismatch(now)
        raise GatewayError("item_changed")
    sent = one_line(text)
    ctx.switches.take_typed(device_id, False, now)
    return _accept(ctx, request, device_id, item, message_id, sent, _text_row(item, marked), hold_ms, binding, now)


def _reply_given(body: dict) -> tuple[str, str, str, int]:
    """C3.3's body of a Reply: `message_id` a lowercase UUID v4, `text` text and `display_digest` of C5.1's form, else
    `malformed`; then `hold_ms` (`writes._hold_ms`). A key the body lacks reads as null (CC-3)."""
    message_id, text, digest = body.get("message_id"), body.get("text"), body.get("display_digest")
    if not (isinstance(message_id, str) and ids.UUID4.fullmatch(message_id) and isinstance(text, str)
            and isinstance(digest, str) and _DIGEST.fullmatch(digest)):
        raise GatewayError("malformed")
    return message_id, text, digest, _hold_ms(body)


async def _marked_row(ctx: Context, item_id: str, row: RouterRow | None) -> RouterRow | None:
    """The router row of the card `item_id` as it reads now, whose snapshot marks the "Type something." row (C8.1):
    the one `_evidence` read already, else read here, off the event loop; None for an item that is no card, one the
    store lacks, and a row that cannot be read."""
    if row is not None or not item_id.startswith("qna:"):
        return row
    item = get_item(ctx.db, item_id)
    return None if item is None else await read_router_row(ctx, item["native"]["router_id"])


def _text_row(item: dict, row: RouterRow | None) -> str | None:
    """The number of the row that the snapshot of the item's current router row marks as "Type something." (C8.1's
    `escapes.text`), as text, the Reply's `choice`; None where the row is not the item's current one, was not read or
    marks none. The router's own payload is made from the row it reads when the hold falls due (`op_payload`)."""
    row = _row_of(item, row)
    marks = None if row is None else row.snapshot.get("escapes")
    key = marks.get("text") if isinstance(marks, dict) else None
    return key if isinstance(key, str) else None


def _replay(ctx: Context, request: web.Request, bound: sqlite3.Row, binding: str, now: float) -> dict:
    """The Reply the device bound already under this `message_id` (C3.1, CC-18), replayed (`writes.replay_bound`):
    C3.1's body with `replayed` and the Reply's current receipt, as its row of `answers` holds it; another tuple, or an
    id bound to another op, `idempotency_mismatch`."""
    due_at = replay_bound(ctx, request, bound, "reply", binding, now, message_id=bound["answer_id"],
                          hold_id=bound["hold_id"])
    return _accepted(bound["hold_id"], due_at, bound["target"], bound["answer_id"], json.loads(bound["receipt"]),
                     replayed=True)


def _accept(ctx: Context, request: web.Request, device_id: str, item: dict, message_id: str, text: str,
            choice: str | None, hold_ms: int, binding: str, now: float) -> dict:
    """The Reply accepted, in one transaction (§12.9): its hold, op `reply`, due `hold_ms` from now; the item `held`
    with the Reply as its answer and its `held` receipt (`held_receipt`); the Reply's row of `answers`, bound to its
    tuple, with the receipt, the request's signature and what its applier reads beside the item; and the `reply`
    record, with ids alone. C3.1's 202 body."""
    sig, db = request_sig(request), ctx.db
    with txn(db):
        hold = ctx.holds.place(device_id, "reply", item["id"], hold_ms, now, answer_id=message_id, request_sig=sig)
        receipt = held_receipt(item, "reply", now, ctx.cfg.tz)
        put_item(db, _held(item, device_id, message_id, text, choice, hold, receipt, now), now, ctx.tag_key)
        bind_write(db, device_id, message_id, "reply", item["id"], binding, hold["hold_id"], receipt,
                   {"choice": choice, "hold_ms": hold_ms}, sig, now)
        append_audit(db, audit_body("reply", now, request_sig=sig, device_id=device_id, message_id=message_id,
                                    target=item["id"], hold_id=hold["hold_id"], verdict="accepted", replayed=False),
                     now)
    ctx.bus.notify()
    return _accepted(hold["hold_id"], hold["due_at"], item["id"], message_id, receipt, replayed=False)


def _accepted(hold_id: str, due_at: str | None, target: str, message_id: str, receipt: dict, *,
              replayed: bool) -> dict:
    """C3.1's 202 body of a Reply, every key in its order, with its receipt (C3.3)."""
    return {**_hold_body(hold_id, due_at, "reply", target, message_id=message_id, replayed=replayed),
            "receipt": receipt}


def held_receipt(item: dict, code: str, now: float, tz: str) -> dict:
    """C11.2's `held` receipt of a Reply, a held Chat or a No, then chat (`code` `reply`, `chat` or `no_then_chat`):
    `Replied · {title} · Undo` and its kin; for a Positron item, and for one whose asker shows no title, the line
    without its title (`vocab.HELD_UNTITLED`; C1.6), so that no stored or pushed receipt names a Positron title."""
    title = item["asker"]["title"]
    if item["positron"] or title is None:
        return new_receipt("held", code, line(HELD_UNTITLED[code], tz), now)
    return line_receipt("held", code, now, tz, title=title)


def _held(item: dict, device_id: str, message_id: str, text: str, choice: str | None, hold: dict, receipt: dict,
          now: float) -> dict:
    """`item` held with the Reply (C1.2, C1.4), as a copy: out of the stream while the undo strip shows, with no
    reason, and its answer the Reply's, by the app, its path `text`, given at the gateway's acceptance."""
    out = copy.deepcopy(item)
    out.update(state="held", reason=None, answer={
        "answer_id": message_id, "by": "app", "device_id": device_id, "via": None, "path": "text", "choice": choice,
        "condition": None, "text": text, "given_at": ts(now), "hold_id": hold["hold_id"], "due_at": hold["due_at"],
        "receipt": receipt, "decision": None})
    out["stream"] = stream_of(out)
    return out


async def _apply_reply(ctx: Context, hold: dict) -> NotSent | None:
    """`HOLD_APPLIERS["reply"]`: the Reply carried to R6 once its hold falls due (C3.3, C8.8). Before anything is
    awaited, in one transaction, the item that still holds the Reply in its hold is set `sending`, with C11.4's
    `Sending` on the item and on the Reply's row, and the event streams are woken; then the router is called with op
    `text`, the row's number, John's line and the request's signature, and writes the outcome. A Reply whose item no
    longer holds it, as when the engine closed the item before a hold of 0 took effect, is sent nothing (`NOT_SENT`),
    as is one to a session whose answers were paused after the router refused them while the hold waited (§13.9),
    its drop's line the pause's."""
    db, now = ctx.db, ctx.clock.now()
    device_id, message_id = hold["device_id"], hold["answer_id"]
    with txn(db):
        stored = db.execute("SELECT signature FROM answers WHERE device_id = ? AND answer_id = ?",
                            (device_id, message_id)).fetchone()
        item = get_item(db, hold["target"])
        if stored is None or item is None or item["state"] != "held" or not holds_answer(item, device_id, message_id):
            log_event("reply.not_sent", target=hold["target"], message=message_id, cause="not_held")
            return NOT_SENT
        session_id = item["asker"]["session_id"]
        if session_id is not None and ctx.switches.target_paused(session_id, now):
            log_event("reply.not_sent", target=hold["target"], message=message_id, cause="target_paused")
            return NotSent(_paused_line(ctx, item, session_id))
        receipt = new_receipt("sending", None, SENDING_LINE, now)
        item = put_item(db, _sending(item, receipt), now, ctx.tag_key)
        record_receipt(db, device_id, message_id, receipt)
    ctx.bus.notify()
    answer = item["answer"]
    await send_router_op(ctx, item, {"op": "text", "answer_id": message_id, "device_id": device_id, "path": "text",
                                     "choice": answer["choice"], "body": answer["text"],
                                     "signature": json.loads(stored["signature"]), "hold_id": hold["hold_id"]})
    return None


HOLD_APPLIERS["reply"] = Applier(_apply_reply)
