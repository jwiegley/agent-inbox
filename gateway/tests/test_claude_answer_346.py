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
that takes several answers the call at once, with no review.

And what the second set of captures of that day shows (John's J235): Up on the first row takes the pointer round
to the last, which every pane here does too; an option whose label is too long for its row, and a question of two
paragraphs, answered in a pane as wide as the captures'; and a form whose LAST question takes several options,
which goes on by `Next` to its review."""
import json

import pytest

from agent_inbox.devfleet import choicepanes, panes
from agent_inbox.executors import claudebox, native, nativeform, nativetext, ownsubmit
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
from tests.helpers import run
from tests.test_claude_answer import ID, QUESTION
from tests.test_form_answer import COLOUR
from tests.test_form_typed import PLAIN_SIZE
from tests.test_native_answer import answer, receipt
from tests.test_own_submit import tap
from tests.test_typed_answer import TEXT

pytestmark = pytest.mark.usefixtures("no_waits")
ROWS = len(QUESTION["options"]) + 1  # the typed answer's row, the dialog's last
NARROW = test_claudebox_346.WIDTH  # the captures' pane, in which the long label of `LONG` goes on at a second line
# The call of the captures `paragraphs-long-label` and `up-on-first`: two paragraphs, and a first label that wraps.
LONG = test_claudebox_346.call(test_claudebox_346.PARAGRAPHS)
LABEL = test_claudebox_346.LABEL


def at_ends(pane, key, press, last):
    """Press `key` on `pane` by `press`, the earlier pane's own way, which moves the pointer a row and stops at
    the ends, and have the pointer do at the dialog's ends what the later dialog's does: Down on its last row,
    `last()`, None where the pane shows no question, leaves it there (the capture `single-typed-down`), and Up on
    its first takes it round to the last (`up-on-first`). `pane.walked` keeps each arrow with the row that the
    pointer stood on when it was pressed."""
    asks = pane.open and last() is not None
    if asks and key in ("Up", "Down"):
        pane.__dict__.setdefault("walked", []).append((pane.pointer, key))
    round_up = asks and key == "Up" and pane.pointer == 1
    if round_up:
        pane.pointer = last() + 1                                    # from where the pane's own Up lands on the last
    press(key)
    if not pane.open or last() is None:
        return
    if round_up and pane.pointer == last() + 1:
        pane.pointer = 1                                             # the key was lost, and moved nothing
    else:
        pane.pointer = min(pane.pointer, last())


class Drawn:
    """What makes a pane of one question that takes one choice the later one: its screen, in a pane `width`
    columns wide, and what its pointer does at the dialog's ends (`at_ends`)."""
    width = 200

    def shown(self):
        if not self.open or self.drawn is not None:
            return super().shown()
        return screen(dialog_346(self.question["question"], self.question["header"], self.options(),
                                 pointer=self.pointer, width=self.width), width=self.width)

    def press(self, key):
        at_ends(self, key, super().press, lambda: len(self.question["options"]) + 1)


class Plain(Drawn, test_claude_answer.Dialog):
    """The pane of one question that takes one choice, drawn as 2.1.346 draws it."""


class Late(Drawn, test_claude_menu_screen.Late):
    """The same for a session whose transcript gains the line of its call late (CC-178)."""


class Scripted(Drawn, test_code_mode.Scripted):
    """And for a Code Mode session, whose script asks (C8.20)."""


class Typed(test_typed_answer.Typing):
    """The same with its typed answer's row worked as `Typing` works it."""
    width = 200

    def shown(self):
        if not self.open or self.drawn is not None:
            return test_claude_answer.Dialog.shown(self)
        return screen(dialog_346(self.question["question"], self.question["header"], self.options(),
                                 pointer=self.pointer, typed=self.typed, width=self.width), width=self.width)

    def press(self, key):
        at_ends(self, key, super().press, self.own)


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
        stood = self.pointer
        round_review = self.open and self.on_review() and key in ("Up", "Down")
        if round_review:
            self.pointer = 0                                         # which the pane's own arrow always leaves
        at_ends(self, key, super().press, lambda: None if self.on_review() else self.own())
        if round_review and self.open and self.on_review():
            # The later review's pointer goes to the other of its two rows, round at either end (the captures
            # `review-pointer-cancel-down`, `review-pointer-submit-up`); a key that was lost moves nothing
            self.pointer = stood if self.pointer == 0 else 3 - stood


class Boxes(claudechecks.Boxes):
    """The pane of a call whose dialog has boxes, or of any call, drawn and moved by the fixture fleet's own later
    dialog, in a pane `width` columns wide. `walked` keeps each arrow with where the pointer stood when it was
    pressed: the tab, from 0, the review's row or None, and the tab's row."""

    def __init__(self, root, *, width=200, **more):
        super().__init__(root, **more)
        self.dialog = choicepanes.Dialog(self.questions, width=width, layout=panes.LAYOUT_346)
        self.width, self.walked = width, []

    def shown(self):
        return screen(self.drawn or self.dialog.lines(), width=self.width) if self.open else super().shown()

    def press(self, key):
        if self.open and key in ("Up", "Down"):
            self.walked.append((self.dialog.tab, self.dialog.review, self.dialog.pointer, key))
        super().press(key)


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
    # the review's pointer seen to move before its Enter: Down to `Cancel` and Up to `Submit answers`, each as
    # a capture of the later review has it (`review-pointer-cancel`, `review-pointer-cancel-up`)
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


@pytest.mark.parametrize("before,keys", [
    (["Down"], ["Up", "Enter"]),                                     # left on `Cancel` at the terminal: one Up
    (["Down", "Down"], ["Down", "Up", "Enter"]),                     # round to `Submit answers` again, by a second Down
    (["Up"], ["Up", "Enter"]),                                       # Up on `Submit answers` goes round to `Cancel`
    (["Up", "Up"], ["Down", "Up", "Enter"]),
])
def test_the_later_reviews_pointer_is_found_where_the_terminal_left_it_and_never_sent_round(tmp_path, monkeypatch,
                                                                                           before, keys):
    # The later review's pointer goes round at both ends (the captures `review-pointer-cancel-down` and
    # `review-pointer-submit-up`). The gateway sends Down only on `Submit answers` and Up only on `Cancel`.
    monkeypatch.setattr(ownsubmit, "submit_only", lambda item: None)  # as where the gateway's own submit is not made
    ctx, pane = test_form_typed.made(tmp_path)
    assert tap(ctx, "3") == 202 and tap(ctx, "2") == 202
    assert pane.on_review() and pane.pointer == 1
    for key in before:
        pane.press(key)                                              # at the terminal, before his tap
    assert pane.pointer == (2 if len(before) == 1 else 1)
    assert ("  \u276f 2. Cancel" in pane.shown()) == (len(before) == 1)
    pane.keys.clear()
    stood = []
    pane.on_key = lambda key: stood.append((pane.pointer, key))      # which swallows nothing
    assert tap(ctx, "1") == 202
    assert pane.keys == keys and not pane.open and receipt(ctx)["state"] == "recorded"
    assert (2, "Down") not in stood and (1, "Up") not in stood       # neither key that goes round was sent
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


# The second set of captures: a label that wraps, two paragraphs, Up on the first row, a form's last step of boxes.

class Narrow(Plain):
    """`Plain`, in a pane as wide as the captures'."""
    width = NARROW


class NarrowTyped(Typed):
    width = NARROW


def narrowed(lines):
    """A pane's lines from the rule over its dialog down, without the rule that ends the pane: a capture's own."""
    return lines[3:-1]


@pytest.mark.parametrize("choice,keys,label", [
    ("1", ["Down", "Up", "Enter"], LABEL),                           # the option whose label goes on at a second line
    ("2", ["Down", "Enter"], "Replace it"),
])
def test_a_wrapped_label_and_a_question_of_two_paragraphs_are_answered_in_the_later_dialog(tmp_path, monkeypatch,
                                                                                          choice, keys, label):
    monkeypatch.setattr(test_claude_answer, "Dialog", Narrow)
    ctx, pane, item = test_claude_answer.made(tmp_path, question=LONG)
    assert narrowed(pane.shown()) == test_claudebox_346.held("paragraphs-long-label")   # the capture's own screen
    assert [one["label"] for one in item["options"]] == [LABEL, "Replace it"]   # the item's words are the call's
    assert [one["description"] for one in item["options"]] == ["The footer grows", "A clean start"]
    assert answer(ctx, item, choice)[0] == 202
    assert pane.keys == keys and not pane.open and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {LONG["question"]: label}
    assert state(ctx) == ("answered", None, "answered") and stops(ctx) == []


@pytest.mark.parametrize("choice,keys,label", [
    ("1", ["Down", "Up", "Enter"], LABEL), ("2", ["Down", "Enter"], "Replace it")])
def test_the_fixture_fleets_dialog_of_the_wrapped_label_and_the_paragraphs_is_answered_too(tmp_path, choice, keys,
                                                                                         label):
    ctx, pane, item = test_choice_answer.made(tmp_path, questions=(LONG,), width=NARROW)
    lines = narrowed(pane.shown())
    assert lines == test_claudebox_346.held("paragraphs-long-label")
    assert lines[7:10] == [f"  \u276f 1. {test_claudebox_346.LABEL_FIRST}", "       in the series",
                           "       The footer grows"]              # the label on two lines, over its description
    assert lines[4:7] == ["  \u2502 come to rely on.", "  \u2502", "  \u2502 Which way should we take?"]
    assert item["select"] != "many" and [one["label"] for one in item["options"]] == [LABEL, "Replace it"]
    assert answer(ctx, item, choice)[0] == 202
    assert pane.keys == keys and not pane.open and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {LONG["question"]: label}
    assert stops(ctx) == []


def test_his_words_are_typed_into_the_dialog_of_the_two_paragraphs(tmp_path, monkeypatch):
    monkeypatch.setattr(test_typed_answer, "Typing", NarrowTyped)
    ctx, pane = test_typed_answer.made(tmp_path, question=LONG)
    assert narrowed(pane.shown()) == test_claudebox_346.held("paragraphs-long-label")
    assert test_typed_answer.reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Down", "Down", ("type", TEXT), "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {LONG["question"]: TEXT}


def test_a_row_that_is_not_the_calls_option_by_a_word_of_its_wrapped_label_gets_no_key(tmp_path, monkeypatch):
    monkeypatch.setattr(test_claude_answer, "Dialog", Narrow)
    for name, old, new, why in (("later", "       in the series", "       in the serial", "other_box"),
                                ("gone", "       in the series", None, "other_box"),
                                ("bar", "  \u2502", "", "no_box")):  # the bar alone gone from between the paragraphs
        ctx, pane, item = test_claude_answer.made(tmp_path / name, question=LONG)
        whole = pane.shown()[3:-1]
        pane.drawn = [new if line == old else line for line in whole if not (line == old and new is None)]
        assert pane.drawn != whole and answer(ctx, item, "1")[0] == 202
        test_claude_answer.stopped(ctx, pane, why)


def test_a_pointer_that_up_took_round_to_the_last_row_is_walked_back_from_there(tmp_path, monkeypatch):
    # At the terminal: Up on the first row, which takes the pointer round to `Type something else`, where Enter
    # would submit (the capture `up-on-first`). The gateway finds it there, and walks it up to the option.
    monkeypatch.setattr(test_claude_answer, "Dialog", Narrow)
    ctx, pane, item = test_claude_answer.made(tmp_path, question=LONG)
    pane.press("Up")
    assert narrowed(pane.shown()) == test_claudebox_346.held("up-on-first") and pane.pointer == 3
    pane.keys.clear()
    assert answer(ctx, item, "1")[0] == 202
    assert pane.keys == ["Up", "Up", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {LONG["question"]: LABEL}


def test_the_fixture_fleets_dialog_takes_up_round_too_and_is_answered_from_its_last_row(tmp_path, monkeypatch):
    ctx, pane, item = test_choice_answer.made(tmp_path, questions=(LONG,), width=NARROW)
    pane.dialog.key("Up")                                            # at the terminal, before the answer
    assert narrowed(pane.shown()) == test_claudebox_346.held("up-on-first")
    assert answer(ctx, item, "2")[0] == 202
    assert pane.keys == ["Up", "Enter"] and receipt(ctx)["state"] == "recorded"   # one row up from the last
    assert pane.entries[-1]["toolUseResult"]["answers"] == {LONG["question"]: "Replace it"}
    # and his words, from there: the pointer seen to move up and back before anything is typed
    monkeypatch.setattr(test_typed_answer, "Typing", NarrowTyped)
    ctx, pane = test_typed_answer.made(tmp_path / "typed", question=LONG)
    pane.press("Up")
    assert pane.pointer == 3 and narrowed(pane.shown()) == test_claudebox_346.held("up-on-first")
    pane.keys.clear()
    assert test_typed_answer.reply(ctx, TEXT)[0] == 202
    assert pane.keys == ["Up", "Down", ("type", TEXT), "Enter"] and receipt(ctx)["state"] == "recorded"


@pytest.mark.parametrize("stands", range(1, ROWS + 1))
@pytest.mark.parametrize("choice", ["1", "2", "3", None])
def test_no_up_is_sent_while_the_pointer_stands_on_the_first_row(tmp_path, stands, choice):
    # Up there goes round to the last row, where Enter submits what the row holds: no answer sends it, whatever
    # row the pointer is found on and whichever is meant, an option's or, with no `choice`, the typed answer's.
    ctx, pane = test_typed_answer.made(tmp_path)
    pane.pointer = stands
    if choice is None:
        assert test_typed_answer.reply(ctx, TEXT)[0] == 202
    else:
        assert answer(ctx, get_item(ctx.db, ID), choice)[0] == 202
    assert receipt(ctx)["state"] == "recorded" and not pane.open
    assert pane.walked and (1, "Up") not in pane.walked              # every answer moves the pointer before Enter
    at = stands
    for stood, key in pane.walked:                                   # and each arrow went one row, to a row that is
        assert stood == at and 1 <= at + (1 if key == "Down" else -1) <= ROWS
        at += 1 if key == "Down" else -1
    assert at == (ROWS if choice is None else int(choice))


class Keyed:
    """A terminal that holds the later dialog of `question` and nothing else, for the keys of a walk alone: each
    arrow moves its pointer as the captures show, a row, Down staying on the last row and Up going round from
    the first to the last, and is kept in `sent` with the row that the pointer stood on."""

    def __init__(self, question, pointer, width=NARROW):
        self.question, self.at, self.width = question, pointer, width
        self.arrows, self.pointer, self.sent = 0, None, []

    def screen(self):
        asked = self.question
        return ["0 0 %1", *dialog_346(asked.question, asked.header, list(asked.options), pointer=self.at,
                                      width=self.width)]

    async def look(self):
        return self.screen()

    async def arrow(self, key):
        last = len(self.question.options) + 1
        self.sent.append((self.at, key))
        self.arrows += 1
        self.at = last if (self.at, key) == (1, "Up") else min(max(self.at + (1 if key == "Down" else -1), 1), last)
        return self.screen()


@pytest.mark.parametrize("question", [test_claudebox_346.WAY, test_claudebox_346.PARAGRAPHS, test_claudebox_346.COLOR])
def test_the_keys_of_a_walk_are_never_an_up_from_the_first_row_wherever_the_pointer_stands(question):
    # The two walks by themselves, to an option and to the typed answer's row, from every row to every row: each
    # arrow goes to the row next to the pointer's, never round, and the pointer ends on the row meant.
    last = len(question.options) + 1
    for stood in range(1, last + 1):
        for wanted in range(1, last + 1):
            terminal = Keyed(question, stood)
            box = claudebox.read_box(terminal.screen()[1:])
            assert claudebox.fits(box, question) is None and box.highlighted() == stood
            if wanted == last:
                run(nativetext.claude_to_typed(terminal, question, box, claudebox.read_box))
            else:
                run(native.walk(terminal, question, wanted, stood, claudebox.read_box))
            assert terminal.at == wanted and terminal.sent and (1, "Up") not in terminal.sent, (stood, wanted)
            assert all(1 <= at + (1 if key == "Down" else -1) <= last for at, key in terminal.sent), terminal.sent
            assert len(terminal.sent) == (abs(wanted - stood) or 2)   # there already: seen to leave it and come back


def test_a_forms_last_step_of_boxes_goes_on_by_next_to_the_review_which_is_submitted(tmp_path):
    ctx, pane, item = test_choice_answer.made(tmp_path, questions=(ONE, MANY))
    assert pane.shown()[4] == "  Ask  Colour   Fixtures   Submit" and item["select"] != "many"
    assert tap(ctx, "2") == 202                                      # Striped: a row down, and Enter
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["code"] == "chosen"
    lines = pane.shown()
    assert lines[4] == "  Ask  Colour \u2714   Fixtures   Submit"
    assert "       Next" in lines and "       Submit" not in lines   # the LAST step's row is `Next`
    item = get_item(ctx.db, ID)
    assert (item["select"], item["form"]["step"], item["ask"]) == ("many", 2, MANY["question"])
    pane.keys.clear()
    assert test_choice_answer.through(ctx, "1", "3") == 202
    # each box by its digit, the pointer down to `Next`, Enter, which opens the review; and the gateway submits
    # the review itself: its pointer seen to leave `Submit answers` and come back, and Enter
    assert pane.keys == ["1", "3", "Down", "Down", "Down", "Down", "Enter", "Down", "Up", "Enter"] and not pane.open
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ONE["question"]: "Striped",
                                                            MANY["question"]: "Alpha notes, Gamma index"}
    assert state(ctx)[0] == "answered" and stops(ctx) == []
    assert [(one["status"], one.get("step")) for one in records(ctx)] == [
        ("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("answered", 3)]
    # no Up was sent from a first row: in a tab, the review's own Up is from `Cancel`
    assert [one for one in pane.walked if one[3] == "Up"] == [(1, 2, choicepanes.ACTION, "Up")]


def test_the_review_after_a_last_step_of_boxes_is_read_by_its_headers_and_left_to_his_tap(tmp_path, monkeypatch):
    monkeypatch.setattr(ownsubmit, "submit_only", lambda item: None)  # as where the gateway's own submit is not made
    ctx, pane, item = test_choice_answer.made(tmp_path, questions=(ONE, MANY))
    assert tap(ctx, "1") == 202 and test_choice_answer.through(ctx, "2") == 202
    item = get_item(ctx.db, ID)
    assert (item["state"], item["form"]["review"], item["ask"]) == ("open", True, REVIEW_ASK) and pane.open
    assert pane.shown()[6:9] == ["  Colour:    Plain", "  Fixtures:  Beta ledger", ""]
    assert read_forms(ctx.db)[ID] == Progress(3, ("Plain", "Beta ledger"))
    pane.keys.clear()
    assert tap(ctx, "1") == 202
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ONE["question"]: "Plain", MANY["question"]: "Beta ledger"}


def test_a_last_step_whose_row_is_the_earlier_dialogs_submit_gets_no_key(tmp_path):
    # `Submit` under the boxes of a dialog of several is what Claude Code drew until 2.1.336, under ITS line of
    # tabs. Under the later one it is no row that a capture shows, and what its Enter would do is not known.
    ctx, pane, item = test_choice_answer.made(tmp_path, questions=(ONE, MANY))
    assert tap(ctx, "1") == 202
    pane.keys.clear()
    pane.drawn = [line.replace("    Next", "    Submit") if line.strip() == "Next" else line
                  for line in pane.dialog.lines()]
    assert pane.drawn != pane.dialog.lines()
    assert test_choice_answer.check(ctx, get_item(ctx.db, ID), "1", "3")[0] == 202
    test_choice_answer.stopped(ctx, pane, "other_box")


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


def test_a_label_that_may_go_on_under_its_row_is_no_question_read_from_the_screen_alone(tmp_path, monkeypatch):
    # With no call to say where the label ends, a row whose line is full to the wrap's edge is not known: the
    # dialog stays the terminal's, under the scanner's card, and no item shows half a label as the whole.
    long = test_claudebox_346.PARAGRAPHS
    drawn = dialog_346(long.question, long.header, list(long.options), width=NARROW)
    ctx, pane = test_claude_menu_screen.made(tmp_path / "card", kind=Late, looks=0)
    pane.drawn = drawn
    for _ in range(3):
        assert test_claude_menu_screen.read(ctx) == Reading("unknown", None, "screen-unfit")
    assert pane.keys == [] and claudebox.fits(claudebox.read_box(drawn), long) is None   # the call's own, all the same
    # a Code Mode session's, whose script asks it: no item is made of it, at any look
    question = {**LONG, "question": long.question.replace("\n\n", " ")}
    code = ("const r = await tools.AskUserQuestion({questions: [{question: '" + question["question"] + "', "
            "header: 'Plan', multiSelect: false, options: [{label: '" + LABEL + "', description: 'The footer "
            "grows'}, {label: 'Replace it', description: 'A clean start'}]}]});\nr.answers")

    class NarrowScripted(Scripted):
        width = NARROW
    monkeypatch.setattr(test_code_mode, "Scripted", NarrowScripted)
    ctx, pane = test_code_mode.made(tmp_path / "narrow", code=code, question=question, looks=3)
    assert "       in the series" in pane.shown()
    assert test_code_mode.read(ctx) == Reading("unknown", None, "screen-unfit")
    assert get_item(ctx.db, test_code_mode.ID) is None and pane.keys == []
    # In a pane wide enough for the label's whole line the same question is read, shown with its own words, and
    # answered, the record confirming the label whole
    monkeypatch.setattr(test_code_mode, "Scripted", Scripted)
    ctx, pane = test_code_mode.made(tmp_path / "wide", code=code, question=question)
    item = get_item(ctx.db, test_code_mode.ID)
    assert (item["state"], [one["label"] for one in item["options"]]) == ("open", [LABEL, "Replace it"])
    assert answer(ctx, item, "1")[0] == 202
    assert pane.keys == ["Down", "Up", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {question["question"]: LABEL}


def test_no_key_goes_to_a_later_dialog_of_a_call_with_previews_or_to_one_that_shows_a_previews_box(tmp_path):
    # The tool of 2.1.346 refuses a call with previews (`preview-rejected`), so no session that draws the later
    # dialog has one pending. Were one pending over the later dialog, which shows no preview, the dialog would
    # not be its call's (`claudebox.fits`), and no key would be sent.
    ctx, pane, item = test_claude_answer.made(tmp_path / "call", question=test_claude_answer.SKETCHED)
    box = claudebox.read_box(pane.shown())
    assert (box.chat, box.preview) == (None, False) and "Previews" in item["context"]
    assert answer(ctx, item, "2")[0] == 202
    test_claude_answer.stopped(ctx, pane, "other_box")
    # And a plain call whose later dialog showed a preview's box beside its first row, as the earlier dialog
    # drew one: no dialog that is read at all
    ctx, pane, item = test_claude_answer.made(tmp_path / "box")
    whole = pane.shown()[3:-1]
    row = next(at for at, line in enumerate(whole) if line.startswith("  \u276f 1. "))
    pane.drawn = [*whole[:row], whole[row].ljust(34) + "\u250c" + "\u2500" * 42 + "\u2510", *whole[row + 1:]]
    assert claudebox.read_box(whole) is not None and claudebox.read_box(pane.drawn) is None
    assert answer(ctx, item, "2")[0] == 202
    test_claude_answer.stopped(ctx, pane, "no_box")
    # nor the later dialog of boxes with such a box
    ctx, pane, item = test_choice_answer.made(tmp_path / "boxes")
    whole = pane.dialog.lines()
    row = next(at for at, line in enumerate(whole) if line.startswith("  \u276f 1. [ ] "))
    pane.drawn = [*whole[:row], whole[row].ljust(60) + "\u250c" + "\u2500" * 42 + "\u2510", *whole[row + 1:]]
    assert claudebox.read_tabs(whole).checks is not None and claudebox.read_tabs(pane.drawn) is None
    assert test_choice_answer.check(ctx, item, "1", "3")[0] == 202
    test_choice_answer.stopped(ctx, pane, "no_box")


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
    # the second set: the paragraphs and the long label, the pointer on the last row, a form's last step of boxes
    assert native._claude_read(real.screen("paragraphs-long-label"), asked(real.PARAGRAPHS)) == "fits"
    assert native._claude_read(real.screen("up-on-first"), asked(real.PARAGRAPHS)) == "fits"
    assert native._claude_read(real.screen("paragraphs-long-label"), asked(real.PLAN)) == "question"
    last = asked(*real.LAST)
    assert nativeform._claude_read(real.screen("form-last-multi-q1"), last, 0) == "fits"
    assert nativeform._claude_read(real.screen("form-last-multi-on-next"), last, 1) == "fits"
    assert nativeform._claude_read(real.screen("form-last-multi-on-next"), last, 0) == "other_page"
    assert nativeform._claude_read(real.screen("form-last-multi-review"), last, 2) == "review"
    assert native._claude_read(real.screen("preview-rejected"), asked(real.PLAN)) == "no_frame"
    assert {"fits", "typed", "question", "no_frame", "other_page", "review"} <= set(READS)
