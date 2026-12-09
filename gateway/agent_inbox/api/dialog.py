"""The app's dialog with a session through its menu (design §6.9; contracts C3.3, C8.8, CC-50): John's Reply, typed into
a Claude menu's "Type something." row by R6 once its hold falls due.

`POST /v1/items/{item_id}/reply` (`accept_reply`) takes `{"message_id", "text", "display_digest", "hold_ms"}` through
C3.3's checks, the first failure its refusal, in this order: the body's shape and `hold_ms`; the switches, as an
answer's (`writes._check_switches`); idempotency, by the device and the `message_id` over the item, the text and the
digest (C3.1, CC-18), a replay answering 202 with its current receipt; the item, `not_found`, and one held, claimed or
decided, `already_answered` with the winner; its `escapes.reply`, `not_answerable` for one that is null or disabled,
whatever its via, then `use_answer_bar` for one enabled via `steward-condition`, since a steward's condition travels
on the answer call (CC-19), and `not_answerable` for any other via but `router-text` and, on the item of a
session's own question, `native-text` (C8.19);
the display digest, `item_changed`, which counts toward the breaker (§13.9); the text, one line of 1 to 2,000
characters and not the field's own placeholder (`_line`: `empty_text`, `text_too_long`, `one_line`,
`placeholder_text`), for the item of a call that pi-warden held, whose Reply is typed into Pi's composer, a text
that the composer would run as a command, `command_reply` (C8.25), and for a card of a steward's own
session the steward's grammar (`_check_steward`: `use_answer_bar`, `confirm_control`); the row's mark, `item_changed`
again, so that the device reads the item again, while the card's router row cannot be read or its snapshot marks no
"Type something." row, which counts nothing toward the breaker; and last the device's rate, a typed operation. What
the checks read of the router, the card's row, is read off the event loop before them, and nothing is awaited from
the first check that reads the store to the write, as for an answer.

Accepted, in one transaction: the hold, op `reply`; the item `held`, its answer the Reply's, by its path `text`, its
choice the "Type something." row's number as the router row's snapshot marks it now (C8.1's `escapes.text`), its text
the line as it will be typed, and `given_at` the time of acceptance, since a Reply never comes from the outbox; the
Reply's row of `answers`, bound to its tuple, with its receipt and the request's signature; and the `reply` record,
which holds ids and never the text (§12.9).

The Reply's applier (`HOLD_APPLIERS["reply"]`) sets the item `sending`, C11.4's `Sending`, before anything is awaited,
and then carries the text to the router as R6's op `text` (`executors.router.send_router_op`), or, for a Reply via
`native-text`, types it into the question's box itself (`executors.native.send_native_answer`; C8.19), which writes
the outcome
(C8.8): `recorded` closes the item `answered`, `Answered (text)`, and a draft that did not verify puts it back `open` in
its run. A Reply whose item no longer holds it is sent nothing (`NOT_SENT`), as an answer's applier does.

Chat on a menu's "Chat about this" row, via `router-chat` (R6), and No, then chat on a permission dialog's No, via
`no-then-chat` (R8's own op), are held writes too (`POST /v1/items/{item_id}/chat` with the held body, C3.3, CC-46;
`accept_held_chat`). Their checks are the Reply's from the body's shape on, but for the escape, `chat_unavailable` for
an `escapes.chat` null or disabled, or whose session's chat cannot be opened, and `item_changed` for one now via
`conductor` or `discussion`; the via's own body (`text` null and `as_command` false for `router-chat`, `text` given for
`no-then-chat`, else `malformed`); for No, then chat, the Reply's text checks, then `confirm_command`, since the
text may reach a Claude composer by the direct route, and then the steward's grammar, as the Reply's; and the row's
mark, `escapes.chat` or `one_time.no`, as the Reply's. Accepted, in one transaction: the hold, op `chat`; the session's
chat, made empty when the store holds none (`executors.conductor.session_chat`), out of the stream; the item `held`, its
answer by its path `chat`, its choice the row the snapshot marks now (`escapes.chat` or `one_time.no`) and its text
John's or null; the row of `answers`, op `chat`, with its receipt and the chat's id; and the `chat` record.

The held Chat's applier (`HOLD_APPLIERS["chat"]`) sets the item `sending` and calls the router with op `chat` or
`no-then-chat`; just before the call, under the session's lock, it takes the session's identity and a continuation
baseline of its transcript, through a copy that verifies, and keeps it with the write (`_take_baseline`), whose
failure stops nothing. On `recorded`, whoever settles it, the chat opens on the question (`chat_recorded`), and a No,
then chat whose text R8 did not type goes after it by the direct route, its send marked the gateway's own write
(`own_write`), so that its reply is never read as following other input. A held Chat that closed its item answered
and whose chat was not opened then, the chat's write having failed or a stop having come between, is opened by the
sweep, at each start and each tick (`sweep_recorded`). While such a Chat is under way, a message to its session's
chat, and a Send again of one of its messages, is refused `already_answered`, and one already in its own hold is sent
nothing when that hold falls due (`held_chat_of`, `api.chats`).

This module imports what it takes from `writes` at its top and nothing from `chats`; `writes` imports it only inside
its handlers, and `server` imports it beside both, so that its appliers are registered at startup (`APPLIER_MODULES`).
"""
import copy
import json
import sqlite3

