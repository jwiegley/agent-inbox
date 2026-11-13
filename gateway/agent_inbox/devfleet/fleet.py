"""The development gateway's fixture fleet (Task 39; contracts C4.6; design §18): four fixture sessions on a tmux
server of their own, under `<state>/tmux`, and a director directory of their own, `<state>/fleet/director`
(`launch.data_dir`), whose stores the approved router copy makes, so that the development gateway reads and answers
what the live scanner and router would make of the sessions, and nothing of hera's live fleet is read, typed into or
written.

`write_fleet` writes what agent-deck's stand-in (`devbin/agent-deck`, `fake_cli`) answers from, `<state>/fleet/
fleet.json`: each session's row, its last response, and the steward's conductor; each session's transcript, which the
copy's transcript reader finds by the row's `transcript_path`; and the steward's files under `<state>/fleet/conductor/
dev-steward/`, where the development gateway reads its stewards (`sources.stewards_dir`). `up` writes it while none of
the fleet's sessions runs, starts the fleet's tmux server with a session for each fixture, running its pane program
(`panes`), waits until each pane it started has drawn, then makes the director's two stores with the approved copy's
own `connect()` (the launcher's `init-stores`) and writes an empty `state.json` where there is none. It runs that copy,
so it is refused until John has approved one into the development gateway's own store at the terminal (`agent-inbox
--env dev approve-router`), and while the copy's files do not match their hashes. `scan` stands in for the scanner (the
launcher's `dev-scan`): it offers the copy's own `discord_qna.register` each question the fleet asks now (`questions`),
as the scanner offers what it reads on a pane, and writes the pass result that pages them, under the router rows'
`question_id`s, and that names every fixture session, asking or not, as the scanner's pass names every session it
monitors; `tick` stands in for the discussion worker (`dev-tick`), the copy's `direct_threads.tick()` once; `run`
is the fleet's loop of the two, every 60 s and every 5 s (C8.7), which the production gateway has none of (§7.4 step
3); `register` is one `scan`, for the menu's row; `bind_discussion` binds a session a discussion through the copy's own
`direct_threads.save` (`dev-bind`), active, as the opening of its thread would leave it; `rearm_menu` opens a fresh
menu or permission dialog on a fixture session that has answered its own (`dev-fleet menu`), the dialog in either of
its forms (`FORMS`); and `down` kills the fleet's tmux server, and nothing else.

Each tmux call is made with `launch.development_env`, `TMUX` empty beside `TMUX_TMPDIR` (the coordinator's ruling on
Task 17), and only while `<state>/tmux` is a directory, which `write_fleet` makes first: tmux takes a `TMUX_TMPDIR` that
resolves to none as unset and dials /tmp's server, hera's live one. Every function refuses a production configuration,
whose director directory is the live conductor's."""
import asyncio
import functools
import hashlib
import json
import os
import subprocess
import sys
import time
import uuid
from collections.abc import Callable
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path

from agent_inbox.clock import ts
from agent_inbox.config import Config, ensure_state_dir, replace_file
from agent_inbox.devfleet import fake_cli, panes, talkback
from agent_inbox.ids import ITEM_ID
from agent_inbox.launch import call_launcher, data_dir, development_env
from agent_inbox.readers.run import run_json
from agent_inbox.routercopy import CopyInfo, current, verify
from agent_inbox.sources import STATE_FILE, stewards_dir
from agent_inbox.store import open_store

PANES = Path(panes.__file__).resolve()
STEWARD = "dev-steward"  # the steward's name, its directory's and its conductor's
MENU_TITLE = "dev-menu"
PANE_SIZE = ("-x", str(panes.PANE_WIDTH), "-y", "40")  # as the director's own tests size a fixture pane
# The forms a fixture's pane can be opened in again (`rearm_menu`), by its program, each the program that draws it:
# dev-permission's dialog with a No row that takes no text (`panes.PERMISSION_ESC`), where it first draws the input row.
FORMS = {"permission": {"esc": "permission-esc"}}
TMUX_TIMEOUT_S = 10
LAUNCHER_TIMEOUT_S = 30
DRAWN_WITHIN_S = 10.0  # each pane's program draws its screen within this of `up` starting it
DRAWN_POLL_S = 0.1
SCAN_S = 60.0  # the fleet's loop: a scan every minute, as the scanner's pass (C8.7)
TICK_S = 5.0  # and a tick every 5 s, as the discussion worker's
# What tmux says when no server runs on the fleet's socket: none listens on it, or the socket is not there.
_NO_SERVER = ("no server running on", "(No such file or directory)")


