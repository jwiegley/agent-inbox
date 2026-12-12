"""Declared questions as the gateway shapes them (design §4.4, §12.4 E; contracts C8.12): what an acceptance is judged
by, C8.12's word for word and how a declared option answers to a card's (`answers_to`); the `ask:` item that a
declaration with options makes of the response that asked it (`shape_ask`); what a declaration that a native menu
answers adds to that menu's card (`decorate_card`); and what a declaration with no options adds to its session's
chat (`decorate_chat`), each put on again at every write of the engine's (`overlay`), a chat's taken off when it
ends (`undecorate`).

**Word for word.** A declaration is held to its session by its ask, which must stand, character for character, in
what the session then says. Both texts pass the sanitizer (C0.4), and each is then read as the director's own binding
of a prose question reads it (`direct_threads.prose_text`), which the gateway cannot load where it shapes and so keeps
as `prose_text`: an inline link becomes its text, every `**`, `__` and backtick is removed, and every run of white
space becomes one space. Nothing else is folded: not case, not punctuation, not a single `*` or `_`.

**The `ask:` item** is C8.12's table "Prose with options", field for field. What it serves of the record is the ask
and the labels, which the record's validation held to the sanitizer already, and the consequences, sanitized here;
its context is the response whole, sanitized here, as every text that a session wrote is (C0.4).

**A decorated card** is the menu's own `qna:` item with C8.12's bullets over it ("Beside a native menu"): `shape`
`declared`, the time-sensitivity, the deadline and the default that the declaration states, its recommendation where
the menu marks none, and a risk raised to the declared floor. Its id, its source, its ask, its options' keys, labels
and descriptions, its escapes, its blocking, its router row and so its display digest stay the card's own. It lasts
while the item's current router row is the one that the declaration matched, and nothing of it is kept from before:
each shaping of the card gives the card's own again, and `overlay` puts the decoration over that.

**A declared chat** is its `chat:` item with C8.12's bullets over it: `shape` `declared`, the blocking, the
time-sensitivity and the deadline that the declaration states, and never the chat's own, and a risk raised to the
declared floor. No shaper learns of declarations: the engine passes each card and each chat it stores through
`overlay` with the declaration that stands on it, so that every later shaping of it carries the decoration. What a
chat's decoration sets whatever the chat's own was (`PRIOR`) is kept from before it, in the declaration's row, and
`undecorate` puts it back. The risk is none of those, and no row keeps one (the coordinator's ruling on Task 7b): a
chat's risk is its newest agent message's (C1.2), which may be another message by the time the declaration ends, and
a snapshot put back could lower it. A decoration only raises the risk, so the chat's own stays readable under it,
and `undecorate` reads it from the chat as it then stands (`own_risk`)."""
import copy
import json
import re
import sqlite3

from agent_inbox.clock import ts
from agent_inbox.lifecycle import stream_of
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.declarations import Declaration, from_json
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.common import asker_block, names_terminal
from agent_inbox.shape.escapes import session_chat_escape
from agent_inbox.shape.risk import LEVELS, assess, norm_label

_LINK = re.compile(r"\[([^\]\n]+)\]\([^\s)]+\)")  # an inline link: its text holds no `]` and no line break
_MARKS = re.compile(r"\*\*|__|`")
# What a declaration sets on a chat whatever the chat's own was, kept from before it (`decorate_chat`, `undecorate`).
# The risk is not among them: a decoration only raises it, and its ending reads the chat's own again (`own_risk`).
PRIOR = ("shape", "blocking", "time_sensitive", "deadline")
# C1.2's rule of a risk that stands on a declared floor, by the floor's level: no item has one by its own rules.
FLOOR_RULES = {"protected": "declared-protected", "risky": "declared-risky"}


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


