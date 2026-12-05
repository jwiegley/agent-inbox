"""A Pi session's goal, as the session's own record says it (the contracts' C3.7, a Session's `goal`; John's word
of 2026-12-04: a line a session under an empty Inbox, red where "the goal is showing as blocked").

pi-goal-x keeps a goal's state in the project's goal files, and no entry of the session's record is that state.
But three kinds of entry tell of it, each read here as pi-goal-x 0.35.6 writes it:

- **The result of a goal tool** (GOAL_TOOLS: `update_goal`, `get_goal`, the task tools, `create_goal`,
  `propose_goal_draft`), a `toolResult` message whose `details` are `{"version", "goal"}`: the goal whole as it
  stood after the call, with its `status`, one of STATES, its `id`, `updatedAt` and, where it was stopped,
  `stopReason`, `agent` or `user`. A goal is only ever `blocked` by the agent's own `update_goal`, so that state
  always has this witness. `"goal": null` says that the session has no goal.
- **A checkpoint**, the `custom_message` entry `pi-goal-event` that each continuation of a running goal is sent,
  `{"kind": "checkpoint", "status": "active", "goalId"}`: the goal was running then. A goal that was blocked or
  paused and is resumed shows a newer one.
- **A change of focus**, the `custom` entry `pi-goal-focus`, `{"version": 1, "focusedGoalId", "reason"}`:
  `created` and `resumed` say that the goal runs; `completed` that it is complete; `cleared`, `aborted` and
  `unfocused`, with no goal named, that the session has none; and any other focus on a goal says which goal
  the session has and nothing of its state: what was witnessed of that same goal stands, and of another goal
  nothing is known (a `Goal` with the goal's id and no state).

`Witness` is told each entry of a record's tail in order (`note`), and `found` is the newest that it was told:
the state, since when, who stopped it, and the goal's id. `since` is when the state began: the goal's own
`updatedAt` at a tool's result, the entry's time otherwise, and the earlier one's while the same goal goes on
being said in the same state, in one read and from one read to the next (`kept`).

**What the record does not say.** John's own pause, by its key or `/goal-pause`, writes no entry: the record goes
on saying `active` until a goal tool next runs. Nor does `budget_limited`, which the runtime sets, until then.
And a tail holds only a record's last bytes: a goal whose newest witness lies before them is not witnessed by
that read. So the reader keeps the last witness of each session (`readers.pinative.PiNative.goals`), and its
first read of a record looks further back, for the lines that may tell of a goal alone (`may_tell`;
`readers.pinative.goal_lines`). No pane is read for any of this: what the foot's `goal: blocked` shows, the
record says.
"""
import re
from dataclasses import dataclass

from agent_inbox.clock import zoned_seconds

STATES = ("active", "paused", "blocked", "budget_limited", "complete")  # pi-goal-x's `GoalStatus`
# The goal tools whose result carries the goal (its `goalTextResult`); `goal_questionnaire` carries none.
GOAL_TOOLS = ("create_goal", "get_goal", "update_goal", "set_goal_tasks", "update_goal_task", "propose_goal_draft")
EVENT_ENTRY, FOCUS_ENTRY = "pi-goal-event", "pi-goal-focus"
FOCUS_VERSION = 1  # the focus entry's own `version` as it was read: another is another form
_RUNS = ("created", "resumed")  # the reasons of a focus that say its goal runs
# A line that names a goal tool as a result's `toolName`, or a checkpoint's or a focus's entry as its
# `customType`: as a member of the line's own JSON, since inside a string of it every quote is escaped
_TELLS = (r'"toolName"\s*:\s*"(?:%s)"|"customType"\s*:\s*"(?:%s)"'
          % ("|".join(GOAL_TOOLS), "|".join((EVENT_ENTRY, FOCUS_ENTRY))))
_TELLS_TEXT, _TELLS_BYTES = re.compile(_TELLS, re.ASCII), re.compile(_TELLS.encode(), re.ASCII)
_STOPPED_BY = ("agent", "user")


@dataclass(frozen=True)
class Goal:
    """What a record last said of its session's goal: `state`, one of STATES, or None where it said that the
    session has no goal, and where it named the goal and nothing of its state; `since`, when that began, None
    where no time could be read; `by`, who stopped it, `agent` or `user`, None where the record names neither;
    and the goal's id, None with no goal."""
    state: str | None
    since: float | None
    by: str | None
    goal_id: str | None


