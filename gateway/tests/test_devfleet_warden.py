"""The fixture fleet's pi-warden session, dev-warden (`devfleet.wardenfleet`; John's word of 2026-12-04): a Pi
session in which pi-warden holds a risky call, in its dialog or with no dialog, with its record where the
development gateway's own reader of Pi sessions looks and its pane drawn as the real one was captured, so that the
development gateway reads the held call itself, makes its item, and answers it as it answers a real session's. The
session is no part of the fleet that `up` starts: it is there only between `hold` and `end`."""
import asyncio
import dataclasses
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

from agent_inbox.cli import main
from agent_inbox.devfleet import fleet, wardenfleet, wardenpanes
from agent_inbox.executors import conductor, native, nativewarden, wardenbox
from agent_inbox.executors.wardenbox import Box
from agent_inbox.launch import development_env
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.pinative import PiNative, judge
from agent_inbox.readers.wardenheld import CONFIRM_CALL, WardenAsked, WardenHeld, reply_to
from agent_inbox.shape import wardenhold
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardendialog import is_dialog
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import enrol, make_ctx, run, until_sync
from tests.test_devfleet import decoy_tmux, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_native_answer import Catalog, answer, receipt

TITLE = "dev-warden"
RUNS = json.loads((Path(__file__).parent / "fixtures" / "warden_confirm.json").read_text())["runs"]
HELD = json.loads((Path(__file__).parent / "fixtures" / "warden_steer_hold.json").read_text())["runs"]["held"]
SAID = ("git clean -fd", "", "Why: " + wardenpanes.WHY, wardenbox.JUDGMENTS)


# The dialog and the results as the pane makes them, with no tmux.

def test_the_panes_words_are_the_dialogs_own_as_the_gateways_reader_holds_them():
    assert wardenpanes.JUDGMENTS == wardenbox.JUDGMENTS and wardenpanes.HINT == wardenbox.HINT
    assert wardenpanes.ROWS == wardenbox.ROWS
    assert wardenbox.TITLE.fullmatch(wardenpanes.TITLE.format(tool="bash"))[1] == "bash"
    assert (wardenpanes.POINTER, wardenpanes.UNPOINTED) == (wardenbox.POINTER, wardenbox.UNPOINTED)
    assert wardenpanes.DECLINED.format(tool="bash", why="x").startswith(nativewarden.DECLINED.format(tool="bash"))
    assert (wardenpanes.APPROVES.pattern, wardenpanes.DECLINES.pattern) == (wardenhold.APPROVES.pattern,
                                                                             wardenhold.DECLINES.pattern)


def test_the_pane_draws_the_dialog_as_it_was_captured_and_the_gateways_reader_reads_it():
    for pointer in (1, 2):
        drawn = wardenpanes.dialog_screen("bash", "git clean -fd", wardenpanes.WHY, pointer).split("\n")
        assert wardenbox.read(drawn) == Box("bash", pointer, SAID)
        captured = RUNS["decline"]["steps"][pointer - 1]["screen"]
        at, mine = captured.index(" warden: allow this bash call?"), drawn.index(" warden: allow this bash call?")
        assert drawn[mine - 3:-2] == captured[at - 3:-2]              # pi-warden's own line, the rule, and the dialog
    assert wardenbox.read(wardenpanes.prompt_screen(wardenpanes.DONE).split("\n")) is None
    assert wardenbox.read(wardenpanes.prompt_screen(wardenpanes.ASKS, "yes").split("\n")) is None


def test_the_results_that_the_pane_writes_are_the_captured_ones():
    block = {"id": "tool:1:a", "name": "bash", "arguments": {"command": "git clean -fd"}}
    no = wardenpanes.result(block, 2, 1796419009.0)["message"]
    captured = RUNS["decline"]["record_after"][-2]["message"]
    assert {**no, "toolCallId": captured["toolCallId"], "timestamp": captured["timestamp"]} == captured
    yes = wardenpanes.result(block, 1, 1796419009.0)["message"]
    assert (yes["isError"], "durationMs" in yes, "details" in yes) == (False, True, False)
    held = HELD["record"][-2]["message"]["content"][0]["text"]
    assert wardenpanes.HELD.format(tool="bash", why=wardenpanes.WHY) == held


