"""The state of a Pi session's goal, served on its row of the fleet (John's word of 2026-12-04: a session whose
goal was blocked showed green and Working). Read from the session's own record as a real pi-goal-x 0.35.6 wrote
it (`fixtures/goal_state.json`: a goal set, blocked, resumed, paused by the agent, paused by hand, completed),
where the reader of Pi sessions already reads, here and on another host; kept by session; served as its state and
its time and never a word of the goal's."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import parse_ts, ts
from agent_inbox.executors import goalresume
from agent_inbox.fleet import content_of
from agent_inbox.readers import goalstate, pinative
from agent_inbox.readers.goalstate import Goal, Tracker
from agent_inbox.readers.pinative import PiNative, judge
from tests.helpers import PI as LISTED_PI
from tests.helpers import client_for, enrol, example_fleet, make_ctx, run, signed
from tests.test_claudenative import answered
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID
from tests.test_pinative import AT, ask, assistant, entry, header, lines, write

CAPTURED = json.loads((Path(__file__).parent / "fixtures" / "goal_state.json").read_text())
RUNS = {run["name"]: run for run in CAPTURED["runs"]}
OFF = {run["name"]: run for run in CAPTURED["runs_auditor_off"]}
GOAL = "mx9uyt00-cip4dy"
WORDS = ("Tidy the fixture notes", "decision that only the user can make", "nightly fixture build",
         "Sort the fixture index", "Waiting for the reviewer")       # the goals' own words, in the captures


def upto(runs, name):
    """The record's entries from its beginning to the end of the run `name`."""
    found = []
    for one in runs.values():
        found += one["entries"]
        if one["name"] == name:
            return found
    raise KeyError(name)


def goal_of(entries, whole=True):
    return judge(lines(*entries), whole=whole).goal


def said(entries, whole=True):
    goal = goal_of(entries, whole)
    return None if goal is None else (goal.state, None if goal.since is None else ts(goal.since))


# The captures, as the record grew.

@pytest.mark.parametrize("name, expected", [
    ("fresh", None),
    ("active-working", ("active", "2026-12-05T03:33:55.228Z")),      # its continuation event, after its focus entry
    ("blocked", ("blocked", "2026-12-05T03:34:01.399Z")),            # update_goal's own result: the goal's updatedAt
    ("blocked-then-a-message", ("blocked", "2026-12-05T03:34:01.399Z")),   # a message and its answer change nothing
    ("resumed-working", ("active", "2026-12-05T03:34:06.185Z")),     # /goal-resume: its continuation event
    ("paused-by-agent", ("paused", "2026-12-05T03:34:12.337Z")),
    ("paused-by-hand", ("paused", "2026-12-05T03:34:16.657Z")),      # the state's head, told to the model as it stopped
    ("complete", ("paused", "2026-12-05T03:34:25.052Z")),            # the auditor rejected the completion: active, then
])                                                                   # the script paused it
def test_the_state_is_read_as_a_real_pi_goal_x_left_it_at_each_step(name, expected):
    assert said(upto(RUNS, name)) == expected


@pytest.mark.parametrize("name, expected", [
    ("fresh", None),
    ("complete", ("complete", "2026-12-05T03:36:37.853Z")),          # the tool's result, and the focus entry after it
    ("second-paused", ("paused", "2026-12-05T03:36:50.514Z")),       # another goal of the same session
    ("unfocused", None),                                             # /goal-unfocus: the session attends to none
])
def test_a_completion_a_second_goal_and_an_unfocus_are_read(name, expected):
    assert said(upto(OFF, name)) == expected


def test_a_rejected_completion_leaves_the_goal_active_since_its_resume():
    entries = upto(RUNS, "complete")
    rejected = next(at for at, one in enumerate(entries) if (one.get("message") or {}).get("toolName") == "update_goal"
                    and "audit rejected" in one["message"]["content"][0]["text"])
    assert said(entries[:rejected + 1]) == ("active", "2026-12-05T03:34:24.780Z")   # the event's time, not the tool's


