# gateway/tests/test_holds.py
import pytest
from agent_inbox.holds import Holds
from agent_inbox.appliers import HOLD_APPLIERS, Applier
from agent_inbox.api.app import build_app
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, get_item, events_after
from agent_inbox.vocab import GatewayError
from tests.helpers import run, client_for, signed, make_ctx, enrol, kept_as
from tests.helpers import events as logged

import asyncio
import json
import logging
import sqlite3
from agent_inbox import holds as holds_module
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.ids import new_uuid
from agent_inbox.lifecycle import close
from agent_inbox.pairing import revoke_device
from agent_inbox.readers.routerstore import RouterRow
from tests.fakes import FakeSources
from tests.helpers import router_row

T0 = 1794090010.0

def held_item(ctx):
    item = blank_item("qna:2b3b5c56de32", "poll", "menu")
    item.update(since="2026-11-07T22:08:10.000Z", state="held", stream=None)
    return put_item(ctx.db, item, T0, ctx.tag_key)

def test_place_cancel_and_apply(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); held_item(ctx)
    applied = []
    # The brief assigns HOLD_APPLIERS["answer"] outright; monkeypatch puts it back after the test, so that the answer
    # call's own applier (Task 31) is never left replaced for a test module that runs after this one. Amended for the
    # coordinator's ruling on Task 29 (in 30c): the registry is agent_inbox.appliers', its entries Appliers, and a
    # hold is applied only for a device that the roster holds active.
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(lambda c, hold: applied.append(hold["hold_id"]) or _done()))
    active(ctx, "7c1e2b9a40d3")
    holds = Holds(ctx)
    h = holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 3000, T0)
    assert (h["state"], h["due_at"], h["op"]) == ("held", "2026-11-07T22:20:13.000Z", "answer")
    with pytest.raises(GatewayError) as e:
        holds.cancel(h["hold_id"], "aaaaaaaaaaaa", T0 + 1)
    assert e.value.code == "hold_not_found"
    assert holds.cancel(h["hold_id"], "7c1e2b9a40d3", T0 + 1)["state"] == "cancelled"
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"
    h2 = holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 0, T0 + 2)
    assert [x["hold_id"] for x in run(holds.tick(T0 + 2))] == [h2["hold_id"]] and applied == [h2["hold_id"]]
    with pytest.raises(GatewayError) as e:
        holds.cancel(h2["hold_id"], "7c1e2b9a40d3", T0 + 3)
    assert e.value.code == "hold_applied"
    with pytest.raises(GatewayError) as e:
        holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 10001, T0)
    assert e.value.code == "invalid_hold"
    assert [ev["type"] for ev in events_after(ctx.db, 0, 50)].count("hold") == 4

async def _done():
    return None

def test_drops(tmp_path):
    ctx = make_ctx(tmp_path); held_item(ctx)
    holds = Holds(ctx)
    holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 3000, T0)
    (dropped,) = holds.drop_for_target("qna:2b3b5c56de32", {"by": "pane", "choice": "B"}, T0 + 1)
    assert dropped["reason"]["text"] == "Not sent: already answered at the terminal (B)"
    held_item(ctx)
    holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 3000, T0 + 2)
    assert holds.drop_pending_at_start(T0 + 3) == 1
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["reason"]["text"]) == ("open", "Not sent: gateway restarted")

def test_delete_call(tmp_path):
    ctx = make_ctx(tmp_path); held_item(ctx); d = enrol(ctx)
    ctx.holds = Holds(ctx)
    h = ctx.holds.place(d, "answer", "qna:2b3b5c56de32", 3000, T0)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "DELETE", f"/v1/holds/{h['hold_id']}", keyid=d + ".sig", scalar=1, created=int(T0))
            assert (r.status, await r.json()) == (200, {"hold_id": h["hold_id"], "state": "cancelled", "op": "answer",
                                                         "target": "qna:2b3b5c56de32"})
    run(go())


# Beyond the brief: C2.3's Hold as placed and persisted, the hold's bounds, who may cancel and what a second cancel
# answers, the receipts a cancel and a drop leave, every drop's line, the restart, the due order, a failed applier, a
# revoked device, the engine's listener, the loop and its streams, the audit, and the DELETE call's records.

TZ = "America/Los_Angeles"
DEVICE = "7c1e2b9a40d3"
ITEM = "qna:2b3b5c56de32"
ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
HOLD_KEYS = ["hold_id", "device_id", "op", "target", "targets", "state", "due_at", "reason"]  # C2.3, in its order

def active(ctx, device_id=DEVICE):
    """`device_id` an active device of the roster, as pairing leaves one, so that a hold it placed is applied: a hold
    whose device the roster does not hold active is void (the coordinator's ruling on Task 29, in 30c). The keys are
    any bytes, since the roster keeps only their hashes."""
    ctx.db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, roster_key, "
                   "created_at, paired_at) VALUES (?, 'iPhone', 'ios', 'secure-enclave', 'active', '[]', ?, ?, ?, ?)",
                   (device_id, b"sig:" + device_id.encode(), b"roster:" + device_id.encode(), T0, T0))
# A request's signature as api.app.request_sig gives it, for the records that keep one.
SIG = {"keyid": DEVICE + ".sig", "signature": "inbox=:AAAA:", "content_digest": "sha-256=:BBBB:",
       "signature_input": 'inbox=("@method" "@path" "@query" "content-digest");created=1794090010'}

def answer_held(ctx, item_id=ITEM, hold_ms=3000, now=T0, answer_id=ANSWER_ID, device=DEVICE, positron=False):
    """An item held with the app's answer, the answer's row of `answers` and its hold, as the answer call leaves them
    (Task 31): the hold."""
    hold = ctx.holds.place(device, "answer", item_id, hold_ms, now, answer_id=answer_id)
    receipt = {"state": "held", "code": None, "text": "Answered 1 · ares-pipeline · Undo", "at": ts(now)}
    item = blank_item(item_id, "poll", "menu")
    item.update(since="2026-11-07T22:08:10.000Z", state="held", stream=None, positron=positron, answer={
        "answer_id": answer_id, "by": "app", "device_id": device, "via": None, "path": "screen", "choice": "1",
        "condition": None, "text": None, "given_at": ts(now), "hold_id": hold["hold_id"], "due_at": hold["due_at"],
        "receipt": receipt, "decision": None})
    put_item(ctx.db, item, now, ctx.tag_key)
    ctx.db.execute("INSERT INTO answers VALUES (?, ?, 'answer', ?, ?, ?, 'held', ?, '{}', NULL, ?)",
                   (device, answer_id, item_id, "0" * 64, hold["hold_id"], json.dumps(receipt), now))
    return hold

def receipt_of(ctx, answer_id=ANSWER_ID, device=DEVICE):
    """The receipt that the answer's row of `answers` holds, and its `state` column beside it."""
    row = ctx.db.execute("SELECT state, receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                         (device, answer_id)).fetchone()
    receipt = json.loads(row["receipt"])
    assert row["state"] == receipt["state"]
    return receipt

def hold_events(ctx):
    return [event["data"] for event in events_after(ctx.db, 0, 500) if event["type"] == "hold"]

def recording(calls):
    """An applier that notes each hold it is given, and does nothing."""
    async def applier(ctx, hold):
        calls.append(hold["hold_id"])
    return applier

def records(ctx, *ops):
    return [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op IN (SELECT value FROM json_each(?)) ORDER BY seq", (json.dumps(ops),))]

from tests.helpers import until  # the whole-branch review's M64

# Placing a hold.

def test_a_hold_is_c2_3s_hold_persisted_with_its_due_time_and_announced_once(tmp_path):
    ctx = make_ctx(tmp_path)
    hold = ctx.holds.place(DEVICE, "answer", ITEM, 1234, T0, answer_id=ANSWER_ID)
    assert list(hold) == HOLD_KEYS
    assert hold == {"hold_id": hold["hold_id"], "device_id": DEVICE, "op": "answer", "target": ITEM, "targets": None,
                    "state": "held", "due_at": "2026-11-07T22:20:11.234Z", "reason": None}
    assert hold_events(ctx) == [hold]
    row = ctx.db.execute("SELECT * FROM holds").fetchone()
    assert (row["hold_id"], row["state"], row["due_at"], row["answer_id"], row["created_at"]) == (
        hold["hold_id"], "held", T0 + 1.234, ANSWER_ID, T0)
    batch = ctx.holds.place(DEVICE, "read-batch", "page:" + "4" * 32, 0, T0,
                            targets=["page:" + "4" * 32, "page:" + "5" * 32])
    assert (batch["targets"], batch["due_at"]) == (["page:" + "4" * 32, "page:" + "5" * 32], ts(T0))

@pytest.mark.parametrize("hold_ms", [-1, 10001, True, 3000.0, "3000", None])
def test_a_hold_outside_0_to_10_seconds_is_invalid_and_nothing_is_placed(tmp_path, hold_ms):
    ctx = make_ctx(tmp_path)
    with pytest.raises(GatewayError) as e:
        ctx.holds.place(DEVICE, "answer", ITEM, hold_ms, T0)
    assert e.value.code == "invalid_hold"
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0 and hold_events(ctx) == []

def test_the_bounds_themselves_are_holds_and_an_op_outside_c2_3_is_a_programming_error(tmp_path):
    ctx = make_ctx(tmp_path)
    assert [ctx.holds.place(DEVICE, "read", ITEM, ms, T0)["due_at"] for ms in (0, 10000)] == [ts(T0), ts(T0 + 10)]
    with pytest.raises(ValueError):
        ctx.holds.place(DEVICE, "answer-all", ITEM, 3000, T0)

def test_a_hold_and_its_record_are_written_together_or_not_at_all(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    def broken(db, body, now):
        raise sqlite3.OperationalError("disk I/O error")
    monkeypatch.setattr(holds_module, "append_audit", broken)
    with pytest.raises(sqlite3.OperationalError):
        ctx.holds.place(DEVICE, "answer", ITEM, 3000, T0)
    assert ctx.db.execute("SELECT COUNT(*) FROM holds").fetchone()[0] == 0 and hold_events(ctx) == []

# Cancelling a hold.

def test_only_the_placing_device_cancels_and_a_second_cancel_answers_the_first_ones_body(tmp_path):
    ctx = make_ctx(tmp_path)
    hold = answer_held(ctx)
    for hold_id, device in ((new_uuid(), DEVICE), (hold["hold_id"], "aaaaaaaaaaaa"), ("not a hold", DEVICE)):
        with pytest.raises(GatewayError) as e:
            ctx.holds.cancel(hold_id, device, T0 + 1)
        assert e.value.code == "hold_not_found"
    body = {"hold_id": hold["hold_id"], "state": "cancelled", "op": "answer", "target": ITEM}
    assert ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 1) == body
    assert ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 2) == body
    assert [event["state"] for event in hold_events(ctx)] == ["held", "cancelled"]

def test_a_cancel_brings_the_item_back_and_cancels_its_answers_receipt(tmp_path):
    ctx = make_ctx(tmp_path)
    hold = answer_held(ctx)
    ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 1)
    item = get_item(ctx.db, ITEM)
    cancelled = {"state": "cancelled", "code": None, "text": None, "at": ts(T0 + 1)}
    assert (item["state"], item["stream"], item["reason"], item["answer"]["receipt"]) == ("open", "rest", None,
                                                                                         cancelled)
    assert receipt_of(ctx) == cancelled
    assert (item["answer"]["answer_id"], item["answer"]["hold_id"], item["answer"]["due_at"]) == (ANSWER_ID, None, None)