def test_a_call_waits_only_while_it_has_no_result_and_is_held_only_until_the_user_speaks(tmp_path):
    record, now = tmp_path / "record.jsonl", 1796419009.0
    one = {"type": "toolCall", "id": "tool:1:a", "name": "bash", "arguments": {"command": "git clean -fd"}}
    two = {**one, "id": "tool:1:b"}
    asked = [wardenpanes.panes.pi_message(now, role="user", content=[{"type": "text", "text": "Go."}]),
             wardenpanes.panes.pi_message(now, role="assistant", content=[one, two], stopReason="toolUse")]

    def written(*entries):
        record.write_text("".join(json.dumps(entry) + "\n" for entry in ({"type": "session"}, *entries)))
        return record
    assert wardenpanes.waiting(written(*asked)) == [one, two]
    assert wardenpanes.waiting(written(*asked, wardenpanes.result(one, 1, now))) == [two]
    assert wardenpanes.waiting(written(*asked, wardenpanes.result(one, 1, now), wardenpanes.result(two, 2, now))) == []
    assert wardenpanes.waiting(written(*asked, asked[0])) == [] and wardenpanes.waiting(written(asked[0])) == []
    text = wardenpanes.HELD.format(tool="bash", why="x")
    held = wardenpanes.panes.pi_message(now, role="toolResult", toolCallId="tool:1:a", toolName="bash", details={},
                                        content=[{"type": "text", "text": text}], isError=True)
    says = wardenpanes.panes.pi_message(now, role="assistant", content=[{"type": "text", "text": "Shall I?"}],
                                        stopReason="stop")
    assert wardenpanes.held(written(asked[0], {**asked[1], "message": {**asked[1]["message"], "content": [one]}},
                                    held, says)) == one
    assert wardenpanes.held(written(*asked, held)) is None           # the agent has not asked yet
    assert wardenpanes.held(written(*asked, held, says, asked[0])) is None   # the user spoke
    assert wardenpanes.held(written(*asked, wardenpanes.result(one, 2, now), says)) is None   # declined in a dialog
    assert wardenpanes.last_said(written(*asked, held, says)) == "Shall I?"
    assert wardenpanes.approves("yes, go ahead") and not wardenpanes.approves("no, leave it")
    assert not wardenpanes.approves("yes, but not now") and not wardenpanes.approves("hm")


def test_the_script_runs_where_the_package_cannot_be_imported(tmp_path):
    out = subprocess.run([sys.executable, "-E", "-S", "-B", str(wardenfleet.PANES)], cwd=tmp_path, capture_output=True,
                         text=True, timeout=30)
    assert out.returncode == 2 and out.stderr.startswith("usage: wardenpanes.py dialog|hold|suggest <state> <title>")


# The session, on the fleet's own tmux server.

def row_of(cfg):
    rows = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
    return next((row for row in rows if row["title"] == TITLE), None)


def keys(cfg, *typed):
    for key in typed:
        subprocess.run(["tmux", "send-keys", "-t", row_of(cfg)["tmux_session"], key],
                       env={**os.environ, **development_env(cfg)}, check=True, timeout=10)


def reading(cfg):
    return pinative.read_local(pinative.roots_of(cfg), wardenfleet.WARDEN.id)[0]


def entries(cfg):
    return [json.loads(line) for line in wardenfleet.record(cfg).read_text().splitlines()]


def results(cfg):
    return [(one["message"]["isError"], one["message"]["content"][0]["text"]) for one in entries(cfg)
            if (one.get("message") or {}).get("role") == "toolResult"]


def box(cfg):
    return wardenbox.read(wardenfleet.capture(cfg).split("\n"))


def test_the_session_is_no_part_of_the_fleet_until_it_is_asked_for(fleet_up):
    cfg = fleet_up
    assert row_of(cfg) is None and wardenfleet.WARDEN not in fleet.FLEET and fleet.status(cfg)["sessions"] == 5
    assert not wardenfleet.directory(cfg).exists() and not wardenfleet.runs(cfg)
    with pytest.raises(fleet.FleetError, match="no fixture session dev-warden"):
        fleet.rearm_menu(cfg, TITLE)                                 # it is opened by its own command


