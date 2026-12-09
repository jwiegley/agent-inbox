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
- **a page of the task list's review** (CC-171; `executors.tasksbox`'s "A page") is the call's by its place
  and by every line of the proposal that it shows. The review's text is the goal's gate (GATE_NOW), the goal's
  own tasks with their progress, a blank line, the proposed gate (GATE_NEXT) and the proposed tasks, a line
  each (`paged_lines`); the dialog wraps each line at PAGE_WIDTH columns (`wrapped`) and shows PAGE_LINES of
  the wrapped lines a page. The call says the proposal and not the goal's own tasks, which are in no call. So a
  page is the call's where some count of the goal's own lines makes the review as long as the pages' count
  says, exactly so on the last page, and puts every line of the page where the review has it: the goal's gate
  on the first two, the blank line and the proposal's lines each at its place, and a line of the goal's own
  tasks, which may read anything but is never blank, at every other. A call with no word of
  `block_completion` keeps the goal's gate, so its two gates read alike. A page that shows the goal's own
  tasks alone is the call's by its place alone, and a page before the last does not say where the proposal
  ends: the screen's witness is weaker there than a whole list's, and the record's is what it was.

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

**Whose dialog** (the review of CC-171, 2026-12-08). Two things the screen cannot say of a task list's dialog,
and the reader therefore refuses. *A script's call beside a direct one.* Staged on a real Pi under a scripted
provider: of one message that holds a `codemode` call whose script calls `set_goal_tasks` and a direct
`set_goal_tasks` call, the first call's dialog stands while both calls show no result, the script's where it
is the first, and the other's opens when the first is answered. A page of the goal's own tasks, and a whole
list past the lines that its box shows, hold none of a call's words; so the script's dialog could be taken for
the direct call's, and an item would show one list while its answer confirmed another. So wherever a script's
call waits too, a task list's dialog whole is `script`, whatever it shows, and is tied to no call. *Two
direct calls.* A page is tied only where one `set_goal_tasks` call waits: with two, a page that fits one of
them by its place, or even by its words, where the goal's own tasks read as the other's proposal does, is
`match`, and so Health's, until one call waits alone. The whole list's dialog is tied by the lines that it
shows, as it was, to the one call whose lines they are.

**What a question is here.** For the questionnaire, the tab that the dialog shows now: a call of several
questions is several questions one after another, each with an id of its own, and then its review. The session's
own record says nothing of which tab stands, so nothing is kept of it: the screen says it at every look. And
for a task list that is reviewed a page at a time, the page that the dialog shows now, in the same way: each
page is a question with an id of its own (PAGE_CALL), its first row `Next page` until the last.

