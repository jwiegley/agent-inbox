# gateway/tests/test_devfleet_socket.py
"""The fixture fleet's Pi session on a second tmux server (CC-182): `dev-fleet warden --socket` starts dev-warden on
a server of the fleet's own tmux directory that is not the default one, and lists it with `tmux_socket_name`, as
agent-deck lists a session that its window started. The development gateway reads its held question from its
screen on that server, makes an item that is answerable, and types his answer into that server's pane; a row
whose socket's name is not well formed, and one that names no socket for a session that is on another server,
are no terminal."""
import json
import os
import subprocess

import pytest

from agent_inbox.cli import main
from agent_inbox.devfleet import fake_cli, fleet, wardenfleet, wardenpanes
from agent_inbox.launch import development_env
from agent_inbox.readers.wardenheld import CONFIRM_CALL, WardenAsked, reply_to
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardendialog import is_dialog
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import NO_TERMINAL
from tests.helpers import enrol
from tests.test_devfleet import decoy_tmux, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_devfleet_warden import SAID, TITLE, box, entries, gateway_over, results, row_of, tick
from tests.test_native_answer import answer, receipt

SOCKET = fake_cli.WINDOW_SOCKET


def tmux(cfg, *words):
    """tmux on a server of the fleet's own tmux directory, and of no other: its exit status and what it said."""
    done = subprocess.run(["tmux", *words], env={**os.environ, **development_env(cfg)}, capture_output=True,
                          text=True, timeout=10)
    return done.returncode, done.stdout


def names(cfg, *server):
    code, said = tmux(cfg, *server, "list-sessions", "-F", "#{session_name}")
    return set(said.split()) if code == 0 else None  # None for a server that does not run


def relisted(cfg, **changes):
    """dev-warden's row of fleet.json with `changes`, a key given None taken out: as agent-deck would list it."""
    file = cfg.state_dir / "fleet/fleet.json"
    doc = json.loads(file.read_text())
    for row in doc["sessions"]:
        if row["title"] == TITLE:
            for key, value in changes.items():
                row.pop(key, None) if value is None else row.__setitem__(key, value)
    file.write_text(json.dumps(doc))


# The session, on the fleet's second server.

def test_the_session_is_started_on_the_second_server_and_listed_with_its_sockets_name(fleet_up):
    cfg = fleet_up
    assert names(cfg, "-L", SOCKET) is None  # no second server until a session is asked for on it
    wardenfleet.hold(cfg, socket=True)
    row = row_of(cfg)
    assert (row["tmux_socket_name"], row["tool"]) == (SOCKET, "pi")
    assert names(cfg, "-L", SOCKET) == {row["tmux_session"]}
    assert row["tmux_session"] not in names(cfg) and len(names(cfg)) == 5  # the default server: the fleet's five
    assert wardenfleet.runs(cfg) and box(cfg).tool == "bash"  # its dialog, read from the server it is on
    assert fleet.status(cfg)["sessions"] == 5
    with pytest.raises(fleet.FleetError, match="other tmux server"):
        wardenfleet.hold(cfg)  # it stays on the server it was made on
    wardenfleet.end(cfg)
    assert row_of(cfg) is None and names(cfg, "-L", SOCKET) in (None, set()) and len(names(cfg)) == 5
    wardenfleet.hold(cfg)  # and made again on the default one, its row names no socket
    assert "tmux_socket_name" not in row_of(cfg) and row_of(cfg)["tmux_session"] in names(cfg)
    with pytest.raises(fleet.FleetError, match="other tmux server"):
        wardenfleet.hold(cfg, socket=True)


def test_down_kills_the_second_server_too(fleet_up):
    cfg = fleet_up
    wardenfleet.hold(cfg, socket=True)
    assert names(cfg, "-L", SOCKET)
    fleet.down(cfg)
    assert names(cfg, "-L", SOCKET) is None and names(cfg) is None
    fleet.down(cfg)  # and where neither runs, nothing fails


