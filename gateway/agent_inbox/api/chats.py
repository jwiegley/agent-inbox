"""John's chat messages, Send again and Done for now (design §6.6, §7.3, §7.4, §7.6, §7.7, §12.5, §12.7; contracts C2.2,
C2.3, C3.1, C3.4, C11.4; CC-17, CC-18, CC-20): the chat calls, each held like every write John makes in the app.

`POST /v1/chats/{chat_id}/messages` (C3.4) takes John's text for a chat through its checks, the first failure its
refusal, in this order: the body's shape; the switches, the kill switch and the breaker, and for a chat whose route is
`discussion` the router copy's files and the `discussion` path (§12.7 check 3; the coordinator's rulings on Tasks 30 and
33); idempotency, by the device and the message id, bound to the chat id and the text (CC-18), a replay answering C3.1's
body again; the chat: not found, held or being sent, `already_answered`, the hold being the pending write (the
coordinator's ruling on Task 29), and one with no text path in this build, `needs_pane`: a `pane` route, a discussion
route that binds no discussion, and the conductor route until Task 34 gives it its own; the text, as it would be typed
(`sanitize.outbound`: `empty_text`, `text_too_long`), and one that starts with `!` or `/` for a Claude session without
`as_command`, `confirm_command` (§7.4), a session whose tool is unknown counting as Claude's, so that it fails closed;
and last the device's rate, so that a refused request spends no token. Accepted, in one transaction: its hold, op
`message`, on the chat; John's message, stored at once under the source key that the chat shaper gives its turn,
`turn:app:<device>:<message_id>`, so that the engine's reading of the turn takes it over and no second copy is made, its
delivery `in_hold`, its event withheld for a Positron chat (C1.6); its row of `answers`, keyed by the device and the
message id and bound to its tuple; and the `message` record, with the request's signature and the hold's id, which no
record of the hold's own names (the hold carries no answer id, so that a device's journal is never told a message id as
an answer's). The chat itself stays where it is: replying does not take it out of the stream (§7.3).

The message's applier (`HOLD_APPLIERS["message"]`) moves the message to `sending` before anything is awaited, and hands
it to its route's executor, the discussion route's being R2's (`executors.discussion.submit_turn`), which writes the
outcome, and drops the hold itself, applied already, when its submit told nothing and the discussion store could not be
read (`store_busy`); the conductor route's is Task 34's. The hold's `on_drop` settles a message still `in_hold` when its
hold ends without taking effect: `cancelled` on an undo, the app putting the text back in the composer, else `refused`
with the drop's line, `Not sent: gateway restarted` after a restart (C2.2, C3.1).

`POST /v1/chats/{chat_id}/messages/{message_id}/resend` (C3.4, CC-20) is Send again, for a message that a turn held
before its send keeps (§7.7). It binds the session's current conversation, which is R5's, slice 2's, so slice 1 refuses
every one, after the body's shape, the kill switch and the breaker, and the chat: `resend_needs_pane` while the
message's delivery offers Send again, else `resend_unavailable`. It binds no id and places no hold.

`POST /v1/chats/{chat_id}/done` (C3.4, §7.3) is Done for now, which lives only in the app: it types nothing, so it
takes no typed-operation token and no path's pause, only the kill switch and the breaker (§13.10). It takes a chat in
the unread stream; one held or being sent, or out of the stream already, is `already_answered`, as Mark read refuses an
item. While held, an open chat is `held`, out of the stream with the undo strip, and a chat in another state of its
run, `uncertain`, is left as it is, so that an undo leaves it so. When the hold falls due its applier closes the chat
`done_for_now`, `Done for now {time}`, while it is still held or in its run, parked while a turn of John's is
unfinished, which that turn's reply brings back once (UX-9; withdrawal's rule 5).

Every one of these calls is recorded under its op, `message`, `resend` or `done`, accepted or refused, with the
request's signature."""
import json
import sqlite3
from typing import NoReturn

