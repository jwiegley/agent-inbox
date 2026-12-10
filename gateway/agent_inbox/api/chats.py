"""John's chats, his messages, Send again and Done for now, and the steward calls Digest and D-n undo (design §6.6,
§7.3, §7.4, §7.6, §7.7, §7.8, §12.5, §12.7; contracts C2.2, C2.3, C3.1, C3.4, C8.6, C11.4, C11.6; CC-17, CC-18, CC-20,
CC-74): the chat calls, each write held like every write John makes in the app.

`POST /v1/chats` (C3.4, §7.8; the coordinator's ruling 1 of phase 2A) takes `{"session"}`: any session the catalog
lists, hera's or a remote's, opens its chat, `chat:<session>`, the one the store holds, else one made now
(`executors.conductor.session_chat`): a conductor's or a steward's as its conductor (`new_chat`: its conductor's name
and, for a steward, its topic), any other session's with source `conductor`, its route `discussion` where the director
has bound an active discussion for the session, else `conductor`, the direct route, with no binding (C1.2). A chat made
by this call holds no message and is out of the stream (`state` `done_for_now`, `stream` null, `reason` null,
`chat.turn` `john`; `executors.conductor.empty`) until John sends in it or the agent writes; an existing chat is
returned as it stands. It types nothing, so it is not held. A session id out of C0.5's form is `malformed`, and a
session the catalog does not list `chat_unavailable`. It is made and recorded as `chat` by the one block that Chat on
an item uses too (`executors.conductor.open_chat`).

`POST /v1/chats/{chat_id}/messages` (C3.4) takes John's text for a chat through its checks, the first failure its
refusal, in this order: the body's shape; the switches, the kill switch and the breaker; then, for a message whose
route is `discussion` or `conductor` (the chat's own, or the direct route for a reply under a message that the
director does not hold, below), the router copy's files and that route's path, by the three routes' one check
(`executors.router.writable_copy`; §12.7 check 3), which refuses no message: where it does not allow the write the
message goes by the direct route, the gateway's own way (`_check_switches`; C8.17, John's J84); idempotency, by
the device and the message id, bound to the chat id and the text (CC-18), a replay answering C3.1's
body again; the chat: not found, held or being sent, `already_answered`, the hold being the pending write (the
coordinator's ruling on Task 29), and one with no text path, `needs_pane`: a `pane` route, and a discussion route that
binds no discussion or whose copy lacks R2 (C8.9); a chat of the direct route whose session the reader reads
standing in a call's dialog, `chat_under_question`, whose line is the mark's own that the chat says beforehand
(`executors.conductor.under_question`; CC-170); on
the direct route, a session whose host's last listing failed, `host_unreachable` (C3.4); the text, as it would be
typed (`sanitize.outbound`: `empty_text`, `text_too_long`), and
one whose first non-blank character is `!` or `/` without `as_command`, `confirm_command` (§7.4), for every session
that the routes reach, Claude's, Codex's, Pi's or a tool not known by name, since each composer takes such a line as
a command; for a steward's chat, the steward's grammar
(`grammar.check_steward_text`, C8.6, SEC-1): a line in its answer grammar, `use_answer_bar`, and a control that
`confirm` does not name, `confirm_control` with its effect; and last the device's rate, so that a refused request spends
no token. Accepted, in one transaction: its hold, op `message`, on the chat; John's message, stored at once under the
source key that the chat shaper gives its turn, `turn:app:<device>:<message_id>`, so that the engine's reading of the
turn takes it over and no second copy is made, its delivery `in_hold`, its event withheld for a Positron chat (C1.6);
its row of `answers`, keyed by the device and the message id and bound to its tuple; and the `message` record, with the
request's signature and the hold's id, which no record of the hold's own names (the hold carries no answer id, so that a
device's journal is never told a message id as an answer's). The chat itself stays where it is: replying does not take
it out of the stream (§7.3).

A message that parks its chat (C3.4, CC-180, CC-181; John's J198 and J199 of 2026-12-08, and J210 of 2026-12-09).
The body's `park`, true, is for a message after which he goes on to something else: one that only sets a session
going or asks it one thing, sent from the fleet's summary, and since J210 any reply sent from the screen of a
chat that the Inbox brought him to, a typed one with his hold among them; which of its messages say so is the
page's to decide. The accepting transaction closes the chat as Done for now does (`_park`, `close_done`), so that
no row of it stands in the stream while the session works, on any device, and nothing notifies of his own message;
the reply to it brings the chat back once, as it brings back a chat that he put down himself
(`executors.conductor.match_replies`, withdrawal's rule 5). False, null and no key at all are a message as ever
(C0.2), anything else is `malformed`. It is no part of the
binding tuple, so a replay answers as the first call did and parks nothing anew; a message that is refused parks
nothing; and the `message` record and the row of `answers` keep its value. A chat that `POST /v1/chats` has just
made needs no flag of that call: it is empty and out of the stream already. A parked message that did not reach
its session brings the chat back into its run, once, whichever route carried it and wherever its delivery was
settled (`executors.discussion.back_undelivered`, with the states that say so); one that was sent and got no
reply leaves the chat put down. His Undo of a parked message brings the chat back as it stood before the message
parked it (`_unpark`; CC-181, John's J206): a row again where it was one, with the state and the reason that it
had, and out of the stream still where it was no row; the row of `answers` keeps what it was
(`park_from`). A hold that is dropped is no Undo: its message is `refused`, not sent, and brings the chat back as
any undelivered one does.

What the chat showed (C3.4, CC-74). A message's body and a Send again's may carry `shown_message_id`, the newest agent
message that the chat listed at the tap: `m-` and a seq, or null for none, anything else `malformed`, checked with the
body's shape on either route; a body without the key is accepted, and is not read as null (`_shown_given`). On the
route `discussion` the accepting transaction settles from it, and never after, the director's own name for that
message and its kind (`executors.discussion.capture`), kept in the payload of the write's row of `answers` as `shown`
and `shown_kind`: the message named, or without the key the chat's own newest agent message, but never a message
shown after a hold, which only the client's own naming of it names (a body without the key is then `other`, `none`,
and held), against the discussion that the turn goes to, the chat's binding for a message and the original's for a
Send again. The key is no part of the binding tuple, so a replay changes nothing of it; the submit hands it to R2
while the copy carries the handover (`executors.discussion`). In a chat that no discussion binds nothing is captured.

Which route carries it (C1.2, C3.4, CC-75; John's decision of 2026-11-15, as the coordinator's ruling 22 builds it).
A message goes by its chat's route, with one exception: in a chat that a discussion binds, while the approved copy
carries the handover, a message whose capture is of the kind `not_directors`, the message named being none of the
director's and the chat's newest agent message at acceptance, goes by the direct route (`route_of`). The capture is
therefore read before the route's checks (`captured_of`), nothing awaited between that read and the transaction that
keeps it, and the checks are those of the message's own route: the `conductor` path's pause, the host's last
listing and a steward's grammar for such a reply, as in a session with no discussion. It is stored with no binding,
its row's route `conductor`, which its applier, the settles of a message left `sending` and Send again read; nothing
is submitted to the director for it, and its capture is kept in its row all the same. A replay is checked on the
path of the route that its row keeps (`_kept_route`) and captures nothing anew. Every other capture goes to the
discussion as before, the name `other` among them, which the director holds.

The message's applier (`HOLD_APPLIERS["message"]`) moves the message to `sending` before anything is awaited, a chat
that a call made empty coming into its run of the stream with it (the plan's decision 6), and hands it to its route's
executor, the discussion route's being R2's (`executors.discussion.submit_turn`), which writes the outcome, and leaves
the message `sending`, its hold applied, when its submit told nothing and the discussion store could not be read,
since R2 may have saved the turn (the coordinator's ruling on Task 33, in 35c); the conductor
route's sends it into the session by agent-deck (`executors.conductor.send_message`), and its reply joins the chat at
the engine's ticks (`match_replies`). A message that its applier sends nothing has its hold dropped `not_sent`
(`NOT_SENT`), one whose hold falls due while a held Chat on an item of the chat's session is under way among them
(C3.3). The hold's `on_drop` settles a message still `in_hold` when its hold ends without taking effect:
`cancelled` on an undo, the app putting the text back in the composer, else `refused` with the drop's line, `Not sent:
gateway restarted` after a restart (C2.2, C3.1).

`POST /v1/chats/{chat_id}/messages/{message_id}/resend` (C3.4, CC-20, §7.7) is Send again, for a message that a turn
held before its send keeps, with Send again offered. It goes by the route that held the original (`_resend_route`;
John's decision of 2026-11-14): a discussion's turn held before its send, the message whose `binding` names its
discussion, is sent again as a new turn of that same discussion, by R2; a message of the direct route's, which binds
none, by the direct route, a reply that went by it in a chat that a discussion binds among them. A Send again of a
discussion's turn is judged at its own tap as a first send is (John's decision of 2026-11-15): where what the chat
shows then is of the direct route's kind while the copy carries the handover, no turn of the discussion could be
bound, and the new message goes by the direct route, with no binding, under that route's checks, a steward's
grammar on the original's text among them, which its first acceptance, for the discussion, did not make. Its checks,
in this order, the first failure its refusal:
the body's shape (`resend_id` a lowercase UUID v4 and `shown_message_id` in its form, `malformed`; `hold_ms`,
`invalid_hold`); the switches, and the copy's check of that route's path, `discussion` or `conductor`, which
refuses none and sends it by the direct route where the copy does not allow it (`_check_switches`); idempotency, by
the device and `resend_id` over the chat id and the original message's id, a replay answering its 202 again; the
chat, `not_found`, and one held or being sent, `already_answered`, and so while a held Chat on an item of the chat's
session is under way, its winner that Chat (C3.3); `resend_unavailable` unless the original message's delivery
offers `resend` and no Send again of it stands (`executors.conductor.sent_again`: one accepted and neither undone
nor dropped); then the route's own, as a first send's are: for a discussion's, `needs_pane` while the approved copy
lacks R2 (C8.9), and for the direct route's, `resend_needs_pane` for a session that the catalog no longer lists, a
context with no catalog listing none, `chat_under_question` while its session stands in a call's dialog (CC-170), and
`host_unreachable` while the catalog's last listing of the chat's host
failed; and last the device's rate. Accepted, in one transaction: its hold, op `resend`, on the chat; the new message,
John's, stored at once under `resend_id` with the original's text, `in_hold` with the hold, its `binding` the
original's discussion for a discussion's and none for the direct route's; its row of `answers`, keyed by the device
and `resend_id`, bound to its tuple, with the route and the original's id; the original's `resend` turned false; and
the `resend` record. C3.1's 202 body, `op` `resend`, `target` the chat and `message_id` the `resend_id`. Its applier
is the message's (`_apply_message`), which hands the new message to its route's executor (`_sender`): a
discussion's to R2 (`executors.discussion.submit_turn`), a turn of its own under `app:<device>:<resend_id>`, which
the director takes or holds as any turn of the inbox's, a turn held again offering Send again again; the direct
route's to `executors.conductor.send_again`: a fresh identity and baseline, the session's current conversation, the
direct route's delivery (C2.2; the coordinator's ruling 2 of phase 2A). Its `on_drop` settles the new message as a
message's does (`_message_dropped`) and offers the original's Send again once more (`_resend_dropped`).

`POST /v1/chats/{chat_id}/done` (C3.4, §7.3) is Done for now, which lives only in the app: it types nothing, so it
takes no typed-operation token and no path's pause, only the kill switch and the breaker (§13.10). It takes a chat in
the unread stream; one held or being sent, or out of the stream already, is `already_answered`, as Mark read refuses an
item. While held, an open chat is `held`, out of the stream with the undo strip, and a chat in another state of its
run, `uncertain`, is left as it is, so that an undo leaves it so. When the hold falls due its applier closes the chat
`done_for_now`, `Done for now {time}`, while it is still held or in its run, parked while a turn of John's is
unfinished, which that turn's reply brings back once (UX-9; withdrawal's rule 5).

`POST /v1/stewards/{name}/digest` and `POST /v1/decisions/{steward}/{decision}/undo` (C3.4) are held writes that type
`digest` and `D-<n> undo` into the steward's conductor session once their holds fall due, the line made then from the
hold's op and target and the steward and, for D-n undo, the decision kept in its `note`, typed operations on the
`conductor` path, its copy checked as the call is accepted, that change no item, their replies landing in the steward's
chat. A name that no steward's directory has is `not_a_steward`, and a decision that the steward's DECISIONS.md does not
hold `unknown_decision` (404s); D-n undo needs `confirmed: true`, and its text goes through the steward's own grammar,
as a chat message to it would, the confirmation naming its control (C8.6, C11.6). A steward has one held Digest (C3.4):
a Digest asked while one still waits on that steward's chat passes the same checks, places no second hold, counts no
typed operation, and is answered with the body of the hold that waits, whichever device asks (`_standing_digest`).

Every one of these calls is recorded under its op, `chat`, `message`, `resend`, `done`, `digest` or `undo-decision`,
accepted or refused, with the request's signature. A chat opened, Done for now, Digest and D-n undo, which name no
answer and no message, each name a `write_id` in their body, which their records keep (C3.1; `writes.signed_write`).
A message's and a Send again's id is bound by the first record that names it (C3.1; the fix wave's Task 50): the
record of a refusal keeps the hash of the binding tuple that was refused, and a request under an id that `answers`
holds no row for goes on only as what that first record refused (`writes.held_to_its_first_record`)."""
import copy
import json
import sqlite3
from collections.abc import Awaitable, Callable

