"""The steward executor (design §4.7, §7.5, §12.4 B; contracts C1.4, C1.5, C8.5, C8.6, C11.2; UX-4): John's answer to a
steward question, typed into the steward's own conductor session by the conductor route in the steward's grammar,
`<q-id> <LETTER>`, his condition after it when he gave one (C8.6), and then settled from what the steward says and
writes.

The gate and the last look (§12.4 B step 3; the ruling self3140-11). When the answer's hold falls due its applier has
set the item `sending`, and before anything is typed the steward's files are read again, by the engine's reader, off
the event loop, so that no answer is typed to a question decided or gone meanwhile. With no files of the steward's to
read, with no reader or no directory of its name, `not_sent`; then the files' evidence of the question, read in the one
order that rule 4 reads it in too (`withdrawal.question_evidence`; the coordinator's ruling on Task 35, in 35c): its
q-id asked again by a new topic, `item_changed`, since `nix-4 A` would answer the new question; a DECISIONS.md line
that names the q-id, counted only from the question's `since` as its Questions row gives it, since q-ids start again
with each topic (the rulings carried to Tasks 26 and 35, (b)), `closed`, `Already decided: D-<n>`; a closed topic, or a
ledger that was read and lacks the question's row, `item_changed`, `Not sent: item changed`; and last a ledger that
cannot be read, which cannot say that the question is still asked, or a steward no longer ready for the app's answers,
the gate (`readers.stewards.ready`: a `text_version` of 1 or more, its own text carrying it, its topic not closed),
`not_sent`. Each refusal sends nothing. The item is then `refused`, back in its run while its question is open (C1.4),
and the engine's rule 4 closes it on the evidence that refused it.

Otherwise the answer is typed once by `executors.conductor.send`, op `answer`, into the session whose own listed
`conductor_name` names the steward (`conductor.conductor_session`), where More and Drop go, while it is the question's
own session, its asker's, which the display digest bound (§4.9), else `Not sent`, its reply to come in the steward's
chat.

Delivered is one thing, applied another (John's ruling of 2026-12-02 on J99; C8.17). The answer is delivered when its
session's own record shows one more prompt of exactly its text (`executors.conductor`'s own way), or, where no record
is read or a copy made the send, when agent-deck says that the session took the line. Delivered, the item closes
`answered`, `Answered {key} · {secs} s`, its receipt `sent`, `Sent to {steward}`, and the answer's row of `answers`
keeps, beside what its applier sent, when the send returned (`sent_at`) and the send's id (`send_id`), from which the
settle reads it (`sent_answer`). A line typed into a session in mid-turn, which its record does not show yet, is no
doubt: the send's outcome is `sent` with the code `unseen`, the answer stays `Sending {key}` on its item, `sending`,
while the conductor route reads the record for it at each tick, for ten minutes (`conductor.watch_typed`), and the
engine then writes what the record said (`settle_cut_off`): delivered, or `uncertain`. The line is never typed again.
A send whose text may have landed and that no record confirms (a timeout, a tagged line, an answer out of form, the
record silent for those ten minutes) is `uncertain`, the item `uncertain` in its run, never sent again (§4.7); one
refused before anything was typed is `refused`, `Not sent`, or C11.1's line for the conductor path while no router
copy is approved, the item `refused` in its run. The receipt goes on the answer's row and on the item only while the
answer is still in flight: one that the engine settled while it was being sent, rule 4 closing its question, keeps
that settle (`receipts.record_receipt`'s `unsettled_only`), so that nothing settles an answer twice. Each send, made or
refused, is one `steward-answer` record: the answer, the send's id, the receipt's state and code, and the signature of
the request that gave the answer, which on the router's path R1 keeps in its task log (C8.2) and which nothing else on
the steward's keeps (§12.9).

The settle (§12.4 B step 4, §7.5; UX-4), at each tick of the engine, of an answer delivered, for a day after its item
closed, by its steward's files as the engine reads them once the replies are matched (the coordinator's ruling on
Task 35, in 35c). It is the steward's own word, the only thing by which an answer counts as applied, and whenever it
comes it adds to the receipt and leaves the item's state and reason as its delivery made them: the steward's reply to
the send, as `executors.conductor.match_replies` matched it, whose receipt for the q-id stands on one of its lines
(`readers.stewards.parse_receipt`, C8.5): `applied <q-id> <letter> at <HH:MM>Z` for the letter sent is `applied`,
`✓ Applied`; then the newest DECISIONS.md line that names the q-id, counted as the last look counts it: John's label,
either relay label (C8.5), with the letter sent, `applied` with the code `recorded`, `Sent to {steward}, recorded as
{decision}`, its `D-<n>` the answer's `decision`. Its prose is never read. While neither has come nothing is shown of
it, and no clock makes a delivered answer a doubt: until the ruling of 2026-12-02 the first of §4.7's three times
did, the steward's STATUS stamped after the send, one of its ticks, the question's deadline.

What else the settle reads changes the item, since it is no doubt but a fact: `steward default`, before or after the
send, `not_applied`, the item back in its run with its `Not applied` mark, the receipt C11.2's line, or Positron's
fixed text for a Positron item (`vocab.positron_line`), and for a default stamped after the send the time-sensitive
`not-applied` notice; a worker's line, or a label no one knows, `refused`, `closed`, `Already decided: D-<n>`, the
item closed as rule 4 closes it on that line; then S2's `closed <q-id> D-<n>, nothing applied` (C8.5), refused the
same, the item resolved in the session, and where a line of John's for another letter stands beside it, `Answered at
the terminal: {key}`. A line of John's for another letter with no S2 line, a closed topic, a row that went and a q-id
asked again settle nothing of a delivered answer; registration puts a q-id asked again in the answered item's place.
An item that an earlier version left `sending` on a sent answer is delivered by the settle. The settle returns the
`not-applied` notice of a default stamped after the send, which the engine raises once the settle is written, so
that a write that fails raises nothing and the next tick's settle raises it once.

Withdrawal's rule 4 and registration's asked-again close, which read open items, meet an answer only while it is
still being sent: before agent-deck is called for it, `Not sent: item changed`; while agent-deck is called for it,
whose letter may land, they leave it `sending` (`answer_in_call`), so that its executor's own receipt settles it
first (the coordinator's ruling on Task 35c, in 40d); and once it was typed and its record does not show it yet
(`answer_typed`), `uncertain`, since the steward may have applied it, never `Not sent`.

An answer whose executor is cut off (§4.7, UX-16), by a restart, a crash or its task's cancellation, while it reads the
steward's files or while agent-deck types, would keep its item and its row of `answers` `sending` for good, since only
the executor's own write ends them. So the executor, while it runs, holds the answer as this process's (`_SENDING`), for
at most SENDING_BOUND_S on the monotonic clock (the coordinator's ruling on Task 35, in 35c), and just before the send
it keeps the send's id on the answer's row (`_link`), under which the conductor route writes the send's row of
`conductor_sends` before anything is awaited; an answer whose row the engine settled meanwhile, its executor held past
that bound, or withdrawal refused, is then typed by no one: before the send's id is kept, `_link` keeps none, and after
it, once the send has waited for the session's lock behind the sends before it, the conductor route reads the answer's
row again in the transaction that keeps the send's baseline, just before agent-deck is called, and types nothing for an
answer no longer `sending` (`_unsettled`; the review of Task 35c). While agent-deck is called for the send, within the
conductor route's own bound, the answer is its executor's still, past SENDING_BOUND_S too
(`executors.conductor.in_call`), since what it types is not yet known. At each tick, before the settle, the engine
settles each answer whose item and row are still `sending` and that no executor of this process holds
(`settle_cut_off`): first by its steward's DECISIONS.md, read as the settle reads it, a line of John's for the answer's
letter `applied`, the item answered, and a default `not_applied`, the item back in its run, its notice raised when the
send's row says the send was made before the default (the coordinator's ruling on Task 35, in 35c); and only then from
its send's row, once the conductor route has settled the row itself (`executors.conductor.settle_cut_off`, earlier in
the same tick): no id kept, or no row under it, since nothing was typed, or a send refused before typing, `Not sent`,
the item `refused` in its run; a send cut off after its baseline, which may have been typed, `uncertain`, the item
`uncertain` in its run, never sent again (§4.7); and a send made, its row `sent`, `replied` or `held` though the
executor was gone before it wrote its receipt, `sent`, with when the send returned, for the settle that follows. Each is
written as the executor writes its outcome, with the answer's `steward-answer` record, its code `cut_off`.

A narrow cost stands, which the coordinator accepted (Task 26's review): in the minute in which a steward that had none
first records its topic's `topic_since`, an answer in flight to a question asked in that minute is closed
`question_gone` by `asked_again` and the question registered afresh, so that when the steward applies the answer, rule 4
credits it to the pane on the fresh item.

Without the copy, and kept (John's J99 and J90 of 2026-12-01; the contracts' C8.17, C8.21). While no router copy allows
the conductor path, the app's answer is typed all the same, by the conductor route's own way
(`executors.conductor.own_way_carries`): the same text, the same row and record, the reply read from the session's own
record, and the settle above unchanged, by the steward's own word. And an answer of the app's of which nothing was
typed is no longer given back to be answered again: where the last look could not read the steward's files
(`steward_unread`), the catalog lists no session of the steward's that is the question's own (`no_session`), or the
send was refused before a key (its code: `not_sent`, `menu`, `working`, `turn_unsettled`, `session_stopped`,
`session_changed`), it is kept for another try (`_keep`, `redelivery.keep`), the item `delivering`; a steward that does
not take the app's answers ends the tries at once, `at_terminal`. A question that its files show decided or changed is
refused as it was. An answer from a notification is neither typed by the own way nor kept.

An answer from a notification (C7.3, C7.7) is the pseudo device's write: its executor is handed it with `ha` as its
device, under which its row of `answers`, its `steward-answer` records and its place in `_SENDING` stand, and with no
signature, since no request of a device's carried it. The item serves it with no device, so each reading here that
starts from the item's own answer takes it as a write first (`receipts.as_write`), and an answer applied closes its
item with C1.5's `Answered {key} from the {via}` (`_applied`)."""
import json
import sqlite3

