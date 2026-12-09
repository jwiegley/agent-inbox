"""One Confirm for a task list's whole review (C8.29; CC-176; John's answer of 2026-12-08, J195): his one answer
to the review's item, and the gateway turns every page that is left, a key a page. Before EACH Enter the record
is read afresh and the pane looked at, and the page that stands must be the page that the item's content makes
at that place, line for line, at the expected number, the pointer on its first row; anything else ends the walk
with no further key. `Keep current tasks` is one Enter on the page that stands.

The terminal shows the real captures, one after another as the keys moved the real dialog (`tests.goalpanes`);
the session's file is a real file of the test's."""
import dataclasses
import json
import logging

import pytest

from agent_inbox import redelivery, settings
from agent_inbox.executors import native, nativegoalask, ownsubmit, tasksbox
from agent_inbox.readers import pinative
from agent_inbox.readers.goaldialogs import PAGE_CALL, TASKS_CALL, ReviewAsked
from agent_inbox.shape import goalask
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.vocab import RECEIPTS
from tests.goalpanes import (ALLWIDE_KEYS, ALLWIDE_SET, FIRST_KEYS, KEPT, OWN, SET, THIRTY, WIDE, focused, goal_said,
                             paged, tasks)
from tests.helpers import run
from tests.test_goal_ask_answer import T0, argvs, made, read, state, stopped
from tests.test_native_answer import answer, receipt, records
from tests.test_piasks import SID

REVIEW = native_id(SID, TASKS_CALL + "s1")
STOPPED = "Stopped at page {n} of {m}: nothing was confirmed. Finish at the terminal, or answer again"
LONG_KEYS = {**{f"long-{page}": {"Enter": f"long-{page + 1}"} for page in range(1, 18)},
             "long-18": {"Enter": "Task list set and confirmed. 30 tasks. (blockCompletion enabled)"}}
LONG_PAGES = {name: paged(name) for name in ("long-1", "long-2", "long-3", "long-4", "long-5", "long-17", "long-18")}


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def review(tmp_path, at="first-1", block=None, keys=FIRST_KEYS, before=(focused(),), **more):
    """A context whose engine has made the one item of the review that the session's pane shows at `at`."""
    ctx, pane, item = made(tmp_path, block or tasks("s1", change_summary="First plan"), keys, at, draft=False,
                           screens=paged, before=before, **more)
    assert item["id"] == REVIEW and [one["label"] for one in item["options"]] == [
        "Confirm task list", "Keep current tasks"]
    return ctx, pane, item


def drawn(pane, change):
    """Show, in place of the pane's page, the same page with `change` made to its lines."""
    pane.lines = change(pane.screens(pane.at, pane.size))


def keys_sent(pane):
    return [argv[-1] for argv in argvs(pane) if argv[2] == "send-keys"]


def rows_down(name):
    """The page `name`, not the last, as it shows with the pointer on its second row: no capture holds one of
    a later page, so its rows, the pointed one with its description under it, are drawn as the captured first
    page's are with the pointer there."""
    page, down = paged(name), paged("first-1-down")
    to, of = (next(n for n, line in enumerate(lines) if "Next page" in line) for lines in (page, down))
    shown = [*page[:to], *down[of:of + 3], *page[to + 3:]]
    box, was = tasksbox.read(shown), tasksbox.read(page)
    assert (box.pointer, was.pointer) == (2, 1) and (box.page, box.pages, box.body) == (was.page, was.pages, was.body)
    return shown


# The walk.

def test_one_confirm_turns_every_page_and_the_last_ones_is_recorded_by_the_tools_own_result(tmp_path):
    ctx, pane, item = review(tmp_path)
    status, _ = answer(ctx, item, "1")
    assert status == 202 and pane.keys == ["Enter"] * 3 and pane.at is None
    assert pane.entries[-1]["message"]["content"][0]["text"] == SET
    assert receipt(ctx) | {"at": None} == {"state": "recorded", "code": None, "text": "\u2713 Recorded", "at": None}
    assert state(ctx, REVIEW) == ("answered", None, "answered")
    assert [(one["status"], one.get("reason"), one.get("arrows"), one.get("enters")) for one in records(ctx)] == [
        ("calling", None, None, None), ("answered", None, 0, 3)]
    assert set(keys_sent(pane)) == {"Enter"}                                   # and no other key, ever


