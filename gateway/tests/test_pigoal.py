"""A Pi session's goal, as its own record says it (the contracts' C3.7, `goal`; John's word of 2026-12-04: one
line a session, red where "the goal is showing as blocked"). pi-goal-x keeps a goal's state in the project's goal
files; what a session's record holds of it is the result of each goal tool, which carries the goal whole, the
checkpoint that each continuation of a running goal is sent, and each change of the session's focus. The entries
here are made in the forms that pi-goal-x 0.35.6 writes; no test reads a real session's."""
import dataclasses
import json
import types

import pytest

from agent_inbox.clock import FakeClock, zoned_seconds
from agent_inbox.readers import pigoal, pinative
from agent_inbox.readers.pigoal import Goal, Witness
from agent_inbox.readers.pinative import PiNative, judge
from tests.helpers import run
from tests.test_pinative import (CLIO, SID, T0, Listing, answered, ask, assistant, entry, header, lines, part, pi,
                                 remote_reader, user, write)

G1, G2 = "goal-1a2b", "goal-3c4d"
AT = "2026-12-04T19:00:00.000Z"


def at(minutes):
    return f"2026-12-04T19:{minutes:02d}:00.000Z"


def secs(minutes):
    return zoned_seconds(at(minutes))


def goal(status="active", goal_id=G1, updated=AT, **more):
    return {"id": goal_id, "objective": "Tidy the scratch store.", "status": status, "autoContinue": True,
            "usage": {"tokensUsed": 10, "activeSeconds": 5}, "sisyphus": False, "createdAt": AT, "updatedAt": updated,
            "revision": 3, **more}


def tool(name, record, when=AT, **details):
    """The result of a goal tool, its details pi-goal-x's `GoalStateEntry`."""
    return entry({"role": "toolResult", "toolCallId": "call_g", "toolName": name, "isError": False,
                  "content": [{"type": "text", "text": "Goal updated."}],
                  "details": {"version": 3, "goal": record, **details}}, when)


def checkpoint(goal_id=G1, when=AT, **more):
    return {"type": "custom_message", "id": "c1", "parentId": None, "timestamp": when, "customType": "pi-goal-event",
            "content": "", "display": False,
            "details": {"version": 3, "kind": "checkpoint", "goalId": goal_id, "status": "active", "revision": 4,
                        "checkpointSeq": 7, "timestamp": 1, "generation": "g", "dispatchId": "d", **more}}


def focus(goal_id, reason, when=AT, **more):
    return {"type": "custom", "id": "f1", "parentId": None, "timestamp": when, "customType": "pi-goal-focus",
            "data": {"version": 1, "focusedGoalId": goal_id, "reason": reason, **more}}


def found(*entries):
    witness = Witness()
    for one in entries:
        witness.note(one)
    return witness.found()


# What each entry says.

@pytest.mark.parametrize("name", pigoal.GOAL_TOOLS)
@pytest.mark.parametrize("status, by", [("active", None), ("paused", "agent"), ("paused", "user"),
                                        ("blocked", "agent"), ("budget_limited", None), ("complete", "agent")])
def test_the_result_of_a_goal_tool_says_the_goals_state_whole(name, status, by):
    record = goal(status, updated=at(7), **({} if by is None else {"stopReason": by}))
    assert found(tool(name, record, at(9))) == Goal(status, secs(7), by, G1)


def test_the_states_and_the_tools_are_pi_goal_xs_own():
    assert pigoal.STATES == ("active", "paused", "blocked", "budget_limited", "complete")
    assert set(pigoal.GOAL_TOOLS) == {"create_goal", "get_goal", "update_goal", "set_goal_tasks", "update_goal_task",
                                      "propose_goal_draft"}


def test_a_result_that_says_no_goal_says_that_the_session_has_none():
    assert found(tool("get_goal", None, at(9))) == Goal(None, secs(9), None, None)
    assert found(tool("update_goal", goal("blocked")), tool("get_goal", None, at(9))) == Goal(None, secs(9), None, None)


