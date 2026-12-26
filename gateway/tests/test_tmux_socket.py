# gateway/tests/test_tmux_socket.py
"""A session whose tmux server is not the default one (C8.15, SEC-11, CC-182; John's report of 2026-12-09: an
answer given in the Inbox never reached a session that agent-deck's window had started). agent-deck lists such a
session with `tmux_socket_name`; the catalog keeps that name where it is one that tmux may be given, and every
tmux command for the session's pane names it after `-L`: here by the one maker of such commands, and on another
host by the scripts' own. A name out of its form is no terminal. A session of the default server is asked about
by the same words as before, which the files of each reader and executor hold."""
import dataclasses
import logging
import types

import pytest

from agent_inbox import ids
from agent_inbox.executors import native
from agent_inbox.executors.native import (REMOTE_STEP, key_argv, look_argv, names_argv, remote_step_argv,
                                          remote_type_stdin, session_names, tmux_argv, type_argv, wipe_argv)
from agent_inbox.readers import piheld, pinative
from agent_inbox.readers.catalog import HostState, bad_sockets, parse_session, socket_of
from agent_inbox.readers.piheld import panes_argv
from agent_inbox.readers.pinative import remote_argv, tmux_word
from agent_inbox.readers.run import RunResult, TextResult, run_json
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_declared_accept import (ARES, ARGV, BODY, SESSIONS, declare, said, scene, tick_at, verdict,
                                        verdict_of)
from tests.test_catalog import ROWS, ReadsByKeyOnly, T0, enveloped, make_catalog, replies_for, scripted
from tests.test_native_answer import answer, answered, made, receipt, state
from tests.test_piasks import PI
from tests.test_piheld import HERE, NAME, Machine, ctx_of
from tests.test_piheld_remote import Far, record
from tests.test_pinative import OTHER, SHELLS, SID, ask, assistant, logged

GUI = "agent-deck-gui"  # the socket that agent-deck's window starts its sessions on
# What is no name of a socket that the gateway gives to tmux, as text
MALFORMED = ("-L", "-x", ".hidden", "a/b", "../x", "/tmp/sock", "a b", "x;id", "$(id)", "caf\u00e9", "a+b", "a@b",
             "x" * 65, "a\nb")
EVERY = pytest.mark.parametrize("shell", SHELLS)


