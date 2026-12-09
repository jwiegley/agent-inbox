"""One Confirm for a task list's whole review (C8.29; CC-176; John's answer of 2026-12-08, J195): his one answer
to the review's item, and the gateway turns every page from the first, a key a page. Before EACH Enter the
record is read afresh and the pane looked at, and the page that stands must be the page that the item's content
makes at that place, line for line, at the expected number, the pointer on its first row; anything else ends
the walk with no further key. No walk begins at a later page than the first, which nothing checked the pages
before (the review of CC-176, 2026-12-09): the item is the first page's alone. `Keep current tasks` is one Enter
there.

The terminal shows the real captures, one after another as the keys moved the real dialog (`tests.goalpanes`);
the session's file is a real file of the test's."""
import ast
import dataclasses
import inspect
import json
import logging

import textwrap

import pytest

from agent_inbox import redelivery, settings
from agent_inbox.executors import native, nativegoalask, ownsubmit, tasksbox
from agent_inbox.readers import goaldialogs, pinative
from agent_inbox.readers.goaldialogs import PAGE_CALL, TASKS_CALL, GoalTasks, ReviewAsked
from agent_inbox.shape import goalask
from agent_inbox.shape.piask import native_id
from agent_inbox.lifecycle import reopen
from agent_inbox.store import events_after, get_item, open_items, put_item
from agent_inbox.vocab import NATIVE_NOT_SENT, RECEIPTS, REVIEW_FINISHED
from tests.goalpanes import (ALLWIDE_KEYS, ALLWIDE_SET, FIRST_KEYS, GOAL_ID, KEPT, OWN, OWN_LINES, SET, TASKS, THIRTY,
                             WIDE, focused, goal_said, paged, review_keys, review_screens, screen, tasks)
from tests.helpers import run, settled
from tests.test_goal_ask_answer import T0, argvs, made, read, state, stopped
from tests.test_native_answer import answer, receipt, records
from tests.test_piasks import SID
from tests.test_pinative import user

REVIEW = native_id(SID, TASKS_CALL + "s1")
STOPPED = "Stopped at page {n} of {m}: nothing was confirmed. Go on a page at a time, or finish at the terminal"
FINISHED = "Stopped at page {n} of {m}: the review {what} at the terminal"
LONG = goaldialogs.review_lines(GoalTasks(GOAL_ID, OWN_LINES, True), {"tasks": THIRTY})   # the captured long review


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def review(tmp_path, at="first-1", block=None, keys=FIRST_KEYS, before=(focused(),), screens=paged, **more):
    """A context whose engine has made the one item of the review that the session's pane shows at `at`."""
    ctx, pane, item = made(tmp_path, block or tasks("s1", change_summary="First plan"), keys, at, draft=False,
                           screens=screens, before=before, **more)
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


def test_the_drawn_pages_read_as_the_captured_ones():
    """The captures hold pages 1 to 5, 17 and 18 of the long review; a walk needs all eighteen, so they are drawn
    (`tests.goalpanes.page_screen`), and held here to the captures by the gateway's own reader of the box."""
    screens = review_screens(goaldialogs.pages_of(LONG))
    for name, drawn_as in (("long-1", "p1"), ("long-2", "p2"), ("long-5", "p5"), ("long-17", "p17"),
                           ("long-18", "p18")):
        assert tasksbox.read(screens(drawn_as)) == tasksbox.read(paged(name)), name
    first = review_screens(goaldialogs.pages_of(goaldialogs.review_lines(GoalTasks(GOAL_ID, (), False),
                                                                         {"tasks": TASKS})))
    for name, drawn_as in (("first-1", "p1"), ("first-1-down", "p1d"), ("first-3", "p3"), ("first-3-down", "p3d")):
        assert tasksbox.read(first(drawn_as)) == tasksbox.read(paged(name)), name


def long_review(tmp_path, at="p1", **more):
    """The long review's one item, its eighteen pages drawn: `(ctx, pane, item)`."""
    pages = goaldialogs.pages_of(LONG)
    return review(tmp_path, at, tasks("s1", THIRTY, change_summary="A long plan"),
                  review_keys(len(pages), "Task list set and confirmed. 30 tasks. (blockCompletion enabled)"),
                  before=(focused(), goal_said(OWN, True)), screens=review_screens(pages), **more)


