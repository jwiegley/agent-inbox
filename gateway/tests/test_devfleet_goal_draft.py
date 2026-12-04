"""The fixture fleet's goal-draft session, dev-goal (`devfleet.fleet.goal_draft`): a Pi session stopped in
pi-goal-x's proposal dialog, with its record where the development gateway's own reader of Pi sessions looks
(`readers.pinative.roots_of`) and its pane drawn as the real dialog was captured, so that the development gateway
reads the pending draft itself, makes its item, and answers it in the pane by Down, Up and Enter as it answers a
real session's (C8.23). It asks a new goal, a tweak or a sisyphus goal. The session is no part of the fleet that
`up` starts: it is there only between `goal_draft` and `end_goal_draft`."""
import dataclasses
import json
import os
import subprocess
from pathlib import Path

import pytest

from agent_inbox.cli import main
from agent_inbox.devfleet import fleet, panes
from agent_inbox.executors import goalbox, native
from agent_inbox.executors.goalbox import Box
from agent_inbox.launch import development_env
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.pinative import GoalAsked, PiNative, goal_result_of
from agent_inbox.shape.goaldraft import is_goal
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests import goalboxes
from tests.fakes import FakeSources
from tests.helpers import enrol, make_ctx, run, until_sync
from tests.test_devfleet import decoy_tmux, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_goal_reading import CAPTURED, DRAFT
from tests.test_native_answer import Catalog, answer, receipt

TITLE = "dev-goal"
RESULTS = CAPTURED["results"]
SISYPHUS = CAPTURED["records"]["sisyphus-pending"][6]["message"]["content"][0]["arguments"]
TWEAK = CAPTURED["records"]["tweak-pending"][22]["message"]["content"][0]["arguments"]


# The dialog and the results as the pane makes them, with no tmux.

def test_the_panes_words_are_the_dialogs_own_as_the_gateways_reader_holds_them():
    assert panes.GOAL_LABELS == goalbox.LABELS and panes.GOAL_HINT == goalbox.HINT
    assert {header: kind for kind, header in panes.GOAL_HEADERS.items()} == goalbox.HEADERS
    assert {line: on for on, line in panes.GOAL_AUDITOR.items()} == goalbox.AUDITOR
    assert set(fleet.GOAL_DRAFTS) == {None, "tweak", "sisyphus"}


@pytest.mark.parametrize("mode, kind", [(None, "goal"), ("tweak", "goal"), ("sisyphus", "sisyphus")])
def test_the_pane_draws_the_dialog_as_it_was_captured_and_the_gateways_reader_reads_it(mode, kind):
    tasks = [(one["id"], one["title"]) for one in fleet.GOAL_DRAFTS[mode]["tasks"]]
    for pointer in (1, 2, 3):
        for auditor in (True, False):
            drawn = panes.goal_screen(mode, pointer, auditor, tasks).split("\n")
            assert goalbox.read(drawn) == Box(kind, pointer, auditor), (mode, pointer, auditor)
            assert all(len(line) <= panes.PANE_WIDTH for line in drawn)
    assert goalbox.read(panes.goal_closed("anything").split("\n")) is None   # and with the dialog gone, none


def test_the_drawn_dialog_is_the_captured_one_line_for_line():
    tasks = [(one["id"], one["title"]) for one in DRAFT["tasks"]]
    drawn = panes.goal_screen(None, 1, True, tasks).split("\n")
    at = drawn.index(" Confirm Goal Draft") - 1
    assert drawn[at:-len(panes.GOAL_FOOT)] == goalboxes.dialog("goal", 1, True, width=panes.PANE_WIDTH)
    assert drawn[at:-len(panes.GOAL_FOOT)] == CAPTURED["screens"]["draft-24-p1"][8:22]
    boxed = panes.goal_screen("tweak", 2, True, [("t1", "Write the index file"), ("t2", "Run the scratch tests"),
                                                 ("t3", "List every fixture in the index")]).split("\n")
    at = boxed.index(" Confirm Goal Draft") - 1
    assert boxed[at:-len(panes.GOAL_FOOT)] == CAPTURED["screens"]["tweak-24-p2"][6:22]


