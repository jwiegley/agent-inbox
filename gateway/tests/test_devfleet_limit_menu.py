"""The fixture fleet's limit-menu session, dev-limit (`devfleet.fleet.limit_menu`): a Claude session at its usage
limit, with its transcript where the development gateway's own reader of transcripts looks
(`readers.claudenative.roots_of`), ending in the program's own notice of the limit, and its pane drawn as Claude
Code draws its rate-limit options menu, so that the development gateway reads the menu itself, makes its item,
and answers it in the pane by Down, Up and Enter as it answers a real session's (C8.24). The session is no part of
the fleet that `up` starts: it is there only between `limit_menu` and `end_limit_menu`."""
import dataclasses
import json
import os
import subprocess
from pathlib import Path

import pytest

from agent_inbox.cli import main
from agent_inbox.devfleet import fleet, panes
from agent_inbox.engine import Engine
from agent_inbox.executors import limitbox, native
from agent_inbox.executors.limitbox import Box
from agent_inbox.launch import development_env
from agent_inbox.readers import claudenative
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.claudenative import LIMIT_CALL, LimitAsked
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.run import run_text
from agent_inbox.shape.limitmenu import LIMIT_RULE, is_limit, typed
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.vocab import ANSWER_IN_PANE
from tests.fakes import FakeSources
from tests.helpers import enrol, make_ctx, run, until_sync
from tests.test_devfleet import decoy_tmux, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_native_answer import Catalog, answer, receipt

TITLE = "dev-limit"
CAPTURED = json.loads((Path(__file__).parent / "fixtures" / "limit_menu.json").read_text())
ROWS = panes.LIMIT_ROWS
STOP, WAIT, FUNDS = ROWS


# The menu as the pane draws it, with no tmux.

def test_the_panes_words_are_the_menus_own_as_the_gateways_reader_holds_them():
    assert (panes.LIMIT_TITLE, panes.LIMIT_FOOT, panes.LIMIT_RULE) == (limitbox.TITLE, limitbox.FOOT, limitbox.RULE)
    assert panes.MARKER == limitbox.POINTER and panes.LIMIT_ERROR == claudenative.LIMIT_ERROR
    assert [bool(typed(label)) for label in ROWS] == [True, True, False]     # the third adds funds: never taken
    assert ROWS[panes.LIMIT_FUNDS_ROW - 1] == FUNDS and "funds" in FUNDS


def test_the_drawn_menu_is_the_captured_one_line_for_line_and_the_gateways_reader_reads_it():
    drawn = panes.limit_screen(panes.LIMIT_SAID, ROWS, 1, width=CAPTURED["width"]).split("\n")
    assert drawn[1:] == CAPTURED["limit"]                            # the coordinator's nine lines of a real one
    for pointer in (1, 2, 3):
        drawn = panes.limit_screen(panes.LIMIT_SAID, ROWS, pointer, height=40).split("\n")
        assert len(drawn) == 40 and limitbox.read(drawn) == Box(limitbox.TITLE, ROWS, pointer)
        assert limitbox.read(panes.limit_screen(panes.LIMIT_SAID, ROWS, pointer).split("\n")) == "short"
        assert all(len(line) <= panes.PANE_WIDTH for line in drawn)
    assert limitbox.read(panes.limit_closed(panes.LIMIT_SAID).split("\n")) is None   # and with the menu gone, none


def test_the_notice_that_the_fleet_writes_is_the_witness_and_the_pane_takes_it_for_one(tmp_path):
    notice = fleet.limit_notice(panes.LIMIT_SAID, parent="p", session_uuid="s", now=1796385811.0)
    lines = [json.dumps(one) for one in ({"type": "user", "uuid": "p", "isSidechain": False, "sessionId": "s",
                                          "timestamp": notice["timestamp"],
                                          "message": {"role": "user", "content": "Go on."}}, notice)]
    reading = claudenative.judge(lines, whole=True)
    assert reading.state == "none" and reading.limit is not None
    assert (reading.limit.record_id, reading.limit.said) == (notice["uuid"], panes.LIMIT_SAID)
    transcript = tmp_path / "t.jsonl"
    ledger = json.dumps({"type": "artifact-autoreact-ledger", "v": 1, "sessionId": "s", "artifacts": []})
    transcript.write_text("\n".join([*lines, ledger]) + "\n")      # the program's own record after it has no uuid
    assert panes.open_limit(transcript) == panes.LIMIT_SAID
    transcript.write_text("\n".join([*lines, lines[0]]) + "\n")       # the conversation went on
    assert panes.open_limit(transcript) is None
    transcript.write_text("")
    assert panes.open_limit(transcript) is None


# The session, on the fleet's own tmux server.

def row_of(cfg):
    rows = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
    return next((row for row in rows if row["title"] == TITLE), None)


def keys(cfg, *typed_keys):
    for key in typed_keys:
        subprocess.run(["tmux", "send-keys", "-t", row_of(cfg)["tmux_session"], key],
                       env={**os.environ, **development_env(cfg)}, check=True, timeout=10)


def transcript(cfg):
    return Path(row_of(cfg)["transcript_path"])


