"""The declared executor (design §4.4, §12.4 E; contracts C1.4, C1.5, C3.1, C8.6, C8.12's "The answer", C11.2; G-20;
the coordinator's ruling 5 of phase 2D): John's answer to a declared poll, an `ask:` item, typed into the session that
asked it by the direct route (`executors.conductor.send`, op `answer`): the label of the option he chose, exactly as
the item serves it and nothing with it, once, and only while its question still stands.

When the answer's hold falls due, or at once for an answer from a notification, which is not held (C7.3), its applier
has set the item `sending`. The session is the catalog's row of the item's asker; with none, nothing is sent,
`not_sent`. The send then waits for the session's lock, which every executor shares, and under it, once the session
is read again in the catalog (C8.6: listed, not stopped, not in error) and before its identity and its baseline are
taken, the question is read again (`send`'s `before`), the first of these deciding:

- **The declaration has ended meanwhile**, the session having asked again while the answer waited: the response
  changed, `changed`.
- **John has answered in his own words** (`declared.johns_words`, the tick's own test; the coordinator's ruling 3 on
  the plan): a message of his to the session was sent since the question, between the tick that would have closed
  the item and this send. Nothing is typed, and the answer ends as the hold that the tick's close drops (C8.12): its
  receipt `dropped`, `resolved`, `Not sent: ` and the winner's line (`Holds.resolved_line`); the item `answered`,
  `answered_text`, at the send of his message, which is its winner; its declaration ended with that winner.
- **The response that asked** is read by the tick's own reading (`declared.stands`), whatever the 10 s pace, so that
  there is one reading of "the response stands": `session output` by the version kept, and unless that is
  `unchanged` one `question` read, also for a session whose output carries no version, a Pi session's, which the
  tick alone may take as standing by its time and its content (`shortcut` false; C8.12's step 2). It stands: the
  send goes on. The session has moved on: `changed`. A read that proves nothing, a `held` or a failed one among
  them, or a context with no sources: `not_sent` (C1.8: positive evidence only).

The outcome is written in one transaction, on the item while it still holds the answer in `sending` and on the
answer's row of `answers` while that is unsettled, as the steward executor writes its own, by C8.12's table:

| `send`'s result | Receipt | Item |
|---|---|---|
| `sent`, no code | `recorded` | `answered`, reason `answered`; its declaration ended |
| `sent`, `queued` | `uncertain` | `uncertain` |
| `refused`, `changed` | `refused`, `changed` | `refused`, out of the stream, reason `refused`; its declaration ended |
| `refused`, any other code | `retrying`, its cause | `delivering`, kept for another try; its declaration stands |
| `uncertain` | `uncertain` | `uncertain` |

Nothing typed, the answer is John's still (John's J90 and J111): it is kept and tried again by the gateway itself
(`_keep`, `redelivery.keep`), each try this whole path, the question read anew; an answer from a notification, which
is not held, goes back `open` in its run with `Not sent` as before, and so does one whose executor was cut off
before anything was typed (`settle_cut_off`). While no copy allows the path the label is typed by the gateway's own
way (`executors.conductor.own_way_carries`), by this same table.

A queued label is `uncertain`, never `recorded`: a working session's composer took it for the end of a turn that is
not the question's. An `uncertain` item's declaration is ended by the engine's next tick, and the item then leaves by
Mark read alone (`declared.Declared._ask_evidence`). The label is never sent again, by any path. No refusal is told
to the switches: the count toward a session's pause is of R1's refusals (C8.2), and the direct route adds none.

The send's row of `conductor_sends`, its `conductor-send` record and its reply are the direct route's own
(`executors.conductor.match_replies`): the label is the row's prompt and no message of John's, and the session's
reply joins the session's chat only where the store holds one. The label is neither logged nor recorded: the
record names the item, the hold, the device, and the send's state and code.

An answer whose executor is cut off (§4.7, UX-16; the coordinator's ruling on Task 10's parked finding), by a stop, a
crash, its task's cancellation or a failure, would keep its item and its row of `answers` `sending` for good, since
only the executor's own write ends them, and the question would be out of the stream with `Sending {key}` and refuse
every new answer. So the executor does as the steward's does. While it runs it holds the answer as this process's
(the steward executor's `_SENDING`, its bound and its `_at_work`); and just before the send it keeps the send's id on
the answer's row (`_link`), under which the direct route writes the send's row before anything is awaited. An answer
that no executor of this process holds any more is then settled from that row, the direct route's own record of the
send (`settle_cut_off`): at the gateway's start, at each tick of the engine, and at once where a notification's task
failed (`api.ha._settle_failed`). No id kept, no row under it, or a row `refused`: nothing was typed, `Not sent`, the
item back `open` in its run with its declaration standing. Any other row, one cut off after its baseline and one whose
send was made among them: whether the label was typed for the question cannot be known, `Uncertain: check the
session`, the item `uncertain`. A row still `sending` is the route's to settle first, and is left to it while
agent-deck is called for it. Nothing is ever sent again.

An answer from a notification (C7.3, C7.7) is the pseudo device's write, handed over with `ha` as its device, under
which its row of `answers` stands; typed and submitted, it closes its item with C1.5's `Answered {key} from the
{via}`."""
import json
import sqlite3

