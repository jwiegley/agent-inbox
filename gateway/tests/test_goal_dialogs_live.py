"""The gateway's own reader and executor against a REAL Pi with the real pi-goal-x, for its questionnaire and its
task list confirmation (C8.29; CC-159): under the scripted provider of `fixtures/goal_state_faux.ts`, in a tmux
session on a server of the test's own, with made-up questions and tasks. No model, no network, no session of the
fleet. The dialogs are the real ones; the reader that makes each item, the signed answer, the native executor and
`executors.nativegoalask` are the gateway's own, unpatched and at their real pace.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_GOAL_LIVE is 1 and `pi`, tmux and
pi-goal-x's extension are found. The extension is the one that the running system installs (CC-171;
`tests.goalpanes.live_extension`): the store holds many builds of one version of pi-goal-x, nix-config's patches change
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

from agent_inbox.executors import nativegoalask, tasksbox
from agent_inbox.readers.goaldialogs import PAGE_CALL, QUEST_CALL, TASKS_CALL
from agent_inbox.shape import goalask
from agent_inbox.store import get_item, open_items
from tests.goalpanes import MANY, ONE, TASKS, THIRTY, TWO, live_extension
from tests.helpers import run
from tests.livebuilds import pi_agent_dir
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
    ext = live_extension()
    if not faux or not ext or not Path(ext).is_file():
        pytest.skip("pi-ai's scripted provider or pi-goal-x's extension not found")
    return pi, faux[0], ext


class Pane:
    """One real Pi in a tmux session on a server of the test's own; `say` and `key` are the test's own hand."""

    def __init__(self, base: Path, tmux_dir: str, found: tuple, *, extra_env: dict[str, str] | None = None,
                 warden: dict | None = None, more: tuple[str, ...] = ()):
        self.base, self.root, self.env = base, base / "root", {**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""}
        pi, faux, ext = found
        for made in ("home", "tmp", "agent", "proj", f"root/{SID}"):
            (base / made).mkdir(parents=True)
        if warden:
            config = base / "agent/pi-warden/config.json"
            config.parent.mkdir()
            config.write_text(json.dumps(warden))
        self.script = base / "script.json"
        self.arm()
        subprocess.run(["git", "init", "-q", str(base / "proj")], check=True,
                       env={"PATH": os.environ["PATH"], "HOME": str(base / "home")})
        keep = {"PATH": os.environ["PATH"], "HOME": str(base / "home"), "TMPDIR": str(base / "tmp"),
                "PI_CODING_AGENT_DIR": pi_agent_dir(base / "agent"),
                "TERM": "xterm-256color", "LANG": "en_US.UTF-8",
                "FAUX_SCRIPT": str(self.script), "FAUX_LOG": str(base / "faux.log"), "PI_AI_FAUX": faux, **(extra_env or {})}
        argv = ["env", "-i", *(f"{name}={value}" for name, value in keep.items()), pi, "--offline", "--no-approve",
                "--no-context-files", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-mcp", "-e", ext,
                *(word for one in more for word in ("-e", one)),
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


def keys_of(steps: list[dict]) -> list[str]:
    return [step["key"] for step in steps if step["does"] == "key"]


def looked_before_each_enter(steps: list[dict]) -> bool:
    """Whether the gateway's command before each of its Enters was a look that it got."""
    return all(steps[at - 1]["does"] == "look" and steps[at - 1]["screen"] for at, step in enumerate(steps)
               if step["does"] == "key" and step["key"] == "Enter")


