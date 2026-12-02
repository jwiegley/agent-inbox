"""A steward's More, Drop, Digest and D-n undo, carried by the gateway's own way (the coordinator's ruling of
2026-12-02 on John's J99; the contracts' C8.17, CC-114). Until then each was typed through the approved router copy
alone, and with none approved, as in production, each was refused 503 `router_drift`. Each is a line of the
steward's own grammar that a bare typed line carries (the steward text's section 9, "What John types"), so the
gateway types it itself while no copy allows the path: the same text, typed once, delivered when the session's own
record shows the line, tried again where nothing could be typed, and never typed twice."""
import dataclasses
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import match_replies, own_way_carries, reply_of
from agent_inbox.readers.run import RunResult
from agent_inbox.routercopy import COPY_KEY
from agent_inbox.store import get_item, txn
from tests.helpers import client_for, run
from tests.test_claudenative import CLAUDE_ID, asst, prompt
from tests.test_claudenative import text as said_block
from tests.test_claudenative import write as write_transcript
from tests.test_conductor_route import (NOT_FOUND, NOW, SENT, SID, STQ, failed, hold_end, own_way, post, records,
                                        rows, sends, setup)
from tests.test_own_way import Readings
from tests.test_steward_answers import AT_WORK, JOHN, NOT_SAID, queued, steward_file

JOHNS = f"D-2 20261107T221500Z nix-2 A pin | by: {JOHN} | post: - | mail: -\n"   # a decision that John recorded


def calls(ctx):
    """The four calls as the app makes them, by their op, and the line each types."""
    drop = {"display_digest": get_item(ctx.db, STQ)["display_digest"], "confirmed": True, "hold_ms": 3000}
    return {"more": (f"/v1/items/{STQ}/more", {"hold_ms": 3000}, "nix-4 more"),
            "drop": (f"/v1/items/{STQ}/drop", drop, "nix-4 drop"),
            "digest": ("/v1/stewards/nix-steward/digest", {"hold_ms": 3000}, "digest"),
            "undo-decision": ("/v1/decisions/nix-steward/D-2/undo", {"confirmed": True, "hold_ms": 3000}, "D-2 undo")}


def no_copy(tmp_path, how="none"):
    ctx, d = setup(tmp_path)
    steward_file(ctx, "DECISIONS.md", append=JOHNS)
    if how == "none":
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    else:
        ctx.switches.pause_path("conductor", "router_drift", float(NOW))
    own_way(ctx)
    return ctx, d


def asked(ctx, d, op, at=NOW + 3):
    """The call of `op` made by the app and its hold let fall due: the call's status and body."""
    path, payload, _ = calls(ctx)[op]

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await post(c, d, path, payload)
            body = await r.json()
            if r.status == 202:
                await ctx.holds.tick(at)
            return r.status, body
    return run(go())


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)
    monkeypatch.setattr(conductor, "TYPED_RETRY_S", (0, 0, 0))


def test_the_four_are_lines_of_the_stewards_own_that_the_own_way_carries():
    assert conductor.STEWARD_OPS == ("more", "drop", "digest", "undo-decision")
    assert all(own_way_carries(op, None, None) for op in conductor.STEWARD_OPS)
    assert not own_way_carries("answer", "ask:d-1", "ha") and not own_way_carries("label", None, None)


@pytest.mark.parametrize("how", ["none", "paused"])
@pytest.mark.parametrize("op", ["more", "drop", "digest", "undo-decision"])
def test_with_no_copy_to_carry_it_the_gateway_types_the_stewards_line_itself_once(tmp_path, op, how):
    ctx, d = no_copy(tmp_path, how)
    status, body = asked(ctx, d, op)
    assert status == 202, body                                        # no `router_drift`
    assert [stdin for _, stdin in sends(ctx)] == [calls(ctx)[op][2]]  # the steward's own grammar (C8.6), typed once
    (row,) = rows(ctx)
    assert (row["op"], row["state"], json.loads(row["baseline"])["own_way"]) == (op, "sent", True)
    assert hold_end(ctx, body["hold_id"])[0] == "applied"
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("sent", None)]
    assert not any("transcript" in argv or "identity" in argv for argv, _ in ctx.calls)   # nothing of the director's


def test_only_a_decision_that_john_recorded_himself_is_undone_by_the_own_way(tmp_path):
    ctx, d = no_copy(tmp_path)

    async def undo(c, decision):
        r = await post(c, d, f"/v1/decisions/nix-steward/{decision}/undo", {"confirmed": True, "hold_ms": 3000})
        return r.status, ((await r.json()).get("error") or {}).get("code")

    async def go():
        async with client_for(build_app(ctx)) as c:
            return [await undo(c, one) for one in ("D-1", "D-9", "D-2")]
    # D-1 is the steward's own default: refused as every undo was with no copy; D-9 is no decision; D-2 is John's
    assert run(go()) == [(503, "router_drift"), (404, "unknown_decision"), (202, None)] and sends(ctx) == []
    with_copy, d2 = setup(tmp_path / "copy")                          # a copy that carries the path takes any, as before

    async def any_decision():
        async with client_for(build_app(with_copy)) as c:
            return (await post(c, d2, "/v1/decisions/nix-steward/D-1/undo", {"confirmed": True, "hold_ms": 3000})).status
    assert run(any_decision()) == 202


def test_the_kill_switch_refuses_each_of_the_four_as_ever(tmp_path):
    ctx, d = no_copy(tmp_path)
    ctx.cfg.kill_switch_path.touch()
    for op in conductor.STEWARD_OPS:
        status, body = asked(ctx, d, op)
        assert (status, body["error"]["code"]) == (503, "writes_disabled"), op
    assert sends(ctx) == []


