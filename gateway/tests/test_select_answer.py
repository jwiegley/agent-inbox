"""John's answer to a select dialog that a script's call opened, given in the dialog by the gateway itself (CC-231;
`executors.nativeselect`): the record read afresh, the dialog looked at twice before the first key, pi-goal-x's
auditor turned on by its own key where it reads disabled (John's J254), the pointer walked by what each look shows,
the record and the screen read again before Enter, and what came of it read from the screen and the record. The
terminal is scripted, drawn as pi-goal-x draws the frame (`tests.selectpanes`); the session's file is a real file of
the test's. No key but Down, Up, Enter and the auditor's `a` reaches the pane, and no text."""
import dataclasses
import json

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import nativeselect
from agent_inbox.executors.native import REMOTE_STEP, key_argv, look_argv, target_of, type_argv
from agent_inbox.readers.pinative import PiNative
from agent_inbox.shape.selectdialog import is_select
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, argvs, enrol, kept_as, make_ctx, run, settled
from tests.selectpanes import DRAFT, QUEST, SelectPane
from tests.test_native_answer import PANE, Catalog, answer, receipt, records
from tests.test_piasks import PI, SID, WORK
from tests.wardenboxes import NAME, call, calling, ran

CLIO = dataclasses.replace(PI, host="clio", remote="clio")
SENT = {"state": "sent", "code": "dialog_closed", "text": "Sent: the dialog closed", "at": None}


pytestmark = pytest.mark.usefixtures("no_waits")


@pytest.fixture(autouse=True)
def stands_at_once(monkeypatch):
    monkeypatch.setattr(nativeselect, "STANDS_S", 0)


