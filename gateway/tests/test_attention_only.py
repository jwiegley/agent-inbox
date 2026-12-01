# gateway/tests/test_attention_only.py
"""What the gateway reads of the director's stores once the director keeps its main channel for cards (the
conductor's 6f71f03, `[conductor.discord] attention_only`; contracts C1.2, C8.3, C8.4, C8.10): a discussion that
lived in the main channel is moved to a thread at its next publish, and its output is posted again there under
receipts whose key gains `:destination:<channel>`.

The stores below are written with the statements of the director's own code at 6f71f03, `director/direct_threads.py`:
`publish`'s flip, its claim, its thread and its opening, `post`'s key for an output made again in another channel,
`post_later_messages` and `show_current`. Nothing of the director is run, and no file of it is read."""
import itertools
import json
import sqlite3
from contextlib import closing

import pytest

from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import SHOWN, name_of
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.discussions import Row, read_discussions
from agent_inbox.readers.routerstore import table_columns
from agent_inbox.readers.scanstate import dedupe_key, parse_pass, parse_view
from agent_inbox.routercopy import schema_drift
from agent_inbox.shape import chats as shaper
from agent_inbox.shape.chats import shape_discussion_chat
from agent_inbox.store import get_item, newest_message
from tests import test_session_chats as chats
from tests.helpers import discussion_store_of, set_capabilities
from tests.test_director_line import (ANSWERED, DISCUSSION, LINE_STORE, NOW, OPENING, SESSION, TZ, app_event,
                                      line_holds, line_takes, read, turns_of)

# Test helpers
PARENT = "100"                        # the main channel, where the discussion lived
THREAD = "1435990000000000900"        # the thread that the move makes for it
REPLIED = "1435990000000000300"       # the event of a reply that John made in Discord, in the main channel
D16, E16, F16 = "0123456789abcdef", "fedcba9876543210", "00112233445566ff"
LATER = "The index is rebuilt. Anything else?"
SHOWN_TEXT = "The flush is in. Shall I rebuild the index now?"
REPEATED = "Append speed it is.  Should the index\nbe rebuilt now?"     # ANSWERED, its white space otherwise
NOT_THIS_DISCUSSION = ("this reply was written under a message that is no question of this discussion's, so it "
                       "answers nothing here")                           # the director's e104152, `bind_shown`
CHAT_ID = f"chat:{SESSION}"
MESSAGES = f"/v1/chats/{CHAT_ID}/messages"
HANDOVER = Capabilities(r1=True, r2=True, handover=True)
# The tables that `connect()` makes since the line of `LINE_STORE`: the handover's (C8.4) and 6f71f03's.
SINCE = """
    CREATE TABLE IF NOT EXISTS turn_shown (
      event TEXT PRIMARY KEY, shown TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reply_locations (event TEXT PRIMARY KEY, channel TEXT NOT NULL);
"""
_ids = itertools.count(1435990000000001000)  # Discord's ids of the posts, each greater than the one before


def post(store, key, channel, state="done"):
    """One receipt as 6f71f03's `post` keys and leaves it: where a receipt of `key` stands for another channel, the
    key gains `:destination:<channel>` and the old receipt is left as it is; the row is inserted `new`, and is
    `posting` while Discord's answer is awaited and `done` with the message's id once Discord holds it. The key."""
    with closing(sqlite3.connect(store)) as db, db:
        previous = db.execute("SELECT channel FROM posts WHERE key=?", (key,)).fetchone()
        if previous and previous[0] != channel:
            key += ":destination:" + channel
        db.execute("INSERT OR IGNORE INTO posts VALUES (?,?,?,'new',NULL,0,NULL)", (key, channel, "body"))
        if state == "posting":
            db.execute("UPDATE posts SET state='posting',attempted=? WHERE key=?", (NOW - 1, key))
        elif state == "done":
            db.execute("UPDATE posts SET state='done',message=? WHERE key=?", (str(next(_ids)), key))
    return key


