"""pi-goal-x's questionnaire and its task list confirmation in a Pi session's pane, for the tests that read them
and answer them: the screens are the real captures of `fixtures/goal_dialogs.json`, shown one after another as
the keys moved the real dialogs, and the calls are the ones that were captured."""
import json
from pathlib import Path

from tests.test_pinative import header, user
from tests.wardenboxes import WardenPane, calling, ran

FIXTURES = Path(__file__).parent / "fixtures"
PANES = json.loads((FIXTURES / "goal_dialogs.json").read_text())["panes"]
ONE = {"question": "Which fixture store should the notes go to?",
       "options": ["The scratch store", "The archive store", "Both stores"], "recommended": 1,
       "context": "The notes are three made-up pages.\n\nOnly one store is indexed."}
MANY = [{"question": "Which fixture store should the notes go to?",
         "options": ["The scratch store", "The archive store"], "recommended": 0},
        {"question": "What should the page be called?"},
        {"question": "Keep the old pages?", "options": ["Keep them", "Remove them"], "allow_custom": False,
         "context": "Removing them cannot be undone in the fixture."}]
TASKS = [{"id": "t1", "title": "Write the index page"}, {"id": "t2", "title": "Run the fixture's checks"},
         {"id": "t2a", "title": "Check the links", "parent_id": "t2"}]
THIRTY = [{"id": f"t{n}", "title": f"Made-up step {n} of the fixture's plan"} for n in range(1, 31)]
DRAFT = {"type": "custom", "customType": "pi-goal-draft", "timestamp": "2026-11-30T02:09:00.000Z",
         "data": {"version": 1, "mode": "goal", "seed": "Tidy the fixture notes into one page",
                  "startedAt": "2026-11-30T02:09:00.000Z", "auditorEnabled": True}}
ONE_ANSWERS = "**Q:** Which fixture store should the notes go to?\nThe notes are three made-up pages.\n\nOnly one " \
              "store is indexed.\nOptions: The scratch store / The archive store / Both stores\n**A:** {answer}"
CANCELLED = "The user cancelled the questionnaire. Continue drafting conversationally."
KEPT, SET = "Task list kept unchanged.", "Task list set and confirmed. 3 tasks."


def screen(name, size="120x50"):
    return list(next(run["screen"] for run in PANES[size] if run["name"] == name))


def recorded(name, size="120x50"):
    return next(run["entries"] for run in PANES[size] if run["name"] == name)


def quest(call_id="q1", *questions):
    return {"type": "toolCall", "id": call_id, "name": "goal_questionnaire",
            "arguments": {"questions": list(questions) or [ONE]}}


def tasks(call_id="s1", listed=None, **more):
    return {"type": "toolCall", "id": call_id, "name": "set_goal_tasks",
            "arguments": {"tasks": TASKS if listed is None else listed, **more}}


# What each key does to each captured screen: the screen that follows, or the result that the tool then writes.
ONE_KEYS = {"one-up-up": {"Down": "one-open", "Up": "one-up-up",
                          "Enter": ONE_ANSWERS.format(answer="The scratch store")},
            "one-open": {"Down": "one-down", "Up": "one-up-up",
                         "Enter": ONE_ANSWERS.format(answer="The archive store")},
            "one-down": {"Down": "one-bottom", "Up": "one-open", "Enter": ONE_ANSWERS.format(answer="Both stores")},
            "one-bottom": {"Down": "one-bottom", "Up": "one-down", "Enter": "own-editor"},
            "own-editor": {}}
MANY_KEYS = {"many-open": {"Enter": "many-q2-editor"}, "many-q2-editor": {},
             "many-q3": {"Enter": "many-submit"},
             "many-submit": {"Enter": "**Q:** ...\n**A:** The scratch store\n\n---\n\n**Q:** ...\n**A:** Fixture "
                                      "notes, one page\n\n---\n\n**Q:** ...\n**A:** Remove them"},
             "many-submit-unanswered": {}}
TASKS_KEYS = {"tasks-open": {"Down": "tasks-down", "Up": "tasks-down", "Enter": SET},
              "tasks-down": {"Down": "tasks-open", "Up": "tasks-open", "Enter": KEPT}}


class GoalPane(WardenPane):
    """A Pi session stopped in one of pi-goal-x's two dialogs: `block` is the call that opened it, `keys` what
    each key does to each screen (ONE_KEYS, MANY_KEYS, TASKS_KEYS), and `at` the screen that it shows. Enter
    on a row that answers the call writes the tool's result to the record and leaves the pane with no dialog.
    Every key but Down, Up and Enter is refused, as in the pane that this one is made of."""

    def __init__(self, root, block, keys, at, *, far=False, draft=True, size="120x50"):
        super().__init__(root, block, far=far, held=[])
        self.table, self.at, self.size = keys, at, size
        self.entries = [header(), *([DRAFT] if draft else []), user("Do the scripted step."), calling(block)]
        self.save()

    @property
    def open(self):
        return self.at is not None

    def shown(self):
        if self.lines is not None:
            return self.lines
        return screen(self.at or "cancelled", self.size)

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.tmux_mode != "0":
            return
        to = self.table[self.at].get(key)
        if to is None:
            return
        if to in self.table or to in ("own-editor", "many-q2-editor"):
            self.at = to
            return
        self.at = None
        self.entries.append(ran(self.blocks[0]["id"], self.blocks[0]["name"], to))
        self.save()

