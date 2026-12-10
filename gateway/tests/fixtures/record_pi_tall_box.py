"""Makes `pi_tall_box.json` (CC-183): what a real Pi with the real pi-ask-user draws when a question's box is
taller than the room its pane has, and when its context is opened. Run by hand and never by the suite:

    cd gateway && env -u TMUX .venv/bin/python -B tests/fixtures/record_pi_tall_box.py OUT.json

The Pi is the one on PATH, pi-ask-user the build that the running system installs (`tests.livebuilds`), the model
the scripted provider of `ask_user_faux.ts`: no model, no network. It runs in a tmux session on a server of this
script's own (the socket `tall-box-record` under a directory that the script makes beside OUT.json and removes),
with a made-up HOME and agent directory, so that its settings are Pi's defaults: the full screen. Every word on
its screens is this file's own, and the foot's line that names the scratch directory is replaced (PROJ)."""
import glob
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))
from tests.livebuilds import live_build, version_of  # noqa: E402

NAME = "agentdeck_tall-box_1a2b3c4d"
SOCKET = "tall-box-record"
PROJ = "/Users/dev/scratch/proj"  # what stands for the scratch directory in the foot, as in the other captures
WORDS = ("The scratch index is read by every tick and written by the sweeper alone, so the store that holds it "
         "decides how long a tick waits on the sweeper and what a crash in the middle of a sweep leaves behind.")
CONTEXT = "\n\n".join(f"Point {n}. {WORDS}" for n in range(1, 9))
# Three options, two of them with a description of four lines at 80 columns, so that the list shows a window of
# its rows; a question of three lines there, so that the box is 22 lines and one more than an 80x24 pane has room
# for over Pi's foot of two.
TALL = {"question": "Which store shall the scratch index use, now that the sweeper writes it on every tick and the "
                    "readers of three hosts open it at once, each of them through a link that is slower than the "
                    "disk it stands on?",
        "context": CONTEXT,
        "options": [{"title": "SQLite", "description": "One file beside the log. " + WORDS},
                    {"title": "Postgres", "description": "The server that is there already. " + WORDS},
                    {"title": "Neither", "description": "Keep the flat file and say so."}]}
# Three short options: the whole list fits, so no window; the context is long, so it folds and can be opened.
SHORT = {"question": "And which shall hold the scratch log?", "context": CONTEXT,
         "options": [{"title": "A flat file"}, {"title": "The same store"}, {"title": "Nothing at all"}]}
# One option whose own lines are more than the list has room for: it is shown alone, and cut.
LONG = {"question": "Shall the sweeper keep its own journal?", "context": CONTEXT,
        "options": [{"title": "Yes", "description": " ".join(f"Reason {n}: {WORDS}" for n in range(1, 5))},
                    {"title": "No"}]}
# The same question as a page of a batch, and a question with no options, which Pi's own input form asks.
BATCH = {"questions": [{"question": TALL["question"], "context": CONTEXT, "options": TALL["options"]},
                       {"question": SHORT["question"], "options": SHORT["options"]}]}
BARE = {"question": TALL["question"], "context": CONTEXT}

