"""The steward executor (design §4.7, §7.5, §12.4 B; contracts C1.4, C1.5, C8.5, C8.6, C11.2; UX-4): John's answer to a
steward question, typed into the steward's own conductor session by the conductor route in the steward's grammar,
`<q-id> <LETTER>`, his condition after it when he gave one (C8.6), and then settled from what the steward says and
writes.

The gate and the last look (§12.4 B step 3; the ruling self3140-11). When the answer's hold falls due its applier has
set the item `sending`, and before anything is typed the steward's files are read again, by the engine's reader, off
the event loop, so that no answer is typed to a question decided or gone meanwhile. In this order, each refusal
sending nothing: no files of the steward's to read, with no reader or no directory of its name, `not_sent`; the
question's q-id asked again by a new topic (`withdrawal.asked_again`), `item_changed`, since `nix-4 A` would answer the
new question; a
DECISIONS.md line that names the q-id, counted only from the question's `since` as its Questions row gives it, since
q-ids start again with each topic (the rulings carried to Tasks 26 and 35, (b)), `closed`, `Already decided: D-<n>`;
a closed topic, or a ledger that was read and lacks the question's row, `item_changed`, `Not sent: item changed`; and a
ledger that cannot be read, which cannot say that the question is still asked, or a steward no longer ready for the
app's answers, the gate (`readers.stewards.ready`: a `text_version` of 1 or more, its own text carrying it, its topic
not closed), `not_sent`. The item is then `refused`, back in its run while its question is open (C1.4), and the
engine's rule 4 closes it on the evidence that refused it.

Otherwise the answer is typed once by `executors.conductor.send`, op `answer`, into the session that the catalog's
conductors name for the steward (`steward_session`), where More and Drop go, its reply to come in the steward's chat.
Sent, its receipt is `Sent · the steward applies it at its next turn`, the item stays `sending`, and the answer's row of
`answers` keeps, beside what its applier sent, when the send returned (`sent_at`) and the send's id (`send_id`), from
which the settle reads it (`sent_answer`). A send whose text may have landed (a timeout, a tagged line, an answer out
of form) is `uncertain`, the item `uncertain` in its run, never sent again (§4.7); one refused before anything was typed
is `refused`, `Not sent`, or C11.1's line for the conductor path while no router copy is approved, the item `refused`
in its run. The receipt goes on the answer's row and on the item only while the answer is still in flight: one that
the engine settled while it was being sent, rule 4 closing its question, keeps that settle (`receipts.record_receipt`'s
`unsettled_only`), so that nothing settles an answer twice. Each send, made or refused, is one `steward-answer` record:
the answer, the send's id, the receipt's state and code, and the signature of the request that gave the answer, which
on the router's path R1 keeps in its task log (C8.2) and which nothing else on the steward's keeps (§12.9).

The settle (§12.4 B step 4, §7.5; UX-4), at each tick of the engine, of an answer sent and still `sending`, by the first
of these: the steward's reply to the send, as `executors.conductor.match_replies` matched it, whose receipt for the
q-id stands on one of its lines (`readers.stewards.parse_receipt`, C8.5): `applied <q-id> <letter> at <HH:MM>Z` for the
letter sent is `applied`, the item `answered`; then the newest DECISIONS.md line that names the q-id, counted as the
last look counts it: John's label, either relay label (C8.5), with the letter sent, `applied`, its `D-<n>` the answer's
`decision`; John's label with another letter, written in the pane, is withdrawal's rule 4's, which closes the item
`Answered in the pane: {key}` and refuses the answer `closed` (the ruling self3140-10), so the settle takes only a line
of John's whose letter is the one sent; `steward default`, before or after the send, `not_applied`, the item back in its
run with its `Not applied` mark, the receipt C11.2's line, or Positron's fixed text for a Positron item
(`vocab.positron_line`), and for a default stamped after the send the time-sensitive `not-applied` notice; a worker's
line, or a label no one knows, `refused`, `closed`, `Already decided: D-<n>`, the item closed as rule 4 closes it on
that line; then S2's `closed <q-id> D-<n>, nothing applied` (C8.5), refused the same, the item resolved in the session;
and with none of these, the first of the steward's STATUS stamped after the send, one of its ticks after the send, and
the question's deadline makes it `uncertain`, the item `uncertain` in its run (§4.7). Until then the answer stays
`sending`, read again at the next tick. A question whose row goes while its answer is sent says nothing of the answer:
its line settles it, else its clock does, and rule 4 then closes the uncertain item as gone. The engine runs the settle
before withdrawal, so that a closed topic finds an answer that its own evidence settled already; a closed topic that
comes first, and a q-id asked again, which registration closes before either, give a sent answer withdrawal's receipt,
`Not sent: item changed` (the coordinator's ruling on Task 26), though its text was typed.

An answer whose executor is cut off (§4.7, UX-16), by a restart, a crash or its task's cancellation, while it reads the
steward's files or while agent-deck types, would keep its item and its row of `answers` `sending` for good, since only
the executor's own write ends them. So the executor, while it runs, holds the answer as this process's (`_SENDING`), and
just before the send it keeps the send's id on the answer's row (`_link`), under which the conductor route writes the
send's row of `conductor_sends` before anything is awaited. At each tick, before the settle, the engine settles from
that row each answer whose item and row are still `sending` and that no executor of this process sends
(`settle_cut_off`), once the conductor route has settled the row itself (`executors.conductor.settle_cut_off`, earlier
in the same tick): no id kept, or no row under it, since nothing was typed, or a send refused before typing, `Not sent`,
the item `refused` in its run; a send cut off after its baseline, which may have been typed, `uncertain`, the item
`uncertain` in its run, never sent again (§4.7); and a send made, its row `sent`, `replied` or `held` though the
executor was gone before it wrote its receipt, `sent`, with when the send returned, for the settle that follows. Each is
written as the executor writes its outcome, with the answer's `steward-answer` record, its code `cut_off`.

A narrow cost stands, which the coordinator accepted (Task 26's review): in the minute in which a steward that had none
first records its topic's `topic_since`, an answer in flight to a question asked in that minute is closed
`question_gone` by `asked_again` and the question registered afresh, so that when the steward applies the answer, rule 4
credits it to the pane on the fresh item."""
import json
import sqlite3
from collections.abc import Callable

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import parse_ts, ts
from agent_inbox.context import Context
# C11.1's line for a write paused on the conductor path, without its closing period, as the conductor route's own
# messages print it, so that the two have one copy.
from agent_inbox.executors.conductor import _PAUSED, send
from agent_inbox.ids import new_uuid
from agent_inbox.lifecycle import close
from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.stewards import Decision, StewardFiles, parse_receipt, ready
from agent_inbox.receipts import holds_answer, line_receipt, new_receipt, record_receipt, with_receipt
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import RECEIPTS, line, positron_line
# Rule 4's reading of a steward's files, taken from its own module so that the last look, the settle and rule 4 read a
# question's row the same way (`_question_row`).
from agent_inbox.withdrawal import _question_row, asked_again, decision_line, decision_outcome