def test_before_each_enter_the_record_is_read_and_the_pane_looked_at(tmp_path, monkeypatch):
    ctx, pane, item = review(tmp_path)
    order = []
    reads = pinative.read_record

    def read_record(*args, **more):
        order.append("read")
        return reads(*args, **more)
    monkeypatch.setattr(pinative, "read_record", read_record)
    local = pane.local

    async def run_text(argv, **more):
        order.append("look" if argv[2] == "display-message" else argv[-1])
        return await local(argv, **more)
    ctx.run_text = run_text
    answer(ctx, item, "1")
    enters = [at for at, step in enumerate(order) if step == "Enter"]
    assert len(enters) == 3
    for at in enters:                           # the record, then the pane, then the key, and nothing between them
        assert order[at - 2:at] == ["read", "look"], order
    assert order[:2] == ["read", "look"] and "Down" not in order and "Up" not in order


def test_a_long_review_over_the_goals_own_tasks_is_walked_from_the_page_that_stands(tmp_path, monkeypatch):
    """The captures hold pages 1 to 5, 17 and 18 of the eighteen: the walk is run from each end of them."""
    monkeypatch.setattr("tests.goalpanes.paged", lambda name, size="120x50": LONG_PAGES[name])
    ctx, pane, item = review(tmp_path, "long-17", tasks("s1", THIRTY, change_summary="A long plan"), LONG_KEYS,
                             before=(focused(), goal_said(OWN, True)))
    assert "[complete] evidence: \"written\"" in item["context"] and "18 pages" in item["context"]
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] * 2 and receipt(ctx)["state"] == "recorded"
    assert [one.get("enters") for one in records(ctx)] == [None, 2]
    ctx, pane, item = review(tmp_path / "head", "long-1", tasks("s1", THIRTY), LONG_KEYS,
                             before=(focused(), goal_said(OWN, True)))
    gone = dict(LONG_KEYS, **{"long-5": {}})                                   # the fifth page takes no key here
    pane.table = gone
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] * 5 and pane.at == "long-5" and receipt(ctx)["state"] == "uncertain"


def test_a_review_of_words_that_are_not_ascii_alone_is_walked_as_the_dialog_wrapped_them(tmp_path):
    ctx, pane, item = review(tmp_path, "allwide-1", tasks("s1", WIDE, block_completion=True), ALLWIDE_KEYS)
    assert "\u6f22\u5b57" in item["context"] and "5 pages" in item["context"]
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] * 5 and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["message"]["content"][0]["text"] == ALLWIDE_SET


def test_the_walk_says_the_page_that_it_is_at_while_it_turns(tmp_path):
    ctx, pane, item = review(tmp_path)
    seen = []

    def note(key):
        stored = get_item(ctx.db, REVIEW)
        seen.append((stored["state"], stored["answer"]["receipt"]["code"], stored["answer"]["receipt"]["text"]))
        assert receipt(ctx)["text"] == seen[-1][2] and receipt(ctx)["state"] == "sending"   # the answer's own row too
    pane.on_key = note
    answer(ctx, item, "1")
    assert seen == [("sending", None, "Sending 1"), ("sending", "turning", "Confirming: page 2 of 3"),
                    ("sending", "turning", "Confirming: page 3 of 3")]
    assert [one["status"] for one in records(ctx)] == ["calling", "answered"]  # and the audit has no record of it
    assert RECEIPTS[("sending", "turning")] == "Confirming: page {n} of {m}"