def main_channel_store(tmp_path, *, later=(), shown=(), discord=True, app=False, later_state="done", path=None,
                       answered=ANSWERED):
    """A discussion store holding one discussion of SESSION as the older policy's `publish` left a main-channel
    surface (6f71f03's channel branch, the same at 041c845): `active`, no thread, its surface `channel`, its opening
    one receipted post in the main channel, `surface:<discussion>:0`. With `discord`, a reply that John made there
    in Discord, answered `answered` under `conv:req-2`, its outcome posted in the main channel (`outcome`); with
    `app`, a reply from the inbox answered the same, for which a main-channel surface posts nothing and
    `turn_answers` keeps the time. `later` and `shown` are rows `(digest, request, context, created)` of
    `surface_messages` and `shown_messages`, each posted in the main channel, a later message's receipt left
    `later_state`."""
    path = tmp_path / "direct-threads.sqlite3" if path is None else path
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(LINE_STORE + SINCE)
        identity = '{"session": "%s", "tool": "claude", "remote": "local"}' % SESSION
        db.execute("INSERT INTO discussions VALUES (?,?,?,?,?,NULL,?,NULL)",
                   (DISCUSSION, "local/ingest-worker-3", identity, OPENING, "active", NOW - 3600))
        db.execute("INSERT INTO surfaces VALUES (?,?,?)", (DISCUSSION, "channel", "conv:req-0"))
        db.execute("INSERT INTO request_owners VALUES (?,?)", (DISCUSSION, "conv:req-1"))
        for event in ([REPLIED] if discord else []) + ([app_event(0)] if app else []):
            db.execute("INSERT INTO turns (event, discussion, body, prompt, state, baseline, send, created, result, "
                       "wait, wait_at, sent_at, hold) VALUES (?,?,?,?,?,?,?,?,?,NULL,NULL,?,NULL)",
                       (event, DISCUSSION, "Append speed most.", "prompt", "done", "{}", "{}", NOW - 600, answered,
                        NOW - 598))
            db.execute("INSERT INTO turn_requests VALUES (?,?)", (event, "conv:req-2"))
            db.execute("INSERT INTO turn_bindings VALUES (?,?,?)", (event, "conv:req-1", OPENING))
        if app:
            db.execute("INSERT INTO turn_answers VALUES (?,?)", (app_event(0), NOW - 590))
        for table, rows in (("surface_messages", later), ("shown_messages", shown)):
            for digest, request, context, created in rows:
                db.execute(f"INSERT INTO {table} VALUES (?,?,?,?,?)", (DISCUSSION, digest, request, context, created))
    post(path, f"surface:{DISCUSSION}:0", PARENT)
    if discord:
        post(path, f"outcome:{REPLIED}:0", PARENT)
    for digest, *_ in later:
        post(path, f"later:{DISCUSSION}:{digest}:0", PARENT, later_state)
    for digest, *_ in shown:
        post(path, f"shown:{DISCUSSION}:{digest}:0", PARENT)
    return path


def flip(store):
    """`publish`'s first write for a main-channel surface under the setting, one transaction: the surface becomes a
    thread's, where each turn was written is kept, and the discussion is `new` until its thread exists."""
    with closing(sqlite3.connect(store)) as db, db:
        changed = db.execute("UPDATE surfaces SET kind='thread' WHERE discussion=? AND kind='channel'",
                             (DISCUSSION,)).rowcount
        if changed:
            db.execute("INSERT OR IGNORE INTO reply_locations SELECT event,? FROM turns WHERE discussion=?",
                       (PARENT, DISCUSSION))
            db.execute("UPDATE discussions SET state='new' WHERE id=? AND thread IS NULL", (DISCUSSION,))


def claim(store):
    """`publish` claims the thread's creation, before it asks Discord for the thread."""
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE discussions SET state='opening' WHERE id=? AND state='new'", (DISCUSSION,))


def thread_made(store):
    """Discord made the thread: `publish` keeps its id."""
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE discussions SET thread=?,state='opening' WHERE id=?", (THREAD, DISCUSSION))


def opening_posted(store):
    """`publish` posts the opening in the thread, under the thread's own key, and the discussion is `active`."""
    post(store, f"opening:{DISCUSSION}:0", THREAD)
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE discussions SET state='active' WHERE id=?", (DISCUSSION,))


