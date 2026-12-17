"""Claude Code's `AskUserQuestion` dialog as Claude Code 2.1.346 draws it (`executors.claudebox`, "The dialog as
Claude Code 2.1.346 draws it"; the contracts' C8.16): read from screens that tmux captured of a real dialog on
2026-12-16 (a scratch session's, 108 columns, `capture-pane -p`, made-up words), kept in
`fixtures/claude_dialog_346.json` from the rule over the dialog down, the pane's lines above it left out; the screen
`multi-after-submit` from what the session said of its answer down, without its last two lines, the session's own
status line and the line of its mode. And the drawings that the other tests and the fixture fleet use
(`tests.claudeboxes`, `devfleet.choicepanes`, `devfleet.panes.ask_screen`), held to those screens line for line.

A second set of captures of the same day, made the same way, closes what the first left open (John's J235): a
question of two paragraphs whose first label is too long for its row (`paragraphs-long-label`); Up on the first
row (`up-on-first`); a form whose LAST question takes several options (`form-last-multi-q1`, the page of its first
question, `form-last-multi-on-next` and `form-last-multi-review`); and the tool's refusal of a call with previews
(`preview-rejected`, the three lines of its error as the pane shows them). And six of a review of two answers with
its pointer moved (the audit's F8), in the order of the keys: `review-pointer-submit`; Down,
`review-pointer-cancel`; Down, `review-pointer-cancel-down`; Down, `review-pointer-cancel-again`; Up,
`review-pointer-cancel-up`; Up, `review-pointer-submit-up`."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.devfleet import choicepanes, panes
from agent_inbox.executors import claudebox, nativechecks, nativeform
from agent_inbox.executors.claudebox import (ACTION, asked_on, asks, fits, fits_checks, headed, read_box, read_tabs,
                                             reviewed, shown_tab)
from agent_inbox.executors.pibox import cells, squeezed
from agent_inbox.readers.claudenative import Asked, Question
from tests import claudeboxes

SCREENS = json.loads((Path(__file__).parent / "fixtures" / "claude_dialog_346.json").read_text())
WIDTH = 108  # the pane's, in every capture
RULE = "\u2500" * WIDTH
# The calls that the captures show, as the session was asked to make them. PLAN's question was asked for as two
# paragraphs, and the scratch session's model ran them together with nothing between (`entirely.Which`): it is
# ONE paragraph that wraps, and the capture `single-long` proves the wrapping of a question and no more. The
# question of two paragraphs, with the bar alone between them, is PARAGRAPHS', in `paragraphs-long-label`.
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
LAST = (SIZE, PARTS)  # the form whose last question takes several
PAIR = (SIZE, SHAPE)  # the form whose review the captures of its pointer show
# The question of two paragraphs, and its first label, long enough to go on at a second line of its row.
LABEL_FIRST, LABEL_LATER = ("Keep the old layout exactly as it stands today, with the footer that lists every "
                            "earlier test page"), "in the series"
LABEL = f"{LABEL_FIRST} {LABEL_LATER}"
PARAGRAPHS = Question(
    "We have two ways to finish the test page, and both keep the links that every reader of the series has come to "
    "rely on.\n\nWhich way should we take?", "Plan",
    ((LABEL, "The footer grows"), ("Replace it", "A clean start")), False)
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


def fleets(*questions: Question, keys: tuple = (), layout: str = panes.LAYOUT_346) -> tuple:
    """The fixture fleet's dialog of `questions` after `keys`, and its lines without the blank ones that fill the
    pane under its foot."""
    dialog = choicepanes.Dialog([call(one) for one in questions], WIDTH, layout)
    for key in keys:
        dialog.key(key)
    lines = dialog.lines()
    while lines[-1] == "":
        lines.pop()
    return dialog, lines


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
    # its question is ONE paragraph, the two that were asked for run together: no line holds the bar alone
    assert "entirely.Which" in PLAN.question and "  \u2502" not in screen("single-long")
    assert "  \u2502" in screen("paragraphs-long-label")              # as the capture of two paragraphs has one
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
        assert moved.split("\n")[len(said) + 1:-2] == held(name)     # its foot too, which says that Enter submits
        assert read_box(moved.split("\n")) == read_box(screen(name))
    assert panes.drawn(way, 2, "", WIDTH).split("\n")[-3] == panes.ASK_FOOTER_346   # and on an option, that it selects
    assert panes.labels(way) == {1: "Keep", 2: "Replace", 3: "Type something else"} and panes.input_row(way) == 3
    assert read_box(way.split("\n")).highlighted() == 1


# A question of several paragraphs, a label too long for its row, and Up on the first row (the second set).

def test_a_question_of_two_paragraphs_is_read_behind_its_bars_with_the_bar_alone_between_them():
    lines = screen("paragraphs-long-label")
    assert lines[1] == "  Ask \u00b7 Plan" and lines[3].startswith("  \u2502 We have two ways to finish")
    assert lines[4:7] == ["  \u2502 come to rely on.", "  \u2502", "  \u2502 Which way should we take?"]
    box = read_box(lines)
    assert (box.header, box.title, box.prompt) == ("Plan", "Plan", squeezed(PARAGRAPHS.question))
    assert box.question == PARAGRAPHS.question.replace("\n\n", " ")   # the break is a space, as a line's end is
    assert fits(box, PARAGRAPHS) is None
    assert (box.typed, box.chat, box.typed_text, box.highlighted()) == (3, None, None, 1)
    assert [row.number for row in box.rows] == [1, 2] and read_tabs(lines) is None
    assert fits(box, dataclasses.replace(PARAGRAPHS, question="Which way should we take?")) == "question"
    assert fits(box, dataclasses.replace(PARAGRAPHS, header="Other")) == "question"
    for other in ([*lines[:5], "", *lines[6:]],                      # a blank line where the bar alone stands
                  [*lines[:5], "\u2502", *lines[6:]],                # the bar out of the dialog's indent
                  [*lines[:5], "  \u2502x", *lines[6:]],             # a line behind no bar among those behind one
                  [*lines[:3], "  \u2502", "  \u2502", *lines[7:]]):  # bars alone: a question of no words
        assert read_box(other) is None, other
    bare = read_box([*lines[:6], "  \u2502", *lines[6:]])             # a second bar alone adds no word
    assert bare.prompt == box.prompt and fits(bare, PARAGRAPHS) is None


def test_a_label_too_long_for_its_row_is_its_options_all_the_same_and_says_that_it_may_go_on():
    lines = screen("paragraphs-long-label")
    assert lines[7:10] == [f"  \u276f 1. {LABEL_FIRST}", f"       {LABEL_LATER}", "       The footer grows"]
    assert len(lines[7]) == WIDTH - 3                                # the row's line is full to the edge of the wrap
    box = read_box(lines)
    first, second = box.rows
    assert first.text == squeezed(LABEL) + squeezed("The footer grows") and fits(box, PARAGRAPHS) is None
    # The screen does not say where the label ends: the row's line is the label as far as is known, and says so
    assert (first.label, first.description, first.whole) == (LABEL_FIRST, f"{LABEL_LATER} The footer grows", False)
    assert (second.label, second.description, second.whole) == ("Replace it", "A clean start", True)
    assert asked_on(box) is None                                     # so no question is made of the screen alone
    # the call whose label is the row's line and whose description is the rest draws the same row, and fits too
    split = ((LABEL_FIRST, f"{LABEL_LATER} The footer grows"), PARAGRAPHS.options[1])
    assert fits(box, dataclasses.replace(PARAGRAPHS, options=split)) is None
    for other in (((LABEL_FIRST, "The footer grows"), PARAGRAPHS.options[1]),             # words of the label gone
                  ((LABEL, None), PARAGRAPHS.options[1]),                                # the description gone
                  ((LABEL + " of ours", "The footer grows"), PARAGRAPHS.options[1])):
        assert fits(box, dataclasses.replace(PARAGRAPHS, options=other)) == "options", other
    # A label that ends at the edge over its description leaves the same doubt, and is not known whole either
    assert read_box([*lines[:8], *lines[9:]]).rows[0].whole is False
    assert read_box([*lines[:8], *lines[10:]]).rows[0].whole         # but one with no line under it is
    # The line is judged full by the pane's width, which the rule over the dialog gives: the first word under it
    # would have stood on it, with a space before it, in the columns left before the last three
    assert len(lines[8].split()[0]) == 2
    for cut, whole in ((102, True), (103, False), (105, False)):
        assert read_box([*lines[:7], lines[7][:cut], *lines[8:]]).rows[0].whole == whole, cut
    assert read_box(["\u2500" * (WIDTH + 3), *lines[1:]]).rows[0].whole   # a wider pane, where the word had room
    assert read_box(["\u2500" * (WIDTH - 1), *lines[1:]]).rows[0].whole is False
    assert read_box(lines) == read_box(["\u2500" * (WIDTH + 3), *lines[1:]])   # which is no part of what is compared
    # A row whose line is not full is known whole, with any number of lines of its description under it
    plan = read_box(screen("single-long"))
    assert all(row.whole for row in plan.rows) and plan.rows[0].description == PLAN.options[0][1]
    assert asked_on(plan) == PLAN
    # under a line of tabs the row says the same; and the earlier layout, whose edge no capture gives, is not judged
    tabbed = read_tabs(claudeboxes.tabbed_346([drawable(PARAGRAPHS), drawable(SIZE)], [False, False], 0, width=WIDTH))
    assert [row.whole for row in tabbed.box.rows] == [False, True]
    earlier = claudeboxes.dialog(WAY.question, WAY.header, list(WAY.options), width=WIDTH)
    old = read_box([*earlier[:6], "     " + "x" * (WIDTH - 5), "     more of it", *earlier[6:]])
    assert old.rows[0].whole and asked_on(old).options[0] == ("Keep", "x" * (WIDTH - 5) + " more of it The old layout")


def test_a_rows_line_is_full_by_its_cells_where_it_holds_characters_two_cells_wide():
    # A terminal wraps by cells, and a capture gives a character of two cells once (`pibox.cells`; the audit of
    # 2026-12-17, finding 2): a row's line with such characters is shorter in characters than it is wide. The
    # capture's own row, full to the edge, with letters of its label made characters as wide as they were.
    lines = screen("paragraphs-long-label")
    page, rocket = "\u9801", "\U0001F680"                            # each two cells: a CJK character, an emoji
    assert (cells(page), cells(rocket), cells(lines[7]), len(lines[8].split()[0])) == (2, 2, WIDTH - 3, 2)

    def wide(count: int, character: str = page) -> str:
        """The row's line with the first `count` pairs of the letters of `footer` each one `character`."""
        made = lines[7].replace("footer", character * count + "footer"[2 * count:])
        assert (cells(made), len(made)) == (WIDTH - 3, WIDTH - 3 - count)   # as wide as ever, in fewer characters
        return made

    def whole(row: str, under: str = lines[8]) -> bool:
        return read_box([*lines[:7], row, under, *lines[9:]]).rows[0].whole

    # However many of them it holds, the line is full, and the label may go on under it: by its characters the
    # line of three or more had room for the two letters of the word under it, and read as the label whole
    for count in (1, 2, 3):
        assert whole(wide(count)) is False, count
    assert whole(wide(3, rocket)) is False
    assert whole(lines[7].replace("footer", page * 3).replace("page", page * 2)) is False
    full = [*lines[:7], wide(3), *lines[8:]]
    assert asked_on(read_box(full)) is None                          # so no question is made of the screen alone
    label = LABEL.replace("footer", page * 3)                        # and the row is its option's all the same
    assert fits(read_box(full), dataclasses.replace(PARAGRAPHS, options=((label, "The footer grows"),
                                                                         PARAGRAPHS.options[1]))) is None
    # The edge is the same cell with them as without: the word had room in a line of 102 cells and not of 103
    for cut, known in ((3, True), (2, False), (1, False)):
        assert cells(wide(3)[:-cut]) == WIDTH - 3 - cut and whole(wide(3)[:-cut]) == known, cut
    # And the word under the row is as wide as its cells: one of two characters and four cells needs four
    under = lines[8].replace("in", page * 2, 1)
    assert under.split()[0] == page * 2 and len(under) == len(lines[8])
    for cut, known in ((100, True), (101, False), (102, False)):
        assert whole(lines[7][:cut], under) == known, cut
    assert whole(lines[7][:102]) and whole(lines[7][:101], under.replace(page * 2, page, 1))  # two cells, as `in`