def test_a_dropped_hold_has_nothing_to_undo(tmp_path):
    ctx = make_ctx(tmp_path)
    hold = answer_held(ctx)
    ctx.holds.drop_for_target(ITEM, None, T0 + 1)
    with pytest.raises(GatewayError) as e:
        ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 2)
    assert e.value.code == "hold_not_found"

def test_an_item_the_engine_closed_during_the_hold_stays_closed_when_the_hold_ends(tmp_path):
    ctx = make_ctx(tmp_path)
    for item_id, end in (("qna:000000000001", "cancel"), ("qna:000000000002", "drop"), ("qna:000000000003", "restart")):
        hold = answer_held(ctx, item_id=item_id, answer_id=new_uuid())
        put_item(ctx.db, close(get_item(ctx.db, item_id), "answered_on_discord", "answered_on_discord", T0 + 1, TZ),
                 T0 + 1, ctx.tag_key)
        if end == "cancel":
            ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 2)
        elif end == "drop":
            ctx.holds.drop_for_target(item_id, None, T0 + 2)
        else:
            ctx.holds.drop_pending_at_start(T0 + 2)
        item = get_item(ctx.db, item_id)
        assert (item["state"], item["stream"], item["reason"]["text"]) == ("answered_on_discord", None,
                                                                           "Answered on Discord")
        assert item["answer"]["receipt"]["state"] == ("cancelled" if end == "cancel" else "dropped")
        assert (item["answer"]["hold_id"], item["answer"]["due_at"]) == (None, None)  # held no more (C1.2; M10, M13)

# Dropping a hold.

WINNER = {"device_id": None, "via": None, "at": "2026-11-08T17:00:00.000Z"}  # C3.1's other keys

@pytest.mark.parametrize("winner,text", [
    (None, "Not sent"),
    ({**WINNER, "by": "nobody", "choice": "2"}, "Not sent"),  # a `by` outside C1.2's, which C11.1 has no line for
    ({**WINNER, "by": "steward-default", "choice": "A", "at": "17:00Z"}, "Not sent"),  # a stamp no line can print
    ({**WINNER, "by": "discord", "choice": "2"}, "Not sent: already answered on Discord: 2"),
    ({**WINNER, "by": "pane", "choice": "B"}, "Not sent: already answered at the terminal (B)"),
    ({**WINNER, "by": "pane", "choice": None}, "Not sent: already answered at the terminal"),
    ({**WINNER, "by": "worker", "choice": "B"}, "Not sent: already answered at the terminal (B)"),
    ({**WINNER, "by": "unknown", "choice": "1"}, "Not sent: already answered at the terminal (1)"),
    ({**WINNER, "by": "ha", "via": "watch", "choice": "1"}, "Not sent: already answered from a notification: 1"),
    ({**WINNER, "by": "policy", "choice": "1"}, "Not sent: approved by your standing policy"),
    ({**WINNER, "by": "app", "device_id": "aaaaaaaaaaaa", "choice": "1"},
     "Not sent: already answered on another device: 1"),
    ({**WINNER, "by": "steward-default", "choice": "A", "default": "hold"}, "Not sent: default applied 17:00Z: hold"),
    ({**WINNER, "by": "steward-default", "choice": "A", "default": None}, "Not sent: default applied 17:00Z"),
])
def test_a_drop_says_why_by_the_winners_line_and_its_answers_receipt_says_the_same(tmp_path, winner, text):
    ctx = make_ctx(tmp_path)
    hold = answer_held(ctx)
    (dropped,) = ctx.holds.drop_for_target(ITEM, winner, T0 + 1)
    reason = {"code": "resolved", "text": text, "at": ts(T0 + 1)}
    assert (dropped["hold_id"], dropped["state"], dropped["reason"]) == (hold["hold_id"], "dropped", reason)
    assert hold_events(ctx)[-1] == dropped
    answer = get_item(ctx.db, ITEM)["answer"]
    assert receipt_of(ctx) == answer["receipt"] == {"state": "dropped", **reason}
    assert (answer["answer_id"], answer["hold_id"], answer["due_at"]) == (ANSWER_ID, None, None)  # as an applied one's

def test_a_drop_names_the_winning_device_by_the_roster_and_quotes_no_positron_default(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    answer_held(ctx, item_id="qna:000000000001")
    answer_held(ctx, item_id="qna:000000000002", answer_id=new_uuid(), positron=True)
    (named,) = ctx.holds.drop_for_target("qna:000000000001", {**WINNER, "by": "app", "device_id": d, "choice": "1"},
                                         T0 + 1)
    assert named["reason"]["text"] == "Not sent: already answered on iPhone: 1"
    default = {**WINNER, "by": "steward-default", "choice": "A", "default": "hold"}
    (positron,) = ctx.holds.drop_for_target("qna:000000000002", default, T0 + 1)
    assert positron["reason"]["text"] == "Not sent: default applied 17:00Z"
    held_item(ctx)
    ctx.db.execute("DELETE FROM items WHERE id = ?", (ITEM,))  # an item no longer stored is taken as Positron's
    ctx.holds.place(DEVICE, "answer", ITEM, 3000, T0)
    (gone,) = ctx.holds.drop_for_target(ITEM, default, T0 + 1)
    assert gone["reason"]["text"] == "Not sent: default applied 17:00Z"

def test_drop_for_target_drops_only_the_pending_holds_on_that_target(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)  # amended for the coordinator's ruling on Task 29 (in 30c): only an active device's hold applies
    monkeypatch.setitem(HOLD_APPLIERS, "read", Applier(recording([])))
    applied = ctx.holds.place(DEVICE, "read", ITEM, 0, T0)
    run(ctx.holds.tick(T0))
    cancelled = ctx.holds.place(DEVICE, "read", ITEM, 3000, T0)
    ctx.holds.cancel(cancelled["hold_id"], DEVICE, T0)
    other = ctx.holds.place(DEVICE, "read", "qna:000000000001", 3000, T0)
    first = ctx.holds.place(DEVICE, "read", ITEM, 3000, T0)
    second = ctx.holds.place(DEVICE, "read", ITEM, 1000, T0)
    dropped = ctx.holds.drop_for_target(ITEM, None, T0 + 1)
    assert [hold["hold_id"] for hold in dropped] == [second["hold_id"], first["hold_id"]]  # in due order
    states = dict(ctx.db.execute("SELECT hold_id, state FROM holds").fetchall())
    assert [states[hold["hold_id"]] for hold in (applied, cancelled, other)] == ["applied", "cancelled", "held"]
    assert ctx.holds.drop_for_target(ITEM, None, T0 + 2) == []

def test_attach_drops_the_hold_of_an_item_the_engine_closes_at_the_clocks_time(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**router_row())]))
    ctx.holds.attach(engine)
    run(engine.tick())
    item = get_item(ctx.db, ITEM)
    put_item(ctx.db, {**item, "state": "held", "stream": None}, T0, ctx.tag_key)
    hold = ctx.holds.place(DEVICE, "answer", ITEM, 3000, T0)
    ctx.clock.advance(1)
    engine.sources = FakeSources(now=T0 + 1, router_rows=[RouterRow(**router_row(
        status="recorded", reply="1435990000000000000", choice=2))])
    run(engine.tick())
    assert hold_events(ctx)[-1] == {**hold, "state": "dropped", "reason": {
        "code": "resolved", "text": "Not sent: already answered on Discord: 2", "at": ts(T0 + 1)}}
    assert get_item(ctx.db, ITEM)["state"] == "answered_on_discord"

# The restart.

def test_a_restart_drops_every_pending_hold_whatever_its_due_time_and_applies_none(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)  # amended for the coordinator's ruling on Task 29 (in 30c): only an active device's hold applies
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    pending = answer_held(ctx)
    overdue = answer_held(ctx, item_id="qna:000000000001", hold_ms=1000, answer_id=new_uuid())
    done = answer_held(ctx, item_id="qna:000000000002", hold_ms=0, answer_id=new_uuid())
    run(ctx.holds.tick(T0))
    undone = answer_held(ctx, item_id="qna:000000000003", answer_id=new_uuid())
    ctx.holds.cancel(undone["hold_id"], DEVICE, T0)
    assert ctx.holds.drop_pending_at_start(T0 + 600) == 2
    reason = {"code": "restart", "text": "Not sent: gateway restarted", "at": ts(T0 + 600)}
    for hold in (pending, overdue):  # an answer's hold: its answer is kept, and tried again (C8.21; J90)
        item = get_item(ctx.db, hold["target"])
        assert (item["state"], item["stream"], item["reason"]) == kept_as(item["answer"]["receipt"], "restart")
        assert item["state"] == "delivering" and item["answer"]["hold_id"] is None
    assert kept_as(receipt_of(ctx), "restart")[0] == "delivering"
    assert [event["reason"] for event in hold_events(ctx)[-2:]] == [reason, reason]  # the holds themselves are dropped
    assert [(event["hold_id"], event["reason"]) for event in hold_events(ctx)[-2:]] == [
        (overdue["hold_id"], reason), (pending["hold_id"], reason)]
    assert ctx.holds.drop_pending_at_start(T0 + 601) == 0
    assert run(ctx.holds.tick(T0 + 601)) == [] and calls == [done["hold_id"]]

# Applying a hold.

def test_tick_applies_every_hold_now_due_in_due_order_and_no_other(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)  # amended for the coordinator's ruling on Task 29 (in 30c): only an active device's hold applies
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "read", Applier(recording(calls)))
    late = ctx.holds.place(DEVICE, "read", "qna:000000000001", 5000, T0, answer_id=ANSWER_ID)
    early = ctx.holds.place(DEVICE, "read", "qna:000000000002", 1000, T0)
    later = ctx.holds.place(DEVICE, "read", "qna:000000000003", 10000, T0)
    applied = run(ctx.holds.tick(T0 + 5))
    # amended for the coordinator's rulings on Tasks 32 and 34 (in 35c): the applier gets the hold's note and prior state
    assert applied == [{**early, "state": "applied", "answer_id": None, "note": None, "prior_state": None},
                       {**late, "state": "applied", "answer_id": ANSWER_ID, "note": None, "prior_state": None}]
    assert calls == [early["hold_id"], late["hold_id"]]
    assert hold_events(ctx)[-2:] == [{**early, "state": "applied"}, {**late, "state": "applied"}]
    assert run(ctx.holds.tick(T0 + 5)) == []
    assert [hold["hold_id"] for hold in run(ctx.holds.tick(T0 + 10))] == [later["hold_id"]]

