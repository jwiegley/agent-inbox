"""The fixture fleet's own-call session with its dialog drawn as Claude Code 2.1.346 draws it (`fleet.own_call`'s
`layout`; `dev-fleet own-call --layout 2.1.346`): each form of dev-approve's call, the question of two options, the
question that takes several and the form whose first step does, on the fleet's own tmux server, drawn by the same
programs (`panes.ask`, `choicepanes`) in the later layout, which `test_claudebox_346` holds to the real captures of
2026-12-16. The development gateway reads each call itself and answers it in the pane, as it answers a real
session's: a tap, his own words, the boxes with one Enter on `Submit`, and a form to its review and its submit."""
import json
import uuid
from pathlib import Path

import pytest

from agent_inbox.cli import main
from agent_inbox.clock import ts
from agent_inbox.devfleet import choicepanes, fleet, panes
from agent_inbox.executors import claudebox, native
from agent_inbox.lifecycle import stream_of
from agent_inbox.model import form_digest
from agent_inbox.readers import claudenative
from agent_inbox.receipts import new_receipt
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, put_item, txn
from tests.helpers import run, stands, until_sync
from tests.test_devfleet import decoy_tmux, fleet_up  # noqa: F401  (the fixtures)
from tests.test_devfleet_choice import ASKS, BANNER, CHOICE, FORM, asked_of, over, sent, tabs_of
from tests.test_devfleet_own_call import OPTIONS, QUESTION, TITLE, keys, reading, records, row_of, tick, until_idle

LATER = panes.LAYOUT_346
WORDS = "Go on, but leave the third page as it is"


def drawn(cfg):
    return fleet.capture(cfg, TITLE).rstrip("\n").split("\n")


def result_of(cfg, call_id):
    return claudenative.result_of(Path(row_of(cfg)["transcript_path"]).read_text().splitlines(), call_id)