def test_the_pointer_is_brought_to_the_first_row_of_the_page_that_stands_and_must_be_there_on_every_later_one(tmp_path):
    ctx, pane, item = review(tmp_path, "first-1-down")
    answer(ctx, item, "1")
    assert pane.keys == ["Up", "Enter", "Enter", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert [one.get("arrows") for one in records(ctx)] == [None, 1]


# What stops it.

@pytest.mark.parametrize("change, seen", [
    (lambda lines: [line.replace("Run the fixture", "Run the fixturf") for line in lines], True),    # a letter
    (lambda lines: [line.replace('"t2"', '"t9"') for line in lines], True),                          # a task's id
    (lambda lines: [line.replace('"t2": "Run', '"t2":  "Ru') for line in lines], True),              # a space
    (lambda lines: [line.replace("(2/3)", "(2/4)") for line in lines], False),                       # the count
    (lambda lines: [line.replace("(2/3)", "(3/3)").replace("Next page", "Confirm task list")         # the number
                    .replace("Continue reviewing the task changes.   ", "Replace the current task list with this")
                    for line in lines], False),
], ids=["a word", "an id", "a space", "the count", "the number"])
def test_a_page_that_is_not_the_one_the_item_shows_for_its_place_stops_the_walk_with_no_further_key(tmp_path, change,
                                                                                                    seen):
    """`seen`: the dialog is seen at the next page, so that the walk's Enter turned its page and nothing more:
    stopped, the item his again. A dialog that is at no next page of this review leaves the Enter's own effect
    unseen: uncertain. Neither sends a further key."""
    ctx, pane, item = review(tmp_path)

    def swapped(key):
        if key == "Enter" and pane.at == "first-1":
            pane.at = "first-2"
            drawn(pane, change)                                                # the second page is not the item's
            return True
    pane.on_key = swapped
    before = paged("first-2")
    assert change(before) != before
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"]                                              # the first page's, and no key more
    assert not any(one.get("message", {}).get("role") == "toolResult" for one in pane.entries)
    last = records(ctx)[-1]
    if not seen:
        assert receipt(ctx)["state"] == "uncertain" and (last["status"], last["enters"]) == ("uncertain", 1)
        return
    assert receipt(ctx) | {"at": None} == {"state": "refused", "code": "review_stopped",
                                           "text": STOPPED.format(n=2, m=3), "at": None}
    assert state(ctx, REVIEW)[:2] == ("open", "blocking")                      # his to finish, there or here again
    assert (last["status"], last["enters"], last["step"], last["reason"]) == ("review_stopped", 1, 2, "other_page")


def test_a_page_changed_between_the_walks_first_two_looks_takes_no_key_and_is_tried_again_as_any_answer(tmp_path):
    ctx, pane, item = review(tmp_path)
    local, looks = pane.local, []

    async def run_text(argv, **more):
        result = await local(argv, **more)
        if argv[2] == "display-message":
            looks.append(argv)
            if len(looks) == 1:                             # after the answer's first look, before the walk's own
                drawn(pane, lambda lines: [line.replace("Current completion gate: disab", "Current completion "
                                                        "gate: enabl") for line in lines])
        return result
    ctx.run_text = run_text
    answer(ctx, item, "1")
    assert len(looks) == 2
    stopped(ctx, pane, REVIEW, "other_box")                 # nothing was sent: kept for another try, and no walk begun
    assert [one["status"] for one in records(ctx)] == ["calling", "not_sent"]


def test_a_next_page_that_was_seen_otherwise_and_then_not_seen_at_all_is_uncertain(tmp_path):
    ctx, pane, item = review(tmp_path)

    def swapped(key):
        if key == "Enter" and pane.at == "first-1":
            pane.at = "first-2"
            drawn(pane, lambda lines: [line.replace("Run the fixture", "Run the fixturf") for line in lines])
            return True
    pane.on_key = swapped
    local, looks = pane.local, []

    async def run_text(argv, **more):
        result = await local(argv, **more)
        if argv[2] == "display-message" and pane.keys:
            looks.append(argv)
            pane.fail.add("look")                           # the first look after Enter is the last that is got
        return result
    ctx.run_text = run_text
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and len(looks) == native.LOOKS_MOST and receipt(ctx)["state"] == "uncertain"


def test_a_page_changed_under_the_first_look_takes_no_key_at_all(tmp_path):
    ctx, pane, item = review(tmp_path)
    drawn(pane, lambda lines: [line.replace("Current completion gate: disab", "Current completion gate: enabl")
                               for line in lines])
    answer(ctx, item, "1")
    stopped(ctx, pane, REVIEW, "other_box")                                    # nothing was sent: the ordinary rule


def test_his_own_key_at_the_terminal_under_the_walk_stops_it(tmp_path):
    ctx, pane, item = review(tmp_path)                                         # Down, on the second page

    def his(key):
        if key == "Enter" and pane.at == "first-1":
            pane.at, pane.lines = "first-2", rows_down("first-2")              # the pointer on `Keep current tasks`
            return True
    pane.on_key = his
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and (receipt(ctx)["code"], receipt(ctx)["text"]) == (
        "review_stopped", STOPPED.format(n=2, m=3))
    ctx, pane, item = review(tmp_path / "turned")                              # Enter: a page turned by his hand

    def turned(key):
        if key == "Enter" and pane.at == "first-1":
            pane.at = "first-3"
            return True
    pane.on_key = turned
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"     # the page after the next: not seen
    assert not any(one.get("message", {}).get("role") == "toolResult" for one in pane.entries)
    ctx, pane, item = review(tmp_path / "between")           # his Enter after the gateway saw the second page stand
    local, looks = pane.local, []

    async def run_text(argv, **more):
        result = await local(argv, **more)
        if argv[2] == "display-message" and pane.at == "first-2":
            looks.append(argv)
            if len(looks) == 1:
                pane.at = "first-3"                         # the last page stands now, whose first row confirms
        return result
    ctx.run_text = run_text
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.at == "first-3"                     # and its Enter is never the gateway's
    assert (receipt(ctx)["code"], receipt(ctx)["text"]) == ("review_stopped", STOPPED.format(n=3, m=3))
    assert records(ctx)[-1]["reason"] == "other_page"
    assert not any(one.get("message", {}).get("role") == "toolResult" for one in pane.entries)


def test_a_record_that_changes_under_the_walk_stops_it(tmp_path):
    ctx, pane, item = review(tmp_path)

    def said(key):
        if key == "Enter" and pane.at == "first-1":
            pane.at = "first-2"
            pane.entries.insert(2, goal_said(OWN, True))                       # the goal's tasks are others now
            pane.save()
            return True
    pane.on_key = said
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["code"] == "review_stopped"
    ctx, pane, item = review(tmp_path / "script")

    def scripted(key):
        if key == "Enter" and pane.at == "first-1":
            pane.at = "first-2"
            block = {"type": "toolCall", "id": "k1", "name": "codemode", "arguments": {"code": "return 1"}}
            pane.entries[-1]["message"]["content"].append(block)               # a script's call waits beside it
            pane.save()
            return True
    pane.on_key = scripted
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["code"] == "review_stopped"
    ctx, pane, item = review(tmp_path / "answered")

    def answered(key):
        if key == "Enter" and pane.at == "first-1":
            pane.at = None
            pane.entries.append(dict(goal_said(None, tool="set_goal_tasks", call_id="s1", text=KEPT)))
            pane.save()                                                        # kept at the terminal meanwhile
            return True
    pane.on_key = answered
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"     # the page was not seen turned


def test_the_call_answered_at_the_terminal_between_two_pages_stops_the_walk_and_never_says_no_input_sent(tmp_path):
    ctx, pane, item = review(tmp_path)
    local, looks = pane.local, []

    async def run_text(argv, **more):
        result = await local(argv, **more)
        if argv[2] == "display-message" and pane.at == "first-2":
            looks.append(argv)
            if len(looks) == 1:                             # kept at the terminal, after the gateway saw the page
                pane.at = None
                pane.entries.append(goal_said(None, tool="set_goal_tasks", call_id="s1", text=KEPT))
                pane.save()
        return result
    ctx.run_text = run_text
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "review_stopped")
    assert records(ctx)[-1]["reason"] == "gone" and "No input sent" not in receipt(ctx)["text"]


