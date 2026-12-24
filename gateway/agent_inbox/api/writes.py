"""The app's held writes (design §6.6, §12.5, §12.7; contracts C2.3, C3.1, C3.3): the calls that place holds, and the
one that undoes a hold. Each held op's effect, and its `on_drop` hook, is its entry of `appliers.HOLD_APPLIERS`, which
the calls fill, so that the hold manager imports nothing of the web layer.

`POST /v1/items/{item_id}/answer` (C3.3) takes John's answer to a poll or a yes/no through §12.7's checks 3 to 8, the
first failure its refusal, in this order: the body's shape; the switches, the kill switch, the breaker, the router copy
on the path that carries the answer, a card's `router` and a steward question's and a declared poll's `conductor`, the
session's pause after the router refused it and the host's reach; idempotency (CC-18); the item, held, being
sent or decided already, its kind, the pane it needs and a steward that has not read S2 and S3; the display digest; the
choice, and a steward's condition; the path; and last the device's rate, so that a refused request spends no token.
An accepted answer binds its id for its replay (C3.1): in one transaction, its row of `answers`, keyed by device and
answer id, with its binding tuple's hash and its receipt, which a replay returns; its hold, op `answer`; the item
`held` with the answer; and the `answer` record. Every refusal of the call is recorded under the same op, with its
code and, once the body is read in its form, the hash of the binding tuple it refused (`api.app._refusal_recorded`),
and the first record that names an id binds it: under an id that `answers` holds no row for, a request goes on only
as what that first record refused (`held_to_its_first_record`). What the checks read of the item's owner, a card's
router row or a steward's files, is read off the event loop once the body is read, and nothing awaits from the first
check that reads the store to the write, so that those checks and the write see one state of the store.

The answer's applier (`HOLD_APPLIERS["answer"]`) takes effect when the hold falls due: the item set `sending`, with
C11.2's `Sending {key}` receipt, before anything is awaited, and the answer handed to its owner's executor, which writes
the outcome: R1 through the router copy for a card (`executors.router.send_router_answer`); for a steward question
the conductor route into the steward's session, once a last look at its files finds the question still open
(`executors.steward.send_steward_answer`), the engine settling the answer from the steward's reply and its files after
(`executors.steward.settle`), or from its send's row when the executor was cut off (`executors.steward.settle_cut_off`);
and for a declared poll, an `ask:` item, the same route into the session that asked, the chosen option's label typed
only while its question still stands (`executors.declared.send_declared_answer`; C8.12); and for a Pi session's own
question, a `page:` item that its shaper left answerable, the option's digit and Enter typed into the box by the
gateway itself, with no router copy (`executors.native.send_native_answer`; C8.15);
the hold manager wakes the event streams once the executor is done.

**The answer of a whole form** (C8.30; John's J221) is the same call with `form` in the place of `choice`: an answer
for every question of a session's own call of several from the item's step on, `{"from", "digest", "answers"}`. It is
one answer in everything, its id, its hold, its Undo, its replay and its rate, and its binding tuple holds the `form`
where another's holds the choice. Its checks are `_check_form`'s, in `_check_item`'s place and order: the item must
be a form that says its questions and is not at its review; `from` its step and `digest` the form's own, a mismatch
of either `item_changed` and not counted toward the breaker; and each answer one that its question takes
(`_fitting`), his own words by the checks of a Reply's to a session's own question. What is accepted is kept in the
answer's row alone, each typed answer as the line that will be typed, and only while the answer may still be
entered: once it has ended, its words leave the row (`receipts.forget_words`). The item's `answer` names no option and
carries no word, and the record keeps a typed answer as its hash (`_recorded_body`). Its applier is the answer's own,
which hands the `form` on with the answer (`executors.nativeform.send_form`).

**A question of Pi's question bridge** (an item with `direct`) is answered through the bridge and never by keys. Its
editor's answer is the whole one, a `form` with the bridge's `opening` (`_check_form`). And where one tap answers the
question (CC-222; John's J245), the item carries its options, and a tap on one, from its row or its screen, is the
answer of one option that any item takes, after the bridge's own checks (`_check_bridge`): Warden's interlock, and
the bridge's hosts and hold. The applier hands either to the native executor with the display digest, and the
bridge's executor delivers it (`executors.direct.send`), a tap as the editor's whole answer of that one choice.
Since CC-226 (John's J252) one tap answers every question of one choice, whatever it allows besides; what more it
allows, typed words or a note, comes as the editor's whole answer still.

`DELETE /v1/holds/{hold_id}` (C3.3) undoes a hold for the device that placed it, while it is held. Its record keeps the
request's signature and names its verdict: `Holds.cancel` writes the accepted one in the cancel's transaction, and a
refusal is recorded under the same op, `hold-cancel`, with its code (`api.app._refusal_recorded`).

Mark read, Not a question and a batch of notices read (`POST /v1/items/{item_id}/read`, `POST /v1/items/read`; C3.3,
§6.10, §8.3) are holds like any other write (§6.6), typed into no session, so they take no typed-operation token
(§13.9) and no path's pause, only the kill switch and the breaker, which refuse every write (§13.10). While a Mark read
is held an item of its run that it takes, open, uncertain, not applied or refused, is `held`, out of the stream with
the undo strip, as any write takes one (C1.4), and an undo, a drop or a restart gives it back the state and the reason
it had, which the hold records (`prior_state`), with its reason (`note`), so that nothing of the write waits in the
process; one marked read already is left as it is (`_takes`). When the
hold falls due its applier marks the item read
(`lifecycle.mark_read`) while the item is still as the mark left it, keeps the return the store holds for it
(`store.return_at`, `store.set_return_at`), and for Not a question writes the noise report the director reads
(`agent-inbox noise`); a batch's applier does so for each of its notices, and no notice's resolving drops its hold. An
unread from the history leaves its item marked read while held, so that an undo leaves it there, and its applier
brings it back; but an `ask:` item on which no declaration stands, its session asking the question no more (C8.12), is
not brought back: its unread is `item_changed` at the call, and one held when the declaration ends leaves the item
marked read when the hold falls due (C3.3). Each keeps `marks.returned`, as the holds do, so that an item comes back
after Mark read once. A Reply
(`POST /v1/items/{item_id}/reply`) is `api.dialog`'s, which this module's handler hands it to, and so is the held
Chat, Chat on an item (`POST /v1/items/{item_id}/chat`) whose body names a `message_id` (`dialog.accept_held_chat`).
Chat on an item via `conductor` or `discussion` types nothing, so it is no hold (C3.3, CC-46): it
takes `{"write_id"}` alone, the id of its own that its record names (`signed_write`), an item whose `escapes.chat` is
null or disabled is `chat_unavailable`, and one whose via is now
`router-chat` or `no-then-chat` is `item_changed`, so that the app reads it again; then a steward question opens its
steward's conductor chat, made when absent, a `chat:` item returns its own id, and any other item opens its session's
chat, as `POST /v1/chats` opens it (`executors.conductor.session_chat`). Every one of these calls is recorded under its
op, accepted or refused, with the request's signature.

More and Drop on a steward question (`POST /v1/items/{item_id}/more`, `POST /v1/items/{item_id}/drop`; C3.3, §6.4) are
the steward's own escapes, by the conductor route (C1.2's `via: conductor`): held writes that type `<q-id> more` and
`<q-id> drop` into the steward's conductor session once their holds fall due (`executors.conductor`), each a typed
operation (§13.9) on the `conductor` path, and each changing no item: More answers nothing, so it takes any steward
question, its steward ready or not, and a Drop is the steward's to apply, as DECISIONS.md then says. Their holds hold
no item (`Applier.holds_target`), so that an answer given to the question while one waits, which holds it, is left
holding it when the call's hold ends without taking effect, and is sent. Drop binds what
John read, its display digest, and needs his confirmation, and only a steward that has read S2 and S3 takes it. A
steward call to a question that another write holds, or that is decided, is `already_answered`, as an answer would be,
and one to a steward whose conductor session the catalog does not name is `chat_unavailable`, since the route has
nowhere to send it. What the steward calls share is here (`_steward_files`, `steward_route`, `place_typed`), for Digest
and D-n undo as well (`api.chats`).

A write that is no answer and no message names an id of the device's making, `write_id`, a lowercase UUID v4 (C3.1;
the web app's design, 5.5; John's decision J54): More, Drop, a read, an unread, a batch and a chat opened with no hold
in their bodies and the undo of a hold in its query, as a chat opened by its session, Done for now, Digest and D-n
undo (`api.chats`), the router's approval (`api.router`) and web push's three writes
(`api.push`) name theirs. One that names none, or one out of form, is `malformed`, the first
check of the body's shape, and nothing is bound to the id: it is no idempotency key. It is kept with the request's
signature in every record made of the request (`signed_write`, `audit.audit_body`), and a refusal's record names it
where the request names one in its form, so that a sync's summary serves it (C2.4) and the device holds each write
recorded in its name to its journal of what it signed, as it holds an answer and a message. An id is new for each
write, and the first record that names it in its device's name spends it: a write under an id that such a record
names already is `malformed` too, at that same first check (`signed_write`, `audit.write_named`), since a sync serves
a device the ids of its own records, and a holder of a copied key who wrote under one of them would write under an
id that the device's journal holds, unseen.

An answer's and a message's id is not spent by its first record but bound by it (C3.1, "The first record binds"), since
the app sends an answer or a message again under its id after a refusal that says nothing of the id, a pause's 503 or
the rate's 429, and its replay must be taken. The record of a refusal keeps the hash of the binding tuple that was
refused, `binding_sha256`, from the moment the body is read in its form. Where `answers` holds no row for a request's
id, the first record of the audit that names the id in the device's name is looked for (`store.first_record_naming`): a
record of the request's own op whose hash is the request's own lets it go on, as John's own answer sent again; one of
another op, with another hash or with none, a body refused out of its shape or a write accepted whose row of `answers`
prune has deleted since, makes the request `idempotency_mismatch`, recorded as such, with nothing held and nothing sent
(`held_to_its_first_record`). So no id that a sync has served a device carries any answer or text but the one the device
signed under it.
"""
import base64
import copy
import hashlib
import json
import re
import sqlite3

from aiohttp import web

from agent_inbox import ids, redelivery
from agent_inbox.api.app import BODY, DEVICE, _refusal_recorded, json_body, json_response, request_sig
from agent_inbox.appliers import HOLD_APPLIERS, NOT_SENT, Applier, NotSent
from agent_inbox.audit import append_audit, audit_body, write_named
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.clock import is_timestamp, ts
from agent_inbox.context import Context
from agent_inbox.declared import standing, winner_of
from agent_inbox.executors import goalresume
from agent_inbox.executors.conductor import (apply_typed, conductor_session, new_chat, open_chat, own_way_carries,
                                             session_chat, steward_path_carried)
from agent_inbox.executors.declared import send_declared_answer
from agent_inbox.executors.nativetext import send_tap
from agent_inbox.executors.router import read_router_row, row_winner, send_router_answer, writable_copy
from agent_inbox.executors.steward import send_steward_answer
from agent_inbox.holds import HOLD_MS_MOST
from agent_inbox.lifecycle import mark_read, reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.formsteps import QUESTIONS_MOST
from agent_inbox.model import SELECT_MANY, answer_key, broker_owned, form_digest
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.stewards import StewardFiles, ready
from agent_inbox.receipts import HA_DEVICE, holds_answer, line_receipt, new_receipt, record_receipt
from agent_inbox.sanitize import outbound
from agent_inbox.shape import escapes
from agent_inbox.shape.steward import GATE_LINE
from agent_inbox.shape.suggestedask import is_suggested
from agent_inbox.store import (accepted_under, first_record_naming, get_item, items_by_ids, put_item, return_at,
                               session_flags, set_return_at, txn)
from agent_inbox.vocab import (ANSWER_IN_PANE, EDITOR_HOLDS, EDITOR_OPEN, FORM_LINES, HELD_UNTITLED, REASONS,
                               RECEIPTS, GatewayError, error_body, line, not_answerable)
from agent_inbox.withdrawal import OPEN_ROWS, steward_outcome

