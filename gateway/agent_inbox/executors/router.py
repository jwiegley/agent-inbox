"""The router executor (design §4.7, §12.2 item 5, §12.4 A; contracts C8.2, C8.7, C8.8, C11.2; P-F3): John's answer
to a card, carried to its session by R1, `discord_qna.answer` with `principal: "app"`, and his Reply and held Chat by
R6's and R8's three ops on the same path, `text` (a Reply typed into a menu's "Type something." row), `chat` (a menu's
"Chat about this" row chosen) and `no-then-chat` (a permission dialog's No, John's text typed there or sent after by
the direct route), which the launcher's `router` subcommand runs from the approved router copy (C8.7), under the
session's lock, so that one session takes one write at a time. An op goes only to a copy whose `APP_OPS` holds it
(C8.9), its payload made from the router row read at that moment, never from the item, and never with a label that
would grant a standing permission (`escapes.is_always_allow`); a reply whose `op` is not the one sent told nothing,
and is settled from the row.

Before each call the write must be allowed through the copy (`writable_copy`, the one check of the three routes, which
the answer call makes too): the kill switch and the breaker, a copy approved with its files intact
(`CopyGuard.check_files`), then the switches open on the `router` path (`Switches.check_writes`), which also holds the
path while a store has drifted from the copy or has not been read against it, as the files check cannot tell (the
coordinator's ruling on Tasks 18 and 20c). A write they refuse calls nothing: its receipt is `router_drift`, or
`not_sent` for the kill switch and the breaker, which C11.2 gives no receipt line of their own.

R1 answers with C8.2's object on its stdout, and `OUTCOMES` maps it to the receipt and the item's state. A `publishing`
refusal pressed no key, so the row is read every 5 s for up to 60 s and R1 is called once more only if it reads
`pending`: the one second call there ever is; a row that reads anything else is `not_sent` (C8.2). An `error`, an exit
other than 0, a stdout that is not C8.2's object, or a timeout may have pressed a key, so R1 is never called again for
it: the row settles it (`settle_from_row`, the launcher that ran R1 having exited or been killed and reaped), and a row
that another answer's reply holds by then is refused as R1 itself refuses it, `not_pending`, the item following the row
(the carried ruling on Tasks 30 and 31: a reply by another surface settles the answer `refused`, already answered), and
one gone on with no reply `changed`, as R1 refuses a question that changed (the coordinator's ruling on Task 30). Every
call is recorded in the audit as `router-call` twice, never with text (§12.9): before it begins, under the session's
lock, with the status `calling`, in a transaction of its own, and a call whose `calling` record cannot be written is
not made, the answer refused `not_sent` with nothing typed; and once it returns, with the question id, R1's status and
reason, and `replayed` (the coordinator's ruling on Task 40c). Only R1's own refusals count toward pausing the
session's answers (§13.9), never the gateway's reading of a row. A write that met a command dialog's own timer is
`expired` (C8.1): no Enter went, so it is Not sent and its item closes with its question, `resolved_elsewhere`,
`question_gone`, whether R1's stdout says so, or the row after a call that told nothing, or R1's `not_pending` to a
replay; a row that expired under another reply credits no one, and none of it is counted.

A card that a stop left `sending` is settled at the gateway's startup from its row, never by a new call
(`settle_cut_off`, §4.7, UX-16), by the newest call that the audit records for its answer (`audit.last_call`). A call
in flight at the stop, its `calling` record with no outcome after it, is settled as a call that told nothing whose
launcher may outlive the gateway, as the discussion executor's settle at startup reads one (the coordinator's rulings
on Task 30 and on Task 38, in 40c): outside launchd, at a terminal, a child may outlive the gateway, and only under
launchd does the process group die with the job, since the plist leaves `AbandonProcessGroup` false. So a row still
open leaves that answer uncertain, and the call's outcome record, `router-call` with the status `error` and the reason
`cut_off`, as `_reply` names a call that gave no reply, is written with what the row settles. An answer with no call in
flight, its newest `calling` record followed by its outcome, or none at all, as a stop in the session's lock wait or
in the 60 s wait after a `publishing` refusal leaves it, had no launcher at work: it is settled as the executor
settles it once its own launcher is gone, Not sent exactly while its row is still open, and no record is made for it.

The receipt's text is C11.2's line (`vocab.RECEIPTS`), save a `claimed` or `not_pending` one's, which is C11.1's line
for the winner (`vocab.already_answered_line`) as the row names it, with the option it keyed, or as R1 named it when the
row cannot be read, and C11.2's own line when neither names one (the coordinator's ruling on Task 30). The answer's row
of `answers` takes the receipt, as the item's `answer.receipt` does while the item still holds this answer (`receipts`,
which the holds and the engine's rule 1 share), and each only forward in C8.2's order (`_behind`): what rule 1 settled
from the row while R1 was still at work, `recorded`, `unconfirmed` or `uncertain`, is never turned back to
`awaiting_confirmation` by R1's later reply; and a close of rule 1's that settled the answer unsent keeps its own
receipt on the item, by which the close is said, unless R1 recorded the answer (`_write`). The item's state moves only
while the item is `sending`, as the answer's applier left it: an item that the engine settled meanwhile, on the row's
own evidence, keeps the state it was given. Where C8.2 says that the item follows the row, another answer having
claimed it, the executor leaves the state to the engine's rule 1, which reads the row every 5 s."""
import asyncio
import functools
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path

from agent_inbox import copycaps, redelivery, routercopy
from agent_inbox.audit import CALLING, Call, append_audit, audit_body, last_call
from agent_inbox.clock import parse_ts, ts
from agent_inbox.context import Context
from agent_inbox.launch import call_launcher, data_dir
from agent_inbox.lifecycle import close, reopen
from agent_inbox.logrule import log_event
from agent_inbox.notify import policy
from agent_inbox.pairing import roster
from agent_inbox.readers.routerstore import RouterRow, RouterUnavailable, read_row, winner_of
from agent_inbox.readers.run import RunResult
from agent_inbox.receipts import (HA_DEVICE, as_write, holds_answer, kept_receipt, line_receipt, new_receipt,
                                  record_receipt, with_receipt)
from agent_inbox.shape import escapes
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import ANSWER_IN_PANE, RECEIPTS, SENDING_LINE, VIA_WORDS, GatewayError, already_answered_line

R1_TIMEOUT_S = 90.0  # C8.2: R1 is given as long as the bridge gives the router (bridge.py:2552-2558)
PUBLISHING_POLL_S = 5.0  # C8.2: while the scanner posts the card, its row is read this often
PUBLISHING_WAIT_S = 60.0  # and for at most this long before the answer is Not sent