def rounds_between(ctx, pane):
    """Have the reader read and the engine tick after each of the gateway's own commands of an answer, as they
    go on in the background while a walk turns its pages; the clock a second on before each round, and after
    it."""
    local, busy = pane.local, []

    async def run_text(argv, **more):
        result = await local(argv, **more)
        if not busy:
            busy.append(argv)
            try:
                ctx.clock.advance(1.0)
                await ctx.pinative.refresh_local()
                await ctx.engine.tick()
                ctx.clock.advance(1.0)
            finally:
                busy.clear()
        return result
    ctx.run_text = run_text


def rows_of(ctx):
    """Every item that the store holds, in the order of their ids' making: the form of the review that it is,
    `whole` or the page's number, its state, and its reason's code."""
    def form(call_id):
        return "whole" if call_id.startswith(TASKS_CALL) else "page-" + call_id[len(PAGE_CALL):].split("#")[0]
    found = [json.loads(row["data"]) for row in ctx.db.execute("SELECT data FROM items ORDER BY rowid")]
    return [(form(one["native"]["tool_use_id"]), one["state"], (one["reason"] or {}).get("code")) for one in found]


def last_seq(ctx):
    return max((event["seq"] for event in events_after(ctx.db, 0, 5000)), default=0)


def item_events(ctx, after):
    """The items' events after the seq `after`: each the item's id and the state that it then had."""
    return [(event["data"]["id"], event["data"]["state"]) for event in events_after(ctx.db, after, 5000)
            if event["type"] == "item"]


def test_one_confirm_turns_the_long_reviews_eighteen_pages_and_no_page_of_it_is_ever_another_item(tmp_path):
    """The reader reads and the engine ticks between the walk's keys: the pages that pass are no questions of
    their own, since his answer to the review is on its way (the review of CC-176, 2026-12-09)."""
    ctx, pane, item = long_review(tmp_path)
    assert "[complete] evidence: \"written\"" in item["context"] and "18 pages" in item["context"]
    rounds_between(ctx, pane)
    before = last_seq(ctx)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] * 18 and receipt(ctx)["state"] == "recorded"
    assert [one.get("enters") for one in records(ctx)] == [None, 18]
    assert rows_of(ctx) == [("whole", "answered", "answered")]                 # one item, from first to last
    assert {item_id for item_id, _ in item_events(ctx, before)} == {REVIEW}    # and no event of any other
    run(ctx.engine.tick())                                 # nor after it, of the last page that the reader read
    assert rows_of(ctx) == [("whole", "answered", "answered")]
    ctx.run_text = pane.local
    ctx.clock.advance(1.0)
    read(ctx)
    run(ctx.engine.tick())
    assert rows_of(ctx) == [("whole", "answered", "answered")]


@pytest.mark.parametrize("at", ["p2", "p3", "p17", "p18"])
def test_no_whole_review_stands_at_a_later_page_and_an_answer_that_meets_one_sends_nothing(tmp_path, at):
    """The reader makes that page's own item (`tests.test_goal_review`); and an answer to the whole review's
    item, made while the first page stood, sends nothing where a later page stands when it comes."""
    for choice in ("1", "2"):                              # Confirm, and Keep
        ctx, pane, item = long_review(tmp_path / choice)
        pane.at, entries = at, list(pane.entries)          # pages were turned at the terminal meanwhile
        answer(ctx, item, choice)
        stopped(ctx, pane, REVIEW, "other_box")
        assert pane.entries == entries and pane.at == at   # and the dialog stands as it stood