ANSWER_PATHS = ("screen", "swipe", "keyboard")  # C3.3: where on the device the answer was given
FORM_PATHS = ("screen", "keyboard")  # C8.30: and the answer of a whole form, which no swipe gives
_PRESSED = ("screen", "keyboard")  # where a bridge answer may come at a hold of 0 (`_check_bridge`)
CONDITION_MOST = 300  # C3.3: a steward's condition is one line of at most 300 characters
READ_REASONS = ("read", "noise")  # C3.3: Mark read, and Not a question (§6.10)
READ_BATCH_MOST = 200  # C3.3: the most notices that one batch marks read
_ANSWERABLE = ("poll", "yesno")  # C3.3: the kinds that the answer call answers
_DIGEST = re.compile(r"[0-9a-f]{64}")  # C5.1's display digest
_HELD_CHATS = ("router-chat", "no-then-chat")  # C1.2: the vias of a Chat that types into a menu or a dialog, held
_IN_FLIGHT = ("held", "sending")  # an item, a chat too, whose hold or send is its pending write: no other takes it
# The writes of John's that are no answer and whose holds hold their items `held` (`Applier.holds_target`): a 409 for
# an item one of them holds names it as the winner (`_write_holding`).
_HOLDING_WRITES = ("read", "read-batch", "done")
# C1.4's states in which an answer the item holds is under way, or has decided it: that answer is the winner.
_OWN_ANSWER = ("held", "sending", "answered", "awaiting_confirmation", "uncertain", "delivering", "undelivered")
# C1.4's states of an item that another than its own answer decided, whom its source names: a card's router row, or a
# steward's DECISIONS.md.
_DECIDED_ELSEWHERE = ("not_applied", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy")
# The line of a needs-pane mark, or an option's reason, where the labels differ (§4.9; C8.2's label_mismatch), and the
# refusal of a choice of an option that its own reason disables (C11.1), whatever mark the item has: so that a Pi or
# Codex option whose label the sanitizer changed, which marks no item, is refused as its labels differing. An option of
# a Pi question whose box stands at its editor of a typed answer is refused by that reason's own code and line, which
# say what he can do (C8.15; CC-168): at the empty editor only an option whose label the gateway does not type carries
# one, every other being enabled and typed as its label (CC-196). Any other reason refuses it as needing the pane.
_LABELS_DIFFER = RECEIPTS[("refused", "label_mismatch")]
_DISABLED = {_LABELS_DIFFER: "labels_differ", ANSWER_IN_PANE: "needs_pane", GATE_LINE: "steward_not_ready",
             EDITOR_OPEN: "editor_open", EDITOR_HOLDS: "editor_holds"}
_LEVELS = ("routine", "risky", "protected")  # C1.2's levels of a Risk, the least first


def binding_sha256(*parts: object) -> str:
    """CC-18: the SHA-256, in lowercase hex, of the canonical JSON (C5.2) of a binding tuple, its parts an array in
    their order: for an answer, the item id, `choice`, `condition`, `display_digest` and `path`; for an answer
    of several options (C3.3's `choices`; CC-179), the array of their keys in the place of `choice`; and for the
    answer of a whole form (C3.3's `form`; C8.30), that object there, its `from`, its `digest` and its `answers`
    as the body gave them."""
    return sha256_hex(canonical_json(list(parts)))


def routes(ctx: Context) -> list[web.RouteDef]:
    async def answer(request: web.Request) -> web.Response:
        """C3.3: John's answer to the item, held for `hold_ms` (C3.1): 202 with C3.1's body and the answer's receipt, a
        replay's included, or the first refusal of §12.7's checks 3 to 8 (`_answer`). Each is recorded as `answer`,
        with the device, the answer id, the item and the path, each where the request names one in its form, and a
        refusal with the hash of the binding tuple it refused, once the body is read in its form (`_answer`)."""
        device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
        named = {"device_id": device_id, "answer_id": None, "target": _named_item(item_id), "path": None}
        with _refusal_recorded(ctx, request, "answer", **named):
            body = json_body(request)
        answer_id, path = body.get("answer_id"), body.get("path")  # each named only in its form, as `target` is
        named.update(answer_id=named_write(answer_id), path=path if path in ANSWER_PATHS else None)
        with _refusal_recorded(ctx, request, "answer", **named) as noted:
            accepted = await _answer(ctx, request, device_id, item_id, body, noted)
        return json_response(accepted, 202)

    async def cancel(request: web.Request) -> web.Response:
        """C3.3: undo a hold of the signing device's while it is held: 200 with `{"hold_id", "state", "op",
        "target"}`, and the same again for a hold cancelled already. 404 `hold_not_found` for an unknown hold, another
        device's, and one the gateway dropped, which never took effect and leaves nothing to undo; 409 `hold_applied`
        once it has taken effect. The body says nothing, and is not read: the undo's own `write_id` is its query's
        (`query_write`), and one that names none in its form, or one that is spent (`signed_write`), is `malformed`
        before the hold is looked for, so that an undo sent again names a new id. Each is recorded as `hold-cancel`,
        with the device, the hold and the undo's id, each where the request names one in its form."""
        device_id, hold_id = request[DEVICE]["device_id"], request.match_info["hold_id"]
        named = hold_id if ids.UUID4.fullmatch(hold_id) else None  # any other text names no hold, and is no record's
        write_id = query_write(request)
        with _refusal_recorded(ctx, request, "hold-cancel", device_id=device_id, hold_id=named, write_id=write_id):
            sig = signed_write(ctx, request, write_id)
            body = ctx.holds.cancel(hold_id, device_id, ctx.clock.now(), request_sig=sig)
        return json_response(body)

    async def read(request: web.Request) -> web.Response:
        """C3.3: Mark read, Not a question (`reason` `noise`) or, with `read` false, unread from the history, held for
        `hold_ms`: 202 with C3.1's body, or the first refusal of `_mark`. Each is recorded as `read`, or as `unread`
        for a body whose `read` is false, with the device, the write's id, the item and the reason, each where the
        request names one."""
        device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
        named = {"device_id": device_id, "write_id": None, "target": _named_item(item_id), "reason": None}
        with _refusal_recorded(ctx, request, "read", **named):
            body = json_body(request)
        op = "unread" if body.get("read") is False else "read"
        reason = body.get("reason")
        named.update(write_id=named_write(body.get("write_id")), reason=reason if reason in READ_REASONS else None)
        with _refusal_recorded(ctx, request, op, **named):
            accepted = _mark(ctx, request, device_id, item_id, body)
        return json_response(accepted, 202)

    async def read_batch(request: web.Request) -> web.Response:
        """C3.3: notices marked read together, one hold and one undo (UX-11): 202 with C3.1's body, its target the
        first of them, or the first refusal of `_mark_batch`. Each is recorded as `read-batch`, with the device, the
        write's id and the ids, where the request names them in their form."""
        device_id = request[DEVICE]["device_id"]
        named = {"device_id": device_id, "write_id": None, "target": None, "targets": None}
        with _refusal_recorded(ctx, request, "read-batch", **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        given = body.get("ids")
        if (isinstance(given, list) and 1 <= len(given) <= READ_BATCH_MOST
                and all(isinstance(each, str) and ids.ITEM_ID.fullmatch(each) for each in given)):
            targets = list(dict.fromkeys(given))
            named.update(target=targets[0], targets=targets)
        with _refusal_recorded(ctx, request, "read-batch", **named):
            accepted = _mark_batch(ctx, request, device_id, body)
        return json_response(accepted, 202)

    async def reply(request: web.Request) -> web.Response:
        """C3.3: John's one line as his answer to a menu, typed into its "Type something." row by R6, held for
        `hold_ms`: 202 with C3.1's body, its `message_id` and the Reply's receipt, a replay's included, or the first
        refusal of C3.3's checks (`dialog.accept_reply`). Each refusal is recorded as `reply`, with the device, the
        message id and the item, each where the request names one in its form, and the hash of the binding tuple it
        refused, once the body is read in its form."""
        from agent_inbox.api import dialog  # imported here, so that `dialog`, which imports this module, meets it whole
        device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
        named = {"device_id": device_id, "message_id": None, "target": _named_item(item_id)}
        with _refusal_recorded(ctx, request, "reply", **named):
            body = json_body(request)
        named["message_id"] = named_write(body.get("message_id"))
        with _refusal_recorded(ctx, request, "reply", **named) as noted:
            accepted = await dialog.accept_reply(ctx, request, device_id, item_id, body, noted)
        return json_response(accepted, 202)

    async def chat(request: web.Request) -> web.Response:
        """C3.3: Chat on the item, by the form of its body. The held body, which names a `message_id`, is the held
        Chat on a menu or a dialog (`dialog.accept_held_chat`): 202 with C3.1's body, its `message_id`, its receipt and
        its `chat_id`, a replay's included. `{"write_id"}` opens the chat that the item opens, unheld, 200 with
        `{"chat_id", "created"}` (`_open_chat`); it types nothing and is not held, and it names an id of its own as
        any write does that is no answer and no message (`signed_write`): a body without one in its form, or with
        one that is spent, is `malformed`, and so is any other body. Each refusal is recorded as `chat`, with the
        device, the item and the message id or the write's id, each where the request names one in its form, and the
        held form's with the hash of the binding tuple it refused."""
        from agent_inbox.api import dialog  # imported here, so that `dialog`, which imports this module, meets it whole
        device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
        named = {"device_id": device_id, "target": _named_item(item_id)}
        with _refusal_recorded(ctx, request, "chat", **named):
            body = json_body(request)
        if "message_id" in body:
            named["message_id"] = named_write(body["message_id"])
            with _refusal_recorded(ctx, request, "chat", **named) as noted:
                accepted = await dialog.accept_held_chat(ctx, request, device_id, item_id, body, noted)
            return json_response(accepted, 202)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, "chat", **named):
            sig = signed_write(ctx, request, body.get("write_id"))
            if set(body) != {"write_id"}:
                raise GatewayError("malformed")
            opened = await _open_chat(ctx, sig, device_id, item_id)
        return json_response(opened)

    async def more(request: web.Request) -> web.Response:
        """C3.3: More on a steward question, held for `hold_ms`: 202 with C3.1's body, or the first refusal of
        `_more`. Each is recorded as `more`, with the device, the write's id and the item, each where the request
        names it in its form."""
        device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
        named = {"device_id": device_id, "write_id": None, "target": _named_item(item_id)}
        with _refusal_recorded(ctx, request, "more", **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, "more", **named):
            accepted = await _more(ctx, request, device_id, item_id, body)
        return json_response(accepted, 202)

    async def drop(request: web.Request) -> web.Response:
        """C3.3: Drop on a steward question, confirmed, held for `hold_ms`: 202 with C3.1's body, or the first refusal
        of `_drop`. Each is recorded as `drop`, with the device, the write's id and the item, each where the request
        names it in its form."""
        device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
        named = {"device_id": device_id, "write_id": None, "target": _named_item(item_id)}
        with _refusal_recorded(ctx, request, "drop", **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, "drop", **named):
            accepted = await _drop(ctx, request, device_id, item_id, body)
        return json_response(accepted, 202)

    def act_on_notice(act: str):
        async def acted(request: web.Request) -> web.Response:
            """C3.3, C8.21: one of the two acts of the notice of an answer that was not delivered, John's own,
            unheld, since it types nothing by itself: `redeliver`, the same answer tried again for another ten
            minutes, and `reanswer`, the question open again in its run. The body is `{"write_id"}` and nothing
            else (`signed_write`); 200 with `{"item_id", "state"}`, the question's id and its new state. 404
            `not_found` for an id that is no such notice's, and 409 `item_changed` where its question is
            `undelivered` no more. The kill switch and the breaker refuse it as every write. Each is recorded as
            `answer-redeliver`, with the device, the write's id and the notice, each where the request names one
            in its form; an accepted one names the question as its target and the act as its verdict."""
            device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
            named = {"device_id": device_id, "write_id": None, "target": _named_item(item_id)}
            with _refusal_recorded(ctx, request, redelivery.AUDIT_ACT, **named):
                body = json_body(request)
            named["write_id"] = named_write(body.get("write_id"))
            with _refusal_recorded(ctx, request, redelivery.AUDIT_ACT, **named):
                sig = signed_write(ctx, request, body.get("write_id"))
                if set(body) != {"write_id"}:
                    raise GatewayError("malformed")
                now = ctx.clock.now()
                ctx.switches.check_writes(now)
                done = (redelivery.redeliver if act == "redeliver" else redelivery.reanswer)(ctx, item_id, sig, now)
            return json_response(done)
        return acted

    return [web.post("/v1/items/{item_id}/answer", answer), web.delete("/v1/holds/{hold_id}", cancel),
            web.post("/v1/items/{item_id}/redeliver", act_on_notice("redeliver")),
            web.post("/v1/items/{item_id}/reanswer", act_on_notice("reanswer")),
            web.post("/v1/items/{item_id}/read", read), web.post("/v1/items/read", read_batch),
            web.post("/v1/items/{item_id}/reply", reply), web.post("/v1/items/{item_id}/chat", chat),
            web.post("/v1/items/{item_id}/more", more), web.post("/v1/items/{item_id}/drop", drop)]


def _named_item(item_id: str) -> str | None:
    """`item_id` for a record to name, when it has C0.5's form; any other text names no item, and is no record's."""
    return item_id if ids.ITEM_ID.fullmatch(item_id) else None


def named_write(value: object) -> str | None:
    """`value` for a record to name as a write's id (C3.1's `write_id`), when it is a lowercase UUID v4 (C0.5);
    anything else names no write, and is no record's."""
    return value if isinstance(value, str) and ids.UUID4.fullmatch(value) else None


def query_write(request: web.Request) -> str | None:
    """The `write_id` of a DELETE, which sends no body and names its id in its query (C3.1): the one value of the
    key, in its form (`named_write`). None for a query that lacks the key, names it twice, or gives it out of form."""
    given = request.query.getall("write_id", [])
    return named_write(given[0]) if len(given) == 1 else None


def signed_write(ctx: Context, request: web.Request, write_id: object) -> dict:
    """What a record keeps of the request of a signed write that is no answer and no message (C3.1, C4.5): the
    request's signature (`api.app.request_sig`) and, with it, the device that signed it and `write_id`, the id of the
    device's making that the write names, which `audit.audit_body` keeps in every record made with it, the write's
    own and its hold's, so that a summary serves the id in the device's name (C2.4). A `write_id` that is not a
    lowercase UUID v4 is `malformed`, a write that names none among them, since a key the body lacks reads as null
    (CC-3): the first check of the write's shape, before anything of it is read.

    And so is one that is spent: an id that a record of the audit names already in the signing device's name
    (`audit.write_named`), whatever that record tells of, an accepted write, its hold or a refusal, since an id is
    new for each write (C3.1). So a write under an id that a sync has served the device, which its journal holds, is
    refused, whoever signs it, and where the call records its refusals that refusal's record names the id once more.
    An id that no record names is not spent, and no sync serves one: that of a write refused before its id was read
    in its form, and those of web push's calls that record nothing (C7.10). The audit is read here, once, and
    nothing reserves the id until the request's first record is written: two requests under one id that are both
    under way before either is recorded both pass this check. Only a sender that knows an id before any record
    names it can do that, which is the device that made it, and the app makes a new id for every call."""
    device_id = request[DEVICE]["device_id"]
    if named_write(write_id) is None or write_named(ctx.db, device_id, write_id):
        raise GatewayError("malformed")
    return {**request_sig(request), "device_id": device_id, "write_id": write_id}


def _hold_ms(body: dict) -> int:
    """C3.1's `hold_ms` of a held write: an integer from 0 to 10,000, else `invalid_hold`. A body that lacks it is
    refused so too, since a key the body lacks reads as null (CC-3)."""
    hold_ms = body.get("hold_ms")
    if isinstance(hold_ms, bool) or not isinstance(hold_ms, int) or not 0 <= hold_ms <= HOLD_MS_MOST:
        raise GatewayError("invalid_hold")
    return hold_ms


def _hold_body(hold_id: str, due_at: str | None, op: str, target: str, *, answer_id: str | None = None,
               message_id: str | None = None, replayed: bool = False) -> dict:
    """C3.1's 202 body of a held write, every key in its order: an answer carries its `answer_id`, a Reply its
    `message_id`, and a write that is no answer and no message carries neither id."""
    return {"hold_id": hold_id, "due_at": due_at, "op": op, "target": target, "answer_id": answer_id,
            "message_id": message_id, "replayed": replayed}


async def _answer(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict,
                  noted: dict) -> dict:
    """The checks of an answer to `item_id`, in their order, and then its acceptance (`_accept`) or its replay
    (`_replay`): C3.1's 202 body with the answer's receipt. The body is read first, and then the owner's evidence, off
    the event loop (`_evidence`); from the switches on nothing is awaited, so that no other request or tick comes
    between the checks that read the store and the write. The binding tuple's hash is `noted` as soon as the body is
    read in its form, for the record of whatever refuses the answer after (`api.app._refusal_recorded`), and an id
    that `answers` holds no row for is held to the first record that names it (`held_to_its_first_record`), where a
    replay is held to its row: after the switches and before the item's checks."""
    given = _given(body)
    whole = given["form"]
    binding = binding_sha256(item_id, whole if whole is not None else given["choice"] if given["choices"] is None
                             else given["choices"], given["condition"], given["display_digest"], given["path"])
    noted["binding_sha256"] = binding
    row, files = await _evidence(ctx, item_id)
    now = ctx.clock.now()
    item = get_item(ctx.db, item_id)
    _check_switches(ctx, item_id, item, now, own_way=True)
    bound = ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?",
                           (device_id, given["answer_id"])).fetchone()
    if bound is not None:
        return _replay(ctx, request, bound, binding, given, now)
    held_to_its_first_record(ctx.db, device_id, given["answer_id"], "answer", binding)
    if whole is not None:  # the answer of a whole form (C8.30): each answer as it will be entered, and its level
        condition, (whole, level) = None, _check_form(ctx, item, given, row, files, now)
    else:
        condition, level = _check_item(ctx, item, given, row, files, now), item["risk"]["level"]
    ctx.switches.take_typed(device_id, level == "risky", now)  # a protected answer counts only once
    return _accept(ctx, request, device_id, item, {**given, "condition": condition, "form": whole}, binding, now)


