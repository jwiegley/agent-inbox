"""Codex's `request_user_input` dialog, read from a screen's lines (the contracts' C8.27), held line for line to
the real captures of Codex CLI 0.172.0 (`fixtures/codex_question.json`): what is whole is read, and everything
else is named by why it is not."""
import pytest

from agent_inbox.executors import codexbox
from agent_inbox.executors.codexbox import FOOT, NONE_ROW, Box, read, says
from agent_inbox.readers.claudenative import Question
from tests.codexrecords import COLOUR, FIX, screen_of

BLUE, GREEN = "Blue (Recommended)  The made-up blue one.", "Green               The made-up green one."
COLOUR_Q = Question(COLOUR["question"], "Colour", (("Blue (Recommended)", "The made-up blue one."),
                                                  ("Green", "The made-up green one.")), False)
PLAN_Q = Question(
    "Which of the made-up plans should the fixture follow for the next step, given that each of them takes a "
    "different road and none of them does anything at all outside this scratch directory?", "Plan",
    (("Careful plan (Recommended)", "Goes slowly through every made-up step and checks each of them twice before "
      "the next one begins, which takes longer."), ("Quick plan", "Skips the checks."),
     ("No plan", "Stops here and leaves everything as it is.")), False)


def lines(name):
    return screen_of(name)[1:]


def squeezed(text):
    return "".join(text.split())


@pytest.mark.parametrize("name, pointer", [
    ("question/open", 1), ("question/after_up_from_1", 3), ("question/after_down", 1),
    ("question/after_down_2", 2), ("question/after_down_3", 3), ("question/after_up", 2), ("question/after_up_2", 1)])
def test_the_captured_dialog_is_read_whole_with_its_pointer(name, pointer):
    box = read(lines(name))
    assert isinstance(box, Box) and box.pointer == pointer
    assert box.question == COLOUR["question"]
    assert [squeezed(row) for row in box.rows] == [squeezed(BLUE), squeezed(GREEN), squeezed(NONE_ROW)]
    assert says(box, COLOUR_Q)


def test_the_real_pointer_goes_round_both_ways_and_onto_the_clients_own_row():
    order = ["open", "after_up_from_1", "after_down", "after_down_2", "after_down_3", "after_up", "after_up_2"]
    assert [read(lines("question/" + name)).pointer for name in order] == [1, 3, 1, 2, 3, 2, 1]


@pytest.mark.parametrize("name, pointer", [("question_sizes/wide", 1), ("question_sizes/wide_again", 1),
                                           ("question_sizes/on_third", 3)])
def test_a_question_and_descriptions_that_the_pane_wrapped_are_read_and_are_the_calls_own(name, pointer):
    box = read(lines(name))
    assert isinstance(box, Box) and box.pointer == pointer and len(box.rows) == 4
    assert says(box, PLAN_Q) and not says(box, COLOUR_Q)


@pytest.mark.parametrize("name, why", [
    ("question_sizes/narrow_60", "foot"),                            # the keys' line wrapped by a narrow pane
    ("question_sizes/short_12", "foot"),                             # rows cut off: the line says `option 1/4`
    ("question_sizes/short_8", "foot"),
    ("question_two/first_of_two", "several"),                        # one of two questions, on tabs
])
def test_a_dialog_that_is_not_whole_and_one_of_several_questions_are_named_by_why(name, why):
    assert read(lines(name)) == why


@pytest.mark.parametrize("name", ["question/answered", "question_escape/after_escape", "idle/fresh",
                                  "question_digit/after_digit_2", "question_default_mode/no_flag"])
def test_a_pane_with_no_dialog_shows_none(name):
    assert read(lines(name)) is None
    assert read([]) is None and read(["", "", ""]) is None


def drawn(pointer=1, *, rows=None, head="  Question 1/1 (1 unanswered)", foot=FOOT, question=None):
    """A dialog's lines as the capture has them, with what a case changes."""
    rows = rows if rows is not None else [BLUE, GREEN, NONE_ROW]
    body = [f"  {chr(0x203a) if number == pointer else ' '} {number}. {row}" for number, row in enumerate(rows, 1)]
    return ["", "\u203a Ask the fixture question.", "", head,
            *(["  " + COLOUR["question"]] if question is None else question), "",
            *body, "", foot, ""]


def test_the_drawing_of_these_cases_is_the_captured_dialog_line_for_line():
    shot = lines("question/open")
    assert drawn()[3:] == shot[-len(drawn()[3:]):]


@pytest.mark.parametrize("change, why", [
    ({"pointer": 0}, "pointer"),                                     # no row is pointed at
    ({"head": "  Question 1/1 (0 unanswered)"}, "head"),
    ({"head": "  Question 2/3 (1 unanswered)"}, "several"),
    ({"foot": "  tab to add notes | enter to submit answer | esc to interrupt now"}, "foot"),
    ({"foot": "  tab or n to add notes | enter to submit answer | esc to interrupt"}, "foot"),
    ({"foot": "  enter to submit answer | esc to interrupt"}, "foot"),  # the notes' own keys: the pointer is theirs
    ({"rows": [BLUE]}, "rows"),                                      # one row is no list of options and the client's
    ({"question": []}, "question"),
])
def test_anything_else_of_the_dialogs_frame_is_refused(change, why):
    assert read(drawn(**change)) == why


def test_two_pointers_rows_out_of_their_order_and_a_gap_in_the_rows_are_refused():
    two = drawn()
    two[7] = two[7].replace("    2.", "  \u203a 2.")
    assert read(two) == "pointer"
    swapped = drawn()
    swapped[6], swapped[7] = swapped[7], swapped[6]
    assert read(swapped) == "rows"
    gap = drawn()
    gap.insert(7, "")
    assert read(gap) == "rows"


def test_lines_under_the_keys_line_are_no_dialog_that_is_whole():
    assert read([*drawn()[:-1], "  fixture-model default"]) == "foot"


def test_the_dialog_says_a_question_only_where_every_word_of_it_and_of_its_options_is_there():
    box = read(lines("question/open"))
    other = Question(COLOUR["question"], "Colour", (("Blue (Recommended)", "The made-up blue one."),
                                                    ("Grey", "The made-up green one.")), False)
    assert not says(box, other)
    assert not says(box, Question("Which colour?", "Colour", COLOUR_Q.options, False))
    assert not says(box, Question(COLOUR["question"], "Colour", COLOUR_Q.options[:1], False))
    spaced = Question("Which colour for the\nmade-up   fixture?", None, COLOUR_Q.options, False)
    assert says(box, spaced)                                         # where the spaces stand is the pane's
    assert not says(Box(box.question, (*box.rows[:-1], "Something else   of the session's own"), 1), COLOUR_Q)
    assert codexbox.ROWS_MOST >= 4 and FIX["codex"] == "0.172.0"
