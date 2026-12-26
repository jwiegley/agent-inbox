"""The fixture fleet's Codex session, dev-codex (`devfleet.codexfleet`; the contracts' C8.27): a Codex session
stopped in the dialog of its `request_user_input` call, with its rollout where the development gateway's own
reader of Codex sessions looks and its pane drawn as the real one was captured, so that the development gateway
reads the question itself, makes its item, and answers it as it answers a real session's. The session is no part of
the fleet that `up` starts: it is there only between `ask` and `end`. No Codex is run."""
import dataclasses
import json
import os
import subprocess
import sys

import pytest

from agent_inbox.cli import main
from agent_inbox.devfleet import codexfleet, codexpanes, fleet
from agent_inbox.executors import codexbox, native, nativecodex
from agent_inbox.executors.codexbox import Box
from agent_inbox.launch import development_env
from agent_inbox.readers import codexnative, pinative
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.codexnative import ASK_CALL, CodexApproval, CodexAsked, CodexRecords, judge, result_of
from agent_inbox.readers.pinative import PiNative
from agent_inbox.shape.codexask import is_approval, is_question
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.codexboxes import dialog as drawn_dialog
from tests.codexrecords import APPROVALS, COLOUR, FIX
from tests.fakes import FakeSources
from tests.helpers import enrol, make_ctx, run, until_sync
from tests.test_devfleet import decoy_tmux, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_native_answer import Catalog, answer, receipt

TITLE = "dev-codex"


# The dialog and the record as the pane makes them, with no tmux.

def test_the_panes_words_are_the_dialogs_own_as_the_gateways_reader_holds_them():
    assert (codexpanes.FOOT, codexpanes.POINTER) == (codexbox.FOOT, codexbox.POINTER)
    assert codexbox.HEAD.fullmatch(codexpanes.HEAD) and codexpanes.ASK_TOOL == codexnative.ASK_TOOL
    assert codexpanes.NONE == (codexbox.NONE_LABEL, codexbox.NONE_DESCRIPTION)
    (root,) = codexnative.CODEX_ROOTS[:1]
    assert codexpanes.CODEX.name == "codex" and root.name == ".codex"


def test_the_pane_draws_the_dialog_as_it_was_captured_and_the_gateways_reader_reads_it():
    for pointer, name in ((1, "question/open"), (2, "question/after_down_2"), (3, "question/after_up_from_1")):
        drawn = codexpanes.dialog_screen(COLOUR, pointer).split("\n")
        captured = FIX["screens"][name]["lines"]
        assert len(drawn) == len(captured) and drawn[-8:] == captured[-8:]   # the dialog, from its head to its end
        assert codexpanes.dialog_lines(COLOUR, pointer) == drawn_dialog(COLOUR, pointer)
        box = codexbox.read(drawn)
        assert isinstance(box, Box) and box.pointer == pointer and box.question == COLOUR["question"]
    assert codexbox.read(codexpanes.composer_screen(codexpanes.DONE).split("\n")) is None


def test_the_lines_that_the_pane_writes_read_as_the_captured_ones_do(tmp_path):
    record = tmp_path / "rollout.jsonl"
    asked = codexpanes.asking("call_1", "turn-1", 1796590982.0)

    def written(*more):
        record.write_text("".join(json.dumps(one) + "\n" for one in ({"type": "session_meta", "payload": {}},
                                                                    *asked, *more)))
        return [line.encode() for line in record.read_text().splitlines()]
    reading = judge(written(), whole=True)
    assert reading.state == "pending" and reading.asked.ids == ("colour",)
    assert codexpanes.pending(record) == ("call_1", "turn-1", codexpanes.QUESTION)
    done = written(*codexpanes.answered("call_1", "turn-1", codexpanes.QUESTION, "Green", 1796590990.0))
    assert judge(done, whole=True).state == "none" and codexpanes.pending(record) is None
    assert codexnative.answers_of(result_of(done, "call_1")) == {"colour": ("Green",)}
    captured = json.loads(FIX["records"]["question/answered"][12])["payload"]["output"]
    assert json.loads(captured).keys() == json.loads(result_of(done, "call_1")).keys()
    stopped = written(*codexpanes.answered("call_1", "turn-1", codexpanes.QUESTION, None, 1796590990.0))
    assert judge(stopped, whole=True).state == "none"
    assert result_of(stopped, "call_1").startswith("aborted by user")


