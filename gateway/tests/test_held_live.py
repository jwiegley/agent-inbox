"""The record that a session's Pi holds open, against a REAL Pi (the contracts' C8.13; CC-134; the coordinator's
condition of 2026-12-04): a real Pi with the real pi-ask-user, under the scripted provider of
`fixtures/ask_user_faux.ts`, in a tmux session on a server of the test's own, started with a sessions directory
that is NOT the one Pi's directory for the session's id would be, as a recovery harness starts one. No model, no
network, no session of the fleet. The look's three commands are the real tmux, `ps` and `lsof`; the reader that
makes the box's item, the signed answer, the hold and the native executor are the gateway's own, unpatched and at
their real pace.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_HELD_LIVE is 1 and `pi`, tmux
and pi-ask-user's extension are found: the build that the running system installs, asked of the system and never
the store's first by name (`tests.livebuilds`; CC-171), or the `index.ts` that AGENT_INBOX_HELD_LIVE_EXT names.
With AGENT_INBOX_HELD_LIVE_OUT it writes what each run did there, by codes and keys and with no screen."""
import dataclasses
import glob
import json
import logging
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import pibox
from agent_inbox.readers import piheld, pinative
from agent_inbox.readers.piheld import HeldRecords
from agent_inbox.readers.pinative import PiNative, Reading
from agent_inbox.readers.run import run_text
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, make_ctx, run
from tests.livebuilds import live_build, pi_agent_dir
from tests.test_native_answer import Catalog, answer, receipt, records
from tests.test_piasks import PI, SID

pytestmark = pytest.mark.hera
FIXTURES = Path(__file__).parent / "fixtures"
NAME = "agentdeck_held-live_1a2b3c4d"  # the tmux session, named as agent-deck names one
ASK = {"question": "Which store shall the scratch index use?",
       "options": [{"title": "SQLite", "description": "One file."}, {"title": "Postgres"}, {"title": "Neither"}]}
AGAIN = {"question": "And which shall hold the scratch log?",
         "options": [{"title": "A flat file"}, {"title": "The same store"}]}