def test_hold_opens_a_pi_session_whose_waiting_call_the_gateways_own_reader_reads(fleet_up):
    cfg = fleet_up
    before = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    wardenfleet.hold(cfg)
    row = row_of(cfg)
    assert (row["tool"], row["status"], row["group"]) == ("pi", "running", "dev-fleet")
    (root,) = pinative.roots_of(cfg)
    assert wardenfleet.record(cfg).parent == root / wardenfleet.WARDEN.id   # where the development gateway reads
    read = reading(cfg)
    assert read.state == "none" and [(tool, arguments) for _, tool, arguments in read.waiting] == [
        ("bash", {"command": "git clean -fd"})]
    assert box(cfg) == Box("bash", 1, SAID)                          # and its pane is that call's dialog, whole
    assert wardenbox.asked_by(box(cfg), read.waiting) == read.waiting[0][0]
    after = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    assert [r for r in after["sessions"] if r["title"] != TITLE] == before["sessions"]
    assert fleet.status(cfg)["sessions"] == 5                        # the fleet's own five, as before
    with pytest.raises(fleet.FleetError, match="still held"):
        wardenfleet.hold(cfg)


@pytest.mark.parametrize("typed, error, head", [
    (("Enter",), False, "Removing fixture-scratch.txt"),
    (("Down", "Enter"), True, "pi-warden: the user declined this bash call"),
    (("Down", "Up", "Up", "Enter"), False, "Removing"),               # neither arrow goes round
    (("Down", "Down", "Enter"), True, "pi-warden: the user declined"),
    (("y", "n", "1", "Space", "Escape"), True, "pi-warden: the user declined"),   # no letter answers; Escape is No
])
def test_the_arrows_and_enter_answer_the_dialog_as_pi_warden_records_it(fleet_up, typed, error, head):
    cfg = fleet_up
    wardenfleet.hold(cfg)
    keys(cfg, *typed)
    until_sync(lambda: reading(cfg).waiting == () and box(cfg) is None)
    assert [(is_error, text.startswith(head)) for is_error, text in results(cfg)] == [(error, True)]
    assert shown(cfg, TITLE)["status"] == "waiting"


def test_two_held_calls_are_two_dialogs_and_nothing_is_written_until_the_second_is_answered(fleet_up):
    cfg = fleet_up
    wardenfleet.hold(cfg, two=True)
    first, second = reading(cfg).waiting
    assert wardenbox.asked_by(box(cfg), (first, second)) == first[0]
    keys(cfg, "Enter")
    until_sync(lambda: isinstance(box(cfg), Box) and box(cfg).said[0] == "git clean -fdx")
    assert box(cfg).pointer == 1 and reading(cfg).waiting == (first, second) and results(cfg) == []
    assert wardenbox.asked_by(box(cfg), (first, second)) == second[0]
    keys(cfg, "Down", "Enter")
    until_sync(lambda: reading(cfg).waiting == () and box(cfg) is None)
    assert [is_error for is_error, _ in results(cfg)] == [False, True]


def test_a_hold_with_no_dialog_is_read_from_the_record_alone_and_answered_by_what_is_typed(fleet_up):
    cfg = fleet_up
    wardenfleet.hold(cfg, steer=True)
    assert row_of(cfg)["status"] == "waiting" and box(cfg) is None
    read = reading(cfg)
    assert isinstance(read.asked, WardenHeld) and read.asked.said == wardenpanes.ASKS
    assert [(one.tool, one.command, one.reasons) for one in read.asked.calls] == [
        ("bash", "git clean -fd", wardenpanes.WHY)]
    no = wardenhold.decline_text(read.asked)
    subprocess.run(["tmux", "send-keys", "-t", row_of(cfg)["tmux_session"], "-l", "--", no],
                   env={**os.environ, **development_env(cfg)}, check=True, timeout=10)
    keys(cfg, "Enter")
    until_sync(lambda: reading(cfg).state == "none")
    assert reply_to(entries(cfg), read.asked.call_id) == no
    assert entries(cfg)[-1]["message"]["content"][0]["text"] == wardenpanes.LEFT_REPLY and len(results(cfg)) == 1
    with pytest.raises(fleet.FleetError, match="takes no --two"):
        wardenfleet.hold(cfg, steer=True, two=True)


