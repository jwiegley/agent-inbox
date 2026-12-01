# gateway/tests/test_unsigned_orders.py
# The verifier's orderings of standing F7 (answer-unsigned on health.py:720), carried through the app, the holds, R1's
# executor, the engine's rule 1 and the health check, as the residual round's ruling on F6's extras has them: a reply in
# the name of John's answer is signed only once the gateway applied the answer, by no replay, with the option he chose;
# and rule 1 credits his answer with a reply in its name only once the answer has left `held`, since the gateway calls
# R1 for it only then.
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.api.writes import bind_write, binding_sha256
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.health import CHECKED_KEY, Health
from agent_inbox.lifecycle import stream_of
from agent_inbox.model import blank_item
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.receipts import HA_DEVICE, new_receipt
from agent_inbox.store import get_item, meta_get, put_item, txn
from tests.fakes import FIXTURES, FakeSources
from tests.helpers import client_for, enrol, fake_runner, make_ctx, open_ids, router_row, run, signed

CARD = "qna:2b3b5c56de32"
ANSWER = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
FRESH = "1a2b3c4d-0000-4000-8000-00000000000b"  # an answer id that no device ever sent
TRANSCRIPT = json.loads((FIXTURES / "transcript_menu.json").read_text())
SESSIONS = {session.id: session for session in (parse_session(row, "hera", None)
                                                for row in json.loads((FIXTURES / "catalog_list.json").read_text()))}


def r1(replayed, status="recorded"):
    """R1's reply to the gateway's call, `status` (`recorded` unless said), a replay or not (C8.2)."""
    return {"router": {"handled": True, "principal": "app", "question_id": "2b3b5c56de32", "status": status,
                       "reason": None, "row_status": status, "winner": None, "replayed": replayed,
                       "enter_sent": True, "response": ""}}


def fleet(tmp_path, replayed=False, status="recorded"):
    """The card open in the store, the engine reading its pending row, the holds and the health attached, and R1
    answering the gateway's call as `r1` says; the context, John's iPhone and the engine."""
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    ctx.calls = []
    ctx.run = fake_runner(r1(replayed, status), ctx.calls)
    engine = Engine(ctx, sources(ctx, router_row()))
    ctx.holds.attach(engine)
    ctx.attach_health(Health(ctx))
    run(engine.tick())
    return ctx, device, engine


def sources(ctx, row):
    return FakeSources(now=ctx.clock.now(), router_rows=[RouterRow(**row)], sessions=SESSIONS, stewards={},
                       question=TRANSCRIPT)


def answer(ctx, device, hold_ms=3000):
    """John's answer 1 to the card, from the iPhone's screen, held `hold_ms`: 202."""
    item = get_item(ctx.db, CARD)
    body = {"answer_id": ANSWER, "choice": "1", "condition": None, "display_digest": item["display_digest"],
            "given_at": ts(ctx.clock.now()), "hold_ms": hold_ms, "outbox": False, "path": "screen"}

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{CARD}/answer", body=json.dumps(body).encode(),
                             keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return r.status
    assert run(go()) == 202


def row_reads(ctx, engine, reply, choice, status="recorded"):
    """The engine's tick over the card's row as it now reads: `status`, with `reply` and the option `choice` keyed."""
    engine.sources = sources(ctx, router_row(status=status, reply=reply, choice=choice))
    run(engine.tick())


def unsigned(ctx):
    return [item_id for item_id in open_ids(ctx) if item_id.startswith("pipe:answer-unsigned")]


def kept(ctx):
    value = meta_get(ctx.db, CHECKED_KEY)
    return [] if value is None else [tuple(pair) for pair in json.loads(value)]


def hold_of(ctx):
    row = ctx.db.execute("SELECT state, reason FROM holds WHERE answer_id = ?", (ANSWER,)).fetchone()
    return row["state"], None if row["reason"] is None else json.loads(row["reason"])


def test_a_reply_naming_an_answer_id_that_no_device_sent_raises_a_notice(tmp_path):
    ctx, device, engine = fleet(tmp_path)
    ctx.clock.advance(1)
    row_reads(ctx, engine, f"app:{device}:screen:{FRESH}", 2)
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]


