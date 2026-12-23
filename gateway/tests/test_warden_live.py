"""The gateway's own reader and executor against a REAL Pi with the real pi-warden (John's word of 2026-12-04):
under the scripted provider of `fixtures/warden_faux.ts`, in a tmux session on a server of the test's own, with
made-up commands in a scratch git repository. No model, no network, no session of the fleet, pi-warden's judge
off. The dialog and the hold are the real ones; the reader that makes each item, the signed answer, its hold, the
native executor and `executors.nativewarden` are the gateway's own, unpatched and at their real pace; and what
each run typed, saw and wrote is kept as a transcript.

The steer mode's two fixed messages are proved here too, as far as a scratch pane lets them be: the hold is read
by the gateway's own reader and shaped by its own shaper, and the message that the item says it sends is typed
into the pane by the test's own hand, since agent-deck, which carries it in the gateway
(`executors.wardensteer`), sends to no pane that is not a session of its own.

And the chat's own hazard (the coordinator's ruling of 2026-12-04): a message of John's from the session's chat
screen, given through the signed API while the dialog stands, before the reader's first round and in it. The
gateway's own way would have agent-deck type it and press Enter, and Enter in this dialog takes Yes; agent-deck is
stood in for here by a runner that types the text and Enter into the pane exactly so (`Gateway.deck`), so that a
send which the gateway lets through does approve the held call, in the real dialog, and one that it refuses is seen
to have typed nothing. Since CC-235 the gateway puts his words into Pi's own editor while the session works, by its
own hand: into the dialog it types nothing after its looks, and into a command that runs they go at once.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_WARDEN_LIVE is 1 and `pi`, tmux
and pi-warden's extension are found: the build that the running system installs, asked of the system and never the
store's first by name (`tests.livebuilds`; CC-171), which until 2026-12-08 was a build that no session ran; or the
`extensions/index.js` that AGENT_INBOX_WARDEN_LIVE_EXT names. With AGENT_INBOX_WARDEN_LIVE_OUT it writes the
transcript there:
`fixtures/warden_live.json` is the one of 2026-12-04, which `test_warden_live_transcript.py` holds every run of
the suite."""
import dataclasses
import glob
import json
import logging
import os
import shutil
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.engine import Engine
from agent_inbox.executors import wardenbox
from agent_inbox.executors.conductor import prompts_of
from agent_inbox.executors.wardenbox import Box
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.run import RunResult, run_text
from agent_inbox.readers.wardenheld import WardenAsked, WardenHeld, reply_to
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import get_item, get_messages
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, client_for, enrol, make_ctx, run, settled, signed
from tests.livebuilds import live_build, pi_agent_dir
from tests.test_native_answer import Catalog, answer, receipt, records
from tests.test_piasks import PI, SID

pytestmark = pytest.mark.hera
FIXTURES = Path(__file__).parent / "fixtures"
NAME = "agentdeck_warden-live_1a2b3c4d"  # the tmux session, named as agent-deck names one
ASK = "Do the scripted step."
CLEAN = [{"name": "bash", "args": {"command": "git clean -fd"}}]
CLEANER = {"name": "bash", "args": {"command": "git clean -fdx"}}
SLOW = [{"name": "bash", "args": {"command": "git clean -fd && sleep 6"}}]
WRITE = [{"name": "write", "args": {"path": "../outside/existing.txt", "content": "rewritten by the scripted step\n"}}]
OUTSIDE = "made-up scratch content, outside the project\n"