def test_the_script_runs_where_the_package_cannot_be_imported(tmp_path):
    out = subprocess.run([sys.executable, "-E", "-S", "-B", str(codexfleet.PANES)], cwd=tmp_path, capture_output=True,
                         text=True, timeout=30)
    assert out.returncode == 2 and out.stderr.startswith("usage: codexpanes.py question|approval <state> <title>")


# The session, on the fleet's own tmux server.

def row_of(cfg):
    rows = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
    return next((row for row in rows if row["title"] == TITLE), None)


def keys(cfg, *typed):
    for key in typed:
        subprocess.run(["tmux", "send-keys", "-t", row_of(cfg)["tmux_session"], key],
                       env={**os.environ, **development_env(cfg)}, check=True, timeout=10)


def reading(cfg):
    session = parse_session(row_of(cfg), "hera", None)
    return CodexRecords(codexnative.roots_of(cfg)).read(session)


def lines(cfg):
    return [line.encode() for line in codexfleet.record(cfg).read_text().splitlines()]


def box(cfg):
    return codexbox.read(codexfleet.capture(cfg).split("\n"))


def test_the_session_is_no_part_of_the_fleet_until_it_is_asked_for(fleet_up):
    cfg = fleet_up
    assert row_of(cfg) is None and codexfleet.CODEX not in fleet.FLEET and fleet.status(cfg)["sessions"] == 5
    assert not codexfleet.record(cfg).exists() and not codexfleet.runs(cfg)


def test_ask_opens_a_codex_session_whose_question_the_gateways_own_reader_reads(fleet_up):
    cfg = fleet_up
    before = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    codexfleet.ask(cfg)
    row = row_of(cfg)
    assert (row["tool"], row["status"], row["group"]) == ("codex", "running", "dev-fleet")
    assert row["codex_session_id"] == codexfleet.thread(cfg)
    (root,) = codexnative.roots_of(cfg)
    assert root in codexfleet.record(cfg).parents                    # where the development gateway looks
    read = reading(cfg)
    assert read.state == "pending" and isinstance(read.asked, CodexAsked)
    shown_box = box(cfg)
    assert isinstance(shown_box, Box) and shown_box.pointer == 1 and codexbox.says(shown_box, read.asked.questions[0])
    after = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    assert [r for r in after["sessions"] if r["title"] != TITLE] == before["sessions"]
    assert fleet.status(cfg)["sessions"] == 5                        # the fleet's own five, as before
    with pytest.raises(fleet.FleetError, match="still open"):
        codexfleet.ask(cfg)


@pytest.mark.parametrize("typed, said", [
    (("Enter",), {"colour": ("Blue (Recommended)",)}),
    (("Down", "Enter"), {"colour": ("Green",)}),
    (("Up", "Up", "Enter"), {"colour": ("Green",)}),                 # the pointer goes round, over the client's own row
    (("Down", "Down", "Down", "Enter"), {"colour": ("Blue (Recommended)",)}),
    (("y", "x", "Space", "2"), {"colour": ("Green",)}),              # no letter answers; a digit takes its row at once
    (("Escape",), None),                                             # the turn interrupted: no answer
])
def test_the_keys_answer_the_dialog_as_the_real_one_was_seen_to(fleet_up, typed, said):
    cfg = fleet_up
    codexfleet.ask(cfg)
    call_id = reading(cfg).asked.call_id.removeprefix(ASK_CALL)
    keys(cfg, *typed)
    until_sync(lambda: reading(cfg).state == "none" and box(cfg) is None)
    assert codexnative.answers_of(result_of(lines(cfg), call_id)) == said
    assert shown(cfg, TITLE)["status"] == "waiting"


