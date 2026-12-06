"""A Pi session's goal in a scheduled wait (the contracts' C8.26; CC-152; John's word of 2026-12-06: "Scheduled
wait shows yellow"). pi-goal-x 0.35.6 lets an agent stop until a time: `update_goal({continuation: {kind: "wait",
reason, deadline, polling?}})` leaves the goal `active` and its scheduler `waiting`, and ends the turn. The fleet's
row said Working of such a session. Now its `goal` says the wait beside the state: `wait`, `{"until",
"next_check"}`, null while the newest word of the goal is of no wait.

The entries are made in the form that pi-goal-x's own source gives them (its `goal-scheduler.ts`, `declare`, and
`goal-scheduler-rules.ts`, `declareWait`) and that the one saved wait in hera's records is keyed by, read on
2026-12-06 by structure alone: the result's `details` are `{goal, wait_id, waitToken}` with NO `version`, the
goal's `scheduler` is `{version, owner, generation, used, phase, decision, wait, repairUsed}` and its `wait`
`{id, token, reason, deadline}`, the deadline a count of milliseconds. No test reads a real session's."""
import dataclasses
import json

import pytest

from agent_inbox.clock import parse_ts, ts
from agent_inbox.readers import goalstate, pinative
from agent_inbox.readers.goalstate import Goal, Told, Tracker, Wait
from agent_inbox.readers.pinative import TAIL_BYTES, judge, read_local, remote_readings
from tests.helpers import PI as LISTED_PI
from tests.helpers import example_fleet, run
from tests.test_goal_earlier import NEWER, at, event, filler, record, secs, user
from tests.test_goal_state import GOAL, Goals, focus, live, result, row
from tests.test_pinative import CLIO, SID, answered, entry, header, lines, part, pi, reader_of, remote_reader, write

REASON = "the nightly fixture build has to finish"                  # the wait's own words, which are never kept
UNTIL = secs(50)                                                     # the deadline, 04:50
CHECK = secs(20)
WAIT = Wait(UNTIL, None)


def scheduler(phase="waiting", decision="wait", wait=None, **more):
    """A goal's scheduler as pi-goal-x keeps it (its GoalSchedulerState)."""
    made = {"version": 1, "owner": "o-1", "generation": "g-1", "used": 2, "phase": phase, "repairUsed": False, **more}
    if decision is not None:
        made["decision"] = {"kind": "wait"} if decision == "wait" else {"kind": "ready", "purpose": decision}
    if wait is not None:
        made["wait"] = wait
    return made


def held(deadline=UNTIL, **more):
    """A scheduler's `wait` (its GoalWait)."""
    return {"id": "w-1", "token": "t-1", "reason": REASON, "deadline": int(deadline * 1000), **more}


def declared(minutes=10, wait=None, **over):
    """The result of the call that declares a wait, as the scheduler's `declare` returns it: no `version`."""
    goal = {"id": GOAL, "status": "active", "updatedAt": at(minutes),
            "scheduler": scheduler(wait=held() if wait is None else wait), **over}
    text = f"Scheduling decision saved. Stop this execution.\nWaiting: {REASON}; wait_id=w-1; deadline={at(50)}."
    return entry({"role": "toolResult", "toolCallId": "c9", "toolName": "update_goal", "isError": False,
                  "details": {"goal": goal, "wait_id": "w-1", "waitToken": "t-1"},
                  "content": [{"type": "text", "text": text}]}, at=at(minutes))


def told(*entries):
    tracker = Tracker()
    for one in entries:
        tracker.note(one)
    return tracker.told()


def wait_of(*entries):
    said = told(*entries)
    return None if said is None or said.goal is None else said.goal.wait


# What says a wait.

def test_the_result_that_declares_a_wait_says_it_though_its_details_have_no_version():
    goal = told(declared()).goal
    assert (goal.state, goal.goal_id, goal.wait) == ("active", GOAL, WAIT)
    polled = held(intervalMs=600_000, remainingChecks=4, nextCheckAt=int(CHECK * 1000))
    assert wait_of(declared(wait=polled)) == Wait(UNTIL, CHECK)      # a wait that is checked meanwhile: its next check
    assert wait_of(declared(wait=held(signalled=True))) == WAIT


