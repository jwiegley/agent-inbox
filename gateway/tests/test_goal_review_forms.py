"""One call, one form (C8.29; the review of CC-176, 2026-12-09). A task list's review has several forms, each an
item of its own: the whole review's, which is the first page's alone, and each page's. Which one a reading shows
turns with the page that stands. For one call no two of them are ever to be answered at once: while John's
answer to one form is held or being sent no other form is made, and a reading that was read before an answer
to a form had its receipt makes no form and brings none back.

The engine's part, by readings given to it with the time of each read; the answers' own path is
`tests.test_goal_review_answer`."""
import pytest

from agent_inbox.executors import native
from agent_inbox.lifecycle import close
from agent_inbox.readers.goaldialogs import PAGE_CALL, QUEST_CALL, STEP, TASKS_CALL, ReviewAsked, TasksAsked
from agent_inbox.receipts import new_receipt
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_items, put_item
from tests.goalpanes import tasks
from tests.test_goal_review import NONE_YET, reviewed
from tests.test_piasks import SID, T0, card, engine_of, state_of, tick

CALL = tasks("s1", change_summary="First plan")
WHOLE = native_id(SID, TASKS_CALL + "s1")
DEVICE, ANSWER = "d" * 32, "a" * 32


def page_id(number, call="s1"):
    return native_id(SID, f"{PAGE_CALL}{number}#{call}")


def shows(page, own=NONE_YET):
    """The reader's reading of the review at the page `page`: the whole review's at the first where the record
    says the goal's own tasks, `own`, and that page's own everywhere else."""
    reading, cause = reviewed(f"first-{page}", own, CALL)
    assert cause is None and isinstance(reading.asked, ReviewAsked if page == 1 and own is not None else TasksAsked)
    return reading


def answered(ctx, item_id, state, at, receipt=("sending", None, "Sending 1")):
    """Give the stored item `item_id` an answer of a device's, in `state`, with a receipt stamped `at`."""
    stored = get_item(ctx.db, item_id)
    mine = {"answer_id": ANSWER, "by": "app", "device_id": DEVICE, "via": None, "path": "screen", "choice": "1",
            "condition": None, "text": None, "given_at": None, "hold_id": None, "due_at": None,
            "receipt": new_receipt(*receipt, at), "decision": None}
    return put_item(ctx.db, {**stored, "state": state, "stream": None, "answer": mine}, at, ctx.tag_key)


def settled(ctx, item_id, at, state="resolved_elsewhere", code="superseded", **args):
    """Close the stored item `item_id` at `at` as an answer's settling leaves it, its receipt stamped then."""
    held = answered(ctx, item_id, "sending", at, ("refused", "review_stopped", "Stopped"))
    return put_item(ctx.db, close(held, state, code, at, ctx.cfg.tz, **args), at, ctx.tag_key)


def rows(ctx):
    return {item_id: state_of(ctx, item_id) for item_id in (WHOLE, page_id(1), page_id(2), page_id(3))
            if get_item(ctx.db, item_id) is not None}


def test_the_whole_reviews_item_is_the_first_pages_and_a_page_turned_at_the_terminal_changes_the_form(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, shows(1))
    assert rows(ctx) == {WHOLE: ("open", "blocking", None)}
    tick(ctx, engine, T0 + 10, shows(2), read_at=T0 + 9)                       # one leaves and one comes, in one tick
    assert rows(ctx) == {WHOLE: ("resolved_elsewhere", None, "answered_in_pane"),
                         page_id(2): ("open", "blocking", None)}
    # Rule 13's close is no answer's settling: the next page's reading, read before that tick, makes its form
    tick(ctx, engine, T0 + 12, shows(3), read_at=T0 + 9.5)
    assert rows(ctx)[page_id(2)][2] == "answered_in_pane" and rows(ctx)[page_id(3)] == ("open", "blocking", None)
    assert [one["id"] for one in open_items(ctx.db) if one["state"] == "open"] == [page_id(3)]


