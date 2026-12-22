# gateway/tests/test_router_executor.py
import json
from pathlib import Path
import pytest
from agent_inbox.executors.router import r1_payload, send_router_answer
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.run import RunResult
from agent_inbox.store import put_item, get_item
from agent_inbox import redelivery
from tests.helpers import run, make_ctx, fake_runner, kept_as, router_row, events

FIX = Path(__file__).parent / "fixtures"
SIG = {"keyid": "7c1e2b9a40d3.sig", "signature_input": "inbox=(...)", "signature": "inbox=:x:", "content_digest": "sha-256=:y:"}
ANSWER = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "choice": "1", "device_id": "7c1e2b9a40d3", "path": "screen", "signature": SIG}

def d1(ctx):
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="", state="sending", stream=None)
    return put_item(ctx.db, item, 1794090010.0, ctx.tag_key)

def test_payload_is_c8_2():
    item = json.loads((FIX / "item_d1.json").read_text())
    assert r1_payload(item, "1", "7c1e2b9a40d3", "screen", ANSWER["answer_id"], SIG) == {
        "principal": "app", "question_id": "2b3b5c56de32", "text": "1", "expected_label": "File (2) only",
        "message": "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "signature": SIG}

@pytest.mark.parametrize("status,reason,receipt,state", [
    ("recorded", None, "recorded", "answered"),
    ("awaiting_confirmation", None, "awaiting_confirmation", "awaiting_confirmation"),
    ("unconfirmed", None, "unconfirmed", "uncertain"),
    ("refused", "changed", "refused", "refused"),
    ("refused", "label_mismatch", "refused", "refused"),
    ("refused", "session_changed", "refused", "refused")])
def test_outcomes(tmp_path, status, reason, receipt, state):
    ctx = make_ctx(tmp_path); item = d1(ctx)
    ctx.run = fake_runner({"router": {"handled": True, "status": status, "reason": reason, "row_status": status,
                                      "winner": None, "replayed": False, "enter_sent": status != "refused", "response": ""}}, [])
    got = run(send_router_answer(ctx, item, ANSWER))
    after = get_item(ctx.db, item["id"])
    assert (got["state"], after["state"]) == (receipt, state)
    if reason == "label_mismatch":
        assert after["marks"]["needs_pane"] == "Labels differ: answer at the terminal"
    if reason == "session_changed":
        assert after["marks"]["rereading"] is True

def test_publishing_waits_then_calls_once_more(tmp_path):
    ctx = make_ctx(tmp_path); item = d1(ctx); calls = []
    replies = iter([{"handled": True, "status": "refused", "reason": "publishing"}, {"handled": True, "status": "recorded", "reason": None}])
    async def fake(argv, **kw):
        calls.append(argv)
        return RunResult(0, next(replies), 1, "0" * 64, False)
    ctx.run = fake
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    assert run(send_router_answer(ctx, item, ANSWER))["state"] == "recorded" and len(calls) == 2

@pytest.mark.parametrize("row_status,reply,receipt", [
    ("submitting", "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "uncertain"), ("pending", None, "refused")])
def test_timeout_settles_from_the_row_without_retry(tmp_path, row_status, reply, receipt):
    ctx = make_ctx(tmp_path); item = d1(ctx); calls = []
    async def fake(argv, **kw):
        calls.append(argv)
        return RunResult(None, None, 0, "0" * 64, True)
    ctx.run = fake
    ctx.read_row = lambda qid: RouterRow(**router_row(status=row_status, reply=reply))
    assert run(send_router_answer(ctx, item, ANSWER))["state"] == receipt and len(calls) == 1


# Beyond the brief: rule 1 of withdrawal reads the rows of the app's answers through `settle_from_row`, and the item's
# own answer takes the receipt the row gives it, on the item and on its row of `answers`; the mapping itself; then the
# executor's receipts, refusals, waits, settles, records and locks, and the copy `make_ctx` gives.

import asyncio
import gc
import logging
import sqlite3
import threading
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import router as router_module
from agent_inbox.executors.locks import SessionLocks
from agent_inbox.executors.router import R1_TIMEOUT_S, settle_from_row
from agent_inbox.launch import data_dir
from agent_inbox.readers.routerstore import RouterUnavailable
from agent_inbox.routercopy import COPY_FILES, current
from agent_inbox.store import meta_get, txn
from tests.fakes import FakeSources
from tests.helpers import APPROVED_COPY, CTX_NOW, make_router_db

T0 = CTX_NOW
ITEM = "qna:2b3b5c56de32"
DEVICE, ANSWER_ID = ANSWER["device_id"], ANSWER["answer_id"]
APP = f"app:{DEVICE}:screen:{ANSWER_ID}"
OTHER = "app:aaaaaaaaaaaa:screen:1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"  # another device's answer
SENDING = {"state": "sending", "code": None, "text": "Sending 1", "at": ts(T0)}

def answered(ctx, state="sending", receipt=SENDING, at=T0):
    """d1 in `state` holding the app's answer ANSWER, given at `at` with `receipt`, and the answer's row of `answers`,
    as the answer call and its applier leave them (Tasks 29 and 31)."""
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(seq=0, rev=0, display_digest="", tag="", state=state, stream=None, answer={
        "answer_id": ANSWER_ID, "by": "app", "device_id": DEVICE, "via": None, "path": "screen", "choice": "1",
        "condition": None, "text": None, "given_at": ts(at), "hold_id": None, "due_at": None, "receipt": receipt,
        "decision": None})
    stored = put_item(ctx.db, item, at, ctx.tag_key)
    ctx.db.execute("INSERT INTO answers VALUES (?, ?, 'answer', ?, ?, NULL, ?, ?, '{}', NULL, ?)",
                   (DEVICE, ANSWER_ID, item["id"], "0" * 64, receipt["state"], json.dumps(receipt), at))
    return stored

def answers_row(ctx):
    """The receipt on the answer's row of `answers`, after checking that the row's `state` is the receipt's."""
    row = ctx.db.execute("SELECT state, receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                         (DEVICE, ANSWER_ID)).fetchone()
    receipt = json.loads(row["receipt"])
    assert row["state"] == receipt["state"]
    return receipt

def engine_over(ctx, rows, now):
    return Engine(ctx, FakeSources(now=now, router_rows=[RouterRow(**row) for row in rows], stewards={}))

def router_calls(ctx):
    """The bodies of the audit's `router-call` records, oldest first."""
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = 'router-call' "
                                                              "ORDER BY seq")]

# Rule 1 through settle_from_row.

def test_the_rows_record_of_the_items_own_answer_settles_its_receipt_on_the_item_and_its_answers_row(tmp_path):
    ctx = make_ctx(tmp_path)
    answered(ctx, "awaiting_confirmation", {**SENDING, "state": "awaiting_confirmation",
                                             "text": "Sent; the display has not caught up"})
    run(engine_over(ctx, [router_row(status="recorded", reply=APP, choice=1)], T0 + 9).tick())
    item = get_item(ctx.db, ITEM)
    recorded = {"state": "recorded", "code": None, "text": "✓ Recorded", "at": ts(T0 + 9)}
    assert (item["state"], item["reason"]["text"]) == ("answered", "Answered 1 · 9 s")
    assert item["answer"]["receipt"] == answers_row(ctx) == recorded

def test_an_unsettled_confirmation_turns_the_items_own_receipt_uncertain_after_two_minutes(tmp_path):
    ctx = make_ctx(tmp_path)
    answered(ctx)
    engine = engine_over(ctx, [router_row(status="awaiting_confirmation", reply=APP)], T0 + 1)
    run(engine.tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"]["text"]) == ("awaiting_confirmation",
                                                                  "Sent; the display has not caught up")
    engine.sources = FakeSources(now=T0 + 121, router_rows=[RouterRow(**router_row(status="awaiting_confirmation",
                                                                                    reply=APP))], stewards={})
    run(engine.tick())
    item = get_item(ctx.db, ITEM)
    uncertain = {"state": "uncertain", "code": None, "text": "Uncertain: check the session", "at": ts(T0 + 121)}
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)) == ("uncertain", uncertain, uncertain)

def test_a_submitting_row_of_the_items_own_answer_is_uncertain_90_s_after_the_item_entered_sending(tmp_path):
    ctx = make_ctx(tmp_path)
    answered(ctx, at=T0)
    run(engine_over(ctx, [router_row(status="submitting", reply=APP)], T0 + 89).tick())
    assert get_item(ctx.db, ITEM)["state"] == "sending" and answers_row(ctx) == SENDING
    run(engine_over(ctx, [router_row(status="submitting", reply=APP)], T0 + 90).tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"]["state"], answers_row(ctx)["state"]) == ("uncertain",) * 3

def test_another_answers_row_moves_the_item_and_leaves_its_own_answers_receipt(tmp_path):
    ctx = make_ctx(tmp_path)
    claimed = {"state": "refused", "code": "claimed", "text": "Already answered at the terminal", "at": ts(T0)}
    answered(ctx, receipt=claimed)
    run(engine_over(ctx, [router_row(status="recorded", reply=OTHER, choice=2)], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)) == ("answered", claimed, claimed)

# The mapping: C8.2's last row, which the executor's settle, rule 1 and the startup (Task 38) share.

@pytest.mark.parametrize("status,reply,called_at,now,expected", [
    ("recorded", APP, None, T0, ("recorded", "answered")),
    ("awaiting_confirmation", APP, None, T0, ("awaiting_confirmation", "awaiting_confirmation")),
    ("unconfirmed", APP, None, T0, ("unconfirmed", "uncertain")),
    ("recorded", "app:ha:watch:" + ANSWER_ID, None, T0, ("recorded", "answered")),  # from a notification
    ("submitting", APP, T0, T0 + R1_TIMEOUT_S - 1, None),  # the call may still be pressing keys
    ("submitting", APP, T0, T0 + R1_TIMEOUT_S, ("uncertain", "uncertain")),
    ("submitting", APP, None, T0, ("uncertain", "uncertain")),  # the call's start unknown: at once
    ("pending", None, None, T0, ("refused", "refused")),  # never claimed: no key was pressed
    ("recorded", "1435990000000000000", None, T0, None),  # Discord's answer is the engine's to read
    ("recorded", "policy:claude-command-approval:2b3b5c56de32", None, T0, None),
    ("recorded", "app:7C1E2B9A40D3:screen:" + ANSWER_ID, None, T0, None),  # not C8.2's message: no one's answer
    ("publishing", None, None, T0, None),
    ("resolved_elsewhere", None, None, T0, None),
    ("resolved_elsewhere", APP, None, T0, ("uncertain", None)),  # claimed, then gone: the item follows the row
])
def test_settle_from_row_is_c8_2s_last_row(status, reply, called_at, now, expected):
    # The executor's settle, its launcher reaped (the coordinator's ruling on Task 30, applied in Task 30c).
    row = RouterRow(**router_row(status=status, reply=reply))
    assert settle_from_row(row, now, called_at, launcher_dead=True) == expected

# The executor: what reaches R1.

def recording(replies, calls, *, advance=0.0, ctx=None):
    """A runner that notes each call's command line, stdin and timeout, moves `ctx`'s clock on by `advance`, and answers
    with the next of `replies`, each a RunResult or R1's stdout object (exit 0)."""
    replies = iter(replies)
    async def fake(argv, *, stdin=None, timeout, env=None):
        calls.append({"argv": argv, "stdin": stdin, "timeout": timeout})
        if ctx is not None:
            ctx.clock.advance(advance)
        reply = next(replies)
        return reply if isinstance(reply, RunResult) else RunResult(0, reply, 1, "0" * 64, False)
    return fake

def r1(status, reason=None, **extra):
    return {"handled": True, "principal": "app", "question_id": "2b3b5c56de32", "status": status, "reason": reason,
            "row_status": status, "winner": None, "replayed": False, "enter_sent": False, "response": None, **extra}

TIMED_OUT = RunResult(None, None, 0, "0" * 64, True)
EXITED = RunResult(1, None, 0, "0" * 64, False)

def test_the_launchers_router_subcommand_runs_from_the_approved_copy_with_c8_2s_stdin_and_timeout(tmp_path):
    ctx = make_ctx(tmp_path); item = d1(ctx); calls = []
    ctx.run = recording([r1("recorded")], calls)
    run(send_router_answer(ctx, item, ANSWER))
    (call,) = calls
    code = call["argv"][call["argv"].index("--code") + 1]
    assert (code, call["argv"][-1], call["timeout"]) == (str(tmp_path / "router" / APPROVED_COPY / "director"),
                                                         "router", 90.0)
    assert json.loads(call["stdin"]) == r1_payload(item, "1", DEVICE, "screen", ANSWER_ID, SIG)

def test_a_forms_step_is_answered_under_its_current_tab_and_a_choice_it_lacks_is_never_sent(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    item = json.loads((FIX / "item_d1.json").read_text())
    item["native"]["router_id"] = "0123456789ab"  # the form's later step (C1.2: `native.router_id`)
    assert r1_payload(item, "2", DEVICE, "keyboard", ANSWER_ID, SIG)["question_id"] == "0123456789ab"
    with pytest.raises(KeyError):
        r1_payload(item, "4", DEVICE, "screen", ANSWER_ID, SIG)
    with pytest.raises(ValueError):
        r1_payload({**item, "options": [{**item["options"][0], "label": None}]}, "1", DEVICE, "screen", ANSWER_ID, SIG)
    ctx = make_ctx(tmp_path); stored = d1(ctx); calls = []
    ctx.run = recording([], calls)
    got = run(send_router_answer(ctx, stored, {**ANSWER, "choice": "4"}))
    assert (got["state"], got["code"], calls) == ("refused", "not_sent", [])
    assert [(e["target"], e["reason"]) for e in events(caplog) if e["event"] == "router.bug"] == [(ITEM, "payload")]

def kept(ctx, why, got=None):
    """The answer of the card was not delivered for `why`, nothing sent, and is John's still (C8.21; J90): kept for
    another try, or, for a cause that no waiting mends, its tries ended; its item out of the stream either way, and
    `got`, where given, the receipt that the executor returned."""
    item, row = get_item(ctx.db, ITEM), answers_row(ctx)
    assert (item["state"], item["stream"], (item["reason"] or {}).get("code")) == kept_as(row, why)
    assert item["answer"]["receipt"] == row and got in (None, row)


# The executor: R1's reply, the receipt and the item.

@pytest.mark.parametrize("status,reason,receipt,code,text", [
    ("recorded", None, "recorded", None, "✓ Recorded"),
    ("awaiting_confirmation", None, "awaiting_confirmation", None, "Sent; the display has not caught up"),
    ("unconfirmed", None, "unconfirmed", None, "⚠ Unconfirmed: check the terminal"),
    ("refused", "changed", "refused", "changed", "That question changed or was answered locally. No input sent."),
    ("refused", "session_changed", "refused", "session_changed", "Changed at the terminal: re-reading"),
    ("refused", "claimed", "refused", "claimed", "Already answered at the terminal"),
    ("refused", "not_pending", "refused", "not_pending", "Already answered at the terminal"),
])
def test_the_receipt_is_c11_2s_line_on_the_items_answer_and_its_answers_row(tmp_path, status, reason, receipt, code,
                                                                             text):
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([r1(status, reason)], [])
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert got == get_item(ctx.db, ITEM)["answer"]["receipt"] == answers_row(ctx) == {
        "state": receipt, "code": code, "text": text, "at": ts(T0)}

def test_a_recorded_answer_is_answered_counted_from_the_tap_and_leaves_the_stream(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx, at=T0 - 7)
    ctx.run = recording([r1("recorded")], [])
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["stream"], item["reason"]["text"]) == ("answered", None, "Answered 1 · 7 s")

@pytest.mark.parametrize("reason", ["changed", "session_changed"])
def test_an_answer_refused_because_its_question_changed_leaves_the_changed_question_in_its_run(tmp_path, reason):
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([r1("refused", reason)], [])
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("refused", "blocking", "refused")
    assert (item["marks"]["needs_pane"], item["marks"]["rereading"]) == (None, reason == "session_changed")
    assert redelivery.read_waits(ctx.db) == {}                       # that answer is not kept: it fits no question now

def test_an_answer_whose_labels_differ_is_not_tried_again_and_its_notice_is_raised(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([r1("refused", "label_mismatch")], [])
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    kept(ctx, "label_mismatch", got)
    item = get_item(ctx.db, ITEM)
    assert item["state"] == "undelivered" and item["marks"]["needs_pane"] == "Labels differ: answer at the terminal"
    assert got["text"] == "Not delivered: the labels differ; answer at the terminal"

@pytest.mark.parametrize("reason", ["claimed", "not_pending"])
def test_an_answer_that_another_won_leaves_the_item_to_follow_the_row(tmp_path, reason):
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([r1("refused", reason, winner="1435990000000000000")], [])
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert get_item(ctx.db, ITEM)["state"] == "sending"  # the engine's rule 1 reads the winner from the row
    run(engine_over(ctx, [router_row(status="recorded", reply="1435990000000000000", choice=2)], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"]["code"]) == ("answered_on_discord", reason)

def test_only_an_item_still_sending_moves_though_its_answer_takes_the_receipt(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx, "open")  # a form's later tab reopened it during the call (Task 25)
    ctx.run = recording([r1("recorded")], [])
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"]["state"], answers_row(ctx)["state"]) == ("open", "recorded",
                                                                                              "recorded")

def test_an_item_that_holds_a_later_answer_keeps_that_answers_receipt(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx)
    later = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"  # a form's next tab, answered while this call ran (Task 31)
    item = get_item(ctx.db, ITEM)
    put_item(ctx.db, {**item, "answer": {**item["answer"], "answer_id": later}}, T0, ctx.tag_key)
    ctx.run = recording([r1("recorded")], [])
    run(send_router_answer(ctx, item, ANSWER))
    held = get_item(ctx.db, ITEM)["answer"]
    assert (held["answer_id"], held["receipt"], answers_row(ctx)["state"]) == (later, SENDING, "recorded")

@pytest.mark.parametrize("reasons,paused", [
    (["changed", "label_mismatch", "claimed"], True),  # §13.9: three refusals in 600 s pause the session's answers
    (["changed", "session_changed"], False),
    (["invalid_choice", "custom_choice", "bad_request"], False),  # a bug is no refusal of the session's
])
def test_the_routers_refusals_count_toward_pausing_the_sessions_answers(tmp_path, reasons, paused):
    ctx = make_ctx(tmp_path); item = d1(ctx)
    ctx.run = recording([r1("refused", reason) for reason in reasons], [])
    for _ in reasons:
        run(send_router_answer(ctx, item, ANSWER))
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is paused

@pytest.mark.parametrize("reason", ["invalid_choice", "custom_choice", "bad_request", "not_found", "no_such_reason"])
def test_a_refusal_that_means_a_bug_is_not_sent_and_named_only_in_the_log(tmp_path, caplog, reason):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([r1("refused", reason)], [])
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    kept(ctx, reason, got)                                           # nothing was sent: kept, and tried again
    assert get_item(ctx.db, ITEM)["state"] == "delivering"
    assert [(e["target"], e["question"], e["reason"]) for e in events(caplog) if e["event"] == "router.bug"] == [
        (ITEM, "2b3b5c56de32", reason)]

# The executor: a write that the copy or the switches do not allow calls nothing.

class Drifted:
    """A guard whose copy's files no longer match."""
    def check_files(self, now):
        return False

class Unreadable:
    """A guard whose check cannot be made: the store locked past its busy timeout."""
    def check_files(self, now):
        raise sqlite3.OperationalError("database is locked")

def no_copy(ctx):
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = 'router_copy'")

def kill_switch(ctx):
    ctx.cfg.kill_switch_path.write_text("")

def breaker(ctx):
    for _ in range(3):
        ctx.switches.note_digest_mismatch(T0)

@pytest.mark.parametrize("stand,code", [
    (no_copy, "router_drift"),
    (lambda ctx: setattr(ctx, "copy", Drifted()), "router_drift"),
    (lambda ctx: setattr(ctx, "copy", Unreadable()), "router_drift"),
    (lambda ctx: setattr(ctx, "copy", None), "router_drift"),
    # a store drifted, or not read against the copy: the path held while the files match (rulings on Tasks 18, 20c)
    (lambda ctx: ctx.switches.pause_path("router", "router_drift", T0), "router_drift"),
    (kill_switch, "writes_disabled"),
    (breaker, "breaker_tripped"),
])
def test_a_write_the_copy_or_the_switches_refuse_calls_nothing(tmp_path, stand, code):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([], calls)
    stand(ctx)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert calls == [] and got["state"] == "retrying" and got["code"] == code
    kept(ctx, got["code"], got)                                      # kept until the pause or the switch is lifted
    assert router_calls(ctx) == []

# The executor: `publishing`, the one case that is called twice.

def test_the_publishing_wait_is_c8_2s():
    assert (router_module.PUBLISHING_POLL_S, router_module.PUBLISHING_WAIT_S, R1_TIMEOUT_S) == (5.0, 60.0, 90.0)

def short_wait(monkeypatch, ctx, read):
    """`read` as the context's reader of the router's row, each read moving the context's clock on by half of C8.2's
    wait. The wait is counted on that clock, which stands still in a test, so it is spent at the second read however
    long a loaded host takes to start a read's thread; only the poll between the reads is real time, 10 ms."""
    monkeypatch.setattr(router_module, "PUBLISHING_POLL_S", 0.01)
    def moving(qid):
        ctx.clock.advance(router_module.PUBLISHING_WAIT_S / 2)
        return read(qid)
    ctx.read_row = moving

def test_a_wait_spent_on_a_card_still_publishing_is_not_sent_and_called_once(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []; reads = []
    ctx.run = recording([r1("refused", "publishing")], calls)
    short_wait(monkeypatch, ctx, lambda qid: reads.append(qid) or RouterRow(**router_row(status="publishing")))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["code"], len(calls), get_item(ctx.db, ITEM)["state"]) == ("not_sent", 1, "delivering")
    kept(ctx, "not_sent", got)
    assert reads == ["2b3b5c56de32"] * 2  # read at once, and again until the 60 s are spent

def test_a_row_that_cannot_be_read_through_the_wait_is_not_sent(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []; reads = []
    ctx.run = recording([r1("refused", "publishing")], calls)
    def locked(qid):
        reads.append(qid)
        raise RouterUnavailable("locked")
    short_wait(monkeypatch, ctx, locked)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["code"], len(calls), get_item(ctx.db, ITEM)["state"]) == ("not_sent", 1, "delivering")
    assert len(reads) == 2  # a read that fails is no answer: the wait goes on to its end

def test_a_card_answered_elsewhere_during_the_wait_is_not_sent_and_follows_its_row(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([r1("refused", "publishing")], calls)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="recorded", reply="1435990000000000000", choice=2))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["code"], len(calls), get_item(ctx.db, ITEM)["state"]) == ("not_sent", 1, "sending")

def test_publishing_refused_again_is_not_sent_and_never_a_third_call(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([r1("refused", "publishing"), r1("refused", "publishing")], calls)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["code"], len(calls), get_item(ctx.db, ITEM)["state"]) == ("publishing", 2, "delivering")
    assert not any(e["event"] == "router.bug" for e in events(caplog))

def test_the_second_call_is_checked_against_the_copy_again(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    first = recording([r1("refused", "publishing")], calls)
    async def drifts_after_the_first(argv, **kw):
        ctx.copy = Drifted()  # the copy's files changed during the wait
        return await first(argv, **kw)
    ctx.run = drifts_after_the_first
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["code"], len(calls)) == ("router_drift", 1)

# The executor: a call that may have pressed a key is settled from the row and never made again.

@pytest.mark.parametrize("result", [TIMED_OUT, EXITED, r1("error", "routing_failed"),
                                    {"handled": True, "status": "done"},  # not C8.2's object
                                    r1("refused", "Labels differ")])  # a reason that is text, not a code
def test_a_call_that_tells_nothing_is_settled_from_the_row_and_never_made_again(tmp_path, result):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([result], calls)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="recorded", reply=APP, choice=1))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["state"], get_item(ctx.db, ITEM)["state"], len(calls)) == ("recorded", "answered", 1)