def test_the_drawings_of_the_paragraphs_and_of_the_long_label_are_the_real_ones_line_for_line():
    assert claudeboxes.dialog_346(*drawable(PARAGRAPHS), width=WIDTH) == held("paragraphs-long-label")
    assert claudeboxes.dialog_346(*drawable(PARAGRAPHS), pointer=3, width=WIDTH) == held("up-on-first")
    assert fleets(PARAGRAPHS)[1] == held("paragraphs-long-label")    # the fixture fleet's dialog (`choicepanes`)
    said = panes._said("Said.")                                      # and its pane of one question (`panes.ask`)
    drawn = panes.ask_screen("Said.", PARAGRAPHS.header, PARAGRAPHS.question, PARAGRAPHS.options, WIDTH,
                             panes.LAYOUT_346)
    assert drawn.split("\n") == [*said, "", *held("paragraphs-long-label"), RULE, ""]
    assert panes.labels(drawn) == {1: LABEL_FIRST, 2: "Replace it", 3: "Type something else"}   # a row's line alone
    assert panes.input_row(drawn) == 3 and fits(read_box(drawn.split("\n")), PARAGRAPHS) is None
    # one paragraph on one line stands behind no bar, and an empty question draws one empty line
    assert panes.asked_346("Which way?", WIDTH) == ["  Which way?"] and panes.asked_346("", WIDTH) == ["  "]
    assert panes.asked_346("One.\n\nTwo.", WIDTH) == ["  \u2502 One.", "  \u2502", "  \u2502 Two."]


