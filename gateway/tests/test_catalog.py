# gateway/tests/test_catalog.py
import asyncio, dataclasses, json, sys
from pathlib import Path
import pytest
from agent_inbox.clock import FakeClock
from agent_inbox.config import load_config
from agent_inbox.readers.run import run_json, RunResult
from agent_inbox.readers.catalog import parse_session, parse_time, parse_envelope, Catalog, is_positron
from tests.helpers import REQUIRED_KEYS, run

FIX = Path(__file__).parent / "fixtures"
ROWS = json.loads((FIX / "catalog_list.json").read_text())

def test_reader_keeps_named_fields_and_drops_command():
    s = parse_session(ROWS[0], "hera", None)
    assert (s.id, s.substate, s.group, s.host, s.remote) == ("0a1b2c3d-1794000000", "interactive-menu", "my-sessions", "hera", None)
    assert "sk-ant" not in json.dumps(dataclasses.asdict(s)) and not hasattr(s, "command")

@pytest.mark.parametrize("text,expected", [("2026-11-07T03:12:41Z", 1794021161.0),
    ("2026-11-06T19:15:08.61824-08:00", 1794021308.61824), ("2026-11-06T19:15:08-08:00", 1794021308.0),
    (None, None), ("yesterday", None)])
def test_three_timestamp_forms(text, expected):
    assert parse_time(text) == expected

def test_envelope():
    assert parse_envelope({"sessions": [ROWS[0]], "errors": []}) == ([ROWS[0]], None)
    assert parse_envelope({"sessions": [], "errors": [{"name": "clio", "host": "clio", "error": "ssh: timed out"}]}) == ([], "ssh: timed out")

def test_refresh_lists_hosts_and_marks_failures(tmp_path):
    (tmp_path / "gateway.toml").write_text(REQUIRED_KEYS)
    replies = {("list",): ROWS, ("remote", "list"): [{"name": "andoria-08"}, {"name": "clio"}],
               ("remote", "sessions", "andoria-08"): {"sessions": [ROWS[1]], "errors": []},
               ("remote", "sessions", "clio"): {"sessions": [], "errors": [{"name": "clio", "host": "clio", "error": "x"}]},
               ("conductor", "status"): json.loads((FIX / "conductor_status.json").read_text())}
    async def fake(argv, **kw):
        words = tuple(a for a in argv[1:] if not a.startswith("-"))
        if words not in replies and len(words) == 3 and words[2] == "list":  # a remote's own listing, unscripted
            return RunResult(1, None, 0, "0" * 64, False)
        return RunResult(0, replies[words], 1, "0" * 64, False)
    cat = Catalog(load_config("prod", state_dir=tmp_path), FakeClock(1794090000.0), run=fake)
    async def go():
        await cat.refresh_local(); await cat.refresh_remotes(); await cat.refresh_conductors()
    run(go())
    assert cat.session("9b8a7c6d-1794005000").host == "andoria-08"
    hosts = cat.hosts()
    assert hosts["hera"].reachable and hosts["andoria-08"].reachable and not hosts["clio"].reachable
    assert hosts["clio"].since == 1794090000.0
    assert cat.conductors() == ["nix-steward"]  # amended for the conductor-status clause: the names alone

def test_positron_rule():
    assert is_positron(parse_session(ROWS[1], "hera", None), "hera", ())
    assert not is_positron(parse_session(ROWS[0], "hera", None), "hera", ())
    assert is_positron(None, "hera", ()) and is_positron(parse_session(ROWS[0], "hera", None), "andoria-t2", ("andoria-t2",))

def test_run_json_parses_times_out_and_hides_text():
    ok = run(run_json([sys.executable, "-c", "print('{\"a\": 1}')"], timeout=5))
    assert (ok.code, ok.data, ok.timed_out) == (0, {"a": 1}, False)
    slow = run(run_json([sys.executable, "-c", "import time; time.sleep(5)"], timeout=0.5))
    assert slow.timed_out and slow.code is None
    plain = run(run_json([sys.executable, "-c", "print('hello')"], timeout=5))
    assert plain.data is None and plain.stdout_len == 6


# Everything below goes beyond the ten tests above: what the brief states for the runner and the catalog and does not
# test there (the kill on a timeout, what the log holds, a failed call, the precedence between listings, the loop).
import collections, hashlib, logging, os, signal, time, types
from agent_inbox.readers import catalog as catalog_module, run as run_module
from agent_inbox.readers.catalog import (BACKGROUND_KEYS, BACKGROUND_KINDS, COUNT_MOST, DETAIL_KEPT, ELAPSED,
                                         ELAPSED_MOST, KEEP, TASK_MOST, Background, HostState, Session,
                                         parse_background, present)
from agent_inbox.sanitize import sanitize

T0 = 1794090000.0
EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()
FAILED = RunResult(1, None, 0, EMPTY_SHA256, False)
TIMED_OUT = RunResult(None, None, 0, EMPTY_SHA256, True)
CONDUCTORS = json.loads((FIX / "conductor_status.json").read_text())
SLEEPS_AFTER_WRITING_ITS_PID = ("import os, pathlib, sys, time; "
                                "pathlib.Path(sys.argv[1]).write_text(str(os.getpid())); time.sleep(20)")