from agent_inbox import redelivery
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import parse_ts, ts
from agent_inbox.context import Context
# C11.1's line for a write paused on the conductor path, without its closing period, as the conductor route's own
# messages print it, so that the two have one copy.
from agent_inbox.executors.conductor import (_PAUSED, CUT_OFF_GRACE_S, SEND_TIMEOUT_S, UNSEEN, conductor_session,
                                             in_call, send, watched)
from agent_inbox.ids import new_uuid
from agent_inbox.lifecycle import close
from agent_inbox.logrule import log_event
from agent_inbox.readers.stewards import Decision, StewardFiles, ready
from agent_inbox.receipts import (HA_DEVICE, as_write, holds_answer, line_receipt, new_receipt, record_receipt,
                                  with_receipt)
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape import escapes
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import RECEIPTS, SENT_UNTITLED, VIA_WORDS, line, positron_line
# Rule 4's reading of a steward's files, taken from its own module so that the last look, the settle and rule 4 read a
# question's evidence in one order (`question_evidence`).
from agent_inbox.withdrawal import decision_outcome, question_evidence, reply_receipt, send_reply

ZONE = "America/Los_Angeles"  # the global constraints' zone of composed times, for a settle given no context's zone
# The longest that an executor at work holds its answer as this process's: agent-deck's own bound and the grace for its
# kill, and a minute for the last look's read and the session's identity (the coordinator's ruling on Task 35, in 35c).
# A send that waited for its session's lock may be called later than that, and while agent-deck is called for it the
# conductor route's own bound holds the answer (`executors.conductor.in_call`; the review of Task 35c).
SENDING_BOUND_S = SEND_TIMEOUT_S + CUT_OFF_GRACE_S + 60.0
# The states of a send's row in which the send was made, its text typed and agent-deck's answer `sent`: `replied` once
# its reply is matched, `held` once the copy held its poll, and `gone` once its session left its host with no reply
# matched (CC-185); as `sent` itself, the answer was sent.
_MADE = {"replied": "sent", "held": "sent", "gone": "sent"}
# An answer's row of `answers` once its text was delivered: `sent`, and `applied` once the steward said so, which
# the settle reads again while no line of DECISIONS.md is known for it (`sent_answer`, `settle`).
_DELIVERED = ("sent", "applied")

