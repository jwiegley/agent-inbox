"""What a Pi session's record last asked its user to type, and whether that stands still (CC-274; John's J281 of
2026-12-26: "I keep getting asked to type in specific approval message in order for the goal to continue").

`Requests` is told each `message` entry of the lines read of a record in their order, by `readers.pinative.judge`: a
tail, and, while a request stands, all from the place where the read that first showed it began, so that it is among
them whatever the session writes after it, 8 MiB at the most, 4 MiB on another host (CC-281). A request is made
at a turn's end: an assistant's message that ended by itself (`stopReason` `stop`), or the result of the one call of a
message, pi-goal-x's `update_goal`, that left the goal paused or blocked. It is one of two:

- **A call that pi-warden held** (`readers.wardenheld`), where the agent's last step held one, or where the agent's
  closing words, or the reason that it gave the goal, name the codes of tickets that stand: one phrase `confirm C1 C2`,
  or a reply that they ask for with the codes in it, whatever its verb, with every ticket of the last step and none that
  does not stand; not a phrase that is only offered or denied. Nor is a ticket named whose code his newest message
  holds, or that the gateway's Decline refused, till its call is held again. A ticket stands from its hold until its
  call has run, for at most TICKET_PROMPTS messages of the user's, since pi-warden lets one go as the fourth comes (its
  `taint.js`): so John's own is at most the third. The last step is the newest calls but those of BOOKKEEPING.
  **A call of two gates.** One call of the agent's, the same tool with the same arguments, may be held under one code
  and, tried again after a message with that code, under another: `mcp` and the call that it makes are each a gate. A
  release spends its ticket, and pi-warden looks for each code in the newest message alone, so that single codes open
  one gate and shut the other for ever. So a hold carries the codes of its call's other gates that a message of the
  user's has held, for as many messages as a ticket stands (`HeldCall.earlier`), whatever the agent's words say. A
  spent ticket is issued again only as its gate holds the call again: the first message with both codes may be
  answered by one more hold, of the first gate, and the next one with both releases the call.
- **The replies that the agent told the user to send** (`agent_inbox.suggested`), read of the message's text, then of
  the call's own `suggested_action` and then of its `reason`. Not `confirm C` where the lines show that ticket used or
  expired. They are the request in a hold's place where the agent told several, one of them with the hold's own codes,
  each a button then, or where that one has a code besides of which the lines show no hold. Replies with no code that
  come while a ticket's hold stands do not release it: they have its `confirm C` beside them, as one more button.

**It stands** until the user's next message, a box of `ask_user` that he answered, a newer request, the goal complete
or, for a hold, every call of it run, whatever else the agent does meanwhile. An answer in a box releases no ticket, and
ends its hold only where it refuses (_REFUSES). A request for `/goal-resume` alone, which writes no message, ends as the
goal goes on. What begins a turn by itself, a checkpoint of the goal's, a mail, a background
command's end, writes a `custom_message`, and a turn that it began is no answer: about half of the requests of a week
had one after them before John wrote. A hold that such a turn asks about again, the same codes, or with no step since,
is the one that stands, with its own id and its own words; and so are the same replies told again, but for
`/goal-resume` alone, which each stop of the goal asks for anew.
"""
import dataclasses
import json
import re

from agent_inbox import suggested
from agent_inbox.clock import zoned_seconds
from agent_inbox.readers.wardenheld import CALLS_MOST, DECLINED, HOLD_CALL, HeldCall, WardenHeld, held_calls
from agent_inbox.readers.wardenheld import _calls as calls_of
from agent_inbox.readers.wardenheld import _text as text_of

TICKET_PROMPTS = 2  # the messages of the user's since a hold with which its ticket is still offered
GOAL_END = "update_goal"  # pi-goal-x's call that ends the turn where it leaves the goal paused or blocked
ASK = "ask_user"
BOOKKEEPING = (GOAL_END, "get_goal", ASK)  # the calls that are no step of the work
_PHRASE = re.compile(r"\b(?:confirm|approve|commit)((?:[\s,`*\"'\u201c\u201d]+(?:and[\s`*]+)?[0-9a-f]{6}\b"
                     r"(?:[ \t]+confirm(?=[ \t]+[0-9a-f]{6}\b))?)+)", re.IGNORECASE)
_CODE = re.compile(r"\b[0-9a-f]{6}\b")
# What an answer in a box begins with where he does not want the held call: it is then his word to that too
_REFUSES = re.compile(r"(?:User answered:)?\s*(?:no\b|not\b|don['\u2019]t|do not|cancel|stop|drop|skip|abandon|leave|"
                      r"decline|pause|hold|wait)\b", re.IGNORECASE)
# How a goal's own words say what he is to do: `John sends in chat: "..."`
_HE = re.compile(r"\b(?:John|the[ \t]+(?:user|operator))[ \t]+(?:either[ \t]+)?(?:types?|sends?|repl(?:y|ies))\b",
                 re.IGNORECASE)

Request = WardenHeld | suggested.Suggested