@pytest.mark.parametrize("name, mode, draft, row, auditor, came, more", [
    ("draft-confirm", None, DRAFT, 1, True, "created",
     {"goal_id": "mx8xw1v3-r8qq4g", "file": ".pi/goals/active_goal_2026120404075934_mx8xw1v3-r8qq4g.md"}),
    ("draft-continue", None, DRAFT, 2, True, "continued", {}),
    ("draft-cancel", None, DRAFT, 3, True, "cancelled", {}),
    ("sis-confirm", "sisyphus", SISYPHUS, 1, False, "created",
     {"goal_id": "mx8xzkxn-ps4czc", "file": ".pi/goals/active_goal_2026120404104402_mx8xzkxn-ps4czc.md"}),
    ("tweak-confirm", "tweak", TWEAK, 1, True, "tweaked", {}),
    ("tweak-cancel", "tweak", TWEAK, 3, True, "cancelled", {}),
    ("tweak-continue", "tweak", TWEAK, 2, True, "continued", {}),
])
def test_the_result_that_the_pane_writes_is_the_captured_text_of_that_row(name, mode, draft, row, auditor, came, more):
    text = panes.goal_result(mode, draft, row, auditor, **more)
    assert text == RESULTS[name]["text"]
    entry = panes.pi_result("tool:1:a", text)
    assert entry["message"]["isError"] is False and entry["message"]["toolName"] == "propose_goal_draft"
    assert goal_result_of([json.dumps(entry)], "tool:1:a") == came


def test_the_pane_takes_a_draft_for_open_only_while_its_call_has_no_result_and_its_draft_is_not_cleared(tmp_path):
    record, now = tmp_path / "record.jsonl", 1796385811.0
    call = {"type": "toolCall", "id": "tool:1:a", "name": panes.GOAL_TOOL, "arguments": DRAFT}
    asked = [panes.pi_draft(None, now), panes.pi_message(now, role="user", content=[{"type": "text", "text": "/goal"}]),
             panes.pi_message(now, role="assistant", content=[call], stopReason="toolUse")]

    def opened(*entries):
        record.write_text("".join(json.dumps(one) + "\n" for one in ({"type": "session"}, *entries)))
        return panes.open_goal(record)
    assert opened(*asked) == ("tool:1:a", DRAFT, asked[0]["data"])
    assert opened(*asked, panes.pi_result("tool:1:a", "anything", now)) is None        # answered
    assert opened(*asked, panes.pi_result("tool:2:b", "anything", now))[0] == "tool:1:a"   # another call's result
    assert opened(*asked, asked[1]) is None                                             # the session went on
    assert opened(*asked, panes.pi_draft(None, now, cleared=True)) is None             # the draft is over
    assert opened(*asked[1:]) is None and opened(asked[0]) is None                      # no draft, and no call
    tweak = panes.pi_draft("tweak", now)["data"]
    assert (tweak["mode"], tweak["targetGoalId"]) == ("tweak", panes.GOAL_TARGET) and "clearedAt" not in tweak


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


def record(cfg):
    return fleet.goal_record(cfg)


def entries(cfg):
    return [json.loads(line) for line in record(cfg).read_text().splitlines()]


def box(cfg):
    return goalbox.read(fleet.capture(cfg, TITLE).split("\n"))


def until_answered(cfg):
    until_sync(lambda: reading(cfg).state == "none" and box(cfg) is None)


def test_the_session_is_no_part_of_the_fleet_until_it_is_asked_for(fleet_up):
    cfg = fleet_up
    assert row_of(cfg) is None and fleet.GOAL_DRAFT not in fleet.FLEET and fleet.status(cfg)["sessions"] == 5
    assert not (cfg.state_dir / "fleet" / "pi").exists()
    with pytest.raises(fleet.FleetError, match="dev-fleet goal-draft"):
        fleet.rearm_menu(cfg, TITLE)                                 # it is opened by its own command