def parts():
    """Where the real things are: `pi`, pi-ai's scripted provider beside it, and pi-ask-user's extension; or a
    skip."""
    if os.environ.get("AGENT_INBOX_HELD_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_HELD_LIVE=1")
    pi = shutil.which("pi")
    if pi is None or shutil.which("tmux") is None:
        pytest.skip("pi or tmux absent")
    faux = glob.glob(str(Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent/"
                                                                 "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))
    # The build that the running system installs, never the store's first by name (`tests.livebuilds`; CC-171)
    ext = live_build("pi-ask-user", "share/pi-packages/pi-ask-user/index.ts", "AGENT_INBOX_HELD_LIVE_EXT")
    if not faux or not ext or not Path(ext).is_file():
        pytest.skip("pi-ai's scripted provider or pi-ask-user's extension not found")
    return pi, faux[0], ext


class Pane:
    """One real Pi in a tmux session on a server of the test's own, its session files in `sessions`. `say` is the
    test's own hand; the gateway reaches the same pane by its own commands."""

    def __init__(self, base: Path, tmux_dir: str, found: tuple, sessions: Path, *, shells: int = 0):
        self.base, self.sessions = base, sessions
        self.env = {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
        pi, faux, ext = found
        for made in ("home", "tmp", "agent", "proj"):
            (base / made).mkdir(parents=True)
        sessions.mkdir(parents=True, exist_ok=True)
        self.script = base / "script.json"
        self.ask(ASK)
        keep = {"PATH": os.environ["PATH"], "HOME": str(base / "home"), "TMPDIR": str(base / "tmp"),
                "PI_CODING_AGENT_DIR": pi_agent_dir(base / "agent"),
                "TERM": "xterm-256color", "LANG": "en_US.UTF-8",
                "FAUX_SCRIPT": str(self.script), "PI_AI_FAUX": faux}
        argv = ["env", "-i", *(f"{name}={value}" for name, value in keep.items()), pi, "--offline", "--no-approve",
                "--no-context-files", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-mcp", "-e", ext,
                "-e", str(FIXTURES / "ask_user_faux.ts"), "--provider", "faux", "--model", "faux-1", "--session-dir",
                str(sessions)]
        for _ in range(shells):  # as a harness starts one: under a shell of its own in the pane
            argv = ["/bin/sh", "-c", 'exec_under() { "$@"; }; exec_under "$@"', "sh", *argv]
        self.tmux("new-session", "-d", "-s", NAME, "-x", "120", "-y", "40", "-c", str(base / "proj"), *argv)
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

    def ask(self, arguments: dict) -> None:
        self.script.write_text(json.dumps({"ask": arguments, "say": "Noted."}))

    def say(self, text: str) -> None:
        """Type a line at Pi's prompt and submit it; the scripted provider answers it with one question."""
        Path(str(self.script) + ".go").write_text("")
        self.tmux("send-keys", "-t", f"={NAME}:", "-l", text)
        time.sleep(0.5)
        self.tmux("send-keys", "-t", f"={NAME}:", "Enter")

    def box(self):
        return pibox.read_box(self.screen())

    def boxed(self, question: str) -> None:
        self.wait(lambda: self.box() is not None and pibox.fits(self.box(), _asked(question)) is None,
                  "pi-ask-user's box of the question")

    def record(self) -> Path:
        (found,) = self.sessions.glob("*.jsonl")
        return found

    def end(self) -> None:
        subprocess.run(["tmux", "kill-session", "-t", f"={NAME}"], env=self.env, capture_output=True, timeout=20)


def _asked(question: str):
    arguments = ASK if question == ASK["question"] else AGAIN
    return pinative.Asked("call", None, question, None,
                          tuple((one["title"], one.get("description")) for one in arguments["options"]))


class Gateway:
    """A gateway over one pane: its reader of Pi sessions with the look at their processes, its tmux, `ps` and
    `lsof` the real ones, its catalog the pane's own session. `seen` is every command that it ran, by its program
    and what it did, in order."""

    def __init__(self, tmp_path: Path, root: Path, tmux_dir: str):
        self.seen, self.root = [], root
        self.ctx = ctx = make_ctx(tmp_path)
        ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=Path(tmux_dir))
        self.session = dataclasses.replace(PI, tmux_session=NAME)
        ctx.catalog = Catalog(self.session)
        ctx.run_text = self.ran
        ctx.pinative = PiNative(ctx, roots=(root,), claude_roots=(), remote=False, held=HeldRecords())
        ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: self.session}, hosts=ctx.catalog.hosts(), stewards={})
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)
        ctx.device = enrol(ctx)

    async def ran(self, argv, *, timeout, env=None, quiet=False):
        if argv[0] == "tmux":
            assert argv[1] == "-u" and env is not None and env["TMUX"] == ""
            if argv[2] == "send-keys":
                assert argv[-1] in (*"123456789", "Enter"), argv     # a digit and Enter, and no other key, ever
            else:
                assert argv[2] in ("display-message", "list-panes"), argv
            self.seen.append(("tmux", argv[-1] if argv[2] == "send-keys" else argv[2]))
        else:
            assert argv in (piheld.ps_argv(), argv[:3] == [piheld.LSOF, "-a", "-p"] and argv) and env is None, argv
            self.seen.append((os.path.basename(argv[0]), "look"))
        assert quiet is (argv[0] != "tmux" or argv[2] == "list-panes"), argv   # the look's three, and no other
        return await run_text(argv, timeout=timeout, env=env, quiet=quiet)

    def read(self):
        """One round of the background reader and one tick: the reading, and the item of the pending call."""
        run(self.ctx.pinative.refresh_local())
        reading = self.ctx.pinative.readings().get(SID, (None, None))[0]
        run(self.ctx.engine.tick())
        asked = reading.asked if reading is not None and reading.state == "pending" else None
        return reading, None if asked is None else get_item(self.ctx.db, native_id(SID, asked.call_id))

    def tap(self, item: dict, choice: str) -> list[str]:
        """John's tap of the option `choice`, through the signed API; the keys that the gateway sent for it."""
        del self.seen[:]
        self.ctx.clock.t += 120                                  # the API's own bound on a device's answers a minute
        status, _ = answer(self.ctx, item, choice)
        assert status == 202
        return [did for program, did in self.seen if program == "tmux" and did not in ("display-message",
                                                                                      "list-panes")]

    def held_lines(self, caplog) -> list[str]:
        return [one["code"] for one in (json.loads(record.getMessage()) for record in caplog.records
                                        if record.name == "agent_inbox") if one["event"] == "pinative.held"]