@pytest.mark.parametrize("stale", [
    [dict(OWN[0], status="canceled"), *OWN[1:]], [dict(OWN[0], title="Wreck the index page"), *OWN[1:]],
    [dict(OWN[0], evidence="checked"), *OWN[1:]],
], ids=["status", "title", "evidence"])
def test_a_review_whose_first_page_the_record_tells_wrongly_is_never_confirmed_by_one_answer(tmp_path, stale):
    """The review's finding: the record's word is not what pi-goal-x drew on page 1, and every later page reads
    the same. At page 2 the item is that page's own, and shows what stands; at page 1 it is page 1's own."""
    pages = goaldialogs.pages_of(LONG)                     # what the pane draws: the truth
    for at, page in (("p2", 2), ("p1", 1)):
        ctx, pane, item = made(tmp_path / at, tasks("s1", THIRTY), review_keys(18, SET), at, draft=False,
                               screens=review_screens(pages), before=(focused(), goal_said(stale, True)))
        assert item["id"] == native_id(SID, f"{PAGE_CALL}{page}#s1")
        assert [one["label"] for one in item["options"]] == ["Next page", "Keep current tasks"]
        assert f"Page {page} of 18:\n" + "\n".join(pages[page - 1]) in item["context"]   # as the screen has it
        answer(ctx, item, "1")
        assert pane.keys == ["Enter"] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")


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
    stopped, and the item gone for that page's own. A dialog that is at no next page of this review leaves the
    Enter's own effect unseen: uncertain. Neither sends a further key."""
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
    assert state(ctx, REVIEW) == ("resolved_elsewhere", None, "superseded")    # a page at a time from here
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
    assert pane.keys == ["Enter"]
    assert receipt(ctx) | {"at": None} == {"state": "refused", "code": "review_finished", "at": None,
                                           "text": FINISHED.format(n=2, m=3, what="was kept")}
    assert state(ctx, REVIEW) == ("resolved_elsewhere", None, "answered_in_pane")
    assert (records(ctx)[-1]["status"], records(ctx)[-1]["enters"]) == ("review_finished", 1)


@pytest.mark.parametrize("said, what", [(SET, "was confirmed"), (SET + " (blockCompletion enabled)", "was confirmed"),
                                        (KEPT, "was kept"),
                                        ("Task list kept unchanged; review was cancelled.", "ended"),
                                        (None, "ended")])
def test_a_review_finished_at_the_terminal_under_the_walk_is_said_as_the_record_says_it(tmp_path, said, what):
    """The review's finding: the list confirmed at the terminal after the gateway saw the last page stand, and
    the receipt said that nothing was confirmed. The gateway says what it knows: the call is answered, and how
    where its result says; never more."""
    ctx, pane, item = review(tmp_path)
    local, looks = pane.local, []

    async def run_text(argv, **more):
        result = await local(argv, **more)
        if argv[2] == "display-message" and pane.at == "first-3":
            looks.append(argv)
            if len(looks) == 1:                             # after the gateway saw the last page stand
                pane.at = None
                if said is None:                            # the session went on, with no result of the call
                    pane.entries.append(user("Never mind the list."))
                else:
                    pane.entries.append(goal_said(None, tool="set_goal_tasks", call_id="s1", text=said))
                pane.save()
        return result
    ctx.run_text = run_text
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] * 2                                          # two pages turned, and no key more
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "review_finished")
    assert receipt(ctx)["text"] == FINISHED.format(n=3, m=3, what=what)
    assert "nothing was confirmed" not in receipt(ctx)["text"]
    assert state(ctx, REVIEW) == ("resolved_elsewhere", None, "answered_in_pane")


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
    ctx, pane, item = review(tmp_path)

    def settled_meanwhile(key):                             # as the tick settles an answer held past its bound
        if key == "Enter" and pane.at == "first-1":
            put_item(ctx.db, reopen(get_item(ctx.db, REVIEW)), ctx.clock.now(), ctx.tag_key)
    pane.on_key = settled_meanwhile
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.at == "first-2"
    assert (records(ctx)[-1]["status"], records(ctx)[-1]["reason"]) == ("review_stopped", "settled")


