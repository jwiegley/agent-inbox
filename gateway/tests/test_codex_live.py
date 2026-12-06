"""The gateway's own reader and executor against a REAL Codex CLI (the contracts' C8.27): under the scripted
provider of `fixtures/codex_faux.py`, on the loopback address, in a tmux session on a server of the test's own,
with a Codex home and a scratch directory of the test's own. No model, no account, no session of the fleet. The
dialog is the real one; the look at the session's own process, the reader that makes the item, the signed answer,
its hold, the native executor and `executors.nativecodex` are the gateway's own, unpatched and at their real pace;
and what each run typed, saw and wrote is kept as a transcript.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_CODEX_LIVE is 1 and tmux and a
Codex binary are found. AGENT_INBOX_CODEX_LIVE_BIN names the binary: Codex's own executable, not a wrapper that
shares state with the user's sessions. With AGENT_INBOX_CODEX_LIVE_OUT the transcript is written there:
`fixtures/codex_live.json` is the one of 2026-12-06, which `test_codex_live_transcript.py` holds at every run of
the suite."""
import dataclasses
import glob
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import codexbox
from agent_inbox.executors.codexbox import Box
from agent_inbox.readers.codexnative import CodexRecords, answers_of, result_of
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.run import run_text
from agent_inbox.shape.codexask import is_question
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, make_ctx, run
from tests.test_native_answer import Catalog, answer, receipt, records
from tests.test_piasks import PI, SID

pytestmark = pytest.mark.hera
FIXTURES = Path(__file__).parent / "fixtures"
NAME = "agentdeck_codex-live_1a2b3c4d"  # the tmux session, named as agent-deck names one
ASK = "Ask the fixture question."
COLOUR = {"id": "colour", "header": "Colour", "question": "Which colour for the made-up fixture?",
          "options": [{"label": "Blue (Recommended)", "description": "The made-up blue one."},
                      {"label": "Green", "description": "The made-up green one."}]}
PLAN = {"id": "plan", "header": "Plan", "question": "Which made-up plan should the fixture follow?",
        "options": [{"label": "Careful plan", "description": "Slow and checked."},
                    {"label": "Quick plan", "description": "Fast."}, {"label": "No plan", "description": "Stops."}]}


def binary() -> str:
    """Codex's own executable; or a skip."""
    if os.environ.get("AGENT_INBOX_CODEX_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_CODEX_LIVE=1")
    found = os.environ.get("AGENT_INBOX_CODEX_LIVE_BIN") or next(iter(sorted(glob.glob(
        "/nix/store/*-codex-0.172.0/libexec/codex/bin/codex"))), None)
    if found is None or not Path(found).is_file() or shutil.which("tmux") is None:
        pytest.skip("Codex's own executable or tmux not found")
    return found


def asking(call_id: str, *questions: dict) -> list[dict]:
    """The model's turn that asks `questions`, as the scripted provider answers a request with it."""
    return [{"type": "function_call", "id": "fc_" + call_id, "call_id": call_id, "name": "request_user_input",
             "arguments": json.dumps({"questions": list(questions)})}]