**The whole review as one question** (CC-176; John's answer of 2026-12-08, J195, "One Confirm (Recommended)").
Where the record says the goal's own tasks (`readers.goaltasks`; `Reading.tasks`), the whole text of the review
can be told beforehand: the goal's gate, its own tasks with their progress, a blank line, the proposed gate and
the proposed tasks (`review_lines`), wrapped and cut into pages as the dialog does. The dialog is then THE
REVIEW'S (`ReviewAsked`), one question under the call's own id (TASKS_CALL), where all of this holds, and a
page of its own (PAGE_CALL, as above) where any of it does not:

- the dialog stands at its FIRST page (below, "Only from the first page");
- exactly one `set_goal_tasks` call waits and no script's call beside it (the rules of "Whose dialog");
- the dialog's count of pages is the count that the text makes, no more than REVIEW_PAGES_MOST;
- EVERY line that the page shows is the line that the text has at that place of that page, and the page shows
  as many lines as the text has there: white space at a line's end apart, which no screen can show;
- every line of the text is served as it stands (`sanitize`): an item must show what the dialog shows, so a
  line that the cleaning would change, a credential's mask among them, leaves the review a page an item.

So the record's word only predicts, and each look decides: a prediction that the screen does not bear out, on
the page that stands, is no review here. The pages that do not stand are not seen by this look; the gateway's
Confirm looks at each of them before its key (`executors.nativegoalask`).

**Only from the first page** (the review of CC-176, 2026-12-09). A look bears out the page that stands and no
other, and the pages before it cannot be seen again. A record's word that is not the goal's, as where the goal's
file was changed with no word in this record, can tell a first page that pi-goal-x never drew, a task's status,
its title or the gate, while every later page reads the same; so at a later page the whole review's item would
show a text that nobody held to the screen, and its Confirm would pass it. So the reader makes the whole
review's question at the first page alone: a later page is a page of its own, whatever the record says, and
shows exactly what stands. Only the gateway's own walk, which began at the first page and held every page
before this one to the same review, reads a later page as the review's (`on_screen`'s `walked`).
"""
import dataclasses
import re
import unicodedata
from typing import TYPE_CHECKING

from agent_inbox.executors import goalbox, questbox, tasksbox
from agent_inbox.executors.questbox import squeezed
from agent_inbox.readers.goaltasks import TASKS_MOST, TASKS_TOOL, GoalTasks, escaped, said
from agent_inbox.sanitize import sanitize, strip_ansi

if TYPE_CHECKING:  # the reader's own module imports this one inside a function
    from agent_inbox.readers.pinative import Reading

QUEST_TOOL = "goal_questionnaire"  # pi-goal-x's tool that opens the questionnaire; TASKS_TOOL opens the other
# The questionnaire's tool of one question up to pi-goal-x 0.34.1, whose arguments are the question's own members
# and no list of questions: the name that the fleet's records of a questionnaire bear (2026-12-06)
OLD_QUEST_TOOL = "goal_question"
QUEST_CALL, TASKS_CALL = "pi-goal-question:", "pi-goal-tasks:"  # the heads of the ids that their questions go by
# The head of the id of a page of a task list's review, the page's number and STEP before the call's id, so that
# the call's id is whatever follows the first STEP: a head of its own, since a call's id may hold anything
PAGE_CALL = "pi-goal-tasks-page:"
TASKS_CALLS = (TASKS_CALL, PAGE_CALL)  # a task list's question, the whole list's or a page's
_PAGE_ID = re.compile(r"([1-9][0-9]*)#(.+)", re.DOTALL)
STEP = "#"  # between a questionnaire's call and the number of the tab, in the id of a tab's question
NO_DIALOG = "no-dialog"  # the cause of a look that found neither dialog (`readers.wardenscreen.NO_DIALOG`)
# The most pages of a review that is one question (the module's "The whole review as one question"): one answer
# then turns them all, a page a key, and a longer review is a page an item. Sixty pages are 240 wrapped lines.
REVIEW_PAGES_MOST = 60
# A task list's review a page at a time (the module's docstring): the lines of a page and the columns of a line
# (pi-goal-x's `taskConfirmationPages` and `wrapReviewLine`), and the two lines of the gates with their two words
PAGE_LINES, PAGE_WIDTH = tasksbox.PAGE_LINES, 30
GATE_NOW, GATE_NEXT = "Current completion gate: {}", "Proposed completion gate: {}"
GATES = ("enabled", "disabled")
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
    word of what changes, which the dialog does not show. `pointer` is the row that the pointer was seen on.
    For a list that is reviewed a page at a time, the page that the dialog shows: `page`, its number from 1, of
    `pages`; `shown`, the page's own lines as the screen has them; `lines`, the proposed tasks as that dialog
    renders them; and `gate`, whether the call itself sets `block_completion`."""
    call_id: str
    asked_at: float | None
    lines: tuple[str, ...]
    gate: bool
    summary: str | None = dataclasses.field(default=None, compare=False)
    pointer: int | None = dataclasses.field(default=None, compare=False)
    page: int | None = None
    pages: int | None = None
    shown: tuple[str, ...] = ()

    @property
    def last(self) -> bool | None:
        """Whether the page is the review's last, whose first row confirms the list; None for a whole list."""
        return None if self.page is None else self.page == self.pages


@dataclasses.dataclass(frozen=True)
class ReviewAsked:
    """A task list's review as one question (the module's "The whole review as one question"): `lines`, the
    review's whole text as pi-goal-x renders it, a line each and unwrapped, the goal's gate and its own tasks
    with their progress, a blank line, the proposed gate and the proposed tasks; `pages`, how many pages the
    dialog shows it in. And of the look that read it, no part of what the question is: `page`, the page that
    stood, from 1, every line of which was that page's of `lines`, the first for the reader and any for the
    gateway's own walk; `pointer`, the row that the pointer was seen on; and `summary`, the call's own word of
    what changes."""
    call_id: str
    asked_at: float | None
    lines: tuple[str, ...]
    pages: int
    summary: str | None = dataclasses.field(default=None, compare=False)
    pointer: int | None = dataclasses.field(default=None, compare=False)
    page: int = dataclasses.field(default=1, compare=False)

    @property
    def last(self) -> bool:
        """Whether the page that stood is the review's last, whose first row confirms the list."""
        return self.page == self.pages


