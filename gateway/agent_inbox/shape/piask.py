"""A Pi session's pending `ask_user` call as an item (the contracts' C8.13, C8.15, C1.3): what `readers.pinative`
read of the session's own file, shaped as the question that it is.

The item is a `poll` of source `menu`, as the card that the director makes of the same box is, and as the page of a
menu that the router could not drive is: its id is C0.5's `page:` and the first 32 hex of the call's key
(`readers.pinative.call_key`, over the session's id and the call's id), so that it is the same item for as long as the
call is, and another call has another. It holds its session, which is stopped inside the tool, so it is in the
blocking run. `native.kind` is `question`, by which it holds its session's place against a missed menu
(`withdrawal.asks`); `native.tool_use_id` is the call's id, which no scanner's page has, and by which the item is
told from one (`piasks.is_native`); it has no location and no scanner's key, since the scanner never read it, so that
no rule that reads a pass judges it and the day's reconciliation does not count it.

**What the inbox answers** (C8.15). The gateway itself chooses an option in the box (`executors.native`), so a call
that one choice answers has its options enabled, each under the number that the box gives it, and no mark: a tap
answers it. `answerable` says which calls those are, and for every other why not, in words that say what to do:
the reason is the item's `marks.needs_pane`, and that of each of its options, all listed and disabled. An option
after the ninth is disabled alone, since the box takes a digit for the first nine. The typed answer is never the
inbox's: the item's Reply and Chat are present and disabled, and say so.

Every text is the session's, so each is cleaned as pane text is, its escape sequences stripped and then C0.4's
sanitizing; and the item is Positron's as its session is (`is_positron`), its words then withheld wherever it is
pushed or listed (C1.6). The shaper reads no stored state: the engine keeps the lifecycle (`piasks`).
"""
from agent_inbox.clock import ts
from agent_inbox.ids import TMUX_NAME
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.pinative import Asked, call_key
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.common import asker_block
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SEVERAL_CHOICES, SEVERAL_QUESTIONS, TYPED_ANSWER

NO_QUESTION = "A question is open at the terminal"  # the ask of a call that names no question of its own
OPTIONS_MOST = 99  # an option's key is its number, and C0.5's key of a number has two digits
DIGITS_MOST = 9  # the options that the box takes a digit for: the others are not answered from the inbox (C8.15)
CALL_ID_MOST = 200  # the most of a call's id that the item keeps


def native_id(session_id: str, call_id: str) -> str:
    """The id of the item of the call `call_id` of the session `session_id`."""
    return "page:" + call_key(session_id, call_id)[:32]


def _served(text: str | None) -> str | None:
    """A text of the session's as it is served; None for none, and for one of which nothing is left."""
    return (sanitize(strip_ansi(text)).strip() or None) if text else None


served = _served  # for the executor, which compares what the record holds with what the item shows


def answerable(session: Session, asked: Asked) -> str | None:
    """Why the inbox does not answer the call `asked` of `session`, as the item says it; None where it does, by a
    choice of one of its options (C8.15). In order: the call asks several questions together (SEVERAL_QUESTIONS);
    its question takes several choices (SEVERAL_CHOICES); it has no option, so that only words of John's own
    answer it (TYPED_ANSWER); it has no question, an option of which nothing is left once it is cleaned, or more
    options than the item numbers, so that the item's numbers are not the box's; or one option alone, to which the
    pointer cannot be seen to move, so that its box cannot be proved live; or it asks for an overlay, whose box
    the gateway does not read (ANSWER_IN_PANE, each); or its session
    has no tmux session's name that the gateway may give to tmux (NO_TERMINAL, `ids.TMUX_NAME`)."""
    if asked.batch:
        return SEVERAL_QUESTIONS
    if asked.multiple:
        return SEVERAL_CHOICES
    if not asked.options:
        return TYPED_ANSWER
    if _served(asked.question) is None or not 2 <= len(asked.options) <= OPTIONS_MOST or asked.overlay \
            or any(_served(title) is None for title, _ in asked.options):
        return ANSWER_IN_PANE
    if not isinstance(session.tmux_session, str) or TMUX_NAME.fullmatch(session.tmux_session) is None:
        return NO_TERMINAL
    return None


def _titled(options: tuple[tuple[str, str | None], ...]) -> list[tuple[str, str | None]]:
    """The options as they are served, in order, each its title and its description; one whose title has nothing
    left is left out."""
    served = [(_served(title), _served(description)) for title, description in options[:OPTIONS_MOST]]
    return [(title, description) for title, description in served if title is not None]


