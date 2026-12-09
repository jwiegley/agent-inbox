"""Codex's `request_user_input` dialog, drawn as Codex CLI 0.172.0 draws it, and a Codex session stopped in it,
for the tests that read it and move its pointer. Codex is not run:
`tests.test_codex_answer.test_the_drawing_is_the_captured_dialog_line_for_line` holds this drawing to the real
captures of `fixtures/codex_question.json`, and the pane moves as the real one was seen to move there."""
from agent_inbox.executors import native
from agent_inbox.executors.native import key_argv, look_argv, target_of
from agent_inbox.readers import piheld
from agent_inbox.readers.run import TextResult
from tests.codexrecords import (APPROVALS, COLOUR, FIX, aborted, ask, call, chosen, complete, context, meta, other,
                                output, started, write)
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


# The approval dialogs (`fixtures/codex_approval.json`).

RUN_TITLE = "  Would you like to run the following command?"
EDIT_TITLE = "  Would you like to make the following edits?"
APPROVAL_FOOT = "  Press enter to confirm or esc to cancel"
YES, NO = "Yes, proceed (y)", "No, and tell Codex what to do differently (esc)"
WORK = APPROVALS["screens"]["patch/open"]["lines"][-9][2:] + APPROVALS["screens"]["patch/open"]["lines"][-8][2:]
WORK = WORK.removesuffix("/made-up-note.txt")  # the captures' own directory, as long as the real one was
WIDTH = 110
# The captures of 2026-12-08 (`dest_*`): a patch's dialog at many widths of the pane, from a directory short enough
# for a file's path to stand on its label's own line. Each scenario's files, in its patch's own order.
MADE = "/homes/devel/scratch0/a-made-up-directory-name-000/fixture/work"  # those captures' own directory
ONCE = "made-up-directory-one/made-up-directory-two/made-up-directory-three/made-up-once.txt"
LONG = "/".join(f"made-up-directory-{number:02d}" for number in range(1, 13)) + "/made-up-long.txt"
SPACES = "/".join(f"made-up directory {number:02d}" for number in range(1, 9)) + "/made-up spaced note.txt"
MIXED = ("made-up-a.txt", ONCE, "made-up dir/made-up b.txt", LONG, "zz-made-up-z.txt")
LABEL = "made-up-x Destination: /made-up-y/made-up-z.txt"  # a file's name that holds the dialog's own label
DESTINATIONS = {
    "dest_fit": ("made-up-note.txt",), "dest_space": ("made-up dir/made-up note.txt",), "dest_once": (ONCE,),
    "dest_long": (LONG,), "dest_spaces": (SPACES,), "dest_mixed": MIXED,
    "dest_short_files": ("made-up-c.txt", "made-up-a.txt", "sub/made-up-b.txt"), "dest_fresh_60": MIXED,
    "dest_fit_fresh_60": ("made-up-note.txt",), "dest_fresh_40": MIXED, "dest_label": (LABEL,)}
SHORT = "/home/dev/w"  # a made-up directory in which a short file's path stands on its label's line


def width_of(name: str) -> int:
    """The width of the pane of the captured look `name`, in columns."""
    return int(APPROVALS["screens"][name]["flags"].split()[2].split("x")[0])


def wrapped(text: str, room: int) -> list[str]:
    """`text` as the dialog wraps one line of its body into `room` columns, as the captures show: broken at a
    blank where the next word does not fit, the blank dropped; a word longer than a line begun on a line of its
    own and cut at every `room` characters, the words after it going on after its last part."""
    lines, line = [], ""
    for word in text.split(" "):
        if line and len(line) + 1 + len(word) <= room:
            line += " " + word
            continue
        if line:
            lines.append(line)
        while len(word) > room:
            lines.append(word[:room])
            word = word[room:]
        line = word
    return [*lines, line]


RUNNING = "\u2022 Running "
ABORTED = "Wall time: 1.0 seconds\naborted by user"
RAN = "Chunk ID: 1e4011\nWall time: 0.0000 seconds\nProcess exited with code 0\nOriginal token count: 0\nOutput:\n"


def patch(*files: str) -> str:
    """A command that applies a patch which adds `files`."""
    added = "".join(f"*** Add File: {file}\n+A made-up line.\n+A second made-up line.\n" for file in files)
    return f"apply_patch <<'PATCH'\n*** Begin Patch\n{added}*** End Patch\nPATCH\n"


def patched(cmd: str) -> list[str]:
    return [line.split(": ", 1)[1] for line in cmd.split("\n") if line.startswith("*** ") and " File: " in line]