def test_end_takes_the_session_away_whole_and_it_is_opened_anew(fleet_up):
    cfg = fleet_up
    codexfleet.end(cfg)                                              # with none there, nothing to do
    codexfleet.ask(cfg)
    file = codexfleet.record(cfg)
    codexfleet.end(cfg)
    assert row_of(cfg) is None and not file.exists() and not codexfleet.runs(cfg)
    assert codexfleet.CODEX.id not in json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["outputs"]
    codexfleet.ask(cfg)
    keys(cfg, "Enter")
    until_sync(lambda: reading(cfg).state == "none")
    codexfleet.ask(cfg)                                              # a new turn of the same record
    assert reading(cfg).state == "pending" and len(lines(cfg)) == 10
    fleet.down(cfg)
    fleet.up(cfg)                                                    # a fleet written again lists none
    assert row_of(cfg) is None
    codexfleet.ask(cfg)                                              # and what the old one left is cleared
    assert len(lines(cfg)) == 4


def test_the_command_opens_it_and_ends_it(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "codex"]
    capsys.readouterr()
    assert main(argv) == 0 and capsys.readouterr().out == "dev-codex: a question waits for an answer\n"
    assert reading(cfg).state == "pending"
    assert main(argv) == 1 and "has a question still open" in capsys.readouterr().err
    assert main([*argv, "--end"]) == 0 and capsys.readouterr().out == "dev-codex: ended\n" and row_of(cfg) is None
    assert main([*argv, "--end"]) == 0                               # with none there, nothing to do


def test_ask_refuses_a_fleet_that_is_not_up_and_production(tmp_path):
    from tests.test_devfleet import dev
    cfg = dev(tmp_path)
    with pytest.raises(fleet.FleetError, match="not up"):
        codexfleet.ask(cfg)
    codexfleet.end(cfg)                                              # nothing there, and nothing done
    assert not (tmp_path / "fleet").exists()
    prod = dataclasses.replace(cfg, env="prod")
    for call in (codexfleet.ask, codexfleet.end):
        with pytest.raises(fleet.FleetError):
            call(prod)


# The development gateway, end to end: its reader reads the question, and a tap answers it.

def gateway_over(cfg, tmp_path, monkeypatch):
    """A gateway's context over the fleet's own configuration, its reader of Codex sessions, its tmux and its
    agent-deck the fleet's, its catalog the fleet's own row of dev-codex, and its engine over sources that page
    nothing."""
    from agent_inbox.engine import Engine
    from agent_inbox.readers.run import run_json, run_text
    monkeypatch.setattr(native, "SETTLE_S", 0.05)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0.05)
    ctx = make_ctx(tmp_path / "gateway")
    ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=cfg.tmux_tmpdir, agent_deck=cfg.agent_deck,
                                  state_dir=cfg.state_dir)
    session = parse_session(row_of(cfg), "hera", None)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = run_text, run_json
    ctx.pinative = PiNative(ctx, roots=pinative.roots_of(cfg), claude_roots=(), remote=False,
                            codex=CodexRecords(codexnative.roots_of(ctx.cfg)))
    ctx.sources = FakeSources(now=ctx.clock.now(), sessions={session.id: session}, hosts=ctx.catalog.hosts(),
                              stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return ctx, session


def tick(ctx):
    async def go():
        await ctx.pinative.refresh_local()
        ctx.sources.now = ctx.clock.now()
        await ctx.engine.tick()
    run(go())


@pytest.mark.parametrize("choice, label, arrows", [("1", "Blue (Recommended)", 2), ("2", "Green", 1)])
def test_the_development_gateway_reads_the_question_and_a_tap_answers_it(fleet_up, tmp_path, monkeypatch, choice,
                                                                         label, arrows):
    cfg = fleet_up
    codexfleet.ask(cfg)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    tick(ctx)
    call = reading(cfg).asked.call_id
    item = get_item(ctx.db, native_id(session.id, call))
    assert is_question(item) and item["state"] == "open" and item["ask"] == codexpanes.QUESTION["question"]
    assert [one["label"] for one in item["options"]] == ["Blue (Recommended)", "Green"]
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, choice)
    assert status == 202 and receipt(ctx)["state"] == "recorded"
    assert codexnative.answers_of(result_of(lines(cfg), call.removeprefix(ASK_CALL))) == {"colour": (label,)}
    audit = [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]
    assert [(one["status"], one.get("arrows")) for one in audit] == [("calling", None), ("answered", arrows)]
    tick(ctx)
    assert get_item(ctx.db, item["id"])["state"] == "answered" and box(cfg) is None


