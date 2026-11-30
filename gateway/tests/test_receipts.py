# gateway/tests/test_receipts.py
# The receipt helpers that the holds, the router executor and the engine's rule 1 share (Task 30's fix round 1): a
# receipt made from C11.2's line, the answer an item holds, the item and the row of `answers` given a receipt.
import json

import pytest

from agent_inbox.clock import ts
from agent_inbox.executors.router import reply_of
from agent_inbox.receipts import (as_write, holds_answer, line_receipt, new_receipt, record_receipt, with_receipt,
                                  writer_of)

NOW = 1794090010.0
TZ = "America/Los_Angeles"
DEVICE, ANSWER_ID = "7c1e2b9a40d3", "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
OTHER_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"
SENDING = {"state": "sending", "code": None, "text": "Sending 1", "at": ts(NOW)}


def item_with(answer):
    return {"id": "qna:2b3b5c56de32", "state": "sending", "answer": answer}


def answer_of(device_id=DEVICE, answer_id=ANSWER_ID, receipt=SENDING):
    return {"answer_id": answer_id, "by": "app" if device_id else "ha", "device_id": device_id,
            "via": None if device_id else "iphone", "choice": "1", "receipt": dict(receipt)}


def test_a_receipt_is_c1_2s_four_fields():
    assert new_receipt("cancelled", None, None, NOW) == {"state": "cancelled", "code": None, "text": None,
                                                          "at": ts(NOW)}
    assert list(new_receipt("dropped", "restart", "Not sent: gateway restarted", NOW)) == ["state", "code", "text",
                                                                                             "at"]


@pytest.mark.parametrize("state,code,args,text", [
    ("recorded", None, {}, "✓ Recorded"),
    ("sending", None, {"key": "1"}, "Sending 1"),
    ("refused", "not_pending", {}, "Already answered at the terminal"),
    ("refused", "not_sent", {}, "Not sent"),
    ("refused", "closed", {"decision": "D-4"}, "Already decided: D-4"),
])
def test_a_line_receipt_takes_c11_2s_line(state, code, args, text):
    assert line_receipt(state, code, NOW, TZ, **args) == {"state": state, "code": code, "text": text, "at": ts(NOW)}


def test_a_line_receipt_without_a_line_or_a_value_fails():
    with pytest.raises(KeyError):
        line_receipt("refused", "no_such_code", NOW, TZ)
    with pytest.raises(KeyError):
        line_receipt("sending", None, NOW, TZ)  # `{key}` has no value


@pytest.mark.parametrize("answer,device_id,answer_id,held", [
    (answer_of(), DEVICE, ANSWER_ID, True),
    (answer_of(), "aaaaaaaaaaaa", ANSWER_ID, False),  # another device's
    (answer_of(), DEVICE, OTHER_ID, False),  # a later answer, a form's next tab
    (None, DEVICE, ANSWER_ID, False),  # no answer
    (answer_of(answer_id=None), DEVICE, None, False),  # an id of None names no answer, whatever the item holds
    (answer_of(device_id=None), None, ANSWER_ID, True),  # an answer from Home Assistant has no device (C1.2)
    (answer_of(device_id=None), DEVICE, ANSWER_ID, False),
])
def test_an_item_holds_the_answer_its_device_gave_under_its_id(answer, device_id, answer_id, held):
    assert holds_answer(item_with(answer), device_id, answer_id) is held


def test_an_item_that_holds_the_answer_takes_its_receipt_as_a_copy():
    item = item_with(answer_of())
    recorded = line_receipt("recorded", None, NOW, TZ)
    out = with_receipt(item, DEVICE, ANSWER_ID, recorded)
    assert out is not item and out["answer"]["receipt"] == recorded and item["answer"]["receipt"] == SENDING
    recorded["text"] = "changed afterwards"
    assert out["answer"]["receipt"]["text"] == "✓ Recorded"  # the receipt was copied in


@pytest.mark.parametrize("device_id,answer_id", [("aaaaaaaaaaaa", ANSWER_ID), (DEVICE, OTHER_ID), (DEVICE, None)])
def test_an_item_that_holds_another_answer_is_itself(device_id, answer_id):
    item = item_with(answer_of())
    assert with_receipt(item, device_id, answer_id, line_receipt("recorded", None, NOW, TZ)) is item


def answers_db(store, *rows):
    """The store with a row of `answers` for each (device, answer_id, receipt)."""
    for device_id, answer_id, receipt in rows:
        store.execute("INSERT INTO answers VALUES (?, ?, 'answer', 'qna:2b3b5c56de32', ?, NULL, ?, ?, '{}', NULL, ?)",
                      (device_id, answer_id, "0" * 64, receipt["state"], json.dumps(receipt), NOW))
    return store


