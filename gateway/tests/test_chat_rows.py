"""Later messages and messages shown after a hold (contracts C8.3, "Later messages and messages shown after a hold";
CC-74): the rows of `surface_messages` and `shown_messages` as the reader reads them with their receipts, and the agent
messages that the shaper makes of them while the approved copy carries the marker `handover` (C8.9)."""
import dataclasses
import hashlib
import json
import logging
import re
import sqlite3
from contextlib import closing

import pytest

from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors.conductor import _with_reply
from agent_inbox.executors.discussion import capture, routed_direct, stored_message
from agent_inbox.lifecycle import close
from agent_inbox.model import blank_message
from agent_inbox.notify import policy
from agent_inbox.readers.discussions import Row, read_discussions
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.shape import chats as shaper
from agent_inbox.shape.chats import row_messages, shape_discussion_chat
from agent_inbox.store import get_item, newest_message, put_item, put_message
from tests import test_engine_withdraw as W
from tests import test_session_chats as chats
from tests.fakes import FakeSources
from tests.helpers import (contract_section, discussion_store_of, make_ctx, make_discussion_db, run,
                           set_capabilities)
from tests.test_director_line import (ANSWERED, DISCUSSION, MASKED_TOKEN, NOW, OPENING, SESSION, TZ, app_event,
                                      line_store, read)

# Test helpers
D16, E16, F16 = "0123456789abcdef", "fedcba9876543210", "00112233445566ff"
DAY = 86400
LATER = "The index is rebuilt. Anything else?"
SHOWN_TEXT = "The flush is in. Shall I rebuild the index now?"
REPEATED = "Append speed it is.  Should the index\nbe rebuilt now?"     # ANSWERED, its white space otherwise
THREAD = "1435990000000000001"                                           # the discussion's thread
DISC_KEY, TURN_KEY, REPLY_KEY = f"disc:{DISCUSSION}", f"turn:{app_event(0)}", f"reply:{app_event(0)}"


def rows_store(tmp_path, *, later=(), shown=(), posts=(), turns=(), path=None):
    """`line_store`'s store, one discussion opened at NOW - 3600 under `conv:req-1` and one turn answered ANSWERED at
    NOW - 598 under `conv:req-2`, with rows `(digest, request, context, created)` in each table and receipts
    `(key, state, message)`, each in the discussion's thread, where the director posts for a discussion that has
    one (`publish`, `show_current`); `turns` are `line_store`'s further turns."""
    path = line_store(tmp_path, list(turns), thread=THREAD, path=path)
    with closing(sqlite3.connect(path)) as db, db:
        for table, rows in (("surface_messages", later), ("shown_messages", shown)):
            for digest, request, context, created in rows:
                db.execute(f"INSERT INTO {table} VALUES (?,?,?,?,?)", (DISCUSSION, digest, request, context, created))
        for key, state, message in posts:
            db.execute("INSERT INTO posts VALUES (?,?,?,?,?,?,NULL)", (key, THREAD, "body", state, message, NOW - 1))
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
    ([(f"later:{DISCUSSION}:{D16}:0", "posting", "1435990000000000100")], False),   # a digit id, and not `done`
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


# The message shown for a hold that followed a send, the recovery post (C8.3, "The message shown for a hold after a
# send always joins the chat"): after such a hold the director types a reply only where it names that message or a
# newer one (C8.4), so the chat must hold it, though it repeats the message before it.

HELD = app_event(1)                                                          # the turn that the director held
HELD_AT, SHOWN_AT, AFTER = NOW + 600, NOW + 602, NOW + 700                   # its row, the message shown for it, a read
UNCERTAIN = "Delivery held: the send's outcome is not known. Your reply may have reached the session."


def recovery(event, context):
    """The digest that the director gives the message it shows for the hold of the turn `event` (`show_current`),
    written out here and never taken from the shaper: the first 16 hex of SHA-256 over the event, a line feed and
    the message's words as the director wrote them."""
    return hashlib.sha256((event + "\n" + context).encode()).hexdigest()[:16]


def held_store(tmp_path, hold, *, state="held", result=UNCERTAIN, context=REPEATED, native="conv:req-2", digest=None,
               posted=True, more=()):
    """`rows_store` with the turn HELD held at HELD_AT, in `state` with `hold`, and one shown row at SHOWN_AT of
    `context` under `native`, by default the reply's request and its words, folded: under `digest`, else under the
    digest of HELD's own recovery post, its post held by Discord unless `posted` is false; `more` are further shown
    rows, each posted. The store, and the shown row's key."""
    digest = recovery(HELD, context) if digest is None else digest
    key = f"shown:{DISCUSSION}:{digest}"
    posts = done("shown", digest) if posted else [(key + ":0", "posting", None)]
    path = rows_store(tmp_path, turns=[(HELD, HELD_AT, state, hold, result)],
                      shown=[(digest, native, context, SHOWN_AT), *more],
                      posts=posts + [post for row in more for post in done("shown", row[0])])
    return path, key


