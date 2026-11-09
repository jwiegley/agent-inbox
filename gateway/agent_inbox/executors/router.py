"""The router executor (design §4.7, §12.2 item 5, §12.4 A; contracts C8.2, C8.7, C11.2; P-F3): John's answer to a
card, carried to its session by R1, `discord_qna.answer` with `principal: "app"`, which the launcher's `router`
subcommand runs from the approved router copy (C8.7), under the session's lock, so that one session takes one answer at
a time.

Before each call the write must be allowed through the copy: a copy approved with its files intact
(`CopyGuard.check_files`), then the switches open on the `router` path (`Switches.check_writes`), which also holds the
path while a store has drifted from the copy or has not been read against it, as the files check cannot tell (the
coordinator's ruling on Tasks 18 and 20c). A write they refuse calls nothing: its receipt is `router_drift`, or
`not_sent` for the kill switch and the breaker, which C11.2 gives no receipt line of their own.

R1 answers with C8.2's object on its stdout, and `OUTCOMES` maps it to the receipt and the item's state. A `publishing`
refusal pressed no key, so the row is read every 5 s for up to 60 s and R1 is called once more only if it reads
`pending`: the one second call there ever is; a row that reads anything else is `not_sent` (C8.2). An `error`, an exit
other than 0, a stdout that is not C8.2's object, or a timeout may have pressed a key, so R1 is never called again for
it: the row settles it (`settle_from_row`), and a row that another answer's reply holds by then is refused as R1 itself
refuses it, `not_pending`, the item following the row (the carried ruling on Tasks 30 and 31: a reply by another
surface settles the answer `refused`, already answered). Every call is recorded in the audit as `router-call`, with the
question id, the status, the reason and `replayed`, never text.

The receipt's text is C11.2's line (`vocab.RECEIPTS`), and the answer's row of `answers` takes the receipt, as the
item's `answer.receipt` does while the item still holds this answer (`receipts`, which the holds and the engine's rule 1
share). The item's state moves only while the item is `sending`, as the answer's applier left it: an item that the
engine settled meanwhile, on the row's own evidence, keeps the state it was given. Where C8.2 says that the item
follows the row, another answer having claimed it, the executor leaves the state to the engine's rule 1, which reads
the row every 5 s."""
import asyncio
import functools
import re
from dataclasses import dataclass
from pathlib import Path

from agent_inbox import routercopy
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import parse_ts
from agent_inbox.context import Context
from agent_inbox.launch import call_launcher, data_dir
from agent_inbox.lifecycle import close
from agent_inbox.logrule import log_event
from agent_inbox.readers.routerstore import RouterRow, RouterUnavailable, read_row, winner_of
from agent_inbox.readers.run import RunResult
from agent_inbox.receipts import holds_answer, line_receipt, record_receipt, with_receipt
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import RECEIPTS, GatewayError

R1_TIMEOUT_S = 90.0  # C8.2: R1 is given as long as the bridge gives the router (bridge.py:2552-2558)
PUBLISHING_POLL_S = 5.0  # C8.2: while the scanner posts the card, its row is read this often
PUBLISHING_WAIT_S = 60.0  # and for at most this long before the answer is Not sent