from agent_inbox import redelivery
from agent_inbox.clock import parse_ts
from agent_inbox.context import Context
from agent_inbox.declared import end, johns_words, standing, stands
from agent_inbox.executors.conductor import send
from agent_inbox.executors.conductor import settle_cut_off as settle_sends_cut_off
# The steward executor's own, so that the two executors that type an answer by the direct route have one copy of each:
# its reading of an answer that is still to be sent, its row of `answers` still `sending` (`_unsettled`); the answers
# that an executor of this process is sending, and for how long one holds its answer (`_SENDING`, `_at_work`); the
# send's id kept on the answer's row before the send (`_link`); and the reading of that link (`_linked_send`).
from agent_inbox.executors.steward import _SENDING, _at_work, _link, _linked_send, _unsettled
from agent_inbox.lifecycle import close, reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import Session
from agent_inbox.receipts import (HA_DEVICE, as_write, holds_answer, line_receipt, new_receipt, record_receipt,
                                  with_receipt)
from agent_inbox.shape import escapes
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import NOT_DELIVERED, VIA_WORDS

# What an answer makes of its item (`_moved`): typed and submitted; John's own words came first; the question gone;
# nothing typed, the question still open; and the label perhaps typed.
_ANSWERED, _IN_WORDS, _GONE, _NOT_SENT, _UNCERTAIN = "answered", "answered_text", "refused", "not_sent", "uncertain"
_ENDS = (_ANSWERED, _IN_WORDS, _GONE)  # the outcomes that end the item's declaration in the write that closes the item


async def send_declared_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """Carry `answer`, the app's answer to the declared poll `item` as its applier hands it over (`answer_id`,
    `device_id`, the device's or the pseudo device's, `choice`, and where it has them `given_at`, `path` and its
    hold's `hold_id`), to the session that asked: the chosen option's label typed by the direct route, once, while
    the question still stands (see the module's docstring). It returns the receipt that the answer then has, the
    one that its row of `answers` holds: `recorded`; `uncertain`; `refused`, `changed` or `not_sent`; or `dropped`,
    `resolved`, where John's own words came first. `item` is the item as the applier stored it, `sending`. While it
    runs the answer is this process's (`_SENDING`), which the settle of a cut-off answer passes over
    (`settle_cut_off`)."""
    sending = (answer["device_id"], answer["answer_id"])
    _SENDING[sending] = ctx.clock.monotonic()
    try:
        return await _send_answer(ctx, item, answer)
    finally:  # however it ends: an answer that it left `sending` is `settle_cut_off`'s
        _SENDING.pop(sending, None)


