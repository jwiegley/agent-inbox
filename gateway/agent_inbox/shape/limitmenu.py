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
    pressed = [typed(label) for label in asked.rows]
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
