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
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SEVERAL_CHOICES, SEVERAL_QUESTIONS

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


PREVIEW_MOST = 4_000  # the most characters served of one option's preview
PREVIEW_LINES_MOST = 60  # and the most lines
PREVIEW_CUT = "..."  # the line that stands for what was cut


def _previewed(question: Question) -> str | None:
    """The previews of a question's options as Markdown, for the item's context: under the line `Previews`, for
    each option that has one, its number and its label in bold as the item's options have them, and under that
    its preview in a fenced block, as the session wrote it, cleaned as every text of the session's is, cut at
    PREVIEW_LINES_MOST lines and PREVIEW_MOST characters; its fence is longer than any run of backticks in it.
    None where no option has one."""
    parts = []
    for number, ((label, _), preview) in enumerate(zip(question.options, question.previews), 1):
        text = sanitize(strip_ansi(preview)).strip("\n").rstrip() if preview else ""
        if not text.strip() or _served(label) is None:
            continue
        lines = text.split("\n")
        if len(lines) > PREVIEW_LINES_MOST or len(text) > PREVIEW_MOST:
            lines = [*text[:PREVIEW_MOST].split("\n")[:PREVIEW_LINES_MOST], PREVIEW_CUT]
        fence = "`" * max(3, 1 + max((len(run) for line in lines for run in _ticks(line)), default=0))
        parts.append(f"**{number}. {_served(label)}**\n\n{fence}text\n" + "\n".join(lines) + f"\n{fence}")
    return None if not parts else "Previews\n\n" + "\n\n".join(parts)


def _ticks(line: str) -> list[str]:
    """The runs of backticks in `line`."""
    runs, run = [], ""
    for char in line:
        if char == "`":
            run += char
        elif run:
            runs.append(run)
            run = ""
    return [*runs, run] if run else runs


def answerable(session: Session, asked: Asked) -> str | None:
    """Why the inbox does not answer the call `asked` of `session`, as the item says it; None where it does, by a
    choice of one of its options (C8.16). In order: the call asks several questions together, which its dialog
    asks on tabs and ends with a review (SEVERAL_QUESTIONS); its question takes several choices
    (SEVERAL_CHOICES); it has no question at all, no header, fewer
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
    no options of its own. A call whose input gave no question still says that one is open (NO_QUESTION). The
    previews of a single question's options are served in its context, under its header (`_previewed`): the
    dialog in the pane shows one beside the list, and the page has the context to show them all. Whether a tap
    answers the item, and why not, is `answerable`'s to say."""
    if len(asked.questions) == 1:
        only = asked.questions[0]
        ask, titled = _served(only.question), _titled(only.options)
        context = "\n\n".join(filter(None, (_served(only.header), MULTIPLE if only.multiple else None,
                                            _previewed(only)))) or None
    elif asked.questions:
        ask, context, titled = _served(asked.questions[0].question), _listed(asked.questions), []
    else:
        ask, context, titled = None, None, []
    return shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=answerable(session, asked))