def _given(body: dict) -> dict:
    """The answer of C3.3's body: `answer_id` a lowercase UUID v4, `choice` and `display_digest` text, the digest of
    C5.1's form, `condition` text or null, `given_at` a C0.3 timestamp, `outbox` a boolean and `path` one of `screen`,
    `swipe` and `keyboard`, else `malformed`; then `hold_ms` an integer from 0 to 10,000, else `invalid_hold`. A key
    the body lacks reads as null (CC-3).

    An answer of several options (CC-179) gives `choices` in the place of `choice`, which is then null: an array
    of one or more keys, each text. Both given, neither, or `choices` in any other form: `malformed`. Whether the
    item takes such an answer, and whether the keys are its options' in their order, none twice, is the item's
    check (`_check_item`).

    The answer of a whole form (C8.30) gives `form` in the place of both, which are then null: `{"from", "digest",
    "answers"}` and nothing else (`_form_given`), with `condition` null, `outbox` false, since such an answer
    never waits in the outbox, and `path` `screen` or `keyboard`, since it is given by a press or a key on the
    form's own screen and never by a swipe. Anything else beside a `form`, or a `form` in any other shape:
    `malformed`. Whether
    the item is a form that says its questions, and whether each answer fits its question, is the item's check
    (`_check_form`)."""
    answer_id, choice, condition = body.get("answer_id"), body.get("choice"), body.get("condition")
    digest, given_at, choices = body.get("display_digest"), body.get("given_at"), body.get("choices")
    outbox, path, form = body.get("outbox"), body.get("path"), body.get("form")
    several = (choice is None and isinstance(choices, list) and bool(choices)
               and all(isinstance(key, str) for key in choices))
    whole = (form is not None and choice is None and choices is None and condition is None and outbox is False
             and path in FORM_PATHS)
    if not (isinstance(answer_id, str) and ids.UUID4.fullmatch(answer_id)
            and (whole or (form is None and (several or (isinstance(choice, str) and choices is None))))
            and (condition is None or isinstance(condition, str)) and isinstance(digest, str)
            and _DIGEST.fullmatch(digest) and is_timestamp(given_at) and isinstance(outbox, bool)
            and path in ANSWER_PATHS):
        raise GatewayError("malformed")
    return {"answer_id": answer_id, "choice": choice, "choices": choices, "condition": condition,
            "display_digest": digest, "given_at": given_at, "hold_ms": _hold_ms(body), "outbox": outbox,
            "path": path, "form": _form_given(form) if whole else None}


def _form_given(form: object) -> dict:
    """C3.3's `form` of the answer of a whole form (C8.30), as a copy: an object of exactly `from`, an integer from
    1 to the most questions that a form has, `digest`, of C5.1's form, and `answers`, an array of one to that many
    objects, each with exactly one key: `choice`, text; `choices`, an array of one or more keys, each text; or
    `text`, text. Anything else is `malformed`."""
    if isinstance(form, dict) and set(form) == {"opening", "answers", "v"}:
        if (type(form["v"]) is not int or form["v"] != 1 or not isinstance(form["opening"], str)
                or not _DIGEST.fullmatch(form["opening"]) or not isinstance(form["answers"], list)
                or not 1 <= len(form["answers"]) <= 4 or not all(isinstance(a, dict) for a in form["answers"])):
            raise GatewayError("malformed")
        return form
    if not isinstance(form, dict) or set(form) != {"from", "digest", "answers"}:
        raise GatewayError("malformed")
    start, digest, answers = form["from"], form["digest"], form["answers"]
    if (isinstance(start, bool) or not isinstance(start, int) or not 1 <= start <= QUESTIONS_MOST
            or not isinstance(digest, str) or not _DIGEST.fullmatch(digest)
            or not isinstance(answers, list) or not 1 <= len(answers) <= QUESTIONS_MOST):
        raise GatewayError("malformed")
    for one in answers:
        if not isinstance(one, dict) or len(one) != 1:
            raise GatewayError("malformed")
        (kind, value), = one.items()
        if not ((kind in ("choice", "text") and isinstance(value, str))
                or (kind == "choices" and isinstance(value, list) and bool(value)
                    and all(isinstance(key, str) for key in value))):
            raise GatewayError("malformed")
    return {"from": start, "digest": digest,
            "answers": [{kind: list(value) if isinstance(value, list) else value for kind, value in one.items()}
                        for one in answers]}


async def _evidence(ctx: Context, item_id: str) -> tuple[RouterRow | None, StewardFiles | None]:
    """What the item checks read of the item's owner, off the event loop: a steward question's steward's files, by the
    engine's reader (`Context.sources`), whose state says whether the steward takes the app's answers (C8.5) and whose
    DECISIONS.md names who decided a question; and the router row of a card that is marked read or that another answer
    decided, which says whether a card marked read is still open and who decided one. Each is None where it is not
    read, and where it cannot be: a store that cannot be read, a context with no sources."""
    item = get_item(ctx.db, item_id)
    if item is None:
        return None, None
    if item_id.startswith("stq:"):
        stewards = {} if ctx.sources is None else await ctx.sources.stewards()
        return None, stewards.get(item["native"]["steward"])
    if item_id.startswith("qna:") and (item["state"] == "marked_read" or item["state"] in _DECIDED_ELSEWHERE):
        return await read_router_row(ctx, item["native"]["router_id"]), None
    return None, None


