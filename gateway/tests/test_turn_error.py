"""A turn that ended in an error (the contracts' C8.17, C2.2, C11.4; CC-212). A session whose turn ends in an
error says nothing, so no reply was ever matched to a send into it: John's message read `Sent; no reply matched
yet` for its hour, and `Held: no reply yet; check the session` after it, whatever had happened. Six remote Pi
sessions once ended every turn so, their provider answering 401, and the Inbox said only that.

Where the gateway reads the session's own record it now knows such a turn: its last message of the assistant's
after John's prompt is an error's, a Pi message whose `stopReason` is `error` or a line that Claude Code flags
`isApiErrorMessage`. The send's row then ends `held`, and John's message reads `Sent; the session's turn ended in
an error`, with the error's HTTP status after it where the record gives one in a field known to hold one, and
nothing else of the error. What the turn said before it failed joins the chat as the session's message, and the
line is the error's all the same (the coordinator's ruling on audit 55's M2). A Positron session's line never says
a status, and nothing of its error is kept, logged or sent, whenever it was read (audit 55's M1, M3 and M4). The
notice of a usage limit is the one flagged line of Claude Code's that is no error's here: its words say when the
session can go on, and stay the turn's reply.

The entries are made by hand in the forms that the readers' own tests make them in (`tests/test_pinative.py`,
`tests/test_claudenative.py`, `tests/test_limit_witness.py`); none is from a real record."""
import dataclasses
import json
import logging

import pytest

from types import SimpleNamespace

from agent_inbox.api import reads
from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import Reply, match_replies, reply_of, send, send_message, turn_of
from agent_inbox.readers import forward
from agent_inbox.readers.catalog import HostState
from agent_inbox.model import blank_message, withhold_message
from agent_inbox.notify.notifier import Notifier
from agent_inbox.readers.claudenative import LIMIT_ERROR
from agent_inbox.receipts import HA_DEVICE, new_receipt
from agent_inbox.store import events_after, get_item, put_item, put_message, txn
from agent_inbox.vocab import DELIVERY, line as vocab_line, without_status
from tests.helpers import enrol, events, run
from tests.test_claudenative import asst, prompt, text as said_block
from tests.test_conductor_route import MID, NOW, answering, answers_row, johns_message, messages, rows
from tests.test_conductor_route import sent_message as sent_by_the_copy
from tests.test_native_answer import Catalog
from tests.test_own_way import pi_ctx, tool_result, tool_use
from tests.test_piasks import SID as PI_SID
from tests.test_pinative import entry
from tests.test_reply_forward import asked, ran, said, sending, state_of

CHAT = f"chat:{PI_SID}"
PLAIN = "Sent; the session's turn ended in an error"
WITH_401 = "Sent; the session's turn ended in an error (HTTP 401)"
WAITING = "Sent; no reply matched yet"
# What a provider said of a failure, made up: no line, row, log or event may hold any of it.
WORDS = "zq-provider-words"
BODY = json.dumps({"type": "error", "error": {"type": "authentication_error", "message": WORDS}})
ABSENT = object()


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    async def at_once(seconds):
        return None
    monkeypatch.setattr(conductor.asyncio, "sleep", at_once)
    for kept in (conductor._POLL_FAILED, conductor._LATE_POLLED, conductor._OWN_POLLED):
        kept.clear()


def failed(message=f"401 {BODY}", *, words=None):
    """A Pi message whose request ended in an error: `stopReason` `error`, no content unless it had said `words`
    before it failed, and its `errorMessage` `message`, left out where that is ABSENT."""
    body = {"role": "assistant", "content": [] if words is None else [{"type": "text", "text": words}],
            "api": "anthropic-messages", "provider": "p", "model": "m", "stopReason": "error"}
    if message is not ABSENT:
        body["errorMessage"] = message
    return entry(body)


def api_error(status=401, *, said_as=f"API Error: 401 {WORDS}", mid="5d9f6c1e-synthetic", stop="stop_sequence",
              flagged=True, **more):
    """The line that Claude Code writes when a request of the turn failed for good, in the form of the limit's
    notice (`tests/test_limit_witness.py`): the program's own message, of the model `<synthetic>`, flagged
    `isApiErrorMessage`, with the failure's status in `apiErrorStatus`, left out where `status` is ABSENT."""
    made = asst(said_block(said_as), mid, stop=stop)
    made["message"]["model"] = "<synthetic>"
    made.update({"isApiErrorMessage": flagged, "error": "authentication_failed", "apiError": "x",
                 "apiErrorType": "authentication_error", "requestId": "req_1", **more})
    if status is not ABSENT:
        made["apiErrorStatus"] = status
    return made


def turn(tool, *entries, plain=False):
    """The turn that answers `Status?` in a record that holds `entries` after that prompt."""
    first = asked() if tool == "pi" else prompt("Status?")
    return turn_of([json.dumps(one) for one in (first, *entries)], tool, "Status?", None, plain)


# The record: which turns ended in an error.

def test_a_pi_turn_whose_last_message_stopped_in_an_error_and_said_nothing_has_erred():
    for message, status in ((f"401 {BODY}", 401), (ABSENT, None), ("fetch failed", None)):
        read = turn("pi", failed(message))
        assert (read.found(), read.erred(), read.status, read.errors) == ((None, True), True, status, 1), message
    assert reply_of([json.dumps(asked()), json.dumps(failed())], "pi", "Status?", None) == (None, True)
    # no prompt of John's words, no turn: an error that stands before it, or under another prompt, is none of his
    assert turn_of([json.dumps(failed()), json.dumps(asked("Other?")), json.dumps(failed())], "pi", "Status?",
                   None).erred() is False
    # a message that was cut short by his own Escape is no error's
    stopped = entry({"role": "assistant", "content": [], "stopReason": "aborted", "errorMessage": "401 x"})
    assert (turn("pi", stopped).erred(), turn("pi", stopped).status) == (False, None)


def test_a_claude_line_flagged_as_an_api_error_ends_the_turn_in_an_error_and_its_words_are_no_reply():
    read = turn("claude", api_error())
    assert (read.found(), read.erred(), read.status) == ((None, True), True, 401)
    assert reply_of([json.dumps(prompt("Status?")), json.dumps(api_error())], "claude", "Status?", None) == (None, True)
    # the flag alone says so: the same line without it is a message like any other, and its words the reply
    for unflagged in (api_error(flagged=False), api_error(flagged="true"), api_error(flagged=1)):
        read = turn("claude", unflagged)
        assert (read.found(), read.erred(), read.status) == ((f"API Error: 401 {WORDS}", True), False, None)
    # a helper's error is none of the turn's
    assert turn("claude", api_error(isSidechain=True)).found() == (None, False)
    # and a Pi record's line is not read for Claude Code's flag, nor a Claude line for Pi's word
    assert turn("pi", {**said("All quiet."), "isApiErrorMessage": True}).erred() is False
    stopped = asst(said_block("All quiet."), "msg_1", stop="end_turn")
    stopped["message"]["stopReason"] = "error"
    assert turn("claude", stopped).erred() is False


# The notice of a usage limit (the coordinator's ruling of 2026-12-18): the flagged line whose `error` is the
# limit's, as C8.24's reader knows it (`readers.claudenative._limit_of`). Its words are made up in the notice's form.
LIMIT_SAID = "You've hit your limit, which resets at 6pm (America/Los_Angeles)"


def limit_notice(status=429, *, error=LIMIT_ERROR, said_as=LIMIT_SAID, **more):
    return api_error(status, said_as=said_as, error=error, apiErrorType="rate_limit_error", **more)


def test_the_notice_of_a_usage_limit_is_no_error_and_its_words_are_the_reply_as_before():
    assert LIMIT_ERROR == "rate_limit"
    read = turn("claude", limit_notice())
    assert (read.found(), read.erred(), read.status, read.errors) == ((LIMIT_SAID, True), False, None, 0)
    assert reply_of([json.dumps(prompt("Status?")), json.dumps(limit_notice())], "claude", "Status?", None) == (
        LIMIT_SAID, True)
    assert read.kept() == {"asked": True, "said": LIMIT_SAID, "over": True, "last": "5d9f6c1e-synthetic", "done": False}
    # It is the last message that says anything, as any message is: after words of the turn's, and after an error
    work = [asst(said_block("I will look."), "msg_2", stop="tool_use"), tool_use(), tool_result()]
    assert (turn("claude", *work, limit_notice()).found(), turn("claude", *work, limit_notice()).erred()) == (
        (LIMIT_SAID, True), False)
    after = turn("claude", api_error(), limit_notice())
    assert (after.found(), after.erred(), after.status, after.errors) == ((LIMIT_SAID, True), False, None, 1)


@pytest.mark.parametrize("status", [429, 529, 200, "429", None, ABSENT])
def test_the_limits_notice_is_known_by_its_error_field_whatever_its_status(status):
    read = turn("claude", limit_notice(status))
    assert (read.found(), read.erred(), read.status) == ((LIMIT_SAID, True), False, None)


@pytest.mark.parametrize("error", ["authentication_failed", "server_error", "overloaded", "unknown", "rate_limited",
                                   "RATE_LIMIT", " rate_limit", "", None, ["rate_limit"], {"type": "rate_limit"}, True])