class Pane:
    """One real Codex in a tmux session on a server of the test's own. `say` and `key` are the test's own hand,
    which sets a run up as John would at the terminal; the gateway reaches the same pane by its own commands."""

    def __init__(self, base: Path, tmux_dir: str, codex: str, *, cols: int = 110, rows: int = 40):
        self.base, self.env = base, {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
        for made in ("home", "codex", "sqlite", "work"):
            (base / made).mkdir(parents=True)
        for private in ("codex", "sqlite"):
            (base / private).chmod(0o700)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        work = (base / "work").resolve()
        (base / "codex" / "config.toml").write_text(
            'model = "fixture-model"\nmodel_provider = "fixture"\napproval_policy = "on-request"\n'
            'sandbox_mode = "read-only"\ncheck_for_update_on_startup = false\n\n[analytics]\nenabled = false\n\n'
            '[feedback]\nenabled = false\n\n[model_providers.fixture]\nname = "fixture"\n'
            f'base_url = "http://127.0.0.1:{port}/v1"\nwire_api = "responses"\nrequest_max_retries = 0\n'
            f'stream_max_retries = 0\n\n[projects."{work}"]\ntrust_level = "trusted"\n')
        self.script = base / "script.json"
        self.arm()
        self.server = subprocess.Popen([sys.executable, "-I", str(FIXTURES / "codex_faux.py"), str(port),
                                        str(self.script), str(base / "faux.log")], stdout=subprocess.DEVNULL,
                                       stderr=subprocess.DEVNULL)
        keep = {"PATH": "/usr/bin:/bin", "HOME": str(base / "home"), "TERM": "xterm-256color",
                "CODEX_HOME": str(base / "codex"), "CODEX_SQLITE_HOME": str(base / "sqlite")}
        argv = ["env", "-i", *(f"{name}={value}" for name, value in keep.items()), codex, "--no-daemon", "--enable",
                "default_mode_request_user_input"]
        self.tmux("new-session", "-d", "-s", NAME, "-x", str(cols), "-y", str(rows), "-c", str(work), *argv)
        self.wait(lambda: any("Ask Codex to do anything" in line for line in self.screen()), "Codex's composer")
        time.sleep(1.0)

    def tmux(self, *args: str) -> str:
        return subprocess.run(["tmux", "-u", *args], env=self.env, check=True, capture_output=True, text=True,
                              timeout=20).stdout

    def screen(self) -> list[str]:
        return [line.rstrip() for line in self.tmux("capture-pane", "-p", "-t", f"={NAME}:").split("\n")[:-1]]

    def wait(self, done, what: str, within: float = 30.0) -> None:
        end = time.monotonic() + within
        while not done():
            assert time.monotonic() < end, f"not seen within {within:g} s: {what}"
            time.sleep(0.2)

    def arm(self, *turns: list[dict]) -> None:
        self.script.write_text(json.dumps(list(turns)))

    def say(self, text: str = ASK) -> None:
        """Type a line at Codex's composer and submit it; the scripted provider answers it with the armed turn."""
        self.tmux("send-keys", "-t", f"={NAME}:", "-l", text)
        time.sleep(0.5)
        self.tmux("send-keys", "-t", f"={NAME}:", "Enter")

    def key(self, *keys: str) -> None:
        for key in keys:
            self.tmux("send-keys", "-t", f"={NAME}:", key)
            time.sleep(0.7)

    def box(self):
        return codexbox.read(self.screen())

    def dialog(self, pointer: int = 1) -> None:
        self.wait(lambda: isinstance(self.box(), Box) and self.box().pointer == pointer,
                  f"the dialog whole, the pointer on row {pointer}")
        time.sleep(0.5)

    def gone(self) -> None:
        self.wait(lambda: self.box() is None and any("Ask Codex to do anything" in line for line in self.screen()),
                  "the dialog gone, the composer back")
        time.sleep(1.0)

    def lines(self) -> list[bytes]:
        (record,) = (self.base / "codex" / "sessions").glob("*/*/*/rollout-*.jsonl")
        return record.read_bytes().splitlines()

    def end(self) -> None:
        subprocess.run(["tmux", "kill-session", "-t", f"={NAME}"], env=self.env, capture_output=True, timeout=20)
        self.server.terminate()
        self.server.wait(timeout=10)


class Gateway:
    """A gateway over one pane: its reader of Codex sessions and its tmux the real ones, its catalog the pane's
    own session, which names no Codex thread, and its records' homes a directory that holds none: the record is
    found by the look at the session's own process alone. `seen` is every command that it ran for the pane, in
    order: a look with what the reader's own box reader made of its screen, a key, and the look at the
    process."""

    def __init__(self, tmp_path: Path, pane: Pane, tmux_dir: str):
        self.pane, self.seen, self.began, self.who = pane, [], time.monotonic(), "reader"
        self.ctx = ctx = make_ctx(tmp_path)
        ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=Path(tmux_dir))
        self.session = session = dataclasses.replace(PI, tool="codex", title="codex-live", tmux_session=NAME,
                                                     codex_session_id=None)
        ctx.catalog = Catalog(session)
        ctx.run_text = self.ran
        ctx.pinative = PiNative(ctx, roots=(), claude_roots=(), remote=False,
                                codex=CodexRecords((pane.base / "no-codex-home",)))
        ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)
        ctx.device = enrol(ctx)

    async def ran(self, argv, *, timeout, env=None, quiet=False):
        result = await run_text(argv, timeout=timeout, env=env, quiet=quiet)
        step = {"by": self.who, "ms": round((time.monotonic() - self.began) * 1000)}
        if quiet:  # the look at the session's own process: tmux's panes, ps, lsof, and never a key
            assert argv[0].rsplit("/", 1)[-1] in ("tmux", "ps", "lsof") and "send-keys" not in argv
            step.update(does="process", program=argv[0].rsplit("/", 1)[-1], ok=result.code in (0, 1))
        elif argv[2] == "display-message":
            assert argv[:2] == ["tmux", "-u"] and env is not None and env["TMUX"] == ""
            lines = None if result.text is None else result.text.split("\n")[1:-1]
            box = None if lines is None else codexbox.read(lines)
            step.update(does="look", shows=box.pointer if isinstance(box, Box) else box)
        else:
            assert argv[2] == "send-keys" and argv[-1] in ("Down", "Up", "Enter"), argv   # and no other key, ever
            step.update(does="key", key=argv[-1])
        self.seen.append(step)
        return result

    def read(self) -> dict | None:
        """One round of the reader and one tick: the item of the session's question, None where there is none."""
        self.who = "reader"
        run(self.ctx.pinative.refresh_local())
        run(self.ctx.engine.tick())
        reading = self.ctx.pinative.readings()[SID][0]
        if reading.state != "pending":
            return None
        return get_item(self.ctx.db, native_id(SID, reading.asked.call_id))

    def tap(self, item: dict, choice: str) -> dict:
        """John's tap on the option `choice`, through the signed API: the answer's receipt."""
        del self.seen[:]
        self.before = len(records(self.ctx))
        self.ctx.clock.t += 120                                      # the API's bound on a device's writes a minute
        self.who, self.began = "answer", time.monotonic()
        status, _ = answer(self.ctx, item, choice)
        assert status == 202
        return receipt(self.ctx)


