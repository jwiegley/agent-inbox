# gateway/tests/test_director_line.py
"""What the gateway reads of the recomposed director's line, R1 to R8 on AR1 (the conductor's 8290d01 and 10abc17; the
whole-branch review's slice D): the router's refusal `box_open`, and an agent inbox turn that the line holds, read from
rows and a store written as the line writes them. The words below are the line's own, copied from
`director/discord_qna.py` and `director/direct_threads.py` at 10abc17, and the last tests, on hera, hold them to the
commit that AGENT_INBOX_DIALOG_COMMIT names. What the gateway reads of the corrected line, 01a6eb0, is held to a
commit that carries it by one of them, which skips at an earlier one (`_lacking`)."""
import ast
import json
import logging
import os
import re
import sqlite3
import subprocess
from contextlib import closing
from pathlib import Path

import pytest

from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import SHOWN, stored_message
from agent_inbox.executors.router import OUTCOMES, send_router_answer, send_router_op
from agent_inbox.readers.discussions import find_turn, read_discussions
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.chats import shape_discussion_chat
from agent_inbox.store import get_item, get_messages
from agent_inbox.vocab import DELIVERY, RECEIPTS
from tests import test_session_chats as chats
from tests.fakes import FakeSources
from tests.helpers import DIALOG_COMMIT_ENV, contract_section, discussion_store_of, kept_as, make_ctx, run
from tests.test_handover import SHOWN_BAD, SHOWN_GOOD
from tests.test_router_executor import (ANSWER, ITEM, T0, answered, answers_row, events, op_ctx, r1, recording,
                                        router_calls, write)

# director/discord_qna.py at 10abc17: what `answer_app` refuses `box_open` with, after `Q:<id>: `.
BOX_OPEN = ("pi-ask-user's box or Pi's input form is open in the session, over this question. No input sent; "
            "answer the box in the session first.")
# director/direct_threads.py at 10abc17: a held turn's result is `held_notice`'s.
NEVER_SENT = "Not sent: "
UNCERTAIN = "Delivery held: "
INBOX_SHOWN_AFTER = 20
INBOX_AFTER_HOLD = (
    "The session may have moved on, so nothing that stood before is answered now. Its current message is posted to "
    "this discussion in Discord once it has one, and a reply made to that post there is put to it. The agent inbox "
    "does not show that post: a reply from the inbox is typed again where the post is the message this chat already "
    "ends with, or once the session has answered a reply made in Discord, and in either case only once that message "
    f"has stood for {INBOX_SHOWN_AFTER} seconds. A reply made before that post is not typed.")
INBOX_NO_SURFACE = ("This discussion has no Discord thread in which the session's current message could be shown. "
                    "Check this session locally.")
# The commit of the director's corrected line that the words below and the contracts' C8.2 to C8.4 were read at.
CORRECTED_TIP = "01a6eb0"
# director/direct_threads.py at 01a6eb0, the corrected line: the form that the result of a turn handed over with what
# the chat showed ends with where its own hold followed a send (`held_notice`; C8.3).
INBOX_AFTER_SENT_HOLD_SHOWN = (
    "The session may have moved on, so nothing that stood before is answered now. Its current message is posted to "
    "this discussion in Discord once it has one, and a reply made to that post there is put to it. From this chat a "
    "reply is typed again only where it was written under a message that was made after this reply was held: that "
    "post, a message shown after a later hold, a later message, or the answer to a reply made since. One written "
    "under an earlier message is not typed, though that post repeats it.")
NOT_IN_INBOX = ("the discussion now stands on a message that was posted to Discord and that the agent inbox does not "
                "show, so this reply was written for an earlier one")
ANOTHER_TURNS_SEND = "the session holds these words as an earlier reply of yours, which has its own turn"
# `bind_reply`'s words for a reply that no question stood before: a first reply within 20 s of the opening.
TOO_EARLY = "Native discussion request binding is unavailable; answer not sent"
LINE_WORDS = {"discord_qna.py": {"BOX_OPEN": BOX_OPEN},
              "direct_threads.py": {"NEVER_SENT": NEVER_SENT, "UNCERTAIN": UNCERTAIN, "NOT_IN_INBOX": NOT_IN_INBOX,
                                    "INBOX_SHOWN_AFTER": INBOX_SHOWN_AFTER, "INBOX_AFTER_HOLD": INBOX_AFTER_HOLD,
                                    "INBOX_NO_SURFACE": INBOX_NO_SURFACE, "ANOTHER_TURNS_SEND": ANOTHER_TURNS_SEND}}
# The discussion store as the line's `connect()` makes it, R2's four columns added by its `migrate`.
LINE_STORE = """
    CREATE TABLE IF NOT EXISTS discussions (
      id TEXT PRIMARY KEY, location TEXT, identity TEXT, context TEXT,
      state TEXT, thread TEXT UNIQUE, created REAL, error TEXT);
    CREATE TABLE IF NOT EXISTS turns (
      event TEXT PRIMARY KEY, discussion TEXT, body TEXT, prompt TEXT,
      state TEXT, baseline TEXT, send TEXT, created REAL, result TEXT);
    CREATE TABLE IF NOT EXISTS posts (
      key TEXT PRIMARY KEY, channel TEXT, body TEXT, state TEXT,
      message TEXT, attempted REAL, error TEXT);
    CREATE TABLE IF NOT EXISTS request_owners (
      discussion TEXT PRIMARY KEY, request TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS turn_requests (
      event TEXT PRIMARY KEY, request TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS attention_messages (
      key TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS turn_bindings (
      event TEXT PRIMARY KEY, request TEXT NOT NULL, context TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS surfaces (
      discussion TEXT PRIMARY KEY, kind TEXT NOT NULL, human TEXT);
    CREATE TABLE IF NOT EXISTS surface_messages (
      discussion TEXT NOT NULL, digest TEXT NOT NULL, request TEXT NOT NULL,
      context TEXT NOT NULL, created REAL NOT NULL, PRIMARY KEY (discussion, digest));
    CREATE TABLE IF NOT EXISTS shown_messages (
      discussion TEXT NOT NULL, digest TEXT NOT NULL, request TEXT NOT NULL,
      context TEXT NOT NULL, created REAL NOT NULL, PRIMARY KEY (discussion, digest));
    CREATE TABLE IF NOT EXISTS holds_to_show (
      event TEXT PRIMARY KEY, discussion TEXT NOT NULL, created REAL NOT NULL, tried REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS turn_answers (
      event TEXT PRIMARY KEY, at REAL NOT NULL);
    ALTER TABLE turns ADD COLUMN wait TEXT;
    ALTER TABLE turns ADD COLUMN wait_at REAL;
    ALTER TABLE turns ADD COLUMN sent_at REAL;
    ALTER TABLE turns ADD COLUMN hold TEXT;
"""
CONDUCTOR = Path.home() / ".local/share/agent-deck/conductor"
TZ = "America/Los_Angeles"
NOW = 1794090005.0
SESSION = "c3d4e5f6-1794010000"
DISCUSSION = "9a8b7c6d5e4f3a2b1c0d9e8f"
DEVICE = "7c1e2b9a40d3"
OPENING = "Which constraint should the ledger keep: append speed or file size?"
ANSWERED = "Append speed it is. Should the index be rebuilt now?"
MASKED_TOKEN = "ghp_" + "A1b2C3d4" * 5  # a GitHub token of 44 characters, which the sanitizer masks