def test_a_flagged_line_of_another_error_is_an_errors_though_its_status_and_its_words_are_the_limits(error):
    read = turn("claude", limit_notice(error=error))                # 429, and the notice's own words
    assert (read.found(), read.erred(), read.status) == ((None, True), True, 429)
    absent = limit_notice()
    del absent["error"]
    assert turn("claude", absent).erred() is True


def test_a_line_that_is_not_flagged_and_a_pi_message_are_not_read_for_the_limits_field():
    unflagged = turn("claude", limit_notice(flagged=False))         # a message like any other, as it ever was
    assert (unflagged.found(), unflagged.erred()) == ((LIMIT_SAID, True), False)
    pi = {**failed(f"429 {BODY}"), "error": LIMIT_ERROR}
    pi["message"]["error"] = LIMIT_ERROR
    assert (turn("pi", pi).erred(), turn("pi", pi).status) == (True, 429)


@pytest.mark.parametrize("message, status", [
    ("401 Unauthorized", 401), ("401", 401), (f"529 {BODY}", 529), ("400 \n two lines", 400), ("599 x", 599),
    # the status is the words' first three characters and nothing else of them
    (f"Request failed with status 503 after 3 tries: {BODY}", None), ("error 429", None), (" 401 x", None),
    ("4011 x", None), ("401: x", None), ("401\tx", None), ("401\nx", None), ("HTTP 401", None), ("", None),
    # and a failure's: no other number that words may begin with
    ("200 OK", None), ("399 x", None), ("600 x", None), ("128 tokens over the limit", None),
    # an `errorMessage` that is no text gives none, and the message is an error's all the same
    (401, None), (401.0, None), (True, None), (None, None), (["401 x"], None), ({"status": 401}, None)])
def test_a_pi_errors_status_is_the_three_digits_that_its_error_message_begins_with(message, status):
    read = turn("pi", failed(message))
    assert (read.erred(), read.status) == (True, status)


@pytest.mark.parametrize("given, status", [
    (401, 401), (400, 400), (529, 529), (599, 599),
    ("401", None), (401.0, None), (True, None), (None, None), ([401], None), (ABSENT, None),
    (399, None), (600, None), (200, None), (4010, None), (-401, None)])
def test_a_claude_errors_status_is_its_lines_own_field_and_never_its_words(given, status):
    read = turn("claude", api_error(given, said_as="API Error: 503 Service Unavailable", error="server_error 502"))
    assert (read.erred(), read.status) == (True, status)


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_a_request_made_again_and_answered_is_the_reply_and_the_error_is_forgotten(tool):
    error = failed() if tool == "pi" else api_error()
    answer = said("All quiet.") if tool == "pi" else asst(said_block("All quiet."), "msg_3", stop="end_turn")
    read = turn(tool, error, answer)
    assert (read.found(), read.erred(), read.status, read.errors) == (("All quiet.", True), False, None, 1)
    twice = turn(tool, error, error, answer)                          # however many times it failed first
    assert (twice.found(), twice.erred(), twice.errors) == (("All quiet.", True), False, 2)


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_an_error_that_a_call_of_a_tool_follows_is_not_the_turns_end(tool):
    if tool == "pi":
        error, call = failed(), entry({"role": "assistant", "stopReason": "toolUse", "content": [
            {"type": "toolCall", "id": "c1", "name": "read", "arguments": {}}]})
        result = ran(10)
    else:
        error, call, result = api_error(), tool_use(), tool_result()
    assert turn(tool, error).erred() is True
    read = turn(tool, error, call)
    assert (read.found(), read.erred(), read.status) == ((None, False), False, None)   # the turn goes on
    assert (turn(tool, error, call, result).found(), turn(tool, error, call, result).erred()) == ((None, False), False)
    again = turn(tool, error, call, result, error)                    # and may end in an error after all
    assert (again.found(), again.erred(), again.status, again.errors) == ((None, True), True, 401, 2)
    # a tool's result is no error's end either, whatever stood before it
    assert turn(tool, error, result).erred() is False


def working(tool):
    """A turn's messages that say `I will look.` and call a tool, with its result."""
    if tool == "pi":
        return [said("I will look.", "toolUse"), ran(10)]
    return [asst(said_block("I will look."), "msg_2", stop="tool_use"), tool_use(), tool_result()]


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_a_turn_that_said_something_and_then_failed_has_erred_and_keeps_what_it_said(tool):
    # The coordinator's ruling on audit 55's M2: the error is the turn's last word whatever was said before it.
    error = failed() if tool == "pi" else api_error()
    read = turn(tool, *working(tool), error)
    assert (read.found(), read.erred(), read.status, read.errors) == (("I will look.", True), True, 401, 1)
    assert WORDS not in json.dumps(read.kept()) and "API Error" not in json.dumps(read.kept())   # never the error's own
    if tool == "pi":                                                 # the words of the message that then failed, too
        cut = turn("pi", failed(words="Half of it"))
        assert (cut.found(), cut.erred(), cut.status) == (("Half of it", True), True, 401)
    # Anything later in the turn still wins: the request answered, or a call of a tool
    answer = said("All quiet.") if tool == "pi" else asst(said_block("All quiet."), "msg_3", stop="end_turn")
    answered = turn(tool, *working(tool), error, answer)
    assert (answered.found(), answered.erred(), answered.status) == (("All quiet.", True), False, None)
    gone_on = turn(tool, *working(tool), error, *working(tool)[1:] if tool == "claude" else [
        entry({"role": "assistant", "stopReason": "toolUse", "content": []})])
    assert (gone_on.found()[0], gone_on.erred()) == ("I will look.", False) and gone_on.found()[1] is False


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_the_next_prompt_ends_a_turn_whose_last_word_was_an_error(tool):
    error = failed() if tool == "pi" else api_error(stop=None)       # (a line with no word on how it stopped)
    after = [asked("Again?"), said("Now this.")] if tool == "pi" else [
        prompt("Again?"), asst(said_block("Now this."), "msg_5", stop="end_turn")]
    read = turn(tool, error, *after)
    assert (read.found(), read.erred(), read.done, read.status) == ((None, True), True, True, 401)
    if tool == "claude":
        assert turn(tool, error).found() == (None, None)             # until then the record cannot say


def test_a_line_that_is_no_json_and_an_error_message_that_is_no_text_are_passed_over():
    lines = [json.dumps(asked()), "{not json", "7", "[]", "null", '"error"', json.dumps(failed({"code": 401})),
             b"\xff\xfe", "{\"type\": \"message\", \"message\": 7}", ""]
    read = turn_of(lines, "pi", "Status?", None)
    assert (read.found(), read.erred(), read.status, read.errors) == ((None, True), True, None, 1)
    claude = [json.dumps(prompt("Status?")), "{not json", json.dumps(api_error("401")), "]"]
    read = turn_of(claude, "claude", "Status?", None)
    assert (read.found(), read.erred(), read.status) == ((None, True), True, None)


PI_ERRORS = [asked("Earlier?"), failed("500 x"), asked(), failed(ABSENT), said("", "toolUse"), ran(10),
             failed(f"401 {BODY}"), failed(f"529 {BODY}"), asked("Next?"), said("Next.")]
CLAUDE_ERRORS = [prompt("Status?"), api_error(500, mid="e1"), tool_use(), tool_result(), api_error(ABSENT, mid="e2"),
                 api_error(mid="e3"), {"type": "system", "subtype": "turn_duration"}, prompt("Next?"),
                 asst(said_block("Next."), "msg_4", stop="end_turn")]


@pytest.mark.parametrize("tool, lines", [("pi", PI_ERRORS), ("claude", CLAUDE_ERRORS)])
@pytest.mark.parametrize("plain", [False, True])
def test_a_turn_read_in_pieces_erred_as_the_turn_read_whole(tool, lines, plain):
    lines = [json.dumps(one).encode() for one in lines]
    told = lambda read: (read.found(), read.erred(), read.status, read.errors, read.done)
    for upto in range(len(lines) + 1):
        whole = turn_of(lines[:upto], tool, "Status?", None, plain)
        for cut in range(upto + 1):
            first = Reply.of(None, plain)
            first.feed(lines[:cut], tool, "Status?")
            carried = Reply.of(json.loads(json.dumps(first.kept())), plain)   # as the store keeps it between polls
            carried.feed(lines[cut:upto], tool, "Status?")
            assert told(carried) == told(whole), (upto, cut)
            assert plain is False or "status" not in first.kept()
    ended = turn_of(lines, tool, "Status?", None, plain)
    assert told(ended) == ((None, True), True, None if plain else 401 if tool == "claude" else 529, 3, True)


def test_what_is_kept_of_a_turn_with_no_error_is_what_it_was_and_a_plain_reply_takes_up_no_status():
    ordinary = turn("pi", said("All quiet."))
    assert ordinary.kept() == {"asked": True, "said": "All quiet.", "over": True, "last": None, "done": False}
    erred = turn("pi", failed())
    assert erred.kept() == {"asked": True, "said": None, "over": True, "last": None, "done": False, "error": True,
                            "errors": 1, "status": 401}
    assert turn("pi", failed(), plain=True).kept() == {key: value for key, value in erred.kept().items()
                                                        if key != "status"}
    # A status that an earlier poll kept is not taken up by a reply that reads none, nor one out of its form
    assert (Reply.of(erred.kept()).status, Reply.of(erred.kept(), True).status) == (401, None)
    assert "status" not in Reply.of(erred.kept(), True).kept()
    for bad in ("401", 4010, True, 200, None):
        assert Reply.of({**erred.kept(), "status": bad}).status is None
    assert Reply.of({**erred.kept(), "error": False}).status is None  # no error, no status of one
    for error, errors in (("yes", 1), (True, "1"), (None, None)):     # and what is not in its form is a new count
        taken = Reply.of({**erred.kept(), "error": error, "errors": errors})
        assert (taken.asked, taken.erred(), taken.errors, taken.status) == (True, False, 0, None)


