"""What stands of a Pi session's goal from one read of its record to the next, and which of a record's lines may
tell of one (the contracts' C8.26; CC-143). A record's tail holds only its last bytes, so a read may say less
than was witnessed: a tail that says nothing of a goal is no record that says that there is none. Measured on
hera on 2026-12-04, read-only and by codes: of eleven sessions whose records said a goal's state, the tail alone
said it for six, and not for one of the three that were blocked."""
import json

import pytest

from agent_inbox.readers import goalstate
from agent_inbox.readers.goalstate import Goal, Told, Tracker
from tests.test_goal_state import GOAL, focus, live, result
from tests.test_pinative import ask, assistant, entry, header

OTHER = "another-goal"
BLOCKED = Goal("blocked", 100.0, GOAL)


def told(*entries):
    tracker = Tracker()
    for one in entries:
        tracker.note(one)
    return tracker.told()


# What a read's lines told.

def test_lines_that_say_nothing_of_a_goal_told_nothing_and_any_word_of_one_told_something():
    assert told() is None and told(header(), assistant(ask()), entry({"role": "user", "content": "Go on."})) is None
    said = told(result())
    assert said.goal.state == "blocked" and said.goal.goal_id == GOAL and said.focus is None
    none = result()
    none["message"]["details"]["goal"] = None
    assert told(none) == Told(None) and told(result(), none) == Told(None)        # the session has none
    assert told(focus(None, "unfocused")) == Told(None) and told(result(), focus(None, "cleared")) == Told(None)
    assert told(None) == Told(None) and told(result(), None) == Told(None)       # a line that could not be read
    assert told(result(status="Blocked")) == Told(None)                           # a word that is no state


def test_a_focus_on_a_goal_whose_state_the_lines_do_not_say_names_that_goal():
    assert told(focus(GOAL, "selected")) == Told(None, GOAL)
    assert told(result(), focus(OTHER, "selected")) == Told(None, OTHER)          # another than the one spoken of
    assert told(focus(GOAL, "selected"), focus(OTHER, "migrated")) == Told(None, OTHER)
    same = told(result(), focus(GOAL, "selected"))
    assert same.goal.state == "blocked" and same.focus is None                    # the same: its state stands
    spoken = told(focus(OTHER, "selected"), result(id=OTHER))
    assert spoken.goal.goal_id == OTHER and spoken.focus is None                  # spoken of since
    none = result()
    none["message"]["details"]["goal"] = None
    for after in (focus(None, "unfocused"), None, result(status="Blocked"), focus(None, "completed"), none):
        assert told(focus(GOAL, "selected"), after).focus is None, after
    for odd in (7, "a b", "", "x" * 129, ["x"], {"a": 1}):                        # no id of a goal's form: none named
        assert told(focus(odd, "selected")) == Told(None), odd


def test_a_goal_focused_on_again_within_one_read_is_in_the_state_last_said_of_it():
    # Blocked, /goal-unfocus, and the same goal chosen again: the record's last word of it was the block
    again = told(result(), focus(None, "unfocused"), focus(GOAL, "selected"))
    assert (again.goal.state, again.goal.goal_id, again.focus) == ("blocked", GOAL, None)
    assert again.goal.since == told(result()).goal.since
    between = told(result(), focus(OTHER, "selected"), result(id=OTHER, status="paused"), focus(GOAL, "selected"))
    assert (between.goal.state, between.goal.goal_id) == ("blocked", GOAL)   # whatever another goal did meanwhile
    back = told(result(), result(id=OTHER, status="paused"), focus(GOAL, "selected"), focus(OTHER, "selected"))
    assert (back.goal.state, back.goal.goal_id) == ("paused", OTHER)
    newer = told(result(), result(status="paused"), focus(None, "unfocused"), focus(GOAL, "selected"))
    assert newer.goal.state == "paused"                               # the last word of it, not the first
    # After a line that could not be read, or a word that is none, nothing said before it is known of any goal
    assert told(result(), None, focus(GOAL, "selected")) == Told(None, GOAL)
    assert told(result(), result(status="Blocked"), focus(GOAL, "selected")) == Told(None, GOAL)
    assert told(result(), {**focus(GOAL, "selected"), "data": "x"}, focus(GOAL, "selected")) == Told(None, GOAL)
    assert told(result(), focus(None, "unfocused"), focus(OTHER, "selected")) == Told(None, OTHER)   # one never spoken of