# C8.2's table where it maps R1's reply, `(status, reason)`, to a receipt's state and the item's state, and C8.8's rows
# of R6's and R8's reasons, whose item goes back `open` in its run for a draft that did not verify, its row `pending`
# again, as it does for AR1's `box_open`, refused before any claim under pi-ask-user's box or Pi's input form, its row
# `pending` still, and for the two refusals that the director's corrected line makes before any claim likewise:
# `box_card`, the question being a pi-ask-user box's own card whose box is not drawn in the pane, which the app never
# answers, and `pane_in_mode`, the pane being in a tmux mode at the answer's read. Its other rows are settled by the
# executor itself: `publishing` waits for the row, `not_pending` and
# `claimed` leave the item to follow the row, the four refusals that only a bug explains are `not_sent` (`router.bug`),
# `submitting` (a replay in flight) waits for the row, and `error` is settled from the row.
OUTCOMES: dict[tuple[str, str | None], tuple[str, str]] = {
    ("recorded", None): ("recorded", "answered"),
    ("awaiting_confirmation", None): ("awaiting_confirmation", "awaiting_confirmation"),
    ("unconfirmed", None): ("unconfirmed", "uncertain"),
    ("refused", "changed"): ("refused", "refused"),
    ("refused", "session_changed"): ("refused", "refused"),
    ("refused", "label_mismatch"): ("refused", "refused"),
    ("refused", "box_open"): ("refused", "open"),
    ("refused", "box_card"): ("refused", "open"),
    ("refused", "pane_in_mode"): ("refused", "open"),
    ("refused", "no_text_path"): ("refused", "refused"),
    ("refused", "draft_mismatch"): ("refused", "open"),
    ("unconfirmed", "draft_mismatch"): ("unconfirmed", "uncertain"),
    ("refused", "always_allow"): ("refused", "refused"),
}
# C8.8's receipt codes where they are not R1's reason: a form that no longer offers the row is C11.2's `changed`, a
# draft that may still stand is a plain `unconfirmed`, and an always-allow label is `not_sent`. And C8.2's two: a
# box's own card reads by `box_open`'s line, which says what to do, answer the box in the session, and a pane in a
# mode is the plain `not_sent`, the item open to be answered again once the pane is out of the mode. Neither has a
# code or a line of its own.
_RECEIPT_CODES: dict[tuple[str, str | None], str | None] = {
    ("refused", "box_card"): "box_open",
    ("refused", "pane_in_mode"): "not_sent",
    ("refused", "no_text_path"): "changed",
    ("unconfirmed", "draft_mismatch"): None,
    ("refused", "always_allow"): "not_sent",
}
_BUGS = ("no_text_path", "always_allow")  # C8.8's refusals that the gateway's own checks should have made: `router.bug`
_REREAD = ("session_changed", "no_text_path")  # the reasons that mark the item re-reading until a clean pass (UX-15)
_COUNTED = ("changed", "session_changed", "label_mismatch", "not_pending", "claimed")  # R1's, toward `target_paused`
_FOLLOWED = ("not_pending", "claimed")  # another answer, or none, holds the row: the item follows the row (C8.2)
_SETTLED = ("recorded", "awaiting_confirmation", "unconfirmed")  # an answer's row statuses that OUTCOMES maps
_OPEN = ("pending", "publishing")  # C8.1: the row statuses that hold a question open, nothing claimed
_APP = ("app", "ha")  # `winner_of`'s readings of an `app:` reply, C8.2's `message`
# R1's statuses (C8.2), `expired` among them: a command dialog whose own timer could have denied it before the next
# key, so that no Enter was sent (C8.1).
_STATUSES = ("recorded", "awaiting_confirmation", "unconfirmed", "refused", "submitting", "error", "expired")
EXPIRED = "expired"  # C8.1's status of a row that its dialog's timer ended: final, nothing entered, credited to nobody
_CODE = re.compile(r"[a-z][a-z0-9_]{0,39}")  # a reason as R1 names one: a code, never text
# The gateway's reason for a call that the copy answered `{"handled": false}`, which R1 never does for the app's
# payload and a copy without R1 does, finding no row by the Discord reference that the payload lacks, so that nothing
# was pressed: in the call's `router-call` record and in the log as `router.copy_lacks_r1`.
_LACKS_R1 = "copy_lacks_r1"
# The gateway's reason for a reply whose `op` is not the one sent, as from a copy that ignores `op` (C8.8): a call that
# told nothing, settled from the row, in its `router-call` record and logged as `router.bug`.
_OP_MISMATCH = "op_mismatch"
# R6's and R8's ops (C8.8): the capability that a copy must carry for each (C8.9), the snapshot's mark of the row each
# chooses (C8.1), and the path of its `message`.
_OP_CAPABILITY = {"text": "r6", "chat": "r6", "no-then-chat": "no_then_chat"}
_OP_MARK = {"text": ("escapes", "text"), "chat": ("escapes", "chat"), "no-then-chat": ("one_time", "no")}
_OP_PATH = {"text": "text", "chat": "chat", "no-then-chat": "chat"}
# The words with which the router's row says that a No, then chat's text went in with the Enter, from its unsettled
# line on (the director's F7; `discord_qna.TYPED_TEXT`).
TYPED_TEXT = "with typed text"
_LABELS_DIFFER = RECEIPTS[("refused", "label_mismatch")]  # `marks.needs_pane` after R1's `label_mismatch` (C8.2)
_NO_SESSION = ""  # the lock that answers to cards whose session cannot be named share
# C8.2's order of the receipts of an answer on its way, each the rank of its step: a receipt goes only forward in it
# (`_behind`; M20 of the whole-branch review), its last step's three alike.
_ORDER = {"held": 0, "sending": 0, "awaiting_confirmation": 1, "recorded": 2, "unconfirmed": 2, "uncertain": 2}
# The calls of R1 that this process has in flight, by the answer's device and id, each with when it began on the
# context's monotonic clock, from `call_launcher` to its return, however it ends: rule 1 counts the 90 s of a row still
# `submitting` under the answer's reply from it (`call_age`; M44 of the whole-branch review). None outlives the
# process, as the conductor route's sends in flight do not.
_CALLS: dict[tuple[str, str], float] = {}


@dataclass(frozen=True)
class _Outcome:
    receipt: str | None  # the receipt's state; None while the row has yet to settle it (the engine's rule 1)
    code: str | None  # the receipt's code (C11.2)
    state: str | None  # the item's state; None where the item follows the row (the engine's rule 1)
    reason: str | None = None  # the item's C1.5 code where it is not the state's own: `question_gone` for `expired`
    text: str | None = None  # the receipt's text where it is not C11.2's line for its state and code: a winner's line
    counted: bool = False  # R1's own refusal, which counts toward pausing the session's answers (§13.9)
    rereading: bool = False  # the item marked re-reading (UX-15): `session_changed`, `no_text_path`
    status: str | None = None  # R1's status when its own reply settled the outcome; None for anything else
    body_typed: bool | None = None  # a No, then chat's text typed by R8, as its reply or its row says; None unknown
    cause: str | None = None  # why nothing was sent, where the receipt's code does not say: R1's own reason (C8.21)


@dataclass(frozen=True)
class OpResult:
    """What came of a write carried to the router (`send_router_op`): the receipt it ends with; R1's status when R1's
    own reply settled it, None when the row settled it or no call told anything; and, for a No, then chat, whether R8
    typed John's text into the dialog, None when that cannot be told."""
    receipt: dict
    status: str | None
    body_typed: bool | None