from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import DEVICE, _refusal_recorded, json_body, json_response, request_sig
# The writes' own helpers, each kept in one copy there: C3.1's `hold_ms` and its 202, the binding tuple's hash, the
# item a record names, a write that holds an item out of the stream, C3.1's 409 with its winner, and a row's JSON.
from agent_inbox.api.writes import (_already_answered, _held_by_write, _hold_body, _hold_ms, _json, _named_item,
                                    binding_sha256)
from agent_inbox.appliers import HOLD_APPLIERS, Applier
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.executors.discussion import app_event, delivery, record_delivery, stored_message, submit_turn, turn_key
from agent_inbox.lifecycle import close
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.receipts import new_receipt
from agent_inbox.sanitize import looks_like_command, outbound
from agent_inbox.store import get_item, put_item, put_message, txn
from agent_inbox.vocab import DELIVERY, RECEIPTS, GatewayError

_IN_FLIGHT = ("held", "sending")  # a chat whose hold is its pending write: no other write takes it
_COMMAND_TOOLS = ("claude", None)  # composers that take `!` and `/` as commands: Claude's, and an unknown tool's
# The delivery states of John's message while its turn is unfinished (C2.2): the gateway's own before R2 has the turn,
# and those of R2's received, submitting and sent turns, whose reply is still to come (§7.3, UX-9).
_UNFINISHED = ("in_hold", "sending", "saved", "waiting", "not_picked_up", "sent")
_SENDING = DELIVERY[("sending", None)]  # "Sending"
_NOT_SENT = RECEIPTS[("refused", "not_sent")]  # C11.2's plain "Not sent"
# The executor of each route that carries John's text (C1.2's `chat.route`); Task 34 adds the conductor route's.
_ROUTES = {"discussion": submit_turn}


def routes(ctx: Context) -> list[web.RouteDef]:
    async def message(request: web.Request) -> web.Response:
        """C3.4: John's text for the chat, held for `hold_ms` (C3.1): 202 with C3.1's body and the message's id, a
        replay's included, or the first refusal of `_message`. Each is recorded as `message`, with the device, the
        message id and the chat, each where the request names one in its form."""
        device_id, chat_id = request[DEVICE]["device_id"], request.match_info["chat_id"]
        named = {"device_id": device_id, "message_id": None, "target": _named_item(chat_id)}
        with _refusal_recorded(ctx, request, "message", **named):
            body = json_body(request)
        named["message_id"] = _uuid(body.get("message_id"))
        with _refusal_recorded(ctx, request, "message", **named):
            accepted = _message(ctx, request, device_id, chat_id, body)
        return json_response(accepted, 202)

    async def resend(request: web.Request) -> NoReturn:
        """C3.4, CC-20: Send again, which slice 1 refuses (`_resend`). Each refusal is recorded as `resend`, with the
        device, the chat, the message to send again as `resend_of` and the new one's id, `resend_id`, as `message_id`,
        each where the request names one in its form."""
        device_id, chat_id, again = (request[DEVICE]["device_id"], request.match_info["chat_id"],
                                     request.match_info["message_id"])
        named = {"device_id": device_id, "message_id": None, "resend_of": _uuid(again), "target": _named_item(chat_id)}
        with _refusal_recorded(ctx, request, "resend", **named):
            body = json_body(request)
        named["message_id"] = _uuid(body.get("resend_id"))
        with _refusal_recorded(ctx, request, "resend", **named):
            _resend(ctx, chat_id, again, body)

    async def done(request: web.Request) -> web.Response:
        """C3.4: Done for now, held for `hold_ms`: 202 with C3.1's body, or the first refusal of `_done`. Each is
        recorded as `done`, with the device and the chat, where the request names it in its form."""
        device_id, chat_id = request[DEVICE]["device_id"], request.match_info["chat_id"]
        with _refusal_recorded(ctx, request, "done", device_id=device_id, target=_named_item(chat_id)):
            accepted = _done(ctx, request, device_id, chat_id, json_body(request))
        return json_response(accepted, 202)

    return [web.post("/v1/chats/{chat_id}/messages", message),
            web.post("/v1/chats/{chat_id}/messages/{message_id}/resend", resend),
            web.post("/v1/chats/{chat_id}/done", done)]


