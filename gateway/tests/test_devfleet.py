# gateway/tests/test_devfleet.py
import json, os, shutil, subprocess
from pathlib import Path
import pytest
from agent_inbox.config import load_config
from agent_inbox.devfleet import fleet, fake_cli
from tests.helpers import approved_copy, dev_config
from tests.test_launcher import STUBS

def dev(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    return load_config("dev", state_dir=tmp_path)

def test_dev_configuration_points_at_the_fixtures(tmp_path):
    cfg = dev(tmp_path)
    assert cfg.agent_deck.endswith("gateway/devbin/agent-deck") and cfg.tmux_tmpdir == tmp_path / "tmux" and cfg.port == 7444

def test_fake_cli_lists_the_fixture_sessions(tmp_path, capsys, monkeypatch):
    cfg = dev(tmp_path)
    fleet.write_fleet(cfg)                      # fleet.json and the steward files, no tmux
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    assert fake_cli.main(["list", "--json"]) == 0
    titles = sorted(row["title"] for row in json.loads(capsys.readouterr().out))
    assert titles == ["conductor-dev-steward", "dev-menu", "dev-prose"]
    assert fake_cli.main(["remote", "list", "--json"]) == 0 and json.loads(capsys.readouterr().out) == []

@pytest.mark.parametrize("sub", ["init-stores", "dev-register", "dev-bind"])
def test_launcher_refuses_dev_commands_on_live_data(tmp_path, sub):
    home = tmp_path / "home"
    live = home / ".local/share/agent-deck/conductor/director"; live.mkdir(parents=True)
    code = tmp_path / "copy" / "director"; code.mkdir(parents=True)
    for name, text in STUBS.items():
        (code / name).write_text(text)
    out = subprocess.run(["python3", "-I", str(Path(__file__).parents[1] / "launcher.py"), "--code", str(code),
                          "--data", str(live), sub], input="{}", capture_output=True, text=True,
                         env={**os.environ, "HOME": str(home)})
    assert (out.returncode, out.stderr.strip()) == (3, "refused: live conductor data")

@pytest.mark.hera
def test_fleet_comes_up_on_its_own_socket(tmp_path):
    if not shutil.which("tmux"):
        pytest.skip("tmux absent")
    cfg = dev_config(tmp_path)
    try:
        status = fleet.up(cfg)
        assert status["sessions"] == 3 and (tmp_path / "tmux").exists()
        assert "Enter to select" in fleet.capture(cfg, "dev-menu")
    finally:
        fleet.down(cfg)


# Everything below goes beyond the tests above: what the brief states for the development configuration, the
# launcher's four subcommands, the stand-in for agent-deck, its wrapper, the fleet and the dev-fleet commands, and does
# not test there. Those that need tmux run a stub copy on a server of their own; the one that needs hera runs the
# conductor's own.
import dataclasses, hashlib, sqlite3, stat, sys, textwrap, time
from contextlib import closing
from agent_inbox.cli import main
from agent_inbox.clock import ts
from agent_inbox.config import DEV_AGENT_DECK
from agent_inbox.devfleet import panes
from agent_inbox.executors.conductor import send_argv
from agent_inbox.gitrepo import head
from agent_inbox.launch import data_dir, development_env
from agent_inbox.readers.catalog import is_positron, parse_session
from agent_inbox.readers.discussions import read_discussions
from agent_inbox.readers.routerstore import read_row
from agent_inbox.readers.scanstate import parse_view
from agent_inbox.readers.stewards import StewardReader, parse_q_line, ready
from agent_inbox.routercopy import COPY_FILES, COPY_KEY, current
from agent_inbox.sanitize import strip_ansi
from agent_inbox.server import build_context, startup
from agent_inbox.shape.steward import steward_detail
from agent_inbox.sources import stewards_dir
from agent_inbox.store import meta_set, open_ro, open_store, txn
from tests.helpers import MENU, open_ids, router_row, run, short_tmux_dir
from tests.test_launcher import DECOY_TMUX, LAUNCHER, code_and_data, launcher, make_copy

CONDUCTOR = Path.home() / ".local/share/agent-deck/conductor"
STUB_COMMIT = "0123456789abcdef0123456789abcdef01234567"
ROUTER_ID, DISCUSSION_ID = "0123456789ab", "9a8b7c6d5e4f3a2b1c0d9e8f"
MENU_ID, PROSE_ID, STEWARD_ID = (fixture.id for fixture in fleet.FLEET)
needs_tmux = pytest.mark.skipif(shutil.which("tmux") is None, reason="tmux absent")

# A copy whose modules do what the launcher's four subcommands call, each noting what it was given beside its
# director/, and whose monitor_sessions lists sessions through `agent-deck`, by name, as the copy's own does.
DEV_STUBS = {
    "monitor_sessions.py": textwrap.dedent("""\
        import json, subprocess
        from pathlib import Path
        CWD = Path(__file__).resolve().parent
        STATE = CWD / "state.json"
        LOG = CWD / "task-log.md"
        def load_json_cmd(args):
            return json.loads(subprocess.run(args, capture_output=True, text=True, check=True, timeout=30).stdout)
        def listify(rows):
            return rows
        def id_of(row):
            return row["id"]
        """),
    "discord_qna.py": textwrap.dedent("""\
        import json, sqlite3
        from contextlib import closing
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "q.sqlite3"
        def connect(path=None):
            db = sqlite3.connect(path or DB)
            db.execute("CREATE TABLE IF NOT EXISTS questions (id TEXT PRIMARY KEY, location TEXT)")
            return db
        def register(where, session, text, question, db=None, notes=None):
            (ROOT.parent / "registered.json").write_text(json.dumps([where, session, text, question]))
            if text == "no menu":
                return None
            with closing(connect()) as db, db:
                db.execute("INSERT INTO questions VALUES ('0123456789ab', ?)", (where,))
            return "0123456789ab"
        """),
    "direct_threads.py": textwrap.dedent("""\
        import json, sqlite3
        from contextlib import closing
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "d.sqlite3"
        def connect():
            db = sqlite3.connect(DB)
            db.executescript("CREATE TABLE IF NOT EXISTS discussions (id TEXT PRIMARY KEY, location TEXT, state TEXT);"
                             "CREATE TABLE IF NOT EXISTS request_owners (discussion TEXT PRIMARY KEY, request TEXT);")
            return db
        def save(where, identity, body, source_key, *, request_key=None):
            (ROOT.parent / "saved.json").write_text(json.dumps([where, identity, body, source_key, request_key]))
            with closing(connect()) as db, db:
                db.execute("INSERT INTO discussions VALUES ('9a8b7c6d5e4f3a2b1c0d9e8f', ?, 'new')", (where,))
                db.execute("INSERT INTO request_owners VALUES ('9a8b7c6d5e4f3a2b1c0d9e8f', ?)", (request_key,))
            return "9a8b7c6d5e4f3a2b1c0d9e8f"
        def identity_for(where, session):
            return {"session": session["id"], "target": session["tmux_session"], "remote": where.split("/")[0]}
        """),
}


@pytest.fixture(autouse=True)
def decoy_tmux(tmp_path_factory, monkeypatch):
    """Each test with a decoy TMUX, as a gateway started inside tmux inherits the live server's, and a TMUX_TMPDIR of
    its own: a tmux call that did not take the fleet's environment would fail on the decoy, or start a server in that
    directory, and never reach the live server."""
    monkeypatch.setenv("TMUX", DECOY_TMUX)
    monkeypatch.setenv("TMUX_TMPDIR", str(tmp_path_factory.mktemp("decoy-tmux")))


def listed(tmp_path, title):
    """The fixture's row as fleet.json, which the stand-in answers from, lists it."""
    rows = json.loads((tmp_path / "fleet/fleet.json").read_text())["sessions"]
    return next(row for row in rows if row["title"] == title)


def approve_stub_copy(cfg, stubs):
    """`stubs` as the development store's approved copy, laid out and recorded as `routercopy.approve` leaves one, so
    that `routercopy.verify` holds, and the configuration with this interpreter as the conductor's, which runs it."""
    director = cfg.router_copy_dir / STUB_COMMIT / "director"
    director.mkdir(parents=True)
    hashes = {}
    for name in COPY_FILES:
        data = stubs.get(name, "").encode()
        (director / name).write_bytes(data)
        (director / name).chmod(0o600)
        hashes[name] = hashlib.sha256(data).hexdigest()
    record = {"commit": STUB_COMMIT, "sha256": hashes, "approved_at": ts(time.time()), "approved_by": "terminal",
              "audit_seq": 0}
    with closing(open_store(cfg.store_path)) as db, txn(db):
        meta_set(db, COPY_KEY, json.dumps(record))
    return dataclasses.replace(cfg, conductor_python=Path(sys.executable))


from tests.helpers import until_sync  # the whole-branch review's M64


# The configuration.

def test_production_keeps_gateway_toml_s_agent_deck_and_development_its_stand_in_whatever_the_file_says(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\nagent_deck = "/opt/bin/agent-deck"\n')
    prod, dev_cfg = load_config("prod", state_dir=tmp_path), load_config("dev", state_dir=tmp_path)
    assert (prod.agent_deck, prod.tmux_tmpdir) == ("/opt/bin/agent-deck", None)
    assert (dev_cfg.agent_deck, dev_cfg.tmux_tmpdir) == (str(Path(__file__).resolve().parents[1] / "devbin/agent-deck"),
                                                         tmp_path / "tmux")
    # amended for the coordinator's ruling on Task 39 (in 40d): its executable bits, whatever a checkout's umask gave
    assert stat.S_IMODE(DEV_AGENT_DECK.stat().st_mode) & 0o111 == 0o111


# The launcher's four subcommands.

def test_init_stores_makes_both_stores_empty_with_the_copy_s_own_connect(tmp_path):
    code, data = code_and_data(tmp_path, DEV_STUBS)
    out = launcher(code, data, "init-stores")
    assert out.returncode == 0 and json.loads(out.stdout) == {"router_db": str(data / "discord-qna.sqlite3"),
                                                              "discussion_db": str(data / "direct-threads.sqlite3")}
    for name, table in (("discord-qna.sqlite3", "questions"), ("direct-threads.sqlite3", "discussions")):
        with closing(sqlite3.connect(data / name)) as db:
            assert db.execute(f"SELECT COUNT(*) FROM {table}").fetchone() == (0,)
    assert sorted(path.name for path in code.iterdir()) == sorted(DEV_STUBS)  # no bytecode in the copy


@pytest.mark.parametrize("text,question_id", [("MENU", ROUTER_ID), ("no menu", None)])
def test_dev_register_calls_the_copy_s_register_as_the_scanner_does(tmp_path, text, question_id):
    code, data = code_and_data(tmp_path, DEV_STUBS)
    session = {"id": MENU_ID, "title": "dev-menu", "tool": "claude"}
    out = launcher(code, data, "dev-register", {"where": "local/dev-menu", "session": session, "text": text,
                                                "question": panes.MENU_QUESTION})
    assert out.returncode == 0 and json.loads(out.stdout) == {"question_id": question_id}
    assert json.loads((tmp_path / "copy/registered.json").read_text()) == [
        "local/dev-menu", session, text, panes.MENU_QUESTION]
    if question_id is not None:  # the copy's own store, under --data
        with closing(sqlite3.connect(data / "discord-qna.sqlite3")) as db:
            assert db.execute("SELECT * FROM questions").fetchall() == [(ROUTER_ID, "local/dev-menu")]


def test_dev_bind_saves_through_the_copy_and_leaves_the_discussion_active(tmp_path):
    code, data = code_and_data(tmp_path, DEV_STUBS)
    identity = {"session": PROSE_ID, "tool": "claude", "runtime": {}}
    out = launcher(code, data, "dev-bind", {"where": "local/dev-prose", "identity": identity, "context": panes.PROSE,
                                            "request": "t:r"})
    assert out.returncode == 0 and json.loads(out.stdout) == {"discussion_id": DISCUSSION_ID}
    assert json.loads((tmp_path / "copy/saved.json").read_text()) == [
        "local/dev-prose", identity, panes.PROSE, None, "t:r"]
    with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db:
        assert db.execute("SELECT * FROM discussions").fetchall() == [(DISCUSSION_ID, "local/dev-prose", "active")]
        assert db.execute("SELECT * FROM request_owners").fetchall() == [(DISCUSSION_ID, "t:r")]


def test_dev_bind_that_finds_no_discussion_to_mark_active_exits_1_and_names_none(tmp_path):
    # The coordinator's ruling on Task 39 (in 40d): its UPDATE's row count is checked, as a save that made no row
    # would otherwise print a discussion that is not there.
    saves_nothing = DEV_STUBS["direct_threads.py"].replace(
        "        db.execute(\"INSERT INTO discussions VALUES ('9a8b7c6d5e4f3a2b1c0d9e8f', ?, 'new')\", (where,))\n", "")
    assert saves_nothing != DEV_STUBS["direct_threads.py"]
    code, data = code_and_data(tmp_path, {**DEV_STUBS, "direct_threads.py": saves_nothing})
    out = launcher(code, data, "dev-bind", {"where": "local/dev-prose", "identity": {"session": PROSE_ID},
                                            "context": panes.PROSE, "request": "t:r"})
    assert (out.returncode, out.stdout) == (1, "") and "no discussion" in out.stderr
    with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db:
        assert db.execute("SELECT * FROM discussions").fetchall() == []


def test_probe_names_the_repointed_paths_and_the_question_ids_in_rowid_order(tmp_path):
    code, data = code_and_data(tmp_path, DEV_STUBS)
    with closing(sqlite3.connect(data / "discord-qna.sqlite3")) as db, db:
        db.execute("CREATE TABLE questions (id TEXT PRIMARY KEY, location TEXT)")
        db.executemany("INSERT INTO questions VALUES (?, 'local/x')", [("bbbbbbbbbbbb",), ("aaaaaaaaaaaa",)])
    out = launcher(code, data, "probe")
    assert out.returncode == 0 and json.loads(out.stdout) == {
        "router_db": str(data / "discord-qna.sqlite3"), "task_log": str(data / "task-log.md"),
        "discussion_db": str(data / "direct-threads.sqlite3"), "state": str(data / "state.json"),
        "log": str(data / "task-log.md"), "question_ids": ["bbbbbbbbbbbb", "aaaaaaaaaaaa"]}  # rowid's, not the ids'


def test_probe_runs_on_live_data_and_makes_no_store_that_is_not_there(tmp_path):
    home = tmp_path / "home"
    live = home / ".local/share/agent-deck/conductor/director"; live.mkdir(parents=True)
    code = make_copy(tmp_path / "copy", DEV_STUBS) / "director"
    out = subprocess.run([sys.executable, "-I", str(LAUNCHER), "--code", str(code), "--data", str(live), "probe"],
                         input="", capture_output=True, text=True, env={**os.environ, "HOME": str(home)}, timeout=30)
    assert out.returncode == 0 and json.loads(out.stdout)["question_ids"] == [] and list(live.iterdir()) == []


def dev_runs(tmp_path, home, data):
    """Each development subcommand run on `data` under `home`, from a copy whose every module ends the launcher on its
    import, as (exit, stderr stripped, stdout)."""
    code = make_copy(tmp_path / "copy", {name: "raise SystemExit('imported')\n" for name in DEV_STUBS}) / "director"
    runs = [subprocess.run([sys.executable, "-I", str(LAUNCHER), "--code", str(code), "--data", str(data), sub],
                           input="{}", capture_output=True, text=True, env={**os.environ, "HOME": str(home)},
                           timeout=30) for sub in ("init-stores", "dev-register", "dev-bind")]
    return [(out.returncode, out.stderr.strip(), out.stdout) for out in runs]


def assert_refused_before_the_copy_is_imported(tmp_path, home, data):
    assert dev_runs(tmp_path, home, data) == [(3, "refused: live conductor data", "")] * 3


@pytest.mark.parametrize("via", ["the conductor itself", "a link", "a dotted path", "another case",
                                 "another case, not made yet", "a firmlink"])
def test_live_data_is_refused_however_it_is_named_and_before_the_copy_is_imported(tmp_path, via):
    home = tmp_path / "home"
    conductor = home / ".local/share/agent-deck/conductor"; (conductor / "director").mkdir(parents=True)
    # Hera's volume folds case, and its firmlinks give each directory under their roots a second name (/Users among
    # them; a directory outside them, as /System/Volumes/Data/MobileSoftwareUpdate, has its one): names of the
    # conductor that resolve to themselves, and that no comparison of strings takes for its own.
    other_case = home / ".local/share/agent-deck/Conductor"
    firmlinked = Path("/System/Volumes/Data", *conductor.resolve().parts[1:])
    data = {"the conductor itself": conductor, "a link": tmp_path / "link",
            "a dotted path": tmp_path / "elsewhere/../home/.local/share/agent-deck/conductor/director",
            "another case": other_case / "director", "another case, not made yet": other_case / "new/director",
            "a firmlink": firmlinked / "director"}[via]
    second_name = {"another case": other_case, "another case, not made yet": other_case, "a firmlink": firmlinked}
    if via in second_name and not (second_name[via].exists() and second_name[via].samefile(conductor)):
        pytest.skip(f"{via}: this volume gives the conductor no second name")  # a case-sensitive volume, or no macOS
    if via == "a link":
        data.symlink_to(conductor / "director", target_is_directory=True)
    (tmp_path / "elsewhere").mkdir()
    assert_refused_before_the_copy_is_imported(tmp_path, home, data)
    assert [path.name for path in conductor.iterdir()] == ["director"]
    assert list((conductor / "director").iterdir()) == []


def test_live_data_is_refused_by_its_name_alone_while_the_live_conductor_is_not_there(tmp_path):
    home = tmp_path / "home"; home.mkdir()
    assert_refused_before_the_copy_is_imported(tmp_path, home, home / ".local/share/agent-deck/conductor/director")
    assert list(home.iterdir()) == []


def test_a_name_that_cannot_be_read_ends_the_launcher_before_the_copy_is_imported(tmp_path):
    home = tmp_path / "home"; (home / ".local/share/agent-deck/conductor/director").mkdir(parents=True)
    (tmp_path / "loop1").symlink_to("loop2"); (tmp_path / "loop2").symlink_to("loop1")
    # the launcher's own error, where an import would have left the copy's 'imported'; its colours stripped, which
    # Python 3.14 gives a traceback under FORCE_COLOR even into a pipe (amended for the ruling on Task 39, in 40d)
    assert [(code, strip_ansi(err).splitlines()[-1].split(":")[0], out) for code, err, out in
            dev_runs(tmp_path, home, tmp_path / "loop1/director")] == [(1, "OSError", "")] * 3


def test_data_outside_a_live_conductor_that_is_there_passes_to_the_copy(tmp_path):
    # The coordinator's ruling on Task 39 (in 40d): with a conductor at the scratch HOME, the walk that compares
    # `--data` and each directory above it with the conductor lets data elsewhere through to the copy's import.
    home = tmp_path / "home"; (home / ".local/share/agent-deck/conductor/director").mkdir(parents=True)
    elsewhere = tmp_path / "elsewhere/director"; elsewhere.mkdir(parents=True)
    beside = home / ".local/share/agent-deck/conductor-dev/director"; beside.mkdir(parents=True)  # a sibling name
    for data in (elsewhere, beside):
        assert dev_runs(tmp_path / data.parent.name, home, data) == [(1, "imported", "")] * 3


# The stand-in for agent-deck.

def answered(capsys, *argv):
    code = fake_cli.main(list(argv))
    out = capsys.readouterr().out
    return code, json.loads(out) if code == 0 else out


def test_fake_cli_shows_a_session_and_its_last_response_as_agent_deck_takes_the_calls(tmp_path, capsys, monkeypatch):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    code, row = answered(capsys, "-p", "default", "session", "show", "--json", STEWARD_ID)  # the transcript reader's
    assert code == 0 and row == listed(tmp_path, "conductor-dev-steward") and row["conductor_name"] == "dev-steward"
    code, output = answered(capsys, "session", "output", "--json", STEWARD_ID)
    assert code == 0 and (output["session_id"], output["role"], output["content"]) == (
        STEWARD_ID, "assistant", panes.STEWARD)
    version = output["content_version"]
    assert answered(capsys, "session", "output", "--json", "--if-version", version, STEWARD_ID) == (
        0, {"success": True, "unchanged": True, "content_version": version})
    assert answered(capsys, "session", "output", "--json", "--if-version", "0" * 16, STEWARD_ID)[1] == output
    code, status = answered(capsys, "conductor", "status", "--json")
    assert [(c["name"], c["session_id"], c["running"]) for c in status["conductors"]] == [
        ("dev-steward", STEWARD_ID, True)]


@pytest.mark.parametrize("argv", [
    ["session", "output", "--pane", "--json", "--if-version", "v", STEWARD_ID],  # never with --pane
    ["session", "send", "--json", "--no-tag", "--wait", "--message-file", "-", "--", STEWARD_ID],  # never --wait
    ["session", "send", "--json", "--message-file", "-", "--", STEWARD_ID],  # a send agent-deck would tag
    ["session", "show", "--json", "ffffffff-1794100000"],  # a session the fleet lacks
    ["session", "output", "--json"], ["-p", "work", "list", "--json"], ["list"],
    ["remote", "sessions", "andoria-08", "--json", "--with-errors"]])
def test_fake_cli_refuses_what_agent_deck_would_before_anything_is_typed(tmp_path, capsys, monkeypatch, argv):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    assert fake_cli.main(argv) == 2 and capsys.readouterr().out == ""


def test_fake_cli_answers_nothing_without_its_state_or_while_its_tmux_directory_is_missing(tmp_path, capsys,
                                                                                         monkeypatch):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    monkeypatch.delenv("AGENT_INBOX_STATE", raising=False)
    assert fake_cli.main(["list", "--json"]) == 2
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    (tmp_path / "tmux").rmdir()  # tmux would take /tmp's server for one that resolves to nothing: hera's live one
    assert fake_cli.main(["list", "--json"]) == 2 and capsys.readouterr().out == ""


def test_the_stand_in_s_tmux_takes_development_s_environment(tmp_path):
    env = fake_cli.tmux_env(tmp_path)  # the decoy TMUX emptied
    assert {name: env[name] for name in ("TMUX_TMPDIR", "TMUX")} == development_env(dev(tmp_path)) == {
        "TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": ""}


def test_the_wrapper_finds_the_state_from_tmux_tmpdir_and_types_on_the_fleet_s_socket_alone(tmp_path):
    # A tmux of the test's own first on PATH records each call with the TMUX and TMUX_TMPDIR it was given, and types
    # nothing; TMUX is a decoy, as a gateway started inside tmux inherits one, and AGENT_INBOX_STATE is unset.
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    bin_dir, log = tmp_path / "bin", tmp_path / "tmux.log"
    bin_dir.mkdir()
    (bin_dir / "tmux").write_text(f'#!/bin/sh\nprintf "%s|%s|%s\\n" "$TMUX" "$TMUX_TMPDIR" "$*" >> "{log}"\n')
    (bin_dir / "tmux").chmod(0o755)
    env = {**{k: v for k, v in os.environ.items() if k != "AGENT_INBOX_STATE"}, "TMUX": DECOY_TMUX,
           "TMUX_TMPDIR": str(tmp_path / "tmux"), "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}
    # amended for the coordinator's ruling on Task 40 (in 40d): the gateway's send as `send_argv` makes it, answered as
    # agent-deck 1.16.38 answers a submitted send
    argv = send_argv(cfg, parse_session(listed(tmp_path, "conductor-dev-steward"), "hera", None))
    assert argv[1:-1] == ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait",
                          "--require-input-prompt", "--"]
    out = subprocess.run(argv, input="dev-1 A", capture_output=True, text=True, env=env, timeout=30)
    assert out.returncode == 0 and json.loads(out.stdout) == {
        "success": True, "session_id": STEWARD_ID, "session_title": "conductor-dev-steward", "message": "dev-1 A",
        "tagged": False, "delivery": "submitted", "submitted": True, "confirmation": "confirmed"}
    target = listed(tmp_path, "conductor-dev-steward")["tmux_session"]
    assert log.read_text().splitlines() == [f"|{tmp_path / 'tmux'}|{call}" for call in (
        f"has-session -t {target}", f"send-keys -t {target} -l -- dev-1 A", f"send-keys -t {target} Enter")]


def test_the_wrapper_imports_nothing_from_its_callers_working_directory(tmp_path):
    # The coordinator's ruling on Task 39 (in 40d): `python -P`, so that a json.py where it is called from is not the
    # stand-in's json.
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    caller = tmp_path / "caller"; caller.mkdir()
    (caller / "json.py").write_text("raise SystemExit('the caller\\'s json.py was imported')\n")
    env = {**os.environ, "AGENT_INBOX_STATE": str(tmp_path), "TMUX_TMPDIR": str(tmp_path / "tmux")}
    out = subprocess.run([cfg.agent_deck, "list", "--json"], cwd=caller, capture_output=True, text=True, env=env,
                         timeout=30)
    assert out.returncode == 0 and [row["title"] for row in json.loads(out.stdout)] == [
        "dev-menu", "dev-prose", "conductor-dev-steward"]


def test_the_wrapper_runs_nothing_without_tmux_tmpdir(tmp_path):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    env = {**{k: v for k, v in os.environ.items() if k != "TMUX_TMPDIR"}, "AGENT_INBOX_STATE": str(tmp_path)}
    out = subprocess.run([cfg.agent_deck, "list", "--json"], capture_output=True, text=True, env=env, timeout=30)
    assert (out.returncode, out.stdout) == (2, "") and "TMUX_TMPDIR is unset" in out.stderr


# The fleet's files, read by the gateway's own readers.

def test_the_steward_s_files_are_read_by_the_gateway_s_readers_and_its_last_response_ends_with_its_question(tmp_path):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    steward = StewardReader(stewards_dir(cfg)).scan()["dev-steward"]
    assert steward.dir == tmp_path / "fleet/conductor/dev-steward"
    assert ready(steward.state) and steward.state.text_version == 1 and steward.channel == "dev-fleet"
    assert steward.status is not None and steward.decisions == ()
    (row,) = steward.ledger.questions
    assert (row.q, row.rung, row.default_by, row.protected) == ("dev-1", "john", "-", "no")
    response = json.loads((tmp_path / "fleet/fleet.json").read_text())["outputs"][STEWARD_ID]
    line = parse_q_line(response.split("\n")[-1])
    assert (line.q_id, line.options) == ("dev-1", (("A", "pin 24.11"), ("B", "follow unstable")))
    assert steward_detail(response, "dev-1") == panes.STEWARD.split("\n")[0]  # what stands above the line


def test_the_fleet_s_rows_are_hera_s_sessions_to_the_catalog_and_none_is_positron_s(tmp_path):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    rows = json.loads((tmp_path / "fleet/fleet.json").read_text())["sessions"]
    sessions = [parse_session(row, "hera", None) for row in rows]
    assert [session.title for session in sessions] == ["dev-menu", "dev-prose", "conductor-dev-steward"]
    assert not any(is_positron(session, "hera", ()) for session in sessions)
    assert [session.conductor_name for session in sessions] == [None, None, "dev-steward"]
    assert all(Path(session.transcript_path).is_file() for session in sessions)


def test_the_menu_pane_is_the_director_s_fixture_and_its_transcript_asks_its_question_with_its_real_options(tmp_path):
    assert panes.MENU == MENU
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    row = listed(tmp_path, "dev-menu")
    records = [json.loads(line) for line in Path(row["transcript_path"]).read_text().splitlines()]
    assert {record["sessionId"] for record in records} == {row["claude_session_id"]}
    assert [record["type"] for record in records] == ["user", "assistant"]
    assert records[1]["parentUuid"] == records[0]["uuid"] and records[1]["message"]["stop_reason"] == "tool_use"
    (call,) = [block for block in records[1]["message"]["content"] if block["type"] == "tool_use"]
    (asked,) = call["input"]["questions"]
    snapshot = router_row()["snapshot"]  # what the router's parse gives for MENU
    assert (call["name"], asked["question"]) == ("AskUserQuestion", snapshot["question"])
    assert [option["label"] for option in asked["options"]] == [snapshot["options"]["1"], snapshot["options"]["2"]]


@pytest.mark.parametrize("call", [fleet.write_fleet, fleet.up, fleet.down, fleet.register, fleet.status,
                                  lambda cfg: fleet.capture(cfg, "dev-menu"),
                                  lambda cfg: fleet.session_id(cfg, "dev-menu"),
                                  lambda cfg: fleet.bind_discussion(cfg, "dev-prose")])
def test_every_fleet_call_refuses_production_s_configuration_and_writes_nothing(tmp_path, call):
    (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "127.0.0.2"\nconductor_dir = "{tmp_path / "c"}"\n')
    with pytest.raises(fleet.FleetError, match="--env dev"):
        call(load_config("prod", state_dir=tmp_path))
    assert [path.name for path in tmp_path.iterdir()] == ["gateway.toml"]


@pytest.mark.parametrize("call", [fleet.up, fleet.register, lambda cfg: fleet.bind_discussion(cfg, "dev-prose")])
def test_the_fleet_runs_no_copy_until_one_is_approved_and_writes_none_of_its_files(tmp_path, call):
    with pytest.raises(fleet.FleetError, match="approve-router"):
        call(dev(tmp_path))
    assert not (tmp_path / "fleet").exists() and not (tmp_path / "tmux").exists()


def test_the_dev_fleet_commands_refuse_production_and_say_what_runs(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    for sub in ("up", "down", "register", "status"):
        assert main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", sub]) == 1
        assert "--env dev" in capsys.readouterr().err
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "status"]) == 0
    assert json.loads(capsys.readouterr().out) == {"sessions": 0, "titles": [], "tmux_tmpdir": str(tmp_path / "tmux")}
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "up"]) == 1
    assert "approve-router" in capsys.readouterr().err