STEPS = [
    ("size", 80, 25), ("ask", TALL),
    ("shot", "fills", "80x25: the box of 22 lines just fills the room over Pi's foot; the frame is whole"),
    ("size", 80, 24), ("shot", "cut-1", "80x24: one line too tall; the frame's bottom line is not drawn"),
    ("key", "2"), ("shot", "cut-1-digit-2", "after the digit 2: the window follows the pointer"),
    ("key", "3"), ("shot", "cut-1-digit-3", "after the digit 3"),
    ("key", "1"), ("shot", "cut-1-digit-1", "after the digit 1"),
    ("size", 80, 23), ("shot", "cut-23", "80x23"),
    ("size", 80, 22), ("shot", "cut-22", "80x22"),
    ("size", 80, 21), ("shot", "cut-21", "80x21"),
    ("size", 80, 20), ("shot", "cut-20", "80x20"),
    ("size", 80, 19), ("shot", "cut-19", "80x19"),
    ("size", 80, 18), ("shot", "cut-18", "80x18"),
    ("size", 80, 16), ("shot", "cut-16", "80x16"),
    ("size", 80, 12), ("shot", "cut-12", "80x12"),
    ("size", 80, 24), ("key", "C-e"),
    ("shot", "open", "80x24, the context opened (ctrl+e): the height-limited layout, no blank under the list"),
    ("key", "3"), ("shot", "open-digit-3", "after the digit 3"),
    ("size", 80, 16), ("shot", "open-16", "80x16, the context open"),
    ("size", 80, 12), ("shot", "open-12", "80x12, the context open"),
    ("size", 80, 9), ("shot", "open-9", "80x9, the context open"),
    ("size", 108, 60), ("shot", "open-tall", "108x60, the context open"),
    ("size", 160, 50), ("shot", "open-wide", "160x50, the context open: the list at the left of a line"),
    ("key", "C-e"), ("shot", "wide", "160x50, the context folded again"),
    ("size", 160, 20), ("shot", "wide-cut-20", "160x20, folded"),
    ("size", 160, 16), ("shot", "wide-cut-16", "160x16, folded"),
    ("size", 80, 24), ("key", "1"), ("key", "Up"),
    ("shot", "typed-row", "80x24: the pointer on the typed answer's row (Up from option 1 wraps to it)"),
    ("size", 80, 14), ("shot", "typed-row-14", "80x14: the same"),
    ("size", 80, 24),
    ("key", "Enter"), ("shot", "editor", "80x24: the editor of a typed answer, empty"),
    ("type", "Use the flat file until the release, then SQLite beside the log."),
    ("shot", "editor-words", "words typed"),
    ("size", 80, 14), ("shot", "editor-14", "80x14: the editor"),
    ("size", 80, 11), ("shot", "editor-11", "80x11: the editor"),
    ("size", 80, 9), ("shot", "editor-9", "80x9: the editor"),
    ("size", 80, 24), ("key", "Escape"), ("key", "C-e"), ("key", "1"), ("key", "Up"),
    ("shot", "open-typed-row", "80x24, the context opened: the pointer on the typed answer's row"),
    ("key", "Enter"), ("shot", "editor-open", "80x24: the editor, the context open, the words kept"),
    ("size", 80, 14), ("shot", "editor-open-14", "80x14: the editor, the context open"),
    ("size", 80, 24), ("key", "Escape"), ("key", "Escape"), ("gone",),
    ("ask", SHORT), ("shot", "short", "80x24: three short options, the context folded; the frame is whole"),
    ("key", "C-e"), ("shot", "short-open", "the context opened: the keys stand right under the list's last row"),
    ("size", 80, 14), ("shot", "short-open-14", "80x14, the context open"),
    ("size", 80, 24), ("key", "Escape"), ("gone",),
    ("ask", LONG), ("shot", "long", "80x24: option 1's own lines are more than the list's room; shown alone, cut"),
    ("key", "2"), ("shot", "long-digit-2", "after the digit 2"),
    ("key", "1"), ("key", "C-e"), ("shot", "long-open", "option 1 again, the context opened"),
    ("key", "Escape"), ("gone",),
    ("ask", BATCH), ("shot", "batch", "80x24: the first page of a batch of two"),
    ("size", 80, 22), ("shot", "batch-22", "80x22: the page"),
    ("size", 80, 24), ("key", "C-e"), ("shot", "batch-open", "80x24: the page, its context opened"),
    ("key", "C-e"), ("key", "2"), ("key", "Enter"), ("shot", "batch-page-2", "the second page, the first answered"),
    ("key", "1"), ("key", "Enter"), ("shot", "batch-review", "80x24: the review"),
    ("size", 80, 8), ("shot", "batch-review-8", "80x8: the review"),
    ("size", 80, 24), ("key", "Escape"), ("gone",),
    ("ask", BARE), ("shot", "form", "80x24: a question with no options and a long context, in Pi's input form"),
    ("size", 80, 60), ("shot", "form-60", "80x60: the form"),
    ("size", 80, 47), ("shot", "form-47", "80x47: the form"),
    ("size", 80, 45), ("shot", "form-45", "80x45: the form"),
    ("size", 80, 24), ("key", "Escape"), ("gone",),
]