@pytest.fixture(autouse=True)
def log_kept(caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")


# The name's form.

def test_a_sockets_name_is_letters_digits_and_three_marks_no_slash_and_never_a_dash_or_a_dot_first():
    for good in (GUI, "default", "a", "A_b-c.d", "0", "_x", "x" * 64):
        assert ids.TMUX_SOCKET.fullmatch(good), good
    for bad in ("", *MALFORMED):
        assert ids.TMUX_SOCKET.fullmatch(bad) is None, bad


# The catalog: one key more of a row, and never its command (SEC-11).

@pytest.mark.parametrize("row,socket,wrong", [
    ({}, None, None), ({"tmux_socket_name": None}, None, None), ({"tmux_socket_name": ""}, None, None),
    ({"tmux_socket_name": GUI}, GUI, None),
    *(({"tmux_socket_name": bad}, None, "malformed") for bad in MALFORMED),
    *(({"tmux_socket_name": bad}, None, "not_text") for bad in (7, 0, True, False, [GUI], {"name": GUI})),
])
def test_a_rows_socket_is_its_name_in_its_form_the_default_server_for_none_and_a_fault_for_anything_else(
        row, socket, wrong):
    assert socket_of(row) == (socket, wrong)


def test_the_session_keeps_the_sockets_name_and_reads_one_key_more_of_its_row():
    row = ReadsByKeyOnly({**ROWS[0], "tmux_socket_name": GUI, "command": "SECRET"})
    session = parse_session(row, "hera", None)
    assert (session.tmux_session, session.tmux_socket) == (ROWS[0]["tmux_session"], GUI)
    assert "tmux_socket_name" in row.reads and "command" not in row.reads
    plain = parse_session(ROWS[0], "hera", None)
    assert plain.tmux_socket is None and session == dataclasses.replace(plain, tmux_socket=GUI)


@pytest.mark.parametrize("bad", [*MALFORMED, 7, [GUI]])
def test_a_session_whose_sockets_name_is_out_of_its_form_has_no_terminal(bad):
    session = parse_session({**ROWS[0], "tmux_socket_name": bad}, "hera", None)
    assert (session.tmux_session, session.tmux_socket) == (None, None)  # as a row that names no tmux session
    assert session == dataclasses.replace(parse_session(ROWS[0], "hera", None), tmux_session=None)


def test_the_catalog_logs_a_malformed_socket_once_by_the_sessions_id_and_a_code_and_never_the_value(tmp_path,
                                                                                                caplog):
    replies = replies_for()
    odd, value = ROWS[0]["id"], "../../made-up/secret-path"
    replies[("list",)] = [{**ROWS[0], "tmux_socket_name": value}, *ROWS[1:]]
    cat, _ = make_catalog(tmp_path, scripted(replies))

    def lines():
        return [line for line in logged(caplog) if line["event"] == "catalog.tmux_socket"]
    run(cat.refresh_local())
    assert cat.session(odd).tmux_session is None
    assert lines() == [{**lines()[0], "host": "hera", "session": odd, "code": "malformed"}]
    assert "made-up" not in caplog.text and "secret-path" not in caplog.text
    run(cat.refresh_local())
    assert len(lines()) == 1  # once, however many listings say so
    replies[("list",)] = [{**ROWS[0], "tmux_socket_name": 7}, *ROWS[1:]]
    run(cat.refresh_local())
    assert [line["code"] for line in lines()] == ["malformed", "not_text"]  # again where the fault changes
    replies[("list",)] = [{**ROWS[0], "tmux_socket_name": GUI}, *ROWS[1:]]
    run(cat.refresh_local())
    assert (cat.session(odd).tmux_session, cat.session(odd).tmux_socket) == (ROWS[0]["tmux_session"], GUI)
    replies[("list",)] = [{**ROWS[0], "tmux_socket_name": 7}, *ROWS[1:]]
    run(cat.refresh_local())
    assert len(lines()) == 3  # and again after it was well


def test_bad_sockets_names_only_rows_with_a_sessions_id():
    rows = [{"id": ROWS[0]["id"], "tmux_socket_name": "a/b"}, {"id": "no id", "tmux_socket_name": "a/b"}, "no row",
            {"tmux_socket_name": "a/b"}, {"id": ROWS[1]["id"], "tmux_socket_name": GUI}, {"id": ROWS[2]["id"]}]
    assert bad_sockets(rows) == {ROWS[0]["id"]: "malformed"} and bad_sockets(None) == {} and bad_sockets({}) == {}


def test_a_remotes_own_listing_gives_the_socket_with_the_name_and_no_name_where_the_socket_is_malformed(tmp_path,
                                                                                                     caplog):
    replies = replies_for()
    pi = {**ROWS[2], "id": "7d53a53b-1795543664", "tool": "pi"}
    third = {**ROWS[2], "id": "8e64b64c-1795543664", "tool": "pi"}
    replies[("remote", "sessions", "andoria-08")] = {"sessions": [enveloped(ROWS[1]), pi, third], "errors": []}
    own = ReadsByKeyOnly({"id": ROWS[1]["id"], "tmux_session": "agentdeck_tron-kernels_9b8a7c6d",
                          "tmux_socket_name": GUI, "command": "SECRET"})
    replies[("remote", "andoria-08", "list")] = [
        own, {"id": pi["id"], "tmux_session": "agentdeck_agentx_9728a157"},
        {"id": third["id"], "tmux_session": "agentdeck_third_8e64b64c", "tmux_socket_name": "a/b"}]
    cat, _ = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    kernels, agentx, odd = cat.session(ROWS[1]["id"]), cat.session(pi["id"]), cat.session(third["id"])
    assert (kernels.tmux_session, kernels.tmux_socket) == ("agentdeck_tron-kernels_9b8a7c6d", GUI)
    assert (agentx.tmux_session, agentx.tmux_socket) == ("agentdeck_agentx_9728a157", None)
    assert (odd.tmux_session, odd.tmux_socket) == (None, None)
    assert set(own.reads) == {"id", "tmux_session", "tmux_socket_name"}
    assert [(line["host"], line["session"], line["code"]) for line in logged(caplog)
            if line["event"] == "catalog.tmux_socket"] == [("andoria-08", third["id"], "malformed")]
    # One failed call of the own listing takes no terminal away, nor its socket
    replies[("remote", "andoria-08", "list")] = RunResult(1, None, 0, "", False)
    run(cat.refresh_remotes())
    kernels = cat.session(ROWS[1]["id"])
    assert (kernels.tmux_session, kernels.tmux_socket) == ("agentdeck_tron-kernels_9b8a7c6d", GUI)


# The one maker of a tmux command, and the five commands of a terminal.

def test_every_command_names_the_socket_after_L_and_the_default_server_by_no_word():
    assert tmux_argv(None, "x", "y") == ["tmux", "-u", "x", "y"]
    assert tmux_argv(GUI, "x", "y") == ["tmux", "-L", GUI, "-u", "x", "y"]
    for build, words in ((look_argv, ("%7",)), (key_argv, ("%7", "Enter")), (key_argv, ("%7", "3")),
                         (type_argv, ("%7", "made-up words;")), (wipe_argv, ("%7", 3)), (names_argv, ()),
                         (panes_argv, ())):
        plain, named = build(*words), build(*words, GUI)
        assert plain[:2] == ["tmux", "-u"] and named == ["tmux", "-L", GUI, *plain[1:]], build.__name__
        assert build(*words, None) == plain
    assert look_argv(native.target_of(NAME), GUI)[:5] == ["tmux", "-L", GUI, "-u", "display-message"]


@pytest.mark.parametrize("bad", ["", *MALFORMED, 7, ["x"]])
def test_no_command_is_made_for_a_socket_out_of_its_form(bad):
    for build, words in ((tmux_argv, ()), (look_argv, ("%7",)), (key_argv, ("%7", "Enter")),
                         (type_argv, ("%7", "words")), (wipe_argv, ("%7", 1)), (names_argv, ()), (panes_argv, ())):
        with pytest.raises(ValueError):
            build(*words, bad) if build is not tmux_argv else tmux_argv(bad, "list-sessions")
    with pytest.raises(ValueError):
        remote_step_argv("builder@clio", "look", NAME, "-", socket=bad)


def test_the_remote_steps_words_begin_with_L_and_the_socket_only_for_a_session_that_has_one():
    plain = remote_step_argv("builder@clio", "digit", NAME, "%12", "3")
    assert plain[9:] == ["--", "digit", NAME, "%12", "3"]
    assert remote_step_argv("builder@clio", "digit", NAME, "%12", "3", socket=GUI) == [
        *plain[:10], "-L", GUI, "digit", NAME, "%12", "3"]
    assert remote_step_argv("builder@clio", "look", NAME, "-", socket=None) == remote_step_argv(
        "builder@clio", "look", NAME, "-")


class Sock:
    """A session's pane on the server whose socket is `socket`: each command of this host must name that socket,
    and is then the scripted pane's own; one that names none, or another, fails as tmux fails for a session
    that the server it reached does not hold."""

    def __init__(self, pane, socket=GUI):
        self.pane, self.socket, self.named, self.missed = pane, socket, 0, 0

    async def local(self, argv, *, timeout, env=None, quiet=False):
        if argv[:3] != ["tmux", "-L", self.socket]:
            self.missed += 1
            return TextResult(1, "", False)
        self.named += 1
        return await self.pane.local(["tmux", *argv[3:]], timeout=timeout, env=env, quiet=quiet)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        if stdin != pinative.REMOTE_SCRIPT:
            if argv[10:12] != ["-L", self.socket]:
                self.missed += 1
                return answered({"state": "failed"})
            self.named += 1
            argv = [*argv[:10], *argv[12:]]
        return await self.pane.remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)


