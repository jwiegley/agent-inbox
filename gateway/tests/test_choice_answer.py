"""John's answer to a Claude session's question that takes several options (CC-179, "CHOICE"; the contracts'
C8.16): the boxes that he checked, given in Claude Code's dialog by the gateway itself. The record read afresh,
the dialog of boxes read whole before a key, each box toggled by its digit and seen to turn before the next, the
pointer brought to `Submit` and seen there, the review held to exactly the labels chosen, and the answer confirmed
by the record's result alone. The terminal is scripted: drawn and moved by the fixture fleet's own dialog
(`tests.claudechecks`), which `test_claudechecks` holds to real captures."""
import asyncio
import dataclasses
import json
import logging
import re
import uuid
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.devfleet import choicepanes
from agent_inbox.engine import Engine
from agent_inbox.executors import claudebox, native, nativechecks, ownsubmit
from agent_inbox.formsteps import Progress, read_forms
from agent_inbox.readers import claudenative
from agent_inbox.readers.claudenative import Asked, Question
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.redelivery import Redelivery
from agent_inbox.model import blank_item, snapshot, withhold
from agent_inbox.shape.claudeask import MULTIPLE, answerable, shape_claude_ask
from agent_inbox.shape.piask import native_id, shape_pi_ask
from agent_inbox.store import get_item, put_item
from agent_inbox.vocab import (NATIVE_NOT_SENT, NOT_DELIVERED, NOT_DELIVERED_FINAL, REFUSALS, REVIEW_ASK,
                               SEVERAL_CHOICES, SEVERAL_QUESTIONS)
from tests.claudechecks import MANY, ONE, Boxes, result
from tests.fakes import FakeSources
from tests.helpers import (CTX_NOW, client_for, enrol, kept_as, make_ctx, router_row, run, settled, signed, stands,
                           until)
from tests.test_claude_answer import FAR_PATH, NAME, Reader, prompt
from tests.test_claudenative import BASE, CLAUDE_ID, SID, ask, asst, lines, text
from tests.test_native_answer import Catalog, answer, receipt, records
from tests.test_own_submit import tap
from tests.test_typed_answer import reply

ID = native_id(SID, "toolu_q")
ASKS = MANY["question"]
QUESTION = Question(ASKS, MANY["header"], tuple((one["label"], one["description"]) for one in MANY["options"]),
                    True)
STANDS_S = nativechecks.STANDS_S                                 # as the module has it, before `no_waits` takes it away
SUBMIT = ["Down", "Down", "Down", "Down", "Enter", "Enter"]      # to `Submit` from row 1, the review, the submit


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    monkeypatch.setattr(nativechecks, "STANDS_S", 0)


def made(tmp_path, *, far=False, rows=(), **pane):
    """A context whose engine has made the item of the session's open call, the session's pane and transcript
    scripted: `(ctx, pane, item)`. `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Boxes(tmp_path / "claude", far=far, **pane)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=FAR_PATH if far else str(scripted.path),
                                  **({"host": "clio", "remote": "clio"} if far else {}))
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={},
                              router_rows=list(rows))
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted, get_item(ctx.db, ID)


def through(ctx, *keys):
    """The item, as it now stands, answered with the options `keys` checked, under no hold: the call's status,
    once his answer has settled and every answer of the gateway's own that it set off has ended, in the one
    loop, as `test_own_submit.tap` waits for a tap's."""
    item = get_item(ctx.db, ID)
    ctx.answer_id = str(uuid.uuid4())
    body = {"answer_id": ctx.answer_id, "choice": None, "choices": list(keys), "condition": None,
            "display_digest": item["display_digest"], "given_at": ts(ctx.clock.now()), "hold_ms": 0,
            "outbox": False, "path": "screen"}

    async def go():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, "POST", f"/v1/items/{ID}/answer", body=json.dumps(body).encode(),
                               keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            if got.status == 202:
                await settled(ctx, ctx.device, ctx.answer_id)
                await until(lambda: not ctx.ha_tasks, timeout=30)
            return got.status
    return run(go())


def check(ctx, item, *keys, **over):
    """The item answered with the options `keys` checked: `(status, body)`."""
    return answer(ctx, item, None, choices=list(keys), **over)


def state(ctx):
    item = get_item(ctx.db, ID)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def stopped(ctx, pane, why, keys=(), n=None):
    """Nothing more was sent than `keys`, and the answer is kept as his, for another try or with its tries ended."""
    assert pane.keys == list(keys)
    assert state(ctx) == kept_as(receipt(ctx), why, n)


def looks(pane):
    """How many times the pane was looked at, a local one's."""
    return len([argv for argv, _ in pane.calls if argv[2] == "display-message"])


# The item.

