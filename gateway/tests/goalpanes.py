"""pi-goal-x's questionnaire and its task list confirmation in a Pi session's pane, for the tests that read them
and answer them: the screens are the real captures of `fixtures/goal_dialogs.json`, shown one after another as
the keys moved the real dialogs, and the calls are the ones that were captured. The task list as hera's installed
build draws it since 2026-12-06, a page of four lines at a time, is `fixtures/goal_tasks_paged.json`'s (CC-171):
`paged` and the keys' tables after FIRST_KEYS."""
import json
from pathlib import Path

from tests import livebuilds
from tests.test_pinative import header, user
from tests.wardenboxes import WardenPane, calling, ran

FIXTURES = Path(__file__).parent / "fixtures"
PANES = json.loads((FIXTURES / "goal_dialogs.json").read_text())["panes"]
PAGED_FILE = json.loads((FIXTURES / "goal_tasks_paged.json").read_text())
PAGED, SMALL_PANES = PAGED_FILE["panes"], PAGED_FILE["small"]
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
# The lists of the paged captures besides: words that are not ASCII alone, a contract, a lightweight parent, quotes,
# a backslash and runs of spaces; and a list of two
WIDE = [{"id": "w1", "title": "Move the notes \u2192 the archive store",
         "verification_contract": "The index lists all three pages"},
        {"id": "w2", "title": "Caf\u00e9 page \u2014 check the accents\u2026", "lightweight_subtasks": True},
        {"id": "w2a", "title": "\u6f22\u5b57\u306e\u30da\u30fc\u30b8\u3092\u78ba\u304b\u3081\u308b fixture page",
         "parent_id": "w2"},
        {"id": "w3", "title": "Mark it done \u2705 and say \"so\" with a back\\slash"},
        {"id": "w4", "title": "A  title   with    runs     of      spaces       in        it         here"}]
TWO = [{"id": "t1", "title": "Write the index page"}, {"id": "t9", "title": "Sweep the scratch store"}]
DRAFT = {"type": "custom", "customType": "pi-goal-draft", "timestamp": "2026-11-30T02:09:00.000Z",
         "data": {"version": 1, "mode": "goal", "seed": "Tidy the fixture notes into one page",
                  "startedAt": "2026-11-30T02:09:00.000Z", "auditorEnabled": True}}
ONE_ANSWERS = "**Q:** Which fixture store should the notes go to?\nThe notes are three made-up pages.\n\nOnly one " \
              "store is indexed.\nOptions: The scratch store / The archive store / Both stores\n**A:** {answer}"
CANCELLED = "The user cancelled the questionnaire. Continue drafting conversationally."
KEPT, SET = "Task list kept unchanged.", "Task list set and confirmed. 3 tasks."


# Which build of pi-goal-x a live case runs (CC-171; `tests/test_goal_dialogs_live.py`, `tests/test_goal_live.py`)
PACKAGE, EXTENSION, NAMED = "pi-goal-x", "share/pi-packages/pi-goal-x/extensions/goal.ts", "AGENT_INBOX_GOAL_LIVE_EXT"


def live_extension() -> str | None:
    """The `goal.ts` that a real-program case of pi-goal-x's dialogs runs: the one that AGENT_INBOX_GOAL_LIVE_EXT
    names, for a run against a build that is not installed; else the running system's own, asked of the system
    and never taken from the store by name (`tests.livebuilds`)."""
    return livebuilds.live_build(PACKAGE, EXTENSION, NAMED)


def screen(name, size="120x50"):
    return list(next(run["screen"] for run in PANES[size] if run["name"] == name))


def paged(name, size="120x50"):
    """The screen of the run `name` of the paged captures; of a small pane's one run where `size` is one's."""
    return list(next(run["screen"] for run in (PAGED.get(size) or SMALL_PANES[size]) if run["name"] == name))


def paged_recorded(name, size="120x50"):
    return next(run["entries"] for run in (PAGED.get(size) or SMALL_PANES[size]) if run["name"] == name)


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
# The paged captures: the three tasks over no list, three pages; and the same with `block_completion`. Enter on the
# first row of a page that is not the last opens the next page, its pointer on its first row again.
FIRST_KEYS = {"first-1": {"Down": "first-1-down", "Up": "first-1-down", "Enter": "first-2"},
              "first-1-down": {"Down": "first-1", "Up": "first-1", "Enter": KEPT},
              "first-2": {"Enter": "first-3"},
              "first-3": {"Down": "first-3-down", "Up": "first-3-down", "Enter": SET},
              "first-3-down": {"Down": "first-3", "Up": "first-3", "Enter": KEPT}}
GATED_KEYS = {"gated-1": {"Enter": "gated-2"}, "gated-2": {"Enter": "gated-3"},
              "gated-3": {"Enter": "Task list set and confirmed. 3 tasks. (blockCompletion enabled)"}}
ALLWIDE_SET = "Task list set and confirmed. 5 tasks. (blockCompletion enabled)"
ALLWIDE_KEYS = {**{f"allwide-{page}": {"Enter": f"allwide-{page + 1}"} for page in range(1, 5)},
                "allwide-5": {"Enter": ALLWIDE_SET}}

# What the record says of the goal's own tasks before a `set_goal_tasks` call (CC-176): the entry of a goal just
# made, which has none, and a result of one of pi-goal-x's tools, which carries the goal with its task list.
GOAL_ID = "mxce88tk-rxq25i"
OWN = [{"id": "t1", "title": "Write the index page", "status": "complete", "completedAt": "2026-12-06T22:08:50.141Z",
        "evidence": "written"},
       {"id": "t2", "title": "Run the fixture's checks", "status": "pending",
        "subtasks": [{"id": "t2a", "title": "Check the links", "status": "pending"}]}]
