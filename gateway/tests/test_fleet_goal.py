"""A session's goal on the fleet's row (the contracts' C3.7, `goal`; John's word of 2026-12-04: a line a session,
red where "the goal is showing as blocked"): what the reader last witnessed in the session's own record
(`readers.pigoal`), served as a state, since when and who stopped it; null where the record said nothing, and
where it said that the session has no goal."""
import json
import logging
import types

import pytest

from agent_inbox.clock import ts
from agent_inbox.readers.pigoal import STATES, Goal
from agent_inbox.shape.fleet import goal_block
from tests.helpers import ARES, PI, POSITRON, example_fleet
from tests.test_fleet import body_of, session_of

SINCE = 1794090000.0


def reader(goals):
    return types.SimpleNamespace(goals=lambda: dict(goals))


@pytest.mark.parametrize("state", STATES)
@pytest.mark.parametrize("by", [None, "agent", "user"])
def test_a_goals_block_is_its_state_since_when_and_who_stopped_it(state, by):
    assert goal_block(Goal(state, SINCE, by, "goal-1")) == {"state": state, "since": ts(SINCE), "by": by}
    assert list(goal_block(Goal(state, SINCE, by, "goal-1"))) == ["state", "since", "by"]   # and never the goal's id


def test_no_goal_no_witness_and_a_time_that_cannot_be_carried():
    assert goal_block(None) is None
    assert goal_block(Goal(None, SINCE, None, None)) is None         # the record says that the session has none
    assert goal_block(Goal("blocked", None, "agent", "g")) == {"state": "blocked", "since": None, "by": "agent"}
    for odd in (float("nan"), float("inf"), -1.0, 1e18):
        assert goal_block(Goal("blocked", odd, "agent", "g"))["since"] is None


def test_the_fleets_row_serves_each_sessions_goal_and_null_for_every_other(tmp_path):
    ex = example_fleet(tmp_path)
    ctx = ex.ctx
    assert all(row["goal"] is None and list(row)[-1] == "goal" for row in body_of(ctx)["sessions"])   # no reader
    before = body_of(ctx)["fleet_rev"]
    ctx.pinative = reader({PI: Goal("blocked", SINCE, "agent", "goal-1"), ARES: Goal(None, SINCE, None, None)})
    body = body_of(ctx)
    assert session_of(body, PI)["goal"] == {"state": "blocked", "since": ts(SINCE), "by": "agent"}
    assert session_of(body, ARES)["goal"] is None and session_of(body, POSITRON)["goal"] is None
    assert body["fleet_rev"] == before + 1                           # a goal's change is a change of the fleet
    assert body_of(ctx)["fleet_rev"] == before + 1                   # and the same goal again is none
    ctx.pinative = reader({PI: Goal("active", SINCE + 60, None, "goal-1")})
    body = body_of(ctx)
    assert session_of(body, PI)["goal"] == {"state": "active", "since": ts(SINCE + 60), "by": None}
    assert body["fleet_rev"] == before + 2


def test_a_reader_that_fails_or_has_no_goals_to_say_leaves_every_row_without_one(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ex = example_fleet(tmp_path)
    ctx = ex.ctx
    for odd in (None, types.SimpleNamespace(), types.SimpleNamespace(goals=lambda: None),
                types.SimpleNamespace(goals="x"), types.SimpleNamespace(goals=lambda: 1 / 0)):
        ctx.pinative = odd
        assert all(row["goal"] is None for row in body_of(ctx)["sessions"]), odd
    # Only the one that failed is logged, by its class
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [(e["event"], e["error"]) for e in events if e["event"].startswith("fleet.goals")] \
        == [("fleet.goals_failed", "zerodivisionerror")]
