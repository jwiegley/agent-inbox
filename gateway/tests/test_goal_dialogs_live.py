"""The gateway's own reader and executor against a REAL Pi with the real pi-goal-x, for its questionnaire and its
task list confirmation (C8.29; CC-159): under the scripted provider of `fixtures/goal_state_faux.ts`, in a tmux
session on a server of the test's own, with made-up questions and tasks. No model, no network, no session of the
fleet. The dialogs are the real ones; the reader that makes each item, the signed answer, the native executor and
`executors.nativegoalask` are the gateway's own, unpatched and at their real pace.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_GOAL_LIVE is 1 and `pi`, tmux and
pi-goal-x's extension are found. The extension is the one that the running system installs (CC-171;
`tests.goalpanes.installed`): the store holds many builds of one version of pi-goal-x, nix-config's patches change
what a build draws, and until 2026-12-08 this took the first of them by name, which was none that any session
ran. AGENT_INBOX_GOAL_LIVE_EXT names another extension's `goal.ts`, for a run against a build that is not
installed."""
import glob
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import pytest

from agent_inbox.executors import tasksbox
from agent_inbox.readers.goaldialogs import PAGE_CALL, QUEST_CALL
from agent_inbox.shape import goalask
from agent_inbox.store import get_item, open_items
from tests.goalpanes import MANY, ONE, SYSTEM, TASKS, installed
from tests.helpers import run
from tests.test_goal_live import NAME, Gateway
from tests.test_native_answer import receipt
from tests.test_piasks import SID

pytestmark = pytest.mark.hera
FIXTURES = Path(__file__).parent / "fixtures"
PAUSED = {"call": {"name": "update_goal", "args": {"status": "paused", "reason": "The script is out of steps."}}}


