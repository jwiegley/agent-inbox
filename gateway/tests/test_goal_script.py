"""A dialog that a `codemode` script opened (C8.29; CC-161): the session's record shows the script's call and no
call of the tool that asks, so the dialog is no question that the gateway can tie to its call; it is said by
Health, and never silent.

What a real Pi does is held by `fixtures/goal_script_dialog.json`: a script cannot reach `ask_user` at all, since
pi-ask-user registers it for the model alone, and Pi answers such a script at once; pi-goal-x's tools it can
reach, and then the tool's own dialog stands under a `codemode` call."""
import json
import logging
from pathlib import Path

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import goalbox, questbox, tasksbox
from agent_inbox.readers import pinative
from agent_inbox.readers.goaldialogs import SCRIPT_TOOL, TASKS_CALL, on_screen
from agent_inbox.readers.pinative import DIALOG_UNREAD, DIALOG_UNREAD_AFTER_S, PiNative, Reading
from agent_inbox.store import open_items
from tests.fakes import FakeSources
from tests.goalpanes import TASKS, TASKS_KEYS, GoalPane, screen, tasks
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID
from tests.wardenboxes import call, ran

FIXTURES = Path(__file__).parent / "fixtures"
CAPTURED = json.loads((FIXTURES / "goal_script_dialog.json").read_text())
CODE = 'const r = await tools.set_goal_tasks({tasks: [{id: "t1", title: "Write the index page"}]});\nreturn r;'
UNFIT = pinative.unknown("screen-unfit")


def script(call_id="k1", code=CODE):
    return {"type": "toolCall", "id": call_id, "name": "codemode", "arguments": {"code": code}}


def waiting(*blocks):
    return Reading("none", waiting=tuple((block["id"], block["name"], block["arguments"]) for block in blocks),
                   waiting_at=1796004600.0)


def said(result):
    return "".join(block.get("text", "") for block in result["message"]["content"])


def lines(entries):
    return [json.dumps(entry).encode() for entry in entries]


# What a real Pi writes.

def test_the_captured_record_shows_the_scripts_call_waiting_and_no_call_of_the_tool_that_asks():
    reading = pinative.judge(lines(CAPTURED["waiting"]), whole=False)
    assert reading.state == "none" and [(tool, sorted(arguments)) for _, tool, arguments in reading.waiting] == [
        (SCRIPT_TOOL, ["code"])]
    assert "tools.set_goal_tasks(" in reading.waiting[0][2]["code"]
    assert isinstance(tasksbox.read(CAPTURED["screen"]), tasksbox.Box)        # and the tool's own dialog stands
    after = pinative.judge(lines([*CAPTURED["waiting"], *CAPTURED["after"]]), whole=False)
    assert after.state == "none" and after.waiting == ()
    assert said(CAPTURED["after"][0]).endswith("Task list kept unchanged.")


def test_a_script_cannot_reach_ask_user_and_pi_answers_it_at_once():
    call_entry, result = CAPTURED["ask_user"]
    assert "tools.ask_user(" in call_entry["message"]["content"][0]["arguments"]["code"]
    assert result["message"]["isError"] is True
    assert "tools.ask_user does not exist" in said(result)
    reading = pinative.judge(lines(CAPTURED["ask_user"]), whole=False)
    assert reading.state in ("none", "unknown") and reading.waiting == ()     # nothing waits on anybody


# The look.

def test_the_captured_dialog_under_the_scripts_call_is_no_question_and_is_named_script():
    reading = pinative.judge(lines(CAPTURED["waiting"]), whole=False)
    assert on_screen(reading, CAPTURED["screen"]) == (UNFIT, "script")


@pytest.mark.parametrize("name", ["tasks-open", "tasks-down", "one-open", "many-open", "many-q3", "bare-open",
                                  "many-q2-editor", "many-submit", "many-submit-unanswered"])
def test_either_dialog_whole_under_a_scripts_call_is_named_script(name):
    assert on_screen(waiting(script()), screen(name)) == (UNFIT, "script")
    assert on_screen(waiting(call("c1"), script()), screen(name)) == (UNFIT, "script")


def test_a_goal_drafts_dialog_under_a_scripts_call_is_named_script_too():
    drafts = json.loads((FIXTURES / "goal_draft.json").read_text())["screens"]
    whole = [drawn for drawn in drafts.values() if goalbox.read_box(drawn) is not None]
    assert len(whole) > 5 and all(on_screen(waiting(script()), drawn) == (UNFIT, "script") for drawn in whole)
    assert all(on_screen(waiting(call("c1")), drawn) == (None, "no-dialog") for drawn in whole)


