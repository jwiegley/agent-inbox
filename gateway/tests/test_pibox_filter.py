"""pi-ask-user's box with text in its filter (the contracts' C8.15; CC-190): a filter that matches no option
empties the list, which then says so; a digit greater than the options shown lands there as text; a wide box's
list may be narrower than the comment's row, which then wraps; and a title with a character two cells wide moves
the line down the middle in its line's text. By the drawing of the box (`tests.piboxes`) and by real screens of
a Pi 1.10.0 with pi-ask-user 0.17.2 under the scripted provider (`fixtures/pi_filter_box.json`, made by
`fixtures/record_pi_tall_box.py filter`). Every word of every question is made up."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.executors import native, pibox
from agent_inbox.executors.pibox import UNSEEN, fits, on_comment, on_freeform, read_batch, read_box
from agent_inbox.readers.pinative import Asked, _call
from tests.piboxes import ARROW, BAR, HELP_OPENED, batch_page, box, matching, screen

QUESTION = "Which store shall the index use?"
OPTIONS = (("SQLite", "One file."), ("Postgres", None), ("Neither", "Keep the flat files."))
ASKED = Asked("call_1", None, QUESTION, None, OPTIONS)
NARROW, WRAPS, WIDE = 80, 96, 108            # the list has the box's width; a wide box whose list wraps the
#                                              comment's row; a wide box whose list holds it on one line


def shape(got):
    return (got.query, [row.number for row in got.rows], [row.selected for row in got.rows], got.comment,
            got.freeform, got.window, got.unmatched)


def emptied(width=NARROW, **how):
    """The box of QUESTION with `zz` in its filter, which matches none of its options."""
    assert matching(OPTIONS, "zz") == []
    return box(QUESTION, [], query="zz", width=width, **how)


# A filter that matches no option: read as that box, with its text and no option.

@pytest.mark.parametrize("width", [NARROW, WRAPS, WIDE, 160])
@pytest.mark.parametrize("comment", [None, False, True])
@pytest.mark.parametrize("freeform", [True, False])
def test_a_list_emptied_by_its_filter_is_read_with_the_filters_text_and_no_option(width, comment, freeform):
    got = read_box(screen(emptied(width, comment=comment, freeform=freeform)))
    rows = (comment is not None) + freeform                          # the rows after the options, and no other
    assert shape(got) == ("zz", [None] * rows, [True, False][:rows], comment, freeform, None, True)
    assert got.highlighted() is None and fits(got, ASKED) == "filter"
    # The pointer stands on the first of those rows: the comment's where the box has one, and else the typed one.
    assert on_comment(got) == (comment is not None) and on_freeform(got) == (comment is None and freeform)


def test_the_line_that_says_so_is_the_lists_first_and_no_option_stands_under_it():
    lines = emptied(comment=False)
    at = next(index for index, line in enumerate(lines) if "No matching options" in line)
    assert read_box(screen(lines)).unmatched
    row = f"{BAR} {ARROW} 1. SQLite".ljust(len(lines[at]) - 2) + f" {BAR}"
    assert read_box(screen([*lines[:at + 1], row, *lines[at + 1:]])) is None         # an option under that line
    whole = box(QUESTION, list(OPTIONS))
    under = next(index for index, line in enumerate(whole) if "1. SQLite" in line)
    assert read_box(screen([*whole[:under + 1], lines[at], *whole[under + 1:]])) is None   # the line under a row
    # And a list that shows options is one whose filter matched them: not emptied, and told as a filter all the same.
    some = read_box(screen(box(QUESTION, matching(OPTIONS, "po"), query="po")))
    assert shape(some)[:2] == ("po", [1, None]) and not some.unmatched and fits(some, ASKED) == "filter"


def test_an_emptied_list_is_a_filter_whatever_else_the_box_is():
    got = read_box(screen(emptied(comment=True)))
    assert fits(got, ASKED) == "filter"                              # before its comment, which is turned on
    assert fits(got, dataclasses.replace(ASKED, question="Which engine?")) == "filter"   # and before its question
    # A list that says so under a filter whose line shows nothing: the text cannot be seen, and it is one still.
    blank = [line.replace("Filter: zz", "Filter:   ") for line in emptied()]
    assert read_box(screen(blank)).unmatched and fits(read_box(screen(blank)), ASKED) == "filter"
    # And under a filter that holds the very words that an empty one shows: the line cannot tell the two, and the
    # list does.
    hint = read_box(screen(box(QUESTION, [], query=pibox.NO_FILTER)))
    assert (hint.query, hint.unmatched) == ("", True) and fits(hint, ASKED) == "filter"
    assert fits(dataclasses.replace(hint, unmatched=False), ASKED) == "options"


def test_an_emptied_list_is_read_cut_off_wherever_its_frame_is_under_that_line():
    lines = emptied(comment=False)
    at = next(index for index, line in enumerate(lines) if "No matching options" in line)
    foot = ["", " ctx 12%  model m"]
    for end in range(at + 1, len(lines)):                            # every cut under the line, row by row
        got = read_box([*lines[:end], *foot])
        assert got is not None and got.unmatched and got.query == "zz" and fits(got, ASKED) == "filter", end
    assert read_box([*lines[:at + 1], *foot]).rows == ()             # cut right under it: no row was seen
    assert read_box([*lines[:at], *foot]) is None                    # cut over it: the list was not seen at all
    # A list that shows options is still read only where it was seen to end.
    some = box(QUESTION, matching(OPTIONS, "po"), query="po")
    assert read_box(some) is not None and read_box([*some[:-4], *foot]) is None


def test_an_emptied_list_in_the_height_limited_layout_ends_at_its_keys():
    lines = emptied(comment=False, context="Point one. " * 60, opened=24, keys=HELP_OPENED)
    at = next(index for index, line in enumerate(lines) if "Type something." in line)
    assert "type filter" in lines[at + 1]                            # the keys right under the list's last row
    assert shape(read_box(screen(lines))) == ("zz", [None, None], [True, False], False, True, None, True)


def test_a_batchs_page_with_an_emptied_list_is_read_as_that_page():
    questions = [(QUESTION, []), ("Which size?", [("Small", None), ("Large", None)])]
    for width in (NARROW, WRAPS, WIDE):
        batch = read_batch(screen(batch_page(questions, (False, False), 0, width=width, query="zz", comment=False)))
        assert batch.page == 0 and batch.editor is None
        assert shape(batch.box) == ("zz", [None, None], [True, False], False, True, None, True)
        assert fits(batch.box, ASKED) == "filter"


# A filter's line that shows nothing: white space was typed, which matches every option.

def test_a_filter_that_holds_white_space_alone_is_a_filter_in_use():
    lines = [line.replace("Filter: type to filter", "Filter:               ") for line in box(QUESTION, list(OPTIONS))]
    got = read_box(screen(lines))
    assert got.query == " " and [row.number for row in got.rows] == [1, 2, 3, None] and not got.unmatched
    assert fits(got, ASKED) == "filter"
    assert read_box(screen(box(QUESTION, list(OPTIONS)))).query == ""             # the line that says none was typed
    wide = [line.replace("Filter: type to filter", "Filter:               ")
            for line in box(QUESTION, list(OPTIONS), width=WIDE)]
    assert read_box(screen(wide)).query == " " and fits(read_box(screen(wide)), ASKED) == "filter"


# The comment's row in a list that is narrower than it: a wide box in a pane of 88 to 104 columns.

@pytest.mark.parametrize("width", [88, 92, WRAPS, 100, 104])
def test_a_comments_row_that_wraps_is_read_as_the_row_it_is(width):
    lines = box(QUESTION, list(OPTIONS), width=width, comment=False)
    assert sum("Add extra context after" in line for line in lines) == 1 and any(
        line.startswith(f"{BAR}     selection ") for line in lines)                  # on two lines
    got = read_box(screen(lines))
    assert shape(got) == ("", [1, 2, 3, None, None], [True, False, False, False, False], False, True, None, False)
    assert fits(got, ASKED) is None
    ticked = read_box(screen(box(QUESTION, list(OPTIONS), width=width, comment=True)))
    assert ticked.comment is True and fits(ticked, ASKED) == "comment"
    on_row = read_box(screen(box(QUESTION, list(OPTIONS), width=width, comment=False, selected=3)))
    assert on_comment(on_row) and fits(on_row, ASKED) is None
    closed = read_box(screen(box(QUESTION, list(OPTIONS), width=width, comment=False, freeform=False, selected=3)))
    assert on_comment(closed) and [row.number for row in closed.rows] == [1, 2, 3, None]


def test_a_comments_row_is_one_only_once_its_label_is_whole():
    lines = box(QUESTION, list(OPTIONS), width=WRAPS, comment=False)
    first = next(index for index, line in enumerate(lines) if "Add extra context after" in line)
    assert "selection" in lines[first + 1] and read_box(screen(lines)) is not None

    def with_line(at, old, new):
        assert old in lines[at]
        return [*lines[:at], lines[at].replace(old, new.ljust(len(old))), *lines[at + 1:]]
    assert read_box(screen([*lines[:first + 1], *lines[first + 2:]])) is None        # the later line missing
    assert read_box(screen(with_line(first + 1, "selection", "selecting"))) is None   # other words
    assert read_box(screen(with_line(first + 1, "    selection", f"{ARROW}   selection"))) is None  # a row of its own
    assert read_box(screen(with_line(first, "context after", "contexts"))) is None
    # On one line the label is whole or the row is none, as before.
    one = box(QUESTION, list(OPTIONS), comment=False)
    at = next(index for index, line in enumerate(one) if "Add extra context" in line)
    assert read_box(screen(one)).comment is False
    assert read_box(screen([*one[:at], one[at].replace("after selection", "after          "), *one[at + 1:]])) is None
    assert read_box(screen([*one[:at], one[at].replace("selection   ", "selection, x"), *one[at + 1:]])) is None


def test_a_window_that_brings_a_wrapped_comments_row_in_is_read():
    long = tuple((f"{title} store, which is the one that the made-up notes of the fixture speak for", None)
                 for title in ("The scratch", "The archive", "Both", "Neither"))   # three lines each, in that list
    asked = dataclasses.replace(ASKED, options=long)
    opens = read_box(screen(box(QUESTION, list(long), width=WRAPS, comment=False)))
    assert opens.window == 6 and opens.comment is None and fits(opens, asked) == UNSEEN
    moved = read_box(screen(box(QUESTION, list(long), width=WRAPS, comment=False, selected=2)))
    assert [row.number for row in moved.rows] == [3, 4, None, None] and moved.highlighted() == 3
    assert (moved.window, moved.at, moved.comment) == (6, 3, False) and fits(moved, asked) is None


# Real screens (`fixtures/pi_filter_box.json`).

REAL = json.loads((Path(__file__).parent / "fixtures" / "pi_filter_box.json").read_text())
CALLS = {name: _call("call_f", None, arguments) for name, arguments in REAL["asked"].items()}
UNMATCHED = "none-of-these-made-up-options-zzqx"                    # what the recorder typed: 34 characters
SHORT = UNMATCHED[:29]                                               # what a list of 37 columns shows of them


def real(name):
    return [line.rstrip() for line in REAL["runs"][name]["screen"]]


def page_of(index):
    question, context, options = CALLS["listed"].batch[index]
    return Asked("call_f", None, question, context, options)


def test_the_fixture_is_what_it_says():
    assert len(REAL["runs"]) == 35 and "CC-190" in REAL["about"][0] and "pi-ask-user 0.17.2" in REAL["about"][1]
    assert all(len(run["screen"]) == run["size"][1] for run in REAL["runs"].values())
    assert len(UNMATCHED) == 34 and REAL["runs"]["wide-unmatched"]["size"] == [108, 87]
    assert [len(options) for _, _, options in CALLS["listed"].batch] == [4, 3, 3]
    assert CALLS["one"].freeform and not CALLS["neither"].freeform
    assert all(ord(character) < 128 for character in json.dumps(REAL))             # stored as its escapes


@pytest.mark.parametrize("name,query,rows,pointer,comment,unmatched,says", [
    ("wide", "", [1, 2, 3, None, None], 1, False, False, None),      # 108x87: the list at the left of a line
    ("wide-unmatched", UNMATCHED, [None, None], None, False, True, "filter"),      # what John's question showed
    ("wide-cleared", "", [1, 2, 3, None, None], 1, False, False, None),
    ("wide-digit-4", "4", [None, None], None, False, True, "filter"),  # a digit greater than the options shown
    ("wide-digit-erased", "", [1, 2, 3, None, None], 1, False, False, None),         # one Backspace: as it was
    ("wide-some", "ar", [1, 2, None, None], 1, False, False, "filter"),             # two options, numbered anew
    ("wide-space", " ", [1, 2, 3, None, None], 1, False, False, "filter"),          # a space: the line shows none
    ("wrapped", "", [1, 2, 3, None, None], 1, False, False, None),   # 96x30: the comment's row on two lines
    ("wrapped-unmatched", SHORT, [None, None], None, False, True, "filter"),
    ("wrapped-digit-4", "4", [None, None], None, False, True, "filter"),
    ("wrapped-on-comment", "", [1, 2, 3, None, None], None, False, False, None),
    ("wrapped-ticked", "", [1, 2, 3, None, None], None, True, False, "comment"),
    ("narrow", "", [1, 2, 3, None, None], 1, False, False, None),    # 80x24: the list has the box's width
    ("narrow-unmatched", UNMATCHED, [None, None], None, False, True, "filter"),
    ("narrow-unmatched-16", UNMATCHED, [None, None], None, False, True, "filter"),  # no bottom line
    ("narrow-unmatched-14", UNMATCHED, [None, None], None, False, True, "filter"),  # cut off under its list's end
    ("narrow-unmatched-12", UNMATCHED, [None, None], None, False, True, "filter"),  # cut off at its last row
    ("narrow-unmatched-10", UNMATCHED, [], None, None, True, "filter"),              # cut off right under the line
    ("narrow-digit-4", "4", [None, None], None, False, True, "filter"),
])
def test_a_real_box_with_text_in_its_filter_is_read_and_is_told_as_a_filter(name, query, rows, pointer, comment,
                                                                             unmatched, says):
    got = read_box(real(name))
    assert (got.query, [row.number for row in got.rows], got.highlighted(), got.comment, got.unmatched) == (
        query, rows, pointer, comment, unmatched)
    assert fits(got, CALLS["one"]) == says and got.window is None
    assert native._filter_of([f"0 0 %7", *REAL["runs"][name]["screen"]]) == query    # as a look gives the screen


def test_the_real_frames_are_cut_where_their_names_say():
    def bottom(name):
        return any(line.startswith(pibox.BOTTOM) and line.endswith(pibox.BOTTOM_END) for line in real(name))
    assert bottom("narrow-unmatched") and not any(bottom(f"narrow-unmatched-{rows}") for rows in (16, 14, 12, 10, 9))
    assert "type filter" in real("narrow-unmatched-14")[-2]          # the first line of its keys over Pi's foot
    assert "Type something." in real("narrow-unmatched-12")[-2]      # the list's last row over Pi's foot
    assert "No matching options" in real("narrow-unmatched-10")[-2]
    # At 9 rows the filter's line is the frame's last, and nothing says what its list shows: not read.
    assert real("narrow-unmatched-9")[-2].startswith(f"{BAR} Filter: {UNMATCHED}")
    assert read_box(real("narrow-unmatched-9")) is None


def test_a_real_emptied_list_stands_with_the_pointer_on_the_comments_row():
    for name in ("wide-unmatched", "wrapped-unmatched", "narrow-unmatched", "wide-digit-4"):
        got = read_box(real(name))
        assert on_comment(got) and not on_freeform(got) and got.freeform
    assert any(f"{ARROW}   [ ] Add extra context after" in line for line in real("wrapped-unmatched"))


@pytest.mark.parametrize("name", ["neither-unmatched", "neither-unmatched-wide"])
def test_a_real_box_with_neither_row_shows_nothing_under_the_line(name):
    got = read_box(real(name))
    assert shape(got) == (UNMATCHED, [], [], None, False, None, True) and fits(got, CALLS["neither"]) == "filter"
    assert fits(read_box(real("neither")), CALLS["neither"]) is None


@pytest.mark.parametrize("name,page,query,rows,pointer,window,at,comment,unmatched,says", [
    ("page", 0, "", [1, 2, 3], 1, 6, 1, None, False, UNSEEN),         # 96x30: a window, the comment's row out of it
    ("page-digit-3", 0, "", [3, 4, None, None], 3, 6, 3, False, False, None),       # the row comes in, wrapped
    ("page-up", 0, "", [3, 4, None, None], None, 6, 6, False, False, None),
    ("page-unmatched", 0, SHORT, [None, None], None, None, None, False, True, "filter"),
    ("page-108", 0, "", [1, 2, 3], 1, 6, 1, None, False, UNSEEN),
    ("page-2", 1, "", [1, 2, 3, None], 1, 5, 1, False, False, None),
    ("page-2-digit-4", 1, "4", [None, None], None, None, None, False, True, "filter"),   # 4 where three stand
    ("page-2-digit-erased", 1, "", [1, 2, 3, None], 1, 5, 1, False, False, None),
])
def test_a_real_page_of_a_batch_is_read_the_same(name, page, query, rows, pointer, window, at, comment, unmatched,
                                                 says):
    batch = read_batch(real(name))
    got = batch.box
    assert batch.page == page and batch.editor is None and read_box(real(name)) is None
    assert (got.query, [row.number for row in got.rows], got.highlighted(), got.window, got.at, got.comment,
            got.unmatched) == (query, rows, pointer, window, at, comment, unmatched)
    assert fits(got, page_of(page)) == says
    assert native._filter_of([f"0 0 %7", *REAL["runs"][name]["screen"]]) == query    # a page's filter, whichever


# A title with a character two cells wide, in a wide box.

@pytest.mark.parametrize("name,pointer", [("cells", 1), ("cells-digit-3", 3), ("cells-digit-4", 4),
                                          ("cells-narrow", 4)])
def test_a_real_wide_box_whose_titles_hold_characters_of_two_cells_is_read(name, pointer):
    got = read_box(real(name))
    assert [row.number for row in got.rows] == [1, 2, 3, 4, None] and got.highlighted() == pointer
    assert fits(got, CALLS["cells"]) is None
    titles = [title for title, _ in CALLS["cells"].options]
    assert [row.text for row in got.rows[:4]] == [pibox.squeezed(title) for title in titles]


def test_the_line_down_the_middle_is_found_by_cells():
    rocket, both = "\U0001F680", "\u4e24\u4e2a"
    assert (pibox._cells("abc"), pibox._cells(rocket), pibox._cells(both), pibox._cells("e\u0301")) == (3, 2, 4, 1)
    assert pibox._place("abcdef", 3) == 3 and pibox._place(f"a{rocket}cdef", 3) == 2
    assert pibox._place(f"a{rocket}cdef", 2) is None                 # the rocket lies across that cell
    assert pibox._place("abc", 3) is None and pibox._place("abc", 7) is None        # the line is shorter
    assert pibox._place("e\u0301x", 1) == 2                          # a mark that combines takes no cell
    lines = real("cells-digit-3")
    bars = {line.index(f" {BAR} ", 2) for line in lines if line.startswith(f"{BAR} ") and f" {BAR} " in line[2:]}
    assert len(bars) == 3                                            # three places in the text, and one cell
    (row,) = [line for line in lines if "3. Both stores" in line]
    (plain,) = [line for line in lines if "2. The archive store" in line]
    assert rocket in row and row.index(f" {BAR} ", 2) == plain.index(f" {BAR} ", 2) - 1
    assert pibox._cells(row[:row.index(f" {BAR} ", 2)]) == pibox._cells(plain[:plain.index(f" {BAR} ", 2)]) == 44


# The dashes of U+2010 to U+2015 (`fixtures/pi_dash_box.json`): some are of the East Asian width class A,
# ambiguous, and a terminal draws each of them ONE cell wide, as pi-tui counts them. An agent's options often
# hold one, and the typed answer's row always does. Counted as two, every such row of a wide box would be unread.

DASHES = json.loads((Path(__file__).parent / "fixtures" / "pi_dash_box.json").read_text())
DASHED = _call("call_d", None, DASHES["asked"]["dashes"])


@pytest.mark.parametrize("character,cells", [
    ("\u2010", 1), ("\u2013", 1), ("\u2014", 1), ("\u2015", 1),     # class A, ambiguous: hyphen, en and em dash, bar
    ("\u2011", 1), ("\u2012", 1), ("\u2192", 1), ("\u2502", 1), ("\u2022", 1), ("\u2713", 1),   # N and A: the box's own
    ("a", 1), ("\uff71", 1),                                         # Na, and H: a halfwidth katakana
    ("\u4e24", 2), ("\U0001F680", 2), ("\uff21", 2), ("\u3000", 2),  # W and F: CJK, an emoji, fullwidth A, its space
    ("\u0301", 0), ("\ufe0f", 0),                                    # a mark that combines, a variation selector
])
def test_a_character_takes_two_cells_only_where_its_width_is_wide_or_full(character, cells):
    assert pibox._wide(character) == cells


def test_the_fixture_of_dashes_is_what_it_says():
    titles = [title for title, _ in DASHED.options]
    assert len(DASHES["runs"]) == 6 and len(titles) == 6 and titles[0][4] == "\u2014" and len(titles[0]) == 20
    assert [next(character for character in title if ord(character) > 127) for title in titles] == [
        "\u2014", "\u2013", "\u2010", "\u2011", "\u2012", "\u2015"]
    assert all(ord(character) < 128 for character in json.dumps(DASHES))


@pytest.mark.parametrize("name,pointer,wide", [("dashes", 1, True), ("dashes-digit-2", 2, True),
                                               ("dashes-digit-6", 6, True), ("dashes-96", 6, True),
                                               ("dashes-160", 6, True), ("dashes-narrow", 6, False)])
def test_a_real_box_whose_titles_hold_dashes_is_read_and_its_middle_line_stands_at_one_place(name, pointer, wide):
    lines = [line.rstrip() for line in DASHES["runs"][name]["screen"]]
    got = read_box(lines)
    assert [row.number for row in got.rows] == [1, 2, 3, 4, 5, 6, None] and got.highlighted() == pointer
    assert fits(got, DASHED) is None
    assert all(row.text.startswith(pibox.squeezed(title)) for row, (title, _) in zip(got.rows, DASHED.options))
    # A dash is one character of the capture and one cell: the line down the middle is at one place in the text
    # of every row, and the count of cells says the same as the count of characters.
    rows = [line for line in lines if line.startswith(BAR) and any(f". {title}" in line for title, _ in DASHED.options)]
    assert len(rows) == 6
    bars = {line.index(f" {BAR} ", 2) for line in rows if f" {BAR} " in line[2:]}
    assert len(bars) == wide and all(pibox._cells(line) == len(line) for line in rows)