def test_the_command_takes_socket_and_refuses_it_with_end(fleet_up, capsys):
    cfg = fleet_up
    assert main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "warden", "--socket"]) == 0
    assert capsys.readouterr().out == "dev-warden: a held call waits for approval\n"
    assert row_of(cfg)["tmux_socket_name"] == SOCKET
    assert main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "warden", "--end", "--socket"]) == 1
    assert "takes --end alone" in capsys.readouterr().err and row_of(cfg) is not None
    assert main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "warden", "--end"]) == 0
    assert row_of(cfg) is None


# The development gateway, end to end, over the session of the second server.

@pytest.mark.parametrize("choice, error, head", [("1", False, "Removing fixture-scratch.txt"),
                                                 ("2", True, "pi-warden: the user declined this bash call")])
def test_the_development_gateway_reads_and_answers_a_dialog_on_the_second_server(fleet_up, tmp_path, monkeypatch,
                                                                                 choice, error, head):
    cfg = fleet_up
    wardenfleet.hold(cfg, socket=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    assert (session.tmux_socket, session.tmux_session) == (SOCKET, row_of(cfg)["tmux_session"])
    tick(ctx)
    tick(ctx)
    asked = ctx.pinative.readings()[session.id][0].asked
    assert isinstance(asked, WardenAsked) and asked.call_id.startswith(CONFIRM_CALL)  # read from its screen
    item = get_item(ctx.db, native_id(session.id, asked.call_id))
    assert is_dialog(item) and (item["state"], item["stream"]) == ("open", "blocking")
    assert item["marks"]["needs_pane"] is None and [one["enabled"] for one in item["options"]] == [True, True]
    assert (item["ask"], item["command"]["text"]) == ("warden: allow this bash call?", "git clean -fd")
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, choice)
    assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None), receipt(ctx)
    # typed into that server's pane: the session's own record holds the dialog's result, and its box is gone
    assert [(is_error, text.startswith(head)) for is_error, text in results(cfg)] == [(error, True)]
    assert get_item(ctx.db, item["id"])["state"] == "answered" and box(cfg) is None


@pytest.mark.parametrize("named", [None, "../made-up", "a b", 7])
def test_a_session_of_the_second_server_whose_row_names_no_such_socket_is_no_terminal(fleet_up, tmp_path, monkeypatch,
                                                                                    named):
    # `None`: the row as agent-deck listed it before it named the socket, and as a gateway that does not read the
    # key sees it: the pane is looked for on the default server, which holds no such session. The others: a name
    # out of its form. Either way nothing is read from a screen and no key is sent; the dialog stands.
    cfg = fleet_up
    wardenfleet.hold(cfg, socket=True)
    relisted(cfg, tmux_socket_name=named)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    assert session.tmux_socket is None and (session.tmux_session is None) is (named is not None)
    tick(ctx)
    tick(ctx)
    items = open_items(ctx.db)
    for item in items:  # whatever the record alone lets it make, none of it is answered from the Inbox
        assert item["marks"]["needs_pane"] is not None or not any(one["enabled"] for one in item["options"]), item
        if named is not None:
            assert item["marks"]["needs_pane"] == NO_TERMINAL
    relisted(cfg, tmux_socket_name=SOCKET)  # for the fleet's own reading of the pane
    assert box(cfg) is not None and box(cfg).said == SAID and results(cfg) == []  # and the dialog stands, untouched


def test_the_stand_in_types_a_holds_answer_into_the_pane_of_the_second_server(fleet_up, tmp_path, monkeypatch):
    # `agent-deck session send` finds its own socket; so does its stand-in, for the fleet's second server alone.
    cfg = fleet_up
    wardenfleet.hold(cfg, steer=True, socket=True)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    ctx.switches.pause_path("conductor", "router_drift", ctx.clock.now())  # as with no approved copy: the own way
    tick(ctx)
    asked = ctx.pinative.readings()[session.id][0].asked
    item = get_item(ctx.db, native_id(session.id, asked.call_id))
    assert is_hold(item) and item["command"]["text"] == "git clean -fd"
    ctx.device = enrol(ctx)
    status, _ = answer(ctx, item, "1")
    assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None), receipt(ctx)
    sent = item["options"][0]["description"].removeprefix("Sends: ")
    assert reply_to(entries(cfg), asked.call_id) == sent
    assert entries(cfg)[-1]["message"]["content"][0]["text"] == wardenpanes.RAN_REPLY