def _uuid(value: object) -> str | None:
    """`value` when it is a lowercase UUID v4 (C0.5), the form of a message id and a resend id; else None."""
    return value if isinstance(value, str) and ids.UUID4.fullmatch(value) else None


def _chat(ctx: Context, chat_id: str) -> dict | None:
    """The chat that `chat_id` names, whole; None for an id that names no stored chat, or an item that is none."""
    item = get_item(ctx.db, chat_id) if chat_id.startswith("chat:") else None
    return item if item is not None and item["chat"] is not None else None


# John's message (C3.4, §7.4).

def _message(ctx: Context, request: web.Request, device_id: str, chat_id: str, body: dict) -> dict:
    """The checks of John's text for `chat_id`, in their order, and then its acceptance (`_accept`) or its replay
    (`_replay`): C3.1's 202 body with the message's id. Nothing is awaited, so that the checks that read the store and
    the write see one state of it."""
    given = _message_given(body)
    now = ctx.clock.now()
    chat = _chat(ctx, chat_id)
    _check_switches(ctx, chat, now)
    binding = binding_sha256(chat_id, given["text"])
    bound = ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?",
                           (device_id, given["message_id"])).fetchone()
    if bound is not None:
        return _replay(ctx, request, bound, binding, now)
    text = _check_chat(chat, given, now)
    ctx.switches.take_typed(device_id, False, now)
    return _accept(ctx, request, device_id, chat, given, text, binding, now)


def _message_given(body: dict) -> dict:
    """C3.4's body of a message: `message_id` a lowercase UUID v4, `text` text, `as_command` a boolean and `confirm`
    text or null, else `malformed`; then `hold_ms` (`_hold_ms`). A key the body lacks reads as null (CC-3)."""
    message_id, text, as_command, confirm = (body.get(name) for name in ("message_id", "text", "as_command", "confirm"))
    if not (_uuid(message_id) and isinstance(text, str) and isinstance(as_command, bool)
            and (confirm is None or isinstance(confirm, str))):
        raise GatewayError("malformed")
    return {"message_id": message_id, "text": text, "as_command": as_command, "confirm": confirm,
            "hold_ms": _hold_ms(body)}


def _check_switches(ctx: Context, chat: dict | None, now: float) -> None:
    """§12.7 check 3's switches, in their order: `writes_disabled` and `breaker_tripped` (`Switches.check_writes`); and
    for a chat whose route is `discussion`, `router_drift` while no approved copy's files match their hashes, which the
    check itself settles into the paused paths, or while the `discussion` path is paused (the coordinator's rulings on
    Tasks 30 and 33). A chat with no route through the copy takes no path's pause: its refusal is the chat's own."""
    ctx.switches.check_writes(now)
    if chat is not None and chat["chat"]["route"] == "discussion":
        if ctx.copy is None or not ctx.copy.check_files(now):
            raise GatewayError("router_drift", path="discussion")
        ctx.switches.check_writes(now, path="discussion")


def _replay(ctx: Context, request: web.Request, bound: sqlite3.Row, binding: str, now: float) -> dict:
    """The message the device bound already under this id (C3.1, CC-18): with the same chat and text it replays, C3.1's
    body with `replayed`, recorded as accepted with `replayed`; with another tuple, or an id bound to another op, it is
    `idempotency_mismatch`."""
    if bound["op"] != "message" or bound["binding_sha256"] != binding:
        raise GatewayError("idempotency_mismatch")
    hold = ctx.db.execute("SELECT due_at FROM holds WHERE hold_id = ?", (bound["hold_id"],)).fetchone()
    append_audit(ctx.db, audit_body("message", now, request_sig=request_sig(request), device_id=bound["device_id"],
                                    message_id=bound["answer_id"], target=bound["target"], hold_id=bound["hold_id"],
                                    verdict="accepted", replayed=True), now)
    return _accepted(bound["hold_id"], None if hold is None else ts(hold["due_at"]), bound["target"],
                     bound["answer_id"], replayed=True)


