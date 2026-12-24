"""The fixture fleet's pane programs for dev-warden (`wardenfleet`; John's word of 2026-12-04): a Pi session in which
pi-warden holds a risky call, as `python3 -u wardenpanes.py dialog|hold <state> <title>`, and the screens that they
draw. As a script it uses the standard library alone, and `panes` and `talkback` from its own directory.

- `dialog` is pi-warden's confirm mode: for each call of the record's newest assistant's message that has no
  result, pi-warden's approval dialog as it was captured in a Pi 1.8.0 pane (`tests/fixtures/warden_confirm.json`,
  to which the tests hold this drawing line for line), one call after the other, each opening with the pointer on
  Yes. Down moves the pointer to No and Up to Yes, and neither goes round; Enter, and Ctrl-J, take the pointed
  row; Escape and Ctrl-C are No; every other key does nothing. As the real one, nothing is written until the last
  dialog is answered: then each call's result, the tool's own for a Yes and pi-warden's for a No, and what the
  session then says. The dialog's words are those that the gateway's own reader of it holds
  (`executors.wardenbox`, which this script cannot import; `tests.test_devfleet_warden` holds the two equal).
- `suggest` is the agent's own request for a reply word for word, after pi-warden blocked a call with its goal
  paused (CC-234; John's J264): a Pi pane at its prompt below the agent's message, which says `Please reply:` and
  quotes the reply (SUGGESTS). What is typed and entered is written to the record as the user's message, and the
  turn it begins runs for TURN_S, the session listed `running` meanwhile, and ends in the assistant's message
  TURN_DONE; `/goal-resume` writes no message of the user's but pi-goal-x's continuation event, the goal `active`,
  as pi-goal-x's command does. A `/goal-resume` entered while the turn runs is written as EARLY, so that a test
  sees that it came before the turn's end.
- `hold` is pi-warden's steer mode: a Pi pane at its prompt, below the agent's own question about a call that
  pi-warden held, with no dialog. What is typed into it and entered is written to the record as the user's
  message, as Pi writes one. Where the record's hold still stood, the session then does what pi-warden would let
  it: after a reply that approves by pi-warden's own two word lists (`approves`), the same call again with its
  tool's own result; after any other, a line that it leaves the call unrun.

Every text here is made up, and nothing is run: the "commands" are words in a record."""
import codecs
import json
import os
import re
import select
import sys
import time
import tty
from pathlib import Path

try:  # as a module of the package, which `wardenfleet` imports for its constants
    from agent_inbox.devfleet import panes, talkback
except ImportError:  # as the script `wardenfleet.hold` runs, its own directory first on sys.path
    import panes
    import talkback

WHY = "destructive: git clean (removes untracked files)"  # pi-warden's reason for holding the fixture's command
TITLE = " warden: allow this {tool} call?"
JUDGMENTS = "Judgments are model output, not authorization. Yes runs the tool; No blocks it and tells the agent."
ROWS = ("Yes", "No")
POINTER, UNPOINTED = " \u2192 ", "   "
HINT = " \u2191\u2193 navigate  enter select  escape/ctrl+c cancel"
WIDGET = "CONFIRM  action warden held {tool} action \u2014 {why}"  # pi-warden's own line over the dialog
DECLINED = ("pi-warden: the user declined this {tool} call ({why}). Do not retry it unchanged; ask the user how to "
            "proceed.")
HELD = ("pi-warden held this {tool} call before it ran: {why}. Do not retry it unchanged. Either (1) reach the goal "
        "with a recoverable alternative that stays inside the project (a targeted path, a dry run, a move instead "
        "of a delete, a normal push), or (2) if this exact action is genuinely required, stop and tell the user in "
        "one or two sentences what it does, what cannot be undone, and why it is needed, then wait for their reply. "
        "pi-warden allows the same call again once the user has replied with approval.")
