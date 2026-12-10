"""John's answer to a Pi session's question whose box is taller than the room its pane has (the contracts' C8.15;
CC-183): Pi's full screen draws the box's first lines and no bottom line, the list shows a window of its rows,
and the answer is still typed: the same looks, the same digits, the same Enter. The terminal is scripted and
drawn as the real one was captured (`tests.piboxes`, held to `fixtures/pi_tall_box.json` by
`tests/test_pibox_tall.py`); the session's file is a real file of the test's."""
import dataclasses

import pytest

from agent_inbox.executors import native, nativeform, pibox
from agent_inbox.executors.native import REMOTE_STEP
from agent_inbox.readers.pinative import Asked
from agent_inbox.store import get_item
from tests.helpers import kept_as
from tests.piboxes import HELP_OPENED, box
from tests.test_native_answer import CLIO, ID, answer, made, receipt, records, state, stopped
from tests.test_typed_answer import PI_ID, TEXT, made_pi, reply
from tests.test_typed_answer import records as typed_records

WORDS = "It is read by every tick and written by the sweeper alone, so it decides how long a tick waits. "
MORE = "And one thing more is to be said of it here, so that it runs on."
OPTIONS = [{"title": "SQLite", "description": "One file. " + WORDS * 2 + MORE},
           {"title": "Postgres", "description": "The server. " + WORDS * 2 + MORE},
           {"title": "Neither", "description": "Keep it."}]
CONTEXT = "Point one. " * 60
FOOT = ["~/work (main)", " ctx 12%  model m", " a third line of the foot", " and a fourth"]


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def roomed(pane, rows=24, foot=FOOT):
    """Make `pane` a pane of `rows` rows under Pi's full screen: a row of the transcript, the box's FIRST lines
    in what is left over the foot, and the foot. The box whole where it has the room."""
    whole = pane.shown

    def shown():
        if not pane.open or getattr(pane, "editing", False):
            return whole()
        lines = box(pane.question, pane.titles(), selected=pane.selected, query=pane.query, width=pane.width,
                    **pane.drawn)
        room = rows - 1 - len(foot)
        return [*[""] * max(1, rows - len(lines) - len(foot)), *lines[:room], *foot]
    pane.shown = shown
    return pane


def bottomed(pane):
    return any(line.startswith("\u2570") for line in pane.shown())


def tall(tmp_path, rows=24, **drawn):
    ctx, pane, item = made(tmp_path, options=OPTIONS, context=CONTEXT, **drawn)
    return ctx, roomed(pane, rows), item


def test_the_first_option_of_a_cut_box_is_chosen_by_its_digit_seen_to_move_there(tmp_path):
    ctx, pane, item = tall(tmp_path)
    first = pibox.read_box(pane.shown())
    assert not bottomed(pane) and len(pane.shown()) == 24            # 80x24 over a foot of four: no bottom line
    assert first.window == 4 and [row.number for row in first.rows] == [1, 2] and first.freeform is False
    answer(ctx, item, "1")
    assert pane.keys == ["2", "1", "Enter"]                          # the pointer stood on 1: away, back, Enter
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    assert [one["status"] for one in records(ctx)] == ["calling", "answered"]


@pytest.mark.parametrize("choice", ["2", "3"])
def test_a_later_option_of_a_cut_box_is_chosen_though_the_window_did_not_show_it(tmp_path, choice):
    ctx, pane, item = tall(tmp_path)
    assert 3 not in [row.number for row in pibox.read_box(pane.shown()).rows]
    answer(ctx, item, choice)
    assert pane.keys == [choice, "Enter"] and receipt(ctx)["state"] == "recorded"
    assert get_item(ctx.db, ID)["answer"]["choice"] == choice
    assert pane.entries[-1]["message"]["content"][0]["text"] == f"User answered: {OPTIONS[int(choice) - 1]['title']}"


def test_a_cut_box_of_another_hosts_session_is_answered_by_the_same_steps(tmp_path):
    ctx, pane, item = made(tmp_path, CLIO, options=OPTIONS, context=CONTEXT)
    roomed(pane)
    assert not bottomed(pane) and pibox.read_box(pane.shown()).window == 4
    answer(ctx, item, "1")
    assert pane.keys == ["2", "1", "Enter"] and receipt(ctx)["state"] == "recorded"
    steps = [argv[10] for argv, stdin in pane.calls if stdin == REMOTE_STEP]
    assert steps == ["look", "digit", "digit", "enter"]              # one ssh command a step, as for a whole box


def test_a_box_with_its_context_opened_is_answered(tmp_path):
    ctx, pane, item = tall(tmp_path, opened=24, keys=HELP_OPENED)
    shown = pane.shown()
    at = next(index for index, line in enumerate(shown) if "(1/4)" in line)
    assert "type filter" in shown[at + 1]                            # the keys right under the window's line
    answer(ctx, item, "3")
    assert pane.keys == ["3", "Enter"] and receipt(ctx)["state"] == "recorded"


@pytest.mark.parametrize("rows", [20, 12, 7])
def test_a_box_cut_off_inside_its_list_gets_no_key(tmp_path, rows):
    ctx, pane, item = tall(tmp_path, rows=rows)
    assert pibox.read_box(pane.shown()) is None and any(line.startswith(pibox.TOP) for line in pane.shown())
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_box")
    assert records(ctx) == []


