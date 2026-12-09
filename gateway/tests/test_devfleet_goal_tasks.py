"""The fixture fleet's task-list review, on its goal session dev-goal (`devfleet.fleet.goal_tasks`; CC-176's
fixture): a Pi session stopped in the review that pi-goal-x's `set_goal_tasks` shows a page at a time, with its
record where the development gateway's own reader of Pi sessions looks and its pane drawn as the installed
build's pages were captured (`fixtures/goal_tasks_paged.json`). So the development gateway reads the review
itself, makes its one item, and its Confirm turns the pages in the pane, as it does a real session's (C8.29):
three pages; with `--long` eighteen, over the goal's own tasks with their progress; with `--differs-at`, a page
that is not as the record says, at which the walk stops; and with `--slow`, pages drawn late enough to watch."""
import dataclasses
import json
import os
import subprocess
import time

import pytest

from agent_inbox.cli import main
from agent_inbox.devfleet import fleet, panes, talkback
from agent_inbox.executors import native, nativegoalask, tasksbox
from agent_inbox.executors.tasksbox import Box
from agent_inbox.launch import development_env
from agent_inbox.readers import goaldialogs, goaltasks, pinative
from agent_inbox.readers.goaldialogs import PAGE_CALL, TASKS_CALL, ReviewAsked, TasksAsked
from agent_inbox.shape import goalask
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_items
from tests.goalpanes import OWN, TASKS, THIRTY, paged, paged_recorded
from tests.helpers import enrol, run, until_sync
from tests.test_devfleet import decoy_tmux, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_devfleet_goal_draft import gateway_over, native_run_text, tick
from tests.test_native_answer import answer, receipt, records

TITLE = "dev-goal"
KEPT, SET = "Task list kept unchanged.", "Task list set and confirmed. 3 tasks."


# The review, its pages and its box as the pane makes them, with no tmux.

def test_the_panes_words_are_the_dialogs_own_as_the_gateways_reader_holds_them():
    assert panes.TASKS_TOOL == goaltasks.TASKS_TOOL and panes.TASKS_TITLE == tasksbox.TITLE
    assert panes.TASKS_ROWS == ((tasksbox.NEXT, tasksbox.NEXT_DESCRIPTION),
                                (tasksbox.ROWS[0], tasksbox.DESCRIPTIONS[0]),
                                (tasksbox.ROWS[1], tasksbox.DESCRIPTIONS[1]))
    assert panes.TASKS_POINTER == tasksbox.POINTER and panes.TASKS_HINT.startswith(tasksbox.KEYS)
    assert (panes.TASKS_WRAP, panes.TASKS_PAGE) == (goaldialogs.PAGE_WIDTH, goaldialogs.PAGE_LINES)
    assert panes.TASKS_KEPT == nativegoalask.KEPT and panes.TASKS_SET.startswith(nativegoalask.SET)
    assert panes.TASKS_FOCUS == "pi-goal-focus" and panes.TASKS_SLOW_S < native.SETTLE_S * (native.LOOKS_MOST - 1)


def told(own, gate):
    """The goal's own tasks as the gateway's reader renders a `taskList` of them."""
    return goaltasks.GoalTasks("g", *goaltasks.own_lines(None if own is None else {"tasks": own,
                                                                                 "blockCompletion": gate}))


@pytest.mark.parametrize("own, gate, arguments, pages", [
    (None, False, {"tasks": TASKS, "change_summary": "First plan"}, 3),
    (None, False, {"tasks": TASKS, "block_completion": True}, 3),
    (OWN, True, {"tasks": THIRTY, "change_summary": "A long plan"}, 18),
    (OWN, True, {"tasks": TASKS, "block_completion": False}, 4),
    (None, False, fleet.GOAL_TASKS[False], 3),
    (fleet.GOAL_OWN, False, fleet.GOAL_TASKS[True], 18),
], ids=["first", "gated", "long", "ungated", "the fixture's", "the fixture's long"])
def test_the_review_and_its_pages_are_what_the_gateways_reader_makes_of_the_same_goal_and_call(own, gate, arguments,
                                                                                               pages):
    lines = panes.tasks_review(own or [], gate, arguments)
    assert lines == goaldialogs.review_lines(told(own, gate), arguments)
    assert panes.tasks_pages(lines) == goaldialogs.pages_of(lines) and len(panes.tasks_pages(lines)) == pages
    assert all(line.isascii() for line in lines)                             # a column is a character here


