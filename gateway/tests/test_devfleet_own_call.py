"""The fixture fleet's own-call session, dev-approve (`devfleet.fleet.own_call`): a Claude session whose one open
`AskUserQuestion` call asks a question of two options, Approve and Reject, with its transcript where the development
gateway's own reader of transcripts looks (`readers.claudenative.roots_of`), and its pane drawn as Claude Code draws
the dialog, so that the development gateway reads the call itself, makes the call's own item of it, and answers it
in the pane as it answers a real session's (C8.14, C8.16), Auto-approve's answer among them (C8.22). A second form of
it asks a question that the risk vocabulary classes protected. The session is no part of the fleet that `up`
starts: it is there only between `own_call` and `end_own_call`, so that nothing else of the fleet changes."""
import dataclasses
import json
import os
import subprocess
from pathlib import Path

import pytest

from agent_inbox import settings
from agent_inbox.cli import main
from agent_inbox.clock import Clock
from agent_inbox.context import Context
from agent_inbox.devfleet import fleet, panes, talkback
from agent_inbox.engine import Engine
from agent_inbox.executors import claudebox, native
from agent_inbox.executors.ownsubmit import approve_only
from agent_inbox.launch import development_env
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.readers import claudenative
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.pinative import PiNative
from agent_inbox.shape.claudeask import shape_claude_ask
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_store
from tests.claudeboxes import dialog
from tests.fakes import FakeSources
from tests.helpers import run, until, until_sync
from tests.test_devfleet import decoy_tmux, fleet_up, last_response, shown  # noqa: F401  (the fixtures)
from tests.test_native_answer import Catalog

TITLE = "dev-approve"
QUESTION = "Shall I go on with the fixture plan as written?"
PROTECTED = "Shall I deploy the fixture build as written?"
OPTIONS = [("Approve", "Go on with the plan as written."), ("Reject", "Stop, and change nothing.")]


def lines_of(screen):
    return screen.rstrip("\n").split("\n")


def labels_of(box):
    return [row.label for row in box.rows]


# The dialog as the pane draws it, with no tmux.

def test_the_pane_draws_the_dialog_as_claude_code_draws_it_and_the_gateways_reader_reads_it():
    screen = panes.ask_screen("The fixture plan is ready.", "Plan", QUESTION, tuple(OPTIONS))
    drawn = lines_of(screen)
    assert drawn[:2] == ["\u23fa The fixture plan is ready.", ""]
    assert drawn[2:-1] == dialog(QUESTION, "Plan", OPTIONS, pointer=1, width=panes.PANE_WIDTH)
    assert drawn[-1] == "\u2500" * panes.PANE_WIDTH and all(len(line) <= panes.PANE_WIDTH for line in drawn)
    box = claudebox.read_box([*drawn, "", ""])                       # a pane's empty lines below it
    assert (box.title, box.question, labels_of(box), box.highlighted()) == ("Plan", QUESTION, ["Approve", "Reject"], 1)
    assert (box.typed, box.chat, box.typed_text) == (3, 4, None)
    moved = lines_of(panes.drawn(screen, 2, ""))                     # as the pane draws it once Down was pressed
    assert moved[2:-1] == dialog(QUESTION, "Plan", OPTIONS, pointer=2, width=panes.PANE_WIDTH)
    assert claudebox.read_box(moved).highlighted() == 2
    assert panes.labels(screen) == {1: "Approve", 2: "Reject", 3: "Type something.", 4: "Chat about this"}
    assert panes.input_row(screen) == 3


def as_asked(call):
    (one,) = call["questions"]
    return claudenative.Asked("toolu_fixture", 0.0, (claudenative.Question(
        one["question"], one["header"], tuple((o["label"], o["description"]) for o in one["options"]), False),))


