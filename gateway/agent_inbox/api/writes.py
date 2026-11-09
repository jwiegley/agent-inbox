"""The app's held writes (design §6.6, §12.5, §12.7; contracts C2.3, C3.1, C3.3): the calls that place holds, and the
one that undoes a hold. Each held op's effect, and its `on_drop` hook, is its entry of `appliers.HOLD_APPLIERS`, which
the tasks of the calls fill (Tasks 31 to 35), so that the hold manager imports nothing of the web layer (the
coordinator's ruling on Task 29).

`POST /v1/items/{item_id}/answer` (C3.3) takes John's answer to a poll or a yes/no through §12.7's checks 3 to 8, the
first failure its refusal, in this order: the body's shape; the switches, the kill switch, the breaker, a card's router
copy, the session's pause after the router refused it and the host's reach; idempotency (CC-18); the item, held, being
sent or decided already, its kind, the pane it needs and a steward that has not read S2 and S3; the display digest; the
choice, and a steward's condition; the path; and last the device's rate, so that a refused request spends no token.
Only an accepted answer binds its id (C3.1): in one transaction, its row of `answers`, keyed by device and answer id,
with its binding tuple's hash and its receipt, which a replay returns; its hold, op `answer`; the item `held` with the
answer; and the `answer` record. Every refusal of the call is recorded under the same op, with its code
(`api.app._refusal_recorded`). What the checks read of the item's owner, a card's router row or a steward's files, is
read off the event loop once the body is read, and nothing awaits from the first check that reads the store to the
write, so that those checks and the write see one state of the store.

The answer's applier (`HOLD_APPLIERS["answer"]`) takes effect when the hold falls due: the item set `sending`, with
C11.2's `Sending {key}` receipt, before anything is awaited, and the answer handed to its owner's executor, R1 through
the router copy for a card (`executors.router.send_router_answer`), which writes the outcome; the hold manager wakes the
event streams once the executor is done. A steward question's executor is Task 35's: until it lands, an answer to one
is held and then sent nothing.

`DELETE /v1/holds/{hold_id}` (C3.3) undoes a hold for the device that placed it, while it is held. Its record keeps the
request's signature and names its verdict: `Holds.cancel` writes the accepted one in the cancel's transaction, and a
refusal is recorded under the same op, `hold-cancel`, with its code (`api.app._refusal_recorded`, the coordinator's
ruling on Task 12).
"""
import copy
import json
import re
import sqlite3

from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import DEVICE, _refusal_recorded, json_body, json_response, request_sig
from agent_inbox.appliers import HOLD_APPLIERS, Applier
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.clock import is_timestamp, ts
from agent_inbox.context import Context
# Two private helpers are taken from their own modules, so that each has one copy: the router executor's read of a row
# off the event loop (`_read`), and withdrawal's reading of a steward's files (`_steward_outcome`), which says whether
# a question is still open and who decided it.
from agent_inbox.executors.router import _read, row_winner, send_router_answer
from agent_inbox.holds import HOLD_MS_MOST
from agent_inbox.lifecycle import reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.stewards import StewardFiles, ready
from agent_inbox.receipts import holds_answer, line_receipt, new_receipt, record_receipt, with_receipt
from agent_inbox.sanitize import outbound
from agent_inbox.shape.steward import GATE_LINE
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import ANSWER_IN_PANE, RECEIPTS, GatewayError, line
from agent_inbox.withdrawal import OPEN_ROWS, _steward_outcome