def test_up_on_the_first_row_took_the_pointer_round_to_the_last_and_the_drawings_do_the_same():
    before, after = screen("paragraphs-long-label"), screen("up-on-first")
    assert before[7].startswith("  \u276f 1. Keep") and after[7].startswith("    1. Keep")
    assert (before[12], after[12]) == ("    3. Type something else", "  \u276f 3. Type something else")
    assert [line for at, line in enumerate(after) if at not in (7, 12, 14)] == [
        line for at, line in enumerate(before) if at not in (7, 12, 14)]   # the one dialog, its pointer moved
    assert after[14] == claudeboxes.foot_346("enter to submit" + claudeboxes.EDIT_346)   # where Enter would submit
    box = read_box(after)
    assert (box.highlighted(), box.typed, box.chat, box.typed_text) == (3, 3, None, None)
    assert fits(box, PARAGRAPHS) is None and [row.text for row in box.rows] == [
        row.text for row in read_box(before).rows]
    # The fixture fleet's dialog: Up from the first row to the last, Down there stays, and Up again goes a row
    dialog, lines = fleets(PARAGRAPHS, keys=("Up",))
    assert lines == held("up-on-first") and dialog.pointer == 3
    assert fleets(PARAGRAPHS, keys=("Up", "Down", "Down"))[1] == held("up-on-first")
    assert [fleets(PARAGRAPHS, keys=keys)[0].pointer for keys in (("Up", "Up"), ("Up", "Up", "Up"), ("Up",) * 4)] == [
        2, 1, 3]
    assert fleets(PARAGRAPHS, keys=("Down", "Up", "Up"))[0].pointer == 3
    # and its pane of one question, whose marker `choose` moves by `moved`, and whose foot `drawn` draws
    assert [panes.moved(row, "Up", 3, True) for row in (1, 2, 3)] == [3, 1, 2]
    assert [panes.moved(row, "Down", 3, True) for row in (1, 2, 3)] == [2, 3, 3]
    assert [panes.moved(row, "Up", 4) for row in (1, 2, 4)] == [1, 1, 3]   # the earlier dialog's stops at both ends
    assert [panes.moved(row, "Down", 4) for row in (1, 3, 4)] == [2, 4, 4]
    said = panes._said("Said.")
    way = panes.ask_screen("Said.", PARAGRAPHS.header, PARAGRAPHS.question, PARAGRAPHS.options, WIDTH,
                           panes.LAYOUT_346)
    moved = panes.drawn(way, panes.moved(1, "Up", 3, True), "", WIDTH).split("\n")
    assert moved[len(said) + 1:-2] == held("up-on-first")
    # Under a line of tabs, and from the first of the boxes, no capture of 2.1.346 shows it: drawn alike, to the
    # typed answer's row, which under the boxes is not the last
    assert fleets(*FORM, keys=("Up",))[0].pointer == 4
    assert fleets(PARTS, keys=("Up",))[0].pointer == 4
    assert fleets(PARTS, keys=("Up", "Down"))[0].pointer == choicepanes.ACTION
    # The earlier dialog's tab of one choice stops at its first row, and its boxes go to the typed row, as captured
    assert fleets(WAY, keys=("Up",), layout=panes.LAYOUT_329)[0].pointer == 1
    assert fleets(PARTS, keys=("Up",), layout=panes.LAYOUT_329)[0].pointer == 4