@pytest.mark.parametrize("state", ["held", "sending"])
def test_while_an_answer_to_one_form_is_in_hand_no_other_form_is_made_and_it_is_still_the_boxs_row(tmp_path, state,
                                                                                                    monkeypatch):
    monkeypatch.setitem(native._SENDING, (DEVICE, ANSWER), 0.0)                # an executor of this process has it
    monkeypatch.setattr(native, "SENDING_BOUND_S", float("inf"))
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, shows(1))
    answered(ctx, WHOLE, state, T0 + 1)
    for at, page in ((T0 + 5, 2), (T0 + 7, 3)):                                # as the gateway's own walk turns them
        card(ctx, f"qna:0000000{int(at - T0):05d}")
        tick(ctx, engine, at, shows(page))
        assert rows(ctx) == {WHOLE: (state, None, None)}
        assert state_of(ctx, f"qna:0000000{int(at - T0):05d}")[2] == "superseded"   # a card gives way to it still
    card(ctx, "qna:00000000ffff")
    tick(ctx, engine, T0 + 9, shows(1), read_at=T0)                            # its own form, of an older reading
    assert rows(ctx) == {WHOLE: (state, None, None)} and state_of(ctx, "qna:00000000ffff")[2] == "superseded"
    ctx, engine = engine_of(tmp_path / "page")                                 # and the other way about
    tick(ctx, engine, T0, shows(1, None))
    assert rows(ctx) == {page_id(1): ("open", "blocking", None)}
    answered(ctx, page_id(1), state, T0 + 1)
    tick(ctx, engine, T0 + 5, shows(1))                                        # the record's word has arrived
    assert rows(ctx) == {page_id(1): (state, None, None)}


def test_a_reading_read_before_an_answer_settled_makes_no_form_and_brings_none_back(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, shows(1))
    settled(ctx, WHOLE, T0 + 10)                                               # a walk stopped at the third page
    closed = {WHOLE: ("resolved_elsewhere", None, "superseded")}
    tick(ctx, engine, T0 + 11, shows(1), read_at=T0 + 9)                       # the reader's word of the first page
    assert rows(ctx) == closed                                                 # does not bring the item back
    tick(ctx, engine, T0 + 12, shows(2), read_at=T0 + 9.999)                   # nor does a page that the walk passed
    assert rows(ctx) == closed                                                 # make an item
    tick(ctx, engine, T0 + 13, shows(3), read_at=T0 + 10)                      # a reading that is no older does
    assert rows(ctx) == closed | {page_id(3): ("open", "blocking", None)}
    ctx, engine = engine_of(tmp_path / "back")
    tick(ctx, engine, T0, shows(1))
    settled(ctx, WHOLE, T0 + 10)
    tick(ctx, engine, T0 + 21, shows(1), read_at=T0 + 20)                      # the first page seen again, afresh:
    assert rows(ctx) == {WHOLE: ("open", "blocking", None)}                    # the whole review's item is back


def test_an_answered_reviews_last_page_makes_no_item_of_a_reading_read_before_its_answer_was_recorded(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, shows(1))
    settled(ctx, WHOLE, T0 + 10, "answered", "answered", key="1", secs=3)
    tick(ctx, engine, T0 + 11, shows(3), read_at=T0 + 9)
    assert rows(ctx) == {WHOLE: ("answered", None, "answered")}


def test_the_forms_of_a_review_are_those_of_its_own_call_of_its_own_session(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, shows(1))
    whole = get_item(ctx.db, WHOLE)

    def stored(asked_id, session=SID):
        item_id = native_id(session, asked_id)
        made = {**whole, "id": item_id, "native": {**whole["native"], "tool_use_id": asked_id},
                "asker": {**whole["asker"], "session_id": session}}
        return put_item(ctx.db, made, T0, ctx.tag_key)
    stored(PAGE_CALL + "2#s1")
    stored(TASKS_CALL + "s2")                                                  # another call's review
    stored(PAGE_CALL + "2#s2")
    quest = stored(QUEST_CALL + "s1" + STEP + "1")                             # a questionnaire's tab
    stored(PAGE_CALL + "3#s1", "9f8e7d6c-1794000600")                          # another session's
    assert {one["id"] for one in engine._review_forms(SID, whole)} == {WHOLE, page_id(2)}
    other = get_item(ctx.db, page_id(2, "s2"))
    assert {one["id"] for one in engine._review_forms(SID, other)} == {native_id(SID, TASKS_CALL + "s2"),
                                                                       page_id(2, "s2")}
    assert engine._review_forms(SID, quest) == []


def test_a_form_whose_answer_is_kept_for_another_try_is_still_the_boxs_row_whatever_the_age_of_the_reading(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, shows(1))
    answered(ctx, WHOLE, "delivering", T0 + 5, ("retrying", "other_box", "Answered 1, not delivered yet"))
    card(ctx)
    tick(ctx, engine, T0 + 6, shows(1), read_at=T0 + 4)                        # read before that receipt
    assert rows(ctx) == {WHOLE: ("delivering", None, None)}                    # the rule is for a form to be made
    assert state_of(ctx, "qna:00000000aaaa")[2] == "superseded"
