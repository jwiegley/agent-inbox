"""The record that a Pi session's own process holds open, on another host (the contracts' C8.13; CC-141): the
host's one command does the look there and chooses the file as the gateway does for a session of its own host
(`tests/test_piheld.py`), the gateway keeps a contradicted copy from being read again, Health says a record that
cannot be taken, and the gateway's own answer reads the same file. The far side here is the script itself, run by
each shell there is, over a made-up host: a HOME of the test's, and stand-ins for tmux, `ps` and `lsof` that print
what the test says. No test reaches another host."""
import dataclasses
import json
import logging
import stat
import types

import pytest

from agent_inbox.clock import FakeClock
from agent_inbox.engine import Engine
from agent_inbox.executors import native
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.piheld import HeldRecords
from agent_inbox.readers.pinative import REMOTE_SCRIPT, PiNative, Reading, remote_argv, remote_readings
from agent_inbox.readers.run import run_json
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.test_native_answer import ID, Catalog, Pane, answer, answered, receipt, state
from tests.test_piasks import PI
from tests.test_pinative import OTHER, SHELLS, SID, T0, Listing, ask, assistant, chosen, header, logged, pi, \
    user, write

NAME = "agentdeck_work_1a2b3c4d"
OLD = "2026-11-29T01-00-00-000Z_0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a.jsonl"
EVERY = pytest.mark.parametrize("shell", SHELLS)


