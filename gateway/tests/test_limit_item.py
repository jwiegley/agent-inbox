"""The item of a Claude session's rate-limit options menu (the contracts' C8.24; John's J149): a poll of the menu's
own rows as the screen drew them, of which a tap takes only the three that the gateway knows by their labels and
that spend nothing; every other row is listed and is not to be pressed here, the one that adds funds above all;
and the whole item stands on a protected floor of its own."""
import dataclasses

import pytest

from agent_inbox.engine import Engine
from agent_inbox.readers.claudenative import LimitAsked
from agent_inbox.shape import limitmenu
from agent_inbox.shape.limitmenu import LIMIT_RULE, is_limit, shape_limit_menu, typed
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL
from tests import test_claude_answer as A
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.limitmenus import CALL, FUNDS, ROWS, STOP, WAIT, Menu, session_of, witness
from tests.test_claudenative import SID
from tests.test_limit_witness import SAID, WITNESS

ASKED = LimitAsked(CALL, WITNESS.at, SAID, "What do you want to do?", ROWS)
ID = native_id(SID, CALL)


def shaped(asked=ASKED, **more):
    pane = type("P", (), {"path": "/x/y.jsonl"})
    return shape_limit_menu(session_of(pane, **more), asked, positron_hosts=(), first_seen=CTX_NOW)


def test_the_item_is_a_poll_of_the_menus_rows_with_the_notice_as_its_context():
    item = shaped()
    assert (item["id"], item["kind"], item["ask"], item["context"]) == (ID, "poll", "What do you want to do?", SAID)
    assert [(one["key"], one["label"], one["enabled"], one["disabled_reason"]) for one in item["options"]] == [
        ("1", STOP, True, None), ("2", WAIT, True, None), ("3", FUNDS, False, ANSWER_IN_PANE)]
    assert item["marks"]["needs_pane"] is None and item["native"]["tool_use_id"] == CALL
    assert item["blocking"]["value"] is True
    assert item["escapes"]["reply"]["enabled"] is False and item["escapes"]["chat"]["enabled"] is False


def test_it_stands_on_a_protected_floor_of_its_own_whatever_its_words_are():
    assert shaped()["risk"]["level"] == "protected" and shaped()["risk"]["rule"] == LIMIT_RULE == "limit-menu"
    assert is_limit(shaped())
    plain = dataclasses.replace(ASKED, rows=(STOP,), said=None)
    assert shaped(plain)["risk"]["rule"] == LIMIT_RULE and shaped(plain)["context"] is None
    other = {**shaped(), "risk": {**shaped()["risk"], "rule": "vocab:switch"}}
    assert not is_limit(other) and not is_limit({**shaped(), "id": "qna:00000000aaaa"})


@pytest.mark.parametrize("label, pressed", [
    ("Stop and wait for limit to reset", True), ("Stop", True),
    ("Wait here, then continue automatically at Dec 8 at 6pm", True),
    ("Wait here, then continue automatically shortly", True),
    ("Wait here, then continue automatically when the limit resets", True),
    ("Wait here, then continue automatically", True), ("Don\u2019t continue automatically", True),
    ("Add funds to continue with usage credits", False), ("Switch to usage credits", False),
    ("Upgrade your plan", False), ("Ask your admin for more usage", False),
    ("Switch to Haiku 5.5 and continue", False), ("Stop everything", False), ("Don't continue automatically", False),
    ("Wait here, then continue automatically, and add funds", False), ("stop", False), ("", False),
    ("Wait here, then continue automatically at 6pm, and add funds", False),
    ("Wait here, then continue automatically at 6pm (add funds)", False),
    ("Wait here, then continue automatically or pay 5", False),
    ("Wait here, then continue automatically at " + "1" * 41, False)])
def test_only_the_rows_known_by_their_labels_are_pressed_here(label, pressed):
    assert typed(label) is pressed
    item = shaped(dataclasses.replace(ASKED, rows=(STOP, label)))
    assert item["options"][1]["enabled"] is pressed


def test_a_menu_of_which_no_row_is_pressed_here_and_a_session_with_no_terminal_say_so_for_the_whole_item():
    item = shaped(dataclasses.replace(ASKED, rows=(FUNDS, "Upgrade your plan")))
    assert item["marks"]["needs_pane"] == ANSWER_IN_PANE and not any(one["enabled"] for one in item["options"])
    item = shaped(dataclasses.replace(ASKED, rows=(STOP,)))          # one row: its pointer cannot be seen to move
    assert item["marks"]["needs_pane"] == ANSWER_IN_PANE and not any(one["enabled"] for one in item["options"])
    item = shaped(tmux_session=None)
    assert item["marks"]["needs_pane"] == NO_TERMINAL and not any(one["enabled"] for one in item["options"])
    assert {one["disabled_reason"] for one in item["options"]} == {NO_TERMINAL}


def test_a_positron_sessions_menu_is_positrons_and_its_notice_is_cleaned_as_any_text_is():
    assert shaped(group="Positron/builds")["positron"] is True and shaped()["positron"] is False
    dirty = dataclasses.replace(ASKED, said="You've hit \x1b[1myour\x1b[0m limit", rows=("Stop\x1b[0m",))
    item = shaped(dirty)
    assert item["context"] == "You've hit your limit" and item["options"][0]["label"] == "Stop"
    assert item["options"][0]["enabled"] is False                    # judged by the label as the screen drew it
    masked = shaped(dataclasses.replace(ASKED, rows=(STOP, limitmenu.WAIT + " at AKIAIOSFODNN7EXAMPLE")))
    assert typed(limitmenu.WAIT + " at AKIAIOSFODNN7EXAMPLE") and "masked" in masked["options"][1]["label"]
    assert [one["enabled"] for one in masked["options"]] == [True, False]   # a label that the cleaning changed


def engine_of(tmp_path, **pane):
    ctx = make_ctx(tmp_path / "state")
    scripted = Menu(tmp_path / "claude", **pane)
    session = session_of(scripted)
    ctx.catalog, ctx.pinative = A.Catalog(session), A.Reader(tmp_path / "claude")
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    return ctx, scripted


def test_the_engine_makes_the_item_of_a_reading_that_shows_the_menu_and_takes_it_out_when_the_menu_goes(tmp_path):
    ctx, pane = engine_of(tmp_path)
    limit = witness(pane)
    from agent_inbox.readers.pinative import Reading
    ctx.pinative.now = {SID: (Reading("pending", ASKED, None, None, limit.limit), CTX_NOW)}
    run(ctx.engine.tick())
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], is_limit(item)) == ("open", "blocking", True)
    ctx.clock.t += 10
    ctx.sources.now = ctx.clock.now()
    ctx.pinative.now = {SID: (limit, ctx.clock.now())}               # he chose at the terminal: no menu, the witness still
    run(ctx.engine.tick())
    gone = get_item(ctx.db, ID)
    assert (gone["state"], gone["reason"]["code"]) == ("resolved_elsewhere", "answered_in_pane")
    assert limitmenu.LABELS_PRESSED == ("Stop and wait for limit to reset", "Stop",
                                        "Don\u2019t continue automatically")