async def _send_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """`send_declared_answer`'s work: the session and the label, then the send, its id kept on the answer's row
    before it is made (`_link`), and the outcome written."""
    session_id = item["asker"]["session_id"]
    session = None if ctx.catalog is None or session_id is None else ctx.catalog.session(session_id)
    label = next((option["label"] for option in item["options"] or () if option["key"] == answer["choice"]), None)
    if session is None or label is None:  # no session to type into, or a choice that the answer call's checks refuse
        log_event("declared.not_sent", target=item["id"], answer=answer["answer_id"],
                  cause="no_session" if session is None else "no_option")
        kept = _keep(ctx, item["id"], answer, "no_session", ctx.clock.now()) if session is None else None
        return kept if kept is not None else _write(ctx, item["id"], answer, _NOT_SENT, ctx.clock.now())
    words: list[dict] = []  # C3.1's winner, where the check under the lock found John's own words

    async def check(current: Session) -> str | None:
        """`send`'s `before`: the code that refuses the send, None while the question still stands."""
        row = standing(ctx.db, item["id"])
        if row is None:
            return "changed"
        winner = johns_words(ctx.db, row)
        if winner is not None:
            words.append(winner)
            return "not_sent"
        if ctx.sources is None:
            return "not_sent"
        still = await stands(ctx, ctx.sources, row, current, now=ctx.clock.now(), read_at=None, shortcut=False)
        return None if still else "not_sent" if still is None else "changed"

    send_id = _link(ctx.db, answer)  # nothing is awaited from here to the send's own row
    if send_id is None:  # settled meanwhile, its executor held past its bound: nothing is typed
        log_event("declared.settled_elsewhere", target=item["id"], answer=answer["answer_id"])
        return _kept(ctx.db, answer["device_id"], answer["answer_id"])
    sent = await send(ctx, session, label, chat_id=f"chat:{session.id}", op="answer", item_id=item["id"],
                      device_id=answer["device_id"], hold_id=answer.get("hold_id"), send_id=send_id,
                      wanted=lambda db: _unsettled(db, answer), before=check)
    if words:
        return _write(ctx, item["id"], answer, _IN_WORDS, ctx.clock.now(), winner=words[0])
    outcome = _outcome(sent["state"], sent["code"])
    if outcome == _NOT_SENT:  # nothing was typed, and the question still stands: the answer is John's still (C8.21)
        kept = _keep(ctx, item["id"], answer, sent["code"] or "not_sent", ctx.clock.now())
        if kept is not None:
            return kept
    return _write(ctx, item["id"], answer, outcome, ctx.clock.now())


def _keep(ctx: Context, item_id: str, answer: dict, cause: str, now: float) -> dict | None:
    """Keep the app's `answer`, of which nothing was typed, for another try (`redelivery.keep`; C8.21; John's J90,
    which his J111 of 2026-12-02 asks for a declared poll too): the item `delivering`, out of the stream, its
    declaration standing, the receipt `retrying` with `cause`'s line; the receipt returned. Each later try is the
    whole path again, the question read anew before a key, so a session that has moved on by then ends the tries
    `changed`. None, with nothing written, for an answer that is not kept: one from a notification, which is not
    held (C7.3) and goes back to its run as it did, and one whose item no longer holds it in `sending`, which
    something settled meanwhile."""
    device_id, answer_id = answer["device_id"], answer["answer_id"]
    if device_id == HA_DEVICE:
        return None
    with txn(ctx.db):
        stored = get_item(ctx.db, item_id)
        if stored is None or stored["state"] != "sending" or not holds_answer(stored, device_id, answer_id):
            return None
        receipt = redelivery.keep(ctx, stored, answer, cause if cause in NOT_DELIVERED else "not_sent", now)
    ctx.bus.notify()
    return receipt


