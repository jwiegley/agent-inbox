"""A session's question that has NO options, answered from the Inbox by John's own words (the contracts' C8.19;
CC-166; John's J189): what its item offers, and the gateway typing his words into Pi's own input form, where
pi-ask-user asks such a question. The terminal is scripted, drawn as the real form is (`tests.piboxes.input_form`,
held to real captures by `tests.test_pi_input`) and moved as the real one was seen to move: every character typed
is text, the line shows a long text's end alone, Backspace takes the last character out, and Enter answers with
the text or, with none, cancels the question. The record is a real file of the test's."""
import dataclasses
import json

import pytest

from agent_inbox import piasks
from agent_inbox.engine import Engine
from agent_inbox.executors import native, nativetext
from agent_inbox.executors.native import (REMOTE_STEP, REMOTE_TYPE, REMOTE_TYPE_END, remote_step_argv, type_argv,
                                          wipe_argv)
from agent_inbox.model import option
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import Asked, judge
from agent_inbox.readers.run import TextResult
from agent_inbox.shape.piask import native_id, shape_pi_ask
from agent_inbox.store import get_item
from agent_inbox.vocab import NO_TERMINAL, SEVERAL_CHOICES, TYPED_ANSWER
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.piboxes import RULE, box, input_form
from tests.test_native_answer import CLIO, NAME, PANE, Catalog, Pane, answer, answered, receipt
from tests.test_native_answer import Reader as PiReader
from tests.test_piasks import PI, SID
from tests.test_pinative import ask, assistant, entry, header
from tests.test_pinative import lines as pi_lines
from tests.test_pinative import write as write_file
from tests.test_typed_answer import as_tmux_reads, records, reply

ID = native_id(SID, "call_1")
ASKING = "What shall the index page be called?"
CONTEXT = "The notes are three pages.\n\nNone of them has a name yet."
TEXT = "Call it the notes' index; $HOME and `x` are no words of mine"
LONG = ("Call it the index of the notes, and put under it one line for each page that says what the page is for, "
        "who keeps it, and when it was last read through; nothing else belongs on it at all.")
FOOT = ("/work", " ctx 12%  model m")
ONLY_TEXT = {"enabled": True, "via": "native-text", "reason": None}


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def said(call_id, text, question=ASKING, context=CONTEXT):
    """The result of a question with no options as pi-ask-user 0.17.2 wrote a real one
    (`fixtures/pi_input_form.json`): his words, or, for none, the question cancelled."""
    details = {"question": question, "context": context, "options": [], "cancelled": not text.strip(),
               "response": {"kind": "freeform", "text": text.strip()} if text.strip() else None}
    words = f"User answered: {text.strip()}" if text.strip() else "User cancelled the question"
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": "ask_user", "isError": False,
                  "content": [{"type": "text", "text": words}],
                  "details": {key: value for key, value in details.items() if value is not None or key == "response"}})