# The fleet on a tmux server of its own, a stub copy approved.

@needs_tmux
def test_the_fleet_comes_up_on_its_own_server_draws_its_panes_and_down_kills_that_server_alone(tmp_path):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    socket = Path(os.path.realpath(tmp_path / "tmux")) / f"tmux-{os.getuid()}" / "default"
    try:
        assert fleet.up(cfg) == {"sessions": 3, "titles": ["dev-menu", "dev-prose", "conductor-dev-steward"],
                                 "tmux_tmpdir": str(tmp_path / "tmux")}
        assert stat.S_ISSOCK(socket.stat().st_mode) and not Path(DECOY_TMUX.split(",")[0]).exists()
        assert all(line.rstrip() in fleet.capture(cfg, "dev-menu") for line in MENU.splitlines())
        assert panes.STEWARD_LINE in fleet.capture(cfg, "conductor-dev-steward")
        assert fleet.up(cfg)["sessions"] == 3  # what runs stays
        director = data_dir(cfg)
        assert json.loads((director / "state.json").read_text()) == {}
        assert sorted(path.name for path in director.iterdir()) == [
            "direct-threads.sqlite3", "discord-qna.sqlite3", "state.json"]  # the stub copy's connect() made them
        assert all(stat.S_IMODE(path.stat().st_mode) == 0o700 for path in (
            tmp_path / "fleet", director, tmp_path / "fleet/transcripts", tmp_path / "fleet/conductor"))
    finally:
        fleet.down(cfg)
    gone = subprocess.run(["tmux", "list-sessions"], env={**os.environ, **development_env(cfg)}, capture_output=True,
                          text=True, timeout=10)  # tmux leaves its socket's file, with no server behind it
    assert fleet.status(cfg)["sessions"] == 0 and gone.returncode == 1 and "no server running on" in gone.stderr
    fleet.down(cfg)  # a server that is not running is as good as killed