@pytest.mark.parametrize("state,hold", [
    ("held", "uncertain"), ("held", "no-reply"),    # R2's two holds after a send
    ("held", None),                                 # a hold with no kind on its row counts as one, as the director counts it
    ("notice", "uncertain"),                        # a Discord turn's hold whose notice is still to post
])
def test_a_send_holds_recovery_row_makes_its_message_though_equal_to_the_one_before_it(tmp_path, state, hold):
    # A turn in `notice` is read as answered, its result as the session's reply (C8.3), so the row is given none here:
    # the message before the shown row is then the reply that it repeats, as for the held ones.
    path, key = held_store(tmp_path, hold, state=state, result=None if state == "notice" else UNCERTAIN)
    item, messages = shaped(path, now=AFTER)
    assert [k for k, _ in messages if k.startswith("shown:")] == [key]       # once, and under its own name
    shown = dict(messages)[key]
    assert (shown["from"], shown["text"], shown["at"], shown["binding"]) == ("agent", REPEATED, ts(SHOWN_AT), DISCUSSION)
    assert (item["since"], item["chat"]["last_agent_at"]) == (ts(SHOWN_AT), ts(SHOWN_AT))   # the chat ends with it


@pytest.mark.parametrize("case", ["not-sent", "another-digest", "another-discussion", "not-held"])
def test_an_equal_shown_row_that_is_no_send_holds_recovery_post_still_makes_none(tmp_path, case):
    # The exception is the recovery post's alone, by its digest and by its turn: a hold before which nothing was typed
    # keeps the rule (a reply that waited behind it is bound to the message it names, C8.4); so does a shown row of
    # any other digest, though a send hold stands; one whose digest is of a turn of another discussion; and one whose
    # turn is not held.
    path, key = held_store(tmp_path, "not-sent" if case == "not-sent" else "uncertain",
                           state="waiting" if case == "not-held" else "held",
                           digest=E16 if case == "another-digest" else None)
    (discussion,), turns = read_discussions(path)
    if case == "another-discussion":
        turns = [dataclasses.replace(turn, discussion="0f" * 12) if turn.event == HELD else turn for turn in turns]
    assert row_messages(discussion, turns, AFTER) == []


def test_a_hold_with_no_kind_on_its_row_is_read_as_none_and_counts_as_a_hold_after_a_send(tmp_path):
    # The director's own count (`held_before` with `sent`, at 01a6eb0): `hold IS NULL OR hold<>'not-sent'`, the first
    # half written out because in SQL `hold<>'not-sent'` is not true of NULL. The gateway compares in Python, where
    # the reader gives a NULL as None and None is other than `not-sent`: so a hold from before R2's column, whose
    # row has no kind, counts, in a store that has the column and in one that lacks it, which reads it as NULL.
    path, key = held_store(tmp_path, None)
    for lacks_the_column in (False, True):
        if lacks_the_column:
            with closing(sqlite3.connect(path)) as db, db:
                db.execute("ALTER TABLE turns DROP COLUMN hold")
        _, turns = read_discussions(path)
        assert [(turn.state, turn.hold) for turn in turns if turn.event == HELD] == [("held", None)]
        assert row_keys(path, now=AFTER) == [key]


def test_a_recovery_row_that_repeats_nothing_makes_its_message_once(tmp_path):
    path, key = held_store(tmp_path, "uncertain", context=SHOWN_TEXT, native="conv:req-7")
    assert [k for k, _ in shaped(path, now=AFTER)[1] if k.startswith(("later:", "shown:"))] == [key]


def test_a_recovery_row_stands_before_a_later_shown_row_that_repeats_it(tmp_path):
    # It made a message, so it is the message before the next shown row: one of a later hold that repeats it makes
    # none, and the chat ends with the recovery post, which a reply may name.
    path, key = held_store(tmp_path, "uncertain", more=[(E16, "conv:req-2", REPEATED, SHOWN_AT + 100)])
    assert row_keys(path, now=SHOWN_AT + 200) == [key]


@pytest.mark.parametrize("posted,now", [(False, AFTER), (True, SHOWN_AT + 30 * DAY + 60)])
def test_a_recovery_row_that_discord_does_not_hold_or_that_is_too_old_makes_no_message(tmp_path, posted, now):
    # "Only once Discord holds it" and the 30 days are every row's: the director counts the post as a question that a
    # reply may name only once every part of it is done.
    path, _ = held_store(tmp_path, "uncertain", posted=posted)
    assert row_keys(path, now=now) == []


def test_the_recovery_posts_digest_is_the_directors(tmp_path):
    # C8.3 states the formula, and the shaper's is that one: over the event and the words as the director wrote
    # them, before the sanitizer, in UTF-8.
    leaked = f"The token is {MASKED_TOKEN} \u2014 use it?"
    assert shaper.shown_digest(HELD, leaked) == recovery(HELD, leaked) != recovery(HELD, shaper.sanitize(leaked))
    assert re.fullmatch(r"[0-9a-f]{16}", shaper.shown_digest(HELD, leaked))
    assert "sha256(event + \"\\n\" + context)" in contract_section("8.3")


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