from aiohttp import web

from agent_inbox import ids, redelivery
from agent_inbox.api.app import request_sig
from agent_inbox.api.writes import (_DIGEST, _already_answered, _check_switches, _evidence, _fixture_cause,
                                    _hold_body, _hold_ms, _paused_line, _row_of, _sending, _taken, bind_write,
                                    binding_sha256, held_to_its_first_record, replay_bound)
from agent_inbox.appliers import HOLD_APPLIERS, NOT_SENT, Applier, NotSent
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.executors.conductor import (_identity, _turn_of, _with_reply, add_continuation, conductor_of,
                                             delivery_of, send_message, session_chat)
from agent_inbox.executors.discussion import app_event, delivery, stored_message, turn_key
from agent_inbox.executors.native import send_native_answer
from agent_inbox.executors.router import (body_typed_of_row, call_age, read_router_row, reply_of, send_router_op,
                                          writable_copy)
from agent_inbox.grammar import check_steward_text
from agent_inbox.lifecycle import stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.transcripts import Transcripts
from agent_inbox.receipts import holds_answer, line_receipt, new_receipt, record_receipt, writer_of
from agent_inbox.piasks import is_native
from agent_inbox.sanitize import exact_line, looks_like_command, one_line, reads_as_empty
from agent_inbox.shape.piask import NATIVE_TEXT
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import IN_FLIGHT_STATES, get_item, put_item, put_message, txn
from agent_inbox.vocab import DELIVERY, HELD_UNTITLED, SENDING_LINE, GatewayError, line, not_answerable

# C1.2's vias of a held Chat (CC-46): the receipt's code of each (C11.2), and the snapshot's mark of the row it chooses
# (C8.1), `escapes.chat` or `one_time.no`, as the router's op chooses it (`executors.router.op_payload`).
_HELD_CHAT_CODES = {"router-chat": "chat", "no-then-chat": "no_then_chat"}
_HELD_CHAT_MARKS = {"router-chat": ("escapes", "chat"), "no-then-chat": ("one_time", "no")}
# The source key's head of the agent's message that a recorded held Chat opens the chat on, `<it><device>:<message>`:
# one per held Chat, so that the chat opens on its question once, whoever settles the write first.
_ASKED = "asked:"
_BASELINE = "baseline"  # the key, in a held Chat's row of `answers`, of the continuation baseline its applier took
_NO_REPLY_LINE = DELIVERY[("held_no_reply", None)]  # "Held: no reply yet; check the session"
# The held Chats that the sweep could not settle (`sweep_recorded`), by the write's device and message id, each with
# the class of the error that it last logged for the write, so that one that keeps failing is logged once in the
# process and again when it fails otherwise. A write leaves it when the sweep settles it or finds it no more.
_SWEEP_FAILED: dict[tuple[str, str], str] = {}


async def accept_reply(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict,
                       noted: dict) -> dict:
    """C3.3's Reply to `item_id`: its checks in their order, then its acceptance or its replay, C3.1's 202 body with the
    `message_id` and the Reply's receipt. The owner's evidence and the card's router row are read first, off the event
    loop; from the switches on nothing is awaited. The binding tuple's hash is `noted` as soon as the body is read in
    its form, for the record of whatever refuses the Reply after (`api.app._refusal_recorded`), and an id that
    `answers` holds no row for is held to the first record that names it, where a replay is held to its row
    (`writes.held_to_its_first_record`; C3.1)."""
    message_id, text, digest, hold_ms = _reply_given(body)
    binding = noted["binding_sha256"] = binding_sha256(item_id, text, digest)
    row, files = await _evidence(ctx, item_id)
    marked = await _marked_row(ctx, item_id, row)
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
    own = escape.get("via") == NATIVE_TEXT and is_native(item)  # typed by the gateway itself (C8.19)
    if escape.get("via") != "router-text" and not own:
        raise not_answerable(item)
    if digest != item["display_digest"]:
        ctx.switches.note_digest_mismatch(now)
        raise GatewayError("item_changed")
    sent = _own_line(text) if own else _line("text", text)
    if own and is_hold(item) and looks_like_command(sent):
        # A hold's Reply is a message into Pi's composer (C8.25), which runs such a line as a command: refused
        # here, with his text still in the sheet, and never taken only to be found undeliverable
        raise GatewayError("command_reply")
    _check_steward(ctx, item, None, sent)
    # The row that the text goes into: for a card, the one that the router row's snapshot marks now; for a
    # session's own question, the row after its last option, which its box is read for before a key (C8.19).
    choice = str(len(item["options"]) + 1) if own else _marked_choice(item, marked)
    if choice is None:
        raise GatewayError("item_changed")
    ctx.switches.take_typed(device_id, False, now)
    return _accept(ctx, request, device_id, item, message_id, sent, choice, hold_ms, binding, now)


def _line(op: str, text: str) -> str:
    """The one line of a Reply's or a No, then chat's `text` as the router's `op` will type it (`sanitize.one_line`,
    with its refusals), refused `placeholder_text` when it is exactly the field's own placeholder
    (`sanitize.reads_as_empty`), which the router could not tell from an empty field (C8.8)."""
    line = one_line(text)
    if reads_as_empty(op, line):
        raise GatewayError("placeholder_text")
    return line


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