def later_posted(store, state="done"):
    """`post_later_messages`: each later message posted in the discussion's thread, under the key it always had,
    which `post` gives its destination where the main channel holds a receipt of it. The keys."""
    with closing(sqlite3.connect(store)) as db:
        digests = [digest for digest, in db.execute(
            "SELECT digest FROM surface_messages WHERE discussion=? ORDER BY created,digest", (DISCUSSION,))]
    return [post(store, f"later:{DISCUSSION}:{digest}:0", THREAD, state) for digest in digests]


def moved(store):
    """The whole move but for the later messages: the flip, the claim, the thread and its opening."""
    flip(store), claim(store), thread_made(store), opening_posted(store)
    return store


def shown_after_hold(store, digest, request, context, created, state="done"):
    """`show_current`: the session's current message after a hold, its row and its post in the discussion's
    thread, or in the main channel while it has none."""
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("INSERT OR IGNORE INTO shown_messages VALUES (?,?,?,?,?)",
                   (DISCUSSION, digest, request, context, created))
        thread, = db.execute("SELECT thread FROM discussions WHERE id=?", (DISCUSSION,)).fetchone()
    return post(store, f"shown:{DISCUSSION}:{digest}:0", thread or PARENT, state)


def rows_of(store):
    (discussion,), _ = read_discussions(store)
    return [(row.kind, row.posted) for row in discussion.rows]


def shaped(store, session=None):
    discussions, turns = read_discussions(store)
    return shape_discussion_chat(SESSION, discussions, turns, session=session, positron_hosts=(), tz=TZ, now=NOW,
                                 handover=True)


def keys_of(store):
    return [key for key, _ in shaped(store)[1]]


# Question 1: the receipts of a moved output (C8.3, "Only once Discord holds it").

@pytest.mark.parametrize("old,new,posted", [
    ("done", "done", True),
    ("posting", "done", True),     # the main channel's receipt was never confirmed: it is kept, and counts no more
    ("done", "posting", False),    # Discord does not hold the thread's post yet
    ("done", None, False),         # moved, and not posted again yet
])
def test_a_later_message_is_posted_by_the_receipts_of_the_thread_once_its_discussion_has_one(tmp_path, old, new,
                                                                                            posted):
    store = moved(main_channel_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)], later_state=old))
    if new is not None:
        assert later_posted(store, new) == [f"later:{DISCUSSION}:{D16}:0:destination:{THREAD}"]
    (discussion,), _ = read_discussions(store)
    assert discussion.rows == (Row("later", DISCUSSION, D16, "conv:req-2", LATER, NOW - 300, posted),)


def test_a_row_counts_by_the_main_channels_receipts_until_its_discussion_has_a_thread(tmp_path):
    store = main_channel_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)],
                               shown=[(E16, "conv:req-7", SHOWN_TEXT, NOW - 30)])
    assert rows_of(store) == [("later", True), ("shown", True)]
    flip(store), claim(store)
    assert rows_of(store) == [("later", True), ("shown", True)]    # no thread yet: the main channel is where it stands
    thread_made(store)
    assert rows_of(store) == [("later", False), ("shown", False)]  # nothing of it is posted in the thread yet
    opening_posted(store), later_posted(store)
    # the later message is posted again; a message shown before the move never is, and counts no more
    assert rows_of(store) == [("later", True), ("shown", False)]


def test_a_part_posted_again_counts_with_the_other_parts_of_the_thread_alone(tmp_path):
    store = moved(main_channel_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)]))
    post(store, f"later:{DISCUSSION}:{D16}:1", PARENT)             # the post had two parts in the main channel
    first, = later_posted(store)
    assert rows_of(store) == [("later", True)] and first.endswith(f":0:destination:{THREAD}")
    post(store, f"later:{DISCUSSION}:{D16}:1", THREAD, "posting")  # its second part, on its way to the thread
    assert rows_of(store) == [("later", False)]