def test_a_walk_that_was_stopped_is_never_begun_again_and_he_goes_on_a_page_at_a_time(tmp_path):
    """One row leaves and one comes, once: the whole review's item closes with its answer's outcome, in that one
    step, and the page that stands is the next item; no walk follows by a retry, and none from that page."""
    ctx, pane, item = long_review(tmp_path)
    rounds_between(ctx, pane)
    screens = pane.screens

    def once(key):
        if key == "Enter" and pane.at == "p2":             # the third page is not as the item shows it
            screens.changed = {3: [line.replace("pending]", "skipped]") for line in goaldialogs.pages_of(LONG)[2]]}
    pane.on_key = once
    before = last_seq(ctx)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] * 2 and receipt(ctx)["text"] == STOPPED.format(n=3, m=18)
    assert rows_of(ctx) == [("whole", "resolved_elsewhere", "superseded")]     # closed, in that one step
    happened = item_events(ctx, before)
    assert {item_id for item_id, _ in happened} == {REVIEW}                    # no page's item while it walked
    assert "open" not in [said for _, said in happened] and happened[-1][1] == "resolved_elsewhere"
    assert redelivery.read_waits(ctx.db) == {}                                 # kept for no other try
    run(ctx.engine.tick())                                 # the reader's last word is older than the stop: no item
    assert rows_of(ctx) == [("whole", "resolved_elsewhere", "superseded")]
    ctx.run_text = pane.local
    for _ in range(3):
        ctx.clock.advance(1.0)
        read(ctx)
        run(ctx.engine.tick())
    assert pane.keys == ["Enter"] * 2                                          # no key by a retry, whatever stands
    assert rows_of(ctx) == [("whole", "resolved_elsewhere", "superseded"), ("page-3", "open", None)]
    (page,) = open_items(ctx.db)
    assert [one["label"] for one in page["options"]] == ["Next page", "Keep current tasks"]
    assert "Page 3 of 18:" in page["context"] and "skipped]" in page["context"]   # the page as the screen has it
    answer(ctx, page, "1")
    assert pane.keys == ["Enter"] * 3 and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
    ctx.clock.advance(1.0)
    read(ctx)
    run(ctx.engine.tick())
    (fourth,) = open_items(ctx.db)                         # and the page after it is a page too: no walk from there
    assert fourth["native"]["tool_use_id"] == f"{PAGE_CALL}4#s1"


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

@pytest.mark.parametrize("at, keys", [("first-1", ["Down", "Enter"]), ("first-1-down", ["Enter"])])
def test_keep_is_one_enter_on_the_keep_row_of_the_first_page(tmp_path, at, keys):
    ctx, pane, item = review(tmp_path, at)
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
    stopped(ctx, pane, REVIEW, "other_box")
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


# Every way that a walk can end, before a key and after one, ends in a receipt that exists (the review of CC-176:
# a stop whose cause had no line fell through a KeyError to `Uncertain: check the session`).

def _stops(source):
    """Each `_Stop(outcome, cause)` that `source` makes: the outcome's name, the words that the cause may be
    where it is written there, and the cause as it is written."""
    found = []
    for node in ast.walk(ast.parse(textwrap.dedent(source))):
        if isinstance(node, ast.Call) and getattr(node.func, "id", None) == "_Stop" and len(node.args) == 2:
            words = {part.value for part in ast.walk(node.args[1])
                     if isinstance(part, ast.Constant) and isinstance(part.value, str)}
            found.append((node.args[0].id, words, ast.unparse(node.args[1])))
    return found


def _returned(function):
    """The words that `function` returns, by its source: each `return`'s own, on either side of a condition."""
    def said(value):
        if isinstance(value, ast.IfExp):
            return said(value.body) | said(value.orelse)
        assert isinstance(value, ast.Constant), ast.dump(value)                # nothing is returned out of sight
        return {value.value} if isinstance(value.value, str) else set()
    tree = ast.parse(textwrap.dedent(inspect.getsource(function)))
    return set().union(*(said(node.value) for node in ast.walk(tree)
                         if isinstance(node, ast.Return) and node.value is not None))


def _words(stops, outcome):
    return set().union(*(words for named, words, _ in stops if named == outcome))


STOPS = _stops(inspect.getsource(nativegoalask))
UNSEEN = _returned(native.unseen)                                  # `no_terminal`, `scrolled`
# What `_standing` stops for, which every look of an answer and of a walk goes through
STANDING = _words(_stops(inspect.getsource(nativegoalask._standing)), "_NOT_SENT") | UNSEEN


class _Ctx:
    class cfg:
        tz = "America/Los_Angeles"