ANSWER_PATHS = ("screen", "swipe", "keyboard")  # C3.3: where on the device the answer was given
CONDITION_MOST = 300  # C3.3: a steward's condition is one line of at most 300 characters
_ANSWERABLE = ("poll", "yesno")  # C3.3: the kinds that the answer call answers
_DIGEST = re.compile(r"[0-9a-f]{64}")  # C5.1's display digest
# C1.4's states in which an answer the item holds is under way, or has decided it: that answer is the winner.
_OWN_ANSWER = ("held", "sending", "answered", "awaiting_confirmation", "uncertain")
# C1.4's states of an item that another than its own answer decided, whom its source names: a card's router row, or a
# steward's DECISIONS.md.
_DECIDED_ELSEWHERE = ("not_applied", "resolved_elsewhere", "answered_on_discord", "defaulted", "policy")
# The line of a needs-pane mark, or an option's reason, where the labels differ (§4.9; C8.2's label_mismatch), and the
# refusal of a choice of an option that its own reason disables (C11.1), whatever mark the item has: so that a Pi or
# Codex option whose label the sanitizer changed, which marks no item, is refused as its labels differing (the ruling
# carried to Task 31). Any other reason refuses it as needing the pane.
_LABELS_DIFFER = RECEIPTS[("refused", "label_mismatch")]
_DISABLED = {_LABELS_DIFFER: "labels_differ", ANSWER_IN_PANE: "needs_pane", GATE_LINE: "steward_not_ready"}
# C11.2's `held` line without the title, for a Positron item, whose title no stored or pushed form carries (C1.6; the
# ruling self3140-5), and for an item whose asker has none to show.
_HELD_UNTITLED = RECEIPTS[("held", None)].replace(" · {title}", "")
_NOT_SENT = ("refused", "not_sent")  # C11.2's plain "Not sent"


def binding_sha256(*parts: object) -> str:
    """CC-18: the SHA-256, in lowercase hex, of the canonical JSON (C5.2) of a binding tuple, its parts an array in
    their order: for an answer, the item id, `choice`, `condition`, `display_digest` and `path`."""
    return sha256_hex(canonical_json(list(parts)))


def routes(ctx: Context) -> list[web.RouteDef]:
    async def answer(request: web.Request) -> web.Response:
        """C3.3: John's answer to the item, held for `hold_ms` (C3.1): 202 with C3.1's body and the answer's receipt, a
        replay's included, or the first refusal of §12.7's checks 3 to 8 (`_answer`). Each is recorded as `answer`,
        with the device, the answer id, the item and the path, each where the request names one in its form."""
        device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
        target = item_id if ids.ITEM_ID.fullmatch(item_id) else None  # any other text names no item, and is no record's
        named = {"device_id": device_id, "answer_id": None, "target": target, "path": None}
        with _refusal_recorded(ctx, request, "answer", **named):
            body = json_body(request)
        answer_id, path = body.get("answer_id"), body.get("path")  # each named only in its form, as `target` is
        named.update(answer_id=answer_id if isinstance(answer_id, str) and ids.UUID4.fullmatch(answer_id) else None,
                     path=path if path in ANSWER_PATHS else None)
        with _refusal_recorded(ctx, request, "answer", **named):
            accepted = await _answer(ctx, request, device_id, item_id, body)
        return json_response(accepted, 202)

    async def cancel(request: web.Request) -> web.Response:
        """C3.3: undo a hold of the signing device's while it is held: 200 with `{"hold_id", "state", "op",
        "target"}`, and the same again for a hold cancelled already. 404 `hold_not_found` for an unknown hold, another
        device's, and one the gateway dropped, which never took effect and leaves nothing to undo; 409 `hold_applied`
        once it has taken effect. The body says nothing, and is not read."""
        device_id, hold_id = request[DEVICE]["device_id"], request.match_info["hold_id"]
        named = hold_id if ids.UUID4.fullmatch(hold_id) else None  # any other text names no hold, and is no record's
        with _refusal_recorded(ctx, request, "hold-cancel", device_id=device_id, hold_id=named):
            body = ctx.holds.cancel(hold_id, device_id, ctx.clock.now(), request_sig=request_sig(request))
        return json_response(body)

    return [web.post("/v1/items/{item_id}/answer", answer), web.delete("/v1/holds/{hold_id}", cancel)]


async def _answer(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict) -> dict:
    """The checks of an answer to `item_id`, in their order, and then its acceptance (`_accept`) or its replay
    (`_replay`): C3.1's 202 body with the answer's receipt. The body is read first, and then the owner's evidence, off
    the event loop (`_evidence`); from the switches on nothing is awaited, so that no other request or tick comes
    between the checks that read the store and the write."""
    given = _given(body)
    row, files = await _evidence(ctx, item_id)
    now = ctx.clock.now()
    item = get_item(ctx.db, item_id)
    _check_switches(ctx, item_id, item, now)
    binding = binding_sha256(item_id, given["choice"], given["condition"], given["display_digest"], given["path"])
    bound = ctx.db.execute("SELECT * FROM answers WHERE device_id = ? AND answer_id = ?",
                           (device_id, given["answer_id"])).fetchone()
    if bound is not None:
        return _replay(ctx, request, bound, binding, given, now)
    condition = _check_item(ctx, item, given, row, files, now)
    ctx.switches.take_typed(device_id, item["risk"]["level"] == "risky", now)  # a protected answer counts only once
    return _accept(ctx, request, device_id, item, {**given, "condition": condition}, binding, now)