_NOT_SENT = _Outcome("refused", "not_sent", "refused")  # nothing was sent, and the question is still open
# A copy approved before R1 landed handled nothing (`_LACKS_R1`): Not sent, with C11.1's `needs_pane` line, as an item's
# own fields carry it, so that John answers in the pane until a copy with R1 is approved (the residual round's ruling on
# F1's runtime diagnostics).
_COPY_LACKS_R1 = _Outcome("refused", "not_sent", "refused", text=ANSWER_IN_PANE, cause="copy_lacks_r1")
_LEFT = _Outcome("refused", "not_sent", None)  # nothing was sent, and the row went on without the answer: it follows
_CHANGED = _Outcome("refused", "changed", None)  # the row went on with no reply after a call that told nothing
_ROW_SETTLES = _Outcome(None, None, None)  # in flight: neither the receipt nor the item moves until the row settles
_UNREAD = _Outcome("uncertain", None, "uncertain")  # the row cannot be read: whether a key was pressed is unknown
# The write's own row `expired` (C8.1, C8.2): the dialog's timer was about to deny it, so no Enter went and nothing was
# entered. Not sent, and the item goes out with its question, which Claude's own deny ends; never counted.
_EXPIRED = _Outcome("refused", "not_sent", "resolved_elsewhere", reason="question_gone", status=EXPIRED)


@dataclass(frozen=True)
class _Reply:
    status: str  # R1's, or `error` for a call that gave none of C8.2's shape
    reason: str | None  # R1's, or the gateway's for such a call: `timeout`, `exit`, `malformed` or `op_mismatch`
    replayed: bool
    called_at: float  # when the call began
    timed_out: bool  # the call ran R1's whole timeout
    winner: str | None = None  # the row's reply as R1 names it with `not_pending` and `claimed`; None if no text
    body_typed: bool | None = None  # R8's, for a `no-then-chat` alone, and only a bool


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
            "message": reply_of(device_id, path, answer_id), "signature": signature}


def op_payload(row: RouterRow, op: str, *, device_id: str, message_id: str, body: str | None,
               signature: dict) -> dict:
    """C8.8's stdin for R6's or R8's `op`, `text`, `chat` or `no-then-chat`, made from the router's `row` as it reads
    now, never from the item: the row the op chooses, as the snapshot marks it (`escapes.text`, `escapes.chat` or
    `one_time.no`), as `text`, and that row's label exactly as the snapshot's `options` hold it as `expected_label`;
    John's `body`; and the reply that names the write, `app:<device>:text:<message_id>` for `text`, else
    `app:<device>:chat:<message_id>`. A mark that the snapshot lacks, or that names no option, is
    `ValueError("no_mark")`; a label that would grant a standing permission (`escapes.is_always_allow`, the router's
    own rule, on the label normalized as it stands or sanitized as a card's is) is `ValueError("always_allow")`, so
    that no key is pressed for it."""
    group, which = _OP_MARK[op]
    marks = row.snapshot.get(group)
    key = marks.get(which) if isinstance(marks, dict) else None
    options = row.snapshot.get("options")
    label = options.get(key) if isinstance(key, str) and isinstance(options, dict) else None
    if not isinstance(label, str):
        raise ValueError("no_mark")
    if escapes.is_always_allow(label):
        raise ValueError("always_allow")
    return {"principal": "app", "op": op, "question_id": row.id, "text": key, "expected_label": label, "body": body,
            "message": reply_of(device_id, _OP_PATH[op], message_id), "signature": signature}


def answered_reason(item: dict, key: str | None) -> tuple[str, int, dict]:
    """C1.5's reason of `item` answered by the answer it holds, by that answer's `path` (C8.8), as (code, variant,
    arguments): a Reply (`text`) is `Answered (text)`; a held Chat (`chat`) is `Continued in the chat`, and a No, then
    chat, the held Chat that carries John's text, `Answered {key}, then chat`, `key` the No's option key; any other
    path is `answered` with `key`, to which the caller adds the seconds, or, for a notification, takes its own
    variant. Never `answered` with an escape row's number for a Reply or a held Chat. A No, then chat whose key no
    one knows, neither the payload nor the row naming one, reads `Continued in the chat` too: a line without a key,
    never an exception at a settle."""
    answer = item["answer"] or {}
    if answer.get("path") == "text":
        return "answered_text", 0, {}
    if answer.get("path") == "chat":
        keyed = answer.get("text") is not None and key is not None
        return ("answered_chat", 1, {"key": key}) if keyed else ("answered_chat", 0, {})
    return "answered", 0, {"key": key}


def body_typed_of_row(row: RouterRow) -> bool | None:
    """Whether R8 typed a No, then chat's text into the dialog, as the router's row says it, the row being that write's
    own: true while the row is `recorded` or `awaiting_confirmation` and its `result` holds TYPED_TEXT (the
    director's F7); else None, since a row without those words may be a plain No or a copy that never wrote them, and
    the gateway cannot tell (the coordinator's ruling: such a write's message is held uncertain, never sent again)."""
    typed = row.status in ("recorded", "awaiting_confirmation") and TYPED_TEXT in (row.result or "")
    return True if typed else None


def reply_of(device_id: str, path: str, answer_id: str) -> str:
    """The reply that names the app's answer `answer_id`, given on `device_id` by `path`: C8.2's `message`,
    `app:<device>:<path>:<answer_id>`, with which R1 claims the answer's row before it presses any key. An answer from
    a notification, as its write names it, the pseudo device and its via (`receipts.as_write`), is
    `app:ha:<via>:<answer_id>`."""
    return f"app:{device_id}:{path}:{answer_id}"


def settle_from_row(row: RouterRow, now: float, called_at: float | None, *,
                    launcher_dead: bool) -> tuple[str, str | None] | None:
    """What a router row says of an answer whose call cannot tell (C8.2's last row), as a receipt's state and the item's
    state, None where the item follows the row; or None while the row says nothing yet. A row still `pending` was never
    claimed: with `launcher_dead`, the launcher that ran R1 for the answer exited, or was killed and reaped at its
    timeout, as the executor's own call is, so no key was or will be pressed and the answer was refused; else, as at the
    settle at startup (Task 38), whose dead gateway's launcher may outlive it, the answer is uncertain until the row
    changes (the coordinator's ruling on Task 30), and so it is while the row is still `publishing`, which that
    launcher may yet find `pending` and claim (the carried ruling of the director stream); the executor, whose launcher
    is dead, waits out `publishing` itself (C8.2). A row whose `app:` reply has settled maps through OUTCOMES; one that
    is still `submitting` under an `app:` reply is uncertain once R1's 90 s have passed since `called_at`, at once when
    the call's start is not known (`called_at` None), and is never sent again (§4.7, P-F3); and one that an `app:` reply
    claimed and that then went `resolved_elsewhere` leaves the answer uncertain, the item following the row (the
    coordinator's ruling on Task 30). Whether the reply is the caller's own answer is the caller's to tell. The
    executor's settle, withdrawal's rule 1 for the app's answers and the settle at startup all read a row through here,
    so that the mapping has one copy. A row `expired` says nothing here: each of the three reads it before this
    (`_from_row`, `Withdrawal._row_outcome`), since it closes the item by another reason than its state (C8.1)."""
    if row.status == "pending" or (row.status == "publishing" and not launcher_dead):
        return ("refused", "refused") if launcher_dead else ("uncertain", "uncertain")
    named = winner_of(row.reply)
    if named is None or named["by"] not in _APP:
        return None
    if row.status in _SETTLED:
        return OUTCOMES[(row.status, None)]
    if row.status == "submitting" and (called_at is None or now - called_at >= R1_TIMEOUT_S):
        return "uncertain", "uncertain"
    if row.status == "resolved_elsewhere":
        return "uncertain", None
    return None


