"""A call that pi-warden held, read from a Pi session's own record (John's word of 2026-12-04: "Another class of
yes/no question I'm not seeing in the Inbox are when pi-warden asks me for approval to run a risky command").

pi-warden is a Pi extension that holds a risky tool call before it runs. In its `steer` mode, which is the mode of
every hold on hera, it opens no dialog: the call's result is an error whose text tells the agent to go another way
or to ask the user, the agent then asks in its own words, the turn ends, and the approval is the user's next typed
message. Read as pi-warden 2.6.1 writes it in a Pi 1.8.0 session, from a real capture
(`tests/fixtures/warden_steer_hold.json`), and held to it (`tests.test_warden_reading`).

**The witness** is the record's alone, and all of this:

- the newest assistant's message of the session ended its turn, `stopReason` `stop`: its text is the agent's own
  question;
- the results that stand between it and the assistant's message before it, the one whose tool calls they answer,
  hold at least one that pi-warden wrote of a held call: `isError` true, `details` an empty object, no
  `durationMs`, which a tool that ran has, and a text that BEGINS with HEAD's words, naming a tool; and the
  call that the result names is a call of that message, of the result's own tool. The tool in pi-warden's words may be
  another than the call's: it says `bash` of a `bg_run` (CC-274). Or the held call is one that a call of that message
  made in its turn, by `mcp` or `codemode`: an entry of the result's own `nestedCalls`, its `status` `error` and its
  `error` beginning with the same words, whatever the result around it says;
- and no message of the user's, no further message of the assistant's and no further result follows.

So a hold whose turn still runs is none yet; one that the agent went round, by another call after it, is none; one
that the user answered at the terminal, whatever the answer, is none; and a tool's own output that begins with the
same words is none, since a tool that ran says how long it took. A line that proves nothing ends whatever stood
before it: it may have been the user's message. And a goal that goes on by itself ends it (CC-256): pi-goal-x has told
the agent to go on, and nobody is asked.

**The ticket** (CC-274; John's J281). Where a session has read what looks like an injected instruction, pi-warden
releases a call that sends something out only by the code that its words give, `Release: reply "confirm XXXXXX" to allow
this exact call once` (its `taint.js`): the user's newest message must hold the code, and no other approval does.
`HeldCall.ticket` is that code, read from pi-warden's own words and never from the agent's.

`Turn` is fed each `message` entry of a record's tail in its order, by `readers.pinative.judge`, and says at the end
whether such a hold stands (`Turn.held`). The reading is `pending` with it, as with a session's own question, and
its item is `shape.wardenhold`'s.

**The confirm mode's dialog.** In its `confirm` mode, the mode of the four Positron hosts, pi-warden opens a
dialog instead, Pi's own Yes/No selector under its own title, and writes NOTHING until the answer: while the dialog
stands the record's newest message is the assistant's, with the held call in it and no result, exactly what a
command that runs looks like. So the record alone cannot say it. `Turn.waiting` gives the calls of the newest
assistant's message that have no result yet, the reading carries them (`readers.pinative.Reading.waiting`), and
the reader looks at the session's pane for the dialog whole and for which of them it is (`readers.wardenscreen`,
`executors.wardenbox`). `WardenAsked` is the call that such a dialog asks about.
"""
import re
from collections.abc import Iterable
from dataclasses import dataclass

from agent_inbox.clock import zoned_seconds

HEAD = re.compile(r"pi-warden held this ([A-Za-z0-9_-]{1,64}) call before it ran: ")
# The fixed words of a hold that only its code releases (pi-warden's `formatHoldReason`), quoted once more in a text
# that is itself JSON
TICKET = re.compile(r'Release: reply \\?"confirm ([0-9a-f]{6})\\?" to allow this exact call once')
AFTER = ". Do not retry it unchanged"  # the fixed words that follow the reasons (pi-warden's `steerReason`)
HOLD_CALL = "pi-warden-hold:"  # the head of a hold's own id, before the id of its first held call
CONFIRM_CALL = "pi-warden-confirm:"  # the head of the id of a call that a dialog asks about, before the call's own id
SEND_OP = "warden"  # the op of the direct route's send that carries the answer to a hold (`executors.wardensteer`)
# The tools whose input carries a command, and where (pi-warden's `commandOf`): the others are said by their path,
# where they name one.
_COMMAND_KEYS = {"bash": "command", "bg_run": "command", "powershell": "command", "ctx_execute": "code",
                 "ctx_execute_file": "code"}
_BATCH_TOOL = "ctx_batch_execute"  # its commands are those of its `commands`, a line each
_SAME = 200  # the characters by which a nested call's words are found again in the result around them
CALLS_MOST = 20  # the held calls of one hold that are kept