from aiohttp import web

from agent_inbox import copycaps, ids
from agent_inbox.api.app import DEVICE, _refusal_recorded, json_body, json_response, request_sig
# The writes' own helpers, each kept in one copy there: C3.1's `hold_ms` and its 202, the binding tuple's hash, an id
# bound in `answers` and its replay, an id held to its first record, the states in which a write's hold or send is
# its pending write, the item a record names, a write that holds an item out of the stream, C3.1's 409 with its
# winner, the id that a write which is no answer and no message names and what its records keep of its request, and
# the steward calls' own: a steward's conductor session and files, and the hold that a steward call places.
from agent_inbox.api.writes import (_IN_FLIGHT, _already_answered, _held_by_write, _hold_body, _hold_ms, _named_item,
                                    _steward_files, bind_write, binding_sha256, held_to_its_first_record,
                                    named_write, place_typed, replay_bound, signed_write, steward_route)
from agent_inbox.api.dialog import held_chat_of, steward_of
from agent_inbox.appliers import HOLD_APPLIERS, NOT_SENT, Applier, NotSent
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.executors.conductor import (apply_typed, follow_catalog, give_back, open_chat, send_again,
                                             send_message, sent_again, session_chat, steward_note,
                                             steward_path_carried)
from agent_inbox.executors.discussion import (NOT_SENT_LINE, SENDING_LINE, SHOWN_MESSAGE_ID, app_event,
                                              back_undelivered, capture, delivery, record_delivery, repark,
                                              routed_direct, stored_message, submit_turn, turn_key, unfinished)
from agent_inbox.executors.router import writable_copy
from agent_inbox.grammar import check_steward_text
from agent_inbox.lifecycle import close, reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.receipts import new_receipt, writer_of
from agent_inbox.sanitize import looks_like_command, outbound, sanitize
from agent_inbox.store import get_item, put_item, put_message, txn
from agent_inbox.vocab import CHAT_UNDER_QUESTION, GatewayError

# The executor of each route that carries John's text (C1.2's `chat.route`): R2's queue, and agent-deck's send.
_ROUTES = {"discussion": submit_turn, "conductor": send_message}
_PATHS = {"discussion": "discussion", "conductor": "conductor"}  # the write path that each route takes (C10.1)