def row_winner(reply: str | None, choice: int | None, now: float) -> dict | None:
    """C3.1's winner as a router row names it (C8.1): `winner_of`'s reading of its `reply`, with `device_id` and `via`
    None where that gives none, the option the router keyed for it (`choice`, from `submissions`) as an option key, and
    `now` as `at`; None for no reply. Withdrawal's rule 1 and the executor's receipts read a row's winner through
    here."""
    named = winner_of(reply)
    if named is None:
        return None
    return {"by": None, "device_id": None, "via": None, **named, "choice": None if choice is None else str(choice),
            "at": ts(now)}


async def send_router_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """Carry `answer`, the app's answer to the card `item` as its applier hands it over (`answer_id`, `choice`,
    `device_id`, `path` and the request's `signature`), to R1, as `send_router_op` carries the op `answer`, and return
    the receipt it ends with."""
    return (await send_router_op(ctx, item, {**answer, "op": "answer", "body": None})).receipt


async def send_router_op(ctx: Context, item: dict, write: dict, *,
                         before: Callable[[], Awaitable[None]] | None = None) -> OpResult:
    """Carry `write` to the router for the card `item`, under the lock of the card's session, and return what came of
    it. `write` holds its `op` (`answer`, or R6's and R8's `text`, `chat` and `no-then-chat`, C8.8), `answer_id` (an
    answer's, or the Reply's or held Chat's `message_id`), `device_id`, `path`, `choice` (the row's number as text),
    `body` (John's text, or None), the request's `signature` and its `hold_id`. Under the lock, `before`, when given, is
    awaited and then the call made, once the op is known to go: an answer's payload is made from the item; any other
    op's only for a copy whose `APP_OPS` holds it (`copycaps.of`, C8.9) and from the router row read now
    (`op_payload`), and one that the copy lacks, or whose payload cannot be made, calls nothing and is refused
    `not_sent`. Such an op's `choice` is from then on the payload's own, the number of the row that it chose, so that
    the reason of a No, then chat names the key that was pressed, never one read earlier or none (`_moved`).

    The receipt goes on the write's row of `answers` and on the item's answer while the item holds this one, and the
    item takes the state that OUTCOMES gives while it is still `sending`, with C8.2's and C8.8's marks: `needs_pane`
    for `label_mismatch`, `rereading` for `session_changed` and `no_text_path`, and back `open` in its run for a
    draft that did not verify. R1's own refusal for a reason that C8.2 counts toward pausing the session's answers
    (§13.9) is told to the switches; the gateway's reading of the row after a call that told nothing never is (the
    coordinator's ruling on Task 30), nor any of C8.8's reasons. When the row has yet to settle the write, nothing is
    written, and the receipt returned is `sending`, as the write's own still reads: `Sending {key}` for an answer and
    C11.4's `Sending` for the others (C11.0)."""
    session_id = item["asker"]["session_id"]
    async with ctx.locks.lock(session_id or _NO_SESSION):
        payload = await _payload(ctx, item, write)
        if payload is None:
            outcome = _NOT_SENT
        else:
            if write["op"] != "answer":  # R6's and R8's: the row's number is the payload's, read from the row now
                write = {**write, "choice": payload["text"]}
            if before is not None:
                await before()
            # Older approved R1 copies predate the director's own permit.
            # Fence their entire launcher call too, including the retry.
            if item["asker"]["host"] in ctx.question_hosts:
                from agent_inbox.executors.questionlock import permit
                session = ctx.catalog.session(session_id) if ctx.catalog and session_id else None
                outcome = _NOT_SENT
                if session and session.host == item["asker"]["host"]:
                    async with permit(ctx, session) as ready:
                        if ready:
                            outcome = await _carry(ctx, item, write, payload)
            else:
                outcome = await _carry(ctx, item, write, payload)
        now = ctx.clock.now()
        if outcome.counted and session_id is not None:
            ctx.switches.note_refusal(session_id, now)
        if outcome.receipt is None:
            receipt = (line_receipt("sending", None, now, ctx.cfg.tz, key=write["choice"]) if write["op"] == "answer"
                       else new_receipt("sending", None, SENDING_LINE, now))
        else:
            receipt = _write(ctx, item["id"], write, outcome, now)
        return OpResult(receipt, outcome.status, outcome.body_typed)


async def _payload(ctx: Context, item: dict, write: dict) -> dict | None:
    """The stdin of the call that carries `write`: C8.2's for an answer, made from the item (`r1_payload`); C8.8's for
    R6's and R8's ops, made from the router row read now (`op_payload`), only for a copy that carries the op. None,
    nothing to be called, for an answer's choice that the item does not offer (`router.bug`, `payload`), an op that the
    copy lacks (`router.op_unavailable`), a row that cannot be read, a mark that the row lacks (`router.no_mark`), and
    a label that would grant a standing permission (`router.bug`, `always_allow`)."""
    op = write["op"]
    if op == "answer":
        try:
            return r1_payload(item, write["choice"], write["device_id"], write["path"], write["answer_id"],
                              write["signature"])
        except (KeyError, ValueError):  # a choice the item does not offer: the answer call's checks never pass it
            log_event("router.bug", target=item["id"], reason="payload")
            return None
    if not getattr(copycaps.of(ctx.db), _OP_CAPABILITY.get(op, ""), False):
        log_event("router.op_unavailable", target=item["id"], op=op)
        return None
    row = await read_router_row(ctx, item["native"]["router_id"])
    if row is None:
        return None
    try:
        return op_payload(row, op, device_id=write["device_id"], message_id=write["answer_id"], body=write["body"],
                          signature=write["signature"])
    except ValueError as refusal:
        if str(refusal) == "always_allow":
            log_event("router.bug", target=item["id"], question=row.id, reason="always_allow")
        else:
            log_event("router.no_mark", target=item["id"], question=row.id, op=op)
        return None


async def _carry(ctx: Context, item: dict, write: dict, payload: dict) -> _Outcome:
    """`payload` to the router and what came of it: one call, and one more only after a `publishing` refusal once the
    row reads `pending` (C8.2); none when the write is not allowed through the copy, and none, or no second, when its
    `calling` record cannot be written (`_call`): Not sent, nothing typed."""
    qid, message, op = payload["question_id"], payload["message"], write["op"]
    try:
        reply = await _call(ctx, item, write, payload)
        if reply is None:
            return _NOT_SENT
        if (reply.status, reply.reason) == ("refused", "publishing"):
            row = await _await_pending(ctx, qid)
            if row is None or row.status != "pending":  # C8.2: otherwise refused, Not sent, whoever holds the row
                return _NOT_SENT if row is None else _from_row(ctx, row, message, ctx.clock.now(), reply.called_at,
                                                               waited=True, launcher_dead=True, op=op)
            reply = await _call(ctx, item, write, payload)
            if reply is None:
                return _NOT_SENT
    except GatewayError as refusal:  # not allowed through the copy: R1 not called, or not called again after publishing
        return _Outcome("refused", "router_drift" if refusal.code == "router_drift" else "not_sent", "refused",
                        cause=refusal.code)
    return await _outcome(ctx, item, reply, message, op)