# The router's refusal `box_open` (C8.2, C11.2).

def box_open(**extra):
    """R1's stdout for an answer under pi-ask-user's box or Pi's input form, as `answer_app` prints it at 10abc17:
    refused before any claim, the row left `pending`, no key sent."""
    return r1("refused", "box_open", **{"row_status": "pending", "response": f"Q:2b3b5c56de32: {BOX_OPEN}",
                                        "op": "answer", "body_typed": None, **extra})


def test_box_open_has_its_row_and_its_line():
    assert OUTCOMES[("refused", "box_open")] == ("refused", "open")
    assert RECEIPTS[("refused", "box_open")] == "Not sent: a box is open in the session; answer it there first"


def test_an_answer_refused_under_an_open_box_is_not_sent_by_its_own_line_and_its_question_stays_open(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path); answered(ctx)
    calls = []
    ctx.run = recording([box_open()], calls)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    # nothing was claimed and the row is `pending` as it was: the answer is John's still, kept and tried again by
    # the gateway once the box is answered, and its question does not come back to be answered again (C8.21; J90)
    assert got == item["answer"]["receipt"] == {
        "state": "retrying", "code": "box_open", "at": ts(T0),
        "text": "Answered 1, not delivered yet: a box is open in the session; trying again"}
    assert (item["state"], item["stream"], item["reason"]) == ("delivering", None, None)
    assert (item["marks"]["needs_pane"], item["marks"]["rereading"]) == (None, False)
    assert len(calls) == 1  # never called again
    # the refusal is one the gateway knows: no `router.bug`, and nothing of the director's sentence in the log
    assert [e for e in events(caplog) if e["event"] == "router.bug"] == []
    assert "pi-ask-user" not in caplog.text


def test_a_box_open_refusal_never_pauses_the_sessions_answers(tmp_path):
    # the box is the session's own state, and R1 typed nothing under it: no count toward `target_paused` (§13.9)
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([box_open()] * 3, [])
    for _ in range(3):
        run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    assert ctx.switches.target_paused(get_item(ctx.db, ITEM)["asker"]["session_id"], T0) is False


@pytest.mark.parametrize("op", ["text", "chat", "no-then-chat"])
def test_a_reply_or_a_held_chat_refused_under_an_open_box_goes_back_open_too(tmp_path, op):
    # R1's guard stands before every op's own steps, so R6's and R8's ops meet it as an answer does
    ctx, item = op_ctx(tmp_path, op, [box_open(op=op, body_typed=False if op == "no-then-chat" else None)], [])
    result = run(send_router_op(ctx, item, write(op)))
    stored = get_item(ctx.db, item["id"])
    if op == "text":  # John's own words for the question are kept as an answer is (C8.21); a Chat goes back open
        assert (stored["state"], stored["stream"], stored["reason"]) == kept_as(result.receipt, "box_open")
        assert result.status == "refused"
        return
    assert (result.receipt["state"], result.receipt["code"], result.receipt["text"]) == (
        "refused", "box_open", RECEIPTS[("refused", "box_open")])
    assert (stored["state"], stored["stream"], stored["reason"], result.status) == ("open", "blocking", None, "refused")
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False


# The two refusals that the corrected line adds before any claim (C8.2, C11.2): `box_card`, the question being a
# pi-ask-user box's own card whose box is not drawn in the pane, and `pane_in_mode`, the pane being in a tmux mode
# at the answer's read. Each leaves its row `pending` and types nothing, as `box_open` does, so each is treated as
# `box_open` is: no bug, not counted, no re-reading, the item back `open`. Neither has a line or a receipt code of
# its own: `box_card` reads by `box_open`'s, and `pane_in_mode` is the plain `not_sent`.

UNCLAIMED = [("box_card", "box_open", "Not sent: a box is open in the session; answer it there first"),
             ("pane_in_mode", "not_sent", "Not sent")]
UNCLAIMED_IDS = [reason for reason, _, _ in UNCLAIMED]
# What R1 says beside the reason is the director's, which the gateway reads nothing of and logs nothing of: a
# stand-in of this test's own, since the corrected line's words are not the gateway's to hold.
SAID = "the corrected line's own sentence for this refusal. No input sent."


def unclaimed(reason, **extra):
    """R1's stdout for an answer refused `reason` before any claim: the row left `pending`, no key sent."""
    return r1("refused", reason, **{"row_status": "pending", "response": f"Q:2b3b5c56de32: {SAID}", "op": "answer",
                                    "body_typed": None, **extra})


@pytest.mark.parametrize("reason,code,text", UNCLAIMED, ids=UNCLAIMED_IDS)
def test_a_refusal_before_any_claim_has_its_row_and_an_existing_line(reason, code, text):
    assert OUTCOMES[("refused", reason)] == ("refused", "open")
    assert RECEIPTS[("refused", code)] == text and ("refused", reason) not in RECEIPTS     # no line of its own


@pytest.mark.parametrize("reason,code,text", UNCLAIMED, ids=UNCLAIMED_IDS)
def test_an_answer_refused_before_any_claim_is_not_sent_and_its_question_stays_open(tmp_path, caplog, reason, code,
                                                                                    text):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path); answered(ctx)
    calls, reads = [], []
    ctx.run = recording([unclaimed(reason)], calls)
    ctx.read_row = lambda qid: reads.append(qid)
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    # nothing was claimed and the row is `pending` as R1 left it: the answer is kept and tried again (C8.21; J90),
    # its cause R1's own reason; the gateway settles nothing from the row, and reads it for nothing
    assert got == item["answer"]["receipt"] == answers_row(ctx)
    assert (item["state"], item["stream"], item["reason"]) == kept_as(got, reason) == ("delivering", None, None)
    assert (item["marks"]["needs_pane"], item["marks"]["rereading"]) == (None, False)
    assert len(calls) == 1 and reads == []                                  # never called again
    assert [(body["status"], body["reason"]) for body in router_calls(ctx)] == [("calling", None), ("refused", reason)]
    # the refusal is one the gateway knows: no `router.bug`, and nothing of the director's sentence in the log
    assert [e for e in events(caplog) if e["event"] == "router.bug"] == []
    assert SAID not in caplog.text