def _given(body: dict) -> dict:
    """The answer of C3.3's body: `answer_id` a lowercase UUID v4, `choice` and `display_digest` text, the digest of
    C5.1's form, `condition` text or null, `given_at` a C0.3 timestamp, `outbox` a boolean and `path` one of `screen`,
    `swipe` and `keyboard`, else `malformed`; then `hold_ms` an integer from 0 to 10,000, else `invalid_hold`. A key
    the body lacks reads as null (CC-3)."""
    answer_id, choice, condition = body.get("answer_id"), body.get("choice"), body.get("condition")
    digest, given_at = body.get("display_digest"), body.get("given_at")
    outbox, path = body.get("outbox"), body.get("path")
    if not (isinstance(answer_id, str) and ids.UUID4.fullmatch(answer_id) and isinstance(choice, str)
            and (condition is None or isinstance(condition, str)) and isinstance(digest, str)
            and _DIGEST.fullmatch(digest) and is_timestamp(given_at) and isinstance(outbox, bool)
            and path in ANSWER_PATHS):
        raise GatewayError("malformed")
    hold_ms = body.get("hold_ms")
    if isinstance(hold_ms, bool) or not isinstance(hold_ms, int) or not 0 <= hold_ms <= HOLD_MS_MOST:
        raise GatewayError("invalid_hold")
    return {"answer_id": answer_id, "choice": choice, "condition": condition, "display_digest": digest,
            "given_at": given_at, "hold_ms": hold_ms, "outbox": outbox, "path": path}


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
        return await _read(ctx, item["native"]["router_id"]), None
    return None, None


def _check_switches(ctx: Context, item_id: str, item: dict | None, now: float) -> None:
    """§12.7 check 3's switches, in their order: `writes_disabled` and `breaker_tripped` (`Switches.check_writes`);
    for a card, `router_drift` while no approved copy's files match their hashes, which the check itself settles into
    the paused paths, or while the router path is paused; and for an item the store holds, `target_paused` while answers
    to its session are paused after the router refused them (§13.9), and `host_unreachable` while the catalog's last
    listing of its host failed (C10.1's `reachable` false), a host it has not tried being no host known to be down."""
    ctx.switches.check_writes(now)
    if item_id.startswith("qna:"):
        if ctx.copy is None or not ctx.copy.check_files(now):
            raise GatewayError("router_drift", path="router")
        ctx.switches.check_writes(now, path="router")
    if item is None:
        return
    session_id, host = item["asker"]["session_id"], item["asker"]["host"]
    if session_id is not None and ctx.switches.target_paused(session_id, now):
        raise GatewayError("target_paused", title=item["asker"]["title"] or session_id, positron=item["positron"])
    reach = None if ctx.catalog is None else ctx.catalog.hosts().get(host)
    if reach is not None and not reach.reachable:
        raise GatewayError("host_unreachable", host=host)


def _replay(ctx: Context, request: web.Request, bound: sqlite3.Row, binding: str, given: dict, now: float) -> dict:
    """The answer the device bound already under this id (C3.1, CC-18): with the same binding tuple, it replays, C3.1's
    body with `replayed` and the answer's current receipt, as its row of `answers` holds it, recorded as accepted with
    `replayed`; with another tuple, or bound to another op, it is `idempotency_mismatch`."""
    if bound["op"] != "answer" or bound["binding_sha256"] != binding:
        raise GatewayError("idempotency_mismatch")
    hold = ctx.db.execute("SELECT due_at FROM holds WHERE hold_id = ?", (bound["hold_id"],)).fetchone()
    append_audit(ctx.db, audit_body("answer", now, request_sig=request_sig(request), device_id=bound["device_id"],
                                    answer_id=bound["answer_id"], target=bound["target"], path=given["path"],
                                    verdict="accepted", replayed=True), now)
    return _accepted(bound["hold_id"], None if hold is None else ts(hold["due_at"]), bound["target"],
                     bound["answer_id"], json.loads(bound["receipt"]), replayed=True)