def gone(pid: int) -> bool:
    """Whether process `pid` is gone. One that is still there is the failure, and is killed so as not to outlive it."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    os.kill(pid, signal.SIGKILL)
    return False


def stand_in(path: Path, body: str) -> Path:
    """An executable Python script at `path`, for a program that `run_json` or the catalog is to call."""
    path.write_text(f"#!{sys.executable}\n{body}")
    path.chmod(0o755)
    return path


def replies_for():
    return {("list",): ROWS, ("remote", "list"): [{"name": "andoria-08"}, {"name": "clio"}],
            ("remote", "sessions", "andoria-08"): {"sessions": [ROWS[1]], "errors": []},
            ("remote", "sessions", "clio"): {"sessions": [ROWS[2]], "errors": []},
            ("conductor", "status"): CONDUCTORS}


def scripted(replies, calls=None):
    """A stand-in for `run_json` that answers by the call's words that are not flags, as the brief's own does, and
    records each call. A reply is the JSON that stdout holds, or a RunResult for a call that failed."""
    async def fake(argv, **kw):
        if calls is not None:
            calls.append((argv, kw))
        words = tuple(a for a in argv[1:] if not a.startswith("-"))
        if own_listing(words) and words not in replies:
            return FAILED  # a remote's own listing that a test does not script is a call that failed
        reply = replies[words]
        return reply if isinstance(reply, RunResult) else RunResult(0, reply, 1, "0" * 64, False)
    return fake


def own_listing(words) -> bool:
    """Whether a call's words are those of a remote's own listing, `remote <name> list`."""
    return len(words) == 3 and words[0] == "remote" and words[2] == "list" and words[1] != "sessions"


def make_catalog(tmp_path, runner, **changes):
    (tmp_path / "gateway.toml").write_text(REQUIRED_KEYS)
    clock = FakeClock(T0)
    return Catalog(dataclasses.replace(load_config("prod", state_dir=tmp_path), **changes), clock, run=runner), clock


# The runner

def test_run_json_reports_what_the_program_printed_by_bytes_and_hash():
    code = "import sys; sys.stdout.buffer.write('{\"t\": \"caf\\u00e9\"}\\n'.encode('utf-8'))"
    result = run(run_json([sys.executable, "-c", code], timeout=5))
    printed = '{"t": "café"}\n'.encode("utf-8")
    assert result == RunResult(0, {"t": "café"}, len(printed), hashlib.sha256(printed).hexdigest(), False)
    assert result.stdout_len == 15 != len(printed.decode("utf-8"))  # bytes, not characters


def test_run_json_keeps_a_failed_exits_json_and_feeds_stdin():
    # Amended for the coordinator's ruling on Task 40 (in 40d): a failed exit keeps the JSON it printed, as agent-deck
    # prints its refusal, and each caller reads the exit code first.
    failed = run(run_json([sys.executable, "-c", "print('{\"a\": 1}'); raise SystemExit(3)"], timeout=5))
    assert (failed.code, failed.data, failed.stdout_len, failed.timed_out) == (3, {"a": 1}, 9, False)
    said = run(run_json([sys.executable, "-c", "print('not JSON'); raise SystemExit(2)"], timeout=5))
    assert (said.code, said.data) == (2, None)
    echoed = run(run_json([sys.executable, "-c", "import json, sys; print(json.dumps({'got': sys.stdin.read()}))"],
                          stdin="café\nsecond line", timeout=5))
    assert echoed.data == {"got": "café\nsecond line"}
    for bad in ("", "{", "[1, 2", "\xff"):  # not JSON: nothing, a cut-off document, bytes that are not UTF-8
        code = f"import sys; sys.stdout.buffer.write({bad.encode('latin-1')!r})"
        assert run(run_json([sys.executable, "-c", code], timeout=5)).data is None


def test_run_json_keeps_stderr_only_for_a_caller_that_asks_for_it():
    # The coordinator's ruling on Task 40d (applied in the final wave): the one runner keeps what a program wrote on
    # stderr for a caller at the terminal, the development fleet's, and drops it for every call of the gateway's.
    code = "import sys; print('{\"a\": 1}'); print('why it failed', file=sys.stderr); raise SystemExit(4)"
    said: list[str] = []
    kept = run(run_json([sys.executable, "-c", code], timeout=5, stderr=said))
    assert (kept.code, kept.data, kept.timed_out, said) == (4, {"a": 1}, False, ["why it failed\n"])
    assert run(run_json([sys.executable, "-c", code], timeout=5)) == kept  # dropped: the result is the same
    said = []
    gone = run(run_json([sys.executable + "-not-there", "-c", code], timeout=5, stderr=said))
    assert (gone.code, gone.data, said) == (None, None, [f"{sys.executable}-not-there could not be started: "
                                                           "FileNotFoundError"])
    said = []
    slow = run(run_json([sys.executable, "-c", "import time; time.sleep(5)"], timeout=0.5, stderr=said))
    assert (slow.timed_out, said) == (True, [])


def test_run_json_gives_no_data_for_a_document_the_parser_gives_up_on(monkeypatch):
    def gives_up(text):  # what json.loads does with nesting beyond what the stack of the interpreter allows
        raise RecursionError("maximum recursion depth exceeded while decoding a JSON array")
    monkeypatch.setattr(run_module, "json", types.SimpleNamespace(loads=gives_up))
    result = run(run_json([sys.executable, "-c", "print('[1]')"], timeout=5))
    assert (result.code, result.data, result.stdout_len, result.timed_out) == (0, None, 4, False)


def test_run_json_adds_env_to_the_inherited_environment(monkeypatch):
    monkeypatch.setenv("INBOX_TEST_KEPT", "kept")
    code = "import json, os; print(json.dumps([os.environ.get('INBOX_TEST_KEPT'), os.environ.get('INBOX_TEST_ADDED')]))"
    added = run(run_json([sys.executable, "-c", code], timeout=5, env={"INBOX_TEST_ADDED": "added"}))
    assert added.data == ["kept", "added"]
    assert run(run_json([sys.executable, "-c", code], timeout=5)).data == ["kept", None]


def test_run_json_reports_a_program_that_cannot_start_without_raising(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    (tmp_path / "not-executable").write_text("#!/bin/sh\n")
    for argv in ([str(tmp_path / "no-such-program")], [str(tmp_path / "not-executable")], [str(tmp_path)]):
        assert run(run_json(argv, timeout=5)) == RunResult(None, None, 0, EMPTY_SHA256, False)
    events = [json.loads(record.getMessage()) for record in caplog.records]
    assert [e["event"] for e in events] == ["run.unstarted"] * 3
    assert [e["error"] for e in events] == ["filenotfounderror", "permissionerror", "permissionerror"]


def test_run_json_kills_a_child_that_outlives_its_timeout(tmp_path):
    pid_file = tmp_path / "pid"
    began = time.monotonic()
    result = run(run_json([sys.executable, "-c", SLEEPS_AFTER_WRITING_ITS_PID, str(pid_file)], timeout=3))
    assert time.monotonic() - began < 15  # the child sleeps for 20 s: the call did not wait for it to end
    assert result == RunResult(None, None, 0, EMPTY_SHA256, True)
    assert gone(int(pid_file.read_text()))


import gc
import warnings


def test_a_killed_child_whose_own_child_holds_its_stdout_leaves_no_transport_open(monkeypatch):
    # the kill reaches the child alone: a process it started still holds the write end of its stdout, so the pipe
    # sees no end of file, and a transport left open is a ResourceWarning whenever the collector finds it, in
    # whatever test happens to be running then
    unraisable = []
    monkeypatch.setattr(sys, "unraisablehook", unraisable.append)
    with warnings.catch_warnings():
        warnings.simplefilter("error", ResourceWarning)
        result = run(run_json(["/bin/sh", "-c", "sleep 3 & exec sleep 30"], timeout=0.5))
        gc.collect()
    assert result == RunResult(None, None, 0, EMPTY_SHA256, True)
    assert [str(caught.exc_value) for caught in unraisable] == []


PRINTS_FOR_EVER = "import sys\nwhile True:\n    sys.stdout.write('x' * 65536)\n"


def test_run_json_takes_no_more_of_a_programs_output_than_its_caller_bounds_it_to(monkeypatch, caplog):
    # The re-review's minor 5: `communicate` reads whatever a program prints; a caller that reads a far host's files
    # bounds it. Past the bound the child is killed and the call has failed, as one that could not be started.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    unraisable = []
    monkeypatch.setattr(sys, "unraisablehook", unraisable.append)
    began = time.monotonic()
    with warnings.catch_warnings():
        warnings.simplefilter("error", ResourceWarning)
        result = run(run_json([sys.executable, "-c", PRINTS_FOR_EVER], timeout=30, max_stdout=1 << 20))
        gc.collect()
    assert result == RunResult(None, None, 0, EMPTY_SHA256, False) and time.monotonic() - began < 20
    assert [str(caught.exc_value) for caught in unraisable] == []
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [(e["event"], e["limit"]) for e in events] == [("run.too_large", 1 << 20)]
    exact = "import sys; sys.stdout.write('[' + '1,' * 498 + '11]')"      # 1,000 bytes: at the bound, and one under it
    at_the_bound = run(run_json([sys.executable, "-c", exact], timeout=10, max_stdout=1000))
    assert (at_the_bound.stdout_len, at_the_bound.data) == (1000, [1] * 498 + [11])
    assert run(run_json([sys.executable, "-c", exact], timeout=10, max_stdout=999)).code is None


def test_a_bounded_call_feeds_stdin_keeps_the_exit_code_and_times_out_as_any_other(tmp_path):
    echoed = run(run_json([sys.executable, "-c", "import json, sys; print(json.dumps({'got': sys.stdin.read()}))"],
                          stdin="caf\u00e9", timeout=10, max_stdout=1 << 20))
    assert (echoed.code, echoed.data) == (0, {"got": "caf\u00e9"})
    failed = run(run_json([sys.executable, "-c", "print('{\"a\": 1}'); raise SystemExit(3)"], timeout=10,
                          max_stdout=1 << 20))
    assert (failed.code, failed.data, failed.stdout_len) == (3, {"a": 1}, 9)
    pid_file = tmp_path / "pid"
    slow = run(run_json([sys.executable, "-c", SLEEPS_AFTER_WRITING_ITS_PID, str(pid_file)], timeout=2,
                        max_stdout=1 << 20))
    assert slow == RunResult(None, None, 0, EMPTY_SHA256, True) and gone(int(pid_file.read_text()))
    deaf = run(run_json([sys.executable, "-c", "print('{}')"], stdin="x" * (1 << 20), timeout=10, max_stdout=1 << 20))
    assert (deaf.code, deaf.data) == (0, {})                               # a program that reads none of its input


def test_run_json_kills_its_child_when_it_is_cancelled(tmp_path):
    pid_file = tmp_path / "pid"
    async def go():
        task = asyncio.create_task(run_json([sys.executable, "-c", SLEEPS_AFTER_WRITING_ITS_PID, str(pid_file)],
                                            timeout=60))
        for _ in range(500):
            if pid_file.exists() and pid_file.read_text().isdigit():
                break
            await asyncio.sleep(0.01)
        cancelled = time.monotonic()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        return time.monotonic() - cancelled
    assert run(go()) < 10  # the child sleeps for 20 s: the cancellation did not wait for it to end
    assert gone(int(pid_file.read_text()))


def test_run_json_logs_the_program_the_code_and_the_output_hash_and_nothing_else(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    stand_in(tmp_path / "agent-deck", "import json, sys\n"
             "said = {'token': 'sk-ant-api03-LEAKLEAKLEAKLEAKLEAK', 'said': 'caf\\u00e9'}\n"
             "sys.stdout.buffer.write(json.dumps(said, ensure_ascii=False).encode('utf-8'))\nraise SystemExit(3)\n")
    result = run(run_json(["agent-deck", "session", "send", "--message", "SECRET WORDS"], stdin="secret stdin",
                          timeout=5, env={"PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}"}))
    said = {"token": "sk-ant-api03-LEAKLEAKLEAKLEAKLEAK", "said": "caf\u00e9"}
    printed = json.dumps(said, ensure_ascii=False).encode("utf-8")
    assert (result.code, result.data) == (3, said)
    assert (result.stdout_len, result.stdout_sha256) == (len(printed), hashlib.sha256(printed).hexdigest())
    (record,) = caplog.records
    line = json.loads(record.getMessage())
    assert set(line) == {"at", "event", "argv0", "code", "stdout"}
    assert (line["event"], line["argv0"], line["code"]) == ("run.done", "agent-deck", 3)
    assert line["stdout"] == {"len": len(printed), "sha256": hashlib.sha256(printed).hexdigest()}  # bytes, hashed once
    for private in ("LEAK", "SECRET", "secret", "session", "send", "token"):
        assert private not in record.getMessage()


def logged(caplog):
    lines = [json.loads(record.getMessage()) for record in caplog.records]
    return [{name: value for name, value in line.items() if name != "at"} for line in lines]


def test_a_command_that_ends_with_code_0_writes_no_line_and_each_hour_has_one_line_of_counts(
        tmp_path, monkeypatch, caplog):
    # CC-267: the lines of the commands that went well were 99% of the log, which so held two days
    caplog.set_level(logging.INFO, logger="agent_inbox")
    now = [1_000 * 3600.0 + 3_500]
    monkeypatch.setattr(run_module, "time", types.SimpleNamespace(time=lambda: now[0]))
    for name, code in (("agent-deck", 0), ("ssh", 0), ("bad", 7), ("No Code", 0)):
        stand_in(tmp_path / name, f"print('{{}}')\nraise SystemExit({code})\n")
    good, far, bad, odd = (str(tmp_path / name) for name in ("agent-deck", "ssh", "bad", "No Code"))
    assert run(run_json([good, "list"], timeout=60)).code == 0
    assert run(run_json([good, "list"], timeout=60, max_stdout=1000)).code == 0      # a bounded call's likewise
    assert run(run_text([far, "andoria"], timeout=60)).code == 0
    assert run(run_text([odd], timeout=60)).code == 0
    assert run(run_text([good], timeout=60, quiet=True)).code == 0                   # a quiet call is not counted
    assert caplog.records == []
    assert run(run_json([bad], timeout=60)).code == 7                                 # one that failed: at once
    assert run(run_text([str(tmp_path / "none")], timeout=60)).code is None
    assert [(line["event"], line.get("code")) for line in logged(caplog)] == [("run.done", 7), ("run.unstarted", None)]
    caplog.clear()
    now[0] += 100                                                                     # the next hour's first command
    run(run_json([good, "list"], timeout=60))
    assert logged(caplog) == [{"event": "run.hour", "ran": 6, "ran.agent-deck": 2, "ran.bad": 1, "ran.none": 1,
                               "ran.other": 1, "ran.ssh": 1}]
    assert "No Code" not in caplog.text and str(tmp_path) not in caplog.text          # a name that is no code is not said
    caplog.clear()
    run(run_json([good, "list"], timeout=60))
    assert caplog.records == []
    run_module.log_counts()                                                           # and at the gateway's stop
    run_module.log_counts()                                                           # nothing ran since: no line
    assert logged(caplog) == [{"event": "run.hour", "ran": 2, "ran.agent-deck": 2}]


def test_each_of_a_run_of_like_failures_is_logged(tmp_path, caplog):
    # A host out of reach gives two lines a minute, half a megabyte a day: 60 MiB of log hold a hundred days of it
    caplog.set_level(logging.INFO, logger="agent_inbox")
    stand_in(tmp_path / "agent-deck", "raise SystemExit(255)\n")
    for _ in range(3):
        run(run_json([str(tmp_path / "agent-deck")], timeout=60))
    assert [(line["event"], line["code"]) for line in logged(caplog)] == [("run.done", 255)] * 3


def test_run_json_logs_a_timeout_by_program_alone(caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    run(run_json([sys.executable, "-c", "import time; print('half an answer', flush=True); time.sleep(5)"], timeout=1))
    (record,) = caplog.records
    line = json.loads(record.getMessage())
    assert set(line) == {"at", "event", "argv0"} and line["event"] == "run.timeout"
    assert "half an answer" not in record.getMessage()


# The runner's text (the dashboard's Task 6): `run_text`, for agent-mail's two calls, which print text and no JSON.
# A child that ends by itself is given 60 s, a loaded hera's time to start a Python (M39 of the dashboard's
# whole-branch review); a timeout that is meant to end the wait stays short, since a slow start only meets it sooner.

from agent_inbox.readers.run import TextResult, run_text


def test_run_text_gives_the_text_whatever_the_exit():
    code = "import sys; sys.stdout.buffer.write('caf\\u00e9\\n'.encode('utf-8'))"
    assert run(run_text([sys.executable, "-c", code], timeout=60)) == TextResult(0, "café\n", False)
    failed = run(run_text([sys.executable, "-c", "print('finding: paused: p'); raise SystemExit(1)"], timeout=60))
    assert failed == TextResult(1, "finding: paused: p\n", False)
    assert run(run_text([sys.executable, "-c", "pass"], timeout=60)) == TextResult(0, "", False)
    kept = "import sys; sys.stdout.buffer.write(b'one\\r\\ntwo\\x0b\\n\\n'); raise SystemExit(3)"
    assert run(run_text([sys.executable, "-c", kept], timeout=60)) == TextResult(3, "one\r\ntwo\x0b\n\n", False)  # as printed
    with pytest.raises(dataclasses.FrozenInstanceError):
        failed.text = "other"


def test_run_text_gives_no_text_for_a_program_that_never_exited_or_printed_no_utf8(tmp_path):
    slow = run(run_text([sys.executable, "-c", "import time; print('half', flush=True); time.sleep(5)"], timeout=0.5))
    assert slow == TextResult(None, None, True)
    for argv in ([str(tmp_path / "no-such-program")], [str(tmp_path)]):
        assert run(run_text(argv, timeout=60)) == TextResult(None, None, False)
    for bad in (b"\xff", b"caf\xe9\n", b"\xed\xa0\x80", b"ok\n\xc3"):  # Latin-1, a surrogate's bytes, a cut-off character
        code = f"import sys; sys.stdout.buffer.write({bad!r})"
        assert run(run_text([sys.executable, "-c", code], timeout=60)) == TextResult(0, None, False)


def test_run_text_adds_env_and_gives_the_program_an_empty_stdin(monkeypatch):
    monkeypatch.setenv("INBOX_TEST_KEPT", "kept")
    code = ("import os, sys; "
            "print(os.environ.get('INBOX_TEST_KEPT'), os.environ.get('INBOX_TEST_ADDED'), repr(sys.stdin.read()))")
    assert run(run_text([sys.executable, "-c", code], timeout=60, env={"INBOX_TEST_ADDED": "added"})).text == "kept added ''\n"
    assert run(run_text([sys.executable, "-c", code], timeout=60)).text == "kept None ''\n"


def test_run_text_kills_a_child_that_outlives_its_timeout(monkeypatch):
    # The child's pid is taken where the runner starts it, not from a file the child writes once its Python is up: so
    # the timeout that ends the wait can be short, and nothing waits on how soon a loaded hera starts a child (M39).
    started, start = [], asyncio.create_subprocess_exec
    async def recorded(*argv, **how):
        process = await start(*argv, **how)
        started.append(process.pid)
        return process
    monkeypatch.setattr(asyncio, "create_subprocess_exec", recorded)
    began = time.monotonic()
    result = run(run_text([sys.executable, "-c", "import time; time.sleep(120)"], timeout=1))
    assert time.monotonic() - began < 60  # the child sleeps for 120 s: the call did not wait for it to end
    assert result == TextResult(None, None, True)
    (pid,) = started
    assert gone(pid)


def test_run_text_logs_what_run_json_logs_and_none_of_the_text(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    printed = "agent-mail: 1 channel(s)\n+positron: SECRET purpose caf\u00e9; 0 post(s) in 7 days\n".encode("utf-8")
    stand_in(tmp_path / "agent-mail", f"import sys\nsys.stdout.buffer.write({printed!r})\nraise SystemExit(1)\n")
    result = run(run_text(["agent-mail", "channels"], timeout=60,
                          env={"PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}", "INBOX_TEST_ADDED": "PRIVATE"}))
    assert result == TextResult(1, printed.decode("utf-8"), False)
    run(run_text([sys.executable, "-c", "import time; print('half an answer', flush=True); time.sleep(5)"], timeout=1))
    run(run_text([str(tmp_path / "no-such-program"), "doctor"], timeout=60))
    done, timeout, unstarted = (json.loads(record.getMessage()) for record in caplog.records)
    assert set(done) == {"at", "event", "argv0", "code", "stdout"}
    assert (done["event"], done["argv0"], done["code"]) == ("run.done", "agent-mail", 1)
    assert done["stdout"] == {"len": len(printed), "sha256": hashlib.sha256(printed).hexdigest()}  # bytes, hashed once
    assert set(timeout) == {"at", "event", "argv0"} and timeout["event"] == "run.timeout"
    assert set(unstarted) == {"at", "event", "argv0", "error"}
    assert (unstarted["event"], unstarted["error"]) == ("run.unstarted", "filenotfounderror")
    for private in ("SECRET", "positron", "purpose", "channels", "doctor", "PRIVATE", "half an answer"):
        assert all(private not in record.getMessage() for record in caplog.records)


def test_a_quiet_run_text_gives_what_it_would_and_logs_nothing_of_its_call(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    stand_in(tmp_path / "agent-mail", "print('one of many alike')\nraise SystemExit(1)\n")
    env = {"PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}"}
    assert run(run_text(["agent-mail", "channels"], timeout=60, env=env, quiet=True)) == TextResult(
        1, "one of many alike\n", False)
    assert run(run_text([sys.executable, "-c", "import time; time.sleep(5)"], timeout=1, quiet=True)) == TextResult(
        None, None, True)
    assert run(run_text([str(tmp_path / "no-such-program")], timeout=60, quiet=True)) == TextResult(None, None, False)
    assert caplog.records == []                                      # its caller says what failed, where it matters
    run(run_text(["agent-mail", "channels"], timeout=60, env=env))
    assert [json.loads(record.getMessage())["event"] for record in caplog.records] == ["run.done"]


# Time

@pytest.mark.parametrize("text,expected", [
    ("2026-11-06T19:15:08.618240123-08:00", 1794021308.61824), ("2026-11-07T03:15:08.5Z", 1794021308.5),
    ("2026-11-07T03:15:08+00:00", 1794021308.0)])
def test_other_spellings_of_the_three_forms(text, expected):
    assert parse_time(text) == expected


@pytest.mark.parametrize("text", [
    "", "2026-11-07", "2026-11-06T19:15:08", "2026-11-06 19:15:08", "2026-13-45T99:00:00Z", 1794021308, 1794021308.0,
    ["2026-11-07T03:12:41Z"], {"t": "2026-11-07T03:12:41Z"}])
def test_a_time_with_no_offset_or_not_text_is_none(text):
    assert parse_time(text) is None


# M3 of the dashboard's whole-branch review: a time that C0.3 cannot carry is no time (`clock.zoned_seconds`).
UNCARRIED = ["0001-01-01T00:00:00+14:00", "9999-12-31T23:59:59-12:00", "0001-01-01T00:00:00Z", "1969-12-31T23:59:59Z",
             "9999-01-01T00:00:00Z", "9999-12-31T23:59:59.999999Z"]


@pytest.mark.parametrize("text", UNCARRIED)
def test_a_time_c0_3_cannot_carry_is_none_in_a_row_and_in_a_viewer(text):
    assert parse_time(text) is None
    row = {**ROWS[0], "last_activity_at": text, "viewers": [{"activity": text}, {"activity": "2026-11-06T19:14:47-08:00"}]}
    session = parse_session(row, "hera", None)
    assert (session.last_activity_at, session.viewer_activity) == (None, (1794021287.0,))


def test_the_first_and_the_last_times_carried_are_kept():
    assert (parse_time("1970-01-01T00:00:00Z"), parse_time("9998-12-31T23:59:59Z")) == (0.0, 253370764799.0)


# Rows

def test_a_session_keeps_the_named_fields_and_times_only():
    remote = parse_session(ROWS[1], "andoria-08", "andoria-08")
    assert (remote.host, remote.remote, remote.title, remote.tool, remote.status, remote.group) == (
        "andoria-08", "andoria-08", "tron-kernels", "claude", "running", "Positron")
    assert (remote.substate, remote.substate_detail) == ("background-work", "bash Arm the 15-minute steward tick")
    assert (remote.last_activity_at, remote.viewer_activity) == (1794021308.61824, (1794021287.0,))
    steward = parse_session(ROWS[2], "hera", None)
    assert (steward.conductor_name, steward.last_activity_at, steward.viewer_activity) == (
        "nix-steward", 1794021308.0, ())
    first = parse_session(ROWS[0], "hera", None)
    assert (first.title, first.tool, first.status) == ("ares-pipeline", "claude", "waiting")
    assert (first.substate_detail, first.conductor_name) == (None, None)
    assert (first.claude_session_id, first.codex_session_id, first.tmux_session, first.transcript_path) == (
        ROWS[0]["claude_session_id"], None, ROWS[0]["tmux_session"], ROWS[0]["transcript_path"])
    assert first.last_activity_at == 1794021161.0 and first.viewer_activity == ()


BASH = {"kind": "bash", "source": "transcript", "pid": 4242, "command": "LEAK-command", "env": {"LEAK": "1"},
        "task": "export TOKEN=sk-ant-api03-LEAKLEAKLEAKLEAKLEAK && agent-mail watch x --doorbell --parent 4242"}
NO_WORK = (None,) * 6  # a Background's fields after its kind, when none of them is kept


# Rewritten for ruling 13 (SEC-11): the test that asserted `background_work` is never read asserts exactly what is kept.
def test_background_work_keeps_its_named_sub_keys_and_never_a_shells_task():
    others = ("command", "env", "environment", "extra_args", "path", "account", "profile", "model", "model_id",
              "created_at", "status_source", "skip_permissions", "parent_project_path")
    viewer = {"name": "LEAK-name", "tty": "LEAK-tty", "user": "LEAK-user", "width": 137, "height": 43,
              "activity": "2026-11-06T19:14:47-08:00"}
    work = ReadsByKeyOnly(BASH)
    row = {**ROWS[0], **{name: "LEAK-" + name for name in others}, "viewers": [viewer], "background_work": work,
           "archived": True, "exit_code": 137}
    session = parse_session(row, "hera", None)
    assert session.background == Background("bash", None, None, None, None, None, "transcript")
    assert sorted(work.reads) == sorted(BACKGROUND_KEYS)            # each named sub-key once, and nothing else of it
    assert (session.archived, session.exit_code, session.viewer_activity) == (True, 137, (1794021287.0,))
    assert "LEAK" not in repr(session)


@pytest.mark.parametrize("given,kept", [
    (None, None), ({}, None), ("", None), ([], None),
    ("yes", Background("unknown", None, None, None, None, None, None)),
    (["sleep"], Background("unknown", None, None, None, None, None, None)),
    ({"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5, "elapsed": "6m12s", "source": "pane"},
     Background("workflow", None, "ledger-check", 3, 5, "6m12s", "pane")),
    ({"kind": "workflow", "task": "audit  ghp_" + "A1b2C3d4" * 5 + "\nline two", "step": 0, "steps": 5},
     Background("workflow", None, "audit ghp_⟨masked 44⟩C3d4 line two", 0, 5, None, None)),
    ({"kind": "agent", "task": "x" * 200}, Background("agent", None, "x" * 79 + "…", None, None, None, None)),
    ({"kind": "monitor", "count": 1, "task": "1 monitor", "source": "pane"},
     Background("monitor", 1, None, None, None, None, "pane")),
    ({"kind": "watcher", "task": "Wait for the build marker"}, Background("watcher", None, None, None, None, None, None)),
    ({"kind": "teammate", "task": "1 shell"}, Background("unknown", None, None, None, None, None, None)),
    ({"task": "tail -f x"}, Background("unknown", None, None, None, None, None, None)),
    ({"kind": "workflow", "step": True, "steps": "5", "elapsed": "soon; rm -rf /", "source": "LEAK", "task": " "},
     Background("workflow", None, None, None, None, None, None))])
def test_parse_background(given, kept):
    assert parse_background(given) == kept


# The ruling on Task 2 (SEC-11): a task is sanitized again once its white space is joined, since a key word and its
# value on two lines are a credential only when they stand on one. Each vector's second word group is the value.
SPLIT_CREDENTIALS = [
    ("deploy --password\nhunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),
    ("deploy --password\r\nhunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),
    ("deploy --password\u00a0hunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),      # a no-break space
    ("deploy --password\u2028hunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),      # a line separator
    ("deploy --password \n\t hunter2hunter2abc", "deploy --password hunt⟨masked 17⟩2abc"),
    ("run token\n= abcdefgh12345678XYZ", "run token = abcd⟨masked 19⟩8XYZ"),
    ("export API_KEY\n=abcdefgh12345678XYZ", "export API_KEY =abcd⟨masked 19⟩8XYZ"),
    ("curl -H 'Authorization: Bearer\nLEAKLEAKLEAKLEAKLEAK'", "curl -H 'Authorization: Bearer LEAK⟨masked 20⟩LEAK'")]


@pytest.mark.parametrize("task,kept", SPLIT_CREDENTIALS)
@pytest.mark.parametrize("kind", ["workflow", "agent"])
def test_a_credential_split_across_white_space_in_a_task_is_masked(kind, task, kept):
    got = parse_background({"kind": kind, "task": task}).task
    assert got == kept and sanitize(got) == got
    assert not any(word in got for word in ("hunter2hunter2abc", "abcdefgh12345678XYZ", "LEAKLEAKLEAKLEAKLEAK"))


def test_a_tasks_first_pass_stands_and_its_cut_counts_the_second_passes_mask():
    token = "ghp_" + "A1b2C3d4" * 5
    assert parse_background({"kind": "agent", "task": f"audit\u200b {token}\x07 --password\nhunter2hunter2abc"}).task == (
        "audit ghp_⟨masked 44⟩C3d4 --password hunt⟨masked 17⟩2abc")
    long = "x" * 60 + " --password\nhunter2hunter2abc"                # 89 characters once joined, 91 once masked
    assert parse_background({"kind": "agent", "task": long}).task == "x" * 60 + " --password hunt⟨ma…"


def test_the_background_names_and_the_record_are_the_ones_the_contract_names():
    assert BACKGROUND_KEYS == ("kind", "count", "task", "step", "steps", "elapsed", "source")
    assert BACKGROUND_KINDS == ("workflow", "agent", "bash", "monitor", "watcher") and TASK_MOST == 80
    assert ELAPSED.pattern == r"[0-9]+[hms](?: ?[0-9]+[hms])*" and (ELAPSED_MOST, COUNT_MOST) == (16, 999_999_999)
    assert tuple(f.name for f in dataclasses.fields(Background)) == BACKGROUND_KEYS
    with pytest.raises(dataclasses.FrozenInstanceError):
        parse_background({"kind": "agent"}).kind = "bash"


@pytest.mark.parametrize("given,kept", [
    # a count and a step are kept whatever the kind, when an int that is no bool and not negative
    ({"kind": "bash", "count": 3, "step": 1, "steps": 2}, Background("bash", 3, None, 1, 2, None, None)),
    ({"kind": "bash", "count": -1, "step": 2.0, "steps": None}, Background("bash", *NO_WORK)),
    ({"kind": "teammate", "count": 2, "elapsed": "1h 2m 3s", "source": "pane+transcript"},
     Background("unknown", 2, None, None, None, "1h 2m 3s", "pane+transcript")),
    ({"kind": ["workflow"], "task": "x"}, Background("unknown", *NO_WORK)),  # a kind that is no text names none
    # a task that is no text, or of which the sanitizer leaves nothing, is none; one of exactly the cap is whole
    ({"kind": "agent", "task": ["Collect the details"]}, Background("agent", *NO_WORK)),
    ({"kind": "agent", "task": "\u200b \x07"}, Background("agent", *NO_WORK)),
    ({"kind": "agent", "task": "y" * 80}, Background("agent", None, "y" * 80, None, None, None, None)),
    ({"kind": "agent", "task": "\tfirst\r\nsecond \u2028 third  "},
     Background("agent", None, "first second third", None, None, None, None)),
    # an elapsed time is kept only in agent-deck's own form, the whole of it
    ({"kind": "agent", "elapsed": "45s"}, Background("agent", None, None, None, None, "45s", None)),
    ({"kind": "agent", "elapsed": "6m12s\n"}, Background("agent", *NO_WORK)),
    ({"kind": "agent", "elapsed": "6m 12s LEAK"}, Background("agent", *NO_WORK)),
    ({"kind": "agent", "elapsed": 372}, Background("agent", *NO_WORK)),
    # and only at a length a row's line can carry (M2, M16 and M40 of the whole-branch review): 16 characters, 9 digits
    ({"kind": "agent", "elapsed": "999h 59m 59s 59s"}, Background("agent", None, None, None, None, "999h 59m 59s 59s", None)),
    ({"kind": "agent", "elapsed": "9999h 59m 59s 59s"}, Background("agent", *NO_WORK)),
    ({"kind": "agent", "elapsed": "9" * 5000 + "s"}, Background("agent", *NO_WORK)),
    ({"kind": "agent", "elapsed": "1s" * 5001}, Background("agent", *NO_WORK)),
    ({"kind": "workflow", "count": 999_999_999, "step": 999_999_999, "steps": 999_999_999},
     Background("workflow", 999_999_999, None, 999_999_999, 999_999_999, None, None)),
    ({"kind": "workflow", "count": 10 ** 9, "step": 10 ** 9, "steps": 10 ** 4000}, Background("workflow", *NO_WORK)),
    ({"kind": "agent", "source": ["pane"]}, Background("agent", *NO_WORK))])
def test_a_background_sub_key_out_of_its_form_reads_as_no_value(given, kept):
    assert parse_background(given) == kept


def test_archived_and_exit_code_are_read_only_in_their_own_types():
    got = [(s.archived, s.exit_code) for s in (parse_session({**ROWS[0], "archived": a, "exit_code": e}, "hera", None)
                                               for a, e in ((True, 0), ("true", "1"), (None, True), (1, 2.5)))]
    assert got == [(True, 0), (False, None), (False, None), (False, None)]
    plain = parse_session(ROWS[0], "hera", None)  # a row that names none of the three
    assert (plain.background, plain.archived, plain.exit_code) == (None, False, None)
    assert parse_session({**ROWS[0], "exit_code": -1}, "hera", None).exit_code == -1  # a signal's, as Go reports it


class ReadsByKeyOnly(dict):
    """A row that notes each key read from it by name, and fails on any read of the whole of it."""
    def __init__(self, data):
        super().__init__(data)
        self.reads = []

    def get(self, key, default=None):
        self.reads.append(key)
        return super().get(key, default)

    def __getitem__(self, key):
        self.reads.append(key)
        return super().__getitem__(key)

    def __contains__(self, key):
        self.reads.append(key)
        return super().__contains__(key)

    def whole(self, *args, **kwargs):
        raise AssertionError("a row is read by the names of its fields, never as a whole")

    __iter__ = keys = values = items = copy = whole


def test_a_row_is_read_by_the_names_in_keep_and_a_viewer_by_its_activity_alone():
    watching = ReadsByKeyOnly({"name": "2026-11-06T19:14:47-08:00", "tty": "/dev/ttys004", "user": "johnw",
                               "activity": "2026-11-06T19:14:47-08:00"})
    idle = ReadsByKeyOnly({"name": "2026-11-06T19:14:47-08:00", "activity": None})  # no activity: no fallback to a name
    row = ReadsByKeyOnly({**ROWS[0], "viewers": [watching, idle]})  # ROWS[0] has a `command` that holds a key
    session = parse_session(row, "hera", None)
    assert set(row.reads) <= set(KEEP) and "command" not in row.reads
    assert set(watching.reads) == set(idle.reads) == {"activity"}
    assert session.viewer_activity == (1794021287.0,)


def test_keep_and_the_session_fields_are_the_ones_the_contract_names():
    assert KEEP == ("id", "title", "tool", "status", "substate", "substate_detail", "group", "conductor_name",
                    "claude_session_id", "codex_session_id", "tmux_session", "transcript_path", "last_activity_at",
                    "viewers", "background_work", "archived", "exit_code",
                    "tmux_socket_name")  # the last since CC-182
    assert [f.name for f in dataclasses.fields(Session)] == [
        "id", "title", "host", "remote", "tool", "status", "substate", "substate_detail", "group", "conductor_name",
        "claude_session_id", "codex_session_id", "tmux_session", "transcript_path", "last_activity_at",
        "viewer_activity", "background", "archived", "exit_code", "by_directory", "tmux_socket"]
    with pytest.raises(dataclasses.FrozenInstanceError):
        parse_session(ROWS[0], "hera", None).status = "stopped"


# R2 of the dashboard's residual round: a row's doing line is made at each serve, on the event loop, by two sanitizer
# passes over its `substate_detail`, so the catalog keeps no more of one than DETAIL_KEPT characters.
@pytest.mark.parametrize("length", [0, 1, 3_999, 4_000, 4_001, 1_000_000])
def test_a_substate_detail_is_kept_to_its_first_4000_characters_cut_as_agent_deck_gave_it(length):
    detail = ("bash \x1b[1mmake\x1b[0m\n\ttoken=x " * (length // 24 + 1))[:length]   # nothing of it sanitized or joined
    session = parse_session({**ROWS[0], "substate_detail": detail}, "hera", None)
    assert DETAIL_KEPT == 4_000 and detail[:4_000].startswith(session.substate_detail)
    # a detail that fits is kept whole; a longer one loses at most the word that the cut fell in
    assert session.substate_detail == detail if length <= 4_000 else 4_000 - 24 < len(session.substate_detail) <= 4_000


def test_a_word_that_the_cut_of_a_substate_detail_falls_in_is_dropped_whole():
    # the sanitizer reads what is kept: a credential cut after a few characters of its value would be too short for it
    # to know, and those characters would be served in a live line (shape.chats), so no word is kept in part
    secret = "hunter2hunter2hunter2abc"
    for lead in ("--password ", "token=", "export API_KEY="):
        for kept_of_value in (0, 1, 3, 8):
            head = "make all " * 500
            head = head[:DETAIL_KEPT - len(lead) - kept_of_value]
            head = head[:-1] + " " if not head.endswith(" ") else head
            detail = head + lead + secret + " && ./run"
            got = parse_session({**ROWS[0], "substate_detail": detail}, "hera", None).substate_detail
            assert len(got) <= DETAIL_KEPT and detail.startswith(got)
            assert not any(got.endswith(lead.rstrip() + secret[:n]) or got.endswith(secret[:n]) for n in range(1, len(secret)))
    whole = "a" * 3_990 + " tail"          # the cut falls at a word's end: nothing is dropped
    assert parse_session({**ROWS[0], "substate_detail": whole + " " + "b" * 50}, "hera", None).substate_detail == whole
    blob = "c" * 5_000                      # no white space at all: its first 4,000 characters stand
    assert parse_session({**ROWS[0], "substate_detail": blob}, "hera", None).substate_detail == blob[:DETAIL_KEPT]


def test_a_field_of_the_wrong_type_reads_as_no_value():
    row = {"id": "0a1b2c3d-1794000000", "title": 7, "tool": ["claude"], "status": None, "group": {"a": 1},
           "substate": True, "last_activity_at": 12345, "viewers": "none"}
    session = parse_session(row, "hera", None)
    assert (session.title, session.tool, session.status, session.group, session.substate) == (None,) * 5
    assert (session.last_activity_at, session.viewer_activity) == (None, ())
    odd = {**ROWS[1], "viewers": [None, "x", 3, {}, {"activity": None}, {"activity": "yesterday"}, {"activity": 5},
                                  {"activity": "2026-11-06T19:14:47-08:00"}, {"activity": "2026-11-07T03:15:08Z"}]}
    assert parse_session(odd, "hera", None).viewer_activity == (1794021287.0, 1794021308.0)


@pytest.mark.parametrize("row", [None, "0a1b2c3d-1794000000", [], {}, {"title": "no id"}, {"id": None}, {"id": 7},
                                 {"id": ["0a1b2c3d-1794000000"]}, {"id": ""}, {"id": "no-session-id"},
                                 {"id": "0a1b2c3d-1794000000\n"}, {"id": "chat:0a1b2c3d-1794000000"}])
def test_a_row_without_an_id_of_c0_5s_shape_is_refused(row):
    with pytest.raises(ValueError):
        parse_session(row, "hera", None)


def test_the_envelope_reads_what_go_leaves_null_and_an_error_that_says_nothing():
    assert parse_envelope({"sessions": None, "errors": None}) == ([], None)
    assert parse_envelope({}) == ([], None)
    assert parse_envelope({"sessions": [ROWS[0], "junk", 3, None], "errors": []}) == ([ROWS[0]], None)
    assert parse_envelope({"sessions": [], "errors": [{"error": "first"}, {"error": "second"}]}) == ([], "first")
    assert parse_envelope({"sessions": [], "errors": ["ssh: refused"]}) == ([], "ssh: refused")
    assert parse_envelope({"sessions": [ROWS[0]], "errors": [{"name": "clio"}]}) == ([ROWS[0]], "")  # an error still
    for odd in ("", 0, False, "failed", {"error": "x"}):  # a remote that reports in another shape has reported an error
        assert parse_envelope({"sessions": [], "errors": odd})[1] is not None


# The two rules a later task applies

def test_positron_groups_and_a_session_whose_group_cannot_be_told():
    session = parse_session(ROWS[1], "hera", None)
    for group, expected in (("Positron", True), ("Positron/ingest", True), ("Positron/", True), ("Positronic", False),
                            ("positron", False), ("my-sessions", False), ("", True), (None, True)):
        assert is_positron(dataclasses.replace(session, group=group), "hera", ()) is expected, group
    personal = parse_session(ROWS[0], "hera", None)
    assert is_positron(personal, "andoria-t2", ("andoria-t2", "andoria-t1"))
    assert not is_positron(personal, "clio", ("andoria-t2",))


def test_present_means_a_viewer_active_in_the_last_minute():
    watched = parse_session(ROWS[1], "hera", None)  # its one viewer was active at 1794021287
    at = 1794021287.0
    assert present(watched, at) and present(watched, at + 59.9) and not present(watched, at + 60)
    assert not present(watched, at + 600) and not present(parse_session(ROWS[0], "hera", None), at)
    assert present(watched, at - 59.9) and not present(watched, at - 60)  # a stamp ahead of the clock: a minute
    two = dataclasses.replace(watched, viewer_activity=(1.0, at))
    assert present(two, at + 30)  # any one viewer will do


# The catalog

def test_each_call_is_the_cli_with_its_timeout_and_a_development_tmux_directory(tmp_path, monkeypatch):
    # A gateway started from an agent session inherits its TMUX, which tmux dials before TMUX_TMPDIR, so a development
    # call clears it (the coordinator's ruling on Task 17); production's environment is left as it is.
    monkeypatch.setenv("TMUX", "/tmp/decoy,1,0")
    async def refresh_all(cat):
        await cat.refresh_local(); await cat.refresh_remotes(); await cat.refresh_conductors()
    calls = []
    cat, _ = make_catalog(tmp_path, scripted(replies_for(), calls))
    run(refresh_all(cat))
    assert calls == [
        (["agent-deck", "list", "--json"], {"timeout": 15, "env": None}),
        (["agent-deck", "remote", "list", "--json"], {"timeout": 15, "env": None}),
        (["agent-deck", "remote", "sessions", "andoria-08", "--json", "--with-errors"], {"timeout": 30, "env": None}),
        (["agent-deck", "remote", "sessions", "clio", "--json", "--with-errors"], {"timeout": 30, "env": None}),
        (["agent-deck", "remote", "andoria-08", "list", "--json"], {"timeout": 30, "env": None}),
        (["agent-deck", "remote", "clio", "list", "--json"], {"timeout": 30, "env": None}),
        (["agent-deck", "conductor", "status", "--json"], {"timeout": 15, "env": None})]
    dev_calls = []
    dev, _ = make_catalog(tmp_path, scripted(replies_for(), dev_calls), agent_deck="/dev/devbin/agent-deck",
                          tmux_tmpdir=tmp_path / "tmux")
    run(refresh_all(dev))
    assert len(dev_calls) == 7 and [argv[0] for argv, _ in dev_calls] == ["/dev/devbin/agent-deck"] * 7
    assert [kw["env"] for _, kw in dev_calls] == [{"TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": ""}] * 7


def test_the_catalog_through_the_real_runner_against_a_stand_in_for_agent_deck(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setenv("TMUX", "/tmp/decoy,1,0")  # the live server's socket, which the stand-in must see cleared
    calls = tmp_path / "calls.jsonl"
    program = stand_in(tmp_path / "agent-deck", f"""
