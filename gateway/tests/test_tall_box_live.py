"""A question whose box is taller than its pane, answered against a REAL Pi with the real pi-ask-user (the
contracts' C8.15; CC-183): under the scripted provider of `fixtures/goal_state_faux.ts`, in a tmux session on a
server of the test's own, at 80 columns by 24 rows and by 21, with made-up questions of a long context and three
options. No model, no network, no session of the fleet. Pi runs with its own defaults, so its full screen, which
paints the first lines of a box that is taller than the room over its foot and no bottom line; the reader that
makes the item, the signed answer and Reply, the hold, the native executor and `executors.pibox` are the
gateway's own, unpatched and at their real pace.

It runs only where it is asked for: marked `hera`, and skipped unless AGENT_INBOX_TALL_LIVE is 1 and `pi`, tmux
and pi-ask-user's extension are found: the build that the running system installs (`tests.livebuilds`; CC-171), or
the `index.ts` that AGENT_INBOX_TALL_LIVE_EXT names. With AGENT_INBOX_TALL_LIVE_OUT it writes what each run did
there, by keys, counts and codes, and no screen."""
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
from tests.livebuilds import live_build
from tests.test_goal_dialogs_live import Pane
from tests.test_goal_live import NAME
from tests.test_native_answer import receipt
from tests.test_typed_ask_live import Typist, pinative_asked

pytestmark = pytest.mark.hera
WORDS = ("The scratch index is read by every tick and written by the sweeper alone, so the store that holds it "
         "decides how long a tick waits on the sweeper and what a crash in the middle of a sweep leaves behind.")
CONTEXT = "\n\n".join(f"Point {n}. {WORDS}" for n in range(1, 9))
OPTIONS = [{"title": "SQLite", "description": "One file beside the log. " + WORDS},
           {"title": "Postgres", "description": "The server that is there already. " + WORDS},
           {"title": "Neither", "description": "Keep the flat file and say so."}]
TAIL = ("now that the sweeper writes it on every tick and the readers of three hosts open it at once, each of them "
        "through a link that is slower than the disk it stands on?")
ASKS = [{"question": f"Which store shall the scratch {what} use, {TAIL}", "context": CONTEXT, "options": OPTIONS}
        for what in ("index", "journal", "ledger", "register")]
WRITTEN = "Use the flat file until the release; then SQLite beside the log, and `x` is no word of mine"