class FleetError(Exception):
    """What the fixture fleet cannot do, said for the terminal."""


@dataclass(frozen=True)
class Fixture:
    title: str
    id: str  # agent-deck's, C0.5's form
    pane: str  # the program its pane runs (`panes.PROGRAMS`)
    substate: str  # agent-deck's
    group: str  # agent-deck's: none of them Positron's (§13.13)
    conductor: str | None  # the conductor's name, for a steward's own session
    request: str  # what was asked, the human request its transcript holds
    response: str  # its last response, as `session output` gives it and its transcript ends with
    ask: dict | None  # the AskUserQuestion call's input that follows the response, for a menu

    @property
    def drawn(self) -> str:
        """What its pane shows once its program has drawn: a menu's footer, a permission dialog's question, or the last
        line of its response."""
        if self.pane == "menu":
            return "Enter to select"
        if self.pane == "permission":
            return panes.PERMISSION_QUESTION
        return self.response.split("\n")[-1]


# The menu's AskUserQuestion call: MENU's question and its two real options, without Claude's own two.
_MENU_ASK = {"questions": [{"question": panes.MENU_QUESTION, "header": "Policy", "multiSelect": False, "options": [
    {"label": "Strict (Recommended)", "description": "Reject skipped lanes."},
    {"label": "Permissive", "description": "Report skipped lanes."}]}]}
# The permission dialog's Bash call: the command and the description its pane draws.
_PERMISSION_CALL = {"command": panes.PERMISSION_COMMAND, "description": panes.PERMISSION_DESCRIPTION}

FLEET = (
    Fixture(MENU_TITLE, "de0e0001-1794100000", "menu", "interactive-menu", "dev-fleet", None,
            "Evaluate the fixture lanes.", panes.MENU_PREAMBLE, _MENU_ASK),
    Fixture("dev-prose", "de0e0002-1794100000", "prose", "idle-at-empty-prompt", "dev-fleet", None,
            "Compare the fixture store's two append paths.", panes.PROSE, None),
    Fixture(f"conductor-{STEWARD}", "de0e0003-1794100000", "steward", "idle-at-empty-prompt", "conductor", STEWARD,
            "Heartbeat: read your files and say what waits on John.", panes.STEWARD, None),
    Fixture("dev-permission", "de0e0004-1794100000", "permission", "interactive-menu", "dev-fleet", None,
            "Run the fixture fleet's tests.", panes.PERMISSION_PREAMBLE, None),
)


def write_fleet(cfg: Config) -> None:
    """The fleet's files, each written whole, and no tmux: first `<state>/tmux`, the directory of the fleet's tmux
    server, so that fleet.json is never there without it, and the director directory the stores go in; then
    `<state>/fleet/live` (`talkback.LIVE`), emptied of a past fleet's live state, so that each session reads its row's
    own again, and a past fleet's `panes.MANGLE_DRAFTS` removed; then each session's transcript, the steward's files,
    and fleet.json."""
    _development(cfg)
    ensure_state_dir(cfg)
    now = time.time()
    # each made in turn, parents first, so that every one is mode 0700: `mkdir(parents=True)` gives a parent it makes
    # the default mode
    for directory in (cfg.tmux_tmpdir, cfg.state_dir / "fleet", data_dir(cfg), _transcripts(cfg), stewards_dir(cfg),
                      _steward_dir(cfg), cfg.state_dir / talkback.LIVE):
        directory.mkdir(mode=0o700, exist_ok=True)
        directory.chmod(0o700)
    for live in (cfg.state_dir / talkback.LIVE).glob("*.json"):
        live.unlink()
    (cfg.state_dir / "fleet" / panes.MANGLE_DRAFTS).unlink(missing_ok=True)
    for fixture in FLEET:
        _write(_transcript(cfg, fixture), "".join(json.dumps(record) + "\n" for record in _records(fixture, now)))
    for name, text in _steward_files(now).items():
        _write(_steward_dir(cfg) / name, text)
    at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))
    _write(cfg.state_dir / fake_cli.FLEET_FILE, json.dumps({
        "sessions": [_row(cfg, fixture, at) for fixture in FLEET],
        "outputs": {fixture.id: fixture.response for fixture in FLEET},
        "conductors": [_conductor(fixture, at) for fixture in FLEET if fixture.conductor is not None]}, indent=1))


