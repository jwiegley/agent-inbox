"""pi-goal-x's questionnaire frame for a question of one choice, drawn as pi-goal-x 0.37.1 draws it
(`questionnaire/render.ts`), and a Pi session whose `codemode` call waits on such a dialog, for the tests that read
it and answer it (CC-231: `tests.test_select_dialog`, `tests.test_select_answer`, `tests.test_select_approve`).
pi-goal-x is not run: `tests.test_selectbox` holds this drawing to the real captures of its proposal dialog
(`fixtures/goal_draft.json`) and of its questionnaire (`fixtures/goal_dialogs.json`), line for line. Every word
here is made up, the captures' words among them."""
import dataclasses
import json
from pathlib import Path

from agent_inbox.executors import native
from agent_inbox.executors.native import REMOTE_TYPE, REMOTE_TYPE_END, type_argv
from agent_inbox.readers import pinative
from agent_inbox.readers.run import TextResult
from tests.test_native_answer import PANE, answered
from tests.test_pinative import header, user
from tests.wardenboxes import NAME, WardenPane, calling, composer, ran

FIXTURES = Path(__file__).parent / "fixtures"
DRAFTS = json.loads((FIXTURES / "goal_draft.json").read_text())["screens"]
QUESTS = json.loads((FIXTURES / "goal_dialogs.json").read_text())["panes"]
RULE = "\u2500"
ABOVE = ("", " Automatic continuation: disabled", "", "")  # what Pi shows over the dialog, as the captures have it
FOOT = ("/home/dev/scratch/proj", "\u219372 W3.4k CH0.0% 1.7%/200k (auto)" + " " * 81 + "faux-1")
AUDITOR = {True: " \u25cf Auditor enabled  (press 'a' to toggle)", False: " \u25cb Auditor disabled  (press 'a' to toggle)"}
HINT, AUDITOR_HINT = " \u2191\u2193 navigate \u2022 Enter select \u2022 Esc cancel", " \u2022 a toggle auditor"
OWN = "Write your own answer..."
STAR, DASH = " \u2605", " \u2014 "
CUT = "\u2026"  # the last column of a line that pi-goal-x cut to the pane's width
SCRIPTED = "Script completed\nOutput:\n"  # what the `codemode` call's result says once its script has ended


@dataclasses.dataclass
class Dialog:
    """What a dialog of the frame says: its question, its context's lines, its options, each a title and a
    description or None, the recommended one from 1, whether a row of his own answer follows them, and its
    auditor's line, True or False, None for a dialog that draws none. `opens`, the row that the pointer opens on."""
    question: str
    context: tuple[str, ...]
    options: tuple[tuple[str, str | None], ...]
    recommended: int | None = None
    own: bool = False
    auditor: bool | None = None

    @property
    def rows(self) -> int:
        return len(self.options) + self.own

    @property
    def opens(self) -> int:
        return self.recommended or 1


def _capture(name: str) -> list[str]:
    return list(DRAFTS[name])


# pi-goal-x's proposal of a goal draft, as `draft-40-p1` captured it: its words are the capture's, made up there
DRAFT_CONTEXT = tuple(_capture("draft-40-p1")[6:29])
DRAFT_OPTIONS = (("Confirm", "create this goal now"), ("Continue chatting", "keep refining"),
                 ("Cancel", "discard this draft"))
DRAFT = Dialog("Confirm Goal Draft", DRAFT_CONTEXT, DRAFT_OPTIONS, recommended=1, auditor=True)
SISYPHUS = dataclasses.replace(DRAFT, question="Confirm Sisyphus Goal Draft")
# And pi-goal-x's questionnaire of one question, as `one-open` captured it
QUEST = Dialog("Which fixture store should the notes go to?",
               ("The notes are three made-up pages.", "", "Only one store is indexed."),
               (("The scratch store", None), ("The archive store", None), ("Both stores", None)),
               recommended=2, own=True)
CODE = 'const r = await tools.propose_goal_draft({objective: "Tidy the scratch fixture store."});\nreturn r;'


def cut(line: str, width: int) -> str:
    """`line` as pi-goal-x's questionnaire draws a line of its own in a pane of `width` columns (`render.ts`,
    `add`, by pi-tui's `truncateToWidth`): where it is wider, its first columns and CUT in the last."""
    return line if len(line) <= width else line[:width - 1] + CUT


