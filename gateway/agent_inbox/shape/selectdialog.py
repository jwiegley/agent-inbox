"""A select dialog that a script's call opened, as an item (CC-231): the dialog in pi-goal-x's questionnaire frame
that the reader found standing over a Pi session's one waiting call, read the same at two looks
(`readers.selectscreen`), shaped as the poll that it is.

The item is the one that a session's own call has (`shape.piask.shape_native`): a `poll` in the blocking run, its
id made of the question's, which is the waiting call's and the dialog's own (`selectscreen.select_call`), its
session's own Chat. What is its own:

- **Its ask** is the dialog's question as its line shows it.
- **Its options** are the dialog's rows, in its order, keyed from 1 under their titles, each with its description
  under it where the row has one, and the starred row marked recommended. The row of his own answer is no option:
  it opens the dialog's editor, which is his at the terminal, and the item takes no typed answer. So one tap
  answers it, from its row and from its screen (J252), by keys (`executors.nativeselect`).
- **Its context** says the session and the tool of the call that waits on the dialog, and that it was read from
  the screen; then the dialog's own context, its lines as the screen showed them, in a fenced block, since they
  are no Markdown and every line counts. It says nothing of pi-goal-x's completion auditor, which the gateway
  turns on before any row is taken (John's J254 of 2026-12-21, "that should always be enabled"), as CC-226's item
  of a goal draft through the bridge says nothing of it.
- **A shortened context** (CC-258; `selectbox.Box.cut`) is said to be one, over the block (SHORTENED), and a goal
  draft's proposal shown so stands on SELECT_RULE, so Auto-approve leaves it to John: neither the draft's words nor
  its auditor's line are all on the screen.
- **Its risk** is `risky` by a floor of its own, under the gateway's assessment, which may raise it: a script's
  prompt on a call at work. Its rule says which floor: GOAL_RULE for pi-goal-x's proposal of a goal draft
  (`is_draft`), whose Confirm starts a goal that goes on by itself, and SELECT_RULE for every other dialog.

**Auto-approve** (C8.22; John's J254: "Auto-accept should always accept "Confirm" and "Enabled" for these types of
questions") takes the proposal of a goal draft, and no other such item, by its row titled exactly CONFIRM
(`confirms`), as CC-226 takes the bridge's (`executors.ownsubmit`, its CONFIRMS and CONFIRM): by that exact title,
at its level as any question is, with the auditor turned on by the executor before the row; and where the titles
are not exact it takes nothing, and the poll is shown.

How the item is known wherever it is stored: by the head of its call's id (`is_select`), which no call of a
session's own has.

Every word is the screen's, so each is cleaned as pane text is, and the item is Positron's as its session is
(C1.6).
"""
import re

from agent_inbox.executors.goalbox import HEADERS
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.selectscreen import SELECT_CALL, SelectAsked
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.piask import no_terminal, served, shape_native

SELECT_RULE = "script-select"  # C1.2's rule of the risk that stands on this item's own floor
GOAL_RULE = "script-goal-draft"  # and of the item of pi-goal-x's proposal of a goal draft (J254)
DRAFT_ASKS = tuple(header.strip() for header in HEADERS)  # the proposal's two questions: `Confirm Goal Draft`, ...
CONFIRM = "Confirm"  # the title of the row that Auto-approve takes (J254; `executors.ownsubmit`'s CONFIRM, CC-226)
READ = "A dialog of {title}'s, opened by its `{tool}` call: read from the session's screen."
SHORTENED = "The dialog is taller than its pane, so **part of its text may be missing below**."
_TOOL = re.compile(r"[A-Za-z0-9_.:-]{1,64}")  # a tool's name that the context says as it stands


def is_select(item: dict) -> bool:
    """Whether `item` is the item of a select dialog that a script's call opened: a session's own call's
    (`piasks.is_native`) whose id begins with SELECT_CALL."""
    call = item["native"].get("tool_use_id")
    return item["id"].startswith("page:") and isinstance(call, str) and call.startswith(SELECT_CALL)


def is_draft(asked: SelectAsked) -> bool:
    """Whether `asked` is pi-goal-x's proposal of a goal draft, by its frame: a question that is one of its two
    headers (`executors.goalbox.HEADERS`) in a dialog that toggles the completion auditor."""
    return asked.toggles and asked.question in DRAFT_ASKS


def confirms(item: dict) -> str | None:
    """The key of the row of `item` that Auto-approve takes (the module's "Auto-approve"): of the item of a goal
    draft's proposal, its risk still on its own floor's rule, the one option titled exactly CONFIRM, enabled. None
    for any other item: it is shown as it comes."""
    if not is_select(item) or item["risk"]["rule"] != GOAL_RULE:
        return None
    chosen = [one for one in item["options"] or () if one["label"] == CONFIRM]
    return chosen[0]["key"] if len(chosen) == 1 and chosen[0]["enabled"] is True else None


def _fenced(lines: tuple[str, ...]) -> str | None:
    """The dialog's context lines, each cleaned as pane text is and kept as it stands, in a fenced block that no
    line of them can end; None for none."""
    shown = [sanitize(strip_ansi(line)).rstrip() for line in lines]
    while shown and not shown[-1]:
        shown.pop()
    while shown and not shown[0]:
        shown.pop(0)
    if not shown:
        return None
    ticks = max((len(run) for line in shown for run in re.findall("`+", line)), default=0)
    fence = "`" * max(3, ticks + 1)
    return "\n".join([fence + "text", *shown, fence])


def _context(session: Session, asked: SelectAsked) -> str:
    """What the item says under its ask (the module's docstring), cleaned."""
    tool = asked.tool if _TOOL.fullmatch(asked.tool) else "tool"
    said = READ.format(title=served(session.title) or "the session", tool=tool)
    return "\n\n".join(part for part in (said, SHORTENED if asked.cut else None, _fenced(asked.context)) if part)


def shape_select_dialog(session: Session, asked: SelectAsked, *, positron_hosts: tuple[str, ...],
                        first_seen: float) -> dict:
    """The item of `asked`, a select dialog that a script's call opened in the pane of `session`: all of it but
    `seq`, `rev`, `display_digest` and `tag`, which the store fills (the module's docstring). Its options are
    enabled, a tap answers it (`executors.nativeselect`); but for a session with no tmux session's name that the
    gateway may give to tmux, whose item says so (NO_TERMINAL)."""
    titled = [(served(title) or "", served(description)) for title, description in asked.options]
    item = shape_native(session, asked.call_id, asked.asked_at, served(asked.question), _context(session, asked),
                        titled, positron_hosts=positron_hosts, first_seen=first_seen, needs=no_terminal(session),
                        floor="risky", floor_rule=GOAL_RULE if is_draft(asked) and not asked.cut else SELECT_RULE)
    if asked.recommended is not None and asked.recommended <= len(item["options"]):
        item["options"][asked.recommended - 1]["recommended"] = True
    return item