def up(cfg: Config) -> dict:
    """The fleet started, as the module's docstring says, and its `status`. A fixture session already running is left
    as it is, and so are the fleet's files while any of its sessions runs, so that `up` on a fleet that is up starts
    only what it lacks and restamps nothing that it has; `state.json` is written `{}` only when it is absent, so that a
    pass that `register` wrote stays (the coordinator's ruling on Task 39, in 40d). Only the panes it started are
    waited for: one that runs may have answered its menu since, and draws a composer. A session it starts while
    others run draws what its files say: a menu or dialog while its transcript holds its call open, in the form that
    the call was opened in (`_open_form`), since the router reads another form as another dialog than the one its row
    and John's card show, else a composer below its last response (`panes`). A fleet that runs over files this build
    did not write, fleet.json without one of the fixtures or no `fleet/live`, as one left up by an earlier build, is
    refused, naming `dev-fleet down`, after which `up` writes the fleet again."""
    copy = _approved(cfg)
    running = _running(cfg)
    if not running:
        write_fleet(cfg)
    elif not _written(cfg):
        raise FleetError("the fixture fleet that runs was started by an earlier build, and its files are not this "
                         "one's: run dev-fleet down, then dev-fleet up")
    started = []
    for fixture in FLEET:
        if fixture.title not in running:
            began = _tmux(cfg, "new-session", "-d", "-s", _target(fixture), *PANE_SIZE,
                          *_program(cfg, fixture, _open_form(cfg, fixture)))
            if began.returncode:
                raise FleetError(f"tmux could not start {fixture.title}: "
                                 f"{began.stderr.strip() or f'exit {began.returncode}'}")
            started.append(fixture)
    _wait_drawn(cfg, tuple(started))
    _launch(cfg, copy, "init-stores", None)
    state = data_dir(cfg) / STATE_FILE
    if not state.exists():
        _write(state, "{}\n")
    return status(cfg)


def down(cfg: Config) -> None:
    """The fleet's tmux server killed, and each fixture session with it; nothing else: the fleet's files and stores
    stay as they are. A server that is not running is as good as killed, tmux saying so (`_NO_SERVER`); any other
    failure of tmux's is a FleetError with tmux's own line (the coordinator's ruling on Task 39, in 40d)."""
    _development(cfg)
    if not cfg.tmux_tmpdir.is_dir():
        return
    done = _tmux(cfg, "kill-server")
    if done.returncode and not any(said in done.stderr for said in _NO_SERVER):
        raise FleetError(f"tmux could not kill the fleet's server: {done.stderr.strip() or f'exit {done.returncode}'}")


def questions(cfg: Config) -> list[dict]:
    """What the fleet asks now, as the scanner would read it on the panes, each a question for `dev-scan` (`{"where",
    "session", "text", "question", "kind"}`, `session` the row as the fleet lists it and `text` the pane as it stands):
    dev-menu and dev-permission while their substate is `interactive-menu` (`talkback.live_substate`), asking the menu's
    question and the dialog's; dev-prose while its response, its live one or else its first, ends with a question,
    asking that response's last line. The steward's question is its files', and none of them."""
    _development(cfg)
    asked = []
    for fixture in FLEET:
        row = _listed(cfg, fixture)
        if fixture.pane in ("menu", "permission"):
            if talkback.live_substate(cfg.state_dir, fixture.id, row) != "interactive-menu":
                continue
            question = panes.MENU_QUESTION if fixture.pane == "menu" else panes.PERMISSION_QUESTION
        elif fixture.pane == "prose":
            response = talkback.read_live(cfg.state_dir, fixture.id).get("response", fixture.response)
            if not response.endswith("?"):
                continue
            question = response.split("\n")[-1]
        else:
            continue
        asked.append({"where": _where(fixture), "session": row, "text": capture(cfg, fixture.title),
                      "question": question, "kind": "question"})
    return asked