@pytest.mark.parametrize("later,repeated_at", [(False, NOW - 600), (True, NOW - 300)])
def test_a_shown_row_is_judged_against_the_message_before_it_whatever_that_messages_age(tmp_path, later, repeated_at):
    # S3 of the whole-branch review: the reply's turn, or the later row, that a shown row repeats passes its 30 days
    # before the row does. The row is still the chat's last message again, and what is 30 days old makes none.
    rows = ({"later": [(D16, "conv:req-5", LATER, NOW - 300)], "shown": [(E16, "conv:req-5", LATER, NOW + 602)],
             "posts": done("later", D16) + done("shown", E16)} if later else
            {"shown": [(E16, "conv:req-2", REPEATED, NOW + 602)], "posts": done("shown", E16)})
    path = rows_store(tmp_path, **rows)
    assert row_keys(path, now=NOW + 700) == ([f"later:{DISCUSSION}:{D16}"] if later else [])
    assert row_keys(path, now=repeated_at + 30 * DAY + 60) == []


def test_a_shown_row_that_made_a_message_long_ago_still_stands_before_the_one_that_repeats_it(tmp_path):   # S3
    a = "a" * 16
    path = rows_store(tmp_path, posts=done("shown", a) + done("shown", E16),
                      shown=[(a, "conv:req-7", SHOWN_TEXT, NOW - 30), (E16, "conv:req-7", SHOWN_TEXT, NOW + 602)])
    assert row_keys(path, now=NOW + 700) == [f"shown:{DISCUSSION}:{a}"]
    assert row_keys(path, now=NOW - 30 + 30 * DAY + 60) == []


def sanitized(monkeypatch):
    """The texts that the chat shaper hands the sanitizer from here on, each call's in turn."""
    texts = []
    real = shaper.sanitize
    monkeypatch.setattr(shaper, "sanitize", lambda text: texts.append(text) or real(text))
    return texts


def test_a_discussion_with_no_shown_row_inside_the_30_days_has_none_of_its_replies_read(tmp_path, monkeypatch):
    # R1 of the fix wave's return: since S3 the candidates are not cut at the 30 days, and a discussion that ever had
    # a shown row had every reply of its history sanitized at each read of its rows. A shown row past the 30 days
    # can only be the message before a later shown row, so with none inside them no reply is read at all.
    path = rows_store(tmp_path, shown=[(E16, "conv:req-7", SHOWN_TEXT, NOW + 602)],
                      later=[(D16, "conv:req-5", LATER, NOW - 300), (F16, "conv:req-6", LATER, NOW + 20 * DAY)],
                      posts=done("later", D16) + done("later", F16) + done("shown", E16))
    (discussion,), turns = read_discussions(path)
    texts = sanitized(monkeypatch)
    aged = row_messages(discussion, turns, NOW + 602 + 30 * DAY + 60)
    assert [(row.kind, row.digest) for row in aged] == [("later", F16)] and texts == []
    within = row_messages(discussion, turns, NOW + 700)      # the shown row inside them: judged against the replies
    assert [(row.kind, row.digest) for row in within] == [("later", D16), ("shown", E16), ("later", F16)]
    assert texts == [ANSWERED]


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


# The engine: when a row's message is stored, when the chat is shaped again, when it comes back, and when its
# discussion counts (C8.3, "The message" and "When the chat is shaped again"); and rule 5's known requests (C1.8).

CHAT_ID = f"chat:{SESSION}"
HANDOVER = Capabilities(r1=True, r2=True, handover=True)


def rows_ctx(tmp_path, *, handover=True, **rows):
    """`tests.test_session_chats.setup`'s context over `rows_store`'s store, and an engine that has read nothing."""
    ctx, _ = chats.setup(tmp_path)
    store = discussion_store_of(ctx.cfg, tmp_path)
    store.unlink()
    rows_store(tmp_path, path=store, **rows)
    if handover:
        set_capabilities(ctx, HANDOVER)
    return ctx, store, Engine(ctx, None)


def post_done(store, key):
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE posts SET state = 'done', message = '1435990000000000200' WHERE key = ?", (key,))


def keys(ctx):
    return [row["source_key"] for row in ctx.db.execute(
        "SELECT source_key FROM messages WHERE chat_id = ? ORDER BY at, seq", (CHAT_ID,))]


def test_a_rows_message_joins_the_chat_at_the_first_tick_that_reads_its_last_receipt_done(tmp_path):   # Review Focus 4
    key = f"later:{DISCUSSION}:{D16}"
    ctx, store, engine = rows_ctx(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)],
                                  posts=[(key + ":0", "done", "1435990000000000100"), (key + ":1", "posting", None)])
    read(ctx, engine, store, NOW)
    before = get_item(ctx.db, CHAT_ID)
    assert key not in keys(ctx) and before["ask"] == "Should the index be rebuilt now?"
    post_done(store, key + ":1")
    read(ctx, engine, store, NOW + 5)
    stored, after = stored_message(ctx.db, key), get_item(ctx.db, CHAT_ID)
    assert keys(ctx)[-1] == key and re.fullmatch(r"m-[1-9][0-9]*", stored["message_id"]) and stored["rev"] == 1
    assert (after["ask"], after["since"]) == ("Anything else?", ts(NOW - 300))
    assert after["display_digest"] != before["display_digest"]              # a notification of the earlier ask is refused
    read(ctx, engine, store, NOW + 10)
    assert stored_message(ctx.db, key)["seq"] == stored["seq"]              # stored once