import json, os, sys
from pathlib import Path
fixtures, calls = Path({str(FIX)!r}), Path({str(calls)!r})
with calls.open("a") as f:
    f.write(json.dumps([sys.argv[1:], os.environ.get("TMUX_TMPDIR"), os.environ.get("TMUX")]) + "\\n")
rows = json.loads((fixtures / "catalog_list.json").read_text())
replies = {{"list": rows, "remote list": [{{"name": "andoria-08"}}],
           "remote sessions andoria-08": {{"sessions": [rows[1]], "errors": []}},
           "conductor status": json.loads((fixtures / "conductor_status.json").read_text())}}
reply = replies.get(" ".join(a for a in sys.argv[1:] if not a.startswith("-")))
if reply is None:
    sys.exit(2)
print(json.dumps(reply))
""")
    cat, _ = make_catalog(tmp_path, run_json, agent_deck=str(program), tmux_tmpdir=tmp_path / "tmux")
    async def go():
        await cat.refresh_local(); await cat.refresh_remotes(); await cat.refresh_conductors()
    run(go())
    assert sorted(cat.sessions()) == sorted(row["id"] for row in ROWS)
    assert cat.session("9b8a7c6d-1794005000").host == "andoria-08"
    assert {name: state.reachable for name, state in cat.hosts().items()} == {"hera": True, "andoria-08": True}
    assert cat.conductors() == ["nix-steward"] and cat.status_of_source() == "ok"  # amended: the names alone
    seen = [json.loads(line) for line in calls.read_text().splitlines()]
    listed = [["remote", "sessions", "andoria-08", "--json", "--with-errors"], ["remote", "andoria-08", "list", "--json"]]
    assert seen[:2] == [[argv, str(tmp_path / "tmux"), ""] for argv in (["list", "--json"], ["remote", "list", "--json"])]
    assert sorted(seen[2:4]) == sorted([argv, str(tmp_path / "tmux"), ""] for argv in listed)  # the two run together
    assert seen[4:] == [[["conductor", "status", "--json"], str(tmp_path / "tmux"), ""]]
    # five commands, of which four end with code 0 and write no line, and this fleet refuses the far host's own list
    assert [(line["event"], line["code"]) for line in logged(caplog)] == [("run.done", 2)]
    assert "sk-ant" not in caplog.text and "SECRET" not in caplog.text and "ANTHROPIC" not in caplog.text


def test_a_failed_listing_keeps_the_last_good_rows_and_since_moves_only_when_reachability_does(tmp_path):
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))
    assert cat.hosts() == {} and cat.status_of_source() == "unreadable"  # nothing has been read
    run(cat.refresh_local())
    assert cat.hosts() == {"hera": HostState(True, T0, T0)} and cat.status_of_source() == "ok"
    for failure in (FAILED, TIMED_OUT, {"not": "an array"}, RunResult(0, None, 5, "0" * 64, False)):
        replies[("list",)] = failure
        clock.advance(10)
        run(cat.refresh_local())
        assert cat.hosts() == {"hera": HostState(False, T0 + 10, T0)} and cat.status_of_source() == "unreadable"
        assert sorted(cat.sessions()) == sorted(row["id"] for row in ROWS)  # what was last read stays
    replies[("list",)] = ROWS
    clock.advance(10)
    run(cat.refresh_local())
    assert cat.hosts() == {"hera": HostState(True, T0 + 50, T0 + 50)} and cat.status_of_source() == "ok"


def test_a_call_that_exited_other_than_0_has_failed_whatever_it_printed(tmp_path):
    # The CLI exits 1 when a remote failed and still prints its envelope, with the rows it could read.
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))
    async def go():
        await cat.refresh_local(); await cat.refresh_remotes(); await cat.refresh_conductors()
    run(go())
    before = (cat.sessions(), cat.conductors())
    clock.advance(10)
    replies[("list",)] = RunResult(1, [ROWS[0]], 2, "0" * 64, False)
    replies[("remote", "sessions", "clio")] = RunResult(1, {"sessions": [ROWS[1]], "errors": []}, 2, "0" * 64, False)
    replies[("conductor", "status")] = RunResult(1, {"conductors": []}, 2, "0" * 64, False)
    run(go())
    assert (cat.sessions(), cat.conductors()) == before  # nothing it printed was taken
    hosts = cat.hosts()
    assert (hosts["hera"].reachable, hosts["clio"].reachable, hosts["andoria-08"].reachable) == (False, False, True)
    assert cat.status_of_source() == "unreadable"


def test_the_listing_goes_stale_after_three_periods_of_its_source(tmp_path):
    cat, clock = make_catalog(tmp_path, scripted(replies_for()))
    run(cat.refresh_local())
    clock.advance(30)
    assert cat.status_of_source() == "ok"
    clock.advance(1)
    assert cat.status_of_source() == "stale"
    run(cat.refresh_local())
    assert cat.status_of_source() == "ok"


def test_a_listing_skips_rows_it_cannot_read_and_fails_when_it_can_read_none(tmp_path):
    replies = replies_for()
    cat, _ = make_catalog(tmp_path, scripted(replies))
    replies[("list",)] = [ROWS[0], "junk", 7, None, {"id": "not-a-session-id"}, {"title": "no id"}]
    run(cat.refresh_local())
    assert list(cat.sessions()) == ["0a1b2c3d-1794000000"] and cat.hosts()["hera"].reachable
    replies[("list",)] = [{"session_id": "0a1b2c3d-1794000000"}, "junk"]  # a format that changed: no id in any row
    run(cat.refresh_local())
    assert not cat.hosts()["hera"].reachable and cat.status_of_source() == "unreadable"
    assert list(cat.sessions()) == ["0a1b2c3d-1794000000"]
    replies[("list",)] = []  # no sessions at all is a listing like any other
    run(cat.refresh_local())
    assert cat.sessions() == {} and cat.hosts()["hera"].reachable and cat.status_of_source() == "ok"


def test_the_catalog_lists_every_session_whatever_its_title(tmp_path):
    """J249 (CC-223): no title keeps a session out of a listing. huquq-private, huququllah and Huquq, which a title
    holding "huquq" kept out until now, are listed as pi-work is, and so is a session with no title, "" or None,
    as it always was: the page's list of sessions and everything else that the catalog feeds hold them all."""
    titles = {"1a2b3c4d-1794000600": "huquq-private", "2b3c4d5e-1794000700": "huququllah",
              "3c4d5e6f-1794000800": "Huquq", "4d5e6f7a-1794000900": "pi-work", "5e6f7a8b-1794001000": "",
              "6f7a8b9c-1794001100": None}
    replies = replies_for()
    replies[("list",)] = [{**ROWS[0], "id": session_id, "title": title, "tool": "pi"}
                          for session_id, title in titles.items()]
    cat, _ = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_local())
    assert {session.id: session.title for session in cat.sessions().values()} == titles
    assert cat.hosts()["hera"].reachable and cat.status_of_source() == "ok"