# The answers that an executor of this process is sending (`send_steward_answer`), by device and answer id, each with
# when its executor began on the monotonic clock, from its start to its end, however it ends: the engine's settle of a
# cut-off answer passes each of them over for SENDING_BOUND_S (`_at_work`). None outlives the process, so that after a
# restart every answer still `sending` is settled from its send's row (`settle_cut_off`).
_SENDING: dict[tuple[str, str], float] = {}


def answer_text(q_id: str, letter: str, condition: str | None) -> str:
    """What the conductor route types for an answer to the steward's question `q_id` (C8.6): `<q-id> <LETTER>`, and
    with a condition `<q-id> <LETTER> <condition>`, the condition on one line as the answer call took it."""
    return f"{q_id} {letter}" if condition is None else f"{q_id} {letter} {condition}"


async def send_steward_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """Carry `answer`, the app's answer to the steward question `item` as its applier hands it over (`answer_id`,
    `device_id`, `choice`, `condition`, and where it has them its hold's `hold_id` and the request's `signature`), to
    the steward once its files allow it (`_last_look`), and return the receipt that the answer then has: `sent`,
    delivered, the item answered; `sending` still, its line typed and not yet in its session's record; `uncertain`;
    `retrying` or `undelivered` for one kept (C8.21); or `refused`, `closed`, `item_changed`, `not_sent` or
    `router_drift`. The receipt is written as the module's docstring says, and an answer that the engine or withdrawal
    settled meanwhile keeps that settle, whose receipt is returned, nothing typed when the settle came before
    agent-deck was called for it (`_link`, `_unsettled`). While it runs the answer is this process's (`_SENDING`), which
    the engine's settle of a cut-off answer passes over for SENDING_BOUND_S, and while agent-deck is called for it
    beyond that (`executors.conductor.in_call`). `item` may be one the store does not hold, which nothing then
    writes."""
    sending = (answer["device_id"], answer["answer_id"])
    _SENDING[sending] = ctx.clock.monotonic()
    try:
        return await _send_answer(ctx, item, answer)
    finally:  # however it ends: an answer that it left `sending` is the engine's to settle (`settle_cut_off`)
        _SENDING.pop(sending, None)


async def _send_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """`send_steward_answer`'s work: the last look, and then the send, its id kept on the answer's row before it is
    made (`_link`), and the outcome written."""
    steward, q_id = item["native"]["steward"], item["native"]["q_id"]
    files = None if ctx.sources is None else (await ctx.sources.stewards()).get(steward)
    now = ctx.clock.now()
    refused = _last_look(_seen(item, now), files, now)
    if refused is not None:
        code, args = refused
        # Nothing was typed, and nothing says the question changed: the answer is John's still (C8.21). Files that
        # could not be read are read again at the next try; a steward that does not take the app's answers is one
        # to answer at its terminal, which no waiting mends.
        unread = files is None or files.ledger is None
        kept = _keep(ctx, item["id"], answer, _UNREAD if unread else _AT_TERMINAL, now) if code == "not_sent" else None
        if kept is not None:
            return kept
        return _write(ctx, item["id"], answer, line_receipt("refused", code, now, ctx.cfg.tz, **args), "refused", now)
    session = conductor_session(ctx, steward)
    if session is None or session.id != item["asker"]["session_id"]:  # the question's own session, which its digest
        # bound (§4.9), or nothing is typed (the coordinator's ruling on Task 35c, in 40d, carried to the final wave)
        log_event("steward.no_session", target=item["id"], found=session is not None)
        kept = _keep(ctx, item["id"], answer, _NO_SESSION, now)
        if kept is not None:
            return kept
        return _write(ctx, item["id"], answer, line_receipt("refused", "not_sent", now, ctx.cfg.tz), "refused", now)
    send_id = _link(ctx.db, answer)  # nothing is awaited from here to the send's own row
    if send_id is None:  # settled meanwhile, by the engine past its executor's bound or by withdrawal: nothing is typed
        log_event("steward.settled_elsewhere", target=item["id"], answer=answer["answer_id"])
        return _kept(ctx.db, answer)
    # the answer read again just before agent-deck is called, after the wait for the session's lock: one settled
    # meanwhile is refused `not_sent`, nothing typed, and keeps that settle (`_write`)
    sent = await send(ctx, session, answer_text(q_id, answer["choice"], answer["condition"]),
                      chat_id=f"chat:{session.id}", op="answer", item_id=item["id"], device_id=answer["device_id"],
                      hold_id=answer.get("hold_id"), send_id=send_id, wanted=lambda db: _unsettled(db, answer),
                      conductor=steward)
    now = ctx.clock.now()
    if sent["state"] == "refused" and sent["code"] != "router_drift":  # nothing was typed: the answer is John's still
        kept = _keep(ctx, item["id"], answer, sent["code"] or "not_sent", now, send_id=sent["send_id"])
        if kept is not None:
            return kept
    if sent["state"] == "sent" and sent["code"] == UNSEEN:
        # Typed, and not in the session's record yet: the answer stays `Sending` while the record is read for it
        # (`conductor.watch_typed`), and the engine writes what the record then says (`settle_cut_off`).
        return _watching(ctx, item["id"], answer, now, sent["send_id"])
    if sent["state"] == "sent":
        return _write_delivered(ctx, item, answer, now, now, send_id=sent["send_id"])
    receipt, state = _send_receipt(sent["state"], sent["code"], now, ctx.cfg.tz)
    return _write(ctx, item["id"], answer, receipt, state, now, send_id=sent["send_id"])