def _check_item(ctx: Context, item: dict | None, given: dict, row: RouterRow | None, files: StewardFiles | None,
                now: float) -> str | None:
    """§12.7 checks 5 to 8 of `given` on `item`, and the condition as it will be typed, sanitized (§7.4), or None.

    The item (5): `not_found`; held, being sent or decided, a card marked read whose router row has left `pending` and
    a steward question marked read whose steward's files close it included (`_taken`), `already_answered` with the
    winner (`_already_answered`); a kind but poll and yes/no, `not_answerable`; a needs-pane mark, `labels_differ`
    when it is the labels' line, else `needs_pane`; a steward question whose steward has not read S2 and S3, or whose
    files were not read, `steward_not_ready`. The binding (6): a display digest other than the item's, `item_changed`,
    which counts toward the breaker (§13.9). The choice (7): one of the item's options, else `invalid_choice`, and an
    enabled one, else refused by the reason that disables it (`_DISABLED`); a condition only on a steward question,
    else `condition_not_allowed`, through the sanitizer of outbound text with its limit of 300 (`empty_text`,
    `text_too_long`), and on one line, else `malformed` (C3.3, C0.6: C11.1 has no line for more). The path (8): a risky
    or protected item refuses `swipe` (`risky_path`) and an answer from the outbox (`risky_outbox`)."""
    if item is None:
        raise GatewayError("not_found")
    if row is not None and row.id != item["native"]["router_id"]:
        row = None  # read for another step, of a form that has moved on since
    if _taken(item, row, files, now):
        raise _already_answered(item, row, files, now)
    if item["kind"] not in _ANSWERABLE:
        raise GatewayError("not_answerable")
    mark = item["marks"]["needs_pane"]
    if mark is not None:
        raise GatewayError("labels_differ" if mark == _LABELS_DIFFER else "needs_pane")
    steward = item["id"].startswith("stq:")
    if steward and (files is None or not ready(files.state)):
        raise GatewayError("steward_not_ready")
    if given["display_digest"] != item["display_digest"]:
        ctx.switches.note_digest_mismatch(now)
        raise GatewayError("item_changed")
    chosen = next((option for option in item["options"] or () if option["key"] == given["choice"]), None)
    if chosen is None:
        raise GatewayError("invalid_choice")
    if not chosen["enabled"]:
        raise GatewayError(_DISABLED.get(chosen["disabled_reason"], "choice_needs_pane"))
    condition = given["condition"]
    if condition is not None:
        if not steward:
            raise GatewayError("condition_not_allowed")
        condition = outbound(condition, limit=CONDITION_MOST)
        if "\n" in condition:
            raise GatewayError("malformed")
    if item["risk"]["level"] != "routine":
        if given["path"] == "swipe":
            raise GatewayError("risky_path")
        if given["outbox"]:
            raise GatewayError("risky_outbox")
    return condition


def _taken(item: dict, row: RouterRow | None, files: StewardFiles | None, now: float) -> bool:
    """Whether an answer other than this one has the item (§4.9: one answer wins): one that the item holds under way or
    that decided it, another that decided it, or, for an item marked read, which stays answerable from the history
    while its question is open (§4.7), one that its source says closed it: a card's router row no longer `pending` or
    `publishing` (the ruling carried to Task 31), or a steward's files that close the question (`_steward_outcome`). A
    source that was not read says nothing, and the owner's own check decides after the hold (§12.7 check 9)."""
    state = item["state"]
    if state in _OWN_ANSWER or state in _DECIDED_ELSEWHERE:
        return True
    if state != "marked_read":
        return False
    if row is not None:
        return row.status not in OPEN_ROWS
    return files is not None and _steward_outcome(item, files, now) is not None


def _already_answered(item: dict, row: RouterRow | None, files: StewardFiles | None, now: float) -> GatewayError:
    """C3.1's 409: `already_answered` with the winner beside it (`_winner`), and as args its choice, the item's default
    and its Positron flag, from which C11.1's line is composed (`vocab.already_answered_line`; C11.0)."""
    winner = _winner(item, row, files, now)
    default = None if item["default"] is None else item["default"]["text"]
    return GatewayError("already_answered", {"winner": winner}, key=winner["choice"], default=default,
                        positron=item["positron"])