def test_the_marker_gained_shapes_the_chat_again_and_the_marker_lost_takes_no_stored_message_away(tmp_path):
    key = f"later:{DISCUSSION}:{D16}"
    ctx, store, engine = rows_ctx(tmp_path, handover=False, later=[(D16, "conv:req-2", LATER, NOW - 300)],
                                  posts=done("later", D16))
    read(ctx, engine, store, NOW)
    assert key not in keys(ctx)
    set_capabilities(ctx, HANDOVER)
    read(ctx, engine, store, NOW + 5)                                       # the store did not move: the marker did
    assert key in keys(ctx)
    set_capabilities(ctx, Capabilities(r1=True, r2=True))
    read(ctx, engine, store, NOW + 10)
    # The stored message stays, and the chat reads from the newest of its discussion's own again, as a copy without
    # the marker read it before the phase (the plan's decision 7; R2 of the fix wave's return).
    assert key in keys(ctx) and newest_message(ctx.db, CHAT_ID, "agent")[0] == key
    assert reads_from(ctx) == ("Should the index be rebuilt now?", [], ts(NOW - 598), ts(NOW - 598))


def test_a_rows_message_brings_the_chat_back_only_when_it_is_the_chats_newest_agent_message(tmp_path):  # Review Focus 5
    old, new = f"later:{DISCUSSION}:{D16}", f"shown:{DISCUSSION}:{E16}"
    asked = "The flush is in. Where should the index be rebuilt?"   # it comes back only where it asks (rule 11)
    ctx, store, engine = rows_ctx(tmp_path, later=[(D16, "conv:req-1", LATER, NOW - 700)],
                                  shown=[(E16, "conv:req-7", asked, NOW - 30)],
                                  posts=[(old + ":0", "posting", None), (new + ":0", "posting", None)])
    read(ctx, engine, store, NOW)
    put_item(ctx.db, close(get_item(ctx.db, CHAT_ID), "done_for_now", "done_for_now", NOW + 1, TZ), NOW + 1, ctx.tag_key)
    post_done(store, old + ":0")
    read(ctx, engine, store, NOW + 5)       # a row from before the chat's last message: its own place, nothing back
    assert old in keys(ctx) and get_item(ctx.db, CHAT_ID)["state"] == "done_for_now"
    post_done(store, new + ":0")
    read(ctx, engine, store, NOW + 10)
    back = get_item(ctx.db, CHAT_ID)
    assert (back["state"], back["stream"] is not None, back["since"]) == ("open", True, ts(NOW - 30))


@pytest.mark.parametrize("context,moved", [(ANSWERED, False), (REPEATED, True)])
def test_a_recovery_message_is_stored_once_brings_a_closed_chat_back_and_notifies_by_no_rule_of_its_own(tmp_path, context,
                                                                                                    moved):
    # What the message that now appears does besides (C8.3, "The message shown for a hold after a send always joins
    # the chat"). It is an agent's new message as any row's is: stored once, the chat reading from it, and a chat
    # done for now coming back unread (section 7.3). The notifier knows no message, only the item (C7.8): a
    # discussion's chat is blocking by nothing of its own, so the chat takes no arrival for it, and one that a
    # declaration made notify has its one row already; and the card of an item changes with its display digest
    # alone (C5.1), which covers the ask and not `since`, so the same words move nothing, and words that differ in
    # their white space move the ask as any newest agent message's do.
    digest = recovery(HELD, context)
    key = f"shown:{DISCUSSION}:{digest}"
    ctx, store, engine = rows_ctx(tmp_path, turns=[(HELD, HELD_AT, "held", "uncertain", UNCERTAIN)],
                                  shown=[(digest, "conv:req-2", context, SHOWN_AT)],
                                  posts=[(key + ":0", "posting", None)])
    read(ctx, engine, store, AFTER)
    before = get_item(ctx.db, CHAT_ID)
    assert key not in keys(ctx) and before["since"] == ts(NOW - 598)
    done_for_now(ctx, AFTER + 1)
    post_done(store, key + ":0")
    read(ctx, engine, store, AFTER + 5)
    stored, after = stored_message(ctx.db, key), get_item(ctx.db, CHAT_ID)
    assert keys(ctx)[-1] == key and newest_message(ctx.db, CHAT_ID, "agent")[0] == key and stored["rev"] == 1
    assert (after["state"], after["stream"], after["since"]) == ("open", "rest", ts(SHOWN_AT))
    assert (after["display_digest"] != before["display_digest"]) is moved
    assert (after["ask"] != before["ask"]) is moved and after["chat"]["binding"] == before["chat"]["binding"]
    assert policy.level_of(after) is None
    policy.note_arrivals(ctx.db, AFTER + 5)
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0] == 0
    read(ctx, engine, store, AFTER + 10)
    assert keys(ctx).count(key) == 1 and stored_message(ctx.db, key)["seq"] == stored["seq"]   # stored once


# The chat's newest agent message is the newest that the store holds of any source (C8.3, "When the chat is shaped
# again"; ruling 22 of phase 2E): a prose question's page and a reply of the direct route stand in a discussion's
# chat too, and the shaper sees neither.

