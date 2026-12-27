"""An answer of John's that could not be delivered is kept, and tried again (the contracts' C8.21; John's decision
of 2026-12-01, J90: "I only want to ever answer a question on my phone once").

Until this, an answer that its executor could not deliver, nothing irreversible sent, put its item back in the
stream to be answered again. Now the answer is kept as his: the item is `delivering`, out of the stream, its
answer's receipt `retrying` with the cause's code, and the gateway tries again by itself, each try the whole path
of a first one, under the same checks: the record read anew, the same call, the box read, the pointer seen.

- **`keep`** is what an executor, an applier or the hold manager calls where it would have put the item back: it
  keeps the answer for another try, DELAYS_S after each of the first failures and EVERY_S after each later one,
  while the next try would begin within WINDOW_S of the first failure, or STANDS_S for an answer
  that goes as a message and waits for the end of a turn. Past that, and at once for a cause that no
  waiting mends (`vocab.NOT_DELIVERED_FINAL`), the tries end: the item is `undelivered`, with the reason
  `not_delivered`, and ONE notice is raised, `pipe:not-delivered:<n>`, whose `notice_action` is `undelivered`.
- **`Redelivery.tick`** begins each try that is due, by the sender of the answer's op (`SENDERS`, which the
  writes register, as the hold manager's appliers are registered), and lets go of each answer whose item has
  left `delivering` and `undelivered` by any other hand: delivered, answered at the terminal, gone, superseded.
  Such an answer's receipt, while it still reads `retrying` or `undelivered`, says that the question was answered
  or changed and the answer not applied, and its notice is cleared.
- **`redeliver`** and **`reanswer`** are the notice's two acts, John's own: the same answer tried again for
  another WINDOW_S, the first try at once; or the question open again in its run, to be answered differently.

**A session's own question comes back** (CC-167; John's J189 of 2026-12-08, of a question whose answer was not
delivered and which then stood asking in its session for fourteen hours, in no row). Till then the question of an
answer whose tries had ended never came back by itself, whatever its session went on asking: the notice was its
one row. Now, where the reader's reading of the session shows the item's own call pending, the engine opens the
question again in its run (`piasks`, `returned` here), with the earlier answer and its receipt on it, `Not
delivered: <reason>`, as the notice's `reanswer` leaves them; the wait is dropped and the notice cleared. It
comes back only once the tries have ENDED: while an answer is `delivering` it is on its way, and J90 stands. It
does not come back for a call that the record shows over: the engine closes that item as it always did. So that
no notice is shown only to be taken away within a tick, the notice of such an item (`own_call`) waits
NOTICE_AFTER_S, whatever the reader reads when the tries end, and is raised then, by `tick`, only if the question
is `undelivered` still: as where the reader proves nothing of the session, or a router card took the row.

**He is told once** (C7.8). Before CC-167 the notice was the one notification of the tries' end, and a question
that came back notified nothing, since an item notifies once. Now the end of the tries is one notification
whichever way it shows: the notice's, where a notice was raised and fell due before the question came back; and
else the question's own, which arrives again as it comes back (`returned`) and whose body begins with the line of
the answer that was not delivered (`notify.compose`). None again while the question merely stands.

What is kept is in the store's `meta` (WAITS), by the item's id, ids and codes and the cause's line, never a word
of a question or of an answer, so that a restart goes on with it. A wait that a start finds past its window is
given one try more before it ends, except for direct Pi questions. Only a read-only preflight failure
keeps those, and never beyond the original window. Expiry or refusal erases the answer and requires
a new review, not a Redeliver notice. Each failed try is one `answer-wait` record and one `answer.retry` line of the
log, by its cause; the end of the tries is `answer-undelivered` and `answer.undelivered`.

Unchanged: an Undo inside the hold takes the answer back; an outcome that is uncertain, Enter sent and nothing
confirmed, is never sent again; nothing is typed into a box that was not read; and a question that was answered
at the terminal, or that changed, closes as it did, by the try that finds it so or by the engine's own rules.
"""
import asyncio
import json
import sqlite3
from collections.abc import Awaitable, Callable
from typing import TYPE_CHECKING

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.lifecycle import close, delivering, reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.receipts import forget_words, holds_answer, new_receipt, record_receipt, with_receipt
from agent_inbox.readers.wardenheld import HOLD_CALL
from agent_inbox.shape import escapes
from agent_inbox.model import answer_key, answers_whole, broker_owned
from agent_inbox.shape.pages import shape_pipe
from agent_inbox.store import get_item, meta_get, meta_set, put_item, session_flags, txn
from agent_inbox.suggested import REPLY_CALL
from agent_inbox.vocab import (FORM_KEY, FORM_LINES, NOT_DELIVERED, NOT_DELIVERED_FINAL, NOT_DELIVERED_PLAIN,
                               NOT_DELIVERED_UNTITLED, NOTICE_ASKS, RECEIPTS, TEXT_KEY, GatewayError, line)