def routes(ctx: Context) -> list[web.RouteDef]:
    async def chat(request: web.Request) -> web.Response:
        """C3.4: the chat with any session the catalog lists, 200 with `{"chat_id", "created"}`, or the first refusal
        of `_open`. Its body names a `write_id` beside the session (C3.1): one that names none in its form, or one
        that is spent, is `malformed` first (`writes.signed_write`). Each is recorded as `chat`, with the device, the
        write's id and the chat, each where the request names it in its form. Named for its record, as each handler
        here is, so that it shadows no executor's `open_chat` (the coordinator's ruling on Task 35c, in 40d)."""
        device_id = request[DEVICE]["device_id"]
        named = {"device_id": device_id, "write_id": None, "target": None}
        with _refusal_recorded(ctx, request, "chat", **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        session_id = body.get("session")
        if isinstance(session_id, str) and ids.SESSION_ID.fullmatch(session_id):
            named["target"] = f"chat:{session_id}"
        with _refusal_recorded(ctx, request, "chat", **named):
            sig = signed_write(ctx, request, body.get("write_id"))
            opened = await _open(ctx, sig, device_id, session_id)
        return json_response(opened)

    async def message(request: web.Request) -> web.Response:
        """C3.4: John's text for the chat, held for `hold_ms` (C3.1): 202 with C3.1's body and the message's id, a
        replay's included, or the first refusal of `_message`. Each is recorded as `message`, with the device, the
        message id and the chat, each where the request names one in its form, and a refusal with the hash of the
        binding tuple it refused, once the body is read in its form (`_message`)."""
        device_id, chat_id = request[DEVICE]["device_id"], request.match_info["chat_id"]
        named = {"device_id": device_id, "message_id": None, "target": _named_item(chat_id)}
        with _refusal_recorded(ctx, request, "message", **named):
            body = json_body(request)
        named["message_id"] = _uuid(body.get("message_id"))
        with _refusal_recorded(ctx, request, "message", **named) as noted:
            accepted = _message(ctx, request, device_id, chat_id, body, noted)
        return json_response(accepted, 202)

    async def resend(request: web.Request) -> web.Response:
        """C3.4, CC-20: Send again, held for `hold_ms` (C3.1): 202 with C3.1's body and the new message's id, a
        replay's included, or the first refusal of `_resend`. Each is recorded as `resend`, with the device, the chat,
        the message to send again as `resend_of` and the new one's id, `resend_id`, as `message_id`, each where the
        request names one in its form, and a refusal with the hash of the binding tuple it refused, once the body is
        read in its form (`_resend`)."""
        device_id, chat_id, again = (request[DEVICE]["device_id"], request.match_info["chat_id"],
                                     request.match_info["message_id"])
        named = {"device_id": device_id, "message_id": None, "resend_of": _uuid(again), "target": _named_item(chat_id)}
        with _refusal_recorded(ctx, request, "resend", **named):
            body = json_body(request)
        named["message_id"] = _uuid(body.get("resend_id"))
        with _refusal_recorded(ctx, request, "resend", **named) as noted:
            accepted = _resend(ctx, request, device_id, chat_id, again, body, noted)
        return json_response(accepted, 202)

    async def done(request: web.Request) -> web.Response:
        """C3.4: Done for now, held for `hold_ms`: 202 with C3.1's body, or the first refusal of `_done`. Each is
        recorded as `done`, with the device, the write's id and the chat, each where the request names it in its
        form."""
        device_id, chat_id = request[DEVICE]["device_id"], request.match_info["chat_id"]
        named = {"device_id": device_id, "write_id": None, "target": _named_item(chat_id)}
        with _refusal_recorded(ctx, request, "done", **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, "done", **named):
            accepted = _done(ctx, request, device_id, chat_id, body)
        return json_response(accepted, 202)

    async def digest(request: web.Request) -> web.Response:
        """C3.4: Digest from a steward, held for `hold_ms`: 202 with C3.1's body, or the first refusal of `_digest`.
        Each is recorded as `digest`, with the device, the write's id and the steward, each where the request names
        it in its form."""
        device_id, name = request[DEVICE]["device_id"], request.match_info["name"]
        named = {"device_id": device_id, "write_id": None, "steward": _steward_name(name)}
        with _refusal_recorded(ctx, request, "digest", **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, "digest", **named):
            accepted = await _digest(ctx, request, device_id, name, body)
        return json_response(accepted, 202)

    async def undo(request: web.Request) -> web.Response:
        """C3.4: D-n undo of a steward's decision, confirmed, held for `hold_ms`: 202 with C3.1's body, or the first
        refusal of `_undo`. Each is recorded as `undo-decision`, with the device, the write's id, the steward and the
        decision, each where the request names it in its form."""
        device_id, steward, decision = (request[DEVICE]["device_id"], request.match_info["steward"],
                                        request.match_info["decision"])
        named = {"device_id": device_id, "write_id": None, "steward": _steward_name(steward),
                 "decision": decision if ids.DECISION.fullmatch(decision) else None}
        with _refusal_recorded(ctx, request, "undo-decision", **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, "undo-decision", **named):
            accepted = await _undo(ctx, request, device_id, steward, decision, body)
        return json_response(accepted, 202)

    return [web.post("/v1/chats", chat),
            web.post("/v1/chats/{chat_id}/messages", message),
            web.post("/v1/chats/{chat_id}/messages/{message_id}/resend", resend),
            web.post("/v1/chats/{chat_id}/done", done),
            web.post("/v1/stewards/{name}/digest", digest),
            web.post("/v1/decisions/{steward}/{decision}/undo", undo)]


def _uuid(value: object) -> str | None:
    """`value` when it is a lowercase UUID v4 (C0.5), the form of a message id and a resend id; else None."""
    return value if isinstance(value, str) and ids.UUID4.fullmatch(value) else None


def _steward_name(name: str) -> str | None:
    """`name` for a record to name, when it has C0.5's form of a steward's name; any other text names none."""
    return name if ids.STEWARD.fullmatch(name) else None


def _chat(ctx: Context, chat_id: str) -> dict | None:
    """The chat that `chat_id` names, whole, as the catalog's row of its session has it now, written so when it moved
    (`executors.conductor.follow_catalog`): its Positron flag, by which the call's message is stored and served
    (C1.6), and the direct route for a chat made while the catalog lacked its session (C1.2). None for an id that
    names no stored chat, or an item that is none."""
    item = get_item(ctx.db, chat_id) if chat_id.startswith("chat:") else None
    return follow_catalog(ctx, item, ctx.clock.now()) if item is not None and item["chat"] is not None else None


# A chat with any session (C3.4, §7.8; the coordinator's ruling 1 of phase 2A).

async def _open(ctx: Context, sig: dict, device_id: str, session_id: object) -> dict:
    """The chat that `session_id` opens, `{"chat_id", "created"}`, for the request whose record keeps `sig`, its
    signature with the device and the write's id (`writes.signed_write`): `session` a session id of C0.5's form, else
    `malformed`; a session that the catalog lists, else `chat_unavailable`; then `chat:<session>`, the stored one, else
    made empty by `executors.conductor.session_chat`, and recorded as `chat`, with the chat and whether it was made
    (`executors.conductor.open_chat`)."""
    if not (isinstance(session_id, str) and ids.SESSION_ID.fullmatch(session_id)):
        raise GatewayError("malformed")
    now = ctx.clock.now()
    chat = await session_chat(ctx, session_id, now)
    if chat is None:
        raise GatewayError("chat_unavailable")
    return open_chat(ctx, chat["id"], chat, device_id=device_id, target=chat["id"], sig=sig, now=now)


# John's message (C3.4, §7.4).

def _message(ctx: Context, request: web.Request, device_id: str, chat_id: str, body: dict, noted: dict) -> dict:
    """The checks of John's text for `chat_id`, in their order, and then its acceptance (`_accept`) or its replay
    (`_replay`): C3.1's 202 body with the message's id. Nothing is awaited, so that the checks that read the store and
    the write see one state of it. The binding tuple's hash is `noted` as soon as the body is read in its form, for
    the record of whatever refuses the message after (`api.app._refusal_recorded`), and an id that `answers` holds no
    row for is held to the first record that names it, where a replay is held to its row
    (`writes.held_to_its_first_record`)."""
    given = _message_given(body)
    binding = noted["binding_sha256"] = binding_sha256(chat_id, given["text"])
    now = ctx.clock.now()
    chat = _chat(ctx, chat_id)
    bound = ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?",
                           (device_id, given["message_id"])).fetchone()
    captured = None if bound is not None else captured_of(ctx.db, chat, given["shown"])
    route = route_of(ctx.db, chat, captured) if bound is None else _kept_route(bound, "message") or route_of(
        ctx.db, chat, None)
    route = _check_switches(ctx, route, now)
    if bound is not None:
        return _replay(ctx, request, bound, binding, now)
    held_to_its_first_record(ctx.db, device_id, given["message_id"], "message", binding)
    text = _check_chat(ctx, chat, given, now, route)
    ctx.switches.take_typed(device_id, False, now)
    return _accept(ctx, request, device_id, chat, given, text, binding, now, route, captured)