# The send: its settle and its line.

def sent(tmp_path, *, tool="pi", group=None, positron_hosts=None, stored=True, regroup=None):
    """A message of John's, `Status?`, sent by the gateway's own way into a session of `tool` whose own record is
    read, the session's chat stored unless `stored` is false: `(ctx, device, record, prompt)`, `record(prompt,
    *more)` writing the record with those entries after what it held at the send. The session's group is
    `Personal` unless `group` is given, and gateway.toml names no Positron host unless `positron_hosts` does;
    with `regroup` the catalog lists the session in that group once the message is sent, the chat stored as it was."""
    ctx, session, record = pi_ctx(tmp_path, tool=tool)
    if group is not None:
        session = dataclasses.replace(session, group=group)
        ctx.catalog = Catalog(session)
    d = enrol(ctx)
    first = asked() if tool == "pi" else prompt("Status?")
    sending(ctx, record, first)
    chat = conductor.empty(conductor.made_chat(session, None, float(NOW), binding=None, positron_hosts=()), float(NOW))
    if stored:
        with txn(ctx.db):
            put_item(ctx.db, chat, float(NOW), ctx.tag_key)
    # (with no chat stored the gateway cannot tell whose it is, and his message is kept withheld, as its send keeps it)
    message = johns_message(ctx, d, chat if stored else {**chat, "positron": True}, MID, "Status?")
    with txn(ctx.db):                                                # and its row of `answers`, as its acceptance left it
        ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
                       "payload, signature, created_at) VALUES (?, ?, 'message', ?, ?, NULL, 'sending', ?, '{}', NULL, ?)",
                       (d, MID, CHAT, "0" * 64, json.dumps(new_receipt("sending", None, "Sending", float(NOW))),
                        float(NOW)))
    assert run(send_message(ctx, chat, message))["line"] == WAITING
    if positron_hosts is not None:
        ctx.cfg = dataclasses.replace(ctx.cfg, positron_hosts=positron_hosts)
    if regroup is not None:
        regrouped(ctx, regroup)
    return ctx, d, record, first


def regrouped(ctx, group="Positron/builds"):
    """The catalog's row of the session in `group` from now on; the chat that the store holds is not touched."""
    ctx.catalog.listed[PI_SID] = dataclasses.replace(ctx.catalog.session(PI_SID), group=group)


def the_row(ctx):
    (row,) = ctx.db.execute("SELECT * FROM conductor_sends").fetchall()
    return row


def polled(ctx, at, listed=None):
    """The replies matched at NOW + `at` on the context's clock, hera's listing got at NOW + `listed` where given;
    every row held for want of a reply is due."""
    ctx.clock.t = NOW + at
    if listed is not None:
        ctx.catalog.hosts = lambda: {"hera": HostState(True, 0.0, float(NOW + listed))}
    conductor._LATE_POLLED.clear()
    return run(match_replies(ctx, NOW + at))


def johns(ctx):
    (john,) = [message for message in messages(ctx, CHAT) if message["from"] == "john"]
    return john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["resend"]


def turn_errors(caplog):
    return [{key: value for key, value in one.items() if key not in ("at", "event")}
            for one in events(caplog) if one["event"] == "conductor.turn_error"]


def everything(ctx, caplog):
    """All that the gateway keeps or says: its store, table by table, and its log."""
    return "\n".join(ctx.db.iterdump()) + "\n" + caplog.text


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_a_turn_that_ended_in_an_error_settles_its_send_with_the_line_that_says_so(tmp_path, caplog, tool):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, tool=tool)
    assert get_item(ctx.db, CHAT)["positron"] is False and johns(ctx) == ("sent", WAITING, False)
    record(first, failed() if tool == "pi" else api_error())
    assert polled(ctx, 5) == 0 and rows(ctx)[0]["state"] == "sent"   # seen once: the request may be made again
    assert polled(ctx, 10) == 0 and johns(ctx) == ("sent", WAITING, False)   # the same, but no listing since
    assert polled(ctx, 15, listed=12) == 0                           # the session at rest by a listing since
    (row,) = rows(ctx)
    baseline = json.loads(row["baseline"])
    assert (row["state"], row["reply_message_id"], baseline["late"], baseline["erred"]) == ("held", None, True, True)
    assert johns(ctx) == ("held_no_reply", WITH_401, False)          # held after its send: never Send again
    receipt = json.loads(answers_row(ctx, d)["receipt"])
    assert (receipt["state"], receipt["text"]) == ("held_no_reply", WITH_401)
    assert turn_errors(caplog) == [{"send": row["send_id"], "status": 401}]
    assert get_item(ctx.db, CHAT)["chat"]["turn"] == "john"          # no send waits for its reply
    assert [m["from"] for m in messages(ctx, CHAT)] == ["john"]      # and nothing of the session's joined the chat
    assert WORDS not in everything(ctx, caplog) and "API Error" not in everything(ctx, caplog)
    assert "authentication" not in everything(ctx, caplog)
    # It is said once, however many polls find the same after it
    seq = ctx.db.execute("SELECT max(seq) FROM events").fetchone()[0]
    assert polled(ctx, 400, listed=390) == 0 and polled(ctx, 800, listed=790) == 0
    assert len(turn_errors(caplog)) == 1 and ctx.db.execute("SELECT max(seq) FROM events").fetchone()[0] == seq
    assert rows(ctx)[0]["state"] == "held" and johns(ctx) == ("held_no_reply", WITH_401, False)


@pytest.mark.parametrize("error", [failed(ABSENT), failed("fetch failed"), failed(f"upstream said 502: {BODY}"),
                                   failed({"status": 401})])
def test_an_error_whose_record_gives_no_status_reads_the_plain_line(tmp_path, caplog, error):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    record(first, error)
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0
    assert johns(ctx) == ("held_no_reply", PLAIN, False)
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": None}]
    assert "HTTP" not in everything(ctx, caplog) and WORDS not in everything(ctx, caplog)


def test_the_lines_are_the_vocabularys():
    assert DELIVERY[("held_no_reply", "turn-error")] == PLAIN == "Sent; the session's turn ended in an error"
    assert vocab_line(DELIVERY[("held_no_reply", "turn-error-status")], "UTC", status=401) == WITH_401
    assert WITH_401 == "Sent; the session's turn ended in an error (HTTP 401)"
    with pytest.raises(KeyError):
        vocab_line(DELIVERY[("held_no_reply", "turn-error-status")], "UTC", status=None)


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_while_the_session_is_listed_running_an_error_is_not_the_turns_end_and_the_answer_wins(tmp_path, caplog, tool):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, tool=tool)
    session = ctx.catalog.session(PI_SID)
    ctx.catalog.listed[PI_SID] = dataclasses.replace(session, status="running")
    error = failed() if tool == "pi" else api_error()
    record(first, error)
    for at in (5, 15, 25, 35):                                       # its provider's client waits, and tries again
        assert polled(ctx, at, listed=at - 2) == 0
    assert rows(ctx)[0]["state"] == "sent" and johns(ctx) == ("sent", WAITING, False)
    answer = said("All quiet.") if tool == "pi" else asst(said_block("All quiet."), "msg_3", stop="end_turn")
    record(first, error, answer)
    assert polled(ctx, 45, listed=43) == 1
    assert rows(ctx)[0]["state"] == "replied" and johns(ctx)[:2] == ("replied", None)
    assert [m["text"] for m in messages(ctx, CHAT) if m["from"] == "agent"] == ["All quiet."]
    assert turn_errors(caplog) == [] and "erred" not in json.loads(rows(ctx)[0]["baseline"])


@pytest.mark.parametrize("positron", [False, True])
def test_a_send_that_met_the_usage_limit_is_replied_with_the_notices_words_as_before(tmp_path, caplog, positron):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, tool="claude", **({"group": "Positron/builds"} if positron else {}))
    record(first, limit_notice())
    assert polled(ctx, 5) == 1                                       # at the first poll: the line says that it stopped
    (row,) = rows(ctx)
    assert row["state"] == "replied" and johns(ctx)[:2] == ("replied", None)
    (reply,) = [m for m in messages(ctx, CHAT) if m["from"] == "agent"]
    assert reply["text"] == LIMIT_SAID and row["reply_message_id"] == reply["message_id"]
    assert turn_errors(caplog) == [] and not {"late", "erred"} & set(json.loads(row["baseline"]))
    assert "reply" not in state_of(ctx) or "error" not in state_of(ctx)["reply"]
    assert LIMIT_SAID not in row["baseline"] and LIMIT_SAID not in caplog.text    # its words: the chat's message alone
    shown = [e["data"] for e in events_after(ctx.db, 0, 500) if e["type"] == "message" and e["data"]["from"] == "agent"]
    assert [(m["withheld"], m["text"]) for m in shown] == [(positron, None if positron else LIMIT_SAID)]


