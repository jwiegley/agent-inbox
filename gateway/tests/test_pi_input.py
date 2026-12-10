"""Pi's own input form as the gateway reads it of a screen (the contracts' C8.19; CC-166): the form by which
pi-ask-user asks a question that has no options. Held to what a real Pi 1.8.0 drew (`fixtures/pi_input_form.json`):
the form whole on its pane, its one line as it fills and scrolls, and what is no form at all."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors.pibox import INPUT_KEYS, Input, asks, line_shows, read_box, read_editor, read_input, squeezed
from agent_inbox.readers.pinative import Asked
from tests import piboxes
from tests.piboxes import RULE, input_form

FORM = json.loads((Path(__file__).parent / "fixtures" / "pi_input_form.json").read_text())["runs"]
QUESTION = "What should the fixture's index page be called?"
CONTEXT = "The notes are three made-up pages."
PLAIN = "And who signs the fixture's notes?"
CLOSED = "Is there anything to add to the fixture?"
LONG = "What should the fixture's index page be called, given that " + "the made-up notes are many and " * 6 + "long?"
LONG_CONTEXT = ("First line of a made-up context.\n\nSecond paragraph of it, which is longer and says nothing at all "
                "of any use to anyone.")
LONG_ANSWER = "A made-up answer that is long enough to wrap in the editor of a pane this wide, " * 2 + "the end"
WORDS = ("The index page is to be called the fixture's own made-up index, and no other name will do for it at all, "
         "ever.")
FOOT = ["/Users/dev/scratch/proj", " ctx 12%  model m"]


def shot(name):
    return [line.rstrip() for line in FORM[name]["screen"]]


def asked(question=QUESTION, context=CONTEXT, **more):
    return Asked("call_1", None, question, context, (), **more)


def drawn(*form, **more):
    return ["pi 1.8  ~/work", "", " ask_user " + QUESTION, "", *input_form(*form, **more), *FOOT]


# The form, whole on its pane.

@pytest.mark.parametrize("name, question, context, text, width", [
    ("open", QUESTION, CONTEXT, "", 120), ("down", QUESTION, CONTEXT, "", 120), ("up", QUESTION, CONTEXT, "", 120),
    ("typed", QUESTION, CONTEXT, "Fixture notes", 120), ("erased-5", QUESTION, CONTEXT, "Fixture ", 120),
    ("typed-again", QUESTION, CONTEXT, "Fixture pages", 120), ("plain-open", PLAIN, None, "", 120),
    ("closed-open", CLOSED, None, "", 120), ("closed-typed", CLOSED, None, "Nothing", 120),
    ("closed-erased", CLOSED, None, "", 120), ("long-open", LONG, LONG_CONTEXT, "", 120),
    ("narrow-open", QUESTION, CONTEXT, "", 80)])
def test_the_form_is_read_with_the_words_over_it_its_line_and_its_panes_width(name, question, context, text, width):
    form = read_input(shot(name))
    words = squeezed(question) + ("" if context is None else "Context:" + squeezed(context))
    # a line that ends in a space shows it no more than a pane does: `Fixture ` reads as `Fixture`
    assert form == Input(words, text.rstrip(), width)
    assert asks(form, asked(question, context)) is True
    assert read_box(shot(name)) is None and read_editor(shot(name)) is None    # and it is no box of pi-ask-user's


def test_arrows_change_nothing_of_the_form():
    assert shot("open")[-14:] == shot("down")[-14:] == shot("up")[-14:]


@pytest.mark.parametrize("name, question, context, text, width", [
    ("open", QUESTION, CONTEXT, "", 120), ("typed", QUESTION, CONTEXT, "Fixture notes", 120),
    ("plain-open", PLAIN, None, "", 120), ("long-open", LONG, LONG_CONTEXT, "", 120),
    ("long-typed", LONG, LONG_CONTEXT, LONG_ANSWER, 120), ("narrow-open", QUESTION, CONTEXT, "", 80)])
def test_the_drawing_of_the_form_is_the_real_one(name, question, context, text, width):
    real = shot(name)
    lines = input_form(question, context, text, width=width)
    assert real[-len(lines) - 2:-2] == lines
    assert read_input(drawn(question, context, text, width=width)) == read_input(real)


# Its one line.

@pytest.mark.parametrize("count", [30, 76, 77, 78, 110])
def test_the_line_shows_a_text_whole_up_to_three_fewer_than_the_pane_has_columns_and_then_its_end(count):
    line = next(one for one in shot(f"tall-typed-{count}") if one.startswith(">"))
    assert line == ("> " + line_shows(WORDS[:count], 80)).rstrip()   # a last space is not on the screen (77)
    assert (line_shows(WORDS[:count], 80) == WORDS[:count]) is (count <= 77)
    assert len(line_shows(WORDS[:count], 80)) == min(count, 77)


def test_a_text_typed_at_once_shows_as_one_typed_in_parts_and_backspace_takes_its_last_character():
    lines = {name: next(one for one in shot(name) if one.startswith(">")) for name in (
        "tall-typed-110", "tall-typed-whole", "tall-erased-1", "tall-erased", "tall-erased-more")}
    assert lines["tall-typed-whole"] == lines["tall-typed-110"] == "> " + WORDS[-77:]
    assert lines["tall-erased-1"] == "> " + WORDS[:-1][-77:]
    assert lines["tall-erased"] == lines["tall-erased-more"] == ">"      # and on an empty line it takes nothing
    assert read_input(shot("long-typed")).text == line_shows(LONG_ANSWER, 120) == LONG_ANSWER[-117:]


def test_the_record_holds_the_answer_whole_whatever_the_line_showed():
    said = [entry["message"] for name in ("plain-open", "box-open", "narrow-open") for entry in FORM[name]["entries"]
            if entry["message"]["role"] == "toolResult"]
    assert [(one["details"]["response"], one["details"]["cancelled"], one["content"][0]["text"]) for one in said] == [
        ({"kind": "freeform", "text": text}, False, f"User answered: {text}")
        for text in ("Fixture pages", LONG_ANSWER, WORDS)]


def test_enter_on_an_empty_line_and_escape_cancel_the_question():
    said = [entry["message"] for name in ("closed-open", "long-open") for entry in FORM[name]["entries"]
            if entry["message"]["role"] == "toolResult"]
    assert [(one["details"]["response"], one["details"]["cancelled"], one["content"][0]["text"]) for one in said] == [
        (None, True, "User cancelled the question")] * 2


# What is no form.

@pytest.mark.parametrize("name", ["fresh", "box-open", "after", "box-editor-empty", "box-editor-words",
                                  "box-editor-escaped", "tall-open", "tall-typed-30", "tall-typed-whole"])
def test_what_shows_no_whole_form_is_not_read(name):
    assert read_input(shot(name)) is None


def test_a_form_taller_than_its_pane_shows_neither_its_rule_nor_its_keys():
    seen = shot("tall-open")
    assert not any(line.startswith(RULE) for line in seen) and " " + INPUT_KEYS not in seen
    assert [line for line in seen if line.startswith(">")] == [">"]


def changed(old, new, count=1):
    lines = drawn(QUESTION, CONTEXT, "Teal")
    assert sum(line == old for line in lines) >= count
    out, left = [], count
    for line in lines:
        swap = line == old and left > 0
        left -= swap
        out += (new if isinstance(new, list) else [new]) if swap else [line]
    return out


@pytest.mark.parametrize("old, new, count", [
    (" " + INPUT_KEYS, " enter submit  esc cancel", 1),                           # other keys than the form's own
    (" " + INPUT_KEYS, INPUT_KEYS, 1),                                             # not one column in
    (" " + INPUT_KEYS, [], 1),                                                     # no line of keys
    ("> Teal", "  Teal", 1),                                                       # no line of the answer
    ("> Teal", ">Teal", 1),
    ("> Teal", ["> Teal", "> Teal"], 1),
    (RULE * 80, RULE * 79, 1),                                                     # the two rules of two widths
    (RULE * 80, [], 1),                                                            # no rule over it
    (" " + QUESTION, QUESTION, 1),                                                 # the words not one column in
    (" " + QUESTION, [], 1),
    (FOOT[0], [RULE * 80, FOOT[0]], 1),                                            # another rule under it
    (FOOT[0], "\u2502 a frame's line", 1),
    (FOOT[0], [FOOT[0]] * 7, 1),                                                   # more under it than Pi's foot
])
def test_a_form_out_of_its_form_is_not_read(old, new, count):
    assert read_input(drawn(QUESTION, CONTEXT, "Teal")) == Input(
        squeezed(QUESTION) + "Context:" + squeezed(CONTEXT), "Teal", 80)
    assert read_input(changed(old, new, count)) is None


@pytest.mark.parametrize("at, line", [(-1, " more words"), (1, " more words"), (-3, " more words")])
def test_the_blank_lines_about_the_answer_and_the_keys_are_the_forms_own(at, line):
    lines = drawn(QUESTION, CONTEXT, "Teal")
    keys = lines.index(" " + INPUT_KEYS)
    assert lines[keys + at] == "" and read_input(lines) is not None
    assert read_input([*lines[:keys + at], line, *lines[keys + at + 1:]]) is None


def test_two_lines_alike_that_are_no_rules_bound_no_form():
    lines = ["= the same words =" if line == RULE * 80 else line for line in drawn(QUESTION, CONTEXT, "Teal")]
    assert lines.count("= the same words =") == 2 and read_input(lines) is None


def test_a_form_with_no_rule_under_it_is_read_by_the_rule_over_it_and_its_keys():
    # CC-183: Pi's full screen does not paint the last rows of a form taller than its room (`test_pibox_tall`).
    lines = drawn(QUESTION, CONTEXT, "Teal")
    whole = read_input(lines)
    assert lines[-3] == RULE * 80 and lines[-5] == " " + INPUT_KEYS
    assert read_input(lines[:-3] + FOOT) == whole and read_input(lines[:-4] + FOOT) == whole
    assert read_input(lines[:-2]) == whole
    assert read_input(lines[:-5] + FOOT) is None                     # its line of keys cut off too
    first = lines.index(RULE * 80)
    assert read_input(lines[:first] + lines[first + 1:-3] + FOOT) is None    # and one with no rule over it


def test_the_last_form_on_the_screen_is_the_one_read():
    lines = [*input_form(PLAIN), "", " ask_user " + PLAIN, " Cancelled", "", *input_form(QUESTION, CONTEXT), *FOOT]
    assert asks(read_input(lines), asked()) is True


# Whose form it is.

@pytest.mark.parametrize("question, context", [
    (PLAIN, None), (QUESTION, None), (QUESTION, CONTEXT + " And more."), (QUESTION + " Now?", CONTEXT),
    (QUESTION[:-1], CONTEXT), (None, CONTEXT), ("", None)])
def test_a_form_of_other_words_than_the_calls_is_not_its_own(question, context):
    form = read_input(shot("open"))
    assert asks(form, asked()) is True and asks(form, asked(question, context)) is False


def test_the_calls_words_are_compared_as_words_however_the_form_wraps_them():
    form = read_input(drawn(LONG, LONG_CONTEXT, width=64))
    assert asks(form, asked(LONG, LONG_CONTEXT)) is True
    assert asks(form, asked("  " + LONG.replace(" ", "\n") + "\n", "\n" + LONG_CONTEXT + "  ")) is True
    assert asks(form, asked(LONG, "   ")) is False
    assert asks(read_input(drawn(PLAIN)), asked(PLAIN, "  \n ")) is True      # a context of white space is none


def test_a_call_with_options_or_of_several_questions_has_no_form():
    form = read_input(shot("open"))
    assert asks(form, Asked("call_1", None, QUESTION, CONTEXT, (("Yes", None), ("No", None)))) is False
    assert asks(form, asked(batch=((QUESTION, CONTEXT, ()),))) is False


def test_the_drawing_helper_agrees_with_the_reader_on_what_a_line_shows():
    for width in (40, 80, 120):
        for count in (0, 1, width - 4, width - 3, width - 2, width + 40):
            text = ("abcdefghij" * 20)[:count]
            assert piboxes.line_shows(text, width) == line_shows(text, width)
