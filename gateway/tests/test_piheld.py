"""The record that a Pi session's own process holds open (the contracts' C8.13; CC-134): the look at this host's
processes, the choice between the file held open and the one of Pi's directory, each refusal, what Health says of
a record that cannot be taken, and the gateway's own answer, which reads the same file and sends no key once the
session's Pi is another. The machine here is made up: what tmux, `ps` and `lsof` would print of it; the files are
real files of the test's."""
import dataclasses
import json
import logging
import os
import types

import pytest

from agent_inbox.clock import FakeClock
from agent_inbox.engine import Engine
from agent_inbox.executors import native
from agent_inbox.readers import piheld, pinative
from agent_inbox.readers.piheld import HeldRecords, held_by, lsof_argv, pane_pids, panes_argv, pi_under, processes, \
    ps_argv
from agent_inbox.readers.pinative import TAIL_BYTES, PiNative, Reading, read_file
from agent_inbox.readers.run import TextResult
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.test_native_answer import ID, Catalog, Pane, answer, receipt, records, state
from tests.test_piasks import PI
from tests.test_pinative import OTHER, SID, T0, Listing, ask, assistant, chosen, entry, header, lines, logged, pi, \
    result, user, write

NAME = "agentdeck_work_1a2b3c4d"  # a tmux session's name, as agent-deck makes one
HERE = dataclasses.replace(pi(), tmux_session=NAME)
OLD = "2026-11-29T01-00-00-000Z_0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a.jsonl"