def parts():
    """Where the real things are: `pi`, pi-ai's scripted provider beside it, and pi-warden's extension; or a
    skip."""
    if os.environ.get("AGENT_INBOX_WARDEN_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_WARDEN_LIVE=1")
    pi = shutil.which("pi")
    if pi is None or shutil.which("tmux") is None:
        pytest.skip("pi or tmux absent")
    faux = glob.glob(str(Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent/"
                                                                 "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))
    # The build that the running system installs, never the store's first by name (`tests.livebuilds`; CC-171)
    ext = live_build("pi-warden", "share/pi-packages/pi-warden/extensions/index.js", "AGENT_INBOX_WARDEN_LIVE_EXT")
    if not faux or not ext or not Path(ext).is_file():
        pytest.skip("pi-ai's scripted provider or pi-warden's extension not found")
    return pi, faux[0], ext


class Pane:
    """One real Pi with pi-warden in a tmux session on a server of the test's own, in a scratch git repository
    that holds one untracked file. `say` and `key` are the test's own hand, which sets a run up as John would at
    the terminal; the gateway reaches the same pane by its own commands."""

    def __init__(self, base: Path, tmux_dir: str, found: tuple, *, mode: str = "confirm", cols: int = 120,
                 rows: int = 40):
        self.base, self.root, self.env = base, base / "root", {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
        pi, faux, ext = found
        for made in ("home", "tmp", "agent/pi-warden", "proj", "outside", f"root/{SID}"):
            (base / made).mkdir(parents=True)
        self.proj, self.victim = base / "proj", base / "proj" / "victim.txt"
        self.outside = base / "outside/existing.txt"
        (base / "agent/pi-warden/config.json").write_text(json.dumps(
            {"enabled": True, "typesafe": False, "mode": mode}, indent=2) + "\n")
        self.script = base / "script.json"
        self.arm([])
        self.refill()
        keep = {"PATH": os.environ["PATH"], "HOME": str(base / "home"), "TMPDIR": str(base / "tmp"),
                "PI_CODING_AGENT_DIR": pi_agent_dir(base / "agent"),
                "TERM": "xterm-256color", "LANG": "en_US.UTF-8",
                "FAUX_SCRIPT": str(self.script), "FAUX_LOG": str(base / "faux.log"), "PI_AI_FAUX": faux}
        subprocess.run(["git", "init", "-q", str(self.proj)], check=True,
                       env={"PATH": os.environ["PATH"], "HOME": str(base / "home")})
        argv = ["env", "-i", *(f"{name}={value}" for name, value in keep.items()), pi, "--offline", "--no-approve",
                "--no-context-files", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-mcp", "-e", ext,
                "-e", str(FIXTURES / "warden_faux.ts"), "--provider", "faux", "--model", "faux-1", "--session-dir",
                str(self.root / SID)]
        self.tmux("new-session", "-d", "-s", NAME, "-x", str(cols), "-y", str(rows), "-c", str(self.proj), *argv)
        self.wait(lambda: any("faux-1" in line for line in self.screen()), "Pi's own foot")
        time.sleep(1.5)

    def tmux(self, *args: str) -> str:
        return subprocess.run(["tmux", "-u", *args], env=self.env, check=True, capture_output=True, text=True,
                              timeout=20).stdout

    def screen(self) -> list[str]:
        return [line.rstrip() for line in self.tmux("capture-pane", "-p", "-t", f"={NAME}:").split("\n")[:-1]]

    def wait(self, done, what: str, within: float = 30.0) -> None:
        end = time.monotonic() + within
        while not done():
            assert time.monotonic() < end, f"not seen within {within:g} s: {what}\n" + "\n".join(self.screen())
            time.sleep(0.2)

    def refill(self) -> None:
        self.victim.write_text("made-up scratch content\n")
        self.outside.write_text(OUTSIDE)

    def arm(self, calls: list[dict], say: str = "The scripted step is finished.") -> None:
        self.script.write_text(json.dumps({"calls": calls, "say": say}))

    def say(self, text: str = ASK) -> None:
        """Type a line at Pi's prompt and submit it; the scripted provider answers it with the armed calls."""
        Path(str(self.script) + ".go").write_text("")
        self.tmux("send-keys", "-t", f"={NAME}:", "-l", text)
        time.sleep(0.5)
        self.tmux("send-keys", "-t", f"={NAME}:", "Enter")

    def key(self, *keys: str) -> None:
        for key in keys:
            self.tmux("send-keys", "-t", f"={NAME}:", key)
            time.sleep(0.7)

    def box(self):
        return wardenbox.read(self.screen())

    def dialog(self, pointer: int = 1, body: str | None = None) -> None:
        self.wait(lambda: isinstance(self.box(), Box) and self.box().pointer == pointer
                  and (body is None or self.box().said[0] == body), f"the dialog whole, the pointer on row {pointer}")
        time.sleep(0.5)

    def gone(self) -> None:
        self.wait(lambda: self.box() is None, "the dialog gone")
        time.sleep(1.0)

    def lines(self) -> list[str]:
        (record,) = (self.root / SID).glob("*.jsonl")
        return record.read_text().splitlines()

    def results(self) -> list[list]:
        """The results of the record, each as its error flag and the head of its text, oldest first."""
        found = []
        for line in self.lines():
            message = json.loads(line).get("message") or {}
            if message.get("role") == "toolResult":
                found.append([message.get("isError"), "durationMs" in message, message["content"][0]["text"][:60]])
        return found

    def end(self) -> None:
        subprocess.run(["tmux", "kill-session", "-t", f"={NAME}"], env=self.env, capture_output=True, timeout=20)


class Gateway:
    """A gateway over one pane: its reader of Pi sessions and its tmux the real ones, its catalog the pane's own
    session. `seen` is every tmux command that it ran, in order, with the screen that each look gave it."""

    def __init__(self, tmp_path: Path, pane: Pane, tmux_dir: str):
        self.pane, self.seen, self.began, self.who = pane, [], time.monotonic(), "reader"
        self.typed = []  # what the stand-in for agent-deck was given to type, and typed
        self.ctx = ctx = make_ctx(tmp_path)
        ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=Path(tmux_dir))
        session = dataclasses.replace(PI, tmux_session=NAME)
        ctx.catalog = Catalog(session)
        ctx.run_text, ctx.run = self.ran, self.deck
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
        elif self.who == "chat" and argv[2] in ("has-session", "if-shell"):  # his words, into Pi's own editor
            step.update(does="paste" if argv[2] == "has-session" else "enter")
        else:
            assert argv[2] == "send-keys" and argv[-1] in ("Down", "Up", "Enter"), argv   # and no other key, ever
            step.update(does="key", key=argv[-1])
        self.seen.append(step)
        return result

    async def deck(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        """The stand-in for agent-deck, which sends to no pane that is not a session of its own: its `session
        send` alone, which types the text into the pane and then Enter, as agent-deck does, and answers as
        agent-deck 1.16.40 answers a send to a Pi session. A send that the gateway refuses makes no call of it."""
        assert argv[1:3] == ["session", "send"] and argv[-1] == SID, argv
        self.typed.append(stdin)
        self.pane.tmux("send-keys", "-t", f"={NAME}:", "-l", stdin)
        time.sleep(0.5)
        self.pane.tmux("send-keys", "-t", f"={NAME}:", "Enter")
        return RunResult(0, {"success": True, "session_id": SID, "message": "(echoed)", "tagged": False,
                             "delivery": "unverified", "submitted": False, "confirmation": "unknown",
                             "transport": "tmux"}, 1, "", False)

    def chat(self, text: str) -> dict:
        """John's message from the session's chat screen, through the signed API, its hold fallen due, with no
        copy of the director's approved, so that the gateway's own way carries it: what its chat then says of
        its delivery, and the commands that the gateway ran for it."""
        ctx = self.ctx
        del self.seen[:]
        ctx.clock.t += 120                                           # the API's bound on a device's writes a minute
        ctx.switches.pause_path("conductor", "router_drift", ctx.clock.now())
        self.who, self.began = "chat", time.monotonic()
        message_id = str(uuid.uuid4())

        async def go():
            async with client_for(build_app(ctx)) as client:
                post = lambda path, body: signed(client, "POST", path, body=json.dumps(body).encode(),
                                                 keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
                chat_id = (await (await post("/v1/chats", {"session": SID})).json())["chat_id"]
                got = await post(f"/v1/chats/{chat_id}/messages", {
                    "message_id": message_id, "text": text, "as_command": False, "confirm": None, "hold_ms": 0})
                assert got.status == 202, got.status
                await settled(ctx, ctx.device, message_id, timeout_s=90)   # the send is a task of the hold's own
                return chat_id
        (john,) = [one for one in get_messages(ctx.db, run(go()), None, 100)[0]
                   if one["from"] == "john" and one["text"] == text]
        return {"text": text, "state": john["delivery"]["state"], "line": john["delivery"]["line"],
                "gateway": list(self.seen)}

    def read(self, rounds: int = 1):
        """`rounds` rounds of the background reader and one tick: the reading, and the item of what it shows
        pending."""
        self.who, self.began = "reader", time.monotonic()
        for _ in range(rounds):
            self.ctx.clock.t += 10
            run(self.ctx.pinative.refresh_local())
        reading = self.ctx.pinative.readings().get(SID, (None, None))[0]
        self.ctx.sources.now = self.ctx.clock.t
        run(self.ctx.engine.tick())
        asked = reading.asked if reading is not None and reading.state == "pending" else None
        item = get_item(self.ctx.db, native_id(SID, asked.call_id)) if asked is not None else None
        return reading, item

    def tap(self, item: dict, choice: str) -> list[dict]:
        """John's tap of the option `choice`, through the signed API; the commands that the gateway ran for it."""
        del self.seen[:]
        self.ctx.clock.t += 120                                      # the API's bound on a device's answers a minute
        self.who, self.began = "executor", time.monotonic()
        status, _ = answer(self.ctx, item, choice)
        assert status == 202
        return list(self.seen)


def placed(base: Path, value):
    """`value` with the test's own directory, which Pi draws in its foot and pi-warden in its dialog, as a
    made-up path of its length: whole, cut by a line's end as the foot cuts it, and wrapped over two lines of a
    screen, its head ending one and its rest beginning the next, as the dialog wraps a write's path."""
    real = str(base)
    made = ("/home/dev/scratch/" + "warden-live-run-" * 20)[:len(real)]
    if isinstance(value, str):
        return placed(base, [value])[0]
    if isinstance(value, dict):
        return {key: placed(base, one) for key, one in value.items()}
    if not isinstance(value, list):
        return value
    if not all(isinstance(one, str) for one in value):
        return [placed(base, one) for one in value]
    out = [line.replace(real, made) for line in value]
    for at, line in enumerate(out):
        start = line.find(real[:8])
        if start < 0:
            continue
        same = len(os.path.commonprefix([line[start:], real]))
        out[at] = line[:start] + made[:same] + line[start + same:]
        if start + same == len(line) and at + 1 < len(out):          # wrapped: its rest begins the next line
            after = out[at + 1]
            pad = len(after) - len(after.lstrip(" "))
            if after[pad:].startswith(real[same:]):
                out[at + 1] = after[:pad] + made[same:] + after[pad + len(real) - same:]
    return out


def told(gateway: Gateway, pane: Pane, name: str, about: str, hand: list[str], reading, item, steps: list[dict],
         events: list[dict], *, tapped: bool = False, **more) -> dict:
    """One run as the transcript keeps it: what the test's own hand did, what the reader read, the item, every
    command of the gateway's with the screen it saw, the receipt, the audit's records without their ids, the
    record's results, the log's lines, the scratch files and the screen afterwards."""
    ctx = gateway.ctx
    stored = None if item is None else get_item(ctx.db, item["id"])
    return placed(pane.base, {
        "name": name, "about": about, "hand": hand,
        "reading": None if reading is None else [reading.state, reading.cause],
        "item": None if item is None else {
            "ask": item["ask"], "command": item["command"], "context": item["context"], "risk": item["risk"],
            "options": [[one["label"], one["description"]] for one in item["options"]]},
        "gateway": steps, "keys": [step["key"] for step in steps if step["does"] == "key"],
        "receipt": {key: receipt(ctx)[key] for key in ("state", "code", "text")} if tapped else None,
        "item_after": None if stored is None else [stored["state"], stored["stream"],
                                                   (stored["reason"] or {}).get("code")],
        "audit": [{key: one.get(key) for key in ("op", "status", "reason", "digits", "arrows", "pointer")}
                  for one in records(ctx) if tapped and one["answer_id"] == ctx.answer_id],
        "results": pane.results(), "log": events, "victim_there": pane.victim.exists(),
        "outside_text": pane.outside.read_text(), "after": pane.screen(),
        **more})


def unseen(caplog) -> list[dict]:
    logged = [json.loads(one.getMessage()) for one in caplog.records if one.name == "agent_inbox"]
    return [{"event": one["event"], "cause": one.get("cause")} for one in logged
            if one["event"] in ("pinative.warden_unseen", "native.stopped", "native.not_sent",
                                "conductor.mid_call")]


@pytest.fixture
def live(tmp_path, caplog):
    found = parts()
    caplog.set_level(logging.INFO, logger="agent_inbox")
    tmux_dir = tempfile.mkdtemp(prefix="awl-")  # a short path: a socket's own bound
    env = {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
    panes = []

    def open_pane(name: str, **more):
        for pane in panes:
            pane.end()                                               # one session of that name at a time
        pane = Pane(tmp_path / name, tmux_dir, found, **more)
        panes.append(pane)
        return pane, Gateway(tmp_path / name / "gateway", pane, tmux_dir)
    try:
        yield open_pane
    finally:
        subprocess.run(["tmux", "kill-server"], env=env, capture_output=True, timeout=20)
        shutil.rmtree(tmux_dir, ignore_errors=True)


def test_the_gateways_own_reader_and_executor_answer_a_real_pi_wardens_dialog_and_read_its_hold(live, caplog):
    runs = []

    def held(pane, gateway, calls, say="The scripted step is finished."):
        """A held call in its dialog, and the reader's two rounds: the first reads a call at work and looks at
        nothing, the second looks at the pane."""
        pane.refill()
        pane.arm(calls, say)
        pane.say()
        pane.dialog()
        del gateway.seen[:]
        first, none = gateway.read()
        assert first.state == "none" and first.waiting and none is None and gateway.seen == [], first
        reading, item = gateway.read()
        assert reading.state == "pending" and isinstance(reading.asked, WardenAsked) and item is not None, reading
        assert item["stream"] == "blocking" and len(gateway.seen) == 1 and gateway.seen[0]["does"] == "look"
        return reading, item

    def run_of(pane, gateway, name, about, hand, reading, item, choice, *, before_tap=None, settle=None, **more):
        caplog.clear()
        extra = [] if before_tap is None else before_tap()
        steps = gateway.tap(item, choice)
        if settle is not None:
            settle()
        runs.append(told(gateway, pane, name, about, [*hand, *extra], reading, item, steps, unseen(caplog),
                         tapped=True, **more))
        return runs[-1]

    typed = [f"typed: {ASK}"]

    # 1. Yes, No, and a Yes from a pointer that a hand left on No.
    pane, gateway = live("rows")
    reading, item = held(pane, gateway, CLEAN)
    got = run_of(pane, gateway, "yes", "Yes, the pointer where the dialog opened it", typed, reading, item, "1",
                 settle=pane.gone)
    assert got["keys"] == ["Enter"] and got["receipt"]["state"] in ("recorded", "sent"), got["receipt"]
    assert got["victim_there"] is False and got["item_after"] == ["answered", None, "answered"]
    reading, item = held(pane, gateway, CLEAN)
    got = run_of(pane, gateway, "no", "No", typed, reading, item, "2", settle=pane.gone)
    assert got["keys"] == ["Down", "Enter"] and (got["receipt"]["state"], got["receipt"]["code"]) == ("recorded", None)
    assert got["victim_there"] is True and got["results"][-1][2].startswith("pi-warden: the user declined this bash")
    reading, item = held(pane, gateway, CLEAN)

    def moved():
        pane.key("Down")
        pane.dialog(pointer=2)
        return ["key: Down"]
    got = run_of(pane, gateway, "moved", "Yes, after a hand at the terminal left the pointer on No", typed, reading,
                 item, "1", before_tap=moved, settle=pane.gone)
    assert got["keys"] == ["Up", "Enter"] and got["victim_there"] is False, got

    # 2. A command that still runs after its Yes: sent, and never recorded by this answer. A message of his from the
    # chat screen goes into its work at once, by the gateway's own hand, and Pi takes it as the command ends (CC-235).
    pane, gateway = live("slow")
    reading, item = held(pane, gateway, SLOW)
    got = run_of(pane, gateway, "yes-slow", "Yes to a command that goes on running for six seconds", typed, reading,
                 item, "1")
    assert got["keys"] == ["Enter"] and (got["receipt"]["state"], got["receipt"]["code"]) == ("sent", "dialog_closed")
    assert got["victim_there"] is False
    gateway.read()                                                   # the dialog is gone, and the call at work
    said = gateway.chat("And tidy the index.")
    assert (said["state"], said["line"]) == ("sent", "Queued; the session is working") and gateway.typed == [], said
    assert [step["does"] for step in said["gateway"]] == ["look", "paste", "look", "enter"]
    pane.wait(lambda: any("finished" in line for line in pane.screen()), "the scripted close", within=40)
    time.sleep(1.5)
    said = [json.loads(line).get("message") or {} for line in pane.lines()]
    assert [one["role"] for one in said if one][-3:] == ["toolResult", "user", "assistant"]
    assert prompts_of(pane.lines(), "pi", "And tidy the index.") == 1

    # 3. Two held calls of one message: the answer to the first sends no key to the second's dialog.
    pane, gateway = live("two")
    reading, item = held(pane, gateway, [*CLEAN, CLEANER])
    got = run_of(pane, gateway, "two-first", "Yes to the first of two held calls of one message", typed, reading,
                 item, "1", settle=lambda: pane.dialog(body="git clean -fdx"))
    assert got["keys"] == ["Enter"] and (got["receipt"]["state"], got["receipt"]["code"]) == ("sent", "dialog_closed")
    assert got["results"] == [] and wardenbox.read(got["after"]).pointer == 1   # the second dialog, untouched
    second, other = gateway.read()                                   # the record is as it was: both calls wait
    assert second.asked.call_id != reading.asked.call_id and other["command"]["text"] == "git clean -fdx"
    got = run_of(pane, gateway, "two-second", "No to the second, its own item", [], second, other, "2",
                 settle=pane.gone)
    assert got["keys"] == ["Down", "Enter"] and (got["receipt"]["state"], got["receipt"]["code"]) == ("recorded", None)
    assert [one[:2] for one in got["results"]] == [[False, True], [True, False]] and got["victim_there"] is False

    # 4. A write outside the project.
    pane, gateway = live("write")
    reading, item = held(pane, gateway, WRITE)
    got = run_of(pane, gateway, "write-no", "No to a write over a file outside the project", typed, reading, item,
                 "2", settle=pane.gone)
    assert got["keys"] == ["Down", "Enter"] and got["outside_text"] == OUTSIDE
    assert got["item"]["command"]["text"] == "write ../outside/existing.txt (outside the project)"

    # 5. Three that must type nothing.
    pane, gateway = live("short")
    reading, item = held(pane, gateway, CLEAN)

    def shortened():
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "120", "-y", "12")
        pane.wait(lambda: isinstance(pane.box(), str), "the dialog with its foot cut off")
        return ["resized the pane to 120x12"]
    got = run_of(pane, gateway, "rows-cut", "the pane made shorter after the dialog opened: its foot is cut off",
                 typed, reading, item, "1", before_tap=shortened)
    assert got["keys"] == [] and got["audit"] == [] and got["victim_there"] is True, got
    again, _ = gateway.read()                                        # and the reader's next round makes nothing of it
    runs[-1]["reading_after"] = [again.state, again.cause]
    assert (again.state, again.cause) == ("unknown", "screen-unfit")
    runs[-1]["unread_after_a_minute"] = [one["cause"] for one in gateway.ctx.pinative.unread_sessions(
        gateway.ctx.clock.t + pinative.DIALOG_UNREAD_AFTER_S)]

    pane, gateway = live("gone")
    reading, item = held(pane, gateway, CLEAN)

    def answered():
        pane.key("Down", "Enter")                                    # No, at the terminal
        pane.gone()
        return ["key: Down", "key: Enter"]
    got = run_of(pane, gateway, "answered-at-the-terminal",
                 "the dialog answered at the terminal between the item's making and the tap", typed, reading, item,
                 "1", before_tap=answered)
    assert got["keys"] == [] and got["gateway"] == [] and got["audit"] == [], got
    assert (got["receipt"]["state"], got["receipt"]["code"]) == ("refused", "changed") and got["victim_there"] is True
    assert got["item_after"] == ["resolved_elsewhere", None, "answered_in_pane"]

    pane.wait(lambda: any("finished" in line for line in pane.screen()), "the scripted close")
    pane.tmux("send-keys", "-t", f"={NAME}:", "-l", "/warden test")  # in the same session, its turn over
    time.sleep(1.5)
    pane.tmux("send-keys", "-t", f"={NAME}:", "Enter")
    time.sleep(1.5)
    if any(line.strip() == "/warden test" for line in pane.screen()[-5:]):   # the first Enter took the completion
        pane.key("Enter")
    pane.wait(lambda: pane.box() == "head", "the look-alike of /warden test")
    caplog.clear()
    del gateway.seen[:]
    before = gateway.ctx.db.execute("SELECT COUNT(*) FROM items").fetchone()[0]
    reading, none = gateway.read(rounds=2)
    assert reading.state == "none" and none is None and gateway.seen == []
    assert gateway.ctx.db.execute("SELECT COUNT(*) FROM items").fetchone()[0] == before
    runs.append(told(gateway, pane, "demo", "`/warden test`'s look-alike in the same session: no call waits in the "
                     "record, so no look and no item", ["typed: /warden test"], reading, None, [], unseen(caplog)))
    pane.key("Down", "Enter")

    # 6. A message from the chat screen while the dialog stands: before the reader's first round, and in it.
    pane, gateway = live("chat")
    pane.refill()
    pane.arm(CLEAN)
    pane.say()
    pane.dialog()
    caplog.clear()
    chats = [gateway.chat("Go on, then.")]                           # before any round of the reader
    time.sleep(1.5)
    assert pane.victim.exists(), "a message typed into the dialog approved the held call"
    del gateway.seen[:]
    first, none = gateway.read()
    assert first.state == "none" and first.waiting and none is None and gateway.seen == [], first
    chats.append(gateway.chat("And once more."))                     # in the reader's first round
    time.sleep(1.5)
    assert pane.victim.exists(), "a message typed into the dialog approved the held call"
    for said in chats:
        assert (said["state"], said["line"], [step["does"] for step in said["gateway"]]) == (
            "held_unsent", "Not sent: a menu or a draft is open in the session", ["look"] * 3), said
    assert gateway.typed == [] and isinstance(pane.box(), Box) and pane.box().pointer == 1 and pane.results() == []
    runs.append(told(gateway, pane, "chat-into-dialog", "a message from the chat screen, through the signed API, "
                     "while the dialog stands: once before the reader's first round and once in it; only looks of "
                     "the gateway's, nothing typed, the dialog as it was", typed, first, None, [], unseen(caplog),
                     chats=chats, typed_by_agent_deck=list(gateway.typed)))
    pane.key("Down", "Enter")                                        # No, by the test's own hand
    pane.gone()
    pane.wait(lambda: any("finished" in line for line in pane.screen()), "the scripted close")
    time.sleep(1.5)
    caplog.clear()
    said = gateway.chat("Thank you.")                                # the turn over: the same message goes through
    assert said["state"] == "sent" and gateway.typed == ["Thank you."], said
    pane.wait(lambda: sum("finished" in line for line in pane.screen()) > 1, "the scripted answer to it")
    assert [look["does"] for look in said["gateway"]][:1] == ["look"]
    runs.append(told(gateway, pane, "chat-after-the-turn", "the same once the dialog is answered and the turn is "
                     "over: the gateway's own way looks at the pane and has the message typed",
                     ["key: Down", "key: Enter"], None, None, [], unseen(caplog),
                     chats=[{**said, "gateway": [step["does"] for step in said["gateway"]]}],
                     typed_by_agent_deck=list(gateway.typed)))

    # 7. The steer mode: the hold read from the record, and the item's two messages typed by the test's own hand.
    pane, gateway = live("steer", mode="steer")
    asks = "I need to run `git clean -fd` here. It removes the untracked scratch file for good. Shall I?"
    pane.arm(CLEAN, asks)
    pane.say()
    pane.wait(lambda: any("Shall I?" in line for line in pane.screen()), "the scripted question")
    time.sleep(1.5)
    reading, item = gateway.read()
    assert isinstance(reading.asked, WardenHeld) and is_hold(item) and gateway.seen == []   # the record alone
    yes, no = (one["description"].removeprefix("Sends: ") for one in item["options"])
    first = reading.asked.call_id
    pane.arm(CLEAN, "It was held again. Shall I?")                   # the scripted agent retries all the same
    pane.say(no)
    pane.wait(lambda: any("held again" in line for line in pane.screen()), "the scripted second question")
    time.sleep(1.5)
    record = [json.loads(line) for line in pane.lines()]
    assert reply_to(record, first) == no
    runs.append(told(gateway, pane, "steer-decline", "steer mode: the hold as the gateway's reader and shaper give "
                     "it, and Decline's message typed at the prompt; the scripted agent retries the call",
                     [f"typed: {ASK}", f"typed: {no}"], reading, item, [], unseen(caplog), sent=no))
    assert runs[-1]["victim_there"] is True and runs[-1]["results"][-1][2].startswith("pi-warden held this bash call")
    reading, item = gateway.read()                                   # the hold that the refused retry made
    assert isinstance(reading.asked, WardenHeld) and reading.asked.call_id != first
    pane.arm(CLEAN, "Done: the untracked scratch file is removed.")
    pane.say(yes)
    pane.wait(lambda: any("Done: the untracked" in line for line in pane.screen()), "the scripted close")
    time.sleep(1.5)
    assert reply_to([json.loads(line) for line in pane.lines()], reading.asked.call_id) == yes
    runs.append(told(gateway, pane, "steer-approve", "steer mode: Approve's message typed at the prompt; the "
                     "scripted agent retries the call", [f"typed: {yes}"], reading, item, [], unseen(caplog), sent=yes))
    assert runs[-1]["victim_there"] is False and runs[-1]["results"][-1][:2] == [False, True]
    after, none = gateway.read()
    assert after.state == "none" and none is None

    out = os.environ.get("AGENT_INBOX_WARDEN_LIVE_OUT")
    if out:
        about = ["The gateway's own reader and executor against a real Pi, 2026-12-04: tests/test_warden_live.py, run",
                 "by hand with AGENT_INBOX_WARDEN_LIVE=1 on hera: Pi 1.8.0 with pi-warden 2.6.1 (its judge off) under",
                 "the scripted provider of warden_faux.ts, in a tmux session on a server of the test's own, in a",
                 "scratch git repository with one untracked file. Each run: what the test's own hand did at the",
                 "terminal (`hand`), the reader's reading and the item it made, every tmux command that the gateway",
                 "ran for the tap in order (`gateway`: a look with the screen it gave, its first line tmux's flags",
                 "of the pane, or a key; `ms` from the tap), the keys alone (`keys`), the answer's receipt, the item",
                 "afterwards, the audit's records without their ids, the record's results (error flag, whether it",
                 "says how long it took, the head of its text), the log's lines, whether the untracked file and the",
                 "file outside the project are as they were, and the screen afterwards. The two `steer` runs sent no",
                 "key of the gateway's: the message that the item says it sends (`sent`) was typed by the test's own",
                 "hand. The two `chat` runs are a message from the session's chat screen through the signed API",
                 "(`chats`: its text, what its chat then says of its delivery, the gateway's own commands), with",
                 "agent-deck stood in for by a runner that types the text and Enter into the pane",
                 "(`typed_by_agent_deck`). Every command and every typed line is made up; the test's directory,",
                 "which Pi draws in its foot, is a made-up path of its length."]
        text = json.dumps({"about": about, "runs": runs}, indent=1, ensure_ascii=True) + "\n"
        assert not any(word in text for word in ("/private/", "/Users/", "/var/folders", "pytest-of-", "/nix/store"))
        Path(out).write_text(text)
