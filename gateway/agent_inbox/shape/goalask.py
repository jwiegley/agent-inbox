"""pi-goal-x's questionnaire and its task list confirmation as items (the contracts' C8.29; CC-159): what
`readers.goaldialogs` read of a session's own record and of its screen together, shaped as the questions that
they are. Each is the item that a session's `ask_user` call has (`shape.piask.shape_native`): a `poll` in the
blocking run, its id made of the question's, its session's own Chat.

**A question's tab of the questionnaire** (`shape_quest`): its ask is the question's words and its options are
the question's own, in the dialog's order, keyed from 1 under their own labels, none with a word of the
gateway's. The row of his own answer is no option of the item, and the item takes no typed answer: the dialog's
editor is his at the terminal. Its context is the question's, and before it, for a call of several questions,
which of them this is (`Question 2 of 3`). **The review** is C1.2's Form at its review, as a call of several
questions has one (`shape.piask.shape_form`): the same ask, the one option `Submit answers`, and the answers as
its context, a line each, as the review showed them. So it is the gateway's own to submit, and is never shown
while that works (`executors.ownsubmit`; John's word of 2026-12-03). Both are `routine` by their floor: the
answers are his own, and drafting a goal starts nothing until its own dialog is confirmed (C8.23). The words
are a session's, so the vocabulary can raise it as it raises any question.

**The task list** (`shape_tasks`): its ask is the dialog's title, its options the dialog's two rows under their
own labels with the dialog's own descriptions, and its context the call's own word of what changes, where it
gives one, the proposed tasks, a line each, a subtask under its task, and, where the call sets it, that the
goal cannot complete until every task is done (GATED). It is `risky` by a floor of its own (TASKS_RULE), never
`routine`: Confirm replaces the plan of a goal that then goes on by itself. As for a goal draft, it is assessed
on the fixed ask and the fixed labels alone, and a task's words are context.

**A page of a task list's review** (CC-171; `readers.goaldialogs`): the same item of the page that the dialog
shows, under an id of the page's own. Its options are that page's two rows with their descriptions, `Next page`
before `Keep current tasks` on every page but the last, so that each page is turned by his own answer and
nothing of the review is passed over for him. Its context is the call's word of what changes, then which page
this is (PAGE_OF) with the page's own lines as the screen has them, then the whole proposed list under
PROPOSED, a line a task as that dialog renders it, and GATED where the call sets it. Every page is `risky` by
the same floor: the review is one act, and its last page confirms.

**A task list's whole review** (`shape_review`; CC-176; John's answer of 2026-12-08, J195): where the record
says the goal's own tasks, the review that is shown a page at a time is ONE item, under the call's own id,
while its first page stands; a later page is a page's own item (`readers.goaldialogs`, "Only from the first
page"). Its options are the dialog's last two rows with their descriptions, `Confirm task list`
and `Keep current tasks`: Confirm is the gateway's to carry through every page from the first, each held to
this item's content before its key (`executors.nativegoalask`), and Keep is one Enter on that first page.
Its context is the call's word of what changes, where it gives one; then the review's whole text in a fenced
block (FENCE), a line each as pi-goal-x renders it and exactly as the dialog's pages show it, unwrapped: the
goal's gate, its own tasks with their progress, a blank line, the proposed gate and the proposed tasks; and
last the gateway's own line of what Confirm does (TURNS), with the count of the dialog's pages. The block is
there because a task's words are no Markdown and every character of a line counts; no line of the review can
end it, each beginning with a gate's fixed word or with a task's `- "`. It is `risky` by the same floor. An
item whose lines the cleaning would change cannot say what the dialog shows: the reader makes no such review,
and one that reached here all the same is answered at the terminal.

How each is known wherever it is stored: by the head of its call's id (`is_quest`), which no call of a session's
own has, and for the task list by its rule too (`is_tasks`), which no other shaper writes.

Every word of a question, an answer and a task is the session's, so each is cleaned as pane text is, and the
item is Positron's as its session is (C1.6).
"""
from agent_inbox.executors import tasksbox
from agent_inbox.ids import TMUX_NAME
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.goaldialogs import QUEST_CALL, TASKS_CALLS, QuestAsked, ReviewAsked, TasksAsked
from agent_inbox.shape.piask import REVIEW_ASK, served, shape_native
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SUBMIT_ANSWERS

TASKS_RULE = "goal-task-list"  # C1.2's rule of the risk that stands on the task list's own floor
TASKS_ASK = tasksbox.TITLE
WHICH = "Question {step} of {of}"
GATED = "The goal cannot complete until every task is done."
PAGE_OF = "Page {page} of {pages}:"  # before the lines of a page of the review
PROPOSED = "Proposed tasks:"  # before the whole proposed list, under a page
FENCE = ("```text", "```")  # around a whole review's text, in the item's context: shown as it stands
# Under a whole review's text: what the item's Confirm does (CC-176)
TURNS = ("This review has {pages} at the terminal. Confirm turns each page that is left there, checked against "
         "what is shown here before its key, and confirms the last.")


def _call(item: dict) -> str:
    call = item["native"].get("tool_use_id")
    return call if item["id"].startswith("page:") and isinstance(call, str) else ""