# Amended for the coordinator's ruling on Task 29 (in 30c): an op that no applier takes is no failed applier, but a
# hold that is dropped Not sent (test_a_hold_whose_op_has_no_applier_is_dropped_not_sent_and_logged).
@pytest.mark.parametrize("op,error", [("answer", "runtimeerror")])
def test_a_failed_applier_is_logged_by_its_class_and_leaves_the_item_uncertain_never_retried(tmp_path, monkeypatch,
                                                                                           caplog, op, error):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    active(ctx)  # amended for the coordinator's ruling on Task 29 (in 30c): only an active device's hold applies
    calls = []
    async def failing(c, hold):
        calls.append(hold["hold_id"])
        # amended for M41 of the whole-branch review: it fails once it has moved its item, so that it may have sent
        put_item(c.db, {**get_item(c.db, hold["target"]), "state": "sending"}, T0, c.tag_key)
        raise RuntimeError("ghp_0123456789abcdef: the session's own words")
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(failing))
    hold = answer_held(ctx, hold_ms=0)
    ctx.clock.advance(5)
    assert [applied["hold_id"] for applied in run(ctx.holds.tick(T0))] == [hold["hold_id"]]
    item = get_item(ctx.db, ITEM)
    uncertain = {"state": "uncertain", "code": None, "text": "Uncertain: check the session", "at": ts(T0 + 5)}
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("uncertain", "rest",
                                                                      "Uncertain: check the session")
    assert item["answer"]["receipt"] == receipt_of(ctx) == uncertain
    logged = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [(line["event"], line["hold"], line["op"], line["error"]) for line in logged] == [
        ("holds.apply_failed", hold["hold_id"], op, error)]
    assert "ghp_" not in caplog.text and "words" not in caplog.text
    assert run(ctx.holds.tick(T0 + 60)) == [] and len(calls) == (op == "answer")
    with pytest.raises(GatewayError) as e:
        ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 61)
    assert e.value.code == "hold_applied"

def test_a_failed_applier_leaves_an_item_it_settled_as_it_left_it(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)  # amended for the coordinator's ruling on Task 29 (in 30c): only an active device's hold applies
    async def settles_then_fails(c, hold):
        item = get_item(c.db, hold["target"])
        put_item(c.db, close(item, "answered", "answered", T0, TZ, key="1", secs=3), T0, c.tag_key)
        c.db.execute("UPDATE answers SET state = 'recorded', receipt = ?",
                     (json.dumps({"state": "recorded", "code": None, "text": "✓ Recorded", "at": ts(T0)}),))
        raise RuntimeError("after the outcome")
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(settles_then_fails))
    answer_held(ctx, hold_ms=0)
    run(ctx.holds.tick(T0))
    assert get_item(ctx.db, ITEM)["state"] == "answered" and receipt_of(ctx)["state"] == "recorded"

def test_a_revoked_devices_hold_is_void_and_never_applied(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    d = enrol(ctx)
    hold = answer_held(ctx, device=d)
    revoke_device(ctx.db, d, T0 + 1)
    assert run(ctx.holds.tick(T0 + 3)) == [] and calls == []
    reason = {"code": "revoked", "text": "Not sent", "at": ts(T0 + 3)}
    assert hold_events(ctx)[-1] == {**hold, "state": "dropped", "reason": reason}
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"]) == ("open", {"state": "dropped", **reason})
    assert receipt_of(ctx, device=d) == {"state": "dropped", **reason}

# The loop and the event streams.

def test_the_loop_applies_holds_as_they_fall_due_and_one_slow_owner_holds_up_no_other(tmp_path, monkeypatch):
    # Amended for the coordinator's ruling on Task 29 (in 30c): a hold of 0 takes effect in the call that placed it, so
    # the loop's own are holds of a second, the clock moved past each; and only an active device's hold applies.
    ctx = make_ctx(tmp_path)
    active(ctx)
    started = []
    async def go():
        stop, release = asyncio.Event(), asyncio.Event()
        async def applier(c, hold):
            started.append(hold["target"])
            if hold["target"] == "qna:000000000001":
                await release.wait()  # an owner that takes its time, as a router call may for 90 s
        monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(applier))
        ctx.holds.place(DEVICE, "answer", "qna:000000000001", 1000, ctx.clock.now())
        ctx.clock.advance(1)
        loop = asyncio.create_task(ctx.holds.run(stop))
        await until(lambda: started == ["qna:000000000001"])
        ctx.holds.place(DEVICE, "answer", "qna:000000000002", 1000, ctx.clock.now())
        ctx.clock.advance(1)
        await until(lambda: started == ["qna:000000000001", "qna:000000000002"])
        ctx.drain.close()
        stop.set()
        await asyncio.sleep(0.05)
        assert not loop.done()  # it waits for the applier still at work
        assert ctx.db.execute("SELECT count(*) FROM holds WHERE state='held'").fetchone()[0] == 0
        assert ctx.holds.drain_pending() == 2  # both applied holds are still in the outcome-check window
        assert ctx.drain.state().pending > 0  # an applied hold can still have a live applier
        assert not ctx.drain.state().accounted_idle
        release.set()
        await asyncio.wait_for(loop, 5)
        assert ctx.drain.state().accounted_idle
    run(go())
    assert dict(ctx.db.execute("SELECT target, state FROM holds").fetchall()) == {
        "qna:000000000001": "applied", "qna:000000000002": "applied"}

def test_each_hold_event_wakes_the_event_streams(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)  # amended for the coordinator's ruling on Task 29 (in 30c): only an active device's hold applies
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording([])))
    async def wakes(write):
        waiting = asyncio.create_task(ctx.bus.wait(30))
        await asyncio.sleep(0)
        result = write()
        if asyncio.iscoroutine(result):
            await result
        await asyncio.wait_for(waiting, 2)  # a stream not woken would wait its 30 s
    async def go():
        first = answer_held(ctx)
        await wakes(lambda: answer_held(ctx, item_id="qna:000000000001", answer_id=new_uuid()))
        await wakes(lambda: ctx.holds.cancel(first["hold_id"], DEVICE, T0))
        await wakes(lambda: ctx.holds.drop_for_target("qna:000000000001", None, T0))
        # Amended for the coordinator's ruling on Task 29 (in 30c): a hold of 0 placed on the loop takes effect in the
        # call that placed it, so the tick's is a hold of a second.
        answer_held(ctx, item_id="qna:000000000002", hold_ms=1000, answer_id=new_uuid())
        await wakes(lambda: ctx.holds.tick(T0 + 1))
        answer_held(ctx, item_id="qna:000000000003", answer_id=new_uuid())
        await wakes(lambda: ctx.holds.drop_pending_at_start(T0))
    run(go())

# The audit.

def test_each_move_of_a_hold_is_recorded_with_its_ids_and_no_text(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)  # amended for the coordinator's ruling on Task 29 (in 30c): only an active device's hold applies
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording([])))
    # a batch whose target's resolving drops it, so that a resolved drop's record shows the batch's targets: the real
    # read-batch's hold is left by its target's resolving (`Applier.drop_when_resolved`; the review of Task 32)
    monkeypatch.setitem(HOLD_APPLIERS, "read-batch", Applier(recording([])))
    first = ctx.holds.place(DEVICE, "answer", ITEM, 3000, T0, answer_id=ANSWER_ID, request_sig=SIG)
    ctx.holds.cancel(first["hold_id"], DEVICE, T0 + 1, request_sig=SIG)
    second = ctx.holds.place(DEVICE, "answer", ITEM, 0, T0 + 2)
    run(ctx.holds.tick(T0 + 2))
    batch = ctx.holds.place(DEVICE, "read-batch", "page:" + "4" * 32, 3000, T0 + 3,
                            targets=["page:" + "4" * 32, "page:" + "5" * 32])
    ctx.holds.drop_for_target("page:" + "4" * 32, {**WINNER, "by": "pane", "choice": "B"}, T0 + 4)
    got = records(ctx, "hold-place", "hold-cancel", "hold-apply", "hold-drop")
    ids = {"device_id": DEVICE, "hold_id": first["hold_id"], "hold_op": "answer", "target": ITEM, "targets": None,
           "answer_id": ANSWER_ID}
    assert got[0] == {"op": "hold-place", "at": ts(T0), **ids, "verdict": "accepted", **SIG, "seq": got[0]["seq"]}
    assert got[1] == {"op": "hold-cancel", "at": ts(T0 + 1), **ids, "verdict": "accepted", "replayed": False, **SIG,
                      "seq": got[1]["seq"]}
    assert [(record["op"], record["hold_id"], record.get("code"), record.get("keyid")) for record in got[2:]] == [
        ("hold-place", second["hold_id"], None, None), ("hold-apply", second["hold_id"], None, None),
        ("hold-place", batch["hold_id"], None, None), ("hold-drop", batch["hold_id"], "resolved", None)]
    assert got[-1]["targets"] == ["page:" + "4" * 32, "page:" + "5" * 32]
    assert all("Not sent" not in json.dumps(record) for record in got)

def test_the_delete_call_records_each_verdict_with_the_requests_signature(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); held_item(ctx)
    d, ipad = enrol(ctx), enrol(ctx, sig=4)  # the iPad active: the iPhone approves it (Task 31)
    monkeypatch.setitem(HOLD_APPLIERS, "read", Applier(recording([])))
    hold = ctx.holds.place(d, "answer", ITEM, 3000, T0)
    done = ctx.holds.place(d, "read", "qna:000000000001", 0, T0)
    run(ctx.holds.tick(T0))
    body = {"hold_id": hold["hold_id"], "state": "cancelled", "op": "answer", "target": ITEM}
    async def go():
        async with client_for(build_app(ctx)) as c:
            async def delete(hold_id, device=d, scalar=1):
                r = await signed(c, "DELETE", f"/v1/holds/{hold_id}", keyid=device + ".sig", scalar=scalar,
                                 created=int(T0))
                got = await r.json()
                return r.status, got["error"]["code"] if "error" in got else got
            assert await delete(hold["hold_id"], ipad, 4) == (404, "hold_not_found")
            assert await delete(hold["hold_id"]) == await delete(hold["hold_id"]) == (200, body)
            assert await delete(done["hold_id"]) == (409, "hold_applied")
            assert await delete("x" * 40) == (404, "hold_not_found")
    run(go())
    got = records(ctx, "hold-cancel")
    assert [(record["device_id"], record["hold_id"], record["verdict"], record.get("code"), record.get("replayed"))
            for record in got] == [(ipad, hold["hold_id"], "refused", "hold_not_found", None),
                                   (d, hold["hold_id"], "accepted", None, False),
                                   (d, hold["hold_id"], "accepted", None, True),
                                   (d, done["hold_id"], "refused", "hold_applied", None),
                                   (d, None, "refused", "hold_not_found", None)]
    assert [record["keyid"] for record in got] == [ipad + ".sig"] + [d + ".sig"] * 4
    assert all(record["signature"].startswith("inbox=:") and record["content_digest"].startswith("sha-256=:")
               and record["signature_input"].startswith("inbox=(") for record in got)
    assert get_item(ctx.db, ITEM)["state"] == "open"


