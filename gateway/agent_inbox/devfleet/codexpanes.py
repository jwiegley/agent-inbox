"""The fixture fleet's pane programs for dev-codex (`codexfleet`; the contracts' C8.27, C8.28) and for the fleet's own
dev-permission (`fleet`), whose approval is of a command of its own: a Codex session
stopped in the dialog of its `request_user_input` call, as `python3 -u codexpanes.py question <state> <title>`, or
in the dialog that asks whether a command may run, or a patch be applied, as `codexpanes.py approval <state>
<title>`, and the screens that they draw. As a script it uses the standard library alone, and `panes` and
`talkback` from its own directory.

The dialog is drawn as Codex CLI 0.172.0 was captured drawing it (`tests/fixtures/codex_question.json`, to which
the tests hold this drawing line for line), and moved as the real one was seen to move: Down and Up move the
pointer one row and go round both ways, over the client's own last row too; Enter takes the pointed row, and so
does that row's digit, at once; Escape interrupts the turn. Every other key does nothing. What is then written to
the session's record is what the real one writes: the call's output, as the dialog's own result has it or as an
interrupted call's, and the turn's end. The words that the gateway's own reader holds the dialog to are those of
`executors.codexbox`, which this script cannot import; `tests.test_devfleet_codex` holds the two equal.

The approval's dialog is drawn as the same Codex was captured drawing it (`tests/fixtures/codex_approval.json`)
and moved as it was seen to move: Down and Up go round its three rows; Enter takes the pointed row; `y` takes Yes
at once and a digit its row, as was seen, and `p` the row of the standing permission and Escape No, as the rows
name those keys. The row of the standing permission, taken, writes the tripwire ALWAYS_ALLOW_TRIPWIRE besides,
which no test may find: the gateway never takes it. A Yes, of either kind, writes
the call's output as a command that ran has it and ends the turn; a No writes an interrupted call's and the
turn's abort, as the real dialog does.

Where the record's waiting call applies a patch (`patch_of`; CC-177), the same program draws the dialog of a
patch, as the same captures have it: its other title, the file's whole path under the turn's directory, and the
row that gives a standing permission for these files, whose letter is `a`.

Every text here is made up, and nothing is run: the session's "call" is a line in a record."""
import codecs
import json
import os
import sys
import time
import tty
from pathlib import Path

try:  # as a module of the package, which `codexfleet` imports for its constants
    from agent_inbox.devfleet import panes, talkback
except ImportError:  # as the script `codexfleet.ask` runs, its own directory first on sys.path
    import panes
    import talkback

ASK_TOOL = "request_user_input"
CODEX = Path("fleet") / "codex"  # under the state directory: where the development gateway looks for a rollout
POINTER = "\u203a"
HEAD = "  Question 1/1 (1 unanswered)"
FOOT = "  tab to add notes | enter to submit answer | esc to interrupt"
NONE = ("None of the above", "Optionally, add details in notes (tab)")  # the client's own last row
HEIGHT = 40
TOP = ("", "  >_ OpenAI Codex (v0.172.0)", "     ~/fixture-fleet", "", "")  # what Codex shows at a pane's top
COMPOSER = (POINTER + " Ask Codex to do anything", "", "  fixture-model default \u00b7 ~/fixture-fleet",
            "  \u2190 for agents \u00b7 ? for shortcuts")
REQUEST = "Pick the fixture store's colour."  # what John typed, as the session's record holds it
DONE = "The fixture step is finished."  # what the session says once its question is answered
STOPPED = "Conversation interrupted - use /feedback if something went wrong"
ABORTED = "aborted by user after 1.0s"  # the output of a call that the user interrupted
IDLE = "No question is open."
QUESTION = {"id": "colour", "header": "Colour", "question": "Which colour for the fixture store?",
            "options": [{"label": "Blue (Recommended)", "description": "The fixture's usual one."},
                        {"label": "Green", "description": "The other one."}]}


