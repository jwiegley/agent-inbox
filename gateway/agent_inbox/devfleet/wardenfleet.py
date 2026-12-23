"""The fixture fleet's pi-warden session, dev-warden (John's word of 2026-12-04; `dev-fleet warden`): one more
session that is no part of the fleet which `fleet.up` starts, as dev-goal is none: a Pi session in which pi-warden
holds a risky call. Its record is where the development gateway's own reader of Pi sessions looks
(`readers.pinative.roots_of`), and its pane draws what a real one was captured drawing (`wardenpanes`), so that
the development gateway reads the held call itself, makes its item and answers it as it answers a real session's.

It is opened in one of two forms, as pi-warden's own two modes:

- **the dialog** (`hold`): pi-warden's confirm mode. The record's newest message is the assistant's with the
  held call, or with `two` two held calls, and no result; the pane is pi-warden's approval dialog, which the
  gateway answers there by an arrow and Enter (`executors.nativewarden`).
- **the request** (`hold` with `suggest`; CC-234, John's J264): after pi-warden blocked a call and the goal
  was paused, the agent's own message that asks for a reply word for word, quoted under `Please reply:`; the
  pane at its prompt (`wardenpanes.suggest`), whose session runs a turn for what is typed and takes
  `/goal-resume` as pi-goal-x does. The gateway makes a poll of it and answers it by one message, then
  `/goal-resume` once that message's turn has ended (`executors.suggestedsend`, `executors.goalresume`).
- **the hold** (`hold` with `steer`): pi-warden's steer mode. The record holds the call, pi-warden's result that
  held it, and the agent's own question, and the pane is at its prompt with no dialog; the gateway answers it by
  one message into the session (`executors.wardensteer`), which agent-deck's stand-in types into the pane.

The session is there only between `hold` and `end`; a fleet written again lists none, and `hold` clears what an
ended one left."""
import json
import shutil
import sys
import time
import uuid
from pathlib import Path

from agent_inbox.config import Config
from agent_inbox.devfleet import fake_cli, fleet, panes, talkback, wardenpanes
from agent_inbox.devfleet.fleet import Fixture, FleetError

PANES = Path(wardenpanes.__file__).resolve()
WARDEN = Fixture("dev-warden", "de0e0009-1794100000", "dialog", "", "dev-fleet", None, wardenpanes.REQUEST,
                 wardenpanes.DONE, None)
DRAWN = {False: "enter select", True: "Shall I?"}  # what the pane shows once its program has drawn, by `steer`
SUGGEST_DRAWN = "Please reply:"  # and by `suggest`


def directory(cfg: Config) -> Path:
    """The session's own directory, under the development gateway's root for Pi sessions."""
    return cfg.state_dir / panes.GOAL_PI / WARDEN.id


def record(cfg: Config) -> Path:
    """The session's own file, as Pi names one: a stamp and the session's own id."""
    return directory(cfg) / f"2026-12-04T00-00-00-000Z_{fleet._uuid(WARDEN, 'thread')}.jsonl"


def server(cfg: Config) -> tuple[str, ...]:
    """tmux's words for the server that the session is on, by its row: none for the fleet's own, `-L` and the
    name of the fleet's second server for a session started on that one (`hold`'s `socket`; CC-182). None too
    while the fleet lists no such session."""
    try:
        rows = fleet._fleet_doc(cfg)["sessions"]
    except FleetError:
        return ()
    row = next((row for row in rows if row.get("id") == WARDEN.id), {})
    return ("-L", fake_cli.WINDOW_SOCKET) if row.get(fake_cli.SOCKET_KEY) == fake_cli.WINDOW_SOCKET else ()


def runs(cfg: Config) -> bool:
    """Whether the session's tmux session runs on the server that its row names, the fleet's own or its second."""
    if not cfg.tmux_tmpdir.is_dir():
        return False
    return fleet._tmux(cfg, *server(cfg), "has-session", "-t", f"={fleet._target(WARDEN)}").returncode == 0


def capture(cfg: Config) -> str:
    """The session's pane as tmux shows it; a FleetError when it cannot be read."""
    fleet._development(cfg)
    done = fleet._tmux(cfg, *server(cfg), "capture-pane", "-p", "-t", fleet._target(WARDEN))
    if done.returncode:
        raise FleetError(f"the pane of {WARDEN.title} cannot be read: is it open?")
    return done.stdout