def captured_of(db: sqlite3.Connection, chat: dict | None, shown: tuple[bool, str | None]) -> dict | None:
    """What a message to `chat`, whose body names `shown` (`_shown_given`), captures of what the chat showed
    (`executors.discussion.capture`; C3.4), against the chat's binding, where the turn would go; None for no chat
    and for one that binds no discussion, on which nothing is captured. It is read before the route's checks, since
    the capture decides the route (`route_of`), and kept by the accepting transaction: nothing is awaited between
    the two, so that they see one state of the store, and only `messages` is read."""
    if chat is None or chat["chat"]["route"] != "discussion" or chat["chat"]["binding"] is None:
        return None
    return capture(db, chat["id"], chat["chat"]["binding"], *shown)


def route_of(db: sqlite3.Connection, chat: dict | None, captured: dict | None) -> str | None:
    """The route that carries a message to `chat` whose capture is `captured` (`captured_of`; C1.2, C3.4): the
    chat's own, but `conductor`, the direct route, for a message in a chat that a discussion binds whose capture is
    of the direct route's kind while the approved copy carries the handover
    (`executors.discussion.routed_direct`; John's decision of 2026-11-15): John wrote it under a message that the
    director does not hold, which is the chat's newest agent message, so that no turn of the discussion could be
    bound to it. None for no chat."""
    if chat is None:
        return None
    return "conductor" if captured is not None and routed_direct(db, captured) else chat["chat"]["route"]


def _kept_route(bound: sqlite3.Row, op: str) -> str | None:
    """The route that the write bound already under a replayed id was accepted for, as its row of `answers` keeps it
    in its payload, so that a replay is checked on the path of that route and captures nothing anew, whatever the
    chat has taken since (C3.1, C3.4); None for a row of another op, whose replay is refused as it is, and for a
    payload that names no route."""
    if bound["op"] != op:
        return None
    try:
        route = json.loads(bound["payload"]).get("route")
    except (TypeError, ValueError, AttributeError):
        return None
    return route if route in _PATHS else None


def _message_given(body: dict) -> dict:
    """C3.4's body of a message: `message_id` a lowercase UUID v4, `text` text, `as_command` a boolean, `confirm`
    text or null, `park` a boolean or null (CC-180) and `shown_message_id` in its form (`_shown_given`), else
    `malformed`; then `hold_ms` (`_hold_ms`). A key the body lacks reads as null (CC-3), so that a body without
    `park` parks nothing, as one that says false or null; but `shown_message_id`, whose absence is kept as `shown`
    gives it."""
    message_id, text, as_command, confirm, park = (body.get(name) for name in (
        "message_id", "text", "as_command", "confirm", "park"))
    if not (_uuid(message_id) and isinstance(text, str) and isinstance(as_command, bool)
            and (confirm is None or isinstance(confirm, str)) and (park is None or isinstance(park, bool))):
        raise GatewayError("malformed")
    shown = _shown_given(body)
    return {"message_id": message_id, "text": text, "as_command": as_command, "confirm": confirm, "shown": shown,
            "park": park is True, "hold_ms": _hold_ms(body)}


def _shown_given(body: dict) -> tuple[bool, str | None]:
    """C3.4's `shown_message_id` of a message's or a Send again's `body`, as `(whether the body names what the chat
    showed, the message's id)`: `(False, None)` for a body without the key, as a build that names no message sends
    it, which is not read as null (C0.2); `(True, None)` for null, the chat having listed no agent message; `(True,
    <id>)` for an id in its form, `m-` and a seq (C2.2); and `malformed` for anything else. The pair is what
    `executors.discussion.capture` takes as `named` and `message_id`."""
    if "shown_message_id" not in body:
        return False, None
    shown = body["shown_message_id"]
    if shown is not None and not (isinstance(shown, str) and SHOWN_MESSAGE_ID.fullmatch(shown)):
        raise GatewayError("malformed")
    return True, shown


def _check_switches(ctx: Context, route: str | None, now: float, *, own_way: bool = True) -> str | None:
    """§12.7 check 3's switches for a message of John's whose route is `route` (`route_of`), and the route that
    carries it. `writes_disabled` and `breaker_tripped` first (`Switches.check_writes`), which refuse every write.
    Then, for a route `discussion` or `conductor`, the three routes' one check of the copy and that route's path
    (`executors.router.writable_copy`): while it allows the write, the route is `route`. While it does not,
    `router_drift`, no copy approved, its files not matching their hashes, which the check itself settles into the
    paused paths, or the path paused, the message is not refused: it goes by the direct route, `conductor`, by the
    gateway's own way, which needs no copy (`executors.conductor._own_way`; John's J84, the gateway acts itself). A
    chat with no text path, and no chat, takes no path's pause: its refusal is the chat's own. Not `own_way`, as
    for a reply from a notification, which is not held (C7.3), the path's refusal stands as it was."""
    ctx.switches.check_writes(now)
    if route not in _PATHS:
        return route
    try:
        writable_copy(ctx, now, _PATHS[route])
    except GatewayError as refusal:
        if refusal.code != "router_drift" or not own_way:
            raise
        return "conductor"
    return route


def _replay(ctx: Context, request: web.Request, bound: sqlite3.Row, binding: str, now: float) -> dict:
    """The message the device bound already under this id (C3.1, CC-18), with the same chat and text, replayed as an
    answer is (`writes.replay_bound`): C3.1's body with `replayed`."""
    due_at = replay_bound(ctx, request, bound, "message", binding, now, message_id=bound["answer_id"],
                          hold_id=bound["hold_id"])
    return _accepted(bound["hold_id"], due_at, "message", bound["target"], bound["answer_id"], replayed=True)


def _check_chat(ctx: Context, chat: dict | None, given: dict, now: float, route: str | None = None, *,
                told: bool = True) -> str:
    """The chat's checks and the text's, in their order, and the text as it will be typed (§7.4), for a message that
    `route` carries, the chat's own route with none given, and the direct route for a reply that goes by it in a
    chat that a discussion binds (`route_of`), which then meets the direct route's checks, the host's and a
    steward's grammar, and none of the discussion route's: `not_found`; a chat
    held or being sent, `already_answered` with the winner, as an answer to it would be; a held Chat on an item of the
    chat's session under way (`dialog.held_chat_of`), `already_answered` with that Chat as the winner, so that no text
    of John's reaches the open menu or dialog (C3.3); no text path, `needs_pane`: a
    chat whose route is `pane`, or `discussion` with no discussion bound or while the approved copy lacks R2 (C8.9),
    and `chat_under_question`, in the mark's own words, for the direct route's while the chat is marked as under
    a question of its session (CC-170), which the app's
    composer showed him beforehand; but not with `told` false, for a reply from a notification's card, which showed
    no such mark and whose words a refusal would drop: it is kept, and refused at its send as ever (`menu`); on
    the direct route, `host_unreachable` while the catalog's last listing of the chat's host failed (C3.4), after the
    chat's checks and before the text's; the text through the sanitizer of outbound text (`empty_text`,
    `text_too_long`); a command without `as_command`, `confirm_command`, asked of the text as the composer would
    receive it, its first non-blank character `!` or `/`, whatever the session's tool, since Claude's, Codex's and
    Pi's composers each take such a line as a command, and a tool not known by name fails closed; and for a
    steward's chat by the conductor route, the steward's grammar on every line of the text (C8.6): `use_answer_bar`,
    or `confirm_control` for a control that `confirm` does not name, its effect naming the steward and its topic
    (C11.6). Whether the chat is a steward's is decided at the tap by the union of what names one (`dialog.steward_of`):
    the stored asker's `steward`, its `conductor` of a steward's form, or the catalog's row of the session, so that a
    chat stored without its steward's name still fails closed (design §7.4 step 6, SEC-1)."""
    if chat is None:
        raise GatewayError("not_found")
    if chat["state"] in _IN_FLIGHT:
        raise _chat_taken(ctx, chat, now)
    holding = held_chat_of(ctx.db, chat["chat"]["session_id"])
    if holding is not None:
        raise _already_answered(ctx.db, holding, None, None, now)
    route = route or chat["chat"]["route"]
    if route not in _ROUTES or (route == "discussion" and (chat["chat"]["binding"] is None
                                                           or not copycaps.of(ctx.db).r2)):
        raise GatewayError("needs_pane")
    if route == "conductor":
        if told and chat["marks"]["needs_pane"] == CHAT_UNDER_QUESTION:
            # its session stands in a call's dialog, read anew at this call (`_chat`): refused in the mark's own words
            raise GatewayError("chat_under_question")
        _check_host(ctx, chat)
    text = outbound(given["text"])
    if looks_like_command(text) and not given["as_command"]:
        raise GatewayError("confirm_command")
    bound = steward_of(ctx, chat["chat"]["session_id"], chat) if route == "conductor" else None
    if bound is not None:
        check_steward_text(text, given["confirm"], steward=bound[0], topic=bound[1], tz=ctx.cfg.tz)
    return text


