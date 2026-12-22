# gateway/tests/test_e2e.py
import asyncio, json, subprocess
from contextlib import closing
from pathlib import Path
import pytest
from agent_inbox.routercopy import vendor, COPY_FILES, current
from agent_inbox.server import build_context, startup
from agent_inbox.devfleet import fleet
from agent_inbox.api.app import build_app
from agent_inbox.store import get_item, get_messages, open_store
from agent_inbox.readers.routerstore import read_row
from agent_inbox.readers.discussions import find_turn
from agent_inbox.launch import data_dir
from agent_inbox.clock import ts
from agent_inbox.devfleet.talkback import scripted_reply
from tests.helpers import REQUIRED_KEYS, run, client_for, signed, enrol, dev_config, nothing_posted, settled
from tests.helpers import DIALOG_COMMIT_ENV, copy_imports_outside_it
# The live checks' own, below the brief's three tests
import os, shutil
from agent_inbox.clock import Clock
from agent_inbox.config import Config, load_config
from agent_inbox.engine import _steward_session  # the lookup the ruling on Task 32 names
from agent_inbox.executors.conductor import REFUSED_EXIT, SEND_TIMEOUT_S, _outcome, send_argv
from agent_inbox.ids import STEWARD
from agent_inbox.readers.catalog import Catalog, parse_session
from agent_inbox.readers.run import run_json
from agent_inbox.readers.stewards import StewardReader

ANSWER_ID = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
MESSAGE_ID = "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"

CONDUCTOR = Path.home() / ".local/share/agent-deck/conductor"
LAUNCHER = Path(__file__).parents[1] / "launcher.py"
pytestmark = pytest.mark.hera
# Amended for the coordinator's ruling on Task 40 (in 40d): every subprocess here has a bound, so that a hung git or
# interpreter ends the run, and every interpreter runs as the gateway runs the launcher, `-I -B`.
SUBPROCESS_TIMEOUT_S = 60

def head():
    return subprocess.run(["git", "-C", str(CONDUCTOR), "rev-parse", "HEAD"], check=True, capture_output=True,
                          text=True, timeout=SUBPROCESS_TIMEOUT_S).stdout.strip()

async def begun(ctx):
    """The catalog read, hera's listing and the conductors, as the gateway's loops read it first, then the startup and
    one tick of the engine, as test_devfleet's hera test begins one (the coordinator's ruling on Task 40, in 40d): so
    that the fixture sessions are catalogued, and nothing is Positron's for want of its session."""
    await ctx.catalog.refresh_local()
    await ctx.catalog.refresh_conductors()
    await startup(ctx)
    await ctx.engine.tick()

WORKED_WITHIN_S = 60.0  # the worker's passes until a turn is done, each a launcher's run
TURN_ENDED = ("ready", "done", "notice", "held")  # the copy's states of a turn that the worker has finished with


async def worked(cfg, ctx, turn_key, chat_id):
    """The discussion worker's stand-in run (`fleet.tick`, the copy's own `direct_threads.tick()`) until the turn
    `turn_key` is ended, which must be with its reply, then the catalog read and the engine ticked until the chat's
    last message of John's is `replied`: what the fleet's loop and the serving gateway's do between them for a chat
    bound to a discussion (C8.7's dev-tick)."""
    store = data_dir(cfg) / "direct-threads.sqlite3"
    async with asyncio.timeout(WORKED_WITHIN_S):
        while find_turn(store, turn_key).state not in TURN_ENDED:
            await asyncio.to_thread(fleet.tick, cfg)
            await asyncio.sleep(0.2)
    assert find_turn(store, turn_key).state in ("ready", "done"), find_turn(store, turn_key)
    async with asyncio.timeout(30):
        while True:
            await ctx.catalog.refresh_local()
            await ctx.engine.tick()
            johns = [m for m in get_messages(ctx.db, chat_id, None, 20)[0] if m["from"] == "john"]
            if johns[0]["delivery"]["state"] == "replied":
                return
            await asyncio.sleep(0.2)


def skip_unless_r1r2(cfg):
    with closing(open_store(cfg.store_path)) as db:  # a store left to the collector fails the run under -W error
        copy = current(db, cfg)
    assert copy is not None
    director = copy.dir / "director"
    if "principal" not in (director / "discord_qna.py").read_text() or \
            "def submit_main" not in (director / "direct_threads.py").read_text():
        pytest.skip("R1 and R2 are not yet in the approved router copy")

