"""pi-ask-user's box where it is taller than the room it has, and where its context is opened (the contracts'
C8.15; CC-183): the frame whose bottom Pi's full screen does not draw, and the layout that puts the keys right
under the list. By the drawing of the box (`tests.piboxes`) and by real screens of a Pi with pi-ask-user under
the scripted provider (`fixtures/pi_tall_box.json`, made by `fixtures/record_pi_tall_box.py`)."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.executors import pibox
from agent_inbox.executors.pibox import fits, on_freeform, read_batch, read_box, read_editor, read_input, squeezed
from agent_inbox.readers.pinative import Asked, _call
from tests.piboxes import ARROW, BAR, HELP_OPENED, box

QUESTION = "Which store shall the index use?"
WORDS = "It is read by every tick and written by the sweeper alone, so it decides how long a tick waits. "
MORE = "And one thing more is to be said of it here, so that it runs on."
OPTIONS = (("SQLite", "One file. " + WORDS * 2 + MORE), ("Postgres", "The server. " + WORDS * 2 + MORE),
           ("Neither", "Keep it."))
SHORT = (("A flat file", None), ("The same store", None), ("Nothing at all", None))
CONTEXT = "Point one. " * 60
ASKED = Asked("call_1", None, QUESTION, CONTEXT, OPTIONS)
FOOT = ["~/work (main)", " ctx 12%  model m"]


def drawn(options=OPTIONS, **how):
    return box(QUESTION, list(options), context=CONTEXT, **how)


def opened(options=OPTIONS, rows=24, **how):
    return drawn(options, opened=rows, keys=HELP_OPENED, **how)


def asked(options=OPTIONS, **more):
    return dataclasses.replace(ASKED, options=options, **more)


# The keys right under the list: the box with its context opened.

def test_a_window_with_the_keys_right_under_its_line_is_read():
    lines = opened()
    at = next(index for index, line in enumerate(lines) if "(1/4)" in line)
    assert "type filter" in lines[at + 1]                            # no blank line between them
    got = read_box([*lines, *FOOT])
    assert got.window == 4 and got.highlighted() == 1 and [row.number for row in got.rows] == [1]
    assert fits(got, ASKED) is None
    third = read_box([*opened(selected=2), *FOOT])
    assert third.highlighted() == 3 and third.window == 4 and fits(third, ASKED) is None


def test_a_whole_list_with_the_keys_right_under_its_last_row_is_read():
    lines = opened(SHORT)
    at = next(index for index, line in enumerate(lines) if "Type something." in line)
    assert "type filter" in lines[at + 1]
    got = read_box([*lines, *FOOT])
    assert got.window is None and [row.number for row in got.rows] == [1, 2, 3, None] and got.freeform
    assert fits(got, asked(SHORT)) is None and got.highlighted() == 1
    assert read_box([*opened(SHORT, freeform=False), *FOOT]).freeform is False


def test_a_page_of_a_batch_has_its_own_hint_before_the_lists_keys():
    keys = "tab/shift+tab questions \u2022 " + HELP_OPENED
    lines = drawn(SHORT, opened=24, keys=keys)
    assert [row.number for row in pibox._box([line[2:-2] for line in lines[1:-1]], True).rows] == [1, 2, 3, None]


@pytest.mark.parametrize("old,new", [
    (f"{BAR}  type filter", f"{BAR}  kind filter"),                  # a line under the list that is no line of its keys
    (f"{BAR}  type filter", f"{BAR} type filter"),                   # and one that does not stand one column in
    (f"{BAR}  type filter", f"{BAR}   type filter"),
])
def test_a_line_under_the_list_that_is_not_its_keys_is_in_no_form_of_the_lists(old, new):
    for lines in (opened(SHORT), opened()):
        assert sum(old in line for line in lines) == 1
        assert read_box([line.replace(old, new) for line in lines]) is None


def test_a_row_after_the_windows_line_is_in_no_form_of_the_lists():
    lines = drawn()
    at = next(index for index, line in enumerate(lines) if "(1/4)" in line)
    row = f"{BAR}   3. Neither".ljust(78) + f" {BAR}"
    assert read_box(lines) is not None
    assert read_box([*lines[:at + 1], row, *lines[at + 1:]]) is None


# The frame with no bottom line: a box taller than the room that Pi's full screen has for it.

def test_a_frame_cut_off_below_its_list_is_read_as_the_whole_one_is():
    lines = drawn()
    whole = read_box(lines)
    blank = max(index for index, line in enumerate(lines) if line == f"{BAR} {'':76} {BAR}")
    assert "(1/4)" in lines[blank - 1] and "type filter" in lines[blank + 1]
    for end in range(blank, len(lines)):                             # cut at the window's line, the blank, the keys
        assert read_box([*lines[:end], *FOOT]) == whole, end
        assert read_box(lines[:end]) == whole, end                   # and with nothing under it at all
    assert fits(whole, ASKED) is None


def test_a_frame_cut_off_before_its_lists_end_is_not_read():
    lines = drawn(SHORT)
    last = next(index for index, line in enumerate(lines) if "Type something." in line)
    assert read_box([*lines[:last + 2], *FOOT]) is not None          # the blank line that ends the list was seen
    for end in range(1, last + 2):                                   # the top alone, the prompt, the filter, each row
        assert read_box([*lines[:end], *FOOT]) is None, end
        assert read_box(lines[:end]) is None, end
    windowed = drawn()
    at = next(index for index, line in enumerate(windowed) if "(1/4)" in line)
    assert read_box([*windowed[:at], *FOOT]) is None and read_box([*windowed[:at + 1], *FOOT]) is not None


def test_a_cut_frame_with_its_context_opened_is_read_once_the_keys_line_or_the_windows_was_seen():
    lines = opened(SHORT)
    last = next(index for index, line in enumerate(lines) if "Type something." in line)
    assert read_box([*lines[:last + 1], *FOOT]) is None              # the last row, and nothing that ends the list
    assert read_box([*lines[:last + 2], *FOOT]) == read_box(lines)   # the first line of the keys
    windowed = opened()
    at = next(index for index, line in enumerate(windowed) if "(1/4)" in line)
    assert read_box([*windowed[:at + 1], *FOOT]) == read_box(windowed)


def test_a_wide_box_whose_list_is_as_long_as_its_two_columns_ends_at_the_line_under_them():
    many = tuple((f"Option {n}", f"What option {n} would do.") for n in range(1, 10))
    lines = box(QUESTION, list(many), width=160)
    split = [index for index, line in enumerate(lines) if f" {BAR} " in line[2:-2]]
    whole = read_box(lines)
    assert [row.number for row in whole.rows] == [*range(1, 10), None]
    assert lines[split[-1]].startswith(f"{BAR}     Type something.")  # the list's last row on the columns' last line
    assert read_box([*lines[:split[-1] + 2], *FOOT]) == whole        # the blank line under them was seen
    assert read_box([*lines[:split[-1] + 1], *FOOT]) is None         # and here it was not


def test_a_wide_box_cut_off_inside_its_two_columns_is_read_once_the_lists_lines_were_over():
    lines = drawn(SHORT, width=160)
    split = [index for index, line in enumerate(lines) if f" {BAR} " in line[2:-2]]
    last = next(index for index, line in enumerate(lines) if "Type something." in line)
    assert last < split[-1] and lines[last + 1][2:40].strip() == ""  # the description at the right runs on
    assert read_box([*lines[:last + 2], *FOOT]) == read_box(lines)
    assert read_box([*lines[:last + 1], *FOOT]) is None


def test_a_wide_box_cut_off_is_read_once_its_list_was_seen_to_end():
    lines = drawn(SHORT, width=160)
    whole = read_box(lines)
    split = [index for index, line in enumerate(lines) if "Filter:" in line or f" {BAR} " in line[2:-2]]
    assert whole is not None and len(split) >= 5
    assert read_box([*lines[:split[-1] + 2], *FOOT]) == whole        # the blank line under the two columns
    assert read_box([*lines[:split[2] + 1], *FOOT]) is None          # cut in the middle of the rows


def test_what_stands_under_a_cut_frame_is_no_part_of_it():
    lines = drawn()[:-1]
    whole = read_box(drawn())
    widget = ["\u256d\u2500 a widget \u2500\u256e", f"{BAR} {ARROW} 1. Other {BAR}", "\u2570\u2500\u256f"]
    assert read_box([*lines, *widget]) == whole
    assert read_box([*lines, "", f"{BAR} {ARROW} 9. Other {BAR}"]) == whole


# Whether a window is the call's box.

def test_a_window_that_does_not_show_the_typed_answers_row_is_counted_by_the_call():
    got = read_box(drawn())
    assert got.window == 4 and got.freeform is False and [row.number for row in got.rows] == [1, 2]
    assert fits(got, ASKED) is None
    # One row more than a call with no typed row gives it: a comment's row, by the count, not yet seen (CC-184).
    assert fits(got, asked(freeform=False)) == pibox.UNSEEN
    bare = read_box(drawn(freeform=False))
    assert bare.window == 3 and fits(bare, asked(freeform=False)) is None and fits(bare, ASKED) == "options"
    assert fits(got, asked(OPTIONS[:1])) == "options" and fits(got, asked((*OPTIONS, ("Fourth", None)))) == "options"
    assert fits(got, asked(OPTIONS[:2])) == pibox.UNSEEN             # two options, a comment's row and the typed one


def test_a_window_that_hides_a_comments_row_is_the_calls_box_with_that_row_unseen():
    hidden = read_box(drawn(comment=False))
    assert hidden.window == 5 and hidden.comment is None             # the row is there and is not shown
    assert fits(hidden, ASKED) == pibox.UNSEEN                       # CC-184: no refusal; `test_pibox_comment.py`
    seen = read_box(drawn(comment=False, selected=2))
    assert seen.window == 5 and seen.comment is False and fits(seen, ASKED) is None
    assert fits(read_box(drawn(comment=True, selected=2)), ASKED) == "comment"


def test_an_option_shown_alone_and_cut_is_the_calls_by_its_title_and_the_descriptions_beginning():
    long = (("Yes", WORDS * 12), ("No", None))
    got = read_box(drawn(long))
    assert got.window == 3 and [row.number for row in got.rows] == [1]
    text = got.rows[0].text
    full = squeezed("Yes" + WORDS * 12)
    assert text.startswith("Yes") and text != full and full.startswith(text)
    assert fits(got, asked(long)) is None
    assert fits(got, asked((("Yes", "Another reason. " + WORDS * 12), ("No", None)))) == "options"
    assert fits(got, asked((("Yes, at once", WORDS * 12), ("No", None)))) == "options"   # the title is compared whole
    # Two options shown: each is whole, and a beginning is not enough.
    two = read_box(drawn())
    assert fits(two, ASKED) is None
    assert fits(two, asked(((OPTIONS[0][0], OPTIONS[0][1] + " And more."), *OPTIONS[1:]))) == "options"
    # Nor in a list that shows every row, of one option.
    one = (("Yes", "Because."),)
    every = read_box(drawn(one, freeform=False))
    assert every.window is None and len(every.rows) == 1 and fits(every, asked(one, freeform=False)) is None
    assert fits(every, asked((("Yes", "Because. And more."),), freeform=False)) == "options"
    # A title that is itself cut is no title: the whole of it is compared.
    part = dataclasses.replace(got, rows=(dataclasses.replace(got.rows[0], text="Ye"),))
    assert fits(part, asked(long)) == "options"
    assert fits(dataclasses.replace(got, rows=(dataclasses.replace(got.rows[0], text="Yes"),)), asked(long)) is None


def test_a_lone_option_that_the_call_gives_no_description_is_its_title_and_nothing_after_it():
    long = (("Yes", WORDS * 12), ("No", None))
    got = read_box(drawn(long))
    assert got.window == 3 and len(got.rows) == 1 and got.rows[0].text.startswith("YesItis")
    bare = asked((("Yes", None), ("No", None)))
    assert fits(got, bare) == "options"                              # more words after the title than the call has
    assert fits(dataclasses.replace(got, rows=(dataclasses.replace(got.rows[0], text="Yes"),)), bare) is None


def test_a_lone_row_under_another_options_number_is_not_that_option():
    pair = (("Yes", "At once. " + WORDS * 12), ("Yes, later", "After the release. " + WORDS * 12), ("No", None))
    one, two = read_box(drawn(pair)), read_box(drawn(pair, selected=1))
    for got, number in ((one, 1), (two, 2)):                         # each alone in its window, cut, and the call's
        assert (got.window, [row.number for row in got.rows], got.highlighted()) == (4, [number], number)
        assert fits(got, asked(pair)) is None
    assert two.rows[0].text.startswith(squeezed("Yes"))              # the same beginning as the first one's title
    for got, other in ((two, 1), (one, 2)):                          # the one's words under the other's number
        moved = dataclasses.replace(got, rows=(dataclasses.replace(got.rows[0], number=other),))
        assert fits(moved, asked(pair)) == "options"
    # And the call's options in another order are other options under these numbers.
    assert fits(one, asked((pair[1], pair[0], pair[2]))) == "options"


def test_a_list_that_shows_every_row_has_the_typed_row_only_where_it_shows_it():
    bare = read_box(drawn(SHORT, freeform=False))
    assert bare.window is None and bare.freeform is False
    assert pibox.typed_row(bare, asked(SHORT)) is False              # whatever the call says of it
    assert pibox.typed_row(read_box(drawn(SHORT)), asked(SHORT, freeform=False)) is True


def test_the_pointer_on_the_typed_answers_row_of_a_window_is_told():
    got = read_box(drawn(selected=3))
    assert got.window == 4 and got.freeform and got.rows[-1].selected and fits(got, ASKED) is None
    assert on_freeform(got) is True
    assert on_freeform(read_box(drawn(selected=2))) is False


# Real screens (`fixtures/pi_tall_box.json`): a Pi 1.8.0 with pi-ask-user 0.17.2, its full screen, a foot of two.

REAL = json.loads((Path(__file__).parent / "fixtures" / "pi_tall_box.json").read_text())
CALLS = {name: _call("call_t", None, arguments) for name, arguments in REAL["asked"].items()}
TOP, BOTTOM = "\u256d", "\u2570"


def real(name):
    return [line.rstrip() for line in REAL["runs"][name]["screen"]]


def bottomed(name):
    return any(line.startswith(BOTTOM) for line in real(name))


def test_the_fixture_is_what_it_says():
    assert len(REAL["runs"]) == 49 and "tuiMode fullscreen" in REAL["about"][1]
    assert all(len(run["screen"]) == run["size"][1] for run in REAL["runs"].values())
    assert CALLS["tall"].context and len(CALLS["tall"].options) == 3 and CALLS["tall"].freeform
    assert bottomed("fills") and not bottomed("cut-1")              # one row fewer, and the bottom line is gone


@pytest.mark.parametrize("name,call,whole,rows,pointer,window", [
    ("fills", "tall", True, [1, 2], 1, 4),                           # 80x25: the box of 22 lines has its room
    ("cut-1", "tall", False, [1, 2], 1, 4),                          # 80x24: Pi's foot stands where the bottom was
    ("cut-1-digit-2", "tall", True, [2, 3, None], 2, 4),             # the window follows the pointer, two lines shorter
    ("cut-1-digit-3", "tall", True, [2, 3, None], 3, 4),
    ("cut-1-digit-1", "tall", False, [1, 2], 1, 4),
    ("cut-23", "tall", False, [1, 2], 1, 4),                         # the second line of keys gone, one of the foot's
    ("cut-22", "tall", False, [1, 2], 1, 4),
    ("cut-21", "tall", False, [1, 2], 1, 4),                         # the blank line under the list the last seen
    ("cut-20", "tall", False, [1, 2], 1, 4),                         # the window's line the last seen
    ("open", "tall", True, [1], 1, 4),                               # the context opened: the keys under `(1/4)`
    ("open-digit-3", "tall", True, [3, None], 3, 4),
    ("open-16", "tall", True, [3, None], 3, 4),
    ("open-12", "tall", False, [3], 3, 4),
    ("open-tall", "tall", True, [1, 2, 3, None], 3, None),           # 108x60: every row, the keys under the last
    ("open-wide", "tall", True, [1, 2, 3, None], 3, None),           # 160 columns: the list at the left of a line
    ("wide", "tall", True, [1, 2, 3, None], 3, None),
    ("wide-cut-20", "tall", True, [1, 2, 3, None], 3, None),
    ("wide-cut-16", "tall", False, [1, 2, 3, None], 3, None),
    ("typed-row", "tall", True, [2, 3, None], None, 4),
    ("open-typed-row", "tall", True, [3, None], None, 4),
    ("short", "short", True, [1, 2, 3, None], 1, None),
    ("short-open", "short", True, [1, 2, 3, None], 1, None),         # the keys right under `Type something.`
    ("short-open-14", "short", True, [1, 2, 3, None], 1, None),
    ("long", "long", True, [1], 1, 3),                               # option 1 alone, its description cut
    ("long-digit-2", "long", True, [2, None], 2, 3),
    ("long-open", "long", True, [1], 1, 3),
])
def test_a_real_box_is_read_whole_or_cut_and_is_its_calls(name, call, whole, rows, pointer, window):
    got = read_box(real(name))
    assert bottomed(name) is whole
    assert ([row.number for row in got.rows], got.highlighted(), got.window) == (rows, pointer, window)
    assert fits(got, CALLS[call]) is None
    assert fits(got, CALLS["short" if call != "short" else "tall"]) in ("question", "options")
    assert read_editor(real(name)) is None and read_batch(real(name)) is None and read_input(real(name)) is None


@pytest.mark.parametrize("name", ["cut-19", "cut-18", "cut-16", "cut-12", "typed-row-14"])
def test_a_real_box_cut_off_inside_its_list_is_not_read(name):
    lines = real(name)
    assert any(line.startswith(pibox.TOP) for line in lines) and not bottomed(name)
    assert read_box(lines) is None


def test_a_real_box_too_small_to_show_a_window_is_read_and_is_not_the_calls():
    got = read_box(real("open-9"))                                   # 80x9: one line of option 3, no `(3/4)`
    assert [row.number for row in got.rows] == [3] and got.window is None and got.prompt.startswith("\u2193")
    assert fits(got, CALLS["tall"]) == "question"                    # the mark of a cut prompt stands before its words
    assert fits(dataclasses.replace(got, prompt=got.prompt[1:]), CALLS["tall"]) == "options"


def test_the_real_cut_description_is_a_beginning_of_the_calls():
    got = read_box(real("long"))
    title, description = CALLS["long"].options[0]
    full = squeezed(title + description)
    assert got.rows[0].text != full and full.startswith(got.rows[0].text)
    assert len(read_box(real("long-open")).rows[0].text) < len(got.rows[0].text)     # less room, less of it


def test_the_pointer_on_the_real_typed_row_of_a_window_is_told():
    for name in ("typed-row", "open-typed-row"):
        assert on_freeform(read_box(real(name))) is True and pibox.typed_row(read_box(real(name)), CALLS["tall"])
    hidden = read_box(real("cut-1"))
    assert hidden.freeform is False and on_freeform(hidden) is False
    assert pibox.typed_row(hidden, CALLS["tall"]) is True            # the call gives it the row, out of the window
    assert pibox.typed_row(hidden, dataclasses.replace(CALLS["tall"], freeform=False)) is False


def test_the_drawing_of_a_tall_box_reads_as_the_real_one_does():
    keys = ("type filter \u2022 ctrl+e expand context \u2022 backspace/shift+backspace erase \u2022 \u2191\u2193 "
            "navigate \u2022 enter select \u2022 esc clear/cancel \u2022 ctrl+c cancel")
    call = CALLS["tall"]
    lines = box(call.question, list(call.options), context=call.context, keys=keys)
    whole = real("fills")
    top = next(index for index, line in enumerate(whole) if line.startswith(TOP))
    assert "Context (32 lines)" in whole[top + 4] and "Context (" in lines[4]   # the real one's is in paragraphs
    assert lines[:4] + lines[5:] == whole[top:top + 4] + whole[top + 5:top + len(lines)]   # else line for line
    assert read_box(real("cut-1")) == read_box(whole)                # the real cut one reads as the real whole one

    def listed(got):
        return dataclasses.replace(got, prompt="")                   # but for the count of the context's lines

    assert listed(read_box(lines[:-1])) == listed(read_box(whole))
    for selected, name in ((1, "cut-1-digit-2"), (2, "cut-1-digit-3")):
        assert listed(read_box(box(call.question, list(call.options), context=call.context, keys=keys,
                                   selected=selected))) == listed(read_box(real(name)))
    opened_keys = keys.replace("expand context", "collapse context \u2022 PgUp/PgDn prompt")
    for name, rows, selected in (("open", 24, 0), ("open-digit-3", 24, 2), ("open-16", 16, 2), ("open-tall", 60, 2)):
        seen = real(name)
        top = next(index for index, line in enumerate(seen) if line.startswith(TOP))
        drawn_open = box(call.question, list(call.options), context=call.context, keys=opened_keys, opened=rows,
                         selected=selected, width=REAL["runs"][name]["size"][0])
        got, want = read_box(drawn_open), read_box(seen)
        assert (got.rows, got.window, got.query) == (want.rows, want.window, want.query), name
        if rows < 60:                                                # the prompt cut to its room: the same height
            assert len(drawn_open) == next(at for at, line in enumerate(seen) if line.startswith(BOTTOM)) - top + 1


# The editor of a typed answer, a batch's page and Pi's own input form, in the same two forms.

EDITED = "Use the flat file until the release, then SQLite beside the log."


@pytest.mark.parametrize("name,whole,text", [
    ("editor", True, ""), ("editor-words", True, EDITED),
    ("editor-14", False, EDITED),                                    # cut off under its second rule: the keys unseen
    ("editor-open", True, EDITED),                                   # the context opened: the keys under the rule
    ("editor-open-14", True, EDITED),
])
def test_a_real_editor_is_read_whole_cut_under_its_text_or_with_its_keys_under_its_rule(name, whole, text):
    got = read_editor(real(name))
    assert bottomed(name) is whole and got is not None
    assert got.text == squeezed(text) and got.prompt.startswith(squeezed(CALLS["tall"].question)[:60])
    assert read_box(real(name)) is None


@pytest.mark.parametrize("name", ["editor-11", "editor-9"])
def test_a_real_editor_whose_top_went_off_the_room_is_not_read(name):
    lines = real(name)                                               # the cursor's line is kept, and the top is not
    assert not any(line.startswith(TOP) for line in lines) and any(EDITED in line for line in lines)
    assert read_editor(lines) is None and read_box(lines) is None


def test_a_cut_editor_is_read_only_with_both_its_rules():
    lines = real("editor-14")
    top = next(index for index, line in enumerate(lines) if line.startswith(TOP))
    rules = [index for index, line in enumerate(lines) if set(line[2:-2]) == {"\u2500"}]
    assert len(rules) == 2 and read_editor(lines) is not None
    assert read_editor([*lines[:rules[1]], lines[-1]]) is None       # cut before the second rule: the text not whole
    assert read_editor([*lines[:rules[1] + 1], lines[-1]]) is not None
    other = [line.replace("Custom response ", "Optional comment") for line in lines]
    assert read_editor(other) is None and read_editor(lines[top:]) is not None
    # Under the second rule nothing but the editor's own keys: a comment's, seen, are not.
    whole = real("editor-words")
    at = next(index for index, line in enumerate(whole) if "enter submit" in line)
    wrong = whole[at].replace("enter submit \u2022", "enter submit/skip \u2022")
    assert read_editor([*whole[:at], wrong, lines[-1]]) is None
    assert read_editor([*whole[:at + 1], lines[-1]]) is not None


def test_a_whole_editor_with_no_line_of_keys_is_none():
    whole = real("editor-words")
    at = next(index for index, line in enumerate(whole) if "enter submit" in line)
    assert whole[at + 1].startswith(BOTTOM) and read_editor(whole) is not None
    assert read_editor([*whole[:at], *whole[at + 1:]]) is None       # the frame whole, and nothing under the rule
    assert read_editor([*whole[:at], whole[-1]]) is not None         # cut off there, it is the editor still


def test_the_editor_of_a_batchs_page_is_read_cut_off_as_a_questions_own_is():
    from tests.piboxes import BATCH_EDITOR_KEYS, batch_title, editor
    lines = editor(QUESTION, "Teal, please", title=batch_title((False, False), 0), keys=BATCH_EDITOR_KEYS)
    rules = [index for index, line in enumerate(lines) if set(line[2:-2]) == {"\u2500"}]
    whole = read_batch(lines)
    assert whole.editor == pibox.Editor(squeezed(QUESTION), "Teal,please") and whole.box is None
    assert read_batch([*lines[:rules[1] + 1], *FOOT]).editor == whole.editor
    assert read_batch([*lines[:rules[1]], *FOOT]).editor is None
    assert read_batch([*lines[:-3], lines[-1]]).editor is None       # whole, and no line of keys


@pytest.mark.parametrize("name,whole,page,rows,window", [
    ("batch", False, 0, [1, 2], 4), ("batch-22", False, 0, [1, 2], 4), ("batch-open", True, 0, [1], 4),
    ("batch-page-2", True, 1, [1, 2, 3, None], None)])
def test_a_real_page_of_a_batch_is_read_whole_or_cut(name, whole, page, rows, window):
    batch = read_batch(real(name))
    assert bottomed(name) is whole and batch.page == page and batch.review is None
    assert ([row.number for row in batch.box.rows], batch.box.window) == (rows, window)
    question, context, options = CALLS["batch"].batch[page]
    assert fits(batch.box, Asked("call_t", None, question, context, options)) is None
    assert read_box(real(name)) is None


def test_a_page_of_a_batch_cut_off_inside_its_list_has_no_box():
    lines = real("batch")
    at = next(index for index, line in enumerate(lines) if "(1/4)" in line)
    assert read_batch([*lines[:at + 1], lines[-1]]).box is not None
    cut = read_batch([*lines[:at], lines[-1]])
    assert (cut.page, cut.box, cut.editor, cut.review) == (0, None, None, None)


def test_a_real_review_is_read_whole_and_not_once_it_scrolls():
    batch = read_batch(real("batch-review"))
    assert pibox.reviewed(batch, CALLS["batch"].batch) == ("Postgres", "A flat file")
    small = read_batch(real("batch-review-8"))                       # pi-ask-user's own cap: one line, marked
    assert small.page is None and small.review is None
    cut = [line for line in real("batch-review") if not line.startswith(BOTTOM)]
    assert read_batch(cut) is None                                   # and a review with no bottom line is none


@pytest.mark.parametrize("name,asks", [("form-60", True), ("form-47", True),
                                       ("form-45", True)])           # its second rule cut off, one line of the foot
def test_a_real_input_form_is_read_whole_and_with_its_second_rule_cut_off(name, asks):
    form = read_input(real(name))
    assert form is not None and form.width == 80 and form.text == ""
    assert pibox.asks(form, CALLS["bare"]) is asks


def test_a_real_input_form_taller_than_its_room_is_not_read():
    lines = real("form")                                             # 80x24: the cursor's line kept, the top gone
    assert lines[-2] == ">" and not any(line.startswith("\u2500") for line in lines)
    assert read_input(lines) is None


def test_a_cut_input_form_is_read_by_its_first_rule_and_its_keys():
    lines = real("form-45")
    keys = next(index for index, line in enumerate(lines) if line == " " + pibox.INPUT_KEYS)
    assert lines[keys + 1] == "" and not lines[keys + 2].startswith("\u2500")
    whole = read_input(real("form-47"))
    assert read_input(lines) == whole
    assert read_input([*lines[:keys + 1], lines[-1]]) == whole       # the blank line under the keys cut off too
    assert read_input(lines[:keys + 1]) == whole                     # and nothing under the keys at all
    assert read_input([*lines[:keys], lines[-1]]) is None            # the keys not seen
    assert read_input([*lines[:keys + 1], "", "\u2500" * 40]) is None    # a rule that is not the form's own
    assert read_input([*lines[:keys + 1], *(["x"] * 7)]) is None     # more under it than Pi's foot
    assert read_input([*lines[:keys + 1], "\u2502 x \u2502"]) is None
    assert read_input([line for line in lines[:keys + 1] if not line.startswith("\u2500")]) is None  # no first rule