@needs_tmux
def test_the_menu_pane_moves_on_the_arrows_and_records_on_enter_and_the_composer_shows_what_is_sent(tmp_path):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    env = {**os.environ, **development_env(cfg)}
    try:
        fleet.up(cfg)
        target = listed(tmp_path, "dev-menu")["tmux_session"]
        for key in ("Down", "Down", "Up", "Enter"):
            subprocess.run(["tmux", "send-keys", "-t", target, key], env=env, check=True, timeout=10)
            time.sleep(0.2)
        until_sync(lambda: "RECORDED 2" in fleet.capture(cfg, "dev-menu"))
        out = subprocess.run([cfg.agent_deck, "session", "send", "--json", "--no-tag", "--message-file", "-", "--",
                              STEWARD_ID], input="dev-1 A", capture_output=True, text=True,
                             env={**env, "TMUX": DECOY_TMUX}, timeout=30)
        assert out.returncode == 0 and json.loads(out.stdout)["delivery"] == "submitted"
        until_sync(lambda: "> dev-1 A" in fleet.capture(cfg, "conductor-dev-steward"))
        pane = json.loads(subprocess.run([cfg.agent_deck, "session", "output", "--pane", "--json", MENU_ID],
                                         capture_output=True, text=True, env=env, timeout=30).stdout)
        assert pane["role"] == "pane" and "RECORDED 2" in pane["content"]
    finally:
        fleet.down(cfg)