if TYPE_CHECKING:  # the context's own module needs nothing of this one
    from agent_inbox.context import Context

WAITS = "answer_waits"  # meta's key: by item id, what `_wait` makes, oldest first
DELAYS_S = (5.0, 15.0, 30.0)  # how long after each of the first failed tries the next one begins
EVERY_S = 30.0  # and after each later one
WINDOW_S = 600.0  # no try begins later than this after the first failure
# But for a message of his that a turn which began by itself holds back (CC-274): it goes at that turn's end
STANDS_S = 6 * 3600.0
POLL_S = 1.0  # `run` looks for tries due this often
# How long the notice of a session's own call waits, once its tries ended, where the reader still reads the
# call pending: the question itself comes back within a tick of the engine's, and then no notice is raised
# at all (CC-167)
NOTICE_AFTER_S = 15.0
CHECK = "not-delivered"  # the notice's check (C0.5, C11.8)
ACTION = "undelivered"  # and its `notice_action` (C1.1)
AUDIT_WAIT, AUDIT_END, AUDIT_ACT = "answer-wait", "answer-undelivered", "answer-redeliver"
AUDIT_BACK = "answer-returned"  # the question of an answer that was not delivered, open again by the engine (CC-167)
OPS = ("answer", "reply")  # the ops whose answer is kept: a tap, and John's own words typed into a question's box
_KEPT = ("delivering", "undelivered")  # the states of an item while its answer is kept here

# How an op's answer is sent again: `SENDERS[op](ctx, wait)`, a coroutine function that takes the item out of
# `delivering` and awaits its executor, as the op's applier does for a hold (`appliers.HOLD_APPLIERS`). The
# writes register them, so that this module imports no part of the web layer.
SENDERS: dict[str, Callable[["Context", dict], Awaitable[object]]] = {}


def read_waits(db: sqlite3.Connection) -> dict[str, dict]:
    """Every answer that is kept, by its item's id, oldest first. A value out of its form keeps none."""
    try:
        kept = json.loads(meta_get(db, WAITS) or "{}")
    except ValueError:
        return {}
    return {key: one for key, one in kept.items() if isinstance(one, dict)} if isinstance(kept, dict) else {}


def _save(db: sqlite3.Connection, waits: dict[str, dict]) -> None:
    meta_set(db, WAITS, json.dumps(waits, sort_keys=True))


def reason_of(cause: str, n: int | None = None) -> str:
    """The line of `cause` (`vocab.NOT_DELIVERED`), `n` the row that the pointer was last seen on where the line
    names one."""
    return NOT_DELIVERED.get(cause, NOT_DELIVERED_PLAIN).format(n=n)


