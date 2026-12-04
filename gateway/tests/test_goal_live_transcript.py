"""The transcript of the gateway's own executor against a real Pi (`fixtures/goal_draft_live.json`; the contracts'
C8.23): what `tests/test_goal_live.py` wrote on hera on 2026-12-04, held here at every run of the suite, so that
what the real run typed and saw stays said, and so that the reader of today reads its real screens as it did then."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors import goalbox, native
from agent_inbox.executors.goalbox import Box
from agent_inbox.readers.pinative import goal_result_of
from tests.test_goal_reading import said

LIVE = json.loads((Path(__file__).parent / "fixtures" / "goal_draft_live.json").read_text())
RUNS = {run["name"]: run for run in LIVE["runs"]}
# By run: the row tapped, the keys that the gateway typed, the receipt's state and code, and what the record says.
ANSWERED = {
    "confirm": (1, ["Down", "Up", "Enter"], "goal_created", "created"),
    "tweak-confirm": (1, ["Down", "Up", "Enter"], "goal_changed", "tweaked"),
    "continue": (2, ["Down", "Enter"], "draft_kept", "continued"),
    "cancel": (3, ["Down", "Down", "Enter"], "draft_discarded", "cancelled"),
    "moved": (1, ["Up", "Up", "Enter"], "goal_created", "created"),
}
REFUSED = {"rows-cut": ("retrying", "other_box"), "hint-cut": ("retrying", "other_box"),
           "answered-at-the-terminal": ("refused", "changed")}


def looked(step):
    """What a look's screen shows of the dialog, the screen's first line being tmux's flags of the pane."""
    assert step["does"] == "look" and native.unseen(step["screen"]) is None
    return goalbox.read(step["screen"][1:])


def test_the_transcript_holds_the_nine_runs_and_only_made_up_words():
    assert list(RUNS) == [*ANSWERED, *REFUSED, "opened-narrow"]
    text = json.dumps(LIVE)
    assert "/Users/" not in text and "/private/" not in text and "/nix/store" not in text


@pytest.mark.parametrize("name", list(ANSWERED))
def test_a_run_that_answered_typed_its_rows_keys_and_the_record_confirmed_it(name):
    row, keys, code, came = ANSWERED[name]
    run = RUNS[name]
    assert run["reading"] == ["pending", None] and run["keys"] == keys
    assert (run["receipt"]["state"], run["receipt"]["code"]) == ("recorded", code)
    assert run["item_after"] == ["answered", None, "answered"] and run["came"] == came
    assert [(one["status"], one["arrows"]) for one in run["audit"]] == [("calling", None), ("answered", len(keys) - 1)]
    assert goal_result_of([json.dumps(said("call", run["result"]))], "call") == came   # as today's reader reads it
    assert goalbox.read(run["after"]) is None                        # and the dialog was gone afterwards


@pytest.mark.parametrize("name", list(ANSWERED))
def test_every_key_followed_a_look_that_showed_the_dialog_whole_and_the_pointer_where_the_key_took_it(name):
    row, keys, _, _ = ANSWERED[name]
    steps = RUNS[name]["gateway"]
    assert all(step["by"] == "executor" for step in steps) and steps[0]["does"] == "look"
    kind = "goal"
    at = looked(steps[0]).pointer
    assert at == (3 if name == "moved" else 1)
    for before, step, after in zip(steps, steps[1:], steps[2:] + [None]):
        if step["does"] != "key":
            continue
        assert looked(before) == Box(kind, at, True)                 # the look before each key: whole, and where it was
        if step["key"] == "Enter":
            assert at == row and after is None and steps[-3]["does"] == "look"   # two looks before it, and no key after
            assert looked(steps[-3]) == looked(steps[-2]) == Box(kind, row, True)
        else:
            at += 1 if step["key"] == "Down" else -1
            assert looked(after) == Box(kind, at, True)              # and the pointer seen moved by that one row
    assert [step["key"] for step in steps if step["does"] == "key"] == keys
    assert 250 <= steps[2]["ms"] - steps[1]["ms"] <= 2000            # an arrow, then its look a settle later


def test_no_run_typed_anything_but_down_up_and_enter():
    typed = {step["key"] for run in LIVE["runs"] for step in run["gateway"] if step["does"] == "key"}
    assert typed == {"Down", "Up", "Enter"}
    assert all(step["does"] in ("look", "key") for run in LIVE["runs"] for step in run["gateway"])


@pytest.mark.parametrize("name", list(REFUSED))
def test_a_run_that_must_type_nothing_typed_nothing(name):
    run = RUNS[name]
    assert run["keys"] == [] and run["audit"] == [] and run["reading"] == ["pending", None]
    assert (run["receipt"]["state"], run["receipt"]["code"]) == REFUSED[name]
    assert all(step["does"] == "look" for step in run["gateway"])
    if name == "answered-at-the-terminal":                           # the record said it: not even a look
        assert run["gateway"] == [] and run["item_after"] == ["resolved_elsewhere", None, "answered_in_pane"]
        assert run["came"] == "continued" and run["hand"][-2:] == ["key: Down", "key: Enter"]
    else:                                                            # one look, which showed a dialog not whole
        (look,) = run["gateway"]
        assert looked(look) == "hint" and run["came"] is None
        assert run["item_after"] == ["delivering", None, None]       # kept, as any answer of his is (C8.21)
        assert run["reading_after"] == ["unknown", "screen-unfit"]
        assert run["log"] == [{"event": "native.stopped", "cause": "other_box"}]


def test_the_two_cut_dialogs_are_the_real_ones():
    (short,) = RUNS["rows-cut"]["gateway"]
    assert " Confirm Goal Draft" in short["screen"] and not any(line.startswith("> 1.") for line in short["screen"])
    (narrow,) = RUNS["hint-cut"]["gateway"]
    assert "> 1. Confirm \u2014 create this goal now \u2605" in narrow["screen"]   # its rows are there, whole
    assert goalbox.HINT not in narrow["screen"] and goalbox.HINT[:50] in narrow["screen"]   # and its keys' line cut


def test_a_dialog_opened_in_a_narrow_pane_was_no_item():
    run = RUNS["opened-narrow"]
    assert run["reading"] == ["unknown", "screen-unfit"] and run["item"] is None and run["keys"] == []
    (look,) = run["gateway"]
    assert look["by"] == "reader" and looked(look) == "hint"
    assert run["log"] == [{"event": "pinative.goal_unseen", "cause": "hint"}]