@pytest.fixture
def live(tmp_path, caplog):
    found = parts()
    caplog.set_level(logging.INFO, logger="agent_inbox")
    tmux_dir = tempfile.mkdtemp(prefix="ahl-")  # a short path: a socket's own bound
    env = {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
    panes = []

    def open_pane(name: str, sessions: str, **more):
        for pane in panes:
            pane.end()                                               # one session of that name at a time
        base = tmp_path / name
        pane = Pane(base, tmux_dir, found, base / sessions, **more)
        panes.append(pane)
        return pane, Gateway(base / "gateway", base / "root", tmux_dir)
    try:
        yield open_pane
    finally:
        subprocess.run(["tmux", "kill-server"], env=env, capture_output=True, timeout=20)
        shutil.rmtree(tmux_dir, ignore_errors=True)


def answered_in(record: Path, call_id: str) -> str | None:
    """What the session's record says came of the call: its result's text, None while it has none."""
    result = pinative.result_of(record.read_bytes().splitlines(), call_id)
    return None if result is None else result["text"]


def test_a_real_pis_box_whose_record_is_outside_pis_directory_becomes_an_item_and_is_answered(live, caplog):
    runs = []

    # 1. A Pi under a shell of a harness's, its sessions directory elsewhere; Pi's directory holds nothing.
    pane, gateway = live("elsewhere", "harness/managed/sessions", shells=1)
    pane.say("Ask me which store.")
    pane.boxed(ASK["question"])
    looked, failed = run(piheld.look(gateway.ctx, [gateway.session]))
    assert failed is None and set(looked) == {SID} and len(looked[SID][1]) == 1
    assert os.path.samefile(looked[SID][1][0], pane.record())
    assert pinative.read_local((gateway.root,), SID)[0] == Reading("unknown", None, "no-directory")
    reading, item = gateway.read()
    assert reading.state == "pending" and item is not None and item["stream"] == "blocking", reading
    assert [one["label"] for one in item["options"]] == ["SQLite", "Postgres", "Neither"]
    first = reading.asked.call_id
    keys = gateway.tap(item, "2")
    assert keys == ["2", "Enter"] and receipt(gateway.ctx)["state"] == "recorded", receipt(gateway.ctx)
    assert answered_in(pane.record(), first) == "User answered: Postgres"
    done = get_item(gateway.ctx.db, item["id"])
    assert (done["state"], done["stream"], done["reason"]["code"]) == ("answered", None, "answered")
    runs.append({"name": "no file in Pi's directory", "reading": reading.state, "keys": keys,
                 "receipt": receipt(gateway.ctx)["state"], "came": answered_in(pane.record(), first),
                 "audit": [one["status"] for one in records(gateway.ctx)], "log": gateway.held_lines(caplog)})
    assert gateway.held_lines(caplog) == ["elsewhere"]
    ran = [json.loads(one.getMessage()) for one in caplog.records if one.name == "agent_inbox"]
    ran = [os.path.basename(one["argv0"]) for one in ran if one["event"].startswith("run.")]
    assert ran and set(ran) == {"tmux"} and len(ran) == 4            # the executor's two looks and two keys alone

    # 2. The same session, with an old copy of its record in Pi's directory, which reads `none`: the reader of the
    # directory alone would see no question, and its item would never be made.
    pane.wait(lambda: pane.box() is None, "the box gone")
    (gateway.root / SID).mkdir(parents=True)
    shutil.copy(pane.record(), gateway.root / SID / pane.record().name)
    pane.ask(AGAIN)
    pane.say("And the log?")
    pane.boxed(AGAIN["question"])
    assert pinative.read_local((gateway.root,), SID)[0] == pinative.NONE
    reading, item = gateway.read()
    assert reading.state == "pending" and reading.asked.call_id != first and item is not None, reading
    assert item["ask"] == AGAIN["question"]
    second = reading.asked.call_id
    keys = gateway.tap(item, "1")
    assert keys == ["2", "1", "Enter"] and receipt(gateway.ctx)["state"] == "recorded", (keys, receipt(gateway.ctx))
    assert answered_in(pane.record(), second) == "User answered: A flat file"
    assert b"flat file" not in (gateway.root / SID / pane.record().name).read_bytes()   # the copy was never written
    runs.append({"name": "an old copy in Pi's directory", "reading": reading.state, "keys": keys,
                 "receipt": receipt(gateway.ctx)["state"], "came": answered_in(pane.record(), second),
                 "log": gateway.held_lines(caplog)})
    assert gateway.held_lines(caplog) == ["elsewhere"]               # one line a change, not one a round

    # 3. A Pi whose sessions directory is Pi's own for the session: it holds that file, and nothing changes.
    caplog.clear()
    pane, gateway = live("standard", f"root/{SID}")
    pane.say("Ask me which store.")
    pane.boxed(ASK["question"])
    looked, failed = run(piheld.look(gateway.ctx, [gateway.session]))
    assert failed is None and len(looked[SID][1]) == 1 and os.path.samefile(looked[SID][1][0], pane.record())
    reading, item = gateway.read()
    assert reading.state == "pending" and item is not None
    assert reading == pinative.read_local((gateway.root,), SID)[0] and gateway.held_lines(caplog) == []
    keys = gateway.tap(item, "3")
    assert keys == ["3", "Enter"] and receipt(gateway.ctx)["state"] == "recorded"
    runs.append({"name": "the record in Pi's own directory", "reading": reading.state, "keys": keys,
                 "receipt": receipt(gateway.ctx)["state"], "log": gateway.held_lines(caplog)})

    out = os.environ.get("AGENT_INBOX_HELD_LIVE_OUT")
    if out:
        Path(out).write_text(json.dumps({"runs": runs}, indent=1, ensure_ascii=True) + "\n")