def test_a_session_a_remote_lists_is_that_remotes_whichever_listing_came_last(tmp_path):
    cat, _ = make_catalog(tmp_path, scripted(replies_for()))
    run(cat.refresh_local())
    assert cat.session("9b8a7c6d-1794005000").remote is None
    run(cat.refresh_remotes())
    kernels = cat.session("9b8a7c6d-1794005000")
    assert (kernels.host, kernels.remote) == ("andoria-08", "andoria-08")
    run(cat.refresh_local())  # hera lists it too (the fixture's listing is not a real one), and it stays the remote's
    assert cat.session("9b8a7c6d-1794005000").host == "andoria-08"
    assert cat.session("0a1b2c3d-1794000000").host == "hera" and cat.session("5e6f7a8b-1794003600").host == "clio"
    assert cat.session("ffffffff-1794000000") is None and len(cat.sessions()) == 3


def test_remotes_that_fail_keep_their_rows_and_those_no_longer_listed_go(tmp_path):
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    assert cat.hosts() == {"andoria-08": HostState(True, T0, T0), "clio": HostState(True, T0, T0)}
    clock.advance(60)
    replies[("remote", "sessions", "clio")] = FAILED
    replies[("remote", "sessions", "andoria-08")] = {"sessions": [ROWS[1]], "errors": [{"error": "one row unreadable"}]}
    run(cat.refresh_remotes())
    assert cat.hosts() == {"andoria-08": HostState(False, T0 + 60, T0), "clio": HostState(False, T0 + 60, T0)}
    assert cat.session("9b8a7c6d-1794005000").host == "andoria-08" and cat.session("5e6f7a8b-1794003600").host == "clio"
    clock.advance(60)
    replies[("remote", "sessions", "andoria-08")] = TIMED_OUT
    replies[("remote", "list")] = [{"name": "andoria-08"}]  # clio is removed from agent-deck's remotes
    run(cat.refresh_remotes())
    assert cat.hosts() == {"andoria-08": HostState(False, T0 + 60, T0)}
    assert cat.session("5e6f7a8b-1794003600") is None and cat.session("9b8a7c6d-1794005000").host == "andoria-08"
    clock.advance(60)
    replies[("remote", "sessions", "andoria-08")] = {"sessions": None, "errors": None}  # Go's empty slices
    run(cat.refresh_remotes())
    assert cat.hosts() == {"andoria-08": HostState(True, T0 + 180, T0 + 180)}
    assert cat.session("9b8a7c6d-1794005000") is None


