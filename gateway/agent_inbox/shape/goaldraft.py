"""A Pi session's pending goal draft as an item (the contracts' C8.23): the `propose_goal_draft` call that
`readers.pinative` read of the session's own file, and whose dialog its screen showed whole, shaped as the
question that it is.

The item is the one that a session's `ask_user` call has (`shape.piask.shape_native`): a `poll` in the blocking
run, its id made of the call's, its session's own Chat. What is its own:

- **Its ask** is the dialog's own header, a sisyphus draft's or every other draft's (`ASKS`).
- **Its options** are the dialog's three rows, in its order, keyed 1, 2 and 3 under the dialog's own labels
  (`executors.goalbox.LABELS`), none with a word of the gateway's under it and none recommended. It takes no typed
  answer: the dialog has no row for one.
- **Its context** is the draft as the record holds it: for a tweak, first, in plain words, that it changes the
  running goal (CHANGES_GOAL), which the dialog's own rows do not say; the objective; the tasks; and what the
  dialog itself shows of the rest: the budget and whether the goal continues by itself, and, as the screen's
  own line said it at the reading, whether the auditor is on. A tweak that names no budget keeps its goal's,
  which the record does not hold, so none is said; and nothing is said of the auditor where the screen said
  nothing, but where the record says that the draft began with it off (AUDITOR_UNSEEN). Tasks that the reader left
  out are said to be missing (TASKS_MISSING).
- **Its risk** is `risky` by a floor of its own (GOAL_RULE), never `routine`: Confirm starts a goal that then
  goes on by itself and spends tokens, or changes one that runs. It is assessed on the fixed ask and the fixed
  labels alone, which hold no word of the vocabulary; the draft's words are context, where a word of the
  vocabulary is a mark and no more, since an objective names pushes and deploys as a matter of course.

**Auto-approve** takes it by its first row, Confirm (`confirms`; C8.22, John's J254; CC-260), and its executor turns
the auditor on before the row. Not where the item says AUDITOR_UNSEEN, since an auditor that is not seen cannot be seen
turned on; nor TASKS_MISSING; nor RESULT_UNREAD, which the item says where any words of the call, shown or not, could
pass for those that end its result's summary (`GoalAsked.plain`).

The rule that the floor records is also how the item is known for a goal draft's wherever it is stored
(`is_goal`): no other shaper writes it, and no word of a session can.

Every word of the draft is the session's, so each is cleaned as pane text is, and the item is Positron's as its
session is (C1.6).
"""
from agent_inbox.executors.goalbox import CONFIRM, HEADERS, LABELS, kind_of
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.pinative import GoalAsked
from agent_inbox.shape.piask import no_terminal, served, shape_native

GOAL_RULE = "goal-draft"  # C1.2's rule of the risk that stands on this item's own floor
ASKS = {kind: header.strip() for header, kind in HEADERS.items()}  # the ask, by the header's kind
CHANGES_GOAL = "Changes the running goal"  # said first of a tweak
AUDITOR_ON, AUDITOR_OFF = "Auditor on", "Auditor off"
AUDITOR_UNSEEN = "Auditor off as the draft began; the dialog does not show it"  # its line did not fit the pane (CC-260)
TASKS = "**Tasks**"
TASKS_MISSING = "**Some of its tasks are not shown here**"
RESULT_UNREAD = "**What comes of it cannot be read here: its words read like the end of pi-goal-x's result**"


def is_goal(item: dict) -> bool:
    """Whether `item` is the item of a goal draft's call: a session's own call's (`piasks.is_native`) whose risk
    stands on this shaper's floor."""
    return (item["id"].startswith("page:") and item["native"].get("tool_use_id") is not None
            and item["risk"]["rule"] == GOAL_RULE)


def confirms(item: dict) -> str | None:
    """The key of the row that Auto-approve takes of a goal draft's `item` (the module's "Auto-approve"): Confirm, where
    its options are the dialog's three rows, each enabled; None for any other."""
    rows = [(str(number), label, True) for number, label in enumerate(LABELS, 1)]
    if [(one["key"], one["label"], one["enabled"]) for one in item["options"] or ()] != rows:
        return None
    words = item["context"] or ""
    return None if any(one in words for one in (AUDITOR_UNSEEN, TASKS_MISSING, RESULT_UNREAD)) else str(CONFIRM)


def _context(asked: GoalAsked) -> str | None:
    """The draft as Markdown (the module's docstring), each word of it cleaned; None where nothing is left."""
    tweak = asked.mode == "tweak"
    tasks = [(served(name), served(title)) for name, title in asked.tasks]
    listed = "\n".join(f"- {title}" if name is None else f"- {name}: {title}" for name, title in tasks
                       if title is not None)
    facts = []
    if asked.budget_given or not tweak:  # a tweak that names none keeps its goal's, which is not the record's to say
        facts.append("Budget: none" if asked.budget is None else f"Budget: {asked.budget} tokens")
    if not tweak:
        facts.append("Auto-continue: yes" if asked.auto_continue else "Auto-continue: no")
    if asked.auditor is not None:
        facts.append(AUDITOR_ON if asked.auditor else AUDITOR_OFF)
    elif asked.audited is False:
        facts.append(AUDITOR_UNSEEN)
    parts = [f"**{CHANGES_GOAL}**" if tweak else None, served(asked.objective),
             *((TASKS, listed) if listed else ()), None if asked.whole else TASKS_MISSING,
             None if asked.plain else RESULT_UNREAD, "\n".join(f"- {fact}" for fact in facts)]
    return "\n\n".join(part for part in parts if part) or None


def shape_goal_draft(session: Session, asked: GoalAsked, *, positron_hosts: tuple[str, ...], first_seen: float) -> dict:
    """The item of `asked`, a pending `propose_goal_draft` call of `session` whose dialog the screen showed
    whole: all of it but `seq`, `rev`, `display_digest` and `tag`, which the store fills (the module's
    docstring). Its options are enabled, a tap answers it (`executors.nativegoal`); but for a session with no
    tmux session's name that the gateway may give to tmux, whose item says so (NO_TERMINAL)."""
    needs = no_terminal(session)
    return shape_native(session, asked.call_id, asked.asked_at, ASKS[kind_of(asked.mode)], _context(asked),
                        [(label, None) for label in LABELS], positron_hosts=positron_hosts, first_seen=first_seen,
                        needs=needs, floor="risky", floor_rule=GOAL_RULE)
