"""Claude Code's `AskUserQuestion` dialog as Claude Code 2.1.351 draws it (`executors.claudebox`, "Claude Code
2.1.351 draws that same dialog"; the contracts' C8.16 and CC-207): hera's managed build moved from 2.1.346 to
2.1.351 on 2026-12-17, and the dialog was captured again that evening, a scratch session's, with the keys and the
made-up words of the captures of 2.1.346 (`tests.test_claudebox_346`), `capture-pane -p` of a pane of 108 columns
and 87 rows, kept in `fixtures/claude_dialog_351.json` as those are, from the rule over the dialog down. Every
screen that the earlier fixture holds was made again, under its name, and each is the earlier one line for line.

Fourteen more have no twin there. Six close what no screen of the fixture showed: the boxes ticked by the digits
3 and 1 and by 2, 3 and 1 (`tick-3-then-1`, `tick-2-3-1`), the second page of the form whose last question takes
several (`form-last-multi-q2`), a tab of one choice shown again after its answer (`form-back-answered`), a
review that holds typed words (`form-multi-review-typed`), and Down on the typed answer's row a second time
(`single-typed-down-again`). Two measure where a row is wrapped (`edge-rows`, and `edge-rows-120` in a pane of 120
columns): three options whose labels and descriptions are rows of made-up words, built so that the first line of
each would end at the pane's last column but three, but two and but one. And six are of a pane of 120 columns,
whose names end `-120`: the question of two paragraphs with its long label, Up on its first row, and words typed
there; and a form of one choice and of boxes, at its typed row, at `Next`, and at its review."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors import claudebox
from agent_inbox.executors.claudebox import (ACTION, NEXT_ROW, asked_on, fits, fits_checks, headed, read_box,
                                             read_tabs, reviewed, shown_tab)
from agent_inbox.executors.pibox import cells, squeezed
from agent_inbox.readers.claudenative import Question
from tests import test_claudebox_346 as earlier

SCREENS = json.loads((Path(__file__).parent / "fixtures" / "claude_dialog_351.json").read_text())
EARLIER = earlier.SCREENS  # the screens of 2.1.346
APART = ("multi-after-submit", "preview-rejected")  # the two of them that hold no dialog
TWINS = sorted(set(EARLIER) - set(APART))
WIDE = 120
ENDS = ("xy", "xyz", "wxyz")  # the last word of each row's first line, in the captures of the edge


def held(lines: list[str]) -> list[str]:
    """A capture's lines without the spaces at their ends, and without the blank lines under its foot."""
    lines = [line.rstrip() for line in lines]
    while lines and lines[-1] == "":
        lines.pop()
    return lines


def screen(name: str) -> list[str]:
    return held(SCREENS[name])


def edge(count: int) -> Question:
    """The question of the captures of the edge, as the session was asked to make it: each label `count` times
    `alpha`, one of ENDS and `tail`, and each description the same of `delta`."""
    def row(word: str, end: str) -> str:
        return " ".join([word] * count) + f" {end} tail"
    return Question("Which made-up row should the test take?", "Edge",
                    tuple((row("alpha", end), row("delta", end)) for end in ENDS), False)


# Every screen of 2.1.346, made again.

def test_the_fixture_holds_every_screen_of_2_1_346_again_and_fourteen_more():
    assert set(EARLIER) <= set(SCREENS) and len(EARLIER) == 35 and len(TWINS) == 33
    assert sorted(set(SCREENS) - set(EARLIER)) == [
        "edge-rows", "edge-rows-120", "form-back-answered", "form-last-multi-q2", "form-long-on-next-120",
        "form-multi-review-typed", "form-review-long-120", "form-typed-long-120", "paragraphs-long-label-120",
        "paragraphs-typed-long-120", "single-typed-down-again", "tick-2-3-1", "tick-3-then-1", "up-on-first-120"]
    for name, lines in SCREENS.items():
        if name not in APART:   # each begins at the rule over its dialog, the pane's whole width
            wide = WIDE if name.endswith("-120") else earlier.WIDTH
            assert lines[0] == "\u2500" * wide and lines[1].startswith("  Ask"), name


@pytest.mark.parametrize("name", TWINS)
def test_2_1_351_draws_each_dialog_that_2_1_346_drew_line_for_line(name):
    assert screen(name) == held(EARLIER[name])