@needs_tmux
def test_register_and_bind_go_through_the_copy_and_the_pass_pages_the_menu_as_the_scanner_would(tmp_path):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        assert fleet.register(cfg) == [ROUTER_ID]
        where, session, text, question = json.loads((cfg.router_copy_dir / STUB_COMMIT / "registered.json").read_text())
        assert (where, session, question) == ("local/dev-menu", listed(tmp_path, "dev-menu"), panes.MENU_QUESTION)
        assert "Enter to select" in text  # the pane as it stood
        view = parse_view(json.loads((data_dir(cfg) / "state.json").read_text()), 0, cfg.tz)
        (page,) = view.pass_result.pages
        assert (page.where, page.kind, page.detail, page.question_id, page.session_id) == (
            "local/dev-menu", "question", panes.MENU_QUESTION, ROUTER_ID, MENU_ID)
        assert view.pass_result.session_ids == {"local/dev-menu": MENU_ID, "local/dev-prose": PROSE_ID,
                                                "local/conductor-dev-steward": STEWARD_ID}
        assert time.time() - view.pass_result.completed_at < 60  # in the gateway's zone, as the scanner writes it
        # bind: the identity the copy made from the row that agent-deck, the stand-in, listed to it
        assert fleet.bind_discussion(cfg, "dev-prose") == DISCUSSION_ID
        prose = listed(tmp_path, "dev-prose")
        first = json.loads(Path(prose["transcript_path"]).read_text().splitlines()[0])
        assert json.loads((cfg.router_copy_dir / STUB_COMMIT / "saved.json").read_text()) == [
            "local/dev-prose", {"session": PROSE_ID, "target": prose["tmux_session"], "remote": "local"}, panes.PROSE,
            None, f"{first['sessionId']}:{first['uuid']}"]
    finally:
        fleet.down(cfg)