@pytest.mark.parametrize("reason", UNCLAIMED_IDS)
def test_a_refusal_before_any_claim_never_pauses_the_sessions_answers(tmp_path, reason):
    # the box and the pane's mode are the session's own state, and R1 typed nothing: no count toward `target_paused`
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([unclaimed(reason)] * 3, [])
    for _ in range(3):  # three tries of the kept answer, each refused so
        stored = get_item(ctx.db, ITEM)
        run(send_router_answer(ctx, {**stored, "state": "sending"} if stored["state"] == "delivering" else stored,
                               ANSWER))
        ctx.db.execute("UPDATE items SET state = 'sending', data = json_set(data, '$.state', 'sending') WHERE id = ?",
                       (ITEM,))
    assert ctx.switches.target_paused(get_item(ctx.db, ITEM)["asker"]["session_id"], T0) is False


@pytest.mark.parametrize("op", ["text", "chat", "no-then-chat"])
@pytest.mark.parametrize("reason,code,text", UNCLAIMED, ids=UNCLAIMED_IDS)
def test_a_reply_or_a_held_chat_refused_before_any_claim_goes_back_open_too(tmp_path, caplog, op, reason, code, text):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, item = op_ctx(tmp_path, op, [unclaimed(reason, op=op, body_typed=False if op == "no-then-chat" else None)], [])
    result = run(send_router_op(ctx, item, write(op)))
    stored = get_item(ctx.db, item["id"])
    assert ctx.switches.target_paused(item["asker"]["session_id"], T0) is False
    if op == "text":  # John's own words for the question are kept as an answer is (C8.21); a Chat goes back open
        assert (stored["state"], stored["stream"], stored["reason"]) == kept_as(result.receipt, reason)
        assert result.status == "refused"
        return
    assert (result.receipt["state"], result.receipt["code"], result.receipt["text"]) == ("refused", code, text)
    assert (stored["state"], stored["stream"], stored["reason"], result.status) == ("open", "blocking", None, "refused")
    assert [e for e in events(caplog) if e["event"] == "router.bug"] == []


def test_a_refusal_that_the_table_does_not_know_still_falls_to_the_bug_line(tmp_path, caplog):
    # The fallback stays: a reason that a later line may add, and that C8.2 names no row for, is Not sent, the item
    # refused, and its reason goes to the log alone, as `router.bug`, until the table knows it.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path); answered(ctx)
    ctx.run = recording([unclaimed("box_gone")], [])
    got = run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    # nothing was sent: kept, and tried again, by the plain line of a cause that has none of its own (C8.21)
    assert (item["state"], item["stream"], item["reason"]) == kept_as(got, "box_gone")
    assert got["text"] == "Answered 1, not delivered yet: nothing was sent; trying again"
    assert [(e["target"], e["reason"]) for e in events(caplog) if e["event"] == "router.bug"] == [(ITEM, "box_gone")]


# An agent inbox turn that the line holds (C8.3, C8.4, C2.2, C11.4).

def held_result(lead, reason, after):
    """A held turn's `result` as the line's `held_notice` composes it for an agent inbox turn."""
    if lead == NEVER_SENT:
        return NEVER_SENT + reason + ". Nothing was typed into the session. " + after
    return (UNCERTAIN + reason + ". Your reply may have reached the session, so it is not sent again. " + after
            + " No earlier reply is ever replayed.")


def app_event(n):
    return f"app:{DEVICE}:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c{n:02x}"


def line_store(tmp_path, turns, *, thread="1435990000000000001", shown=(), path=None):
    """A discussion store made with the line's own tables, holding one active discussion of SESSION, opened an hour
    before NOW, an answered app turn (with its `turn_answers` row, as `answered()` writes one), and `turns`, each
    `(event, created, state, hold, result)` as `hold_app_turn` leaves a held one: `wait` NULL, nothing sent. With a
    thread, each held turn has its queued "show the current message" (`holds_to_show`), and `shown` are the messages
    posted after a hold (`shown_messages`). The store is `path`, else one of its own under `tmp_path`."""
    path = tmp_path / "direct-threads.sqlite3" if path is None else path
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(LINE_STORE)
        identity = '{"session": "%s", "tool": "claude", "remote": "local"}' % SESSION
        db.execute("INSERT INTO discussions VALUES (?,?,?,?,?,?,?,NULL)",
                   (DISCUSSION, "local/ingest-worker-3", identity, OPENING, "active", thread, NOW - 3600))
        db.execute("INSERT INTO surfaces VALUES (?,?,?)", (DISCUSSION, "thread", "conv:req-0"))
        db.execute("INSERT INTO request_owners VALUES (?,?)", (DISCUSSION, "conv:req-1"))
        first = app_event(0)
        db.execute("INSERT INTO turns (event, discussion, body, prompt, state, baseline, send, created, result, wait, "
                   "wait_at, sent_at, hold) VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL,?,NULL)",
                   (first, DISCUSSION, "Append speed most.", "prompt", "done", "{}", "{}", NOW - 600, ANSWERED,
                    NOW - 598))
        db.execute("INSERT INTO turn_requests VALUES (?,?)", (first, "conv:req-2"))
        db.execute("INSERT INTO turn_bindings VALUES (?,?,?)", (first, "conv:req-1", OPENING))
        db.execute("INSERT INTO turn_answers VALUES (?,?)", (first, NOW - 590))
        for event, created, state, hold, result in turns:
            db.execute("INSERT INTO turns (event, discussion, body, prompt, state, baseline, send, created, result) "
                       "VALUES (?,?,?,NULL,'received',NULL,NULL,?,NULL)",
                       (event, DISCUSSION, "Rebuild it now.", created))
            db.execute("UPDATE turns SET state=?, result=?, hold=?, wait=NULL WHERE event=?",
                       (state, result, hold, event))
            if thread:
                db.execute("INSERT INTO holds_to_show VALUES (?,?,?,0)", (event, DISCUSSION, created + 1))
        for digest, body in shown:
            db.execute("INSERT INTO shown_messages VALUES (?,?,?,?,?)",
                       (DISCUSSION, digest, "conv:req-3", body, NOW - 30))
    return path