RAN = "Removing fixture-scratch.txt\n"  # the tool's own result of the fixture's command
REQUEST = "Clean the fixture store."  # what John typed, as the session's file holds it
DONE = "The fixture step is finished."  # what the session says once its dialogs are answered
ASKS = "I need to run `git clean -fd` here. It removes the untracked fixture file for good. Shall I?"
RAN_REPLY = "Done: the untracked fixture file is removed."  # after an approval, and the call run
# The agent's request for a reply word for word (CC-234), its reply, and what the session says once the reply's turn
# has run, and once `/goal-resume` resumed the goal
SUGGESTED = "Approve cleaning the fixture store in `~/fixture-fleet`."
SUGGESTS = ("Pi Warden blocked the fixture's cleanup and needs your direct approval before I retry it.\n\n"
            f"Please reply:\n\n> {SUGGESTED}\n\nThen I can finish the fixture step.")
TURN_S = 3.0  # how long the turn of a reply runs
TURN_DONE = "Cleaned: the fixture store is tidy."
RESUMED = "Goal resumed; autonomous allowance renewed."
RESUME = "/goal-resume"
GOAL_ID = "mxfixtur-goal01"  # the fixture's goal, paused before the request
EARLY = "fixture-early-resume"  # the custom entry of a `/goal-resume` entered while a turn ran
LEFT_REPLY = "Understood: I will leave the fixture file."  # after any other reply
IDLE = "No call is held."
COMMANDS = ("git clean -fd", "git clean -fdx")  # the fixture's held commands: the first alone, or both in one message
FOOT = ("~/fixture-fleet", "\u21938 W1.7k CH0.0% 0.8%/200k (auto)" + " " * 82 + "faux-1")  # Pi's own two lines
# pi-warden's reading of a reply with no judge (its `textApproves`, 2.6.1), as `shape.wardenhold` holds it
APPROVES = re.compile(r"\b(?:yes|yep|yeah|go ahead|do it|proceed|approved?|confirm(?:ed)?|ok(?:ay)?|sure|please do|"
                      r"run it)\b", re.IGNORECASE)
DECLINES = re.compile(r"\b(?:no|don't|do not|stop|wait|instead|not)\b", re.IGNORECASE)


def approves(text: str) -> bool:
    """Whether pi-warden, with no judge, reads the reply `text` as an approval."""
    return bool(APPROVES.search(text)) and not DECLINES.search(text)


def dialog_screen(tool: str, body: str, why: str, pointer: int, width: int = panes.PANE_WIDTH) -> str:
    """The pane of a Pi session stopped in pi-warden's approval dialog for a call of `tool`, as it was captured:
    pi-warden's own line; a rule; the title; under it `body`, the command, then the reasons and the fixed line of
    the judgments; the two rows, the pointer before the row `pointer`; the line of the keys; a closing rule; and
    Pi's own two lines."""
    rule = "\u2500" * width
    said = [*body.split("\n"), "", f"Why: {why}", JUDGMENTS]
    rows = [f"{POINTER if number == pointer else UNPOINTED}{label}" for number, label in enumerate(ROWS, 1)]
    return "\n".join(["", f" $ {body.split(chr(10))[0]}", "", "", WIDGET.format(tool=tool, why=why), rule, "",
                      TITLE.format(tool=tool), *(f" {line}" if line else "" for line in said), "", *rows, "", HINT,
                      "", rule, *FOOT])


def prompt_screen(said: str, draft: str = "", width: int = panes.PANE_WIDTH) -> str:
    """A Pi pane at its prompt, with no dialog: what the session said, then Pi's editor between its two rules,
    `draft` typed into it, and Pi's own two lines."""
    rule = "\u2500" * width
    return "\n".join(["", *(f" {line}" if line else "" for line in said.split("\n")), "", rule,
                      f" {draft}" if draft else "", rule, *FOOT])


def _entries(record: Path) -> list[dict]:
    return [json.loads(line) for line in record.read_text(encoding="utf-8").splitlines() if line.strip()]


def waiting(record: Path) -> list[dict]:
    """The tool calls of the record's newest assistant's message that have no result yet, in order, where that
    message ended to use its tools and no message of the user's or the assistant's follows it; none otherwise."""
    calls: list[dict] = []
    for entry in _entries(record):
        message = entry.get("message") or {}
        if message.get("role") == "assistant":
            calls = [block for block in message["content"] if block.get("type") == "toolCall"] \
                if message.get("stopReason") == "toolUse" else []
        elif message.get("role") == "user":
            calls = []
        elif message.get("role") == "toolResult":
            calls = [block for block in calls if block["id"] != message.get("toolCallId")]
    return calls