def test_the_same_refusal_under_another_error_takes_the_errors_line(tmp_path, caplog):
    # The counterpart: 429 and the notice's own words, and an `error` that is not the limit's.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, tool="claude")
    record(first, limit_notice(error="server_error"))
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0
    assert rows(ctx)[0]["state"] == "held"
    assert johns(ctx) == ("held_no_reply", "Sent; the session's turn ended in an error (HTTP 429)", False)
    assert [m["from"] for m in messages(ctx, CHAT)] == ["john"] and LIMIT_SAID not in everything(ctx, caplog)
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": 429}]


def test_another_error_after_the_first_is_seen_anew(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    record(first, failed(f"529 {BODY}"))
    assert polled(ctx, 5) == 0
    record(first, failed(f"529 {BODY}"), failed(f"529 {BODY}"))     # made again, and failed again
    assert polled(ctx, 15, listed=12) == 0 and rows(ctx)[0]["state"] == "sent"   # a listing since the first only
    assert state_of(ctx)["seen"][0] == "erred:2" and state_of(ctx)["reply"]["errors"] == 2
    assert polled(ctx, 25, listed=22) == 0 and rows(ctx)[0]["state"] == "held"
    assert johns(ctx)[1] == "Sent; the session's turn ended in an error (HTTP 529)"


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_a_reply_that_comes_after_the_error_was_said_still_wins(tmp_path, caplog, tool):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, tool=tool)
    error = failed() if tool == "pi" else api_error()
    record(first, error)
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0 and johns(ctx)[1] == WITH_401
    answer = said("All quiet.") if tool == "pi" else asst(said_block("All quiet."), "msg_3", stop="end_turn")
    record(first, error, answer)                                     # the same request, made again and answered
    assert polled(ctx, 320, listed=310) == 1
    (row,) = rows(ctx)
    assert row["state"] == "replied" and johns(ctx)[:2] == ("replied", None)
    (reply,) = [m for m in messages(ctx, CHAT) if m["from"] == "agent"]
    assert reply["text"] == "All quiet." and row["reply_message_id"] == reply["message_id"]
    assert not {"late", "erred"} & set(json.loads(row["baseline"]))
    assert polled(ctx, 700, listed=690) == 0 and len(turn_errors(caplog)) == 1


def test_the_late_polls_of_an_error_are_five_minutes_apart_as_any_held_rows(tmp_path):
    ctx, d, record, first = sent(tmp_path)
    record(first, failed())
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0 and rows(ctx)[0]["state"] == "held"
    record(first, failed(), said("All quiet."))
    assert run(match_replies(ctx, NOW + 20)) == 0                    # not read again at the next tick
    ctx.clock.advance(conductor.LATE_POLL_S)
    assert run(match_replies(ctx, NOW + 320)) == 1


def test_the_next_prompt_after_an_error_settles_the_send_at_once(tmp_path):
    ctx, d, record, first = sent(tmp_path)
    record(first, failed(), asked("Again?"), said("Now this."))
    assert polled(ctx, 5) == 0                                       # at the first poll, with no listing since
    assert rows(ctx)[0]["state"] == "held" and johns(ctx) == ("held_no_reply", WITH_401, False)
    assert [m["from"] for m in messages(ctx, CHAT)] == ["john"]      # the next turn's words are not this send's


# Words, and then an error (the coordinator's ruling on audit 55's M2): the line is the error's, and what the turn
# said before it failed joins the chat as the session's message.

def agents(ctx):
    return [m for m in messages(ctx, CHAT) if m["from"] == "agent"]


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_a_turn_that_said_something_and_then_failed_reads_the_errors_line_and_its_words_join_the_chat(
        tmp_path, caplog, tool):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, tool=tool)
    error = failed() if tool == "pi" else api_error()
    record(first, *working(tool), error)
    assert polled(ctx, 5) == 0 and rows(ctx)[0]["state"] == "sent"   # the request may be made again: not yet
    assert agents(ctx) == [] and johns(ctx) == ("sent", WAITING, False)
    assert polled(ctx, 15, listed=12) == 0                           # no reply: the row did not turn `replied`
    (row,) = rows(ctx)
    baseline = json.loads(row["baseline"])
    assert (row["state"], baseline["late"], baseline["erred"]) == ("held", True, True)
    assert johns(ctx) == ("held_no_reply", WITH_401, False)          # he is told that the turn died
    (words,) = agents(ctx)                                           # and nothing that the session said is lost
    assert (words["text"], words["format"], words["withheld"]) == ("I will look.", "markdown", False)
    assert row["reply_message_id"] == words["message_id"]
    stored = ctx.db.execute("SELECT source_key FROM messages WHERE message_id = ?", (words["message_id"],)).fetchone()
    assert stored["source_key"] == f"reply:send:{row['send_id']}"    # under the send's own key, as a reply is
    chat = get_item(ctx.db, CHAT)
    assert (chat["chat"]["turn"], chat["chat"]["last_agent_at"], chat["stream"] is not None) == (
        "john", words["at"], True)                                  # the chat as a reply leaves it
    assert json.loads(answers_row(ctx, d)["receipt"])["text"] == WITH_401
    assert turn_errors(caplog) == [{"send": row["send_id"], "status": 401}]
    assert "I will look." not in row["baseline"] and "I will look." not in caplog.text
    assert WORDS not in everything(ctx, caplog) and "API Error" not in everything(ctx, caplog)
    # The polls after it find the same, and say nothing more
    seq = ctx.db.execute("SELECT max(seq) FROM events").fetchone()[0]
    assert polled(ctx, 400, listed=390) == 0 and polled(ctx, 800, listed=790) == 0
    assert len(turn_errors(caplog)) == 1 and ctx.db.execute("SELECT max(seq) FROM events").fetchone()[0] == seq
    assert johns(ctx) == ("held_no_reply", WITH_401, False) and [m["text"] for m in agents(ctx)] == ["I will look."]


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_words_an_error_and_then_the_request_answered_is_replied_with_the_answer(tmp_path, caplog, tool):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    error = failed() if tool == "pi" else api_error()
    answer = said("All quiet.") if tool == "pi" else asst(said_block("All quiet."), "msg_3", stop="end_turn")
    # Answered before the error was taken for the turn's end: no line of an error is ever said
    ctx, d, record, first = sent(tmp_path / "soon", tool=tool)
    record(first, *working(tool), error)
    assert polled(ctx, 5) == 0
    record(first, *working(tool), error, answer)
    assert polled(ctx, 15, listed=12) == 1
    assert rows(ctx)[0]["state"] == "replied" and johns(ctx)[:2] == ("replied", None)
    assert [m["text"] for m in agents(ctx)] == ["All quiet."] and turn_errors(caplog) == []
    # Answered after it: the answer is the reply, in the place of what the turn had said before it failed
    ctx, d, record, first = sent(tmp_path / "late", tool=tool)
    record(first, *working(tool), error)
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0
    (before,) = agents(ctx)
    assert before["text"] == "I will look." and johns(ctx)[1] == WITH_401
    record(first, *working(tool), error, answer)
    assert polled(ctx, 320, listed=310) == 1
    (row,) = rows(ctx)
    (reply,) = agents(ctx)
    assert (row["state"], johns(ctx)[:2], reply["text"]) == ("replied", ("replied", None), "All quiet.")
    assert reply["message_id"] == before["message_id"] == row["reply_message_id"]
    kept = json.loads(row["baseline"])
    assert not {"late", "erred"} & set(kept) and "status" not in kept["state"]["reply"]   # the error is forgotten


def test_a_positron_turn_that_said_something_and_then_failed_reads_the_fixed_line_and_its_words_are_withheld(
        tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, group="Positron/builds")
    record(first, *working("pi"), failed(f"451 {BODY}"))
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0
    assert rows(ctx)[0]["state"] == "held" and johns(ctx) == ("held_no_reply", PLAIN, False)
    assert [m["text"] for m in agents(ctx)] == ["I will look."]      # stored whole, as each message of the chat is
    nothing_of_the_error(ctx, caplog)
    shown = [e["data"] for e in events_after(ctx.db, 0, 500) if e["type"] == "message"]
    assert shown and all(m["withheld"] and m["text"] is None for m in shown)
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": None}]


# A held row and the words (audit 55b's P1). A row held for want of a reply carries no words between its polls
# (C8.17), and an error is taken for the turn's end only at a poll after the one that read it: so the words that a
# poll reads with an error are carried, by a held row too, until the error is said, and join the chat then.

HELD_WORK = [said("", "toolUse"), ran(10)]


def held_at_its_hour(tmp_path):
    """A send held for want of a reply in its hour, its turn still at work and nothing said."""
    ctx, d, record, first = sent(tmp_path)
    record(first, *HELD_WORK)
    assert polled(ctx, 5) == 0 and polled(ctx, conductor.NO_REPLY_S + 60) == 0 and rows(ctx)[0]["state"] == "held"
    return ctx, d, record, first