class Asks(Gateway):
    hand = None  # the test's own hand: called with each command of the gateway's once it has run

    async def ran(self, argv, **more):
        result = await super().ran(argv, **more)
        if self.hand is not None:
            self.hand(self.seen[-1])
        return result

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

        # The task list, which the installed build reviews a page at a time (CC-171), as ONE item wherever the
        # record says the goal's own tasks (CC-176), which it does of a goal just made: Keep from its first page
        # by Down and Enter; then, proposed again, one Confirm that turns its three pages; then, over the goal's
        # own tasks with their progress, one Confirm that turns eighteen; then a walk that the test's own hand
        # crosses, which stops with no further key and closes the review's item; and from that page on a page
        # at a time, no walk beginning at a later page than the first (the review of CC-176): `Next page` on
        # the third page's own item, and `Keep current tasks` on the fourth's.
        pane.arm(("set_goal_tasks", {"tasks": TASKS}),
                 ("set_goal_tasks", {"tasks": TASKS, "change_summary": "First plan"}),
                 ("update_goal_task", {"task_id": "t1", "status": "start"}),
                 ("update_goal_task", {"task_id": "t1", "status": "complete", "evidence": "written"}),
                 ("set_goal_tasks", {"tasks": THIRTY, "change_summary": "A long plan"}),
                 ("set_goal_tasks", {"tasks": TWO}), then=PAUSED)
        pane.say("/goal-direct Tidy the fixture notes into one page")
        item = gateway.item(TASKS_CALL)
        assert goalask.is_tasks(item) and item["risk"] == {"level": "risky", "rule": goalask.TASKS_RULE,
                                                           "context_word": None}
        assert [one["label"] for one in item["options"]] == list(tasksbox.ROWS)
        assert item["context"] == (
            "```text\nCurrent completion gate: disabled\n\nProposed completion gate: disabled\n"
            '- "t1": "Write the index page"\n- "t2": "Run the fixture\'s checks"\n  - "t2a": "Check the links"\n```\n\n'
            + goalask.TURNS.format(pages="3 pages"))
        steps = gateway.tap(item, "2")
        assert keys_of(steps) == ["Down", "Enter"]
        assert receipt(ctx)["state"] == "recorded" and pane.results("set_goal_tasks")[-1] == "Task list kept unchanged."

        first = gateway.item(TASKS_CALL)
        assert first["id"] != item["id"] and first["context"].startswith("First plan\n\n```text\nCurrent completion ")
        steps = gateway.tap(first, "1")
        assert keys_of(steps) == ["Enter"] * 3 and looked_before_each_enter(steps)
        assert receipt(ctx)["state"] == "recorded" and get_item(ctx.db, first["id"])["state"] == "answered"
        assert pane.results("set_goal_tasks")[-1].startswith("Task list set and confirmed. 3 tasks.")
        told = {"three_pages_ms": steps[-1]["ms"]}

        long = gateway.item(TASKS_CALL, within=60.0)
        assert long["id"] != first["id"] and goalask.TURNS.format(pages="18 pages") in long["context"]
        assert long["context"].startswith(
            'A long plan\n\n```text\nCurrent completion gate: disabled\n- "t1": "Write the index page" [complete] '
            'evidence: "written"\n- "t2": "Run the fixture\'s checks" [pending]\n  - "t2a": "Check the links" [pending]\n\n'
            'Proposed completion gate: disabled\n- "t1": "Made-up step 1 of the fixture\'s plan"\n')
        began = time.monotonic()
        steps = gateway.tap(long, "1")
        told["eighteen_pages_s"] = round(time.monotonic() - began, 2)
        enters = [step["ms"] for step in steps if step["does"] == "key"]
        told["eighteen_pages_enter_to_enter_ms"] = [after - before for before, after in zip(enters, enters[1:])]
        assert keys_of(steps) == ["Enter"] * 18 and looked_before_each_enter(steps)
        assert receipt(ctx)["state"] == "recorded" and get_item(ctx.db, long["id"])["state"] == "answered"
        assert pane.results("set_goal_tasks")[-1].startswith("Task list set and confirmed. 30 tasks.")
        assert told["eighteen_pages_s"] < nativegoalask.WALK_MOST_S

        crossed = gateway.item(TASKS_CALL, within=60.0)
        pages = int(crossed["context"].rsplit("This review has ", 1)[1].split(" ")[0])
        assert crossed["id"] != long["id"] and pages >= 5
        told["crossed_pages"] = pages
        assert '- "t30": "Made-up step 30 of the fixture\'s plan" [pending]\n\nProposed completion gate: disabled\n' \
            in crossed["context"]
        done = len(pane.results("set_goal_tasks"))

        def hand(step):
            """The test's own hand, after the walk's second Enter: Down, once the third page stands."""
            if step["does"] == "key" and keys_of(gateway.seen) == ["Enter"] * 2 and not hand.done:
                hand.done = True
                pane.wait(lambda: any(f"({3}/{pages})" in line for line in pane.screen()), "the third page")
                pane.tmux("send-keys", "-t", f"={NAME}:", "Down")
                pane.wait(lambda: any("\u25b8 Keep current tasks" in line for line in pane.screen()),
                          "the pointer moved")
        hand.done = False
        gateway.hand = hand
        steps = gateway.tap(crossed, "1")
        gateway.hand = None
        assert hand.done and keys_of(steps) == ["Enter"] * 2                       # and no key after his
        assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "review_stopped")
        assert receipt(ctx)["text"] == (f"Stopped at page 3 of {pages}: nothing was confirmed. Go on a page at a "
                                        "time, or finish at the terminal")
        assert len(pane.results("set_goal_tasks")) == done and any(f"(3/{pages})" in line for line in pane.screen())
        closed = get_item(ctx.db, crossed["id"])                                  # in that one step, and for good
        assert (closed["state"], closed["stream"]) == ("resolved_elsewhere", None)
        assert closed["reason"]["code"] == "superseded"
        assert open_items(ctx.db) == []
        third = gateway.item(PAGE_CALL)                                           # the page that stands, as it stands
        assert third["native"]["tool_use_id"].startswith(f"{PAGE_CALL}3#")
        assert [one["label"] for one in third["options"]] == ["Next page", "Keep current tasks"]
        assert f"Page 3 of {pages}:" in third["context"] and [one["id"] for one in open_items(ctx.db)] == [third["id"]]
        steps = gateway.tap(third, "1")                                           # the pointer is where his Down left
        assert keys_of(steps) == ["Up", "Enter"] and looked_before_each_enter(steps)
        assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
        fourth = gateway.item(f"{PAGE_CALL}4#")                                   # a page too: no walk from there
        assert [one["id"] for one in open_items(ctx.db)] == [fourth["id"]]
        assert [one["label"] for one in fourth["options"]] == ["Next page", "Keep current tasks"]
        assert get_item(ctx.db, crossed["id"])["state"] == "resolved_elsewhere"
        steps = gateway.tap(fourth, "2")
        assert keys_of(steps) == ["Down", "Enter"] and receipt(ctx)["state"] == "recorded"
        assert pane.results("set_goal_tasks")[-1] == "Task list kept unchanged."
        print("\nCC-176 measured: " + json.dumps(told))
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