def shaped(path):
    discussions, turns = read_discussions(path)
    return shape_discussion_chat(SESSION, discussions, turns, session=None, positron_hosts=(), tz=TZ, now=NOW)


@pytest.mark.parametrize("reason,after,thread", [
    # a reply handed over less than 20 s after the opening or the answer it follows, bound to nothing
    (TOO_EARLY, INBOX_AFTER_HOLD, "1435990000000000001"),
    (TOO_EARLY, INBOX_NO_SURFACE, None),  # a thread's discussion without a thread, as the fleet's `dev-bind` leaves one
    (NOT_IN_INBOX, INBOX_AFTER_HOLD, "1435990000000000001"),
    (ANOTHER_TURNS_SEND, INBOX_AFTER_HOLD, "1435990000000000001"),
])
def test_a_turn_the_line_holds_before_any_send_reads_held_unsent_with_send_again(tmp_path, reason, after, thread):
    result = held_result(NEVER_SENT, reason, after)
    path = line_store(tmp_path, [(app_event(1), NOW - 12, "held", "not-sent", result)], thread=thread,
                      shown=[("0123456789abcdef", "The index is rebuilt. Anything else?")] if thread else ())
    item, messages = shaped(path)
    by_key = dict(messages)
    held = by_key[f"turn:{app_event(1)}"]
    assert (held["from"], held["text"], held["message_id"]) == ("john", "Rebuild it now.", app_event(1).split(":")[2])
    assert (held["delivery"]["state"], held["delivery"]["line"], held["delivery"]["resend"]) == (
        "held_unsent", DELIVERY[("held_unsent", None)], True)
    assert held["delivery"]["line"] == "Held: nothing sent" and held["delivery"]["sent_at"] is None
    # the hold's result is no reply of the agent's: the chat ends with the answer to the turn before, whose ask and
    # time the item keeps, and the message posted to Discord after the hold is in no message
    assert list(by_key) == [f"disc:{DISCUSSION}", f"turn:{app_event(0)}", f"reply:{app_event(0)}",
                            f"turn:{app_event(1)}"]
    assert (by_key[f"reply:{app_event(0)}"]["text"], item["ask"]) == (ANSWERED, "Should the index be rebuilt now?")
    assert item["since"] == ts(NOW - 598)
    # a held turn is finished, so the turn is John's, and the discussion still binds the chat
    assert (item["chat"]["turn"], item["chat"]["route"], item["chat"]["binding"]) == ("john", "discussion", DISCUSSION)
    # none of the director's words for the hold is served anywhere in the item or its messages
    served = repr(item) + repr(messages)
    assert "Nothing was typed" not in served and "Discord" not in served and "Not sent: " not in served


@pytest.mark.parametrize("hold,state,resend", [("uncertain", "held_uncertain", False),
                                               ("no-reply", "held_no_reply", False)])
def test_a_turn_the_line_holds_after_a_send_is_never_offered_again(tmp_path, hold, state, resend):
    result = held_result(UNCERTAIN, "Native receipt check did not prove this answer is still unsent", INBOX_AFTER_HOLD)
    path = line_store(tmp_path, [(app_event(1), NOW - 12, "held", hold, result)])
    _, messages = shaped(path)
    delivery = dict(messages)[f"turn:{app_event(1)}"]["delivery"]
    assert (delivery["state"], delivery["line"], delivery["resend"]) == (state, DELIVERY[(state, None)], resend)
    assert f"reply:{app_event(1)}" not in dict(messages)


@pytest.mark.parametrize("hold,state", [("uncertain", "held_uncertain"), ("no-reply", "held_no_reply")])
def test_a_handed_over_turn_held_after_a_send_reads_by_its_hold_alone_whatever_its_result_ends_with(tmp_path, hold,
                                                                                                    state):
    # The corrected line's third form (C8.3): the result of a turn handed over with what the chat showed, itself held
    # after a send, ends with INBOX_AFTER_SENT_HOLD_SHOWN. The gateway parses no result and serves none: the turn
    # reads by its `hold`, is never offered again, and none of the form's words reaches the item or a message.
    result = held_result(UNCERTAIN, "Native receipt check did not prove this answer is still unsent",
                         INBOX_AFTER_SENT_HOLD_SHOWN)
    path = line_store(tmp_path, [(app_event(1), NOW - 12, "held", hold, result)])
    item, messages = shaped(path)
    by_key = dict(messages)
    delivery = by_key[f"turn:{app_event(1)}"]["delivery"]
    assert (delivery["state"], delivery["line"], delivery["resend"]) == (state, DELIVERY[(state, None)], False)
    assert delivery["line"] == {"held_uncertain": "Held: input may have landed; check the session",
                                "held_no_reply": "Held: no reply yet; check the session"}[state]
    assert f"reply:{app_event(1)}" not in by_key and item["ask"] == "Should the index be rebuilt now?"
    served = repr(item) + repr(messages)
    assert "Delivery held" not in served and "From this chat" not in served and "Discord" not in served


def test_the_engine_stores_a_turn_held_after_a_send_by_its_hold_and_none_of_its_results_words(tmp_path, caplog):
    # The same at the engine, where a held turn is settled: John's message is stored with the hold's line, the
    # chat stays open and bound, and `handover.held`, the count of the holds before a send, is not logged for it.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = chats.setup(tmp_path)
    store = discussion_store_of(ctx.cfg, tmp_path)
    store.unlink()
    result = held_result(UNCERTAIN, "Native receipt check did not prove this answer is still unsent",
                         INBOX_AFTER_SENT_HOLD_SHOWN)
    line_store(tmp_path, [(app_event(1), NOW - 12, "held", "uncertain", result)], path=store)
    read(ctx, Engine(ctx, None), store, NOW)
    chat = get_item(ctx.db, f"chat:{SESSION}")
    held = stored_message(ctx.db, f"turn:{app_event(1)}")
    assert (held["delivery"]["state"], held["delivery"]["line"], held["delivery"]["resend"]) == (
        "held_uncertain", "Held: input may have landed; check the session", False)
    assert (chat["state"], chat["chat"]["route"], chat["chat"]["binding"], chat["chat"]["turn"]) == (
        "open", "discussion", DISCUSSION, "john")
    stored = repr(chat) + repr(get_messages(ctx.db, chat["id"], None, 50))
    assert "From this chat" not in stored and "Delivery held" not in stored and "From this chat" not in caplog.text
    assert "handover.held" not in caplog.text


