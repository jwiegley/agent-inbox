# gateway/tests/test_devfleet.py
import json, os, shutil, subprocess
from pathlib import Path
import pytest
from agent_inbox.config import load_config
from agent_inbox.devfleet import fleet, fake_cli
from tests.helpers import WEB_ORIGIN, approved_copy, dev_config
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
    # amended for Task 12a of the dashboard plan: the listed fixtures beside the panes', twenty rows on hera
    assert titles == sorted([*(f.title for f in fleet.FLEET), *(s.title for s in fleet.LISTED)]) and len(titles) == 20
    # amended for Task 12b of the dashboard plan: the fleet's one remote
    assert fake_cli.main(["remote", "list", "--json"]) == 0 and json.loads(capsys.readouterr().out) == [
        {"name": "dev-remote"}]

# amended for Task 6 of the handover plan: `dev-later` joins the development subcommands
@pytest.mark.parametrize("sub", ["init-stores", "dev-register", "dev-bind", "dev-later"])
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
        assert status["sessions"] == 5 and (tmp_path / "tmux").exists()  # amended for Task 12a: dev-positron's pane
        assert "Enter to select" in fleet.capture(cfg, "dev-menu")
    finally:
        fleet.down(cfg)


# Everything below goes beyond the tests above: what the brief states for the development configuration, the
# launcher's four subcommands, the stand-in for agent-deck, its wrapper, the fleet and the dev-fleet commands, and does
# not test there. Those that need tmux run a stub copy on a server of their own; the one that needs hera runs the
# conductor's own.
import dataclasses, functools, hashlib, sqlite3, stat, sys, textwrap, time
from contextlib import closing
from datetime import datetime
from zoneinfo import ZoneInfo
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
from agent_inbox.readers.stewards import StewardReader, parse_q_line, read_s1, ready
from agent_inbox.routercopy import COPY_FILES, COPY_KEY, copy_files, current
from agent_inbox.sanitize import strip_ansi
from agent_inbox.server import build_context, startup
from agent_inbox.shape.steward import steward_detail
from agent_inbox.sources import stewards_dir
from agent_inbox.store import meta_set, open_ro, open_store, txn
from tests.helpers import MENU, open_ids, router_row, run, short_tmux_dir
from tests.test_launcher import DECOY_TMUX, LAUNCHER, code_and_data, launcher, make_copy
from launcher import BOUND_AGO_S

CONDUCTOR = Path.home() / ".local/share/agent-deck/conductor"
STUB_COMMIT = "0123456789abcdef0123456789abcdef01234567"
ROUTER_ID, DISCUSSION_ID = "0123456789ab", "9a8b7c6d5e4f3a2b1c0d9e8f"
# amended for Task 12a of the dashboard plan: dev-positron, the fifth pane
MENU_ID, PROSE_ID, STEWARD_ID, PERMISSION_ID, POSITRON_ID = (fixture.id for fixture in fleet.FLEET)
needs_tmux = pytest.mark.skipif(shutil.which("tmux") is None, reason="tmux absent")
# The stand-in's wrapper, devbin/agent-deck, runs the interpreter of the venv beside it, as slice 1's wrapper tests
# say of bin/agent-inbox: a tree with no .venv skips the tests that run it.
needs_venv = pytest.mark.skipif(not (Path(__file__).resolve().parents[1] / ".venv/bin/python").exists(),
                                reason="the stand-in's wrapper runs the venv's interpreter")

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
            with open(ROOT.parent / "registered.jsonl", "a") as f:
                f.write(json.dumps([where, session, text, question]) + "\\n")
            if "Enter to select" not in text:  # a menu's footer: as the copy, it registers a menu it reads
                return None
            with closing(connect()) as db, db:  # a menu registered again keeps its row, as the copy's does
                db.execute("INSERT OR IGNORE INTO questions VALUES ('0123456789ab', ?)", (where,))
            return "0123456789ab"
        """),
    "direct_threads.py": textwrap.dedent("""\
        import json, sqlite3, time
        from contextlib import closing
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "d.sqlite3"
        def connect():
            db = sqlite3.connect(DB)
            db.executescript("CREATE TABLE IF NOT EXISTS discussions (id TEXT PRIMARY KEY, location TEXT, state TEXT,"
                             " created REAL);"
                             "CREATE TABLE IF NOT EXISTS request_owners (discussion TEXT PRIMARY KEY, request TEXT);")
            return db
        def save(where, identity, body, source_key, *, request_key=None):
            (ROOT.parent / "saved.json").write_text(json.dumps([where, identity, body, source_key, request_key]))
            with closing(connect()) as db, db:  # as the copy's: made now, and a discussion saved again keeps its row
                db.execute("INSERT OR IGNORE INTO discussions VALUES ('9a8b7c6d5e4f3a2b1c0d9e8f', ?, 'new', ?)",
                           (where, time.time()))
                db.execute("INSERT OR IGNORE INTO request_owners VALUES ('9a8b7c6d5e4f3a2b1c0d9e8f', ?)",
                           (request_key,))
            return "9a8b7c6d5e4f3a2b1c0d9e8f"
        def identity_for(where, session):
            return {"session": session["id"], "target": session["tmux_session"], "remote": where.split("/")[0]}
        def tick():
            with open(ROOT.parent / "ticks", "a") as f:
                f.write("tick\\n")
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


def unarchived(tmp_path):
    """Each session of hera's that fleet.json lists unarchived, its location with its id: what a pass of the scanner's
    stand-in names in `session_ids` (Task 12a of the dashboard plan)."""
    rows = json.loads((tmp_path / "fleet/fleet.json").read_text())["sessions"]
    return {f"local/{row['title']}": row["id"] for row in rows if not row.get("archived")}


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


# amended for Task 13 of the dialog plan: the stub registers a menu that it reads on the pane, as the copy does, since a
# scan offers it every question the fleet asks
@pytest.mark.parametrize("text,question_id", [(MENU, ROUTER_ID), ("no menu", None)])
def test_dev_register_calls_the_copy_s_register_as_the_scanner_does(tmp_path, text, question_id):
    code, data = code_and_data(tmp_path, DEV_STUBS)
    session = {"id": MENU_ID, "title": "dev-menu", "tool": "claude"}
    out = launcher(code, data, "dev-register", {"where": "local/dev-menu", "session": session, "text": text,
                                                "question": panes.MENU_QUESTION})
    assert out.returncode == 0 and json.loads(out.stdout) == {"question_id": question_id}
    assert [json.loads(line) for line in (tmp_path / "copy/registered.jsonl").read_text().splitlines()] == [
        ["local/dev-menu", session, text, panes.MENU_QUESTION]]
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
        assert db.execute("SELECT id, location, state FROM discussions").fetchall() == [
            (DISCUSSION_ID, "local/dev-prose", "active")]
        assert db.execute("SELECT * FROM request_owners").fetchall() == [(DISCUSSION_ID, "t:r")]


def test_dev_bind_opens_its_discussion_a_minute_before_now_and_moves_an_older_one_nowhere(tmp_path):
    # The whole-branch review's G-20s: the director's line at 10abc17 puts a reply from the inbox to an opening only
    # once that has stood 20 s (its INBOX_SHOWN_AFTER), by the discussion's `created`, and holds one made sooner as
    # not sent. The copy's `save` makes the discussion now, so `dev-bind` puts its `created` BOUND_AGO_S back.
    assert BOUND_AGO_S >= 60
    code, data = code_and_data(tmp_path, DEV_STUBS)
    bind = {"where": "local/dev-prose", "identity": {"session": PROSE_ID}, "context": panes.PROSE, "request": "t:r"}

    def created():
        with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db:
            return db.execute("SELECT created FROM discussions").fetchall()

    before = time.time()
    assert launcher(code, data, "dev-bind", bind).returncode == 0
    ((first,),) = created()
    assert before - BOUND_AGO_S <= first <= time.time() - BOUND_AGO_S
    # bound again, the copy's save names the same discussion: it stays where it stood, a minute back and no further
    assert json.loads(launcher(code, data, "dev-bind", bind).stdout) == {"discussion_id": DISCUSSION_ID}
    assert created() == [(first,)]
    # and one that is older than that already is moved neither on nor back
    with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db, db:
        db.execute("UPDATE discussions SET created = ?, state = 'new'", (before - 3600,))
    assert launcher(code, data, "dev-bind", bind).returncode == 0
    with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db:
        assert db.execute("SELECT created, state FROM discussions").fetchall() == [(before - 3600, "active")]


def test_dev_bind_that_finds_no_discussion_to_mark_active_exits_1_and_names_none(tmp_path):
    # The coordinator's ruling on Task 39 (in 40d): its UPDATE's row count is checked, as a save that made no row
    # would otherwise print a discussion that is not there.
    saves_nothing = DEV_STUBS["direct_threads.py"].replace(
        "        db.execute(\"INSERT OR IGNORE INTO discussions VALUES ('9a8b7c6d5e4f3a2b1c0d9e8f', ?, 'new', ?)\",\n"
        "                   (where, time.time()))\n", "")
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


# amended for Task 13 of the dialog plan: `dev-scan` and `dev-tick` join the development subcommands; and for Task 6
# of the handover plan: `dev-later`
DEV_ONLY = ("init-stores", "dev-register", "dev-bind", "dev-later", "dev-scan", "dev-tick")


def dev_runs(tmp_path, home, data):
    """Each development subcommand run on `data` under `home`, from a copy whose every module ends the launcher on its
    import, as (exit, stderr stripped, stdout)."""
    code = make_copy(tmp_path / "copy", {name: "raise SystemExit('imported')\n" for name in DEV_STUBS}) / "director"
    runs = [subprocess.run([sys.executable, "-I", str(LAUNCHER), "--code", str(code), "--data", str(data), sub],
                           input="{}", capture_output=True, text=True, env={**os.environ, "HOME": str(home)},
                           timeout=30) for sub in DEV_ONLY]
    return [(out.returncode, out.stderr.strip(), out.stdout) for out in runs]


def assert_refused_before_the_copy_is_imported(tmp_path, home, data):
    assert dev_runs(tmp_path, home, data) == [(3, "refused: live conductor data", "")] * len(DEV_ONLY)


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
            dev_runs(tmp_path, home, tmp_path / "loop1/director")] == [(1, "OSError", "")] * len(DEV_ONLY)


def test_data_outside_a_live_conductor_that_is_there_passes_to_the_copy(tmp_path):
    # The coordinator's ruling on Task 39 (in 40d): with a conductor at the scratch HOME, the walk that compares
    # `--data` and each directory above it with the conductor lets data elsewhere through to the copy's import.
    home = tmp_path / "home"; (home / ".local/share/agent-deck/conductor/director").mkdir(parents=True)
    elsewhere = tmp_path / "elsewhere/director"; elsewhere.mkdir(parents=True)
    beside = home / ".local/share/agent-deck/conductor-dev/director"; beside.mkdir(parents=True)  # a sibling name
    for data in (elsewhere, beside):
        assert dev_runs(tmp_path / data.parent.name, home, data) == [(1, "imported", "")] * len(DEV_ONLY)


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
    # amended for Task 12a of the dashboard plan: the director's, the two stewards' and dev-ops's
    assert [c["name"] for c in status["conductors"]] == ["director", "dev-steward", "dev-quiet-steward", "dev-ops"]
    assert [(c["name"], c["session_id"], c["running"]) for c in status["conductors"]][1] == (
        "dev-steward", STEWARD_ID, True)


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


@needs_venv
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


@needs_venv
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
        "dev-menu", "dev-prose", "conductor-dev-steward", "dev-permission", "dev-positron",
        *(listed.title for listed in fleet.LISTED)]  # amended for Task 12a: the fifth pane, then the listed fixtures


def test_the_wrapper_runs_nothing_without_tmux_tmpdir(tmp_path):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    env = {**{k: v for k, v in os.environ.items() if k != "TMUX_TMPDIR"}, "AGENT_INBOX_STATE": str(tmp_path)}
    out = subprocess.run([cfg.agent_deck, "list", "--json"], capture_output=True, text=True, env=env, timeout=30)
    assert (out.returncode, out.stdout) == (2, "") and "TMUX_TMPDIR is unset" in out.stderr


# The fleet's one-use switch that fails a send (`fleet.fail_next_send`; C4.6): the next `session send` to the fixture
# session named exits 1 where its typing would begin, nothing typed and nothing said, and the switch is then off.
# The director's worker has claimed its turn before it calls the send, so the turn is held after a send, `uncertain`
# (C8.4), which nothing else in the fleet can bring about. It is off in a fleet as written, a production
# configuration cannot arm it, and nothing but agent-deck's stand-in reads it, which answers only in a fixture fleet.

PROSE_SEND = ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait", "--require-input-prompt",
              "--"]


def recording_tmux(tmp_path):
    """A tmux of the test's own, first on the PATH of the environment returned with its log: it records each call
    and types nothing, so that a send of the stand-in's wrapper runs with no tmux server at all."""
    bin_dir, log = tmp_path / "bin", tmp_path / "tmux.log"
    bin_dir.mkdir()
    (bin_dir / "tmux").write_text(f'#!/bin/sh\nprintf "%s\\n" "$*" >> "{log}"\n')
    (bin_dir / "tmux").chmod(0o755)
    log.write_text("")
    env = {**os.environ, "AGENT_INBOX_STATE": str(tmp_path), "TMUX": DECOY_TMUX,
           "TMUX_TMPDIR": str(tmp_path / "tmux"), "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}
    return env, log


@needs_venv
def test_the_switch_fails_one_send_to_its_session_with_nothing_typed_and_is_then_off(tmp_path):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    env, log = recording_tmux(tmp_path)
    transcript = Path(listed(tmp_path, "dev-prose")["transcript_path"])
    kept, target = transcript.read_bytes(), listed(tmp_path, "dev-prose")["tmux_session"]
    assert fleet.send_failure_armed(cfg, "dev-prose") is False              # off in a fleet as written
    fleet.fail_next_send(cfg, "dev-prose")
    assert fleet.send_failure_armed(cfg, "dev-prose") is True

    def send(session_id, text="Append speed most."):
        return subprocess.run([cfg.agent_deck, *PROSE_SEND, session_id], input=text, capture_output=True, text=True,
                              env=env, timeout=30)
    other = send(STEWARD_ID, "dev-1 A")                                     # another session's send is not its
    assert other.returncode == 0 and fleet.send_failure_armed(cfg, "dev-prose") is True
    log.write_text("")
    failed = send(PROSE_ID)
    assert (failed.returncode, failed.stdout) == (1, "") and "one-use switch" in failed.stderr
    assert "Append speed most." not in failed.stderr                        # nothing of the text is said
    assert log.read_text().splitlines() == [f"has-session -t {target}"]     # no key was sent
    assert transcript.read_bytes() == kept and talkback.read_live(tmp_path, PROSE_ID).get("response") is None
    assert fleet.send_failure_armed(cfg, "dev-prose") is False              # used once: off
    again = send(PROSE_ID)
    assert again.returncode == 0 and json.loads(again.stdout)["delivery"] == "submitted"
    assert log.read_text().splitlines()[1:] == [
        f"has-session -t {target}", f"send-keys -t {target} -l -- Append speed most.", f"send-keys -t {target} Enter"]
    assert transcript.read_bytes() != kept


@needs_venv
def test_a_send_that_the_stand_in_refuses_before_typing_leaves_the_switch_armed(tmp_path):
    # The switch stands where the typing would begin: a send that agent-deck would refuse first, to an open menu,
    # is refused as ever and uses nothing up.
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    env, log = recording_tmux(tmp_path)
    fleet.fail_next_send(cfg, "dev-menu")
    out = subprocess.run([cfg.agent_deck, *PROSE_SEND, MENU_ID], input="hello", capture_output=True, text=True,
                         env=env, timeout=30)
    assert out.returncode == 1 and json.loads(out.stdout)["delivery"] == "menu_open"
    assert log.read_text() == "" and fleet.send_failure_armed(cfg, "dev-menu") is True


def test_the_switch_is_armed_only_in_a_fixture_fleet_for_a_pane_of_its_own_and_a_fleet_written_again_is_off(tmp_path):
    cfg = dev(tmp_path)
    with pytest.raises(fleet.FleetError, match="not written"):              # no fleet: nothing to arm
        fleet.fail_next_send(cfg, "dev-prose")
    assert not (tmp_path / fake_cli.SEND_FAILS).exists()
    fleet.write_fleet(cfg)
    with pytest.raises(fleet.FleetError, match="no fixture session"):       # a session the fleet only lists has no pane
        fleet.fail_next_send(cfg, fleet.LISTED[0].title)
    prod = load_config("prod", state_dir=tmp_path)
    for refused in (fleet.fail_next_send, fleet.send_failure_armed):
        with pytest.raises(fleet.FleetError, match="--env dev"):            # never the live conductor's fleet
            refused(prod, "dev-prose")
    assert not (tmp_path / fake_cli.SEND_FAILS).exists()
    fleet.fail_next_send(cfg, "dev-prose")
    fleet.fail_next_send(cfg, "dev-prose")                                  # armed is armed: one failure, not two
    marker = tmp_path / fake_cli.SEND_FAILS / PROSE_ID
    assert [path.name for path in (tmp_path / fake_cli.SEND_FAILS).iterdir()] == [PROSE_ID]
    assert stat.S_IMODE(marker.stat().st_mode) == 0o600 and stat.S_IMODE(marker.parent.stat().st_mode) == 0o700
    fleet.write_fleet(cfg)                                                  # a fleet written again starts with it off
    assert fleet.send_failure_armed(cfg, "dev-prose") is False


# The fleet's files, read by the gateway's own readers.

def test_the_steward_s_files_are_read_by_the_gateway_s_readers_and_its_last_response_ends_with_its_question(tmp_path):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    steward = StewardReader(stewards_dir(cfg)).scan()["dev-steward"]
    assert steward.dir == tmp_path / "fleet/conductor/dev-steward"
    # amended for phase 2D, Task 4, and for CC-165: the fixture steward has read S1, the text's version 3 (C8.11)
    assert ready(steward.state) and read_s1(steward.state) and steward.state.text_version == 3
    assert steward.channel == "dev-fleet"
    # amended for Task 12a of the dashboard plan: two seeded decisions, and an output is its content and its time
    assert steward.status is not None and [d.n for d in steward.decisions] == [1, 2]
    (row,) = steward.ledger.questions
    assert (row.q, row.rung, row.default_by, row.protected) == ("dev-1", "john", "-", "no")
    response = json.loads((tmp_path / "fleet/fleet.json").read_text())["outputs"][STEWARD_ID]["content"]
    line = parse_q_line(response.split("\n")[-1])
    assert (line.q_id, line.options) == ("dev-1", (("A", "pin 24.11"), ("B", "follow unstable")))
    assert steward_detail(response, "dev-1") == panes.STEWARD.split("\n")[0]  # what stands above the line


# amended for Task 12a of the dashboard plan, and renamed for what it now says: five panes, one of them Positron's, and
# the listed fixtures after them, which have no transcript
def test_the_fleet_s_first_rows_are_its_panes_with_their_transcripts_and_dev_positron_alone_is_positron_s(tmp_path):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    rows = json.loads((tmp_path / "fleet/fleet.json").read_text())["sessions"]
    sessions = [parse_session(row, "hera", None) for row in rows]
    assert [session.title for session in sessions[:5]] == ["dev-menu", "dev-prose", "conductor-dev-steward",
                                                           "dev-permission", "dev-positron"]
    assert [session.title for session in sessions if is_positron(session, "hera", ())] == ["dev-positron"]
    assert [session.conductor_name for session in sessions[:5]] == [None, None, "dev-steward", None, None]
    assert all(Path(session.transcript_path).is_file() for session in sessions[:5])
    assert len(sessions) == 20 and not any(session.transcript_path for session in sessions[5:])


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
                                  fleet.questions, fleet.scan, fleet.tick, fleet.run,
                                  fleet.stalls, lambda cfg: fleet.seed_state(cfg, 1794090000.0),  # Task 12a's two
                                  lambda cfg: fleet.capture(cfg, "dev-menu"),
                                  lambda cfg: fleet.session_id(cfg, "dev-menu"),
                                  lambda cfg: fleet.bind_discussion(cfg, "dev-prose"),
                                  lambda cfg: fleet.rearm_menu(cfg, "dev-menu"),
                                  # Task 7 of the handover plan: the fleet's verbs, and its read of its own store
                                  lambda cfg: fleet.bind_discussion(cfg, "dev-prose", channel=True),
                                  lambda cfg: fleet.later(cfg, "dev-prose", "One more thing."),
                                  lambda cfg: fleet.later(cfg, "dev-prose", "Only said.", unposted=True),
                                  lambda cfg: fleet.own_discussion(cfg, "local/dev-prose", "One more thing.")])
def test_every_fleet_call_refuses_production_s_configuration_and_writes_nothing(tmp_path, call):
    (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "127.0.0.2"\nconductor_dir = "{tmp_path / "c"}"\n')
    with pytest.raises(fleet.FleetError, match="--env dev"):
        call(load_config("prod", state_dir=tmp_path))
    assert [path.name for path in tmp_path.iterdir()] == ["gateway.toml"]


# Amended for Task 6 of the parity plan: the loop goes on past a failed pass and ends at the fifth in a row, so `run`
# is given no wait between its ticks here, and what it raises is the fifth refusal.
@pytest.mark.parametrize("call", [fleet.up, fleet.register, fleet.scan, fleet.tick,
                                  lambda cfg: fleet.run(cfg, tick_s=0.0, said=lambda line: None),
                                  lambda cfg: fleet.bind_discussion(cfg, "dev-prose"),
                                  lambda cfg: fleet.bind_discussion(cfg, "dev-prose", channel=True),  # Task 7's two
                                  lambda cfg: fleet.later(cfg, "dev-prose", "One more thing.")])
def test_the_fleet_runs_no_copy_until_one_is_approved_and_writes_none_of_its_files(tmp_path, call):
    with pytest.raises(fleet.FleetError, match="approve-router"):
        call(dev(tmp_path))
    assert not (tmp_path / "fleet").exists() and not (tmp_path / "tmux").exists()


def test_the_dev_fleet_commands_refuse_production_and_say_what_runs(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    for sub in (["up"], ["down"], ["register"], ["status"], ["menu", "dev-menu"]):
        assert main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", *sub]) == 1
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
        # amended for Task 12a of the dashboard plan: dev-positron's pane, the fifth, and the seeded state
        assert fleet.up(cfg) == {"sessions": 5, "titles": ["dev-menu", "dev-prose", "conductor-dev-steward",
                                                           "dev-permission", "dev-positron"],
                                 "tmux_tmpdir": str(tmp_path / "tmux")}
        assert stat.S_ISSOCK(socket.stat().st_mode) and not Path(DECOY_TMUX.split(",")[0]).exists()
        assert all(line.rstrip() in fleet.capture(cfg, "dev-menu") for line in MENU.splitlines())
        assert panes.STEWARD_LINE in fleet.capture(cfg, "conductor-dev-steward")
        assert all(line.rstrip() in fleet.capture(cfg, "dev-permission") for line in panes.PERMISSION.splitlines())
        assert panes.POSITRON.split("\n")[-1] in fleet.capture(cfg, "dev-positron")
        assert fleet.up(cfg)["sessions"] == 5  # what runs stays
        director = data_dir(cfg)
        assert set(json.loads((director / "state.json").read_text())) == {"session_limit_continue_jobs",
                                                                          "progress_watch"}  # seeded, and no pass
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
@needs_venv
def test_the_menu_pane_moves_on_the_arrows_and_answers_on_enter_and_the_composer_shows_what_is_sent(tmp_path):
    # amended for Task 12 of the dialog plan: Enter answers the menu's call and the pane becomes a composer, below the
    # turn that follows, where it printed `RECORDED <n>`
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    env = {**os.environ, **development_env(cfg)}
    try:
        fleet.up(cfg)
        target = listed(tmp_path, "dev-menu")["tmux_session"]
        for key in ("Down", "Down", "Up", "Enter"):
            subprocess.run(["tmux", "send-keys", "-t", target, key], env=env, check=True, timeout=10)
            time.sleep(0.2)
        until_sync(lambda: "⏺ Using Permissive for the evaluation." in fleet.capture(cfg, "dev-menu"))
        records = [json.loads(line) for line in
                   Path(listed(tmp_path, "dev-menu")["transcript_path"]).read_text().splitlines()]
        assert '"Which policy should be used for this evaluation?"="Permissive"' in (
            records[-2]["message"]["content"][0]["content"])
        # amended for Task 12b of the dashboard plan: a response is stamped with its time
        live = talkback.read_live(tmp_path, MENU_ID)
        assert parse_ts(live.pop("response_at")) > 0 and live == {
            "substate": "idle-at-empty-prompt", "response": "Using Permissive for the evaluation."}
        out = subprocess.run([cfg.agent_deck, "session", "send", "--json", "--no-tag", "--message-file", "-", "--",
                              STEWARD_ID], input="dev-1 A", capture_output=True, text=True,
                             env={**env, "TMUX": DECOY_TMUX}, timeout=30)
        assert out.returncode == 0 and json.loads(out.stdout)["delivery"] == "submitted"
        until_sync(lambda: "> dev-1 A" in fleet.capture(cfg, "conductor-dev-steward"))
        pane = json.loads(subprocess.run([cfg.agent_deck, "session", "output", "--pane", "--json", MENU_ID],
                                         capture_output=True, text=True, env=env, timeout=30).stdout)
        assert pane["role"] == "pane" and "Using Permissive for the evaluation." in pane["content"]
    finally:
        fleet.down(cfg)


@needs_tmux
@needs_venv
def test_register_and_bind_go_through_the_copy_and_the_pass_pages_the_menu_as_the_scanner_would(tmp_path):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        assert fleet.register(cfg) == [ROUTER_ID]
        # amended for Task 13 of the dialog plan: register is one scan, which offers the copy every question the
        # fleet asks, and pages each
        offered = [json.loads(line) for line in
                   (cfg.router_copy_dir / STUB_COMMIT / "registered.jsonl").read_text().splitlines()]
        assert [(where, session, question) for where, session, _, question in offered] == [
            ("local/dev-menu", listed(tmp_path, "dev-menu"), panes.MENU_QUESTION),
            ("local/dev-prose", listed(tmp_path, "dev-prose"), panes.PROSE.split("\n")[-1]),
            ("local/dev-permission", listed(tmp_path, "dev-permission"), panes.PERMISSION_QUESTION)]
        assert "Enter to select" in offered[0][2]  # the pane as it stood
        view = parse_view(json.loads((data_dir(cfg) / "state.json").read_text()), 0, cfg.tz)
        # amended for Task 12a of the dashboard plan: the stall of dev-stalled is a page of the pass, offered to no
        # `register` (above), and the pass names every unarchived session of hera's, the listed ones too
        assert [(page.where, page.kind, page.detail, page.question_id, page.session_id)
                for page in view.pass_result.pages] == [
            ("local/dev-menu", "question", panes.MENU_QUESTION, ROUTER_ID, MENU_ID),
            ("local/dev-prose", "question", panes.PROSE.split("\n")[-1], None, PROSE_ID),
            ("local/dev-permission", "question", panes.PERMISSION_QUESTION, None, PERMISSION_ID),
            ("local/dev-stalled", "stall", "No meaningful pane progress for the policy threshold.", None,
             "de0e001b-1794100000")]
        # the pass names every fixture session, asking or not, the steward among them, as the scanner's names every
        # session it monitors (C8.7's dev-scan)
        assert view.pass_result.session_ids == unarchived(tmp_path) and len(unarchived(tmp_path)) == 19
        assert "local/dev-archived" not in unarchived(tmp_path) and unarchived(tmp_path).items() >= {
            "local/dev-menu": MENU_ID, "local/conductor-dev-steward": STEWARD_ID, "local/dev-idle":
            "de0e0010-1794100000"}.items()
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
        assert fleet.up(cfg)["sessions"] == 5  # amended for Task 12a: dev-positron's pane
        assert {path: path.read_bytes() for path in kept} == kept
        page = parse_view(json.loads((data_dir(cfg) / "state.json").read_text()), 0, cfg.tz).pass_result.pages[0]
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
    # the fleet's own server, and its second one (CC-182), each asked whatever the other said
    assert calls == [("kill-server",), ("-L", "dev-fleet-gui", "kill-server")]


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
        assert found.created <= time.time() - BOUND_AGO_S  # opened a minute back, in the copy's own store (G-20s)
        ctx = build_context(cfg)
        try:
            async def go():
                await ctx.catalog.refresh_local()
                await ctx.catalog.refresh_conductors()
                await startup(ctx)
                await ctx.engine.tick()
            run(go())
            # amended for Task 13 of the dialog plan: register is one scan, which pages the permission dialog too,
            # under a router row of its own where the copy registers one (R8's parse), else as a page
            # amended for J92 (John, 2026-12-01): the stall of dev-stalled is a page of the pass and no item at all
            assert [entry["where"] for entry in fleet.stalls(cfg)] == ["local/dev-stalled"]   # which the scan paged
            assert not [i for i in open_ids(ctx) if i.startswith("page:") and json.loads(ctx.db.execute(
                "SELECT data FROM items WHERE id = ?", (i,)).fetchone()[0])["native"]["location"] == "local/dev-stalled"]
            (permission,) = set(open_ids(ctx)) - {f"qna:{row_id}", "stq:dev-steward:dev-1", f"chat:{PROSE_ID}"}
            assert sorted(open_ids(ctx)) == sorted([f"qna:{row_id}", "stq:dev-steward:dev-1", f"chat:{PROSE_ID}",
                                                    permission])
            found = ctx.db.execute("SELECT data FROM items WHERE id = ?", (permission,)).fetchone()[0]
            assert json.loads(found)["native"]["location"] == "local/dev-permission"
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
    (copy,) = cfg.router_copy_dir.iterdir()  # the copy keeps its own files, and no bytecode beside them
    # amended in Task 13 of the dashboard plan, for the conductor's HEAD as it stands since 86965ae (A15), which holds
    # the two optional files: the copy's files are the six and each optional one its commit holds (`copy_files`);
    # heartbeat_wake.py with them since 041c845, whose direct_threads imports it
    with closing(open_store(cfg.store_path, cfg.env)) as db:
        held = copy_files(current(db, cfg))
    assert set(COPY_FILES) <= set(held) and sorted(path.name for path in (copy / "director").iterdir()) == sorted(held)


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


# Task 12: the fixture panes answer. The menu takes Type something.'s draft and Chat about this, a permission dialog
# answers Yes and No and never always-allow, and `dev-fleet menu` opens a fresh menu or dialog on a session answered.

from agent_inbox import copycaps
from agent_inbox.devfleet import talkback

# The permission dialog as its pane first draws it, its selection marker on row 1 and its No row an input row, which
# reads `No` while the selection is elsewhere and nothing is typed (the director reader's reading of one).
PERMISSION_DRAWN = """────────────────────────────────────────────────────────────────────────────────
 Bash command

   pytest -q gateway/tests
   Run the fixture fleet's tests

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for pytest commands
   3. No

 Esc to cancel · Tab to amend
"""
NO_PLACEHOLDER = "No, and tell Claude what to do differently"
NO_ESC = "No, and tell Claude what to do differently (esc)"
REJECTED = ("The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file "
            "edit, the new_string was NOT written to the file). ")


def keys(cfg, title, *typed):
    """`typed` sent to the fixture session's pane by `tmux send-keys`, on the fleet's own server."""
    subprocess.run(["tmux", "send-keys", "-t", listed(cfg.state_dir, title)["tmux_session"], *typed],
                   env={**os.environ, **development_env(cfg)}, check=True, timeout=10)


def transcript_records(cfg, title):
    return [json.loads(line) for line in
            Path(listed(cfg.state_dir, title)["transcript_path"]).read_text().splitlines()]


def pending_tool_use_ids(cfg, title):
    """The ids of the transcript's tool_use calls that no tool_result answers, in order."""
    blocks = [block for record in transcript_records(cfg, title) if isinstance(record["message"]["content"], list)
              for block in record["message"]["content"]]
    answered = {block["tool_use_id"] for block in blocks if block["type"] == "tool_result"}
    return [block["id"] for block in blocks if block["type"] == "tool_use" and block["id"] not in answered]


def shown(cfg, title):
    """The session's row as the stand-in agent-deck shows it, its live state over fleet.json's."""
    out = run_fake_cli(cfg, ["session", "show", "--json", fleet.session_id(cfg, title)], stdin="")
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def last_response(cfg, title):
    out = run_fake_cli(cfg, ["session", "output", "--json", fleet.session_id(cfg, title)], stdin="")
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)["content"]


def until_idle(cfg, title):
    """Until the pane's answer is written: its live substate, which it writes after the transcript's records."""
    until_sync(lambda: talkback.read_live(cfg.state_dir, fleet.session_id(cfg, title)).get("substate")
               == "idle-at-empty-prompt")


def answer_menu(cfg):
    """The menu answered on its first row, Strict (Recommended), and the answer written."""
    keys(cfg, "dev-menu", "Enter")
    until_idle(cfg, "dev-menu")


@pytest.fixture
def fleet_up(tmp_path):
    """The fixture fleet up on a stub copy, on a tmux server of its own, and down again after the test: what a pane
    draws and writes needs no copy of the conductor's (the copy's own reading of the dialog is the hera test's,
    below, and the end-to-end module's)."""
    if shutil.which("tmux") is None:
        pytest.skip("tmux absent")
    if not (Path(__file__).resolve().parents[1] / ".venv/bin/python").exists():
        pytest.skip("the stand-in's wrapper runs the venv's interpreter")
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        yield cfg
    finally:
        fleet.down(cfg)
        assert not (cfg.state_dir / "fleet" / panes.ALWAYS_ALLOW_TRIPWIRE).exists()


def test_panes_imports_as_a_package_module():
    import agent_inbox.devfleet.panes  # noqa: F401  (its talkback import falls back only when run as a script)
    from agent_inbox.devfleet import fleet  # noqa: F401
    assert panes.talkback is talkback


def test_panes_runs_as_a_script_where_the_package_cannot_be_imported(tmp_path):
    # -E -S: no PYTHONPATH and no site directory, so that `agent_inbox` cannot be imported, and, as `up` runs it, the
    # script's own directory first on sys.path (which -I would drop), where it takes talkback from; it then refuses
    # its arguments, by its usage.
    out = subprocess.run([sys.executable, "-E", "-S", "-B", str(fleet.PANES)], cwd=tmp_path, capture_output=True,
                         text=True, timeout=30)
    assert out.returncode == 2
    # amended for Tasks 26 and 27 of the notifications plan: the usage names its programs from PROGRAMS, `form` and
    # then `menu-seven`; for the own-call session's program, `ask`; for the goal-draft session's, `goal`; and for
    # the limit-menu session's, `limit` (CC-131); and for the goal session's task-list review, `goal-tasks`, now
    # the last (CC-176's fixture)
    assert out.stderr.startswith("usage: panes.py menu|permission|permission-esc|prose|steward|form|menu-seven|ask|"
                                 "goal|limit|goal-tasks <state> <title>")


def test_the_permission_dialog_s_no_row_is_drawn_in_an_input_row_s_three_forms_and_the_esc_row_in_its_one():
    # The input row as the director's reader takes one (`discord_qna.permission_read`): `No` unselected and empty,
    # its label, ", " and its placeholder selected and empty, and `No, <draft>` with a draft, selected or not.
    assert panes.drawn(panes.PERMISSION, 1, "") == PERMISSION_DRAWN == panes.PERMISSION
    assert "\n   3. No\n" in panes.drawn(panes.PERMISSION, 2, "")
    assert f"\n ❯ 3. {NO_PLACEHOLDER}\n" in panes.drawn(panes.PERMISSION, 3, "")
    assert "\n ❯ 3. No, Run only the fleet's tests.\n" in panes.drawn(panes.PERMISSION, 3,
                                                                     "Run only the fleet's tests.")
    assert "\n   3. No, Run only\n" in panes.drawn(panes.PERMISSION, 1, "Run only")
    assert (panes.NO_LABEL, panes.NO_PLACEHOLDER, panes.NO_ESC) == ("No", NO_PLACEHOLDER, NO_ESC)
    assert (panes.input_row(panes.MENU), panes.input_row(panes.PERMISSION)) == (3, 3)
    # The other form: a No row that takes no text reads the same selected or not, whatever was typed.
    assert panes.PERMISSION_ESC == PERMISSION_DRAWN.replace("   3. No\n", f"   3. {NO_ESC}\n")
    assert panes.input_row(panes.PERMISSION_ESC) is None
    assert panes.drawn(panes.PERMISSION_ESC, 1, "typed") == panes.PERMISSION_ESC
    assert f"\n ❯ 3. {NO_ESC}\n" in panes.drawn(panes.PERMISSION_ESC, 3, "typed")
    assert panes.drawn(panes.MENU, 1, "") == MENU
    assert "\n❯ 3. Rename the columns only.\n" in panes.drawn(panes.MENU, 3, "Rename the columns only.")
    assert "\n  3. Rename\n" in panes.drawn(panes.MENU, 1, "Rename")  # the draft stays while the selection moves
    assert [fixture.drawn for fixture in fleet.FLEET] == [
        "Enter to select", panes.PROSE.split("\n")[-1], panes.STEWARD_LINE, "Do you want to proceed?",
        panes.POSITRON.split("\n")[-1]]  # amended for Task 12a of the dashboard plan: dev-positron


def test_the_keys_a_pane_reads_are_the_arrows_escape_and_each_character():
    assert list(panes.keys("\x1b[B\x1bOA\x1b\x1bx\x7f\r")) == ["Down", "Up", "Esc", "Esc", "x", "\x7f", "\r"]
    assert list(panes.keys("\x1b[1;5C\x1b")) == ["Esc"]  # another sequence read and dropped; a lone ESC is Escape
    assert list(panes.keys("a\x15b")) == ["a", panes.CLEAR, "b"] and panes.CLEAR == "\x15"  # C-u, as tmux sends it


def wrapped(draft, words=("lane",)):
    """A draft of `draft` characters, of words a space apart."""
    return (" ".join(words * draft))[:draft].rstrip()


@pytest.mark.parametrize("screen,column,head", [(panes.MENU, 5, "❯ 3. "), (panes.PERMISSION, 6, " ❯ 3. No, ")])
@pytest.mark.parametrize("length", [116, 300, 2000])
def test_a_long_draft_wraps_at_spaces_onto_lines_indented_to_its_row_s_label_column(screen, column, head, length):
    # As the director's reader joins a row's lines (`menu_read`, `permission_read`): every line indented at or beyond
    # the label's column belongs to the row, so a draft that the terminal wrapped at column 0 would read as another
    # menu. No line is wider than the pane.
    draft = wrapped(length)
    lines = panes.drawn(screen, 3, draft).split("\n")
    start = next(i for i, line in enumerate(lines) if line.startswith(head))
    end = next(i for i in range(start + 1, len(lines)) if not lines[i].startswith(" " * column))
    row = lines[start:end]
    assert len(row) > 1 and all(len(line) <= panes.PANE_WIDTH == 120 for line in lines)
    assert all(line[:column] == " " * column and line[column] != " " for line in row[1:])
    assert " ".join([row[0][len(head):], *(line.strip() for line in row[1:])]) == draft  # wrapped at spaces alone
    assert lines[:start] + lines[end:] == [line for line in panes.drawn(screen, 3, "x").split("\n")
                                           if not line.startswith(head)]  # and nothing else of the dialog moved
    assert fleet.PANE_SIZE == ("-x", "120", "-y", "40")


def test_a_word_wider_than_the_row_wraps_inside_itself_and_a_short_draft_stays_on_its_line():
    lines = panes.drawn(panes.MENU, 3, "x" * 300).split("\n")
    row = [line for line in lines if line.strip("❯ 3.x") == ""]
    assert "".join(line.strip("❯ 3.") for line in row).count("x") == 300 and max(map(len, lines)) == 120
    assert "\n❯ 3. " + "y" * 115 + "\n" in panes.drawn(panes.MENU, 3, "y" * 115)  # 120 columns: no wrap


def test_a_mangled_draft_is_drawn_altered_only_while_the_fleet_s_switch_is_there(tmp_path):
    shows = panes.mangled(tmp_path)
    assert (shows("Rename"), shows("")) == ("Rename", "")
    (tmp_path / "fleet").mkdir()
    (tmp_path / "fleet" / panes.MANGLE_DRAFTS).touch()
    assert (shows("Rename"), shows("")) == ("RRename", "") and panes.MANGLE_DRAFTS == "MANGLE-DRAFTS"
    fleet.write_fleet(dev(tmp_path))  # a fleet written anew has no switch left from the last
    assert not (tmp_path / "fleet" / panes.MANGLE_DRAFTS).exists() and shows("Rename") == "Rename"


def test_the_permission_fixture_s_transcript_ends_with_its_bash_call_pending(tmp_path):
    cfg = dev(tmp_path); fleet.write_fleet(cfg)
    row = listed(tmp_path, "dev-permission")
    assert (row["id"], row["substate"]) == ("de0e0004-1794100000", "interactive-menu")
    records = [json.loads(line) for line in Path(row["transcript_path"]).read_text().splitlines()]
    assert records[0]["message"]["content"] == "Run the fixture fleet's tests."
    text, call = records[1]["message"]["content"]
    assert text == {"type": "text", "text": panes.PERMISSION_PREAMBLE}
    assert records[1]["message"]["stop_reason"] == "tool_use"
    assert (call["type"], call["name"], call["input"]) == (
        "tool_use", "Bash", {"command": "pytest -q gateway/tests", "description": "Run the fixture fleet's tests"})


# The panes' own tests run on a stub copy and a tmux server of their own, with no conductor (`fleet_up`).

def test_type_something_takes_a_draft_and_closes_the_menu(fleet_up):
    cfg = fleet_up
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    keys(cfg, "dev-menu", "Down", "Down"); keys(cfg, "dev-menu", "-l", "Wrong")
    until_sync(lambda: "❯ 3. Wrong" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "Escape")  # Esc clears the draft
    until_sync(lambda: "❯ 3. Type something." in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "-l", "Wrong again"); keys(cfg, "dev-menu", "Up")
    until_sync(lambda: "  3. Wrong again" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "C-u")  # and so does C-u, the router's key, whatever row is selected
    until_sync(lambda: "  3. Type something." in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "Down")
    until_sync(lambda: "❯ 3. Type something." in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "-l", "Rename the columns only.x"); keys(cfg, "dev-menu", "BSpace")
    until_sync(lambda: "❯ 3. Rename the columns only.\n" in fleet.capture(cfg, "dev-menu"))
    assert "❯ 3. Rename the columns only." in fleet.capture(cfg, "dev-menu")
    keys(cfg, "dev-menu", "Enter")
    until_idle(cfg, "dev-menu")
    last = transcript_records(cfg, "dev-menu")[-2:]
    assert ('"Which policy should be used for this evaluation?"="Rename the columns only."'
            in last[0]["message"]["content"][0]["content"])
    assert last[0]["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "content": (
        'User has answered your questions: "Which policy should be used for this evaluation?"="Rename the columns '
        'only.". You can now continue with the user\'s answers in mind.')}]
    assert last[1]["message"]["content"] == [
        {"type": "text", "text": "Using Rename the columns only. for the evaluation."}]
    assert last[1]["message"]["stop_reason"] == "end_turn" and last[1]["parentUuid"] == last[0]["uuid"]
    assert shown(cfg, "dev-menu")["substate"] == "idle-at-empty-prompt"
    assert last_response(cfg, "dev-menu") == "Using Rename the columns only. for the evaluation."
    assert pending_tool_use_ids(cfg, "dev-menu") == []
    until_sync(lambda: "⏺ Using Rename the columns only. for the evaluation." in fleet.capture(cfg, "dev-menu"))