def boxed(lines):
    """The dialog's own lines of a captured screen: from its top border to its bottom, between its two sides."""
    top = next(at for at, line in enumerate(lines) if tasksbox.TOP.search(line))
    left = lines[top].index("\u250c")
    end = next(at for at, line in enumerate(lines) if at > top and line[left:left + 1] == "\u2514")
    return left, [line[left:left + panes.TASKS_INNER + 2] for line in lines[top:end + 1]]


@pytest.mark.parametrize("name, own, gate, arguments, page, pointer", [
    ("first-1", None, False, {"tasks": TASKS}, 1, 1), ("first-1-down", None, False, {"tasks": TASKS}, 1, 2),
    ("first-2", None, False, {"tasks": TASKS}, 2, 1), ("first-3", None, False, {"tasks": TASKS}, 3, 1),
    ("first-3-down", None, False, {"tasks": TASKS}, 3, 2),
    ("gated-1", None, False, {"tasks": TASKS, "block_completion": True}, 1, 1),
    ("gated-3", None, False, {"tasks": TASKS, "block_completion": True}, 3, 1),
    ("long-1", OWN, True, {"tasks": THIRTY}, 1, 1), ("long-2", OWN, True, {"tasks": THIRTY}, 2, 1),
    ("long-3", OWN, True, {"tasks": THIRTY}, 3, 1), ("long-5", OWN, True, {"tasks": THIRTY}, 5, 1),
    ("long-17", OWN, True, {"tasks": THIRTY}, 17, 1), ("long-18", OWN, True, {"tasks": THIRTY}, 18, 1),
])
def test_the_drawn_box_is_the_captured_one_line_for_line(name, own, gate, arguments, page, pointer):
    pages = panes.tasks_pages(panes.tasks_review(own or [], gate, arguments))
    left, captured = boxed(paged(name))
    assert left == panes.TASKS_LEFT
    assert panes.tasks_box(page, len(pages), pages[page - 1], pointer) == captured


def test_the_gateways_reader_reads_the_drawn_pane_and_none_once_the_dialog_is_gone():
    pages = panes.tasks_pages(panes.tasks_review(fleet.GOAL_OWN, False, fleet.GOAL_TASKS[True]))
    for page in (1, 2, 17, 18):
        for pointer in (1, 2):
            drawn = panes.tasks_screen(page, len(pages), pages[page - 1], pointer).split("\n")
            body = tuple(line.rstrip() for line in pages[page - 1])          # a line's last space, no screen shows
            assert tasksbox.read(drawn) == Box(pointer, body, 0, False, page, 18), (page, pointer)
            assert all(len(line) <= panes.PANE_WIDTH for line in drawn) and len(drawn) <= 40
    assert tasksbox.read(panes.goal_closed("anything").split("\n")) is None