def _batch(asked: Asked) -> str:
    """The questions of a call that asks several together, as Markdown: a numbered list, each question with its
    context and its options under it."""
    parts = []
    for number, (question, context, options) in enumerate(asked.batch, 1):
        lines = [f"{number}. {_served(question) or NO_QUESTION}"]
        if (context := _served(context)) is not None:
            lines += ["", *(f"   {line}" if line else "" for line in context.split("\n"))]
        titled = _titled(options)
        if titled:
            lines += ["", *(f"   - {title}" + ("" if description is None else f": {description}")
                            for title, description in titled)]
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def shape_native(session: Session, call_id: str, asked_at: float | None, ask: str | None, context: str | None,
                 titled: list[tuple[str, str | None]], *, positron_hosts: tuple[str, ...], first_seen: float,
                 needs: str | None = ANSWER_IN_PANE) -> dict:
    """The item of a session's own open call, whichever tool's: all of it but `seq`, `rev`, `display_digest` and
    `tag`, which the store fills. `ask`, `context` and the options `titled` are given as they are served, cleaned
    already; an `ask` of None is NO_QUESTION. The options are keyed by their numbers from 1, none recommended.
    `needs` is why the inbox does not answer the call, and then the item's mark and the reason of each of its
    options, all disabled, and of its Reply and its Chat; None for a call that it answers, whose options are
    enabled, those after the DIGITS_MOST-th apart, and whose Reply and Chat alone are disabled, as TYPED_ANSWER
    says. Its risk is `assess` over the ask and the options, with the context as
    context. Its `since` is the time of the call's own entry, `asked_at`, where it gives one that is not after
    `first_seen`, when the gateway first saw the call, and else `first_seen`: a far host's clock never puts an
    item ahead of hera's."""
    item = blank_item(native_id(session.id, call_id), "poll", "menu", session.host)
    item["asker"].update(asker_block(session))
    item["positron"] = is_positron(session, session.host, positron_hosts)
    item["since"] = ts(first_seen if asked_at is None else min(asked_at, first_seen))
    options = []
    for number, (title, description) in enumerate(titled, 1):
        reason = needs if needs is not None else None if number <= DIGITS_MOST else ANSWER_IN_PANE
        options.append(option(str(number), title, description, enabled=reason is None, disabled_reason=reason))
    ask = ask or NO_QUESTION
    item.update(ask=ask, context=context, context_format=None if context is None else "markdown", options=options,
                risk=assess(ask=ask, options=options, command=None, context=context))
    item["blocking"] = {"value": True, "how": "modal", "blocks": None}  # a native modal, as `shape.pages` makes one
    words = {"enabled": False, "via": None, "reason": TYPED_ANSWER if needs is None else needs}
    item["escapes"].update(reply=dict(words), chat=dict(words))
    item["marks"]["needs_pane"] = needs
    item["native"].update(kind="question", tool_use_id=(_served(call_id) or item["id"])[:CALL_ID_MOST])
    return item


def shape_pi_ask(session: Session, asked: Asked, *, positron_hosts: tuple[str, ...], first_seen: float) -> dict:
    """The item of `asked`, a pending `ask_user` call of `session`: all of it but `seq`, `rev`, `display_digest` and
    `tag`, which the store fills.

    Its ask is the call's question and its context the call's, as Markdown; its options are the call's, in order,
    keyed by their numbers from 1, each with its description, none recommended, OPTIONS_MOST of them at most,
    enabled where the inbox answers the call and else disabled with why (`answerable`). A call that asks several
    questions together (pi-ask-user's `questions`) has as its ask the question given beside them, which is their
    heading there, or the first of them where none is; all of them, each with its context and its options, are its
    context (`_batch`), after the call's own; and it has no options of its own. A call that names no question at all
    still says that one is open (NO_QUESTION). Its risk is `assess` over the ask and the options, with the context
    as context. Its `since` is the time of the call's own entry, where it gives one that is not after `first_seen`,
    when the gateway first saw the call, and else `first_seen`: a far host's clock never puts an item ahead of
    hera's."""
    if asked.batch:
        ask = _served(asked.question) or _served(asked.batch[0][0])
        context, titled = "\n\n".join(filter(None, (_served(asked.context), _batch(asked)))), []
    else:
        ask, context, titled = _served(asked.question), _served(asked.context), _titled(asked.options)
    return shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=answerable(session, asked))
