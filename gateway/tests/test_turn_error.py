"""A turn that ended in an error (the contracts' C8.17, C2.2, C11.4; CC-212). A session whose turn ends in an
error says nothing, so no reply was ever matched to a send into it: John's message read `Sent; no reply matched
yet` for its hour, and `Held: no reply yet; check the session` after it, whatever had happened. Six remote Pi
sessions once ended every turn so, their provider answering 401, and the Inbox said only that.

Where the gateway reads the session's own record it now knows such a turn: the turn said nothing after John's
prompt and its last message of the assistant's is an error's, a Pi message whose `stopReason` is `error` or a line
that Claude Code flags `isApiErrorMessage`. The send's row then ends `held`, and John's message reads `Sent; the
session's turn ended in an error`, with the error's HTTP status after it where the record gives one in a field
known to hold one, and nothing else of the error. A Positron session's line never says a status, and nothing of
its error is kept, logged or sent. The notice of a usage limit is the one flagged line of Claude Code's that is no
error's here: its words say when the session can go on, and stay the turn's reply.

The entries are made by hand in the forms that the readers' own tests make them in (`tests/test_pinative.py`,
`tests/test_claudenative.py`, `tests/test_limit_witness.py`); none is from a real record."""
import dataclasses
import json
import logging

import pytest

from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import Reply, match_replies, reply_of, send, send_message, turn_of
from agent_inbox.readers import forward
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.claudenative import LIMIT_ERROR
from agent_inbox.receipts import new_receipt
from agent_inbox.store import events_after, get_item, put_item, txn
from agent_inbox.vocab import DELIVERY, line as vocab_line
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
    assert turn("claude", *work, limit_notice()).found() == (LIMIT_SAID, True)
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


@pytest.mark.parametrize("tool", ["pi", "claude"])
def test_a_turn_that_said_anything_has_those_words_for_its_reply_whatever_ended_it(tool):
    # C8.17's rule of every reply: the words of the last message that says anything, once the turn has ended.
    if tool == "pi":
        work = [said("I will look.", "toolUse"), ran(10)]
        error = failed()
    else:
        work = [asst(said_block("I will look."), "msg_2", stop="tool_use"), tool_use(), tool_result()]
        error = api_error()
    read = turn(tool, *work, error)
    assert (read.found(), read.erred()) == (("I will look.", True), False)
    assert WORDS not in json.dumps(read.kept())                       # and never the error's own
    if tool == "pi":                                                 # the words of the message that then failed, too
        cut = turn("pi", failed(words="Half of it"))
        assert (cut.found(), cut.erred()) == (("Half of it", True), False)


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

def sent(tmp_path, *, tool="pi", group=None, positron_hosts=None, stored=True):
    """A message of John's, `Status?`, sent by the gateway's own way into a session of `tool` whose own record is
    read, the session's chat stored unless `stored` is false: `(ctx, device, record, prompt)`, `record(prompt,
    *more)` writing the record with those entries after what it held at the send. The session's group is
    `Personal` unless `group` is given, and gateway.toml names no Positron host unless `positron_hosts` does."""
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
    return ctx, d, record, first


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


def test_a_turn_that_said_something_and_then_failed_is_replied_with_its_words(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d, record, first = sent(tmp_path)
    record(first, said("I will look.", "toolUse"), ran(10), failed())
    assert polled(ctx, 5) == 1
    assert rows(ctx)[0]["state"] == "replied" and johns(ctx)[:2] == ("replied", None)
    assert [m["text"] for m in messages(ctx, CHAT) if m["from"] == "agent"] == ["I will look."]
    assert turn_errors(caplog) == [] and WORDS not in everything(ctx, caplog)


def test_an_error_is_known_from_the_records_tail_where_no_place_was_kept(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")

    async def none(*args, **more):
        return None
    monkeypatch.setattr(forward, "read", none)                       # the place could not be had at the send
    ctx, d, record, first = sent(tmp_path)
    assert "from" not in state_of(ctx)
    record(first, failed())
    assert polled(ctx, 5) == 0 and polled(ctx, 15, listed=12) == 0
    assert johns(ctx) == ("held_no_reply", WITH_401, False)
    assert "reply" not in state_of(ctx) and "401" not in json.dumps(state_of(ctx))   # nothing carried of a tail's read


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
            {"group": ""}]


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