def settle_cut_off(ctx: Context, item: dict, now: float) -> str | None:
    """Settle at `now` the answer that the declared poll `item` holds, `sending` with its row of `answers`, when no
    executor of this process holds it (`_at_work`), its executor cut off; and return the state of the receipt that
    the answer's row then holds, None where nothing was settled (see the module's docstring; C8.12).

    It is settled from its send's row of `conductor_sends`, the one whose id the executor kept on the answer's row
    (`_link`), and by nothing else: no id kept, or no row under it, or a row `refused`, is `Not sent`, nothing having
    been typed, the item back `open` in its run and its declaration standing; any other row, `uncertain`, `sent`,
    `replied` or `held`, is `Uncertain: check the session`, the item `uncertain`, since the row does not say whether
    the label was typed and submitted for the question or queued for another turn. A row still `sending` is first
    settled by the direct route's own settle of the sends that no process awaits
    (`executors.conductor.settle_cut_off`), which the engine's tick and the start run before this in any case; one
    that this process still awaits stays `sending`, and its answer is left as it is. Each outcome is written as the
    executor writes its own (`_write`), and nothing is sent.

    None, writing nothing: for an item not `sending` or holding no answer; an answer that an executor of this
    process still holds; one whose row of `answers` is not `sending`, an answer from a notification still
    `accepted` among them, which is the intake's (`api.ha.settle_unsent`); and one whose send agent-deck is called
    for now, or that this process still awaits."""
    own, db = item["answer"], ctx.db
    answer = None if own is None else as_write(own)  # as its executor was handed it: the pseudo device's, or its own
    if answer is None or item["state"] != "sending" or _at_work(ctx, answer):
        return None
    linked = _linked_send(ctx, answer)
    if linked is None or linked[2]:  # no row still `sending`; or agent-deck is called for it, and what it types
        return None  # is the send's
    send_id = linked[1]
    made = _send_state(db, send_id, item["id"])
    if made == "sending":
        settle_sends_cut_off(ctx, now)
        made = _send_state(db, send_id, item["id"])
        if made == "sending":
            return None
    outcome = _NOT_SENT if made in (None, "refused") else _UNCERTAIN
    log_event("declared.cut_off", target=item["id"], answer=answer["answer_id"], outcome=outcome)
    return _write(ctx, item["id"], answer, outcome, now)["state"]


def _send_state(db: sqlite3.Connection, send_id: str | None, item_id: str) -> str | None:
    """The state of the row of `conductor_sends` that carries an answer to `item_id` under the id `send_id`; None
    for no id, and for an id that no such row stands under, the send never begun."""
    row = None if send_id is None else db.execute(
        "SELECT state FROM conductor_sends WHERE send_id = ? AND item_id = ? AND op = 'answer'",
        (send_id, item_id)).fetchone()
    return None if row is None else row["state"]


def _outcome(state: str, code: str | None) -> str:
    """What a send that `executors.conductor.send` ended `state` with `code` makes of the answer, by C8.12's table:
    `sent` with no code, typed and submitted; `refused`, the question gone for `changed`, and for any other code
    nothing typed (`working`, `menu`, `session_changed`, `session_stopped`, `not_sent`, `router_drift`,
    `turn_unsettled` for a send that a writer of the discussion route stood before (C8.6), and a send cut off
    before its baseline, which has none); and anything else, a queued line and a send cut off after its baseline
    among it, uncertain, since the label may have been typed for a turn that is not the question's."""
    if state == "sent" and code is None:
        return _ANSWERED
    if state == "refused":
        return _GONE if code == "changed" else _NOT_SENT
    return _UNCERTAIN


def _receipt(ctx: Context, item_id: str, outcome: str, winner: dict | None, now: float) -> dict:
    """C11.2's receipt of `outcome` (C8.12's table): `✓ Recorded`; `That question changed or was answered locally. No
    input sent.`; `Not sent`; `Uncertain: check the session`; and where John's own words came first, the receipt of
    the hold that their close drops, `dropped`, `resolved`, `Not sent: ` and C11.1's line for `winner`
    (`Holds.resolved_line`)."""
    tz = ctx.cfg.tz
    if outcome == _IN_WORDS:
        return new_receipt("dropped", "resolved", ctx.holds.resolved_line(winner, item_id), now)
    if outcome == _ANSWERED:
        return line_receipt("recorded", None, now, tz)
    if outcome == _GONE:
        return line_receipt("refused", "changed", now, tz)
    if outcome == _NOT_SENT:
        return line_receipt("refused", "not_sent", now, tz)
    return line_receipt("uncertain", None, now, tz)