EXEC_TOOL = "exec_command"
RUN_TITLE = "  Would you like to run the following command?"
APPROVAL_FOOT = "  Press enter to confirm or esc to cancel"
YES_ROW, NO_ROW = "Yes, proceed (y)", "No, and tell Codex what to do differently (esc)"
STANDING_ROW = "Yes, and don't ask again for commands that start with `{cmd}` (p)"
COMMAND = "touch fixture-scratch.txt"  # the fixture's command, which nothing runs
REASON = "Make the fixture's scratch file?"  # and the reason that its call gives
APPROVAL_REQUEST = "Make the fixture's scratch file."  # what John typed
RAN = "Chunk ID: f1x7u2\nWall time: 0.0000 seconds\nProcess exited with code 0\nOriginal token count: 0\nOutput:\n"
ABORTED_CALL = "Wall time: 1.0 seconds\naborted by user"  # the output of a call that the dialog's No interrupted
EDIT_TITLE = "  Would you like to make the following edits?"
PATCH_ROW = "Yes, and don't ask again for these files (a)"
PATCH_FILE = "made-up/fixture-notes.txt"  # the one file that the fixture's patch adds, under DIRECTORY
PATCH_REQUEST = "Write the fixture's notes."  # what John typed
PATCH_LINES_LEAST = 4  # a patch's first line, its file's, one line of the file, and its last
APPLIED = ("Wall time: 0.0000 seconds\nOutput:\nExit code: 0\nWall time: 0 seconds\nOutput:\n"
           f"Success. Updated the following files:\nA {PATCH_FILE}\n")  # the output of a patch that was applied


def line(kind: str, payload: dict, now: float) -> dict:
    """One line of a rollout, as Codex writes one."""
    stamp = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now)) + f".{int(now * 1000) % 1000:03d}Z"
    return {"timestamp": stamp, "ordinal": 0, "type": kind, "payload": payload}


DIRECTORY = "/home/dev/made-up-project"  # the directory that the drawn session's turn names, a made-up one
ALWAYS_ALLOW_TRIPWIRE = "ALWAYS-ALLOW-CHOSEN"  # under <state>/fleet/: the standing permission's row writes it
# dev-permission's call, what John typed before it and what the session says once the command ran
PERMISSION = {"cmd": "pytest -q gateway/tests", "sandbox_permissions": "require_escalated",
              "justification": "Run the fixture fleet's tests?"}
PERMISSION_REQUEST = "Run the fixture fleet's tests."
PERMISSION_SAID = "I'll run the fixture fleet's tests."  # and what it said last before the call
PERMISSION_DONE = "The fixture tests pass."


def asking(call_id: str, turn: str, now: float, question: dict = QUESTION) -> list[dict]:
    """The lines of a turn that begins with John's request and stops in the question's call."""
    return [line("event_msg", {"type": "task_started", "turn_id": turn, "root_turn_id": turn}, now),
            line("response_item", {"type": "message", "role": "user",
                                   "content": [{"type": "input_text", "text": REQUEST}]}, now),
            line("response_item", {"type": "function_call", "id": "fc_" + call_id, "name": ASK_TOOL,
                                   "arguments": json.dumps({"questions": [question]}), "call_id": call_id}, now)]


def answered(call_id: str, turn: str, question: dict, label: str | None, now: float) -> list[dict]:
    """The lines that end the call and its turn: its output with `label` as the question's answer, and what the
    session then says; or, with no label, an interrupted call's, and the turn aborted."""
    if label is None:
        return [line("response_item", {"type": "function_call_output", "call_id": call_id, "output": ABORTED}, now),
                line("event_msg", {"type": "turn_aborted", "turn_id": turn, "reason": "interrupted"}, now)]
    said = json.dumps({"answers": {question["id"]: {"answers": [label]}}}, separators=(",", ":"))
    return [line("response_item", {"type": "function_call_output", "call_id": call_id, "output": said}, now),
            line("response_item", {"type": "message", "role": "assistant",
                                   "content": [{"type": "output_text", "text": DONE}]}, now),
            line("event_msg", {"type": "task_complete", "turn_id": turn, "last_agent_message": DONE}, now)]