class Asking(Pane):
    """`Pane`, with Pi's own input form of a question that has no options in it, as the real one works."""

    def __init__(self, root, *, question=ASKING, context=CONTEXT, width=80, **arguments):
        super().__init__(root, question=question, options=[], width=width)
        self.context, self.text, self.mangle, self.shows, self.deaf = context, "", None, None, False
        given = {"question": question, "context": context, **arguments}
        self.entries = [header(), assistant(ask(self.call_id, **{k: v for k, v in given.items() if v is not None}))]
        self.result = lambda text: said(self.call_id, text, question, context)
        self.save()

    def shown(self):
        if self.shows is not None:
            return self.shows(self)
        if not self.open:
            return ["pi 1.8  ~/work", "", "> Name the index for me.", "", " ask_user " + self.question, "", *FOOT]
        return ["pi 1.8  ~/work", "", "> Name the index for me.", "",
                *input_form(self.question, self.context, self.text, width=self.width), *FOOT]

    def press(self, key):
        self.keys.append(key)
        if (self.on_key is not None and self.on_key(key)) or not self.open or self.mode != "0":
            return
        if isinstance(key, tuple):
            self.text += key[1] if self.mangle is None else self.mangle(key[1])
        elif key == "BSpace":
            self.text = self.text if self.deaf else self.text[:-1]
        elif key == "Enter":
            self.entries.append(self.result(self.text))
            self.save()
            self.open = False
        elif key == "Escape":
            self.entries.append(self.result(""))
            self.save()
            self.open = False
        elif key not in ("Up", "Down"):
            self.text += key                                         # a digit is a character of the answer here

    async def local(self, argv, *, timeout, env=None, **more):
        if argv[2:4] == ["send-keys", "-l"]:
            self.calls.append((list(argv), None))
            assert argv == type_argv(PANE, as_tmux_reads(argv[-1]))
            if "type" in self.fail:
                return TextResult(1, "", False)
            self.press(("type", as_tmux_reads(argv[-1])))
            return TextResult(0, "", False)
        if argv[2] == "send-keys" and argv[-1] == "BSpace" and len(argv) > 6:
            self.calls.append((list(argv), None))
            assert argv == wipe_argv(PANE, len(argv) - 5)
            for _ in range(len(argv) - 5):
                self.press("BSpace")
            return TextResult(0, "", False)
        return await super().local(argv, timeout=timeout, env=env, **more)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        words = argv[10:]
        if stdin is not None and stdin.startswith(REMOTE_TYPE):
            self.calls.append((list(argv), stdin))
            assert words == ["type", NAME, PANE] and argv == remote_step_argv("builder@clio", *words)
            assert stdin.endswith(REMOTE_TYPE_END)
            self.press(("type", stdin[len(REMOTE_TYPE):-len(REMOTE_TYPE_END)]))
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        if stdin == REMOTE_STEP and words and words[0] == "wipe":
            self.calls.append((list(argv), stdin))
            for _ in range(int(words[3])):
                self.press("BSpace")
            return answered({"state": "seen", "screen": [*self.look(), ""]})
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)


def made(tmp_path, session=PI, **pane):
    ctx = make_ctx(tmp_path / "state")
    scripted = Asking(tmp_path / "pi", **pane)
    ctx.catalog, ctx.pinative = Catalog(session), PiReader((tmp_path / "pi",))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (judge(pi_lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def typed(pane):
    return [key[1] for key in pane.keys if isinstance(key, tuple)]


def state(ctx):
    item = get_item(ctx.db, ID)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def not_sent(ctx, why):
    return kept_as(receipt(ctx), why)


# What the item offers.

def shaped(session=PI, **call):
    given = {"question": ASKING, "context": CONTEXT, "options": (), **call}
    asked = Asked("call_1", None, given.pop("question"), given.pop("context"), given.pop("options"), **given)
    return shape_pi_ask(session, asked, positron_hosts=(), first_seen=CTX_NOW)


def test_a_question_with_no_options_is_an_item_that_his_own_words_answer():
    item = shaped()
    assert (item["kind"], item["ask"], item["context"], item["options"]) == ("poll", ASKING, CONTEXT, [])
    assert item["marks"]["needs_pane"] is None and item["form"] is None and item["risk"]["rule"] is None
    assert item["escapes"]["reply"] == ONLY_TEXT
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}


def test_its_form_takes_his_words_whatever_the_call_says_of_a_typed_answer():
    item = shaped(freeform=False)                                    # the form is the same one (a real capture)
    assert item["marks"]["needs_pane"] is None and item["escapes"]["reply"] == ONLY_TEXT


@pytest.mark.parametrize("session, call, why", [
    (PI, {"question": None}, TYPED_ANSWER), (PI, {"question": " \n"}, TYPED_ANSWER),
    (dataclasses.replace(PI, tmux_session=None), {}, NO_TERMINAL),
    (dataclasses.replace(PI, tmux_session="a b;c"), {}, NO_TERMINAL),
    (PI, {"multiple": True}, SEVERAL_CHOICES)])
def test_a_question_with_no_options_that_the_inbox_cannot_answer_says_why(session, call, why):
    item = shaped(session, **call)
    assert item["marks"]["needs_pane"] == why and item["options"] == []
    assert item["escapes"]["reply"] == item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": why}


def test_a_call_with_options_is_shaped_as_it_was():
    options = (("Index", None), ("Contents", "As a book has."))
    item = shaped(options=options)
    assert [(one["label"], one["enabled"]) for one in item["options"]] == [("Index", True), ("Contents", True)]
    assert item["escapes"]["reply"] == ONLY_TEXT and item["marks"]["needs_pane"] is None
    closed = shaped(options=options, freeform=False)
    assert closed["escapes"]["reply"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}


def test_an_item_that_his_words_answer_keeps_its_boxs_row_from_a_card():
    card = {"state": "open", "stream": "blocking", "marks": {"needs_pane": None},
            "options": [option("1", "Index", None, enabled=True, disabled_reason=None)]}
    assert piasks._card_is_row(shaped(), [card]) is False
    assert piasks._card_is_row(shaped(question=None), [card]) is True   # one that nothing here answers gives way
    # and a card is one that a tap answers, as it was: not one with a Reply of the router's alone, nor one marked
    words = {**card, "options": [], "escapes": {"reply": {"enabled": True, "via": "router-text", "reason": None}}}
    marked = {**card, "marks": {"needs_pane": "Answer at the terminal"}}
    assert piasks._card_is_row(shaped(question=None), [words]) is False
    assert piasks._card_is_row(shaped(question=None), [marked]) is False


# The answer, typed.

def test_johns_words_are_typed_into_the_form_seen_there_and_entered_and_the_record_confirms_them(tmp_path):
    ctx, pane = made(tmp_path)
    item = get_item(ctx.db, ID)
    assert (item["options"], item["escapes"]["reply"], item["stream"] is not None) == ([], ONLY_TEXT, True)
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT), "Enter"] and not pane.open  # no digit, no arrow and no Escape
    assert receipt(ctx)["state"] == "recorded"
    item = get_item(ctx.db, ID)
    assert (item["state"], item["reason"]["code"]) == ("answered", "answered_text")
    assert pane.entries[-1]["message"]["details"]["response"] == {"kind": "freeform", "text": TEXT}
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", len(TEXT), 0)]
    assert "index" not in json.dumps(records(ctx)) + json.dumps(records(ctx, "reply"))