async def _call(ctx: Context, item: dict, answer: dict, payload: dict) -> _Reply | None:
    """One call of R1 through the approved copy, with C8.2's 90 s timeout, once the write is allowed through it
    (`writable_copy`, whose refusal is raised), and its two `router-call` records (§12.9): `calling`, in a transaction
    of its own before the call begins (`_calling`), and its outcome's once the call returns. None, the call not made,
    when the `calling` record cannot be written, so that no call of R1 goes unrecorded (the coordinator's ruling on
    Task 40c). While R1 is at work the call is this process's in flight (`_CALLS`, `call_age`). A reply for another op
    than the payload's, which C8.8 reads as a call that told nothing, is logged here, once, as `router.bug`."""
    copy_dir = writable_copy(ctx, ctx.clock.now())
    called_at = ctx.clock.now()
    if not _calling(ctx, item["id"], answer, payload["question_id"], called_at):
        return None
    flight = (answer["device_id"], answer["answer_id"])
    _CALLS[flight] = ctx.clock.monotonic()
    try:
        from agent_inbox.executors.questionlock import dispatch
        result = await dispatch(
            call_launcher(ctx.cfg, copy_dir, "router", payload, R1_TIMEOUT_S, run=ctx.run),
            lambda r: _reply(r, called_at, payload.get("op", "answer")).status in ("recorded", "refused", "expired"))
    finally:
        _CALLS.pop(flight, None)
    reply = _reply(result, called_at, payload.get("op", "answer"))
    if reply.reason == _OP_MISMATCH:
        log_event("router.bug", target=item["id"], question=payload["question_id"], reason=_OP_MISMATCH)
    _record_call(ctx, item["id"], answer, payload["question_id"], reply.status, reply.reason, reply.replayed,
                 ctx.clock.now())
    return reply


def call_age(ctx: Context, device_id: str | None, answer_id: str | None) -> float | None:
    """How long ago this process's call of R1 for `device_id`'s answer `answer_id` began, on the context's monotonic
    clock, so that a step of the wall clock moves nothing (`_CALLS`); None while it has none in flight."""
    begun = _CALLS.get((device_id, answer_id))
    return None if begun is None else ctx.clock.monotonic() - begun


def _calling(ctx: Context, item_id: str, answer: dict, question_id: str, now: float) -> bool:
    """The `calling` record of a call of R1 about to begin at `now` for `answer` to the card `item_id`, in a
    transaction of its own (§12.9): the answer's ids, the question, the status `calling` (`audit.CALLING`) and no
    reason, never text; and whether it was written. One that cannot be written is logged as
    `router.calling_unrecorded` by its error's class."""
    try:
        append_audit(ctx.db, audit_body("router-call", now, device_id=answer["device_id"],
                                        answer_id=answer["answer_id"], target=item_id, question_id=question_id,
                                        status=CALLING, reason=None), now)
    except Exception as error:  # a store locked past its busy timeout, or full: the call is not made
        log_event("router.calling_unrecorded", target=item_id, error=type(error).__name__.lower())
        return False
    return True


def _record_call(ctx: Context, item_id: str, answer: dict, question_id: str, status: str, reason: str | None,
                 replayed: bool, now: float) -> None:
    """The `router-call` record of a call of R1 for `answer` to the card `item_id`, in the caller's transaction when it
    has one (§12.9): the answer's ids, the question, R1's status and reason, or the gateway's for a call that gave none
    of C8.2's shape (`_reply`; `cut_off` for one that a stop cut off, `settle_cut_off`), and `replayed`, never text."""
    append_audit(ctx.db, audit_body("router-call", now, device_id=answer["device_id"], answer_id=answer["answer_id"],
                                    target=item_id, question_id=question_id, status=status, reason=reason,
                                    replayed=replayed), now)


def writable_copy(ctx: Context, now: float, path: str = "router") -> Path:
    """The approved copy's directory, for a write through it on `path`, one of C10.1's write paths, R1's `router`, R2's
    `discussion` or the conductor route's `conductor`: the one check of the three routes, made when a write is accepted
    and again when it is carried, so that the two never part (the coordinator's rulings on Tasks 30, 33 and 34). First
    the kill switch and the breaker (`Switches.check_writes`: `writes_disabled`, `breaker_tripped`), which refuse every
    write; then `router_drift` for `path` while no copy is approved or its files do not match, or a check of them cannot
    be made, so that it fails closed; and then the path's own pause, read after the files' check, since that check
    settles the paths (`router_drift` while `path` is paused)."""
    ctx.switches.check_writes(now)
    try:
        info = routercopy.current(ctx.db, ctx.cfg)
        intact = info is not None and ctx.copy is not None and ctx.copy.check_files(now)
    except Exception as error:  # a store locked past its busy timeout, or a meta row that cannot be read
        log_event("router.copy_check_failed", error=type(error).__name__.lower())
        intact = False
    if not intact:
        raise GatewayError("router_drift", path=path)
    ctx.switches.check_writes(now, path=path)
    return info.dir


def _reply(result: RunResult, called_at: float, op: str = "answer") -> _Reply:
    """R1's reply to a call of `op` as C8.2 and C8.8 print it: `handled`, a status of its six and a reason that is null
    or a code, `replayed` a boolean or missing (false), its `winner`, the row's reply, kept when it is a text, for a
    `not_pending` or `claimed` receipt, and for a `no-then-chat` its `body_typed`, read only as a bool; nothing else is
    read, since a replay of an answer in flight has a null `response`. A call that gave none, `error` with the
    gateway's reason: `timeout`, `exit` for an exit other than 0 or a program that did not start, `copy_lacks_r1` for
    `handled` false (`_LACKS_R1`), `malformed` for any other stdout, and `op_mismatch` for a reply whose `op` is not
    `op`, a missing one counting as `answer`, as from a copy that ignores `op` (C8.8)."""
    data = result.data
    if result.timed_out:
        return _Reply("error", "timeout", False, called_at, True)
    if result.code != 0:
        return _Reply("error", "exit", False, called_at, False)
    if isinstance(data, dict) and data.get("handled") is False:
        return _Reply("error", _LACKS_R1, False, called_at, False)
    if not (isinstance(data, dict) and data.get("handled") is True and data.get("status") in _STATUSES
            and (data.get("reason") is None or (isinstance(data["reason"], str) and _CODE.fullmatch(data["reason"])))
            and isinstance(data.get("replayed", False), bool)):
        return _Reply("error", "malformed", False, called_at, False)
    if (data.get("op") or "answer") != op:
        return _Reply("error", _OP_MISMATCH, False, called_at, False)
    winner, typed = data.get("winner"), data.get("body_typed")
    return _Reply(data["status"], data.get("reason"), data.get("replayed", False), called_at, False,
                  winner if isinstance(winner, str) else None,
                  typed if op == "no-then-chat" and isinstance(typed, bool) else None)