@pytest.fixture(autouse=True)
def log_kept(caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")


class Machine:
    """A made-up machine, as the look's three commands tell of it: `panes`, by tmux session's name the rows of
    its panes, `(flags, pid)`; `procs`, by pid `(parent, program)`; `files`, by pid the `(descriptor, name)` of
    each file that it holds open. `calls` are the argv of every command, with its timeout and its environment;
    `fail` holds the programs whose command fails, and `said` what a program prints in place of its own. Every
    command of the look's is a quiet one, of which the runner logs nothing."""

    def __init__(self, tmux_tmpdir=None):
        self.cfg = types.SimpleNamespace(tmux_tmpdir=tmux_tmpdir)
        self.panes, self.procs, self.files = {}, {"1": ("0", "/sbin/launchd")}, {}
        self.calls, self.fail, self.said, self.looks = [], {}, {}, 0

    def pi(self, name=NAME, *, pane="500", pid="510", under=("bash",), holds=(), flags="11"):
        """A session's pane, the programs `under` it one below another, and a Pi under the last that holds
        `holds` open among its other files; with no program above it, the Pi is the pane's own process."""
        self.panes[name] = [(flags, pane)]
        above, at = "1", int(pane)
        for program in under:
            self.procs[str(at)] = (above, f"/run/current-system/sw/bin/{program}")
            above, at = str(at), at + 1
        self.procs[pid if under else pane] = (above, "pi")
        self.hold(pid if under else pane, *holds)
        return pid if under else pane

    def hold(self, pid, *names):
        self.files[pid] = [("cwd", "/work"), ("txt", "/nix/store/x-nodejs/bin/node"), ("0", "/dev/ttys004"),
                           *((str(7 + at), str(name)) for at, name in enumerate(names))]

    async def run_text(self, argv, *, timeout, env=None, quiet=False):
        assert quiet is True, argv
        if argv[:3] == ["tmux", "-u", "display-message"]:
            self.looks += 1                                          # the reader's look at a pending question's pane
            return TextResult(1, "", False)                          # (CC-168): no command of this module's
        self.calls.append((list(argv), timeout, env))
        if argv[0] in self.fail:
            return self.fail[argv[0]]
        if argv[0] in self.said:
            return TextResult(0, self.said[argv[0]], False)
        if argv == panes_argv():
            return TextResult(0, "".join(f"{name}\t{flags}\t{pid}\n" for name, rows in self.panes.items()
                                         for flags, pid in rows), False)
        if argv == ps_argv():
            return TextResult(0, "".join(f"{pid:>5} {parent:>5} {program}\n"
                                         for pid, (parent, program) in self.procs.items()), False)
        assert argv[:3] == [piheld.LSOF, "-a", "-p"] and argv[4:] == ["-Ffn"], argv
        asked = argv[3].split(",")
        out = "".join(f"p{pid}\n" + "".join(f"f{descriptor}\nn{name}\n" for descriptor, name in self.files[pid])
                      for pid in asked if pid in self.files)
        return TextResult(0 if all(pid in self.files for pid in asked) else 1, out, False)

    def programs(self):
        return [argv[0] for argv, _, _ in self.calls]


def ctx_of(machine, sessions=(HERE,)):
    return types.SimpleNamespace(cfg=machine.cfg, run_text=machine.run_text, catalog=Listing(list(sessions)),
                                 clock=FakeClock(T0))


def looked(machine, sessions=(HERE,)):
    """What a look at the machine gives of `sessions`, `{}` too for a look that ran no command; `machine.failed`
    is then which command failed."""
    got = run(piheld.look(ctx_of(machine, sessions), list(sessions)))
    assert (got is None) == (machine.calls == [])                    # None says that no command was run
    found, machine.failed = ({}, None) if got is None else got
    assert machine.failed is None or found == {}
    return found


def record(root, *entries, session_id=SID, name=None):
    """A session file under `root`, in the directory of the session's id: Pi's header and `entries`."""
    return write(root, session_id, entries=[header(), *entries], **({} if name is None else {"name": name}))


def held(tmp_path, *names, sessions=(HERE,), machine=None, **pi_):
    """A machine whose session's Pi holds `names` open, looked at: `(machine, ctx, records)`."""
    machine = machine or Machine()
    machine.pi(holds=names, **pi_)
    ctx, kept = ctx_of(machine, sessions), HeldRecords()
    run(kept.look(ctx, list(sessions)))
    return machine, ctx, kept


def held_lines(caplog):
    return [(line["session"], line["code"]) for line in logged(caplog) if line["event"] == "pinative.held"]


# The three commands, and what is read of each.

def test_the_looks_commands_are_fixed_name_no_session_and_ask_for_no_argument_list():
    assert panes_argv() == ["tmux", "-u", "list-panes", "-a", "-F",
                            "#{session_name}\t#{window_active}#{pane_active}\t#{pane_pid}"]
    assert ps_argv()[1:] == ["-A", "-o", "pid=,ppid=,comm="] and ps_argv()[0] in ("/bin/ps", "ps")
    assert not any(word in " ".join(ps_argv()) for word in ("args", "command", "-e", "-E", "eww"))
    assert lsof_argv(["510", "620"])[1:] == ["-a", "-p", "510,620", "-Ffn"]
    assert lsof_argv(["510"])[0] in ("/usr/sbin/lsof", "lsof")
    for pids in ([], ["510", "x"], ["-1"], ["5 10"], ["510;id"], [""], ["\u0665"]):
        with pytest.raises(ValueError):
            lsof_argv(pids)                                          # nothing but numbers is ever given to it


def test_a_sessions_pane_is_the_active_pane_of_its_current_window_and_only_where_there_is_one():
    text = ("agentdeck_a_1\t11\t500\n"                               # its one window's one pane
            "agentdeck_b_2\t10\t600\nagentdeck_b_2\t11\t601\nagentdeck_b_2\t01\t602\n"   # the active one of three
            "agentdeck_c_3\t11\t700\nagentdeck_c_3\t11\t701\n"       # two that say so: none
            "agentdeck_d_4\t01\t800\nagentdeck_d_4\t10\t801\n"       # none that says so
            "agentdeck_e_5\t11\t\nagentdeck_f_6\t11\t9x\nagentdeck_g_7\t11\n\n"
            "a\tname\tof tabs\t11\t900\n")
    assert pane_pids(text) == {"agentdeck_a_1": "500", "agentdeck_b_2": "601", "a\tname\tof tabs": "900"}
    assert pane_pids("") == {}


def test_a_process_is_known_by_its_pid_its_parent_and_the_last_part_of_its_programs_name():
    text = ("    1     0 /sbin/launchd\n  500     1 /run/current-system/sw/bin/bash\n  510   500 pi\n"
            "  520   510 /Applications/Some App.app/Contents/MacOS/Some App\n  530   510 (git)\n"
            "junk\n  x 1 pi\n  540 y pi\n  550   510\n\n")
    assert processes(text) == {"1": ("0", "launchd"), "500": ("1", "bash"), "510": ("500", "pi"),
                               "520": ("510", "Some App"), "530": ("510", "(git)")}


def tree(**procs):
    return {pid.lstrip("p"): (parent, program) for pid, (parent, program) in procs.items()}


def test_the_sessions_pi_is_the_one_pi_process_of_its_panes_tree():
    assert pi_under(tree(p500=("1", "pi"), p501=("500", "python3.14")), "500") == "500"      # the pane's own
    assert pi_under(tree(p500=("1", "bash"), p510=("500", "pi")), "500") == "510"
    assert pi_under(tree(p500=("1", "bash"), p501=("500", "bash"), p510=("501", "pi")), "500") == "510"
    # What a Pi started is that Pi's own, a sub-agent's Pi among it, and is not counted
    nested = tree(p500=("1", "bash"), p510=("500", "pi"), p511=("510", "bash"), p512=("510", "pi"),
                  p513=("512", "pi"))
    assert pi_under(nested, "500") == "510"
    # None, and two side by side: no reading by this way
    assert pi_under(tree(p500=("1", "bash"), p501=("500", "node")), "500") is None
    assert pi_under(tree(p500=("1", "bash"), p510=("500", "pi"), p520=("500", "pi")), "500") is None
    assert pi_under(tree(p500=("1", "bash"), p501=("500", "bash"), p510=("501", "pi"), p520=("500", "pi")),
                    "500") is None
    # A Pi that is not under the pane, a pane that `ps` did not list, and a program that only ends in its name
    assert pi_under(tree(p500=("1", "bash"), p900=("1", "pi")), "500") is None
    assert pi_under(tree(p510=("500", "pi")), "500") is None
    assert pi_under(tree(p500=("1", "bash"), p510=("500", "notpi"), p520=("500", "pi2")), "500") is None
    # A listing that loops ends all the same
    assert pi_under(tree(p500=("501", "bash"), p501=("500", "bash")), "500") is None


def test_what_a_process_holds_open_is_its_jsonl_files_under_numbered_descriptors_each_once():
    text = ("p510\nfcwd\nn/work\nftxt\nn/nix/store/x/bin/node.jsonl\nf0\nn/dev/ttys004\nf21\nn/work/s/b.jsonl\n"
            "f22\nn/work/s/a.jsonl\nf23\nn/work/s/b.jsonl\nf24\nn/work/s/index.sqlite\nf25\nn/work/s/c.jsonl.bak\n"
            "fmem\nn/work/s/mapped.jsonl\n"
            "p620\nf3\nn/dev/null\n"
            "p730\nf4\nn/elsewhere/sessions/one.jsonl\n")
    assert held_by(text) == {"510": ("/work/s/a.jsonl", "/work/s/b.jsonl"), "620": (),
                             "730": ("/elsewhere/sessions/one.jsonl",)}
    assert held_by("") == {} and held_by("f4\nn/x/y.jsonl\n") == {}  # a name with no process before it is nobody's


# The look.

def test_the_look_gives_each_sessions_pi_process_and_the_records_it_holds_by_three_commands(tmp_path):
    machine = Machine()
    machine.pi(holds=("/elsewhere/sessions/one.jsonl",))
    machine.pi("agentdeck_other_2b3c4d5e", pane="600", pid="620", under=(), holds=())
    other = dataclasses.replace(pi(OTHER), tmux_session="agentdeck_other_2b3c4d5e")
    assert looked(machine, (HERE, other)) == {SID: ("510", ("/elsewhere/sessions/one.jsonl",)), OTHER: ("600", ())}
    assert [argv for argv, _, _ in machine.calls] == [panes_argv(), ps_argv(), lsof_argv(["510", "600"])]
    assert [(timeout, env) for _, timeout, env in machine.calls] == [(10.0, None)] * 3


def test_in_development_the_looks_tmux_is_the_fleets_own_and_with_no_fleet_nothing_is_run(tmp_path):
    machine = Machine(tmux_tmpdir=tmp_path / "tmux")
    machine.pi(holds=("/x/one.jsonl",))
    assert looked(machine) == {} and machine.calls == []            # tmux would dial the live server
    (tmp_path / "tmux").mkdir()
    assert looked(machine) == {SID: ("510", ("/x/one.jsonl",))}
    assert [env for _, _, env in machine.calls] == [{"TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": ""}, None, None]


def test_no_command_is_run_where_no_session_could_have_a_reading():
    machine = Machine()
    machine.pi(holds=("/x/one.jsonl",))
    assert looked(machine, ()) == {} and machine.calls == []
    for name in (None, "", "-t", "a b", "=x:", "x" * 129):
        assert looked(machine, (dataclasses.replace(HERE, tmux_session=name),)) == {}
    assert machine.calls == []
    # A session whose tmux server names no pane of it: tmux alone was asked
    assert looked(machine, (dataclasses.replace(HERE, tmux_session="agentdeck_gone_9"),)) == {}
    assert machine.programs() == ["tmux"]


@pytest.mark.parametrize("arrange, programs, failed", [
    (lambda m: m.procs.pop("510"), ["tmux", piheld.PS], None),                                 # no Pi process
    (lambda m: m.procs.update({"520": ("500", "pi")}), ["tmux", piheld.PS], None),             # two
    (lambda m: m.panes.update({NAME: [("11", "500"), ("11", "501")]}), ["tmux"], None),        # two panes
    (lambda m: m.panes.update({NAME: [("10", "500")]}), ["tmux"], None),                       # no active pane
    (lambda m: m.fail.update({"tmux": TextResult(1, "", False)}), ["tmux"], "tmux"),
    (lambda m: m.fail.update({"tmux": TextResult(None, None, True)}), ["tmux"], "tmux"),
    (lambda m: m.fail.update({piheld.PS: TextResult(1, "", False)}), ["tmux", piheld.PS], "ps"),
    (lambda m: m.fail.update({piheld.PS: TextResult(0, None, False)}), ["tmux", piheld.PS], "ps"),   # no text
    (lambda m: m.fail.update({piheld.LSOF: TextResult(2, "p510\nf7\nn/x/one.jsonl\n", False)}),
     ["tmux", piheld.PS, piheld.LSOF], "lsof"),
    (lambda m: m.fail.update({piheld.LSOF: TextResult(None, None, True)}), ["tmux", piheld.PS, piheld.LSOF], "lsof"),
    (lambda m: m.files.pop("510"), ["tmux", piheld.PS, piheld.LSOF], None),                    # ended since
])
def test_a_session_with_no_one_pane_no_one_pi_or_a_command_that_failed_has_no_reading_by_this_way(
        arrange, programs, failed, caplog):
    machine = Machine()
    machine.pi(holds=("/x/one.jsonl",))
    arrange(machine)
    assert looked(machine) == {} and machine.programs() == programs
    assert machine.failed == failed                                  # a session with no one Pi is no failure
    assert logged(caplog) == []                                      # and the look itself logs nothing


def test_one_process_that_ended_takes_no_other_sessions_reading_and_a_refusing_runner_is_no_reading(caplog):
    machine = Machine()
    machine.pi(holds=("/x/one.jsonl",))
    machine.pi("agentdeck_other_2b3c4d5e", pane="600", pid="620", holds=("/y/two.jsonl",))
    del machine.files["620"]                                         # lsof exits 1 and tells of the other
    other = dataclasses.replace(pi(OTHER), tmux_session="agentdeck_other_2b3c4d5e")
    assert looked(machine, (HERE, other)) == {SID: ("510", ("/x/one.jsonl",))}

    async def refusing(argv, **more):
        raise KeyError(tuple(argv))
    ctx = ctx_of(machine)
    ctx.run_text = refusing
    assert run(piheld.look(ctx, [HERE])) == ({}, "keyerror") and logged(caplog) == []


def test_the_log_has_a_line_when_the_looks_commands_begin_to_fail_and_when_they_run_again_and_none_a_round(
        tmp_path, caplog):
    live = record(tmp_path / "elsewhere", assistant(ask()))
    machine, ctx, kept = held(tmp_path, live)
    assert kept.find((tmp_path / "pi",), SID)[0] == live
    said = lambda: [(line["event"], line.get("code")) for line in logged(caplog) if line["event"] != "pinative.held"]
    assert said() == [] and set(logged(caplog)[0]) == {"at", "event", "session", "code"}   # a look that ran: no line
    machine.fail[piheld.LSOF] = TextResult(2, "", False)
    for _ in range(3):
        run(kept.look(ctx, [HERE]))
    assert said() == [("pinative.held_failed", "lsof")]              # once, at the first look that failed
    machine.fail = {piheld.PS: TextResult(None, None, True)}         # another command fails: that is said
    run(kept.look(ctx, [HERE]))
    run(kept.look(ctx, [HERE]))
    assert said() == [("pinative.held_failed", "lsof"), ("pinative.held_failed", "ps")]
    machine.fail.clear()
    run(kept.look(ctx, [HERE]))
    run(kept.look(ctx, [HERE]))
    assert said()[2:] == [("pinative.held_back", None)]
    assert all(set(line) <= {"at", "event", "session", "code"} for line in logged(caplog))   # ids and codes only

    async def refusing(argv, **more):
        raise KeyError(tuple(argv))
    ctx.run_text = refusing
    run(kept.look(ctx, [HERE]))
    assert said()[3:] == [("pinative.held_failed", "keyerror")]
    # A look at no session at all, or with no fleet to look at, ran no command: it ends no run of failures
    run(kept.look(ctx, []))
    assert said()[4:] == []


def test_no_more_processes_are_asked_about_than_one_command_has_room_for(monkeypatch):
    monkeypatch.setattr(piheld, "PIDS_MOST", 1)
    machine = Machine()
    machine.pi(holds=("/x/one.jsonl",))
    machine.pi("agentdeck_other_2b3c4d5e", pane="600", pid="620", holds=("/y/two.jsonl",))
    other = dataclasses.replace(pi(OTHER), tmux_session="agentdeck_other_2b3c4d5e")
    assert looked(machine, (HERE, other)) == {SID: ("510", ("/x/one.jsonl",))}
    assert machine.calls[-1][0] == lsof_argv(["510"])


# Which file is the record.

def test_where_the_pi_holds_its_directorys_own_file_nothing_changes_and_the_log_says_nothing(tmp_path, caplog):
    root = tmp_path / "pi"
    own = record(root, assistant(ask()))
    beside = record(tmp_path / "elsewhere", user(), name="sub.jsonl")
    for names in ((own,), (beside, own), (own, tmp_path / "gone.jsonl"), (tmp_path / "gone.jsonl",)):
        _, _, kept = held(tmp_path, *names)
        found = kept.find((root,), SID)
        assert found[0] == own and found == pinative.newest_file((root,), SID)
        assert kept.source(SID, found) is None
    assert held_lines(caplog) == []


def test_a_pi_that_holds_no_record_open_leaves_the_directorys_as_ever(tmp_path, caplog):
    root = tmp_path / "pi"
    _, _, kept = held(tmp_path)
    assert kept.find((root,), SID) == Reading("unknown", None, "no-directory")
    (root / SID).mkdir(parents=True)
    assert kept.find((root,), SID) == Reading("unknown", None, "no-file")
    own = record(root, assistant(ask()))
    assert kept.find((root,), SID)[0] == own and held_lines(caplog) == []


def test_the_one_record_that_the_pi_holds_open_elsewhere_is_the_sessions_record(tmp_path, caplog):
    root = tmp_path / "pi"
    live = record(tmp_path / "elsewhere", assistant(ask()))
    _, _, kept = held(tmp_path, live)
    found = kept.find((root,), SID)                                  # Pi's directory holds nothing of the session
    assert found[0] == live and (found[1].st_dev, found[1].st_ino) == (live.stat().st_dev, live.stat().st_ino)
    assert kept.source(SID, found) == ("510", live.stat().st_dev, live.stat().st_ino)
    (root / SID).mkdir(parents=True)                                 # nor does it with a directory that is empty
    assert pinative.read_local((root,), SID)[0] == Reading("unknown", None, "no-file")
    assert kept.find((root,), SID)[0] == live
    old = record(root, assistant(ask()), chosen(), name=OLD)         # and now an old copy, which reads `none`
    assert pinative.read_local((root,), SID)[0] == pinative.NONE
    assert kept.find((root,), SID)[0] == live
    assert pinative.read_local((root,), SID, kept.find)[0].state == "pending"
    assert pinative.read_record((root,), SID, kept.find)[0].state == "pending"
    assert pinative.file_identity((root,), SID, kept.find)[:2] == (live.stat().st_dev, live.stat().st_ino)
    assert pinative.file_identity((root,), SID)[:2] == (old.stat().st_dev, old.stat().st_ino)
    assert held_lines(caplog) == [(SID, "elsewhere")]                # once, and no path in it
    assert not any(str(tmp_path) in record_.getMessage() for record_ in caplog.records)


def test_two_records_held_open_neither_the_directorys_are_no_record(tmp_path, caplog):
    root = tmp_path / "pi"
    one, two = record(tmp_path / "elsewhere", assistant(ask())), record(tmp_path / "other", assistant(ask()))
    _, _, kept = held(tmp_path, one, two)
    assert kept.find((root,), SID) == Reading("unknown", None, "held-several")
    record(root, assistant(ask()), chosen(), name=OLD)
    found = kept.find((root,), SID)
    assert found == Reading("unknown", None, "held-several") and kept.source(SID, found) is None
    assert held_lines(caplog) == [(SID, "held-several")]


def refusals(tmp_path):
    """By cause: the name that a Pi holds open, as each refusal finds it."""
    good = record(tmp_path / "good", assistant(ask()))
    link = tmp_path / "link.jsonl"
    link.symlink_to(good)
    (tmp_path / "dir.jsonl").mkdir()
    bad = tmp_path / "bad.jsonl"
    bad.write_bytes(b'{"type": "message"}\n' + lines(assistant(ask()))[0] + b"\n")
    empty = tmp_path / "empty.jsonl"
    empty.write_bytes(b"")
    cut = tmp_path / "cut.jsonl"
    cut.write_bytes(lines(header())[0])                              # a header that no line feed ends yet
    long = tmp_path / "long.jsonl"
    long.write_bytes(json.dumps({**header(), "pad": "x" * pinative.HEADER_MOST}).encode() + b"\n")
    return {"held-link": [link], "held-not-regular": [tmp_path / "dir.jsonl"],
            "held-no-header": [bad, empty, cut, long]}


def test_a_record_held_open_that_is_a_link_no_regular_file_or_without_pis_header_is_refused(tmp_path, caplog):
    root, said = tmp_path / "pi", []
    for cause, names in refusals(tmp_path).items():
        for name in names:
            _, _, kept = held(tmp_path, name)
            found = kept.find((root,), SID)
            assert found == Reading("unknown", None, cause), name
            assert kept.source(SID, found) is None
            assert pinative.read_local((root,), SID, kept.find) == (found, None)
            said.append((SID, cause))
    assert held_lines(caplog) == said
    # A header of the most bytes that one may have is one still
    most = tmp_path / "most.jsonl"
    pad = pinative.HEADER_MOST - len(json.dumps({**header(), "pad": ""}).encode()) - 1
    most.write_bytes(json.dumps({**header(), "pad": "x" * pad}).encode() + b"\n" + lines(assistant(ask()))[0] + b"\n")
    assert len(most.read_bytes().split(b"\n")[0]) + 1 == pinative.HEADER_MOST
    _, _, kept = held(tmp_path, most)
    assert kept.find((root,), SID)[0] == most


def test_a_name_that_is_no_file_to_be_found_again_is_a_look_that_says_nothing_sure(tmp_path, caplog):
    root = tmp_path / "pi"
    live = record(tmp_path / "elsewhere", assistant(ask()))
    for names in ((tmp_path / "gone.jsonl",), ("/nonexistent/\x00/x.jsonl",), (live, tmp_path / "gone.jsonl")):
        _, _, kept = held(tmp_path, *names)
        assert kept.find((root,), SID) == Reading("unknown", None, "no-directory")   # the directory's, as ever
    old = record(root, assistant(ask()), chosen(), name=OLD)
    machine, ctx, kept = held(tmp_path, tmp_path / "gone.jsonl")
    assert kept.find((root,), SID)[0] == old and held_lines(caplog) == []
    machine.hold("510", live)                                        # but not of a copy that was contradicted
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID)[0] == live
    machine.hold("510", live, tmp_path / "gone.jsonl")
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID) == Reading("unknown", None, "held-unseen")


