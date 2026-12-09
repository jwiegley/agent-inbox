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
  or hold a `goal` and no `version` at all, as the result that saves a scheduling decision does (below),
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
  one last spoken of, that goal is as the entries of this read last said it, a goal that was blocked, unfocused
  and chosen again among them, and nothing is known of one that they never spoke of until it is.

A line of the record that cannot be read, and that names one of these as its own member (`may_tell`), may be
the goal's newest word, so after one nothing is known until the next. One that names none is none of them.

**A scheduled wait** (CC-152; John's word of 2026-12-06: "Scheduled wait shows yellow"). An agent may stop until
a time: `update_goal({continuation: {kind: "wait", reason, deadline, polling?}})`. The goal stays `active`, and
its `scheduler` says the rest: `phase` `waiting`, `decision.kind` `wait`, and `wait`, whose `deadline` and, for a
wait that is checked meanwhile, `nextCheckAt` are counts of milliseconds. Every tool's result carries the goal
with its scheduler; the result of the declaring call itself has no `version` beside it (pi-goal-x's
`goal-scheduler.ts`, `declare`), which is why a result with none is read. So a goal's word has a wait beside its
state (`Goal.wait`, `Wait`), from a tool's result alone, and the newest word of the goal says whether it waits:
a continuation event, which is how a wake, a due check and a resume all show, a result whose scheduler is in
another phase, and the head of the state as it was told to the model each say that it does not. The state
block's own line `Waiting: ...` is not read. At its deadline pi-goal-x pauses the goal and writes nothing, so a
wait whose time has passed stands as it was witnessed, and whoever shows it says that it is over: no `paused`
is made up here. Read from pi-goal-x 0.35.6's source and from the key names of the one saved wait in hera's
records (2026-12-06, by structure alone); no capture holds one.

**What the record does not say.** `/goal-pause` and `/goal-resume` write nothing to the record by themselves;
a resume shows at once by its continuation event, a pause by hand only as above.

**A tail is not the record** (CC-143). The reader takes a record's last bytes, and a goal's last word often lies
before them: a goal that was blocked and left so while the session went on, most of all. Measured on hera on
2026-12-04, read-only and by codes: eleven records said a goal's state in their last 24 MiB, the tail alone said
it for six, and not for one of the three that were blocked. So three things hold together. What a read's lines
told is told apart from their telling nothing (`Tracker.told`, `Told`): a tail that says nothing of a goal is no
record that says that the session has none. What was last witnessed of a session stands through the reads that
tell nothing (`kept`), in the reader's memory. And the first read of a record looks further back than its tail,
for the lines that may tell of a goal alone (`may_tell`; `readers.pinative.goal_lines`), which are noted before
the tail's own. A witness that lies further back than that look, after a restart, is not known until the goal is
next spoken of: then there is no state, which is what is served, never a guess.

**Since.** The time at which the state began, where the record shows it: a tool's own `updatedAt` for a state
that is not `active`; else the time of the first entry that says the state after the lines have said something
else of a goal. A state that the lines show only as standing has no time, and keeps the one that an earlier
read knew it to have begun at.

Only the state, its time and a wait's two times leave this module (`Goal`); the goal's id is kept beside them
to tell one goal from the next, and is served nowhere. The goal's words, its objective, its reasons, its tasks
and a wait's reason are never read into anything that is kept here.

One thing is read of the same entries elsewhere, by John's word of 2026-12-08 (J195) and for one purpose alone:
the goal's own tasks, while a `set_goal_tasks` call waits for its review, so that the review can be shown whole
and each of its pages held to what was shown (`readers.goaltasks`, which says what is kept of them, where, and
for how long; CC-176). Nothing of that reaches this module's `Goal`, a session's row, a log or the audit."""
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


# A line that names one of pi-goal-x's tools as a result's `toolName`, or one of its three entries as its
# `customType`: as a member of the line's own JSON, since inside a string of it every quote is escaped
_TELLS = (r'"toolName"\s*:\s*"(?:%s)"|"customType"\s*:\s*"(?:%s)"'
          % ("|".join(sorted(TOOLS)), "|".join((EVENT, FOCUS, LIVE))))
_TELLS_TEXT, _TELLS_BYTES = re.compile(_TELLS, re.ASCII), re.compile(_TELLS.encode(), re.ASCII)


def may_tell(line: bytes | str) -> bool:
    """Whether `line`, a record's, may be one of the entries that say a goal's state, by what it names and
    without parsing it: one of TOOLS as its `toolName`, or EVENT, FOCUS or LIVE as its `customType`. Every such
    entry is one, and a line that only quotes one in a text is none, its quotes being escaped there; what else
    is one says nothing once it is parsed (`Tracker.note`). The far side's command picks its lines by the same
    pattern (`readers.pinative.REMOTE_SCRIPT`)."""
    return (_TELLS_BYTES if isinstance(line, bytes) else _TELLS_TEXT).search(line) is not None


@dataclasses.dataclass(frozen=True)
class Wait:
    """A scheduled wait that a goal is in (the module's "A scheduled wait"): `until`, its deadline, and
    `next_check`, when it is next looked at meanwhile, None for a wait that is not checked. Two times, and no
    word of the wait's: its reason, its id and its token are never read into anything that is kept."""
    until: float
    next_check: float | None


@dataclasses.dataclass(frozen=True)
class Goal:
    """The state of a session's goal, in pi-goal-x's word, and when it began, where the record shows that; and
    the scheduled wait that its newest word says it is in, None where that word is of no wait."""
    state: str
    since: float | None
    goal_id: str = dataclasses.field(default="", compare=False)
    wait: Wait | None = None

    def served(self, stamp) -> dict:
        """C3.7's `goal` of a session's row: the state and its time as `stamp` writes one, or null; and `wait`,
        the wait's two times so written, null for no wait and for one whose deadline `stamp` cannot write."""
        until = None if self.wait is None else stamp(self.wait.until)
        wait = None if until is None else {
            "until": until, "next_check": None if self.wait.next_check is None else stamp(self.wait.next_check)}
        return {"state": self.state, "since": None if self.since is None else stamp(self.since), "wait": wait}


@dataclasses.dataclass(frozen=True)
class Told:
    """What the lines of one read told of the session's goal, where they told anything: `goal`, its state, None
    where they said that the session has none or left nothing known; and `focus`, the goal that they left the
    session attending to with nothing said of its state, None otherwise."""
    goal: Goal | None
    focus: str | None = None


def kept(before: Goal | None, told: Told | None) -> Goal | None:
    """What stands of a session's goal after a read whose lines told `told`, where the reads before it left
    `before`. Lines that told nothing leave it. A focus on the goal that stood, with nothing said of its state,
    leaves it too, and on another leaves none. A state that the read shows only as standing, the same goal's,
    or a completion whose focus entry names none, is the one that stood, with the time it was known to begin,
    and in the wait that this read's lines say of it, or in none where they say none (`Goal.wait`)."""
    if told is None:
        return before
    now = told.goal
    if before is None:
        return now
    if now is None:
        return before if told.focus == before.goal_id else None
    if now.since is None and now.state == before.state and now.goal_id in (before.goal_id, ""):
        return before if now.wait == before.wait else dataclasses.replace(before, wait=now.wait)  # as it now says
    return now


def _time(value: object) -> float | None:
    """The time that a record's entry or a goal gives as a text of C0.3's form, where it is one that C0.3 can
    carry; else none."""
    try:
        return carried(parse_ts(value)) if isinstance(value, str) else None
    except (ValueError, OverflowError):
        return None


def _wait(scheduler: object) -> Wait | None:
    """The scheduled wait that a goal's `scheduler` says it is in (pi-goal-x's GoalSchedulerState): its phase
    `waiting`, its decision's kind `wait`, and its `wait` an object whose `deadline` is a count of milliseconds
    that C0.3 can carry; with the wait's `nextCheckAt`, where that is such a count too. None for a scheduler
    in any other phase, a wait kept while a check of it runs among them, and for one out of that form."""
    if not isinstance(scheduler, dict) or scheduler.get("phase") != "waiting":
        return None
    decision, wait = scheduler.get("decision"), scheduler.get("wait")
    if not isinstance(decision, dict) or decision.get("kind") != "wait" or not isinstance(wait, dict):
        return None
    until = _millis(wait.get("deadline"))
    return None if until is None else Wait(until, _millis(wait.get("nextCheckAt")))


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
        self._focus: str | None = None  # the goal last focused on with nothing known of its state (`Told.focus`)
        self._seen: dict[str, Goal] = {}  # by goal: what was last said of it, for a goal that is focused on again

    def goal(self) -> Goal | None:
        return self._goal

    def told(self) -> Told | None:
        """What the entries noted told of the goal; None where none of them said anything of one."""
        return Told(self._goal, None if self._goal is not None else self._focus) if self._said else None

    def note(self, entry: object) -> None:
        """Take one line of the record: its object, or None for a line that could not be read and may have been
        a word of the goal's (`may_tell`)."""
        if not isinstance(entry, dict):
            self._goal, self._said, self._focus = None, True, None  # it may have been the goal's newest word
            self._seen.clear()  # and of whichever goal
            return
        kind = entry.get("type")
        if kind == "message":
            message = entry.get("message")
            if isinstance(message, dict) and message.get("role") == "toolResult" and message.get("toolName") in TOOLS:
                details = message.get("details")
                # Of version 3, or of none: the result that saves a scheduling decision, a wait's among them,
                # carries the goal with no `version` beside it (pi-goal-x's scheduler, `declare`)
                if isinstance(details, dict) and details.get("version", 3) == 3 and "goal" in details:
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
            self._goal, self._said, self._focus = None, True, None
        elif isinstance(goal, dict):
            status = goal.get("status")
            self._state(goal.get("id"), status, at if status == "active" else _time(goal.get("updatedAt")),
                        its_own=status != "active", wait=_wait(goal.get("scheduler")))

    def _state(self, goal_id: object, state: object, at: float | None, *, its_own: bool = False,
               wait: Wait | None = None) -> None:
        """The goal `goal_id` is said to be in `state` by an entry of the time `at`; `its_own` where that time is
        the state's own beginning whatever came before. `wait` is the scheduled wait that the entry says the
        goal is in, None for an entry that says none, which every entry but a tool's result is: the newest word
        of the goal says whether it waits."""
        if not (isinstance(goal_id, str) and GOAL_ID.fullmatch(goal_id) and isinstance(state, str)
                and STATE.fullmatch(state)):
            self._goal, self._said, self._focus = None, True, None  # a word of a goal that cannot be read as one
            self._seen.clear()
            return
        kept = self._goal
        if kept is None or (kept.goal_id, kept.state) != (goal_id, state):
            self._goal = Goal(state, at if its_own or self._said else None, goal_id, wait)
        elif kept.since is None and its_own:
            self._goal = Goal(state, at, goal_id, wait)
        elif kept.wait != wait:
            self._goal = dataclasses.replace(kept, wait=wait)
        self._said = True
        self._seen[goal_id] = self._goal

    def _focused(self, data: object, at: float | None) -> None:
        """A focus entry: which goal the session attends to now, and why."""
        if not isinstance(data, dict):
            self._goal, self._said, self._focus = None, True, None
            self._seen.clear()
            return
        goal_id = data.get("focusedGoalId")
        if goal_id is None:
            self._focus = None
            if data.get("reason") != "completed":
                self._goal = None
            elif self._goal is None or self._goal.state != "complete":  # the completing result is not in the tail
                self._goal = Goal("complete", at if self._said else None)
        elif self._goal is None or self._goal.goal_id != goal_id:
            # Another goal than the one spoken of, or none spoken of: it is as these entries last said it, a goal
            # blocked, unfocused and chosen again among them, and nothing is known of one that they never spoke of
            named = isinstance(goal_id, str) and GOAL_ID.fullmatch(goal_id) is not None
            self._goal = self._seen.get(goal_id) if named else None
            self._focus = goal_id if named else None
        self._said = True
