"""John's Reply to a session's own question (design §6.9; contracts C3.3, C8.19, C8.25): one line of his, typed into the
question's box by the gateway itself once its hold falls due.

`POST /v1/items/{item_id}/reply` (`accept_reply`) takes `{"message_id", "text", "display_digest", "hold_ms"}` through
C3.3's checks, the first failure its refusal, in this order: the body's shape and `hold_ms`; the switches, as an
answer's (`writes._check_switches`); idempotency, by the device and the `message_id` over the item, the text and the
digest (C3.1, CC-18), a replay answering 202 with its current receipt; the item, `not_found`, and one held, claimed or
decided, `already_answered` with the winner; its `escapes.reply`, `not_answerable` for one that is null or disabled,
whatever its via, then `use_answer_bar` for one enabled via `steward-condition`, since a steward's condition travels
on the answer call (CC-19), and `not_answerable` for any other via but `native-text` (C8.19);
the display digest, `item_changed`, which counts toward the breaker (§13.9); the text, one line of 1 to 500
characters and not the row's own placeholder (`_own_line`: `empty_text`, `text_too_long`, `one_line`,
`placeholder_text`; for his own response to a message's suggested replies the text as a chat message's is held,
`sanitize.outbound`), for the item of a call that pi-warden held, whose Reply is typed into Pi's composer, a text
that the composer would run as a command, `command_reply` (C8.25), and for a question of a steward's own
session the steward's grammar (`_check_steward`: `use_answer_bar`, `confirm_control`); and last the device's rate, a
typed operation. What the checks read of the item's owner is read off the event loop before them, and nothing is
awaited from the first check that reads the store to the write, as for an answer.

Accepted, in one transaction: the hold, op `reply`; the item `held`, its answer the Reply's, by its path `text`, its
choice the number of the row after the question's last option, its text
the line as it will be typed, and `given_at` the time of acceptance, since a Reply never comes from the outbox; the
Reply's row of `answers`, bound to its tuple, with its receipt and the request's signature; and the `reply` record,
which holds ids and never the text (§12.9).

The Reply's applier (`HOLD_APPLIERS["reply"]`) sets the item `sending`, C11.4's `Sending`, before anything is awaited,
and then types the line into the question's box (`executors.native.send_native_answer`; C8.19), which writes the
outcome. A Reply whose item no longer holds it is sent nothing (`NOT_SENT`), as an answer's applier does.

A Reply and a Chat typed into a router card's menu, by the approved copy (R6, R8), went with the rest of the card's
answers (CC-271).

This module imports what it takes from `writes` at its top and nothing from `chats`; `writes` imports it only inside
its handlers, and `server` imports it beside both, so that its appliers are registered at startup (`APPLIER_MODULES`).
"""
import copy
import json
import sqlite3

from aiohttp import web

from agent_inbox import ids, redelivery
from agent_inbox.api.app import request_sig
from agent_inbox.api.writes import (_DIGEST, _again, _already_answered, _check_switches, _evidence, _fixture_cause,
                                    _hold_body, _hold_ms, _row_of, _sending, _taken, bind_write,
                                    binding_sha256, held_to_its_first_record, replay_bound)
from agent_inbox.appliers import HOLD_APPLIERS, NOT_SENT, Applier, NotSent
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.executors.conductor import (conductor_of)
from agent_inbox.executors.native import send_native_answer
from agent_inbox.grammar import check_steward_text
from agent_inbox.lifecycle import stream_of
from agent_inbox.logrule import log_event
from agent_inbox.receipts import holds_answer, line_receipt, new_receipt, record_receipt
from agent_inbox.piasks import is_native
from agent_inbox.sanitize import exact_line, looks_like_command, outbound, reads_as_empty
from agent_inbox.shape.piask import NATIVE_TEXT
from agent_inbox.shape.suggestedask import is_suggested
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import HELD_UNTITLED, SENDING_LINE, GatewayError, line, not_answerable

