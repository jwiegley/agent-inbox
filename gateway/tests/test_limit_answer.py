"""John's answer to a Claude session's rate-limit options menu, given in the menu by the gateway itself (the
contracts' C8.24; John's J149): the transcript read afresh, the terminal looked at before a key is sent, the
pointer moved by Down and Up alone and read after each, the transcript and the screen read again before Enter, and
the menu seen gone after it. Only a row that the gateway knows by its label is ever taken: never the one that adds
funds. The terminal is scripted, drawn as the real menu was captured and moved as the real one was seen to move
(`tests.limitmenus`); the transcript is a real file of the test's."""
import json

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import limitbox, native, nativelimit
from agent_inbox.executors.native import key_argv, look_argv, target_of
from agent_inbox.readers.pinative import PiNative
from agent_inbox.shape.limitmenu import is_limit
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests import test_claude_answer as A
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.limitmenus import CALL, FUNDS, ROWS, STOP, WAIT, Menu, menu, session_of, wrapped
from tests.test_claudenative import SID, prompt
from tests.test_limit_witness import WITNESS, limit
from tests.test_native_answer import PANE, answer, receipt, records

ID = native_id(SID, CALL)
NAME = A.NAME


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def made(tmp_path, *, far=False, stands=1, **pane):
    """A context whose engine has made the item of the session's menu, read by the real reader from the session's
    transcript and its scripted pane: `(ctx, pane, item)`. `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Menu(tmp_path / "claude", far=far, **pane)
    scripted.pointer = stands
    session = session_of(scripted, far=far)
    ctx.catalog = A.Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))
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


def argvs(pane):
    return [argv for argv, _ in pane.calls if argv[:2] == ["tmux", "-u"]]


def stopped(ctx, pane, why, keys=(), n=None):
    assert pane.keys == list(keys)
    assert state(ctx) == kept_as(receipt(ctx), why, n)               # kept as his answer and tried again (C8.21)


def test_stop_is_seen_to_leave_its_row_and_come_back_before_enter_and_the_menu_is_seen_gone(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert is_limit(item) and [one["enabled"] for one in item["options"]] == [True, True, False]
    status, body = answer(ctx, item, "1")
    assert status == 202
    assert pane.keys == ["Down", "Up", "Enter"] and pane.taken == 1
    assert argvs(pane) == [look_argv(target_of(NAME)), key_argv(PANE, "Down"), look_argv(PANE), key_argv(PANE, "Up"),
                           look_argv(PANE), look_argv(PANE), key_argv(PANE, "Enter"), look_argv(PANE),
                           look_argv(PANE)]                          # gone at two looks in a row
    assert receipt(ctx) | {"at": None} == {"state": "sent", "code": "menu_closed", "text": "Sent: the menu closed",
                                           "at": None}
    assert state(ctx) == ("answered", None, "answered")
    assert [(one["status"], one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", 0, 2)]
    assert "limit" not in json.dumps(records(ctx)).replace("limit-", "") and "Stop" not in json.dumps(records(ctx))


FIRST, MIDDLE, LAST = (FUNDS, STOP, WAIT), (STOP, FUNDS, WAIT), ROWS   # the row that adds funds in each place


@pytest.mark.parametrize("rows, stands, label, keys", [
    (FIRST, 1, STOP, ["Down", "Enter"]), (FIRST, 1, WAIT, ["Down", "Down", "Enter"]),
    (FIRST, 2, STOP, ["Down", "Up", "Enter"]),                       # away to the row it knows, not up onto funds
    (FIRST, 2, WAIT, ["Down", "Enter"]), (FIRST, 3, STOP, ["Up", "Enter"]),
    (FIRST, 3, WAIT, ["Up", "Down", "Enter"]),
    (MIDDLE, 1, STOP, ["Enter"]),                                    # its one neighbour is funds: no arrow away
    (MIDDLE, 1, WAIT, None),                                         # only over funds: answered at the terminal
    (MIDDLE, 2, STOP, ["Up", "Enter"]), (MIDDLE, 2, WAIT, ["Down", "Enter"]),   # off the row of funds
    (MIDDLE, 3, STOP, ["Down", "Enter"]),                            # round to the first row, not up over funds
    (MIDDLE, 3, WAIT, ["Enter"]),
    (LAST, 1, STOP, ["Down", "Up", "Enter"]), (LAST, 1, WAIT, ["Down", "Enter"]),
    (LAST, 2, STOP, ["Up", "Enter"]),
    (LAST, 2, WAIT, ["Up", "Down", "Enter"]),                        # away up to Stop, never down onto funds
    (LAST, 3, STOP, ["Up", "Up", "Enter"]), (LAST, 3, WAIT, ["Up", "Enter"]),
])
def test_no_arrow_ever_puts_the_pointer_on_the_row_that_adds_funds_wherever_that_row_and_the_pointer_are(
        tmp_path, rows, stands, label, keys):
    ctx, pane, item = made(tmp_path, rows=rows, stands=stands)
    choice, funds = rows.index(label) + 1, rows.index(FUNDS) + 1
    if keys is None:
        assert item["options"][choice - 1]["disabled_reason"] == "Answer at the terminal"
        status, _ = answer(ctx, item, str(choice))
        assert status != 202 and pane.keys == [] and pane.taken is None
        return
    status, _ = answer(ctx, item, str(choice))
    assert status == 202 and pane.keys == keys and pane.taken == choice and receipt(ctx)["code"] == "menu_closed"
    assert funds not in pane.stood                                   # after no key did the pointer stand on it


def test_where_no_neighbour_is_known_the_row_is_seen_pointed_at_two_looks_and_no_arrow_is_sent(tmp_path):
    ctx, pane, item = made(tmp_path, rows=MIDDLE)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and pane.taken == 1
    assert argvs(pane) == [look_argv(target_of(NAME)), look_argv(PANE), key_argv(PANE, "Enter"), look_argv(PANE),
                           look_argv(PANE)]                          # two looks, Enter, and gone at two looks
    assert [(one["status"], one.get("arrows")) for one in records(ctx)] == [("calling", None), ("answered", 0)]


def test_where_no_arrow_is_sent_the_two_looks_are_a_settle_apart(tmp_path, monkeypatch):
    ctx, pane, item = made(tmp_path, rows=MIDDLE)
    slept = []
    sleep = nativelimit.asyncio.sleep

    async def timed(seconds):
        slept.append((seconds, len(argvs(pane))))
        await sleep(0)
    monkeypatch.setattr(native, "SETTLE_S", 0.3)
    monkeypatch.setattr(nativelimit.asyncio, "sleep", timed)
    answer(ctx, item, "1")
    assert pane.keys == ["Enter"] and (0.3, 1) in slept              # after the first look, before the second


def test_a_pointer_that_moved_between_the_two_looks_gets_no_enter_where_no_arrow_is_sent(tmp_path):
    ctx, pane, item = made(tmp_path, rows=MIDDLE)
    looked = pane.look

    def then_moved():
        screen = looked()
        pane.pointer = 2                                             # moved at the terminal, onto the row of funds
        return screen
    pane.look = then_moved
    answer(ctx, item, "1")
    stopped(ctx, pane, "changed")                                    # and no line says that an arrow was sent


def test_a_conversation_gone_on_between_the_two_looks_ends_the_answer_as_changed_where_no_arrow_is_sent(tmp_path):
    ctx, pane, item = made(tmp_path, rows=MIDDLE)
    looked = pane.look

    def then_went_on():
        screen = looked()
        if len(pane.entries) == 6:
            pane.entries.append(prompt("Go on."))
            pane.save()
        return screen
    pane.look = then_went_on
    answer(ctx, item, "1")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_the_row_that_adds_funds_is_refused_before_anything_is_typed(tmp_path):
    ctx, pane, item = made(tmp_path)
    status, body = answer(ctx, item, "3")
    assert status != 202 and pane.keys == [] and pane.taken is None and state(ctx) == ("open", "blocking", None)


def test_no_key_but_down_up_and_enter_can_be_sent():
    assert nativelimit.KEYS == ("Down", "Up", "Enter") and nativelimit.ARROWS_MOST == 12


def test_a_session_of_another_host_is_answered_by_one_ssh_command_a_step(tmp_path):
    ctx, pane, item = made(tmp_path, far=True)
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and pane.taken == 2 and receipt(ctx)["code"] == "menu_closed"


def test_a_pointer_that_an_arrow_left_where_there_is_no_way_on_gets_no_further_key(tmp_path):
    ctx, pane, item = made(tmp_path, rows=(STOP, FUNDS, WAIT, "Upgrade your plan"), stands=2)

    def jumps(key):                                                  # a menu that moves as none was seen to
        pane.pointer = 3
        return True
    pane.on_key = jumps
    answer(ctx, item, "1")                                           # Stop: Up, and the pointer is seen on row 3,
    stopped(ctx, pane, "arrow_moved", ["Up"], n=3)                   # between two rows that it does not know


def test_rows_in_another_order_are_followed_by_their_labels(tmp_path):
    ctx, pane, item = made(tmp_path, rows=(FUNDS, STOP, WAIT), stands=1)
    assert [one["enabled"] for one in item["options"]] == [False, True, True]
    answer(ctx, item, "3")
    assert pane.keys == ["Down", "Down", "Enter"] and pane.taken == 3


def test_a_menu_whose_rows_changed_under_the_answer_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.rows = (FUNDS, STOP, WAIT)                                  # the menu was drawn again, in another order
    answer(ctx, item, "1")
    stopped(ctx, pane, "changed")


def test_a_menu_with_another_row_beside_the_chosen_one_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.rows = (STOP, WAIT, "Upgrade your plan")                    # the chosen row as it was, another changed
    answer(ctx, item, "1")
    stopped(ctx, pane, "changed")


def test_the_item_is_the_menu_only_while_the_row_is_one_that_a_tap_takes(tmp_path):
    ctx, pane, item = made(tmp_path)
    session, box = session_of(pane), limitbox.Box(limitbox.TITLE, ROWS, 1)
    shown = lambda row, rows=ROWS: nativelimit._shown(ctx, item, session, WITNESS,   # noqa: E731
                                                      limitbox.Box(limitbox.TITLE, rows, 1), row)
    assert box.rows == ROWS and shown(1) and shown(2)
    assert not shown(3) and not shown(0) and not shown(4)            # the row of funds, and no row at all
    assert not shown(1, (STOP, WAIT)) and not shown(1, (STOP, WAIT, FUNDS, "Upgrade your plan"))


@pytest.mark.parametrize("last, why", [
    (limitbox.Box(limitbox.TITLE, ROWS, 1), None),
    (limitbox.Box(limitbox.TITLE, (STOP, WAIT, "Upgrade your plan"), 1), "arrow_sent"),   # other rows than before
    (limitbox.Box(limitbox.TITLE, ROWS, 2), "arrow_stuck"),                              # the pointer elsewhere
])
def test_enter_is_for_the_same_rows_with_the_pointer_on_the_chosen_one_under_a_known_label(last, why):
    assert nativelimit._may_enter(last, ROWS, 1) == why
    funds = limitbox.Box(limitbox.TITLE, ROWS, 3)
    assert nativelimit._may_enter(funds, ROWS, 3) == "arrow_stuck"   # never the row of funds, wherever it stands


def test_rows_that_change_at_an_arrow_end_the_answer_at_that_arrow(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: setattr(pane, "rows", (STOP, WAIT, "Upgrade your plan"))   # and the key is taken
    answer(ctx, item, "1")
    stopped(ctx, pane, "arrow_sent", ["Down"], n=1)


def test_a_pointer_that_never_comes_to_the_row_gets_twelve_arrows_and_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path, stands=3)

    def wanders(key):
        assert len(pane.keys) <= 20 and key == "Up"                  # the keys are appended before this is asked
        pane.pointer = 2 if pane.pointer == 3 else 3
        return True
    pane.on_key = wanders
    answer(ctx, item, "1")
    stopped(ctx, pane, "arrow_stuck", ["Up"] * nativelimit.ARROWS_MOST, n=nativelimit.ARROWS_MOST)


@pytest.mark.parametrize("change, why", [
    (lambda pane: setattr(pane, "open", False), "no_box"),
    (lambda pane: setattr(pane, "drawn", menu(title="Your trial has ended")), "other_box"),
    (lambda pane: setattr(pane, "drawn", menu(height=7)), "other_box"),     # its rule scrolled off a short pane
    (lambda pane: setattr(pane, "drawn", menu(height=33)), "other_box"),    # a pane that may show fewer rows
    (lambda pane: setattr(pane, "drawn", wrapped(menu())), "other_box"),    # a narrow pane's: no menu gone, this
    (lambda pane: setattr(pane, "mode", "1"), "scrolled"),
    (lambda pane: pane.fail.add("look"), "no_terminal"),
])
def test_a_screen_that_is_not_the_menu_whole_gets_no_key(tmp_path, change, why):
    ctx, pane, item = made(tmp_path)
    change(pane)
    answer(ctx, item, "1")
    stopped(ctx, pane, why)


def test_a_conversation_that_went_on_ends_the_answer_as_changed_and_types_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries.append(prompt("Go on."))
    pane.save()
    answer(ctx, item, "1")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_another_limits_notice_ends_the_answer_as_changed_and_types_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.entries += [prompt("Again."), limit(uuid="0a1b2c3d-3c1b-4c7e-9a43-0d2b6f1e8c90")]   # a later limit's menu
    pane.save()
    answer(ctx, item, "1")
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"


def test_a_transcript_that_cannot_be_read_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.path.write_text('{"type":"user" not json\n')
    answer(ctx, item, "1")
    stopped(ctx, pane, "no_record")


def test_the_record_is_read_again_before_enter_and_a_conversation_gone_on_meanwhile_gets_none(tmp_path):
    ctx, pane, item = made(tmp_path)

    def went_on(key):
        if key == "Up":                                              # the last arrow: then, before Enter, he typed
            pane.entries.append(prompt("Go on."))
            pane.save()
        return False
    pane.on_key = went_on
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up"] and pane.taken is None


def test_the_screen_is_looked_at_again_before_enter_and_a_pointer_moved_meanwhile_gets_none(tmp_path, monkeypatch):
    ctx, pane, item = made(tmp_path)
    walked = nativelimit._walk

    async def then_moved(*args):
        await walked(*args)
        pane.pointer = 3                                             # moved at the terminal, onto the row of funds
    monkeypatch.setattr(nativelimit, "_walk", then_moved)
    answer(ctx, item, "1")
    assert "Enter" not in pane.keys and pane.taken is None


def test_a_dialog_that_takes_no_key_gets_one_arrow_and_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: True
    answer(ctx, item, "1")
    stopped(ctx, pane, "arrow_stuck", ["Down"])


def test_an_enter_that_the_menu_did_not_take_is_uncertain_and_never_sent(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"                         # as the menu ignores a key for a moment
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"] and pane.taken is None
    assert receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


def test_a_menu_gone_at_one_look_and_back_at_the_next_is_uncertain_and_never_sent(tmp_path):
    """One look can fall between two drawings of the screen: only two in a row that show no menu say it closed."""
    ctx, pane, item = made(tmp_path)
    looks = []

    def blink(key):
        if key == "Enter":
            looks.append(0)
        return key == "Enter"                                        # the menu takes no Enter
    shown = pane.shown
    pane.on_key = blink

    def flickering():
        if looks:
            looks[0] += 1
            return [""] * 44 if looks[0] in (1, 3, 5) else shown()   # blank at every other look after Enter
        return shown()
    pane.shown = flickering
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"] and pane.taken is None and looks[0] == native.LOOKS_MOST
    assert receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


def test_looks_that_fail_after_enter_are_uncertain_and_never_sent(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: pane.fail.add("look") if key == "Enter" else None   # the key is taken, and then no look
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"] and pane.taken == 1
    assert receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


def test_a_pane_in_a_mode_of_tmuxs_own_after_enter_proves_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)

    def scrolled(key):
        if key == "Enter":                                           # the menu takes no Enter, and the pane then
            pane.mode, pane.drawn = "1", [""] * 44                   # shows other lines, in tmux's copy mode
        return key == "Enter"
    pane.on_key = scrolled
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"] and pane.taken is None
    assert receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


def test_a_typed_answer_is_not_taken(tmp_path):
    ctx, pane, item = made(tmp_path)
    status, _ = answer(ctx, item, None, text="Add funds")
    assert status != 202 and pane.keys == []
