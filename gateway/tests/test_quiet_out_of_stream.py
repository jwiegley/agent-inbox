"""A row that John dismissed is not rewritten for every device at each page of its session (the contracts' C2.1,
C8.3 and C1.8; the coordinator's ruling of 2026-12-04): in the live store of that day five chats that were Done
for now took 124 item events in under three hours, a frame each to every open page.

Two writers disagreed. A page folded into a chat gave it the page's time and ask; and where the approved copy
carries no marker `handover`, the next shaping of a chat that discussions fill gave it back its discussions' own
(C8.3, "Without the marker"), which is what such a chat steadily reads from. So each page made two events, the
second undoing the first. A chat that stays out of the stream now keeps its discussions' own through the fold.
And a third rewrite changed nothing that an event carries: an item out of the stream whose snapshot is the same
is stored with no event at all."""
import dataclasses

import pytest

from agent_inbox.engine import _as_shaped
from agent_inbox.model import snapshot
from agent_inbox.store import events_after, get_item, head_seq, put_item
from tests import test_engine_register as R
from tests.test_chats_ask import CHAT, YES_NO, lifecycle
from tests.test_fold_kept import EVERY, WORK, Shaped
from tests.test_store import KEY, T0, d1


def status(n):
    return {**R.PROSE_PAGE, "question": f"fixture run {n}: active, nothing blocked, the tick found no change"}


def events(ctx, after):
    return [event["data"] for event in events_after(ctx.db, after, 5000)
            if event["type"] == "item" and event["data"]["id"] == CHAT]


def reads(ctx):
    chat = get_item(ctx.db, CHAT)
    return chat["since"], chat["ask"], chat["chat"]["last_agent_at"], chat["chat"]["quick_replies"], chat["risk"]


def dismissed(tmp_path, **more):
    """A discussion's chat that John marked Done for now, out of the stream."""
    fleet = Shaped(tmp_path, **more)
    fleet.tick([])
    chat = get_item(fleet.ctx.db, CHAT)
    assert chat["source"] == "discussion"
    put_item(fleet.ctx.db, {**chat, "state": "done_for_now", "stream": None,
                            "reason": {"code": "done_for_now", "text": "Done for now", "at": chat["since"],
                                       "by": None}}, fleet.now, fleet.ctx.tag_key)
    return fleet


# The two writers.

@WORK
def test_a_dismissed_chat_takes_one_event_for_a_page_and_none_for_the_shaping_after_it(tmp_path, positron):
    fleet = dismissed(tmp_path, handover=False, positron=positron)
    own = reads(fleet.ctx)                                           # its discussions' own newest
    for n in range(4):
        head = head_seq(fleet.ctx.db)
        fleet.tick([status(n)])                                      # a page of its session that asks nothing
        assert len(events(fleet.ctx, head)) == 1                     # the page's key, for the fold
        assert lifecycle(fleet.ctx) == ("done_for_now", None, "done_for_now") and reads(fleet.ctx) == own
        head = head_seq(fleet.ctx.db)
        fleet.moved(n)                                               # its session's row moves: shaped again
        fleet.tick([status(n)], new_pass=False)
        fleet.turns = [dataclasses.replace(fleet.turns[0], wait_at=float(n))]   # and a turn's row changes
        fleet.tick([status(n)], new_pass=False)
        assert events(fleet.ctx, head) == [] and reads(fleet.ctx) == own
    texts = [message["text"] for message in R.agent_messages(fleet.ctx, CHAT)]
    assert all(status(n)["question"] in texts for n in range(4))     # each page is a message of the chat all the same
    native = get_item(fleet.ctx.db, CHAT)["native"]
    assert native["kind"] == "question" and native["dedupe_key"]     # and the fold is the newest page's


@WORK
def test_under_the_marker_the_two_agreed_already_on_the_pages_own(tmp_path, positron):
    fleet = dismissed(tmp_path, handover=True, positron=positron)
    own = reads(fleet.ctx)
    head = head_seq(fleet.ctx.db)
    fleet.tick([status(0)])
    assert len(events(fleet.ctx, head)) == 1 and reads(fleet.ctx) != own   # the chat reads from its newest message
    assert reads(fleet.ctx)[1] == status(0)["question"]
    page, head = reads(fleet.ctx), head_seq(fleet.ctx.db)
    fleet.moved(0)
    fleet.tick([status(0)], new_pass=False)
    assert events(fleet.ctx, head) == [] and reads(fleet.ctx) == page


@EVERY
def test_a_page_that_brings_its_chat_into_the_stream_gives_it_its_own_ask_as_before(tmp_path, handover):
    fleet = dismissed(tmp_path, handover=handover)
    fleet.tick([YES_NO])                                             # a yes or no: his to answer
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    ask = get_item(fleet.ctx.db, CHAT)["ask"]
    assert ask is not None and ask in YES_NO["question"] and reads(fleet.ctx)[0] == R.ts(fleet.now)