def recorded(ctx, tmp_path, *kept):
    """The steward's session given a Claude transcript that the gateway reads, ending with `kept`; `record(*more)`
    writes it again with `more` after them."""
    record = lambda *more: write_transcript(tmp_path / "claude", [*kept, *more])
    ctx.catalog._local[SID] = dataclasses.replace(ctx.catalog._local[SID], claude_session_id=CLAUDE_ID,
                                                  transcript_path=str(record()))
    ctx.pinative = Readings(claude_roots=(tmp_path / "claude",))
    return record


def typing_into(ctx, record, said, *typed):
    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        ctx.calls.append((list(argv), stdin))
        assert argv[1:3] == ["session", "send"], argv
        record(*typed)
        return said if isinstance(said, RunResult) else RunResult(0, said, 1, "", False)
    ctx.run = runner


def test_a_line_typed_into_a_turn_in_progress_is_delivered_when_the_record_shows_it_and_never_typed_again(tmp_path):
    ctx, d = no_copy(tmp_path)
    record = recorded(ctx, tmp_path, prompt("nix-9 A"), AT_WORK)
    typing_into(ctx, record, NOT_SAID)                                # agent-deck cannot say that it was taken
    status, body = asked(ctx, d, "digest")
    (row,) = rows(ctx)
    assert (status, row["state"], conductor.watched(row["baseline"])["seen"]) == (202, "sent", None)
    assert hold_end(ctx, body["hold_id"])[0] == "applied"             # no doubt of it, and no `Not sent`
    assert run(match_replies(ctx, NOW + 60)) == 0 and rows(ctx)[0]["state"] == "sent"
    reply = asst(said_block("DIGEST.md, rewritten: 1 open, 0 for you."), "msg_9", stop="end_turn")
    record(queued("digest"), reply)                                   # given to the turn, which then answers it
    assert run(match_replies(ctx, NOW + 65)) == 1                     # seen, and its reply read from the same record
    (row,) = rows(ctx)
    assert (row["state"], conductor.watched(row["baseline"])["seen"]) == ("replied", NOW + 65)
    assert [stdin for _, stdin in sends(ctx)] == ["digest"]


def test_a_line_that_the_record_never_shows_is_uncertain_after_ten_minutes_and_not_typed_again(tmp_path):
    ctx, d = no_copy(tmp_path)
    record = recorded(ctx, tmp_path, prompt("nix-9 A"), AT_WORK)
    typing_into(ctx, record, NOT_SAID)
    asked(ctx, d, "more")
    until = conductor.watched(rows(ctx)[0]["baseline"])["until"]
    assert until == ctx.clock.now() + conductor.WATCH_S == ctx.clock.now() + 600
    run(match_replies(ctx, until - 1))
    assert rows(ctx)[0]["state"] == "sent"
    run(match_replies(ctx, until))
    assert rows(ctx)[0]["state"] == "uncertain" and [stdin for _, stdin in sends(ctx)] == ["nix-4 more"]


def test_a_line_refused_before_a_key_is_tried_again_and_typed_once(tmp_path):
    ctx, d = no_copy(tmp_path)
    record = recorded(ctx, tmp_path, prompt(), asst(said_block("Done."), stop="end_turn"))
    answers = [failed(2, NOT_FOUND), failed(2, NOT_FOUND), SENT]      # agent-deck refuses twice before it types

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        ctx.calls.append((list(argv), stdin))
        said = answers.pop(0)
        if not isinstance(said, RunResult):
            record(prompt("nix-4 drop"))
            return RunResult(0, said, 1, "", False)
        return said
    ctx.run = runner
    status, body = asked(ctx, d, "drop")
    assert (status, hold_end(ctx, body["hold_id"])[0]) == (202, "applied")
    assert [r["state"] for r in rows(ctx)] == ["refused", "refused", "sent"] and len(sends(ctx)) == 3
    assert [r["code"] for r in records(ctx, "hold-drop")] == []


def test_a_line_that_no_try_could_type_drops_its_hold_not_sent(tmp_path):
    ctx, d = no_copy(tmp_path)
    own_way(ctx, sent=failed(2, NOT_FOUND))
    status, body = asked(ctx, d, "more")
    state, reason, _ = hold_end(ctx, body["hold_id"])
    assert (state, reason["code"], reason["text"]) == ("dropped", "not_sent", "Not sent")
    assert [r["state"] for r in rows(ctx)] == ["refused"] * 4         # the first try and three more, nothing typed


def test_a_copys_refusal_is_not_tried_again(tmp_path):
    ctx, d = setup(tmp_path, send_reply=failed(2, NOT_FOUND))         # a copy approved, which carries the path
    status, body = asked(ctx, d, "more")
    assert hold_end(ctx, body["hold_id"])[0] == "dropped" and len(rows(ctx)) == 1


def test_the_reply_to_a_line_given_to_a_turn_in_progress_is_what_that_turn_says_after_it():
    lines = [json.dumps(one).encode() for one in (
        prompt("nix-9 A"), AT_WORK, queued("digest"), queued("nix-4 more"),
        asst(said_block("Here is the digest."), "msg_9", stop="end_turn"))]
    assert reply_of(lines, "claude", "digest", None) == ("Here is the digest.", True)
    assert reply_of(lines, "claude", "nix-4 more", None) == ("Here is the digest.", True)   # the same turn took both
    assert reply_of(lines, "claude", "nix-4 drop", None) is None
    assert reply_of(lines[:3], "claude", "digest", None) == (None, False)