# An envelope the reader cannot read, as after agent-deck changes its format, is a call that failed, as a listing hera
# cannot read is: the remote keeps its last rows and is unreachable. The CLI always writes `sessions`, and as a list,
# so none of these is a remote that has no sessions.
@pytest.mark.parametrize("envelope", [
    pytest.param({"sessions": ["junk"], "errors": []}, id="a row that is no object"),
    pytest.param({"sessions": ["junk", 7, None], "errors": []}, id="no row an object"),
    pytest.param({"sessions": [[ROWS[1]]], "errors": []}, id="a row as a list"),
    pytest.param({"sessions": [{"session_id": "9b8a7c6d-1794005000"}], "errors": []}, id="rows without an id"),
    pytest.param({"sessions": "x", "errors": []}, id="sessions as text"),
    pytest.param({"sessions": {"andoria-08": [ROWS[1]]}, "errors": []}, id="sessions by host"),
    pytest.param({"sessions": {}, "errors": []}, id="sessions by host, with no host"),
    pytest.param({"sessions": 7, "errors": []}, id="sessions as a number"),
    pytest.param({"items": [ROWS[1]], "errors": []}, id="the key renamed"),
    pytest.param({"errors": []}, id="no sessions key"),
    pytest.param({}, id="an empty object"),
    pytest.param([ROWS[1]], id="a bare array, as without --with-errors"),
    pytest.param(None, id="exit 0 and no JSON")])