def test_a_long_draft_is_drawn_wrapped_in_the_pane_and_a_mangled_one_altered_until_c_u_clears_it(fleet_up):
    cfg = fleet_up
    draft = wrapped(300, ("Rename", "the", "columns", "only"))
    keys(cfg, "dev-menu", "Down", "Down"); keys(cfg, "dev-menu", "-l", draft)
    until_sync(lambda: draft[-20:] in fleet.capture(cfg, "dev-menu"))
    pane = fleet.capture(cfg, "dev-menu")
    assert all(line in pane.split("\n") for line in panes.drawn(panes.MENU, 3, draft).split("\n") if line.strip())
    keys(cfg, "dev-menu", "C-u")
    until_sync(lambda: "❯ 3. Type something." in fleet.capture(cfg, "dev-menu"))
    (cfg.state_dir / "fleet" / panes.MANGLE_DRAFTS).touch()  # each draft drawn with its first character twice
    keys(cfg, "dev-menu", "-l", "Rename")
    until_sync(lambda: "❯ 3. RRename" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "C-u")
    until_sync(lambda: "❯ 3. Type something." in fleet.capture(cfg, "dev-menu"))
    assert pending_tool_use_ids(cfg, "dev-menu") != []  # nothing was entered


def test_chat_about_this_ends_its_turn_with_a_question(fleet_up):
    cfg = fleet_up
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    keys(cfg, "dev-menu", "Down", "Down", "Down")
    until_sync(lambda: "❯ 4. Chat about this" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "Enter")
    until_idle(cfg, "dev-menu")
    result, said = transcript_records(cfg, "dev-menu")[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "content": (
        "The user wants to clarify these questions. This means they may have additional information, context or "
        "questions for you. Take their response into account and then reformulate the questions if appropriate. Start "
        "by asking them what they would like to clarify.")}]
    assert said["message"]["content"] == [{"type": "text", "text": "What would you like to clarify about the policy?"}]
    assert said["message"]["stop_reason"] == "end_turn"
    assert last_response(cfg, "dev-menu") == "What would you like to clarify about the policy?"
    assert shown(cfg, "dev-menu")["substate"] == "idle-at-empty-prompt"
    until_sync(lambda: "⏺ What would you like to clarify about the policy?" in fleet.capture(cfg, "dev-menu"))


def copy_permission_controls(cfg, text):
    """How many controls the approved copy's own `discord_qna.claude_permission_controls` reads on `text`, None when it
    reads no dialog, run as the launcher runs the copy (`-I -B`, its directory first), so that no bytecode is left."""
    with closing(open_store(cfg.store_path)) as db:
        copy = current(db, cfg)
    script = ("import json, sys; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import discord_qna; "
              "frame = discord_qna.claude_permission_controls(sys.stdin.read()); "
              "print(json.dumps(None if frame is None else len(frame[2])))")
    out = subprocess.run([str(cfg.conductor_python), "-I", "-B", "-c", script, str(copy.dir / "director")],
                         input=text, capture_output=True, text=True, timeout=30, check=True)
    return json.loads(out.stdout)


@pytest.mark.hera
def test_the_conductor_s_own_copy_reads_the_permission_dialog_as_drawn(tmp_path):
    cfg = conductor_head_config(tmp_path)
    try:
        fleet.up(cfg)
        pane = fleet.capture(cfg, "dev-permission")
        assert all(line.rstrip() in pane for line in PERMISSION_DRAWN.splitlines())
        with closing(open_store(cfg.store_path)) as db:
            r8 = copycaps.of(db).r8
        # three controls when the copy carries R8 (J7's parse); else, as at 38a1822, which takes exactly two, none
        assert copy_permission_controls(cfg, pane) == (3 if r8 else None)
    finally:
        fleet.down(cfg)


def test_the_permission_dialog_answers_a_plain_no_and_never_allows_always(fleet_up):
    cfg = fleet_up
    pane = fleet.capture(cfg, "dev-permission")
    assert all(line.rstrip() in pane for line in PERMISSION_DRAWN.splitlines())
    (asked,) = pending_tool_use_ids(cfg, "dev-permission")
    keys(cfg, "dev-permission", "Down", "Down")
    until_sync(lambda: f"❯ 3. {NO_PLACEHOLDER}\n" in fleet.capture(cfg, "dev-permission"))  # the input row, selected
    keys(cfg, "dev-permission", "Enter")
    until_idle(cfg, "dev-permission")
    records = transcript_records(cfg, "dev-permission")
    result, interrupted = records[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "is_error": True,
                                             "content": REJECTED + "STOP what you are doing and wait for the user "
                                                                   "to tell you how to proceed."}]
    assert (interrupted["type"], interrupted["parentUuid"]) == ("user", result["uuid"])
    assert interrupted["message"]["content"] == [{"type": "text", "text": "[Request interrupted by user for tool use]"}]
    assert [record["type"] for record in records] == ["user", "assistant", "user", "user"]  # no assistant turn
    assert shown(cfg, "dev-permission")["substate"] == "idle-at-empty-prompt"
    assert last_response(cfg, "dev-permission") == panes.PERMISSION_PREAMBLE
    until_sync(lambda: "Do you want to proceed?" not in fleet.capture(cfg, "dev-permission"))
    assert not (cfg.state_dir / "fleet" / panes.ALWAYS_ALLOW_TRIPWIRE).exists()


def test_no_with_a_draft_tells_claude_what_to_do(fleet_up):
    cfg = fleet_up
    (asked,) = pending_tool_use_ids(cfg, "dev-permission")
    keys(cfg, "dev-permission", "Down", "Down"); keys(cfg, "dev-permission", "-l", "Wrong")
    until_sync(lambda: "❯ 3. No, Wrong\n" in fleet.capture(cfg, "dev-permission"))
    keys(cfg, "dev-permission", "C-u")  # the router's key clears the draft, and the row reads its placeholder again
    until_sync(lambda: f"❯ 3. {NO_PLACEHOLDER}\n" in fleet.capture(cfg, "dev-permission"))
    keys(cfg, "dev-permission", "-l", "Run only the fleet's tests.")
    until_sync(lambda: "❯ 3. No, Run only the fleet's tests." in fleet.capture(cfg, "dev-permission"))
    keys(cfg, "dev-permission", "Enter")
    until_idle(cfg, "dev-permission")
    result, said = transcript_records(cfg, "dev-permission")[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "is_error": True, "content":
                                             REJECTED + "To tell you how to proceed, the user said:\n"
                                                        "Run only the fleet's tests."}]
    assert said["message"]["content"] == [{"type": "text", "text": "Understood: Run only the fleet's tests."}]
    assert said["message"]["stop_reason"] == "end_turn"
    assert last_response(cfg, "dev-permission") == "Understood: Run only the fleet's tests."
    assert not (cfg.state_dir / "fleet" / panes.ALWAYS_ALLOW_TRIPWIRE).exists()


def test_yes_on_the_permission_dialog_runs_the_tests(fleet_up):
    cfg = fleet_up
    (asked,) = pending_tool_use_ids(cfg, "dev-permission")
    keys(cfg, "dev-permission", "Enter")
    until_idle(cfg, "dev-permission")
    result, said = transcript_records(cfg, "dev-permission")[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "content": "5 passed"}]
    assert said["message"]["content"] == [{"type": "text", "text": "The fixture tests pass."}]
    assert said["message"]["stop_reason"] == "end_turn" and pending_tool_use_ids(cfg, "dev-permission") == []
    until_sync(lambda: "⏺ The fixture tests pass." in fleet.capture(cfg, "dev-permission"))


def test_dev_fleet_menu_rearms_a_fresh_menu(fleet_up):
    cfg = fleet_up
    first = pending_tool_use_ids(cfg, "dev-menu"); answer_menu(cfg)
    assert main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "menu", "dev-menu"]) == 0
    assert pending_tool_use_ids(cfg, "dev-menu") not in ([], first)
    assert "Enter to select" in fleet.capture(cfg, "dev-menu")
    (again,) = pending_tool_use_ids(cfg, "dev-menu")
    request, record = transcript_records(cfg, "dev-menu")[-2:]
    # the fresh menu is a turn of its own: the fixture's request again, as a prompt, and the call that answers it
    assert (request["type"], request["message"]["content"]) == ("user", fleet.FLEET[0].request)
    assert record["parentUuid"] == request["uuid"]
    call = record["message"]
    assert (call["stop_reason"], call["content"][0]["name"], call["content"][0]["input"]) == (
        "tool_use", "AskUserQuestion", fleet.FLEET[0].ask)
    assert shown(cfg, "dev-menu")["substate"] == "interactive-menu"
    keys(cfg, "dev-menu", "Down", "Enter")  # the fresh menu answers its own call
    until_idle(cfg, "dev-menu")
    assert transcript_records(cfg, "dev-menu")[-2]["message"]["content"][0]["tool_use_id"] == again
    assert last_response(cfg, "dev-menu") == "Using Permissive for the evaluation."
    # the permission dialog, answered Yes, opens again on a Bash call of its own
    keys(cfg, "dev-permission", "Enter")
    until_idle(cfg, "dev-permission")
    assert main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "menu", "dev-permission"]) == 0
    (bash,) = pending_tool_use_ids(cfg, "dev-permission")
    call = transcript_records(cfg, "dev-permission")[-1]["message"]["content"][0]
    assert (call["id"], call["name"], call["input"]["command"]) == (bash, "Bash", "pytest -q gateway/tests")
    assert "Do you want to proceed?" in fleet.capture(cfg, "dev-permission")
    assert shown(cfg, "dev-permission")["substate"] == "interactive-menu"
    # a session that asks nothing is refused, and so is a call still open
    assert main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "menu", "dev-prose"]) == 1
    assert main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "menu", "dev-permission"]) == 1
    assert pending_tool_use_ids(cfg, "dev-permission") == [bash]


def test_dev_fleet_menu_esc_opens_the_dialog_whose_no_row_takes_no_text(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "menu"]
    keys(cfg, "dev-permission", "Enter")  # Yes
    until_idle(cfg, "dev-permission")
    capsys.readouterr()
    # a form the session has none of is refused, and nothing is written
    kept = transcript_records(cfg, "dev-menu")
    assert main([*argv, "dev-menu", "--esc"]) == 1 and "dev-menu has no form esc" in capsys.readouterr().err
    assert transcript_records(cfg, "dev-menu") == kept
    assert main([*argv, "dev-permission", "--esc"]) == 0
    assert capsys.readouterr().out == "dev-permission: a fresh menu is open\n"
    (asked,) = pending_tool_use_ids(cfg, "dev-permission")
    pane = fleet.capture(cfg, "dev-permission")
    assert all(line.rstrip() in pane for line in panes.PERMISSION_ESC.splitlines())
    keys(cfg, "dev-permission", "Down", "Down"); keys(cfg, "dev-permission", "-l", "typed")
    until_sync(lambda: f"❯ 3. {NO_ESC}\n" in fleet.capture(cfg, "dev-permission"))  # the same selected: no draft
    time.sleep(0.3)
    assert "typed" not in fleet.capture(cfg, "dev-permission")
    keys(cfg, "dev-permission", "Enter")
    until_idle(cfg, "dev-permission")
    result = transcript_records(cfg, "dev-permission")[-2]["message"]["content"]
    assert result == [{"type": "tool_result", "tool_use_id": asked, "is_error": True,
                       "content": REJECTED + panes.REJECTED_STOP}]  # a plain No
    # and without the flag the dialog's own form, the input row, opens again
    assert main([*argv, "dev-permission"]) == 0
    pane = fleet.capture(cfg, "dev-permission")
    assert all(line.rstrip() in pane for line in PERMISSION_DRAWN.splitlines())


# Task 26 of the notifications plan: dev-menu's two-question form (`dev-fleet menu dev-menu --form`), one
# AskUserQuestion call drawn as Claude's multi-question dialog, a tab for each question and then the review.

from agent_inbox.shape.cards import join_claude, pane_context

# Claude's characters, by their escapes: the box's bar, a tab not yet answered and one answered, Submit's tick, the two
# arrows, the review's dot, the footer's dot, the two arrows of the menu's footer and the mark of what the agent said.
BAR, TODO, DONE, TICK, LEFT, RIGHT, DOT, MID, UP, DOWN, SAID = (
    "\u2502", "\u2610", "\u2612", "\u2714", "\u2190", "\u2192", "\u25cf", "\u00b7", "\u2191", "\u2193", "\u23fa")
SHORT_RULE = "\u2500" * 22                                  # the rule above Chat about this, as MENU has it
FORM_TAB_1 = (f"{SAID} Two questions before the evaluation runs.\n{panes.RULE}\n"
              f"{LEFT}  {TODO} Lanes  {TODO} Records  {TICK} Submit  {RIGHT}\n\n"
              f"{BAR} Which lanes should the evaluation cover?\n\n"
              f"{panes.MARKER} 1. All lanes (Recommended)\n     Every lane of the fixture store.\n"
              "  2. Changed lanes only\n     The lanes changed since the last run.\n"
              f"  3. Type something.\n{SHORT_RULE}\n  4. Chat about this\n"
              f"Enter to select {MID} Tab/Arrow keys to navigate {MID} Esc to cancel\n")
FORM_REVIEW = (f"{SAID} Two questions before the evaluation runs.\n{panes.RULE}\n"
               f"{LEFT}  {DONE} Lanes  {DONE} Records  {TICK} Submit  {RIGHT}\n\nReview your answers\n\n"
               f" {BAR} {DOT} Which lanes should the evaluation cover?\n   {RIGHT} Changed lanes only\n"
               f" {BAR} {DOT} Which records should the evaluation keep?\n   {RIGHT} Every record (Recommended)\n\n"
               "Ready to submit your answers?\n\n"
               f"{panes.MARKER} 1. Submit answers\n  2. Cancel\n\n\n{panes.RULE}\n")
FORM_ANSWERED = ('User has answered your questions: "Which lanes should the evaluation cover?"="Changed lanes only", '
                 '"Which records should the evaluation keep?"="Every record (Recommended)". You can now continue with '
                 "the user's answers in mind.")
FORM_REPLY = "Using Changed lanes only and Every record (Recommended) for the evaluation."
MENU_ARGV = ["dev-fleet", "menu"]


def form_step(cfg):
    return talkback.read_live(cfg.state_dir, MENU_ID).get("step")


def menu_asks(cfg):
    """What the scanner's stand-in would offer the copy as dev-menu's question now."""
    return next(asked["question"] for asked in fleet.questions(cfg) if asked["where"] == "local/dev-menu")


def drawn_in(cfg, screen):
    pane = fleet.capture(cfg, "dev-menu")
    return all(line.rstrip() in pane for line in screen.splitlines())


def test_a_forms_tab_and_its_review_are_drawn_in_claudes_layout():
    assert panes.form_tab(0, ()) == FORM_TAB_1
    second = panes.form_tab(1, ("Changed lanes only",))
    assert f"{LEFT}  {DONE} Lanes  {TODO} Records  {TICK} Submit  {RIGHT}" in second.split("\n")
    assert f"{BAR} Which records should the evaluation keep?" in second.split("\n")
    assert panes.labels(second) == {1: "Every record (Recommended)", 2: "Failures only", 3: "No records",
                                    4: "Type something.", 5: "Chat about this"} and panes.input_row(second) == 4
    review = panes.form_review(("Changed lanes only", "Every record (Recommended)"))
    assert review == FORM_REVIEW
    assert panes.labels(review) == {1: "Submit answers", 2: "Cancel"} and panes.input_row(review) is None
    # the gateway cuts each one's context as it cuts a real form's: what the agent said, without the tabs and the rule
    assert pane_context(FORM_TAB_1) == pane_context(FORM_REVIEW) == f"{SAID} Two questions before the evaluation runs."
    assert [panes.asked("form", step) for step in (None, 1, 2, 3, 9)] == [
        "Which lanes should the evaluation cover?", "Which lanes should the evaluation cover?",
        "Which records should the evaluation keep?", "Ready to submit your answers?",
        "Which lanes should the evaluation cover?"]
    assert panes.asked(None, 2) == panes.MENU_QUESTION and "step" in talkback.LIVE_KEYS


def test_the_forms_call_is_one_call_of_two_questions_which_the_gateways_join_places():
    menu = fleet._fixture("dev-menu")
    name, ask = fleet._call(menu, "form")
    assert name == "AskUserQuestion" and ask == fleet._FORM_ASK == {"questions": [
        {"question": "Which lanes should the evaluation cover?", "header": "Lanes", "multiSelect": False, "options": [
            {"label": "All lanes (Recommended)", "description": "Every lane of the fixture store."},
            {"label": "Changed lanes only", "description": "The lanes changed since the last run."}]},
        {"question": "Which records should the evaluation keep?", "header": "Records", "multiSelect": False,
         "options": [{"label": "Every record (Recommended)", "description": "One record for each lane."},
                     {"label": "Failures only", "description": "The failed lanes' records."},
                     {"label": "No records", "description": "The summary line alone."}]}]}
    assert fleet._call(menu) == ("AskUserQuestion", menu.ask) and fleet.FORMS["menu"]["form"] == "form"
    assert fleet.FORMS["permission"] == {"esc": "permission-esc"}
    pending = {"pending_questions": [{"tool_use_id": "toolu_form", "questions": ask["questions"]}]}
    tab = join_claude({"question": "Which records should the evaluation keep?", "options": {
        str(n): label for n, label in panes.labels(panes.form_tab(1, ("x",))).items()}}, pending)
    assert (tab.ok, tab.question_index, tab.steps, tab.labels, tab.recommended) == (
        True, 1, 3, ("Every record", "Failures only", "No records"), 0)
    review = join_claude({"question": "Ready to submit your answers?",
                          "options": {"1": "Submit answers", "2": "Cancel"}}, pending, review=True)
    assert (review.ok, review.question_index, review.steps, review.tool_use_id) == (True, 2, 3, "toolu_form")


def test_dev_fleet_menu_form_opens_a_form_whose_pane_walks_its_tabs_to_the_review_and_submits(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), *MENU_ARGV]
    answer_menu(cfg)
    kept = transcript_records(cfg, "dev-permission")
    capsys.readouterr()
    assert main([*argv, "dev-permission", "--form"]) == 1
    assert "dev-permission has no form form" in capsys.readouterr().err
    assert main([*argv, "dev-menu", "--form", "--esc"]) == 1
    assert "dev-fleet menu takes one form at most" in capsys.readouterr().err
    assert pending_tool_use_ids(cfg, "dev-menu") == [] and transcript_records(cfg, "dev-permission") == kept
    assert main([*argv, "dev-menu", "--form"]) == 0 and capsys.readouterr().out == "dev-menu: a fresh menu is open\n"
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    said, call = transcript_records(cfg, "dev-menu")[-1]["message"]["content"]
    assert said == {"type": "text", "text": panes.FORM_PREAMBLE}
    assert (call["id"], call["name"], call["input"]) == (asked, "AskUserQuestion", fleet._FORM_ASK)
    assert drawn_in(cfg, FORM_TAB_1)
    assert (talkback.read_live(cfg.state_dir, MENU_ID)["form"], form_step(cfg)) == ("form", 1)
    assert menu_asks(cfg) == "Which lanes should the evaluation cover?"
    keys(cfg, "dev-menu", "Down", "Enter")                  # the first tab's second option
    until_sync(lambda: form_step(cfg) == 2 and "Which records" in fleet.capture(cfg, "dev-menu"))
    assert f"{DONE} Lanes  {TODO} Records" in fleet.capture(cfg, "dev-menu")
    assert menu_asks(cfg) == "Which records should the evaluation keep?"
    assert pending_tool_use_ids(cfg, "dev-menu") == [asked]  # a tab answers nothing of the call
    keys(cfg, "dev-menu", "Enter")                          # the second tab's first
    until_sync(lambda: form_step(cfg) == 3 and "Review your answers" in fleet.capture(cfg, "dev-menu"))
    assert drawn_in(cfg, FORM_REVIEW) and "Enter to select" not in fleet.capture(cfg, "dev-menu")
    assert menu_asks(cfg) == "Ready to submit your answers?"
    assert shown(cfg, "dev-menu")["substate"] == "interactive-menu"
    keys(cfg, "dev-menu", "Enter")                          # Submit answers
    until_idle(cfg, "dev-menu")
    result, reply = transcript_records(cfg, "dev-menu")[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "content": FORM_ANSWERED}]
    assert reply["message"]["content"] == [{"type": "text", "text": FORM_REPLY}]
    assert pending_tool_use_ids(cfg, "dev-menu") == [] and last_response(cfg, "dev-menu") == FORM_REPLY
    until_sync(lambda: f"{SAID} {FORM_REPLY}" in fleet.capture(cfg, "dev-menu"))


def test_a_forms_tab_takes_a_draft_its_review_can_be_cancelled_and_a_pane_started_again_begins_at_its_first_tab(
        fleet_up):
    cfg = fleet_up
    answer_menu(cfg)
    fleet.rearm_menu(cfg, "dev-menu", form="form")
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    keys(cfg, "dev-menu", "Enter")
    until_sync(lambda: form_step(cfg) == 2)
    kill_session(cfg, "dev-menu")
    fleet.up(cfg)                                           # the pane gone and started again, its call still open
    assert form_step(cfg) == 1 and drawn_in(cfg, FORM_TAB_1)
    keys(cfg, "dev-menu", "Enter")
    until_sync(lambda: form_step(cfg) == 2)
    keys(cfg, "dev-menu", "Down", "Down", "Down", "Enter")  # Type something. with no draft is not taken
    keys(cfg, "dev-menu", "-l", "Only the first ten")
    until_sync(lambda: f"{panes.MARKER} 4. Only the first ten" in fleet.capture(cfg, "dev-menu"))
    assert form_step(cfg) == 2
    keys(cfg, "dev-menu", "Enter")
    until_sync(lambda: form_step(cfg) == 3)
    until_sync(lambda: f"{RIGHT} Only the first ten" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "Down", "Enter")                  # Cancel
    until_idle(cfg, "dev-menu")
    assert transcript_records(cfg, "dev-menu")[-2]["message"]["content"] == [
        {"type": "tool_result", "tool_use_id": asked, "is_error": True, "content": REJECTED + panes.REJECTED_STOP}]
    assert pending_tool_use_ids(cfg, "dev-menu") == []


def test_chat_about_this_on_a_forms_tab_answers_the_whole_call_and_claude_asks_what(fleet_up):
    # beyond the brief's four: its Interfaces give the tab's Chat about this the menu's result and a reply of the form's
    cfg = fleet_up
    answer_menu(cfg)
    fleet.rearm_menu(cfg, "dev-menu", form="form")
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    keys(cfg, "dev-menu", "Enter")
    until_sync(lambda: form_step(cfg) == 2 and "Which records" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "Down", "Down", "Down", "Down", "Enter")  # the second tab's row 5, Chat about this
    until_idle(cfg, "dev-menu")
    result, reply = transcript_records(cfg, "dev-menu")[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked,
                                             "content": panes.MENU_CLARIFY}]
    assert reply["message"]["content"] == [
        {"type": "text", "text": "What would you like to clarify about the evaluation?"}]
    assert pending_tool_use_ids(cfg, "dev-menu") == [] and last_response(cfg, "dev-menu") == panes.FORM_CLARIFY_REPLY


def copy_parse(cfg, text, question):
    """What the approved copy's own `discord_qna.parse` makes of `text` under `question`: its question, its options,
    keyed as JSON keys them, its selection and whether it is a confirmation; None where it reads no dialog. Run as
    the launcher runs the copy (`-I -B`, its directory first), so that no bytecode is left."""
    with closing(open_store(cfg.store_path)) as db:
        copy = current(db, cfg)
    script = ("import json, sys; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import discord_qna; "
              "given = json.load(sys.stdin); read = discord_qna.parse(given['text'], given['question']); "
              "print(json.dumps(read and {'question': read['question'], 'options': read['options'], "
              "'selected': read['selected'], 'confirmation': bool(read.get('confirmation'))}))")
    out = subprocess.run([str(cfg.conductor_python), "-I", "-B", "-c", script, str(copy.dir / "director")],
                         input=json.dumps({"text": text, "question": question}), capture_output=True, text=True,
                         timeout=30, check=True)
    return json.loads(out.stdout)


@pytest.mark.hera
def test_the_conductors_own_copy_reads_the_forms_tab_and_its_review_as_drawn(tmp_path):
    cfg = conductor_head_config(tmp_path)                   # no fleet: the copy reads the screens as text
    assert copy_parse(cfg, FORM_TAB_1, "Which lanes should the evaluation cover?") == {
        "question": "Which lanes should the evaluation cover?", "selected": 1, "confirmation": False,
        "options": {"1": "All lanes (Recommended)", "2": "Changed lanes only", "3": "Type something.",
                    "4": "Chat about this"}}
    assert copy_parse(cfg, FORM_REVIEW, "") == {
        "question": "Ready to submit your answers?", "selected": 1, "confirmation": True,
        "options": {"1": "Submit answers", "2": "Cancel"}}
    moved = FORM_REVIEW.replace(f"{panes.MARKER} 1.", "  1.").replace("  2. Cancel", f"{panes.MARKER} 2. Cancel")
    assert copy_parse(cfg, moved, "")["selected"] == 2
    assert copy_parse(cfg, FORM_REVIEW.replace(f"{DONE} Records", f"{TODO} Records"), "") is None   # as the director's


# Task 27 of the notifications plan: dev-menu's menu of seven options (`dev-fleet menu dev-menu --seven`), one
# AskUserQuestion call that names the seven, drawn in MENU's layout with Claude's own two rows after them.

SEVEN_LABELS = ["Ingest (Recommended)", "Parse", "Index", "Rank", "Render", "Export", "Archive"]
SEVEN_DRAWN = (f"{SAID} Seven lanes are ready, and one runs first.\n {TODO} Lane\n"
               f"{BAR} Which lane should the evaluation run first?\n\n"
               f"{panes.MARKER} 1. Ingest (Recommended)\n     Read the fixture store.\n"
               "  2. Parse\n     Split the records.\n  3. Index\n     Build the lane index.\n"
               "  4. Rank\n     Order the lanes.\n  5. Render\n     Draw the report.\n"
               "  6. Export\n     Write the report out.\n  7. Archive\n     Keep the run's files.\n"
               f"  8. Type something.\n{SHORT_RULE}\n  9. Chat about this\n"
               f"Enter to select {MID} {UP}/{DOWN} to navigate {MID} Esc to cancel\n")
SEVEN_ANSWERED = ('User has answered your questions: "Which lane should the evaluation run first?"="Export". You can '
                  "now continue with the user's answers in mind.")


def test_the_seven_option_menu_is_claudes_layout_with_seven_rows_and_one_call_names_them_all():
    assert panes.MENU_SEVEN == SEVEN_DRAWN
    assert panes.labels(SEVEN_DRAWN) == {**dict(enumerate(SEVEN_LABELS, 1)), 8: "Type something.", 9: "Chat about this"}
    assert panes.input_row(SEVEN_DRAWN) == 8 and panes.input_row(MENU) == panes.MENU_DRAFT_ROW == 3
    assert panes.asked("seven", None) == panes.asked("seven", 2) == "Which lane should the evaluation run first?"
    name, ask = fleet._call(fleet._fixture("dev-menu"), "seven")
    (question,) = ask["questions"]
    assert name == "AskUserQuestion" and ask == fleet._SEVEN_ASK and fleet.FORMS["menu"] == {
        "form": "form", "seven": "menu-seven"}
    assert (question["question"], question["header"], question["multiSelect"]) == (
        "Which lane should the evaluation run first?", "Lane", False)
    assert [o["label"] for o in question["options"]] == SEVEN_LABELS
    assert question["options"][5] == {"label": "Export", "description": "Write the report out."}
    # Claude's own tool takes four options at most: the join does not count them, and serves all seven
    joined = join_claude({"question": question["question"],
                          "options": {str(n): label for n, label in panes.labels(SEVEN_DRAWN).items()}},
                         {"pending_questions": [{"tool_use_id": "toolu_seven", "questions": ask["questions"]}]})
    assert (joined.ok, joined.steps, joined.recommended) == (True, None, 0)
    assert joined.labels == ("Ingest", "Parse", "Index", "Rank", "Render", "Export", "Archive")
    assert pane_context(SEVEN_DRAWN) == f"{SAID} Seven lanes are ready, and one runs first."