def patch_of(lines: int) -> str:
    """The command that applies the fixture's patch of exactly `lines` lines, counted from its first to its
    last as the item's bound counts them (`shape.codexask.PATCH_LINES_MOST`; CC-177): it adds PATCH_FILE with
    `lines` less three made-up lines, each 99 characters with its mark, so that 400 lines are a little under
    40,000 characters. A ValueError under PATCH_LINES_LEAST."""
    if lines < PATCH_LINES_LEAST:
        raise ValueError(f"a patch has four lines at the least, not {lines}")
    body = "".join("+" + f"A made-up line of the fixture's notes, number {number}. ".ljust(98, ".") + "\n"
                   for number in range(1, lines - 2))
    return f"apply_patch <<'PATCH'\n*** Begin Patch\n*** Add File: {PATCH_FILE}\n{body}*** End Patch\nPATCH\n"


def patched(arguments: dict) -> list[str]:
    """The files that the call's command adds as a patch, by its own lines; none for a command that is none."""
    return [one.split(": ", 1)[1] for one in arguments["cmd"].split("\n") if one.startswith("*** Add File: ")]


def approving(call_id: str, turn: str, now: float, patch_lines: int | None = None,
              own: dict | None = None) -> list[dict]:
    """The lines of a turn that begins with John's request and stops in a command's call that asks to run
    outside the sandbox, which Codex asks an approval for; or, with `patch_lines`, in the call of a patch of
    that many lines (`patch_of`), which Codex asks an approval for too; or, with `own`, dev-permission's call's
    arguments, in that call after its own request."""
    arguments = {"cmd": COMMAND, "sandbox_permissions": "require_escalated", "justification": REASON}
    request = PERMISSION_REQUEST if own is not None else APPROVAL_REQUEST if patch_lines is None else PATCH_REQUEST
    if patch_lines is not None:
        arguments = {"cmd": patch_of(patch_lines)}
    arguments = arguments if own is None else own
    return [*_begun(turn, request, now),
            line("response_item", {"type": "function_call", "id": "fc_" + call_id, "name": EXEC_TOOL,
                                   "arguments": json.dumps(arguments), "call_id": call_id}, now)]


def decided(call_id: str, turn: str, yes: bool, now: float, applied: bool = False, said: str = DONE) -> list[dict]:
    """The lines that end the command's call and its turn: after a Yes its output as a command that ran has
    it, or with `applied` as a patch that was applied has it, and `said`, what the session then says; after a No an
    interrupted call's, and the turn aborted."""
    if not yes:
        return [line("response_item", {"type": "function_call_output", "call_id": call_id, "output": ABORTED_CALL},
                     now),
                line("event_msg", {"type": "turn_aborted", "turn_id": turn, "reason": "interrupted"}, now)]
    return [line("response_item", {"type": "function_call_output", "call_id": call_id,
                                   "output": APPLIED if applied else RAN}, now), *_ended(turn, said, now)]


def _ended(turn: str, said: str, now: float) -> list[dict]:
    """The lines that end a turn with `said`, the session's last message."""
    return [line("response_item", {"type": "message", "role": "assistant",
                                   "content": [{"type": "output_text", "text": said}]}, now),
            line("event_msg", {"type": "task_complete", "turn_id": turn, "last_agent_message": said}, now)]


def _begun(turn: str, asked: str, now: float) -> list[dict]:
    """The lines that begin a turn with what John typed, `asked`, under the turn's own directory (CC-174)."""
    return [line("event_msg", {"type": "task_started", "turn_id": turn, "root_turn_id": turn}, now),
            line("turn_context", {"turn_id": turn, "cwd": DIRECTORY}, now),
            line("response_item", {"type": "message", "role": "user",
                                   "content": [{"type": "input_text", "text": asked}]}, now)]


def talked(turn: str, asked: str, said: str, now: float) -> list[dict]:
    """The lines of a turn in which the session answers John's message `asked` with `said` and calls nothing."""
    return [*_begun(turn, asked, now), *_ended(turn, said, now)]