def test_a_fast_error_with_the_row_claimed_is_left_for_the_row_to_settle(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([EXITED], calls)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="submitting", reply=APP))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["state"], got["text"], len(calls)) == ("sending", "Sending 1", 1)
    assert (get_item(ctx.db, ITEM)["state"], answers_row(ctx)) == ("sending", SENDING)  # C8.2: uncertain after 90 s
    run(engine_over(ctx, [router_row(status="submitting", reply=APP)], T0 + 90).tick())
    assert (get_item(ctx.db, ITEM)["state"], answers_row(ctx)["state"]) == ("uncertain", "uncertain")

def test_an_error_after_the_calls_90_s_with_the_row_claimed_is_uncertain(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([r1("error", "routing_failed")], calls, advance=R1_TIMEOUT_S, ctx=ctx)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="submitting", reply=APP))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["state"], get_item(ctx.db, ITEM)["state"], len(calls)) == ("uncertain", "uncertain", 1)

@pytest.mark.parametrize("row,receipt,code,state", [
    (None, "uncertain", None, "uncertain"),  # a row that cannot be read: whether a key was pressed is unknown
    # another answer's claim: already answered, the item following the row (the carried ruling on Tasks 30 and 31)
    (router_row(status="recorded", reply=OTHER, choice=2), "refused", "not_pending", "sending"),
    (router_row(status="submitting", reply=OTHER), "refused", "not_pending", "sending"),
    (router_row(status="recorded", reply="1435990000000000000", choice=2), "refused", "not_pending", "sending"),
    (router_row(status="publishing"), "retrying", "not_sent", "delivering"),  # never claimed, still open: kept
    # gone with no answer: changed, as R1 refuses it, the item following the row (the ruling on Task 30, N3)
    (router_row(status="resolved_elsewhere"), "refused", "changed", "sending"),
    (router_row(status="awaiting_confirmation", reply=APP), "awaiting_confirmation", None, "awaiting_confirmation"),
    (router_row(status="unconfirmed", reply=APP), "unconfirmed", None, "uncertain"),
])
def test_a_timed_out_call_follows_what_the_row_says(tmp_path, row, receipt, code, state):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([TIMED_OUT], calls)
    def read(qid):
        if row is None:
            raise RouterUnavailable("unreadable")
        return RouterRow(**row)
    ctx.read_row = read
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["state"], got["code"], get_item(ctx.db, ITEM)["state"], len(calls)) == (receipt, code, state, 1)

