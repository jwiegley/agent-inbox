"""Claude Code's dialog of a question that takes several options, as a terminal shows it (`executors.claudebox`'s
`Checks`; CC-179): read from screens that tmux captured of a real dialog on 2026-12-09 (Claude Code 2.1.336, 108
columns, a script driving it with made-up words), kept in `fixtures/claude_checks.json` from the rule over the line
of tabs down, the pane's own name replaced. And the fixture fleet's drawing of that dialog
(`devfleet.choicepanes.Dialog`), which the tests' panes use too, held to every one of those screens, key by key."""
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
         ("Beta ledger", "A made-up second option of the test."), ("Gamma index", "A made-up third option of the test.")]
TWO = [("Plain", "A made-up first option of the second question."),
       ("Striped", "A made-up second option of the second question.")]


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
    # labels that hold the join's own comma: read where one reading is all there is, and else not at all
    comma = Question("Which?", "H", (("Yes, now", None), ("No", None), ("Yes", None), ("now", None)), True)
    assert joined_of(squeezed("No, Yes"), comma) == "No, Yes"
    assert joined_of(squeezed("Yes, now"), comma) is None            # one option's label, or two options'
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
    assert len(steps(run)) >= 11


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