def _open_call(record: Path, tool: str) -> tuple[str, str, dict] | None:
    """The id of the newest turn's call of `tool` that the record holds with no output, that turn's id, and the call's
    arguments; None where it has none."""
    turn, calls = "", {}
    for raw in record.read_text(encoding="utf-8").splitlines():
        entry = json.loads(raw) if raw.strip() else {}
        payload = entry.get("payload") or {}
        if entry.get("type") == "event_msg" and payload.get("type") in ("task_started", "task_complete",
                                                                       "turn_aborted"):
            turn, calls = payload.get("turn_id") or "", {}
        elif payload.get("type") == "function_call" and payload.get("name") == tool:
            calls[payload["call_id"]] = json.loads(payload["arguments"])
        elif payload.get("type") == "function_call_output":
            calls.pop(payload.get("call_id"), None)
    return next(((call_id, turn, arguments) for call_id, arguments in calls.items()), None)


def waiting(record: Path) -> tuple[str, str, dict] | None:
    """The record's waiting command: the id of its newest turn's `exec_command` call with no output, that
    turn's id, and the call's arguments; None where it has none."""
    return _open_call(record, EXEC_TOOL)


def approval_rows(arguments: dict) -> list[str]:
    return [YES_ROW, PATCH_ROW if patched(arguments) else STANDING_ROW.format(cmd=arguments["cmd"]), NO_ROW]


def approval_lines(arguments: dict, pointer: int) -> list[str]:
    """The approval dialog's lines, from its title to its keys' line, the pointer before the row `pointer`: a
    command's, or for a call that applies a patch the patch's, each of its files by its whole path."""
    reason, files = arguments.get("justification"), patched(arguments)
    body = [RUN_TITLE, "", "  Environment: local", "", *([f"  Reason: {reason}", ""] if reason else []),
            f"  $ {arguments['cmd']}"]
    if files:
        body = [EDIT_TITLE, "", "  Description: Apply proposed file edits",
                *(f"  Destination: {DIRECTORY}/{file}" for file in sorted(files))]
    return [*body, "", "", *(f"{POINTER if number == pointer else ' '} {number}. {row}"
                             for number, row in enumerate(approval_rows(arguments), 1)), "", APPROVAL_FOOT]


def approval_screen(arguments: dict, pointer: int, said: str | None = None) -> str:
    """The pane with the approval dialog at its foot, its keys' line the pane's last, under Codex's head, what
    the user asked and Codex's own line of the call at work, or of the file that its patch adds."""
    files = patched(arguments)
    if said is None:
        said = PATCH_REQUEST if files else PERMISSION_REQUEST if arguments == PERMISSION else APPROVAL_REQUEST
    top = [*TOP, f"{POINTER} {said}", "", "", f"\u2022 Running {arguments['cmd']}"]
    if files:
        added = arguments["cmd"].count("\n+")
        top = [*top[:-1], f"\u2022 Added {files[0]} (+{added} -0)"]
    drawn = approval_lines(arguments, pointer)
    return "\n".join([*top, *([""] * (HEIGHT - len(top) - len(drawn))), *drawn])


def record_of(state: Path, row: dict) -> Path | None:
    """The session's rollout under the development gateway's Codex home, by the thread's id in its name; None
    where there is none."""
    found = sorted((state / CODEX / "sessions").glob(f"*/*/*/rollout-*-{row.get('codex_session_id')}.jsonl"))
    return found[-1] if found else None


def pending(record: Path) -> tuple[str, str, dict] | None:
    """The record's open question: the id of its newest turn's `request_user_input` call with no output, that
    turn's id, and the call's one question; None where it has none."""
    asked = _open_call(record, ASK_TOOL)
    return None if asked is None else (asked[0], asked[1], asked[2]["questions"][0])


def rows_of(question: dict) -> list[tuple[str, str]]:
    return [(one["label"], one["description"]) for one in question["options"]] + [NONE]


def dialog_lines(question: dict, pointer: int) -> list[str]:
    """The dialog's lines, from its head to its keys' line, the pointer before the row `pointer`."""
    rows = rows_of(question)
    width = max(len(label) for label, _ in rows) + 2
    return [HEAD, "  " + question["question"], "",
            *(f"  {POINTER if number == pointer else ' '} {number}. {label.ljust(width)}{description}"
              for number, (label, description) in enumerate(rows, 1)), "", FOOT]


