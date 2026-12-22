"""John's answer to pi-goal-x's questionnaire and to its task list confirmation, given in the dialog by the
gateway itself (C8.29; CC-159): the record read afresh, the terminal looked at before a key is sent, Down and Up
a row at a time and each seen to land, the record and the screen read again before Enter, no key after it, and
what came of it read from the screen and the call's result. The terminal shows the real captures, one after
another as the keys moved the real dialogs (`tests.goalpanes`); the session's file is a real file of the test's."""
import asyncio
import dataclasses
import json

import pytest

from agent_inbox import settings
from agent_inbox.engine import Engine
from agent_inbox.executors import native, nativegoalask, ownsubmit
from agent_inbox.executors.native import key_argv, look_argv, target_of
from agent_inbox.lifecycle import close
from agent_inbox.readers.goaldialogs import PAGE_CALL, QUEST_CALL, TASKS_CALL
from agent_inbox.readers.pinative import PiNative
from agent_inbox.shape import goalask
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_items, put_item, txn
from agent_inbox.vocab import SUBMIT_ANSWERS
from tests.fakes import FakeSources
from tests.goalpanes import (CANCELLED, FIRST_KEYS, GATED_KEYS, KEPT, MANY, MANY_KEYS, ONE, ONE_ANSWERS, ONE_KEYS, SET,
                             TASKS_KEYS, GoalPane, paged, quest, screen, tasks)
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run, argvs
from tests.test_native_answer import PANE, Catalog, answer, receipt, records
from tests.test_piasks import PI, SID
from tests.wardenboxes import ran

NAME = PI.tmux_session
CLIO = dataclasses.replace(PI, host="clio", remote="clio")
ONE_ID = native_id(SID, QUEST_CALL + "q1#1")
TASKS_ID = native_id(SID, TASKS_CALL + "s1")
T0 = 1796004600.0


pytestmark = pytest.mark.usefixtures("no_waits")


def made(tmp_path, block, keys, at, *, far=False, session=None, tick=True, **more):
    """A context whose engine has made the item of the dialog that the session's pane shows, read by the real
    reader from the session's file and its pane, at its second round: `(ctx, pane, item)`."""
    ctx = make_ctx(tmp_path / "state")
    pane = GoalPane(tmp_path / "pi", block, keys, at, far=far, **more)
    session = session or (CLIO if far else PI)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.device = enrol(ctx)
    read(ctx, far, 2)
    if tick:
        run(ctx.engine.tick())
    pane.calls.clear()
    pane.targets.clear()
    found = open_items(ctx.db)
    return ctx, pane, (found[0] if found else None)