def test_any_goal_tools_result_says_the_wait_that_its_goal_is_in():
    for tool in sorted(goalstate.TOOLS):                             # get_goal in the middle of a wait, most of all
        said = result(tool=tool, status="active", scheduler=scheduler(wait=held()))
        assert wait_of(said) == WAIT, tool
    assert wait_of(result(tool="bash", status="active", scheduler=scheduler(wait=held()))) is None
    # Whatever the state beside it, and where the state's own time is first known by the same result
    stood = told(live(f"[PI GOAL BLOCKED goalId={GOAL}]\nObjective: ..."), result(scheduler=scheduler(wait=held())))
    assert (stood.goal.state, stood.goal.since, stood.goal.wait) == ("blocked", parse_ts("2026-12-05T03:34:01.399Z"), WAIT)
    other = declared()
    other["message"]["details"]["version"] = 2                       # another form of details: not read, as before
    assert told(other) is None
    bare = declared()
    del bare["message"]["details"]["goal"]
    assert told(bare) is None


def test_a_result_with_no_version_says_the_state_too_as_one_of_version_3_does():
    ready = declared(scheduler=scheduler("ready", "ready"))          # `continuation: {kind: "ready"}`: the same form
    goal = told(ready).goal
    assert (goal.state, goal.wait) == ("active", None)
    none = declared()
    none["message"]["details"]["goal"] = None
    assert told(declared(), none) == Told(None)                      # and that the session has none


@pytest.mark.parametrize("odd", [
    scheduler("idle", None), scheduler("ready", "ready"), scheduler("running", "ready", wait=held()),
    scheduler("claimed", "ready", wait=held()),
    scheduler("claimed", "wait", wait=held()), scheduler("running", "wait", wait=held()),   # a check of it runs: at work
    scheduler("interrupted", "wait", wait=held()), scheduler("idle", "wait", wait=held()),
    scheduler("waiting", "ready", wait=held()),                      # the phase without the decision
    scheduler("waiting", None, wait=held()), scheduler("waiting", "wait"),             # and with no wait
    scheduler("waiting", "wait", wait="soon"), scheduler("waiting", "wait", wait=[held()]),
    scheduler("waiting", "wait", wait=held() | {"deadline": "2026-12-05T04:50:00.000Z"}),
    scheduler("waiting", "wait", wait=held() | {"deadline": True}),
    scheduler("waiting", "wait", wait=held() | {"deadline": None}),
    scheduler("waiting", "wait", wait=held() | {"deadline": 8_640_000_000_000_000}),  # no time that C0.3 carries
    scheduler("waiting", "wait", wait=held() | {"deadline": float("nan")}),
    scheduler("Waiting", "wait", wait=held()), None, "waiting", ["waiting"], 7,
], ids=str)
def test_only_a_scheduler_that_is_waiting_by_its_decision_until_a_time_is_a_wait(odd):
    goal = told(declared(scheduler=odd)).goal
    assert (goal.state, goal.wait) == ("active", None)
    assert wait_of(declared(), declared(11, scheduler=odd)) is None  # and such a word ends a wait that stood


def test_a_next_check_that_is_no_time_is_none_and_the_wait_stands():
    for odd in ("soon", True, None, float("inf"), 8_640_000_000_000_000, [1]):
        assert wait_of(declared(wait=held(nextCheckAt=odd))) == WAIT, odd


# What ends it.

def test_the_next_word_of_the_goal_that_is_of_no_wait_ends_it():
    assert wait_of(declared(), event(30)) is None                    # woken, checked or resumed: the goal goes on
    assert wait_of(declared(), result(tool="get_goal", status="active", scheduler=scheduler("running", "ready"))) is None
    assert wait_of(declared(), result(tool="get_goal", status="active")) is None       # a goal with no scheduler
    assert wait_of(declared(), live(f"[PI GOAL ACTIVE goalId={GOAL}]\nObjective: ...")) is None   # a request went out
    paused = told(declared(), result(status="paused", updatedAt=at(51)))
    assert (paused.goal.state, paused.goal.wait) == ("paused", None)
    assert wait_of(declared(), focus(None, "unfocused")) is None and told(declared(), None) == Told(None)
    again = told(declared(), event(30), declared(31, wait=held(secs(55))))
    assert again.goal.wait == Wait(secs(55), None)                   # and a later wait is the wait


def test_the_state_goes_on_through_a_wait_with_the_time_at_which_it_began():
    began = told(result(), event(5), declared(10), event(30))
    assert (began.goal.state, began.goal.since, began.goal.wait) == ("active", secs(5), None)
    during = told(result(), event(5), declared(10)).goal
    assert (during.state, during.since, during.wait) == ("active", secs(5), WAIT)      # active since its resume


