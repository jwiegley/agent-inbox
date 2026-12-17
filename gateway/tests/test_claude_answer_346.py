"""John's answers given in Claude Code's dialog as Claude Code 2.1.346 draws it (the contracts' C8.16, C8.18 and
C8.19, "The dialog as Claude Code 2.1.346 draws it"; found on 2026-12-16, when every keyed answer to a Claude
session's dialog on hera stopped `not_sent` with the reader's word `no_frame`): the executors' whole paths, a tap, a
form to its review and its submit, the boxes of a question that takes several, and his own words, each over a pane
that draws the later dialog and moves as the captures show it moving.

The panes are the other tests' own (`test_claude_answer.Dialog`, `test_typed_answer.Typing`,
`test_form_typed.TypedTabs`, `claudechecks.Boxes`), each with its screen drawn by the later drawings, which
`test_claudebox_346` holds to the real captures line for line (`claudeboxes.dialog_346`, `tabbed_346`, `review_346`;
`devfleet.choicepanes.Dialog` with `panes.LAYOUT_346`), and with what the captures show of the keys: Down on the
dialog's last row leaves the pointer there, there being no `Chat about this`; and Enter on `Submit` of one question
that takes several answers the call at once, with no review."""
import json

import pytest

from agent_inbox.devfleet import choicepanes, panes
from agent_inbox.executors import claudebox, native, nativeform, ownsubmit
from agent_inbox.formsteps import Progress, read_forms
from agent_inbox.logrule import READS
from agent_inbox.readers import claudenative
from agent_inbox.readers.pinative import Reading
from agent_inbox.store import get_item
from agent_inbox.vocab import REVIEW_ASK
from tests import (claudechecks, test_choice_answer, test_claude_answer, test_claude_menu_screen, test_claudebox_346,
                   test_code_mode, test_form_typed, test_typed_answer)
from tests.claudeboxes import dialog_346, review_346, screen, tabbed_346
from tests.claudechecks import MANY, ONE
from tests.test_claude_answer import ID, QUESTION
from tests.test_form_answer import COLOUR
from tests.test_form_typed import PLAIN_SIZE
from tests.test_native_answer import answer, receipt
from tests.test_own_submit import tap
from tests.test_typed_answer import TEXT

pytestmark = pytest.mark.usefixtures("no_waits")
ROWS = len(QUESTION["options"]) + 1  # the typed answer's row, the dialog's last


class Drawn:
    """What makes a pane of one question that takes one choice the later one: its screen, and its last row."""

    def shown(self):
        if not self.open or self.drawn is not None:
            return super().shown()
        return screen(dialog_346(self.question["question"], self.question["header"], self.options(),
                                 pointer=self.pointer))

    def press(self, key):
        super().press(key)
        self.pointer = min(self.pointer, len(self.question["options"]) + 1)   # Down on the last row stays there


class Plain(Drawn, test_claude_answer.Dialog):
    """The pane of one question that takes one choice, drawn as 2.1.346 draws it."""


class Late(Drawn, test_claude_menu_screen.Late):
    """The same for a session whose transcript gains the line of its call late (CC-178)."""


class Scripted(Drawn, test_code_mode.Scripted):
    """And for a Code Mode session, whose script asks (C8.20)."""


class Typed(test_typed_answer.Typing):
    """The same with its typed answer's row worked as `Typing` works it."""

    def shown(self):
        if not self.open or self.drawn is not None:
            return test_claude_answer.Dialog.shown(self)
        return screen(dialog_346(self.question["question"], self.question["header"], self.options(),
                                 pointer=self.pointer, typed=self.typed))

    def press(self, key):
        super().press(key)
        self.pointer = min(self.pointer, self.own())


class Tabs(test_form_typed.TypedTabs):
    """The pane of a call of several questions, each tab with its typed answer's row, and the review."""

    def shown(self):
        if not self.open or self.drawn is not None:
            return super().shown()
        form = [one[:3] for one in self.drawable()]
        if self.on_review():
            return screen(review_346(form, self.ticked, self.answers, pointer=self.pointer))
        return screen(tabbed_346(form, self.ticked, self.tab, pointer=self.pointer, typed=self.typed))

    def press(self, key):
        super().press(key)
        if self.open and not self.on_review():
            self.pointer = min(self.pointer, self.own())