async def _outcome(ctx: Context, item: dict, reply: _Reply, message: str, op: str = "answer") -> _Outcome:
    """What R1's reply makes of the answer (C8.2). OUTCOMES maps the reply, its refusals counted toward pausing the
    session's answers (§13.9). `not_pending` and `claimed` are counted too, and leave the item to follow the row, their
    receipt's text the winner's line (`_taken`), read from the row; the four refusals that mean a bug, and any that C8.2
    names no row for, are `not_sent`, their reason going only to the log, as `router.bug`; `publishing` refused again
    is `not_sent`; `submitting`, a replay of this answer in flight, waits for the row; a call that a copy without R1
    did not handle (`_LACKS_R1`) pressed nothing, and is `not_sent` with C11.1's `needs_pane` line, logged as
    `router.copy_lacks_r1`, no row read; and any other `error` is settled from the row (`_from_row`), a timeout's
    without waiting out the 90 s that it has already run, an `op_mismatch`'s among them. C8.8's reasons map through
    OUTCOMES to their own receipt codes (`_RECEIPT_CODES`), none counted, `no_text_path` and `always_allow` logged as
    `router.bug`; AR1's `box_open`, a box open in the session over the question, is refused by its own line, the item
    back `open`, uncounted and no bug, and so are the corrected line's `box_card`, by `box_open`'s line, and
    `pane_in_mode`, by the plain `not_sent`, each refused before any claim with its row `pending` still; the outcome
    keeps R1's status, and a No, then chat's `body_typed`. `expired` is
    Not sent, the item
    closed with its question (`_EXPIRED`), and so is a `not_pending` or `claimed` refusal whose row reads `expired`
    under the write's own reply, R1's answer to a replay; under another reply it is Not sent with no winner, the
    item following the row, and neither is counted."""
    status, reason = reply.status, reply.reason
    if (status, reason) == ("error", _LACKS_R1):
        log_event("router.copy_lacks_r1", target=item["id"], question=item["native"]["router_id"])
        return _COPY_LACKS_R1
    if status == EXPIRED:
        return _EXPIRED
    mapped = OUTCOMES.get((status, reason))
    if mapped is not None:
        receipt, state = mapped
        if reason in _BUGS:
            log_event("router.bug", target=item["id"], question=item["native"]["router_id"], reason=reason)
        return _Outcome(receipt, _RECEIPT_CODES.get((status, reason), reason), state, counted=reason in _COUNTED,
                        rereading=reason in _REREAD, status=status, body_typed=reply.body_typed, cause=reason)
    if status == "refused":
        if reason in _FOLLOWED:
            row = await read_router_row(ctx, item["native"]["router_id"])
            if row is not None and row.status == EXPIRED:  # a replay of an expired write, or another's expired answer
                return _EXPIRED if row.reply == message else _Outcome("refused", "not_sent", None, status=status)
            held = row is not None and row.reply not in (None, message)
            winner = (row_winner(row.reply, row.choice, ctx.clock.now()) if held
                      else row_winner(reply.winner, None, ctx.clock.now()))
            return _taken(ctx, reason, winner, counted=True, status=status)
        if reason != "publishing":
            log_event("router.bug", target=item["id"], question=item["native"]["router_id"], reason=reason)
        return _Outcome("refused", "not_sent", "refused", status=status, cause=reason)
    if status == "submitting":
        return _ROW_SETTLES
    row = await read_router_row(ctx, item["native"]["router_id"])
    if row is None:  # the row cannot be read: whether a key was pressed is unknown, and it is never sent again
        return _UNREAD
    return _from_row(ctx, row, message, ctx.clock.now(), None if reply.timed_out else reply.called_at, waited=False,
                     launcher_dead=True, op=op)


def _from_row(ctx: Context, row: RouterRow, message: str | None, now: float, called_at: float | None, *,
              waited: bool, launcher_dead: bool, op: str = "answer") -> _Outcome:
    """What the router's row makes of the answer whose reply is `message`, after a call that told nothing of it, or,
    `waited`, after the `publishing` wait when the row reads anything but `pending`. With `launcher_dead`, the call's
    launcher has exited, or was killed and reaped, as the executor's own call's is; without it, at the settle at
    startup (`settle_cut_off`), the stopped gateway's launcher may outlive it, and may yet claim a row still open,
    `pending` or `publishing`, for this answer (the coordinator's ruling on Task 30). A row that this answer holds, a
    row `pending`, and without `launcher_dead` a row `publishing`, settle as `settle_from_row` says, and while that says
    nothing yet, the row settles it later (the engine's rule 1). R1 claims a row with the answer's reply before it
    presses any key (C8.2 step 11), so a row that this answer does not hold was never typed into for it: still open,
    its launcher dead, it is `not_sent`, the item back in its run; after the wait, any other row is `not_sent`, the item
    following the row (C8.2: otherwise refused, Not sent); after a call that told nothing, a row held by another
    answer's reply is refused `not_pending` with the winner's line, as R1 would have refused it (the carried ruling on
    Tasks 30 and 31), and one gone on with no reply `changed`, as R1 refuses a question that changed (C8.2 step 10; the
    coordinator's ruling on Task 30), the item following the row. None of these is R1's refusal, so none is counted.
    A No, then chat that its own row settles takes the row's `body_typed` (`body_typed_of_row`). A row `expired` is
    read first: under this answer's reply, Not sent and the item closed with its question (`_EXPIRED`); under any
    other, or none, Not sent, the item following the row, with no winner, since no Enter went for anyone (C8.1)."""
    if row.status == EXPIRED:
        return _EXPIRED if row.reply == message else _LEFT
    if row.reply == message or row.status == "pending" or (row.status in _OPEN and not launcher_dead):
        settled = settle_from_row(row, now, called_at, launcher_dead=launcher_dead)
        if settled is None:
            return _ROW_SETTLES
        receipt, state = settled
        typed = body_typed_of_row(row) if op == "no-then-chat" and row.reply == message else None
        return _Outcome(receipt, "not_sent" if receipt == "refused" else None, state, body_typed=typed)
    if row.status in _OPEN:
        return _NOT_SENT
    if waited:
        return _LEFT
    if row.reply is None:
        return _CHANGED
    return _taken(ctx, "not_pending", row_winner(row.reply, row.choice, now))


def _taken(ctx: Context, code: str, winner: dict | None, *, counted: bool = False,
           status: str | None = None) -> _Outcome:
    """Refused `code`, `claimed` or `not_pending`, another answer or none holding the row, the item following the row
    (C8.2): its receipt's text C11.1's line for `winner`, a device named by the roster (`vocab.already_answered_line`),
    and C11.2's own line when no winner is known (the coordinator's ruling on Task 30); `status`, R1's when its own
    reply refused it."""
    if winner is None:
        return _Outcome("refused", code, None, counted=counted, status=status)
    names = {device["device_id"]: device["name"] for device in roster(ctx.db)}
    return _Outcome("refused", code, None, text=already_answered_line(winner, names, ctx.cfg.tz), counted=counted,
                    status=status)


