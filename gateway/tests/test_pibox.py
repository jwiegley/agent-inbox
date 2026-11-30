"""What the gateway reads of pi-ask-user's box on a session's screen before it sends a key (the contracts' C8.15):
the frame, the filter, the rows and the pointer, and whether the box is the box of the call it means to answer."""
import dataclasses

import pytest

from agent_inbox.executors.pibox import Box, Row, fits, read_box, squeezed
from agent_inbox.readers.pinative import Asked
from tests.piboxes import ARROW, BAR, box, screen

OPTIONS = (("SQLite", "One file."), ("Postgres", None), ("Neither", "Keep the flat files for now."))
ASKED = Asked("call_1", None, "Which store shall the index use?", "Two would do.", OPTIONS)
QUESTION = ASKED.question


def shown(**how):
    return read_box(screen(box(QUESTION, list(OPTIONS), **how)))


# The box as it is read.

def test_a_narrow_box_is_read_with_its_rows_their_descriptions_and_the_pointer():
    got = shown()
    assert got == Box(squeezed(QUESTION), "", (
        Row(1, "SQLiteOnefile.", True), Row(2, "Postgres", False), Row(3, "NeitherKeeptheflatfilesfornow.", False),
        Row(None, "", False)), None, True, None)
    assert got.highlighted() == 1 and fits(got, ASKED) is None
    assert shown(selected=2).highlighted() == 3 and shown(selected=3).highlighted() is None  # the typed answer's row


def test_a_wide_box_is_read_by_its_left_column_alone():
    got = shown(width=120, selected=1)
    assert [row.text for row in got.rows] == ["SQLite", "Postgres", "Neither", ""] and got.highlighted() == 2
    assert fits(got, ASKED) is None
    # The description at the right, with an arrow and a bar of its own, is no row of the list.
    tricky = (("SQLite", f"{ARROW} 2. Postgres {BAR} or not"), ("Postgres", None))
    asked = dataclasses.replace(ASKED, options=tricky)
    got = read_box(screen(box(QUESTION, list(tricky), width=120)))
    assert [row.number for row in got.rows] == [1, 2, None] and fits(got, asked) is None


def test_a_question_and_a_title_that_wrap_are_read_as_their_words():
    question = "Which of the two stores, which differ in nearly every way that matters here, shall the index use?"
    long_title = "Keep everything exactly as it is and decide after the release has gone out to everyone"
    options = ((long_title, "Nothing changes."), ("Postgres", None))
    asked = Asked("c", None, question, None, options)
    for width in (60, 80, 120, 160):
        got = read_box(screen(box(question, list(options), width=width, selected=1)))
        assert fits(got, asked) is None and got.highlighted() == 2, width
    spaced = dataclasses.replace(asked, question="Which  of the\ttwo stores,\nwhich differ")
    assert fits(got, spaced) is None                                 # white space is no part of the comparison


def test_a_context_folded_away_or_shown_stands_after_the_question():
    folded = shown(context="One. " * 60)
    assert folded.prompt.startswith(squeezed(QUESTION) + "Context(") and fits(folded, ASKED) is None
    assert fits(shown(context="Two would do."), ASKED) is None


def test_the_comment_row_and_the_typed_answers_row_are_no_options():
    got = shown(comment=False)
    assert got.comment is False and got.freeform is True and [row.number for row in got.rows] == [1, 2, 3, None, None]
    assert fits(got, ASKED) is None
    assert fits(shown(comment=True), ASKED) == "comment"             # Enter would open the comment's editor
    bare = shown(freeform=False)
    assert bare.freeform is False and fits(bare, ASKED) is None
    assert shown(comment=False, selected=3).highlighted() is None    # the pointer on the comment's row


def test_a_list_that_shows_a_window_of_its_rows_is_read_by_those_it_shows():
    many = tuple((f"Option {n}", f"What option {n} would do.") for n in range(1, 9))
    asked = dataclasses.replace(ASKED, options=many)
    got = read_box(screen(box(QUESTION, list(many), selected=4)))
    assert got.window == 9 and got.highlighted() == 5 and len(got.rows) < 9
    assert fits(got, asked) is None
    assert fits(got, dataclasses.replace(asked, options=many[:7])) == "options"       # another count of rows
    assert fits(got, dataclasses.replace(asked, options=(*many[:4], ("Other", None), *many[5:]))) == "options"