def test_a_record_held_open_that_is_another_users_is_refused(tmp_path, monkeypatch):
    live = record(tmp_path / "elsewhere", assistant(ask()))
    _, _, kept = held(tmp_path, live)
    assert kept.find((tmp_path / "pi",), SID)[0] == live
    monkeypatch.setattr(os, "getuid", lambda: live.stat().st_uid + 1)
    assert kept.find((tmp_path / "pi",), SID) == Reading("unknown", None, "held-not-owned")


def test_a_record_that_is_another_file_once_opened_than_the_one_listed_is_refused(tmp_path, monkeypatch):
    live = record(tmp_path / "elsewhere", assistant(ask()))
    other = record(tmp_path / "other", assistant(ask()))
    _, _, kept = held(tmp_path, live)
    listed = piheld._listed
    monkeypatch.setattr(piheld, "_listed", lambda name: listed(str(other)))   # swapped after it was listed
    assert kept.find((tmp_path / "pi",), SID) == Reading("unknown", None, "held-changed")
    monkeypatch.setattr(piheld, "_listed", listed)
    assert kept.find((tmp_path / "pi",), SID)[0] == live
    link = tmp_path / "link.jsonl"                                   # made a link to it since: never followed
    link.symlink_to(live)
    machine, ctx, linked = held(tmp_path, link)
    monkeypatch.setattr(piheld, "_listed", lambda name: os.stat(name))
    assert linked.find((tmp_path / "pi",), SID) == Reading("unknown", None, "held-unreadable")
    monkeypatch.setattr(piheld, "_listed", listed)
    uids = iter([live.stat().st_uid, live.stat().st_uid + 1])       # given to another user since it was listed
    monkeypatch.setattr(os, "getuid", lambda: next(uids))
    assert kept.find((tmp_path / "pi",), SID) == Reading("unknown", None, "held-changed")
    monkeypatch.undo()
    live.chmod(0)                                                    # and one that cannot be opened
    try:
        assert kept.find((tmp_path / "pi",), SID) == Reading("unknown", None, "held-unreadable")
    finally:
        live.chmod(0o600)