def _check_switches(ctx: Context, item_id: str, item: dict | None, now: float, *, own_way: bool = False) -> None:
    """§12.7 check 3's switches, in their order: `writes_disabled` and `breaker_tripped` (`Switches.check_writes`);
    the three routes' one check of the copy and the path that carries the answer (`router.writable_copy`), R1's
    `router` for a card and the conductor route's `conductor` for a steward question, which types the answer through
    the copy too, and for a declared poll, an `ask:` item, whose label the same route
    types (C8.12): `router_drift` with that path while no copy is approved or its files do not match their hashes,
    which the check itself settles into the paused paths, or while that path is paused; and
    for an item the store holds, `target_paused` while answers to its session are paused after the router refused them
    (§13.9), and `host_unreachable` while the catalog's last listing of its host failed (C10.1's `reachable` false), a
    host it has not tried being no host known to be down.

    With `own_way`, the app's own answer, which is held: a steward question's answer is not refused for want of
    the copy, `router_drift`, since the gateway then types it itself (`conductor.own_way_carries`; C8.17; John's
    J99 of 2026-12-01). Without it, as for an answer from a notification, that refusal stands."""
    ctx.switches.check_writes(now)
    if item_id.startswith("qna:"):
        writable_copy(ctx, now, "router")
    elif item_id.startswith(("stq:", "ask:")):
        try:
            writable_copy(ctx, now, "conductor")
        except GatewayError as refusal:
            if not (refusal.code == "router_drift" and own_way and own_way_carries("answer", item_id, None)):
                raise
    if item is None:
        return
    session_id, host = item["asker"]["session_id"], item["asker"]["host"]
    if session_id is not None and ctx.switches.target_paused(session_id, now):
        raise GatewayError("target_paused", title=item["asker"]["title"] or session_id, positron=item["positron"])
    reach = None if ctx.catalog is None else ctx.catalog.hosts().get(host)
    if reach is not None and not reach.reachable:
        raise GatewayError("host_unreachable", host=host)


def _replay(ctx: Context, request: web.Request, bound: sqlite3.Row, binding: str, given: dict, now: float) -> dict:
    """The answer the device bound already under this id (C3.1, CC-18), replayed (`replay_bound`): C3.1's body with
    `replayed` and the answer's current receipt, as its row of `answers` holds it."""
    due_at = replay_bound(ctx, request, bound, "answer", binding, now, answer_id=bound["answer_id"],
                          path=given["path"])
    return _accepted(bound["hold_id"], due_at, bound["target"], bound["answer_id"], json.loads(bound["receipt"]),
                     replayed=True)


_FLAG_REFUSES = ("answer", "reply", "chat")  # the writes that a flagged session refuses from every device (CC-261)


def bind_write(db: sqlite3.Connection, device_id: str, write_id: str, op: str, target: str, binding: str,
               hold_id: str | None, receipt: dict, payload: dict, sig: dict | None, now: float) -> None:
    """In the caller's transaction: the id `write_id` of `device_id`'s write `op` to `target`, an answer's or a
    message's, bound in `answers` (C3.1, CC-18), the one statement that binds one, for the answer call and the
    message call alike: its binding tuple's hash, its hold, its state, which is its
    `receipt`'s, what its applier carries (`payload`) and the request's signature, which a replay finds
    (`replay_bound`). A write of the pseudo device `ha`, from a notification, is not held and no device signed it
    (C7.7): its `hold_id` and its `sig` are None, each kept as SQL NULL; an app's write gives both. A flagged
    session takes no answer (J274, CC-261): an answer, a reply or a held chat to it, and Home Assistant's reply into
    its chat, are `needs_pane`, by the store's `session_flags`; his message in its chat goes, the one way in."""
    if op in _FLAG_REFUSES or (op == "message" and device_id == HA_DEVICE):
        row = db.execute("SELECT session_id FROM items WHERE id = ?", (target,)).fetchone()
        session_id = row["session_id"] if row is not None else target.removeprefix("chat:")  # a chat's id names it
        if session_id in session_flags(db):
            raise GatewayError("needs_pane")
    db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
               "payload, signature, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
               (device_id, write_id, op, target, binding, hold_id, receipt["state"], _json(receipt), _json(payload),
                None if sig is None else _json(sig), now))


def replay_bound(ctx: Context, request: web.Request, bound: sqlite3.Row, op: str, binding: str, now: float,
                 **recorded: object) -> str | None:
    """The write that the device bound already under its id (C3.1, CC-18), its row of `answers` `bound`, the one
    replay of an answer and of a message: with the same binding tuple, bound to the
    same op, its `op` record, accepted, `replayed` and with `recorded`, and the due time of its hold, None for a hold
    that is no longer stored; with another tuple, or bound to another op, `idempotency_mismatch`."""
    if bound["op"] != op or bound["binding_sha256"] != binding:
        raise GatewayError("idempotency_mismatch")
    hold = ctx.db.execute("SELECT due_at FROM holds WHERE hold_id = ?", (bound["hold_id"],)).fetchone()
    append_audit(ctx.db, audit_body(op, now, request_sig=request_sig(request), device_id=bound["device_id"],
                                    target=bound["target"], verdict="accepted", replayed=True, **recorded), now)
    return None if hold is None else ts(hold["due_at"])


def held_to_its_first_record(db: sqlite3.Connection, device_id: str, write_id: str, op: str, binding: str) -> None:
    """Hold `device_id`'s write `op` under `write_id`, an answer's id or a message's that `answers` holds no row for,
    to the first record of the audit that names the id in the device's name (`store.first_record_naming`; C3.1, "The
    first record binds"). No record names it: the id is new, and the write goes on.
    A record of the same op that keeps the hash `binding`, as the record of a refusal keeps the hash of the tuple it
    refused (`api.app._refusal_recorded`): the write is the one refused before, sent again, and goes on, as the app
    sends an answer again after a pause's 503 or the rate's 429. Anything else is `idempotency_mismatch`: a record
    of another op, one whose hash is another tuple's, and one that keeps no hash, which is the record of a body
    refused before it was read in its form, and the record of a write that was accepted, its hold's or its own, whose
    row of `answers` prune has deleted since. One exception to the first record's word: where the first
    record is the request's own refusal, a later record under the id that is no refusal's (`store.accepted_under`)
    spends the id all the same, so that a request refused, then accepted, whose row of `answers` prune has deleted, is
    `idempotency_mismatch` and is applied no second time; a refusal's record never spends an id, whatever it refused.
    An id that a sync has served a device, and that its journal therefore holds as its own, so carries no answer and
    no text but the one the device signed under it."""
    first = first_record_naming(db, device_id, write_id)
    if first is None:
        return
    try:
        refused = json.loads(first["body"]).get("binding_sha256")
    except (ValueError, AttributeError):  # a body that is no JSON object keeps no hash
        refused = None
    if first["op"] != op or refused != binding:
        raise GatewayError("idempotency_mismatch")
    # The first record is the request's own refusal. A later record that is no refusal's spends the id as well: the
    # request was accepted since, and its row of `answers` is gone.
    if accepted_under(db, device_id, write_id):
        raise GatewayError("idempotency_mismatch")


def _check_item(ctx: Context, item: dict | None, given: dict, row: RouterRow | None, files: StewardFiles | None,
                now: float) -> str | None:
    """§12.7 checks 5 to 8 of `given` on `item`, and the condition as it will be typed, sanitized (§7.4), or None.

    The item (5): `not_found`; held, being sent or decided, a card marked read whose router row has left `pending`, a
    steward question marked read whose steward's files close it and a declared question's `ask:` item marked read,
    or refused with its question gone, whose declaration has ended included (`_taken`), `already_answered` with the
    winner (`_already_answered`); a kind
    but poll and yes/no, `not_answerable`; a needs-pane mark, `labels_differ`
    when it is the labels' line, else `needs_pane`, but `invalid_choice` for a choice that is none of the item's
    options, so that a permission dialog's always-allow key, which the card never serves, is refused as no option
    (C1.2); a steward question whose steward has not read S2 and S3, or whose files were not read,
    `steward_not_ready`. The binding (6): a display digest other than the item's, `item_changed`,
    which counts toward the breaker (§13.9). The choice (7): one of the item's options, else `invalid_choice`, and an
    enabled one, else refused by the reason that disables it (`_DISABLED`); for an item whose question takes
    several options (`select` `many`; CC-179) `choices`, each such a key, in the options' order, else `malformed`,
    where a lone `choice` is `page_outdated`, a page from before the item's kind was served, and for every other
    item `choices` is `malformed`; a condition only on a steward question,
    else `condition_not_allowed`, through the sanitizer of outbound text with its limit of 300 (`empty_text`,
    `text_too_long`), and on one line, by LF and by every line end that `str.splitlines` knows, U+2028 and U+2029
    among them, its line at LF alone the one that `str.splitlines` gives, as the grammar compares the two readings, so
    that one that ends with U+2028, which splitlines drops and the send would type, fails closed too; else `malformed`
    (C3.3, C0.6: C11.1 has no line for more).
    The path (8): a risky
    or protected item refuses `swipe` (`risky_path`) and an answer from the outbox (`risky_outbox`).

    A question of Pi's question bridge (`direct`) is answered here where one tap answers it, by one of its options
    (CC-222; John's J245), after the bridge's own checks (`_check_bridge`) and then every check above; any other is a
    form that is answered whole (`_check_form`; CC-245), and an option for it is `page_outdated`."""
    _check_open(ctx, item, row, files, now)
    if item.get("direct"):
        from agent_inbox import questionbridge
        if not questionbridge.one_tap(item["direct"]["spec"]):
            raise GatewayError("page_outdated")
        _check_bridge(ctx, item, given)
    mark = item["marks"]["needs_pane"]
    choices = given.get("choices")  # an answer of several options (CC-179); a notification's answer has no such key
    served = {option["key"]: option for option in item["options"] or ()}
    picked = [served.get(key) for key in ([given["choice"]] if choices is None else choices)]
    if mark is not None:
        if None in picked:  # a key the item never served, a permission dialog's always-allow row's among them (C1.2)
            raise GatewayError("invalid_choice")
        raise GatewayError("labels_differ" if mark == _LABELS_DIFFER else "needs_pane")
    if choices is not None and item.get("select") != SELECT_MANY:
        raise GatewayError("malformed")  # several options named for a question that takes one
    if choices is None and item.get("select") == SELECT_MANY:
        raise GatewayError("page_outdated")  # one option for a question of boxes: a page from before CC-179
    steward = item["id"].startswith("stq:")
    if steward and (files is None or not ready(files.state)):
        raise GatewayError("steward_not_ready")
    if given["display_digest"] != item["display_digest"]:
        ctx.switches.note_digest_mismatch(now)
        raise GatewayError("item_changed")
    if None in picked:
        raise GatewayError("invalid_choice")
    for chosen in picked:
        if not chosen["enabled"]:
            raise GatewayError(_DISABLED.get(chosen["disabled_reason"], "choice_needs_pane"))
    if choices is not None and [key for key in served if key in choices] != choices:
        raise GatewayError("malformed")  # not in the options' order, or a key twice
    condition = given["condition"]
    if condition is not None:
        if not steward:
            raise GatewayError("condition_not_allowed")
        condition = outbound(condition, limit=CONDITION_MOST)
        lines = condition.split("\n")
        if len(lines) != 1 or lines != condition.splitlines():  # U+2028 and U+2029 end a line too, a last one too
            raise GatewayError("malformed")
    if item["risk"]["level"] != "routine":
        if given["path"] == "swipe":
            raise GatewayError("risky_path")
        if given["outbox"]:
            raise GatewayError("risky_outbox")
    return condition


def _check_open(ctx: Context, item: dict | None, row: RouterRow | None, files: StewardFiles | None,
                now: float) -> None:
    """Check 5's first part, which every answer to an item meets alike (`_check_item`, `_check_form`):
    `not_found`; `already_answered` with the winner, for an item that is held, being sent or decided (`_taken`);
    `not_answerable` for a kind but poll and yes/no."""
    if item is None:
        raise GatewayError("not_found")
    row = _row_of(item, row)
    if _taken(item, row, files, now, db=ctx.db):
        raise _already_answered(ctx.db, item, row, files, now)
    if item["kind"] not in _ANSWERABLE:
        raise not_answerable(item)