def on_gui(tmp_path, host=None):
    """A context whose Pi session is on agent-deck's window's server, here or on clio, its item made: the
    context, the pane, the item and the socket's stand-in."""
    session = dataclasses.replace(PI, tmux_socket=GUI, **({} if host is None else {"host": host, "remote": host}))
    ctx, pane, item = made(tmp_path, session=session)
    sock = Sock(pane)
    ctx.run_text, ctx.run = sock.local, sock.remote
    return ctx, pane, item, sock


@pytest.mark.parametrize("host", [None, "clio"])
def test_an_answer_to_a_session_on_another_server_is_typed_on_that_server_and_recorded(tmp_path, host):
    ctx, pane, item, sock = on_gui(tmp_path, host)
    status, _ = answer(ctx, item, "2")
    assert status == 202 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("recorded", None), receipt(ctx)
    assert pane.keys == ["2", "Enter"] and state(ctx)[0] == "answered"
    assert sock.missed == 0 and sock.named >= 3  # the look, the digit and Enter at the least, each on that server


@pytest.mark.parametrize("host", [None, "clio"])
def test_a_session_of_the_default_server_is_never_asked_for_on_another(tmp_path, host):
    # The control: the same answer where the catalog names no socket reaches no command that names one.
    session = PI if host is None else dataclasses.replace(PI, host=host, remote=host)
    ctx, pane, item = made(tmp_path, session=session)
    answer(ctx, item, "2")
    assert pane.keys == ["2", "Enter"]
    assert all("-L" not in argv for argv, _ in pane.calls)