def _watching(ctx: Context, item_id: str, answer: dict, now: float, send_id: str) -> dict:
    """The `steward-answer` record of a send that typed the answer and whose text the session's record does not
    show yet, its state `sending` and its code UNSEEN; nothing of the item or of the answer's row is changed, which
    read `Sending {key}` as the applier left them. The receipt that the row holds is returned."""
    with txn(ctx.db):
        append_audit(ctx.db, audit_body("steward-answer", now, request_sig=answer.get("signature"),
                                        device_id=answer["device_id"], answer_id=answer["answer_id"], target=item_id,
                                        send_id=send_id, state="sending", code=UNSEEN), now)
        kept = _kept(ctx.db, answer)
    return kept if kept is not None else line_receipt("sending", None, now, ctx.cfg.tz, key=answer["choice"])


def sent_receipt(item: dict, now: float, tz: str, decision: str | None = None) -> dict:
    """C11.2's receipt of an answer that was delivered to the steward of `item`: `sent`, `Sent to {steward}`; and with
    `decision`, the `D-<n>` of the steward's own line for it, `applied`, its code `recorded`, `Sent to {steward},
    recorded as {decision}`. A Positron item's names no steward (`vocab.SENT_UNTITLED`; C1.6)."""
    key = ("sent", None) if decision is None else ("applied", "recorded")
    template = SENT_UNTITLED[key] if item["positron"] else RECEIPTS[key]
    return new_receipt(key[0], key[1], line(template, tz, steward=item["native"]["steward"], decision=decision), now)


def _closed_answered(item: dict, answer: dict, now: float, tz: str, reach: dict | None) -> dict:
    """`item` closed `answered` by `answer`: `Answered {key} · {secs} s` counted from the tap (`given_at`), else from
    the send (`sent_at`), or for a write of the pseudo device's, an answer from a notification, C1.5's `Answered {key}
    from the {via}`, the iPhone or the Watch by the write's `path`, its via (`receipts.as_write`), as rule 4 credits
    one (`withdrawal._credited`). An item that is answered already is returned as it stands: its delivery closed it
    (`_delivered`), and the steward's word, which comes later, changes neither its reason nor its time."""
    if item["state"] == "answered":
        return item
    if answer.get("device_id") == HA_DEVICE:
        return close(item, "answered", "answered", now, tz, variant=1, key=answer["choice"],
                     via=VIA_WORDS.get(answer["path"], answer["path"]), reach=reach)
    given = answer.get("given_at")
    begun = answer["sent_at"] if given is None else parse_ts(given)
    return close(item, "answered", "answered", now, tz, key=answer["choice"], secs=max(0, round(now - begun)),
                 reach=reach)


def _delivered(item: dict, answer: dict, now: float, tz: str, reach: dict | None
               ) -> tuple[str, dict, tuple[str, dict] | None]:
    """The answer delivered (John's ruling of 2026-12-02 on J99): its session's own record shows the line, or
    agent-deck said that the session took it where no record is read. John is done with the question: the item is
    `answered` (`_closed_answered`), and the receipt is `sent`, `Sent to {steward}`. Whether the steward applied it
    is another thing, which only its own word says (`settle`), whenever it comes."""
    return _settled(item, _closed_answered(item, answer, now, tz, reach), sent_receipt(item, now, tz), None)


def _write_delivered(ctx: Context, item: dict, answer: dict, sent_at: float, now: float, *,
                     send_id: str | None, recorded: str | None = None) -> dict:
    """`_write` for an answer that was delivered at `sent_at` (`_delivered`): the item as the store holds it now,
    else `item` itself, closed `answered` while it still holds the answer in `sending`, with the receipt and the
    send's record; the receipt that the answer's row then holds returned."""
    stored = get_item(ctx.db, item["id"]) or item
    held = stored["answer"]
    write = {**({} if held is None else as_write(held)), **answer, "sent_at": sent_at}
    _, fields, _ = _delivered(stored, write, now, ctx.cfg.tz,
                              escapes.reach(ctx.db, ctx.catalog, stored["asker"]["session_id"]))
    kept = _write(ctx, item["id"], answer, fields["answer"]["receipt"], None, now, send_id=send_id, sent_at=sent_at,
                  recorded=recorded, fields=fields)
    if stored["state"] == "sending" and ctx.holds is not None:
        # The question closed here, by no tick of the engine's: a More's or a Drop's hold still pending on it
        # drops as the engine's listeners would drop it, a plain `Not sent`.
        ctx.holds.drop_for_target(item["id"], None, now)
    return kept


# C8.21's causes of the steward executor's own, for an answer that it could not type: the steward's files, which
# its last look could not read or which do not yet say that the steward takes the app's answers; and its session,
# which the catalog does not list, or lists as another than the question's own.
_UNREAD, _NO_SESSION, _AT_TERMINAL = "steward_unread", "no_session", "at_terminal"