def test_goal_draft_opens_a_pi_session_whose_pending_draft_the_gateways_own_reader_reads(fleet_up):
    cfg = fleet_up
    before = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    fleet.goal_draft(cfg)
    row = row_of(cfg)
    assert (row["tool"], row["status"], row["group"]) == ("pi", "running", "dev-fleet")
    assert "transcript_path" not in row and "claude_session_id" not in row   # a Pi session's row names no file
    (root,) = pinative.roots_of(cfg)
    assert record(cfg).parent == root / fleet.GOAL_DRAFT.id          # where the development gateway reads
    asked = reading(cfg)
    assert asked.state == "pending" and isinstance(asked.asked, GoalAsked)
    draft = fleet.GOAL_DRAFTS[None]
    assert (asked.asked.mode, asked.asked.objective, asked.asked.auto_continue) == ("goal", draft["objective"], False)
    assert asked.asked.tasks == tuple((one["id"], one["title"]) for one in draft["tasks"])
    assert box(cfg) == Box("goal", 1, True)                           # and its pane is that draft's dialog, whole
    assert shown(cfg, TITLE)["status"] == "running"                  # agent-deck's stand-in lists it at work
    after = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    assert [r for r in after["sessions"] if r["title"] != TITLE] == before["sessions"]
    assert {key: value for key, value in after["outputs"].items() if key != fleet.GOAL_DRAFT.id} == before["outputs"]
    assert fleet.status(cfg)["sessions"] == 5                        # the fleet's own five, as before
    assert not [q for q in fleet.questions(cfg) if q["where"] == f"local/{TITLE}"]   # the scanner pages none of it
    with pytest.raises(fleet.FleetError, match="still open"):
        fleet.goal_draft(cfg)


@pytest.mark.parametrize("typed, came, cleared", [
    (("Down", "Up", "Enter"), "created", True),
    (("Down", "Enter"), "continued", False),
    (("Down", "Down", "Enter"), "cancelled", True),
])
def test_the_arrows_and_enter_answer_the_draft_as_pi_goal_x_records_it(fleet_up, typed, came, cleared):
    cfg = fleet_up
    fleet.goal_draft(cfg)
    call_id = reading(cfg).asked.call_id
    keys(cfg, *typed[:-1])
    until_sync(lambda: box(cfg) == Box("goal", {"created": 1, "continued": 2, "cancelled": 3}[came], True))
    keys(cfg, typed[-1])
    until_answered(cfg)
    lines = record(cfg).read_text().splitlines()
    assert goal_result_of(lines, call_id) == came
    drafts = [one["data"] for one in entries(cfg) if one.get("customType") == "pi-goal-draft"]
    assert ("clearedAt" in drafts[-1]) is cleared                    # Continue keeps the draft open
    assert shown(cfg, TITLE)["status"] == "waiting"


def test_the_auditors_key_toggles_its_line_and_the_result_says_so(fleet_up):
    cfg = fleet_up
    fleet.goal_draft(cfg)
    call_id = reading(cfg).asked.call_id
    keys(cfg, "a")
    until_sync(lambda: box(cfg) == Box("goal", 1, False))
    keys(cfg, "Enter")
    until_answered(cfg)
    (result,) = [one["message"] for one in entries(cfg) if (one.get("message") or {}).get("role") == "toolResult"]
    assert "Independent auditor: disabled" in result["content"][0]["text"] and result["toolCallId"] == call_id