def test_the_tails_own_waiting_line_is_not_what_says_a_wait():
    # pi-goal-x's state block can say `Waiting: ...; deadline=...`: none of hera's 584 tails did, and it is not read
    block = f"[PI GOAL ACTIVE goalId={GOAL}]\nWaiting: {REASON}; wait_id=w-1; deadline={at(50)}.\nObjective: ..."
    assert wait_of(live(block)) is None and wait_of(declared(), live(block)) is None


def test_a_goal_chosen_again_within_one_read_is_in_the_wait_last_said_of_it():
    again = told(declared(), focus(None, "unfocused"), focus(GOAL, "selected"))
    assert (again.goal.state, again.goal.wait) == ("active", WAIT)


# Only the two times.

def test_nothing_of_the_waits_words_is_kept():
    goal = told(declared(wait=held(nextCheckAt=int(CHECK * 1000)))).goal
    assert [field.name for field in dataclasses.fields(goal)] == ["state", "since", "goal_id", "wait"]
    assert [field.name for field in dataclasses.fields(goal.wait)] == ["until", "next_check"]
    kept = json.dumps([dataclasses.astuple(goal), goal.served(ts)])
    assert not any(word in kept for word in (REASON, "w-1", "t-1", "o-1", "g-1"))
    assert REASON in json.dumps(declared())                          # which the record does hold


# From one read to the next.

def test_a_wait_stands_through_the_reads_that_tell_nothing_and_ends_by_a_word_of_the_goal():
    stood = Goal("active", secs(5), GOAL, WAIT)
    assert goalstate.kept(stood, None) == stood                      # a silent tail, a record not read
    assert goalstate.kept(stood, Told(None, GOAL)) == stood          # the same goal chosen again
    assert goalstate.kept(stood, told(event(30))) == Goal("active", secs(5), GOAL)     # it went on: since as known
    assert goalstate.kept(stood, told(event(30))).wait is None
    assert goalstate.kept(Goal("active", secs(5), GOAL), told(declared())) == stood    # shown as standing, in a wait
    later = goalstate.kept(stood, told(declared(31, wait=held(secs(55)))))
    assert (later.since, later.wait) == (secs(5), Wait(secs(55), None))
    assert goalstate.kept(stood, told(declared())) == stood
    assert goalstate.kept(stood, Told(None)) is None and goalstate.kept(None, told(declared())).wait == WAIT
    assert Goal("active", 1.0, GOAL, WAIT) != Goal("active", 1.0, GOAL)                # a wait is part of what is said


def test_the_reading_carries_the_wait_from_the_tail_and_from_further_back():
    assert judge(lines(header(), user(), declared()), whole=True).goal.wait == WAIT
    tail = lines(user("And then?"))
    assert judge(tail, whole=False).goal is None
    assert judge(tail, whole=False, earlier=lines(declared())).goal.wait == WAIT
    assert judge(lines(user(), event(30)), whole=False, earlier=lines(declared())).goal.wait is None
    saved = declared()
    assert pinative.goal_lines(lines(user(), saved, user())) == lines(saved)        # it may tell: it is taken


def test_a_first_read_finds_a_wait_that_lies_before_the_tail(tmp_path):
    write(tmp_path, raw=record(header(), declared(), *filler(), user()))
    assert read_local((tmp_path,), SID)[0].goal is None              # the tail alone holds no word of it
    reading = read_local((tmp_path,), SID, earlier=True)[0]
    assert reading == pinative.NONE and (reading.goal.state, reading.goal.wait) == ("active", WAIT)


def test_the_reader_keeps_a_wait_through_silent_tails_and_forgets_it_with_the_records_file(tmp_path):
    path = write(tmp_path, entries=[header(), user(), declared()])
    ctx, reader = reader_of([pi()], tmp_path)
    run(reader.refresh_local())
    assert reader.goals()[SID].wait == WAIT
    path.write_bytes(record(header(), user("And then?")))            # a tail that holds no word of the goal
    run(reader.refresh_local())
    assert reader.goals()[SID].wait == WAIT
    path.write_bytes(b"junk\n")                                      # a record that could not be read
    run(reader.refresh_local())
    assert reader.readings()[SID][0].state == "unknown" and reader.goals()[SID].wait == WAIT
    ctx.clock.t = UNTIL + 3 * 3600                                   # long past its deadline, with nothing after it
    path.write_bytes(record(header(), user("Still?")))
    run(reader.refresh_local())
    assert ctx.clock.now() > UNTIL and reader.goals()[SID] == Goal("active", None, GOAL, WAIT)   # as it was witnessed
    path.write_bytes(record(header(), user(), event(59)))
    run(reader.refresh_local())
    assert reader.goals()[SID] == Goal("active", None, GOAL)         # the goal went on
    path.write_bytes(record(header(), user(), declared()))
    run(reader.refresh_local())
    assert reader.goals()[SID].wait == WAIT
    write(tmp_path, name=NEWER, entries=[header(), user()], mtime=path.stat().st_mtime + 60)
    run(reader.refresh_local())
    assert reader.goals() == {}                                      # another file is the record: nothing of the old