def scan(cfg: Config) -> list[str | None]:
    """One pass of the scanner's stand-in: each of `questions` offered to the copy's own `discord_qna.register` and the
    pass that pages them written to `state.json` (the launcher's `dev-scan`). The router row that the copy gave for
    each question, in `questions`' order, None for one it registered none for, whose page then stands alone, as the
    scanner's does."""
    return [question_id for _, question_id in _scan(cfg)]


def _scan(cfg: Config) -> list[tuple[dict, str | None]]:
    """`scan`'s questions, each with the router row the copy gave for it."""
    copy = _approved(cfg)
    if _running(cfg) != {fixture.title for fixture in FLEET}:
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    asked = questions(cfg)
    monitored = {_where(fixture): _listed(cfg, fixture)["id"] for fixture in FLEET}
    question_ids = _launch(cfg, copy, "dev-scan", {"questions": asked, "sessions": monitored}).get("question_ids")
    if not (isinstance(question_ids, list) and len(question_ids) == len(asked) and all(
            question_id is None or isinstance(question_id, str) and ITEM_ID.fullmatch(f"qna:{question_id}")
            for question_id in question_ids)):
        raise FleetError("the approved copy's dev-scan named no router row for each question")
    return list(zip(asked, question_ids))


def tick(cfg: Config) -> None:
    """One pass of the discussion worker's stand-in: the copy's own `direct_threads.tick()` (the launcher's
    `dev-tick`)."""
    _launch(cfg, _approved(cfg), "dev-tick", None)


def run(cfg: Config, *, scan_s: float = SCAN_S, tick_s: float = TICK_S, passes: int | None = None,
        clock: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep) -> None:
    """The fleet's loop, in the foreground: a `scan` at once and then every `scan_s`, and a `tick` every `tick_s`,
    each counted from when the last began, a scan first when both are due. It ends after its `passes`th scan when
    `passes` is given, else only when interrupted, as by Ctrl-C, or on a scan or a tick that fails, by its FleetError.
    `clock` and `sleep` are the monotonic clock it reads and the wait it makes between passes, a test's own where it
    checks the schedule."""
    _development(cfg)
    due_scan = due_tick = clock()
    scans = 0
    while True:
        now = clock()
        if now >= due_scan:
            due_scan = now + scan_s
            scan(cfg)
            scans += 1
            if passes is not None and scans >= passes:
                return
        now = clock()
        if now >= due_tick:
            due_tick = now + tick_s
            tick(cfg)
        sleep(max(0.0, min(due_scan, due_tick) - clock()))


def register(cfg: Config) -> list[str]:
    """The menu registered as the scanner registers a question it reads on a pane: one `scan`, whose pass pages every
    question the fleet asks. The router row that the copy gave for the menu, in a list; none when the menu asks
    nothing or the copy registered nothing for it, and its page then stands alone, as the scanner's does."""
    return [question_id for asked, question_id in _scan(cfg)
            if asked["where"] == _where(_fixture(MENU_TITLE)) and question_id is not None]


def bind_discussion(cfg: Config, title: str) -> str:
    """An active discussion bound to the fixture session `title`, made by the copy's own `direct_threads.save` (the
    launcher's `dev-bind`): its identity the copy's own, from the launcher's `identity` (C8.3), its context the
    session's last response, and its request the human request of its transcript, named as the transcript reader names
    a request, `<conversation>:<record>`. The discussion's id."""
    copy = _approved(cfg)
    fixture = _fixture(title)
    if title not in _running(cfg):
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    where = _where(fixture)
    identity = _launch(cfg, copy, "identity", {"where": where, "session": {"id": fixture.id}})
    if identity.get("session") != fixture.id:
        raise FleetError(f"the approved copy gave no identity of {title}")
    got = _launch(cfg, copy, "dev-bind", {"where": where, "identity": identity, "context": fixture.response,
                                         "request": f"{_uuid(fixture, 'thread')}:{_uuid(fixture, 'request')}"})
    discussion = got.get("discussion_id")
    if not isinstance(discussion, str) or not discussion:
        raise FleetError("the approved copy's dev-bind named no discussion")
    return discussion