def test_the_pointer_stops_at_both_ends_and_escape_cancels_as_the_line_of_keys_says(fleet_up):
    cfg = fleet_up
    fleet.goal_draft(cfg)
    call_id = reading(cfg).asked.call_id
    keys(cfg, "Up")                                                  # above the first row there is none
    keys(cfg, "Down")
    until_sync(lambda: box(cfg) == Box("goal", 2, True))
    keys(cfg, "Down", "Down", "Down")                                # nor below the third
    until_sync(lambda: box(cfg) == Box("goal", 3, True))
    keys(cfg, "Up", "Up")
    until_sync(lambda: box(cfg) == Box("goal", 1, True))
    keys(cfg, "Escape")                                              # never the gateway's key: the pane's own rule
    until_answered(cfg)
    assert goal_result_of(record(cfg).read_text().splitlines(), call_id) == "cancelled"


@pytest.mark.parametrize("mode, kind", [("tweak", "goal"), ("sisyphus", "sisyphus")])
def test_a_tweak_and_a_sisyphus_draft_are_asked_in_their_own_form(fleet_up, mode, kind):
    cfg = fleet_up
    fleet.goal_draft(cfg, mode=mode)
    asked = reading(cfg).asked
    assert asked.mode == mode and asked.objective == fleet.GOAL_DRAFTS[mode]["objective"]
    assert box(cfg) == Box(kind, 1, True)
    keys(cfg, "Enter")
    until_answered(cfg)
    assert goal_result_of(record(cfg).read_text().splitlines(), asked.call_id) == (
        "tweaked" if mode == "tweak" else "created")


def test_a_draft_answered_is_followed_by_a_fresh_one(fleet_up):
    cfg = fleet_up
    fleet.goal_draft(cfg)
    first = reading(cfg).asked.call_id
    keys(cfg, "Down", "Enter")                                       # Continue chatting: the draft stays open
    until_answered(cfg)

    def drafts():
        return [one["data"] for one in entries(cfg) if one.get("customType") == "pi-goal-draft"]
    fleet.goal_draft(cfg)                                            # proposed again: the same draft, no new entry
    second = reading(cfg).asked.call_id
    assert second != first and len(drafts()) == 1 and "clearedAt" not in drafts()[0]
    keys(cfg, "Down", "Enter")
    until_answered(cfg)
    fleet.goal_draft(cfg, mode="sisyphus")                           # another kind of draft begins anew
    assert [one["mode"] for one in drafts()] == ["goal", "sisyphus"]
    asked = reading(cfg).asked
    assert asked.call_id != first and asked.mode == "sisyphus" and box(cfg) == Box("sisyphus", 1, True)
    assert shown(cfg, TITLE)["status"] == "running"
    assert len([row for row in json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
                if row["title"] == TITLE]) == 1


def test_end_goal_draft_takes_the_session_away_whole_and_a_fleet_written_again_has_none(fleet_up):
    cfg = fleet_up
    fleet.end_goal_draft(cfg)                                        # with none there, nothing to do
    fleet.goal_draft(cfg)
    directory = record(cfg).parent
    fleet.end_goal_draft(cfg)
    assert row_of(cfg) is None and not directory.exists()
    assert fleet.GOAL_DRAFT.id not in json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["outputs"]
    gone = subprocess.run(["tmux", "has-session", "-t", "agentdeck_dev-goal_de0e0007"],
                          env={**os.environ, **development_env(cfg)}, capture_output=True, timeout=10)
    assert gone.returncode != 0 and fleet.status(cfg)["sessions"] == 5
    fleet.goal_draft(cfg)                                            # and it is opened anew, with one call
    assert reading(cfg).state == "pending" and len(entries(cfg)) == 4
    fleet.down(cfg)
    fleet.up(cfg)                                                    # a fleet written again lists none, and holds
    assert row_of(cfg) is None and not directory.exists()            # no record of a session it does not list


