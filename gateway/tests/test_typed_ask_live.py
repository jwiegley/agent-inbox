"""A question with no options, answered by John's own words, against a REAL Pi with the real pi-ask-user (the
contracts' C8.19; CC-166): under the scripted provider of `fixtures/goal_state_faux.ts`, in a tmux session on a
server of the test's own, with made-up questions. No model, no network, no session of the fleet. The form is Pi's
own; the reader that makes the item, the signed Reply, the hold, the native executor and `executors.nativetext`
are the gateway's own, unpatched and at their real pace.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_ASK_LIVE is 1 and `pi`, tmux and
pi-ask-user's extension are found (AGENT_INBOX_ASK_LIVE_EXT names the extension's `index.ts`; else the store's
0.17.2). With AGENT_INBOX_ASK_LIVE_OUT it writes what each run did there, by counts and codes."""
import glob
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

import pytest

from agent_inbox.executors import pibox
from agent_inbox.readers.run import run_text
from agent_inbox.store import get_item, open_items
from tests.helpers import run
from tests.test_goal_dialogs_live import Pane
from tests.test_goal_live import NAME, Gateway
from tests.test_native_answer import given_back, receipt
from tests.test_piasks import SID
from tests.test_typed_answer import records, reply

pytestmark = pytest.mark.hera
PLAIN = {"question": "What shall the fixture's index page be called?", "context": "The notes are three made-up pages."}
CLOSED = {"question": "And who signs the fixture's notes?", "allowFreeform": False}
NARROW = {"question": "Where shall the fixture's notes be kept, once they are signed?",
          "context": "First line of a made-up context.\n\nSecond paragraph of it, which says nothing of any use."}
TALL = {"question": "Is there anything to add to the fixture?",
        "context": "\n\n".join(f"Paragraph {n} of a made-up context, which says nothing at all." for n in range(1, 12))}
SHORT = "Call it the fixture's index; $HOME and `x` are no words of mine"
LONG = ("Call it the index of the fixture's notes, and put under it one line for each page that says what the page "
        "is for, who keeps it, and when it was last read through; nothing else belongs on it at all, ever.")


