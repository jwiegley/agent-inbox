"""What a session last said, by its own record: the `question` read of a session that declared a question (contracts
C8.12; `declared`), made by the reader that a send's reply is read by (`executors.conductor._record_read`), and until
CC-276 by the approved copy of the director's transcript reader."""
import json
from typing import TYPE_CHECKING

from agent_inbox.executors.conductor import _CLAUDE_ENDED, _record_read, _said, AT_PROMPT
from agent_inbox.executors.native import read_now
from agent_inbox.readers import codexnative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.goalstate import EVENT
from agent_inbox.readers.scanstate import HERA

if TYPE_CHECKING:
    from agent_inbox.context import Context

PENDING, NOTHING = {"outcome": "pending"}, {"outcome": "nothing"}


async def last_said(ctx: "Context", session: Session) -> dict:
    """The session's record read now: `{"outcome": "completed", "message_id", "body"}`, its last response, complete,
    `body` every text of it as written; `pending` where it is at work, or a question of its own is open; and
    `nothing`, which proves nothing, for a record that could not be read or that ends in neither."""
    if session.tool == codexnative.TOOL:
        read = await read_now(ctx, session, None) if session.host == HERA else None
    else:
        read = await _record_read(ctx, session)
    if read is None:
        return dict(NOTHING)
    reading, lines = read
    if reading.state == "pending" and not isinstance(reading.asked, AT_PROMPT):
        return dict(PENDING)
    return said_by(lines, session.tool)


def said_by(lines: list, tool: str | None) -> dict:
    """`last_said`, of the record's `lines`: a line that is none of a prompt, a tool's result, a goal's own step, the
    agent's message or a Codex turn's bound says nothing."""
    outcome: dict = NOTHING
    for line in lines:
        try:
            entry = json.loads(line)
        except (ValueError, RecursionError):
            continue
        if not isinstance(entry, dict):
            continue
        if tool == codexnative.TOOL:
            outcome = _codex_bound(entry) or outcome
            continue
        if tool == "pi" and entry.get("customType") == EVENT:
            outcome = PENDING
            continue
        message = entry.get("message")
        if not isinstance(message, dict) or entry.get("type") != ("message" if tool == "pi" else message.get("role")) \
                or entry.get("isSidechain") is True or entry.get("isMeta") is True:
            continue
        if message.get("role") != "assistant":
            outcome = PENDING
            continue
        name = entry.get("id") if tool == "pi" else message.get("id")
        same = name is not None and outcome.get("message_id") == name  # a Claude message's blocks are a line each
        body = (outcome["body"] if same else "") + _said(message.get("content"))
        stopped = message.get("stopReason" if tool == "pi" else "stop_reason")
        ended = isinstance(stopped, str) and (stopped != "toolUse" if tool == "pi" else stopped in _CLAUDE_ENDED)
        outcome = {"outcome": "completed" if ended else "pending", "message_id": name, "body": body}
    return dict(outcome) if outcome["outcome"] == "completed" and isinstance(outcome["message_id"], str) else (
        {"outcome": "nothing" if outcome["outcome"] == "completed" else outcome["outcome"]})


def _codex_bound(entry: dict) -> dict | None:
    """What a bound of a Codex session's turn says: its last message, where the turn is complete."""
    payload = entry.get("payload")
    bound = payload.get("type") if entry.get("type") == "event_msg" and isinstance(payload, dict) else None
    if bound == "task_started":
        return PENDING
    if bound != "task_complete":
        return NOTHING if bound == "turn_aborted" else None
    return {"outcome": "completed", "message_id": payload.get("turn_id"),
            "body": payload.get("last_agent_message") or ""}
