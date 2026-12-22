"""The replies that an agent tells John to send, as an item (CC-234; John's J264 and J265 of 2026-12-22): what
`agent_inbox.suggested` read of a session's newest message, shaped as the poll that it is.

The item is the one that a session's own call has (`shape.piask.shape_native`): a `poll` in the blocking run, its id
made of the message's (`suggested.REPLY_CALL`), its session's own Chat. It is the row of that message: the session's
chat stays out of the stream while it stands, as for a question of the session's own (`piasks`), and is a chat again
once it is answered. What is its own:

- **Its ask** says what it offers: ONE (one reply) or SEVERAL.
- **Its options**, keyed from 1: one for each reply, `Send: <its text>` (SEND), each sending that text as his message
  at one tap, from the row as from its screen; then STAY, `Stay blocked`, which sends nothing. For a Pi session each
  reply's option says under its label that `/goal-resume` follows once that message's turn has ended, where the
  session's goal is paused (THEN_RESUME; `executors.suggestedsend`).
- **Its Reply** takes his own words instead (J265: "for a reply only he can give"), typed by the gateway itself
  (C8.19's `native-text`), which the page offers as `Submit custom response`; never a command of the composer's.
- **Its command**, where it offers one reply, is that reply, whole: the row shows it under its title, as it shows a
  guarded command, and the screen under the question.
- **Its context** is the agent's message, as the session wrote it.
- **Its risk** is `risky` by a floor of its own (RULE), and `protected` where the vocabulary of §4.6 is in the
  replies, the ask, the options or the agent's message (J264: "graded over the approval text and the agent's
  message"): the message says what a reply lets go on, so its words count here as the answer's own. Auto-approve
  takes it at that level, and only where it offers one reply (`executors.ownsubmit.approve_only`).

Every word of it is the session's, cleaned as pane text is, and the item is Positron's as its session is (C1.6). The
replies are offered only where the cleaning changes none of them (`suggested`), so that what is typed is what he read.
"""
from agent_inbox.readers.catalog import Session
from agent_inbox.shape.piask import no_terminal, served, shape_native
from agent_inbox.shape.risk import assess
from agent_inbox.suggested import REPLY_CALL, Suggested

RULE = "suggested-reply"  # C1.2's rule of the risk that stands on this item's own floor
ONE = "Send the reply that the agent asks for?"
SEVERAL = "Send one of the replies that the agent suggests?"
SEND = "Send: "  # the head of each reply's label, before the reply itself
STAY = "Stay blocked"
STAYS = "Sends nothing."
THEN_RESUME = "Then /goal-resume, once that turn has ended, where the session\u2019s goal is paused."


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
    """The key of the one reply that `item` offers, where it offers exactly one, enabled, and Stay blocked after it:
    the option that Auto-approve takes (`executors.ownsubmit.approve_only`; J265: "Auto-approve sends a suggested reply
    ONLY when the message offers exactly ONE"). None for an item of two replies or three, which is his choice and no
    approval, and for one out of that form."""
    options = item["options"] or []
    if len(options) != 2 or [one["key"] for one in options] != ["1", "2"]:
        return None
    reply, stay = options
    if not (reply["enabled"] is True and isinstance(reply["label"], str) and reply["label"].startswith(SEND)
            and len(reply["label"]) > len(SEND) and stay["label"] == STAY):
        return None
    return reply["key"]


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
    one = len(asked.replies) == 1
    under = THEN_RESUME if asked.tool == "pi" else None
    titled = [*((SEND + reply, under) for reply in asked.replies), (STAY, STAYS)]
    command = {"text": asked.replies[0], "warning": None, "clipped": False} if one else None
    item = shape_native(session, asked.call_id, asked.asked_at, ONE if one else SEVERAL, served(asked.said), titled,
                        positron_hosts=positron_hosts, first_seen=first_seen, needs=no_terminal(session), typed=True,
                        command=command, floor="risky", floor_rule=RULE)
    item["risk"] = assess(ask="\n".join([item["ask"], asked.said, *asked.replies]), options=item["options"],
                          command=None if command is None else command["text"], context=item["context"],
                          floor="risky", floor_rule=RULE)
    return item