async def _await_pending(ctx: Context, qid: str) -> RouterRow | None:
    """The row of `qid` once it reads anything but `publishing`, read at once and then every PUBLISHING_POLL_S for at
    most PUBLISHING_WAIT_S on the context's monotonic clock, which no step of the wall clock moves (C8.2); the last
    row read when the wait is spent, None when that read failed."""
    deadline = ctx.clock.monotonic() + PUBLISHING_WAIT_S
    while True:
        row = await read_router_row(ctx, qid)
        if row is not None and row.status != "publishing":
            return row
        left = deadline - ctx.clock.monotonic()
        if left <= 0:
            return row
        await asyncio.sleep(min(PUBLISHING_POLL_S, left))


async def read_router_row(ctx: Context, qid: str) -> RouterRow | None:
    """The router's row `qid`, read off the event loop, since a read waits out a lock; None for a store that cannot be
    read, and for a row it does not hold."""
    reader = ctx.read_row or functools.partial(read_row, data_dir(ctx.cfg) / routercopy.STORES["router"])
    try:
        return await asyncio.to_thread(reader, qid)
    except RouterUnavailable as error:
        log_event("router.row_unread", question=qid, cause=error.cause)
        return None


def _write(ctx: Context, item_id: str, answer: dict, outcome: _Outcome, now: float) -> dict:
    """The receipt of `outcome` written, in one transaction: on the answer's row of `answers`; on the item while its
    answer is this one; and the item in the outcome's state while it is still `sending`; each receipt only forward in
    C8.2's order (`_behind`), so that one that rule 1 settled while R1 was at work stands. Nor is the item's receipt
    written where rule 1 closed the item meanwhile and settled this answer unsent in that close, Not sent by its row
    `expired` or uncertain by one resolved elsewhere (`policy.left_unsent`): that receipt is the close's own, stamped
    at its reason's time, by which the close is said (C7.9), and one stamped later would silence it, or take back its
    line from the phone (CC-232's third round). But R1's `recorded` is written there too: it goes forward over the
    close's `uncertain` in C8.2's order, the item and its row of `answers` never hold an answer's receipt two ways, and
    the close is then one that went well, which no line says (the fourth round). The answer's row of `answers` takes
    this one in every case. The receipt that the answer's row then holds is returned, this one, or the one that it
    stood behind."""
    receipt = (line_receipt(outcome.receipt, outcome.code, now, ctx.cfg.tz) if outcome.text is None
               else new_receipt(outcome.receipt, outcome.code, outcome.text, now))
    device_id, answer_id = answer["device_id"], answer["answer_id"]
    db = ctx.db
    with txn(db):
        stored = get_item(db, item_id)
        cause = _kept_cause(outcome, answer)
        if cause is not None and stored is not None and stored["state"] == "sending" \
                and holds_answer(stored, device_id, answer_id):
            # Nothing was sent, and the question is the one that was answered: the answer is John's still, and is
            # tried again (C8.21)
            if outcome.code == "label_mismatch":  # as the refused card had it: its labels differ (C8.2)
                stored = {**stored, "marks": {**stored["marks"], "needs_pane": _LABELS_DIFFER}}
            return redelivery.keep(ctx, stored, answer, cause, now)
        if stored is not None:
            out = stored
            if outcome.state is not None and stored["state"] == "sending":
                out = _moved(stored, outcome, answer, now, ctx.cfg.tz,
                             escapes.reach(db, ctx.catalog, stored["asker"]["session_id"]))
            # rule 1's close stands, unless R1 recorded the answer, which goes forward over that close's `uncertain`
            settled = (out is stored and policy.closed(stored) and policy.left_unsent(stored)
                       and receipt["state"] != "recorded")
            if not settled and not (holds_answer(out, device_id, answer_id)
                                    and _behind(out["answer"].get("receipt"), receipt)):
                out = with_receipt(out, device_id, answer_id, receipt)
            if out is not stored:
                put_item(db, out, now, ctx.tag_key)
        kept = kept_receipt(db, device_id, answer_id)
        if _behind(kept, receipt):
            return kept
        record_receipt(db, device_id, answer_id, receipt)
    return receipt


_NOT_KEPT = ("changed", "session_changed")  # R1's refusals of a question that is no longer the one that was answered


def _kept_cause(outcome: _Outcome, write: dict) -> str | None:
    """The cause under which the write of `outcome` is kept and tried again (C8.21; `redelivery.keep`), or None:
    an answer or John's own words (R6's `text`), refused with nothing sent, its item back to be answered or
    refused in its run. Not a question that changed (`_NOT_KEPT`), whose card is re-read as it was; nor a write
    whose item follows its row; nor a Chat's; nor an answer from a notification, which is not held and whose own
    outcome line its notifier sends (C7.9)."""
    if write.get("op", "answer") not in ("answer", "text") or outcome.receipt != "refused" \
            or outcome.state not in ("refused", "open") or write.get("device_id") == HA_DEVICE:
        return None
    cause = outcome.cause or outcome.code or "not_sent"
    return None if cause in _NOT_KEPT or outcome.code in _NOT_KEPT else cause


def _behind(kept: dict | None, receipt: dict) -> bool:
    """Whether `receipt` would put an answer back in C8.2's order (`_ORDER`) behind `kept`, the receipt it holds:
    `awaiting_confirmation` over `recorded`, `unconfirmed` or `uncertain`, and `sending` over either. A receipt outside
    the order, a refusal's among them, is behind none, and none is behind it."""
    return (kept is not None and receipt["state"] in _ORDER and kept.get("state") in _ORDER
            and _ORDER[receipt["state"]] < _ORDER[kept["state"]])


def _moved(item: dict, outcome: _Outcome, answer: dict, now: float, tz: str, reach: dict) -> dict:
    """`item` in the outcome's state, as a copy, with C1.5's reason of that state. Answered, the reason is the
    answer's path's (`answered_reason`, C8.8), the answer the item's own while it holds this one, else the write's
    path and body: a Reply's `Answered (text)`, a held Chat's `Continued in the chat` or `Answered {key}, then chat`,
    and an answer's `Answered {key} · {secs} s`, counted from the tap (`given_at`) while the item holds this answer,
    else from the item's `since`, or for a write of the pseudo device's, an answer from a notification, C1.5's
    `Answered {key} from the {via}`, the iPhone or the Watch by the write's `path`, its via (`receipts.as_write`), as
    rule 1 credits a recorded one (`withdrawal._answered`); `reach` is `lifecycle.close`'s, for the escapes of an item
    answered; an answer that the item holds with no `choice` takes the write's, the row's number. A draft that did
    not verify puts the item back `open` in its run, with no reason, its row `pending` again (C8.8), and so does a
    refusal under an open box, its row `pending` still (C8.2's `box_open`), or of a box's own card or in a pane's
    mode (C8.2's `box_card` and `pane_in_mode`). Any other state
    closes the item with the outcome's own reason, `question_gone` for an `expired` write, else the state's. A
    `label_mismatch`
    makes the item need the pane, its labels differing (C8.2); a `session_changed` or a `no_text_path` marks it
    re-reading until the engine's next clean pass (UX-15)."""
    if outcome.state == "answered":
        held = holds_answer(item, answer["device_id"], answer["answer_id"])
        own = item["answer"] if held else {"path": answer.get("path"), "text": answer.get("body")}
        code, variant, args = answered_reason({**item, "answer": own}, answer["choice"])
        if code == "answered" and answer["device_id"] == HA_DEVICE:
            variant, args = 1, {**args, "via": VIA_WORDS.get(answer["path"], answer["path"])}
        elif code == "answered":
            tapped = held and item["answer"].get("given_at")
            given = parse_ts(item["answer"]["given_at"] if tapped else item["since"])
            args = {**args, "secs": max(0, round(now - given))}
        out = close(item, "answered", code, now, tz, variant=variant, reach=reach, **args)
        if held and out["answer"].get("choice") is None:
            out["answer"]["choice"] = answer["choice"]
    elif outcome.state == "open":
        out = reopen(item)
    else:  # awaiting_confirmation, uncertain and refused are C1.5's codes as well as C1.4's states
        out = close(item, outcome.state, outcome.reason or outcome.state, now, tz, reach=reach)
    if outcome.code == "label_mismatch":
        out["marks"]["needs_pane"] = _LABELS_DIFFER
    if outcome.rereading:
        out["marks"]["rereading"] = True
    return out