def test_the_names_of_a_servers_sessions_are_asked_of_the_server_that_is_named(tmp_path):
    class Tmux:
        def __init__(self):
            self.calls = []

        async def local(self, argv, *, timeout, env=None, quiet=False):
            self.calls.append(list(argv))
            return TextResult(0, f"{NAME}\n" if argv == names_argv(GUI) else "another\n", False)

        async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
            self.calls.append(list(argv))
            assert stdin == REMOTE_STEP
            return answered({"state": "names", "names": [NAME if argv[10:12] == ["-L", GUI] else "another", ""]})
    tmux, ctx = Tmux(), make_ctx(tmp_path)
    ctx.run_text, ctx.run = tmux.local, tmux.remote
    assert run(session_names(ctx, NAME, None, GUI)) == [NAME] and run(session_names(ctx, NAME, None)) == ["another"]
    assert run(session_names(ctx, NAME, "builder@clio", GUI)) == [NAME]
    assert run(session_names(ctx, NAME, "builder@clio")) == ["another"]
    assert tmux.calls[2][10:] == ["-L", GUI, "names", NAME, "-"] and tmux.calls[3][10:] == ["names", NAME, "-"]
    before = len(tmux.calls)
    for bad in ("a/b", "-x", 7):
        assert run(session_names(ctx, NAME, None, bad)) is None
        assert run(session_names(ctx, NAME, "builder@clio", bad)) is None
    assert len(tmux.calls) == before  # and nothing was asked


# The scripts of another host, run here by each shell with a tmux that only notes what it is given.

def far_tmux(tmp_path):
    (tmp_path / "bin").mkdir()
    fake = tmp_path / "bin" / "tmux"
    fake.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$HOME/calls"\ncase "$*" in *capture-pane*) '
                    'printf "0 0 %%12\\nsome line\\n";; *list-sessions*) printf "one\\ntwo\\n";; esac\n')
    fake.chmod(0o755)
    return {"HOME": str(tmp_path), "PATH": str(tmp_path / "bin") + ":/usr/bin:/bin"}


def calls_of(tmp_path):
    file = tmp_path / "calls"
    said = file.read_text().split("\n")[:-1] if file.exists() else []
    file.unlink(missing_ok=True)
    return said