def test_a_question_that_takes_several_options_is_an_item_that_the_inbox_answers_by_its_boxes(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert (item["select"], item["kind"], item["marks"]["needs_pane"]) == ("many", "poll", None)
    assert [(one["key"], one["label"], one["enabled"]) for one in item["options"]] == [
        ("1", "Alpha notes", True), ("2", "Beta ledger", True), ("3", "Gamma index", True)]
    assert item["context"] == f"Fixtures\n\n{MULTIPLE}" and item["ask"] == ASKS
    assert item["escapes"]["reply"]["enabled"] is False              # the typed row is never used with boxes
    assert item["risk"]["level"] == "routine" and item["form"] is None
    assert ownsubmit.approve_only(item) is None                      # never Auto-approve's


def test_auto_approve_never_takes_a_question_of_boxes_whatever_its_labels(tmp_path):
    asks = {**MANY, "options": [{"label": "Approve", "description": "Go on."},
                                {"label": "Decline", "description": "Stop."}]}
    ctx, pane, item = made(tmp_path, questions=(asks,))
    assert item["select"] == "many" and ownsubmit.approve_only(item) is None
    one = made(tmp_path / "one", questions=({**asks, "multiSelect": False},))[2]
    assert one["select"] == "one" and ownsubmit.approve_only(one) == "1"   # the same labels, one choice


@pytest.mark.parametrize("change", [
    lambda q: {**q, "options": [{**one, "preview": "a"} for one in q["options"]]},
    lambda q: {**q, "options": [{"label": f"Option {n}", "description": None} for n in range(1, 11)]},
    lambda q: {**q, "options": [{"label": "Beta\\ledger", "description": None}, *q["options"][1:]]},
    lambda q: {**q, "options": [{"label": "Beta\nledger", "description": None}, *q["options"][1:]]},
    lambda q: {**q, "options": [*q["options"][:2], {"label": "Gamma index ", "description": None}]},
], ids=["previews", "ten-options", "a-backslash-in-a-label", "two-lines-in-a-label", "a-space-at-a-labels-end"])
def test_a_question_of_boxes_that_the_inbox_does_not_answer_stays_the_terminals_and_says_many(tmp_path, change):
    session = dataclasses.replace(BASE, id=SID, tool="claude", tmux_session=NAME)
    asked = claudenative.judge(lines(asst(ask("toolu_q", [change(MANY)]))), whole=True).asked
    item = shape_claude_ask(session, asked, positron_hosts=(), first_seen=CTX_NOW)
    assert item["select"] == "many" and item["marks"]["needs_pane"] == SEVERAL_CHOICES
    assert not any(one["enabled"] for one in item["options"])


def test_the_scanners_card_gives_way_to_the_item_of_boxes_as_to_any_own_call(tmp_path):
    menu = {"body": "", "question": ASKS, "selected": 1, "fingerprint": "a" * 64,
            "options": {"1": "Alpha notes", "2": "Beta ledger", "3": "Gamma index"}}
    card = RouterRow(**router_row(id="0000000000aa", location="local/claude-work", created=CTX_NOW - 5,
                                  snapshot=menu, identity={"session": SID, "tool": "claude"}))
    ctx, pane, item = made(tmp_path, rows=[card])
    copy = get_item(ctx.db, "qna:0000000000aa")
    assert (item["state"], item["stream"]) == ("open", "blocking")
    assert copy is None or (copy["stream"], copy["reason"]["code"]) == (None, "superseded")
    run(ctx.engine.tick())
    copy = get_item(ctx.db, "qna:0000000000aa")
    assert copy is None or (copy["stream"], copy["reason"]["code"]) == (None, "superseded")


# The whole path.

def test_the_boxes_that_he_checked_are_toggled_by_their_digits_and_the_record_confirms_them(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane, item = made(tmp_path)
    status, body = check(ctx, item, "1", "3")
    assert status == 202 and body["receipt"]["state"] in ("held", "sending", "recorded")
    assert pane.keys == ["1", "3", *SUBMIT] and not pane.open
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKS: "Alpha notes, Gamma index"}
    assert receipt(ctx)["state"] == "recorded" and receipt(ctx)["text"] == "\u2713 Recorded"
    stored = get_item(ctx.db, ID)
    assert state(ctx) == ("answered", None, "answered") and stored["reason"]["text"].startswith("Answered 1, 3")
    assert (stored["answer"]["choice"], stored["answer"]["choices"]) == (None, ["1", "3"])
    assert [(one["status"], one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", 2, 4)]
    said = json.dumps(records(ctx)) + "\n".join(record.getMessage() for record in caplog.records)
    assert not any(word in said for word in ("Alpha", "Gamma", "ledger", "made-up", "claude-work"))


@pytest.mark.parametrize("keys,answers", [
    (("2",), "Beta ledger"), (("1", "2", "3"), "Alpha notes, Beta ledger, Gamma index"),
    (("2", "3"), "Beta ledger, Gamma index"),
])
def test_one_box_or_all_of_them_are_answered_in_the_options_order(tmp_path, keys, answers):
    ctx, pane, item = made(tmp_path)
    assert check(ctx, item, *keys)[0] == 202
    assert pane.keys == [*keys, *SUBMIT] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKS: answers}


@pytest.mark.parametrize("stands,ups", [(1, 0), (2, 0), (3, 0), (4, 1), (choicepanes.ACTION, 2),
                                        (choicepanes.CHAT_ROW, 3)])
def test_a_digit_is_sent_only_while_the_pointer_is_seen_on_an_options_row(tmp_path, stands, ups):
    # No capture shows a digit pressed while the pointer stands under the options, and on the typed answer's row
    # a digit may be TYPED (the review's M1): the pointer is brought up to an option's row first, by Up, each seen.
    ctx, pane, item = made(tmp_path)
    pane.dialog.pointer = stands
    assert check(ctx, item, "1", "3")[0] == 202
    downs = ["Down"] * (2 if ups else 5 - stands)                    # from the row it then stands on, to `Submit`
    assert pane.keys == [*["Up"] * ups, "1", "3", *downs, "Enter", "Enter"] and receipt(ctx)["state"] == "recorded"
    # the first and the second look, each Up, each digit, the set, each Down, the review
    assert looks(pane) == 2 + ups + 2 + 1 + len(downs) + 1


def test_the_fixtures_typed_row_takes_a_digit_as_a_letter_and_the_rows_under_it_take_none():
    dialog = choicepanes.Dialog([MANY], 200)
    for key in ("Down", "Down", "Down", "1"):                        # on `Type something`: the digit is typed
        dialog.key(key)
    checks = claudebox.read_tabs(dialog.lines()).checks
    assert dialog.checked == [[]] and (checks.typed_text, checks.checked(), checks.highlighted()) == ("1", (), 4)
    assert claudebox.fits_checks(checks, QUESTION) == "typed"
    for row in (choicepanes.ACTION, choicepanes.CHAT_ROW):           # no capture shows a digit there: nothing
        dialog = choicepanes.Dialog([MANY], 200)
        dialog.pointer = row
        dialog.key("2")
        assert dialog.checked == [[]] and claudebox.read_tabs(dialog.lines()).checks.typed_text is None


@pytest.mark.parametrize("lost,why", [(lambda pane: True, "arrow_stuck"),
                                      (lambda pane: pane.fail.add("look"), "arrow_sent")])
def test_an_up_that_is_not_seen_to_land_on_its_row_sends_no_digit(tmp_path, lost, why):
    ctx, pane, item = made(tmp_path)
    pane.dialog.pointer = choicepanes.ACTION
    pane.on_key = lambda key: lost(pane)
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, why, ["Up"])
    assert pane.dialog.checked == [[]] and receipt(ctx)["state"] == "retrying"


def test_a_box_checked_by_another_hand_while_the_pointer_is_brought_up_sends_no_digit(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.dialog.pointer = 4

    def and_checked(key):
        pane.dialog.checked[0].append(2)
        return False
    pane.on_key = and_checked
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "boxes_checked", ["Up"])
    assert pane.dialog.checked == [[2]] and receipt(ctx)["state"] == "undelivered"


def test_a_pointer_seen_off_the_options_after_a_digit_stops_the_answer_before_the_next(tmp_path):
    ctx, pane, item = made(tmp_path)

    def and_down(key):                                               # another hand moves it to the typed row
        if key == "1":
            pane.dialog.key("1")
            pane.dialog.pointer = 4
        return key == "1"
    pane.on_key = and_down
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1"], 1)


# The dialog must be seen to stand twice, 1.5 s apart, before the first key (the review's M2).

def before_look(pane, number, change):
    """`change` runs just before the pane's look `number`, counted from 1."""
    looked, count = pane.look, [0]

    def look():
        count[0] += 1
        if count[0] == number:
            change()
        return looked()
    pane.look = look


def test_the_dialog_is_looked_at_twice_a_second_and_a_half_apart_and_the_record_read_before_the_first_key(
        tmp_path, monkeypatch):
    # A capture taken 0.8 s after the Escape that closed a dialog still showed it (run1's last screen): one look
    # ties no key to a dialog that is live.
    assert STANDS_S == 1.5
    ctx, pane, item = made(tmp_path)
    monkeypatch.setattr(nativechecks, "STANDS_S", 0.0123)
    slept, events, sleep = [], [], asyncio.sleep

    async def sleeping(seconds, *more):
        slept.append(seconds)
        if seconds == 0.0123:
            events.append("wait")
        return await sleep(0)
    monkeypatch.setattr(asyncio, "sleep", sleeping)
    looked, pressed, read = pane.look, pane.press, nativechecks.read_now

    def look():
        events.append("look")
        return looked()

    async def reading(*args):
        events.append("record")
        return await read(*args)
    monkeypatch.setattr(nativechecks, "read_now", reading)

    def press(key):
        events.append(key)
        return pressed(key)
    pane.look, pane.press = look, press
    assert check(ctx, item, "2")[0] == 202
    assert slept.count(0.0123) == 1 and events[:6] == ["record", "look", "wait", "look", "record", "2"]
    assert receipt(ctx)["state"] == "recorded"


@pytest.mark.parametrize("change,why,at", [
    (lambda pane: setattr(pane, "open", False), "no_box", 2),                  # closed within the look's wait
    (lambda pane: pane.dialog.key("2"), "boxes_checked", 2),                   # a box checked meanwhile
    (lambda pane: pane.dialog.key("Down"), "dialog_moved", 2),                 # the pointer moved meanwhile
    (lambda pane: pane.fail.add("look"), "no_terminal", 1),                    # the second look fails
], ids=["closed", "checked", "moved", "dark"])
def test_a_dialog_that_does_not_stand_the_same_at_the_second_look_gets_no_key(tmp_path, change, why, at):
    ctx, pane, item = made(tmp_path)
    before_look(pane, at, lambda: change(pane))
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, why)
    assert records(ctx) == [] and (why in NOT_DELIVERED_FINAL) == (why in ("boxes_checked", "dialog_moved"))