def main() -> None:
    out = Path(sys.argv[1]).resolve()
    pi = shutil.which("pi")
    faux = glob.glob(str(Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent/"
                                                                 "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))[0]
    ext = live_build("pi-ask-user", "share/pi-packages/pi-ask-user/index.ts", "AGENT_INBOX_HELD_LIVE_EXT")
    base = Path(tempfile.mkdtemp(prefix="tall-", dir=out.parent))
    for made in ("home", "tmp", "agent", "proj", "sessions", "t"):
        (base / made).mkdir()
    env = {**os.environ, "TMUX_TMPDIR": str(base / "t"), "TMUX": ""}
    script = base / "script.json"
    keep = {"PATH": os.environ["PATH"], "HOME": str(base / "home"), "TMPDIR": str(base / "tmp"),
            "PI_CODING_AGENT_DIR": str(base / "agent"), "TERM": "xterm-256color", "LANG": "en_US.UTF-8",
            "FAUX_SCRIPT": str(script), "PI_AI_FAUX": faux}
    argv = ["env", "-i", *(f"{name}={value}" for name, value in keep.items()), pi, "--offline", "--no-approve",
            "--no-context-files", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-mcp", "-e", ext,
            "-e", str(HERE / "ask_user_faux.ts"), "--provider", "faux", "--model", "faux-1", "--session-dir",
            str(base / "sessions")]

    def tmux(*args: str) -> str:
        return subprocess.run(["tmux", "-L", SOCKET, *args], env=env, check=True, capture_output=True, text=True,
                              timeout=20).stdout

    def screen() -> list[str]:
        lines = [line.rstrip() for line in tmux("capture-pane", "-p", "-t", f"={NAME}:").split("\n")[:-1]]
        return [PROJ if line == str(base / "proj") else line for line in lines]  # the foot's line of the directory

    def settled(within: float = 20.0) -> list[str]:
        """The screen once two looks 0.4 s apart show the same."""
        end, last = time.monotonic() + within, None
        while True:
            time.sleep(0.4)
            now = screen()
            if now == last:
                return now
            assert time.monotonic() < end, "the screen did not settle"
            last = now

    def wait(done, what: str, within: float = 40.0) -> None:
        end = time.monotonic() + within
        while not done():
            assert time.monotonic() < end, (what, screen())
            time.sleep(0.2)

    def framed() -> bool:
        return any(line.startswith("\u256d\u2500 ask_user") or line == ">" or line.startswith("> ")
                   for line in screen())

    runs, size = {}, [120, 40]
    try:
        script.write_text(json.dumps({"say": "Noted."}))
        tmux("new-session", "-d", "-s", NAME, "-x", "120", "-y", "40", "-c", str(base / "proj"), *argv)
        wait(lambda: any("faux-1" in line for line in screen()), "Pi's own foot")
        for step in STEPS:
            if step[0] == "size":
                size = [step[1], step[2]]
                tmux("resize-window", "-t", f"={NAME}:", "-x", str(step[1]), "-y", str(step[2]))
            elif step[0] == "ask":
                script.write_text(json.dumps({"ask": step[1], "say": "Noted."}))
                Path(str(script) + ".go").write_text("")
                tmux("send-keys", "-t", f"={NAME}:", "-l", "Ask me.")
                time.sleep(0.5)
                tmux("send-keys", "-t", f"={NAME}:", "Enter")
                wait(framed, "the question")
            elif step[0] == "key":
                tmux("send-keys", "-t", f"={NAME}:", step[1])
            elif step[0] == "type":
                tmux("send-keys", "-t", f"={NAME}:", "-l", step[1])
            elif step[0] == "gone":
                wait(lambda: not framed(), "the question gone")
            else:
                shown = settled()
                assert len(shown) == size[1], (step[1], len(shown), size)
                runs[step[1]] = {"about": step[2], "size": list(size), "screen": shown}
            if step[0] != "shot":
                settled()
    finally:
        subprocess.run(["tmux", "-L", SOCKET, "kill-server"], env=env, capture_output=True, timeout=20)
        shutil.rmtree(base, ignore_errors=True)
    about = ["Real screens of a Pi with pi-ask-user under the scripted provider (CC-183), made by "
             "tests/fixtures/record_pi_tall_box.py: a question's box in a pane that has less room than the box "
             "is tall, and with its context opened. Each run is the pane's size, columns by rows, and its lines "
             "as tmux captures them, their trailing spaces taken off.",
             f"pi {version_of(os.path.realpath(pi), 'pi') or 'unknown'}, pi-ask-user "
             f"{version_of(ext, 'pi-ask-user') or 'unknown'}; Pi's settings its defaults (tuiMode fullscreen), its "
             "foot two lines."]
    asked = {"tall": TALL, "short": SHORT, "long": LONG, "batch": BATCH, "bare": BARE}
    out.write_text(json.dumps({"about": about, "asked": asked, "runs": runs}, indent=1, ensure_ascii=True) + "\n")
    print(len(runs), "runs")


if __name__ == "__main__":
    main()
