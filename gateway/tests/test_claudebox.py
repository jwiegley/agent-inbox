"""Claude Code's `AskUserQuestion` dialog as a terminal shows it (`executors.claudebox`; the contracts' C8.16): read
from screens that tmux captured of a real dialog (Claude Code 2.1.329, a scratch session's, 200 columns), kept in
`fixtures/claude_boxes.json` as they were but for the id of the session that asked."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors.claudebox import POINTER, Box, fits, read_box
from agent_inbox.readers.claudenative import Question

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


def screen(name: str) -> list[str]:
    return [line.rstrip() for line in SCREENS[name]]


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
    ("  4. Type something.", "  4. Type something", None),           # no typed answer's row in its form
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
    return Question(call["question"], call["header"], tuple((one["label"], one["description"]) for one in options),
                    False, previews=tuple(one.get("preview") for one in options))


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