def test_a_call_that_the_record_shows_ended_after_the_second_look_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path / "gone")

    def answered_there():
        pane.entries.append(result("toolu_q", [MANY], {ASKS: "Beta ledger"}))
        pane.save()
    before_look(pane, 2, answered_there)                             # the dialog still on the screen, as in run1
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert get_item(ctx.db, ID)["state"] == "resolved_elsewhere"
    ctx, pane, item = made(tmp_path / "unread")
    before_look(pane, 2, lambda: pane.path.write_bytes(pane.path.read_bytes() + b'{"type":"assistant","message":\n'))
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "no_record")


def test_a_remotes_boxes_are_toggled_by_ssh_steps(tmp_path):
    ctx, pane, item = made(tmp_path, far=True)
    assert check(ctx, item, "2", "3")[0] == 202
    assert pane.keys == ["2", "3", *SUBMIT] and receipt(ctx)["state"] == "recorded"
    steps = [argv[10] for argv, stdin in pane.calls if stdin == native.REMOTE_STEP]
    assert steps.count("digit") == 2 and steps.count("down") == 4 and steps.count("enter") == 2


def test_the_held_answers_line_names_the_keys_and_never_a_label(tmp_path):
    ctx, pane, item = made(tmp_path)
    status, body = check(ctx, item, "1", "3", hold_ms=3000, settle=False)
    assert status == 202 and body["receipt"]["text"] == "Answered 1, 3 \u00b7 claude-work \u00b7 Undo"
    held = get_item(ctx.db, ID)
    assert held["state"] == "held" and held["answer"]["choices"] == ["1", "3"] and held["answer"]["choice"] is None


def test_a_question_that_takes_one_keeps_its_answer_whatever_its_labels_hold(tmp_path):
    # How a label is written matters to the string of several labels joined alone: a question of one choice is
    # answered by its row, and its result holds the label as it is.
    asks = {**ONE, "options": [{"label": 'The "plain" \\ one', "description": "The first."}, ONE["options"][1]]}
    ctx, pane, item = made(tmp_path, questions=(asks,))
    assert (item["select"], item["marks"]["needs_pane"]) == ("one", None)
    assert item["options"][0]["label"] == 'The "plain" \\ one' and item["options"][0]["enabled"]
    assert not claudebox.joinable(asks["options"][0]["label"])


def test_a_label_that_holds_a_comma_is_confirmed_between_double_quotes_as_claude_code_writes_it(tmp_path):
    asks = {**MANY, "options": [MANY["options"][0], {"label": "Beta, the ledger", "description": "The second."},
                                MANY["options"][2]]}
    ctx, pane, item = made(tmp_path, questions=(asks,))
    assert item["marks"]["needs_pane"] is None and item["options"][1]["label"] == "Beta, the ledger"
    assert check(ctx, item, "2", "3")[0] == 202
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKS: '"Beta, the ledger", Gamma index'}
    assert receipt(ctx)["state"] == "recorded"


def test_a_label_that_holds_a_double_quote_is_confirmed_as_its_json_string(tmp_path):
    # As run8 has it: between double quotes, each quote of its own behind a backslash, with a comma or without.
    asks = {**MANY, "options": [{"label": 'Alpha "quoted" notes', "description": "The first."},
                                {"label": 'Beta, with a comma and "quotes"', "description": "The second."},
                                MANY["options"][2]]}
    ctx, pane, item = made(tmp_path, questions=(asks,))
    assert (item["select"], item["marks"]["needs_pane"]) == ("many", None)
    assert check(ctx, item, "1", "2")[0] == 202
    assert pane.entries[-1]["toolUseResult"]["answers"] == {
        ASKS: '"Alpha \\"quoted\\" notes", "Beta, with a comma and \\"quotes\\""'}
    assert receipt(ctx)["state"] == "recorded"


