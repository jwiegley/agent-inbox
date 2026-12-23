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
  as pi-goal-x's command does. What is entered while the turn runs waits for its end, as in a real Pi (CC-235): the
  words are the user's message then, and another turn runs for them, and the goal goes on.
- `hold` is pi-warden's steer mode: a Pi pane at its prompt, below the agent's own question about a call that
  pi-warden held, with no dialog. What is typed into it and entered is written to the record as the user's
  message, as Pi writes one, and after a `/goal-resume` the goal's continuation event. Where the record's hold still
  stood, the session then does what pi-warden would let it: after a reply that approves by pi-warden's own two word
  lists (`approves`), the same call again with its tool's own result; after any other, a line that it leaves the call
  unrun.

The two at a prompt have Pi's editor (`_Editor`): it takes a paste as it takes keys, the terminal's cursor stands at
the end of its text, and the fleet's one-use switch fails the next paste (`fleet.fail_next_send`), which shows nothing.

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


def prompt_screen(said: str, draft: str = "", width: int = panes.PANE_WIDTH, *, working: bool = False) -> str:
    """A Pi pane at its prompt, with no dialog: what the session said, then Pi's editor between its two rules,
    `draft` typed into it, and Pi's own two lines. The upper rule says it while the session is `working`."""
    rule = "\u2500" * width
    above = "\u2500\u2500 \u280b Working ".ljust(width, "\u2500") if working else rule
    return "\n".join(["", *(f" {line}" if line else "" for line in said.split("\n")), "", above,
                      *(f" {row}" if row else "" for row in _rows(draft, width)), rule, *FOOT])


def _rows(draft: str, width: int = panes.PANE_WIDTH) -> list[str]:
    """`draft` as the editor's rows, each line of it cut at the pane's width less the margin at each side."""
    return [line[at:at + width - 2] for line in draft.split("\n") for at in range(0, max(1, len(line)), width - 2)]


class _Editor:
    """Pi's editor in a pane at its prompt: `draft`, what stands in it. `lost` is the file of the fleet's one-use
    switch for the session (`fake_cli.SEND_FAILS`)."""

    def __init__(self, lost: Path) -> None:
        self.draft, self._lost, self._pasting, self._sequence = "", lost, False, None
        self._decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
        tty.setraw(0)

    def draw(self, said: str, *, working: bool = False) -> None:
        """The pane below what the session `said`, the cursor at the draft's end, and pastes asked for in their
        marks."""
        panes._draw(prompt_screen(said, self.draft, working=working))
        sys.stdout.write("\x1b[?2004h\x1b[3A\r " + _rows(self.draft)[-1])
        sys.stdout.flush()

    def take(self, data: bytes) -> list[str]:
        """What the keys `data` enter, in order: each text at its Enter, one of white space alone none. In a paste a
        line's end is text. Backspace and C-u erase, and any other sequence does nothing."""
        entered = []
        for char in self._decode(data):
            if self._sequence is not None:  # an escape sequence, to its final letter
                self._sequence += char
                if char.isalpha() or char == "~":
                    if self._sequence == "[201~" and self._pasting and self._failed():
                        self.draft = ""
                    self._pasting = {"[200~": True, "[201~": False}.get(self._sequence, self._pasting)
                    self._sequence = None
            elif char == "\x1b":
                self._sequence = ""
            elif char in "\r\n" and not self._pasting:
                entered, self.draft = [*entered, self.draft.strip()], ""
            elif char == "\x7f":
                self.draft = self.draft[:-1]
            elif char == "\x15":
                self.draft = ""
            elif char.isprintable() or char in "\r\n":
                self.draft += char if char.isprintable() else "\n"
        return [text for text in entered if text]

    def _failed(self) -> bool:
        try:
            self._lost.unlink()
        except OSError:
            return False
        return True


def _editor(state: Path, row: dict) -> _Editor:
    return _Editor(state / "fleet" / "send-fails" / row["id"])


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
    talkback.append(record, [*written, *([resumed_goal(now)] if text == RESUME else [])])
    talkback.write_live(state, row["id"], status="waiting", response=said)
    return said


def hold(state: Path, title: str) -> None:
    """The program `hold` (the module's docstring)."""
    row = panes._row(state, title)
    record = panes.goal_record(state, row["id"])
    if record is None:
        return _idle(IDLE)
    said, editor = last_said(record), _editor(state, row)
    while True:
        editor.draw(said)
        data = os.read(0, 1024)
        if not data:
            return
        for text in editor.take(data):
            said = replied(state, row, record, text)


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
    said, editor, ends, queued = last_said(record), _editor(state, row), None, []
    while True:
        editor.draw(said, working=ends is not None)
        wait = None if ends is None else max(0.0, ends - time.monotonic())
        if select.select([0], [], [], wait)[0]:
            data = os.read(0, 1024)
            if not data:
                return
            queued += editor.take(data)
            if not queued or ends is not None:  # nothing entered yet, or the turn runs and what was entered waits
                continue
        now, words, written, live = time.time(), [text for text in queued if text != RESUME], [], {}
        if ends is not None:  # the turn's time is up
            said, ends, live = TURN_DONE, None, {"status": "waiting", "response": TURN_DONE}
            written.append(panes.pi_message(now, role="assistant", content=[{"type": "text", "text": TURN_DONE}],
                                            stopReason="stop"))
        if words:
            written += [panes.pi_message(now, role="user", content=[{"type": "text", "text": text}]) for text in words]
            said, ends, live = "Working on it.", time.monotonic() + TURN_S, {**live, "status": "running"}
            queued = [text for text in queued if text == RESUME]
        elif queued:
            written.append(resumed_goal(now))
            said, queued = RESUMED, []
        talkback.append(record, written)
        if live:
            talkback.write_live(state, row["id"], **live)


PROGRAMS = {"dialog": dialog, "hold": hold, "suggest": suggest}

if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in PROGRAMS:
        print(f"usage: wardenpanes.py {'|'.join(PROGRAMS)} <state> <title>", file=sys.stderr)
        raise SystemExit(2)
    PROGRAMS[sys.argv[1]](Path(sys.argv[2]), sys.argv[3])