def _check_steward(ctx: Context, item: dict, chat: dict | None, text: str) -> None:
    """C3.3's check of a Reply's or a No, then chat's `text`, as it will be typed, where the item's session is a
    steward's own (`steward_of`): the steward's grammar, as a message to its chat takes it
    (`grammar.check_steward_text`), `use_answer_bar` for a line in its answer grammar and `confirm_control` for a
    control, which neither call can confirm, its body having no `confirm`: a control goes by the steward's chat."""
    bound = steward_of(ctx, item["asker"]["session_id"], chat)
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


async def _marked_row(ctx: Context, item_id: str, row: RouterRow | None) -> RouterRow | None:
    """The router row of the card `item_id` as it reads now, whose snapshot marks the "Type something." row (C8.1):
    the one `_evidence` read already, else read here, off the event loop; None for an item that is no card, one the
    store lacks, and a row that cannot be read."""
    if row is not None or not item_id.startswith("qna:"):
        return row
    item = get_item(ctx.db, item_id)
    return None if item is None else await read_router_row(ctx, item["native"]["router_id"])


def _marked_choice(item: dict, row: RouterRow | None, group: str = "escapes", which: str = "text") -> str | None:
    """The number of the row that the snapshot of the item's current router row marks as `which` of its `group` (C8.1),
    as text: "Type something." (`escapes.text`) for a Reply's `choice`, and for a held Chat's "Chat about this"
    (`escapes.chat`) or a permission dialog's No (`one_time.no`); None where the row is not the item's current one, was
    not read or marks none, for which the call is refused `item_changed` before its hold, so that no accepted write's
    `choice` is null. The router's own payload is made from the row it reads when the hold falls due (`op_payload`)."""
    row = _row_of(item, row)
    marks = None if row is None else row.snapshot.get(group)
    key = marks.get(which) if isinstance(marks, dict) else None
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
            choice: str, hold_ms: int, binding: str, now: float) -> dict:
    """The Reply accepted, in one transaction (§12.9): its hold, op `reply`, due `hold_ms` from now; the item `held`
    with the Reply as its answer and its `held` receipt (`held_receipt`); the Reply's row of `answers`, bound to its
    tuple, with the receipt, the request's signature and what its applier reads beside the item; and the `reply`
    record, with ids alone. C3.1's 202 body."""
    sig, db = request_sig(request), ctx.db
    with txn(db):
        hold = ctx.holds.place(device_id, "reply", item["id"], hold_ms, now, answer_id=message_id, request_sig=sig)
        receipt = held_receipt(item, "reply", now, ctx.cfg.tz)
        put_item(db, _held(item, device_id, message_id, "text", text, choice, hold, receipt, now), now, ctx.tag_key)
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


def _held(item: dict, device_id: str, message_id: str, path: str, text: str | None, choice: str, hold: dict,
          receipt: dict, now: float) -> dict:
    """`item` held with the Reply or the held Chat (C1.2, C1.4), as a copy: out of the stream while the undo strip
    shows, with no reason, and its answer the write's, by the app, its path `text` or `chat`, given at the gateway's
    acceptance."""
    out = copy.deepcopy(item)
    out.update(state="held", reason=None, answer={
        "answer_id": message_id, "by": "app", "device_id": device_id, "via": None, "path": path, "choice": choice,
        "choices": None, "condition": None, "text": text, "given_at": ts(now), "hold_id": hold["hold_id"],
        "due_at": hold["due_at"],
        "receipt": receipt, "decision": None})
    out["stream"] = stream_of(out)
    return out


async def _apply_reply(ctx: Context, hold: dict, *, state: str = "held") -> NotSent | None:
    """`HOLD_APPLIERS["reply"]`: the Reply carried to R6 once its hold falls due (C3.3, C8.8). Before anything is
    awaited, in one transaction, the item that still holds the Reply in its hold is set `sending`, with C11.4's
    `Sending` on the item and on the Reply's row, and the event streams are woken; then the router is called with op
    `text`, the row's number, John's line and the request's signature, and writes the outcome. A Reply whose item no
    longer holds it, as when the engine closed the item before a hold of 0 took effect, is sent nothing (`NOT_SENT`),
    as is one to a session whose answers were paused after the router refused them while the hold waited (§13.9),
    its drop's line the pause's; and, on the development gateway alone, one to a fixture session that its fleet
    holds answers back from is kept for the cause the fleet names, as a tap's answer is (C4.6, C8.21)."""
    taken = _set_sending(ctx, hold, "reply", state=state)
    if taken is None or isinstance(taken, NotSent):
        return taken
    item, write = taken
    if is_native(item):  # a session's own question: the gateway types the line into its box itself (C8.19)
        await send_native_answer(ctx, item, {"device_id": write["device_id"], "answer_id": write["answer_id"],
                                             "choice": write["choice"], "text": write["body"],
                                             "given_at": item["answer"]["given_at"]})
        return None
    await send_router_op(ctx, item, {**write, "op": "text", "path": "text"})
    return None