def test_boxes_whose_options_have_no_descriptions_are_answered_as_boxes(tmp_path):
    asks = {**MANY, "options": [{"label": one["label"], "description": None} for one in MANY["options"]]}
    ctx, pane, item = made(tmp_path, questions=(asks,))
    assert check(ctx, item, "1", "2")[0] == 202
    assert pane.keys == ["1", "2", *SUBMIT] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKS: "Alpha notes, Beta ledger"}


def test_a_result_with_no_answer_at_all_confirms_nothing(tmp_path):
    # Claude Code submits a dialog of boxes with none checked: the result then holds the question with the empty
    # string (a capture of 2026-12-09). The gateway never submits such a review, and such a result is no answer.
    ctx, pane, item = made(tmp_path)
    pane.written = lambda answers: [result("toolu_q", [MANY], {ASKS: ""})]
    assert check(ctx, item, "1", "3")[0] == 202
    assert receipt(ctx)["state"] == "uncertain"
    ctx, pane, item = made(tmp_path / "empty")
    pane.on_key = lambda key: key in "13"                            # both digits lost: nothing is checked
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1"], 0)                                        # and it stops at the first box unseen


# What the answer call refuses.

def refused(ctx, item, choice, **over):
    status, body = answer(ctx, item, choice, settle=False, **over)
    return status, body["error"]["code"], body["error"]["reason"]


def test_one_option_sent_for_a_question_of_boxes_says_to_reload_the_page(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert refused(ctx, item, "1") == (422, "page_outdated", REFUSALS["page_outdated"][1])
    assert "Reload the page" in REFUSALS["page_outdated"][1] and pane.keys == []
    assert get_item(ctx.db, ID)["state"] == "open"


@pytest.mark.parametrize("body", [
    {"choices": []}, {"choices": ["1", "1"]}, {"choices": ["3", "1"]}, {"choices": [1, 3]}, {"choices": "13"},
    {"choices": ["1"], "choice": "1"}, {"choices": None},
], ids=["none", "twice", "out-of-order", "numbers", "text", "both", "neither"])
def test_choices_out_of_their_form_are_malformed(tmp_path, body):
    ctx, pane, item = made(tmp_path)
    assert refused(ctx, item, body.pop("choice", None), **body)[:2] == (400, "malformed") and pane.keys == []


def test_choices_sent_for_a_question_that_takes_one_are_malformed_and_a_key_that_is_no_option_is_refused(tmp_path):
    ctx, pane, item = made(tmp_path / "one", questions=({**MANY, "multiSelect": False},))
    assert item["select"] == "one"
    assert refused(ctx, item, None, choices=["1", "2"])[:2] == (400, "malformed") and pane.keys == []
    ctx, pane, item = made(tmp_path / "many")
    assert refused(ctx, item, None, choices=["1", "4"])[:2] == (422, "invalid_choice") and pane.keys == []


def test_a_typed_answer_is_not_taken_for_a_question_of_boxes(tmp_path):
    ctx, pane, item = made(tmp_path)
    status, body = reply(ctx, "Teal", ID)
    assert body["error"]["code"] == "not_answerable" and pane.keys == []


# What stops it before a key.

def test_boxes_found_checked_before_a_key_send_nothing_and_the_answer_is_not_tried_again(tmp_path):
    # Someone is answering at the terminal. Kept for another try, the answer fired at the first retry after the
    # boxes were clear, also when HE had cleared them to answer there (the review's M3): so it ends at once, and
    # the question comes back while its call is pending, for a new answer of his.
    ctx, pane, item = made(tmp_path)
    pane.dialog.key("2")
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "boxes_checked")
    assert "boxes_checked" in NOT_DELIVERED_FINAL and receipt(ctx)["state"] == "undelivered" and looks(pane) == 1
    assert receipt(ctx)["text"] == "Not delivered: boxes are already checked at the terminal"
    pane.dialog.key("2")                                             # cleared at the terminal: nothing is sent

    async def tries():                                               # the loop of the answers kept for another try
        again = Redelivery(ctx)
        again._begun = True
        begun = await again.tick()
        await again.settled()
        return begun
    for _ in range(24):                                              # twelve minutes of it, past its whole window
        ctx.clock.advance(30)
        assert run(tries()) == []
    run(ctx.engine.tick())
    assert pane.keys == [] and pane.dialog.checked == [[]]
    back = get_item(ctx.db, ID)
    assert (back["state"], back["select"], back["marks"]["needs_pane"]) == ("open", "many", None)
    assert check(ctx, back, "1")[0] == 202 and receipt(ctx)["state"] == "recorded"   # a new decision of his


def drawn_with(pane, old, new):
    lines_ = pane.dialog.lines()
    assert sum(old in line for line in lines_) == 1
    return [line.replace(old, new) for line in lines_]


@pytest.mark.parametrize("change,why", [
    (lambda pane: setattr(pane, "drawn", drawn_with(pane, "[ ] Type something", "[\u2714] Type something")),
     "typed_into"),
    (lambda pane: setattr(pane, "drawn", drawn_with(pane, "[ ] Type something", "[ ] words of his own")),
     "typed_into"),
    (lambda pane: setattr(pane, "drawn", drawn_with(pane, "[ ] Beta ledger", "[ ] Beta ledgers")), "other_box"),
    (lambda pane: setattr(pane, "drawn", drawn_with(pane, "\u2610 Fixtures", "\u2610 Fixture")), "other_box"),
    (lambda pane: setattr(pane, "drawn", drawn_with(pane, "\u276f 1. [ ]", "  1. [ ]")), "other_box"),
    (lambda pane: setattr(pane, "drawn", drawn_with(pane, "     Submit", "     Next")), "other_box"),
    (lambda pane: setattr(pane, "drawn", pane.dialog.lines()[:-1]), "other_box"),   # its foot off the screen
    (lambda pane: setattr(pane, "drawn", pane.dialog.lines()[2:]), "no_box"),       # and its top
    (lambda pane: setattr(pane, "drawn", choicepanes.Dialog([{**MANY, "multiSelect": False}], 200).lines()),
     "other_box"),
    (lambda pane: setattr(pane, "open", False), "no_box"),
    (lambda pane: setattr(pane, "mode", "1"), "scrolled"),
    (lambda pane: pane.fail.add("look"), "no_terminal"),
], ids=["typed-box-checked", "typed-words", "another-label", "another-header", "no-pointer", "a-forms-row",
        "cut-foot", "cut-top",
        "one-choice", "no-dialog", "scrolled", "no-look"])