def test_a_moved_message_is_one_message_under_the_name_that_the_director_keeps_for_it(tmp_path):
    # The pin of question 1: the receipt's key changes with the move and the row's name does not, so the chat holds
    # the message once, and what is handed over for it is the director's own name, with no part and no destination.
    store = moved(main_channel_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)]))
    later_posted(store)
    keys = keys_of(store)
    assert keys == [f"disc:{DISCUSSION}", f"turn:{REPLIED}", f"reply:{REPLIED}", f"later:{DISCUSSION}:{D16}"]
    names = [name_of(key) for key in keys if not key.startswith("turn:")]
    assert names == [f"opening:{DISCUSSION}", f"answer:{REPLIED}", f"later:{DISCUSSION}:{D16}"]
    assert all(SHOWN.fullmatch(name) for name in names)


# Question 1, the shaper: a message shown in the thread and the message of the old channel that it repeats
# (C8.3, "An equal shown message makes none").

@pytest.mark.parametrize("repeats", ["a reply made in Discord", "a reply from the inbox", "the opening"])
def test_a_message_shown_in_the_thread_joins_the_chat_though_it_repeats_one_of_the_old_channel(tmp_path, repeats):
    # The director counts a question by its post in the discussion's present channel, so a reply written under the
    # old channel's message is held, and the message then shown in the thread must be one that Send again can name.
    if repeats == "the opening":
        store = main_channel_store(tmp_path, discord=False)
        flip(store), claim(store), thread_made(store)              # the thread's opening is not posted yet
        shown_after_hold(store, F16, "conv:req-1", OPENING, NOW - 30)
    else:
        store = moved(main_channel_store(tmp_path, discord=repeats == "a reply made in Discord",
                                         app=repeats == "a reply from the inbox"))
        shown_after_hold(store, F16, "conv:req-2", REPEATED, NOW - 30)
    assert keys_of(store)[-1] == f"shown:{DISCUSSION}:{F16}"


@pytest.mark.parametrize("repeats", ["the opening", "a reply"])
@pytest.mark.parametrize("state", ["new", "posting"])
def test_a_message_shown_in_the_thread_joins_the_chat_while_discord_does_not_hold_what_it_repeats_there(tmp_path, state,
                                                                                                       repeats):
    # `publish` raised after the thread was made, or a turn's outcome is still on its way: the receipt stands in
    # the thread and is not `done`, and the director counts a post only once every receipt of it there is. A reply
    # under such a message is held as one under the old channel's is, so the shown message is what Send again names.
    store = main_channel_store(tmp_path, discord=False, app=repeats == "a reply")
    flip(store), claim(store), thread_made(store)
    if repeats == "the opening":
        post(store, f"opening:{DISCUSSION}:0", THREAD, state)      # the discussion stays `opening`
        shown_after_hold(store, F16, "conv:req-1", OPENING, NOW - 30)
    else:
        opening_posted(store)
        post(store, f"outcome:{app_event(0)}:0", THREAD, state)
        shown_after_hold(store, F16, "conv:req-2", REPEATED, NOW - 30)
    last = keys_of(store)[-1]
    assert last == name_of(last) == f"shown:{DISCUSSION}:{F16}" and SHOWN.fullmatch(last)


@pytest.mark.parametrize("repeats", ["a reply made in the thread", "a reply answered in the thread", "the opening"])
def test_a_message_shown_in_the_thread_that_repeats_one_posted_there_makes_none(tmp_path, repeats):
    store = moved(main_channel_store(tmp_path, discord=False, app=repeats == "a reply answered in the thread"))
    if repeats == "the opening":
        shown_after_hold(store, F16, "conv:req-1", OPENING, NOW - 30)
    else:
        event = app_event(0)
        if repeats == "a reply made in the thread":                # a turn made since the move, of no earlier place
            event = app_event(1)
            with closing(sqlite3.connect(store)) as db, db:
                db.execute("INSERT INTO turns (event, discussion, body, prompt, state, baseline, send, created, "
                           "result, sent_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                           (event, DISCUSSION, "Append speed most.", "prompt", "done", "{}", "{}", NOW - 600,
                            ANSWERED, NOW - 598))
                db.execute("INSERT INTO turn_requests VALUES (?,?)", (event, "conv:req-2"))
        post(store, f"outcome:{event}:0", THREAD)                  # the inbox's marker, posted in the thread
        shown_after_hold(store, F16, "conv:req-2", REPEATED, NOW - 30)
    assert f"shown:{DISCUSSION}:{F16}" not in keys_of(store)