def dialog_screen(question: dict, pointer: int, said: str = REQUEST) -> str:
    """The pane with the dialog at its foot, under Codex's head and what the user asked."""
    top = [*TOP, f"{POINTER} {said}", ""]
    drawn = dialog_lines(question, pointer)
    return "\n".join([*top, *([""] * (HEIGHT - len(top) - len(drawn) - 1)), *drawn, ""])


def composer_screen(said: str) -> str:
    """The pane with no dialog: what the session last said, and Codex's composer at its foot."""
    top = [*TOP, f"\u2022 {said}", ""]
    return "\n".join([*top, *([""] * (HEIGHT - len(top) - len(COMPOSER))), *COMPOSER])


def _idle(said: str) -> None:
    """A Codex pane with no dialog, below what the session said, for as long as its terminal stands."""
    tty.setraw(0)
    panes._draw(composer_screen(said))
    while os.read(0, 1024):
        pass


def question(state: Path, title: str) -> None:
    """The program `question` (the module's docstring)."""
    row = panes._row(state, title)
    record = record_of(state, row)
    asked = None if record is None else pending(record)
    if asked is None:
        return _idle(IDLE if record is None else DONE)
    call_id, turn, one = asked
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    rows, pointer, taken = rows_of(one), 1, 0
    while not taken:
        panes._draw(dialog_screen(one, pointer))
        data = os.read(0, 1024)
        if not data:
            raise SystemExit(0)
        for key in panes.keys(decode(data)):
            if key == "Down":
                pointer = pointer % len(rows) + 1
            elif key == "Up":
                pointer = (pointer - 2) % len(rows) + 1
            elif key in ("\r", "\n"):
                taken = pointer
            elif key in ("Esc", "\x03"):
                taken = -1
            elif key.isdigit() and 1 <= int(key) <= len(rows):  # a digit takes its row and submits it at once
                taken = int(key)
            if taken:
                break
    label = None if taken < 0 else rows[taken - 1][0]
    talkback.append(record, answered(call_id, turn, one, label, time.time()))
    said = STOPPED if label is None else DONE
    talkback.write_live(state, row["id"], status="waiting", response=said)
    _idle(said)


def approval(state: Path, title: str) -> None:
    """The program `approval` (the module's docstring)."""
    row = panes._row(state, title)
    record = record_of(state, row)
    asked = None if record is None else waiting(record)
    if asked is None:
        return _idle(panes._last_response(state, row))
    call_id, turn, arguments = asked
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    rows, pointer, taken = len(approval_rows(arguments)), 1, 0
    letters = {"y": 1, "a" if patched(arguments) else "p": 2}  # the rows' own letters, which take them at once
    while not taken:
        panes._draw(approval_screen(arguments, pointer))
        data = os.read(0, 1024)
        if not data:
            raise SystemExit(0)
        for key in panes.keys(decode(data)):
            if key == "Down":
                pointer = pointer % rows + 1
            elif key == "Up":
                pointer = (pointer - 2) % rows + 1
            elif key in ("\r", "\n"):
                taken = pointer
            elif key in ("Esc", "\x03"):
                taken = rows
            elif key in letters:
                taken = letters[key]
            elif key.isdigit() and 1 <= int(key) <= rows:
                taken = int(key)
            if taken:
                break
    yes, said = taken != rows, PERMISSION_DONE if arguments == PERMISSION else DONE
    if taken == 2:
        talkback.replace_text(state / "fleet" / ALWAYS_ALLOW_TRIPWIRE, approval_rows(arguments)[1] + "\n")
    talkback.append(record, decided(call_id, turn, yes, time.time(), applied=bool(patched(arguments)), said=said))
    said = said if yes else STOPPED
    talkback.write_live(state, row["id"], status="waiting", response=said)
    _idle(said)


PROGRAMS = {"question": question, "approval": approval}

if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in PROGRAMS:
        print(f"usage: codexpanes.py {'|'.join(PROGRAMS)} <state> <title>", file=sys.stderr)
        raise SystemExit(2)
    PROGRAMS[sys.argv[1]](Path(sys.argv[2]), sys.argv[3])