def _key(item: dict) -> str:
    """What the lines call the item's answer: its option's key, or `(text)` for John's own words; and for the
    one write that answers a form whole (C8.30), which names no option, `answers`, which is what the notice's
    `about.key` then reads: that write's lines take no key, and say its answers in words (`_retrying`,
    `_resolved`, `_raise`)."""
    if answers_whole(item):
        return FORM_KEY
    answer = item["answer"] or {}
    key = answer_key(answer)  # of several options, their keys together (CC-179)
    return TEXT_KEY if answer.get("text") is not None or key is None else str(key)


def _retrying(item: dict, tz: str, reason: str) -> str:
    """C11.2's `retrying` line of the answer that `item` holds, kept for `reason`: by its key, or, for the answer
    of a whole form, in words (`vocab.FORM_LINES`)."""
    if answers_whole(item):
        return line(FORM_LINES["retrying"], tz, reason=reason)
    return line(RECEIPTS[("retrying", None)], tz, key=_key(item), reason=reason)


def _resolved(item: dict, tz: str) -> str:
    """C11.2's line of `undelivered`, `resolved`, of the answer that `item` holds, by the same rule."""
    if answers_whole(item):
        return line(FORM_LINES["resolved"], tz)
    return line(RECEIPTS[("undelivered", "resolved")], tz, key=_key(item))


def _op(item: dict) -> str:
    return "reply" if (item["answer"] or {}).get("text") is not None else "answer"


def own_call(item: dict) -> bool:
    """Whether `item` is a session's own call's (`piasks.is_native`): the item whose question the engine gives
    back, or closes, by the reader's next reading of the session (CC-167), so that its notice waits for that."""
    return item["id"].startswith("page:") and item["native"].get("tool_use_id") is not None


def keep(ctx: "Context", item: dict, answer: dict, cause: str, now: float, *, n: int | None = None) -> dict:
    """Keep `answer`, the write of the answer that `item` holds (its `device_id`, `answer_id` and, where it has
    one, its `hold_id`), which was not delivered for `cause`, for another try, or end its tries (the module's
    docstring): the item written `delivering` or `undelivered`, the receipt on the item and on the answer's row,
    and the record. In the caller's transaction. The receipt is returned."""
    db, tz = ctx.db, ctx.cfg.tz
    device_id, answer_id = answer["device_id"], answer["answer_id"]
    waits = read_waits(db)
    kept = waits.pop(item["id"], None)
    if kept is not None and (kept["device_id"], kept["answer_id"]) != (device_id, answer_id):
        kept = None
    first = now if kept is None else kept["first_at"]
    tries = 1 if kept is None else kept["tries"] + 1
    delay = DELAYS_S[tries - 1] if tries <= len(DELAYS_S) else EVERY_S
    reason, key = reason_of(cause, n), _key(item)
    wait = {"device_id": device_id, "answer_id": answer_id, "hold_id": answer.get("hold_id"), "op": _op(item),
            "tries": tries, "first_at": first, "next_at": now + delay, "cause": cause, "reason": reason,
            "notice": None}
    typed = str(item["native"].get("tool_use_id")).startswith((HOLD_CALL, REPLY_CALL))
    window = STANDS_S if typed and cause == "working" else WINDOW_S
    ended = cause in NOT_DELIVERED_FINAL or now + delay > first + window
    if broker_owned(item) and (ended or cause != "no_record"):
        # The direct owner never accepts a renewed window from a notice.
        # Refusal is terminal for this answer, not for the live question.
        _save(db, waits)
        if kept:
            _clear(ctx, kept.get("notice"), now)
        receipt = new_receipt("refused", "not_sent", RECEIPTS[("refused", "not_sent")], now)
        out = reopen(item, returned=item["marks"]["returned"])
        put_item(db, with_receipt(out, device_id, answer_id, receipt), now, ctx.tag_key)
        record_receipt(db, device_id, answer_id, receipt)
        append_audit(db, audit_body(AUDIT_END, now, device_id=device_id, answer_id=answer_id,
                                    target=item["id"], reason=cause, tries=tries), now)
        return receipt
    if ended:
        out = close(item, "undelivered", "not_delivered", now, tz, reason=reason)
        out["answer"].update(hold_id=None, due_at=None)
        receipt = new_receipt("undelivered", cause, line(RECEIPTS[("undelivered", None)], tz, reason=reason), now)
        # A session's own call comes back by itself while its record holds it pending, and closes where the
        # record shows it over (CC-167): either is the engine's next tick's, so its notice waits for that, whatever
        # the reader reads at this moment, and is raised only where the question is `undelivered` still (`tick`)
        # and so does the notice of a question whose session he flagged (J274, CC-261): raised once the flag is gone
        late = own_call(item) or item["asker"]["session_id"] in session_flags(db)
        wait.update(next_at=None, notice=None if late else _raise(ctx, item, key, reason, now),
                    notice_at=now + NOTICE_AFTER_S if late else None)
    else:
        out = delivering(item)
        receipt = new_receipt("retrying", cause, _retrying(item, tz, reason), now)
    waits[item["id"]] = wait
    _save(db, waits)
    put_item(db, with_receipt(out, device_id, answer_id, receipt), now, ctx.tag_key)
    record_receipt(db, device_id, answer_id, receipt)
    append_audit(db, audit_body(AUDIT_END if ended else AUDIT_WAIT, now, device_id=device_id, answer_id=answer_id,
                                target=item["id"], reason=cause, tries=tries), now)
    log_event("answer.undelivered" if ended else "answer.retry", target=item["id"], answer=answer_id, cause=cause,
              tries=tries)
    return receipt