@pytest.mark.parametrize("width, most", [(80, 38), (120, 58), (64, 30)])
def test_a_text_longer_than_the_line_shows_is_typed_in_parts_each_seen_at_the_lines_end(tmp_path, width, most):
    ctx, pane = made(tmp_path, width=width)
    seen = []
    pane.on_key = lambda key: seen.append(pane.text) and False       # what the line held when each key came
    assert reply(ctx, LONG, ID)[0] == 202
    parts = typed(pane)
    assert "".join(parts) == LONG and len(parts) == len(pane.keys) - 1 and pane.keys[-1] == "Enter"
    assert max(map(len, parts)) == most and not any(part.endswith(" ") or not part for part in parts)
    assert seen == [LONG[:sum(map(len, parts[:count]))] for count in range(len(parts) + 1)]
    assert receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["message"]["content"][0]["text"] == f"User answered: {LONG}"
    assert records(ctx)[-1]["typed"] == len(LONG)


@pytest.mark.parametrize("count, parts", [(77, 1), (78, 3)])
def test_a_text_that_just_fits_the_line_is_typed_at_once_and_one_character_more_in_parts(tmp_path, count, parts):
    ctx, pane = made(tmp_path)
    text = ("abcdefghi " * 9)[:count - 1] + "."
    assert reply(ctx, text, ID)[0] == 202
    assert len(typed(pane)) == parts and "".join(typed(pane)) == text and receipt(ctx)["state"] == "recorded"


def test_a_session_of_another_host_takes_each_part_on_standard_input(tmp_path):
    ctx, pane = made(tmp_path, CLIO)
    assert reply(ctx, LONG, ID)[0] == 202 and receipt(ctx)["state"] == "recorded"
    assert all(argv[0] == pinative.SSH and not any("index" in word for word in argv) for argv, _ in pane.calls)
    assert [stdin for _, stdin in pane.calls if stdin not in (REMOTE_STEP, pinative.REMOTE_SCRIPT)] == [
        REMOTE_TYPE + part + REMOTE_TYPE_END for part in typed(pane)]
    assert "".join(typed(pane)) == LONG


def test_a_form_whose_line_holds_words_already_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path)
    pane.text = "left here"
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [] and pane.open and pane.text == "left here"
    not_sent(ctx, "typed_into")


