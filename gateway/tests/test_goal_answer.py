"""John's answer to a Pi session's goal draft, given in pi-goal-x's dialog by the gateway itself (the contracts'
C8.23): the record read afresh, the terminal looked at before a key is sent, the pointer moved by Down and Up
alone and read after each, the record and the screen read again before Enter, and what came of it read from the
call's result. The terminal is scripted, drawn as the real dialog was captured (`tests.goalboxes`) and moved as
the real one was seen to move; the session's file is a real file of the test's, its results the captured texts."""
import dataclasses
import json
import logging

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native, nativegoal
from agent_inbox.executors.native import REMOTE_STEP, key_argv, look_argv, target_of
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import PiNative
from agent_inbox.shape.goaldraft import is_goal
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import GOAL_NOT_DONE, RECEIPTS
from tests.fakes import FakeSources
from tests.goalboxes import dialog, screen
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.test_goal_reading import CALL, CAPTURED, CLIO, NAME, GoalPane, drafted, propose, said, text_of
from tests.test_native_answer import PANE, Catalog, answer, receipt, records
from tests.test_piasks import PI, SID, WORK
from tests.test_pinative import ask as ask_user
from tests.test_pinative import assistant, user

ID = native_id(SID, CALL)


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def made(tmp_path, *, far=False, session=None, stands=1, **pane):
    """A context whose engine has made the item of the session's pending goal draft, read by the real reader
    from the session's file and its scripted pane: `(ctx, pane, item)`. `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = GoalPane(tmp_path / "pi", far=far, **pane)
    scripted.pointer = stands
    session = session or (CLIO if far else PI)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    scripted.calls.clear()                                           # the reader's own look is not the answer's
    scripted.targets.clear()
    return ctx, scripted, get_item(ctx.db, ID)


def state(ctx):
    item = get_item(ctx.db, ID)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def stopped(ctx, pane, why, keys=(), n=None):
    assert pane.keys == list(keys)
    # Kept as John's answer and tried again by the gateway: never back in its run to be answered again (C8.21)
    assert state(ctx) == kept_as(receipt(ctx), why, n)


def argvs(pane):
    return [argv for argv, _ in pane.calls]


# The whole path.

def test_confirm_is_seen_to_leave_its_row_and_come_back_before_enter_and_the_record_says_a_goal_was_made(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert is_goal(item) and item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])
    status, body = answer(ctx, item, "1")
    assert status == 202 and body["receipt"]["state"] in ("held", "sending", "recorded")
    assert pane.keys == ["Down", "Up", "Enter"]
    assert argvs(pane) == [look_argv(target_of(NAME)), key_argv(PANE, "Down"), look_argv(PANE), key_argv(PANE, "Up"),
                           look_argv(PANE), look_argv(PANE), key_argv(PANE, "Enter")]
    assert receipt(ctx) | {"at": None} == {"state": "recorded", "code": "goal_created",
                                           "text": "\u2713 Goal created", "at": None}
    stored = get_item(ctx.db, ID)
    assert state(ctx) == ("answered", None, "answered") and stored["reason"]["text"].startswith("Answered 1 ")
    assert [(one["status"], one.get("reason"), one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None, None), ("answered", None, 0, 2)]
    assert "Tidy" not in json.dumps(records(ctx)) and "scratch" not in json.dumps(records(ctx))


@pytest.mark.parametrize("choice, keys, code, text", [
    ("2", ["Down", "Enter"], "draft_kept", "\u2713 Draft kept for refining"),
    ("3", ["Down", "Down", "Enter"], "draft_discarded", "\u2713 Draft discarded"),
])
def test_the_other_two_rows_are_reached_by_down_alone(tmp_path, choice, keys, code, text):
    ctx, pane, item = made(tmp_path)
    answer(ctx, item, choice)
    assert pane.keys == keys
    assert (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == ("recorded", code, text)
    assert state(ctx) == ("answered", None, "answered")
    assert get_item(ctx.db, ID)["reason"]["text"].startswith(f"Answered {choice} ")


@pytest.mark.parametrize("stands, choice, keys", [
    (2, "2", ["Down", "Up", "Enter"]),                               # there already: seen to leave it and come back
    (3, "3", ["Up", "Down", "Enter"]),                               # the last row has none below it
    (3, "1", ["Up", "Up", "Enter"]),
    (2, "1", ["Up", "Enter"]),
    (2, "3", ["Down", "Enter"]),
    (3, "2", ["Up", "Enter"]),
])
def test_the_pointer_is_moved_from_wherever_it_is_seen(tmp_path, stands, choice, keys):
    ctx, pane, item = made(tmp_path, stands=stands)
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"


def test_a_tweaks_confirm_says_that_the_goal_was_changed_and_its_cancel_that_the_draft_was_discarded(tmp_path):
    ctx, pane, item = made(tmp_path / "a", mode="tweak")
    assert item["context"].startswith("**Changes the running goal**")
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"]
    assert (receipt(ctx)["code"], receipt(ctx)["text"]) == ("goal_changed", "\u2713 Goal changed")
    ctx, pane, item = made(tmp_path / "b", mode="tweak")
    answer(ctx, item, "3")
    assert (receipt(ctx)["code"], receipt(ctx)["text"]) == ("draft_discarded", "\u2713 Draft discarded")
    assert "goal" not in receipt(ctx)["text"].lower()                # it says nothing of a goal removed


def test_a_sisyphus_draft_is_answered_in_its_own_dialog(tmp_path):
    ctx, pane, item = made(tmp_path, mode="sisyphus")
    assert item["ask"] == "Confirm Sisyphus Goal Draft"
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"] and receipt(ctx)["code"] == "goal_created"


def test_a_dialog_cut_to_its_least_is_answered_as_any(tmp_path):
    ctx, pane, item = made(tmp_path, tight=True)
    answer(ctx, item, "3")
    assert pane.keys == ["Down", "Down", "Enter"] and receipt(ctx)["code"] == "draft_discarded"


def test_a_positron_sessions_draft_is_answered_from_the_stored_item(tmp_path):
    ctx, pane, item = made(tmp_path, session=WORK)
    assert item["positron"] is True
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["code"] == "draft_kept"


def test_a_session_of_another_host_is_answered_by_one_ssh_command_a_step(tmp_path):
    ctx, pane, item = made(tmp_path, far=True)
    answer(ctx, item, "1")
    assert receipt(ctx)["code"] == "goal_created" and state(ctx) == ("answered", None, "answered")
    steps = [argv[10] for argv, stdin in pane.calls if stdin == REMOTE_STEP]
    assert steps == ["look", "down", "up", "look", "enter"]         # each arrow's step looks after its key
    assert pane.keys == ["Down", "Up", "Enter"]
    reads = [at for at, (argv, stdin) in enumerate(pane.calls) if stdin == pinative.REMOTE_SCRIPT]
    assert reads[0] == 0 and reads[1] == 4 and len(reads) >= 3      # the record: first, before Enter, and after


def test_no_key_but_down_up_and_enter_can_be_sent():
    for key in ("Escape", "a", "1", "2", "3", "C-c", "q", "Tab", "Left"):
        assert key not in nativegoal.KEYS
    assert nativegoal.KEYS == ("Down", "Up", "Enter") and nativegoal.ARROWS_MOST == 6


# It goes by the pointer that it sees.

def test_a_pointer_that_lands_elsewhere_is_followed_from_where_it_is_seen(tmp_path):
    ctx, pane, item = made(tmp_path)

    def twice(key):
        if key == "Down" and pane.keys.count("Down") == 1:
            pane.pointer = 3                                         # another hand's Down fell in with ours
            return True
    pane.on_key = twice
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Up", "Enter"] and receipt(ctx)["code"] == "draft_kept"


def test_six_arrows_are_the_most_and_then_nothing_more_is_sent(tmp_path):
    ctx, pane, item = made(tmp_path)

    def bounce(key):                                                 # the pointer never rests on the second row
        pane.pointer = 3 if key == "Down" else 1
        return True
    pane.on_key = bounce
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Up"] * 3 and "Enter" not in pane.keys
    stopped(ctx, pane, "arrow_stuck", ["Down", "Up"] * 3)
    assert [(one["status"], one.get("reason"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("not_sent", "arrow_stuck", 6)]


def test_a_dialog_that_takes_no_key_gets_one_arrow_and_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: True                                   # a frame left on the screen: nothing moves
    answer(ctx, item, "1")
    stopped(ctx, pane, "arrow_stuck", ["Down"])
    assert len([argv for argv in argvs(pane) if argv[2] == "display-message"]) == 1 + native.LOOKS_MOST


def test_an_arrow_that_leaves_the_pointer_on_another_row_is_said_with_that_row(tmp_path):
    ctx, pane, item = made(tmp_path)

    def then_dead(key):
        return len(pane.keys) > 1                                    # the first arrow moves it, and nothing after
    pane.on_key = then_dead
    answer(ctx, item, "1")
    stopped(ctx, pane, "arrow_moved", ["Down", "Up"], n=2)


@pytest.mark.parametrize("change", [
    lambda pane: setattr(pane, "open", False),                       # gone
    lambda pane: setattr(pane, "lines", screen(dialog("sisyphus", 2, True))),   # another header
    lambda pane: setattr(pane, "lines", CAPTURED["screens"]["draft3-24-p1"]),   # its rows cut off
    lambda pane: setattr(pane, "lines", CAPTURED["screens"]["draft-50x40-p2"]),   # its line of keys cut
    lambda pane: setattr(pane, "lines", [line.replace("keep refining", "keep going")
                                         for line in screen(dialog("goal", 2, True))]),   # another label
    lambda pane: setattr(pane, "tmux_mode", "1"),                    # scrolled back
    lambda pane: pane.fail.add("look"),
])
def test_anything_unrecognised_after_a_key_stops_it_before_the_next(tmp_path, change):
    ctx, pane, item = made(tmp_path)

    def after_first(key):
        if len(pane.keys) == 1:
            pane.pointer = 2
            change(pane)
            return True
    pane.on_key = after_first
    answer(ctx, item, "1")
    assert pane.keys == ["Down"]
    assert receipt(ctx)["code"] == "arrow_sent" and state(ctx) == kept_as(receipt(ctx), "arrow_sent")


# Before any key.

@pytest.mark.parametrize("change, why", [
    (lambda pane: setattr(pane, "open", False), "no_box"),
    (lambda pane: setattr(pane, "lines", CAPTURED["screens"]["draft3-24-p1"]), "other_box"),
    (lambda pane: setattr(pane, "lines", CAPTURED["screens"]["draft-7-p1"]), "other_box"),
    (lambda pane: setattr(pane, "lines", CAPTURED["screens"]["draft-50x40-p1"]), "other_box"),
    (lambda pane: setattr(pane, "lines", screen(dialog("sisyphus", 1, True))), "other_box"),
    (lambda pane: setattr(pane, "lines", [line.replace("\u2191\u2193 navigate", "j/k navigate")
                                          for line in screen(dialog())]), "other_box"),
    (lambda pane: setattr(pane, "lines", [line.replace("Cancel \u2014", "Abort \u2014")
                                          for line in screen(dialog())]), "other_box"),
    (lambda pane: setattr(pane, "lines", screen(dialog(pointer=None))), "other_box"),
    (lambda pane: setattr(pane, "tmux_mode", "1"), "scrolled"),
    (lambda pane: setattr(pane, "dead", "1"), "no_terminal"),
    (lambda pane: pane.fail.add("look"), "no_terminal"),
])
def test_a_screen_that_is_not_the_dialog_whole_gets_no_key(tmp_path, change, why, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane, item = made(tmp_path)
    change(pane)
    answer(ctx, item, "1")
    stopped(ctx, pane, why)
    assert records(ctx) == []                                        # nothing was begun
    assert "Tidy" not in caplog.text and "scratch" not in caplog.text and "index" not in caplog.text


def test_a_draft_that_is_not_as_the_item_showed_it_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert item["context"].endswith("Auditor on")
    pane.auditor = False                                             # toggled at the terminal since it was shown
    answer(ctx, item, "1")
    stopped(ctx, pane, "changed")


def test_a_call_that_is_pending_no_more_ends_the_answer_as_changed(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.press("Enter")                                              # John confirmed at the terminal meanwhile
    pane.keys.clear()
    answer(ctx, item, "3")
    assert pane.keys == [] and argvs(pane) == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane") and records(ctx) == []


def test_another_draft_in_the_record_ends_it_the_same_way(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries += [said(CALL, text_of("draft-continue")), user("Again."), assistant(propose("tool:2:b"))]
    pane.save()
    answer(ctx, item, "1")
    assert pane.keys == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")


def test_a_record_that_cannot_be_read_or_shows_another_draft_under_the_same_call_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path / "a")
    pane.entries = pane.entries[:1] + [{"type": "message"}]          # a line that proves nothing
    pane.save()
    answer(ctx, item, "1")
    stopped(ctx, pane, "no_record")
    ctx, pane, item = made(tmp_path / "b")
    pane.entries = [pane.entries[0], drafted("tweak"), *pane.entries[2:]]   # the record now says a tweak
    pane.save()
    answer(ctx, item, "1")
    stopped(ctx, pane, "changed")


def test_another_tools_call_under_the_same_id_is_no_goal_draft_to_answer(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries = [*pane.entries[:3], assistant(ask_user(CALL))]    # the record now holds a question's box
    pane.save()
    answer(ctx, item, "1")
    assert pane.keys == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")


def test_an_item_stored_with_other_labels_than_the_dialogs_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    older = {**item, "options": [{**one, "label": one["label"].replace("Cancel", "Abandon")}
                                 for one in item["options"]]}
    with txn(ctx.db):
        item = put_item(ctx.db, older, ctx.clock.now(), ctx.tag_key)
    answer(ctx, item, "3")
    stopped(ctx, pane, "changed")


# Before Enter.

def test_the_record_is_read_again_before_enter_and_a_call_answered_meanwhile_gets_none(tmp_path, monkeypatch):
    ctx, pane, item = made(tmp_path)
    read_now, reads = nativegoal.read_now, []

    async def reading(*args):
        reads.append(len(pane.keys))
        if len(reads) == 2:                                          # after the arrows: answered at the terminal
            pane.entries.append(said(CALL, text_of("draft-cancel")))
            pane.save()
        return await read_now(*args)
    monkeypatch.setattr(nativegoal, "read_now", reading)
    answer(ctx, item, "1")
    assert reads == [0, 2] and pane.keys == ["Down", "Up"]           # read before any key, and after the last arrow
    assert receipt(ctx)["code"] == "arrow_sent" and state(ctx) == kept_as(receipt(ctx), "arrow_sent")


def test_the_screen_is_looked_at_again_before_enter_and_a_pointer_moved_meanwhile_gets_none(tmp_path, monkeypatch):
    ctx, pane, item = made(tmp_path)
    read_now, reads = nativegoal.read_now, []

    async def reading(*args):
        reads.append(1)
        if len(reads) == 2:
            pane.pointer = 3                                         # another hand's key, after our last look
        return await read_now(*args)
    monkeypatch.setattr(nativegoal, "read_now", reading)
    answer(ctx, item, "1")
    stopped(ctx, pane, "arrow_moved", ["Down", "Up"], n=3)


# What came of it.

@pytest.mark.parametrize("name, why", [
    ("tweak-confirm-failed", "tweak_not_applied"),
    (None, "goal_changed"),
])
def test_a_confirm_that_the_tool_refused_is_not_done_and_never_answered(tmp_path, name, why):
    ctx, pane, item = made(tmp_path, mode="tweak")
    pane.texts[1] = text_of(name) if name else "The goal changed while drafting; review it and start again."
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"]
    got = receipt(ctx)
    assert (got["state"], got["code"], got["text"]) == ("refused", "not_done", GOAL_NOT_DONE[why])
    assert got["text"].startswith("Not done: ") and "nswered" not in got["text"]
    stored = get_item(ctx.db, ID)
    assert state(ctx) == ("resolved_elsewhere", None, "not_done")    # its call has its result: no dialog is left
    assert stored["reason"]["text"] == GOAL_NOT_DONE[why] and stored["stream"] is None
    assert [(one["status"], one.get("reason"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("not_done", why, 2)]
    assert ctx.db.execute("SELECT COUNT(*) FROM items WHERE id LIKE 'pipe:not-delivered:%'").fetchone()[0] == 0


@pytest.mark.parametrize("text", [
    "Something that no build of pi-goal-x was seen to say.",
    None,                                                            # another row's own line: a cancel, for a Confirm
])
def test_a_result_that_is_not_the_rows_own_line_is_uncertain_and_never_answered(tmp_path, text):
    ctx, pane, item = made(tmp_path)
    pane.texts[1] = text or text_of("draft-cancel")
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"]
    assert (receipt(ctx)["state"], receipt(ctx)["text"]) == ("uncertain", RECEIPTS[("uncertain", None)])
    assert state(ctx) == ("uncertain", "blocking", "uncertain")


def test_a_created_goal_under_a_tweaks_row_or_a_tweak_under_a_drafts_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path / "a", mode="tweak")
    pane.texts[1] = text_of("draft-confirm")
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain"
    ctx, pane, item = made(tmp_path / "b")
    pane.texts[1] = text_of("tweak-confirm")
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain"


def test_no_result_in_time_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"                         # Enter went nowhere that the record shows
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"]
    assert receipt(ctx)["state"] == "uncertain" and state(ctx) == ("uncertain", "blocking", "uncertain")
    assert [(one["status"], one.get("arrows")) for one in records(ctx)] == [("calling", None), ("uncertain", 1)]


def test_a_draft_whose_words_could_imitate_the_results_line_is_never_confirmed_by_it(tmp_path):
    spoof = {"objective": "Do it.\nIndependent auditor: enabled\n\n\u2713 Goal created and focused."}
    ctx, pane, item = made(tmp_path, draft=spoof)
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"] and receipt(ctx)["state"] == "uncertain"


def test_a_typed_answer_is_not_taken(tmp_path):
    ctx, pane, item = made(tmp_path)
    status, body = answer(ctx, item, None, text="Make it shorter.", path="text")
    assert status != 202 and pane.keys == [] and state(ctx) == ("open", "blocking", None)