# The coordinator's rulings on Tasks 26 and 29 (applied in Task 30c): the registry in a domain module, a hold that may
# not take effect dropped Not sent and never guessed applied, the record of a failed applier, a malformed winner and a
# malformed store at a restart, a hold of 0, the ops' on_drop hooks, a device that is not active, the app's own answer,
# and the tests the Task 29 review found missing.

import os
import subprocess
import sys
from pathlib import Path
from agent_inbox.limits import make_kill_switch

GATEWAY = Path(__file__).parents[1]

def holds_of(ctx):
    return dict(ctx.db.execute("SELECT hold_id, state FROM holds").fetchall())

def test_the_hold_manager_imports_nothing_of_the_web_layer():
    code = "import sys, agent_inbox.holds; print(sorted(m for m in sys.modules if m.split('.')[0] in " \
           "('aiohttp', 'yarl') or m.startswith('agent_inbox.api')))"
    done = subprocess.run([sys.executable, "-c", code], cwd=GATEWAY, capture_output=True, text=True, check=True,
                          env={**os.environ, "PYTHONPATH": str(GATEWAY)})
    assert done.stdout.strip() == "[]"

def test_a_hold_whose_op_has_no_applier_is_dropped_not_sent_and_logged(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    active(ctx)
    monkeypatch.delitem(HOLD_APPLIERS, "digest", raising=False)  # an op that no applier takes
    hold = answer_held(ctx, hold_ms=0)
    ctx.db.execute("UPDATE holds SET op = 'digest'")
    assert run(ctx.holds.tick(T0)) == []
    reason = {"code": "not_sent", "text": "Not sent", "at": ts(T0)}
    assert hold_events(ctx)[-1] == {**hold, "op": "digest", "state": "dropped", "reason": reason}
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["stream"], item["answer"]["receipt"]) == ("open", "rest", {"state": "dropped",
                                                                                         **reason})
    assert receipt_of(ctx) == {"state": "dropped", **reason}
    assert [(e["event"], e["hold"], e["op"]) for e in logged(caplog)] == [("holds.no_applier", hold["hold_id"],
                                                                           "digest")]
    with pytest.raises(GatewayError) as e:
        ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 1)
    assert e.value.code == "hold_not_found"  # never applied: nothing to undo

@pytest.mark.parametrize("stand", ["kill_switch", "breaker"])
def test_a_hold_that_falls_due_while_writes_are_refused_is_dropped_not_sent_and_never_applied(tmp_path, monkeypatch,
                                                                                            stand):
    ctx = make_ctx(tmp_path)
    active(ctx)
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    hold = answer_held(ctx)
    if stand == "kill_switch":
        assert make_kill_switch(ctx.cfg)  # `agent-inbox disable`, after the hold was placed
    else:
        for _ in range(3):
            ctx.switches.note_digest_mismatch(T0 + 1)
    assert run(ctx.holds.tick(T0 + 3)) == [] and calls == []
    reason = {"code": "not_sent", "text": "Not sent", "at": ts(T0 + 3)}
    assert hold_events(ctx)[-1] == {**hold, "state": "dropped", "reason": reason}
    # The hold is dropped, never applied; its answer is kept until the switch is lifted (C8.21; J90)
    cause = "writes_disabled" if stand == "kill_switch" else "breaker_tripped"
    assert (get_item(ctx.db, ITEM)["state"], None, None) == kept_as(receipt_of(ctx), cause)
    assert [record["code"] for record in records(ctx, "hold-drop")] == ["not_sent"]

def test_a_failed_applier_leaves_a_record_of_its_class(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def failing(c, hold):
        # amended for M41 of the whole-branch review: it fails once it has moved its item, so that it may have sent
        put_item(c.db, {**get_item(c.db, hold["target"]), "state": "sending"}, T0, c.tag_key)
        raise TimeoutError("the session's own words")
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(failing))
    hold = answer_held(ctx, hold_ms=0)
    run(ctx.holds.tick(T0))
    (record,) = records(ctx, "hold-uncertain")
    assert {k: record[k] for k in ("hold_id", "hold_op", "target", "answer_id", "device_id", "code")} == {
        "hold_id": hold["hold_id"], "hold_op": "answer", "target": ITEM, "answer_id": ANSWER_ID, "device_id": DEVICE,
        "code": "timeouterror"}
    assert "words" not in json.dumps(record)

def test_a_failed_applier_that_left_its_item_sending_leaves_it_uncertain(tmp_path, monkeypatch):
    # The state an answer's applier leaves before its first await (Tasks 31 to 35): the item out of `held`.
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def sends_then_fails(c, hold):
        item = get_item(c.db, hold["target"])
        put_item(c.db, {**item, "state": "sending"}, T0, c.tag_key)
        await asyncio.sleep(0)
        raise ConnectionError("lost")
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(sends_then_fails))
    answer_held(ctx, hold_ms=0)
    run(ctx.holds.tick(T0))
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"]["state"], receipt_of(ctx)["state"]) == ("uncertain",) * 3