def test_a_directory_that_proves_nothing_is_unknown_as_ever_whatever_a_process_holds(tmp_path, caplog):
    root = tmp_path / "pi"
    root.mkdir()
    (tmp_path / "real").mkdir()
    (root / SID).symlink_to(tmp_path / "real")
    live = record(tmp_path / "elsewhere", assistant(ask()))
    _, _, kept = held(tmp_path, live)
    assert kept.find((root,), SID) == Reading("unknown", None, "directory-not-owned")
    assert held_lines(caplog) == []
    # And where the file held open was the record till then, it is so no more
    (root / SID).unlink()
    found = kept.find((root,), SID)
    assert found[0] == live and kept.source(SID, found) is not None
    (root / SID).symlink_to(tmp_path / "real")
    assert kept.find((root,), SID) == Reading("unknown", None, "directory-not-owned")
    assert kept.source(SID, found) is None and held_lines(caplog) == [(SID, "elsewhere"), (SID, "standard")]


def test_a_copy_that_was_contradicted_is_not_read_again_until_a_pi_holds_it_or_the_directory_has_another(
        tmp_path, caplog):
    root = tmp_path / "pi"
    old = record(root, assistant(ask()), chosen(), name=OLD)
    live = record(tmp_path / "elsewhere", assistant(ask()))
    machine, ctx, kept = held(tmp_path, live)
    assert kept.find((root,), SID)[0] == live
    # A look that says nothing of the session: not the old copy's word, which would close a standing box's item
    machine.fail[piheld.LSOF] = TextResult(None, None, True)
    run(kept.look(ctx, [HERE]))
    unseen = Reading("unknown", None, "held-unseen")
    assert kept.find((root,), SID) == unseen and kept.source(SID, unseen) is None
    assert pinative.read_local((root,), SID, kept.find) == (unseen, None)
    # Nor a Pi that holds nothing open, nor no Pi at all
    machine.fail.clear()
    machine.hold("510")
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID) == unseen
    del machine.procs["510"]
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID) == unseen
    # The Pi's file again: read at once
    machine.pi(holds=(live,))
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID)[0] == live
    assert held_lines(caplog) == [(SID, "elsewhere"), (SID, "held-unseen"), (SID, "elsewhere")]
    # The directory gains a newer file, which a new Pi with nothing open yet may be about to write: its own again
    machine.hold("510")
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID) == unseen
    new = record(root, user(), name="2026-12-04T09-00-00-000Z_0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a.jsonl")
    os.utime(new, (old.stat().st_mtime + 60,) * 2)
    assert kept.find((root,), SID)[0] == new
    machine.fail[piheld.PS] = TextResult(1, "", False)
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID)[0] == new                         # and stays so: nothing contradicts it
    assert held_lines(caplog)[3:] == [(SID, "held-unseen"), (SID, "standard")]


