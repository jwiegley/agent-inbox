"""The transcript of the gateway's own reader and executor against a real Pi with the real pi-warden
(`fixtures/warden_live.json`; John's word of 2026-12-04): what `tests/test_warden_live.py` wrote on hera on
2026-12-04, held here at every run of the suite, so that what the real run typed and saw stays said, and so that
the reader of today reads its real screens as it did then."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors import native, wardenbox
from agent_inbox.executors.nativewarden import DECLINED, outcome_of
from agent_inbox.executors.wardenbox import NO, YES, Box
from agent_inbox.shape.wardendialog import WARDEN_DIALOG_RULE
from agent_inbox.shape.wardenhold import APPROVES, DECLINES, WARDEN_RULE
from agent_inbox.vocab import NATIVE_NOT_SENT

LIVE = json.loads((Path(__file__).parent / "fixtures" / "warden_live.json").read_text())
RUNS = {run["name"]: run for run in LIVE["runs"]}
# By run: the row tapped, the row that the pointer stood on, the keys that the gateway typed, and the receipt.
ANSWERED = {
    "yes": (YES, YES, ["Enter"], ("recorded", None)),
    "no": (NO, YES, ["Down", "Enter"], ("recorded", None)),
    "moved": (YES, NO, ["Up", "Enter"], ("recorded", None)),
    "yes-slow": (YES, YES, ["Enter"], ("sent", "dialog_closed")),
    "two-first": (YES, YES, ["Enter"], ("sent", "dialog_closed")),
    "two-second": (NO, YES, ["Down", "Enter"], ("recorded", None)),
    "write-no": (NO, YES, ["Down", "Enter"], ("recorded", None)),
}
REFUSED = {"rows-cut": ("retrying", "other_box"), "answered-at-the-terminal": ("refused", "changed")}
CHAT = ("chat-into-dialog", "chat-after-the-turn")
STEER = ("steer-decline", "steer-approve")


def looked(step):
    """What a look's screen shows of the dialog, the screen's first line being tmux's flags of the pane."""
    assert step["does"] == "look" and native.unseen(step["screen"]) is None
    return wardenbox.read(step["screen"][1:])


def test_the_transcript_holds_the_fourteen_runs_and_only_made_up_words():
    assert list(RUNS) == [*ANSWERED, *REFUSED, "demo", *CHAT, *STEER]
    text = json.dumps(LIVE)
    assert not any(word in text for word in ("/Users/", "/private/", "/nix/store", "pytest-of-"))


@pytest.mark.parametrize("name", list(ANSWERED))
def test_a_run_that_answered_typed_its_rows_keys_and_said_what_came_of_it(name):
    row, _, keys, said = ANSWERED[name]
    run = RUNS[name]
    assert run["reading"] == ["pending", None] and run["keys"] == keys
    assert (run["receipt"]["state"], run["receipt"]["code"]) == said
    assert run["item_after"] == ["answered", None, "answered"] and run["log"] == []
    assert [(one["status"], one["arrows"]) for one in run["audit"]] == [("calling", None), ("answered", len(keys) - 1)]
    assert run["item"]["risk"] == {"level": "protected", "rule": WARDEN_DIALOG_RULE, "context_word": None}
    assert run["item"]["options"] == [["Yes", None], ["No", None]]
    assert run["item"]["ask"] == ("warden: allow this write call?" if name == "write-no" else
                                  "warden: allow this bash call?")


@pytest.mark.parametrize("name", list(ANSWERED))
def test_every_key_followed_a_look_that_showed_the_calls_dialog_whole_and_no_key_followed_enter(name):
    row, stood, keys, _ = ANSWERED[name]
    steps = RUNS[name]["gateway"]
    assert all(step["by"] == "executor" for step in steps) and steps[0]["does"] == "look"
    first = looked(steps[0])
    assert isinstance(first, Box) and first.pointer == stood
    enter = next(at for at, step in enumerate(steps) if step.get("key") == "Enter")
    assert all(step["does"] == "look" for step in steps[enter + 1:]) and len(steps) > enter + 2   # looks, and no key
    assert looked(steps[enter - 1]) == Box(first.tool, row, first.said)   # the look before Enter: the same, on the row
    for at, step in enumerate(steps[:enter]):
        if step["does"] == "key":                                    # the one arrow: from a whole dialog to its row
            assert looked(steps[at - 1]) == first and looked(steps[at + 1]) == Box(first.tool, row, first.said)
            assert step["key"] == ("Up" if row == YES else "Down") and looked(steps[at + 2]).pointer == row
            assert 250 <= steps[at + 1]["ms"] - step["ms"] <= 2000   # and its look a settle later
    assert [step["key"] for step in steps if step["does"] == "key"] == keys and len(keys) <= 2
    assert sum(step["does"] == "look" for step in steps[:enter]) >= 2    # two looks at the least before Enter


def test_no_run_typed_anything_but_down_up_and_enter():
    typed = {step["key"] for run in LIVE["runs"] for step in run["gateway"] if step["does"] == "key"}
    assert typed == {"Down", "Up", "Enter"}
    assert all(step["does"] in ("look", "key") for run in LIVE["runs"] for step in run["gateway"])


def test_what_each_answer_came_to_is_what_the_record_and_the_screen_then_said():
    assert RUNS["yes"]["results"] == [[False, True, "Removing victim.txt\n"]] and RUNS["yes"]["victim_there"] is False
    declined = RUNS["no"]["results"][-1]
    assert declined[:2] == [True, False] and declined[2].startswith(DECLINED.format(tool="bash"))
    assert RUNS["no"]["victim_there"] is True
    assert outcome_of(NO, "bash", declined[2], True) == ("answered", None)
    slow = RUNS["yes-slow"]                                          # the command still ran: no result in the record
    assert slow["results"] == [] and slow["victim_there"] is False
    assert [looked(step) for step in slow["gateway"][3:]] == [None, None]    # the dialog seen gone, twice
    write = RUNS["write-no"]
    assert write["item"]["command"]["text"] == "write ../outside/existing.txt (outside the project)"
    assert write["outside_text"] == "made-up scratch content, outside the project\n"
    assert write["results"][-1][2].startswith(DECLINED.format(tool="write"))