def test_a_malformed_winner_is_logged_by_a_code_and_drops_its_hold_not_sent(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    answer_held(ctx)
    (dropped,) = ctx.holds.drop_for_target(ITEM, {**WINNER, "by": "nobody", "choice": "2"}, T0 + 1)
    assert dropped["reason"]["text"] == "Not sent"
    assert [(e["event"], e["target"], e["error"]) for e in logged(caplog)] == [("holds.bad_winner", ITEM, "keyerror")]

def test_a_restart_drops_each_hold_alone_and_a_malformed_item_loses_only_its_own(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    good = answer_held(ctx, item_id="qna:000000000001", answer_id=new_uuid())
    bad = answer_held(ctx, item_id="qna:000000000002", answer_id=new_uuid())
    ctx.db.execute("UPDATE items SET data = '{' WHERE id = 'qna:000000000002'")  # a row the store cannot read back
    assert ctx.holds.drop_pending_at_start(T0 + 600) == 2
    assert holds_of(ctx) == {good["hold_id"]: "dropped", bad["hold_id"]: "dropped"}
    kept = get_item(ctx.db, "qna:000000000001")                      # the one that can be read: its answer kept
    assert (kept["state"], kept["stream"], kept["reason"]) == kept_as(kept["answer"]["receipt"], "restart")
    assert [(e["event"], e["hold"], e["error"]) for e in logged(caplog) if e["event"].startswith("holds.")] == [
        ("holds.restart_failed", bad["hold_id"], "jsondecodeerror")]
    assert [event["hold_id"] for event in hold_events(ctx)[-2:]] == [good["hold_id"], bad["hold_id"]]
    assert run(ctx.holds.tick(T0 + 601)) == []

def test_a_hold_of_0_takes_effect_in_the_call_that_placed_it(tmp_path, monkeypatch):
    # C3.1: a hold of 0 takes effect at once. The placing call's own tick begins it as soon as the call next yields,
    # with no wait for the loop's next look, and its applier runs under the hold manager, which `run` waits for.
    ctx = make_ctx(tmp_path)
    active(ctx)
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    async def go():
        placed = answer_held(ctx, hold_ms=0)  # the placing call
        later = answer_held(ctx, item_id="qna:000000000001", hold_ms=3000, answer_id=new_uuid())
        assert holds_of(ctx)[placed["hold_id"]] == "held"
        await asyncio.sleep(0)
        assert holds_of(ctx) == {placed["hold_id"]: "applied", later["hold_id"]: "held"}
        await asyncio.sleep(0)
        assert calls == [placed["hold_id"]]
        with pytest.raises(GatewayError) as e:
            ctx.holds.cancel(placed["hold_id"], DEVICE, T0)
        assert e.value.code == "hold_applied"
        return placed["hold_id"]
    placed = run(go())
    assert [record["hold_id"] for record in records(ctx, "hold-apply")] == [placed]

def test_an_ops_on_drop_hook_is_told_of_its_hold_at_a_cancel_a_drop_and_a_restart(tmp_path, monkeypatch):
    # Task 34 registers the message hold's, to settle the message's delivery: each in the transaction of the hold's end.
    ctx = make_ctx(tmp_path)
    told = []
    def on_drop(c, hold):
        told.append((hold["hold_id"], hold["state"], (hold["reason"] or {}).get("code"), hold["answer_id"],
                     c.db.in_transaction))
    monkeypatch.setitem(HOLD_APPLIERS, "message", Applier(recording([]), on_drop=on_drop))
    chat = "chat:0a1b2c3d-1794000000"
    cancelled = ctx.holds.place(DEVICE, "message", chat, 3000, T0, answer_id=ANSWER_ID)
    ctx.holds.cancel(cancelled["hold_id"], DEVICE, T0 + 1)
    resolved = ctx.holds.place(DEVICE, "message", chat, 3000, T0)
    ctx.holds.drop_for_target(chat, None, T0 + 1)
    restarted = ctx.holds.place(DEVICE, "message", chat, 3000, T0)
    ctx.holds.drop_pending_at_start(T0 + 2)
    assert told == [(cancelled["hold_id"], "cancelled", None, ANSWER_ID, True),
                    (resolved["hold_id"], "dropped", "resolved", None, True),
                    (restarted["hold_id"], "dropped", "restart", None, True)]

def test_a_hold_of_a_device_the_roster_does_not_hold_active_is_void(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)  # DEVICE is no enrolled device here: whose hold it is cannot be told, and it fails closed
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    answer_held(ctx)
    assert run(ctx.holds.tick(T0 + 3)) == [] and calls == []
    assert hold_events(ctx)[-1]["reason"] == {"code": "revoked", "text": "Not sent", "at": ts(T0 + 3)}

@pytest.mark.parametrize("status", ["resolved_elsewhere", "recorded"])
def test_the_engine_settling_the_apps_own_answer_leaves_its_hold(tmp_path, status):
    # Rule 1 reads the router's row of the answer that this hold carries: its own reply is no answer that won over it.
    # Amended for the residual round's ruling on F6's extras: while the item is still `held`, a row that left `pending`
    # under its own answer's reply, `recorded`, credits that answer nothing, since no call of the gateway's wrote it,
    # and the item is answered in the pane with no winner, which drops the answer's hold too; a row gone
    # `resolved_elsewhere` under that reply still names the answer as the winner, and its hold is left.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, FakeSources(now=T0, router_rows=[RouterRow(**router_row())]))
    ctx.holds.attach(engine)
    run(engine.tick())
    own = ctx.holds.place(DEVICE, "answer", ITEM, 3000, T0, answer_id=ANSWER_ID)
    other = ctx.holds.place("aaaaaaaaaaaa", "read", ITEM, 3000, T0)  # another device's, on the same item
    answer = {"answer_id": ANSWER_ID, "by": "app", "device_id": DEVICE, "via": None, "path": "screen", "choice": "1",
              "condition": None, "text": None, "given_at": ts(T0), "hold_id": own["hold_id"], "due_at": own["due_at"],
              "receipt": {"state": "held", "code": None, "text": "Answered 1 · ares-pipeline · Undo", "at": ts(T0)},
              "decision": None}
    put_item(ctx.db, {**get_item(ctx.db, ITEM), "state": "held", "stream": None, "answer": answer}, T0, ctx.tag_key)
    reply = f"app:{DEVICE}:screen:{ANSWER_ID}"
    engine.sources = FakeSources(now=T0 + 1, router_rows=[RouterRow(**router_row(status=status, reply=reply,
                                                                                    choice=1))])
    run(engine.tick())
    item = get_item(ctx.db, ITEM)
    if status == "recorded":
        assert (item["state"], item["reason"]["code"]) == ("resolved_elsewhere", "answered_in_pane")
        assert holds_of(ctx) == {own["hold_id"]: "dropped", other["hold_id"]: "dropped"}
    else:
        assert item["state"] == "resolved_elsewhere"
        assert holds_of(ctx) == {own["hold_id"]: "held", other["hold_id"]: "dropped"}

def test_the_loops_failed_look_is_logged_and_the_next_look_tries_again(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setattr(holds_module, "POLL_S", 0.01)
    ctx = make_ctx(tmp_path)
    active(ctx)
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    tick, looks = Holds.tick, []
    async def flaky(self, now):
        looks.append(now)
        if len(looks) == 1:
            raise sqlite3.OperationalError("database is locked")
        return await tick(self, now)
    monkeypatch.setattr(Holds, "tick", flaky)
    hold = answer_held(ctx, hold_ms=1000)
    ctx.clock.advance(1)
    async def go():
        stop = asyncio.Event()
        loop = asyncio.create_task(ctx.holds.run(stop))
        await until(lambda: calls == [hold["hold_id"]])
        stop.set()
        await asyncio.wait_for(loop, 5)
    run(go())
    assert [(e["event"], e["error"]) for e in logged(caplog)][:1] == [("holds.tick_failed", "operationalerror")]

def test_a_batch_hold_returns_each_of_its_held_items_when_it_ends(tmp_path):
    ctx = make_ctx(tmp_path)
    pages = ["page:" + "4" * 32, "page:" + "5" * 32, "page:" + "6" * 32]
    for page_id in pages:
        item = blank_item(page_id, "notice", "page")
        item.update(since="2026-11-07T22:08:10.000Z", ask="Progress stalled", state="held", stream=None)
        put_item(ctx.db, item, T0, ctx.tag_key)
    batch = ctx.holds.place(DEVICE, "read-batch", pages[0], 3000, T0, targets=pages)
    ctx.holds.cancel(batch["hold_id"], DEVICE, T0 + 1)
    assert [get_item(ctx.db, page_id)["state"] for page_id in pages] == ["open", "open", "open"]

# Amended for the coordinator's ruling on Task 33 (in 35c), which takes back the store-busy drop of a message's hold
# after `applied` (`drop_applied`, and its three tests here): the one move out of `applied` is the drop of a hold
# whose applier sent nothing (the tests of the rulings on Tasks 30c and 31, at the end of this module).

def test_a_cancel_and_its_record_are_written_together_or_not_at_all(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    hold = answer_held(ctx)
    def broken(db, body, now):
        raise sqlite3.OperationalError("disk I/O error")
    monkeypatch.setattr(holds_module, "append_audit", broken)
    with pytest.raises(sqlite3.OperationalError):
        ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 1)
    assert holds_of(ctx) == {hold["hold_id"]: "held"}
    assert (get_item(ctx.db, ITEM)["state"], receipt_of(ctx)["state"]) == ("held", "held")
    assert [event["state"] for event in hold_events(ctx)] == ["held"]

# The review of Task 32: an item back in its run keeps its return's mark, and a batch's hold outlives its target.

@pytest.mark.parametrize("end", ["cancel", "drop", "restart"])
def test_an_item_back_in_its_run_after_its_hold_keeps_its_returns_mark(tmp_path, end):
    # An item that came back once after Mark read comes back no more (the coordinator's ruling on Task 24): a hold that
    # took no effect puts its item back as it was held, `marks.returned` included, an answer's as a Mark read's.
    ctx = make_ctx(tmp_path)
    hold = answer_held(ctx)
    item = get_item(ctx.db, ITEM)
    put_item(ctx.db, {**item, "marks": {**item["marks"], "returned": True}}, T0, ctx.tag_key)
    if end == "cancel":
        ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 1)
    elif end == "drop":
        ctx.holds.drop_for_target(ITEM, None, T0 + 1)
    else:
        ctx.holds.drop_pending_at_start(T0 + 1)
    back = get_item(ctx.db, ITEM)
    # An answer's hold that a start drops gives its item back to no one: the answer is kept (C8.21; J90)
    assert (back["state"], back["stream"], back["marks"]["returned"]) == (
        ("delivering", None, True) if end == "restart" else ("open", "rest", True))
    assert holds_of(ctx) == {hold["hold_id"]: "cancelled" if end == "cancel" else "dropped"}

def test_a_hold_whose_applier_passes_over_what_left_it_is_not_dropped_when_its_target_resolves(tmp_path, monkeypatch):
    # A batch's applier passes over each item that left its hold, so that one item's end drops none of the others'
    monkeypatch.setitem(HOLD_APPLIERS, "read-batch", Applier(recording([]), drop_when_resolved=False))
    ctx = make_ctx(tmp_path)
    other = "page:" + "5" * 32
    batch = ctx.holds.place(DEVICE, "read-batch", ITEM, 3000, T0, targets=[ITEM, other])
    single = ctx.holds.place(DEVICE, "read", ITEM, 3000, T0)
    assert [hold["hold_id"] for hold in ctx.holds.drop_for_target(ITEM, None, T0 + 1)] == [single["hold_id"]]
    assert ctx.holds.drop_for_target(other, None, T0 + 1) == []
    assert holds_of(ctx) == {batch["hold_id"]: "held", single["hold_id"]: "dropped"}
    assert Applier(recording([])).drop_when_resolved is True  # every other op's hold is dropped with its target

# The review of Task 34: a hold's end, or its applier's failure, returns only the items that the hold itself holds.

def test_the_ops_whose_holds_hold_no_item_say_so():
    # More, Drop, Digest and D-n undo change no item, a message's hold and Send again's hold their messages, and an
    # unread leaves its item marked read; the others hold an open item out of the stream while they wait. Amended for
    # Task 9 of the dialog plan: the Reply's hold holds its item, as an answer's does, and the registry is read whole,
    # every module that the server imports for its appliers imported (`server.APPLIER_MODULES`). Amended for Task 10:
    # the held Chat's hold holds its item, as a Reply's does. Amended for CC-248's review: a flag changes nothing of
    # its item, and its hold holds none.
    from agent_inbox.server import APPLIER_MODULES  # noqa: F401
    assert [op for op in sorted(HOLD_APPLIERS) if not HOLD_APPLIERS[op].holds_target] == [
        "digest", "drop", "flag", "message", "more", "resend", "undo-decision", "unread"]
    assert [op for op in sorted(HOLD_APPLIERS) if HOLD_APPLIERS[op].holds_target] == [
        "answer", "chat", "done", "read", "read-batch", "reply"]
    assert Applier(recording([])).holds_target is True

@pytest.mark.parametrize("op", ["unread", "read"])
@pytest.mark.parametrize("end", ["cancel", "drop"])
def test_a_holds_end_leaves_an_item_that_an_answer_given_meanwhile_holds(tmp_path, monkeypatch, op, end):
    # An unread, or Not a question, of an item marked read holds nothing of it; an answer from the history then holds
    # it, and the first hold's end, an undo or its drop at its due time while writes are refused, leaves it held.
    ctx = make_ctx(tmp_path)
    active(ctx)
    first = ctx.holds.place(DEVICE, op, ITEM, 1000, T0)
    answer = answer_held(ctx, hold_ms=3000)
    if end == "cancel":
        ctx.holds.cancel(first["hold_id"], DEVICE, T0 + 0.5)
    else:
        ctx.cfg.kill_switch_path.touch()
        run(ctx.holds.tick(T0 + 1))
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["hold_id"], receipt_of(ctx)["state"]) == ("held", answer["hold_id"], "held")
    assert holds_of(ctx) == {first["hold_id"]: "cancelled" if end == "cancel" else "dropped", answer["hold_id"]: "held"}

def test_an_answers_stale_hold_id_does_not_keep_its_item_from_the_hold_that_holds_it(tmp_path):
    # An answer undone leaves its item open with the answer, held no more, its hold's id gone (M10, M13); an item
    # written before that kept the id, as this one is made to. A Mark read then holds the item, and its undo brings the
    # item back, since the answer's hold no longer holds anything.
    ctx = make_ctx(tmp_path)
    answer = answer_held(ctx)
    ctx.holds.cancel(answer["hold_id"], DEVICE, T0 + 1)
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["hold_id"]) == ("open", None)
    item = {**item, "answer": {**item["answer"], "hold_id": answer["hold_id"], "due_at": answer["due_at"]}}
    put_item(ctx.db, {**item, "state": "held", "stream": None}, T0 + 2, ctx.tag_key)  # as a Mark read holds it
    read = ctx.holds.place(DEVICE, "read", ITEM, 3000, T0 + 2)
    ctx.holds.cancel(read["hold_id"], DEVICE, T0 + 3)
    assert (get_item(ctx.db, ITEM)["state"], get_item(ctx.db, ITEM)["stream"]) == ("open", "rest")