def test_a_result_that_is_none_of_a_goals_says_nothing():
    said = found(tool("update_goal", goal("blocked", stopReason="agent")))
    assert said == Goal("blocked", secs(0), "agent", G1)
    for odd in (tool("bash", goal("active")),                                            # another tool's
                {**tool("update_goal", goal("active")), "type": "custom"},
                entry({"role": "toolResult", "toolName": "update_goal", "isError": True, "details": {}}),
                entry({"role": "toolResult", "toolName": "update_goal", "isError": True,
                       "details": {"version": 3, "goal": goal("active")}}),             # one that failed
                entry({"role": "toolResult", "toolName": "update_goal", "details": {"error": "x"}}),
                entry({"role": "toolResult", "toolName": "update_goal", "details": "x"}),
                entry({"role": "toolResult", "toolName": "update_goal", "details": "goal"}),
                entry({"role": "toolResult", "toolName": "update_goal", "details": ["goal"]}),
                entry({"role": "toolResult", "toolName": "update_goal"}),
                entry({"role": "assistant", "toolName": "update_goal", "details": {"goal": goal("active")}}),
                tool("update_goal", goal("resting")), tool("update_goal", goal(7)),      # a state that is none
                tool("update_goal", goal("active", goal_id="")), tool("update_goal", goal("active", goal_id=7)),
                tool("update_goal", "x"), tool("update_goal", []),
                {"type": "message", "message": "x"}, {"type": "message"}, {}):
        assert found(tool("update_goal", goal("blocked", stopReason="agent")), odd) == said, odd
        assert found(odd) is None


def test_a_time_that_cannot_be_read_gives_the_entrys_own_and_a_who_that_is_none_gives_none():
    assert found(tool("get_goal", goal("blocked", updated="soon"), at(9))) == Goal("blocked", secs(9), None, G1)
    assert found(tool("get_goal", goal("blocked", updated=None), at(9))).since == secs(9)
    assert found({**tool("get_goal", goal("blocked", updated="x")), "timestamp": "x"}) == Goal("blocked", None, None, G1)
    assert found(tool("get_goal", goal("paused", stopReason="auditor"))).by is None
    assert found(tool("get_goal", goal("paused", stopReason=7))).by is None


def test_a_checkpoint_says_that_the_goal_was_running_then():
    assert found(checkpoint(when=at(5))) == Goal("active", secs(5), None, G1)
    blocked = tool("update_goal", goal("blocked", updated=at(2), stopReason="agent"), at(2))
    assert found(blocked, checkpoint(when=at(30))) == Goal("active", secs(30), None, G1)   # resumed since
    assert found(checkpoint(when=at(1)), blocked) == Goal("blocked", secs(2), "agent", G1)
    for odd in ({**checkpoint(), "type": "custom"}, {**checkpoint(), "customType": "pi-goal-audit-event"},
                checkpoint(kind="stale"), checkpoint(status="paused"), checkpoint(goalId=""), checkpoint(goalId=7),
                {**checkpoint(), "details": "x"}, {**checkpoint(), "details": None}):
        assert found(odd) is None and found(blocked, odd) == Goal("blocked", secs(2), "agent", G1), odd


def test_a_change_of_focus_says_which_goal_the_session_has_or_that_it_has_none():
    blocked = tool("update_goal", goal("blocked", updated=at(2), stopReason="agent"), at(2))
    done = tool("update_goal", goal("complete", updated=at(3), stopReason="agent"), at(3))
    assert found(focus(G1, "created", at(1))) == Goal("active", secs(1), None, G1)
    assert found(blocked, focus(G1, "resumed", at(4))) == Goal("active", secs(4), None, G1)
    assert found(done, focus(None, "completed", at(4))) == Goal("complete", secs(3), "agent", G1)   # as it was said
    assert found(focus(None, "completed", at(4))) == Goal("complete", secs(4), None, None)
    assert found(blocked, focus(None, "completed", at(4))) == Goal("complete", secs(4), None, None)
    for reason in ("cleared", "aborted", "unfocused"):
        assert found(blocked, focus(None, reason, at(4))) == Goal(None, secs(4), None, None), reason
    # Another goal chosen: the record has not said its state
    assert found(blocked, focus(G2, "selected", at(4))) == Goal(None, secs(4), None, G2)
    assert found(blocked, focus(G1, "selected", at(4))) == Goal("blocked", secs(2), "agent", G1)   # the same: as it was
    assert found(blocked, focus(G1, "migrated", at(4))) == Goal("blocked", secs(2), "agent", G1)
    assert found(focus(G1, "selected", at(4))) == Goal(None, secs(4), None, G1)   # which, and nothing of its state
    assert found(focus(G2, "selected", at(4)), checkpoint(G2, at(5))) == Goal("active", secs(5), None, G2)
    for odd in (focus(G1, "created", version=2), focus(7, "created"), focus("", "created"), focus(G1, 7),
                {**focus(G1, "created"), "data": "x"}, {**focus(G1, "created"), "type": "custom_message"},
                {**focus(None, "cleared"), "customType": "pi-goal-draft"},
                focus(None, "selected"), focus(None, "created"), focus(None, "paused")):   # no goal, and no word of none
        assert found(odd) is None and found(blocked, odd) == Goal("blocked", secs(2), "agent", G1), odd