def test_a_call_with_previews_is_refused_by_the_tool_and_no_dialog_with_previews_is_read():
    # The capture of the session's pane after it made the call with a preview on each option: no dialog was
    # drawn, and the tool's error says that it shows a label and a description alone.
    lines = screen("preview-rejected")
    assert "InputValidationError: Only an option's label and description are shown here, not previews." in lines[0]
    assert lines[2].strip() == "fields alone." and read_box(lines) is None and read_tabs(lines) is None
    # So no screen of 2.1.346 shows a question with previews, and one that showed a preview's box in the place
    # that the earlier dialog had it in, beside the first row, is no dialog that is read
    plain = held("single-long")
    boxed = [*plain[:7], plain[7].ljust(34) + "\u250c" + "\u2500" * 42 + "\u2510", *plain[8:]]
    assert read_box(plain) is not None and read_box(boxed) is None
    tabs = held("form-q1")
    boxed = [*tabs[:4], tabs[4].ljust(34) + "\u250c" + "\u2500" * 42 + "\u2510", *tabs[5:]]
    assert read_tabs(tabs).box is not None and read_tabs(boxed).box is None
    # nor the boxes of a question that takes several, under its header or under a line of tabs
    def no_tab(lines):
        return (read_tabs(lines).checks, read_tabs(lines).box) == (None, None)
    for name, read in (("multi", lambda lines: read_tabs(lines) is None), ("form-multi-q1", no_tab)):
        boxes = held(name)
        boxed = [*boxes[:4], boxes[4].ljust(34) + "\u250c" + "\u2500" * 42 + "\u2510", *boxes[5:]]
        assert read_tabs(boxes).checks is not None and read(boxed) and read_box(boxed) is None, name
    # The record's side: a call that gives its options previews is not the call of a dialog drawn without them,
    # whatever layout drew it, so that no key would go to the dialog of such a call were one ever pending
    with_previews = dataclasses.replace(PLAN, previews=("x = 1", "y = 2"))
    assert fits(read_box(plain), PLAN) is None and fits(read_box(plain), with_previews) == "options"
    assert fits(read_box(plain), dataclasses.replace(PLAN, previews=(None, "y = 2"))) == "options"   # one of them
    tab = dataclasses.replace(read_tabs(tabs).box, header="Color")
    assert fits(tab, COLOR) is None and fits(tab, dataclasses.replace(COLOR, previews=("a", "b", "c"))) == "options"
    assert shown_tab(read_tabs(tabs), (dataclasses.replace(COLOR, previews=("a", "b", "c")), SIZE, SHAPE)) is None
    # The earlier layout's dialog with previews is read as before, and is its call's
    old = read_box(claudeboxes.preview_dialog(PLAN.question, PLAN.header, list(PLAN.options), ["x = 1", "y = 2"],
                                              width=WIDTH))
    assert old.preview and fits(old, with_previews) is None and fits(old, PLAN) == "options"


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


