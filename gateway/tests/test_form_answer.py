"""John's answers to a session's own call of several questions, one question a tap (the contracts' C8.18): each
tap chooses one option in the dialog and is proved on the screen, the item comes back open at the next step, and
the last tap submits them all, which the session's record alone confirms. The terminals here are scripted, drawn
as the real dialogs are (`tests.claudeboxes`, `tests.piboxes`, which `test_claudebox` and `test_pibox` hold to real
captures) and moved as the real ones were seen to move; the records are real files of the test's."""
import dataclasses
import json

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native, ownsubmit
from agent_inbox.formsteps import Progress, read_forms
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.pinative import judge
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.vocab import NATIVE_NOT_SENT, REVIEW_ASK, SUBMIT_ANSWERS
from tests.claudeboxes import dialog, review, screen, tabbed
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run, stands
from tests.piboxes import batch_page, batch_review, matching
from tests.piboxes import screen as pi_screen
from tests.test_claude_answer import FAR_PATH, NAME, Dialog, Reader, said
from tests.test_claudenative import BASE, CLAUDE_ID, SID, ask, asst, lines, prompt
from tests.test_native_answer import Catalog, Pane, answer, receipt
from tests.test_native_answer import Reader as PiReader
from tests.test_pinative import ask as pi_ask
from tests.test_pinative import assistant, batch_result, header
from tests.test_pinative import lines as pi_lines
from tests.test_piasks import PI
from tests.test_piasks import SID as PI_SID

COLOUR = {"question": "Which colour for the self-test?", "header": "Colour", "multiSelect": False,
          "options": [{"label": "Red", "description": "Use red."}, {"label": "Green", "description": "Use green."},
                      {"label": "Blue", "description": ""}]}
SIZE = {"question": "Which size for the self-test?", "header": "Size", "multiSelect": False,
        "options": [{"label": "Small", "description": "Compact.", "preview": "+--+\n|  |\n+--+"},
                    {"label": "Large", "description": "Full."}]}
ID = native_id(SID, "toolu_q")
PI_ID = native_id(PI_SID, "call_1")


pytestmark = pytest.mark.usefixtures("no_waits")


@pytest.fixture(autouse=True)
def the_review_left_to_him(monkeypatch):
    """These are John's own taps, the review's among them: the path that his tap on `Submit answers` takes where
    the gateway's own submit of a review was not delivered, or is not its to make. That submit is switched off
    here, so that a review stands open for the tap; `test_own_submit` has it on."""
    monkeypatch.setattr(ownsubmit, "submit_only", lambda item: None)


class Tabbed(Dialog):
    """A Claude session's pane with the dialog of a call of several questions, moved as the real one was seen to
    move: Down and Up move the pointer in the tab shown, Enter on an option ticks its tab and shows the next, the
    review after the last; there Enter on `Submit answers` writes the call's result and Enter on `Cancel` a
    dismissal. A DIGIT chooses its option at once, which is why none may ever be sent."""

    def __init__(self, root, *, questions=(COLOUR, SIZE), call_id="toolu_q", far=False):
        super().__init__(root, question=questions[0], call_id=call_id, far=far)
        self.questions = list(questions)
        self.tab, self.ticked, self.answers = 0, [False] * len(questions), [None] * len(questions)
        self.entries = [prompt(), asst(ask(call_id, self.questions))]
        self.result = lambda answers: said(self.call_id, answers)
        self.ready = False  # whether the review is drawn as Claude Code 2.1.336 draws it (`claudeboxes.review`)
        self.path = self.save()

    def drawable(self):
        return [(one["question"], one["header"],
                 [(option["label"], option["description"] or None) for option in one["options"]],
                 [option.get("preview") for option in one["options"]]) for one in self.questions]

    def shown(self):
        if not self.open:
            return ["", "\u276f Ask me.", "", "\u23fa Answered Claude's questions:", "", "\u2500" * 200, "\u276f",
                    "\u2500" * 200]
        if self.drawn is not None:
            return screen(self.drawn)
        if self.tab == len(self.questions):
            return screen(review(self.drawable(), self.ticked, self.answers, pointer=self.pointer,
                                 ready=self.ready))
        return screen(tabbed(self.drawable(), self.ticked, self.tab, pointer=self.pointer))

    def pick(self, number):
        """The option `number` of the tab shown, chosen: its tab ticked, and the next tab shown."""
        self.answers[self.tab] = self.questions[self.tab]["options"][number - 1]["label"]
        self.ticked[self.tab] = True
        self.tab, self.pointer = self.tab + 1, 1

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.mode != "0":
            return
        if self.tab == len(self.questions):                          # the review: two rows
            if key in ("Down", "Up"):
                self.pointer = 2 if key == "Down" else 1
            elif key == "Enter":
                given = dict(zip((one["question"] for one in self.questions), self.answers))
                self.entries.append(self.result(given) if self.pointer == 1 else said(self.call_id, None))
                self.save()
                self.open = False
            return
        options = self.questions[self.tab]["options"]
        rows = len(options) + (1 if any(option.get("preview") for option in options) else 2)
        if key == "Down":
            self.pointer = min(rows, self.pointer + 1)
        elif key == "Up":
            self.pointer = max(1, self.pointer - 1)
        elif key == "Enter" and self.pointer <= len(options):
            self.pick(self.pointer)
        elif key in "123456789" and int(key) <= len(options):
            self.pick(int(key))