PROSE = "The flush is slow on the old disks.\n\nShall I move it to the new host?"
PROSE_ASK = "Shall I move it to the new host?"
SEND_KEY = "reply:send:5f0e1d2c-3b4a-4c5d-8e6f-7a8b9c0d1e2f"


def done_for_now(ctx, at):
    put_item(ctx.db, close(get_item(ctx.db, CHAT_ID), "done_for_now", "done_for_now", at, TZ), at, ctx.tag_key)


def paged(ctx, engine, store, now, number, *questions):
    """`read`, with the scanner's pass `number` that pages `questions` as SESSION's, the session idle at its prompt,
    so that a question of it is prose and joins its chat (CC-9)."""
    raw = {**chats.RAW_PASS, "timestamp": f"2026-11-07T14:{20 + number}:40", "questions": list(questions),
           "completed_at": f"2026-11-07T14:{20 + number}:50", "stalled_sessions": [], "steward_alerts": [],
           "errors": [], "actions": [], "session_ids": {"local/ingest-worker-3": SESSION}}
    sessions = ctx.catalog.sessions()
    sessions = {**sessions, SESSION: dataclasses.replace(sessions[SESSION], substate="idle-at-empty-prompt")}
    ctx.clock.t = now
    engine.sources = FakeSources(now=now, router_rows=[], discussions=read_discussions(store), stewards={},
                                 sessions=sessions, hosts=ctx.catalog.hosts(), state_changed=True,
                                 state=StateView(number, parse_pass(raw, "America/Los_Angeles"), {}, {}))
    run(engine.tick())


def a_message_of_another_source(ctx, engine, store, source, at, key=SEND_KEY):
    """The chat given a newest agent message that the shaper never sees, at `at`: with `prose`, a prose question that
    the scanner pages, folded by the engine's own tick; with `send`, a reply of the direct route as its executor
    stores one under `key`, the message and the chat that reads from it (`_with_reply`). Its source key."""
    if source == "prose":
        paged(ctx, engine, store, at, 1, {"where": "local/ingest-worker-3", "status": "waiting", "question": PROSE})
        return newest_message(ctx.db, CHAT_ID, "agent")[0]
    reply = {**blank_message(CHAT_ID, None, "agent", ts(at)), "text": PROSE, "format": "markdown", "ask": PROSE_ASK}
    chat = get_item(ctx.db, CHAT_ID)
    put_item(ctx.db, _with_reply(chat, reply, "john", bring_back=True), at, ctx.tag_key)
    put_message(ctx.db, reply, at, key, False)
    return key


def reads_from(ctx):
    item = get_item(ctx.db, CHAT_ID)
    return item["ask"], item["chat"]["quick_replies"], item["chat"]["last_agent_at"], item["since"]


@pytest.mark.parametrize("source", ["prose", "send"])
def test_a_chat_shaped_again_still_reads_from_its_newest_agent_message_of_another_source(tmp_path, source):
    # The parked finding of Task 4, its wider root: the shaper's newest is the newest of the discussion's messages
    # alone, and a reshape wrote its ask, chips and time over a newer prose page's or direct-route reply's.
    row = f"later:{DISCUSSION}:{D16}"
    ctx, store, engine = rows_ctx(tmp_path, later=[(D16, "conv:req-1", LATER, NOW + 100)],
                                  posts=[(row + ":0", "posting", None)])
    read(ctx, engine, store, NOW)
    assert reads_from(ctx) == ("Should the index be rebuilt now?", [], ts(NOW - 598), ts(NOW - 598))
    key = a_message_of_another_source(ctx, engine, store, source, NOW + 50)
    theirs = (PROSE_ASK, ["Yes", "No"], ts(NOW + 50), ts(NOW + 50))
    assert key not in (DISC_KEY, REPLY_KEY) and reads_from(ctx) == theirs
    risk = get_item(ctx.db, CHAT_ID)["risk"]
    read(ctx, Engine(ctx, None), store, NOW + 60)                           # a restart: the chat is shaped again
    after = get_item(ctx.db, CHAT_ID)
    assert reads_from(ctx) == theirs and after["risk"] == risk and newest_message(ctx.db, CHAT_ID, "agent")[0] == key
    assert (after["chat"]["route"], after["chat"]["binding"]) == ("discussion", DISCUSSION)   # the shaper's still
    post_done(store, row + ":0")                                            # a message of the discussion's after it
    read(ctx, engine, store, NOW + 110)
    assert reads_from(ctx) == ("Anything else?", [], ts(NOW + 100), ts(NOW + 100))