def test_a_remote_sessions_wait_is_read_from_its_parts_lines_and_kept(tmp_path):
    far = {**part(user(), size=TAIL_BYTES + 1), "goal": [json.dumps(declared()), ""]}
    assert remote_readings(answered({SID: far}), {SID: None}, {})[SID][2].goal.wait == WAIT
    replies = {CLIO: {SID: far}}
    ctx, reader, calls = remote_reader(tmp_path, replies, sessions=[pi(host="clio")])
    run(reader.refresh_remotes())
    assert reader.goals()[SID].wait == WAIT
    replies[CLIO] = {SID: part(user(), size=TAIL_BYTES + 9)}         # read again, its tail silent of the goal
    run(reader.refresh_remotes())
    assert reader.goals()[SID].wait == WAIT
    replies[CLIO] = {SID: part(user(), event(40), size=TAIL_BYTES + 99)}
    run(reader.refresh_remotes())
    assert reader.goals()[SID].wait is None and reader.goals()[SID].state == "active"


# The fleet's row.

def test_the_row_serves_the_wait_beside_the_state_and_null_where_there_is_none(tmp_path):
    ctx = example_fleet(tmp_path).ctx
    since = parse_ts("2026-11-12T22:01:00.000Z")
    until, check = parse_ts("2026-11-12T23:30:00.000Z"), parse_ts("2026-11-12T22:40:00.000Z")
    ctx.pinative = Goals(**{LISTED_PI: Goal("active", since, GOAL)})
    plain = {"state": "active", "since": "2026-11-12T22:01:00.000Z", "wait": None}
    assert row(ctx)["goal"] == plain and list(row(ctx)["goal"]) == ["state", "since", "wait"]
    first = ctx.fleet.refresh(ctx.clock.now())["fleet_rev"]
    ctx.pinative.now[LISTED_PI] = Goal("active", since, GOAL, Wait(until, None))
    assert row(ctx)["goal"] == {**plain, "wait": {"until": "2026-11-12T23:30:00.000Z", "next_check": None}}
    assert list(row(ctx)["goal"]["wait"]) == ["until", "next_check"]
    assert ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 1          # a wait begun moves the revision
    ctx.pinative.now[LISTED_PI] = Goal("active", since, GOAL, Wait(until, check))
    assert row(ctx)["goal"]["wait"] == {"until": "2026-11-12T23:30:00.000Z", "next_check": "2026-11-12T22:40:00.000Z"}
    assert ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 2
    ctx.pinative.now[LISTED_PI] = Goal("active", since, GOAL)
    assert row(ctx)["goal"] == plain and ctx.fleet.refresh(ctx.clock.now())["fleet_rev"] == first + 3


def test_a_wait_past_its_time_is_served_as_it_was_witnessed(tmp_path):
    ctx = example_fleet(tmp_path).ctx
    until = ctx.clock.now() - 7200                                   # two hours ago, and no word of the goal since
    ctx.pinative = Goals(**{LISTED_PI: Goal("active", None, GOAL, Wait(until, until - 600))})
    assert row(ctx)["goal"] == {"state": "active", "since": None,
                                "wait": {"until": ts(until), "next_check": ts(until - 600)}}   # never `paused`


def test_a_wait_whose_time_cannot_be_carried_is_served_as_none(tmp_path):
    ctx = example_fleet(tmp_path).ctx
    ctx.pinative = Goals(**{LISTED_PI: Goal("active", None, GOAL, Wait(float("inf"), None))})
    assert row(ctx)["goal"] == {"state": "active", "since": None, "wait": None}
    ctx.pinative.now[LISTED_PI] = Goal("active", None, GOAL, Wait(ctx.clock.now() + 60, float("inf")))
    assert row(ctx)["goal"]["wait"] == {"until": ts(ctx.clock.now() + 60), "next_check": None}