def test_every_cause_that_the_executor_names_with_nothing_sent_has_its_line():
    """Read from the module's own source: each word that a `_Stop(_NOT_SENT, ...)` is written with is a key of
    NATIVE_NOT_SENT, whichever branch gives it, and a cause that is not written where it is raised is one of
    three that are held here by their own sources. A stop after a page was turned has one receipt whatever its
    cause, and a review found finished one line with three words."""
    assert {outcome for outcome, _, _ in STOPS} == {"_NOT_SENT", "_STOPPED", "_FINISHED"}
    written = _words(STOPS, "_NOT_SENT")
    assert {"other_box", "changed", "arrow_sent", "unbegun"} <= written <= set(NATIVE_NOT_SENT)
    assert {(outcome, cause) for outcome, words, cause in STOPS if not words} == {
        ("_NOT_SENT", "why"),                               # `unseen`'s word, in `_standing`
        ("_STOPPED", "stop.why"),                           # a stop of those, once a page was turned
        ("_FINISHED", "await _finished(ctx, session, destination, call)")}
    assert UNSEEN == {"no_terminal", "scrolled"} and UNSEEN <= set(NATIVE_NOT_SENT)
    assert _returned(nativegoalask._finished) == set(REVIEW_FINISHED)
    for cause in written | UNSEEN | {"arrow_moved"}:
        said = native._receipt(_Ctx, native._NOT_SENT, cause, T0, pointer=2)
        assert (said["state"], said["code"]) == ("refused", "not_sent") and said["text"].startswith("Not sent: ")
    for cause in (*AFTER, "a cause that nothing names", None):
        said = native._receipt(_Ctx, native._STOPPED, cause, T0, step=(3, 18))
        assert (said["state"], said["code"], said["text"]) == ("refused", "review_stopped", STOPPED.format(n=3, m=18))
    for how, what in REVIEW_FINISHED.items():
        said = native._receipt(_Ctx, native._FINISHED, how, T0, step=(3, 18))
        assert (said["state"], said["code"]) == ("refused", "review_finished")
        assert said["text"] == FINISHED.format(n=3, m=18, what=what)
    assert REVIEW_FINISHED == {"confirmed": "was confirmed", "kept": "was kept", "ended": "ended"}
    assert native._kept_for_another_try(native._NOT_SENT, "other_box")
    assert not native._kept_for_another_try(native._STOPPED, "other_box")       # one answer, one walk
    assert not native._kept_for_another_try(native._FINISHED, "kept")


def _unread(patch):
    patch.setattr(pinative, "read_record", lambda *args, **more: (pinative.unknown("file-unreadable"), []))


def _reworded(pane):
    pane.entries[-1]["message"]["content"][0]["arguments"]["change_summary"] = "Another plan"
    pane.save()


def _answered(pane, said=KEPT):
    pane.at = None
    pane.entries.append(goal_said(None, tool="set_goal_tasks", call_id="s1", text=said))
    pane.save()


def at_look(ctx, pane, number, then, *, where=None):
    """Have `then()` run once, after the look number `number` of those that the gateway takes while the pane
    stands at `where`, any page where None."""
    local, looks = pane.local, []

    async def run_text(argv, **more):
        result = await local(argv, **more)
        if argv[2] == "display-message" and where in (None, pane.at):
            looks.append(argv)
            if len(looks) == number:
                then()
        return result
    ctx.run_text = run_text
    return looks


BEFORE = {   # with no key sent: the cause, and what makes it
    "no_record": lambda ctx, pane, patch: _unread(patch),
    "no_terminal": lambda ctx, pane, patch: pane.fail.add("look"),
    "scrolled": lambda ctx, pane, patch: setattr(pane, "tmux_mode", "1"),
    "no_box": lambda ctx, pane, patch: setattr(pane, "lines", screen("cancelled")),
    "other_box": lambda ctx, pane, patch: setattr(pane, "at", "first-2"),     # the review's probe: his own Enter
    "changed": lambda ctx, pane, patch: _reworded(pane),
    "unbegun": lambda ctx, pane, patch: patch.setattr(native, "_calling", lambda *args: False),
}
ARROWED = {  # after the walk's one arrow, and before any Enter
    "arrow_stuck": lambda ctx, pane, patch: None,                             # the pointer did not move
    "arrow_sent": lambda ctx, pane, patch: pane.fail.add("look"),
    "arrow_moved": lambda ctx, pane, patch: _reworded(pane),
}
AFTER = {    # after the walk's first Enter, the second page seen standing: the cause, and what makes it
    **{cause: made_by for cause, made_by in BEFORE.items() if cause != "unbegun"},
    "other_box": lambda ctx, pane, patch: setattr(pane, "lines", [line.replace("(2/3)", "(2/4)")
                                                                   for line in paged("first-2")]),
    "other_page": lambda ctx, pane, patch: setattr(pane, "at", "first-3"),
    "pointer": lambda ctx, pane, patch: setattr(pane, "lines", rows_down("first-2")),
    "slow": lambda ctx, pane, patch: patch.setattr(nativegoalask, "WALK_MOST_S", -1.0),
    "settled": lambda ctx, pane, patch: put_item(ctx.db, reopen(get_item(ctx.db, REVIEW)), ctx.clock.now(),
                                                 ctx.tag_key),
}


