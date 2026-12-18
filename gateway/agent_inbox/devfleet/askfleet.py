"""The fixture fleet's question session, dev-ask (`dev-fleet pi-ask`; CC-166 to CC-168): one more session that is no
part of the fleet which `fleet.up` starts, as dev-warden is none: a Pi session stopped inside `ask_user`. Its
record is where the development gateway's own reader of Pi sessions looks (`readers.pinative.roots_of`), and its
pane draws what a real one was captured drawing (`askpanes`), so that the development gateway reads the call
itself, makes its item and answers it as it answers a real session's.

It is opened in one of four forms:

- **a question with no options** (`ask`): the record's newest message is the assistant's with an `ask_user` call
  that has a question and a context and no options, and the pane is Pi's own input form. The item has no option
  and its Reply is its one answer, which the gateway types into the form's line (C8.19; CC-166).
- **a question with options** (`ask` with `options`): the call has three options, and the pane is pi-ask-user's
  box at its list.
- **the same at its editor of a typed answer**, empty (`stands` `editor`) or holding words (`words`): the box
  shows no list, and the gateway's reader finds it so (C8.15; CC-168). At the empty editor the item keeps its
  options live and a tap is typed there as its option's label (CC-196); once the editor holds words the item
  says of its options that none can be chosen.

A question's answer that ends not delivered is the fleet's own word, as for any fixture session: `dev-fleet set
dev-ask undelivered=<cause>` (C4.6), which holds for an option's tap and for a typed Reply alike. With CC-167 the
question then comes back, since the record still holds the call pending, a Reply's with his words on it.

The session is there only between `ask` and `end`; a fleet written again lists none, and `ask` clears what an
ended one left."""
import json
import shutil
import sys
import time
import uuid
from pathlib import Path

from agent_inbox.config import Config
from agent_inbox.devfleet import askpanes, fleet, panes, talkback
from agent_inbox.devfleet.fleet import Fixture, FleetError

PANES = Path(askpanes.__file__).resolve()
ASK = Fixture("dev-ask", "de0e000b-1794100000", "dialog", "", "dev-fleet", None, askpanes.REQUEST, askpanes.DONE,
              None)
DRAWN = {"form": askpanes.INPUT_KEYS, "list": "Filter: ", "editor": "Custom response", "words": askpanes.LEFT}


def directory(cfg: Config) -> Path:
    """The session's own directory, under the development gateway's root for Pi sessions."""
    return cfg.state_dir / panes.GOAL_PI / ASK.id


def record(cfg: Config) -> Path:
    """The session's own file, as Pi names one: a stamp and the session's own id."""
    return directory(cfg) / f"2026-12-08T00-00-00-000Z_{fleet._uuid(ASK, 'thread')}.jsonl"


def runs(cfg: Config) -> bool:
    """Whether the session's tmux session runs on the fleet's server."""
    if not cfg.tmux_tmpdir.is_dir():
        return False
    return fleet._tmux(cfg, "has-session", "-t", f"={fleet._target(ASK)}").returncode == 0


def capture(cfg: Config) -> str:
    """The session's pane as tmux shows it; a FleetError when it cannot be read."""
    fleet._development(cfg)
    done = fleet._tmux(cfg, "capture-pane", "-p", "-t", fleet._target(ASK))
    if done.returncode:
        raise FleetError(f"the pane of {ASK.title} cannot be read: is it open?")
    return done.stdout