OWN_LINES = ('- "t1": "Write the index page" [complete] evidence: "written"',
             '- "t2": "Run the fixture\'s checks" [pending]', '  - "t2a": "Check the links" [pending]')


def focused(goal=GOAL_ID, reason="created"):
    """pi-goal-x's entry of the goal that the session is at: `created` for one just made."""
    return {"type": "custom", "id": "f0c05ed0", "parentId": None, "timestamp": "2026-11-30T02:09:30.000Z",
            "customType": "pi-goal-focus", "data": {"version": 1, "focusedGoalId": goal, "reason": reason}}


def goal_said(own=None, gate=False, *, goal=GOAL_ID, tool="update_goal_task", call_id="u1", text="Started t1."):
    """The result of one of pi-goal-x's tools, with the goal as the tool left it: its own tasks `own`, none for
    None, and its completion gate."""
    said = ran(call_id, tool, text)
    listed = {} if own is None else {"taskList": {"tasks": own, "blockCompletion": gate,
                                                  "proposedAt": "2026-12-06T22:08:48.027Z"}}
    said["message"]["details"] = {"version": 3, "goal": {
        "id": goal, "objective": "Tidy the fixture notes into one page", "status": "active", "revision": 6, **listed}}
    return said


class GoalPane(WardenPane):
    """A Pi session stopped in one of pi-goal-x's two dialogs: `block` is the call that opened it, `keys` what
    each key does to each screen (ONE_KEYS, MANY_KEYS, TASKS_KEYS), and `at` the screen that it shows. Enter
    on a row that answers the call writes the tool's result to the record and leaves the pane with no dialog.
    Every key but Down, Up and Enter is refused, as in the pane that this one is made of."""

    def __init__(self, root, block, keys, at, *, far=False, draft=True, size="120x50", screens=screen, before=()):
        super().__init__(root, block, far=far, held=[])
        self.table, self.at, self.size, self.screens = keys, at, size, screens
        self.entries = [header(), *before, *([DRAFT] if draft else []), user("Do the scripted step."),
                        calling(block)]
        self.save()

    @property
    def open(self):
        return self.at is not None

    def shown(self):
        if self.lines is not None:
            return self.lines
        return self.screens(self.at, self.size) if self.at else screen("cancelled", self.size)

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



# A review of any length, drawn a page at a time as the installed build's captured pages are (CC-176): the
# captures hold pages 1 to 5, 17 and 18 of the long one, and a walk needs every page of it. The drawing is held
# to the captures (`tests.test_goal_review`): each captured page reads, by the gateway's own reader of the box,
# as the same page drawn here.
_SIDE, _INNER, _LEFT = "\u2502", 62, " " * 18
_HINT = "  Enter to select  \u00b7  \u2191\u2193 to navigate  \u00b7  Esc = keep current t\u2026"
_ROWS = (("Next page", "Continue reviewing the task changes."),
         ("Confirm task list", "Replace the current task list with this structure."),
         ("Keep current tasks", "Leave the existing task list unchanged."))


def page_screen(body, page, pages, pointer=1):
    """A pane's lines that show the page `page` of `pages` of a review, its own lines `body`, the pointer on the
    row `pointer`."""
    def side(text=""):
        assert len(text) <= _INNER, text
        return _LEFT + _SIDE + text.ljust(_INNER) + _SIDE

    def rule(left="\u251c", right="\u2524"):
        return _LEFT + left + "\u2500" * _INNER + right
    rows = []
    for number, (label, description) in enumerate((_ROWS[1 if page == pages else 0], _ROWS[2]), 1):
        rows.append(side(("  \u25b8 " if number == pointer else "    ") + label))
        if number == pointer:
            rows.append(side("      " + description))
    lines = ["", " Proposing the task list.", "", rule("\u250c", "\u2510"),
             side(f"  Task list confirmation ({page}/{pages})"), rule(),
             *(side("  " + line if line else "") for line in body), rule(), *rows, rule(), side(_HINT),
             rule("\u2514", "\u2518"), ""]
    return lines + [""] * (48 - len(lines))


def review_screens(pages):
    """`screens(name, size)` for a GoalPane over a review whose pages are `pages`, each its lines: `p3` is page 3
    with the pointer on its first row and `p3d` on its second; and with `changed`, `{page: lines}`, those pages
    drawn with other lines than the review's."""
    def screens(name, size="120x50"):
        if name is None or name == "cancelled":
            return screen("cancelled", size)
        down = name.endswith("d")
        number = int(name[1:-1] if down else name[1:])
        body = screens.changed.get(number, pages[number - 1])
        return page_screen(body, number, len(pages), 2 if down else 1)
    screens.changed = {}
    return screens


def review_keys(count, result):
    """What each key does to each page of a review of `count` pages drawn so: Enter on the first row turns the
    page, and on the last page's writes `result`; either arrow puts the pointer on the other row; and Enter on
    the second row keeps the list."""
    keys = {}
    for number in range(1, count + 1):
        keys[f"p{number}"] = {"Enter": f"p{number + 1}" if number < count else result, "Down": f"p{number}d",
                              "Up": f"p{number}d"}
        keys[f"p{number}d"] = {"Enter": KEPT, "Down": f"p{number}", "Up": f"p{number}"}
    return keys