def _raise(ctx: "Context", item: dict, key: str, reason: str, now: float) -> str:
    """The notice of an answer whose tries ended, raised in the caller's transaction as an event's notice is
    (`health.Notices.once`): a new episode of CHECK, which ends as it begins. Its id is returned. It names the
    answer by its key and the session by its title, where the item shows one; never a word of the question. The
    answer of a whole form (C8.30) names no key: its notice says `Your answers`, and its `about.key` is `answers`."""
    db = ctx.db
    title = None if item["positron"] else item["asker"]["title"]
    if answers_whole(item):
        ask = (line(FORM_LINES["notice_untitled"], ctx.cfg.tz, reason=reason) if not title
               else line(FORM_LINES["notice"], ctx.cfg.tz, title=title, reason=reason))
    else:
        ask = (line(NOT_DELIVERED_UNTITLED, ctx.cfg.tz, key=key, reason=reason) if not title
               else line(NOTICE_ASKS[CHECK], ctx.cfg.tz, key=key, title=title, reason=reason))
    row = db.execute("SELECT episode FROM checks WHERE name = ?", (CHECK,)).fetchone()
    episode = 1 if row is None else row["episode"] + 1
    notice = shape_pipe(CHECK, episode, ask, now, ctx.cfg.name, ACTION)
    # The question that the notice is about and the answer's key (C1.1's `about`): ids, never a word of either
    notice["about"] = {"item_id": item["id"], "key": key}
    notice["stream"] = stream_of(notice)
    put_item(db, notice, now, ctx.tag_key)
    db.execute("INSERT INTO checks (name, episode, open, opened_at, cleared_at) VALUES (?, ?, 0, ?, ?) "
               "ON CONFLICT (name) DO UPDATE SET episode = excluded.episode, open = 0, "
               "opened_at = excluded.opened_at, cleared_at = excluded.cleared_at", (CHECK, episode, now, now))
    return notice["id"]


def _clear(ctx: "Context", notice_id: str | None, now: float) -> None:
    """The notice `notice_id`, while it is still in the stream, closed `cleared` as a gateway notice's condition
    clears (`health.Notices.clear`); in the caller's transaction. One that John marked read keeps its reason."""
    notice = None if notice_id is None else get_item(ctx.db, notice_id)
    if notice is not None and notice["stream"] is not None:
        put_item(ctx.db, close(notice, "cleared", "cleared", now, ctx.cfg.tz, variant=1,
                               reach=escapes.reach(ctx.db, ctx.catalog, None)), now, ctx.tag_key)