# Question 2: the discussion's state and its thread while it is moved (C1.2, C8.3).

def test_a_discussion_in_new_while_it_is_moved_still_binds_its_chat(tmp_path):
    store = main_channel_store(tmp_path, later=[(D16, "conv:req-2", LATER, NOW - 300)])
    before, _ = shaped(store)
    flip(store)
    (discussion,), _ = read_discussions(store)
    assert (discussion.state, discussion.thread, discussion.moving) == ("new", None, True) and shaper.binds(discussion)
    item, messages = shaped(store, chats_session())
    assert (item["chat"]["binding"], item["chat"]["route"], item["fingerprint"]) == (DISCUSSION, "discussion",
                                                                                     DISCUSSION)
    assert before["chat"]["binding"] == DISCUSSION and [key for key, _ in messages] == [
        f"disc:{DISCUSSION}", f"turn:{REPLIED}", f"reply:{REPLIED}", f"later:{DISCUSSION}:{D16}"]


def chats_session():
    """The catalog's row of SESSION, by which a chat that no discussion binds takes the direct route."""
    return Session(id=SESSION, title="ingest-worker-3", host="hera", remote=None, tool="claude", status="waiting",
                   substate=None, substate_detail=None, group="my-sessions", conductor_name=None,
                   claude_session_id=None, codex_session_id=None, tmux_session=None, transcript_path=None,
                   last_activity_at=None, viewer_activity=(), parent_session_id=None)


def test_a_discussion_that_was_never_published_binds_nothing_while_it_is_new(tmp_path):
    # The pin beside it: a discussion born under the setting is a thread's from its first row, `new` with no post
    # of its own until its first publish, and binds nothing till then, as before.
    store = main_channel_store(tmp_path, discord=False)
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("DELETE FROM posts")
        db.execute("UPDATE surfaces SET kind='thread'")
        db.execute("UPDATE discussions SET state='new'")
    (discussion,), _ = read_discussions(store)
    assert (discussion.moving, shaper.binds(discussion)) == (False, False)
    item, _ = shaped(store, chats_session())
    assert (item["chat"]["binding"], item["chat"]["route"]) == (None, "conductor")


def inbox(tmp_path, **rows):
    """`tests.test_session_chats`' context, whose catalog lists SESSION and whose copy carries the handover, over
    `main_channel_store`'s store; its launcher answers `discussion-submit` alone, as the director's `submit` does on
    that store (C8.4): `discussion_inactive` while the discussion is neither `active` nor `opening`, else the turn
    inserted `received` with what was handed over. Any other program is the test's failure, the direct route's
    among them. The context, the device, the store, and an engine that has read it once."""
    ctx, d = chats.setup(tmp_path)
    set_capabilities(ctx, HANDOVER)
    store = discussion_store_of(ctx.cfg, tmp_path)
    store.unlink()
    main_channel_store(tmp_path, path=store, **rows)

    async def r2(argv, *, stdin=None, timeout, env=None):
        ctx.calls.append((list(argv), stdin))
        if argv[-1] != "discussion-submit":
            raise KeyError(tuple(argv))
        asked = json.loads(stdin)
        answer = {"event_id": asked["event_id"], "discussion_id": asked["discussion_id"]}
        with closing(sqlite3.connect(store)) as db, db:
            state, = db.execute("SELECT state FROM discussions WHERE id=?", (asked["discussion_id"],)).fetchone()
            if state not in ("active", "opening"):
                return chats.result({"status": "refused", "reason": "discussion_inactive", "state": None, **answer})
            db.execute("INSERT INTO turns (event, discussion, body, prompt, state, baseline, send, created, result) "
                       "VALUES (?,?,?,NULL,'received',NULL,NULL,?,NULL)",
                       (asked["event_id"], asked["discussion_id"], asked["body"], ctx.clock.now()))
            if "shown" in asked:
                db.execute("INSERT INTO turn_shown (event, shown) VALUES (?, ?)", (asked["event_id"], asked["shown"]))
        return chats.result({"status": "saved", "reason": None, "state": "received", **answer})
    ctx.run = r2
    engine = Engine(ctx, None)
    read(ctx, engine, store, NOW)
    return ctx, d, store, engine


