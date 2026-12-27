"""A call that pi-warden held in a Pi session, as an item (John's word of 2026-12-04): the hold that
`readers.wardenheld` read of the session's own record, in pi-warden's steer mode, where no dialog opens and the
approval is the user's next typed message, shaped as the question that it is.

The item is the one that a session's own call has (`shape.piask.shape_native`): a `poll` in the blocking run, its
id made of the hold's, its session's own Chat. What is its own:

- **Its ask** names the hold plainly: `pi-warden held a bash call`, or how many calls it held.
- **Its command**, for one held call, is that call: the command that it would run, cut as pi-warden's own dialog
  cuts one (CLIP), or its tool and the path that it would write. The page shows it whole under the question, as a
  permission dialog's, and the display digest covers it.
- **Its context** is why pi-warden held it, by the result's own words, and then the agent's own question, its last
  message. Several held calls of one turn are listed there, each with its command or path and its reasons, and
  the item has no command of its own.
- **Its two options** are Approve and Decline, in that order, keyed 1 and 2. A tap sends ONE fixed message into
  the session's chat (`approve_text`, `decline_text`), which each option says under its label; no key is sent to
  any dialog, since none is open (`executors.wardensteer`). Approve's is `confirm` and the code of pi-warden's ticket
  where the hold has one, since nothing else releases it (CC-274, John's J281), after the codes of the same call's
  other gates, since one message must release them all; else the agent's own reply where its
  question suggests exactly one that approves (CC-234, John's J264: the exact approval text it asks for). **Its Reply**
  takes John's own words instead, which are sent as that message. After an Approve or his words that the record shows,
  a goal that is paused or blocked is resumed once that turn has ended (`executors.goalresume`).
- **Its risk** is `protected` by a floor of its own (WARDEN_RULE), whatever its words: pi-warden held the call
  because it may be destructive, and Approve lets it run. So Auto-approve never takes it
  (`executors.ownsubmit.approve_only`).

**The fixed messages** must release, respectively refuse, under both of pi-warden's tests of the user's reply.
With no judge it reads the reply by two word lists (its `textApproves`): Approve's text holds a word of the first
and none of the second, and Decline's text holds a word of the second and none of the first (`APPROVES`,
`DECLINES`, which `tests.test_warden_item` holds the texts to). With a judge it asks a model whether the reply
gives permission for the held action and points at it, so Approve's text names the held call plainly, by its tool
where that is one that pi-warden guards by name. One approving reply releases one call: where a turn held several,
the next one is held again, and is a later item. Approve says so there, before the message that it sends
(ONE_EACH; the coordinator's ruling of 2026-12-04): "the held calls" alone read as if one tap ran them all. But one
message with every code releases each call of a ticket, so ONE_EACH is said only where a call has none. pi-warden takes
a code wherever it stands in a message, a refusal too: no other text of the gateway's ever holds one.

The rule that the floor records is also how the item is known for a hold's wherever it is stored (`is_hold`).

Every word of the hold is the session's, so each is cleaned as pane text is, and the item is Positron's as its
session is (C1.6).
"""
import re

from agent_inbox import suggested
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.wardenheld import DECLINED, HOLD_CALL, HeldCall, WardenHeld
from agent_inbox.shape.piask import no_terminal, served, shape_native

WARDEN_RULE = "warden-hold"  # C1.2's rule of the risk that stands on this item's own floor
LABELS = ("Approve", "Decline")  # the two options, in their order
APPROVE, DECLINE = 1, 2
CLIP = 500  # the characters of a command that are shown, as pi-warden's own dialog cuts one (its CONFIRM_TEXT_LIMIT)
CUT = "\u2026"
# The tools that pi-warden guards by name (its report of 2026-12-04): Approve's text names the held call by one
# of these, and by no other word of a session's.
TOOLS = ("bash", "write", "edit", "powershell", "ctx_execute", "ctx_batch_execute", "ctx_execute_file")
ASK, ASK_SEVERAL = "pi-warden held {a} {tool} call", "pi-warden held {n} calls"  # the ask, by the record's own tool
SENDS = "Sends: {text}"  # an option's description: the message that a tap on it sends
# What Approve says before that where the turn held several calls: what will happen (the module's docstring)
ONE_EACH = "pi-warden runs one call for each approval and holds the next again, which comes back as its own question."
WHY = "Why pi-warden held it: {reasons}"
ASKS = "**The agent asks:**"
AGAIN = "Held again after your code: it had expired or did not count."  # (`HeldCall.again`; CC-274)
# pi-warden's reading of a reply with no judge (its `textApproves`, 2.6.1): a reply approves where it holds a
# word of the first list and none of the second.
APPROVES = re.compile(r"\b(?:yes|yep|yeah|go ahead|do it|proceed|approved?|confirm(?:ed)?|ok(?:ay)?|sure|please do|"
                      r"run it)\b", re.IGNORECASE)
DECLINES = re.compile(r"\b(?:no|don't|do not|stop|wait|instead|not)\b", re.IGNORECASE)


def is_hold(item: dict) -> bool:
    """Whether `item` is the item of a call that pi-warden held: a session's own (`piasks.is_native`), its
    call's id a hold's, whose risk stands on this shaper's floor."""
    call = item["native"].get("tool_use_id")
    return (item["id"].startswith("page:") and isinstance(call, str) and call.startswith(HOLD_CALL)
            and item["risk"]["rule"] == WARDEN_RULE)