@EVERY
def test_the_remote_step_gives_tmux_the_socket_in_every_command_and_none_for_the_default_server(tmp_path, shell):
    env = far_tmux(tmp_path)

    def step(*words):
        return run(run_json([shell, "-s", "--", *words], stdin=REMOTE_STEP, timeout=30, env=env)).data
    flags = "#{pane_in_mode} #{pane_dead} #{pane_id} #{cursor_x}.#{cursor_y}"
    for socket, lead in ((None, "-u"), (GUI, f"-L {GUI} -u")):
        first = () if socket is None else ("-L", socket)
        assert step(*first, "look", NAME, "-")["state"] == "seen"
        assert calls_of(tmp_path) == [f"{lead} display-message -p -t ={NAME}: {flags} ; capture-pane -p -t ={NAME}:"]
        assert step(*first, "digit", NAME, "%12", "3")["state"] == "seen"
        assert calls_of(tmp_path)[0] == f"{lead} send-keys -l -t %12 -- 3"
        assert step(*first, "enter", NAME, "%12") == {"state": "sent"}
        assert calls_of(tmp_path) == [f"{lead} send-keys -t %12 Enter"]
        for word, key in (("erase", "BSpace"), ("down", "Down"), ("up", "Up")):
            step(*first, word, NAME, "%12")
            assert calls_of(tmp_path)[0] == f"{lead} send-keys -t %12 {key}"
        step(*first, "wipe", NAME, "%12", "2")
        assert calls_of(tmp_path)[0] == f"{lead} send-keys -t %12 BSpace BSpace"
        assert step(*first, "names", NAME, "-") == {"state": "names", "names": ["one", "two", ""]}
        assert calls_of(tmp_path) == [f"{lead} list-sessions -F #{{session_name}}"]
    assert remote_step_argv("clio", "look", NAME, "-", socket=GUI)[10:] == ["-L", GUI, "look", NAME, "-"]


@EVERY
def test_the_remote_scripts_hold_the_socket_to_its_form_whatever_they_are_given(tmp_path, shell):
    env = far_tmux(tmp_path)
    typed = remote_type_stdin("made-up words")
    for bad in ("", *MALFORMED[:-1]):  # but the one with a line's end, which no argument of ssh's holds
        got = run(run_json([shell, "-s", "--", "-L", bad, "look", NAME, "-"], stdin=REMOTE_STEP, timeout=30, env=env))
        assert got.data == {"state": "refused"}, bad
        got = run(run_json([shell, "-s", "--", "-L", bad, "type", NAME, "%12"], stdin=typed, timeout=30, env=env))
        assert got.data == {"state": "refused"}, bad
    for words in (("-L",), ("-L", GUI), ("-L", GUI, "look"), ("-L", GUI, "look", NAME), ("look", "-L", GUI, NAME, "-"),
                  ("-L", GUI, "-L", GUI, "look", NAME, "-"), ("look", NAME, "-", "-L", GUI)):
        got = run(run_json([shell, "-s", "--", *words], stdin=REMOTE_STEP, timeout=30, env=env))
        assert got.data == {"state": "refused"}, words
    assert not (tmp_path / "calls").exists() and not (tmp_path / "pwned").exists()  # tmux was given nothing


@EVERY
def test_the_remote_type_step_types_on_the_socket_that_is_named(tmp_path, shell):
    env = far_tmux(tmp_path)
    typed = remote_type_stdin("made-up words;")
    for socket, lead in ((None, "-u"), (GUI, f"-L {GUI} -u")):
        words = remote_step_argv("clio", "type", NAME, "%12", socket=socket)[10:]
        got = run(run_json([shell, "-s", "--", *words], stdin=typed, timeout=30, env=env))
        assert got.data["state"] == "seen", got
        said = calls_of(tmp_path)
        assert said[0] == f"{lead} send-keys -l -t %12 -- made-up words\\;"
        assert said[1].startswith(f"{lead} display-message -p -t %12 ")


# The reader's look: which Pi process holds which record, on each server that a session is on.