@dataclass(frozen=True)
class HeldCall:
    """One call that pi-warden held: its id, its tool, as pi-warden names it, the command that it would run or the path
    that it would write, each as the call's own arguments give it and None where they give none, pi-warden's reasons,
    as its result's text says them, and the code that alone releases it, None where any approval does."""
    call_id: str
    tool: str
    command: str | None
    path: str | None
    reasons: str
    ticket: str | None = None


@dataclass(frozen=True)
class WardenHeld:
    """A hold that waits on the user (the module's docstring), its words as the session wrote them, not yet
    sanitized: `call_id`, HOLD_CALL and the id of the first held call, by which its item is named; `asked_at`,
    the time of the agent's question; `calls`, the held calls, in their results' order; `said`, the agent's own
    question, its last message's text."""
    call_id: str
    asked_at: float | None
    calls: tuple[HeldCall, ...]
    said: str


@dataclass(frozen=True)
class WardenAsked:
    """A held call that pi-warden's dialog asks about (the module's docstring), as the record holds the call and
    the screen showed the dialog whole, its words not yet sanitized: `call_id`, CONFIRM_CALL and the call's own
    id, by which its item is named; `asked_at`, the time of the assistant's message that made the call; `tool`,
    and the call's own `command` or `path`, by the record; `said`, what the dialog says between its title and
    its rows, as the pane drew it (`executors.wardenbox.Box.said`)."""
    call_id: str
    asked_at: float | None
    tool: str
    command: str | None
    path: str | None
    said: tuple[str, ...]


def command_of(tool: str, arguments: object) -> str | None:
    """The command that a call of `tool` with `arguments` would run, as pi-warden reads one (its `commandOf`);
    None for a tool that carries none, and for arguments that give none."""
    if not isinstance(arguments, dict):
        return None
    if tool == _BATCH_TOOL:
        listed = arguments.get("commands")
        commands = [one["command"] for one in listed if isinstance(one, dict) and isinstance(one.get("command"), str)
                    ] if isinstance(listed, list) else []
        return "\n".join(commands) if commands else None
    command = arguments.get(_COMMAND_KEYS.get(tool, ""))
    return command if isinstance(command, str) and command.strip() else None


def path_of(tool: str, arguments: object) -> str | None:
    """The path that a call of `tool` with `arguments` names, as pi-warden reads one (its `describeAction`)."""
    path = arguments.get("path") if isinstance(arguments, dict) and tool != "ctx_execute_file" else None
    return path if isinstance(path, str) and path.strip() else None


def _text(content: object) -> str:
    """The text of a message's content: itself, or its text blocks' together."""
    if isinstance(content, str):
        return content
    return "".join(block["text"] for block in content if isinstance(block, dict) and block.get("type") == "text"
                   and isinstance(block.get("text"), str)) if isinstance(content, list) else ""


def _calls(message: dict) -> dict[str, dict]:
    """The tool calls of an assistant's message, by their ids, in order."""
    content = message.get("content")
    return {block["id"]: block for block in content if isinstance(block, dict) and block.get("type") == "toolCall"
            and isinstance(block.get("id"), str) and block["id"]} if isinstance(content, list) else {}


def _held_call(call_id: str, name: str, arguments: object, text: str, around: str = "") -> HeldCall | None:
    """The call `call_id` of the tool `name` that pi-warden held, `text` being its own words of it; None for any other
    text. `around` is the text of the result that a nested call's words stand in, whose own copy of them is cut."""
    head = HEAD.match(text)
    if head is None:
        return None
    rest = text[head.end():]
    cut = rest.find(AFTER)
    ticket = TICKET.search(rest)
    if ticket is None and around:
        at = around.find(text[:_SAME])
        ticket = None if at < 0 else TICKET.search(around[at + 1:].split(head[0], 1)[0])
    return HeldCall(call_id, head[1], command_of(name, arguments), path_of(name, arguments),
                    rest if cut < 0 else rest[:cut], None if ticket is None else ticket[1])


def held_calls(call: dict, result: dict) -> list[HeldCall]:
    """The calls that pi-warden held by `result`, the result of `call`: that call, or those that it made in its turn
    (the module's docstring, "The witness")."""
    call_id, name, text = call["id"], call.get("name"), _text(result.get("content"))
    if not isinstance(name, str) or result.get("toolName") != name:
        return []
    if result.get("isError") is True and result.get("details") == {} and "durationMs" not in result:
        own = _held_call(call_id, name, call.get("arguments"), text)
        if own is not None:
            return [own]
    nested = result.get("nestedCalls")
    nested = nested.get("calls") if isinstance(nested, dict) else None
    found = []
    for place, one in enumerate(nested if isinstance(nested, list) else ()):
        if isinstance(one, dict) and one.get("status") == "error" and isinstance(one.get("name"), str) \
                and isinstance(one.get("error"), str):
            held = _held_call(one["id"] if isinstance(one.get("id"), str) and one["id"] else f"{call_id}#{place}",
                              one["name"], one.get("arguments"), one["error"], text)
            found += [] if held is None else [held]
    return found