ZONE = "America/Los_Angeles"  # the global constraints' zone of composed times, for a settle given no context's zone
# The states of a send's row in which the send was made, its text typed and agent-deck's answer `sent`: `replied` once
# its reply is matched, and `held` once the copy held its poll; as `sent` itself, the answer was sent.
_MADE = {"replied": "sent", "held": "sent"}

# The answers that an executor of this process is sending (`send_steward_answer`), by device and answer id, from its
# start to its end, however it ends: the engine's settle of a cut-off answer passes each of them over. None outlives
# the process, so that after a restart every answer still `sending` is settled from its send's row (`settle_cut_off`).
_SENDING: set[tuple[str, str]] = set()


def answer_text(q_id: str, letter: str, condition: str | None) -> str:
    """What the conductor route types for an answer to the steward's question `q_id` (C8.6): `<q-id> <LETTER>`, and
    with a condition `<q-id> <LETTER> <condition>`, the condition on one line as the answer call took it."""
    return f"{q_id} {letter}" if condition is None else f"{q_id} {letter} {condition}"


def steward_session(ctx: Context, steward: str) -> Session | None:
    """The catalog's session of the conductor named `steward`, into which the conductor route types the steward's
    answers and its calls (More, Drop, Digest, D-n undo); None while the catalog names no session for it, or lacks the
    session, or there is no catalog."""
    if ctx.catalog is None:
        return None
    named = next((row for row in ctx.catalog.conductors() if row["name"] == steward), None)
    return None if named is None or named["session_id"] is None else ctx.catalog.session(named["session_id"])


