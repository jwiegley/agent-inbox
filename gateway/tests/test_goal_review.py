"""One item and one Confirm for a task list's whole review (C8.29; CC-176; John's answer of 2026-12-08, J195, "One
Confirm (Recommended)"): the reader's part. The review that the patched pi-goal-x shows a page at a time is one
question where the record says the goal's own tasks, so that every page of it can be told beforehand, AND the
dialog stands at its first page: the item shows the whole review, and the gateway's walk then holds each page
to it line for line, from the first. Where the record does not say them, a page reads otherwise, or a later
page than the first stands, which nothing checked the pages before, the review is CC-171's, a page an item
(the review of CC-176, 2026-12-09: no Confirm over a page that nobody checked against the screen).

The screens and the records are a real pi-goal-x's (`fixtures/goal_tasks_paged.json`)."""
import dataclasses
import json

import pytest

from agent_inbox.readers import goaldialogs, goaltasks, pinative
from agent_inbox.readers.goaldialogs import PAGE_CALL, TASKS_CALL, GoalTasks, ReviewAsked, TasksAsked, on_screen
from agent_inbox.readers.pinative import Reading, judge
from agent_inbox.shape import goalask
from agent_inbox.shape.piask import native_id
from agent_inbox.model import snapshot
from agent_inbox.store import get_item, open_items, put_item
from agent_inbox.vocab import ANSWER_IN_PANE
from tests.goalpanes import (FIRST_KEYS, GOAL_ID, OWN, OWN_LINES, TASKS, THIRTY, TWO, WIDE, GoalPane, focused,
                             goal_said, paged, paged_recorded, tasks)
from tests.helpers import make_ctx, run
from tests.test_goal_dialogs import AT, item_of, made, read, waiting
from tests.test_piasks import PI, SID
from tests.test_pinative import header, user
from tests.wardenboxes import call, calling

NONE_YET = GoalTasks(GOAL_ID, (), False)                      # a goal just made
PROGRESS = GoalTasks(GOAL_ID, OWN_LINES, True)                # the captured goal's three tasks, one done, gated
FIRST = ("Current completion gate: disabled", "", "Proposed completion gate: disabled",
         '- "t1": "Write the index page"', '- "t2": "Run the fixture\'s checks"', '  - "t2a": "Check the links"')
LONG = ("Current completion gate: enabled", *OWN_LINES, "", "Proposed completion gate: enabled",
        *(f'- "t{n}": "Made-up step {n} of the fixture\'s plan"' for n in range(1, 31)))
UNFIT = pinative.unknown("screen-unfit")


def reviewed(name, own, *blocks, size="120x50", walked=False):
    """What the reader makes of the captured screen `name` where the record says the goal's own tasks `own`;
    with `walked`, what the gateway's own walk makes of it, which has seen every page before that one."""
    return on_screen(dataclasses.replace(waiting(*blocks), tasks=own), paged(name, size), walked=walked)


# The goal's own tasks, as the record says them.

def lined(*entries):
    return [json.dumps(entry) for entry in entries]


def told(*entries):
    """The goal's own tasks that a reading of `entries`, with a `set_goal_tasks` call waiting after them, carries."""
    reading = judge(lined(header(), *entries, user("Do it."), calling(tasks("s1"))), whole=True)
    assert reading.state == "none" and [tool for _, tool, _ in reading.waiting] == ["set_goal_tasks"]
    return reading.tasks


def test_a_goal_just_made_has_no_task_and_a_tools_result_says_the_goals_own_with_their_progress():
    assert told(focused()) == NONE_YET
    assert told(focused(), goal_said(OWN, True)) == PROGRESS
    assert told(goal_said(OWN, False)) == GoalTasks(GOAL_ID, OWN_LINES, False)
    assert told(goal_said(None)) == NONE_YET and told(goal_said([], True)) == GoalTasks(GOAL_ID, (), True)
    assert told(goal_said(OWN, True), goal_said(OWN[1:], False, call_id="u2")) == GoalTasks(
        GOAL_ID, OWN_LINES[1:], False)
    assert told() is None                                            # no word of the goal in what was read
    assert told(goal_said(OWN, True, tool="bash")) is None           # nor a result of any other tool's


