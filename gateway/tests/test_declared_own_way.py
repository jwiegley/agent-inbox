"""A declared poll with no router copy (John's J111 of 2026-12-02: "Gateway answers those too"; the contracts' C8.12,
C8.17, CC-115). Until then a declared question was taken in only by the approved copy's transcript reader, so with
none approved, as in production, none ever arrived, and its label was typed through the copy alone. The gateway now
reads the session's last response from the session's own record, judges the declaration and finds it standing by
that, and types the label by its own way."""
import dataclasses
import json

import pytest

from agent_inbox.clock import ts
from agent_inbox.executors.conductor import last_response_of
from agent_inbox.redelivery import DELAYS_S
from agent_inbox.routercopy import COPY_KEY
from agent_inbox.sources import Output
from agent_inbox.store import get_item, txn
from tests.helpers import ARES, CTX_NOW, declare, fake_runner, open_ids, run
from tests.test_claudenative import CLAUDE_ID, asst, prompt
from tests.test_claudenative import text as said_block
from tests.test_claudenative import write as write_transcript
from tests.test_conductor_route import NOT_FOUND, failed
from tests.test_declared_accept import ARGV, BODY, question_calls, scene, tick_at, verdict, verdict_of, waits
from tests.test_declared_answer import SEND_ARGV, SENT, answer, declared_poll, now_item, receipt, sends
from tests.test_own_way import Readings
from tests.test_pinative import assistant as pi_assistant
from tests.test_pinative import user as pi_user
from tests.test_redelivery import turn

TOOL = {"type": "tool_use", "id": "toolu_a", "name": "Bash", "input": {"command": "ls"}}


def encoded(*entries):
    return [json.dumps(one).encode() for one in entries]


def test_a_claude_transcripts_last_response_is_read_as_a_question_read_gives_it():
    said = asst(said_block("First part. "), "msg_7", at="2026-11-07T22:20:14.000Z", requestId="req_7")
    more = asst(said_block("Push the fix now?"), "msg_7", at="2026-11-07T22:20:15.000Z", requestId="req_7",
                stop="end_turn")
    done = last_response_of(encoded(prompt("Go on."), said, more), "claude")
    assert done == {"outcome": "completed", "request_id": "req_7", "message_id": "msg_7",
                    "body": "First part. Push the fix now?", "timestamp": "2026-11-07T22:20:15.000Z"}
    earlier = encoded(prompt("Before."), asst(said_block("Earlier."), "msg_1", stop="end_turn"))
    assert last_response_of(earlier + encoded(prompt("Go on."), said, more), "claude") == done   # the same two ids
    assert last_response_of(encoded(said, more), "claude") == done           # its prompt no longer among the lines read
    assert last_response_of(encoded(prompt("Go on."), said), "claude") == {"outcome": "held", "reason": "unsaid"}
    working = encoded(prompt("Go on."), said, asst(TOOL, "msg_7", stop="tool_use"))
    assert last_response_of(working, "claude") == {"outcome": "pending"}     # a tool asked for
    assert last_response_of(encoded(prompt("Go on."), said, more, prompt("And then?")), "claude") == {
        "outcome": "pending"}                                                # a turn begun, nothing said of it yet
    assert last_response_of(encoded({**more, "isSidechain": True}), "claude") == {"outcome": "held", "reason": "unsaid"}
    assert last_response_of([b"not json", b"[]"], "claude") == {"outcome": "held", "reason": "unsaid"}
    unnamed = {key: value for key, value in more.items() if key != "requestId"}
    assert last_response_of(encoded(unnamed), "claude")["request_id"] == "msg_7"   # no request named: the message's own


def test_a_pi_files_last_response_is_read_the_same_way():
    asked = pi_user("Go on.")
    said = {**pi_assistant(stop="stop", at="2026-11-07T22:20:15.000Z"), "id": "a1b2c3d4", "parentId": "0f0e0d0c"}
    assert last_response_of(encoded(asked, said), "pi") == {
        "outcome": "completed", "request_id": "0f0e0d0c", "message_id": "a1b2c3d4", "body": "Let me ask.",
        "timestamp": "2026-11-07T22:20:15.000Z"}
    assert last_response_of(encoded(asked, pi_assistant(stop="toolUse")), "pi") == {"outcome": "pending"}
    assert last_response_of(encoded(asked), "pi") == {"outcome": "pending"}


def own_record(tmp_path, ctx, sources, *entries):
    """ARES given a Claude transcript that the gateway reads, holding `entries`, in the catalog and in the tick's
    sessions; no copy gives its identity, and `session output` gives its pane's last line with no time, as
    agent-deck answers for a session that runs under another Claude configuration than the gateway's.
    `record(*entries)` writes the transcript again."""
    record = lambda *lines: write_transcript(tmp_path / "claude", list(lines))
    listed = dataclasses.replace(sources.sessions[ARES], tool="claude", claude_session_id=CLAUDE_ID,
                                 transcript_path=str(record(*entries)))
    sources.sessions[ARES] = listed
    if ctx.catalog is not None:
        ctx.catalog._local[ARES] = listed
    ctx.pinative = Readings(claude_roots=(tmp_path / "claude",))
    sources.identities[ARES] = None
    sources.outputs[ARES] = Output("read", "a line of the pane", None, None)
    return record


