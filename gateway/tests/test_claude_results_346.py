"""What Claude Code 2.1.346 writes to a session's transcript when its `AskUserQuestion` call ends, and that the
gateway's confirmation of an answer reads it (the contracts' C8.16, step 5, and "A question that takes several
options", step 9; the audit's F8): the call's input, its `tool_result` and the line's own `toolUseResult`, as they
stand in the transcripts of the scratch sessions whose dialogs `fixtures/claude_dialog_346.json` holds, taken out of
them on 2026-12-16 with made-up words (`fixtures/claude_results_346.json`): a question of boxes answered, a dialog
dismissed by Escape, and a call with previews that the tool refused. The transcript's lines here are built of
those three fields, as Claude Code writes a call's line and its result's."""
import json
from pathlib import Path

import pytest

from agent_inbox.devfleet import choicepanes, panes
from agent_inbox.executors import claudebox, native, nativechecks, nativeform
from agent_inbox.executors.pibox import squeezed
from agent_inbox.formsteps import Progress
from agent_inbox.readers import claudenative
from tests import test_choice_answer, test_claude_answer_346
from tests.test_claudenative import AT, CLAUDE_ID, ask, asst, judged, lines, prompt
from tests.test_native_answer import receipt

pytestmark = pytest.mark.usefixtures("no_waits")
RESULTS = json.loads((Path(__file__).parent / "fixtures" / "claude_results_346.json").read_text())
ANSWERED, DISMISSED, REFUSED = RESULTS["answered"][0], RESULTS["rejected_by_esc"][0], RESULTS["refused_previews"][0]
CALL = "toolu_q"


def called(case: dict) -> dict:
    """The assistant's line of the call, with the input that the capture gives."""
    return asst(ask(CALL, case["tool_input"]["questions"]), "msg_q", stop="tool_use")


def came(case: dict, *, null: bool = False) -> dict:
    """The user's line of the call's result: the `tool_result` block with the capture's content and, where it
    has one, its `is_error`; and beside the message the line's `toolUseResult`, where the capture has one, or with
    `null` also where it has none, as a null."""
    block = {"tool_use_id": CALL, "type": "tool_result", "content": case["content"]}
    if case["is_error"] is not None:
        block["is_error"] = case["is_error"]
    entry = {"parentUuid": "p", "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID, "uuid": "u",
             "timestamp": AT, "message": {"role": "user", "content": [block]}}
    if case["toolUseResult"] is not None or null:
        entry["toolUseResult"] = case["toolUseResult"]
    return entry


def asked_of(case: dict) -> claudenative.Asked:
    """The call as the reader reads it of a transcript that holds it pending."""
    reading = judged(prompt(), called(case))
    assert reading.state == "pending" and reading.asked.call_id == CALL
    return reading.asked


def test_the_captures_are_of_2_1_346_and_hold_the_three_ways_a_call_ended():
    assert {case["version"] for cases in (RESULTS["answered"], RESULTS["rejected_by_esc"],
                                          RESULTS["refused_previews"]) for case in cases} == {"2.1.346"}
    assert [len(RESULTS[kind]) for kind in ("answered", "rejected_by_esc", "refused_previews")] == [1, 1, 1]
    question = ANSWERED["tool_input"]["questions"][0]["question"]
    assert ANSWERED["content"] == (f'Your questions have been answered: "{question}"="Footer, Header". You can now '
                                   "continue with these answers in mind.")
    assert ANSWERED["is_error"] is None and set(ANSWERED["toolUseResult"]) == {"questions", "answers", "annotations"}
    assert ANSWERED["toolUseResult"]["answers"] == {question: "Footer, Header"}
    assert ANSWERED["toolUseResult"]["annotations"] == {}
    # the result's questions are the call's own, its keys in another order
    assert ANSWERED["toolUseResult"]["questions"] == ANSWERED["tool_input"]["questions"]
    assert (DISMISSED["is_error"], DISMISSED["toolUseResult"]) == (True, None)
    assert DISMISSED["content"].startswith("The user doesn't want to proceed with this tool use.")
    assert (REFUSED["is_error"], REFUSED["toolUseResult"]) == (True, None)
    assert REFUSED["content"].startswith("InputValidationError: Only an option's label and description are shown "
                                         "here, not previews.")