@pytest.fixture(autouse=True)
def log_kept(caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")


class Far:
    """A made-up host as the script finds it: its HOME, and stand-ins on its PATH for tmux, `ps` and `lsof`, which
    print `panes`, `procs` and each process's `files` as the look's own commands would, or fail where `fail`
    names them. `proc` makes the host one that has `/proc/<pid>/fd`, as Linux has: the script is then run with
    that tree in `/proc`'s place, and no `lsof` is on its PATH."""

    def __init__(self, tmp_path, *, proc=False):
        self.home, self.bin, self.said = tmp_path / "home", tmp_path / "bin", tmp_path / "said"
        self.proc = tmp_path / "proc" if proc else None
        for made in (self.home, self.bin, self.said):
            made.mkdir()
        self.root = self.home / ".config" / "pi" / "agent-deck"
        self.panes, self.procs, self.files, self.fail = {}, {"1": ("0", "/sbin/launchd")}, {}, set()
        self.stand_in("tmux", f'if [ "$1" != -u ] || [ "$2" != list-panes ] || [ -f "{self.said}/tmux.fail" ]; '
                              f'then exit 1; fi\ncat "{self.said}/panes"\n')
        self.stand_in("ps", f'if [ "$*" != "-A -o pid=,ppid=,comm=" ] || [ -f "{self.said}/ps.fail" ]; '
                            f'then exit 1; fi\ncat "{self.said}/ps"\n')
        if not proc:
            self.stand_in("lsof", f'if [ "$1 $2 $4" != "-a -p -Ffn" ] || [ ! -f "{self.said}/lsof.$3" ]; '
                                  f'then exit 1; fi\nprintf \'p%s\\n\' "$3"\ncat "{self.said}/lsof.$3"\n')

    def stand_in(self, name, body):
        path = self.bin / name
        path.write_text("#!/bin/sh\n" + body)
        path.chmod(path.stat().st_mode | stat.S_IXUSR)

    def pi(self, name=NAME, *, pane="500", pid="510", under=("bash",), holds=(), flags="11"):
        """A session's pane, the programs `under` it one below another, and a Pi under the last that holds
        `holds` open; with no program above it, the Pi is the pane's own process."""
        self.panes[name] = [(flags, pane)]
        above, at = "1", int(pane)
        for program in under:
            self.procs[str(at)] = (above, f"/run/current-system/sw/bin/{program}")
            above, at = str(at), at + 1
        self.procs[pid if under else pane] = (above, "pi")
        self.hold(pid if under else pane, *holds)
        return pid if under else pane

    def hold(self, pid, *names):
        self.files[pid] = [("cwd", "/work"), ("txt", "/nix/store/x-nodejs/bin/node"), ("0", "/dev/null"),
                           *((str(7 + at), str(name)) for at, name in enumerate(names))]

    def set(self):
        """Write what the stand-ins print, and the `/proc` tree where the host has one."""
        tab = "\t"
        (self.said / "panes").write_text("".join(f"{name}{tab}{flags}{tab}{pid}\n"
                                                 for name, rows in self.panes.items() for flags, pid in rows))
        (self.said / "ps").write_text("".join(f"{pid:>5} {parent:>5} {program}\n"
                                              for pid, (parent, program) in self.procs.items()))
        for name in ("tmux", "ps"):
            mark = self.said / f"{name}.fail"
            mark.write_text("") if name in self.fail else mark.unlink(missing_ok=True)
        for old in self.said.glob("lsof.*"):
            old.unlink()
        if self.proc is not None:
            for old in sorted(self.proc.rglob("*"), reverse=True):
                old.rmdir() if old.is_dir() and not old.is_symlink() else old.unlink()
        for pid, held in self.files.items():
            if "lsof" in self.fail:
                continue
            if self.proc is None:
                (self.said / f"lsof.{pid}").write_text("".join(f"f{fd}\nn{name}\n" for fd, name in held))
            else:
                (self.proc / pid / "fd").mkdir(parents=True)
                for fd, name in held:
                    (self.proc / pid / "fd" / fd).symlink_to(name)

    def ran(self, shell, *words):
        """What the far side's `sh -s -- <words>` prints, the script run here by `shell`."""
        self.set()
        text = REMOTE_SCRIPT if self.proc is None else REMOTE_SCRIPT.replace("/proc/", f"{self.proc}/")
        assert self.proc is None or text.count(str(self.proc)) == 2
        return run(run_json([shell, "-s", "--", *words], stdin=text, timeout=30,
                            env={"HOME": str(self.home), "PATH": f"{self.bin}:/usr/bin:/bin"}))

    def part(self, shell, *, name=NAME, size=None, session_id=SID):
        """The session's part of the document, asked for with the look."""
        got = self.ran(shell, *remote_argv("clio", {session_id: size}, None, {session_id: name})[10:])
        assert got.code == 0 and isinstance(got.data, dict), got
        return got.data[session_id]


def record(root, *entries, session_id=SID, name=None):
    return write(root, session_id, entries=[header(), *entries], **({} if name is None else {"name": name}))


def read_of(part):
    return remote_readings(answered({SID: part}), {SID: None}, {})[SID]


# The command line.

def test_a_session_is_asked_about_with_its_tmux_name_where_the_reader_looks_and_never_with_one_out_of_its_form():
    assert remote_argv("clio", {SID: None, OTHER: 4096}, None, {SID: NAME, OTHER: "agentdeck_o_2"})[10:] == [
        f"{SID}::={NAME}", f"{OTHER}:4096:=agentdeck_o_2"]
    assert remote_argv("clio", {SID: None, OTHER: 4096}, None, {OTHER: NAME})[10:] == [SID, f"{OTHER}:4096:={NAME}"]
    assert remote_argv("clio", {SID: 7}, None, {})[10:] == remote_argv("clio", {SID: 7})[10:] == [f"{SID}:7"]
    for name in (None, "", "-t", ".x", "a b", "a:b", "a=b", "x;id", "$(x)", "x" * 129, 7):
        assert remote_argv("clio", {SID: None}, None, {SID: name})[10:] == [SID], name   # asked about without it
    claude = {OTHER: (None, "@0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a")}
    assert remote_argv("clio", {SID: None}, claude, {SID: NAME, OTHER: NAME})[10:] == [
        f"{SID}::={NAME}", f"{OTHER}::@0d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a"]     # a Claude session's has none


# The script: the look, and the choice.

@EVERY
@pytest.mark.parametrize("proc", [False, True], ids=["lsof", "proc"])
def test_the_script_reads_the_record_that_the_sessions_pi_holds_open_where_its_directory_has_none(
        tmp_path, shell, proc):
    far = Far(tmp_path, proc=proc)
    live = record(far.home / "elsewhere", user(), assistant(ask("call_9")))
    far.pi(holds=(live,))
    before = sorted(str(path) for path in far.home.rglob("*"))
    part = far.part(shell)
    assert sorted(str(path) for path in far.home.rglob("*")) == before          # it writes nothing
    assert (part["look"], part["pid"], part["state"], part["file"]) == ("held", "510", "read", [str(live), ""])
    assert "beside" not in part and part["size"] == live.stat().st_size
    name, size, reading = read_of(part)
    assert (name, size) == (str(live), live.stat().st_size)
    assert reading.state == "pending" and reading.asked.call_id == "call_9"
    (far.root / SID).mkdir(parents=True)                             # and with a directory that is empty
    assert far.part(shell)["look"] == "held" and read_of(far.part(shell))[2] == reading
    assert far.part(shell, size=live.stat().st_size) == {
        "file": [str(live), ""], "state": "unchanged", "size": live.stat().st_size, "look": "held", "pid": "510", "idle": [""]}


@EVERY
@pytest.mark.parametrize("proc", [False, True], ids=["lsof", "proc"])
def test_the_script_reads_the_file_held_open_and_not_an_old_copy_and_names_the_copy_beside_it(tmp_path, shell, proc):
    far = Far(tmp_path, proc=proc)
    old = record(far.root, assistant(ask()), chosen(), name=OLD)
    live = record(far.home / "elsewhere", assistant(ask("call_9")))
    far.pi(holds=(live,))
    part = far.part(shell)
    assert (part["look"], part["pid"], part["file"], part["beside"]) == ("held", "510", [str(live), ""], [OLD, ""])
    assert read_of(part)[2].state == "pending"
    assert read_of(far.ran(shell, SID).data[SID])[2] == pinative.NONE          # asked without the look: the copy's
    assert "look" not in far.ran(shell, SID).data[SID]
    # The directory's own file held open, among whatever else: the directory's, as without the look
    far.hold("510", live, old)
    part = far.part(shell)
    assert (part["look"], part["pid"], part["file"]) == ("dir", "510", [OLD, ""]) and "beside" not in part
    assert read_of(part)[2] == pinative.NONE
    far.hold("510")                                                  # and a Pi that holds no record at all
    part = far.part(shell)
    assert (part["look"], part["pid"], part["file"]) == ("empty", "510", [OLD, ""])


@EVERY
def test_the_scripts_pi_is_the_one_pi_of_the_panes_tree_and_any_other_count_is_no_reading_by_this_way(tmp_path, shell):
    far = Far(tmp_path)
    record(far.root, assistant(ask()), chosen(), name=OLD)
    live = record(far.home / "elsewhere", assistant(ask("call_9")))

    def looked(**pi_):
        far.panes, far.procs, far.files, far.fail = {}, {"1": ("0", "/sbin/launchd")}, {}, set()
        far.pi(holds=(live,), **pi_)
        return far

    assert looked(under=()).part(shell)["pid"] == "500"              # the pane's own process
    assert looked(under=("bash", "bash")).part(shell)["look"] == "held"
    far = looked()                                                   # what a Pi started is its own: not counted
    far.procs.update({"511": ("510", "bash"), "512": ("510", "pi"), "513": ("512", "pi")})
    far.hold("512", record(far.home / "sub", user()))
    assert (far.part(shell)["look"], far.part(shell)["pid"]) == ("held", "510")
    for arrange in (lambda: far.procs.update({"520": ("500", "pi")}),                    # two side by side
                    lambda: far.procs.pop("510"),                                         # none
                    lambda: far.procs.update({"510": ("500", "notpi")}),
                    lambda: far.procs.update({"510": ("500", "/opt/pi/bin/pi2")}),
                    lambda: far.procs.pop("500"),                                         # the pane's is not listed
                    lambda: far.panes.update({NAME: [("10", "500")]}),                    # no active pane
                    lambda: (far.panes.update({NAME: [("11", "400"), ("11", "500")]}),     # two
                             far.procs.update({"400": ("1", "bash")})),
                    lambda: far.panes.update({NAME: [("11", "5x")]}),
                    lambda: far.panes.update({NAME: [("11", ".*")]}),                     # no pid: never a pattern
                    lambda: (far.panes.update({NAME: [("11", ".*")]}), far.procs.clear(),
                             far.procs.update({"510": ("999", "pi")})),
                    lambda: far.panes.update({NAME: [("11", "")]}),
                    lambda: far.panes.pop(NAME),
                    lambda: far.fail.add("tmux"), lambda: far.fail.add("ps"), lambda: far.fail.add("lsof")):
        far = looked()
        arrange()
        part = far.part(shell)
        assert (part["look"], part["file"]) == ("none", [OLD, ""]), part
        assert part.get("pid") == ("510" if far.fail == {"lsof"} else None)   # the Pi was found, its files not
        assert read_of(part)[2] == pinative.NONE                     # the directory's, as without the look
    far = looked()
    far.procs["510"] = ("500", "/Applications/Some App/pi")          # a program's name is its last part
    assert far.part(shell)["look"] == "held"
    far = looked()                                                   # a tree of more processes than are looked at
    far.procs.update({str(600 + n): ("500", "sleep") for n in range(70)})
    assert far.part(shell)["look"] == "none"
    far = looked()                                                   # a listing that loops ends all the same
    far.procs.update({"500": ("501", "bash"), "501": ("500", "bash")})
    del far.procs["510"]
    assert far.part(shell)["look"] == "none"


@EVERY
@pytest.mark.parametrize("proc", [False, True], ids=["lsof", "proc"])
def test_the_script_refuses_several_records_and_one_that_is_a_link_or_no_regular_file(tmp_path, shell, proc):
    far = Far(tmp_path, proc=proc)
    record(far.root, assistant(ask()), chosen(), name=OLD)
    one, two = record(far.home / "elsewhere", assistant(ask())), record(far.home / "other", assistant(ask()))
    far.pi(holds=(one, two))
    assert far.part(shell) == {"state": "held-several", "look": "several", "pid": "510", "idle": [""],
                               "beside": [OLD, ""]}
    assert read_of(far.part(shell)) == (None, None, Reading("unknown", None, "held-several"))
    far.hold("510", one, one)                                        # one file under two descriptors is one
    assert far.part(shell)["look"] == "held"
    (far.home / "dir.jsonl").mkdir()
    far.hold("510", far.home / "dir.jsonl")
    assert far.part(shell) == {"state": "held-not-regular", "look": "held", "pid": "510", "idle": [""],
                               "beside": [OLD, ""]}
    assert read_of(far.part(shell))[2] == Reading("unknown", None, "held-not-regular")
    if not proc:  # a descriptor's name is never a link's own where the host says it by `/proc`
        link = far.home / "link.jsonl"
        link.symlink_to(one)
        far.hold("510", link)
        assert far.part(shell) == {"state": "held-link", "look": "held", "pid": "510", "idle": [""],
                                   "beside": [OLD, ""]}
    # A name that is no file to be found again is a look that says nothing sure
    far.hold("510", far.home / "gone.jsonl")
    assert (far.part(shell)["look"], far.part(shell)["file"]) == ("none", [OLD, ""])
    far.hold("510", one, far.home / "gone.jsonl")
    assert far.part(shell)["look"] == "none"
    # What is no record's name, and what stands under no numbered descriptor, is not counted
    far.files["510"] = [("cwd", str(one)), ("txt", str(two)), ("7", str(far.home / "index.sqlite")),
                        ("8", str(one) + ".bak"), ("9", str(one))]
    part = far.part(shell)
    assert (part["look"], part["file"]) == ("held", [str(one), ""])
    bad = far.home / "bad.jsonl"
    bad.write_bytes(b'{"type": "message"}\n')
    far.hold("510", bad)                                             # and a header is the gateway's to judge
    assert far.part(shell)["look"] == "held" and read_of(far.part(shell))[2] == Reading("unknown", None, "no-header")


@EVERY
def test_the_script_looks_once_for_all_its_sessions_and_takes_no_name_out_of_its_form(tmp_path, shell):
    far = Far(tmp_path)
    live = record(far.home / "elsewhere", assistant(ask("call_9")))
    other = record(far.home / "other", assistant(ask("call_8")), session_id=OTHER)
    far.pi(holds=(live,))
    far.pi("agentdeck_other_2b3c4d5e", pane="600", pid="620", under=(), holds=(other,))
    far.stand_in("tmux", f'if [ "$2" = capture-pane ]; then exit 0; fi\necho x >> "{far.said}/count"\n'
                         f'cat "{far.said}/panes"\n')
    words = remote_argv("clio", {SID: None, OTHER: None}, None, {SID: NAME, OTHER: "agentdeck_other_2b3c4d5e"})[10:]
    got = far.ran(shell, *words)
    assert (got.data[SID]["pid"], got.data[OTHER]["pid"]) == ("510", "600")
    assert got.data[OTHER]["file"] == [str(other), ""]
    assert (far.said / "count").read_text() == "x\n"                 # one listing of tmux's, whatever the sessions
    (far.said / "count").unlink()
    for bad in ("-t", ".x", "a b", "x;id", "$(id)", "x" * 129, ""):   # whatever the script is given
        got = far.ran(shell, f"{SID}::={bad}")
        assert got.code == 0 and got.data == {SID: {"state": "missing"}}, bad
    assert not (far.said / "count").exists()                         # and no look for it at all
    assert far.ran(shell, f"{SID}:12:={NAME}").data[SID]["look"] == "held"


@EVERY
def test_a_directory_that_proves_nothing_is_missing_as_before_whatever_a_process_holds(tmp_path, shell):
    far = Far(tmp_path)
    far.root.mkdir(parents=True)
    (tmp_path / "real").mkdir()
    (far.root / SID).symlink_to(tmp_path / "real")
    far.pi(holds=(record(far.home / "elsewhere", assistant(ask())),))
    assert far.part(shell) == {"state": "missing"}


# The gateway's side: a contradicted copy, the log, Health.

def held_lines(caplog):
    return [(line["session"], line["code"]) for line in logged(caplog) if line["event"] == "pinative.held"]


def part_of(look, *entries, name="/far/elsewhere/live.jsonl", beside=None, pid="510", size=100, **more):
    made = {"file": [name, ""], "state": "read", "size": size, "head": [json.dumps(header()), ""],
            "tail": [*(json.dumps(one) for one in entries), ""], **more}
    if look is not None:
        made["look"] = look
    if pid is not None and look not in (None, "none"):
        made["pid"] = pid
    if beside is not None:
        made["beside"] = [beside, ""]
    return made


def far_of(kept, part):
    return kept.far(SID, part, read_of(part))


def test_the_gateway_reads_what_the_far_look_chose_and_never_again_a_copy_that_it_contradicted(caplog):
    kept = HeldRecords()
    held = part_of("held", assistant(ask("call_9")), beside=OLD)
    assert far_of(kept, held)[2].state == "pending"
    assert kept.far_source(SID, held) == ("510", "/far/elsewhere/live.jsonl")
    copy = part_of("none", assistant(ask()), chosen(), name=OLD, pid=None)
    unseen = (None, None, Reading("unknown", None, "held-unseen"))
    assert far_of(kept, copy) == unseen and kept.far_source(SID, copy) is None     # a look that says nothing
    assert far_of(kept, part_of("empty", name=OLD)) == unseen                      # a Pi with nothing open
    assert far_of(kept, part_of(None, name=OLD)) == unseen                         # asked about with no look
    assert far_of(kept, {**copy, "state": "unchanged"}) == unseen
    assert far_of(kept, held)[2].state == "pending"
    # The directory's newest is another file: its own again
    newer = part_of("empty", user(), name="2026-12-04T09-00-00-000Z_x.jsonl")
    assert far_of(kept, newer)[2] == pinative.NONE
    assert far_of(kept, copy) == unseen                              # but the copy is no record still
    # The Pi holds the copy again: the record again, for good
    assert far_of(kept, part_of("dir", assistant(ask()), chosen(), name=OLD))[2] == pinative.NONE
    assert far_of(kept, copy)[2] == pinative.NONE
    assert held_lines(caplog) == [(SID, "elsewhere"), (SID, "held-unseen"), (SID, "elsewhere"), (SID, "standard"),
                                  (SID, "held-unseen"), (SID, "standard")]
    assert all(set(line) <= {"at", "event", "session", "code"} for line in logged(caplog))


def test_a_record_that_the_far_look_could_not_take_is_unknown_by_its_cause_and_contradicts_the_copy_too(caplog):
    kept = HeldRecords()
    for state_ in ("held-several", "held-link", "held-not-regular", "held-not-owned"):
        part = {"state": state_, "look": "several" if state_ == "held-several" else "held", "pid": "510",
                "beside": [OLD, ""]}
        assert far_of(kept, part) == (None, None, Reading("unknown", None, state_))
        assert kept.far_source(SID, part) is None
    assert far_of(kept, part_of("none", name=OLD, pid=None))[2] == Reading("unknown", None, "held-unseen")
    bad = part_of("held", head=["{}", ""])                           # a file held open that has no header
    assert far_of(kept, bad)[2] == Reading("unknown", None, "held-no-header")
    assert far_of(kept, part_of("dir", head=["{}", ""], name=OLD))[2] == Reading("unknown", None, "no-header")
    # A part out of its form, and a look's word that is none of the script's, change nothing
    for odd in (None, [], {"state": "read"}, part_of("odd", user()), {**part_of("held", user()), "pid": "5 10"},
                {**part_of("held", user()), "pid": 510}, {**part_of("held", user()), "file": "x"}):
        found = (None, None, Reading("unknown", None, "remote-form")) if not isinstance(odd, dict) or "file" \
            not in odd else read_of(odd)
        assert kept.far(OTHER, odd, found) == found and kept.far_source(OTHER, odd) is None, odd
    odd = {**part_of("held", user()), "beside": "x"}                 # a name beside it that is none: nothing kept
    assert kept.far(OTHER, odd, read_of(odd)) == read_of(odd) and kept.far_source(OTHER, odd) is not None
    assert kept.far(OTHER, part_of("none", user(), name="x", pid=None), read_of(part_of("none", user(), name="x")))[
        2] == pinative.NONE
    assert read_of({"state": "held-other"})[2] == Reading("unknown", None, "remote-form")
    assert held_lines(caplog)[:4] == [(SID, "held-several"), (SID, "held-link"), (SID, "held-not-regular"),
                                      (SID, "held-not-owned")]


def test_what_is_kept_of_a_far_session_is_forgotten_with_it():
    kept = HeldRecords()
    far_of(kept, part_of("held", assistant(ask()), beside=OLD))
    kept.forget({OTHER})
    assert far_of(kept, part_of("none", assistant(ask()), chosen(), name=OLD, pid=None))[2] == pinative.NONE


# The reader's round.

CLIO = dataclasses.replace(pi(host="clio"), tmux_session=NAME)
HOSTS = {"hera": HostState(True, 0.0, T0), "clio": HostState(True, 0.0, T0)}


class Remote:
    """What ssh to the far host answers the reader's command with: by session id, the part that the script would
    print for the look it was asked for, `calls` the words of each command. The reader's look at the pane of a
    pending question (CC-168; `tests.test_ask_editor`) is another command, one step of the answer's own script:
    it is counted apart, `looks`, and answered as a look that saw nothing."""

    def __init__(self):
        self.parts, self.calls, self.looks = {}, [], 0

    async def run(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        if stdin == native.REMOTE_STEP:
            assert argv == native.remote_step_argv("builder@clio", "look", NAME, "-", None)
            self.looks += 1
            return answered({"state": "failed"})
        assert stdin == REMOTE_SCRIPT and argv[:10] == remote_argv("builder@clio", {})[:10]
        self.calls.append(argv[10:])
        return answered({word.split(":")[0]: self.parts[word.split(":")[0]] for word in argv[10:]})


def reader_of(remote, sessions=(CLIO,), held=True):
    ctx = types.SimpleNamespace(catalog=Listing(list(sessions), hosts=HOSTS, destinations={"clio": "builder@clio"}),
                                clock=FakeClock(T0), run=remote.run)
    return ctx, PiNative(ctx, roots=(), held=HeldRecords() if held else None)


def test_the_reader_asks_a_remote_for_the_look_and_reads_the_record_that_a_sessions_pi_holds_there(caplog):
    remote = Remote()
    remote.parts[SID] = part_of("held", assistant(ask("call_9")), beside=OLD, size=4096)
    ctx, reader = reader_of(remote)
    run(reader.refresh_remotes())
    assert remote.calls == [[f"{SID}::={NAME}"]]
    reading, at = reader.readings()[SID]
    assert reading.state == "pending" and reading.asked.call_id == "call_9" and at == T0
    assert remote.looks == 1                                         # the pending question's pane, by its own step
    remote.parts[SID] = {"file": ["/far/elsewhere/live.jsonl", ""], "state": "unchanged", "size": 4096,
                         "look": "held", "pid": "510", "beside": [OLD, ""]}
    ctx.clock.t = T0 + 30
    run(reader.refresh_remotes())
    assert remote.calls[-1] == [f"{SID}:4096:={NAME}"]               # its size, as of the file that was read
    assert reader.readings()[SID] == (reading, T0 + 30) and held_lines(caplog) == [(SID, "elsewhere")]
    # A round whose look says nothing: not the old copy's word
    remote.parts[SID] = part_of("none", assistant(ask()), chosen(), name=OLD, pid=None, size=7)
    ctx.clock.t = T0 + 60
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0] == Reading("unknown", None, "held-unseen")
    assert remote.calls[-1] == [f"{SID}:4096:={NAME}"]
    ctx.clock.t = T0 + 90
    run(reader.refresh_remotes())
    assert remote.calls[-1] == [f"{SID}::={NAME}"]                   # and nothing is kept of a file not read
    assert reader.unread_sessions(T0 + 60 + 299) == []
    assert reader.unread_sessions(T0 + 60 + 300) == [
        {"session_id": SID, "host": "clio", "cause": "record_elsewhere", "since": T0 + 60}]


def test_a_reader_with_no_look_asks_a_remote_as_before_and_one_with_it_asks_only_with_a_name_in_its_form():
    remote = Remote()
    remote.parts[SID] = part_of(None, assistant(ask()), name=OLD)
    remote.parts[OTHER] = part_of(None, assistant(ask()), name=OLD)
    ctx, reader = reader_of(remote, held=False)
    run(reader.refresh_remotes())
    assert remote.calls == [[SID]] and reader.readings()[SID][0].state == "pending"
    reading, tail = run(reader.record_now(CLIO, {}, "builder@clio"))       # and its answer's read likewise
    assert remote.calls[-1] == [SID] and reading.state == "pending" and len(tail) == 1
    nameless = dataclasses.replace(pi(OTHER, host="clio"), tmux_session=None)
    ctx, reader = reader_of(remote, sessions=(CLIO, nameless))
    run(reader.refresh_remotes())
    assert sorted(remote.calls[-1]) == sorted([f"{SID}::={NAME}", OTHER])
    assert reader.readings()[OTHER][0].state == "pending"


# The gateway's own answer.

def test_the_answers_read_of_a_remote_session_asks_for_the_look_and_remembers_which_pi_and_file_it_was():
    remote = Remote()
    remote.parts[SID] = part_of("held", assistant(ask("call_9")), beside=OLD)
    ctx, reader = reader_of(remote)
    seen = {}
    reading, tail = run(reader.record_now(CLIO, seen, "builder@clio"))
    assert reading.state == "pending" and tail == remote.parts[SID]["tail"][:-1] and len(tail) == 1
    assert remote.calls == [[f"{SID}::={NAME}"]] and seen == {SID: ("510", "/far/elsewhere/live.jsonl")}
    assert run(reader.record_now(CLIO, seen, "builder@clio"))[0].state == "pending"
    remote.parts[SID] = part_of("none", assistant(ask()), chosen(), name=OLD, pid=None)
    assert run(reader.record_now(CLIO, seen, "builder@clio")) == (Reading("unknown", None, "held-unseen"), [])
    assert seen == {SID: ("510", "/far/elsewhere/live.jsonl")}
    for moved in (part_of("held", assistant(ask("call_9")), pid="777"),                       # another Pi
                  part_of("held", assistant(ask("call_9")), name="/far/again/live.jsonl"),    # another file
                  part_of("dir", assistant(ask("call_9")), name="x.jsonl")):                  # the directory's
        remote.parts[SID] = moved
        assert run(reader.record_now(CLIO, seen, "builder@clio")) == (Reading("unknown", None, "record-moved"), [])
    assert seen == {SID: ("510", "/far/elsewhere/live.jsonl")}
    assert run(reader.record_now(CLIO, None, "builder@clio"))[0].state == "pending"   # no answer's: no memory
    assert run(reader.record_now(dataclasses.replace(CLIO, id="../x"), {}, "builder@clio")) == (
        Reading("unknown", None, "no-destination"), [])
    assert run(reader.record_now(CLIO, {}, "-oProxyCommand=x")) == (Reading("unknown", None, "no-destination"), [])


class FarPane(Pane):
    """`tests.test_native_answer.Pane` on another host, whose Pi keeps its record outside Pi's directory: the
    record's read answers for the look that the gateway asks for, `pid` the Pi's and `look` what the look finds."""

    def __init__(self, root, **more):
        super().__init__(root, **more)
        self.pid, self.look_, self.asked = "510", "held", []

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        if stdin != pinative.REMOTE_SCRIPT:
            return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)
        self.calls.append((list(argv), stdin))
        self.asked.append(argv[10:])
        raw = [json.dumps(one) for one in self.entries]
        if self.look_ == "none":                                     # the directory's old copy, which reads `none`
            raw = [json.dumps(one) for one in (header(), assistant(ask()), chosen())]
            return answered({SID: {"file": [OLD, ""], "state": "read", "size": 50, "head": [raw[0], ""],
                                   "tail": [*raw[1:], ""], "look": "none"}})
        return answered({SID: {"file": ["/far/elsewhere/live.jsonl", ""], "state": "read", "size": 100,
                               "head": [raw[0], ""], "tail": [*raw[1:], ""], "look": "held", "pid": self.pid,
                               "beside": [OLD, ""]}})


