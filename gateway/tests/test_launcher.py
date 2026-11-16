# gateway/tests/test_launcher.py
import json, subprocess, sys
from pathlib import Path
from agent_inbox.config import load_config
from agent_inbox.launch import launcher_argv, data_dir
from agent_inbox.readers.transcripts import Transcripts, expected_identity
from tests.helpers import run, fake_runner, router_row

LAUNCHER = Path(__file__).parents[1] / "launcher.py"
STUBS = {
    "monitor_sessions.py": "from pathlib import Path\nCWD = Path(__file__).resolve().parent\nSTATE = CWD / 'state.json'\nLOG = CWD / 'task-log.md'\n",
    "discord_qna.py": ("import json, sqlite3, sys\nfrom pathlib import Path\nROOT = Path(__file__).resolve().parent\nDB = ROOT / 'q.sqlite3'\n"
                       "def connect(path=None):\n    db = sqlite3.connect(path or DB)\n    db.execute('CREATE TABLE IF NOT EXISTS questions (id TEXT, reply TEXT)')\n    return db\n"
                       "def main():\n    import monitor_sessions as m\n    print(json.dumps({'db': str(DB), 'log': str(TASK_LOG), 'root': str(ROOT), 'state': str(m.STATE), 'in': json.load(sys.stdin)}))\n"),
    "direct_threads.py": ("import json, sqlite3\nfrom pathlib import Path\nROOT = Path(__file__).resolve().parent\nDB = ROOT / 'd.sqlite3'\n"
                          "def connect():\n    db = sqlite3.connect(DB)\n    db.execute('CREATE TABLE IF NOT EXISTS turns (event TEXT, wait TEXT)')\n    return db\n"
                          "def transcript(identity, request):\n    if request.get('op') == 'fail':\n        raise ValueError('Conversation changed')\n    return {'outcome': 'pending', 'tool': identity['tool']}\n"),
}

def launch(tmp_path, sub, payload, extra: dict[str, str] = {}, data_files: dict[str, str] = {}):
    """Run the launcher's `sub` on a copy made of STUBS, each text of `extra` appended to its stub of that name, or
    added beside them as a file of its own where STUBS has none; each text of `data_files` written, by its name, into
    the data directory first (amended for Task 13 of the dialog plan)."""
    code = tmp_path / "copy" / "director"; code.mkdir(parents=True)
    for name in STUBS.keys() | extra.keys():
        (code / name).write_text(STUBS.get(name, "") + extra.get(name, ""))
    data = tmp_path / "live"; data.mkdir()
    for name, text in data_files.items():
        (data / name).write_text(text)
    out = subprocess.run([sys.executable, "-I", str(LAUNCHER), "--code", str(code), "--data", str(data), sub],
                         input=json.dumps(payload), capture_output=True, text=True, timeout=30)
    return json.loads(out.stdout), code, data

def test_router_runs_the_copy_against_live_data(tmp_path):
    got, code, data = launch(tmp_path, "router", {"principal": "app"})
    assert got["db"] == str(data / "discord-qna.sqlite3") and got["log"] == str(data / "task-log.md")
    assert got["state"] == str(data / "state.json") and got["root"] == str(code) and got["in"] == {"principal": "app"}

def test_transcript_and_schema(tmp_path):
    got, _, _ = launch(tmp_path, "transcript", {"identity": {"tool": "claude"}, "request": {"op": "fail"}})
    assert got == {"outcome": "held", "reason": "Conversation changed"}
    got, _, data = launch(tmp_path / "b", "schema", None)
    assert got == {"router": {"questions": [["id", "TEXT"], ["reply", "TEXT"]]}, "discussion": {"turns": [["event", "TEXT"], ["wait", "TEXT"]]}}
    assert list(data.iterdir()) == []