def parts():
    if os.environ.get("AGENT_INBOX_GOAL_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_GOAL_LIVE=1")
    pi = shutil.which("pi")
    if pi is None or shutil.which("tmux") is None:
        pytest.skip("pi or tmux absent")
    agent = Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent"
    faux = glob.glob(str(agent / "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))
    ext = os.environ.get("AGENT_INBOX_GOAL_LIVE_EXT")
    if not ext and shutil.which("nix-store") is not None:
        listed = subprocess.run(["nix-store", "-q", "--requisites", SYSTEM], capture_output=True, text=True,
                                timeout=120)
        assert listed.returncode == 0, f"the closure of {SYSTEM} could not be listed: {listed.stderr[:200]}"
        ext = installed(listed.stdout)
    if not faux or not ext or not Path(ext).is_file():
        pytest.skip("pi-ai's scripted provider or pi-goal-x's extension not found")
    return pi, faux[0], ext


class Pane:
    """One real Pi in a tmux session on a server of the test's own; `say` and `key` are the test's own hand."""

    def __init__(self, base: Path, tmux_dir: str, found: tuple):
        self.base, self.root, self.env = base, base / "root", {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
        pi, faux, ext = found
        for made in ("home", "tmp", "agent", "proj", f"root/{SID}"):
            (base / made).mkdir(parents=True)
        self.script = base / "script.json"
        self.arm()
        subprocess.run(["git", "init", "-q", str(base / "proj")], check=True,
                       env={"PATH": os.environ["PATH"], "HOME": str(base / "home")})
        keep = {"PATH": os.environ["PATH"], "HOME": str(base / "home"), "TMPDIR": str(base / "tmp"),
                "PI_CODING_AGENT_DIR": str(base / "agent"), "TERM": "xterm-256color", "LANG": "en_US.UTF-8",
                "FAUX_SCRIPT": str(self.script), "FAUX_LOG": str(base / "faux.log"), "PI_AI_FAUX": faux}
        argv = ["env", "-i", *(f"{name}={value}" for name, value in keep.items()), pi, "--offline", "--no-approve",
                "--no-context-files", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-mcp", "-e", ext,
                "-e", str(FIXTURES / "goal_state_faux.ts"), "--provider", "faux", "--model", "faux-1", "--session-dir",
                str(self.root / SID)]
        self.tmux("new-session", "-d", "-s", NAME, "-x", "120", "-y", "50", "-c", str(base / "proj"), *argv)
        self.wait(lambda: any("faux-1" in line for line in self.screen()), "Pi's own foot")

    def tmux(self, *args: str) -> str:
        return subprocess.run(["tmux", "-u", *args], env=self.env, check=True, capture_output=True, text=True,
                              timeout=20).stdout

    def screen(self) -> list[str]:
        return [line.rstrip() for line in self.tmux("capture-pane", "-p", "-t", f"={NAME}:").split("\n")[:-1]]

    def wait(self, done, what: str, within: float = 40.0) -> None:
        end = time.monotonic() + within
        while not done():
            assert time.monotonic() < end, f"not seen within {within:g} s: {what}\n" + "\n".join(self.screen()[-30:])
            time.sleep(0.2)

    def arm(self, *calls: tuple, then: dict | None = None) -> None:
        queue = [{"call": {"name": name, "args": args}} for name, args in calls]
        self.script.write_text(json.dumps({"queue": queue, "then": then or {"say": "Noted."}}))
        Path(str(self.script) + ".n").unlink(missing_ok=True)

    def say(self, text: str) -> None:
        self.tmux("send-keys", "-t", f"={NAME}:", "-l", text)
        time.sleep(0.6)
        self.tmux("send-keys", "-t", f"={NAME}:", "Enter")

    def results(self, tool: str) -> list[str]:
        (record,) = (self.root / SID).glob("*.jsonl")
        found = [json.loads(line).get("message") or {} for line in record.read_text().splitlines()]
        return [one["content"][0]["text"] for one in found if one.get("role") == "toolResult"
                and one.get("toolName") == tool]


class Asks(Gateway):
    def item(self, head: str, within: float = 30.0) -> dict:
        """The reader's rounds and the engine's ticks until the item of a question whose id begins `head` is open."""
        end = time.monotonic() + within
        while True:
            self.who, self.began = "reader", time.monotonic()
            run(self.ctx.pinative.refresh_local())
            run(self.ctx.engine.tick())
            found = [item for item in open_items(self.ctx.db) if item["native"].get("tool_use_id", "").startswith(head)]
            if found:
                return found[0]
            assert time.monotonic() < end, (head, self.ctx.pinative.readings().get(SID))
            time.sleep(0.5)


def test_the_real_dialogs_are_read_and_answered_by_down_up_and_enter_alone(tmp_path):
    found = parts()
    tmux_dir = tempfile.mkdtemp(prefix="agq-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    try:
        gateway = Asks(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx

        # One question: the third option, by Down and Enter, and the tool's own result records it.
        pane.arm(("goal_questionnaire", {"questions": [ONE]}), ("goal_questionnaire", {"questions": MANY}))
        pane.say("/goal Tidy the fixture notes into one page")
        item = gateway.item(QUEST_CALL)
        assert goalask.is_quest(item) and item["ask"] == ONE["question"]
        assert [one["label"] for one in item["options"]] == ONE["options"]
        steps = gateway.tap(item, "3")
        assert [step["key"] for step in steps if step["does"] == "key"] == ["Down", "Enter"]
        assert receipt(ctx)["state"] == "recorded"
        assert pane.results("goal_questionnaire")[-1].endswith("**A:** Both stores")

        # Several: the first tab's second option; the second is his own words, typed by the test's hand; the
        # third; and the review, which the gateway submits by itself.
        first = gateway.item(QUEST_CALL)
        assert first["ask"] == MANY[0]["question"] and first["context"] == "Question 1 of 3"
        steps = gateway.tap(first, "2")
        assert [step["key"] for step in steps if step["does"] == "key"] == ["Down", "Enter"]
        assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
        pane.wait(lambda: any("Your answer:" in line for line in pane.screen()), "the second question's editor")
        run(ctx.pinative.refresh_local())
        assert ctx.pinative.readings()[SID][0].cause == "screen-unfit"            # no item: his own words
        pane.tmux("send-keys", "-t", f"={NAME}:", "-l", "Fixture notes")
        time.sleep(0.6)
        pane.tmux("send-keys", "-t", f"={NAME}:", "Enter")
        third = gateway.item(QUEST_CALL)
        assert third["ask"] == MANY[2]["question"] and third["id"].endswith("#3") is False
        steps = gateway.tap(third, "2")
        assert [step["key"] for step in steps if step["does"] == "key"] == ["Down", "Enter"]
        assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
        pane.arm()
        del gateway.seen[:]
        gateway.who = "own-submit"
        end = time.monotonic() + 30

        async def submitted():
            import asyncio
            while len(pane.results("goal_questionnaire")) < 2 and time.monotonic() < end:
                await ctx.pinative.refresh_local()
                await ctx.engine.tick()
                await asyncio.sleep(0.5)
                await asyncio.gather(*list(ctx.ha_tasks.values()), return_exceptions=True)
        run(submitted())
        said = pane.results("goal_questionnaire")[-1]
        assert [step["key"] for step in gateway.seen if step["does"] == "key"] == ["Enter"]
        assert all(f"**A:** {answer}" in said for answer in ("The archive store", "Fixture notes", "Remove them"))
        assert [item["id"] for item in open_items(ctx.db)] == []
        pane.say("/goal-cancel")
        time.sleep(2)

        # The task list, which the installed build reviews a page at a time (CC-171): Keep on its first page by
        # Down and Enter; and then, proposed again, every page turned by Enter alone, a page an item and an
        # answer of its own, and the last confirmed.
        pane.arm(("set_goal_tasks", {"tasks": TASKS}), ("set_goal_tasks", {"tasks": TASKS}), then=PAUSED)
        pane.say("/goal-direct Tidy the fixture notes into one page")
        item = gateway.item(f"{PAGE_CALL}1#")
        assert goalask.is_tasks(item) and item["risk"]["rule"] == goalask.TASKS_RULE
        assert [one["label"] for one in item["options"]] == [tasksbox.NEXT, tasksbox.ROWS[1]]
        assert "Page 1 of 3:\nCurrent completion gate: disab\nled\n\nProposed completion gate: disa" in item["context"]
        assert item["context"].endswith('Proposed tasks:\n- "t1": "Write the index page"\n- "t2": "Run the fixture\'s '
                                        'checks"\n  - "t2a": "Check the links"')
        steps = gateway.tap(item, "2")
        assert [step["key"] for step in steps if step["does"] == "key"] == ["Down", "Enter"]
        assert receipt(ctx)["state"] == "recorded" and pane.results("set_goal_tasks")[-1] == "Task list kept unchanged."
        turned = []
        for page in (1, 2, 3):
            again = gateway.item(f"{PAGE_CALL}{page}#")
            assert again["id"] != item["id"] and again["id"] not in turned and f"Page {page} of 3:" in again["context"]
            assert again["options"][0]["label"] == (tasksbox.ROWS[0] if page == 3 else tasksbox.NEXT)
            steps = gateway.tap(again, "1")
            assert [step["key"] for step in steps if step["does"] == "key"] == ["Enter"]
            assert (receipt(ctx)["state"], receipt(ctx)["code"]) == (
                ("recorded", None) if page == 3 else ("sent", "dialog_closed"))
            assert get_item(ctx.db, again["id"])["state"] == "answered"
            turned.append(again["id"])
            assert len(pane.results("set_goal_tasks")) == (2 if page == 3 else 1)   # no page's turning decides it
        assert pane.results("set_goal_tasks")[-1].startswith("Task list set and confirmed. 3 tasks.")
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
