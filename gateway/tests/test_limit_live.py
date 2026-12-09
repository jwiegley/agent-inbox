"""The gateway's own executor against a REAL Claude Code (the contracts' C8.24; the coordinator's condition of
2026-12-04): a real `claude` in a tmux session on a server of the test's own, in a scratch folder, with its real
rate-limit options menu open in its pane. The menu is opened by the program's own local command,
`/rate-limit-options`, which opens it with no limit hit and sends no prompt to a model: nothing else is ever typed
at the program's prompt. The scratch session is at no limit, so the transcript that witnesses one is the test's
own, made up (`tests.limitmenus`): the dialog is the real one; the reader that makes its item, the signed answer,
the hold, the native executor and `executors.nativelimit` are the gateway's own, unpatched and at their real pace;
and what each run typed and what each look read is kept as a transcript.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_LIMIT_LIVE is 1, `claude` and
tmux are found, and AGENT_INBOX_LIMIT_LIVE_DIR names a scratch folder that the program trusts already (the test
answers no dialog but the menu). The program runs under the caller's own configuration and login. With
AGENT_INBOX_LIMIT_LIVE_OUT it writes the transcript there: `fixtures/limit_menu_live.json` is the one of
2026-12-04, which `test_limit_live_transcript.py` holds every run of the suite. No screen is kept in it, only what
the gateway's own reader of the menu read from each: the program draws the account's own lines above its prompt."""
import dataclasses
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
from agent_inbox.executors import limitbox, native
from agent_inbox.executors.limitbox import Box
from agent_inbox.readers.claudenative import LimitAsked
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.run import run_text
from agent_inbox.shape.limitmenu import aside, typed
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, make_ctx, run
from tests.limitmenus import CALL, STOP, session_of
from tests.test_claudenative import SID, asst, prompt, text
from tests.test_claudenative import write as write_file
from tests.test_limit_witness import ledger, limit
from tests.test_native_answer import Catalog, answer, receipt, records

pytestmark = pytest.mark.hera
NAME = "agentdeck_limit-live_1a2b3c4d"  # the tmux session, named as agent-deck names one
COMMAND = "/rate-limit-options"  # the program's own local command: the one line that the test's hand types
COMPOSER = "\u276f"  # Claude Code's prompt, at the start of its line
# What a session started from inside another Claude Code session must not inherit.
NESTED = ("TMUX", "TMUX_PANE", "CLAUDECODE", "CLAUDE_PID", "CLAUDE_SESSION_ID", "CLAUDE_CODE_SESSION_ID",
          "CLAUDE_CODE_CHILD_SESSION", "CLAUDE_CODE_BRIDGE_SESSION_ID", "CLAUDE_CODE_MESSAGING_SOCKET",
          "CLAUDE_CODE_MESSAGING_TOKEN", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ATTENDED",
          "CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS")


def parts():
    """Where the real things are: `claude`, and the scratch folder that it trusts; or a skip."""
    if os.environ.get("AGENT_INBOX_LIMIT_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_LIMIT_LIVE=1")
    claude, work = shutil.which("claude"), os.environ.get("AGENT_INBOX_LIMIT_LIVE_DIR")
    if claude is None or shutil.which("tmux") is None:
        pytest.skip("claude or tmux absent")
    if not work or not Path(work).is_dir():
        pytest.skip("AGENT_INBOX_LIMIT_LIVE_DIR names no scratch folder")
    return claude, work


def kept(number: int, label: str) -> str:
    """A row's label as the transcript keeps it: its own where it is one that a tap takes; else only that it is
    none, since such a row can say something of the account that the program runs under."""
    return label if typed(label) else f"(row {number}: none that a tap takes; its words are left out)"


def read_of(screen: list[str]):
    """What the gateway's reader of the menu reads from a screen, as the transcript keeps it: None for no menu,
    the cause for one that is not whole, else its title, its rows (`kept`) and its pointer."""
    box = limitbox.read(screen)
    if not isinstance(box, Box):
        return box
    return [box.title, [kept(number, label) for number, label in enumerate(box.rows, 1)], box.pointer]


