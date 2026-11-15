"""Later messages and messages shown after a hold (contracts C8.3, "Later messages and messages shown after a hold";
CC-74): the rows of `surface_messages` and `shown_messages` as the reader reads them with their receipts, and the agent
messages that the shaper makes of them while the approved copy carries the marker `handover` (C8.9)."""
import dataclasses
import re
import sqlite3
from contextlib import closing

import pytest

from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import stored_message
from agent_inbox.lifecycle import close
from agent_inbox.readers.discussions import Row, read_discussions
from agent_inbox.shape.chats import shape_discussion_chat
from agent_inbox.store import get_item, put_item
from tests import test_engine_withdraw as W
from tests import test_session_chats as chats
from tests.fakes import FakeSources
from tests.helpers import discussion_store_of, make_ctx, make_discussion_db, run, set_capabilities
from tests.test_director_line import (ANSWERED, DISCUSSION, MASKED_TOKEN, NOW, OPENING, SESSION, TZ, app_event,
                                      line_store, read)

# Test helpers
D16, E16, F16 = "0123456789abcdef", "fedcba9876543210", "00112233445566ff"
LATER = "The index is rebuilt. Anything else?"
SHOWN_TEXT = "The flush is in. Shall I rebuild the index now?"
REPEATED = "Append speed it is.  Should the index\nbe rebuilt now?"     # ANSWERED, its white space otherwise
DISC_KEY, TURN_KEY, REPLY_KEY = f"disc:{DISCUSSION}", f"turn:{app_event(0)}", f"reply:{app_event(0)}"


def rows_store(tmp_path, *, later=(), shown=(), posts=(), path=None):
    """`line_store`'s store, one discussion opened at NOW - 3600 under `conv:req-1` and one turn answered ANSWERED at
    NOW - 598 under `conv:req-2`, with rows `(digest, request, context, created)` in each table and receipts
    `(key, state, message)`."""
    path = line_store(tmp_path, [], path=path)
    with closing(sqlite3.connect(path)) as db, db:
        for table, rows in (("surface_messages", later), ("shown_messages", shown)):
            for digest, request, context, created in rows:
                db.execute(f"INSERT INTO {table} VALUES (?,?,?,?,?)", (DISCUSSION, digest, request, context, created))
        for key, state, message in posts:
            db.execute("INSERT INTO posts VALUES (?,?,?,?,?,?,NULL)", (key, "100", "body", state, message, NOW - 1))
    return path


def done(kind, digest, parts=1):
    """The receipts of a post that Discord holds every part of."""
    return [(f"{kind}:{DISCUSSION}:{digest}:{i}", "done", str(1435990000000000100 + i)) for i in range(parts)]


def shaped(path, *, handover=True, now=NOW):
    discussions, turns = read_discussions(path)
    return shape_discussion_chat(SESSION, discussions, turns, session=None, positron_hosts=(), tz=TZ, now=now,
                                 handover=handover)


def row_keys(path, **kw):
    return [key for key, _ in shaped(path, **kw)[1] if key.startswith(("later:", "shown:"))]


# The reader: the rows and their receipts (C8.3, "The read" and "Only once Discord holds it").

def test_a_store_made_before_ar1_reads_as_holding_no_row(tmp_path):
    path = make_discussion_db(tmp_path / "old.sqlite3", [
        {"id": DISCUSSION, "location": "local/ingest-worker-3", "identity": {"session": SESSION}, "context": OPENING,
         "state": "active", "created": NOW - 60.0}], [], r2=True)
    (discussion,), _ = read_discussions(path)
    assert discussion.rows == ()


@pytest.mark.parametrize("posts,posted", [
    ([], False),                                                             # no receipt was ever made
    (done("later", D16), True), (done("later", D16, parts=2), True),
    (done("later", D16) + [(f"later:{DISCUSSION}:{D16}:1", "posting", None)], False),   # one part still on its way
    ([(f"later:{DISCUSSION}:{D16}:0", "done", None)], False),
    ([(f"later:{DISCUSSION}:{D16}:0", "done", "pending")], False),           # an id that is not digits
    (done("later", E16), False), (done("shown", D16), False),                # another row's receipts, the other kind's
])
def test_a_row_is_posted_only_while_every_receipt_of_it_is_done_with_a_digit_id(tmp_path, posts, posted):  # Focus 4
    path = rows_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)], posts=posts)
    (discussion,), _ = read_discussions(path)
    assert discussion.rows == (Row("later", DISCUSSION, D16, "conv:req-2", LATER, NOW - 300, posted),)


@pytest.mark.parametrize("missing,rows", [
    ("posts", (Row("later", DISCUSSION, D16, "conv:req-2", LATER, NOW - 300, False),     # no receipt can be read
               Row("shown", DISCUSSION, E16, "conv:req-7", SHOWN_TEXT, NOW - 30, False))),
    ("surface_messages", (Row("shown", DISCUSSION, E16, "conv:req-7", SHOWN_TEXT, NOW - 30, True),)),
    ("shown_messages", (Row("later", DISCUSSION, D16, "conv:req-2", LATER, NOW - 300, True),)),
])
def test_a_store_that_lacks_one_of_the_three_tables_holds_no_row_of_it_and_is_read_all_the_same(tmp_path, missing,
                                                                                                rows):
    path = rows_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)],
                      shown=[(E16, "conv:req-7", SHOWN_TEXT, NOW - 30)], posts=done("later", D16) + done("shown", E16))
    with closing(sqlite3.connect(path)) as db, db:
        db.execute(f"DROP TABLE {missing}")
    (discussion,), turns = read_discussions(path)
    assert discussion.rows == rows and [turn.event for turn in turns] == [app_event(0)]


# The shaper: the messages that the rows make (C8.3, "The message" and "An equal shown message makes none").