def test_a_reply_first_seen_after_its_answers_hold_was_dropped_raises_a_notice(tmp_path):
    ctx, device, engine = fleet(tmp_path)
    answer(ctx, device)
    ctx.clock.advance(1)
    row_reads(ctx, engine, "pane", 1)  # answered in the pane meanwhile: the hold is dropped, Not sent
    ctx.clock.advance(3)
    run(ctx.holds.tick(ctx.clock.now()))
    assert hold_of(ctx)[0] == "dropped" and ctx.calls == []
    ctx.clock.advance(1)
    row_reads(ctx, engine, f"app:{device}:screen:{ANSWER}", 2)  # the forger names the dropped answer
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]


def test_a_reply_in_the_answers_name_while_it_is_held_raises_a_notice_and_credits_no_answer(tmp_path):
    ctx, device, engine = fleet(tmp_path)
    answer(ctx, device)
    ctx.clock.advance(1)
    row_reads(ctx, engine, f"app:{device}:screen:{ANSWER}", 2)  # no call of the gateway's wrote it: none was made
    item = get_item(ctx.db, CARD)
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]
    assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == (
        "resolved_elsewhere", "answered_in_pane", "Answered at the terminal")  # never "Answered 2 · 1 s", Recorded
    state, reason = hold_of(ctx)
    assert (state, reason["code"], reason["text"]) == ("dropped", "resolved", "Not sent")  # at once
    assert (item["answer"]["receipt"]["state"], item["answer"]["receipt"]["text"]) == ("dropped", "Not sent")
    ctx.clock.advance(3)
    run(ctx.holds.tick(ctx.clock.now()))
    assert ctx.calls == []  # its hold dropped, R1 is never called for it


def test_a_row_that_expired_in_the_name_of_an_answer_still_held_is_given_no_receipt_by_rule_1(tmp_path):
    # C8.1's `expired` under the reply of an answer whose hold is still pending: no call of the gateway's claimed the
    # row. The card goes out with its question and nobody won; rule 1 writes the answer no receipt of its own, and the
    # hold's listener, told of the close, drops the hold, Not sent, so that R1 is never called for it
    ctx, device, engine = fleet(tmp_path)
    answer(ctx, device)
    ctx.clock.advance(1)
    told = []
    def as_rule_1_left_it(item_id, winner):  # heard before the holds hear it
        row = ctx.db.execute("SELECT state FROM answers WHERE answer_id = ?", (ANSWER,)).fetchone()
        told.append((item_id, winner, row["state"], get_item(ctx.db, CARD)["answer"]["receipt"]["state"]))
    engine.listeners.insert(0, as_rule_1_left_it)
    row_reads(ctx, engine, f"app:{device}:screen:{ANSWER}", None, status="expired")
    assert told == [(CARD, None, "held", "held")]
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["stream"], item["reason"]["code"], item["reason"]["text"]) == (
        "resolved_elsewhere", None, "question_gone", "Question gone")
    state, reason = hold_of(ctx)
    assert (state, reason["code"], reason["text"]) == ("dropped", "resolved", "Not sent")
    assert (item["answer"]["receipt"]["state"], item["answer"]["receipt"]["code"],
            item["answer"]["receipt"]["text"]) == ("dropped", "resolved", "Not sent")
    ctx.clock.advance(3)
    run(ctx.holds.tick(ctx.clock.now()))
    assert ctx.calls == []


def test_the_gateways_own_answer_raises_nothing_and_its_reply_is_judged_once(tmp_path):
    ctx, device, engine = fleet(tmp_path)
    answer(ctx, device)
    ctx.clock.advance(3)
    run(ctx.holds.tick(ctx.clock.now()))  # the hold applied, and R1 called: it recorded John's 1
    reply = f"app:{device}:screen:{ANSWER}"
    row_reads(ctx, engine, reply, 1)
    assert (get_item(ctx.db, CARD)["state"], unsigned(ctx)) == ("answered", [])
    assert kept(ctx) == [("2b3b5c56de32", reply)]