@pytest.mark.parametrize("result", [TIMED_OUT, EXITED, r1("error", "routing_failed"), {"handled": True}])
def test_a_call_that_tells_nothing_is_refused_as_already_answered_when_another_answer_holds_the_row(tmp_path, result):
    # C11.2 keeps `not_sent` for an error or timeout settled to `pending`; a reply by another surface is R1's own
    # refusal, `not_pending`, with the winner's line of C11.1, on the item's answer and its row of `answers` (the
    # carried ruling, and the coordinator's ruling on Task 30).
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([result], calls)
    discord = router_row(status="recorded", reply="1435990000000000000", choice=2)
    ctx.read_row = lambda qid: RouterRow(**discord)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    taken = {"state": "refused", "code": "not_pending", "text": "Already answered on Discord: 2.", "at": ts(T0)}
    assert (got, get_item(ctx.db, ITEM)["answer"]["receipt"], answers_row(ctx), len(calls)) == (taken, taken, taken, 1)
    assert get_item(ctx.db, ITEM)["state"] == "sending"  # the item follows the row: the engine's rule 1 reads it
    run(engine_over(ctx, [discord], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)) == ("answered_on_discord", taken, taken)

@pytest.mark.parametrize("row,code", [(router_row(status="recorded", reply=OTHER, choice=2), "not_pending"),
                                      (router_row(status="resolved_elsewhere"), "changed")])
@pytest.mark.parametrize("result", [TIMED_OUT, EXITED, r1("error", "routing_failed"), {"handled": True}])
def test_the_gateways_own_settle_after_a_call_that_told_nothing_counts_for_nothing(tmp_path, row, code, result):
    # §13.9 counts the router's refusals, R1's own, and not the gateway's reading of the row after a call that told
    # nothing (the coordinator's ruling on Task 30, N2).
    ctx = make_ctx(tmp_path); item = d1(ctx)
    ctx.run = recording([r1("refused", "changed"), r1("refused", "label_mismatch"), result], [])
    ctx.read_row = lambda qid: RouterRow(**row)
    codes = [run(send_router_answer(ctx, item, ANSWER))["code"] for _ in range(3)]
    assert codes == ["changed", "label_mismatch", code]
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False

def test_a_row_taken_during_the_publishing_wait_is_not_sent_and_counts_for_nothing(tmp_path):
    ctx = make_ctx(tmp_path); item = d1(ctx)
    ctx.run = recording([r1("refused", "changed"), r1("refused", "label_mismatch"), r1("refused", "publishing")], [])
    ctx.read_row = lambda qid: RouterRow(**router_row(status="recorded", reply=OTHER, choice=2))
    codes = [run(send_router_answer(ctx, item, ANSWER))["code"] for _ in range(3)]
    assert codes == ["changed", "label_mismatch", "not_sent"]  # C8.2: otherwise refused, Not sent
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False

def test_a_replay_of_the_answer_in_flight_waits_for_its_row(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([r1("submitting", "in_flight", replayed=True, response=None)], calls)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["state"], get_item(ctx.db, ITEM)["state"], answers_row(ctx), len(calls)) == ("sending", "sending",
                                                                                           SENDING, 1)
    # amended for the coordinator's ruling on Task 40c: the call's outcome follows its `calling` record
    assert [(call["status"], call.get("replayed")) for call in router_calls(ctx)] == [("calling", None),
                                                                                    ("submitting", True)]

def test_the_router_store_itself_settles_a_timed_out_call(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True); answered(ctx)
    director = tmp_path / "conductor" / "director"
    director.mkdir()
    make_router_db(director / "discord-qna.sqlite3", [router_row(status="submitting", reply=APP)])
    ctx.run = recording([TIMED_OUT, TIMED_OUT], [])
    assert run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))["state"] == "uncertain"  # make_ctx's reader
    ctx.read_row = None  # the executor's own reading of the store that `launch.data_dir` names
    assert run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))["state"] == "uncertain"

# The executor: the audit records each call, never text.

IDS = {"op": "router-call", "at": ts(T0), "device_id": DEVICE, "answer_id": ANSWER_ID, "target": ITEM,
       "question_id": "2b3b5c56de32"}

def test_each_call_is_recorded_with_its_ids_status_reason_and_replay_and_never_text(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx)
    said = "Q:2b3b5c56de32: selected 1. File (2) only (Recommended). The menu advanced."
    ctx.run = recording([r1("refused", "publishing"), r1("recorded", response=said)], [])
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    # amended for the coordinator's ruling on Task 40c: each call is recorded `calling` before it begins
    assert [{k: v for k, v in body.items() if k != "seq"} for body in router_calls(ctx)] == [
        {**IDS, "status": "calling", "reason": None},
        {**IDS, "status": "refused", "reason": "publishing", "replayed": False},
        {**IDS, "status": "calling", "reason": None},
        {**IDS, "status": "recorded", "reason": None, "replayed": False}]
    text = " ".join(row["body"] for row in ctx.db.execute("SELECT body FROM audit"))
    assert "File (2)" not in text and "selected" not in text and SIG["signature"] not in text

# Amended for the residual round's ruling on F1's runtime diagnostics: `{"handled": false}`, which only a copy without
# R1 answers, is recorded as that, `copy_lacks_r1`, no more as a stdout out of C8.2's shape.
@pytest.mark.parametrize("result,reason", [(TIMED_OUT, "timeout"), (EXITED, "exit"),
                                           ({"handled": False}, "copy_lacks_r1"), ({"handled": "no"}, "malformed")])
def test_a_call_with_no_reply_of_c8_2s_is_recorded_as_an_error_with_the_gateways_reason(tmp_path, result, reason):
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([result], [])
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    # amended for the coordinator's ruling on Task 40c: the call is recorded `calling` before it begins
    assert [{k: v for k, v in body.items() if k != "seq"} for body in router_calls(ctx)] == [
        {**IDS, "status": "calling", "reason": None}, {**IDS, "status": "error", "reason": reason, "replayed": False}]

# The sessions' locks.

def test_a_session_has_one_lock_and_another_session_another():
    locks = SessionLocks()
    assert locks.lock("0a1b2c3d-1794000000") is locks.lock("0a1b2c3d-1794000000")
    assert locks.lock("0a1b2c3d-1794000000") is not locks.lock("9b8a7c6d-1794005000")

def card(ctx, router_id, session_id):
    """d1 under another router id, `sending`, its asker the session `session_id`."""
    item = json.loads((FIX / "item_d1.json").read_text())
    item.update(id=f"qna:{router_id}", seq=0, rev=0, display_digest="", tag="", state="sending", stream=None)
    item["native"] = {**item["native"], "router_id": router_id}
    item["asker"] = {**item["asker"], "session_id": session_id}
    return put_item(ctx.db, item, T0, ctx.tag_key)

@pytest.mark.parametrize("sessions,most", [
    (("0a1b2c3d-1794000000", "0a1b2c3d-1794000000"), 1),
    (("0a1b2c3d-1794000000", "9b8a7c6d-1794005000"), 2),
    (("0a1b2c3d-1794000000", None), 2),
    ((None, None), 1),  # cards whose session cannot be named share one lock
])
def test_one_session_takes_one_answer_at_a_time(tmp_path, sessions, most):
    ctx = make_ctx(tmp_path)
    first, second = card(ctx, "111111111111", sessions[0]), card(ctx, "222222222222", sessions[1])
    running, overlap = [], []
    async def slow(argv, **kw):
        running.append(argv)
        overlap.append(len(running))
        await asyncio.sleep(0.02)
        running.remove(argv)
        return RunResult(0, r1("recorded"), 1, "0" * 64, False)
    ctx.run = slow
    async def both():
        await asyncio.gather(send_router_answer(ctx, first, ANSWER), send_router_answer(ctx, second, ANSWER))
    run(both())
    assert max(overlap) == most and [get_item(ctx.db, item["id"])["state"] for item in (first, second)] == [
        "answered", "answered"]

# The copy and the row that `make_ctx` gives (the rulings S2130-05, self3140-16 and F-9).