def asking(at, mid="msg_7", request="req_7"):
    return asst(said_block(BODY), mid, at=ts(at), requestId=request, stop="end_turn")


def test_a_declared_question_is_taken_in_by_the_sessions_own_record_with_no_copy(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, fleet=True)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    record = own_record(tmp_path, ctx, sources, prompt("Go on."), asst(TOOL, "msg_6", stop="tool_use"))
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) is None and waits(spool, made)           # its turn still runs: nothing decided
    record(prompt("Go on."), asking(CTX_NOW + 12))
    tick_at(ctx, engine, sources, CTX_NOW + 16)                              # past the read's pace
    item = get_item(ctx.db, "ask:" + made["id"])
    assert verdict(ctx, made["id"]) == ("item", None) and (item["state"], item["stream"]) == ("open", "blocking")
    assert [option["enabled"] for option in item["options"]] == [True] * len(item["options"])   # and it can be answered
    kept = json.loads(verdict_of(ctx, made["id"])["response"])
    assert (kept["timestamp"], kept["request_id"], kept["message_id"]) == (CTX_NOW + 12, "req_7", "msg_7")
    assert question_calls(sources) == 0                                      # nothing of the copy's was read


def test_it_stands_by_the_same_record_and_leaves_when_the_session_moves_on(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, fleet=True)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    record = own_record(tmp_path, ctx, sources, prompt("Go on."), asking(CTX_NOW + 4))
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    item_id = "ask:" + made["id"]
    for later in (20, 40):                                                   # read again, each time past the pace
        tick_at(ctx, engine, sources, CTX_NOW + later)
        assert open_ids(ctx) == [item_id]
    record(prompt("Go on."), asking(CTX_NOW + 4), prompt("Never mind."),
           asst(said_block("Dropped."), "msg_8", at=ts(CTX_NOW + 50), requestId="req_8", stop="end_turn"))
    tick_at(ctx, engine, sources, CTX_NOW + 60)
    assert open_ids(ctx) == [] and get_item(ctx.db, item_id)["state"] != "open"   # another response is its last


def no_copy(ctx):
    """No copy approved, and a runner that answers agent-deck alone: its send, and its `session output` of ARES."""
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    output = {"success": True, "session_id": ARES, "role": "assistant", "content": "Earlier words.",
              "timestamp": "2026-11-07T22:00:00.000Z", "tool": "claude"}

    def runner(sent=SENT):
        ctx.run = fake_runner({("session", "send"): sent, ("session", "output"): output}, ctx.calls)
    runner()
    return runner


@pytest.mark.parametrize("how", ["none", "paused"])
def test_the_label_is_typed_by_the_gateways_own_way_with_no_copy(tmp_path, how):
    ctx, made, item = declared_poll(tmp_path)
    no_copy(ctx)
    if how == "paused":
        ctx.switches.pause_path("conductor", "router_drift", float(CTX_NOW))
    status, body = answer(ctx, item, "A")
    assert status == 202, body                                               # no `router_drift`
    assert sends(ctx) == [(SEND_ARGV, "Push now")]                           # the label, as the copy would type it, once
    assert (receipt(ctx)["state"], receipt(ctx)["text"], now_item(ctx, item)["state"]) == (
        "recorded", "✓ Recorded", "answered")
    (row,) = ctx.db.execute("SELECT op, state, baseline FROM conductor_sends").fetchall()
    assert (row["op"], row["state"], json.loads(row["baseline"])["own_way"]) == ("answer", "sent", True)
    assert not any("identity" in argv or "transcript" in argv for argv, _ in ctx.calls)   # nothing of the director's


def test_a_label_that_could_not_be_typed_is_kept_and_typed_once_by_a_later_try(tmp_path):
    ctx, made, item = declared_poll(tmp_path)
    runner = no_copy(ctx)
    runner(failed(2, NOT_FOUND))                                             # agent-deck refuses before a key
    answer(ctx, item, "A")
    assert (receipt(ctx)["state"], receipt(ctx)["code"], now_item(ctx, item)["state"]) == (
        "retrying", "not_sent", "delivering")
    assert verdict_of(ctx, made["id"])["ended_at"] is None                   # its question stands
    runner()
    assert turn(ctx, DELAYS_S[0]) == [item["id"]]
    assert [stdin for _, stdin in sends(ctx)] == ["Push now", "Push now"]    # the refused call, and the one that typed
    assert (receipt(ctx)["state"], now_item(ctx, item)["state"]) == ("recorded", "answered")
    assert turn(ctx, 60) == []


def test_an_answer_from_a_notification_still_needs_the_copy(tmp_path):
    from agent_inbox.executors.conductor import own_way_carries
    assert own_way_carries("answer", "ask:d-1", "7c1e2b9a40d3") and not own_way_carries("answer", "ask:d-1", "ha")
