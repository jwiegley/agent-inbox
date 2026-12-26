"""A Pi session's pane at its prompt, as the gateway's tmux commands meet it, for the tests of what is put into Pi's own
editor (CC-235; `executors.conductor._into_editor`): the editor between its two rules with the terminal's cursor at the
end of its text, as `fixtures/pi_editor.json` has it of a real Pi, or a dialog that has the cursor in its place. It
takes a look, the one paste, the Enter that goes only while the cursor stands where a look saw it, and a plain Enter
into a dialog, here and by the scripts of another host, and any other command fails the test."""
from agent_inbox.executors.native import REMOTE_STEP, enter_argv, key_argv, look_argv, paste_argv, remote_type_stdin
from agent_inbox.executors.pibox import cells
from agent_inbox.readers.run import RunResult, TextResult

RULE = "\u2500" * 100
AT_WORK = "\u2500\u2500 \u280b Working " + "\u2500" * 86
FOOT = ["~/made-up (main)", "2.4%/200k (auto)" + " " * 78 + "faux-1"]


class PiEditor:
    """`draft` is what stands in the editor and `dialog` the lines of whatever takes the keys instead, None for
    nothing; `entered` the texts that an Enter sent, each told to `on_enter`; `did` the name of each command: `look`,
    `paste`, `enter`, `moved` for an Enter that found the cursor elsewhere, or `key` for one that
    goes into the dialog, which `on_key` is told. `before` is called with that name before the command does anything, so that a test may change the pane
    between two of them. `fail` names commands that fail, `unheard` those that are done and whose answer is lost, and
    `lost` says that a paste shows nothing."""

    def __init__(self, pane: str = "%7", *, working: bool = False) -> None:
        self.pane, self.working, self.draft, self.dialog, self.mode = pane, working, "", None, "0 0"
        self.entered, self.did, self.fail, self.unheard, self.lost = [], [], set(), set(), False
        self.on_enter, self.on_key, self.before = lambda text: None, lambda: None, lambda name: None

    def cursor(self) -> str:
        if self.dialog is not None:
            return f"0.{len(self.dialog) - 1}"
        lines = self.draft.split("\n")
        return f"{1 + cells(lines[-1])}.{3 + len(lines)}"

    def look(self) -> list[str]:
        """The lines of a look: its flags, then the screen."""
        shown = [f" {line}".rstrip() for line in self.draft.split("\n")]
        screen = self.dialog if self.dialog is not None else [
            "", " Said before.", "", AT_WORK if self.working else RULE, *shown, RULE, *FOOT]
        return [f"{self.mode} {self.pane} {self.cursor()}", *screen]

    def _begin(self, name: str) -> bool:
        self.did.append(name)
        self.before(name)
        return name not in self.fail

    def _pasted(self, text: str) -> None:
        if self.dialog is None and not self.lost and self.mode == "0 0":
            self.draft += text

    def _enter(self, at: str) -> bool:
        if at != self.cursor() or self.mode != "0 0":
            self.did[-1] = "moved"
            return False
        if self.dialog is not None:
            self.did[-1] = "key"
            self.on_key()
            return True
        text, self.draft = self.draft, ""
        self.entered.append(text)
        self.on_enter(text)
        return True

    async def local(self, argv, *, timeout, env=None, quiet=False) -> TextResult:
        said = lambda ok, text="": TextResult(0 if ok else 1, text if ok else "", False)
        if argv[2] == "display-message":
            assert argv == look_argv(argv[5]) and argv[5] in (self.pane, look_argv(argv[5])[5])
            return said(self._begin("look"), "\n".join(self.look()) + "\n")
        if argv[2] == "has-session":
            text = argv[10][:-2] + ";" if argv[10].endswith("\\;") else argv[10]
            assert argv == paste_argv(self.pane, text), argv
            ok = self._begin("paste")
            self._pasted(text)
            return said(ok and "paste" not in self.unheard)
        if argv == key_argv(self.pane, "Enter"):
            ok = self._begin("key")
            self.on_key()
            return said(ok)
        assert argv[2] == "if-shell", argv                            # no other key but the Enter that may not go
        at = argv[6].removesuffix("}").rpartition(",0.")[2]
        assert argv == enter_argv(self.pane, at), argv
        if not self._begin("enter"):
            return said(False)
        went = self._enter(at)
        return said("enter" not in self.unheard, "" if went else "moved\n")

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None) -> RunResult:
        """The same by the scripts of another host, given to `ssh`."""
        step, words = argv[10], argv[11:]
        seen = lambda: {"state": "seen", "screen": [*self.look(), ""]}
        if step == "paste":
            mark, _, rest = stdin.partition("<<'")[2].partition("'\n")
            text = rest.rpartition(f"\n{mark}\n")[0]
            assert stdin == remote_type_stdin(text, "paste") and words[1:] == [self.pane], argv
            ok = self._begin("paste")
            self._pasted(text)
            return RunResult(0, seen() if ok else {"state": "failed"}, 1, "", False)
        assert stdin == REMOTE_STEP and step in ("look", "enter"), argv
        if not self._begin("key" if step == "enter" and len(words) == 2 else step):
            return RunResult(255, None, 1, "", False)
        if step == "look":
            return RunResult(0, seen(), 1, "", False)
        assert words[1] == self.pane and len(words) in (2, 3), argv
        went = self._enter(words[2]) if len(words) == 3 else self.on_key() is None
        return RunResult(255 if "enter" in self.unheard else 0, {"state": "sent" if went else "moved"}, 1, "", False)