def _check_chat(chat: dict | None, given: dict, now: float) -> str:
    """The chat's checks and the text's, in their order, and the text as it will be typed (§7.4): `not_found`; a chat
    held or being sent, `already_answered` with the winner, as an answer to it would be; no text path, `needs_pane`: a
    chat whose route is not `discussion`, `pane`, and `conductor` until Task 34, or that binds no discussion; the text
    through the sanitizer of outbound text (`empty_text`, `text_too_long`); and a command for a composer that takes one
    without `as_command`, `confirm_command`, asked of the text as the composer would receive it."""
    if chat is None:
        raise GatewayError("not_found")
    if chat["state"] in _IN_FLIGHT:
        raise _already_answered(chat, None, None, now)
    if chat["chat"]["route"] != "discussion" or chat["chat"]["binding"] is None:
        raise GatewayError("needs_pane")
    text = outbound(given["text"])
    if looks_like_command(text) and not given["as_command"] and chat["asker"]["tool"] in _COMMAND_TOOLS:
        raise GatewayError("confirm_command")
    return text


def _accept(ctx: Context, request: web.Request, device_id: str, chat: dict, given: dict, text: str, binding: str,
            now: float) -> dict:
    """The message accepted, in one transaction (§12.9): its hold, op `message`, on the chat, due `hold_ms` from now;
    John's message of `text`, as it will be typed, stored under its turn's source key, `in_hold` with the hold, its
    `binding` the chat's, where it goes (C1.2); its row of `answers`, bound to its tuple, with the route that carries it
    and its delivery's state; and the `message` record, with the request's signature and the hold's id. C3.1's 202
    body."""
    sig, db, message_id = request_sig(request), ctx.db, given["message_id"]
    with txn(db):
        hold = ctx.holds.place(device_id, "message", chat["id"], given["hold_ms"], now, request_sig=sig)
        held = delivery("in_hold", None, hold_id=hold["hold_id"], due_at=hold["due_at"])
        message = blank_message(chat["id"], message_id, "john", ts(now))
        message.update(via="app", device_id=device_id, text=text, binding=chat["chat"]["binding"], delivery=held)
        put_message(db, message, now, turn_key(app_event(device_id, message_id)), chat["positron"])
        payload = {"route": chat["chat"]["route"], "as_command": given["as_command"], "confirm": given["confirm"],
                   "hold_ms": given["hold_ms"]}
        db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
                   "payload, signature, created_at) VALUES (?, ?, 'message', ?, ?, ?, ?, ?, ?, ?, ?)",
                   (device_id, message_id, chat["id"], binding, hold["hold_id"], held["state"],
                    _json(new_receipt(held["state"], None, None, now)), _json(payload), _json(sig), now))
        append_audit(db, audit_body("message", now, request_sig=sig, device_id=device_id, message_id=message_id,
                                    target=chat["id"], hold_id=hold["hold_id"], verdict="accepted"), now)
    ctx.bus.notify()
    return _accepted(hold["hold_id"], hold["due_at"], chat["id"], message_id, replayed=False)


def _accepted(hold_id: str, due_at: str | None, target: str, message_id: str, *, replayed: bool) -> dict:
    """C3.1's 202 body of a message, every key in its order, with the message's id (C3.4)."""
    return {**_hold_body(hold_id, due_at, "message", target, replayed=replayed), "message_id": message_id}


