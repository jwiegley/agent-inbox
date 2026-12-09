"""Home Assistant's calls (design §12.7 H0 to H6, §12.9, §14.1, §14.2; contracts C7.3, C7.4, C7.5, C7.7): the answer
intake, `POST /v1/ha/answer`, by which a tap of a notification's button reaches hera, and `POST /v1/ha/report`, by
which the package's script says that a notification did not go (`_report`, at the module's end).

Home Assistant holds no key of the app's, so the intake is authenticated by what its call carries and where it
comes from, and its checks run in C7.3's order, the first failure its refusal:
- H0, the caps, and the listener: the middleware's (`api.app`), which answers 404 before the body is read: with
  no configuration for the notifier, in either mode, and in `addresses` mode through any listener but the LAN's. In
  the web mode the one listener serves the calls, and the 404 is for three things: no configuration; a `Host` that
  is not the listener's own authority, as for every request of that mode, whatever it asks for (C0.7, CC-76); and a
  call that a page in a browser on hera could have made, which is one that carries a `Sec-Fetch-Site` header, in
  production and in development alike, or in production one that carries no `X-Forwarded-For`
  (`api.app._ha_served`; CC-1, CC-82). So a 404 to a call of Home Assistant's own may be a hop that changed `Host`
  or dropped `X-Forwarded-For`, and not only a configuration that is missing;
- H1, the secret: exactly one `X-Agent-Inbox-Secret` header, whose value's SHA-256 is the one gateway.toml keeps,
  compared in constant time, `ha_secret`;
- H2, the source: the client's address (`api.app.client_of`) is `ha_host`, `ha_source`. In `addresses` mode that
  address is the peer's, and where `ha_host` is another machine's, as in production, the check cannot be passed from
  hera itself, whose processes connect from hera's own address. In the web mode it is the one read from the end of
  the forwarded header (`proxy`; C0.7, CC-77), Home Assistant's as hera's nginx saw it, production having that one
  proxy and no forwarder. Behind a loopback listener any process on hera is a loopback peer and can write that
  header, and where gateway.toml names a forwarder, a further proxy in front, a process on its machine reaches
  hera's nginx as that proxy does: H2 then stops the machines of the LAN other than hera and the forwarders, and no
  longer a process on either; H1 still stops them all, since hera holds only the hash of Home Assistant's secret
  (C7.6; CC-82; the web app's design, 5.6);
- the body's shape, `malformed`;
- H3, the user: `user_id` is `ha_user_id`, `ha_user`;
- the iPhone: there is a device that is the phone, the active device that `ha_iphone` names, by its id or by its
  pairing's name, the newest of several of the name (`Notifier.phone`), `ha_device`;
- H4, the action: its form, and where `action_data` holds a `tag`, that tag the action's own, `ha_action`; then the
  tag an item's, `unknown_tag`;
- H5, the nonce, consumed in a transaction of its own (`nonces.consume`): `nonce_invalid`, `nonce_used`,
  `nonce_expired`;
- H6, the binding: the item's display digest is still the one the nonce was issued for, `item_changed`, which counts
  nothing toward the breaker, being a race with the gateway's own voiding and no sign of a forged answer;
- then the checks of the nonce's kind and its acceptance (`KINDS`): `answer`, an option of a poll or a yes/no;
  `reply`, John's text for the item's chat; `read`, Mark read; and `done`, Done for now.

Every refusal of the intake carries `notified` beside its error: false before H5, where nothing was consumed and
nothing is sent; true from H5 on, where the nonce is spent whatever follows and the gateway itself queues the
refusal's line under the tag (`refusal_line`, `Notifier.send_line`), so that the answer automation adds none. A
second delivery of a tap, `nonce_used`, is refused in silence: its first use said what there was to say. The line
of a tap whose nonce is no longer one of a card that can be answered, `nonce_invalid`, `item_changed` or
`nonce_expired` (`_CARD_AGAIN`), is followed by the item's own notification where it took the place of a card whose
buttons worked, or of one still queued (`Notifier.line_then_card`), so that the fresh notification takes the place
of the line (C7.3).

A refusal for the secret, the host or the user raises `ha-refused` (`Notifier.refused`, C7.4), and one for the
secret or the host counts toward the breaker (`Switches.note_ha_refusal`, C7.7). A call with a wrong secret is
logged, by its code and its listener alone, and not audited; every other call is one `ha-answer` record, taken,
refused or failed by a fault of the gateway's own (`_record`, C7.7). Nothing here logs or stores a nonce, the secret or its hash, or any text of the call.

An accepted tap is kept under the pseudo device `ha` (`receipts.HA_DEVICE`, C7.7): a row of `answers` with no hold
and no signature, since the answer is not held and no device signed it. Mark read and Done for now type nothing:
they take the kill switch and the breaker alone, the item as the app's own calls judge it, and no rate.

An answer (`_answer_option`) takes the answer call's checks (C3.3), the iPhone's rate last among them, and is
accepted at once: the item is `sending` from its acceptance, with the receipt `accepted`, and a task of this
module's (`_dispatch`) then gives it C11.2's `Sending {key}` and hands it to its owner's executor, R1 for a card and
the conductor route for a steward's question, as the applier of an app's answer does once its hold has fallen due
(`writes._apply_answer`). No nonce is voided at the acceptance: `sending` is no close (C7.9), so a tap of another
button meanwhile names the winner, and the item's nonces go when it closes or a line goes out under its tag.

No accepted answer or reply is left on its way with nothing said (design §4.7; F7 and M7 of the whole-branch review,
and the coordinator's ruling on the notifier's Task 11b). Each task is the context's until it ends
(`Context.ha_tasks`), and a stop waits for them with the loops. A task that fails settles what it left at once, from
its owner's record and never by a new call, as a start settles what a stop cut off (`_settle_failed`,
`_refuse_unsent_reply`): `Not sent` where nothing was typed, `Uncertain` where that cannot be known. What a failed
settle, a cancelled task or a stopped gateway left is settled by the intake's look, every LOOK_S while the gateway
serves (`run`, `settle_left`), and at the next start (`settle_unsent`, beside the owners' own settles of a start).

A reply (`_reply`) takes the checks of a message to the item's chat (C3.4), with no `as_command` and no `confirm`,
which a notification can give neither, and the iPhone's rate last. Accepted, it is John's message in the chat, `via`
`ha` with no device, its `message_id` the `answer_id`, `sending` at once, and a task of this module's (`_carry`)
hands it to the chat's route, R2's submit or the direct route, as the applier of an app's message does once its hold
has fallen due (`chats._apply_message`). A reply closes nothing either, and voids no nonce.

A report (`_report`, C7.4) takes the intake's first checks, H0 to H2, and then its own body's shape; its refusals
carry no `notified` and count nothing toward the breaker. It is read by its kind, the relay's limit, a failed notify
or a call the script refused, raises `ha-limit` or `ha-down` or turns a notification `failed`, and is one `ha-report`
record. Its detail is Home Assistant's text: it is logged and kept by nothing but its length and SHA-256, save the
names of the script's own fields.
"""
import asyncio
import contextlib
import copy
import hashlib
import hmac
import json
import re
import sqlite3
from collections.abc import Awaitable, Callable, Coroutine
from dataclasses import dataclass