def test_a_cut_box_whose_window_hides_a_comments_row_gets_no_key(tmp_path):
    ctx, pane, item = tall(tmp_path, comment=False)
    seen = pibox.read_box(pane.shown())
    assert seen.window == 5 and seen.comment is None
    answer(ctx, item, "2")
    stopped(ctx, pane, "other_box")


def test_a_cut_box_of_another_question_gets_no_key(tmp_path):
    ctx, pane, item = tall(tmp_path)
    pane.question = "Which engine shall it use?"
    answer(ctx, item, "2")
    stopped(ctx, pane, "other_box")


def test_the_look_before_enter_still_proves_the_row_in_a_cut_box(tmp_path):
    ctx, pane, item = tall(tmp_path)
    real = pane.press

    def lost(key):                                                   # a terminal that drops the digit
        pane.keys.append(key)
    pane.press = lost
    answer(ctx, item, "3")
    assert pane.keys == ["3"]                                        # and no Enter after it
    pane.keys, pane.press = [], real
    stopped(ctx, pane, "wrong_row")


def test_a_lone_row_of_another_option_whose_title_begins_the_same_gets_no_enter(tmp_path):
    options = [{"title": "Yes", "description": "At once. " + WORDS * 12},
               {"title": "Yes, later", "description": "After the release. " + WORDS * 12}, {"title": "No"}]
    ctx, pane, item = made(tmp_path, options=options, context=CONTEXT)
    roomed(pane)
    pane.selected, real = 2, pane.press                              # the pointer on `No`

    def astray(key):                                                 # a box that takes the digit 1 to option 2
        real("2" if key == "1" else key)
        pane.keys[-1] = key
    pane.press = astray
    answer(ctx, item, "1")
    assert pane.keys == ["1"]                                        # the look before Enter saw another row: no Enter
    seen = pibox.read_box(pane.shown())
    assert (seen.window, [row.number for row in seen.rows], seen.highlighted()) == (4, [2], 2)
    assert seen.rows[0].text.startswith("Yes") and pane.open
    # Not sent, and the line says where the pointer was left: `the pointer was last seen on option 2`.
    assert state(ctx) == kept_as(receipt(ctx), "moved", 2)
    assert [(one["status"], one["reason"]) for one in records(ctx)] == [("calling", None), ("not_sent", "moved")]


def test_the_comment_rows_refusal_reads_as_another_question(tmp_path):
    ctx, pane, item = tall(tmp_path, comment=False)
    answer(ctx, item, "2")
    assert pane.keys == [] and receipt(ctx)["code"] == "other_box"
    assert "the screen shows another question" in receipt(ctx)["text"]


def test_johns_words_go_through_the_typed_row_of_a_window_that_did_not_show_it(tmp_path):
    ctx, pane = made_pi(tmp_path, max_rows=5)
    roomed(pane, rows=15)                                            # the box of 12 lines has room for 10
    first = pibox.read_box(pane.shown())
    assert not bottomed(pane) and first.window == 4 and first.freeform is False
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    # option 1 proved live (2, then 1), Up, which wraps to the typed row and brings it into the window, Enter,
    # which opens the editor, the text, and Enter
    assert pane.keys == ["2", "1", "Up", "Enter", ("type", TEXT), "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in typed_records(ctx)] == [
        ("calling", None, None), ("answered", len(TEXT), 0)]


def test_a_window_that_shows_the_typed_row_and_no_option_is_not_known_for_the_calls(tmp_path):
    ctx, pane = made_pi(tmp_path, max_rows=4)                        # room for the pointer's row alone
    roomed(pane, rows=14)
    assert reply(ctx, TEXT, PI_ID)[0] == 202
    assert pane.keys == ["2", "1", "Up"]                             # the typed row came up alone: no Enter, no word
    alone = pibox.read_box(pane.shown())
    assert alone.window == 4 and [row.number for row in alone.rows] == [None] and pibox.on_freeform(alone)
    assert receipt(ctx)["state"] != "recorded" and not any(isinstance(key, tuple) for key in pane.keys)


def test_a_window_of_a_call_that_takes_no_typed_answer_is_counted_without_that_row(tmp_path):
    ctx, pane, item = tall(tmp_path, freeform=False)
    assert pibox.read_box(pane.shown()).window == 3
    answer(ctx, item, "2")
    stopped(ctx, pane, "other_box")                                  # the call's record says nothing of that row
    asked = Asked("c", None, "Q?", None, tuple((one["title"], one.get("description")) for one in OPTIONS),
                  freeform=False)
    assert pibox.fits(pibox.read_box(pane.shown()), dataclasses.replace(asked, question=pane.question)) is None


def test_a_batchs_page_is_counted_by_what_the_call_says_of_its_own_typed_row():
    batch = (("One?", None, (("A", None), ("B", None))), ("Two?", None, (("C", None), ("D", None))))
    asked = Asked("c", None, None, None, (), batch=batch, batch_freeform=(False, True))
    assert [nativeform._page(asked, index).freeform for index in (0, 1)] == [False, True]
    assert nativeform._page(asked, 1).question == "Two?" and nativeform._page(asked, 0).options == batch[0][2]
    unsaid = dataclasses.replace(asked, batch_freeform=())           # a reading that says nothing of the rows
    assert [nativeform._page(unsaid, index).freeform for index in (0, 1)] == [True, True]