# C8.2's table where it maps R1's reply, `(status, reason)`, to a receipt's state and the item's state. Its other rows
# are settled by the executor itself: `publishing` waits for the row, `not_pending` and `claimed` leave the item to
# follow the row, `submitting` (a replay in flight) waits for the row, and `error` is settled from the row.
OUTCOMES: dict[tuple[str, str | None], tuple[str, str]] = {
    ("recorded", None): ("recorded", "answered"),
    ("awaiting_confirmation", None): ("awaiting_confirmation", "awaiting_confirmation"),
    ("unconfirmed", None): ("unconfirmed", "uncertain"),
    ("refused", "changed"): ("refused", "refused"),
    ("refused", "session_changed"): ("refused", "refused"),
    ("refused", "label_mismatch"): ("refused", "refused"),
    ("refused", "invalid_choice"): ("refused", "refused"),
    ("refused", "custom_choice"): ("refused", "refused"),
    ("refused", "bad_request"): ("refused", "refused"),
    ("refused", "not_found"): ("refused", "refused"),
}
_BUGS = ("invalid_choice", "custom_choice", "bad_request", "not_found")  # C8.2: refusals that only a bug explains
_COUNTED = ("changed", "session_changed", "label_mismatch", "not_pending", "claimed")  # toward `target_paused` (§13.9)
_FOLLOWED = ("not_pending", "claimed")  # another answer, or none, holds the row: the item follows the row (C8.2)
_SETTLED = ("recorded", "awaiting_confirmation", "unconfirmed")  # an answer's row statuses that OUTCOMES maps
_OPEN = ("pending", "publishing")  # C8.1: the row statuses that hold a question open, nothing claimed
_APP = ("app", "ha")  # `winner_of`'s readings of an `app:` reply, C8.2's `message`
_STATUSES = ("recorded", "awaiting_confirmation", "unconfirmed", "refused", "submitting", "error")  # R1's (C8.2)
_CODE = re.compile(r"[a-z][a-z0-9_]{0,39}")  # a reason as R1 names one: a code, never text
_LABELS_DIFFER = RECEIPTS[("refused", "label_mismatch")]  # `marks.needs_pane` after R1's `label_mismatch` (C8.2)
_NO_SESSION = ""  # the lock that answers to cards whose session cannot be named share


@dataclass(frozen=True)
class _Outcome:
    receipt: str | None  # the receipt's state; None while the row has yet to settle it (the engine's rule 1)
    code: str | None  # the receipt's code (C11.2)
    state: str | None  # the item's state; None where the item follows the row (the engine's rule 1)


_NOT_SENT = _Outcome("refused", "not_sent", "refused")  # nothing was sent, and the question is still open
_LEFT = _Outcome("refused", "not_sent", None)  # nothing was sent, and the row went on without the answer: it follows
_TAKEN = _Outcome("refused", "not_pending", None)  # another answer's reply holds the row: R1's refusal (C8.2 step 6)
_ROW_SETTLES = _Outcome(None, None, None)  # in flight: neither the receipt nor the item moves until the row settles


@dataclass(frozen=True)
class _Reply:
    status: str  # R1's, or `error` for a call that gave none of C8.2's shape
    reason: str | None  # R1's, or the gateway's for such a call: `timeout`, `exit` or `malformed`
    replayed: bool
    called_at: float  # when the call began
    timed_out: bool  # the call ran R1's whole timeout


def r1_payload(item: dict, choice: str, device_id: str, path: str, answer_id: str, signature: dict) -> dict:
    """C8.2's stdin for John's `choice` on `item`: its router id, which is the current step's for a form (C1.2); the
    chosen option's label exactly as the item serves it, as `expected_label`; the reply that names the answer,
    `app:<device>:<path>:<answer_id>`; and the request's `signature`, which R1 writes to its task log. A choice that the
    item does not offer is a KeyError, and one whose label the item withholds a ValueError."""
    labels = {option["key"]: option["label"] for option in item["options"] or ()}
    label = labels[choice]
    if label is None:
        raise ValueError("the chosen option's label is withheld")
    return {"principal": "app", "question_id": item["native"]["router_id"], "text": choice, "expected_label": label,
            "message": f"app:{device_id}:{path}:{answer_id}", "signature": signature}