def _check_host(ctx: Context, chat: dict) -> None:
    """C3.4's check of the direct route's host: `host_unreachable` while the catalog's last listing of the chat's host
    failed. A host that the catalog has not tried is no host known to be down."""
    host = chat["asker"]["host"]
    reach = None if ctx.catalog is None else ctx.catalog.hosts().get(host)
    if reach is not None and not reach.reachable:
        raise GatewayError("host_unreachable", host=host)


def _accept(ctx: Context, request: web.Request, device_id: str, chat: dict, given: dict, text: str, binding: str,
            now: float, route: str, captured: dict | None) -> dict:
    """The message accepted for `route` (`route_of`), in one transaction (§12.9): its hold, op `message`, on the chat,
    due `hold_ms` from now; John's message of `text`, as it will be typed, stored under its turn's source key,
    `in_hold` with the hold, its `binding` the chat's, where it goes (C1.2), and none where the direct route
    carries it, in a chat that a discussion binds too, since it is no turn of that discussion (C2.2); its row of
    `answers`, bound to its tuple, with the route that carries it, which its applier, the settles and a replay
    read, and its delivery's state, and in a chat that a discussion binds with what the chat showed, `shown` and
    `shown_kind`, `captured`, read against the chat's binding before the route's checks and kept here and never
    after (`captured_of`; C3.4); the chat parked, for a message that says `park` (`_park`; CC-180); and the `message`
    record, with the request's signature, the hold's id and whether it parked. C3.1's 202 body."""
    sig, db, message_id = request_sig(request), ctx.db, given["message_id"]
    with txn(db):
        hold = ctx.holds.place(device_id, "message", chat["id"], given["hold_ms"], now, request_sig=sig)
        held = delivery("in_hold", None, hold_id=hold["hold_id"], due_at=hold["due_at"])
        message = blank_message(chat["id"], message_id, "john", ts(now))
        message.update(via="app", device_id=device_id, text=text, delivery=held,
                       binding=chat["chat"]["binding"] if route == "discussion" else None)
        put_message(db, message, now, turn_key(app_event(device_id, message_id)), chat["positron"])
        was = _park(ctx, chat["id"], now) if given["park"] else None
        payload = {"route": route, "as_command": given["as_command"], "confirm": given["confirm"],
                   "hold_ms": given["hold_ms"], "park": given["park"], **({} if was is None else {"park_from": was}),
                   **(captured or {})}
        bind_write(db, device_id, message_id, "message", chat["id"], binding, hold["hold_id"],
                   new_receipt(held["state"], None, None, now), payload, sig, now)
        append_audit(db, audit_body("message", now, request_sig=sig, device_id=device_id, message_id=message_id,
                                    target=chat["id"], hold_id=hold["hold_id"], park=given["park"],
                                    verdict="accepted"), now)
    ctx.bus.notify()
    return _accepted(hold["hold_id"], hold["due_at"], "message", chat["id"], message_id, replayed=False)


def _park(ctx: Context, chat_id: str, now: float) -> dict | None:
    """In the transaction that accepts a message which says `park` (C3.4, CC-180), the message stored already: the
    chat `chat_id` put down as Done for now puts one down, and parked on that message, his turn unfinished
    (`discussion.unfinished`). A chat in its run of the stream, and one that a call made empty, which the message's
    applier would else bring into its run (`_apply_message`), is closed by Done for now's own close (`close_done`):
    `done_for_now`, `Done for now {time}`, out of the stream. A chat done for now already keeps its reason and is
    parked. One that left the stream for another reason stays as it left: it is no row, and what brings it back is
    that reason's own. The turn's end unparks it as it unparks any (`discussion.repark`), the reply to the
    message brings it back once, and so does the message's own end where it did not reach the session
    (`discussion.back_undelivered`).

    Returned, for the message's row of `answers` to keep as `park_from` (CC-181): what the chat was where the park
    closed it, its state and its reason, which with `chat.parked` are all that the close of a chat changes (a chat
    keeps its own escapes, `escapes.closed_escapes`), and the reason that the close gave it, `left`, by which his
    Undo knows the chat for one that is still as this message parked it (`_unpark`). None where the park closed
    nothing."""
    chat = get_item(ctx.db, chat_id)
    if chat is None or chat["chat"] is None:
        return None
    if chat["stream"] is not None or (chat["state"] == "done_for_now" and chat["reason"] is None):
        closed = close_done(ctx, chat, now)
        return {"state": chat["state"], "reason": chat["reason"], "left": closed["reason"]}
    if chat["state"] == "done_for_now" and not chat["chat"]["parked"]:
        put_item(ctx.db, {**chat, "chat": {**chat["chat"], "parked": unfinished(ctx.db, chat_id)}}, now, ctx.tag_key)
    return None


def _unpark(ctx: Context, chat_id: str, payload: object, now: float) -> None:
    """In the transaction of his Undo of a message that parked its chat (C3.4, CC-181; John's J206), the message
    `cancelled` already: the chat `chat_id` as it stood before that message parked it, from what the message's row
    keeps of it (`park_from`, `_park`): the state and the reason that it had, in its run of the stream again where
    it was in one, and parked no longer, with everything else as it is. So a chat that was a row is a
    row again, where his words go back to its composer; one that a call had made empty is empty again, as an undone
    message that parked nothing leaves it; and one that the park closed nothing of is left alone. Only a chat that is
    still as the message parked it is put back: done for now with the reason that this park gave it. One that
    something brought into the stream meanwhile, or that left again for another reason, stays where it then is."""
    was = payload.get("park_from") if isinstance(payload, dict) else None
    chat = get_item(ctx.db, chat_id)
    if not isinstance(was, dict) or chat is None or chat["chat"] is None:
        return
    if chat["reason"] != was.get("left"):  # no longer done for now by this park's own close
        return
    out = copy.deepcopy(chat)
    out.update(state=was["state"], reason=was["reason"])
    out["chat"]["parked"] = False
    out["stream"] = stream_of(out)
    put_item(ctx.db, out, now, ctx.tag_key)


def _accepted(hold_id: str, due_at: str | None, op: str, target: str, message_id: str, *, replayed: bool) -> dict:
    """C3.1's 202 body of a message or a Send again, op `op`, every key in its order, with the new message's id
    (C3.4)."""
    return {**_hold_body(hold_id, due_at, op, target, replayed=replayed), "message_id": message_id}


def _bound(db: sqlite3.Connection, hold_id: str) -> sqlite3.Row | None:
    """The row of `answers` of the message that the hold `hold_id` holds, a message's or a Send again's, which names
    the message's device and id, as the hold does not; None for a hold that neither call placed."""
    return db.execute("SELECT device_id, answer_id, payload FROM answers WHERE hold_id = ? AND op IN ('message', "
                      "'resend')", (hold_id,)).fetchone()