def test_the_second_dialog_of_two_held_calls_got_no_key_from_the_answer_to_the_first():
    first, second = RUNS["two-first"], RUNS["two-second"]
    between, other = (looked(step) for step in first["gateway"][3:])   # the two looks after the one Enter
    assert between is None                                           # 10 ms after it: between the two dialogs
    assert isinstance(other, Box) and other.said[0] == "git clean -fdx" and other.pointer == YES   # then the other's
    assert first["results"] == [] and first["victim_there"] is True  # nothing ran yet: both results wait
    assert wardenbox.read(first["after"]) == other                   # as it opened, untouched
    assert second["item"]["command"]["text"] == "git clean -fdx" and second["keys"] == ["Down", "Enter"]
    assert [one[:2] for one in second["results"]] == [[False, True], [True, False]]   # the first ran, the second not


def test_a_cut_dialog_and_one_answered_at_the_terminal_got_no_key():
    cut = RUNS["rows-cut"]
    assert cut["keys"] == [] and cut["audit"] == [] and cut["victim_there"] is True
    (look,) = cut["gateway"]
    assert looked(look) in ("hint", "foot") and " warden: allow this bash call?" in look["screen"]
    assert (cut["receipt"]["state"], cut["receipt"]["code"]) == REFUSED["rows-cut"]
    assert cut["item_after"] == ["delivering", None, None]           # kept, as any answer of his is (C8.21)
    assert cut["reading_after"] == ["unknown", "screen-unfit"] and cut["unread_after_a_minute"] == ["dialog_unread"]
    assert cut["log"] == [{"event": "native.stopped", "cause": "other_box"}]
    gone = RUNS["answered-at-the-terminal"]
    assert gone["gateway"] == [] and gone["audit"] == [] and gone["hand"][-2:] == ["key: Down", "key: Enter"]
    assert (gone["receipt"]["state"], gone["receipt"]["code"]) == REFUSED["answered-at-the-terminal"]
    assert gone["item_after"] == ["resolved_elsewhere", None, "answered_in_pane"] and gone["victim_there"] is True


def test_the_look_alike_of_warden_test_was_never_looked_at_and_made_no_item():
    demo = RUNS["demo"]
    assert demo["reading"] == ["none", None] and demo["item"] is None and demo["gateway"] == []
    assert wardenbox.read(demo["after"]) == "head"                   # and today's reader refuses it as it stood


def test_a_message_from_the_chat_screen_typed_nothing_into_the_dialog_and_went_through_once_the_turn_was_over():
    into, after = (RUNS[name] for name in CHAT)
    # The dialog stood, the reader had kept nothing of it yet or a call at work: both messages refused by the record, as
    # the rule was until CC-235 (his words now meet the dialog by the pane alone: test_warden_live.py)
    assert into["reading"] == ["none", None] and into["item"] is None and into["gateway"] == []
    assert [(said["state"], said["line"], said["gateway"]) for said in into["chats"]] == 2 * [
        ("held_unsent", NATIVE_NOT_SENT["working"], [])]
    assert into["log"] == 2 * [{"event": "conductor.mid_call", "cause": None}]
    assert into["typed_by_agent_deck"] == [] and into["results"] == [] and into["victim_there"] is True
    box = wardenbox.read(into["after"])                              # as it opened: one Enter from its Yes
    assert isinstance(box, Box) and box.pointer == YES and box.said[0] == "git clean -fd"
    # The same route with the turn over: the pane looked at, the message typed, and Pi took it as a prompt
    (said,) = after["chats"]
    assert said["state"] == "sent" and said["gateway"][0] == "look" and set(said["gateway"]) == {"look"}
    assert after["typed_by_agent_deck"] == ["Thank you."] and " Thank you." in after["after"]
    assert after["log"] == [] and wardenbox.read(after["after"]) is None and after["victim_there"] is True


def test_the_holds_two_messages_did_what_they_say_under_the_real_pi_warden():
    decline, approve = (RUNS[name] for name in STEER)
    for run in (decline, approve):
        assert run["reading"] == ["pending", None] and run["gateway"] == [] and run["keys"] == []   # the record alone
        assert run["item"]["ask"] == "pi-warden held a bash call"
        assert run["item"]["command"] == {"text": "git clean -fd", "warning": None, "clipped": False}
        assert run["item"]["risk"] == {"level": "protected", "rule": WARDEN_RULE, "context_word": None}
        assert [label for label, _ in run["item"]["options"]] == ["Approve", "Decline"]
    yes, no = (said.removeprefix("Sends: ") for _, said in decline["item"]["options"])
    assert (decline["sent"], approve["sent"]) == (no, yes)
    assert APPROVES.search(yes) and not DECLINES.search(yes) and DECLINES.search(no) and not APPROVES.search(no)
    # After Decline the scripted agent retried the call all the same, and pi-warden held it again.
    assert [one[:2] for one in decline["results"]] == [[True, False], [True, False]]
    assert all(one[2].startswith("pi-warden held this bash call before it ran: ") for one in decline["results"])
    assert decline["victim_there"] is True
    # After Approve its retry ran.
    assert approve["results"][-1] == [False, True, "Removing victim.txt\n"] and approve["victim_there"] is False
    assert "It was held again. Shall I?" in approve["item"]["context"]   # the second hold's own item