def settle_from_row(row: RouterRow, now: float, called_at: float | None) -> tuple[str, str] | None:
    """What a router row says of an answer whose call cannot tell (C8.2's last row), as a receipt's state and the item's
    state, or None while the row says nothing yet: a row whose `app:` reply has settled maps through OUTCOMES; one that
    is still `submitting` under an `app:` reply is uncertain once R1's 90 s have passed since `called_at`, at once when
    the call's start is not known (`called_at` None), and is never sent again (§4.7, P-F3); a row still `pending` was
    never claimed, so the answer was refused before any key. Whether the reply is the caller's own answer is the
    caller's to tell. The executor's settle, withdrawal's rule 1 for the app's answers and the settle at startup
    (Task 38) all read a row through here, so that the mapping has one copy."""
    if row.status == "pending":
        return "refused", "refused"
    named = winner_of(row.reply)
    if named is None or named["by"] not in _APP:
        return None
    if row.status in _SETTLED:
        return OUTCOMES[(row.status, None)]
    if row.status == "submitting" and (called_at is None or now - called_at >= R1_TIMEOUT_S):
        return "uncertain", "uncertain"
    return None


async def send_router_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """Carry `answer`, the app's answer to the card `item` as its applier hands it over (`answer_id`, `choice`,
    `device_id`, `path` and the request's `signature`), to R1, under the lock of the card's session, and return the
    receipt it ends with. The receipt goes on the answer's row of `answers` and on the item's answer while the item
    holds this one, and the item takes the state that OUTCOMES gives while it is still `sending`, with C8.2's mark for
    `label_mismatch` (`needs_pane`) and `session_changed` (`rereading`). A receipt refused for a reason that C8.2 counts
    toward pausing the session's answers (§13.9), R1's own or the row's after a call that told nothing, is told to the
    switches. When the row has yet to settle the answer, nothing is written, and the receipt returned is `sending`, as
    the answer's own still reads."""
    session_id = item["asker"]["session_id"]
    async with ctx.locks.lock(session_id or _NO_SESSION):
        outcome = await _carry(ctx, item, answer)
        now = ctx.clock.now()
        if outcome.receipt == "refused" and outcome.code in _COUNTED and session_id is not None:
            ctx.switches.note_refusal(session_id, now)
        if outcome.receipt is None:
            return line_receipt("sending", None, now, ctx.cfg.tz, key=answer["choice"])
        return _write(ctx, item["id"], answer, outcome, now)


async def _carry(ctx: Context, item: dict, answer: dict) -> _Outcome:
    """The answer to R1 and what came of it: one call, and one more only after a `publishing` refusal once the row
    reads `pending` (C8.2); none at all when the payload cannot be made or the write is not allowed through the copy."""
    try:
        payload = r1_payload(item, answer["choice"], answer["device_id"], answer["path"], answer["answer_id"],
                             answer["signature"])
    except (KeyError, ValueError):  # a choice the item does not offer: the answer call's checks should never pass it
        log_event("router.bug", target=item["id"], reason="payload")
        return _NOT_SENT
    qid, message = payload["question_id"], payload["message"]
    try:
        reply = await _call(ctx, item, answer, payload)
        if (reply.status, reply.reason) == ("refused", "publishing"):
            row = await _await_pending(ctx, qid)
            if row is None or row.status != "pending":  # C8.2: otherwise refused, Not sent, whoever holds the row
                return _NOT_SENT if row is None else _from_row(row, message, ctx.clock.now(), reply.called_at,
                                                               taken=_LEFT)
            reply = await _call(ctx, item, answer, payload)
    except GatewayError as refusal:  # not allowed through the copy: R1 not called, or not called again after publishing
        return _Outcome("refused", "router_drift" if refusal.code == "router_drift" else "not_sent", "refused")
    return await _outcome(ctx, item, reply, message)


async def _call(ctx: Context, item: dict, answer: dict, payload: dict) -> _Reply:
    """One call of R1 through the approved copy, with C8.2's 90 s timeout, once the write is allowed through it
    (`_writable_copy`, whose refusal is raised), and its `router-call` record."""
    copy_dir = _writable_copy(ctx, ctx.clock.now())
    called_at = ctx.clock.now()
    result = await call_launcher(ctx.cfg, copy_dir, "router", payload, R1_TIMEOUT_S, run=ctx.run)
    reply = _reply(result, called_at)
    now = ctx.clock.now()
    append_audit(ctx.db, audit_body("router-call", now, device_id=answer["device_id"], answer_id=answer["answer_id"],
                                    target=item["id"], question_id=payload["question_id"], status=reply.status,
                                    reason=reply.reason, replayed=reply.replayed), now)
    return reply