class Witness:
    """The newest thing that a record's entries say of the session's goal (the module's docstring)."""

    def __init__(self) -> None:
        self._found: Goal | None = None

    def found(self) -> Goal | None:
        """The goal as the entries noted last said it; None where they said nothing of one."""
        return self._found

    def note(self, entry: dict) -> None:
        """Take one entry of the record, in the record's order."""
        kind, at = entry.get("type"), zoned_seconds(entry.get("timestamp"))
        if kind == "message":
            message = entry.get("message")
            if isinstance(message, dict) and message.get("role") == "toolResult" \
                    and message.get("toolName") in GOAL_TOOLS and message.get("isError") is not True:
                self._result(message.get("details"), at)
        elif kind == "custom_message" and entry.get("customType") == EVENT_ENTRY:
            details = entry.get("details")
            if isinstance(details, dict) and details.get("kind") == "checkpoint" \
                    and details.get("status") == "active" and _is_id(details.get("goalId")):
                self._say("active", at, None, details["goalId"])
        elif kind == "custom" and entry.get("customType") == FOCUS_ENTRY:
            data = entry.get("data")
            if isinstance(data, dict) and data.get("version") == FOCUS_VERSION:
                self._focus(data.get("focusedGoalId"), data.get("reason"), at)

    def _result(self, details: object, at: float | None) -> None:
        if not isinstance(details, dict) or "goal" not in details:
            return
        goal = details["goal"]
        if goal is None:
            self._found = Goal(None, at, None, None)
        elif isinstance(goal, dict) and goal.get("status") in STATES and _is_id(goal.get("id")):
            by = goal.get("stopReason")
            self._say(goal["status"], zoned_seconds(goal.get("updatedAt")) or at,
                      by if by in _STOPPED_BY else None, goal["id"])

    def _focus(self, goal_id: object, reason: object, at: float | None) -> None:
        if not isinstance(reason, str):
            return
        if goal_id is None:
            if reason == "completed":
                if self._found is None or self._found.state != "complete":
                    self._found = Goal("complete", at, None, None)
            elif reason in ("cleared", "aborted", "unfocused"):
                self._found = Goal(None, at, None, None)
        elif _is_id(goal_id):
            if reason in _RUNS:
                self._say("active", at, None, goal_id)
            elif self._found is None or self._found.goal_id != goal_id:
                self._found = Goal(None, at, None, goal_id)  # this goal has the focus: its state is not said here

    def _say(self, state: str, since: float | None, by: str | None, goal_id: str) -> None:
        """The goal `goal_id` in `state`: since when it was first said so, while nothing else was said between."""
        before = self._found
        if before is not None and (before.goal_id, before.state) == (goal_id, state):
            since = before.since
        self._found = Goal(state, since, by, goal_id)


def may_tell(line: bytes | str) -> bool:
    """Whether `line`, a record's, may be one of the entries that tell of a goal, by what it names and without
    parsing it: a goal tool as its `toolName`, or a checkpoint's or a focus's entry as its `customType`. Every
    such entry is one, and a line that only quotes one in a text is none, its quotes being escaped there; what
    else is one says nothing once it is parsed (`Witness.note`). The far side's command picks its lines by the
    same pattern (`readers.pinative.REMOTE_SCRIPT`)."""
    return (_TELLS_BYTES if isinstance(line, bytes) else _TELLS_TEXT).search(line) is not None


def kept(before: Goal | None, now: Goal) -> Goal:
    """What stands of a session's goal after a read that says `now`, where the reads before it left `before`: a
    tail holds only a record's last bytes, so a read may say less than was witnessed. `now` stands, but for
    two things. A focus on the goal that `before` is of, with nothing of its state, leaves `before`; and the
    same goal in the same state has been so since `before` first knew it."""
    if before is None or before.goal_id != now.goal_id or now.goal_id is None:
        return now
    if now.state is None:
        return before
    if before.state == now.state and before.since is not None:
        return Goal(now.state, before.since, now.by, now.goal_id)
    return now


def _is_id(value: object) -> bool:
    return isinstance(value, str) and bool(value)
