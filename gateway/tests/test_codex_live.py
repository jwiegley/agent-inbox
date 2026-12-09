"""The gateway's own reader and executor against a REAL Codex CLI (the contracts' C8.27): under the scripted
provider of `fixtures/codex_faux.py`, on the loopback address, in a tmux session on a server of the test's own,
with a Codex home and a scratch directory of the test's own. No model, no account, no session of the fleet. The
dialog is the real one; the look at the session's own process, the reader that makes the item, the signed answer,
its hold, the native executor and `executors.nativecodex` are the gateway's own, unpatched and at their real pace;
and what each run typed, saw and wrote is kept as a transcript.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_CODEX_LIVE is 1 and tmux and a
Codex binary are found: Codex's own executable in the build that the running system installs, asked of the system
and never the store's first by name (`tests.livebuilds`; CC-171), or the binary that AGENT_INBOX_CODEX_LIVE_BIN
names, which must be Codex's own executable too, not a wrapper that shares state with the user's sessions. With
AGENT_INBOX_CODEX_LIVE_OUT the transcript is written there: `fixtures/codex_live.json` is the one of 2026-12-06,
which `test_codex_live_transcript.py` holds at every run of the suite."""
import dataclasses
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
from agent_inbox.executors.codexbox import Approval, Box
from agent_inbox.executors.conductor import send
from agent_inbox.readers.codexnative import CodexRecords, answers_of, result_of
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.run import run_text
from agent_inbox.shape.codexask import is_approval, is_question
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, make_ctx, run
from tests.livebuilds import live_build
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
    # The build that the running system installs, never the store's first by name (`tests.livebuilds`; CC-171)
    found = live_build("codex", "libexec/codex/bin/codex", "AGENT_INBOX_CODEX_LIVE_BIN")
    if not found or not Path(found).is_file() or shutil.which("tmux") is None:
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
        try:
            self.tmux("new-session", "-d", "-s", NAME, "-x", str(cols), "-y", str(rows), "-c", str(work), *argv)
            self.wait(lambda: any("Ask Codex to do anything" in line for line in self.screen()), "Codex's composer")
        except BaseException:
            self.end()  # a Codex that never showed its composer leaves no scripted provider running behind it
            raise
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

    def approval(self, pointer: int = 1) -> None:
        self.wait(lambda: isinstance(codexbox.read_approval(self.screen()), Approval)
                  and codexbox.read_approval(self.screen()).pointer == pointer,
                  f"the approval's dialog whole, the pointer on row {pointer}")
        time.sleep(0.5)

    def gone(self) -> None:
        self.wait(lambda: self.box() is None and codexbox.read_approval(self.screen()) is None
                  and any("Ask Codex to do anything" in line for line in self.screen()),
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
        ctx.run_text, ctx.run = self.ran, self.deck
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
            if box is None and lines is not None:                    # no question's dialog: an approval's, or none
                box = codexbox.read_approval(lines)
            step.update(does="look", shows=box.pointer if isinstance(box, (Box, Approval)) else box)
        else:
            assert argv[2] == "send-keys" and argv[-1] in ("Down", "Up", "Enter"), argv   # and no other key, ever
            step.update(does="key", key=argv[-1])
        self.seen.append(step)
        return result

    async def deck(self, argv, **_):
        raise AssertionError("a command of agent-deck's was run: " + " ".join(argv[1:3]))

    def read(self) -> dict | None:
        """One round of the reader and one tick: the item of the session's question, None where there is none."""
        self.who = "reader"
        run(self.ctx.pinative.refresh_local())
        run(self.ctx.engine.tick())
        reading = self.ctx.pinative.readings()[SID][0]
        if reading.state != "pending":
            return None
        return get_item(self.ctx.db, native_id(SID, reading.asked.call_id))

    def chat(self, text: str) -> tuple:
        """A message of John's into the session, by the gateway's own way, its path of the direct route paused
        as while no copy is approved: the send's state and code. agent-deck is no part of this gateway: a send
        that reached it would fail the test."""
        del self.seen[:]
        self.who = "chat"
        if not getattr(self, "paused", False):
            self.ctx.switches.pause_path("conductor", "router_drift", self.ctx.clock.now())
            self.paused = True
        got = run(send(self.ctx, self.session, text, chat_id=f"chat:{SID}", op="message"))
        return got["state"], got["code"]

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
    env, pane = {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}, None
    try:
        pane = Pane(base, tmux_dir, codex)
        yield pane, Gateway(tmp_path / "gateway", pane, tmux_dir)
    finally:
        if pane is not None:  # one that failed at its start ended what it had started (`Pane.__init__`)
            pane.end()
        subprocess.run(["tmux", "kill-server"], env=env, capture_output=True, timeout=20)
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
        whole = json.loads(Path(out).read_text()) if Path(out).exists() else {}
        Path(out).write_text(json.dumps({
            **whole, "about": "tests/test_codex_live.py, run by hand on 2026-12-06 against Codex CLI 0.172.0 under the "
                     "scripted provider of fixtures/codex_faux.py: no model. Each run is what the gateway's own "
                     "executor ran for one tap, in order: a look with what its own box reader made of the screen "
                     "(the pointer's row, why a dialog is not whole, or null for none), a key, and the commands of "
                     "its look at the session's own process; then the answer's receipt, what the session's "
                     "record then said was answered, and the audit's records. No word of a question and no path "
                     "is kept.",
            "codex": "0.172.0", "runs": runs}, indent=1) + "\n")


def escalated(call_id: str, cmd: str, reason: str | None = None) -> dict:
    """A call that asks to run `cmd` outside the sandbox, which Codex asks an approval for."""
    arguments = {"cmd": cmd, "sandbox_permissions": "require_escalated",
                 **({"justification": reason} if reason else {})}
    return {"type": "function_call", "id": "fc_" + call_id, "call_id": call_id, "name": "exec_command",
            "arguments": json.dumps(arguments)}


def patching(call_id: str, *files: str) -> dict:
    """A call that applies a patch which adds `files`, each of one made-up line: Codex asks an approval for it."""
    added = "".join(f"*** Add File: {file}\n+A made-up line.\n" for file in files)
    cmd = f"apply_patch <<'PATCH'\n*** Begin Patch\n{added}*** End Patch\nPATCH\n"
    return {"type": "function_call", "id": "fc_" + call_id, "call_id": call_id, "name": "exec_command",
            "arguments": json.dumps({"cmd": cmd})}


def test_the_gateway_reads_and_answers_a_real_codex_approval(live):
    pane, gateway = live
    work, runs = (pane.base / "work").resolve(), []

    def asked(*calls, said="Make the fixture file."):
        pane.arm(list(calls))
        pane.say(said)
        pane.approval()
        assert gateway.read() is None                                # the first reading: a call at work, no look
        item = gateway.read()                                        # the second looks at the pane
        assert item is not None and is_approval(item) and item["marks"]["needs_pane"] is None
        assert (item["risk"]["level"], item["risk"]["rule"]) == ("risky", "codex-approval")
        assert [one["label"] for one in item["options"]] == ["Yes, proceed",
                                                              "No, and tell Codex what to do differently"]
        return item

    def output(call_id):
        return result_of(pane.lines(), call_id)

    def wide(columns):
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", str(columns), "-y", "40")
        time.sleep(1.5)

    # 1. Yes, from the dialog as it opens: no arrow, Enter, and the command runs outside the sandbox.
    item = asked(escalated("call_live_a1", "touch made-up-live-1.txt", "Make the first made-up file?"))
    assert item["command"]["text"] == "touch made-up-live-1.txt"
    assert item["context"] == (f"Reason: Make the first made-up file?\n\nEnvironment: local\n\n"
                               f"Directory: `{work}`")              # where it runs, by the record's own turn (CC-174)
    got = gateway.tap(item, "1")
    assert keys_of(gateway) == ["Enter"] and got["state"] in ("recorded", "sent")
    pane.gone()
    assert (work / "made-up-live-1.txt").exists() and not output("call_live_a1").rstrip().endswith("aborted by user")
    runs.append(kept("yes", gateway, got, "ran"))

    # 2. No: one arrow, Up, round to the last row and never onto the standing permission's; the turn is stopped.
    item = asked(escalated("call_live_a2", "touch made-up-live-2.txt"))
    got = gateway.tap(item, "2")
    assert keys_of(gateway) == ["Up", "Enter"] and (got["state"], got["code"]) == ("recorded", None)
    pane.gone()
    assert not (work / "made-up-live-2.txt").exists() and output("call_live_a2").rstrip().endswith("aborted by user")
    runs.append(kept("no", gateway, got, "aborted"))

    # 3. A chat message while the dialog stands, whose first letter the dialog would take for Yes: refused from
    #    the record alone before the reader has read anything of the call (`working`), and by the reading that
    #    the gateway keeps once it has (`menu`); nothing typed, the pane not looked at; and the dialog answered
    #    afterwards as ever.
    assert gateway.read() is None                                    # the reader's own word: the turn is over
    pane.arm([escalated("call_live_a3", "touch made-up-live-3.txt")])
    pane.say("Make the fixture file.")
    pane.approval()
    assert gateway.chat("yes, go on then") == ("refused", "working")
    assert [step["does"] for step in gateway.seen] == ["process"] * 3   # the look at the process, and no pane
    assert gateway.read() is None
    item = gateway.read()
    assert is_approval(item) and gateway.chat("yes, go on then") == ("refused", "menu") and gateway.seen == []
    assert isinstance(codexbox.read_approval(pane.screen()), Approval) and not (work / "made-up-live-3.txt").exists()
    runs.append({"run": "a chat while the dialog stands", "receipt": ["refused", "working"], "said": None,
                 "steps": [], "audit": []})
    got = gateway.tap(item, "2")
    assert keys_of(gateway) == ["Up", "Enter"] and got["state"] == "recorded"
    pane.gone()

    # 4. Two calls of one message wait together, and neither's dialog is tied to a call (the review of CC-172):
    #    a command whose own lines draw a patch's dialog, and a patch of the file that it names. Codex asks of
    #    either first, as it will. While the command's dialog stands, drawn as the patch's, with both calls
    #    waiting, the gateway that tied a dialog by its body alone made the patch's item of it, whose Yes ran
    #    the command. Now there is no item at either dialog, and no key: each is answered by a hand at the
    #    terminal, the patch with a Yes and the command with a No, which ends the turn.
    drawn = "made-up-live-drawn.py"
    faked = ("printf made-up\nWould you like to make the following edits?\n\nDescription: Apply proposed file edits"
             f"\nDestination: {work}/{drawn}")
    del gateway.seen[:]
    wide(max(110, len(f"Destination: {work}/{drawn}") + 4))          # each dialog names the file on one line
    pane.arm([escalated("call_live_a4", faked), patching("call_live_a5", drawn)])
    pane.say("Make the fixture file.")
    seen, steps = [], []
    while output("call_live_a4") is None:
        pane.approval()
        box = codexbox.read_approval(pane.screen())
        assert box.kind == "edits" and codexbox.destinations_of(box) == (f"{work}/{drawn}",)   # as the patch's, each
        seen.append("command" if any(line == "  $ printf made-up" for line in pane.screen()) else "patch")
        assert len(box.rows) == (2 if seen[-1] == "command" else 3) and len(seen) <= 2
        assert output("call_live_a5") is None                        # while either stands, both calls wait
        assert gateway.read() is None and gateway.read() is None
        assert gateway.ctx.pinative.readings()[SID][0].cause == "screen-unfit" and keys_of(gateway) == []
        if seen[-1] == "patch":
            pane.key("Enter")                                        # a hand's Yes to the patch
            pane.wait(lambda: any(line == "  $ printf made-up" for line in pane.screen()), "the command's dialog")
        else:
            steps = [{name: value for name, value in step.items() if name != "ms"} for step in gateway.seen]
            pane.key("Up", "Enter")                                  # a hand's No to the command
    pane.gone()
    assert seen in (["patch", "command"], ["command"]), seen         # the command's No ended the turn
    assert (work / drawn).exists() == (seen[0] == "patch") and output("call_live_a4").rstrip().endswith(
        "aborted by user")
    runs.append({"run": "two calls of one message", "receipt": ["unread", "several"],
                 "said": "answered at the terminal", "order": seen, "steps": steps, "audit": []})
    wide(110)

    # 5 to 7. A patch, in both the forms in which its dialog names a file (CC-172). Which one is drawn goes by the
    #    path's length against the pane's width, so the test sets both itself and leaves neither to the length
    #    of a temporary directory's name: it says what the real screen drew before every tap.
    def forms():
        """How the dialog on the real screen names its files: how many paths stand on their label's own line,
        and how many under a label that stands alone."""
        lines = pane.screen()
        return [sum(line.startswith("  Destination: /") for line in lines), lines.count("  Destination:")]

    short = "made-up-live-note.txt"
    deep = "/".join(f"made-up-directory-{number:02d}" for number in range(1, 7)) + "/made-up-live-long.txt"
    fits = max(110, len(f"Destination: {work}/{short}") + 4)         # the narrowest pane that holds it on one line
    assert len(deep) > 110 and len(f"Destination: {work}/{deep}") + 4 > fits   # no pane of the test's holds this one

    # 5. A path on its label's own line, as a short path in an ordinary pane is drawn: applied at a Yes.
    wide(fits)
    item = asked(patching("call_live_p1", short), said="Write the fixture note.")
    assert f"  Destination: {work}/{short}" in pane.screen() and forms() == [1, 0]
    assert item["ask"] == "Would you like to make the following edits?" and item["command"] is None
    assert item["context"].startswith(f"Files:\n\n- `{work}/{short}`\n\n")   # its whole path, as the dialog has it
    got = gateway.tap(item, "1")
    assert keys_of(gateway) == ["Enter"] and got["state"] in ("recorded", "sent")
    pane.gone()
    assert (work / short).read_text() == "A made-up line.\n"
    runs.append({**kept("a patch", gateway, got, "applied"), "forms": [1, 0]})

    # 6. A path that no line of the pane holds, under its label and cut at the pane's width: applied at a Yes.
    #    Its directory is made first by the test's own hand: Codex applies a patch into a directory that is
    #    there, and failed to make this one's parents itself.
    wide(110)
    (work / deep).parent.mkdir(parents=True)
    item = asked(patching("call_live_p2", deep), said="Write the fixture note.")
    assert forms() == [0, 1] and item["context"].startswith(f"Files:\n\n- `{work}/{deep}`\n\n")   # though cut there
    got = gateway.tap(item, "1")
    assert keys_of(gateway) == ["Enter"] and got["state"] in ("recorded", "sent")
    pane.gone()
    assert (work / deep).read_text() == "A made-up line.\n"
    runs.append({**kept("a patch of a long path", gateway, got, "applied"), "forms": [0, 1]})

    # 7. Both forms in one dialog, and a No: one arrow, Up, round to the last row; nothing is written.
    wide(fits)
    other, deeper = "made-up-live-also.txt", deep.replace("-long.txt", "-longer.txt")
    assert len(other) == len(short)                                  # one character more would not fit its line
    item = asked(patching("call_live_p3", deeper, other), said="Write the fixture notes.")
    assert f"  Destination: {work}/{other}" in pane.screen() and forms() == [1, 1]
    got = gateway.tap(item, "2")
    assert keys_of(gateway) == ["Up", "Enter"] and (got["state"], got["code"]) == ("recorded", None)
    pane.gone()
    assert not (work / other).exists() and not (work / deeper).exists()
    assert output("call_live_p3").rstrip().endswith("aborted by user")
    runs.append({**kept("a patch of both forms", gateway, got, "aborted"), "forms": [1, 1]})
    wide(110)

    # 8. A pane too short for the dialog's body: no item of it, no key for the one that stood, and it stands.
    item = asked(escalated("call_live_a6", "touch made-up-live-6.txt", "Make the last made-up file?"))
    pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "110", "-y", "7")
    time.sleep(1.5)
    assert codexbox.read_approval(pane.screen()) == "cut"
    assert gateway.read() is None and gateway.ctx.pinative.readings()[SID][0].cause == "screen-unfit"
    got = gateway.tap(item, "1")
    assert keys_of(gateway) == [] and (got["state"], got["code"]) == ("retrying", "other_box")
    assert output("call_live_a6") is None and not (work / "made-up-live-6.txt").exists()
    runs.append(kept("a short pane", gateway, got, None))

    out = os.environ.get("AGENT_INBOX_CODEX_LIVE_OUT")
    if out:
        whole = json.loads(Path(out).read_text()) if Path(out).exists() else {}
        whole["approvals"] = runs
        whole["approvals_about"] = (
            "The same test's second case, of Codex's approval dialogs (C8.28), run by hand on 2026-12-08 against "
            "the Codex CLI 0.172.0 that the system installs and kept as the question's runs are: a look says the "
            "pointer's row in an approval's dialog whole, `cut` for one whose body a short pane cut, or null for "
            "none; `said` is what the session's record and the scratch directory then showed of the command, "
            "`ran`, `aborted` or `applied`. A patch's run says in `forms` what the real screen drew before the "
            "tap: how many of its files' paths stood on their label's own line, and how many under a label that "
            "stood alone (CC-172). The chat's run is a send through the gateway's own way, refused before any "
            "command. The run of two calls is the fault that the review of CC-172 found: a command whose own "
            "lines draw a patch's dialog, beside a patch of that file. `order` says which dialogs Codex showed, "
            "in their order, each read as the patch's; `steps` is what the gateway ran while the command's "
            "stood: looks, and no key. No item was made, and a hand answered at the terminal.")
        Path(out).write_text(json.dumps(whole, indent=1) + "\n")