def test_a_posted_row_is_one_agent_message_under_its_rows_name_and_the_chat_reads_from_the_newest(tmp_path):
    path = rows_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)],
                      shown=[(E16, "conv:req-7", SHOWN_TEXT, NOW - 30)], posts=done("later", D16) + done("shown", E16))
    item, messages = shaped(path)
    by_key = dict(messages)
    assert list(by_key) == [DISC_KEY, TURN_KEY, REPLY_KEY, f"later:{DISCUSSION}:{D16}", f"shown:{DISCUSSION}:{E16}"]
    later = by_key[f"later:{DISCUSSION}:{D16}"]
    assert (later["from"], later["via"], later["text"], later["format"], later["at"], later["binding"],
            later["ask"], later["message_id"], later["delivery"]) == (
        "agent", None, LATER, "markdown", ts(NOW - 300), DISCUSSION, "Anything else?", None, None)
    assert (item["since"], item["ask"], item["chat"]["last_agent_at"], item["chat"]["quick_replies"]) == (
        ts(NOW - 30), "Shall I rebuild the index now?", ts(NOW - 30), ["Yes", "No"])


def test_without_the_marker_no_row_is_shown(tmp_path):                       # Review Focus 3
    path = rows_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)], posts=done("later", D16))
    item, messages = shaped(path, handover=False)
    assert [key for key, _ in messages] == [DISC_KEY, TURN_KEY, REPLY_KEY] and item["since"] == ts(NOW - 598)


@pytest.mark.parametrize("digest,created,state", [
    (D16, NOW - 300, None), (D16, NOW - 300, "posting"),                     # Discord holds nothing of it, or not all
    (D16, NOW - 31 * 86400, "done"),                                         # older than 30 days
    ("0123", NOW - 300, "done"),                                             # a digest out of its form names no message
])
def test_a_row_that_discord_does_not_hold_or_that_is_too_old_or_out_of_form_makes_no_message(tmp_path, digest, created,
                                                                                             state):
    posts = [] if state is None else [(f"later:{DISCUSSION}:{digest}:0", state,
                                       "1435990000000000100" if state == "done" else None)]
    assert row_keys(rows_store(tmp_path, later=[(digest, "conv:req-2", LATER, created)], posts=posts)) == []


@pytest.mark.parametrize("native,context,makes", [   # `native`, since `request` is pytest's own fixture
    ("conv:req-2", REPEATED, False),                 # the reply's request and its words, folded: the chat's last again
    ("conv:req-9", REPEATED, True),                  # the same words under another request
    ("conv:req-2", "Rebuilt. Anything else?", True), # other words under the same request
])
def test_an_equal_shown_row_makes_no_message(tmp_path, native, context, makes):                        # ruling 7
    path = rows_store(tmp_path, shown=[(E16, native, context, NOW - 30)], posts=done("shown", E16))
    assert (row_keys(path) == [f"shown:{DISCUSSION}:{E16}"]) is makes


def test_the_message_before_a_shown_row_may_be_one_of_the_rows_own_time(tmp_path):
    # "At or before": a shown row made in the reply's own second, and one in a later row's, repeat them.
    path = rows_store(tmp_path, later=[(D16, "conv:req-5", LATER, NOW - 300)],
                      shown=[(E16, "conv:req-2", ANSWERED, NOW - 598), (F16, "conv:req-5", LATER, NOW - 300)],
                      posts=done("later", D16) + done("shown", E16) + done("shown", F16))
    assert row_keys(path) == [f"later:{DISCUSSION}:{D16}"]


def test_the_message_before_a_shown_row_is_the_newest_of_its_discussion_and_only_shown_rows_collapse(tmp_path):
    a, b, c = "a" * 16, "b" * 16, "c" * 16
    path = rows_store(tmp_path,
                      later=[(D16, "conv:req-2", ANSWERED, NOW - 400),       # a later row that repeats the reply: shown
                             (F16, "conv:req-5", LATER, NOW - 300)],
                      shown=[(b, "conv:req-5", LATER, NOW - 250),            # the later row before it again: none
                             (a, "conv:req-1", OPENING, NOW - 200),          # the opening's words, but F16 is before it
                             (c, "conv:req-1", OPENING, NOW - 100)],         # the shown row before it, which made one: none
                      posts=done("later", D16) + done("later", F16) + done("shown", a) + done("shown", b) + done("shown", c))
    assert row_keys(path) == [f"later:{DISCUSSION}:{D16}", f"later:{DISCUSSION}:{F16}", f"shown:{DISCUSSION}:{a}"]


def test_a_row_takes_the_place_its_making_gives_it_and_a_reply_the_place_of_its_send(tmp_path):
    # A later row made before the reply's send, though Discord took its post after it: the chat's newest is the reply.
    path = rows_store(tmp_path, later=[(D16, "conv:req-1", LATER, NOW - 700)], posts=done("later", D16))
    item, messages = shaped(path)
    assert dict(messages)[f"later:{DISCUSSION}:{D16}"]["at"] == ts(NOW - 700)
    assert (item["since"], item["ask"]) == (ts(NOW - 598), "Should the index be rebuilt now?")


def test_a_rows_words_are_sanitized_and_compared_as_the_director_wrote_them(tmp_path):
    leaked = f"The token is {MASKED_TOKEN}. Use it?"
    path = rows_store(tmp_path, later=[(D16, "conv:req-5", leaked, NOW - 300)],
                      shown=[(E16, "conv:req-5", leaked, NOW - 30)], posts=done("later", D16) + done("shown", E16))
    item, messages = shaped(path)
    assert row_keys(path) == [f"later:{DISCUSSION}:{D16}"] and MASKED_TOKEN not in repr(item) + repr(messages)