async def send_steward_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """Carry `answer`, the app's answer to the steward question `item` as its applier hands it over (`answer_id`,
    `device_id`, `choice`, `condition`, and where it has them its hold's `hold_id` and the request's `signature`), to
    the steward once its files allow it (`_last_look`), and return the receipt that the answer then has: `sent`, the
    item left `sending` for the settle; `uncertain`; or `refused`, `closed`, `item_changed`, `not_sent` or
    `router_drift`. The receipt is written as the module's docstring says, and an answer that the engine settled
    meanwhile keeps that settle, whose receipt is returned. While it runs the answer is this process's (`_SENDING`),
    which the engine's settle of a cut-off answer passes over. `item` may be one the store does not hold, which nothing
    then writes."""
    sending = (answer["device_id"], answer["answer_id"])
    _SENDING.add(sending)
    try:
        return await _send_answer(ctx, item, answer)
    finally:  # however it ends: an answer that it left `sending` is the engine's to settle (`settle_cut_off`)
        _SENDING.discard(sending)


async def _send_answer(ctx: Context, item: dict, answer: dict) -> dict:
    """`send_steward_answer`'s work: the last look, and then the send, its id kept on the answer's row before it is
    made (`_link`), and the outcome written."""
    steward, q_id = item["native"]["steward"], item["native"]["q_id"]
    files = None if ctx.sources is None else (await ctx.sources.stewards()).get(steward)
    now = ctx.clock.now()
    refused = _last_look(_seen(item, now), files, now)
    if refused is not None:
        code, args = refused
        return _write(ctx, item["id"], answer, line_receipt("refused", code, now, ctx.cfg.tz, **args), "refused", now)
    session = steward_session(ctx, steward)
    if session is None:
        log_event("steward.no_session", target=item["id"])
        return _write(ctx, item["id"], answer, line_receipt("refused", "not_sent", now, ctx.cfg.tz), "refused", now)
    send_id = _link(ctx.db, answer)  # nothing is awaited from here to the send's own row
    sent = await send(ctx, session, answer_text(q_id, answer["choice"], answer["condition"]),
                      chat_id=f"chat:{session.id}", op="answer", item_id=item["id"], device_id=answer["device_id"],
                      hold_id=answer.get("hold_id"), send_id=send_id)
    now = ctx.clock.now()
    receipt, state = _send_receipt(sent["state"], sent["code"], now, ctx.cfg.tz)
    return _write(ctx, item["id"], answer, receipt, state, now, send_id=sent["send_id"])


def _link(db: sqlite3.Connection, answer: dict) -> str:
    """A new id for the send of `answer`, kept on the answer's row of `answers` (`send_id` in its payload) while the
    row is `sending`, in a transaction of its own, just before the conductor route writes the send's row under it with
    nothing awaited between: the row from which an answer whose executor is cut off is settled (`settle_cut_off`).
    Kept with no row under it, the send was never begun."""
    send_id = new_uuid()
    with txn(db):
        db.execute("UPDATE answers SET payload = json_set(payload, '$.send_id', ?) WHERE device_id = ? AND "
                   "answer_id = ? AND state = 'sending'", (send_id, answer["device_id"], answer["answer_id"]))
    return send_id


def _seen(item: dict, now: float) -> dict:
    """`item`, or a copy first seen `now` for one that has no `since`, as an item the store has never held has none:
    its question's DECISIONS.md lines are counted from its row's `since` read against when the gateway first saw it."""
    return item if item["since"] is not None else {**item, "since": ts(now)}