def test_the_goals_own_tasks_are_rendered_as_the_review_renders_them():
    own = [{"id": "a", "title": "First", "status": "pending", "lightweightSubtasks": True,
            "verificationContract": "seen twice", "subtasks": [
                {"id": "b", "title": 'Say "so"', "status": "skipped", "skipReason": "not\tneeded"},
                {"id": "c", "title": "Third", "status": "in_progress", "evidence": "", "subtasks": [
                    {"id": "d", "title": "Fourth\x7f", "status": "complete", "evidence": "e", "skipReason": "r"}]}]}]
    assert told(goal_said(own)).lines == (
        '- "a": "First" (lightweight) contract: "seen twice" [pending]',
        '  - "b": "Say \\"so\\"" [skipped] reason: "not\\tneeded"', '  - "c": "Third" [in_progress]',
        '    - "d": "Fourth\\u007f" [complete] evidence: "e" reason: "r"')


@pytest.mark.parametrize("own", [
    "x", [7], [{"id": "a"}], [{"id": "a", "title": "T"}], [{"id": 7, "title": "T", "status": "pending"}],
    [{"id": "a", "title": "T", "status": 7}], [{"id": "a", "title": "T", "status": "pending", "evidence": 7}],
    [{"id": "a", "title": "T", "status": "pending", "skipReason": ["r"]}],
    [{"id": "a", "title": "T", "status": "pending", "verificationContract": 7}],
    [{"id": "a", "title": "T", "status": "pending", "subtasks": "x"}],
    [{"id": "a", "title": "T", "status": "pending", "subtasks": 7}],
    [{"id": "a", "title": 7, "status": "pending"}], [{"id": "a", "title": "T", "status": "Not a word"}],
    [{"id": "a", "title": "T", "status": "pending", "lightweightSubtasks": "yes"}],
    [{"id": "a", "title": "T", "status": "pending", "subtasks": [{"id": "b"}]}],
    [{"id": f"t{n}", "title": "T", "status": "pending"} for n in range(goaldialogs.TASKS_MOST + 1)],
])
def test_a_task_list_out_of_its_form_says_nothing_of_the_goals_own_tasks(own):
    assert told(goal_said(own)) is None
    said = goal_said(OWN)
    said["message"]["details"]["goal"]["taskList"] = own
    assert told(said) is None                                        # a list that is no object with its tasks


def test_a_gate_that_is_no_yes_or_no_says_nothing_and_a_list_without_one_has_none():
    said = goal_said(OWN, True)
    said["message"]["details"]["goal"]["taskList"]["blockCompletion"] = 7
    assert told(said) is None
    del said["message"]["details"]["goal"]["taskList"]["blockCompletion"]
    assert told(said) == GoalTasks(GOAL_ID, OWN_LINES, False)
    most = [{"id": f"t{n}", "title": "T", "status": "pending"} for n in range(goaldialogs.TASKS_MOST)]
    assert len(told(goal_said(most)).lines) == 50                    # as many as pi-goal-x takes, and no more


def test_what_is_read_after_the_goals_word_may_take_it_back():
    said = goal_said(OWN, True)
    assert told(said, focused(reason="resumed")) == PROGRESS         # the same goal, chosen again
    assert told(said, focused("another-goal", "resumed")) is None    # another goal's tasks were not read
    assert told(said, focused(None, "unfocused")) is None
    assert told(said, focused("another-goal")) == GoalTasks("another-goal", (), False)   # one just made
    event = {"type": "custom_message", "customType": "pi-goal-event", "content": "x", "details": {
        "version": 3, "kind": "checkpoint", "goalId": GOAL_ID, "status": "active", "revision": 9}}
    assert told(said, event) == PROGRESS
    assert told(said, {**event, "details": {**event["details"], "goalId": "another-goal"}}) is None
    live = {"type": "custom", "customType": "pi-goal-live-tails", "timestamp": "2026-11-30T02:09:40.000Z",
            "data": {"op": "tail", "kind": "goal-state", "text": f"[PI GOAL ACTIVE goalId={GOAL_ID}]\nTidy on."}}
    assert told(said, live) == PROGRESS                              # the state's head, of the same goal
    assert told(said, {**live, "data": {**live["data"], "text": "[PI GOAL ACTIVE goalId=another-goal]"}}) is None
    assert told(said, {**live, "data": {**live["data"], "text": "Tidy on."}}) is None       # a head that is none
    assert told(said, {**live, "data": {**live["data"], "kind": "auditor", "text": "Tidy on."}}) == PROGRESS
    assert told(said, {**live, "data": {**live["data"], "op": "clear", "text": "Tidy on."}}) == PROGRESS   # nor this
    assert told(said, {**live, "data": "x"}) == PROGRESS
    bare = goal_said(OWN, True, call_id="u2")
    del bare["message"]["details"]                                   # a result of the tool's that says no goal
    assert told(said, bare) is None
    gone = goal_said(OWN, True, call_id="u3")
    gone["message"]["details"]["goal"] = None                        # and one that says there is none
    assert told(said, gone) is None
    for unfit in ({"version": 4}, {"goal": {"id": "no id, this"}}, {"goal": {"id": 7}}, {"goal": "x"}):
        other = goal_said(OWN, True, call_id="u4")
        other["message"]["details"] = {**other["message"]["details"], **unfit}
        assert told(said, other) is None, unfit
    unversioned = goal_said(OWN[1:], True, call_id="u5")             # the result that saves a scheduling decision
    del unversioned["message"]["details"]["version"]
    assert told(said, unversioned) == GoalTasks(GOAL_ID, OWN_LINES[1:], True)
    assert told(said, focused(), goal_said(OWN, True, tool="bash", call_id="u6")) == NONE_YET   # no tool of the goal's
    lines = lined(header(), said, user("Do it."), calling(tasks("s1")))
    broken = [lines[0], lines[1], '{"type":"message","message":{"role":"toolResult","toolName":"update_goal_task",',
              *lines[2:]]
    assert judge(broken, whole=True).tasks is None                   # a line that may have told of the goal, unread
    assert judge(lines, whole=True).tasks == PROGRESS