def test_a_dialog_that_is_not_read_whole_as_the_items_own_gets_no_key(tmp_path, change, why):
    ctx, pane, item = made(tmp_path)
    change(pane)
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, why)
    assert looks(pane) == 1                                          # at the first look, and no second is waited for


def test_a_record_that_no_longer_shows_the_call_or_shows_another_question_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path / "gone")
    pane.entries.append(result("toolu_q", [MANY], {ASKS: "Beta ledger"}))   # answered at the terminal
    pane.save()
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert get_item(ctx.db, ID)["state"] == "resolved_elsewhere"
    ctx, pane, item = made(tmp_path / "unread")
    pane.path.write_bytes(pane.path.read_bytes() + b'{"type":"assistant","message":\n')
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "no_record")
    ctx, pane, item = made(tmp_path / "one")
    pane.entries = [pane.entries[0], asst(ask("toolu_q", [{**MANY, "multiSelect": False}]))]   # now takes one
    pane.save()
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "changed")


# What stops it after a key of the gateway's: never tried again by itself.

def left(ctx, pane, keys, n, why="boxes_left"):
    assert pane.keys == list(keys)
    assert why in NOT_DELIVERED_FINAL and state(ctx) == kept_as(receipt(ctx), why, n)
    assert receipt(ctx)["state"] == "undelivered"
    if why == "boxes_left":
        assert receipt(ctx)["text"] == f"Not delivered: stopped with {n} checked; finish or clear it at the terminal"


def test_a_box_that_is_not_seen_to_turn_stops_the_answer_with_what_is_checked(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "3"                             # the second digit is lost
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3"], 1)
    assert [(one["status"], one.get("reason"), one.get("digits")) for one in records(ctx)] == [
        ("calling", None, None), ("not_sent", "boxes_left", 2)]


def test_another_box_that_turns_with_it_stops_the_answer(tmp_path):
    ctx, pane, item = made(tmp_path)

    def and_another(key):
        if key == "1":
            pane.dialog.key("2")
        return False
    pane.on_key = and_another
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1"], 2)


def test_a_screen_that_cannot_be_read_after_a_digit_says_that_a_box_may_be_checked(tmp_path):
    ctx, pane, item = made(tmp_path)

    def then_dark(key):
        pane.fail.add("look")
        return False
    pane.on_key = then_dark
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1"], None, "box_unseen")


def test_boxes_that_changed_after_the_last_digit_stop_the_answer(tmp_path):
    ctx, pane, item = made(tmp_path)
    seen = []

    def meanwhile(key):
        seen.append(key)
        return False
    pane.on_key = meanwhile
    looked = pane.look

    def look():
        if seen == ["1", "3"] and len(pane.dialog.checked[0]) == 2 and not hasattr(pane, "once"):
            pane.once = looked()                                     # the look that saw the second box turn
            pane.dialog.key("2")                                     # and then another hand checks a third
            return pane.once
        return looked()
    pane.look = look
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3"], 3)


def test_a_pointer_moved_off_the_options_after_the_last_digit_stops_the_answer(tmp_path):
    ctx, pane, item = made(tmp_path)
    looked = pane.look

    def look():
        if pane.keys == ["1", "3"] and len(pane.dialog.checked[0]) == 2 and not hasattr(pane, "once"):
            pane.once = looked()                                     # the look that saw the second box turn
            pane.dialog.pointer = choicepanes.CHAT_ROW               # and then another hand moves the pointer
            return pane.once
        return looked()
    pane.look = look
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3"], 2)                                   # no arrow is sent from a row it was not left on


def test_an_arrow_that_is_not_seen_to_land_stops_the_answer(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Down" and pane.keys.count("Down") == 2   # the second Down is lost
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3", "Down", "Down"], 2)


def test_a_call_answered_at_the_terminal_before_enter_is_gone_and_one_unread_stops_the_answer(tmp_path):
    ctx, pane, item = made(tmp_path / "gone")

    def answered_meanwhile(key):
        if key == "Down" and pane.keys.count("Down") == 4:
            pane.entries.append(result("toolu_q", [MANY], {ASKS: "Beta ledger"}))
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == ["1", "3", "Down", "Down", "Down", "Down"]   # and no Enter
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    ctx, pane, item = made(tmp_path / "unread")

    def unread_meanwhile(key):
        if key == "Down" and pane.keys.count("Down") == 4:
            pane.path.write_bytes(pane.path.read_bytes() + b'{"type":"assistant","message":\n')
        return False
    pane.on_key = unread_meanwhile
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3", "Down", "Down", "Down", "Down"], 2)


def test_an_enter_on_submit_that_opens_no_review_leaves_the_boxes_and_sends_no_second_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"                         # the Enter is lost: the dialog stands as it was
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3", "Down", "Down", "Down", "Down", "Enter"], 2)


def test_a_review_that_shows_other_answers_than_he_chose_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def another(key):
        if key == "Enter":
            pane.dialog.checked[0].append(2)                         # the review will say three
        return False
    pane.on_key = another
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3", "Down", "Down", "Down", "Down", "Enter"], 2)


def test_a_review_whose_pointer_is_on_cancel_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def on_cancel(key):
        if key == "Enter" and pane.dialog.review is None:
            pane.dialog.key("Enter")
            pane.dialog.review = 2
            return True
        return False
    pane.on_key = on_cancel
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3", "Down", "Down", "Down", "Down", "Enter"], 2)


def test_an_enter_whose_effect_cannot_be_seen_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path)

    def then_dark(key):
        if key == "Enter":
            pane.fail.add("look")
        return False
    pane.on_key = then_dark
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == ["1", "3", "Down", "Down", "Down", "Down", "Enter"]
    assert receipt(ctx)["state"] == "uncertain" and state(ctx)[::2] == ("uncertain", "uncertain")


@pytest.mark.parametrize("written", [
    lambda answers: [result("toolu_q", [MANY], {ASKS: "Gamma index, Alpha notes"})],          # another order
    lambda answers: [result("toolu_q", [MANY], {ASKS: "Alpha notes"})],
    lambda answers: [result("toolu_q", [MANY], {ASKS: "Alpha notes, Gamma index", "Another?": "Yes"})],
    lambda answers: [result("toolu_q", [MANY], answers, error=True)],
    lambda answers: [result("toolu_q", [MANY], None)],
    lambda answers: [result("toolu_x", [MANY], answers)],                                     # another call's
    lambda answers: [asst(text("Stopped."), "msg_e", stop="end_turn")],
], ids=["another-order", "one-label", "another-question-too", "an-error", "dismissed", "another-call", "no-result"])
def test_only_the_records_result_with_exactly_the_labels_chosen_confirms_the_submit(tmp_path, written):
    ctx, pane, item = made(tmp_path)
    pane.written = written
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == ["1", "3", *SUBMIT] and receipt(ctx)["state"] == "uncertain"


def test_every_stop_of_the_executor_has_its_line_and_never_falls_to_a_key_error():
    source = Path(nativechecks.__file__).read_text()
    whys = set(re.findall(r'(?:_Stop\(_NOT_SENT, |return None, |else )"([a-z_]+)"', source)) \
        | set(re.findall(r'"([a-z_]+)" if ', source))
    assert {"boxes_checked", "boxes_left", "box_unseen", "typed_into", "other_box", "changed", "no_record"} <= whys
    for why in whys:
        assert why in NATIVE_NOT_SENT and why in NOT_DELIVERED, why
    assert "{n}" in NATIVE_NOT_SENT["boxes_left"] and NATIVE_NOT_SENT["boxes_left"].format(n=2)
    # and no word of a label is in a line: each is the vocabulary's own
    question = Question(ASKS, "Fixtures", tuple((one["label"], one["description"]) for one in MANY["options"]), True)
    assert isinstance(Asked("toolu_q", None, (question,)), Asked)


# A form's step that takes several options (C8.18).

FORM = (MANY, ONE)
NEXT = ["Down", "Down", "Down", "Down", "Enter"]                   # to `Next` from row 1, and on


def shape(ctx):
    item = get_item(ctx.db, ID)
    return item["state"], stands(item["form"]), item["select"], item["ask"]


def test_a_forms_step_of_boxes_is_checked_and_passed_and_the_review_submits_the_labels_joined(tmp_path):
    ctx, pane, item = made(tmp_path, questions=FORM)
    assert shape(ctx) == ("open", {"step": 1, "steps": 3, "review": False}, "many", ASKS)
    assert item["escapes"]["reply"]["enabled"] is False              # no typed answer at a step of boxes
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == ["1", "3", *NEXT] and pane.dialog.tab == 1 and pane.open
    assert receipt(ctx) == {**receipt(ctx), "state": "sent", "code": "chosen", "text": "\u2713 Chosen 1 of 2"}
    assert read_forms(ctx.db)[ID] == Progress(2, ("Alpha notes, Gamma index", None))
    assert shape(ctx) == ("open", {"step": 2, "steps": 3, "review": False}, "one", ONE["question"])
    assert f"1. {ASKS} **Alpha notes, Gamma index**" in get_item(ctx.db, ID)["context"]
    pane.keys.clear()
    assert tap(ctx, "1") == 202                                      # the second question takes one, as ever;
    assert pane.keys == ["Down", "Up", "Enter"] * 2 and not pane.open   # and the gateway submits the review itself
    assert read_forms(ctx.db)[ID] == Progress(3, ("Alpha notes, Gamma index", "Plain"))
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKS: "Alpha notes, Gamma index", ONE["question"]: "Plain"}
    assert receipt(ctx)["code"] == "chosen" and get_item(ctx.db, ID)["state"] == "answered"
    assert [(one["status"], one.get("step")) for one in records(ctx)] == [
        ("calling", None), ("chosen", 1), ("calling", None), ("chosen", 2), ("calling", None), ("answered", 3)]


