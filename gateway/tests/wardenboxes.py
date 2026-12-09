"""pi-warden's approval dialog, drawn as pi-warden 2.6.1 draws it in a Pi 1.8.0 pane, and a Pi session stopped in
it, for the tests that read it and move its pointer (`tests.test_warden_dialog`). pi-warden's source is not run:
`test_the_drawing_is_the_captured_dialog_line_for_line` holds this drawing to the real captures of
`fixtures/warden_confirm.json`."""
import json

from agent_inbox.executors import native
from agent_inbox.executors.native import REMOTE_STEP, key_argv, look_argv, remote_step_argv, target_of
from agent_inbox.readers import pinative
from agent_inbox.readers.run import RunResult, TextResult
from tests.test_native_answer import PANE, answered
from tests.test_piasks import PI, SID
from tests.test_pinative import entry, header, user
from tests.test_pinative import write as write_file

RULE = "\u2500"
HINT = " \u2191\u2193 navigate  enter select  escape/ctrl+c cancel"
JUDGMENTS = "Judgments are model output, not authorization. Yes runs the tool; No blocks it and tells the agent."
WHY = "destructive: git clean (removes untracked files)"
NAME = PI.tmux_session
# Pi's own two lines under the dialog: the directory and the model's line
FOOT = ("/home/dev/scratch/proj", "\u21938 W1.7k CH0.0% 0.8%/200k (auto)" + " " * 82 + "faux-1")
ABOVE = ("", " $ git clean -fd", "", "", "CONFIRM  action warden held bash action \u2014 " + WHY)


def rows(pointer: int | None) -> list[str]:
    """The two rows, the pointer before the row `pointer`, before none for None."""
    return [f"{' \u2192 ' if number == pointer else '   '}{label}" for number, label in enumerate(("Yes", "No"), 1)]


def dialog(tool: str = "bash", body: tuple[str, ...] = ("git clean -fd",), pointer: int | None = 1, *, why: str = WHY,
           jev: str | None = None, width: int = 120, title: str | None = None) -> list[str]:
    """The dialog's lines, from the rule above its title to its closing rule: `body` is what pi-warden says of
    the call, a line each as the pane draws them; `jev` a judge's line, where one judged."""
    said = [*body, "", f"Why: {why}", *([jev] if jev else []), JUDGMENTS]
    return [RULE * width, "", f" warden: allow this {tool} call?" if title is None else title,
            *(f" {line}" if line else "" for line in said), "", *rows(pointer), "", HINT, "", RULE * width]


def screen(drawn: list[str], *, above: tuple[str, ...] = ABOVE, foot: tuple[str, ...] = FOOT) -> list[str]:
    """A pane's lines with the dialog `drawn` in it: what Pi shows above it, the dialog, and Pi's own foot."""
    return [*above, *drawn, *foot]


def composer(*, width: int = 120, above: tuple[str, ...] = ABOVE, foot: tuple[str, ...] = FOOT) -> list[str]:
    """A pane's lines with no dialog: Pi's editor between its two rules, and the foot."""
    return [*above, RULE * width, "", RULE * width, *foot]


def call(call_id: str = "c1", name: str = "bash", **arguments) -> dict:
    return {"type": "toolCall", "id": call_id, "name": name, "arguments": arguments or {"command": "git clean -fd"}}


def calling(*blocks: dict, at: str = "2026-11-30T02:10:00.000Z") -> dict:
    """The assistant's message that makes the calls `blocks`, as the record holds one while its tools run."""
    return entry({"role": "assistant", "content": list(blocks), "stopReason": "toolUse"}, at)


def declined(call_id: str, tool: str = "bash", why: str = WHY) -> dict:
    """pi-warden's result of a call that the user declined in its dialog, as the capture has it."""
    text = (f"pi-warden: the user declined this {tool} call ({why}). Do not retry it unchanged; ask the user how "
            "to proceed.")
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": tool,
                  "content": [{"type": "text", "text": text}], "details": {}, "isError": True})


def ran(call_id: str, tool: str = "bash", text: str = "Removing victim.txt\n") -> dict:
    """A tool's own result, as the capture has one of a call that ran."""
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": tool,
                  "content": [{"type": "text", "text": text}], "isError": False, "durationMs": 14})


def body_of(block: dict) -> tuple[str, ...]:
    """What the dialog says of the call `block`, a line each, in a pane wide enough for it."""
    arguments = block["arguments"]
    if "command" in arguments:
        command = arguments["command"]
        return tuple((command if len(command) <= 500 else command[:500] + "\u2026").split("\n"))
    return (f"{block['name']} {arguments['path']}",)