def made(tmp_path, dialog=DRAFT, *, far=False, session=None, **pane):
    """A context whose engine has made the item of the session's dialog, read by the real reader from the
    session's file and its scripted pane at its third round: `(ctx, pane, item)`. `ctx.device` is an enrolled
    device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = SelectPane(tmp_path / "pi", dialog, far=far, **pane)
    session = session or (CLIO if far else PI)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    for _ in range(3):                                               # the calls; a first look; the second
        run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    [item] = [one for one in ctx.db.execute("SELECT data FROM items WHERE id LIKE 'page:%'").fetchall()]
    item = get_item(ctx.db, json.loads(item["data"])["id"])
    scripted.calls.clear()                                           # the reader's own looks are not the answer's
    scripted.targets.clear()
    scripted.looked = 0
    return ctx, scripted, item


def state(ctx, item):
    stored = get_item(ctx.db, item["id"])
    return stored["state"], stored["stream"], (stored["reason"] or {}).get("code")


def outcomes(ctx):
    return [(one["status"], one.get("reason"), one.get("arrows"), one.get("toggles")) for one in records(ctx)]


# The whole path.

def test_a_tap_looks_three_times_walks_the_pointer_and_enter_closes_the_dialog(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert is_select(item) and item["marks"]["needs_pane"] is None
    status, body = answer(ctx, item, "2")
    assert status == 202 and pane.keys == ["Down", "Enter"] and pane.chosen == [(2, True)]
    assert argvs(pane)[:5] == [look_argv(target_of(NAME)), look_argv(PANE), look_argv(PANE), key_argv(PANE, "Down"),
                               look_argv(PANE)]                       # the first, the second, the last before a key
    enter = argvs(pane).index(key_argv(PANE, "Enter"))
    assert all(argv == look_argv(PANE) for argv in argvs(pane)[enter + 1:])  # after Enter: looks, and no key
    assert receipt(ctx) | {"at": None} == SENT
    assert state(ctx, item) == ("answered", None, "answered")
    assert get_item(ctx.db, item["id"])["reason"]["text"].startswith("Answered 2 ")
    assert outcomes(ctx) == [("calling", None, None, None), ("answered", None, 1, 0)]
    assert "Goal Draft" not in json.dumps(records(ctx)) and "scratch" not in json.dumps(records(ctx))


@pytest.mark.parametrize("stands, choice, keys", [
    (1, "1", ["Down", "Up"]), (1, "2", ["Down"]), (1, "3", ["Down", "Down"]),
    (2, "1", ["Up"]), (2, "2", ["Down", "Up"]), (2, "3", ["Down"]),
    (3, "1", ["Up", "Up"]), (3, "2", ["Up"]), (3, "3", ["Up", "Down"]),
])
def test_each_row_from_each_pointer_takes_the_arrows_that_reach_it_and_is_seen_to_move(tmp_path, stands, choice,
                                                                                        keys):
    """Where the pointer stands on the row already it leaves and comes back, Up from the last row: the dialog is
    seen to take keys before Enter."""
    ctx, pane, item = made(tmp_path, pointer=stands)
    answer(ctx, item, choice)
    assert pane.keys == [*keys, "Enter"] and pane.chosen == [(int(choice), True)]
    assert receipt(ctx)["state"] == "sent"


@pytest.mark.parametrize("stands, choice, keys", [(3, "3", ["Down", "Up"]), (4, "3", ["Up"]), (4, "1", ["Up"] * 3)])
def test_the_row_of_his_own_answer_is_walked_past_and_never_taken(tmp_path, stands, choice, keys):
    ctx, pane, item = made(tmp_path, QUEST, pointer=stands)
    assert [one["key"] for one in item["options"]] == ["1", "2", "3"]
    answer(ctx, item, choice)
    assert pane.keys == [*keys, "Enter"] and pane.chosen == [(int(choice), None)] and "a" not in pane.keys


@pytest.mark.parametrize("far, session", [(True, None), (False, WORK)])
def test_a_remote_sessions_and_a_positron_sessions_dialog_are_answered_the_same(tmp_path, far, session):
    ctx, pane, item = made(tmp_path, far=far, session=session)
    answer(ctx, item, "3")
    assert pane.keys == ["Down", "Down", "Enter"] and receipt(ctx)["state"] == "sent"
    if far:
        steps = [argv[10] for argv, stdin in pane.calls if stdin == REMOTE_STEP]   # an arrow's step looks after it
        assert steps[:7] == ["look", "look", "look", "down", "down", "look", "enter"] and set(steps[7:]) <= {"look"}


# Twice before the first key.

def test_a_pointer_moved_at_the_terminal_between_the_two_looks_stops_the_answer_with_nothing_sent(tmp_path):
    """The look again just before the first key: someone at the terminal moved the pointer after the first look,
    and nothing is typed under his hands. Dropping that look types a walk from where the pointer no longer is."""
    ctx, pane, item = made(tmp_path)
    pane.on_look = lambda looked: setattr(pane, "pointer", 3) if looked == 2 else None   # after the first look
    answer(ctx, item, "1")
    assert pane.keys == [] and pane.chosen == []
    assert state(ctx, item) == kept_as(receipt(ctx), "dialog_moved")      # not tried again by itself
    assert records(ctx) == []                                              # no key was begun


def test_an_auditor_toggled_at_the_terminal_between_the_two_looks_stops_the_answer_too(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_look = lambda looked: setattr(pane, "dialog", dataclasses.replace(DRAFT, auditor=False)) \
        if looked == 2 else None
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["code"] == "dialog_moved"


def test_another_dialog_at_the_second_look_is_another_question(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_look = lambda looked: setattr(pane, "dialog", QUEST) if looked == 2 else None
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["code"] == "other_box"


def test_a_call_answered_at_the_terminal_between_the_two_looks_is_gone(tmp_path):
    ctx, pane, item = made(tmp_path)

    def answered_there(looked):
        if looked == 2:
            pane.entries.append(ran("k1", "codemode", "Script completed"))
            pane.save()
    pane.on_look = answered_there
    answer(ctx, item, "2")
    assert pane.keys == [] and state(ctx, item) == ("resolved_elsewhere", None, "answered_in_pane")


@pytest.mark.parametrize("change, why", [
    ("gone", "no_box"),                    # the dialog answered at the terminal: Pi's composer stands
    ("next", "other_box"),                 # the script's next proposal, its auditor on
    ("pointer", "dialog_moved"),           # someone at the terminal
])
def test_a_change_after_the_second_look_and_before_the_first_key_sends_nothing(tmp_path, change, why):
    """The look just before the first key, after the record's read and the store's two writes: an `a` that landed
    in the composer, or in the script's next proposal, would type a letter or turn that auditor off (the review of
    CC-231). The auditor reads disabled, so that the first key would be `a`."""
    ctx, pane, item = made(tmp_path, dataclasses.replace(DRAFT, auditor=False))
    following = dataclasses.replace(DRAFT, context=(*DRAFT.context[:-1], "[ ] t2: Run the scratch checks"))

    def changed(looked):
        if looked == 3:                                                    # after the record, before the first key
            if change == "gone":
                pane.dialog = None
            elif change == "next":
                pane.dialog, pane.pointer = following, 1
            else:
                pane.pointer = 2
    pane.on_look = changed
    answer(ctx, item, "1")
    assert pane.keys == [] and pane.chosen == [] and receipt(ctx)["code"] == why
    assert [(one["status"], one.get("reason"), one.get("toggles")) for one in records(ctx)] == [
        ("calling", None, None), ("not_sent", why, 0)]


def snapshots(ctx, item_id):
    """Every state that the store's events have shown the item in, as its snapshots hold it (C2.1)."""
    return [json.loads(row["data"]) for row in ctx.db.execute(
        "SELECT data FROM events WHERE type = 'item' AND target = ? ORDER BY seq", (item_id,))]


