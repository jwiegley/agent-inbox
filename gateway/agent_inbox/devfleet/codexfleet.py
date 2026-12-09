"""The fixture fleet's Codex session, dev-codex (the contracts' C8.27; `dev-fleet codex`): one more session that is
no part of the fleet which `fleet.up` starts, as dev-warden is none: a Codex session stopped in the dialog of its
`request_user_input` call. Its record is a rollout where the development gateway's own reader of Codex sessions
looks for one by its name (`readers.codexnative.roots_of`), and its pane draws what a real Codex was captured
drawing (`codexpanes`), so that the development gateway reads the question itself, makes its item and answers it
as it answers a real session's (`executors.nativecodex`). With `approval` the session is stopped in the dialog
that asks whether a command may run (C8.28), its record holding that command's call with no output.

The session is there only between `ask` and `end`; a fleet written again lists none, and `ask` clears what an
ended one left. No Codex is run, and no model is called."""
import json
import shutil
import sys
import time
import uuid
from pathlib import Path

from agent_inbox.config import Config
from agent_inbox.devfleet import codexpanes, fleet, talkback
from agent_inbox.devfleet.fleet import Fixture, FleetError

PANES = Path(codexpanes.__file__).resolve()
CODEX = Fixture("dev-codex", "de0e000a-1794100000", "question", "", "dev-fleet", None, codexpanes.REQUEST,
                codexpanes.DONE, None)
# What the pane shows once its program has drawn: the question's keys' line, or with `approval` the approval's
DRAWN = {False: "enter to submit answer", True: "Press enter to confirm"}


def home(cfg: Config) -> Path:
    """The development gateway's Codex home, under its state directory."""
    return cfg.state_dir / codexpanes.CODEX


def record(cfg: Config) -> Path:
    """The session's own rollout, as Codex names one: a day's directory, a stamp and the thread's id."""
    return home(cfg) / "sessions" / "2026" / "12" / "06" / f"rollout-2026-12-06T00-00-00-{thread(cfg)}.jsonl"


def thread(cfg: Config) -> str:
    """The session's Codex thread, which its row names as its `codex_session_id`."""
    return fleet._uuid(CODEX, "thread")


def runs(cfg: Config) -> bool:
    """Whether the session's tmux session runs on the fleet's server."""
    if not cfg.tmux_tmpdir.is_dir():
        return False
    return fleet._tmux(cfg, "has-session", "-t", f"={fleet._target(CODEX)}").returncode == 0


def capture(cfg: Config) -> str:
    """The session's pane as tmux shows it; a FleetError when it cannot be read."""
    fleet._development(cfg)
    done = fleet._tmux(cfg, "capture-pane", "-p", "-t", fleet._target(CODEX))
    if done.returncode:
        raise FleetError(f"the pane of {CODEX.title} cannot be read: is it open?")
    return done.stdout