def parts():
    if os.environ.get("AGENT_INBOX_ASK_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_ASK_LIVE=1")
    pi = shutil.which("pi")
    if pi is None or shutil.which("tmux") is None:
        pytest.skip("pi or tmux absent")
    agent = Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent"
    faux = glob.glob(str(agent / "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))
    ext = os.environ.get("AGENT_INBOX_ASK_LIVE_EXT") or next(iter(sorted(glob.glob(
        "/nix/store/*-pi-ask-user-0.17.2/share/pi-packages/pi-ask-user/index.ts"))), None)
    if not faux or ext is None or not Path(ext).is_file():
        pytest.skip("pi-ai's scripted provider or pi-ask-user's extension not found")
    return pi, faux[0], ext


class Typist(Gateway):
    """`Gateway`, whose commands may type: a literal text, Backspaces, and Enter, and no other key."""

    async def ran(self, argv, *, timeout, env=None):
        assert argv[:2] == ["tmux", "-u"] and env is not None and env["TMUX"] == ""
        result = await run_text(argv, timeout=timeout, env=env)
        step = {"by": self.who, "ms": round((time.monotonic() - self.began) * 1000)}
        if argv[2] == "display-message":
            step.update(does="look", screen=None if result.text is None else result.text.split("\n")[:-1])
        elif argv[2:4] == ["send-keys", "-l"]:
            step.update(does="type", text=argv[-1])
        else:
            assert argv[2] == "send-keys" and set(argv[5:]) <= {"BSpace"} or argv[5:] == ["Enter"], argv
            step.update(does="key", key=argv[-1], count=len(argv) - 5)
        self.seen.append(step)
        return result

    def item(self, but: tuple = (), within: float = 30.0) -> dict:
        """The reader's rounds and the engine's ticks until a call's item is open that is none of `but`."""
        end = time.monotonic() + within
        while True:
            self.who, self.began = "reader", time.monotonic()
            run(self.ctx.pinative.refresh_local())
            run(self.ctx.engine.tick())
            found = [item for item in open_items(self.ctx.db)
                     if item["id"] not in but and item["native"]["tool_use_id"]]
            if found:
                return found[0]
            assert time.monotonic() < end, self.ctx.pinative.readings().get(SID)
            time.sleep(0.5)

    def reply(self, item: dict, text: str) -> list[dict]:
        """John's Reply of `text`, through the signed API; the commands that the gateway ran for it."""
        del self.seen[:]
        self.ctx.clock.t += 120                                      # the API's own bound on a device's answers
        self.who, self.began = "executor", time.monotonic()
        status, _ = reply(self.ctx, text, item["id"])
        assert status == 202
        return list(self.seen)


def did(steps):
    return [step["text"] if step["does"] == "type" else (step["key"], step["count"]) for step in steps
            if step["does"] != "look"]


def test_the_real_form_takes_johns_words_typed_seen_and_entered(tmp_path):
    found = parts()
    tmux_dir = tempfile.mkdtemp(prefix="aga-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    told = []

    def note(name, item, steps, **more):
        stored = get_item(gateway.ctx.db, item["id"])
        told.append({"run": name, "options": len(item["options"]), "reply": item["escapes"]["reply"],
                     "needs_pane": item["marks"]["needs_pane"], "looks": sum(step["does"] == "look" for step in steps),
                     "typed": [len(step["text"]) for step in steps if step["does"] == "type"],
                     "keys": [(step["key"], step["count"]) for step in steps if step["does"] == "key"],
                     "ms": steps[-1]["ms"] if steps else 0,
                     "receipt": [receipt(gateway.ctx)[key] for key in ("state", "code")],
                     "item": [stored["state"], (stored["reason"] or {}).get("code")],
                     "audit": [(one["status"], one.get("typed"), one.get("erased"))
                               for one in records(gateway.ctx)][-1],
                     **more})

    def form():
        return pibox.read_input(pane.screen())

    try:
        gateway = Typist(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        pane.arm(("ask_user", PLAIN), ("ask_user", CLOSED), ("ask_user", NARROW), ("ask_user", TALL))
        pane.say("Ask me the scripted questions.")

        # A question and a context, no options: one text, typed at once, seen, entered; the record has it whole.
        first = gateway.item()
        assert (first["ask"], first["context"], first["options"]) == (PLAIN["question"], PLAIN["context"], [])
        assert first["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
        assert first["marks"]["needs_pane"] is None and form().width == 120
        steps = gateway.reply(first, SHORT)
        assert did(steps) == [SHORT, ("Enter", 1)] and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user")[-1] == f"User answered: {SHORT}"
        assert get_item(ctx.db, first["id"])["reason"]["code"] == "answered_text"
        note("a text that the line shows whole, at 120 columns", first, steps)

        # No options and allowFreeform false: the same form. A text longer than the line, in parts of 58 at most.
        second = gateway.item((first["id"],))
        assert second["options"] == [] and second["escapes"]["reply"]["enabled"] is True
        steps = gateway.reply(second, LONG)
        typed = [step["text"] for step in steps if step["does"] == "type"]
        assert len(typed) > 1 and "".join(typed) == LONG and max(map(len, typed)) == 58
        assert did(steps)[-1] == ("Enter", 1) and receipt(ctx)["state"] == "recorded"
        assert pane.results("ask_user")[-1] == f"User answered: {LONG}"
        note("a text longer than the line, at 120 columns", second, steps)

        # At 80 columns. Words that stand in the line already: no key. Then the same long text, in parts of 38.
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "80", "-y", "30")
        third = gateway.item((first["id"], second["id"]))
        pane.wait(lambda: form() is not None and form().width == 80, "the form at 80 columns")
        pane.tmux("send-keys", "-t", f"={NAME}:", "-l", "left here")
        pane.wait(lambda: form() is not None and form().text == "left here", "the hand's own words in the line")
        steps = gateway.reply(third, SHORT)
        assert did(steps) == [] and receipt(ctx)["code"] == "typed_into" and form().text == "left here"
        note("a line that holds words already", third, steps)
        pane.tmux("send-keys", "-t", f"={NAME}:", *["BSpace"] * len("left here"))
        pane.wait(lambda: form() is not None and form().text == "", "the line empty again")
        steps = gateway.reply(given_back(ctx, third), LONG)        # the kept answer's question, open again
        typed = [step["text"] for step in steps if step["does"] == "type"]
        assert "".join(typed) == LONG and max(map(len, typed)) == 38 and did(steps)[-1] == ("Enter", 1)
        assert receipt(ctx)["state"] == "recorded" and pane.results("ask_user")[-1] == f"User answered: {LONG}"
        note("a text longer than the line, at 80 columns", third, steps)

        # A form taller than its pane: not read, and no key.
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", "80", "-y", "14")
        fourth = gateway.item((first["id"], second["id"], third["id"]))
        time.sleep(2)
        assert form() is None
        steps = gateway.reply(fourth, SHORT)
        assert did(steps) == [] and receipt(ctx)["code"] == "no_box"
        note("a form taller than its pane", fourth, steps)
        assert len(pane.results("ask_user")) == 3
        pane.tmux("send-keys", "-t", f"={NAME}:", "Escape")           # the test's own hand: the question cancelled
        pane.wait(lambda: len(pane.results("ask_user")) == 4, "the fourth call's result")
        assert pane.results("ask_user")[-1] == "User cancelled the question"
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
        out = os.environ.get("AGENT_INBOX_ASK_LIVE_OUT")
        if out:
            Path(out).write_text(json.dumps(told, indent=1) + "\n")