def test_a_step_of_boxes_takes_choices_alone_and_a_step_of_one_takes_none(tmp_path):
    ctx, pane, item = made(tmp_path, questions=FORM)
    assert refused(ctx, item, "1")[:2] == (422, "page_outdated") and pane.keys == []
    assert check(ctx, item, "2")[0] == 202 and pane.dialog.tab == 1
    pane.keys.clear()
    assert refused(ctx, get_item(ctx.db, ID), None, choices=["1"])[:2] == (400, "malformed") and pane.keys == []


def test_a_step_of_boxes_stops_as_a_question_of_boxes_does(tmp_path):
    ctx, pane, item = made(tmp_path / "checked", questions=FORM)
    pane.dialog.key("2")                                             # someone is answering at the terminal
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "boxes_checked")
    assert looks(pane) == 1
    ctx, pane, item = made(tmp_path / "lost", questions=FORM)
    pane.on_key = lambda key: key == "3"
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3"], 1)
    ctx, pane, item = made(tmp_path / "arrow", questions=FORM)
    pane.on_key = lambda key: key == "Down" and pane.keys.count("Down") == 3
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3", "Down", "Down", "Down"], 2)
    ctx, pane, item = made(tmp_path / "dark", questions=FORM)

    def then_dark(key):
        pane.fail.add("look")
        return False
    pane.on_key = then_dark
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1"], None, "box_unseen")
    ctx, pane, item = made(tmp_path / "gone", questions=FORM)

    def answered_meanwhile(key):
        if key == "Down" and pane.keys.count("Down") == 4:
            pane.entries.append(result("toolu_q", list(FORM), {ASKS: "Beta ledger", ONE["question"]: "Plain"}))
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == ["1", "3", "Down", "Down", "Down", "Down"]
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")


def test_an_enter_on_next_that_shows_no_next_step_is_uncertain(tmp_path):
    ctx, pane, item = made(tmp_path, questions=FORM)
    pane.on_key = lambda key: key == "Enter"
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == ["1", "3", *NEXT] and receipt(ctx)["state"] == "uncertain"


def test_boxes_checked_at_the_terminal_in_another_order_are_read_from_the_review_as_it_shows_them(tmp_path):
    ctx, pane, item = made(tmp_path, questions=FORM)
    for key in ("3", "1", "Down", "Down", "Down", "Down", "Enter", "Enter"):   # at the terminal: 3, then 1; Plain
        pane.dialog.key(key)
    assert pane.dialog.review == 1
    assert check(ctx, item, "2")[0] == 202                           # the dialog stands elsewhere: nothing is sent
    assert pane.keys == [] and receipt(ctx)["code"] == "not_sent"
    assert receipt(ctx)["text"] == NATIVE_NOT_SENT["other_step"]
    assert shape(ctx) == ("open", {"step": 3, "steps": 3, "review": True}, "one", REVIEW_ASK)
    assert read_forms(ctx.db)[ID] == Progress(3, ("Gamma index, Alpha notes", "Plain"))
    assert answer(ctx, get_item(ctx.db, ID), "1")[0] == 202
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKS: "Gamma index, Alpha notes", ONE["question"]: "Plain"}
    assert receipt(ctx)["state"] == "recorded"


# The first tick after a deploy: a store that the build before this one wrote holds its items without `select`.