@pytest.mark.parametrize("shows, why", [
    (lambda pane: ["pi 1.8", "", *input_form("What shall the contents page be called?", CONTEXT), *FOOT], "other_box"),
    (lambda pane: ["pi 1.8", "", *input_form(ASKING, "Another context."), *FOOT], "other_box"),
    (lambda pane: ["pi 1.8", "", *input_form(ASKING), *FOOT], "other_box"),
    (lambda pane: ["pi 1.8", "", "> Name the index for me.", "", *FOOT], "no_box"),
    (lambda pane: ["pi 1.8", "", *box(ASKING, [("Index", None), ("Contents", None)]), *FOOT], "no_box"),
    (lambda pane: ["pi 1.8", "", *input_form(ASKING, CONTEXT)[:-3], *FOOT], "no_box"),    # cut off over its keys
    (lambda pane: ["pi 1.8", "", *input_form(ASKING, CONTEXT)[1:], *FOOT], "no_box"),     # no rule over it
])
def test_a_screen_that_does_not_show_this_questions_form_whole_gets_no_key(tmp_path, shows, why):
    ctx, pane = made(tmp_path)
    pane.shows = shows
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [] and pane.open
    not_sent(ctx, why)


@pytest.mark.parametrize("cut", [1, 2])
def test_a_form_whose_last_rows_pis_full_screen_did_not_paint_takes_his_words(tmp_path, cut):
    # CC-183: the second rule, or that and the blank line over it, cut off; the foot right under what is left.
    ctx, pane = made(tmp_path)

    def shows(pane):
        if not pane.open:
            return ["pi 1.8", "", "> Name the index for me.", "", " ask_user " + pane.question, "", *FOOT]
        return ["pi 1.8", "", *input_form(ASKING, CONTEXT, pane.text)[:-cut], *FOOT[:1]]
    pane.shows = shows
    assert not any(line.startswith(RULE) for line in pane.shown()[-3:]) and pane.shown()[-1] == FOOT[0]
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT), "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"


def test_a_pane_that_is_scrolled_back_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mode = "1"
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == []
    not_sent(ctx, "scrolled")


def test_text_that_the_line_does_not_show_as_typed_is_erased_and_never_entered(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: text[:7]
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT), *["BSpace"] * len(TEXT)]    # and no Enter on the empty line: it cancels
    assert pane.text == "" and pane.open
    assert state(ctx) == not_sent(ctx, "draft_mismatch") == ("undelivered", None, "not_delivered")
    assert [(one["status"], one.get("typed"), one.get("erased")) for one in records(ctx)][-1] == (
        "draft_mismatch", len(TEXT), len(TEXT))


def test_a_later_part_that_is_not_seen_as_typed_stops_the_typing_and_all_of_it_is_erased(tmp_path):
    ctx, pane = made(tmp_path)
    count = []
    pane.mangle = lambda text: text if count.append(text) or len(count) < 3 else text[:-1]
    assert reply(ctx, LONG, ID)[0] == 202
    parts = typed(pane)
    assert len(parts) == 3 and LONG.startswith("".join(parts))       # the fourth part was never typed
    assert pane.keys[3:] == ["BSpace"] * len("".join(parts)) and pane.text == "" and pane.open
    not_sent(ctx, "draft_mismatch")


def test_a_later_part_that_lost_a_character_inside_shows_other_words_and_nothing_more_is_sent(tmp_path):
    ctx, pane = made(tmp_path)
    count = []
    pane.mangle = lambda text: text if count.append(text) or len(count) < 3 else text[1:]
    assert reply(ctx, LONG, ID)[0] == 202
    assert len(pane.keys) == 3 == len(typed(pane)) and pane.open     # no fourth part, no Backspace, no Enter
    not_sent(ctx, "text_left")


def test_a_line_that_shows_other_words_than_those_typed_is_not_erased(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle = lambda text: "something else"
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT)] and pane.text == "something else" and pane.open
    not_sent(ctx, "text_left")


