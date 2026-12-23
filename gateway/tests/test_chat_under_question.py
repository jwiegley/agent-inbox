"""A session's chat says beforehand that it takes no message while the session stands in a call's dialog (the
contracts' C3.4, C1.2; CC-170; John's J123: nothing is shown that he cannot act on). Until this, the chat of such a
session opened with a live composer, took the message, and said only at its hold's end `Not sent: a menu or a draft
is open in the session`. Now, where the reader reads the session standing in a dialog, the direct route's chat is
marked with a line of its own, its Chat disabled with that line, and a message is refused at the call; when the
call is over the chat takes text again; and where the reader knows nothing, all is as it was."""
import copy

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors.conductor import asking, asking_of, following, under_question
from agent_inbox.readers.pinative import NONE, Asked, Reading, unknown
from agent_inbox.readers.wardenheld import WardenHeld
from agent_inbox.store import get_item, put_item
from agent_inbox.suggested import REPLY_CALL, Suggested
from agent_inbox.vocab import ANSWER_IN_PANE, CHAT_UNDER_QUESTION
from tests.fakes import FakeSources
from tests.helpers import run
from tests.test_session_chats import (AGAIN, BOUND, MID, NOW, STEWARD, WORKER, agent_deck_sends, calls, holds, message,
                                      msg, resend_path, setup)

CHAT = f"chat:{WORKER}"
ASKED = Reading("pending", Asked("call_1", None, "Which store?", None, (("SQLite", None), ("Postgres", None))))
HELD = Reading("pending", object.__new__(WardenHeld))               # held by pi-warden, no dialog: a message answers it
# a message that suggests replies (CC-234): its poll stands, and the session at its prompt takes his chat's message
SUGGESTS = Reading("pending", Suggested(REPLY_CALL + "m1", None, 'Please reply: "Approve it."', ("Approve it.",), "pi"))
LIVE = {"enabled": True, "via": "conductor", "reason": None}
OFF = {"enabled": False, "via": "conductor", "reason": CHAT_UNDER_QUESTION}


class Reader:
    """What the gateway keeps of the background reader: its readings, by session."""

    def __init__(self, **now):
        self.now = now

    def readings(self):
        return {session: (reading, NOW) for session, reading in self.now.items()}

    def failing(self):
        return {}

    def unread_sessions(self, now):
        return []


def reads(ctx, reading, session=WORKER):
    ctx.pinative = Reader(**({} if reading is None else {session: reading}))


def offered(ctx, chat_id=CHAT):
    chat = get_item(ctx.db, chat_id)
    return chat["marks"]["needs_pane"], chat["escapes"]["chat"]


SAID = ("chat_under_question", CHAT_UNDER_QUESTION + ".")           # the refusal of a write to such a chat (C11.1)


def refused(body):
    return body["error"]["code"], body["error"]["reason"]


def test_the_line_is_plain_and_the_refusal_says_the_same():
    from agent_inbox.vocab import REFUSALS
    assert CHAT_UNDER_QUESTION == "A question is open in the session: answer it first"
    assert REFUSALS["chat_under_question"] == (422, "A question is open in the session: answer it first.")


def test_a_write_to_a_chat_is_refused_in_the_words_of_whatever_mark_the_chat_carries(tmp_path):
    from tests.test_session_chats import RESEND, an_engine, pane_chat, relisted
    ctx, d = setup(tmp_path)
    reads(ctx, None)                                                 # nothing known: each chat keeps what it has
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    marked = copy.deepcopy(get_item(ctx.db, CHAT))
    marked["marks"]["needs_pane"], marked["escapes"]["chat"] = CHAT_UNDER_QUESTION, OFF
    put_item(ctx.db, marked, NOW, ctx.tag_key)
    ((status, body),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg()))
    assert (status, body["error"]["reason"]) == (422, CHAT_UNDER_QUESTION + ".")
    # The one other mark that a chat carries, the terminal's, of a chat with no text path: its refusal says its
    # line too, as it did
    pane = pane_chat(ctx, an_engine(ctx))
    run(relisted(ctx, andoria=[]))
    assert get_item(ctx.db, pane["id"])["marks"]["needs_pane"] == ANSWER_IN_PANE
    ((status, body),) = calls(ctx, d, (f"/v1/chats/{pane['id']}/messages", msg(mid=RESEND)))   # another message
    assert (status, refused(body)) == (422, ("needs_pane", ANSWER_IN_PANE + "."))


# What the reader knows.

@pytest.mark.parametrize("reading, stands", [(ASKED, True), (NONE, False), (HELD, False), (SUGGESTS, False),
                                             (unknown("unread"), None), (None, None)])
def test_the_session_stands_in_a_dialog_only_where_the_reader_reads_a_call_pending_there(tmp_path, reading, stands):
    ctx, _ = setup(tmp_path)
    reads(ctx, reading)
    assert asking_of(ctx, WORKER) is stands and asking(ctx.pinative.readings(), WORKER) is stands
    assert asking(None, WORKER) is None and asking(ctx.pinative.readings(), None) is None
    assert asking_of(ctx, BOUND) is None                             # another session: nothing is read of it
    ctx.pinative.readings = lambda: 1 / 0                            # a reader that fails says nothing
    assert asking_of(ctx, WORKER) is None
    ctx.pinative = None
    assert asking_of(ctx, WORKER) is None