def is_quest(item: dict) -> bool:
    """Whether `item` is the item of a tab of pi-goal-x's questionnaire: a session's own (`piasks.is_native`)
    whose call's id is such a question's."""
    return _call(item).startswith(QUEST_CALL)


def is_tasks(item: dict) -> bool:
    """Whether `item` is the item of a task list's confirmation, the whole list's or a page's of its review: a
    session's own whose call's id is such a question's and whose risk stands on this shaper's floor."""
    return _call(item).startswith(TASKS_CALLS) and item["risk"]["rule"] == TASKS_RULE


def _needs(session: Session) -> str | None:
    """Why the inbox does not answer in this session's pane, None where it does: a session with no tmux
    session's name that the gateway may give to tmux says so (NO_TERMINAL)."""
    return None if isinstance(session.tmux_session, str) and TMUX_NAME.fullmatch(session.tmux_session) else NO_TERMINAL


def shape_quest(session: Session, asked: QuestAsked, *, positron_hosts: tuple[str, ...], first_seen: float,
                progress: object | None = None) -> dict:
    """The item of `asked`, the tab that a questionnaire's dialog shows in the pane of `session`: all of it but
    `seq`, `rev`, `display_digest` and `tag`, which the store fills (the module's docstring). A tap answers it
    (`executors.nativegoalask`). `progress` is a form's, which this is none of."""
    if asked.question is None:
        answers = [served(answer) for answer in asked.answers]
        context = "\n".join(f"- q{number}: {answer}" for number, answer in enumerate(answers, 1) if answer) or None
        ask, titled = REVIEW_ASK, [(SUBMIT_ANSWERS, None)]
    else:
        which = WHICH.format(step=asked.step, of=asked.of) if asked.of > 1 else None
        context = "\n\n".join(part for part in (which, served(asked.context)) if part) or None
        ask, titled = served(asked.question), [(served(option) or "", None) for option in asked.options]
    item = shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=_needs(session))
    if asked.question is None:  # C1.2's Form at its review: `executors.ownsubmit` knows it by this, and submits it
        item["form"] = {"step": asked.step, "steps": asked.step, "review": True}
        item["native"]["question_index"] = asked.step - 1
    return item


def shape_tasks(session: Session, asked: TasksAsked, *, positron_hosts: tuple[str, ...], first_seen: float,
                progress: object | None = None) -> dict:
    """The item of `asked`, a task list that waits for its confirmation in the pane of `session`: all of it but
    `seq`, `rev`, `display_digest` and `tag` (the module's docstring). A tap answers it
    (`executors.nativegoalask`). `progress` is a form's, which this is none of."""
    def indented(line: str, mark: str = "") -> str | None:
        text = served(line.strip())
        return None if text is None else f"{' ' * (len(line) - len(line.lstrip(' ')))}{mark}{text}"

    if asked.page is None:
        listed = "\n".join(text for text in (indented(line, "- ") for line in asked.lines) if text is not None)
        parts = (served(asked.summary), listed, GATED if asked.gate else None)
    else:  # a page of the review: its own lines as the screen has them, a blank one blank, and the whole proposal
        shown = "\n".join([PAGE_OF.format(page=asked.page, pages=asked.pages),
                           *(indented(line) or "" for line in asked.shown)])
        listed = [text for text in map(indented, asked.lines) if text is not None]
        parts = (served(asked.summary), shown, "\n".join([PROPOSED, *listed]) if listed else None,
                 GATED if asked.gate else None)
    context = "\n\n".join(part for part in parts if part) or None
    item = shape_native(session, asked.call_id, asked.asked_at, TASKS_ASK, context, list(tasksbox.rows_of(asked.last)),
                        positron_hosts=positron_hosts, first_seen=first_seen, needs=_needs(session))
    item["risk"] = assess(ask=item["ask"], options=item["options"], command=None, context=item["context"],
                          floor="risky", floor_rule=TASKS_RULE)
    return item


def shape_review(session: Session, asked: ReviewAsked, *, positron_hosts: tuple[str, ...], first_seen: float,
                 progress: object | None = None) -> dict:
    """The item of `asked`, a task list's whole review that waits in the pane of `session` at its first page:
    all of it but `seq`, `rev`, `display_digest` and `tag` (the module's docstring). A tap answers it
    (`executors.nativegoalask`). `progress` is a form's, which this is none of."""
    shown = [sanitize(strip_ansi(line)) for line in asked.lines]
    pages = "1 page" if asked.pages == 1 else f"{asked.pages} pages"
    text = "\n".join([FENCE[0], *shown, FENCE[1]])
    context = "\n\n".join(part for part in (served(asked.summary), text, TURNS.format(pages=pages)) if part)
    # A line that is not served as the dialog shows it: the item cannot stand for the pages (the reader makes none)
    needs = _needs(session) or (None if shown == list(asked.lines) else ANSWER_IN_PANE)
    item = shape_native(session, asked.call_id, asked.asked_at, TASKS_ASK, context, list(tasksbox.rows_of(True)),
                        positron_hosts=positron_hosts, first_seen=first_seen, needs=needs)
    item["risk"] = assess(ask=item["ask"], options=item["options"], command=None, context=item["context"],
                          floor="risky", floor_rule=TASKS_RULE)
    return item