def test_a_word_of_the_call_that_the_item_did_not_show_stops_the_walk(tmp_path):
    ctx, pane, item = review(tmp_path)

    def reworded(key):
        if key == "Enter" and pane.at == "first-1":
            pane.entries[-1]["message"]["content"][0]["arguments"]["change_summary"] = "Another plan"
            pane.save()                                     # the pages read the same: the item's own words do not
    pane.on_key = reworded
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.at == "first-2" and receipt(ctx)["code"] == "review_stopped"
    assert records(ctx)[-1]["reason"] == "changed"


def test_an_answer_that_was_settled_under_the_walk_takes_no_further_key(tmp_path):
    from agent_inbox.lifecycle import reopen
    from agent_inbox.store import put_item
    ctx, pane, item = review(tmp_path)

    def settled_meanwhile(key):                             # as the tick settles an answer held past its bound
        if key == "Enter" and pane.at == "first-1":
            put_item(ctx.db, reopen(get_item(ctx.db, REVIEW)), ctx.clock.now(), ctx.tag_key)
    pane.on_key = settled_meanwhile
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.at == "first-2"
    assert (records(ctx)[-1]["status"], records(ctx)[-1]["reason"]) == ("review_stopped", "settled")


def test_a_walk_that_was_stopped_is_never_begun_again_by_itself_and_his_next_answer_goes_on_from_that_page(tmp_path):
    ctx, pane, item = review(tmp_path)

    def once(key):
        if key == "Enter" and pane.at == "first-1":
            pane.at = "first-2"
            pane.lines = [line.replace("Run the fixture", "Run the fixturf") for line in paged("first-2")]
            return True
    pane.on_key = once
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["code"] == "review_stopped"
    assert get_item(ctx.db, REVIEW)["state"] == "open" and redelivery.read_waits(ctx.db) == {}   # kept for no try
    pane.on_key, pane.lines = None, None                                       # the page as the item shows it again
    for _ in range(3):
        read(ctx)
        run(ctx.engine.tick())
    assert pane.keys == ["Enter"]                                              # no key by a retry, whatever stands
    again = get_item(ctx.db, REVIEW)
    assert again["state"] == "open"
    answer(ctx, again, "1")
    assert pane.keys == ["Enter"] * 3 and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["message"]["content"][0]["text"] == SET