def stored_keys(ctx):
    return [row["source_key"] for row in ctx.db.execute(
        "SELECT source_key FROM messages WHERE chat_id = ? ORDER BY at, seq", (CHAT_ID,))]


def chat_reads(ctx):
    chat = get_item(ctx.db, CHAT_ID)
    return chat["state"], chat["chat"]["route"], chat["chat"]["binding"], chat["ask"]


FIRST, SECOND = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e"
AGAIN = "7d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a"
# An answer that ends in a question for his own words: a chat is in the stream only where its newest turn asks one
# (C1.8's rule 11; J93), and ANSWERED ends in a yes or no.
ASKED = "Append speed it is. Where should the index be rebuilt?"


def test_a_main_channel_discussion_moved_while_its_chat_is_open(tmp_path):
    # What the app shows at each step of the move, for a chat that ends with the session's answer to a reply John
    # made in the main channel, an earlier later message standing before it.
    ctx, d, store, engine = inbox(tmp_path, later=[(D16, "conv:req-1", LATER, NOW - 700)], answered=ASKED)
    history = [f"disc:{DISCUSSION}", f"later:{DISCUSSION}:{D16}", f"turn:{REPLIED}", f"reply:{REPLIED}"]
    open_bound = ("open", "discussion", DISCUSSION, "Where should the index be rebuilt?")
    assert stored_keys(ctx) == history and chat_reads(ctx) == open_bound

    # The flip: `new`, no thread. The chat stays, bound, with all it held, and takes no reply by the direct route:
    # one sent now is the discussion's, which the director refuses, and reads Not sent.
    flip(store)
    read(ctx, engine, store, NOW + 5)
    assert stored_keys(ctx) == history and chat_reads(ctx) == open_bound and engine._bound(SESSION)
    ((status, _),) = chats.calls(ctx, d, (MESSAGES, chats.msg("Rebuild it now.", FIRST, 0)), tick=NOW + 6)
    refused = chats.message(ctx, FIRST)["delivery"]
    assert status == 202 and (refused["state"], refused["line"]) == ("refused", "Not sent")
    assert chats.submits(ctx) == [{"discussion_id": DISCUSSION, "body": "Rebuild it now.",
                                   "event_id": f"app:{d}:{FIRST}", "shown": f"answer:{REPLIED}"}]
    assert len(turns_of(store)) == 1 and chats.direct_sends(ctx) == 0

    # The claim, the thread, its opening and the later message posted again: nothing is lost and nothing is twice.
    for at, step in enumerate((claim, thread_made, opening_posted, later_posted)):
        step(store)
        read(ctx, engine, store, NOW + 7 + at)
        assert chat_reads(ctx) == open_bound
        assert [key for key in stored_keys(ctx) if not key.startswith("turn:")] == [
            key for key in history if not key.startswith("turn:")]

    # A reply under the chat's last message, which stands in the main channel and which the director counts no
    # more: it is handed over by its name, and the director holds it and shows the session's current message in
    # the thread, the same words again. That message joins the chat, and Send again names it.
    chats.calls(ctx, d, (MESSAGES, chats.msg("Rebuild it now.", SECOND, 0)), tick=NOW + 12)
    assert chats.submits(ctx)[-1] == {"discussion_id": DISCUSSION, "body": "Rebuild it now.",
                                      "event_id": f"app:{d}:{SECOND}", "shown": f"answer:{REPLIED}"}
    line_holds(store, f"app:{d}:{SECOND}", NOW + 13, NOT_THIS_DISCUSSION)
    shown_after_hold(store, F16, "conv:req-2", ASKED, NOW + 14)
    read(ctx, engine, store, NOW + 16)
    held = chats.message(ctx, SECOND)["delivery"]
    assert (held["state"], held["line"], held["resend"]) == ("held_unsent", "Held: nothing sent", True)
    assert newest_message(ctx.db, CHAT_ID, "agent")[0] == f"shown:{DISCUSSION}:{F16}"
    assert get_item(ctx.db, CHAT_ID)["since"] == ts(NOW + 14)
    # Send again names it by the app's own word, `shown_message_id`: a body without the key never names a message
    # shown after a hold, whatever the chat ends with (C3.4), and is handed over as `other`.
    shown = newest_message(ctx.db, CHAT_ID, "agent")[1]["message_id"]
    chats.calls(ctx, d, (chats.resend_path(CHAT_ID, SECOND), {"resend_id": AGAIN, "hold_ms": 0,
                                                             "shown_message_id": shown}), tick=NOW + 18)
    assert chats.submits(ctx)[-1] == {"discussion_id": DISCUSSION, "body": "Rebuild it now.",
                                      "event_id": f"app:{d}:{AGAIN}", "shown": f"shown:{DISCUSSION}:{F16}"}
    line_takes(store, f"app:{d}:{AGAIN}", NOW + 19, "Rebuilding the index now.")
    read(ctx, engine, store, NOW + 26)
    assert chats.message(ctx, AGAIN)["delivery"]["state"] == "replied"
    assert stored_keys(ctx)[-1] == f"reply:app:{d}:{AGAIN}" and chats.direct_sends(ctx) == 0