def test_a_held_rows_words_join_the_chat_where_one_late_poll_reads_them_with_the_errors_end(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = held_at_its_hour(tmp_path)
    record(first, *HELD_WORK, said("I will look.", "toolUse"), ran(10), failed(), asked("Again?"), said("Now this."))
    assert polled(ctx, 4000) == 0
    assert rows(ctx)[0]["state"] == "held" and johns(ctx) == ("held_no_reply", WITH_401, False)
    assert [m["text"] for m in agents(ctx)] == ["I will look."] and "I will look." not in rows(ctx)[0]["baseline"]
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": 401}]
    assert polled(ctx, 4300, listed=4100) == 0 and len(turn_errors(caplog)) == 1 and len(agents(ctx)) == 1


@pytest.mark.parametrize("error", [failed(f"529 {BODY}"), failed(f"529 {BODY}", words="Tests pass; pushing now.")])
def test_a_held_rows_words_read_with_the_error_are_carried_to_the_poll_that_says_it(tmp_path, caplog, error):
    # A build that runs past its hour, says something and then fails for good: read at one late poll, said at the next.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = held_at_its_hour(tmp_path)
    before = [] if error["message"]["content"] else [said("Tests pass; pushing now.", "toolUse"), ran(10)]
    record(first, *HELD_WORK, *before, error)
    assert polled(ctx, 4000) == 0                                    # seen once: the request may be made again
    assert johns(ctx)[1] == "Held: no reply yet; check the session" and agents(ctx) == []
    assert state_of(ctx)["reply"]["said"] == "Tests pass; pushing now."   # carried, for the poll that says the error
    assert polled(ctx, 4300, listed=4100) == 0
    (row,) = rows(ctx)
    assert row["state"] == "held" and johns(ctx) == (
        "held_no_reply", "Sent; the session's turn ended in an error (HTTP 529)", False)
    assert [m["text"] for m in agents(ctx)] == ["Tests pass; pushing now."]
    assert "said" not in state_of(ctx)["reply"] and "Tests pass" not in row["baseline"]   # posted: carried no more
    assert turn_errors(caplog) == [{"send": row["send_id"], "status": 529}]
    assert polled(ctx, 4600, listed=4500) == 0 and len(agents(ctx)) == 1 and len(turn_errors(caplog)) == 1


def test_an_error_first_seen_before_the_hour_keeps_its_words_across_it(tmp_path, caplog):
    # Seen near the hour's end with the session still listed running: held at the hour, its words with it.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    ctx.catalog.listed[PI_SID] = dataclasses.replace(ctx.catalog.session(PI_SID), status="running")
    record(first, said("Tests pass; pushing now.", "toolUse"), ran(10), failed(f"529 {BODY}"))
    assert polled(ctx, conductor.NO_REPLY_S - 10) == 0 and rows(ctx)[0]["state"] == "sent"
    assert polled(ctx, conductor.NO_REPLY_S + 60, listed=conductor.NO_REPLY_S + 50) == 0
    assert rows(ctx)[0]["state"] == "held" and johns(ctx)[1] == "Held: no reply yet; check the session"
    assert state_of(ctx)["reply"]["said"] == "Tests pass; pushing now." and agents(ctx) == []
    assert polled(ctx, 4000, listed=3990) == 0 and agents(ctx) == []    # running still, and a late poll keeps them
    assert state_of(ctx)["reply"]["said"] == "Tests pass; pushing now."
    ctx.catalog.listed[PI_SID] = dataclasses.replace(ctx.catalog.session(PI_SID), status="waiting")
    assert polled(ctx, 4300, listed=4290) == 0                       # at rest: the error is the turn's end
    assert johns(ctx) == ("held_no_reply", "Sent; the session's turn ended in an error (HTTP 529)", False)
    assert [m["text"] for m in agents(ctx)] == ["Tests pass; pushing now."]
    assert "Tests pass" not in rows(ctx)[0]["baseline"] and len(turn_errors(caplog)) == 1


def test_the_words_carried_with_an_error_leave_the_row_when_the_turn_goes_on_and_when_the_row_is_read_no_more(tmp_path):
    ctx, d, record, first = held_at_its_hour(tmp_path / "goes-on")
    work = [*HELD_WORK, said("Tests pass; pushing now.", "toolUse"), ran(10), failed()]
    record(first, *work)
    assert polled(ctx, 4000) == 0 and "Tests pass" in rows(ctx)[0]["baseline"]
    record(first, *work, said("Trying again.", "toolUse"))           # the request made again: no error's turn now
    assert polled(ctx, 4300, listed=4100) == 0
    assert "said" not in state_of(ctx)["reply"] and "Trying again." not in rows(ctx)[0]["baseline"]
    assert agents(ctx) == [] and johns(ctx)[1] == "Held: no reply yet; check the session"
    # A day after its send the row is read no more, and keeps none of them
    ctx, d, record, first = held_at_its_hour(tmp_path / "a-day")
    ctx.catalog.listed[PI_SID] = dataclasses.replace(ctx.catalog.session(PI_SID), status="running")
    record(first, *work)
    assert polled(ctx, 4000) == 0 and "Tests pass" in rows(ctx)[0]["baseline"]
    assert polled(ctx, conductor.LATE_REPLY_S - 60) == 0 and "Tests pass" in rows(ctx)[0]["baseline"]
    assert polled(ctx, conductor.LATE_REPLY_S + 60) == 0
    assert "said" not in state_of(ctx)["reply"] and "Tests pass" not in rows(ctx)[0]["baseline"]
    assert rows(ctx)[0]["state"] == "held" and state_of(ctx)["reply"]["error"] is True
    # And a send that is let go keeps none
    ctx, d, record, first = held_at_its_hour(tmp_path / "gone")
    record(first, *work)
    assert polled(ctx, 4000) == 0 and "Tests pass" in rows(ctx)[0]["baseline"]
    del ctx.catalog.listed[PI_SID]
    assert polled(ctx, 4100, listed=4090) == 0
    assert polled(ctx, 4100 + conductor.GONE_AFTER_S + 5, listed=4100 + conductor.GONE_AFTER_S) == 0
    assert rows(ctx)[0]["state"] == "gone" and "Tests pass" not in rows(ctx)[0]["baseline"]


def test_words_read_while_the_turn_was_at_work_leave_the_row_when_it_is_held_before_the_error_is_read(tmp_path):
    # What is still lost (C8.17; the coordinator's rulings of 2026-12-18, 14:50 and 15:38, by the bound of
    # 2026-12-06): words read with no error yet leave the row whenever it is held before the error is read, and
    # the error that a later poll reads is said alone. At a held row's later poll:
    ctx, d, record, first = held_at_its_hour(tmp_path / "late")
    record(first, *HELD_WORK, said("I will look.", "toolUse"), ran(10))
    assert polled(ctx, 4000) == 0 and "said" not in state_of(ctx)["reply"]
    record(first, *HELD_WORK, said("I will look.", "toolUse"), ran(10), failed())
    assert polled(ctx, 4300) == 0 and polled(ctx, 4600, listed=4500) == 0
    assert johns(ctx) == ("held_no_reply", WITH_401, False) and agents(ctx) == []
    # And at the hour's settle, `sent` to `held`: said in its first minutes, at work past its hour, and then failed
    ctx, d, record, first = sent(tmp_path / "hour")
    record(first, said("Running the whole suite.", "toolUse"), ran(10))
    assert polled(ctx, 120) == 0 and state_of(ctx)["reply"]["said"] == "Running the whole suite."
    assert polled(ctx, conductor.NO_REPLY_S + 60) == 0 and rows(ctx)[0]["state"] == "held"
    assert "said" not in state_of(ctx)["reply"] and "Running the whole" not in rows(ctx)[0]["baseline"]
    record(first, said("Running the whole suite.", "toolUse"), ran(10), failed(f"529 {BODY}"))
    assert polled(ctx, 4300) == 0 and polled(ctx, 4600, listed=4500) == 0
    assert johns(ctx)[1] == "Sent; the session's turn ended in an error (HTTP 529)" and agents(ctx) == []


def test_the_tail_that_shows_the_turn_going_on_drops_the_words_carried_with_an_error(tmp_path, monkeypatch):
    # Audit 55c's F4: carried with an error by a read of the place; then the place cannot be read, and the tail
    # shows a later message in the error's place.
    ctx, d, record, first = held_at_its_hour(tmp_path)
    work = [*HELD_WORK, said("Tests pass; pushing now.", "toolUse"), ran(10), failed()]
    record(first, *work)
    assert polled(ctx, 4000) == 0 and state_of(ctx)["reply"]["said"] == "Tests pass; pushing now."
    monkeypatch.setattr(forward, "read", no_chunk)                   # the far command fails from here on
    assert polled(ctx, 4300) == 0 and state_of(ctx)["reply"]["said"] == "Tests pass; pushing now."   # the error still
    record(first, *work, said("Trying again.", "toolUse"))           # the request made again: the turn goes on
    assert polled(ctx, 4600, listed=4500) == 0
    assert "said" not in state_of(ctx)["reply"] and "Tests pass" not in rows(ctx)[0]["baseline"]
    assert rows(ctx)[0]["state"] == "held" and agents(ctx) == []
    assert johns(ctx)[1] == "Held: no reply yet; check the session"


def test_a_row_still_sent_keeps_its_words_where_the_tail_shows_the_turn_going_on(tmp_path, monkeypatch):
    # As at any poll of a `sent` row: they are the reply's, if the turn ends on them.
    ctx, d, record, first = sent(tmp_path)
    record(first, said("Half way.", "toolUse"))
    assert polled(ctx, 5) == 0 and state_of(ctx)["reply"]["said"] == "Half way."
    monkeypatch.setattr(forward, "read", no_chunk)
    record(first, said("Half way.", "toolUse"), ran(10))
    assert polled(ctx, 10) == 0 and state_of(ctx)["reply"]["said"] == "Half way."


def test_a_held_row_past_its_day_that_cannot_be_read_keeps_no_tick_from_matching_replies(tmp_path):
    # Audit 55c's F2 (P1-7): the day's sweep runs before every poll of every send.
    ctx, d, record, first = sent(tmp_path)
    with txn(ctx.db):
        for n, baseline in enumerate(("{not json", "7", "[]", '{"state": 7}', '{"state": {"reply": {"said": 7}}}')):
            ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, baseline, sent_at, "
                           "state) VALUES (?, ?, ?, 'message', 'x', ?, ?, 'held')",
                           (f"s-old-{n}", PI_SID, "chat:other", baseline, float(NOW) - 2 * conductor.LATE_REPLY_S))
    record(first, said("All quiet."))
    assert polled(ctx, 5) == 1                                       # the tick goes on, and matches the reply
    assert [m["text"] for m in agents(ctx)] == ["All quiet."]
    old = [row["baseline"] for row in ctx.db.execute(
        "SELECT baseline FROM conductor_sends WHERE send_id LIKE 's-old-%' ORDER BY send_id")]
    assert old == ["{not json", "7", "[]", '{"state": 7}', '{"state": {"reply": {"said": 7}}}']   # each as it was