def test_the_results_are_the_tools_own_words_and_carry_the_goal_as_the_tool_left_it():
    confirmed = next(one["message"] for one in paged_recorded("gated-confirmed")
                     if (one.get("message") or {}).get("toolName") == "set_goal_tasks"
                     and (one.get("message") or {}).get("role") == "toolResult")
    gated = {"tasks": TASKS, "block_completion": True}
    text, goal = panes.tasks_result({"id": "g1"}, gated, True)
    assert text == confirmed["content"][0]["text"] == SET + " (blockCompletion enabled)"
    listed = dict(confirmed["details"]["goal"]["taskList"])
    del listed["proposedAt"]
    assert goal["taskList"] == listed and goal["id"] == "g1"
    kept = {"id": "g1", "taskList": {"tasks": OWN, "blockCompletion": True}}
    assert panes.tasks_result(kept, gated, False) == (KEPT, kept)             # kept: the goal as it was
    text, goal = panes.tasks_result(kept, {"tasks": TASKS}, True)             # no word of the gate: the goal's own
    assert text == SET + " (blockCompletion enabled)" and goal["taskList"]["blockCompletion"] is True
    assert goal["taskList"]["tasks"][0] == OWN[0]                             # a task that stays keeps its progress
    assert panes.tasks_result({"id": "g1"}, {"tasks": TASKS}, True)[0] == SET
    entry = panes.tasks_entry("tool:1:a", text, goal)["message"]
    assert (entry["toolName"], entry["isError"], entry["details"]) == ("set_goal_tasks", False,
                                                                       {"version": 3, "goal": goal})


def test_the_pane_takes_a_review_for_open_only_while_its_call_has_no_result(tmp_path):
    record, now = tmp_path / "record.jsonl", 1796385811.0
    call = {"type": "toolCall", "id": "tool:1:a", "name": panes.TASKS_TOOL, "arguments": {"tasks": TASKS}}
    asked = [panes.tasks_focus("g1", now), panes.pi_message(now, role="user", content=[{"type": "text", "text": "x"}]),
             panes.pi_message(now, role="assistant", content=[call], stopReason="toolUse")]

    def opened(*entries):
        record.write_text("".join(json.dumps(one) + "\n" for one in ({"type": "session"}, *entries)))
        return panes.open_tasks(record)
    assert opened(*asked) == ("tool:1:a", {"tasks": TASKS}, {"id": "g1"})
    said = panes.tasks_entry("tool:0:u", "t1 complete.", {"id": "g1", "taskList": {"tasks": OWN}},
                             tool="update_goal_task", now=now)
    assert opened(asked[0], said, *asked[1:])[2] == {"id": "g1", "taskList": {"tasks": OWN}}   # the goal's newest word
    assert opened(said, *asked)[2] == {"id": "g1"}                           # a goal made since has none
    assert opened(*asked, panes.tasks_entry("tool:1:a", KEPT, {"id": "g1"}, now=now)) is None   # answered
    assert opened(*asked, panes.tasks_entry("tool:2:b", KEPT, {"id": "g1"}, now=now))[0] == "tool:1:a"
    assert opened(*asked, asked[1]) is None and opened(*asked[:2]) is None    # the session went on; no call
    assert panes.open_goal(record) is None                                   # and a draft's dialog it is none of


def test_a_page_that_differs_shows_one_line_of_the_goals_own_tasks_otherwise_and_nothing_else():
    lines = panes.tasks_review(fleet.GOAL_OWN, False, fleet.GOAL_TASKS[True])
    pages = panes.tasks_pages(lines)
    own = range(*panes.tasks_own(fleet.GOAL_OWN, False))
    assert [at for at, line in enumerate(sum(pages, [])) if at in own][:1] == [2]   # after the gate's two lines
    for page in fleet.GOAL_DIFFERS:
        shown_as = panes.tasks_shown(pages, own, page)
        changed = [(n, at) for n, (was, now) in enumerate(zip(pages, shown_as), 1)
                   for at, (a, b) in enumerate(zip(was, now)) if a != b]
        assert len(changed) == 1 and changed[0][0] == page, page
        assert (page - 1) * panes.TASKS_PAGE + changed[0][1] in own           # a line of the goal's own tasks
        was, now = pages[page - 1][changed[0][1]], shown_as[page - 1][changed[0][1]]
        assert len(was) == len(now) and now.endswith("*") and was[:-1] == now[:-1]
    assert panes.tasks_shown(pages, own, None) == pages
    assert max(fleet.GOAL_DIFFERS) * panes.TASKS_PAGE > max(own) >= (max(fleet.GOAL_DIFFERS) - 1) * panes.TASKS_PAGE