class Pane:
    """One real Claude Code in a tmux session on a server of the test's own. `open_menu` and `key` are the test's
    own hand, which sets a run up as John would at the terminal; the gateway reaches the same pane by its own
    commands."""

    def __init__(self, tmux_dir: str, found: tuple, *, cols: int = 108, rows: int = 44):
        claude, work = found
        kept = {name: value for name, value in os.environ.items() if name not in NESTED}
        self.env = {**kept, "TMUX_TMPDIR": tmux_dir, "TMUX": "", "DISABLE_AUTOUPDATER": "1"}
        self.tmux("new-session", "-d", "-s", NAME, "-x", str(cols), "-y", str(rows), "-c", work, claude)
        self.wait(self.at_prompt, "Claude Code's own prompt, and no dialog (is the folder trusted?)", within=90.0)

    def tmux(self, *args: str) -> str:
        return subprocess.run(["tmux", *args], env=self.env, check=True, capture_output=True, text=True,
                              timeout=20).stdout

    def screen(self) -> list[str]:
        return [line.rstrip() for line in self.tmux("capture-pane", "-p", "-t", f"={NAME}:").split("\n")[:-1]]

    def at_prompt(self) -> bool:
        screen = self.screen()
        return any(line.startswith(COMPOSER) for line in screen) and not any("Enter to confirm" in line
                                                                              for line in screen)

    def wait(self, done, what: str, within: float = 30.0) -> None:
        end = time.monotonic() + within
        while not done():
            assert time.monotonic() < end, f"not seen within {within:g} s: {what}"
            time.sleep(0.3)

    def box(self):
        return limitbox.read(self.screen())

    def open_menu(self) -> Box:
        """Type the program's own command at its prompt and submit it; the menu whole, as the reader reads it."""
        assert self.at_prompt()                                      # nothing is typed anywhere else
        self.tmux("send-keys", "-t", f"={NAME}:", "-l", COMMAND)
        self.wait(lambda: any(line.startswith(COMPOSER) and COMMAND in line for line in self.screen()),
                  "the command in the prompt")
        time.sleep(0.5)
        self.tmux("send-keys", "-t", f"={NAME}:", "Enter")
        self.wait(lambda: isinstance(self.box(), Box), "the menu, whole")
        time.sleep(1.0)                                              # the menu takes no key for a moment after it opens
        return self.box()

    def key(self, *keys: str) -> None:
        for key in keys:
            self.tmux("send-keys", "-t", f"={NAME}:", key)
            time.sleep(0.6)


class Gateway:
    """A gateway over the pane: its reader of Claude sessions and its tmux the real ones, its catalog the pane's
    own session, whose transcript is a made-up one that ends in a limit's notice. `seen` is every tmux command
    that it ran, in order, with what its reader of the menu reads from the screen that each look gave it."""

    def __init__(self, tmp_path: Path, tmux_dir: str):
        self.seen, self.began, self.who = [], time.monotonic(), "reader"
        self.ctx = ctx = make_ctx(tmp_path / "state")
        ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=Path(tmux_dir))
        root = tmp_path / "claude"
        self.path = write_file(root, [prompt(), asst(text("Working."), stop="end_turn"), prompt("More."), limit(),
                                      ledger()])
        session = dataclasses.replace(session_of(self), tmux_session=NAME)
        ctx.catalog = Catalog(session)
        ctx.run_text = self.ran
        ctx.pinative = PiNative(ctx, roots=(), claude_roots=(root,), remote=False)
        ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)
        ctx.device = enrol(ctx)
        self.written = self.path.read_bytes()

    async def ran(self, argv, *, timeout, env=None, quiet=False):
        assert argv[:2] == ["tmux", "-u"] and env is not None and env["TMUX"] == ""
        result = await run_text(argv, timeout=timeout, env=env, quiet=quiet)   # a standing look's is a quiet one
        step = {"by": self.who, "ms": round((time.monotonic() - self.began) * 1000)}
        if argv[2] == "display-message":
            screen = None if result.text is None else result.text.split("\n")[:-1]
            unseen = "no-look" if screen is None else native.unseen(screen)
            step.update(does="look", unseen=unseen, read=None if unseen else read_of(screen[1:]))
        else:
            assert argv[2] == "send-keys" and argv[-1] in ("Down", "Up", "Enter"), argv   # and no other key, ever
            step.update(does="key", key=argv[-1])
        self.seen.append(step)
        return result

    def read(self):
        """One round of the background reader and one tick: the reading, and the item of the menu."""
        self.who, self.began = "reader", time.monotonic()
        run(self.ctx.pinative.refresh_local())
        reading = self.ctx.pinative.readings().get(SID, (None, None))[0]
        run(self.ctx.engine.tick())
        return reading, get_item(self.ctx.db, native_id(SID, CALL))

    def tap(self, item: dict, choice: str) -> tuple[int, list[dict]]:
        """John's tap of the option `choice`, through the signed API; its status, and the commands that the
        gateway ran for it."""
        del self.seen[:]
        self.ctx.clock.t += 120                                      # the API's own bound on a device's answers a minute
        self.who, self.began = "executor", time.monotonic()
        status, _ = answer(self.ctx, item, choice)
        return status, list(self.seen)