# What stands after a read.

def test_what_a_read_told_stands_and_nothing_told_leaves_what_stood():
    paused = Goal("paused", 200.0, GOAL)
    assert goalstate.kept(None, None) is None and goalstate.kept(BLOCKED, None) == BLOCKED   # a tail that says nothing
    assert goalstate.kept(None, Told(BLOCKED)) == BLOCKED and goalstate.kept(BLOCKED, Told(paused)) == paused
    assert goalstate.kept(BLOCKED, Told(None)) is None               # the record says none, or nothing is known now
    assert goalstate.kept(None, Told(None)) is None and goalstate.kept(None, Told(None, GOAL)) is None


def test_a_focus_on_the_goal_that_stood_leaves_its_state_and_on_another_leaves_none():
    assert goalstate.kept(BLOCKED, Told(None, GOAL)) == BLOCKED
    assert goalstate.kept(BLOCKED, Told(None, OTHER)) is None


def test_a_state_that_a_read_shows_only_as_standing_keeps_the_time_it_was_known_to_begin():
    standing = Goal("blocked", None, GOAL)
    assert goalstate.kept(BLOCKED, Told(standing)).since == 100.0
    assert goalstate.kept(standing, Told(standing)).since is None
    assert goalstate.kept(BLOCKED, Told(Goal("blocked", 300.0, GOAL))).since == 300.0        # begun anew, by the record
    assert goalstate.kept(BLOCKED, Told(Goal("paused", None, GOAL))).since is None            # another state
    assert goalstate.kept(BLOCKED, Told(Goal("blocked", None, OTHER))).since is None          # another goal
    # A completion that the read shows by its focus entry alone, which names no goal: the goal that was complete
    done = Goal("complete", 400.0, GOAL)
    again = goalstate.kept(done, Told(Goal("complete", None)))
    assert (again.since, again.goal_id) == (400.0, GOAL)
    assert goalstate.kept(BLOCKED, Told(Goal("complete", None))) == Goal("complete", None)


# Which lines may tell.

def test_a_line_may_tell_of_a_goal_where_it_names_one_of_the_four_kinds_as_its_own_member():
    telling = [*(result(tool=name) for name in sorted(goalstate.TOOLS)), live(f"[PI GOAL BLOCKED goalId={GOAL}]"),
               focus(GOAL, "created"),
               {"type": "custom_message", "customType": goalstate.EVENT, "details": {"status": "active"}}]
    silent = [entry({"role": "user", "content": "Go on."}), assistant(ask()), header(),
              entry({"role": "assistant", "content": [{"type": "toolCall", "name": "update_goal"}]}),   # the call
              result(tool="bash"), result(tool="update_goals"), result(tool="my_get_goal"),
              {"type": "custom", "customType": "pi-goal-draft"}, {"type": "custom", "customType": "x-pi-goal-event"},
              {"type": "custom", "customType": "pi-goal-focused"}, {"type": "custom", "customType": "pi-goal-live"},
              {"type": "custom", "name": goalstate.EVENT, "toolCall": "update_goal"},   # the words, under other keys
              *(entry({"role": "user", "content": json.dumps(one)}) for one in telling)]   # and each, quoted in a text
    for compact in (False, True):
        more = {"separators": (",", ":")} if compact else {}
        for one in telling:
            text = json.dumps(one, **more)
            assert goalstate.may_tell(text) and goalstate.may_tell(text.encode()), text
        for one in silent:
            text = json.dumps(one, **more)
            assert not goalstate.may_tell(text) and not goalstate.may_tell(text.encode()), text


def test_every_entry_that_the_tracker_reads_a_word_of_is_a_line_that_may_tell():
    from tests.test_goal_state import OFF, RUNS
    for run in (*RUNS.values(), *OFF.values()):
        for one in run["entries"]:
            tracker = Tracker()
            tracker.note(one)
            if tracker.told() is not None:
                assert goalstate.may_tell(json.dumps(one)) and goalstate.may_tell(json.dumps(one, separators=(",", ":")))