@pytest.mark.parametrize("source", ["prose", "send"])
def test_without_the_marker_a_chat_shaped_again_reads_from_its_discussions_newest_as_before_the_phase(tmp_path, source):
    # R2 of the fix wave's return: a copy without the handover behaves as before the phase. There a reply under a
    # prose page's chips is still submitted to the discussion and typed under its newest question (the 20 s path),
    # so the page's chips never stand at all. Its ask and its time do, for as long as the page is the chat's newest
    # message (the coordinator's ruling of 2026-12-04 on J132): one row, one reading, changed only by a newer
    # message, where it used to read the page's until the next shaping and its discussion's older one after.
    ctx, store, engine = rows_ctx(tmp_path, handover=False)
    read(ctx, engine, store, NOW)
    ours = reads_from(ctx)
    assert ours == ("Should the index be rebuilt now?", [], ts(NOW - 598), ts(NOW - 598))
    key = a_message_of_another_source(ctx, engine, store, source, NOW + 50)
    theirs = (PROSE_ASK, ["Yes", "No"], ts(NOW + 50), ts(NOW + 50))
    paged = (PROSE_ASK, [], ts(NOW + 50), ts(NOW + 50))
    assert reads_from(ctx) == (theirs if source == "send" else paged)      # the send's is its executor's own write
    read(ctx, Engine(ctx, None), store, NOW + 60)                           # a restart: the chat is shaped again
    assert reads_from(ctx) == (ours if source == "send" else paged)
    assert newest_message(ctx.db, CHAT_ID, "agent")[0] == key
    set_capabilities(ctx, HANDOVER)                                         # the marker gained shapes it once more
    read(ctx, engine, store, NOW + 65)
    assert reads_from(ctx) == theirs


def test_a_shaped_message_that_is_the_chats_newest_is_read_as_it_is_now_shaped(tmp_path):
    # The store's newest agent message is the reply, which the shaper makes again with other words: the chat reads
    # from the shaping, never from the message as the store held it before this write.
    ctx, store, engine = rows_ctx(tmp_path)
    read(ctx, engine, store, NOW)
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE turns SET result = 'Append speed it is. Shall I rebuild the index now?'")
    read(ctx, engine, store, NOW + 5)
    assert newest_message(ctx.db, CHAT_ID, "agent")[0] == REPLY_KEY
    assert reads_from(ctx) == ("Shall I rebuild the index now?", ["Yes", "No"], ts(NOW - 598), ts(NOW - 598))


@pytest.mark.parametrize("source", ["prose", "send"])
def test_a_rows_message_older_than_a_message_of_another_source_brings_no_chat_back_and_changes_no_ask(tmp_path, source):
    # The parked finding of Task 4 (the task review's probe): a row newer than every message of its discussion,
    # and older than a message that the chat holds from another source, is not the chat's newest agent message.
    key = f"later:{DISCUSSION}:{D16}"
    ctx, store, engine = rows_ctx(tmp_path, later=[(D16, "conv:req-1", LATER, NOW - 300)],
                                  posts=[(key + ":0", "posting", None)])
    read(ctx, engine, store, NOW)
    other = a_message_of_another_source(ctx, engine, store, source, NOW + 50)
    theirs = reads_from(ctx)
    done_for_now(ctx, NOW + 51)
    post_done(store, key + ":0")
    read(ctx, engine, store, NOW + 60)
    assert key in keys(ctx) and newest_message(ctx.db, CHAT_ID, "agent")[0] == other
    assert get_item(ctx.db, CHAT_ID)["state"] == "done_for_now" and reads_from(ctx) == theirs


def test_of_two_messages_at_one_time_the_chats_newest_is_the_one_the_store_took_last(tmp_path):
    # `store.newest_message`'s own order, `at` and then `seq`: a row's message stored after a message of another
    # source at the same time is the chat's newest and brings it back; one stored before it is not.
    key, again = f"later:{DISCUSSION}:{D16}", SEND_KEY[:-1] + "0"
    later = "The index is rebuilt. What should it be checked against?"  # it asks, so the chat comes back (rule 11)
    ctx, store, engine = rows_ctx(tmp_path, later=[(D16, "conv:req-1", later, NOW + 50)],
                                  posts=[(key + ":0", "posting", None)])
    read(ctx, engine, store, NOW)
    a_message_of_another_source(ctx, engine, store, "send", NOW + 50)
    done_for_now(ctx, NOW + 51)
    post_done(store, key + ":0")
    read(ctx, engine, store, NOW + 60)
    assert newest_message(ctx.db, CHAT_ID, "agent")[0] == key
    assert get_item(ctx.db, CHAT_ID)["state"] == "open"
    assert reads_from(ctx)[0] == "What should it be checked against?"
    a_message_of_another_source(ctx, engine, store, "send", NOW + 50, key=again)    # and now the other way round
    done_for_now(ctx, NOW + 61)
    read(ctx, Engine(ctx, None), store, NOW + 90)
    assert newest_message(ctx.db, CHAT_ID, "agent")[0] == again
    assert get_item(ctx.db, CHAT_ID)["state"] == "done_for_now" and reads_from(ctx)[0] == PROSE_ASK