# The coordinator's rulings on Task 39 (applied in Task 40d): `up` on a fleet that is up keeps what `register` wrote and
# restamps nothing; `down` fails on a tmux error other than no server running; and a launch that fails says why.

@needs_tmux
def test_up_on_a_fleet_that_is_up_keeps_the_registered_page_and_restamps_nothing(tmp_path):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        assert fleet.register(cfg) == [ROUTER_ID]
        kept = {path: path.read_bytes() for path in sorted((tmp_path / "fleet").rglob("*"))
                if path.is_file() and path.suffix != ".sqlite3"}
        time.sleep(1.1)  # a second on, so that a stamp written again would differ
        assert fleet.up(cfg)["sessions"] == 3
        assert {path: path.read_bytes() for path in kept} == kept
        (page,) = parse_view(json.loads((data_dir(cfg) / "state.json").read_text()), 0, cfg.tz).pass_result.pages
        assert (page.where, page.question_id) == ("local/dev-menu", ROUTER_ID)
    finally:
        fleet.down(cfg)


@pytest.mark.parametrize("said,fails", [
    ("no server running on /private/tmp/aif-x/tmux-501/default\n", False),
    ("error connecting to /private/tmp/aif-x/tmux-501/default (No such file or directory)\n", False),
    ("error connecting to /private/tmp/aif-x/tmux-501/default (Permission denied)\n", True),
    ("", True)])