def test_make_ctx_approves_a_copy_whose_checks_run_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    async def no_calls(argv, **kw):
        raise AssertionError("the copy's checks run no program")
    ctx.run = no_calls
    info = current(ctx.db, ctx.cfg)
    assert (info.commit, info.dir, sorted(info.sha256)) == (APPROVED_COPY, tmp_path / "router" / APPROVED_COPY,
                                                            sorted(COPY_FILES))
    assert json.loads(meta_get(ctx.db, "router_copy"))["approved_by"] == "terminal"
    assert ctx.copy.check_files(T0) is True and run(ctx.copy.check_stores(T0)) == []
    # amended for Task 2 of the dialog plan: the slice-1 copy's markers, R1 and R2 (C8.9, C10.1)
    assert ctx.copy.status() == {"commit": APPROVED_COPY, "approved_at": ts(T0), "commits_since": 0,
                                 "files_changed": 0, "drift": False,
                                 "capabilities": {"r1": True, "r2": True, "r6": False, "r8": False,
                                                  "no_then_chat": False, "handover": False}}
    assert ctx.switches.paused() == [] and ctx.db.execute("SELECT COUNT(*) FROM audit").fetchone()[0] == 0

def test_make_ctx_reads_rows_from_the_router_store_that_its_data_dir_names(tmp_path):
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)
    director = tmp_path / "conductor" / "director"
    director.mkdir()
    make_router_db(director / "discord-qna.sqlite3", [router_row(status="submitting", reply=APP)])
    assert ctx.read_row("2b3b5c56de32") == RouterRow(**router_row(status="submitting", reply=APP))
    assert ctx.read_row("0123456789ab") is None

def test_make_ctx_without_the_fleet_never_reads_the_configured_conductors_store(tmp_path, monkeypatch):
    # The default `conductor_dir` is the live conductor's, ~/.local/share/agent-deck/conductor: here a decoy under a
    # HOME of the test's own, whose store holds the card answered. The context reads a store under its own state
    # directory instead, which is not there, so the read fails closed on every host and the call stays uncertain.
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    live = tmp_path / "home" / ".local/share/agent-deck/conductor/director"
    live.mkdir(parents=True)
    make_router_db(live / "discord-qna.sqlite3", [router_row(status="recorded", reply=APP, choice=1)])
    ctx = make_ctx(tmp_path / "state"); answered(ctx)
    assert data_dir(ctx.cfg) == live  # what the configuration names
    with pytest.raises(RouterUnavailable) as unread:
        ctx.read_row("2b3b5c56de32")
    assert unread.value.cause == "missing"
    ctx.run = recording([TIMED_OUT], [])
    assert run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))["state"] == "uncertain"  # never `recorded`

def test_make_ctx_reads_a_development_contexts_own_router_store(tmp_path):
    ctx = make_ctx(tmp_path, "dev")
    director = tmp_path / "fleet" / "director"
    assert data_dir(ctx.cfg) == director
    director.mkdir(parents=True)
    make_router_db(director / "discord-qna.sqlite3", [router_row(status="pending")])
    assert ctx.read_row("2b3b5c56de32") == RouterRow(**router_row(status="pending"))

def test_a_context_freed_in_another_thread_has_its_store_closed_in_the_thread_that_opened_it(tmp_path):
    # A context is in a cycle with its Holds, so the collector frees it in whatever thread sets it off; SQLite lets only
    # the opening thread close the store, so the next make_ctx closes it (and the finalizer raises nothing).
    holder = [make_ctx(tmp_path / "a")]
    db = holder[0].db
    def free():
        holder.clear()
        gc.collect()
    worker = threading.Thread(target=free)
    worker.start()
    worker.join()
    assert db.execute("SELECT 1").fetchone()[0] == 1
    make_ctx(tmp_path / "b")
    with pytest.raises(sqlite3.ProgrammingError):
        db.execute("SELECT 1")


# The coordinator's rulings on Task 30 (applied in Task 30c): a row still pending is refused only when the launcher is
# known dead; a row the item's own answer claimed that then went elsewhere leaves the answer uncertain; a row gone on
# with no reply after a call that told nothing is `changed`; `claimed` and `not_pending` carry the winner's line; and
# OUTCOMES maps only the replies it settles.

from agent_inbox.executors.router import OUTCOMES
from tests.helpers import enrol

@pytest.mark.parametrize("dead,expected", [(True, ("refused", "refused")), (False, ("uncertain", "uncertain"))])
def test_a_row_still_pending_was_refused_only_when_its_launcher_is_known_dead(dead, expected):
    # The executor's own call is killed and reaped at its timeout, so R1 in it can claim the row no more; at a startup
    # (Task 38) a dead gateway's launcher may outlive it, and the answer is uncertain until the row changes.
    assert settle_from_row(RouterRow(**router_row(status="pending")), T0, None, launcher_dead=dead) == expected

@pytest.mark.parametrize("result", [TIMED_OUT, EXITED, r1("error", "routing_failed"), {"handled": True}])
def test_a_row_the_items_own_answer_claimed_that_went_elsewhere_leaves_the_answer_uncertain(tmp_path, result):
    ctx = make_ctx(tmp_path); answered(ctx)
    gone = router_row(status="resolved_elsewhere", reply=APP)
    ctx.run = recording([result], [])
    ctx.read_row = lambda qid: RouterRow(**gone)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    uncertain = {"state": "uncertain", "code": None, "text": "Uncertain: check the session", "at": ts(T0)}
    assert (got, get_item(ctx.db, ITEM)["answer"]["receipt"], answers_row(ctx)) == (uncertain,) * 3
    assert get_item(ctx.db, ITEM)["state"] == "sending"  # the item follows the row: the engine's rule 1 reads it
    run(engine_over(ctx, [gone], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["reason"]["code"], item["answer"]["receipt"]["state"], answers_row(ctx)["state"]) == (
        "resolved_elsewhere", "question_gone", "uncertain", "uncertain")

def test_rule_1_leaves_a_sending_answer_uncertain_when_the_row_it_claimed_went_elsewhere(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx)
    run(engine_over(ctx, [router_row(status="resolved_elsewhere", reply=APP)], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    uncertain = {"state": "uncertain", "code": None, "text": "Uncertain: check the session", "at": ts(T0 + 5)}
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)) == ("resolved_elsewhere", uncertain, uncertain)

@pytest.mark.parametrize("row", [router_row(status="resolved_elsewhere", reply=OTHER),  # another's: its own receipt
                                 router_row(status="resolved_elsewhere")])
def test_rule_1_leaves_the_receipt_of_an_answer_that_did_not_claim_the_row_that_went_elsewhere(tmp_path, row):
    ctx = make_ctx(tmp_path); answered(ctx)
    run(engine_over(ctx, [row], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)) == ("resolved_elsewhere", SENDING, SENDING)

def test_rule_1_settles_an_awaiting_answers_receipt_as_a_sending_ones_when_its_row_went_elsewhere(tmp_path):
    # Amended for the coordinator's ruling on Tasks 30c and 31 (in 35c): rule 1 settles an `awaiting_confirmation`
    # item's receipt as it does a `sending` one's, so that its answer never reads awaiting a display for good.
    waiting = {**SENDING, "state": "awaiting_confirmation", "text": "Sent; the display has not caught up"}
    ctx = make_ctx(tmp_path); answered(ctx, "awaiting_confirmation", waiting)
    run(engine_over(ctx, [router_row(status="resolved_elsewhere", reply=APP)], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    uncertain = {"state": "uncertain", "code": None, "text": "Uncertain: check the session", "at": ts(T0 + 5)}
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)) == ("resolved_elsewhere", uncertain, uncertain)

@pytest.mark.parametrize("result", [TIMED_OUT, EXITED, r1("error", "routing_failed"), {"handled": True}])
def test_a_row_gone_on_with_no_reply_after_a_call_that_told_nothing_is_refused_as_changed(tmp_path, result):
    ctx = make_ctx(tmp_path); answered(ctx)
    gone = router_row(status="resolved_elsewhere")
    ctx.run = recording([result], [])
    ctx.read_row = lambda qid: RouterRow(**gone)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    changed = {"state": "refused", "code": "changed",
               "text": "That question changed or was answered locally. No input sent.", "at": ts(T0)}
    assert (got, get_item(ctx.db, ITEM)["answer"]["receipt"], answers_row(ctx)) == (changed,) * 3
    assert get_item(ctx.db, ITEM)["state"] == "sending"  # the item follows the row
    run(engine_over(ctx, [gone], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx)) == ("resolved_elsewhere", changed, changed)

@pytest.mark.parametrize("reason", ["claimed", "not_pending"])
@pytest.mark.parametrize("winner,row,text", [
    ("1435990000000000000", router_row(status="recorded", reply="1435990000000000000", choice=2),
     "Already answered on Discord: 2."),
    (OTHER, router_row(status="recorded", reply=OTHER, choice=2), "Already answered on another device: 2."),
    ("policy:claude-command-approval:2b3b5c56de32",
     router_row(status="recorded", reply="policy:claude-command-approval:2b3b5c56de32", choice=1),
     "Approved by your standing policy."),
    ("ghost", router_row(status="recorded", reply="ghost", choice=3), "Already answered at the terminal (3)."),
    ("1435990000000000000", None, "Already answered on Discord."),  # the row unread: R1's winner, its key unknown
    (None, None, "Already answered at the terminal"),  # no winner known: C11.2's own line
])
def test_a_claimed_or_not_pending_receipt_is_the_winners_line(tmp_path, reason, winner, row, text):
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([r1("refused", reason, winner=winner)], [])
    def read(qid):
        if row is None:
            raise RouterUnavailable("locked")
        return RouterRow(**row)
    ctx.read_row = read
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    taken = {"state": "refused", "code": reason, "text": text, "at": ts(T0)}
    assert (got, get_item(ctx.db, ITEM)["answer"]["receipt"], answers_row(ctx)) == (taken,) * 3
    assert get_item(ctx.db, ITEM)["state"] == "sending"  # the item follows the row

def test_a_claimed_receipt_names_an_enrolled_winners_device(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx)
    other = enrol(ctx, 4)
    reply = f"app:{other}:screen:1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"
    ctx.run = recording([r1("refused", "claimed", winner=reply)], [])
    ctx.read_row = lambda qid: RouterRow(**router_row(status="submitting", reply=reply, choice=2))
    assert run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))["text"] == "Already answered on iPhone: 2."

def test_outcomes_maps_only_the_replies_it_settles():
    # amended for Task 8 of the dialog plan: C8.8's rows of R6 and R8; for the recomposed director's line: AR1's
    # `box_open`; and for its corrected line: `box_card` and `pane_in_mode` (tests/test_director_line.py)
    assert set(OUTCOMES) == {("recorded", None), ("awaiting_confirmation", None), ("unconfirmed", None),
                             ("refused", "changed"), ("refused", "session_changed"), ("refused", "label_mismatch"),
                             ("refused", "box_open"), ("refused", "box_card"), ("refused", "pane_in_mode"),
                             ("refused", "no_text_path"), ("refused", "draft_mismatch"),
                             ("unconfirmed", "draft_mismatch"), ("refused", "always_allow")}


# The coordinator's ruling on Task 40c, refined by the whole-branch review: each call of R1 writes its `calling` record
# in a transaction of its own before it begins, under the session's lock, and one that cannot be written stops the
# call; the startup asks of the newest call alone whether its outcome followed it, so that a stop in the lock wait or
# in the publishing wait settles the answer Not sent exactly, and a stop during the second call takes its `cut_off`.

from agent_inbox.executors.router import settle_cut_off

async def until(done, timeout=5.0):
    async with asyncio.timeout(timeout):
        while not done():
            await asyncio.sleep(0.01)