def test_no_other_reading_carries_a_goals_tasks():
    reading = judge(lined(header(), goal_said(OWN, True), user("Do it."), calling(call("b1"))), whole=True)
    assert reading.waiting and reading.tasks is None                 # only where a task list's call waits
    answered = judge(lined(header(), goal_said(OWN, True), user("Do it."), calling(tasks("s1")),
                           goal_said(OWN, True, tool="set_goal_tasks", call_id="s1")), whole=True)
    assert answered.tasks is None and answered.waiting == ()
    assert Reading("none") == Reading("none", tasks=PROGRESS)        # and no reading is compared by them


def test_the_captured_records_say_what_the_captured_pages_show():
    def before(name, stop):
        """The captured entries up to the `stop`-th `set_goal_tasks` call of the run `name`, that call the last."""
        taken, seen = [], 0
        for run_name in ("fresh", "first-1", "first-1-down", "first-1-down-down", "first-1-up", "first-2", "first-3",
                         "first-3-down", "first-kept", "gated-1", "gated-2", "gated-3", "gated-confirmed"):
            for entry in paged_recorded(run_name):
                taken.append(entry)
                message = entry.get("message") or {}
                if message.get("role") == "assistant" and any(
                        block.get("name") == "set_goal_tasks" for block in message.get("content") or []):
                    seen += 1
                    if seen == stop:
                        return taken
            if run_name == name:
                break
        raise AssertionError((name, stop, seen))
    for stop, name, pages in ((1, "first-1", 3), (2, "gated-1", 3), (3, "long-1", 18)):
        reading = judge(lined(header(), *before("gated-confirmed", stop)), whole=True)
        assert reading.state == "none" and len(reading.waiting) == 1, name
        asked, cause = on_screen(reading, paged(name))
        assert cause is None and isinstance(asked.asked, ReviewAsked) and (asked.asked.page, asked.asked.pages) == (
            1, pages), name
    assert reading.tasks.lines == OWN_LINES and reading.tasks.gate is True


# The whole review, and each page of it.

@pytest.mark.parametrize("size", ["120x50", "80x30"])
def test_the_first_page_of_a_review_whose_every_line_the_record_says_is_the_one_question_of_the_whole_review(size):
    reading, cause = reviewed("first-1", NONE_YET, tasks("s1", change_summary="First plan"), size=size)
    assert cause is None and reading == Reading("pending", ReviewAsked(TASKS_CALL + "s1", AT, FIRST, 3))
    assert (reading.asked.page, reading.asked.pointer, reading.asked.summary) == (1, 1, "First plan")
    down, cause = reviewed("first-1-down", NONE_YET, tasks("s1"), size=size)
    assert cause is None and down.asked == reading.asked and (down.asked.page, down.asked.pointer) == (1, 2)
    for name, page, pointer in (("first-2", 2, 1), ("first-3", 3, 1), ("first-3-down", 3, 2)):
        # A later page: nothing checked the pages before it, so it is a page of its own, whatever the record says.
        other, cause = reviewed(name, NONE_YET, tasks("s1"), size=size)
        assert cause is None and isinstance(other.asked, TasksAsked), name
        assert (other.asked.call_id, other.asked.pointer) == (f"{PAGE_CALL}{page}#s1", pointer), name
        # But for the gateway's own walk, which has held every page before it to the same review.
        walked, cause = reviewed(name, NONE_YET, tasks("s1"), size=size, walked=True)
        assert cause is None and walked.asked == reading.asked, name
        assert (walked.asked.page, walked.asked.pointer, walked.asked.last) == (page, pointer, page == 3), name
    gated, cause = reviewed("gated-1", NONE_YET, tasks("s1", block_completion=True), size=size)
    assert cause is None and gated.asked.lines[2] == "Proposed completion gate: enabled"
    assert gated.asked != reading.asked