@pytest.mark.parametrize("name", ["fresh", "cancelled", "tasks-escaped", "no-draft"])
def test_a_script_at_work_with_no_dialog_says_nothing(name):
    assert on_screen(waiting(script()), screen(name)) == (None, "no-dialog")


def test_a_part_of_a_dialog_under_a_script_is_no_alarm():
    """A script's own output can draw a border or a rule: only a dialog whole is said."""
    cut = [line[:70] for line in screen("tasks-open")]
    assert tasksbox.read(cut) is None or isinstance(tasksbox.read(cut), str)
    assert on_screen(waiting(script()), cut) == (None, "no-dialog")
    hintless = [line for line in screen("many-open") if line != questbox.HINT_MANY]
    assert questbox.read(hintless) == "hint" and on_screen(waiting(script()), hintless) == (None, "no-dialog")
    half = [line if "\u250c" in line else line[:70] for line in screen("tasks-open")]
    assert tasksbox.read(half) == "frame" and on_screen(waiting(script()), half) == (None, "no-dialog")


def test_a_task_list_beside_a_script_is_the_scripts_whatever_a_call_of_the_tool_itself_says():
    """Turned by the review of CC-171 (2026-12-08): until then a call of the tool itself beside a script was
    still that call's question. On a real Pi the script's dialog stands while a direct call of the same message
    waits too, where the script's call is the first; so the task list's dialog is tied to no call there."""
    for blocks in ((script(), tasks("s1")), (tasks("s1"), script()), (script(), tasks("s1", TASKS[:2]))):
        assert on_screen(waiting(*blocks), screen("tasks-open")) == (UNFIT, "script")
    reading, cause = on_screen(waiting(tasks("s1")), screen("tasks-open"))    # and with no script, that call's
    assert cause is None and reading.asked.call_id == TASKS_CALL + "s1"


def test_no_other_tools_call_makes_these_dialogs_anything():
    for name in ("tasks-open", "one-open", "many-submit"):
        assert on_screen(waiting(call("c1")), screen(name)) == (None, "no-dialog")
        assert on_screen(waiting(call("c1", name="codemode_helper", code=CODE)), screen(name)) == (None, "no-dialog")


# The background reader, and Health.

def made(tmp_path, at="tasks-open"):
    ctx = make_ctx(tmp_path / "state")
    pane = GoalPane(tmp_path / "pi", script(), TASKS_KEYS, at, draft=False)
    ctx.catalog = Catalog(PI)
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return ctx, pane


def read(ctx, rounds=1):
    async def go():
        from agent_inbox.readers import wardenscreen
        for _ in range(rounds):
            await ctx.pinative.refresh_local()
        wardenscreen.stop(ctx.pinative)
    run(go())
    return ctx.pinative.readings()[SID][0]


def test_a_dialog_that_a_script_opened_makes_no_item_and_reaches_health_and_the_log_names_no_word(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path)
    assert read(ctx, 2) == UNFIT
    run(ctx.engine.tick())
    assert open_items(ctx.db) == [] and ctx.pinative.unread_sessions(ctx.clock.now()) == []
    ctx.clock.advance(DIALOG_UNREAD_AFTER_S)
    read(ctx)
    assert [(one["session_id"], one["cause"]) for one in ctx.pinative.unread_sessions(ctx.clock.now())] == [
        (SID, DIALOG_UNREAD)]
    logged = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [(line["event"], line["session"], line["cause"]) for line in logged
            if line["event"] == "pinative.warden_unseen"] == [("pinative.warden_unseen", SID, "script")]
    assert "set_goal_tasks" not in caplog.text and "index page" not in caplog.text
    pane.at = None                                                            # answered at the terminal
    pane.entries.append(ran("k1", "codemode", "Script completed\nOutput:\nTask list kept unchanged."))
    pane.save()
    assert read(ctx).state == "none" and ctx.pinative.unread_sessions(ctx.clock.now()) == []


def test_a_script_that_merely_runs_is_never_healths_matter(tmp_path):
    ctx, pane = made(tmp_path, at=None)
    assert read(ctx, 2).state == "none"
    ctx.clock.advance(10 * DIALOG_UNREAD_AFTER_S)
    assert read(ctx).state == "none" and ctx.pinative.unread_sessions(ctx.clock.now()) == []