def items(ctx):
    return [json.loads(row["data"]) for row in ctx.db.execute("SELECT data FROM items WHERE id LIKE 'page:%' "
                                                              "ORDER BY seq")]


def asked_again(tmp_path):
    """The script asks the same dialog again at once after the gateway's answer, and the reader makes its item:
    `(ctx, pane, item, again)`, the first answer `uncertain`."""
    ctx, pane, item = made(tmp_path, then=DRAFT)
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and pane.chosen == [(2, True)] and pane.dialog == DRAFT
    assert receipt(ctx)["state"] == "uncertain"
    for _ in range(2):                                                     # a first sight of it, and the second
        run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    again = [one for one in items(ctx) if one["id"] != item["id"]]
    assert [(one["state"], one["stream"], one["ask"]) for one in again] == [("open", "blocking", "Confirm Goal Draft")]
    return ctx, pane, item, again[0]


def test_the_same_dialog_asked_again_after_the_gateways_answer_is_a_new_item_and_answered_as_one(tmp_path):
    """The script asks the same dialog again at once: no look can tell it from the one answered, so that answer is
    `uncertain`; but the gateway's own Enter ends the question's sequence, and the dialog asked again is another
    question with an item of its own, never the answered one, which John's tap answers in that dialog by its own
    sequence (the review of CC-231)."""
    ctx, pane, item, again = asked_again(tmp_path)
    assert again["native"]["tool_use_id"].split(":")[2] == "2"             # its sequence
    pane.calls.clear()
    answer(ctx, again, "3")
    assert pane.keys == ["Down", "Enter", "Down", "Down", "Enter"] and pane.chosen == [(2, True), (3, True)]
    assert receipt(ctx) | {"at": None} == SENT
    assert state(ctx, again) == ("answered", None, "answered") and state(ctx, item)[0] == "uncertain"


@pytest.mark.parametrize("reset", ["restart", "unlisted", "unreadable"])
@pytest.mark.parametrize("made_again", [True, False])
def test_the_sequence_outlives_the_readers_memory(tmp_path, reset, made_again):
    """A restart of the gateway, a round that did not list the session, or a round whose read of its record
    failed, the commonest, takes what the reader kept, before the dialog asked again had its item or after: the
    store says where the call's sequence stood, and the question asked again is answered still, never made again
    under the answered one's id (the review of CC-231)."""
    if made_again:
        ctx, pane, item, _ = asked_again(tmp_path)
    else:
        ctx, pane, item = made(tmp_path, then=DRAFT)
        answer(ctx, item, "2")
        assert receipt(ctx)["state"] == "uncertain"
    if reset == "restart":
        ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)
    elif reset == "unlisted":
        ctx.pinative._forget({})
    else:
        record, away = tmp_path / "pi" / SID, tmp_path / "away"
        record.rename(away)
        run(ctx.pinative.refresh_local())
        run(ctx.engine.tick())
        assert ctx.pinative.readings()[SID][0].state == "unknown" and SID not in ctx.pinative._screens
        away.rename(record)
    for _ in range(3):                                                     # the calls; a first look; the second
        run(ctx.pinative.refresh_local())
        run(ctx.engine.tick())
    [one, again] = items(ctx)
    assert (one["id"], one["state"], again["state"]) == (item["id"], "uncertain", "open")
    assert again["native"]["tool_use_id"].split(":")[2] == "2"
    answer(ctx, again, "1")
    assert pane.chosen == [(2, True), (1, True)] and receipt(ctx) | {"at": None} == SENT


@pytest.mark.parametrize("held", [False, True])
def test_one_look_with_no_frame_leaves_the_question_and_an_answer_held_to_it_as_they_were(tmp_path, held):
    """One look can fall between two drawings of the screen: the same dialog standing after it is the same
    question, whose item comes back where that look closed it. With John's answer held meanwhile, no second item
    opens beside it (J90), and the answer goes to the dialog (the review of CC-231)."""
    ctx, pane, item = made(tmp_path)
    if held:
        assert answer(ctx, item, "2", hold_ms=3000, settle=False)[0] == 202
    pane.dialog = None
    run(ctx.pinative.refresh_local())                                       # one look with no frame
    run(ctx.engine.tick())
    assert ctx.pinative.readings()[SID][0].state == "unknown"               # which closes nothing
    pane.dialog = DRAFT
    for _ in range(2):
        run(ctx.pinative.refresh_local())
        run(ctx.engine.tick())
    assert [(one["id"], one["state"]) for one in items(ctx)] == [(item["id"], "held" if held else "open")]
    # Never closed between, so never withdrawn: `notify.policy.withdraw` takes only an item that has closed
    assert all(one["state"] in ("open", "held", "sending") for one in snapshots(ctx, item["id"]))
    if held:
        async def release():
            ctx.clock.advance(4)
            await ctx.holds.tick(ctx.clock.now())
            return await settled(ctx, ctx.device, ctx.answer_id)
        assert run(release()) | {"at": None} == SENT
        assert pane.keys == ["Down", "Enter"] and pane.chosen == [(2, True)]