def call_of(asked_id: str) -> str | None:
    """The id of the session's own call that the question `asked_id` is of; None for an id of neither dialog."""
    if asked_id.startswith(TASKS_CALL):
        return asked_id[len(TASKS_CALL):]
    if asked_id.startswith(PAGE_CALL):
        found = _PAGE_ID.fullmatch(asked_id[len(PAGE_CALL):])
        return None if found is None else found[2]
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


def paged_lines(arguments: object) -> list[str] | None:
    """The proposed tasks as the review that is shown a page at a time renders them (the patched pi-goal-x's
    `convertFlatTasks` and `renderTaskLines`, and the dialog's `safeReviewText` over them): a task a line, its
    id and its title each as JSON writes a string, a parent's `(lightweight)`, a task's contract, and a subtask
    indented under its task; None for a list that the tool refuses, which opens no dialog."""
    flat = arguments.get("tasks") if isinstance(arguments, dict) else None
    if task_lines(arguments) is None:  # the checks of the list's form that both drawings' tools share
        return None
    names = [one["id"].strip() for one in flat]
    parents = {one["id"].strip(): (one.get("parent_id") or "").strip() or None for one in flat}
    for one in flat:
        if not isinstance(one.get("verification_contract"), (str, type(None))):
            return None
        if one.get("lightweight_subtasks") is True and one["id"].strip() not in parents.values():
            return None  # `lightweight_subtasks` is a parent's alone
    lines: list[str] = []

    def render(parent: str | None, indent: int) -> None:
        for name, one in zip(names, flat):
            if parents[name] == parent:
                light = " (lightweight)" if one.get("lightweight_subtasks") is True else ""
                contract = (one.get("verification_contract") or "").strip()
                line = f"{'  ' * indent}- {said(name)}: {said(one['title'].strip())}{light}" \
                       f"{f' contract: {said(contract)}' if contract else ''}"
                lines.append(escaped(line))
                render(name, indent + 1)
    render(None, 0)
    return lines


def _columns(char: str) -> int:
    """The columns that the dialog counts for `char`: none for a mark and a format character, which stay with the
    character before them, two for a wide one, else one. An approximation of Pi's own count, which is exact for
    the plain words that it was held to (`tests.test_goal_dialogs`): where it is not, a page fails to match and
    is no question."""
    if unicodedata.combining(char) or unicodedata.category(char) in ("Mn", "Me", "Cf"):
        return 0
    return 2 if unicodedata.east_asian_width(char) in ("W", "F") else 1


def wrapped(line: str) -> list[str]:
    """`line` as the review wraps it (pi-goal-x's `wrapReviewLine`): cut before the character that would pass
    PAGE_WIDTH columns, nothing dropped, white space least of all; an empty line is one empty line."""
    parts, part, width = [], "", 0
    for char in line:
        size = _columns(char)
        if width + size > PAGE_WIDTH:
            parts.append(part)
            part, width = "", 0
        part += char
        width += size
    return [*parts, part]


def _page(call_id: str, at: float | None, arguments: object, box: tasksbox.Box) -> TasksAsked | None:
    """The page of the review of the call `call_id` where the dialog `box`, a page, shows it; None where it
    shows another's (the module's "a page of the task list's review")."""
    rendered = paged_lines(arguments)
    said = arguments.get("block_completion") if isinstance(arguments, dict) else None
    if rendered is None or not isinstance(said, (bool, type(None))):
        return None
    first = PAGE_LINES * (box.page - 1)
    totals = [first + len(box.body)] if box.last \
        else range(PAGE_LINES * (box.pages - 1) + 1, PAGE_LINES * box.pages + 1)
    drawn = [line.rstrip() for line in box.body]

    def fits(head: list[str], tail: list[str], total: int) -> bool:
        begins = total - len(tail)  # where the proposal begins; the blank line is before it, and before that the goal's
        if begins - 1 < len(head):
            return False
        for at_line, line in enumerate(drawn, first):
            if at_line < len(head):
                wanted = head[at_line]
            elif at_line >= begins:
                wanted = tail[at_line - begins]
            elif at_line == begins - 1:
                wanted = ""
            else:  # a line of the goal's own tasks: anything, and never blank
                if not line:
                    return False
                continue
            if line != wanted.rstrip():
                return False
        return True

    for now in GATES:
        then = now if said is None else GATES[0 if said else 1]
        head = wrapped(GATE_NOW.format(now))
        tail = [part for line in (GATE_NEXT.format(then), *rendered) for part in wrapped(line)]
        if any(fits(head, tail, total) for total in totals):
            summary = arguments.get("change_summary")
            return TasksAsked(f"{PAGE_CALL}{box.page}{STEP}{call_id}", at, tuple(rendered), said is True,
                              summary if isinstance(summary, str) else None, box.pointer, box.page, box.pages,
                              box.body)
    return None