def hold(cfg: Config, *, steer: bool = False, two: bool = False, socket: bool = False,
         suggest: bool = False) -> None:
    """A fresh held call of dev-warden's (the module's docstring): in its dialog, or with `steer` held with no
    dialog and asked about by the agent; with `two`, two held calls of one message, each in its own dialog. The
    session is made where the fleet lists none: its record begun with Pi's header, its row, a Pi session's, at
    work in its dialog and waiting at a hold, and its pane started on the fleet's tmux server; else a new turn of
    its record and its pane started again. A fleet that is not up, `steer` with `two`, and a call that still
    waits are each a FleetError, and nothing is written.

    With `socket` the session is made on the fleet's second tmux server, of the fleet's own tmux directory
    (`fake_cli.WINDOW_SOCKET`), and its row says so by `tmux_socket_name`, as agent-deck lists a session that its
    window started (CC-182): the default server holds no session of that name, so that whoever looks for the
    pane there finds none. A session that is listed stays on the server it was made on: asked for on the other,
    it is a FleetError, and `end` takes it away first."""
    fleet._development(cfg)
    if steer and two:
        raise FleetError("dev-warden holds one call at a time without a dialog: --steer takes no --two")
    if suggest and (steer or two):
        raise FleetError("dev-warden's request for a reply takes neither --steer nor --two")
    if fleet._running(cfg) != {fixture.title for fixture in fleet.FLEET}:
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    fixture, file = WARDEN, record(cfg)
    doc = fleet._fleet_doc(cfg)
    listed = any(row.get("id") == fixture.id for row in doc["sessions"])
    if listed and bool(server(cfg)) != socket:
        raise FleetError(f"{fixture.title} is on the fleet's other tmux server: end it first with "
                         "dev-fleet warden --end")
    if listed and file.exists() and (wardenpanes.waiting(file) or wardenpanes.held(file) is not None):
        raise FleetError(f"{fixture.title} has a call still held: answer it first, or end it with "
                         "dev-fleet warden --end")
    if not listed:
        shutil.rmtree(file.parent, ignore_errors=True)  # what an ended session left, where its end was cut short
    for made in reversed([parent for parent in file.parents
                          if parent != cfg.state_dir / "fleet" and (cfg.state_dir / "fleet") in parent.parents]):
        made.mkdir(mode=0o700, exist_ok=True)
        made.chmod(0o700)
    now = time.time()
    if not file.exists():
        fleet._write(file, json.dumps({"type": "session", "version": 3, "id": fleet._uuid(fixture, "thread"),
                                       "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(now)),
                                       "cwd": str(cfg.state_dir / "fleet")}) + "\n")
    calls = [{"type": "toolCall", "id": f"tool:{int(now * 1000)}:{uuid.uuid4().hex[:11]}", "name": "bash",
              "arguments": {"command": command}} for command in wardenpanes.COMMANDS[:2 if two else 1]]
    entries = [panes.pi_message(now, role="user", content=[{"type": "text", "text": fixture.request}]),
               panes.pi_message(now, role="assistant", content=calls, stopReason="toolUse")]
    if suggest:  # the call held long ago: the goal paused, and then the agent's request for a reply
        entries = [panes.pi_message(now, role="user", content=[{"type": "text", "text": fixture.request}]),
                   wardenpanes.paused_goal(now),
                   panes.pi_message(now, role="assistant", content=[{"type": "text", "text": wardenpanes.SUGGESTS}],
                                    stopReason="stop")]
    if steer:
        said = wardenpanes.HELD.format(tool="bash", why=wardenpanes.WHY)
        entries += [panes.pi_message(now, role="toolResult", toolCallId=calls[0]["id"], toolName="bash",
                                     content=[{"type": "text", "text": said}], details={}, isError=True),
                    panes.pi_message(now, role="assistant", content=[{"type": "text", "text": wardenpanes.ASKS}],
                                     stopReason="stop")]
    talkback.append(file, entries)
    status = "waiting" if steer or suggest else "running"
    if not listed:
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))
        doc["sessions"].append({"id": fixture.id, "title": fixture.title, "path": str(cfg.state_dir / "fleet"),
                                "group": fixture.group, "tool": "pi", "status": status,
                                "tmux_session": fleet._target(fixture), "last_activity_at": at, "viewers": [],
                                "profile": "default",
                                **({fake_cli.SOCKET_KEY: fake_cli.WINDOW_SOCKET} if socket else {})})
        doc["outputs"][fixture.id] = {"content": fixture.response, "timestamp": at}
        fleet._write_doc(cfg, doc)
    talkback.write_live(cfg.state_dir, fixture.id, status=status)
    form = "suggest" if suggest else "hold" if steer else "dialog"
    program = [sys.executable, "-u", str(PANES), form, str(cfg.state_dir), fixture.title]
    on = server(cfg)
    if runs(cfg):
        began = fleet._tmux(cfg, *on, "respawn-pane", "-k", "-t", fleet._target(fixture), *program)
    else:
        began = fleet._tmux(cfg, *on, "new-session", "-d", "-s", fleet._target(fixture), *fleet.PANE_SIZE, *program)
    if began.returncode:
        raise FleetError(f"tmux could not start {fixture.title}: {began.stderr.strip() or f'exit {began.returncode}'}")
    deadline = time.monotonic() + fleet.DRAWN_WITHIN_S
    while (SUGGEST_DRAWN if suggest else DRAWN[steer]) not in fleet._pane_text(cfg, fixture, on):
        if time.monotonic() >= deadline:
            raise FleetError(f"the pane of {fixture.title} did not draw within {fleet.DRAWN_WITHIN_S:g} s")
        time.sleep(fleet.DRAWN_POLL_S)


def end(cfg: Config) -> None:
    """The session taken away whole, whatever stands in its pane: its tmux session killed, its row and its output
    out of fleet.json, its live state and its record removed. With none there, nothing is done."""
    fleet._development(cfg)
    if runs(cfg):
        fleet._tmux(cfg, *server(cfg), "kill-session", "-t", fleet._target(WARDEN))
    try:
        doc = fleet._fleet_doc(cfg)
    except FleetError:
        doc = None
    if doc is not None and any(row.get("id") == WARDEN.id for row in doc["sessions"]):
        doc["sessions"] = [row for row in doc["sessions"] if row.get("id") != WARDEN.id]
        doc.get("outputs", {}).pop(WARDEN.id, None)
        fleet._write_doc(cfg, doc)
    (cfg.state_dir / talkback.LIVE / f"{WARDEN.id}.json").unlink(missing_ok=True)
    shutil.rmtree(directory(cfg), ignore_errors=True)
