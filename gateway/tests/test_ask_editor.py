"""A Pi question's box that stands at its editor of a typed answer (the contracts' C8.15, C8.19; CC-168): the
record says only that the call is pending, so the reader looks at the pane, and the item says of its options that
none can be chosen there while its Reply stays enabled; an editor that holds words takes nothing. The pane is the
scripted one of `tests.test_typed_answer`, drawn as real captures show the box and its editor
(`fixtures/pi_typed.json`, `fixtures/pi_input_form.json`); the reader is the gateway's own."""
import dataclasses
import json
import logging
from pathlib import Path

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native, pibox
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import FAR_LOOK_EVERY_S, Asked, PiNative, Reading, judge
from agent_inbox.shape.piask import native_id, shape_pi_ask
from agent_inbox.store import get_item
from agent_inbox.vocab import EDITOR_HOLDS, EDITOR_OPEN, NATIVE_NOT_SENT, NOT_DELIVERED_FINAL, TYPED_ANSWER
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.piboxes import editor
from tests.piboxes import screen as pi_screen
from tests.test_native_answer import CLIO, Catalog, answer, receipt
from tests.test_piasks import PI, SID
from tests.test_pinative import lines as pi_lines
from tests.test_typed_answer import ASKING, OPTIONS, TEXT, Editing, freeform, made_pi, reply

ID = native_id(SID, "call_1")
FORM = json.loads((Path(__file__).parent / "fixtures" / "pi_input_form.json").read_text())["runs"]
STORE = Asked("call_1", None, "Which fixture store should the notes go to?", "Only one store is indexed.",
              (("The scratch store", "Where drafts go"), ("The archive store", None), ("Both stores", None)))
