"""The tasks of a Pi session's goal as its record last says them, read for one purpose alone: to tell beforehand
every page of the review that pi-goal-x's `set_goal_tasks` shows (the contracts' C8.29; CC-176; John's answer of
2026-12-08, J195, "One Confirm (Recommended)": one item for the whole review, and one Confirm that turns its
pages, each held to what the item showed).

**Why they are read.** The review's text is the goal's completion gate, the goal's own tasks with their progress,
a blank line, the proposed gate and the proposed tasks. The call says the proposal; the goal's own tasks are in
no call. Older goal results carried the task list (`details.goal.taskList`); newer summaries omit it.
A managed legacy dialog can instead supply the current list at the start of its review. So where the record's newest word of the goal
is such a one, the whole review can be rendered here as the tool renders it (`readers.goaldialogs`).

**What says them**, each an entry of the record, the newest deciding (`OwnTasks`):

- **the result of one of pi-goal-x's tools** (`readers.goalstate.TOOLS`) whose `details` are of version 3, or of
  none, and hold a `goal` that names itself: its `taskList`, the tasks with each one's status, evidence and
  reason, and `blockCompletion`; no `taskList`, a goal with no task and no gate.
- **a legacy review entry** (`pi-goal-review.v1`) for the same goal: its task list as shown at the dialog;
- **a focus entry** (`pi-goal-focus`) with the reason `created`: the goal that it names was just made, and has
  no task until a tool's result says otherwise.

And what takes them back, so that nothing is known until the next of those two: a result of such a tool that
holds no goal, as one that failed does, or a goal that is none or names none; a focus entry that names another
goal than the one last spoken of, or none; a continuation event or a state's head (`pi-goal-event`,
`pi-goal-live-tails`) of another goal; and a line that could not be read and may have been any of these
(`readers.goalstate.may_tell`). A task list out of the form that was captured, a member of another type
anywhere in it, a status that is no word, or more tasks than pi-goal-x takes (TASKS_MOST), is not rendered
at all.

**Which lines are read.** A record's tail, every line of it, and the lines that are taken from further back
for the goal's state (`readers.pinative.goal_lines`), as that is read. Those are the last few that name any
entry of a goal's, and pi-goal-x writes two such entries before every request to the model, so a tool's result
of a few requests ago is none of them. So one line more is taken from further back for the tasks alone
(`newest`): the newest that names one of pi-goal-x's tools as a result's, or a focus entry, in the same last
bytes of the record. It is noted before the others. What lies between it and them is not read, which may leave
the prediction older than the goal; and that costs what any wrong prediction costs (below).

**This is no proof, and is used as none.** pi-goal-x reads the goal from its own file before it renders the
review, and another process may have changed it there with no word in this record. So what is read here only
PREDICTS the review; the screen decides. A page of the dialog is the review's only where every line that it
shows is the predicted page's own (`readers.goaldialogs`), and the gateway's Confirm checks each page so before
its key (`executors.nativegoalask`). A prediction that is wrong, or none, costs the one item and nothing else:
the review is then a page an item, as it was (CC-171).

**What is kept, where, and for how long.** The rendered lines are made only for a reading whose record shows a
`set_goal_tasks` call with no result (`readers.pinative.judge`), and ride on that reading (`Reading.tasks`), in
the reader's memory, for as long as the reader keeps the reading: until the record changes, which the call's
result does. They reach the store only as part of the context of that review's item, as any question's words
do, and leave it as the item does; a Positron session's item withholds them with the rest of its words (C1.6).
No log line and no audit record carries a task's id, title, status, evidence or reason: only counts.
"""
import dataclasses
import json
import re

from agent_inbox.readers import goalstate

TASKS_TOOL = "set_goal_tasks"  # pi-goal-x's tool whose dialog reviews a task list
TASKS_MOST = 50  # pi-goal-x's MAX_TASKS
STATUS = re.compile(r"[a-z][a-z_]{0,31}")  # a task's status as pi-goal-x writes one: a word of its own
# What the dialog escapes of the review's text before it shows it (pi-goal-x's `safeReviewText`)
_UNSAFE = re.compile("[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")


# A line that names one of pi-goal-x's tools as a result's `toolName`, or a focus entry as its `customType`, as a
# member of its own JSON (`readers.goalstate.may_tell`, by the same form): the two that may say a goal's tasks
_SAYS = r'"toolName"\s*:\s*"(?:%s)"|"customType"\s*:\s*"%s"' % ("|".join(sorted(goalstate.TOOLS)), goalstate.FOCUS)
_SAYS_TEXT, _SAYS_BYTES = re.compile(_SAYS, re.ASCII), re.compile(_SAYS.encode(), re.ASCII)


def newest(lines: list) -> list:
    """The newest of `lines`, a record's in its order, that may say the goal's tasks, by what it names and
    without parsing it: as a list of that one line, or of none (the module's "Which lines are read")."""
    for line in reversed(lines):
        if (_SAYS_BYTES if isinstance(line, bytes) else _SAYS_TEXT).search(line) is not None:
            return [line]
    return []


def said(text: str) -> str:
    """`text` as the review writes a field (JavaScript's `JSON.stringify` of a string)."""
    return json.dumps(text, ensure_ascii=False)


def escaped(line: str) -> str:
    """A line of the review as the dialog shows it (pi-goal-x's `safeReviewText`)."""
    return _UNSAFE.sub(lambda found: f"\\u{ord(found[0]):04x}", line)