async def stopped(task):
    """`task` cancelled, as the wind-down cancels an applier at a stop, and waited for."""
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

def calls_of(ctx):
    return [(body["status"], body["reason"]) for body in router_calls(ctx)]

def test_a_stop_in_the_sessions_lock_wait_leaves_no_record_and_the_start_settles_the_answer_not_sent(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([r1("recorded")], calls)
    item = get_item(ctx.db, ITEM)
    async def go():
        async with ctx.locks.lock(item["asker"]["session_id"]):  # another answer's call holds the session
            task = asyncio.create_task(send_router_answer(ctx, item, ANSWER))
            await asyncio.sleep(0.01)
            await stopped(task)
    run(go())
    assert (calls, router_calls(ctx)) == ([], [])  # no call began: nothing was typed, and nothing is recorded
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    assert run(settle_cut_off(ctx, get_item(ctx.db, ITEM), T0 + 5)) is True
    settled = get_item(ctx.db, ITEM)
    kept(ctx, "not_sent")                                            # never uncertain: nothing was in flight
    assert settled["state"] == "delivering"
    assert router_calls(ctx) == []

def test_a_stop_in_the_publishing_wait_leaves_one_outcome_record_and_the_start_settles_the_answer_not_sent(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([r1("refused", "publishing")], calls)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="publishing"))  # the scanner still posting the card
    async def go():
        task = asyncio.create_task(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
        await until(lambda: len(router_calls(ctx)) == 2)  # the first call heard; the 60 s wait begun
        await stopped(task)
    run(go())
    assert (len(calls), calls_of(ctx)) == (1, [("calling", None), ("refused", "publishing")])
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))  # posted since: no second call was made
    assert run(settle_cut_off(ctx, get_item(ctx.db, ITEM), T0 + 5)) is True
    settled = get_item(ctx.db, ITEM)
    kept(ctx, "not_sent")
    assert settled["state"] == "delivering"
    assert calls_of(ctx) == [("calling", None), ("refused", "publishing")]  # one call, one outcome: no false cut_off