def test_the_tables_of_these_cases_hold_every_cause_that_the_module_can_stop_for():
    written = _words(STOPS, "_NOT_SENT")
    assert set(BEFORE) | set(ARROWED) == written | UNSEEN | {"arrow_moved"}   # which the answer's end names
    # After a page was turned: what any look stops for, what the walk's own checks do, and a question changed
    assert set(AFTER) == STANDING | _words(STOPS, "_STOPPED") | {"changed"}
    assert STANDING == {"no_record", "no_terminal", "scrolled", "no_box", "other_box"}


@pytest.mark.parametrize("look", [0, 1], ids=["at the answer's first look", "at the walk's own"])
@pytest.mark.parametrize("cause", sorted(BEFORE))
def test_a_walk_stopped_before_any_key_is_not_sent_by_its_causes_own_line_and_kept(tmp_path, monkeypatch, cause,
                                                                                   look):
    ctx, pane, item = review(tmp_path)
    if look:
        at_look(ctx, pane, 1, lambda: BEFORE[cause](ctx, pane, monkeypatch))
    else:
        BEFORE[cause](ctx, pane, monkeypatch)
    answer(ctx, item, "1")
    stopped(ctx, pane, REVIEW, cause)                                          # `retrying`, with the cause's line
    assert NATIVE_NOT_SENT[cause].removeprefix("Not sent: ") in receipt(ctx)["text"]
    assert [one["status"] for one in records(ctx)] == (
        ["calling", "not_sent"] if look and cause != "unbegun" else [])


@pytest.mark.parametrize("cause", sorted(ARROWED))
def test_a_walk_stopped_after_its_arrow_and_before_any_enter_is_as_any_answers(tmp_path, monkeypatch, cause):
    """Nothing of the walk went: no page was turned. Not sent, by the arrow's own line, and kept for another
    try as any answer is (C8.21); the stop's line is for a walk that turned a page."""
    ctx, pane, item = review(tmp_path, "first-1-down")
    if cause == "arrow_stuck":
        pane.table = dict(FIRST_KEYS, **{"first-1-down": {"Up": "first-1-down"}})
    else:
        pane.on_key = lambda key: ARROWED[cause](ctx, pane, monkeypatch)
    answer(ctx, item, "1")
    stopped(ctx, pane, REVIEW, cause, ["Up"], n=1 if cause == "arrow_moved" else None)
    assert [(one["status"], one.get("reason"), one.get("enters")) for one in records(ctx)] == [
        ("calling", None, None), ("not_sent", cause, None)]


def test_what_the_walks_own_look_finds_after_its_arrow_landed_never_says_that_no_input_was_sent(tmp_path):
    """The arrow was seen to land, so the answer's two looks are had (the first, and the arrow's own): what the
    walk's own look then finds is said with the arrow."""
    ctx, pane, item = review(tmp_path, "first-1-down")
    at_look(ctx, pane, 2, lambda: _answered(pane))                             # answered at the terminal meanwhile
    answer(ctx, item, "1")
    stopped(ctx, pane, REVIEW, "arrow_moved", ["Up"], n=1)
    ctx, pane, item = review(tmp_path / "back", "first-1-down")
    at_look(ctx, pane, 2, lambda: setattr(pane, "at", "first-1-down"))         # his own Down: the pointer is back
    answer(ctx, item, "1")
    stopped(ctx, pane, REVIEW, "arrow_stuck", ["Up"])
    ctx, pane, item = review(tmp_path / "none")                                # and with no arrow sent, as it was
    at_look(ctx, pane, 1, lambda: setattr(pane, "lines", rows_down("first-1")))
    answer(ctx, item, "1")
    stopped(ctx, pane, REVIEW, "changed")


def test_a_call_found_answered_before_any_key_is_answered_at_the_terminal_and_no_input_was_sent(tmp_path):
    for look in (0, 1):
        ctx, pane, item = review(tmp_path / str(look))
        if look:
            at_look(ctx, pane, 1, lambda: _answered(pane))
        else:
            _answered(pane)
        answer(ctx, item, "1")
        assert pane.keys == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
        assert state(ctx, REVIEW) == ("resolved_elsewhere", None, "answered_in_pane")