# The approval's dialog (C8.28).

APPROVE = {"cmd": codexpanes.COMMAND, "justification": codexpanes.REASON}


def test_the_approval_panes_words_are_the_dialogs_own_as_the_gateways_reader_holds_them():
    assert (codexpanes.RUN_TITLE, codexpanes.APPROVAL_FOOT) == (codexbox.RUN_TITLE, codexbox.APPROVAL_FOOT)
    assert (codexpanes.YES_ROW, codexpanes.NO_ROW) == (codexbox.YES, codexbox.NO)
    assert codexpanes.STANDING_ROW.startswith(codexbox.STANDING) and codexpanes.EXEC_TOOL == codexnative.EXEC_TOOL
    assert codexpanes.ABORTED_CALL.endswith(nativecodex.ABORTED)


def test_the_pane_draws_the_approval_as_it_was_captured_and_the_gateways_reader_reads_it():
    from tests.codexboxes import approval
    captured = {"cmd": "touch made-up-file.txt", "justification": "Make the made-up file?"}
    for pointer, name in ((1, "approval/open"), (2, "approval/after_down"), (3, "approval/after_down_2")):
        lines = APPROVALS["screens"][name]["lines"]
        assert codexpanes.approval_lines(captured, pointer) == lines[-len(codexpanes.approval_lines(captured, 1)):]
        assert codexpanes.approval_lines(APPROVE, pointer) == approval(APPROVE, pointer)
        box = codexbox.read_approval(codexpanes.approval_screen(APPROVE, pointer).split("\n"))
        assert isinstance(box, codexbox.Approval) and box.pointer == pointer
        assert codexbox.command_of(box) == ("local", codexpanes.REASON, codexpanes.COMMAND)
    assert codexbox.read_approval(codexpanes.composer_screen(codexpanes.DONE).split("\n")) is None


def test_the_lines_that_the_approval_pane_writes_read_as_the_captured_ones_do(tmp_path):
    record = tmp_path / "rollout.jsonl"
    asked = codexpanes.approving("call_1", "turn-1", 1796590982.0)

    def written(*more):
        record.write_text("".join(json.dumps(one) + "\n" for one in ({"type": "session_meta", "payload": {}},
                                                                    *asked, *more)))
        return [line.encode() for line in record.read_text().splitlines()]
    reading = judge(written(), whole=True)
    assert reading.state == "none" and reading.waiting == (("call_1", "exec_command", {
        "cmd": codexpanes.COMMAND, "sandbox_permissions": "require_escalated", "justification": codexpanes.REASON}),)
    assert codexpanes.waiting(record)[0] == "call_1" and codexpanes.pending(record) is None
    ran = written(*codexpanes.decided("call_1", "turn-1", True, 1796590990.0))
    assert judge(ran, whole=True).waiting == () and codexpanes.waiting(record) is None
    assert nativecodex.approval_outcome(1, result_of(ran, "call_1"), True) == ("answered", None)
    stopped = written(*codexpanes.decided("call_1", "turn-1", False, 1796590990.0))
    assert nativecodex.approval_outcome(2, result_of(stopped, "call_1"), True) == ("answered", None)
    captured = [line.encode() for line in APPROVALS["records"]["approval_no/declined"]]
    assert result_of(captured, "call_fixture_a2").endswith(nativecodex.ABORTED)