def _check_bridge(ctx: Context, item: dict, given: dict) -> None:
    """The checks that an answer to a question of Pi's question bridge (`item["direct"]`) meets beyond any other
    answer's, a tap on one of its options (`_check_item`; CC-222) and its editor's whole answer (`_check_form`)
    alike, each refused as `needs_pane`. Warden's interlock, for a question that pi-warden asks: its host one of
    the Warden question hosts, its level `protected`, and no answer by a swipe or from the outbox; a tap on the
    row's button and on the screen's, which are both `screen`, and the screen's armed key, `keyboard`, go
    through. Then for every question: its host one of the question hosts, and a hold, which an answer with none,
    a notification's (`api.ha`), has not. A Warden answer needed a hold of 3 s or more until CC-222, and every
    bridge answer one of more than 0 until its second round. John chooses his hold, from 0 to 5 s and doubled at
    his word (web/src/core/item/hold.ts), and by J245 ("It should only need a click") his tap goes through at his
    own setting, 0 among them, from the screen or by its key; at 0 an answer by a swipe or from the outbox is
    refused still. A hold out of its range never reaches here: the call refuses it first (C3.3)."""
    if item["direct"]["spec"]["owner"] == "warden" and (
            item["asker"]["host"] not in ctx.warden_question_hosts or item["risk"]["level"] != "protected"
            or given["path"] == "swipe" or given["outbox"]):
        raise GatewayError("needs_pane")
    hold = given.get("hold_ms")
    if item["asker"]["host"] not in ctx.question_hosts or hold is None or (
            hold <= 0 and (given["path"] not in _PRESSED or given["outbox"])):
        raise GatewayError("needs_pane")


def _check_form(ctx: Context, item: dict | None, given: dict, row: RouterRow | None, files: StewardFiles | None,
                now: float) -> tuple[dict, str]:
    """The checks of `given`, the answer of a whole form (C8.30), on `item`, in the place of `_check_item`'s and in
    its order where the two share a check; and what they make: the `form` as it will be entered, each typed answer
    the one line that will be typed, and the answer's level of risk.

    The item (5), as for any answer (`_check_open`); then a mark of its shaper's, `labels_differ` or `needs_pane`;
    then `malformed` for an item that is no form, a form that says no questions and one at its review, since such
    an item takes one answer a step. The binding (6): a display digest other than the item's, `item_changed`, which
    counts toward the breaker as for any answer; then `from` other than the form's step, and a `digest` other than
    the form's own (`model.form_digest`), each `item_changed` and neither counted, so that no check that this
    answer adds can trip the breaker. The answers (7): as many as the questions from `from` on, else `malformed`;
    and each as its question takes it (`_fitting`), else the refusal that such an answer to that question alone
    has, with `question`, the question's number from 1. The path (8) refuses nothing here: by a swipe and from
    the outbox such an answer is `malformed` already (`_given`), whatever its questions' risk. Its level, which
    its rate is counted by, is the highest of the questions that it answers."""
    _check_open(ctx, item, row, files, now)
    mark = item["marks"]["needs_pane"]
    if mark is not None:
        raise GatewayError("labels_differ" if mark == _LABELS_DIFFER else "needs_pane")
    whole, form = given["form"], item["form"] or {}
    if "opening" in whole or item.get("direct"):
        from agent_inbox import questionbridge
        direct = item.get("direct")
        if not direct or whole.get("opening") != direct["opening"] or given["display_digest"] != item["display_digest"]:
            raise GatewayError("item_changed")
        _check_bridge(ctx, item, given)
        if questionbridge.disowned(direct["spec"], whole["answers"]):
            raise GatewayError("invalid_choice")  # a goal draft's auditor is Enabled, by the gateway (J254; CC-226)
        try:
            questionbridge.resolve(direct["spec"], whole["answers"])
        except ValueError:
            raise GatewayError("malformed") from None
        return whole, _riskiest([item["risk"]["level"], *(one["risk"] for one in form.get("questions") or ())])
    questions = form.get("questions")
    if questions is None or form.get("review") is not False:
        raise GatewayError("malformed")
    if given["display_digest"] != item["display_digest"]:
        ctx.switches.note_digest_mismatch(now)
        raise GatewayError("item_changed")
    if whole["from"] != form["step"] or whole["digest"] != form_digest(item):
        raise GatewayError("item_changed")  # not counted: only the display digest's mismatch is (13.9)
    asked = questions[whole["from"] - 1:]
    if len(whole["answers"]) != len(asked):
        raise GatewayError("malformed")
    answers = [_fitting(ctx, item, question, answer, number)
               for number, (question, answer) in enumerate(zip(asked, whole["answers"]), whole["from"])]
    return {**whole, "answers": answers}, _riskiest([question["risk"] for question in asked])


def _riskiest(levels: list[str]) -> str:
    """The highest of the risk `levels` that a write answers, one that this build does not know above them all."""
    return max(levels, key=lambda one: _LEVELS.index(one) if one in _LEVELS else len(_LEVELS))


def _fitting(ctx: Context, item: dict, question: dict, answer: dict, number: int) -> dict:
    """One answer of a whole form (C8.30) as it will be entered, where it fits `question`, the Question of
    `item`'s form that it answers; else the refusal that such an answer to that question alone has today, with
    `question`, the question's `number` from 1, among its args.

    `choice`, for a question of one option: one of its options, else `invalid_choice`, and an enabled one, else
    refused by the reason that disables it (`_DISABLED`); for a question that takes several, `page_outdated`.
    `choices`, for a question that takes several: each such a key, in the options' order and none twice, else
    `malformed`, as it is for a question of one option. `text`, for a question that takes his own words
    (`typed`), else `not_answerable`: the one line that the gateway will type, by the checks of a Reply's text to
    a session's own question (`dialog._own_line`, `dialog._check_steward`; C8.19) and with their refusals."""
    from agent_inbox.api import dialog  # imported here, so that `dialog`, which imports this module, meets it whole
    try:
        (kind, value), = answer.items()
        if kind == "text":
            if question["typed"] is not True:
                raise not_answerable(item)
            sent = dialog._own_line(value)
            dialog._check_steward(ctx, item, None, sent)
            return {"text": sent}
        many = question["select"] == SELECT_MANY
        if kind == "choices" and not many:
            raise GatewayError("malformed")  # several options named for a question that takes one
        if kind == "choice" and many:
            raise GatewayError("page_outdated")  # one option for a question of boxes
        served = {option["key"]: option for option in question["options"]}
        picked = [served.get(key) for key in ([value] if kind == "choice" else value)]
        if None in picked:
            raise GatewayError("invalid_choice")
        for chosen in picked:
            if not chosen["enabled"]:
                raise GatewayError(_DISABLED.get(chosen["disabled_reason"], "choice_needs_pane"))
        if kind == "choices" and [key for key in served if key in value] != value:
            raise GatewayError("malformed")  # not in the options' order, or a key twice
        return {kind: value}
    except GatewayError as refusal:
        refusal.args_["question"] = number
        raise


def _row_of(item: dict, row: RouterRow | None) -> RouterRow | None:
    """`row`, the router row `_evidence` read, while it is still the item's current row; None for one read for
    another step, of a form that has moved on since."""
    return row if row is None or row.id == item["native"]["router_id"] else None


def _taken(item: dict, row: RouterRow | None, files: StewardFiles | None, now: float, *,
           db: sqlite3.Connection | None = None) -> bool:
    """Whether an answer other than this one has the item (§4.9: one answer wins): one that the item holds under way or
    that decided it, another that decided it, or, for an item marked read, which stays answerable from the history
    while its question is open (§4.7), one that its source says closed it: a card's router row no longer `pending` or
    `publishing`, a steward's files that close the question (`steward_outcome`), or,
    for a declared question's `ask:` item, read in the store `db`, a declaration that stands on it no longer
    (`declared.standing`), its session having moved on, ended or asked again (C8.12). A source that was not read, the
    store not given among them, says nothing, and the owner's own check decides after the hold (§12.7 check 9).

    An `ask:` item `refused` out of the stream on which no declaration stands is taken too: C8.12's `changed` row
    closed it, its question gone, and nothing but Mark read would take it out of its run again were a later answer
    held, undone or left unsent, which puts an item back `open`. Its winner
    is not known, so the 409 reads `Already answered at the terminal.`"""
    state = item["state"]
    if state in _OWN_ANSWER or state in _DECIDED_ELSEWHERE:
        return True
    if (db is not None and item["id"].startswith("ask:") and state == "refused" and item["stream"] is None
            and standing(db, item["id"]) is None):
        return True
    if state != "marked_read":
        return False
    if row is not None:
        return row.status not in OPEN_ROWS
    if db is not None and item["id"].startswith("ask:"):
        return standing(db, item["id"]) is None
    return files is not None and steward_outcome(item, files, now) is not None


def _already_answered(db: sqlite3.Connection, item: dict, row: RouterRow | None, files: StewardFiles | None,
                      now: float) -> GatewayError:
    """C3.1's 409: `already_answered` with the winner beside it (`_winner`), and as args its choice, the item's default
    and its Positron flag, from which C11.1's line is composed (`vocab.already_answered_line`; C11.0). The one 409 of
    every write that another holds or that is decided, the chats' (`api.chats._chat_taken`) among them."""
    winner = _winner(db, item, row, files, now)
    default = None if item["default"] is None else item["default"]["text"]
    return GatewayError("already_answered", {"winner": winner}, key=winner["choice"], default=default,
                        positron=item["positron"])


def _winner(db: sqlite3.Connection, item: dict, row: RouterRow | None, files: StewardFiles | None, now: float) -> dict:
    """C3.1's winner of a taken item, its five keys present and `at` never null (the ruling F3): a write of John's that
    is no answer and holds the item, a Mark read, a batch read or a Done for now, by its hold's device
    (`_write_holding`); the answer the item holds while it is held or being sent,
    or once it has decided the item, at its tap; else whom the item's source names, its router row by its reply and the
    option the router keyed, at the time of the item's reason, or the DECISIONS.md line that names its q-id, by its
    label and its letter, at its stamp, as the engine names it (F-7), so that a default's line prints the default's own
    time; but for a card that left as answered in its pane with no option named, as withdrawal's rule 7 closes one
    (`_closed_in_pane`), the pane, with no choice, at the time of that reason, judged before its row is read, so that
    the item keeps its winner whatever its row has become since (C1.8, "The row after it"); a Reply and a Chat on a
    menu winning with no choice, the row they chose being no option of the card (`_winning_choice`); and an unknown
    winner, with no choice, where neither is read or names one, at the time of the item's reason. A declared
    question's `ask:` item that a message of John's closed, in his own words, has the winner that its declaration
    kept (`declared.winner_of`; C8.12): his device, or a notification with its via, no choice, at the send, and never
    an answer that the item still holds, which that close dropped; one that left by its session's own evidence has
    the unknown winner."""
    holding = _write_holding(db, item)
    if holding is not None:
        return holding
    if item["id"].startswith("ask:") and (words := winner_of(db, item)) is not None:
        return words
    answer = item["answer"]
    if item["state"] in _OWN_ANSWER and answer is not None:
        named, at = answer, answer["given_at"]
    else:
        named, at = None, ts(now) if item["reason"] is None else item["reason"]["at"]
        if _closed_in_pane(item):  # rule 7's close stands, whatever its row has become since (C1.8)
            named = {"by": "pane"}
        elif row is not None:
            named = row_winner(row.reply, row.choice, now)
        elif files is not None and (outcome := steward_outcome(item, files, now)) is not None and outcome[2]:
            named = outcome[2]
            at = named["at"]
    named = named or {"by": "unknown"}
    return {"by": named["by"], "device_id": named.get("device_id"), "via": named.get("via"),
            "choice": _winning_choice(named, row), "at": at}


def _closed_in_pane(item: dict) -> bool:
    """Whether a card left as answered in its pane with no option named: `resolved_elsewhere` under the reason
    `answered_in_pane` in its first text (C1.5), as the transcript watch closes one (C1.8's rule 7)."""
    reason = item["reason"] or {}
    return (item["id"].startswith("qna:") and item["state"] == "resolved_elsewhere"
            and (reason.get("code"), reason.get("text")) == ("answered_in_pane", REASONS["answered_in_pane"][0]))