def test_argv_and_identity(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    assert launcher_argv(cfg, tmp_path / "router/abc", "router") == [  # -B: the coordinator's ruling on Tasks 17, 18
        str(cfg.conductor_python), "-I", "-B", str(LAUNCHER), "--code", str(tmp_path / "router/abc/director"),
        "--data", str(cfg.conductor_dir / "director"), "router"]
    assert data_dir(load_config("dev", state_dir=tmp_path)) == tmp_path / "fleet" / "director"
    assert expected_identity({"session": "s"}, None)["tool"] == "claude"
    calls = []
    t = Transcripts(cfg, lambda: tmp_path, run=fake_runner({"transcript": {"outcome": "pending"}}, calls))
    assert run(t.question({"session": "s", "thread": "x"}, "claude")) == {"outcome": "pending"}
    sent = json.loads(calls[0][1])
    assert sent["request"] == {"op": "question"} and sent["identity"]["tool"] == "claude"


# Everything below goes beyond the three tests above: what the brief states for the launcher, launch.py, the transcript
# reader and fake_runner and does not test there.
import ast, dataclasses, hashlib, logging, os, sqlite3, textwrap
from contextlib import closing
import pytest
from agent_inbox.launch import call_launcher, development_env
from agent_inbox.readers.run import RunResult

TOML = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n'
# A gateway started from an agent session inherits that session's TMUX, which tmux dials before TMUX_TMPDIR (the
# coordinator's ruling on Task 17): a development call must clear it.
DECOY_TMUX = "/tmp/decoy,1,0"
HELD = {"outcome": "held", "reason": "launcher_failed"}
EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()
# R1 and R2 as the launcher meets them: discord_qna defines TASK_LOG beside itself, as R1 does, and direct_threads has
# submit_main. Each prints the paths it would use, so that a test sees where the launcher pointed them.
R_STUBS = {
    "monitor_sessions.py": STUBS["monitor_sessions.py"],
    "discord_qna.py": textwrap.dedent("""\
        import json, sys
        from pathlib import Path
        import monitor_sessions as m
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "q.sqlite3"
        TASK_LOG = ROOT / "task-log.md"
        def main():
            print(json.dumps({"db": str(DB), "task_log": str(TASK_LOG), "root": str(ROOT), "cwd": str(m.CWD),
                              "state": str(m.STATE), "log": str(m.LOG), "in": json.load(sys.stdin)}))
        """),
    "direct_threads.py": textwrap.dedent("""\
        import json, os, shutil, sys
        from pathlib import Path
        import discord_qna as q
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "d.sqlite3"
        def submit_main():
            print(json.dumps({"db": str(DB), "router_db": str(q.DB), "root": str(ROOT), "in": json.load(sys.stdin)}))
        def transcript(identity, request):
            if request.get("mode") == "continuation":
                raise ValueError("é" * 299 + "xyz")
            if request.get("prompt") == "crash":
                raise RuntimeError("not the copy's word on the conversation")
            return {"outcome": "pending", "identity": identity, "request": request,
                    "tmux": os.environ.get("TMUX_TMPDIR"), "tmux_socket": os.environ.get("TMUX"),
                    "agent_deck": shutil.which("agent-deck")}
        """),
}
# Stores made the way the live connect() functions make them (row_factory sqlite3.Row; an index; R2's added column),
# each connect() noting the path it opened beside the copy.
SCHEMA_STUBS = {
    "monitor_sessions.py": STUBS["monitor_sessions.py"],
    "discord_qna.py": textwrap.dedent('''\
        import sqlite3
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "q.sqlite3"
        def connect(path=None):
            path = Path(path or DB)
            with open(ROOT / "opened.txt", "a") as f:
                f.write(f"{path}\\n")
            db = sqlite3.connect(path)
            db.row_factory = sqlite3.Row
            db.executescript("""
                CREATE TABLE IF NOT EXISTS questions (id TEXT PRIMARY KEY, created REAL, n);
                CREATE TABLE IF NOT EXISTS seq (k INTEGER PRIMARY KEY AUTOINCREMENT, v TEXT);
                CREATE INDEX IF NOT EXISTS by_created ON questions(created);""")
            return db
        '''),
    "direct_threads.py": textwrap.dedent('''\
        import sqlite3
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "d.sqlite3"
        def connect():
            with open(ROOT / "opened.txt", "a") as f:
                f.write(f"{DB}\\n")
            db = sqlite3.connect(DB)
            db.row_factory = sqlite3.Row
            db.execute("CREATE TABLE IF NOT EXISTS turns (event TEXT PRIMARY KEY, body TEXT)")
            if "wait_at" not in [row["name"] for row in db.execute("PRAGMA table_info(turns)")]:
                db.execute("ALTER TABLE turns ADD COLUMN wait_at REAL")
            return db
        '''),
}
# A copy whose direct_threads.connect() also reaches the router's store by its DB, and both task logs, as a later
# copy might.
REACHING_STUBS = {**SCHEMA_STUBS, "direct_threads.py": textwrap.dedent('''\
    import sqlite3
    from pathlib import Path
    import discord_qna, monitor_sessions
    ROOT = Path(__file__).resolve().parent
    DB = ROOT / "d.sqlite3"
    def connect():
        discord_qna.connect().close()
        for log in (discord_qna.TASK_LOG, monitor_sessions.LOG):
            with open(log, "a") as f:
                f.write("connected\\n")
        return sqlite3.connect(DB)
    ''')}
# Runs the launcher with a decoy directory at the head of sys.path, still in isolated mode.
DECOY_FIRST = ("import runpy, sys\nsys.path.insert(0, sys.argv[1])\nsys.argv = sys.argv[2:]\n"
               "runpy.run_path(sys.argv[0], run_name='__main__')\n")


def make_copy(root: Path, stubs: dict) -> Path:
    """A copy laid out as Task 18 lays one out, the modules in `root / "director"`; returns `root`."""
    (root / "director").mkdir(parents=True)
    for name, text in stubs.items():
        (root / "director" / name).write_text(text)
    return root


def code_and_data(tmp_path: Path, stubs: dict) -> tuple[Path, Path]:
    """A copy's director directory made of `stubs`, and an empty directory for the live data."""
    data = tmp_path / "live"; data.mkdir()
    return make_copy(tmp_path / "copy", stubs) / "director", data


def launcher(code: Path, data: Path, sub: str, payload=None, prefix=(sys.executable, "-I", str(LAUNCHER))):
    return subprocess.run([*prefix, "--code", str(code), "--data", str(data), sub], input=json.dumps(payload),
                          capture_output=True, text=True, timeout=30)


def prod_config(tmp_path: Path):
    """A production configuration whose conductor, and so whose live data, is a directory under `tmp_path`."""
    (tmp_path / "gateway.toml").write_text(TOML + f'conductor_dir = "{tmp_path / "conductor"}"\n')
    return load_config("prod", state_dir=tmp_path)


def code_of(argv: list[str]) -> str:
    """The copy's director directory that a launcher command line names, its `--code`."""
    return argv[argv.index("--code") + 1]


def recorder(result=RunResult(0, {"outcome": "pending"}, 22, "0" * 64, False)):
    """A runner that records each call's arguments whole and answers every one with `result`."""
    seen = []
    async def runner(argv, *, stdin=None, timeout, env=None):
        seen.append({"argv": argv, "stdin": stdin, "timeout": timeout, "env": env})
        return result
    return seen, runner


def test_router_points_every_data_constant_into_data_and_no_root_or_cwd(tmp_path):
    code, data = code_and_data(tmp_path, R_STUBS)
    out = launcher(code, data, "router", {"principal": "app"})
    assert out.returncode == 0 and json.loads(out.stdout) == {
        "db": str(data / "discord-qna.sqlite3"), "task_log": str(data / "task-log.md"), "root": str(code),
        "cwd": str(code), "state": str(data / "state.json"), "log": str(data / "task-log.md"),
        "in": {"principal": "app"}}


def test_discussion_submit_runs_the_copy_s_submit_main_on_stdin(tmp_path):
    code, data = code_and_data(tmp_path, R_STUBS)
    payload = {"discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f", "body": "Append speed most.",
               "event_id": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"}
    out = launcher(code, data, "discussion-submit", payload)
    assert out.returncode == 0 and json.loads(out.stdout) == {
        "db": str(data / "direct-threads.sqlite3"), "router_db": str(data / "discord-qna.sqlite3"), "root": str(code),
        "in": payload}


def test_code_goes_first_on_sys_path(tmp_path):
    code, data = code_and_data(tmp_path, R_STUBS)
    decoy = tmp_path / "decoy"; decoy.mkdir()
    (decoy / "discord_qna.py").write_text("import json\ndef main():\n    print(json.dumps({'decoy': True}))\n")
    out = launcher(code, data, "router", {},
                   prefix=(sys.executable, "-I", "-c", DECOY_FIRST, str(decoy), str(LAUNCHER)))
    assert out.returncode == 0 and json.loads(out.stdout).get("root") == str(code)


def test_the_launcher_writes_no_bytecode_into_the_copy(tmp_path):
    # routercopy.verify holds only while the copy's director/ holds its files and nothing else, since CPython imports a
    # cached .pyc there in place of the source it verified; -I does not stop the cache (Task 18 review, I-2). Each
    # subcommand imports the copy's modules, and R1 imports some only when it runs, as `thread_transcript` here.
    stubs = {**R_STUBS, "thread_transcript.py": "X = 1\n",
             "discord_qna.py": R_STUBS["discord_qna.py"].replace("def main():\n",
                                                                 "def main():\n    import thread_transcript\n")}
    code, data = code_and_data(tmp_path, stubs)
    for sub, payload in (("router", {"principal": "app"}), ("discussion-submit", {}),
                         ("transcript", {"identity": {"tool": "codex"}, "request": {"op": "question"}})):
        assert launcher(code, data, sub, payload).returncode == 0
    assert sorted(path.name for path in code.iterdir()) == sorted(stubs)


def test_transcript_holds_only_on_a_value_error_with_its_first_300_characters(tmp_path):
    code, data = code_and_data(tmp_path, R_STUBS)
    identity = {"session": "s", "tool": "codex"}
    out = launcher(code, data, "transcript", {"identity": identity, "request": {"op": "question"}})
    got = json.loads(out.stdout)
    assert out.returncode == 0 and (got["outcome"], got["identity"], got["request"]) == (
        "pending", identity, {"op": "question"})
    request = {"op": "snapshot", "mode": "continuation"}
    out = launcher(code, data, "transcript", {"identity": identity, "request": request})
    assert out.returncode == 0 and json.loads(out.stdout) == {"outcome": "held", "reason": "é" * 299 + "x"}
    out = launcher(code, data, "transcript", {"identity": identity, "request": {"op": "poll", "prompt": "crash"}})
    assert out.returncode != 0 and out.stdout == ""


def test_schema_reads_scratch_stores_and_leaves_the_live_ones_alone(tmp_path):
    code, data = code_and_data(tmp_path, SCHEMA_STUBS)
    for name, table in (("discord-qna.sqlite3", "live_questions"), ("direct-threads.sqlite3", "live_turns")):
        with closing(sqlite3.connect(data / name)) as db, db:
            db.execute(f"CREATE TABLE {table} (x TEXT)")
    before = {path.name: path.read_bytes() for path in data.iterdir()}
    out = launcher(code, data, "schema")
    assert out.returncode == 0 and json.loads(out.stdout) == {
        "router": {"questions": [["id", "TEXT"], ["created", "REAL"], ["n", ""]],
                   "seq": [["k", "INTEGER"], ["v", "TEXT"]]},
        "discussion": {"turns": [["event", "TEXT"], ["body", "TEXT"], ["wait_at", "REAL"]]}}
    assert {path.name: path.read_bytes() for path in data.iterdir()} == before
    opened = [Path(line) for line in (code / "opened.txt").read_text().splitlines()]
    assert [path.name for path in opened] == ["discord-qna.sqlite3", "direct-threads.sqlite3"]
    assert opened[0].parent == opened[1].parent and not opened[0].parent.exists()
    assert not opened[0].is_relative_to(data) and not list(code.glob("*.sqlite3"))


def test_schema_points_every_data_constant_into_its_scratch_directory(tmp_path):
    code, data = code_and_data(tmp_path, REACHING_STUBS)
    out = launcher(code, data, "schema")
    assert out.returncode == 0 and json.loads(out.stdout)["discussion"] == {} and list(data.iterdir()) == []
    assert [Path(line).name for line in (code / "opened.txt").read_text().splitlines()] == [
        "discord-qna.sqlite3", "discord-qna.sqlite3"]


def test_launcher_imports_only_the_standard_library_and_the_copy():
    nodes = list(ast.walk(ast.parse(LAUNCHER.read_text())))
    names = {alias.name.split(".")[0] for node in nodes if isinstance(node, ast.Import) for alias in node.names}
    names |= {node.module.split(".")[0] for node in nodes if isinstance(node, ast.ImportFrom)}
    # amended for Task 2 of the dialog plan: J7's command_judge, imported where the copy holds it (C8.7); and for
    # Task 6 of the handover plan: the copy's notify_discord, imported for a development subcommand to stand it in
    assert names - sys.stdlib_module_names == {"monitor_sessions", "discord_qna", "direct_threads", "command_judge",
                                               "notify_discord"}


def test_call_launcher_sends_json_on_stdin_and_adds_no_environment_in_production(tmp_path, monkeypatch):
    monkeypatch.setenv("TMUX", DECOY_TMUX)  # production's environment is left as it is, whatever it holds
    cfg = prod_config(tmp_path); copy = tmp_path / "router/abc"; seen, runner = recorder()
    got = run(call_launcher(cfg, copy, "router", {"principal": "app", "text": "1"}, 90, run=runner))
    assert got.data == {"outcome": "pending"} and json.loads(seen[0]["stdin"]) == {"principal": "app", "text": "1"}
    assert (seen[0]["argv"], seen[0]["timeout"], seen[0]["env"]) == (launcher_argv(cfg, copy, "router"), 90, None)
    assert seen[0]["argv"][-2] == str(tmp_path / "conductor" / "director")
    run(call_launcher(cfg, copy, "schema", None, 30, run=runner))
    assert (seen[1]["argv"][-1], seen[1]["stdin"]) == ("schema", None)


def test_call_launcher_in_development_reaches_the_fixture_fleet(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", "/usr/bin:/bin")
    monkeypatch.setenv("TMUX", DECOY_TMUX)
    (tmp_path / "gateway.toml").write_text(TOML)
    cfg = dataclasses.replace(load_config("dev", state_dir=tmp_path), agent_deck=str(tmp_path / "devbin/agent-deck"),
                              tmux_tmpdir=tmp_path / "tmux")
    (tmp_path / "tmux").mkdir()  # the fleet's tmux directory, which a call needs (the ruling on Task 39, in 40d)
    copy = tmp_path / "router/abc"; seen, runner = recorder()
    run(call_launcher(cfg, copy, "transcript", {}, 30, run=runner))
    assert seen[0]["env"] == {"TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": "",
                              "PATH": f"{tmp_path / 'devbin'}{os.pathsep}/usr/bin:/bin"}
    assert seen[0]["argv"][-2] == str(tmp_path / "fleet" / "director")
    run(call_launcher(dataclasses.replace(cfg, agent_deck="agent-deck"), copy, "transcript", {}, 30, run=runner))
    assert seen[1]["env"] == {"TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": "", "PATH": "/usr/bin:/bin"}


@pytest.mark.parametrize("tmux", ["a file", "absent", "a link to nothing"])
def test_call_launcher_in_development_runs_nothing_while_the_fleets_tmux_directory_is_none(tmp_path, caplog, tmux):
    # The coordinator's ruling on Task 39 (in 40d): tmux takes a TMUX_TMPDIR that resolves to no directory for none,
    # and dials /tmp's server, hera's live one; so no launcher runs, as `fleet._tmux` and `fake_cli` refuse.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    (tmp_path / "gateway.toml").write_text(TOML)
    cfg = load_config("dev", state_dir=tmp_path)
    if tmux == "a file":
        (tmp_path / "tmux").write_text("")
    elif tmux == "a link to nothing":
        (tmp_path / "tmux").symlink_to(tmp_path / "gone", target_is_directory=True)
    seen, runner = recorder()
    got = run(call_launcher(cfg, tmp_path / "router/abc", "transcript", {}, 30, run=runner))
    assert (seen, got) == ([], RunResult(None, None, 0, EMPTY_SHA256, False))  # as a program that could not start
    logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [(line["event"], line["sub"]) for line in logged] == [("launch.no_tmux_dir", "transcript")]


def test_development_env_clears_an_inherited_tmux_and_production_has_none(tmp_path, monkeypatch):
    monkeypatch.setenv("TMUX", DECOY_TMUX)
    assert development_env(prod_config(tmp_path)) is None
    (tmp_path / "gateway.toml").write_text(TOML)
    dev = dataclasses.replace(load_config("dev", state_dir=tmp_path), tmux_tmpdir=tmp_path / "tmux")
    assert development_env(dev) == {"TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": ""}
    assert development_env(dataclasses.replace(dev, tmux_tmpdir=None)) is None
    first = development_env(dev)
    first["PATH"] = "/usr/bin"  # call_launcher adds its PATH: each call is a dict of its own
    assert development_env(dev) == {"TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": ""}


def test_reads_send_the_worker_s_requests_with_a_30_s_timeout(tmp_path):
    seen, runner = recorder()
    t = Transcripts(prod_config(tmp_path), lambda: tmp_path / "router/abc", run=runner)
    # a Codex session's identity, with the runtime that the copy's identity_for gives one, sent as it is (amended for
    # the coordinator's ruling on Task 39, in 40d: an identity with none is given one)
    identity = {"session": "s", "tool": "codex", "pane": "%1:4242:$1",
                "runtime": {**NO_RUNTIME, "codex_session_id": "c"}}
    run(t.snapshot(identity, None)); run(t.snapshot(identity, None, "continuation"))
    run(t.poll(identity, None, {"cursor": 1}, "Ship it?")); run(t.poll(identity, None, {"cursor": 2}, None))
    assert [json.loads(call["stdin"]) for call in seen] == [
        {"identity": identity, "request": {"op": "snapshot", "mode": "prompt"}},
        {"identity": identity, "request": {"op": "snapshot", "mode": "continuation"}},
        {"identity": identity, "request": {"op": "poll", "state": {"cursor": 1}, "prompt": "Ship it?"}},
        {"identity": identity, "request": {"op": "poll", "state": {"cursor": 2}}}]
    assert {(code_of(call["argv"]), call["argv"][-1], call["timeout"]) for call in seen} == {
        (str(tmp_path / "router/abc/director"), "transcript", 30)}


@pytest.mark.parametrize("result", [
    RunResult(1, None, 0, EMPTY_SHA256, False),  # a traceback: the copy would not import, or raised
    RunResult(None, None, 0, EMPTY_SHA256, True),  # past its 30 s
    RunResult(None, None, 0, EMPTY_SHA256, False),  # the conductor's interpreter would not start
    RunResult(0, None, 5, "0" * 64, False),  # not JSON
    RunResult(0, ["pending"], 11, "0" * 64, False),  # JSON, but no object
    RunResult(2, {"outcome": "pending"}, 21, "0" * 64, False)])  # an object, from a launcher that failed
def test_a_failed_launcher_is_held_as_launcher_failed(tmp_path, result):
    t = Transcripts(prod_config(tmp_path), lambda: tmp_path, run=recorder(result)[1])
    got = run(t.question({"session": "s"}, "claude"))
    assert got == HELD
    got["reason"] = "changed by its caller"
    assert run(t.question({"session": "s"}, "claude")) == HELD


def test_each_read_takes_the_copy_named_when_it_is_made(tmp_path):
    copies = iter([tmp_path / "router/a", tmp_path / "router/b"]); seen, runner = recorder()
    t = Transcripts(prod_config(tmp_path), lambda: next(copies), run=runner)
    run(t.question({"session": "s"}, None)); run(t.question({"session": "s"}, None))
    assert [code_of(call["argv"]) for call in seen] == [str(tmp_path / "router/a/director"),
                                                        str(tmp_path / "router/b/director")]


# agent-deck's runtime fields of a session, as the copy's `identity_for` keeps them and its `Live.validate` compares
# them, each None for a Claude session's row, which agent-deck 1.16.38 lists with none of them.
NO_RUNTIME = {"runtime_generation": None, "codex_session_id": None, "pi_session_id": None, "pi_session_path": None}


def test_expected_identity_adds_a_tool_and_keeps_the_identity_s_own():
    # Amended for the coordinator's ruling on Task 39 (in 40d): the runtime too, which the copy's validate compares.
    router = {"session": "0a1b2c3d-1794000000", "target": "ares-pipeline", "thread": "x", "host": None,
              "remote": "local", "pane": "%1:4242:$1"}
    assert expected_identity(router, "claude") == {**router, "tool": "claude", "runtime": NO_RUNTIME}
    assert "tool" not in router and "runtime" not in router
    assert expected_identity({**router, "tool": None}, "codex")["tool"] == "codex"
    pi = {**router, "tool": "pi", "runtime": {"pi_session_id": "p"}}
    assert expected_identity(pi, "claude") == pi and expected_identity(pi, None) == pi


def test_a_claude_rows_identity_carries_the_runtime_the_copys_identity_for_would_fill():
    # The coordinator's ruling on Task 39 (in 40d): a Claude card's router identity names no tool and no runtime, and
    # the copy's validate, which compares the runtime once the identity names its tool, would raise a KeyError.
    identity = expected_identity(router_row()["identity"], "claude")
    assert (identity["tool"], identity["runtime"]) == ("claude", NO_RUNTIME)
    assert list(identity["runtime"]) == ["runtime_generation", "codex_session_id", "pi_session_id", "pi_session_path"]


def test_transcripts_through_the_real_launcher(tmp_path):
    copy = make_copy(tmp_path / "router/abc", R_STUBS)
    t = Transcripts(dataclasses.replace(prod_config(tmp_path), conductor_python=Path(sys.executable)), lambda: copy)
    got = run(t.question({"session": "s", "thread": "x"}, None))
    assert (got["outcome"], got["identity"], got["request"]) == (
        "pending", {"session": "s", "thread": "x", "tool": "claude", "runtime": NO_RUNTIME},  # 40d's ruling on Task 39
        {"op": "question"})
    assert run(t.snapshot({"session": "s"}, "claude", "continuation")) == {"outcome": "held", "reason": "é" * 299 + "x"}
    assert run(t.poll({"session": "s"}, "claude", {"cursor": 1}, "crash")) == HELD


def test_in_development_the_copy_s_tmux_and_agent_deck_are_the_fixture_fleet_s(tmp_path, monkeypatch):
    monkeypatch.setenv("TMUX", DECOY_TMUX)  # the live server's socket, as a gateway started inside tmux inherits it
    copy = make_copy(tmp_path / "router/abc", R_STUBS)
    devbin = tmp_path / "devbin"; devbin.mkdir()
    (devbin / "agent-deck").write_text("#!/bin/sh\nexit 2\n"); (devbin / "agent-deck").chmod(0o755)
    (tmp_path / "gateway.toml").write_text(TOML)
    cfg = dataclasses.replace(load_config("dev", state_dir=tmp_path), conductor_python=Path(sys.executable),
                              agent_deck=str(devbin / "agent-deck"), tmux_tmpdir=tmp_path / "tmux")
    (tmp_path / "tmux").mkdir()  # the fleet's tmux directory, which a call needs (the ruling on Task 39, in 40d)
    got = run(Transcripts(cfg, lambda: copy).question({"session": "s"}, None))
    assert (got["tmux"], got["tmux_socket"], got["agent_deck"]) == (
        str(tmp_path / "tmux"), "", str(devbin / "agent-deck"))


def test_fake_runner_keys_the_launcher_by_subcommand_and_agent_deck_by_its_longest_prefix(tmp_path):
    cfg = prod_config(tmp_path); calls = []
    fake = fake_runner({"transcript": {"outcome": "pending"}, ("session",): {"session": True},
                        ("session", "output"): {"output": True}}, calls)
    stdout = json.dumps({"outcome": "pending"}).encode()
    assert run(fake(launcher_argv(cfg, tmp_path, "transcript"), stdin="{}", timeout=30)) == RunResult(
        0, {"outcome": "pending"}, len(stdout), hashlib.sha256(stdout).hexdigest(), False)
    output = ["agent-deck", "session", "output", "--pane", "--json", "0a1b2c3d-1794000000"]
    send = ["agent-deck", "session", "send", "--json", "--", "0a1b2c3d-1794000000"]
    first = run(fake(output, timeout=15)).data
    first["output"] = False
    assert run(fake(output, timeout=15)).data == {"output": True}
    assert run(fake(send, stdin="nix-4 A", timeout=15)).data == {"session": True}
    assert calls == [(launcher_argv(cfg, tmp_path, "transcript"), "{}"), (output, None), (output, None),
                     (send, "nix-4 A")]
    with pytest.raises(KeyError):
        run(fake(["agent-deck", "list", "--json"], timeout=15))
    with pytest.raises(KeyError):
        run(fake(launcher_argv(cfg, tmp_path, "router"), stdin="{}", timeout=90))
    with pytest.raises(TypeError):
        fake(output)  # run_json takes no call without its timeout


# F1's runtime diagnostics (the residual round's ruling on the final fix wave's re-review of slice D): a copy approved
# before R2 landed has no `direct_threads.submit_main`, and `discussion-submit` ends with its own exit, COPY_LACKS_R2,
# which the discussion executor names, reading nothing of its stdin and printing nothing; one apart from a crash's 1,
# argparse's 2 and the development refusal's 3.

def test_discussion_submit_from_a_copy_without_submit_main_exits_with_its_own_code(tmp_path):
    from agent_inbox.executors.discussion import COPY_LACKS_R2
    stubs = {**R_STUBS, "direct_threads.py": R_STUBS["direct_threads.py"].replace("def submit_main():",
                                                                                  "def not_r2():")}
    code, data = code_and_data(tmp_path, stubs)
    done = launcher(code, data, "discussion-submit", {"discussion_id": "x", "body": "hi", "event_id": "e"})
    assert (done.returncode, done.stdout) == (COPY_LACKS_R2, "")
    assert "submit_main" in done.stderr and COPY_LACKS_R2 not in (0, 1, 2, 3)
    (tmp_path / "with-r2").mkdir()
    code, data = code_and_data(tmp_path / "with-r2", R_STUBS)
    assert launcher(code, data, "discussion-submit", {"n": 1}).returncode == 0  # a copy with R2 submits as before


# Task 2 of the dialog plan: the copy's markers of R1, R2, R6 and R8 (C8.9), read by `capabilities`, which reads no
# store, and J7's command_judge, its judgment log pointed into the data where the copy holds it (C8.7).

# Amended for Task 8's ruling: R8's one-time answers are marked by `discord_qna.APP_ONE_TIME is True`, apart from
# No, then chat, which `APP_OPS` holding `no-then-chat` marks as its own capability (C8.9).
F, T = False, True
@pytest.mark.parametrize("qna,threads,expected", [
    ("", "", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),
    ("def app_main(event): pass\n", "def submit_main(): pass\n",
     dict(r1=T, r2=T, r6=F, r8=F, no_then_chat=F, handover=F)),
    ("APP_OPS = ('answer', 'text', 'chat')\n", "", dict(r1=F, r2=F, r6=T, r8=F, no_then_chat=F, handover=F)),
    ("APP_OPS = ('answer', 'text', 'chat', 'no-then-chat')\n", "",
     dict(r1=F, r2=F, r6=T, r8=F, no_then_chat=T, handover=F)),
    ("APP_OPS = ('answer', 'text')\n", "", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),
    ("APP_OPS = ('answer', 'no-then-chat')\n", "", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=T, handover=F)),
    # a text is no tuple of op names, though each name is a part of it
    ("APP_OPS = 'answer text chat no-then-chat'\n", "", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),
    # the director's landing candidate: one-time answers without No, then chat
    ("APP_OPS = ('answer', 'text', 'chat')\nAPP_ONE_TIME = True\n", "",
     dict(r1=F, r2=F, r6=T, r8=T, no_then_chat=F, handover=F)),
    ("APP_ONE_TIME = True\nAPP_OPS = ('answer', 'text', 'chat', 'no-then-chat')\n", "",
     dict(r1=F, r2=F, r6=T, r8=T, no_then_chat=T, handover=F)),
    # only the value True marks them: a truthy value of another kind does not
    ("APP_ONE_TIME = 1\n", "", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),
    ("APP_ONE_TIME = 'yes'\n", "", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),
    # Task 1 of the handover plan: `direct_threads.APP_HANDOVER is True` marks the handover, read by itself (C8.9)
    ("", "APP_HANDOVER = True\n", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=T)),
    ("", "def submit_main(): pass\nAPP_HANDOVER = True\n", dict(r1=F, r2=T, r6=F, r8=F, no_then_chat=F, handover=T)),
    # only the value True
    ("", "APP_HANDOVER = 1\n", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),
    ("", "APP_HANDOVER = 'yes'\n", dict(r1=F, r2=F, r6=F, r8=F, no_then_chat=F, handover=F)),
])
def test_capabilities_reads_the_copys_markers_and_no_store(tmp_path, qna, threads, expected):
    got, code, data = launch(tmp_path, "capabilities", {}, extra={"discord_qna.py": qna, "direct_threads.py": threads})
    assert got == expected and list(data.iterdir()) == []

def test_command_judge_log_is_pointed_at_the_data_when_the_copy_holds_it(tmp_path):
    got, _, data = launch(tmp_path, "router", {}, extra={"command_judge.py": "JUDGMENT_LOG = None\n",
        "discord_qna.py": "def main():\n    import command_judge, json\n    print(json.dumps(str(command_judge.JUDGMENT_LOG)))\n"})
    assert got == str(data / "command-judgments.log")


# Task 13 of the dialog plan: the development fleet's stand-ins for the scanner and the discussion worker, `dev-scan`
# and `dev-tick` (C8.7), refused on live data as the other development subcommands are.

import time

from agent_inbox.readers.scanstate import parse_view

MENU_ID, STALL_ID, STEWARD_ID, X_ID = ("de0e0001-1794100000", "de0e0005-1794100000", "de0e0003-1794100000",
                                       "de0e0006-1794100000")


@pytest.mark.parametrize("sub", ["dev-scan", "dev-tick"])
def test_new_dev_subcommands_refuse_live_data(tmp_path, sub):
    home = tmp_path / "home"
    live = home / ".local/share/agent-deck/conductor/director"; live.mkdir(parents=True)
    code = make_copy(tmp_path / "copy", {name: "raise SystemExit('imported')\n" for name in STUBS}) / "director"
    out = subprocess.run([sys.executable, "-I", str(LAUNCHER), "--code", str(code), "--data", str(live), sub],
                         input=json.dumps({"questions": []}), capture_output=True, text=True,
                         env={**os.environ, "HOME": str(home)}, timeout=30)
    assert (out.returncode, out.stderr.strip(), out.stdout) == (3, "refused: live conductor data", "")
    assert list(live.iterdir()) == []


def test_dev_scan_writes_the_pass_as_the_reader_reads_it(tmp_path):
    payload = {"questions": [
        {"where": "local/dev-menu", "session": {"id": MENU_ID}, "text": "pane", "question": "Q?", "kind": "question"},
        {"where": "local/dev-stall", "session": {"id": STALL_ID}, "text": "", "question": "stalled", "kind": "stall"},
        {"where": "steward", "session": {"id": STEWARD_ID}, "text": "", "question": "dev-1 waits", "kind": "steward"},
        {"where": "local/x", "session": {"id": X_ID}, "text": "", "question": "boom", "kind": "error"}]}
    got, _, data = launch(tmp_path, "dev-scan", payload,
                          extra={"discord_qna.py": "def register(w, s, t, q):\n    return 'abcdef012345'\n"},
                          data_files={"state.json": json.dumps({"other": 1})})
    state = json.loads((data / "state.json").read_text())
    view = parse_view(state, 0, "America/Los_Angeles")  # readers.scanstate.parse_view(raw, mtime_ns, tz)
    assert state["other"] == 1 and got["question_ids"] == ["abcdef012345", None, None, None]
    assert [p.question_id for p in view.pass_result.pages if p.kind == "question"] == ["abcdef012345"]
    assert state["last_full_monitor_pass"]["stalled_sessions"] == [{"where": "local/dev-stall"}]
    assert state["last_full_monitor_pass"]["steward_alerts"] == [
        {"where": "steward", "kind": "steward", "detail": "dev-1 waits"}]
    assert state["last_full_monitor_pass"]["errors"] == [{"where": "local/x", "error": "boom"}]
    assert state["last_full_monitor_pass"]["session_ids"]["local/dev-menu"] == MENU_ID
    # beyond the brief's: the question's page as the scanner writes it, the times, and the file written whole
    passed = state["last_full_monitor_pass"]
    assert passed["questions"] == [{"where": "local/dev-menu", "question": "Q?", "question_id": "abcdef012345"}]
    assert passed["session_ids"] == {"local/dev-menu": MENU_ID, "local/dev-stall": STALL_ID, "steward": STEWARD_ID,
                                     "local/x": X_ID}
    assert got["at"] == passed["completed_at"] and view.pass_result.started_at <= view.pass_result.completed_at
    assert [path.name for path in data.iterdir()] == ["state.json"]  # no temporary file left beside it
    assert (data / "state.json").stat().st_mode & 0o777 == 0o600


def test_dev_scan_pages_a_question_the_copy_did_not_register_by_itself_and_makes_a_state_file(tmp_path):
    payload = {"questions": [{"where": "local/dev-prose", "session": {"id": X_ID}, "text": "pane",
                              "question": "Why?", "kind": "question"}]}
    got, _, data = launch(tmp_path, "dev-scan", payload,
                          extra={"discord_qna.py": "def register(w, s, t, q):\n    return None\n"})
    passed = json.loads((data / "state.json").read_text())["last_full_monitor_pass"]
    assert got["question_ids"] == [None] and passed["questions"] == [{"where": "local/dev-prose", "question": "Why?"}]


def test_dev_scan_names_every_monitored_session_asking_or_not_as_the_scanner_s_pass_does(tmp_path):
    # `sessions`: each session the pass monitors, by its where, with its agent-deck id. The gateway reads the map for
    # the hosts a pass listed (C10.1's `hosts_ok`) and for the locations it read cleanly with no question there.
    sessions = {"local/dev-menu": MENU_ID, "local/conductor-dev-steward": STEWARD_ID, "local/dev-idle": X_ID}
    asks = {"where": "local/dev-menu", "session": {"id": MENU_ID}, "text": "pane", "question": "Q?", "kind": "question"}
    got, _, data = launch(tmp_path / "asking", "dev-scan", {"questions": [asks], "sessions": sessions},
                          extra={"discord_qna.py": "def register(w, s, t, q):\n    return None\n"})
    passed = json.loads((data / "state.json").read_text())["last_full_monitor_pass"]
    assert passed["session_ids"] == sessions and got["question_ids"] == [None]
    view = parse_view({"last_full_monitor_pass": passed}, 0, "America/Los_Angeles")
    assert view.pass_result.session_ids == sessions and view.pass_result.question_locations == {"local/dev-menu"}
    # a pass in which nothing asks names them all still, and a question's own session where `sessions` lacks it
    got, _, data = launch(tmp_path / "quiet", "dev-scan", {"questions": [], "sessions": sessions})
    passed = json.loads((data / "state.json").read_text())["last_full_monitor_pass"]
    assert (got["question_ids"], passed["session_ids"], passed["questions"]) == ([], sessions, [])
    got, _, data = launch(tmp_path / "beside", "dev-scan", {"questions": [asks], "sessions": {"local/dev-idle": X_ID}},
                          extra={"discord_qna.py": "def register(w, s, t, q):\n    return None\n"})
    assert json.loads((data / "state.json").read_text())["last_full_monitor_pass"]["session_ids"] == {
        "local/dev-idle": X_ID, "local/dev-menu": MENU_ID}


@pytest.mark.parametrize("sessions", [["local/dev-menu"], {"local/dev-menu": {"id": MENU_ID}}, "local/dev-menu"])
def test_dev_scan_given_sessions_that_are_no_map_of_ids_registers_and_writes_nothing(tmp_path, sessions):
    calls = tmp_path / "registered"
    payload = {"questions": [{"where": "local/a", "session": {"id": X_ID}, "text": "", "question": "Q?",
                              "kind": "question"}], "sessions": sessions}
    code, data = code_and_data(tmp_path, {**STUBS, "discord_qna.py": STUBS["discord_qna.py"] + (
        f"def register(w, s, t, q):\n    open({str(calls)!r}, 'a').write(w + '\\n')\n    return 'abcdef012345'\n")})
    out = launcher(code, data, "dev-scan", payload)
    assert (out.returncode, out.stdout) == (1, "") and "sessions maps each where" in out.stderr
    assert not calls.exists() and list(data.iterdir()) == []


def test_dev_scan_completes_its_pass_in_a_later_second_than_the_registration_of_a_question(tmp_path):
    # The gateway holds a permission dialog's card until a pass has completed after its row was made (design 4.3 rows
    # 6 to 8), and a pass's times are whole seconds: the scanner's pass runs on for seconds after it registers, and
    # its stand-in waits out the second, so that the pass that registers a dialog is also the one that releases it.
    stamp = tmp_path / "registered_at"
    register = ("def register(w, s, t, q):\n    import time\n"
                f"    open({str(stamp)!r}, 'w').write(repr(time.time()))\n    return 'abcdef012345'\n")
    payload = {"questions": [{"where": "local/dev-permission", "session": {"id": X_ID}, "text": "pane",
                              "question": "Do you want to proceed?", "kind": "question"}]}
    for n in range(3):  # whatever part of a second each begins in
        began = time.time()
        got, _, data = launch(tmp_path / str(n), "dev-scan", payload, extra={"discord_qna.py": register})
        took = time.time() - began
        view = parse_view(json.loads((data / "state.json").read_text()), 0, "America/Los_Angeles")
        registered_at = float(stamp.read_text())
        assert view.pass_result.completed_at > registered_at  # a row made at `registered_at` is no longer held
        assert view.pass_result.started_at <= registered_at
        # the wait is the rest of one second, not a poll for anything: bounded by the whole run alone, since the
        # launcher takes its own stamp after this one, and a loaded host may stall between any two of them
        assert took < 30


@pytest.mark.parametrize("state", [None, "not json", "[]"])
def test_dev_scan_of_an_unknown_kind_or_an_unreadable_state_writes_nothing(tmp_path, state):
    calls = tmp_path / "registered"
    payload = {"questions": [{"where": "local/a", "session": {"id": X_ID}, "text": "", "question": "Q?",
                              "kind": "question"},
                             {"where": "local/b", "session": {"id": X_ID}, "text": "", "question": "?",
                              "kind": "question" if state else "notice"}]}
    code, data = code_and_data(tmp_path, {**STUBS, "discord_qna.py": STUBS["discord_qna.py"] + (
        f"def register(w, s, t, q):\n    open({str(calls)!r}, 'a').write(w + '\\n')\n    return 'abcdef012345'\n")})
    if state is not None:
        (data / "state.json").write_text(state)
    out = launcher(code, data, "dev-scan", payload)
    assert out.returncode == 1 and out.stdout == ""
    assert sorted(path.name for path in data.iterdir()) == ([] if state is None else ["state.json"])
    if state is None:  # the kind is refused before any question is registered
        assert not calls.exists()
    else:
        assert (data / "state.json").read_text() == state


def test_dev_tick_runs_the_copy_s_tick_once_and_prints_an_empty_object(tmp_path):
    ticks = tmp_path / "ticks"
    got, _, _ = launch(tmp_path, "dev-tick", None, extra={
        "direct_threads.py": f"def tick():\n    open({str(ticks)!r}, 'a').write('tick\\n')\n"})
    assert got == {} and ticks.read_text() == "tick\n"


# Phase 2D, Task 1: `dev-scan`'s page kind `held` (C8.7, C8.10), the scanner's withheld key as its pass carries it.

from agent_inbox.readers.scanstate import parse_pass

MONITORED = {"local/dev-limited": X_ID}
HELD_ENTRY = {"where": "local/dev-limited", "session": {"id": X_ID}, "text": "", "question": "a draft", "kind": "held"}

def test_dev_scan_writes_a_hold_as_the_scanner_does_and_keeps_its_since(tmp_path):
    code, data = code_and_data(tmp_path, STUBS)             # a `held` entry registers nothing with the copy

    def scan(questions):
        out = launcher(code, data, "dev-scan", {"questions": questions, "sessions": MONITORED})
        assert out.returncode == 0, out.stderr
        return json.loads((data / "state.json").read_text())["last_full_monitor_pass"]

    first, again, last = scan([HELD_ENTRY]), scan([HELD_ENTRY]), scan([])
    assert first["held_keys"] == [{"where": "local/dev-limited", "key": "Continue",
                                   "detail": "a draft; answer or recover it in the session.", "since": first["timestamp"]}]
    assert first["recovery_holds"] == {"local/dev-limited|Continue": {"reason": "a draft", "since": first["timestamp"]}}
    assert again["held_keys"][0]["since"] == first["timestamp"] == again["recovery_holds"]["local/dev-limited|Continue"]["since"]
    assert last["held_keys"] == [] and last["recovery_holds"] == {}
    assert [page.kind for page in parse_pass(first, "America/Los_Angeles").pages] == ["held"]      # as readers.scanstate reads it


def test_dev_scan_starts_a_hold_anew_when_its_reason_changes_or_the_pass_before_cannot_say(tmp_path):
    # C8.7: the `since` is the one the pass before holds for that slot with that reason, else this pass's `timestamp`.
    code, data = code_and_data(tmp_path, STUBS)
    slot = "local/dev-limited|Continue"

    def scan(reason, before):
        """One pass that holds for `reason`, over a state whose pass before carries `before` as its `recovery_holds`."""
        (data / "state.json").write_text(json.dumps({"last_full_monitor_pass": {"recovery_holds": before}, "other": 1}))
        out = launcher(code, data, "dev-scan", {"questions": [{**HELD_ENTRY, "question": reason}], "sessions": MONITORED})
        assert out.returncode == 0, out.stderr
        state = json.loads((data / "state.json").read_text())
        assert state["other"] == 1
        return state["last_full_monitor_pass"]

    kept = scan("a draft", {slot: {"reason": "a draft", "since": "2026-11-07T14:10:00"}})
    assert kept["recovery_holds"][slot]["since"] == kept["held_keys"][0]["since"] == "2026-11-07T14:10:00"
    for before in ({slot: {"reason": "a menu is open", "since": "2026-11-07T14:10:00"}},    # another reason
                   {"local/other|Continue": {"reason": "a draft", "since": "2026-11-07T14:10:00"}},  # another slot
                   {slot: {"reason": "a draft", "since": 5}}, {slot: "x"}, [], None):       # nothing it can read
        anew = scan("a draft", before)
        assert anew["recovery_holds"] == {slot: {"reason": "a draft", "since": anew["timestamp"]}}, before
        assert anew["held_keys"][0]["since"] == anew["timestamp"], before