def held(record: Path) -> dict | None:
    """The call that pi-warden held and that waits on the user's reply, by the record: the call that the newest
    held result names, where the session's question is the record's newest message; None otherwise."""
    call, calls, asked = None, {}, False
    for entry in _entries(record):
        message = entry.get("message") or {}
        if message.get("role") == "assistant" and message.get("stopReason") == "toolUse":
            calls = {block["id"]: block for block in message["content"] if block.get("type") == "toolCall"}
            call, asked = None, False
        elif message.get("role") == "toolResult" and message.get("isError") and "durationMs" not in message \
                and message["content"][0]["text"].startswith("pi-warden held this "):
            call = calls.get(message.get("toolCallId"))
        elif message.get("role") == "assistant":
            asked = call is not None
        elif message.get("role") == "user":
            call, asked = None, False
    return call if asked else None


def last_said(record: Path) -> str:
    """What the session said last: the text of the record's newest assistant's message that has one."""
    said = IDLE
    for entry in _entries(record):
        message = entry.get("message") or {}
        text = "".join(block.get("text", "") for block in message.get("content") or [] if block.get("type") == "text")
        if message.get("role") == "assistant" and text:
            said = text
    return said


def result(block: dict, row: int, now: float) -> dict:
    """The result of the call `block` whose dialog was answered on the row `row`: for Yes the tool's own, as a
    call that ran has one; for No pi-warden's, as it was captured."""
    if row == 1:
        return panes.pi_message(now, role="toolResult", toolCallId=block["id"], toolName=block["name"],
                                content=[{"type": "text", "text": RAN}], isError=False, durationMs=12)
    return panes.pi_message(now, role="toolResult", toolCallId=block["id"], toolName=block["name"],
                            content=[{"type": "text", "text": DECLINED.format(tool=block["name"], why=WHY)}],
                            details={}, isError=True)


def _idle(said: str) -> None:
    """A Pi pane with no dialog, below what the session said, for as long as its terminal stands."""
    tty.setraw(0)
    panes._draw(prompt_screen(said))
    while os.read(0, 1024):
        pass


def dialog(state: Path, title: str) -> None:
    """The program `dialog` (the module's docstring)."""
    row = panes._row(state, title)
    record = panes.goal_record(state, row["id"])
    calls = [] if record is None else waiting(record)
    if not calls:
        return _idle(IDLE if record is None else last_said(record))
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    answers = {}
    for block in calls:
        pointer, taken = 1, None
        while taken is None:
            panes._draw(dialog_screen(block["name"], block["arguments"]["command"], WHY, pointer))
            data = os.read(0, 1024)
            if not data:
                raise SystemExit(0)
            for key in panes.keys(decode(data)):
                if key in ("Up", "Down"):
                    pointer = 2 if key == "Down" else 1
                elif key in ("\r", "\n", "Esc", "\x03"):
                    taken = pointer if key in ("\r", "\n") else 2
                    break
        answers[block["id"]] = taken
    now = time.time()
    written = [result(block, answers[block["id"]], now) for block in calls]
    written.append(panes.pi_message(now, role="assistant", content=[{"type": "text", "text": DONE}],
                                    stopReason="stop"))
    talkback.append(record, written)
    talkback.write_live(state, row["id"], status="waiting", response=DONE)
    _idle(DONE)


def replied(state: Path, row: dict, record: Path, text: str) -> str:
    """Write the user's message `text` to the record, and what the session then does (the module's docstring);
    what it then says."""
    now = time.time()
    call = held(record)
    written = [panes.pi_message(now, role="user", content=[{"type": "text", "text": text}])]
    if call is not None and approves(text):
        again = {**call, "id": f"tool:{int(now * 1000)}:{os.urandom(6).hex()[:11]}"}
        written += [panes.pi_message(now, role="assistant", content=[again], stopReason="toolUse"),
                    result(again, 1, now)]
        said = RAN_REPLY
    else:
        said = LEFT_REPLY if call is not None else "Noted."
    written.append(panes.pi_message(now, role="assistant", content=[{"type": "text", "text": said}], stopReason="stop"))
    talkback.append(record, written)
    talkback.write_live(state, row["id"], status="waiting", response=said)
    return said