def test_a_chat_of_no_discussion_reads_from_its_page_in_or_out_of_the_stream(tmp_path):
    fleet = R.ProseFleet(tmp_path)                                   # no discussion binds its session: no shaper
    fleet.tick([status(0)])
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    fleet.tick([])
    fleet.tick([status(1)])
    chat = get_item(fleet.ctx.db, CHAT)
    assert chat["stream"] is None and chat["ask"] == status(1)["question"] and chat["since"] == R.ts(fleet.now)


def test_the_fold_keeps_each_of_the_five_that_the_shaper_gives_and_takes_the_pages_place_and_key():
    before = {"source": "discussion", "stream": None, "since": "s0", "ask": "a0", "risk": {"level": "routine"},
              "chat": {"last_agent_at": "l0", "quick_replies": ["Yes"], "turn": "john"}, "native": {"kind": None}}
    folded = {"source": "discussion", "stream": None, "since": "s1", "ask": "a1", "risk": {"level": "protected"},
              "chat": {"last_agent_at": "l1", "quick_replies": [], "turn": "john"},
              "native": {"kind": "question", "dedupe_key": "k", "location": "local/dev-prose"}}
    kept = _as_shaped(folded, before, False)
    assert (kept["since"], kept["ask"], kept["risk"]) == ("s0", "a0", {"level": "routine"})
    assert kept["chat"] == before["chat"] and kept["native"] == folded["native"]   # the fold is the page's
    assert folded["since"] == "s1" and kept["risk"] is not before["risk"]          # a copy of each
    assert _as_shaped(folded, before, True) is folded                              # under the marker: the page's
    assert _as_shaped(folded, None, False) is folded                               # a new chat
    assert _as_shaped(folded, {**before, "stream": "rest"}, False) is folded       # one that was in the stream
    assert _as_shaped({**folded, "stream": "rest"}, before, False)["ask"] == "a1"  # one that the page brings in
    assert _as_shaped(folded, {**before, "source": "conductor"}, False) is folded  # one that no discussion fills


# The store: nothing an event carries, no event.

def out(db, **more):
    return put_item(db, {**d1(), "state": "done_for_now", "stream": None, **more}, T0, KEY)


def count(db):
    return db.execute("SELECT COUNT(*) FROM events").fetchone()[0]


def test_an_item_out_of_the_stream_whose_snapshot_is_the_same_is_stored_with_no_event(store):
    first = out(store, context="The first context.")
    seen = count(store)
    again = put_item(store, {**first, "context": "Another context."}, T0 + 5, KEY)   # no snapshot holds a context
    assert count(store) == seen and (again["seq"], again["rev"]) == (first["seq"], first["rev"])
    assert again["context"] == "Another context." == get_item(store, first["id"])["context"]   # and it is stored
    assert snapshot(again) == snapshot(first)
    changed = put_item(store, {**again, "ask": "Another ask?"}, T0 + 6, KEY)   # an ask is in a snapshot: an event
    assert count(store) == seen + 1 and changed["rev"] == first["rev"] + 1


def test_so_is_a_positron_item_out_of_the_stream_of_which_only_a_withheld_word_changed(store):
    first = out(store, positron=True)
    seen = count(store)
    placed = {**first, "native": {**first["native"], "location": "local/another-place"}}   # withheld, under no digest
    again = put_item(store, placed, T0 + 5, KEY)
    assert count(store) == seen and again["rev"] == first["rev"]
    assert get_item(store, first["id"])["native"]["location"] == "local/another-place"   # the store's, as before
    assert put_item(store, {**again, "ask": "Other words?"}, T0 + 6, KEY)["rev"] == first["rev"] + 1
    assert count(store) == seen + 1                                  # its ask is under the digest that an event carries
    own = out(store, id="page:" + "b" * 32)                          # and the same place of John's own item: an event
    put_item(store, {**own, "native": {**own["native"], "location": "local/another-place"}}, T0 + 7, KEY)
    assert count(store) == seen + 3


def test_an_item_in_the_stream_has_its_event_for_any_change_as_before(store):
    first = put_item(store, d1(), T0, KEY)
    assert first["stream"] is not None
    seen = count(store)
    again = put_item(store, {**first, "context": "Another context."}, T0 + 5, KEY)
    assert count(store) == seen + 1 and again["rev"] == first["rev"] + 1   # a page that shows it reads it again


@pytest.mark.parametrize("leaving", [True, False])
def test_an_item_that_leaves_the_stream_or_comes_into_it_has_its_event(store, leaving):
    first = put_item(store, d1(), T0, KEY) if leaving else out(store)
    seen = count(store)
    then = {**first, "state": "done_for_now", "stream": None} if leaving else {**first, "state": "open",
                                                                              "stream": d1()["stream"]}
    assert put_item(store, then, T0 + 5, KEY)["rev"] == first["rev"] + 1 and count(store) == seen + 1