async def _apply_message(ctx: Context, hold: dict) -> NotSent | None:
    """`HOLD_APPLIERS["message"]` and `HOLD_APPLIERS["resend"]`: John's message carried to its route's executor once its
    hold falls due (§7.4 step 2), a Send again's to the executor of the route that held its original (`_sender`, C3.4).
    Before anything is awaited, in one transaction, the message still `in_hold` is set `sending`, on the message
    and on its row of `answers`, and the event streams are woken; then its route's executor is awaited with the chat
    and the message, and writes the outcome. A chat that a call made empty (`executors.conductor.empty`:
    `done_for_now` with no reason) comes into its run of the stream in that transaction (`lifecycle.reopen`; the plan's
    decision 6), so that an undo or a drop before it leaves the chat empty. A hold that no message call placed, a
    message its hold no longer holds, a chat no longer stored and a route that no executor carries are sent nothing,
    which the applier returns (`NOT_SENT`): the hold manager drops the hold `not_sent`, and its `on_drop` settles a
    message still `in_hold` `refused`, `Not sent` (`_message_dropped`; the coordinator's ruling on Tasks 30c and 31, in
    35c). So is a message, or a Send again, whose hold falls due while a held Chat on an item of the chat's session
    is under way (`dialog.held_chat_of`), accepted before that Chat was: no text of John's reaches the open menu or
    dialog (C3.3), and a Send again's original offers Send again once more."""
    db, now = ctx.db, ctx.clock.now()
    with txn(db):
        bound = _bound(db, hold["hold_id"])
        key = None if bound is None else turn_key(app_event(bound["device_id"], bound["answer_id"]))
        message = None if key is None else stored_message(db, key)
        chat = get_item(db, hold["target"])
        send = None if bound is None else _sender(hold["op"], json.loads(bound["payload"])["route"])
        held = message is not None and message["delivery"]["state"] == "in_hold"
        if not held or chat is None or send is None:
            log_event("message.not_sent", target=hold["target"], hold=hold["hold_id"])
            return NOT_SENT
        if chat["chat"] is not None and held_chat_of(db, chat["chat"]["session_id"]) is not None:
            log_event("message.not_sent", target=hold["target"], hold=hold["hold_id"], cause="held_chat")
            return NOT_SENT
        message = put_message(db, {**message, "delivery": delivery("sending", SENDING_LINE)}, now, key,
                              chat["positron"])
        record_delivery(db, bound["device_id"], bound["answer_id"], message["delivery"], None, now)
        if chat["chat"] is not None and chat["state"] == "done_for_now" and chat["reason"] is None:
            chat = put_item(db, reopen(chat), now, ctx.tag_key)
    ctx.bus.notify()
    await send(ctx, chat, message)
    return None


def _sender(op: str, route: str) -> Callable[[Context, dict, dict], Awaitable[object]] | None:
    """The executor that carries a message of the write `op` accepted for `route`: the route's (`_ROUTES`), None for
    a route that none carries, but that a Send again on the direct route has that route's own
    (`executors.conductor.send_again`), a new identity and baseline. A Send again accepted for its discussion is a
    turn of it as a first send is, R2's (`executors.discussion.submit_turn`), and never the direct route's (C3.4):
    the route is the one that the acceptance settled and the row keeps (`_resend_route`)."""
    return send_again if (op, route) == ("resend", "conductor") else _ROUTES.get(route)


def _message_dropped(ctx: Context, hold: dict) -> None:
    """The `on_drop` of a message, in the transaction that ends its hold: the message, while still `in_hold`,
    `cancelled` for an undo, which has no line, the app putting the text back in the composer; and for a drop, `refused`
    with the drop's line and code, `Not sent: gateway restarted` after a restart (C2.2, C3.1). A hold that no message
    call placed settles nothing. His Undo of a message that parked its chat puts the chat back as it stood before
    (`_unpark`; CC-181); a drop is no Undo, and its message, not sent, brings the chat back as any that did not
    reach its session does (`settle`, `discussion.back_undelivered`)."""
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
        given, code = delivery("refused", reason.get("text") or NOT_SENT_LINE), reason.get("code")
    settle(ctx, key, message, get_item(db, hold["target"]), given, code, now)
    if hold["state"] == "cancelled":  # his own taking back: the chat as it stood before the message parked it
        try:
            kept = json.loads(bound["payload"])
        except (TypeError, ValueError):
            kept = None
        _unpark(ctx, hold["target"], kept, now)


def settle(ctx: Context, key: str, message: dict, chat: dict | None, given: dict, code: str | None,
           now: float) -> None:
    """In the caller's transaction: John's `message`, stored under `key`, given the delivery `given`, announced
    withheld for a Positron chat, and for a chat no longer stored, which the gateway can no longer tell (C1.6); its row
    of `answers`, keyed by the message's writer (`receipts.writer_of`) and its id, given it too, with `code` its
    receipt's; the chat that the message parked brought back where `given` says that it was not sent
    (`discussion.back_undelivered`; CC-180), which an Undo's `cancelled` does not say; and the chat's `parked` as
    the turn's end leaves it (`discussion.repark`; the coordinator's ruling on Task 33, in 35c). The one settle of
    a message that never reached its route: a drop of its hold here, and the start's settle of one still `in_hold`
    (`server._settle_in_hold`; the coordinator's ruling on Task 40c)."""
    put_message(ctx.db, {**message, "delivery": given}, now, key, True if chat is None else chat["positron"])
    record_delivery(ctx.db, writer_of(message), message["message_id"], given, code, now)
    if chat is not None:
        back_undelivered(ctx, chat["id"], writer_of(message), message["message_id"], given, now)
        repark(ctx, chat["id"], now)


# Send again (C3.4, CC-20, §7.7).

def _resend(ctx: Context, request: web.Request, device_id: str, chat_id: str, message_id: str,
            body: dict, noted: dict) -> dict:
    """The checks of Send again of the chat's message `message_id`, in C3.4's order, and then its acceptance
    (`_accept_resend`) or its replay: `resend_id` a lowercase UUID v4 and `shown_message_id` in its form
    (`_shown_given`), else `malformed`, and `hold_ms` (`_hold_ms`);
    the switches, the copy and the pause of the path that the original's route takes (`_resend_route`;
    `executors.router.writable_copy`), the `conductor` path's for a message that the chat lacks; idempotency, by the
    device and `resend_id`, bound to the chat id and `message_id`, a replay answering C3.1's body again, and an id
    that `answers` holds no row for held to the first record that names it (`writes.held_to_its_first_record`), the
    tuple's hash `noted` for a refusal's record as soon as the body is read in its form; the chat,
    `not_found`, and one held or being sent, `already_answered` with the winner; a held Chat on an item of the chat's
    session under way (`dialog.held_chat_of`), `already_answered` with that Chat as the winner, as a message is
    refused, since Send again types John's text into the same session (C3.3); the original message,
    `resend_unavailable` unless its delivery offers Send again, one the chat lacks included, and while a Send again of
    it stands, held, sent or ended otherwise than by an undo or a drop, whatever the stored flag says
    (`executors.conductor.sent_again`); then the route's own checks, as a first send has them: for a discussion's
    turn, `needs_pane` while the approved copy lacks R2 (C8.9), the discussion being the original's own, whose state
    R2 judges at the submit; for the direct route's, the session, `resend_needs_pane` while the catalog does not
    list it, `chat_under_question` while the chat is marked as under a question of its session (CC-170), and the host,
    `host_unreachable` (`_check_host`); and last the device's rate. Nothing is awaited, so that the checks that
    read the store and the write see one state of it."""
    resend_id = _uuid(body.get("resend_id"))
    if resend_id is None:
        raise GatewayError("malformed")
    shown = _shown_given(body)
    hold_ms = _hold_ms(body)
    binding = noted["binding_sha256"] = binding_sha256(chat_id, message_id)
    now = ctx.clock.now()
    bound = ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?",
                           (device_id, resend_id)).fetchone()
    named = _original(ctx.db, chat_id, message_id)
    captured = None if bound is not None else _resend_captured(ctx.db, chat_id, named, shown)
    route = (None if bound is None else _kept_route(bound, "resend")) or _resend_route(ctx.db, named, captured)
    route = _check_switches(ctx, route, now)
    if bound is not None:
        due_at = replay_bound(ctx, request, bound, "resend", binding, now, message_id=resend_id,
                              resend_of=message_id, hold_id=bound["hold_id"])
        return _accepted(bound["hold_id"], due_at, "resend", bound["target"], resend_id, replayed=True)
    held_to_its_first_record(ctx.db, device_id, resend_id, "resend", binding)
    chat = _chat(ctx, chat_id)
    if chat is None:
        raise GatewayError("not_found")
    if chat["state"] in _IN_FLIGHT:
        raise _chat_taken(ctx, chat, now)
    holding = held_chat_of(ctx.db, chat["chat"]["session_id"])
    if holding is not None:
        raise _already_answered(ctx.db, holding, None, None, now)
    original = _original(ctx.db, chat_id, message_id)
    if (original is None or not (original[1]["delivery"] or {}).get("resend")
            or sent_again(ctx.db, chat_id, message_id)):
        raise GatewayError("resend_unavailable")
    if route == "discussion":
        if not copycaps.of(ctx.db).r2:
            raise GatewayError("needs_pane")
    else:
        if ctx.catalog is None or ctx.catalog.session(chat["chat"]["session_id"]) is None:
            raise GatewayError("resend_needs_pane")
        if chat["marks"]["needs_pane"] == CHAT_UNDER_QUESTION:
            raise GatewayError("chat_under_question")  # as a first send's: nothing goes into a dialog's box (CC-170)
        _check_host(ctx, chat)
        if isinstance(original[1].get("binding"), str):  # accepted for its discussion, with none of the direct route's
            steward = steward_of(ctx, chat["chat"]["session_id"], chat)
            if steward is not None:
                check_steward_text(original[1]["text"], None, steward=steward[0], topic=steward[1], tz=ctx.cfg.tz)
    ctx.switches.take_typed(device_id, False, now)
    return _accept_resend(ctx, request, device_id, chat, original, resend_id, hold_ms, captured, binding, route, now)