def test_the_reviews_pointer_is_read_on_either_row_and_goes_round_at_both_ends():
    on_submit, on_cancel = read_tabs(screen("review-pointer-submit")), read_tabs(screen("review-pointer-cancel"))
    assert screen("review-pointer-submit")[6:8] == ["  \u276f 1. Submit answers", "    2. Cancel"]
    assert screen("review-pointer-cancel")[6:8] == ["    1. Submit answers", "  \u276f 2. Cancel"]
    assert (on_submit.submit, on_cancel.submit) == (1, 2) and on_cancel.by_header
    assert on_cancel.headers == on_submit.headers == (("Size", True), ("Shape", True))
    assert on_cancel.review == on_submit.review == (("Size", "Small"), ("Shape", "Square"))
    assert reviewed(on_cancel, PAIR) == reviewed(on_submit, PAIR) == ("Small", "Square")
    assert [line for at, line in enumerate(screen("review-pointer-cancel")) if at not in (6, 7)] == [
        line for at, line in enumerate(screen("review-pointer-submit")) if at not in (6, 7)]
    # The keys, as they were pressed: Down from `Cancel` went round to `Submit answers`; Down again, to `Cancel`;
    # Up from there, to `Submit answers`; and Up from `Submit answers` went round to `Cancel`.
    assert screen("review-pointer-cancel-down") == screen("review-pointer-submit")
    assert screen("review-pointer-cancel-again") == screen("review-pointer-cancel")
    assert screen("review-pointer-cancel-up") == screen("review-pointer-submit")
    assert screen("review-pointer-submit-up") == screen("review-pointer-cancel")
    # The tests' own drawing of the review, and the fixture fleet's dialog key by key
    pair = [drawable(SIZE), drawable(SHAPE)]
    for pointer, name in ((1, "review-pointer-submit"), (2, "review-pointer-cancel")):
        assert claudeboxes.review_346(pair, [True, True], ["Small", "Square"], pointer=pointer,
                                      width=WIDTH) == held(name)
    assert fleets(*PAIR, keys=("Enter", "Enter"))[1] == held("review-pointer-submit")
    pressed = ["Enter", "Enter"]
    for key, name in (("Down", "review-pointer-cancel"), ("Down", "review-pointer-cancel-down"),
                      ("Down", "review-pointer-cancel-again"), ("Up", "review-pointer-cancel-up"),
                      ("Up", "review-pointer-submit-up")):
        pressed.append(key)
        assert fleets(*PAIR, keys=pressed)[1] == held(name), name
    dialog = fleets(*PAIR, keys=pressed)[0]
    assert dialog.review == 2 and dialog.done is None
    dialog.key("Enter")                                              # on `Cancel`: dismissed, and nothing submitted
    assert dialog.done == "cancelled"
    # the earlier review stops at its ends, as before
    assert [fleets(*PAIR, keys=("Enter", "Enter", *more), layout=panes.LAYOUT_329)[0].review
            for more in (("Down", "Down"), ("Up",), ("Down", "Up", "Up"))] == [2, 1, 1]