def test_a_copy_that_its_pi_holds_open_again_is_the_record_again_for_good(tmp_path, caplog):
    root = tmp_path / "pi"
    own = record(root, assistant(ask()), name=OLD)
    live = record(tmp_path / "elsewhere", assistant(ask()), chosen())
    machine, ctx, kept = held(tmp_path, live)
    assert kept.find((root,), SID)[0] == live
    machine.hold("510", own)
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID)[0] == own
    machine.fail["tmux"] = TextResult(1, "", False)
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID)[0] == own                         # no look, and no doubt of it any more
    assert held_lines(caplog) == [(SID, "elsewhere"), (SID, "standard")]


def test_a_look_keeps_nothing_of_a_session_it_gave_no_reading_of_and_forgets_what_is_listed_no_more(
        tmp_path, caplog):
    root = tmp_path / "pi"
    record(root, assistant(ask()), chosen(), name=OLD)
    live = record(tmp_path / "elsewhere", assistant(ask()))
    machine, ctx, kept = held(tmp_path, live)
    assert kept.find((root,), SID)[0] == live
    kept.forget({OTHER})
    assert kept.find((root,), SID)[0].name == OLD and kept.source(SID, kept.find((root,), SID)) is None
    run(kept.look(ctx, [HERE]))
    assert kept.find((root,), SID)[0] == live
    kept.forget({SID, OTHER})
    assert kept.find((root,), SID)[0] == live
    # What the log was told of a session that was forgotten is forgotten too: it is told again
    assert held_lines(caplog) == [(SID, "elsewhere"), (SID, "elsewhere")]


