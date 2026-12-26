"""What a Pi session's record last asked its user to type, and whether that stands still (CC-274; John's J281 of
2026-12-26: "I keep getting asked to type in specific approval message in order for the goal to continue").

`Requests` is told each `message` entry of a record's tail in its order, by `readers.pinative.judge`. A request is made
at a turn's end: an assistant's message that ended by itself (`stopReason` `stop`), or the result of the one call of a
message, pi-goal-x's `update_goal`, that left the goal paused or blocked. It is one of two:

- **A call that pi-warden held** (`readers.wardenheld`), where the agent's last step held one, or where the agent's
  closing words, or the reason that it gave the goal, name the codes of tickets that stand: one phrase `confirm C1 C2`
  with every ticket of the last step in it and none that does not stand. A ticket stands from its hold until its call
  has run, for at most TICKET_PROMPTS messages of the user's, since pi-warden lets one go as the fourth comes (its
  `taint.js`): so John's own is at most the third. The last step is the newest calls but those of BOOKKEEPING.
- **The replies that the agent told the user to send** (`agent_inbox.suggested`), read of the message's text, then of
  the call's own `suggested_action` and then of its `reason`. Not `confirm C` where the lines show that ticket used or
  expired. They are the request in a hold's place where the agent told several, one of them with the hold's own codes,
  each a button then, or where that one has a code besides of which the lines show no hold.

**It stands** until the user's next message, a box of `ask_user` that he answered, a newer request, the goal complete
or, for a hold, every call of it run; and one without a ticket, until the agent has made more than GOES_ON calls since:
the work goes on without the reply. A request for `/goal-resume` alone, which writes no message, ends as the goal goes
on. What begins a turn by itself, a checkpoint of the goal's, a mail, a background
command's end, writes a `custom_message`, and a turn that it began is no answer: about half of the requests of a week
had one after them before John wrote. A hold that such a turn asks about again, the same codes, or with no step since,
is the one that stands, with its own id and its own words; replies told again are a newer request.
"""
import dataclasses
import json
import re

from agent_inbox import suggested
from agent_inbox.clock import zoned_seconds
from agent_inbox.readers.wardenheld import CALLS_MOST, HOLD_CALL, HeldCall, WardenHeld, held_calls
from agent_inbox.readers.wardenheld import _calls as calls_of
from agent_inbox.readers.wardenheld import _text as text_of

GOES_ON = 10  # the agent's calls after which a request without a ticket is over
TICKET_PROMPTS = 2  # the messages of the user's since a hold with which its ticket is still offered
GOAL_END = "update_goal"  # pi-goal-x's call that ends the turn where it leaves the goal paused or blocked
ASK = "ask_user"
BOOKKEEPING = (GOAL_END, "get_goal", ASK)  # the calls that are no step of the work
_PHRASE = re.compile(r"\bconfirm((?:[\s,`*\"'\u201c\u201d]+(?:and[\s`*]+)?[0-9a-f]{6}\b)+)", re.IGNORECASE)
_CODE = re.compile(r"\b[0-9a-f]{6}\b")

Request = WardenHeld | suggested.Suggested


def confirmed(said: str) -> list[tuple[str, ...]]:
    """The codes of each phrase `confirm C1 C2 ...` of the text `said`, in its order."""
    return [tuple(dict.fromkeys(_CODE.findall(found[1].lower()))) for found in _PHRASE.finditer(said)]


def stopped_goal(message: dict) -> bool:
    """Whether `message` is the result of an `update_goal` that left the goal paused or blocked, which ends the turn."""
    return _goal_status(message) in suggested.RESUMABLE


def _goal_status(message: dict) -> object:
    details = message.get("details")
    goal = details.get("goal") if isinstance(details, dict) else None
    return goal.get("status") if message.get("role") == "toolResult" and message.get("toolName") == GOAL_END \
        and message.get("isError") is not True and isinstance(goal, dict) else None


def _key(name: object, arguments: object) -> str:
    """By which a call made again is known for the same one."""
    return json.dumps([name, arguments], sort_keys=True)