class Servers(Machine):
    """A machine with more tmux servers than one: `others`, by socket's name, each server's panes as `panes` is
    the default server's."""

    def __init__(self):
        super().__init__()
        self.others, self.down = {}, set()

    async def run_text(self, argv, *, timeout, env=None, quiet=False):
        if argv[:2] == ["tmux", "-L"]:
            self.calls.append((list(argv), timeout, env))
            if argv[2] in self.down or argv != panes_argv(argv[2]):
                return TextResult(1, "", False)
            return TextResult(0, "".join(f"{name}\t{flags}\t{pid}\n" for name, rows in self.others.get(argv[2],
                                         {}).items() for flags, pid in rows), False)
        if argv == panes_argv() and None in self.down:
            self.calls.append((list(argv), timeout, env))
            return TextResult(1, "", False)
        return await super().run_text(argv, timeout=timeout, env=env, quiet=quiet)


def two_servers():
    """One name on two servers, a session each: the default server's Pi is 510, the window's 610."""
    machine = Servers()
    machine.pi(holds=("/work/default.jsonl",))
    machine.pi(pane="600", pid="610", holds=("/work/gui.jsonl",))  # the same name, drawn for the other server
    machine.others[GUI] = {NAME: machine.panes.pop(NAME)}
    machine.pi(holds=("/work/default.jsonl",))
    there = dataclasses.replace(HERE, id=OTHER, tmux_socket=GUI)
    return machine, there


def test_the_look_asks_each_server_for_its_own_panes_and_finds_a_session_on_its_own_server_alone():
    machine, there = two_servers()
    found, failed = run(piheld.look(ctx_of(machine, (HERE, there)), [HERE, there]))
    assert failed is None
    assert found == {SID: ("510", ("/work/default.jsonl",)), OTHER: ("610", ("/work/gui.jsonl",))}
    asked = [argv for argv, _, _ in machine.calls if argv[0] == "tmux"]
    assert asked == [panes_argv(), panes_argv(GUI)]  # one command a server, the default one first
    # A session alone: only its own server is asked
    machine.calls.clear()
    assert run(piheld.look(ctx_of(machine, (there,)), [there]))[0] == {OTHER: ("610", ("/work/gui.jsonl",))}
    assert [argv for argv, _, _ in machine.calls if argv[0] == "tmux"] == [panes_argv(GUI)]


def test_a_session_is_not_found_on_a_server_that_only_holds_its_name():
    machine, there = two_servers()
    del machine.others[GUI]  # the window's server holds no such session; the default one holds the name
    found, failed = run(piheld.look(ctx_of(machine, (there,)), [there]))
    assert (found, failed) == ({}, None)


@pytest.mark.parametrize("down,kept", [(GUI, SID), (None, OTHER)])
def test_one_server_that_does_not_answer_takes_no_other_servers_reading(down, kept):
    machine, there = two_servers()
    machine.down.add(down)
    found, failed = run(piheld.look(ctx_of(machine, (HERE, there)), [HERE, there]))
    assert set(found) == {kept} and failed == "tmux"


# The far side's look.

def test_a_session_is_named_to_the_far_look_with_its_socket_after_a_slash():
    there = dataclasses.replace(HERE, tmux_socket=GUI)
    assert (tmux_word(HERE), tmux_word(there)) == (NAME, f"{NAME}/{GUI}")
    assert tmux_word(dataclasses.replace(HERE, tmux_session=None, tmux_socket=GUI)) is None
    assert remote_argv("clio", {SID: None}, None, {SID: tmux_word(there)})[10:] == [f"{SID}::={NAME}/{GUI}"]
    assert remote_argv("clio", {SID: 12}, None, {SID: tmux_word(HERE)})[10:] == [f"{SID}:12:={NAME}"]
    for bad in (f"{NAME}/", f"{NAME}/a/b", f"{NAME}/-x", f"{NAME}/.x", f"/{GUI}", f"{NAME}/{'x' * 65}", f"{NAME} /x"):
        assert remote_argv("clio", {SID: None}, None, {SID: bad})[10:] == [SID], bad  # asked about with no look