def test_known_gap_r3_a_turns_reply_joins_the_chat_before_a_direct_reply_that_the_session_wrote_earlier(tmp_path):
    # A KNOWN GAP, not a rule (R3 of the fix wave's return, not built; the re-reviewer's probe B, kept to name it).
    # A turn's reply stands at its turn's send, and a reply of the direct route at the time its poll stored it. So
    # a turn typed after the session wrote that reply and before the gateway polled it has its own reply, the
    # session's latest words, listed BEFORE the direct route's. The chat then reads from the older message, a tap
    # under it names that message, the capture is of the direct route's kind, and the bare word is typed at a
    # session whose latest message is the turn's reply. Nothing at the send checks that the session still stands
    # at the named message: the send's row keeps no name of it, and a prose question's page keeps no request.
    ctx, store, engine = rows_ctx(tmp_path)
    read(ctx, engine, store, NOW)
    event = app_event(1)
    with closing(sqlite3.connect(store)) as db, db:     # a turn typed at NOW + 10, still waiting for its reply
        db.execute("INSERT INTO turns (event, discussion, body, prompt, state, baseline, send, created, result, wait, "
                   "wait_at, sent_at, hold) VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL,?,NULL)",
                   (event, DISCUSSION, "Go on.", "prompt", "waiting", "{}", "{}", NOW + 9, None, NOW + 10))
        db.execute("INSERT INTO turn_requests VALUES (?,?)", (event, "conv:req-9"))
    read(ctx, engine, store, NOW + 12)
    other = a_message_of_another_source(ctx, engine, store, "send", NOW + 50)     # an earlier send's reply, polled late
    done_for_now(ctx, NOW + 51)
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE turns SET state = 'done', result = 'Done. Shall I also vacuum the tables?' WHERE event = ?",
                   (event,))
    read(ctx, engine, store, NOW + 60)
    assert keys(ctx)[-2:] == [f"reply:{event}", other] and newest_message(ctx.db, CHAT_ID, "agent")[0] == other
    assert stored_message(ctx.db, f"reply:{event}")["ask"] == "Shall I also vacuum the tables?"  # the session's latest
    # Before J93 the reply brought the chat back, whatever the older message asked. A chat now comes back only where
    # its newest agent message, by its place, needs his own words or answers him (C1.8's rule 11), and that message
    # is the older one, a yes or no of no send that the store knows: the gap keeps the answer to his own turn out.
    assert get_item(ctx.db, CHAT_ID)["state"] == "done_for_now"
    assert reads_from(ctx) == (PROSE_ASK, ["Yes", "No"], ts(NOW + 50), ts(NOW + 50))        # under the older question
    captured = capture(ctx.db, CHAT_ID, DISCUSSION, True, stored_message(ctx.db, other)["message_id"])
    assert captured == {"shown": "other", "shown_kind": "not_directors"} and routed_direct(ctx.db, captured)


@pytest.mark.parametrize("source", ["prose", "send"])
def test_a_shown_row_collapses_only_onto_a_message_of_its_discussions_own(tmp_path, source):
    # Ruling 7's words, "the director-side message before it" (ruling 24 of phase 2E): the chat's last message is a
    # prose question's, or a reply of the direct route, and the session's current message after a hold has its very
    # words. The director holds no such message, so the shown one is made: the chat then ends with a message that a
    # reply can be bound to, and that reply is the discussion's.
    key = f"shown:{DISCUSSION}:{E16}"
    ctx, store, engine = rows_ctx(tmp_path, shown=[(E16, "conv:req-7", PROSE, NOW + 80)],
                                  posts=[(key + ":0", "posting", None)])
    read(ctx, engine, store, NOW)
    other = a_message_of_another_source(ctx, engine, store, source, NOW + 50)
    assert stored_message(ctx.db, other)["text"] == PROSE and key not in keys(ctx)
    post_done(store, key + ":0")
    read(ctx, engine, store, NOW + 90)
    assert keys(ctx)[-2:] == [other, key] and stored_message(ctx.db, key)["text"] == PROSE
    assert reads_from(ctx) == (PROSE_ASK, ["Yes", "No"], ts(NOW + 80), ts(NOW + 80))


@pytest.mark.parametrize("later,repeated_at", [(False, NOW - 600), (True, NOW - 300)])
def test_a_collapsed_shown_row_brings_no_closed_chat_back_once_the_message_it_repeats_is_30_days_old(tmp_path, later,
                                                                                                     repeated_at):
    # S3 of the whole-branch review, at the engine: John answered 20 minutes after the reply and the director held
    # that turn and showed the session's current message, the reply again (or a later message again). Thirty days
    # on, between the repeated message's 30 days and the row's, the gateway restarts and shapes the chat anew.
    key = f"shown:{DISCUSSION}:{E16}"
    rows = ({"later": [(D16, "conv:req-5", LATER, NOW - 300)], "shown": [(E16, "conv:req-5", LATER, NOW + 602)],
             "posts": done("later", D16) + done("shown", E16)} if later else
            {"shown": [(E16, "conv:req-2", REPEATED, NOW + 602)], "posts": done("shown", E16)})
    ctx, store, engine = rows_ctx(tmp_path, turns=[(app_event(1), NOW + 600, "held", "not-sent", "Held.")], **rows)
    read(ctx, engine, store, NOW + 700)
    held = keys(ctx)
    assert key not in held and (f"later:{DISCUSSION}:{D16}" in held) is later
    put_item(ctx.db, close(get_item(ctx.db, CHAT_ID), "done_for_now", "done_for_now", NOW + 701, TZ), NOW + 701,
             ctx.tag_key)
    read(ctx, Engine(ctx, None), store, repeated_at + 30 * DAY + 60)        # a restart: nothing remembered
    assert keys(ctx) == held and get_item(ctx.db, CHAT_ID)["state"] == "done_for_now"