def test_every_page_of_a_long_review_over_tasks_with_progress_is_told_beforehand():
    for name, page in (("long-1", 1), ("long-2", 2), ("long-3", 3), ("long-4", 4), ("long-5", 5), ("long-17", 17),
                       ("long-18", 18)):
        reading, cause = reviewed(name, PROGRESS, tasks("s1", THIRTY, change_summary="A long plan"), walked=True)
        assert cause is None and reading.asked == ReviewAsked(TASKS_CALL + "s1", AT, LONG, 18), name
        assert reading.asked.page == page
        seen, cause = reviewed(name, PROGRESS, tasks("s1", THIRTY, change_summary="A long plan"))
        assert cause is None and isinstance(seen.asked, ReviewAsked if page == 1 else TasksAsked), name
    wide, cause = reviewed("wide-4", PROGRESS, tasks("s1", WIDE, block_completion=False), walked=True)
    assert cause is None and (wide.asked.page, wide.asked.pages) == (4, 6)
    assert wide.asked.lines[:6] == ("Current completion gate: enabled", *OWN_LINES, "",
                                    "Proposed completion gate: disabled")
    small, cause = reviewed("small-1", PROGRESS, tasks("s1", TWO))
    assert cause is None and (small.asked.page, small.asked.pages) == (1, 4)


@pytest.mark.parametrize("stale", [
    [dict(OWN[0], status="canceled"), *OWN[1:]],                             # a task done, and said otherwise
    [dict(OWN[0], title="Wreck the index page"), *OWN[1:]],                  # another title
    [dict(OWN[0], evidence="checked"), *OWN[1:]],                            # another evidence
], ids=["status", "title", "evidence"])
def test_a_later_page_is_never_the_whole_reviews_question_though_every_line_of_it_is_as_the_record_says(stale):
    """The review's finding (2026-12-09): the record's newest word of the goal's own tasks is not what pi-goal-x
    drew on page 1, as where the goal's file was changed with no word in this record, and the difference keeps
    each line's count of wrapped parts, so that every later page is the same. With the dialog at page 2 the item
    of the whole review would show a first page that nobody saw. It is the page's own item instead."""
    lines, gate = goaltasks.own_lines({"tasks": stale, "blockCompletion": True})
    said = GoalTasks(GOAL_ID, lines, gate)
    told_pages = goaldialogs.pages_of(goaldialogs.review_lines(said, {"tasks": THIRTY}))
    assert told_pages[0] != goaldialogs.pages_of(LONG)[0]                   # page 1 as the record would have it
    assert told_pages[2:] == goaldialogs.pages_of(LONG)[2:] and len(told_pages) == 18   # and every page from the third
    for name in ("long-3", "long-4", "long-17", "long-18"):
        reading, cause = reviewed(name, said, tasks("s1", THIRTY))
        assert cause is None and isinstance(reading.asked, TasksAsked), name
        assert reading.asked.call_id.startswith(PAGE_CALL), name
        assert reading.asked.shown == tuple(goaldialogs.tasksbox.read(paged(name)).body), name   # the page that stands
    first, cause = reviewed("long-1", said, tasks("s1", THIRTY))           # and at page 1 the screen belies it
    assert cause is None and isinstance(first.asked, TasksAsked)


