"""A Pi session's pending `ask_user` call as an item (the contracts' C8.13, C1.3): what `readers.pinative` read of
the session's own file, shaped as the question that it is.

The item is a `poll` of source `menu`, as the card that the director makes of the same box is, and as the page of a
menu that the router could not drive is: its id is C0.5's `page:` and the first 32 hex of the call's key
(`readers.pinative.call_key`, over the session's id and the call's id), so that it is the same item for as long as the
call is, and another call has another. It holds its session, which is stopped inside the tool, so it is in the
blocking run; no executor can answer it, so it needs the pane and says so, its options shown and disabled and its
Reply and Chat with them, as a native modal's are (`shape.pages`). `native.kind` is `question`, by which it holds its
session's place against a missed menu (`withdrawal.asks`); `native.tool_use_id` is the call's id, which no scanner's
page has, and by which the item is told from one (`piasks.is_native`); it has no location and no scanner's key, since
the scanner never read it, so that no rule that reads a pass judges it and the day's reconciliation does not count it.

Every text is the session's, so each is cleaned as pane text is, its escape sequences stripped and then C0.4's
sanitizing; and the item is Positron's as its session is (`is_positron`), its words then withheld wherever it is
pushed or listed (C1.6). The shaper reads no stored state: the engine keeps the lifecycle (`piasks`).
"""
from agent_inbox.clock import ts
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.pinative import Asked, call_key
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.common import asker_block, needs_pane_escape
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import ANSWER_IN_PANE

NO_QUESTION = "A question is open in the pane"  # the ask of a call that names no question of its own
OPTIONS_MOST = 99  # an option's key is its number, and C0.5's key of a number has two digits
CALL_ID_MOST = 200  # the most of a call's id that the item keeps


def native_id(session_id: str, call_id: str) -> str:
    """The id of the item of the call `call_id` of the session `session_id`."""
    return "page:" + call_key(session_id, call_id)[:32]


def _served(text: str | None) -> str | None:
    """A text of the session's as it is served; None for none, and for one of which nothing is left."""
    return (sanitize(strip_ansi(text)).strip() or None) if text else None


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
                 titled: list[tuple[str, str | None]], *, positron_hosts: tuple[str, ...], first_seen: float) -> dict:
    """The item of a session's own open call, whichever tool's: all of it but `seq`, `rev`, `display_digest` and
    `tag`, which the store fills. `ask`, `context` and the options `titled` are given as they are served, cleaned
    already; an `ask` of None is NO_QUESTION. The options are keyed by their numbers from 1, none recommended, each
    disabled with `Answer at the terminal`. Its risk is `assess` over the ask and the options, with the context as
    context. Its `since` is the time of the call's own entry, `asked_at`, where it gives one that is not after
    `first_seen`, when the gateway first saw the call, and else `first_seen`: a far host's clock never puts an
    item ahead of hera's."""
    item = blank_item(native_id(session.id, call_id), "poll", "menu", session.host)
    item["asker"].update(asker_block(session))
    item["positron"] = is_positron(session, session.host, positron_hosts)
    item["since"] = ts(first_seen if asked_at is None else min(asked_at, first_seen))
    options = [option(str(number), title, description, enabled=False, disabled_reason=ANSWER_IN_PANE)
               for number, (title, description) in enumerate(titled, 1)]
    ask = ask or NO_QUESTION
    item.update(ask=ask, context=context, context_format=None if context is None else "markdown", options=options,
                risk=assess(ask=ask, options=options, command=None, context=context))
    # A native modal that only the pane can answer, as `shape.pages` makes one.
    item["blocking"] = {"value": True, "how": "modal", "blocks": None}
    item["escapes"].update(reply=needs_pane_escape(None), chat=needs_pane_escape(None))
    item["marks"]["needs_pane"] = ANSWER_IN_PANE
    item["native"].update(kind="question", tool_use_id=(_served(call_id) or item["id"])[:CALL_ID_MOST])
    return item


def shape_pi_ask(session: Session, asked: Asked, *, positron_hosts: tuple[str, ...], first_seen: float) -> dict:
    """The item of `asked`, a pending `ask_user` call of `session`: all of it but `seq`, `rev`, `display_digest` and
    `tag`, which the store fills.

    Its ask is the call's question and its context the call's, as Markdown; its options are the call's, in order,
    keyed by their numbers from 1, each with its description, none recommended, each disabled with `Answer in the
    pane`, OPTIONS_MOST of them at most. A call that asks several questions together (pi-ask-user's `questions`)
    has as its ask the question given beside them, which is their heading there, or the first of them where none
    is; all of them, each with its context and its options, are its context (`_batch`), after the call's own; and
    it has no options of its own. A call that names no question at all still says that one is open (NO_QUESTION).
    Its risk is `assess` over the ask and the options, with the context as context. Its `since` is the time of the
    call's own entry, where it gives one that is not after `first_seen`, when the gateway first saw the call, and
    else `first_seen`: a far host's clock never puts an item ahead of hera's."""
    if asked.batch:
        ask = _served(asked.question) or _served(asked.batch[0][0])
        context, titled = "\n\n".join(filter(None, (_served(asked.context), _batch(asked)))), []
    else:
        ask, context, titled = _served(asked.question), _served(asked.context), _titled(asked.options)
    return shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen)