def test_the_plain_call_is_one_that_auto_approve_takes_and_the_other_is_protected():
    session = parse_session({"id": fleet.OWN_CALL.id, "title": TITLE, "tool": "claude", "status": "waiting",
                             "group": "dev-fleet", "tmux_session": "agentdeck_dev-approve_de0e0006"}, "hera", None)
    plain = fleet.OWN_CALLS[None]
    assert [(o["label"], o["description"]) for o in plain["questions"][0]["options"]] == OPTIONS
    assert (plain["questions"][0]["question"], plain["questions"][0]["multiSelect"]) == (QUESTION, False)
    item = {**shape_claude_ask(session, as_asked(plain), positron_hosts=(), first_seen=0.0), "stream": "blocking"}
    assert (item["risk"]["level"], item["marks"]["needs_pane"], approve_only(item)) == ("routine", None, "1")
    protected = fleet.OWN_CALLS["protected"]
    assert protected["questions"][0]["question"] == PROTECTED
    assert [o["label"] for o in protected["questions"][0]["options"]] == ["Approve", "Reject"]
    item = {**shape_claude_ask(session, as_asked(protected), positron_hosts=(), first_seen=0.0), "stream": "blocking"}
    assert (item["risk"]["level"], item["risk"]["rule"], approve_only(item)) == ("protected", "vocab:deploy", None)


# The session, on the fleet's own tmux server.

def row_of(cfg):
    rows = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
    return next((row for row in rows if row["title"] == TITLE), None)


def keys(cfg, *typed):
    for key in typed:
        subprocess.run(["tmux", "send-keys", "-t", row_of(cfg)["tmux_session"], key],
                       env={**os.environ, **development_env(cfg)}, check=True, timeout=10)


def reading(cfg):
    row = row_of(cfg)
    return claudenative.read_local(row["transcript_path"], claudenative.roots_of(cfg), row["claude_session_id"])[0]


def records(cfg):
    return [json.loads(line) for line in Path(row_of(cfg)["transcript_path"]).read_text().splitlines()]


def until_idle(cfg):
    until_sync(lambda: talkback.read_live(cfg.state_dir, fleet.OWN_CALL.id).get("substate") == "idle-at-empty-prompt")


def test_the_session_is_no_part_of_the_fleet_until_it_is_asked_for(fleet_up):
    cfg = fleet_up
    assert row_of(cfg) is None and fleet.OWN_CALL not in fleet.FLEET and fleet.status(cfg)["sessions"] == 5
    assert not (cfg.state_dir / "fleet" / "claude").exists()
    with pytest.raises(fleet.FleetError, match="dev-fleet own-call"):
        fleet.rearm_menu(cfg, TITLE)                                 # it is opened by its own command


def test_own_call_opens_a_session_whose_call_the_gateways_own_reader_reads(fleet_up):
    cfg = fleet_up
    before = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    fleet.own_call(cfg)
    row = row_of(cfg)
    (root,) = claudenative.roots_of(cfg)
    assert claudenative.path_ok(row["transcript_path"], (root,))     # where the development gateway reads
    assert Path(row["transcript_path"]).name == row["claude_session_id"] + ".jsonl"
    assert (row["tool"], row["status"], row["substate"], row["group"]) == ("claude", "waiting", "interactive-menu",
                                                                           "dev-fleet")
    asked = reading(cfg)
    assert asked.state == "pending" and len(asked.asked.questions) == 1
    assert (asked.asked.questions[0].question, asked.asked.questions[0].options) == (QUESTION, tuple(OPTIONS))
    box = claudebox.read_box(fleet.capture(cfg, TITLE).split("\n"))  # and its pane is that call's dialog
    assert (box.question, labels_of(box), box.highlighted()) == (QUESTION, ["Approve", "Reject"], 1)
    # The stand-in for agent-deck lists it and shows it, and nothing else of the fleet is changed.
    assert shown(cfg, TITLE)["substate"] == "interactive-menu" and last_response(cfg, TITLE) == panes.ASK_PREAMBLE
    after = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    assert [r for r in after["sessions"] if r["title"] != TITLE] == before["sessions"]
    assert {key: value for key, value in after["outputs"].items() if key != fleet.OWN_CALL.id} == before["outputs"]
    assert fleet.status(cfg)["sessions"] == 5                        # the fleet's own five, as before
    assert not [q for q in fleet.questions(cfg) if q["where"] == f"local/{TITLE}"]   # the scanner pages none of it
    with pytest.raises(fleet.FleetError, match="still open"):
        fleet.own_call(cfg)