from aiohttp import web

from agent_inbox.api import chats, writes
from agent_inbox.api.app import client_of, json_body, json_response, listener_of
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.executors import conductor, declared, router
from agent_inbox.executors.discussion import NOT_DIRECTORS, SENDING_LINE, delivery, ha_event, turn_key
from agent_inbox.ids import TAG, new_uuid
from agent_inbox.lifecycle import close, reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.notify import nonces
from agent_inbox.notify.policy import NO_LINE
from agent_inbox.receipts import HA_DEVICE, holds_answer, line_receipt, new_receipt, record_receipt, with_receipt
from agent_inbox.store import get_item, newest_message, notification, put_item, put_message, set_notified, txn
from agent_inbox.vocab import GatewayError, not_answerable

SECRET_HEADER = "X-Agent-Inbox-Secret"  # C7.3: the header that carries Home Assistant's secret
# C7.3's pattern of an action the answer automation posts, its tag, its choice and its nonce captured: Later is no
# part of it, since the automation drops it. Used with `fullmatch`.
ACTION = re.compile(r"AINBOX:([0-9a-f]{16}):([1-9][0-9]?|[A-Z]|reply|read|done):([A-Za-z0-9_-]{22})")

_USER_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")  # C7.6's form of a Home Assistant user id: what a record may keep of one
# C7.3's body: its seven keys, each of which it must hold, and those of them that are text or null.
_KEYS = ("v", "action", "reply_text", "action_data", "user_id", "source_device_id", "source_device_name")
_TEXT_OR_NULL = ("reply_text", "user_id", "source_device_id", "source_device_name")
_PAUSED = ("writes_disabled", "breaker_tripped", "router_drift")  # C7.3: writes paused, each a 503
# The refusals of a tap whose nonce is no longer one of a card that can be answered (C7.3's H6 paragraph): a nonce that
# is void or unknown, as that of a card which a changed item's fresh card or a re-page has replaced; one issued for
# words the item no longer shows; and one past its day, the card having stood through it (R3 of the fix wave's round
# R, the coordinator's ruling: the card's other nonces are as old, so the line alone would leave an open item with no
# button). The line of each is queued with the item's own notification behind it (`Notifier.line_then_card`), which
# that queues only where a card whose buttons worked stood, or one was still on its way.
_CARD_AGAIN = ("nonce_invalid", "item_changed", "nonce_expired")

REPORT_KINDS = ("rate_limited", "notify_failed", "invalid_call")  # C7.4: what the package's script reports
DETAIL_MAX = 300  # C7.4: the characters a report's `detail` holds at most
_RATE_LIMIT = "rate limit"  # C7.4: what a `rate_limited` report's detail holds, in any case, when it names the limit
_REFUSED = "refused: "  # C7.4: what the detail of an `invalid_call` report begins with, before its names
_URL = "url"  # C7.4: the one field of the script's whose rule is configuration, the package's origin (C7.1)
# C7.4: the names of the fields that the script refuses a call for, as its detail spells them, joined by `, `.
_FIELDS = frozenset({"call", "v", "tag", "keys", "op", "title", "body", "level", "group", "url", "action_data",
                     "buttons", "button 1", "button 2", "button 3", "button 4"})

# By a nonce's kind (C7.5), the checks of a tap of its button and the tap's acceptance (C7.3), once H6 has passed:
# given the context, the item as H6 read it, the consumed nonce's row and `{"via", "reply_text", "user_id"}`, the
# via `iphone` or `watch`, each returns the `answer_id` it made or raises its refusal. Nothing awaits between H6's
# read and the call. A kind with no entry is refused `not_answerable`.
KINDS: dict[str, Callable[[Context, dict, sqlite3.Row, dict], Awaitable[str]]] = {}

# The intake looks this often at what its tasks left (`run`, `settle_left`): the cadence of the engine's tick.
LOOK_S = 5.0


@dataclass
class _Call:
    """What one call's `ha-answer` record keeps of it (C7.7), each None until the check that reads it has: the
    offered user id, at H3 and only in C7.6's form; the id of the device that is the phone, at the device check,
    which is what the record holds as `iphone` where `ha_iphone` names the phone by its pairing's name (`_record`);
    the action's tag and choice, its nonce's hash and the via, at H4. And whether the call reached H5, from where
    its nonce is spent and its refusal's line the gateway's."""
    ha_user_id: str | None = None
    iphone: str | None = None
    tag: str | None = None
    choice: str | None = None
    nonce_sha256: str | None = None
    via: str | None = None
    at_nonce: bool = False


def routes(ctx: Context) -> list[web.RouteDef]:
    """Home Assistant's calls, which pass the caps and no signature check (`api.app`)."""
    async def answer(request: web.Request) -> web.Response:
        return await _answer(ctx, request)

    async def report(request: web.Request) -> web.Response:
        return await _report(ctx, request)

    return [web.post("/v1/ha/answer", answer), web.post("/v1/ha/report", report)]


def refusal_line(err: GatewayError) -> tuple[str, dict] | None:
    """The line that a refusal from H5 on sends under the tag (C7.3's table, C11.5), as `Notifier.send_line` takes
    it, its code and its arguments; None for `nonce_used`, a second delivery, which sends none. `item_changed` is
    `changed`; `already_answered` the winner's line, `resolved`, or `not_sent` where it names no winner; writes
    paused, by the kill switch, the breaker or the copy's drift, `paused`; and any other refusal `not_sent`."""
    if err.code == "nonce_used":
        return None
    if err.code == "item_changed":
        return "changed", {}
    if err.code == "already_answered" and err.extra.get("winner"):
        return "resolved", {"winner": err.extra["winner"]}
    if err.code in _PAUSED:
        return "paused", {}
    return "not_sent", {}


def check_secret(ctx: Context, request: web.Request, now: float, *, strikes: bool) -> None:
    """H1: the call carries exactly one secret header, and the SHA-256 of its value, as sent, is the hash that
    gateway.toml keeps, compared in constant time (C7.3); else `ha_secret`. The refusal is logged by its code and
    its listener alone, raises `ha-refused` with `secret`, and, with `strikes`, the answer intake's, counts toward
    the breaker. The value and its hash go nowhere."""
    offered = request.headers.getall(SECRET_HEADER, ())
    digest = hashlib.sha256(offered[0].encode("utf-8", "surrogateescape")).hexdigest() if len(offered) == 1 else ""
    if hmac.compare_digest(digest, ctx.cfg.ha.secret_sha256):
        return
    log_event("ha.refused", code="ha_secret", listener=listener_of(request))
    _forged(ctx, "secret", now, strikes)
    raise GatewayError("ha_secret")