@EVERY
def test_the_far_script_looks_on_the_server_that_a_sessions_word_names(tmp_path, shell):
    far = Far(tmp_path)
    live = record(far.home / "elsewhere", assistant(ask("call_9")))
    other = record(far.home / "other", assistant(ask("call_8")), session_id=OTHER)
    far.pi(holds=(live,))
    far.set()
    (far.said / f"panes.{GUI}").write_text(f"{NAME}\t11\t600\n")  # the same name on the window's server
    far.pi(NAME + "x", pane="600", pid="620", under=(), holds=(other,))
    del far.panes[NAME + "x"]
    far.stand_in("tmux", f'printf "%s\\n" "$*" >> "{far.said}/count"\n'
                         f'if [ "$1" = -L ]; then cat "{far.said}/panes.$2"; else cat "{far.said}/panes"; fi\n')
    words = remote_argv("clio", {SID: None, OTHER: None}, None, {SID: NAME, OTHER: f"{NAME}/{GUI}"})[10:]
    got = far.ran(shell, *words)
    assert (got.data[SID]["pid"], got.data[OTHER]["pid"]) == ("510", "600")
    assert got.data[OTHER]["file"] == [str(other), ""]
    said = (far.said / "count").read_text().split("\n")[:-1]
    assert [line.split(" list-panes")[0] for line in said if " list-panes" in line] == [
        "-u", f"-L {GUI} -u"]  # each server once
    (far.said / "count").unlink()
    for bad in ("-x", ".x", "a/b", "a b", "x;id", "$(id)", "x" * 65, ""):  # whatever the script is given
        got = far.ran(shell, f"{SID}::={NAME}/{bad}")
        assert got.code == 0 and got.data == {SID: {"state": "missing"}}, bad
    assert not (far.said / "count").exists()  # and no look for it at all


# Rule 9: a session that a listing lacks is asked for on the server that held it.

def test_a_session_that_a_listing_lacks_is_looked_for_on_its_own_server(tmp_path):
    from agent_inbox.readers.pinative import PiNative
    asked = []

    async def names(ctx, name, destination, socket=None):
        asked.append((name, destination, socket))
        return [NAME] if socket is None else []  # the default server still holds the name; the window's holds none
    ctx = make_ctx(tmp_path)
    there = dataclasses.replace(HERE, id=OTHER, tmux_socket=GUI)
    ctx.catalog = types.SimpleNamespace(hosts=lambda: {"hera": HostState(True, 0.0, T0)}, destination=lambda host: None)
    reader = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=(), remote=False)
    original, native.session_names = native.session_names, names
    try:
        run(reader._prove_ended("hera", [HERE, there]))
        assert asked == []
        ctx.clock.t += 1
        run(reader._prove_ended("hera", []))  # both are gone from the listing
    finally:
        native.session_names = original
    assert asked == [(NAME, None, None), (NAME, None, GUI)]
    assert set(reader._ended) == {OTHER}  # the one whose own server no longer holds it; the other's name stands


# A declaration (C8.12) names its session by the tmux session's name alone, and no socket: the rule is as it was.

@pytest.mark.parametrize("case,bound", [("on the default server", True), ("on the window's server alone", True),
                                        ("one name on two servers", False)])
def test_a_declaration_is_bound_to_the_one_session_of_its_name_whatever_server_that_is_on(tmp_path, case, bound):
    twin = dataclasses.replace(SESSIONS[ARES], id="0a1b2c3e-1794000001", title="ares-twin", tmux_socket=GUI)
    sessions = {"on the default server": dict(SESSIONS),
                "on the window's server alone": {**SESSIONS, ARES: dataclasses.replace(SESSIONS[ARES],
                                                                                       tmux_socket=GUI)},
                "one name on two servers": {**SESSIONS, twin.id: twin}}[case]
    ctx, engine, sources, spool = scene(tmp_path, sessions=sessions)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4)
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    if bound:
        assert verdict(ctx, made["id"])[0] != "dropped" and verdict_of(ctx, made["id"])["session_id"] == ARES
    else:  # two sessions of one name: neither is taken for the one that declared, as before
        assert verdict(ctx, made["id"]) == ("dropped", "unbound")
