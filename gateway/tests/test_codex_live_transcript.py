"""What the gateway's own executor did to a REAL Codex's dialog (the contracts' C8.27), held at every run of the
suite: `fixtures/codex_live.json` is the transcript of `test_codex_live.py`, run by hand on 2026-12-06 against
Codex CLI 0.172.0 under a scripted provider, with no model. The live run itself is repeated only where it is asked
for; this holds what it showed."""
import json
from pathlib import Path

LIVE = json.loads((Path(__file__).parent / "fixtures" / "codex_live.json").read_text())
RUNS = {one["run"]: one for one in LIVE["runs"]}


def keys(name):
    return [step["key"] for step in RUNS[name]["steps"] if step["does"] == "key"]


def test_the_transcript_is_of_the_version_that_the_readers_were_captured_from():
    assert LIVE["codex"] == "0.172.0" and len(RUNS) == 5


def test_no_key_but_an_arrow_or_enter_was_sent_and_none_after_enter():
    for run in LIVE["runs"]:
        sent = [step["key"] for step in run["steps"] if step["does"] == "key"]
        assert set(sent) <= {"Down", "Up", "Enter"} and sent.count("Enter") <= 1, run["run"]
        if "Enter" in sent:
            after = run["steps"][[step.get("key") for step in run["steps"]].index("Enter") + 1:]
            assert all(step["does"] == "process" for step in after), run["run"]   # the record's reads alone


def test_every_key_follows_a_look_that_showed_the_dialog_whole_and_each_arrow_was_seen_to_land():
    for run in LIVE["runs"]:
        shown = None
        for step in run["steps"]:
            if step["does"] == "look":
                shown = step["shows"]
            elif step["does"] == "key":
                assert isinstance(shown, int), run["run"]            # a row's number: the dialog whole
    assert [step["shows"] for step in RUNS["second option"]["steps"] if step["does"] == "look"] == [1, 2, 2]
    assert [step["shows"] for step in RUNS["pointed option"]["steps"] if step["does"] == "look"] == [1, 2, 1, 1]
    assert [step["shows"] for step in RUNS["from the client's own row"]["steps"] if step["does"] == "look"] == [
        4, 3, 2, 2]


def test_each_tap_typed_what_its_option_needed_and_the_record_confirmed_it():
    assert keys("second option") == ["Down", "Enter"]
    assert keys("pointed option") == ["Down", "Up", "Enter"]
    assert keys("from the client's own row") == ["Up", "Up", "Enter"]
    for name, said in (("second option", {"colour": ["Green"]}),
                       ("pointed option", {"colour": ["Blue (Recommended)"]}),
                       ("from the client's own row", {"plan": ["Quick plan"]})):
        assert RUNS[name]["receipt"] == ["recorded", None] and RUNS[name]["said"] == said
        assert [one[0] for one in RUNS[name]["audit"]] == ["calling", "answered"]


def test_a_question_answered_at_the_terminal_and_a_dialog_that_a_narrow_pane_wrapped_got_no_key():
    first = RUNS["answered at the terminal first"]
    assert keys(first["run"]) == [] and first["receipt"] == ["refused", "changed"] and first["audit"] == []
    assert not any(step["does"] == "look" for step in first["steps"])   # the record alone ended it
    narrow = RUNS["a narrowed pane"]
    assert keys(narrow["run"]) == [] and narrow["receipt"] == ["retrying", "other_box"] and narrow["said"] is None
    assert [step["shows"] for step in narrow["steps"] if step["does"] == "look"] == ["foot"]


def test_the_record_was_found_by_the_look_at_the_sessions_own_process_before_every_read():
    for run in LIVE["runs"]:
        process = [step["program"] for step in run["steps"] if step["does"] == "process"]
        assert process[:3] == ["tmux", "ps", "lsof"] and len(process) % 3 == 0, run["run"]
        assert all(step["ok"] for step in run["steps"] if step["does"] == "process")