def test_dev_fleet_menu_seven_opens_the_menu_and_its_sixth_row_answers_it(fleet_up, capsys):
    cfg = fleet_up
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), *MENU_ARGV]
    answer_menu(cfg)
    capsys.readouterr()
    assert main([*argv, "dev-menu", "--seven", "--form"]) == 1
    assert "--esc, --form, --seven" in capsys.readouterr().err
    assert main([*argv, "dev-menu", "--seven"]) == 0
    (asked,) = pending_tool_use_ids(cfg, "dev-menu")
    said, call = transcript_records(cfg, "dev-menu")[-1]["message"]["content"]
    assert said == {"type": "text", "text": panes.SEVEN_PREAMBLE} and call["input"] == fleet._SEVEN_ASK
    assert drawn_in(cfg, SEVEN_DRAWN) and menu_asks(cfg) == "Which lane should the evaluation run first?"
    assert talkback.read_live(cfg.state_dir, MENU_ID)["form"] == "seven"
    keys(cfg, "dev-menu", "Down", "Down", "Down", "Down", "Down")
    until_sync(lambda: f"{panes.MARKER} 6. Export" in fleet.capture(cfg, "dev-menu"))
    keys(cfg, "dev-menu", "Enter")
    until_idle(cfg, "dev-menu")
    result, reply = transcript_records(cfg, "dev-menu")[-2:]
    assert result["message"]["content"] == [{"type": "tool_result", "tool_use_id": asked, "content": SEVEN_ANSWERED}]
    assert reply["message"]["content"] == [{"type": "text", "text": "Using Export for the evaluation."}]
    assert main([*argv, "dev-menu"]) == 0 and drawn_in(cfg, MENU)       # and without a flag, its own menu again
    assert talkback.read_live(cfg.state_dir, MENU_ID)["form"] is None


def test_the_seven_option_menu_takes_its_text_row_and_its_chat_row_from_the_screen(fleet_up):
    # beyond the brief's three: its Interfaces give the menu of a screen that screen's own two rows, where MENU's are
    # rows 3 and 4, which on the seven are options
    cfg = fleet_up
    answer_menu(cfg)

    def answered(*typed):
        """The seven opened, `typed` sent to its pane, each a `tmux send-keys` call's arguments, the screen awaited
        between them, and what its call was answered with: the result's content and Claude's reply."""
        fleet.rearm_menu(cfg, "dev-menu", form="seven")
        (asked,) = pending_tool_use_ids(cfg, "dev-menu")
        for sent, shows in typed:
            keys(cfg, "dev-menu", *sent)
            until_sync(lambda: shows in fleet.capture(cfg, "dev-menu"))
        keys(cfg, "dev-menu", "Enter")
        until_idle(cfg, "dev-menu")
        result, reply = transcript_records(cfg, "dev-menu")[-2:]
        (block,) = result["message"]["content"]
        assert block["tool_use_id"] == asked and pending_tool_use_ids(cfg, "dev-menu") == []
        return block["content"], reply["message"]["content"][0]["text"]

    def chose(label):
        return (f'User has answered your questions: "Which lane should the evaluation run first?"="{label}". You can '
                "now continue with the user's answers in mind.", f"Using {label} for the evaluation.")

    assert answered((["Down", "Down"], f"{panes.MARKER} 3. Index")) == chose("Index")      # no draft is asked of row 3
    assert answered((["Down", "Down", "Down"], f"{panes.MARKER} 4. Rank")) == chose("Rank")   # and row 4 is no chat
    # row 8, Type something., with no draft is not taken, and with one answers with the draft
    assert answered(([*["Down"] * 7, "Enter"], f"{panes.MARKER} 8. Type something."),
                    (["-l", "The ninth lane"], f"{panes.MARKER} 8. The ninth lane")) == chose("The ninth lane")
    assert answered((["Down"] * 8, f"{panes.MARKER} 9. Chat about this")) == (
        panes.MENU_CLARIFY, panes.MENU_CLARIFY_REPLY)


@pytest.mark.hera
def test_the_conductors_own_copy_reads_all_nine_rows_of_the_seven_option_menu(tmp_path):
    cfg = conductor_head_config(tmp_path)
    assert copy_parse(cfg, SEVEN_DRAWN, "Which lane should the evaluation run first?") == {
        "question": "Which lane should the evaluation run first?", "selected": 1, "confirmation": False,
        "options": {**{str(n): label for n, label in enumerate(SEVEN_LABELS, 1)}, "8": "Type something.",
                    "9": "Chat about this"}}


# `up` on a fleet that is up: it waits only for the panes it started, starts a lacking pane over what its files say,
# and refuses a fleet that an earlier build left running.

from agent_inbox.engine import _noted_clean
from agent_inbox.health import _scanner
from agent_inbox.readers.scanstate import StateView

def kill_session(cfg, title):
    subprocess.run(["tmux", "kill-session", "-t", listed(cfg.state_dir, title)["tmux_session"]],
                   env={**os.environ, **development_env(cfg)}, check=True, timeout=10)


def test_up_on_a_fleet_whose_menu_was_answered_returns_at_once_and_starts_a_lacking_pane_as_a_composer(fleet_up):
    cfg = fleet_up
    answer_menu(cfg)  # its pane is a composer now, and draws no menu
    # `up` returns: a wait for a menu that will not be drawn again raises once DRAWN_WITHIN_S has passed
    assert fleet.up(cfg)["sessions"] == 5  # amended for Task 12a of the dashboard plan: five panes, here and below
    records = transcript_records(cfg, "dev-menu")
    # a pane that is gone, started over an answered call and a live state that says idle: a composer below the
    # session's last response, which asks nothing and takes no Enter for an answer
    kill_session(cfg, "dev-menu")
    assert fleet.status(cfg)["titles"] == ["dev-prose", "conductor-dev-steward", "dev-permission", "dev-positron"]
    assert fleet.up(cfg)["sessions"] == 5
    pane = fleet.capture(cfg, "dev-menu")
    assert "⏺ Using Strict (Recommended) for the evaluation." in pane and "Enter to select" not in pane
    assert [entry["where"] for entry in fleet.questions(cfg)] == ["local/dev-prose", "local/dev-permission",
                                                                  "local/dev-stalled"]  # and the stall, last
    keys(cfg, "dev-menu", "Enter")
    time.sleep(0.3)
    assert transcript_records(cfg, "dev-menu") == records and fleet.status(cfg)["sessions"] == 5
    # one whose call is still open draws its dialog again, over the same call
    (asked,) = pending_tool_use_ids(cfg, "dev-permission")
    kill_session(cfg, "dev-permission")
    assert fleet.up(cfg)["sessions"] == 5 and panes.PERMISSION_QUESTION in fleet.capture(cfg, "dev-permission")
    assert pending_tool_use_ids(cfg, "dev-permission") == [asked]
    # and a session that has been written to, below what it last said
    out = run_fake_cli(cfg, ["session", "send", "--json", "--no-tag", "--message-file", "-", "--", PROSE_ID],
                       stdin="Append speed most.")
    assert out.returncode == 0
    kill_session(cfg, "dev-prose")
    assert fleet.up(cfg)["sessions"] == 5
    assert "⏺ Append speed it is" in fleet.capture(cfg, "dev-prose")


def test_up_starts_a_lacking_dialog_pane_in_the_form_its_open_call_was_opened_in(fleet_up):
    # the two forms of the dialog read as different dialogs to the router, so a pane that is gone while its `(esc)`
    # dialog is open comes back as that dialog, over the same call: the one the registered row and John's card show
    cfg = fleet_up
    keys(cfg, "dev-permission", "Enter")  # Yes
    until_idle(cfg, "dev-permission")
    fleet.rearm_menu(cfg, "dev-permission", form="esc")
    (asked,) = pending_tool_use_ids(cfg, "dev-permission")
    kill_session(cfg, "dev-permission")
    assert fleet.up(cfg)["sessions"] == 5  # amended for Task 12a of the dashboard plan: five panes, here and below
    pane = fleet.capture(cfg, "dev-permission")
    assert all(line.rstrip() in pane for line in panes.PERMISSION_ESC.splitlines())
    assert pending_tool_use_ids(cfg, "dev-permission") == [asked]
    # and one opened again in the fixture's own form, the input row, comes back in that
    keys(cfg, "dev-permission", "Enter")
    until_idle(cfg, "dev-permission")
    fleet.rearm_menu(cfg, "dev-permission")
    kill_session(cfg, "dev-permission")
    assert fleet.up(cfg)["sessions"] == 5
    pane = fleet.capture(cfg, "dev-permission")
    assert all(line.rstrip() in pane for line in PERMISSION_DRAWN.splitlines())
    # a form that the fixture has none of, as a live state written by hand might name, is the fixture's own
    talkback.write_live(cfg.state_dir, fleet.session_id(cfg, "dev-permission"), form="esc")
    talkback.write_live(cfg.state_dir, fleet.session_id(cfg, "dev-menu"), substate="interactive-menu", form="esc")
    assert fleet._open_form(cfg, fleet._fixture("dev-permission")) == "esc"
    assert fleet._open_form(cfg, fleet._fixture("dev-menu")) is None


def test_the_switch_fails_one_send_into_a_real_pane_and_the_next_is_typed(fleet_up):
    # On the fleet's own tmux server: the failed send leaves the pane and the transcript as they were, and the
    # send after it is typed and answered as any is.
    cfg = fleet_up
    transcript = Path(listed(cfg.state_dir, "dev-prose")["transcript_path"])
    kept, pane = transcript.read_bytes(), fleet.capture(cfg, "dev-prose")
    fleet.fail_next_send(cfg, "dev-prose")
    failed = run_fake_cli(cfg, [*PROSE_SEND, PROSE_ID], stdin="Append speed most.")
    assert (failed.returncode, failed.stdout) == (1, "") and fleet.send_failure_armed(cfg, "dev-prose") is False
    assert transcript.read_bytes() == kept and fleet.capture(cfg, "dev-prose") == pane
    sent = run_fake_cli(cfg, [*PROSE_SEND, PROSE_ID], stdin="Append speed most.")
    assert sent.returncode == 0 and json.loads(sent.stdout)["delivery"] == "submitted"
    until_sync(lambda: "> Append speed most." in fleet.capture(cfg, "dev-prose"))
    assert fleet.capture(cfg, "dev-prose").count("> Append speed most.") == 1


@needs_tmux
def test_up_refuses_a_fleet_that_runs_over_files_this_build_did_not_write(tmp_path):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        path = tmp_path / "fleet/fleet.json"
        written = path.read_text()
        earlier = json.loads(written)
        earlier["sessions"] = [row for row in earlier["sessions"] if row["title"] != "dev-permission"]
        path.write_text(json.dumps(earlier))  # as a fleet from before dev-permission lists its sessions
        with pytest.raises(fleet.FleetError, match="earlier build.*dev-fleet down, then dev-fleet up"):
            fleet.up(cfg)
        assert json.loads(path.read_text()) == earlier and fleet.status(cfg)["sessions"] == 5  # nothing touched
        # Task 12a of the dashboard plan: or one from before the fleet had a remote, whose fleet.json holds no `remotes`
        before_remotes = {key: value for key, value in json.loads(written).items() if key != "remotes"}
        path.write_text(json.dumps(before_remotes))
        with pytest.raises(fleet.FleetError, match="earlier build.*dev-fleet down, then dev-fleet up"):
            fleet.up(cfg)
        assert json.loads(path.read_text()) == before_remotes
        # M8 of the dashboard's whole-branch review: or one from before the fleet had its topics, with no `mail`
        before_mail = {key: value for key, value in json.loads(written).items() if key != "mail"}
        path.write_text(json.dumps(before_mail))
        with pytest.raises(fleet.FleetError, match="earlier build.*dev-fleet down, then dev-fleet up"):
            fleet.up(cfg)
        assert json.loads(path.read_text()) == before_mail
        path.write_text(written)
        shutil.rmtree(tmp_path / "fleet/live")  # or one from before the sessions talked back
        with pytest.raises(fleet.FleetError, match="earlier build"):
            fleet.up(cfg)
        fleet.down(cfg)
        assert fleet.up(cfg)["sessions"] == 5 and (tmp_path / "fleet/live").is_dir()  # down, then up: written again
    finally:
        fleet.down(cfg)


@needs_tmux
def test_a_scan_is_refused_while_any_session_of_the_fleet_is_down(tmp_path):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        kill_session(cfg, "dev-prose")
        with pytest.raises(fleet.FleetError, match="the fixture fleet is not up: run dev-fleet up first"):
            fleet.scan(cfg)
        assert not (cfg.router_copy_dir / STUB_COMMIT / "registered.jsonl").exists()  # nothing offered to the copy
        # amended for Task 12a of the dashboard plan: the seeded state and no pass, five panes, and the stall's None
        assert set(json.loads((data_dir(cfg) / "state.json").read_text())) == {"session_limit_continue_jobs",
                                                                               "progress_watch"}
        assert fleet.up(cfg)["sessions"] == 5
        assert fleet.scan(cfg) == [ROUTER_ID, None, None, None]  # the recovery it names
    finally:
        fleet.down(cfg)


@needs_tmux
def test_a_pass_in_which_nothing_asks_still_names_every_session_for_the_health_and_the_clean_passes(tmp_path):
    # What the gateway reads a pass's `session_ids` for, in development as in production: the hosts a pass listed
    # (C10.1's `scanner.hosts_ok`), and each location it read cleanly with no question there (`engine._noted_clean`),
    # by which a prose question asked again in the same words is known for a new one.
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        # amended for Task 12a of the dashboard plan: the pass names the nineteen unarchived sessions of hera's, and
        # with the three askers answered the stall alone is asked, a page that is no question
        wheres = unarchived(tmp_path)
        assert len(wheres) == 19 and list(wheres)[:5] == [
            "local/dev-menu", "local/dev-prose", "local/conductor-dev-steward", "local/dev-permission",
            "local/dev-positron"]
        for session_id in (MENU_ID, PERMISSION_ID):
            talkback.write_live(tmp_path, session_id, substate="idle-at-empty-prompt")
        talkback.write_live(tmp_path, PROSE_ID, response=scripted_reply("dev-prose", 0))
        assert fleet.questions(cfg) == [{"where": "local/dev-stalled", "session": listed(tmp_path, "dev-stalled"),
                                         "text": "", "question": "", "kind": "stall"}]
        assert fleet.scan(cfg) == [None]
        result = parse_view(json.loads((data_dir(cfg) / "state.json").read_text()), 0, cfg.tz).pass_result
        assert [(page.where, page.kind, page.question_id, page.session_id) for page in result.pages] == [
            ("local/dev-stalled", "stall", None, "de0e001b-1794100000")]
        assert result.session_ids == wheres
        scanner = _scanner(StateView(0, result, {}, {}), time.time())
        assert (scanner["hosts_ok"], scanner["hosts_failed"], scanner["last_pass_ok"]) == (["hera"], [], True)
        assert _noted_clean({}, result) == dict.fromkeys(wheres, result.started_at)
    finally:
        fleet.down(cfg)


# Task 13: the scanner's and the worker's stand-ins, `dev-scan` and `dev-tick`, run by the fleet's own loop, `dev-fleet
# run`, every 60 s and every 5 s (C8.7); and the dev-fleet commands that drive them.

from tests.test_e2e import begun  # the catalog read, the startup and one tick, as a serving gateway begins

NEW_COMMANDS = (["scan"], ["worker"], ["run"], ["bind", "dev-prose"], ["reset"])
# What the loop says of a pass that failed, before the error's own words (Task 6 of the parity plan).
GOES_ON = "dev-fleet run: a pass failed and the loop goes on: "


def test_dev_fleet_commands_refuse_production(tmp_path, capsys):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    (tmp_path / "fleet").mkdir()
    (tmp_path / "fleet/keep").write_text("kept")  # what a reset would remove: it refuses before it deletes
    for sub in NEW_COMMANDS:
        assert main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", *sub]) == 1
        assert capsys.readouterr().err.strip() == "the fixture fleet is the development gateway's: run it with --env dev"
    assert sorted(path.name for path in tmp_path.iterdir()) == ["fleet", "gateway.toml"]
    assert (tmp_path / "fleet/keep").read_text() == "kept"


def test_the_dev_fleet_commands_that_run_the_copy_refuse_until_one_is_approved(tmp_path, capsys, monkeypatch):
    dev(tmp_path)
    # Amended for Task 6 of the parity plan: the loop goes on past a failed pass, so `dev-fleet run` refuses by its
    # fifth in a row, the scan and four ticks, and it is given no wait between its ticks here: the first four are
    # said as passes the loop goes on past, and the fifth is the refusal that ends it.
    monkeypatch.setattr(fleet, "run", functools.partial(fleet.run, tick_s=0.0))
    for sub in NEW_COMMANDS:
        assert main(["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", *sub]) == 1
        err = capsys.readouterr().err
        assert "approve-router" in err
        if sub == ["run"]:
            assert [line.startswith(GOES_ON) for line in err.splitlines()] == [True] * 4 + [False]
    assert not (tmp_path / "fleet").exists()


def test_run_scans_at_once_then_every_scan_s_and_ticks_every_tick_s_between(tmp_path, monkeypatch):
    # On a clock of the test's own, which only the loop's waits move, so that the schedule is read exactly and no
    # load on the host changes it: a scan at once and every 60 s, a tick every 5 s, the scan first when both are due.
    cfg = dev(tmp_path)
    now, calls, waits = [1000.0], [], []
    def wait(seconds):
        waits.append(seconds)
        now[0] += seconds
    monkeypatch.setattr(fleet, "scan", lambda got: calls.append(("scan", now[0] - 1000.0, got)) or [])
    monkeypatch.setattr(fleet, "tick", lambda got: calls.append(("tick", now[0] - 1000.0, got)))
    fleet.run(cfg, scan_s=60.0, tick_s=5.0, passes=3, clock=lambda: now[0], sleep=wait)
    assert [(kind, at) for kind, at, _ in calls] == [
        ("scan", 0.0), *(("tick", 5.0 * n) for n in range(12)), ("scan", 60.0),
        *(("tick", 5.0 * n) for n in range(12, 24)), ("scan", 120.0)]  # ends on its third pass, before that tick
    assert waits == [5.0] * 24 and {got for _, _, got in calls} == {cfg}


def test_run_s_own_clock_and_wait_are_the_system_s(tmp_path, monkeypatch):
    cfg = dev(tmp_path)
    calls = []
    monkeypatch.setattr(fleet, "scan", lambda got: calls.append("scan") or [])
    monkeypatch.setattr(fleet, "tick", lambda got: calls.append("tick"))
    fleet.run(cfg, scan_s=0.05, tick_s=0.01, passes=2)  # in real time: the order alone, whatever the host's load
    assert calls[0] == "scan" and calls[1] == "tick" and calls[-1] == "scan" and calls.count("scan") == 2


# Task 6 of the parity plan: the loop outlives a pass that fails, a scan's or a tick's, and says so; five failed passes
# in a row end it by the last one's error, and a pass that succeeds begins the count again. It took the place of
# `test_run_ends_on_a_scan_that_fails`, which held the rule before it: the first failed pass ended the loop.


def test_the_loop_goes_on_past_a_failed_pass_and_says_so(tmp_path, monkeypatch, capsys):
    # A first scan that fails and the tick at 10 s that fails, on a clock of the test's own: each is said once, in the
    # error's own words, the tick of the failed scan's turn is still made, and the schedule is what it was. The scan
    # that failed is none of the `passes`: the loop ends on its second scan that was made, the third it began.
    cfg = dev(tmp_path)
    now, calls, waits, lines = [1000.0], [], [], []
    def wait(seconds):
        waits.append(seconds)
        now[0] += seconds
    def scans(got):
        calls.append(("scan", now[0] - 1000.0))
        if now[0] == 1000.0:
            raise fleet.FleetError("the approved copy's dev-scan failed (exit 1)")
        return []
    def ticks(got):
        calls.append(("tick", now[0] - 1000.0))
        if now[0] == 1010.0:
            raise fleet.FleetError("the approved copy's dev-tick failed (timed out)")
    monkeypatch.setattr(fleet, "scan", scans)
    monkeypatch.setattr(fleet, "tick", ticks)
    fleet.run(cfg, scan_s=60.0, tick_s=5.0, passes=2, clock=lambda: now[0], sleep=wait, said=lines.append)
    assert lines == [GOES_ON + "the approved copy's dev-scan failed (exit 1)",
                     GOES_ON + "the approved copy's dev-tick failed (timed out)"]
    assert calls == [("scan", 0.0), *(("tick", 5.0 * n) for n in range(12)), ("scan", 60.0),
                     *(("tick", 5.0 * n) for n in range(12, 24)), ("scan", 120.0)]
    assert waits == [5.0] * 24 and capsys.readouterr().err == ""
    # Told nowhere else, the loop says it on stderr, a line for each.
    now[0], failed = 1000.0, []
    def once(got):
        failed.append(got)
        if len(failed) == 1:
            raise fleet.FleetError("the fixture fleet is not up: run dev-fleet up first")
        return []
    monkeypatch.setattr(fleet, "scan", once)
    monkeypatch.setattr(fleet, "tick", lambda got: None)
    fleet.run(cfg, scan_s=60.0, tick_s=5.0, passes=1, clock=lambda: now[0], sleep=wait)
    assert capsys.readouterr().err == GOES_ON + "the fixture fleet is not up: run dev-fleet up first\n"


def test_five_failed_passes_in_a_row_end_the_loop(tmp_path, monkeypatch):
    cfg = dev(tmp_path)
    assert fleet.FAILED_PASSES_MOST == 5
    now, waits, lines, made = [1000.0], [], [], []
    def wait(seconds):
        waits.append(seconds)
        now[0] += seconds
    def fails(kind):
        def one(got):
            made.append(kind)
            raise fleet.FleetError(f"{kind} failed, pass {len(made)}")
        return one
    monkeypatch.setattr(fleet, "scan", fails("dev-scan"))
    monkeypatch.setattr(fleet, "tick", fails("dev-tick"))
    with pytest.raises(fleet.FleetError) as ended:
        fleet.run(cfg, scan_s=60.0, tick_s=5.0, clock=lambda: now[0], sleep=wait, said=lines.append)
    # The scan and the tick of the first turn, then a tick every 5 s: the fifth failure in a row is the loop's end,
    # raised as it stands and not said as one the loop goes on past.
    assert str(ended.value) == "dev-tick failed, pass 5" and made == ["dev-scan", *["dev-tick"] * 4]
    assert lines == [GOES_ON + "dev-scan failed, pass 1", *(GOES_ON + f"dev-tick failed, pass {n}" for n in (2, 3, 4))]
    assert waits == [5.0] * 3
    # A pass that succeeds begins the count again: four ticks that fail, one that is made, four more that fail, and
    # the loop runs on to its second scan.
    now[0], ticked = 1000.0, []
    del waits[:], lines[:]
    def ticks(got):
        ticked.append(now[0] - 1000.0)
        if len(ticked) % 5:
            raise fleet.FleetError(f"dev-tick failed at {now[0] - 1000.0:g} s")
    monkeypatch.setattr(fleet, "scan", lambda got: [])
    monkeypatch.setattr(fleet, "tick", ticks)
    fleet.run(cfg, scan_s=60.0, tick_s=5.0, passes=2, clock=lambda: now[0], sleep=wait, said=lines.append)
    assert ticked == [5.0 * n for n in range(12)] and waits == [5.0] * 12
    assert lines == [GOES_ON + f"dev-tick failed at {5 * n} s" for n in range(12) if (n + 1) % 5]


def test_dev_fleet_run_stops_on_ctrl_c(tmp_path, monkeypatch, capsys):
    dev(tmp_path)
    ran = []
    def interrupted(cfg, **kwargs):
        ran.append(kwargs)
        raise KeyboardInterrupt
    monkeypatch.setattr(fleet, "run", interrupted)
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "run"]) == 0
    assert ran == [{}] and capsys.readouterr().err == ""  # the loop's own every 60 s and every 5 s


@needs_tmux
def test_questions_are_the_menus_open_and_the_prose_response_that_asks(tmp_path):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        asked = fleet.questions(cfg)
        assert [(entry["where"], entry["session"], entry["question"], entry["kind"]) for entry in asked] == [
            ("local/dev-menu", listed(tmp_path, "dev-menu"), panes.MENU_QUESTION, "question"),
            ("local/dev-prose", listed(tmp_path, "dev-prose"), panes.PROSE.split("\n")[-1], "question"),
            ("local/dev-permission", listed(tmp_path, "dev-permission"), panes.PERMISSION_QUESTION, "question"),
            # amended for Task 12a of the dashboard plan: the stall of dev-stalled ends every list of them
            ("local/dev-stalled", listed(tmp_path, "dev-stalled"), "", "stall")]
        assert "Enter to select" in asked[0]["text"] and panes.PERMISSION_QUESTION in asked[2]["text"]
        # a menu answered asks nothing, and a prose session asks only while its live response ends with a question
        talkback.write_live(tmp_path, MENU_ID, substate="idle-at-empty-prompt")
        talkback.write_live(tmp_path, PROSE_ID, response=scripted_reply("dev-prose", 0))
        assert [entry["where"] for entry in fleet.questions(cfg)] == ["local/dev-permission", "local/dev-stalled"]
        talkback.write_live(tmp_path, PROSE_ID, response=scripted_reply("dev-prose", 1))
        talkback.write_live(tmp_path, PERMISSION_ID, substate="idle-at-empty-prompt")
        assert [(entry["where"], entry["question"]) for entry in fleet.questions(cfg)] == [
            ("local/dev-prose", "The flush on stop is in. Should the buffer also flush every five seconds, or only on "
                                "stop?"),
            ("local/dev-stalled", "")]
    finally:
        fleet.down(cfg)


@needs_tmux
@needs_venv
def test_the_dev_fleet_commands_scan_tick_bind_and_reset_through_the_copy(tmp_path, capsys):
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    copy = cfg.router_copy_dir / STUB_COMMIT
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet"]
    try:
        assert main([*argv, "scan"]) == 1 and "dev-fleet up" in capsys.readouterr().err  # the fleet is not up
        fleet.up(cfg)
        capsys.readouterr()
        # amended for Task 12a of the dashboard plan: the stall's None, last; five panes; and the seeded state
        assert fleet.scan(cfg) == [ROUTER_ID, None, None, None]
        assert main([*argv, "scan"]) == 0 and json.loads(capsys.readouterr().out) == [ROUTER_ID, None, None, None]
        assert main([*argv, "worker"]) == 0 and capsys.readouterr().out == ""
        fleet.tick(cfg)
        assert (copy / "ticks").read_text() == "tick\n" * 2
        assert main([*argv, "bind", "dev-prose"]) == 0 and capsys.readouterr().out == f"{DISCUSSION_ID}\n"
        assert main([*argv, "bind", "dev-nothing"]) == 1 and "no fixture session dev-nothing" in capsys.readouterr().err
        # reset: the server killed, the fleet's files and stores gone, and the fleet up again, as new
        talkback.write_live(tmp_path, MENU_ID, substate="idle-at-empty-prompt")
        stamp = (tmp_path / "fleet/fleet.json").read_bytes()
        time.sleep(1.1)  # a second on, so that the fleet written again is told from the one it replaced
        assert main([*argv, "reset"]) == 0
        assert json.loads(capsys.readouterr().out)["sessions"] == 5
        assert set(json.loads((data_dir(cfg) / "state.json").read_text())) == {"session_limit_continue_jobs",
                                                                               "progress_watch"}  # and no pass
        assert (tmp_path / "fleet/fleet.json").read_bytes() != stamp and talkback.read_live(tmp_path, MENU_ID) == {}
        with closing(sqlite3.connect(data_dir(cfg) / "direct-threads.sqlite3")) as db:
            assert db.execute("SELECT COUNT(*) FROM discussions").fetchone() == (0,)
        assert "Enter to select" in fleet.capture(cfg, "dev-menu")
    finally:
        fleet.down(cfg)


@pytest.mark.hera
def test_one_run_pass_pages_the_fleet_and_keeps_the_scanner_fresh(tmp_path):
    cfg = conductor_head_config(tmp_path)
    ctx = None
    try:
        fleet.up(cfg); fleet.run(cfg, scan_s=0.1, tick_s=0.05, passes=2)
        ctx = build_context(cfg); run(begun(ctx))
        assert any(i.startswith("qna:") for i in open_ids(ctx)) and f"chat:{PROSE_ID}" in open_ids(ctx)
        assert not any(i.startswith("pipe:scanner-silent") for i in open_ids(ctx))
        nothing_posted(cfg)  # the copy's scan and tick left nothing bound for Discord
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


# Nothing of the gateway's keeps the development fleet off Discord: the approved copy's own rules do, and the
# end-to-end tests check its stores for it after each path (`helpers.nothing_posted`). The check itself, on stores of
# the test's own: it trips on each of the three things a copy that posted would leave.

from tests.helpers import make_discussion_db, make_router_db, nothing_posted


@pytest.mark.parametrize("left,says", [
    (None, None),
    ("a published question", "published a question"),
    ("a queued post", "queued a post"),
    ("a discussion with a thread", "has a thread")])
def test_the_discord_tripwire_trips_on_a_published_question_a_queued_post_and_a_thread(tmp_path, left, says):
    cfg = dev(tmp_path)
    fleet.write_fleet(cfg)
    director = data_dir(cfg)
    make_router_db(director / "discord-qna.sqlite3", [router_row()])  # a question registered, and never published
    bound = {"id": DISCUSSION_ID, "location": "local/dev-prose", "identity": {"session": PROSE_ID}, "state": "active",
             "thread": "1444000000000000001" if left == "a discussion with a thread" else None}
    make_discussion_db(director / "direct-threads.sqlite3", [bound], [])  # as dev-bind leaves one: no thread
    if left == "a published question":
        with closing(sqlite3.connect(director / "discord-qna.sqlite3")) as db, db:
            db.execute("INSERT INTO messages VALUES ('1444000000000000002', ?, '1444000000000000003')",
                       (router_row()["id"],))
    if left == "a queued post":
        with closing(sqlite3.connect(director / "direct-threads.sqlite3")) as db, db:
            db.execute("INSERT INTO posts VALUES ('outcome:x', '1444000000000000003', 'text', 'new', NULL, 0, NULL)")
    if says is None:
        nothing_posted(cfg)
    else:
        with pytest.raises(AssertionError, match=says):
            nothing_posted(cfg)


# Task 12a of the dashboard plan: the fleet's sessions and files reach every status word (C4.6): a fifth pane,
# dev-positron; the fixtures that are listed and run no pane; a remote, dev-remote, with two; two stewards, one live
# and one quiet and paused; the stall of dev-stalled; and the limit job and the progress entry seeded into state.json.
# None of these needs tmux.

from agent_inbox.devfleet import fixture_steward
from agent_inbox.devfleet.fixture_steward import respond
from agent_inbox.engine import Engine
from agent_inbox.readers.catalog import Background, parse_time
from agent_inbox.readers.questionrecords import failure
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from agent_inbox.readers.stewards import Member, read_digest, stale
from agent_inbox.shape.fleet import Around, doing_line, stalled, word_of
from tests.helpers import dev_state

WORDS = {  # title: (status, reason code, doing), by its row alone
    "dev-menu": ("needs_you", "menu_open", None), "dev-permission": ("needs_you", "menu_open", None),
    "dev-prose": ("idle", "at_prompt", None), "conductor-dev-steward": ("idle", "at_prompt", None),
    "dev-positron": ("idle", "at_prompt", None), "dev-idle": ("idle", "at_prompt", None),
    "dev-running": ("working", "turn_running", None),
    "dev-workflow": ("working", "background_workflow", "workflow: ledger-check · 3/5 · 6m12s"),
    "dev-doorbell": ("idle", "at_prompt_shell", "background shell"),
    "dev-limited": ("limited", "usage_limit", None), "dev-auth": ("error", "auth_failed", None),
    "dev-exited": ("error", "process_exited", None), "dev-stopped": ("stopped", "stopped", None),
    "dev-queued": ("stopped", "queued", None), "dev-hooklag": ("working", "turn_running", None),
    "dev-stalled": ("working", "turn_running", None),                 # Stale once a pass lists its stall (J92)
    "conductor-dev-director": ("idle", "at_prompt", None), "conductor-dev-ops": ("idle", "at_prompt", None),
    "conductor-dev-quiet-steward": ("idle", "at_prompt", None),       # Paused by its files (below)
    "dev-remote-workflow": ("working", "background_workflow", "workflow ledger-check 3/5 · 6m12s"),
    "dev-remote-shell": ("idle", "at_prompt_shell", "background shell")}


def fleet_doc(cfg):
    return json.loads((cfg.state_dir / "fleet" / "fleet.json").read_text())


def test_every_fixture_is_written_as_a_row_the_catalog_parses_and_reads_its_word(tmp_path):
    cfg = dev_state(tmp_path); doc = fleet_doc(cfg); (remote,) = doc["remotes"]
    hera = [parse_session(row, "hera", None) for row in doc["sessions"]]
    there = [parse_session(row, "dev-remote", "dev-remote") for row in remote["sessions"]]
    every = {s.title: s for s in (*hera, *there)}
    assert (remote["name"], remote["reachable"], doc["conductors_enabled"]) == ("dev-remote", True, True)
    assert [c["name"] for c in doc["conductors"]] == ["director", "dev-steward", "dev-quiet-steward", "dev-ops"]
    assert [s.title for s in hera[:5]] == [f.title for f in fleet.FLEET] and len(hera) == 20 and len(there) == 2
    assert {t: (*word_of(s, Around(), "UTC")[:2], doing_line(s)) for t, s in every.items() if not s.archived} == WORDS
    assert [t for t, s in every.items() if s.archived] == ["dev-archived"]
    assert word_of(every["dev-exited"], Around(), "UTC")[2] == "process exited with code 137"
    assert is_positron(every["dev-positron"], "hera", ()) and every["conductor-dev-director"].tool == "codex"
    assert all(s.background is None and s.conductor_name is None for s in there)
    assert every["dev-doorbell"].background == Background("bash", None, None, None, None, None, "transcript")
    paneless = [*doc["sessions"][5:], *remote["sessions"]]             # a listed session has no pane and no transcript
    assert not any({"tmux_session", "transcript_path", "claude_session_id"} & set(row) for row in paneless)
    assert set(doc["outputs"]) == {s.id for s in every.values()}
    assert all(set(out) == {"content", "timestamp"} and parse_time(out["timestamp"]) is not None
               for out in doc["outputs"].values())
    assert doc["outputs"][every["dev-positron"].id]["content"] == panes.POSITRON
    assert doc["outputs"][every["dev-idle"].id]["content"] == "dev-idle: nothing new since the fleet was written."
    assert fleet.session_id(cfg, "dev-remote-shell") == "de0e0021-1794100000"