class WardenPane:
    """A Pi session's pane with pi-warden's dialog in it, moved by the keys as the real one was seen to move (the
    fixture's captures), and the session's file. The session made `blocks`, tool calls of one message, and
    pi-warden holds each of `held` (all of them, by default) in a dialog, one after the other. Down moves the
    pointer to No and Up to Yes, and neither goes round; Enter takes the pointed row. As the real one: every
    result of the message is written only once its last dialog is answered, a declined call's as pi-warden
    writes it and an approved one's as its tool does, unless `runs` says that the approved command is still at
    work. Escape, Ctrl-C and every other key are refused here: none may ever be sent. `calls` are the argv of
    every command, tmux's or ssh's, with what was given on its standard input."""

    def __init__(self, root, *blocks, far=False, held=None, runs=False, **drawn):
        self.root, self.far, self.drawn, self.runs = root, far, drawn, runs
        self.blocks = list(blocks) or [call()]
        self.queue = [block["id"] for block in self.blocks] if held is None else list(held)
        self.pointer, self.tmux_mode, self.dead, self.pane = 1, "0", "0", PANE
        self.calls, self.keys, self.targets, self.answers = [], [], [], {}
        self.entries = [header(), user("Do the scripted step."), calling(*self.blocks)]
        self.on_key = None  # called with each key before it takes effect; True from it swallows the key
        self.fail = set()  # the steps whose command fails: `look`, `down`, `up`, `enter`, `record`
        self.lines = None  # other lines, shown in place of the dialog's
        self.save()

    def save(self):
        write_file(self.root, SID, entries=self.entries)

    @property
    def open(self):
        return bool(self.queue)

    def block(self, call_id=None):
        return next(one for one in self.blocks if one["id"] == (call_id or self.queue[0]))

    def shown(self):
        if self.lines is not None:
            return self.lines
        if not self.open:
            return composer()
        block = self.block()
        return screen(dialog(block["name"], body_of(block), self.pointer, **self.drawn))

    def choose(self, row):
        self.answers[self.queue.pop(0)] = row
        self.pointer = 1                                              # the next dialog opens on Yes
        if self.queue:
            return                                                    # every result waits for the last dialog
        for block in self.blocks:
            took = self.answers.get(block["id"], 1)                   # a call that was never held ran
            if took == 2:
                self.entries.append(declined(block["id"], block["name"]))
            elif not self.runs:
                self.entries.append(ran(block["id"], block["name"]))
        self.save()

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.tmux_mode != "0":
            return
        if key == "Down":
            self.pointer = 2
        elif key == "Up":
            self.pointer = 1
        elif key == "Enter":
            self.choose(self.pointer)

    def look(self):
        return [f"{self.tmux_mode} {self.dead} {self.pane}", *self.shown()]

    def aimed(self, target, look=False):
        self.targets.append(target)
        assert target == PANE or (look and target == target_of(NAME)), self.targets

    async def local(self, argv, *, timeout, env=None, quiet=False):
        self.calls.append((list(argv), None))
        assert not self.far, "a session of another host is reached by no local command"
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

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        self.calls.append((list(argv), stdin))
        assert self.far, "a session of this host is reached by no ssh command"
        assert argv[:6] == [pinative.SSH, "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10"]
        assert argv[6:10] == ["builder@clio", "sh", "-s", "--"] and max_stdout is not None
        words = argv[10:]
        if stdin == pinative.REMOTE_SCRIPT:
            assert words[0].split(":")[0] == SID and len(words) == 1
            if "record" in self.fail:
                return RunResult(255, None, 0, "", False)
            raw = [json.dumps(one) for one in self.entries]
            size = sum(len(one) + 1 for one in raw)
            if words[0] == f"{SID}:{size}":                           # the reader's later round names the size it has
                return answered({SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": size}})
            return answered({SID: {"file": ["f.jsonl", ""], "state": "read", "size": size, "head": [raw[0], ""],
                                   "tail": [*raw[1:], ""]}})
        assert stdin == REMOTE_STEP and words[1] == NAME and argv == remote_step_argv("builder@clio", *words)
        step = words[0]
        assert step in ("look", "down", "up", "enter"), step          # and no other step, ever
        self.aimed(target_of(NAME) if words[2] == "-" else words[2], look=step == "look")
        if step in self.fail:
            return answered({"state": "failed"})
        if step != "look":
            self.press(step.capitalize())
        return answered({"state": "sent"} if step == "enter" else {"state": "seen", "screen": [*self.look(), ""]})
