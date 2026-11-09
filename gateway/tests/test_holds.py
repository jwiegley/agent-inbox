# gateway/tests/test_holds.py
import pytest
from agent_inbox.holds import Holds
from agent_inbox.api import writes
from agent_inbox.api.app import build_app
from agent_inbox.model import blank_item
from agent_inbox.store import put_item, get_item, events_after
from agent_inbox.vocab import GatewayError
from tests.helpers import run, client_for, signed, make_ctx, enrol

import asyncio
import json
import logging
import sqlite3
from agent_inbox import holds as holds_module
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.ids import new_uuid
from agent_inbox.lifecycle import close
from agent_inbox.pairing import approve_device, revoke_device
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
    # call's own applier (Task 31) is never left replaced for a test module that runs after this one.
    monkeypatch.setitem(writes.HOLD_APPLIERS, "answer", lambda c, hold: applied.append(hold["hold_id"]) or _done())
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
    h = holds.place("7c1e2b9a40d3", "answer", "qna:2b3b5c56de32", 3000, T0)
    (dropped,) = holds.drop_for_target("qna:2b3b5c56de32", {"by": "pane", "choice": "B"}, T0 + 1)
    assert dropped["reason"]["text"] == "Not sent: already answered in the pane (B)"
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

async def until(done, timeout=5.0):
    async with asyncio.timeout(timeout):
        while not done():
            await asyncio.sleep(0.01)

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

# Dropping a hold.

WINNER = {"device_id": None, "via": None, "at": "2026-11-08T17:00:00.000Z"}  # C3.1's other keys