def ask(cfg: Config, *, options: bool = False, stands: str = "list") -> None:
    """A fresh question of dev-ask's (the module's docstring): with no options, in Pi's own input form; with
    `options`, in pi-ask-user's box, at its list, or by `stands` at its editor, `editor`, or at its editor with
    words in it, `words`. The session is made where the fleet lists none: its record begun with Pi's header, its
    row, a Pi session's, waiting, and its pane started on the fleet's tmux server; else a new turn of its record
    and its pane started again. A fleet that is not up, a `stands` that is none of the three or that is given
    with no `options`, and a question that still waits are each a FleetError, and nothing is written."""
    fleet._development(cfg)
    if stands not in askpanes.MODES or (stands != "list" and not options):
        raise FleetError("dev-ask stands at its editor only with options: --editor and --words take --options")
    if fleet._running(cfg) != {fixture.title for fixture in fleet.FLEET}:
        raise FleetError("the fixture fleet is not up: run dev-fleet up first")
    fixture, file = ASK, record(cfg)
    doc = fleet._fleet_doc(cfg)
    listed = any(row.get("id") == fixture.id for row in doc["sessions"])
    if listed and file.exists() and askpanes.waiting(file) is not None:
        raise FleetError(f"{fixture.title} has a question still open: answer it first, or end it with "
                         "dev-fleet pi-ask --end")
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
    arguments = {"question": askpanes.QUESTION, "context": askpanes.CONTEXT}
    if options:
        arguments = {"question": askpanes.BOX_QUESTION, "context": askpanes.BOX_CONTEXT,
                     "options": [{"title": title, **({"description": description} if description else {})}
                                 for title, description in askpanes.OPTIONS]}
    call = {"type": "toolCall", "id": f"tool:{int(now * 1000)}:{uuid.uuid4().hex[:11]}", "name": askpanes.TOOL,
            "arguments": arguments}
    talkback.append(file, [panes.pi_message(now, role="user", content=[{"type": "text", "text": fixture.request}]),
                           panes.pi_message(now, role="assistant", content=[call], stopReason="toolUse")])
    if not listed:
        at = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now))
        doc["sessions"].append({"id": fixture.id, "title": fixture.title, "path": str(cfg.state_dir / "fleet"),
                                "group": fixture.group, "tool": "pi", "status": "waiting",
                                "tmux_session": fleet._target(fixture), "last_activity_at": at, "viewers": [],
                                "profile": "default"})
        doc["outputs"][fixture.id] = {"content": fixture.response, "timestamp": at}
        fleet._write_doc(cfg, doc)
    talkback.write_live(cfg.state_dir, fixture.id, status="waiting")
    program = [sys.executable, "-u", str(PANES), "ask", str(cfg.state_dir), fixture.title, stands]
    if runs(cfg):
        began = fleet._tmux(cfg, "respawn-pane", "-k", "-t", fleet._target(fixture), *program)
    else:
        began = fleet._tmux(cfg, "new-session", "-d", "-s", fleet._target(fixture), *fleet.PANE_SIZE, *program)
    if began.returncode:
        raise FleetError(f"tmux could not start {fixture.title}: {began.stderr.strip() or f'exit {began.returncode}'}")
    deadline = time.monotonic() + fleet.DRAWN_WITHIN_S
    while DRAWN[stands if options else "form"] not in fleet._pane_text(cfg, fixture):
        if time.monotonic() >= deadline:
            raise FleetError(f"the pane of {fixture.title} did not draw within {fleet.DRAWN_WITHIN_S:g} s")
        time.sleep(fleet.DRAWN_POLL_S)


def end(cfg: Config) -> None:
    """The session taken away whole, whatever stands in its pane: its tmux session killed, its row and its output
    out of fleet.json, its live state and its record removed. With none there, nothing is done."""
    fleet._development(cfg)
    if runs(cfg):
        fleet._tmux(cfg, "kill-session", "-t", fleet._target(ASK))
    try:
        doc = fleet._fleet_doc(cfg)
    except FleetError:
        doc = None
    if doc is not None and any(row.get("id") == ASK.id for row in doc["sessions"]):
        doc["sessions"] = [row for row in doc["sessions"] if row.get("id") != ASK.id]
        doc.get("outputs", {}).pop(ASK.id, None)
        fleet._write_doc(cfg, doc)
    (cfg.state_dir / talkback.LIVE / f"{ASK.id}.json").unlink(missing_ok=True)
    shutil.rmtree(directory(cfg), ignore_errors=True)