# The captured review's first three pages are the goal's gate and its own three tasks (pages 1 and 2, the third
# task's last word on page 3) and the proposed gate (page 3). A word of the record that is not the goal's shows on
# the pages that hold the difference, and on no other: a look bears out the page that stands, and that page alone.
@pytest.mark.parametrize("own, unseen", [
    (GoalTasks(GOAL_ID, OWN_LINES, False), {"long-2"}),                     # another gate: on pages 1 and 3
    (GoalTasks(GOAL_ID, (OWN_LINES[0].replace("written", "checked"), *OWN_LINES[1:]), True), {"long-2", "long-3"}),
    (GoalTasks(GOAL_ID, (OWN_LINES[0].replace("complete", "pending "), *OWN_LINES[1:]), True), {"long-2", "long-3"}),
    (GoalTasks(GOAL_ID, OWN_LINES[:2], True), {"long-1"}),                  # its last task not said: from page 2 on
    (GoalTasks(GOAL_ID, (*OWN_LINES, '- "t3": "More" [pending]'), True), set()),   # a page more: no page fits
    (GoalTasks(GOAL_ID, (), True), set()), (None, set()),
], ids=["gate", "evidence", "status", "a task fewer", "a task more", "none", "not said"])
def test_a_page_that_the_records_word_does_not_tell_line_for_line_is_a_page_of_its_own_as_it_was(own, unseen):
    """CC-171's item, a page an answer: the fallback wherever the page that stands is not the predicted one."""
    for name in ("long-1", "long-2", "long-3"):
        reading, cause = reviewed(name, own, tasks("s1", THIRTY), walked=True)
        assert cause is None, name                                          # by its place, as before
        if name in unseen:    # the page holds nothing of the difference: the gateway's walk meets it at its page
            assert isinstance(reading.asked, ReviewAsked), name
            assert reading.asked != ReviewAsked(TASKS_CALL + "s1", AT, LONG, 18), name
        else:
            assert isinstance(reading.asked, TasksAsked) and reading.asked.call_id.startswith(PAGE_CALL), name
        whole, cause = reviewed(name, PROGRESS, tasks("s1", THIRTY), walked=True)
        assert cause is None and whole.asked == ReviewAsked(TASKS_CALL + "s1", AT, LONG, 18), name
        seen, cause = reviewed(name, own, tasks("s1", THIRTY))             # and what the reader makes an item of
        assert cause is None and isinstance(seen.asked, ReviewAsked) is (name == "long-1" and name in unseen), name


def test_a_line_that_the_page_shows_a_character_otherwise_is_not_the_reviews():
    real = paged("long-2")
    at = next(n for n, line in enumerate(real) if "cks\" [pending]" in line)
    for changed in (real[at].replace("pending", "skipped"), real[at].replace('cks" [pending] ', 'cks"  [pending]'),
                    real[at].replace("cks", "ckz"), real[at].replace('cks" [pending] ', 'cks" [pending]x')):
        assert len(changed) == len(real[at]) and changed != real[at]
        shown = [*real[:at], changed, *real[at + 1:]]
        told = dataclasses.replace(waiting(tasks("s1", THIRTY)), tasks=PROGRESS)
        reading, cause = on_screen(told, shown, walked=True)
        assert cause is None and isinstance(reading.asked, TasksAsked), changed
    under = next(n for n, line in enumerate(real) if '  - "t2a": "Check the links" [' in line)
    shifted = real[under].replace('  - "t2a": "Check the links" [', '- "t2a": "Check the links" [  ')   # no subtask
    assert len(shifted) == len(real[under]) and shifted != real[under]
    reading, cause = on_screen(dataclasses.replace(waiting(tasks("s1", THIRTY)), tasks=PROGRESS),
                               [*real[:under], shifted, *real[under + 1:]], walked=True)
    assert cause is None and isinstance(reading.asked, TasksAsked)           # a line's indent is the line's own
    blank = [*real[:at], real[at].replace('cks" [pending]', "              "), *real[at + 1:]]
    told = dataclasses.replace(waiting(tasks("s1", THIRTY)), tasks=PROGRESS)
    assert on_screen(told, blank, walked=True)[1] == "match"
    assert isinstance(on_screen(told, real, walked=True)[0].asked,
                      ReviewAsked)


def test_a_line_that_the_item_could_not_show_as_the_dialog_does_leaves_the_review_a_page_an_item():
    secret = "sk-ant-" + "a1B2" * 12                                          # the cleaning masks it wherever served
    listed = [dict(TASKS[0], title=f"Rotate {secret}"), *TASKS[1:]]
    lines = goaldialogs.review_lines(NONE_YET, {"tasks": listed})
    assert any(goaldialogs.sanitize(line) != line for line in lines)
    pages = goaldialogs.pages_of(lines)
    box = goaldialogs.tasksbox.Box(1, tuple(pages[0]), 0, False, 1, len(pages))
    assert goaldialogs._review("s1", AT, {"tasks": listed}, box, NONE_YET) is None
    assert goaldialogs._review("s1", AT, {"tasks": TASKS}, dataclasses.replace(
        box, pages=3), NONE_YET) == ReviewAsked(TASKS_CALL + "s1", AT, FIRST, 3)
    assert goaldialogs._review("s1", AT, {"tasks": TASKS}, dataclasses.replace(box, page=4, pages=3), NONE_YET) is None
    assert goaldialogs._review("s1", AT, {"tasks": TASKS}, dataclasses.replace(box, page=0, pages=3), NONE_YET) is None
    # And an item of such lines, were one ever shaped, is answered at the terminal: it cannot say what the pages show.
    masked = goalask.shape_review(PI, ReviewAsked(TASKS_CALL + "s1", AT, tuple(lines), 3), positron_hosts=(),
                                  first_seen=AT)
    assert masked["marks"]["needs_pane"] == ANSWER_IN_PANE and not any(one["enabled"] for one in masked["options"])
    plain = goalask.shape_review(PI, ReviewAsked(TASKS_CALL + "s1", AT, FIRST, 3), positron_hosts=(), first_seen=AT)
    assert plain["marks"]["needs_pane"] is None and all(one["enabled"] for one in plain["options"])
    assert "1 page at" in goalask.shape_review(PI, ReviewAsked(TASKS_CALL + "s1", AT, FIRST[:1], 1),
                                               positron_hosts=(), first_seen=AT)["context"]