def test_down_fails_on_a_tmux_error_other_than_no_server_running(tmp_path, monkeypatch, said, fails):
    cfg = dev(tmp_path)
    (tmp_path / "tmux").mkdir()
    calls = []
    def tmux(cfg, *args):
        calls.append(args)
        return subprocess.CompletedProcess(["tmux", *args], 1, "", said)
    monkeypatch.setattr(fleet, "_tmux", tmux)
    if fails:
        with pytest.raises(fleet.FleetError, match="tmux could not kill the fleet's server"):
            fleet.down(cfg)
    else:
        fleet.down(cfg)  # a server that is not running is as good as killed
    assert calls == [("kill-server",)]


def test_a_launch_that_fails_says_why_from_what_the_launcher_said(tmp_path):
    broken = {**DEV_STUBS, "discord_qna.py": "def connect(path=None):\n    raise RuntimeError('no store here')\n"}
    cfg = approve_stub_copy(dev(tmp_path), broken)
    (tmp_path / "tmux").mkdir()
    with closing(open_store(cfg.store_path)) as db:
        copy = current(db, cfg)
    with pytest.raises(fleet.FleetError, match=r"init-stores failed \(exit 1\): RuntimeError: no store here$"):
        fleet._launch(cfg, copy, "init-stores", None)
    gone = dataclasses.replace(cfg, conductor_python=tmp_path / "no-python")
    with pytest.raises(fleet.FleetError, match=r"init-stores failed \(not run\): .*no-python could not be started"):
        fleet._launch(gone, copy, "init-stores", None)


