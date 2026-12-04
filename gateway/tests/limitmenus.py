"""A Claude session at its usage limit, for the tests of C8.24: its transcript, which ends in the program's own
notice of the limit, and its pane, with the rate-limit options menu in it, drawn as the real one is
(`tests/fixtures/limit_menu.json`, which `test_limitbox` holds the reader to) and moved as the real one was seen
to move in a scratch session of Claude Code 2.1.333 on 2026-12-04: Down and Up move the pointer one row, onto a
row that cannot be chosen too; Up stops at the first row, and Down from the last row goes round to the first;
Enter takes the pointed row and closes the menu, and writes nothing to the transcript; a DIGIT takes its row at once, which is why none may ever be sent; Escape cancels."""
import dataclasses

from agent_inbox.executors import limitbox
from agent_inbox.readers import claudenative
from tests import test_claude_answer as A
from tests.test_claudenative import BASE, CLAUDE_ID, SID, asst, lines, prompt, text
from tests.test_limit_witness import SAID, UUID, ledger, limit

STOP, WAIT, FUNDS = ("Stop and wait for limit to reset", "Wait here, then continue automatically at Dec 8 at 6pm",
                     "Add funds to continue with usage credits")
ROWS = (STOP, WAIT, FUNDS)
CALL = "limit-" + UUID
WIDTH, HEIGHT = 108, 44  # the pane: a menu is whole only in one that is high enough (`limitbox.LINES_FOR_TWO`)
PROMPT = ["", " " * 98 + "0 tokens", "\u2500" * WIDTH, "\u276f\u00a0", "\u2500" * WIDTH,
          "  work* | Opus 5.5 | ctx:0% 5h:0% 7d:0%", "  \u23f5\u23f5 auto mode on (shift+tab to cycle)"]


def menu(rows=ROWS, pointer=1, *, title=limitbox.TITLE, said=SAID, height=HEIGHT):
    """The pane of a session at its limit, of `height` lines: at its foot its notice's line, and under it the
    menu."""
    drawn = [f"  \u23bf \u00a0{said}", limitbox.RULE * WIDTH, f"  {title}", "",
             *(f"  {limitbox.POINTER if number == pointer else ' '} {number}. {label}"
               for number, label in enumerate(rows, 1)), "", limitbox.FOOT]
    return [""] * (height - len(drawn)) + drawn


def wrapped(screen):
    """`screen` as a pane narrower than the menu's foot draws it: the foot on two lines, as a real one was seen."""
    foot = limitbox.FOOT.rsplit(" ", 1)
    return [*screen[1:-1], foot[0], "  " + foot[1]]


class Menu(A.Dialog):
    """`test_claude_answer.Dialog` for the menu: the same pane, tmux and ssh, another dialog in it."""

    def __init__(self, root, *, rows=ROWS, far=False, disabled=()):
        self.root, self.far, self.rows, self.disabled = root, far, tuple(rows), set(disabled)
        self.pointer, self.open, self.mode, self.dead, self.pane = 1, True, "0", "0", A.PANE
        self.calls, self.keys, self.targets = [], [], []
        self.stood = []  # the row that the pointer stood on after each key
        self.entries = [prompt(), asst(text("Working."), stop="end_turn"), prompt("More."), limit(), ledger(),
                        ledger()]
        self.on_key, self.fail, self.drawn, self.taken = None, set(), None, None
        self.path = self.save()

    def shown(self):
        if self.drawn is not None:
            return self.drawn
        return menu(self.rows, self.pointer) if self.open else PROMPT

    def choose(self, number):
        if number in self.disabled:
            return
        self.taken, self.open = number, False                        # and nothing is written to the transcript

    def press(self, key):
        self.keys.append(key)
        try:
            self.moved(key)
        finally:
            self.stood.append(self.pointer)

    def moved(self, key):
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.mode != "0":
            return
        if key == "Down":
            self.pointer = self.pointer + 1 if self.pointer < len(self.rows) else 1   # round to the first
        elif key == "Up":
            self.pointer = max(1, self.pointer - 1)
        elif key == "Enter":
            self.choose(self.pointer)
        elif key in "123456789" and int(key) <= len(self.rows):
            self.choose(int(key))                                    # a digit chooses and confirms at once
        elif key == "Escape":
            self.open = False


def session_of(pane, *, far=False, **more):
    made = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal", status="idle",
                               tmux_session=A.NAME, claude_session_id=CLAUDE_ID,
                               transcript_path=A.FAR_PATH if far else str(pane.path),
                               **({"host": "clio", "remote": "clio"} if far else {}))
    return dataclasses.replace(made, **more)


def witness(pane):
    """The transcript's own reading: nothing pending, and the limit's notice its newest record."""
    return claudenative.judge(lines(*pane.entries), whole=True)