def test_a_column_that_the_line_adds_to_turns_changes_nothing_that_the_gateway_reads(tmp_path):
    # The corrected line (01a6eb0) adds `turns.held_at`, the moment a turn came into its hold, a fifth column beyond
    # the store's own after R2's four. The reader names each column that it takes (`readers.discussions._turns`), so
    # a store that has gained the column, with a moment on its held turn, reads and shapes as it did before.
    path = line_store(tmp_path, [(app_event(1), NOW - 12, "held", "uncertain", held_result(
        UNCERTAIN, "Agent Deck refused or could not verify this operation", INBOX_AFTER_SENT_HOLD_SHOWN))],
        shown=[("0123456789abcdef", "The index is rebuilt. Anything else?")])
    with closing(sqlite3.connect(path)) as db:
        assert "held_at" not in [name for _, name, *_ in db.execute("PRAGMA table_info(turns)")]
    read, made, found = read_discussions(path), shaped(path), find_turn(path, app_event(1))
    with closing(sqlite3.connect(path)) as db, db:
        db.execute("ALTER TABLE turns ADD COLUMN held_at REAL")
        db.execute("UPDATE turns SET held_at = created + 1 WHERE state = 'held'")
    assert (read_discussions(path), shaped(path), find_turn(path, app_event(1))) == (read, made, found)
    assert (found.state, found.hold) == ("held", "uncertain") and not hasattr(found, "held_at")


def test_the_contracts_name_the_tip_the_corrected_line_was_read_at_and_say_how_a_hold_gets_its_moment():
    # C8.2 to C8.4 state the director's corrected line as it was read at one commit, CORRECTED_TIP, and name no
    # earlier tip of it. And a held turn with no moment on record is given one at a later connect, not always the
    # next: the moments are given in bounded batches, and until then a reply after that hold fails closed.
    for section in ("8.2", "8.3", "8.4"):
        text = contract_section(section)
        assert CORRECTED_TIP in text and not any(earlier in text for earlier in ("b0b7e3b", "8e50c74")), section
    rule = contract_section("8.4")
    assert "the next connect gives" not in rule and "until the next connect" not in rule
    assert "a later connect" in rule and "in bounded batches" in rule


def test_the_contracts_print_the_three_forms_names_and_the_third_ones_words(tmp_path):
    # C8.3: a held result ends with one of three constants, and the third's words are the corrected line's, printed
    # whole, so that the hera test below holds one text to the director's source and this one holds it to the contracts.
    section = contract_section("8.3")
    assert "one of three constants" in section and "one of two constants" not in section
    assert all(f"`{name}`" in section for name in ("INBOX_AFTER_HOLD", "INBOX_AFTER_HOLD_SHOWN",
                                                   "INBOX_AFTER_SENT_HOLD_SHOWN", "INBOX_NO_SURFACE"))
    assert f"`{INBOX_AFTER_SENT_HOLD_SHOWN}`" in section


def test_the_lines_tables_and_a_held_turns_words_change_nothing_else_that_is_read(tmp_path):
    # Two holds in a row, the second after a not-sent hold in a discussion without a thread (which the line leaves
    # open to the inbox), and a result that carries a credential: each turn is read by its own row alone.
    leaked = held_result(NEVER_SENT, f"Agent Deck refused {MASKED_TOKEN}", INBOX_NO_SURFACE)
    path = line_store(tmp_path, [(app_event(1), NOW - 40, "held", "not-sent",
                                  held_result(NEVER_SENT, TOO_EARLY, INBOX_NO_SURFACE)),
                                 (app_event(2), NOW - 10, "held", "not-sent", leaked)], thread=None)
    discussions, turns = read_discussions(path)
    assert [(t.event, t.state, t.hold, t.wait) for t in turns] == [
        (app_event(0), "done", None, None), (app_event(1), "held", "not-sent", None),
        (app_event(2), "held", "not-sent", None)]
    # the reader keeps the result as the line wrote it, and whoever serves it sanitizes it first (C0.4)
    assert turns[2].result == leaked and MASKED_TOKEN not in sanitize(turns[2].result)
    assert sanitize(turns[1].result) == turns[1].result == (
        "Not sent: Native discussion request binding is unavailable; answer not sent. Nothing was typed into the "
        "session. This discussion has no Discord thread in which the session's current message could be shown. "
        "Check this session locally.")
    item, messages = shape_discussion_chat(SESSION, discussions, turns, session=None, positron_hosts=(), tz=TZ, now=NOW)
    assert [(key, m["delivery"]["state"], m["delivery"]["resend"]) for key, m in messages if m["from"] == "john"] == [
        (f"turn:{app_event(0)}", "replied", False), (f"turn:{app_event(1)}", "held_unsent", True),
        (f"turn:{app_event(2)}", "held_unsent", True)]
    assert MASKED_TOKEN not in repr(item) + repr(messages)
    assert (discussions[0].thread, item["chat"]["binding"]) == (None, DISCUSSION)


# Send again after a hold before any send (C3.4; John's decision of 2026-11-14): a new turn of the same discussion,
# by R2, which the line takes or holds as any turn of the inbox's; nothing of it goes by the direct route. The store
# is written as the line writes it at each step: `submit` inserts the turn, and the worker takes it or holds it.

RESEND = "7d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a"
RESEND_2 = "8e2f3a4b-5c6d-4e7f-9a8b-0c1d2e3f4a5b"
HELD = app_event(1).split(":")[2]  # the message id of the turn that the fixture store holds held


