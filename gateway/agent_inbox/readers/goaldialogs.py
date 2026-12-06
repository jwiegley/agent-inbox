"""pi-goal-x's questionnaire and its task list confirmation, witnessed by the record and the screen together (the
contracts' C8.29; CC-159; John's word of 2026-12-06 on the dialogs that no reader knew: "Build readers for all
of them"): the part of the background reader that finds the dialogs which pi-goal-x's tools `goal_questionnaire`
and `set_goal_tasks` open in a Pi session, as `readers.wardenscreen` finds pi-warden's.

**The record's witness.** While either dialog stands, the session's record shows its call as it shows any call at
work: the newest assistant's message, the call in it, no result (`Reading.waiting`). pi-goal-x writes nothing until
the answer. `goal_questionnaire` opens its dialog only while a goal is being drafted, and answers at once otherwise,
and so did `goal_question`, its tool of one question up to 0.34.1, whose call is read as a call of that one question
(OLD_QUEST_TOOL); `set_goal_tasks` only for a goal that is active or paused and a task list that it accepts; and
`update_goal_task` opens none, ever (read from pi-goal-x 0.35.6's source and seen in its captures). So a call with a
result is no question, and a call with none may be a tool at work.

**The screen's witness.** A screen alone proves nothing, since a session's own words can draw anything; so the
pane's dialog must be whole (`executors.questbox`, `executors.tasksbox`) AND hold that call's own words:

- **a question's tab** is the question of the call whose words the tab's lines begin with, white space apart,
  whose rows are that question's options in their order, the options that the tool drops left out (the blank
  ones), with the row of his own answer after them unless the call forbids it, and the star on the option that
  the call recommends. The tab that is shown is told by a colour, which no line holds, so the words tell it:
  two questions of one call that read alike, or two calls, are not told apart, and are no question here.
- **the review** is the one call's of as many questions as it has tabs, and a question only once every
  question is answered.
- **the task list's box** is the call's whose tasks, as the tool renders them (`task_lines`), are the lines
  that the box shows, a cut line by its beginning, with as many left out as the box says, and whose
  `block_completion` is what the box's head says.

The editor of his own answer is the dialog too, and no question that a tap can answer: `unknown`,
`screen-unfit`, by the cause `typed`. So is a review with a question unanswered (`unanswered`), a dialog that
is not whole (the reader's own cause), and one whose words are no waiting call's (`match`). Each makes its
session one of Health's unread sessions as pi-warden's does (`readers.wardenscreen`).

**A dialog that a script opened** (CC-161). Pi's own tool `codemode` runs a script that may call other tools,
and pi-goal-x's are among those it reaches: the tool's own dialog then stands while the record shows the
script's call with no result, and no call of the tool itself. The script's arguments are in its source, not in
the record's form, so the dialog cannot be tied to its call word for word, and is no question here. But it is
not silent: under a waiting `codemode` call, either dialog whole, or the proposal dialog of a goal draft
(`executors.goalbox`), is `unknown`, `screen-unfit`, by the cause `script`, and so Health's. Only a dialog whole:
a script's own output can draw a border or a rule, and that is no alarm. (`ask_user` is not among the tools a
script reaches: pi-ask-user registers it for the model alone, and Pi answers such a script at once with an
error; read from pi-ask-user 0.17.2's source and captured, `tests/fixtures/goal_script_dialog.json`.)

**What a question is here.** For the questionnaire, the tab that the dialog shows now: a call of several
questions is several questions one after another, each with an id of its own, and then its review. The session's
own record says nothing of which tab stands, so nothing is kept of it: the screen says it at every look.
"""
import dataclasses
from typing import TYPE_CHECKING

from agent_inbox.executors import goalbox, questbox, tasksbox
from agent_inbox.executors.questbox import squeezed

if TYPE_CHECKING:  # the reader's own module imports this one inside a function
    from agent_inbox.readers.pinative import Reading

QUEST_TOOL, TASKS_TOOL = "goal_questionnaire", "set_goal_tasks"  # pi-goal-x's two tools that open these dialogs
# The questionnaire's tool of one question up to pi-goal-x 0.34.1, whose arguments are the question's own members
# and no list of questions: the name that the fleet's records of a questionnaire bear (2026-12-06)
OLD_QUEST_TOOL = "goal_question"
QUEST_CALL, TASKS_CALL = "pi-goal-question:", "pi-goal-tasks:"  # the heads of the ids that their questions go by
STEP = "#"  # between a questionnaire's call and the number of the tab, in the id of a tab's question
NO_DIALOG = "no-dialog"  # the cause of a look that found neither dialog (`readers.wardenscreen.NO_DIALOG`)
TASKS_MOST = 50  # pi-goal-x's MAX_TASKS
SCRIPT_TOOL = "codemode"  # Pi's own tool that runs a script, which may call pi-goal-x's tools