def review_lines(own: GoalTasks, arguments: object) -> list[str] | None:
    """The whole text of the review that `set_goal_tasks` shows for a call's `arguments` over a goal whose own
    tasks are `own`, a line each (pi-goal-x's `proposalText`): the goal's gate, its own tasks with their
    progress, a blank line, the gate that the call leaves, which is the goal's own where the call says nothing
    of it, and the proposed tasks. None for arguments that the tool refuses."""
    rendered = paged_lines(arguments)
    gate = arguments.get("block_completion") if isinstance(arguments, dict) else None
    if rendered is None or not isinstance(gate, (bool, type(None))):
        return None
    then = own.gate if gate is None else gate
    return [GATE_NOW.format(GATES[0 if own.gate else 1]), *own.lines, "", GATE_NEXT.format(GATES[0 if then else 1]),
            *rendered]


def pages_of(lines: tuple[str, ...] | list[str]) -> list[list[str]]:
    """The pages in which the dialog shows a review whose text is `lines`: each line wrapped (`wrapped`), and
    PAGE_LINES of the wrapped lines a page (pi-goal-x's `taskConfirmationPages`)."""
    parts = [part for line in lines for part in wrapped(line)]
    return [parts[at:at + PAGE_LINES] for at in range(0, len(parts), PAGE_LINES)]


def _review(call_id: str, at: float | None, arguments: object, box: tasksbox.Box, own: GoalTasks) -> ReviewAsked | None:
    """The review of the call `call_id` over a goal whose own tasks the record says are `own`, where the dialog
    `box`, a page, shows that page of it line for line; None where it does not (the module's "The whole review
    as one question")."""
    lines = review_lines(own, arguments)
    if lines is None or any(sanitize(strip_ansi(line)) != line for line in lines):
        return None
    pages = pages_of(lines)
    if len(pages) > REVIEW_PAGES_MOST or box.pages != len(pages) or not 1 <= box.page <= len(pages):
        return None
    if [line.rstrip() for line in box.body] != [part.rstrip() for part in pages[box.page - 1]]:
        return None
    summary = arguments.get("change_summary")
    return ReviewAsked(TASKS_CALL + call_id, at, tuple(lines), len(pages),
                       summary if isinstance(summary, str) else None, box.pointer, box.page)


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


def on_screen(reading: "Reading", lines: list[str], *, walked: bool = False) -> tuple["Reading | None", str | None]:
    """What `lines`, a look at the session's pane, give of the waiting calls of `reading` that are pi-goal-x's
    two (the module's docstring): the reading to keep and why it is no question, None where it is one; and no
    reading, by NO_DIALOG, where the pane shows neither dialog or no such call waits. And for a dialog whole
    under a waiting script's call, `unknown` by the cause `script` (the module's "A dialog that a script
    opened"), the task list's also where a direct call of its tool waits beside the script's (the module's
    "Whose dialog"). The first page of a task list's review is the whole review's question where `reading`
    carries the goal's own tasks and the page bears them out; any other page is a page's own, and so is the
    first where it does not (the module's "The whole review as one question"). `walked` is the gateway's own
    walk's alone, which has held every page before the one that stands to the same review: a later page that
    bears the record out is then the review's too (the module's "Only from the first page")."""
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
            # Whose dialog it is, where the screen cannot say (the module's "Whose dialog"): a script's, wherever a
            # script's call waits too; and no call's, for a page while more than one list waits.
            if any(tool == SCRIPT_TOOL for _, tool, _ in reading.waiting):
                return unfit, "script"
            lists = [(call_id, arguments) for call_id, tool, arguments in calls if tool == TASKS_TOOL]
            if box.page is not None and len(lists) != 1:
                return unfit, "match"
            # The whole review, where the record tells it: at its first page, or under the gateway's own walk
            if box.page is not None and reading.tasks is not None and (box.page == 1 or walked):
                whole = _review(lists[0][0], reading.waiting_at, lists[0][1], box, reading.tasks)
                if whole is not None:
                    return Reading("pending", whole), None
            tied = _tasks if box.page is None else _page
            found = [asked for call_id, arguments in lists
                     for asked in [tied(call_id, reading.waiting_at, arguments, box)] if asked is not None]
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