def test_the_entries_are_the_four_kinds_that_the_tracker_reads():
    kinds = {(one["type"], one.get("customType") or (one.get("message") or {}).get("toolName"))
             for run in (*RUNS.values(), *OFF.values()) for one in run["entries"]}
    assert {("custom", goalstate.FOCUS), ("custom_message", goalstate.EVENT), ("custom", goalstate.LIVE),
            ("message", "update_goal")} <= kinds
    assert "update_goal" in goalstate.TOOLS


# A tail.

def test_a_blocked_goal_is_the_tails_last_word_however_little_of_the_record_the_tail_holds():
    for held in (3, 2, 1):                                           # the result alone is enough
        assert said(RUNS["blocked"]["entries"][-held:], whole=False) == ("blocked", "2026-12-05T03:34:01.399Z")


def test_a_state_that_the_tail_shows_only_as_standing_has_no_time():
    assert said(RUNS["resumed-working"]["entries"], whole=False) == ("active", None)
    tail = [one for one in RUNS["blocked-then-a-message"]["entries"] if one.get("customType") == goalstate.LIVE]
    assert said(tail, whole=False) == ("blocked", None)              # the head alone: blocked, since when unknown
    assert said([RUNS["paused-by-agent"]["entries"][-1]], whole=False) == ("paused", "2026-12-05T03:34:12.337Z")


def test_an_active_goals_last_change_is_no_beginning_of_its_state():
    # A tool's result gives an active goal's `updatedAt`, which every change of a task moves
    working = result(status="active", updatedAt="2026-12-05T05:00:00.000Z")
    assert said([working], whole=False) == ("active", None)
    assert said([result(), working]) == ("active", AT)               # after another state: the result's own time
    assert said([result(), working, result(status="active", updatedAt="2026-12-05T06:00:00.000Z")]) == ("active", AT)


def test_a_tail_that_says_nothing_of_a_goal_says_no_state():
    assert goal_of([header(), assistant(ask()), entry({"role": "user", "content": "Go on."})]) is None
    assert goal_of([one for one in upto(RUNS, "blocked") if one["type"] == "message"
                    and one["message"].get("toolName") != "update_goal"]) is None


# What is no word of a goal's state.

def result(tool="update_goal", **goal):
    details = {"version": 3, "goal": {"id": GOAL, "status": "blocked", "updatedAt": "2026-12-05T03:34:01.399Z",
                                      **goal}}
    return entry({"role": "toolResult", "toolCallId": "c1", "toolName": tool, "isError": False, "details": details,
                  "content": [{"type": "text", "text": "Goal blocked."}]})


def live(text, kind="goal-state", op="tail"):
    return {"type": "custom", "customType": goalstate.LIVE, "id": "x", "parentId": None,
            "timestamp": "2026-12-05T03:40:00.000Z", "data": {"v": 1, "op": op, "kind": kind, "text": text}}


def focus(goal_id, reason):
    return {"type": "custom", "customType": goalstate.FOCUS, "id": "y", "parentId": None,
            "timestamp": "2026-12-05T03:41:00.000Z", "data": {"version": 1, "focusedGoalId": goal_id, "reason": reason}}


def test_only_pi_goal_xs_own_tools_and_its_own_form_of_details_say_a_state():
    assert said([result()]) == ("blocked", "2026-12-05T03:34:01.399Z")
    assert goal_of([result(tool="bash")]) is None and goal_of([result(tool="my_goal_tool")]) is None
    other = result()
    other["message"]["details"]["version"] = 2
    assert goal_of([other]) is None
    bare = result()
    del bare["message"]["details"]["goal"]
    assert goal_of([bare]) is None
    said_by_the_agent = entry({"role": "assistant", "stopReason": "stop", "content": [
        {"type": "text", "text": '[PI GOAL BLOCKED goalId=x] {"details": {"version": 3, "goal": '
                                 '{"status": "blocked"}}}'}
    ]})
    assert goal_of([said_by_the_agent]) is None                      # words of a session's own say nothing