@pytest.mark.parametrize("questions,select", [((MANY,), "many"), (({**MANY, "multiSelect": False},), "one")])
def test_an_item_stored_before_select_gains_it_at_the_next_tick_once_and_shows_nothing_new(tmp_path, questions,
                                                                                           select):
    ctx, pane, item = made(tmp_path, questions=questions)
    ctx.db.execute("UPDATE items SET data = json_remove(data, '$.select')")
    stored = get_item(ctx.db, ID)
    assert stored.get("select") is None and stored["rev"] == item["rev"]
    events = ctx.db.execute("SELECT COUNT(*) FROM events").fetchone()[0]
    run(ctx.engine.tick())
    after = get_item(ctx.db, ID)
    # one event of the item, unchanged in all that the page draws: its digest, its state, its place
    assert (after["select"], after["rev"], after["display_digest"]) == (select, item["rev"] + 1, item["display_digest"])
    assert (after["state"], after["stream"], after["since"], after["seq"] > item["seq"]) == (
        "open", item["stream"], item["since"], True)
    assert ctx.db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == events + 1
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID)["rev"] == after["rev"]               # and no second one


# The gateway's own submit of a form's review, and a new call of the same session that opens at once (seen once
# on the fixture fleet, 2026-12-09: the review's item back as `uncertain` beside a new call's).

def late_record(monkeypatch, pane, then):
    """The record holds no result at the first read after the review's submit, as a session that has not written
    its line yet; `then()` are the entries that it holds from then on."""
    pane.written, real, late = (lambda answers: []), native.read_now, []

    async def read(*args):
        got = await real(*args)
        if pane.dialog.done == "submitted" and not late:
            late.append(got[0].state)
            pane.entries = then()
            pane.save()
        return got
    monkeypatch.setattr(native, "read_now", read)
    return late


def test_a_new_call_that_the_session_opens_right_after_the_forms_submit_leaves_the_submit_recorded(
        tmp_path, monkeypatch):
    # As a real record has it: Claude Code only ever adds lines, so the result of the form's call stands in the
    # record's tail whatever follows it, and the call's own id finds it.
    ctx, pane, item = made(tmp_path, questions=FORM)
    answers = {ASKS: "Alpha notes, Gamma index", ONE["question"]: "Plain"}
    late = late_record(monkeypatch, pane, lambda: [*pane.entries, result("toolu_q", list(FORM), answers), prompt(),
                                                   asst(ask("toolu_next", [MANY]))])
    assert check(ctx, item, "1", "3")[0] == 202 and tap(ctx, "1") == 202
    assert late == ["pending"] and not pane.open                     # the first read saw no result yet
    done = get_item(ctx.db, ID)
    assert (done["state"], done["answer"]["receipt"]["state"]) == ("answered", "recorded")
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries), whole=True), ctx.clock.now())}
    run(ctx.engine.tick())
    new = get_item(ctx.db, native_id(SID, "toolu_next"))
    assert (new["state"], new["select"], new["ask"]) == ("open", "many", ASKS)
    assert get_item(ctx.db, ID)["state"] == "answered"


def test_a_record_that_is_written_anew_within_the_submits_wait_leaves_it_uncertain_as_only_the_fixture_can(
        tmp_path, monkeypatch):
    # `dev-fleet own-call --end` removes the session's transcript, and the next `own-call` writes a new one with
    # the new call alone: where that falls between the gateway's Enter on the review and its next read of the
    # record, no line of the old call is left to confirm it, and its item ends `uncertain`, which stays for him
    # to check (C1.4) whatever the session does after. A real session's record is never taken away.
    ctx, pane, item = made(tmp_path, questions=FORM)
    late = late_record(monkeypatch, pane, lambda: [prompt(), asst(ask("toolu_next", [MANY]))])
    assert check(ctx, item, "1", "3")[0] == 202 and tap(ctx, "1") == 202
    assert late == ["pending"]
    old = get_item(ctx.db, ID)
    assert (old["state"], old["ask"], old["answer"]["receipt"]["state"]) == ("uncertain", REVIEW_ASK, "uncertain")
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries), whole=True), ctx.clock.now())}
    run(ctx.engine.tick())
    assert get_item(ctx.db, native_id(SID, "toolu_next"))["state"] == "open"
    assert get_item(ctx.db, ID)["state"] == "uncertain"              # the row that says `Submit these answers?`
    ctx.pinative.now, ctx.sources.sessions = {}, {}                  # and the session ended
    ctx.clock.advance(120)
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID)["state"] == "uncertain"


def test_a_form_whose_last_question_takes_several_is_answered_too(tmp_path):
    # Its row says `Submit` where a step that another follows says `Next` (a capture of 2026-12-09), and Enter
    # there opens the review as `Next` does.
    ctx, pane, item = made(tmp_path, questions=(ONE, MANY))
    assert shape(ctx)[2:] == ("one", ONE["question"])
    assert answer(ctx, item, "2")[0] == 202 and shape(ctx)[1:3] == ({"step": 2, "steps": 3, "review": False}, "many")
    assert sum(line == "     Submit" for line in pane.dialog.lines()) == 1
    pane.keys.clear()
    assert through(ctx, "2", "3") == 202
    assert pane.keys == ["2", "3", *NEXT, "Down", "Up", "Enter"] and not pane.open   # and the review, by itself
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ONE["question"]: "Striped",
                                                            ASKS: "Beta ledger, Gamma index"}


def test_a_form_of_two_steps_of_boxes_is_answered_each_by_its_own_tab(tmp_path):
    other = {**MANY, "question": "And which of them shall the archive keep, of the same three made-up fixtures?",
             "header": "Archive"}
    ctx, pane, item = made(tmp_path, questions=(MANY, other))
    assert check(ctx, item, "1")[0] == 202 and pane.dialog.tab == 1
    assert shape(ctx)[1:] == ({"step": 2, "steps": 3, "review": False}, "many", other["question"])
    assert through(ctx, "2", "3") == 202
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKS: "Alpha notes",
                                                            other["question"]: "Beta ledger, Gamma index"}