@pytest.mark.parametrize("state", ["held", "sending"])
def test_a_failed_applier_of_a_hold_that_holds_no_item_leaves_another_answers_item(tmp_path, monkeypatch, state):
    # More falls due, and its applier fails, while an answer given after it holds the question, or is being sent.
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def failing(c, hold):
        raise ConnectionError("lost")
    monkeypatch.setitem(HOLD_APPLIERS, "more", Applier(failing, holds_target=False))
    more = ctx.holds.place(DEVICE, "more", ITEM, 0, T0)
    answer_held(ctx, hold_ms=3000)
    if state == "sending":
        item = get_item(ctx.db, ITEM)
        put_item(ctx.db, {**item, "state": "sending", "answer": {**item["answer"], "hold_id": None}}, T0, ctx.tag_key)
    run(ctx.holds.tick(T0))
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"]["state"], receipt_of(ctx)["state"]) == (state, "held", "held")
    assert [record["hold_id"] for record in records(ctx, "hold-uncertain")] == [more["hold_id"]]

# The coordinator's rulings on Tasks 30c, 31 and 33 (applied in Task 35c): an applier that sent nothing says so, and its
# hold is dropped `not_sent` after `applied`, through the release that every drop makes; a hold dropped alone at a
# restart still reaches its op's `on_drop`; and a failed applier of a hold that holds no item leaves its target alone.

from agent_inbox.appliers import NOT_SENT, NotSent

def told_by(told):
    return lambda c, hold: told.append((hold["hold_id"], hold["state"], (hold["reason"] or {}).get("code"),
                                        c.db.in_transaction))

def test_an_applier_that_sent_nothing_has_its_hold_dropped_not_sent_through_its_release(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)
    told = []
    async def sent_nothing(c, hold):
        return NOT_SENT
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(sent_nothing, on_drop=told_by(told)))
    hold = answer_held(ctx)
    ctx.clock.advance(3)  # amended for M39 of the whole-branch review: a hold falls due on the monotonic clock
    assert [applied["hold_id"] for applied in run(ctx.holds.tick(T0 + 3))] == [hold["hold_id"]]
    reason = {"code": "not_sent", "text": "Not sent", "at": ts(T0 + 3)}
    assert [(event["state"], event["reason"]) for event in hold_events(ctx)] == [
        ("held", None), ("applied", None), ("dropped", reason)]
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["stream"], item["answer"]["receipt"], receipt_of(ctx)) == (
        "open", "rest", {"state": "dropped", **reason}, {"state": "dropped", **reason})  # as a drop leaves them
    assert told == [(hold["hold_id"], "dropped", "not_sent", True)]
    assert [record["code"] for record in records(ctx, "hold-drop")] == ["not_sent"]
    assert records(ctx, "hold-uncertain") == []
    with pytest.raises(GatewayError) as e:
        ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 4)
    assert e.value.code == "hold_not_found"  # it took no effect: nothing to undo

def test_an_applier_that_sent_nothing_names_why_in_its_drops_line(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)
    paused = "Answers to ares-pipeline are paused for ten minutes: three in a row were refused. Answer at its terminal."
    async def sent_nothing(c, hold):
        return NotSent(paused)
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(sent_nothing))
    answer_held(ctx)
    ctx.clock.advance(3)  # amended for M39 of the whole-branch review: a hold falls due on the monotonic clock
    run(ctx.holds.tick(T0 + 3))
    assert hold_events(ctx)[-1]["reason"] == {"code": "not_sent", "text": paused, "at": ts(T0 + 3)}
    assert receipt_of(ctx) == {"state": "dropped", "code": "not_sent", "text": paused, "at": ts(T0 + 3)}
    assert NOT_SENT == NotSent("Not sent")

def test_a_not_sent_drop_and_its_record_are_written_together_or_not_at_all(tmp_path, monkeypatch, caplog):
    # Amended for the coordinator's rulings on Tasks 30c, 31 and 33 (in 35c): the one move out of `applied` is the drop
    # of a hold whose applier sent nothing, as `drop_applied`'s store-busy drop was before. And for the ruling on Task
    # 35c (in 40d): the drop runs inside the applier's guard, never raised. And for M41 and M14 of the whole-branch
    # review: its item still `held`, the drop is made again as the failure's settle, and while that fails too the hold
    # is kept for the next look, its item and its answer left `held`, until a drop that can be written.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def sent_nothing(c, hold):
        return NOT_SENT
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(sent_nothing))
    hold = answer_held(ctx)
    def broken(db, body, now):
        if body["op"] == "hold-drop":
            raise sqlite3.OperationalError("disk I/O error")
        return real(db, body, now)
    real = holds_module.append_audit
    monkeypatch.setattr(holds_module, "append_audit", broken)
    assert [applied["hold_id"] for applied in run(ctx.holds.tick(T0 + 3))] == [hold["hold_id"]]
    assert holds_of(ctx) == {hold["hold_id"]: "applied"} and records(ctx, "hold-drop") == []  # no drop, no record
    assert [event["state"] for event in hold_events(ctx)] == ["held", "applied"]
    assert (get_item(ctx.db, ITEM)["state"], receipt_of(ctx)["state"]) == ("held", "held")
    assert records(ctx, "hold-uncertain") == []
    assert [(line["event"], line["error"]) for line in logged(caplog)] == [("holds.apply_failed", "operationalerror"),
                                                                           ("holds.uncertain_failed", "operationalerror")]
    monkeypatch.setattr(holds_module, "append_audit", real)
    run(ctx.holds.tick(T0 + 4))  # the next look's drop is written
    assert (holds_of(ctx), get_item(ctx.db, ITEM)["state"], receipt_of(ctx)["state"]) == (
        {hold["hold_id"]: "dropped"}, "open", "dropped")
    assert [record["code"] for record in records(ctx, "hold-drop")] == ["not_sent"]


def test_a_hold_of_0_whose_not_sent_drop_fails_is_settled_and_its_task_ends_with_nothing_to_retrieve(tmp_path,
                                                                                                     monkeypatch,
                                                                                                     caplog):
    # The coordinator's ruling on Task 35c (in 40d): `_unsent` runs inside `_apply`'s guard, so that its failure is
    # logged as `holds.apply_failed`, and the task that a hold of 0's own tick began ends with no exception for no one
    # to retrieve. Amended for M41 of the whole-branch review: its item still `held`, the failure's settle drops the
    # hold `not_sent` as `_unsent` would have, never `uncertain`.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def sent_nothing(c, hold):
        return NOT_SENT
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(sent_nothing))
    def failing(hold, outcome, now):
        raise sqlite3.OperationalError("database is locked")
    monkeypatch.setattr(ctx.holds, "_unsent", failing)
    async def go():
        hold = answer_held(ctx, hold_ms=0)  # placed from the loop: a tick of its own begins it
        await asyncio.sleep(0)
        tasks = set(ctx.holds._running)
        await asyncio.wait(tasks)
        return hold, [task.exception() for task in tasks]
    hold, raised = run(go())
    assert raised == [None]
    item = get_item(ctx.db, ITEM)
    assert (holds_of(ctx), item["state"], item["answer"]["receipt"]["state"], receipt_of(ctx)["state"]) == (
        {hold["hold_id"]: "dropped"}, "open", "dropped", "dropped")
    assert [(line["event"], line["hold"], line["error"]) for line in logged(caplog)] == [
        ("holds.apply_failed", hold["hold_id"], "operationalerror")]

@pytest.mark.parametrize("hook", ["tells", "fails"])
def test_a_hold_dropped_alone_at_a_restart_still_reaches_its_ops_on_drop(tmp_path, monkeypatch, caplog, hook):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    told = []
    def failing(c, hold):
        c.db.execute("UPDATE answers SET state = 'refused'")  # a write of the hook's own, undone with it
        raise ValueError("no message")
    on_drop = told_by(told) if hook == "tells" else failing
    monkeypatch.setitem(HOLD_APPLIERS, "message", Applier(recording([]), on_drop=on_drop, holds_target=False))
    answer_held(ctx)
    message = ctx.holds.place(DEVICE, "message", ITEM, 3000, T0)
    ctx.db.execute("UPDATE items SET data = '{' WHERE id = ?", (ITEM,))  # an item the store cannot read back
    ctx.db.execute("DELETE FROM holds WHERE op = 'answer'")
    assert ctx.holds.drop_pending_at_start(T0 + 1) == 1
    assert holds_of(ctx) == {message["hold_id"]: "dropped"}
    events = [(e["event"], e["hold"], e["error"]) for e in logged(caplog)]
    if hook == "tells":
        assert told == [(message["hold_id"], "dropped", "restart", True)]
        assert events == [("holds.restart_failed", message["hold_id"], "jsondecodeerror")]
    else:
        assert events == [("holds.restart_failed", message["hold_id"], "jsondecodeerror"),
                          ("holds.on_drop_failed", message["hold_id"], "valueerror")]
        assert ctx.db.execute("SELECT state FROM answers").fetchone()["state"] == "held"

def test_a_failed_message_applier_leaves_the_item_another_write_holds(tmp_path, monkeypatch):
    # A message's hold holds the message, not its chat: its applier failing leaves the chat as Done for now holds it.
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def failing(c, hold):
        raise ConnectionError("lost")
    monkeypatch.setitem(HOLD_APPLIERS, "message", Applier(failing, holds_target=False))
    held_item(ctx)
    done = ctx.holds.place(DEVICE, "done", ITEM, 5000, T0)
    message = ctx.holds.place(DEVICE, "message", ITEM, 0, T0)
    run(ctx.holds.tick(T0))
    assert (get_item(ctx.db, ITEM)["state"], holds_of(ctx)) == ("held", {done["hold_id"]: "held",
                                                                          message["hold_id"]: "applied"})
    assert [record["hold_id"] for record in records(ctx, "hold-uncertain")] == [message["hold_id"]]


# M39 of the whole-branch review (the coordinator's ruling): each pending hold's deadline is kept on the monotonic clock
# in memory and decides when it falls due; its persisted `due_at` stays for C2.3's display and the restart's drop. A
# step of the wall clock alone, the FakeClock's `t`, neither delays a hold nor brings it forward.

@pytest.mark.parametrize("step", [-600, 600])
def test_a_step_of_the_wall_clock_alone_neither_delays_a_hold_nor_brings_it_forward(tmp_path, monkeypatch, step):
    ctx = make_ctx(tmp_path)
    active(ctx)
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    hold = answer_held(ctx, hold_ms=3000, now=ctx.clock.now())
    ctx.clock.t += step  # sleep and wake, or NTP: the monotonic clock does not move
    assert run(ctx.holds.tick(ctx.clock.now())) == [] and calls == []  # due 3 s on, whatever the wall says
    ctx.clock.advance(2.9)
    assert run(ctx.holds.tick(ctx.clock.now())) == []
    ctx.clock.advance(0.1)
    assert [applied["hold_id"] for applied in run(ctx.holds.tick(ctx.clock.now()))] == [hold["hold_id"]]
    assert calls == [hold["hold_id"]]
    assert hold_events(ctx)[0]["due_at"] == ts(T0 + 3)  # C2.3's due time as it was placed, on the wall clock