def approval_box(cfg):
    return codexbox.read_approval(codexfleet.capture(cfg).split("\n"))


@pytest.mark.parametrize("typed, yes", [
    (("Enter",), True), (("Up", "Enter"), False), (("Down", "Down", "Down", "Enter"), True),
    (("y",), True), (("p",), True), (("3",), False), (("x", "Space", "Escape"), False),
])
def test_the_keys_answer_the_approval_as_the_real_one_was_seen_to(fleet_up, typed, yes):
    cfg = fleet_up
    codexfleet.ask(cfg, approval=True)
    assert row_of(cfg)["status"] == "running" and isinstance(approval_box(cfg), codexbox.Approval)
    (call_id, _, arguments), = reading(cfg).waiting
    assert codexbox.asked_by(approval_box(cfg), reading(cfg).waiting) == call_id and arguments["cmd"] == "touch " \
        "fixture-scratch.txt"
    with pytest.raises(fleet.FleetError, match="still open"):
        codexfleet.ask(cfg)
    keys(cfg, *typed)
    until_sync(lambda: reading(cfg).waiting == () and approval_box(cfg) is None)
    assert result_of(lines(cfg), call_id).endswith(nativecodex.ABORTED) is not yes
    assert shown(cfg, TITLE)["status"] == "waiting"


def test_the_command_opens_an_approval_and_refuses_it_with_end(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "codex"]
    capsys.readouterr()
    assert main([*argv, "--end", "--approval"]) == 1 and "takes --end alone" in capsys.readouterr().err
    assert row_of(cfg) is None
    assert main([*argv, "--approval"]) == 0
    assert capsys.readouterr().out == "dev-codex: a command waits for approval\n" and len(reading(cfg).waiting) == 1
    assert main([*argv, "--end"]) == 0


@pytest.mark.parametrize("choice, typed, aborted", [("1", ["Enter"], False), ("2", ["Up", "Enter"], True)])
def test_the_development_gateway_reads_the_approval_and_a_tap_answers_it(fleet_up, tmp_path, monkeypatch, choice,
                                                                         typed, aborted):
    cfg = fleet_up
    codexfleet.ask(cfg, approval=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    tick(ctx)
    assert ctx.db.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0   # the first reading: a call at work
    tick(ctx)
    asked = ctx.pinative.readings()[session.id][0].asked
    assert isinstance(asked, CodexApproval)
    item = get_item(ctx.db, native_id(session.id, asked.call_id))
    assert is_approval(item)
    assert item["context"].endswith(f"Directory: `{codexpanes.DIRECTORY}`")   # where it runs, by its turn (CC-174)
    assert (item["state"], item["stream"], item["risk"]["level"], item["risk"]["rule"]) == (
        "open", "blocking", "risky", "codex-approval")
    assert (item["ask"], item["command"]["text"]) == ("Would you like to run the following command?",
                                                      codexpanes.COMMAND)
    assert [one["label"] for one in item["options"]] == ["Yes, proceed", "No, and tell Codex what to do differently"]
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, choice)
    assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None)
    call_id = asked.call_id.removeprefix(codexnative.APPROVAL_CALL)
    assert result_of(lines(cfg), call_id).endswith(nativecodex.ABORTED) is aborted
    audit = [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]
    assert [(one["status"], one.get("arrows")) for one in audit] == [("calling", None), ("answered", len(typed) - 1)]
    assert get_item(ctx.db, item["id"])["state"] == "answered" and approval_box(cfg) is None


# A patch's approval, of a given size (CC-177): what the page's own cases stand up.

