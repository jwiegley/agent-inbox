"""Claude Code's dialog of a question that takes several options, as a terminal shows it (`executors.claudebox`'s
`Checks`; CC-179): read from screens that tmux captured of a real dialog on 2026-12-09 (Claude Code 2.1.336, 108
columns, a script driving it with made-up words), kept in `fixtures/claude_checks.json` from the rule over the line
of tabs down, the pane's own name replaced. And the fixture fleet's drawing of that dialog
(`devfleet.choicepanes.Dialog`), which the tests' panes use too, held to every one of those screens, key by key."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.devfleet.choicepanes import Dialog
from agent_inbox.executors import claudebox
from agent_inbox.executors.claudebox import ACTION, fits_checks, joined, joined_of, read_tabs, reviewed
from agent_inbox.executors.pibox import squeezed
from agent_inbox.readers.claudenative import Question

FIXTURES = Path(__file__).parent / "fixtures"
SCREENS = json.loads((FIXTURES / "claude_checks.json").read_text())
OLDER = json.loads((FIXTURES / "claude_boxes.json").read_text())    # Claude Code 2.1.329's, 200 columns
FOUR = [("Alpha notes", "A made-up first option of the test, with one line of description under it."),
        ("Beta ledger", "A made-up second option of the test, with a description long enough to wrap onto a second "
                        "line of the dialog at this width."),
        ("Gamma index", "A made-up third option of the test."),
        ("None of these", "A made-up fourth option of the test.")]
THREE = [("Alpha notes", "A made-up first option of the test."),
         ("Beta ledger", "A made-up second option of the test."),
         ("Gamma index", "A made-up third option of the test.")]
TWO = [("Plain", "A made-up first option of the second question."),
       ("Striped", "A made-up second option of the second question.")]


LONG = ("Gamma index of the made-up fixture, whose label runs on and on past the width of this pane so that it "
        "wraps onto a second line here")


def asks(question, header, options, many=True):
    return {"question": question, "header": header, "multiSelect": many,
            "options": [{"label": label, "description": description} for label, description in options]}


RUNS = {
    "run1": [asks("TEST DIALOG TRV5519: do not answer. A script drives this box for a few seconds and cancels it. "
                  "Which made-up fixtures would be kept?", "TRV5519", FOUR)],
    "run2": [asks("TEST DIALOG WQM3071: do not answer. A script checks some boxes and submits this within a few "
                  "seconds. Which made-up fixtures would be kept?", "WQM3071", FOUR)],
    "run3": [asks("TEST FORM HJK6428, first of two: do not answer. A script checks two boxes here and goes on. "
                  "Which made-up fixtures would be kept?", "HJK6428", THREE),
             asks("TEST FORM HJK6428, second of two: do not answer. Which made-up colour would the fixture take?",
                  "Colour", TWO, many=False)],
    # run4: boxes checked and unchecked again, and Submit with none checked; a label that holds double quotes
    "run4": [asks("TEST DIALOG SVB2756: do not answer. A script checks and unchecks boxes here, then tries Submit "
                  "with none checked. Which made-up fixtures would be kept?", "SVB2756",
                  [("Alpha notes", "A made-up first option of the test."),
                   ('Beta "quoted" ledger', "A made-up second option of the test, whose label holds double quotes."),
                   ("Gamma index", "A made-up third option of the test.")])],
    # run8: labels that hold double quotes, one a comma too, checked and submitted
    "run8": [asks("TEST DIALOG XEM1193: do not answer. A script checks two boxes and submits. Which made-up "
                  "fixtures would be kept?", "XEM1193",
                  [('Alpha "quoted" notes', "A made-up first option, whose label holds double quotes."),
                   ('Beta, with a comma and "quotes"',
                    "A made-up second option, whose label holds a comma and double quotes."),
                   ("Gamma index", "A made-up third option of the test.")])],
    # run5: a form whose LAST question takes several, with a label long enough to wrap, which holds a comma
    "run5": [asks("TEST FORM PLD9034, first of two: do not answer. Which made-up colour would the fixture take?",
                  "PLD9034", [("Plain", "A made-up first option of the first question."),
                              ("Striped", "A made-up second option of the first question.")], many=False),
             asks("TEST FORM PLD9034, second of two: do not answer. A script checks two boxes here and submits. "
                  "Which made-up fixtures would be kept?", "Fixtures",
                  [("Alpha notes", "A made-up first option of the test."),
                   ("Beta ledger", "A made-up second option of the test."),
                   (LONG, "A made-up third option of the test, under a label that wraps.")])],
}


def question(asked):
    return Question(asked["question"], asked["header"],
                    tuple((one["label"], one["description"]) for one in asked["options"]), asked["multiSelect"])


def read(name):
    return read_tabs([line.rstrip() for line in SCREENS[name]])


def steps(run):
    return sorted(name for name in SCREENS if name.startswith(run))


# The captures, read.

@pytest.mark.parametrize("name,ticked,checked,pointed", [
    ("run2-00-start", False, (), 1), ("run2-01-1", True, (1,), 1), ("run2-02-Down", True, (1,), 2),
    ("run2-03-Space", True, (1, 2), 2), ("run2-05-Space", True, (1, 2, 3), 3), ("run2-07-Enter", True, (1, 2, 3, 4), 4),
    ("run2-08-Down", True, (1, 2, 3, 4), 5), ("run2-09-Down", True, (1, 2, 3, 4), ACTION),
    ("run1-07-Down", True, (2,), 6), ("run1-13-Escape-end", True, (2,), ACTION),
])
def test_a_dialog_of_one_question_that_takes_several_is_read_with_its_boxes_and_its_pointer(name, ticked, checked,
                                                                                         pointed):
    asked = question(RUNS[name[:4]][0])
    tabs = read(name)
    assert tabs.headers == ((asked.header, ticked),) and tabs.box is None and tabs.review is None
    checks = tabs.checks
    assert (checks.checked(), checks.highlighted(), checks.action) == (checked, pointed, "Submit")
    assert (checks.typed, checks.chat, checks.typed_checked, checks.typed_text) == (5, 6, False, None)
    assert [row.number for row in checks.rows] == [1, 2, 3, 4] and fits_checks(checks, asked) is None
    assert checks.rows[1].text == squeezed(FOUR[1][0] + FOUR[1][1])  # a description that wraps, whole
    assert claudebox.headed(tabs, (asked,))


@pytest.mark.parametrize("name,ticked,checked,pointed", [
    ("run3-00-start", False, (), 1), ("run3-01-3", True, (3,), 1), ("run3-02-1", True, (1, 3), 1),
    ("run3-03-Up", True, (1, 3), 4), ("run3-10-Down", True, (1, 3), ACTION),
])
def test_a_forms_tab_of_boxes_is_read_with_the_row_that_goes_on(name, ticked, checked, pointed):
    first, second = map(question, RUNS["run3"])
    tabs = read(name)
    assert tabs.headers == ((first.header, ticked), (second.header, False))
    assert (tabs.checks.checked(), tabs.checks.highlighted(), tabs.checks.action) == (checked, pointed, "Next")
    assert fits_checks(tabs.checks, first) is None and fits_checks(tabs.checks, second) == "question"


def test_the_next_tab_and_the_reviews_are_read_as_2_1_336_draws_them():
    first, second = map(question, RUNS["run3"])
    tab = read("run3-11-Enter")                                      # the second question, which takes one
    assert tab.headers == ((first.header, True), (second.header, False)) and tab.checks is None
    assert claudebox.shown_tab(tab, (first, second)) == 1
    review = read("run3-12-Enter")                                   # with `Ready to submit your answers?`
    assert review.submit == 1 and review.headers == ((first.header, True), (second.header, True))
    assert reviewed(review, (first, second)) == ("Gamma index, Alpha notes", "Plain")   # as they were checked
    only = question(RUNS["run2"][0])
    review = read("run2-10-Enter")
    assert review.submit == 1 and reviewed(review, (only,)) == (joined(label for label, _ in FOUR),)
    assert review.review[0][1] == squeezed("Alpha notes, Beta ledger, Gamma index, None of these")


def test_the_reviews_of_2_1_329_which_have_no_such_line_are_read_still():
    for name in ("two-review", "multi-review"):
        tabs = read_tabs([line.rstrip() for line in OLDER[name]])
        assert tabs.review is not None and tabs.submit == 1, name
    ready = [line.rstrip() for line in SCREENS["run2-10-Enter"]]
    at = ready.index(claudebox.READY)
    assert read_tabs(ready[:at + 1] + ready[at + 2:]).review is None   # the line with no blank line under it
    assert read_tabs(ready[:at] + ["Ready?"] + ready[at + 1:]).review is None


def test_the_dialog_of_boxes_that_2_1_329_drew_is_read_too():
    days = Question("Which days for the self-test?", "Days",
                    (("Monday", "Run the self-test on Monday."), ("Tuesday", "Run the self-test on Tuesday."),
                     ("Wednesday", "Run the self-test on Wednesday.")), True)
    for name, checked, pointed in (("multi-1", (), 1), ("multi-ticked", (1,), 1), ("multi-submit", (1,), ACTION)):
        tabs = read_tabs([line.rstrip() for line in OLDER[name]])
        assert (tabs.checks.checked(), tabs.checks.highlighted()) == (checked, pointed), name
        assert fits_checks(tabs.checks, days) is None                # a question on one line, behind no bar


def test_a_label_long_enough_to_wrap_is_read_whole_and_the_last_tab_of_a_form_says_submit():
    first, second = map(question, RUNS["run5"])
    tabs = read("run5-03-3")
    assert tabs.headers == ((first.header, True), (second.header, True)) and tabs.checks.action == "Submit"
    assert (tabs.checks.checked(), tabs.checks.highlighted()) == ((2, 3), 1)
    assert tabs.checks.rows[2].text == squeezed(LONG) + squeezed(second.options[2][1])   # label, then description
    assert fits_checks(tabs.checks, second) is None
    assert read("run5-00-start").checks is None and claudebox.shown_tab(read("run5-00-start"), (first, second)) == 0
    review = read("run5-08-Enter")                                   # the answer wraps, and its label is quoted
    assert review.submit == 1 and reviewed(review, (first, second)) == ("Plain", f'Beta ledger, "{LONG}"')
    assert joined(["Beta ledger", LONG]) == f'Beta ledger, "{LONG}"'


def test_labels_that_hold_double_quotes_are_reviewed_and_recorded_as_their_json_strings():
    asked = question(RUNS["run8"][0])
    said = '"Alpha \\"quoted\\" notes", "Beta, with a comma and \\"quotes\\""'   # the record's string, as captured
    assert joined(label for label, _ in asked.options[:2]) == said
    assert [read(name).checks.checked() for name in steps("run8")[:-1]] == [(), (1,), (1, 2)] + [(1, 2)] * 4
    assert fits_checks(read("run8-02-2").checks, asked) is None
    review = read("run8-07-Enter")
    assert review.submit == 1 and review.review == ((squeezed(asked.question), squeezed(said)),)
    assert reviewed(review, (asked,)) == (said,)
    assert sum(line == "   \u2192 " + said for line in SCREENS["run8-07-Enter"]) == 1   # the line itself


def test_boxes_unchecked_again_empty_the_tabs_box_and_a_review_of_nothing_checked_is_no_review():
    asked = question(RUNS["run4"][0])
    states = [(read(name).headers[0][1], read(name).checks.checked()) for name in steps("run4")[:-1]]
    assert states == [(False, ()), (True, (1,)), (False, ()), (False, ()), (True, (2,)), (False, ()), (False, ()),
                      (False, ()), (False, ())]
    assert fits_checks(read("run4-04-Space").checks, asked) is None  # a label with double quotes is read as drawn
    empty = read("run4-09-Enter")                                    # Submit with none checked: Claude Code lets it
    assert empty.headers == ((asked.header, False),) and (empty.review, empty.submit, empty.checks) == (None, None,
                                                                                                         None)
    assert any("You have not answered all questions" in line for line in SCREENS["run4-09-Enter"])
    # Nor is a review that says so in no words: one with no question at all, and one whose question has no answer
    lines = [line.rstrip() for line in SCREENS["run4-09-Enter"]]
    at = next(index for index, line in enumerate(lines) if "You have not answered" in line)
    bare = read_tabs(lines[:at] + lines[at + 2:])
    assert lines[at + 2:at + 4] == ["", claudebox.READY] and (bare.headers, bare.review, bare.submit) == (
        empty.headers, None, None)
    whole = [line.rstrip() for line in SCREENS["run5-08-Enter"]]
    given = [index for index, line in enumerate(whole) if line.startswith("   ")]
    assert len(given) == 3 and read_tabs(whole).review is not None      # `Plain`, and the answer of two lines
    unanswered = read_tabs(whole[:given[1]] + whole[given[2] + 1:])
    assert unanswered.headers == read_tabs(whole).headers and (unanswered.review, unanswered.submit) == (None, None)


def test_a_dialog_of_boxes_whose_options_have_no_descriptions_is_read_as_boxes_and_not_as_one_choice():
    bare = asks("Which of the made-up fixtures shall the index keep, of the three that the bench left behind?",
                "Fixtures", [("Alpha notes", None), ("Beta ledger", None), ("Gamma index", None)])
    dialog = Dialog([bare], width=108)
    dialog.key("2")
    tabs = read_tabs(dialog.lines())
    assert tabs.box is None and tabs.checks.checked() == (2,) and fits_checks(tabs.checks, question(bare)) is None
    assert claudebox._dialog("", dialog.lines()[2:]) is not None     # which the reader of one choice would take
    # And in a capture's own shape: the real screen of run2 with its descriptions' lines taken out (no capture
    # holds a dialog of boxes whose options have none)
    real = [line.rstrip() for line in SCREENS["run2-02-Down"]]
    cut = [line for line in real if not line.startswith(" " * 9)]
    assert len(real) - len(cut) == 5                                 # the four descriptions, one of two lines
    asked = dataclasses.replace(question(RUNS["run2"][0]), options=tuple(
        (label, None) for label, _ in question(RUNS["run2"][0]).options))
    tabs = read_tabs(cut)
    assert tabs.box is None and (tabs.checks.checked(), tabs.checks.highlighted()) == ((1,), 2)
    assert fits_checks(tabs.checks, asked) is None and fits_checks(read_tabs(real).checks, asked) == "options"
    assert claudebox._dialog("", cut[2:]) is not None


# What is not the question's dialog.

def test_a_dialog_of_boxes_is_held_to_its_question_its_options_its_typed_row_and_its_pointer():
    asked = question(RUNS["run2"][0])
    checks = read("run2-01-1").checks
    assert fits_checks(checks, asked) is None
    assert fits_checks(checks, question(RUNS["run1"][0])) == "question"
    for other in (asked.options[:3], (*asked.options[:3], ("None of those", asked.options[3][1])),
                  (*asked.options[:3], (asked.options[3][0], "Another description.")),
                  (asked.options[1], asked.options[0], *asked.options[2:]), (*asked.options, ("A fifth", None))):
        assert fits_checks(checks, Question(asked.question, asked.header, tuple(other), True)) == "options"
    lines = [line.rstrip() for line in SCREENS["run2-01-1"]]

    def with_line(old, new):
        assert sum(old in line for line in lines) == 1
        return read_tabs([line.replace(old, new) for line in lines])
    assert fits_checks(with_line("5. [ ] Type something", "5. [\u2714] Type something").checks, asked) == "typed"
    assert fits_checks(with_line("5. [ ] Type something", "5. [ ] words").checks, asked) == "typed"
    assert fits_checks(with_line("\u276f 1. [\u2714]", "  1. [\u2714]").checks, asked) == "pointer"
    assert fits_checks(with_line("  2. [ ]", "\u276f 2. [ ]").checks, asked) == "pointer"


@pytest.mark.parametrize("change", [
    lambda lines: lines[:-2],                                        # its foot off the screen
    lambda lines: [line for line in lines if "Chat about this" not in line],
    lambda lines: [line.replace("  3. [ ]", "  4. [ ]") for line in lines],          # a number out of its order
    lambda lines: [line.replace("     Submit", "     Send") for line in lines],
    lambda lines: [line.replace("  2. [ ] Beta", "  2. [x] Beta") for line in lines],
    lambda lines: [line.replace("  6. Chat", "  7. Chat") for line in lines],
    lambda lines: [line for line in lines if not line.startswith("\u2502")],          # no question
    lambda lines: [line for line in lines if "[ ]" not in line or "Type something" in line],   # no options
], ids=["no-foot", "no-chat", "numbers", "another-row", "another-box", "chat-number", "no-question", "no-options"])
def test_a_dialog_of_boxes_that_is_not_whole_or_in_its_form_is_not_read(change):
    lines = [line.rstrip() for line in SCREENS["run2-00-start"]]
    assert read_tabs(lines).checks is not None
    tabs = read_tabs(change(lines))
    assert tabs is not None and tabs.checks is None and tabs.box is None
    assert read_tabs(lines[2:]) is None                              # and with its top off the screen: no dialog


# The answer of several options.

def test_the_labels_of_the_options_checked_are_joined_in_the_order_given_and_read_back_so():
    asked = question(RUNS["run2"][0])
    assert joined(["Alpha notes", "Gamma index"]) == "Alpha notes, Gamma index"
    for labels in (["Gamma index", "Alpha notes"], ["Beta ledger"], [label for label, _ in FOUR]):
        assert joined_of(squeezed(joined(labels)), asked) == joined(labels)
    for line in ("Alpha notes, Alpha notes", "Alpha notes, Delta", "", "Alpha notes,", ", Alpha notes",
                 "Alpha notes; Gamma index", "Alpha"):
        assert joined_of(squeezed(line), asked) is None, line
    # a label that holds a comma stands between double quotes, so it is no two labels (a capture of 2026-12-09)
    comma = Question("Which?", "H", (("Yes, now", None), ("No", None), ("Yes", None), ("now", None)), True)
    assert joined(["Yes, now", "No"]) == '"Yes, now", No'
    assert joined_of(squeezed('"Yes, now", No'), comma) == '"Yes, now", No'
    assert joined_of(squeezed("Yes, now"), comma) == "Yes, now"      # the two options, each by its own label
    assert joined_of(squeezed('No, "Yes, now", now'), comma) == 'No, "Yes, now", now'
    # a label that holds a double quote stands as its JSON string too, each quote of its own behind a backslash
    # (run8); bare, as the dialog's row draws it, it is no answer's part
    quoted = Question("Which?", "H", (('Beta "quoted" ledger', None), ("No", None)), True)
    assert joined(['Beta "quoted" ledger', "No"]) == '"Beta \\"quoted\\" ledger", No'
    assert joined_of(squeezed('"Beta \\"quoted\\" ledger"'), quoted) == '"Beta \\"quoted\\" ledger"'
    assert joined_of(squeezed('Beta "quoted" ledger'), quoted) is None and joined_of("No", quoted) == "No"
    # how a label that holds a backslash, a line's end or white space at an end is written was never seen: a
    # line of one is not read
    for label in ("Back\\slash", "Two\nlines", "Tab\there", " led", "trailed "):
        assert not claudebox.joinable(label), label
        unknown = Question("Which?", "H", ((label, None), ("No", None)), True)
        assert joined_of(squeezed(label), unknown) is None and joined_of("No", unknown) == "No"
    assert all(claudebox.joinable(label) for label in ("Yes, now", 'Beta "quoted" ledger', "caf\u00e9 au lait"))
    # and two labels that differ by white space alone are one to a line that a pane may have wrapped anywhere
    alike = Question("Which?", "H", (("Go on", None), ("Goon", None), ("No", None)), True)
    assert joined_of(squeezed("Go on"), alike) is None and joined_of(squeezed("No"), alike) == "No"
    one = Question("Which?", "H", (("Alpha notes", None), ("Beta ledger", None)), False)
    review = read("run2-10-Enter")
    assert reviewed(review, (Question(RUNS["run2"][0]["question"], "WQM3071", one.options, False),)) is None


# The fixture fleet's drawing, held to every capture.

@pytest.mark.parametrize("run", sorted(RUNS))
def test_the_fixtures_dialog_draws_every_capture_line_for_line_under_the_keys_that_made_it(run):
    dialog = Dialog(RUNS[run], width=108)
    for name in steps(run):
        key = name.split("-", 2)[2]
        if key != "start":
            dialog.key({"Escape-end": "Escape"}.get(key, key))
        drawn = dialog.lines()
        if drawn[0] == "":                                           # the review stands a line lower in the pane
            drawn = drawn[1:]
        assert drawn == SCREENS[name][:-1], name                     # all but the pane's own last rule
    assert len(steps(run)) >= 8


def test_the_fixtures_dialog_gives_the_answers_in_the_order_of_the_checking_and_ends_as_the_real_one():
    dialog = Dialog(RUNS["run3"], width=108)
    for key in ("3", "1", "Up", "Up", "Up", "Up", "Down", "Down", "Down", "Down", "Enter", "Enter"):
        dialog.key(key)
    assert dialog.review == 1 and dialog.done is None
    dialog.key("Enter")
    assert dialog.done == "submitted" and dialog.answers == {
        RUNS["run3"][0]["question"]: "Gamma index, Alpha notes", RUNS["run3"][1]["question"]: "Plain"}
    again = Dialog(RUNS["run2"], width=108)
    for key in ("2", "2", "Space", "Down", "Enter"):                 # a box unchecked again; Space and Enter toggle
        again.key(key)
    assert again.checked == [[1, 2]] and not again.review
    again.key("1")
    assert again.checked == [[2]]
    for key in ("Down", "Down", "Down", "Down", "Enter", "Down", "Enter"):   # to Submit, the review, and Cancel
        again.key(key)
    assert again.done == "cancelled"
    quoted = Dialog(RUNS["run5"], width=108)                         # a label that holds a comma, as it is written
    for key in ("Enter", "2", "3", "Down", "Down", "Down", "Down", "Enter", "Enter"):
        quoted.key(key)
    assert quoted.done == "submitted" and quoted.answers == {
        RUNS["run5"][0]["question"]: "Plain", RUNS["run5"][1]["question"]: f'Beta ledger, "{LONG}"'}
    none = Dialog(RUNS["run4"], width=108)                           # and a Submit with none checked
    for key in ("1", "Space", "Down", "Down", "Down", "Down", "Enter", "Enter"):
        none.key(key)
    assert none.done == "submitted" and none.answers == {RUNS["run4"][0]["question"]: ""}


def test_the_fixture_holds_every_screen_of_the_six_captures():
    assert sorted({name.split("-")[0] for name in SCREENS}) == sorted(RUNS) and len(SCREENS) == 65
    assert [len(steps(run)) for run in sorted(RUNS)] == [14, 11, 13, 10, 9, 8]