def check_source(ctx: Context, request: web.Request, now: float, *, strikes: bool) -> None:
    """H2: the client's address (`api.app.client_of`) is Home Assistant's, `ha_host` (C7.6); else `ha_source`,
    which raises `ha-refused` with `host` and, with `strikes`, counts toward the breaker. In `addresses` mode the
    client's address is the peer's; in `loopback` mode it is the one the caps read from the end of the forwarded
    header (C0.7, CC-77), so that a list a client wrote never reads as Home Assistant's host."""
    if client_of(request) == ctx.cfg.ha.host:
        return
    _forged(ctx, "host", now, strikes)
    raise GatewayError("ha_source")


def _forged(ctx: Context, word: str, now: float, strikes: bool) -> None:
    """A call refused for its secret or its source: `ha-refused` with `word`, and with `strikes` one count toward
    the breaker, whose third within 600 s trips it (C7.7)."""
    ctx.notifier.refused(word, now)
    if strikes:
        ctx.switches.note_ha_refusal(now)


async def _answer(ctx: Context, request: web.Request) -> web.Response:
    """`POST /v1/ha/answer`: C7.3's checks in their order, and the 202 of an accepted tap, `status`, the
    `answer_id` and `notified` false. A refusal for the secret is raised as it is, with `notified` false. Any other
    is first recorded, `ha-answer` with its code as the verdict (`_record`); then, from H5 on, its line is queued
    under the tag, in a transaction of its own, for the notifier's next step to post, and behind the line of a tap
    whose nonce is void, of other words or past its day (`_CARD_AGAIN`) the item's own notification, where a card
    whose buttons worked stood (`Notifier.line_then_card`: the line voids the tag's nonces and takes the card's place,
    and without the card again the phone would end on `Not sent` with no button for an item that still waits); and
    it is raised with `notified`, true from H5 on. A fault of the gateway's own is recorded too, by the code of the
    500 it is answered with, `internal`, and raised as it is: that answer carries no `notified` and the gateway sends
    no line, so the answer automation says that hera did not answer."""
    now = ctx.clock.now()
    try:
        check_secret(ctx, request, now, strikes=True)
    except GatewayError as err:
        raise _with_notified(err, False) from None
    call = _Call()
    try:
        answer_id = await _checked(ctx, request, call, now)
    except GatewayError as err:
        _record(ctx, call, err.code, now)
        line = refusal_line(err) if call.at_nonce else None
        if line is not None:
            code, args = line
            say = ctx.notifier.line_then_card if err.code in _CARD_AGAIN else ctx.notifier.send_line
            say(call.tag, code, now, **args)
        raise _with_notified(err, call.at_nonce) from None
    except Exception:
        _record(ctx, call, "internal", now)
        raise
    return json_response({"status": "accepted", "answer_id": answer_id, "notified": False}, 202)


async def _checked(ctx: Context, request: web.Request, call: _Call, now: float) -> str:
    """The checks from H2 on, in C7.3's order, and the tap's acceptance by its nonce's kind: the `answer_id`. `call`
    takes what each check reads as it passes, for the record. Nothing awaits before the kind's own checks."""
    cfg, db = ctx.cfg.ha, ctx.db
    check_source(ctx, request, now, strikes=True)
    body = _body(request)
    user_id = body["user_id"]
    call.ha_user_id = user_id if user_id is not None and _USER_ID.fullmatch(user_id) else None
    if user_id != cfg.user_id:  # H3: one that no user's device fired, null, among them
        ctx.notifier.refused("user", now)
        raise GatewayError("ha_user")
    phone = ctx.notifier.phone()
    if phone is None:
        raise GatewayError("ha_device")
    call.iphone = phone["device_id"]  # read once for the call: its record and its rate are this device's
    action = ACTION.fullmatch(body["action"])  # H4
    if action is None:
        raise GatewayError("ha_action")
    tag, choice, nonce = action.groups()
    via = "watch" if cfg.watch_id and body["source_device_id"] == cfg.watch_id else "iphone"
    call.tag, call.choice, call.nonce_sha256, call.via = tag, choice, nonces.hash_of(nonce), via
    its_tag = None if body["action_data"] is None else body["action_data"].get("tag")  # null holds no tag (C0.2)
    if its_tag is not None and its_tag != tag:
        raise GatewayError("ha_action")
    named = db.execute("SELECT id FROM items WHERE tag = ?", (tag,)).fetchone()
    if named is None:
        raise GatewayError("unknown_tag")
    call.at_nonce = True
    row = nonces.consume(db, nonce, tag, choice, now)  # H5
    item = get_item(db, named["id"])
    if item["display_digest"] != row["display_digest"]:  # H6
        raise GatewayError("item_changed")
    accept = KINDS.get(row["kind"])
    if accept is None:
        raise not_answerable(item)
    return await accept(ctx, item, row, {"via": via, "reply_text": body["reply_text"], "user_id": user_id,
                                         "iphone": call.iphone})


def _body(request: web.Request) -> dict:
    """C7.3's body: a JSON object that holds each of its seven keys, `v` the integer 1, `action` text, `reply_text`,
    `user_id` and the two source fields text or null, and `action_data` an object or null; anything else is
    `malformed`. A key it does not know is ignored (C0.2)."""
    body = json_body(request)
    if not (all(key in body for key in _KEYS)
            and type(body["v"]) is int and body["v"] == 1  # `true` is no 1
            and isinstance(body["action"], str)
            and all(body[key] is None or isinstance(body[key], str) for key in _TEXT_OR_NULL)
            and (body["action_data"] is None or isinstance(body["action_data"], dict))):
        raise GatewayError("malformed")
    return body


def _with_notified(err: GatewayError, notified: bool) -> GatewayError:
    """`err` as the intake answers it: the same refusal with `notified` beside its error (C7.3)."""
    return GatewayError(err.code, {**err.extra, "notified": notified}, err.retry_after_s, **err.args_)


def _record(ctx: Context, call: _Call, verdict: str, now: float, answer_id: str | None = None) -> None:
    """The `ha-answer` record of one call that carried the right secret (C7.7, §12.9), in the caller's transaction
    where there is one: the pseudo device, the `answer_id`, None for a refusal, the iPhone's id, what `call` holds,
    and `verdict`, `accepted` or the refusal's code. Ids, a key, a hash and codes: no text of the call.

    The iPhone's id is the one `ha_iphone` holds, whatever the verdict, where the key holds a device's id, as
    before it could hold anything else. Where it holds a pairing's name, the record holds no name, which is text:
    it holds the id of the device that was the phone at the call's device check (`_Call.iphone`), None for a call
    refused before that check or by it."""
    ha = ctx.cfg.ha
    append_audit(ctx.db, audit_body("ha-answer", now, device_id=HA_DEVICE, answer_id=answer_id,
                                    iphone=ha.iphone if ha.phone_name is None else call.iphone,
                                    tag=call.tag, choice=call.choice,
                                    nonce_sha256=call.nonce_sha256, ha_user_id=call.ha_user_id, via=call.via,
                                    verdict=verdict), now)


# Mark read and Done for now (C7.3's `read` and `done`).