@pytest.mark.parametrize("handover,state,registered", [(True, "done", True), (True, "posting", False),
                                                       (False, "done", False)])
def test_a_discussion_past_30_days_counts_by_the_newest_of_its_rows_that_make_a_message(tmp_path, handover, state,
                                                                                        registered):
    key = f"later:{DISCUSSION}:{D16}"
    ctx, store, engine = rows_ctx(tmp_path, handover=handover, later=[(D16, "conv:req-1", LATER, NOW - 86400)],
                                  posts=[(key + ":0", state, "1435990000000000100" if state == "done" else None)])
    with closing(sqlite3.connect(store)) as db, db:     # a surface 40 days old, with no turn since
        db.execute("UPDATE discussions SET created = ?", (NOW - 40 * 86400,))
        db.execute("DELETE FROM turns")
    read(ctx, engine, store, NOW)
    assert (get_item(ctx.db, CHAT_ID) is not None) is registered
    assert keys(ctx) == ([DISC_KEY, key] if registered else [])


def test_a_tick_over_an_aged_discussion_that_once_had_a_shown_row_sanitizes_none_of_its_replies(tmp_path, monkeypatch):
    # R1 of the fix wave's return, at the engine: the 30 days' third term is read at every tick, on the event loop,
    # for each discussion past them, and the director deletes no discussion and no turn. The sanitizer's calls are
    # counted, not the clock.
    key = f"shown:{DISCUSSION}:{E16}"
    ctx, store, engine = rows_ctx(tmp_path, shown=[(E16, "conv:req-7", SHOWN_TEXT, NOW - 35 * DAY)],
                                  posts=done("shown", E16))
    with closing(sqlite3.connect(store)) as db, db:     # a surface 40 days old, its one turn answered 39 days ago
        db.execute("UPDATE discussions SET created = ?", (NOW - 40 * DAY,))
        db.execute("UPDATE turns SET created = ?, sent_at = ?", (NOW - 39 * DAY, NOW - 39 * DAY + 2))
    texts = sanitized(monkeypatch)
    read(ctx, engine, store, NOW)
    read(ctx, engine, store, NOW + 5)
    assert get_item(ctx.db, CHAT_ID) is None and key not in keys(ctx) and texts == []


def test_a_discussion_whose_rows_cannot_be_read_counts_by_none_of_them_and_the_tick_goes_on(tmp_path, caplog):
    # The 30 days' third term reads the rows before any chat is shaped: a row out of its form stops no other chat.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    set_capabilities(ctx, HANDOVER)
    other = "d4e5f6a7-1794010001"
    row = Row("later", W.DISCUSSION.id, None, "native:r9", "One more thing.", W.T0 - 100, True)   # no digest at all
    old = dataclasses.replace(W.DISCUSSION, created=W.T0 - 40 * 86400, rows=(row,))
    sound = dataclasses.replace(W.DISCUSSION, id="0f" * 12, identity={"session": other})
    run(Engine(ctx, FakeSources(now=W.T0, router_rows=[], stewards={}, discussions=([old, sound], []))).tick())
    assert get_item(ctx.db, W.CHAT) is None and get_item(ctx.db, f"chat:{other}")["state"] == "open"
    events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [(e["item"], e["error"]) for e in events if e["event"] == "shape.failed"] == [(W.CHAT, "typeerror")]


@pytest.mark.parametrize("handover,posted,observed,state", [
    (True, True, "native:r9", "open"),                  # a later message's request, which no discussion and no turn owns
    (True, False, "native:r9", "open"),                 # counted before Discord holds its post too
    (True, True, "native:r8", "resolved_elsewhere"),    # a request that no row has: the pane's
    (False, True, "native:r9", "resolved_elsewhere"),   # without the marker no row counts, as at 10abc17
])
def test_rule_5_counts_the_request_of_every_row_while_the_copy_carries_the_marker(tmp_path, handover, posted, observed,
                                                                                  state):                # Review Focus 5
    ctx = make_ctx(tmp_path)
    if handover:
        set_capabilities(ctx, HANDOVER)
    # The later message asks, so that only rule 5 judges the chat: one that only reports leaves by C1.8's rule 11.
    row = Row("later", W.DISCUSSION.id, D16, "native:r9", "One more thing: which lane is next?", W.T0 - 100, posted)
    discussion = dataclasses.replace(W.DISCUSSION, rows=(row,))
    turns = [W.turn("1435990000000000000", W.T0 - 3000, "native:r2")]

    def sources(now, seen=None):
        read = {"outcome": "completed", "state": {"observed_request_id": seen}, "pending_questions": []}  # at rest
        return FakeSources(now=now, router_rows=[], stewards={}, discussions=([discussion], turns),
                           question=None if seen is None else read)
    engine = Engine(ctx, sources(W.T0))
    run(engine.tick())                                  # the chat's first sight: no read yet
    engine.sources = sources(W.slot_after(W.CHAT, W.T0), observed)
    run(engine.tick())
    item = get_item(ctx.db, W.CHAT)
    assert item["state"] == state and (state == "open" or item["reason"]["code"] == "answered_in_pane")