def test_the_fixtures_are_the_table_s_and_each_conductor_names_its_own_session(tmp_path):
    cfg = dev_state(tmp_path); doc = fleet_doc(cfg); (remote,) = doc["remotes"]
    rows = {row["title"]: row for row in (*doc["sessions"], *remote["sessions"])}
    # the ids, `de0e00NN-1794100000`, by the table's NN
    assert {title: row["id"][6:8] for title, row in rows.items()} == {
        "dev-menu": "01", "dev-prose": "02", "conductor-dev-steward": "03", "dev-permission": "04",
        "dev-positron": "05", "dev-idle": "10", "dev-running": "11", "dev-workflow": "12", "dev-doorbell": "13",
        "dev-limited": "14", "dev-auth": "15", "dev-exited": "16", "dev-stopped": "17", "dev-queued": "18",
        "dev-archived": "19", "dev-hooklag": "1a", "dev-stalled": "1b", "conductor-dev-director": "1c",
        "conductor-dev-ops": "1d", "conductor-dev-quiet-steward": "1e", "dev-remote-workflow": "20",
        "dev-remote-shell": "21"}
    assert all(row["id"] == f"de0e00{row['id'][6:8]}-1794100000" for row in rows.values())
    assert [s.title for s in fleet.LISTED] == list(rows)[5:20] and [s.title for s in fleet.REMOTE_LISTED] == list(rows)[20:]
    assert (fleet.REMOTE, fleet.QUIET, fleet.DIRECTOR, fleet.OPS) == ("dev-remote", "dev-quiet-steward", "director",
                                                                      "dev-ops")
    # a key a fixture has no value for is left out of its row; what it has is written as agent-deck lists it
    assert rows["dev-workflow"]["substate_detail"] == "workflow ledger-check 3/5 · 6m12s"
    assert rows["dev-workflow"]["background_work"] == {"kind": "workflow", "task": "ledger-check", "step": 3, "steps": 5,
                                                       "elapsed": "6m12s", "source": "pane"}
    doorbell = "bash agent-mail watch dev-doorbell --doorbell --parent 4242"
    assert rows["dev-doorbell"]["substate_detail"] == doorbell
    assert rows["dev-doorbell"]["background_work"] == {"kind": "bash", "task": doorbell, "source": "transcript"}
    assert (rows["dev-exited"]["exit_code"], rows["dev-archived"]["archived"]) == (137, True)
    assert set(rows["dev-stopped"]) == set(rows["dev-queued"]) == {"id", "title", "group", "tool", "status",
                                                                  "last_activity_at"}
    assert set(rows["dev-idle"]) == set(rows["dev-stopped"]) | {"substate"}
    assert [title for title, row in rows.items() if "archived" in row] == ["dev-archived"]
    assert [title for title, row in rows.items() if "exit_code" in row] == ["dev-exited"]
    assert {title: row["group"] for title, row in rows.items() if row["group"] != "dev-fleet"} == {
        "dev-positron": "Positron", "conductor-dev-steward": "conductor", "conductor-dev-director": "conductor",
        "conductor-dev-ops": "conductor", "conductor-dev-quiet-steward": "conductor"}
    assert {title: row["conductor_name"] for title, row in rows.items() if "conductor_name" in row} == {
        "conductor-dev-steward": "dev-steward", "conductor-dev-director": "director", "conductor-dev-ops": "dev-ops",
        "conductor-dev-quiet-steward": "dev-quiet-steward"}
    assert not any({"background_work", "conductor_name"} & set(row) for row in remote["sessions"])
    # each conductor as `conductor status --json` gives one, with its own session's id and title
    assert [(c["name"], c["session_id"], c["session_title"], c["running"]) for c in doc["conductors"]] == [
        (name, rows[title]["id"], title, True) for name, title in (
            ("director", "conductor-dev-director"), ("dev-steward", "conductor-dev-steward"),
            ("dev-quiet-steward", "conductor-dev-quiet-steward"), ("dev-ops", "conductor-dev-ops"))]
    assert len({frozenset(c) for c in doc["conductors"]}) == 1  # the same keys, each
    # every output's time is the fleet's writing, as its rows' `last_activity_at` gives it
    (written,) = {row["last_activity_at"] for row in rows.values()}
    assert written.endswith("Z") and {out["timestamp"] for out in doc["outputs"].values()} == {written}
    assert doc["outputs"][MENU_ID]["content"] == panes.MENU_PREAMBLE
    assert doc["outputs"][rows["dev-remote-shell"]["id"]]["content"] == (
        "dev-remote-shell: nothing new since the fleet was written.")
    # a lookup by title takes any session of hera's or the remote's, and no other
    assert fleet.session_id(cfg, "dev-stalled") == "de0e001b-1794100000" and fleet.session_id(cfg, "dev-menu") == MENU_ID
    with pytest.raises(fleet.FleetError, match="the fixture fleet lists no dev-nothing"):
        fleet.session_id(cfg, "dev-nothing")


def test_a_listed_session_has_no_transcript_no_live_state_and_no_pane_of_its_own(tmp_path):
    cfg = dev_state(tmp_path)
    assert len(list((tmp_path / "fleet/transcripts").iterdir())) == 5 and list((tmp_path / "fleet/live").iterdir()) == []
    assert sorted(path.name for path in stewards_dir(cfg).iterdir()) == ["dev-quiet-steward", "dev-steward"]
    assert [fixture.title for fixture in fleet.FLEET] == ["dev-menu", "dev-prose", "conductor-dev-steward",
                                                          "dev-permission", "dev-positron"]
    positron = fleet.FLEET[4]
    assert (positron.pane, positron.group, positron.response, positron.ask) == ("prose", "Positron", panes.POSITRON, None)
    assert positron.id == POSITRON_ID == "de0e0005-1794100000"
    assert panes.POSITRON == "The fixture evaluation passed on every lane.\n\nNothing waits on you."
    with pytest.raises(fleet.FleetError, match="no fixture session dev-idle"):  # a pane is a FLEET fixture's alone
        fleet.capture(cfg, "dev-idle")


def test_the_two_stewards_files_read_as_one_live_and_one_stale_and_paused(tmp_path):
    cfg = dev_state(tmp_path); files = StewardReader(stewards_dir(cfg)).scan(); now = time.time()
    live, quiet = files["dev-steward"], files["dev-quiet-steward"]
    assert [(d.n, d.who_kind) for d in live.decisions] == [(1, "worker"), (2, "default")]
    assert read_digest(live.dir).text.startswith("# ") and live.members == (Member("dev-worker", "hera", "claude"),)
    assert live.purpose.startswith("Keep the fixture fleet's pins agreed") and not stale(live.status, now)
    assert (quiet.channel, quiet.status.doorbell, len(quiet.members)) == ("dev-quiet", "missing", 1) and quiet.ledger is not None
    assert stale(quiet.status, now) and quiet.state.paused_since is not None and live.state.paused_since is None


def test_the_stewards_files_are_stamped_from_the_fleet_s_writing(tmp_path):
    now = 1794090010.0  # 2026-11-07T22:20:10Z
    live, quiet = fleet._steward_files(now), fleet._quiet_steward_files(now)
    # amended for phase 2D, Task 4: both lines are stamped the topic's first second, `topic_since`, so that they stay
    # the topic's own beside the record (C8.5, C8.11); and a file's directory is made before the file (`questions/`)
    assert live["DECISIONS.md"] == (
        "D-1 20261107T222010Z - - adopt the fixture fleet's lock file | by: dev-worker, asserted | post: - | mail: -\n"
        "D-2 20261107T222010Z - - keep the pins weekly | by: steward default | post: - | mail: -\n")
    assert json.loads(live["steward-state.json"]) == {"next_q": 2, "text_version": 3, "topic_since": "20261107T222010Z"}
    heading, blank, *lines = live["DIGEST.md"].splitlines()
    assert heading.startswith("# ") and blank == "" and len(lines) == 3 and all(lines)  # a heading and three lines
    assert sorted(quiet) == ["CLAUDE.md", "DECISIONS.md", "LEDGER.md", "STATUS", "TOPIC.md", "steward-state.json"]
    assert quiet["STATUS"] == ("20261107T192010Z tick=15 open=0 active=0 waiting-john=0 last-post=20261107T192010Z "
                               "doorbell=missing\n")
    assert json.loads(quiet["steward-state.json"]) == {"next_q": 1, "text_version": 1, "paused": "20261107T212010Z"}
    assert "Text version: 1\n" in quiet["CLAUDE.md"] and quiet["DECISIONS.md"] == ""
    assert quiet["TOPIC.md"].startswith("# +dev-quiet\n") and "\n## Purpose\n" in quiet["TOPIC.md"]
    for name, files in (("dev-steward", live), ("dev-quiet-steward", quiet)):
        (tmp_path / name).mkdir()
        for file, text in files.items():
            (tmp_path / name / file).parent.mkdir(exist_ok=True)
            (tmp_path / name / file).write_text(text)
    read = StewardReader(tmp_path).scan()
    quiet_read = read["dev-quiet-steward"]
    assert ready(quiet_read.state) and quiet_read.state.paused_since == now - 3600
    assert quiet_read.status.stamp == now - 3 * 3600 and quiet_read.status.last_post == now - 3 * 3600
    assert (quiet_read.ledger.items, quiet_read.ledger.questions, quiet_read.decisions) == ((), (), ())
    assert quiet_read.purpose and len(quiet_read.members) == 1
    assert [d.at for d in read["dev-steward"].decisions] == [now, now] == [read["dev-steward"].state.topic_since] * 2
    assert [(d.q_id, d.letter, d.option) for d in read["dev-steward"].decisions] == [
        (None, None, "adopt the fixture fleet's lock file"), (None, None, "keep the pins weekly")]


def test_the_fleet_seeds_its_limit_job_and_progress_watch_and_keeps_the_rest(tmp_path):
    cfg = dev_state(tmp_path); state = data_dir(cfg) / "state.json"
    state.write_text('{"last_full_monitor_pass": {"kept": 1}, "other": 2}')
    fleet.seed_state(cfg, 1794090000.0); raw = json.loads(state.read_text())
    assert (raw["other"], raw["last_full_monitor_pass"]) == (2, {"kept": 1})
    view = parse_view({k: v for k, v in raw.items() if k != "last_full_monitor_pass"}, 0, cfg.tz)
    assert view.limit_jobs == {"local/dev-limited": (1794097200.0,)} and view.progress == {"local/dev-stalled": 1794087600.0}
    # the job as the scanner keys and writes one: its location and its slot to the minute, in hera's zone
    ((key, job),) = raw["session_limit_continue_jobs"].items()
    slot = datetime.fromtimestamp(1794097200.0, ZoneInfo(cfg.tz))
    assert key == f"local/dev-limited|{slot.replace(tzinfo=None).isoformat(timespec='minutes')}"
    assert job == {"where": "local/dev-limited", "title": "dev-limited", "remote": None,
                   "scheduled_for": slot.isoformat()} and slot.utcoffset() is not None
    assert raw["progress_watch"] == {"local/dev-stalled": {"last_change_epoch": 1794087600.0}}
    assert stat.S_IMODE(state.stat().st_mode) == 0o600
    # seeded again, later: the job of dev-limited is the new one alone, and what else the two sections hold is kept
    raw["session_limit_continue_jobs"]["local/other|2026-11-07T10:00"] = {"where": "local/other"}
    raw["progress_watch"]["local/other"] = {"last_change_epoch": 5.0}
    state.write_text(json.dumps(raw))
    fleet.seed_state(cfg, 1794093600.0); again = json.loads(state.read_text())
    assert sorted(job["where"] for job in again["session_limit_continue_jobs"].values()) == [
        "local/dev-limited", "local/other"]
    view = parse_view({k: v for k, v in again.items() if k != "last_full_monitor_pass"}, 0, cfg.tz)
    assert view.limit_jobs["local/dev-limited"] == (1794100800.0,)
    assert view.progress == {"local/dev-stalled": 1794091200.0, "local/other": 5.0} and again["other"] == 2


def test_seeding_makes_the_state_where_there_is_none_and_refuses_a_state_that_is_no_object(tmp_path):
    cfg = dev_state(tmp_path); state = data_dir(cfg) / "state.json"
    assert not state.exists()  # write_fleet seeds nothing: `up` does, once it has made the state
    fleet.seed_state(cfg, 1794090000.0)
    assert set(json.loads(state.read_text())) == {"session_limit_continue_jobs", "progress_watch"}
    state.write_text("[]")  # no scanner's state: refused, and left as it is
    with pytest.raises(fleet.FleetError, match="state.json"):
        fleet.seed_state(cfg, 1794090000.0)
    assert state.read_text() == "[]"


def test_the_stall_is_asked_of_the_scanners_stand_in_while_its_session_runs(tmp_path):
    cfg = dev_state(tmp_path); (stall,) = fleet.stalls(cfg)
    assert (stall["where"], stall["kind"], stall["session"]["id"]) == ("local/dev-stalled", "stall", "de0e001b-1794100000")
    assert (stall["text"], stall["question"]) == ("", "")
    assert stall["session"] == listed(tmp_path, "dev-stalled") and set(stall) == {"where", "session", "text", "question",
                                                                                 "kind"}
    path = cfg.state_dir / "fleet" / "fleet.json"
    def written_with(**change):
        doc = fleet_doc(cfg)
        row = next(row for row in doc["sessions"] if row["title"] == "dev-stalled")
        for key, value in change.items():
            row[key] = value
        path.write_text(json.dumps(doc))
    written_with(status="waiting")
    assert fleet.stalls(cfg) == []
    written_with(status="running", archived=True)
    assert fleet.stalls(cfg) == []
    written_with(archived=False)
    assert [entry["where"] for entry in fleet.stalls(cfg)] == ["local/dev-stalled"]


def test_the_fixture_stewards_decision_takes_the_next_number(tmp_path):
    now = 1794090010.0  # 2026-11-07T22:20:10Z
    def steward(name, **other):
        """The fixture steward's files as `fleet._steward_files` lays them out, `other` over them."""
        d = tmp_path / name; d.mkdir()
        for file, text in {**fleet._steward_files(now), **other}.items():
            (d / file).parent.mkdir(exist_ok=True)  # amended for phase 2D, Task 4: `questions/dev-1.json`
            (d / file).write_text(text)
        return d
    def last_decision(d):
        return (d / "DECISIONS.md").read_text().splitlines()[-1]
    seeded = steward("seeded")  # D-1 and D-2 there, neither of them dev-1's
    assert respond(seeded, "digest", now) == "Digest: one item, dev-pin, waits on dev-1."
    assert respond(seeded, "dev-1 A", now) == "applied dev-1 A at 22:20Z"
    assert last_decision(seeded) == ("D-3 20261107T222010Z dev-1 A pin 24.11 | by: John, in my session (pane, Discord "
                                     "or app, not distinguishable) | post: - | mail: -")
    assert respond(seeded, "dev-1 B", now) == "closed dev-1 D-3, nothing applied"
    assert last_decision(seeded).startswith("D-3 ") and len((seeded / "DECISIONS.md").read_text().splitlines()) == 3
    assert respond(seeded, "digest", now) == "Digest: one item, dev-pin, is settled by D-3."
    empty = steward("empty", **{"DECISIONS.md": ""})  # over an empty file the number is D-1, as before
    assert respond(empty, "dev-1 B", now) == "applied dev-1 B at 22:20Z" and last_decision(empty).startswith("D-1 ")
    assert respond(empty, "dev-1 A", now) == "closed dev-1 D-1, nothing applied"
    # after the highest number the file holds, wherever its line stands; and a line that only speaks of dev-1, its
    # question another's or none, decides nothing
    spoken = ("D-7 20261107T202010Z - - wait for dev-1 | by: dev-worker, asserted | post: - | mail: -\n"
              "D-2 20261107T212010Z dev-10 A pin dev-1 | by: steward default | post: - | mail: -\n")
    other = steward("other", **{"DECISIONS.md": spoken})
    assert respond(other, "digest", now) == "Digest: one item, dev-pin, waits on dev-1."
    assert respond(other, "dev-1 A", now) == "applied dev-1 A at 22:20Z" and last_decision(other).startswith("D-8 ")
    assert respond(other, "dev-1 A", now) == "closed dev-1 D-8, nothing applied"


# Phase 2D, Task 4: the fixture steward has read S1 (C4.6's "A record."; C8.11). Its files hold dev-1's record, at
# text version 3 (CC-165: version 2 brings no records) in a topic that began at the fleet's making, and it closes the
# record with dev-1's decision line. The quiet steward, at version 1, keeps none.

def test_the_fixture_steward_keeps_a_valid_record_of_dev_1(tmp_path):
    cfg = dev_state(tmp_path)
    steward = stewards_dir(cfg) / "dev-steward"
    raw = (steward / "questions" / "dev-1.json").read_bytes()
    assert failure(raw, "dev-1", "conductor-dev-steward") is None
    record, state = json.loads(raw), json.loads((steward / "steward-state.json").read_text())
    assert (record["line"], record["recommended"], record["blocks"], record["time_sensitive"]) == (panes.STEWARD_LINE, "A", ["dev-pin"], False)
    assert all(option["consequence"] for option in record["options"])
    assert state["text_version"] == 3 and record["opened"] == state["topic_since"]
    assert "Text version: 3\n" in (steward / "CLAUDE.md").read_text()
    assert not (stewards_dir(cfg) / "dev-quiet-steward" / "questions").exists()
    # CC-165: of the fleet's stewards exactly those that keep a record have read S1, and none stands at version 2
    for name, files in StewardReader(stewards_dir(cfg)).scan().items():
        assert read_s1(files.state) is bool(files.records) and files.state.text_version != 2, name
    read = StewardReader(stewards_dir(cfg)).scan()["dev-steward"]
    assert list(read.records) == ["dev-1"]
    assert [decision.n for decision in read.decisions] == [1, 2]      # stamped the topic's first second: still the topic's own
    # beyond the brief: the directory is made as the steward's own is, and the record written as its other files are
    assert (steward / "questions").stat().st_mode & 0o777 == 0o700
    assert (steward / "questions" / "dev-1.json").stat().st_mode & 0o777 == 0o600

@pytest.mark.parametrize("typed, how, letter, line", [
    ("dev-1 A", "john", "A", "dev-1 A pin 24.11 | by: " + fixture_steward.JOHN),
    ("dev-1 drop", "drop", None, "dev-1 drop hold | by: " + fixture_steward.JOHN)])
def test_the_fixture_steward_closes_its_record_with_its_decision_line(tmp_path, typed, how, letter, line):
    cfg = dev_state(tmp_path)
    steward = stewards_dir(cfg) / "dev-steward"
    now = time.time()                                       # after the topic began, at the fleet's making
    fixture_steward.respond(steward, typed, now)
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now))
    assert (steward / "DECISIONS.md").read_text().splitlines()[-1] == f"D-3 {stamp} {line} | post: - | mail: -"
    raw = (steward / "questions" / "dev-1.json").read_bytes()
    record = json.loads(raw)
    assert failure(raw, "dev-1", "conductor-dev-steward") is None
    assert (record["state"], record["closed"]) == ("closed", {"at": stamp, "how": how, "letter": letter, "decision": "D-3"})
    assert not (steward / "questions" / ".dev-1.json.tmp").exists()
    # beyond the brief: nothing else of the record moves, and the gateway's own reader takes it as closed
    opened = json.loads(fleet._steward_files(0)["questions/dev-1.json"])
    assert {key: record[key] for key in record if key not in ("opened", "state", "closed")} == {
        key: opened[key] for key in opened if key not in ("opened", "state", "closed")}
    read = StewardReader(stewards_dir(cfg)).scan()["dev-steward"]
    assert not read.records["dev-1"].open and read.decisions[-1].n == 3

# Phase 2D, Task 4, fix round 1: a record of dev-1 that the fixture steward cannot read as a JSON object is left as it
# stands, and dev-1's answer is applied whole all the same: none, as a fleet written before the steward read S1 left
# its files, or one broken by hand, as the README's runbook invites.

from agent_inbox.readers.stewards import parse_status

A_DIRECTORY = object()  # in place of a record's bytes: a directory under the record's name


def laid_out(directory, now):
    """The fixture steward's files as `fleet._steward_files` lays them out at `now`, in `directory / "dev-steward"`."""
    d = directory / "dev-steward"
    for file, text in fleet._steward_files(now).items():
        (d / file).parent.mkdir(parents=True, exist_ok=True)
        (d / file).write_text(text)
    return d


@pytest.mark.parametrize("typed, reply, waiting, items", [
    ("dev-1 A", "applied dev-1 A at 22:21Z", 0, [("dev-pin", "active")]),
    ("dev-1 drop", "dropped dev-1: dev-pin follows its default.", 1, [("dev-pin", "waiting-john")])])
@pytest.mark.parametrize("left", [None, b'{"v": 1,', b"", b"[1, 2]\n", b"null\n", b'"closed"\n', b'\xff{"v": 1}\n', A_DIRECTORY],
                         ids=["missing", "cut short", "empty", "an array", "null", "a string", "not UTF-8", "a directory"])
def test_a_record_the_fixture_steward_cannot_read_is_left_as_it_stands_and_the_answer_is_applied_whole(
        tmp_path, left, typed, reply, waiting, items):
    now = 1794090010.0  # 2026-11-07T22:20:10Z
    whole, broken = laid_out(tmp_path / "whole", now), laid_out(tmp_path / "broken", now)
    path = broken / "questions" / "dev-1.json"
    path.unlink()
    if left is A_DIRECTORY:
        path.mkdir()
    elif left is not None:
        path.write_bytes(left)
    assert respond(broken, typed, now + 60) == reply == respond(whole, typed, now + 60)
    # the line, the ledger and STATUS are what the steward with a record it can read wrote
    for name in ("DECISIONS.md", "LEDGER.md", "STATUS"):
        assert (broken / name).read_bytes() == (whole / name).read_bytes(), name
    assert (broken / "DECISIONS.md").read_text().splitlines()[-1].startswith("D-3 20261107T222110Z dev-1 ")
    read = StewardReader(tmp_path / "broken").scan()["dev-steward"]
    assert read.ledger.questions == () and [(item.slug, item.state) for item in read.ledger.items] == items
    assert parse_status((broken / "STATUS").read_text()).waiting_john == waiting and read.decisions[-1].n == 3
    # the record as it was left, none made and none half written; the gateway's reader takes none from it
    if left is A_DIRECTORY:
        assert path.is_dir() and list(path.iterdir()) == []
    else:
        assert (path.read_bytes() if path.exists() else None) == left
    assert sorted(entry.name for entry in (broken / "questions").iterdir()) == ([] if left is None else ["dev-1.json"])
    assert "dev-1" not in read.records
    # and dev-1 is decided: a letter after it is closed by that line
    assert respond(broken, "dev-1 B", now + 120) == "closed dev-1 D-3, nothing applied"


def test_a_record_with_one_field_broken_by_hand_is_closed_with_that_field_as_it_stands(tmp_path):
    now = 1794090010.0  # 2026-11-07T22:20:10Z
    steward = laid_out(tmp_path, now)
    path = steward / "questions" / "dev-1.json"
    path.write_text(json.dumps({**json.loads(path.read_text()), "time_sensitive": "yes"}))
    assert failure(path.read_bytes(), "dev-1", "conductor-dev-steward") == "time_sensitive"
    assert respond(steward, "dev-1 A", now + 60) == "applied dev-1 A at 22:21Z"
    record = json.loads(path.read_text())
    assert (record["time_sensitive"], record["state"], record["closed"]) == (
        "yes", "closed", {"at": "20261107T222110Z", "how": "john", "letter": "A", "decision": "D-3"})
    assert failure(path.read_bytes(), "dev-1", "conductor-dev-steward") == "time_sensitive"


def test_the_gateway_fills_dev_1_from_its_record_and_a_dropped_dev_1_leaves_by_its_line(tmp_path):
    # beyond the brief's tests, its Step 3 on the drop: no tmux and no stand-in, the engine over the fleet's files
    cfg = dev_state(tmp_path); steward = stewards_dir(cfg) / "dev-steward"; reader = StewardReader(stewards_dir(cfg))
    ctx = make_ctx(tmp_path / "state")                      # the gateway's own store, in a directory beside the fleet's
    listed_now = [parse_session(row, "hera", None) for row in fleet_doc(cfg)["sessions"]]    # the steward's among them
    sources = FakeSources(now=time.time(), stewards=reader.scan(), sessions={session.id: session for session in listed_now})
    engine = Engine(ctx, sources); run(engine.tick())
    item = get_item(ctx.db, "stq:dev-steward:dev-1")
    assert (item["asker"]["session_id"], item["positron"]) == (STEWARD_ID, False)
    assert [(o["label"], o["description"], o["recommended"]) for o in item["options"]] == [
        ("pin 24.11", "the fixture lock stays on 24.11", True), ("follow unstable", "the fixture lock moves every week", False)]
    assert (item["state"], item["blocking"]) == ("open", {"value": True, "how": "steward-record", "blocks": 1})
    assert (item["time_sensitive"], item["deadline"], item["default"]) == ({"value": False, "how": None}, None, None)
    respond(steward, "dev-1 drop", sources.now + 5)
    sources.now, sources.steward_files = sources.now + 10, reader.scan()
    run(engine.tick())
    item = get_item(ctx.db, "stq:dev-steward:dev-1")
    assert (item["state"], item["reason"]["code"], item["reason"]["text"]) == ("resolved_elsewhere", "dropped", "Dropped: hold applies")


# Task 12b of the dashboard plan: agent-deck's stand-in answers for the whole fleet (C4.6): the remote's calls, each
# last response's time, the conductors' `enabled`, and the sessions that have no pane. None of these needs tmux.

from types import SimpleNamespace
from agent_inbox.clock import FakeClock, parse_ts
from agent_inbox.readers.catalog import Catalog
from tests.helpers import stand_in_runner

IDLE_ID, REMOTE_ID = "de0e0010-1794100000", "de0e0020-1794100000"  # dev-idle, on hera, and dev-remote-workflow
NO_SUCH_VERSION = "v1-00000000-1-1"  # a version in agent-deck's form that no transcript of the fleet has
UNREACHABLE = {"sessions": None, "errors": [{"remote": "dev-remote",
                                             "error": "dev-remote unreachable (development fleet)"}]}


def rewritten(cfg, change):
    """fleet.json written again whole with `change` made to it, as `dev-fleet set` will write it."""
    doc = fleet_doc(cfg)
    change(doc)
    (cfg.state_dir / "fleet" / "fleet.json").write_text(json.dumps(doc))


def said(cfg, title, text):
    """The pane fixture `title` says `text`, as the stand-in's send and a pane's own answer say a reply (phase 2D,
    Task 11): the live response, and the assistant's record that ends the turn appended to its transcript, which
    is what moves the stand-in's `content_version`."""
    fixture = fleet._fixture(title); transcript = fleet._transcript(cfg, fixture)
    talkback.write_live(cfg.state_dir, fixture.id, response=text)
    talkback.append(transcript, [talkback.assistant_record(
        [{"type": "text", "text": text}], parent=talkback.last_uuid(transcript),
        session_uuid=fleet._uuid(fixture, "thread"), now=time.time())])


def test_the_catalog_reads_the_whole_fleet_through_the_stand_in(tmp_path):
    cfg = dev_state(tmp_path); catalog = Catalog(cfg, FakeClock(1794090000.0), run=stand_in_runner(cfg))
    run(catalog.refresh_local()); run(catalog.refresh_remotes()); run(catalog.refresh_conductors())
    hosts = dict(catalog.by_host()); every = {s.title: s for rows in hosts.values() for s in rows}
    assert list(hosts) == ["hera", "dev-remote"] and catalog.conductors_enabled()
    assert catalog.conductors() == ["director", "dev-steward", "dev-quiet-steward", "dev-ops"]
    assert {t: (*word_of(s, Around(), "UTC")[:2], doing_line(s)) for t, s in every.items() if not s.archived} == WORDS
    assert [s.title for s in hosts["dev-remote"]] == ["dev-remote-workflow", "dev-remote-shell"]
    assert all(s.remote == "dev-remote" for s in hosts["dev-remote"]) and catalog.hosts()["dev-remote"].reachable


def test_the_stand_in_answers_the_remote_the_timestamps_and_the_conductors(tmp_path):
    cfg = dev_state(tmp_path); deck = stand_in_runner(cfg); ask = lambda *argv: run(deck(["agent-deck", *argv], timeout=5))
    assert ask("remote", "list", "--json").data == [{"name": "dev-remote"}]
    listed = ask("remote", "sessions", "dev-remote", "--json", "--with-errors").data
    assert [row["title"] for row in listed["sessions"]] == ["dev-remote-workflow", "dev-remote-shell"] and listed["errors"] == []
    out = ask("remote", "dev-remote", "session", "output", "--json", "de0e0020-1794100000").data
    # amended for phase 2D, Task 11: the version is the transcript's, and a remote's session has none, so its
    # answer carries no version and is whole whatever version is asked after
    assert out["content"] and parse_time(out["timestamp"]) is not None and "content_version" not in out
    assert ask("remote", "dev-remote", "session", "output", "--json", "--if-version", NO_SUCH_VERSION,
               "de0e0020-1794100000").data == out
    assert ask("remote", "dev-remote", "session", "output", "--pane", "--json", "de0e0020-1794100000").data["role"] == "pane"
    assert parse_time(ask("session", "output", "--json", "de0e0010-1794100000").data["timestamp"]) is not None
    assert ask("session", "output", "--pane", "--json", "de0e0010-1794100000").data["content"]     # no pane: its last response
    menu = fleet.session_id(cfg, "dev-menu"); written = ask("session", "output", "--json", menu).data["timestamp"]
    talkback.write_live(cfg.state_dir, menu, response="said since")
    live = talkback.read_live(cfg.state_dir, menu)
    assert set(live) == {"response", "response_at"} and parse_ts(live["response_at"]) >= parse_time(written)
    assert ask("session", "output", "--json", menu).data["timestamp"] == live["response_at"]      # the live one over the output's
    status = ask("conductor", "status", "--json").data
    assert status["enabled"] is True and [c["name"] for c in status["conductors"]] == ["director", "dev-steward", "dev-quiet-steward", "dev-ops"]
    for refused in (("remote", "other", "session", "output", "--json", "de0e0020-1794100000"), ("health", "--json"),
                    ("remote", "other", "sessions", "--json", "--with-errors"), ("remote", "sessions", "other", "--json", "--with-errors"),
                    ("remote", "dev-remote", "session", "send", "--json", "de0e0020-1794100000"),
                    ("session", "send", "--json", "--no-tag", "--message-file", "-", "--", "de0e0010-1794100000")):
        assert ask(*refused).code == 2
    # the conductors disabled: `enabled` is fleet.json's `conductors_enabled`, and the catalog reads it
    catalog = Catalog(cfg, FakeClock(1794090000.0), run=deck)
    run(catalog.refresh_remotes()); run(catalog.refresh_conductors())
    assert catalog.conductors_enabled() and catalog.hosts()["dev-remote"].reachable
    rewritten(cfg, lambda doc: doc.update(conductors_enabled=False))
    assert ask("conductor", "status", "--json").data["enabled"] is False
    run(catalog.refresh_conductors())
    assert not catalog.conductors_enabled() and len(catalog.conductors()) == 4
    # the remote unreachable: its listing is the envelope's error, exit 0, and neither of its session output calls runs
    rewritten(cfg, lambda doc: doc["remotes"][0].update(reachable=False))
    down = ask("remote", "sessions", "dev-remote", "--json", "--with-errors")
    assert (down.code, down.data) == (0, UNREACHABLE)
    for flags in (("--json",), ("--json", "--if-version", NO_SUCH_VERSION), ("--pane", "--json")):
        gone = ask("remote", "dev-remote", "session", "output", *flags, "de0e0020-1794100000")
        assert (gone.code, gone.data, gone.stdout_len) == (1, None, 0)
    assert ask("remote", "list", "--json").data == [{"name": "dev-remote"}]  # named still
    run(catalog.refresh_remotes())  # the catalog holds it unreachable, the two rows of its last listing kept
    assert not catalog.hosts()["dev-remote"].reachable
    assert [s.title for s in dict(catalog.by_host())["dev-remote"]] == ["dev-remote-workflow", "dev-remote-shell"]


def test_a_call_through_a_remote_reads_that_remote_s_sessions_alone_and_a_refusal_comes_before_the_remote_is_tried(
        tmp_path):
    cfg = dev_state(tmp_path); deck = stand_in_runner(cfg)
    ask = lambda *argv: run(deck(["agent-deck", *argv], timeout=5))
    through = ("remote", "dev-remote", "session", "output")
    assert ask("-p", "default", "remote", "list", "--json").data == [{"name": "dev-remote"}]  # the one profile, as ever
    out = ask(*through, "--json", REMOTE_ID).data
    # amended for phase 2D, Task 11: no `content_version`, a remote's session having no transcript to name
    assert set(out) == {"success", "session_id", "session_title", "role", "content", "timestamp"}
    assert (out["session_id"], out["session_title"], out["role"]) == (REMOTE_ID, "dev-remote-workflow", "assistant")
    written = fleet_doc(cfg)["outputs"][REMOTE_ID]
    assert (out["content"], out["timestamp"]) == (written["content"], written["timestamp"])
    assert ask(*through, "--json", "--if-version", NO_SUCH_VERSION, REMOTE_ID).data == out  # never unchanged: the whole answer
    pane = ask(*through, "--pane", "--json", REMOTE_ID).data  # a remote's session has no pane: its last response
    assert pane == {"success": True, "session_id": REMOTE_ID, "role": "pane", "content": written["content"]}
    # a session is its own host's: hera's is not the remote's, nor the remote's hera's
    assert ask(*through, "--json", IDLE_ID).code == 2 and ask(*through, "--pane", "--json", MENU_ID).code == 2
    assert ask("session", "output", "--json", REMOTE_ID).code == 2
    assert ask("session", "show", "--json", REMOTE_ID).code == 2
    assert REMOTE_ID not in [row["id"] for row in ask("list", "--json").data]
    # what talkback holds for a remote session's id is read as any session's is
    talkback.write_live(cfg.state_dir, REMOTE_ID, response="said on the remote", status="waiting")
    live = talkback.read_live(cfg.state_dir, REMOTE_ID)
    said = ask(*through, "--json", REMOTE_ID).data
    assert (said["content"], said["timestamp"]) == ("said on the remote", live["response_at"])
    assert ask(*through, "--pane", "--json", REMOTE_ID).data["content"] == "said on the remote"
    rows = ask("remote", "sessions", "dev-remote", "--json", "--with-errors").data["sessions"]
    assert rows[0]["status"] == "waiting" != fleet_doc(cfg)["remotes"][0]["sessions"][0]["status"]
    assert "response" not in rows[0] and rows[1] == fleet_doc(cfg)["remotes"][0]["sessions"][1]
    # with the remote unreachable, a call agent-deck refuses is still refused, exit 2, before the remote is tried;
    # one it would make fails, exit 1, whatever session it names, since nothing there can be asked
    rewritten(cfg, lambda doc: doc["remotes"][0].update(reachable=False))
    for refused in ((*through, REMOTE_ID), (*through, "--json", "--wait", REMOTE_ID), (*through, "--json"),
                    (*through, "--pane", "--json", "--if-version", "v", REMOTE_ID),
                    ("remote", "dev-remote", "session", "show", "--json", REMOTE_ID),
                    ("remote", "dev-remote", "session", "send", "--json", "--no-tag", "--message-file", "-", "--",
                     REMOTE_ID),
                    ("remote", "dev-remote", "list", "--json"), ("remote",), ("remote", "dev-remote"),
                    ("remote", "sessions", "dev-remote", "--json"), ("remote", "sessions", "dev-remote"),
                    ("remote", "other", "session", "output", "--json", REMOTE_ID)):
        assert ask(*refused).code == 2, refused
    assert ask(*through, "--json", "ffffffff-1794100000").code == 1 and ask(*through, "--json", IDLE_ID).code == 1
    assert ask("session", "output", "--json", IDLE_ID).code == 0  # hera's own are read as before