async def _read(ctx: Context, item: dict, nonce: sqlite3.Row, given: dict) -> str:
    """A tap of Mark read: the kill switch and the breaker, then the item as the app's Mark read judges it
    (`writes._markable`), one held, claimed or decided `already_answered`. Accepted, in one transaction and at once,
    since nothing is held: the item marked read with the reason `read` (`writes._mark_read`), and what every close
    by a card leaves (`_closed_by_card`). The event streams are told."""
    now = ctx.clock.now()
    ctx.switches.check_writes(now)
    writes._markable(ctx.db, item, True, now)
    with txn(ctx.db):
        writes._mark_read(ctx, item, HA_DEVICE, now, noise=False)
        answer_id = _closed_by_card(ctx, "read", item["id"], nonce, given, now)
    ctx.bus.notify()
    return answer_id


async def _done(ctx: Context, item: dict, nonce: sqlite3.Row, given: dict) -> str:
    """A tap of Done for now: the kill switch and the breaker, then the chat as the app's Done for now judges it
    (`chats._chat`): `not_found` for an item that is no chat, and for one out of the unread stream, held or being
    sent among them, `already_answered` with the winner (`chats._chat_taken`). Accepted, in one transaction and at
    once: the chat closed `done_for_now` (`chats.close_done`), and what every close by a card leaves
    (`_closed_by_card`). The event streams are told."""
    now = ctx.clock.now()
    ctx.switches.check_writes(now)
    chat = chats._chat(ctx, item["id"])
    if chat is None:
        raise GatewayError("not_found")
    if chat["stream"] is None:
        raise chats._chat_taken(ctx, chat, now)
    with txn(ctx.db):
        chats.close_done(ctx, chat, now)
        answer_id = _closed_by_card(ctx, "done", chat["id"], nonce, given, now)
    ctx.bus.notify()
    return answer_id


def _closed_by_card(ctx: Context, op: str, item_id: str, nonce: sqlite3.Row, given: dict, now: float) -> str:
    """In the caller's transaction, what a Mark read or a Done for now from a card leaves beside the item it closed,
    and the new `answer_id`: its row of `answers` under the pseudo device (`writes.bind_write`), bound to the nonce,
    with no hold and no signature, `applied` from the start, and in its payload the via, the nonce's hash, the user
    id and `lined` `none`, since its outcome sends no line (C7.9); the item's other nonces void, since it has closed
    (C7.5); its close stamped as dealt with (`ha_arrivals.closed_at`), so that the withdrawal sends nothing for an
    item closed by its own notification (`policy.closed_by_own`); and the accepted `ha-answer` record."""
    db = ctx.db
    answer_id = new_uuid()
    payload = {"via": given["via"], "nonce_sha256": nonce["hash"], "ha_user_id": given["user_id"], "lined": NO_LINE}
    writes.bind_write(db, HA_DEVICE, answer_id, op, item_id,
                      writes.binding_sha256(HA_DEVICE, item_id, nonce["choice"], nonce["hash"]), None,
                      new_receipt("applied", None, None, now), payload, None, now)
    nonces.void_item(db, item_id)
    db.execute("UPDATE ha_arrivals SET closed_at = ? WHERE item_id = ?", (now, item_id))
    _record_taken(ctx, nonce, given, answer_id, now)
    return answer_id


def _record_taken(ctx: Context, nonce: sqlite3.Row, given: dict, answer_id: str, now: float) -> None:
    """The `ha-answer` record of a tap accepted as `answer_id` (`_record`), in the caller's transaction: what the
    consumed nonce's row and `given` say of the call, and the verdict `accepted`."""
    taken = _Call(ha_user_id=given["user_id"], iphone=given["iphone"], tag=nonce["tag"], choice=nonce["choice"],
                  nonce_sha256=nonce["hash"], via=given["via"])
    _record(ctx, taken, "accepted", now, answer_id)


# An answer (C7.3's `answer`).

async def _answer_option(ctx: Context, item: dict, nonce: sqlite3.Row, given: dict) -> str:
    """A tap of an answer button, the option that the nonce stands for: the answer call's checks (C3.3) without
    idempotency, the digest, the path and the outbox, in C7.3's order, and then its acceptance.

    What the checks read of the item's owner is read first, off the event loop (`writes._evidence`), and from there
    nothing is awaited, so that the checks and the write see one state of the store. The item is read again, since
    it may have changed while a steward's files were read: one whose display digest is no longer the one the nonce
    was issued for is `item_changed`, as at H6 and counting nothing toward the breaker, or the answer would be typed
    for words John never saw. Then the switches, the kill switch, the breaker, the copy's pause of the item's path,
    its session's pause and its host's reach (`writes._check_switches`); the item, held, claimed or decided
    `already_answered` with the winner, its kind, its needs-pane mark, its steward's readiness and the choice, an
    enabled option (`writes._check_item`), and `not_answerable` for one that no executor carries; the rule for a
    risky answer, `risky_needs_unlock` for an item not `routine` whose nonce was not issued for a button that asks
    for the unlock and is destructive; and last the rate of the iPhone, whose buckets the pseudo device spends
    (C7.7), so that a refused tap spends no token.

    Accepted, in one transaction (C7.3, C7.7): its row of `answers` under the pseudo device (`writes.bind_write`),
    bound to the nonce, with no hold and no signature, its receipt `accepted`, which C11.2 gives no line, and in its
    payload the choice, the via, the nonce's hash, the user id, the tap's arrival and the path; the item `sending`
    with the answer (`_answered`); and the accepted `ha-answer` record. No nonce is voided: `sending` is no close
    (C7.9). The event streams are told, and the answer is handed to a task of its own (`_dispatch`), which the
    context keeps until it ends (`_spawn`): as an executor takes a write, the pseudo device's, by its via, with the
    notification's signature for R1, which writes it to its task log (C8.2), and none for a steward's, which no
    request of a device's carried."""
    db, cfg, item_id = ctx.db, ctx.cfg, item["id"]
    arrived = ctx.clock.now()
    row, files = await writes._evidence(ctx, item_id)
    now = ctx.clock.now()
    item = get_item(db, item_id)
    if item is not None and item["display_digest"] != nonce["display_digest"]:
        raise GatewayError("item_changed")
    writes._check_switches(ctx, item_id, item, now)
    choice, via = nonce["choice"], given["via"]
    writes._check_item(ctx, item, {"choice": choice, "condition": None, "display_digest": nonce["display_digest"],
                                   "path": "notification", "outbox": False}, row, files, now)
    owner = item_id.partition(":")[0]
    if owner not in writes._EXECUTORS:
        raise not_answerable(item)
    if item["risk"]["level"] != "routine" and not (nonce["auth"] and nonce["destructive"]):
        raise GatewayError("risky_needs_unlock")
    ctx.switches.take_typed(given["iphone"], item["risk"]["level"] == "risky", now)
    answer_id, given_at = new_uuid(), ts(arrived)
    path = "watch" if via == "watch" else "notification"
    receipt = new_receipt("accepted", None, None, now)
    payload = {"choice": choice, "via": via, "nonce_sha256": nonce["hash"], "ha_user_id": given["user_id"],
               "given_at": given_at, "path": path}
    with txn(db):
        writes.bind_write(db, HA_DEVICE, answer_id, "answer", item_id,
                          writes.binding_sha256(HA_DEVICE, item_id, choice, nonce["hash"]), None, receipt, payload,
                          None, now)
        put_item(db, _answered(item, {
            "answer_id": answer_id, "by": HA_DEVICE, "device_id": None, "via": via, "path": path, "choice": choice,
            "choices": None, "condition": None, "text": None, "given_at": given_at, "hold_id": None, "due_at": None,
            "receipt": receipt, "decision": None}), now, ctx.tag_key)
        _record_taken(ctx, nonce, given, answer_id, now)
    ctx.bus.notify()
    signature = None if owner == "stq" else {"ha_nonce_sha256": nonce["hash"], "ha_user_id": given["user_id"],
                                             "ha_source": via}
    _spawn(ctx, answer_id, _dispatch(ctx, item_id, {
        "answer_id": answer_id, "device_id": HA_DEVICE, "path": via, "choice": choice, "condition": None,
        "given_at": given_at, "outbox": False, "hold_id": None, "signature": signature}))
    return answer_id