def _writable_copy(ctx: Context, now: float) -> Path:
    """The approved copy's directory, for a write through it; else `router_drift` is raised, while no copy is approved
    or its files do not match, or a check of them cannot be made, so that it fails closed. Then the switches, read
    after the files' check, since that check settles the paths: `check_writes` raises `writes_disabled`,
    `breaker_tripped`, or `router_drift` while the `router` path is paused."""
    try:
        info = routercopy.current(ctx.db, ctx.cfg)
        intact = info is not None and ctx.copy is not None and ctx.copy.check_files(now)
    except Exception as error:  # a store locked past its busy timeout, or a meta row that cannot be read
        log_event("router.copy_check_failed", error=type(error).__name__.lower())
        intact = False
    if not intact:
        raise GatewayError("router_drift", path="router")
    ctx.switches.check_writes(now, path="router")
    return info.dir


def _reply(result: RunResult, called_at: float) -> _Reply:
    """R1's reply as C8.2 prints it: `handled`, a status of its six and a reason that is null or a code, `replayed` a
    boolean or missing (false), and nothing else read, since a replay of an answer in flight has a null `response`.
    A call that gave none, `error` with the gateway's reason: `timeout`, `exit` for an exit other than 0 or a program
    that did not start, `malformed` for any other stdout."""
    data = result.data
    if result.timed_out:
        return _Reply("error", "timeout", False, called_at, True)
    if result.code != 0:
        return _Reply("error", "exit", False, called_at, False)
    if not (isinstance(data, dict) and data.get("handled") is True and data.get("status") in _STATUSES
            and (data.get("reason") is None or (isinstance(data["reason"], str) and _CODE.fullmatch(data["reason"])))
            and isinstance(data.get("replayed", False), bool)):
        return _Reply("error", "malformed", False, called_at, False)
    return _Reply(data["status"], data.get("reason"), data.get("replayed", False), called_at, False)


async def _outcome(ctx: Context, item: dict, reply: _Reply, message: str) -> _Outcome:
    """What R1's reply makes of the answer (C8.2). OUTCOMES maps the reply, but for the four refusals that mean a bug,
    whose receipt is `not_sent` while their reason goes only to the log, as `router.bug`; a refusal that C8.2 names
    no row for is one too. `not_pending` and `claimed` leave the item to follow the row; `publishing` refused again is
    `not_sent`; `submitting`, a replay of this answer in flight, waits for the row; and `error` is settled from the row,
    a timeout's without waiting out the 90 s that it has already run, a row that another answer's reply holds being
    refused `not_pending`, as R1 would have refused it."""
    status, reason = reply.status, reply.reason
    mapped = OUTCOMES.get((status, reason))
    if mapped is not None and reason not in _BUGS:
        receipt, state = mapped
        return _Outcome(receipt, reason, state)
    if status == "refused":
        if reason in _FOLLOWED:
            return _Outcome("refused", reason, None)
        if reason != "publishing":
            log_event("router.bug", target=item["id"], question=item["native"]["router_id"], reason=reason)
        return _NOT_SENT
    if status == "submitting":
        return _ROW_SETTLES
    row = await _read(ctx, item["native"]["router_id"])
    if row is None:  # the row cannot be read: whether a key was pressed is unknown, and it is never sent again
        return _Outcome("uncertain", None, "uncertain")
    return _from_row(row, message, ctx.clock.now(), None if reply.timed_out else reply.called_at, taken=_TAKEN)