def test_what_is_out_of_the_reviews_form_is_not_read_as_one():
    lines = held("form-review-answered")
    both = [line.replace("  2. Cancel", "\u276f 2. Cancel") for line in lines]   # made up: a pointer on both rows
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
    assert fits_checks(checks, PARTS) is None and claudebox.action_of((PARTS,), 0, checks) == checks.action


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
    assert fits_checks(first.checks, PARTS) is None and claudebox.action_of(MIXED, 0, first.checks) == "Next"
    after = read_tabs(screen("form-multi-on-next"))
    assert after.headers == (("Parts", True), ("Size", False))       # ticked once a box is checked
    assert (after.checks.checked(), after.checks.highlighted()) == ((1, 2), ACTION)
    second = read_tabs(screen("form-multi-q2"))
    assert second.checks is None and shown_tab(second, MIXED) == 1
    review = read_tabs(screen("form-multi-review"))
    assert screen("form-multi-review")[3:5] == ["  Parts:  Header, Footer", "  Size:   Small"]
    assert review.review == (("Parts", "Header,Footer"), ("Size", "Small")) and review.submit == 1
    assert reviewed(review, MIXED) == ("Header, Footer", "Small")


def test_a_forms_last_step_of_boxes_has_the_row_next_too_and_enter_on_it_opened_the_review():
    first = read_tabs(screen("form-last-multi-q1"))                  # the page of the first question, before a key
    assert first.headers == (("Size", False), ("Parts", False)) and shown_tab(first, LAST) == 0
    lines = screen("form-last-multi-on-next")
    assert lines[1] == "  Ask  Size \u2714   Parts \u2714   Submit" and lines[8] == "    3. [\u2714] Sidebar"
    assert lines[11] == "  \u276f    Next"                            # at the LAST question: `Next`, not `Submit`
    assert lines[13] == claudeboxes.foot_346("enter to confirm")
    tabs = read_tabs(lines)
    assert tabs.headers == (("Size", True), ("Parts", True)) and headed(tabs, LAST) and read_box(lines) is None
    checks = tabs.checks
    assert (checks.action, checks.ends, checks.submits, checks.chat) == ("Next", "Next", False, None)
    assert (checks.checked(), checks.highlighted(), checks.typed) == ((3,), ACTION, 4)
    assert fits_checks(checks, PARTS) is None and claudebox.action_of(LAST, 1, checks) == "Next"
    # and Enter on it opened the review, which names the two by their headers
    review = read_tabs(screen("form-last-multi-review"))
    assert screen("form-last-multi-review")[3:8] == ["  Size:   Small", "  Parts:  Sidebar", "",
                                                     "  \u276f 1. Submit answers", "    2. Cancel"]
    assert review.headers == (("Size", True), ("Parts", True)) and review.by_header and review.submit == 1
    assert review.review == (("Size", "Small"), ("Parts", "Sidebar")) and reviewed(review, LAST) == ("Small", "Sidebar")


