"""The replies that an agent tells John to send, as an item (CC-234; John's J264 and J265 of 2026-12-22): what
`agent_inbox.suggested` read of a session's newest message, shaped as the poll that it is.

The item is the one that a session's own call has (`shape.piask.shape_native`): a `poll` in the blocking run, its id
made of the message's (`suggested.REPLY_CALL`), its session's own Chat. It is the row of that message: the session's
chat stays out of the stream while it stands, as for a question of the session's own, and once he has acted on it
nothing comes back for that message (`piasks.NativeAsks._suggestion`). What is its own:

- **Its ask** says what it offers: ONE (one reply) or SEVERAL; the row's line is that question, as any poll's.
- **Its options**, keyed from 1: one for each reply, `Send: <its text>` (SEND), each sending that text as his message
  at one tap, from the row as from its screen; then STAY, `Stay blocked`, which sends nothing. None has a line under
  its label. For a Pi session whose goal is paused or blocked, the goal is resumed after the reply's turn
  (`executors.goalresume`).
- **Its Reply** takes his own words instead (J265: "for a reply only he can give"), typed by the gateway itself
  (C8.19's `native-text`), which the page offers as `Submit custom response`; never a command of the composer's.
- **No command**: the replies are its buttons.
- **Its context** is the agent's message, as the session wrote it.
- **Its risk** is `risky` by a floor of its own (RULE), and `protected` where the vocabulary of §4.6 is in the
  replies, the ask, the options or the agent's message (J264: "graded over the approval text and the agent's
  message"): the message says what a reply lets go on, so its words count here as the answer's own.
- **Auto-approve** (J264: "if I have auto-approve turned on, it will get auto-approved as well") takes it at that
  level, and only its one reply where that approves or says to go on (`only_reply`); the age of the message and
  the reply that it sent last are its own to judge (`executors.ownsubmit`).

Every word of it is the session's, cleaned as pane text is, and the item is Positron's as its session is (C1.6). The
replies are offered only where the cleaning changes none of them (`suggested`), so that what is typed is what he read.
"""
import re

from agent_inbox.readers.catalog import Session
from agent_inbox.shape.piask import no_terminal, served, shape_native
from agent_inbox.shape.risk import assess
from agent_inbox.suggested import REPLY_CALL, Suggested

RULE = "suggested-reply"  # C1.2's rule of the risk that stands on this item's own floor
ONE = "Send the reply that the agent asks for?"
SEVERAL = "Send one of the replies that the agent suggests?"
SEND = "Send: "  # the head of each reply's label, before the reply itself
STAY = "Stay blocked"
# What a reply that Auto-approve sends begins with, past a `Yes,` or an `I` (`only_reply`): it approves, or it only
# tells the agent to go on (John's J267), `go` alone as the whole reply. `done`, `applied`, `switch` and the like say
# that he did or chose something, and are none.
_LETS_GO_ON = re.compile(r"(?:approve|authori[sz]e|allow|permit|proceed|go\s+ahead|yes|continue|resume|retry|restart|"
                         r"go\s+on|keep\s+going|/goal-resume)\b|go[.!]?\Z", re.IGNORECASE)
_PAST = re.compile(r"(?:yes,\s*)?(?:i\b\s*)?", re.IGNORECASE)


def is_suggested(item: dict) -> bool:
    """Whether `item` is the item of a message's suggested replies: a session's own (`piasks.is_native`), its call's
    id a suggestion's."""
    call = item["native"].get("tool_use_id")
    return item["id"].startswith("page:") and isinstance(call, str) and call.startswith(REPLY_CALL)


def reply_of(item: dict, choice: object) -> str | None:
    """The reply that the option `choice` of `item` sends, read back from its label (SEND); None for STAY, for no
    option of the item's, and for an option that sends nothing."""
    option = next((one for one in item["options"] or () if one["key"] == choice), None)
    label = None if option is None else option["label"]
    return label[len(SEND):] or None if isinstance(label, str) and label.startswith(SEND) else None


def only_reply(item: dict) -> str | None:
    """The key of the one reply that `item` offers, where it offers exactly one, enabled, and Stay blocked after it,
    and that reply approves or only tells the agent to go on (_LETS_GO_ON, past a `Yes,` or an `I`). The option that
    Auto-approve takes (`executors.ownsubmit.approve_only`; J265: "Auto-approve sends a suggested reply ONLY when the
    message offers exactly ONE"). None for an item of two replies or three, which is his choice, for any other
    reply, and for an item out of that form."""
    options = item["options"] or []
    if len(options) != 2 or [one["key"] for one in options] != ["1", "2"]:
        return None
    reply, stay = options
    if not (reply["enabled"] is True and isinstance(reply["label"], str) and reply["label"].startswith(SEND)
            and len(reply["label"]) > len(SEND) and stay["label"] == STAY):
        return None
    text = reply["label"][len(SEND):].strip()
    return reply["key"] if _LETS_GO_ON.match(_PAST.sub("", text, count=1) if _PAST.match(text) else text) else None


def stays(item: dict, choice: object) -> bool:
    """Whether the option `choice` of `item` is STAY, its last."""
    options = item["options"] or ()
    return bool(options) and options[-1]["key"] == choice and options[-1]["label"] == STAY


def shape_suggested(session: Session, asked: Suggested, *, positron_hosts: tuple[str, ...],
                    first_seen: float) -> dict:
    """The item of `asked`, the replies that `session`'s newest message suggests: all of it but `seq`, `rev`,
    `display_digest` and `tag`, which the store fills (the module's docstring). Its options are enabled and a tap
    answers it, and its Reply takes his own words; but for a session with no tmux session's name that the gateway
    may give to tmux, whose item says so (NO_TERMINAL), as every item of a session's own call does."""
    titled = [*((SEND + reply, None) for reply in asked.replies), (STAY, None)]
    item = shape_native(session, asked.call_id, asked.asked_at, ONE if len(asked.replies) == 1 else SEVERAL,
                        served(asked.said), titled, positron_hosts=positron_hosts, first_seen=first_seen,
                        needs=no_terminal(session), typed=True, floor="risky", floor_rule=RULE)
    item["risk"] = assess(ask="\n".join([item["ask"], asked.said, *asked.replies]), options=item["options"],
                          command=None, context=item["context"], floor="risky", floor_rule=RULE)
    return item
