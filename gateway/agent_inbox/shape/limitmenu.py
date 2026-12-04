"""A Claude session's rate-limit options menu as an item (the contracts' C8.24; John's J149): the menu that Claude
Code opens when a session has hit its usage limit, which `readers.claudenative` witnessed in the session's own
transcript and whose dialog the screen showed whole (`readers.pinative.PiNative._limit_screened`), shaped as the
question that it is.

The item is the one that a session's own call has (`shape.piask.shape_native`): a `poll` in the blocking run, its
id made of the notice's, its session's own Chat. What is its own:

- **Its ask** is the menu's title, and **its context** the notice of the limit as the record holds it, which says
  which limit and when it resets.
- **Its options** are the menu's rows as the screen drew them, in its order, keyed by their numbers. The rows
  are made when the menu opens: which there are, their order and their words differ from one limit to the next.
- **A tap takes only a row that the gateway knows by its label** (`typed`): the one that stops and waits for
  the limit to reset, the one that waits there and continues by itself, and the one that calls that off. Each
  spends nothing. Every other row is listed and disabled, `Answer at the terminal`: the one that adds funds, the
  one that switches to usage credits, an upgrade, a switch of model, a request to an administrator, and any row
  that this list does not know. Where no row is one that a tap takes, and where the menu has one row only, the
  whole item says so.
- **And only a row that the pointer can come to without standing on a row that the gateway does not know**
  (`reaches`): a look that stops an answer leaves the pointer where the last arrow put it, one bare Enter at
  the terminal from taking that row, so no arrow of the gateway's ever puts it on the row that adds funds, nor
  on any row that it does not know. A row that can be come to only over such a row is listed and disabled,
  `Answer at the terminal`, for as long as the pointer stands where it does.

**How the pointer moves**, as a real menu of two rows was seen to move it on 2026-12-04: Down goes one row down,
and from the last row round to the first; Up goes one row up, and from the first row nowhere. Whether Up goes
round in another menu was not seen, so Up is never the arrow from the first row (`way`, `aside`).
- **Its risk** is `protected` by a floor of its own (LIMIT_RULE), whatever its words: a row of this menu can
  spend John's money, and the vocabulary's words do not name the ones that do.

The rule that the floor records is also how the item is known for the menu's wherever it is stored (`is_limit`).

The notice's words are the record's and the rows' are the screen's, so each is cleaned as pane text is, and the
item is Positron's as its session is (C1.6). A row is judged by its label as the screen drew it, before any
cleaning: one that the cleaning changed is none that a tap takes.
"""
from agent_inbox.ids import TMUX_NAME
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.claudenative import LIMIT_CALL, LimitAsked
from agent_inbox.shape.piask import served, shape_native
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL

LIMIT_RULE = "limit-menu"  # C1.2's rule of the risk that stands on this item's own floor
# The rows that a tap takes, by their labels as Claude Code 2.1.333 writes them: these whole, and a row that is
# WAIT whole or WAIT, a space and when (`shortly`, `at <the time>`, `when the limit resets`).
LABELS_PRESSED = ("Stop and wait for limit to reset", "Stop", "Don\u2019t continue automatically")
WAIT = "Wait here, then continue automatically"
WAIT_WHEN = ("shortly", "when the limit resets", "when your usage limit resets")
WAIT_AT = "at "


def typed(label: str) -> bool:
    """Whether a tap takes the row whose label, as the screen drew it, is `label`: one of LABELS_PRESSED, or the
    row that waits and continues by itself, WAIT, alone or with when it will, one of WAIT_WHEN or `at` and a
    time. A time is a short run of letters, digits, spaces, colons and commas, so that no other row's words can
    follow the row's own."""
    if label in LABELS_PRESSED or label == WAIT:
        return True
    if not label.startswith(WAIT + " "):
        return False
    when = label[len(WAIT) + 1:]
    if when in WAIT_WHEN:
        return True
    time = when[len(WAIT_AT):]
    return (when.startswith(WAIT_AT) and 0 < len(time) <= 40
            and all(ch.isalnum() or ch in " :" for ch in time) and time == time.strip())