def test_the_copy_holds_every_director_module_its_files_import():
    """At the commits these tests take the copy from, the conductor's HEAD and the dialog paths' commit when
    AGENT_INBOX_DIALOG_COMMIT names one, no file of the copy imports a module of the director's that the copy does
    not take (`copy_imports_outside_it`, from git objects alone): at 041c845 `direct_threads.py` began to import
    `heartbeat_wake`, which the copy then lacked, and every launcher's run of that copy ended at the import."""
    if not (CONDUCTOR / ".git").exists():
        pytest.skip("needs hera's conductor")
    commits = {"the conductor's HEAD": head()}
    if os.environ.get(DIALOG_COMMIT_ENV):
        commits[DIALOG_COMMIT_ENV] = os.environ[DIALOG_COMMIT_ENV]
    for what, commit in commits.items():
        assert copy_imports_outside_it(CONDUCTOR, commit) == [], f"{what}, {commit}"

def test_copy_and_live_tree_share_one_store(tmp_path):
    if not ((CONDUCTOR / ".git").exists() and (CONDUCTOR / "venv/bin/python3").exists()):
        pytest.skip("needs hera's conductor and its venv")  # off hera (the coordinator's ruling on Task 40, in 40d)
    commit = head()
    live = tmp_path / "live" / "director"; live.mkdir(parents=True)
    for name in COPY_FILES:                     # the "live tree": the same files, from git objects, in another place
        (live / name).write_bytes(subprocess.run(["git", "-C", str(CONDUCTOR), "show", f"{commit}:director/{name}"],
                                                 check=True, capture_output=True, timeout=SUBPROCESS_TIMEOUT_S).stdout)
    copy = vendor(CONDUCTOR, commit, tmp_path / "router")
    # the columns named, so that one the conductor adds to the table at its HEAD breaks nothing here (40d's ruling)
    scanner = ("import sys; sys.path.insert(0, sys.argv[1]); import discord_qna as q; db = q.connect(); "
               "db.execute(\"INSERT INTO questions (id, location, identity, snapshot, fingerprint, status, created, "
               "reply, result) VALUES ('0123456789ab','local/x','{}','{}','f','pending',1.0,NULL,NULL)\"); db.commit()")
    subprocess.run([str(CONDUCTOR / "venv/bin/python3"), "-I", "-B", "-c", scanner, str(live)], check=True,
                   timeout=SUBPROCESS_TIMEOUT_S)
    out = subprocess.run([str(CONDUCTOR / "venv/bin/python3"), "-I", "-B", str(LAUNCHER), "--code",
                          str(copy.dir / "director"), "--data", str(live), "probe"], check=True, capture_output=True,
                         text=True, timeout=SUBPROCESS_TIMEOUT_S)
    probe = json.loads(out.stdout)
    assert probe["router_db"] == str(live / "discord-qna.sqlite3") and probe["question_ids"] == ["0123456789ab"]