def _spawn(ctx: Context, answer_id: str, work: Coroutine) -> None:
    """Run `work`, which carries the accepted answer or reply `answer_id` to its owner, as a task that the context
    keeps under that id from its start until it ends (`Context.ha_tasks`): so that it is not collected while it is at
    work, a stop waits for it with the loops (`server._wind_down`), and the settle of what a task left passes over
    one whose task is still at work (`_at_work`)."""
    task = asyncio.get_running_loop().create_task(work)
    ctx.ha_tasks[answer_id] = task
    task.add_done_callback(lambda ended: ctx.ha_tasks.pop(answer_id, None))


def _at_work(ctx: Context, answer_id: str) -> bool:
    """Whether the task that carries the answer or the reply `answer_id` is still at work, or still to begin: the
    context keeps it and it has not ended."""
    task = ctx.ha_tasks.get(answer_id)
    return task is not None and not task.done()


def _answered(item: dict, answer: dict) -> dict:
    """`item` as an answer from its card leaves it at its acceptance (C1.4, C7.3), as a copy: `sending`, out of the
    stream, with no reason, since it has not left, and `answer` as its answer."""
    out = copy.deepcopy(item)
    out.update(state="sending", reason=None, answer=answer)
    out["stream"] = stream_of(out)
    return out


async def _dispatch(ctx: Context, item_id: str, write: dict) -> None:
    """The task of an accepted answer: `write`, the pseudo device's answer to `item_id` as an executor takes one,
    carried to the item's owner, as the applier of an app's answer carries one whose hold fell due
    (`writes._apply_answer`).

    Before anything is awaited, in one transaction, the item that is still `sending` with this answer takes C11.2's
    `Sending {key}` receipt, on the item and on the answer's row, and the event streams are woken; then its
    executor is awaited (`writes._EXECUTORS`), which writes the outcome. An answer whose item no longer holds it in
    `sending`, as when the engine closed the item on its own evidence before this task began, is sent nothing
    (`_not_sent`). An executor's failure, and one of the write before it, is logged as `ha.dispatch_failed` by its
    error's class alone, since what it says may quote a session, and what it left is settled at once, within the
    run (`_settle_or_keep`): the answer never stays `sending` with nothing said until a restart. A task that a stop
    cancels settles nothing: the next start does. The event streams are woken once more when the task ends."""
    db, now, answer_id = ctx.db, ctx.clock.now(), write["answer_id"]
    try:
        with txn(db):
            item = get_item(db, item_id)
            sending = item is not None and item["state"] == "sending" and holds_answer(item, HA_DEVICE, answer_id)
            if sending:
                receipt = writes._sending_receipt(write, now, ctx.cfg.tz)
                item = put_item(db, with_receipt(item, HA_DEVICE, answer_id, receipt), now, ctx.tag_key)
                record_receipt(db, HA_DEVICE, answer_id, receipt)
            else:
                log_event("ha.not_sent", target=item_id, answer=answer_id)
                _not_sent(ctx, item, answer_id, now)
        if sending:
            ctx.bus.notify()
            await writes._EXECUTORS[item_id.partition(":")[0]](ctx, item, write)
    except Exception as error:
        log_event("ha.dispatch_failed", target=item_id, answer=answer_id, error=type(error).__name__.lower())
        await _settle_or_keep(ctx, item_id, answer_id)
    finally:
        ctx.bus.notify()


async def _settle_or_keep(ctx: Context, item_id: str, answer_id: str) -> bool:
    """`_settle_failed` for the answer `answer_id` to `item_id`, whose task failed; or, when the settle fails too,
    as it may under the very fault that failed the task, a store locked past its timeout or full, the answer kept
    for the intake's next look, which makes the settle again (`Context.ha_unsettled`, `settle_left`), logged as
    `ha.settle_failed` by its error's class. Whether the settle took the item out of `sending`."""
    try:
        left = await _settle_failed(ctx, item_id, answer_id)
    except Exception as error:
        log_event("ha.settle_failed", target=item_id, answer=answer_id, error=type(error).__name__.lower())
        ctx.ha_unsettled[answer_id] = item_id
        return False
    ctx.ha_unsettled.pop(answer_id, None)
    return left


async def _settle_failed(ctx: Context, item_id: str, answer_id: str) -> bool:
    """The answer `answer_id` to `item_id`, whose task failed, settled by what the failure left, from its owner's
    record and never by a new call, as a start settles an answer whose executor a stop cut off (design §4.7); and
    whether the item left `sending`.

    - Its row of `answers` still `accepted`: the task failed at its first write, nothing was handed to an executor,
      and it is `Not sent`, the item back in its run (`_refuse_unsent`).
    - A card's, its row `sending`: the router executor's settle of a call cut off (`router.settle_cut_off`), by the
      newest call of R1 that the audit records for the answer and by the router's row. No call recorded, no key was
      pressed: `Not sent`, the item back in its run while its row is still open, else following the row. A call
      begun and never heard: `Uncertain` while the row is still open or cannot be read, since whether a key was
      pressed cannot be known. A call heard: what the executor makes of its reply. While the row says nothing yet
      of the answer, the item stays `sending` for the engine's rule 1, which reads the same row.
    - A steward's, its row `sending`: nothing here. The engine's tick settles it from its steward's lines and its
      send's row, `Not sent` where no send was made (`steward.settle_cut_off`), its executor no longer at work.
    - A declared poll's, its row `sending`: the declared executor's settle of an answer cut off
      (`declared.settle_cut_off`), from its send's row alone: `Not sent`, the item back `open`, where nothing was
      typed, and `Uncertain` where that cannot be known. One whose send this process still awaits stays `sending`,
      for the engine's tick, which makes the same settle.
    - An item that no longer holds the answer in `sending`: nothing, since it was settled meanwhile."""
    now = ctx.clock.now()
    if _refuse_unsent(ctx, item_id, answer_id, now):
        return True
    item = get_item(ctx.db, item_id)
    if item is None or item["state"] != "sending" or not holds_answer(item, HA_DEVICE, answer_id):
        return False
    if item_id.startswith("ask:"):
        return declared.settle_cut_off(ctx, item, now) is not None
    if not item_id.startswith("qna:"):
        return False
    return await router.settle_cut_off(ctx, item, now)