def way(rows: tuple[str, ...], at: int, wanted: int) -> str | None:
    """The arrow that takes the pointer from the row `at` one step toward the row `wanted` of `rows`, so that no
    row which it stands on before `wanted` is one that the gateway does not know (`typed`): `Up` where `wanted`
    is above and the rows between are known; else `Down`, down to it or, where it is above, down to the last
    row and round to the first, where the rows on that way are known. None where the pointer is there, and
    where there is no such way."""
    known = [typed(label) for label in rows]
    if wanted < at and all(known[wanted:at - 1]):
        return "Up"
    if wanted > at and all(known[at:wanted - 1]):
        return "Down"
    if wanted < at and all(known[at:]) and all(known[:wanted - 1]):
        return "Down"
    return None


def lands(rows: tuple[str, ...], at: int, key: str) -> int:
    """The row that the arrow `key` takes the pointer to from the row `at`, as a real menu was seen to move."""
    if key == "Up":
        return max(1, at - 1)
    return at + 1 if at < len(rows) else 1


def reaches(rows: tuple[str, ...], at: int, wanted: int) -> bool:
    """Whether the pointer comes from the row `at` to the row `wanted` by `way`'s arrows: it is there, or each
    arrow has a next one until it is."""
    for _ in range(len(rows)):
        if at == wanted:
            return True
        key = way(rows, at, wanted)
        if key is None:
            return False
        at = lands(rows, at, key)
    return at == wanted


def aside(rows: tuple[str, ...], at: int) -> str | None:
    """The arrow that takes the pointer one step away from the row `at`, where it stands on the chosen row
    already, onto a neighbour that the gateway knows (`typed`), from which the opposite arrow brings it back: Up
    before Down where both neighbours are known. None where neither is: then no arrow is sent."""
    if at > 1 and typed(rows[at - 2]):
        return "Up"
    if at < len(rows) and typed(rows[at]):
        return "Down"
    return None


def is_limit(item: dict) -> bool:
    """Whether `item` is the item of a rate-limit options menu: a session's own (`piasks.is_native`), its call's
    id the menu's, whose risk stands on this shaper's floor."""
    call = item["native"].get("tool_use_id")
    return (item["id"].startswith("page:") and isinstance(call, str) and call.startswith(LIMIT_CALL)
            and item["risk"]["rule"] == LIMIT_RULE)


def shape_limit_menu(session: Session, asked: LimitAsked, *, positron_hosts: tuple[str, ...], first_seen: float,
                     progress: object | None = None) -> dict:
    """The item of `asked`, the rate-limit options menu of `session` as its screen showed it whole: all of it but
    `seq`, `rev`, `display_digest` and `tag`, which the store fills (the module's docstring). `progress` is a
    form's, which this is none of."""
    pressed = [typed(label) and reaches(asked.rows, asked.pointer, number)
               for number, label in enumerate(asked.rows, 1)]
    named = isinstance(session.tmux_session, str) and TMUX_NAME.fullmatch(session.tmux_session) is not None
    # A menu of one row is answered at the terminal too: the gateway sends Enter only once it has seen the pointer
    # leave the chosen row and come back (`executors.nativelimit`), and one row's pointer has nowhere to go.
    needs = NO_TERMINAL if not named else None if any(pressed) and len(asked.rows) > 1 else ANSWER_IN_PANE
    item = shape_native(session, asked.call_id, asked.asked_at, served(asked.title), served(asked.said),
                        [(served(label) or "", None) for label in asked.rows], positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=needs)
    if needs is None:
        for option, label, is_pressed in zip(item["options"], asked.rows, pressed):
            if not is_pressed or option["label"] != label:
                option.update(enabled=False, disabled_reason=ANSWER_IN_PANE)
    item["risk"] = assess(ask=item["ask"], options=item["options"], command=None, context=item["context"],
                          floor="protected", floor_rule=LIMIT_RULE)
    return item