def frame(dialog: Dialog, pointer: int, *, width: int = 120) -> list[str]:
    """The dialog's lines from its top rule to its closing rule, the pointer on the row `pointer`, in a pane of
    `width` columns: the auditor's line and the keys' cut to it as pi-goal-x cuts them (`cut`), the question's and
    the rows', which pi-goal-x wraps, fitting it, and the context's as `dialog` has them."""
    labels = [title if description is None else f"{title}{DASH}{description}" for title, description in dialog.options]
    rows = [("> " if number == pointer else "  ") + f"{number}. {label}" + (STAR if number == dialog.recommended else "")
            for number, label in enumerate([*labels, *([OWN] if dialog.own else [])], 1)]
    assert all(len(line) <= width for line in (f" {dialog.question}", *rows)), "lines that pi-goal-x wraps"
    toggle = [cut(AUDITOR[dialog.auditor], width), ""] if dialog.auditor is not None else []
    keys = cut(HINT + (AUDITOR_HINT if dialog.auditor is not None else ""), width)
    return [RULE * width, f" {dialog.question}", *dialog.context, *toggle, "", *rows, "", keys, RULE * width]


def screen(drawn: list[str], *, above: tuple[str, ...] = ABOVE, foot: tuple[str, ...] = FOOT) -> list[str]:
    """A pane's lines with the dialog `drawn` in it, what Pi shows above it and Pi's own foot under it."""
    return [*above, *drawn, *foot]


def script(call_id: str = "k1", code: str = CODE) -> dict:
    """A `codemode` call of the script `code`, as the record holds one."""
    return {"type": "toolCall", "id": call_id, "name": "codemode", "arguments": {"code": code}}


class SelectPane(WardenPane):
    """A Pi session whose `codemode` call `block` waits on `dialog`, moved by the keys as pi-goal-x's
    questionnaire moves (`questionnaire/keys.ts`): Down and Up move the pointer a row and never go round; `a`
    toggles the auditor of a dialog that draws one; Enter on an option's row takes it, writes the call's result
    (unless `runs`, a script that goes on), and leaves the pane with `then`, the script's next dialog, or with none.
    Every key in `deaf` does nothing. The other keys of `WardenPane`'s are refused, and so is every text: the one
    literal key that may be sent is `a`. `chosen` is each row taken, with what the auditor's line then said;
    `on_look` is called with each look's number before the look is drawn."""

    def __init__(self, root, dialog: Dialog | None = DRAFT, *, block: dict | None = None, pointer: int | None = None,
                 far: bool = False, runs: bool = False, then: Dialog | None = None, deaf: tuple[str, ...] = (),
                 width: int = 120, before: tuple = ()):
        block = block or script()
        super().__init__(root, block, far=far, held=[], runs=runs)
        self.dialog, self.then, self.deaf, self.width = dialog, then, set(deaf), width
        self.pointer = dialog.opens if pointer is None and dialog is not None else pointer
        self.chosen, self.looked, self.on_look = [], 0, None
        self.entries = [header(), *before, user("Do the scripted step."), calling(block)]
        self.save()

    @property
    def open(self):
        return self.dialog is not None

    def shown(self):
        if self.lines is not None:
            return self.lines
        if not self.open:
            return composer()
        return screen(frame(self.dialog, self.pointer, width=self.width))

    def look(self):
        self.looked += 1
        if self.on_look is not None:
            self.on_look(self.looked)
        return super().look()

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.tmux_mode != "0" or key in self.deaf:
            return
        if key == "Down":
            self.pointer = min(self.dialog.rows, self.pointer + 1)
        elif key == "Up":
            self.pointer = max(1, self.pointer - 1)
        elif key == "a" and self.dialog.auditor is not None:
            self.dialog = dataclasses.replace(self.dialog, auditor=not self.dialog.auditor)
        elif key == "Enter" and self.pointer <= len(self.dialog.options):
            self.chosen.append((self.pointer, self.dialog.auditor))
            self.dialog, self.then = self.then, None
            self.pointer = None if self.dialog is None else self.dialog.opens
            if self.dialog is None and not self.runs:
                self.entries.append(ran(self.blocks[0]["id"], "codemode", SCRIPTED))
                self.save()

    async def local(self, argv, *, timeout, env=None, quiet=False):
        if argv[2] == "send-keys" and "-l" in argv:  # the auditor's own key, and no text ever
            self.calls.append((list(argv), None))
            assert not self.far and timeout == native.TMUX_TIMEOUT_S and env is None
            assert argv == type_argv(PANE, "a"), argv
            self.aimed(PANE)
            self.press("a")
            return TextResult(0, "", False)
        return await super().local(argv, timeout=timeout, env=env, quiet=quiet)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        if isinstance(stdin, str) and stdin.startswith(REMOTE_TYPE):  # the auditor's own key, by the type step
            self.calls.append((list(argv), stdin))
            assert self.far and argv[:6] == [pinative.SSH, "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10"]
            assert argv[10:] == ["type", NAME, PANE] and stdin == REMOTE_TYPE + "a" + REMOTE_TYPE_END, (argv, stdin)
            self.aimed(PANE)
            self.press("a")
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)