def test_a_form_that_cannot_be_read_after_the_typing_gets_no_enter_and_no_backspace(tmp_path):
    ctx, pane = made(tmp_path)

    def typed_then_hidden(key):
        pane.shows = lambda pane: ["pi 1.8", "", "> Name the index for me.", "", *FOOT]
    pane.on_key = typed_then_hidden
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT)] and pane.open
    not_sent(ctx, "text_left")


def test_a_form_of_another_width_after_the_typing_is_not_trusted_but_is_erased(tmp_path):
    ctx, pane = made(tmp_path)

    def narrowed(key):
        pane.width = 60
    pane.on_key = narrowed
    assert reply(ctx, LONG, ID)[0] == 202
    assert len(typed(pane)) == 1 and pane.keys[1:] == ["BSpace"] * len(typed(pane)[0]) and pane.text == ""
    not_sent(ctx, "draft_mismatch")


def test_backspaces_that_are_not_seen_to_empty_the_line_leave_it_said_that_text_may_stand_there(tmp_path):
    ctx, pane = made(tmp_path)
    pane.mangle, pane.deaf = (lambda text: text[:7]), True
    assert reply(ctx, TEXT, ID)[0] == 202
    assert "Enter" not in pane.keys and pane.text == TEXT[:7]
    not_sent(ctx, "text_left")


def test_a_type_command_that_fails_gets_no_enter_and_its_text_is_not_said_to_be_out(tmp_path):
    ctx, pane = made(tmp_path)
    pane.fail = {"type"}                                             # as a far step that timed out here
    assert reply(ctx, TEXT, ID)[0] == 202
    # Nothing was seen of it, and it may yet arrive: Backspaces all the same, into the form just read as this
    # call's, where an empty line takes none; and no word that nothing was entered
    assert pane.keys == ["BSpace"] * len(TEXT) and pane.open and pane.text == ""
    not_sent(ctx, "text_left")


def test_text_whose_keys_were_sent_and_never_drawn_is_followed_by_backspaces_and_said_to_stand(tmp_path):
    ctx, pane = made(tmp_path)
    held = []
    pane.on_key = lambda key: isinstance(key, tuple) and not held.append(key[1])   # Pi stalled: nothing is drawn
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT), *["BSpace"] * len(TEXT)] and pane.open     # behind it in the pane's queue
    assert state(ctx) == not_sent(ctx, "text_left") == ("undelivered", None, "not_delivered")
    assert records(ctx)[-1]["typed"] == records(ctx)[-1]["erased"] == len(TEXT)


def test_a_later_part_that_is_never_drawn_is_followed_by_backspaces_for_all_that_was_typed(tmp_path):
    ctx, pane = made(tmp_path)
    count = []
    pane.on_key = lambda key: isinstance(key, tuple) and count.append(key) is None and len(count) == 2
    assert reply(ctx, LONG, ID)[0] == 202
    first, second = typed(pane)
    assert pane.keys[2:] == ["BSpace"] * len(first + second) and pane.text == ""    # the first part went with them
    not_sent(ctx, "draft_mismatch")


@pytest.mark.parametrize("gone, why", [(True, "gone"), (False, "no_record")])
def test_a_record_that_no_longer_shows_the_call_before_enter_gets_the_text_erased_and_no_enter(tmp_path, gone, why):
    ctx, pane = made(tmp_path)

    def answered_meanwhile(key):
        if isinstance(key, tuple):
            if gone:
                pane.entries.append(said(pane.call_id, "answered at the terminal"))
                pane.save()
            else:
                write_file(pane.root, SID, raw=b"not a session file\n")
    pane.on_key = answered_meanwhile
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT), *["BSpace"] * len(TEXT)] and pane.text == ""
    if gone:                                                         # answered at the terminal meanwhile
        assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
        assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    else:
        not_sent(ctx, why)


@pytest.mark.parametrize("shows", [
    lambda pane: ["pi 1.8", "", "> Name the index for me.", "", " ask_user " + ASKING, " Cancelled", "", *FOOT],
    lambda pane: ["pi 1.8", "", *input_form("And what shall the contents page be called?", None, pane.text), *FOOT],
    lambda pane: ["pi 1.8", "", *input_form(ASKING, CONTEXT, "other words"), *FOOT],
    lambda pane: None])