def rearm_menu(cfg: Config, title: str, *, form: str | None = None) -> None:
    """A fresh menu on the fixture session `title`, once it has answered the one it had: for dev-menu a new
    AskUserQuestion call, for dev-permission a new Bash call, appended to its transcript as a turn of its own: the
    fixture's request again, as John's prompt, then the assistant's record that waits on the call, so that whoever
    reads the session's current turn (the router copy's continuation, for a Chat on the menu) finds where it began;
    its live substate `interactive-menu`; and its pane's program started again (`tmux respawn-pane
    -k`), which draws the menu or dialog that answers the new call: the fixture's own, or, with `form`, that form of
    it (`FORMS`: dev-permission's `esc`, whose No row takes no text). The form is kept with the session's live state,
    null for the fixture's own, so that `up` starts a pane that is gone in the form its open call was opened in
    (`_open_form`). A session that asks nothing, a form the session has none of, a call still open and a fleet that
    is down are each a FleetError, and nothing is written."""
    _development(cfg)
    fixture = _fixture(title)
    call = _call(fixture)
    if call is None:
        raise FleetError(f"{title} asks nothing: dev-fleet menu takes "
                         f"{', '.join(f.title for f in FLEET if _call(f) is not None)}")
    if form is not None and form not in FORMS.get(fixture.pane, {}):
        raise FleetError(f"{title} has no form {form}")
    if title not in _running(cfg):
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    transcript = _transcript(cfg, fixture)
    if panes.open_calls(transcript):
        raise FleetError(f"{title} has a call still open: answer it first")
    name, given = call
    thread, now = _uuid(fixture, "thread"), time.time()
    request = talkback.user_record(fixture.request, parent=talkback.last_uuid(transcript), session_uuid=thread, now=now)
    asked = talkback.assistant_record(
        [{"type": "tool_use", "id": "toolu_" + uuid.uuid4().hex, "name": name, "input": given}],
        parent=request["uuid"], session_uuid=thread, now=now, stop="tool_use")
    talkback.append(transcript, [request, asked])
    talkback.write_live(cfg.state_dir, fixture.id, substate=fixture.substate, form=form)
    respawned = _tmux(cfg, "respawn-pane", "-k", "-t", _target(fixture), *_program(cfg, fixture, form))
    if respawned.returncode:
        raise FleetError(f"tmux could not start {title} again: "
                         f"{respawned.stderr.strip() or f'exit {respawned.returncode}'}")
    _wait_drawn(cfg, (fixture,))


def session_id(cfg: Config, title: str) -> str:
    """The agent-deck id of the fixture session `title`, as the fleet's listing gives it."""
    return _listed(cfg, _fixture(title))["id"]


def capture(cfg: Config, title: str) -> str:
    """The pane of the fixture session `title` as tmux shows it, without escape sequences; a FleetError when it cannot
    be read, as while the fleet is down."""
    _development(cfg)
    done = _tmux(cfg, "capture-pane", "-p", "-t", _target(_fixture(title)))
    if done.returncode:
        raise FleetError(f"the pane of {title} cannot be read: is the fixture fleet up?")
    return done.stdout


def status(cfg: Config) -> dict:
    """`{"sessions", "titles", "tmux_tmpdir"}`: how many of the fixture sessions run on the fleet's tmux server, which
    they are, in FLEET's order, and the server's directory."""
    _development(cfg)
    running = _running(cfg)
    titles = [fixture.title for fixture in FLEET if fixture.title in running]
    return {"sessions": len(titles), "titles": titles, "tmux_tmpdir": str(cfg.tmux_tmpdir)}


def _development(cfg: Config) -> None:
    """Refuse a production configuration: its director directory is the live conductor's (`launch.data_dir`)."""
    if cfg.env != "dev" or cfg.tmux_tmpdir is None:
        raise FleetError("the fixture fleet is the development gateway's: run it with --env dev")


def _approved(cfg: Config) -> CopyInfo:
    """The router copy approved in the development gateway's own store, whose files match their hashes."""
    _development(cfg)
    with closing(open_store(cfg.store_path, cfg.env)) as db:
        copy = current(db, cfg)
    if copy is None:
        raise FleetError("no router copy is approved for the development gateway: approve one at the terminal with "
                         "agent-inbox --env dev approve-router")
    if not verify(copy):
        raise FleetError(f"the approved router copy at {copy.dir} does not match its hashes: approve it again")
    return copy