@pytest.mark.parametrize("status", ["Blocked", "blocked!", "", "b" * 33, 7, None, ["blocked"], "blocked now",
                                    "bloqu\u00e9"])
def test_a_status_that_is_no_word_of_pi_goal_xs_form_is_no_state(status):
    assert goal_of([result(status=status)]) is None
    assert goal_of([result(), result(status=status)]) is None        # and what stood before it is not known still


def test_a_word_of_the_form_that_a_later_pi_goal_x_may_write_is_kept_as_it_is():
    assert said([result(status="waiting")]) == ("waiting", "2026-12-05T03:34:01.399Z")
    assert said([live("[PI GOAL BUDGET LIMITED goalId=g1]\\n...")]) == ("budget_limited", None)


@pytest.mark.parametrize("goal_id", ["", None, 7, "a b", "x" * 129])
def test_a_goal_with_no_id_of_its_form_is_no_state(goal_id):
    assert goal_of([result(id=goal_id)]) is None


def test_a_tools_word_that_the_session_has_no_goal_is_no_state():
    none = result()
    none["message"]["details"]["goal"] = None
    assert goal_of([result(), none]) is None


def test_the_head_is_read_only_at_the_beginning_of_a_state_block_that_was_told_to_the_model():
    assert said([live(f"[PI GOAL PAUSED goalId={GOAL}]\nObjective: ...")]) == ("paused", None)
    for other in (live(f"See [PI GOAL PAUSED goalId={GOAL}]"), live(f" [PI GOAL PAUSED goalId={GOAL}]"),
                  live(f"[PI GOAL PAUSED goalId={GOAL}]", kind="goal-pointer"),
                  live(f"[PI GOAL PAUSED goalId={GOAL}]", op="fresh"), live(f"[PI GOAL paused goalId={GOAL}]"),
                  live(f"[PI GOAL  goalId={GOAL}]"), live(7)):
        assert goal_of([other]) is None, other


def test_a_time_that_cannot_be_carried_is_no_time_and_the_state_stands():
    for stamp in ("yesterday", None, 7, "2026-12-05 03:34:01", "99999-01-01T00:00:00.000Z"):
        assert said([focus(GOAL, "created"), result(updatedAt=stamp)]) == ("blocked", None), stamp


def test_a_focus_entry_says_which_goal_the_session_attends_to():
    assert goal_of([result(), focus(None, "unfocused")]) is None
    assert goal_of([result(), focus(None, "cleared")]) is None and goal_of([result(), focus(None, "aborted")]) is None
    assert said([result(), focus(GOAL, "selected")]) == ("blocked", "2026-12-05T03:34:01.399Z")   # the same goal
    assert goal_of([result(), focus("another-goal", "selected")]) is None      # another: not known until spoken of
    assert said([result(status="complete"), focus(None, "completed")]) == ("complete", "2026-12-05T03:34:01.399Z")
    assert said([focus(None, "completed")]) == ("complete", None)    # the completing result is further back
    assert said([result(), focus(None, "completed")]) == ("complete", "2026-12-05T03:41:00.000Z")
    assert goal_of([result(), {**focus(GOAL, "selected"), "data": "x"}]) is None


def test_a_line_that_cannot_be_read_and_may_be_a_goals_leaves_nothing_known_until_the_next_word():
    # CC-143: only a line that names a word of a goal's as its own member may have been the goal's newest
    # (`goalstate.may_tell`; `tests.test_goal_earlier`). Any other, a long line of a tool's among them, is none.
    blocked = lines(result())[0]
    assert judge([blocked, blocked[:-1]], whole=True).goal is None
    assert judge([blocked, blocked[:-2] + b"x" * pinative.LINE_MOST + b'"}'], whole=True).goal is None
    assert judge([blocked, b'{"type": "message", not json'], whole=True).goal.state == "blocked"
    assert judge([blocked, b"x" * (pinative.LINE_MOST + 1)], whole=True).goal.state == "blocked"
    again = judge([blocked[:-1], blocked], whole=True).goal
    assert (again.state, ts(again.since)) == ("blocked", "2026-12-05T03:34:01.399Z")