def test_a_form_that_is_gone_or_anothers_when_the_record_says_the_call_is_over_gets_no_backspace(tmp_path, shows):
    ctx, pane = made(tmp_path)
    after = []                                                       # the looks since the text was typed

    def over_meanwhile(key):
        if isinstance(key, tuple):
            pane.entries.append(said(pane.call_id, ""))              # cancelled at the terminal, as it was typed
            pane.save()
            after.append(0)

    def shown():
        if not after:
            return Asking.shown(pane)
        after.append(1)
        if len(after) == 2:                                          # the first look still shows the text, whole
            if shows(pane) is None:
                pane.fail = {"look"}                                 # and the next one fails
            return Asking.shown(pane)
        return shows(pane) or Asking.shown(pane)
    pane.on_key, pane.shown = over_meanwhile, shown
    assert reply(ctx, TEXT, ID)[0] == 202
    assert "BSpace" not in pane.keys and "Enter" not in pane.keys and pane.keys[0] == ("type", TEXT)
    not_sent(ctx, "text_left")


@pytest.mark.parametrize("written", [
    lambda pane, text: said(pane.call_id, text + " and more"), lambda pane, text: said(pane.call_id, ""),
    lambda pane, text: entry({"role": "toolResult", "toolCallId": pane.call_id, "toolName": "ask_user",
                              "content": [{"type": "text", "text": f"User answered: {text}"}], "isError": False,
                              "details": {"response": {"kind": "selection", "selections": [text]},
                                          "cancelled": False}})])
def test_a_result_that_is_not_his_words_alone_is_uncertain(tmp_path, written):
    ctx, pane = made(tmp_path)
    pane.result = lambda text: written(pane, text)
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys[-1] == "Enter" and receipt(ctx)["state"] == "uncertain"


def test_a_pane_too_narrow_to_show_the_text_in_a_few_parts_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path, width=24)
    assert nativetext.PARTS_MOST == 20
    assert reply(ctx, LONG + " " + LONG, ID)[0] == 202               # ten characters at a time, at the most
    assert pane.keys == [] and pane.open
    not_sent(ctx, "at_terminal")


def test_a_narrow_pane_still_takes_a_text_of_few_parts(tmp_path):
    ctx, pane = made(tmp_path, width=24)
    assert reply(ctx, TEXT, ID)[0] == 202
    assert "".join(typed(pane)) == TEXT and max(map(len, typed(pane))) == 10 and receipt(ctx)["state"] == "recorded"


def test_an_item_with_no_options_takes_no_choice(tmp_path):
    ctx, pane = made(tmp_path)
    status, body = answer(ctx, get_item(ctx.db, ID), "1", again=False)
    assert status != 202 and pane.keys == []


def test_a_call_that_has_options_by_the_time_of_the_reply_is_not_the_item_shown(tmp_path):
    ctx, pane = made(tmp_path)
    pane.entries[-1]["message"]["content"][-1]["arguments"]["options"] = [{"title": "Index"}, {"title": "Contents"}]
    pane.save()
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == []
    not_sent(ctx, "changed")


def test_a_text_one_of_whose_parts_cannot_be_typed_gets_no_key_at_all(tmp_path):
    ctx, pane = made(tmp_path)
    mark = native.REMOTE_TYPE_MARK                                   # the one line that a remote step cannot carry
    text = "x" * 38 + "y" * 38 + mark
    assert nativetext._parts(text, 80) == ["x" * 38, "y" * 38, mark]
    assert reply(ctx, text, ID)[0] == 202
    assert pane.keys == [] and pane.open
    not_sent(ctx, "at_terminal")


@pytest.mark.parametrize("width", [24, 40, 80])
def test_no_part_ends_in_a_space_whatever_runs_of_spaces_the_text_holds(width):
    most = (width - 3) // 2
    for cut in range(1, 4 * most):
        for spaces in (1, 2, 3, most - 1):
            text = "a" * cut + " " * spaces + "b" * (3 * most)
            parts = nativetext._parts(text, width)
            assert "".join(parts) == text, (cut, spaces)
            assert all(part and len(part) <= most and not part.endswith(" ") for part in parts), (cut, spaces, parts)
    assert nativetext._parts("a" * 5 + " " * 80 + "b", 24)[0] == "aaaaa"       # a run longer than a part is cut