def test_a_stop_during_the_second_call_writes_its_cut_off_and_the_start_settles_the_card_from_the_row(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    async def runner(argv, *, stdin=None, timeout, env=None):
        calls.append(argv)
        if len(calls) == 1:
            return RunResult(0, r1("refused", "publishing"), 1, "0" * 64, False)
        await asyncio.Event().wait()  # the second call: R1 at work when the stop comes
    ctx.run = runner
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    async def go():
        task = asyncio.create_task(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
        await until(lambda: len(calls) == 2)
        await stopped(task)
    run(go())
    assert calls_of(ctx) == [("calling", None), ("refused", "publishing"), ("calling", None)]
    assert run(settle_cut_off(ctx, get_item(ctx.db, ITEM), T0 + 5)) is True
    settled = get_item(ctx.db, ITEM)
    uncertain = {"state": "uncertain", "code": None, "text": "Uncertain: check the session", "at": ts(T0 + 5)}
    assert (settled["state"], settled["answer"]["receipt"], answers_row(ctx)) == ("uncertain", uncertain, uncertain)
    assert calls_of(ctx) == [("calling", None), ("refused", "publishing"), ("calling", None), ("error", "cut_off")]

@pytest.mark.parametrize("first,typed", [(r1("recorded"), 0), (r1("refused", "publishing"), 1)])
def test_a_call_whose_calling_record_cannot_be_written_is_not_made_and_its_answer_is_not_sent(tmp_path, monkeypatch,
                                                                                             caplog, first, typed):
    # The second case: the first call refused `publishing`, the row then `pending`, and the second's record fails.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([first, r1("recorded")], calls)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="pending"))
    real, begun = router_module.append_audit, []
    def broken(db, body, now):
        if body.get("status") == "calling" and (typed == 0 or begun):
            raise sqlite3.OperationalError("database is locked")
        begun.append(body["status"])
        return real(db, body, now)
    monkeypatch.setattr(router_module, "append_audit", broken)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert (got["state"], got["code"], len(calls)) == ("retrying", "not_sent", typed)
    kept(ctx, "not_sent", got)                                       # nothing typed: kept, and tried again
    assert calls_of(ctx) == ([] if typed == 0 else [("calling", None), ("refused", "publishing")])
    assert [(e["target"], e["error"]) for e in events(caplog) if e["event"] == "router.calling_unrecorded"] == [
        (ITEM, "operationalerror")]


# M20 of the whole-branch review (the coordinator's ruling): a receipt goes only forward in C8.2's order, so that
# R1's late `awaiting_confirmation` never turns back a receipt that rule 1 settled from the row while R1 was at work.

@pytest.mark.parametrize("status,state,receipt,text", [("recorded", "answered", "recorded", "✓ Recorded"),
                                                       ("unconfirmed", "uncertain", "unconfirmed",
                                                        "⚠ Unconfirmed: check the terminal")])
def test_rule_1_settling_the_answer_during_the_call_is_never_turned_back_by_its_awaiting_reply(tmp_path, status, state,
                                                                                              receipt, text):
    ctx = make_ctx(tmp_path); answered(ctx)
    async def runner(argv, *, stdin=None, timeout, env=None):
        # R1's main() still in sync_statuses(): the row reads settled, and the engine's tick settles the card from it
        await engine_over(ctx, [router_row(status=status, reply=APP, choice=1)], T0 + 3).tick()
        return RunResult(0, r1("awaiting_confirmation"), 1, "0" * 64, False)
    ctx.run = runner
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    settled = {"state": receipt, "code": None, "text": text, "at": ts(T0 + 3)}
    assert (item["state"], item["answer"]["receipt"], answers_row(ctx), got) == (state, settled, settled, settled)


# M44 of the whole-branch review (the coordinator's ruling): this process's calls of R1 in flight are kept with their
# start on the monotonic clock, and rule 1 counts the 90 s of a row still `submitting` under the answer's reply from
# the call's own start, never from the card's entry into `sending`, which a wait for the session's lock precedes.

def test_rule_1_counts_a_call_in_flights_90_s_from_its_own_start_never_from_the_cards_entry_into_sending(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx)  # `sending` since T0
    claimed = [router_row(status="submitting", reply=APP)]
    async def go():
        release = asyncio.Event()
        async def runner(argv, *, stdin=None, timeout, env=None):
            await release.wait()  # R1 at work on the row it claimed
            return RunResult(0, r1("recorded"), 1, "0" * 64, False)
        ctx.run = runner
        ctx.clock.advance(60)  # the call begins a minute after the card went `sending`, the session's lock waited for
        call = asyncio.create_task(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
        await asyncio.sleep(0.01)
        ctx.clock.advance(40)
        await engine_over(ctx, claimed, ctx.clock.now()).tick()
        assert get_item(ctx.db, ITEM)["state"] == "sending"  # 100 s since `sending`, but 40 s into the call
        ctx.clock.advance(50)
        await engine_over(ctx, claimed, ctx.clock.now()).tick()
        assert get_item(ctx.db, ITEM)["state"] == "uncertain"  # R1's 90 s, counted from the call's start
        release.set()
        await call
    run(go())
    assert router_module._CALLS == {}  # none in flight once the call has returned


# CC-232's third round: the executor keeps on the item the receipt of a close of rule 1's that settled the answer unsent
# (`_write`), so that the close is said; and only of a close. An item that rule 1 put back in its run, uncertain once
# R1's 90 s had passed, is no close, and R1's later record reaches its receipt as before.

def test_an_answer_that_rule_1_left_uncertain_in_its_run_takes_r1s_later_record(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx)
    claimed = [router_row(status="submitting", reply=APP)]
    async def go():
        release = asyncio.Event()
        async def runner(argv, *, stdin=None, timeout, env=None):
            await release.wait()  # R1 at work on the row it claimed
            return RunResult(0, r1("recorded"), 1, "0" * 64, False)
        ctx.run = runner
        call = asyncio.create_task(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
        await asyncio.sleep(0.01)
        ctx.clock.advance(90)
        await engine_over(ctx, claimed, ctx.clock.now()).tick()
        held = get_item(ctx.db, ITEM)
        assert (held["state"], held["answer"]["receipt"]["state"]) == ("uncertain", "uncertain")
        assert held["answer"]["receipt"]["at"] == held["reason"]["at"]  # stamped in the write that put it back
        release.set()
        await call
    run(go())
    item = get_item(ctx.db, ITEM)
    assert (item["stream"] is not None, item["answer"]["receipt"]["state"], answers_row(ctx)["state"]) == (
        True, "recorded", "recorded")


# F1's runtime diagnostics (the residual round's ruling on the final fix wave's re-review of slice D): a copy approved
# before R1 landed answers the app's payload `{"handled": false}`, which R1 itself never does, having found no row by
# the Discord reference that the payload lacks, so that nothing was pressed. The executor logs it as
# `router.copy_lacks_r1` and refuses the answer `not_sent` with C11.1's `needs_pane` line, the question back in its run,
# rather than reading a row that will never settle it.

def test_an_answer_that_a_copy_without_r1_did_not_handle_is_refused_not_sent_with_the_needs_pane_line(tmp_path,
                                                                                                    caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    answered(ctx)
    calls = []
    ctx.run = recording([{"handled": False}], calls)
    def unread(qid):
        raise AssertionError("no row is read for a call that a copy without R1 answered")
    ctx.read_row = unread
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    kept(ctx, "copy_lacks_r1", got)                                  # no waiting mends it: its notice is raised
    assert (item["state"], len(calls)) == ("undelivered", 1)         # called once
    assert [(e["target"], e["question"]) for e in events(caplog) if e["event"] == "router.copy_lacks_r1"] == [
        (ITEM, "2b3b5c56de32")]


# Task 8 of the dialog plan: R6's and R8's ops through the router executor (C8.8). A Reply (`text`), a held Chat on a
# menu (`chat`) and a No, then chat on a permission dialog (`no-then-chat`) are carried as an answer is, each payload
# made from the router row read at apply time, and only to a copy whose APP_OPS holds the op (C8.9; Task 8's ruling:
# No, then chat is a capability of its own, apart from R8's one-time answers).

from unittest.mock import ANY
from agent_inbox.copycaps import Capabilities
from agent_inbox.executors import router
from agent_inbox.executors.router import answered_reason, op_payload, send_router_op
from agent_inbox.readers.routerstore import winner_of
from tests.helpers import set_capabilities

MID = "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f"  # the Reply's or the held Chat's message_id
MENU_SNAPSHOT = router_row()["snapshot"]  # options 3 "Type something." and 4 "Chat about this"
MARKED_ROW = RouterRow(**router_row(snapshot={**MENU_SNAPSHOT, "escapes": {"text": "3", "chat": "4"}}))
PERMISSION_SNAPSHOT = {"body": "Bash command\n\n  pytest -q gateway/tests\n\nDo you want to proceed?",
                       "question": "Do you want to proceed?", "selected": 1, "command_permission": True,
                       "options": {"1": "Yes", "3": "No, and tell Claude what to do differently (esc)"},
                       "one_time": {"yes": "1", "no": "3"}, "fingerprint": "f" * 64}
PERMISSION_ROW = RouterRow(**router_row(snapshot=PERMISSION_SNAPSHOT))
ALL = Capabilities(True, True, True, True, True)  # R1, R2, R6, R8's one-time answers and its No, then chat
TEXT = "Rename the columns only."
_PATHS = {"text": "text", "chat": "chat", "no-then-chat": "chat"}
_CHOICES = {"text": "3", "chat": "4", "no-then-chat": "3"}

def test_op_payloads_are_c8_8s():
    assert op_payload(MARKED_ROW, "text", device_id=DEVICE, message_id=MID, body=TEXT, signature=SIG) == {
        "principal": "app", "op": "text", "question_id": "2b3b5c56de32", "text": "3",
        "expected_label": "Type something.", "body": TEXT, "message": f"app:{DEVICE}:text:{MID}", "signature": SIG}
    chat = op_payload(MARKED_ROW, "chat", device_id=DEVICE, message_id=MID, body=None, signature=SIG)
    assert (chat["text"], chat["expected_label"], chat["body"], chat["message"]) == (
        "4", "Chat about this", None, f"app:{DEVICE}:chat:{MID}")
    no = op_payload(PERMISSION_ROW, "no-then-chat", device_id=DEVICE, message_id=MID, body="Run only the fast tests.",
                    signature=SIG)
    assert (no["op"], no["text"], no["expected_label"], no["body"], no["message"]) == (
        "no-then-chat", "3", "No, and tell Claude what to do differently (esc)", "Run only the fast tests.",
        f"app:{DEVICE}:chat:{MID}")

@pytest.mark.parametrize("row,op", [
    (RouterRow(**router_row()), "text"),  # a menu whose snapshot marks no escape row
    (RouterRow(**router_row(snapshot={**MENU_SNAPSHOT, "escapes": {"text": "3"}})), "chat"),
    (RouterRow(**router_row(snapshot={**MENU_SNAPSHOT, "escapes": {"text": "9", "chat": "4"}})), "text"),  # no row 9
    (RouterRow(**router_row(snapshot={k: v for k, v in PERMISSION_SNAPSHOT.items() if k != "one_time"})),
     "no-then-chat"),
])
def test_op_payload_refuses_a_mark_the_snapshot_lacks(row, op):
    with pytest.raises(ValueError, match="no_mark"):
        op_payload(row, op, device_id=DEVICE, message_id=MID, body=None, signature=SIG)

def write(op, body=TEXT):
    """The write an applier hands the executor: its op, the Reply's or held Chat's ids, the row's number, its body."""
    return {"op": op, "answer_id": MID, "device_id": DEVICE, "path": _PATHS[op], "choice": _CHOICES[op],
            "body": None if op == "chat" else body, "signature": SIG, "hold_id": "hold-1"}

def held(ctx, op, *, state="sending"):
    """d1, `sending` with the write of `op` as its answer, as the Reply's and the held Chat's appliers leave it."""
    item = json.loads((FIX / "item_d1.json").read_text())
    w = write(op)
    item.update(seq=0, rev=0, display_digest="", tag="", state=state, stream=None, answer={
        "answer_id": MID, "by": "app", "device_id": DEVICE, "via": None, "path": w["path"], "choice": w["choice"],
        "condition": None, "text": w["body"], "given_at": ts(T0), "hold_id": "hold-1", "due_at": None,
        "receipt": {"state": "sending", "code": None, "text": "Sending", "at": ts(T0)}, "decision": None})
    return put_item(ctx.db, item, T0, ctx.tag_key)

def op_ctx(tmp_path, op, replies, calls, caps=ALL, row=None):
    """A context whose copy carries `caps`, its router row the marked menu's or, for `no-then-chat`, the dialog's,
    and whose launcher answers with `replies`; and the item holding `op`'s write."""
    ctx = make_ctx(tmp_path)
    set_capabilities(ctx, caps)
    row = row or (PERMISSION_ROW if op == "no-then-chat" else MARKED_ROW)
    ctx.read_row = lambda qid: row
    ctx.run = recording(replies, calls)
    return ctx, held(ctx, op)

def test_op_payload_refuses_an_always_allow_label_before_any_call(tmp_path, monkeypatch):  # Review Focus 2
    snapshot = {**PERMISSION_SNAPSHOT, "one_time": {"yes": "1", "no": "2"},
                "options": {"1": "Yes", "2": "Yes, and don't ask again"}}
    with pytest.raises(ValueError, match="always_allow"):
        op_payload(RouterRow(**router_row(snapshot=snapshot)), "no-then-chat", device_id=DEVICE, message_id=MID,
                   body="x", signature=SIG)
    # the router row read at apply time holds `snapshot`; the copy carries the op, so only the label check can refuse
    calls, events_seen = [], []
    ctx, item = op_ctx(tmp_path, "no-then-chat", [], calls, row=RouterRow(**router_row(snapshot=snapshot)))
    monkeypatch.setattr(router, "log_event", lambda name, **kw: events_seen.append((name, kw.get("reason"))))
    result = run(send_router_op(ctx, item, write("no-then-chat")))
    assert calls == [] and (result.receipt["state"], result.receipt["code"]) == ("refused", "not_sent")
    assert ("router.bug", "always_allow") in events_seen and router_calls(ctx) == []
    assert get_item(ctx.db, ITEM)["state"] == "refused"

@pytest.mark.parametrize("label", [
    "Yes, and don't ask again this session", "Yes, and don't ask again: pytest",
    "Yes, and don't\nask again for pytest commands", "Yes, and don't ask\u200b again",  # as the sanitizer leaves it
    "Yes,\u000band don't ask again",  # as the router reads it: a control character its normalization takes as space
])
def test_op_payload_refuses_every_form_of_the_always_allow_label(label):
    # the router's own rule: the label, normalized as it stands or once sanitized, begins `Yes, and don't ask again`
    # (C8.8)
    snapshot = {**PERMISSION_SNAPSHOT, "one_time": {"yes": "1", "no": "2"}, "options": {"1": "Yes", "2": label}}
    with pytest.raises(ValueError, match="always_allow"):
        op_payload(RouterRow(**router_row(snapshot=snapshot)), "no-then-chat", device_id=DEVICE, message_id=MID,
                   body="x", signature=SIG)

@pytest.mark.parametrize("op,caps", [
    ("text", Capabilities(True, True, False, True, True)),  # no R6
    ("chat", Capabilities(True, True, False, True, True)),
    ("no-then-chat", Capabilities(True, True, True, True, False)),  # R8's one-time answers, not its No, then chat
    ("no-then-chat", Capabilities(True, True, True, False, False)),
])
def test_an_op_the_copy_lacks_calls_nothing(tmp_path, op, caps):
    calls = []
    ctx, item = op_ctx(tmp_path, op, [], calls, caps=caps)
    result = run(send_router_op(ctx, item, write(op)))
    assert calls == [] and (result.status, result.body_typed) == (None, None) and router_calls(ctx) == []
    if op == "text":  # John's own words for the question: kept, as an answer is (C8.21)
        stored = get_item(ctx.db, ITEM)
        assert (stored["state"], stored["stream"], None) == kept_as(result.receipt, "not_sent")
        assert stored["answer"]["receipt"] == result.receipt
    else:
        assert result.receipt == {"state": "refused", "code": "not_sent", "text": "Not sent", "at": ts(T0)}
        assert get_item(ctx.db, ITEM)["state"] == "refused"

def test_a_row_that_cannot_be_read_at_apply_time_calls_nothing(tmp_path):
    calls = []
    ctx, item = op_ctx(tmp_path, "text", [], calls)
    def unread(qid):
        raise RouterUnavailable("locked")
    ctx.read_row = unread
    result = run(send_router_op(ctx, item, write("text")))
    assert (calls, result.receipt["code"], get_item(ctx.db, ITEM)["state"]) == ([], "not_sent", "delivering")

def test_the_payload_is_made_from_the_row_read_now_never_from_the_item(tmp_path):
    calls = []
    moved = RouterRow(**router_row(snapshot={**MENU_SNAPSHOT, "options": {**MENU_SNAPSHOT["options"],
                                                                           "5": "Type something."},
                                             "escapes": {"text": "5", "chat": "4"}}))
    ctx, item = op_ctx(tmp_path, "text", [r1("recorded", op="text")], calls, row=moved)
    run(send_router_op(ctx, item, write("text")))
    (call,) = calls
    assert (call["argv"][-1], call["timeout"]) == ("router", 90.0)
    assert json.loads(call["stdin"]) == op_payload(moved, "text", device_id=DEVICE, message_id=MID, body=TEXT,
                                                   signature=SIG)

@pytest.mark.parametrize("stdout,receipt,state,reason", [
    ({"status": "recorded", "reason": None, "op": "text"}, ("recorded", None), "answered",
     ("answered_text", "Answered (text)")),
    ({"status": "recorded", "reason": None, "op": "chat"}, ("recorded", None), "answered",
     ("answered_chat", "Continued in the chat")),
    ({"status": "recorded", "reason": None, "op": "no-then-chat", "body_typed": True}, ("recorded", None), "answered",
     ("answered_chat", "Answered 3, then chat")),
    ({"status": "refused", "reason": "no_text_path", "op": "text"}, ("refused", "changed"), "refused",
     ("refused", ANY)),
    # a draft that did not verify is never typed again unseen: its tries end at once (C8.21)
    ({"status": "refused", "reason": "draft_mismatch", "op": "text"}, ("undelivered", "draft_mismatch"), "undelivered",
     ("not_delivered", ANY)),
    ({"status": "unconfirmed", "reason": "draft_mismatch", "op": "text"}, ("unconfirmed", None), "uncertain",
     ("uncertain", ANY)),
    ({"status": "refused", "reason": "always_allow", "op": "no-then-chat"}, ("refused", "not_sent"), "refused",
     ("refused", ANY)),
])
def test_r6_and_r8_outcomes(tmp_path, caplog, stdout, receipt, state, reason):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    calls = []
    ctx, item = op_ctx(tmp_path, stdout["op"], [r1(stdout["status"], **{k: v for k, v in stdout.items()
                                                                         if k != "status"})], calls)
    result = run(send_router_op(ctx, item, write(stdout["op"])))
    stored = get_item(ctx.db, item["id"])
    assert (result.receipt["state"], result.receipt["code"]) == receipt and stored["state"] == state
    assert (None if stored["reason"] is None else (stored["reason"]["code"], stored["reason"]["text"])) == reason
    assert stored["answer"]["receipt"] == result.receipt and result.status == stdout["status"]
    assert len(calls) == 1  # never retried
    assert stored["marks"]["rereading"] is (stdout["reason"] == "no_text_path")
    bugs = [e["reason"] for e in events(caplog) if e["event"] == "router.bug"]
    assert bugs == ([stdout["reason"]] if stdout["reason"] in ("no_text_path", "always_allow") else [])
    if stdout["reason"] == "draft_mismatch":  # uncertain in its run; a refused draft is out of it, its tries ended
        assert stored["stream"] == ("blocking" if stdout["status"] == "unconfirmed" else None)
    # none of the new reasons counts toward pausing the session's answers (§13.9)
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False

@pytest.mark.parametrize("op,reason", [("text", "Answered (text)"), ("chat", "Continued in the chat"),
                                       ("no-then-chat", "Answered 3, then chat")])
def test_a_recorded_op_takes_its_key_from_the_payload_never_from_the_writes_choice(tmp_path, op, reason):
    # the write's own choice is the row's number as it was read at acceptance: none, or stale, the reason's key and
    # the item's answer take the number of the row that the payload chose (C8.8)
    ctx, item = op_ctx(tmp_path, op, [r1("recorded", op=op)], [])
    for stale in (None, "9"):
        with_choice = put_item(ctx.db, {**item, "state": "sending", "reason": None,
                                        "answer": {**item["answer"], "choice": stale}}, T0, ctx.tag_key)
        ctx.run = recording([r1("recorded", op=op)], [])
        run(send_router_op(ctx, with_choice, {**write(op), "choice": stale}))
        stored = get_item(ctx.db, item["id"])
        assert (stored["state"], stored["reason"]["text"]) == ("answered", reason)
        assert stored["answer"]["choice"] == (stale or _CHOICES[op])  # an answer stored with none takes the row's


def test_a_no_then_chat_with_no_key_known_reads_continued_in_the_chat():
    # a keyless line, never an exception: the reason of a held Chat that carries text while no row's number is known
    item = {"answer": {"path": "chat", "text": "Run the fast tests."}}
    assert router.answered_reason(item, None) == ("answered_chat", 0, {})
    assert router.answered_reason(item, "3") == ("answered_chat", 1, {"key": "3"})


def test_the_draft_mismatch_receipt_is_c11_2s_line(tmp_path):
    ctx, item = op_ctx(tmp_path, "text", [r1("refused", "draft_mismatch", op="text")], [])
    result = run(send_router_op(ctx, item, write("text")))
    assert result.receipt == {"state": "undelivered", "code": "draft_mismatch",
                              "text": "Not delivered: the typed text did not match; nothing was entered", "at": ts(T0)}

def test_three_new_refusals_never_pause_the_session(tmp_path):
    ctx, item = op_ctx(tmp_path, "text", [r1("refused", "no_text_path", op="text"),
                                          r1("refused", "draft_mismatch", op="text"),
                                          r1("unconfirmed", "draft_mismatch", op="text")], [])
    for _ in range(3):
        run(send_router_op(ctx, item, write("text")))
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False

@pytest.mark.parametrize("op,given,typed", [
    ("no-then-chat", {"body_typed": True}, True),
    ("no-then-chat", {"body_typed": False}, False),
    ("no-then-chat", {}, None),  # a missing key
    ("no-then-chat", {"body_typed": 1}, None),  # read only as a bool
    ("no-then-chat", {"body_typed": "true"}, None),
    ("text", {"body_typed": True}, None),  # read only for no-then-chat
    ("chat", {"body_typed": False}, None),
])
def test_body_typed_is_returned_for_no_then_chat(tmp_path, op, given, typed):
    ctx, item = op_ctx(tmp_path, op, [r1("recorded", op=op, **given)], [])
    result = run(send_router_op(ctx, item, write(op)))
    assert (result.status, result.receipt["state"], result.body_typed) == ("recorded", "recorded", typed)

def test_a_send_router_answers_stdout_reads_neither_op_nor_body_typed(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([r1("recorded", op="answer", body_typed=True)], [])
    assert run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))["state"] == "recorded"

@pytest.mark.parametrize("op,echoed", [("text", "answer"), ("text", None), ("chat", "text"),
                                       ("no-then-chat", "chat"), ("no-then-chat", None)])
def test_a_reply_whose_op_is_not_the_one_sent_is_settled_from_the_row(tmp_path, caplog, op, echoed):
    # C8.8: a copy that ignores `op` told nothing of the op sent; the row settles it, and it is never sent again
    caplog.set_level(logging.INFO, logger="agent_inbox")
    calls = []
    extra = {} if echoed is None else {"op": echoed}
    mine = f"app:{DEVICE}:{_PATHS[op]}:{MID}"
    base = PERMISSION_SNAPSHOT if op == "no-then-chat" else {**MENU_SNAPSHOT, "escapes": {"text": "3", "chat": "4"}}
    row = RouterRow(**router_row(snapshot=base, status="recorded", reply=mine, choice=int(_CHOICES[op])))
    ctx, item = op_ctx(tmp_path, op, [r1("recorded", **extra)], calls, row=row)
    result = run(send_router_op(ctx, item, write(op)))
    assert (result.status, result.receipt["state"], len(calls)) == (None, "recorded", 1)
    assert get_item(ctx.db, ITEM)["state"] == "answered"
    assert [(e["target"], e["reason"]) for e in events(caplog) if e["event"] == "router.bug"] == [(ITEM, "op_mismatch")]
    assert [(c["status"], c["reason"]) for c in router_calls(ctx)] == [("calling", None), ("error", "op_mismatch")]

def test_an_answer_whose_reply_names_another_op_is_settled_from_the_row(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([r1("recorded", op="text")], [])
    ctx.read_row = lambda qid: RouterRow(**router_row(status="recorded", reply=APP, choice=1))
    assert run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))["state"] == "recorded"
    assert [e["reason"] for e in events(caplog) if e["event"] == "router.bug"] == ["op_mismatch"]

@pytest.mark.parametrize("result,typed", [
    # the director's F7: a row-settled no-then-chat was typed exactly when its result says "with typed text"
    ("Q:2b3b5c56de32: chose 3 with typed text. The dialog closed.", True),
    ("Q:2b3b5c56de32: chose 3 with typed text sent. Waiting for the session display to refresh; I'll check "
     "automatically. You do not need to resend it.", True),
    ("Q:2b3b5c56de32: chose 3. The dialog closed.", None),  # whether it was typed cannot be told: held_uncertain
    (None, None),
])
def test_a_no_then_chat_settled_from_the_row_carries_the_rows_body_typed(tmp_path, result, typed):
    status = "recorded" if result is None or "closed" in result else "awaiting_confirmation"
    row = RouterRow(**router_row(snapshot=PERMISSION_SNAPSHOT, status=status, reply=f"app:{DEVICE}:chat:{MID}",
                                 result=result, choice=3))
    ctx, item = op_ctx(tmp_path, "no-then-chat", [TIMED_OUT], [], row=row)
    got = run(send_router_op(ctx, item, write("no-then-chat")))
    assert (got.status, got.receipt["state"], got.body_typed) == (None, status, typed)

def test_a_router_chat_settled_from_the_row_has_no_body_typed(tmp_path):
    row = RouterRow(**router_row(snapshot=MARKED_ROW.snapshot, status="recorded", reply=f"app:{DEVICE}:chat:{MID}",
                                 result="Q:2b3b5c56de32: chose 4 with typed text. The dialog closed.", choice=4))
    ctx, item = op_ctx(tmp_path, "chat", [TIMED_OUT], [], row=row)
    got = run(send_router_op(ctx, item, write("chat")))
    assert (got.status, got.receipt["state"], got.body_typed) == (None, "recorded", None)
    assert get_item(ctx.db, ITEM)["reason"]["text"] == "Continued in the chat"

def test_before_runs_under_the_sessions_lock_and_before_the_call(tmp_path):
    order = []
    ctx, item = op_ctx(tmp_path, "chat", [], [])
    lock = ctx.locks.lock(item["asker"]["session_id"])
    async def before():
        order.append(("before", lock.locked()))
    async def launcher(argv, *, stdin=None, timeout, env=None):
        order.append(("launcher", lock.locked()))
        return RunResult(0, r1("recorded", op="chat"), 1, "0" * 64, False)
    ctx.run = launcher
    run(send_router_op(ctx, item, write("chat"), before=before))
    assert order == [("before", True), ("launcher", True)]

def test_before_never_runs_for_an_op_that_calls_nothing(tmp_path):
    order = []
    ctx, item = op_ctx(tmp_path, "chat", [], [], caps=Capabilities(True, True, False, False, False))
    async def before():
        order.append("before")
    assert run(send_router_op(ctx, item, write("chat"), before=before)).receipt["code"] == "not_sent"
    assert order == []

def test_the_sending_receipt_of_an_op_is_c11_4s_sending(tmp_path):
    ctx, item = op_ctx(tmp_path, "text", [r1("submitting", "in_flight", replayed=True, op="text")], [])
    assert run(send_router_op(ctx, item, write("text"))).receipt == {"state": "sending", "code": None,
                                                                     "text": "Sending", "at": ts(T0)}

def test_send_router_answer_is_send_router_op_with_op_answer(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([r1("recorded")], calls)
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert "op" not in json.loads(calls[0]["stdin"])  # C8.8: a missing op is R1's answer, as before

@pytest.mark.parametrize("path,text,key,expected", [
    ("text", TEXT, "3", ("answered_text", 0, {})),
    ("chat", None, "4", ("answered_chat", 0, {})),
    ("chat", "Run only the fast tests.", "3", ("answered_chat", 1, {"key": "3"})),
    ("screen", None, "1", ("answered", 0, {"key": "1"})),
])
def test_answered_reason_follows_the_answers_path(path, text, key, expected):
    item = {"answer": {"path": path, "text": text}}
    assert answered_reason(item, key) == expected

def test_a_cut_off_reply_settles_from_the_row_with_its_paths_reason(tmp_path):
    ctx = make_ctx(tmp_path)
    set_capabilities(ctx, ALL)
    item = held(ctx, "text")
    ctx.read_row = lambda qid: RouterRow(**router_row(snapshot=MARKED_ROW.snapshot, status="recorded",
                                                      reply=f"app:{DEVICE}:text:{MID}", choice=3))
    assert run(settle_cut_off(ctx, item, T0 + 5)) is True
    settled = get_item(ctx.db, ITEM)
    assert (settled["state"], settled["reason"]["code"], settled["reason"]["text"]) == (
        "answered", "answered_text", "Answered (text)")

def test_a_rows_chat_reply_names_the_apps_held_chat():
    assert winner_of(f"app:{DEVICE}:chat:{MID}") == {"by": "app", "device_id": DEVICE, "path": "chat",
                                                     "answer_id": MID}


# The director's `expired` (C8.1, C8.2, C8.8): a command dialog whose own timer could have denied it before the next
# key gets no Enter, and its row is final under the reply that claimed it. Nothing was entered: the write is Not
# sent, the item goes out with its question, nobody is credited, and nothing counts toward the session's pause.

EXPIRED_LINE = "Q:2b3b5c56de32: the dialog's timer was about to deny it; no Enter sent."
NOT_SENT = {"state": "refused", "code": "not_sent", "text": "Not sent", "at": ts(T0)}

def expired(op="answer", **extra):
    """R1's, R6's or R8's stdout for a write that met the dialog's timer, as the director's copy prints it."""
    return r1("expired", row_status="expired", response=EXPIRED_LINE, op=op,
              body_typed=False if op == "no-then-chat" else None, **extra)

def gone(item):
    return item["state"], item["stream"], item["reason"]["code"], item["reason"]["text"]

def in_its_run(ctx, state, receipt):
    """d1 in `state`, in its run of the stream, holding ANSWER with `receipt` (`answered`)."""
    item = answered(ctx, state, receipt)
    with txn(ctx.db):
        return put_item(ctx.db, {**item, "stream": "blocking"}, T0, ctx.tag_key)

def test_an_expired_answer_is_not_sent_and_its_item_goes_with_its_question(tmp_path):
    ctx = make_ctx(tmp_path); answered(ctx); calls = []
    ctx.run = recording([expired()], calls)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    assert got == item["answer"]["receipt"] == answers_row(ctx) == NOT_SENT
    assert gone(item) == ("resolved_elsewhere", None, "question_gone", "Question gone")
    assert calls_of(ctx) == [("calling", None), ("expired", None)] and len(calls) == 1  # heard as it is, never again
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False

def test_three_expired_answers_never_pause_the_session(tmp_path):
    ctx = make_ctx(tmp_path); item = d1(ctx)
    ctx.run = recording([expired()] * 3, [])
    for _ in range(3):
        run(send_router_answer(ctx, item, ANSWER))
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False

@pytest.mark.parametrize("op", ["text", "chat", "no-then-chat"])
def test_an_expired_reply_or_held_chat_is_not_sent(tmp_path, op):
    calls = []
    ctx, item = op_ctx(tmp_path, op, [expired(op)], calls)
    result = run(send_router_op(ctx, item, write(op)))
    stored = get_item(ctx.db, ITEM)
    assert (result.receipt["state"], result.receipt["code"], result.receipt["text"]) == ("refused", "not_sent",
                                                                                         "Not sent")
    assert (result.status, result.body_typed) == ("expired", None) and len(calls) == 1
    assert gone(stored) == ("resolved_elsewhere", None, "question_gone", "Question gone")
    assert stored["answer"]["text"] == write(op)["body"]  # John's text stays with the answer, for his sheet

@pytest.mark.parametrize("result", [TIMED_OUT, EXITED, {"handled": True, "status": "lapsed"}])
def test_a_call_that_told_nothing_is_settled_by_its_own_expired_row(tmp_path, result):
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([result], [])
    ctx.read_row = lambda qid: RouterRow(**router_row(status="expired", reply=APP, result=EXPIRED_LINE))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert got == answers_row(ctx) == NOT_SENT
    assert gone(get_item(ctx.db, ITEM)) == ("resolved_elsewhere", None, "question_gone", "Question gone")

@pytest.mark.parametrize("reply", [OTHER, "1435990000000000000", "policy:claude-command-approval:1", None])
def test_a_row_that_expired_under_another_answer_credits_nobody(tmp_path, reply):
    # after a call that told nothing: no "Already answered on Discord", since no Enter went for anyone
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([TIMED_OUT], [])
    ctx.read_row = lambda qid: RouterRow(**router_row(status="expired", reply=reply))
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert got == answers_row(ctx) == NOT_SENT
    assert get_item(ctx.db, ITEM)["state"] == "sending"  # the item follows the row: the engine's rule 1 reads it

@pytest.mark.parametrize("reply,own", [(APP, True), (OTHER, False)])
def test_a_refusal_for_a_row_that_expired_is_not_sent_and_counts_for_nothing(tmp_path, reply, own):
    # R1 answers a replay of an expired answer `refused`, `not_pending`, naming the answer's own reply as the winner
    # (C8.2 step 4): it is the same Not sent, never "Already answered on iPhone", and never counted
    ctx = make_ctx(tmp_path); answered(ctx)
    for _ in range(3):
        ctx.run = recording([r1("refused", "not_pending", row_status="expired", winner=reply, replayed=own)], [])
        ctx.read_row = lambda qid: RouterRow(**router_row(status="expired", reply=reply))
        got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    assert got == answers_row(ctx) == NOT_SENT
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False
    assert item["state"] == ("resolved_elsewhere" if own else "sending")
    if own:
        assert item["reason"]["code"] == "question_gone"

def heard(ctx, status, reason):
    """The audit's two records of a call of R1 for ANSWER that the gateway heard as `status` and `reason`."""
    for body in ({"status": "calling", "reason": None}, {"status": status, "reason": reason, "replayed": False}):
        router_module.append_audit(ctx.db, router_module.audit_body(
            "router-call", T0, device_id=DEVICE, answer_id=ANSWER_ID, target=ITEM, question_id="2b3b5c56de32",
            **body), T0)

@pytest.mark.parametrize("status,reason", [("error", "malformed"),  # as a gateway that did not know the status heard it
                                           ("expired", None), (None, None)])  # heard as it is; and cut off in the call
def test_the_start_settles_a_card_left_sending_by_an_expired_row(tmp_path, status, reason):
    ctx = make_ctx(tmp_path); answered(ctx)
    if status is not None:
        heard(ctx, status, reason)
    else:
        router_module._calling(ctx, ITEM, ANSWER, "2b3b5c56de32", T0)
    ctx.read_row = lambda qid: RouterRow(**router_row(status="expired", reply=APP, result=EXPIRED_LINE))
    assert run(settle_cut_off(ctx, get_item(ctx.db, ITEM), T0 + 5)) is True
    item = get_item(ctx.db, ITEM)
    assert gone(item) == ("resolved_elsewhere", None, "question_gone", "Question gone")
    assert item["answer"]["receipt"] == answers_row(ctx) == {**NOT_SENT, "at": ts(T0 + 5)}

def test_rule_1_settles_the_apps_own_answer_whose_row_expired(tmp_path):
    # the item was left `sending` by a call that told nothing: the row closes it at the next tick
    ctx = make_ctx(tmp_path); answered(ctx)
    told = []
    engine = engine_over(ctx, [router_row(status="expired", reply=APP, result=EXPIRED_LINE)], T0 + 5)
    engine.listeners.append(lambda item_id, winner: told.append((item_id, winner)))
    run(engine.tick())
    item = get_item(ctx.db, ITEM)
    assert gone(item) == ("resolved_elsewhere", None, "question_gone", "Question gone")
    assert item["answer"]["receipt"] == answers_row(ctx) == {**NOT_SENT, "at": ts(T0 + 5)}
    assert told == [(ITEM, None)]  # nobody won
    run(engine_over(ctx, [router_row(status="expired", reply=APP)], T0 + 90000).tick())
    assert get_item(ctx.db, ITEM)["rev"] == item["rev"]  # settled once

@pytest.mark.parametrize("state", ["uncertain", "awaiting_confirmation"])
def test_rule_1_refuses_an_answer_already_settled_otherwise_once_its_row_reads_expired(tmp_path, state):
    ctx = make_ctx(tmp_path)
    in_its_run(ctx, state, {**SENDING, "state": state, "text": "Uncertain: check the session"})
    run(engine_over(ctx, [router_row(status="expired", reply=APP)], T0 + 5).tick())
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["reason"]["code"], item["answer"]["receipt"]["text"], answers_row(ctx)["code"]) == (
        "resolved_elsewhere", "question_gone", "Not sent", "not_sent")

@pytest.mark.parametrize("reply", [OTHER, "1435990000000000000", "policy:claude-command-approval:1", None])
def test_rule_1_credits_nobody_for_a_row_that_expired(tmp_path, reply):
    # no Enter went: an open card neither reads Answered on Discord nor Approved by your standing policy, and its own
    # answer, which did not claim the row, keeps its receipt
    ctx = make_ctx(tmp_path); in_its_run(ctx, "open", SENDING)
    told = []
    engine = engine_over(ctx, [router_row(status="expired", reply=reply)], T0 + 5)
    engine.listeners.append(lambda item_id, winner: told.append((item_id, winner)))
    run(engine.tick())
    item = get_item(ctx.db, ITEM)
    assert gone(item) == ("resolved_elsewhere", None, "question_gone", "Question gone")
    assert (item["answer"]["receipt"], answers_row(ctx), told) == (SENDING, SENDING, [(ITEM, None)])

def test_a_policy_answer_that_expired_is_not_imported_into_the_history(tmp_path):
    ctx = make_ctx(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("INSERT OR REPLACE INTO meta VALUES ('first_start_done', '1')")
        ctx.db.execute("INSERT OR REPLACE INTO meta VALUES ('first_start_rows', ?)",
                       (json.dumps({"newest": None, "open": []}),))
    rows = [router_row(id="0000000000e1", status="expired", reply="policy:claude-command-approval:1"),
            router_row(id="0000000000e2", status="recorded", reply="policy:claude-command-approval:2", choice=1)]
    run(engine_over(ctx, rows, T0 + 5).tick())
    assert get_item(ctx.db, "qna:0000000000e1") is None
    assert get_item(ctx.db, "qna:0000000000e2")["reason"]["code"] == "policy"

def first_start_done(ctx):
    """The first start ended, having read none of the router's rows, so that the policy's answers are imported."""
    with txn(ctx.db):
        ctx.db.execute("INSERT OR REPLACE INTO meta VALUES ('first_start_done', '1')")
        ctx.db.execute("INSERT OR REPLACE INTO meta VALUES ('first_start_rows', ?)",
                       (json.dumps({"newest": None, "open": []}),))

def tick_over(engine, rows, now):
    """One more tick of `engine`, its memory kept, over the router's `rows` at `now`."""
    engine.sources = FakeSources(now=now, router_rows=[RouterRow(**row) for row in rows], stewards={})
    run(engine.tick())

DISCORD, POLICY = "1435990000000000000", "policy:claude-command-approval:1"

@pytest.mark.parametrize("reply,then,expected", [
    (DISCORD, "expired", ("resolved_elsewhere", None, "question_gone", "Question gone")),
    (POLICY, "expired", ("resolved_elsewhere", None, "question_gone", "Question gone")),
    (DISCORD, "recorded", ("answered_on_discord", None, "answered_on_discord", "Answered on Discord")),
    (POLICY, "recorded", ("policy", None, "policy", "Approved by your standing policy"))])
def test_rule_1_credits_discord_or_the_policy_only_once_the_row_has_left_submitting(tmp_path, reply, then, expected):
    # the router claims a row `submitting` before its walk and may yet write `expired`: a tick between the two reads
    # nothing from it, so that the card is never closed as answered by a reply whose Enter was never sent (C8.1)
    ctx = make_ctx(tmp_path); in_its_run(ctx, "open", SENDING)
    told = []
    engine = engine_over(ctx, [router_row(status="submitting", reply=reply)], T0 + 5)
    engine.listeners.append(lambda item_id, winner: told.append((item_id, None if winner is None else winner["by"])))
    run(engine.tick())
    assert (get_item(ctx.db, ITEM)["state"], get_item(ctx.db, ITEM)["stream"], told) == ("open", "blocking", [])
    tick_over(engine, [router_row(status=then, reply=reply, choice=None if then == "expired" else 1)], T0 + 10)
    assert gone(get_item(ctx.db, ITEM)) == expected
    by = "discord" if reply == DISCORD else "policy"
    assert told == [(ITEM, None if then == "expired" else by)]

@pytest.mark.parametrize("reply,code", [(DISCORD, "answered_on_discord"), (POLICY, "policy")])
def test_a_claim_of_discords_or_the_policys_that_never_settles_is_credited_after_the_routers_longest_run(
        tmp_path, reply, code):
    # a router killed between its claim and its settle leaves the row `submitting` for good: the card does not wait
    # on it for ever, and 120 s after the engine first saw the row so, the reply that claimed it is credited
    ctx = make_ctx(tmp_path); in_its_run(ctx, "open", SENDING)
    rows = [router_row(status="submitting", reply=reply)]
    engine = engine_over(ctx, rows, T0 + 5)
    run(engine.tick())
    tick_over(engine, rows, T0 + 124)
    assert get_item(ctx.db, ITEM)["state"] == "open"
    tick_over(engine, rows, T0 + 125)
    assert (get_item(ctx.db, ITEM)["state"], get_item(ctx.db, ITEM)["reason"]["code"]) == (code, code)

@pytest.mark.parametrize("then,imported", [("expired", False), ("recorded", True)])
def test_a_policy_answer_is_imported_only_once_its_row_has_left_submitting(tmp_path, then, imported):
    ctx = make_ctx(tmp_path); first_start_done(ctx)
    row = {"id": "0000000000e1", "reply": POLICY}
    engine = engine_over(ctx, [router_row(status="submitting", **row)], T0 + 5)
    run(engine.tick())
    assert get_item(ctx.db, "qna:0000000000e1") is None  # the router is still at its walk: nothing is approved yet
    tick_over(engine, [router_row(status=then, choice=None if then == "expired" else 1, **row)], T0 + 10)
    item = get_item(ctx.db, "qna:0000000000e1")
    assert (item is not None) is imported
    if imported:
        assert (item["reason"]["code"], item["reason"]["text"]) == ("policy", "Approved by your standing policy")

def test_rule_1_reads_nothing_from_a_status_outside_c8_1s(tmp_path):
    # a status that C8.1 does not name says nothing: the answer stays as it is, never settled by guess
    ctx = make_ctx(tmp_path); answered(ctx)
    for at in (T0 + 5, T0 + 9000):
        run(engine_over(ctx, [router_row(status="lapsed", reply=APP)], at).tick())
    assert (get_item(ctx.db, ITEM)["state"], answers_row(ctx)) == ("sending", SENDING)
