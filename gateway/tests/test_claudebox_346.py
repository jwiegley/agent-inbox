"""Claude Code's `AskUserQuestion` dialog as Claude Code 2.1.346 draws it (`executors.claudebox`, "The dialog as
Claude Code 2.1.346 draws it"; the contracts' C8.16): read from screens that tmux captured of a real dialog on
2026-12-16 (a scratch session's, 108 columns, `capture-pane -p`, made-up words), kept in
`fixtures/claude_dialog_346.json` from the rule over the dialog down, the pane's lines above it left out; the screen
`multi-after-submit` from what the session said of its answer down, without its last two lines, the session's own
status line and the line of its mode. And the drawings that the other tests and the fixture fleet use
(`tests.claudeboxes`, `devfleet.choicepanes`, `devfleet.panes.ask_screen`), held to those screens line for line."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.devfleet import choicepanes, panes
from agent_inbox.executors import claudebox
from agent_inbox.executors.claudebox import (ACTION, asked_on, asks, fits, fits_checks, headed, read_box, read_tabs,
                                             reviewed, shown_tab)
from agent_inbox.executors.pibox import squeezed
from agent_inbox.readers.claudenative import Question
from tests import claudeboxes

SCREENS = json.loads((Path(__file__).parent / "fixtures" / "claude_dialog_346.json").read_text())
WIDTH = 108  # the pane's, in every capture
RULE = "\u2500" * WIDTH
# The calls that the captures show, as the session was asked to make them.
PLAN = Question(
    "We have two ways to finish the test page. The first keeps the old layout and adds a footer with the date, the "
    "time, the author and a long list of links to every earlier test page in the series, so that a reader can walk "
    "back through all of them. The second replaces the layout entirely.Which way should we take?", "Plan",
    (("Keep the old layout", "The footer grows with each page, and the links stay in one place for every reader "
                             "who comes later, which is the point of the series"),
     ("Replace it", "A clean start")), False)
WAY = Question("Which way should the test page go?", "Plan", (("Keep", "The old layout"), ("Replace", "A new layout")),
               False)
COLOR = Question("Which color do you prefer for the test page?", "Color",
                 (("Red", "A warm color"), ("Green", "A calm color"), ("Blue", "A cool color")), False)
SIZE = Question("Which size should the test box be?", "Size", (("Small", "Ten pixels"), ("Large", "Fifty pixels")),
                False)
SHAPE = Question("Which shape should the test box take?", "Shape",
                 (("Square", "Four equal sides"), ("Circle", "No corners")), False)
PARTS = Question("Which parts should the test page include?", "Parts",
                 (("Header", "A title bar"), ("Footer", "Links and date"), ("Sidebar", "A menu on the left")), True)
FORM = (COLOR, SIZE, SHAPE)
MIXED = (PARTS, SIZE)
# Words long enough to wrap, as they were typed into the typed answer's row of `single-typed-long` and, as the
# answer to the first of two questions, stand in the review `form-review-long`.
LONG = ("the quick brown fox jumps over the lazy dog and keeps running through the long field until the line is "
        "wider than the pane and wraps onto a second row")


def screen(name: str) -> list[str]:
    return [line.rstrip() for line in SCREENS[name]]


def held(name: str) -> list[str]:
    """The capture without the blank lines that fill the pane under its foot."""
    lines = screen(name)
    while lines[-1] == "":
        lines.pop()
    return lines


def call(question: Question) -> dict:
    """The question as a call's input gives it, which the fixture fleet's dialog is drawn from."""
    return {"question": question.question, "header": question.header, "multiSelect": question.multiple,
            "options": [{"label": label, "description": description} for label, description in question.options]}


def drawable(question: Question) -> tuple:
    return question.question, question.header, list(question.options)


# The dialog of one question that takes one choice.

def test_the_dialog_of_one_question_is_read_with_its_wrapped_question_and_descriptions():
    box = read_box(screen("single-long"))
    assert (box.header, box.title, box.question) == ("Plan", "Plan", PLAN.question)
    assert [(row.number, row.label, row.description, row.selected) for row in box.rows] == [
        (1, "Keep the old layout", PLAN.options[0][1], True), (2, "Replace it", "A clean start", False)]
    # the typed answer's row is the last: no rule, and no `Chat about this`, stand under it
    assert (box.typed, box.chat, box.typed_text, box.pointed, box.preview) == (3, None, None, (1,), False)
    assert fits(box, PLAN) is None and box.highlighted() == 1
    assert asked_on(box) == PLAN and fits(box, asked_on(box)) is None    # as a reader with no call reads it
    assert read_tabs(screen("single-long")) is None                  # and it is no dialog of several, nor of boxes
    assert fits(box, dataclasses.replace(PLAN, header="Other")) == "question"
    assert fits(box, dataclasses.replace(PLAN, options=PLAN.options[:1])) == "options"


def test_the_header_is_the_one_that_2_1_346_draws_and_stands_under_a_rule():
    lines = screen("single-long")
    assert lines[0] == RULE and lines[1] == "  Ask \u00b7 Plan" and lines[2] == ""
    assert lines[3].startswith("  \u2502 We have two ways") and lines[7] == "  \u276f 1. Keep the old layout"
    assert lines[-1] == "  \u2191/\u2193 to navigate \u00b7 enter to select \u00b7 esc to cancel"
    assert read_box(lines[1:]) is None                               # no rule over the header: no dialog
    assert read_box(["", *lines[1:]]) is None
    assert read_box([lines[0], lines[1].replace("\u00b7", ":"), *lines[2:]]) is None   # nor any other header
    assert read_box([lines[0], lines[1][1:], *lines[2:]]) is None    # nor one a column out of its place


def test_a_pane_that_ends_as_an_agent_deck_sessions_does_is_read_and_a_dialog_cut_off_is_not():
    lines = held("single-long")
    named = [*lines, "\u2500" * 90 + " claude-work \u2500\u2500", ""]     # the rule that carries the session's name
    assert read_box(named) == read_box(lines) and read_box([*lines, RULE]) == read_box(lines)
    above = ["", "\u276f Ask me which way.", "", *lines]             # under the conversation's last lines
    assert read_box(above) == read_box(lines)
    assert read_box(lines[:-1]) is None and read_box(lines[:-2]) is None   # its foot off the screen
    assert read_box([*lines[:-1], lines[-1].replace("esc to cancel", "esc")]) is None
    for at in range(3, len(lines) - 2):                              # a line of it that does not stand two columns in
        assert read_box([*lines[:at], lines[at].lstrip(), *lines[at + 1:]]) is None, at
    assert read_box([*lines[:7], "  what is this", *lines[7:]]) is None      # a line in no form of the dialog's


def test_the_typed_answers_row_is_read_empty_and_with_the_words_typed_into_it():
    empty = read_box(screen("single-typed-empty"))
    assert (empty.typed, empty.chat, empty.typed_text, empty.highlighted()) == (3, None, None, 3)
    assert fits(empty, WAY) is None and asked_on(empty) == WAY
    assert screen("single-typed-empty")[8] == "  \u276f 3. Type something else"
    # Down on that row, the dialog's last, left the pointer where it was: the two captures are one screen
    assert screen("single-typed-down") == screen("single-typed-empty")
    words = read_box(screen("single-typed-words"))
    assert screen("single-typed-words")[8] == "  \u276f 3. hello world"
    assert (words.typed, words.typed_text, words.highlighted()) == (3, "helloworld", 3)
    assert fits(words, WAY) == "typed" and asked_on(words) is None
    assert fits(dataclasses.replace(words, typed_text=None), WAY) is None


def test_words_long_enough_to_wrap_are_read_whole_from_the_typed_row_and_from_the_review():
    lines = screen("single-typed-long")
    assert lines[8].startswith("  \u276f 3. the quick brown fox") and lines[9].startswith("       line is wider than")
    box = read_box(lines)
    assert (box.typed, box.typed_text, box.highlighted()) == (3, squeezed(LONG), 3)
    assert [row.label for row in box.rows] == ["Keep", "Replace"]    # the later line is the row's, not an option's
    assert fits(box, WAY) == "typed" and fits(dataclasses.replace(box, typed_text=None), WAY) is None
    assert claudeboxes.dialog_346(*drawable(WAY), pointer=3, width=WIDTH, typed=LONG) == held("single-typed-long")
    review = screen("form-review-long")
    assert review[3].startswith("  Plan:  the quick brown fox") and review[4].startswith("         line is wider than")
    assert review[5] == "  Size:  Small"
    tabs = read_tabs(review)
    assert tabs.headers == (("Plan", True), ("Size", True)) and tabs.submit == 1
    assert tabs.review == (("Plan", squeezed(LONG)), ("Size", "Small"))
    assert reviewed(tabs, (WAY, SIZE)) is None                       # no option's label: his words, or the terminal's
    assert reviewed(tabs, (WAY, SIZE), (LONG, None)) == (LONG, "Small")
    assert claudeboxes.review_346([drawable(WAY), drawable(SIZE)], [True, True], [LONG, "Small"],
                                  width=WIDTH) == held("form-review-long")


def test_the_drawing_of_the_dialog_of_one_question_is_the_real_one_line_for_line():
    assert claudeboxes.dialog_346(*drawable(PLAN), width=WIDTH) == held("single-long")
    assert claudeboxes.dialog_346(*drawable(WAY), pointer=3, width=WIDTH) == held("single-typed-empty")
    assert claudeboxes.dialog_346(*drawable(WAY), pointer=3, width=WIDTH, typed="hello world") == held(
        "single-typed-words")
    # and the fixture fleet's pane of one question (`panes.ask`), under what the session said and over its last rule
    said = panes._said("Said.")
    drawn = panes.ask_screen("Said.", PLAN.header, PLAN.question, PLAN.options, WIDTH, panes.LAYOUT_346)
    assert drawn.split("\n") == [*said, "", *held("single-long"), RULE, ""]
    way = panes.ask_screen("Said.", WAY.header, WAY.question, WAY.options, WIDTH, panes.LAYOUT_346)
    for moved, name in ((panes.drawn(way, 3, "", WIDTH), "single-typed-empty"),
                        (panes.drawn(way, 3, "hello world", WIDTH), "single-typed-words")):
        lines = moved.split("\n")[len(said) + 1:-2]
        assert lines[:-1] == held(name)[:-1]                         # all but the foot, which the pane never changes
        assert read_box(moved.split("\n")) == read_box(screen(name))
    assert panes.labels(way) == {1: "Keep", 2: "Replace", 3: "Type something else"} and panes.input_row(way) == 3
    assert read_box(way.split("\n")).highlighted() == 1


# A dialog of several questions.

@pytest.mark.parametrize("name,ticked,at", [
    ("form-q1", (False, False, False), 0), ("form-2", (False, False, False), 1), ("form-3", (False, False, False), 2),
    ("form-after1", (True, False, False), 1)])
def test_each_page_of_a_form_is_read_under_its_line_of_tabs(name, ticked, at):
    lines = screen(name)
    assert read_box(lines) is None                                   # a line of tabs is no header of one question
    tabs = read_tabs(lines)
    assert tabs.headers == tuple(zip(("Color", "Size", "Shape"), ticked)) and headed(tabs, FORM)
    assert (tabs.review, tabs.submit, tabs.checks) == (None, None, None)
    assert shown_tab(tabs, FORM) == at                               # which tab is shown, by its question alone
    box = dataclasses.replace(tabs.box, header=squeezed(FORM[at].header))
    assert fits(box, FORM[at]) is None and (box.typed, box.chat) == (len(FORM[at].options) + 1, None)
    assert box.highlighted() == 1
    assert not headed(tabs, FORM[:2]) and not headed(tabs, (COLOR, SHAPE, SIZE))


def test_the_line_of_tabs_is_the_one_that_2_1_346_draws():
    assert screen("form-q1")[1] == "  Ask  Color   Size   Shape   Submit"
    assert screen("form-after1")[1] == "  Ask  Color \u2714   Size   Shape   Submit"
    assert screen("form-review-answered")[1] == "  Ask  Color \u2714   Size \u2714   Shape \u2714   Submit"
    lines = screen("form-q1")
    for other in ("  Ask  Color    Size   Shape   Submit",            # a tab four spaces from the next
                  "  Ask  Color   Size   Shape   Send",
                  "  Ask Color   Size   Shape   Submit",
                  "Ask  Color   Size   Shape   Submit"):
        assert read_tabs([lines[0], other, *lines[2:]]) is None, other
    assert read_tabs(lines[1:]) is None                              # no rule over it
    spaced = read_tabs([lines[0], "  Ask  Test page   Size   Shape   Submit", *lines[2:]])
    assert spaced.headers == (("Test page", False), ("Size", False), ("Shape", False))   # a header of two words
    close = read_tabs([lines[0], "  Ask  Color  Size   Shape   Submit", *lines[2:]])     # two tabs two spaces apart
    assert close.headers == (("Color  Size", False), ("Shape", False)) and not headed(close, FORM)   # are one header


def test_the_review_is_read_by_its_headers_unanswered_and_answered():
    none = read_tabs(screen("form-review"))
    assert screen("form-review")[3:6] == ["  Color:  Not answered", "  Size:   Not answered", "  Shape:  Not answered"]
    assert none.headers == (("Color", False), ("Size", False), ("Shape", False))
    assert (none.box, none.review, none.submit, none.checks) == (None, None, None, None)   # no answer: no review read
    assert shown_tab(none, FORM) is None and reviewed(none, FORM) is None
    done = read_tabs(screen("form-review-answered"))
    assert screen("form-review-answered")[3:9] == [
        "  Color:  Red", "  Size:   Small", "  Shape:  Circle", "", "  \u276f 1. Submit answers", "    2. Cancel"]
    assert done.headers == (("Color", True), ("Size", True), ("Shape", True)) and done.by_header
    assert done.review == (("Color", "Red"), ("Size", "Small"), ("Shape", "Circle")) and done.submit == 1
    assert reviewed(done, FORM) == ("Red", "Small", "Circle") and all(asks(done, at, FORM[at]) for at in range(3))
    assert reviewed(done, (COLOR, SHAPE, SIZE)) is None              # other tabs than the call's
    assert not asks(done, 0, SIZE)
    assert read_box(screen("form-review-answered")) is None


def test_the_reviews_pointer_and_what_is_out_of_its_form():
    lines = held("form-review-answered")
    moved = [line.replace("\u276f 1. Submit answers", "  1. Submit answers").replace("  2. Cancel", "\u276f 2. Cancel")
             for line in lines]
    assert read_tabs(moved).submit == 2 and read_tabs(moved).review == read_tabs(lines).review
    both = [line.replace("  2. Cancel", "\u276f 2. Cancel") for line in lines]
    assert read_tabs(both).submit is None and read_tabs(both).review is not None
    for other in (lines[:-2],                                        # the foot off the screen
                  [*lines[:4], *lines[5:]],                          # a question's line gone
                  [*lines[:3], lines[4], lines[3], *lines[5:]],      # out of the tabs' order
                  [*lines[:4], "  Size:  Small", *lines[5:]],        # an answer out of the answers' column
                  [*lines[:6], "  And more", *lines[6:]],
                  [*lines[:7], lines[8], *lines[8:]],                # no row `Submit answers`
                  [line.replace("Color \u2714", "Color") for line in lines]):   # a question whose tab is not ticked
        tabs = read_tabs(other)
        assert tabs is not None and tabs.review is None and tabs.submit is None, other
    # A typed answer that happens to read as the review's word for none is an answer, its tab ticked
    typed = [line.replace("Color:  Red", "Color:  Not answered") for line in lines]
    assert read_tabs(typed).review[0] == ("Color", "Notanswered")
    assert reviewed(read_tabs(typed), FORM) is None                  # but no option's label
    assert reviewed(read_tabs(typed), FORM, ("Not answered", None, None)) == ("Not answered", "Small", "Circle")
    # An answer long enough to wrap stands set in to the answers' column, as `form-review-long` has one
    long = [*lines[:4], "  Size:   Small and then some more words that", "          go on at the next line", *lines[5:]]
    assert read_tabs(long).review[1] == ("Size", squeezed("Small and then some more words that go on at the next line"))
    short = [*lines[:4], "  Size:   Small and then some more words that", "     go on a column short", *lines[5:]]
    assert read_tabs(short).review is None


def test_the_drawing_of_the_form_is_the_real_one_line_for_line():
    form = [drawable(one) for one in FORM]
    for name, ticked, at in (("form-q1", [False] * 3, 0), ("form-2", [False] * 3, 1), ("form-3", [False] * 3, 2),
                             ("form-after1", [True, False, False], 1)):
        assert claudeboxes.tabbed_346(form, ticked, at, width=WIDTH) == held(name), name
    assert claudeboxes.review_346(form, [False] * 3, [None] * 3, width=WIDTH) == held("form-review")
    assert claudeboxes.review_346(form, [True] * 3, ["Red", "Small", "Circle"], width=WIDTH) == held(
        "form-review-answered")
    mixed = [drawable(one) for one in MIXED]
    assert claudeboxes.tabbed_346(mixed, [True, False], 1, width=WIDTH) == held("form-multi-q2")
    assert claudeboxes.tabbed_346(mixed, [True, True], 1, pointer=3, width=WIDTH, typed="hello world",
                                  taken=1) == held("form-typed-words")
    assert claudeboxes.review_346(mixed, [True, True], ["Header, Footer", "Small"], width=WIDTH) == held(
        "form-multi-review")


def test_a_tab_shown_again_marks_the_option_taken_which_is_no_word_of_its_label():
    lines = screen("form-typed-words")
    assert lines[4] == "    1. Small \u2714" and lines[8] == "  \u276f 3. hello world"
    tabs = read_tabs(lines)
    assert tabs.headers == (("Parts", True), ("Size", True))
    assert [row.label for row in tabs.box.rows] == ["Small", "Large"] and tabs.box.rows[0].text == "SmallTenpixels"
    assert (tabs.box.typed, tabs.box.typed_text, tabs.box.highlighted()) == (3, "helloworld", 3)
    assert shown_tab(tabs, MIXED) is None                            # words in its typed row: no key goes to it
    box = dataclasses.replace(tabs.box, header="Size", typed_text=None)
    assert fits(box, SIZE) is None


# A question that takes several options.

def test_the_dialog_of_boxes_of_one_question_has_the_header_and_no_line_of_tabs():
    lines = screen("multi")
    assert lines[1] == "  Ask \u00b7 Parts" and lines[4:6] == ["  \u276f 1. [ ] Header", "           A title bar"]
    assert lines[10:12] == ["    4. [ ] Type something else", "       Submit"]
    assert lines[13] == "  \u2191/\u2193 to navigate \u00b7 space to toggle \u00b7 esc to cancel"
    assert read_box(lines) is None                                   # no dialog of one choice
    tabs = read_tabs(lines)
    assert tabs.headers == (("Parts", False),) and headed(tabs, (PARTS,))
    assert (tabs.box, tabs.review, tabs.submit, tabs.by_header) == (None, None, None, False)
    checks = tabs.checks
    assert [(row.number, row.text, row.checked, row.selected) for row in checks.rows] == [
        (1, "HeaderAtitlebar", False, True), (2, "FooterLinksanddate", False, False),
        (3, "SidebarAmenuontheleft", False, False)]
    assert (checks.typed, checks.typed_checked, checks.typed_text, checks.action) == (4, False, None, "Submit")
    assert (checks.chat, checks.pointed, checks.checked()) == (None, (1,), ())
    assert checks.submits                                            # Enter on its `Submit` answers the call
    assert fits_checks(checks, PARTS) is None and claudebox.action_of((PARTS,), 0) == checks.action


@pytest.mark.parametrize("name,checked,pointed", [
    ("multi-ticked", (1,), 1), ("multi-digit2", (2,), 1), ("multi-on-typed", (1, 2), 4),
    ("multi-on-submit", (1, 2), ACTION)])
def test_the_boxes_and_the_pointer_are_read_as_the_keys_left_them(name, checked, pointed):
    tabs = read_tabs(screen(name))
    assert tabs.checks.checked() == checked and tabs.checks.highlighted() == pointed
    assert fits_checks(tabs.checks, PARTS) is None and tabs.checks.submits and read_box(screen(name)) is None


def test_enter_on_submit_of_one_question_of_boxes_answered_the_call_at_once():
    # The capture taken straight after Enter on `Submit`, two boxes checked: no review, the dialog gone, and the
    # session saying what was answered, the labels in the order of their checking.
    lines = screen("multi-after-submit")
    assert lines[0] == "\u23fa Answered Claude's questions:"
    assert lines[1].endswith("Which parts should the test page include? \u2192 Footer, Header")
    assert read_box(lines) is None and read_tabs(lines) is None


def test_a_forms_step_of_boxes_is_read_under_the_line_of_tabs_with_its_row_next():
    first = read_tabs(screen("form-multi-q1"))
    assert screen("form-multi-q1")[1] == "  Ask  Parts   Size   Submit" and screen("form-multi-q1")[11] == "       Next"
    assert first.headers == (("Parts", False), ("Size", False)) and headed(first, MIXED)
    assert (first.checks.action, first.checks.submits, first.checks.checked()) == ("Next", False, ())
    assert fits_checks(first.checks, PARTS) is None and claudebox.action_of(MIXED, 0) == "Next"
    after = read_tabs(screen("form-multi-on-next"))
    assert after.headers == (("Parts", True), ("Size", False))       # ticked once a box is checked
    assert (after.checks.checked(), after.checks.highlighted()) == ((1, 2), ACTION)
    second = read_tabs(screen("form-multi-q2"))
    assert second.checks is None and shown_tab(second, MIXED) == 1
    review = read_tabs(screen("form-multi-review"))
    assert screen("form-multi-review")[3:5] == ["  Parts:  Header, Footer", "  Size:   Small"]
    assert review.review == (("Parts", "Header,Footer"), ("Size", "Small")) and review.submit == 1
    assert reviewed(review, MIXED) == ("Header, Footer", "Small")


def test_the_fixture_fleets_dialog_is_the_real_one_line_for_line_and_key_by_key():
    def after(questions, *keys):
        dialog = choicepanes.Dialog([call(one) for one in questions], WIDTH, panes.LAYOUT_346)
        for key in keys:
            dialog.key(key)
        lines = dialog.lines()
        while lines[-1] == "":
            lines.pop()
        return dialog, lines
    assert after((PARTS,))[1] == held("multi")
    assert after((PARTS,), "Enter")[1] == held("multi-ticked")       # Enter on a row toggled it
    assert after((PARTS,), "Space")[1] == held("multi-ticked")
    assert after((PARTS,), "2")[1] == held("multi-digit2")           # a digit toggles its box, the pointer where it was
    assert after((PARTS,), "1", "2", "Down", "Down", "Down")[1] == held("multi-on-typed")
    assert after((PARTS,), "1", "2", "Down", "Down", "Down", "Down")[1] == held("multi-on-submit")
    assert after((PARTS,), "1", "2", *["Down"] * 9)[1] == held("multi-on-submit")   # Down stops at the last row
    dialog, _ = after((PARTS,), "2", "1", *["Down"] * 4, "Enter")    # Enter on `Submit`: answered, with no review
    assert (dialog.done, dialog.review, dialog.answers) == ("submitted", None, {PARTS.question: "Footer, Header"})
    assert after(MIXED)[1] == held("form-multi-q1")
    assert after(MIXED, "1", "2", *["Down"] * 4)[1] == held("form-multi-on-next")
    assert after(MIXED, "1", "2", *["Down"] * 4, "Enter")[1] == held("form-multi-q2")
    dialog, lines = after(MIXED, "1", "2", *["Down"] * 4, "Enter", "Enter")
    assert lines == held("form-multi-review") and dialog.done is None
    dialog.key("Down")
    assert read_tabs(dialog.lines()).submit == 2
    dialog.key("Up")
    dialog.key("Enter")
    assert (dialog.done, dialog.answers) == ("submitted", {PARTS.question: "Header, Footer", SIZE.question: "Small"})
    # and a form of three that take one each, to its review
    assert after(FORM)[1] == held("form-q1")
    assert after(FORM, "Enter")[1] == held("form-after1")
    assert after(FORM, "Enter", "Enter", "Down", "Enter")[1] == held("form-review-answered")
    one, lines = after((WAY,), "Down", "Down", "Down")               # one question that takes one: no line of tabs
    assert lines == held("single-typed-empty")
    one.key("Up")
    one.key("Enter")
    assert (one.done, one.answers) == ("submitted", {WAY.question: "Replace"})


def test_the_earlier_dialog_is_read_as_before_beside_the_later_one():
    # The two layouts on one reader: what 2.1.329 drew is no dialog of 2.1.346's, and the other way about.
    earlier = claudeboxes.dialog(WAY.question, WAY.header, list(WAY.options), width=WIDTH)
    later = claudeboxes.dialog_346(WAY.question, WAY.header, list(WAY.options), width=WIDTH)
    old, new = read_box(earlier), read_box(later)
    assert fits(old, WAY) is None and fits(new, WAY) is None
    assert (old.typed, old.chat, new.typed, new.chat) == (3, 4, 3, None)
    assert [row.text for row in old.rows] == [row.text for row in new.rows] and old.prompt == new.prompt
    # a screen that holds both shows the one that stands last, which is the live one
    assert read_box([*earlier, "", *later]).chat is None and read_box([*later, "", *earlier]).chat == 4
    mixed = [later[0], later[1], *earlier[2:]]                       # 2.1.346's header over 2.1.329's lines
    assert read_box(mixed) is None
    mixed = [earlier[0], earlier[1], *later[2:]]
    assert read_box(mixed) is None


@pytest.mark.parametrize("name", sorted(SCREENS))
def test_no_screen_that_a_capture_is_one_line_away_from_makes_either_reader_fail(name):
    # A reader that raised would take the look for a failure of its own: each of these is read, or is not a dialog.
    lines = screen(name)
    for at in range(len(lines)):
        for other in ([*lines[:at], *lines[at + 1:]], [*lines[:at], "", *lines[at + 1:]],
                      [*lines[:at], lines[at], *lines[at:]], [*lines[:at], lines[at].lstrip(), *lines[at + 1:]],
                      [*lines[:at], "x", *lines[at + 1:]], [*lines[:at], "", *lines[at:]], lines[:at]):
            assert isinstance(read_box(other), (claudebox.Box, type(None)))
            assert isinstance(read_tabs(other), (claudebox.Tabs, type(None)))