def made(tmp_path, *, far=False, **pane):
    """A context whose engine has made the item of the Claude session's open call of several: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Tabbed(tmp_path / "claude", far=far, **pane)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=FAR_PATH if far else str(scripted.path),
                                  **({"host": "clio", "remote": "clio"} if far else {}))
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def tap(ctx, choice, item_id=ID):
    """One tap on the item as it now stands: the answer call's status."""
    return answer(ctx, get_item(ctx.db, item_id), choice)[0]


def shape(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], stands(item["form"]), item["ask"]


def chosen(ctx, n, m):
    assert receipt(ctx) == {**receipt(ctx), "state": "sent", "code": "chosen", "text": f"\u2713 Chosen {n} of {m}"}


def not_sent(ctx, why, n=None):
    if why == "other_step":  # the dialog is at another question, which the item now shows: nothing is kept
        assert receipt(ctx) == {**receipt(ctx), "state": "refused", "code": "not_sent",
                                "text": NATIVE_NOT_SENT[why].format(n=n)}
    else:  # kept for another try, or its tries ended: never back to be answered again (C8.21)
        kept_as(receipt(ctx), why, n)


def records(ctx):
    return [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]


# A Claude session's dialog: the whole path.

def test_each_tap_chooses_one_option_and_the_item_comes_back_at_the_next_step_until_the_last_submits(tmp_path):
    ctx, pane = made(tmp_path)
    assert shape(ctx) == ("open", "blocking", {"step": 1, "steps": 3, "review": False}, COLOUR["question"])
    assert tap(ctx, "2") == 202                                      # Green: the pointer walked one row down
    assert pane.keys == ["Down", "Enter"] and pane.ticked == [True, False] and pane.open
    chosen(ctx, 1, 2)
    assert shape(ctx) == ("open", "blocking", {"step": 2, "steps": 3, "review": False}, SIZE["question"])
    item = get_item(ctx.db, ID)
    assert item["answer"]["receipt"]["code"] == "chosen" and item["reason"] is None
    assert [one["label"] for one in item["options"]] == ["Small", "Large"]
    assert "1. Which colour for the self-test? **Green**" in item["context"]
    assert read_forms(ctx.db)[ID] == Progress(2, ("Green", None))
    rev = item["rev"]
    run(ctx.engine.tick())                                           # the tick shapes it at the kept step: no change
    assert shape(ctx)[2]["step"] == 2 and get_item(ctx.db, ID)["rev"] == rev
    assert get_item(ctx.db, ID)["answer"]["receipt"]["code"] == "chosen"

    pane.keys.clear()
    assert tap(ctx, "1") == 202                                      # Small: under the pointer already, so it is
    assert pane.keys == ["Down", "Up", "Enter"]                      # seen to move away and back before Enter
    chosen(ctx, 2, 2)
    assert shape(ctx) == ("open", "blocking", {"step": 3, "steps": 3, "review": True}, REVIEW_ASK)
    item = get_item(ctx.db, ID)
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [("1", SUBMIT_ANSWERS, True)]
    assert item["context"].endswith("1. Which colour for the self-test? **Green**\n"
                                    "2. Which size for the self-test? **Small**")
    assert pane.open and len(pane.entries) == 2                      # nothing is submitted yet

    pane.keys.clear()
    assert tap(ctx, "1") == 202                                      # Submit: the pointer seen to move, then Enter
    assert pane.keys == ["Down", "Up", "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("answered", None, "answered")
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: "Green", SIZE["question"]: "Small"}
    assert not any(key in "123456789" for key in pane.keys)
    assert [(one["status"], one.get("step")) for one in records(ctx)] == [
        ("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("answered", 3)]
    assert "Green" not in json.dumps(records(ctx))                   # never a word of an option


def test_a_form_whose_question_has_several_paragraphs_is_stepped_and_its_review_submitted(tmp_path):
    # Seen on 2026-12-01: the dialog draws the bar alone between two paragraphs of a question, on its tab, and on
    # the review puts each line of such a question behind a bar of the review's own.
    store = {"question": "The index has outgrown its flat files, and two stores were tried on the bench.\n\n"
                         "SQLite kept every query under a second. Postgres did too, with a server to keep.\n\n"
                         "Which store shall the index use?", "header": "Store", "multiSelect": False,
             "options": [{"label": "SQLite", "description": "One file."},
                         {"label": "Postgres", "description": "A server."}]}
    ctx, pane = made(tmp_path, questions=(store, SIZE))
    assert sum(line == "\u2502" for line in pane.shown()) == 2
    assert tap(ctx, "2") == 202 and pane.keys == ["Down", "Enter"] and pane.ticked == [True, False]
    chosen(ctx, 1, 2)
    assert tap(ctx, "1") == 202
    chosen(ctx, 2, 2)
    assert shape(ctx)[2] == {"step": 3, "steps": 3, "review": True}
    assert sum(line == " \u2502" for line in pane.shown()) == 2      # the review, as its capture has it
    assert tap(ctx, "1") == 202 and not pane.open and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {store["question"]: "Postgres", SIZE["question"]: "Small"}
    assert [(one["status"], one.get("step")) for one in records(ctx)] == [
        ("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("answered", 3)]


def test_a_session_of_another_host_is_answered_a_question_at_a_time_by_ssh_steps(tmp_path):
    ctx, pane = made(tmp_path, far=True)
    for choice in ("3", "2", "1"):
        assert tap(ctx, choice) == 202
    assert receipt(ctx)["state"] == "recorded" and not pane.open
    assert pane.entries[-1]["toolUseResult"]["answers"] == {COLOUR["question"]: "Blue", SIZE["question"]: "Large"}
    assert pane.calls and all(argv[0] == pinative.SSH for argv, _ in pane.calls)   # no tmux of this host


# The dialog elsewhere than the item.

def test_a_dialog_at_another_question_gets_no_key_and_the_item_is_put_where_the_dialog_is(tmp_path):
    ctx, pane = made(tmp_path)
    pane.pick(3)                                                     # John chose Blue at the terminal meanwhile
    assert tap(ctx, "2") == 202
    assert pane.keys == []
    not_sent(ctx, "other_step")
    assert shape(ctx) == ("open", "blocking", {"step": 2, "steps": 3, "review": False}, SIZE["question"])
    assert "1. Which colour for the self-test? *answered at the terminal*" in get_item(ctx.db, ID)["context"]
    assert records(ctx) == []                                        # no key, so no record of a call
    assert tap(ctx, "2") == 202                                      # and from there it goes on
    chosen(ctx, 2, 2)
    # the review shows every answer, the one given at the terminal among them
    assert read_forms(ctx.db)[ID] == Progress(3, ("Blue", "Large"))
    assert get_item(ctx.db, ID)["context"].endswith("**Blue**\n2. Which size for the self-test? **Large**")


def test_a_review_that_shows_other_answers_than_the_item_did_is_not_submitted_but_shown(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202
    pane.answers[0] = "Red"                                          # changed at the terminal after the taps
    pane.keys.clear()
    assert tap(ctx, "1") == 202
    assert pane.keys == [] and pane.open
    not_sent(ctx, "other_step")
    assert shape(ctx)[2] == {"step": 3, "steps": 3, "review": True}
    assert "1. Which colour for the self-test? **Red**" in get_item(ctx.db, ID)["context"]
    assert tap(ctx, "1") == 202                                      # the item now shows what the review does
    assert receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"][COLOUR["question"]] == "Red"


def test_a_dialog_that_went_back_to_an_earlier_question_puts_the_item_there(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202
    pane.tab = 0                                                     # back on the first tab, by Tab at the terminal
    pane.keys.clear()
    assert tap(ctx, "1") == 202
    assert pane.keys == []
    not_sent(ctx, "other_step")
    assert shape(ctx) == ("open", "blocking", {"step": 1, "steps": 3, "review": False}, COLOUR["question"])


def test_a_review_with_an_answer_that_is_no_option_is_left_to_the_terminal(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202
    pane.answers[1] = "Somewhere between"                            # typed at the terminal
    pane.keys.clear()
    assert tap(ctx, "1") == 202
    assert pane.keys == [] and pane.open
    not_sent(ctx, "at_terminal")


@pytest.mark.parametrize("drawn,why", [
    (dialog(COLOUR["question"], "Colour", [("Red", "Use red."), ("Green", "Use green."), ("Blue", None)]), "no_box"),
    (tabbed([(COLOUR["question"], "Hue", [("Red", None), ("Green", None)], []),
             (SIZE["question"], "Size", [("Small", None), ("Large", None)], [])], [False, False], 0), "other_box"),
    (tabbed([(COLOUR["question"], "Colour", [("Red", None), ("Teal", None)], []),
             (SIZE["question"], "Size", [("Small", None), ("Large", None)], [])], [False, False], 0), "other_box"),
])
def test_a_screen_that_does_not_show_this_calls_dialog_gets_no_key(tmp_path, drawn, why):
    ctx, pane = made(tmp_path)
    pane.drawn = drawn
    assert tap(ctx, "2") == 202
    assert pane.keys == []
    not_sent(ctx, why)
    assert shape(ctx)[:3] == ("delivering", None, {"step": 1, "steps": 3, "review": False})  # kept at its step


def test_a_call_that_is_pending_no_more_ends_the_step_as_changed(tmp_path):
    ctx, pane = made(tmp_path)
    pane.entries.append(said("toolu_q", {COLOUR["question"]: "Red", SIZE["question"]: "Small"}))
    pane.save()
    assert tap(ctx, "2") == 202
    assert pane.keys == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert shape(ctx)[0] == "resolved_elsewhere"


# What is proved, and what is not.

def test_enter_that_does_not_tick_the_tab_and_show_another_step_is_uncertain(tmp_path):
    ctx, pane = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"                         # the dialog takes no Enter
    assert tap(ctx, "2") == 202
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"
    assert shape(ctx)[0] == "uncertain"
    assert [one["status"] for one in records(ctx)] == ["calling", "uncertain"]


def test_a_stop_after_an_arrow_on_the_review_says_which_row_the_pointer_was_left_on(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202
    pane.keys.clear()
    pane.on_key = lambda key: key == "Up"                            # Down took, and Up does not
    assert tap(ctx, "1") == 202
    assert pane.keys == ["Down", "Up"] and pane.open and pane.pointer == 2
    not_sent(ctx, "arrow_moved", n=2)                                # the pointer is on `Cancel`: said, never entered
    assert shape(ctx)[2] == {"step": 3, "steps": 3, "review": True}


def test_a_pointer_that_does_not_move_on_a_question_gets_no_enter(tmp_path):
    ctx, pane = made(tmp_path)
    pane.on_key = lambda key: key == "Down"                          # a dead frame
    assert tap(ctx, "2") == 202
    assert pane.keys == ["Down"]
    not_sent(ctx, "arrow_stuck")
    assert shape(ctx)[2]["step"] == 1


def test_a_record_that_no_longer_shows_the_call_before_enter_sends_no_enter(tmp_path):
    ctx, pane = made(tmp_path)

    def answered_meanwhile(key):
        if key == "Down":
            pane.entries.append(said("toolu_q", {COLOUR["question"]: "Red", SIZE["question"]: "Small"}))
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert tap(ctx, "2") == 202
    assert pane.keys == ["Down"]
    not_sent(ctx, "arrow_moved", n=2)


@pytest.mark.parametrize("written", [
    lambda pane: said("toolu_q", {COLOUR["question"]: "Green", SIZE["question"]: "Large"}),   # another answer
    lambda pane: said("toolu_q", {COLOUR["question"]: "Green"}),                              # one short
    lambda pane: said("toolu_q", {COLOUR["question"]: "Green", SIZE["question"]: "Small"}, error=True),
    lambda pane: said("toolu_q", None),                                                       # dismissed
])
def test_a_result_that_does_not_hold_every_answer_as_the_review_showed_it_is_uncertain(tmp_path, written):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202
    pane.result = lambda answers: written(pane)
    assert tap(ctx, "1") == 202
    assert receipt(ctx)["state"] == "uncertain" and shape(ctx)[0] == "uncertain"


def test_no_result_in_time_after_the_submit_is_uncertain(tmp_path, monkeypatch):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202
    pane.on_key = lambda key: key == "Enter"
    assert tap(ctx, "1") == 202
    assert receipt(ctx)["state"] == "uncertain"


def test_the_answer_call_refuses_a_key_that_the_step_does_not_show(tmp_path):
    ctx, pane = made(tmp_path)
    assert tap(ctx, "2") == 202 and tap(ctx, "1") == 202             # at the review, which has one option
    status, body = answer(ctx, get_item(ctx.db, ID), "2")
    assert status != 202 and pane.open


# A Pi session's batch.

BATCH = [{"question": "Which colour for the self-test?", "context": "It shows in the header.",
          "options": [{"title": "Red", "description": "Choose red."}, {"title": "Green"}, {"title": "Blue"}]},
         {"question": "Which size for the self-test?", "options": [{"title": "Small"}, {"title": "Large"}]}]


class Batch(Pane):
    """A Pi session's pane with pi-ask-user's batch in it, moved as its own component moves it
    (`BatchAskComponent`): a digit moves the pointer of the page shown, Enter there records the option and shows
    the next page that has no answer, or the review; Enter on the review writes the batch's result."""

    def __init__(self, root, *, questions=BATCH, width=120, call_id="call_1"):
        super().__init__(root, width=width, call_id=call_id)
        self.questions = list(questions)
        self.page, self.answers = 0, [None] * len(questions)
        self.entries = [header(), assistant(pi_ask(call_id, questions=self.questions))]
        self.result = lambda answers: batch_result(self.call_id, tuple((one,) for one in answers))
        self.save()

    def drawable(self):
        return [(one["question"], [(option["title"], option.get("description")) for option in one["options"]])
                for one in self.questions]

    def answered(self):
        return tuple(one is not None for one in self.answers)

    def shown(self):
        if not self.open:
            return ["pi 1.6  ~/work", "", "> Ask me.", "", " ask_user  2 questions"]
        if self.page is None:
            return pi_screen(batch_review(self.drawable(), self.answered(), self.answers, width=self.width))
        drawable = self.drawable()
        question, options = drawable[self.page]                      # the list shows what the filter matches
        drawable[self.page] = (question, matching(options, self.query))
        return pi_screen(batch_page(drawable, self.answered(), self.page, selected=self.selected,
                                    width=self.width, query=self.query))

    def pick(self, number):
        self.answers[self.page] = self.questions[self.page]["options"][number - 1]["title"]
        later = [index for index, one in enumerate(self.answers) if one is None]
        self.page, self.selected = (later[0] if later else None), 0

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.mode != "0":
            return
        if self.page is None:
            if key == "Enter" and all(one is not None for one in self.answers):
                self.entries.append(self.result(self.answers))
                self.save()
                self.open = False
            return
        options = self.questions[self.page]["options"]
        if key == "Enter":
            if self.selected < len(options) and not self.query:
                self.pick(self.selected + 1)
        elif key == "BSpace":
            self.query, self.selected = self.query[:-1], 0 if self.query else self.selected
        elif key in "123456789" and int(key) <= len(matching(self.drawable()[self.page][1], self.query)):
            self.selected = int(key) - 1                              # only to an option that the list shows
        else:
            self.query, self.selected = self.query + key, 0


def made_pi(tmp_path, **pane):
    ctx = make_ctx(tmp_path / "state")
    scripted = Batch(tmp_path / "pi", **pane)
    ctx.catalog, ctx.pinative = Catalog(PI), PiReader((tmp_path / "pi",))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={PI_SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {PI_SID: (judge(pi_lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def test_a_pi_batch_is_answered_a_page_a_tap_and_its_review_submitted_by_the_last(tmp_path):
    ctx, pane = made_pi(tmp_path)
    assert shape(ctx, PI_ID) == ("open", "blocking", {"step": 1, "steps": 3, "review": False}, BATCH[0]["question"])
    assert tap(ctx, "2", PI_ID) == 202                               # Green, by its digit, seen, then Enter
    assert pane.keys == ["2", "Enter"] and pane.page == 1 and pane.open
    chosen(ctx, 1, 2)
    assert shape(ctx, PI_ID) == ("open", "blocking", {"step": 2, "steps": 3, "review": False}, BATCH[1]["question"])
    pane.keys.clear()
    assert tap(ctx, "1", PI_ID) == 202                               # Small, under the pointer: proved by 2, then 1
    assert pane.keys == ["2", "1", "Enter"] and pane.page is None
    chosen(ctx, 2, 2)
    assert shape(ctx, PI_ID) == ("open", "blocking", {"step": 3, "steps": 3, "review": True}, REVIEW_ASK)
    assert read_forms(ctx.db)[PI_ID] == Progress(3, ("Green", "Small"))
    pane.keys.clear()
    assert tap(ctx, "1", PI_ID) == 202                               # the review takes Enter alone
    assert pane.keys == ["Enter"] and not pane.open and receipt(ctx)["state"] == "recorded"
    item = get_item(ctx.db, PI_ID)
    assert (item["state"], item["reason"]["code"]) == ("answered", "answered")
    assert [(one["status"], one.get("step")) for one in records(ctx)] == [
        ("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("answered", 3)]


def test_a_pi_batch_on_another_page_gets_no_key_and_the_item_is_put_there(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.pick(3)                                                     # Blue, at the terminal
    assert tap(ctx, "2", PI_ID) == 202
    assert pane.keys == []
    not_sent(ctx, "other_step")
    assert shape(ctx, PI_ID)[2:] == ({"step": 2, "steps": 3, "review": False}, BATCH[1]["question"])
    assert tap(ctx, "2", PI_ID) == 202
    assert read_forms(ctx.db)[PI_ID] == Progress(3, ("Blue", "Large"))  # the review's own word of every answer
    assert tap(ctx, "1", PI_ID) == 202 and receipt(ctx)["state"] == "recorded"


def test_a_pi_review_with_a_question_skipped_is_left_to_the_terminal(tmp_path):
    ctx, pane = made_pi(tmp_path)
    assert tap(ctx, "2", PI_ID) == 202 and tap(ctx, "1", PI_ID) == 202
    pane.answers[1] = None                                           # cleared at the terminal
    pane.keys.clear()
    assert tap(ctx, "1", PI_ID) == 202
    assert pane.keys == [] and pane.open
    not_sent(ctx, "at_terminal")


@pytest.mark.parametrize("written", [
    lambda pane: batch_result("call_1", (("Green",), ("Large",))),
    lambda pane: batch_result("call_1", (("Green",), {"status": "skipped"})),
    lambda pane: batch_result("call_1", (("Green",), ("Small",)), cancelled=True),
    lambda pane: batch_result("call_1", (("Green",),)),
])
def test_a_pi_result_that_does_not_hold_every_answer_is_uncertain(tmp_path, written):
    ctx, pane = made_pi(tmp_path)
    assert tap(ctx, "2", PI_ID) == 202 and tap(ctx, "1", PI_ID) == 202
    pane.result = lambda answers: written(pane)
    assert tap(ctx, "1", PI_ID) == 202
    assert receipt(ctx)["state"] == "uncertain"


def test_a_pi_page_with_something_typed_into_its_filter_gets_no_key(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.query = "gr"
    assert tap(ctx, "2", PI_ID) == 202
    assert pane.keys == []
    not_sent(ctx, "typed_into")


@pytest.mark.parametrize("width", [80, 96, 120])
def test_a_pi_page_whose_filter_matches_no_option_is_told_as_typed_into_at_once(tmp_path, width):
    # CC-190: such a page was not read, and its answer said that the screen showed another question, try after try.
    ctx, pane = made_pi(tmp_path, width=width)
    pane.query = "zzqx"
    assert any("No matching options" in line for line in pane.shown())
    assert tap(ctx, "2", PI_ID) == 202
    assert pane.keys == [] and records(ctx) == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("undelivered", "typed_into")   # and no try follows
    assert shape(ctx, PI_ID)[:2] == ("undelivered", None)


def test_a_pi_pages_own_digit_that_empties_its_list_is_taken_out_again(tmp_path):
    ctx, pane = made_pi(tmp_path)

    def fewer(key):                                                  # between the look and the key: two options
        if key == "3":
            pane.questions[0] = {**BATCH[0], "options": BATCH[0]["options"][:2]}
    pane.on_key = fewer
    assert tap(ctx, "3", PI_ID) == 202
    assert pane.keys == ["3", "BSpace"] and pane.query == "" and pane.page == 0
    not_sent(ctx, "digit_typed")


def test_a_digit_that_lands_on_another_page_of_the_batch_is_taken_out_of_that_pages_filter(tmp_path):
    ctx, pane = made_pi(tmp_path)

    def turned(key):                                                 # between the look and the key: the first
        if key == "3":                                               # question answered at the terminal, and the
            pane.pick(1)                                             # page of two options takes the digit as text
    pane.on_key = turned
    assert tap(ctx, "3", PI_ID) == 202
    assert pane.page == 1 and pane.keys == ["3", "BSpace"] and pane.query == ""
    not_sent(ctx, "digit_typed")
    pane.keys.clear()
    pane.on_key = None
    pane.query = "z"                                                 # and a page whose filter holds another's text
    assert native._filter_of(pane.look()) == "z"                     # is read, whichever page it is, and left alone


def test_a_pi_pages_filter_that_holds_more_than_the_digit_gets_no_backspace(tmp_path):
    ctx, pane = made_pi(tmp_path)

    def typed(key):
        if key == "3":
            pane.pick(1)
            pane.query = "z"
    pane.on_key = typed
    assert tap(ctx, "3", PI_ID) == 202
    assert pane.keys == ["3"] and pane.query == "z3"
    not_sent(ctx, "digit_typed")


def test_a_pi_enter_that_does_not_turn_the_page_is_uncertain(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.on_key = lambda key: key == "Enter"
    assert tap(ctx, "2", PI_ID) == 202
    assert pane.keys == ["2", "Enter"] and receipt(ctx)["state"] == "uncertain"