def test_an_arrow_sent_before_any_page_was_turned_ends_the_walk_too(tmp_path):
    ctx, pane, item = review(tmp_path, "first-1-down")
    pane.table = dict(FIRST_KEYS, **{"first-1-down": {"Up": "first-1-down"}})   # the pointer does not move
    answer(ctx, item, "1")
    assert pane.keys == ["Up"] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "review_stopped")
    assert receipt(ctx)["text"] == STOPPED.format(n=1, m=3) and state(ctx, REVIEW)[0] == "open"


def test_a_walk_longer_than_its_bound_stops_between_two_pages(tmp_path, monkeypatch):
    ctx, pane, item = review(tmp_path)
    monkeypatch.setattr(nativegoalask, "WALK_MOST_S", 0.0)
    clock = iter(range(0, 1000, 10))
    monkeypatch.setattr(type(ctx.clock), "monotonic", lambda self: next(clock))
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["code"] == "review_stopped"
    assert records(ctx)[-1]["reason"] == "slow"
    assert nativegoalask.WALK_MOST_S == 0.0 and native.SENDING_BOUND_S > 120.0


def test_the_last_pages_enter_is_a_success_only_by_the_tools_own_word(tmp_path):
    keys = dict(FIRST_KEYS, **{"first-3": {"Enter": KEPT}})
    ctx, pane, item = review(tmp_path, keys=keys)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] * 3 and receipt(ctx)["state"] == "uncertain"
    keys = dict(FIRST_KEYS, **{"first-3": {"Enter": "Task list not applied: the goal changed during review. Review "
                                                    "the current goal and re-propose the task list."}})
    ctx, pane, item = review(tmp_path / "changed", keys=keys)
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain" and state(ctx, REVIEW)[0] == "uncertain"


# Keep.

@pytest.mark.parametrize("at, keys", [("first-1", ["Down", "Enter"]), ("first-1-down", ["Enter"]),
                                      ("first-2", ["Down", "Enter"]), ("first-3-down", ["Enter"])])