def _let_go(ctx: "Context", item_id: str, wait: dict, item: dict | None, now: float) -> None:
    """An answer whose item is kept here no more: its wait dropped, its notice cleared, and its receipt, while it
    still says that the answer waits or was not delivered, the line of a question answered or changed meanwhile."""
    db = ctx.db
    with txn(db):
        waits = read_waits(db)
        if waits.pop(item_id, None) is None:
            return
        _save(db, waits)
        _clear(ctx, wait.get("notice"), now)
        device_id, answer_id = wait["device_id"], wait["answer_id"]
        receipt = None if item is None or not holds_answer(item, device_id, answer_id) else item["answer"]["receipt"]
        if receipt is not None and receipt.get("state") in ("retrying", "undelivered") and item["state"] != "open":
            told = new_receipt("undelivered", "resolved", _resolved(item, ctx.cfg.tz), now)
            put_item(db, with_receipt(item, device_id, answer_id, told), now, ctx.tag_key)
            record_receipt(db, device_id, answer_id, told)
    log_event("answer.wait_ended", target=item_id, answer=wait["answer_id"],
              state=None if item is None else item["state"])
    ctx.bus.notify()


def returned(ctx: "Context", item: dict, now: float) -> None:
    """`item`, a session's own question whose answer was not delivered, was opened again by the engine because
    its record still holds its call pending (CC-167; the module's docstring): its wait dropped and its notice,
    where one was raised, cleared, with the record of it, ids and the cause's code. The answer's receipt stands.
    And the question arrives again for the notifier (`notify.policy.arrive_again`), so that it notifies once more,
    unless its notice had fallen due and so told him already: one notification for the end of the tries."""
    from agent_inbox.notify.policy import arrive_again  # whose module's imports come round to this one
    with txn(ctx.db):
        waits = read_waits(ctx.db)
        wait = waits.pop(item["id"], None)
        if wait is None:
            return
        _save(ctx.db, waits)
        # Kept for no further try, though its receipt stands: a whole form's words leave its row (C8.30)
        forget_words(ctx.db, wait["device_id"], wait["answer_id"])
        # He is told once that the tries ended (C7.8): by the notice where it fell due, and else by the question
        # itself, which arrives again as it comes back, with its line in its body (`notify.compose`)
        told = wait.get("notice") is not None and ctx.db.execute(
            "SELECT 1 FROM ha_arrivals WHERE item_id = ? AND state = 'settled'",
            (wait["notice"],)).fetchone() is not None
        _clear(ctx, wait.get("notice"), now)
        if not told:
            arrive_again(ctx.db, item["id"], now)
        append_audit(ctx.db, audit_body(AUDIT_BACK, now, device_id=wait["device_id"], answer_id=wait["answer_id"],
                                        target=item["id"], reason=wait["cause"]), now)
    log_event("answer.returned", target=item["id"], answer=wait["answer_id"], cause=wait["cause"])
    ctx.bus.notify()


def _notice_late(ctx: "Context", item_id: str, item: dict, now: float) -> None:
    """The notice of an answer whose tries ended while its question was about to come back, and did not
    (`keep`, NOTICE_AFTER_S): raised now, once."""
    with txn(ctx.db):
        waits = read_waits(ctx.db)
        wait = waits.get(item_id)
        if wait is None or wait.get("notice") is not None or wait.get("notice_at") is None:
            return
        waits[item_id] = {**wait, "notice": _raise(ctx, item, _key(item), wait["reason"], now), "notice_at": None}
        _save(ctx.db, waits)
    ctx.bus.notify()