@pytest.fixture
def live(tmp_path):
    codex = binary()
    tmux_dir = tempfile.mkdtemp(prefix="acl-")                       # a short path: a socket's own bound
    base = Path(tempfile.mkdtemp(prefix="acw-"))
    pane = Pane(base, tmux_dir, codex)
    try:
        yield pane, Gateway(tmp_path / "gateway", pane, tmux_dir)
    finally:
        pane.end()
        subprocess.run(["tmux", "kill-server"], env=pane.env, capture_output=True, timeout=20)
        shutil.rmtree(tmux_dir, ignore_errors=True)
        shutil.rmtree(base, ignore_errors=True)


def keys_of(gateway) -> list[str]:
    return [step["key"] for step in gateway.seen if step["does"] == "key"]


def kept(run_name: str, gateway, got: dict, said) -> dict:
    """What a run did, for the transcript: no word of the session's, and no path."""
    return {"run": run_name, "receipt": [got["state"], got["code"]], "said": said,
            "steps": [{name: value for name, value in step.items() if name != "ms"} for step in gateway.seen],
            "audit": [[one["status"], one.get("reason"), one.get("arrows"), one.get("digits")]
                      for one in records(gateway.ctx)[gateway.before:]]}


def test_the_gateway_reads_and_answers_a_real_codex_question(live):
    pane, gateway = live
    runs = []

    def asked(call_id, question):
        pane.arm(asking(call_id, question))
        pane.say()
        pane.dialog()
        item = gateway.read()
        assert item is not None and is_question(item) and item["marks"]["needs_pane"] is None
        assert item["ask"] == question["question"]
        assert [one["label"] for one in item["options"]] == [one["label"] for one in question["options"]]
        return item

    def said(call_id):
        return answers_of(result_of(pane.lines(), call_id))

    # 1. The second option: one arrow, seen to land, and Enter; the record's own output confirms it.
    item = asked("call_live_1", COLOUR)
    process = [step for step in gateway.seen if step["does"] == "process"]
    assert [step["program"] for step in process[:3]] == ["tmux", "ps", "lsof"] and all(step["ok"] for step in process)
    got = gateway.tap(item, "2")
    assert keys_of(gateway) == ["Down", "Enter"] and got["state"] == "recorded"
    assert said("call_live_1") == {"colour": ("Green",)}
    runs.append(kept("second option", gateway, got, {"colour": ["Green"]}))
    pane.gone()

    # 2. The option that the pointer stands on: away, back, and Enter.
    item = asked("call_live_2", COLOUR)
    got = gateway.tap(item, "1")
    assert keys_of(gateway) == ["Down", "Up", "Enter"] and got["state"] == "recorded"
    assert said("call_live_2") == {"colour": ("Blue (Recommended)",)}
    runs.append(kept("pointed option", gateway, got, {"colour": ["Blue (Recommended)"]}))
    pane.gone()

    # 3. A pointer that a hand left on the client's own row: brought off it by Up, onto the last option.
    item = asked("call_live_3", PLAN)
    pane.key("Up")
    pane.dialog(pointer=4)
    got = gateway.tap(item, "2")
    assert keys_of(gateway) == ["Up", "Up", "Enter"] and got["state"] == "recorded"
    assert said("call_live_3") == {"plan": ("Quick plan",)}
    runs.append(kept("from the client's own row", gateway, got, {"plan": ["Quick plan"]}))
    pane.gone()

    # 4. Answered at the terminal before the tap: no key, and the item says so.
    item = asked("call_live_4", COLOUR)
    pane.key("Enter")
    pane.gone()
    got = gateway.tap(item, "2")
    assert keys_of(gateway) == [] and (got["state"], got["code"]) == ("refused", "changed")
    assert said("call_live_4") == {"colour": ("Blue (Recommended)",)}
    runs.append(kept("answered at the terminal first", gateway, got, {"colour": ["Blue (Recommended)"]}))

    # 5. A pane narrowed under the dialog, whose keys' line wraps: no key.
    item = asked("call_live_5", COLOUR)
    pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "50", "-y", "40")
    time.sleep(1.5)
    assert pane.box() == "foot"
    got = gateway.tap(item, "2")
    assert keys_of(gateway) == [] and got["state"] == "retrying" and got["code"] == "other_box"
    assert said("call_live_5") is None                               # the question stands there still
    runs.append(kept("a narrowed pane", gateway, got, None))

    out = os.environ.get("AGENT_INBOX_CODEX_LIVE_OUT")
    if out:
        Path(out).write_text(json.dumps({
            "about": "tests/test_codex_live.py, run by hand on 2026-12-06 against Codex CLI 0.172.0 under the "
                     "scripted provider of fixtures/codex_faux.py: no model. Each run is what the gateway's own "
                     "executor ran for one tap, in order: a look with what its own box reader made of the screen "
                     "(the pointer's row, why a dialog is not whole, or null for none), a key, and the commands of "
                     "its look at the session's own process; then the answer's receipt, what the session's "
                     "record then said was answered, and the audit's records. No word of a question and no path "
                     "is kept.",
            "codex": "0.172.0", "runs": runs}, indent=1) + "\n")