async def accept_reply(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict,
                       noted: dict) -> dict:
    """C3.3's Reply to `item_id`: its checks in their order, then its acceptance or its replay, C3.1's 202 body with the
    `message_id` and the Reply's receipt. The owner's evidence is read first, off the event
    loop; from the switches on nothing is awaited. The binding tuple's hash is `noted` as soon as the body is read in
    its form, for the record of whatever refuses the Reply after (`api.app._refusal_recorded`), and an id that
    `answers` holds no row for is held to the first record that names it, where a replay is held to its row
    (`writes.held_to_its_first_record`; C3.1)."""
    message_id, text, digest, hold_ms = _reply_given(body)
    binding = noted["binding_sha256"] = binding_sha256(item_id, text, digest)
    row, files = await _evidence(ctx, item_id)
    now = ctx.clock.now()
    item = get_item(ctx.db, item_id)
    _check_switches(ctx, item_id, item, now)
    bound = ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?",
                           (device_id, message_id)).fetchone()
    if bound is not None:
        return _replay(ctx, request, bound, binding, now)
    held_to_its_first_record(ctx.db, device_id, message_id, "reply", binding)
    if item is None:
        raise GatewayError("not_found")
    row = _row_of(item, row)
    if _taken(item, row, files, now):
        raise _already_answered(ctx.db, item, row, files, now)
    escape = item["escapes"]["reply"] or {}
    if not escape.get("enabled"):
        raise not_answerable(item)
    if escape.get("via") == "steward-condition":
        raise GatewayError("use_answer_bar")
    if escape.get("via") != NATIVE_TEXT or not is_native(item):  # typed by the gateway itself (C8.19)
        raise not_answerable(item)
    if digest != item["display_digest"]:
        ctx.switches.note_digest_mismatch(now)
        raise GatewayError("item_changed")
    if is_suggested(item):  # a message into its session, by a chat message's own rule (C8.9)
        sent = outbound(text)
    else:
        sent = _own_line(text)
    if (is_hold(item) or is_suggested(item)) and looks_like_command(sent):
        # A hold's Reply is a message into Pi's composer (C8.25), which runs such a line as a command: refused
        # here, with his text still in the sheet, and never taken only to be found undeliverable; and so is his own
        # response to a message's suggested replies (CC-234), which goes into its session's composer as a message
        raise GatewayError("command_reply")
    _check_steward(ctx, item, sent)
    # The row that the text goes into: the one after its last option, which its box is read for before a key (C8.19).
    choice = str(len(item["options"]) + 1)
    ctx.switches.take_typed(device_id, False, now)
    return _accept(ctx, request, device_id, item, message_id, sent, choice, hold_ms, binding, now)


def _own_line(text: str) -> str:
    """The one line of a Reply that the gateway itself types into a session's own question (C8.19): `text` as John
    wrote it, 1 to 500 characters, or its refusal (`sanitize.exact_line`: `empty_text`, `text_too_long`,
    `one_line`, and `unseen_text` or `secret_text` for a text that the sanitizer would alter, which is never
    typed altered); and `placeholder_text` for the row's own placeholder, which a look could not tell from an
    empty row."""
    line = exact_line(text)
    if reads_as_empty("text", line):
        raise GatewayError("placeholder_text")
    return line


def steward_of(ctx: Context, session_id: str | None, chat: dict | None = None) -> tuple[str, str | None] | None:
    """The steward whose own session `session_id` is, and its topic where the chat knows it, by the union of what
    names one, so that the check of text bound for a steward fails closed (design §7.4 step 6, SEC-1): the `asker` of
    `chat`, the session's chat as a call read or made it, else the one the store holds, by its `steward`, or by a
    `conductor` of a steward's form (`ids.STEWARD`), as a chat made before its steward was known carries it; else the
    catalog's row of the session, by the one evidence rule (`executors.conductor.conductor_of`). None for a session
    that none of them names a steward's, and for no session."""
    if session_id is None:
        return None
    asker = (chat or get_item(ctx.db, f"chat:{session_id}") or {}).get("asker") or {}
    listed = conductor_of(ctx, session_id)
    for name in (asker.get("steward"), asker.get("conductor"), None if listed is None else listed[0]):
        if isinstance(name, str) and ids.STEWARD.fullmatch(name):
            return name, asker.get("topic")
    return None


def _check_steward(ctx: Context, item: dict, text: str) -> None:
    """C3.3's check of a Reply's `text`, as it will be typed, where the item's session is a
    steward's own (`steward_of`): the steward's grammar, as a message to its chat takes it
    (`grammar.check_steward_text`), `use_answer_bar` for a line in its answer grammar and `confirm_control` for a
    control, which this call cannot confirm, its body having no `confirm`: a control goes by the steward's chat."""
    bound = steward_of(ctx, item["asker"]["session_id"])
    if bound is not None:
        check_steward_text(text, None, steward=bound[0], topic=bound[1], tz=ctx.cfg.tz)


def _reply_given(body: dict) -> tuple[str, str, str, int]:
    """C3.3's body of a Reply: `message_id` a lowercase UUID v4, `text` text and `display_digest` of C5.1's form, else
    `malformed`; then `hold_ms` (`writes._hold_ms`). A key the body lacks reads as null (CC-3)."""
    message_id, text, digest = body.get("message_id"), body.get("text"), body.get("display_digest")
    if not (isinstance(message_id, str) and ids.UUID4.fullmatch(message_id) and isinstance(text, str)
            and isinstance(digest, str) and _DIGEST.fullmatch(digest)):
        raise GatewayError("malformed")
    return message_id, text, digest, _hold_ms(body)