@dataclasses.dataclass(frozen=True)
class GoalTasks:
    """The tasks of the goal `goal` as the record last says them: `lines`, a task a line as the review renders
    one with its progress (pi-goal-x's `renderTaskLines(tasks, 0, true)`), and `gate`, whether the goal may not
    complete before they are done."""
    goal: str
    lines: tuple[str, ...]
    gate: bool


def own_lines(task_list: object) -> tuple[tuple[str, ...], bool] | None:
    """The lines of a goal's `taskList` as the review renders them, and its gate; no lines and no gate for a
    goal with no list (None); None for a list out of its form (the module's docstring)."""
    if task_list is None:
        return (), False
    listed = task_list.get("tasks") if isinstance(task_list, dict) else None
    gate = task_list.get("blockCompletion", False) if isinstance(task_list, dict) else None
    if not isinstance(listed, list) or not isinstance(gate, bool):
        return None
    lines: list[str] = []

    def text(one: dict, key: str) -> str | None | bool:
        """A member that is a text or is not there, as it is; False for one of another type."""
        value = one.get(key)
        return value if isinstance(value, (str, type(None))) else False

    def render(tasks: list, indent: int) -> bool:
        for one in tasks:
            if not isinstance(one, dict) or len(lines) >= TASKS_MOST:
                return False
            name, title, status = one.get("id"), one.get("title"), one.get("status")
            contract, evidence = text(one, "verificationContract"), text(one, "evidence")
            reason = text(one, "skipReason")
            light, below = one.get("lightweightSubtasks"), one.get("subtasks")
            if not isinstance(name, str) or not isinstance(title, str) or not isinstance(status, str) \
                    or STATUS.fullmatch(status) is None or False in (contract, evidence, reason) \
                    or not isinstance(light, (bool, type(None))) or not isinstance(below, (list, type(None))):
                return False
            lines.append(escaped(
                f"{'  ' * indent}- {said(name)}: {said(title)}{' (lightweight)' if light else ''}"
                f"{f' contract: {said(contract)}' if contract else ''} [{status}]"
                f"{f' evidence: {said(evidence)}' if evidence else ''}{f' reason: {said(reason)}' if reason else ''}"))
            if below and not render(below, indent + 1):
                return False
        return True
    return (tuple(lines), gate) if render(listed, 0) else None


class OwnTasks:
    """What a record's entries say of the tasks of the session's goal, fed each in its order (`note`), as
    `readers.goalstate.Tracker` is fed, and by the same entries; `tasks` is what the newest of them leaves (the
    module's docstring). It holds the newest word's own object and renders it only when asked."""

    def __init__(self) -> None:
        self._goal: str | None = None  # the goal that the newest word is of; None where nothing is known
        self._list: object = None  # and its `taskList` as that word has it, None for a goal with none

    def tasks(self) -> GoalTasks | None:
        """The goal's own tasks as the entries noted leave them; None where they leave nothing known."""
        if self._goal is None:
            return None
        rendered = own_lines(self._list)
        return None if rendered is None else GoalTasks(self._goal, *rendered)

    def note(self, entry: object) -> None:
        """Take one line of the record: its object, or None for a line that could not be read and may have been
        a word of the goal's (`readers.goalstate.may_tell`)."""
        if not isinstance(entry, dict):
            self._goal = None
            return
        kind = entry.get("type")
        if kind == "message":
            message = entry.get("message")
            if isinstance(message, dict) and message.get("role") == "toolResult" \
                    and message.get("toolName") in goalstate.TOOLS:
                details = message.get("details")
                goal = details.get("goal") if isinstance(details, dict) and details.get("version", 3) == 3 else None
                self._goal = self._named(goal.get("id")) if isinstance(goal, dict) else None
                self._list = goal.get("taskList") if self._goal is not None else None
        elif kind == "custom" and entry.get("customType") == "pi-goal-review.v1":
            data = entry.get("data")
            if isinstance(data, dict) and self._goal and data.get("goalId") == self._goal:
                self._list = data.get("taskList")
            else:
                self._goal = None
        elif kind == "custom_message" and entry.get("customType") == goalstate.EVENT:
            details = entry.get("details")
            self._same(details.get("goalId") if isinstance(details, dict) else None)
        elif kind == "custom" and entry.get("customType") == goalstate.LIVE:
            data = entry.get("data")
            if isinstance(data, dict) and data.get("op") == "tail" and data.get("kind") == "goal-state":
                head = goalstate.HEAD.match(data["text"]) if isinstance(data.get("text"), str) else None
                self._same(None if head is None else head[2])
        elif kind == "custom" and entry.get("customType") == goalstate.FOCUS:
            data = entry.get("data")
            goal_id = data.get("focusedGoalId") if isinstance(data, dict) else None
            if isinstance(data, dict) and data.get("reason") == "created" and self._named(goal_id) is not None:
                self._goal, self._list = goal_id, None  # a goal just made: no task, until a tool's result says so
            else:
                self._same(goal_id)

    @staticmethod
    def _named(goal_id: object) -> str | None:
        """`goal_id` where it is a goal's id as pi-goal-x writes one; else None."""
        return goal_id if isinstance(goal_id, str) and goalstate.GOAL_ID.fullmatch(goal_id) else None

    def _same(self, goal_id: object) -> None:
        """An entry that speaks of the goal `goal_id` and says nothing of its tasks: what is known stands where
        that is the goal it is known of, and nothing is known otherwise."""
        if goal_id != self._goal:
            self._goal = None