def ask(cfg: Config, *, approval: bool = False, patch_lines: int | None = None) -> None:
    """A fresh question of dev-codex's (the module's docstring); with `approval`, a fresh command's call that
    Codex asks an approval for, in that dialog (C8.28), or with `patch_lines` beside it the call of a patch of
    that many lines (`codexpanes.patch_of`; CC-177), a FleetError under four. The session is made where the
    fleet lists none:
    its record begun with a rollout's first line, its row, a Codex session's at work in its dialog, and its pane
    started on the fleet's tmux server; else a new turn of its record and its pane started again. A fleet that
    is not up, and a question that still waits, are each a FleetError, and nothing is written."""
    fleet._development(cfg)
    if patch_lines is not None and not approval:
        raise FleetError("dev-fleet codex takes --patch-lines with --approval")
    if patch_lines is not None and patch_lines < codexpanes.PATCH_LINES_LEAST:
        raise FleetError(f"a patch has four lines at the least, not {patch_lines}")
    if fleet._running(cfg) != {fixture.title for fixture in fleet.FLEET}:
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    fixture, file = CODEX, record(cfg)
    doc = fleet._fleet_doc(cfg)
    listed = any(row.get("id") == fixture.id for row in doc["sessions"])
    if listed and file.exists() and (codexpanes.pending(file) is not None
                                     or codexpanes.waiting(file) is not None):
        raise FleetError(f"{fixture.title} has a question still open: answer it first, or end it with "
                         "dev-fleet codex --end")
    if not listed:
        shutil.rmtree(home(cfg), ignore_errors=True)  # what an ended session left, where its end was cut short
    for made in reversed([parent for parent in file.parents
                          if parent != cfg.state_dir / "fleet" and (cfg.state_dir / "fleet") in parent.parents]):
        made.mkdir(mode=0o700, exist_ok=True)
        made.chmod(0o700)
    now = time.time()
    if not file.exists():
        meta = codexpanes.line("session_meta", {"id": thread(cfg), "session_id": thread(cfg),
                                                "cwd": str(cfg.state_dir / "fleet"), "originator": "codex-tui",
                                                "cli_version": "0.172.0", "source": "cli"}, now)
        fleet._write(file, json.dumps(meta) + "\n")
    call_id, turn = f"call_{uuid.uuid4().hex[:24]}", str(uuid.uuid4())
    talkback.append(file, codexpanes.approving(call_id, turn, now, patch_lines) if approval
                    else codexpanes.asking(call_id, turn, now))
    if not listed:
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))
        doc["sessions"].append({"id": fixture.id, "title": fixture.title, "path": str(cfg.state_dir / "fleet"),
                                "group": fixture.group, "tool": "codex", "status": "running",
                                "codex_session_id": thread(cfg), "tmux_session": fleet._target(fixture),
                                "last_activity_at": at, "viewers": [], "profile": "default"})
        doc["outputs"][fixture.id] = {"content": fixture.response, "timestamp": at}
        fleet._write_doc(cfg, doc)
    talkback.write_live(cfg.state_dir, fixture.id, status="running")
    program = [sys.executable, "-u", str(PANES), "approval" if approval else "question", str(cfg.state_dir),
               fixture.title]
    if runs(cfg):
        began = fleet._tmux(cfg, "respawn-pane", "-k", "-t", fleet._target(fixture), *program)
    else:
        began = fleet._tmux(cfg, "new-session", "-d", "-s", fleet._target(fixture), *fleet.PANE_SIZE, *program)
    if began.returncode:
        raise FleetError(f"tmux could not start {fixture.title}: {began.stderr.strip() or f'exit {began.returncode}'}")
    deadline = time.monotonic() + fleet.DRAWN_WITHIN_S
    while DRAWN[approval] not in fleet._pane_text(cfg, fixture):
        if time.monotonic() >= deadline:
            raise FleetError(f"the pane of {fixture.title} did not draw within {fleet.DRAWN_WITHIN_S:g} s")
        time.sleep(fleet.DRAWN_POLL_S)


def end(cfg: Config) -> None:
    """The session taken away whole, whatever stands in its pane: its tmux session killed, its row and its output
    out of fleet.json, its live state and its record removed. With none there, nothing is done."""
    fleet._development(cfg)
    if runs(cfg):
        fleet._tmux(cfg, "kill-session", "-t", fleet._target(CODEX))
    try:
        doc = fleet._fleet_doc(cfg)
    except FleetError:
        doc = None
    if doc is not None and any(row.get("id") == CODEX.id for row in doc["sessions"]):
        doc["sessions"] = [row for row in doc["sessions"] if row.get("id") != CODEX.id]
        doc.get("outputs", {}).pop(CODEX.id, None)
        fleet._write_doc(cfg, doc)
    (cfg.state_dir / talkback.LIVE / f"{CODEX.id}.json").unlink(missing_ok=True)
    shutil.rmtree(home(cfg), ignore_errors=True)