def test_a_sent_row_that_ends_held_and_is_polled_no_more_keeps_no_words(tmp_path):
    # Audit 55c's P1-3: words stay only in a row that is polled again.
    ctx, d, record, first = sent(tmp_path)
    record(first, said("Tests pass; pushing now.", "toolUse"), ran(10), failed())
    assert polled(ctx, 5) == 0 and state_of(ctx)["reply"]["said"] == "Tests pass; pushing now."
    assert state_of(ctx)["reply"]["error"] is True
    conductor._unmatched(ctx, the_row(ctx), float(NOW + 10))         # as a poll answered out of form ends a row
    (row,) = rows(ctx)
    assert row["state"] == "held" and "late" not in json.loads(row["baseline"])
    assert "said" not in state_of(ctx)["reply"] and "Tests pass" not in row["baseline"]


def test_words_before_an_error_that_no_chat_can_take_are_carried_no_further(tmp_path):
    # Audit 55c's P1-11: a Digest of a steward whose chat cannot be begun, its session naming no conductor.
    ctx, session, record = pi_ctx(tmp_path)
    sending(ctx, record, asked("digest"))
    assert run(send(ctx, session, "digest", chat_id=CHAT, op="digest"))["state"] == "sent"
    record(asked("digest"), said("Tests pass; pushing now.", "toolUse"), ran(10), failed())
    assert polled(ctx, 5) == 0 and state_of(ctx)["reply"]["said"] == "Tests pass; pushing now."
    assert polled(ctx, 15, listed=12) == 0
    (row,) = rows(ctx)
    assert (row["state"], row["reply_message_id"], get_item(ctx.db, CHAT)) == ("held", None, None)
    assert json.loads(row["baseline"])["erred"] is True and "said" not in state_of(ctx)["reply"]
    assert "Tests pass" not in row["baseline"] and messages(ctx, CHAT) == []


def test_a_row_whose_polls_fail_past_its_hour_keeps_no_status_of_a_session_that_became_positrons(tmp_path):
    # Audit 55b's P3: the hour's settle of a row whose polls fail writes the row's own baseline.
    for how in ("group", "host"):
        ctx, d, record, first = sent(tmp_path / how)
        record(first, said("Tests pass; pushing now.", "toolUse"), ran(10), failed(f"451 {BODY}"))
        assert polled(ctx, 5) == 0 and state_of(ctx)["reply"]["status"] == 451
        assert state_of(ctx)["reply"]["said"] == "Tests pass; pushing now."
        if how == "group":
            regrouped(ctx)
        else:
            ctx.cfg = dataclasses.replace(ctx.cfg, positron_hosts=("hera",))
        record().unlink()                                            # no read of the record succeeds from here on
        conductor._POLL_FAILED.clear()
        assert polled(ctx, 100) == 0 and rows(ctx)[0]["state"] == "sent"
        conductor._POLL_FAILED.clear()
        assert polled(ctx, conductor.NO_REPLY_S + 60) == 0
        (row,) = rows(ctx)
        assert row["state"] == "held" and json.loads(row["baseline"])["late"] is True
        assert state_of(ctx)["reply"] == {"asked": True, "said": "Tests pass; pushing now.", "over": True,
                                          "last": None, "done": False, "error": True, "errors": 1}   # the words alone
        assert "451" not in json.dumps(state_of(ctx)["reply"]) and johns(ctx)[1] == "Held: no reply yet; check the session"


# The record's tail, where no place was kept or the record cannot be read from it.

async def no_chunk(*args, **more):
    return None