def _keep(ctx: Context, item_id: str, answer: dict, cause: str, now: float, *,
          send_id: str | None = None) -> dict | None:
    """Keep the app's `answer`, of which nothing was typed, for another try (`redelivery.keep`; C8.21; John's J90,
    which J99 asks for a steward's question too), for `cause`: the item `delivering`, out of the stream, the
    receipt `retrying`, and the `steward-answer` record of the try, its state and code the receipt's; the receipt
    returned. None, with nothing written, for an answer that is not kept: one from a notification, which is not
    held and is refused as it was (C7.3), and one whose item no longer holds it in `sending`, which the engine
    settled meanwhile and whose settle stands (`_write`)."""
    device_id, answer_id, db = answer["device_id"], answer["answer_id"], ctx.db
    if device_id == HA_DEVICE:
        return None
    with txn(db):
        stored = get_item(db, item_id)
        if stored is None or stored["state"] != "sending" or not holds_answer(stored, device_id, answer_id):
            return None
        receipt = redelivery.keep(ctx, stored, answer, cause, now)
        append_audit(db, audit_body("steward-answer", now, request_sig=answer.get("signature"), device_id=device_id,
                                    answer_id=answer_id, target=item_id, send_id=send_id, state=receipt["state"],
                                    code=cause), now)
    ctx.bus.notify()
    return receipt


def _link(db: sqlite3.Connection, answer: dict) -> str | None:
    """A new id for the send of `answer`, kept on the answer's row of `answers` (`send_id` in its payload) while the
    row is `sending`, in a transaction of its own, just before the conductor route writes the send's row under it with
    nothing awaited between: the row from which an answer whose executor is cut off is settled (`settle_cut_off`).
    Kept with no row under it, the send was never begun. None, keeping nothing, for an answer no longer to be sent
    (`_unsettled`), which the engine settled while its executor was held past SENDING_BOUND_S, or withdrawal refused:
    nothing is typed then. An answer the store has no row of keeps its id nowhere, and is sent."""
    send_id = new_uuid()
    with txn(db):
        if not _unsettled(db, answer):
            return None
        db.execute("UPDATE answers SET payload = json_set(payload, '$.send_id', ?) WHERE device_id = ? AND "
                   "answer_id = ? AND state = 'sending'", (send_id, answer["device_id"], answer["answer_id"]))
    return send_id


def _unsettled(db: sqlite3.Connection, answer: dict) -> bool:
    """Whether `answer` is still to be sent, read in the caller's transaction: its row of `answers` still `sending`,
    or the store has no row of it. `_link` reads it before the send's id is kept, and the conductor route again just
    before agent-deck is called, after the wait for the session's lock (`send`'s `wanted`), so that an answer that the
    engine or withdrawal settled meanwhile is typed by no one (the review of Task 35c)."""
    row = db.execute("SELECT state FROM answers WHERE device_id = ? AND answer_id = ?",
                     (answer["device_id"], answer["answer_id"])).fetchone()
    return row is None or row["state"] == "sending"


def answer_in_call(ctx: Context, item: dict) -> bool:
    """Whether agent-deck is called now, in this process, for the send of the app's answer that the steward question
    `item` holds in `sending`, the send's id kept on the answer's row (`_link`; `executors.conductor.in_call`): what it
    types is not yet known, and its letter may land, so that rule 4's item_changed close and registration's asked-again
    close leave the answer `sending`, for its executor's own receipt to settle first (the coordinator's ruling on Task
    35c, in 40d)."""
    answer = item["answer"]
    if answer is None or item["state"] != "sending":
        return False
    linked = _linked_send(ctx, as_write(answer))
    return linked is not None and linked[2]


def answer_typed(ctx: Context, item: dict) -> bool:
    """Whether the app's answer that the steward question `item` holds in `sending` was typed already, or may have
    been: its linked send's row has left `sending` otherwise than refused. Such is an answer whose line the
    session's record does not show yet (`_watching`), `Sending` still on the item, which a close of its question
    must not call `Not sent` (`withdrawal.Withdrawal._refused_in_sending`)."""
    answer = item["answer"]
    if answer is None or item["state"] != "sending":
        return False
    linked = _linked_send(ctx, as_write(answer))
    if linked is None or linked[1] is None:
        return False
    row = ctx.db.execute("SELECT state FROM conductor_sends WHERE send_id = ? AND item_id = ? AND op = 'answer'",
                         (linked[1], item["id"])).fetchone()
    return row is not None and row["state"] not in ("sending", "refused")


def _linked_send(ctx: Context, answer: dict) -> tuple[sqlite3.Row, str | None, bool] | None:
    """The one reading of an answer's linked send, which `answer_in_call` and `settle_cut_off` share, so that the two
    never part on whether an answer is in a call, `answer` as a write names it (`receipts.as_write`): its row of
    `answers` while it is `sending`, the id of the send that `_link` kept on it, None before one was kept, and whether
    agent-deck is called for that send in this process now (`executors.conductor.in_call`). None for an answer whose
    row is not `sending`, or that the store has no row of."""
    row = ctx.db.execute("SELECT state, payload, signature FROM answers WHERE device_id = ? AND answer_id = ? AND "
                         "op = 'answer'", (answer["device_id"], answer["answer_id"])).fetchone()
    if row is None or row["state"] != "sending":
        return None
    send_id = json.loads(row["payload"]).get("send_id")
    return row, send_id, send_id is not None and in_call(ctx, send_id)