def _set_sending(ctx: Context, hold: dict, event: str, *, state: str = "held") -> tuple[dict, dict] | NotSent | None:
    """The first step of a Reply's or a held Chat's applier, in one transaction, before anything is awaited: the item
    that still holds the write in its hold set `sending`, with C11.4's `Sending` on the item and on the write's row of
    `answers`, and the event streams woken; and the item so written with what the router's call carries of the write
    (`send_router_op`), but its op and path. A write whose item no longer holds it is sent nothing (`NOT_SENT`), and one
    to a session whose answers were paused while the hold waited is sent nothing with the pause's line, each logged as
    `<event>.not_sent`."""
    db, now = ctx.db, ctx.clock.now()
    device_id, message_id = hold["device_id"], hold["answer_id"]
    with txn(db):
        stored = db.execute("SELECT signature FROM answers WHERE device_id = ? AND answer_id = ?",
                            (device_id, message_id)).fetchone()
        item = get_item(db, hold["target"])
        if stored is None or item is None or item["state"] != state or not holds_answer(item, device_id, message_id):
            log_event(f"{event}.not_sent", target=hold["target"], message=message_id, cause="not_held")
            return NOT_SENT
        session_id = item["asker"]["session_id"]
        if session_id is not None and ctx.switches.target_paused(session_id, now):
            log_event(f"{event}.not_sent", target=hold["target"], message=message_id, cause="target_paused")
            if event != "reply":
                return NotSent(_paused_line(ctx, item, session_id))
            # John's own words for a question's box are kept for another try, as an answer is (C8.21)
            redelivery.keep(ctx, item, {"device_id": device_id, "answer_id": message_id,
                                        "hold_id": hold["hold_id"]}, "target_paused", now)
            ctx.bus.notify()
            return None
        # On the development gateway alone, a Reply to a fixture session that its fleet holds answers back from
        # is kept as a tap's answer is, for the cause the fleet names (`writes._fixture_cause`; C4.6)
        cause = _fixture_cause(ctx, session_id) if event == "reply" else None
        if cause is not None:
            log_event(f"{event}.not_sent", target=hold["target"], message=message_id, cause=cause)
            redelivery.keep(ctx, item, {"device_id": device_id, "answer_id": message_id,
                                        "hold_id": hold["hold_id"]}, cause, now)
            ctx.bus.notify()
            return None
        receipt = new_receipt("sending", None, SENDING_LINE, now)
        item = put_item(db, _sending(item, receipt), now, ctx.tag_key)
        record_receipt(db, device_id, message_id, receipt)
    ctx.bus.notify()
    answer = item["answer"]
    return item, {"answer_id": message_id, "device_id": device_id, "choice": answer["choice"], "body": answer["text"],
                  "signature": json.loads(stored["signature"]), "hold_id": hold["hold_id"]}


# The held Chat (C3.3 chat, CC-46).

async def accept_held_chat(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict,
                           noted: dict) -> dict:
    """C3.3's held Chat on `item_id`: its checks in their order, then its acceptance or its replay, C3.1's 202 body with
    the `message_id`, the receipt and the chat's id. The owner's evidence, the card's router row and the session's
    chat, made when the store holds none, are read first, off the event loop; from the switches on nothing is awaited.

    The checks, the first failure its refusal: the body's shape (`_held_chat_given`) and `hold_ms`; the switches, as
    the Reply's; idempotency over the item, the text as sent and the digest, before the item's checks, so that a
    replay answers whatever the item's escapes are now, an id that `answers` holds no row for being held to the first
    record that names it (`writes.held_to_its_first_record`; C3.1) and the tuple's hash `noted` for a refusal's record
    as soon as the body is read in its form; `not_found`, then `already_answered` with the winner; an
    `escapes.chat` null or disabled `chat_unavailable`, one whose via is now `conductor` or `discussion` `item_changed`,
    and one whose session's chat cannot be opened `chat_unavailable`; the via's body, `malformed`; the digest,
    `item_changed`, which counts toward the breaker; for No, then chat the text, as a Reply's (`sanitize.one_line`),
    then `confirm_command` for one that starts with `!` or `/` without `as_command`, and then, for a card of a
    steward's own session, the steward's grammar (`_check_steward`); the row's mark, `item_changed`
    while the card's router row cannot be read or its snapshot marks no row for the via, uncounted; and last the
    device's rate."""
    message_id, digest, text, as_command, hold_ms = _held_chat_given(body)
    binding = noted["binding_sha256"] = binding_sha256(item_id, text, digest)
    row, files = await _evidence(ctx, item_id)
    marked = await _marked_row(ctx, item_id, row)
    chat = await _chat_to_open(ctx, item_id)
    now = ctx.clock.now()
    item = get_item(ctx.db, item_id)
    _check_switches(ctx, item_id, item, now)
    bound = ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?",
                           (device_id, message_id)).fetchone()
    if bound is not None:
        return _replay_held_chat(ctx, request, bound, binding, now)
    held_to_its_first_record(ctx.db, device_id, message_id, "chat", binding)
    if item is None:
        raise GatewayError("not_found")
    row = _row_of(item, row)
    if _taken(item, row, files, now):
        raise _already_answered(ctx.db, item, row, files, now)
    escape = item["escapes"]["chat"]
    if escape is None or not escape["enabled"]:
        raise GatewayError("chat_unavailable")
    via = escape["via"]
    if via not in _HELD_CHAT_CODES:
        raise GatewayError("item_changed")
    if chat is None:
        raise GatewayError("chat_unavailable")
    if via == "router-chat" and (text is not None or as_command):
        raise GatewayError("malformed")
    if via == "no-then-chat" and text is None:
        raise GatewayError("malformed")
    if digest != item["display_digest"]:
        ctx.switches.note_digest_mismatch(now)
        raise GatewayError("item_changed")
    sent = None
    if via == "no-then-chat":
        sent = _line("no-then-chat", text)
        if looks_like_command(sent) and not as_command:
            raise GatewayError("confirm_command")
        _check_steward(ctx, item, chat, sent)
    choice, sig = _marked_choice(item, marked, *_HELD_CHAT_MARKS[via]), request_sig(request)
    if choice is None:
        raise GatewayError("item_changed")
    ctx.switches.take_typed(device_id, False, now)
    with txn(ctx.db):
        hold = ctx.holds.place(device_id, "chat", item["id"], hold_ms, now, answer_id=message_id, request_sig=sig)
        if get_item(ctx.db, chat["id"]) is None:
            put_item(ctx.db, chat, now, ctx.tag_key)
        receipt = held_receipt(item, _HELD_CHAT_CODES[via], now, ctx.cfg.tz)
        put_item(ctx.db, _held(item, device_id, message_id, "chat", sent, choice, hold, receipt, now), now,
                 ctx.tag_key)
        bind_write(ctx.db, device_id, message_id, "chat", item["id"], binding, hold["hold_id"], receipt,
                   {"choice": choice, "as_command": as_command, "chat_id": chat["id"], "hold_ms": hold_ms}, sig, now)
        append_audit(ctx.db, audit_body("chat", now, request_sig=sig, device_id=device_id,
                                        message_id=message_id, target=item["id"], chat_id=chat["id"],
                                        hold_id=hold["hold_id"], verdict="accepted", replayed=False), now)
    ctx.bus.notify()
    return _held_chat_accepted(hold["hold_id"], hold["due_at"], item["id"], message_id, receipt, chat["id"],
                               replayed=False)