def test_the_same_state_said_again_keeps_its_first_time_and_another_goal_begins_anew():
    tracker = Tracker()
    for one in (focus(GOAL, "created"), result(status="paused"), live(f"[PI GOAL PAUSED goalId={GOAL}]\n"),
                result(status="paused", updatedAt="2026-12-05T04:00:00.000Z")):
        tracker.note(one)
    assert ts(tracker.told().goal.since) == "2026-12-05T03:34:01.399Z"
    tracker.note(result(status="paused", id="g2", updatedAt="2026-12-05T04:00:00.000Z"))
    assert (tracker.told().goal.state, ts(tracker.told().goal.since)) == ("paused", "2026-12-05T04:00:00.000Z")


def test_the_reading_is_what_it_was_and_the_goal_is_no_part_of_what_a_reading_is_compared_by():
    entries = upto(RUNS, "blocked")
    assert judge(lines(*entries), whole=True) == pinative.NONE       # no question of the session's own
    assert judge(lines(header(), assistant(ask())), whole=True).goal is None
    asking = judge(lines(*entries, assistant(ask("q9"))), whole=True)
    assert asking.state == "pending" and asking.goal.state == "blocked"   # whatever the reading, the goal is read
    assert dataclasses.replace(pinative.NONE, goal=Goal("blocked", 1.0)) == pinative.NONE


# Only the state and its time.

def test_nothing_of_the_goals_words_is_kept():
    for runs, name in ((RUNS, "blocked"), (RUNS, "paused-by-hand"), (OFF, "second-paused")):
        goal = goal_of(upto(runs, name))
        assert [field.name for field in dataclasses.fields(goal)] == ["state", "since", "goal_id", "wait"]
        kept = json.dumps([goal.state, goal.since, goal.goal_id, goal.served(ts)])
        assert not any(word in kept for word in WORDS)
        assert list(goal.served(ts)) == ["state", "since", "wait"] and goal.wait is None   # CC-152: no wait here
    assert any(word in json.dumps(upto(RUNS, "blocked")) for word in WORDS)   # which the record does hold


# The reader: where it reads, here and on another host.

def reader(tmp_path, session=PI):
    ctx = make_ctx(tmp_path / "state")
    ctx.catalog = Catalog(session)
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    return ctx


def kept(ctx):
    return {session_id: (goal.state, None if goal.since is None else ts(goal.since))
            for session_id, goal in ctx.pinative.goals().items()}


def test_the_reader_keeps_each_local_sessions_goal_as_its_file_says_it(tmp_path):
    ctx = reader(tmp_path)
    write(tmp_path / "pi", SID, entries=upto(RUNS, "active-working"))
    run(ctx.pinative.refresh_local())
    assert kept(ctx) == {SID: ("active", "2026-12-05T03:33:55.228Z")}
    write(tmp_path / "pi", SID, entries=upto(RUNS, "blocked"))
    run(ctx.pinative.refresh_local())
    assert kept(ctx) == {SID: ("blocked", "2026-12-05T03:34:01.399Z")}
    run(ctx.pinative.refresh_local())                                # the file as it was: not read again, and kept
    assert kept(ctx) == {SID: ("blocked", "2026-12-05T03:34:01.399Z")}
    write(tmp_path / "pi", SID, entries=upto(RUNS, "resumed-working"))
    run(ctx.pinative.refresh_local())
    assert kept(ctx) == {SID: ("active", "2026-12-05T03:34:06.185Z")}