# The session, on the fleet's own tmux server.

def row_of(cfg):
    rows = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
    return next((row for row in rows if row["title"] == TITLE), None)


def keys(cfg, *typed):
    for key in typed:
        subprocess.run(["tmux", "send-keys", "-t", row_of(cfg)["tmux_session"], key],
                       env={**os.environ, **development_env(cfg)}, check=True, timeout=10)


def reading(cfg):
    return pinative.read_local(pinative.roots_of(cfg), fleet.GOAL_DRAFT.id)[0]


def entries(cfg):
    return [json.loads(line) for line in fleet.goal_record(cfg).read_text().splitlines()]


def box(cfg):
    return tasksbox.read(fleet.capture(cfg, TITLE).split("\n"))


def seen(cfg, walked=False):
    """What the gateway's reader makes of the session's record and its pane together; with `walked`, what the
    gateway's own walk does, which has held every page before the one that stands to the same review."""
    found, cause = goaldialogs.on_screen(reading(cfg), fleet.capture(cfg, TITLE).split("\n"), walked=walked)
    return None if found is None else found.asked if cause is None else cause


def results(cfg):
    return [one["message"] for one in entries(cfg) if (one.get("message") or {}).get("role") == "toolResult"
            and one["message"]["toolName"] == "set_goal_tasks"]


def until_answered(cfg):
    until_sync(lambda: not reading(cfg).waiting and box(cfg) is None)


def test_goal_tasks_opens_a_review_that_the_gateways_own_reader_reads_as_one_question(fleet_up):
    cfg = fleet_up
    before = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    assert fleet.goal_tasks(cfg) == 3
    row = row_of(cfg)
    assert (row["tool"], row["status"], row["group"]) == ("pi", "running", "dev-fleet")
    asked = reading(cfg)
    assert asked.state == "none" and [tool for _, tool, _ in asked.waiting] == ["set_goal_tasks"]
    assert asked.tasks is not None and asked.tasks.lines == ()               # a goal just made: no task of its own
    first = panes.tasks_pages(panes.tasks_review([], False, fleet.GOAL_TASKS[False]))[0]
    assert box(cfg) == Box(1, tuple(line.rstrip() for line in first), 0, False, 1, 3)
    review = seen(cfg)
    assert isinstance(review, ReviewAsked) and (review.page, review.pages, review.summary) == (1, 3, "First plan")
    assert shown(cfg, TITLE)["status"] == "running"
    after = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    assert [r for r in after["sessions"] if r["title"] != TITLE] == before["sessions"]
    assert fleet.status(cfg)["sessions"] == 5 and not [q for q in fleet.questions(cfg) if TITLE in q["where"]]
    with pytest.raises(fleet.FleetError, match="review still open"):
        fleet.goal_tasks(cfg)
    with pytest.raises(fleet.FleetError, match="review still open"):
        fleet.goal_draft(cfg)                                                # nor a draft over it


