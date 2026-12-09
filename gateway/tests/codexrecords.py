"""A Codex session's record as Codex CLI 0.172.0 writes one, for the tests that read it: the lines of a rollout,
made as the real ones of `fixtures/codex_question.json` are, and the captured lines themselves. Every word is made
up."""
import json
from pathlib import Path

from agent_inbox.readers.codexnative import ASK_TOOL

FIX = json.loads((Path(__file__).parent / "fixtures" / "codex_question.json").read_text())
APPROVALS = json.loads((Path(__file__).parent / "fixtures" / "codex_approval.json").read_text())
CODEX_ID = "01a24d2a-d2c7-7c53-80f6-25cd3bcae696"  # a Codex thread's id: the end of its rollout's name
OTHER_ID = "01a24d2b-098e-73d1-bf8b-151b98462eff"
NAME = f"rollout-2026-12-06T13-03-02-{CODEX_ID}.jsonl"
AT = "2026-12-06T21:03:02.364Z"
COLOUR = {"id": "colour", "header": "Colour", "question": "Which colour for the made-up fixture?",
          "options": [{"label": "Blue (Recommended)", "description": "The made-up blue one."},
                      {"label": "Green", "description": "The made-up green one."}]}
SIZE = {"id": "size", "header": "Size", "question": "Which size for the made-up fixture?",
        "options": [{"label": "Small", "description": "The small one."},
                    {"label": "Large", "description": "The large one."}]}


def captured(name: str) -> list[bytes]:
    """The lines of the captured record `name`, as bytes."""
    return [line.encode() for line in FIX["records"][name]]


def screen_of(name: str) -> list[str]:
    """A captured look, as `executors.native.Terminal.look` gives one: its flags' line, then the pane's lines."""
    shot = FIX["screens"][name]
    mode, dead = shot["flags"].split()[:2]
    return [f"{mode} {dead} %7", *shot["lines"]]


def approval_lines(name: str) -> list[str]:
    """The pane's lines of the captured look `name` at an approval dialog."""
    return list(APPROVALS["screens"][name]["lines"])


def approval_record(name: str) -> list[bytes]:
    """The lines of the captured record `name` of a session that asks an approval, as bytes."""
    return [line.encode() for line in APPROVALS["records"][name]]


def line(kind: str, payload: dict, at: str = AT) -> bytes:
    return json.dumps({"timestamp": at, "ordinal": 0, "type": kind, "payload": payload},
                      separators=(",", ":")).encode()


def meta(codex_id: str = CODEX_ID) -> bytes:
    return line("session_meta", {"id": codex_id, "session_id": codex_id, "cwd": "/home/dev/scratch/work",
                                 "originator": "codex-tui", "cli_version": "0.172.0", "source": "cli"})


def started(turn: str = "turn-1") -> bytes:
    return line("event_msg", {"type": "task_started", "turn_id": turn, "root_turn_id": turn})


def context(cwd: str = "/home/dev/scratch/work", turn: str = "turn-1") -> bytes:
    """The line in which a turn names its directory (CC-174), as the captures of 2026-12-08 have one."""
    return line("turn_context", {"turn_id": turn, "root_turn_id": turn, "cwd": cwd, "approval_policy": "on-request"})


def complete(turn: str = "turn-1") -> bytes:
    return line("event_msg", {"type": "task_complete", "turn_id": turn, "last_agent_message": "Done."})


def aborted(turn: str = "turn-1") -> bytes:
    return line("event_msg", {"type": "turn_aborted", "turn_id": turn, "reason": "interrupted"})


def call(call_id: str = "call_a", name: str = "exec_command", at: str = AT, **arguments) -> bytes:
    return line("response_item", {"type": "function_call", "id": "fc_" + call_id, "name": name,
                                  "arguments": json.dumps(arguments or {"cmd": "ls"}), "call_id": call_id}, at)


def ask(call_id: str = "call_q", *questions: dict, at: str = AT) -> bytes:
    return call(call_id, ASK_TOOL, at, questions=list(questions) or [COLOUR])


def custom(call_id: str = "call_c", name: str = "exec", text: str = "run()") -> bytes:
    return line("response_item", {"type": "custom_tool_call", "id": "ctc_" + call_id, "name": name, "input": text,
                                  "call_id": call_id, "status": "completed"})


def output(call_id: str = "call_a", text: str = "Process exited with code 0\n") -> bytes:
    return line("response_item", {"type": "function_call_output", "id": "fco_" + call_id, "call_id": call_id,
                                  "output": text})


def custom_output(call_id: str = "call_c") -> bytes:
    return line("response_item", {"type": "custom_tool_call_output", "id": "ctco_" + call_id, "call_id": call_id,
                                  "output": [{"type": "input_text", "text": "ok"}]})


def chosen(call_id: str = "call_q", **answers: str) -> bytes:
    """The result of a `request_user_input` call that the dialog answered, as the capture has one."""
    return output(call_id, json.dumps({"answers": {key: {"answers": [label]} for key, label in answers.items()}},
                                      separators=(",", ":")))


def other(kind: str = "token_usage_record", size: int = 0) -> bytes:
    """A line of the program's own, `size` bytes of padding in it."""
    return line(kind, {"usage": {"total_tokens": 15}, "pad": "x" * size})


def write(root: Path, *lines: bytes, name: str = NAME, day: str = "2026/12/06") -> Path:
    """Write the rollout `name` under the Codex home `root`, in its day's directory, and return its path."""
    path = root / "sessions" / day / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"".join(one + b"\n" for one in lines))
    return path
