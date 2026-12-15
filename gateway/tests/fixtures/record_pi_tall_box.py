"""Makes `pi_tall_box.json` (CC-183): what a real Pi with the real pi-ask-user draws when a question's box is
taller than the room its pane has, and when its context is opened. And `pi_comment_box.json` (CC-184): the same
with the row that turns a comment on, which pi-ask-user's own settings file gives every box (`ask-user.json` in
the made-up agent directory, `allowComment` true; no call names it). And `pi_filter_box.json` (CC-190): a box
whose filter holds text, the list emptied by text that matches no option and by a digit greater than its options,
the comment's row wrapped in a wide box's list, and titles with characters two cells wide. And
`pi_dash_box.json`: titles with the dashes of U+2010 to U+2015, which a terminal draws one cell wide though some
are of the East Asian width class A, ambiguous. Run by hand and never by the suite:

    cd gateway && env -u TMUX .venv/bin/python -B tests/fixtures/record_pi_tall_box.py OUT.json [comment|filter|dashes]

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
from tests.livebuilds import live_build, pi_agent_dir, version_of  # noqa: E402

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
TAIL_OF_TALL = TALL["question"].split(", ", 1)[1]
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

# CC-184: the comment's row. Four options: the first and the last with descriptions of more lines than the list
# has room for, so that each is shown alone and cut; the two between of five lines each, which fit together.
LONGER = " ".join(f"Reason {n}: {WORDS}" for n in range(1, 5))
FOUR = {"question": TALL["question"], "context": CONTEXT,
        "options": [{"title": "SQLite", "description": "One file beside the log. " + LONGER},
                    {"title": "Postgres", "description": "The server that is there already. " + WORDS},
                    {"title": "Both", "description": "The file for the sweeper and the server for the rest. " + WORDS},
                    {"title": "Neither", "description": "Keep the flat file and say so. " + LONGER}]}
CLOSED = {**FOUR, "question": "And which shall hold the scratch log, " + TAIL_OF_TALL, "allowFreeform": False}
PLAIN = {"question": "Shall the sweeper run at night?", "options": [{"title": "Yes"}, {"title": "No"}]}
PAGES = {"questions": [{"question": FOUR["question"], "context": CONTEXT, "options": FOUR["options"]},
                       {"question": PLAIN["question"], "options": PLAIN["options"]}]}

COMMENT_STEPS = [
    ("size", 80, 24), ("ask", FOUR),
    ("shot", "opens", "80x24: four options and the two rows after them; option 1 alone and cut, `(1/6)`"),
    ("key", "1"), ("shot", "digit-1", "after the digit 1: nothing moves"),
    ("key", "Up"), ("shot", "up", "after Up from option 1: the typed row, the comment's row over it, unticked"),
    ("key", "2"), ("shot", "digit-2", "after the digit 2: options 2 and 3"),
    ("key", "4"), ("shot", "digit-4", "after the digit 4: option 4 alone and cut"),
    ("key", "Down"), ("shot", "down", "after Down from option 4: the pointer on the comment's row"),
    ("key", "Down"), ("shot", "down-down", "after Down again: the typed row"),
    ("key", "Down"), ("shot", "down-wrap", "after Down again: option 1"),
    ("key", "C-g"), ("shot", "ticked-hidden", "after ctrl+g: the comment is on, and the window does not show it"),
    ("key", "Up"), ("shot", "ticked-up", "after Up: the typed row, the comment's row over it, ticked"),
    ("key", "3"), ("shot", "ticked-digit-3", "after the digit 3: options 2 and 3, the tick out of the window"),
    ("key", "C-g"), ("key", "1"), ("key", "Up"), ("shot", "unticked-up", "ctrl+g again, 1, Up: unticked"),
    ("key", "Up"), ("shot", "on-comment", "Up again: the pointer on the comment's row"),
    ("key", "Space"), ("shot", "space-ticked", "after Space on the row: ticked"),
    ("key", "Space"), ("shot", "space-unticked", "after Space again: unticked"),
    ("key", "Enter"), ("shot", "enter-ticked", "after Enter on the row: ticked, and nothing submitted"),
    ("key", "Enter"), ("shot", "enter-unticked", "after Enter again: unticked"),
    ("size", 80, 21), ("key", "1"), ("shot", "cut-21", "80x21: option 1"),
    ("key", "Up"), ("shot", "cut-21-up", "80x21, after Up"),
    ("key", "2"), ("shot", "cut-21-digit-2", "80x21, after the digit 2"),
    ("size", 80, 24), ("key", "1"), ("key", "C-e"),
    ("shot", "open", "80x24, the context opened: option 1, less room"),
    ("key", "Up"), ("shot", "open-up", "the context open, after Up"),
    ("key", "3"), ("shot", "open-digit-3", "the context open, after the digit 3"),
    ("size", 80, 9), ("key", "1"), ("shot", "open-9", "80x9, the context open: one row of the list"),
    ("key", "Up"), ("shot", "open-9-up", "80x9, after Up: the typed row alone"),
    ("size", 160, 30), ("key", "C-e"), ("key", "1"), ("shot", "wide", "160x30, the context folded: every row"),
    ("size", 80, 24), ("key", "2"), ("key", "Enter"), ("gone",),
    ("ask", FOUR), ("key", "C-g"), ("key", "2"), ("key", "Enter"),
    ("shot", "comment-editor", "80x24: Enter on option 2 with the comment on: the comment's editor, no result"),
    ("key", "Escape"), ("shot", "comment-editor-escaped", "Escape there: back at the list"),
    ("key", "Escape"), ("gone",),
    ("ask", CLOSED), ("shot", "closed", "80x24: a call with allowFreeform false: five rows, `(1/5)`"),
    ("key", "Up"), ("shot", "closed-up", "after Up from option 1: the comment's row is the last"),
    ("key", "Escape"), ("gone",),
    ("ask", PLAIN), ("shot", "plain", "80x24: two short options: every row shown"),
    ("key", "Escape"), ("gone",),
    ("ask", PAGES), ("shot", "page", "80x24: the first page of a batch of two"),
    ("key", "Up"), ("shot", "page-up", "the page, after Up from option 1"),
    ("key", "3"), ("shot", "page-digit-3", "the page, after the digit 3"),
    ("key", "Escape"), ("gone",),
]
# CC-190: the filter. Three options with the comment's row (the call's own `allowComment`) and the typed row;
# the same with neither row; a batch whose titles wrap in a wide box's list, so that the list shows a window of
# its rows; and titles with characters two cells wide. UNMATCHED is 34 characters that match no option, with no
# space in it: while the list is emptied the pointer stands on the comment's row, where a space ticks it.
UNMATCHED = "none-of-these-made-up-options-zzqx"
STORES = [{"title": "The scratch store", "description": "Where drafts go"}, {"title": "The archive store"},
          {"title": "Both stores"}]
ONE = {"question": "Which fixture store shall the notes go to?", "context": "Only one store is indexed.",
       "options": STORES, "allowComment": True}
NEITHER = {"question": "And which store shall hold the fixture's log?", "options": STORES, "allowFreeform": False}
TAIL = ", which is the one that the made-up notes of the fixture speak for"
LISTED = {"allowComment": True, "questions": [
    {"question": ONE["question"], "context": ONE["context"],
     "options": [{"title": title + TAIL} for title in ("The scratch store", "The archive store", "Both stores",
                                                       "Neither store")]},
    {"question": "Which page shall the fixture's index list first?",
     "options": [{"title": title + TAIL} for title in ("The notes page", "The plans page", "The lists page")]},
    {"question": "What shall the fixture's index page be called?",
     "options": [{"title": "Index"}, {"title": "Contents"}, {"title": "Register"}]}]}
CELLS = {"question": "Which fixture store shall the notes go to, of these four?",
         "options": [{"title": "The scratch store"}, {"title": "The archive store"},
                     {"title": "Both stores \U0001F680 at once"}, {"title": "\u4e24\u4e2a\u90fd\u8981 the two"}]}
FILTER_STEPS = [
    ("size", 108, 87), ("ask", ONE),
    ("shot", "wide", "108x87: three options, the comment's row and the typed row; the list at the left of a line"),
    ("type", UNMATCHED), ("shot", "wide-unmatched", "34 characters typed that match no option"),
    ("key", "Escape"), ("shot", "wide-cleared", "Escape: the filter empty, the list again"),
    ("type", "4"), ("shot", "wide-digit-4", "the digit 4 where three options stand: the filter's whole text"),
    ("key", "BSpace"), ("shot", "wide-digit-erased", "one Backspace: the list again"),
    ("type", "ar"), ("shot", "wide-some", "two letters that match two options, numbered anew"),
    ("key", "Escape"),
    ("type", " "), ("shot", "wide-space", "one space: every option still, and the line of the filter shows none"),
    ("key", "Escape"),
    ("size", 96, 30), ("shot", "wrapped", "96x30: the wide box's list is narrower than the comment's row"),
    ("type", UNMATCHED), ("shot", "wrapped-unmatched", "96x30: the same characters"),
    ("key", "Escape"), ("type", "4"), ("shot", "wrapped-digit-4", "96x30: the digit 4"),
    ("key", "BSpace"), ("key", "1"), ("key", "Up"), ("key", "Up"),
    ("shot", "wrapped-on-comment", "96x30: the pointer on the comment's row"),
    ("key", "Space"), ("shot", "wrapped-ticked", "96x30: Space there: ticked"),
    ("key", "Space"), ("key", "1"),
    ("size", 80, 24), ("shot", "narrow", "80x24: the list has the box's width"),
    ("type", UNMATCHED), ("shot", "narrow-unmatched", "80x24: the same characters"),
    ("size", 80, 16), ("shot", "narrow-unmatched-16", "80x16"),
    ("size", 80, 14), ("shot", "narrow-unmatched-14", "80x14"),
    ("size", 80, 12), ("shot", "narrow-unmatched-12", "80x12"),
    ("size", 80, 10), ("shot", "narrow-unmatched-10", "80x10"),
    ("size", 80, 9), ("shot", "narrow-unmatched-9", "80x9"),
    ("size", 80, 24), ("key", "Escape"), ("type", "4"), ("shot", "narrow-digit-4", "80x24: the digit 4"),
    ("key", "BSpace"), ("key", "Escape"), ("gone",),
    ("ask", NEITHER), ("shot", "neither", "80x24: neither the comment's row nor the typed one"),
    ("type", UNMATCHED), ("shot", "neither-unmatched", "the characters: no row at all under the line"),
    ("size", 120, 40), ("shot", "neither-unmatched-wide", "120x40: the same in a wide box"),
    ("size", 80, 24), ("key", "Escape"), ("key", "Escape"), ("gone",),
    ("size", 96, 30), ("ask", LISTED),
    ("shot", "page", "96x30: a batch's first page; four options of two lines each, a window with no comment's row"),
    ("key", "3"), ("shot", "page-digit-3", "after the digit 3: the window shows the comment's row, wrapped"),
    ("key", "1"), ("key", "Up"), ("shot", "page-up", "1 and Up: the typed row, the comment's row over it"),
    ("key", "1"), ("type", UNMATCHED), ("shot", "page-unmatched", "the characters, on the page"),
    ("key", "Escape"), ("size", 108, 87), ("shot", "page-108", "108x87: the page"),
    ("key", "2"), ("key", "Enter"), ("shot", "page-2", "the second page, of three options"),
    ("type", "4"), ("shot", "page-2-digit-4", "the digit 4 on a page of three options"),
    ("key", "BSpace"), ("shot", "page-2-digit-erased", "one Backspace: the page's list again"),
    ("key", "Escape"), ("gone",),
    ("size", 108, 40), ("ask", CELLS),
    ("shot", "cells", "108x40: two titles with characters two cells wide, in a wide box"),
    ("key", "3"), ("shot", "cells-digit-3", "after the digit 3"),
    ("key", "4"), ("shot", "cells-digit-4", "after the digit 4"),
    ("size", 80, 24), ("shot", "cells-narrow", "80x24: the same"),
    ("key", "Escape"), ("gone",),
]
# The dashes: an em dash as the fifth character of a first title, as an agent's options often have one, and each
# of the other dashes of U+2010 to U+2015 in a title of its own. U+2010, U+2013, U+2014 and U+2015 are of the East
# Asian width class A (ambiguous), U+2011 and U+2012 of N; all are one cell here, in pi-tui's count and in tmux's.
DASHES = {"question": "Which fixture store shall the notes go to, of these six?",
          "options": [{"title": "Now \u2014 keep the store", "description": "The em dash, U+2014."},
                      {"title": "Later \u2013 move the store", "description": "The en dash, U+2013."},
                      {"title": "A two\u2010store plan"}, {"title": "A non\u2011breaking plan"},
                      {"title": "Store 1\u20122 of the fixture"}, {"title": "Neither \u2015 keep the flat file"}]}
DASH_STEPS = [
    ("size", 108, 40), ("ask", DASHES), ("shot", "dashes", "108x40: six titles, a dash in each, in a wide box"),
    ("key", "2"), ("shot", "dashes-digit-2", "after the digit 2"),
    ("key", "6"), ("shot", "dashes-digit-6", "after the digit 6"),
    ("size", 96, 30), ("shot", "dashes-96", "96x30: the same, the list narrower"),
    ("size", 160, 40), ("shot", "dashes-160", "160x40"),
    ("size", 80, 24), ("shot", "dashes-narrow", "80x24: the list has the box's width"),
    ("key", "Escape"), ("gone",),
]
SCENARIOS = {
    "tall": (None, None, None),
    "dashes": (DASH_STEPS, None, {"dashes": DASHES}),
    "comment": (COMMENT_STEPS, {"allowComment": True},
                {"four": FOUR, "closed": CLOSED, "plain": PLAIN, "pages": PAGES}),
    "filter": (FILTER_STEPS, None, {"one": ONE, "neither": NEITHER, "listed": LISTED, "cells": CELLS}),
}
WHAT = {
    "dashes": "a question's box whose options' titles hold the dashes of U+2010 to U+2015, each drawn one cell wide, "
              "so that the line down the middle of a wide box stands at one place in every line's text (CC-190)",
    "tall": "a question's box in a pane that has less room than the box is tall, and with its context opened",
    "comment": "a question's box with the row that turns a comment on, which a window of the list may not show, "
               "and the keys that move the pointer to it and that tick it (CC-184); ask-user.json says allowComment "
               "true",
    "filter": "a question's box whose filter holds text: text that matches no option, a digit greater than the "
              "options shown, text that matches some; the comment's row wrapped in a wide box's list; a batch's "
              "page the same; and titles with characters two cells wide (CC-190); the calls of the comment's row "
              "say allowComment themselves",
}


def main() -> None:
    out = Path(sys.argv[1]).resolve()
    scenario = sys.argv[2] if len(sys.argv) > 2 else "tall"
    steps, settings, asked = SCENARIOS[scenario]
    steps = STEPS if steps is None else steps
    pi = shutil.which("pi")
    faux = glob.glob(str(Path(os.path.realpath(pi)).parents[1] / "lib/node_modules/@earendil-works/pi-coding-agent/"
                                                                 "node_modules/@earendil-works/pi-ai/dist/providers/faux.js"))[0]
    ext = live_build("pi-ask-user", "share/pi-packages/pi-ask-user/index.ts", "AGENT_INBOX_HELD_LIVE_EXT")
    base = Path(tempfile.mkdtemp(prefix="tall-", dir=out.parent))
    for made in ("home", "tmp", "agent", "proj", "sessions", "t"):
        (base / made).mkdir()
    if settings is not None:  # pi-ask-user's own file, read afresh at every call
        (base / "agent" / "ask-user.json").write_text(json.dumps(settings))
    env = {**os.environ, "TMUX_TMPDIR": str(base / "t"), "TMUX": ""}
    script = base / "script.json"
    keep = {"PATH": os.environ["PATH"], "HOME": str(base / "home"), "TMPDIR": str(base / "tmp"),
            "PI_CODING_AGENT_DIR": pi_agent_dir(base / "agent"),
            "TERM": "xterm-256color", "LANG": "en_US.UTF-8",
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
        for step in steps:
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
    what = WHAT[scenario]
    about = ["Real screens of a Pi with pi-ask-user under the scripted provider (CC-183), made by "
             f"tests/fixtures/record_pi_tall_box.py: {what}. Each run is the pane's size, columns by rows, and its "
             "lines as tmux captures them, their trailing spaces taken off.",
             f"pi {version_of(os.path.realpath(pi), 'pi') or 'unknown'}, pi-ask-user "
             f"{version_of(ext, 'pi-ask-user') or 'unknown'}; Pi's settings its defaults (tuiMode fullscreen), its "
             "foot two lines."]
    asked = asked or {"tall": TALL, "short": SHORT, "long": LONG, "batch": BATCH, "bare": BARE}
    out.write_text(json.dumps({"about": about, "asked": asked, "runs": runs}, indent=1, ensure_ascii=True) + "\n")
    print(len(runs), "runs")


if __name__ == "__main__":
    main()