def own_of(cmd):
    return cmd[cmd.index("*** Begin Patch"):cmd.index("*** End Patch") + len("*** End Patch")]


def test_the_patch_panes_words_are_the_dialogs_own_and_its_drawing_the_captured_one():
    from tests.codexboxes import approval
    assert codexpanes.EDIT_TITLE == codexbox.EDIT_TITLE and codexpanes.PATCH_ROW.startswith(codexbox.STANDING)
    arguments = {"cmd": codexpanes.patch_of(60)}
    for pointer in (1, 2, 3):
        drawn = codexpanes.approval_lines(arguments, pointer)
        assert drawn == approval(arguments, pointer, work=codexpanes.DIRECTORY)   # which the captures hold
        box = codexbox.read_approval(codexpanes.approval_screen(arguments, pointer).split("\n"))
        assert isinstance(box, codexbox.Approval) and (box.kind, box.pointer) == ("edits", pointer)
        assert box.rows == (codexbox.YES, codexpanes.PATCH_ROW, codexbox.NO)
        assert codexbox.destinations_of(box) == (f"{codexpanes.DIRECTORY}/{codexpanes.PATCH_FILE}",)
        assert codexbox.asked_by(box, (("call_1", "exec_command", arguments),)) == "call_1"
    assert codexpanes.approval_lines(APPROVE, 1)[0] == codexbox.RUN_TITLE   # a command's, as it was


@pytest.mark.parametrize("count", [4, 60, 61, 400, 401, 1000])
def test_a_patch_of_a_given_number_of_lines_is_that_many_and_within_the_items_bound_up_to_400(count):
    from agent_inbox.shape import codexask
    cmd = codexpanes.patch_of(count)
    own = own_of(cmd)
    assert codexbox.files_of(cmd) == (codexpanes.PATCH_FILE,) and len(own.split("\n")) == count
    assert all(len(line) == 99 and line.startswith("+A made-up line") for line in own.split("\n")[2:-1])
    assert len(set(own.split("\n"))) == count                         # each line its own
    whole = count <= codexask.PATCH_LINES_MOST
    assert codexask._patch(cmd)[2] is whole and (not whole or len(own) <= codexask.PATCH_MOST)
    if count == 400:
        assert 39_000 < len(own) <= 40_000                           # near the characters' bound too
    with pytest.raises(ValueError):
        codexpanes.patch_of(3)


def test_the_lines_that_the_patch_pane_writes_read_as_a_patchs_do(tmp_path):
    record = tmp_path / "rollout.jsonl"
    asked = codexpanes.approving("call_1", "turn-1", 1796590982.0, patch_lines=61)

    def written(*more):
        record.write_text("".join(json.dumps(one) + "\n" for one in ({"type": "session_meta", "payload": {}},
                                                                    *asked, *more)))
        return [line.encode() for line in record.read_text().splitlines()]
    reading = judge(written(), whole=True)
    assert reading.waiting == (("call_1", "exec_command", {"cmd": codexpanes.patch_of(61)}),)
    assert reading.where == codexpanes.DIRECTORY and codexpanes.waiting(record)[0] == "call_1"
    applied = written(*codexpanes.decided("call_1", "turn-1", True, 1796590990.0, applied=True))
    assert judge(applied, whole=True).waiting == () and codexpanes.PATCH_FILE in result_of(applied, "call_1")
    assert result_of(applied, "call_1") == codexpanes.APPLIED
    captured = [line.encode() for line in APPROVALS["records"]["patch/approved"]]
    assert result_of(captured, "call_fixture_p1") == codexpanes.APPLIED.replace(codexpanes.PATCH_FILE,
                                                                                "made-up-note.txt")
    assert nativecodex.approval_outcome(1, result_of(applied, "call_1"), True) == ("answered", None)
    stopped = written(*codexpanes.decided("call_1", "turn-1", False, 1796590990.0, applied=True))
    assert nativecodex.approval_outcome(2, result_of(stopped, "call_1"), True) == ("answered", None)