@dataclasses.dataclass(frozen=True)
class Question:
    """One question of a `goal_questionnaire` call as the tool takes it: its words, its context, its options
    with the blank ones dropped, the option that it recommends, from 0, and whether it has the row of his own
    answer."""
    question: str
    context: str | None
    options: tuple[str, ...]
    recommended: int | None
    own: bool


@dataclasses.dataclass(frozen=True)
class QuestAsked:
    """The tab that a questionnaire's dialog shows, as a question: `step`, the tab, from 1, and one more than
    the questions for the review; `of`, how many questions the call asks. For a question's tab its words, its
    context and its options as the call gives them, the recommended one from 0, and `own`, whether the dialog
    has the row of his own answer after them. For the review, `answers`: each question's answer as the review's
    line shows it. `pointer` is the row that the pointer was seen on, which is no part of what the question is."""
    call_id: str
    asked_at: float | None
    step: int
    of: int
    question: str | None
    context: str | None
    options: tuple[str, ...]
    recommended: int | None = None
    answers: tuple[str, ...] = ()
    own: bool = dataclasses.field(default=False, compare=False)
    pointer: int | None = dataclasses.field(default=None, compare=False)


@dataclasses.dataclass(frozen=True)
class TasksAsked:
    """A task list that waits for its confirmation: `lines`, the whole proposal as the tool renders it from the
    call's tasks; `gate`, whether the goal may not complete before the list is done; `summary`, the call's own
    word of what changes, which the dialog does not show. `pointer` is the row that the pointer was seen on."""
    call_id: str
    asked_at: float | None
    lines: tuple[str, ...]
    gate: bool
    summary: str | None = dataclasses.field(default=None, compare=False)
    pointer: int | None = dataclasses.field(default=None, compare=False)


def call_of(asked_id: str) -> str | None:
    """The id of the session's own call that the question `asked_id` is of; None for an id of neither dialog."""
    if asked_id.startswith(TASKS_CALL):
        return asked_id[len(TASKS_CALL):]
    if asked_id.startswith(QUEST_CALL) and STEP in asked_id:
        return asked_id[len(QUEST_CALL):asked_id.rindex(STEP)]
    return None


def questions_of(arguments: object) -> tuple[Question, ...] | None:
    """The questions of a `goal_questionnaire` call's `arguments` as the tool makes them
    (`normalizeQuestionnaireQuestions`); None for arguments that its schema refuses, which open no dialog."""
    listed = arguments.get("questions") if isinstance(arguments, dict) else None
    if not isinstance(listed, list) or not listed:
        return None
    found = []
    for one in listed:
        if not isinstance(one, dict) or not isinstance(one.get("question"), str):
            return None
        options, context, recommended = one.get("options", []), one.get("context"), one.get("recommended")
        if not isinstance(options, list) or not all(isinstance(option, str) for option in options) \
                or not isinstance(context, (str, type(None))):
            return None
        options = tuple(option for option in options if option.strip())
        fits = isinstance(recommended, int) and not isinstance(recommended, bool) and 0 <= recommended < len(options)
        found.append(Question(one["question"], context, options, recommended if fits else None,
                              one.get("allow_custom") is not False))
    return tuple(found)


def _one(arguments: object) -> dict | None:
    """The arguments of a call by the tool's old name (OLD_QUEST_TOOL), one question's own members, as the
    arguments of a call of that one question; None for arguments that hold a list of questions, which that
    tool's schema refused, and for any that are no object."""
    return {"questions": [arguments]} if isinstance(arguments, dict) and "questions" not in arguments else None


def task_lines(arguments: object) -> tuple[list[str], bool] | None:
    """The lines of the proposal that `set_goal_tasks` shows for a call's `arguments` (pi-goal-x's
    `convertFlatTasks` and `renderTaskLines`), a task a line, a subtask indented under its task, and whether
    the call sets `block_completion`; None for a list that the tool refuses, which opens no dialog."""
    flat = arguments.get("tasks") if isinstance(arguments, dict) else None
    if not isinstance(flat, list) or len(flat) > TASKS_MOST:
        return None
    parents: dict[str, str | None] = {}
    for one in flat:
        if not isinstance(one, dict) or not isinstance(one.get("id"), str) or not isinstance(one.get("title"), str) \
                or not isinstance(one.get("parent_id"), (str, type(None))):
            return None
        name = one["id"].strip()
        if not name or name in parents or not one["title"].strip():
            return None
        parents[name] = (one.get("parent_id") or "").strip() or None
    for name, parent in parents.items():
        above = {name}
        while parent is not None:
            if parent not in parents or parent in above:  # a parent that is no task, or a ring of them
                return None
            above.add(parent)
            parent = parents[parent]
    lines: list[str] = []

    def render(parent: str | None, indent: int) -> None:
        for one in flat:
            name = one["id"].strip()
            if parents[name] == parent:
                light = " (lightweight)" if one.get("lightweight_subtasks") is True else ""
                lines.append(f"{'  ' * indent}[ ] {name}: {one['title'].strip()}{light}")
                render(name, indent + 1)
    render(None, 0)
    return lines, arguments.get("block_completion") is True


