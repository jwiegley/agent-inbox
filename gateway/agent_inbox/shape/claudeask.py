"""A Claude session's open `AskUserQuestion` call as an item (the contracts' C8.14, C1.3): what
`readers.claudenative` read of the session's transcript, shaped as the question that it is.

The item is the one that a Pi session's `ask_user` call has (`shape.piask`, C8.13), made by the same hand
(`shape.piask.shape_native`): a `poll` of source `menu` in the blocking run, its id C0.5's `page:` and the first 32
hex of the call's key over the session's id and the call's id, `native.kind` `question` and `native.tool_use_id`
the call's id. A call of one question that one choice answers is answered from the inbox, by its options
(`answerable`; C8.16); any other is answered at the terminal, its options shown and disabled, each with the reason
that the item's mark gives. What differs is what a call holds:
one to four questions, each with a short `header`, its options, and whether it takes several of them.

Every text is the session's, cleaned as the Pi call's is, and the item is Positron's as its session is.
"""
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.claudenative import Asked, Question
from agent_inbox.ids import TMUX_NAME
from agent_inbox.shape.piask import NO_QUESTION, OPTIONS_MOST, _served, _titled, shape_native
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SEVERAL_CHOICES, SEVERAL_QUESTIONS, WITH_PREVIEWS

MULTIPLE = "More than one option may be chosen."  # said of a question whose `multiSelect` is true


def _listed(questions: tuple[Question, ...]) -> str:
    """The questions of a call that asks several together, as Markdown: a numbered list, each question after its
    header, with whether it takes several options and its options under it."""
    parts = []
    for number, one in enumerate(questions, 1):
        header, question = _served(one.header), _served(one.question) or NO_QUESTION
        lines = [f"{number}. {question}" if header is None else f"{number}. {header}: {question}"]
        if one.multiple:
            lines += ["", f"   {MULTIPLE}"]
        titled = _titled(one.options)
        if titled:
            lines += ["", *(f"   - {title}" + ("" if description is None else f": {description}")
                            for title, description in titled)]
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def answerable(session: Session, asked: Asked) -> str | None:
    """Why the inbox does not answer the call `asked` of `session`, as the item says it; None where it does, by a
    choice of one of its options (C8.16). In order: the call asks several questions together, which its dialog
    asks on tabs and ends with a review (SEVERAL_QUESTIONS); its question takes several choices
    (SEVERAL_CHOICES); one of its options has a preview, which the dialog draws beside the list, so that the
    dialog is another than the one the gateway reads (WITH_PREVIEWS); it has no question at all, no header, fewer
    than two options or more than the item numbers, or an option of which nothing is left once it is cleaned or
    that the item does not list, so that the item's rows are not the dialog's
    (ANSWER_IN_PANE, each); or its session has no tmux session's name that the gateway may give to tmux
    (NO_TERMINAL, `ids.TMUX_NAME`)."""
    if len(asked.questions) > 1:
        return SEVERAL_QUESTIONS
    if not asked.questions:
        return ANSWER_IN_PANE
    only = asked.questions[0]
    if only.multiple:
        return SEVERAL_CHOICES
    if only.previews:
        return WITH_PREVIEWS
    if _served(only.question) is None or _served(only.header) is None or only.unlisted \
            or not 2 <= len(only.options) <= OPTIONS_MOST or any(_served(label) is None for label, _ in only.options):
        return ANSWER_IN_PANE
    if not isinstance(session.tmux_session, str) or TMUX_NAME.fullmatch(session.tmux_session) is None:
        return NO_TERMINAL
    return None


def shape_claude_ask(session: Session, asked: Asked, *, positron_hosts: tuple[str, ...], first_seen: float) -> dict:
    """The item of `asked`, an open `AskUserQuestion` call of `session` (`shape.piask.shape_native`).

    A call of one question has that question as its ask and its options as its own, in order, each with its
    description, OPTIONS_MOST of them at most; its context is the question's `header`, and under it, where the
    question takes several options, MULTIPLE. A call of several questions is one item, since one dialog asks them
    and one result answers them: its ask is the first of them, all of them are its context (`_listed`), and it has
    no options of its own. A call whose input gave no question still says that one is open (NO_QUESTION). An
    option's `preview` is not served: the dialog in the pane shows it. Whether a tap answers the item, and why
    not, is `answerable`'s to say."""
    if len(asked.questions) == 1:
        only = asked.questions[0]
        ask, titled = _served(only.question), _titled(only.options)
        context = "\n\n".join(filter(None, (_served(only.header), MULTIPLE if only.multiple else None))) or None
    elif asked.questions:
        ask, context, titled = _served(asked.questions[0].question), _listed(asked.questions), []
    else:
        ask, context, titled = None, None, []
    return shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=answerable(session, asked))