def parts():
    if os.environ.get("AGENT_INBOX_TALL_LIVE") != "1":
        pytest.skip("asked for with AGENT_INBOX_TALL_LIVE=1")
    pi = shutil.which("pi")
    if pi is None or shutil.which("tmux") is None:
        pytest.skip("pi or tmux absent")
    agent = Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent"
    faux = glob.glob(str(agent / "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))
    ext = live_build("pi-ask-user", "share/pi-packages/pi-ask-user/index.ts", "AGENT_INBOX_TALL_LIVE_EXT")
    if not faux or not ext or not Path(ext).is_file():
        pytest.skip("pi-ai's scripted provider or pi-ask-user's extension not found")
    return pi, faux[0], ext


class Hand(Typist):
    """`Typist`, whose commands may also send one Up: the key that brings the typed answer's row up."""

    async def ran(self, argv, *, timeout, env=None, quiet=False):
        if argv[2] == "send-keys" and argv[5:] == ["Up"]:
            result = await run_text(argv, timeout=timeout, env=env, quiet=quiet)
            self.seen.append({"by": self.who, "ms": round((time.monotonic() - self.began) * 1000), "does": "key",
                              "key": "Up", "count": 1})
            return result
        return await super().ran(argv, timeout=timeout, env=env, quiet=quiet)


def did(steps):
    return [step["text"] if step["does"] == "type" else step["key"] for step in steps if step["does"] != "look"]


def test_a_real_box_taller_than_its_pane_is_answered_by_its_options_and_by_words(tmp_path):
    found = parts()
    tmux_dir = tempfile.mkdtemp(prefix="atl-")
    pane = Pane(tmp_path / "pi", tmux_dir, found)
    told, seen = [], []

    def sized(columns, rows):
        pane.tmux("resize-window", "-t", f"={NAME}:", "-x", str(columns), "-y", str(rows))
        pane.wait(lambda: len(pane.screen()) == rows, f"the pane at {rows} rows")

    def boxed(question, but=()):
        """The item of the question, once the pane shows its box, read, with no bottom line: what the box shows."""
        item = gateway.item(but)
        assert item["ask"] == question["question"]
        pane.wait(lambda: pibox.read_box(pane.screen()) is not None
                  and pibox.fits(pibox.read_box(pane.screen()), pinative_asked(gateway.ctx)) is None,
                  "this question's box, read")
        time.sleep(1.0)                                              # the last frame of its drawing
        screen = pane.screen()
        assert sum(line.startswith(pibox.TOP) for line in screen) == 1
        assert not any(line.startswith(pibox.BOTTOM) for line in screen)       # cut off: no bottom line
        return item, pibox.read_box(screen)

    def note(name, box, steps, came):
        stored = receipt(gateway.ctx)
        told.append({"run": name, "rows": len(pane.screen()), "window": box.window,
                     "shown": [row.number for row in box.rows], "stood": box.highlighted(),
                     "keys": did(steps) if name != "words" else [len(step) if len(step) > 5 else step
                                                                 for step in did(steps)],
                     "looks": sum(step["does"] == "look" for step in steps),
                     "receipt": [stored["state"], stored.get("code")], "came": came})

    try:
        gateway = Hand(tmp_path / "gateway", pane, tmux_dir)
        ctx = gateway.ctx
        sized(80, 24)
        pane.arm(*(("ask_user", ask) for ask in ASKS))
        pane.say("Ask me the scripted questions.")

        # 80x24: the box of 22 lines has 21 rows. Option 1, on which the pointer stands: away, back, Enter.
        first, box = boxed(ASKS[0])
        assert box.window == 4 and [row.number for row in box.rows] == [1, 2] and box.highlighted() == 1
        steps = gateway.tap(first, "1")
        assert did(steps) == ["2", "1", "Enter"] and receipt(ctx)["state"] == "recorded", (did(steps), receipt(ctx))
        assert pane.results("ask_user")[-1] == "User answered: SQLite"
        note("option 1", box, steps, pane.results("ask_user")[-1])
        seen.append(first["id"])

        # The same pane: option 3, which the window did not show.
        second, box = boxed(ASKS[1], tuple(seen))
        assert 3 not in [row.number for row in box.rows]
        steps = gateway.tap(second, "3")
        assert did(steps) == ["3", "Enter"] and receipt(ctx)["state"] == "recorded", (did(steps), receipt(ctx))
        assert pane.results("ask_user")[-1] == "User answered: Neither"
        note("option 3", box, steps, pane.results("ask_user")[-1])
        seen.append(second["id"])

        # 80x21: three rows fewer, as under a foot of four or five lines: the keys are not on the screen at all.
        sized(80, 21)
        third, box = boxed(ASKS[2], tuple(seen))
        assert not any("type filter" in line for line in pane.screen())
        steps = gateway.tap(third, "2")
        assert did(steps) == ["2", "Enter"] and receipt(ctx)["state"] == "recorded", (did(steps), receipt(ctx))
        assert pane.results("ask_user")[-1] == "User answered: Postgres"
        note("option 2 at 21 rows", box, steps, pane.results("ask_user")[-1])
        seen.append(third["id"])

        # 80x24 again: his own words, through the typed answer's row, which the window did not show.
        sized(80, 24)
        fourth, box = boxed(ASKS[3], tuple(seen))
        assert box.freeform is False and fourth["escapes"]["reply"]["enabled"] is True
        steps = gateway.reply(fourth, WRITTEN)
        assert did(steps) == ["2", "1", "Up", "Enter", WRITTEN, "Enter"], did(steps)
        assert receipt(ctx)["state"] == "recorded" and pane.results("ask_user")[-1] == f"User answered: {WRITTEN}"
        note("words", box, steps, "User answered: (his words, whole)")
        assert len(pane.results("ask_user")) == 4
    finally:
        subprocess.run(["tmux", "kill-server"], env={**os.environ, "TMUX_TMPDIR": tmux_dir, "TMUX": ""},
                       capture_output=True)
        shutil.rmtree(tmux_dir, ignore_errors=True)
        out = os.environ.get("AGENT_INBOX_TALL_LIVE_OUT")
        if out:
            Path(out).write_text(json.dumps({"runs": told}, indent=1, ensure_ascii=True) + "\n")