def _held_chat_given(body: dict) -> tuple[str, str, str | None, bool, int]:
    """C3.3's held body of a Chat: `message_id` a lowercase UUID v4, `display_digest` of C5.1's form, `text` text or
    null and `as_command` a boolean, else `malformed`; then `hold_ms` (`writes._hold_ms`). A key the body lacks reads
    as null (CC-3)."""
    message_id, digest = body.get("message_id"), body.get("display_digest")
    text, as_command = body.get("text"), body.get("as_command")
    if not (isinstance(message_id, str) and ids.UUID4.fullmatch(message_id) and isinstance(digest, str)
            and _DIGEST.fullmatch(digest) and (text is None or isinstance(text, str))
            and isinstance(as_command, bool)):
        raise GatewayError("malformed")
    return message_id, digest, text, as_command, _hold_ms(body)


async def _chat_to_open(ctx: Context, item_id: str) -> dict | None:
    """The chat of the session that the item `item_id` asks from, as `POST /v1/chats` opens it
    (`executors.conductor.session_chat`): the stored one, else one made empty now, not yet stored; None for an item
    the store lacks, one with no session, and a session that the catalog does not list."""
    item = get_item(ctx.db, item_id)
    session_id = None if item is None else item["asker"]["session_id"]
    return None if session_id is None else await session_chat(ctx, session_id, ctx.clock.now())


def _replay_held_chat(ctx: Context, request: web.Request, bound: sqlite3.Row, binding: str, now: float) -> dict:
    """The held Chat the device bound already under this `message_id` (C3.1, CC-18), replayed (`writes.replay_bound`):
    C3.1's body with `replayed`, its current receipt and the chat it named; another tuple, or an id bound to another
    op, `idempotency_mismatch`."""
    due_at = replay_bound(ctx, request, bound, "chat", binding, now, message_id=bound["answer_id"],
                          hold_id=bound["hold_id"])
    return _held_chat_accepted(bound["hold_id"], due_at, bound["target"], bound["answer_id"],
                               json.loads(bound["receipt"]), json.loads(bound["payload"])["chat_id"], replayed=True)


def _held_chat_accepted(hold_id: str, due_at: str | None, target: str, message_id: str, receipt: dict, chat_id: str,
                        *, replayed: bool) -> dict:
    """C3.1's 202 body of a held Chat, every key in its order, with its receipt and the chat's id (C3.3)."""
    return {**_hold_body(hold_id, due_at, "chat", target, message_id=message_id, replayed=replayed),
            "receipt": receipt, "chat_id": chat_id}


def held_chat_of(db: sqlite3.Connection, session_id: str) -> dict | None:
    """The item of the session `session_id` whose held Chat is under way, `held`, `sending` or `awaiting_confirmation`
    with its answer by the path `chat`, the newest if more than one; None for none. While it stands, a message to the
    session's chat and a Send again of one of its messages are `already_answered`, its winner that Chat, and one whose
    own hold falls due is sent nothing, so that no text of John's reaches the open menu or dialog (C3.3, C3.4)."""
    states = ", ".join("?" * len(IN_FLIGHT_STATES))
    row = db.execute(f"SELECT data FROM items WHERE session_id = ? AND state IN ({states}) AND CASE WHEN "
                     "json_valid(data) THEN json_extract(data, '$.answer.path') END = 'chat' ORDER BY seq DESC LIMIT 1",
                     (session_id, *IN_FLIGHT_STATES)).fetchone()
    return None if row is None else json.loads(row["data"])


