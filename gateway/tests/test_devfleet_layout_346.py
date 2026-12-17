"""The fixture fleet's own-call session with its dialog drawn as Claude Code 2.1.346 draws it (`fleet.own_call`'s
`layout`; `dev-fleet own-call --layout 2.1.346`): each form of dev-approve's call, the question of two options, the
question that takes several and the form whose first step does, on the fleet's own tmux server, drawn by the same
programs (`panes.ask`, `choicepanes`) in the later layout, which `test_claudebox_346` holds to the real captures of
2026-12-16. The development gateway reads each call itself and answers it in the pane, as it answers a real
session's: a tap, his own words, the boxes with one Enter on `Submit`, and a form to its review and its submit.

And the two forms that draw what the second set of captures shows (John's J235): `long`, a question of two
paragraphs whose first label goes on at a second line, in whose pane Up on the first row takes the marker round
to the last; and `choice-last`, a form whose LAST question takes several, which goes on by `Next`."""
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
LONG = fleet.OWN_CALLS["long"]["questions"][0]
LAST = fleet.OWN_CALLS["choice-last"]["questions"]
LABEL = LONG["options"][0]["label"]


def keyed(ctx):
    """The keys that the gateway sends to a pane from now on, by tmux's names of them, in a list that grows."""
    sent, run_text = [], ctx.run_text

    async def recording(argv, **more):
        if "send-keys" in argv:
            sent.append(argv[-1])
        return await run_text(argv, **more)
    ctx.run_text = recording
    return sent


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


# The second set of captures: the long label and the paragraphs, Up on the first row, a form's last step of boxes.

def test_own_call_draws_the_long_label_on_two_lines_and_up_on_the_first_row_goes_round(fleet_up):
    cfg = fleet_up
    with pytest.raises(fleet.FleetError, match="in the layout 2.1.346 alone"):
        fleet.own_call(cfg, form="long")
    assert row_of(cfg) is None                                       # refused before anything was written
    fleet.own_call(cfg, form="long", layout=LATER)
    lines = drawn(cfg)
    options = tuple((one["label"], one["description"]) for one in LONG["options"])
    assert lines == panes.ask_screen(panes.ASK_LONG_PREAMBLE, "Index", LONG["question"], options,
                                     layout=LATER).rstrip("\n").split("\n")
    assert len(LABEL) > panes.PANE_WIDTH - 10 and all(len(line) <= panes.PANE_WIDTH - 3 for line in lines[3:-1])
    at = lines.index("  \u2502")                                     # the bar alone, between the two paragraphs
    assert lines[at + 1] == "  \u2502 Which way shall I take?"
    assert lines[at + 2].startswith("  \u276f 1. Keep the fixture") and lines[at + 2].endswith(" fixture page of")
    assert lines[at + 3:at + 5] == ["       the series in the order of its writing",   # the label's later line
                                    "       The footer grows."]
    box = claudebox.read_box(lines)
    asked = reading(cfg)
    assert asked.state == "pending" and claudebox.fits(box, asked.asked.questions[0]) is None
    assert asked.asked.questions[0].options[0][0] == LABEL and LONG["question"].count("\n\n") == 1
    assert (box.typed, box.chat, box.highlighted(), box.rows[0].whole) == (3, None, 1, False)
    assert claudebox.asked_on(box) is None                           # the screen alone does not say where it ends
    call_id = call_of(cfg)
    keys(cfg, "Up")                                                  # from the first row: round to the last
    until_sync(lambda: claudebox.read_box(drawn(cfg)).highlighted() == 3)
    assert drawn(cfg)[-2] == panes.ASK_FOOTER_346_TYPED              # where Enter would submit
    keys(cfg, "Down")                                                # which stays on the last
    keys(cfg, "Up")
    until_sync(lambda: claudebox.read_box(drawn(cfg)).highlighted() == 2)
    keys(cfg, "Up")
    until_sync(lambda: claudebox.read_box(drawn(cfg)).highlighted() == 1)
    keys(cfg, "Enter")
    until_idle(cfg)
    assert result_of(cfg, call_id) == {"answers": {LONG["question"]: LABEL}, "error": False}   # the label whole