def _quest(call_id: str, at: float | None, questions: tuple[Question, ...], box: questbox.Box) -> list[QuestAsked]:
    """The questions that the dialog `box` may be showing of the call `call_id`, which asks `questions`."""
    if (box.tabs is None) != (len(questions) == 1) or (box.tabs is not None and len(box.tabs) != len(questions)):
        return []
    if box.kind == questbox.REVIEW:
        step = len(questions) + 1
        return [QuestAsked(f"{QUEST_CALL}{call_id}{STEP}{step}", at, step, len(questions), None, None, (),
                           answers=box.answers)]
    shown, found = squeezed("".join(box.head)), []
    for step, one in enumerate(questions, 1):
        rows = tuple(map(squeezed, (*one.options, *([questbox.OWN] if one.own else []))))
        starred = None if one.recommended is None else one.recommended + 1
        if rows == box.rows and starred == box.starred and one.options and shown.startswith(squeezed(one.question)):
            found.append(QuestAsked(f"{QUEST_CALL}{call_id}{STEP}{step}", at, step, len(questions), one.question,
                                    one.context, one.options, one.recommended, own=one.own, pointer=box.pointer))
    return found


def _tasks(call_id: str, at: float | None, arguments: object, box: tasksbox.Box) -> TasksAsked | None:
    """The task list of the call `call_id` where the dialog `box` shows it; None where it shows another."""
    rendered = task_lines(arguments)
    if rendered is None:
        return None
    lines, gate = rendered
    shown = max(0, tasksbox.BODY_MOST - 2)  # the box's lines less the proposal's head and the blank line under it
    if gate != box.gate or box.more != max(0, len(lines) - shown) or len(box.body) != min(len(lines), shown) \
            or not all(tasksbox._own(drawn, line) for drawn, line in zip(box.body, lines)):
        return None
    summary = arguments.get("change_summary")
    return TasksAsked(TASKS_CALL + call_id, at, tuple(lines), gate, summary if isinstance(summary, str) else None,
                      box.pointer)


def on_screen(reading: "Reading", lines: list[str]) -> tuple["Reading | None", str | None]:
    """What `lines`, a look at the session's pane, give of the waiting calls of `reading` that are pi-goal-x's
    two (the module's docstring): the reading to keep and why it is no question, None where it is one; and no
    reading, by NO_DIALOG, where the pane shows neither dialog or no such call waits. And for a dialog whole
    under a waiting script's call, `unknown` by the cause `script` (the module's "A dialog that a script
    opened")."""
    from agent_inbox.readers.pinative import Reading, unknown  # which imports this module inside a function
    calls = [(call_id, QUEST_TOOL, _one(arguments)) if tool == OLD_QUEST_TOOL else (call_id, tool, arguments)
             for call_id, tool, arguments in reading.waiting
             if tool in (QUEST_TOOL, OLD_QUEST_TOOL, TASKS_TOOL) and isinstance(call_id, str)]
    unfit = unknown("screen-unfit")
    if any(tool == TASKS_TOOL for _, tool, _ in calls):
        box = tasksbox.read(lines)
        if isinstance(box, str):
            return unfit, box
        if box is not None:
            found = [asked for call_id, tool, arguments in calls if tool == TASKS_TOOL
                     for asked in [_tasks(call_id, reading.waiting_at, arguments, box)] if asked is not None]
            return (Reading("pending", found[0]), None) if len(found) == 1 else (unfit, "match")
    if any(tool == QUEST_TOOL for _, tool, _ in calls):
        box = questbox.read(lines)
        if isinstance(box, str):
            return unfit, box
        if box is not None and box.kind == questbox.EDITOR:
            return unfit, "typed"
        if box is not None:
            found = [asked for call_id, tool, arguments in calls if tool == QUEST_TOOL
                     for questions in [questions_of(arguments)] if questions is not None
                     for asked in _quest(call_id, reading.waiting_at, questions, box)]
            if len(found) != 1:
                return unfit, "match"
            if box.kind == questbox.REVIEW and not box.ready:
                return unfit, "unanswered"
            return Reading("pending", found[0]), None
    if any(tool == SCRIPT_TOOL for _, tool, _ in reading.waiting) and (
            isinstance(tasksbox.read(lines), tasksbox.Box) or isinstance(questbox.read(lines), questbox.Box)
            or goalbox.read_box(lines) is not None):
        return unfit, "script"  # a dialog of pi-goal-x's that a script opened: no call of the record's says whose
    return None, NO_DIALOG