def _bound(db: sqlite3.Connection, hold_id: str) -> sqlite3.Row | None:
    """The row of `answers` of the message that the hold `hold_id` holds, which names the message's device and id, as
    the hold does not; None for a hold that no message call placed."""
    return db.execute("SELECT device_id, answer_id, payload FROM answers WHERE hold_id = ? AND op = 'message'",
                      (hold_id,)).fetchone()


async def _apply_message(ctx: Context, hold: dict) -> None:
    """`HOLD_APPLIERS["message"]`: John's message carried to its route's executor once its hold falls due (§7.4 step
    2). Before anything is awaited, in one transaction, the message still `in_hold` is set `sending`, on the message
    and on its row of `answers`, and the event streams are woken; then its route's executor is awaited with the chat
    and the message, and writes the outcome. A hold that no message call placed, a message its hold no longer holds, a
    chat no longer stored and a route that no executor carries are sent nothing: a message still `in_hold` is
    `refused`, `Not sent`."""
    db, now = ctx.db, ctx.clock.now()
    with txn(db):
        bound = _bound(db, hold["hold_id"])
        key = None if bound is None else turn_key(app_event(bound["device_id"], bound["answer_id"]))
        message = None if key is None else stored_message(db, key)
        chat = get_item(db, hold["target"])
        send = None if bound is None else _ROUTES.get(json.loads(bound["payload"])["route"])
        held = message is not None and message["delivery"]["state"] == "in_hold"
        if not held or chat is None or send is None:
            log_event("message.not_sent", target=hold["target"], hold=hold["hold_id"])
            if held:
                _settle(ctx, bound, key, message, chat, delivery("refused", _NOT_SENT), "not_sent", now)
            return
        message = put_message(db, {**message, "delivery": delivery("sending", _SENDING)}, now, key, chat["positron"])
        record_delivery(db, bound["device_id"], bound["answer_id"], message["delivery"], None, now)
    ctx.bus.notify()
    await send(ctx, chat, message)


def _message_dropped(ctx: Context, hold: dict) -> None:
    """The `on_drop` of a message, in the transaction that ends its hold: the message, while still `in_hold`,
    `cancelled` for an undo, which has no line, the app putting the text back in the composer; and for a drop, `refused`
    with the drop's line and code, `Not sent: gateway restarted` after a restart (C2.2, C3.1). A hold that no message
    call placed settles nothing."""
    db, now = ctx.db, ctx.clock.now()
    bound = _bound(db, hold["hold_id"])
    if bound is None:
        return
    key = turn_key(app_event(bound["device_id"], bound["answer_id"]))
    message = stored_message(db, key)
    if message is None or message["delivery"]["state"] != "in_hold":
        return
    if hold["state"] == "cancelled":
        given, code = delivery("cancelled", None), None
    else:
        reason = hold["reason"] or {}
        given, code = delivery("refused", reason.get("text") or _NOT_SENT), reason.get("code")
    _settle(ctx, bound, key, message, get_item(db, hold["target"]), given, code, now)


def _settle(ctx: Context, bound: sqlite3.Row, key: str, message: dict, chat: dict | None, given: dict,
            code: str | None, now: float) -> None:
    """In the caller's transaction: `message` given the delivery `given`, announced withheld for a Positron chat, and
    for a chat no longer stored, which the gateway can no longer tell (C1.6); and its row of `answers` given it too."""
    put_message(ctx.db, {**message, "delivery": given}, now, key, True if chat is None else chat["positron"])
    record_delivery(ctx.db, bound["device_id"], bound["answer_id"], given, code, now)


# Send again (C3.4, CC-20, §7.7).