def _write(ctx: Context, item_id: str, answer: dict, outcome: str, now: float, *, winner: dict | None = None) -> dict:
    """In one transaction: the receipt of `outcome` (`_receipt`) on the answer's row of `answers`, while that is
    unsettled, and on the item, moved as the outcome moves it (`_moved`), while the item still holds the answer in
    `sending`; and, for an outcome that closes the item for good (`_ENDS`), the declaration that stands on it ended,
    with `winner` where John's own words closed it (`declared.end`). An item that something settled meanwhile keeps
    its state, its receipt and its declaration. The receipt that the answer's row then holds is returned, the
    outcome's own for an answer the store has no row of."""
    device_id, answer_id, db = answer["device_id"], answer["answer_id"], ctx.db
    receipt = _receipt(ctx, item_id, outcome, winner, now)
    with txn(db):
        stored = get_item(db, item_id)
        if stored is not None and stored["state"] == "sending" and holds_answer(stored, device_id, answer_id):
            reach = escapes.reach(db, ctx.catalog, stored["asker"]["session_id"])
            moved = _moved(stored, outcome, answer, winner, now, ctx.cfg.tz, reach)
            put_item(db, with_receipt(moved, device_id, answer_id, receipt), now, ctx.tag_key)
            stood = standing(db, item_id) if outcome in _ENDS else None
            if stood is not None:
                end(db, stood["id"], now, winner=winner)
        elif stored is not None:
            log_event("declared.settled_elsewhere", target=item_id, answer=answer_id)
        record_receipt(db, device_id, answer_id, receipt, unsettled_only=True)
        kept = _kept(db, device_id, answer_id)
    return receipt if kept is None else kept


def _kept(db: sqlite3.Connection, device_id: str, answer_id: str) -> dict | None:
    """The receipt that the answer's row of `answers` holds; None for an answer the store has no row of."""
    row = db.execute("SELECT receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                     (device_id, answer_id)).fetchone()
    return None if row is None else json.loads(row["receipt"])


def _moved(item: dict, outcome: str, answer: dict, winner: dict | None, now: float, tz: str, reach: dict) -> dict:
    """`item`, `sending`, as `outcome` leaves it, as a copy (C8.12's table; C1.4, C1.5); `reach` is `lifecycle.close`'s.

    - Typed and submitted: `answered`, with `Answered {key} · {secs} s`, counted from the tap (`given_at`), or for
      the pseudo device's write, an answer from a notification, `Answered {key} from the {via}`, the iPhone or the
      Watch by the write's `path`, its via.
    - John's own words first: `answered`, `Answered (text)`, at the send of his message, `winner`'s `at`, as the
      tick's close has it.
    - The question gone: `refused` with C1.5's reason, out of the stream, since its question is open no longer
      (C1.4), and with a closed item's escapes (C1.2).
    - Nothing typed: back `open` in its run, with no reason, its `marks.returned` as it was, so that an item that
      came back once after Mark read comes back no more for an answer that took no effect.
    - Perhaps typed: `uncertain` in its run, `Uncertain: check the session`."""
    if outcome == _ANSWERED:
        if answer["device_id"] == HA_DEVICE:
            return close(item, "answered", "answered", now, tz, variant=1, key=answer["choice"],
                         via=VIA_WORDS.get(answer.get("path"), answer.get("path")), reach=reach)
        given = answer.get("given_at")
        secs = 0 if given is None else max(0, round(now - parse_ts(given)))
        return close(item, "answered", "answered", now, tz, key=answer["choice"], secs=secs, reach=reach)
    if outcome == _IN_WORDS:
        return close(item, "answered", "answered_text", parse_ts(winner["at"]), tz, reach=reach)
    if outcome == _GONE:
        out = close(item, "refused", "refused", now, tz, reach=reach)
        out["stream"] = stream_of(out, question_open=False)
        out["escapes"] = escapes.closed_escapes(out, **reach)
        return out
    if outcome == _NOT_SENT:
        return reopen(item, returned=item["marks"]["returned"])
    return close(item, "uncertain", "uncertain", now, tz, reach=reach)
