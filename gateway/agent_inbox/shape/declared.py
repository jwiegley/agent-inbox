"""Declared questions as the gateway shapes them (design §4.4, §12.4 E; contracts C8.12): what an acceptance is judged
by, C8.12's word for word and how a declared option answers to a card's; and the `ask:` item that a declaration with
options makes of the response that asked it (`shape_ask`).

**Word for word.** A declaration is held to its session by its ask, which must stand, character for character, in
what the session then says. Both texts pass the sanitizer (C0.4), and each is then read as the director's own binding
of a prose question reads it (`direct_threads.prose_text`), which the gateway cannot load where it shapes and so keeps
as `prose_text`: an inline link becomes its text, every `**`, `__` and backtick is removed, and every run of white
space becomes one space. Nothing else is folded: not case, not punctuation, not a single `*` or `_`.

**The `ask:` item** is C8.12's table "Prose with options", field for field. What it serves of the record is the ask
and the labels, which the record's validation held to the sanitizer already, and the consequences, sanitized here;
its context is the response whole, sanitized here, as every text that a session wrote is (C0.4)."""
import re

from agent_inbox.clock import ts
from agent_inbox.lifecycle import stream_of
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.declarations import Declaration
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.common import asker_block
from agent_inbox.shape.escapes import session_chat_escape
from agent_inbox.shape.risk import assess, norm_label

_LINK = re.compile(r"\[([^\]\n]+)\]\([^\s)]+\)")  # an inline link: its text holds no `]` and no line break
_MARKS = re.compile(r"\*\*|__|`")


def prose_text(text: str) -> str:
    """`text` as the director's `prose_text` leaves it, in its three steps: each inline link `[text](address)` made its
    text, the address ending at white space or `)`; then every `**`, `__` and backtick removed, in one pass, so that
    what removing a mark leaves beside it is not removed again; then every run of white space, line breaks among it,
    made one space and the ends trimmed."""
    text = _LINK.sub(r"\1", text)
    return " ".join(_MARKS.sub("", text).split())


def holds_ask(ask: str, other: str) -> bool:
    """Whether `other` holds `ask` word for word (C8.12): what is left of the ask, sanitized and then read by
    `prose_text`, is not empty and stands, character for character, within what is left of `other` read the same way.
    An ask that leaves nothing appears nowhere."""
    found = prose_text(sanitize(ask))
    return bool(found) and found in prose_text(sanitize(other))


def norm_declared(label: str) -> str:
    """A declared option's label, or a card's, as the two are compared (C8.12, "How an option answers to the
    card's"): C8.2's normalization, `shape.risk.norm_label`, each run of white space one space, the ends trimmed, one
    trailing `(Recommended)` removed and the ends trimmed again; without C8.2's prefix clause, which is for a label that
    the pane wrapped."""
    return norm_label(label)


def _floor(d: Declaration) -> tuple[str, str | None]:
    """The risk that a declaration states, as `assess`'s floor and its rule (C8.12): `protected` before `risky`, and
    routine with no rule for one that states neither. It only raises: the vocabulary's rules stand over it."""
    if d.protected:
        return "protected", "declared-protected"
    if d.risky:
        return "risky", "declared-risky"
    return "routine", None


def shape_ask(d: Declaration, *, session: Session, since: float, body: str, positron_hosts: tuple[str, ...],
              bound: bool, capped: bool) -> dict:
    """The `ask:<id>` item of the declaration `d`, which `session`'s response asked (C8.12, "Prose with options"): all
    of it but `seq`, `rev`, `display_digest` and `tag`, which the store fills.

    `since` is the response's `timestamp`, and `body` the response whole, the `question` read's, served sanitized as
    the item's context, in Markdown. The options are the declared ones, each by its letter, with its consequence as
    its description and the recommended one marked. The Chat is the session's chat, unheld (`session_chat_escape`),
    by its discussion while `bound` says one binds it, else by the direct route; there is no Reply. The risk is
    C1.2's rules over the ask and the options' labels and descriptions, on the declared floor (`_floor`); the context
    marks no word. `capped` says that C8.12's cap takes the declaration's time-sensitivity, which the item then does
    not carry. Its run is the one its blocking gives it (`lifecycle.stream_of`)."""
    labels = {letter: sanitize(label) for letter, label, _ in d.options}
    options = [option(letter, labels[letter], None if consequence is None else sanitize(consequence) or None,
                      recommended=letter == d.recommended, enabled=True)
               for letter, _, consequence in d.options]
    floor, floor_rule = _floor(d)
    item = blank_item(f"ask:{d.id}", "poll", "declared", session.host)
    item["asker"].update(asker_block(session))
    item["escapes"]["chat"] = session_chat_escape(True, bound)
    item.update(
        shape="declared", positron=is_positron(session, session.host, positron_hosts), since=ts(since), ask=d.ask,
        context=sanitize(body), context_format="markdown", options=options,
        blocking={"value": d.blocking, "how": "declared" if d.blocking else None, "blocks": None},
        deadline=None if d.deadline is None else ts(d.deadline),
        default=None if d.default is None else {"text": labels[d.default], "by_text": None},
        risk=assess(ask=d.ask, options=options, command=None, context=None, floor=floor, floor_rule=floor_rule))
    if d.time_sensitive and not capped:
        item["time_sensitive"] = {"value": True, "how": "declared"}
    item["stream"] = stream_of(item)
    return item
