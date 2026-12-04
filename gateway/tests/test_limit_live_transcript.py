"""The transcript of the gateway's own executor against a real Claude Code (`fixtures/limit_menu_live.json`; the
contracts' C8.24): what `tests/test_limit_live.py` wrote on hera on 2026-12-04, held here at every run of the
suite, so that what the real run typed and what each of its looks read stays said."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors import limitbox
from agent_inbox.shape.limitmenu import LIMIT_RULE, typed

LIVE = json.loads((Path(__file__).parent / "fixtures" / "limit_menu_live.json").read_text())
RUNS = {run["name"]: run for run in LIVE["runs"]}
STOP = "Stop and wait for limit to reset"
# By run: the row that the pointer stood on at the tap, and the keys that the gateway typed for Stop, row 1. The
# menu's second row is none that the gateway knows: from it one arrow goes up to Stop, and from Stop none goes away.
ANSWERED = {"stop": (1, ["Enter"]), "moved": (2, ["Up", "Enter"])}
# By run: the answer's status, the receipt's state and code, what the tap's one look read, and the reading after.
REFUSED = {"answered-at-the-terminal": ("retrying", "no_box", None, ["none", None]),
           "narrowed": ("retrying", "other_box", "foot", ["unknown", "screen-unfit"]),
           "shortened": ("retrying", "other_box", "short", ["unknown", "screen-unfit"])}


def pointer(step):
    """The row that a look read the pointer on, in the menu whole."""
    assert step["does"] == "look" and step["unseen"] is None and isinstance(step["read"], list), step
    title, rows, at = step["read"]
    assert title == limitbox.TITLE and rows[0] == STOP and len(rows) == 2
    return at


def test_the_transcript_holds_the_six_runs_and_nothing_of_the_account():
    assert list(RUNS) == ["unknown-row", *ANSWERED, *REFUSED]
    text = json.dumps(LIVE)
    assert "/Users/" not in text and "/private/" not in text and "/nix/store" not in text and "@" not in text
    labels = {label for run in LIVE["runs"] for label, _ in run["item"]["options"]}
    assert {label for label in labels if typed(label)} == {STOP} and len(labels) == 2   # the other row's words are out


def test_every_run_read_the_real_menu_as_a_protected_poll_of_its_rows():
    for run in LIVE["runs"]:
        assert run["reading"] == ["pending", None] and run["hand"][0] == "typed: /rate-limit-options"
        assert run["item"] == {"kind": "poll", "ask": limitbox.TITLE, "risk": ["protected", LIMIT_RULE],
                               "options": [[STOP, True], [run["item"]["options"][1][0], False]]}
        assert run["transcript_unchanged"] is True                   # no answer wrote anything to the record


def test_a_row_that_the_gateway_does_not_know_was_refused_before_anything_was_typed():
    run = RUNS["unknown-row"]
    assert run["status"] == 422 and run["gateway"] == [] and run["receipt"] is None and run["audit"] == []
    assert run["item_after"] == ["open", "blocking", None] and run["after"]["read"][2] == 1   # the menu as it stood


@pytest.mark.parametrize("name", list(ANSWERED))
def test_a_run_that_answered_typed_its_keys_and_saw_the_menu_gone_at_two_looks(name):
    stood, keys = ANSWERED[name]
    run = RUNS[name]
    assert run["status"] == 202 and run["keys"] == keys
    assert run["receipt"] == {"state": "sent", "code": "menu_closed", "text": "Sent: the menu closed"}
    assert run["item_after"] == ["answered", None, "answered"]
    assert [(one["status"], one["arrows"], one["digits"]) for one in run["audit"]] == [
        ("calling", None, None), ("answered", len(keys) - 1, 0)]
    assert run["after"] == {"read": None, "at_prompt": True} and run["log"] == []


@pytest.mark.parametrize("name", list(ANSWERED))
def test_every_key_followed_a_look_that_showed_the_menu_whole_and_the_pointer_where_the_key_took_it(name):
    stood, keys = ANSWERED[name]
    steps = RUNS[name]["gateway"]
    assert all(step["by"] == "executor" for step in steps) and pointer(steps[0]) == stood
    at, enter = stood, next(n for n, step in enumerate(steps) if step.get("key") == "Enter")
    for before, step, after in zip(steps[:enter], steps[1:enter], steps[2:enter + 1]):
        if step["does"] != "key":
            continue
        assert pointer(before) == at                                 # the look before each arrow: whole, where it was
        at += 1 if step["key"] == "Down" else -1
        assert pointer(after) == at                                  # and the pointer seen moved by that one row
        assert 250 <= after["ms"] - step["ms"] <= 2000               # an arrow, then its look a settle later
    assert pointer(steps[enter - 2]) == pointer(steps[enter - 1]) == 1   # two looks before Enter: on Stop
    if not keys[:-1]:                                                # and with no arrow sent, a settle apart
        assert enter == 2 and 250 <= steps[1]["ms"] - steps[0]["ms"] <= 2000
    after = steps[enter + 1:]
    assert all(step["does"] == "look" and step["unseen"] is None for step in after)   # and no key after it
    assert [step["read"] for step in after[-2:]] == [None, None]     # the menu gone at two looks in a row
    assert all(isinstance(step["read"], list) for step in after[:-2])   # a look before those saw it there still
    assert [step["key"] for step in steps if step["does"] == "key"] == keys


def test_no_run_typed_anything_but_down_up_and_enter():
    typed_keys = {step["key"] for run in LIVE["runs"] for step in run["gateway"] if step["does"] == "key"}
    assert typed_keys == {"Up", "Enter"}                             # of Down, Up and Enter, the two that it needed
    assert all(step["does"] in ("look", "key") for run in LIVE["runs"] for step in run["gateway"])


@pytest.mark.parametrize("name", list(REFUSED))
def test_a_menu_gone_or_not_whole_at_the_tap_got_one_look_and_no_key(name):
    state, code, read, after = REFUSED[name]
    run = RUNS[name]
    assert run["status"] == 202 and run["keys"] == [] and run["audit"] == []
    assert (run["receipt"]["state"], run["receipt"]["code"]) == (state, code)
    assert [(step["does"], step["read"]) for step in run["gateway"]] == [("look", read)]
    assert run["log"] == [{"event": "native.stopped", "cause": code}] and run["reading_after"] == after
    assert run["after"]["read"] == read


def test_a_menu_answered_at_the_terminal_leaves_the_inbox_and_one_that_is_not_whole_stays():
    assert RUNS["answered-at-the-terminal"]["item_later"] == ["resolved_elsewhere", None, "answered_in_pane"]
    for name in ("narrowed", "shortened"):                           # a menu that cannot be read is no menu gone
        assert RUNS[name]["item_later"][0] == "delivering"