# The reader.

def reader_with(tmp_path, machine, sessions=(HERE,)):
    ctx = ctx_of(machine, sessions)
    return ctx, PiNative(ctx, roots=(tmp_path / "pi",), remote=False, held=HeldRecords())


def test_the_reader_reads_the_record_that_a_sessions_pi_holds_open_and_not_an_old_copy_of_its_directory(tmp_path):
    record(tmp_path / "pi", assistant(ask()), chosen(), name=OLD)
    live = record(tmp_path / "elsewhere", assistant(ask("call_9")))
    machine = Machine()
    machine.pi(holds=(live,))
    ctx, reader = reader_with(tmp_path, machine)
    run(reader.refresh_local())
    reading, at = reader.readings()[SID]
    assert reading.state == "pending" and reading.asked.call_id == "call_9" and at == T0
    assert machine.programs() == ["tmux", piheld.PS, piheld.LSOF]   # once a round, whatever the sessions
    assert machine.looks == 1                                        # and the pending question's pane, quietly too
    with live.open("ab") as file:
        file.write(lines(chosen("call_9"))[0] + b"\n")
    ctx.clock.t = T0 + 10
    run(reader.refresh_local())
    assert reader.readings()[SID] == (pinative.NONE, T0 + 10) and reader.unread_sessions(T0 + 900) == []


def test_the_look_is_at_this_hosts_pi_sessions_alone_and_a_reader_with_none_runs_no_command(tmp_path):
    machine = Machine()
    machine.pi(holds=())
    far = dataclasses.replace(pi(OTHER, host="clio"), tmux_session="agentdeck_far_2b3c4d5e")
    claude = dataclasses.replace(pi("3c4d5e6f-1794000800"), tool="claude", tmux_session="agentdeck_c_3c4d5e6f")
    asked = []
    kept = HeldRecords()
    real = kept.look

    async def noted(ctx, sessions):
        asked.append([session.id for session in sessions])
        await real(ctx, sessions)
    kept.look = noted
    ctx = ctx_of(machine, (HERE, far, claude))
    reader = PiNative(ctx, roots=(tmp_path / "pi",), remote=False, held=kept)
    run(reader.refresh_local())
    assert asked == [[SID]]
    plain = PiNative(types.SimpleNamespace(catalog=Listing([HERE]), clock=FakeClock(T0)), roots=(tmp_path / "pi",))
    run(plain.refresh_local())                                       # no runner at all, and none is asked for
    assert plain.readings()[SID][0] == Reading("unknown", None, "no-directory") and plain.held is None
    assert reader.held is kept


def test_a_file_held_open_that_has_not_changed_is_not_read_again(tmp_path, monkeypatch):
    live = record(tmp_path / "elsewhere", assistant(ask()))
    machine = Machine()
    machine.pi(holds=(live,))
    ctx, reader = reader_with(tmp_path, machine)
    reads, real = [], pinative.read_local
    monkeypatch.setattr(pinative, "read_local", lambda *args, **more: reads.append(args) or real(*args, **more))
    run(reader.refresh_local())
    ctx.clock.t = T0 + 10
    run(reader.refresh_local())
    assert len(reads) == 1 and reader.readings()[SID][1] == T0 + 10
    with live.open("ab") as file:
        file.write(lines(chosen())[0] + b"\n")
    run(reader.refresh_local())
    assert len(reads) == 2 and reader.readings()[SID][0] == pinative.NONE