@pytest.mark.parametrize("keyed,replayed", [(2, True), (1, True), (2, False)])
def test_a_reply_written_in_the_answers_name_after_its_apply_raises_a_notice(tmp_path, keyed, replayed):
    # The forger writes John's reply between the apply and R1's claim, and R1 answers the gateway's call as a replay
    # (C8.2 step 4); or the option keyed is not his.
    ctx, device, engine = fleet(tmp_path, replayed=replayed)
    answer(ctx, device)
    ctx.clock.advance(3)
    run(ctx.holds.tick(ctx.clock.now()))
    row_reads(ctx, engine, f"app:{device}:screen:{ANSWER}", keyed)
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]


def test_a_reply_naming_an_answer_applied_and_then_dropped_unsent_raises_a_notice(tmp_path):
    ctx, device, engine = fleet(tmp_path)
    answer(ctx, device)
    ctx.switches.target_paused = lambda session_id, at: True  # its session's answers paused: nothing is sent
    ctx.clock.advance(3)
    run(ctx.holds.tick(ctx.clock.now()))
    # Kept for another try with nothing sent (C8.21): its hold applied, and no call of R1 made in its name
    assert hold_of(ctx)[0] == "applied" and ctx.calls == [] and get_item(ctx.db, CARD)["state"] == "delivering"
    ctx.clock.advance(1)
    row_reads(ctx, engine, f"app:{device}:screen:{ANSWER}", 2)
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]


def held_by(ctx, device, op, hold_ms):
    """John's Mark read (`read`, by its call) or Done (`done`) of the card, pending `hold_ms`: the card `held` by that
    hold. Done is a chat's write in the API, so its hold is placed as test_holds' `write_held` places one."""
    if op == "read":
        async def go():
            async with client_for(build_app(ctx)) as c:
                r = await signed(c, "POST", f"/v1/items/{CARD}/read",
                                 body=json.dumps({"read": True, "reason": "read", "hold_ms": hold_ms}).encode(),
                                 keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
                return r.status
        assert run(go()) == 202
    else:
        item = get_item(ctx.db, CARD)
        ctx.holds.place(device, "done", CARD, hold_ms, ctx.clock.now(),
                        prior_state={CARD: {"state": item["state"], "reason": item["reason"]}})
        put_item(ctx.db, {**item, "state": "held", "stream": None}, ctx.clock.now(), ctx.tag_key)
    assert get_item(ctx.db, CARD)["state"] == "held"


@pytest.mark.parametrize("op", ["read", "done"])
def test_an_answer_sent_and_then_recorded_while_a_later_write_holds_its_card_is_answered(tmp_path, op):
    # The R2 round's ruling on the re-review of slice R: rule 1 credits nothing to a reply in the answer's name only
    # while the answer's own hold is pending. Here the gateway applied it and R1 left it unconfirmed; John then marks
    # the card read, or is done with it, and while that write is pending R1's row is recorded under his answer's own
    # reply with his choice: the card is answered and the answer Recorded, never answered in the pane.
    ctx, device, engine = fleet(tmp_path, status="unconfirmed")
    answer(ctx, device)
    ctx.clock.advance(3)
    run(ctx.holds.tick(ctx.clock.now()))  # the hold applied, and R1 called: unconfirmed
    reply = f"app:{device}:screen:{ANSWER}"
    row_reads(ctx, engine, reply, 1, status="unconfirmed")
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["answer"]["receipt"]["state"]) == ("uncertain", "unconfirmed")
    ctx.clock.advance(5)
    held_by(ctx, device, op, 10000)
    ctx.clock.advance(2)
    row_reads(ctx, engine, reply, 1)  # R1's row confirms: recorded
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["reason"]["code"]) == ("answered", "answered")
    assert item["answer"]["receipt"]["text"] == "✓ Recorded"
    row = ctx.db.execute("SELECT state, receipt FROM answers WHERE answer_id = ?", (ANSWER,)).fetchone()
    assert (row["state"], json.loads(row["receipt"])["text"]) == ("recorded", "✓ Recorded")
    assert hold_of(ctx)[0] == "applied" and unsigned(ctx) == []