def _answer(label: str, options: list[dict]) -> dict | None:
    """The one of `options`, a card's, that a declared option labelled `label` answers to (C8.12): the one whose
    label is equal to it by `norm_declared`; None when none is, and when more than one is, which names no one."""
    wanted = norm_declared(label)
    found = [option for option in options if norm_declared(option["label"]) == wanted]
    return found[0] if len(found) == 1 else None


def answers_to(d: Declaration, options: list[dict]) -> dict[str, dict] | None:
    """For each declared option of `d`, by its letter, the one of `options`, a card's, that it answers to (`_answer`;
    C8.12, "How an option answers to the card's"); None unless every declared option answers to exactly one and no
    two to the same. A declaration with no options is answered by any card, with nothing: `{}`."""
    found = {letter: _answer(label, options) for letter, label, _ in d.options}
    keys = [None if option is None else option["key"] for option in found.values()]
    return None if None in keys or len(set(keys)) != len(keys) else found


def _marks_one(options: list[dict]) -> bool:
    """Whether a card marks an option of its own as recommended: one is `recommended`, or one's label still ends
    with `(Recommended)`, as a menu's does whose join failed and whose labels are the pane's (`shape.cards`)."""
    return any(option["recommended"] or norm_declared(option["label"]) != " ".join(option["label"].split())
               for option in options)


def _floor(d: Declaration) -> tuple[str, str | None]:
    """The risk that a declaration states, as `assess`'s floor and its rule (C8.12): `protected` before `risky`, and
    routine with no rule for one that states neither. It only raises: the vocabulary's rules stand over it."""
    if d.protected:
        return "protected", FLOOR_RULES["protected"]
    if d.risky:
        return "risky", FLOOR_RULES["risky"]
    return "routine", None


@names_terminal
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


def _raise_risk(risk: dict, d: Declaration) -> None:
    """`risk`, an item's own, raised in place to the floor that `d` declares (`_floor`), never lowered (C8.12): a
    higher level of the item's own stands with its own rule, and at the floor's own level the declared rule is
    named, as a floor's is (C1.2). Its context word is the item's own either way."""
    floor, floor_rule = _floor(d)
    if floor != "routine" and LEVELS.index(floor) >= LEVELS.index(risk["level"]):
        risk.update(level=floor, rule=floor_rule)


def decorate_card(item: dict, d: Declaration, *, capped: bool) -> dict:
    """`item`, a menu's `qna:` card, as the declaration `d` that it answers decorates it (C8.12, "Beside a native
    menu"), as a copy: `shape` `declared`; time-sensitive by declaration when `d` states it and `capped`, C8.12's
    cap, does not take it, else as the card is; its deadline the record's; its default the label of the card's
    option that the declared default answers to (`_answer`), or the card's own where none is declared; the card's
    option that the declared recommendation answers to marked, only when the card marks none of its own
    (`_marks_one`), so that a menu's own `(Recommended)` stands; and its risk raised to the declared floor
    (`_raise_risk`). Its blocking is the card's own, a menu blocking by itself, and so is everything else of it.

    The declared letters are read against the card as it now reads: one that answers to no option of it, as after
    the menu's labels moved under the same row, adds nothing. Applied to a card that it decorated already, it
    changes nothing."""
    out = copy.deepcopy(item)
    labels = {letter: label for letter, label, _ in d.options}
    out["shape"] = "declared"
    if d.time_sensitive and not capped:
        out["time_sensitive"] = {"value": True, "how": "declared"}
    out["deadline"] = None if d.deadline is None else ts(d.deadline)
    default = None if d.default is None else _answer(labels[d.default], out["options"])
    if default is not None:
        out["default"] = {"text": default["label"], "by_text": None}
    recommended = None if d.recommended is None else _answer(labels[d.recommended], out["options"])
    if recommended is not None and not _marks_one(out["options"]):
        recommended["recommended"] = True
    _raise_risk(out["risk"], d)
    return out