def _of_notice(ctx: "Context", notice_id: str) -> tuple[str, dict, dict]:
    """The item, its wait and the item's id that the notice `notice_id` is of: `not_found` for an id that is no
    such notice's, `item_changed` where its question is `undelivered` no more."""
    notice = get_item(ctx.db, notice_id)
    if notice is None or notice["notice_action"] != ACTION:
        raise GatewayError("not_found")
    for item_id, wait in read_waits(ctx.db).items():
        if wait.get("notice") == notice_id:
            item = get_item(ctx.db, item_id)
            if item is not None and item["state"] == "undelivered" \
                    and holds_answer(item, wait["device_id"], wait["answer_id"]):
                return item_id, wait, item
    raise GatewayError("item_changed")


def redeliver(ctx: "Context", notice_id: str, sig: dict, now: float) -> dict:
    """The notice's first act (the module's docstring), for the request whose record keeps `sig`: the answer
    kept again, its first try due at once and its window begun anew, the notice cleared.
    `{"item_id", "state": "delivering"}`. A question of a flagged session takes it no more (`needs_pane`; J274)."""
    with txn(ctx.db):
        item_id, wait, item = _of_notice(ctx, notice_id)
        if item["asker"]["session_id"] in session_flags(ctx.db):
            raise GatewayError("needs_pane")
        if broker_owned(item):
            raise GatewayError("item_changed")
        device_id, answer_id = wait["device_id"], wait["answer_id"]
        waits = read_waits(ctx.db)
        waits[item_id] = {**wait, "tries": 0, "first_at": now, "next_at": now, "notice": None}
        _save(ctx.db, waits)
        _clear(ctx, notice_id, now)
        receipt = new_receipt("retrying", wait["cause"], _retrying(item, ctx.cfg.tz, wait["reason"]), now)
        put_item(ctx.db, with_receipt(delivering(item), device_id, answer_id, receipt), now, ctx.tag_key)
        record_receipt(ctx.db, device_id, answer_id, receipt)
        append_audit(ctx.db, audit_body(AUDIT_ACT, now, request_sig=sig, device_id=sig["device_id"], target=item_id,
                                        answer_id=answer_id, verdict="redeliver"), now)
    ctx.bus.notify()
    return {"item_id": item_id, "state": "delivering"}


def reanswer(ctx: "Context", notice_id: str, sig: dict, now: float) -> dict:
    """The notice's second act: the question open again in its run, by John's own act, its earlier answer's
    receipt left to say that it was not delivered, the wait dropped and the notice cleared.
    `{"item_id", "state": "open"}`."""
    with txn(ctx.db):
        item_id, wait, item = _of_notice(ctx, notice_id)
        waits = read_waits(ctx.db)
        waits.pop(item_id, None)
        _save(ctx.db, waits)
        _clear(ctx, notice_id, now)
        forget_words(ctx.db, wait["device_id"], wait["answer_id"])  # he answers differently: the old words go
        put_item(ctx.db, reopen(item, returned=item["marks"]["returned"]), now, ctx.tag_key)
        append_audit(ctx.db, audit_body(AUDIT_ACT, now, request_sig=sig, device_id=sig["device_id"], target=item_id,
                                        answer_id=wait["answer_id"], verdict="reanswer"), now)
    ctx.bus.notify()
    return {"item_id": item_id, "state": "open"}