def _winning_choice(named: dict, row: RouterRow | None) -> str | None:
    """The option that a winner's line names (C3.1, C11.0): the winner's `choice`, but none for a Reply, whose row is
    the menu's "Type something.", nor for a Chat on a menu, whose row is its "Chat about this": neither is an option
    that the card ever showed, as the history's reason names neither (C8.8). A No, then chat keeps its key, the
    dialog's own No. A Reply is told by its path, `text`; a Chat on a menu by its path, `chat`, with no text where the
    item's own answer is the winner, and, where only the router's `row` names the winner, by the row's snapshot
    marking the keyed row as `escapes.chat` (C8.1)."""
    choice, path = named.get("choice"), named.get("path")
    if path == "text":
        return None
    if path == "chat":
        if "text" in named:
            return choice if named["text"] is not None else None
        marks = None if row is None else row.snapshot.get("escapes")
        if isinstance(marks, dict) and marks.get("chat") == choice:
            return None
    return choice


def _write_holding(db: sqlite3.Connection, item: dict) -> dict | None:
    """C3.1's winner of an item `held` by a write of John's that is no answer, a Mark read, a batch read or a Done for
    now (`_HOLDING_WRITES`), while the item holds no answer in its own hold: the newest such hold still pending that
    names it, as its target or among a batch's targets, by `app`, its device's id, no choice, at the time it was placed,
    so that John's own pending write is never put down to the pane, nor to an old answer the item still holds (C1.2's
    `by` has no `device`, and `app` with the device's id names it). None for an item that no such hold holds."""
    if item["state"] != "held" or (item["answer"] or {}).get("hold_id") is not None:
        return None
    ops = ", ".join("?" * len(_HOLDING_WRITES))
    pending = db.execute(
        f"SELECT device_id, created_at FROM holds WHERE state = 'held' AND op IN ({ops}) AND (target = ? OR EXISTS "
        "(SELECT 1 FROM json_each(holds.targets) WHERE value = ?)) ORDER BY rowid DESC LIMIT 1",
        (*_HOLDING_WRITES, item["id"], item["id"])).fetchone()
    return None if pending is None else {"by": "app", "device_id": pending["device_id"], "via": None, "choice": None,
                                         "at": ts(pending["created_at"])}


def _accept(ctx: Context, request: web.Request, device_id: str, item: dict, given: dict, binding: str,
            now: float) -> dict:
    """The answer accepted, in one transaction (§12.9): its hold, op `answer`, due `hold_ms` from now; the item `held`
    with the answer, whose receipt is `held`; the answer's row of `answers`, bound to its tuple, with its receipt, the
    request's signature, which R1 writes to its task log (C8.2), and what its applier sends; and the `answer` record,
    with the request's signature, `replayed` false, as a replay's says true, the tap's time and the outbox flag, which
    the row of `answers` holds only until prune, and the body as it was signed, in base64, so that its digest, and then
    its signature, can be checked off hera against the answer it carried: ids, an option's key, a display digest, a time
    and a steward's condition, never an item's text (§12.9).

    The answer of a whole form (C8.30), `given["form"]` as its checks made it: its answers are kept in its row of
    `answers` alone, with what its applier sends, while it may still be entered (`receipts.record_receipt` takes
    his words out of the row with the receipt that ends it), and the item's `answer` names no option
    and carries no word of his. Its record keeps the body as it was signed only where no answer of it is his own
    words; where one is, the body with each such `text` replaced by the SHA-256 of its UTF-8, in lowercase hex, and
    `text_sha256` true beside it, so that the audit holds no word of his: that body's digest is then not the
    request's, and its signature cannot be checked from the record, as a Reply's cannot (`_recorded_body`).
    C3.1's 202 body."""
    sig, db, whole = request_sig(request), ctx.db, given.get("form")
    with txn(db):
        hold = ctx.holds.place(device_id, "answer", item["id"], given["hold_ms"], now, answer_id=given["answer_id"],
                               request_sig=sig)
        receipt = _held_receipt(item, answer_key(given), now, ctx.cfg.tz, whole=whole is not None)
        put_item(db, _held(item, device_id, given, hold, receipt), now, ctx.tag_key)
        payload = {name: given[name] for name in ("choice", "choices", "condition", "display_digest", "given_at",
                                                  "hold_ms", "outbox", "path")}
        if whole is not None:
            payload["form"] = whole
        bind_write(db, device_id, given["answer_id"], "answer", item["id"], binding, hold["hold_id"], receipt, payload,
                   sig, now)
        append_audit(db, audit_body("answer", now, request_sig=sig, device_id=device_id, answer_id=given["answer_id"],
                                    target=item["id"], path=given["path"], given_at=given["given_at"],
                                    outbox=given["outbox"], **_recorded_body(request[BODY], whole),
                                    verdict="accepted", replayed=False), now)
    ctx.bus.notify()
    return _accepted(hold["hold_id"], hold["due_at"], item["id"], given["answer_id"], receipt, replayed=False)


def _recorded_body(signed: bytes, whole: dict | None) -> dict:
    """What the record of an accepted answer keeps of its body, `signed`, the bytes that the request signed:
    `body_base64`, those bytes in base64. For the answer of a whole form `whole` that carries words of John's own
    (C8.30), the body is kept with the `text` of each answer of its `form` replaced by the SHA-256 of that text's
    UTF-8, in lowercase hex, as compact JSON, and `text_sha256` true says so: no word of his is in the audit."""
    if whole and "opening" in whole:
        # Do not keep arbitrary extra body fields or prose in the audit trail.
        return {"body_sha256": hashlib.sha256(signed).hexdigest(), "text_sha256": True}
    if whole is None or not any("text" in one for one in whole["answers"]):
        return {"body_base64": base64.b64encode(signed).decode("ascii")}
    body = json.loads(signed)
    for one in body["form"]["answers"]:
        if "text" in one:
            one["text"] = hashlib.sha256(one["text"].encode("utf-8")).hexdigest()
    kept = json.dumps(body, separators=(",", ":"), ensure_ascii=True).encode("ascii")
    return {"body_base64": base64.b64encode(kept).decode("ascii"), "text_sha256": True}


def _accepted(hold_id: str, due_at: str | None, target: str, answer_id: str, receipt: dict, *,
              replayed: bool) -> dict:
    """C3.1's 202 body of an answer, every key in its order, with the answer's receipt (C3.3)."""
    return {**_hold_body(hold_id, due_at, "answer", target, answer_id=answer_id, replayed=replayed), "receipt": receipt}


def _held_receipt(item: dict, key: str | None, now: float, tz: str, *, whole: bool = False) -> dict:
    """C11.2's `held` receipt, `Answered {key} · {title} · Undo`; for a Positron item, and for one whose asker shows no
    title, `Answered {key} · Undo` (C1.6), so that the receipt that the 202, the answer's row and the item carry, and
    every event that pushes the item, names no Positron title. The app's strip keeps the title in memory alone.
    With `whole`, the answer of a whole form (C8.30), which names no key: the receipt's code is `form`, and its
    line says the answers in words, with the title or without it by the same rule."""
    title = item["asker"]["title"]
    if whole and (item["positron"] or title is None):
        return new_receipt("held", "form", line(FORM_LINES["held_untitled"], tz), now)
    if whole:
        return line_receipt("held", "form", now, tz, title=title)
    if item["positron"] or title is None:
        return new_receipt("held", None, line(HELD_UNTITLED[None], tz, key=key), now)
    return line_receipt("held", None, now, tz, key=key, title=title)


def _held(item: dict, device_id: str, given: dict, hold: dict, receipt: dict) -> dict:
    """`item` held with the device's answer (C1.2, C1.4), as a copy: out of the stream while the undo strip shows, with
    no reason, since it has not left, and its `answer` the one given, with its hold and its receipt."""
    out = copy.deepcopy(item)
    out.update(state="held", reason=None, answer={
        "answer_id": given["answer_id"], "by": "app", "device_id": device_id, "via": None, "path": given["path"],
        "choice": given["choice"], "choices": given["choices"], "condition": given["condition"], "text": None,
        "given_at": given["given_at"], "hold_id": hold["hold_id"], "due_at": hold["due_at"], "receipt": receipt,
        "decision": None})
    out["stream"] = stream_of(out)
    return out


# The executor that carries an answer to its owner, by the kind of the item's id: R1 for a card, and the conductor
# route for a steward question, in the steward's grammar, and for a declared poll, as its option's label.
_EXECUTORS = {"qna": send_router_answer, "stq": send_steward_answer, "ask": send_declared_answer}
# And for an answer from the app alone, whose hold can be undone: a Pi session's own question, a `page:` item, which
# the gateway itself types into its box (`executors.native.send_native_answer`; C8.15); where the item says that its box
# stands at its editor of a typed answer, after the one look that says whether the tap is typed there as its option's
# label (`executors.nativetext.send_tap`; CC-196). An answer from a notification is not held, and is carried to none
# (`api.ha`, which reads `_EXECUTORS`).
_APP_EXECUTORS = {"page": send_tap}


async def _apply_answer(ctx: Context, hold: dict, *, state: str = "held") -> NotSent | None:
    """`HOLD_APPLIERS["answer"]`: the held answer carried to the item's owner once its hold falls due (§12.4 A step 5,
    §12.4 B step 3). Before anything is awaited, in one transaction, the item that still holds the answer in its hold
    is set `sending`, with C11.2's `Sending {key}` receipt on the item and on the answer's row, `Sending {key}, given
    {time} offline` for an answer from the outbox, and the event streams are woken; then its executor is awaited with
    the answer, its hold and the request's signature, and writes the outcome; a `sending` receipt that the router's
    returns says only that the router's row has yet to settle the answer, and a `sent` one that the steward's returns
    that the engine settles it from the steward's reply and its files. An answer whose item no longer holds it in its
    hold, as when the engine closed the item before a hold of 0 took effect, or whose item no executor carries, is sent
    nothing, which the applier returns (`NOT_SENT`): the hold manager drops its hold `not_sent`, the answer's receipt
    `dropped`, `Not sent`, and an item it still holds in its hold back in its run (`Holds._unsent`). An answer to a
    session whose answers were paused after the router refused them while the hold waited (§13.9) is sent nothing too,
    and is kept for another try (`redelivery.keep`; C8.21), its cause `target_paused`. So is, on the development gateway
    alone, an answer to a fixture session that its fleet holds answers back from, for the cause the fleet names
    (`_fixture_cause`; C4.6).

    `state` is the state that the item holds the answer in: `held` for a hold's, and `delivering` for an answer
    that was kept and is tried again (`_again`), which takes this same path."""
    db, now = ctx.db, ctx.clock.now()
    device_id, answer_id = hold["device_id"], hold["answer_id"]
    owner = hold["target"].partition(":")[0]
    send = _APP_EXECUTORS.get(owner) or _EXECUTORS.get(owner)
    with txn(db):
        stored = db.execute("SELECT payload, signature FROM answers WHERE device_id = ? AND answer_id = ?",
                            (device_id, answer_id)).fetchone()
        given = json.loads(stored["payload"])
        item = get_item(db, hold["target"])
        held = item is not None and item["state"] == state and holds_answer(item, device_id, answer_id)
        if send is None or not held:
            log_event("answer.not_sent", target=hold["target"], answer=answer_id,
                      cause="not_held" if not held else "no_executor")
            return NOT_SENT
        session_id = item["asker"]["session_id"]
        cause = ("target_paused" if session_id is not None and ctx.switches.target_paused(session_id, now)
                 else _fixture_cause(ctx, session_id))
        if cause is not None:
            log_event("answer.not_sent", target=hold["target"], answer=answer_id, cause=cause)
            redelivery.keep(ctx, item, {"device_id": device_id, "answer_id": answer_id, "hold_id": hold["hold_id"]},
                            cause, now)
            ctx.bus.notify()
            return None
        receipt = _sending_receipt(given, now, ctx.cfg.tz)
        item = put_item(db, _sending(item, receipt), now, ctx.tag_key)
        record_receipt(db, device_id, answer_id, receipt)
    ctx.bus.notify()
    whole = given.get("form")  # the answer of a whole form (C8.30) hands its form on; no other answer has the key
    # An answer that Pi's question bridge delivers, its editor's whole one or a tap on an option (CC-222), is bound
    # there to what the item showed, and says whether it is tried again (`executors.direct.send`).
    bridged = (whole is not None and "opening" in whole) or broker_owned(item)
    await send(ctx, item, {"answer_id": answer_id, "device_id": device_id, "choice": given["choice"],
                           "choices": given.get("choices"), **({} if whole is None else {"form": whole}),
                           **({"display_digest": given["display_digest"], "retry": state == "delivering"}
                              if bridged else {}),
                           "condition": given["condition"], "path": given["path"], "given_at": given["given_at"],
                           "outbox": given["outbox"], "hold_id": hold["hold_id"],
                           "signature": json.loads(stored["signature"])})
    return None