def test_the_proposal_must_be_the_calls_too_and_the_script_and_two_call_rules_stand():
    renamed = [THIRTY[0], dict(THIRTY[1], title="Made-up step 2 of another plan"), *THIRTY[2:]]
    assert reviewed("long-4", PROGRESS, tasks("s1", renamed)) == (UNFIT, "match")
    page, cause = reviewed("long-2", PROGRESS, tasks("s1", renamed), walked=True)   # a page that does not show it
    assert cause is None and isinstance(page.asked, ReviewAsked) and page.asked.lines != LONG
    fewer = reviewed("long-2", PROGRESS, tasks("s1", THIRTY[:27]))[0].asked                # a page fewer than shown
    assert fewer.call_id.startswith(PAGE_CALL)
    script = call("k1", "codemode", code="await tools.set_goal_tasks({})")
    assert reviewed("long-1", PROGRESS, script, tasks("s1", THIRTY)) == (UNFIT, "script")
    assert reviewed("long-1", PROGRESS, tasks("s1", THIRTY), tasks("s2", THIRTY)) == (UNFIT, "match")
    assert reviewed("long-1", PROGRESS, tasks("s1", THIRTY, block_completion="yes")) == (UNFIT, "match")


def test_a_review_of_more_pages_than_one_answer_may_turn_is_a_page_an_answer(monkeypatch):
    assert goaldialogs.REVIEW_PAGES_MOST >= 18
    monkeypatch.setattr(goaldialogs, "REVIEW_PAGES_MOST", 17)
    reading, cause = reviewed("long-1", PROGRESS, tasks("s1", THIRTY))
    assert cause is None and reading.asked.call_id == PAGE_CALL + "1#s1"
    monkeypatch.setattr(goaldialogs, "REVIEW_PAGES_MOST", 18)
    assert isinstance(reviewed("long-1", PROGRESS, tasks("s1", THIRTY))[0].asked, ReviewAsked)


def test_the_whole_lists_dialog_of_an_unpatched_build_is_read_as_it_was_whatever_the_record_says():
    from tests.goalpanes import screen
    reading, cause = on_screen(dataclasses.replace(waiting(tasks("s1")), tasks=PROGRESS), screen("tasks-open"))
    assert cause is None and isinstance(reading.asked, TasksAsked) and reading.asked.page is None


# The item.

def review_pane(tmp_path, at="first-1", block=None, before=(focused(),), keys=FIRST_KEYS):
    return made(tmp_path, block or tasks("s1", change_summary="First plan"), keys, at, draft=False, screens=paged,
                before=before)


def test_the_item_of_a_review_shows_the_whole_of_it_at_its_first_page_and_a_later_page_has_its_own(tmp_path):
    ctx, pane = review_pane(tmp_path)
    reading = read(ctx)
    assert reading.state == "pending" and isinstance(reading.asked, ReviewAsked) and reading.tasks is None
    item = item_of(ctx)
    assert item["id"] == native_id(SID, TASKS_CALL + "s1") and goalask.is_tasks(item)
    assert item["ask"] == "Task list confirmation"
    assert item["context"] == (
        "First plan\n\n```text\nCurrent completion gate: disabled\n\nProposed completion gate: disabled\n"
        '- "t1": "Write the index page"\n- "t2": "Run the fixture\'s checks"\n  - "t2a": "Check the links"\n```\n\n'
        "This review has 3 pages at the terminal. Confirm turns each page that is left there, checked against "
        "what is shown here before its key, and confirms the last.")
    assert item["context_format"] == "markdown"                             # the review in its block, as it stands
    assert [(one["key"], one["label"], one["description"], one["enabled"]) for one in item["options"]] == [
        ("1", "Confirm task list", "Replace the current task list with this structure.", True),
        ("2", "Keep current tasks", "Leave the existing task list unchanged.", True)]
    assert item["risk"] == {"level": "risky", "rule": goalask.TASKS_RULE, "context_word": None}
    pane.at = "first-1-down"                                                # the pointer moved at the terminal
    read(ctx, 1)
    assert item_of(ctx)["id"] == item["id"] and get_item(ctx.db, item["id"])["rev"] == item["rev"]
    for page in (2, 3):                                                     # he turned a page at the terminal
        pane.at = f"first-{page}"
        read(ctx, 1)
        other = item_of(ctx)                                                # one item still: that page's own
        assert other["native"]["tool_use_id"] == f"{PAGE_CALL}{page}#s1"
        assert other["options"][0]["label"] == ("Confirm task list" if page == 3 else "Next page")
        assert get_item(ctx.db, item["id"])["state"] == "resolved_elsewhere"