def test_the_loop_applies_a_hold_by_its_monotonic_deadline_after_the_wall_clock_steps_forward(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    async def go():
        stop = asyncio.Event()
        hold = answer_held(ctx, hold_ms=3000, now=ctx.clock.now())
        loop = asyncio.create_task(ctx.holds.run(stop))
        ctx.clock.t += 60
        await asyncio.sleep(3 * holds_module.POLL_S)  # three looks of the loop's
        assert calls == [] and holds_of(ctx)[hold["hold_id"]] == "held"
        ctx.clock.advance(3)
        await until(lambda: calls == [hold["hold_id"]])
        stop.set()
        await asyncio.wait_for(loop, 5)
    run(go())

def test_a_hold_this_manager_did_not_place_falls_due_by_its_persisted_due_time(tmp_path, monkeypatch):
    # placed by another manager of the store, as a test may, or before a restart's drop: no deadline in memory
    ctx = make_ctx(tmp_path)
    active(ctx)
    calls = []
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording(calls)))
    hold = Holds(ctx).place(DEVICE, "answer", ITEM, 3000, T0)
    assert run(ctx.holds.tick(T0 + 2.9)) == []
    assert [applied["hold_id"] for applied in run(ctx.holds.tick(T0 + 3))] == [hold["hold_id"]]


# M41 of the whole-branch review (the coordinator's ruling), with 40c's direct tests of `drop_cut_off`, `_unheld` and
# `restate_held`: every applier moves its items out of `held` in its first transaction, before any await, so an item
# still `held` under an applied hold is one whose applier wrote nothing. Its hold is dropped after `applied`, `not_sent`
# when the applier failed, and `restart` with "Not sent: gateway restarted" at a start; `uncertain` is kept for an item
# in `sending`; and at a start an applied steward call that no send's row names, its applier cut off before it typed,
# is dropped too.

from agent_inbox.holds import restate_held
from agent_inbox.store import txn

def test_an_applier_that_fails_before_it_writes_drops_its_hold_not_sent_and_gives_its_item_back(tmp_path,
                                                                                               monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def failing(c, hold):
        raise sqlite3.OperationalError("database is locked")  # its first transaction, rolled back
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(failing))
    answer_held(ctx, hold_ms=0)
    run(ctx.holds.tick(T0))
    reason = {"code": "not_sent", "text": "Not sent", "at": ts(T0)}
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["stream"], item["answer"]["receipt"], receipt_of(ctx)) == (
        "open", "rest", {"state": "dropped", **reason}, {"state": "dropped", **reason})
    assert (hold_events(ctx)[-1]["state"], hold_events(ctx)[-1]["reason"]) == ("dropped", reason)
    assert ([r["code"] for r in records(ctx, "hold-drop")], records(ctx, "hold-uncertain")) == (["not_sent"], [])

def applied_hold(ctx, op, target, **fields):
    """A hold of `op` on `target`, placed and then marked `applied`, as `_begin` leaves one whose applier the stop cut
    off before it wrote anything."""
    hold = ctx.holds.place(DEVICE, op, target, 3000, T0, **fields)
    ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (hold["hold_id"],))
    return hold

def test_at_a_start_an_item_still_held_under_an_applied_hold_comes_back_not_sent_as_a_restart(tmp_path):
    ctx = make_ctx(tmp_path)
    hold = answer_held(ctx)
    ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (hold["hold_id"],))
    assert ctx.holds.settle_cut_off(T0 + 60) == 1
    item = get_item(ctx.db, ITEM)                                    # nothing was written of it: kept, and tried again
    assert (item["state"], item["stream"], item["reason"]) == kept_as(receipt_of(ctx), "restart")
    assert item["answer"]["receipt"] == receipt_of(ctx) and item["state"] == "delivering"
    assert holds_of(ctx) == {hold["hold_id"]: "dropped"} and records(ctx, "hold-uncertain") == []
    assert [r["code"] for r in records(ctx, "hold-drop")] == ["restart"]

def test_at_a_start_an_applied_steward_call_that_no_send_names_is_dropped_and_one_a_send_names_is_left(tmp_path):
    ctx = make_ctx(tmp_path)
    cut = applied_hold(ctx, "more", "stq:nix-steward:nix-4")
    sent = applied_hold(ctx, "digest", "chat:5e6f7a8b-1794003600")
    unread = applied_hold(ctx, "unread", ITEM)  # one transaction, no send of its own: nothing tells it was cut off
    ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, item_id, op, prompt, "
                   "baseline, sent_at, state, reply_message_id, hold_id, device_id) VALUES (?, ?, ?, NULL, NULL, "
                   "'digest', 'digest', '{}', ?, 'sent', NULL, ?, ?)",
                   (new_uuid(), "5e6f7a8b-1794003600", "chat:5e6f7a8b-1794003600", T0, sent["hold_id"], DEVICE))
    ctx.holds.settle_cut_off(T0 + 60)
    assert holds_of(ctx) == {cut["hold_id"]: "dropped", sent["hold_id"]: "applied", unread["hold_id"]: "applied"}
    assert [(r["hold_id"], r["code"]) for r in records(ctx, "hold-drop")] == [(cut["hold_id"], "restart")]

def test_drop_cut_off_drops_an_applied_hold_as_a_restart_and_leaves_any_other(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    told = []
    monkeypatch.setitem(HOLD_APPLIERS, "message", Applier(recording([]), on_drop=told_by(told), holds_target=False))
    hold = applied_hold(ctx, "message", "chat:0a1b2c3d-1794000000")
    pending = ctx.holds.place(DEVICE, "message", "chat:0a1b2c3d-1794000000", 3000, T0)
    with txn(ctx.db):
        dropped = ctx.holds.drop_cut_off(hold["hold_id"], T0 + 5)
        assert ctx.holds.drop_cut_off(pending["hold_id"], T0 + 5) is None  # pending: the restart's drop is its own
    assert (dropped["state"], dropped["reason"]) == ("dropped", {"code": "restart", "text": "Not sent: gateway restarted",
                                                                 "at": ts(T0 + 5)})
    assert told == [(hold["hold_id"], "dropped", "restart", True)]
    assert holds_of(ctx) == {hold["hold_id"]: "dropped", pending["hold_id"]: "held"}
    assert ctx.holds.drop_cut_off(hold["hold_id"], T0 + 6) is None  # once: it is no longer applied

def test_unheld_settles_an_item_held_alone_uncertain_and_leaves_one_no_longer_held(tmp_path):
    ctx = make_ctx(tmp_path)
    held_item(ctx)
    assert ctx.holds._unheld(ITEM, T0 + 5) == 1
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("uncertain", "rest", "uncertain")
    assert ctx.holds._unheld(ITEM, T0 + 6) == 0 and get_item(ctx.db, ITEM)["rev"] == item["rev"]
    assert records(ctx, "hold-uncertain", "hold-drop") == []  # no hold names it, so none is recorded

def test_restate_held_tells_the_newest_pending_hold_that_holds_the_item_and_no_other(tmp_path):
    ctx = make_ctx(tmp_path)
    had = {"state": "cleared", "reason": {"code": "cleared", "text": "Running again 14:21", "at": ts(T0)}}
    unread = ctx.holds.place(DEVICE, "unread", ITEM, 3000, T0)  # holds no item: never told
    older = ctx.holds.place(DEVICE, "read-batch", "qna:000000000001", 3000, T0, targets=["qna:000000000001", ITEM])
    newer = ctx.holds.place(DEVICE, "read", ITEM, 3000, T0, prior_state={ITEM: {"state": "open", "reason": None}})
    with txn(ctx.db):
        assert restate_held(ctx.db, ITEM, had) is True
        assert restate_held(ctx.db, "qna:000000000009", had) is False  # no hold holds it
    prior = {row["hold_id"]: row["prior_state"] for row in ctx.db.execute("SELECT hold_id, prior_state FROM holds")}
    assert json.loads(prior[newer["hold_id"]]) == {ITEM: had}
    assert (prior[older["hold_id"]], prior[unread["hold_id"]]) == (None, None)


# M14 of the whole-branch review (the coordinator's ruling): when the settle of a failed applier fails too, the hold
# is kept, logged as `holds.uncertain_failed`, and settled again at the next look; and the holds this manager applied
# whose applier wrote nothing are settled once their bound has passed, as a start settles them, Not sent.

def test_an_applier_and_its_settle_both_failing_on_a_locked_store_is_settled_at_a_later_look(tmp_path, monkeypatch,
                                                                                            caplog):
    # The reviewer's probe: a second connection takes the store's write lock as an answer's applier begins, so that
    # the answer call's own applier and the settle of its failure both find the store locked.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    active(ctx)
    ctx.db.execute("PRAGMA busy_timeout = 20")
    other = sqlite3.connect(ctx.cfg.store_path, isolation_level=None)
    from agent_inbox.api.writes import _apply_answer as answer  # the answer call's own applier
    async def locked_then_applied(c, hold):
        other.execute("BEGIN IMMEDIATE")  # another writer holds the store
        return await answer(c, hold)
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(locked_then_applied))
    hold = answer_held(ctx, hold_ms=0)
    try:
        run(ctx.holds.tick(T0))
        assert (holds_of(ctx)[hold["hold_id"]], get_item(ctx.db, ITEM)["state"]) == ("applied", "held")
    finally:
        other.rollback()
        other.close()
    assert [e["event"] for e in logged(caplog) if e["event"].startswith("holds.")] == [
        "holds.apply_failed", "holds.uncertain_failed"]
    run(ctx.holds.tick(T0 + 1))  # the next look settles it: the applier wrote nothing
    item = get_item(ctx.db, ITEM)
    assert (holds_of(ctx)[hold["hold_id"]], item["state"], item["stream"]) == ("dropped", "open", "rest")
    assert receipt_of(ctx)["state"] == "dropped"
    with pytest.raises(GatewayError) as e:
        ctx.holds.cancel(hold["hold_id"], DEVICE, T0 + 2)
    assert e.value.code == "hold_not_found"  # nothing took effect: nothing to undo, never "already sent"