async def _apply_chat(ctx: Context, hold: dict) -> NotSent | None:
    """`HOLD_APPLIERS["chat"]`: the held Chat carried to the router once its hold falls due (C3.3, C8.8). The item is
    set `sending` first (`_set_sending`); then the router is called with op `chat`, or `no-then-chat` for a Chat that
    carries John's text, its `before`, under the session's lock, taking the continuation baseline and keeping it with
    the write (`_take_baseline`), so that whoever settles the write `recorded` finds it, this applier, withdrawal's
    rule 1 or the settle at a start. On `recorded`, from R6's or R8's stdout or from the row after a call that told
    nothing, the chat opens on the question in one transaction (`chat_recorded`), while the item, answered, still
    holds this write; and a No, then chat whose text R8 did not type is then sent by the direct route, outside the
    router's lock, as the gateway's own write (`own_write`), while John's message is still `sending` as
    `chat_recorded` wrote it."""
    taken = _set_sending(ctx, hold, "chat")
    if isinstance(taken, NotSent):
        return taken
    item, write = taken
    op = "chat" if write["body"] is None else "no-then-chat"
    device_id, message_id = write["device_id"], write["answer_id"]

    async def before() -> None:
        await _take_baseline(ctx, item, device_id, message_id)

    result = await send_router_op(ctx, item, {**write, "op": op, "path": "chat"}, before=before)
    if result.receipt["state"] != "recorded":
        return None
    typed = result.body_typed if op == "no-then-chat" else None
    with txn(ctx.db):
        answered = get_item(ctx.db, item["id"])
        if answered is None or answered["state"] != "answered" or not holds_answer(answered, device_id, message_id):
            return None
        chat_recorded(ctx, answered, body_typed=typed, now=ctx.clock.now())
    ctx.bus.notify()
    if typed is False:
        await _send_after(ctx, answered)
    return None


async def _take_baseline(ctx: Context, item: dict, device_id: str, message_id: str) -> None:
    """The continuation baseline of the held Chat `message_id` of `device_id` on `item`, taken just before the
    router's write (C3.3) and kept with the write, on its row of `answers` (`keep_baseline`): the session's identity
    (the launcher's `identity`, `executors.conductor._identity`) and a baseline of its transcript in continuation
    mode, `{"identity", "state"}`, since the menu's or the dialog's turn is still open and a prompt-mode baseline could
    never match. The copy is checked first, as every write through it is (`executors.router.writable_copy`), so that a
    copy that does not verify is never run: the router's own check then refuses the write with nothing called. None is
    kept, logged as `chat.no_baseline`, for such a copy, a session that the catalog does not list, an identity or a
    snapshot that cannot be had, a snapshot that the copy holds, and any failure, the keeping's own among them, none
    of which stops the router's call."""
    try:
        copy_dir = writable_copy(ctx, ctx.clock.now())
        session_id = item["asker"]["session_id"]
        session = None if ctx.catalog is None or session_id is None else ctx.catalog.session(session_id)
        identity = None if session is None else await _identity(ctx, copy_dir, session)
        taken = None if identity is None else await Transcripts(ctx.cfg, lambda: copy_dir, run=ctx.run).snapshot(
            identity, session.tool, mode="continuation")
        if taken is None or taken.get("outcome") == "held" or not isinstance(taken.get("state"), dict):
            log_event("chat.no_baseline", target=item["id"])
            return
        with txn(ctx.db):
            keep_baseline(ctx.db, device_id, message_id, {"identity": identity, "state": taken["state"]})
    except Exception as error:  # the call goes on without a baseline
        log_event("chat.no_baseline", target=item["id"], error=type(error).__name__.lower())


def keep_baseline(db: sqlite3.Connection, device_id: str, message_id: str, baseline: dict) -> None:
    """The continuation `baseline` kept with the held Chat `message_id` of `device_id`, in its row of `answers`, where
    every settle of the write finds it (`_kept_baseline`): an identity and a transcript's state, as a send's row of
    the direct route keeps its own, and nothing of John's text."""
    db.execute("UPDATE answers SET payload = json_set(payload, ?, json(?)) WHERE device_id = ? AND answer_id = ? AND "
               "op = 'chat'", (f"$.{_BASELINE}", json.dumps(baseline, ensure_ascii=False), device_id, message_id))


def _kept_baseline(db: sqlite3.Connection, device_id: str, message_id: str) -> dict | None:
    """The continuation baseline kept with the held Chat `message_id` of `device_id` (`keep_baseline`); None for a
    write whose applier took none, or never reached its call."""
    row = db.execute("SELECT payload FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'chat'",
                     (device_id, message_id)).fetchone()
    kept = None if row is None else json.loads(row["payload"]).get(_BASELINE)
    return kept if isinstance(kept, dict) else None