def test_an_error_is_known_from_the_records_tail_where_no_place_was_kept(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setattr(forward, "read", no_chunk)                   # the place could not be had at the send
    ctx, d, record, first = sent(tmp_path)
    assert "from" not in state_of(ctx)
    record(first, failed())
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0
    assert johns(ctx) == ("held_no_reply", WITH_401, False)
    assert "reply" not in state_of(ctx) and "401" not in json.dumps(state_of(ctx))   # nothing carried of a tail's read
    assert run(conductor._own_poll(ctx, the_row(ctx)))["status"] == 401              # the poll's own answer


@pytest.mark.parametrize("tool", ["pi", "claude"])
@pytest.mark.parametrize("how", [{"group": "Positron"}, {"group": "Positron/builds"}, {"positron_hosts": ("hera",)},
                                 {"stored": False}, {"group": ""}, {"regroup": "Positron/builds"}])
def test_a_positron_sessions_error_read_from_the_records_tail_gives_no_status(tmp_path, monkeypatch, caplog, tool, how):
    # Audit 55's M3: the tail's read is plain too, a chat still stored as no Positron's among them.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setattr(forward, "read", no_chunk)
    ctx, d, record, first = sent(tmp_path, tool=tool, **how)
    record(first, failed(f"451 {BODY}") if tool == "pi" else api_error(451, said_as=f"API Error: 451 {WORDS}"))
    assert polled(ctx, 5) == 0
    nothing_of_the_error(ctx, caplog)
    assert polled(ctx, 15, listed=12) == 0
    answer = run(conductor._own_poll(ctx, the_row(ctx)))             # what the poll itself answers of the tail
    assert answer["outcome"] == "errored" and "status" not in answer
    assert rows(ctx)[0]["state"] == "held" and johns(ctx) == ("held_no_reply", PLAIN, False)
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": None}]
    nothing_of_the_error(ctx, caplog)


@pytest.mark.parametrize("how", ["group", "host"])
def test_a_status_kept_before_the_session_became_positrons_leaves_the_row_on_the_tail_too(
        tmp_path, monkeypatch, caplog, how):
    # Audit 55's M1: seen once with its status; then Positron's, and the record read by its tail from there on.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    record(first, failed(f"451 {BODY}"))
    assert polled(ctx, 5) == 0 and state_of(ctx)["reply"]["status"] == 451
    if how == "group":
        regrouped(ctx)
    else:
        ctx.cfg = dataclasses.replace(ctx.cfg, positron_hosts=("hera",))
    monkeypatch.setattr(forward, "read", no_chunk)                   # another file now, or the far command failed
    assert polled(ctx, 10) == 0 and rows(ctx)[0]["state"] == "sent"  # pending still: no listing since
    assert state_of(ctx)["reply"] == {"asked": True, "said": None, "over": True, "last": None, "done": False,
                                      "error": True, "errors": 1}
    nothing_of_the_error(ctx, caplog)
    assert polled(ctx, 15, listed=12) == 0
    assert rows(ctx)[0]["state"] == "held" and johns(ctx) == ("held_no_reply", PLAIN, False)
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": None}]
    nothing_of_the_error(ctx, caplog)
    assert polled(ctx, 400, listed=390) == 0 and rows(ctx)[0]["state"] == "held"     # and through a late poll
    nothing_of_the_error(ctx, caplog)


def test_a_status_leaves_the_row_when_a_reply_wins_and_when_the_send_is_let_go(tmp_path):
    ctx, d, record, first = sent(tmp_path / "replied")
    record(first, failed(f"451 {BODY}"))
    assert polled(ctx, 5) == 0 and state_of(ctx)["reply"]["status"] == 451
    record(first, failed(f"451 {BODY}"), said("All quiet."))
    regrouped(ctx)                                                   # (and the row's own copy is what a reply keeps)
    assert polled(ctx, 15, listed=12) == 1 and "status" not in state_of(ctx)["reply"]
    ctx, d, record, first = sent(tmp_path / "gone")
    record(first, failed(f"451 {BODY}"))
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0 and state_of(ctx)["reply"]["status"] == 451
    del ctx.catalog.listed[PI_SID]                                   # a session that the catalog lists no more
    assert polled(ctx, 30, listed=28) == 0
    assert polled(ctx, 30 + conductor.GONE_AFTER_S + 5, listed=30 + conductor.GONE_AFTER_S) == 0
    assert rows(ctx)[0]["state"] == "gone" and "status" not in state_of(ctx)["reply"]
    assert johns(ctx)[1] == "Sent; the session's turn ended in an error (HTTP 451)"   # his chat is no Positron's


def test_a_row_held_for_want_of_a_reply_whose_turn_then_ends_in_an_error_says_so_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    work = [said("", "toolUse"), ran(10)]
    record(first, *work)
    assert polled(ctx, 5) == 0
    assert polled(ctx, conductor.NO_REPLY_S + 60) == 0 and rows(ctx)[0]["state"] == "held"
    assert johns(ctx) == ("held_no_reply", "Held: no reply yet; check the session", False)
    record(first, *work, failed())
    assert polled(ctx, 4000) == 0 and johns(ctx)[1] == "Held: no reply yet; check the session"   # seen once
    assert polled(ctx, 4300, listed=4100) == 0
    assert johns(ctx) == ("held_no_reply", WITH_401, False) and rows(ctx)[0]["state"] == "held"
    assert json.loads(rows(ctx)[0]["baseline"])["erred"] is True
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": 401}]
    seq = ctx.db.execute("SELECT max(seq) FROM events").fetchone()[0]
    assert polled(ctx, 4600, listed=4500) == 0 and polled(ctx, 4900, listed=4800) == 0
    assert len(turn_errors(caplog)) == 1 and ctx.db.execute("SELECT max(seq) FROM events").fetchone()[0] == seq


def test_a_send_let_go_after_its_error_keeps_the_errors_line(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    record(first, failed())
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0 and johns(ctx)[1] == WITH_401
    del ctx.catalog.listed[PI_SID]                                   # the session closed: two listings lack it
    assert polled(ctx, 30, listed=28) == 0 and rows(ctx)[0]["state"] == "held"
    assert polled(ctx, 30 + conductor.GONE_AFTER_S + 5, listed=30 + conductor.GONE_AFTER_S) == 0
    (row,) = rows(ctx)
    assert row["state"] == "gone" and "late" not in json.loads(row["baseline"])
    assert johns(ctx) == ("held_no_reply", WITH_401, False)          # not `Session stopped ...; sent; no reply`
    let_go = [one for one in events(caplog) if one["event"] == "conductor.let_go"]
    assert [(one["send"], one["was"]) for one in let_go] == [(row["send_id"], "held")]


def test_a_copys_poll_that_answers_errored_is_out_of_form_as_before(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = sent_by_the_copy(tmp_path)                              # a send that the approved copy reads
    ctx.run = answering(ctx.calls, transcript={"outcome": "errored", "state": {"cursor": 2}, "status": 401})
    assert run(match_replies(ctx, NOW + 30)) == 0
    (john,) = messages(ctx)
    assert (rows(ctx)[0]["state"], john["delivery"]["line"]) == ("held", "Held: no reply yet; check the session")
    assert "late" not in json.loads(rows(ctx)[0]["baseline"]) and turn_errors(caplog) == []


# A Positron session: the fixed line, and nothing of the error anywhere.

def nothing_of_the_error(ctx, caplog):
    """Nothing that the gateway keeps, sends or logs says anything of the error but that the turn ended in one."""
    def numbers(value):
        if isinstance(value, dict):
            return [n for key, one in value.items() for n in numbers(one)]
        if isinstance(value, list):
            return [n for one in value for n in numbers(one)]
        return [value] if isinstance(value, int) and not isinstance(value, bool) else []
    whole = everything(ctx, caplog)
    assert WORDS not in whole and "HTTP" not in whole and "authentication" not in whole and "API Error" not in whole
    (row,) = rows(ctx)
    baseline = json.loads(row["baseline"])
    kept = {key: value for key, value in baseline["state"].items() if key != "from"}   # (but the record's size)
    assert 451 not in numbers({**baseline, "state": kept}) and "status" not in kept.get("reply", {})
    assert "451" not in json.dumps(kept.get("reply", {})) and "451" not in str(kept.get("seen"))
    for event in events_after(ctx.db, 0, 500):
        assert 451 not in numbers(event["data"]), event
    for logged in events(caplog):
        assert logged.get("status") is None and 451 not in numbers(logged), logged
    for answer in ctx.db.execute("SELECT receipt, payload FROM answers"):
        assert 451 not in numbers(json.loads(answer["receipt"])) + numbers(json.loads(answer["payload"]))
    for message in messages(ctx, CHAT):
        assert (message["delivery"] or {}).get("line") in (None, PLAIN, WAITING)


POSITRON = [{"group": "Positron"}, {"group": "Positron/builds"}, {"positron_hosts": ("hera",)}, {"stored": False},
            {"group": ""}, {"regroup": "Positron/builds"}]


@pytest.mark.parametrize("tool", ["pi", "claude"])
@pytest.mark.parametrize("how", POSITRON)
def test_a_positron_sessions_error_reads_the_fixed_line_and_nothing_of_the_error_is_kept_sent_or_logged(
        tmp_path, caplog, tool, how):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, tool=tool, **how)
    chat = get_item(ctx.db, CHAT)
    assert chat is None or chat["positron"] is ("group" in how)      # by its group; a host is the catalog's to say
    record(first, failed(f"451 {BODY}") if tool == "pi" else api_error(451, said_as=f"API Error: 451 {WORDS}"))
    assert polled(ctx, 5) == 0
    nothing_of_the_error(ctx, caplog)                                # nor between two polls
    assert polled(ctx, 15, listed=12) == 0
    (row,) = rows(ctx)
    assert row["state"] == "held" and johns(ctx) == ("held_no_reply", PLAIN, False)
    assert turn_errors(caplog) == [{"send": row["send_id"], "status": None}]
    nothing_of_the_error(ctx, caplog)
    sent_events = [e["data"] for e in events_after(ctx.db, 0, 500) if e["type"] == "message"]
    assert sent_events[-1]["delivery"]["line"] == PLAIN
    if chat is None or chat["positron"]:                             # and its messages withheld, as ever
        assert all(m["withheld"] and m["text"] is None for m in sent_events)


def test_the_same_error_of_a_session_that_is_not_positrons_says_its_status(tmp_path, caplog):
    # The counterpart of the test above, so that what it looks for is known to be found where it is.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    record(first, failed(f"451 {BODY}"))
    assert polled(ctx, 5) == 0 and state_of(ctx)["reply"]["status"] == 451
    assert polled(ctx, 15, listed=12) == 0
    assert johns(ctx)[1] == "Sent; the session's turn ended in an error (HTTP 451)"
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": 451}]
    with pytest.raises(AssertionError):
        nothing_of_the_error(ctx, caplog)


@pytest.mark.parametrize("how", [{"group": "Positron/builds"}, {"stored": False}])
def test_a_status_that_a_poll_gave_for_a_positron_chat_is_not_said_or_logged(tmp_path, caplog, how):
    # The second guard, by itself: whatever a poll answers, the line and the log of a Positron chat say no status.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path, **how)
    (row,) = ctx.db.execute("SELECT * FROM conductor_sends").fetchall()
    result = {"outcome": "errored", "state": {**json.loads(row["baseline"])["state"]}, "status": 451}
    assert run(conductor._match(ctx, row, result, float(NOW + 20))) == 0
    assert rows(ctx)[0]["state"] == "held" and johns(ctx) == ("held_no_reply", PLAIN, False)
    assert turn_errors(caplog) == [{"send": row["send_id"], "status": None}]
    nothing_of_the_error(ctx, caplog)
    assert conductor._error_line(ctx, row, 451) == (PLAIN, None)


@pytest.mark.parametrize("how", ["group", "host", "gone"])
def test_the_line_says_no_status_for_a_session_that_the_catalog_says_is_positrons_now(tmp_path, caplog, how):
    # The second guard again, where the chat is still stored as no Positron's (audit 55's M3).
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    row = the_row(ctx)
    assert conductor._error_line(ctx, row, 451)[1] == 451
    if how == "group":
        regrouped(ctx)
    elif how == "host":
        ctx.cfg = dataclasses.replace(ctx.cfg, positron_hosts=("hera",))
    else:
        del ctx.catalog.listed[PI_SID]
    assert get_item(ctx.db, CHAT)["positron"] is False and conductor._error_line(ctx, row, 451) == (PLAIN, None)
    result = {"outcome": "errored", "state": {**json.loads(row["baseline"])["state"]}, "status": 451}
    assert run(conductor._match(ctx, row, result, float(NOW + 20))) == 0
    assert johns(ctx) == ("held_no_reply", PLAIN, False)
    assert turn_errors(caplog) == [{"send": row["send_id"], "status": None}]


# A line said with its status while the chat was no Positron's, and the chat Positron's since (audit 55's M4).

WITH_451 = "Sent; the session's turn ended in an error (HTTP 451)"


def test_a_line_that_says_a_status_reads_the_fixed_line_without_it():
    assert without_status(WITH_451) == PLAIN == without_status(WITH_401) == without_status(PLAIN)
    for other in ("Sent; no reply matched yet", "Held: no reply yet; check the session", WITH_451 + " ", " " + WITH_451,
                  WITH_451.replace("451", "45"), WITH_451.replace("451", "4511"), WITH_451.replace("451", "4x1"),
                  WITH_451 + "\n", "x" + WITH_451, "", None, 451, [WITH_451]):
        assert without_status(other) == other
    # every line of the vocabulary that says a status has its line without one
    statuses = [key for key in DELIVERY if "{status}" in DELIVERY[key]]
    assert statuses == [("held_no_reply", "turn-error-status")]
    for state, variant in statuses:
        assert without_status(DELIVERY[(state, variant)].format(status=503)) == DELIVERY[(state, "turn-error")]


def test_a_withheld_message_says_no_status_in_its_delivery_line():
    message = {**blank_message(CHAT, MID, "john", "2026-11-30T02:10:00.000Z"), "text": "Status?",
               "delivery": {"state": "held_no_reply", "line": WITH_451, "resend": False}}
    withheld = withhold_message(message)
    assert (withheld["withheld"], withheld["text"], withheld["delivery"]) == (
        True, None, {"state": "held_no_reply", "line": PLAIN, "resend": False})
    assert message["delivery"]["line"] == WITH_451                   # a copy: the message given is as it was
    other = withhold_message({**message, "delivery": {"state": "sent", "line": "Sent 14:20:05"}})
    assert other["delivery"] == {"state": "sent", "line": "Sent 14:20:05"}
    assert withhold_message({**message, "delivery": None})["delivery"] is None


def said_with_its_status(tmp_path):
    """A send whose turn ended in 451 while its chat was no Positron's, its line saying so."""
    ctx, d, record, first = sent(tmp_path)
    record(first, failed(f"451 {BODY}"))
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0
    assert johns(ctx) == ("held_no_reply", WITH_451, False) and state_of(ctx)["reply"]["status"] == 451
    assert json.loads(answers_row(ctx, d)["receipt"])["text"] == WITH_451
    return ctx, d


def now_positrons(ctx):
    """The stored chat as the engine stores it once its session is regrouped into Positron."""
    with txn(ctx.db):
        return put_item(ctx.db, {**get_item(ctx.db, CHAT), "positron": True}, float(NOW + 60), ctx.tag_key)


def test_a_chat_that_becomes_positrons_keeps_no_status_in_its_message_its_receipt_or_its_sends_row(tmp_path):
    ctx, d = said_with_its_status(tmp_path)
    assert now_positrons(ctx)["positron"] is True
    assert johns(ctx) == ("held_no_reply", PLAIN, False)             # the message's own row
    receipt = json.loads(answers_row(ctx, d)["receipt"])
    assert (receipt["state"], receipt["text"]) == ("held_no_reply", PLAIN)
    assert "status" not in state_of(ctx)["reply"] and state_of(ctx)["reply"]["error"] is True
    held = "\n".join(line for line in ctx.db.iterdump() if "INSERT INTO \"events\"" not in line)
    assert "HTTP" not in held and "451" not in json.dumps(state_of(ctx)["reply"])   # the log apart, nothing holds it
    seq = ctx.db.execute("SELECT max(seq) FROM events").fetchone()[0]
    assert now_positrons(ctx)["positron"] is True                    # and once: nothing more is written for it
    assert ctx.db.execute("SELECT max(seq) FROM events").fetchone()[0] == seq


def test_a_row_that_cannot_be_read_keeps_no_chat_from_becoming_positrons(tmp_path):
    # Audit 55b's P2: a corrupt message row, and a corrupt receipt of the message whose line is rewritten.
    ctx, d = said_with_its_status(tmp_path)
    with txn(ctx.db):
        for n, data in enumerate(("{not json", "[1]", "7", json.dumps({"chat_id": CHAT, "delivery": {"line": WITH_451}}),
                                  json.dumps({"chat_id": "chat:other", "message_id": "m-o", "at": "x",
                                              "delivery": {"line": WITH_451}}),
                                  json.dumps({"chat_id": CHAT, "message_id": "bad-5", "delivery": {"line": WITH_451}}),
                                  json.dumps({"chat_id": CHAT, "message_id": 7, "at": "2026-11-30T02:10:00.000Z",
                                              "delivery": {"line": WITH_451}}))):
            ctx.db.execute("INSERT INTO messages (chat_id, message_id, source_key, seq, rev, at, data) VALUES "
                           "(?, ?, ?, 0, 1, '2026-11-30T02:10:00.000Z', ?)", (CHAT, f"bad-{n}", f"bad:{n}", data))
        ctx.db.execute("UPDATE answers SET receipt = '{not json' WHERE answer_id = ?", (MID,))
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, baseline, state) VALUES "
                       "('s-bad', ?, ?, 'message', 'x', '{not json', 'held')", (PI_SID, CHAT))
    bad = lambda: [tuple(row) for row in ctx.db.execute(
        "SELECT message_id, chat_id, source_key, rev, data FROM messages WHERE source_key LIKE 'bad:%' ORDER BY 1")]
    before = bad()
    assert now_positrons(ctx)["positron"] is True and get_item(ctx.db, CHAT)["positron"] is True
    assert bad() == before and len(before) == 7                     # each as it was, in its chat, by every column
    line = lambda mid: ctx.db.execute("SELECT json_extract(data, '$.delivery.line') FROM messages WHERE chat_id = ? "
                                      "AND message_id = ?", (CHAT, mid)).fetchone()[0]
    assert line(MID) == PLAIN                                        # the row that can be read is rewritten
    assert ctx.db.execute("SELECT count(*) FROM messages WHERE chat_id != ?", (CHAT,)).fetchone()[0] == 0
    assert ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (MID,)).fetchone()[0] == "{not json"
    good = json.loads(ctx.db.execute("SELECT baseline FROM conductor_sends WHERE send_id != 's-bad'").fetchone()[0])
    assert "status" not in good["state"]["reply"]