def _launch(cfg: Config, copy: CopyInfo, sub: str, payload: dict | None) -> dict:
    """The launcher's `sub` from the copy, with `payload` on its stdin, in development's environment
    (`launch.call_launcher`): the JSON object it printed. One that fails is a FleetError that says why, for the
    terminal, by the last line that the launcher wrote on its stderr, which the gateway's one runner keeps for it
    (`run_json`'s `stderr`), or why it could not be run (the coordinator's rulings on Task 39 and on Task 40d)."""
    said: list[str] = []
    result = asyncio.run(call_launcher(cfg, copy.dir, sub, payload, LAUNCHER_TIMEOUT_S,
                                       run=functools.partial(run_json, stderr=said)))
    if result.code != 0 or not isinstance(result.data, dict):
        why = "timed out" if result.timed_out else "not run" if result.code is None else f"exit {result.code}"
        last = [line for line in "".join(said).splitlines() if line.strip()][-1:]
        raise FleetError(f"the approved copy's {sub} failed ({why})" + "".join(f": {line.strip()}" for line in last))
    return result.data


def _tmux(cfg: Config, *args: str) -> subprocess.CompletedProcess:
    """tmux with `args` on the fleet's own server, its output as text (see the module's docstring); a FleetError while
    `<state>/tmux` is not a directory, or when tmux cannot be run."""
    if not cfg.tmux_tmpdir.is_dir():
        raise FleetError(f"{cfg.tmux_tmpdir} is not a directory, and tmux would reach the live server")
    try:
        return subprocess.run(["tmux", *args], stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8",
                              errors="replace", env={**os.environ, **development_env(cfg)}, timeout=TMUX_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError) as error:
        raise FleetError(f"tmux could not be run: {type(error).__name__}") from None


def _running(cfg: Config) -> set[str]:
    """The titles of the fixture sessions running on the fleet's tmux server; none while it is not running."""
    if not cfg.tmux_tmpdir.is_dir():
        return set()
    done = _tmux(cfg, "list-sessions", "-F", "#{session_name}")
    names = set(done.stdout.split("\n")) if done.returncode == 0 else set()
    return {fixture.title for fixture in FLEET if _target(fixture) in names}


def _written(cfg: Config) -> bool:
    """Whether the fleet's files are those `write_fleet` writes now: fleet.json listing every fixture by its id, and
    `<state>/fleet/live` there."""
    try:
        sessions = json.loads((cfg.state_dir / fake_cli.FLEET_FILE).read_text(encoding="utf-8"))["sessions"]
        listed = {row["id"] for row in sessions}
    except (OSError, ValueError, KeyError, TypeError):
        return False
    return listed >= {fixture.id for fixture in FLEET} and (cfg.state_dir / talkback.LIVE).is_dir()


def _program(cfg: Config, fixture: Fixture, form: str | None = None) -> list[str]:
    """The command of the fixture's pane: its program of `panes`, or that of its `form` (`FORMS`), run as a script by
    this interpreter, unbuffered, with the state directory and the fixture's title."""
    program = fixture.pane if form is None else FORMS[fixture.pane][form]
    return [sys.executable, "-u", str(PANES), program, str(cfg.state_dir), fixture.title]


def _open_form(cfg: Config, fixture: Fixture) -> str | None:
    """The form in which the fixture's menu or dialog was last opened again, as `rearm_menu` kept it with the
    session's live state; None for the fixture's own form, for a fleet just written, whose live state is empty, and
    for a form that the fixture has none of (`FORMS`)."""
    form = talkback.read_live(cfg.state_dir, fixture.id).get("form")
    return form if form in FORMS.get(fixture.pane, {}) else None


def _shows(cfg: Config, fixture: Fixture) -> str:
    """What the fixture's pane shows once its program has drawn, as its files stand: `fixture.drawn`; or the
    composer's footer, for a menu or dialog whose transcript holds no open call, and for a session that has said
    something since the fleet was written, whose composer stands below that."""
    if _call(fixture) is not None:
        return fixture.drawn if panes.open_calls(_transcript(cfg, fixture)) else panes.FOOTER.strip()
    said = "response" in talkback.read_live(cfg.state_dir, fixture.id)
    return panes.FOOTER.strip() if said else fixture.drawn