# Phase 2C (C7.7's `app:ha:` rows; the notifier plan's Task 12): a reply in the name of an answer from a notification
# is the gateway's own only when its store holds that answer, under the pseudo device `ha`, to that row's question.

FROM_A_CARD = "6d1f0a52-7c3e-4b8a-9f21-3e5d7c9b1a20"  # the `answer_id` that the reply names


def kept_as(ctx, device, op, target, answer_id=FROM_A_CARD):
    """A row of `answers` as the intake keeps one for a tap of a notification's button (C7.7): `device`'s write
    `answer_id`, `op` on `target`, with no hold and no signature."""
    now = ctx.clock.now()
    with txn(ctx.db):
        bind_write(ctx.db, device, answer_id, op, target, binding_sha256(device, target, "1", "0" * 64), None,
                   new_receipt("recorded", None, None, now), {"choice": "1", "via": "watch"}, None, now)


def checked(ctx, *rows):
    """One run of the health's checks at the clock's time over a snapshot whose router rows are `rows`."""
    now = ctx.clock.now()
    snapshot = FakeSources(now=now, router_rows=[RouterRow(**row) for row in rows], stewards={}).snapshot_now()
    run(Health(ctx).evaluate(snapshot, now))


@pytest.mark.parametrize("holds, raised", [
    ((HA_DEVICE, "answer", CARD), False),                                   # the answer to that row's question
    (None, True),                                                           # no answer of that id
    ((HA_DEVICE, "answer", "qna:ffffffffffff"), True),                      # an answer to another item
    ((HA_DEVICE, "read", CARD), True),                                      # a Mark read from the card, no answer
    (("7c1e2b9a40d3", "answer", CARD), True)])                              # an app's answer, not the pseudo device's
def test_an_app_ha_row_is_the_gateways_own_only_when_it_holds_that_answer(tmp_path, holds, raised):
    ctx = make_ctx(tmp_path)
    if holds is not None:
        kept_as(ctx, *holds)
    reply = f"app:ha:watch:{FROM_A_CARD}"
    row = router_row(status="recorded", reply=reply, choice=1)
    checked(ctx, row)
    assert unsigned(ctx) == (["pipe:answer-unsigned:1"] if raised else [])
    if raised:
        assert get_item(ctx.db, "pipe:answer-unsigned:1")["ask"] == (
            "An answer was recorded in your Watch's name that it did not send")
    assert kept(ctx) == [("2b3b5c56de32", reply)]
    ctx.clock.advance(5)
    checked(ctx, row)                                                       # judged once
    assert len(unsigned(ctx)) == int(raised)


def test_a_forms_tab_answered_from_a_notification_under_the_forms_item_is_the_gateways_own(tmp_path):
    # The form's item is the item of its first tab, and showed the second tab's row as its current step (§4.3 row 12):
    # an answer from the form's card is kept under the form's item id, and R1 writes its reply on the step's row.
    ctx = make_ctx(tmp_path)
    now = ctx.clock.now()
    form = blank_item("qna:dddddddddddd", "poll", "menu", "hera")
    form.update(since=ts(now), ask="Ship it?", native={**form["native"], "router_id": "dddddddddddd"})
    form["stream"] = stream_of(form)
    form = put_item(ctx.db, form, now, ctx.tag_key)
    put_item(ctx.db, {**form, "native": {**form["native"], "router_id": "eeeeeeeeeeee"}}, now, ctx.tag_key)
    kept_as(ctx, HA_DEVICE, "answer", "qna:dddddddddddd")
    reply = f"app:ha:iphone:{FROM_A_CARD}"
    step = router_row(id="eeeeeeeeeeee", status="recorded", reply=reply, choice=1)
    checked(ctx, step)
    assert unsigned(ctx) == [] and kept(ctx) == [("eeeeeeeeeeee", reply)]
    ctx.clock.advance(5)
    checked(ctx, step, router_row(id="ffffffffffff", status="recorded", reply=reply, choice=1))
    assert unsigned(ctx) == ["pipe:answer-unsigned:1"]                      # the reply copied onto another row
    assert get_item(ctx.db, "pipe:answer-unsigned:1")["ask"] == (
        "An answer was recorded in your iPhone's name that it did not send")