def rows_of(store):
    return {(row["device_id"], row["answer_id"]): (row["state"], row["receipt"])
            for row in store.execute("SELECT device_id, answer_id, state, receipt FROM answers")}


def test_the_answers_row_takes_the_receipt_and_its_state(store):
    answers_db(store, (DEVICE, ANSWER_ID, SENDING), ("aaaaaaaaaaaa", ANSWER_ID, SENDING))
    recorded = line_receipt("recorded", None, NOW, TZ)
    record_receipt(store, DEVICE, ANSWER_ID, recorded)
    rows = rows_of(store)
    assert rows[(DEVICE, ANSWER_ID)] == ("recorded", '{"state": "recorded", "code": null, "text": "✓ Recorded", '
                                                     f'"at": "{ts(NOW)}"}}')  # as written, not escaped
    assert rows[("aaaaaaaaaaaa", ANSWER_ID)] == ("sending", json.dumps(SENDING))


def test_an_answer_id_of_none_writes_no_row(store):
    answers_db(store, (DEVICE, ANSWER_ID, SENDING))
    before = rows_of(store)
    record_receipt(store, DEVICE, None, line_receipt("recorded", None, NOW, TZ))
    assert rows_of(store) == before


@pytest.mark.parametrize("state,written", [("held", True), ("sending", True), ("recorded", False),
                                           ("refused", False)])
def test_unsettled_only_leaves_a_settled_row_alone(store, state, written):
    receipt = {**SENDING, "state": state}
    answers_db(store, (DEVICE, ANSWER_ID, receipt))
    uncertain = line_receipt("uncertain", None, NOW, TZ)
    record_receipt(store, DEVICE, ANSWER_ID, uncertain, unsettled_only=True)
    assert rows_of(store)[(DEVICE, ANSWER_ID)][0] == ("uncertain" if written else state)


# The pseudo device (C0.5, C7.7; Task 11a of the notifier's plan): an answer and a message from a notification serve
# no device, and the store keeps their writes under `ha`.

def test_an_ha_answer_is_kept_under_the_pseudo_device():
    answer = {"answer_id": "a", "by": "ha", "device_id": None, "via": "watch", "path": "watch"}
    item = {"answer": answer}
    assert writer_of(answer) == "ha" and writer_of({"device_id": "7c1e2b9a40d3", "by": "app"}) == "7c1e2b9a40d3"
    assert writer_of({"via": "ha", "device_id": None}) == "ha" and writer_of({"via": "app", "device_id": "d"}) == "d"
    assert as_write(answer) == {**answer, "device_id": "ha", "path": "watch"}
    assert reply_of(as_write({**answer, "via": "iphone", "path": "notification"})["device_id"], "iphone", "a") == "app:ha:iphone:a"
    assert holds_answer(item, "ha", "a") and holds_answer(item, None, "a") and not holds_answer(item, "7c1e2b9a40d3", "a")
    assert as_write({"by": "app", "device_id": "d", "path": "screen"}) == {"by": "app", "device_id": "d", "path": "screen"}


def test_as_write_copies_an_ha_answer_and_gives_any_other_back():
    answer = {"answer_id": "a", "by": "ha", "device_id": None, "via": "iphone", "path": "notification", "choice": "1"}
    write = as_write(answer)
    assert write is not answer and (answer["device_id"], answer["path"]) == (None, "notification")  # as served
    assert (write["device_id"], write["path"], write["choice"]) == ("ha", "iphone", "1")
    apps = {"by": "app", "device_id": DEVICE, "path": "screen"}
    assert as_write(apps) is apps


def test_an_item_takes_an_ha_answers_receipt_under_either_spelling():
    recorded = line_receipt("recorded", None, NOW, TZ)
    for device_id in ("ha", None):
        item = item_with(answer_of(device_id=None))
        out = with_receipt(item, device_id, ANSWER_ID, recorded)
        assert out is not item and out["answer"]["receipt"] == recorded and out["answer"]["device_id"] is None
    apps = item_with(answer_of())
    assert with_receipt(apps, "ha", ANSWER_ID, recorded) is apps            # an app's answer is never the pseudo device's
    assert not holds_answer(item_with(answer_of(device_id=None)), "ha", OTHER_ID)
    assert not holds_answer(item_with(answer_of(device_id=None)), "ha", None)