def _wait_drawn(cfg: Config, fixtures: tuple[Fixture, ...]) -> None:
    """Until each of `fixtures`' panes shows what its program draws (`_shows`), for at most DRAWN_WITHIN_S."""
    deadline = time.monotonic() + DRAWN_WITHIN_S
    waiting = [(fixture, _shows(cfg, fixture)) for fixture in fixtures]
    while True:
        waiting = [(fixture, shows) for fixture, shows in waiting if shows not in _pane_text(cfg, fixture)]
        if not waiting:
            return
        if time.monotonic() >= deadline:
            raise FleetError(f"the pane of {waiting[0][0].title} did not draw within {DRAWN_WITHIN_S:g} s")
        time.sleep(DRAWN_POLL_S)


def _pane_text(cfg: Config, fixture: Fixture) -> str:
    done = _tmux(cfg, "capture-pane", "-p", "-t", _target(fixture))
    return done.stdout if done.returncode == 0 else ""


def _fixture(title: str) -> Fixture:
    fixture = next((fixture for fixture in FLEET if fixture.title == title), None)
    if fixture is None:
        raise FleetError(f"no fixture session {title}: the fleet's are {', '.join(f.title for f in FLEET)}")
    return fixture


def _listed(cfg: Config, fixture: Fixture) -> dict:
    """The fixture's row as the fleet's listing gives it, from fleet.json."""
    _development(cfg)
    try:
        sessions = json.loads((cfg.state_dir / fake_cli.FLEET_FILE).read_text(encoding="utf-8"))["sessions"]
    except (OSError, ValueError, KeyError):
        raise FleetError("the fixture fleet is not written: run dev-fleet up first") from None
    row = next((row for row in sessions if row.get("title") == fixture.title), None)
    if row is None:
        raise FleetError(f"the fixture fleet lists no {fixture.title}")
    return row


def _write(path: Path, text: str) -> None:
    replace_file(path, text.encode("utf-8"), 0o600)


def _where(fixture: Fixture) -> str:
    return f"local/{fixture.title}"


def _target(fixture: Fixture) -> str:
    """The fixture's tmux session, named as agent-deck names its own: `agentdeck_<title>_<id's first part>`."""
    return f"agentdeck_{fixture.title}_{fixture.id.split('-')[0]}"


def _transcripts(cfg: Config) -> Path:
    return cfg.state_dir / "fleet" / "transcripts"


def _transcript(cfg: Config, fixture: Fixture) -> Path:
    return _transcripts(cfg) / f"{_uuid(fixture, 'thread')}.jsonl"


def _steward_dir(cfg: Config) -> Path:
    return stewards_dir(cfg) / STEWARD


def _uuid(fixture: Fixture, part: str) -> str:
    """A fixed id of the fixture's, in a version 4 UUID's form: its conversation's (`thread`), or one of its
    transcript's records'."""
    digest = hashlib.sha256(f"agent-inbox-dev:{fixture.title}:{part}".encode()).digest()
    return str(uuid.UUID(bytes=digest[:16], version=4))


def _row(cfg: Config, fixture: Fixture, at: str) -> dict:
    """The fixture's row as agent-deck lists it: the fields the gateway's catalog keeps (Task 13) and the copy's
    `Live.validate` and transcript reader compare, a steward's with its conductor's name."""
    row = {"id": fixture.id, "title": fixture.title, "path": str(cfg.state_dir / "fleet"), "group": fixture.group,
           "tool": "claude", "status": "waiting", "substate": fixture.substate,
           "claude_session_id": _uuid(fixture, "thread"), "tmux_session": _target(fixture),
           "transcript_path": str(_transcript(cfg, fixture)), "last_activity_at": at, "viewers": [],
           "profile": "default"}
    if fixture.conductor is not None:
        row["conductor_name"] = fixture.conductor
    return row


def _conductor(fixture: Fixture, at: str) -> dict:
    """A steward's conductor as `agent-deck conductor status --json` gives it."""
    return {"name": fixture.conductor, "agent": "claude", "description": "Steward of the fixture fleet's topic",
            "heartbeat": False, "running": True, "session_id": fixture.id, "session_title": fixture.title,
            "last_activity_at": at, "profile": "default", "dir_exists": True, "session_registered": True}