def _resend_captured(db: sqlite3.Connection, chat_id: str, original: tuple[str, dict] | None,
                     shown: tuple[bool, str | None]) -> dict | None:
    """What Send again of `original` (`_original`) captures of what the chat shows at its tap, `shown`
    (`_shown_given`; C3.4): for a discussion's turn held before its send, the message whose `binding` names its
    discussion, `executors.discussion.capture` against that discussion, where the new turn would go; None for a
    message of the direct route's, which binds none, and for one that the chat lacks. It is read before the
    route's checks, since it decides the route (`_resend_route`), and kept by the accepting transaction, nothing
    awaited between the two."""
    if original is None or not isinstance(original[1].get("binding"), str):
        return None
    return capture(db, chat_id, original[1]["binding"], *shown)


def _resend_route(db: sqlite3.Connection, original: tuple[str, dict] | None, captured: dict | None) -> str:
    """The route by which Send again of `original` goes (`_original`; C3.4, John's decisions of 2026-11-14 and of
    2026-11-15): the route that held it, but for the one case that a first send has too. A message that binds none
    is the direct route's, `conductor`, a reply that went by the direct route in a chat that a discussion binds
    among them, and so is a message that the chat lacks, whose call is refused whatever its route. A message whose
    `binding` names a discussion (C2.2) was a turn of that discussion, held before its send, and is sent again as a
    new turn of it, `discussion`; save where what the chat shows at this tap, `captured` (`_resend_captured`), is
    of the direct route's kind while the copy carries the handover (`executors.discussion.routed_direct`): the
    chat then ends with a message that the director does not hold, under which no turn of the discussion could be
    bound, and John's words go by the direct route as a first send's would."""
    if original is None or not isinstance(original[1].get("binding"), str):
        return "conductor"
    return "conductor" if captured is not None and routed_direct(db, captured) else "discussion"


def _original(db: sqlite3.Connection, chat_id: str, message_id: str) -> tuple[str, dict] | None:
    """The chat's message `message_id` as `(its source key, the message)`; None for one the chat lacks."""
    row = db.execute("SELECT source_key, data FROM messages WHERE chat_id = ? AND message_id = ?",
                     (chat_id, message_id)).fetchone()
    return None if row is None else (row["source_key"], json.loads(row["data"]))


def _accept_resend(ctx: Context, request: web.Request, device_id: str, chat: dict, original: tuple[str, dict],
                   resend_id: str, hold_ms: int, captured: dict | None, binding: str, route: str,
                   now: float) -> dict:
    """Send again accepted for `route` (`_resend_route`), in one transaction (§12.9): its hold, op `resend`, on the
    chat, due `hold_ms` from now; the new message, John's, stored under its turn's source key with `resend_id`, the
    original's text, `in_hold` with the hold, its `binding` the original's discussion where the discussion route
    carries it, the turn being that discussion's, and none where the direct route does (C2.2); its row of `answers`,
    bound to its tuple, with the route, which its applier and a start's settle read, the original's id, which
    its `on_drop` reads, and for a discussion's turn held before its send what the chat shows at this tap,
    `captured`, `shown` and `shown_kind`, read against the original's discussion before the route's checks and
    kept here and never after (`_resend_captured`; C3.4); the original's `resend` turned false; and the `resend`
    record, with the request's signature and the hold's id. C3.1's 202 body, `message_id` the `resend_id`."""
    sig, db = request_sig(request), ctx.db
    key, again = original
    with txn(db):
        hold = ctx.holds.place(device_id, "resend", chat["id"], hold_ms, now, request_sig=sig)
        held = delivery("in_hold", None, hold_id=hold["hold_id"], due_at=hold["due_at"])
        message = blank_message(chat["id"], resend_id, "john", ts(now))
        message.update(via="app", device_id=device_id, text=again["text"], delivery=held,
                       binding=again["binding"] if route == "discussion" else None)
        put_message(db, message, now, turn_key(app_event(device_id, resend_id)), chat["positron"])
        _offer_again(ctx, key, again, False, chat["positron"], now)
        payload = {"route": route, "resend_of": again["message_id"], "hold_ms": hold_ms, **(captured or {})}
        bind_write(db, device_id, resend_id, "resend", chat["id"], binding, hold["hold_id"],
                   new_receipt(held["state"], None, None, now), payload, sig, now)
        append_audit(db, audit_body("resend", now, request_sig=sig, device_id=device_id, message_id=resend_id,
                                    resend_of=again["message_id"], target=chat["id"], hold_id=hold["hold_id"],
                                    verdict="accepted"), now)
    ctx.bus.notify()
    return _accepted(hold["hold_id"], hold["due_at"], "resend", chat["id"], resend_id, replayed=False)


def _offer_again(ctx: Context, key: str, message: dict, offered: bool, positron: bool, now: float) -> None:
    """In the caller's transaction: the message stored under `key`, its Send again `offered` or not (C2.2's
    `resend`)."""
    put_message(ctx.db, {**message, "delivery": {**message["delivery"], "resend": offered}}, now, key, positron)


def _resend_dropped(ctx: Context, hold: dict) -> None:
    """The `on_drop` of Send again, in the transaction that ends its hold: the new message settled as a message's
    drop settles it (`_message_dropped`), its row of `answers` marked as standing no longer
    (`executors.conductor.give_back`), and the original, while the chat still holds it, offering Send again once
    more (C3.4). A hold that no Send again placed settles nothing."""
    _message_dropped(ctx, hold)
    give_back(ctx.db, hold["hold_id"])
    bound = _bound(ctx.db, hold["hold_id"])
    original = None if bound is None else _original(ctx.db, hold["target"],
                                                    json.loads(bound["payload"])["resend_of"])
    if original is None:
        return
    chat = get_item(ctx.db, hold["target"])
    _offer_again(ctx, *original, True, True if chat is None else chat["positron"], ctx.clock.now())


# Done for now (C3.4, §7.3, UX-9).

def _done(ctx: Context, request: web.Request, device_id: str, chat_id: str, body: dict) -> dict:
    """The checks of Done for now, in their order, and its acceptance: the write's id (`writes.signed_write`), then
    `hold_ms` (`_hold_ms`); the kill switch and the breaker, but no path's pause, since it types nothing; and the chat:
    `not_found`, and one out of the unread stream, held or being sent among them, `already_answered` with the winner.
    Accepted, in one transaction: its hold, op `done`, due `hold_ms` from now; an open chat `held`, out of the stream
    while the undo strip shows (C1.4), and a chat in another state of its run left as it is; and the record, with the
    request's signature. It takes no typed-operation token (§13.9). C3.1's 202 body."""
    sig = signed_write(ctx, request, body.get("write_id"))
    hold_ms = _hold_ms(body)
    now = ctx.clock.now()
    ctx.switches.check_writes(now)
    chat = _chat(ctx, chat_id)
    if chat is None:
        raise GatewayError("not_found")
    if chat["stream"] is None:
        raise _chat_taken(ctx, chat, now)
    with txn(ctx.db):
        hold = ctx.holds.place(device_id, "done", chat_id, hold_ms, now, request_sig=sig)
        if chat["state"] == "open":
            put_item(ctx.db, _held_by_write(chat), now, ctx.tag_key)
        append_audit(ctx.db, audit_body("done", now, request_sig=sig, device_id=device_id, target=chat_id,
                                        verdict="accepted"), now)
    ctx.bus.notify()
    return _hold_body(hold["hold_id"], hold["due_at"], "done", chat_id)


