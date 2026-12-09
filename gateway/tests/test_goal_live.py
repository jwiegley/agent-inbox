"""The gateway's own executor against a REAL Pi (the contracts' C8.23; the coordinator's condition of 2026-12-04):
a real Pi with the real pi-goal-x, under the scripted provider of `fixtures/goal_draft_faux.ts`, in a tmux
session on a server of the test's own, with a made-up draft. No model, no network, no session of the fleet. The
draft's dialog is the real one; the reader that makes its item, the signed answer, the hold, the native executor
and `executors.nativegoal` are the gateway's own, unpatched and at their real pace; and what each run typed, saw
and wrote is kept as a transcript.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_GOAL_LIVE is 1 and `pi`, tmux and
pi-goal-x's extension are found. The extension is the one that the running system installs
(`tests.goalpanes.live_extension`; CC-171's follow-up): until 2026-12-08 this took the first build of pi-goal-x
0.35.1 in the store by name, a version and a build that no session ran. AGENT_INBOX_GOAL_LIVE_EXT names another
extension's `goal.ts`, for a run against a build that is not installed. With AGENT_INBOX_GOAL_LIVE_OUT it writes the
transcript there, its head naming the day and the build that it ran: `fixtures/goal_draft_live.json` is the one of
2026-12-04, of pi-goal-x 0.35.1, which `test_goal_live_transcript.py` holds every run of the suite; the installed
0.35.6 gave the same readings, items, keys, receipts and audit records for all nine runs on 2026-12-08."""
import asyncio
import dataclasses
import glob
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import goalbox
from agent_inbox.executors.goalbox import Box
from agent_inbox.readers.pinative import GoalAsked, PiNative, goal_result_of
from agent_inbox.readers.run import run_text
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.goalpanes import live_extension
from tests.helpers import CTX_NOW, enrol, make_ctx, run
from tests.test_native_answer import Catalog, answer, receipt, records
from tests.test_piasks import PI, SID

pytestmark = pytest.mark.hera
FIXTURES = Path(__file__).parent / "fixtures"
NAME = "agentdeck_goal-live_1a2b3c4d"  # the tmux session, named as agent-deck names one
DRAFT = {"objective": "## Objective\nTidy the scratch fixture store.\n\n## Done when\n- The scratch store holds one "
                      "index file.\n- The scratch tests pass.",
         "tasks": [{"id": "t1", "title": "Write the index file"}, {"id": "t2", "title": "Run the scratch tests"}],
         "auto_continue": False}
TWEAK = {"objective": "## Objective\nTidy the scratch fixture store and list it.\n\n## Done when\n- The scratch store "
                      "holds one index file.\n- The index lists every fixture.\n- The scratch tests pass.",
         "tasks": [*DRAFT["tasks"], {"id": "t3", "title": "List every fixture in the index"}], "auto_continue": False}
GOAL, AGAIN = "/goal Tidy the scratch fixture store", "Propose it again as it stands."
RETWEAK = "/goal-tweak List every fixture in the index"