def test_a_session_with_no_pane_shows_its_last_response_as_its_pane_and_tmux_is_run_for_a_pane_alone(tmp_path, capsys,
                                                                                                    monkeypatch):
    cfg = dev_state(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    calls = []
    def tmux(state, *args):
        calls.append(args)
        return subprocess.CompletedProcess(["tmux", *args], 0, "the pane as tmux shows it\n", "")
    monkeypatch.setattr(fake_cli, "_tmux", tmux)
    nothing_new = "dev-idle: nothing new since the fleet was written."
    assert answered(capsys, "session", "output", "--pane", "--json", IDLE_ID) == (
        0, {"success": True, "session_id": IDLE_ID, "role": "pane", "content": nothing_new})
    talkback.write_live(cfg.state_dir, IDLE_ID, response="said since")  # its live response over fleet.json's
    assert answered(capsys, "session", "output", "--pane", "--json", IDLE_ID)[1]["content"] == "said since"
    assert answered(capsys, "session", "output", "--pane", "--json", "--if-version", "v", IDLE_ID) == (2, "")
    assert calls == []  # no tmux for a session with no pane
    target = listed(tmp_path, "dev-menu")["tmux_session"]  # a session with a pane is read from it, as before
    assert answered(capsys, "session", "output", "--pane", "--json", MENU_ID) == (
        0, {"success": True, "session_id": MENU_ID, "role": "pane", "content": "the pane as tmux shows it\n"})
    assert calls == [("capture-pane", "-p", "-e", "-t", target)]


def test_the_stand_in_s_output_names_the_time_of_what_it_gives_and_an_unchanged_answer_names_none(tmp_path, capsys,
                                                                                                 monkeypatch):
    cfg = dev_state(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    written = fleet_doc(cfg)["outputs"][PROSE_ID]
    code, before = answered(capsys, "session", "output", "--json", PROSE_ID)
    assert code == 0 and (before["content"], before["timestamp"]) == (panes.PROSE, written["timestamp"])
    assert answered(capsys, "session", "output", "--json", "--if-version", before["content_version"], PROSE_ID) == (
        0, {"success": True, "unchanged": True, "content_version": before["content_version"]})
    talkback.write_live(cfg.state_dir, PROSE_ID, substate="running")  # a live state with no response: fleet.json's
    assert answered(capsys, "session", "output", "--json", PROSE_ID) == (0, before)
    wall = SimpleNamespace(time=lambda: 1794090010.25, strftime=time.strftime, gmtime=time.gmtime)
    monkeypatch.setattr(talkback, "time", wall)  # the wall clock at 2026-11-07T22:20:10.250Z
    # amended for phase 2D, Task 11: said as a fixture says anything, a record in its transcript with the live
    # response, since the version is the transcript's and a live response alone no longer moves it
    said(cfg, "dev-prose", "said since")
    code, after = answered(capsys, "session", "output", "--json", PROSE_ID)
    assert (after["content"], after["timestamp"]) == ("said since", "2026-11-07T22:20:10.250Z")
    assert parse_time(after["timestamp"]) == parse_ts(after["timestamp"]) == 1794090010.25  # as the catalog reads it
    moved = ("content", "content_version", "timestamp")  # and nothing else of the answer moved with the response
    assert all(after[key] != before[key] for key in moved)
    assert {k: v for k, v in after.items() if k not in moved} == {k: v for k, v in before.items() if k not in moved}


def test_the_stand_in_runner_answers_as_run_json_does_and_leaves_the_process_as_it_found_it(tmp_path, monkeypatch):
    cfg = dev_state(tmp_path); deck = stand_in_runner(cfg)
    monkeypatch.delenv("AGENT_INBOX_STATE", raising=False)
    kept = (dict(os.environ), sys.stdin, sys.stdout, sys.stderr)
    listed_rows = run(deck([cfg.agent_deck, "list", "--json"], timeout=5, env=development_env(cfg)))
    printed = json.dumps(listed_rows.data).encode() + b"\n"  # as the stand-in prints it
    assert (listed_rows.code, listed_rows.timed_out, len(listed_rows.data)) == (0, False, 20)
    assert (listed_rows.stdout_len, listed_rows.stdout_sha256) == (len(printed), hashlib.sha256(printed).hexdigest())
    refused = run(deck([cfg.agent_deck, "health", "--json"], timeout=5))
    assert (refused.code, refused.data, refused.stdout_len, refused.timed_out) == (2, None, 0, False)
    # its stdin is the call's, an empty one with none given: a send reads the text, or refuses an empty message
    sent = []
    monkeypatch.setattr(fake_cli, "_tmux", lambda state, *args: subprocess.CompletedProcess(args, 0, "", ""))
    monkeypatch.setattr(fake_cli, "_talk_back", lambda state, row, text: sent.append((row["id"], text)))
    send = [cfg.agent_deck, "session", "send", "--json", "--no-tag", "--message-file", "-", "--", PROSE_ID]
    assert run(deck(send, timeout=5)).code == 2 and sent == []
    assert run(deck(send, stdin="Append speed most.", timeout=5)).data["message"] == "Append speed most."
    assert sent == [(PROSE_ID, "Append speed most.")]
    assert (dict(os.environ), sys.stdin, sys.stdout, sys.stderr) == kept


# Phase 2D, Task 11: the stand-in's `content_version` is its transcript's, and `dev-fleet declare` (C4.6; C8.12).
import re, uuid
from agent_inbox.ids import UUID4
from agent_inbox.readers import declarations
from agent_inbox.sources import VERSION

# Test helpers
PROSE_TITLE = "dev-prose"
BARE_ID = fleet.LISTED[0].id                             # a session the fleet lists and runs no pane for: it has no transcript

def up_files(tmp_path, monkeypatch):
    """The fleet's files written and no tmux started (`helpers.dev_state`), and the stand-in agent-deck pointed at them
    as these files' other tests point it. The state directory is made where it is not there, as one under the test's
    own `tmp_path`, which `dev_state` writes its gateway.toml into."""
    tmp_path.mkdir(exist_ok=True)
    cfg = dev_state(tmp_path)
    monkeypatch.setenv("AGENT_INBOX_STATE", str(cfg.state_dir))
    return cfg

def output(capsys, session_id, *flags):
    """The stand-in's `session output --json` for the session, exit 0, as JSON."""
    code, out = answered(capsys, "session", "output", "--json", *flags, session_id)
    assert code == 0
    return out

def transcript_of(cfg, title):
    return fleet._transcript(cfg, fleet._fixture(title))

def hook_record(transcript):
    """A record that is no response, as a hook's or the harness's own after a turn: it only makes the file longer."""
    return {"type": "system", "subtype": "stop_hook_summary", "uuid": str(uuid.uuid4()), "parentUuid": talkback.last_uuid(transcript)}

def declared(cfg, capsys, *words):
    """`agent-inbox --env dev dev-fleet declare <words>`: its exit code, its stdout and its stderr."""
    code = main(["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "declare", *words])
    out = capsys.readouterr()
    return code, out.out.strip(), out.err

def spooled(cfg):
    """The names of whatever the development spool holds, a spool that is not there holding nothing."""
    return sorted(path.name for path in (cfg.state_dir / "declarations").glob("*"))

SHIP = ("--ask", "Ship the fixture build now?", "--option", "A|Ship", "--option", "B|Hold|nothing changes", "--recommended", "A", "--blocking")


def test_the_stand_ins_version_is_the_transcripts_size_and_time_not_its_words(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path, monkeypatch)
    transcript = transcript_of(cfg, PROSE_TITLE)
    before = output(capsys, PROSE_ID)
    assert before["content_version"] == fake_cli.content_version(transcript) and VERSION.fullmatch(before["content_version"])
    stat = transcript.stat()                                 # agent-deck's own form: v1-<path hash>-<size>-<mtime ns>
    assert before["content_version"] == (
        f"v1-{hashlib.sha256(str(transcript).encode()).hexdigest()[:8]}-{stat.st_size}-{stat.st_mtime_ns}")
    assert output(capsys, PROSE_ID, "--if-version", before["content_version"]) == {
        "success": True, "unchanged": True, "content_version": before["content_version"]}
    talkback.append(transcript, [hook_record(transcript)])       # the file grows; the response does not change
    after = output(capsys, PROSE_ID, "--if-version", before["content_version"])
    assert (after["content"], after["timestamp"]) == (before["content"], before["timestamp"])
    assert after["content_version"] != before["content_version"]         # the version moved under an unchanged response
    assert after["content_version"] == fake_cli.content_version(transcript)
    # and a response alone, with no record of it, moves nothing: the version names the transcript, not the response
    talkback.write_live(cfg.state_dir, PROSE_ID, response="said, and no record of it")
    assert output(capsys, PROSE_ID)["content_version"] == after["content_version"]

def test_a_session_with_no_transcript_carries_no_version_and_is_never_unchanged(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path, monkeypatch)
    out = output(capsys, BARE_ID)
    assert "content_version" not in out and parse_time(out["timestamp"]) is not None and isinstance(out["content"], str)
    again = output(capsys, BARE_ID, "--if-version", "v1-00000000-1-1")
    assert "unchanged" not in again and again == out
    # nor does a pane fixture whose transcript file is gone: its row names a path, and no file is there to name
    transcript = transcript_of(cfg, PROSE_TITLE); kept = output(capsys, PROSE_ID); transcript.unlink()
    assert fake_cli.content_version(transcript) is None
    gone = output(capsys, PROSE_ID, "--if-version", kept["content_version"])
    assert gone == {key: value for key, value in kept.items() if key != "content_version"}

def test_a_reply_is_the_live_response_before_it_is_a_record_and_the_version_is_read_before_the_response(
        tmp_path, capsys, monkeypatch):
    # so that no read pairs the transcript's new version with the response it had before: such an answer would be
    # `unchanged` at every later read, and the gateway would keep the old words for good
    cfg = up_files(tmp_path, monkeypatch); row = fleet._listed(cfg, PROSE_TITLE); live_at_the_record = []
    append = talkback.append
    def appended(transcript, records):
        live_at_the_record.append(talkback.read_live(cfg.state_dir, PROSE_ID).get("response"))
        return append(transcript, records)
    monkeypatch.setattr(talkback, "append", appended)
    fake_cli._talk_back(cfg.state_dir, row, "Append speed most.")       # the stand-in's send
    fleet.declare(cfg, PROSE_TITLE, ["--ask", "Which host takes the canary?"])
    assert live_at_the_record == [scripted_reply(PROSE_TITLE, 0),
                                  "Declared by the development fleet.\n\nWhich host takes the canary?"]
    monkeypatch.setattr(talkback, "append", append)
    stat, between = fake_cli.content_version, ["Said in between."]
    def versioned(transcript):                                         # a reply said just before the version is taken
        if between:
            said(cfg, PROSE_TITLE, between.pop())
        return stat(transcript)
    monkeypatch.setattr(fake_cli, "content_version", versioned)
    out = output(capsys, PROSE_ID)
    assert (out["content"], out["content_version"]) == ("Said in between.", stat(transcript_of(cfg, PROSE_TITLE)))

def test_a_panes_own_answer_is_the_live_response_before_it_is_a_record_and_idle_only_after_it(
        tmp_path, capsys, monkeypatch):
    # the fleet's third writer of a response (`panes._answer`: a menu or a dialog answered at its pane), in the order
    # the other two hold, so that a `session output` that falls inside the answer never pairs the transcript's new
    # version with the words the answer replaced; and the session is idle only once its record is there
    cfg = up_files(tmp_path, monkeypatch); state = cfg.state_dir; reply = "Using Strict (Recommended) for the evaluation."
    append, seen = talkback.append, []
    def watched(session_id, held):
        """`talkback.append` made to note the session as it stands at the record and just after it: its live response
        and substate with the version read then, then its live substate with a read that holds the version `held`."""
        def appended(transcript, records):
            live = talkback.read_live(state, session_id)
            seen.append((live.get("response"), live.get("substate"), output(capsys, session_id)["content_version"]))
            append(transcript, records)
            seen.append((talkback.read_live(state, session_id).get("substate"), output(capsys, session_id, "--if-version", held)))
        monkeypatch.setattr(talkback, "append", appended)
    before = output(capsys, MENU_ID); transcript = transcript_of(cfg, "dev-menu")
    assert talkback.read_live(state, MENU_ID) == {} and len(panes.open_calls(transcript)) == 1
    watched(MENU_ID, before["content_version"])
    assert panes._answer(state, "dev-menu", "answered", reply=reply) == reply
    at_the_record, (substate, between) = seen; seen.clear()
    # at the record the reply is the live response already, read under the older version, and the menu not yet idle
    assert at_the_record == (reply, None, before["content_version"])
    # between the record and the idle state it is read whole under the new version, never `unchanged` with the old words
    assert substate is None and "unchanged" not in between and between["content"] == reply != before["content"]
    assert between["content_version"] == fake_cli.content_version(transcript) != before["content_version"]
    live = talkback.read_live(state, MENU_ID)
    assert (live["substate"], live["response"], live["response_at"]) == (panes.IDLE, reply, between["timestamp"])
    assert panes.open_calls(transcript) == [] and output(capsys, MENU_ID, "--if-version", between["content_version"]) == {
        "success": True, "unchanged": True, "content_version": between["content_version"]}
    # a rejection with no reply says nothing new: its records alone, then idle, the last response the one it had
    was = output(capsys, PERMISSION_ID); transcript = transcript_of(cfg, "dev-permission")
    watched(PERMISSION_ID, was["content_version"])
    assert panes._answer(state, "dev-permission", panes.REJECTED + panes.REJECTED_STOP, rejected=True) == was["content"]
    at_the_record, (substate, between) = seen
    assert at_the_record == (None, None, was["content_version"]) and substate is None
    assert between == {**was, "content_version": fake_cli.content_version(transcript)} != was
    assert talkback.read_live(state, PERMISSION_ID) == {"substate": panes.IDLE} and panes.open_calls(transcript) == []

def test_dev_fleet_declare_writes_the_tools_own_record_and_the_response_that_asks(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path, monkeypatch)
    before = output(capsys, PROSE_ID); transcript = transcript_of(cfg, PROSE_TITLE); held = transcript_records(cfg, PROSE_TITLE)
    code, record_id, err = declared(cfg, capsys, PROSE_TITLE, *SHIP)
    raw = (cfg.state_dir / "declarations" / f"{record_id}.json").read_bytes()
    assert code == 0 and declarations.failure(raw, record_id) is None          # the gateway's own validation takes it
    record = json.loads(raw)
    assert record["tmux_session"] == fleet._listed(cfg, PROSE_TITLE)["tmux_session"] and record["ask"] == SHIP[1]
    out = output(capsys, PROSE_ID)
    assert out["content"].endswith("Ship the fixture build now?") and parse_time(out["timestamp"]) > parse_ts(record["at"])
    assert out["content_version"] != before["content_version"]    # the transcript took the response that asks
    # beyond the brief's: the id alone is printed; the spool is the development gateway's own, the tool's file in it
    # and nothing else; and the response is one record more, the assistant's turn that ends, a second after the record
    assert err == "" and spooled(cfg) == [f"{record_id}.json"] and declarations.spool_dir(cfg) == cfg.state_dir / "declarations"
    assert [option["label"] for option in record["options"]] == ["Ship", "Hold"] and record["blocking"] is True
    assert out["content"] == "Declared by the development fleet.\n\nShip the fixture build now?"
    assert abs(parse_time(out["timestamp"]) - parse_ts(record["at"]) - 1.0) < 0.002
    *earlier, last = transcript_records(cfg, PROSE_TITLE)
    assert earlier == held and (last["type"], last["parentUuid"], last["timestamp"]) == ("assistant", held[-1]["uuid"], out["timestamp"])
    assert last["sessionId"] == held[-1]["sessionId"] and last["message"]["stop_reason"] == "end_turn"
    assert last["message"]["content"] == [{"type": "text", "text": out["content"]}]
    assert transcript.stat().st_mode & 0o777 == 0o600

def test_dev_fleet_declare_menu_writes_the_record_alone(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path, monkeypatch)
    before = output(capsys, MENU_ID)
    code, record_id, _ = declared(cfg, capsys, "dev-menu", "--menu", "--ask", panes.MENU_QUESTION, "--deadline", "2h")
    assert code == 0 and (cfg.state_dir / "declarations" / f"{record_id}.json").exists()
    assert output(capsys, MENU_ID) == before                      # the session's output as it was: its menu asks, later
    # beyond the brief's: `--menu` is the fleet's own flag before the title too, and nowhere else on the line, where
    # the rest is the tool's as it stands, which knows no such flag
    code, second, _ = declared(cfg, capsys, "--menu", "dev-menu", "--ask", panes.MENU_QUESTION)
    assert code == 0 and spooled(cfg) == sorted(f"{name}.json" for name in (record_id, second))
    code, out, err = declared(cfg, capsys, "dev-menu", "--ask", panes.MENU_QUESTION, "--menu")
    assert (code, out) == (1, "") and "no flag of inbox-declare" in err and len(spooled(cfg)) == 2
    assert output(capsys, MENU_ID) == before and talkback.read_live(cfg.state_dir, MENU_ID) == {}

def test_dev_fleet_declare_passes_the_tools_refusals_on_and_is_refused_in_production(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path / "dev", monkeypatch)
    code, out, err = declared(cfg, capsys, PROSE_TITLE, "--option", "A|Ship", "--option", "B|Hold")       # no `--ask`
    assert (code, out) == (1, "") and "--ask" in err and not list((cfg.state_dir / "declarations").glob("*"))
    code, out, err = declared(cfg, capsys, "no-such-session", *SHIP)
    assert (code, out) == (1, "") and not list((cfg.state_dir / "declarations").glob("*"))
    (tmp_path / "prod").mkdir(); (tmp_path / "prod" / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.1"\n')
    assert main(["--env", "prod", "--state-dir", str(tmp_path / "prod"), "dev-fleet", "declare", PROSE_TITLE, *SHIP]) == 1
    assert "development" in capsys.readouterr().err and not (tmp_path / "prod" / "declarations").exists()

def test_declare_refuses_before_it_writes_anything_and_names_the_tool_it_cannot_find(tmp_path, capsys, monkeypatch):
    cfg = up_files(tmp_path / "dev", monkeypatch)
    kept = (transcript_of(cfg, PROSE_TITLE).read_bytes(), talkback.read_live(cfg.state_dir, PROSE_ID))
    unchanged = lambda: (transcript_of(cfg, PROSE_TITLE).read_bytes(), talkback.read_live(cfg.state_dir, PROSE_ID)) == kept
    # a refusal of the tool's is one line that holds its clause and nothing of the arguments
    code, out, err = declared(cfg, capsys, PROSE_TITLE, "--ask", "Ship the secret build now?", "--deadline", "soon")
    assert (code, out) == (1, "") and err == ("inbox-declare: --deadline must be whole minutes or hours, as 90m or 2h, "
                                              "from 1 minute to 7 days; nothing declared\n")
    assert spooled(cfg) == [] and unchanged()
    # a session the fleet lists and runs no pane for, on hera or on its remote, has no pane to declare from
    for title, why in (("dev-idle", "no fixture session dev-idle"), ("dev-remote-shell", "no fixture session")):
        with pytest.raises(fleet.FleetError, match=why):
            fleet.declare(cfg, title, list(SHIP))
    assert spooled(cfg) == [] and unchanged()
    # the tool is loaded by its path in the checkout, and one that is not there is named
    assert fleet.INBOX_DECLARE == Path(__file__).resolve().parents[2] / "tools" / "inbox-declare"
    monkeypatch.setattr(fleet, "INBOX_DECLARE", tmp_path / "tools" / "inbox-declare")
    with pytest.raises(fleet.FleetError, match=re.escape(str(tmp_path / "tools" / "inbox-declare"))):
        fleet.declare(cfg, PROSE_TITLE, list(SHIP))
    assert spooled(cfg) == [] and unchanged()
    # production's configuration is refused before the tool is looked for or the home's spool is named
    monkeypatch.setattr(fleet, "spool_dir", lambda cfg: pytest.fail("the spool was named"))
    with pytest.raises(fleet.FleetError, match="development"):
        fleet.declare(scratch_production(tmp_path / "prod"), PROSE_TITLE, list(SHIP))
    # and a fleet that was never written has no session to declare for
    (tmp_path / "bare").mkdir(); (tmp_path / "bare" / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.1"\n')
    with pytest.raises(fleet.FleetError, match="not written"):
        fleet.declare(load_config("dev", state_dir=tmp_path / "bare"), PROSE_TITLE, list(SHIP))
    assert not (tmp_path / "bare" / "declarations").exists()

def test_declare_returns_the_records_id_and_a_steward_s_declaration_is_written_for_the_gateway_to_drop(tmp_path, capsys,
                                                                                                    monkeypatch):
    cfg = up_files(tmp_path, monkeypatch)
    record_id = fleet.declare(cfg, "conductor-dev-steward", ["--ask", "Shall the pins move?"])
    assert spooled(cfg) == [f"{record_id}.json"] and UUID4.fullmatch(record_id)
    record = json.loads((cfg.state_dir / "declarations" / f"{record_id}.json").read_text())
    assert record["tmux_session"] == listed(tmp_path, "conductor-dev-steward")["tmux_session"] and record["options"] == []
    assert output(capsys, STEWARD_ID)["content"] == "Declared by the development fleet.\n\nShall the pins move?"


# Task 13 of the dashboard plan: `dev-fleet set` (C4.6), which rewrites fleet.json whole while the app watches.

DEV = lambda tmp_path: ["--env", "dev", "--state-dir", str(tmp_path)]

def test_dev_fleet_set_rewrites_fleet_json_whole_in_its_three_forms(tmp_path, capsys):
    cfg = dev_state(tmp_path); cli = lambda *words: main([*DEV(tmp_path), "dev-fleet", "set", *words])
    doc = lambda: json.loads((cfg.state_dir / "fleet" / "fleet.json").read_text())
    row = lambda title: next(r for r in [*doc()["sessions"], *doc()["remotes"][0]["sessions"]] if r["title"] == title)
    assert cli("dev-idle", "status=running", "substate=background-work", "detail=agent Explore", "background=agent:Explore the archive") == 0
    assert {k: row("dev-idle").get(k) for k in ("status", "substate", "substate_detail", "background_work")} == {
        "status": "running", "substate": "background-work", "substate_detail": "agent Explore",
        "background_work": {"kind": "agent", "task": "Explore the archive", "source": "pane"}}
    assert cli("dev-idle", "background=none", "detail=", "substate=none", "archived=true") == 0
    assert not {"background_work", "substate_detail"} & set(row("dev-idle")) and row("dev-idle")["archived"] is True
    assert cli("dev-remote-shell", "status=running", "detail=workflow x 1/2") == 0 and row("dev-remote-shell")["status"] == "running"
    assert cli("--remote", "dev-remote", "reachable=false") == 0 and doc()["remotes"][0]["reachable"] is False
    assert cli("--mail", "paused=true") == 0 and doc()["mail"]["paused"] is True
    for bad in (["dev-idle"], ["dev-idle", "colour=red"], ["dev-idle", "archived=maybe"], ["no-such", "status=idle"],
                ["dev-remote-shell", "background=bash"], ["--remote", "other", "reachable=true"], ["--mail", "paused=1"],
                ["--remote", "dev-remote", "status=idle"], ["--mail"]):
        before = doc(); assert cli(*bad) == 1 and doc() == before
    # and against a production state directory, set up as test_dev_fleet_commands_refuse_production sets one: exit 1,
    # its refusal on stderr, nothing written
    prod = tmp_path / "prod"; (prod / "fleet").mkdir(parents=True); capsys.readouterr()
    (prod / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    (prod / "fleet/keep").write_text("kept")
    for words in (["dev-idle", "status=running"], ["--remote", "dev-remote", "reachable=false"], ["--mail", "paused=true"],
                  ["dev-idle"], ["dev-idle", "colour"], ["--mail", "paused=1"], ["--mail", "--remote", "x"], []):
        assert main(["--env", "prod", "--state-dir", str(prod), "dev-fleet", "set", *words]) == 1
        assert capsys.readouterr() == ("", "the fixture fleet is the development gateway's: run it with --env dev\n")
    assert sorted(path.name for path in prod.iterdir()) == ["fleet", "gateway.toml"]
    assert [path.name for path in (prod / "fleet").iterdir()] == ["keep"] and (prod / "fleet/keep").read_text() == "kept"

def test_a_set_row_is_the_one_listed_whatever_its_live_state_says(tmp_path):
    cfg = dev_state(tmp_path); menu = fleet.session_id(cfg, "dev-menu")
    talkback.write_live(cfg.state_dir, menu, status="waiting", substate="idle-at-empty-prompt", response="said")
    fleet.set_session(cfg, "dev-menu", {"status": "running", "substate": "running"})
    assert talkback.read_live(cfg.state_dir, menu).keys() == {"response", "response_at"}
    listed = run(stand_in_runner(cfg)(["agent-deck", "list", "--json"], timeout=5)).data
    assert [(r["status"], r["substate"]) for r in listed if r["title"] == "dev-menu"] == [("running", "running")]

def test_what_set_can_show_that_the_fleet_does_not_show_at_its_start(tmp_path):
    cfg = dev_state(tmp_path); deck = stand_in_runner(cfg)
    def reads(**changes):
        fleet.set_session(cfg, "dev-idle", {"status": "waiting", "substate": "none", "detail": "", "background": "none", **changes})
        rows = run(deck(["agent-deck", "list", "--json"], timeout=5)).data
        return word_of(parse_session(next(r for r in rows if r["title"] == "dev-idle"), "hera", None), Around(), "UTC")[1]
    assert [reads(substate="account-blocked"), reads(substate="model-unavailable"), reads(substate="unknown-exit"),
            reads(status="error"), reads(status="zzz"), reads(substate="model-limit"), reads(status="starting"),
            reads(substate="background-work", background="agent:Explore"), reads(substate="background-work", background="teammate"),
            reads(substate="background-work", background="monitor"), reads(substate="watching", background="watcher"),
            reads(substate="interactive-menu")] == [
        "account_blocked", "model_unavailable", "exited_unknown", "error", "status_unknown", "model_limit", "starting",
        "background_agent", "background_work", "at_prompt_monitor", "at_prompt_watcher", "menu_open"]


# Everything below goes beyond the three tests above: what the command prints and says, each key's values, the two
# other setters, the live state's clearing, and the files as they are left.

def set_cli(tmp_path, capsys, *words):
    """`dev-fleet set` with `words` on the development state at `tmp_path`: its exit, and what it printed and said."""
    capsys.readouterr()
    code = main([*DEV(tmp_path), "dev-fleet", "set", *words])
    return code, *capsys.readouterr()

def test_dev_fleet_set_prints_what_it_wrote_as_one_line_of_json_and_says_why_it_refuses(tmp_path, capsys):
    cfg = dev_state(tmp_path); ask = lambda *words: set_cli(tmp_path, capsys, *words)
    code, out, err = ask("dev-idle", "status=running", "substate=running")
    assert (code, err, out.count("\n")) == (0, "", 1) and json.loads(out) == fleet_doc(cfg)["sessions"][5] == {
        **fleet._listed_row(fleet.LISTED[0], fleet_doc(cfg)["sessions"][5]["last_activity_at"]), "status": "running",
        "substate": "running"}
    assert ask("--remote", "dev-remote", "reachable=false") == (0, '{"name": "dev-remote", "reachable": false}\n', "")
    assert ask("--remote", "dev-remote", "reachable=true") == (0, '{"name": "dev-remote", "reachable": true}\n', "")
    assert ask("--mail", "paused=true") == (0, '{"paused": true}\n', "") and fleet_doc(cfg)["mail"]["paused"] is True
    assert ask("--mail", "paused=false") == (0, '{"paused": false}\n', "") and fleet_doc(cfg)["mail"]["paused"] is False
    before = fleet_doc(cfg)
    for words, why in (
            ((), "dev-fleet set takes a session's title and its changes, each <key>=<value>"),
            (("dev-idle",), "nothing to set on dev-idle: dev-fleet set takes one <key>=<value> or more, of status, "
                            "substate, detail, background, archived"),
            (("dev-idle", "colour=red"), "colour is no key of a session's row: dev-fleet set takes status, substate, "
                                         "detail, background, archived"),
            (("dev-idle", "running"), "running is no <key>=<value>"),
            (("dev-idle", "=running"), "=running is no <key>=<value>"),
            (("dev-idle", "status=idle", "status=running"), "status is given twice"),
            (("dev-idle", "archived=maybe"), "archived takes true or false, not maybe"),
            (("dev-idle", "archived=True"), "archived takes true or false, not True"),
            (("dev-idle", "status="), "status takes agent-deck's word for one, as running"),
            (("dev-idle", "substate="), "substate takes agent-deck's word for one, as background-work, or none"),
            (("dev-idle", "background="), "background takes <kind>, <kind>:<task> or none"),
            (("dev-idle", "background=agent:"), "background takes <kind>, <kind>:<task> or none"),
            (("dev-idle", "background=:Explore"), "background takes <kind>, <kind>:<task> or none"),
            (("no-such", "status=idle"), "the fixture fleet lists no no-such"),
            (("dev-remote-shell", "background=bash"), "background is hera's rows' alone: a remote's row carries no "
                                                      "background_work"),
            (("--remote", "other", "reachable=true"), "the fixture fleet has no remote other"),
            (("--remote", "dev-remote", "status=idle"), "dev-fleet set --remote takes reachable=<true or false> alone"),
            (("--remote", "dev-remote"), "dev-fleet set --remote takes reachable=<true or false> alone"),
            (("--remote", "dev-remote", "reachable=true", "reachable=false"), "reachable is given twice"),
            (("--remote", "dev-remote", "reachable=yes"), "reachable takes true or false, not yes"),
            (("--mail",), "dev-fleet set --mail takes paused=<true or false> alone"),
            (("--mail", "paused=true", "status=idle"), "dev-fleet set --mail takes paused=<true or false> alone"),
            (("--mail", "paused=1"), "paused takes true or false, not 1"),
            (("--mail", "--remote", "dev-remote", "reachable=false"), "dev-fleet set takes --remote or --mail, not both")):
        assert ask(*words) == (1, "", why + "\n") and fleet_doc(cfg) == before, words

def test_each_key_of_a_set_writes_the_row_as_agent_deck_would_list_it(tmp_path):
    cfg = dev_state(tmp_path); first = fleet_doc(cfg); idle = dict(first["sessions"][5])
    change = lambda **changes: fleet.set_session(cfg, "dev-idle", changes)
    assert change(detail="1 shell") == {**idle, "substate_detail": "1 shell"} == fleet_doc(cfg)["sessions"][5]
    assert change(detail="") == idle and change(detail="") == idle                # a key that is not there stays out
    assert change(background="bash") == {**idle, "background_work": {"kind": "bash", "source": "pane"}}
    assert change(background="workflow:a: b")["background_work"] == {"kind": "workflow", "task": "a: b", "source": "pane"}
    assert change(background="none") == idle and change(background="none") == idle
    assert change(archived="true") == {**idle, "archived": True} and change(archived="false") == idle
    assert change(substate="none") == {k: v for k, v in idle.items() if k != "substate"}
    assert change(substate="idle-at-empty-prompt", status="waiting") == idle
    assert change(status="none")["status"] == "none"                             # `none` is a word like any other here
    change(status="waiting")
    # nothing else of the file moved: the other rows, the remote, the outputs, the conductors and the mail
    assert fleet_doc(cfg) == first
    # a remote's row takes every key but `background`, and a pane fixture's row every key
    there = fleet.set_session(cfg, "dev-remote-workflow", {"status": "waiting", "substate": "none", "detail": "",
                                                           "archived": "true"})
    assert there == fleet_doc(cfg)["remotes"][0]["sessions"][0] == {
        "id": REMOTE_ID, "title": "dev-remote-workflow", "group": "dev-fleet", "tool": "claude", "status": "waiting",
        "last_activity_at": there["last_activity_at"], "archived": True}
    menu = fleet.set_session(cfg, "dev-menu", {"substate": "none", "background": "watcher"})
    assert "substate" not in menu and menu["background_work"] == {"kind": "watcher", "source": "pane"}
    assert menu["tmux_session"] == first["sessions"][0]["tmux_session"]
    # a pane fixture whose row names no substate asks nothing, and is no open menu to a send
    assert talkback.live_substate(cfg.state_dir, MENU_ID, menu) is None
    # the file as `write_fleet` leaves one: mode 0600, and no temporary file beside it
    path = cfg.state_dir / "fleet" / "fleet.json"
    assert stat.S_IMODE(path.stat().st_mode) == 0o600 and path.read_text() == json.dumps(fleet_doc(cfg), indent=1)
    assert sorted(p.name for p in path.parent.iterdir() if p.is_file()) == ["fleet.json"]

@pytest.mark.parametrize("changes,why", [({}, "nothing to set on dev-idle"), ({"colour": "red"}, "colour is no key"),
                                         ({"status": "running", "exit_code": "1"}, "exit_code is no key"),
                                         ({"archived": "yes"}, "archived takes true or false, not yes")])
def test_a_set_that_is_refused_writes_nothing_and_clears_no_live_state(tmp_path, changes, why):
    cfg = dev_state(tmp_path); path = cfg.state_dir / "fleet" / "fleet.json"; before = (path.read_text(), path.stat().st_mtime_ns)
    talkback.write_live(cfg.state_dir, IDLE_ID, status="running", substate="running")
    with pytest.raises(fleet.FleetError, match=why):
        fleet.set_session(cfg, "dev-idle", changes)
    assert (path.read_text(), path.stat().st_mtime_ns) == before
    assert talkback.read_live(cfg.state_dir, IDLE_ID) == {"status": "running", "substate": "running"}

def test_set_remote_and_set_mail_write_their_one_value_and_nothing_else(tmp_path):
    cfg = dev_state(tmp_path); first = fleet_doc(cfg); deck = stand_in_runner(cfg)
    assert fleet.set_remote(cfg, "dev-remote", reachable=False) is None
    assert fleet_doc(cfg) == {**first, "remotes": [{**first["remotes"][0], "reachable": False}]}
    assert run(deck(["agent-deck", "remote", "sessions", "dev-remote", "--json", "--with-errors"], timeout=5)).data == UNREACHABLE
    fleet.set_remote(cfg, "dev-remote", reachable=True)
    assert fleet.set_mail(cfg, paused=True) is None and fleet_doc(cfg) == {**first, "mail": {**first["mail"], "paused": True}}
    fleet.set_mail(cfg, paused=False)
    assert fleet_doc(cfg) == first
    with pytest.raises(fleet.FleetError, match="the fixture fleet has no remote hera"):
        fleet.set_remote(cfg, "hera", reachable=False)
    # a fleet whose files an earlier build wrote, with no `mail`, and one that is not written
    rewritten(cfg, lambda doc: doc.pop("mail"))
    with pytest.raises(fleet.FleetError, match="holds no mail: run dev-fleet down, then dev-fleet up"):
        fleet.set_mail(cfg, paused=True)
    (cfg.state_dir / "fleet" / "fleet.json").unlink()
    for call in (lambda: fleet.set_mail(cfg, paused=True), lambda: fleet.set_remote(cfg, "dev-remote", reachable=False),
                 lambda: fleet.set_session(cfg, "dev-idle", {"status": "running"}),
                 lambda: fleet.set_words(cfg, ["dev-idle", "status=running"])):
        with pytest.raises(fleet.FleetError, match="the fixture fleet is not written: run dev-fleet up first"):
            call()
    assert not (cfg.state_dir / "fleet" / "fleet.json").exists()

@pytest.mark.parametrize("call", [lambda cfg: fleet.set_session(cfg, "dev-idle", {"status": "running"}),
                                  lambda cfg: fleet.set_session(cfg, "dev-idle", {}),
                                  lambda cfg: fleet.set_remote(cfg, "dev-remote", reachable=False),
                                  lambda cfg: fleet.set_mail(cfg, paused=True),
                                  lambda cfg: fleet.set_words(cfg, ["dev-idle", "status=running"]),
                                  lambda cfg: fleet.set_words(cfg, ["dev-idle", "colour"])])
def test_the_setters_refuse_production_s_configuration_before_they_read_a_word(tmp_path, call):
    (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "127.0.0.2"\nconductor_dir = "{tmp_path / "c"}"\n')
    with pytest.raises(fleet.FleetError, match="--env dev"):
        call(load_config("prod", state_dir=tmp_path))
    assert [path.name for path in tmp_path.iterdir()] == ["gateway.toml"]

def test_clear_live_takes_its_keys_out_and_writes_nothing_where_there_is_nothing_to_take(tmp_path):
    cfg = dev_state(tmp_path); live = cfg.state_dir / "fleet" / "live" / f"{IDLE_ID}.json"
    talkback.clear_live(cfg.state_dir, IDLE_ID, ("status", "substate"))
    assert not live.exists()                                                     # no live state: none is made
    talkback.write_live(cfg.state_dir, IDLE_ID, response="said", form=None)
    written = live.stat().st_mtime_ns
    talkback.clear_live(cfg.state_dir, IDLE_ID, ("status", "substate"))
    assert live.stat().st_mtime_ns == written                                    # none of the keys: not written again
    talkback.write_live(cfg.state_dir, IDLE_ID, status="running", substate="running", last_activity_at="2026-11-13T05:10:00Z")
    talkback.clear_live(cfg.state_dir, IDLE_ID, ("status", "substate"))
    kept = talkback.read_live(cfg.state_dir, IDLE_ID)
    assert kept.keys() == {"response", "response_at", "form", "last_activity_at"} and kept["response"] == "said"
    assert stat.S_IMODE(live.stat().st_mode) == 0o600 and [p.name for p in live.parent.iterdir()] == [live.name]
    talkback.clear_live(cfg.state_dir, IDLE_ID, ("response", "response_at", "form", "last_activity_at"))
    assert talkback.read_live(cfg.state_dir, IDLE_ID) == {}
    with pytest.raises(ValueError, match="not a live key: colour"):
        talkback.clear_live(cfg.state_dir, IDLE_ID, ("status", "colour"))

def test_a_set_clears_the_live_status_and_substate_of_a_remote_s_session_too_and_of_no_other_session(tmp_path):
    cfg = dev_state(tmp_path); deck = stand_in_runner(cfg)
    for session in (REMOTE_ID, IDLE_ID):
        talkback.write_live(cfg.state_dir, session, status="waiting", substate="idle-at-empty-prompt")
    fleet.set_session(cfg, "dev-remote-workflow", {"detail": "1 shell"})         # whatever the keys it sets
    assert talkback.read_live(cfg.state_dir, REMOTE_ID) == {}
    assert talkback.read_live(cfg.state_dir, IDLE_ID) == {"status": "waiting", "substate": "idle-at-empty-prompt"}
    rows = run(deck(["agent-deck", "remote", "sessions", "dev-remote", "--json", "--with-errors"], timeout=5)).data["sessions"]
    assert (rows[0]["status"], rows[0]["substate"], rows[0]["substate_detail"]) == ("running", "background-work", "1 shell")


# The fix wave after the dashboard's whole-branch review, slice C: the development fleet and the documents.

from agent_inbox.readers.said import SaidReader
from tests.helpers import make_ctx

def earlier_fleet(doc, lacking):
    """fleet.json's `doc` as a build before this one wrote it: without the key `lacking`, or, for `outputs`, with each
    session's output the bare string that phase 2A wrote; `2A` is all of them at once, as hera's own development
    state held it."""
    if lacking == "2A":
        return earlier_fleet({key: doc[key] for key in ("sessions", "outputs", "conductors")}, "outputs")
    if lacking == "outputs":
        return {**doc, "outputs": {session: output["content"] for session, output in doc["outputs"].items()}}
    return {key: value for key, value in doc.items() if key != lacking}


@pytest.mark.parametrize("lacking", ["remotes", "conductors_enabled", "mail", "outputs", "2A"])
@pytest.mark.parametrize("argv", [["list", "--json"], ["remote", "list", "--json"], ["conductor", "status", "--json"],
                                  ["session", "output", "--json", IDLE_ID]])
def test_the_stand_in_refuses_an_earlier_builds_fleet_in_one_line_and_no_traceback(tmp_path, capsys, monkeypatch,
                                                                                   lacking, argv):  # M8 of the review
    cfg = dev_state(tmp_path); path = cfg.state_dir / "fleet" / "fleet.json"
    monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    path.write_text(json.dumps(earlier_fleet(fleet_doc(cfg), lacking)))
    code, (out, err) = fake_cli.main(argv), capsys.readouterr()      # a KeyError or a TypeError here is the traceback
    assert (code, out) == (2, "") and err == (f"agent-deck (development fleet): {path} is not a fleet this build "
                                              "wrote: run dev-fleet down, then dev-fleet up\n")


@pytest.mark.parametrize("doc", ["[]", "{}", '{"sessions": {}}', "null"])
def test_the_stand_in_refuses_a_fleet_json_that_is_no_fleets_object(tmp_path, capsys, monkeypatch, doc):
    cfg = dev_state(tmp_path); monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    (cfg.state_dir / "fleet" / "fleet.json").write_text(doc)
    assert fake_cli.main(["list", "--json"]) == 2
    said = capsys.readouterr()
    assert said.out == "" and said.err.count("\n") == 1 and "run dev-fleet down, then dev-fleet up" in said.err


def test_a_fleet_whose_files_hold_no_mail_is_not_this_builds(tmp_path):         # M8: `up` refuses beside such a fleet
    cfg = dev_state(tmp_path)
    assert fleet._written(cfg)
    for lacking in ("mail", "remotes"):
        doc = fleet_doc(cfg)
        rewritten(cfg, lambda doc: doc.pop(lacking))
        assert not fleet._written(cfg), lacking
        (cfg.state_dir / "fleet" / "fleet.json").write_text(json.dumps(doc))
    assert fleet._written(cfg)


def test_the_gateways_said_time_moves_when_a_fixture_says_the_same_words_again(tmp_path, monkeypatch):   # M9
    # dev-positron's every reply is `Noted.` (`talkback._ANY`): the said read asks by `--if-version`, and keeps what it
    # has on `unchanged`, so the second reply's time is served only if the stand-in's version moved with it
    ctx = make_ctx(tmp_path, "dev"); fleet.write_fleet(ctx.cfg); deck = stand_in_runner(ctx.cfg)
    ctx.run = deck; ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=deck); run(ctx.catalog.refresh_local())
    session = ctx.catalog.session(POSITRON_ID); reader = SaidReader(ctx)
    wall = SimpleNamespace(time=lambda: 1794090010.0, strftime=time.strftime, gmtime=time.gmtime)
    monkeypatch.setattr(talkback, "time", wall)                                  # 2026-11-07T22:20:10Z
    def read():
        ctx.clock.advance(61); run(reader.ensure([session], fresh_s=60)); kept = reader.get(POSITRON_ID)
        return kept.said, kept.at, kept.as_of == ctx.clock.now()
    assert read()[0] == "The fixture evaluation passed on every lane."
    # amended for phase 2D, Task 11: each reply said as the stand-in's send says one, a record in the transcript
    # with the live response (`said`): the version is the transcript's, which the record moves
    said(ctx.cfg, "dev-positron", talkback.scripted_reply("dev-positron", 0))
    assert read() == ("Noted.", 1794090010.0, True) == read()                    # read, and then unchanged
    wall.time = lambda: 1794090070.5
    said(ctx.cfg, "dev-positron", talkback.scripted_reply("dev-positron", 1))
    assert read() == ("Noted.", 1794090070.5, True)                              # the same words, said a minute later


from tests.helpers import CONTRACTS


def c4_6(bullet):
    """The one bullet of the contracts' C4.6 that begins `- **<bullet>`, as written, on its one line."""
    section = CONTRACTS.read_text(encoding="utf-8").split("\n### 4.6 ")[1].split("\n## ")[0]
    (line,) = [line for line in section.splitlines() if line.startswith(f"- **{bullet}")]
    return line


def test_c4_6_says_what_the_fleet_writes_what_its_stand_in_answers_and_what_set_takes(tmp_path, capsys, monkeypatch):
    # M13 of the dashboard's whole-branch review: four sentences of C4.6 trailed the build. Each is read here, by the
    # build's own names, beside the behaviour it states.
    cfg = dev_state(tmp_path); doc = fleet_doc(cfg); monkeypatch.setenv("AGENT_INBOX_STATE", str(tmp_path))
    # (1) fleet.json: every key it holds, and the conductors, dev-ops's among them
    written = c4_6("`fleet.json`")
    assert all(f"`{key}`" in written for key in doc) and len(doc) == 6
    conductors = written.split("`conductors`,")[1].split("`conductors_enabled`")[0]
    assert "the director's" in conductors and "each steward's" in conductors and f"`{fleet.OPS}`'s" in conductors
    assert [c["name"] for c in doc["conductors"]] == list(fleet.CONDUCTORS) and fleet.OPS in fleet.CONDUCTORS
    # (2) a last response's time is its live `response_at` before `outputs`' own; amended for phase 2D, Task 11: its
    # version is the transcript's, as C4.6's later bullet says, so the same words said again are another version
    # by the record that says them, and a session with no transcript, as dev-idle, carries none
    deck = c4_6("agent-deck's stand-in")
    assert "`response_at`" in deck and "`outputs`" in deck and "another version" in deck
    version = c4_6("The stand-in's `content_version`.")
    assert "the size and the modification time of the session's transcript file" in version
    before = answered(capsys, "session", "output", "--json", IDLE_ID)[1]
    assert before["timestamp"] == doc["outputs"][IDLE_ID]["timestamp"]
    talkback.write_live(cfg.state_dir, IDLE_ID, response=doc["outputs"][IDLE_ID]["content"])
    after = answered(capsys, "session", "output", "--json", IDLE_ID)[1]
    assert after["timestamp"] == talkback.read_live(cfg.state_dir, IDLE_ID)["response_at"] != before["timestamp"]
    assert after["content"] == before["content"] and "content_version" not in before and "content_version" not in after
    first = answered(capsys, "session", "output", "--json", PROSE_ID)[1]
    said(cfg, "dev-prose", first["content"])
    again = answered(capsys, "session", "output", "--json", PROSE_ID)[1]
    assert again["content"] == first["content"] and again["content_version"] != first["content_version"]
    # (3) a session with no pane, and every other call through a remote
    assert "no pane" in deck and "`tmux_session`" in deck and "any other call through a remote" in deck
    assert "tmux_session" not in doc["sessions"][5] and doc["sessions"][5]["id"] == IDLE_ID
    assert answered(capsys, "session", "output", "--pane", "--json", IDLE_ID)[1]["content"] == after["content"]
    send = ["session", "send", "--json", "--no-tag", "--message-file", "-", "--", IDLE_ID]
    assert answered(capsys, *send) == (2, "")
    for through in (["session", "show", "--json", REMOTE_ID], ["list", "--json"], ["session", "send", "--json", REMOTE_ID]):
        assert answered(capsys, "remote", "dev-remote", *through) == (2, "")
    # (4) `dev-fleet set`: every key it takes, one or more, its two words for none, and what it prints and clears
    sets = c4_6("`agent-inbox --env dev dev-fleet set`")
    assert all(f"`{key}=<" in sets for key in fleet.SESSION_KEYS) and "one assignment or more" in sets
    assert "`none`" in sets and "empty" in sets and "one line of JSON" in sets and "live `status` and `substate`" in sets
    talkback.write_live(cfg.state_dir, IDLE_ID, status="running", substate="running")
    assert set_cli(tmp_path, capsys, "dev-idle")[0] == 1                           # no assignment: refused
    code, out, err = set_cli(tmp_path, capsys, "dev-idle", "substate=none", "detail=")
    assert (code, err, out.count("\n")) == (0, "", 1) and json.loads(out) == fleet_doc(cfg)["sessions"][5]
    assert "substate" not in json.loads(out) and "substate_detail" not in json.loads(out)
    assert not {"status", "substate"} & set(talkback.read_live(cfg.state_dir, IDLE_ID))


@needs_tmux
def test_down_touches_no_file_and_the_next_up_writes_the_fleet_again_and_keeps_the_directors_directory(tmp_path):
    # M11 of the dashboard's whole-branch review, as the README's step 8 says it
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        state = data_dir(cfg) / "state.json"
        state.write_text(json.dumps({**json.loads(state.read_text()), "kept": 1}))
        fleet.set_session(cfg, "dev-idle", {"status": "running", "substate": "running"})
        talkback.write_live(cfg.state_dir, IDLE_ID, response="said since")
        steward = stewards_dir(cfg) / "dev-steward"
        assert respond(steward, "dev-1 A", time.time()).startswith("applied dev-1 A")
        files = lambda: {path: path.read_bytes() for path in sorted((tmp_path / "fleet").rglob("*")) if path.is_file()}
        kept = files(); director = sorted(path.name for path in data_dir(cfg).iterdir())
        fleet.down(cfg)
        assert files() == kept and fleet.status(cfg)["sessions"] == 0            # the server killed, and nothing else
        assert fleet.up(cfg)["sessions"] == 5
        # the fleet's files written again: the set, what was said since and the steward's D-3 are gone
        assert listed(tmp_path, "dev-idle") == fleet._listed_row(fleet.LISTED[0], listed(tmp_path, "dev-idle")["last_activity_at"])
        assert talkback.read_live(cfg.state_dir, IDLE_ID) == {}
        assert "D-3" not in (steward / "DECISIONS.md").read_text() and "waiting-john=1" in (steward / "STATUS").read_text()
        # the director's directory kept: its stores, and what else state.json held, the fleet's two sections seeded anew
        assert sorted(path.name for path in data_dir(cfg).iterdir()) == director
        assert json.loads(state.read_text())["kept"] == 1
    finally:
        fleet.down(cfg)


# Phase 2D, Task 1: `dev-fleet set <title> hold=<reason>` (C4.6, C8.10), the fixture session's withheld key, which the
# scanner's stand-in pages as a `held` entry of each pass until `hold=none`.

def quiet_askers(tmp_path):
    """The fleet's three askers answered in their live state, so that `fleet.questions` reads no pane and needs no
    tmux server."""
    for session_id in (MENU_ID, PERMISSION_ID):
        talkback.write_live(tmp_path, session_id, substate="idle-at-empty-prompt")
    talkback.write_live(tmp_path, PROSE_ID, response=scripted_reply("dev-prose", 0))

def test_dev_fleet_set_hold_pages_a_held_key_and_none_ends_it(tmp_path, capsys):
    cfg = dev_state(tmp_path); ask = lambda *words: set_cli(tmp_path, capsys, *words)
    quiet_askers(tmp_path)
    held = lambda reason: [{"where": "local/dev-limited", "session": listed(tmp_path, "dev-limited"), "text": "",
                            "question": reason, "kind": "held"}]
    assert fleet.holds(cfg) == [] and "holds" not in fleet_doc(cfg)              # a fleet as written holds no key
    row = listed(tmp_path, "dev-limited")
    code, out, err = ask("dev-limited", "hold=a", "draft")                       # `dev-fleet set dev-limited hold=a draft`
    assert (code, err, out.count("\n")) == (0, "", 1) and json.loads(out) == {"session": row, "hold": "a draft"}
    assert fleet_doc(cfg)["holds"] == {"dev-limited": "a draft"} and listed(tmp_path, "dev-limited") == row
    assert fleet.holds(cfg) == held("a draft")
    assert [entry["kind"] for entry in fleet.questions(cfg)] == ["stall", "held"] and fleet.questions(cfg)[-1]["kind"] == "held"
    # `hold=` is the line's last assignment: every word after it is the reason's, a <key>=<value> among them
    code, out, err = ask("dev-limited", "status=waiting", "hold=a", "draft", "key=value")
    assert (code, err) == (0, "") and json.loads(out) == {"session": listed(tmp_path, "dev-limited"), "hold": "a draft key=value"}
    assert fleet.holds(cfg) == held("a draft key=value") and listed(tmp_path, "dev-limited")["status"] == "waiting"
    assert ask("dev-limited", "hold=one quoted word")[0] == 0 and fleet.holds(cfg) == held("one quoted word")
    # a second session's hold stands beside it, in the order of hera's rows; an archived session's is not paged
    assert ask("dev-idle", "hold=a menu is open")[0] == 0
    assert [(entry["where"], entry["question"]) for entry in fleet.holds(cfg)] == [
        ("local/dev-idle", "a menu is open"), ("local/dev-limited", "one quoted word")]
    assert ask("dev-idle", "archived=true")[0] == 0 and fleet.holds(cfg) == held("one quoted word")
    assert ask("dev-idle", "archived=false", "hold=none")[0] == 0 and fleet_doc(cfg)["holds"] == {"dev-limited": "one quoted word"}
    code, out, err = ask("dev-limited", "hold=none")
    assert (code, err) == (0, "") and json.loads(out) == {"session": listed(tmp_path, "dev-limited"), "hold": None}
    assert fleet.holds(cfg) == [] and "holds" not in fleet_doc(cfg) and fleet.questions(cfg)[-1]["kind"] == "stall"
    assert ask("dev-limited", "hold=none")[0] == 0 and "holds" not in fleet_doc(cfg)   # none to end: none written

def test_a_hold_is_refused_for_a_remote_for_mail_and_out_of_its_form_and_writes_nothing(tmp_path, capsys):
    cfg = dev_state(tmp_path); ask = lambda *words: set_cli(tmp_path, capsys, *words)
    assert ask("dev-limited", "hold=a draft")[0] == 0
    before = fleet_doc(cfg)
    alone = "hold is a session of hera's alone: dev-fleet set takes it with neither --remote nor --mail"
    for words, why in (
            (("--remote", "dev-remote", "hold=x"), alone),
            (("--remote", "dev-remote", "reachable=false", "hold=x", "y"), alone),
            (("--mail", "hold=x"), alone),
            (("--mail", "paused=true", "hold=x"), alone),
            (("dev-remote-shell", "hold=x"), "hold is hera's rows' alone: the scanner's stand-in pages no remote's session"),
            (("no-such", "hold=x"), "the fixture fleet lists no no-such"),
            (("dev-limited", "hold="), "hold takes the reason the key is withheld for, or none"),
            (("dev-limited", "colour=red", "hold=x"), "colour is no key of a session's row: dev-fleet set takes status, "
                                                      "substate, detail, background, archived"),
            (("dev-limited", "status=", "hold=x"), "status takes agent-deck's word for one, as running"),
            (("dev-limited", "running", "hold=x"), "running is no <key>=<value>")):
        assert ask(*words) == (1, "", why + "\n") and fleet_doc(cfg) == before, words

# The coordinator's task of 2026-12-01, for the page's cases of an answer that was not delivered (C8.21):
# `dev-fleet set <title> undelivered=<cause>`, under which the development gateway keeps a tap's answer to that
# session from its executor, for that cause, as production's own causes do; `undelivered=none` ends it.

def test_dev_fleet_set_undelivered_names_the_cause_a_sessions_answers_are_kept_for_and_none_ends_it(tmp_path, capsys):
    cfg = dev_state(tmp_path); ask = lambda *words: set_cli(tmp_path, capsys, *words)
    before = fleet_doc(cfg); menu, prose = fleet.session_id(cfg, "dev-menu"), fleet.session_id(cfg, "dev-prose")
    assert "undelivered" not in before and fleet.undelivered(cfg, menu) is None   # a fleet as written holds none back
    code, out, err = ask("dev-menu", "undelivered=at_terminal")
    assert (code, err, out.count("\n")) == (0, "", 1)
    assert json.loads(out) == {"session": listed(tmp_path, "dev-menu"), "undelivered": "at_terminal"}
    assert fleet_doc(cfg) == {**before, "undelivered": {"dev-menu": "at_terminal"}}   # the row as it was: one key more
    assert fleet.undelivered(cfg, menu) == "at_terminal" and fleet.undelivered(cfg, prose) is None
    assert fleet.undelivered(cfg, None) is None and fleet.undelivered(cfg, "no-such-id") is None
    assert ask("dev-menu", "undelivered=box_open")[0] == 0 and ask("dev-remote-shell", "undelivered=scrolled")[0] == 0
    assert fleet_doc(cfg)["undelivered"] == {"dev-menu": "box_open", "dev-remote-shell": "scrolled"}
    assert fleet.undelivered(cfg, fleet.session_id(cfg, "dev-remote-shell")) == "scrolled"    # a remote's session too
    code, out, err = ask("dev-idle", "status=running", "undelivered=target_paused")           # with a change of its row
    assert (code, err) == (0, "") and json.loads(out) == {"session": listed(tmp_path, "dev-idle"),
                                                           "undelivered": "target_paused"}
    assert listed(tmp_path, "dev-idle")["status"] == "running"
    code, out, err = ask("dev-menu", "undelivered=none")
    assert (code, err) == (0, "") and json.loads(out) == {"session": listed(tmp_path, "dev-menu"), "undelivered": None}
    assert fleet.undelivered(cfg, menu) is None and "dev-menu" not in fleet_doc(cfg)["undelivered"]
    assert ask("dev-remote-shell", "undelivered=none")[0] == 0 and ask("dev-idle", "undelivered=none")[0] == 0
    assert "undelivered" not in fleet_doc(cfg)                                    # none left: the key is gone
    assert ask("dev-menu", "undelivered=none")[0] == 0 and "undelivered" not in fleet_doc(cfg)


def test_an_undelivered_out_of_its_form_is_refused_and_one_that_the_file_holds_so_keeps_nothing_back(tmp_path, capsys):
    cfg = dev_state(tmp_path); ask = lambda *words: set_cli(tmp_path, capsys, *words)
    before = fleet_doc(cfg); menu = fleet.session_id(cfg, "dev-menu")
    takes = "undelivered takes the cause of an answer that was not delivered, as at_terminal or box_open, or none, not "
    for words, why in ((("dev-menu", "undelivered=never"), takes + "never"),
                       (("dev-menu", "undelivered="), takes.removesuffix(", not ") + ": it is given none"),
                       (("dev-menu", "undelivered=moved"), takes + "moved"),          # its line names a row, and none is known
                       (("no-such", "undelivered=at_terminal"), "the fixture fleet lists no no-such"),
                       (("--remote", "dev-remote", "undelivered=at_terminal"),
                        "dev-fleet set --remote takes reachable=<true or false> alone"),
                       (("--mail", "undelivered=at_terminal"), "dev-fleet set --mail takes paused=<true or false> alone")):
        assert ask(*words) == (1, "", why + "\n") and fleet_doc(cfg) == before, words
    path = cfg.state_dir / "fleet" / "fleet.json"
    for held in ([], "at_terminal", {"dev-menu": 5}, {"dev-menu": "never"}, {"dev-menu": None}, {"dev-prose": "at_terminal"}):
        path.write_text(json.dumps({**before, "undelivered": held}))
        assert fleet.undelivered(cfg, menu) is None, held
    for whole in ("", "[]", "{}", json.dumps({"sessions": "rows"}), json.dumps({"sessions": [5], "undelivered": {"x": "y"}})):
        path.write_text(whole)                                                    # a fleet.json that is no fleet's
        assert fleet.undelivered(cfg, menu) is None, whole


def test_production_takes_no_undelivered_and_reads_none_whatever_a_file_under_its_state_holds(tmp_path, capsys):
    (tmp_path / "dev").mkdir()
    dev = dev_state(tmp_path / "dev"); menu = fleet.session_id(dev, "dev-menu")
    assert fleet.set_words(dev, ["dev-menu", "undelivered=at_terminal"])["undelivered"] == "at_terminal"
    prod_dir = tmp_path / "prod"
    shutil.copytree(tmp_path / "dev" / "fleet", prod_dir / "fleet")               # the very file, under production's state
    (prod_dir / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "127.0.0.2"\nconductor_dir = "{tmp_path / "c"}"\n')
    prod = load_config("prod", state_dir=prod_dir)
    assert fleet.undelivered(dev, menu) == "at_terminal" and fleet.undelivered(prod, menu) is None
    held = (prod_dir / "fleet" / "fleet.json").read_bytes()
    for words in (["dev-menu", "undelivered=at_terminal"], ["dev-menu", "undelivered=none"]):
        assert main(["--env", "prod", "--state-dir", str(prod_dir), "dev-fleet", "set", *words]) == 1
        assert capsys.readouterr() == ("", "the fixture fleet is the development gateway's: run it with --env dev\n")
    assert (prod_dir / "fleet" / "fleet.json").read_bytes() == held               # and nothing was written


def test_a_hold_is_refused_by_production_s_configuration(tmp_path, capsys):
    # development-only code has no path in production: exit 1, the reason on stderr, and nothing written
    (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "127.0.0.2"\nconductor_dir = "{tmp_path / "c"}"\n')
    for words in (["dev-limited", "hold=a draft"], ["dev-limited", "hold=none"], ["dev-limited", "status=waiting", "hold=x"],
                  ["--remote", "dev-remote", "hold=x"], ["--mail", "hold=x"]):
        assert main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", "set", *words]) == 1
        assert capsys.readouterr() == ("", "the fixture fleet is the development gateway's: run it with --env dev\n")
    with pytest.raises(fleet.FleetError, match="--env dev"):
        fleet.holds(load_config("prod", state_dir=tmp_path))
    assert [path.name for path in tmp_path.iterdir()] == ["gateway.toml"]

def test_a_hold_alone_leaves_the_row_and_the_sessions_live_state_as_they_were(tmp_path):
    # the row is not changed, so what the session's pane last said of its status and substate still stands
    cfg = dev_state(tmp_path); menu = fleet.session_id(cfg, "dev-menu"); row = listed(tmp_path, "dev-menu")
    talkback.write_live(cfg.state_dir, menu, status="waiting", substate="idle-at-empty-prompt")
    assert fleet.set_words(cfg, ["dev-menu", "hold=a", "menu is open"]) == {"session": row, "hold": "a menu is open"}
    assert talkback.read_live(cfg.state_dir, menu) == {"status": "waiting", "substate": "idle-at-empty-prompt"}
    assert fleet.set_words(cfg, ["dev-menu", "status=running", "hold=none"])["hold"] is None
    assert talkback.read_live(cfg.state_dir, menu) == {} and "holds" not in fleet_doc(cfg)

def test_holds_reads_nothing_of_a_holds_that_is_out_of_its_form(tmp_path):
    cfg = dev_state(tmp_path); path = cfg.state_dir / "fleet" / "fleet.json"
    for holds in ([], "x", {"dev-limited": 5}, {"no-such": "x"}):
        path.write_text(json.dumps({**fleet_doc(cfg), "holds": holds}))
        assert fleet.holds(cfg) == [], holds

@needs_tmux
def test_a_set_hold_is_in_each_pass_of_the_stand_in_as_the_scanner_writes_one_until_none_ends_it(tmp_path):
    # the whole of the fleet's part: `dev-fleet set` to fleet.json, `scan` to the launcher's `dev-scan`, and the pass
    # as `readers.scanstate` reads it, a held page keyed by the session's id whose hold the pass carries
    cfg = approve_stub_copy(dev(tmp_path), DEV_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        quiet_askers(tmp_path)
        limited = listed(tmp_path, "dev-limited")["id"]
        passed = lambda: parse_view(json.loads((data_dir(cfg) / "state.json").read_text()), 0, cfg.tz).pass_result
        fleet.set_words(cfg, ["dev-limited", "hold=a", "draft"])
        assert fleet.scan(cfg) == [None, None]                                   # the stall and the hold: no row for either
        first = passed()
        (page,) = [page for page in first.pages if page.kind == "held"]
        assert (page.where, page.detail, page.session_id) == (
            "local/dev-limited", "a draft; answer or recover it in the session.", limited)
        assert first.holds == {page.key}
        assert fleet.scan(cfg) == [None, None]
        again = passed()
        assert [p.key for p in again.pages if p.kind == "held"] == [page.key] and again.holds == {page.key}  # one hold
        fleet.set_words(cfg, ["dev-limited", "hold=none"])
        assert fleet.scan(cfg) == [None]
        assert passed().holds == frozenset() and [p.kind for p in passed().pages] == ["stall"]
        # J92: that stall is no item, and the Fleet's word for dev-stalled, Stale, is read from this pass itself
        view = parse_view(json.loads((data_dir(cfg) / "state.json").read_text()), 0, cfg.tz)
        sessions = {title: parse_session(listed(tmp_path, title), "hera", None) for title in ("dev-stalled", "dev-limited")}
        assert stalled(sessions["dev-stalled"], view) and not stalled(sessions["dev-limited"], view)
    finally:
        fleet.down(cfg)


# The notifier's Task 13b: a menu answered from its card, through the approved copy (rulings-2c.md, 8). The card is
# the gateway's own, posted to the fake Home Assistant; the tap is the fake's, as the package's answer automation
# posts one; and R1 is the director's, run by the launcher from the approved copy against the fixture fleet's pane.

from agent_inbox.config import HaConfig, parse_webhook
from agent_inbox.devfleet import fakeha
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.policy import DEBOUNCE_S
from agent_inbox.store import get_item, notification
from tests.helpers import HA_SECRET_SHA256, dialog_config, enrol, nothing_posted
from tests.test_e2e_dialog import Ahead, ticked
from tests.test_e2e_ha import accepted, bodies, joined, names

R1_WITHIN_S = 120.0  # R1's own call, a launcher's run that keys the pane and confirms it, on a loaded hera


@pytest.mark.hera
@pytest.mark.needs_r1r2
def test_a_menu_is_answered_from_its_card_through_the_approved_copy(tmp_path):
    cfg, _ = dialog_config(tmp_path)                # skipped while AGENT_INBOX_DIALOG_COMMIT is unset; the fleet is up
    ctx = None
    try:
        (row_id,) = fleet.register(cfg)             # the fixture menu registered, as the scanner registers one
        item_id = f"qna:{row_id}"
        ctx = build_context(cfg)
        # The notifier, as `ha_ctx` gives a context one: `dialog_config`'s gateway.toml holds no `ha_` key. An enrolled
        # iPhone, the configuration that names it with the test secret's hash, and the store's word that the notifier
        # was on, with that iPhone, before anything is stored.
        iphone = enrol(ctx)
        ctx.cfg = dataclasses.replace(ctx.cfg, ha=HaConfig(
            host="127.0.0.1", secret_sha256=HA_SECRET_SHA256, user_id=fakeha.USER, watch_id=fakeha.WATCH,
            iphone=iphone, webhook_pin=None, webhook_http=True))
        with txn(ctx.db):
            meta_set(ctx.db, "ha_on_since", repr(ctx.clock.now() - 1))
            meta_set(ctx.db, "ha_on_device", iphone)

        async def go():
            async with joined(ctx) as j:            # `ha-secret` written, and the fake's two files made
                ctx.notifier = Notifier(ctx, parse_webhook(fakeha.prepare(ctx.cfg)[1]), post=j.to_fake)
                await begun(ctx)
                await ticked(ctx, lambda: get_item(ctx.db, item_id) is not None)   # until its poll is stored
                tag = get_item(ctx.db, item_id)["tag"]
                await ctx.notifier.step()           # the poll is seen arriving,
                ctx.clock = Ahead(DEBOUNCE_S)       # and with the wall clock moved on, as the dialog's tests move it,
                await ctx.notifier.step()           # the next step is past the debounce: its card is posted
                # The clock stays ahead from here: the answer is the card's own only where it is made at or after
                # the moment the card was accepted (C7.9), as every answer of a running gateway is.
                card = fakeha.standing(ctx.cfg)[tag]
                assert names(card)[0] == "1" and card["buttons"][0]["auth"] is False
                answer_id = await accepted(ctx, await fakeha.tap(ctx.cfg, tag, "1", post=j.post), R1_WITHIN_S)
                await ctx.notifier.step()
                assert j.posted == [fakeha.ANSWER_PATH] and j.reports == []
                return tag, card, answer_id
        tag, card, answer_id = run(go())
        row = read_row(data_dir(cfg) / "discord-qna.sqlite3", row_id)   # the approved copy's own row
        assert (row.status, row.reply) == ("recorded", f"app:ha:iphone:{answer_id}")
        done = get_item(ctx.db, item_id)
        assert (done["state"], done["reason"]["text"], done["answer"]["receipt"]["state"]) == (
            "answered", "Answered 1 from the iPhone", "recorded")
        until_sync(lambda: "Using Strict (Recommended) for the evaluation." in fleet.capture(cfg, "dev-menu"))   # keyed
        # the fake's record holds the one card of the menu, and nothing after the tap of it
        assert [body for body in bodies(ctx.cfg) if body["tag"] == tag] == [card]
        last = fakeha.calls(ctx.cfg)[-1]
        assert (last["tap"]["tag"], last["tap"]["button"], last["status"], last["fallback"]) == (tag, "1", 202, None)
        assert fakeha.standing(ctx.cfg).get(tag) is None and notification(ctx.db, tag)["result"] == "sent"
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


# Phase 2E's handover, Task 6 (C8.7; rulings 10 and 14; Review Focus 1): the launcher stands Discord in for every
# development subcommand, so that the copy's own `save`, `publish` and `post` run in development and nothing of
# John's Discord is read or reached; `dev-bind`'s main-channel surface; `dev-later`. Each test that runs a copy
# holding `notify_discord.py` runs it under a HOME of its own with a canary settings file (`fake_home`) and under
# the recorder (`recorded`). No test calls `launcher.refuse_sockets` in its own process: an audit hook cannot be
# taken out again.

import launcher as launcher_module
from launcher import NO_CONFIG, REFUSED_SOCKET, STAND_IN_SETTINGS
from tests.helpers import fake_home, recorded

# A copy that tries what no development subcommand may. Its probe lives in `pi_goal_context.py`, one of the copy's
# six names (`routercopy.COPY_FILES`) and one that no stub uses otherwise, so that the same stubs serve an approved
# copy: it tries a socket, a name and `urlopen`, on loopback alone, and with `config` the settings file and the
# settings, and appends what each gave to `probes.jsonl` beside the copy's director/. `notify_discord` is imported
# at one module's top, `direct_threads.py`'s, as at 10abc17, and that top tries the settings file and the settings
# too, as no copy does at 10abc17 or 77796b7 and a later one may: the stand-in holds for a copy that reads at its
# import (ruling 10; the parked finding of Task 6).
# Its `direct_threads` keeps the tables with the columns that the gateway's reader reads, saves in the copy's three
# steps that matter here, and publishes each part that has no receipt through `api`, which is its own until the
# launcher stands it in. For the fleet's verbs (Task 7) it notes what `save` was given in `saved.json` beside its
# director/, as DEV_STUBS' does, with `human` and `kind` after them; it has DEV_STUBS' `identity_for`; and its
# `transcript` answers every read with the JSON object of `question.json` beside its director/, which a test writes.
# Its `discord_qna` makes the router store with a `messages` table, which the tripwires read (`helpers.nothing_posted`,
# `only_the_stand_in_posted`).
CHANNEL_STUBS = {
    **DEV_STUBS,
    "notify_discord.py": textwrap.dedent("""\
        import tomllib
        from pathlib import Path
        CONFIG = Path("~/.config/agent-deck/config.toml").expanduser()
        def settings():
            return tomllib.loads(CONFIG.read_text()).get("conductor", {}).get("discord", {})
        """),
    "pi_goal_context.py": textwrap.dedent("""\
        import json, socket, urllib.request
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        def tried(call):
            try:
                call()
            except Exception as error:
                return [type(error).__name__, str(error)]
            return "done"
        def probe(where, config=True):
            got = {"where": where, "socket": tried(lambda: socket.socket().close()),
                   "resolve": tried(lambda: socket.getaddrinfo("localhost", 9)),
                   "urlopen": tried(lambda: urllib.request.urlopen("http://127.0.0.1:9/", timeout=1))}
            if config:
                import notify_discord
                got["config"] = tried(lambda: notify_discord.CONFIG.read_text())
                got["settings"] = notify_discord.settings()
            with open(ROOT.parent / "probes.jsonl", "a") as f:
                f.write(json.dumps(got) + "\\n")
        """),
    "direct_threads.py": textwrap.dedent("""\
        import hashlib, json, sqlite3, time
        from contextlib import closing
        from pathlib import Path
        import notify_discord as discord
        from pi_goal_context import probe
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "d.sqlite3"
        probe("import")
        def api(method, path, payload=None):
            raise RuntimeError("the copy's own api")
        def connect():
            db = sqlite3.connect(DB)
            db.executescript(
                "CREATE TABLE IF NOT EXISTS discussions (id TEXT PRIMARY KEY, location TEXT, identity TEXT,"
                " context TEXT, state TEXT, thread TEXT, created REAL);"
                "CREATE TABLE IF NOT EXISTS surfaces (discussion TEXT PRIMARY KEY, kind TEXT, human TEXT);"
                "CREATE TABLE IF NOT EXISTS request_owners (discussion TEXT PRIMARY KEY, request TEXT);"
                "CREATE TABLE IF NOT EXISTS turns (event TEXT PRIMARY KEY, discussion TEXT, body TEXT, state TEXT,"
                " created REAL, result TEXT);"
                "CREATE TABLE IF NOT EXISTS turn_requests (event TEXT PRIMARY KEY, request TEXT);"
                "CREATE TABLE IF NOT EXISTS surface_messages (discussion TEXT, digest TEXT, request TEXT,"
                " context TEXT, created REAL, PRIMARY KEY (discussion, digest));"
                "CREATE TABLE IF NOT EXISTS posts (key TEXT PRIMARY KEY, channel TEXT, state TEXT, message TEXT);")
            return db
        def save(where, identity, body, source_key, *, request_key=None, human=None, kind="thread"):
            (ROOT.parent / "saved.json").write_text(
                json.dumps([where, identity, body, source_key, request_key, human, kind]))
            with closing(connect()) as db, db:
                # the same words under the same request: the discussion as it stands, whatever its surface
                owned = db.execute("SELECT d.id FROM discussions d JOIN request_owners o ON o.discussion = d.id"
                                   " WHERE d.location = ? AND d.context = ? AND o.request IS ?",
                                   (where, body, request_key)).fetchone()
                if owned:
                    return owned[0]
                if human and request_key:  # a later message under a request of John's that has a surface
                    under = db.execute(
                        "SELECT d.id, d.context FROM discussions d JOIN surfaces s ON s.discussion = d.id"
                        " WHERE d.location = ? AND s.human = ?"
                        " UNION SELECT d.id, d.context FROM discussions d JOIN turns t ON t.discussion = d.id"
                        " JOIN turn_requests r ON r.event = t.event WHERE d.location = ? AND r.request = ?",
                        (where, human, where, human)).fetchone()
                    if under:
                        if " ".join(body.split()) != " ".join(under[1].split()):
                            db.execute("INSERT OR IGNORE INTO surface_messages VALUES (?, ?, ?, ?, ?)",
                                       (under[0], hashlib.sha256(body.encode()).hexdigest()[:16], request_key, body,
                                        time.time()))
                        return under[0]
                key = hashlib.sha256(json.dumps([where, identity, request_key, body],
                                                sort_keys=True).encode()).hexdigest()[:24]
                db.execute("INSERT OR IGNORE INTO discussions VALUES (?, ?, ?, ?, 'new', NULL, ?)",
                           (key, where, json.dumps(identity), body, time.time()))
                db.execute("INSERT OR IGNORE INTO surfaces VALUES (?, ?, ?)", (key, kind, human))
                if request_key:
                    db.execute("INSERT OR IGNORE INTO request_owners VALUES (?, ?)", (key, request_key))
            return key
        def publish(key):
            probe("publish")
            channel_id = discord.settings()["channel_id"]
            with closing(connect()) as db, db:
                (opening,) = db.execute("SELECT context FROM discussions WHERE id = ?", (key,)).fetchone()
                later = db.execute("SELECT digest, context FROM surface_messages WHERE discussion = ?"
                                   " ORDER BY created, digest", (key,)).fetchall()
                for post, content in [(f"surface:{key}:0", opening),
                                      *((f"later:{key}:{digest}:0", said) for digest, said in later)]:
                    if db.execute("SELECT 1 FROM posts WHERE key = ?", (post,)).fetchone():
                        continue  # a receipt stands: nothing is posted again
                    sent = api("POST", f"/channels/{channel_id}/messages", {"content": content})
                    db.execute("INSERT INTO posts VALUES (?, ?, 'done', ?)", (post, channel_id, sent["id"]))
                db.execute("UPDATE discussions SET state = 'active' WHERE id = ?", (key,))
        def tick():
            probe("tick")
            channel_id = discord.settings()["channel_id"]
            (ROOT.parent / "tick.json").write_text(json.dumps([
                api("GET", "/users/@me"), api("GET", f"/channels/{channel_id}/messages?limit=100")]))
        def identity_for(where, session):
            return {"session": session["id"], "target": session["tmux_session"], "remote": where.split("/")[0]}
        def transcript(identity, request):
            return json.loads((ROOT.parent / "question.json").read_text())
        """),
    "discord_qna.py": DEV_STUBS["discord_qna.py"].replace(
        "def register(where, session, text, question, db=None, notes=None):\n",
        "from pi_goal_context import probe\n"
        "def register(where, session, text, question, db=None, notes=None):\n    probe(\"register\")\n").replace(
        "    return db\n",
        "    db.execute(\"CREATE TABLE IF NOT EXISTS messages (message TEXT PRIMARY KEY, question TEXT)\")\n"
        "    return db\n"),
}
assert 'probe("register")' in CHANNEL_STUBS["discord_qna.py"] and "EXISTS messages" in CHANNEL_STUBS["discord_qna.py"]

IDENTITY = {"session": PROSE_ID, "tool": "claude", "runtime": {}}
BIND = {"where": "local/dev-prose", "identity": IDENTITY, "context": panes.PROSE, "request": "t:r"}
CHANNEL = {**BIND, "surface": "channel", "human": "t:r"}
LATER = {"where": "local/dev-prose", "identity": IDENTITY, "context": "One more thing.", "request": "t:r", "human": "t:r"}
ASKED = {"where": "local/dev-prose", "session": {"id": PROSE_ID}, "text": "no menu", "question": "q"}
PAYLOADS = {"init-stores": None, "dev-bind": CHANNEL, "dev-later": LATER, "dev-tick": None, "dev-register": ASKED,
            "dev-scan": {"questions": [{**ASKED, "kind": "question"}], "sessions": {}}}


def probes(code):
    return [json.loads(line) for line in (code.parent / "probes.jsonl").read_text().splitlines()]


def discussion_rows(data, sql):
    with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db:
        return db.execute(sql).fetchall()


@pytest.mark.parametrize("sub", DEV_ONLY)
def test_under_a_development_subcommand_no_socket_is_opened_and_the_settings_file_is_never_opened(tmp_path, sub):
    home, canary = fake_home(tmp_path)                                       # Review Focus 1; rulings 10 and 14
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    if sub == "dev-later":                                                   # it needs a main-channel discussion to stand
        assert recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].returncode == 0
    out, events = recorded(sys.executable, code, data, sub, PAYLOADS[sub], home)
    assert out.returncode == 0, out.stderr
    tried = probes(code)
    assert tried[-1]["where"] != "import" or sub == "init-stores"            # the subcommand's own function tried too
    assert tried[0]["where"] == "import"                                    # the copy's own top tried first
    for got in tried:
        assert got["socket"] == got["resolve"] == got["urlopen"] == ["OSError", REFUSED_SOCKET], got
        assert got["config"][0] == "FileNotFoundError" and got["settings"] == STAND_IN_SETTINGS, got
    names = [event for event, _ in events]
    assert "socket.__new__" in names and "socket.connect" not in names and "socket.bind" not in names
    assert str(canary) not in [path for event, path in events if event == "open"]
    assert not (data / NO_CONFIG).exists()


def test_where_nothing_is_stood_in_the_recorder_sees_the_socket_and_the_settings_file(tmp_path):
    # The control: `capabilities` runs everywhere and is not stood in (C8.7), so the copy's import opens its socket,
    # and a read of the settings, here the canary's under the test's HOME, is an `open` that the recorder writes.
    home, canary = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, {**CHANNEL_STUBS, "direct_threads.py": CHANNEL_STUBS["direct_threads.py"]
                                          + "probe('everywhere')\n"})
    out, events = recorded(sys.executable, code, data, "capabilities", None, home)
    assert out.returncode == 0, out.stderr
    got = probes(code)[-1]
    assert got["socket"] == "done" and got["config"] == "done" and got["settings"]["bot_token"] == "canary"
    assert str(canary) in [path for event, path in events if event == "open"]


def test_each_module_of_the_copy_that_reads_the_settings_at_its_top_reads_the_stand_ins(tmp_path):
    # The parked finding of Task 6 (ruling 10, fail closed): the settings are stood in before `monitor_sessions`,
    # the first of the three that the launcher imports, `discord_qna` and `direct_threads`, so that a copy whose
    # modules read John's settings as they are imported reads the stand-in's in each, and his file is never opened.
    home, canary = fake_home(tmp_path)
    reads = "import notify_discord\nfrom pi_goal_context import probe\nprobe({!r})\n"
    code, data = code_and_data(tmp_path, {
        **CHANNEL_STUBS, "monitor_sessions.py": CHANNEL_STUBS["monitor_sessions.py"] + reads.format("monitor_sessions"),
        "discord_qna.py": CHANNEL_STUBS["discord_qna.py"] + reads.format("discord_qna")})
    out, events = recorded(sys.executable, code, data, "init-stores", None, home)
    assert out.returncode == 0, out.stderr
    tried = probes(code)
    assert [got["where"] for got in tried] == ["monitor_sessions", "discord_qna", "import"]
    for got in tried:
        assert got["config"][0] == "FileNotFoundError" and str(data / NO_CONFIG) in got["config"][1], got
        assert got["settings"] == STAND_IN_SETTINGS, got
    assert str(canary) not in [path for event, path in events if event == "open"]


def test_a_copy_that_imports_notify_discord_only_inside_a_function_is_stood_in_all_the_same(tmp_path):
    # At 10abc17 direct_threads.py imports notify_discord at its top, and discord_qna.py only inside functions. A copy
    # whose direct_threads did the same would have no notify_discord imported when the launcher stands Discord in: the
    # launcher imports the copy's own itself, so that the first import inside a function finds it stood in (ruling 10).
    home, canary = fake_home(tmp_path)
    top = "import notify_discord as discord\n"
    late = CHANNEL_STUBS["direct_threads.py"].replace(top, "", 1).replace(
        "def publish(key):\n", "def publish(key):\n    " + top, 1).replace(
        'probe("import")\n', 'probe("import", config=False)\n', 1)        # nor does its import's probe import it
    assert late.count(top) == 1 and "notify_discord" not in late.split("def publish(key):")[0]
    assert 'probe("import", config=False)' in late
    code, data = code_and_data(tmp_path, {**CHANNEL_STUBS, "direct_threads.py": late})
    out, events = recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)
    assert out.returncode == 0, out.stderr
    assert str(canary) not in [path for event, path in events if event == "open"]
    (published,) = [got for got in probes(code) if got["where"] == "publish"]
    assert published["config"][0] == "FileNotFoundError" and published["settings"] == STAND_IN_SETTINGS
    assert discussion_rows(data, "SELECT channel, state FROM posts") == [("100", "done")]    # posted to the stand-in


def test_the_stood_in_api_answers_three_calls_and_refuses_every_other():
    first = launcher_module.stand_in_api("POST", "/channels/100/messages", {"content": "x"})
    second = launcher_module.stand_in_api("POST", "/channels/100/messages", {"content": "y"})
    assert set(first) == {"id"} and first["id"].isdigit() and int(second["id"]) > int(first["id"])
    assert abs(((int(first["id"]) >> 22) + 1420070400000) / 1000 - time.time()) < 60       # on Discord's clock
    assert launcher_module.stand_in_api("GET", "/users/@me") == {"id": "400"}
    assert launcher_module.stand_in_api("GET", "/channels/100/messages?limit=100") == []
    for method, path in (("POST", "/channels/100/threads"), ("PUT", "/channels/1/thread-members/200"),
                         ("GET", "/channels/100"), ("DELETE", "/channels/100/messages/1")):
        with pytest.raises(ValueError):
            launcher_module.stand_in_api(method, path, {})


def test_dev_bind_with_a_main_channel_surface_publishes_its_opening_to_the_stand_in(tmp_path):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    out, _ = recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)
    key = json.loads(out.stdout)["discussion_id"]
    ((state, created),) = discussion_rows(data, "SELECT state, created FROM discussions")
    assert state == "active" and time.time() - created < 60                 # as `save` made it: not put 60 s back
    assert discussion_rows(data, "SELECT kind, human FROM surfaces") == [("channel", "t:r")]
    ((post, channel, posted, message),) = discussion_rows(data, "SELECT key, channel, state, message FROM posts")
    assert (post, channel, posted) == (f"surface:{key}:0", "100", "done") and message.isdigit()


@pytest.mark.parametrize("bad", [{**BIND, "surface": "forum"}, {**BIND, "surface": "channel"},
                                 {**BIND, "surface": "channel", "human": ""}])
def test_dev_bind_refuses_a_surface_it_does_not_know_and_a_channel_without_its_human_request(tmp_path, bad):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    out, _ = recorded(sys.executable, code, data, "dev-bind", bad, home)
    assert (out.returncode, out.stdout) == (1, "") and not (data / "direct-threads.sqlite3").exists()


def test_dev_later_saves_and_publishes_a_later_message_and_never_opens_a_discussion(tmp_path):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    key = json.loads(recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].stdout)["discussion_id"]
    digest = hashlib.sha256(b"One more thing.").hexdigest()[:16]
    out, _ = recorded(sys.executable, code, data, "dev-later", LATER, home)
    assert json.loads(out.stdout) == {"discussion_id": key, "digest": digest}
    posts = dict(discussion_rows(data, "SELECT key, message FROM posts"))
    assert set(posts) == {f"surface:{key}:0", f"later:{key}:{digest}:0"}
    assert int(posts[f"later:{key}:{digest}:0"]) > int(posts[f"surface:{key}:0"])
    again, _ = recorded(sys.executable, code, data, "dev-later", {**LATER, "context": panes.PROSE}, home)
    assert json.loads(again.stdout) == {"discussion_id": key, "digest": None}          # the opening's own words
    before = discussion_rows(data, "SELECT COUNT(*) FROM discussions")
    for refused in ({**LATER, "human": "t:other"}, {**LATER, "where": "local/dev-menu"}):
        out, _ = recorded(sys.executable, code, data, "dev-later", refused, home)
        assert (out.returncode, out.stdout) == (1, "")
    assert discussion_rows(data, "SELECT COUNT(*) FROM discussions") == before
    assert len(discussion_rows(data, "SELECT 1 FROM surface_messages")) == 1


def test_dev_later_ends_before_any_publish_where_save_names_a_discussion_that_is_no_main_channels(tmp_path):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    words = "A thread's own opening."
    thread = json.loads(recorded(sys.executable, code, data, "dev-bind", {**BIND, "context": words}, home)[0].stdout)
    assert recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].returncode == 0
    posts = discussion_rows(data, "SELECT COUNT(*) FROM posts")
    out, _ = recorded(sys.executable, code, data, "dev-later", {**LATER, "context": words}, home)
    assert (out.returncode, out.stdout) == (1, "") and thread["discussion_id"]
    assert discussion_rows(data, "SELECT COUNT(*) FROM posts") == posts


def test_dev_bind_with_channel_ends_before_any_publish_where_the_sessions_discussion_is_a_threads(tmp_path):
    # A session bound without the flag keeps that discussion: the copy's `save` names it again for the same words and
    # request, and its `publish` of a thread's discussion that is `active` with no thread raises `Thread creation
    # outcome uncertain` (direct_threads.py:368-370 and 540-544 at 10abc17). The launcher says why, in its own words.
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    thread = json.loads(recorded(sys.executable, code, data, "dev-bind", BIND, home)[0].stdout)["discussion_id"]
    out, _ = recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)
    assert (out.returncode, out.stdout) == (1, "")
    assert "dev-bind: the session's discussion is a thread's; reset the fleet to bind it a main-channel surface" in out.stderr
    assert discussion_rows(data, "SELECT id, state FROM discussions") == [(thread, "active")]
    assert discussion_rows(data, "SELECT kind FROM surfaces") == [("thread",)]
    assert discussion_rows(data, "SELECT COUNT(*) FROM posts") == [(0,)]
    assert "publish" not in [got["where"] for got in probes(code)]          # the copy's publish was never called


@pytest.mark.parametrize("lacking", ["request", "human"])
@pytest.mark.parametrize("value", ["", None])
def test_dev_later_ends_before_the_copy_is_called_where_its_request_or_its_human_is_no_name(tmp_path, lacking, value):
    # The copy's `save` looks for a surface under a human request only where it is given both names, and opens a
    # discussion otherwise (direct_threads.py:375 and 387 at 10abc17): `dev-later` never opens one (C8.7).
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    assert recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].returncode == 0
    before = discussion_rows(data, "SELECT id, state FROM discussions")
    out, _ = recorded(sys.executable, code, data, "dev-later", {**LATER, lacking: value}, home)
    assert (out.returncode, out.stdout) == (1, "") and "dev-later: " in out.stderr
    assert discussion_rows(data, "SELECT id, state FROM discussions") == before
    assert discussion_rows(data, "SELECT COUNT(*) FROM surface_messages") == [(0,)]


# `dev-later`'s first check, the launcher's own read of the store (the second parked finding of Task 6): a
# main-channel discussion of the same location and identity stands under `human`, as its surface's request or as
# the request of one of its turns. Each of its three conditions decides a case here.

def under_a_turn(data, discussion, request):
    """A turn of `discussion` and its request, written as the worker leaves a sent one."""
    with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db, db:
        db.execute("INSERT INTO turns VALUES ('1435990000000000001', ?, 'Yes.', 'done', ?, 'Done.')",
                   (discussion, time.time()))
        db.execute("INSERT INTO turn_requests VALUES ('1435990000000000001', ?)", (request,))


def test_dev_later_takes_the_request_of_a_turn_of_a_main_channel_discussion_as_human(tmp_path):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    key = json.loads(recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].stdout)["discussion_id"]
    under_a_turn(data, key, "t:turn")
    out, _ = recorded(sys.executable, code, data, "dev-later", {**LATER, "request": "t:next", "human": "t:turn"}, home)
    assert out.returncode == 0, out.stderr
    assert json.loads(out.stdout) == {"discussion_id": key, "digest": LATER_DIGEST}
    assert discussion_rows(data, "SELECT discussion, request FROM surface_messages") == [(key, "t:next")]
    assert f"later:{key}:{LATER_DIGEST}:0" in dict(discussion_rows(data, "SELECT key, state FROM posts"))


def test_dev_later_refuses_another_identity_than_the_discussions_with_nothing_written(tmp_path):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    assert recorded(sys.executable, code, data, "dev-bind", CHANNEL, home)[0].returncode == 0
    before = discussion_rows(data, "SELECT id, state FROM discussions")
    other = {**IDENTITY, "session": "de0e00ff-1794100000"}                  # the same location, another session
    out, _ = recorded(sys.executable, code, data, "dev-later", {**LATER, "identity": other}, home)
    assert (out.returncode, out.stdout) == (1, "")
    assert "dev-later: no main-channel discussion stands under that request" in out.stderr
    assert discussion_rows(data, "SELECT id, state FROM discussions") == before
    assert discussion_rows(data, "SELECT COUNT(*) FROM surface_messages") == [(0,)]
    assert [got["where"] for got in probes(code)].count("publish") == 1    # dev-bind's: the copy was not called again


@pytest.mark.parametrize("under", ["surface", "turn"])
def test_dev_later_refuses_a_threads_discussion_alone_under_human_with_nothing_written(tmp_path, under):
    home, _ = fake_home(tmp_path)
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    thread = json.loads(recorded(sys.executable, code, data, "dev-bind", BIND, home)[0].stdout)["discussion_id"]
    if under == "surface":                                                  # its own surface stands under the request
        with closing(sqlite3.connect(data / "direct-threads.sqlite3")) as db, db:
            assert db.execute("UPDATE surfaces SET human = 't:r' WHERE discussion = ? AND kind = 'thread'",
                              (thread,)).rowcount == 1
    else:                                                                   # or one of its turns does
        under_a_turn(data, thread, "t:r")
    out, _ = recorded(sys.executable, code, data, "dev-later", LATER, home)
    assert (out.returncode, out.stdout) == (1, "")
    assert "dev-later: no main-channel discussion stands under that request" in out.stderr
    assert discussion_rows(data, "SELECT id FROM discussions") == [(thread,)]
    assert discussion_rows(data, "SELECT COUNT(*) FROM surface_messages") == [(0,)]
    assert discussion_rows(data, "SELECT COUNT(*) FROM posts") == [(0,)]


def test_dev_later_makes_no_store_where_there_is_none(tmp_path):
    home, _ = fake_home(tmp_path)                                            # C8.7: it ends with nothing written
    code, data = code_and_data(tmp_path, CHANNEL_STUBS)
    out, _ = recorded(sys.executable, code, data, "dev-later", LATER, home)
    assert (out.returncode, out.stdout) == (1, "")
    assert "dev-later: no main-channel discussion stands under that request" in out.stderr
    assert not (data / "direct-threads.sqlite3").exists()


# Phase 2E's handover, Task 7 (C4.6's "The development fleet's discussions"; C8.7's `dev-scan`): the fleet's verbs.
# `dev-fleet bind --channel` binds a main-channel discussion, whose opening the copy's `publish` posts to the
# stand-in; `dev-fleet later` has a fixture session say a further completed response and runs `dev-later` under the
# requests that the copy's own `question` read names, or with `--unposted` runs nothing; and the fleet's pass names
# a question that is a discussion's own message by that discussion. Each test that runs the fleet runs it on
# CHANNEL_STUBS, which holds `notify_discord.py`, under a HOME of its own with the canary (`fake_home`).

from contextlib import contextmanager
from tests.helpers import only_the_stand_in_posted
from tests.test_director_line import LINE_STORE

LATER_DIGEST = hashlib.sha256(b"One more thing.").hexdigest()[:16]
NOTHING_POSTED_FOR_IT = {"discussion_id": None, "digest": None}
OTHER_DISCUSSION = "0f1e2d3c4b5a69788796a5b4"
T7 = 1794090000.0  # when `write_fleet_discussion` opens its discussion


@contextmanager
def channel_fleet(tmp_path, monkeypatch):
    """The fixture fleet up on CHANNEL_STUBS, its state directory `tmp_path/state`, with HOME at `fake_home`'s, and
    down again after the block. `main` reads its own configuration, whose conductor is then the one under that HOME:
    the interpreter it names there is a link to this one, so that a `dev-fleet` command runs the launcher as the
    fleet's own calls do."""
    home, _ = fake_home(tmp_path)
    monkeypatch.setenv("HOME", str(home))
    python = home / ".local/share/agent-deck/conductor/venv/bin/python3"
    python.parent.mkdir(parents=True)
    python.symlink_to(sys.executable)
    (tmp_path / "state").mkdir()
    cfg = approve_stub_copy(dev(tmp_path / "state"), CHANNEL_STUBS)
    short_tmux_dir(cfg)
    try:
        fleet.up(cfg)
        yield cfg
    finally:
        fleet.down(cfg)


def stub_file(cfg, name):
    """A file that CHANNEL_STUBS keeps beside its director/: `saved.json`, `question.json`."""
    return cfg.router_copy_dir / STUB_COMMIT / name


def prose_request(cfg):
    """The human request of dev-prose's transcript, named as the transcript reader names one."""
    first = transcript_records(cfg, "dev-prose")[0]
    return f"{first['sessionId']}:{first['uuid']}"


def reads_as(cfg, read):
    """`read` as what the stub copy's `question` read answers from then on."""
    stub_file(cfg, "question.json").write_text(json.dumps(read))


def completed(cfg, body, observed=None):
    """A completed read of dev-prose whose two requests are its transcript's human request, or whose response
    stands under the request `observed`, below that one."""
    request = prose_request(cfg)
    return {"outcome": "completed", "body": body, "state": {"observed_request_id": observed or request,
                                                            "human_request_id": request}}


def fleet_rows(cfg, sql):
    return discussion_rows(data_dir(cfg), sql)


def says_once_more(cfg, held, text):
    """Whether dev-prose has said `text` as a further completed response since its transcript held `held`: one
    record more, the assistant's turn that ends, its one block the text, under the record before it, and no prompt;
    and the text its live response."""
    *earlier, last = transcript_records(cfg, "dev-prose")
    return (earlier == held and (last["type"], last["parentUuid"]) == ("assistant", held[-1]["uuid"])
            and last["message"]["content"] == [{"type": "text", "text": text}]
            and last["message"]["stop_reason"] == "end_turn" and last["sessionId"] == held[-1]["sessionId"]
            and talkback.read_live(cfg.state_dir, PROSE_ID)["response"] == text)


@needs_tmux
@needs_venv
def test_bind_with_channel_gives_dev_bind_the_surface_and_the_transcripts_request_as_human(tmp_path, monkeypatch):
    with channel_fleet(tmp_path, monkeypatch) as cfg:
        key = fleet.bind_discussion(cfg, "dev-prose", channel=True)
        request = prose_request(cfg)
        identity = {"session": PROSE_ID, "target": listed(cfg.state_dir, "dev-prose")["tmux_session"],
                    "remote": "local"}
        assert json.loads(stub_file(cfg, "saved.json").read_text()) == [
            "local/dev-prose", identity, panes.PROSE, None, request, request, "channel"]
        only_the_stand_in_posted(cfg)
        assert fleet_rows(cfg, "SELECT key FROM posts") == [(f"surface:{key}:0",)]     # the opening, and one row
        assert fleet_rows(cfg, "SELECT discussion, kind, human FROM surfaces") == [(key, "channel", request)]
        # with no flag, as before: a thread's, and nothing is posted
        fleet.bind_discussion(cfg, "dev-prose")
        assert json.loads(stub_file(cfg, "saved.json").read_text()) == [
            "local/dev-prose", identity, panes.PROSE, None, request, None, "thread"]
        assert fleet_rows(cfg, "SELECT COUNT(*) FROM posts") == [(1,)]


@needs_tmux
@needs_venv
def test_later_says_the_text_then_reads_the_session_and_runs_dev_later(tmp_path, monkeypatch):
    with channel_fleet(tmp_path, monkeypatch) as cfg:
        key = fleet.bind_discussion(cfg, "dev-prose", channel=True)
        request, observed = prose_request(cfg), "t:a-tool-step-under-the-request"
        reads_as(cfg, completed(cfg, "One more thing."))
        held, outputs = transcript_records(cfg, "dev-prose"), fleet_doc(cfg)["outputs"]
        assert fleet.later(cfg, "dev-prose", "One more thing.") == {"discussion_id": key, "digest": LATER_DIGEST}
        assert says_once_more(cfg, held, "One more thing.")
        assert [record["type"] for record in transcript_records(cfg, "dev-prose")].count("user") == 1  # no prompt
        assert fleet_doc(cfg)["outputs"] == outputs
        # `dev-later` was given the text and the read's two requests, with the launcher's identity of the session
        where, identity, *given = json.loads(stub_file(cfg, "saved.json").read_text())
        assert (where, identity["session"], given) == ("local/dev-prose", PROSE_ID,
                                                       ["One more thing.", None, request, request, "thread"])
        assert fleet_rows(cfg, "SELECT discussion, digest, request, context FROM surface_messages") == [
            (key, LATER_DIGEST, request, "One more thing.")]
        # each of the read's requests in its own place: the response's as `request`, John's above it as `human`
        reads_as(cfg, completed(cfg, "And another.", observed))
        again = hashlib.sha256(b"And another.").hexdigest()[:16]
        assert fleet.later(cfg, "dev-prose", "And another.") == {"discussion_id": key, "digest": again}
        assert json.loads(stub_file(cfg, "saved.json").read_text())[2:] == [
            "And another.", None, observed, request, "thread"]
        assert fleet_rows(cfg, f"SELECT request FROM surface_messages WHERE digest = '{again}'") == [(observed,)]
        only_the_stand_in_posted(cfg)
        assert {post for post, in fleet_rows(cfg, "SELECT key FROM posts")} == {
            f"surface:{key}:0", f"later:{key}:{LATER_DIGEST}:0", f"later:{key}:{again}:0"}


@needs_tmux
@needs_venv
def test_later_unposted_says_the_text_and_runs_nothing(tmp_path, monkeypatch):
    with channel_fleet(tmp_path, monkeypatch) as cfg:
        fleet.bind_discussion(cfg, "dev-prose", channel=True)
        stub_file(cfg, "question.json").unlink(missing_ok=True)      # a read would fail: none is made
        held, outputs = transcript_records(cfg, "dev-prose"), fleet_doc(cfg)["outputs"]
        saved = stub_file(cfg, "saved.json").read_bytes()
        posts = fleet_rows(cfg, "SELECT * FROM posts")
        assert fleet.later(cfg, "dev-prose", "Only said.", unposted=True) == NOTHING_POSTED_FOR_IT
        assert says_once_more(cfg, held, "Only said.") and fleet_doc(cfg)["outputs"] == outputs
        assert fleet_rows(cfg, "SELECT COUNT(*) FROM surface_messages") == [(0,)]
        assert fleet_rows(cfg, "SELECT * FROM posts") == posts and len(posts) == 1
        assert stub_file(cfg, "saved.json").read_bytes() == saved and not stub_file(cfg, "question.json").exists()


@needs_tmux
@needs_venv
@pytest.mark.parametrize("channel,read,why", [
    (False, {}, "no main-channel discussion"),                                 # a bind without `--channel`
    (True, {"outcome": "pending"}, "read no completed response"),
    (True, {"state": {"human_request_id": None}}, "names no request")])
def test_later_is_refused_where_the_session_has_no_main_channel_discussion_or_its_read_names_no_request(
        tmp_path, monkeypatch, channel, read, why):
    with channel_fleet(tmp_path, monkeypatch) as cfg:
        fleet.bind_discussion(cfg, "dev-prose", channel=channel)
        whole = completed(cfg, "One more thing.")
        reads_as(cfg, {**whole, **read, "state": {**whole["state"], **read.get("state", {})}})
        held, posts = transcript_records(cfg, "dev-prose"), fleet_rows(cfg, "SELECT * FROM posts")
        with pytest.raises(fleet.FleetError, match=why) as refused:
            fleet.later(cfg, "dev-prose", "One more thing.")
        assert "dev-prose said it, and nothing was posted" in str(refused.value)
        assert "One more thing." not in str(refused.value)                  # the session's words are not said again
        assert fleet_rows(cfg, "SELECT COUNT(*) FROM surface_messages") == [(0,)]
        assert fleet_rows(cfg, "SELECT * FROM posts") == posts
        assert says_once_more(cfg, held, "One more thing.")                 # the session has said it all the same


@needs_tmux
@needs_venv
def test_later_refuses_before_the_session_says_anything(tmp_path, monkeypatch):
    with channel_fleet(tmp_path, monkeypatch) as cfg:
        fleet.bind_discussion(cfg, "dev-prose", channel=True)
        reads_as(cfg, completed(cfg, "One more thing."))
        said_nothing = lambda: (transcript_records(cfg, "dev-prose"), talkback.read_live(cfg.state_dir, PROSE_ID))
        kept = said_nothing()
        for unposted in (False, True):
            for title, text, why in (("dev-idle", "One more thing.", "no fixture session dev-idle"),
                                     ("dev-prose", "", "takes the text"), ("dev-prose", " \n", "takes the text")):
                with pytest.raises(fleet.FleetError, match=why):
                    fleet.later(cfg, title, text, unposted=unposted)
        assert said_nothing() == kept
        kill_session(cfg, "dev-prose")                                       # a fleet that is not up
        for unposted in (False, True):
            with pytest.raises(fleet.FleetError, match="dev-fleet up"):
                fleet.later(cfg, "dev-prose", "One more thing.", unposted=unposted)
        assert said_nothing() == kept and fleet_rows(cfg, "SELECT COUNT(*) FROM surface_messages") == [(0,)]


@needs_tmux
@needs_venv
def test_the_dev_fleet_later_and_bind_commands(tmp_path, monkeypatch, capsys):
    with channel_fleet(tmp_path, monkeypatch) as cfg:
        argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet"]
        capsys.readouterr()
        assert main([*argv, "bind", "dev-prose", "--channel"]) == 0
        key = capsys.readouterr().out.removesuffix("\n")
        assert fleet_rows(cfg, "SELECT discussion, kind FROM surfaces") == [(key, "channel")]
        reads_as(cfg, completed(cfg, "One more thing."))
        assert main([*argv, "later", "dev-prose", "One", "more", "thing."]) == 0
        out = capsys.readouterr().out
        assert out.count("\n") == 1 and json.loads(out) == {"discussion_id": key, "digest": LATER_DIGEST}
        stub_file(cfg, "question.json").unlink()
        for words in (["--unposted", "dev-prose", "Only", "said."], ["dev-prose", "--unposted", "Only", "said."]):
            held = transcript_records(cfg, "dev-prose")
            assert main([*argv, "later", *words]) == 0
            assert capsys.readouterr().out == '{"discussion_id": null, "digest": null}\n'
            assert says_once_more(cfg, held, "Only said.")                  # the flag is no word of the text
        assert fleet_rows(cfg, "SELECT COUNT(*) FROM surface_messages") == [(1,)]
        assert main([*argv, "later", "dev-prose"]) == 1 and "takes the text" in capsys.readouterr().err
        only_the_stand_in_posted(cfg)


@pytest.mark.parametrize("words", [["bind", "dev-prose", "--channel"], ["later", "dev-prose", "One", "more", "thing."],
                                   ["later", "--unposted", "dev-prose", "Only", "said."],
                                   ["later", "dev-prose", "--unposted", "Only", "said."]])
def test_the_dev_fleet_later_and_bind_commands_are_refused_by_production(tmp_path, capsys, words):
    (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "127.0.0.2"\nconductor_dir = "{tmp_path / "c"}"\n')
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", *words]) == 1
    out = capsys.readouterr()
    assert (out.out, out.err) == ("", "the fixture fleet is the development gateway's: run it with --env dev\n")
    assert [path.name for path in tmp_path.iterdir()] == ["gateway.toml"]


def prose_page(cfg):
    """The page of the pass that the fleet's state holds for dev-prose, and the locations the pass read a question
    at."""
    result = parse_view(json.loads((data_dir(cfg) / "state.json").read_text()), 0, cfg.tz).pass_result
    (page,) = [page for page in result.pages if page.where == "local/dev-prose"]
    return page, result.question_locations


@needs_tmux
@needs_venv
def test_a_question_that_is_a_discussions_own_message_is_paged_with_its_discussion(tmp_path, monkeypatch):
    with channel_fleet(tmp_path, monkeypatch) as cfg:
        asked = {entry["where"]: entry for entry, _ in fleet._scan(cfg)}     # before any bind
        assert "local/dev-prose" in asked and not any("discussion_id" in entry for entry in asked.values())
        page, _ = prose_page(cfg)
        assert (page.kind, page.discussion_id, page.question_id) == ("question", None, None)
        key = fleet.bind_discussion(cfg, "dev-prose")                        # its opening is the session's response
        asked = {entry["where"]: entry for entry, _ in fleet._scan(cfg)}
        assert asked["local/dev-prose"]["discussion_id"] == key
        assert [where for where, entry in asked.items() if "discussion_id" in entry] == ["local/dev-prose"]
        page, question_locations = prose_page(cfg)
        assert (page.kind, page.discussion_id, page.question_id) == ("question", key, None)
        assert "local/dev-prose" in question_locations


def write_fleet_discussion(cfg):
    """The fleet's own discussion store, made with the tables that the director's line makes (`LINE_STORE`), in the
    fleet's director directory, which is made: the discussion DISCUSSION_ID at `local/dev-prose`, `active`, its
    context dev-prose's response; one turn of it in `done` whose result is `Append speed it is.`; and one row of
    `surface_messages` of it whose context is `One more thing.`."""
    data_dir(cfg).mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(data_dir(cfg) / "direct-threads.sqlite3")) as db, db:
        db.executescript(LINE_STORE)
        db.execute("INSERT INTO discussions VALUES (?,?,?,?,?,NULL,?,NULL)",
                   (DISCUSSION_ID, "local/dev-prose", json.dumps({"session": PROSE_ID}), panes.PROSE, "active", T7))
        db.execute(A_TURN, ("1444000000000000001", DISCUSSION_ID, "done", T7 + 10, "Append speed it is."))
        db.execute("INSERT INTO surface_messages VALUES (?,?,?,?,?)",
                   (DISCUSSION_ID, LATER_DIGEST, "t:r", "One more thing.", T7 + 20))


A_TURN = ("INSERT INTO turns (event, discussion, body, state, created, result) "
          "VALUES (?, ?, 'Append speed most.', ?, ?, ?)")


@pytest.mark.parametrize("response,found", [
    (panes.PROSE, True),                                   # the opening's own words
    ("Append speed it is.", True),                         # a `done` turn's result
    ("One more thing.", True),                             # a later row's words
    ("Append speed  it is.\n", True),                      # the same words, their white space otherwise: folded
    ("Append speed it is", False),                         # not the same words
])
def test_own_discussion_names_the_discussion_whose_message_the_response_is(tmp_path, response, found):
    cfg = dev(tmp_path)
    write_fleet_discussion(cfg)       # one discussion DISCUSSION_ID at local/dev-prose, with that turn and that row
    assert fleet.own_discussion(cfg, "local/dev-prose", response) == (DISCUSSION_ID if found else None)
    assert fleet.own_discussion(cfg, "local/dev-menu", response) is None


def test_own_discussion_reads_a_turns_result_in_ready_done_and_notice_alone_a_shown_row_and_names_the_newest(tmp_path):
    cfg = dev(tmp_path)
    write_fleet_discussion(cfg)
    states = ("received", "submitting", "waiting", "ready", "notice", "held")  # C8.3's seven, with the `done` above
    with closing(sqlite3.connect(data_dir(cfg) / "direct-threads.sqlite3")) as db, db:
        for n, state in enumerate(states):
            db.execute(A_TURN, (f"144400000000000001{n}", DISCUSSION_ID, state, T7 + 11 + n, f"Said in {state}."))
    assert {state for state in states if fleet.own_discussion(cfg, "local/dev-prose", f"Said in {state}.")} == {
        "ready", "notice"}                                 # a hold's result is its reason, and no message
    with closing(sqlite3.connect(data_dir(cfg) / "direct-threads.sqlite3")) as db, db:
        db.execute("INSERT INTO shown_messages VALUES (?,?,?,?,?)",
                   (DISCUSSION_ID, "0123456789abcdef", "t:r", "Shown after a hold.", T7 + 30))
        # a later discussion of the same session that opens with the first one's later message: the newest is named
        db.execute("INSERT INTO discussions VALUES (?,?,?,?,?,NULL,?,NULL)",
                   (OTHER_DISCUSSION, "local/dev-prose", json.dumps({"session": PROSE_ID}), "One  more\nthing.",
                    "active", T7 + 60))
    assert fleet.own_discussion(cfg, "local/dev-prose", "Shown after a hold.") == DISCUSSION_ID
    assert fleet.own_discussion(cfg, "local/dev-prose", "One more thing.") == OTHER_DISCUSSION
    assert fleet.own_discussion(cfg, "local/dev-prose", panes.PROSE) == DISCUSSION_ID


def test_own_discussion_is_none_while_the_store_is_not_there(tmp_path):
    assert fleet.own_discussion(dev(tmp_path), "local/dev-prose", panes.PROSE) is None
    assert not (tmp_path / "fleet").exists()               # read read-only: nothing is made
    # and while it cannot be read, as a file that is no store and a store of other tables (DEV_STUBS')
    cfg = dev(tmp_path)
    data_dir(cfg).mkdir(parents=True)
    (data_dir(cfg) / "direct-threads.sqlite3").write_bytes(b"no store at all")
    assert fleet.own_discussion(cfg, "local/dev-prose", panes.PROSE) is None
    (data_dir(cfg) / "direct-threads.sqlite3").unlink()
    with closing(sqlite3.connect(data_dir(cfg) / "direct-threads.sqlite3")) as db, db:
        db.execute("CREATE TABLE discussions (id TEXT PRIMARY KEY, location TEXT, state TEXT, created REAL)")
    assert fleet.own_discussion(cfg, "local/dev-prose", panes.PROSE) is None


def test_questions_names_a_prose_question_by_its_discussion_and_carries_no_key_otherwise(tmp_path, monkeypatch):
    # without tmux: the pane as it stands is not this test's, and the fleet's files are written with no server
    cfg = dev_state(tmp_path)
    monkeypatch.setattr(fleet, "capture", lambda cfg, title: "")
    prose = lambda: next(entry for entry in fleet.questions(cfg) if entry["where"] == "local/dev-prose")
    assert set(prose()) == {"where", "session", "text", "question", "kind"}            # no store: no key
    write_fleet_discussion(cfg)
    assert prose()["discussion_id"] == DISCUSSION_ID and prose()["question"] == panes.PROSE.split("\n")[-1]
    talkback.write_live(tmp_path, PROSE_ID, response="A question of no discussion's?")
    assert set(prose()) == {"where", "session", "text", "question", "kind"}
    assert all("discussion_id" not in entry for entry in fleet.questions(cfg) if entry["where"] != "local/dev-prose")


def test_dev_scan_writes_a_questions_discussion_on_its_page_and_refuses_one_out_of_form(tmp_path):
    code, data = code_and_data(tmp_path, DEV_STUBS)
    entry = {"where": "local/dev-prose", "session": {"id": PROSE_ID}, "text": "no menu", "question": "Which one?",
             "kind": "question", "discussion_id": DISCUSSION_ID}
    assert launcher(code, data, "dev-scan", {"questions": [entry], "sessions": {}}).returncode == 0
    page = json.loads((data / "state.json").read_text())["last_full_monitor_pass"]["questions"]
    assert page == [{"where": "local/dev-prose", "question": "Which one?", "discussion_id": DISCUSSION_ID}]
    # beside a registered question's `question_id`, and on no entry that carries none
    menu = {**entry, "where": "local/dev-menu", "session": {"id": MENU_ID}, "text": MENU}
    plain = {name: value for name, value in entry.items() if name != "discussion_id"}
    assert launcher(code, data, "dev-scan", {"questions": [menu, plain], "sessions": {}}).returncode == 0
    state = (data / "state.json").read_bytes()
    assert json.loads(state)["last_full_monitor_pass"]["questions"] == [
        {"where": "local/dev-menu", "question": "Which one?", "question_id": ROUTER_ID, "discussion_id": DISCUSSION_ID},
        {"where": "local/dev-prose", "question": "Which one?"}]
    offered = (code.parent / "registered.jsonl").read_bytes()
    # any other value ends it before any question is registered, the entry before it too, and STATE is as it was
    for bad in ("not-an-id", DISCUSSION_ID.upper(), DISCUSSION_ID + "0", DISCUSSION_ID + "\n", "", None, 7):
        out = launcher(code, data, "dev-scan", {"questions": [plain, {**entry, "discussion_id": bad}], "sessions": {}})
        assert (out.returncode, out.stdout) == (1, "") and "dev-scan: " in out.stderr, bad
    assert (code.parent / "registered.jsonl").read_bytes() == offered and (data / "state.json").read_bytes() == state


@pytest.mark.parametrize("left,says", [
    (None, None),
    ("a published question", "published a question"),
    ("a post in another channel", "not the stand-in's"),
    ("a post that is not done", "not the stand-in's"),
    ("a post under no id of digits", "not the stand-in's"),
    ("a discussion with a thread", "has a thread")])
def test_the_stand_ins_tripwire_trips_on_whatever_did_not_go_to_the_stand_in(tmp_path, left, says):
    cfg = dev(tmp_path)
    write_fleet_discussion(cfg)
    make_router_db(data_dir(cfg) / "discord-qna.sqlite3", [router_row()])
    with closing(sqlite3.connect(data_dir(cfg) / "direct-threads.sqlite3")) as db, db:
        post = "INSERT INTO posts (key, channel, body, state, message) VALUES (?,?,'text',?,?)"
        db.execute(post, (f"surface:{DISCUSSION_ID}:0", "100", "done", "1444000000000000005"))
        if left == "a post in another channel":
            db.execute(post, ("outcome:x", "1444000000000000003", "done", "1444000000000000006"))
        if left == "a post that is not done":
            db.execute(post, ("outcome:x", "100", "posting", "1444000000000000006"))
        if left == "a post under no id of digits":
            db.execute(post, ("outcome:x", "100", "done", "m-1"))
        if left == "a discussion with a thread":
            db.execute("UPDATE discussions SET thread = '1444000000000000001'")
    if left == "a published question":
        with closing(sqlite3.connect(data_dir(cfg) / "discord-qna.sqlite3")) as db, db:
            db.execute("INSERT INTO messages VALUES ('1444000000000000002', ?, '1444000000000000003')",
                       (router_row()["id"],))
    if says is None:
        only_the_stand_in_posted(cfg)
    else:
        with pytest.raises(AssertionError, match=says):
            only_the_stand_in_posted(cfg)


# W7, Task 5 (C4.6): the fixture steward asks its question again under the next id (`dev-fleet ask`), is refused while
# a question of its own stands open, and has its open question dropped by the fleet's own act (`dev-fleet ask
# --drop`); and a pane fixture set to queue (`dev-fleet set <title> queue=on`) has the stand-in answer a send as
# agent-deck answers for a working Claude session, until `queue=off` ends its turn.

from agent_inbox import vocab
from agent_inbox.executors.conductor import _outcome
from agent_inbox.readers.run import RunResult

STEWARD_TITLE = "conductor-dev-steward"
STEWARD_LEAD = "The fixture fleet's lock file is ready either way; dev-worker waits on your call."
STILL_OPEN = "the steward has a question still open: answer it first\n"
ASK_TAKES = "dev-fleet ask takes --drop or nothing\n"
DEV_2_LINE = "Q dev-2: pin the fixture fleet's nixpkgs: A pin 24.11, B follow unstable?"
A_STAMP = "[0-9]{8}T[0-9]{6}Z"


def ask_cli(cfg, capsys, *words):
    """`dev-fleet ask` with `words` on the development state of `cfg`: its exit, and what it printed and said."""
    capsys.readouterr()
    code = main([*DEV(cfg.state_dir), "dev-fleet", "ask", *words])
    return code, *capsys.readouterr()


def typed_to(cfg, session_id, text):
    """`text` sent to the session by the stand-in's wrapper, as the gateway sends: the wrapper's run."""
    return run_fake_cli(cfg, [*PROSE_SEND, session_id], stdin=text)


def steward_says(cfg, text):
    """`text` typed into the steward's pane by a send that the stand-in answers as submitted: the steward's reply."""
    sent = typed_to(cfg, STEWARD_ID, text)
    assert sent.returncode == 0 and json.loads(sent.stdout)["delivery"] == "submitted", sent.stderr
    return last_response(cfg, STEWARD_TITLE)


def files_of(directory):
    """Every file under `directory`, by its path there, with its bytes."""
    return {str(path.relative_to(directory)): path.read_bytes() for path in sorted(directory.rglob("*")) if path.is_file()}


def record_of(steward, q):
    return json.loads((steward / "questions" / f"{q}.json").read_text())


def test_the_steward_asks_again_under_the_next_id(fleet_up, tmp_path, capsys):
    cfg = fleet_up; steward = stewards_dir(cfg) / "dev-steward"
    assert re.fullmatch("applied dev-1 A at [0-9]{2}:[0-9]{2}Z", steward_says(cfg, "dev-1 A"))
    until_sync(lambda: "> dev-1 A" in fleet.capture(cfg, STEWARD_TITLE))
    pane = fleet.capture(cfg, STEWARD_TITLE)
    assert ask_cli(cfg, capsys) == (0, "dev-2\n", "")
    # its record, of dev-1's form: the same two options, their consequences and every other key, under its own id,
    # line and stamp, open
    path = steward / "questions" / "dev-2.json"
    record, first = record_of(steward, "dev-2"), record_of(steward, "dev-1")
    assert failure(path.read_bytes(), "dev-2", STEWARD_TITLE) is None and stat.S_IMODE(path.stat().st_mode) == 0o600
    assert (record["q"], record["line"], record["state"], record["closed"]) == ("dev-2", DEV_2_LINE, "open", None)
    assert [(option["letter"], option["text"]) for option in record["options"]] == [("A", "pin 24.11"), ("B", "follow unstable")]
    own = ("q", "opened", "line", "state", "closed")
    assert list(record) == list(first) and {key: record[key] for key in record if key not in own} == {
        key: first[key] for key in first if key not in own}
    assert sorted(entry.name for entry in (steward / "questions").iterdir()) == ["dev-1.json", "dev-2.json"]
    # its files, as the gateway's reader takes them: the question's row at John's rung, the item waiting on it, the
    # record open in the topic, STATUS with one waiting on John, and the number of the next question
    read = StewardReader(stewards_dir(cfg)).scan()["dev-steward"]
    assert [(row.q, row.frm, row.protected, row.rung, row.default_by) for row in read.ledger.questions] == [
        ("dev-2", "dev-worker", "no", "john", "-")]
    assert [(item.slug, item.state) for item in read.ledger.items] == [("dev-pin", "waiting-john")]
    assert "John, dev-2" in read.ledger.items[0].cells
    assert read.records["dev-2"].open and not read.records["dev-1"].open
    assert parse_status((steward / "STATUS").read_text()).waiting_john == 1
    state = json.loads((steward / "steward-state.json").read_text())
    assert (state["next_q"], state["text_version"]) == (3, 3) and state["topic_since"] <= record["opened"]
    # the session asks it: its last response ends with the question's line, said to no prompt and typed into no pane
    response = last_response(cfg, STEWARD_TITLE)
    assert response == f"{STEWARD_LEAD}\n\n{DEV_2_LINE}" and steward_detail(response, "dev-2") == STEWARD_LEAD
    assert transcript_records(cfg, STEWARD_TITLE)[-1]["message"]["content"] == [{"type": "text", "text": response}]
    assert fleet.capture(cfg, STEWARD_TITLE) == pane
    # and the gateway makes it an item of its own, filled from its record
    ctx = make_ctx(tmp_path / "state")
    sessions = [parse_session(row, "hera", None) for row in fleet_doc(cfg)["sessions"]]
    sources = FakeSources(now=time.time(), stewards=StewardReader(stewards_dir(cfg)).scan(),
                          sessions={session.id: session for session in sessions}, last_responses={STEWARD_ID: response})
    run(Engine(ctx, sources).tick())
    item = get_item(ctx.db, "stq:dev-steward:dev-2")
    assert (item["state"], item["blocking"]) == ("open", {"value": True, "how": "steward-record", "blocks": 1})
    assert [(o["label"], o["description"], o["recommended"]) for o in item["options"]] == [
        ("pin 24.11", "the fixture lock stays on 24.11", True), ("follow unstable", "the fixture lock moves every week", False)]
    assert get_item(ctx.db, "stq:dev-steward:dev-1") is None           # decided before this gateway first read
    # the number is one more than the highest it has asked, whatever became of that one
    assert steward_says(cfg, "dev-2 drop") == "dropped dev-2: dev-pin follows its default."
    assert ask_cli(cfg, capsys) == (0, "dev-3\n", "")
    assert json.loads((steward / "steward-state.json").read_text())["next_q"] == 4


def test_ask_is_refused_while_a_question_is_open(fleet_up, capsys):
    cfg = fleet_up; steward = stewards_dir(cfg) / "dev-steward"
    transcript = Path(listed(cfg.state_dir, STEWARD_TITLE)["transcript_path"])
    kept, said_before = files_of(steward), transcript.read_bytes()
    assert ask_cli(cfg, capsys) == (1, "", STILL_OPEN)                  # dev-1, as the fleet is written
    assert files_of(steward) == kept and transcript.read_bytes() == said_before
    assert talkback.read_live(cfg.state_dir, STEWARD_ID).get("response") is None
    # the question it asked again stands open as dev-1 did: it is never replaced, and its id never given as a new one
    assert re.fullmatch("applied dev-1 B at [0-9]{2}:[0-9]{2}Z", steward_says(cfg, "dev-1 B"))
    assert ask_cli(cfg, capsys) == (0, "dev-2\n", "")
    kept, said_before = files_of(steward), transcript.read_bytes()
    for _ in range(2):
        assert ask_cli(cfg, capsys) == (1, "", STILL_OPEN)
    assert files_of(steward) == kept and transcript.read_bytes() == said_before
    assert sorted(kept) == ["CLAUDE.md", "DECISIONS.md", "DIGEST.md", "LEDGER.md", "STATUS", "TOPIC.md",
                            "questions/dev-1.json", "questions/dev-2.json", "steward-state.json"]
    # any word but --drop is refused, and --drop with any other word, before anything is read or written
    for words in (["again"], ["drop"], ["--drop", "dev-2"], ["dev-2", "--drop"]):
        assert ask_cli(cfg, capsys, *words) == (1, "", ASK_TAKES), words
    assert files_of(steward) == kept and record_of(steward, "dev-2")["state"] == "open"


def test_a_second_question_is_decided_and_closed_as_the_first(fleet_up, capsys):
    cfg = fleet_up; steward = stewards_dir(cfg) / "dev-steward"
    last_decision = lambda: (steward / "DECISIONS.md").read_text().splitlines()[-1]
    steward_says(cfg, "dev-1 A")
    first = record_of(steward, "dev-1")
    assert (first["closed"]["decision"], first["closed"]["letter"]) == ("D-3", "A") and last_decision().startswith("D-3 ")
    assert ask_cli(cfg, capsys) == (0, "dev-2\n", "")
    assert steward_says(cfg, "digest") == "Digest: one item, dev-pin, waits on dev-2."
    assert steward_says(cfg, "dev-2 more") == "dev-2: pinning 24.11 freezes the fixture lock; following unstable moves it weekly."
    assert last_decision().startswith("D-3 ")                           # neither decided anything
    # a letter applied: its line, the record closed by it, the row gone, the item active and nothing waiting on John
    reply = steward_says(cfg, "dev-2 B")
    assert re.fullmatch("applied dev-2 B at [0-9]{2}:[0-9]{2}Z", reply)
    until_sync(lambda: "> dev-2 B" in fleet.capture(cfg, STEWARD_TITLE))
    second = record_of(steward, "dev-2")
    stamp = second["closed"]["at"]
    assert re.fullmatch(A_STAMP, stamp) and (second["state"], second["closed"]) == (
        "closed", {"at": stamp, "how": "john", "letter": "B", "decision": "D-4"})
    assert last_decision() == f"D-4 {stamp} dev-2 B follow unstable | by: {fixture_steward.JOHN} | post: - | mail: -"
    assert failure((steward / "questions" / "dev-2.json").read_bytes(), "dev-2", STEWARD_TITLE) is None
    read = StewardReader(stewards_dir(cfg)).scan()["dev-steward"]
    assert read.ledger.questions == () and [(item.slug, item.state) for item in read.ledger.items] == [("dev-pin", "active")]
    assert not read.records["dev-2"].open and [decision.n for decision in read.decisions] == [1, 2, 3, 4]
    assert parse_status((steward / "STATUS").read_text()).waiting_john == 0
    assert record_of(steward, "dev-1") == first                         # the first's record is as its own line left it
    # decided once: a letter after it applies nothing, by its own line's number, and so the first's by its own
    assert steward_says(cfg, "dev-2 A") == "closed dev-2 D-4, nothing applied"
    assert steward_says(cfg, "dev-1 B") == "closed dev-1 D-3, nothing applied"
    assert steward_says(cfg, "digest") == "Digest: one item, dev-pin, is settled by D-4."
    assert last_decision().startswith("D-4 ") and record_of(steward, "dev-2") == second
    # a letter of a question it never asked is no answer
    assert steward_says(cfg, "dev-3 A") == "Noted: dev-3 A."


def test_ask_drop_closes_the_open_question_as_a_drop_does(fleet_up, capsys):
    cfg = fleet_up; steward = stewards_dir(cfg) / "dev-steward"
    transcript = Path(listed(cfg.state_dir, STEWARD_TITLE)["transcript_path"])
    decisions = lambda: (steward / "DECISIONS.md").read_text().splitlines()
    pane, said_before = fleet.capture(cfg, STEWARD_TITLE), transcript.read_bytes()
    assert ask_cli(cfg, capsys, "--drop") == (0, "dev-1\n", "")
    first = record_of(steward, "dev-1"); stamp = first["closed"]["at"]
    assert re.fullmatch(A_STAMP, stamp) and (first["state"], first["closed"]) == (
        "closed", {"at": stamp, "how": "drop", "letter": None, "decision": "D-3"})
    assert decisions()[-1] == f"D-3 {stamp} dev-1 drop hold | by: {fixture_steward.JOHN} | post: - | mail: -"
    assert StewardReader(stewards_dir(cfg)).scan()["dev-steward"].ledger.questions == ()
    # the fleet's own act: typed into no pane, said in no transcript and no live response
    assert fleet.capture(cfg, STEWARD_TITLE) == pane and transcript.read_bytes() == said_before
    assert talkback.read_live(cfg.state_dir, STEWARD_ID).get("response") is None
    # with none open it prints nothing, returns 0 and writes nothing
    kept = files_of(steward)
    assert ask_cli(cfg, capsys, "--drop") == (0, "", "") and files_of(steward) == kept
    # ask is taken again, and gives the next id; that one is dropped in its turn, by its own line
    assert ask_cli(cfg, capsys) == (0, "dev-2\n", "")
    assert ask_cli(cfg, capsys, "--drop") == (0, "dev-2\n", "")
    second = record_of(steward, "dev-2")
    assert (second["state"], second["closed"]["how"], second["closed"]["decision"]) == ("closed", "drop", "D-4")
    assert decisions()[-1] == (f"D-4 {second['closed']['at']} dev-2 drop hold | by: {fixture_steward.JOHN} | post: - | "
                               "mail: -") and len(decisions()) == 4
    assert record_of(steward, "dev-1") == first
    kept = files_of(steward)
    assert ask_cli(cfg, capsys, "--drop") == (0, "", "") and files_of(steward) == kept
    assert ask_cli(cfg, capsys) == (0, "dev-3\n", "")


def test_a_session_set_to_queue_answers_a_send_as_queued(fleet_up, capsys):
    cfg = fleet_up
    transcript = Path(listed(cfg.state_dir, "dev-prose")["transcript_path"])
    kept, doc = transcript.read_bytes(), fleet_doc(cfg)
    code, out, err = set_cli(cfg.state_dir, capsys, "dev-prose", "queue=on")
    assert (code, err) == (0, "") and json.loads(out) == {"session": listed(cfg.state_dir, "dev-prose"), "queue": "on"}
    assert fleet_doc(cfg) == doc                                        # no row changed: the switch is beside them
    sent = typed_to(cfg, PROSE_ID, "Append speed most.")
    answer = json.loads(sent.stdout)
    assert sent.returncode == 0 and answer == {
        "success": True, "session_id": PROSE_ID, "session_title": "dev-prose", "message": "Append speed most.",
        "tagged": False, "delivery": "queued", "submitted": False}
    # which the gateway's reader of agent-deck's answer takes as sent, queued, and John reads as hera's line for it
    assert _outcome(RunResult(sent.returncode, answer, 0, "", False), "s-1") == ("sent", "queued")
    assert vocab.DELIVERY[("sent", "queued")] == "Queued; the session is working"
    # the composer took the line, and the turn that would answer it has not come: no record, and nothing said
    until_sync(lambda: "> Append speed most." in fleet.capture(cfg, "dev-prose"))
    assert transcript.read_bytes() == kept and talkback.read_live(cfg.state_dir, PROSE_ID).get("response") is None
    again = typed_to(cfg, PROSE_ID, "And the flush?")
    assert again.returncode == 0 and json.loads(again.stdout)["delivery"] == "queued" and transcript.read_bytes() == kept
    # it is that session's alone
    assert steward_says(cfg, "digest") == "Digest: one item, dev-pin, waits on dev-1."
    # off: the turn ends, and each queued line is John's prompt with its reply after it, in the order they came
    code, out, err = set_cli(cfg.state_dir, capsys, "dev-prose", "queue=off")
    assert (code, err) == (0, "") and json.loads(out) == {"session": listed(cfg.state_dir, "dev-prose"), "queue": "off"}
    said = [record["message"]["content"] for record in transcript_records(cfg, "dev-prose")][2:]
    assert said == ["Append speed most.", [{"type": "text", "text": scripted_reply("dev-prose", 0)}],
                    "And the flush?", [{"type": "text", "text": scripted_reply("dev-prose", 1)}]]
    assert last_response(cfg, "dev-prose") == scripted_reply("dev-prose", 1)
    # and a send after it is submitted, and answered at once, as any is
    after = typed_to(cfg, PROSE_ID, "Thanks.")
    assert after.returncode == 0 and json.loads(after.stdout)["delivery"] == "submitted"
    assert last_response(cfg, "dev-prose") == scripted_reply("dev-prose", 2)
    until_sync(lambda: "> Thanks." in fleet.capture(cfg, "dev-prose"))
    assert [fleet.capture(cfg, "dev-prose").count(f"> {line}") for line in ("Append speed most.", "And the flush?", "Thanks.")] == [1, 1, 1]
    # off again changes nothing, and a session at its menu is refused before the queue, as agent-deck refuses one
    kept = transcript.read_bytes()
    assert set_cli(cfg.state_dir, capsys, "dev-prose", "queue=off")[0] == 0 and transcript.read_bytes() == kept
    assert set_cli(cfg.state_dir, capsys, "dev-menu", "queue=on")[0] == 0
    at_menu = typed_to(cfg, MENU_ID, "hello")
    assert at_menu.returncode == 1 and json.loads(at_menu.stdout)["delivery"] == "menu_open"
    assert set_cli(cfg.state_dir, capsys, "dev-menu", "queue=off")[0] == 0
    assert "> hello" not in fleet.capture(cfg, "dev-menu") and last_response(cfg, "dev-menu") == panes.MENU_PREAMBLE


# Beyond the brief's five, and without tmux: the steward's own reading of which question is open; the queue's
# refusals, what it leaves alone and where it is kept; and the two sentences of C4.6 that say all this.

def test_the_fixture_steward_reads_its_open_question_from_its_record_and_asks_the_next(tmp_path):
    now = 1794090010.0  # 2026-11-07T22:20:10Z
    steward = laid_out(tmp_path, now)
    assert fixture_steward.line("dev-1") == panes.STEWARD_LINE
    assert fixture_steward.record("dev-1", "20261107T222010Z", STEWARD_TITLE) == record_of(steward, "dev-1")
    assert fixture_steward.open_question(steward) == "dev-1"
    with pytest.raises(fixture_steward.StillOpen):
        fixture_steward.ask(steward, now + 30)
    assert respond(steward, "dev-1 A", now + 60) == "applied dev-1 A at 22:21Z"
    assert fixture_steward.open_question(steward) is None
    assert fixture_steward.ask(steward, now + 120) == "dev-2" and fixture_steward.open_question(steward) == "dev-2"
    record = record_of(steward, "dev-2")
    assert record == fixture_steward.record("dev-2", "20261107T222210Z", STEWARD_TITLE) and record["line"] == DEV_2_LINE
    assert parse_q_line(record["line"]).q_id == "dev-2"
    status = parse_status((steward / "STATUS").read_text())
    assert status.waiting_john == 1 and (steward / "STATUS").read_text().startswith("20261107T222210Z ")
    assert "| dev-2 | dev-worker | no | 22:22Z | john | - | pin the fixture fleet's nixpkgs | - |\n## Workers\n" in (
        steward / "LEDGER.md").read_text()
    # its record closed by hand is no open question, and neither is one that a line of DECISIONS.md has decided
    path = steward / "questions" / "dev-2.json"
    path.write_text(json.dumps({**record, "state": "closed"}))
    assert fixture_steward.open_question(steward) is None
    path.write_text(json.dumps(record))
    assert fixture_steward.open_question(steward) == "dev-2"
    # a record it cannot read leaves the question open until a line decides it, as dev-1's always was
    path.write_bytes(b'{"v": 1,')
    assert fixture_steward.open_question(steward) == "dev-2"
    assert respond(steward, "dev-2 B", now + 180) == "applied dev-2 B at 22:23Z" and path.read_bytes() == b'{"v": 1,'
    assert fixture_steward.open_question(steward) is None
    assert respond(steward, "DEV-2 a", now + 240) == "closed dev-2 D-4, nothing applied"
    # and a fleet's files with no record at all, as an earlier build's, ask dev-1 and then dev-2
    bare = laid_out(tmp_path / "bare", now)
    shutil.rmtree(bare / "questions")
    assert fixture_steward.open_question(bare) == "dev-1"
    respond(bare, "dev-1 drop", now + 60)
    assert fixture_steward.open_question(bare) is None and fixture_steward.ask(bare, now + 120) == "dev-2"
    assert stat.S_IMODE((bare / "questions").stat().st_mode) == 0o700 and record_of(bare, "dev-2")["state"] == "open"


def test_ask_and_its_drop_refuse_production_and_a_fleet_that_is_not_written(tmp_path, capsys):
    cfg = dev(tmp_path)
    for words in ([], ["--drop"]):
        capsys.readouterr()
        assert main([*DEV(tmp_path), "dev-fleet", "ask", *words]) == 1
        assert capsys.readouterr() == ("", "the fixture fleet is not written: run dev-fleet up first\n")
    assert not (tmp_path / "fleet").exists()
    prod = tmp_path / "prod"; prod.mkdir()
    (prod / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "127.0.0.2"\n')
    for words in ([], ["--drop"]):
        assert main(["--env", "prod", "--state-dir", str(prod), "dev-fleet", "ask", *words]) == 1
        assert capsys.readouterr() == ("", "the fixture fleet is the development gateway's: run it with --env dev\n")
    assert [path.name for path in prod.iterdir()] == ["gateway.toml"]


def test_a_queue_is_a_panes_alone_takes_on_or_off_and_leaves_the_row_and_the_live_state_as_they_were(tmp_path, capsys):
    cfg = dev_state(tmp_path); doc = fleet_doc(cfg); queued = tmp_path / fake_cli.QUEUED
    talkback.write_live(tmp_path, PROSE_ID, status="running", substate="running", response="said")
    live = talkback.read_live(tmp_path, PROSE_ID)
    for words, why in ((["dev-prose", "queue=maybe"], "queue takes on or off, not maybe\n"),
                       (["dev-prose", "queue="], "queue takes on or off, not \n"),
                       (["dev-idle", "queue=on"], "queue is a pane's alone: dev-idle has none for the stand-in to type into\n"),
                       (["dev-remote-shell", "queue=on"], "queue is a pane's alone: dev-remote-shell has none for the stand-in to type into\n"),
                       (["dev-prose", "queue=on", "queue=off"], "queue is given twice\n"),
                       (["dev-prose", "status=running", "queue=maybe"], "queue takes on or off, not maybe\n")):
        assert set_cli(tmp_path, capsys, *words) == (1, "", why), words
    assert fleet_doc(cfg) == doc and not queued.exists() and talkback.read_live(tmp_path, PROSE_ID) == live
    for words in (["--remote", "dev-remote", "queue=on"], ["--mail", "queue=on"]):
        assert set_cli(tmp_path, capsys, *words)[0] == 1
    # on, alone: one file by the session's id, the row and its live state as they were
    assert set_cli(tmp_path, capsys, "dev-prose", "queue=on")[0] == 0
    assert [path.name for path in queued.iterdir()] == [PROSE_ID] and (queued / PROSE_ID).read_bytes() == b""
    assert stat.S_IMODE((queued / PROSE_ID).stat().st_mode) == 0o600 and stat.S_IMODE(queued.stat().st_mode) == 0o700
    assert fleet_doc(cfg) == doc and talkback.read_live(tmp_path, PROSE_ID) == live
    # with a change of the row, the row is written and its live status and substate cleared, as a set without it
    code, out, _ = set_cli(tmp_path, capsys, "dev-prose", "status=running", "queue=on")
    assert code == 0 and json.loads(out) == {"session": listed(tmp_path, "dev-prose"), "queue": "on"}
    assert listed(tmp_path, "dev-prose")["status"] == "running" and talkback.read_live(tmp_path, PROSE_ID).keys() == {
        "response", "response_at"}
    # before a hold, which stays the line's last assignment
    code, out, _ = set_cli(tmp_path, capsys, "dev-prose", "queue=off", "hold=a draft", "queue=on")
    assert code == 0 and json.loads(out) == {"session": listed(tmp_path, "dev-prose"), "hold": "a draft queue=on", "queue": "off"}
    assert list(queued.iterdir()) == []
    # and a fleet written again queues nothing
    assert set_cli(tmp_path, capsys, "dev-prose", "queue=on")[0] == 0 and (queued / PROSE_ID).exists()
    fleet.write_fleet(cfg)
    assert list(queued.iterdir()) == []
    with (tmp_path / "gateway.toml").open("a") as toml:      # the keys that production's file must hold
        toml.write(f'origin = "{WEB_ORIGIN}"\nforwarders = []\n')
    with pytest.raises(fleet.FleetError, match="--env dev"):
        fleet.set_session(load_config("prod", state_dir=tmp_path), "dev-prose", {}, queue=True)


def test_c4_6_says_what_ask_asks_what_its_drop_closes_and_what_a_queue_answers():
    sets = c4_6("`agent-inbox --env dev dev-fleet set`")
    assert "`queue=<on or off>`" in sets and "`delivery` `queued`" in sets and "`Queued; the session is working`" in sets
    assert '`{"session": <row>, "queue": <"on" or "off">}`' in sets
    record = c4_6("A record.")
    assert "`dev-fleet ask`" in record and "`dev-<n>`" in record and "`questions/dev-<n>.json`" in record
    assert "`dev-fleet ask --drop`" in record and STILL_OPEN.strip() in record


def test_a_fleet_written_again_asks_dev_1_alone(tmp_path):
    # `up` after a `down` writes the fleet's files again and removes nothing else of them (the README's step 8): a
    # question that the fleet before it asked again would else be the steward's last, and dev-1 could not be answered
    cfg = dev_state(tmp_path); steward = stewards_dir(cfg) / "dev-steward"
    respond(steward, "dev-1 A", time.time())
    assert fleet.ask(cfg) == "dev-2" and fixture_steward.open_question(steward) == "dev-2"
    fleet.write_fleet(cfg)
    assert [entry.name for entry in (steward / "questions").iterdir()] == ["dev-1.json"]
    assert fixture_steward.open_question(steward) == "dev-1"
    assert json.loads((steward / "steward-state.json").read_text())["next_q"] == 2
    assert talkback.read_live(tmp_path, STEWARD_ID) == {}
    assert re.fullmatch("applied dev-1 B at [0-9]{2}:[0-9]{2}Z", respond(steward, "dev-1 B", time.time()))
    assert fleet.ask(cfg) == "dev-2"