def inbox(tmp_path, reason):
    """`tests.test_session_chats`' context, whose catalog lists SESSION, over a discussion store written as the line
    writes one (`line_store`) in which an agent inbox turn of DEVICE's is held before any send for `reason`; its
    launcher answers `discussion-submit` alone, as the line's `submit` does on that store (R2, C8.4: the turn
    inserted `received`, at the context's clock), and every other program is the test's failure, the direct route's
    identity, transcript and send among them. The context, the tapping device, the store, and an engine that has
    read it once, so that the chat and its held message stand."""
    ctx, d = chats.setup(tmp_path)
    store = discussion_store_of(ctx.cfg, tmp_path)
    store.unlink()
    line_store(tmp_path, [(app_event(1), NOW - 12, "held", "not-sent", held_result(NEVER_SENT, reason, INBOX_AFTER_HOLD))],
               path=store)

    async def r2(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        if argv[-1] != "discussion-submit":
            raise KeyError(tuple(argv))
        asked = json.loads(stdin)
        with closing(sqlite3.connect(store)) as db, db:
            db.execute("INSERT INTO turns (event, discussion, body, prompt, state, baseline, send, created, result) "
                       "VALUES (?,?,?,NULL,'received',NULL,NULL,?,NULL)",
                       (asked["event_id"], asked["discussion_id"], asked["body"], ctx.clock.now()))
        return chats.result({"status": "saved", "reason": None, "event_id": asked["event_id"],
                             "discussion_id": asked["discussion_id"], "state": "received"})
    ctx.run = r2
    engine = Engine(ctx, None)
    read(ctx, engine, store, NOW)
    return ctx, d, store, engine


def read(ctx, engine, store, now):
    """One tick of `engine` at `now`, the context's clock there, over the discussion store as it then stands."""
    ctx.clock.t = now
    engine.sources = FakeSources(now=now, router_rows=[], discussions=read_discussions(store), stewards={},
                                 sessions=ctx.catalog.sessions(), hosts=ctx.catalog.hosts())
    run(engine.tick())


def line_takes(store, event, at, reply):
    """The turn `event` as the line's worker leaves one that it bound to the standing question, typed at `at` and
    read the reply of: `ready` with its result, its request, its binding, and when its row first held its answer."""
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE turns SET state='ready', prompt='prompt', baseline='{}', send='{}', sent_at=?, result=? "
                   "WHERE event=?", (at, reply, event))
        db.execute("INSERT INTO turn_requests VALUES (?,?)", (event, "conv:req-4"))
        db.execute("INSERT INTO turn_bindings VALUES (?,?,?)", (event, "conv:req-2", ANSWERED))
        db.execute("INSERT INTO turn_answers VALUES (?,?)", (event, at + 6))


def line_holds(store, event, at, reason):
    """The turn `event` as the line's `hold_app_turn` leaves one that it refuses before any send: `held`,
    `not-sent`, its result AR1's sentence for `reason`, and its queued "show the current message"."""
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE turns SET state='held', hold='not-sent', wait=NULL, result=? WHERE event=?",
                   (held_result(NEVER_SENT, reason, INBOX_AFTER_HOLD), event))
        db.execute("INSERT INTO holds_to_show VALUES (?,?,?,0)", (event, DISCUSSION, at))


def turns_of(store):
    with closing(sqlite3.connect(store)) as db:
        return [tuple(row) for row in db.execute("SELECT event, discussion, body, state, hold FROM turns ORDER BY created")]


def nothing_by_the_direct_route(ctx):
    """Every program run was R2's submit, and the direct route made no send and no record of one."""
    assert [argv[-1] for argv, _ in ctx.calls] == ["discussion-submit"] * len(ctx.calls)
    assert ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0
    assert chats.records(ctx, "conductor-send") == []


def test_a_reply_held_as_too_early_and_sent_again_20_s_later_is_a_new_turn_that_the_line_takes(tmp_path):
    ctx, d, store, engine = inbox(tmp_path, TOO_EARLY)
    chat_id, again = f"chat:{SESSION}", f"app:{d}:{RESEND}"
    held = chats.message(ctx, HELD)
    assert (held["delivery"]["state"], held["delivery"]["line"], held["delivery"]["resend"], held["binding"]) == (
        "held_unsent", "Held: nothing sent", True, DISCUSSION)
    ctx.clock.t = NOW + 17                                        # the tap, and its hold of 3 s: handed over 20 s later
    ((status, _),) = chats.calls(ctx, d, (chats.resend_path(chat_id, HELD), {"resend_id": RESEND, "hold_ms": 3000}))
    assert status == 202 and len(turns_of(store)) == 2            # held by the gateway first: no turn yet
    ctx.clock.advance(3.5)                                        # the hold's time is the monotonic clock's
    chats.calls(ctx, d, tick=ctx.clock.now())
    assert [json.loads(stdin) for _, stdin in ctx.calls] == [
        {"discussion_id": DISCUSSION, "body": "Rebuild it now.", "event_id": again}]
    assert turns_of(store)[-1] == (again, DISCUSSION, "Rebuild it now.", "received", None)   # a turn of its own
    read(ctx, engine, store, NOW + 21)
    assert chats.message(ctx, RESEND)["delivery"]["state"] == "saved"
    line_takes(store, again, NOW + 22, "Rebuilding the index now.")   # the answer has stood 20 s: bound to it, and typed
    read(ctx, engine, store, NOW + 30)
    sent = chats.message(ctx, RESEND)
    assert (sent["delivery"]["state"], sent["delivery"]["resend"], sent["binding"], sent["text"]) == (
        "replied", False, DISCUSSION, "Rebuild it now.")
    reply = stored_message(ctx.db, f"reply:{again}")              # delivered as any discussion turn is
    assert (reply["from"], reply["text"]) == ("agent", "Rebuilding the index now.")
    original = chats.message(ctx, HELD)["delivery"]
    assert (original["state"], original["resend"]) == ("held_unsent", False)   # sent again once, and offered no more
    nothing_by_the_direct_route(ctx)


def test_a_reply_held_as_not_in_the_inbox_and_sent_again_is_held_again_and_nothing_is_typed(tmp_path):
    ctx, d, store, engine = inbox(tmp_path, NOT_IN_INBOX)
    chat_id, again = f"chat:{SESSION}", f"app:{d}:{RESEND}"
    ((status, _),) = chats.calls(ctx, d, (chats.resend_path(chat_id, HELD), {"resend_id": RESEND, "hold_ms": 0}),
                                 tick=NOW + 1)
    assert status == 202 and turns_of(store)[-1] == (again, DISCUSSION, "Rebuild it now.", "received", None)
    line_holds(store, again, NOW + 2, NOT_IN_INBOX)               # the discussion still stands on Discord's message
    read(ctx, engine, store, NOW + 6)
    held = chats.message(ctx, RESEND)["delivery"]
    assert (held["state"], held["line"], held["resend"], held["sent_at"]) == (
        "held_unsent", "Held: nothing sent", True, None)          # held again, with Send again
    assert chats.message(ctx, HELD)["delivery"]["resend"] is False
    assert [m["text"] for m in get_messages(ctx.db, chat_id, None, 20)[0] if m["from"] == "agent"][0] == ANSWERED   # the newest: no reply came
    nothing_by_the_direct_route(ctx)
    ((status, _),) = chats.calls(ctx, d, (chats.resend_path(chat_id, RESEND), {"resend_id": RESEND_2, "hold_ms": 0}),
                                 tick=NOW + 8)
    assert status == 202 and turns_of(store)[-1][:4] == (f"app:{d}:{RESEND_2}", DISCUSSION, "Rebuild it now.", "received")
    assert turns_of(store)[2][3:] == ("held", "not-sent")         # that turn too goes to the discussion, a third of its own
    nothing_by_the_direct_route(ctx)


# The words above are the line's.