def test_the_events_served_of_a_chat_that_became_positrons_say_no_status(tmp_path):
    ctx, d = said_with_its_status(tmp_path)
    before = reads._served(ctx.db, events_after(ctx.db, 0, 500))
    assert any(WITH_451 == (e["data"].get("delivery") or {}).get("line") for e in before if e["type"] == "message")
    now_positrons(ctx)
    served = [e["data"] for e in reads._served(ctx.db, events_after(ctx.db, 0, 500)) if e["type"] == "message"]
    assert served and all(m["withheld"] and m["text"] is None for m in served)
    assert "HTTP" not in json.dumps(served) and served[-1]["delivery"]["line"] == PLAIN
    # The same of a chat that is Positron's and whose row was never written anew: the serving alone withholds it
    ctx, d = said_with_its_status(tmp_path / "unwritten")
    ctx.db.execute("UPDATE items SET positron = 1, data = json_set(data, '$.positron', json('true')) WHERE id = ?",
                   (CHAT,))
    served = [e["data"] for e in reads._served(ctx.db, events_after(ctx.db, 0, 500)) if e["type"] == "message"]
    assert served and "HTTP" not in json.dumps(served) and johns(ctx)[1] == WITH_451


def test_the_notifiers_line_of_a_positron_chat_says_no_status(tmp_path):
    ctx, d = said_with_its_status(tmp_path)
    notifier = SimpleNamespace(ctx=ctx)
    said_of = lambda code, answer: Notifier._line_text(notifier, get_item(ctx.db, CHAT), {
        "code": code, "args": {"answer_id": answer}})
    with txn(ctx.db):                                                # an answer of a notification's, its receipt the line
        ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
                       "payload, signature, created_at) VALUES (?, 'n-1', 'message', ?, ?, NULL, 'held_no_reply', ?, "
                       "'{}', NULL, ?)", (HA_DEVICE, CHAT, "0" * 64, json.dumps(new_receipt(
                           "held_no_reply", None, WITH_451, float(NOW))), float(NOW)))
    assert (said_of("delivery", MID), said_of("receipt", "n-1")) == (WITH_451, WITH_451)   # no Positron's: as said
    # Positron's now, and a row that still holds the line with its status, as one written by no rule of the store's
    ctx.db.execute("UPDATE items SET positron = 1, data = json_set(data, '$.positron', json('true')) WHERE id = ?",
                   (CHAT,))
    assert johns(ctx)[1] == WITH_451 and get_item(ctx.db, CHAT)["positron"] is True
    assert (said_of("delivery", MID), said_of("receipt", "n-1")) == (PLAIN, PLAIN)


def test_a_status_that_an_earlier_poll_kept_leaves_the_row_when_its_session_becomes_positrons(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    record(first, failed(f"451 {BODY}"))
    assert polled(ctx, 5) == 0 and state_of(ctx)["reply"]["status"] == 451
    session = ctx.catalog.session(PI_SID)
    ctx.catalog.listed[PI_SID] = dataclasses.replace(session, group="Positron/builds")   # regrouped meanwhile
    assert polled(ctx, 15, listed=12) == 0
    assert johns(ctx) == ("held_no_reply", PLAIN, False) and "status" not in state_of(ctx)["reply"]
    assert turn_errors(caplog) == [{"send": rows(ctx)[0]["send_id"], "status": None}]


def test_a_status_out_of_its_form_in_a_polls_answer_is_not_said(tmp_path):
    ctx, d, record, first = sent(tmp_path)
    (row,) = ctx.db.execute("SELECT * FROM conductor_sends").fetchall()
    for bad in ("401", 4010, True, 200, None, [401], f"401 {WORDS}"):
        assert conductor._error_line(ctx, row, bad) == (PLAIN, None)
    assert conductor._error_line(ctx, row, 401) == (WITH_401, 401)