def far_made(tmp_path):
    ctx = make_ctx(tmp_path / "state")
    session = dataclasses.replace(PI, host="clio", remote="clio")
    pane = FarPane(tmp_path / "pi")
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "none",), held=HeldRecords())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    run(ctx.pinative.refresh_remotes())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, pane, get_item(ctx.db, ID)


def test_a_box_of_a_remote_session_whose_record_is_elsewhere_becomes_an_item_and_is_answered(tmp_path, no_waits):
    ctx, pane, item = far_made(tmp_path)
    assert item is not None and item["stream"] is not None and item["marks"]["needs_pane"] is None
    answer(ctx, item, "2")
    assert pane.keys == ["2", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert state(ctx) == ("answered", None, "answered")
    assert all(words == [f"{SID}::={PI.tmux_session}"] for words in pane.asked[1:])   # each read asks for the look


def test_a_remote_pi_restarted_between_the_first_read_and_enter_gets_no_enter(tmp_path, no_waits):
    ctx, pane, item = far_made(tmp_path)

    def restarted(key):
        if key == "2":
            pane.pid = "777"
    pane.on_key = restarted
    answer(ctx, item, "2")
    assert pane.keys == ["2"] and state(ctx) == kept_as(receipt(ctx), "digit_typed")


def test_an_answer_to_a_remote_session_whose_look_says_nothing_sends_nothing(tmp_path, no_waits):
    ctx, pane, item = far_made(tmp_path)
    pane.look_ = "none"
    answer(ctx, item, "2")
    assert pane.keys == [] and state(ctx) == kept_as(receipt(ctx), "no_record")