def chat_recorded(ctx: Context, item: dict, *, body_typed: bool | None, now: float) -> None:
    """In the caller's transaction, that of the item's close `answered` by its held Chat (C3.3): the chat of the
    item's session opens on the question, once for a held Chat, whoever settles it first (the applier, withdrawal's
    rule 1 or the sweep, `sweep_recorded`). The item's `ask`, and for a permission dialog a
    blank line and its `command.text`, is the chat's agent message, `format` `plain`, at `now`. With the baseline that
    the applier kept with the write (`_kept_baseline`), the continuation that carries the session's reply
    (`executors.conductor.add_continuation`), but for a No, then chat whose text goes by the direct route
    (`body_typed` false), which that send's own baseline carries: its message the held Chat's for a No, then chat
    whose text R8 typed, marked the gateway's own write (`own_write`), else none. For a No, then chat, John's message,
    by the app, his device and the call's `message_id`: `sent`, `Sent; no reply matched yet`, when R8 typed the text,
    or, with no baseline kept, `held_no_reply`, `Held: no reply yet; check the session`, at once, since no poll could
    match a reply to it; `sending` when it goes by the direct route; and `held_uncertain` when the row that settled it
    cannot tell (`body_typed` None; the coordinator's ruling on Task 8), never sent by the gateway itself. Its
    delivery stays on the message alone: the row of `answers` under that id is the held Chat's, which keeps its
    receipt. The chat takes the question as its newest agent message, back in the stream, its turn the agent's while a
    continuation waits, else John's; that message is stored with no `ask` of its own, so the chat serves no question
    and no quick replies on what John has just answered, until the session's next turn gives one (C1.2). The question
    and John's text are the item's words, so both messages are withheld in their events when the item or the chat is
    Positron's (C1.6). A chat no longer stored, and a held Chat already recorded, write nothing. The held Chat's row of
    `answers` is read under the answer's writer (`receipts.writer_of`), which is its device: a held Chat is the app's
    own, and no notification carries one (C7.3)."""
    answer, db = item["answer"], ctx.db
    device_id, message_id, text = answer["device_id"], answer["answer_id"], answer["text"]
    writer = writer_of(answer)
    session_id = item["asker"]["session_id"]
    chat_id = f"chat:{session_id}"
    asked_key = f"{_ASKED}{device_id}:{message_id}"
    with txn(db):
        chat = get_item(db, chat_id)
        if chat is None or chat["chat"] is None or stored_message(db, asked_key) is not None:
            log_event("chat.recorded_before", target=item["id"], message=message_id, chat=chat is not None)
            return
        baseline = _kept_baseline(db, writer, message_id)
        positron = bool(chat["positron"] or item["positron"])
        asked = blank_message(chat_id, None, "agent", ts(now))
        asked.update(text=_asked_text(item), format="plain")
        asked = put_message(db, asked, now, asked_key, positron)
        if baseline is not None and not (text is not None and body_typed is False):
            typed = text is not None and body_typed is True
            bound = db.execute("SELECT hold_id FROM answers WHERE device_id = ? AND answer_id = ?",
                               (writer, message_id)).fetchone()
            add_continuation(ctx, session_id=session_id, chat_id=chat_id, item_id=item["id"],
                             message_id=message_id if typed else None, device_id=device_id,
                             hold_id=None if bound is None else bound["hold_id"], baseline=baseline, now=now,
                             own_write=typed)
        if text is not None:
            john = blank_message(chat_id, message_id, "john", ts(now))
            john.update(via="app", device_id=device_id, text=text,
                        delivery=_johns_delivery(body_typed, baseline is not None, now, ctx.cfg.tz))
            put_message(db, john, now, turn_key(app_event(device_id, message_id)), positron)
        put_item(db, _with_reply(get_item(db, chat_id), asked, _turn_of(db, chat_id), bring_back=True), now,
                 ctx.tag_key)


async def sweep_recorded(ctx: Context, now: float) -> int:
    """The sweep of the held Chats that closed their items `answered` and whose chats never opened on the question
    (C3.3), at each start and at each tick of the engine; and how many it opened. The router's record closes the item
    in one transaction and the chat's write is another, so a failure or a stop between the two, at the applier or at
    the settle at a start, or a row that rule 1 read `recorded` while the applier's call was still out and that the
    call's own return then told nothing of, leaves the history saying `Answered 3, then chat` with John's text in no
    message. Each such write, found by its row of `answers` with no question message under its key, is settled as a
    row settles one (`_settle_recorded`). One that cannot be settled keeps no other from its turn, and is logged as
    `chat.sweep_failed` once in the process, and again only when it fails by another class of error
    (`_SWEEP_FAILED`), since the sweep finds it again at every tick for as long as its item is stored."""
    found = ctx.db.execute(
        "SELECT a.device_id, a.answer_id, a.target FROM answers AS a JOIN items AS i ON i.id = a.target WHERE "
        "a.op = 'chat' AND i.state = 'answered' AND NOT EXISTS (SELECT 1 FROM messages AS m WHERE m.source_key = "
        "? || a.device_id || ':' || a.answer_id) ORDER BY a.created_at, a.rowid", (_ASKED,)).fetchall()
    opened = 0
    for gone in _SWEEP_FAILED.keys() - {(row["device_id"], row["answer_id"]) for row in found}:
        del _SWEEP_FAILED[gone]
    for row in found:
        write = (row["device_id"], row["answer_id"])
        try:
            opened += await _settle_recorded(ctx, row["target"], row["device_id"], row["answer_id"], now)
            _SWEEP_FAILED.pop(write, None)
        except Exception as error:
            failed = type(error).__name__.lower()
            if _SWEEP_FAILED.get(write) != failed:
                log_event("chat.sweep_failed", target=row["target"], message=row["answer_id"], error=failed)
            _SWEEP_FAILED[write] = failed
    if opened:
        ctx.bus.notify()
    return opened