def _resend(ctx: Context, chat_id: str, message_id: str, body: dict) -> NoReturn:
    """The checks of Send again, in their order, each a refusal: `resend_id` a lowercase UUID v4, else `malformed`, and
    `hold_ms` (`_hold_ms`); the kill switch and the breaker; the chat, `not_found`; and then, since slice 1 binds no new
    conversation (CC-20), `resend_needs_pane` for the chat's message `message_id` while its delivery offers Send again,
    and `resend_unavailable` for any other, one the chat lacks included."""
    if _uuid(body.get("resend_id")) is None:
        raise GatewayError("malformed")
    _hold_ms(body)
    ctx.switches.check_writes(ctx.clock.now())
    if _chat(ctx, chat_id) is None:
        raise GatewayError("not_found")
    row = ctx.db.execute("SELECT data FROM messages WHERE chat_id = ? AND message_id = ?",
                         (chat_id, message_id)).fetchone()
    offered = row is not None and (json.loads(row["data"])["delivery"] or {}).get("resend") is True
    raise GatewayError("resend_needs_pane" if offered else "resend_unavailable")


# Done for now (C3.4, §7.3, UX-9).

def _done(ctx: Context, request: web.Request, device_id: str, chat_id: str, body: dict) -> dict:
    """The checks of Done for now, in their order, and its acceptance: `hold_ms` (`_hold_ms`); the kill switch and the
    breaker, but no path's pause, since it types nothing; and the chat: `not_found`, and one out of the unread stream,
    held or being sent among them, `already_answered` with the winner. Accepted, in one transaction: its hold, op
    `done`, due `hold_ms` from now; an open chat `held`, out of the stream while the undo strip shows (C1.4), and a chat
    in another state of its run left as it is; and the record, with the request's signature. It takes no
    typed-operation token (§13.9). C3.1's 202 body."""
    hold_ms = _hold_ms(body)
    now = ctx.clock.now()
    ctx.switches.check_writes(now)
    chat = _chat(ctx, chat_id)
    if chat is None:
        raise GatewayError("not_found")
    if chat["stream"] is None:
        raise _already_answered(chat, None, None, now)
    sig = request_sig(request)
    with txn(ctx.db):
        hold = ctx.holds.place(device_id, "done", chat_id, hold_ms, now, request_sig=sig)
        if chat["state"] == "open":
            put_item(ctx.db, _held_by_write(chat), now, ctx.tag_key)
        append_audit(ctx.db, audit_body("done", now, request_sig=sig, device_id=device_id, target=chat_id,
                                        verdict="accepted"), now)
    ctx.bus.notify()
    return _hold_body(hold["hold_id"], hold["due_at"], "done", chat_id)


async def _apply_done(ctx: Context, hold: dict) -> None:
    """`HOLD_APPLIERS["done"]`: Done for now once its hold falls due, in one transaction and with nothing awaited: the
    chat, still `held` or in its run of the stream, closed `done_for_now`, `Done for now {time}` (C1.5), parked while a
    turn of John's is unfinished (`_unfinished`), which its reply brings back once (UX-9). A chat that left both
    meanwhile is left as it is."""
    db, now = ctx.db, ctx.clock.now()
    with txn(db):
        chat = get_item(db, hold["target"])
        if chat is None or chat["chat"] is None or not (chat["state"] == "held" or chat["stream"] is not None):
            log_event("done.not_held", target=hold["target"])
            return
        out = close(chat, "done_for_now", "done_for_now", now, ctx.cfg.tz)
        out["chat"]["parked"] = _unfinished(db, chat["id"])
        put_item(db, out, now, ctx.tag_key)


def _unfinished(db: sqlite3.Connection, chat_id: str) -> bool:
    """Whether a turn of John's in the chat is unfinished (§7.3, UX-9): a message of his, from the app or elsewhere,
    whose delivery is still on its way, the gateway's own before R2 has the turn, or R2's while the turn is received,
    being sent or sent, its reply still to come."""
    return db.execute("SELECT 1 FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'john' "
                      "AND json_extract(data, '$.delivery.state') IN (SELECT value FROM json_each(?)) LIMIT 1",
                      (chat_id, json.dumps(_UNFINISHED))).fetchone() is not None


HOLD_APPLIERS["message"] = Applier(_apply_message, on_drop=_message_dropped)
HOLD_APPLIERS["done"] = Applier(_apply_done)