def _call(fixture: Fixture) -> tuple[str, dict] | None:
    """The tool call that the fixture's response ends with, its name and input: a menu's AskUserQuestion, a permission
    dialog's Bash; None for a session that asks nothing."""
    if fixture.ask is not None:
        return "AskUserQuestion", fixture.ask
    if fixture.pane == "permission":
        return "Bash", _PERMISSION_CALL
    return None


def _records(fixture: Fixture, now: float) -> list[dict]:
    """The fixture's transcript, as Claude writes one: the human request, then the response that answers it, which for
    a menu ends with its AskUserQuestion call and for a permission dialog with its Bash call, still unanswered, and
    otherwise ends the turn."""
    thread, request, response = (_uuid(fixture, part) for part in ("thread", "request", "response"))
    content = [{"type": "text", "text": fixture.response}]
    call = _call(fixture)
    if call is not None:
        content.append({"type": "tool_use", "id": "toolu_" + _uuid(fixture, "ask").replace("-", ""),
                        "name": call[0], "input": call[1]})
    common = {"sessionId": thread, "isSidechain": False, "timestamp": ts(now)}
    return [
        {"type": "user", "uuid": request, "parentUuid": None, **common,
         "message": {"role": "user", "content": fixture.request}},
        {"type": "assistant", "uuid": response, "parentUuid": request, **common,
         "message": {"role": "assistant", "id": "msg_" + _uuid(fixture, "message").replace("-", ""),
                     "type": "message", "content": content,
                     "stop_reason": "tool_use" if call is not None else "end_turn"}}]


def _steward_files(now: float) -> dict[str, str]:
    """The steward's files, in steward/CLAUDE.md's forms: its text, which carries its version line; its topic; a STATUS
    of now; steward-state.json at text_version 1; a ledger whose one question, the one its last response ends with,
    is John's to answer, with the Workers table after the Questions table that the gateway's reader requires; and no
    decision yet."""
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now))
    hhmm = time.strftime("%H:%MZ", time.gmtime(now))
    purpose = "Keep the fixture fleet's pins agreed"
    return {
        "CLAUDE.md": "# The development fleet's steward\n\nText version: 1\n",
        "TOPIC.md": (f"# +dev-fleet\nSteward: conductor-{STEWARD} on hera. Question prefix: dev. Discord prefix: "
                     f"{STEWARD}:\n\n## Purpose\n{purpose} (John, in this pane, {stamp})\n\n## Purpose history\n\n"
                     "## Members\n| name | host | harness |\n|---|---|---|\n| dev-worker | hera | claude |\n"),
        "STATUS": f"{stamp} tick=15 open=1 active=0 waiting-john=1 last-post={stamp} doorbell=ok\n",
        "steward-state.json": json.dumps({"next_q": 2, "text_version": 1}) + "\n",
        "LEDGER.md": (
            f"# +dev-fleet ledger (conductor-{STEWARD} on hera)\nPurpose: {purpose}\n"
            f'Goal: "{purpose}" (John, in this pane, {stamp})\n\n'
            "## Items\n| slug | owner | what | writes | holds | state | first-seen | updated | waiting on | refs |\n"
            "|---|---|---|---|---|---|---|---|---|---|\n"
            f"| dev-pin | dev-worker | pin the fixture fleet's nixpkgs | hera:fixture/flake.lock | - | waiting-john | "
            f"{hhmm} | {hhmm} | John, dev-1 | - |\n"
            "## Questions\n| q | from | protected | since | rung | default by | summary | refs |\n"
            "|---|---|---|---|---|---|---|---|\n"
            f"| dev-1 | dev-worker | no | {hhmm} | john | - | pin the fixture fleet's nixpkgs | - |\n"
            "## Workers\n| name | host | harness | joined | last heard | class | items | nudges today |\n"
            "|---|---|---|---|---|---|---|---|\n"
            f"| dev-worker | hera | claude | {hhmm} | {hhmm} | waiting on John | dev-pin | 0 |\n"
            f"## Watch\n- {stamp}: dev-pin waits on John's answer to dev-1\n"),
        "DECISIONS.md": "",
    }