@pytest.mark.parametrize("name", TWINS)
def test_each_of_them_is_read_as_its_twin_is_and_none_is_read_as_nothing(name):
    box, tabs = read_box(screen(name)), read_tabs(screen(name))
    assert (box, tabs) == (read_box(earlier.screen(name)), read_tabs(earlier.screen(name)))
    assert (box is None) != (tabs is None)                           # the dialog of one choice, or the other
    if box is not None:                                              # and what it reads is its own words too
        old = read_box(earlier.screen(name))
        assert (box.title, box.question, [(row.label, row.description, row.whole) for row in box.rows]) == (
            old.title, old.question, [(row.label, row.description, row.whole) for row in old.rows])
    elif name != "form-review":                                      # a review with nothing answered is not read
        assert tabs.box is not None or tabs.checks is not None or tabs.review is not None


def test_the_two_screens_that_hold_no_dialog_say_what_those_of_2_1_346_said():
    assert SCREENS["preview-rejected"] == EARLIER["preview-rejected"]       # the tool's refusal, word for word
    after, before = SCREENS["multi-after-submit"], EARLIER["multi-after-submit"]
    assert after[:2] == before[:2] and after[0] == "\u23fa Answered Claude's questions:"
    assert after[1].endswith("\u2192 Footer, Header")                 # the labels joined in the order of the ticking
    for name in APART:
        assert read_box(screen(name)) is None and read_tabs(screen(name)) is None


# The screens that the fixture of 2.1.346 had none of.

@pytest.mark.parametrize("name, checked", [("tick-3-then-1", (1, 3)), ("tick-2-3-1", (1, 2, 3))])
def test_the_boxes_ticked_by_their_digits_are_read_checked_whatever_the_order_of_the_ticking(name, checked):
    assert read_box(screen(name)) is None
    tabs = read_tabs(screen(name))
    assert tabs.headers == (("Parts", False),) and tabs.checks.checked() == checked
    assert tabs.checks.pointed == (1,) and tabs.checks.submits       # a digit moves no pointer: it is on row 1


def test_the_second_page_of_a_form_whose_last_question_takes_several_is_read_with_its_row_next():
    tabs = read_tabs(screen("form-last-multi-q2"))
    assert tabs.headers == (("Size", True), ("Parts", False)) and headed(tabs, earlier.LAST)
    checks = tabs.checks
    assert fits_checks(checks, earlier.PARTS) is None and checks.checked() == () and checks.pointed == (1,)
    assert (checks.action, checks.ends, checks.submits) == (NEXT_ROW, NEXT_ROW, False)


def test_a_tab_of_one_choice_shown_again_marks_the_option_taken_and_is_its_questions_all_the_same():
    lines = screen("form-back-answered")
    assert "  \u276f 2. Circle \u2714" in lines
    tabs = read_tabs(lines)
    assert tabs.headers == (("Color", True), ("Size", True), ("Shape", True))
    assert [(row.label, row.selected) for row in tabs.box.rows] == [("Square", False), ("Circle", True)]
    assert shown_tab(tabs, earlier.FORM) == 2


def test_a_review_that_holds_typed_words_is_read_and_is_an_answer_only_with_the_words_that_were_typed():
    tabs = read_tabs(screen("form-multi-review-typed"))
    assert tabs.review == (("Parts", "Header,Footer"), ("Size", "helloworld")) and tabs.submit == 1
    assert reviewed(tabs, earlier.MIXED) is None                     # `hello world` is no label of Size's
    assert reviewed(tabs, earlier.MIXED, (None, "hello world")) == ("Header, Footer", "hello world")


def test_down_on_the_typed_answers_row_left_the_pointer_there_a_second_time():
    assert screen("single-typed-down-again") == screen("single-typed-down")
    assert read_box(screen("single-typed-down-again")).pointed == (3,)


# Where a row is wrapped.