def test_end_takes_the_session_away_whole_and_it_is_opened_anew(fleet_up):
    cfg = fleet_up
    wardenfleet.end(cfg)                                             # with none there, nothing to do
    wardenfleet.hold(cfg)
    directory = wardenfleet.directory(cfg)
    wardenfleet.end(cfg)
    assert row_of(cfg) is None and not directory.exists() and not wardenfleet.runs(cfg)
    assert wardenfleet.WARDEN.id not in json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["outputs"]
    wardenfleet.hold(cfg, steer=True)                                # and it is opened anew, in its other form
    assert isinstance(reading(cfg).asked, WardenHeld) and len(entries(cfg)) == 5
    fleet.down(cfg)
    fleet.up(cfg)                                                    # a fleet written again lists none
    assert row_of(cfg) is None
    wardenfleet.hold(cfg)                                            # and what the old one left is cleared
    assert len(entries(cfg)) == 3 and len(reading(cfg).waiting) == 1


def test_the_command_opens_it_in_each_form_and_ends_it(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "warden"]
    capsys.readouterr()
    for flags in (["--steer", "--two"], ["--end", "--two"], ["--end", "--steer"], ["--suggest", "--steer"],
                  ["--suggest", "--two"], ["--end", "--suggest"]):
        assert main([*argv, *flags]) == 1
        assert "dev-fleet warden takes --end alone, --steer without --two, and --suggest alone" in capsys.readouterr().err
    assert row_of(cfg) is None
    assert main(argv) == 0 and capsys.readouterr().out == "dev-warden: a held call waits for approval\n"
    assert len(reading(cfg).waiting) == 1
    assert main(argv) == 1 and "has a call still held" in capsys.readouterr().err
    keys(cfg, "Enter")
    until_sync(lambda: reading(cfg).waiting == ())
    assert main([*argv, "--two"]) == 0 and len(reading(cfg).waiting) == 2
    capsys.readouterr()
    assert main([*argv, "--end"]) == 0 and capsys.readouterr().out == "dev-warden: ended\n" and row_of(cfg) is None
    assert main([*argv, "--steer"]) == 0 and isinstance(reading(cfg).asked, WardenHeld)
    assert main([*argv, "--end"]) == 0
    capsys.readouterr()
    assert main([*argv, "--suggest"]) == 0 and capsys.readouterr().out == "dev-warden: a request for a reply waits\n"
    assert reading(cfg).asked.replies == (wardenpanes.SUGGESTED,)
    assert main([*argv, "--end"]) == 0 and main([*argv, "--end"]) == 0   # with none there, nothing to do


def test_hold_refuses_a_fleet_that_is_not_up_and_production(tmp_path):
    from tests.test_devfleet import dev
    cfg = dev(tmp_path)
    with pytest.raises(fleet.FleetError, match="not up"):
        wardenfleet.hold(cfg)
    wardenfleet.end(cfg)                                             # nothing there, and nothing done
    assert not (tmp_path / "fleet").exists()
    prod = dataclasses.replace(cfg, env="prod")
    for call in (wardenfleet.hold, wardenfleet.end):
        with pytest.raises(fleet.FleetError):
            call(prod)


# The development gateway, end to end: its reader reads the held call, and a tap answers it.

def gateway_over(cfg, tmp_path, monkeypatch):
    """A gateway's context over the fleet's own configuration, its reader of Pi sessions, its tmux and its
    agent-deck the fleet's, its catalog the fleet's own row of dev-warden, and its engine over sources that page
    nothing."""
    from agent_inbox.engine import Engine
    from agent_inbox.readers.run import run_json, run_text
    monkeypatch.setattr(native, "SETTLE_S", 0.05)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0.05)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0.05)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0.05)
    ctx = make_ctx(tmp_path / "gateway")
    ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=cfg.tmux_tmpdir, agent_deck=cfg.agent_deck,
                                  state_dir=cfg.state_dir)
    session = parse_session(row_of(cfg), "hera", None)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = run_text, run_json
    ctx.pinative = PiNative(ctx, roots=pinative.roots_of(cfg), claude_roots=(), remote=False)
    ctx.sources = FakeSources(now=ctx.clock.now(), sessions={session.id: session}, hosts=ctx.catalog.hosts(),
                              stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return ctx, session


def tick(ctx, rounds=1):
    async def go():
        for _ in range(rounds):
            await ctx.pinative.refresh_local()
        ctx.sources.now = ctx.clock.now()
        await ctx.engine.tick()
    run(go())


@pytest.mark.parametrize("choice, error, head", [("1", False, "Removing fixture-scratch.txt"),
                                                 ("2", True, "pi-warden: the user declined this bash call")])
def test_the_development_gateway_reads_the_dialog_and_answers_it_in_the_pane(fleet_up, tmp_path, monkeypatch, choice,
                                                                            error, head):
    cfg = fleet_up
    wardenfleet.hold(cfg)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    tick(ctx)
    assert ctx.db.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0   # the first reading: a call at work
    tick(ctx)
    asked = ctx.pinative.readings()[session.id][0].asked
    assert isinstance(asked, WardenAsked) and asked.call_id.startswith(CONFIRM_CALL)
    item = get_item(ctx.db, native_id(session.id, asked.call_id))
    assert is_dialog(item)
    assert (item["state"], item["stream"], item["risk"]["level"]) == ("open", "blocking", "protected")
    assert (item["ask"], item["command"]["text"]) == ("warden: allow this bash call?", "git clean -fd")
    assert item["context"] == "Why: " + wardenpanes.WHY and [one["label"] for one in item["options"]] == ["Yes", "No"]
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, choice)
    assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None)
    assert [(is_error, text.startswith(head)) for is_error, text in results(cfg)] == [(error, True)]
    assert get_item(ctx.db, item["id"])["state"] == "answered" and box(cfg) is None