# The auditor (J254).

def test_an_auditor_that_reads_disabled_is_turned_on_by_its_key_once_before_any_row(tmp_path):
    ctx, pane, item = made(tmp_path, dataclasses.replace(DRAFT, auditor=False))
    answer(ctx, item, "2")
    assert pane.keys == ["a", "Down", "Enter"] and pane.chosen == [(2, True)]
    assert argvs(pane)[3] == type_argv(PANE, "a")                          # after the three looks, before any arrow
    assert outcomes(ctx) == [("calling", None, None, None), ("answered", None, 1, 1)]


@pytest.mark.parametrize("choice", ["1", "2", "3"])
def test_an_auditor_that_does_not_turn_on_stops_the_answer_before_any_row_and_never_enters(tmp_path, choice):
    """The key is pressed once and the line still says disabled: no arrow, no Enter, and Confirm least of all."""
    ctx, pane, item = made(tmp_path, dataclasses.replace(DRAFT, auditor=False), deaf=("a",))
    answer(ctx, item, choice)
    assert pane.keys == ["a"] and pane.chosen == [] and pane.dialog.auditor is False
    assert state(ctx, item) == kept_as(receipt(ctx), "auditor_off")       # never pressed again unseen
    assert outcomes(ctx) == [("calling", None, None, None), ("not_sent", "auditor_off", 0, 1)]


def test_a_far_sessions_auditor_is_turned_on_by_the_type_step_of_its_one_key(tmp_path):
    ctx, pane, item = made(tmp_path, dataclasses.replace(DRAFT, auditor=False), far=True)
    answer(ctx, item, "2")
    assert pane.keys == ["a", "Down", "Enter"] and pane.chosen == [(2, True)]
    steps = [argv[10] for argv, stdin in pane.calls if stdin is not None and argv[10] in ("look", "type", "down")]
    assert steps[:5] == ["look", "look", "look", "type", "down"]


def test_an_auditor_already_on_takes_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    answer(ctx, item, "1")
    assert "a" not in pane.keys and pane.chosen == [(1, True)]


def test_an_auditor_turned_off_at_the_terminal_during_the_walk_takes_no_row(tmp_path):
    ctx, pane, item = made(tmp_path, pointer=1)

    def toggled(key):
        if key == "Down":
            pane.dialog = dataclasses.replace(pane.dialog, auditor=False)
    pane.on_key = lambda key: toggled(key) or False
    answer(ctx, item, "2")
    assert "Enter" not in pane.keys and pane.chosen == []
    assert receipt(ctx)["code"] == "arrow_moved"                           # the arrow left the pointer on row 2


# What came of it.

def test_a_dialog_still_there_after_enter_with_no_result_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path, deaf=("Enter",))
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"
    assert state(ctx, item) == ("uncertain", "blocking", "uncertain")          # his to check, never a success


@pytest.mark.parametrize("runs", [False, True])
def test_the_scripts_next_dialog_after_enter_is_this_ones_gone(tmp_path, runs):
    ctx, pane, item = made(tmp_path, then=QUEST, runs=runs)
    answer(ctx, item, "1")
    assert pane.chosen == [(1, True)] and pane.dialog == QUEST and receipt(ctx) | {"at": None} == SENT


def test_a_result_of_the_call_with_the_dialog_never_seen_gone_is_sent(tmp_path):
    ctx, pane, item = made(tmp_path)

    def half(key):
        if key == "Enter":
            pane.lines = pane.shown()[:-6]                                 # a part of the frame stands on
        return False
    pane.on_key = half
    answer(ctx, item, "2")
    assert pane.chosen == [(2, True)] and receipt(ctx) | {"at": None} == SENT


# The record.

def test_a_call_waiting_beside_another_sends_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries[-1] = calling(pane.blocks[0], call("c2"))
    pane.save()
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"


def test_a_record_that_cannot_be_read_sends_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    for path in (tmp_path / "pi" / SID).iterdir():
        path.unlink()
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["code"] == "no_record"


def test_a_dialog_whose_words_changed_is_not_the_question_that_was_shown(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.dialog = dataclasses.replace(DRAFT, context=(*DRAFT.context[:-1], "[ ] t2: Run the scratch checks"))
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["code"] == "other_box"