# The chat, opened and written to.

def test_a_chat_opened_while_its_session_stands_in_a_dialog_takes_no_message_and_says_why(tmp_path):
    ctx, d = setup(tmp_path)
    reads(ctx, ASKED)
    ((status, _),) = calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert status == 200 and offered(ctx) == (CHAT_UNDER_QUESTION, OFF)
    ((status, body),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg()))
    assert (status, refused(body)) == (422, SAID)                    # in the chat's own words, not the terminal's
    assert holds(ctx) == 0 and agent_deck_sends(ctx) == []           # nothing held, nothing typed


def test_it_takes_text_again_when_the_call_is_over(tmp_path):
    ctx, d = setup(tmp_path)
    reads(ctx, ASKED)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    reads(ctx, NONE)
    ((status, _),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg()))
    assert status == 202 and offered(ctx) == (None, LIVE)            # read anew at the call
    calls(ctx, d, tick=NOW + 4)
    assert len(agent_deck_sends(ctx)) == 1


@pytest.mark.parametrize("reading", [None, unknown("unread"), NONE, HELD, SUGGESTS])
def test_where_the_reader_reads_no_dialog_the_chat_is_as_it_was(tmp_path, reading):
    ctx, d = setup(tmp_path)
    reads(ctx, reading)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert offered(ctx) == (None, LIVE)
    ((status, _),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg()))
    assert status == 202


def test_a_mark_that_stands_is_kept_while_the_reader_proves_nothing(tmp_path):
    ctx, d = setup(tmp_path)
    reads(ctx, ASKED)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    reads(ctx, unknown("unread"))
    ((status, body),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg()))
    assert (status, refused(body)) == (422, SAID) and offered(ctx) == (CHAT_UNDER_QUESTION, OFF)


def test_a_discussions_chat_is_left_to_the_director_who_keeps_a_message_until_the_dialog_is_gone(tmp_path):
    ctx, d = setup(tmp_path)
    reads(ctx, ASKED, BOUND)
    calls(ctx, d, ("/v1/chats", {"session": BOUND}))
    chat = get_item(ctx.db, f"chat:{BOUND}")
    assert chat["chat"]["route"] == "discussion" and chat["marks"]["needs_pane"] is None