def test_keep_is_one_enter_on_the_keep_row_of_the_page_that_stands(tmp_path, at, keys):
    ctx, pane, item = review(tmp_path, at)
    if at == "first-2":                                                        # no capture of its second row pointed
        def down(key):
            if key == "Down":
                pane.lines, pane.table = rows_down("first-2"), {"first-2": {"Enter": KEPT}}
                return True
            pane.lines = None
        pane.on_key = down
    answer(ctx, item, "2")
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["message"]["content"][0]["text"] == KEPT
    assert state(ctx, REVIEW) == ("answered", None, "answered")
    assert [one.get("enters") for one in records(ctx)] == [None, None]         # no walk


def test_keep_that_meets_another_page_than_stood_takes_no_enter(tmp_path):
    ctx, pane, item = review(tmp_path)

    def turned(key):
        if key == "Down":
            pane.at = "first-3-down"                                           # another page, its second row pointed
            return True
    pane.on_key = turned
    answer(ctx, item, "2")
    stopped(ctx, pane, REVIEW, "arrow_sent", ["Down"])
    assert not any(one.get("message", {}).get("role") == "toolResult" for one in pane.entries)


def test_keep_takes_no_enter_on_another_page_than_stood_even_with_its_pointer_on_the_keep_row(tmp_path):
    ctx, pane, item = review(tmp_path, "first-1-down")
    local, looks = pane.local, []

    async def run_text(argv, **more):
        result = await local(argv, **more)
        if argv[2] == "display-message":
            looks.append(argv)
            if len(looks) == 1:                             # between the answer's two looks: the second page, so
                pane.at, pane.lines = "first-2", rows_down("first-2")
        return result
    ctx.run_text = run_text
    answer(ctx, item, "2")
    stopped(ctx, pane, REVIEW, "changed")
    assert not any(one.get("message", {}).get("role") == "toolResult" for one in pane.entries)


def test_keep_is_a_success_only_by_the_tools_own_word_of_it(tmp_path):
    ctx, pane, item = review(tmp_path, "first-1-down", keys=dict(FIRST_KEYS, **{"first-1-down": {"Enter": SET}}))
    answer(ctx, item, "2")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain" and state(ctx, REVIEW)[0] == "uncertain"
    ctx, pane, item = review(tmp_path / "turned", "first-1-down",
                             keys=dict(FIRST_KEYS, **{"first-1-down": {"Enter": "first-2"}}))
    answer(ctx, item, "2")                                  # Enter there showed the next page: no Keep was seen
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"


# What it is not.

def test_auto_approve_never_takes_a_review_whatever_its_labels_and_its_level(tmp_path, monkeypatch):
    ctx, pane, item = review(tmp_path)
    settings.set_auto_approve(ctx.db, True, "d" * 32, T0)
    stored = get_item(ctx.db, REVIEW)
    assert goalask.is_tasks(stored) and stored["risk"]["level"] == "risky"
    assert ownsubmit.approve_only(stored) is None and ownsubmit.take(ctx, stored, T0) is None
    worded = {**stored, "options": [{**one, "label": label} for one, label in zip(stored["options"], ("Yes", "No"))],
              "risk": {"level": "routine", "rule": None, "context_word": None}}
    assert ownsubmit.approve_only(worded) is None                              # by what it is, not by its level
    assert pane.keys == []


def test_a_pages_item_is_answered_as_a_page_whatever_a_fresh_read_then_knows(tmp_path):
    """CC-171's item stands as it was made: the reader that made it did not know the goal's own tasks, and the
    answer's own read of the record may (another host's, read further back)."""
    ctx, pane, item = made(tmp_path, tasks("s1", change_summary="First plan"), FIRST_KEYS, "first-1", draft=False,
                           screens=paged)
    assert item["id"] == native_id(SID, f"{PAGE_CALL}1#s1")
    pane.entries.insert(1, focused())                                          # the record says them now
    pane.save()
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")


def test_a_review_whose_record_no_longer_tells_it_takes_no_key(tmp_path):
    ctx, pane, item = review(tmp_path)
    del pane.entries[1]                                                        # no word of the goal's tasks is left
    pane.save()
    answer(ctx, item, "1")
    stopped(ctx, pane, REVIEW, "other_box")