def test_a_settle_that_fails_again_is_tried_at_each_look_until_it_holds(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def sends_then_fails(c, hold):
        item = get_item(c.db, hold["target"])
        put_item(c.db, {**item, "state": "sending"}, T0, c.tag_key)  # its first write: it may have sent
        await asyncio.sleep(0)
        raise ConnectionError("lost")
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(sends_then_fails))
    real, broken = holds_module.append_audit, [2]
    def flaky(db, body, now):
        if body["op"] == "hold-uncertain" and broken[0]:
            broken[0] -= 1
            raise sqlite3.OperationalError("database is locked")
        return real(db, body, now)
    monkeypatch.setattr(holds_module, "append_audit", flaky)
    answer_held(ctx, hold_ms=0)
    run(ctx.holds.tick(T0))
    run(ctx.holds.tick(T0 + 1))
    assert get_item(ctx.db, ITEM)["state"] == "sending" and records(ctx, "hold-uncertain") == []
    run(ctx.holds.tick(T0 + 2))
    assert (get_item(ctx.db, ITEM)["state"], receipt_of(ctx)["state"]) == ("uncertain", "uncertain")
    assert [r["code"] for r in records(ctx, "hold-uncertain")] == ["connectionerror"]
    assert [e["event"] for e in logged(caplog)].count("holds.uncertain_failed") == 2
    run(ctx.holds.tick(T0 + 3))
    assert len(records(ctx, "hold-uncertain")) == 1  # once settled, never again

@pytest.mark.parametrize("op,target", [("answer", ITEM), ("more", "stq:nix-steward:nix-4")])
def test_a_hold_applied_here_whose_applier_wrote_nothing_is_settled_not_sent_once_its_bound_passes(tmp_path, op,
                                                                                                  target):
    # Its applier never ran, its task cancelled before it began, or ended by an error that no guard took.
    ctx = make_ctx(tmp_path)
    active(ctx)
    if op == "answer":
        hold = answer_held(ctx)
    else:
        hold = ctx.holds.place(DEVICE, op, target, 3000, T0)
    assert ctx.holds._begin(hold["hold_id"], ctx.clock.now()) is not None  # applied, and no applier set to work
    ctx.clock.advance(holds_module.APPLIED_BOUND_S - 1)
    run(ctx.holds.tick(ctx.clock.now()))
    assert holds_of(ctx)[hold["hold_id"]] == "applied"  # its applier may be at work yet
    ctx.clock.advance(1)
    run(ctx.holds.tick(ctx.clock.now()))
    assert holds_of(ctx)[hold["hold_id"]] == "dropped"
    assert [r["code"] for r in records(ctx, "hold-drop")] == ["not_sent"]
    if op == "answer":
        assert (get_item(ctx.db, ITEM)["state"], receipt_of(ctx)["state"]) == ("open", "dropped")

def test_a_hold_applied_here_whose_applier_wrote_is_left_as_it_is_once_its_bound_passes(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)
    async def sends(c, hold):
        item = get_item(c.db, hold["target"])
        put_item(c.db, {**item, "state": "sending"}, T0, c.tag_key)
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(sends))
    hold = answer_held(ctx, hold_ms=0)
    run(ctx.holds.tick(T0))
    ctx.clock.advance(holds_module.APPLIED_BOUND_S)
    run(ctx.holds.tick(ctx.clock.now()))
    assert (holds_of(ctx)[hold["hold_id"]], get_item(ctx.db, ITEM)["state"]) == ("applied", "sending")
    assert records(ctx, "hold-drop", "hold-uncertain") == []


# M55 of the whole-branch review, its DRY half (the coordinator's ruling): the lines of a drop are C11.2's `dropped`
# rows, one source, and a resolved drop's line is that row's head followed by C11.1's winner line, lowered, so that the
# pane's winner gives the row whole.

from agent_inbox.vocab import RECEIPTS, line

def test_each_drops_line_is_c11_2s_dropped_row(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    active(ctx)
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(recording([])))
    revoked = ctx.holds.place("aaaaaaaaaaaa", "answer", "qna:000000000001", 0, T0)  # no device the roster holds
    switched = ctx.holds.place(DEVICE, "answer", "qna:000000000002", 1000, T0)
    pane = ctx.holds.place(DEVICE, "answer", "qna:000000000003", 3000, T0)
    unnamed = ctx.holds.place(DEVICE, "answer", "qna:000000000004", 3000, T0)
    run(ctx.holds.tick(T0))
    ctx.cfg.kill_switch_path.touch()
    run(ctx.holds.tick(T0 + 1))
    ctx.holds.drop_for_target("qna:000000000003", {**WINNER, "by": "pane", "choice": "B"}, T0 + 2)
    ctx.holds.drop_for_target("qna:000000000004", None, T0 + 2)
    texts = {event["hold_id"]: event["reason"]["text"] for event in hold_events(ctx) if event["state"] == "dropped"}
    assert texts == {revoked["hold_id"]: RECEIPTS[("dropped", "revoked")],
                     switched["hold_id"]: RECEIPTS[("dropped", "not_sent")],
                     pane["hold_id"]: line(RECEIPTS[("dropped", "resolved")], TZ, key="B"),
                     unnamed["hold_id"]: RECEIPTS[("dropped", "resolved")].partition(": ")[0]}


# The residual round's ruling on the final fix wave's re-review of slice B (its Important regression on holds.py:424
# and its Minor one on :483): the sweep of the holds applied here and the settle at a start take an item's hold as the
# newest hold that names the item and holds the items it names, whatever its state, and settle a hold only while that
# hold is it and the item is still `held`. A Mark read or a Done that holds the item later is that write's own, and a
# newest hold that ended leaves the item held alone, which the start settles `uncertain` (`_unheld`).

UNCERTAIN_LINE = "Uncertain: check the session"


def wrote_uncertain():
    """An answer's applier that wrote: the card `sending`, then R1's outcome `uncertain` within seconds, as R1 may
    leave it, on the item and on the answer's row, the answer's `hold_id` None as the router executor leaves it."""
    async def applier(c, hold):
        now = c.clock.now()
        item = get_item(c.db, hold["target"])
        receipt = {"state": "uncertain", "code": None, "text": UNCERTAIN_LINE, "at": ts(now)}
        settled = close(item, "uncertain", "uncertain", now, TZ)
        put_item(c.db, {**settled, "answer": {**item["answer"], "hold_id": None, "due_at": None, "receipt": receipt}},
                 now, c.tag_key)
        c.db.execute("UPDATE answers SET state = 'uncertain', receipt = ? WHERE answer_id = ?",
                     (json.dumps(receipt), ANSWER_ID))
    return applier


def write_held(ctx, op, hold_ms):
    """John's Mark read (`read`) or Done (`done`) of the item, held `hold_ms`, as its call leaves it: the item `held`
    by its hold, the state it had recorded on the hold."""
    item = get_item(ctx.db, ITEM)
    hold = ctx.holds.place(DEVICE, op, ITEM, hold_ms, ctx.clock.now(), note="read" if op == "read" else None,
                           prior_state={ITEM: {"state": item["state"], "reason": item["reason"]}})
    put_item(ctx.db, {**item, "state": "held", "stream": None}, ctx.clock.now(), ctx.tag_key)
    return hold


@pytest.mark.parametrize("op", ["read", "done"])
def test_the_sweep_leaves_a_written_answers_hold_while_a_later_write_holds_its_item(tmp_path, monkeypatch, op):
    from agent_inbox.api.writes import _apply_read  # the read call's own applier
    ctx = make_ctx(tmp_path)
    active(ctx)
    monkeypatch.setitem(HOLD_APPLIERS, "answer", Applier(wrote_uncertain()))
    monkeypatch.setitem(HOLD_APPLIERS, "read", Applier(_apply_read))
    monkeypatch.setitem(HOLD_APPLIERS, "done", Applier(recording([])))
    answer = answer_held(ctx, hold_ms=0, now=ctx.clock.now())
    run(ctx.holds.tick(ctx.clock.now()))
    assert get_item(ctx.db, ITEM)["state"] == "uncertain"
    ctx.clock.advance(25)  # John marks the uncertain card read, or is done with it, held 10 s
    later = write_held(ctx, op, 10000)
    ctx.clock.advance(holds_module.APPLIED_BOUND_S - 25)  # the sweep's look at the answer's hold, the write pending
    run(ctx.holds.tick(ctx.clock.now()))
    item = get_item(ctx.db, ITEM)
    assert holds_of(ctx) == {answer["hold_id"]: "applied", later["hold_id"]: "held"}
    assert (item["state"], item["answer"]["receipt"]["text"], receipt_of(ctx)["text"]) == (
        "held", UNCERTAIN_LINE, UNCERTAIN_LINE)
    assert records(ctx, "hold-drop") == []
    ctx.clock.advance(10)  # the later write falls due, and takes the item that it holds
    run(ctx.holds.tick(ctx.clock.now()))
    assert holds_of(ctx) == {answer["hold_id"]: "applied", later["hold_id"]: "applied"}
    if op == "read":
        assert get_item(ctx.db, ITEM)["state"] == "marked_read"
    assert receipt_of(ctx)["text"] == UNCERTAIN_LINE and records(ctx, "hold-drop") == []


def test_at_a_start_a_mark_read_dropped_alone_leaves_its_item_held_alone_and_not_an_older_applied_answers(tmp_path):
    ctx = make_ctx(tmp_path)
    answer = answer_held(ctx)
    ctx.db.execute("UPDATE holds SET state = 'applied' WHERE hold_id = ?", (answer["hold_id"],))
    run(wrote_uncertain()(ctx, {"target": ITEM}))  # its applier wrote: the answer `uncertain`
    read = write_held(ctx, "read", 3000)
    ctx.db.execute("UPDATE holds SET state = 'dropped' WHERE hold_id = ?", (read["hold_id"],))  # the restart's drop,
    assert ctx.holds.settle_cut_off(T0 + 60) == 1                                   # alone: its item still `held`
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["reason"]["code"], item["answer"]["receipt"]["text"]) == (
        "uncertain", "uncertain", UNCERTAIN_LINE)
    assert receipt_of(ctx)["text"] == UNCERTAIN_LINE
    assert holds_of(ctx) == {answer["hold_id"]: "applied", read["hold_id"]: "dropped"}
    assert records(ctx, "hold-drop") == []


def test_holding_takes_the_newest_hold_that_holds_the_item_whatever_its_state(tmp_path):
    ctx = make_ctx(tmp_path)
    older = applied_hold(ctx, "answer", ITEM, answer_id=ANSWER_ID)
    more = ctx.holds.place(DEVICE, "more", ITEM, 3000, T0)  # holds no item: never the item's hold
    assert ctx.holds._holding(ITEM)["hold_id"] == older["hold_id"]
    newer = ctx.holds.place(DEVICE, "read", ITEM, 3000, T0, note="read")
    assert ctx.holds._holding(ITEM)["hold_id"] == newer["hold_id"]
    ctx.holds.cancel(newer["hold_id"], DEVICE, T0 + 1)
    assert ctx.holds._holding(ITEM) is None  # the newest ended: none holds the item, the older one no more
    assert more["hold_id"] not in {row["hold_id"] for row in ctx.db.execute("SELECT hold_id FROM holds "
                                                                            "WHERE state = 'cancelled'")}