# The coordinator's ruling on Task 39 (applied in Task 40d): `approved_copy` reads the production store and creates
# nothing beside it, `immutable=1` while it has no `-wal` file and `mode=ro` while it has its sidecar files; and its
# skip tells a store not there from one that cannot be read.

def scratch_production(tmp_path):
    """A production configuration whose state directory is `tmp_path`, its store holding the stub commit as the
    approved copy, closed by its last writer, so that it has no `-wal` or `-shm` file beside it."""
    tmp_path.mkdir(parents=True, exist_ok=True)
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.1"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    record = {"commit": STUB_COMMIT, "sha256": {}, "approved_at": ts(time.time()), "approved_by": "terminal",
              "audit_seq": 0}
    with closing(open_store(cfg.store_path)) as db, txn(db):
        meta_set(db, COPY_KEY, json.dumps(record))
    return cfg


def beside(cfg):
    return sorted(path.name for path in cfg.store_path.parent.iterdir() if path.name.startswith("inbox.sqlite3"))


def test_approved_copy_reads_a_store_no_writer_holds_open_and_makes_no_sidecar_file(tmp_path):
    cfg = scratch_production(tmp_path)
    assert beside(cfg) == ["inbox.sqlite3"]
    assert approved_copy(cfg).commit == STUB_COMMIT
    assert beside(cfg) == ["inbox.sqlite3"]  # nothing made beside the store
    with closing(open_ro(cfg.store_path)) as db:  # the probe: `mode=ro` alone gives such a store its sidecar files
        db.execute("SELECT 1 FROM meta").fetchall()
    assert beside(cfg) == ["inbox.sqlite3", "inbox.sqlite3-shm", "inbox.sqlite3-wal"]


def test_approved_copy_reads_a_store_a_writer_holds_open_through_its_sidecar_files(tmp_path):
    cfg = scratch_production(tmp_path)
    with closing(open_store(cfg.store_path)) as writer:  # the gateway serving: its sidecar files are there
        writer.execute("SELECT 1 FROM meta").fetchall()
        made = beside(cfg)
        assert made == ["inbox.sqlite3", "inbox.sqlite3-shm", "inbox.sqlite3-wal"]
        assert approved_copy(cfg).commit == STUB_COMMIT and beside(cfg) == made


