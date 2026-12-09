"""What the gateway's own executor did to a REAL Codex's dialog (the contracts' C8.27), held at every run of the
suite: `fixtures/codex_live.json` is the transcript of `test_codex_live.py`, run by hand against Codex CLI 0.172.0
under a scripted provider, with no model: the question's runs on 2026-12-06, the approvals' on 2026-12-08, when
a patch's two forms were added to them (CC-172). The live run itself is repeated only where it is asked for; this
holds what it showed."""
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


# The approvals (C8.28).

APPROVALS = {one["run"]: one for one in LIVE["approvals"]}


def approval_keys(name):
    return [step["key"] for step in APPROVALS[name]["steps"] if step["does"] == "key"]


def approval_looks(name):
    return [step["shows"] for step in APPROVALS[name]["steps"] if step["does"] == "look"]


def test_no_key_but_one_arrow_at_the_most_and_enter_was_sent_to_an_approval():
    for run in LIVE["approvals"]:
        sent = [step["key"] for step in run["steps"] if step["does"] == "key"]
        assert set(sent) <= {"Down", "Up", "Enter"} and len(sent) <= 2 and sent.count("Enter") <= 1, run["run"]
        assert sent[-1:] in ([], ["Enter"]), run["run"]              # and no key after Enter


def test_yes_took_no_arrow_and_no_went_round_to_the_last_row():
    assert approval_keys("yes") == ["Enter"] and approval_looks("yes")[:2] == [1, 1]
    assert APPROVALS["yes"]["said"] == "ran" and APPROVALS["yes"]["receipt"][0] in ("recorded", "sent")
    assert approval_keys("no") == ["Up", "Enter"]
    assert approval_looks("no")[:3] == [1, 3, 3]                     # from the first row to the third, never the second
    assert APPROVALS["no"]["receipt"] == ["recorded", None] and APPROVALS["no"]["said"] == "aborted"


def test_a_chat_while_the_dialog_stood_was_refused_with_nothing_typed():
    chat = APPROVALS["a chat while the dialog stands"]
    assert chat["receipt"] == ["refused", "working"] and chat["steps"] == []


def test_two_calls_that_waited_together_got_no_item_and_no_key():
    """The review of CC-172: a command whose own lines drew a patch's dialog, beside a patch of that file. The
    gateway looked at each dialog, saw it whole, tied it to no call, and sent nothing."""
    two = APPROVALS["two calls of one message"]
    assert two["receipt"] == ["unread", "several"] and two["said"] == "answered at the terminal" and two["audit"] == []
    assert two["order"] in (["patch", "command"], ["command"])       # whichever dialog Codex showed first
    assert approval_keys("two calls of one message") == []
    assert approval_looks("two calls of one message") and set(approval_looks("two calls of one message")) == {1}
    assert "first of two" not in APPROVALS and "second of two" not in APPROVALS


def test_a_patch_was_answered_in_both_forms_of_its_dialog():
    """CC-172: which form a file's path is drawn in goes by its length against the pane's width, and the run
    says what the real screen drew before each tap: the paths on their label's own line, and those under it."""
    assert [one["run"] for one in LIVE["approvals"]][4:7] == ["a patch", "a patch of a long path",
                                                             "a patch of both forms"]
    assert [APPROVALS[name]["forms"] for name in ("a patch", "a patch of a long path", "a patch of both forms")] == [
        [1, 0], [0, 1], [1, 1]]
    for name in ("a patch", "a patch of a long path"):               # a Yes: no arrow, and the file was written
        assert approval_keys(name) == ["Enter"] and approval_looks(name)[:2] == [1, 1]
        assert APPROVALS[name]["said"] == "applied" and APPROVALS[name]["receipt"][0] in ("recorded", "sent")
    both = APPROVALS["a patch of both forms"]                        # a No: round to the last row, and nothing written
    assert approval_keys("a patch of both forms") == ["Up", "Enter"]
    assert approval_looks("a patch of both forms")[:3] == [1, 3, 3]
    assert both["receipt"] == ["recorded", None] and both["said"] == "aborted"
    assert all("forms" not in one for one in LIVE["approvals"] if "patch" not in one["run"])


def test_a_dialog_cut_by_a_short_pane_got_no_key():
    short = APPROVALS["a short pane"]
    assert approval_keys("a short pane") == [] and short["receipt"] == ["retrying", "other_box"]
    assert approval_looks("a short pane") == ["cut"] and len(LIVE["approvals"]) == 8