def test_since_is_when_the_state_began_however_often_it_is_said_again():
    first = tool("update_goal", goal("blocked", updated=at(2), stopReason="agent"), at(2))
    again = tool("get_goal", goal("blocked", updated=at(20), stopReason="agent"), at(21))
    assert found(first, again) == Goal("blocked", secs(2), "agent", G1)
    assert found(checkpoint(when=at(1)), checkpoint(when=at(9)), tool("get_goal", goal("active", updated=at(12)))) \
        == Goal("active", secs(1), None, G1)
    other = tool("get_goal", goal("blocked", goal_id=G2, updated=at(30), stopReason="agent"))
    assert found(first, other) == Goal("blocked", secs(30), "agent", G2)                  # another goal's is its own
    assert found(first, checkpoint(when=at(5)), again) == Goal("blocked", secs(20), "agent", G1)   # blocked anew
    paused = tool("get_goal", goal("paused", updated=at(8), stopReason="agent"))
    assert found(paused, tool("get_goal", goal("paused", updated=at(9), stopReason="user"))) \
        == Goal("paused", secs(8), "user", G1)                                           # and who, as last said


# What is kept from one read of a record to the next.

def test_what_a_read_says_stands_but_for_a_focus_on_the_goal_already_witnessed_and_a_since_already_known():
    blocked, chosen = Goal("blocked", secs(2), "agent", G1), Goal(None, secs(9), None, G1)
    assert pigoal.kept(None, blocked) == blocked and pigoal.kept(None, chosen) == chosen
    assert pigoal.kept(blocked, chosen) == blocked                    # the same goal chosen: its state as witnessed
    assert pigoal.kept(blocked, Goal(None, secs(9), None, G2)) == Goal(None, secs(9), None, G2)   # another: not known
    assert pigoal.kept(blocked, Goal(None, secs(9), None, None)) == Goal(None, secs(9), None, None)   # none at all
    assert pigoal.kept(chosen, Goal(None, secs(12), None, G1)) == chosen                # chosen again: as it was
    assert pigoal.kept(chosen, blocked) == blocked                    # and its state, once the record says it
    # The same goal in the same state: since when it was first witnessed so, and who as last said
    assert pigoal.kept(Goal("active", secs(1), None, G1), Goal("active", secs(30), None, G1)) \
        == Goal("active", secs(1), None, G1)
    assert pigoal.kept(Goal("paused", secs(1), "agent", G1), Goal("paused", secs(30), "user", G1)) \
        == Goal("paused", secs(1), "user", G1)
    assert pigoal.kept(Goal("active", None, None, G1), Goal("active", secs(30), None, G1)).since == secs(30)
    assert pigoal.kept(Goal("active", secs(1), None, G1), Goal("blocked", secs(30), "agent", G1)).since == secs(30)
    assert pigoal.kept(Goal("active", secs(1), None, G1), Goal("active", secs(30), None, G2)).since == secs(30)
    assert pigoal.kept(Goal(None, secs(1), None, None), Goal(None, secs(30), None, None)).since == secs(30)   # no goal: as last said


# The reader's judge, and what the reader keeps.

def test_the_judge_gives_the_goal_with_every_reading_and_compares_no_reading_by_it():
    blocked = tool("update_goal", goal("blocked", updated=at(2), stopReason="agent"), at(2))
    said = Goal("blocked", secs(2), "agent", G1)
    none = judge(lines(user(), blocked), whole=True)
    assert none == pinative.NONE and none.goal == said
    pending = judge(lines(blocked, assistant(ask())), whole=True)
    assert pending.state == "pending" and pending.goal == said
    unknown = judge(lines(blocked), whole=False)                     # a tail that shows no turn: the goal all the same
    assert unknown == pinative.Reading("unknown", None, "no-message") and unknown.goal == said
    assert judge(lines(user()), whole=True).goal is None and pinative.NONE.goal is None
    assert judge([b"not json", *lines(blocked)], whole=True).goal == said
    assert dataclasses.replace(none, goal=None) == none              # no part of what a reading is compared by


def reader_of(tmp_path, sessions):
    ctx = types.SimpleNamespace(catalog=Listing(sessions), clock=FakeClock(T0))
    return ctx, PiNative(ctx, roots=(tmp_path,))