def _winner(item: dict, row: RouterRow | None, files: StewardFiles | None, now: float) -> dict:
    """C3.1's winner of a taken item, its five keys present and `at` never null (the ruling F3): the answer the item
    holds while it is held or being sent, or once it has decided the item, at its tap; else whom the item's source
    names, its router row by its reply and the option the router keyed, at the time of the item's reason, or the
    DECISIONS.md line that names its q-id, by its label and its letter, at its stamp, as the engine names it (F-7), so
    that a default's line prints the default's own time; and an unknown winner, with no choice, where neither is read
    or names one, at the time of the item's reason."""
    answer = item["answer"]
    if item["state"] in _OWN_ANSWER and answer is not None:
        named, at = answer, answer["given_at"]
    else:
        named, at = None, ts(now) if item["reason"] is None else item["reason"]["at"]
        if row is not None:
            named = row_winner(row.reply, row.choice, now)
        elif files is not None and (outcome := _steward_outcome(item, files, now)) is not None and outcome[2]:
            named = outcome[2]
            at = named["at"]
    named = named or {"by": "unknown"}
    return {"by": named["by"], "device_id": named.get("device_id"), "via": named.get("via"),
            "choice": named.get("choice"), "at": at}


def _accept(ctx: Context, request: web.Request, device_id: str, item: dict, given: dict, binding: str,
            now: float) -> dict:
    """The answer accepted, in one transaction (§12.9): its hold, op `answer`, due `hold_ms` from now; the item `held`
    with the answer, whose receipt is `held`; the answer's row of `answers`, bound to its tuple, with its receipt, the
    request's signature, which R1 writes to its task log (C8.2), and what its applier sends; and the `answer` record,
    with the request's signature. C3.1's 202 body."""
    sig, db = request_sig(request), ctx.db
    with txn(db):
        hold = ctx.holds.place(device_id, "answer", item["id"], given["hold_ms"], now, answer_id=given["answer_id"],
                               request_sig=sig)
        receipt = _held_receipt(item, given["choice"], now, ctx.cfg.tz)
        put_item(db, _held(item, device_id, given, hold, receipt), now, ctx.tag_key)
        payload = {name: given[name] for name in ("choice", "condition", "display_digest", "given_at", "hold_ms",
                                                  "outbox", "path")}
        db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
                   "payload, signature, created_at) VALUES (?, ?, 'answer', ?, ?, ?, ?, ?, ?, ?, ?)",
                   (device_id, given["answer_id"], item["id"], binding, hold["hold_id"], receipt["state"],
                    _json(receipt), _json(payload), _json(sig), now))
        append_audit(db, audit_body("answer", now, request_sig=sig, device_id=device_id, answer_id=given["answer_id"],
                                    target=item["id"], path=given["path"], verdict="accepted"), now)
    ctx.bus.notify()
    return _accepted(hold["hold_id"], hold["due_at"], item["id"], given["answer_id"], receipt, replayed=False)


def _accepted(hold_id: str, due_at: str | None, target: str, answer_id: str, receipt: dict, *,
              replayed: bool) -> dict:
    """C3.1's 202 body of an answer, every key in its order, with the answer's receipt (C3.3)."""
    return {"hold_id": hold_id, "due_at": due_at, "op": "answer", "target": target, "answer_id": answer_id,
            "message_id": None, "replayed": replayed, "receipt": receipt}


def _held_receipt(item: dict, key: str, now: float, tz: str) -> dict:
    """C11.2's `held` receipt, `Answered {key} · {title} · Undo`; for a Positron item, and for one whose asker shows no
    title, `Answered {key} · Undo` (C1.6), so that the receipt that the 202, the answer's row and the item carry, and
    every event that pushes the item, names no Positron title. The app's strip keeps the title in memory alone."""
    title = item["asker"]["title"]
    if item["positron"] or title is None:
        return new_receipt("held", None, line(_HELD_UNTITLED, tz, key=key), now)
    return line_receipt("held", None, now, tz, key=key, title=title)


def _held(item: dict, device_id: str, given: dict, hold: dict, receipt: dict) -> dict:
    """`item` held with the device's answer (C1.2, C1.4), as a copy: out of the stream while the undo strip shows, with
    no reason, since it has not left, and its `answer` the one given, with its hold and its receipt."""
    out = copy.deepcopy(item)
    out.update(state="held", reason=None, answer={
        "answer_id": given["answer_id"], "by": "app", "device_id": device_id, "via": None, "path": given["path"],
        "choice": given["choice"], "condition": given["condition"], "text": None, "given_at": given["given_at"],
        "hold_id": hold["hold_id"], "due_at": hold["due_at"], "receipt": receipt, "decision": None})
    out["stream"] = stream_of(out)
    return out