def test_the_development_gateway_answers_each_of_two_dialogs_as_its_own_item(fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    wardenfleet.hold(cfg, two=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    tick(ctx, rounds=2)
    first = ctx.pinative.readings()[session.id][0].asked
    ctx.device = enrol(ctx)
    answer(ctx, get_item(ctx.db, native_id(session.id, first.call_id)), "1")
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed") and results(cfg) == []
    assert box(cfg).said[0] == "git clean -fdx" and box(cfg).pointer == 1    # the second dialog, untouched
    tick(ctx)
    second = ctx.pinative.readings()[session.id][0].asked
    assert second.call_id != first.call_id and second.command == "git clean -fdx"
    ctx.clock.t += 120
    answer(ctx, get_item(ctx.db, native_id(session.id, second.call_id)), "2")
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None)
    assert [is_error for is_error, _ in results(cfg)] == [False, True]


@pytest.mark.parametrize("choice, said, ran", [("1", wardenpanes.RAN_REPLY, True),
                                               ("2", wardenpanes.LEFT_REPLY, False)])
def test_the_development_gateway_answers_a_hold_by_one_message_that_agent_decks_stand_in_types(
        fleet_up, tmp_path, monkeypatch, choice, said, ran):
    cfg = fleet_up
    wardenfleet.hold(cfg, steer=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    ctx.switches.pause_path("conductor", "router_drift", ctx.clock.now())   # as with no approved copy: the own way
    tick(ctx)
    asked = ctx.pinative.readings()[session.id][0].asked
    item = get_item(ctx.db, native_id(session.id, asked.call_id))
    assert is_hold(item) and (item["ask"], item["command"]["text"]) == ("pi-warden held a bash call", "git clean -fd")
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, choice)
    assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None), receipt(ctx)
    sent = item["options"][int(choice) - 1]["description"].removeprefix("Sends: ")
    assert reply_to(entries(cfg), asked.call_id) == sent
    assert entries(cfg)[-1]["message"]["content"][0]["text"] == said
    assert (len(results(cfg)) == 2 and results(cfg)[-1][0] is False) is ran
    assert get_item(ctx.db, item["id"])["state"] == "answered"
    assert judge([json.dumps(one) for one in entries(cfg)], whole=True).state == "none"


# The agent's request for a reply word for word (CC-234; John's J264): the poll, one message, then /goal-resume.

def suggested_kinds(cfg):
    """What the record gained after the request, in order: each user's message by its text, each assistant's
    message by its text, and the goal's continuation event as `resumed`."""
    out, after = [], False
    for one in entries(cfg):
        message = one.get("message") or {}
        text = "".join(block.get("text", "") for block in message.get("content") or [] if isinstance(block, dict))
        if message.get("role") == "assistant" and text == wardenpanes.SUGGESTS:
            after = True
            continue
        if not after:
            continue
        if message.get("role") in ("user", "assistant"):
            out.append((message["role"], text))
        elif one.get("customType") == "pi-goal-event":
            out.append(("resumed", one["details"]["status"]))
    return out