def test_a_remote_envelope_that_cannot_be_read_is_a_failed_call_not_a_remote_with_no_sessions(tmp_path, envelope):
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    clock.advance(60)
    replies[("remote", "sessions", "andoria-08")] = envelope
    run(cat.refresh_remotes())
    assert cat.hosts() == {"andoria-08": HostState(False, T0 + 60, T0), "clio": HostState(True, T0, T0 + 60)}
    assert sorted(cat.sessions()) == ["5e6f7a8b-1794003600", "9b8a7c6d-1794005000"]  # what was last read stays
    assert cat.session("9b8a7c6d-1794005000").host == "andoria-08"
    # The next good envelope ends the failure.
    clock.advance(60)
    replies[("remote", "sessions", "andoria-08")] = {"sessions": [ROWS[1]], "errors": []}
    run(cat.refresh_remotes())
    assert cat.hosts()["andoria-08"] == HostState(True, T0 + 120, T0 + 120)


def test_a_remote_envelope_that_lists_nothing_or_some_readable_rows_is_still_a_listing(tmp_path):
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    for envelope, held in (({"sessions": None, "errors": None}, []),  # Go's empty slices
                           ({"sessions": [], "errors": []}, []),
                           ({"sessions": [ROWS[1], "junk", 7, [ROWS[0]]], "errors": []}, ["9b8a7c6d-1794005000"]),
                           ({"sessions": [ROWS[0]], "errors": None}, ["0a1b2c3d-1794000000"])):
        clock.advance(60)
        replies[("remote", "sessions", "andoria-08")] = envelope
        run(cat.refresh_remotes())
        state = cat.hosts()["andoria-08"]
        assert (state.reachable, state.listed_at) == (True, clock.now())
        assert sorted(s.id for s in cat.sessions().values() if s.host == "andoria-08") == held  # the rows it listed


def test_the_remotes_are_called_together_so_that_a_dead_one_holds_up_no_other(tmp_path):
    async def go():
        calling, together = set(), asyncio.Event()
        answer = scripted(replies_for())
        async def waits_for_the_other(argv, **kw):
            if argv[1:3] == ["remote", "sessions"]:
                calling.add(argv[3])
                if len(calling) == 2:
                    together.set()
                await asyncio.wait_for(together.wait(), 2)  # one call after the other never gets the second started
            return await answer(argv, **kw)
        cat, _ = make_catalog(tmp_path, waits_for_the_other)
        await cat.refresh_remotes()
        return cat
    cat = run(go())
    assert {name: state.reachable for name, state in cat.hosts().items()} == {"andoria-08": True, "clio": True}


# What agent-deck gives of a remote's sessions in its envelope, as 1.16.40 does: no `tmux_session`. The remote's own
# listing (`remote <name> list --json`) has it, with a `command` that is never read.
def enveloped(row: dict) -> dict:
    return {key: value for key, value in row.items() if key != "tmux_session"}


def test_a_remotes_tmux_names_are_taken_from_its_own_listing(tmp_path):
    replies = replies_for()
    pi = {**ROWS[2], "id": "7d53a53b-1795543664", "tool": "pi"}
    replies[("remote", "sessions", "andoria-08")] = {"sessions": [enveloped(ROWS[1]), pi], "errors": []}
    own = ReadsByKeyOnly({"id": ROWS[1]["id"], "tmux_session": "agentdeck_tron-kernels_9b8a7c6d", "command": "SECRET"})
    replies[("remote", "andoria-08", "list")] = [
        own,
        {"id": pi["id"], "tmux_session": "agentdeck_agentx_9728a157", "status": "stopped", "title": "another"},
        {"id": "ffffffff-1794000000", "tmux_session": "agentdeck_unlisted_ffffffff"}]
    cat, _ = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    kernels, agentx = cat.session(ROWS[1]["id"]), cat.session(pi["id"])
    assert (kernels.tmux_session, agentx.tmux_session) == ("agentdeck_tron-kernels_9b8a7c6d", "agentdeck_agentx_9728a157")
    # Nothing else of the remote's own row is taken, and it adds no session and takes none away.
    assert kernels == dataclasses.replace(parse_session(enveloped(ROWS[1]), "andoria-08", "andoria-08"),
                                          tmux_session="agentdeck_tron-kernels_9b8a7c6d")
    assert (agentx.status, agentx.title) == (pi["status"], pi["title"]) and cat.session("ffffffff-1794000000") is None
    assert cat.hosts()["andoria-08"] == HostState(True, T0, T0)
    assert cat.session(ROWS[2]["id"]).tmux_session is None  # clio's own listing failed: its row has none
    # Of the remote's own row these three alone are read (SEC-11; the socket's name since CC-182)
    assert set(own.reads) == {"id", "tmux_session", "tmux_socket_name"}


def test_a_name_that_the_envelope_gives_stands_and_one_out_of_its_form_is_not_taken(tmp_path):
    replies = replies_for()
    odd = [{**enveloped(ROWS[1]), "id": f"{n:08x}-1794005000"} for n in range(1, 7)]
    replies[("remote", "sessions", "andoria-08")] = {"sessions": [ROWS[1], *odd], "errors": []}
    replies[("remote", "andoria-08", "list")] = [
        {"id": ROWS[1]["id"], "tmux_session": "another_name"}, "no row", {"tmux_session": "agentdeck_x"},
        *({"id": row["id"], "tmux_session": name} for row, name in zip(odd, (
            "-t", "name with space", "a" * 129, 7, None, "name;rm")))]
    cat, _ = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    assert cat.session(ROWS[1]["id"]).tmux_session == "agentdeck_tron-kernels_9b8a7c6d"
    assert [cat.session(row["id"]).tmux_session for row in odd] == [None] * 6
    assert cat.hosts()["andoria-08"].reachable