# The executor that carries an answer to its owner, by the kind of the item's id. Task 35 adds the steward's.
_EXECUTORS = {"qna": send_router_answer}


async def _apply_answer(ctx: Context, hold: dict) -> None:
    """`HOLD_APPLIERS["answer"]`: the held answer carried to the item's owner once its hold falls due (§12.4 A step
    5). Before anything is awaited, in one transaction, the item that still holds the answer in its hold is set
    `sending`, with C11.2's `Sending {key}` receipt on the item and on the answer's row, `Sending {key}, given {time}
    offline` for an answer from the outbox, and the event streams are woken; then its executor is awaited with the
    answer and the request's signature, and writes the outcome; a `sending` receipt that it returns says only that the
    router's row has yet to settle the answer. An answer whose item no longer holds it in its hold, as when the engine
    closed the item before a hold of 0 took effect, or whose item no executor carries, is sent nothing: its receipt is
    `Not sent`, and an item it still holds in its hold is back in its run (`_not_sent`)."""
    db, now = ctx.db, ctx.clock.now()
    device_id, answer_id = hold["device_id"], hold["answer_id"]
    send = _EXECUTORS.get(hold["target"].partition(":")[0])
    with txn(db):
        stored = db.execute("SELECT payload, signature FROM answers WHERE device_id = ? AND answer_id = ?",
                            (device_id, answer_id)).fetchone()
        given = json.loads(stored["payload"])
        item = get_item(db, hold["target"])
        held = item is not None and item["state"] == "held" and holds_answer(item, device_id, answer_id)
        if send is None or not held:
            log_event("answer.not_sent", target=hold["target"], answer=answer_id,
                      cause="not_held" if not held else "no_executor")
            _not_sent(ctx, item, device_id, answer_id, now)
            return
        receipt = _sending_receipt(given, now, ctx.cfg.tz)
        item = put_item(db, _sending(item, receipt), now, ctx.tag_key)
        record_receipt(db, device_id, answer_id, receipt)
    ctx.bus.notify()
    await send(ctx, item, {"answer_id": answer_id, "device_id": device_id, "choice": given["choice"],
                           "condition": given["condition"], "path": given["path"], "given_at": given["given_at"],
                           "outbox": given["outbox"], "signature": json.loads(stored["signature"])})


def _sending_receipt(given: dict, now: float, tz: str) -> dict:
    """C11.2's `sending` receipt: `Sending {key}`, or from the outbox `Sending {key}, given {time} offline`, the time
    of the tap in hera's zone; its code stays null either way (vocab.RECEIPTS)."""
    template = RECEIPTS[("sending", "outbox" if given["outbox"] else None)]
    return new_receipt("sending", None, line(template, tz, key=given["choice"], time=given["given_at"]), now)


def _sending(item: dict, receipt: dict) -> dict:
    """`item` as its answer goes to its owner (C1.4), as a copy: `sending`, out of the stream, its answer no longer
    held, with `receipt`."""
    out = copy.deepcopy(item)
    out["state"] = "sending"
    out["answer"].update(hold_id=None, due_at=None, receipt=receipt)
    out["stream"] = stream_of(out)
    return out


def _not_sent(ctx: Context, item: dict | None, device_id: str, answer_id: str, now: float) -> None:
    """In the caller's transaction: the answer's receipt `Not sent` (C11.2), on its row of `answers` and on the item
    while the item holds it, and an item that still holds it in its hold back in its run (C1.4), since nothing was
    sent; an item that left its hold keeps the state that left it there."""
    receipt = line_receipt(*_NOT_SENT, now, ctx.cfg.tz)
    if item is not None:
        out = reopen(item) if item["state"] == "held" and holds_answer(item, device_id, answer_id) else item
        out = with_receipt(out, device_id, answer_id, receipt)
        if out is not item:
            put_item(ctx.db, out, now, ctx.tag_key)
    record_receipt(ctx.db, device_id, answer_id, receipt)


def _json(doc: dict) -> str:
    """A row's JSON, its text as written (C0.2), as `receipts.record_receipt` writes a receipt."""
    return json.dumps(doc, ensure_ascii=False)


HOLD_APPLIERS["answer"] = Applier(_apply_answer)
