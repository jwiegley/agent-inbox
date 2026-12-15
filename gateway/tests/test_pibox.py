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
    box(QUESTION, list(OPTIONS))[:-4],                                         # cut off before its list's end
    ["> " + box(QUESTION, list(OPTIONS))[0], *box(QUESTION, list(OPTIONS))[1:]],   # a frame not at the line's beginning
    [line for line in box(QUESTION, list(OPTIONS)) if "Filter:" not in line],  # no single-select list
    [line.replace(f"{BAR} {ARROW} 1.", f"{BAR} *  1.") for line in box(QUESTION, list(OPTIONS))],
    [line[:-1] + "x" if "Postgres" in line else line for line in box(QUESTION, list(OPTIONS))],
])
def test_what_is_no_whole_single_select_box_at_the_lines_beginning_is_not_read(lines):
    assert read_box(screen(lines)) is None


def test_a_list_that_its_filter_emptied_is_read_and_is_no_box_for_a_key():
    # Till CC-190 this was not read at all, and an answer said that the question was not on the screen
    # (`tests/test_pibox_filter.py`).
    got = read_box(screen(box(QUESTION, [], query="zz")))
    assert got.query == "zz" and got.unmatched and [row.number for row in got.rows] == [None]
    assert fits(got, ASKED) == "filter"


def test_a_box_with_no_bottom_line_is_read_only_where_its_list_was_seen_to_end():
    # CC-183: Pi's full screen paints the first lines of a box taller than its room (`tests/test_pibox_tall.py`).
    lines = box(QUESTION, list(OPTIONS))
    assert "Type something." in lines[-5] and "type filter" in lines[-3]   # the list's last row, a blank, the keys
    assert read_box(lines) is not None and read_box(lines[:-1]) == read_box(lines[:-3]) == read_box(lines)
    assert read_box(lines[:-4]) is None and read_box(lines[:-5]) is None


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


# A batch of questions (C8.18): a page for each and a review, the frame's title saying which is shown. Read from
# real captures of pi-ask-user 0.17.2 (`fixtures/pi_batch.json`, a scratch session's, 200 columns).

import json
from pathlib import Path

from agent_inbox.executors.pibox import Batch, Editor, read_batch, read_editor, reviewed
from agent_inbox.readers.pinative import _call

BATCHES = json.loads((Path(__file__).parent / "fixtures" / "pi_batch.json").read_text())
CALL = _call("call_b", None, BATCHES["call"])
COLOUR = Asked("call_b", None, *CALL.batch[0])
SIZE = Asked("call_b", None, *CALL.batch[1])


def batch_screen(name):
    return [line.rstrip() for line in BATCHES[name]]


@pytest.mark.parametrize("name,page,answered,asked,pointer", [
    ("pib-1", 0, (False, False), COLOUR, 1), ("pib-1-on2", 0, (False, False), COLOUR, 2),
    ("pib-2", 1, (True, False), SIZE, 1)])
def test_a_page_of_a_batch_is_read_as_a_box_with_the_titles_word_of_which_it_is(name, page, answered, asked, pointer):
    batch = read_batch(batch_screen(name))
    assert isinstance(batch, Batch) and (batch.page, batch.answered, batch.review) == (page, answered, None)
    assert fits(batch.box, asked) is None and batch.box.highlighted() == pointer
    assert read_box(batch_screen(name)) is None                      # no box of one question


def test_the_review_of_a_batch_is_read_with_each_questions_answer():
    batch = read_batch(batch_screen("pib-review"))
    assert (batch.page, batch.answered, batch.box) == (None, (True, True), None)
    assert batch.review == ((1, squeezed(COLOUR.question), "Green"), (2, squeezed(SIZE.question), "Small"))
    assert reviewed(batch, CALL.batch) == ("Green", "Small")
    assert reviewed(batch, CALL.batch[::-1]) is None and reviewed(batch, CALL.batch[:1]) is None
    assert reviewed(read_batch(batch_screen("pib-2")), CALL.batch) is None


@pytest.mark.parametrize("old,new", [
    ("\u2192 Green", "\u2192 Greenish, I think"),                  # a typed answer: no option's title
    ("\u2713 1. Which colour", "\u25cb 1. Which colour"),          # a question left unanswered
    ("   \u2192 Green", "   unanswered"),
    ("enter submit \u2022", "enter submit with skips \u2022"),
])
def test_a_review_that_does_not_show_an_option_of_each_question_is_not_one_to_submit(old, new):
    lines = [line.replace(old, new) for line in batch_screen("pib-review")]
    assert any(new in line for line in lines)
    batch = read_batch(lines)
    assert batch is None or reviewed(batch, CALL.batch) is None


@pytest.mark.parametrize("title", [
    "ask_user [1] 2 \u00b7 review", "ask_user 1\u2713 [2] \u00b7 review", "ask_user 1\u2713 2\u2713 \u00b7 [review]",
    "ask_user [1\u2713] 2 \u00b7 review", "ask_user \u00b7 Two things to settle [1] 2 3 \u00b7 review"])
def test_the_frames_title_says_which_page_is_shown_and_which_are_answered(title):
    lines = [line.replace("ask_user [1] 2 \u00b7 review", title) if line.startswith("\u256d") else line
             for line in batch_screen("pib-1")]
    batch = read_batch(lines)
    marks = [word for word in title.replace("ask_user", "").split() if word[0] in "[123456789" and word != "[review]"]
    assert batch.answered == tuple("\u2713" in word for word in marks)
    assert batch.page == next((index for index, word in enumerate(marks) if word.startswith("[")), None)