def approve_text(asked: WardenHeld) -> str:
    """The one message that Approve sends (the module's docstring): `confirm` and the codes of the held calls'
    tickets, where any has one, each after those of its call's other gates (`HeldCall.earlier`); else the reply that
    the agent's own question suggests word for word, where it suggests exactly one and pi-warden's word lists read it
    as approving (`suggested.replies`; CC-234, John's J264); else a
    fixed text, which names the held call by its tool only where that is one of TOOLS, so that no word of a session's
    is typed back into it but the agent's own reply."""
    codes = dict.fromkeys(code for call in asked.calls if call.ticket is not None
                          for code in (*call.earlier, call.ticket))
    if codes:
        return " ".join(["confirm", *codes])
    own = suggested.replies(asked.said)
    if own is not None and len(own) == 1 and own[0] != suggested.RESUME and APPROVES.search(own[0]) \
            and not DECLINES.search(own[0]):
        return own[0]
    if len(asked.calls) != 1:
        return "Yes, approved: go ahead and run the held calls exactly as they were."
    tool = asked.calls[0].tool
    return f"Yes, approved: go ahead and run the held {tool + ' ' if tool in TOOLS else ''}call exactly as it was."


def decline_text(asked: WardenHeld) -> str:
    """The one message that Decline sends."""
    return DECLINED[len(asked.calls) != 1]


def text_of(asked: WardenHeld, choice: int) -> str | None:
    """The message that a tap on the option `choice` sends; None for no option of the item's."""
    return {APPROVE: approve_text, DECLINE: decline_text}[choice](asked) if choice in (APPROVE, DECLINE) else None


def said_under(asked: WardenHeld, choice: int) -> str:
    """What the option `choice`, Approve or Decline, says under its label: the message that it sends, and before
    it, for the Approve of several held calls one of which has no ticket, what will happen (ONE_EACH)."""
    sends = SENDS.format(text=text_of(asked, choice))
    each = choice == APPROVE and len(asked.calls) != 1 and any(call.ticket is None for call in asked.calls)
    return f"{ONE_EACH} {sends}" if each else sends


def sent_by(description: object) -> str | None:
    """The message that an option says it sends, read back from what it says under its label (`said_under`): the
    words after SENDS's own, which stand at its beginning, or after ONE_EACH and one space. None for anything
    else, and for no message. ONE_EACH's own words are never part of it."""
    if not isinstance(description, str):
        return None
    head = SENDS.format(text="")
    rest = description.removeprefix(ONE_EACH + " ")
    return rest[len(head):] or None if rest.startswith(head) else None


def _what(call: HeldCall) -> tuple[str | None, bool]:
    """The held call as it is shown, cleaned: its command, cut to CLIP characters with CUT after them, or its
    tool and its path; and whether it was cut. None for a call that gives neither, and for one of which nothing
    is left."""
    if call.command is not None:
        clipped = len(call.command) > CLIP
        shown = served(call.command[:CLIP])
        return (None, False) if shown is None else (shown + CUT if clipped else shown, clipped)
    path = None if call.path is None else served(call.path[:CLIP])
    return (None if path is None else f"{call.tool} {path}"), False


def _fenced(text: str) -> str:
    """`text` as a block of code in Markdown, its fence longer than any run of backticks in it."""
    fence = "`" * max(3, 1 + max((len(run) for run in re.findall(r"`+", text)), default=0))
    return f"{fence}\n{text}\n{fence}"


def _context(asked: WardenHeld) -> str | None:
    """Why the call was held and what the agent asks, as Markdown (the module's docstring), each word cleaned;
    for several held calls, each with what it is before its reasons; and first AGAIN, where his code was not taken."""
    parts = [AGAIN] if any(call.again for call in asked.calls) else []
    several = len(asked.calls) != 1
    for number, call in enumerate(asked.calls, 1):
        if several:
            what, _ = _what(call)
            parts.append(f"**{number}. {call.tool}**")
            if what is not None:
                parts.append(_fenced(what))
        reasons = served(" ".join(call.reasons.split()))
        if reasons is not None:
            parts.append(WHY.format(reasons=reasons))
    said = served(asked.said)
    if said is not None:
        parts += [ASKS, said]
    return "\n\n".join(parts) or None


def shape_warden_hold(session: Session, asked: WardenHeld, *, positron_hosts: tuple[str, ...],
                      first_seen: float) -> dict:
    """The item of `asked`, a hold of `session` that waits on the user: all of it but `seq`, `rev`,
    `display_digest` and `tag`, which the store fills (the module's docstring). Its options are enabled, a tap
    answers it, and its Reply takes his own words (`executors.wardensteer`); but for a session with no tmux
    session's name that the gateway may give to tmux, whose item says so (NO_TERMINAL), as every item of a
    session's own call does."""
    needs = no_terminal(session)
    ask = ASK_SEVERAL.format(n=len(asked.calls)) if len(asked.calls) != 1 else ASK.format(
        a="an" if asked.calls[0].tool[:1].lower() in "aeiou" else "a", tool=asked.calls[0].tool)
    titled = [(LABELS[0], said_under(asked, APPROVE)), (LABELS[1], said_under(asked, DECLINE))]
    what, clipped = _what(asked.calls[0]) if len(asked.calls) == 1 else (None, False)
    command = None if what is None else {"text": what, "warning": None, "clipped": clipped}
    return shape_native(session, asked.call_id, asked.asked_at, ask, _context(asked), titled,
                        positron_hosts=positron_hosts, first_seen=first_seen, needs=needs, typed=True,
                        command=command, floor="protected", floor_rule=WARDEN_RULE)
