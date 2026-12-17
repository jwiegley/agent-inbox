"""The fixture fleet's question that takes several options (`dev-fleet own-call --choice`, `--choice-form`; CC-179):
two more forms of the own-call session, dev-approve, whose dialog has boxes and whose pane is `choicepanes`'
program, drawn and moved as Claude Code 2.1.336 was captured (`test_claudechecks` holds the drawing to the
captures). The development gateway reads the call itself, makes its item with `select` `many`, and answers it in
the pane by the options' digits, Down and Enter, as it answers a real session's."""
import dataclasses
import json
import uuid
from pathlib import Path

import pytest

from agent_inbox.cli import main
from agent_inbox.devfleet import choicepanes, fleet, panes
from agent_inbox.executors import claudebox, native
from agent_inbox.clock import ts
from agent_inbox.lifecycle import stream_of
from agent_inbox.model import form_digest
from agent_inbox.receipts import new_receipt
from agent_inbox.readers import claudenative
from agent_inbox.shape.claudeask import shape_claude_ask
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, put_item, txn
from tests.helpers import run, stands, until, until_sync
from tests.test_claudenative import BASE
from tests.test_devfleet import decoy_tmux, fleet_up, last_response  # noqa: F401  (the fixtures)
from tests.test_devfleet_own_call import TITLE, gateway_over, keys, reading, records, row_of, tick, until_idle

CHOICE = fleet.OWN_CALLS["choice"]["questions"]
FORM = fleet.OWN_CALLS["choice-form"]["questions"]
ASKS, BANNER = FORM[0]["question"], FORM[1]["question"]


def tabs_of(cfg):
    return claudebox.read_tabs([line.rstrip() for line in fleet.capture(cfg, TITLE).split("\n")])


def asked_of(questions):
    return tuple(claudenative.Question(one["question"], one["header"],
                                       tuple((o["label"], o["description"]) for o in one["options"]),
                                       one["multiSelect"]) for one in questions)


def test_the_two_calls_are_routine_questions_and_the_first_of_each_takes_several():
    assert CHOICE == FORM[:1] and [one["multiSelect"] for one in FORM] == [True, False]
    asked = claudenative.Asked("toolu_fixture", 0.0, asked_of(CHOICE))
    item = shape_claude_ask(dataclasses.replace(BASE, tool="claude", tmux_session="agentdeck_dev-approve_de0e0006"),
                            asked, positron_hosts=(), first_seen=0.0)
    assert (item["select"], item["risk"]["level"], item["marks"]["needs_pane"]) == ("many", "routine", None)
    assert set(fleet.CHOICE_FORMS) == {"choice", "choice-form", "choice-last"}
    assert fleet.CHOICE_PANES.name == "choicepanes.py" and set(fleet.OWN_FORMS) == {*fleet.CHOICE_FORMS, "long"}


def test_own_call_opens_a_question_of_boxes_that_the_gateways_readers_read(fleet_up):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice")
    asked = reading(cfg)
    assert asked.state == "pending" and asked.asked.questions == asked_of(CHOICE)
    tabs = tabs_of(cfg)
    assert tabs.headers == (("Notes", False),) and tabs.checks.action == "Submit"
    assert claudebox.fits_checks(tabs.checks, asked.asked.questions[0]) is None and tabs.checks.checked() == ()
    drawn = fleet.capture(cfg, TITLE).rstrip("\n").split("\n")
    said = panes._said(panes.ASK_CHOICE_PREAMBLE)
    assert drawn[:len(said) + 1] == [*said, ""]                      # what Claude said, and then the dialog as drawn
    assert drawn[len(said) + 1:-1] == choicepanes.Dialog(CHOICE, panes.PANE_WIDTH).lines()
    assert last_response(cfg, TITLE) == panes.ASK_CHOICE_PREAMBLE
    with pytest.raises(fleet.FleetError, match="still open"):
        fleet.own_call(cfg, form="choice")
    with pytest.raises(fleet.FleetError, match="no such form"):
        fleet.own_call(cfg, form="boxes")