@pytest.mark.parametrize("failed", [FAILED, TIMED_OUT, RunResult(1, [{"id": ROWS[1]["id"], "tmux_session": "other"}], 9,
                                                                 "0" * 64, False),
                                    {"sessions": []}, "text", None])
def test_an_own_listing_that_fails_keeps_the_names_it_last_gave_and_fails_nothing_else(tmp_path, failed):
    replies = replies_for()
    replies[("remote", "sessions", "andoria-08")] = {"sessions": [enveloped(ROWS[1])], "errors": []}
    replies[("remote", "andoria-08", "list")] = [{"id": ROWS[1]["id"], "tmux_session": "agentdeck_tron-kernels_9b8a7c6d"}]
    cat, clock = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    clock.advance(60)
    replies[("remote", "andoria-08", "list")] = failed
    run(cat.refresh_remotes())
    # The envelope was read: the host is reachable and listed now, and the session keeps the name it had.
    assert cat.hosts()["andoria-08"] == HostState(True, T0, T0 + 60)
    assert cat.session(ROWS[1]["id"]).tmux_session == "agentdeck_tron-kernels_9b8a7c6d"
    # An own listing that is read and no longer names the session takes the name away.
    replies[("remote", "andoria-08", "list")] = []
    run(cat.refresh_remotes())
    assert cat.session(ROWS[1]["id"]).tmux_session is None


def test_an_envelope_that_fails_is_not_made_good_by_the_own_listing(tmp_path):
    replies = replies_for()
    replies[("remote", "sessions", "andoria-08")] = {"sessions": [], "errors": [{"error": "ssh: timed out"}]}
    replies[("remote", "andoria-08", "list")] = [{"id": ROWS[1]["id"], "tmux_session": "agentdeck_tron-kernels_9b8a7c6d"}]
    cat, _ = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    assert cat.hosts()["andoria-08"] == HostState(False, T0, None) and cat.session(ROWS[1]["id"]) is None


def test_a_remote_list_that_cannot_be_read_leaves_the_hosts_as_they_were(tmp_path):
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    before = (cat.hosts(), cat.sessions())
    for unreadable in (FAILED, TIMED_OUT, {"not": "a list"}, RunResult(0, None, 5, "0" * 64, False)):
        replies[("remote", "list")] = unreadable
        clock.advance(60)
        run(cat.refresh_remotes())
        assert (cat.hosts(), cat.sessions()) == before


def test_a_remote_list_that_cannot_be_read_is_logged_by_its_code_alone(tmp_path, caplog):
    # M18 of the dashboard's whole-branch review: the contracts give a failed `remote list` no place in the snapshot
    # or in health (C3.7's Host is of a remote that was listed), so it shows in the log alone, at each round.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    replies = replies_for()
    replies[("remote", "list")] = RunResult(1, {"error": "config LEAK"}, 5, "0" * 64, False)
    cat, clock = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    assert cat.hosts() == {}                                             # at a start: no remote is known, and nothing says so
    for unreadable in (TIMED_OUT, {"not": "a list"}, RunResult(0, None, 5, "0" * 64, False)):
        replies[("remote", "list")] = unreadable
        run(cat.refresh_remotes())
    replies[("remote", "list")] = [{"name": "andoria-08"}]
    run(cat.refresh_remotes())                                           # a list that was read logs nothing
    events = [json.loads(record.getMessage()) for record in caplog.records]
    assert [{k: v for k, v in e.items() if k != "at"} for e in events] == [
        {"event": "catalog.remote_list_failed", "code": 1, "timed_out": False},
        {"event": "catalog.remote_list_failed", "code": None, "timed_out": True},
        {"event": "catalog.remote_list_failed", "code": 0, "timed_out": False},
        {"event": "catalog.remote_list_failed", "code": 0, "timed_out": False}]
    assert "LEAK" not in caplog.text and list(cat.hosts()) == ["andoria-08"]


def test_only_remote_names_that_are_safe_as_an_argument_are_called(tmp_path):
    replies = replies_for()
    replies[("remote", "list")] = [
        {"name": "--help"}, {"name": "-x"}, {"name": ""}, {"name": 7}, {"name": None}, {"nom": "a"}, "clio", None,
        {"name": "two words"}, {"name": "bad\nname"}, {"name": "clio"}, {"name": "clio"}, {"name": "andoria-08"},
        {"name": "Andoria_t2.local"}]
    replies[("remote", "sessions", "Andoria_t2.local")] = {"sessions": [], "errors": []}
    calls = []
    cat, _ = make_catalog(tmp_path, scripted(replies, calls))
    run(cat.refresh_remotes())
    assert [argv[3] for argv, _ in calls[1:4]] == ["clio", "andoria-08", "Andoria_t2.local"]  # each once, in order
    assert [argv[2] for argv, _ in calls[4:]] == ["clio", "andoria-08", "Andoria_t2.local"]   # and its own listing
    assert list(cat.hosts()) == ["clio", "andoria-08", "Andoria_t2.local"]


def test_conductor_status_gives_the_conductors_names_and_whether_they_are_enabled_and_a_failed_call_leaves_them(
        tmp_path):
    # Amended for the residual round's ruling on the conductor-status clause: `conductor status` supplies `enabled`
    # and the conductors' names alone; a conductor's session, its title and whether it runs are the listing's
    # (`executors.conductor.conductor_session`), so nothing else of a row is kept.
    replies = replies_for()
    cat, _ = make_catalog(tmp_path, scripted(replies))
    assert (cat.conductors(), cat.conductors_enabled()) == ([], False)  # nothing said yet
    run(cat.refresh_conductors())
    assert (cat.conductors(), cat.conductors_enabled()) == (["nix-steward"], True)
    for failure in (FAILED, TIMED_OUT, {"daemon_running": False}, {"conductors": "none"}, ["not", "an", "object"],
                    {"enabled": "yes", "conductors": []}, {"enabled": True}):
        replies[("conductor", "status")] = failure
        run(cat.refresh_conductors())
        assert (cat.conductors(), cat.conductors_enabled()) == (["nix-steward"], True)
    replies[("conductor", "status")] = {"enabled": True, "conductors": [
        {"name": "director", "session_id": "nope", "session_title": 5, "running": "yes", "last_activity_at": "soon",
         "profile": "LEAK"}, {"session_id": "5e6f7a8b-1794003600"}, {"name": 4}, "junk", None, {"name": "director"}]}
    run(cat.refresh_conductors())
    assert cat.conductors() == ["director"]  # each name once, in agent-deck's order
    replies[("conductor", "status")] = {"conductors": None}  # Go's empty slice: no conductor is left
    run(cat.refresh_conductors())
    assert (cat.conductors(), cat.conductors_enabled()) == ([], True)
    replies[("conductor", "status")] = {"enabled": False}  # agent-deck's word while no conductor is set up
    run(cat.refresh_conductors())
    assert (cat.conductors(), cat.conductors_enabled()) == ([], False)
    replies[("conductor", "status")] = {"enabled": False, "conductors": [{"name": "director"}]}
    run(cat.refresh_conductors())
    assert (cat.conductors(), cat.conductors_enabled()) == (["director"], False)


def test_by_host_lists_hera_first_then_each_remote_and_says_when_the_conductors_were_read(tmp_path):
    replies = replies_for()
    replies[("remote", "sessions", "clio")] = {"sessions": [], "errors": [{"name": "clio", "host": "clio", "error": "x"}]}
    cat, clock = make_catalog(tmp_path, scripted(replies))  # as test_refresh_lists_hosts_and_marks_failures builds it
    async def go():
        await cat.refresh_local(); await cat.refresh_remotes(); await cat.refresh_conductors()
    assert cat.by_host() == [] and cat.conductors_at() is None  # nothing has been read
    run(go())
    assert cat.conductors_at() == 1794090000.0
    assert [(host, [s.id for s in rows]) for host, rows in cat.by_host()] == [
        ("hera", ["0a1b2c3d-1794000000", "5e6f7a8b-1794003600"]),    # 9b8a7c6d is andoria-08's, whatever hera lists
        ("andoria-08", ["9b8a7c6d-1794005000"]), ("clio", [])]
    assert [(s.host, s.remote) for _, rows in cat.by_host() for s in rows] == [
        ("hera", None), ("hera", None), ("andoria-08", "andoria-08")]
    for failure in (FAILED, TIMED_OUT, {"daemon_running": False}):  # a read that fails leaves the earlier time
        clock.advance(30)
        replies[("conductor", "status")] = failure
        run(cat.refresh_conductors())
        assert cat.conductors_at() == T0
    replies[("conductor", "status")] = {"enabled": False}  # agent-deck's word while no conductor is set up: a read
    run(cat.refresh_conductors())
    assert cat.conductors_at() == T0 + 90


def test_by_host_keeps_each_listings_order_its_archived_sessions_and_any_other_host(tmp_path):
    replies = replies_for()
    late = {**ROWS[0], "id": "1a1a1a1a-1794000001", "title": "late", "archived": True}
    early = {**ROWS[0], "id": "ffffffff-1794000002", "title": "early"}
    replies[("list",)] = [ROWS[2], early, ROWS[1], late, ROWS[0]]  # agent-deck's order, which is not the ids'
    replies[("remote", "list")] = [{"name": "clio"}, {"name": "andoria-08"}]
    replies[("remote", "sessions", "clio")] = {"sessions": [{**ROWS[1], "id": "2b2b2b2b-1794000003"}, ROWS[1]],
                                               "errors": []}
    cat, _ = make_catalog(tmp_path, scripted(replies))
    run(cat.refresh_remotes())
    assert [(host, [s.id for s in rows]) for host, rows in cat.by_host()] == [  # hera not yet tried: no host of hosts()
        ("clio", ["2b2b2b2b-1794000003"]), ("andoria-08", ["9b8a7c6d-1794005000"])]
    run(cat.refresh_local())
    listed = cat.by_host()
    assert [(host, [s.id for s in rows]) for host, rows in listed] == [
        ("hera", ["5e6f7a8b-1794003600", "ffffffff-1794000002", "1a1a1a1a-1794000001", "0a1b2c3d-1794000000"]),
        ("clio", ["2b2b2b2b-1794000003"]),  # 9b8a7c6d, which both remotes list, is the later one's, as sessions() has it
        ("andoria-08", ["9b8a7c6d-1794005000"])]
    assert [s.archived for s in listed[0][1]] == [False, False, True, False]  # an archived session is in it
    everyone = [s for _, rows in listed for s in rows]
    assert {s.id: s for s in everyone} == cat.sessions() and len(everyone) == len(cat.sessions())
    assert all(s.host == host for host, rows in listed for s in rows)
    cat.set_hosts({**cat.hosts(), "andoria-t2": HostState(False, T0, None)})  # a host that is no remote of agent-deck's
    assert [host for host, _ in cat.by_host()] == ["hera", "clio", "andoria-08", "andoria-t2"]
    assert cat.by_host()[-1] == ("andoria-t2", [])
    cat.by_host()[0][1].clear()  # what it hands out is a copy
    assert len(cat.by_host()[0][1]) == 4


