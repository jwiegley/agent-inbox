"""The fixture fleet's pane program for dev-codex (`codexfleet`; the contracts' C8.27): a Codex session stopped in
the dialog of its `request_user_input` call, as `python3 -u codexpanes.py question <state> <title>`, and the screens
that it draws. As a script it uses the standard library alone, and `panes` and `talkback` from its own directory.

The dialog is drawn as Codex CLI 0.172.0 was captured drawing it (`tests/fixtures/codex_question.json`, to which
the tests hold this drawing line for line), and moved as the real one was seen to move: Down and Up move the
pointer one row and go round both ways, over the client's own last row too; Enter takes the pointed row, and so
does that row's digit, at once; Escape interrupts the turn. Every other key does nothing. What is then written to
the session's record is what the real one writes: the call's output, as the dialog's own result has it or as an
interrupted call's, and the turn's end. The words that the gateway's own reader holds the dialog to are those of
`executors.codexbox`, which this script cannot import; `tests.test_devfleet_codex` holds the two equal.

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


def line(kind: str, payload: dict, now: float) -> dict:
    """One line of a rollout, as Codex writes one."""
    stamp = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now)) + f".{int(now * 1000) % 1000:03d}Z"
    return {"timestamp": stamp, "ordinal": 0, "type": kind, "payload": payload}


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


def record_of(state: Path, row: dict) -> Path | None:
    """The session's rollout under the development gateway's Codex home, by the thread's id in its name; None
    where there is none."""
    found = sorted((state / CODEX / "sessions").glob(f"*/*/*/rollout-*-{row.get('codex_session_id')}.jsonl"))
    return found[-1] if found else None


def pending(record: Path) -> tuple[str, str, dict] | None:
    """The record's open question: the id of its newest turn's `request_user_input` call with no output, that
    turn's id, and the call's one question; None where it has none."""
    turn, calls = "", {}
    for raw in record.read_text(encoding="utf-8").splitlines():
        entry = json.loads(raw) if raw.strip() else {}
        payload = entry.get("payload") or {}
        if entry.get("type") == "event_msg" and payload.get("type") in ("task_started", "task_complete",
                                                                       "turn_aborted"):
            turn, calls = payload.get("turn_id") or "", {}
        elif payload.get("type") == "function_call" and payload.get("name") == ASK_TOOL:
            calls[payload["call_id"]] = json.loads(payload["arguments"])["questions"][0]
        elif payload.get("type") == "function_call_output":
            calls.pop(payload.get("call_id"), None)
    return next(((call_id, turn, question) for call_id, question in calls.items()), None)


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


PROGRAMS = {"question": question}

if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in PROGRAMS:
        print(f"usage: codexpanes.py {'|'.join(PROGRAMS)} <state> <title>", file=sys.stderr)
        raise SystemExit(2)
    PROGRAMS[sys.argv[1]](Path(sys.argv[2]), sys.argv[3])