def test_the_item_of_a_long_review_shows_the_goals_own_tasks_with_their_progress(tmp_path):
    ctx, pane = review_pane(tmp_path, "long-1", tasks("s1", THIRTY), before=(focused(), goal_said(OWN, True)),
                            keys={})
    assert isinstance(read(ctx).asked, ReviewAsked)
    context = item_of(ctx)["context"]
    assert context.startswith("```text\nCurrent completion gate: enabled\n" + "\n".join(OWN_LINES) + "\n\nProposed "
                              "completion gate: enabled\n- \"t1\": \"Made-up step 1 of the fixture's plan\"\n")
    assert context.count("\n") == 39 and "\n```\n\nThis review has 18 pages at the terminal." in context


def test_a_review_that_the_record_does_not_tell_is_a_page_an_item_and_becomes_one_item_when_it_does(tmp_path):
    ctx, pane = review_pane(tmp_path, "long-1", tasks("s1", THIRTY), before=(), keys={})
    reading = read(ctx)                                                      # no word of the goal's own tasks
    assert reading.asked.call_id == PAGE_CALL + "1#s1"
    page = item_of(ctx)
    assert [one["label"] for one in page["options"]] == ["Next page", "Keep current tasks"]
    pane.entries.insert(1, goal_said([dict(OWN[0], evidence="checked"), *OWN[1:]], True))   # a word the page belies
    pane.save()
    assert read(ctx, 1).asked.call_id == PAGE_CALL + "1#s1"
    pane.entries[1] = goal_said(OWN, True)                                   # and the one that it does
    pane.save()
    assert isinstance(read(ctx, 1).asked, ReviewAsked)
    whole = item_of(ctx)
    assert whole["id"] == native_id(SID, TASKS_CALL + "s1") != page["id"]
    assert get_item(ctx.db, page["id"])["state"] == "resolved_elsewhere"


def test_a_positron_sessions_review_is_withheld_as_its_context_is(tmp_path):
    asked = ReviewAsked(TASKS_CALL + "s1", AT, LONG, 18)
    work = dataclasses.replace(PI, group="Positron/builds")
    shaped = goalask.shape_review(work, asked, positron_hosts=(), first_seen=AT)
    plain = goalask.shape_review(PI, asked, positron_hosts=(), first_seen=AT)
    assert (shaped["positron"], plain["positron"]) == (True, False) and "Made-up step" in shaped["context"]
    ctx = make_ctx(tmp_path)
    pushed = snapshot(put_item(ctx.db, {**shaped, "stream": "blocking"}, AT, ctx.tag_key))
    assert pushed["withheld"] is True and (pushed["ask"], pushed["context"], pushed["options"]) == (None, None, None)
    assert not any(word in json.dumps(pushed) for word in ("Made-up", "index page", "written"))


def test_no_log_line_of_a_reviews_reading_names_a_task(tmp_path, caplog):
    import logging
    caplog.set_level(logging.DEBUG)
    ctx, pane = review_pane(tmp_path, "long-1", tasks("s1", THIRTY), before=(focused(), goal_said(OWN, True)),
                            keys={})
    read(ctx)
    item_of(ctx)
    pane.at = "long-18"
    read(ctx, 1)
    run(ctx.engine.tick())
    logged = "\n".join(record.getMessage() for record in caplog.records)
    assert not any(word in logged for word in ("Made-up", "index page", "written", "fixture's checks"))
    assert [one["id"] for one in open_items(ctx.db)] == [native_id(SID, PAGE_CALL + "18#s1")]


# The goal's word often lies before the record's tail.