# Question 3: the scanner's pass under the setting (C8.10).

def test_a_pass_under_the_setting_pages_what_it_paged_before_though_discord_took_none_of_it():
    # 6f71f03's `deliver_attention` posts nothing for an unbound question or a routine diagnostic, and records each
    # in the pass instead (`attention_only`, `deferred_questions`, `deferred_notifications`): its sections are as
    # they were, and the gateway's pages come from them, never from a receipt.
    session = "0a1b2c3d-1794000000"
    raw = {"timestamp": "2026-11-16T10:20:40", "completed_at": "2026-11-16T10:20:50", "attention_only": True,
           "questions": [{"where": "local/ares-pipeline", "question": "Shall I rebase onto main?"}],
           "stalled_sessions": [{"where": "local/ares-pipeline"}], "steward_alerts": [], "held_keys": [],
           "recovery_holds": {}, "actions": [], "errors": [{"where": "local/ares-pipeline/restart", "error": "exit 1"}],
           "session_ids": {"local/ares-pipeline": session}, "notifications": [], "notification_errors": [],
           "deferred_questions": [{"where": "local/ares-pipeline", "ask": None,
                                   "reason": "no actionable card or thread is bound; candidate retained for "
                                             "reconciliation"}],
           "deferred_notifications": [{"where": "local/ares-pipeline", "kind": kind,
                                       "reason": "attention-only channel: diagnostic retained locally"}
                                      for kind in ("stall", "error")]}
    pages = parse_pass(raw, TZ).pages
    assert [(page.kind, page.where, page.detail) for page in pages] == [
        ("question", "local/ares-pipeline", "Shall I rebase onto main?"),
        ("stall", "local/ares-pipeline", "No meaningful pane progress for the policy threshold."),
        ("error", "local/ares-pipeline/restart", "exit 1")]
    assert pages[0].key == dedupe_key(session, {"where": "local/ares-pipeline", "kind": "question",
                                                "detail": "Shall I rebase onto main?"})
    view = parse_view({"last_full_monitor_pass": raw, "attention_delivery": {}}, 1, TZ)
    assert view.receipts == {} and view.pass_result.pages == pages


# Question 4: the store's schema (C8.1, C8.7).

def test_the_table_that_the_move_adds_is_no_drift_and_stops_no_read(tmp_path):
    older = tmp_path / "older.sqlite3"                             # as a copy from before 6f71f03 makes its store
    with closing(sqlite3.connect(older)) as db, db:
        db.executescript(LINE_STORE)
    live = main_channel_store(tmp_path)
    expected, found = table_columns(older), table_columns(live)
    assert "reply_locations" in found and "reply_locations" not in expected
    assert schema_drift(expected, found) == []
    # the other way, a copy that makes the table holds the `discussion` path until the live store has it (C8.4)
    assert schema_drift(found, expected) == ["reply_locations", "turn_shown"]
    discussions, turns = read_discussions(live)
    assert [d.id for d in discussions] == [DISCUSSION] and [t.event for t in turns] == [REPLIED]