def reading(cfg):
    return claudenative.judge(transcript(cfg).read_text().splitlines(), whole=True)


def box(cfg):
    return limitbox.read(fleet.capture(cfg, TITLE).split("\n"))


def tripwire(cfg):
    return cfg.state_dir / "fleet" / panes.LIMIT_FUNDS_TRIPWIRE


def test_the_session_is_no_part_of_the_fleet_until_it_is_asked_for(fleet_up):
    cfg = fleet_up
    assert row_of(cfg) is None and fleet.LIMIT_MENU not in fleet.FLEET and fleet.status(cfg)["sessions"] == 5
    with pytest.raises(fleet.FleetError, match="dev-fleet limit-menu"):
        fleet.rearm_menu(cfg, TITLE)                                 # it is opened by its own command


def test_limit_menu_opens_a_claude_session_at_its_limit_with_the_menu_whole_in_its_pane(fleet_up):
    cfg = fleet_up
    before = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    fleet.limit_menu(cfg)
    row = row_of(cfg)
    assert (row["tool"], row["group"]) == ("claude", "dev-fleet")
    (root,) = claudenative.roots_of(cfg)
    assert root in transcript(cfg).parents                           # where the development gateway reads
    witnessed = reading(cfg)
    assert witnessed.state == "none" and witnessed.limit.said == panes.LIMIT_SAID
    assert box(cfg) == Box(limitbox.TITLE, ROWS, 1)                  # and its pane is the menu, whole
    after = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())
    assert [r for r in after["sessions"] if r["title"] != TITLE] == before["sessions"]
    assert {key: value for key, value in after["outputs"].items() if key != fleet.LIMIT_MENU.id} == before["outputs"]
    assert fleet.status(cfg)["sessions"] == 5                        # the fleet's own five, as before
    assert not [q for q in fleet.questions(cfg) if q["where"] == f"local/{TITLE}"]   # the scanner pages none of it
    with pytest.raises(fleet.FleetError, match="still open"):
        fleet.limit_menu(cfg)


@pytest.mark.parametrize("typed_keys, stands", [(("Down", "Up", "Enter"), 1), (("Down", "Enter"), 2)])
def test_the_arrows_and_enter_take_a_row_and_close_the_menu_and_the_transcript_gains_nothing(fleet_up, typed_keys,
                                                                                            stands):
    cfg = fleet_up
    fleet.limit_menu(cfg)
    before = transcript(cfg).read_bytes()
    keys(cfg, *typed_keys[:-1])
    until_sync(lambda: box(cfg) == Box(limitbox.TITLE, ROWS, stands))
    keys(cfg, typed_keys[-1])
    until_sync(lambda: box(cfg) is None)
    assert transcript(cfg).read_bytes() == before                    # as a real one was seen to write nothing
    assert reading(cfg).limit is not None and not tripwire(cfg).exists()
    assert shown(cfg, TITLE)["substate"] == "idle-at-empty-prompt"


def test_up_stops_at_the_first_row_down_goes_round_and_the_row_that_adds_funds_only_trips_the_wire(fleet_up):
    cfg = fleet_up
    fleet.limit_menu(cfg)
    keys(cfg, "Up")                                                  # above the first row there is none
    keys(cfg, "Down")
    until_sync(lambda: box(cfg) == Box(limitbox.TITLE, ROWS, 2))
    keys(cfg, "Down", "Down", "Down")                                # the third, round to the first, the second
    until_sync(lambda: box(cfg) == Box(limitbox.TITLE, ROWS, 2))
    keys(cfg, "Down")
    until_sync(lambda: box(cfg) == Box(limitbox.TITLE, ROWS, 3))
    assert not tripwire(cfg).exists()
    keys(cfg, "Enter")                                               # never the gateway's: the fixture's tripwire
    until_sync(tripwire(cfg).exists)
    assert box(cfg) == Box(limitbox.TITLE, ROWS, 3)                  # and the menu stays


@pytest.mark.parametrize("key, trips", [("1", False), ("2", False), ("3", True), ("Escape", False)])
def test_a_digit_takes_its_row_at_once_and_escape_cancels_which_is_why_the_gateway_sends_neither(fleet_up, key, trips):
    cfg = fleet_up
    fleet.limit_menu(cfg)
    keys(cfg, key)
    if trips:
        until_sync(tripwire(cfg).exists)
        assert box(cfg) is not None
    else:
        until_sync(lambda: box(cfg) is None)
        assert not tripwire(cfg).exists()


def test_a_menu_closed_is_followed_by_a_fresh_one_under_a_notice_of_its_own(fleet_up):
    cfg = fleet_up
    fleet.limit_menu(cfg)
    first = reading(cfg).limit.record_id
    keys(cfg, "Enter")
    until_sync(lambda: box(cfg) is None)
    fleet.limit_menu(cfg)
    second = reading(cfg).limit.record_id
    assert second != first and box(cfg) == Box(limitbox.TITLE, ROWS, 1)
    assert len(transcript(cfg).read_text().splitlines()) == 6        # a prompt, a notice and a ledger, twice
    assert len([row for row in json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
                if row["title"] == TITLE]) == 1