def test_approved_copy_skips_saying_whether_the_store_is_not_there_or_cannot_be_read(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.1"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    with pytest.raises(pytest.skip.Exception, match="no production store"):
        approved_copy(cfg)
    assert beside(cfg) == []
    cfg.store_path.write_bytes(b"not a database, and longer than the header of one: " * 4)
    with pytest.raises(pytest.skip.Exception, match="cannot be read"):
        approved_copy(cfg)
    empty = scratch_production(tmp_path / "empty")
    with closing(open_store(empty.store_path)) as db, txn(db):
        db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    with pytest.raises(pytest.skip.Exception, match="no router copy is approved"):
        approved_copy(empty)


# On hera: the conductor's own copy, its HEAD taken from git objects into this test's store.

def conductor_head_config(tmp_path):
    """A development configuration over `tmp_path` whose store approves the conductor's HEAD, as the terminal would
    (`dev_config`); the test is skipped unless hera's conductor, its venv and tmux are there."""
    if not (shutil.which("tmux") and (CONDUCTOR / ".git").exists() and (CONDUCTOR / "venv/bin/python3").exists()):
        pytest.skip("needs hera's conductor and tmux")
    # The conductor's HEAD, not the commit John approved: the fixture exercises the copy before John's first approval,
    # when no production store holds one (the coordinator's ruling on Task 39, in 40d).
    return dev_config(tmp_path, commit=head(CONDUCTOR))


@pytest.mark.hera
def test_the_engine_reads_the_fleet_the_conductor_s_own_copy_made(tmp_path):
    cfg = conductor_head_config(tmp_path)
    try:
        fleet.up(cfg)
        (row_id,) = fleet.register(cfg)
        row = read_row(data_dir(cfg) / "discord-qna.sqlite3", row_id)
        assert (row.location, row.status, row.fingerprint) == ("local/dev-menu", "pending", router_row()["fingerprint"])
        assert row.identity["session"] == fleet.session_id(cfg, "dev-menu")
        discussion = fleet.bind_discussion(cfg, "dev-prose")
        (found,), _ = read_discussions(data_dir(cfg) / "direct-threads.sqlite3")
        assert (found.id, found.state, found.context, found.identity["session"]) == (
            discussion, "active", panes.PROSE, PROSE_ID)
        ctx = build_context(cfg)
        try:
            async def go():
                await ctx.catalog.refresh_local()
                await ctx.catalog.refresh_conductors()
                await startup(ctx)
                await ctx.engine.tick()
            run(go())
            assert sorted(open_ids(ctx)) == sorted([f"qna:{row_id}", "stq:dev-steward:dev-1", f"chat:{PROSE_ID}"])
            # the card joined through the copy's own transcript read, whose validate compares the runtime that the
            # gateway's identity of a Claude row carries (the coordinator's ruling on Task 39, in 40d)
            records = [json.loads(line) for line in
                       Path(listed(tmp_path, "dev-menu")["transcript_path"]).read_text().splitlines()]
            (call,) = [block for block in records[1]["message"]["content"] if block["type"] == "tool_use"]
            card = ctx.db.execute("SELECT data FROM items WHERE id = ?", (f"qna:{row_id}",)).fetchone()[0]
            assert json.loads(card)["native"]["tool_use_id"] == call["id"]
            steward = ctx.db.execute("SELECT data FROM items WHERE id = 'stq:dev-steward:dev-1'").fetchone()[0]
            assert [(o["key"], o["label"], o["enabled"]) for o in json.loads(steward)["options"]] == [
                ("A", "pin 24.11", True), ("B", "follow unstable", True)]
        finally:
            ctx.db.close()
    finally:
        fleet.down(cfg)
    (copy,) = cfg.router_copy_dir.iterdir()  # the copy keeps its six files, and no bytecode beside them
    assert sorted(path.name for path in (copy / "director").iterdir()) == sorted(COPY_FILES)


# Task 11: the stand-in talks back. A send appends John's prompt and a scripted reply to the session's transcript, which
# the conductor's own copy reads as the turn that answers it; a send to an open menu is refused before it types.

from agent_inbox.devfleet.talkback import scripted_reply
from agent_inbox.readers.transcripts import expected_identity


def run_fake_cli(cfg, argv, stdin):
    """The development fleet's agent-deck, the wrapper the gateway runs, with the fleet's TMUX_TMPDIR and TMUX
    emptied, as the gateway's own calls give it (`launch.development_env`)."""
    return subprocess.run([cfg.agent_deck, *argv], input=stdin, capture_output=True, text=True,
                          env={**os.environ, **development_env(cfg)}, timeout=30)


@pytest.mark.hera
def test_a_send_writes_the_prompt_and_a_scripted_reply_that_the_copy_matches(tmp_path):
    cfg = conductor_head_config(tmp_path)
    try:
        fleet.up(cfg)
        with closing(open_store(cfg.store_path)) as db:
            copy = current(db, cfg)
        identity = expected_identity(fleet._launch(cfg, copy, "identity", {"where": "local/dev-prose",
                                                                           "session": {"id": PROSE_ID}}), "claude")
        def transcript(request):
            return fleet._launch(cfg, copy, "transcript", {"identity": identity, "request": request})
        taken = transcript({"op": "snapshot", "mode": "prompt"})
        assert taken["outcome"] == "pending"
        out = run_fake_cli(cfg, ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait",
                                 "--require-input-prompt", "--", PROSE_ID], stdin="Append speed most.")
        assert out.returncode == 0 and json.loads(out.stdout)["delivery"] == "submitted"
        polled = transcript({"op": "poll", "state": taken["state"], "prompt": "Append speed most."})
        assert (polled["outcome"], polled["content"]) == ("completed", scripted_reply("dev-prose", 0))
        until_sync(lambda: "> Append speed most." in fleet.capture(cfg, "dev-prose"))
    finally:
        fleet.down(cfg)


@pytest.mark.hera
def test_a_send_to_an_open_menu_is_refused_before_typing(tmp_path):
    cfg = conductor_head_config(tmp_path)
    try:
        fleet.up(cfg)
        transcript = Path(listed(tmp_path, "dev-menu")["transcript_path"])
        kept = transcript.read_bytes()
        out = run_fake_cli(cfg, ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait",
                                 "--require-input-prompt", "--", MENU_ID], stdin="hello")
        assert out.returncode == 1 and json.loads(out.stdout)["delivery"] == "menu_open"
        assert "hello" not in fleet.capture(cfg, "dev-menu") and transcript.read_bytes() == kept
    finally:
        fleet.down(cfg)