def test_what_the_catalog_hands_out_is_a_copy(tmp_path):
    cat, _ = make_catalog(tmp_path, scripted(replies_for()))
    async def go():
        await cat.refresh_local(); await cat.refresh_remotes(); await cat.refresh_conductors()
    run(go())
    cat.sessions().clear(); cat.hosts().clear(); cat.conductors().clear()  # amended for the conductor-status clause
    assert len(cat.sessions()) == 3 and len(cat.hosts()) == 3 and cat.conductors() == ["nix-steward"]


# The loop

def test_the_loops_keep_to_the_cadences_of_the_constraints():
    periods = (catalog_module.LOCAL_PERIOD_S, catalog_module.REMOTE_PERIOD_S, catalog_module.CONDUCTOR_PERIOD_S)
    assert periods == (10, 60, 30)


def quick_periods(monkeypatch):
    for name in ("LOCAL_PERIOD_S", "REMOTE_PERIOD_S", "CONDUCTOR_PERIOD_S"):
        monkeypatch.setattr(catalog_module, name, 0.01)


def test_run_refreshes_every_source_again_and_again_until_stopped(tmp_path, monkeypatch):
    quick_periods(monkeypatch)
    counts = collections.Counter()
    answer = scripted(replies_for())
    async def counting(argv, **kw):
        counts[" ".join(a for a in argv[1:] if not a.startswith("-"))] += 1
        return await answer(argv, **kw)
    cat, _ = make_catalog(tmp_path, counting)
    async def go():
        stop = asyncio.Event()
        task = asyncio.create_task(cat.run(stop))
        for _ in range(500):
            if min(counts["list"], counts["remote list"], counts["conductor status"]) >= 3:
                break
            await asyncio.sleep(0.01)
        stop.set()
        await asyncio.wait_for(task, 5)
        stopped = dict(counts)
        await asyncio.sleep(0.1)
        return stopped, dict(counts)
    stopped, later = run(go())
    assert min(stopped["list"], stopped["remote list"], stopped["conductor status"]) >= 3
    assert min(stopped["remote sessions andoria-08"], stopped["remote sessions clio"]) >= 2
    assert later == stopped  # nothing runs once run has returned
    assert len(cat.sessions()) == 3 and cat.status_of_source() == "ok" and len(cat.conductors()) == 1


def test_rounds_start_one_period_apart_even_when_a_round_takes_long(tmp_path, monkeypatch):
    for name in ("LOCAL_PERIOD_S", "REMOTE_PERIOD_S", "CONDUCTOR_PERIOD_S"):
        monkeypatch.setattr(catalog_module, name, 0.5)
    answer = scripted(replies_for())
    starts = []
    async def slow(argv, **kw):  # a call that takes four fifths of the period, as a dead remote takes its timeout
        if argv[1] == "list":
            starts.append(asyncio.get_running_loop().time())
        await asyncio.sleep(0.4)
        return await answer(argv, **kw)
    cat, _ = make_catalog(tmp_path, slow)
    async def go():
        stop = asyncio.Event()
        task = asyncio.create_task(cat.run(stop))
        for _ in range(500):
            if len(starts) >= 4:
                break
            await asyncio.sleep(0.01)
        stop.set()
        await asyncio.wait_for(task, 5)
    run(go())
    gaps = [later - earlier for earlier, later in zip(starts, starts[1:])]
    assert len(gaps) >= 3 and min(gaps) < 0.8  # a whole period slept after each round would make every gap 0.9+


def test_a_refresh_that_raises_does_not_end_its_loop(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    quick_periods(monkeypatch)
    answer = scripted(replies_for())
    tries = []
    async def flaky(argv, **kw):
        if argv[1] == "list":
            tries.append(argv)
            if len(tries) == 1:
                raise RuntimeError("boom: sk-ant-api03-LEAKLEAKLEAKLEAKLEAK")
        return await answer(argv, **kw)
    cat, _ = make_catalog(tmp_path, flaky)
    async def go():
        stop = asyncio.Event()
        task = asyncio.create_task(cat.run(stop))
        for _ in range(500):
            if cat.session("0a1b2c3d-1794000000") is not None:
                break
            await asyncio.sleep(0.01)
        stop.set()
        await asyncio.wait_for(task, 5)
    run(go())
    assert len(tries) >= 2 and cat.session("0a1b2c3d-1794000000") is not None
    events = [json.loads(record.getMessage()) for record in caplog.records]
    failed = [(e["event"], e["source"], e["error"]) for e in events if e["event"].startswith("catalog.")]
    assert failed == [("catalog.refresh_failed", "local", "runtimeerror")]
    assert "boom" not in caplog.text and "LEAK" not in caplog.text


@pytest.mark.parametrize("how", ["stop", "cancel"])
def test_stopping_or_cancelling_the_loop_ends_every_call_in_flight(tmp_path, how):
    async def go():
        started, cancelled = [], []
        async def hangs(argv, **kw):
            started.append(argv[1])
            try:
                await asyncio.sleep(3600)
            except asyncio.CancelledError:
                cancelled.append(argv[1])
                raise
        cat, _ = make_catalog(tmp_path, hangs)
        stop = asyncio.Event()
        task = asyncio.create_task(cat.run(stop))
        for _ in range(500):
            if len(started) == 3:
                break
            await asyncio.sleep(0.01)
        if how == "stop":
            stop.set()
            await asyncio.wait_for(task, 5)
        else:
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        return sorted(started), sorted(cancelled)
    assert run(go()) == (["conductor", "list", "remote"], ["conductor", "list", "remote"])


def test_heras_sessions_and_state_are_keyed_by_hera_whatever_the_gateway_is_named(tmp_path):
    # M12 of the whole-branch review: every item's host for a `local/` location is the literal `hera`
    # (`scanstate.host_of`), so hera's listing and its sessions are keyed by it, and `name` is for display only.
    (tmp_path / "gateway.toml").write_text(REQUIRED_KEYS + 'name = "athena"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    assert cfg.name == "athena"
    replies = {("list",): ROWS, ("remote", "list"): [{"name": "andoria-08"}],
               ("remote", "sessions", "andoria-08"): {"sessions": [], "errors": []}}
    async def fake(argv, **kw):
        words = tuple(a for a in argv[1:] if not a.startswith("-"))
        if words not in replies and len(words) == 3 and words[2] == "list":  # a remote's own listing, unscripted
            return RunResult(1, None, 0, "0" * 64, False)
        return RunResult(0, replies[words], 1, "0" * 64, False)
    clock = FakeClock(1794090000.0)
    cat = Catalog(cfg, clock, run=fake)
    async def go():
        await cat.refresh_local(); await cat.refresh_remotes()
    run(go())
    assert {session.host for session in cat.sessions().values()} == {"hera"}
    assert set(cat.hosts()) == {"hera", "andoria-08"} and cat.hosts()["hera"].reachable
    assert cat.status_of_source() == "ok"
    run(cat.refresh_remotes())  # a round of the remotes keeps hera's own state
    assert "hera" in cat.hosts() and "athena" not in cat.hosts()


# A session back after a run of listings that lacked it (C1.8's rule 9; CC-126): the count that says what rule 9's
# two minutes keep out. One line for each, by ids alone.

def backs(caplog):
    events = [json.loads(record.getMessage()) for record in caplog.records]
    return [{k: v for k, v in e.items() if k != "at"} for e in events if e["event"] == "catalog.session_back"]


def test_a_session_back_after_listings_that_lacked_it_is_logged_by_its_id_the_runs_length_and_its_seconds(tmp_path,
                                                                                                         caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))
    lost = ROWS[0]["id"]

    def listed(rows, seconds=10):
        clock.advance(seconds)
        replies[("list",)] = rows
        run(cat.refresh_local())
    run(cat.refresh_local())
    listed(ROWS)                                                         # listed throughout: nothing to say
    listed(ROWS[1:])                                                     # the first listing that lacks it
    run(cat.refresh_remotes())                                           # the remotes' round leaves hera's run alone
    listed(FAILED)                                                       # one not got neither counts nor ends the run
    listed(ROWS[1:])
    assert backs(caplog) == []
    listed(ROWS)
    assert backs(caplog) == [{"event": "catalog.session_back", "session": lost, "host": "hera", "listings": 2,
                              "seconds": 30}]
    listed(ROWS[1:])                                                     # and each run is its own
    listed(ROWS)
    assert backs(caplog)[1:] == [{"event": "catalog.session_back", "session": lost, "host": "hera", "listings": 1,
                                  "seconds": 10}]
    listed(ROWS)
    assert len(backs(caplog)) == 2
    assert "title" not in json.dumps(backs(caplog)) and ROWS[0]["title"] not in json.dumps(backs(caplog))


def test_a_remotes_session_back_is_logged_under_its_own_host_and_a_session_first_seen_is_none(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))

    def listed(rows, seconds=60):
        clock.advance(seconds)
        replies[("remote", "sessions", "clio")] = rows if isinstance(rows, RunResult) else {"sessions": rows,
                                                                                            "errors": []}
        run(cat.refresh_remotes())
    run(cat.refresh_remotes())
    listed([])                                                           # short but clean
    run(cat.refresh_local())                                             # hera's round, whose listing holds that id,
    assert backs(caplog) == []                                           # neither counts for clio nor is its return
    listed(TIMED_OUT)
    listed([ROWS[2], ROWS[0]])                                           # ROWS[0] was never clio's: it is new there
    assert backs(caplog) == [{"event": "catalog.session_back", "session": ROWS[2]["id"], "host": "clio",
                              "listings": 1, "seconds": 120}]
    run(cat.refresh_local())                                             # hera's round says nothing of a remote's
    assert len(backs(caplog)) == 1
    listed([])
    replies[("remote", "list")] = [{"name": "andoria-08"}]               # a remote named no more is watched no more
    run(cat.refresh_remotes())
    replies[("remote", "list")] = [{"name": "andoria-08"}, {"name": "clio"}]
    listed([ROWS[2]])
    assert len(backs(caplog)) == 1


def test_a_session_gone_an_hour_is_watched_for_no_more_and_the_watched_are_bounded(tmp_path, caplog, monkeypatch):
    from agent_inbox.readers import catalog
    caplog.set_level(logging.INFO, logger="agent_inbox")
    replies = replies_for()
    cat, clock = make_catalog(tmp_path, scripted(replies))

    def listed(rows, seconds=10):
        clock.advance(seconds)
        replies[("list",)] = rows
        run(cat.refresh_local())
    run(cat.refresh_local())
    listed(ROWS[1:])
    listed(ROWS[1:], catalog.BACK_WITHIN_S)
    listed(ROWS[1:])                                                     # past the hour at this listing: forgotten
    listed(ROWS)
    assert backs(caplog) == []
    listed(ROWS[1:])
    listed(ROWS[1:], catalog.BACK_WITHIN_S - 10)                         # within it still
    listed(ROWS)
    assert [(one["listings"], one["seconds"]) for one in backs(caplog)] == [(2, 3600)]
    assert catalog.BACK_WITHIN_S == 3600.0
    monkeypatch.setattr(catalog, "MISSED_MOST", 1)
    listed(ROWS[1:])                                                     # ROWS[0] is missed,
    listed(ROWS[2:])                                                     # then ROWS[1]: the older is dropped
    listed(ROWS)
    assert [one["session"] for one in backs(caplog)[1:]] == [ROWS[1]["id"]]