def suggesting(cfg, tmp_path, monkeypatch):
    """The fleet's session with its request, its pane at its prompt, the direct route paused as with no approved copy,
    and the clock the wall's, by which the fixture writes its record: `(ctx, session)`."""
    wardenfleet.hold(cfg, suggest=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    ctx.clock.t = ctx.sources.now = time.time()
    ctx.switches.pause_path("conductor", "router_drift", ctx.clock.now())
    tick(ctx)
    ctx.device = enrol(ctx)
    return ctx, session


def rounds(ctx, done):
    """The gateway's rounds, a quarter of a second apart, the session listed anew at each, until `done`."""
    from agent_inbox.executors import goalresume

    async def go():
        for _ in range(120):
            await ctx.pinative.refresh_local()
            ctx.clock.t = ctx.sources.now = time.time()
            await ctx.engine.tick()
            await asyncio.gather(*list(goalresume._TASKS.values()))
            if done():
                return
            await asyncio.sleep(0.25)
        raise AssertionError("not within thirty seconds")
    run(go())


def test_his_words_go_into_the_fleets_session_at_work_and_wait_there_for_the_turns_end(fleet_up, tmp_path, monkeypatch):
    """A real tmux and a program that reads its keys, the gateway's own commands between them (CC-235)."""
    cfg = fleet_up
    ctx, session = suggesting(cfg, tmp_path, monkeypatch)
    send = lambda text: run(conductor.send(ctx, session, text, chat_id=f"chat:{session.id}", op="message"))
    assert send("Clean it, please.")["state"] == "sent"             # at rest: by agent-deck's stand-in, and its turn
    ctx.catalog.listed[session.id] = dataclasses.replace(session, status="running")
    words = "Then tidy its index,\nand say \"done\"."
    assert (send(words)["code"], send(wardenpanes.RESUME)["code"]) == ("queued", None)
    assert suggested_kinds(cfg) == [("user", "Clean it, please.")]
    states = lambda: [row["state"] for row in ctx.db.execute("SELECT state FROM conductor_sends ORDER BY rowid")]
    rounds(ctx, lambda: states() == ["replied"] * 3)
    assert suggested_kinds(cfg) == [
        ("user", "Clean it, please."), ("assistant", wardenpanes.TURN_DONE), ("user", words),
        ("assistant", wardenpanes.TURN_DONE), ("resumed", "active")]


def test_the_development_gateway_sends_the_reply_and_then_goal_resume_after_its_turn(fleet_up, tmp_path,
                                                                                    monkeypatch):
    from agent_inbox.executors import goalresume
    from agent_inbox.shape.suggestedask import is_suggested
    from agent_inbox.suggested import Suggested
    monkeypatch.setattr(goalresume, "EVERY_S", 0.2)
    monkeypatch.setattr(goalresume, "SETTLE_S", 1.0)  # the fixture's turn ends by the wall clock: a second will do
    cfg = fleet_up
    ctx, session = suggesting(cfg, tmp_path, monkeypatch)
    assert row_of(cfg)["status"] == "waiting"
    asked = ctx.pinative.readings()[session.id][0].asked
    assert isinstance(asked, Suggested) and asked.replies == (wardenpanes.SUGGESTED,)
    item = get_item(ctx.db, native_id(session.id, asked.call_id))
    assert is_suggested(item) and [one["label"] for one in item["options"]] == [
        "Send: " + wardenpanes.SUGGESTED, "Stay blocked"]
    status, _ = answer(ctx, item, "1")
    assert status == 202 and receipt(ctx)["state"] == "recorded", receipt(ctx)
    assert suggested_kinds(cfg)[:1] == [("user", wardenpanes.SUGGESTED)]
    rounds(ctx, lambda: ("resumed", "active") in suggested_kinds(cfg))
    assert suggested_kinds(cfg) == [("user", wardenpanes.SUGGESTED), ("assistant", wardenpanes.TURN_DONE),
                                    ("resumed", "active")]
    assert get_item(ctx.db, item["id"])["reason"]["text"].startswith("Answered 1")  # success says nothing more


def test_stay_blocked_on_the_fleets_request_sends_nothing(fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    wardenfleet.hold(cfg, suggest=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    tick(ctx)
    asked = ctx.pinative.readings()[session.id][0].asked
    item = get_item(ctx.db, native_id(session.id, asked.call_id))
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, "2")
    assert status == 202 and receipt(ctx)["state"] == "applied"
    tick(ctx)
    assert suggested_kinds(cfg) == [] and get_item(ctx.db, item["id"])["state"] == "answered"
    with pytest.raises(fleet.FleetError, match="takes neither --steer nor --two"):
        wardenfleet.hold(cfg, suggest=True, steer=True)
