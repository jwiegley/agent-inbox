"""What Claude Code 2.1.351 writes to a session's transcript when its `AskUserQuestion` dialog ends, and that the
gateway reads it as it read 2.1.346's (the contracts' C8.14, C8.16, C8.20 and CC-207): the results of the scratch
session whose dialogs `fixtures/claude_dialog_351.json` holds, taken out of its own transcript on 2026-12-17 with
made-up words (`fixtures/claude_results_351.json`).

That session was a Code Mode session, as John's on hera are (C8.20): every call was made from a script. So each
case holds the script (`code`), the script's own result (`dispatched`, which says `asyncDispatched`), and the
virtual `AskUserQuestion` pair that the transcript gained when the dialog ended: the call's id and input, and
its result's `content`, `is_error` and `toolUseResult`. The captures of 2.1.346 were of calls that the model made
itself (`fixtures/claude_results_346.json`); what a dialog's end left is the same in both, the words of a
result's `content` apart: an answered virtual call's is empty, and its answers stand in the line's
`toolUseResult` alone, which is where the gateway reads them.

Ten were answered, each keyed as its `note` says; two were dismissed by Escape and one by Enter on the review's
`Cancel`; and one, with previews, was refused by the tool before any dialog was drawn."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors.claudebox import asked_on, fits, read_box
from agent_inbox.readers import claudenative
from agent_inbox.readers.claudenative import Dispatch
from tests import test_claudebox_346 as earlier
from tests import test_claudebox_351 as screens
from tests.test_claudenative import AT, CLAUDE_ID, asst, judged, lines, poll, prompt, repl

FIXTURES = Path(__file__).parent / "fixtures"
RESULTS = json.loads((FIXTURES / "claude_results_351.json").read_text())
BEFORE = json.loads((FIXTURES / "claude_results_346.json").read_text())  # those of 2.1.346
KINDS = ("answered", "rejected_by_esc", "rejected_by_cancel", "refused_previews")
ANSWERED = RESULTS["answered"]
DECLINED = [*RESULTS["rejected_by_esc"], *RESULTS["rejected_by_cancel"]]
REFUSED = RESULTS["refused_previews"][0]
SCRIPT = "toolu_r"  # the id that the script's call goes by here
AT_SECONDS = 1796004600.0  # AT, as the reader takes a line's time


def dispatched(case: dict) -> dict:
    """The line of the script's own result, as the capture has it: its `toolUseResult` with the copy of the code."""
    return {"parentUuid": "p", "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID, "uuid": "u",
            "timestamp": AT, "toolUseResult": {"code": case["code"], **case["dispatched"]["toolUseResult"]},
            "message": {"role": "user", "content": [{
                "tool_use_id": SCRIPT, "type": "tool_result", "content": case["dispatched"]["content"],
                "is_error": case["dispatched"]["is_error"]}]}}


def asking(case: dict) -> list[dict]:
    """The transcript while the script's dialog is open: a prompt, the script's call, a `Poll`, the dispatch."""
    return [prompt(), repl(SCRIPT, case["code"]), poll(), dispatched(case)]


def ended(case: dict) -> list[dict]:
    """The virtual pair that the transcript gained when the dialog ended: the call, and its result, which holds
    a `toolUseResult` only where the capture has one."""
    called = asst({"type": "tool_use", "id": case["call_id"], "name": "AskUserQuestion",
                   "input": case["tool_input"]}, "msg_v", stop="stop_sequence", isVirtual=True)
    came = {"parentUuid": "p", "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID, "uuid": "u",
            "timestamp": AT, "isVirtual": True,
            "message": {"role": "user", "content": [{
                "type": "tool_result", "tool_use_id": case["call_id"], "content": case["content"],
                "is_error": case["is_error"]}]}}
    if case["toolUseResult"] is not None:
        came["toolUseResult"] = case["toolUseResult"]
    return [called, came]


def questions(case: dict) -> tuple:
    """The call's questions as the reader reads them of the virtual call's line."""
    calls = [json.loads(line) for line in lines(*ended(case))]
    return next(asked for entry in calls if entry.get("type") == "assistant"
                for call_id, asked in claudenative._asked(entry, entry["message"]["content"]).items()
                if call_id == case["call_id"]).questions


def test_the_captures_are_of_2_1_351_and_hold_the_four_ways_a_dialog_ended():
    assert [len(RESULTS[kind]) for kind in KINDS] == [10, 2, 1, 1]
    cases = [case for kind in KINDS for case in RESULTS[kind]]
    assert {case["version"] for case in cases} == {"2.1.351"} and all(case["note"] for case in cases)
    for case in cases:                                               # each was a script's, dispatched to run beside
        assert claudenative.REPL_ASK in case["code"] and case["call_id"].startswith("repl_")
        made = case["dispatched"]
        assert made["toolUseResult"]["asyncDispatched"] is True and made["is_error"] is False
        assert made["content"] == made["toolUseResult"]["result"] == f"(dispatched #{made['toolUseResult']['evalId']})"
    for case in ANSWERED:
        assert case["is_error"] is False and case["content"] == ""  # the answers are the line's `toolUseResult`'s
        assert set(case["toolUseResult"]) == {"questions", "answers", "annotations"}
        assert case["toolUseResult"]["annotations"] == {}
        asked = case["tool_input"]["questions"]
        assert list(case["toolUseResult"]["answers"]) == [one["question"] for one in asked]
        assert sorted(case["toolUseResult"]["questions"], key=str) == sorted(asked, key=str)
    for case in (*DECLINED, REFUSED):
        assert case["is_error"] is True and case["toolUseResult"] is None