def read(ctx, far=False, rounds=1):
    async def go():
        from agent_inbox.readers import wardenscreen
        for _ in range(rounds):
            await (ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
        wardenscreen.stop(ctx.pinative)
    run(go())


def state(ctx, item_id):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def stopped(ctx, pane, item_id, why, keys=(), n=None):
    assert pane.keys == list(keys)
    assert state(ctx, item_id) == kept_as(receipt(ctx), why, n)


# One question.

def test_the_pointed_option_takes_enter_alone_after_two_looks_and_the_record_confirms_it(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    assert item["id"] == ONE_ID and goalask.is_quest(item)
    status, body = answer(ctx, item, "2")
    assert status == 202 and pane.keys == ["Enter"]
    assert argvs(pane)[:3] == [look_argv(target_of(NAME)), look_argv(PANE), key_argv(PANE, "Enter")]
    assert all(argv == look_argv(PANE) for argv in argvs(pane)[3:])            # after Enter: looks, and no key
    assert receipt(ctx) | {"at": None} == {"state": "recorded", "code": None, "text": "\u2713 Recorded", "at": None}
    assert state(ctx, ONE_ID) == ("answered", None, "answered")
    assert [(one["status"], one.get("reason"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", None, 0)]
    assert "store" not in json.dumps(records(ctx)) and "fixture" not in json.dumps(records(ctx))


@pytest.mark.parametrize("at, choice, keys", [
    ("one-open", "1", ["Up", "Enter"]), ("one-open", "3", ["Down", "Enter"]),
    ("one-bottom", "1", ["Up", "Up", "Up", "Enter"]), ("one-up-up", "3", ["Down", "Down", "Enter"]),
])
def test_the_pointer_is_walked_a_row_a_key_and_seen_on_each(tmp_path, at, choice, keys):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, at)
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"
    label = ONE["options"][int(choice) - 1]
    assert pane.entries[-1]["message"]["content"][0]["text"] == ONE_ANSWERS.format(answer=label)
    looks = [index for index, argv in enumerate(argvs(pane)) if argv == look_argv(PANE)]
    arrows = [index for index, argv in enumerate(argvs(pane)) if argv[-1] in ("Up", "Down")]
    assert all(index + 1 in looks for index in arrows)                         # a look after every arrow
    assert [one.get("arrows") for one in records(ctx)] == [None, len(keys) - 1]


def test_a_remote_sessions_dialog_is_answered_through_its_own_host(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open", far=True)
    answer(ctx, item, "3")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert all(argv[0] == "ssh" or argv[0].endswith("ssh") for argv in argvs(pane))


def test_the_row_of_his_own_answer_is_no_option_and_no_key_goes_to_it(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    assert [one["key"] for one in item["options"]] == ["1", "2", "3"]
    status, _ = answer(ctx, item, "4")
    assert status != 202 and pane.keys == []


def test_a_result_that_gives_another_answer_or_none_is_uncertain(tmp_path):
    keys = dict(ONE_KEYS, **{"one-open": {"Enter": ONE_ANSWERS.format(answer="Both stores")}})
    ctx, pane, item = made(tmp_path, quest("q1"), keys, "one-open")
    answer(ctx, item, "2")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"
    keys = dict(ONE_KEYS, **{"one-open": {"Enter": CANCELLED}})
    ctx, pane, item = made(tmp_path / "cancelled", quest("q1"), keys, "one-open")
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "uncertain"
    assert nativegoalask.quest_outcome("The archive store", "**Q:** x\n**A:** The archive store and more", True)[0] \
        == native._UNCERTAIN                                                   # the whole answer, not its beginning
    assert nativegoalask.quest_outcome("The archive store", "**Q:** x\n**A:** The archive store", True)[0] \
        == native._ANSWERED


def test_a_dialog_seen_gone_with_no_result_yet_is_sent_and_one_that_stands_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")

    def gone(key):
        if key == "Enter":
            pane.at = None                                                     # closed, and its result not written yet
            return True
    pane.on_key = gone
    answer(ctx, item, "2")
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
    assert state(ctx, ONE_ID) == ("answered", None, "answered")
    ctx, pane, item = made(tmp_path / "stands", quest("q1"), ONE_KEYS, "one-open")
    pane.on_key = lambda key: key == "Enter"                                   # Enter is not taken
    answer(ctx, item, "2")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"


def test_a_question_that_a_tap_found_answered_at_the_terminal_does_not_come_back_of_an_older_reading(tmp_path):
    # CC-237: the reader reads another host's sessions every 30 s. John answers there, and then taps the item: his tap
    # finds the call answered and closes the item, and the engine's next ticks still hold the reading from before.
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open", far=True)
    pane.at = None
    pane.entries.append(ran("q1", "goal_questionnaire", ONE_ANSWERS.format(answer="Both stores")))
    pane.save()
    ctx.clock.advance(12)
    answer(ctx, item, "2")
    assert pane.keys == [] and state(ctx, ONE_ID) == ("resolved_elsewhere", None, "answered_in_pane")
    for _ in range(3):
        run(ctx.engine.tick())
        assert state(ctx, ONE_ID) == ("resolved_elsewhere", None, "answered_in_pane")
    read(ctx, True)
    run(ctx.engine.tick())
    assert state(ctx, ONE_ID)[0] == "resolved_elsewhere"


def test_a_question_superseded_does_not_come_back_of_an_older_reading_but_of_a_later_one(tmp_path):
    # CC-237: the rule of the test above holds for the other close that an item comes back from, `superseded`: the
    # reading held from before the close shows the call pending, and brings nothing back; a read after it does.
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open", far=True)
    ctx.clock.advance(12)
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, ONE_ID), "resolved_elsewhere", "superseded", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)
    for _ in range(3):
        run(ctx.engine.tick())
        assert state(ctx, ONE_ID) == ("resolved_elsewhere", None, "superseded")
    read(ctx, True)
    run(ctx.engine.tick())
    assert state(ctx, ONE_ID) == ("open", "blocking", None)


def test_a_call_answered_at_the_terminal_meanwhile_takes_no_key(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    pane.at = None
    pane.entries.append(ran("q1", "goal_questionnaire", ONE_ANSWERS.format(answer="Both stores")))
    pane.save()
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["state"] != "recorded"
    assert state(ctx, ONE_ID)[0] == "resolved_elsewhere"                       # Answered at the terminal


@pytest.mark.parametrize("shown, why", [("own-editor", "other_box"), ("cancelled", "no_box"),
                                        ("many-open", "other_box"), ("tasks-open", "no_box")])
def test_a_pane_that_does_not_show_the_items_question_whole_takes_no_key(tmp_path, shown, why):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    pane.at = shown
    answer(ctx, item, "2")
    stopped(ctx, pane, ONE_ID, why)
    assert records(ctx) == []                                                  # nothing was begun


def test_a_record_that_cannot_be_read_and_a_look_that_fails_send_nothing(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    pane.fail = {"look"}
    answer(ctx, item, "2")
    stopped(ctx, pane, ONE_ID, "no_terminal")
    ctx, pane, item = made(tmp_path / "record", quest("q1"), ONE_KEYS, "one-open")
    (tmp_path / "record" / "pi" / SID).rename(tmp_path / "record" / "pi" / "elsewhere")
    answer(ctx, item, "2")
    stopped(ctx, pane, ONE_ID, "no_record")


def test_an_item_that_shows_other_words_than_the_dialog_takes_no_key(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    stored = get_item(ctx.db, ONE_ID)
    stored["options"][1]["label"] = "The archive shop"
    with txn(ctx.db):
        stored = put_item(ctx.db, stored, ctx.clock.now(), ctx.tag_key)
    answer(ctx, stored, "2")
    stopped(ctx, pane, ONE_ID, "changed")


def test_an_arrow_that_is_not_seen_to_land_ends_the_answer_before_enter(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    pane.on_key = lambda key: key == "Down"                                    # the pane takes no arrow
    answer(ctx, item, "3")
    stopped(ctx, pane, ONE_ID, "arrow_stuck", keys=["Down"])
    assert [(one["status"], one.get("reason"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("not_sent", "arrow_stuck", 1)]


def test_the_walk_ends_at_the_first_arrow_that_is_not_seen_to_land(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-up-up")
    taken = []
    pane.on_key = lambda key: not taken.append(key) and len(taken) == 1        # the first key is lost, no other
    answer(ctx, item, "3")
    stopped(ctx, pane, ONE_ID, "arrow_stuck", keys=["Down"])                   # and no second arrow on a guess


def test_a_pointer_that_moved_between_the_first_look_and_the_last_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    looks, shown = [], pane.shown

    def moved():
        looks.append(1)
        if len(looks) == 2:                                                    # he pressed Down at the terminal
            pane.at = "one-down"
        return shown()
    pane.shown = moved
    answer(ctx, item, "2")
    stopped(ctx, pane, ONE_ID, "changed")


def test_one_look_with_no_dialog_proves_none_gone(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    after, shown = [], pane.shown

    def flicker():
        if "Enter" in pane.keys:
            after.append(1)
            if len(after) == 1:
                return screen("cancelled")                                     # between two drawings of the screen
        return shown()
    pane.shown, pane.on_key = flicker, lambda key: key == "Enter"              # and Enter was not taken
    answer(ctx, item, "2")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"


def test_a_row_that_is_no_option_of_the_items_is_never_the_question_shown(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    asked = ctx.pinative.readings()[SID][0].asked
    assert [nativegoalask._shown(ctx, item, PI, asked, row) for row in (0, 1, 3, 4)] == [False, True, True, False]


def test_an_arrow_that_lands_elsewhere_says_where_it_left_the_pointer(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-up-up")
    pane.table = dict(ONE_KEYS, **{"one-up-up": {"Down": "one-down"}})         # one Down, and it stands on row 3
    answer(ctx, item, "2")
    stopped(ctx, pane, ONE_ID, "arrow_moved", keys=["Down"], n=3)


def test_a_dialog_that_changes_between_the_arrow_and_enter_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")

    def answered(key):
        if key == "Down":                                                      # he answers it at the terminal just then
            pane.at = None
            pane.entries.append(ran("q1", "goal_questionnaire", CANCELLED))
            pane.save()
            return True
    pane.on_key = answered
    answer(ctx, item, "3")
    stopped(ctx, pane, ONE_ID, "arrow_sent", keys=["Down"])


def test_no_key_but_down_up_and_enter_is_ever_sent(tmp_path):
    for at, choice in (("one-open", "1"), ("one-bottom", "2"), ("one-up-up", "3")):
        ctx, pane, item = made(tmp_path / at, quest("q1"), ONE_KEYS, at)
        answer(ctx, item, choice)
        assert set(pane.keys) <= {"Down", "Up", "Enter"} and pane.keys[-1] == "Enter" and pane.keys.count("Enter") == 1


def test_auto_approve_never_takes_a_tab_of_a_questionnaire_whatever_its_labels(tmp_path, monkeypatch):
    ctx, pane, item = made(tmp_path, quest("q1"), ONE_KEYS, "one-open")
    settings.set_auto_approve(ctx.db, True, "d" * 32, T0)
    asked = dataclasses.replace(ctx.pinative.readings()[SID][0].asked, question="Go on with the fixture?",
                                options=("Yes", "No"))
    shaped = {**goalask.shape_quest(PI, asked, positron_hosts=(), first_seen=T0), "state": "open", "stream": "blocking"}
    assert [one["label"] for one in shaped["options"]] == ["Yes", "No"] and shaped["risk"]["level"] == "routine"
    plain = {**shaped, "native": {**shaped["native"], "tool_use_id": "call_a"}}
    assert ownsubmit.approve_only(plain) == "1"                                # the same words on any other call's item
    assert ownsubmit.approve_only(shaped) is None and ownsubmit.take(ctx, shaped, T0) is None
    # By what it is, and by no accident of its id: with the mark of a question read from a screen another one
    monkeypatch.setattr(ownsubmit.claudenative, "SCREEN_MARK", "\x00")
    assert ownsubmit.approve_only(plain) == "1" and ownsubmit.approve_only(shaped) is None
    assert ownsubmit.take(ctx, shaped, T0) is None


def test_auto_approve_never_takes_the_task_list_whatever_its_labels_and_its_level(tmp_path):
    ctx, pane, item = made(tmp_path, tasks("s1"), TASKS_KEYS, "tasks-open", draft=False)
    settings.set_auto_approve(ctx.db, True, "d" * 32, T0)
    stored = get_item(ctx.db, TASKS_ID)
    assert ownsubmit.approve_only(stored) is None and ownsubmit.take(ctx, stored, T0) is None
    worded = {**stored, "options": [{**one, "label": label} for one, label in zip(stored["options"], ("Yes", "No"))]}
    assert ownsubmit.approve_only(worded) is None                              # with words that the rule knows
    routine = {**worded, "risk": {"level": "routine", "rule": None, "context_word": None}}
    assert ownsubmit.approve_only(routine) is None                             # by what it is, not by its level
    plain = {**worded, "native": {**worded["native"], "tool_use_id": "call_a"}}
    assert ownsubmit.approve_only(plain) == "1"                                # the same words on any other call's item


# Several questions: a tab at a time, and the review, which the gateway submits by itself.

def test_a_tab_of_several_is_answered_once_it_is_seen_ticked_and_another_shown(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-q3")
    pane.table = dict(MANY_KEYS, **{"many-q3": {"Enter": "many-submit", "Down": "many-q3"}})
    third = native_id(SID, QUEST_CALL + "q2#3")
    assert item["id"] == third
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
    assert state(ctx, third) == ("answered", None, "answered")


def test_another_tab_of_the_same_call_than_the_items_takes_no_key(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-q3")
    pane.at = "many-open"                                                      # he went back to the first question
    answer(ctx, item, "1")
    stopped(ctx, pane, native_id(SID, QUEST_CALL + "q2#3"), "other_box")


def test_a_tab_left_unticked_or_standing_still_is_not_taken_for_answered(tmp_path):
    third = native_id(SID, QUEST_CALL + "q2#3")
    ctx, pane, item = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-q3")
    pane.table = dict(MANY_KEYS, **{"many-q3": {"Enter": "many-open"}})        # another tab shown, this one unticked
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"
    ctx, pane, item = made(tmp_path / "still", quest("q2", *MANY), MANY_KEYS, "many-q3")

    def ticked(key):
        if key == "Enter":                                                     # ticked, and the same tab shown still
            tabs = next(line for line in screen("many-submit") if "Submit" in line and "q1" in line)
            pane.lines = [tabs if "Submit" in line and "q1" in line else line for line in screen("many-q3")]
            return True
    pane.on_key = ticked
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain" and state(ctx, third)[0] != "answered"


def test_the_first_tab_answered_leaves_the_next_question_to_its_own_reading(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-open")
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.at == "many-q2-editor"
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
    read(ctx)
    assert ctx.pinative.readings()[SID][0].cause == "screen-unfit"            # his own words, at the terminal


def test_a_tab_that_stands_as_it_was_after_enter_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-q3")
    pane.on_key = lambda key: key == "Enter"
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"


def test_the_review_is_the_gateways_own_to_submit_and_is_never_shown(tmp_path):
    ctx, pane, item = made(tmp_path, quest("q2", *MANY), MANY_KEYS, "many-submit", tick=False)
    review = native_id(SID, QUEST_CALL + "q2#4")
    shaped = goalask.shape_quest(PI, ctx.pinative.readings()[SID][0].asked, positron_hosts=(), first_seen=T0)
    assert shaped["form"] == {"step": 4, "steps": 4, "review": True, "questions": None}
    assert shaped["native"]["question_index"] == 3
    assert [(one["key"], one["label"]) for one in shaped["options"]] == [("1", SUBMIT_ANSWERS)]
    assert ownsubmit.submit_only({**shaped, "state": "open"}) == "1"

    async def go():
        await ctx.engine.tick()
        for _ in range(200):
            if pane.keys:
                break
            await asyncio.sleep(0.01)
        await asyncio.gather(*list(ctx.ha_tasks.values()), return_exceptions=True)
    run(go())
    assert pane.keys == ["Enter"] and pane.at is None
    stored = get_item(ctx.db, review)
    assert stored["state"] == "answered" and stored["answer"]["by"] == "policy"
    assert stored["answer"]["receipt"]["state"] == "recorded"


def test_a_review_whose_result_lacks_an_answer_is_uncertain():
    answers = ("The scratch store", "(wrote) Fixture notes, one page", "Remove them")
    whole = "**Q:** a\n**A:** The scratch store\n\n---\n\n**Q:** b\n**A:** Fixture notes, one page\n\n---\n\n" \
            "**Q:** c\nOptions: Keep them / Remove them\n**A:** Remove them"
    assert nativegoalask.review_outcome(answers, whole, True) == (native._ANSWERED, None)
    other = whole.replace("Remove them", "Keep them")
    assert nativegoalask.review_outcome(answers, other, True)[0] == native._UNCERTAIN
    assert nativegoalask.review_outcome(answers, CANCELLED, True)[0] == native._UNCERTAIN
    assert nativegoalask.review_outcome(answers, None, True) == (native._ANSWERED, nativegoalask.DONE)
    assert nativegoalask.review_outcome(answers, None, False)[0] == native._UNCERTAIN
    assert nativegoalask.review_outcome(answers, whole + "\n\n---\n\n**Q:** d\n**A:** more", True)[0] \
        == native._UNCERTAIN                                                   # a fourth answer that no review showed
    assert nativegoalask.review_outcome(answers[:2], whole, True)[0] == native._UNCERTAIN


# An option as a goal's draft words one, longer than the pane is wide, and the review's line of it, which pi-goal-x
# cuts to the pane's width and ends with an ellipsis (`questionnaire/render.ts`, `add`; CC-237): of the four reviews
# that hera had submitted by 2026-12-21, each with such a line read `uncertain`, though the result gave every answer.
LONG = "Keep both stores and make the archive store the only one that is indexed, so that nothing written before the " \
       "move is lost and the index stays small"


def cut(answer, number, width=120):
    """The review's line of the question `number`, `answer` cut to a pane of `width` columns as the dialog cuts it."""
    line = f" q{number}: {answer}"
    return line if len(line) <= width else line[:width - 1] + "\u2026"


@pytest.mark.parametrize("shown, said, outcome", [
    (cut(LONG, 1)[5:], LONG, native._ANSWERED),                                # the answer whose beginning it shows
    (cut(LONG, 1)[5:], "Remove them", native._UNCERTAIN),                      # another answer
    (cut(LONG, 1)[5:], LONG[:60], native._UNCERTAIN),                          # one that ends before the cut does
    (cut("(wrote) " + LONG, 1)[5:], LONG, native._ANSWERED),                   # his own words, cut after their mark
    (LONG[:40], LONG, native._UNCERTAIN),                                      # an answer shown whole is held whole
    ("Wait for the index\u2026", "Wait for the index\u2026", native._ANSWERED)])  # and one that ends so itself
def test_an_answer_that_the_review_cut_to_the_panes_width_is_held_to_what_it_shows(shown, said, outcome):
    result = f"**Q:** a\nOptions: {LONG} / Remove them\n**A:** {said}\n\n---\n\n**Q:** b\n**A:** Both"
    assert nativegoalask.review_outcome((shown, "Both"), result, True) == (outcome, None)


def test_a_context_that_holds_the_rule_between_two_questions_is_no_question_of_its_own():
    # The result writes each question's context, and a blank line, `---` and a blank line between two questions
    ruled = "**Q:** a\nFirst part.\n\n---\n\nSecond part.\nOptions: Keep / Remove\n**A:** Keep"
    assert nativegoalask.quest_outcome("Keep", ruled, True) == (native._ANSWERED, None)
    assert nativegoalask.quest_outcome("Remove", ruled, True)[0] == native._UNCERTAIN
    both = ruled + "\n\n---\n\n**Q:** b\n**A:** Both"
    assert nativegoalask.review_outcome(("Keep", "Both"), both, True) == (native._ANSWERED, None)
    assert nativegoalask.quest_outcome("Both", both, True)[0] == native._UNCERTAIN         # two answers, not one
    # And a context that holds a line as the result writes before an answer: each question's answer is its last
    quoted = ("**Q:** a\nAs it was put:\n**A:** Remove\nOptions: Keep / Remove\n**A:** Keep"
              "\n\n---\n\n**Q:** b\n**A:** Both")
    assert nativegoalask.review_outcome(("Keep", "Both"), quoted, True) == (native._ANSWERED, None)
    assert nativegoalask.review_outcome(("Remove", "Both"), quoted, True)[0] == native._UNCERTAIN


def test_a_review_with_an_answer_wider_than_the_pane_is_submitted_and_recorded(tmp_path):
    many = [*MANY[:2], {**MANY[2], "options": ["Keep them", LONG]}]
    result = MANY_KEYS["many-submit"]["Enter"].replace("Remove them", LONG)

    def drawn(name, size):
        return [cut(LONG, 3) if line == " q3: Remove them" else line for line in screen(name, size)]
    ctx, pane, _ = made(tmp_path, quest("q2", *many), dict(MANY_KEYS, **{"many-submit": {"Enter": result}}),
                        "many-submit", tick=False, screens=drawn)
    assert ctx.pinative.readings()[SID][0].asked.answers[2].endswith("\u2026")

    async def go():
        await ctx.engine.tick()
        for _ in range(200):
            if pane.keys:
                break
            await asyncio.sleep(0.01)
        await asyncio.gather(*list(ctx.ha_tasks.values()), return_exceptions=True)
    run(go())
    stored = get_item(ctx.db, native_id(SID, QUEST_CALL + "q2#4"))
    assert pane.keys == ["Enter"] and pane.at is None
    assert (stored["state"], stored["answer"]["receipt"]["state"]) == ("answered", "recorded")


# The task list.

@pytest.mark.parametrize("at, choice, keys, said", [
    ("tasks-open", "1", ["Enter"], SET), ("tasks-open", "2", ["Down", "Enter"], KEPT),
    ("tasks-down", "1", ["Up", "Enter"], SET), ("tasks-down", "2", ["Enter"], KEPT),
])
def test_the_task_list_is_confirmed_or_kept_by_an_arrow_at_the_most_and_the_tools_result_records_it(
        tmp_path, at, choice, keys, said):
    ctx, pane, item = made(tmp_path, tasks("s1"), TASKS_KEYS, at, draft=False)
    assert item["id"] == TASKS_ID and goalask.is_tasks(item)
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["message"]["content"][0]["text"] == said
    assert state(ctx, TASKS_ID) == ("answered", None, "answered")


@pytest.mark.parametrize("choice, said, outcome", [
    (1, SET, "_ANSWERED"), (1, "Task list set and confirmed. 1 task. (blockCompletion enabled)", "_ANSWERED"),
    (1, KEPT, "_UNCERTAIN"), (1, "Task list not applied: the goal was replaced during confirmation.", "_UNCERTAIN"),
    (2, KEPT, "_ANSWERED"), (2, SET, "_UNCERTAIN"), (2, "Task list kept unchanged. And more.", "_UNCERTAIN"),
])
def test_only_the_tools_own_word_of_the_choice_records_it(choice, said, outcome):
    assert nativegoalask.tasks_outcome(choice, said, True) == (getattr(native, outcome), None)
    assert nativegoalask.tasks_outcome(choice, None, True) == (native._ANSWERED, nativegoalask.DONE)
    assert nativegoalask.tasks_outcome(choice, None, False) == (native._UNCERTAIN, None)


def test_a_task_list_that_stands_as_it_was_after_enter_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path, tasks("s1"), TASKS_KEYS, "tasks-open", draft=False)
    pane.on_key = lambda key: key == "Enter"                                   # Enter is not taken
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"


def test_a_task_list_of_another_call_than_the_items_takes_no_key(tmp_path):
    ctx, pane, item = made(tmp_path, tasks("s1"), TASKS_KEYS, "tasks-open", draft=False)
    pane.at = "tasks-confirmed-then-long"                                      # another list stands there
    answer(ctx, item, "1")
    stopped(ctx, pane, TASKS_ID, "other_box")
    ctx, pane, item = made(tmp_path / "again", tasks("s1"), TASKS_KEYS, "tasks-open", draft=False)
    pane.entries[-1]["message"]["content"][0]["id"] = "s2"                     # the same list, proposed again
    pane.save()
    answer(ctx, item, "1")
    assert pane.keys == [] and state(ctx, TASKS_ID)[0] == "resolved_elsewhere"


def test_a_session_with_no_terminal_says_so_on_both_items():
    from agent_inbox.readers.goaldialogs import QuestAsked, TasksAsked
    bare = dataclasses.replace(PI, tmux_session=None)
    for item in (goalask.shape_quest(bare, QuestAsked(QUEST_CALL + "q1#1", T0, 1, 1, "Which?", None, ("A", "B")),
                                     positron_hosts=(), first_seen=T0),
                 goalask.shape_tasks(bare, TasksAsked(TASKS_CALL + "s1", T0, ("[ ] t1: x",), False), positron_hosts=(),
                                     first_seen=T0)):
        assert item["marks"]["needs_pane"] is not None and not any(one["enabled"] for one in item["options"])


# The task list reviewed a page at a time (CC-171): each page is turned by his own answer, Enter on `Next page`,
# and the last is confirmed; `Keep current tasks` on any page keeps the list.

def page_id(page, call="s1"):
    return native_id(SID, f"{PAGE_CALL}{page}#{call}")


def paged_made(tmp_path, at, block=None, keys=FIRST_KEYS, **more):
    return made(tmp_path, block or tasks("s1", change_summary="First plan"), keys, at, draft=False, screens=paged,
                **more)


def next_item(ctx, far=False):
    read(ctx, far)
    run(ctx.engine.tick())
    (found,) = open_items(ctx.db)
    return found


def test_a_page_is_turned_by_enter_alone_and_is_sent_once_the_next_page_is_seen(tmp_path):
    ctx, pane, item = paged_made(tmp_path, "first-1")
    assert item["id"] == page_id(1) and [one["label"] for one in item["options"]] == ["Next page", "Keep current tasks"]
    status, _ = answer(ctx, item, "1")
    assert status == 202 and pane.keys == ["Enter"] and pane.at == "first-2"
    assert argvs(pane)[:3] == [look_argv(target_of(NAME)), look_argv(PANE), key_argv(PANE, "Enter")]
    assert all(argv == look_argv(PANE) for argv in argvs(pane)[3:])            # after Enter: looks, and no key
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
    assert state(ctx, page_id(1)) == ("answered", None, "answered")
    assert not any(one.get("message", {}).get("role") == "toolResult" for one in pane.entries)  # nothing is decided yet


def test_the_whole_review_is_three_answers_of_his_and_the_last_confirms_the_list(tmp_path):
    ctx, pane, item = paged_made(tmp_path, "first-1")
    answer(ctx, item, "1")
    second = next_item(ctx)
    assert second["id"] == page_id(2) and second["options"][0]["label"] == "Next page"
    answer(ctx, second, "1")
    assert pane.at == "first-3" and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")
    third = next_item(ctx)
    assert third["id"] == page_id(3) and third["options"][0]["label"] == "Confirm task list"
    answer(ctx, third, "1")
    assert pane.keys == ["Enter"] * 3 and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["message"]["content"][0]["text"] == SET
    assert [state(ctx, page_id(page))[0] for page in (1, 2, 3)] == ["answered"] * 3


def test_a_gated_list_is_confirmed_on_its_last_page_by_the_tools_own_word_with_the_gate(tmp_path):
    ctx, pane, item = paged_made(tmp_path, "gated-3", tasks("s1", block_completion=True), GATED_KEYS)
    assert item["id"] == page_id(3) and item["context"].endswith(goalask.GATED)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["message"]["content"][0]["text"].endswith("(blockCompletion enabled)")


@pytest.mark.parametrize("at, page, keys", [("first-1", 1, ["Down", "Enter"]), ("first-1-down", 1, ["Enter"]),
                                            ("first-3", 3, ["Down", "Enter"]), ("first-3-down", 3, ["Enter"])])
def test_keep_on_any_page_keeps_the_list_and_the_tools_result_records_it(tmp_path, at, page, keys):
    ctx, pane, item = paged_made(tmp_path, at)
    assert item["id"] == page_id(page)
    answer(ctx, item, "2")
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["message"]["content"][0]["text"] == KEPT
    assert state(ctx, page_id(page)) == ("answered", None, "answered")


def test_the_pointer_is_brought_back_to_the_first_row_before_a_page_is_turned(tmp_path):
    ctx, pane, item = paged_made(tmp_path, "first-1-down")
    answer(ctx, item, "1")
    assert pane.keys == ["Up", "Enter"] and pane.at == "first-2"
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")


def test_a_page_that_is_not_seen_turned_is_uncertain_whatever_else_came_of_enter(tmp_path):
    ctx, pane, item = paged_made(tmp_path, "first-1")
    pane.on_key = lambda key: key == "Enter"                                   # Enter is not taken: the page stands
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"
    keys = dict(FIRST_KEYS, **{"first-1": {"Enter": "first-3"}})               # another page than the next
    ctx, pane, item = paged_made(tmp_path / "skipped", "first-1", keys=keys)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"
    keys = dict(FIRST_KEYS, **{"first-1": {"Enter": KEPT}})                    # the dialog ended, the list kept
    ctx, pane, item = paged_made(tmp_path / "ended", "first-1", keys=keys)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "uncertain"
    keys = dict(FIRST_KEYS, **{"first-1": {"Enter": SET}})                  # nor a result that no page's turning writes
    ctx, pane, item = paged_made(tmp_path / "set", "first-1", keys=keys)
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain"
    ctx, pane, item = paged_made(tmp_path / "gone", "first-1")

    def gone(key):
        if key == "Enter":
            pane.at = None                                                     # closed, and no result: no page turned
            return True
    pane.on_key = gone
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain" and state(ctx, page_id(1))[0] != "answered"


def test_keep_that_shows_the_next_page_is_uncertain(tmp_path):
    keys = dict(FIRST_KEYS, **{"first-1-down": {"Enter": "first-2", "Up": "first-1"}})
    ctx, pane, item = paged_made(tmp_path, "first-1", keys=keys)
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"


@pytest.mark.parametrize("wanted, last, said, closed, outcome", [
    (1, False, None, False, "_UNCERTAIN"), (1, False, None, True, "_UNCERTAIN"), (1, False, SET, True, "_UNCERTAIN"),
    (1, False, KEPT, True, "_UNCERTAIN"), (1, True, SET, True, "_ANSWERED"), (1, True, KEPT, True, "_UNCERTAIN"),
    (2, False, KEPT, True, "_ANSWERED"), (2, False, SET, True, "_UNCERTAIN"), (2, True, KEPT, True, "_ANSWERED"),
    (1, None, SET, True, "_ANSWERED"), (2, None, KEPT, True, "_ANSWERED"),
])
def test_a_pages_outcome_is_the_tools_word_of_the_choice_and_next_page_has_none(wanted, last, said, closed, outcome):
    assert nativegoalask.tasks_outcome(wanted, said, closed, last)[0] == getattr(native, outcome)
    assert nativegoalask.tasks_outcome(2, None, True, last) == (native._ANSWERED, nativegoalask.DONE)
    assert nativegoalask.tasks_outcome(1, None, True, last) == (
        (native._UNCERTAIN, None) if last is False else (native._ANSWERED, nativegoalask.DONE))


def test_another_page_than_the_items_takes_no_key_and_nor_does_a_page_of_the_call_made_again(tmp_path):
    ctx, pane, item = paged_made(tmp_path, "first-1")
    pane.at = "first-2"                                                        # he turned the page at the terminal
    answer(ctx, item, "1")
    stopped(ctx, pane, page_id(1), "other_box")
    ctx, pane, item = paged_made(tmp_path / "again", "first-1")
    pane.entries[-1]["message"]["content"][0]["id"] = "s2"                     # the same list, proposed again
    pane.save()
    answer(ctx, item, "1")
    assert pane.keys == [] and state(ctx, page_id(1))[0] == "resolved_elsewhere"


def test_a_remote_sessions_page_is_turned_through_its_own_host(tmp_path):
    ctx, pane, item = paged_made(tmp_path, "first-1", far=True)
    assert item["id"] == page_id(1)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.at == "first-2"
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("sent", "dialog_closed")


def test_auto_approve_never_takes_a_page_of_the_review_whatever_its_labels_and_its_level(tmp_path, monkeypatch):
    ctx, pane, item = paged_made(tmp_path, "first-1")
    monkeypatch.setattr(ownsubmit.claudenative, "SCREEN_MARK", "\x00")          # by what it is: no accident of its id
    settings.set_auto_approve(ctx.db, True, "d" * 32, T0)
    stored = get_item(ctx.db, page_id(1))
    assert goalask.is_tasks(stored) and ownsubmit.approve_only(stored) is None
    assert ownsubmit.take(ctx, stored, T0) is None
    worded = {**stored, "options": [{**one, "label": label} for one, label in zip(stored["options"], ("Yes", "No"))],
              "risk": {"level": "routine", "rule": None, "context_word": None}}
    assert ownsubmit.approve_only(worded) is None                              # by what it is, not by its level
    plain = {**worded, "native": {**worded["native"], "tool_use_id": "call_a"}}
    assert ownsubmit.approve_only(plain) == "1"                                # the same words on any other call's item


def test_no_key_but_down_up_and_enter_is_ever_sent_to_a_page(tmp_path):
    for at, choice in (("first-1", "1"), ("first-1", "2"), ("first-1-down", "1"), ("first-3", "1"), ("first-3", "2")):
        ctx, pane, item = paged_made(tmp_path / f"{at}-{choice}", at)
        answer(ctx, item, choice)
        assert set(pane.keys) <= {"Down", "Up", "Enter"} and pane.keys.count("Enter") == 1, (at, choice)


def test_a_page_is_seen_turned_only_by_the_one_waiting_calls_next_page():
    """After Enter the page after the item's is its turning; and no page is anything while two task lists of
    one message wait, the other call's next page least of all."""
    from agent_inbox.readers.goaldialogs import on_screen
    from agent_inbox.readers.pinative import Reading
    from tests.goalpanes import THIRTY

    class Looks:
        def __init__(self, lines):
            self.lines = lines

        async def look(self):
            return ["0 0 1", *self.lines]

    one, other = tasks("s1", THIRTY), tasks("s2")
    both = Reading("none", waiting=tuple((block["id"], block["name"], block["arguments"]) for block in (one, other)),
                   waiting_at=T0)
    seventeen, cause = on_screen(Reading("none", waiting=both.waiting[:1], waiting_at=T0), paged("long-17"))
    assert cause is None and (seventeen.asked.page, seventeen.asked.pages) == (17, 18)
    alone = Reading("none", waiting=both.waiting[:1], waiting_at=T0)
    assert run(nativegoalask._after(Looks(paged("long-18")), alone, seventeen.asked)) == (False, True)
    assert run(nativegoalask._after(Looks(paged("long-17")), alone, seventeen.asked)) == (False, False)  # it stands
    assert run(nativegoalask._after(Looks(paged("first-kept")), alone, seventeen.asked)) == (False, False)  # page 1
    theirs = dataclasses.replace(seventeen.asked, call_id=f"{PAGE_CALL}17#s2")   # the other call's page, as an item's
    for asked in (seventeen.asked, theirs):
        assert run(nativegoalask._after(Looks(paged("long-18")), both, asked)) == (False, False)
    whole = Reading("none", waiting=((other["id"], other["name"], other["arguments"]),), waiting_at=T0)
    standing, cause = on_screen(whole, screen("tasks-open"))                   # the whole list's dialog has no page
    assert cause is None and standing.asked.page is None
    assert run(nativegoalask._after(Looks(screen("tasks-open")), whole, standing.asked)) == (False, False)
    assert run(nativegoalask._after(Looks(screen("cancelled")), whole, standing.asked)) == (True, False)


def test_his_own_enter_at_the_terminal_before_the_gateways_makes_next_page_a_confirm_and_the_answer_uncertain(tmp_path):
    """The window that C8.29 writes down: between the gateway's last look at the page before the last and its
    Enter, an Enter of his own at the terminal opens the last page, and the gateway's Enter confirms the list.
    No next page is seen, so the answer is never a success."""
    ctx, pane, item = paged_made(tmp_path, "first-2")
    assert item["id"] == page_id(2) and item["options"][0]["label"] == "Next page"

    def his(key):
        if key == "Enter" and pane.at == "first-2":
            pane.at = "first-3"                                                # his Enter, a moment before this one
    pane.on_key = his
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.entries[-1]["message"]["content"][0]["text"] == SET
    assert receipt(ctx)["state"] == "uncertain" and state(ctx, page_id(2))[0] != "answered"