def _refuse_unsent(ctx: Context, item_id: str, answer_id: str, now: float) -> bool:
    """In one transaction, and whether anything was written: the answer `answer_id`, accepted for `item_id` and
    never handed to an executor, its row of `answers` still `accepted`, refused `Not sent`, C11.2's receipt of an
    answer that nothing was sent for. On an item still `sending` with it, the receipt goes on the row and on the
    item, and the item is `refused`, back in its run, where it takes an answer again (the coordinator's ruling on the
    notifier's Task 11b); a declared poll's, an `ask:` item, goes back `open` with no reason and its
    `marks.returned` as it was, its declaration standing, as C8.12's table has an answer for which nothing was
    typed and as its own executor leaves one (`executors.declared._moved`). On an item that left `sending`
    meanwhile, closed on its own evidence, it is given the receipt as its task would have given it (`_not_sent`),
    and the item stays as it is. Nothing was typed, so the line that its outcome sends under the tag is true
    (C7.9). Logged as `ha.unsent`. An answer whose row has moved on is left as it is."""
    db = ctx.db
    with txn(db):
        row = db.execute("SELECT state FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'answer'",
                         (HA_DEVICE, answer_id)).fetchone()
        if row is None or row["state"] != "accepted":
            return False
        item = get_item(db, item_id)
        if item is not None and item["state"] == "sending" and holds_answer(item, HA_DEVICE, answer_id):
            receipt = line_receipt("refused", "not_sent", now, ctx.cfg.tz)
            if item_id.startswith("ask:"):
                out = reopen(item, returned=item["marks"]["returned"])
            else:
                out = close(item, "refused", "refused", now, ctx.cfg.tz)  # `refused` keeps its escapes: no reach is read
            put_item(db, with_receipt(out, HA_DEVICE, answer_id, receipt), now, ctx.tag_key)
            record_receipt(db, HA_DEVICE, answer_id, receipt)
        else:
            _not_sent(ctx, item, answer_id, now)
    log_event("ha.unsent", target=item_id, answer=answer_id)
    return True


def settle_unsent(ctx: Context, now: float) -> int:
    """Each answer from a notification whose row of `answers` is still `accepted`, with no task of this process at
    work on it or still to begin (`_at_work`): its task was cut off before its first write, by a stop or by a failure
    whose own settle failed, and it is refused `Not sent`, its item, where that is still `sending` with it, back in
    its run (`_refuse_unsent`); and how many were. The start runs it, where no task is at work, and the intake's
    look (`settle_left`). One that cannot be settled is logged as `ha.settle_failed`, and keeps no other from its
    settle."""
    rows = ctx.db.execute("SELECT answer_id, target FROM answers WHERE device_id = ? AND op = 'answer' "
                          "AND state = 'accepted' ORDER BY created_at, rowid", (HA_DEVICE,)).fetchall()
    settled = 0
    for row in rows:
        if _at_work(ctx, row["answer_id"]):
            continue
        try:
            settled += _refuse_unsent(ctx, row["target"], row["answer_id"], now)
        except Exception as error:
            log_event("ha.settle_failed", target=row["target"], answer=row["answer_id"],
                      error=type(error).__name__.lower())
    return settled


def _refuse_unsent_reply(ctx: Context, chat_id: str, message: dict) -> bool:
    """John's reply `message` in the chat `chat_id`, accepted for the direct route and still `sending` with no send's
    row naming it, so that agent-deck was never called for it (the route writes that row before it awaits
    anything): refused `Not sent`, on the message and on its row of `answers`, by the route's own settle of a
    message cut off before its send (`conductor.settle_cut_off_message`); and whether it was. One that a send's row
    names is that row's, which the route settles itself at each tick of the engine (`conductor.settle_cut_off`). A
    settle that fails is logged as `ha.settle_failed`, and the next look makes it again
    (`_settle_unsent_replies`)."""
    try:
        return conductor.settle_cut_off_message(ctx, chat_id, message, ctx.clock.now())
    except Exception as error:
        log_event("ha.settle_failed", target=chat_id, answer=message["message_id"],
                  error=type(error).__name__.lower())
        return False


def _settle_unsent_replies(ctx: Context) -> int:
    """Each reply from a notification by the direct route still `sending` with no task of this process at work on it
    (`_at_work`), its task failed or cancelled: refused `Not sent` when no send's row names it
    (`_refuse_unsent_reply`); and how many were. A reply by the discussion route is the engine's tick's to settle
    (`discussion.settle_left`). A row whose data is not JSON is passed over."""
    rows = ctx.db.execute(
        "SELECT m.chat_id, m.data FROM messages AS m JOIN answers AS a ON a.device_id = ? AND a.op = 'message' "
        "AND a.answer_id = m.message_id "
        "WHERE CASE WHEN json_valid(m.data) THEN json_extract(m.data, '$.via') END = 'ha' "
        "AND CASE WHEN json_valid(m.data) THEN json_extract(m.data, '$.delivery.state') END = 'sending' "
        "AND CASE WHEN json_valid(a.payload) THEN json_extract(a.payload, '$.route') END = 'conductor' "
        "ORDER BY m.seq", (HA_DEVICE,)).fetchall()
    settled = 0
    for row in rows:
        message = json.loads(row["data"])
        if not _at_work(ctx, message["message_id"]):
            settled += _refuse_unsent_reply(ctx, row["chat_id"], message)
    return settled


async def settle_left(ctx: Context) -> int:
    """The intake's look at what its tasks left, at the clock's time, and how many answers and replies it settled:
    each answer whose task failed and whose settle failed too, settled again and kept while that fails
    (`_settle_or_keep`); each answer still `accepted` with no task at work (`settle_unsent`); and each reply by the
    direct route still `sending` with no task at work and no send's row (`_settle_unsent_replies`). The event
    streams are woken when anything was settled. What an owner settles itself while the gateway serves is left to
    it: a steward's answer and a discussion's reply to the engine's tick, a send's row to the conductor route, and
    a card whose row has yet to say anything to rule 1."""
    settled = 0
    for answer_id, item_id in list(ctx.ha_unsettled.items()):
        settled += await _settle_or_keep(ctx, item_id, answer_id)
    settled += settle_unsent(ctx, ctx.clock.now()) + _settle_unsent_replies(ctx)
    if settled:
        ctx.bus.notify()
    return settled


async def run(ctx: Context, stop: asyncio.Event) -> None:
    """The intake's look (`settle_left`), every LOOK_S until `stop` is set, the first a period after the serving
    began: the start has settled what the stop before it left. A look that fails is logged as `ha.look_failed` by
    its error's class, and the next one runs."""
    while True:
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), LOOK_S)
        if stop.is_set():
            return
        try:
            await settle_left(ctx)
        except Exception as error:
            log_event("ha.look_failed", error=type(error).__name__.lower())


