"""A Codex session's open `request_user_input` call as an item (the contracts' C8.27, C1.3): what
`readers.codexnative` read of the session's record, shaped as the question that it is.

The item is the one that a Claude session's `AskUserQuestion` call has (`shape.claudeask`, C8.14), made by the
same hand (`shape.piask.shape_native`): a `poll` of source `menu` in the blocking run, its id C0.5's `page:` and
the first 32 hex of the call's key over the session's id and the call's id, `native.kind` `question` and
`native.tool_use_id` the call's id under its head (`readers.codexnative.ASK_CALL`).

A call of one question is answered from the inbox, by its options (`answerable`): its ask is the question, its
context the question's short `header`, and its options the call's own, in order, each with its description. The
dialog draws one row more, the client's own (`None of the above`), which opens the dialog's notes: it is no
option of the item's, and the item takes no typed answer. A call of several questions, which the dialog asks on
tabs, is one item that says them all and is answered at the terminal, as is one whose arguments are out of their
form, which still says that a question is open.

Every text is the session's, cleaned as a Pi call's is, and the item is Positron's as its session is.
"""
from agent_inbox.executors import codexbox
from agent_inbox.formsteps import Progress
from agent_inbox.ids import TMUX_NAME
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.codexnative import ASK_CALL, CodexAsked
from agent_inbox.shape.claudeask import _listed
from agent_inbox.shape.piask import DIGITS_MOST, _served, _titled, shape_native
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SEVERAL_QUESTIONS

# The options of a question that is answered: its dialog has one row more, and an option's key is one digit
OPTIONS_MOST = min(codexbox.ROWS_MOST - 1, DIGITS_MOST)
TOOL = "codex"  # the catalog's word for the session whose call these items are


def is_question(item: dict) -> bool:
    """Whether `item` is the item of a Codex session's `request_user_input` call: a session's own
    (`piasks.is_native`) whose call's id stands under this reader's head."""
    call = item["native"].get("tool_use_id")
    return item["id"].startswith("page:") and isinstance(call, str) and call.startswith(ASK_CALL)


def is_codex(item: dict) -> bool:
    """Whether `item` is the item of a Codex session's own call, which only a Codex session's dialog answers
    (`executors.native`)."""
    return is_question(item)


def answerable(session: Session, asked: CodexAsked) -> str | None:
    """Why the inbox does not answer the call `asked` of `session`, as the item says it; None where it does, by a
    choice of one of its options. In order: the call asks several questions together (SEVERAL_QUESTIONS); it has
    no question that could be read, or its one question has no words, fewer than two options, more than its
    dialog is read with, or an option of which nothing is left once it is cleaned, so that the item's rows are
    not the dialog's (ANSWER_IN_PANE); or its session has no tmux session's name that the gateway may give to
    tmux (NO_TERMINAL, `ids.TMUX_NAME`)."""
    if len(asked.questions) > 1:
        return SEVERAL_QUESTIONS
    if not asked.questions:
        return ANSWER_IN_PANE
    only = asked.questions[0]
    if _served(only.question) is None or not 2 <= len(only.options) <= OPTIONS_MOST \
            or any(_served(label) is None for label, _ in only.options):
        return ANSWER_IN_PANE
    if not isinstance(session.tmux_session, str) or TMUX_NAME.fullmatch(session.tmux_session) is None:
        return NO_TERMINAL
    return None


def shape_codex_ask(session: Session, asked: CodexAsked, *, positron_hosts: tuple[str, ...], first_seen: float,
                    progress: Progress | None = None) -> dict:
    """The item of `asked`, an open `request_user_input` call of `session` (the module's docstring): all of it
    but `seq`, `rev`, `display_digest` and `tag`, which the store fills. `progress` is a form's, which this is
    none of."""
    if len(asked.questions) == 1:
        only = asked.questions[0]
        ask, context, titled = _served(only.question), _served(only.header), _titled(only.options)
    elif asked.questions:
        ask, context, titled = _served(asked.questions[0].question), _listed(asked.questions), []
    else:
        ask, context, titled = None, None, []
    return shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=answerable(session, asked))