def test_the_reader_keeps_each_sessions_goal_as_last_witnessed_through_tails_that_say_nothing_of_it(tmp_path):
    blocked = tool("update_goal", goal("blocked", updated=at(2), stopReason="agent"), at(2))
    path = write(tmp_path, entries=[header(), user(), blocked])
    ctx, reader = reader_of(tmp_path, [pi()])
    assert reader.goals() == {}
    run(reader.refresh_local())
    assert reader.goals() == {SID: Goal("blocked", secs(2), "agent", G1)}
    reader.goals().clear()                                           # the caller's own copy
    assert reader.goals() == {SID: Goal("blocked", secs(2), "agent", G1)}
    # A tail that holds no entry of the goal's: what was witnessed stands
    path.write_bytes(b"".join(line + b"\n" for line in lines(header(), user("Go on."))))
    run(reader.refresh_local())
    assert reader.readings()[SID][0] == pinative.NONE and reader.goals()[SID].state == "blocked"
    with path.open("ab") as file:                                    # resumed: its checkpoint is the newer witness
        file.write(json.dumps(checkpoint(when=at(40))).encode() + b"\n")
    run(reader.refresh_local())
    assert reader.goals() == {SID: Goal("active", secs(40), None, G1)}
    with path.open("ab") as file:                                    # and a record that says there is none
        file.write(json.dumps(focus(None, "cleared", at(50))).encode() + b"\n")
    run(reader.refresh_local())
    assert reader.goals() == {SID: Goal(None, secs(50), None, None)}
    # A tail that holds only a later checkpoint of the same run: since when it was first witnessed running
    path.write_bytes(b"".join(line + b"\n" for line in lines(header(), user(), checkpoint(when=at(55)))))
    run(reader.refresh_local())
    assert reader.goals() == {SID: Goal("active", secs(55), None, G1)}
    path.write_bytes(b"".join(line + b"\n" for line in lines(header(), user(), checkpoint(when=at(58)))))
    run(reader.refresh_local())
    assert reader.goals() == {SID: Goal("active", secs(55), None, G1)}
    # The same goal chosen again, its state out of the tail: as witnessed. Another goal chosen: nothing known
    path.write_bytes(b"".join(line + b"\n" for line in lines(header(), user(), focus(G1, "selected", at(59)))))
    run(reader.refresh_local())
    assert reader.goals() == {SID: Goal("active", secs(55), None, G1)}
    path.write_bytes(b"".join(line + b"\n" for line in lines(header(), user(), focus(G2, "selected", at(59)))))
    run(reader.refresh_local())
    assert reader.goals() == {SID: Goal(None, secs(59), None, G2)}
    ctx.catalog.listed = {}                                          # a session that is listed no more is forgotten
    run(reader.refresh_local())
    assert reader.goals() == {}


def test_a_remotes_record_tells_the_goal_as_heras_own_does_and_a_round_that_fails_leaves_it(tmp_path):
    blocked = tool("update_goal", goal("blocked", updated=at(2), stopReason="agent"), at(2))
    replies = {CLIO: {SID: part(header(), user(), blocked)}}
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.goals() == {SID: Goal("blocked", secs(2), "agent", G1)}
    replies[CLIO] = {SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": 100}}
    run(reader.refresh_remotes())
    assert reader.goals() == {SID: Goal("blocked", secs(2), "agent", G1)}
    replies[CLIO] = answered(None, code=255)                         # the host not reached: what was witnessed stands
    run(reader.refresh_remotes())
    assert reader.readings()[SID][0].state == "unknown" and reader.goals()[SID].state == "blocked"
    replies[CLIO] = {SID: part(header(), user(), checkpoint(when=at(40)))}
    run(reader.refresh_remotes())
    assert reader.goals() == {SID: Goal("active", secs(40), None, G1)}
    replies[CLIO] = {SID: part(header(), user(), checkpoint(when=at(44)))}   # since when it was first witnessed so
    run(reader.refresh_remotes())
    assert reader.goals() == {SID: Goal("active", secs(40), None, G1)}


def test_a_reading_that_proves_nothing_of_the_question_still_tells_the_goal_and_a_failed_read_tells_none(tmp_path):
    blocked = tool("update_goal", goal("blocked", updated=at(2), stopReason="agent"), at(2))
    big = b"x" * (pinative.TAIL_BYTES + 10)
    write(tmp_path, raw=b"".join(line + b"\n" for line in (*lines(header()), big, *lines(blocked))))
    ctx, reader = reader_of(tmp_path, [pi()])
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "unknown" and reader.goals()[SID].state == "blocked"
    write(tmp_path, raw=b"junk\n")
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "unknown" and reader.goals()[SID].state == "blocked"   # kept