def _paragraphs(message: dict) -> str:
    """The text of a message, its parts as paragraphs of their own: joined by nothing, `...ai.json.Then I can ...`
    would be typed."""
    content = message.get("content")
    return content if isinstance(content, str) else "\n\n".join(
        block["text"] for block in content if isinstance(block, dict) and block.get("type") == "text"
        and isinstance(block.get("text"), str)) if isinstance(content, list) else ""


class Requests:
    """The request that stands by the entries given so far (the module's docstring): `note` each `message` entry,
    `reset` at a line that proves nothing. `request` is it, None for none, and `newest` whether the record's newest
    turn that ended made it, or made it again."""

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.request: Request | None = None
        self.newest = False
        self._since = 0  # the agent's calls since the request, those of BOOKKEEPING apart
        self._asking: tuple[dict, dict] | None = None  # the newest assistant's message that used tools, and its entry
        self._step: list[HeldCall] = []  # what pi-warden held of the last step
        # By code: the call, its key, and how many messages of the user's have come since
        self._tickets: dict[str, tuple[HeldCall, str, int]] = {}
        self._codes: set[str] = set()  # every code that the lines gave
        self._said = ""  # the user's newest message

    def note(self, entry: dict, message: dict) -> None:
        """Take one `message` entry of the record, `message` its message."""
        role = message.get("role")
        if role == "user":
            self.request, self.newest, self._asking, self._step = None, False, None, []
            self._said = text_of(message.get("content"))
            self._tickets = {code: (call, key, prompts + 1) for code, (call, key, prompts) in self._tickets.items()}
        elif role == "assistant" and message.get("stopReason") == "toolUse":
            self._asking = (entry, message)
            work = sum(call.get("name") not in BOOKKEEPING for call in calls_of(message).values())
            if work:
                self._step, self._since = [], self._since + work
                if self._since > GOES_ON and not _codes_of(self.request):
                    self.request, self.newest = None, False
        elif role == "assistant":
            self._asking = None
            if message.get("stopReason") == "stop":
                self._ended(entry, text_of(message.get("content")), [_paragraphs(message)])
        elif role == "toolResult":
            self._result(message)

    def _result(self, message: dict) -> None:
        asking = self._asking
        call = None if asking is None else calls_of(asking[1]).get(message.get("toolCallId"))
        details = message.get("details") if isinstance(message.get("details"), dict) else {}
        if message.get("toolName") == ASK and details.get("cancelled") is False:
            self.request, self.newest, self._step = None, False, []  # he answered a box: that was his word
        elif _goal_status(message) == "complete":
            self.request, self.newest = None, False
        elif stopped_goal(message) and call is not None and len(calls_of(asking[1])) == 1:
            given = call.get("arguments") if isinstance(call.get("arguments"), dict) else {}
            action, reason = (given[key] if isinstance(given.get(key), str) else ""
                              for key in ("suggested_action", "reason"))
            own = _paragraphs(asking[1])
            both = "\n\n".join(text for text in (action, reason) if text.strip())
            self._ended(asking[0], own if own.strip() else both, [own, action, reason], both)
        if call is not None:
            self._came_of(call, message)

    def _came_of(self, call: dict, message: dict) -> None:
        """What the result `message` of `call` says of held calls: those that it held, and those that have run."""
        held = held_calls(call, message)
        nested = message.get("nestedCalls")
        nested = nested.get("calls") if isinstance(nested, dict) else None
        made = {one.get("id"): one for one in nested if isinstance(one, dict)} if isinstance(nested, list) else {}
        made[call["id"]] = call
        for one in held:
            source = made.get(one.call_id, {})
            stands = None if one.ticket is None else self._tickets.get(one.ticket)
            if one.ticket is not None:
                self._codes.add(one.ticket)
                if re.search(rf"\b{one.ticket}\b", self._said, re.IGNORECASE):
                    one = dataclasses.replace(one, again=True)
                # Held again, a ticket that stands is not renewed
                prompts = stands[2] if stands is not None and stands[2] <= TICKET_PROMPTS + 1 else 0
                self._tickets[one.ticket] = (one, _key(source.get("name"), source.get("arguments")), prompts)
            if len(self._step) < CALLS_MOST and all(one.call_id != other.call_id for other in self._step):
                self._step.append(one)
        ran = {_key(one.get("name"), one.get("arguments")) for call_id, one in made.items()
               if call_id not in {one.call_id for one in held}}
        for code in [code for code, (_, key, _) in self._tickets.items() if key in ran]:
            del self._tickets[code]
        codes = _codes_of(self.request)
        if codes and not codes & self._tickets.keys():
            self.request, self.newest = None, False  # each of its calls has run

    def _ended(self, entry: dict, said: str, texts: list[str], both: str = "") -> None:
        """A turn ended with the entry `entry`: what it asks for, `texts` being what is read for it, the agent's own
        text first, and `said` what the agent says to a hold; `both`, a goal's own words, are what a reply read of them
        is shown with."""
        at = entry.get("timestamp")
        at = zoned_seconds(at) if isinstance(at, str) else None
        calls = self._named(texts)
        found: Request | None = self._told(entry, at, texts, both)
        if calls and not (found is not None and self._tells_more(found, {call.ticket for call in calls} - {None})):
            found = WardenHeld(HOLD_CALL + calls[0].call_id, at, tuple(calls), said)
        if found is None:
            self.newest = False
            return
        self.newest, self._since = True, 0
        if not self._again(found):
            self.request = found

    def _told(self, entry: dict, at: float | None, texts: list[str], both: str) -> suggested.Suggested | None:
        """The replies that the first of `texts` which tells any tells the user to send (`_ended`)."""
        for place, text in enumerate(texts):
            found = suggested.suggestion(entry.get("id"), at, text, "pi")
            if found is None or any(set(codes) & (self._codes - self._offered())
                                    for reply in found.replies for codes in confirmed(reply)):
                continue  # (a ticket that was used, or that a fourth message ends)
            return dataclasses.replace(found, said=both) if place else found
        return None

    def _tells_more(self, found: suggested.Suggested, codes: set[str]) -> bool:
        """Whether the replies `found` have the codes `codes` of a hold and more: another reply, or a code of which the
        lines show no hold."""
        named = [set(one) for reply in found.replies for one in confirmed(reply) if codes <= set(one)]
        return bool(codes) and any(len(found.replies) > 1 or one - self._codes for one in named)

    def goes_on(self) -> None:
        """Take pi-goal-x's continuation event of an active goal: what alone was asked for, `/goal-resume`, is done."""
        if getattr(self.request, "replies", None) == (suggested.RESUME,):
            self.request, self.newest = None, False

    def _again(self, found: Request) -> bool:
        """Whether `found` is the request that stands, made again: a hold of the same codes, or of ones that the replies
        which took its place have; then that one stays, but for a hold whose agent had said nothing with it, or told no
        reply that `found` tells."""
        stood = self.request
        if isinstance(stood, suggested.Suggested) and isinstance(found, WardenHeld):
            return self._tells_more(stood, _codes_of(found))
        if not (isinstance(stood, WardenHeld) and isinstance(found, WardenHeld)):
            return False
        codes = _codes_of(found)
        if codes != _codes_of(stood) or (not codes and found.call_id != stood.call_id):
            return False
        if not stood.said.strip() or (not codes and suggested.replies(stood.said) is None
                                      and suggested.replies(found.said) is not None):
            self.request = dataclasses.replace(stood, said=found.said)
        return True

    def _offered(self) -> set[str]:
        """The codes of the tickets that John's next message may still use."""
        return {code for code, (_, _, prompts) in self._tickets.items() if prompts <= TICKET_PROMPTS}

    def _named(self, texts: list[str]) -> list[HeldCall]:
        """The held calls that a turn's end asks about: those of its last step, and, where one phrase of its `texts`
        names codes that all stand, those of the last step among them, these codes' calls."""
        own = {call.ticket for call in self._step if call.ticket is not None}
        named = {frozenset(codes) for text in texts for codes in confirmed(text)
                 if own <= set(codes) <= self._offered() | own}
        if len(named) != 1:
            return self._step
        return [*self._step, *(self._tickets[code][0] for code in self._tickets if code in next(iter(named)) - own)]


def _codes_of(request: Request | None) -> set[str]:
    return {call.ticket for call in request.calls if call.ticket is not None} \
        if isinstance(request, WardenHeld) else set()