def told(gateway: Gateway, pane: Pane, name: str, about: str, hand: list[str], reading, item, status: int,
         steps: list[dict], events: list[dict]) -> dict:
    """One run as the transcript keeps it: what the test's own hand did, what the reader read, the item, the
    answer's status, every command of the gateway's with what each look read, the receipt, the item afterwards,
    the audit's records without their ids, the log's lines, and what the pane shows afterwards."""
    ctx = gateway.ctx
    stored = get_item(ctx.db, item["id"])
    return {
        "name": name, "about": about, "hand": hand, "reading": [reading.state, reading.cause],
        "item": {"kind": item["kind"], "ask": item["ask"], "risk": [item["risk"]["level"], item["risk"]["rule"]],
                 "options": [[kept(number, one["label"]), one["enabled"]]
                             for number, one in enumerate(item["options"], 1)]},
        "status": status, "gateway": steps, "keys": [step["key"] for step in steps if step["does"] == "key"],
        "receipt": {key: receipt(ctx)[key] for key in ("state", "code", "text")} if status == 202 else None,
        "item_after": [stored["state"], stored["stream"], (stored["reason"] or {}).get("code")],
        "audit": [{key: one.get(key) for key in ("op", "status", "reason", "digits", "arrows", "pointer")}
                  for one in records(ctx) if one["answer_id"] == ctx.answer_id],
        "transcript_unchanged": gateway.path.read_bytes() == gateway.written,
        "log": events, "after": {"read": read_of(pane.screen()), "at_prompt": pane.at_prompt()},
    }


def logged(caplog) -> list[dict]:
    lines = [json.loads(one.getMessage()) for one in caplog.records if one.name == "agent_inbox"]
    return [{"event": one["event"], "cause": one.get("cause")} for one in lines
            if one["event"] in ("pinative.limit_unseen", "native.stopped", "native.not_sent")]