def test_a_record_with_no_goal_and_a_session_listed_no_more_have_none_and_an_unread_record_changes_nothing(tmp_path):
    ctx = reader(tmp_path)
    path = write(tmp_path / "pi", SID, entries=upto(RUNS, "blocked"))
    run(ctx.pinative.refresh_local())
    assert kept(ctx) == {SID: ("blocked", "2026-12-05T03:34:01.399Z")}
    path.unlink()                                                    # unread: it says nothing, so what stood stands (CC-143)
    run(ctx.pinative.refresh_local())
    assert kept(ctx) == {SID: ("blocked", "2026-12-05T03:34:01.399Z")}
    assert ctx.pinative.readings()[SID][0].state == "unknown"
    write(tmp_path / "pi", SID, entries=upto(RUNS, "blocked"))
    run(ctx.pinative.refresh_local())
    assert kept(ctx) == {SID: ("blocked", "2026-12-05T03:34:01.399Z")}
    write(tmp_path / "pi", SID, entries=upto(OFF, "unfocused"))      # a record that says none now
    run(ctx.pinative.refresh_local())
    assert kept(ctx) == {}
    write(tmp_path / "pi", SID, entries=upto(RUNS, "blocked"))
    run(ctx.pinative.refresh_local())
    ctx.catalog.listed.clear()                                       # listed no more
    run(ctx.pinative.refresh_local())
    assert kept(ctx) == {}