def _last_look(item: dict, files: StewardFiles | None, now: float) -> tuple[str, dict] | None:
    """Why the answer to `item` may not be typed now, by its steward's `files` (see the module's docstring), as C11.2's
    code of the refusal and the arguments of its line; None when the question is still open to the app's answer."""
    if files is None:
        return "not_sent", {}
    q_id = item["native"]["q_id"]
    row = _question_row(files, q_id)
    if asked_again(item, row, files, now):
        return "item_changed", {}
    decided = decision_line(q_id, parse_ts(item["since"]), files, row)
    if decided is not None:
        return "closed", {"decision": f"D-{decided.n}"}
    if files.state.closed or (files.ledger is not None and row is None):
        return "item_changed", {}
    if files.ledger is None or not ready(files.state):
        return "not_sent", {}
    return None


def _send_receipt(state: str, code: str | None, now: float, tz: str) -> tuple[dict, str | None]:
    """The receipt of a send that `executors.conductor.send` ended `state` with `code`, and the item's state after it,
    None for one that stays `sending` for the settle: `sent`; `refused` before anything was typed, `Not sent`, or for no
    approved copy C11.1's line for the conductor path, which is C11.2's for the router's; and `uncertain` otherwise, the
    text perhaps typed."""
    if state == "sent":
        return line_receipt("sent", None, now, tz), None
    if state == "refused":
        if code == "router_drift":
            return new_receipt("refused", "router_drift", _PAUSED, now), "refused"
        return line_receipt("refused", "not_sent", now, tz), "refused"
    return line_receipt("uncertain", None, now, tz), "uncertain"