def test_a_remote_sessions_review_is_walked_through_its_own_host(tmp_path):
    ctx, pane, item = review(tmp_path, far=True)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] * 3 and receipt(ctx)["state"] == "recorded"


def test_no_log_line_and_no_audit_record_of_a_walk_carries_a_word_of_a_task(tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    ctx, pane, item = review(tmp_path)

    def swapped(key):
        if key == "Enter" and pane.at == "first-2":
            pane.at = "first-3"
            pane.lines = [line.replace("Check", "Chock") for line in paged("first-3")]
            return True
    pane.on_key = swapped
    answer(ctx, item, "1")
    assert receipt(ctx)["code"] == "review_stopped" and pane.keys == ["Enter"] * 2
    told = "\n".join(record.getMessage() for record in caplog.records) + json.dumps(records(ctx))
    assert "native.stopped" in told and "enters" in told
    assert not any(word in told for word in ("index page", "fixture", "Check", "Chock", "First plan", '"t1"', "t2a"))


def test_the_walks_same_question_is_the_same_text_and_count_at_the_expected_page():
    asked = ReviewAsked(TASKS_CALL + "s1", T0, ("a", "b"), 3, page=2)
    assert nativegoalask._same(dataclasses.replace(asked, pointer=2, summary="x"), asked)
    assert not nativegoalask._same(dataclasses.replace(asked, page=3), asked)
    assert not nativegoalask._same(dataclasses.replace(asked, lines=("a", "c")), asked)
    assert not nativegoalask._same(dataclasses.replace(asked, pages=4), asked)
    assert not nativegoalask._same(dataclasses.replace(asked, call_id=TASKS_CALL + "s2"), asked)


def test_the_walks_progress_is_written_only_while_the_item_holds_that_answer_in_sending(tmp_path, caplog):
    from agent_inbox.lifecycle import close
    from agent_inbox.store import put_item
    caplog.set_level(logging.DEBUG)
    ctx, pane, item = review(tmp_path)
    mine = {"device_id": ctx.device, "answer_id": "0" * 32}
    before = get_item(ctx.db, REVIEW)
    native.progress(ctx, REVIEW, mine, "turning", n=2, m=3)
    assert get_item(ctx.db, REVIEW) == before and before["state"] == "open"     # open: nothing of it is written
    sending = {**before, "state": "sending", "stream": None, "answer": {
        "answer_id": mine["answer_id"], "by": "app", "device_id": ctx.device, "via": None, "path": "screen",
        "choice": "1", "condition": None, "text": None, "given_at": None, "hold_id": None, "due_at": None,
        "receipt": {"state": "sending", "code": None, "text": "Sending 1", "at": None}, "decision": None}}
    put_item(ctx.db, sending, ctx.clock.now(), ctx.tag_key)
    native.progress(ctx, REVIEW, {**mine, "answer_id": "1" * 32}, "turning", n=2, m=3)      # another answer's
    assert get_item(ctx.db, REVIEW)["answer"]["receipt"]["text"] == "Sending 1"
    native.progress(ctx, REVIEW, mine, "turning", n=2, m=3)
    assert get_item(ctx.db, REVIEW)["answer"]["receipt"]["text"] == "Confirming: page 2 of 3"
    settled = close(get_item(ctx.db, REVIEW), "uncertain", "uncertain", ctx.clock.now(), ctx.cfg.tz)
    put_item(ctx.db, settled, ctx.clock.now(), ctx.tag_key)                    # as a settle leaves it, its answer kept
    stood = get_item(ctx.db, REVIEW)
    native.progress(ctx, REVIEW, mine, "turning", n=3, m=3)
    assert get_item(ctx.db, REVIEW) == stood and stood["answer"]["answer_id"] == mine["answer_id"]
    native.progress(ctx, "page:" + "0" * 32, mine, "turning", n=2, m=3)        # an item that is not there: nothing
    assert "progress_unwritten" not in "\n".join(record.getMessage() for record in caplog.records)
