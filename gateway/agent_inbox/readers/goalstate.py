"""The state of a Pi session's goal, read from the session's own record (John's word of 2026-12-04: "I can see
very clearly that tron-dsv41f is blocked (the pi-goal-x status reports it as such). Why is it showing up with a
green icon and Working?"). pi-goal-x keeps a goal in a file of the session's project, which the gateway does not
read, and draws it in a box above Pi's editor, which the gateway does not look at for this. But it also leaves the
goal's state in the session's record at the moments that matter, and the reader of Pi sessions takes the record's
tail already, here and on another host by its one command a round. Read as pi-goal-x 0.35.6 writes it in a Pi
1.8.0 session, from real captures (`tests/fixtures/goal_state.json`), and held to them (`tests.test_goal_state`).

**The states** are pi-goal-x's own five, in its words: `active`, `paused`, `blocked`, `budget_limited`,
`complete`. Any other word of that form that a later pi-goal-x writes is kept as it is; nothing that is no such
word is ever a state.

**What says the state**, each an entry of the record, the newest in the tail deciding:

- **the result of one of pi-goal-x's own tools** (TOOLS), whose `details` are `{"version": 3, "goal": {...}}`,
  the goal as the tool left it: its `status`, and for a state that is not `active` its `updatedAt`, which is
  when the tool set it. So `update_goal({status: "blocked"})`, which is how an agent says that it is blocked,
  leaves `blocked` as the record's last word for as long as the goal stays so: that result ends its turn. A
  `goal` of null says that the session has none.
- **a continuation event**, the `custom_message` `pi-goal-event` that pi-goal-x sends whenever a goal goes on by
  itself, at its making and at each `/goal-resume` among them: `details.status`, which is `active`.
- **the head of the goal's state as pi-goal-x last told it to the model**, a `custom` entry `pi-goal-live-tails`
  of the op `tail` and the kind `goal-state`, whose text BEGINS `[PI GOAL <STATE> goalId=<id>]`. It is written
  before a request to the model, so it says a pause by the user's own hand only where a request followed it.
  Nothing of that text but its head is read.
- **a focus entry**, `custom` `pi-goal-focus`: with no goal, the session has none now, unless the reason is
  `completed`, which follows the completing tool's own result and leaves `complete`; with another goal than the
  one last spoken of, nothing is known of the new one until it is spoken of.

A line of the record that cannot be read may be any of these, so after one nothing is known until the next.

**What the record does not say.** `/goal-pause` and `/goal-resume` write nothing to the record by themselves;
a resume shows at once by its continuation event, a pause by hand only as above. A goal whose last word is
further back than the tail is not known. Then there is no state, which is what is served: never a guess.

**Since.** The time at which the state began, where the record shows it: a tool's own `updatedAt` for a state
that is not `active`; else the time of the first entry that says the state after the tail has said something
else of a goal. A state that the tail shows only as standing has no time.

Only the state and its time leave this module (`Goal`); the goal's id is kept beside them to tell one goal from
the next, and is served nowhere. The goal's words, its objective, its reasons and its tasks are never read into
anything that is kept."""
import dataclasses
import re

from agent_inbox.clock import carried, parse_ts

TOOLS = frozenset({"create_goal", "get_goal", "update_goal", "set_goal_tasks", "update_goal_task",
                   "goal_questionnaire", "propose_goal_draft"})  # pi-goal-x's own tools (its goal-tool-names.ts)
STATES = ("active", "paused", "blocked", "budget_limited", "complete")  # pi-goal-x's GoalStatus
EVENT, FOCUS, LIVE = "pi-goal-event", "pi-goal-focus", "pi-goal-live-tails"
STATE = re.compile(r"[a-z][a-z_]{0,31}")  # a state's form: a word of pi-goal-x's, never a session's own text
GOAL_ID = re.compile(r"[A-Za-z0-9_.:-]{1,128}")
HEAD = re.compile(r"\[PI GOAL ([A-Z]+(?: [A-Z]+){0,3}) goalId=([A-Za-z0-9_.:-]{1,128})\]")  # at a state block's start


@dataclasses.dataclass(frozen=True)
class Goal:
    """The state of a session's goal, in pi-goal-x's word, and when it began, where the record shows that."""
    state: str
    since: float | None
    goal_id: str = dataclasses.field(default="", compare=False)

    def served(self, stamp) -> dict:
        """C3.7's `goal` of a session's row: the state and its time as `stamp` writes one, or null."""
        return {"state": self.state, "since": None if self.since is None else stamp(self.since)}