async def _settle_recorded(ctx: Context, item_id: str, device_id: str, message_id: str, now: float) -> bool:
    """The chat of the held Chat `message_id` of `device_id`, which closed the card `item_id` `answered`, opened on
    the question now (`chat_recorded`), and whether it was. For a No, then chat the router's row, read off the event
    loop, says whether R8 typed John's text, as it does at any settle from the row
    (`executors.router.body_typed_of_row`, for the write's own row), else unknown, which holds John's message
    uncertain: it is never sent by the gateway here. Left alone: an item that this write no longer holds answered; one
    whose session's chat the store no longer holds; and one for which this process's call of the router is still out
    (`call_age`), whose applier opens the chat itself when the call returns."""
    def held() -> dict | None:
        item = get_item(ctx.db, item_id)
        answer = None if item is None else item["answer"]
        mine = item is not None and item["state"] == "answered" and holds_answer(item, device_id, message_id)
        return item if mine and answer.get("path") == "chat" else None

    item = held()
    if (item is None or get_item(ctx.db, f"chat:{item['asker']['session_id']}") is None
            or call_age(ctx, device_id, message_id) is not None):
        return False
    typed = None
    if item["answer"]["text"] is not None:
        row = await read_router_row(ctx, item["native"]["router_id"])
        if row is not None and row.reply == reply_of(device_id, "chat", message_id):
            typed = body_typed_of_row(row)
    with txn(ctx.db):
        item = held()
        if item is None or stored_message(ctx.db, f"{_ASKED}{device_id}:{message_id}") is not None:
            return False
        chat_recorded(ctx, item, body_typed=typed, now=now)
    log_event("chat.swept", target=item_id, message=message_id)
    return True


def _asked_text(item: dict) -> str:
    """The question a held Chat opens the chat on: the item's `ask`, and for a permission dialog a blank line and its
    `command.text` (C3.3)."""
    command = (item["command"] or {}).get("text")
    return "\n\n".join(part for part in (item["ask"], command) if part)


def _johns_delivery(body_typed: bool | None, baselined: bool, now: float, tz: str) -> dict:
    """The delivery of John's No, then chat message once the router recorded it (C3.3): when R8 typed the text, `sent`,
    as a send of the direct route reads (`delivery_of`), while a continuation waits for its reply (`baselined`), else
    `held_no_reply` at once, sent at `now`, as the direct route ends a send that no reply can be matched to (C2.2);
    `sending` when it goes by the direct route; `held_uncertain` when the row that settled it cannot tell."""
    if body_typed is True and not baselined:
        return {**delivery("held_no_reply", _NO_REPLY_LINE), "sent_at": ts(now)}
    if body_typed is True:
        return delivery_of("sent", None, now, tz, remote_unproven=False)[0]
    if body_typed is False:
        return delivery("sending", SENDING_LINE)
    return delivery_of("uncertain", None, now, tz, remote_unproven=False)[0]


async def _send_after(ctx: Context, item: dict) -> None:
    """A No, then chat's text that R8 did not type, sent once by the direct route into the session's chat
    (`executors.conductor.send_message`), as the gateway's own write, so that the reply to it is never read as
    following other input, the dialog's interrupt record being the request before its prompt (C3.3, C2.2); only
    while John's message is still `sending`, as `chat_recorded` wrote it."""
    answer = item["answer"]
    chat = get_item(ctx.db, f"chat:{item['asker']['session_id']}")
    message = stored_message(ctx.db, turn_key(app_event(answer["device_id"], answer["answer_id"])))
    if chat is None or message is None or (message["delivery"] or {}).get("state") != "sending":
        log_event("chat.not_sent_after", target=item["id"], message=answer["answer_id"])
        return
    await send_message(ctx, chat, message, own_write=True)


HOLD_APPLIERS["reply"] = Applier(_apply_reply)


async def _reply_again(ctx: Context, wait: dict) -> None:
    """`redelivery.SENDERS["reply"]`: John's own words for a question's box, kept and tried again by the Reply's
    own path, from `delivering` (C8.21); nothing is called while the kill switch or the breaker stands."""
    try:
        ctx.switches.check_writes(ctx.clock.now())
    except GatewayError as refusal:
        with txn(ctx.db):
            item = get_item(ctx.db, wait["target"])
            if item is not None and item["state"] == "delivering" \
                    and holds_answer(item, wait["device_id"], wait["answer_id"]):
                redelivery.keep(ctx, item, wait, refusal.code, ctx.clock.now())
        ctx.bus.notify()
        return
    await _apply_reply(ctx, wait, state="delivering")


redelivery.SENDERS["reply"] = _reply_again
HOLD_APPLIERS["chat"] = Applier(_apply_chat)