def _from_row(row: RouterRow, message: str, now: float, called_at: float | None, *, taken: _Outcome) -> _Outcome:
    """What the router's row makes of the answer whose reply is `message`, after a call that told nothing of it, or
    after the `publishing` wait when the row reads anything but `pending`. A row that this answer holds settles as
    `settle_from_row` says, and while that says nothing yet, the row settles it later (the engine's rule 1). R1 claims a
    row with the answer's reply before it presses any key (C8.2 step 11), so a row that this answer does not hold was
    never typed into for it: still open (`pending` or `publishing`), it is `not_sent`, the item back in its run; held by
    another answer's reply, it is `taken`, the item following the row: `not_pending` after a call that told nothing (the
    carried ruling on Tasks 30 and 31), `not_sent` after the wait (C8.2); and gone on with no reply, it is `not_sent`,
    the item following the row."""
    if row.reply == message or row.status == "pending":
        settled = settle_from_row(row, now, called_at)
        if settled is None:
            return _ROW_SETTLES
        receipt, state = settled
        return _Outcome(receipt, "not_sent" if receipt == "refused" else None, state)
    if row.status in _OPEN:
        return _NOT_SENT
    return _LEFT if row.reply is None else taken


async def _await_pending(ctx: Context, qid: str) -> RouterRow | None:
    """The row of `qid` once it reads anything but `publishing`, read at once and then every PUBLISHING_POLL_S for at
    most PUBLISHING_WAIT_S on the event loop's clock (C8.2); the last row read when the wait is spent, None when that
    read failed."""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + PUBLISHING_WAIT_S
    while True:
        row = await _read(ctx, qid)
        if row is not None and row.status != "publishing":
            return row
        left = deadline - loop.time()
        if left <= 0:
            return row
        await asyncio.sleep(min(PUBLISHING_POLL_S, left))


async def _read(ctx: Context, qid: str) -> RouterRow | None:
    """The router's row `qid`, read off the event loop, since a read waits out a lock; None for a store that cannot be
    read, and for a row it does not hold."""
    reader = ctx.read_row or functools.partial(read_row, data_dir(ctx.cfg) / routercopy.STORES["router"])
    try:
        return await asyncio.to_thread(reader, qid)
    except RouterUnavailable as error:
        log_event("router.row_unread", question=qid, cause=error.cause)
        return None


def _write(ctx: Context, item_id: str, answer: dict, outcome: _Outcome, now: float) -> dict:
    """The receipt of `outcome` written, in one transaction, and returned: on the answer's row of `answers`; on the item
    while its answer is this one; and the item in the outcome's state while it is still `sending`."""
    receipt = line_receipt(outcome.receipt, outcome.code, now, ctx.cfg.tz)
    device_id, answer_id = answer["device_id"], answer["answer_id"]
    db = ctx.db
    with txn(db):
        stored = get_item(db, item_id)
        if stored is not None:
            out = stored
            if outcome.state is not None and stored["state"] == "sending":
                out = _moved(stored, outcome, answer, now, ctx.cfg.tz)
            out = with_receipt(out, device_id, answer_id, receipt)
            if out is not stored:
                put_item(db, out, now, ctx.tag_key)
        record_receipt(db, device_id, answer_id, receipt)
    return receipt


def _moved(item: dict, outcome: _Outcome, answer: dict, now: float, tz: str) -> dict:
    """`item` in the outcome's state, as a copy, with C1.5's reason of that state: `Answered {key} · {secs} s`, counted
    from the tap (`given_at`) while the item holds this answer, else from the item's `since`. A `label_mismatch` makes
    the item need the pane, its labels differing (C8.2); a `session_changed` marks it re-reading until the engine's
    next clean pass (UX-15)."""
    if outcome.state == "answered":
        held = holds_answer(item, answer["device_id"], answer["answer_id"]) and item["answer"].get("given_at")
        given = parse_ts(item["answer"]["given_at"] if held else item["since"])
        out = close(item, "answered", "answered", now, tz, key=answer["choice"], secs=max(0, round(now - given)))
    else:  # awaiting_confirmation, uncertain and refused are C1.5's codes as well as C1.4's states
        out = close(item, outcome.state, outcome.state, now, tz)
    if outcome.code == "label_mismatch":
        out["marks"]["needs_pane"] = _LABELS_DIFFER
    if outcome.code == "session_changed":
        out["marks"]["rereading"] = True
    return out