def test_what_a_dialogs_end_left_is_what_2_1_346_left_the_words_of_an_answered_result_apart():
    # The three answers of boxes, keyed as the three of 2.1.346 were: the same `toolUseResult`, to the letter
    for now, then in zip(ANSWERED[:3], BEFORE["answered"]):
        assert now["toolUseResult"] == then["toolUseResult"]
    assert ANSWERED[0]["tool_input"] == BEFORE["answered"][0]["tool_input"]
    assert [next(iter(case["toolUseResult"]["answers"].values())) for case in ANSWERED[:3]] == [
        "Footer, Header", "Footer, Sidebar, Header", "Sidebar, Header"]
    said = BEFORE["answered"][0]["content"]                          # a call that the model made itself says so,
    assert said.startswith("Your questions have been answered:") and ANSWERED[0]["content"] == ""   # a virtual not
    dismissed, refused = BEFORE["rejected_by_esc"][0], BEFORE["refused_previews"][0]
    assert {case["content"] for case in DECLINED} == {dismissed["content"]}    # by Escape and by `Cancel` alike
    assert RESULTS["rejected_by_esc"][0]["tool_input"] == dismissed["tool_input"]
    assert (REFUSED["content"], REFUSED["tool_input"]) == (refused["content"], refused["tool_input"])


@pytest.mark.parametrize("at", range(len(ANSWERED)))
def test_an_answered_dialog_of_a_script_is_read_as_a_dispatch_and_its_answer_as_the_virtual_result(at):
    case = ANSWERED[at]
    open_ = judged(*asking(case))
    assert open_.state == "none" and open_.asked is None             # no call of its own: the screen's to say
    assert open_.dispatch == Dispatch(SCRIPT, AT_SECONDS, case["code"], 0)
    record = [*asking(case), *ended(case)]
    after = judged(*record)
    assert after.state == "none" and after.dispatch == Dispatch(SCRIPT, AT_SECONDS, case["code"], 1)
    assert claudenative.virtual_answers(lines(*record), SCRIPT) == [case["toolUseResult"]]
    assert claudenative.result_of(lines(*record), case["call_id"]) == {
        "answers": case["toolUseResult"]["answers"], "error": False}
    # the script's code is the second witness of every word that its dialog drew (C8.20)
    assert all(claudenative.witnessed(case["code"], question) for question in questions(case))


def test_the_boxes_are_joined_in_the_order_of_their_ticking_in_a_form_too():
    parts = earlier.PARTS
    labels = [label for label, _ in parts.options]

    def joined(*numbers: int) -> str:
        return claudenative.joined(labels[number - 1] for number in numbers)
    answers = [case["toolUseResult"]["answers"].get(parts.question) for case in ANSWERED]
    assert answers == [joined(2, 1), joined(2, 3, 1), joined(3, 1), None, None, None, joined(2), None, joined(3),
                       joined(2, 1)]
    assert "form at 120 columns" in ANSWERED[9]["note"] and "Footer by its digit 2, Header by Space" in \
        ANSWERED[9]["note"]
    # words typed into the typed answer's row are the answer as they were typed, one that wraps among them
    assert ANSWERED[4]["toolUseResult"]["answers"] == {earlier.WAY.question: earlier.LONG}
    assert ANSWERED[6]["toolUseResult"]["answers"][earlier.SIZE.question] == "hello world"
    assert ANSWERED[5]["toolUseResult"]["answers"] == {
        earlier.COLOR.question: "Red", earlier.SIZE.question: "Small", earlier.SHAPE.question: "Circle"}


def test_the_dialog_read_from_the_screen_alone_is_the_question_that_its_script_asked():
    case = ANSWERED[3]                                               # the dialog of the capture `single-long`
    (asked,) = questions(case)
    assert asked == earlier.PLAN
    box = read_box(screens.screen("single-long"))
    assert asked_on(box) == asked and fits(box, asked) is None       # as a reader with no call reads it
    assert claudenative.witnessed(case["code"], asked_on(box))       # and the script's code holds its words
    other = ANSWERED[0]["code"]
    assert not claudenative.witnessed(other, asked_on(box))          # which another script's does not


@pytest.mark.parametrize("at", range(len(DECLINED)))
def test_a_dialog_dismissed_by_escape_or_by_cancel_is_a_result_that_answers_nothing(at):
    case = DECLINED[at]
    record = [*asking(case), *ended(case)]
    after = judged(*record)
    assert after.state == "none" and after.dispatch == Dispatch(SCRIPT, AT_SECONDS, case["code"], 0)
    assert claudenative.virtual_answers(lines(*record), SCRIPT) == []
    assert claudenative.result_of(lines(*record), case["call_id"]) == {"answers": None, "error": True}
    assert case["content"].startswith("The user doesn't want to proceed with this tool use.")


def test_a_call_with_previews_is_refused_in_its_record_and_counts_as_no_answer():
    assert REFUSED["content"].startswith("InputValidationError: Only an option's label and description are shown")
    (asked,) = questions(REFUSED)
    assert asked.previews == ("```\nx = 1\n```", "```\nlet value = 1\nvalue += 1\nreturn value\n```")
    record = [*asking(REFUSED), *ended(REFUSED)]
    assert judged(*record).dispatch == Dispatch(SCRIPT, AT_SECONDS, REFUSED["code"], 0)
    assert claudenative.virtual_answers(lines(*record), SCRIPT) == []
    assert claudenative.result_of(lines(*record), REFUSED["call_id"]) == {"answers": None, "error": True}