def test_the_answer_of_boxes_is_read_and_confirms_exactly_the_labels_in_the_order_of_their_ticking():
    asked = asked_of(ANSWERED)
    (parts,) = asked.questions
    assert parts.multiple and [label for label, _ in parts.options] == ["Header", "Footer", "Sidebar"]
    record = lines(prompt(), called(ANSWERED), came(ANSWERED))
    assert claudenative.result_of(record, CALL) == {"answers": {parts.question: "Footer, Header"}, "error": False}
    assert judged(prompt(), called(ANSWERED), came(ANSWERED)).state == "none"   # pending no more
    # Footer was ticked first, by its digit, and Header after it, by Space on its row: the result joins the labels
    # in the order of the ticking, not in the options'. The confirmation takes that string and no other.
    assert nativechecks._said(record, asked, "Footer, Header") is True
    assert nativechecks._said(record, asked, "Header, Footer") is False
    assert nativechecks._said(record, asked, "Footer") is False
    assert nativechecks._said(lines(prompt(), called(ANSWERED)), asked, "Footer, Header") is None   # no result yet
    # What the gateway holds an answer to is the labels of the boxes joined in the order in which IT ticks them
    # (`nativechecks.send_choices`: each digit in the answer's order, and `claudebox.joined` in the same), so its
    # own ticking of 2 and then 1 is confirmed by this result, and of 1 and then 2 by the other string.
    labels = [label for label, _ in parts.options]
    assert claudebox.joined(labels[number - 1] for number in (2, 1)) == "Footer, Header"
    assert claudebox.joined(labels[number - 1] for number in (1, 2)) == "Header, Footer"
    # and a review that showed these boxes ticked in that order is read with that order
    assert claudebox.joined_of(squeezed("Footer, Header"), parts) == "Footer, Header"
    # The fixture fleet's dialog joins as the real one did, by the same keys: `2`, and Space on row 1
    dialog = choicepanes.Dialog(ANSWERED["tool_input"]["questions"], 108, panes.LAYOUT_346)
    for key in ("2", "Space", "Down", "Down", "Down", "Down", "Enter"):
        dialog.key(key)
    assert dialog.done == "submitted" and dialog.answers == ANSWERED["toolUseResult"]["answers"]


def test_a_result_that_joins_the_labels_otherwise_than_the_gateway_ticked_them_confirms_nothing(tmp_path, monkeypatch):
    # The executor's whole path over the capture's own call, in the fixture fleet's later dialog: it ticks 1 and
    # then 2, and the dialog's result, which joins in that order, confirms it.
    monkeypatch.setattr(test_choice_answer, "Boxes", test_claude_answer_346.Boxes)
    questions = tuple(ANSWERED["tool_input"]["questions"])
    asks = questions[0]["question"]
    ctx, pane, item = test_choice_answer.made(tmp_path / "own", questions=questions)
    assert test_choice_answer.through(ctx, "1", "2") == 202
    assert pane.keys == ["1", "2", "Down", "Down", "Down", "Down", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {asks: "Header, Footer"}
    # Had the dialog written the capture's result instead, the labels in the other order, as for boxes ticked the
    # other way about at the terminal, the answer is not confirmed: `uncertain`, and nothing more is sent.
    ctx, pane, item = test_choice_answer.made(tmp_path / "other", questions=questions)
    pane.written = lambda answers: [came(ANSWERED)]
    assert test_choice_answer.check(ctx, item, "1", "2")[0] == 202
    assert pane.keys == ["1", "2", "Down", "Down", "Down", "Down", "Enter"] and receipt(ctx)["state"] == "uncertain"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {asks: "Footer, Header"}


@pytest.mark.parametrize("null", [False, True])
def test_a_dialog_dismissed_by_escape_is_a_result_that_answers_nothing(null):
    asked = asked_of(DISMISSED)
    (plan,) = asked.questions
    assert plan.question.count("\n\n") == 1 and not plan.multiple    # the call of `paragraphs-long-label`
    record = lines(prompt(), called(DISMISSED), came(DISMISSED, null=null))
    assert claudenative.result_of(record, CALL) == {"answers": None, "error": True}
    assert judged(prompt(), called(DISMISSED), came(DISMISSED, null=null)).state == "none"   # the call is over
    # no answer of the gateway's is confirmed by it, an option's, his own words' or a form's
    assert native._claude_said(record, asked, 1) is False and native._claude_said(record, asked, 2) is False
    assert nativeform._claude_said(record, asked, Progress(2, (plan.options[0][0],))) is False


def test_a_call_with_previews_is_refused_in_its_record_and_is_never_pending_with_a_later_dialog_to_answer():
    # The call as it would be read before its result: its options' previews are kept, and no dialog drawn
    # without them is its dialog (`claudebox.fits`), in the later layout as in the earlier.
    asked = asked_of(REFUSED)
    (style,) = asked.questions
    assert style.previews == ("```\nx = 1\n```", "```\nlet value = 1\nvalue += 1\nreturn value\n```")
    drawn = test_claude_answer_346.dialog_346(style.question, style.header, list(style.options), width=108)
    box = claudebox.read_box(drawn)
    assert box is not None and box.preview is False and claudebox.fits(box, style) == "options"
    assert native._claude_read(drawn, asked) == "options"            # the word that a stopped answer's line would say
    # But the tool's refusal is the call's result, written at once: the call is not pending, and nothing asks
    record = lines(prompt(), called(REFUSED), came(REFUSED))
    assert claudenative.result_of(record, CALL) == {"answers": None, "error": True}
    assert judged(prompt(), called(REFUSED), came(REFUSED)).state == "none"
    assert native._claude_said(record, asked, 1) is False