def _time(value: object) -> float | None:
    """The time that a record's entry or a goal gives as a text of C0.3's form, where it is one that C0.3 can
    carry; else none."""
    try:
        return carried(parse_ts(value)) if isinstance(value, str) else None
    except (ValueError, OverflowError):
        return None


def _millis(value: object) -> float | None:
    """The time that a continuation event gives, a count of milliseconds, where C0.3 can carry it; else none."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    try:
        return carried(value / 1000.0)
    except (ValueError, OverflowError):
        return None


class Tracker:
    """What a record's entries say of the session's goal, fed each in its order (`note`); `goal` is what the
    newest of them leaves."""

    def __init__(self) -> None:
        self._goal: Goal | None = None
        self._said = False  # whether anything of a goal was said before, so that a change is a beginning

    def goal(self) -> Goal | None:
        return self._goal

    def note(self, entry: object) -> None:
        """Take one line of the record: its object, or None for a line that could not be read."""
        if not isinstance(entry, dict):
            self._goal, self._said = None, True  # it may have been the goal's newest word
            return
        kind = entry.get("type")
        if kind == "message":
            message = entry.get("message")
            if isinstance(message, dict) and message.get("role") == "toolResult" and message.get("toolName") in TOOLS:
                details = message.get("details")
                if isinstance(details, dict) and details.get("version") == 3 and "goal" in details:
                    self._told(details["goal"], _time(entry.get("timestamp")))
        elif kind == "custom_message" and entry.get("customType") == EVENT:
            details = entry.get("details")
            if isinstance(details, dict):
                self._state(details.get("goalId"), details.get("status"),
                            _millis(details.get("timestamp")) or _time(entry.get("timestamp")))
        elif kind == "custom" and entry.get("customType") == LIVE:
            data = entry.get("data")
            if isinstance(data, dict) and data.get("op") == "tail" and data.get("kind") == "goal-state" \
                    and isinstance(data.get("text"), str):
                head = HEAD.match(data["text"])
                if head is not None:
                    self._state(head[2], head[1].lower().replace(" ", "_"), _time(entry.get("timestamp")))
        elif kind == "custom" and entry.get("customType") == FOCUS:
            self._focused(entry.get("data"), _time(entry.get("timestamp")))

    def _told(self, goal: object, at: float | None) -> None:
        """A tool's own word, in a result of the time `at`, of the goal as it left it: null for none. An active
        goal's `updatedAt` is its last change of any kind, a task's among them, and no beginning of its state."""
        if goal is None:
            self._goal, self._said = None, True
        elif isinstance(goal, dict):
            status = goal.get("status")
            self._state(goal.get("id"), status, at if status == "active" else _time(goal.get("updatedAt")),
                        its_own=status != "active")

    def _state(self, goal_id: object, state: object, at: float | None, *, its_own: bool = False) -> None:
        """The goal `goal_id` is said to be in `state` by an entry of the time `at`; `its_own` where that time is
        the state's own beginning whatever came before."""
        if not (isinstance(goal_id, str) and GOAL_ID.fullmatch(goal_id) and isinstance(state, str)
                and STATE.fullmatch(state)):
            self._goal, self._said = None, True  # a word of a goal that cannot be read as one
            return
        kept = self._goal
        if kept is None or (kept.goal_id, kept.state) != (goal_id, state):
            self._goal = Goal(state, at if its_own or self._said else None, goal_id)
        elif kept.since is None and its_own:
            self._goal = Goal(state, at, goal_id)
        self._said = True

    def _focused(self, data: object, at: float | None) -> None:
        """A focus entry: which goal the session attends to now, and why."""
        if not isinstance(data, dict):
            self._goal, self._said = None, True
            return
        goal_id = data.get("focusedGoalId")
        if goal_id is None:
            if data.get("reason") != "completed":
                self._goal = None
            elif self._goal is None or self._goal.state != "complete":  # the completing result is not in the tail
                self._goal = Goal("complete", at if self._said else None)
        elif self._goal is not None and self._goal.goal_id != goal_id:
            self._goal = None  # another goal: nothing is known of it until it is spoken of
        self._said = True