class Turn:
    """What the entries given so far say of a held call (the module's docstring): `note` each `message` entry,
    `reset` at a line that proves nothing, and ask `held` at the end."""

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self._calls: dict[str, dict] = {}  # the calls of the newest assistant's message that ended to use its tools
        self._results: list[dict] = []  # the results since that message
        self._said: tuple[float | None, str] | None = None  # the assistant's message that ended the turn after them
        self._called_at: float | None = None  # the time of that message of calls

    def note(self, entry: dict, message: dict) -> None:
        """Take one `message` entry of the record, `message` its message."""
        role = message.get("role")
        if role == "user":
            self.reset()
        elif role == "assistant":
            went_on = self._said is not None  # a message after the turn's end, and none of the user's between
            stop = message.get("stopReason")
            if went_on or stop not in ("toolUse", "stop"):
                self.reset()
            at = entry.get("timestamp")
            at = zoned_seconds(at) if isinstance(at, str) else None
            if stop == "toolUse":
                self._calls, self._results, self._called_at = _calls(message), [], at
            elif stop == "stop" and not went_on:
                self._said = (at, _text(message.get("content")))
        elif role == "toolResult":
            if self._said is not None:
                self.reset()
            else:
                self._results.append(message)

    def goes_on(self) -> None:
        """Take pi-goal-x's continuation event: it ends a turn that is over, and says nothing of a call at work."""
        if self._said is not None:
            self.reset()

    def held(self) -> WardenHeld | None:
        """The hold that waits on the user, where the entries end in one."""
        if self._said is None:
            return None
        found: dict[str, HeldCall] = {}
        for result in self._results:
            call_id = result.get("toolCallId")
            call = self._calls.get(call_id) if isinstance(call_id, str) else None
            for one in () if call is None else held_calls(call, result):
                if one.call_id not in found and len(found) < CALLS_MOST:
                    found[one.call_id] = one
        if not found:
            return None
        return WardenHeld(HOLD_CALL + next(iter(found)), self._said[0], tuple(found.values()), self._said[1])

    def waiting(self) -> tuple[tuple[str, str, object], ...]:
        """The calls of the newest assistant's message that have no result yet, each its id, its tool and its
        arguments, in the message's order, where that message ended to use its tools and nothing of the
        conversation follows it but results of its own calls; none otherwise. A command that runs is one of
        these, and so is a call that pi-warden holds in its dialog (the module's docstring)."""
        if self._said is not None:
            return ()
        answered = {result.get("toolCallId") for result in self._results}
        return tuple((call_id, call["name"], call.get("arguments")) for call_id, call in self._calls.items()
                     if call_id not in answered and isinstance(call.get("name"), str))

    def orphaned(self) -> bool:
        """Whether the entries end in a turn's end over results none of whose calls they hold: a tail that
        begins after the message which made the calls. One of those results may be of a call that pi-warden
        held, which `held` cannot say without its call (`readers.pinative.Reading.short`)."""
        return self._said is not None and not self._calls and bool(self._results)

    def called_at(self) -> float | None:
        """The time of the assistant's message whose calls `waiting` gives, where its entry says one."""
        return self._called_at


def reply_to(entries: Iterable[dict | None], call_id: str) -> str | None:
    """What followed the hold `call_id` in a record, `entries` its lines' objects in order, None for a line that
    is none: the text of the user's message, where the first message of the conversation after the hold is the
    user's; the empty text where it is anything else, or a line that proves nothing; None while nothing follows
    it, and where the entries show no such hold at all. For the executor, which confirms by it that the message
    it sent is the one that answered the hold (`executors.wardensteer`)."""
    turn, stood = Turn(), False
    for entry in entries:
        message = entry.get("message") if entry is not None and entry.get("type") == "message" else None
        if entry is None or (entry.get("type") == "message" and not isinstance(message, dict)):
            if stood:
                return ""
            turn.reset()
            continue
        if message is None:
            continue
        if stood and message.get("role") in ("user", "assistant", "toolResult"):
            return _text(message.get("content")) if message["role"] == "user" else ""
        turn.note(entry, message)
        held = turn.held()
        stood = held is not None and held.call_id == call_id
    return None