def test_health_says_a_session_whose_pi_keeps_a_record_that_cannot_be_taken_under_a_cause_of_its_own(tmp_path):
    one, two = record(tmp_path / "elsewhere", assistant(ask())), record(tmp_path / "other", assistant(ask()))
    machine = Machine()
    machine.pi(holds=(one, two))
    ctx, reader = reader_with(tmp_path, machine)
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == Reading("unknown", None, "held-several")
    assert reader.unread_sessions(T0 + 299) == []
    ctx.clock.t = T0 + 300
    run(reader.refresh_local())
    # Never seen at work, and said all the same: only a record that is nowhere waits for that sight
    assert reader.unread_sessions(T0 + 300) == [
        {"session_id": SID, "host": "hera", "cause": "record_elsewhere", "since": T0}]
    assert {pinative.unread_cause(cause) for cause in (
        "held-several", "held-link", "held-not-regular", "held-not-owned", "held-no-header",
        "held-changed", "held-unreadable", "held-unseen")} == {"record_elsewhere"}
    assert pinative.unread_cause("no-file") == "no_record" and pinative.unread_cause("no-header") == "unreadable"
    machine.hold("510", one)                                         # one record again: read, and out of the list
    ctx.clock.t = T0 + 310
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "pending" and reader.unread_sessions(T0 + 900) == []


def test_the_reader_forgets_what_it_kept_of_a_session_that_is_listed_no_more(tmp_path):
    record(tmp_path / "pi", assistant(ask()), chosen(), name=OLD)
    live = record(tmp_path / "elsewhere", assistant(ask()))
    machine = Machine()
    machine.pi(holds=(live,))
    ctx, reader = reader_with(tmp_path, machine)
    run(reader.refresh_local())
    ctx.catalog.listed = {}
    run(reader.refresh_local())
    assert reader.readings() == {}
    machine.fail["tmux"] = TextResult(1, "", False)                  # listed again, with no look: nothing is
    ctx.catalog.listed = {SID: HERE}                                 # remembered against its directory's file
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == pinative.NONE


# A long line (the coordinator's caution of 2026-12-04).

def test_a_pending_call_that_is_the_newest_line_is_read_whatever_the_length_of_the_line_before_it(tmp_path):
    big = json.dumps(entry({"role": "toolResult", "toolCallId": "call_0", "toolName": "bash", "isError": False,
                            "content": [{"type": "text", "text": "x" * (TAIL_BYTES + 4096)}]})).encode()
    assert len(big) > TAIL_BYTES
    for before in (big, big[:pinative.LINE_MOST + 100] + b'"}]}}'):  # longer than the tail; and than a line may be
        raw = b"".join(line + b"\n" for line in (*lines(header(), user()), before, *lines(assistant(ask("call_9")))))
        path = write(tmp_path, raw=raw)
        reading = read_file(path, path.stat())
        assert reading.state == "pending" and reading.asked.call_id == "call_9"
    # While the long line is itself the newest, the tail shows no whole line: unknown, which opens and closes nothing
    path = write(tmp_path, raw=b"".join(line + b"\n" for line in (*lines(header(), assistant(ask())), big)))
    assert read_file(path, path.stat(), far=False) == Reading("unknown", None, "no-message")
    assert read_file(path, path.stat()).asked.call_id == "call_1"    # and so the record is read from further back (CC-157)
    # And its result after such a line ends the call
    raw = b"".join(line + b"\n" for line in (*lines(header(), assistant(ask("call_9"))), big,
                                             *lines(result("call_9"))))
    path = write(tmp_path, raw=raw)
    assert read_file(path, path.stat(), far=False) == Reading("unknown", None, "no-message")
    assert read_file(path, path.stat()) == pinative.NONE             # from further back: answered (CC-157)


# The gateway's own answer.

def test_the_answers_read_is_of_the_same_file_after_a_look_of_its_own(tmp_path):
    record(tmp_path / "pi", assistant(ask()), chosen(), name=OLD)
    live = record(tmp_path / "elsewhere", assistant(ask("call_9")))
    machine = Machine()
    machine.pi(holds=(live,))
    ctx, reader = reader_with(tmp_path, machine)
    reading, tail = run(reader.record_now(HERE))
    assert reading.state == "pending" and reading.asked.call_id == "call_9"
    assert tail == live.read_bytes().splitlines() and len(tail) == 2
    assert machine.programs() == ["tmux", piheld.PS, piheld.LSOF]   # a look of its own, at this one session
    seen = {}
    assert run(reader.record_now(HERE, seen))[0].state == "pending"
    assert seen == {SID: ("510", live.stat().st_dev, live.stat().st_ino)}
    assert run(reader.record_now(HERE, seen))[0].state == "pending"  # the same Pi and the same file: as it was
    found = []
    real = reader.held.find
    reader.held.find = lambda roots, session_id: found.append(session_id) or real(roots, session_id)
    assert run(reader.record_now(dataclasses.replace(HERE, id="../x"))) == (
        Reading("unknown", None, "not-a-session-id"), [])
    assert found == []                                               # and no file is looked for by such an id