def test_the_row_under_the_boxes_is_held_to_the_word_that_its_place_and_its_version_have():
    later = read_tabs(screen("form-last-multi-on-next")).checks       # 2.1.346, a form's last step: `Next`
    lone = read_tabs(screen("multi")).checks                         # 2.1.346, ONE question: `Submit`, which answers
    step = read_tabs(screen("form-multi-q1")).checks                 # 2.1.346, a step that another follows: `Next`
    earlier, drawn = fleets(SIZE, PARTS, keys=("Enter",), layout=panes.LAYOUT_329)
    old = read_tabs(drawn).checks                                    # 2.1.336, a form's last step: `Submit`
    one = read_tabs(fleets(PARTS, layout=panes.LAYOUT_329)[1]).checks   # 2.1.336, ONE question: `Submit`, and a review
    assert [(checks.action, checks.ends, checks.submits) for checks in (later, lone, step, old, one)] == [
        ("Next", "Next", False), ("Submit", "Submit", True), ("Next", "Next", False), ("Submit", "Submit", False),
        ("Submit", "Submit", False)]
    assert claudebox.action_of(LAST, 1, later) == "Next" and claudebox.action_of((PARTS,), 0, lone) == "Submit"
    assert claudebox.action_of(MIXED, 0, step) == "Next" and claudebox.action_of(LAST, 1, old) == "Submit"
    assert claudebox.action_of((PARTS,), 0, one) == "Submit" and claudebox.action_of(MIXED, 0, old) == "Next"
    # What reads a step for its keys takes the row that the dialog's version has there, and no other
    asked = Asked("toolu_q", 0.0, LAST)

    def looked(lines):
        return ["0 0 %1", *lines]                                    # a look's lines: the pane's flags and its screen

    def swapped(lines, word, other):
        return [line.replace(f"    {word}", f"    {other}") if line.strip("\u276f ") == word else line
                for line in lines]
    real = screen("form-last-multi-on-next")
    assert nativechecks._seen(looked(real), asked, 1) == (later, None)
    assert nativeform._claude_seen(real, asked).unfit is None and nativeform._claude_seen(real, asked).at == 1
    submit = swapped(real, "Next", "Submit")                         # as the earlier dialog had it: not this one's
    assert read_tabs(submit).checks.action == "Submit"
    assert nativechecks._seen(looked(submit), asked, 1) == (None, "other_box")
    assert nativeform._claude_seen(submit, asked).unfit == "other_box"
    assert nativechecks._seen(looked(drawn), asked, 1) == (old, None)   # the earlier dialog, with its own row
    assert nativeform._claude_seen(drawn, asked).unfit is None
    nexts = swapped(drawn, "Submit", "Next")
    assert read_tabs(nexts).checks.action == "Next"
    assert nativechecks._seen(looked(nexts), asked, 1) == (None, "other_box")
    assert nativeform._claude_seen(nexts, asked).unfit == "other_box"
    # and the dialog of ONE question of 2.1.346's with `Next` under its boxes is none that is known
    alone = Asked("toolu_q", 0.0, (PARTS,))
    assert nativechecks._seen(looked(screen("multi")), alone)[0] == lone
    assert nativechecks._seen(looked(swapped(screen("multi"), "Submit", "Next")), alone) == (None, "other_box")
    assert earlier.review is None and earlier.tab == 1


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
    # a form whose LAST question takes several: `Next` there too, and Enter on it opens the review
    assert after(LAST)[1] == held("form-last-multi-q1")
    assert after(LAST, "Enter", "3", *["Down"] * 4)[1] == held("form-last-multi-on-next")
    dialog, lines = after(LAST, "Enter", "3", *["Down"] * 4, "Enter")
    assert lines == held("form-last-multi-review") and dialog.done is None
    dialog.key("Enter")
    assert (dialog.done, dialog.answers) == ("submitted", {SIZE.question: "Small", PARTS.question: "Sidebar"})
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