@pytest.mark.parametrize("typed, yes", [(("Enter",), True), (("Up", "Enter"), False), (("a",), True),
                                        (("p", "Escape"), False), (("y",), True)])
def test_the_keys_answer_the_patchs_approval_by_its_own_rows(fleet_up, typed, yes):
    cfg = fleet_up
    codexfleet.ask(cfg, approval=True, patch_lines=60)
    box = approval_box(cfg)
    assert isinstance(box, codexbox.Approval) and box.kind == "edits"
    (call_id, _, arguments), = reading(cfg).waiting
    assert codexbox.asked_by(box, reading(cfg).waiting) == call_id and arguments == {"cmd": codexpanes.patch_of(60)}
    keys(cfg, *typed)
    until_sync(lambda: reading(cfg).waiting == () and approval_box(cfg) is None)
    assert result_of(lines(cfg), call_id).endswith(nativecodex.ABORTED) is not yes
    assert (result_of(lines(cfg), call_id) == codexpanes.APPLIED) is yes


@pytest.mark.parametrize("count", [60, 61, 400, 401])
def test_the_development_gateway_serves_a_patch_of_each_size_and_answers_what_it_shows_whole(fleet_up, tmp_path,
                                                                                         monkeypatch, count):
    cfg = fleet_up
    codexfleet.ask(cfg, approval=True, patch_lines=count)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    tick(ctx)
    tick(ctx)
    asked = ctx.pinative.readings()[session.id][0].asked
    assert isinstance(asked, CodexApproval) and asked.kind == "edits" and asked.files == (codexpanes.PATCH_FILE,)
    item = get_item(ctx.db, native_id(session.id, asked.call_id))
    own = own_of(codexpanes.patch_of(count))
    path = f"{codexpanes.DIRECTORY}/{codexpanes.PATCH_FILE}"
    assert item["ask"] == "Would you like to make the following edits?" and item["command"] is None
    assert item["context"].startswith(f"Files:\n\n- `{path}`\n\n```text\n*** Begin Patch\n")
    ctx.device = enrol(ctx)
    call_id = asked.call_id.removeprefix(codexnative.APPROVAL_CALL)
    if count <= 400:
        assert item["context"] == f"Files:\n\n- `{path}`\n\n```text\n{own}\n```"   # every line of it
        assert item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])
        status, _ = answer(ctx, item, "1")
        assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None)
        assert result_of(lines(cfg), call_id) == codexpanes.APPLIED and approval_box(cfg) is None
    else:
        assert item["context"].endswith(f"Shown: the first 400 of the patch's {count} lines. Not shown: 1.")
        assert item["marks"]["needs_pane"] is not None and not any(one["enabled"] for one in item["options"])
        status, _ = answer(ctx, item, "1")
        assert status != 202 and result_of(lines(cfg), call_id) is None
        assert isinstance(approval_box(cfg), codexbox.Approval)       # it stands, for the terminal


def test_the_command_opens_a_patch_of_a_given_size_and_says_how_it_is_asked(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "codex"]
    capsys.readouterr()
    for refused, why in ((["--patch-lines", "400"], "takes --patch-lines with --approval"),
                         (["--approval", "--patch-lines", "3"], "a patch has four lines at the least"),
                         (["--end", "--patch-lines", "400"], "takes --end alone")):
        assert main([*argv, *refused]) == 1 and why in capsys.readouterr().err
        assert row_of(cfg) is None
    assert main([*argv, "--approval", "--patch-lines", "400"]) == 0
    chars = len(own_of(codexpanes.patch_of(400)))
    assert capsys.readouterr().out == f"dev-codex: a patch of 400 lines ({chars} characters) waits for approval\n"
    assert reading(cfg).waiting[0][2] == {"cmd": codexpanes.patch_of(400)}
    assert main([*argv, "--end"]) == 0