def test_enter_turns_the_pages_and_confirms_on_the_last_and_the_second_row_keeps_on_any(fleet_up):
    cfg = fleet_up
    fleet.goal_tasks(cfg)
    keys(cfg, "Enter")
    until_sync(lambda: getattr(seen(cfg), "page", None) == 2)
    assert box(cfg).pointer == 1 and results(cfg) == []                      # a page's turning writes nothing
    keys(cfg, "Enter")
    until_sync(lambda: getattr(seen(cfg), "page", None) == 3)
    assert seen(cfg).last is True
    keys(cfg, "Enter")
    until_answered(cfg)
    (result,) = results(cfg)
    assert result["content"][0]["text"] == SET and shown(cfg, TITLE)["status"] == "waiting"
    assert [one["id"] for one in result["details"]["goal"]["taskList"]["tasks"]] == ["t1", "t2"]
    assert fleet.goal_tasks(cfg) == 3                                        # and a fresh review follows it
    keys(cfg, "Enter")
    until_sync(lambda: getattr(seen(cfg), "page", None) == 2)
    keys(cfg, "Down")
    until_sync(lambda: box(cfg).pointer == 2)
    keys(cfg, "Down")                                                        # the arrows go round, as the real ones
    until_sync(lambda: box(cfg).pointer == 1)
    keys(cfg, "Up")
    until_sync(lambda: box(cfg).pointer == 2)
    keys(cfg, "Enter")
    until_answered(cfg)
    assert [one["content"][0]["text"] for one in results(cfg)] == [SET, KEPT]
    fleet.goal_tasks(cfg)
    keys(cfg, "Escape")                                                      # never the gateway's key: it keeps
    until_answered(cfg)
    assert results(cfg)[-1]["content"][0]["text"] == KEPT


def test_the_long_review_is_eighteen_pages_over_the_goals_own_tasks_with_their_progress(fleet_up):
    cfg = fleet_up
    assert fleet.goal_tasks(cfg, long=True) == 18
    asked = reading(cfg)
    assert asked.tasks.lines == goaltasks.own_lines({"tasks": fleet.GOAL_OWN})[0] and len(asked.tasks.lines) == 3
    assert any("[complete] evidence:" in line for line in asked.tasks.lines)
    review = seen(cfg)
    assert isinstance(review, ReviewAsked) and (review.page, review.pages) == (1, 18)
    assert review.lines == tuple(panes.tasks_review(fleet.GOAL_OWN, False, fleet.GOAL_TASKS[True]))
    assert pinative.read_local(pinative.roots_of(cfg), fleet.GOAL_DRAFT.id)[0].goal.state == "active"


@pytest.mark.parametrize("page", [1, 2, 3])
def test_a_page_that_differs_is_no_page_of_the_review_and_is_a_page_of_its_own(fleet_up, page):
    cfg = fleet_up
    assert fleet.goal_tasks(cfg, long=True, differs_at=page) == 18
    for at in range(1, page):
        assert isinstance(seen(cfg, walked=True), ReviewAsked)               # every page before it is the review's,
        assert isinstance(seen(cfg), ReviewAsked if at == 1 else TasksAsked)   # and the reader's only at the first
        keys(cfg, "Enter")
        until_sync(lambda: box(cfg).page == at + 1)
    for found in (seen(cfg), seen(cfg, walked=True)):                        # to the reader and to a walk alike
        assert isinstance(found, TasksAsked) and found.call_id.startswith(f"{PAGE_CALL}{page}#")
        assert any(line.endswith("*") for line in found.shown)
    keys(cfg, "Enter")
    until_sync(lambda: box(cfg).page == page + 1)
    assert isinstance(seen(cfg, walked=True), ReviewAsked)                   # the page after it reads as the record
    assert isinstance(seen(cfg), TasksAsked)                                 # says, and is a page of its own too


def test_goal_tasks_refuses_what_it_cannot_open(fleet_up, tmp_path):
    cfg = fleet_up
    for more, why in (({"differs_at": 2}, "goes with --long"), ({"long": True, "differs_at": 0}, "from 1 to 3"),
                      ({"long": True, "differs_at": 4}, "from 1 to 3")):
        with pytest.raises(fleet.FleetError, match=why):
            fleet.goal_tasks(cfg, **more)
    assert row_of(cfg) is None and not (cfg.state_dir / "fleet" / "pi").exists()   # and nothing was written
    fleet.goal_draft(cfg)
    with pytest.raises(fleet.FleetError, match="draft still open"):
        fleet.goal_tasks(cfg)
    from tests.test_devfleet import dev
    (tmp_path / "other").mkdir()
    other = dev(tmp_path / "other")
    with pytest.raises(fleet.FleetError, match="not up"):
        fleet.goal_tasks(other)
    with pytest.raises(fleet.FleetError):
        fleet.goal_tasks(dataclasses.replace(other, env="prod"))


