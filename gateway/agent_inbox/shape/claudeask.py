"""A Claude session's open `AskUserQuestion` call as an item (the contracts' C8.14, C1.3): what
`readers.claudenative` read of the session's transcript, shaped as the question that it is.

The item is the one that a Pi session's `ask_user` call has (`shape.piask`, C8.13), made by the same hand
(`shape.piask.shape_native`): a `poll` of source `menu` in the blocking run, its id C0.5's `page:` and the first 32
hex of the call's key over the session's id and the call's id, `native.kind` `question` and `native.tool_use_id`
the call's id. A call of one question that one choice answers is answered from the inbox, by its options
(`answerable`; C8.16), and a call of several such questions a question at a time, as a form (`as_form`; C8.18); any
other is answered at the terminal, its options shown and disabled, each with the reason that the item's mark
gives. What differs is what a call holds:
one to four questions, each with a short `header`, its options, and whether it takes several of them.

Every text is the session's, cleaned as the Pi call's is, and the item is Positron's as its session is.
"""
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.claudenative import Asked, Question
from agent_inbox.ids import TMUX_NAME
from agent_inbox.formsteps import Progress
from agent_inbox.shape.piask import DIGITS_MOST, NO_QUESTION, OPTIONS_MOST, _served, _titled, shape_form, shape_native
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SEVERAL_CHOICES, SEVERAL_QUESTIONS

QUOTE = '"'  # in a label: how the answer's string of several options holds such a label is not known (CC-179)

MULTIPLE = "More than one option may be chosen."  # said of a question whose `multiSelect` is true
# The first line of the context of an item whose question was read from the terminal's screen (C8.20), so that John
# knows which kind he is tapping: its words are what the dialog drew, and no transcript line said them.
READ_FROM_SCREEN = "Read from the terminal's screen"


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


QUESTIONS_MOST = 4  # the questions of one call, as the tool takes them


def _one(question: Question) -> str | None:
    """Why the inbox does not answer `question` in its dialog; None where it does, by a choice of one option or,
    for a question that takes several, by the options that he checks (CC-179; `executors.nativechecks`). A
    question that takes several stays the terminal's where its options have previews, whose dialog of boxes
    was never captured, or number more than a digit reaches, since each box is toggled by its option's digit,
    or where a label holds a double quote, since the answer's string, which is what confirms the answer, sets a
    label that holds a comma between double quotes and was never seen with a label that holds one
    (SEVERAL_CHOICES); and any question that has no words, no header, fewer than two options or more than
    the item numbers, or an option of which nothing is left once it is cleaned or that the item does not list,
    so that the item's rows are not the dialog's (ANSWER_IN_PANE)."""
    if question.multiple and (question.previews or len(question.options) > DIGITS_MOST
                              or any(QUOTE in label for label, _ in question.options)):
        return SEVERAL_CHOICES
    if _served(question.question) is None or _served(question.header) is None or question.unlisted \
            or not 2 <= len(question.options) <= OPTIONS_MOST \
            or any(_served(label) is None for label, _ in question.options):
        return ANSWER_IN_PANE
    return None


def as_form(asked: Asked) -> bool:
    """Whether `asked` is a call of several questions that the inbox answers a question at a time (C8.18): two to
    QUESTIONS_MOST of them, each one that a choice of one option answers (`_one`), and no two with the same
    words, by which a screen's question is told from the others."""
    return (2 <= len(asked.questions) <= QUESTIONS_MOST and all(_one(question) is None for question in asked.questions)
            and not (asked.screen and any(question.multiple for question in asked.questions))
            and len({_served(question.question) for question in asked.questions}) == len(asked.questions))


def answerable(session: Session, asked: Asked) -> str | None:
    """Why the inbox does not answer the call `asked` of `session`, as the item says it; None where it does, by a
    choice of one of its options (C8.16). In order: the call asks several questions together, which its dialog
    asks on tabs and ends with a review, and is not one that the inbox answers a question at a time
    (SEVERAL_QUESTIONS; `as_form`, C8.18); it has no question at all (ANSWER_IN_PANE); its one question is not
    one that a choice of one option answers (`_one`); or its session has no tmux session's name that the gateway
    may give to tmux (NO_TERMINAL, `ids.TMUX_NAME`)."""
    if len(asked.questions) > 1:
        if not as_form(asked):
            return SEVERAL_QUESTIONS
    elif not asked.questions:
        return ANSWER_IN_PANE
    elif asked.screen and asked.questions[0].multiple:  # no dialog of boxes is read from a screen alone (C8.20)
        return SEVERAL_CHOICES
    elif _one(asked.questions[0]) is not None:
        return _one(asked.questions[0])
    if not isinstance(session.tmux_session, str) or TMUX_NAME.fullmatch(session.tmux_session) is None:
        return NO_TERMINAL
    return None


def shape_claude_ask(session: Session, asked: Asked, *, positron_hosts: tuple[str, ...], first_seen: float,
                     progress: Progress | None = None) -> dict:
    """The item of `asked`, an open `AskUserQuestion` call of `session` (`shape.piask.shape_native`).

    A call of one question has that question as its ask and its options as its own, in order, each with its
    description, OPTIONS_MOST of them at most; its context is the question's `header`, and under it, where the
    question takes several options, MULTIPLE. A call of several questions is one item, since one dialog asks them
    and one result answers them: its ask is the first of them, all of them are its context (`_listed`), and it has
    no options of its own. A call whose input gave no question still says that one is open (NO_QUESTION). The
    previews of a single question's options are served in its context, under its header (`_previewed`): the
    dialog in the pane shows one beside the list, and the page has the context to show them all. Whether a tap
    answers the item, and why not, is `answerable`'s to say. A question read from the terminal's screen, a Code
    Mode session's (C8.20), says so as the first line of its context (READ_FROM_SCREEN), and takes no typed
    answer. A call of several that the inbox answers a question
    at a time (`as_form`) is a form, at the step that `progress` says (`shape.piask.shape_form`; C8.18): each
    step's own context is its question's header and its options' previews."""
    if as_form(asked):
        steps = [(_served(one.question), "\n\n".join(filter(None, (_served(one.header), _previewed(one)))) or None,
                  _titled(one.options)) for one in asked.questions]
        # A tab is the dialog of one question, with the row of a typed answer unless its options have previews;
        # the typed row of a tab of boxes is never used with them (CC-179).
        typed = tuple(not one.previews and not asked.screen and not one.multiple for one in asked.questions)
        return shape_form(session, asked.call_id, asked.asked_at, None, steps, progress,
                          positron_hosts=positron_hosts, first_seen=first_seen, needs=answerable(session, asked),
                          typed=typed, many=tuple(one.multiple for one in asked.questions))
    if len(asked.questions) == 1:
        only = asked.questions[0]
        ask, titled = _served(only.question), _titled(only.options)
        context = "\n\n".join(filter(None, (f"*{READ_FROM_SCREEN}*" if asked.screen else None,
                                            _served(only.header), MULTIPLE if only.multiple else None,
                                            _previewed(only)))) or None
    elif asked.questions:
        ask, context, titled = _served(asked.questions[0].question), _listed(asked.questions), []
    else:
        ask, context, titled = None, None, []
    # The dialog of one question has the row of a typed answer; the dialog with previews has none (C8.19), and
    # the typed row of a dialog of boxes is never used with them (CC-179).
    many = len(asked.questions) == 1 and asked.questions[0].multiple
    typed = len(asked.questions) == 1 and not asked.questions[0].previews and not asked.screen and not many
    return shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=answerable(session, asked), typed=typed, many=many)