def decorate_chat(chat: dict, d: Declaration, *, capped: bool) -> dict:
    """`chat`, a `chat:` item, as the declaration `d`, which has no options, decorates it (C8.12, "Prose with no
    options"), as a copy: `shape` `declared`; its blocking, its time-sensitivity and its deadline the declaration's,
    whatever the chat's were, `capped` saying that C8.12's cap takes the time-sensitivity; and its risk raised to the
    declared floor (`_raise_risk`), never lowered: a higher level of the chat's own stands with its own rule, and at the
    floor's own level the declared rule is named, as a floor's is (C1.2). A chat in the stream is in the run that its
    blocking then gives it (`lifecycle.stream_of`), the one way a chat is in the blocking run; one out of the stream
    stays out of it. Applied to a chat that it decorated already, it changes nothing."""
    out = copy.deepcopy(chat)
    _raise_risk(out["risk"], d)
    urgent = d.time_sensitive and not capped
    out.update(shape="declared",
               blocking={"value": d.blocking, "how": "declared" if d.blocking else None, "blocks": None},
               time_sensitive={"value": urgent, "how": "declared" if urgent else None},
               deadline=None if d.deadline is None else ts(d.deadline))
    return _in_its_run(out)


def undecorate(item: dict, prior: dict) -> dict:
    """`item`, a chat that a declaration decorated, with the decoration taken off, as a copy: each field of PRIOR as
    `prior` holds it, what stood before the declaration; its risk the chat's own as the chat now stands
    (`own_risk`), assessed again for its newest agent message where the declared floor hid it, and never a risk
    that `prior` holds, which a row written before PRIOR lost the risk may; and, for an item in the stream, in the
    run that its blocking then gives it. An item out of the stream stays out of it."""
    out = copy.deepcopy(item)
    out.update({key: copy.deepcopy(prior[key]) for key in PRIOR})
    out["risk"] = own_risk(item)
    return _in_its_run(out)


def own_risk(chat: dict) -> dict:
    """The risk of `chat`, a `chat:` item, by its own rules, whatever declaration decorates it, as a copy: for its
    newest agent message as the chat now stands, which no snapshot taken at an acceptance is once a later message
    has joined.

    A risk under a rule of the chat's own is the chat's own whole: a decoration leaves it as it is (`decorate_chat`).
    One on a declared floor (FLOOR_RULES) hides the level and the rule that the chat's own rules gave, and they are
    read again as every maker of a chat reads them, C1.2's rules over the chat's ask with no options, no command and
    no floor (the chat shapers of `shape.chats`, `executors.conductor._with_reply`, the engine's fold of a prose
    question);
    the context's word is the one that stands, which no decoration changes."""
    risk = copy.deepcopy(chat["risk"])
    if risk["rule"] in FLOOR_RULES.values():
        own = assess(ask=chat["ask"], options=[], command=None, context=None)
        risk.update(level=own["level"], rule=own["rule"])
    return risk


def _in_its_run(item: dict) -> dict:
    """`item` itself, an item in the stream moved to the run that its blocking gives it (`lifecycle.stream_of`)."""
    if item["stream"] is not None:
        item["stream"] = stream_of(item)
    return item


def overlay(item: dict, row: sqlite3.Row | None) -> dict:
    """`item` as the declaration that stands on it decorates it, `row` being that declaration's row of the store
    (`agent_inbox.declared.standing`), by the record and the cap that the row keeps: a `chat:` item as a declared
    chat (`decorate_chat`), and a `qna:` item as a decorated card (`decorate_card`), but only while the item's
    current router row is the one that the declaration matched, the row's `router_id` (C8.12). `item` itself for no
    row, for a card at another router row, and for an item that nothing here decorates."""
    if row is None:
        return item
    if item["id"].startswith("chat:"):
        return decorate_chat(item, from_json(json.loads(row["record"])), capped=bool(row["capped"]))
    if item["id"].startswith("qna:") and item["native"]["router_id"] == row["router_id"]:
        return decorate_card(item, from_json(json.loads(row["record"])), capped=bool(row["capped"]))
    return item