def _fixture_cause(ctx: Context, session_id: str | None) -> str | None:
    """The cause for which the development fleet has a tap's answer to `session_id`, or a typed Reply
    (`dialog._set_sending`), kept from its executor (`dev-fleet set <title> undelivered=<cause>`; C4.6), so that a
    browser case of the page's sees an answer that was not delivered without production's ten minutes; None for
    none. Production has no such word: its gateway
    returns None here before the fleet's module is so much as loaded, whatever file stands under its state."""
    if ctx.cfg.env != "dev":
        return None
    from agent_inbox.devfleet import fleet  # the development gateway's alone
    return fleet.undelivered(ctx.cfg, session_id)


def _again(apply):
    """A sender of `redelivery.SENDERS` over the applier `apply`, an answer's or a Reply's: what was kept is tried
    again by its applier's own path, from `delivering` (C8.21). While the kill switch or the breaker stands nothing
    is called, and it is kept on."""
    async def again(ctx: Context, wait: dict) -> None:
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
        await apply(ctx, wait, state="delivering")
    return again


def _paused_line(ctx: Context, item: dict, session_id: str) -> str:
    """C11.1's `target_paused` line for `item`'s session, as the answer call refuses with it, a Positron item's title
    withheld (`vocab.error_body`), without its closing period, as the drop's line of an answer that its pause stopped
    when its hold fell due."""
    paused = GatewayError("target_paused", title=item["asker"]["title"] or session_id, positron=item["positron"])
    return error_body(paused, ctx.cfg.tz)[1]["error"]["reason"].removesuffix(".")


def _sending_receipt(given: dict, now: float, tz: str) -> dict:
    """C11.2's `sending` receipt: `Sending {key}`, or from the outbox `Sending {key}, given {time} offline`, the time
    of the tap in hera's zone; its code stays null either way (vocab.RECEIPTS). For the answer of a whole form
    (C8.30), which names no key: `Sending answers`, under the code `answers`, the first of the receipts that say how
    far its entering has come (`executors.native.stepped`)."""
    if given.get("form") is not None:
        return line_receipt("sending", "answers", now, tz)
    template = RECEIPTS[("sending", "outbox" if given["outbox"] else None)]
    return new_receipt("sending", None, line(template, tz, key=answer_key(given), time=given["given_at"]), now)


def _sending(item: dict, receipt: dict) -> dict:
    """`item` as its answer goes to its owner (C1.4), as a copy: `sending`, out of the stream, its answer no longer
    held, with `receipt`."""
    out = copy.deepcopy(item)
    out["state"] = "sending"
    out["answer"].update(hold_id=None, due_at=None, receipt=receipt)
    out["stream"] = stream_of(out)
    return out


# Mark read, Not a question and unread (C3.3, §4.7, §6.10).

def _mark(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict) -> dict:
    """The checks of a Mark read, a Not a question or an unread of `item_id`, in their order, and its acceptance: the
    write's id (`signed_write`) and the body's shape (`_read_given`); the kill switch and the breaker, which refuse
    every write (§13.10), but no path's pause nor a host's reach, since it types into no session; and the item
    (`_markable`). Accepted, in one transaction: its hold, op `read` or `unread`, due `hold_ms` from now, a read's
    carrying its reason, `read` or `noise`, as its `note`, and the item's state and reason as its `prior_state`, which
    its applier and its end read from the hold, never from the process;
    for a read of an item in its run, open, uncertain, not applied or refused, the item `held`, out of the stream while
    the undo strip shows (C1.4), and of one marked read already, nothing written (`_takes`); and the record, with the
    request's signature. It takes no typed-operation token (§13.9). C3.1's 202 body."""
    sig = signed_write(ctx, request, body.get("write_id"))
    read, reason, hold_ms = _read_given(body)
    now = ctx.clock.now()
    ctx.switches.check_writes(now)
    item = get_item(ctx.db, item_id)
    _markable(ctx.db, item, read, now)
    op = "read" if read else "unread"
    with txn(ctx.db):
        hold = ctx.holds.place(device_id, op, item_id, hold_ms, now, request_sig=sig, note=reason,
                               prior_state=_prior_states([item]) if read else None)
        if read and _takes(item):
            put_item(ctx.db, _held_by_write(item), now, ctx.tag_key)
        append_audit(ctx.db, audit_body(op, now, request_sig=sig, device_id=device_id, target=item_id, reason=reason,
                                        verdict="accepted"), now)
    ctx.bus.notify()
    return _hold_body(hold["hold_id"], hold["due_at"], op, item_id)


def _takes(item: dict) -> bool:
    """Whether a Mark read takes `item` `held` while its hold is pending: an item in its run of the stream, open,
    uncertain, not applied or refused, as any write takes one (C1.4),
    and not one marked read already, which is out of the stream, and which the mark leaves as it is."""
    return item["state"] != "marked_read"


def _prior_states(items: list[dict]) -> dict[str, dict]:
    """By each item's id, the state and the reason it had when a Mark read or a batch took it (the hold's
    `prior_state`): what an undo, a drop or a restart gives an item that the write held (`Holds._release`), and what
    its applier finds it in while the write still holds it (`_while_held`)."""
    return {item["id"]: {"state": item["state"], "reason": item["reason"]} for item in items}


def _while_held(prior: dict | None) -> str:
    """The state that a Mark read leaves an item in while its hold is pending, by the state the hold records it had
    (`prior`): `marked_read` for one marked read already, which the mark leaves as it is, else `held`, as the mark took
    it (`_takes`); `held` for an item the hold records nothing of."""
    return "marked_read" if prior is not None and prior["state"] == "marked_read" else "held"


def _read_given(body: dict) -> tuple[bool, str | None, int]:
    """C3.3's body of a read: `read` true with `reason` `read` or `noise`, or `read` false with `reason` null, else
    `malformed`; then `hold_ms` (`_hold_ms`)."""
    read, reason = body.get("read"), body.get("reason")
    if not (read is True and reason in READ_REASONS or read is False and reason is None):
        raise GatewayError("malformed")
    return read, reason, _hold_ms(body)


def _markable(db: sqlite3.Connection, item: dict | None, read: bool, now: float) -> None:
    """Whether `item` may be marked read, or with `read` false unread, refused in this order: `not_found`; a chat,
    which leaves the stream only by Done for now, `use_done`; an item held or being sent, whose hold or send is its
    pending answer, `already_answered` with the winner, as an answer to it would be; for an unread, an item no longer
    marked read, which has changed since the history showed it, `item_changed`, `Item changed: look again.`, and then an
    `ask:` item on which no declaration stands (`declared.standing`), its session having moved on, ended or asked again,
    which stays marked read, `item_changed` too (C3.3, C8.12); and for a Mark read, an item neither in the unread stream
    nor marked read already, which has left it on an answer or on its own evidence, `already_answered` too. An item
    marked read already may be marked again, so that Not a question can be told of it after a Mark read, which cancels
    the return that Mark read set."""
    if item is None:
        raise GatewayError("not_found")
    if item["id"].startswith("chat:"):
        raise GatewayError("use_done")
    if item["state"] in _IN_FLIGHT:
        raise _already_answered(db, item, None, None, now)
    if not read:
        if item["state"] != "marked_read":
            raise GatewayError("item_changed")
        if item["id"].startswith("ask:") and standing(db, item["id"]) is None:
            raise GatewayError("item_changed")
    elif item["stream"] is None and item["state"] != "marked_read":
        raise _already_answered(db, item, None, None, now)


def _held_by_write(item: dict) -> dict:
    """`item`, in its run, held by a write that is no answer, a Mark read, as a copy (C1.4): out of the stream while the
    undo strip shows, with no reason, since it has not left, its answer and its marks as they were, so that a hold
    which takes no effect gives it back the state and the reason it had (`Holds._release`)."""
    out = copy.deepcopy(item)
    out.update(state="held", reason=None)
    out["stream"] = stream_of(out)
    return out


def _mark_batch(ctx: Context, request: web.Request, device_id: str, body: dict) -> dict:
    """The checks of a batch of notices marked read, in their order, and its acceptance: the write's id (`signed_write`)
    and the body's shape (`_batch_given`); the kill switch and the breaker; then the notices, the whole call refused by
    the first of these that one of them fails: an id that names no stored item, `not_found`; an item that is no notice,
    `notices_only` (C3.3, UX-11); and one that cannot be marked read (`_markable`). Accepted, in one transaction: one
    hold, op `read-batch`, its target the first notice and its targets all of them, which no notice's resolving drops,
    the first's included, since its applier passes over each notice that left it (`Applier.drop_when_resolved`), with
    each notice's state and reason as its `prior_state`; every notice in its run `held`, and one marked read already
    left as it is (`_takes`); and the record. C3.1's 202 body."""
    sig = signed_write(ctx, request, body.get("write_id"))
    targets, hold_ms = _batch_given(body)
    now = ctx.clock.now()
    ctx.switches.check_writes(now)
    items = items_by_ids(ctx.db, targets)
    if len(items) < len(targets):
        raise GatewayError("not_found")
    if any(item["kind"] != "notice" for item in items):
        raise GatewayError("notices_only")
    for item in items:
        _markable(ctx.db, item, True, now)
    with txn(ctx.db):
        hold = ctx.holds.place(device_id, "read-batch", targets[0], hold_ms, now, targets=targets, request_sig=sig,
                               prior_state=_prior_states(items))
        for item in items:
            if _takes(item):
                put_item(ctx.db, _held_by_write(item), now, ctx.tag_key)
        append_audit(ctx.db, audit_body("read-batch", now, request_sig=sig, device_id=device_id, target=targets[0],
                                        targets=targets, verdict="accepted"), now)
    ctx.bus.notify()
    return _hold_body(hold["hold_id"], hold["due_at"], "read-batch", targets[0])


def _batch_given(body: dict) -> tuple[list[str], int]:
    """C3.3's batch: `ids` a list of 1 to 200 strings, else `malformed`, each kept once in its order; then `hold_ms`
    (`_hold_ms`)."""
    given = body.get("ids")
    if not (isinstance(given, list) and 1 <= len(given) <= READ_BATCH_MOST
            and all(isinstance(each, str) for each in given)):
        raise GatewayError("malformed")
    return list(dict.fromkeys(given)), _hold_ms(body)


async def _apply_read(ctx: Context, hold: dict) -> NotSent | None:
    """`HOLD_APPLIERS["read"]`: Mark read, or Not a question, once its hold falls due, in one transaction and with
    nothing awaited: the item marked read (`_mark_read`), by the reason the hold carries (`note`), while it is still as
    the mark left it (`_while_held`), `held` for an item of its run, else marked read already. An item that left that
    state meanwhile is left as it is: one the engine closed, one that Mark read's return brought back, one that an
    answer from the history holds. A hold that carries no reason, which no read call placed, takes no effect, which
    the applier returns (`NOT_SENT`): the hold manager drops it, and gives an item it holds back its state."""
    db, now = ctx.db, ctx.clock.now()
    reason = hold.get("note")
    if reason not in READ_REASONS:
        log_event("read.no_reason", hold=hold["hold_id"], target=hold["target"])
        return NOT_SENT
    with txn(db):
        item = get_item(db, hold["target"])
        if item is None or item["state"] != _while_held((hold.get("prior_state") or {}).get(item["id"])):
            log_event("read.not_held", target=hold["target"])
        else:
            _mark_read(ctx, item, hold["device_id"], now, noise=reason == "noise")
    return None