def test_a_step_of_boxes_that_is_not_read_whole_as_the_steps_own_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path / "typed", questions=FORM)
    pane.drawn = drawn_with(pane, "[ ] Type something", "[ ] words of his own")
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "typed_into")
    assert looks(pane) == 1                                          # at the first look, as each of these is
    ctx, pane, item = made(tmp_path / "label", questions=FORM)
    pane.drawn = drawn_with(pane, "[ ] Beta ledger", "[ ] Beta ledgers")
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "other_box")
    ctx, pane, item = made(tmp_path / "plain", questions=FORM)     # its tab drawn as a dialog of one choice
    pane.drawn = choicepanes.Dialog([{**MANY, "multiSelect": False}, ONE], 200).lines()
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "other_box")
    ctx, pane, item = made(tmp_path / "second", questions=FORM)    # the second look, before the first key
    before_look(pane, 2, lambda: pane.dialog.key("Down"))
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "dialog_moved")
    ctx, pane, item = made(tmp_path / "low", questions=FORM)       # the pointer under the options: brought up
    pane.dialog.pointer = 4
    assert check(ctx, item, "1", "3")[0] == 202
    assert pane.keys == ["Up", "1", "3", "Down", "Down", "Enter"] and pane.dialog.tab == 1
    ctx, pane, item = made(tmp_path / "row", questions=FORM)       # a step that another follows says `Next`
    pane.drawn = drawn_with(pane, "     Next", "     Submit")
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "other_box")
    assert looks(pane) == 1
    ctx, pane, item = made(tmp_path / "up", questions=FORM)        # an Up that is lost: no digit, and no row named
    pane.dialog.pointer = choicepanes.CHAT_ROW
    pane.on_key = lambda key: True
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "arrow_stuck", ["Up"])
    ctx, pane, item = made(tmp_path / "one", questions=FORM)
    pane.entries = [pane.entries[0], asst(ask("toolu_q", [{**MANY, "multiSelect": False}, ONE]))]   # now takes one
    pane.save()
    assert check(ctx, item, "1", "3")[0] == 202
    stopped(ctx, pane, "changed")


def test_a_look_that_fails_after_the_last_box_turned_says_that_a_box_may_be_checked(tmp_path):
    ctx, pane, item = made(tmp_path)
    looked, seen = pane.look, []

    def look():
        seen.append(len(pane.dialog.checked[0]))
        if seen.count(2) == 1:                                       # the look that shows the second box turned:
            pane.fail.add("look")                                    # the next one, at the set whole, fails
        return looked()
    pane.look = look
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3"], None, "box_unseen")


def test_a_box_that_changes_while_the_pointer_is_walked_stops_the_answer(tmp_path):
    ctx, pane, item = made(tmp_path)

    def another_hand(key):
        if key == "Down" and pane.keys.count("Down") == 2:
            pane.dialog.key("2")
        return False
    pane.on_key = another_hand
    assert check(ctx, item, "1", "3")[0] == 202
    left(ctx, pane, ["1", "3", "Down", "Down"], 3)


def test_the_same_answer_sent_again_is_replayed_and_another_under_its_id_is_refused(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert check(ctx, item, "1", "3", hold_ms=3000, settle=False)[0] == 202
    first = ctx.answer_id
    body = {"answer_id": first, "choice": None, "condition": None, "display_digest": item["display_digest"],
            "given_at": "2026-11-07T22:20:05.123Z", "hold_ms": 3000, "outbox": False, "path": "screen"}

    async def post(**more):
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, "POST", f"/v1/items/{ID}/answer", body=json.dumps({**body, **more}).encode(),
                               keyid=ctx.device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return got.status, await got.json()
    status, again = run(post(choices=["1", "3"]))
    assert status == 202 and again["replayed"] is True
    status, other = run(post(choices=["1", "2"]))
    assert status == REFUSALS["idempotency_mismatch"][0] and other["error"]["code"] == "idempotency_mismatch"
    assert pane.keys == []


@pytest.mark.parametrize("answer_,select", [
    ({"choice": None, "choices": ["3", "1"]}, "many"), ({"choice": None, "choices": ["1", "1"]}, "many"),
    ({"choice": None, "choices": []}, "many"), ({"choice": None, "choices": ["1", "4"]}, "many"),
    ({"choice": "1", "choices": None}, "many"), ({"choice": None, "choices": ["1", "2"]}, "one"),
], ids=["descending", "twice", "none", "no-option", "one-for-many", "many-for-one"])
def test_the_executor_itself_takes_only_the_keys_of_enabled_options_ascending_for_an_item_of_boxes(tmp_path,
                                                                                                answer_, select):
    ctx, pane, item = made(tmp_path)
    session = ctx.catalog.session(SID)
    with pytest.raises(native._Stop) as stop:
        native._terminal(ctx, {**item, "select": select}, session, {"answer_id": "a", **answer_})
    assert (stop.value.outcome, stop.value.why) == ("not_sent", "at_terminal")
    native._terminal(ctx, item, session, {"answer_id": "a", "choice": None, "choices": ["1", "3"]})   # and takes these


def test_a_form_read_from_a_screen_with_a_question_of_boxes_stays_the_terminals():
    session = dataclasses.replace(BASE, id=SID, tool="claude", tmux_session=NAME)
    questions = claudenative.judge(lines(asst(ask("toolu_q", [ONE, MANY]))), whole=True).asked.questions
    assert answerable(session, Asked("toolu_q", None, questions)) is None
    assert answerable(session, Asked("toolu_r#1", None, questions, screen=True)) == SEVERAL_QUESTIONS
    assert answerable(session, Asked("toolu_r#1", None, questions[1:], screen=True)) == SEVERAL_CHOICES


def test_a_pi_sessions_question_that_takes_several_says_many_and_stays_the_terminals():
    from tests.test_piasks import ASKED as PI_ASKED
    from tests.test_piasks import PI
    item = shape_pi_ask(PI, dataclasses.replace(PI_ASKED, multiple=True), positron_hosts=(), first_seen=CTX_NOW)
    assert (item["select"], item["marks"]["needs_pane"]) == ("many", SEVERAL_CHOICES)
    assert shape_pi_ask(PI, PI_ASKED, positron_hosts=(), first_seen=CTX_NOW)["select"] is None   # the store's to say


def test_the_store_says_one_for_every_other_item_with_options_and_nothing_for_an_item_with_none(tmp_path):
    ctx, pane, item = made(tmp_path / "one", questions=({**MANY, "multiSelect": False},))
    assert item["select"] == "one"
    bare = put_item(ctx.db, {**blank_item("page:" + "0" * 32, "notice", "pipe"), "since": ts(CTX_NOW)}, CTX_NOW,
                    ctx.tag_key)
    assert bare["options"] == [] and bare["select"] is None
    many = get_item(made(tmp_path / "many")[0].db, ID)
    assert many["select"] == "many" and withhold(many)["select"] == "many" and withhold(many)["options"] is None
    assert snapshot({**many, "positron": True})["select"] == "many"  # as an event carries a Positron item