class Boxes(claudechecks.Boxes):
    """The pane of a call whose dialog has boxes, drawn and moved by the fixture fleet's own later dialog."""

    def __init__(self, root, **more):
        super().__init__(root, **more)
        self.dialog = choicepanes.Dialog(self.questions, width=200, layout=panes.LAYOUT_346)


@pytest.fixture(autouse=True)
def later(monkeypatch):
    """Every pane that the other tests' `made` builds is the later one."""
    monkeypatch.setattr(test_claude_answer, "Dialog", Plain)
    monkeypatch.setattr(test_typed_answer, "Typing", Typed)
    monkeypatch.setattr(test_form_typed, "TypedTabs", Tabs)
    monkeypatch.setattr(test_choice_answer, "Boxes", Boxes)
    monkeypatch.setattr(test_code_mode, "Scripted", Scripted)


def state(ctx):
    item = get_item(ctx.db, ID)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def records(ctx):
    return [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]


def stops(ctx):
    """The causes of the answers that stopped, by the audit: none of an answer that went through."""
    return [one["reason"] for one in records(ctx) if one["status"] == "not_sent"]


# One question that takes one choice.

def test_a_tap_is_carried_into_the_later_dialog_by_an_arrow_and_enter_and_the_transcript_confirms_it(tmp_path):
    ctx, pane, item = test_claude_answer.made(tmp_path)
    box = claudebox.read_box(pane.shown())
    assert pane.shown()[4] == "  Ask \u00b7 Store" and (box.typed, box.chat) == (ROWS, None)   # the later dialog
    status, body = answer(ctx, item, "2")
    assert status == 202 and pane.keys == ["Down", "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: "Postgres"}
    assert [(one["status"], one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", 0, 1)]
    assert stops(ctx) == []                                          # and nothing of it was `not_sent`


@pytest.mark.parametrize("stands,choice,keys", [
    (1, "1", ["Down", "Up", "Enter"]),                               # there already: seen to leave it and come back
    (1, "3", ["Down", "Down", "Enter"]),
    (3, "3", ["Down", "Up", "Enter"]),                               # the row after the last option is the typed one
    (ROWS, "3", ["Up", "Enter"]),                                    # from `Type something else`, the last row
    (ROWS, "1", ["Up", "Up", "Up", "Enter"]),
    (2, "3", ["Down", "Enter"]),
])
def test_the_pointer_is_walked_through_the_later_dialog_and_seen_after_each_arrow(tmp_path, stands, choice, keys):
    ctx, pane, item = test_claude_answer.made(tmp_path)
    pane.pointer = stands
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {
        QUESTION["question"]: QUESTION["options"][int(choice) - 1]["label"]}
    assert not any(key in "123456789" for key in pane.keys)          # no digit, which answers at once here too


def test_a_later_dialog_cut_off_or_of_another_question_gets_no_key(tmp_path):
    whole = dialog_346(QUESTION["question"], QUESTION["header"], [
        (one["label"], one["description"] or None) for one in QUESTION["options"]])
    for name, drawn, why in (("foot", whole[:-1], "no_box"),          # its foot off the screen
                             ("other", dialog_346("Which other store?", "Store", [("SQLite", "One file."),
                                                                                  ("Postgres", None)]), "other_box"),
                             ("header", [whole[0], "  Ask \u00b7 Other", *whole[2:]], "other_box")):
        ctx, pane, item = test_claude_answer.made(tmp_path / name)
        pane.drawn = drawn
        assert answer(ctx, item, "2")[0] == 202
        test_claude_answer.stopped(ctx, pane, why)


# His own words.

def test_his_words_are_typed_into_the_later_dialogs_last_row_and_the_transcript_confirms_them(tmp_path):
    ctx, pane = test_typed_answer.made(tmp_path)
    assert get_item(ctx.db, ID)["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    status, body = test_typed_answer.reply(ctx, TEXT)
    assert status == 202 and pane.keys == ["Down", "Down", "Down", ("type", TEXT), "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered_text")
    assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: TEXT}


def test_a_pointer_on_the_last_row_already_is_seen_to_move_up_and_back_before_anything_is_typed(tmp_path):
    # Down on that row would leave the pointer where it is (the capture `single-typed-down`), and there is no row
    # under it to be seen on: the pointer is seen on the option over it, and then on the row again.
    ctx, pane = test_typed_answer.made(tmp_path)
    pane.pointer = ROWS
    assert test_typed_answer.reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Up", "Down", ("type", TEXT), "Enter"] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: TEXT}


def test_words_long_enough_to_wrap_under_the_last_row_are_seen_whole_and_entered(tmp_path):
    words = " ".join([TEXT] * 6)                                     # wider than the pane: they go on under the row
    ctx, pane = test_typed_answer.made(tmp_path)
    at_enter = []
    pane.on_key = lambda key: at_enter.append(pane.shown()) if key == "Enter" else None
    assert test_typed_answer.reply(ctx, words)[0] == 202
    assert pane.keys == ["Down", "Down", "Down", ("type", words), "Enter"] and not pane.open
    assert sum("is no word of mine" in line for line in at_enter[0]) == 2   # the row's line, and one under it
    assert receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: words}


def test_a_last_row_that_holds_words_already_gets_no_key(tmp_path):
    ctx, pane = test_typed_answer.made(tmp_path)
    pane.pointer, pane.typed = ROWS, "left here"
    assert test_typed_answer.reply(ctx, TEXT)[0] == 202
    assert pane.keys == [] and pane.open
    test_typed_answer.not_sent(ctx, "typed_into")


# A call of several questions.

def test_a_form_is_answered_a_tap_a_question_and_its_review_is_read_by_its_headers_and_submitted(tmp_path):
    ctx, pane = test_form_typed.made(tmp_path)
    assert pane.shown()[4] == "  Ask  Colour   Size   Submit"         # the later line of tabs
    assert tap(ctx, "2") == 202                                      # Green
    assert pane.keys == ["Down", "Enter"] and pane.ticked == [True, False]
    assert pane.shown()[4] == "  Ask  Colour \u2714   Size   Submit"
    assert receipt(ctx)["code"] == "chosen" and read_forms(ctx.db)[ID] == Progress(2, ("Green", None))
    pane.keys.clear()
    assert tap(ctx, "1") == 202                                      # Small, and the gateway submits the review itself
    assert pane.keys == ["Down", "Up", "Enter", "Down", "Up", "Enter"] and not pane.open
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: "Green",
                                                            PLAIN_SIZE["question"]: "Small"}
    assert state(ctx)[0] == "answered"
    assert [(one["status"], one.get("step")) for one in records(ctx)] == [
        ("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("answered", 3)]
    assert stops(ctx) == []


def test_the_review_left_to_him_is_submitted_by_his_own_tap(tmp_path, monkeypatch):
    monkeypatch.setattr(ownsubmit, "submit_only", lambda item: None)  # as where the gateway's own submit is not made
    ctx, pane = test_form_typed.made(tmp_path)
    assert tap(ctx, "3") == 202 and tap(ctx, "2") == 202
    item = get_item(ctx.db, ID)
    assert (item["state"], item["form"]["review"], item["ask"]) == ("open", True, REVIEW_ASK) and pane.open
    assert pane.shown()[6:9] == ["  Colour:  Blue", "  Size:    Large", ""]
    pane.keys.clear()
    assert tap(ctx, "1") == 202                                      # Submit: the pointer seen to move, then Enter
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: "Blue",
                                                            PLAIN_SIZE["question"]: "Large"}


def test_his_words_on_a_forms_step_are_typed_into_its_tabs_last_row_and_the_review_shows_them(tmp_path):
    ctx, pane = test_form_typed.made(tmp_path)
    assert test_form_typed.reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Down", "Down", "Down", ("type", TEXT), "Enter"] and pane.ticked == [True, False]
    assert receipt(ctx)["code"] == "chosen"
    pane.keys.clear()
    assert tap(ctx, "2") == 202                                      # Large, and the review, which shows his words
    assert not pane.open and state(ctx)[0] == "answered"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: TEXT,
                                                            PLAIN_SIZE["question"]: "Large"}


def test_a_tabs_last_row_under_the_pointer_already_is_reached_by_up_and_down(tmp_path):
    ctx, pane = test_form_typed.made(tmp_path)
    pane.pointer = pane.own()
    assert test_form_typed.reply(ctx, TEXT)[0] == 202
    assert pane.keys[:4] == ["Up", "Down", ("type", TEXT), "Enter"] and pane.ticked[0]


# A question that takes several options.

def test_the_boxes_of_one_question_are_checked_and_enter_on_submit_answers_the_call_with_no_review(tmp_path):
    ctx, pane, item = test_choice_answer.made(tmp_path)
    assert pane.shown()[4] == "  Ask \u00b7 Fixtures" and item["select"] == "many"
    assert test_choice_answer.through(ctx, "1", "3") == 202
    # each box by its digit, the pointer down to `Submit`, and ONE Enter: the later dialog has no review
    assert pane.keys == ["1", "3", "Down", "Down", "Down", "Down", "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    assert pane.entries[-1]["toolUseResult"]["answers"] == {MANY["question"]: "Alpha notes, Gamma index"}
    assert [(one["status"], one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", 2, 4)]


def test_a_pointer_found_under_the_boxes_is_brought_up_to_them_before_a_digit(tmp_path):
    ctx, pane, item = test_choice_answer.made(tmp_path)
    pane.dialog.pointer = choicepanes.ACTION                          # on `Submit`, the later dialog's last row
    assert test_choice_answer.through(ctx, "2") == 202
    assert pane.keys == ["Up", "Up", "2", "Down", "Down", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {MANY["question"]: "Beta ledger"}


def test_boxes_found_checked_in_the_later_dialog_send_nothing(tmp_path):
    ctx, pane, item = test_choice_answer.made(tmp_path)
    pane.dialog.key("2")
    assert test_choice_answer.check(ctx, item, "1", "3")[0] == 202
    test_choice_answer.stopped(ctx, pane, "boxes_checked")


def test_an_enter_on_submit_that_the_record_does_not_confirm_is_uncertain(tmp_path):
    ctx, pane, item = test_choice_answer.made(tmp_path)
    pane.on_key = lambda key: key == "Enter"                         # the Enter lost: no result ever comes
    assert test_choice_answer.check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == ["1", "3", "Down", "Down", "Down", "Down", "Enter"]
    assert receipt(ctx)["state"] == "uncertain"                      # and no second Enter was sent after it


def test_a_forms_step_of_boxes_goes_on_by_next_and_its_review_shows_the_labels_joined(tmp_path):
    ctx, pane, item = test_choice_answer.made(tmp_path, questions=(MANY, ONE))
    assert pane.shown()[4] == "  Ask  Fixtures   Colour   Submit"
    assert test_choice_answer.through(ctx, "2", "3") == 202
    assert pane.keys == ["2", "3", "Down", "Down", "Down", "Down", "Enter"] and pane.open
    assert receipt(ctx)["code"] == "chosen" and pane.shown()[4] == "  Ask  Fixtures \u2714   Colour   Submit"
    pane.keys.clear()
    assert tap(ctx, "1") == 202                                      # Plain, and the gateway submits the review
    assert pane.keys == ["Down", "Up", "Enter", "Down", "Up", "Enter"] and not pane.open
    assert pane.entries[-1]["toolUseResult"]["answers"] == {MANY["question"]: "Beta ledger, Gamma index",
                                                            ONE["question"]: "Plain"}
    assert state(ctx)[0] == "answered" and stops(ctx) == []


# A question read from the screen, where the transcript has no line of the call to read it from (C8.20).

def test_a_later_dialog_whose_transcript_line_is_late_is_read_from_the_screen_and_answered_there(tmp_path):
    ctx, pane = test_claude_menu_screen.made(tmp_path, kind=Late)
    assert pane.shown()[4] == "  Ask \u00b7 Store"
    item = get_item(ctx.db, test_claude_menu_screen.ID)             # the dialog seen twice, under the menu's card
    assert (item["state"], item["stream"], item["ask"]) == ("open", "blocking", QUESTION["question"])
    assert [(one["label"], one["description"]) for one in item["options"]] == [
        ("SQLite", "One file."), ("Postgres", None), ("Neither", "Keep the flat files.")]
    assert pane.keys == []
    assert answer(ctx, item, "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and not pane.open and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: "Postgres"}
    assert get_item(ctx.db, test_claude_menu_screen.ID)["state"] == "answered"


def test_a_later_dialog_of_boxes_or_of_several_under_a_menus_card_stays_the_terminals(tmp_path):
    for name, drawn in (("boxes", choicepanes.Dialog([MANY], 200, panes.LAYOUT_346).lines()),
                        ("tabs", tabbed_346([(COLOUR["question"], "Colour", [("Red", None), ("Green", None)]),
                                             (PLAIN_SIZE["question"], "Size", [("Small", None), ("Large", None)])],
                                            [False, False], 0))):
        ctx, pane = test_claude_menu_screen.made(tmp_path / name, kind=Late, looks=0)
        pane.drawn = drawn
        assert test_claude_menu_screen.read(ctx) == Reading("unknown", None, "screen-unfit"), name
        assert test_claude_menu_screen.read(ctx) == Reading("unknown", None, "screen-unfit") and pane.keys == []


def test_a_code_mode_sessions_later_dialog_is_read_from_the_screen_and_answered_there(tmp_path):
    ctx, pane = test_code_mode.made(tmp_path)
    assert pane.shown()[4] == "  Ask \u00b7 Store"
    item = get_item(ctx.db, test_code_mode.ID)
    assert (item["state"], item["ask"]) == ("open", QUESTION["question"])
    assert answer(ctx, item, "3")[0] == 202
    assert pane.keys == ["Down", "Down", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: "Neither"}


# What a stopped answer's line would say of the real screens (CC-191): never `no_frame`, which every answer said.

def test_the_readers_word_of_each_real_screen_is_the_dialogs_and_not_that_none_stands():
    def asked(*questions):
        return claudenative.Asked("toolu_q", 0.0, tuple(questions))
    real = test_claudebox_346
    assert native._claude_read(real.screen("single-long"), asked(real.PLAN)) == "fits"
    assert native._claude_read(real.screen("single-typed-empty"), asked(real.WAY)) == "fits"
    assert native._claude_read(real.screen("single-typed-words"), asked(real.WAY)) == "typed"
    assert native._claude_read(real.screen("single-long"), asked(real.WAY)) == "question"
    assert native._claude_read(real.screen("multi-after-submit"), asked(real.WAY)) == "no_frame"   # the dialog gone
    form = asked(*real.FORM)
    for name, at in (("form-q1", 0), ("form-2", 1), ("form-3", 2), ("form-after1", 1)):
        assert nativeform._claude_read(real.screen(name), form, at) == "fits", name
        assert nativeform._claude_read(real.screen(name), form, (at + 1) % 3) == "other_page", name
    assert nativeform._claude_read(real.screen("form-review-answered"), form, 3) == "review"
    mixed = asked(*real.MIXED)
    assert nativeform._claude_read(real.screen("form-multi-q1"), mixed, 0) == "fits"
    assert nativeform._claude_read(real.screen("form-multi-q2"), mixed, 1) == "fits"
    assert nativeform._claude_read(real.screen("form-multi-review"), mixed, 2) == "review"
    assert nativeform._claude_read(real.screen("form-typed-words"), mixed, 1) == "typed"
    assert {"fits", "typed", "question", "no_frame", "other_page", "review"} <= set(READS)