def parts():
    """Where the real things are: `pi`, pi-ai's scripted provider beside it, and pi-goal-x's extension; or a skip."""
    if os.environ.get("AGENT_INBOX_GOAL_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_GOAL_LIVE=1")
    pi = shutil.which("pi")
    if pi is None or shutil.which("tmux") is None:
        pytest.skip("pi or tmux absent")
    faux = glob.glob(str(Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent/"
                                                                 "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))
    ext = live_extension()
    if not faux or not ext or not Path(ext).is_file():
        pytest.skip("pi-ai's scripted provider or pi-goal-x's extension not found")
    return pi, faux[0], ext


class Pane:
    """One real Pi in a tmux session on a server of the test's own. `say` and `key` are the test's own hand, which
    sets a run up as John would at the terminal; the gateway reaches the same pane by its own commands."""

    def __init__(self, base: Path, tmux_dir: str, found: tuple, *, cols: int = 120, rows: int = 40):
        self.base, self.root, self.env = base, base / "root", {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
        pi, faux, ext = found
        self.ext = ext  # the build that this pane runs, which a transcript's head names
        for made in ("home", "tmp", "agent", "proj", f"root/{SID}"):
            (base / made).mkdir(parents=True)
        self.script = base / "script.json"
        self.propose(DRAFT)
        keep = {"PATH": os.environ["PATH"], "HOME": str(base / "home"), "TMPDIR": str(base / "tmp"),
                "PI_CODING_AGENT_DIR": str(base / "agent"), "TERM": "xterm-256color", "LANG": "en_US.UTF-8",
                "FAUX_SCRIPT": str(self.script), "FAUX_LOG": str(base / "faux.log"), "PI_AI_FAUX": faux}
        argv = ["env", "-i", *(f"{name}={value}" for name, value in keep.items()), pi, "--offline", "--no-approve",
                "--no-context-files", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-mcp", "-e", ext,
                "-e", str(FIXTURES / "goal_draft_faux.ts"), "--provider", "faux", "--model", "faux-1", "--session-dir",
                str(self.root / SID)]
        self.tmux("new-session", "-d", "-s", NAME, "-x", str(cols), "-y", str(rows), "-c", str(base / "proj"), *argv)
        self.wait(lambda: any("faux-1" in line for line in self.screen()), "Pi's own foot")

    def tmux(self, *args: str) -> str:
        return subprocess.run(["tmux", *args], env=self.env, check=True, capture_output=True, text=True,
                              timeout=20).stdout

    def screen(self) -> list[str]:
        return [line.rstrip() for line in self.tmux("capture-pane", "-p", "-t", f"={NAME}:").split("\n")[:-1]]

    def wait(self, done, what: str, within: float = 30.0) -> None:
        end = time.monotonic() + within
        while not done():
            assert time.monotonic() < end, f"not seen within {within:g} s: {what}"
            time.sleep(0.2)

    def propose(self, draft: dict) -> None:
        self.script.write_text(json.dumps({"propose": draft, "say": "Noted."}))

    def say(self, text: str) -> None:
        """Type a line at Pi's prompt and submit it; the scripted provider answers it with one proposal."""
        Path(str(self.script) + ".go").write_text("")
        self.tmux("send-keys", "-t", f"={NAME}:", "-l", text)
        time.sleep(0.5)
        self.tmux("send-keys", "-t", f"={NAME}:", "Enter")

    def key(self, *keys: str) -> None:
        for key in keys:
            self.tmux("send-keys", "-t", f"={NAME}:", key)
            time.sleep(0.6)

    def box(self):
        return goalbox.read(self.screen())

    def dialog(self, kind: str = "goal", pointer: int = 1) -> None:
        self.wait(lambda: self.box() == Box(kind, pointer, True), f"the dialog whole, the pointer on row {pointer}")

    def lines(self) -> list[str]:
        (record,) = (self.root / SID).glob("*.jsonl")
        return record.read_text().splitlines()

    def end(self) -> None:
        subprocess.run(["tmux", "kill-session", "-t", f"={NAME}"], env=self.env, capture_output=True, timeout=20)


class Gateway:
    """A gateway over one pane: its reader of Pi sessions and its tmux the real ones, its catalog the pane's own
    session. `seen` is every tmux command that it ran, in order, with the screen that each look gave it."""

    def __init__(self, tmp_path: Path, pane: Pane, tmux_dir: str):
        self.pane, self.seen, self.began, self.who = pane, [], time.monotonic(), "reader"
        self.ctx = ctx = make_ctx(tmp_path)
        ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=Path(tmux_dir))
        session = dataclasses.replace(PI, tmux_session=NAME)
        ctx.catalog = Catalog(session)
        ctx.run_text = self.ran
        ctx.pinative = PiNative(ctx, roots=(pane.root,), claude_roots=(), remote=False)
        ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)
        ctx.device = enrol(ctx)

    async def ran(self, argv, *, timeout, env=None, quiet=False):
        assert argv[:2] == ["tmux", "-u"] and env is not None and env["TMUX"] == ""
        result = await run_text(argv, timeout=timeout, env=env, quiet=quiet)   # a standing look's is a quiet one
        step = {"by": self.who, "ms": round((time.monotonic() - self.began) * 1000)}
        if argv[2] == "display-message":
            step.update(does="look", screen=None if result.text is None else result.text.split("\n")[:-1])
        else:
            assert argv[2] == "send-keys" and argv[-1] in ("Down", "Up", "Enter"), argv   # and no other key, ever
            step.update(does="key", key=argv[-1])
        self.seen.append(step)
        return result

    def read(self):
        """One round of the background reader and one tick: the reading, and the item of the pending draft."""
        self.who, self.began = "reader", time.monotonic()
        run(self.ctx.pinative.refresh_local())
        reading = self.ctx.pinative.readings().get(SID, (None, None))[0]
        run(self.ctx.engine.tick())
        asked = reading.asked if reading is not None else None
        item = get_item(self.ctx.db, native_id(SID, asked.call_id)) if isinstance(asked, GoalAsked) else None
        return reading, item

    def tap(self, item: dict, choice: str) -> list[dict]:
        """John's tap of the option `choice`, through the signed API; the commands that the gateway ran for it."""
        del self.seen[:]
        self.ctx.clock.t += 120                                      # the API's own bound on a device's answers a minute
        self.who, self.began = "executor", time.monotonic()
        status, _ = answer(self.ctx, item, choice)
        assert status == 202
        return list(self.seen)


def placed(base: Path, lines: list[str]) -> list[str]:
    """`lines` with the test's own directory, which Pi draws in its foot, as a made-up path of its length."""
    real = str(base)
    made = ("/home/dev/scratch/" + "goal-draft-live-" * 20)[:len(real)]
    out = []
    for line in lines:
        line = line.replace(real, made)
        same = len(os.path.commonprefix([line, real]))
        out.append(made[:same] + line[same:] if same >= 8 else line)
    return out


def told(gateway: Gateway, pane: Pane, name: str, about: str, hand: list[str], reading, item, steps: list[dict],
         item_id: str | None, call_id: str | None, events: list[dict]) -> dict:
    """One run as the transcript keeps it: what the test's own hand did, what the reader read, the item, every
    command of the gateway's with the screen it saw, the receipt, the audit's records without their ids, what the
    session's record says came of the call, and the screen afterwards."""
    ctx, base = gateway.ctx, pane.base
    stored = None if item_id is None else get_item(ctx.db, item_id)
    result = None if call_id is None else next((json.loads(line)["message"]["content"][0]["text"]
                                               for line in reversed(pane.lines())
                                               if (json.loads(line).get("message") or {}).get("toolCallId") == call_id),
                                              None)
    return {
        "name": name, "about": about, "hand": hand,
        "reading": None if reading is None else [reading.state, reading.cause],
        "item": None if item is None else {"ask": item["ask"], "labels": [one["label"] for one in item["options"]],
                                           "context": item["context"], "risk": item["risk"]},
        "gateway": [{**step, **({"screen": placed(base, step["screen"])} if step.get("screen") else {})}
                    for step in steps],
        "keys": [step["key"] for step in steps if step["does"] == "key"],
        "receipt": None if item is None else {key: receipt(ctx)[key] for key in ("state", "code", "text")},
        "item_after": None if stored is None else [stored["state"], stored["stream"],
                                                   (stored["reason"] or {}).get("code")],
        "audit": [{key: one.get(key) for key in ("op", "status", "reason", "digits", "arrows", "pointer")}
                  for one in records(ctx) if item is not None and one["answer_id"] == ctx.answer_id],
        "came": None if call_id is None else goal_result_of(pane.lines(), call_id),
        "result": result, "log": events, "after": placed(base, pane.screen()),
    }


def unseen(caplog) -> list[dict]:
    logged = [json.loads(one.getMessage()) for one in caplog.records if one.name == "agent_inbox"]
    return [{"event": one["event"], "cause": one.get("cause")} for one in logged
            if one["event"] in ("pinative.goal_unseen", "native.stopped", "native.not_sent")]


@pytest.fixture
def live(tmp_path, caplog):
    found = parts()
    caplog.set_level(logging.INFO, logger="agent_inbox")
    tmux_dir = tempfile.mkdtemp(prefix="agl-")  # a short path: a socket's own bound
    env = {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
    panes = []

    def open_pane(name: str, **size):
        for pane in panes:
            pane.end()                                               # one session of that name at a time
        pane = Pane(tmp_path / name, tmux_dir, found, **size)
        panes.append(pane)
        return pane, Gateway(tmp_path / name / "gateway", pane, tmux_dir)
    try:
        yield open_pane
    finally:
        subprocess.run(["tmux", "kill-server"], env=env, capture_output=True, timeout=20)
        shutil.rmtree(tmux_dir, ignore_errors=True)


def test_the_gateways_own_executor_answers_a_real_pis_goal_draft(live, caplog):
    runs = []

    def run_of(pane, gateway, name, about, hand, choice, *, before_tap=None):
        """One run: the reader's round, the item, what the hand does before the tap, the tap, and its record."""
        reading, item = gateway.read()
        assert reading.state == "pending" and item is not None and item["stream"] == "blocking", (name, reading)
        call_id = reading.asked.call_id
        caplog.clear()
        more = [] if before_tap is None else before_tap()
        steps = gateway.tap(item, choice)
        runs.append(told(gateway, pane, name, about, [*hand, *more], reading, item, steps, item["id"], call_id,
                         unseen(caplog)))
        return runs[-1]

    # 1. Confirm, and then a tweak's Confirm of the goal that it made.
    pane, gateway = live("made")
    pane.say(GOAL)
    pane.dialog()
    got = run_of(pane, gateway, "confirm", "Confirm of a new goal, the pointer on row 1", [f"typed: {GOAL}"], "1")
    assert got["keys"] == ["Down", "Up", "Enter"] and got["receipt"]["code"] == "goal_created", got["receipt"]
    assert got["came"] == "created" and got["item_after"] == ["answered", None, "answered"]
    pane.wait(lambda: pane.box() is None, "the dialog gone")
    pane.propose(TWEAK)
    pane.say(RETWEAK)
    pane.dialog()
    got = run_of(pane, gateway, "tweak-confirm", "Confirm of a tweak to the goal just made", [f"typed: {RETWEAK}"], "1")
    assert got["keys"] == ["Down", "Up", "Enter"] and got["receipt"]["code"] == "goal_changed", got["receipt"]
    assert got["came"] == "tweaked" and got["item"]["context"].startswith("**Changes the running goal**")

    # 2. Continue chatting, Cancel, and a Confirm from a pointer that a hand moved first.
    pane, gateway = live("rows")
    pane.say(GOAL)
    pane.dialog()
    got = run_of(pane, gateway, "continue", "Continue chatting", [f"typed: {GOAL}"], "2")
    assert got["keys"] == ["Down", "Enter"] and got["receipt"]["code"] == "draft_kept", got["receipt"]
    assert got["came"] == "continued"
    pane.wait(lambda: pane.box() is None, "the dialog gone")
    pane.say(AGAIN)
    pane.dialog()
    got = run_of(pane, gateway, "cancel", "Cancel, of the same draft proposed again", [f"typed: {AGAIN}"], "3")
    assert got["keys"] == ["Down", "Down", "Enter"] and got["receipt"]["code"] == "draft_discarded", got["receipt"]
    assert got["came"] == "cancelled"
    pane.wait(lambda: pane.box() is None, "the dialog gone")
    pane.say(GOAL)
    pane.dialog()

    def moved():
        pane.key("Down", "Down")
        pane.dialog(pointer=3)
        return ["key: Down", "key: Down"]
    got = run_of(pane, gateway, "moved", "Confirm, after a hand at the terminal left the pointer on row 3",
                 [f"typed: {GOAL}"], "1", before_tap=moved)
    assert got["keys"] == ["Up", "Up", "Enter"] and got["receipt"]["code"] == "goal_created", got["receipt"]

    # 3. Three that must type nothing.
    pane, gateway = live("short")
    pane.say(GOAL)
    pane.dialog()

    def shortened():
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "120", "-y", "16")
        pane.wait(lambda: isinstance(pane.box(), str), "the dialog with its rows cut off")
        return ["resized the pane to 120x16"]
    got = run_of(pane, gateway, "rows-cut", "the pane made shorter after the dialog opened: its rows are cut off",
                 [f"typed: {GOAL}"], "1", before_tap=shortened)
    assert got["keys"] == [] and got["audit"] == [] and got["came"] is None, got
    again, _ = gateway.read()                                        # and the reader's next round makes nothing of it
    runs[-1]["reading_after"] = [again.state, again.cause]
    assert again.state == "unknown"

    pane, gateway = live("narrow")
    pane.say(GOAL)
    pane.dialog()

    def narrowed():
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "50", "-y", "40")
        pane.wait(lambda: pane.box() != Box("goal", 1, True), "the dialog drawn again at 50 columns")
        time.sleep(1.0)
        return ["resized the pane to 50x40"]
    got = run_of(pane, gateway, "hint-cut", "the pane made 50 columns wide: the line of the keys is cut",
                 [f"typed: {GOAL}"], "2", before_tap=narrowed)
    assert got["keys"] == [] and got["audit"] == [] and got["came"] is None, got
    again, _ = gateway.read()
    runs[-1]["reading_after"] = [again.state, again.cause]
    assert again.state == "unknown"

    pane, gateway = live("gone")
    pane.say(GOAL)
    pane.dialog()

    def answered():
        pane.key("Down", "Enter")                                    # Continue chatting, at the terminal
        pane.wait(lambda: pane.box() is None, "the dialog gone")
        return ["key: Down", "key: Enter"]
    got = run_of(pane, gateway, "answered-at-the-terminal",
                 "the dialog answered at the terminal between the item's making and the tap", [f"typed: {GOAL}"],
                 "1", before_tap=answered)
    assert got["keys"] == [] and got["gateway"] == [] and got["audit"] == [], got
    assert (got["receipt"]["state"], got["receipt"]["code"]) == ("refused", "changed")
    assert got["item_after"] == ["resolved_elsewhere", None, "answered_in_pane"] and got["came"] == "continued"

    # 4. And a dialog that opens in a pane of 50 columns is no item at all.
    pane, gateway = live("opened-narrow", cols=50)
    pane.say(GOAL)
    pane.wait(lambda: pane.box() is not None, "the dialog at 50 columns")
    time.sleep(1.0)
    caplog.clear()
    reading, item = gateway.read()
    assert reading.state == "unknown" and item is None and gateway.ctx.db.execute(
        "SELECT COUNT(*) FROM items").fetchone()[0] == 0
    runs.append(told(gateway, pane, "opened-narrow", "a dialog opened in a pane of 50 columns: no item is made",
                     [f"typed: {GOAL}"], reading, None, [step for step in gateway.seen], None, None, unseen(caplog)))
    assert runs[-1]["keys"] == []

    out = os.environ.get("AGENT_INBOX_GOAL_LIVE_OUT")
    if out:
        build = re.search(r"-pi-goal-x-([0-9][0-9.]*)/", pane.ext)  # the version of the build that ran, by its path
        version, day = build[1] if build else "as named", time.strftime("%Y-%m-%d")
        about = [f"The gateway's own executor against a real Pi, {day}: tests/test_goal_live.py, run by hand with",
                 f"AGENT_INBOX_GOAL_LIVE=1 on hera: Pi with pi-goal-x {version}, the running system's build or the",
                 "one that AGENT_INBOX_GOAL_LIVE_EXT named, under the scripted provider of",
                 "goal_draft_faux.ts, in a tmux session on a server of the test's own. Each run: what the test's own",
                 "hand did at the terminal (`hand`), the reader's reading and the item it made, every tmux command",
                 "that the gateway ran for the tap in order (`gateway`: a look with the screen it gave, its first",
                 "line tmux's flags of the pane, or a key; `ms` from the tap, `by` the executor or the reader),",
                 "the keys alone (`keys`), the answer's receipt, the item afterwards, the audit's records without",
                 "their ids, what the session's own record says came of the call (`came`, `result`), the log's",
                 "lines of the reader and the executor, and the screen afterwards. The draft and every typed line",
                 "are made up; the test's directory, which Pi draws in its foot, is a made-up path of its length."]
        Path(out).write_text(json.dumps({"about": about, "runs": runs}, indent=1, ensure_ascii=True) + "\n")