def _kept(db: sqlite3.Connection, answer: dict) -> dict | None:
    """The receipt that the answer's row of `answers` holds; None for an answer the store has no row of."""
    kept = db.execute("SELECT receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                      (answer["device_id"], answer["answer_id"])).fetchone()
    return None if kept is None else json.loads(kept["receipt"])


def _at_work(ctx: Context, answer: dict) -> bool:
    """Whether an executor of this process still sends `answer` (`_SENDING`), begun no more than SENDING_BOUND_S ago on
    the monotonic clock: one held longer is the engine's to settle, as a cut-off one is, unless agent-deck is called
    for its send (`settle_cut_off`)."""
    begun = _SENDING.get((answer["device_id"], answer["answer_id"]))
    return begun is not None and ctx.clock.monotonic() - begun <= SENDING_BOUND_S


def _seen(item: dict, now: float) -> dict:
    """`item`, or a copy first seen `now` for one that has no `since`, as an item the store has never held has none:
    its question's DECISIONS.md lines are counted from its row's `since` read against when the gateway first saw it."""
    return item if item["since"] is not None else {**item, "since": ts(now)}


def _last_look(item: dict, files: StewardFiles | None, now: float) -> tuple[str, dict] | None:
    """Why the answer to `item` may not be typed now, by its steward's `files` (see the module's docstring), as C11.2's
    code of the refusal and the arguments of its line; None when the question is still open to the app's answer. The
    files' evidence is read in rule 4's order (`question_evidence`)."""
    if files is None:
        return "not_sent", {}
    found = question_evidence(item, files, now)
    if found is not None:
        evidence, decided = found
        return ("closed", {"decision": f"D-{decided.n}"}) if evidence == "decided" else ("item_changed", {})
    if files.ledger is None or not ready(files.state):
        return "not_sent", {}
    return None


def _send_receipt(state: str, code: str | None, now: float, tz: str) -> tuple[dict, str]:
    """The receipt of a send that `executors.conductor.send` ended `state` with `code` otherwise than delivered
    (`_write_delivered`), and the item's state after it: `refused` before anything was typed, `Not sent`, or for no
    approved copy C11.1's line for the conductor path, which is C11.2's for the router's; and `uncertain` otherwise,
    the text perhaps typed and its session's record not showing it."""
    if state == "refused":
        if code == "router_drift":
            return new_receipt("refused", "router_drift", _PAUSED, now), "refused"
        return line_receipt("refused", "not_sent", now, tz), "refused"
    return line_receipt("uncertain", None, now, tz), "uncertain"


def _write(ctx: Context, item_id: str, answer: dict, receipt: dict, state: str | None, now: float, *,
           send_id: str | None = None, sent_at: float | None = None, recorded: str | None = None,
           fields: dict | None = None) -> dict:
    """In one transaction: `receipt` on the answer's row of `answers` and on the item, `state` the item's, or with
    `fields` the item's new fields as the settle makes them, while the item still holds the answer in `sending` and the
    row is unsettled, with when a send returned, `sent_at`, else `now`, and its id for one that was sent; the
    `steward-answer` record of the send, made or refused, its code `recorded` when given, else the receipt's; and the
    receipt that the answer's row then holds returned, `receipt` itself for an answer the store has no row of. An item
    that the engine settled meanwhile keeps its state and its receipt."""
    device_id, answer_id, db = answer["device_id"], answer["answer_id"], ctx.db
    with txn(db):
        stored = get_item(db, item_id)
        if stored is not None and stored["state"] == "sending" and holds_answer(stored, device_id, answer_id):
            out = ({**stored, **fields} if fields is not None else stored if state is None
                   else close(stored, state, state, now, ctx.cfg.tz,
                              reach=escapes.reach(db, ctx.catalog, stored["asker"]["session_id"])))
            put_item(db, with_receipt(out, device_id, answer_id, receipt), now, ctx.tag_key)
        elif stored is not None:
            log_event("steward.settled_elsewhere", target=item_id, answer=answer_id)
        record_receipt(db, device_id, answer_id, receipt, unsettled_only=True)
        if receipt["state"] == "sent":
            db.execute("UPDATE answers SET payload = json_set(payload, '$.sent_at', ?, '$.send_id', ?) "
                       "WHERE device_id = ? AND answer_id = ? AND state = 'sent'",
                       (ts(now if sent_at is None else sent_at), send_id, device_id, answer_id))
        append_audit(db, audit_body("steward-answer", now, request_sig=answer.get("signature"), device_id=device_id,
                                    answer_id=answer_id, target=item_id, send_id=send_id, state=receipt["state"],
                                    code=recorded or receipt["code"]), now)
        kept = _kept(db, answer)
    return receipt if kept is None else kept


def sent_answer(db: sqlite3.Connection, item: dict) -> tuple[dict, str | None] | None:
    """The app's answer that the steward question `item` holds, once it was delivered, its row of `answers` reading
    `sent`, or `applied` by the steward's reply alone, no line of DECISIONS.md known for it yet: the item's answer
    as a write names it (`receipts.as_write`), under whose device its row
    stands, the pseudo device for one from a notification, with when the send returned (`sent_at`, Unix seconds), the
    send's id (`send_id`), as `send_steward_answer` kept them, and the state of the send's row of `conductor_sends`
    (`send_state`: `sent` while its turn runs, `replied` or `held` once it has completed, `gone` once its session
    left its host with no reply matched); and the text of the
    steward's reply to the send, once `executors.conductor.match_replies` has matched one into the steward's chat, else
    None. None for an item that holds no answer, for an answer still being sent, or whose send ended otherwise, and
    for one applied with no send of its own on its row; one whose executor was cut off, and one whose typed line its
    session's record does not show yet, is `settle_cut_off`'s."""
    answer = item["answer"]
    if answer is None:
        return None
    answer = as_write(answer)
    row = db.execute("SELECT state, payload FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'answer'",
                     (answer["device_id"], answer["answer_id"])).fetchone()
    if row is None or row["state"] not in _DELIVERED:
        return None
    payload = json.loads(row["payload"])
    if payload.get("send_id") is None or payload.get("sent_at") is None:  # applied with no send of its own read
        return None
    send_state, reply = send_reply(db, payload["send_id"])
    return ({**answer, "sent_at": parse_ts(payload["sent_at"]), "send_id": payload["send_id"],
             "send_state": send_state}, reply)


def settle_cut_off(ctx: Context, item: dict, files: StewardFiles | None, now: float
                   ) -> tuple[str, tuple[str, dict] | None] | None:
    """Settle at `now` the app's answer that the steward question `item` holds, `sending` with its row of `answers`,
    when no executor of this process holds it (`_at_work`), its executor cut off, or returned with its line typed
    and not yet in its session's record (`_watching`); and return the state of the receipt
    that the answer's row then holds, and the `not-applied` notice for the engine to raise, or None for none.

    First by its steward's `files`, the engine's read of them, None for a steward the read lacks, when they hold a
    line that settles it as the settle reads one (`settle`): John's line for the answer's letter, `applied`, the item
    answered; a default, `not_applied`, the item back in its run, its notice returned when the send's row says the
    send was made before the default was stamped (the coordinator's ruling on Task 35, in 35c). Only then by its send's
    row of `conductor_sends`, the one whose id the executor kept on the answer's row (`_link`): no id kept, or no row
    under it, or a row `refused`, is `Not sent`, the item `refused` in its run; a row `uncertain`, a watched one's
    after its ten minutes among them, is `uncertain`, the item `uncertain` in its run; and a row whose send was made,
    `sent`, `replied`, `held` or `gone`, is delivered, `sent`, with the time the row says the send returned, the item
    answered (`_write_delivered`), unless the row is still watched, its record not yet showing the line, which
    leaves everything as it is, `Sending`. Each is written as the executor writes its own outcome (`_write`), its
    `steward-answer` record's code `cut_off`, or `watched` for a send that was watched. None, writing nothing: for
    an item that holds no answer, an answer that an executor of this process still holds, one whose row
    of `answers` is not `sending`, one whose send agent-deck is called for in this process within the conductor
    route's own bound, past the executor's (`executors.conductor.in_call`), since what it types is not yet known (the
    review of Task 35c), and one that no line settles whose send's row is still `sending`, which the conductor route
    settles first (`executors.conductor.settle_cut_off`). An answer settled here while its send still waits for the
    session's lock is typed by no one: the conductor route reads it again just before agent-deck is called
    (`_unsettled`)."""
    own, db = item["answer"], ctx.db
    answer = None if own is None else as_write(own)  # as its executor was handed it: the pseudo device's, or its own
    if answer is None or _at_work(ctx, answer):
        return None
    linked = _linked_send(ctx, answer)
    if linked is None:
        return None
    row, send_id, calling = linked
    if calling:  # agent-deck is called for it: what it types is the send's
        return None
    send_row = None if send_id is None else db.execute(
        "SELECT state, sent_at, baseline FROM conductor_sends WHERE send_id = ? AND item_id = ? AND op = 'answer'",
        (send_id, item["id"])).fetchone()
    watch = None if send_row is None else watched(send_row["baseline"])
    given = {"device_id": answer["device_id"], "answer_id": answer["answer_id"],
             "signature": None if row["signature"] is None else json.loads(row["signature"])}
    linked = {"send_id": None if send_row is None else send_id,
              "sent_at": None if send_row is None else send_row["sent_at"]}
    settled = None if files is None else _by_line(item, answer, files, linked["sent_at"], now, ctx.cfg.tz,
                                                  escapes.reach(db, ctx.catalog, item["asker"]["session_id"]))
    if settled is not None:
        state, fields, notice = settled
        log_event("steward.cut_off", target=item["id"], answer=answer["answer_id"], state=state)
        receipt = fields["answer"]["receipt"]
        kept = _write(ctx, item["id"], given, receipt, None, now, recorded="cut_off", fields=fields, **linked)
        return kept["state"], notice if kept == receipt else None
    if send_row is not None and send_row["state"] == "sending":
        return None
    made = "refused" if send_row is None else _MADE.get(send_row["state"], send_row["state"])
    if made == "sent" and watch is not None and watch.get("seen") is None:
        return None  # typed, and its session's record is still read for it (`conductor.watch_typed`): `Sending`
    recorded = "cut_off" if watch is None else "watched"
    log_event("steward.cut_off", target=item["id"], answer=answer["answer_id"], state=made, watched=watch is not None)
    if made == "sent":
        kept = _write_delivered(ctx, item, given, now if linked["sent_at"] is None else linked["sent_at"], now,
                                send_id=linked["send_id"], recorded=recorded)
        return kept["state"], None
    receipt, state = _send_receipt(made, None, now, ctx.cfg.tz)
    kept = _write(ctx, item["id"], given, receipt, state, now, recorded=recorded, **linked)
    return kept["state"], None


def _by_line(item: dict, answer: dict, files: StewardFiles, sent_at: float | None, now: float, tz: str,
             reach: dict | None) -> tuple[str, dict, tuple[str, dict] | None] | None:
    """What a DECISIONS.md line makes of a cut-off answer before its send's row is read (`settle_cut_off`), as the
    settle reads the line: John's line for its letter `applied`, a default `not_applied`, its notice when `sent_at`,
    when the send's row says the send returned, is before the default's stamp; None for any other line, or none. The
    answer's seconds count from its tap, else from `sent_at`, else from `now`. `reach` is `lifecycle.close`'s."""
    item = _seen(item, now)
    found = question_evidence(item, files, now)
    if found is None or found[0] != "decided":
        return None
    decided, choice = found[1], answer["choice"]
    if decided.who_kind == "john" and decided.letter == choice:
        return _applied(item, {**answer, "sent_at": now if sent_at is None else sent_at}, decided, now, tz, reach)
    if decided.who_kind == "default":
        late = sent_at is not None and decided.at > sent_at
        return _not_applied(item, choice, decided, now, tz, reach, notice=_notice(item, choice) if late else None)
    return None


def _notice(item: dict, choice: str) -> tuple[str, dict]:
    """The `not-applied` notice of a default that won over the answer `choice` to `item` after it was sent, as the
    context's `raise_notice` takes it (UX-4)."""
    return "not-applied", {"q_id": item["native"]["q_id"], "key": choice}


def settle(item: dict, answer: dict, files: StewardFiles, reply: str | None, now: float, *, tz: str = ZONE,
           reach: dict | None = None) -> tuple[str, dict, tuple[str, dict] | None] | None:
    """What settles `answer`, the app's answer to the steward question `item`, delivered, at `now` (see the module's
    docstring; nothing here makes it a doubt): the receipt's state; the item's new fields, its `state`, `stream` and
    `reason`, and its `answer` with
    the receipt and the steward's `decision`, its `D-<n>` where one is known; and the `not-applied` notice of a default
    stamped after the send, for the engine to raise once the settle is written, else None (the coordinator's ruling on
    Task 35, in 35c). None while nothing settles it yet, a line of John's for another letter with no S2 line among
    it. An item still `sending`, as an earlier version left a sent answer's, is delivered when nothing else settles
    it.
    `answer` is the answer as the engine reads it (`sent_answer`): its `choice`, `sent_at`, when its send returned, in
    Unix seconds, `send_state`, its send's row's state, and `given_at`, the tap, from which `Answered {key} · {secs} s`
    counts, else from the send. `reply` is the steward's matched reply to the send, None for none yet; `files` its
    steward's files, as the engine read them once the replies were matched. `tz` is the zone of the context
    (`ctx.cfg.tz`) in which a reason's time prints, and `reach` `lifecycle.close`'s for the item's session, the
    engine's tick's. The files' evidence is read in rule 4's order (`question_evidence`): a q-id asked again settles
    nothing but by the reply's receipt."""
    item = _seen(item, now)
    q_id, choice = item["native"]["q_id"], answer["choice"]
    found = question_evidence(item, files, now)
    decided = found[1] if found is not None and found[0] == "decided" else None
    said = reply_receipt(reply, q_id)
    if said is not None and said[0] == "applied" and said[2] == choice:
        johns = decided is not None and decided.who_kind == "john" and decided.letter == choice
        return _applied(item, answer, decided if johns else None, now, tz, reach)
    if found is not None and found[0] == "asked_again":
        return None
    if decided is not None:
        if decided.who_kind == "john" and decided.letter == choice:
            return _applied(item, answer, decided, now, tz, reach)
        if decided.who_kind == "john":
            # Another letter, written in the pane. Still being sent, it is rule 4's. Delivered, only the steward's
            # own S2 line says that nothing of the answer was applied, and closes the item as rule 4 would have.
            if item["state"] != "answered" or said is None or said[0] != "closed":
                return None
            state, code, variant, args = decision_outcome(decided, item)
            return _settled(item, close(item, state, code, now, tz, variant=variant, reach=reach, **args),
                            line_receipt("refused", "closed", now, tz, decision=said[3]), said[3])
        if decided.who_kind == "default":
            late = decided.at > answer["sent_at"]
            return _not_applied(item, choice, decided, now, tz, reach,
                                notice=_notice(item, choice) if late else None)
        state, code, variant, args = decision_outcome(decided, item)
        return _settled(item, close(item, state, code, now, tz, variant=variant, reach=reach, **args),
                        line_receipt("refused", "closed", now, tz, decision=f"D-{decided.n}"), f"D-{decided.n}")
    if said is not None and said[0] == "closed":
        return _settled(item, close(item, "resolved_elsewhere", "resolved_in_session", now, tz, reach=reach),
                        line_receipt("refused", "closed", now, tz, decision=said[3]), said[3])
    if item["state"] == "sending":  # sent, and its item never closed, as an earlier version left it: delivered
        return _delivered(item, answer, now, tz, reach)
    return None


def _applied(item: dict, answer: dict, decided: Decision | None, now: float, tz: str, reach: dict | None
             ) -> tuple[str, dict, tuple[str, dict] | None]:
    """The answer applied, by the steward's own word: the item answered (`_closed_answered`), as its delivery left
    it where that closed it already; and the receipt `applied`: with the line of DECISIONS.md that recorded it,
    `decided`, `Sent to {steward}, recorded as {decision}`, that `D-<n>` the answer's decision; with the reply's
    own `applied` line alone, no line of the file known yet, `✓ Applied`."""
    closed = _closed_answered(item, answer, now, tz, reach)
    if decided is None:
        return _settled(item, closed, line_receipt("applied", None, now, tz), None)
    return _settled(item, closed, sent_receipt(item, now, tz, f"D-{decided.n}"), f"D-{decided.n}")


def _not_applied(item: dict, choice: str, decided: Decision, now: float, tz: str, reach: dict | None, *,
                 notice: tuple[str, dict] | None = None) -> tuple[str, dict, tuple[str, dict] | None]:
    """The steward's default applied in place of the answer: the item back in its run, `not_applied`, with C1.5's
    reason, and the receipt C11.2's line, the default's words cleaned as `lifecycle.close` cleans them, or for a
    Positron item, whose default is never quoted, its fixed text (the coordinator's ruling on Task 24); with `notice`,
    the `not-applied` notice of a default that won after the send."""
    _, _, _, args = decision_outcome(decided, item)  # a default's words and its UTC HH:MM, as rule 4 quotes them
    if item["positron"]:
        text = positron_line("not_applied", tz, hhmm=args["hhmm"], key=choice)
    else:
        text = line(RECEIPTS[("not_applied", None)], tz, hhmm=args["hhmm"], key=choice,
                    default=sanitize(strip_ansi(args["default"])))
    return _settled(item, close(item, "not_applied", "not_applied", now, tz, key=choice, reach=reach, **args),
                    new_receipt("not_applied", None, text, now), f"D-{decided.n}", notice)


def _settled(item: dict, closed: dict, receipt: dict, decision: str | None, notice: tuple[str, dict] | None = None
             ) -> tuple[str, dict, tuple[str, dict] | None]:
    """The receipt's state, the item's new fields and the notice, as `settle` returns them: `closed`'s state, stream,
    reason and escapes, and the item's answer with `receipt` and `decision`, the decision it had where none is
    known."""
    answer = item["answer"] or {}
    fields = {"state": closed["state"], "stream": closed["stream"], "reason": closed["reason"],
              "escapes": closed["escapes"],
              "answer": {**answer, "receipt": receipt, "decision": answer.get("decision") if decision is None
                         else decision}}
    return receipt["state"], fields, notice
