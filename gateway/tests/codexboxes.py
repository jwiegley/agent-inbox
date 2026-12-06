"""Codex's `request_user_input` dialog, drawn as Codex CLI 0.172.0 draws it, and a Codex session stopped in it,
for the tests that read it and move its pointer. Codex is not run:
`tests.test_codex_answer.test_the_drawing_is_the_captured_dialog_line_for_line` holds this drawing to the real
captures of `fixtures/codex_question.json`, and the pane moves as the real one was seen to move there."""
from agent_inbox.executors import native
from agent_inbox.executors.native import key_argv, look_argv, target_of
from agent_inbox.readers import piheld
from agent_inbox.readers.run import TextResult
from tests.codexrecords import COLOUR, FIX, ask, chosen, complete, meta, other, output, started, write
from tests.test_native_answer import PANE
from tests.test_piasks import PI

POINTER = "\u203a"
HEAD = "  Question 1/1 (1 unanswered)"
FOOT = "  tab to add notes | enter to submit answer | esc to interrupt"
NONE = ("None of the above", "Optionally, add details in notes (tab)")
NAME = PI.tmux_session
HEIGHT = 40
TOP = FIX["screens"]["question/open"]["lines"][:7]  # what Codex shows above: its head and the user's prompt
COMPOSER = FIX["screens"]["question/answered"]["lines"]  # a pane with no dialog: the turn over, at its composer


def dialog(question: dict = COLOUR, pointer: int | None = 1, *, head: str = HEAD, foot: str = FOOT) -> list[str]:
    """The dialog's lines, from its head to its keys' line, in a pane wide enough for every row."""
    options = [(one["label"], one["description"]) for one in question["options"]] + [NONE]
    width = max(len(label) for label, _ in options) + 2
    rows = [f"  {POINTER if number == pointer else ' '} {number}. {label.ljust(width)}{description}"
            for number, (label, description) in enumerate(options, 1)]
    return [head, "  " + question["question"], "", *rows, "", foot]


def screen(drawn: list[str], height: int = HEIGHT) -> list[str]:
    """A pane's lines with the dialog `drawn` at its foot, one blank line under it, as the captures have it."""
    return [*TOP, *([""] * (height - len(TOP) - len(drawn) - 1)), *drawn, ""]


class CodexPane:
    """A Codex session's pane with the dialog of its `request_user_input` call in it, moved by the keys as the
    real one was seen to move, and the session's record. Down and Up move the pointer one row and go round both
    ways, over the client's own last row too; Enter takes the pointed row and writes the call's output as the
    capture has one, the turn then going on to its end. Every other key is refused here: none may ever be sent.
    `calls` are the argv of every command of this host's, `rows` each row that a key left the pointer on. The
    look at the session's own process (`readers.piheld`) is answered too: the process `pid` holds the record
    open."""

    def __init__(self, root, question=None, call_id="call_q", **drawn):
        self.root, self.question, self.call_id, self.drawn = root, question or COLOUR, call_id, drawn
        self.pointer, self.tmux_mode, self.dead, self.pane, self.pid = 1, "0", "0", PANE, "501"
        self.calls, self.keys, self.targets, self.rows = [], [], [], []
        self.record = [meta(), started(), ask(call_id, self.question)]
        self.open = True
        self.on_key = None  # called with each key before it takes effect; True from it swallows the key
        self.fail = set()  # the steps whose command fails: `look`, `down`, `up`, `enter`, `held`
        self.lines = None  # other lines, shown in place of the dialog's
        self.says = None  # what Enter writes as the call's output in place of the dialog's own result
        self.path = self.save()

    def save(self):
        return write(self.root, *self.record)

    def shown(self):
        if self.lines is not None:
            return self.lines
        return screen(dialog(self.question, self.pointer, **self.drawn)) if self.open else list(COMPOSER)

    def close(self, text):
        """End the dialog with `text` as the call's output, and the turn after it."""
        self.open = False
        self.record += [output(self.call_id, text), other(), complete()]
        self.save()

    def choose(self, row):
        labels = [one["label"] for one in self.question["options"]] + [NONE[0]]
        self.open = False
        self.record += [chosen(self.call_id, **{self.question["id"]: labels[row - 1]}) if self.says is None
                        else output(self.call_id, self.says), other(), complete()]
        self.save()

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.tmux_mode != "0":
            return
        rows = len(self.question["options"]) + 1
        if key == "Down":
            self.pointer = self.pointer % rows + 1
        elif key == "Up":
            self.pointer = (self.pointer - 2) % rows + 1
        elif key == "Enter":
            return self.choose(self.pointer)
        self.rows.append(self.pointer)

    def look(self):
        return [f"{self.tmux_mode} {self.dead} {self.pane}", *self.shown()]

    def aimed(self, target, look=False):
        self.targets.append(target)
        assert target == PANE or (look and target == target_of(NAME)), self.targets

    def _held(self, argv):
        """The look at the session's own process: tmux's panes, `ps`, and `lsof` of the one Codex."""
        if "held" in self.fail:
            return TextResult(1, "", False)
        if argv == piheld.panes_argv():
            return TextResult(0, f"{NAME}\t11\t500\n", False)
        if argv == piheld.ps_argv():
            return TextResult(0, f"500 1 zsh\n{self.pid} 500 codex\n", False)
        assert argv == piheld.lsof_argv([self.pid]), argv
        return TextResult(0, f"p{self.pid}\nf41\nn{self.path}\n", False)

    async def local(self, argv, *, timeout, env=None, quiet=False):
        argv = list(argv)
        if quiet:  # the reader's own look at the session's process, which is no command of the answer's
            return self._held(argv)
        self.calls.append((argv, None))
        assert argv[:2] == ["tmux", "-u"] and timeout == native.TMUX_TIMEOUT_S and env is None
        if argv[2] == "display-message":
            self.aimed(argv[5], look=True)
            assert argv == look_argv(argv[5])
            return TextResult(1, "", False) if "look" in self.fail else TextResult(0, "\n".join(self.look()) + "\n",
                                                                                 False)
        self.aimed(argv[argv.index("-t") + 1])
        assert argv[2] == "send-keys" and argv == key_argv(PANE, argv[-1])
        assert argv[-1] in ("Down", "Up", "Enter"), argv              # and no other key, ever
        if argv[-1].lower() in self.fail:
            return TextResult(1, "", False)
        self.press(argv[-1])
        return TextResult(0, "", False)

    async def remote(self, argv, **_):
        raise AssertionError("a Codex session is reached by no ssh command")