def _not_sent(ctx: Context, item: dict | None, answer_id: str, now: float) -> None:
    """In the caller's transaction: the answer `answer_id`, accepted and then sent nothing, given C11.2's receipt
    of an answer that nothing was sent for, `refused`, `Not sent`, as the executors and the start's settle of a
    cut-off answer give it, so that its outcome's line says so under the tag (C11.5). Only while its receipt is
    still `accepted`, on its row and on the item that holds it: a receipt that the item's close gave it meanwhile
    stands."""
    receipt = line_receipt("refused", "not_sent", now, ctx.cfg.tz)
    if (item is not None and holds_answer(item, HA_DEVICE, answer_id)
            and item["answer"]["receipt"]["state"] == "accepted"):
        put_item(ctx.db, with_receipt(item, HA_DEVICE, answer_id, receipt), now, ctx.tag_key)
    row = ctx.db.execute("SELECT state FROM answers WHERE device_id = ? AND answer_id = ?",
                         (HA_DEVICE, answer_id)).fetchone()
    if row is not None and row["state"] == "accepted":
        record_receipt(ctx.db, HA_DEVICE, answer_id, receipt)


# A reply (C7.3's `reply`).

async def _reply(ctx: Context, item: dict, nonce: sqlite3.Row, given: dict) -> str:
    """A tap of Reply with John's text, `reply_text`: the checks of a message to the item's chat (C3.4) without
    idempotency, in C7.3's order, and then its acceptance. Nothing is awaited, so that the checks and the write see
    one state of the store.

    The item is read as the chat it is (`chats._chat`), None for an item that is no chat, and the reply's route is
    settled as the app's message's is (`chats.route_of`, by `_reply_captured`): the chat's own, or the direct route
    in a chat that a discussion binds where the chat's newest agent message is one that the director does not hold,
    the item has an ask and that message's ask is the item's (C7.3; John's decision of 2026-11-15); then the
    switches, the kill switch, the breaker and the pause of that route's path (`chats._check_switches`); the chat
    and the text, as the app's
    message takes them on that route (`chats._check_chat`), with `as_command` false and `confirm` null, which a
    notification can give neither, and no text read as empty: `not_found` for no chat, `already_answered` for one
    held or being sent and while a held Chat on an item of its session is under way, `needs_pane` for one with no
    text path (but not for a chat that only stands under a question of its session, CC-170: a card shows no such
    mark, so the reply is kept and its send refuses it, with Send again in the chat),
    `host_unreachable` on the direct route, `empty_text`, `text_too_long`, `confirm_command` for a line that a
    composer takes as a command, and to a steward `use_answer_bar` and `confirm_control`, so that what the app would
    have John confirm is never sent from a notification; and last the rate of the iPhone, whose buckets the pseudo
    device spends (C7.7), so that a refused tap spends no token.

    Accepted, in one transaction (C7.3, C7.7): John's message, `from` `john`, `via` `ha` with no device, its
    `message_id` the new `answer_id` and its text as it will be typed, bound to the chat's discussion, where it goes
    (C1.2), or to none where the direct route carries it, and `sending` from the start, since nothing holds it,
    stored under the source key of its turn, `turn:app:ha:<via>:<answer_id>`, so that the engine's reading of the
    turn takes it over, its event withheld for a Positron chat (C1.6); its row of `answers` under the pseudo device (`writes.bind_write`), op `message` on the
    chat, bound to the nonce, with no hold and no signature, its receipt `accepted`, and in its payload the route
    that carries it, the via, by which its turn's event is read again (`discussion.event_of`), the nonce's hash and
    the user id, and in a chat that a discussion binds what the chat showed, `shown` and `shown_kind`, read before
    the checks and kept here and never after, as the gateway's own newest agent message of the chat, since a
    notification names no message of it, and as `other` where that message is one shown after a hold
    (`_reply_captured`; C3.4, C7.3); and the accepted `ha-answer` record. No
    nonce is voided, and the chat stays where it is: a reply closes nothing (C7.9). The event streams are told, and the message is handed to a task of
    its own (`_carry`), which the context keeps until it ends (`_spawn`)."""
    db, now = ctx.db, ctx.clock.now()
    chat = chats._chat(ctx, item["id"])
    captured = _reply_captured(db, chat)
    route = chats.route_of(db, chat, captured)
    chats._check_switches(ctx, route, now, own_way=False)
    # `told` false: the card showed no mark of a question open in the session (CC-170), and a refusal here would
    # drop his words; the message is kept, and where the dialog still stands its send says so and offers Send again
    text = chats._check_chat(ctx, chat, {"text": given["reply_text"] or "", "as_command": False, "confirm": None}, now,
                             route, told=False)
    ctx.switches.take_typed(given["iphone"], False, now)
    answer_id, via, chat_id = new_uuid(), given["via"], chat["id"]
    message = blank_message(chat_id, answer_id, "john", ts(now))
    message.update(via="ha", text=text, binding=chat["chat"]["binding"] if route == "discussion" else None,
                   delivery=delivery("sending", SENDING_LINE))
    payload = {"route": route, "via": via, "nonce_sha256": nonce["hash"], "ha_user_id": given["user_id"],
               **(captured or {})}
    with txn(db):
        message = put_message(db, message, now, turn_key(ha_event(via, answer_id)), chat["positron"])
        writes.bind_write(db, HA_DEVICE, answer_id, "message", chat_id,
                          writes.binding_sha256(HA_DEVICE, chat_id, nonce["choice"], nonce["hash"]), None,
                          new_receipt("accepted", None, None, now), payload, None, now)
        _record_taken(ctx, nonce, given, answer_id, now)
    ctx.bus.notify()
    _spawn(ctx, answer_id, _carry(ctx, route, chat, message))
    return answer_id


def _reply_captured(db: sqlite3.Connection, chat: dict | None) -> dict | None:
    """What a notification's reply to `chat` captures of what the chat showed (C7.3, C3.4): a notification names no
    message of the chat, so it is the capture of the chat's own newest agent message, as for a body without
    `shown_message_id` (`chats.captured_of`); None for no chat and for one that binds no discussion. As for such
    a body, a message shown after a hold is never named so (`discussion.capture`): the reply may have been typed
    under the notification before that message was shown, so it is `other`, of the kind `none`, and held. The
    notification showed the item's ask, to which its nonce is bound by the display digest (C5.1), and nothing says
    that it showed the chat's newest message where the two differ, or where the item asks nothing, two asks that
    are both null being no match: a capture of the direct route's kind, `not_directors`, then becomes `not_newest`,
    which is handed over as `other` and held, so that John's words are typed at the session's prompt only under
    the message whose ask the notification carried (S7 of phase 2E's whole-branch review, and R5 of its fix
    wave's return)."""
    captured = chats.captured_of(db, chat, (False, None))
    if captured is None or captured["shown_kind"] != NOT_DIRECTORS:
        return captured
    newest = newest_message(db, chat["id"], "agent")
    shown = chat["ask"] is not None and newest is not None and newest[1]["ask"] == chat["ask"]
    return captured if shown else {**captured, "shown_kind": "not_newest"}


