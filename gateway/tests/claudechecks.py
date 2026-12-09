"""A Claude session's pane with the dialog of a question that takes several options in it (CC-179), for the tests
that answer one: drawn and moved by the fixture fleet's own dialog (`devfleet.choicepanes.Dialog`), which
`test_claudechecks` holds to the real captures of `fixtures/claude_checks.json`, line for line and key by key."""
from agent_inbox.devfleet import choicepanes
from agent_inbox.executors.native import REMOTE_STEP
from tests.claudeboxes import screen
from tests.test_claude_answer import CLAUDE_ID, Dialog, ask, asst, prompt
from tests.test_native_answer import answered

MANY = {"question": "Which of the made-up fixtures shall the index keep, of the three that the last run of the "
                    "bench left behind in its scratch directory?", "header": "Fixtures", "multiSelect": True,
        "options": [{"label": "Alpha notes", "description": "The first made-up fixture."},
                    {"label": "Beta ledger", "description": "The second made-up fixture."},
                    {"label": "Gamma index", "description": "The third made-up fixture."}]}
ONE = {"question": "And which made-up colour shall the fixture's banner take, of the two that the theme has?",
       "header": "Colour", "multiSelect": False,
       "options": [{"label": "Plain", "description": "No pattern."}, {"label": "Striped", "description": "Stripes."}]}


def result(call_id, questions, answers, *, error=False):
    """The line that Claude Code writes when its dialog is submitted, as a real one had it."""
    text = "User has answered your questions: " + ", ".join(f'"{q}"="{a}"' for q, a in (answers or {}).items())
    block = {"type": "tool_result", "content": text, "tool_use_id": call_id}
    if error:
        block["is_error"] = True
    entry = {"parentUuid": "p", "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID,
             "message": {"role": "user", "content": [block]}, "uuid": "u", "timestamp": "2026-11-30T02:11:00.000Z"}
    if answers is not None:
        entry["toolUseResult"] = {"questions": questions, "answers": answers, "annotations": {}}
    return entry


class Boxes(Dialog):
    """`Dialog`, for a call whose dialog has boxes: one question that takes several options, or several questions
    of which one does. `dialog` is the fixture's own (`choicepanes.Dialog`), 200 columns wide; a digit toggles,
    Down and Up move, Enter takes the row, and the review's Enter writes the call's result."""

    def __init__(self, root, *, questions=(MANY,), call_id="toolu_q", far=False):
        super().__init__(root, question=questions[0], call_id=call_id, far=far)
        self.questions = list(questions)
        self.dialog = choicepanes.Dialog(self.questions, width=200)
        self.entries = [prompt(), asst(ask(call_id, self.questions))]
        self.written = lambda answers: [result(self.call_id, self.questions, answers)]
        self.path = self.save()

    def shown(self):
        if not self.open:
            return super().shown()
        return screen(self.drawn or self.dialog.lines())

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.mode != "0":
            return
        self.dialog.key(key)
        if self.dialog.done is not None:
            if self.dialog.done == "submitted":
                self.entries += self.written(self.dialog.answers)
                self.save()
            self.open = False

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        words = argv[10:]
        if stdin == REMOTE_STEP and words[0] == "digit":
            self.calls.append((list(argv), stdin))
            self.aimed(words[2])
            if "digit" in self.fail:
                return answered({"state": "failed"})
            self.press(words[3])
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)