def _chat_taken(ctx: Context, chat: dict, now: float) -> GatewayError:
    """C3.1's 409 for a write to `chat` that another write holds or that has left the stream, the item writes' one 409
    (`writes._already_answered`): while a Done for now still pending holds it, `already_answered` naming that hold's
    device as its winner, `by` `app` with no choice, at the time the hold was placed, so that John's own Done is never
    put down to the pane (the coordinator's ruling on Task 33, in 35c: C1.2's `by` has no `device`, and `app` with the
    device's id names it; `writes._write_holding`); else the winner that the item writes name."""
    return _already_answered(ctx.db, chat, None, None, now)


async def _apply_done(ctx: Context, hold: dict) -> None:
    """`HOLD_APPLIERS["done"]`: Done for now once its hold falls due, in one transaction and with nothing awaited: the
    chat, still `held` or in its run of the stream, closed `done_for_now`, `Done for now {time}` (C1.5), parked while a
    turn of John's is unfinished (`discussion.unfinished`), which its reply brings back once (UX-9), and which a turn
    refused, undone or ended with no reply to come unparks (`discussion.repark`). A chat that left both meanwhile is
    left as it is."""
    db, now = ctx.db, ctx.clock.now()
    with txn(db):
        chat = get_item(db, hold["target"])
        if chat is None or chat["chat"] is None or not (chat["state"] == "held" or chat["stream"] is not None):
            log_event("done.not_held", target=hold["target"])
            return
        close_done(ctx, chat, now)


def close_done(ctx: Context, chat: dict, now: float) -> dict:
    """In the caller's transaction: `chat`, still `held` or in its run of the stream, closed `done_for_now` at `now`,
    `Done for now {time}` (C1.5), parked while a turn of John's is unfinished (`discussion.unfinished`). The close of
    Done for now, the app's once its hold falls due (`_apply_done`) and a notification's at its tap (`api.ha`,
    C7.3)."""
    out = close(chat, "done_for_now", "done_for_now", now, ctx.cfg.tz)
    out["chat"]["parked"] = unfinished(ctx.db, chat["id"])
    return put_item(ctx.db, out, now, ctx.tag_key)


# Digest and D-n undo (C3.4, C8.6).

async def _digest(ctx: Context, request: web.Request, device_id: str, name: str, body: dict) -> dict:
    """The checks of Digest from the steward `name`, in their order, and its acceptance: the write's id
    (`writes.signed_write`), then `hold_ms` (`_hold_ms`); the steward's files, read off the event loop; the kill switch,
    the breaker (`conductor.steward_path_carried`: with no copy the gateway types the line itself, C8.17); a name
    that no steward's
    directory has, `not_a_steward`; the steward's conductor session, `chat_unavailable` when the catalog names none; a
    Digest that still waits on that steward's chat, which answers this one (`_standing_digest`); and last the device's
    rate. Accepted, the hold, on the steward's chat, with the steward in its `note`
    (`executors.conductor.steward_note`), that types `digest` once it falls due into that session, while it is still
    that steward's conductor (`place_typed`). C3.1's 202 body. Nothing is awaited from the switches on, so that the look
    for a hold that waits and the placing of one see one state of the store."""
    sig = signed_write(ctx, request, body.get("write_id"))
    hold_ms = _hold_ms(body)
    files = await _steward_files(ctx, name)
    now = ctx.clock.now()
    steward_path_carried(ctx, now)  # the switches refuse; with no copy the gateway types the line itself (C8.17)
    if files is None:
        raise GatewayError("not_a_steward")
    session = steward_route(ctx, name)
    target = f"chat:{session.id}"
    standing = ctx.holds.standing("digest", target)
    if standing is not None:
        return _standing_digest(ctx, sig, device_id, name, standing, now)
    ctx.switches.take_typed(device_id, False, now)
    return place_typed(ctx, sig, device_id, "digest", target, hold_ms, now, note=steward_note(name), steward=name)


def _standing_digest(ctx: Context, sig: dict, device_id: str, name: str, standing: dict, now: float) -> dict:
    """A Digest from the steward `name` asked while one still waits on its chat, the hold `standing` (`Holds.standing`;
    C3.4): one held Digest for a steward. No second hold is placed and no typed operation is counted, so that `digest`
    is typed once; the call is answered with C3.1's 202 body of the hold that waits, as the call that placed it was, its
    due time that hold's own and never this call's `hold_ms`, whichever device asks. Its `digest` record is the asking
    device's, accepted, with `sig`, the request's signature and its own write's id (`writes.signed_write`), and the id
    of the hold it was given, and `replayed`, as the record of a call that placed nothing new reads
    (`writes.replay_bound`). Who may undo the hold is the hold manager's rule, unchanged: the device that placed it
    (`Holds.cancel`)."""
    append_audit(ctx.db, audit_body("digest", now, request_sig=sig, device_id=device_id,
                                    target=standing["target"], hold_id=standing["hold_id"], verdict="accepted",
                                    replayed=True, steward=name), now)
    return _hold_body(standing["hold_id"], standing["due_at"], "digest", standing["target"])


async def _undo(ctx: Context, request: web.Request, device_id: str, steward: str, decision: str, body: dict) -> dict:
    """The checks of D-n undo, in their order, and its acceptance: the write's id (`writes.signed_write`), then
    `hold_ms` (`_hold_ms`); the steward's files, read off the event loop; the kill switch and the breaker
    (`conductor.steward_path_carried`); a name that no steward's directory has, `not_a_steward`; a decision of C0.5's
    form that a line of the steward's DECISIONS.md holds, else `unknown_decision` (the reader keeps the steward's
    topic's own lines); with no copy that carries the path, where the gateway types the line itself, a decision that
    John recorded himself, else `router_drift` as every undo was refused then (C8.17); `confirmed: true`, else
    `needs_confirmation`; the text, `D-<n> undo`, through the steward's own grammar as a chat message to it would
    go, the confirmation naming its control
    (C8.6); the steward's conductor session, `chat_unavailable` when the catalog names none; and last the device's rate.
    Accepted, the hold, on the steward's chat, with the steward and the decision in its `note`
    (`executors.conductor.steward_note`), which types the text once it falls due into that session, while it is still
    that steward's conductor (`place_typed`). C3.1's 202 body."""
    sig = signed_write(ctx, request, body.get("write_id"))
    hold_ms = _hold_ms(body)
    files = await _steward_files(ctx, steward)
    now = ctx.clock.now()
    copied = steward_path_carried(ctx, now)
    if files is None:
        raise GatewayError("not_a_steward")
    named = [line for line in files.decisions if f"D-{line.n}" == decision] if ids.DECISION.fullmatch(decision) else []
    if not named:
        raise GatewayError("unknown_decision")
    if not copied and named[-1].who_kind != "john":
        # The gateway's own way types the undo of a decision that John himself recorded, and of no other: a
        # steward's default, a worker's line and a label no one knows are refused as they were with no copy.
        raise GatewayError("router_drift", path="conductor")
    if body.get("confirmed") is not True:
        raise GatewayError("needs_confirmation")
    text = f"{decision} undo"
    check_steward_text(text, "undo", steward=steward, topic=None if files.channel is None else sanitize(files.channel),
                       tz=ctx.cfg.tz)
    session = steward_route(ctx, steward)
    ctx.switches.take_typed(device_id, False, now)
    return place_typed(ctx, sig, device_id, "undo-decision", f"chat:{session.id}", hold_ms, now,
                       note=steward_note(steward, decision), steward=steward, decision=decision)


# A message's hold and Send again's hold their messages, and Digest and D-n undo change no item: none of them holds the
# chat out of the stream, so that an undo or a drop of one leaves the chat to a Done for now that holds it meanwhile.
HOLD_APPLIERS["message"] = Applier(_apply_message, on_drop=_message_dropped, holds_target=False)
HOLD_APPLIERS["resend"] = Applier(_apply_message, on_drop=_resend_dropped, holds_target=False)
HOLD_APPLIERS["done"] = Applier(_apply_done)
HOLD_APPLIERS["digest"] = Applier(apply_typed, holds_target=False)
HOLD_APPLIERS["undo-decision"] = Applier(apply_typed, holds_target=False)