@pytest.mark.parametrize("title", ["ask_user", "ask_user [1] [2] \u00b7 review", "ask_user 1 2 \u00b7 review",
                                   "ask_user [1] 2", "ask_user [1] 2 \u00b7 [review]", "ask_me [1] 2 \u00b7 review"])
def test_a_title_that_names_no_page_or_more_than_one_is_no_batch(title):
    lines = [line.replace("ask_user [1] 2 \u00b7 review", title) if line.startswith("\u256d") else line
             for line in batch_screen("pib-1")]
    assert read_batch(lines) is None


def batch_drawable():
    return [(question, list(options)) for question, _, options in CALL.batch]


@pytest.mark.parametrize("name,page,answered,selected", [
    ("pib-1", 0, (False, False), 0), ("pib-1-on2", 0, (False, False), 1), ("pib-2", 1, (True, False), 0)])
def test_the_drawing_of_a_batchs_page_reads_as_the_real_one_does(name, page, answered, selected):
    from tests.piboxes import batch_page
    real = read_batch(batch_screen(name))
    assert read_batch(batch_page(batch_drawable(), answered, page, selected=selected, width=154)) == real
    narrow = read_batch(batch_page(batch_drawable(), answered, page, selected=selected, width=80))  # one column
    assert (narrow.page, narrow.answered, narrow.review) == (real.page, real.answered, None)
    asked = (COLOUR, SIZE)[page]
    assert fits(narrow.box, asked) is None and narrow.box.highlighted() == real.box.highlighted() == selected + 1


def test_the_drawing_of_a_batchs_review_reads_as_the_real_one_does():
    from tests.piboxes import batch_review
    drawn = batch_review(batch_drawable(), (True, True), ["Green", "Small"])
    assert read_batch(drawn) == read_batch(batch_screen("pib-review"))
    skipped = read_batch(batch_review(batch_drawable(), (True, False), ["Green", None]))
    assert skipped.review is None and skipped.page is None           # a review with a question skipped


# A typed answer (C8.19): the row that opens the editor, and the editor.

TYPED = json.loads((Path(__file__).parent / "fixtures" / "pi_typed.json").read_text())
COLOUR_ONE = Asked("call_t", None, "Which colour for the self-test?", None,
                   (("Red", "Choose red."), ("Green", "Choose green."), ("Blue", "Choose blue.")))
TYPED_LONG = ("Use teal at half strength; see the note about panels, then a long tail so that the line must wrap at "
              "the pane's edge: 0123456789 0123456789 0123456789 0123456789 0123456789 0123456789 0123456789 "
              "0123456789 end")


def typed_screen(name):
    return [line.rstrip() for line in TYPED[name]]


def test_the_pointer_on_the_typed_answers_row_is_told_from_one_on_an_option():
    from agent_inbox.executors.pibox import on_freeform
    box = read_box(typed_screen("typed-row"))
    assert fits(box, COLOUR_ONE) is None and box.highlighted() is None and box.freeform
    assert on_freeform(box) is True
    assert on_freeform(shown()) is False and on_freeform(shown(selected=3)) is True
    assert on_freeform(shown(selected=3, freeform=False)) is False   # a box with no such row
    assert on_freeform(shown(selected=3, comment=False)) is False    # the comment's row, the one before it
    assert on_freeform(shown(selected=4, comment=False)) is True
    assert read_editor(typed_screen("typed-row")) is None


@pytest.mark.parametrize("name,text", [("editor-0", ""), ("editor-short", "Teal, please"), ("editor-erased", ""),
                                       ("editor-long", TYPED_LONG),
                                       ("editor-narrow", "")])       # 64 columns: its line of keys wraps
def test_the_editor_of_a_typed_answer_is_read_with_its_question_and_its_text(name, text):
    editor = read_editor(typed_screen(name))
    assert editor == Editor(squeezed(COLOUR_ONE.question), squeezed(text))
    assert read_box(typed_screen(name)) is None                      # no list to choose in


@pytest.mark.parametrize("old,new", [
    (" Custom response", " Additional context"),                     # a comment's editor
    ("enter submit \u2022 shift+enter", "enter submit/skip \u2022 shift+enter"),
    ("\u256d\u2500 ask_user \u2500", "\u256d\u2500 ask_user [1] 2 \u00b7 review \u2500"),   # a batch's page
    ("\u2500" * 20 + " \u2502", "\u2500" * 20 + "  "),               # a frame cut off before the editor's second rule
])
def test_an_editor_out_of_its_form_is_not_read(old, new):
    lines = typed_screen("editor-short")
    assert sum(old in line for line in lines) >= 1
    assert read_editor([line.replace(old, new) for line in lines]) is None
    assert read_editor(batch_screen("pib-1")) is None and read_editor(screen(box(QUESTION, list(OPTIONS)))) is None


@pytest.mark.parametrize("name,text", [("editor-0", ""), ("editor-short", "Teal, please"), ("editor-long", TYPED_LONG)])
def test_the_drawing_of_the_editor_reads_as_the_real_one_does(name, text):
    from tests.piboxes import editor
    for width in (64, 80, 204):                                      # at 64 the line of keys wraps, as the real one
        assert read_editor(editor(COLOUR_ONE.question, text, width=width)) == read_editor(typed_screen(name))
    narrow = typed_screen("editor-narrow")
    at = next(index for index, line in enumerate(narrow) if line.startswith("\u256d\u2500 ask_user"))
    assert editor(COLOUR_ONE.question, "", width=64) == narrow[at:at + 12]   # line for line