@pytest.mark.parametrize("lines", [
    [], ["> hello"], box(QUESTION, list(OPTIONS), indent="  "),               # an overlay's box stands in
    box(QUESTION, list(OPTIONS), title="ask_user 1/3"),                        # a batch's page
    box(QUESTION, list(OPTIONS))[:-1],                                         # it runs off the screen
    ["> " + box(QUESTION, list(OPTIONS))[0], *box(QUESTION, list(OPTIONS))[1:]],   # a frame not at the line's beginning
    [line for line in box(QUESTION, list(OPTIONS)) if "Filter:" not in line],  # no single-select list
    box(QUESTION, [], query="zz"),                                             # no matching options
    [line.replace(f"{BAR} {ARROW} 1.", f"{BAR} *  1.") for line in box(QUESTION, list(OPTIONS))],
    [line[:-1] + "x" if "Postgres" in line else line for line in box(QUESTION, list(OPTIONS))],
])
def test_what_is_no_whole_single_select_box_at_the_lines_beginning_is_not_read(lines):
    assert read_box(screen(lines)) is None


def test_a_box_with_no_bottom_line_is_not_read_whatever_follows_it():
    lines = box(QUESTION, list(OPTIONS))
    assert read_box(lines[:-1]) is None and read_box(lines[:-3]) is None and read_box(lines) is not None


def test_the_last_box_on_the_screen_is_the_one_read_and_what_pi_draws_about_it_is_nothing():
    old = box("An older question?", [("Yes", None)])
    got = read_box([*old, "", *box(QUESTION, list(OPTIONS)), "", " ctx 12%"])
    assert fits(got, ASKED) is None
    assert read_box(box(QUESTION, list(OPTIONS))) == got


# Whether it is the call's box.

def test_another_question_or_other_options_are_not_the_calls_box():
    got = shown()
    assert fits(got, dataclasses.replace(ASKED, question="Which engine?")) == "question"
    assert fits(got, dataclasses.replace(ASKED, question=None)) == "question"
    assert fits(got, dataclasses.replace(ASKED, question="Which")) is None           # its opening words
    assert fits(got, dataclasses.replace(ASKED, options=OPTIONS[:2])) == "options"   # the box has a row more
    assert fits(got, dataclasses.replace(ASKED, options=(*OPTIONS, ("Fourth", None)))) == "options"
    assert fits(got, dataclasses.replace(ASKED, options=(OPTIONS[1], OPTIONS[0], OPTIONS[2]))) == "options"
    assert fits(got, dataclasses.replace(ASKED, options=())) == "options"
    renamed = (("SQLite", "Another description."), *OPTIONS[1:])
    assert fits(got, dataclasses.replace(ASKED, options=renamed)) == "options"


def test_a_filter_that_holds_something_makes_the_numbers_not_the_calls():
    typed = shown(query="2")
    assert typed.query == "2" and fits(typed, ASKED) == "filter"
    assert shown(width=120, query="post").query == "post"


def test_the_pointer_must_be_on_one_row():
    lines = [line.replace(f"{BAR} {ARROW} 1.", f"{BAR}   1.") for line in box(QUESTION, list(OPTIONS))]
    none = read_box(lines)
    assert none.highlighted() is None and fits(none, ASKED) == "pointer"
    two = read_box([line.replace(f"{BAR}   2.", f"{BAR} {ARROW} 2.") for line in box(QUESTION, list(OPTIONS))])
    assert two.highlighted() is None and fits(two, ASKED) == "pointer"


@pytest.mark.parametrize("title", ['Say "yes" and \'go\'', "-rf --force", "$(touch pwned) `id`; rm -rf /",
                                   "two\nlines", "back\\slash", "caf\u00e9 \u2192 \u2713", "1. One", "(2/3)"])
def test_a_title_of_any_words_is_compared_as_words_and_never_run(title):
    options = ((title, None), ("Other", None))
    asked = dataclasses.replace(ASKED, options=options)
    got = read_box(screen(box(QUESTION, list(options), selected=1)))
    assert fits(got, asked) is None and got.highlighted() == 2