def test_a_screen_that_mixes_the_two_layouts_under_a_line_of_tabs_is_read_as_neither():
    def nothing(lines):
        tabs = read_tabs(lines)                                      # the line of tabs, and nothing under it
        return tabs is not None and (tabs.box, tabs.checks, tabs.review, tabs.submit) == (None, None, None, None)
    earlier_form = [(one.question, one.header, list(one.options), []) for one in FORM]
    later_form = [drawable(one) for one in FORM]
    earlier = claudeboxes.tabbed(earlier_form, [False] * 3, 0, width=WIDTH)
    later = claudeboxes.tabbed_346(later_form, [False] * 3, 0, width=WIDTH)
    assert shown_tab(read_tabs(earlier), FORM) == 0 and shown_tab(read_tabs(later), FORM) == 0
    assert read_tabs(earlier).box.chat == 5 and read_tabs(later).box.chat is None
    assert nothing([later[0], later[1], *earlier[2:]])               # 2.1.346's line of tabs over 2.1.329's tab
    assert nothing([earlier[0], earlier[1], *later[2:]])             # and the other way about
    # the two reviews
    earlier_review = claudeboxes.review(earlier_form, [True] * 3, ["Red", "Small", "Circle"], width=WIDTH)
    later_review = held("form-review-answered")
    assert reviewed(read_tabs(earlier_review), FORM) == reviewed(read_tabs(later_review), FORM) == (
        "Red", "Small", "Circle")
    assert nothing([later_review[0], later_review[1], *earlier_review[2:]])
    assert nothing([earlier_review[0], earlier_review[1], *later_review[2:]])
    # and the two dialogs of boxes, under a line of tabs and under 2.1.346's header of one question
    old_boxes, new_boxes = fleets(*MIXED, layout=panes.LAYOUT_329)[1], held("form-multi-q1")
    assert read_tabs(old_boxes).checks.chat == 5 and read_tabs(new_boxes).checks.chat is None
    assert nothing([new_boxes[0], new_boxes[1], *old_boxes[2:]])
    assert nothing([old_boxes[0], old_boxes[1], *new_boxes[2:]])
    one_old, one_new = fleets(PARTS, layout=panes.LAYOUT_329)[1], held("multi")
    assert read_tabs(one_old).checks is not None and read_tabs(one_new).checks.submits
    assert read_tabs([one_new[0], one_new[1], *one_old[2:]]) is None   # that header over anything but its own boxes
    assert nothing([one_old[0], one_old[1], *one_new[2:]])
    # a screen that holds both shows the one that stands last, which is the live one
    assert read_tabs([*earlier, "", *later]).box.chat is None and read_tabs([*later, "", *earlier]).box.chat == 5
    assert read_box([later[0], later[1], *earlier[2:]]) is None
    assert read_box([earlier[0], earlier[1], *later[2:]]) is None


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