def test_a_tail_that_says_nothing_of_the_goals_tasks_under_a_waiting_call_is_read_again_from_further_back(
        tmp_path, monkeypatch):
    looks = []
    tail = pinative._tail

    def counted(path, listed, back=None, most=pinative.TAIL_BYTES, kept=None):
        looks.append(back is not None)                                       # whether it looks further back
        return tail(path, listed, back, most, kept)
    monkeypatch.setattr(pinative, "_tail", counted)
    filler = [user("x" * 8000) for _ in range(40)]                           # more than a tail of other words
    # pi-goal-x writes two entries before every request to the model, so the goal's own word is soon none of
    # the last few lines that name an entry of a goal's
    filler += [{"type": "custom", "customType": "pi-goal-live-tails", "data": {"op": op}}
               for _ in range(pinative.GOAL_LINES) for op in ("tail", "fresh")]

    def record(name, *before, block=None):
        root = tmp_path / name
        GoalPane(root, block or tasks("s1", THIRTY), {}, "long-1", draft=False, screens=paged, before=before)
        looks.clear()
        reading, lines = pinative.read_record((root,), SID)
        return reading, lines, list(looks)

    reading, lines, looked = record("far", focused(), goal_said(OWN, True), *filler)
    assert sum(map(len, lines)) < pinative.TAIL_BYTES < 40 * 8000
    assert judge(lines, whole=False).tasks is None                           # the tail by itself does not say them
    whole = [line.encode() for line in lined(*pinative_entries(tmp_path / "far"))]
    taken = pinative.goal_lines(whole)                                       # nor the lines taken for the goal's state
    assert len(taken) == pinative.GOAL_LINES and judge(lines, whole=False, earlier=taken).tasks is None
    assert reading.tasks == PROGRESS and looked == [False, True]             # and the look further back does
    assert reading.state == "none" and [tool for _, tool, _ in reading.waiting] == ["set_goal_tasks"]
    reading, _, looked = record("near", *filler, goal_said(OWN, True))
    assert reading.tasks == PROGRESS and looked == [False]                   # said in the tail: one read
    reading, _, looked = record("nowhere", *filler)
    assert reading.tasks is None and looked == [False, True]                 # said nowhere: looked for, once
    reading, _, looked = record("other", focused(), goal_said(OWN, True), *filler, block=call("b1"))
    assert reading.tasks is None and looked == [False]                       # and for no other call's sake
    root = tmp_path / "round"
    GoalPane(root, tasks("s1", THIRTY), {}, "long-1", draft=False, screens=paged,
             before=(focused(), goal_said(OWN, True), *filler))
    looks.clear()
    assert pinative.read_local((root,), SID)[0].tasks == PROGRESS and looks == [False, True]   # the reader's round too
    looks.clear()
    assert pinative.read_local((root,), SID, earlier=True)[0].tasks == PROGRESS and looks == [True]


def pinative_entries(root):
    (record,) = root.glob("*/*.jsonl")
    return [json.loads(line) for line in record.read_text().splitlines()]


def test_the_one_line_taken_for_the_tasks_is_the_newest_that_may_say_them_and_tells_the_goals_state_nothing():
    from agent_inbox.readers import goaltasks
    live = {"type": "custom", "customType": "pi-goal-live-tails", "data": {"op": "fresh"}}
    quoted = user('He said "toolName": "update_goal_task" and "customType": "pi-goal-focus".')
    odd = {"type": "custom", "customType": "ext", "data": {"subtoolName": "update_goal_task",
                                                           "mycustomType": "pi-goal-focus"}}   # other members' names
    lines = lined(goal_said(OWN, True), focused(), goal_said(OWN[1:], False, call_id="u2"), live, quoted, odd,
                  user("x"))
    assert goaltasks.newest(lines) == [lines[2]] and goaltasks.newest([line.encode() for line in lines]) == [
        lines[2].encode()]
    assert goaltasks.newest(lines[:2]) == [lines[1]] and goaltasks.newest(lines[3:]) == [] == goaltasks.newest([])
    tail = lined(header(), user("Do it."), calling(tasks("s1")))
    reading = judge(tail, whole=False, said=lines[:1])
    assert reading.tasks == PROGRESS and reading.told is None and reading.goal is None   # the tasks, and no state
    assert judge(tail, whole=False, earlier=lines[:1]).told is not None      # as the lines taken for the state tell
    other = {"type": "custom_message", "customType": "pi-goal-event", "content": "x",
             "details": {"kind": "checkpoint", "goalId": "another-goal", "status": "active"}}
    assert judge(tail, whole=False, said=lines[:1], earlier=lined(other)).tasks is None   # and what follows it is heard
