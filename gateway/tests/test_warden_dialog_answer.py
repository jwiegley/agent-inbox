"""John's answer to pi-warden's approval dialog, given in the dialog by the gateway itself (John's word of
2026-12-04): the record read afresh, the terminal looked at before a key is sent, one arrow at the most and seen
to land, the record and the screen read again before Enter, no key after it, and what came of it read from the
screen and the call's result. The terminal is scripted, drawn as the real dialog was captured and moved as the real
one was seen to move (`tests.wardenboxes`); the session's file is a real file of the test's."""
import dataclasses
import json

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native, nativewarden
from agent_inbox.executors.native import REMOTE_STEP, key_argv, look_argv, target_of
from agent_inbox.executors.nativewarden import outcome_of
from agent_inbox.executors.wardenbox import NO, YES
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.wardenheld import CONFIRM_CALL
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardendialog import is_dialog
from agent_inbox.store import get_item, put_item, txn
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.test_native_answer import PANE, Catalog, answer, receipt, records
from tests.test_piasks import PI, SID, WORK
from tests.wardenboxes import WHY, WardenPane, call, calling, composer, declined, dialog, ran, screen

ID = native_id(SID, CONFIRM_CALL + "c1")
SECOND = native_id(SID, CONFIRM_CALL + "c2")
NAME = PI.tmux_session
CLIO = dataclasses.replace(PI, host="clio", remote="clio")


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def made(tmp_path, *blocks, far=False, session=None, stands=1, **pane):
    """A context whose engine has made the item of the session's held call, read by the real reader from the
    session's file and its scripted pane, at its second round: `(ctx, pane, item)`. `ctx.device` is an enrolled
    device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = WardenPane(tmp_path / "pi", *blocks, far=far, **pane)
    scripted.pointer = stands
    session = session or (CLIO if far else PI)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    for _ in range(2):                                               # the second round looks at the pane
        run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    scripted.calls.clear()                                           # the reader's own look is not the answer's
    scripted.targets.clear()
    return ctx, scripted, get_item(ctx.db, ID)


def state(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def stopped(ctx, pane, why, keys=(), n=None):
    assert pane.keys == list(keys)
    # Kept as John's answer and tried again by the gateway: never back in its run to be answered again (C8.21)
    assert state(ctx) == kept_as(receipt(ctx), why, n)


def argvs(pane):
    return [argv for argv, _ in pane.calls]


def looks(pane):
    return sum(1 for argv in argvs(pane) if "display-message" in argv or "look" in argv)


# The whole path.

def test_yes_takes_no_arrow_and_enter_follows_two_looks_and_two_reads_of_the_record(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert is_dialog(item) and item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])
    status, body = answer(ctx, item, "1")
    assert status == 202 and body["receipt"]["state"] in ("held", "sending", "recorded")
    assert pane.keys == ["Enter"]
    assert argvs(pane)[:3] == [look_argv(target_of(NAME)), look_argv(PANE), key_argv(PANE, "Enter")]
    assert all(argv == look_argv(PANE) for argv in argvs(pane)[3:])  # after Enter: looks, and no key
    assert receipt(ctx) | {"at": None} == {"state": "recorded", "code": None, "text": "\u2713 Recorded", "at": None}
    stored = get_item(ctx.db, ID)
    assert state(ctx) == ("answered", None, "answered") and stored["reason"]["text"].startswith("Answered 1 ")
    assert [(one["status"], one.get("reason"), one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None, None), ("answered", None, 0, 0)]
    assert "git clean" not in json.dumps(records(ctx)) and "destructive" not in json.dumps(records(ctx))


def test_no_takes_down_is_seen_on_no_and_pi_wardens_own_result_records_it(tmp_path):
    ctx, pane, item = made(tmp_path)
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"]
    assert argvs(pane)[:5] == [look_argv(target_of(NAME)), key_argv(PANE, "Down"), look_argv(PANE), look_argv(PANE),
                               key_argv(PANE, "Enter")]
    assert (receipt(ctx)["state"], receipt(ctx)["code"], receipt(ctx)["text"]) == ("recorded", None, "\u2713 Recorded")
    assert state(ctx) == ("answered", None, "answered")
    assert get_item(ctx.db, ID)["reason"]["text"].startswith("Answered 2 ")
    assert [(one["status"], one.get("arrows")) for one in records(ctx)] == [("calling", None), ("answered", 1)]
    assert pane.entries[-1]["message"]["content"][0]["text"].startswith("pi-warden: the user declined this bash call")


@pytest.mark.parametrize("stands, choice, keys", [
    (2, "1", ["Up", "Enter"]),                                       # left on No at the terminal: one Up, and no more
    (2, "2", ["Enter"]),                                             # there already
])
def test_the_pointer_is_brought_from_where_it_is_seen_by_one_arrow_at_the_most(tmp_path, stands, choice, keys):
    ctx, pane, item = made(tmp_path, stands=stands)
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"


def test_a_yes_whose_command_still_runs_is_sent_once_the_dialog_is_seen_gone(tmp_path):
    ctx, pane, item = made(tmp_path, runs=True)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"]
    assert receipt(ctx) | {"at": None} == {"state": "sent", "code": "dialog_closed", "text": "Sent: the dialog closed",
                                           "at": None}
    assert state(ctx) == ("answered", None, "answered")
    assert records(ctx)[-1]["status"] == "answered"


@pytest.mark.parametrize("far, session", [(True, None), (False, WORK)])
def test_a_remote_sessions_and_a_positron_sessions_dialog_are_answered_the_same(tmp_path, far, session):
    ctx, pane, item = made(tmp_path, far=far, session=session)
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "recorded"
    if far:
        steps = [argv[10] for argv, stdin in pane.calls if stdin == REMOTE_STEP]
        assert steps[:5] == ["look", "down", "look", "enter", "look"] and set(steps[5:]) <= {"look"}


def test_a_write_outside_the_project_is_answered_in_its_own_dialog(tmp_path):
    block = call("c1", "write", path="../outside/existing.txt", content="rewritten\n")
    ctx, pane, item = made(tmp_path, block)
    assert item["ask"] == "warden: allow this write call?"
    assert item["command"]["text"] == "write ../outside/existing.txt"
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and receipt(ctx)["state"] == "recorded"


# Two held calls of one message.

def test_the_second_dialog_gets_no_key_from_the_answer_to_the_first_and_is_a_question_of_its_own(tmp_path):
    ctx, pane, item = made(tmp_path, call("c1"), call("c2", command="git clean -fdx"))
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.answers == {"c1": 1}      # one Enter: the second dialog stands untouched
    assert pane.open and pane.queue == ["c2"] and pane.pointer == 1
    assert receipt(ctx) | {"at": None} == {"state": "sent", "code": "dialog_closed", "text": "Sent: the dialog closed",
                                           "at": None}               # no result yet: both wait for the second
    assert state(ctx) == ("answered", None, "answered")
    run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    other = get_item(ctx.db, SECOND)
    assert state(ctx, SECOND) == ("open", "blocking", None) and other["command"]["text"] == "git clean -fdx"
    pane.keys.clear()
    answer(ctx, other, "2")
    assert pane.keys == ["Down", "Enter"] and pane.answers == {"c1": 1, "c2": 2}
    assert receipt(ctx)["state"] == "recorded" and state(ctx, SECOND) == ("answered", None, "answered")


def test_an_answer_to_the_first_call_never_lands_in_the_second_calls_dialog(tmp_path):
    ctx, pane, item = made(tmp_path, call("c1"), call("c2", command="git clean -fdx"))
    pane.press("Enter")                                              # Yes to the first, at the terminal
    pane.keys.clear()
    answer(ctx, item, "2")                                           # his No to the first, a moment late
    stopped(ctx, pane, "other_box")                                  # the dialog that stands is the second call's
    assert pane.answers == {"c1": 1} and pane.open and records(ctx) == []


# The record's checks.

def test_a_call_that_has_its_result_takes_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.press("Down"), pane.press("Enter")                          # answered at the terminal
    pane.keys.clear()
    answer(ctx, item, "1")
    assert pane.keys == [] and receipt(ctx)["state"] == "refused" and receipt(ctx)["code"] == "changed"
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane") and looks(pane) == 0


def test_a_session_that_went_on_to_another_message_takes_no_key_for_the_old_one(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries += [ran("c1"), calling(call("c9"))]                 # the same command, held again: another call
    pane.save()
    answer(ctx, item, "1")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_a_record_that_cannot_be_read_sends_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    (tmp_path / "pi" / SID / next(iter(p.name for p in (tmp_path / "pi" / SID).iterdir()))).write_bytes(b"{no\n")
    answer(ctx, item, "1")
    stopped(ctx, pane, "no_record")
    assert looks(pane) == 0 and records(ctx) == []


def test_the_record_is_read_again_before_enter_and_a_call_answered_meanwhile_gets_none(tmp_path):
    ctx, pane, item = made(tmp_path)

    def answered_meanwhile(key):
        if key == "Down":                                            # after the arrow, before Enter: its result
            pane.entries.append(declined("c1"))
            pane.save()
    pane.on_key = answered_meanwhile
    answer(ctx, item, "2")
    assert pane.keys == ["Down"]                                     # and no Enter
    assert state(ctx) == kept_as(receipt(ctx), "arrow_moved", 2)     # the answer says where the arrow left the pointer


def test_with_no_arrow_sent_a_call_answered_before_enter_ends_as_changed(tmp_path):
    ctx, pane, item = made(tmp_path)
    reads = []
    original = nativewarden.read_now

    async def read(*args):
        reads.append(1)
        if len(reads) == 2:                                          # the read before Enter
            pane.entries.append(ran("c1"))
            pane.save()
        return await original(*args)
    nativewarden.read_now = read
    try:
        answer(ctx, item, "1")
    finally:
        nativewarden.read_now = original
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


# The screen's checks.

@pytest.mark.parametrize("shown, why", [
    (composer(), "no_box"),                                          # no dialog there
    (screen(dialog()[:-2]), "other_box"),                            # cut off by a short pane
    (screen(dialog()[:-6]), "other_box"),
    (screen(dialog(title=" warden: allow this bash call? (demo)")), "other_box"),
    (screen(dialog(title=" Delete this session?")), "other_box"),
    (screen(dialog(pointer=None)), "other_box"),
    (screen(dialog(body=("git clean -fdx",))), "other_box"),         # another command than the item's call
])
def test_a_screen_that_does_not_show_this_calls_dialog_whole_takes_no_key(tmp_path, shown, why):
    ctx, pane, item = made(tmp_path)
    pane.lines = shown
    answer(ctx, item, "1")
    stopped(ctx, pane, why)
    assert records(ctx) == []


@pytest.mark.parametrize("how, why", [("look", "no_terminal"), ("scrolled", "scrolled"), ("dead", "no_terminal")])
def test_a_pane_that_cannot_be_looked_at_takes_no_key(tmp_path, how, why):
    ctx, pane, item = made(tmp_path)
    if how == "look":
        pane.fail.add("look")
    elif how == "scrolled":
        pane.tmux_mode = "1"
    else:
        pane.dead = "1"
    answer(ctx, item, "2")
    stopped(ctx, pane, why)


def test_an_item_that_is_not_what_the_dialog_now_says_takes_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    for changed in ({"command": {**item["command"], "text": "git clean -fdx"}}, {"context": "Why: nothing much"},
                    {"ask": "warden: allow this write call?"}):
        with txn(ctx.db):
            stored = put_item(ctx.db, {**get_item(ctx.db, ID), **changed}, ctx.clock.now(), ctx.tag_key)
        answer(ctx, stored, "1")
        stopped(ctx, pane, "changed")
        with txn(ctx.db):                                            # back as it was, open, for the next
            from agent_inbox.lifecycle import reopen
            put_item(ctx.db, reopen({**get_item(ctx.db, ID), **{key: item[key] for key in changed}}),
                     ctx.clock.now(), ctx.tag_key)
    assert records(ctx) == []


def test_an_arrow_that_does_not_move_the_pointer_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Down"                          # the dialog does not take the key
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_stuck", keys=["Down"])
    assert [(one["status"], one.get("reason"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("not_sent", "arrow_stuck", 1)]


def test_a_pane_that_draws_the_pointer_two_looks_late_still_gets_its_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    late = []
    original = pane.look

    def look():
        shown = original()
        if pane.keys == ["Down"] and len(late) < 2:                  # the two looks after the arrow: not drawn yet
            late.append(1)
            return [shown[0], *screen(dialog(pointer=1))]
        return shown
    pane.look = look
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and late == [1, 1] and receipt(ctx)["state"] == "recorded"


def test_what_the_dialog_says_must_be_the_same_before_enter_as_at_the_first_look(tmp_path):
    ctx, pane, item = made(tmp_path)

    def reworded(key):
        if key == "Down":                                            # the same call's dialog, other reasons under it
            pane.lines = screen(dialog(pointer=2, why="another reason altogether"))
    pane.on_key = reworded
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_moved", keys=["Down"], n=2)


def test_a_dialog_that_is_another_after_the_arrow_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def swap(key):
        if key == "Down":
            pane.lines = screen(dialog(body=("git clean -fdx",), pointer=2))
    pane.on_key = swap
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_sent", keys=["Down"])


def test_a_pointer_that_moved_between_the_two_looks_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    seen = []
    original = pane.look

    def look():
        seen.append(1)
        if len(seen) == 2:                                           # the look before Enter: someone pressed Down
            pane.pointer = 2
        return original()
    pane.look = look
    answer(ctx, item, "1")
    stopped(ctx, pane, "changed")                                    # and no arrow was sent: nothing to say of one


def test_no_key_but_down_up_and_enter_is_ever_named_and_one_arrow_is_the_most():
    assert nativewarden.KEYS == ("Down", "Up", "Enter") and nativewarden.ARROWS_MOST == 1
    assert nativewarden.TOWARD == {YES: "Up", NO: "Down"}


# What came of it.

def test_a_dialog_that_stands_after_enter_with_no_result_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"                         # Enter was not taken
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"]
    assert (receipt(ctx)["state"], receipt(ctx)["text"]) == ("uncertain", "Uncertain: check the session")
    assert state(ctx) == ("uncertain", "blocking", "uncertain")
    assert [(one["status"], one.get("arrows")) for one in records(ctx)] == [("calling", None), ("uncertain", 0)]


def test_one_look_without_the_dialog_is_no_proof_that_it_closed(tmp_path):
    ctx, pane, item = made(tmp_path, runs=True)
    seen = []
    original = pane.look

    def look():
        seen.append(1)
        shown = original()
        if pane.keys == ["Enter"] and len(seen) % 2:                 # every other look after Enter: the dialog again
            return [shown[0], *screen(dialog())]
        return shown
    pane.look = look
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain"


@pytest.mark.parametrize("wanted, result, closed, came", [
    (NO, "pi-warden: the user declined this bash call (x). Do not retry it unchanged; ask the user how to proceed.",
     True, ("answered", None)),
    (NO, "pi-warden: the user declined this bash call (x).", False, ("answered", None)),   # the record's word is enough
    (NO, "Removing victim.txt\n", True, ("uncertain", None)),         # a No, and the tool ran
    (NO, "pi-warden: the user declined this write call (x).", True, ("uncertain", None)),  # another tool's
    (NO, None, True, ("answered", "dialog_closed")),                    # a second dialog keeps the result back
    (NO, None, False, ("uncertain", None)),
    (YES, "Removing victim.txt\n", True, ("answered", None)),
    (YES, "", False, ("answered", None)),                             # a tool that printed nothing
    (YES, "pi-warden: the user declined this bash call (x).", True, ("uncertain", None)),  # a Yes, and it was declined
    (YES, "pi-warden held this bash call before it ran: x.", True, ("uncertain", None)),
    (YES, "pi-warden blocked this bash call (x). A deny rule matched; ", True, ("uncertain", None)),
    (YES, None, True, ("answered", "dialog_closed")),                   # the command still runs
    (YES, None, False, ("uncertain", None)),
])
def test_what_an_answer_came_to_is_read_of_the_calls_result_and_of_the_dialog_seen_gone(wanted, result, closed, came):
    assert outcome_of(wanted, "bash", result, closed) == came


# An answer settled meanwhile.

def test_an_answer_that_something_else_settled_while_it_waited_types_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    original = pane.look

    def look():
        if not pane.keys and len(pane.calls) <= 1:                   # at the first look: settled by another hand
            native._write(ctx, ID, {"device_id": ctx.device, "answer_id": ctx.answer_id}, native._UNCERTAIN,
                          ctx.clock.now())
        return original()
    pane.look = look
    answer(ctx, item, "1")
    assert pane.keys == [] and receipt(ctx)["state"] == "uncertain" and records(ctx) == []
    assert WHY and pinative.DIALOG_UNREAD