@pytest.fixture
def live(tmp_path, caplog):
    found = parts()
    caplog.set_level(logging.INFO, logger="agent_inbox")
    tmux_dir = tempfile.mkdtemp(prefix="agl-")  # a short path: a socket's own bound
    env = {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
    try:
        yield Pane(tmux_dir, found), (lambda name: Gateway(tmp_path / name, tmux_dir))
    finally:
        subprocess.run(["tmux", "kill-server"], env=env, capture_output=True, timeout=20)   # the session ended at once
        shutil.rmtree(tmux_dir, ignore_errors=True)


def test_the_gateways_own_executor_answers_a_real_claude_codes_rate_limit_menu(live, caplog):
    pane, gateway_of = live
    runs = []

    def run_of(name, about, choice, *, before_tap=None, hand=()):
        """One run over the menu that stands open: the reader's round, the item, what the hand does before the
        tap, the tap, and its record."""
        gateway = gateway_of(name)
        reading, item = gateway.read()
        assert reading.state == "pending" and isinstance(reading.asked, LimitAsked), (name, reading)
        assert item is not None and item["stream"] == "blocking"
        caplog.clear()
        more = [] if before_tap is None else before_tap()
        status, steps = gateway.tap(item, choice)
        runs.append(told(gateway, pane, name, about, [*hand, *more], reading, item, status, steps, logged(caplog)))
        return runs[-1], gateway

    # 1. A row that the gateway does not know by its label is refused, and nothing is typed.
    box = pane.open_menu()
    assert box.title == limitbox.TITLE and box.rows[0] == STOP and box.pointer == 1, box
    typed = [f"typed: {COMMAND}"]
    if len(box.rows) > 1:
        got, _ = run_of("unknown-row", "a row whose label the gateway does not know: refused, nothing typed", "2",
                        hand=typed)
        assert got["status"] != 202 and got["gateway"] == [] and got["after"]["read"][2] == 1, got
        assert got["item"]["options"][1][1] is False

    # 2. Stop, the pointer on its row. Its one neighbour is a row that the gateway does not know, so no arrow is
    # sent: the pointer seen on the row at two looks, then Enter, and the menu seen gone.
    away = aside(box.rows, 1)
    got, _ = run_of("stop", "Stop and wait, the pointer on row 1", "1", hand=typed)
    assert got["status"] == 202 and got["keys"] == (["Enter"] if away is None else ["Down", "Up", "Enter"]), got
    assert (got["receipt"]["state"], got["receipt"]["code"]) == ("sent", "menu_closed"), got["receipt"]
    assert got["item_after"][0] == "answered" and got["after"] == {"read": None, "at_prompt": True}
    assert got["transcript_unchanged"] is True

    # 3. Stop, after a hand at the terminal left the pointer on the second row.
    pane.wait(pane.at_prompt, "the prompt again")
    box = pane.open_menu()
    if len(box.rows) > 1:
        def moved():
            pane.key("Down")
            pane.wait(lambda: isinstance(pane.box(), Box) and pane.box().pointer == 2, "the pointer on row 2")
            return ["key: Down"]
        got, _ = run_of("moved", "Stop and wait, after a hand at the terminal left the pointer on row 2", "1",
                        before_tap=moved, hand=typed)
        assert got["status"] == 202 and got["keys"] == ["Up", "Enter"], got
        assert (got["receipt"]["state"], got["receipt"]["code"]) == ("sent", "menu_closed"), got["receipt"]
        pane.wait(pane.at_prompt, "the prompt again")
        pane.open_menu()

    # 4. The menu answered at the terminal between the item's making and the tap: nothing is typed.
    def answered():
        pane.key("Enter")                                            # Stop and wait, at the terminal
        pane.wait(lambda: pane.box() is None and pane.at_prompt(), "the menu gone")
        return ["key: Enter"]
    got, gateway = run_of("answered-at-the-terminal",
                          "the menu answered at the terminal between the item's making and the tap", "1",
                          before_tap=answered, hand=typed)
    assert got["keys"] == [] and got["after"] == {"read": None, "at_prompt": True}, got
    again, item = gateway.read()                                     # and the reader's next round withdraws the item
    runs[-1]["reading_after"] = [again.state, again.cause]
    runs[-1]["item_later"] = [item["state"], item["stream"], (item["reason"] or {}).get("code")]
    assert again.state == "none" and item["state"] != "open"

    # 5. A pane made too narrow for the menu after the item was made: nothing is typed.
    pane.open_menu()

    def narrowed():
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "30", "-y", "44")
        pane.wait(lambda: pane.box() == "foot", "the menu drawn again at 30 columns, its foot on two lines")
        time.sleep(1.0)
        return ["resized the pane to 30x44"]
    got, gateway = run_of("narrowed", "the pane made 30 columns wide: the menu's rows and its foot wrap", "1",
                          before_tap=narrowed, hand=typed)
    assert got["keys"] == [] and got["item_after"][0] != "answered" and got["after"]["read"] == "foot", got
    again, item = gateway.read()                                     # and it is no menu gone: the item stays
    runs[-1]["reading_after"] = [again.state, again.cause]
    runs[-1]["item_later"] = [item["state"], item["stream"], (item["reason"] or {}).get("code")]
    assert again.state == "unknown" and item["state"] != "resolved_elsewhere"

    # 6. A pane made short after the item was made: the menu shows one row of its two under a whole frame.
    pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "108", "-y", "44")
    pane.wait(lambda: isinstance(pane.box(), Box), "the menu whole again at 108x44")
    if len(box.rows) > 1:
        def shortened():
            pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "108", "-y", "16")
            pane.wait(lambda: pane.box() == "short", "the menu drawn again in 16 lines, one row of it")
            time.sleep(1.0)
            return ["resized the pane to 108x16"]
        got, gateway = run_of("shortened", "the pane made 16 lines high: one row of two is shown, the frame whole",
                              "1", before_tap=shortened, hand=typed)
        assert got["keys"] == [] and got["item_after"][0] != "answered" and got["after"]["read"] == "short", got
        again, item = gateway.read()
        runs[-1]["reading_after"] = [again.state, again.cause]
        runs[-1]["item_later"] = [item["state"], item["stream"], (item["reason"] or {}).get("code")]
        assert again.state == "unknown" and item["state"] != "resolved_elsewhere"

    out = os.environ.get("AGENT_INBOX_LIMIT_LIVE_OUT")
    if out:
        about = ["The gateway's own executor against a real Claude Code, 2026-12-04: tests/test_limit_live.py, run by",
                 "hand with AGENT_INBOX_LIMIT_LIVE=1 on hera: Claude Code in a scratch folder, in a tmux session on a",
                 "server of the test's own, its rate-limit options menu opened by the program's own local command",
                 "/rate-limit-options with no limit hit, and no prompt sent to a model. The transcript that witnesses",
                 "a limit is the test's own, made up. Each run: what the test's own hand did at the terminal (`hand`),",
                 "the reader's reading and the item it made, the answer's status, every tmux command that the gateway",
                 "ran for the tap in order (`gateway`: a look with what the gateway's reader of the menu read from",
                 "its screen, None for no menu, a cause for one not whole, else title, rows and pointer; or a key;",
                 "`ms` from the tap), the keys alone (`keys`), the answer's receipt, the item afterwards, the",
                 "audit's records without their ids, the log's lines, and what the pane showed afterwards. No screen",
                 "is kept, the program drawing the account's own lines above its prompt, and of a row that no tap",
                 "takes only its number: the scratch menu's second row said something of the account."]
        Path(out).write_text(json.dumps({"about": about, "runs": runs}, indent=1, ensure_ascii=True) + "\n")