def test_the_command_opens_each_form_says_its_line_and_ends_it(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "goal-tasks"]
    capsys.readouterr()
    assert main([*argv, "--long", "--end"]) == 1
    assert "dev-fleet goal-tasks takes --end alone" in capsys.readouterr().err
    assert main([*argv, "--differs-at", "2"]) == 1
    assert "--differs-at goes with --long" in capsys.readouterr().err and row_of(cfg) is None
    assert main(argv) == 0
    assert capsys.readouterr().out == "dev-goal: a task list waits for its review (3 pages)\n"
    assert main(argv) == 1 and "review still open" in capsys.readouterr().err
    keys(cfg, "Down", "Enter")
    until_answered(cfg)
    assert main([*argv, "--long"]) == 0
    assert capsys.readouterr().out == "dev-goal: a task list waits for its review (18 pages)\n"
    assert talkback.read_live(cfg.state_dir, fleet.GOAL_DRAFT.id).get("form") is None
    keys(cfg, "Down", "Enter")
    until_answered(cfg)
    assert main([*argv, "--long", "--differs-at", "3", "--slow"]) == 0
    assert capsys.readouterr().out == ("dev-goal: a task list waits for its review (18 pages; page 3 is not as its "
                                       "record says)\n")
    assert talkback.read_live(cfg.state_dir, fleet.GOAL_DRAFT.id)["form"] == "differs-3+slow"
    assert main([*argv, "--end"]) == 0 and capsys.readouterr().out == "dev-goal: ended\n" and row_of(cfg) is None
    assert main([*argv, "--end"]) == 0                                       # with none there, nothing to do
    capsys.readouterr()
    assert main([*argv[:-1], "goal-draft"]) == 0                             # and the draft's own command as before
    assert capsys.readouterr().out == "dev-goal: a goal draft waits for confirmation\n"


def test_a_slow_review_draws_each_next_page_late_and_its_last_page_at_once(fleet_up):
    cfg = fleet_up
    fleet.goal_tasks(cfg, slow=True)
    began = time.monotonic()
    keys(cfg, "Enter")
    until_sync(lambda: box(cfg).page == 2)
    assert time.monotonic() - began >= panes.TASKS_SLOW_S
    assert box(cfg).pointer == 1
    keys(cfg, "Down", "Enter")
    until_answered(cfg)
    fleet.goal_tasks(cfg)                                                    # and the review after it is as ever:
    assert talkback.read_live(cfg.state_dir, fleet.GOAL_DRAFT.id).get("form") is None   # no form is left to it


# The development gateway, end to end: its reader makes the one item, and one Confirm turns the pages in the pane.

def review_item(ctx, session, cfg):
    tick(ctx)
    tick(ctx)
    (call_id,) = [call for call, _, _ in reading(cfg).waiting]
    return get_item(ctx.db, native_id(session.id, TASKS_CALL + call_id))


def test_the_development_gateway_makes_one_item_of_the_review_and_one_confirm_turns_its_three_pages(
        fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    fleet.goal_tasks(cfg)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = review_item(ctx, session, cfg)
    assert goalask.is_tasks(item) and (item["state"], item["risk"]["rule"]) == ("open", goalask.TASKS_RULE)
    assert [one["label"] for one in item["options"]] == list(tasksbox.ROWS)
    assert item["context"].startswith("First plan\n\n```text\nCurrent completion gate: disabled\n\nProposed ")
    assert goalask.TURNS.format(pages="3 pages") in item["context"]
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, "1")
    assert status == 202 and receipt(ctx)["state"] == "recorded"
    assert results(cfg)[-1]["content"][0]["text"] == SET and box(cfg) is None
    assert [one.get("enters") for one in records(ctx)] == [None, 3]
    assert get_item(ctx.db, item["id"])["state"] == "answered"


