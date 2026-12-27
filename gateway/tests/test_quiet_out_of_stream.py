"""A row that John dismissed is not rewritten for every device at each page of its session (the contracts' C2.1,
C8.3 and C1.8; the coordinator's ruling of 2026-12-04): in the live store of that day five chats that were Done
for now took 124 item events in under three hours, a frame each to every open page.

Two writers disagreed. A page folded into a chat gave it the page's time and ask; and where the approved copy
carries no marker `handover`, the next shaping of a chat that discussions fill gave it back its discussions' own
(C8.3, "Without the marker"), which is what such a chat steadily reads from. So each page made two events, the
second undoing the first. A chat that stays out of the stream now keeps its discussions' own through the fold.
And a third rewrite changed nothing that an event carries: an item out of the stream whose snapshot is the same
is stored with no event at all."""

import pytest

from agent_inbox.model import snapshot
from agent_inbox.store import events_after, get_item, put_item
from tests import test_engine_register as R
from tests.test_chats_ask import CHAT, lifecycle
from tests.test_store import KEY, T0, d1


def status(n):
    return {**R.PROSE_PAGE, "question": f"fixture run {n}: active, nothing blocked, the tick found no change"}


def events(ctx, after):
    return [event["data"] for event in events_after(ctx.db, after, 5000)
            if event["type"] == "item" and event["data"]["id"] == CHAT]


def reads(ctx):
    chat = get_item(ctx.db, CHAT)
    return chat["since"], chat["ask"], chat["chat"]["last_agent_at"], chat["chat"]["quick_replies"], chat["risk"]


# The two writers.

def test_a_chat_of_no_discussion_reads_from_its_page_in_or_out_of_the_stream(tmp_path):
    fleet = R.ProseFleet(tmp_path)                                   # no discussion binds its session: no shaper
    fleet.tick([status(0)])
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    fleet.tick([])
    fleet.tick([status(1)])
    chat = get_item(fleet.ctx.db, CHAT)
    assert chat["stream"] is None and chat["ask"] == status(1)["question"] and chat["since"] == R.ts(fleet.now)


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