@pytest.mark.parametrize("winner,text", [
    (None, "Not sent"),
    ({**WINNER, "by": "nobody", "choice": "2"}, "Not sent"),  # a `by` outside C1.2's, which C11.1 has no line for
    ({**WINNER, "by": "steward-default", "choice": "A", "at": "17:00Z"}, "Not sent"),  # a stamp no line can print
    ({**WINNER, "by": "discord", "choice": "2"}, "Not sent: already answered on Discord: 2"),
    ({**WINNER, "by": "pane", "choice": "B"}, "Not sent: already answered in the pane (B)"),
    ({**WINNER, "by": "pane", "choice": None}, "Not sent: already answered in the pane"),
    ({**WINNER, "by": "worker", "choice": "B"}, "Not sent: already answered in the pane (B)"),
    ({**WINNER, "by": "unknown", "choice": "1"}, "Not sent: already answered in the pane (1)"),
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
    assert receipt_of(ctx) == get_item(ctx.db, ITEM)["answer"]["receipt"] == {"state": "dropped", **reason}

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
    monkeypatch.setitem(writes.HOLD_APPLIERS, "read", recording([]))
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
    calls = []
    monkeypatch.setitem(writes.HOLD_APPLIERS, "answer", recording(calls))
    pending = answer_held(ctx)
    overdue = answer_held(ctx, item_id="qna:000000000001", hold_ms=1000, answer_id=new_uuid())
    done = answer_held(ctx, item_id="qna:000000000002", hold_ms=0, answer_id=new_uuid())
    run(ctx.holds.tick(T0))
    undone = answer_held(ctx, item_id="qna:000000000003", answer_id=new_uuid())
    ctx.holds.cancel(undone["hold_id"], DEVICE, T0)
    assert ctx.holds.drop_pending_at_start(T0 + 600) == 2
    reason = {"code": "restart", "text": "Not sent: gateway restarted", "at": ts(T0 + 600)}
    for hold in (pending, overdue):
        item = get_item(ctx.db, hold["target"])
        assert (item["state"], item["stream"], item["reason"]) == ("open", "rest", {
            "code": "not_sent_restart", "text": "Not sent: gateway restarted", "at": ts(T0 + 600)})
        assert item["answer"]["receipt"] == {"state": "dropped", **reason}
    assert receipt_of(ctx) == {"state": "dropped", **reason}
    assert [(event["hold_id"], event["reason"]) for event in hold_events(ctx)[-2:]] == [
        (overdue["hold_id"], reason), (pending["hold_id"], reason)]
    assert ctx.holds.drop_pending_at_start(T0 + 601) == 0
    assert run(ctx.holds.tick(T0 + 601)) == [] and calls == [done["hold_id"]]

# Applying a hold.

def test_tick_applies_every_hold_now_due_in_due_order_and_no_other(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    calls = []
    monkeypatch.setitem(writes.HOLD_APPLIERS, "read", recording(calls))
    late = ctx.holds.place(DEVICE, "read", "qna:000000000001", 5000, T0, answer_id=ANSWER_ID)
    early = ctx.holds.place(DEVICE, "read", "qna:000000000002", 1000, T0)
    later = ctx.holds.place(DEVICE, "read", "qna:000000000003", 10000, T0)
    applied = run(ctx.holds.tick(T0 + 5))
    assert applied == [{**early, "state": "applied", "answer_id": None},
                       {**late, "state": "applied", "answer_id": ANSWER_ID}]
    assert calls == [early["hold_id"], late["hold_id"]]
    assert hold_events(ctx)[-2:] == [{**early, "state": "applied"}, {**late, "state": "applied"}]
    assert run(ctx.holds.tick(T0 + 5)) == []
    assert [hold["hold_id"] for hold in run(ctx.holds.tick(T0 + 10))] == [later["hold_id"]]

@pytest.mark.parametrize("op,error", [("answer", "runtimeerror"), ("digest", "keyerror")])
def test_a_failed_applier_is_logged_by_its_class_and_leaves_the_item_uncertain_never_retried(tmp_path, monkeypatch,
                                                                                           caplog, op, error):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    calls = []
    async def failing(c, hold):
        calls.append(hold["hold_id"])
        raise RuntimeError("ghp_0123456789abcdef: the session's own words")
    monkeypatch.setitem(writes.HOLD_APPLIERS, "answer", failing)
    monkeypatch.delitem(writes.HOLD_APPLIERS, "digest", raising=False)  # an op that no applier takes
    hold = answer_held(ctx, hold_ms=0)
    if op == "digest":
        ctx.db.execute("UPDATE holds SET op = 'digest'")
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
    async def settles_then_fails(c, hold):
        item = get_item(c.db, hold["target"])
        put_item(c.db, close(item, "answered", "answered", T0, TZ, key="1", secs=3), T0, c.tag_key)
        c.db.execute("UPDATE answers SET state = 'recorded', receipt = ?",
                     (json.dumps({"state": "recorded", "code": None, "text": "✓ Recorded", "at": ts(T0)}),))
        raise RuntimeError("after the outcome")
    monkeypatch.setitem(writes.HOLD_APPLIERS, "answer", settles_then_fails)
    answer_held(ctx, hold_ms=0)
    run(ctx.holds.tick(T0))
    assert get_item(ctx.db, ITEM)["state"] == "answered" and receipt_of(ctx)["state"] == "recorded"

def test_a_revoked_devices_hold_is_void_and_never_applied(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    calls = []
    monkeypatch.setitem(writes.HOLD_APPLIERS, "answer", recording(calls))
    d = enrol(ctx)
    hold = answer_held(ctx, device=d)
    revoke_device(ctx.db, d, "terminal", T0 + 1)
    assert run(ctx.holds.tick(T0 + 3)) == [] and calls == []
    reason = {"code": "revoked", "text": "Not sent", "at": ts(T0 + 3)}
    assert hold_events(ctx)[-1] == {**hold, "state": "dropped", "reason": reason}
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"]) == ("open", {"state": "dropped", **reason})
    assert receipt_of(ctx, device=d) == {"state": "dropped", **reason}

# The loop and the event streams.

def test_the_loop_applies_holds_as_they_fall_due_and_one_slow_owner_holds_up_no_other(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    started = []
    async def go():
        stop, release = asyncio.Event(), asyncio.Event()
        async def applier(c, hold):
            started.append(hold["target"])
            if hold["target"] == "qna:000000000001":
                await release.wait()  # an owner that takes its time, as a router call may for 90 s
        monkeypatch.setitem(writes.HOLD_APPLIERS, "answer", applier)
        ctx.holds.place(DEVICE, "answer", "qna:000000000001", 0, ctx.clock.now())
        loop = asyncio.create_task(ctx.holds.run(stop))
        await until(lambda: started == ["qna:000000000001"])
        ctx.holds.place(DEVICE, "answer", "qna:000000000002", 0, ctx.clock.now())
        await until(lambda: started == ["qna:000000000001", "qna:000000000002"])
        stop.set()
        await asyncio.sleep(0.05)
        assert not loop.done()  # it waits for the applier still at work
        release.set()
        await asyncio.wait_for(loop, 5)
    run(go())
    assert dict(ctx.db.execute("SELECT target, state FROM holds").fetchall()) == {
        "qna:000000000001": "applied", "qna:000000000002": "applied"}

def test_each_hold_event_wakes_the_event_streams(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    monkeypatch.setitem(writes.HOLD_APPLIERS, "answer", recording([]))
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
        answer_held(ctx, item_id="qna:000000000002", hold_ms=0, answer_id=new_uuid())
        await wakes(lambda: ctx.holds.tick(T0))
        answer_held(ctx, item_id="qna:000000000003", answer_id=new_uuid())
        await wakes(lambda: ctx.holds.drop_pending_at_start(T0))
    run(go())

# The audit.

def test_each_move_of_a_hold_is_recorded_with_its_ids_and_no_text(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    monkeypatch.setitem(writes.HOLD_APPLIERS, "answer", recording([]))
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
    d, ipad = enrol(ctx), enrol(ctx, sig=4, roster=5)
    approve_device(ctx.db, ipad, d, T0)
    monkeypatch.setitem(writes.HOLD_APPLIERS, "read", recording([]))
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
