"""Claude Code's `AskUserQuestion` dialog as a terminal shows it (`executors.claudebox`; the contracts' C8.16): read
from screens that tmux captured of a real dialog (Claude Code 2.1.329, a scratch session's, 200 columns), kept in
`fixtures/claude_boxes.json` as they were but for the id of the session that asked."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.executors.claudebox import BAR, POINTER, Box, Tabs, fits, read_box, read_tabs, reviewed, shown_tab
from agent_inbox.executors.pibox import squeezed
from agent_inbox.readers.claudenative import Question
from tests import claudeboxes

SCREENS = json.loads((Path(__file__).parent / "fixtures" / "claude_boxes.json").read_text())
COLOUR = Question("Which colour for the self-test?", "Colour",
                  (("Red", "Use red for the self-test."), ("Green", "Use green for the self-test."),
                   ("Blue", "Use blue for the self-test.")), False)
BANNER = Question(
    "Which colour should the self-test use for its long banner, given that the banner is drawn across the whole "
    "width of a two hundred column terminal and must stay readable on a dark background as well as on a light one, "
    "in every one of the themes that the terminal ships with today?", "Banner",
    (("Red", "Use red for the self-test."),
     ("Green", "Use green, which reads well on both backgrounds and in every theme that the terminal ships with "
               "today, including the high contrast ones that were added in the last release of the terminal "
               "emulator."),
     ("Blue", "Use blue."), ("A colour (chosen) later: ask again", "Decide later.")), False)
# A question of several paragraphs, as an agent writes one that gives its background before it asks. The screen
# `paragraphs-1` is no capture as it stands: it is built in the layout of a masked capture of Claude Code's dialog on
# 2026-12-01, 108 columns wide, of which only the forms of the lines were kept (the rule, the header, each line of the
# question behind its bar and the bar ALONE between two paragraphs, the rows and their descriptions, the foot), and
# its words are this file's own.
PARAGRAPHS = Question(
    "\n\n".join((
        "The bench ran the self-test four times on the two hundred column terminal, and each run drew the long "
        "banner across the whole width, once in every theme that the terminal ships with today. Three of the four "
        "ended as they should: the banner stayed readable on the dark background and on the light one, and nothing "
        "was cut off at the right edge.",
        "The fourth run is the one that needs a decision. In the high contrast theme the banner's red reads at 4.1 "
        "to 1 against the dark background, where the others read at 7.3 to 1 or better (the floor that the checks "
        "hold a colour to is 4.5 to 1). So the red fails there by a little, and only there.",
        "Nothing else changed between the runs: the same build, the same width, the same words in the banner.",
        "Changing the colour costs a new run of the whole bench, about ten minutes.",
        "Which colour should the fifth run of the self-test use?")),
    "Banner colour",
    (("Green, for every theme", "Use green, which read at 7.3 to 1 or better in every theme of the four runs, the "
                                "high contrast one among them. The banner changes in all of them."),
     ("Red, but not in high contrast", "Keep red where it passed, and draw the banner green in the high contrast "
                                       "theme alone, so that three themes stay as they are and one changes."),
     ("Keep red everywhere", "Change nothing, and record that the high contrast theme reads under the floor (4.1 to "
                             "1 against 4.5 to 1). No new run of the bench is needed for this one."),
     ("Stop the bench here", "Run nothing more today. The four runs' results stand as they are, and the fifth run "
                             "waits for another day and another decision.")), False)
BARE = BAR.rstrip()  # the bar alone: the blank line between two paragraphs of a question
# Real captures of 2026-12-01, a scratch session's at 200 columns: `paras-1`, a dialog of one question of three
# paragraphs, the first long enough to wrap; and `paras-tab-1` and `paras-review`, the first tab and the review of
# a dialog of two questions whose first has three paragraphs.
PARAS = Question(
    "\n\n".join((PARAGRAPHS.question.split("\n\n")[0], "Changing the colour costs a new run of the whole bench, "
                 "about ten minutes.", "Which colour should the fifth run of the self-test use?")),
    "Banner colour", (("Green, for every theme", "Use green in all of them."),
                      ("Keep red everywhere", "Change nothing.")), False)
STORE = Question("The index has outgrown its flat files, and two stores were tried on the bench.\n\nSQLite kept every "
                 "query under a second. Postgres did too, with a server to keep.\n\nWhich store shall the index use?",
                 "Store", (("SQLite", "One file."), ("Postgres", "A server.")), False)
SMALL = Question("Which size for the self-test?", "Size",
                 (("Small", "Use the small size."), ("Large", "Use the large size.")), False)
REVIEW_BARE = " " + BARE  # in the review, the bar alone between two paragraphs of a question
ONE_LINE = " ".join(PARAGRAPHS.question.split())  # the question's words, each break a space


def screen(name: str) -> list[str]:
    return [line.rstrip() for line in SCREENS[name]]


# Claude Code 2.1.336 (captures of 2026-12-09, 108 columns, a script driving a dialog of made-up words; kept from
# the rule over the line of tabs down, the pane's own name replaced): the review of a dialog of one question that
# takes several options, the first tab, the second tab and the review of a form of two.
LATER = json.loads((Path(__file__).parent / "fixtures" / "claude_checks.json").read_text())
KEPT = ("TEST DIALOG WQM3071: do not answer. A script checks some boxes and submits this within a few seconds. "
        "Which made-up fixtures would be kept?")
FIRST = ("TEST FORM HJK6428, first of two: do not answer. A script checks two boxes here and goes on. Which made-up "
         "fixtures would be kept?")
SECOND = Question("TEST FORM HJK6428, second of two: do not answer. Which made-up colour would the fixture take?",
                  "Colour", (("Plain", "A made-up first option of the second question."),
                             ("Striped", "A made-up second option of the second question.")), False)


def later(name: str) -> list[str]:
    return [line.rstrip() for line in LATER[name]]


def test_the_review_as_2_1_336_draws_it_is_read_with_its_line_over_the_two_rows():
    one = read_tabs(later("run2-10-Enter"))
    assert one.headers == (("WQM3071", True),) and one.submit == 1 and one.box is None
    assert one.review == ((squeezed(KEPT), squeezed("Alpha notes, Beta ledger, Gamma index, None of these")),)
    two = read_tabs(later("run3-12-Enter"))
    assert two.headers == (("HJK6428", True), ("Colour", True)) and two.submit == 1
    assert two.review == ((squeezed(FIRST), squeezed("Gamma index, Alpha notes")),
                          (squeezed(SECOND.question), "Plain"))
    lines = later("run3-12-Enter")
    assert sum(line == claudeboxes.READY for line in lines) == 1
    at = lines.index(claudeboxes.READY)
    assert lines[at - 1] == "" and lines[at + 1] == ""
    moved = [line.replace(f"{POINTER} 1. Submit answers", "  1. Submit answers").replace(
        "  2. Cancel", f"{POINTER} 2. Cancel") for line in lines]
    assert read_tabs(moved).submit == 2 and read_tabs(moved).review == two.review


def test_a_review_whose_line_over_the_rows_is_out_of_its_form_is_not_read():
    lines = later("run3-12-Enter")
    at = lines.index(claudeboxes.READY)
    assert read_tabs(lines).review is not None
    for other in (lines[:at + 1] + lines[at + 2:],                   # the line with no blank line under it
                  lines[:at + 1] + ["Yes?"] + lines[at + 2:],        # or with words where that blank line stands
                  lines[:at] + ["Ready?"] + lines[at + 1:],          # another line there
                  lines[:at] + [claudeboxes.READY] * 2 + lines[at + 1:],
                  lines[:at + 2] + lines[at + 3:]):                  # and no row `Submit answers`
        tabs = read_tabs(other)
        assert tabs is not None and tabs.review is None and tabs.submit is None


def test_the_reviews_of_2_1_329_which_have_no_such_line_are_read_as_before():
    for name in ("two-review", "multi-review"):
        tabs = read_tabs(screen(name))
        assert tabs.review is not None and tabs.submit == 1, name
        assert claudeboxes.READY not in screen(name)


def test_the_drawing_of_the_later_review_is_the_real_one_line_for_line():
    def held(name):
        lines = later(name)[:-1]                                     # all but the pane's own last rule
        while lines[-1] == "":
            lines.pop()                                              # and the blank lines that fill the pane
        return lines
    assert claudeboxes.review([(KEPT, "WQM3071")], [True], ["Alpha notes, Beta ledger, Gamma index, None of these"],
                              width=108, ready=True) == held("run2-10-Enter")
    assert claudeboxes.review([(FIRST, "HJK6428"), (SECOND.question, "Colour")], [True, True],
                              ["Gamma index, Alpha notes", "Plain"], width=108, ready=True) == held("run3-12-Enter")
    drawn = claudeboxes.review([(SECOND.question, "Colour"), (KEPT, "WQM3071")], [True, True], ["Plain", "Striped"],
                               pointer=2, width=108, ready=True)
    tabs = read_tabs(drawn)
    assert tabs.submit == 2 and tabs.review == ((squeezed(SECOND.question), "Plain"), (squeezed(KEPT), "Striped"))


def test_a_tab_of_one_choice_of_the_later_form_is_read_and_a_tab_of_boxes_is_no_dialog_of_one_choice():
    # What else of a Claude dialog differs on 2.1.336, by the captures: nothing that the readers of a dialog of one
    # choice meet. The second tab of the form is read as ever, its foot `Tab/Arrow keys to navigate` among it; a
    # question that takes several options draws the line of tabs and boxes, alone or as a form's tab, and is no
    # dialog of one choice: it has a reader of its own (`Tabs.checks`; CC-179, `test_claudechecks`).
    tab = read_tabs(later("run3-11-Enter"))
    assert tab.headers == (("HJK6428", True), ("Colour", False)) and tab.review is None
    box = dataclasses.replace(tab.box, header=squeezed(SECOND.header))
    assert fits(box, SECOND) is None and box.highlighted() == 1 and (box.typed, box.chat) == (3, 4)
    assert read_box(later("run3-11-Enter")) is None                  # no dialog of one question: it has no header
    for name, headers in (("run2-00-start", (("WQM3071", False),)),
                          ("run3-00-start", (("HJK6428", False), ("Colour", False)))):
        tabs = read_tabs(later(name))
        assert (tabs.headers, tabs.box, tabs.review, tabs.submit) == (headers, None, None, None), name
        assert read_box(later(name)) is None and tabs.checks is not None


# The same program's dialog of ONE question that takes one choice, plain and with previews (captures of
# 2026-12-09, 108 columns, each step's screen under the key that made it; the dialog's own lines alone are kept, and
# of the screen after the Enter the three lines that say what was answered). Nothing of them differs from 2.1.329's.
PLAIN_336 = Question("TEST DIALOG RKT4417: do not answer. A script moves the pointer and picks the first option. "
                     "Which made-up colour would the fixture take?", "RKT4417",
                     (("Plain", "A made-up first option of the test."),
                      ("Striped", "A made-up second option of the test, with a description long enough to wrap onto "
                                  "a second line of the dialog at this width of pane."),
                      ("Dotted", "A made-up third option of the test.")), False)
PREVIEW_336 = Question("TEST DIALOG NVG8850: do not answer. A script moves the pointer and picks the first option. "
                       "Which made-up layout would the fixture take?", "NVG8850",
                       (("Columns", None), ("Rows", None)), False, previews=("left | right", "top"))


def test_the_plain_dialog_of_one_choice_is_read_on_2_1_336_at_every_step_and_is_gone_after_its_enter():
    steps = ["v336-plain-0-start", "v336-plain-1-Down", "v336-plain-2-Down", "v336-plain-3-Up", "v336-plain-4-Up"]
    boxes = [read_box(screen(name)) for name in steps]
    assert [box.highlighted() for box in boxes] == [1, 2, 3, 2, 1]
    for box in boxes:
        assert (box.header, box.preview, box.typed, box.typed_text, box.chat) == ("RKT4417", False, 4, None, 5)
        assert [row.number for row in box.rows] == [1, 2, 3] and fits(box, PLAIN_336) is None
    assert boxes[0].rows[1].description == PLAIN_336.options[1][1]              # a description of two lines
    assert screen(steps[0])[-2] == "Enter to select \u00b7 \u2191/\u2193 to navigate \u00b7 Esc to cancel"
    assert read_tabs(screen(steps[0])) is None                       # one question that takes one has no line of tabs
    after = screen("v336-plain-5-Enter")
    assert read_box(after) is None and after[-1].endswith("\u2192 Plain")
    renamed = dataclasses.replace(PLAIN_336, options=(("Plain", None), *PLAIN_336.options[1:]))
    assert fits(boxes[0], renamed) == "options" and fits(boxes[0], PREVIEW_336) == "question"


def test_the_dialog_with_previews_is_read_on_2_1_336_at_every_step_and_is_gone_after_its_enter():
    steps = ["v336-preview-0-start", "v336-preview-1-Down", "v336-preview-2-Up"]
    boxes = [read_box(screen(name)) for name in steps]
    assert [box.highlighted() for box in boxes] == [1, 2, 1]
    for box in boxes:
        assert (box.header, box.preview, box.typed) == ("NVG8850", True, None)
        assert [(row.number, row.text) for row in box.rows] == [(1, "Columns"), (2, "Rows")]
        assert fits(box, PREVIEW_336) is None
    assert fits(boxes[0], dataclasses.replace(PREVIEW_336, previews=())) == "options"   # a call with no previews
    assert screen(steps[0])[-2] == ("Enter to select \u00b7 \u2191/\u2193 to navigate \u00b7 n to add notes "
                                    "\u00b7 Esc to cancel")
    assert sum(line.strip() == "Notes: press n to add notes" for line in screen(steps[0])) == 1
    after = screen("v336-preview-3-Enter")
    assert read_box(after) is None and after[-1].endswith("\u2192 Columns")


def changed(name: str, old: str, new: str) -> list[str]:
    lines = screen(name)
    assert sum(old in line for line in lines) >= 1
    return [line.replace(old, new) for line in lines]


@pytest.mark.parametrize("name,pointer", [("short-1", 1), ("short-2", 2), ("short-3", 3), ("short-4", 4),
                                          ("short-5", 5)])
def test_a_dialog_of_one_question_is_read_with_its_rows_and_its_pointer(name, pointer):
    box = read_box(screen(name))
    assert isinstance(box, Box) and (box.header, box.prompt) == ("Colour", "Whichcolourfortheself-test?")
    assert [(row.number, row.text) for row in box.rows] == [
        (1, "RedUseredfortheself-test."), (2, "GreenUsegreenfortheself-test."), (3, "BlueUsebluefortheself-test.")]
    assert (box.typed, box.chat) == (4, 5) and box.highlighted() == pointer
    assert [row.number for row in box.rows if row.selected] == ([pointer] if pointer <= 3 else [])
    assert fits(box, COLOUR) is None


@pytest.mark.parametrize("name,pointer", [("long-1", 1), ("long-4", 4), ("long-5", 5), ("long-6", 6)])
def test_a_question_and_a_description_that_wrap_are_read_whole(name, pointer):
    box = read_box(screen(name))
    assert box.header == "Banner" and len(box.rows) == 4 and (box.typed, box.chat) == (5, 6)
    assert box.highlighted() == pointer and fits(box, BANNER) is None
    assert box.rows[3].text == "Acolour(chosen)later:askagainDecidelater."


@pytest.mark.parametrize("name", ["two-1", "two-2", "two-review", "multi-1", "multi-ticked", "multi-submit",
                                  "multi-review", "idle"])
def test_a_dialog_of_several_questions_a_multi_select_a_review_and_no_dialog_are_not_read(name):
    assert read_box(screen(name)) is None


def test_the_prompts_of_the_conversation_above_the_dialog_are_no_rows_of_it():
    lines = screen("short-2")
    assert sum(line.startswith(POINTER) for line in lines) > 1       # the conversation's own prompts, and the row
    assert read_box(lines).highlighted() == 2
    assert read_box([f"{POINTER} 3. Blue", *lines]).highlighted() == 2


@pytest.mark.parametrize("old,new,why", [
    (" \u2610 Colour", "\u2610 Colour", None),                       # the header out of its place
    (" \u2610 Colour", " \u2612 Colour", None),                      # a question already answered: a tab's mark
    ("  4. Type something.", "  4. Type something", "typed"),        # words in the typed answer's row (C8.19)
    ("  4. Type something.", "  5. Type something.", None),          # a number out of its order
    ("  5. Chat about this", "  5. Chat", None),
    ("  5. Chat about this", "  4. Chat about this", None),
    ("Enter to select", "Enter to choose", None),
    ("Esc to cancel", "Esc", None),
    ("  2. Green", "   2. Green", None),
    ("     Use green for the self-test.", "    Use green for the self-test.", None),
    ("  2. Green", "  2. [ ] Green", "options"),                     # a multi-select's row: read, and it fits no call
    ("  2. Green", "\u276f 2. Green", "pointer"),                     # two pointers
])
def test_a_dialog_out_of_its_form_is_not_read_or_fits_no_call(old, new, why):
    box = read_box(changed("short-1", old, new))
    assert (box is None) if why is None else (fits(box, COLOUR) == why)


def test_a_dialog_that_runs_off_the_screen_is_not_read():
    lines = screen("short-1")
    header = next(index for index, line in enumerate(lines) if line == " \u2610 Colour")
    assert read_box(lines[header + 1:]) is None                      # its top is gone
    assert read_box(lines[:header - 1] + lines[header:]) is None     # no rule above its header
    foot = next(index for index, line in enumerate(lines) if line.startswith("Enter to select"))
    assert read_box(lines[:foot]) is None                            # its foot is gone
    assert read_box(lines[:foot - 2]) is None
    assert read_box([]) is None and read_box([""] * 50) is None


def test_the_last_dialog_on_the_screen_is_the_one_read():
    older = [line.replace("Colour", "Shade") for line in screen("short-3")]
    box = read_box([*older, *screen("short-2")])
    assert box.header == "Colour" and box.highlighted() == 2


def other(**fields) -> Question:
    return Question(**{"question": COLOUR.question, "header": COLOUR.header, "options": COLOUR.options,
                       "multiple": COLOUR.multiple, **fields})


@pytest.mark.parametrize("question,why", [
    (other(question="Which shade for the self-test?"), "question"),
    (other(question=""), "question"),
    (other(header="Shade"), "question"),
    (other(header=None), "question"),
    (other(options=COLOUR.options[:2]), "options"),
    (other(options=(*COLOUR.options, ("Black", None))), "options"),
    (other(options=(COLOUR.options[1], COLOUR.options[0], COLOUR.options[2])), "options"),
    (other(options=(("Red", None), *COLOUR.options[1:])), "options"),   # the screen shows a description it lacks
    (other(options=(("Red", "Use red."), *COLOUR.options[1:])), "options"),
])
def test_a_dialog_fits_only_the_call_whose_question_and_options_it_shows(question, why):
    assert fits(read_box(screen("short-1")), question) == why


def test_an_option_with_no_description_fits_its_row_alone():
    lines = [line for line in screen("short-1") if line != "     Use red for the self-test."]
    assert fits(read_box(lines), other(options=(("Red", None), *COLOUR.options[1:]))) is None
    assert fits(read_box(lines), COLOUR) == "options"


@pytest.mark.parametrize("name,question,pointer", [
    ("short-1", COLOUR, 1), ("short-2", COLOUR, 2), ("short-3", COLOUR, 3), ("short-4", COLOUR, 4),
    ("short-5", COLOUR, 5), ("long-1", BANNER, 1), ("long-4", BANNER, 4), ("long-5", BANNER, 5), ("long-6", BANNER, 6)])
def test_the_drawing_that_the_executors_tests_move_is_the_real_dialog_line_for_line(name, question, pointer):
    from tests.claudeboxes import dialog
    real = screen(name)
    drawn = dialog(question.question, question.header, list(question.options), pointer=pointer)
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn)] == drawn
    assert read_box(drawn) == read_box(real)


# A question whose options have previews: the list at the left, the pointed option's preview in a box beside it,
# no descriptions, no typed answer's row, and `Chat about this` under no number.

def asked(call: dict) -> Question:
    """A captured call's one question, as the reader makes it of the call's input."""
    options = call["options"]
    previews = tuple(one.get("preview") for one in options)
    return Question(call["question"], call["header"], tuple((one["label"], one["description"]) for one in options),
                    False, previews=previews if any(previews) else ())


LAYOUT, NARROW = (asked(call) for call in SCREENS["preview-calls"])


@pytest.mark.parametrize("name,pointer", [("preview-1", 1), ("preview-2", 2), ("preview-3", 3)])
def test_a_dialog_with_previews_is_read_by_its_list_alone(name, pointer):
    box = read_box(screen(name))
    assert (box.header, box.prompt, box.preview) == ("Layout", "Whichlayoutfortheself-test?", True)
    assert [(row.number, row.text) for row in box.rows] == [(1, "Rows"), (2, "Columns"), (3, "Grid")]
    assert (box.typed, box.chat) == (None, 4) and box.highlighted() == pointer
    assert fits(box, LAYOUT) is None


def test_with_the_pointer_on_chat_about_this_the_lists_own_mark_is_only_where_it_was():
    lines = screen("preview-4")
    assert sum(line.startswith(POINTER) for line in lines[-20:]) == 2      # the list keeps its mark on the last row
    box = read_box(lines)
    assert box.highlighted() == box.chat == 4 and fits(box, LAYOUT) is None


@pytest.mark.parametrize("name,pointer", [("pv2-200-1", 1), ("pv2-200-2", 2), ("pv2-200-3", 3), ("pv2-200-4", 4),
                                          ("pv2-200-5", 5), ("pv2-100-2", 2), ("pv2-80-2", 2)])
def test_a_label_that_wraps_an_option_with_no_preview_and_a_narrower_pane_are_read(name, pointer):
    box = read_box(screen(name))
    assert [(row.number, row.text) for row in box.rows] == [
        (1, "Rows"), (2, "Columns,eachaswideasitslongestlineallows"), (3, "Grid"), (4, "Decidelater")]
    assert box.preview and box.chat == 5 and box.highlighted() == pointer and fits(box, NARROW) is None


def test_a_pane_too_narrow_for_the_dialogs_foot_is_not_read():
    assert read_box(screen("pv2-60-2")) is None                      # at 60 columns the foot wraps: nothing is sent


def test_a_dialog_with_previews_fits_only_a_call_with_previews_and_one_without_only_a_call_without():
    with_previews, plain = read_box(screen("preview-1")), read_box(screen("short-1"))
    bare = Question(LAYOUT.question, LAYOUT.header, LAYOUT.options, False)
    assert fits(with_previews, bare) == "options" and fits(with_previews, LAYOUT) is None
    assert fits(plain, Question(COLOUR.question, COLOUR.header, COLOUR.options, False,
                                previews=("a", None, None))) == "options"
    renamed = Question(LAYOUT.question, LAYOUT.header, (("Rows", None), ("Column", None), ("Grid", None)), False,
                       previews=LAYOUT.previews)
    assert fits(with_previews, renamed) == "options"
    assert fits(with_previews, Question(LAYOUT.question, LAYOUT.header, LAYOUT.options[:2], False,
                                        previews=LAYOUT.previews[:2])) == "options"


@pytest.mark.parametrize("old,new", [
    ("  2. Columns                      \u2502", "  2. Columns                      x"),   # no box beside the list
    ("  Chat about this", "  4. Chat about this"),                   # the plain dialog's own row, out of its place
    ("  Chat about this", "  Chat"),
    ("  3. Grid ", "  4. Grid "),
    ("\u276f 1. Rows  ", "\u276f 1. [ ] Rows"),
])
def test_a_dialog_with_previews_out_of_its_form_is_not_read_or_fits_no_call(old, new):
    box = read_box(changed("preview-1", old, new))
    assert box is None or fits(box, LAYOUT) is not None


@pytest.mark.parametrize("name,question,pointer,width", [
    ("preview-1", LAYOUT, 1, 200), ("preview-2", LAYOUT, 2, 200), ("preview-3", LAYOUT, 3, 200),
    ("preview-4", LAYOUT, 4, 200), ("pv2-200-2", NARROW, 2, 200), ("pv2-200-3", NARROW, 3, 200),
    ("pv2-200-4", NARROW, 4, 200), ("pv2-200-5", NARROW, 5, 200), ("pv2-100-2", NARROW, 2, 100),
    ("pv2-80-2", NARROW, 2, 80)])
def test_the_drawing_of_a_dialog_with_previews_is_the_real_one_line_for_line(name, question, pointer, width):
    # pv2-200-1 is left out: Claude Code renders that preview's Markdown, and the drawing shows it as written.
    from tests.claudeboxes import preview_dialog
    real = screen(name)
    drawn = preview_dialog(question.question, question.header, list(question.options), list(question.previews),
                           pointer=pointer, width=width)
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn)] == drawn
    assert read_box(drawn) == read_box(real)


# A call of several questions (C8.18): a tab for each and a last one to submit, and the review of the answers.

SIZE = Question("Which size for the self-test?", "Size",
                (("Small", "Use the small size for the self-test."), ("Large", "Use the large size for the self-test.")),
                False)
TWO = (COLOUR, SIZE)
PV_TWO = tuple(asked(call) for call in SCREENS["tabs-call"])


@pytest.mark.parametrize("name,questions,ticks,tab,pointer", [
    ("two-1", TWO, (False, False), 0, 1), ("two-2", TWO, (True, False), 1, 1),
    ("tabs-pv-1", PV_TWO, (False, False), 0, 1), ("tabs-pv-1b", PV_TWO, (False, False), 0, 2),
    ("tabs-pv-2", PV_TWO, (True, False), 1, 1)])
def test_a_tab_of_a_dialog_of_several_questions_is_read_with_its_ticks_and_known_by_its_question(name, questions,
                                                                                                ticks, tab, pointer):
    tabs = read_tabs(screen(name))
    assert isinstance(tabs, Tabs) and tabs.review is None
    assert tabs.headers == tuple((question.header, ticked) for question, ticked in zip(questions, ticks))
    assert shown_tab(tabs, questions) == tab and tabs.box.highlighted() == pointer
    assert tabs.box.preview is bool(questions[tab].previews)
    assert read_box(screen(name)) is None                            # no dialog of one question


@pytest.mark.parametrize("name,questions,answers", [
    ("two-review", TWO, ("Red", "Small")), ("tabs-pv-review", PV_TWO, ("Columns", "Small"))])
def test_the_review_is_read_with_each_questions_answer_and_its_pointer(name, questions, answers):
    tabs = read_tabs(screen(name))
    assert tabs.box is None and tabs.headers == tuple((question.header, True) for question in questions)
    assert tabs.submit == 1 and shown_tab(tabs, questions) is None
    assert reviewed(tabs, questions) == answers


def test_the_review_of_claude_code_2_1_336_is_read_with_its_line_over_the_rows():
    """2.1.336 draws `Ready to submit your answers?` and a blank line between the answers and the two rows, and
    each question behind a bar; until 2026-12-09 the reader took such a review for none, so that a form's last
    step was his to press at the terminal. Captures of that day, made-up text."""
    two = read_tabs(screen("v336-two-review"))
    squeeze = lambda words: "".join(words.split())  # the reader keeps a review's words with their white space out
    first = "TEST FORM HJK6428, first of two: do not answer. A script checks two boxes here and goes on. Which made-up fixtures would be kept?"
    second = "TEST FORM HJK6428, second of two: do not answer. Which made-up colour would the fixture take?"
    assert two.box is None and two.headers == (("HJK6428", True), ("Colour", True)) and two.submit == 1
    assert two.review == ((squeeze(first), squeeze("Gamma index, Alpha notes")), (squeeze(second), "Plain"))
    kept = Question(first, "HJK6428", (("Alpha notes", None), ("Beta ledger", None), ("Gamma index", None)), True)
    colour = Question(second, "Colour", (("Plain", None), ("Striped", None)), False)
    assert reviewed(two, (kept, colour)) == ("Gamma index, Alpha notes", "Plain")   # the labels joined (CC-179)
    assert reviewed(two, (dataclasses.replace(kept, multiple=False), colour)) is None   # and no one label's
    # Its second question alone, as a call of one question with that tab's header would have it: the label is read.
    assert reviewed(Tabs((("Colour", True),), None, two.review[1:], 1), (colour,)) == ("Plain",)
    one = read_tabs(screen("v336-one-review"))
    assert one.headers == (("WQM3071", True),) and one.submit == 1
    assert [answer for _, answer in one.review] == [squeeze("Alpha notes, Beta ledger, Gamma index, None of these")]
    # The line out of its place, or with no blank under it, is no review that is read; and neither is the review
    # of a dialog in which nothing was answered, which has no answer's line at all.
    lines = screen("v336-two-review")
    at = lines.index("Ready to submit your answers?")
    assert read_tabs(lines[:at + 1] + lines[at + 2:]).review is None
    assert read_tabs(lines[:at] + ["Ready to submit?"] + lines[at + 1:]).review is None
    assert read_tabs(lines[:at] + lines[at:at + 2] + lines[at:]).review is None      # the line twice
    none = read_tabs(screen("v336-none-review"))
    assert none is not None and none.review is None and none.submit is None
    # 2.1.329's review, with no such line, is read as it was.
    assert reviewed(read_tabs(screen("two-review")), TWO) == ("Red", "Small")


def test_the_review_fits_only_the_calls_questions_each_with_one_of_its_own_labels():
    tabs = read_tabs(screen("two-review"))
    assert reviewed(tabs, (COLOUR,)) is None and reviewed(tabs, (SIZE, COLOUR)) is None
    assert reviewed(tabs, (COLOUR, Question(SIZE.question, "Size", (("Big", None), ("Large", None)), False))) is None
    typed = read_tabs(changed("two-review", "   \u2192 Red", "   \u2192 Crimson, please"))   # a typed answer
    assert typed is not None and reviewed(typed, TWO) is None
    assert reviewed(read_tabs(screen("two-1")), TWO) is None         # a tab is no review
    on_cancel = read_tabs([line.replace("\u276f 1. Submit answers", "  1. Submit answers")
                           .replace("  2. Cancel", "\u276f 2. Cancel") for line in screen("two-review")])
    assert on_cancel.submit == 2 and reviewed(on_cancel, TWO) == ("Red", "Small")


def test_a_tab_is_known_only_where_every_header_is_the_calls_and_one_question_alone_fits():
    tabs = read_tabs(screen("two-1"))
    assert shown_tab(tabs, (SIZE, COLOUR)) is None                   # the headers in another order
    assert shown_tab(tabs, (COLOUR,)) is None and shown_tab(tabs, (*TWO, COLOUR)) is None
    assert shown_tab(tabs, (COLOUR, Question(COLOUR.question, "Size", COLOUR.options, False))) is None  # two fit
    assert shown_tab(tabs, (Question("Which shade?", "Colour", COLOUR.options, False), SIZE)) is None


@pytest.mark.parametrize("name", ["multi-1", "multi-ticked", "multi-submit", "short-1", "preview-1", "idle"])
def test_a_multi_select_and_a_dialog_of_one_question_are_no_tabs_that_are_read(name):
    tabs = read_tabs(screen(name))
    assert tabs is None or (tabs.box is None and tabs.review is None)


@pytest.mark.parametrize("old,new", [
    ("\u2190  \u2610 Colour  \u2610 Size  \u2714 Submit  \u2192", "\u2190  \u2610 Colour  \u2610 Size  \u2192"),
    ("\u2190  \u2610 Colour", "\u2190 \u2610 Colour"),
    ("Enter to select", "Enter to choose"),
])
def test_tabs_out_of_their_form_are_not_read(old, new):
    tabs = read_tabs(changed("two-1", old, new))
    assert tabs is None or tabs.box is None


def test_a_tab_whose_typed_answers_row_holds_words_is_no_tab_to_choose_an_option_in():
    tabs = read_tabs(changed("two-1", "  4. Type something.", "  4. Teal"))
    assert tabs.box.typed_text == "Teal" and shown_tab(tabs, TWO) is None   # known by no question (C8.18, C8.19)


def drawable(questions):
    return [(one.question, one.header, list(one.options), list(one.previews)) for one in questions]


@pytest.mark.parametrize("name,questions,ticks,tab,pointer,width", [
    ("two-1", TWO, [False, False], 0, 1, 200), ("two-2", TWO, [True, False], 1, 1, 200),
    ("tabs-pv-1", PV_TWO, [False, False], 0, 1, 200), ("tabs-pv-1b", PV_TWO, [False, False], 0, 2, 200),
    ("tabs-pv-2", PV_TWO, [True, False], 1, 1, 200)])
def test_the_drawing_of_a_tab_is_the_real_one_line_for_line(name, questions, ticks, tab, pointer, width):
    from tests.claudeboxes import tabbed
    real = screen(name)
    drawn = tabbed(drawable(questions), ticks, tab, pointer=pointer, width=width)
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn)] == drawn
    assert read_tabs(drawn) == read_tabs(real)


@pytest.mark.parametrize("name,questions,answers,width", [
    ("two-review", TWO, ["Red", "Small"], 200), ("tabs-pv-review", PV_TWO, ["Columns", "Small"], 200)])
def test_the_drawing_of_the_review_is_the_real_one_line_for_line(name, questions, answers, width):
    from tests.claudeboxes import review
    real = screen(name)
    drawn = review(drawable(questions), [True] * len(questions), answers, width=width)
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn)] == drawn
    assert read_tabs(drawn) == read_tabs(real)
    assert read_tabs(review(drawable(questions), [True, True], answers, pointer=2)).submit == 2


# The typed answer's row (C8.19): its placeholder, or the words typed into it.

TYPED_LONG = ("Use teal at half strength; see the note about panels, then a long tail so that the line must wrap at "
              "the pane's edge: 0123456789 0123456789 0123456789 0123456789 0123456789 0123456789 0123456789 "
              "0123456789 endTeal, please")


@pytest.mark.parametrize("name,text,pointer", [
    ("typed-0", None, 4), ("typed-short", "Teal, please", 4), ("typed-left", "Teal, please", 3),
    ("typed-returned", "Teal, please", 4), ("typed-long", TYPED_LONG, 4), ("short-4", None, 4), ("short-1", None, 1)])
def test_the_typed_answers_row_is_read_with_the_words_it_holds(name, text, pointer):
    from agent_inbox.executors.pibox import squeezed
    box = read_box(screen(name))
    assert box.typed == 4 and box.highlighted() == pointer
    assert box.typed_text == (None if text is None else squeezed(text))   # its wrapped lines are one text
    assert [row.number for row in box.rows] == [1, 2, 3]                  # and it is no option's row
    # a row that holds words is not the dialog to choose an option in, and fits once the words are set aside
    assert fits(box, COLOUR) == (None if text is None else "typed")
    assert fits(dataclasses.replace(box, typed_text=None), COLOUR) is None


def test_a_dialog_with_previews_has_no_typed_answers_row_to_hold_words():
    box = read_box(screen("preview-1"))
    assert box.typed is None and box.typed_text is None


@pytest.mark.parametrize("name,text,pointer", [
    ("typed-0", "", 4), ("typed-short", "Teal, please", 4), ("typed-left", "Teal, please", 3),
    ("typed-long", TYPED_LONG, 4)])
def test_the_drawing_of_the_typed_answers_row_is_the_real_one_line_for_line(name, text, pointer):
    from tests.claudeboxes import dialog
    real = screen(name)
    drawn = dialog(COLOUR.question, COLOUR.header, list(COLOUR.options), pointer=pointer, typed=text)
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn)] == drawn
    assert read_box(drawn) == read_box(real)


# The dialog's own words (C8.20): for a Code Mode session, whose transcript holds no call to read them from.

@pytest.mark.parametrize("name,question", [("short-1", COLOUR), ("short-3", COLOUR), ("long-1", BANNER),
                                           ("long-4", BANNER)])
def test_the_dialogs_words_are_read_as_the_question_that_was_asked(name, question):
    from agent_inbox.executors.claudebox import asked_on
    box = read_box(screen(name))
    assert asked_on(box) == question                                 # header, question, labels and descriptions
    assert fits(box, asked_on(box)) is None


def test_no_question_is_read_from_a_dialog_with_previews_or_one_whose_typed_row_holds_words():
    from agent_inbox.executors.claudebox import asked_on
    assert asked_on(read_box(screen("preview-1"))) is None
    assert asked_on(read_box(screen("typed-short"))) is None
    assert asked_on(None) is None


# A question of several paragraphs (seen live on 2026-12-01): every line of it behind the bar, and the bar alone
# between two paragraphs.

def test_a_question_of_several_paragraphs_is_read_whole_with_its_rows_and_its_pointer():
    lines = screen("paragraphs-1")
    assert sum(line == BARE for line in lines) == 4                  # five paragraphs: four lines of the bar alone
    box = read_box(lines)
    assert isinstance(box, Box) and (box.header, box.title) == ("Bannercolour", "Banner colour")
    assert box.prompt == squeezed(PARAGRAPHS.question)
    assert [(row.number, row.label, row.description) for row in box.rows] == [
        (number, label, description) for number, (label, description) in enumerate(PARAGRAPHS.options, 1)]
    assert (box.typed, box.chat, box.typed_text) == (5, 6, None) and box.highlighted() == 1
    assert [row.number for row in box.rows if row.selected] == [1]
    assert fits(box, PARAGRAPHS) is None                             # the call's question holds the blank lines
    assert fits(box, dataclasses.replace(PARAGRAPHS, question=ONE_LINE)) is None
    assert fits(box, dataclasses.replace(PARAGRAPHS, question="Another " + PARAGRAPHS.question)) == "question"


def test_the_words_of_a_question_of_several_paragraphs_are_its_lines_with_one_space_between():
    from agent_inbox.executors.claudebox import asked_on
    box = read_box(screen("paragraphs-1"))
    assert box.question == ONE_LINE and "  " not in box.question and box.question == box.question.strip()
    assert asked_on(box) == dataclasses.replace(PARAGRAPHS, question=ONE_LINE)
    assert fits(box, asked_on(box)) is None


def with_bars(where: str) -> list[str]:
    """`paragraphs-1` with a line of the bar alone more: before the question's first line, after its last, or
    beside one that stands between two paragraphs."""
    lines = screen("paragraphs-1")
    first = next(index for index, line in enumerate(lines) if line.startswith(BAR))
    last = max(index for index, line in enumerate(lines) if line.startswith(BAR))
    between = lines.index(BARE)
    at = {"first": [first], "last": [last + 1], "both": [last + 1, first], "doubled": [between]}[where]
    for index in at:
        lines.insert(index, BARE)
    return lines


@pytest.mark.parametrize("where", ["first", "last", "both", "doubled"])
def test_a_bar_alone_at_the_questions_start_or_end_or_twice_between_changes_nothing_that_is_read(where):
    box, plain = read_box(with_bars(where)), read_box(screen("paragraphs-1"))
    assert box == plain and box.question == ONE_LINE and fits(box, PARAGRAPHS) is None


def test_a_bar_alone_followed_by_spaces_is_read_as_the_bar_alone():
    lines = [line + "   " if line == BARE else line for line in screen("paragraphs-1")]
    assert read_box(lines) == read_box(screen("paragraphs-1"))


@pytest.mark.parametrize("change", ["bars alone", "a line with no bar", "a blank line", "no space after the bar"])
def test_a_question_out_of_its_form_is_still_not_read(change):
    lines = screen("paragraphs-1")
    between = lines.index(BARE)
    if change == "bars alone":                                       # a question of no words
        lines = [BARE if line.startswith(BAR) else line for line in lines]
    elif change == "a line with no bar":
        lines[between + 1] = lines[between + 1][len(BAR):]
    elif change == "a blank line":                                   # the question ends there, and no row follows
        lines[between] = ""
    else:
        lines[between + 1] = BARE + lines[between + 1][len(BAR):]
    assert read_box(lines) is None


def test_the_drawing_of_a_question_of_several_paragraphs_is_the_fixtures_line_for_line():
    from tests.claudeboxes import dialog
    real = screen("paragraphs-1")
    drawn = dialog(PARAGRAPHS.question, PARAGRAPHS.header, list(PARAGRAPHS.options), pointer=1, width=108)
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn)] == drawn
    assert read_box(drawn) == read_box(real)


def test_a_real_dialog_of_a_question_of_several_paragraphs_is_read_and_drawn_line_for_line():
    from tests.claudeboxes import dialog
    real = screen("paras-1")
    box = read_box(real)
    assert isinstance(box, Box) and (box.title, len(box.rows), box.typed, box.chat) == ("Banner colour", 2, 3, 4)
    assert box.prompt == squeezed(PARAS.question) and box.highlighted() == 1 and fits(box, PARAS) is None
    assert box.question == " ".join(PARAS.question.split())
    drawn = dialog(PARAS.question, PARAS.header, list(PARAS.options), pointer=1)
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn)] == drawn and sum(line == BARE for line in drawn) == 2


def test_a_real_tab_whose_question_has_several_paragraphs_is_read_and_known_by_its_question():
    from tests.claudeboxes import tabbed
    real = screen("paras-tab-1")
    tabs = read_tabs(real)
    assert isinstance(tabs, Tabs) and tabs.headers == (("Store", False), ("Size", False)) and tabs.review is None
    assert tabs.box.prompt == squeezed(STORE.question) and tabs.box.highlighted() == 1
    assert shown_tab(tabs, (STORE, SMALL)) == 0 and read_box(real) is None
    drawn = tabbed([(one.question, one.header, list(one.options), []) for one in (STORE, SMALL)], [False, False], 0)
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn)] == drawn


def test_a_real_review_of_a_question_of_several_paragraphs_is_read_with_each_answer():
    from tests.claudeboxes import review
    real = screen("paras-review")
    assert sum(line == REVIEW_BARE for line in real) == 2            # behind a bar of its own, a space before it
    tabs = read_tabs(real)
    assert isinstance(tabs, Tabs) and tabs.box is None and tabs.headers == (("Store", True), ("Size", True))
    assert tabs.review == ((squeezed(STORE.question), "SQLite"), (squeezed(SMALL.question), "Small"))
    assert tabs.submit == 1 and reviewed(tabs, (STORE, SMALL)) == ("SQLite", "Small")
    assert reviewed(tabs, (dataclasses.replace(STORE, question="Another " + STORE.question), SMALL)) is None
    drawn = review([(one.question, one.header, list(one.options), []) for one in (STORE, SMALL)], [True, True],
                   ["SQLite", "Small"])
    start = max(index for index, line in enumerate(real) if line == drawn[1]) - 1
    assert real[start:start + len(drawn) - 3] == drawn[:-3]


@pytest.mark.parametrize("change", ["an answer behind the bar", "a bar alone under a question with none",
                                    "a later line with no bar", "a bar alone after the answer",
                                    "a later line behind a bar under a question with none"])
def test_a_review_whose_bars_are_out_of_their_form_is_not_read(change):
    lines = screen("paras-review")
    answer, plain = lines.index("   \u2192 SQLite"), lines.index(" \u25cf Which size for the self-test?")
    if change == "an answer behind the bar":
        lines[answer] = " \u2502" + lines[answer][2:]
    elif change == "a bar alone under a question with none":
        lines.insert(plain + 1, REVIEW_BARE)
    elif change == "a later line with no bar":
        lines[answer - 1] = "  " + lines[answer - 1][2:]
    elif change == "a bar alone after the answer":
        lines.insert(answer + 1, REVIEW_BARE)
    else:
        lines.insert(plain + 1, REVIEW_BARE + "   and more")
    tabs = read_tabs(lines)
    assert isinstance(tabs, Tabs) and (tabs.review, tabs.submit) == (None, None)


# Drawn, not captured: no screen was kept of a dialog with previews whose question has several paragraphs, nor of a
# tab at a width where such a question wraps. Both draw their question as the dialog of one question does, and are
# read by the same lines of it.

def test_a_tab_whose_question_has_several_paragraphs_is_read_and_known_by_its_question():
    from tests.claudeboxes import tabbed
    questions = (PARAGRAPHS, SIZE)
    drawn = tabbed([(one.question, one.header, list(one.options), []) for one in questions], [False, False], 0,
                   pointer=2, width=108)
    tabs = read_tabs(drawn)
    assert isinstance(tabs, Tabs) and tabs.box is not None and tabs.box.highlighted() == 2
    assert tabs.box.prompt == squeezed(PARAGRAPHS.question) and shown_tab(tabs, questions) == 0


def test_a_dialog_with_previews_whose_question_has_several_paragraphs_is_read():
    from tests.claudeboxes import preview_dialog
    asks = dataclasses.replace(LAYOUT, question=PARAGRAPHS.question)
    drawn = preview_dialog(asks.question, asks.header, list(asks.options), list(asks.previews), pointer=2)
    box = read_box(drawn)
    assert isinstance(box, Box) and box.preview and box.highlighted() == 2
    assert box.prompt == squeezed(PARAGRAPHS.question) and fits(box, asks) is None