ON = {"enabled": True, "via": "native-text", "reason": None}


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def made(tmp_path, session=PI, **pane):
    """A context whose reader is the gateway's own, over a scripted pane with the box of one question."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Editing(tmp_path / "pi", question=ASKING, options=OPTIONS, **pane)
    scripted.result = lambda text: freeform(scripted.call_id, text)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.device = enrol(ctx)
    return ctx, scripted


def read(ctx):
    """One round of the reader, and what it keeps of the session."""
    run(ctx.pinative.refresh_local())
    return ctx.pinative.readings()[SID][0]


def looks(pane):
    return sum(argv[2] == "display-message" for argv, _ in pane.calls if argv[0] == "tmux")


def shot(name):
    return [line.rstrip() for line in FORM[name]["screen"]]


# The real box, at its editor.

@pytest.mark.parametrize("name, holds", [("box-editor-empty", ""), ("box-editor-digit", "2"), ("box-editor-up", "2"),
                                         ("box-editor-down", "2"), ("box-editor-erased", ""),
                                         ("box-editor-words", "Neitherstore"), ("box-editor-again", "Neitherstore"),
                                         ("box-editor-more", "Neitherstoreatall")])
def test_the_real_editor_is_read_as_this_questions_with_the_words_it_holds(name, holds):
    assert pibox.read_box(shot(name)) is None                        # no list of options is on the screen there
    assert native.pi_editor(["0 0 %7", *shot(name)], STORE) == holds
    assert native.pi_editor(["0 0 %7", *shot(name)], dataclasses.replace(STORE, question="Another one?")) is None


@pytest.mark.parametrize("name", ["box-open", "box-editor-escaped", "box-list-digit-after", "box-list-up-up",
                                  "box-editor-answered", "box-escaped", "open", "fresh"])
def test_a_real_screen_that_shows_the_list_or_no_box_shows_no_editor(name):
    assert native.pi_editor(["0 0 %7", *shot(name)], STORE) is None


def test_escape_in_the_real_editor_goes_back_to_the_list_and_keeps_its_words_out_of_sight():
    back = shot("box-editor-escaped")
    assert pibox.read_box(back) is not None and "Neither" not in "".join(back)
    assert native.pi_editor(["0 0 %7", *shot("box-editor-again")], STORE) == "Neitherstore"


# What the reader's look adds to the record's reading.

def test_the_reader_looks_once_a_round_and_says_where_the_box_stands(tmp_path):
    ctx, pane = made(tmp_path)
    reading = read(ctx)
    assert reading.state == "pending" and reading.asked.editor is None and looks(pane) == 1
    pane.editing = True
    assert read(ctx).asked.editor == "empty" and looks(pane) == 2    # the record as it was: looked at again
    pane.text = "left here"
    assert read(ctx).asked.editor == "words"
    pane.editing = False                                             # Escape at the terminal: the list again
    assert read(ctx).asked.editor is None and looks(pane) == 4
    assert read(ctx) == dataclasses.replace(reading)                 # and the reading is the record's own again


@pytest.mark.parametrize("spoil", ["other", "fail", "scrolled", "dead", "gone"])
def test_a_look_that_shows_no_editor_of_this_question_adds_nothing_and_closes_nothing(tmp_path, spoil):
    ctx, pane = made(tmp_path)
    pane.editing = True
    assert read(ctx).asked.editor == "empty"
    if spoil == "other":
        pane.shown = lambda: pi_screen(editor("Another question?", ""))
    elif spoil == "fail":
        pane.fail = {"look"}
    elif spoil == "scrolled":
        pane.mode = "1"
    elif spoil == "dead":
        pane.dead = "1"
    else:
        pane.shown = lambda: ["pi 1.8  ~/work", "", "> Pick a store for me."]
    reading = read(ctx)
    assert reading.state == "pending" and reading.asked.call_id == "call_1" and reading.asked.editor is None


def unlooked(tmp_path, asked, session=PI):
    ctx, pane = made(tmp_path, session)
    pane.editing = True
    before = len(pane.calls)
    kept = run(ctx.pinative._screened(session, Reading("pending", asked)))
    return kept, len(pane.calls) - before


@pytest.mark.parametrize("change", [
    {"options": ()}, {"freeform": False}, {"multiple": True}, {"overlay": True}, {"question": None},
    {"options": (("Only one", None),)}, {"batch": (("Which?", None, (("a", None), ("b", None))),)}])
def test_no_pane_is_looked_at_for_a_call_whose_box_has_no_editor_to_stand_at(tmp_path, change):
    asked = dataclasses.replace(Asked("call_1", None, ASKING, None, (("SQLite", None), ("Postgres", None))), **change)
    kept, commands = unlooked(tmp_path, asked)
    assert commands == 0 and kept.asked == asked


def test_no_pane_is_looked_at_for_a_session_with_no_terminals_name(tmp_path, caplog):
    import logging
    caplog.set_level(logging.INFO, logger="agent_inbox")
    asked = Asked("call_1", None, ASKING, None, (("SQLite", None), ("Postgres", None)))
    kept, commands = unlooked(tmp_path, asked, dataclasses.replace(PI, tmux_session="a b;c"))
    assert commands == 0 and kept.asked.editor is None
    assert not [record for record in caplog.records if "look_failed" in record.getMessage()]   # none was tried


def test_a_far_sessions_pane_is_looked_at_by_one_step_and_no_more_than_once_in_two_minutes(tmp_path):
    ctx, pane = made(tmp_path, CLIO)
    pane.editing = True
    reading = judge(pi_lines(*pane.entries), whole=True)
    assert FAR_LOOK_EVERY_S == 120.0

    def screened(of=reading):
        return run(ctx.pinative._screened(CLIO, of)).asked.editor

    assert screened() == "empty" and len(pane.calls) == 1 and pane.calls[0][0][0] == pinative.SSH
    pane.editing = False
    ctx.clock.advance(FAR_LOOK_EVERY_S - 1)
    assert screened() == "empty" and len(pane.calls) == 1            # what the last look said, and no command
    ctx.clock.advance(1)
    assert screened() is None and len(pane.calls) == 2
    pane.editing = True
    other = dataclasses.replace(reading, asked=dataclasses.replace(reading.asked, call_id="call_2"))
    assert screened(other) == "empty" and len(pane.calls) == 3       # another call: looked at at once
    pane.fail = {"look"}
    ctx.clock.advance(FAR_LOOK_EVERY_S)
    assert screened(other) is None and len(pane.calls) == 4          # a look that failed says nothing
    pane.fail = set()
    ctx.clock.advance(FAR_LOOK_EVERY_S - 1)
    assert screened(other) is None and len(pane.calls) == 4          # and its two minutes hold all the same
    ctx.clock.advance(1)
    assert screened(other) == "empty" and len(pane.calls) == 5
    pane.mode = "1"                                                  # so for a pane scrolled back, which shows nothing:
    ctx.clock.advance(FAR_LOOK_EVERY_S)
    assert screened(other) is None and len(pane.calls) == 6
    for _ in range(4):                                               # one ssh command in two minutes, not one a round
        ctx.clock.advance(30)
        assert screened(other) is None
    assert len(pane.calls) == 7


def test_this_hosts_pane_is_looked_at_every_round_and_the_look_is_not_logged(tmp_path):
    ctx, pane = made(tmp_path)
    for count in (1, 2, 3):
        read(ctx)
        assert looks(pane) == count
    assert pane.quiets == [True] * 3                                 # a standing look: no line of the log a round
    run(ctx.engine.tick())
    assert reply(ctx, TEXT, ID)[0] == 202 and receipt(ctx)["state"] == "recorded"
    assert pane.quiets[3:] and not any(pane.quiets[3:])              # an answer's own commands are logged as ever


@pytest.mark.parametrize("broken", ["pi_editor", "unseen"])
def test_an_error_in_the_reading_of_a_look_is_that_sessions_alone_and_ends_no_round(tmp_path, monkeypatch, broken):
    ctx, pane = made(tmp_path)
    pane.editing = True
    monkeypatch.setattr(native, broken, lambda *given: 1 / 0)
    reading = read(ctx)                                              # the round goes on, and the record is believed
    assert reading.state == "pending" and reading.asked.editor is None
    monkeypatch.undo()
    assert read(ctx).asked.editor == "empty"


def test_a_far_look_whose_reading_fails_is_kept_for_its_two_minutes_like_any_other(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path, CLIO)
    pane.editing = True
    reading = judge(pi_lines(*pane.entries), whole=True)
    monkeypatch.setattr(native, "pi_editor", lambda *given: 1 / 0)
    for _ in range(3):
        assert run(ctx.pinative._screened(CLIO, reading)).asked.editor is None
        ctx.clock.advance(30)
    assert len(pane.calls) == 1                                      # one command, and one line of the log
    assert [json.loads(one.getMessage())["error"] for one in caplog.records
            if "look_failed" in one.getMessage()] == ["zerodivisionerror"]
    monkeypatch.undo()
    ctx.clock.advance(FAR_LOOK_EVERY_S - 90)
    assert run(ctx.pinative._screened(CLIO, reading)).asked.editor == "empty" and len(pane.calls) == 2


def test_where_the_box_stands_never_changes_which_of_the_calls_item_and_a_card_is_the_row():
    from agent_inbox import piasks
    from agent_inbox.model import option
    card = {"state": "open", "stream": "blocking", "marks": {"needs_pane": None},
            "options": [option("1", "SQLite", None, enabled=True, disabled_reason=None)]}
    for editor in (None, "empty", "words"):
        assert piasks._card_is_row(shaped(editor=editor), [card]) is False, editor
    assert piasks._card_is_row(shaped(multiple=True), [card]) is True           # what the inbox does not answer
    for reason in (EDITOR_OPEN, EDITOR_HOLDS):                       # by either of the look's lines, and no other
        item = shaped(editor="words")
        item["options"] = [{**one, "disabled_reason": reason} for one in item["options"]]
        assert piasks._answers(item) is True and piasks._card_is_row(item, [card]) is False
    item["options"] = [{**one, "disabled_reason": TYPED_ANSWER} for one in item["options"]]
    assert piasks._answers(item) is False and piasks._card_is_row(item, [card]) is True
    assert piasks._answers({**shaped(editor="words"), "options": None}) is False


# What the item says.

def shaped(**call):
    asked = dataclasses.replace(
        Asked("call_1", None, ASKING, None, (("SQLite", "One file."), ("Postgres", None))), **call)
    return shape_pi_ask(PI, asked, positron_hosts=(), first_seen=CTX_NOW)


def test_at_an_empty_editor_no_option_can_be_chosen_and_the_reply_stays():
    item = shaped(editor="empty")
    assert EDITOR_OPEN == "The box is at its typed answer: reply in words"
    assert [(one["enabled"], one["disabled_reason"]) for one in item["options"]] == [(False, EDITOR_OPEN)] * 2
    assert item["escapes"]["reply"] == ON and item["marks"]["needs_pane"] is None
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}


def test_an_editor_that_holds_words_takes_nothing_from_the_inbox():
    item = shaped(editor="words")
    assert EDITOR_HOLDS == "Something is typed in the question's box: answer at the terminal"
    assert [(one["enabled"], one["disabled_reason"]) for one in item["options"]] == [(False, EDITOR_HOLDS)] * 2
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": EDITOR_HOLDS}
    assert item["marks"]["needs_pane"] is None                       # it stays a row: the page hides what is marked


def test_a_box_at_its_list_is_shaped_as_it_was():
    item = shaped()
    assert [(one["enabled"], one["disabled_reason"]) for one in item["options"]] == [(True, None)] * 2
    assert item["escapes"]["reply"] == ON and shaped() == shaped(editor=None)


def test_the_item_follows_the_readers_looks(tmp_path):
    ctx, pane = made(tmp_path)

    def item():
        read(ctx)
        run(ctx.engine.tick())
        got = get_item(ctx.db, ID)
        return [one["enabled"] for one in got["options"]], got["escapes"]["reply"]["enabled"], got["stream"]
    assert item() == ([True, True, True], True, "blocking")
    pane.editing = True
    assert item() == ([False, False, False], True, "blocking")
    pane.text = "left here"
    assert item() == ([False, False, False], False, "blocking")
    pane.editing, pane.text = False, ""
    assert item() == ([True, True, True], True, "blocking")


def test_at_the_editor_a_tap_is_refused_before_any_hold_and_his_words_are_typed_into_it(tmp_path):
    ctx, pane = made(tmp_path)
    pane.editing = True
    read(ctx)
    run(ctx.engine.tick())
    status, body = answer(ctx, get_item(ctx.db, ID), "2", again=False)
    assert status == 422 and pane.keys == []
    # By the option's own reason, in the refusal's own code and line: not `This option needs the terminal.`
    assert (body["error"]["code"], body["error"]["reason"]) == ("editor_open", EDITOR_OPEN + ".")
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT), "Enter"] and receipt(ctx)["state"] == "recorded"
    assert get_item(ctx.db, ID)["reason"]["code"] == "answered_text"


def test_a_tap_on_an_option_under_an_editor_that_holds_words_is_refused_with_that_line(tmp_path):
    ctx, pane = made(tmp_path)
    pane.editing, pane.text = True, "left here"
    read(ctx)
    run(ctx.engine.tick())
    status, body = answer(ctx, get_item(ctx.db, ID), "2", again=False)
    assert status == 422 and pane.keys == [] and pane.text == "left here"
    assert (body["error"]["code"], body["error"]["reason"]) == ("editor_holds", EDITOR_HOLDS + ".")
    assert EDITOR_HOLDS + "." == "Something is typed in the question's box: answer at the terminal."


def test_the_two_refusals_say_what_the_disabled_options_already_read():
    from agent_inbox.vocab import REFUSALS
    assert REFUSALS["editor_open"] == (422, "The box is at its typed answer: reply in words.")
    assert REFUSALS["editor_holds"] == (422, "Something is typed in the question's box: answer at the terminal.")
    assert [REFUSALS[code][1].removesuffix(".") for code in ("editor_open", "editor_holds")] == [
        EDITOR_OPEN, EDITOR_HOLDS]


def test_a_reply_to_an_editor_that_holds_words_is_refused_at_the_call(tmp_path):
    ctx, pane = made(tmp_path)
    pane.editing, pane.text = True, "left here"
    read(ctx)
    run(ctx.engine.tick())
    status, body = reply(ctx, TEXT, ID)
    assert status == 422 and body["error"]["code"] == "not_answerable" and pane.keys == []


# The executor's own look, for a tap that came before the reader's.

def test_an_option_tapped_while_the_box_stands_at_its_empty_editor_is_told_so_at_once(tmp_path):
    ctx, pane = made_pi(tmp_path)                                    # the item as the record alone shapes it
    pane.editing = True
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == [] and "at_editor" in NOT_DELIVERED_FINAL
    assert NATIVE_NOT_SENT["at_editor"] == "Not sent: the box is at its typed answer; reply in words"
    assert kept_as(receipt(ctx), "at_editor") == ("undelivered", None, "not_delivered")
    assert receipt(ctx)["text"] == "Not delivered: the box is at its typed answer; reply in words"


def test_an_option_tapped_while_the_editor_holds_words_is_told_that_something_is_typed(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.editing, pane.text = True, "left here"
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    kept_as(receipt(ctx), "typed_into")


def test_an_option_tapped_under_another_questions_editor_finds_no_box(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.shown = lambda: pi_screen(editor("Another question?", ""))
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    kept_as(receipt(ctx), "no_box")