def test_the_command_opens_it_in_each_form_and_ends_it(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "goal-draft"]
    capsys.readouterr()
    assert main([*argv, "--tweak", "--end"]) == 1
    assert "dev-fleet goal-draft takes one of --tweak, --sisyphus and --end" in capsys.readouterr().err
    assert main([*argv, "--tweak", "--sisyphus"]) == 1 and row_of(cfg) is None
    capsys.readouterr()
    assert main(argv) == 0 and capsys.readouterr().out == "dev-goal: a goal draft waits for confirmation\n"
    assert reading(cfg).asked.mode == "goal"
    assert main(argv) == 1 and "has a draft still open" in capsys.readouterr().err
    keys(cfg, "Enter")
    until_answered(cfg)
    assert main([*argv, "--tweak"]) == 0 and reading(cfg).asked.mode == "tweak"
    keys(cfg, "Enter")
    until_answered(cfg)
    assert main([*argv, "--sisyphus"]) == 0 and reading(cfg).asked.mode == "sisyphus"
    capsys.readouterr()
    assert main([*argv, "--end"]) == 0 and capsys.readouterr().out == "dev-goal: ended\n" and row_of(cfg) is None
    assert main([*argv, "--end"]) == 0                               # with none there, nothing to do


def test_goal_draft_refuses_a_fleet_that_is_not_up_and_production(tmp_path):
    from tests.test_devfleet import dev
    cfg = dev(tmp_path)
    with pytest.raises(fleet.FleetError, match="not up"):
        fleet.goal_draft(cfg)
    fleet.end_goal_draft(cfg)                                        # nothing there, and nothing done
    assert not (tmp_path / "fleet").exists()
    prod = dataclasses.replace(cfg, env="prod")
    for call in (fleet.goal_draft, fleet.end_goal_draft):
        with pytest.raises(fleet.FleetError):
            call(prod)


# The development gateway, end to end: its reader reads the draft, and a tap answers it in the pane.

def gateway_over(cfg, tmp_path, monkeypatch):
    """A gateway's context over the fleet's own configuration, its reader of Pi sessions and its tmux the real
    ones, its catalog the fleet's own row of dev-goal, and its engine over sources that page nothing."""
    monkeypatch.setattr(native, "SETTLE_S", 0.05)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0.05)
    ctx = make_ctx(tmp_path / "gateway")
    ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=cfg.tmux_tmpdir)
    session = parse_session(row_of(cfg), "hera", None)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.clock = native_run_text(), ctx.clock
    ctx.pinative = PiNative(ctx, roots=pinative.roots_of(cfg), claude_roots=(), remote=False)
    ctx.sources = FakeSources(now=ctx.clock.now(), sessions={session.id: session}, hosts=ctx.catalog.hosts(),
                              stewards={})
    from agent_inbox.engine import Engine
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return ctx, session


def native_run_text():
    from agent_inbox.readers.run import run_text
    return run_text


def tick(ctx):
    async def go():
        await ctx.pinative.refresh_local()
        ctx.sources.now = ctx.clock.now()
        await ctx.engine.tick()
    run(go())


@pytest.mark.parametrize("mode, choice, code, came", [
    (None, "1", "goal_created", "created"),
    ("tweak", "1", "goal_changed", "tweaked"),
    (None, "3", "draft_discarded", "cancelled"),
])
def test_the_development_gateway_reads_the_draft_and_answers_it_in_the_pane(fleet_up, tmp_path, monkeypatch, mode,
                                                                           choice, code, came):
    cfg = fleet_up
    fleet.goal_draft(cfg, mode=mode)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    call_id = reading(cfg).asked.call_id
    tick(ctx)
    item = get_item(ctx.db, native_id(session.id, call_id))
    assert is_goal(item) and (item["state"], item["stream"], item["risk"]["level"]) == ("open", "blocking", "risky")
    assert [one["label"] for one in item["options"]] == list(goalbox.LABELS)
    assert item["context"].endswith("- Auditor on")
    assert item["context"].startswith("**Changes the running goal**") is (mode == "tweak")
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, choice)
    assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", code)
    assert goal_result_of(record(cfg).read_text().splitlines(), call_id) == came
    assert get_item(ctx.db, item["id"])["state"] == "answered" and box(cfg) is None