def confirmed(said: str) -> list[tuple[str, ...]]:
    """The codes of each phrase `confirm C1 C2 ...` or `confirm C1 confirm C2` of the text `said`, or `approve` or
    `commit` with them, in its order, but one that its sentence only offers or denies (`suggested.asked_at`)."""
    return [tuple(dict.fromkeys(_CODE.findall(found[1].lower()))) for found in _PHRASE.finditer(said)
            if suggested.asked_at(said, found.start())]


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
        self._left: set[str] = set()  # the keys of the request's held calls that have not run
        self._asking: tuple[dict, dict] | None = None  # the newest assistant's message that used tools, and its entry
        self._step: list[HeldCall] = []  # what pi-warden held of the last step
        # By code: the call, and how many messages of the user's have come since
        self._tickets: dict[str, tuple[HeldCall, int]] = {}
        self._answered: set[str] = set()  # the codes that his newest message holds or declines, till held again
        # By the agent's own call, the newest last: the code of each gate that held it, with how many messages of the
        # user's have come since, and whether one of them held the code
        self._gates: dict[str, dict[str, tuple[int, bool]]] = {}
        self._codes: set[str] = set()  # every code that the lines gave
        self._said = ""  # the user's newest message

    def note(self, entry: dict, message: dict) -> None:
        """Take one `message` entry of the record, `message` its message."""
        role = message.get("role")
        if role == "user":
            self.request, self.newest, self._asking, self._step = None, False, None, []
            self._said = text_of(message.get("content"))
            declined, codes = self._said.strip() in DECLINED, set(_CODE.findall(self._said.lower()))
            self._answered = set(self._tickets) if declined else codes
            self._gates = {} if declined else {
                key: {code: (prompts + 1, sent or code in codes) for code, (prompts, sent) in gates.items()}
                for key, gates in self._gates.items()}
            self._tickets = {code: (call, prompts + 1) for code, (call, prompts) in self._tickets.items()}
        elif role == "assistant" and message.get("stopReason") == "toolUse":
            self._asking = (entry, message)
            if any(call.get("name") not in BOOKKEEPING for call in calls_of(message).values()):
                self._step = []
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
            # He answered a box: that was his word, but no answer in one releases a ticket, unless it refuses
            said = text_of(message.get("content"))
            refuses = _REFUSES.match(said) is not None or suggested.TELLS in said  # (or its words are on their way)
            self._step = [] if refuses else [one for one in self._step if one.ticket is not None]
            if refuses or not _codes_of(self.request) & self._offered():
                self.request, self.newest = None, False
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
        outer = _key(call.get("name"), call.get("arguments"))
        gates = self._gates.pop(outer, {})
        if held:  # else it has run
            self._gates[outer] = gates
        if any(one.call_id == call["id"] and one.tool != call.get("name") for one in held):
            # The result's own words are of the call that it made: its own gate let it go, and that ticket is spent
            self._tickets = {code: kept for code, kept in self._tickets.items()
                             if kept[0].key != outer or kept[0].tool != call.get("name")}
        held_now = []
        for one in held:
            source = made.get(one.call_id, {})
            one = dataclasses.replace(one, key=_key(source.get("name"), source.get("arguments")))
            if one.ticket is not None:
                stands = self._tickets.get(one.ticket)
                self._codes.add(one.ticket)
                self._answered.discard(one.ticket)
                _, sent = gates.pop(one.ticket, (0, False))
                if sent or re.search(rf"\b{one.ticket}\b", self._said, re.IGNORECASE):
                    one = dataclasses.replace(one, again=True)
                # Held again, a ticket that stands is not renewed
                prompts = stands[1] if stands is not None and stands[1] <= TICKET_PROMPTS + 1 else 0
                self._tickets[one.ticket] = (one, prompts)
                gates[one.ticket] = (prompts, sent)
            held_now.append(one)
            if len(self._step) < CALLS_MOST and all(one.call_id != other.call_id for other in self._step):
                self._step.append(one)
        ran = {_key(one.get("name"), one.get("arguments")) for call_id, one in made.items()
               if call_id not in {one.call_id for one in held}}
        self._tickets = {code: kept for code, kept in self._tickets.items() if kept[0].key not in ran}
        if isinstance(self.request, WardenHeld):
            self._left = self._left - ran | {one.key for one in self.request.calls} & {one.key for one in held_now}
            if not self._left:
                self.request, self.newest = None, False  # each of its calls has run

    def _ended(self, entry: dict, said: str, texts: list[str], both: str = "") -> None:
        """A turn ended with the entry `entry`: what it asks for, `texts` being what is read for it, the agent's own
        text first, and `said` what the agent says to a hold; `both`, a goal's own words, are what a reply read of them
        is shown with."""
        at = entry.get("timestamp")
        at = zoned_seconds(at) if isinstance(at, str) else None
        found: Request | None = self._told(entry, at, texts, both)
        calls = [dataclasses.replace(call, earlier=self._earlier(call.ticket)) for call in self._named(texts, found)]
        codes = {call.ticket for call in calls} - {None}
        if calls and not (found is not None and self._tells_more(found, codes)):
            found = WardenHeld(HOLD_CALL + calls[0].call_id, at, tuple(calls), said)
        elif found is not None:
            found = self._beside_the_ticket(found)
        self.newest = found is not None
        if found is not None and not self._again(found):
            self.request = found
            self._left = {call.key for call in found.calls} if isinstance(found, WardenHeld) else set()

    def _told(self, entry: dict, at: float | None, texts: list[str], both: str) -> suggested.Suggested | None:
        """The replies that the first of `texts` which tells any tells the user to send (`_ended`)."""
        for place, text in enumerate(texts):
            found = suggested.suggestion(entry.get("id"), at, _HE.sub("please reply", text) if place else text, "pi")
            if found is None or any(self._codes_in(reply) & (self._codes - self._offered()) for reply in found.replies):
                continue  # (a ticket that was used, or answered, or that a fourth message ends)
            return dataclasses.replace(found, said=both) if place else found
        return None

    def _codes_in(self, reply: str) -> set[str]:
        """The codes of `reply`: those of its phrase, and any of a ticket that the lines gave, which release its call
        wherever they stand in a message."""
        return {code for one in confirmed(reply) for code in one} | (set(_CODE.findall(reply.lower())) & self._codes)

    def _tells_more(self, found: suggested.Suggested, codes: set[str]) -> bool:
        """Whether the replies `found` have the codes `codes` of a hold and more: another reply, or a code of which the
        lines show no hold."""
        named = [one for one in map(self._codes_in, found.replies) if codes <= one]
        return bool(codes) and any(len(found.replies) > 1 or one - self._codes for one in named)

    def _beside_the_ticket(self, found: suggested.Suggested) -> Request:
        """`found`, replies that name no code: while the hold of a ticket stands, which they cannot release, with its
        `confirm` as one more button, or that hold itself where all that they ask for is the goal's going on."""
        stood = self.request
        held = [code for call in stood.calls if call.ticket in self._offered()
                for code in (*call.earlier, call.ticket)] if isinstance(stood, WardenHeld) else []
        if isinstance(stood, suggested.Suggested):  # one that took such a hold's place
            held = [code for reply in stood.replies if self._codes_in(reply) & self._offered()
                    for code in _CODE.findall(reply.lower())]
        if not held or any(map(self._codes_in, found.replies)):
            return found
        if found.replies == (suggested.RESUME,):
            return stood
        more = " ".join(["confirm", *dict.fromkeys(held)])
        return dataclasses.replace(found, replies=(*found.replies[:suggested.REPLIES_MOST - 1], more))

    def goes_on(self) -> None:
        """Take pi-goal-x's continuation event of an active goal: what alone was asked for, `/goal-resume`, is done."""
        if getattr(self.request, "replies", None) == (suggested.RESUME,):
            self.request, self.newest = None, False

    def _again(self, found: Request) -> bool:
        """Whether `found` is the request that stands, made again: the same replies, or the one that the agent's words
        with the hold told already, but for `/goal-resume` alone, which each stop of the goal asks for anew; a hold of
        the same codes, or of ones that the replies which took its place have. Then that one stays, but for a hold whose
        agent had said nothing with it, or told no reply that `found` tells."""
        stood = self.request
        if found is stood:
            return True
        if isinstance(found, suggested.Suggested):
            told = stood.replies if isinstance(stood, suggested.Suggested) else \
                suggested.replies(stood.said) if isinstance(stood, WardenHeld) and not _codes_of(stood) else None
            return found.replies == told != (suggested.RESUME,)
        if isinstance(stood, suggested.Suggested):
            return self._tells_more(stood, _codes_of(found))
        if stood is None:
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
        return {code for code, (_, prompts) in self._tickets.items() if prompts <= TICKET_PROMPTS} - self._answered

    def _earlier(self, code: str | None) -> tuple[str, ...]:
        """The codes of the other gates of the call that `code` was last a gate of, each held by a message of the user's
        since its own hold and not too old (the module's "A call of two gates")."""
        gates = next((gates for gates in reversed(self._gates.values()) if code in gates), {})
        return tuple(other for other, (prompts, sent) in gates.items()
                     if other != code and sent and prompts <= TICKET_PROMPTS)

    def _named(self, texts: list[str], told: suggested.Suggested | None) -> list[HeldCall]:
        """The held calls that a turn's end asks about: those of its last step, and, where one phrase of its `texts`
        or one reply `told` of them names codes that all stand, those of the last step among them, these codes'
        calls."""
        own = {call.ticket for call in self._step if call.ticket is not None}
        phrases = [set(codes) for text in texts for codes in confirmed(text)]
        phrases += [] if told is None else map(self._codes_in, told.replies)
        stand = self._offered() | own
        stand |= {other for code in stand for other in self._earlier(code)}
        named = {frozenset(codes) for codes in phrases if codes and own <= codes <= stand}
        if len(named) != 1:
            return self._step
        return [*self._step, *(self._tickets[code][0] for code in self._tickets if code in next(iter(named)) - own)]


def _codes_of(request: Request | None) -> set[str]:
    return {call.ticket for call in request.calls if call.ticket is not None} \
        if isinstance(request, WardenHeld) else set()
