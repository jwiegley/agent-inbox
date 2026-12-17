"""An answer's receipt (contracts C1.2, C3.1, C11.2; design §6.5): made, and given to the answer where the gateway keeps
it, by the one set of helpers that every writer of a receipt uses, the holds (`holds.Holds`), the router executor
(`executors.router`) and the engine's withdrawal (`withdrawal`: rule 1, and a steward question that rule 4 or its q-id
asked again closes, each through `Withdrawal._close`), so that the answers row and the item never take it in two ways.
A receipt goes on the answer's row of `answers`, which the answer call's replay returns (C3.1), and on the `answer` of
the item while the item still holds that answer, the one its device gave under its id (a form's next tab may hold a
later one). Both writes belong in the caller's transaction.

An answer and a message from a notification serve no device (C1.2, C2.2), and the store keeps their writes under the
pseudo device (C7.7): `writer_of` names the device that a served answer's or message's row of `answers`, its audit
records and its call in flight are keyed by, and `as_write` gives an item's own answer as the executors take a write,
so that a settle that starts from what an item serves finds what the executor wrote.

The gateway's own answer is the third kind (`executors.ownsubmit`; John's word of 2026-12-03): the submit of a form's
review, which no device gave and no notification carried. Its item's `answer` is `by` `policy`, the one of C1.2's
values for an answer that John's standing word gave, with no device; its audit records and its call in flight are
keyed by the gateway's own pseudo device (GATEWAY_DEVICE), and it has no row of `answers`, since no device replays
it."""
import copy
import hashlib
import json
import sqlite3

from agent_inbox.clock import ts
from agent_inbox.vocab import RECEIPTS, line

# The receipts of an answer still on its way, which `record_receipt` may be kept to: `retrying` is that of one kept
# for another try (C8.21).
_UNSETTLED = ("held", "sending", "retrying")
# The receipts under which an answer of a whole form may still be entered (C8.30): on its way, or not delivered,
# which John's Redeliver tries again (C8.21). Under any other, and under `undelivered`, `resolved`, the question
# answered or changed meanwhile, the answer has ended, and the words that it carried leave its row (`forget_words`).
_WORDS_KEPT = ("held", "sending", "retrying", "undelivered")

# The pseudo device (C0.5, C7.7): the `device_id` under which `answers` keeps an answer or a reply that John gave from
# a notification, which no enrolled device signed. It is never a row of `devices`.
HA_DEVICE = "ha"
# The gateway's own pseudo device: the `device_id` of the audit records of an answer that the gateway gave by
# itself, the submit of a form's review (`executors.ownsubmit`), and of that answer as an executor takes it. It is
# never a row of `devices`, never a row of `answers`, and never served: the item's own answer names no device.
GATEWAY_DEVICE = "gateway"
OWN_BY = "policy"  # C1.2's `by` of an item's answer that the gateway gave by itself, on John's standing word


def new_receipt(state: str, code: str | None, text: str | None, now: float) -> dict:
    """C1.2's Receipt, `{state, code, text, at}`, stamped `now`."""
    return {"state": state, "code": code, "text": text, "at": ts(now)}


def line_receipt(state: str, code: str | None, now: float, tz: str, **args: object) -> dict:
    """The receipt of `state` and `code` whose text is C11.2's line for them (`vocab.RECEIPTS`), filled from `args` in
    the zone `tz` (`vocab.line`). A pair that C11.2 has no line for, or a placeholder with no value, is a KeyError."""
    return new_receipt(state, code, line(RECEIPTS[(state, code)], tz, **args), now)


def writer_of(record: dict) -> str | None:
    """The device under which the store keeps the write that `record` came from, `record` an item's `answer` (C1.2)
    or one of John's messages (C2.2): the pseudo device for one from a notification, an answer `by` `ha` or a message
    `via` `ha`, each of which serves a `device_id` of null (C7.7); the gateway's own for an answer that it gave by
    itself, `by` `policy` (GATEWAY_DEVICE); else its `device_id`."""
    if record.get("by") == "ha" or record.get("via") == "ha":
        return HA_DEVICE
    if record.get("by") == OWN_BY:
        return GATEWAY_DEVICE
    return record.get("device_id")


def writer_sql(data: str) -> str:
    """`writer_of` as SQL, over `data`, an expression that is a message's JSON (C2.2), for a query that joins each
    message to the row of `answers` that keeps its write: the pseudo device for a message `via` `ha`, else its
    `device_id`. `data` must be valid JSON where it is evaluated, which the caller's CASE sees to."""
    return (f"CASE WHEN json_extract({data}, '$.via') = 'ha' THEN '{HA_DEVICE}' "
            f"ELSE json_extract({data}, '$.device_id') END")