@pytest.mark.needs_r1r2
def test_answer_through_the_copy_types_into_the_fixture_pane(tmp_path):
    cfg = dev_config(tmp_path)
    skip_unless_r1r2(cfg)
    ctx = None
    try:
        fleet.up(cfg)
        (row_id,) = fleet.register(cfg)
        ctx = build_context(cfg); run(begun(ctx))
        device = enrol(ctx)
        item = get_item(ctx.db, f"qna:{row_id}")
        # amended for the coordinator's ruling on Task 40 (in 40d): the menu's second option, not its default, so that
        # what R1 keys is seen in the pane; and the receipt waited for, since the hold of 0 applies on its own tick
        body = {"answer_id": ANSWER_ID, "choice": "2", "condition": None, "display_digest": item["display_digest"],
                "given_at": ts(ctx.clock.now()), "hold_ms": 0, "outbox": False, "path": "screen"}
        async def go():
            async with client_for(build_app(ctx)) as c:
                r = await signed(c, "POST", f"/v1/items/qna:{row_id}/answer", body=json.dumps(body).encode(),
                                 keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
                assert r.status == 202
                receipt = await settled(ctx, device, ANSWER_ID, timeout_s=30)
                # The coordinator's ruling on M32 and M60 of the whole-branch review: `settled` returns the first
                # receipt past the hold and `sending`, and no engine tick runs here to move `awaiting_confirmation` on
                # (withdrawal's rule 1), so R1 itself must confirm the fixture menu, within its own call.
                assert receipt["state"] == "recorded", (
                    f"R1 must answer `recorded` for the fixture menu within its own call, not {receipt['state']}")
        run(go())
        # amended for Task 12 of the dialog plan: the menu answered on its second row becomes a composer
        assert "Using Permissive for the evaluation." in fleet.capture(cfg, "dev-menu")
        row = read_row(data_dir(cfg) / "discord-qna.sqlite3", row_id)
        assert (row.status, row.reply) == ("recorded", f"app:{device}:screen:{ANSWER_ID}")
        assert get_item(ctx.db, f"qna:{row_id}")["answer"]["receipt"]["state"] == "recorded"
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning

@pytest.mark.needs_r1r2
def test_chat_turn_through_r2_submit(tmp_path):
    cfg = dev_config(tmp_path)
    skip_unless_r1r2(cfg)
    ctx = None
    try:
        fleet.up(cfg)
        fleet.bind_discussion(cfg, "dev-prose")
        ctx = build_context(cfg); run(begun(ctx))
        device = enrol(ctx)
        chat_id = "chat:" + fleet.session_id(cfg, "dev-prose")
        body = {"message_id": MESSAGE_ID, "text": "Append speed most.", "as_command": False, "confirm": None, "hold_ms": 0}
        async def go():
            async with client_for(build_app(ctx)) as c:
                r = await signed(c, "POST", f"/v1/chats/{chat_id}/messages", body=json.dumps(body).encode(),
                                 keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
                assert r.status == 202
                await settled(ctx, device, MESSAGE_ID, timeout_s=30)  # its own tick: 40d's ruling on Task 40
        run(go())
        turn = find_turn(data_dir(cfg) / "direct-threads.sqlite3", f"app:{device}:{MESSAGE_ID}")
        assert (turn.state, turn.body) == ("received", "Append speed most.")
        john = [m for m in get_messages(ctx.db, chat_id, None, 20)[0] if m["from"] == "john"]
        assert john[0]["delivery"]["state"] == "saved"
        # the worker's stand-in then delivers the turn, and the gateway's tick takes its reply for the chat
        run(worked(cfg, ctx, f"app:{device}:{MESSAGE_ID}", chat_id))
        chat = get_messages(ctx.db, chat_id, None, 20)[0]
        assert [m["delivery"]["state"] for m in chat if m["from"] == "john"] == ["replied"]
        assert [m["text"] for m in chat if m["from"] == "agent"][0] == scripted_reply("dev-prose", 0)
        nothing_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


# Beyond the brief's three tests: the live checks that the coordinator's rulings carry to Task 40 (progress.md, the
# rulings on Tasks 32 and 34 and the entry that carries them here). The first runs the agent-deck that hera has
# installed, the one a production gateway.toml names by default, in an environment of the test's own, where its profile
# holds no session and its tmux has no server, so that nothing is there to be typed into and nothing of hera's is read
# or written. The second reads hera's own listing, as the catalog reads it every 10 s, and the stewards' meta.json, and
# writes nothing; it runs no `conductor status` (see its docstring).
# The agent-deck whose `session send` exits were read for REFUSED_EXIT: first 1.16.38, read again for 1.16.39 on
# 2026-11-17, when hera's installed agent-deck had moved to it, again for 1.16.40 on 2026-11-28, when it had moved to
# that, again for 1.16.41 later that day, when it had moved once more, again for 1.16.42 on 2026-12-04, two days
# after it had moved to that, again for 1.16.44 on 2026-12-08, a day after it had moved to that, and again for
# 1.16.46 on 2026-12-22, the day that it had moved to that, each time by
# the sources of the installed builds compared in what the conductor route's send calls and reads, and by the test
# below run on each (the second test's docstring says what was compared).
#
# What the version is held for (CC-169). The conductor route reads agent-deck's exit 2 with a JSON error as "refused
# before anything was typed" (`conductor.REFUSED_EXIT`), and keeps such an answer to try again. Two things stand
# under that reading. What agent-deck DOES for the route's own send is a behaviour, and the first test below holds
# it on whatever build is installed. That exit 2 can come ONLY before typing is a property of the source, which no
# run can show; it was read for each build named here. A new build makes that reading old, and that is a debt, not
# a fault of the gateway's: so a build of the same series (major.minor) that was not read is an EXPECTED failure of
# the second test below, by name and with what is owed, and fails nothing; and a build of another series fails the
# first, since a series is where a command's contract may change.
CONFIRMED_AGENT_DECK = "1.16.46"
UNKNOWN_SESSION = "00000000-0000000000"  # a session id of C0.5's form that no profile holds: made at the epoch
SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin"


def installed_agent_deck() -> str:
    """The agent-deck on hera's PATH, which a production gateway.toml names by default (`agent-deck`)."""
    found = shutil.which("agent-deck")
    if found is None:
        pytest.skip("agent-deck is not installed")
    return found


def production_config(state: Path, agent_deck: str) -> Config:
    """A production configuration whose state directory is the test's own `state`, naming `agent_deck` as gateway.toml
    names it, so that nothing of production's state directory is read or made."""
    state.mkdir(parents=True, exist_ok=True)
    (state / "gateway.toml").write_text(REQUIRED_KEYS + f'agent_deck = {json.dumps(agent_deck)}\n')
    return load_config("prod", state_dir=state)


def isolate(monkeypatch, tmp_path: Path) -> Path:
    """Make this process's environment, for the test, one that leads agent-deck to nothing of hera's, and return the
    tmux directory it names: HOME, TMPDIR and TMUX_TMPDIR directories of the test's, TMUX empty, as
    `launch.development_env` makes it, the system's PATH, and no other variable but pytest's own, so that no XDG_*
    directory, AGENTDECK_* setting or CLAUDE_CONFIG_DIR of the session running the tests leads it back to hera's profile
    (agent-deck's own tests isolate it so: a new HOME and no XDG_* variable, internal/agentpaths/paths.go)."""
    made = {name: tmp_path / name for name in ("home", "tmp", "tmux")}
    for path in made.values():
        path.mkdir()
    for name in [name for name in os.environ if name != "PYTEST_CURRENT_TEST"]:
        monkeypatch.delenv(name)
    for name, value in {"HOME": made["home"], "TMPDIR": made["tmp"], "TMUX_TMPDIR": made["tmux"], "TMUX": "",
                        "PATH": SYSTEM_PATH}.items():
        monkeypatch.setenv(name, str(value))
    return made["tmux"]


def installed_version(agent_deck: str) -> str:
    """The version that the installed agent-deck says it is (`agent-deck version --json`)."""
    said = subprocess.run([agent_deck, "version", "--json"], capture_output=True, encoding="utf-8", timeout=60,
                          check=True)
    return json.loads(said.stdout)["version"]


def series(version: str) -> str:
    """A version's series, its major and minor: `1.16` of `1.16.42`."""
    return ".".join(version.split(".")[:2])


def test_agent_deck_refuses_the_conductor_routes_send_with_exit_2_before_it_types(tmp_path, monkeypatch):
    """The installed agent-deck, whatever its build, exits 2, the conductor route's REFUSED_EXIT, for the route's
    own send (`send_argv`) to a session it cannot find and for that send with a flag it does not take, each made
    through the gateway's runner as `_locked` makes it; it answers the first with its JSON error, `NOT_FOUND`, which
    the runner keeps and the route reads as `refused`, `not_sent`, and the second with its usage, no JSON error,
    which the route reads as `uncertain`, failing closed (the coordinator's ruling on Task 40, in 40d); and it types
    nothing, its profile holding no session and its tmux no server.

    It holds on any build of the series that was read (CC-169; `CONFIRMED_AGENT_DECK` and the note over it): what
    the route depends on is this behaviour, and a new build that keeps it fails nothing here. Three things fail it,
    each a cause: a build of another series; a flag of the route's own send that `session send --help` no longer
    names; and either of the two sends answered otherwise. That exit 2 comes only before typing is the source's
    to say, and is the next test's."""
    agent_deck = installed_agent_deck()
    cfg = production_config(tmp_path / "state", agent_deck)
    tmux = isolate(monkeypatch, tmp_path)
    version = installed_version(agent_deck)
    assert series(version) == series(CONFIRMED_AGENT_DECK), (
        f"agent-deck {version} is of another series than {CONFIRMED_AGENT_DECK}, for which its `session send` exits "
        "were read: read them again before REFUSED_EXIT is trusted")
    listed = subprocess.run([agent_deck, "list", "--json"], capture_output=True, encoding="utf-8", timeout=60,
                            check=True)
    assert json.loads(listed.stdout) == []  # the profile is the test's own, with no session in it: nothing is sent
    argv = send_argv(cfg, parse_session({"id": UNKNOWN_SESSION}, cfg.name, None))
    usage = subprocess.run([agent_deck, "session", "send", "--help"], capture_output=True, encoding="utf-8",
                           timeout=60)
    flags = [word for word in argv if word.startswith("--") and word != "--"]
    assert flags == ["--json", "--no-tag", "--message-file", "--no-wait", "--require-input-prompt"]
    assert [flag for flag in flags if flag.removeprefix("--") not in usage.stdout + usage.stderr] == []
    refused = run(run_json(argv, stdin="pause", timeout=SEND_TIMEOUT_S))
    assert (refused.code, refused.timed_out, refused.data["success"], refused.data["code"]) == (
        REFUSED_EXIT, False, False, "NOT_FOUND")
    assert _outcome(refused, "test") == ("refused", "not_sent")
    flagged = [*argv[:-2], "--not-a-flag", *argv[-2:]]  # ... "--require-input-prompt", "--not-a-flag", "--", <id>
    unknown = run(run_json(flagged, stdin="pause", timeout=SEND_TIMEOUT_S))
    assert (unknown.code, unknown.data, _outcome(unknown, "test")) == (REFUSED_EXIT, None, ("uncertain", None))
    assert list(tmux.iterdir()) == []  # no tmux server came up under the test's TMUX_TMPDIR


def test_the_installed_agent_decks_send_exits_were_read_in_its_source(tmp_path, monkeypatch):
    """What no run can show: that for the route's own send agent-deck exits 2 ONLY before anything is typed. It was
    read in the source of each build named below, the last of them `CONFIRMED_AGENT_DECK`. Where the installed build
    is that one, this passes. Where it is another of the same series, the reading is owed and this is an expected
    failure that says so, and fails no suite (CC-169): the gateway is not at fault for a build it was not read
    against, and the behaviour that it leans on is held by the test above on that very build. To settle it: read the
    new build's source as below, add what was compared here, and move the constant.

    In 1.16.46, for the route's argv, the source exits 2 at two places alone, a session it cannot find and a flag
    it does not take, each before anything is typed (cmd/agent-deck/session_send_cmd.go:263-271,
    telemetry_features.go:187-196), but for a panic it does not recover; and `--no-wait` sends in the call, never
    queued for agent-deck's own worker (session_send_cmd.go:274), so that its exits 0 and 1 may follow typing,
    which the route reads by `submitted` and `delivery` (`conductor._outcome`).

    So did 1.16.38, for which the exits were first read. They were read again for 1.16.39 on 2026-11-17, between the
    sources of the two builds that hera had installed, the fork's e144460d (1.16.38) and dd9762bc (1.16.39), each
    matched to its build's source in the Nix store by its files' hashes. session_send_cmd.go is the same before its line
    441, so that the lines then named, 219-226 and 260, stood in both, and telemetry_features.go, cli_utils.go,
    session_send_prompt_guard.go and session_send_queue_cmd.go are the same whole; no `exitCLI(2)` or `os.Exit(2)` is
    new but in two new commands, `connect` and `orders`; the deliveries that `conductor._untyped` reads as nothing
    typed are given where they were, none after a batch of keys; the input prompt's guard's two errors are unchanged,
    and the composer guard's `composer_blocked` has new wordings, of which none ends as those do; a refusal's JSON has
    new fields, which the route does not read; and a send that failed after its typing began, `send_failed` before, may
    now be `typed_not_submitted`, each `uncertain` to the route. `session send --help` is the same in both builds, and
    both gave this test's two sends the same JSON error and the same usage.

    They were read again for 1.16.40 on 2026-11-28, hera's installed agent-deck having moved to it, between dd9762bc
    and the fork's 609a8423 (1.16.40), which the build's derivation names, each matched to its source in the Nix store
    by its files' hashes as before, the Nix build's one patch (the `remote_agent` of `version --json`, and the remote
    channel's probe of it) the same in both but for a hunk's context. From 2026-11-19 hera had run a second 1.16.39,
    built of f5245fdd, which the version cannot tell from the first: its source differs from dd9762bc's in no file of
    cmd/agent-deck but a test, and beyond it, in what agent-deck runs, only in how a launch sources an env file
    (internal/session/env.go). session_send_cmd.go differs before its line 403 in five places and is 1.16.39's from
    there on, from its line 396: three wordings of the usage, two of `--json` and one of tagging; a blank positional
    message, now refused with exit 1 (200-203) as a blank message file was and is (message_input.go, the same whole);
    and a prompt gate for Antigravity in the wait that `--no-wait` skips (398-404); so that the lines named above were
    six below 1.16.39's, 225-232 and 266. telemetry_features.go, session_send_prompt_guard.go, session_send_residue.go,
    session_send_verify.go and session_send_transport.go are the same whole. cli_utils.go finds a session by a new rule
    (`matchSessionRef`, session_ref_match.go: the exact id, the exact title, a prefix of 4 characters of one id, where
    it was 6, then the title with its case and leading decoration ignored) and answers `NOT_FOUND` as it did for a
    reference that nothing matches; session_send_queue_cmd.go differs only in its worker's watch for a landed send,
    `notSentDeliveries` unchanged; and session_send_envelope.go only in tagging, which `--no-tag` turns off. No
    `exitCLI(2)` or `os.Exit(2)` is new but in `feedback`, `recall timeline` and `session focus`, and no exit by a
    computed code but in `msg`, `open` and a new command, `todo`; the deliveries that `conductor._untyped` reads, the
    two guards' errors and the JSON of a refusal and of a send are given by the same lines, unchanged. The three builds
    gave this test's two sends the same JSON error and the same exits, and this test, its pin at each build's version,
    passed on each; the usage, and `session send --help`, differ between 1.16.39 and 1.16.40 in those three wordings
    alone.

    They were read again for 1.16.41 later on 2026-11-28, hera's installed agent-deck having moved once more, between
    609a8423 and the fork's 636a534e (1.16.41), which the build's derivation names, each matched to its source in the
    Nix store by its files' hashes as before, the Nix build's one patch the same file in both. session_send_cmd.go
    differs in five places: a wording of the usage, `--timeout`'s (96); a budget made of that timeout once the flags are
    parsed (165; session_send_budget.go, new), by which a send with `--wait` or `--stream` now waits for the agent and
    for its reply within the one timeout, and any other send as it did; and the three places that draw on it, two that
    only a wait for the agent reaches, which `--no-wait` skips (448-450, 477), and one past the return of a send that
    neither waits nor streams (835); so that the lines named above were one below 1.16.40's, and the file is 1.16.40's
    from its line 836, from that one's 832. telemetry_features.go differs in one line, the feature of a new command,
    `kimi-hooks` (76), its lines named above one below 1.16.40's too, 185-194 there. cli_utils.go, session_ref_match.go,
    message_input.go, session_send_prompt_guard.go, session_send_queue_cmd.go, session_send_envelope.go,
    session_send_residue.go, session_send_verify.go, session_send_transport.go and session_send_codex_acceptance.go are
    the same whole, and internal/send but for an error of the peer check of Pi's wake socket, which now names the socket
    option that failed (peerpid_darwin.go, peerpid_linux.go). No `exitCLI(2)` or `os.Exit(2)` is new anywhere, and no
    exit by a computed code but in two new commands, `needs-me` and `voice`, in `worktree checkpoint`, and in `remote`,
    which now passes on a remote's own exit for what it only reads (remote_read.go: `recall timeline`, `session
    send-status` and the like), never for `session send`, whose forwarding is the same whole (remote_exec.go), its ssh
    now compressed (internal/session/ssh.go); the deliveries that `conductor._untyped` reads, the two guards' errors and
    the JSON of a refusal and of a send are given by the same lines, unchanged, those of session_send_cmd.go past its
    line 477 four below. The two builds gave this test's two sends the same JSON error, byte for byte, and the same
    exits, and this test, its pin at 1.16.41, passed on 1.16.41; the usage, and `session send --help`, differ between
    1.16.40 and 1.16.41 in that one wording alone.

    They were read again for 1.16.42 on 2026-12-04, between 636a534e and the fork's e8d809ea (1.16.42), which the
    build's derivation names, each matched to its source in the Nix store by its files' hashes as before, every file of
    each (6,253 and 6,454) the commit's own. hera had run 1.16.42 unread since 2026-12-02, its system generation 1620,
    and from 2026-12-04 13:29 a second build of the same source and patches by a newer Go, which the version cannot
    tell from the first. The Nix build has two patches now, the same two files in 1.16.41's last build and in both of
    1.16.42's: the one read before, and one that came on 2026-12-01 with a second 1.16.41, which puts a variable in a
    Pi session's launch command and touches nothing of a send (internal/session/instance_cmd_build.go,
    instance_fork.go). session_send_cmd.go differs in five places, each only in how the profile's store is opened for
    a reading of its sessions and now closed after it (`openSessionInstances` and `loadSessionInstances`, new in
    session_cmd.go): the lookup of a session's hook status, which a send makes for a session that takes input while
    busy (35-43), and four that only `--wait` or `--stream` reach (994-996, 1164, 2034, 2050); so that the lines named
    above are seven below 1.16.41's, 226-233 and 267 there, and the file is 1.16.41's from its line 2051, from that
    one's 2042. telemetry_features.go, session_ref_match.go, message_input.go, session_send_prompt_guard.go,
    session_send_residue.go, session_send_verify.go, session_send_transport.go, session_send_codex_acceptance.go,
    session_send_budget.go and session_send_triggers.go are the same whole, and so are internal/send and what the
    input prompt's guard reads a pane by (internal/tmux/detector.go, internal/session/pane_menu.go,
    send_capability.go); cli_utils.go and session_send_envelope.go differ in comments alone; and
    session_send_queue_cmd.go differs in its worker, which now settles a send whose child left no result as
    `uncertain`, a state of the queue that a send with `--no-wait` never enters, `notSentDeliveries` unchanged
    (507-511). What is typed differs in one thing: a body's escape sequences, each whole, its C0 controls but TAB and
    LF, DEL and the C1 controls are dropped before it is typed (`stripMessageControls`,
    internal/tmux/tmux_sendkeys.go:377, 440-479), none of which a text that John typed holds once it is the route's,
    `sanitize.outbound` having taken out every one, so that the prompt a reply is matched by is still the text typed.
    No `exitCLI(2)` or `os.Exit(2)` is new anywhere, 201 in each source, file for file, and no exit by a computed
    code, 63 in each; the exits that are new are all 1, in `list --cached` and `list --sync`, in the dashboard's
    reattachment and in a session's conditional archive. `remote` forwards two more commands that only read, `group
    show` and `voice state`, cleans its own error line of escape sequences, and passes what a remote prints through a
    filter of them only where its own output is a terminal, a pipe's bytes unchanged (remote_exec.go:421, 456-461;
    remote_terminal_safe.go); `session send` is forwarded, and its remote's exit passed on, by the same lines
    otherwise, and by the same `RunIO` (internal/session/ssh_command_io.go). The deliveries that
    `conductor._untyped` reads, the two guards' errors and the JSON of a refusal and of a send are given by the same
    lines, unchanged, those of session_send_cmd.go seven below 1.16.41's, and nine past its line 996. The four
    builds, 1.16.41's two and 1.16.42's two, each in an empty profile of its own, gave this test's two sends the same
    JSON error, byte for byte, the same usage and the same exits, and this test, its pin at 1.16.42, passed on the
    installed 1.16.42; `session send --help` is the same in all four.

    They were read again for 1.16.44 on 2026-12-08, hera having run it unread since 2026-12-07, between e8d809ea
    and the fork's 57857c3a (1.16.44), which the installed build's derivation names, each matched to its source in
    the Nix store by its files' hashes as before, every file of each (6,454 and 6,839) the commit's own; the store
    holds no 1.16.43. It holds a second 1.16.44, of the fork's c92bd862, whose source differs from 57857c3a's in
    three files, two CI workflows and docs/reference/cli.md, and in no line of Go. The Nix build has three patches
    now. The one that puts a variable in a Pi session's launch command is the same file as before. The first is
    the same but for its first hunk, which now stands on a `version --json` that also says `latest` and
    `update_available` (cmd/agent-deck/main.go). A third, which 1.16.42's last build had too, gives `conductor
    setup` a `--no-notifier` flag and touches nothing of a send (cmd/agent-deck/conductor_cmd.go).

    Between the two sources 837 files differ. session_send_cmd.go is the same through its line 1430, so that the
    lines named above stand where they stood, 233-240 and 274. After it two things differ. The send's tuning has a
    field more, `guardTypedLegOnly`, set only where the send is one of agent-deck's own wake lines, its
    environment's AGENTDECK_SEND_MACHINE `1` (`machineWakeSend`, session_send_envelope.go), which nothing of the
    gateway's sets: by it alone a guarded send may now go by Claude's messaging socket and not the pane
    (session_send_transport.go:319-327), and a guarded send of anyone else's keeps the pane as before. And the
    composer's guard now reads the composer of a tool declared compatible with Codex as it reads Codex's
    (`composerDraftReaderFor`): a refusal before a key where there was no guard. telemetry_features.go has one
    line more, a new command's, so that its lines named above are one below, 187-196. cli_utils.go,
    session_ref_match.go, message_input.go, session_send_prompt_guard.go, session_send_residue.go,
    session_send_verify.go, session_send_codex_acceptance.go, session_send_budget.go, session_send_triggers.go,
    session_send_queue_cmd.go, remote_exec.go and remote_terminal_safe.go are the same whole, and so are what types
    and what the guards read a pane by (internal/tmux/tmux_sendkeys.go, internal/send/guard.go, codex_composer.go,
    internal/session/pane_menu.go, send_capability.go, ssh_command_io.go). internal/tmux/detector.go lost three
    constants that nothing of a send names; internal/tmux/tmux.go differs in a session's start and respawn alone;
    and internal/send differs only in the reader of a Codex approval prompt, which `session approve` uses and a
    send does not. The deliveries that `conductor._untyped` reads are given by the same lines, eleven below in
    session_cmd.go (854-876), and the input prompt's guard's two errors by the same
    (session_send_prompt_guard.go:177-179).

    `exitCLI(2)` and `os.Exit(2)` are 211 where they were 201, file for file: eleven are new, all in two new
    commands, `session wait` (one) and `stats` (ten), and one is gone with a tool of the repository's own. Of the
    exits by a computed code two are new, in `session wait` and in the new `secret`. Every other new exit is 1:
    a fork's branch name and a remote's ssh host refused, a listing, a restart in place, and in `costs`,
    `worktree` and the two new commands. Before a command is dispatched the program's entry does one thing more,
    which only records the build's version and date for the web server (`initWebBuildInfo`). The five builds in
    the store, 1.16.42's three and 1.16.44's two, each in an empty profile of its own, gave this test's two sends
    the same JSON error, byte for byte, the same usage and the same exits, 2 and 2, and brought up no tmux server;
    `session send --help` is the same in all five, byte for byte; and both tests passed on the installed 1.16.44,
    the pin at 1.16.44. Not read: what else of agent-deck the gateway calls, its listing and `session output`,
    which this test does not hold.

    They were read again for 1.16.46 on 2026-12-22, the day that hera moved to it, between 57857c3a and the
    fork's fd7e5aa68 (1.16.46), which the installed build's derivation names; in the build's source in the Nix
    store the 1,956 files of cmd/agent-deck, internal/send and internal/tmux are the commit's own, by their
    hashes. The two exits by 2 above stand. Three more are new in the send, each before the session is looked up
    and each of a flag that the route does not pass: `--idempotency-key` (209-216) and `--message-sha256`
    (218-221, 228-236). The exit of a send that failed is computed now (`sendFailureExitCode`), and is 1 for every
    send but agent-deck's own wake lines (`machineWakeSend`). The deliveries, the two guards' errors, what types
    (internal/tmux/tmux_sendkeys.go, but for a cache of the status let go after the keys), what reads a pane after
    a send (session_send_verify.go), telemetry_features.go, and the forwarding to a remote (remote_exec.go) but
    for a send with that key are the same. A guarded send to a Claude session is refused in two
    cases more, each with nothing typed: a numbered selection at the pane's foot that a banner over it hid
    (`menu_open`; `guardMenuOpen`), and border lines at the foot that are not Claude's composer (`composer_blocked`,
    whose error the route reads as `working`; `send.ComposerFrameRejected`). A Pi session's send has no guard and is
    as it was. The exits of other commands were not counted this time."""
    agent_deck = installed_agent_deck()
    isolate(monkeypatch, tmp_path)
    version = installed_version(agent_deck)
    if version != CONFIRMED_AGENT_DECK and series(version) == series(CONFIRMED_AGENT_DECK):
        pytest.xfail(f"agent-deck {version} is installed; its `session send` exits were last read in the source of "
                     f"{CONFIRMED_AGENT_DECK}: read them again and move CONFIRMED_AGENT_DECK")
    assert version == CONFIRMED_AGENT_DECK



@pytest.mark.parametrize("version, outcome", [
    (CONFIRMED_AGENT_DECK, "passed"), ("1.16.45", "owed"), ("1.16.42", "owed"), ("1.16.0", "owed"),
    ("1.17.0", "failed"),
    ("2.0.0", "failed"), ("1.160.42", "failed")])
def test_a_build_of_the_series_that_was_not_read_is_owed_a_reading_and_another_series_fails(
        tmp_path, monkeypatch, version, outcome):
    import sys
    here = sys.modules[__name__]
    monkeypatch.setattr(here, "installed_agent_deck", lambda: "agent-deck")
    monkeypatch.setattr(here, "installed_version", lambda agent_deck: version)
    assert CONFIRMED_AGENT_DECK == "1.16.46" and series(CONFIRMED_AGENT_DECK) == "1.16"
    try:
        test_the_installed_agent_decks_send_exits_were_read_in_its_source(tmp_path, monkeypatch)
        got = "passed"
    except pytest.xfail.Exception as owed:
        got = "owed"
        assert version in str(owed) and CONFIRMED_AGENT_DECK in str(owed)
    except AssertionError:
        got = "failed"
    assert got == outcome
    assert (series(version) == series(CONFIRMED_AGENT_DECK)) is (outcome != "failed")   # as the first test judges it


def test_each_stewards_conductor_session_is_found_by_the_stewards_name(tmp_path):
    """Each steward of hera's conductor, by the name that StewardReader reads and `stq:<steward>:<q-id>` carries, is the
    conductor that its meta.json names, which is the `name` that `agent-deck conductor status --json` gives it and
    `conductor.conductor_session` matches; and hera's listing, read as the catalog reads it, lists the steward's
    conductor session, titled `conductor-<steward>` as the scanner names its pane, as the one session of hera's whose
    row names the steward as its conductor, so that the engine's `_steward_session` finds it. A row names the steward
    by agent-deck's own word, its `conductor_name`, or, where agent-deck names no row for the steward, by the catalog's
    reading of the one row that has that title in the steward's own directory (`catalog.by_directory`; CC-135, the
    coordinator's ruling of 2026-12-04): on that day hera's bridge had made two of the three stewards' sessions again
    by `agent-deck add`, which sets no flag, and agent-deck listed no `conductor_name` for them, so that this test
    failed and no answer of John's could reach them. Either way the rows titled so, the rows that name the steward and
    the session found are one and the same row, and never a remote's. `conductor status` names that
    same session, the one whose stored conductor name is its meta.json's, and else the one titled so (agent-deck's
    FindConductorInstance, internal/session/conductor_identity.go:266-295), and is not run here: it first migrates the
    conductors' files (cmd/agent-deck/conductor_cmd.go:119-138, 1373), which can write under the conductor. A steward
    for which agent-deck lists no session has nothing to find."""
    if not (CONDUCTOR / ".git").exists():
        pytest.skip("needs hera's conductor")
    cfg = production_config(tmp_path, installed_agent_deck())
    names = sorted(StewardReader(CONDUCTOR).scan())
    for name in names:
        assert STEWARD.fullmatch(name) and json.loads((CONDUCTOR / name / "meta.json").read_text())["name"] == name
    catalog = Catalog(cfg, Clock())
    run(catalog.refresh_local())
    assert catalog.status_of_source() == "ok"
    sessions = catalog.sessions()
    found = []
    for name in names:
        titled = [session.id for session in sessions.values() if session.title == f"conductor-{name}"]
        named = [session.id for session in sessions.values() if session.conductor_name == name]
        if not (titled or named):
            continue
        session = _steward_session(name, sessions)
        assert session is not None and session.remote is None and titled == named == [session.id], name
        # read by its title and directory only for a steward whose directory this is; else by agent-deck's own word
        assert not session.by_directory or (CONDUCTOR / name).is_dir(), name
        found.append(name)
    if not found:
        pytest.skip("agent-deck lists no steward's conductor session")