@pytest.mark.parametrize("before,given,keyed_as,answer", [
    ((), {"choice": "1"}, ["Down", "Up", "Enter"], LABEL),           # the wrapped label, seen to leave it and come back
    ((), {"choice": "2"}, ["Down", "Enter"], "Write it anew"),
    (("Up",), {"choice": "2"}, ["Up", "Enter"], "Write it anew"),    # found on the last row, where a hand Up left it
    (("Up",), {"choice": "1"}, ["Up", "Up", "Enter"], LABEL),
])
def test_the_gateway_answers_the_dialog_of_the_long_label_and_the_two_paragraphs(fleet_up, monkeypatch, before, given,
                                                                               keyed_as, answer):
    cfg = fleet_up
    fleet.own_call(cfg, form="long", layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert (item["state"], [o["label"] for o in item["options"]]) == ("open", [LABEL, "Write it anew"])
        if before:                                                   # at the terminal, before his answer
            keys(cfg, *before)
            until_sync(lambda: claudebox.read_box(drawn(cfg)).highlighted() == 3)
        sent_keys = keyed(ctx)
        receipt = sent(ctx, item, **given)
        assert receipt["state"] == "recorded", receipt
        assert sent_keys == keyed_as
        assert result_of(cfg, call_id) == {"answers": {LONG["question"]: answer}, "error": False}
        assert get_item(ctx.db, item_id)["state"] == "answered"
    finally:
        ctx.db.close()


def test_the_gateway_types_his_words_into_the_dialog_of_the_two_paragraphs_from_its_last_row(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, form="long", layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        tick(ctx)
        item = get_item(ctx.db, native_id(session.id, call_id))
        keys(cfg, "Up")                                              # round to the last row, by hand
        until_sync(lambda: claudebox.read_box(drawn(cfg)).highlighted() == 3)
        sent_keys = keyed(ctx)
        receipt = sent(ctx, item, text=WORDS)
        assert receipt["state"] == "recorded", receipt
        assert sent_keys[:2] == ["Up", "Down"] and sent_keys[-1] == "Enter" and "Up" not in sent_keys[2:]
        assert result_of(cfg, call_id) == {"answers": {LONG["question"]: WORDS}, "error": False}
    finally:
        ctx.db.close()


def test_the_later_forms_last_step_of_boxes_has_the_row_next_and_goes_to_its_review(fleet_up):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice-last", layout=LATER)
    call_id = call_of(cfg)
    tabs = tabs_of(cfg)
    assert tabs.headers == (("Banner", False), ("Notes", False)) and tabs.box is not None and tabs.checks is None
    keys(cfg, "Down", "Enter")                                       # Striped
    until_sync(lambda: tabs_of(cfg).checks is not None)
    tabs = tabs_of(cfg)
    assert tabs.headers == (("Banner", True), ("Notes", False))
    assert (tabs.checks.action, tabs.checks.ends, tabs.checks.submits) == ("Next", "Next", False)
    assert claudebox.action_of(asked_of(LAST), 1, tabs.checks) == "Next"
    keys(cfg, "3", "1", "Down", "Down", "Down", "Down")
    until_sync(lambda: tabs_of(cfg).checks.highlighted() == claudebox.ACTION)
    assert tabs_of(cfg).checks.checked() == (1, 3) and tabs_of(cfg).headers == (("Banner", True), ("Notes", True))
    keys(cfg, "Enter")                                               # on `Next`: the review
    until_sync(lambda: tabs_of(cfg).review is not None)
    assert tabs_of(cfg).by_header and tabs_of(cfg).submit == 1
    assert claudebox.reviewed(tabs_of(cfg), asked_of(LAST)) == ("Striped", "Gamma index, Alpha notes")
    keys(cfg, "Enter")
    until_idle(cfg)
    assert result_of(cfg, call_id) == {"answers": {BANNER: "Striped", ASKS: "Gamma index, Alpha notes"},
                                       "error": False}
    fleet.own_call(cfg, form="choice-last")                          # the earlier dialog has `Submit` there
    keys(cfg, "Enter")
    until_sync(lambda: tabs_of(cfg).checks is not None)
    assert (tabs_of(cfg).checks.action, tabs_of(cfg).checks.ends) == ("Submit", "Submit")


def test_the_gateway_answers_the_later_form_whose_last_step_has_boxes_and_submits_its_review(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice-last", layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert (item["select"], stands(item["form"])) == ("one", {"step": 1, "steps": 3, "review": False})
        assert sent(ctx, item, choice="2")["code"] == "chosen"
        item = get_item(ctx.db, item_id)
        assert (item["select"], item["form"]["step"], item["ask"]) == ("many", 2, ASKS)
        assert tabs_of(cfg).checks.action == "Next"
        sent_keys = keyed(ctx)
        assert sent(ctx, item, choices=["2", "3"])["code"] == "chosen"   # and the gateway submits the review itself
        until_idle(cfg)
        # the two boxes, the pointer down to `Next`, Enter; then the review's pointer seen to move, and Enter
        assert sent_keys == ["2", "3", "Down", "Down", "Down", "Down", "Enter", "Down", "Up", "Enter"]
        assert result_of(cfg, call_id) == {"answers": {BANNER: "Striped", ASKS: "Beta ledger, Gamma index"},
                                           "error": False}
        assert get_item(ctx.db, item_id)["state"] == "answered"
    finally:
        ctx.db.close()


def test_the_gateway_answers_that_form_whole_and_submits_its_review_itself(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg, form="choice-last", layout=LATER)
    ctx, session = over(cfg, monkeypatch)
    try:
        call_id = call_of(cfg)
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)
        whole = {"from": 1, "digest": form_digest(item), "answers": [{"choice": "1"}, {"choices": ["1", "2"]}]}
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
        assert result_of(cfg, call_id) == {"answers": {BANNER: "Plain", ASKS: "Alpha notes, Beta ledger"},
                                           "error": False}
        closed = get_item(ctx.db, item_id)
        assert (closed["state"], stands(closed["form"])) == ("answered", {"step": 3, "steps": 3, "review": True})
    finally:
        ctx.db.close()


def test_the_command_opens_the_two_forms_of_the_second_set_and_says_so(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "own-call"]
    capsys.readouterr()
    for flags in (["--long", "--choice-last"], ["--long", "--end"], ["--choice-last", "--choice-form"],
                  ["--protected", "--long"]):
        assert main([*argv, *flags]) == 1
        assert ("dev-fleet own-call takes one of --protected, --choice, --choice-form, --choice-last, --long and "
                "--end") in capsys.readouterr().err
    assert main([*argv, "--long", "--fault", "stuck", "--layout", LATER]) == 1
    assert "dev-fleet own-call --fault goes with --choice, --choice-form or --choice-last" in capsys.readouterr().err
    assert main([*argv, "--long"]) == 1                              # drawn in the later layout alone
    assert "question with a long label is drawn in the layout 2.1.346 alone" in capsys.readouterr().err
    assert row_of(cfg) is None
    assert main([*argv, "--long", "--layout", LATER]) == 0
    assert capsys.readouterr().out == "dev-approve: a question with a long label is open (layout: 2.1.346)\n"
    assert claudebox.read_box(drawn(cfg)).rows[0].whole is False
    keys(cfg, "Enter")
    until_idle(cfg)
    assert main([*argv, "--choice-last", "--layout", LATER]) == 0
    assert capsys.readouterr().out == ("dev-approve: a form whose last step has boxes is open "
                                       "(layout: 2.1.346)\n")
    assert tabs_of(cfg).headers == (("Banner", False), ("Notes", False))
    assert main([*argv, "--end"]) == 0 and row_of(cfg) is None
    assert main([*argv, "--choice-last", "--fault", "dark"]) == 0
    assert capsys.readouterr().out.endswith("a form whose last step has boxes is open (fault: dark)\n")
    assert main([*argv, "--end"]) == 0 and row_of(cfg) is None