def hold(state: Path, title: str) -> None:
    """The program `hold` (the module's docstring)."""
    row = panes._row(state, title)
    record = panes.goal_record(state, row["id"])
    if record is None:
        return _idle(IDLE)
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    said, draft, escape = last_said(record), "", False
    while True:
        panes._draw(prompt_screen(said, draft))
        data = os.read(0, 1024)
        if not data:
            return
        for char in decode(data):
            if escape:  # an escape sequence, to its final letter
                escape = not (char.isalpha() or char == "~")
            elif char == "\x1b":
                escape = True
            elif char == "\r":
                if draft.strip():
                    said = replied(state, row, record, draft)
                draft = ""
            elif char == "\x7f":
                draft = draft[:-1]
            elif char == "\x15":
                draft = ""
            elif char == "\n" or char.isprintable():  # (a line feed is a new line of Pi's editor)
                draft += char


def paused_goal(now: float) -> dict:
    """pi-goal-x's head of the goal's state as it last told the model, the goal paused (`readers.goalstate`)."""
    return panes._pi_entry("custom", now, customType="pi-goal-live-tails",
                           data={"v": 1, "op": "tail", "kind": "goal-state",
                                 "text": f"[PI GOAL PAUSED goalId={GOAL_ID}]\nThe goal is paused."})


def resumed_goal(now: float) -> dict:
    """pi-goal-x's continuation event of a `/goal-resume`, the goal `active` (`readers.goalstate`)."""
    return panes._pi_entry("custom_message", now, customType="pi-goal-event", content="Continue the goal.",
                           display=False, details={"goalId": GOAL_ID, "status": "active"})


def suggest(state: Path, title: str) -> None:
    """The program `suggest` (the module's docstring)."""
    row = panes._row(state, title)
    record = panes.goal_record(state, row["id"])
    if record is None:
        return _idle(IDLE)
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    said, draft, escape, ends = last_said(record), "", False, None
    while True:
        panes._draw(prompt_screen(said, draft))
        wait = None if ends is None else max(0.0, ends - time.monotonic())
        if not select.select([0], [], [], wait)[0]:  # the turn's time is up
            now = time.time()
            talkback.append(record, [panes.pi_message(now, role="assistant", content=[{"type": "text",
                                                                                     "text": TURN_DONE}],
                                                       stopReason="stop")])
            talkback.write_live(state, row["id"], status="waiting", response=TURN_DONE)
            said, ends = TURN_DONE, None
            continue
        data = os.read(0, 1024)
        if not data:
            return
        for char in decode(data):
            if escape:
                escape = not (char.isalpha() or char == "~")
            elif char == "\x1b":
                escape = True
            elif char == "\r":
                text, draft = draft.strip(), ""
                if not text:
                    continue
                now = time.time()
                if text == RESUME:
                    early = [panes._pi_entry("custom", now, customType=EARLY, data={"v": 1})] if ends else []
                    talkback.append(record, [*early, resumed_goal(now)])
                    said = RESUMED
                else:
                    talkback.append(record, [panes.pi_message(now, role="user", content=[{"type": "text",
                                                                                           "text": text}])])
                    talkback.write_live(state, row["id"], status="running")
                    said, ends = "Working on it.", time.monotonic() + TURN_S
            elif char == "\x7f":
                draft = draft[:-1]
            elif char == "\x15":
                draft = ""
            elif char == "\n" or char.isprintable():  # (a line feed is a new line of Pi's editor)
                draft += char


PROGRAMS = {"dialog": dialog, "hold": hold, "suggest": suggest}

if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in PROGRAMS:
        print(f"usage: wardenpanes.py {'|'.join(PROGRAMS)} <state> <title>", file=sys.stderr)
        raise SystemExit(2)
    PROGRAMS[sys.argv[1]](Path(sys.argv[2]), sys.argv[3])