def test_a_dialog_that_opens_under_a_message_on_its_way_refuses_it_as_ever_and_its_send_again_too(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.switches.pause_path("conductor", "router_drift", float(NOW))  # no approved copy, as on hera: the own way
    reads(ctx, NONE)
    ((status, _), (accepted, _)) = calls(ctx, d, ("/v1/chats", {"session": WORKER}),
                                         (f"/v1/chats/{CHAT}/messages", msg()))
    assert (status, accepted) == (200, 202)
    reads(ctx, ASKED)                                                # the dialog opens inside the message's hold
    calls(ctx, d, tick=NOW + 4)
    sent = message(ctx, MID)["delivery"]
    assert sent["line"] == "Not sent: a menu or a draft is open in the session" and sent["resend"] is True
    assert agent_deck_sends(ctx) == []                               # by the same rule as the chat's mark: no key
    ((status, body),) = calls(ctx, d, (resend_path(CHAT), AGAIN))
    assert (status, refused(body)) == (422, SAID) and offered(ctx) == (CHAT_UNDER_QUESTION, OFF)
    assert holds(ctx) == 1                                           # the first message's own, settled; no second
    reads(ctx, NONE)
    ((status, _),) = calls(ctx, d, (resend_path(CHAT), AGAIN))
    assert status == 202 and offered(ctx) == (None, LIVE) and holds(ctx) == 2


def test_a_stewards_own_chat_is_marked_as_any_other_of_the_direct_route(tmp_path):
    ctx, d = setup(tmp_path)
    reads(ctx, ASKED, STEWARD)
    ((status, _),) = calls(ctx, d, ("/v1/chats", {"session": STEWARD}))
    chat = f"chat:{STEWARD}"
    assert status == 200 and offered(ctx, chat) == (CHAT_UNDER_QUESTION, OFF)
    assert get_item(ctx.db, chat)["asker"]["steward"] is not None
    reads(ctx, NONE, STEWARD)
    calls(ctx, d, ("/v1/chats", {"session": STEWARD}))
    assert offered(ctx, chat) == (None, LIVE)


def test_a_reply_from_a_notifications_card_which_showed_no_mark_is_kept_and_not_dropped(tmp_path):
    from agent_inbox.api.app import build_app
    from tests.helpers import client_for
    from tests.test_ha_dispatch import REPLY, chat_card, replied
    ctx, posts, chat, buttons = chat_card(tmp_path)
    reads(ctx, ASKED, chat["chat"]["session_id"])

    async def go():
        async with client_for(build_app(ctx)) as c:
            return await replied(c, buttons["reply"], ctx=ctx)      # accepted, 202: a refusal would lose his words
    kept = message(ctx, run(go()))
    assert (kept["from"], kept["via"], kept["text"]) == ("john", "ha", REPLY)
    assert offered(ctx, chat["id"]) == (CHAT_UNDER_QUESTION, OFF)    # and the chat says it from that call on


# The engine's tick.

def test_the_engine_marks_a_stored_chat_when_the_dialog_opens_and_gives_it_back_when_it_is_over(tmp_path):
    ctx, d = setup(tmp_path)
    reads(ctx, NONE)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert offered(ctx) == (None, LIVE)
    ctx.sources = FakeSources(now=NOW, sessions=ctx.catalog.sessions(), hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    seen = []
    for reading in (ASKED, ASKED, unknown("unread"), None, NONE, NONE, HELD):
        reads(ctx, reading)
        run(ctx.engine.tick())
        seen.append((offered(ctx), get_item(ctx.db, CHAT)["rev"]))
    marks = [mark for (mark, _), _ in seen]
    assert marks == [CHAT_UNDER_QUESTION] * 4 + [None] * 3
    assert [escape for (_, escape), _ in seen] == [OFF] * 4 + [LIVE] * 3
    revs = [rev for _, rev in seen]
    assert revs[0] == revs[3] and revs[4] == revs[6] and revs[4] == revs[0] + 1   # written only when it turns


# The rule itself.

def chat_of(ctx, d):
    reads(ctx, NONE)
    calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    return get_item(ctx.db, CHAT), ctx.catalog.session(WORKER)


def test_following_touches_the_direct_routes_chat_alone_and_only_its_own_line(tmp_path):
    ctx, d = setup(tmp_path)
    chat, session = chat_of(ctx, d)
    assert following(chat, session, None, positron_hosts=()) is chat
    assert following(chat, session, None, positron_hosts=(), stands=None) is chat
    assert following(chat, session, None, positron_hosts=(), stands=False) is chat
    marked = following(chat, session, None, positron_hosts=(), stands=True)
    assert marked is not chat and chat["marks"]["needs_pane"] is None            # a copy
    assert (marked["marks"]["needs_pane"], marked["escapes"]["chat"]) == (CHAT_UNDER_QUESTION, OFF)
    assert following(marked, session, None, positron_hosts=(), stands=True) is marked
    assert following(marked, session, None, positron_hosts=(), stands=None) is marked
    back = following(marked, session, None, positron_hosts=(), stands=False)
    assert (back["marks"]["needs_pane"], back["escapes"]["chat"]) == (None, LIVE)
    # A chat that already says the terminal is its one way keeps that line, whatever the reader reads
    pane = copy.deepcopy(chat)
    pane["marks"]["needs_pane"] = ANSWER_IN_PANE
    pane["escapes"]["chat"] = {"enabled": False, "via": None, "reason": ANSWER_IN_PANE}
    for asking in (True, False, None):
        kept = following(pane, session, None, positron_hosts=(), stands=asking)
        assert kept["marks"]["needs_pane"] == ANSWER_IN_PANE
    other = {**copy.deepcopy(chat), "source": "discussion"}
    assert following(other, session, None, positron_hosts=(), stands=True) is other
    assert following(chat, None, None, positron_hosts=(), stands=True) is chat   # a session that is not listed
    bound = copy.deepcopy(chat)                                      # of the gateway's making, a discussion bound
    bound["chat"]["route"] = "discussion"
    assert under_question(bound, True) is bound and under_question(other, True) is other
    assert under_question(chat, None) is chat and under_question(chat, False) is chat


def test_only_this_rules_own_mark_refuses_a_message_of_the_direct_route(tmp_path):
    ctx, d = setup(tmp_path)
    chat, _ = chat_of(ctx, d)
    reads(ctx, None)                                                 # nothing known: the chat keeps what it has
    other = {**copy.deepcopy(chat), "marks": {**chat["marks"], "needs_pane": ANSWER_IN_PANE}}
    put_item(ctx.db, other, NOW, ctx.tag_key)
    ((status, _),) = calls(ctx, d, (f"/v1/chats/{CHAT}/messages", msg()))
    assert status == 202 and offered(ctx)[0] == ANSWER_IN_PANE       # as before this rule: no refusal is new there


def test_a_stored_mark_of_this_kind_is_put_right_wherever_the_chat_is_read(tmp_path):
    ctx, d = setup(tmp_path)
    chat, _ = chat_of(ctx, d)
    reads(ctx, NONE)
    stale = {**copy.deepcopy(chat), "marks": {**chat["marks"], "needs_pane": CHAT_UNDER_QUESTION}}
    put_item(ctx.db, {**stale, "escapes": {**stale["escapes"], "chat": OFF}}, NOW, ctx.tag_key)
    ((status, _),) = calls(ctx, d, ("/v1/chats", {"session": WORKER}))
    assert status == 200 and offered(ctx) == (None, LIVE)