class Redelivery:
    """The tries of the answers that are kept (`tick`, `run`): one at a time for each item, begun when due."""

    def __init__(self, ctx: "Context") -> None:
        self.ctx = ctx
        self._trying: dict[str, asyncio.Task] = {}  # by item id: the try at work
        self._begun = False  # whether a tick of this process has run: its first gives each ended window one try

    async def tick(self) -> list[str]:
        """Let go of each answer whose item is kept no more, and begin each try that is due: the ids of the items
        whose try was begun. A wait whose item is `sending` is its executor's, or the settle's of one cut off."""
        effect = self.ctx.drain.admit()
        if effect is None:
            return []
        with effect.track():
            return self._begin_due()

    def _begin_due(self) -> list[str]:
        db, now = self.ctx.db, self.ctx.clock.now()
        first, self._begun = not self._begun, True
        begun = []
        for item_id, wait in read_waits(db).items():
            try:
                item = get_item(db, item_id)
                held = item is not None and holds_answer(item, wait["device_id"], wait["answer_id"])
                if not held or item["state"] not in (*_KEPT, "sending"):
                    _let_go(self.ctx, item_id, wait, item, now)
                    continue
                if broker_owned(item) and item["state"] in _KEPT:
                    if (item["state"] == "undelivered" or wait["cause"] != "no_record"
                            or now >= wait["first_at"] + WINDOW_S):
                        with txn(db):
                            keep(self.ctx, item, wait, "not_sent", now)
                        self.ctx.bus.notify()
                        continue
                    # The remote catalog is populated asynchronously after restart.
                    # No first listing is not a negative listing.
                    host = item["asker"]["host"]
                    known = self.ctx.catalog.hosts().get(host) if self.ctx.catalog else None
                    if not known or known.listed_at is None:
                        continue
                if item["state"] == "undelivered" and wait.get("notice") is None \
                        and wait.get("notice_at") is not None and now >= wait["notice_at"] \
                        and item["asker"]["session_id"] not in session_flags(db):  # not while it is flagged
                    _notice_late(self.ctx, item_id, item, now)  # its question did not come back (CC-167)
                    continue
                if first and item["state"] == "delivering" and wait["next_at"] is not None \
                        and now > wait["first_at"] + WINDOW_S:
                    wait = {**wait, "first_at": now - WINDOW_S + EVERY_S}  # a start past its window: one try more
                    with txn(db):
                        waits = read_waits(db)
                        waits[item_id] = wait
                        _save(db, waits)
                if item["state"] != "delivering" or wait["next_at"] is None or wait["next_at"] > now \
                        or item_id in self._trying or wait["op"] not in SENDERS:
                    continue
                task = self.ctx.drain.carry(self._try(item_id, wait))
                self._trying[item_id] = task
                task.add_done_callback(lambda done, item_id=item_id: self._trying.pop(item_id, None))
                begun.append(item_id)
            except Exception as error:  # one answer that cannot be read is not the others'
                log_event("answer.retry_failed", target=item_id, error=type(error).__name__.lower())
        return begun

    async def _try(self, item_id: str, wait: dict) -> None:
        try:
            await SENDERS[wait["op"]](self.ctx, {"op": wait["op"], "target": item_id, "hold_id": wait["hold_id"],
                                                 "device_id": wait["device_id"], "answer_id": wait["answer_id"]})
        except asyncio.CancelledError:
            raise
        except Exception as error:  # what it left `sending` is the settle's (`executors.*.settle_cut_off`)
            log_event("answer.retry_failed", target=item_id, error=type(error).__name__.lower())
            self._failed(item_id, wait)

    def _failed(self, item_id: str, wait: dict) -> None:
        """A try that failed before it took its item out of `delivering` counts as one that sent nothing, so that
        the tries of an answer that cannot even be begun still end, and none is begun again at once."""
        try:
            with txn(self.ctx.db):
                item = get_item(self.ctx.db, item_id)
                if item is not None and item["state"] == "delivering" \
                        and holds_answer(item, wait["device_id"], wait["answer_id"]):
                    keep(self.ctx, item, wait, "not_sent", self.ctx.clock.now())
            self.ctx.bus.notify()
        except Exception as error:
            log_event("answer.retry_failed", target=item_id, error=type(error).__name__.lower())

    async def settled(self) -> None:
        """Wait for the tries at work to end: for the tests, and for the wind-down."""
        while self._trying:
            await asyncio.gather(*list(self._trying.values()), return_exceptions=True)

    async def run(self, stop: asyncio.Event) -> None:
        """`tick` every POLL_S until `stop` is set; a tick that fails is logged, and the next looks again."""
        while not stop.is_set():
            try:
                await self.tick()
            except Exception as error:
                log_event("answer.retry_failed", error=type(error).__name__.lower())
            try:
                await asyncio.wait_for(stop.wait(), POLL_S)
            except TimeoutError:
                pass