async def _carry(ctx: Context, route: str, chat: dict, message: dict) -> None:
    """The task of an accepted reply: John's `message`, `sending` as its acceptance stored it, carried into `chat` by
    the executor of `route`, the route it was accepted for (`chats._ROUTES`), R2's submit or agent-deck's send, which
    writes the outcome on the message and on its row of `answers`. An executor's failure is logged as
    `ha.dispatch_failed` by its error's class alone, since what it says may quote a session or John's text, and the
    message, left `sending`, is settled within the run as one whose executor was cut off is: by the direct route,
    at once, `Not sent` when no send's row names it (`_refuse_unsent_reply`), and else with its send's row, which
    the conductor route settles at the engine's next tick; by the discussion route, at a tick of the engine, from
    its turn's row, at once when R2 was never called for it and else once R2's bound has passed
    (`discussion.settle_left`). A task that a stop cancels settles nothing: the next start does
    (`server._settle_messages`). The event streams are woken when the task ends."""
    try:
        await chats._ROUTES[route](ctx, chat, message)
    except Exception as error:
        log_event("ha.dispatch_failed", target=chat["id"], answer=message["message_id"],
                  error=type(error).__name__.lower())
        if route == "conductor":
            _refuse_unsent_reply(ctx, chat["id"], message)
    finally:
        ctx.bus.notify()


KINDS["answer"] = _answer_option
KINDS["reply"] = _reply
KINDS["read"] = _read
KINDS["done"] = _done


# A report (C7.4).

async def _report(ctx: Context, request: web.Request) -> web.Response:
    """`POST /v1/ha/report`: the script's word that a notification did not go, and the 200 `{"ok": true}` of one
    taken. Its checks are the intake's first ones, in its order (C7.3): H0, the middleware's; H1, the secret; H2, the
    source; then the body's shape (`_report_body`). A refusal carries no `notified`, a report having no tap that a
    line could answer; one for the secret or the source raises `ha-refused` as the intake's does, and counts nothing
    toward the breaker (C7.7). The iPhone is not looked at: a report is taken while it is not active too.

    How each kind is read (CC-60), in one transaction with the report's record: `rate_limited` whose detail names
    the rate limit, holding `rate limit` in any case, is `ha-limit` (`Notifier.limited`); any other `rate_limited`,
    under which the package reports every warning of the companion app's notify module, and `notify_failed` are a
    failed notify, `ha-down` for the 600 s from it (`Sender.note_failed_report`); and `invalid_call` raises nothing,
    but for one that names `url`: the notification of its tag, where the tag is one's, turns `failed` (C7.5). A tag
    is a notification's once a body was accepted under it: the row of an item that only joined the summary, under
    whose tag nothing was sent, stays `summarized`, or the summary would lose count of it.

    An `invalid_call` whose detail names `url` among the script's own fields (`_refused_fields`) is a failed notify
    as well, read through that same path (M2 of the whole-branch review): the link's rule is the one that is
    configuration, the literal in the pasted package against gateway.toml's `origin` (C7.1), so such a refusal is
    not one body out of shape but every notification refused while the two disagree, which `ha-down` then says and
    health reads `down`. A detail that names any other field, or is in no form, raises nothing, as before.

    Each report taken is one `ha-report` record, with its kind and its tag and no word of its detail, and one or
    more log lines (`_log_report`). The event streams are told, since a notice or an item may have changed."""
    now = ctx.clock.now()
    check_secret(ctx, request, now, strikes=False)
    check_source(ctx, request, now, strikes=False)
    kind, detail, tag = _report_body(request)
    _log_report(kind, detail, tag)
    db = ctx.db
    with txn(db):
        if kind == "invalid_call":
            stands = None if tag is None else notification(db, tag)
            if stands is not None and stands["count"] > 0:
                set_notified(db, tag, stands["item_id"], now, ctx.tag_key, result="failed")
            if _URL in _refused_fields(detail):
                ctx.notifier.sender.note_failed_report(now)
        elif kind == "rate_limited" and _RATE_LIMIT in detail.casefold():
            ctx.notifier.limited(now)
        else:
            ctx.notifier.sender.note_failed_report(now)
        append_audit(db, audit_body("ha-report", now, device_id=None, kind=kind, tag=tag), now)
    ctx.bus.notify()
    return json_response({"ok": True})


def _report_body(request: web.Request) -> tuple[str, str, str | None]:
    """C7.4's body, as its kind, its detail and its tag: a JSON object whose `v` is the integer 1, whose `kind` is
    one of the three, whose `detail` is text of at most 300 characters and whose `tag` is a tag or null; anything
    else is `malformed`. A missing `tag` reads as null and a key it does not know is ignored (C0.2)."""
    body = json_body(request)
    v, kind, detail, tag = body.get("v"), body.get("kind"), body.get("detail"), body.get("tag")
    if not (type(v) is int and v == 1  # `true` is no 1
            and isinstance(kind, str) and kind in REPORT_KINDS
            and isinstance(detail, str) and len(detail) <= DETAIL_MAX
            and (tag is None or (isinstance(tag, str) and TAG.fullmatch(tag) is not None))):
        raise GatewayError("malformed")
    return kind, detail, tag


def _log_report(kind: str, detail: str, tag: str | None) -> None:
    """What the log keeps of a report taken (C7.4, §12.9). An `invalid_call` whose detail is `refused: ` followed by
    names of the script's own fields (`_FIELDS`) joined by `, ` is one `ha.invalid_call` line for each name, with the
    report's tag and `field` the name, its space made `_` (`title`, `button_2`). A detail in any other form, one
    with a name that is not the script's among them, is one such line with the detail by its length and SHA-256
    alone; and a report of another kind is one `ha.report` line with its kind, its tag and its detail so. The detail
    is given to the log as bytes, which it never prints: a word with a code's form, `timeout`, would go as it stands
    (`logrule.safe_value`)."""
    if kind != "invalid_call":
        log_event("ha.report", kind=kind, tag=tag, detail=_unread(detail))
        return
    names = _refused_fields(detail)
    if names:
        for name in names:
            log_event("ha.invalid_call", tag=tag, field=name.replace(" ", "_"))
    else:
        log_event("ha.invalid_call", tag=tag, detail=_unread(detail))


def _refused_fields(detail: str) -> list[str]:
    """The fields that an `invalid_call` report's `detail` names (C7.4), in its order: the names after `refused: `,
    joined by `, `, where each is one of the script's own (`_FIELDS`); none for a detail in any other form, one
    with a name that is not the script's among them, so that no text of a report is ever read as a field."""
    names = detail.removeprefix(_REFUSED).split(", ") if detail.startswith(_REFUSED) else []
    return names if names and all(name in _FIELDS for name in names) else []


def _unread(detail: str) -> bytes:
    """`detail` as the log takes a text it must not print: its UTF-8 bytes, a lone surrogate, which JSON's escapes
    can carry, kept as it came."""
    return detail.encode("utf-8", "surrogatepass")