def approval_rows(arguments: dict, pointer: int | None) -> list[str]:
    """The dialog's rows for a call: the standing permission's row between Yes and No, but for a command of
    several lines, which has none."""
    cmd = arguments["cmd"]
    if "*** Begin Patch" in cmd:
        rows = [YES, "Yes, and don't ask again for these files (a)", NO]
    elif "\n" in cmd.strip():
        rows = [YES, NO]
    else:
        rows = [YES, f"Yes, and don't ask again for commands that start with `{cmd}` (p)", NO]
    return [f"{POINTER if number == pointer else ' '} {number}. {row}" for number, row in enumerate(rows, 1)]


def approval(arguments: dict, pointer: int | None = 1, *, title: str | None = None, foot: str = APPROVAL_FOOT,
             width: int = WIDTH, work: str = WORK) -> list[str]:
    """An approval dialog's lines for a call of `exec_command` with `arguments`, from its title to its keys'
    line, in a pane of `width` columns, wide enough for every line of a command and for the dialog's own rows; a
    patch's files are those of the directory `work`, each drawn as the real dialog wraps its line (`wrapped`):
    the path on its label's line where it fits there, and under it where it does not."""
    cmd = arguments["cmd"]
    if "*** Begin Patch" in cmd:
        body = ["  Description: Apply proposed file edits"]
        for path in sorted(f"{work}/{file}" for file in patched(cmd)):
            body += [f"  {line}" for line in wrapped(f"Destination: {path}", width - 4)]
        head = EDIT_TITLE
    else:
        reason = arguments.get("justification")
        body = ["  Environment: local", "", *([f"  Reason: {reason}", ""] if reason else []),
                *(f"  {line}" if line else "" for line in ("$ " + cmd).split("\n"))]
        head = RUN_TITLE
    return [head if title is None else title, "", *body, "", "", *approval_rows(arguments, pointer), "", foot]


def approval_screen(drawn: list[str], said: str, height: int = HEIGHT) -> list[str]:
    """A pane's lines with the approval dialog `drawn` at its foot, the last line of the pane, under Codex's head
    and its own line of the call at work."""
    top = [*APPROVALS["screens"]["approval/open"]["lines"][:8], RUNNING + said]
    return [*top, *([""] * (height - len(top) - len(drawn))), *drawn]


class ApprovalPane(CodexPane):
    """A Codex session's pane with the approval dialog of its waiting call in it, moved by the keys as the real
    one was seen to move, and the session's record: `calls` are the `exec_command` calls of one message, each
    its id and its arguments, and Codex asks of each in turn. Down and Up move the pointer one row and go round
    both ways. Enter on Yes, or on a standing permission's row, lets the call run; as the real one, every
    output of the message is written only once its last dialog is answered, unless `runs` says that the last
    command is still at work. Enter on No interrupts the turn: every call that has no output is aborted, and
    the turn with it. Every other key is refused here: none may ever be sent."""

    def __init__(self, root, *calls, runs=False, cwd=None, **drawn):
        self.root, self.runs, self.drawn = root, runs, drawn
        self.asked = list(calls) or [("call_a", {"cmd": "touch made-up-file.txt", "justification": "Make it?"})]
        self.queue = [call_id for call_id, _ in self.asked]
        self.pointer, self.tmux_mode, self.dead, self.pane, self.pid = 1, "0", "0", PANE, "501"
        self.calls, self.keys, self.targets, self.rows, self.took = [], [], [], [], {}
        self.record = [meta(), started(), *([] if cwd is None else [context(cwd)]),  # the turn's own directory
                       *(call(call_id, **arguments) for call_id, arguments in self.asked)]
        self.on_key, self.fail, self.lines = None, set(), None
        self.path = self.save()

    @property
    def open(self):
        return bool(self.queue)

    def arguments(self, call_id=None):
        return dict(self.asked)[call_id or self.queue[0]]

    def shown(self):
        if self.lines is not None:
            return self.lines
        if not self.open:
            return list(COMPOSER)
        arguments = self.arguments()
        return approval_screen(approval(arguments, self.pointer, **self.drawn), arguments["cmd"].split("\n")[0])

    def choose(self, row):
        last = len(approval_rows(self.arguments(), None))
        self.pointer = 1                                              # the next dialog opens on Yes
        if row == last:                                               # No: the turn is interrupted
            self.took[self.queue[0]] = "no"
            self.queue = []
            self.record += [*(output(call_id, ABORTED) for call_id, _ in self.asked), aborted()]
            return self.save()
        self.took[self.queue.pop(0)] = "yes" if row == 1 else "standing"
        if not self.queue and not self.runs:
            self.record += [*(output(call_id, RAN) for call_id, _ in self.asked), other(), complete()]
            self.save()

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.tmux_mode != "0":
            return
        rows = len(approval_rows(self.arguments(), None))
        if key == "Down":
            self.pointer = self.pointer % rows + 1
        elif key == "Up":
            self.pointer = (self.pointer - 2) % rows + 1
        elif key == "Enter":
            return self.choose(self.pointer)
        self.rows.append(self.pointer)