@pytest.mark.parametrize("cause", sorted(AFTER))
def test_a_walk_stopped_after_a_key_is_stopped_by_the_one_receipt_whatever_its_cause(tmp_path, monkeypatch, cause):
    ctx, pane, item = review(tmp_path)
    at_look(ctx, pane, 1, lambda: AFTER[cause](ctx, pane, monkeypatch), where="first-2")   # the second page seen
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"]                                              # and no key after the cause
    assert receipt(ctx)["state"] != "uncertain", receipt(ctx)
    last = records(ctx)[-1]
    assert (last["status"], last["reason"], last["enters"]) == ("review_stopped", cause, 1)
    if cause == "settled":                                                     # the settle's own word stands
        assert state(ctx, REVIEW)[0] == "open"
        return
    assert (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == (
        "refused", "review_stopped", STOPPED.format(n=3 if cause == "other_page" else 2, m=3))
    assert state(ctx, REVIEW) == ("resolved_elsewhere", None, "superseded")
    assert redelivery.read_waits(ctx.db) == {}                                 # and kept for no other try


def test_the_executor_itself_begins_no_walk_at_a_later_page_whatever_read_it_as_the_whole_reviews(tmp_path,
                                                                                                 monkeypatch):
    """The reader makes no whole review's item of a later page, and no look of an answer reads one. Were either
    to, the walk would still send nothing: here every look reads as the walk's own do."""
    ctx, pane, item = long_review(tmp_path)
    pane.at = "p3"
    on_screen = goaldialogs.on_screen
    monkeypatch.setattr(goaldialogs, "on_screen", lambda reading, lines, **more: on_screen(reading, lines, walked=True))
    answer(ctx, item, "1")
    stopped(ctx, pane, REVIEW, "other_box")


# One call, one form at a time (the review of CC-176): his answer held or on its way to one form of a review,
# the other form is not made.

def due(ctx):
    """The hold of the answer just given falls due, and the answer settles: its receipt."""
    async def go():
        ctx.clock.advance(6.0)
        await ctx.holds.tick(ctx.clock.now())
        return await settled(ctx, ctx.device, ctx.answer_id)
    return run(go())


def test_a_hold_on_a_pages_item_keeps_the_whole_reviews_item_unmade_until_it_settles(tmp_path):
    ctx, pane, item = made(tmp_path, tasks("s1", change_summary="First plan"), FIRST_KEYS, "first-1", draft=False,
                           screens=paged)                   # no word of the goal's own tasks: the first page's item
    assert rows_of(ctx) == [("page-1", "open", None)]
    answer(ctx, item, "1", hold_ms=5000, settle=False)
    pane.entries.insert(1, focused())                       # the word arrives: the reader now reads the whole review
    pane.save()
    read(ctx)
    assert isinstance(ctx.pinative.readings()[SID][0].asked, ReviewAsked)
    run(ctx.engine.tick())
    assert rows_of(ctx) == [("page-1", "held", None)]       # and makes no item of it while his answer is held
    assert (due(ctx)["state"], pane.keys, pane.at) == ("sent", ["Enter"], "first-2")
    ctx.clock.advance(1.0)
    read(ctx)
    run(ctx.engine.tick())
    assert rows_of(ctx) == [("page-1", "answered", "answered"), ("page-2", "open", None)]   # one form: the screen's


def test_a_hold_on_the_whole_reviews_item_keeps_a_pages_item_unmade_and_one_form_stands_after_it(tmp_path):
    ctx, pane, item = review(tmp_path)
    answer(ctx, item, "1", hold_ms=5000, settle=False)
    del pane.entries[1]                                     # the record's word of the goal's tasks goes
    pane.save()
    read(ctx)
    assert ctx.pinative.readings()[SID][0].asked.call_id == PAGE_CALL + "1#s1"
    run(ctx.engine.tick())
    assert rows_of(ctx) == [("whole", "held", None)]
    assert due(ctx)["state"] == "retrying" and pane.keys == []                 # not the item's question: not sent
    ctx.clock.advance(1.0)
    read(ctx)
    run(ctx.engine.tick())
    assert rows_of(ctx) == [("whole", "resolved_elsewhere", "answered_in_pane"), ("page-1", "open", None)]
    assert len(open_items(ctx.db)) == 1