def call_of(cfg):
    (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
    return call_id


# The panes, drawn and moved by hand.

def test_own_call_draws_the_later_dialog_of_one_question_and_the_gateways_reader_reads_it(fleet_up):
    cfg = fleet_up
    with pytest.raises(fleet.FleetError, match="no such layout"):
        fleet.own_call(cfg, layout="2.1.999")
    assert row_of(cfg) is None                                       # refused before anything was written
    fleet.own_call(cfg, layout=LATER)
    lines = drawn(cfg)
    assert lines == panes.ask_screen(panes.ASK_PREAMBLE, "Plan", QUESTION, tuple(OPTIONS),
                                     layout=LATER).rstrip("\n").split("\n")
    assert "  Ask \u00b7 Plan" in lines and "    3. Type something else" in lines
    assert not any("Chat about this" in line for line in lines)
    box = claudebox.read_box(lines)
    assert (box.title, box.question, [row.label for row in box.rows]) == ("Plan", QUESTION, ["Approve", "Reject"])
    assert (box.typed, box.chat, box.highlighted()) == (3, None, 1)
    asked = reading(cfg)
    assert asked.state == "pending" and claudebox.fits(box, asked.asked.questions[0]) is None
    call_id = call_of(cfg)
    keys(cfg, "Down", "Down", "Down")                                # Down stops on the last row
    until_sync(lambda: claudebox.read_box(drawn(cfg)).highlighted() == 3)
    keys(cfg, "Enter")                                               # which takes no Enter while it is empty
    keys(cfg, "Up", "Enter")
    until_idle(cfg)
    assert result_of(cfg, call_id) == {"answers": {QUESTION: "Reject"}, "error": False}
    fleet.own_call(cfg)                                              # and without the word, the earlier dialog again
    assert claudebox.read_box(drawn(cfg)).chat == 4


def test_the_later_dialog_of_boxes_answers_at_enter_on_submit_and_the_form_goes_to_its_review(fleet_up):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice", layout=LATER)
    lines = drawn(cfg)
    said = panes._said(panes.ASK_CHOICE_PREAMBLE)
    assert lines[len(said) + 1:-1] == choicepanes.Dialog(CHOICE, panes.PANE_WIDTH, LATER).lines()
    tabs = tabs_of(cfg)
    assert tabs.headers == (("Notes", False),) and (tabs.checks.action, tabs.checks.submits) == ("Submit", True)
    assert claudebox.read_box(lines) is None
    call_id = call_of(cfg)
    keys(cfg, "3", "1", "Down", "Down", "Down", "Down", "Enter")     # one Enter: no review follows
    until_idle(cfg)
    assert result_of(cfg, call_id) == {"answers": {ASKS: "Gamma index, Alpha notes"}, "error": False}
    fleet.own_call(cfg, form="choice-form", layout=LATER)
    call_id = call_of(cfg)
    tabs = tabs_of(cfg)
    assert tabs.headers == (("Notes", False), ("Banner", False)) and tabs.checks.action == "Next"
    assert not tabs.checks.submits
    keys(cfg, "2", "Down", "Down", "Down", "Down", "Enter")
    until_sync(lambda: tabs_of(cfg).box is not None)
    assert tabs_of(cfg).headers == (("Notes", True), ("Banner", False))
    keys(cfg, "Down", "Enter")
    until_sync(lambda: tabs_of(cfg).review is not None)
    assert tabs_of(cfg).by_header and tabs_of(cfg).submit == 1
    assert claudebox.reviewed(tabs_of(cfg), asked_of(FORM)) == ("Beta ledger", "Striped")
    keys(cfg, "Enter")
    until_idle(cfg)
    assert result_of(cfg, call_id) == {"answers": {ASKS: "Beta ledger", BANNER: "Striped"}, "error": False}


def test_the_command_opens_each_form_in_the_later_layout_and_says_so(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "own-call"]
    capsys.readouterr()
    assert main([*argv, "--end", "--layout", LATER]) == 1
    assert "dev-fleet own-call --layout goes with a question, not with --end" in capsys.readouterr().err
    assert row_of(cfg) is None
    assert main([*argv, "--layout", LATER]) == 0
    assert capsys.readouterr().out == "dev-approve: a fresh question is open (layout: 2.1.346)\n"
    assert claudebox.read_box(drawn(cfg)).chat is None
    keys(cfg, "Enter")
    until_idle(cfg)
    assert main([*argv, "--choice", "--layout", LATER]) == 0
    assert capsys.readouterr().out == "dev-approve: a question of boxes is open (layout: 2.1.346)\n"
    assert tabs_of(cfg).checks.submits
    keys(cfg, "1", "Down", "Down", "Down", "Down", "Enter")
    until_idle(cfg)
    assert main([*argv, "--choice-form", "--fault", "stuck", "--layout", LATER]) == 0
    assert capsys.readouterr().out == ("dev-approve: a form with a step of boxes is open (fault: stuck) "
                                       "(layout: 2.1.346)\n")
    assert tabs_of(cfg).headers == (("Notes", False), ("Banner", False))
    assert main([*argv, "--layout", "2.1.329", "--end"]) == 1 and row_of(cfg) is not None
    capsys.readouterr()
    assert main([*argv, "--end"]) == 0 and row_of(cfg) is None


# The development gateway, end to end, in the fleet's own pane.

def test_the_gateway_answers_the_later_dialog_of_one_question_in_its_pane(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert (item["state"], [o["label"] for o in item["options"]]) == ("open", ["Approve", "Reject"])
        assert sent(ctx, item, choice="2")["state"] == "recorded"
        assert get_item(ctx.db, item_id)["state"] == "answered"
        assert result_of(cfg, call_id) == {"answers": {QUESTION: "Reject"}, "error": False}
        audit = [json.loads(row["body"]) for row in ctx.db.execute(
            "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]
        assert [(one["status"], one.get("digits"), one.get("arrows")) for one in audit] == [
            ("calling", None, None), ("answered", 0, 1)]
    finally:
        ctx.db.close()


def test_the_gateway_types_his_words_into_the_later_dialogs_last_row(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert item["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
        receipt = sent(ctx, item, text=WORDS)
        assert receipt["state"] == "recorded", receipt
        assert result_of(cfg, call_id) == {"answers": {QUESTION: WORDS}, "error": False}
        closed = get_item(ctx.db, item_id)
        assert (closed["state"], closed["reason"]["code"]) == ("answered", "answered_text")
        audit = [json.loads(row["body"]) for row in ctx.db.execute(
            "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]
        assert [(one["status"], one.get("arrows"), one.get("typed")) for one in audit] == [
            ("calling", None, None), ("answered", 2, len(WORDS))]
        assert records(cfg)[-1]["message"]["content"] == [
            {"type": "text", "text": panes.ASK_REPLY.format(answer=WORDS)}]
    finally:
        ctx.db.close()


def test_the_gateway_checks_the_later_boxes_and_its_enter_on_submit_is_the_answer(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice", layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert (item["select"], item["state"]) == ("many", "open")
        assert sent(ctx, item, choices=["1", "3"])["state"] == "recorded"
        assert get_item(ctx.db, item_id)["state"] == "answered"
        assert result_of(cfg, call_id) == {"answers": {ASKS: "Alpha notes, Gamma index"}, "error": False}
        audit = [json.loads(row["body"]) for row in ctx.db.execute(
            "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]
        assert [(one["status"], one.get("digits"), one.get("arrows")) for one in audit] == [
            ("calling", None, None), ("answered", 2, 4)]
    finally:
        ctx.db.close()


def test_the_gateway_answers_the_later_form_a_step_at_a_time_and_submits_its_review(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice-form", layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert (item["select"], stands(item["form"])) == ("many", {"step": 1, "steps": 3, "review": False})
        assert sent(ctx, item, choices=["2", "3"])["code"] == "chosen"
        item = get_item(ctx.db, item_id)
        assert (item["select"], item["form"]["step"], item["ask"]) == ("one", 2, BANNER)
        assert sent(ctx, item, choice="1")["code"] == "chosen"       # and the gateway submits the review itself
        until_idle(cfg)
        assert result_of(cfg, call_id) == {"answers": {ASKS: "Beta ledger, Gamma index", BANNER: "Plain"},
                                           "error": False}
        assert get_item(ctx.db, item_id)["state"] == "answered"
    finally:
        ctx.db.close()


def test_the_gateway_answers_the_later_form_whole_and_submits_its_review_itself(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice-form", layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        whole = {"from": 1, "digest": form_digest(item), "answers": [{"choices": ["1", "2"]}, {"choice": "2"}]}
        now, answer_id = ctx.clock.now(), str(uuid.uuid4())
        answer = {"answer_id": answer_id, "by": "app", "device_id": "a1b2c3d4e5f6", "via": None, "path": "screen",
                  "choice": None, "choices": None, "condition": None, "text": None, "given_at": ts(now),
                  "hold_id": None, "due_at": None, "receipt": new_receipt("sending", "answers", "Sending answers", now),
                  "decision": None}
        out = {**item, "state": "sending", "reason": None, "answer": answer}
        out["stream"] = stream_of(out)
        with txn(ctx.db):
            stored = put_item(ctx.db, out, now, ctx.tag_key)
        receipt = run(native.send_native_answer(ctx, stored, {**answer, "form": whole, "outbox": False,
                                                              "signature": None}))
        assert (receipt["state"], receipt["code"]) == ("recorded", None)
        until_idle(cfg)
        assert result_of(cfg, call_id) == {"answers": {ASKS: "Alpha notes, Beta ledger", BANNER: "Striped"},
                                           "error": False}
        closed = get_item(ctx.db, item_id)
        assert (closed["state"], stands(closed["form"])) == ("answered", {"step": 3, "steps": 3, "review": True})
        audit = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq")]
        assert [(one["status"], one.get("step")) for one in audit if one["op"] == "native-answer"] == [
            ("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("answered", 3)]
    finally:
        ctx.db.close()