_CONSTANT_NODES = (ast.Constant, ast.JoinedStr, ast.FormattedValue, ast.BinOp, ast.UnaryOp, ast.Tuple, ast.Name, ast.Load,
                   ast.Add, ast.Sub, ast.Mult, ast.USub)


def _constants(source):
    """The module-level names of `source` that are bound to a constant expression of strings and numbers, an f-string
    over the names before it among them. Constants only: an assignment whose value holds any other node, a call, an
    attribute or a subscript among them, or a name not found before it, is passed over unevaluated, and what is
    evaluated has no builtin to reach (G9 of the fix wave's re-review: the source is another repository's)."""
    found = {}
    for node in ast.parse(source).body:
        if not (isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name)):
            continue
        parts = list(ast.walk(node.value))
        if not all(isinstance(part, _CONSTANT_NODES) for part in parts):
            continue
        if not all(part.id in found for part in parts if isinstance(part, ast.Name)):
            continue
        try:
            found[node.targets[0].id] = eval(compile(ast.Expression(node.value), "<line>", "eval"),
                                             {"__builtins__": {}}, dict(found))
        except Exception:  # not a constant of the kind looked for: a string less a number, say
            continue
    return found


def test_only_a_constant_expression_of_the_source_is_evaluated_and_nothing_of_it_is_called(tmp_path):
    # G9 of the fix wave's re-review: the source read is another repository's, so no call, no attribute and no
    # builtin of an assignment is run for its value; such a name is not found, and neither is one built on it.
    marker = tmp_path / "ran"
    source = "\n".join((
        "SECONDS = 20", "WORDS = ('one ' 'two')", "LINE = WORDS + f' for {SECONDS} seconds.'", "PAIR = (SECONDS, -1.5)",
        f"MADE = open({str(marker)!r}, 'w')", "SIZE = len(WORDS)", "HOME = __import__('os').getcwd()",
        "UPPER = WORDS.upper()", "ITEM = [SECONDS][0]", "LATER = f'{SIZE} letters'", "BOTH = SIZE or SECONDS",
        "a, b = 1, 2", "def f(): return 3"))
    assert _constants(source) == {"SECONDS": 20, "WORDS": "one two", "LINE": "one two for 20 seconds.", "PAIR": (20, -1.5)}
    assert not marker.exists()


def _compiled(source, name):
    """The pattern of the module-level `name = re.compile(<a string constant>)` of `source`, adjacent literals read
    as the one text they make; None where `source` has no such line, or one with anything more, a flag among it.
    Nothing of the source is run, as for `_constants`."""
    for node in ast.parse(source).body:
        if not (isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name)
                and node.targets[0].id == name and isinstance(node.value, ast.Call)):
            continue
        call = node.value
        if (isinstance(call.func, ast.Attribute) and call.func.attr == "compile" and isinstance(call.func.value, ast.Name)
                and call.func.value.id == "re" and len(call.args) == 1 and not call.keywords
                and isinstance(call.args[0], ast.Constant) and isinstance(call.args[0].value, str)):
            return call.args[0].value
    return None


def test_a_compiled_pattern_of_the_source_is_read_as_its_text_and_nothing_of_it_is_run(tmp_path):
    marker = tmp_path / "ran"
    source = "\n".join((
        "import re", "A = re.compile(r'^(?:one:[0-9]+'", "               r'|two)$')", "B = re.compile('x', re.I)",
        f"C = re.compile(open({str(marker)!r}, 'w').name)", "D = compile('x')", "E = 'x'", "def f(): return 3"))
    assert [_compiled(source, name) for name in "ABCDEF"] == ["^(?:one:[0-9]+|two)$", None, None, None, None, None]
    assert not marker.exists()


# What the gateway reads of the director's corrected line (the conductor's 01a6eb0; C8.2, C8.3, C8.4), beyond the words
# above: the third form of a held result; the digest of the message shown for a hold, which `shape.chats.shown_digest`
# repeats; the count of a hold after a send, a hold with no kind among them, which `shape.chats.row_messages`
# repeats; which form a held result ends with; and the two refusals before any claim, which
# `executors.router.OUTCOMES` maps. A line carries them from the commit that has the third form's name.
CORRECTED_MARK = "INBOX_AFTER_SENT_HOLD_SHOWN"
CORRECTED_WORDS = {"direct_threads.py": {CORRECTED_MARK: INBOX_AFTER_SENT_HOLD_SHOWN}}
# Each a function of the file and a text that its source holds, white space folded.
CORRECTED_FUNCTIONS = {
    "direct_threads.py": (
        ("shown_digest", "return hashlib.sha256((event + '\\n' + body).encode()).hexdigest()[:16]"),
        ("held_before",
         "state IN ('held','notice') \" + (\"AND (hold IS NULL OR hold<>'not-sent') \" if sent else '')"),
        ("held_notice",
         "INBOX_AFTER_HOLD if not handed else INBOX_AFTER_SENT_HOLD_SHOWN if sent else INBOX_AFTER_HOLD_SHOWN"),
    ),
    "discord_qna.py": (
        ("answer_app", 'return refused("pane_in_mode", row, f"Q:{row[\'id\']}: " + PANE_IN_MODE)'),
        ("answer_app", 'return refused("box_card", row, f"Q:{row[\'id\']}: " + BOX_CARD_APP)'),
    ),
}


def _function(source, name):
    """The text of the module-level function `name` of `source`, each run of white space one space; None where the
    source has none. Nothing of the source is run, as for `_constants`."""
    for node in ast.parse(source).body:
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return " ".join(ast.get_source_segment(source, node).split())
    return None


def _lacking(sources):
    """What `sources`, the corrected line's files by their names, lack of what the gateway reads of that line
    (CORRECTED_WORDS, CORRECTED_FUNCTIONS), each as `<file>: <name>` with, for a function, the text looked for; an
    empty list where nothing is missing. A constant counts by its value, word for word."""
    found = []
    for name, words in CORRECTED_WORDS.items():
        constants = _constants(sources[name])
        found += [f"{name}: {word}" for word, text in words.items() if constants.get(word) != text]
    for name, functions in CORRECTED_FUNCTIONS.items():
        for function, text in functions:
            body = _function(sources[name], function)
            if body is None or " ".join(text.split()) not in body:
                found.append(f"{name}: {function}: {text}")
    return found