def as_write(answer: dict) -> dict:
    """An item's own `answer` as the executors take a write, whose `device_id` and `path` name its row of `answers`
    and its reply: for an answer from a notification, `by` `ha`, a copy with the pseudo device as its `device_id` and
    its `via`, `iphone` or `watch`, as its `path`, so that `executors.router.reply_of` of the three is C8.2's
    `app:ha:<via>:<answer_id>`; for the gateway's own, `by` `policy`, a copy with its pseudo device as its
    `device_id` (GATEWAY_DEVICE); any other answer as it is. The item's own answer is left as it is served."""
    if answer.get("by") == OWN_BY:
        return {**answer, "device_id": GATEWAY_DEVICE}
    if answer.get("by") != "ha":
        return answer
    return {**answer, "device_id": HA_DEVICE, "path": answer["via"]}


def holds_answer(item: dict, device_id: str | None, answer_id: str | None) -> bool:
    """Whether the item's answer is the one `device_id` gave under `answer_id`; never for an `answer_id` of None,
    which names no answer. An answer from Home Assistant has no device (C1.2), and is asked for by either spelling:
    with no device, as a router row's winner names it, or with the pseudo device, as its write does (`writer_of`);
    and so is the gateway's own."""
    answer = item["answer"]
    return (answer_id is not None and answer is not None and answer.get("answer_id") == answer_id
            and device_id in (answer.get("device_id"), writer_of(answer)))


def with_receipt(item: dict, device_id: str | None, answer_id: str | None, receipt: dict) -> dict:
    """`item` with `receipt` as its answer's, as a copy, while its answer is the one `device_id` gave under `answer_id`
    (`holds_answer`, by either spelling of an answer from a notification); else `item` itself, so that a caller writes
    the item only when this changed it."""
    if not holds_answer(item, device_id, answer_id):
        return item
    out = copy.deepcopy(item)
    out["answer"]["receipt"] = dict(receipt)
    return out


def record_receipt(db: sqlite3.Connection, device_id: str | None, answer_id: str | None, receipt: dict, *,
                   unsettled_only: bool = False) -> None:
    """Give the answer `answer_id` of `device_id` `receipt` on its row of `answers`, if it has one, the receipt's state
    in the row's `state`, as the answer call's replay returns it (C3.1); with `unsettled_only`, only while the row's
    receipt is still `held` or `sending`. An `answer_id` of None names no row, and nothing is written. `device_id` is
    the row's own: for an item's own answer, or a message's, its `writer_of`."""
    if answer_id is None:
        return
    where, params = "device_id = ? AND answer_id = ?", [device_id, answer_id]
    if unsettled_only:
        where += f" AND json_extract(receipt, '$.state') IN ({', '.join('?' for _ in _UNSETTLED)})"
        params += _UNSETTLED
    done = db.execute(f"UPDATE answers SET state = ?, receipt = ? WHERE {where}",
                      (receipt["state"], json.dumps(receipt, ensure_ascii=False), *params))
    if done.rowcount and (receipt["state"] not in _WORDS_KEPT or receipt.get("code") == "resolved"):
        forget_words(db, device_id, answer_id)


def forget_words(db: sqlite3.Connection, device_id: str | None, answer_id: str | None) -> None:
    """Take John's own words out of what the answer `answer_id` of `device_id` keeps for its applier, in the
    caller's transaction: the answers of a whole form live in the answer's row of `answers` only until the answer
    has ended (C8.30), entered, refused, undone, dropped or uncertain, or is kept for no further try. Each
    answer of its `form` that is words, `{"text": <words>}`, becomes `{"text_sha256": <the SHA-256 of their
    UTF-8, lowercase hex>}`, so that the row says that words were given and holds none; a second call finds
    nothing to do. A row that keeps no such answer, any other write's among them, is left as it is."""
    if answer_id is None:
        return
    row = db.execute("SELECT payload FROM answers WHERE device_id IS ? AND answer_id = ?",
                     (device_id, answer_id)).fetchone()
    try:
        payload = None if row is None or row["payload"] is None else json.loads(row["payload"])
    except ValueError:
        return
    form = payload.get("form") if isinstance(payload, dict) else None
    answers = form.get("answers") if isinstance(form, dict) else None
    if isinstance(answers, list) and "opening" in form:
        for one in answers:
            for field in ("text", "comment"):
                if field in one:
                    one[field + "_sha256"] = hashlib.sha256(one.pop(field).encode("utf-8")).hexdigest()
        db.execute("UPDATE answers SET payload = ? WHERE device_id IS ? AND answer_id = ?",
                   (json.dumps(payload), device_id, answer_id))
        return
    if not isinstance(answers, list) or not any(isinstance(one, dict) and "text" in one for one in answers):
        return
    form["answers"] = [{"text_sha256": hashlib.sha256(str(one["text"]).encode("utf-8")).hexdigest()}
                       if isinstance(one, dict) and "text" in one else one for one in answers]
    db.execute("UPDATE answers SET payload = ? WHERE device_id IS ? AND answer_id = ?",
               (json.dumps(payload, ensure_ascii=False), device_id, answer_id))


def kept_receipt(db: sqlite3.Connection, device_id: str, answer_id: str) -> dict | None:
    """The receipt that the answer's row of `answers` holds; None for an answer the store has no row of."""
    row = db.execute("SELECT receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                     (device_id, answer_id)).fetchone()
    return None if row is None else json.loads(row["receipt"])