def test_a_remote_sessions_goal_is_read_from_the_tail_that_its_hosts_one_command_sends(tmp_path):
    far = dataclasses.replace(PI, host="clio", remote="clio")
    ctx = reader(tmp_path, far)
    calls, sent = [], {"entries": upto(RUNS, "blocked"), "fail": False}

    async def ssh(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        calls.append((list(argv), stdin))
        assert argv[0] == pinative.SSH and stdin == pinative.REMOTE_SCRIPT      # the one command, and no other
        if sent["fail"]:
            return answered(None, code=255)
        raw = [json.dumps(one) for one in sent["entries"]]
        size = sum(len(one) + 1 for one in raw)
        if argv[10:] == [f"{SID}:{size}"]:
            return answered({SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": size}})
        return answered({SID: {"file": ["f.jsonl", ""], "state": "read", "size": size, "head": [raw[0], ""],
                               "tail": [*raw[1:], ""]}})
    ctx.run = ssh
    run(ctx.pinative.refresh_remotes())
    assert kept(ctx) == {SID: ("blocked", "2026-12-05T03:34:01.399Z")} and len(calls) == 1
    run(ctx.pinative.refresh_remotes())                              # unchanged by its size: kept as it was read
    assert kept(ctx) == {SID: ("blocked", "2026-12-05T03:34:01.399Z")} and len(calls) == 2
    sent["entries"] = upto(RUNS, "paused-by-agent")
    run(ctx.pinative.refresh_remotes())
    assert kept(ctx) == {SID: ("paused", "2026-12-05T03:34:12.337Z")}
    sent["fail"] = True                                              # the host's command fails: unread, and what
    run(ctx.pinative.refresh_remotes())                              # stood stands (CC-143)
    assert kept(ctx) == {SID: ("paused", "2026-12-05T03:34:12.337Z")} and len(calls) == 4


# The fleet's row.

class Goals:
    """What the collector reads of the reader: the goals that it keeps."""

    def __init__(self, **goals):
        self.now = goals

    def goals(self):
        return dict(self.now)

    def readings(self):
        return {}

    def failing(self):
        return {}

    def unread_sessions(self, now):
        return []


def row(ctx, session_id=LISTED_PI):
    return next(one for one in ctx.fleet.refresh(ctx.clock.now())["sessions"] if one["id"] == session_id)


def test_every_row_has_a_goal_and_it_is_null_where_nothing_is_known(tmp_path):
    ctx = example_fleet(tmp_path).ctx
    body = ctx.fleet.refresh(ctx.clock.now())
    assert all(list(one)[-2:] == ["goal", "flagged_at"] and one["goal"] is None for one in body["sessions"])  # CC-248
    ctx.pinative = Goals()
    assert all(one["goal"] is None for one in ctx.fleet.refresh(ctx.clock.now())["sessions"])


@pytest.mark.parametrize("state, more, shown", [("paused", {}, "active"), ("blocked", {}, "active"),
                                                ("complete", {}, "complete"), ("paused", {"words": "yes"}, "paused")])
def test_a_stopped_goal_whose_resume_is_on_its_way_is_shown_at_work_until_that_is_over(tmp_path, state, more, shown):
    """CC-283: his own `/goal-resume` of 2027-01-01 was held for a background job, and the row said `paused` still."""
    ctx, at = example_fleet(tmp_path).ctx, parse_ts("2026-11-12T22:01:00.000Z")
    ctx.pinative = Goals(**{LISTED_PI: Goal(state, at, GOAL)})
    before = row(ctx)["goal"]
    entry = {"item": None, "session": LISTED_PI, "host": "hera", "at": at, "tries": 1, "since": None, **more}
    goalresume._write(ctx.db, [entry])
    assert row(ctx)["goal"] == (before if shown == state else {"state": shown, "since": None, "wait": None})
    goalresume.drop(ctx.db, LISTED_PI)
    assert row(ctx)["goal"] == before


def test_the_row_serves_the_state_and_its_time_and_the_revision_moves_when_either_changes(tmp_path):
    ctx = example_fleet(tmp_path).ctx
    first = ctx.fleet.refresh(ctx.clock.now())["fleet_rev"]
    at = parse_ts("2026-11-12T22:01:00.000Z")
    ctx.pinative = Goals(**{LISTED_PI: Goal("blocked", at, GOAL)})
    assert row(ctx)["goal"] == {"state": "blocked", "since": "2026-11-12T22:01:00.000Z", "wait": None}
    assert ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 1
    assert ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 1          # a build that changes nothing: none
    ctx.pinative.now[LISTED_PI] = Goal("blocked", at, "another-id")  # the id is served nowhere, and moves nothing
    assert ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 1
    ctx.pinative.now[LISTED_PI] = Goal("paused", at, GOAL)
    assert row(ctx)["goal"]["state"] == "paused" and ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 2
    ctx.pinative.now[LISTED_PI] = Goal("paused", None, GOAL)
    assert row(ctx)["goal"] == {"state": "paused", "since": None, "wait": None}
    assert ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 3
    del ctx.pinative.now[LISTED_PI]
    assert row(ctx)["goal"] is None and ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 4
    assert "goal" in content_of(ctx.fleet.refresh(ctx.clock.now()))["sessions"][0]


def test_a_time_that_c0_3_cannot_carry_is_served_as_none(tmp_path):
    ctx = example_fleet(tmp_path).ctx
    ctx.pinative = Goals(**{LISTED_PI: Goal("blocked", float("inf"), GOAL)})
    assert row(ctx)["goal"] == {"state": "blocked", "since": None, "wait": None}


def test_the_sessions_detail_serves_the_same_row_and_no_word_of_the_goal(tmp_path):
    ex = example_fleet(tmp_path)
    ctx, device = ex.ctx, enrol(ex.ctx)
    ctx.pinative = Goals(**{LISTED_PI: goal_of(upto(RUNS, "blocked"))})

    async def go():
        async with client_for(build_app(ctx)) as client:
            get = lambda path: signed(client, "GET", path, keyid=device + ".sig", scalar=1,
                                      created=int(ctx.clock.now()))
            return await (await get("/v1/fleet")).json(), await (await get(f"/v1/sessions/{LISTED_PI}")).json()
    fleet, detail = run(go())
    served = next(one for one in fleet["sessions"] if one["id"] == LISTED_PI)
    assert served["goal"] == {"state": "blocked", "since": "2026-12-05T03:34:01.399Z", "wait": None} \
        == detail["session"]["goal"]
    assert not any(word in json.dumps([fleet, detail]) for word in (*WORDS, GOAL))