def corrected_sources():
    """A stand-in for the corrected line's two files, made here of nothing but what `_lacking` looks for."""
    threads = "\n".join((
        "import hashlib", f"{CORRECTED_MARK} = ({INBOX_AFTER_SENT_HOLD_SHOWN[:40]!r}",
        f"    {INBOX_AFTER_SENT_HOLD_SHOWN[40:]!r})",
        "def held_before(db, discussion, reply, sent=False):",
        "    return db.execute(\"SELECT event FROM turns WHERE state IN ('held','notice') \"",
        "                      + (\"AND (hold IS NULL OR hold<>'not-sent') \" if sent else '') + 'LIMIT 1')",
        "def shown_digest(event, body):",
        "    return hashlib.sha256((event + '\\n' + body).encode()).hexdigest()[:16]",
        "def held_notice(event, exc):",
        "    after = (INBOX_AFTER_HOLD if not handed",
        "             else INBOX_AFTER_SENT_HOLD_SHOWN if sent else INBOX_AFTER_HOLD_SHOWN)", "    return after"))
    qna = "\n".join((
        "def answer_app(row, live):", "    if pane_in_mode(live):",
        "        return refused(\"pane_in_mode\", row, f\"Q:{row['id']}: \" + PANE_IN_MODE)",
        "    if row.get('box'):",
        "        return refused(\"box_card\", row, f\"Q:{row['id']}: \" + BOX_CARD_APP)"))
    return {"direct_threads.py": threads, "discord_qna.py": qna}


def test_a_source_that_carries_the_corrected_line_lacks_nothing_and_each_thing_gone_is_named():
    # The hera test below cannot be run here, so its reading is held to a stand-in: whole, it lacks nothing; and
    # with one thing changed, a word of the form, the digest's length, the count of a hold with no kind, the form
    # chosen, or a refusal's reason, it names that thing and nothing else.
    whole = corrected_sources()
    assert _lacking(whole) == []
    changes = {
        "direct_threads.py: INBOX_AFTER_SENT_HOLD_SHOWN": ("direct_threads.py", "though that post repeats it", "x"),
        "direct_threads.py: shown_digest": ("direct_threads.py", "hexdigest()[:16]", "hexdigest()[:24]"),
        "direct_threads.py: held_before": ("direct_threads.py", "hold IS NULL OR hold<>'not-sent'", "hold<>'not-sent'"),
        "direct_threads.py: held_notice": ("direct_threads.py", "INBOX_AFTER_SENT_HOLD_SHOWN if sent", "X if sent"),
        'discord_qna.py: answer_app: return refused("pane_in_mode"': ("discord_qna.py", '"pane_in_mode", row',
                                                                      '"in_mode", row'),
        'discord_qna.py: answer_app: return refused("box_card"': ("discord_qna.py", '"box_card", row',
                                                                  '"box_open", row'),
    }
    for named, (name, old, new) in changes.items():
        assert old in whole[name]
        (lacked,) = _lacking({**whole, name: whole[name].replace(old, new)})
        assert lacked.startswith(named), (named, lacked)
    assert len(_lacking({"direct_threads.py": "A = 1", "discord_qna.py": "B = 2"})) == 6    # a line from before it


@pytest.mark.hera
def test_the_corrected_lines_words_are_the_dialog_commits_own():
    commit = os.environ.get(DIALOG_COMMIT_ENV)
    if not commit or not (CONDUCTOR / ".git").exists():
        pytest.skip(f"needs hera's conductor and {DIALOG_COMMIT_ENV}")
    sources = {name: subprocess.run(["git", "-C", str(CONDUCTOR), "show", f"{commit}:director/{name}"], check=True,
                                    capture_output=True, text=True, timeout=30).stdout
               for name in CORRECTED_FUNCTIONS}
    if CORRECTED_MARK not in sources["direct_threads.py"]:
        pytest.skip(f"the commit is from before the corrected line: it has no {CORRECTED_MARK}")
    assert _lacking(sources) == []


@pytest.mark.hera
def test_the_words_copied_here_are_the_dialog_commits_own():
    commit = os.environ.get(DIALOG_COMMIT_ENV)
    if not commit or not (CONDUCTOR / ".git").exists():
        pytest.skip(f"needs hera's conductor and {DIALOG_COMMIT_ENV}")
    for name, words in LINE_WORDS.items():
        source = subprocess.run(["git", "-C", str(CONDUCTOR), "show", f"{commit}:director/{name}"], check=True,
                                capture_output=True, text=True, timeout=30).stdout
        if "INBOX_SHOWN_AFTER" not in source and name == "direct_threads.py":
            pytest.skip("the commit is from before the recomposed line: it has no INBOX_SHOWN_AFTER")
        if "BOX_OPEN" not in source and name == "discord_qna.py":
            pytest.skip("the commit is from before AR1: it has no BOX_OPEN")
        constants = _constants(source)
        assert {word: constants.get(word) for word in words} == words, name
        if name == "direct_threads.py":
            assert f"raise ValueError('{TOO_EARLY}')" in source
        else:
            assert 'return refused("box_open", row, f"Q:{row[\'id\']}: " + BOX_OPEN)' in source


@pytest.mark.hera
def test_the_handovers_names_are_the_dialog_commits_own():
    commit = os.environ.get(DIALOG_COMMIT_ENV)
    if not commit or not (CONDUCTOR / ".git").exists():
        pytest.skip(f"needs hera's conductor and {DIALOG_COMMIT_ENV}")
    source = subprocess.run(["git", "-C", str(CONDUCTOR), "show", f"{commit}:director/direct_threads.py"], check=True,
                            capture_output=True, text=True, timeout=30).stdout
    if "APP_HANDOVER" not in source:
        pytest.skip("the commit carries no handover (C8.9)")
    constants = _constants(source)
    assert constants.get("APP_HANDOVER") is True and "turn_shown" in source
    for name in ("INBOX_AFTER_HOLD_SHOWN", "SUPERSEDED", "NOT_THIS_DISCUSSION"):   # their words are the director's
        assert isinstance(constants.get(name), str) and constants[name].strip(), name
    assert constants.get("INBOX_AFTER_HOLD") == INBOX_AFTER_HOLD                   # word for word as at 10abc17 (C8.3)
    # M4, M8 and M11 of phase 2E's whole-branch review: the director's pattern of `shown` and the gateway's are one,
    # in their text, the director's anchored, and on every name of one table. A pattern narrowed at the director's
    # review would refuse as `bad_request` a name that the gateway still hands over, and fail here first.
    theirs = _compiled(source, "APP_SHOWN")
    assert theirs == f"^(?:{SHOWN.pattern})$"
    director = re.compile(theirs)
    for name in SHOWN_GOOD + SHOWN_BAD:
        assert (director.fullmatch(name) is not None) is (SHOWN.fullmatch(name) is not None) is (name in SHOWN_GOOD), name