@pytest.mark.parametrize("typed,label,said", [
    (("Down", "Up", "Enter"), "Approve", "Approved: going on with the plan as written."),
    (("Down", "Enter"), "Reject", "Rejected: nothing was changed."),
])
def test_the_arrows_and_enter_answer_the_call_as_claude_code_records_an_answer(fleet_up, typed, label, said):
    cfg = fleet_up
    fleet.own_call(cfg)
    (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
    keys(cfg, *typed)
    until_idle(cfg)
    lines = Path(row_of(cfg)["transcript_path"]).read_text().splitlines()
    assert claudenative.result_of(lines, call_id) == {"answers": {QUESTION: label}, "error": False}
    result, reply = records(cfg)[-2:]
    assert result["toolUseResult"]["questions"] == fleet.OWN_CALLS[None]["questions"]
    assert reply["message"]["content"] == [{"type": "text", "text": said}]
    assert reading(cfg).state == "none" and last_response(cfg, TITLE) == said
    until_sync(lambda: f"\u23fa {said}" in fleet.capture(cfg, TITLE))  # its pane a composer below what it said


def test_a_call_answered_is_followed_by_a_fresh_one_in_either_form(fleet_up):
    cfg = fleet_up
    fleet.own_call(cfg)
    (first,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
    keys(cfg, "Enter")
    until_idle(cfg)
    fleet.own_call(cfg, protected=True)
    (second,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
    asked = reading(cfg)
    assert second != first and asked.state == "pending" and asked.asked.call_id == second
    assert asked.asked.questions[0].question == PROTECTED
    assert claudebox.read_box(fleet.capture(cfg, TITLE).split("\n")).question == PROTECTED
    assert shown(cfg, TITLE)["substate"] == "interactive-menu"
    assert len([row for row in json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
                if row["title"] == TITLE]) == 1


def test_end_own_call_takes_the_session_away_whole_and_a_fleet_written_again_has_none(fleet_up):
    cfg = fleet_up
    fleet.end_own_call(cfg)                                          # with none there, nothing to do
    fleet.own_call(cfg)
    transcript = Path(row_of(cfg)["transcript_path"])
    fleet.end_own_call(cfg)
    assert row_of(cfg) is None and not transcript.exists()
    assert fleet.OWN_CALL.id not in json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["outputs"]
    assert talkback.read_live(cfg.state_dir, fleet.OWN_CALL.id) == {}
    gone = subprocess.run(["tmux", "has-session", "-t", "agentdeck_dev-approve_de0e0006"],
                          env={**os.environ, **development_env(cfg)}, capture_output=True, timeout=10)
    assert gone.returncode != 0 and fleet.status(cfg)["sessions"] == 5
    fleet.own_call(cfg)                                              # and it is opened anew, with one call
    assert len(panes.open_calls(Path(row_of(cfg)["transcript_path"]))) == 1 and len(records(cfg)) == 2
    fleet.down(cfg)
    fleet.up(cfg)                                                    # a fleet written again lists none, and holds
    assert row_of(cfg) is None and not transcript.exists()           # no transcript of a session it does not list


def test_the_command_opens_it_in_either_form_and_ends_it(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "own-call"]
    capsys.readouterr()
    assert main([*argv, "--protected", "--end"]) == 1
    assert "dev-fleet own-call takes --protected or --end, not both" in capsys.readouterr().err and row_of(cfg) is None
    assert main(argv) == 0 and capsys.readouterr().out == "dev-approve: a fresh question is open\n"
    assert reading(cfg).asked.questions[0].question == QUESTION
    assert main(argv) == 1 and "has a call still open" in capsys.readouterr().err
    keys(cfg, "Enter")
    until_idle(cfg)
    assert main([*argv, "--protected"]) == 0 and reading(cfg).asked.questions[0].question == PROTECTED
    capsys.readouterr()
    assert main([*argv, "--end"]) == 0 and capsys.readouterr().out == "dev-approve: ended\n" and row_of(cfg) is None
    assert main([*argv, "--end"]) == 0                               # with none there, nothing to do


def test_own_call_refuses_a_fleet_that_is_not_up_and_production(tmp_path):
    from tests.test_devfleet import dev
    cfg = dev(tmp_path)
    with pytest.raises(fleet.FleetError, match="not up"):
        fleet.own_call(cfg)
    fleet.end_own_call(cfg)                                          # nothing there, and nothing done
    assert not (tmp_path / "fleet").exists()
    prod = dataclasses.replace(cfg, env="prod")
    for call in (fleet.own_call, fleet.end_own_call):
        with pytest.raises(fleet.FleetError):
            call(prod)


# The development gateway, end to end: its reader reads the call, and Auto-approve answers it in the pane.

def gateway_over(cfg, monkeypatch):
    """A gateway's context over the fleet's own configuration, its reader of transcripts and its tmux the real ones,
    its catalog the fleet's own row of dev-approve, and its engine over sources that page nothing."""
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0.05)
    db = open_store(cfg.store_path)
    ctx = Context(cfg=cfg, db=db, clock=Clock(), tag_key=bytes(range(32)), pin=None, switches=Switches(db, cfg),
                  addresses=AddressLimiter())
    session = parse_session(row_of(cfg), "hera", None)
    ctx.catalog = Catalog(session)
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=claudenative.roots_of(cfg), remote=False)
    ctx.sources = FakeSources(now=ctx.clock.now(), sessions={session.id: session}, hosts=ctx.catalog.hosts(),
                              stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    return ctx, session


def tick(ctx):
    async def go():
        await ctx.pinative.refresh_local()
        ctx.sources.now = ctx.clock.now()
        await ctx.engine.tick()
        await until(lambda: not ctx.ha_tasks, timeout=30)
    run(go())


def test_auto_approve_answers_the_fixtures_call_in_its_pane_and_leaves_the_protected_one(fleet_up, monkeypatch):
    cfg = fleet_up
    fleet.own_call(cfg)
    ctx, session = gateway_over(cfg, monkeypatch)
    try:
        (call_id,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
        item_id = native_id(session.id, call_id)
        tick(ctx)
        item = get_item(ctx.db, item_id)                             # off: the question is his, with its buttons
        assert (item["state"], item["stream"], [o["label"] for o in item["options"]]) == (
            "open", "blocking", ["Approve", "Reject"])
        assert (item["risk"]["level"], item["marks"]["needs_pane"]) == ("routine", None)
        settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
        tick(ctx)
        item = get_item(ctx.db, item_id)
        assert (item["state"], item["answer"]["by"], item["answer"]["choice"]) == ("answered", "policy", "1")
        assert item["reason"]["text"].startswith("Auto-approved 1 ")
        lines = Path(row_of(cfg)["transcript_path"]).read_text().splitlines()
        assert claudenative.result_of(lines, call_id) == {"answers": {QUESTION: "Approve"}, "error": False}
        # The protected form is read, shaped protected and left to him, the setting on.
        until_idle(cfg)
        fleet.own_call(cfg, protected=True)
        (again,) = panes.open_calls(Path(row_of(cfg)["transcript_path"]))
        tick(ctx)
        tick(ctx)
        item = get_item(ctx.db, native_id(session.id, again))
        assert (item["state"], item["stream"], item["risk"]["level"], item["answer"]) == (
            "open", "blocking", "protected", None)
        assert panes.open_calls(Path(row_of(cfg)["transcript_path"])) == [again]
    finally:
        ctx.db.close()