# Calls cut off by a stop (§4.7, UX-16).

async def settle_cut_off(ctx: Context, item: dict, now: float) -> bool:
    """The card `item`, `sending` when the gateway stopped, settled at the gateway's startup from its router row,
    never by a new call (§4.7, UX-16), by the newest call of R1 that the audit records for its answer
    (`audit.last_call`, `_cut_off_outcome`); and whether the item left `sending`. The row is read off the event loop,
    since a read waits out the router's lock, and the item read again in the settle's one transaction, which writes the
    answer's receipt and the item's state as the executor writes its outcome (`_write`), and, for a call in flight at
    the stop, its `calling` record with no outcome after it, the call's outcome record, its status `error` and its
    reason `cut_off`, as `_reply` names a call that gave no reply (§12.9), so that a later start finds that call heard
    and makes no second record of it. While the row says nothing yet of the answer, only that record is written, and
    the engine's rule 1 settles the item from the row, as it does after the executor's own call. The answer is the one
    the item holds (`_cut_off_answer`)."""
    row = await read_router_row(ctx, item["native"]["router_id"])
    answer, message = _cut_off_answer(item, row)
    call = last_call(ctx.db, "router-call", answer["device_id"], answer_id=answer["answer_id"])
    outcome = await _cut_off_outcome(ctx, item, row, message, call, now)
    db = ctx.db
    with txn(db):
        stored = get_item(db, item["id"])
        if stored is None or stored["state"] != "sending":
            return False
        if outcome.receipt is not None:
            _write(ctx, stored["id"], answer, outcome, now)
        if call is not None and call.outcome is None:
            _record_call(ctx, stored["id"], answer, stored["native"]["router_id"], "error", "cut_off", False, now)
        left = get_item(db, stored["id"])["state"] != "sending"
    log_event("router.cut_off", target=item["id"], receipt=outcome.receipt, left=left,
              in_flight=_unheard(call))
    return left


async def _cut_off_outcome(ctx: Context, item: dict, row: RouterRow | None, message: str | None, call: Call | None,
                           now: float) -> _Outcome:
    """What a stop made of the answer of the card `item`, by `call`, the newest call of R1 for it (`settle_cut_off`).
    A call whose outcome was never heard (`_unheard`) is settled as one that told nothing whose launcher may outlive
    the gateway (`_from_row`, `launcher_dead` false; the coordinator's ruling on Task 30): a row still open, `pending`
    or `publishing`, leaves the answer uncertain until the row changes, and so does a row that cannot be read; and the
    90 s of a row still `submitting` under the answer's reply count from the call's start, never from the row's
    `created` (§4.7, P-F3). Any other answer had no launcher at work at the stop (the coordinator's ruling on Task
    40c). With no call made, or the last refused `publishing`, no key was pressed for it: it is settled as the executor
    settles a row after its `publishing` wait, Not sent while the row is still open or cannot be read, and Not sent too,
    the item following the row, once another answer holds it (`_from_row` with `waited`). With the last call heard, the
    stop came after its outcome's record and before its write: the outcome is what the executor makes of that reply
    (`_outcome`, `_heard`)."""
    if _unheard(call):
        return _UNREAD if row is None else _from_row(ctx, row, message, now, call.began_at, waited=False,
                                                     launcher_dead=False)
    heard = None if call is None else _heard(call)
    if heard is None or (heard.status, heard.reason) == ("refused", "publishing"):
        return _NOT_SENT if row is None else _from_row(ctx, row, message, now, None, waited=True, launcher_dead=True)
    return await _outcome(ctx, item, heard, message)


def _unheard(call: Call | None) -> bool:
    """Whether `call`'s outcome was never heard: no outcome's record follows its `calling` record, as a stop during the
    call leaves it, or the one that does is the `cut_off` record of a start before this one (`settle_cut_off`)."""
    return call is not None and (call.outcome is None
                                 or (call.outcome.get("status"), call.outcome.get("reason")) == ("error", "cut_off"))


def _heard(call: Call) -> _Reply:
    """R1's reply to `call` as its outcome's record keeps it (`_record_call`): the status and the reason that `_reply`
    read, and `replayed`; the call begun at its `calling` record's time, and a timeout's run for R1's whole timeout.
    The record keeps no text, so no winner."""
    body = call.outcome
    status, reason = body.get("status"), body.get("reason")
    return _Reply(status, reason, body.get("replayed") is True, call.began_at, (status, reason) == ("error", "timeout"))


def _cut_off_answer(item: dict, row: RouterRow | None) -> tuple[dict, str | None]:
    """The answer of the app's whose call the stop cut off for the card `item`, as `_write` and `_moved` take one, and
    the reply with which R1 claims the row for it (`reply_of`, C8.2's `message`): the item's own, as its applier left
    it and as an executor takes a write (`receipts.as_write`), so that one from a notification is found under the
    pseudo device, by its `app:ha:<via>:<answer_id>` reply; one stored with no `choice` takes the option that the row
    keyed under that reply, as rule 1 reads it. A card that holds none, which no applier leaves, since only an answer
    of the app's takes a card `sending` (C1.4), has no answer to settle: its device and its id are None, so that no
    receipt is written, its choice is the option that the row keyed, and its reply is the row's own reply of the
    app's, if it has one, so that the item follows the row as rule 1 reads an answer of the app's."""
    own = item["answer"]
    choice = None if row is None or row.choice is None else str(row.choice)
    if own is not None:
        own = as_write(own)
        mine = reply_of(own["device_id"], own["path"], own["answer_id"])
        if own.get("choice") is None and row is not None and row.reply == mine:
            own = {**own, "choice": choice}
        return own, mine
    named = None if row is None else winner_of(row.reply)
    return ({"device_id": None, "answer_id": None, "choice": choice},
            row.reply if named is not None and named["by"] in _APP else None)
