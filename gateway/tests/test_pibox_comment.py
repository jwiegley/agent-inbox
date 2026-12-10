"""pi-ask-user's box with the row that turns a comment on, where a window of the list does not show that row
(the contracts' C8.15; CC-184): the box is the call's with the row's state not yet seen, the window's own line
says which row the pointer is on, and a window that shows the list's last rows and no option is read by that. By
the drawing of the box (`tests.piboxes`) and by real screens of a Pi with pi-ask-user under the scripted provider,
its settings file saying `allowComment` (`fixtures/pi_comment_box.json`, made by
`fixtures/record_pi_tall_box.py`)."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.executors import pibox
from agent_inbox.executors.pibox import UNSEEN, fits, on_comment, on_freeform, on_last, read_batch, read_box
from agent_inbox.readers.pinative import Asked, _call
from tests.piboxes import ARROW, BAR, HELP_OPENED, box

QUESTION = "Which store shall the index use?"
WORDS = "It is read by every tick and written by the sweeper alone, so it decides how long a tick waits. "
LONG = WORDS * 12                                                    # more lines than the list has room for
OPTIONS = (("SQLite", "One file. " + LONG), ("Postgres", "The server. " + WORDS * 2), ("Both", "Each. " + WORDS * 2),
           ("Neither", "Keep it. " + LONG))
CONTEXT = "Point one. " * 60
ASKED = Asked("call_1", None, QUESTION, CONTEXT, OPTIONS)
COMMENT, TYPED = len(OPTIONS), len(OPTIONS) + 1                      # the two rows after the options, from 0


def drawn(options=OPTIONS, comment=False, **how):
    return box(QUESTION, list(options), context=CONTEXT, comment=comment, **how)


def asked(options=OPTIONS, **more):
    return dataclasses.replace(ASKED, options=options, **more)


def shape(got):
    return [row.number for row in got.rows], got.highlighted(), got.window, got.at, got.comment, got.freeform


# The window's own line: how many rows the list has, and which of them the pointer is on.

def test_the_windows_line_is_read_for_the_pointers_row_too():
    assert shape(read_box(drawn())) == ([1], 1, 6, 1, None, False)   # option 1 alone, cut; neither later row shown
    assert shape(read_box(drawn(selected=1))) == ([2, 3], 2, 6, 2, None, False)
    assert shape(read_box(drawn(selected=3))) == ([4], 4, 6, 4, None, False)
    assert read_box(box(QUESTION, [("Yes", None), ("No", None)])).at is None        # every row shown: no such line


def test_a_window_that_hides_the_comments_row_is_the_calls_box_with_that_rows_state_unseen():
    for selected in (0, 1, 3):
        assert fits(read_box(drawn(selected=selected)), ASKED) == UNSEEN
    # Only by that count: the call's options, the comment's row, and the typed row as the call gives it.
    got = read_box(drawn())
    assert fits(got, asked(freeform=False)) == "options"             # one row more than that
    assert fits(got, asked(OPTIONS[:3])) == "options"
    assert fits(got, asked((*OPTIONS, ("Fifth", None), ("Sixth", None)))) == "options"
    # A call of one option more, with no comment's row, has as many rows: the count alone cannot tell the two,
    # and the look at the list's last rows does (`executors.native._peek`).
    assert fits(got, asked((*OPTIONS, ("Fifth", None)))) is None
    assert fits(got, asked((("SQLite", "Another."), *OPTIONS[1:]))) == "options"     # and everything shown the call's
    assert fits(got, asked(question="Which engine?")) == "question"
    bare = read_box(drawn(freeform=False))
    assert bare.window == 5 and fits(bare, asked(freeform=False)) == UNSEEN
    assert fits(read_box(drawn(comment=None)), ASKED) is None        # a box with no such row: five rows, the call's


def test_the_pointer_on_the_lists_last_row_shows_the_comments_row_over_it():
    got = read_box(drawn(selected=TYPED))
    assert shape(got) == ([None, None], None, 6, 6, False, True)     # the comment's row and the typed row, no option
    assert fits(got, ASKED) is None and on_freeform(got) and on_last(got, ASKED) and not on_comment(got)
    ticked = read_box(drawn(selected=TYPED, comment=True))
    assert ticked.comment is True and fits(ticked, ASKED) == "comment" and on_last(ticked, ASKED)
    assert fits(got, asked(OPTIONS[:3])) == "options" and fits(got, asked(question="Which engine?")) == "question"
    assert fits(got, asked(freeform=False)) == "options"             # a typed row that the call does not give


def test_the_pointer_on_the_comments_row_is_told():
    got = read_box(drawn(selected=COMMENT))
    assert shape(got) == ([None, None], None, 6, 5, False, True)
    assert fits(got, ASKED) is None and on_comment(got) and not on_freeform(got) and not on_last(got, ASKED)
    closed = read_box(drawn(selected=COMMENT, freeform=False))       # no typed row: the comment's is the last
    assert shape(closed) == ([None], None, 5, 5, False, False)
    assert fits(closed, asked(freeform=False)) is None and on_comment(closed) and on_last(closed, asked(freeform=False))
    assert not on_last(closed, ASKED) and not on_comment(read_box(drawn()))


def test_the_windows_line_must_name_the_row_that_shows_the_pointer():
    def moved(lines, old, new):
        assert sum(old in line for line in lines) == 1
        return [line.replace(old, new) for line in lines]
    last = drawn(selected=TYPED)
    assert fits(read_box(moved(last, "(6/6)", "(5/6)")), ASKED) == "options"       # the typed row is the sixth
    assert fits(read_box(moved(last, "(6/6)", "(6/7)")), ASKED) == "options"
    on_row = drawn(selected=COMMENT)
    assert fits(read_box(moved(on_row, "(5/6)", "(6/6)")), ASKED) == "options"
    assert fits(read_box(moved(on_row, "(5/6)", "(4/6)")), ASKED) == "options"
    option = drawn(selected=1)
    assert fits(read_box(option), ASKED) == UNSEEN
    assert fits(read_box(moved(option, "(2/6)", "(3/6)")), ASKED) == "options"     # the pointer is seen on option 2
    assert fits(read_box(moved(option, "(2/6)", "(0/6)")), ASKED) == "options"


def test_a_list_with_one_row_of_room_shows_the_last_row_alone_and_the_comments_state_is_unseen_still():
    got = read_box(drawn(selected=TYPED, max_rows=3))                # the filter, one row and the window's line
    assert shape(got) == ([None], None, 6, 6, None, True)
    assert fits(got, ASKED) == UNSEEN and on_freeform(got) and on_last(got, ASKED)
    assert fits(got, asked(freeform=False)) == "options"


def test_a_window_with_no_option_is_the_calls_only_by_its_last_rows():
    lines = drawn(selected=TYPED)
    # No row at all under the filter, and a list that shows every row but no option: neither is a window's end.
    at = next(index for index, line in enumerate(lines) if "Add extra context" in line)
    assert read_box(lines) is not None
    none = read_box([*lines[:at], *lines[at + 2:]])                  # the window's line alone
    assert none is not None and none.rows == () and fits(none, ASKED) == "options"
    whole = [line for line in lines if "(6/6)" not in line]
    assert read_box(whole).window is None and fits(read_box(whole), ASKED) == "options"


def test_a_window_that_shows_the_typed_row_and_no_option_of_a_box_with_no_comments_row_is_the_calls():
    got = read_box(drawn(comment=None, selected=4))                  # CC-183 left this refused
    assert shape(got) == ([None], None, 5, 5, None, True)
    assert fits(got, ASKED) is None and on_freeform(got) and on_last(got, ASKED)


def test_the_typed_row_of_a_box_with_a_comments_row_is_the_calls_to_say():
    got = read_box(drawn())
    assert pibox.typed_row(got, ASKED) and not pibox.typed_row(got, asked(freeform=False))


def test_the_keys_right_under_a_window_of_the_last_rows_end_it_too():
    lines = drawn(selected=TYPED, opened=24, keys=HELP_OPENED)
    at = next(index for index, line in enumerate(lines) if "(6/6)" in line)
    assert "type filter" in lines[at + 1] and f"{BAR} {ARROW}   Type something." in lines[at - 1]
    assert fits(read_box(lines), ASKED) is None and read_box(lines).comment is False


# Real screens (`fixtures/pi_comment_box.json`): a Pi 1.8.0 with pi-ask-user 0.17.2, its settings file saying
# `allowComment`, so that no call's record names the row.

REAL = json.loads((Path(__file__).parent / "fixtures" / "pi_comment_box.json").read_text())
CALLS = {name: _call("call_c", None, arguments) for name, arguments in REAL["asked"].items()}


def real(name):
    return [line.rstrip() for line in REAL["runs"][name]["screen"]]


def test_the_fixture_is_what_it_says():
    assert len(REAL["runs"]) == 34 and "allowComment true" in REAL["about"][0]
    assert all(len(run["screen"]) == run["size"][1] for run in REAL["runs"].values())
    assert not any("allowComment" in json.dumps(arguments) for arguments in REAL["asked"].values())
    assert len(CALLS["four"].options) == 4 and CALLS["four"].freeform and not CALLS["closed"].freeform


@pytest.mark.parametrize("name,call,rows,pointer,at,window,comment,says", [
    ("opens", "four", [1], 1, 1, 6, None, UNSEEN),                   # 80x24: option 1 alone, cut; six rows in all
    ("digit-1", "four", [1], 1, 1, 6, None, UNSEEN),                 # the digit 1 changes nothing
    ("up", "four", [None, None], None, 6, 6, False, None),           # Up: the last row, the comment's over it
    ("digit-2", "four", [2, 3], 2, 2, 6, None, UNSEEN),
    ("digit-4", "four", [4], 4, 4, 6, None, UNSEEN),
    ("down", "four", [None, None], None, 5, 6, False, None),         # Down from option 4: ON the comment's row
    ("down-down", "four", [None, None], None, 6, 6, False, None),
    ("down-wrap", "four", [1], 1, 1, 6, None, UNSEEN),
    ("ticked-hidden", "four", [1], 1, 1, 6, None, UNSEEN),           # ctrl+g: ticked, and nothing shows it
    ("ticked-up", "four", [None, None], None, 6, 6, True, "comment"),
    ("ticked-digit-3", "four", [2, 3], 3, 3, 6, None, UNSEEN),
    ("unticked-up", "four", [None, None], None, 6, 6, False, None),
    ("on-comment", "four", [None, None], None, 5, 6, False, None),
    ("space-ticked", "four", [None, None], None, 5, 6, True, "comment"),     # Space on the row ticks it
    ("space-unticked", "four", [None, None], None, 5, 6, False, None),
    ("enter-ticked", "four", [None, None], None, 5, 6, True, "comment"),     # and so does Enter, submitting nothing
    ("enter-unticked", "four", [None, None], None, 5, 6, False, None),
    ("cut-21", "four", [1], 1, 1, 6, None, UNSEEN),
    ("cut-21-up", "four", [None, None], None, 6, 6, False, None),
    ("cut-21-digit-2", "four", [2, 3], 2, 2, 6, None, UNSEEN),
    ("open", "four", [1], 1, 1, 6, None, UNSEEN),                    # the context opened: less room, the same
    ("open-up", "four", [None, None], None, 6, 6, False, None),
    ("open-digit-3", "four", [3], 3, 3, 6, None, UNSEEN),
    ("wide", "four", [1, 2, 3, 4, None, None], 1, None, None, False, None),  # 160 columns: every row
    ("comment-editor-escaped", "four", [2, 3], 2, 2, 6, None, UNSEEN),
    ("closed", "closed", [1], 1, 1, 5, None, UNSEEN),                # allowFreeform false: five rows
    ("closed-up", "closed", [None], None, 5, 5, False, None),        # and the comment's row is the last
    ("plain", "plain", [1, 2, None, None], 1, None, None, False, None),
])
def test_a_real_box_with_a_comments_row_is_read_and_is_its_calls(name, call, rows, pointer, at, window, comment,
                                                                  says):
    got = read_box(real(name))
    assert shape(got)[:5] == (rows, pointer, window, at, comment)
    assert fits(got, CALLS[call]) == says
    assert fits(got, CALLS["plain" if call != "plain" else "four"]) in ("question", "options")


def test_the_real_rows_say_where_the_pointer_is():
    four, closed = CALLS["four"], CALLS["closed"]
    assert on_last(read_box(real("up")), four) and on_freeform(read_box(real("up")))
    assert on_comment(read_box(real("down"))) and not on_last(read_box(real("down")), four)
    assert on_last(read_box(real("ticked-up")), four)                # ticked: the pointer is told all the same
    assert on_comment(read_box(real("closed-up"))) and on_last(read_box(real("closed-up")), closed)
    assert not on_last(read_box(real("opens")), four) and not on_comment(read_box(real("opens")))
    assert on_last(read_box(real("open-up")), four) and on_last(read_box(real("cut-21-up")), four)


def test_a_real_list_with_one_row_of_room_shows_neither_its_windows_line_nor_the_comments_row():
    one, up = read_box(real("open-9")), read_box(real("open-9-up"))  # 80x9, the context open
    assert shape(one)[:4] == ([1], 1, None, None) and shape(up)[:4] == ([None], None, None, None)
    for got in (one, up):
        assert fits(dataclasses.replace(got, prompt=got.prompt[1:]), CALLS["four"]) == "options"


def test_the_real_comments_editor_is_no_box_and_no_editor_of_a_typed_answer():
    lines = real("comment-editor")                                   # Enter on option 2 with the comment on
    assert any("Selected option:" in line for line in lines) and any("enter submit/skip" in line for line in lines)
    assert read_box(lines) is None and pibox.read_editor(lines) is None


@pytest.mark.parametrize("name,rows,at,comment,says", [
    ("page", [1], 1, None, UNSEEN), ("page-up", [None, None], 6, False, None),
    ("page-digit-3", [2, 3], 3, None, UNSEEN)])
def test_a_real_page_of_a_batch_has_the_same_row(name, rows, at, comment, says):
    batch = read_batch(real(name))
    question, context, options = CALLS["pages"].batch[0]
    assert batch.page == 0 and shape(batch.box)[:5] == (rows, batch.box.highlighted(), 6, at, comment)
    assert fits(batch.box, Asked("call_c", None, question, context, options)) == says


def test_the_drawing_of_a_box_with_a_comments_row_reads_as_the_real_one_does():
    keys = ("type filter \u2022 ctrl+g toggle context \u2022 ctrl+e expand context \u2022 backspace/shift+backspace "
            "erase \u2022 \u2191\u2193 navigate \u2022 enter select \u2022 esc clear/cancel \u2022 ctrl+c cancel")
    call = CALLS["four"]

    def listed(got):
        return dataclasses.replace(got, prompt="")                   # but for the count of the context's lines

    for name, selected, comment in (("opens", 0, False), ("up", 5, False), ("digit-2", 1, False), ("digit-4", 3, False),
                                    ("down", 4, False), ("ticked-up", 5, True), ("space-ticked", 4, True)):
        lines = box(call.question, list(call.options), context=call.context, keys=keys, selected=selected,
                    comment=comment)
        seen = real(name)
        top = next(index for index, line in enumerate(seen) if line.startswith("\u256d"))
        whole = seen[top:top + len(lines)]
        assert listed(read_box(lines)) == listed(read_box(seen)), name
        assert lines[5:len(whole) - 1] == whole[5:-1], name          # line for line under the context's line
