"""`executors.lastsaid`: what a session's own record says that it last said, by which a declared question is judged
(C8.12), for each of the three programs."""
import json

import pytest

from agent_inbox.executors.lastsaid import last_said, said_by
from tests.helpers import run
from tests.test_claudenative import asst, prompt, text as said_block
from tests.test_own_way import pi_ctx


def lines(*entries):
    return [json.dumps(entry) for entry in entries]


def claude(role, *blocks, id=None, stop=None, **more):
    return {"type": role, "message": {"role": role, "id": id, "stop_reason": stop, "content": list(blocks)}, **more}


def pi(role, text, id, stop=None):
    return {"type": "message", "id": id, "message": {"role": role, "stopReason": stop,
                                                     "content": [{"type": "text", "text": text}]}}


def codex(kind, **more):
    return {"type": "event_msg", "payload": {"type": kind, **more}}


def text(words):
    return {"type": "text", "text": words}


PROMPT = claude("user", text("Go."))
CALL = {"type": "tool_use", "id": "t1", "name": "Bash", "input": {}}
PENDING, NOTHING = {"outcome": "pending"}, {"outcome": "nothing"}


@pytest.mark.parametrize("tool, record, says", [
    ("claude", [PROMPT, claude("assistant", text("Which way?"), id="m1", stop="end_turn")],
     {"outcome": "completed", "message_id": "m1", "body": "Which way?"}),
    ("claude", [PROMPT, claude("assistant", text("The plan. "), id="m1"),        # one message, a line for each block
                claude("assistant", text("Which way?"), id="m1", stop="end_turn")],
     {"outcome": "completed", "message_id": "m1", "body": "The plan. Which way?"}),
    ("claude", [claude("assistant", text("Done."), id="m1", stop="end_turn"),
                claude("assistant", text("Another's."), id="m2", stop="end_turn", isSidechain=True)],
     {"outcome": "completed", "message_id": "m1", "body": "Done."}),
    ("claude", [claude("assistant", text("Done."), id="m1", stop="end_turn"), PROMPT], PENDING),
    ("claude", [PROMPT, claude("assistant", CALL, id="m1", stop="tool_use")], PENDING),
    ("claude", [claude("assistant", text("No name."), stop="end_turn")], NOTHING),
    ("pi", [pi("user", "Go.", "a"), pi("assistant", "Which way?", "b", "stop")],
     {"outcome": "completed", "message_id": "b", "body": "Which way?"}),
    ("pi", [pi("assistant", "Looking.", "b", "toolUse")], PENDING),
    ("codex", [codex("task_started"), codex("task_complete", turn_id="u1", last_agent_message="Which way?")],
     {"outcome": "completed", "message_id": "u1", "body": "Which way?"}),
    ("codex", [codex("task_complete", turn_id="u1", last_agent_message="Done."), codex("task_started")], PENDING),
    ("codex", [codex("task_started"), codex("turn_aborted")], NOTHING),
    ("claude", [], NOTHING), ("codex", [], NOTHING)])
def test_what_a_record_says_that_its_session_last_said(tool, record, says):
    assert said_by(["not json", "[]", *lines(*record)], tool) == says


@pytest.mark.parametrize("tool", ["claude", "pi"])
def test_the_sessions_own_record_is_what_is_read(tmp_path, tool):
    ctx, session, record = pi_ctx(tmp_path, tool=tool)
    assert run(last_said(ctx, session))["outcome"] == "completed"
    if tool == "claude":
        record(prompt(), asst(said_block("Which way?"), "msg_2", stop="end_turn"))
        assert run(last_said(ctx, session)) == {"outcome": "completed", "message_id": "msg_2", "body": "Which way?"}
        record(prompt())
        assert run(last_said(ctx, session)) == PENDING


def test_a_record_that_cannot_be_read_proves_nothing(tmp_path):
    ctx, session, _ = pi_ctx(tmp_path, tool="claude")
    ctx.pinative.claude_roots = ()
    assert run(last_said(ctx, session)) == NOTHING