@pytest.mark.parametrize("change", ["another pi", "another file", "the directory's", "no look"])
def test_a_pi_or_a_record_that_is_another_between_two_reads_of_one_answer_is_no_reading(tmp_path, change):
    record(tmp_path / "pi", assistant(ask()), name=OLD)
    live = record(tmp_path / "elsewhere", assistant(ask()))
    again = record(tmp_path / "again", assistant(ask()))
    machine = Machine()
    machine.pi(holds=(live,))
    ctx, reader = reader_with(tmp_path, machine)
    seen = {}
    assert run(reader.record_now(HERE, seen))[0].state == "pending"
    if change == "another pi":                                       # restarted, and it resumed the same file
        del machine.procs["510"], machine.files["510"]
        machine.procs["777"] = ("500", "pi")
        machine.hold("777", live)
    elif change == "another file":
        machine.hold("510", again)
    elif change == "the directory's":
        machine.hold("510", pinative.newest_file((tmp_path / "pi",), SID)[0])
    else:
        machine.fail[piheld.LSOF] = TextResult(1, "", False)
    cause = "held-unseen" if change == "no look" else "record-moved"
    assert run(reader.record_now(HERE, seen)) == (Reading("unknown", None, cause), [])
    assert seen == {SID: ("510", live.stat().st_dev, live.stat().st_ino)}   # what the answer first read stands
    # A read that is no answer's remembers nothing, and reads what is there now
    machine.fail.clear()
    assert run(reader.record_now(HERE))[0].state == "pending"


def test_a_directorys_own_file_is_read_as_ever_between_two_reads_whatever_its_pi(tmp_path):
    own = record(tmp_path / "pi", assistant(ask()))
    machine = Machine()
    machine.pi(holds=(own,))
    ctx, reader = reader_with(tmp_path, machine)
    seen = {}
    assert run(reader.record_now(HERE, seen))[0].state == "pending" and seen == {SID: None}
    del machine.procs["510"], machine.files["510"]
    machine.procs["777"] = ("500", "pi")
    machine.hold("777", own)
    assert run(reader.record_now(HERE, seen))[0].state == "pending"  # nothing changes for such a session
    plain = PiNative(types.SimpleNamespace(catalog=Listing([HERE]), clock=FakeClock(T0)), roots=(tmp_path / "pi",))
    assert run(plain.record_now(HERE, {}))[0].state == "pending"     # and a reader with no look reads as ever


def test_each_answer_has_a_memory_of_its_own_of_what_it_read_and_leaves_none_behind(monkeypatch):
    memories = []

    async def sent(ctx, item, answer):
        memories.append(native._RECORD_SEEN.get())
        memories[-1][SID] = len(memories)
        return {"state": "recorded"}
    monkeypatch.setattr(native, "_send", sent)
    ctx = types.SimpleNamespace(clock=FakeClock(T0))

    async def two():
        assert native._RECORD_SEEN.get() is None
        for answer_id in ("a", "b"):
            await native.send_native_answer(ctx, {}, {"device_id": "d", "answer_id": answer_id})
            assert native._RECORD_SEEN.get() is None                 # a read that is no answer's remembers nothing
    run(two())
    assert memories == [{SID: 1}, {SID: 2}] and memories[0] is not memories[1]


class Elsewhere:
    """A gateway over one Pi session whose Pi keeps its record outside Pi's directory, which holds an old copy:
    the pane and its box scripted (`tests.test_native_answer.Pane`), the machine made up, the reader, the engine
    and the executor the gateway's own."""

    def __init__(self, tmp_path):
        self.ctx = ctx = make_ctx(tmp_path / "state")
        self.pane = Pane(tmp_path / "elsewhere")
        self.live = next((tmp_path / "elsewhere" / SID).glob("*.jsonl"))
        record(tmp_path / "pi", assistant(ask()), chosen(), name=OLD)
        self.machine = Machine()
        self.machine.pi(PI.tmux_session, holds=(self.live,))
        ctx.catalog = Catalog(PI)
        ctx.run_text = self.ran
        ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), remote=False, held=HeldRecords())
        ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)
        run(ctx.pinative.refresh_local())
        run(ctx.engine.tick())
        ctx.device = enrol(ctx)
        self.item = get_item(ctx.db, ID)

    async def ran(self, argv, *, timeout, env=None, **quiet):
        if argv[0] == "tmux" and argv[2] in ("display-message", "send-keys"):
            return await self.pane.local(argv, timeout=timeout, env=env, **quiet)
        return await self.machine.run_text(argv, timeout=timeout, env=env, **quiet)


@pytest.fixture
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def test_a_box_of_a_session_whose_record_is_elsewhere_becomes_an_item_and_is_answered_from_the_inbox(
        tmp_path, no_waits):
    there = Elsewhere(tmp_path)
    item = there.item
    assert item is not None and item["stream"] is not None and item["marks"]["needs_pane"] is None
    assert [option["label"] for option in item["options"]] == ["SQLite", "Postgres", "Neither"]
    status, _ = answer(there.ctx, item, "2")
    assert status == 202 and there.pane.keys == ["2", "Enter"]
    assert receipt(there.ctx)["state"] == "recorded" and state(there.ctx) == ("answered", None, "answered")
    assert [one["status"] for one in records(there.ctx)] == ["calling", "answered"]
    # The record that confirmed it is the one held open; the old copy was never written
    assert b"Postgres" in there.live.read_bytes()
    assert pinative.read_local((tmp_path / "pi",), SID)[0] == pinative.NONE


def test_a_pi_that_was_restarted_between_the_first_read_and_enter_gets_no_enter(tmp_path, no_waits):
    there = Elsewhere(tmp_path)
    machine = there.machine

    def restarted(key):
        if key == "2":                                               # a new Pi, which resumed the same file
            del machine.procs["510"], machine.files["510"]
            machine.procs["777"] = ("500", "pi")
            machine.hold("777", there.live)
    there.pane.on_key = restarted
    answer(there.ctx, there.item, "2")
    assert there.pane.keys == ["2"]                                  # the digit that proved the box, and no Enter
    assert state(there.ctx) == kept_as(receipt(there.ctx), "digit_typed")
    assert b"User answered" not in there.live.read_bytes()


def test_an_answer_to_a_session_whose_look_fails_sends_nothing(tmp_path, no_waits):
    there = Elsewhere(tmp_path)
    there.machine.fail[piheld.LSOF] = TextResult(None, None, True)
    answer(there.ctx, there.item, "2")
    assert there.pane.keys == []
    assert state(there.ctx) == kept_as(receipt(there.ctx), "no_record")