@pytest.mark.parametrize("name, wide, count", [("edge-rows", earlier.WIDTH, 16), ("edge-rows-120", WIDE, 18)])
def test_a_rows_line_reaches_the_panes_last_column_but_two_and_the_reader_judges_one_cell_short_of_it(
        name, wide, count):
    lines = screen(name)
    asked = edge(count)
    assert len(lines[0]) == wide and lines[1] == "  Ask \u00b7 Edge" and lines[16] == "    4. Type something else"
    # Each option's label, and under it its description, on two lines: 4 and 6, 8 and 10, 12 and 14, the rest
    # of each on the line under it. A first line that would end at the last column but three, and one at the last
    # but two, were not wrapped; one that would end at the last but one was, before its last word.
    assert [cells(lines[at]) for at in (4, 6, 8, 10, 12, 14)] == [wide - 3, wide - 3, wide - 2, wide - 2,
                                                                  wide - 6, wide - 6]
    assert [lines[at].split()[-1] for at in (4, 6, 8, 10, 12, 14)] == ["xy", "xy", "xyz", "xyz", "alpha", "delta"]
    assert [lines[at].strip() for at in (5, 7, 9, 11, 13, 15)] == ["tail"] * 4 + ["wxyz tail"] * 2
    assert all(cells(line) <= wide - 2 for line in lines[1:])        # and no line of the dialog goes further
    box = read_box(lines)
    assert fits(box, asked) is None and box.pointed == (1,) and (box.typed, box.chat) == (4, None)
    # Every row's line is full, each label going on under it: none is known whole, and no question is read
    # from such a screen alone
    assert [row.whole for row in box.rows] == [False] * 3 and asked_on(box) is None
    # The reader takes a row's line to hold one cell less than this dialog writes to (`_Layout.edge`, three
    # columns, where these rows leave two). `tail`, four cells and a space before it, is known to have had room
    # on a row's line of `wide - 8` cells. On one of `wide - 7` it had room by the dialog's own measure too, and
    # the reader does not say so: it calls a row not known that is, and never one known that is not.
    for cut, known in ((wide - 8, True), (wide - 7, False)):
        cut_at = [*lines[:4], lines[4][:cut], *lines[5:]]
        assert cells(cut_at[4]) == cut and read_box(cut_at).rows[0].whole == known, cut
    assert claudebox._FROM_346.edge == 3
    # the dialog's own measure: the row of `xyz`, `wide - 2` cells, was not wrapped, and is no row known whole
    assert cells(lines[8]) == wide - 2 and box.rows[1].whole is False


def test_words_typed_into_the_typed_answers_row_were_wrapped_a_cell_sooner_than_a_label_is():
    lines = screen("single-typed-long")
    at = next(index for index, line in enumerate(lines) if line.startswith("  \u276f 3. the quick"))
    word = lines[at + 1].split()[0]
    # `line` would have ended at the last column but two, where the label's `xyz` stands, and was wrapped
    assert word == "line" and cells(lines[at]) + 1 + cells(word) == earlier.WIDTH - 2
    assert read_box(lines).typed_text == squeezed(earlier.LONG)


# A pane of 120 columns.

def test_the_question_of_two_paragraphs_and_its_long_label_are_read_at_120_columns():
    lines = screen("paragraphs-long-label-120")
    asked = earlier.PARAGRAPHS
    assert len(lines[0]) == WIDE and lines[5] == "  \u2502" and cells(lines[3]) == WIDE - 2   # the question's line too
    assert lines[7].endswith("every earlier test page in the") and lines[8:10] == ["       series",
                                                                                   "       The footer grows"]
    box = read_box(lines)
    assert fits(box, asked) is None and box.pointed == (1,) and read_tabs(lines) is None
    assert box.question == asked.question.replace("\n\n", " ") and box.title == "Plan"
    first, second = box.rows
    assert (first.label, first.description, first.whole) == (
        earlier.LABEL.removesuffix(" series"), "series The footer grows", False)
    assert (second.label, second.description, second.whole) == ("Replace it", "A clean start", True)
    assert asked_on(box) is None                                     # half a label is shown as no question
    # Up on its first row took the pointer round to the last here too, and words typed there are the row's
    assert read_box(screen("up-on-first-120")).pointed == (3,) and fits(read_box(screen("up-on-first-120")),
                                                                         asked) is None
    typed = read_box(screen("paragraphs-typed-long-120"))
    assert typed.typed_text == squeezed(earlier.LONG) and fits(typed, asked) == "typed"


def test_a_form_of_one_choice_and_of_boxes_is_read_at_120_columns_to_its_review():
    form = (earlier.WAY, earlier.PARTS)
    typed = read_tabs(screen("form-typed-long-120"))
    assert typed.headers == (("Plan", False), ("Parts", False)) and headed(typed, form)
    assert typed.box.typed_text == squeezed(earlier.LONG) and typed.box.pointed == (3,)
    boxes = read_tabs(screen("form-long-on-next-120"))
    assert boxes.headers == (("Plan", True), ("Parts", True))
    assert boxes.checks.checked() == (1, 2) and boxes.checks.pointed == (ACTION,)
    assert (boxes.checks.action, boxes.checks.ends) == (NEXT_ROW, NEXT_ROW)
    lines = screen("form-review-long-120")
    assert lines[3].startswith("  Plan:   the quick brown fox") and lines[4].startswith("          than the pane")
    review = read_tabs(lines)
    assert review.by_header and review.submit == 1
    assert review.review == (("Plan", squeezed(earlier.LONG)), ("Parts", "Footer,Header"))
    assert reviewed(review, form) is None                            # the typed words are no label of Plan's
    assert reviewed(review, form, (earlier.LONG, None)) == (earlier.LONG, "Footer, Header")