def test_one_confirm_turns_the_long_reviews_eighteen_pages_and_keep_is_one_enter(fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    fleet.goal_tasks(cfg, long=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = review_item(ctx, session, cfg)
    assert '- "t1": "Write the fixture index" [complete] evidence: "written"' in item["context"]
    assert goalask.TURNS.format(pages="18 pages") in item["context"]
    ctx.device = enrol(ctx)
    turning = []
    real = native.progress

    def progress(ctx, item_id, answer, code, **args):
        turning.append((code, args["n"], args["m"]))
        return real(ctx, item_id, answer, code, **args)
    monkeypatch.setattr(native, "progress", progress)
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and records(ctx)[-1]["enters"] == 18
    assert turning == [("turning", page, 18) for page in range(2, 19)]       # seventeen, a page each
    assert results(cfg)[-1]["content"][0]["text"] == "Task list set and confirmed. 30 tasks."
    fleet.goal_tasks(cfg, long=True)
    again = review_item(ctx, session, cfg)
    assert again["id"] != item["id"]
    answer(ctx, again, "2")
    assert receipt(ctx)["state"] == "recorded" and results(cfg)[-1]["content"][0]["text"] == KEPT


def test_a_page_that_is_not_as_the_record_says_stops_the_walk_there_and_is_then_a_page_of_its_own(
        fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    fleet.goal_tasks(cfg, long=True, differs_at=3)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = review_item(ctx, session, cfg)
    ctx.device = enrol(ctx)
    answer(ctx, item, "1")
    assert receipt(ctx) | {"at": None} == {
        "state": "refused", "code": "review_stopped", "at": None,
        "text": "Stopped at page 3 of 18: nothing was confirmed. Go on a page at a time, or finish at the terminal"}
    assert records(ctx)[-1]["enters"] == 2 and results(cfg) == [] and box(cfg).page == 3
    closed = get_item(ctx.db, item["id"])                                    # the whole review's item, in that step
    assert (closed["state"], closed["stream"], closed["reason"]["code"]) == ("resolved_elsewhere", None, "superseded")
    assert open_items(ctx.db) == []
    tick(ctx)
    tick(ctx)
    (page,) = open_items(ctx.db)                                             # and that page, an item of its own
    assert page["native"]["tool_use_id"].startswith(f"{PAGE_CALL}3#") and "Page 3 of 18:" in page["context"]
    assert [one["label"] for one in page["options"]] == [tasksbox.NEXT, tasksbox.ROWS[1]]
    answer(ctx, page, "1")                                                   # turned by his own answer
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
    tick(ctx)
    tick(ctx)
    (fourth,) = open_items(ctx.db)                                           # a page at a time from there: no
    assert fourth["native"]["tool_use_id"].startswith(f"{PAGE_CALL}4#")      # Confirm of the whole from a later page
    assert [one["label"] for one in fourth["options"]] == [tasksbox.NEXT, tasksbox.ROWS[1]]
    assert get_item(ctx.db, item["id"])["state"] == "resolved_elsewhere"
    answer(ctx, fourth, "2")                                                 # and Keep ends it, on any page
    assert receipt(ctx)["state"] == "recorded" and results(cfg)[-1]["content"][0]["text"] == KEPT


def test_a_slow_review_is_walked_at_the_gateways_real_pace(fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    fleet.goal_tasks(cfg, slow=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = review_item(ctx, session, cfg)
    monkeypatch.undo()                                                       # the executor's own waits, as it runs
    ctx.run_text = native_run_text()
    ctx.device = enrol(ctx)
    began = time.monotonic()
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and records(ctx)[-1]["enters"] == 3
    assert time.monotonic() - began >= 2 * panes.TASKS_SLOW_S                # two pages drawn late, and seen