def _write(ctx: Context, item_id: str, answer: dict, receipt: dict, state: str | None, now: float, *,
           send_id: str | None = None, sent_at: float | None = None, recorded: str | None = None) -> dict:
    """In one transaction: `receipt` on the answer's row of `answers` and on the item, `state` the item's, while the
    item still holds the answer in `sending` and the row is unsettled, with when a send returned, `sent_at`, else
    `now`, and its id for one that was sent; the `steward-answer` record of the send, made or refused, its code
    `recorded` when given, else the receipt's; and the receipt that the answer's row then holds returned, `receipt`
    itself for an answer the store has no row of. An item that the engine settled meanwhile keeps its state and its
    receipt."""
    device_id, answer_id, db = answer["device_id"], answer["answer_id"], ctx.db
    with txn(db):
        stored = get_item(db, item_id)
        if stored is not None and stored["state"] == "sending" and holds_answer(stored, device_id, answer_id):
            out = stored if state is None else close(stored, state, state, now, ctx.cfg.tz)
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
        kept = db.execute("SELECT receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                          (device_id, answer_id)).fetchone()
    return receipt if kept is None else json.loads(kept["receipt"])


def sent_answer(db: sqlite3.Connection, item: dict) -> tuple[dict, str | None] | None:
    """The app's answer that the steward question `item` holds, once the conductor route has sent it, its row of
    `answers` reading `sent`: the item's answer with when the send returned (`sent_at`, Unix seconds) and the send's id
    (`send_id`), as `send_steward_answer` kept them; and the text of the steward's reply to the send, once
    `executors.conductor.match_replies` has matched one into the steward's chat, else None. None for an item that holds
    no answer, and for an answer still being sent, or whose send ended otherwise; one whose executor was cut off is
    `settle_cut_off`'s."""
    answer = item["answer"]
    if answer is None:
        return None
    row = db.execute("SELECT state, payload FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'answer'",
                     (answer["device_id"], answer["answer_id"])).fetchone()
    if row is None or row["state"] != "sent":
        return None
    payload = json.loads(row["payload"])
    reply = db.execute("SELECT m.data FROM conductor_sends AS s JOIN messages AS m ON m.chat_id = s.chat_id "
                       "AND m.message_id = s.reply_message_id WHERE s.send_id = ? AND s.state = 'replied'",
                       (payload["send_id"],)).fetchone()
    return ({**answer, "sent_at": parse_ts(payload["sent_at"]), "send_id": payload["send_id"]},
            None if reply is None else json.loads(reply["data"])["text"])


def settle_cut_off(ctx: Context, item: dict, now: float) -> str | None:
    """Settle at `now` the app's answer that the steward question `item` holds, `sending` with its row of `answers`,
    when no executor of this process sends it (`_SENDING`), its executor cut off, from its send's row of
    `conductor_sends`, the one whose id the executor kept on the answer's row (`_link`); and return the state of the
    receipt that the answer's row then holds. No id kept, or no row under it, or a row `refused`, is `Not sent`, the
    item `refused` in its run; a row `uncertain` is `uncertain`, the item `uncertain` in its run; and a row whose send
    was made, `sent`, `replied` or `held`, is `sent`, with the time the row says the send returned, the item left
    `sending` for the settle (`sent_answer`, `settle`). Each is written as the executor writes its own outcome
    (`_write`), its `steward-answer` record's code `cut_off`. None, writing nothing: for an item that holds no answer,
    an answer that an executor of this process still sends, one whose row of `answers` is not `sending`, and one whose
    send's row is still `sending`, which the conductor route settles first (`executors.conductor.settle_cut_off`)."""
    answer, db = item["answer"], ctx.db
    if answer is None or (answer["device_id"], answer["answer_id"]) in _SENDING:
        return None
    row = db.execute("SELECT state, payload, signature FROM answers WHERE device_id = ? AND answer_id = ? AND "
                     "op = 'answer'", (answer["device_id"], answer["answer_id"])).fetchone()
    if row is None or row["state"] != "sending":
        return None
    send_id = json.loads(row["payload"]).get("send_id")
    send_row = None if send_id is None else db.execute(
        "SELECT state, sent_at FROM conductor_sends WHERE send_id = ? AND item_id = ? AND op = 'answer'",
        (send_id, item["id"])).fetchone()
    if send_row is not None and send_row["state"] == "sending":
        return None
    made = "refused" if send_row is None else _MADE.get(send_row["state"], send_row["state"])
    receipt, state = _send_receipt(made, None, now, ctx.cfg.tz)
    given = {"device_id": answer["device_id"], "answer_id": answer["answer_id"],
             "signature": None if row["signature"] is None else json.loads(row["signature"])}
    log_event("steward.cut_off", target=item["id"], answer=answer["answer_id"], state=receipt["state"])
    kept = _write(ctx, item["id"], given, receipt, state, now, send_id=None if send_row is None else send_id,
                  sent_at=None if send_row is None else send_row["sent_at"], recorded="cut_off")
    return kept["state"]


def settle(item: dict, answer: dict, files: StewardFiles, reply: str | None, now: float, *, tz: str = ZONE,
           raise_notice: Callable[..., None] | None = None) -> tuple[str, dict] | None:
    """What settles `answer`, the app's answer to the steward question `item`, sent, at `now` (see the module's
    docstring): the receipt's state, and the item's new fields, its `state`, `stream` and `reason`, and its `answer`
    with the receipt and the steward's `decision`, its `D-<n>` where one is known; or None while nothing settles it yet,
    a line of John's for another letter, rule 4's, among it. `answer` is the answer as the engine reads it
    (`sent_answer`): its `choice`, `sent_at`, when its send returned, in Unix seconds, and `given_at`, the tap, from
    which `Answered {key} · {secs} s` counts, else from the send. `reply` is the steward's matched reply to the send,
    None for none yet; `files` its steward's files, as the engine's snapshot read them. `tz` is the zone of the
    context (`ctx.cfg.tz`) in which a reason's time prints, and `raise_notice`, the context's, is called with the
    `not-applied` notice for a default stamped after the send."""
    item = _seen(item, now)
    q_id, choice = item["native"]["q_id"], answer["choice"]
    decided = decision_line(q_id, parse_ts(item["since"]), files, _question_row(files, q_id))
    said = _receipt_for(reply, q_id)
    if said is not None and said[0] == "applied" and said[2] == choice:
        johns = decided is not None and decided.who_kind == "john" and decided.letter == choice
        return _applied(item, answer, decided if johns else None, now, tz)
    if decided is not None:
        if decided.who_kind == "john":
            return _applied(item, answer, decided, now, tz) if decided.letter == choice else None
        if decided.who_kind == "default":
            if raise_notice is not None and decided.at > answer["sent_at"]:
                raise_notice("not-applied", q_id=q_id, key=choice)
            return _not_applied(item, choice, decided, now, tz)
        state, code, variant, args = decision_outcome(decided, item)
        return _settled(item, close(item, state, code, now, tz, variant=variant, **args),
                        line_receipt("refused", "closed", now, tz, decision=f"D-{decided.n}"), f"D-{decided.n}")
    if said is not None and said[0] == "closed":
        return _settled(item, close(item, "resolved_elsewhere", "resolved_in_session", now, tz),
                        line_receipt("refused", "closed", now, tz, decision=said[3]), said[3])
    if _overdue(item, answer["sent_at"], files, now):
        return _settled(item, close(item, "uncertain", "uncertain", now, tz), line_receipt("uncertain", None, now, tz),
                        None)
    return None


def _receipt_for(reply: str | None, q_id: str) -> tuple[str, str, str | None, str | None] | None:
    """The steward's receipt for `q_id` in `reply`, matched against each line of the reply's final text
    (`parse_receipt`), the first that names the q-id; None for none, and for no reply."""
    for text in () if reply is None else reply.splitlines():
        found = parse_receipt(text)
        if found is not None and found[1] == q_id:
            return found
    return None


def _applied(item: dict, answer: dict, decided: Decision | None, now: float, tz: str) -> tuple[str, dict]:
    """The answer applied: `✓ Applied`, the item answered, `Answered {key} · {secs} s` counted from the tap, else from
    the send, and the line that recorded it, when one is known, the answer's decision."""
    given = answer.get("given_at")
    begun = answer["sent_at"] if given is None else parse_ts(given)
    closed = close(item, "answered", "answered", now, tz, key=answer["choice"], secs=max(0, round(now - begun)))
    return _settled(item, closed, line_receipt("applied", None, now, tz), None if decided is None else f"D-{decided.n}")


def _not_applied(item: dict, choice: str, decided: Decision, now: float, tz: str) -> tuple[str, dict]:
    """The steward's default applied in place of the answer: the item back in its run, `not_applied`, with C1.5's
    reason, and the receipt C11.2's line, the default's words cleaned as `lifecycle.close` cleans them, or for a
    Positron item, whose default is never quoted, its fixed text (the coordinator's ruling on Task 24)."""
    _, _, _, args = decision_outcome(decided, item)  # a default's words and its UTC HH:MM, as rule 4 quotes them
    if item["positron"]:
        text = positron_line("not_applied", tz, hhmm=args["hhmm"], key=choice)
    else:
        text = line(RECEIPTS[("not_applied", None)], tz, hhmm=args["hhmm"], key=choice,
                    default=sanitize(strip_ansi(args["default"])))
    return _settled(item, close(item, "not_applied", "not_applied", now, tz, key=choice, **args),
                    new_receipt("not_applied", None, text, now), f"D-{decided.n}")


def _settled(item: dict, closed: dict, receipt: dict, decision: str | None) -> tuple[str, dict]:
    """The receipt's state and the item's new fields, as `settle` returns them: `closed`'s state, stream and reason,
    and the item's answer with `receipt` and `decision`, the decision it had where none is known."""
    answer = item["answer"] or {}
    fields = {"state": closed["state"], "stream": closed["stream"], "reason": closed["reason"],
              "answer": {**answer, "receipt": receipt, "decision": answer.get("decision") if decision is None
                         else decision}}
    return receipt["state"], fields


def _overdue(item: dict, sent_at: float, files: StewardFiles, now: float) -> bool:
    """Whether the first of §4.7's three times has come for an answer sent at `sent_at` that no line settles: the
    steward's STATUS stamped after the send, which it rewrites at the end of every turn; one of its ticks, STATUS's
    `tick` minutes, after the send; or the question's deadline. A STATUS that cannot be read gives neither of its
    two."""
    status = files.status
    if status is not None and (status.stamp > sent_at or now >= sent_at + status.tick * 60):
        return True
    return item["deadline"] is not None and now >= parse_ts(item["deadline"])