@pytest.mark.parametrize("typed,answers", [
    (("1", "3", "Down", "Down", "Down", "Down", "Enter", "Enter"), "Alpha notes, Gamma index"),
    (("3", "Space", "Down", "Enter", "Down", "Down", "Down", "Enter", "Enter"),
     "Gamma index, Alpha notes, Beta ledger"),
    (("2", "2", "Down", "Down", "Down", "Down", "Enter", "Enter"), ""),   # none checked: submitted all the same
])
def test_digits_space_and_enter_toggle_and_submit_writes_the_labels_in_the_order_of_the_checking(fleet_up, typed,
                                                                                               answers):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice")
    (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
    keys(cfg, *typed)
    until_idle(cfg)
    lines = Path(row_of(cfg)["transcript_path"]).read_text().splitlines()
    assert claudenative.result_of(lines, call_id) == {"answers": {ASKS: answers}, "error": False}
    result, reply = records(cfg)[-2:]
    assert result["toolUseResult"] == {"questions": CHOICE, "answers": {ASKS: answers}, "annotations": {}}
    assert reply["message"]["content"] == [{"type": "text", "text": choicepanes.REPLY.format(answers=answers)}]
    assert (choicepanes.NO_ANSWER in str(result["message"]["content"])) == (answers == "")   # as Claude Code says it
    assert reading(cfg).state == "none"


def test_the_form_goes_from_its_step_of_boxes_to_the_next_tab_and_the_review(fleet_up):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice-form")
    (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
    tabs = tabs_of(cfg)
    assert tabs.headers == (("Notes", False), ("Banner", False)) and tabs.checks.action == "Next"
    keys(cfg, "2", "Down", "Down", "Down", "Down", "Enter")
    until_sync(lambda: tabs_of(cfg).box is not None)                 # the second question, which takes one
    assert tabs_of(cfg).headers == (("Notes", True), ("Banner", False))
    keys(cfg, "Down", "Enter")
    until_sync(lambda: tabs_of(cfg).review is not None)
    assert claudebox.reviewed(tabs_of(cfg), asked_of(FORM)) == ("Beta ledger", "Striped") and tabs_of(cfg).submit == 1
    keys(cfg, "Enter")
    until_idle(cfg)
    lines = Path(row_of(cfg)["transcript_path"]).read_text().splitlines()
    assert claudenative.result_of(lines, call_id) == {"answers": {ASKS: "Beta ledger", BANNER: "Striped"},
                                                      "error": False}


def test_the_commands_open_each_form_and_say_so_in_one_line(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "own-call"]
    capsys.readouterr()
    for flags in (["--choice", "--choice-form"], ["--choice", "--end"], ["--protected", "--choice"]):
        assert main([*argv, *flags]) == 1 and "takes one of" in capsys.readouterr().err and row_of(cfg) is None
    assert main([*argv, "--choice"]) == 0
    assert capsys.readouterr().out == "dev-approve: a question of boxes is open\n"
    assert reading(cfg).asked.questions[0].multiple is True
    assert main([*argv, "--choice-form"]) == 1 and "has a call still open" in capsys.readouterr().err
    keys(cfg, "1", "Down", "Down", "Down", "Down", "Enter", "Enter")
    until_idle(cfg)
    assert main([*argv, "--choice-form"]) == 0
    assert capsys.readouterr().out == "dev-approve: a form with a step of boxes is open\n"
    assert len(reading(cfg).asked.questions) == 2
    assert main([*argv, "--end"]) == 0 and capsys.readouterr().out == "dev-approve: ended\n" and row_of(cfg) is None


# The development gateway, end to end, in the fleet's own pane.

def over(cfg, monkeypatch):
    ctx, session = gateway_over(cfg, monkeypatch)
    monkeypatch.setattr(native, "SETTLE_S", 0.05)                    # a real pane draws itself again after a key
    return ctx, session


def sent(ctx, item, **given):
    """`item` answered as the answer call's applier hands an answer to the native executor, its hold fallen due:
    the item `sending` with the answer, and the executor run to its end. The receipt that the answer then has."""
    now, answer_id = ctx.clock.now(), str(uuid.uuid4())
    answer = {"answer_id": answer_id, "by": "app", "device_id": "a1b2c3d4e5f6", "via": None, "path": "screen",
              "choice": None, "choices": None, "condition": None, "text": None, "given_at": ts(now),
              "hold_id": None, "due_at": None, "receipt": new_receipt("sending", None, "Sending", now),
              "decision": None, **given}
    out = {**item, "state": "sending", "reason": None, "answer": answer}
    out["stream"] = stream_of(out)
    with txn(ctx.db):
        stored = put_item(ctx.db, out, now, ctx.tag_key)

    async def go():
        got = await native.send_native_answer(ctx, stored, {**answer, "outbox": False, "signature": None})
        await until(lambda: not ctx.ha_tasks, timeout=30)
        return got
    return run(go())


def test_the_gateway_answers_the_fixtures_question_of_boxes_in_its_pane(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice")
    ctx, session = over(cfg, monkeypatch)
    try:
        (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert (item["select"], item["state"], [o["label"] for o in item["options"]]) == (
            "many", "open", ["Alpha notes", "Beta ledger", "Gamma index"])
        assert sent(ctx, item, choices=["1", "3"])["state"] == "recorded"
        assert get_item(ctx.db, item_id)["state"] == "answered"
        lines = Path(row_of(cfg)["transcript_path"]).read_text().splitlines()
        assert claudenative.result_of(lines, call_id) == {"answers": {ASKS: "Alpha notes, Gamma index"},
                                                          "error": False}
        audit = [json.loads(row["body"]) for row in ctx.db.execute(
            "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]
        assert [(one["status"], one.get("digits"), one.get("arrows")) for one in audit] == [
            ("calling", None, None), ("answered", 2, 4)]
    finally:
        ctx.db.close()


@pytest.mark.parametrize("fault,code,text,drawn", [
    ("stuck", "boxes_left", "Not delivered: stopped with 1 checked; finish or clear it at the terminal", True),
    ("dark", "box_unseen", "Not delivered: a box may be checked; finish or clear it at the terminal", False),
])
def test_a_fault_of_the_fixtures_pane_stops_the_gateways_answer_after_its_first_digit(fleet_up, monkeypatch, capsys,
                                                                                      fault, code, text, drawn):
    # For the page's cases: the two stops after a key, which no pane that works ever gives.
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "own-call"]
    capsys.readouterr()
    assert main([*argv, "--fault", fault]) == 1                      # a fault is a question of boxes' alone
    assert "dev-fleet own-call --fault goes with --choice, --choice-form or --choice-last" in capsys.readouterr().err
    assert row_of(cfg) is None
    assert main([*argv, "--choice", "--fault", fault]) == 0
    assert capsys.readouterr().out == f"dev-approve: a question of boxes is open (fault: {fault})\n"
    ctx, session = over(cfg, monkeypatch)
    try:
        (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
        tick(ctx)
        item = get_item(ctx.db, native_id(session.id, call_id))
        assert (item["select"], item["marks"]["needs_pane"]) == ("many", None)
        receipt = sent(ctx, item, choices=["1", "3"])
        assert (receipt["state"], receipt["code"], receipt["text"]) == ("undelivered", code, text)
        tabs = tabs_of(cfg)
        assert (tabs is not None and tabs.checks.checked() == (1,)) == drawn    # one box checked, or nothing shown
        assert reading(cfg).state == "pending"                       # the call waits still
    finally:
        ctx.db.close()
    assert main([*argv, "--end"]) == 0 and row_of(cfg) is None


def test_the_gateway_answers_the_fixtures_form_a_step_at_a_time_and_submits_its_review(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice-form")
    ctx, session = over(cfg, monkeypatch)
    try:
        (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert (item["select"], stands(item["form"])) == ("many", {"step": 1, "steps": 3, "review": False})
        assert sent(ctx, item, choices=["2", "3"])["code"] == "chosen"
        item = get_item(ctx.db, item_id)
        assert (item["select"], item["form"]["step"], item["ask"]) == ("one", 2, BANNER)
        assert sent(ctx, item, choice="1")["code"] == "chosen"       # and the gateway submits the review itself
        until_idle(cfg)
        lines = Path(row_of(cfg)["transcript_path"]).read_text().splitlines()
        assert claudenative.result_of(lines, call_id) == {
            "answers": {ASKS: "Beta ledger, Gamma index", BANNER: "Plain"}, "error": False}
        assert get_item(ctx.db, item_id)["state"] == "answered"
    finally:
        ctx.db.close()


def test_the_gateway_answers_the_fixtures_form_whole_and_submits_its_review_itself(fleet_up, monkeypatch):
    # C8.30, on a real tmux server: one answer for both questions, entered a question after the other by the keys
    # of a step each, and the review submitted by that answer. The fixture's panes needed nothing new for it.
    cfg = fleet_up
    fleet.own_call(cfg, form="choice-form")
    ctx, session = over(cfg, monkeypatch)
    try:
        (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert [(one["select"], one["done"]) for one in item["form"]["questions"]] == [("many", False), (None, False)]
        whole = {"from": 1, "digest": form_digest(item), "answers": [{"choices": ["2", "3"]}, {"choice": "1"}]}
        now, answer_id = ctx.clock.now(), str(uuid.uuid4())
        answer = {"answer_id": answer_id, "by": "app", "device_id": "a1b2c3d4e5f6", "via": None, "path": "screen",
                  "choice": None, "choices": None, "condition": None, "text": None, "given_at": ts(now),
                  "hold_id": None, "due_at": None, "receipt": new_receipt("sending", "answers", "Sending answers", now),
                  "decision": None}                                  # as the item holds it: no option, no word
        out = {**item, "state": "sending", "reason": None, "answer": answer}
        out["stream"] = stream_of(out)
        with txn(ctx.db):
            stored = put_item(ctx.db, out, now, ctx.tag_key)
        receipt = run(native.send_native_answer(ctx, stored, {**answer, "form": whole, "outbox": False,
                                                              "signature": None}))
        assert (receipt["state"], receipt["code"]) == ("recorded", None)
        until_idle(cfg)
        lines = Path(row_of(cfg)["transcript_path"]).read_text().splitlines()
        assert claudenative.result_of(lines, call_id) == {
            "answers": {ASKS: "Beta ledger, Gamma index", BANNER: "Plain"}, "error": False}
        closed = get_item(ctx.db, item_id)
        assert (closed["state"], stands(closed["form"])) == ("answered", {"step": 3, "steps": 3, "review": True})
        assert closed["reason"]["text"].startswith("Answers submitted")
        audit = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq")]
        assert [(one["status"], one.get("step")) for one in audit if one["op"] == "native-answer"] == [
            ("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("answered", 3)]
        assert not [one for one in audit if one["op"] == "own-submit"]   # the review was the answer's own to submit
    finally:
        ctx.db.close()