def test_end_limit_menu_takes_the_session_away_whole_and_a_fleet_written_again_has_none(fleet_up):
    cfg = fleet_up
    fleet.end_limit_menu(cfg)                                        # with none there, nothing to do
    fleet.limit_menu(cfg)
    keys(cfg, "3")
    until_sync(tripwire(cfg).exists)
    path = transcript(cfg)
    fleet.end_limit_menu(cfg)
    assert row_of(cfg) is None and not path.exists() and not tripwire(cfg).exists()
    assert fleet.LIMIT_MENU.id not in json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["outputs"]
    gone = subprocess.run(["tmux", "has-session", "-t", "agentdeck_dev-limit_de0e0008"],
                          env={**os.environ, **development_env(cfg)}, capture_output=True, timeout=10)
    assert gone.returncode != 0 and fleet.status(cfg)["sessions"] == 5
    fleet.limit_menu(cfg)                                            # and it is opened anew, with one notice
    assert len(transcript(cfg).read_text().splitlines()) == 3
    fleet.down(cfg)
    fleet.up(cfg)                                                    # a fleet written again lists none, and holds
    assert row_of(cfg) is None and not path.exists()                 # no transcript of a session it does not list


def test_the_command_opens_it_and_ends_it(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "limit-menu"]
    capsys.readouterr()
    assert main(argv) == 0 and capsys.readouterr().out == "dev-limit: the limit's menu is open\n"
    assert box(cfg) == Box(limitbox.TITLE, ROWS, 1)
    assert main(argv) == 1 and "has its menu still open" in capsys.readouterr().err
    assert main([*argv, "--end"]) == 0 and capsys.readouterr().out == "dev-limit: ended\n" and row_of(cfg) is None
    assert main([*argv, "--end"]) == 0                               # with none there, nothing to do


def test_limit_menu_refuses_a_fleet_that_is_not_up_and_production(tmp_path):
    from tests.test_devfleet import dev
    cfg = dev(tmp_path)
    with pytest.raises(fleet.FleetError, match="not up"):
        fleet.limit_menu(cfg)
    fleet.end_limit_menu(cfg)                                        # nothing there, and nothing done
    assert not (tmp_path / "fleet").exists()
    prod = dataclasses.replace(cfg, env="prod")
    for call in (fleet.limit_menu, fleet.end_limit_menu):
        with pytest.raises(fleet.FleetError):
            call(prod)


# The development gateway, end to end: its reader reads the menu, and a tap answers it in the pane.

def gateway_over(cfg, tmp_path, monkeypatch):
    """A gateway's context over the fleet's own configuration, its reader of transcripts and its tmux the real
    ones, its catalog the fleet's own row of dev-limit, and its engine over sources that page nothing."""
    monkeypatch.setattr(native, "SETTLE_S", 0.05)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0.05)
    ctx = make_ctx(tmp_path / "gateway")
    ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=cfg.tmux_tmpdir)
    session = parse_session(row_of(cfg), "hera", None)
    ctx.catalog = Catalog(session)
    ctx.run_text = run_text
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=claudenative.roots_of(cfg), remote=False)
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


@pytest.mark.parametrize("choice", ["1", "2"])
def test_the_development_gateway_reads_the_menu_and_answers_it_in_the_pane(fleet_up, tmp_path, monkeypatch, choice):
    cfg = fleet_up
    fleet.limit_menu(cfg)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    before = transcript(cfg).read_bytes()
    call_id = LIMIT_CALL + reading(cfg).limit.record_id
    tick(ctx)
    asked = ctx.pinative.readings()[session.id][0].asked
    assert asked == LimitAsked(call_id, reading(cfg).limit.at, panes.LIMIT_SAID, limitbox.TITLE, ROWS, 1)
    item = get_item(ctx.db, native_id(session.id, call_id))
    assert is_limit(item) and (item["state"], item["stream"]) == ("open", "blocking")
    assert (item["risk"]["level"], item["risk"]["rule"]) == ("protected", LIMIT_RULE)
    assert [(one["label"], one["enabled"], one["disabled_reason"]) for one in item["options"]] == [
        (STOP, True, None), (WAIT, True, None), (FUNDS, False, ANSWER_IN_PANE)]
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, choice)
    assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "menu_closed")
    assert get_item(ctx.db, item["id"])["state"] == "answered" and box(cfg) is None
    assert transcript(cfg).read_bytes() == before and not tripwire(cfg).exists()
    tick(ctx)                                                        # and the next round makes no question of it
    assert ctx.pinative.readings()[session.id][0].state == "none"
    assert get_item(ctx.db, item["id"])["state"] == "answered"


def test_the_development_gateway_never_takes_the_row_that_adds_funds(fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    fleet.limit_menu(cfg)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    tick(ctx)
    item = get_item(ctx.db, native_id(session.id, LIMIT_CALL + reading(cfg).limit.record_id))
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, "3")
    assert status != 202 and box(cfg) == Box(limitbox.TITLE, ROWS, 1) and not tripwire(cfg).exists()
    assert get_item(ctx.db, item["id"])["state"] == "open"