def _replay(ctx: Context, request: web.Request, bound: sqlite3.Row, binding: str, now: float) -> dict:
    """The Reply the device bound already under this `message_id` (C3.1, CC-18), replayed (`writes.replay_bound`):
    C3.1's body with `replayed` and the Reply's current receipt, as its row of `answers` holds it; another tuple, or an
    id bound to another op, `idempotency_mismatch`."""
    due_at = replay_bound(ctx, request, bound, "reply", binding, now, message_id=bound["answer_id"],
                          hold_id=bound["hold_id"])
    return _accepted(bound["hold_id"], due_at, bound["target"], bound["answer_id"], json.loads(bound["receipt"]),
                     replayed=True)


def _accept(ctx: Context, request: web.Request, device_id: str, item: dict, message_id: str, text: str,
            choice: str, hold_ms: int, binding: str, now: float) -> dict:
    """The Reply accepted, in one transaction (§12.9): its hold, op `reply`, due `hold_ms` from now; the item `held`
    with the Reply as its answer and its `held` receipt (`held_receipt`); the Reply's row of `answers`, bound to its
    tuple, with the receipt, the request's signature and what its applier reads beside the item; and the `reply`
    record, with ids alone. C3.1's 202 body."""
    sig, db = request_sig(request), ctx.db
    with txn(db):
        hold = ctx.holds.place(device_id, "reply", item["id"], hold_ms, now, answer_id=message_id, request_sig=sig)
        receipt = held_receipt(item, now, ctx.cfg.tz)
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


def held_receipt(item: dict, now: float, tz: str) -> dict:
    """C11.2's `held` receipt of a Reply (`reply`): `Replied · {title} · Undo`; for a Positron item, and for one whose
    asker shows no title, the line
    without its title (`vocab.HELD_UNTITLED`; C1.6), so that no stored or pushed receipt names a Positron title."""
    title = item["asker"]["title"]
    if item["positron"] or title is None:
        return new_receipt("held", "reply", line(HELD_UNTITLED["reply"], tz), now)
    return line_receipt("held", "reply", now, tz, title=title)


def _held(item: dict, device_id: str, message_id: str, text: str, choice: str, hold: dict, receipt: dict,
          now: float) -> dict:
    """`item` held with the Reply (C1.2, C1.4), as a copy: out of the stream while the undo strip
    shows, with no reason, and its answer the Reply's, by the app, its path `text`, given at the gateway's
    acceptance."""
    out = copy.deepcopy(item)
    out.update(state="held", reason=None, answer={
        "answer_id": message_id, "by": "app", "device_id": device_id, "via": None, "path": "text", "choice": choice,
        "choices": None, "condition": None, "text": text, "given_at": ts(now), "hold_id": hold["hold_id"],
        "due_at": hold["due_at"],
        "receipt": receipt, "decision": None})
    out["stream"] = stream_of(out)
    return out


async def _apply_reply(ctx: Context, hold: dict, *, state: str = "held") -> NotSent | None:
    """`HOLD_APPLIERS["reply"]`: the Reply typed into its question's box once its hold falls due (C3.3, C8.19). Before
    anything is awaited, in one transaction, the item that still holds the Reply in its hold is set `sending`, with
    C11.4's `Sending` on the item and on the Reply's row, and the event streams are woken; then the native executor
    types the line and writes the outcome. A Reply whose item no longer holds it, as when the engine closed the item
    before a hold of 0 took effect, is sent nothing (`NOT_SENT`). One to a session whose answers are paused
    (§13.9) is kept for another try, as an answer is (C8.21); and so is, on the development gateway alone, one to a
    fixture session that its fleet holds answers back from, for the cause the fleet names (C4.6)."""
    db, now = ctx.db, ctx.clock.now()
    device_id, message_id = hold["device_id"], hold["answer_id"]
    with txn(db):
        item = get_item(db, hold["target"])
        if item is None or item["state"] != state or not holds_answer(item, device_id, message_id):
            log_event("reply.not_sent", target=hold["target"], message=message_id, cause="not_held")
            return NOT_SENT
        session_id = item["asker"]["session_id"]
        cause = ("target_paused" if session_id is not None and ctx.switches.target_paused(session_id, now)
                 else _fixture_cause(ctx, session_id))
        if cause is not None:
            log_event("reply.not_sent", target=hold["target"], message=message_id, cause=cause)
            redelivery.keep(ctx, item, {"device_id": device_id, "answer_id": message_id,
                                        "hold_id": hold["hold_id"]}, cause, now)
            ctx.bus.notify()
            return None
        receipt = new_receipt("sending", None, SENDING_LINE, now)
        item = put_item(db, _sending(item, receipt), now, ctx.tag_key)
        record_receipt(db, device_id, message_id, receipt)
    ctx.bus.notify()
    answer = item["answer"]
    await send_native_answer(ctx, item, {"device_id": device_id, "answer_id": message_id, "choice": answer["choice"],
                                         "text": answer["text"], "given_at": answer["given_at"]})
    return None


HOLD_APPLIERS["reply"] = Applier(_apply_reply)
redelivery.SENDERS["reply"] = _again(_apply_reply)  # John's own words for a question's box, kept and tried again