async def _apply_read_batch(ctx: Context, hold: dict) -> None:
    """`HOLD_APPLIERS["read-batch"]`: each notice of the batch marked read (`_mark_read`) while it is still as the
    batch left it (`_while_held`, by the states its hold records), `held`, or marked read already, in one transaction
    and with nothing awaited. A notice that left that state meanwhile, as one whose condition cleared, is passed over,
    so that no notice's resolving drops the batch's hold (`Applier.drop_when_resolved`), its target's included."""
    db, now = ctx.db, ctx.clock.now()
    prior = hold.get("prior_state") or {}
    with txn(db):
        for item in items_by_ids(db, [hold["target"], *(hold["targets"] or ())]):
            if item["state"] == _while_held(prior.get(item["id"])):
                _mark_read(ctx, item, hold["device_id"], now, noise=False)
            else:
                log_event("read.not_held", target=item["id"], hold=hold["hold_id"])


async def _apply_unread(ctx: Context, hold: dict) -> None:
    """`HOLD_APPLIERS["unread"]`: the item, still marked read, back in its run of the stream once its hold falls due
    (C1.4), in one transaction and with nothing awaited. It keeps `marks.returned`, so that an item that has come back
    once after Mark read comes back no more, and the return the store holds for
    it, which stands for a Mark read after. An item no longer marked read is left as it is, and so is an
    `ask:` item on which no declaration stands any more (`declared.standing`), its declaration having ended while
    the unread was held: it stays marked read (C3.3, C8.12)."""
    db, now = ctx.db, ctx.clock.now()
    with txn(db):
        item = get_item(db, hold["target"])
        if item is None or item["state"] != "marked_read":
            log_event("unread.not_marked_read", target=hold["target"])
        elif item["id"].startswith("ask:") and standing(db, item["id"]) is None:
            log_event("unread.declaration_ended", target=hold["target"])
        else:
            put_item(db, reopen(item, returned=item["marks"]["returned"]), now, ctx.tag_key)


def _mark_read(ctx: Context, item: dict, device_id: str, now: float, *, noise: bool) -> None:
    """In the caller's transaction: `item` marked read, `Marked read` or for Not a question `Noise`
    (`lifecycle.mark_read`), with the return that the store holds for it standing, and the return it then has kept
    (`store.set_return_at`): once, 30 minutes on, for a question (J241, CC-205), and 4 hours on for a prose chat; none
    for a notice, for Not a question, and for an item that has come back once already. For Not a question the report
    the director reads (§6.10): the item, the page's dedupe key and location as the scanner gave them, the device and
    the time, once for an item, so that a second Not a question of an item already reported reports nothing more."""
    db = ctx.db
    marked, back_at = mark_read(item, now, ctx.cfg.tz, noise=noise, return_at=return_at(db, item["id"]),
                                reach=escapes.reach(db, ctx.catalog, item["asker"]["session_id"]))
    put_item(db, marked, now, ctx.tag_key)
    set_return_at(db, item["id"], back_at)
    if is_suggested(item):  # he lets the session stand as it is: no goal of its is resumed (CC-234)
        goalresume.drop(db, item["asker"]["session_id"])
    if noise:
        db.execute("INSERT INTO noise (item_id, dedupe_key, location, device_id, at) SELECT ?, ?, ?, ?, ? "
                   "WHERE NOT EXISTS (SELECT 1 FROM noise WHERE item_id = ?)",
                   (item["id"], item["native"]["dedupe_key"], item["native"]["location"], device_id, now,
                    item["id"]))


# Chat on an item (C3.3, §6.9, §7.8).

async def _open_chat(ctx: Context, sig: dict, device_id: str, item_id: str) -> dict:
    """The chat that `item_id` opens without a hold (C3.3), `{"chat_id", "created"}`, for the request whose record
    keeps `sig`, its signature with the device and the write's id (`signed_write`), its checks in their order:
    `not_found` for an item the store lacks; `chat_unavailable` for an `escapes.chat` that is null or disabled;
    `item_changed` for one whose via is now `router-chat` or `no-then-chat`, a held Chat's, so that the app reads the
    item again. Then a steward question opens its steward's conductor chat, `chat:<session>` of the conductor the
    catalog names after the steward its id names, made by `shape_conductor_chat` when the store holds none, with the
    steward's files read off the event loop for its topic, `since` now and its stream the one `open` puts it in (C1.1,
    C1.4), `chat_unavailable` while the catalog names none; a `chat:` item returns its own id; and any other item opens
    its session's chat, the stored one, else made empty, its route by C1.2's rule, as `POST /v1/chats` makes it
    (`executors.conductor.session_chat`), `chat_unavailable` while the catalog does not list the session. It is made
    and recorded as `chat`, with the chat and whether it was made, by the direct route's one block for it
    (`executors.conductor.open_chat`)."""
    item = get_item(ctx.db, item_id)
    if item is None:
        raise GatewayError("not_found")
    escape = item["escapes"]["chat"]
    if escape is None or not escape["enabled"]:
        raise GatewayError("chat_unavailable")
    if escape["via"] in _HELD_CHATS:
        raise GatewayError("item_changed")
    now = ctx.clock.now()
    if item_id.startswith("stq:"):
        steward = item_id.split(":")[1]  # stq:<steward>:<q-id>, C0.5
        session = conductor_session(ctx, steward)
        if session is None:
            raise GatewayError("chat_unavailable")
        chat_id = f"chat:{session.id}"
        files = None
        if get_item(ctx.db, chat_id) is None and ctx.sources is not None:
            files = (await ctx.sources.stewards()).get(steward)
        made = new_chat(steward, session, files, now)
    elif item_id.startswith("chat:"):
        chat_id, made = item_id, None
    else:
        session_id = item["asker"]["session_id"]
        made = None if session_id is None else await session_chat(ctx, session_id, now)
        if made is None:
            raise GatewayError("chat_unavailable")
        chat_id = made["id"]
    return open_chat(ctx, chat_id, made, device_id=device_id, target=item_id, sig=sig, now=now)


async def _steward_files(ctx: Context, name: str) -> StewardFiles | None:
    """The files of the steward named `name`, read off the event loop by the engine's reader (`Context.sources`); None
    for a name that no steward's directory has, and with no sources."""
    return None if ctx.sources is None else (await ctx.sources.stewards()).get(name)


# More and Drop (C3.3, §6.4), and the hold that every steward call places.

async def _more(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict) -> dict:
    """The checks of More on `item_id`, in their order, and its acceptance: the write's id (`signed_write`), then
    `hold_ms` (`_hold_ms`); the steward's files, read off the event loop (`_evidence`); the kill switch, the breaker,
    (`conductor.steward_path_carried`: with no copy the gateway types the line itself, C8.17); the
    question (`_steward_question`), whatever its steward's state, since `more` answers nothing (C3.3); the steward's
    conductor session, `chat_unavailable` when the catalog names none; and last the device's rate, a typed operation.
    Accepted, the hold that types `<q-id> more` once it falls due (`place_typed`). C3.1's 202 body."""
    sig = signed_write(ctx, request, body.get("write_id"))
    hold_ms = _hold_ms(body)
    _, files = await _evidence(ctx, item_id)
    now = ctx.clock.now()
    steward_path_carried(ctx, now)  # the switches refuse; with no copy the gateway types the line itself (C8.17)
    _steward_question(ctx, item_id, files, now)
    steward_route(ctx, item_id.split(":")[1])  # stq:<steward>:<q-id>, C0.5
    ctx.switches.take_typed(device_id, False, now)
    return place_typed(ctx, sig, device_id, "more", item_id, hold_ms, now)


async def _drop(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict) -> dict:
    """The checks of Drop on `item_id`, in their order, and its acceptance: the body's shape, the write's id
    (`signed_write`) and `display_digest` text, else `malformed`, and `hold_ms`; the steward's files, read off the event
    loop; the kill switch and the breaker (`conductor.steward_path_carried`, as More's); then the
    question (`_steward_question`), `confirmed: true`, else `needs_confirmation`, a steward that has read S2 and S3,
    else `steward_not_ready` (C3.3), and the display digest, `malformed` when it is not of C5.1's form, as the answer
    call refuses one, with no strike, else `item_changed` for one other than the item's, which counts toward the breaker
    (§13.9); the steward's conductor session, `chat_unavailable` when the catalog names
    none; and last the device's rate. Accepted, the hold that types `<q-id> drop` once it falls due (`place_typed`).
    C3.1's 202 body."""
    sig = signed_write(ctx, request, body.get("write_id"))
    digest = body.get("display_digest")
    if not isinstance(digest, str):
        raise GatewayError("malformed")
    hold_ms = _hold_ms(body)
    _, files = await _evidence(ctx, item_id)
    now = ctx.clock.now()
    steward_path_carried(ctx, now)  # as More's
    item = _steward_question(ctx, item_id, files, now)
    if body.get("confirmed") is not True:
        raise GatewayError("needs_confirmation")
    if files is None or not ready(files.state):
        raise GatewayError("steward_not_ready")
    if not _DIGEST.fullmatch(digest):  # out of C5.1's form: no digest the device saw, so no strike (M5)
        raise GatewayError("malformed")
    if digest != item["display_digest"]:
        ctx.switches.note_digest_mismatch(now)
        raise GatewayError("item_changed")
    steward_route(ctx, item_id.split(":")[1])  # stq:<steward>:<q-id>, C0.5
    ctx.switches.take_typed(device_id, False, now)
    return place_typed(ctx, sig, device_id, "drop", item_id, hold_ms, now)


def _steward_question(ctx: Context, item_id: str, files: StewardFiles | None, now: float) -> dict:
    """The steward question that More or Drop takes, refused in this order: `not_found`; an item that is no steward
    question, which has no such escape, `not_answerable`; and one that another write holds or that is decided,
    `already_answered` with the winner (`_taken`, its steward's files read)."""
    item = get_item(ctx.db, item_id)
    if item is None:
        raise GatewayError("not_found")
    if not item_id.startswith("stq:"):
        raise not_answerable(item)
    if _taken(item, None, files, now):
        raise _already_answered(ctx.db, item, None, files, now)
    return item


def steward_route(ctx: Context, steward: str) -> Session:
    """The conductor session that a steward call to `steward` types into, where its answers go too
    (`executors.conductor.conductor_session`); `chat_unavailable` while the catalog names none, since the conductor
    route has nowhere to send it."""
    session = conductor_session(ctx, steward)
    if session is None:
        raise GatewayError("chat_unavailable")
    return session


def place_typed(ctx: Context, sig: dict, device_id: str, op: str, target: str, hold_ms: int, now: float, *,
                note: str | None = None, **recorded: object) -> dict:
    """A steward call accepted: in one transaction, its hold, op `op` on `target`, the steward question or the steward's
    chat, due `hold_ms` from now, with `note`, the decision of a D-n undo, and its record, with `sig`, the request's
    signature and the write's id with it (`signed_write`), the hold's id and `recorded`. What the hold types is made
    from its op and its target when it falls due (`executors.conductor.apply_typed`), so that nothing of the call waits
    in the process. C3.1's 202 body."""
    with txn(ctx.db):
        hold = ctx.holds.place(device_id, op, target, hold_ms, now, request_sig=sig, note=note)
        append_audit(ctx.db, audit_body(op, now, request_sig=sig, device_id=device_id, target=target,
                                        hold_id=hold["hold_id"], verdict="accepted", **recorded), now)
    ctx.bus.notify()
    return _hold_body(hold["hold_id"], hold["due_at"], op, target)


def _json(doc: dict) -> str:
    """A row's JSON, its text as written (C0.2), as `receipts.record_receipt` writes a receipt."""
    return json.dumps(doc, ensure_ascii=False)


HOLD_APPLIERS["answer"] = Applier(_apply_answer)
redelivery.SENDERS["answer"] = _again(_apply_answer)
HOLD_APPLIERS["read"] = Applier(_apply_read)
HOLD_APPLIERS["read-batch"] = Applier(_apply_read_batch, drop_when_resolved=False)
# An unread leaves its item marked read while held, and More and Drop change no item: none of their holds holds an item
# out of the stream, so that an undo or a drop of one leaves an item that an answer holds meanwhile to that answer.
HOLD_APPLIERS["unread"] = Applier(_apply_unread, holds_target=False)
HOLD_APPLIERS["more"] = Applier(apply_typed, holds_target=False)
HOLD_APPLIERS["drop"] = Applier(apply_typed, holds_target=False)
