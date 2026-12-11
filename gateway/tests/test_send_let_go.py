# gateway/tests/test_send_let_go.py
"""CC-185: a send of the direct route whose session is gone from its host is let go, once and quietly, and a poll
that goes on failing is logged once for its send.

A send that waits for its reply is read at every tick, and one held for want of a reply in its hour every five
minutes for a day (M22). Where the session was closed meanwhile no read can ever succeed: each ended as a launcher's
failure and was logged again at each, `conductor.poll_failed`, hundreds of lines a day for a handful of sends. Now
the row of such a send ends `gone`, by the test that C1.8's rule 9 makes of an item's session: the catalog lacks
it by a listing of its host that was got, in two such listings in a row and for two minutes from the first. Its
message, where the chat still holds one, reads `Session stopped {time}; sent; no reply`, the line that a
discussion's turn reads for the same end. The send is read once more in the round that lets it go, and a reply
that this last read finds is its reply: the reply wins. Nothing is ever let go on a listing that failed, on one
listing alone, for a send whose host the store cannot tell, or while no copy is approved to make that last read.

The listings here are hera's, read by the context's own catalog from a stand-in for agent-deck that the test
changes between reads (`hera_listing`, `read`)."""
import json
import logging

import pytest

from agent_inbox.clock import ts
from agent_inbox.currency import waits_on_held
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import match_replies, send
from agent_inbox.lifecycle import close
from agent_inbox.readers.catalog import Catalog
from agent_inbox.routercopy import COPY_KEY
from agent_inbox.api.app import build_app
from agent_inbox.store import CLOSED_ITEMS_KEPT_S, events_after, get_item, prune, put_item, txn
from agent_inbox.withdrawal import send_in_flight
from tests import test_conductor_route as route
from tests import test_steward_answers as stewards
from tests.fakes import FakeSources
from tests.helpers import client_for, run
from tests.test_conductor_route import (IDENTITY, LISTED, MID, NOW, SID, STATUS, STEWARD_CHAT, STQ, answering,
                                        answers_row, completed, conductor_row, failed, messages, polls, relisted,
                                        result, rows, sent_message, steward_session, ticked_at)

FAILED = {"outcome": "held", "reason": "launcher_failed"}
GONE_LINE = "Session stopped 14:20; sent; no reply"  # NOW + 10 in the context's zone: the first listing that lacked it


def logged(caplog, event):
    """The gateway's log lines of `event`, each without its time and its name."""
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [{key: value for key, value in line.items() if key not in ("at", "event")}
            for line in lines if line["event"] == event]


def hera_listing(ctx):
    """The context's catalog made anew over a listing of hera's that the test changes, and that listing: its `rows`,
    what agent-deck lists, and its `code`, agent-deck's exit. It is read once here, with every session there."""
    listing = {"rows": LISTED, "code": 0}

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        words = tuple(word for word in argv[1:] if not word.startswith("-"))
        if words[:1] == ("list",):
            return result(listing["rows"]) if listing["code"] == 0 else failed(listing["code"])
        if words[:2] == ("conductor", "status"):
            return result(STATUS)
        raise KeyError(words)

    async def first():
        await ctx.catalog.refresh_local()
        await ctx.catalog.refresh_conductors()

    ctx.catalog = Catalog(ctx.cfg, ctx.clock, run=runner)
    run(first())
    return listing


def read(ctx, listing, at, *, there=True, got=True, session=SID):
    """The replies matched at NOW + `at`, the context's clock advanced there first, after hera's listing was read
    once more at that time: with `session`, the steward's unless given, or without it (`there`), and got or failed
    (`got`; None reads no listing at all, the tick finding the last one). How many rows turned `replied`."""
    ctx.clock.advance(NOW + at - ctx.clock.now())
    if got is not None:
        listing.update(rows=LISTED if there else [row for row in LISTED if row["id"] != session],
                       code=0 if got else 1)
        run(ctx.catalog.refresh_local())
    return run(match_replies(ctx, ctx.clock.now()))


def states(ctx):
    return [row["state"] for row in rows(ctx)]


# The poll's failures: once for a send, until a poll of it succeeds.

def test_a_poll_that_goes_on_failing_is_logged_once_for_its_send_until_one_succeeds(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    ctx.run = answering(ctx.calls, transcript=FAILED)
    for at in (5, 70, 135):
        assert ticked_at(ctx, at) == 0
    assert len(polls(ctx)) == 3 and logged(caplog, "conductor.poll_failed") == [{"send": send_id}]
    ctx.run = answering(ctx.calls)  # a poll that was read, its reply pending: the failures are over
    assert ticked_at(ctx, 200) == 0 and logged(caplog, "conductor.poll_failed") == [{"send": send_id}]
    ctx.run = answering(ctx.calls, transcript=FAILED)
    for at in (205, 270):
        assert ticked_at(ctx, at) == 0
    assert len(polls(ctx)) == 6 and logged(caplog, "conductor.poll_failed") == [{"send": send_id}] * 2


def test_a_poll_that_goes_on_failing_past_the_hour_is_logged_once_in_all(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    ctx.run = answering(ctx.calls, transcript=FAILED)
    for at in (5, 3660, 3960, 4260):  # within its hour, at its end, and twice among the later polls
        assert ticked_at(ctx, at) == 0
    assert states(ctx) == ["held"] and len(polls(ctx)) == 4
    assert logged(caplog, "conductor.poll_failed") == [{"send": send_id}]
    ctx.run = answering(ctx.calls)
    assert ticked_at(ctx, 4560) == 0  # read at last, among the later polls: the failures are over
    ctx.run = answering(ctx.calls, transcript=FAILED)
    assert ticked_at(ctx, 4860) == 0 and ticked_at(ctx, 5160) == 0
    assert logged(caplog, "conductor.poll_failed") == [{"send": send_id}] * 2


def test_each_send_whose_poll_fails_has_its_own_line(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    ctx.run = answering(ctx.calls, transcript=FAILED)
    for at in (5, 70, 135):
        assert ticked_at(ctx, at) == 0
    assert logged(caplog, "conductor.poll_failed") == [{"send": row["send_id"]} for row in rows(ctx)]


# The send let go.

def test_a_send_whose_session_is_gone_from_its_hosts_listings_is_let_go_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = sent_message(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    assert read(ctx, listing, 10, there=False) == 0  # one listing that lacks it: it may have a row that did not parse
    assert read(ctx, listing, 70, there=False) == 0  # a second, a minute after the first
    assert states(ctx) == ["sent"] and len(polls(ctx)) == 2 and logged(caplog, "conductor.let_go") == []
    assert read(ctx, listing, 131, there=False) == 0  # and a third, two minutes after it: gone
    (row,) = rows(ctx)
    assert (row["state"], row["sent_at"], row["reply_message_id"]) == ("gone", float(NOW), None)
    assert len(polls(ctx)) == 3  # read once more in that round, and let go when the read found no reply
    typed = route.sends(ctx)
    (john,) = messages(ctx)
    given = john["delivery"]
    assert (given["state"], given["line"], given["sent_at"], given["replied_at"], given["resend"]) == (
        "session_stopped", GONE_LINE, ts(NOW), None, False)
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == "session_stopped"
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert chat["chat"]["turn"] == "john"  # no send to the chat waits any more
    assert not send_in_flight(ctx.db, SID) and not waits_on_held(ctx.db, chat)
    assert logged(caplog, "conductor.let_go") == [{"send": send_id, "code": "session_gone", "was": "sent"}]
    told = [event["data"] for event in events_after(ctx.db, 0, 500) if event["type"] == "message"][-1]
    assert (told["text"], told["delivery"]["line"]) == ("Status, please.", GONE_LINE)  # no Positron chat's: told whole
    # Never read again, and never anything else: not when the listing names the session again, and not for a reply.
    ctx.run = answering(ctx.calls, transcript=completed("Back."))
    for at, there in ((200, False), (400, True), (4000, True), (8000, False)):
        assert read(ctx, listing, at, there=there) == 0
    assert rows(ctx) == [row] and len(polls(ctx)) == 3 and messages(ctx) == [john]
    assert route.sends(ctx) == typed and len(typed) == 1  # and nothing is typed for it again
    assert get_item(ctx.db, STEWARD_CHAT) == chat
    assert logged(caplog, "conductor.let_go") == [{"send": send_id, "code": "session_gone", "was": "sent"}]
    assert logged(caplog, "conductor.poll_failed") == []


@pytest.mark.parametrize("first,was", [(0, "sent"), (3660, "held")])
def test_a_reply_that_the_last_read_finds_wins_over_the_let_go(tmp_path, caplog, first, was):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    if first:
        assert read(ctx, listing, first) == 0
    assert states(ctx) == [was]
    assert read(ctx, listing, first + 10, there=False) == 0 and read(ctx, listing, first + 70, there=False) == 0
    count = len(polls(ctx))
    ctx.run = answering(ctx.calls, transcript=completed("Done, just before I was closed."))
    assert read(ctx, listing, first + 131, there=False) == 1  # the round that would have let it go
    (row,) = rows(ctx)
    john, reply = messages(ctx)
    assert (row["state"], row["reply_message_id"]) == ("replied", reply["message_id"])
    assert (john["delivery"]["state"], john["delivery"]["line"], reply["text"]) == (
        "replied", None, "Done, just before I was closed.")
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == "replied"
    assert len(polls(ctx)) == count + 1 and logged(caplog, "conductor.let_go") == []
    for at in (200, 400, 4000):
        assert read(ctx, listing, first + at, there=False) == 0
    assert rows(ctx) == [row] and len(polls(ctx)) == count + 1 and logged(caplog, "conductor.let_go") == []


def test_a_last_read_that_fails_is_not_logged_as_a_poll_that_failed(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    assert read(ctx, listing, 10, there=False) == 0 and read(ctx, listing, 70, there=False) == 0
    ctx.run = answering(ctx.calls, transcript=FAILED)
    assert read(ctx, listing, 131, there=False) == 0 and states(ctx) == ["gone"]
    assert logged(caplog, "conductor.poll_failed") == [] and len(logged(caplog, "conductor.let_go")) == 1


@pytest.mark.parametrize("last", [route.COPY_HELD, {"outcome": "completed", "content": None, "state": {"cursor": 9}}])
def test_a_last_read_that_the_copy_holds_lets_the_send_go_all_the_same_and_brings_no_chat_back(tmp_path, caplog, last):
    # Within its hour a poll that the copy holds ends a row `held`, its line `Held: no reply yet; check the
    # session`, and brings a chat that had moved on back for that line. The last read of a send whose session is
    # gone does none of that: there is no session to check.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    put_item(ctx.db, close(get_item(ctx.db, STEWARD_CHAT), "resolved_elsewhere", "moved_on", float(NOW), ctx.cfg.tz),
             float(NOW), ctx.tag_key)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    assert read(ctx, listing, 10, there=False) == 0 and read(ctx, listing, 70, there=False) == 0
    ctx.run = answering(ctx.calls, transcript=last)  # held by the copy, or answered out of form
    assert read(ctx, listing, 131, there=False) == 0 and states(ctx) == ["gone"]
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert (chat["stream"], chat["reason"]["code"], messages(ctx)[0]["delivery"]["line"]) == (
        None, "moved_on", GONE_LINE)
    assert logged(caplog, "conductor.unmatched") == [] and len(logged(caplog, "conductor.let_go")) == 1


def test_no_send_is_let_go_while_no_copy_is_approved_to_read_it_once_more(tmp_path):
    ctx, _ = sent_message(tmp_path)
    (kept,) = ctx.db.execute("SELECT value FROM meta WHERE key = ?", (COPY_KEY,)).fetchall()
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    for at in (10, 70, 131, 400):
        assert read(ctx, listing, at, there=False) == 0
    assert states(ctx) == ["sent"] and polls(ctx) == []
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO meta (key, value) VALUES (?, ?)", (COPY_KEY, kept["value"]))
    assert read(ctx, listing, 460, there=False) == 0  # a copy again: read once more, and let go
    assert states(ctx) == ["gone"] and len(polls(ctx)) == 1


@pytest.mark.parametrize("listings", [
    # the host's listing fails at the moment its two minutes are up: nothing is judged on it, and the next that is
    # got, lacking the session still, lets the send go
    [(10, False, True, "sent"), (70, False, True, "sent"), (131, False, False, "sent"), (200, False, False, "sent"),
     (260, False, True, "gone")],
    # a listing that was not got neither counts nor starts the run over
    [(10, False, True, "sent"), (70, False, False, "sent"), (129, False, False, "sent"), (130, False, True, "gone")],
    # a listing that names the session again starts it over: two more that lack it, and two minutes from the first
    [(10, False, True, "sent"), (70, False, True, "sent"), (100, True, True, "sent"), (131, False, True, "sent"),
     (200, False, True, "sent"), (250, False, True, "sent"), (251, False, True, "gone")],
    # one listing counts once, however many ticks find it
    [(10, False, True, "sent"), (131, False, None, "sent"), (200, False, None, "sent"), (210, False, True, "gone")],
    # and while every listing fails, the catalog keeps the session that its last good one named
    [(10, True, False, "sent"), (131, True, False, "sent"), (400, True, False, "sent")],
])
def test_only_two_read_listings_two_minutes_apart_let_a_send_go(tmp_path, listings):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    for at, there, got, state in listings:
        assert read(ctx, listing, at, there=there, got=got) == 0
        assert states(ctx) == [state], at


def test_a_send_is_not_let_go_for_a_host_that_no_listing_names(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    for at in (10, 70, 131, 400):
        ctx.clock.advance(NOW + at - ctx.clock.now())
        listing.update(rows=[row for row in LISTED if row["id"] != SID])
        run(ctx.catalog.refresh_local())
        ctx.catalog.set_hosts({})  # the catalog lacks the session, and holds no state of its host
        assert run(match_replies(ctx, ctx.clock.now())) == 0
    assert states(ctx) == ["sent"] and len(polls(ctx)) == 4  # read on, as any send that waits
    ctx.catalog = None  # and with no catalog at all nothing is judged either
    assert ticked_at(ctx, 600) == 0 and states(ctx) == ["sent"] and len(polls(ctx)) == 5
    assert logged(caplog, "conductor.match_failed") == []  # no judgment is one that was made, not one that failed


def test_a_send_held_for_want_of_a_reply_is_let_go_too_and_its_line_turns(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = sent_message(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    assert read(ctx, listing, 3660) == 0 and states(ctx) == ["held"]
    assert messages(ctx)[0]["delivery"]["state"] == "held_no_reply"
    assert waits_on_held(ctx.db, get_item(ctx.db, STEWARD_CHAT))
    count = len(polls(ctx))
    assert read(ctx, listing, 3670, there=False) == 0 and read(ctx, listing, 3730, there=False) == 0
    assert states(ctx) == ["held"]
    assert read(ctx, listing, 3791, there=False) == 0
    (row,) = rows(ctx)
    assert row["state"] == "gone" and conductor._LATE not in json.loads(row["baseline"])
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["sent_at"]) == (
        "session_stopped", "Session stopped 15:21; sent; no reply", ts(NOW))
    assert json.loads(answers_row(ctx, d)["receipt"])["state"] == "session_stopped"
    assert not waits_on_held(ctx.db, get_item(ctx.db, STEWARD_CHAT))
    assert logged(caplog, "conductor.let_go") == [{"send": send_id, "code": "session_gone", "was": "held"}]
    ctx.run = answering(ctx.calls, transcript=completed("Back."))
    assert len(polls(ctx)) == count + 1  # read once more in that round, though its five minutes were not up
    for at in (3970, 4300, 9000):  # the five minutes of its later polls come and go
        assert read(ctx, listing, at, there=False) == 0
    assert rows(ctx) == [row] and len(polls(ctx)) == count + 1 and messages(ctx) == [john]


def test_a_send_let_go_keeps_none_of_the_words_its_polls_carried(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    assert read(ctx, listing, 10, there=False) == 0 and read(ctx, listing, 70, there=False) == 0
    baseline = json.loads(rows(ctx)[0]["baseline"])
    carried = {**baseline, "state": {**baseline["state"], conductor._REPLY: {"said": "Half an answer", "done": False}}}
    with txn(ctx.db):
        ctx.db.execute("UPDATE conductor_sends SET baseline = ?", (json.dumps(carried),))
    assert read(ctx, listing, 131, there=False) == 0 and states(ctx) == ["gone"]
    assert json.loads(rows(ctx)[0]["baseline"]) == {
        **baseline, "state": {**baseline["state"], conductor._REPLY: {"done": False}}}


def test_a_send_that_no_reply_can_be_matched_to_any_more_is_not_let_go(tmp_path, caplog):
    # The guard of the let-go's own transaction: a row that ended between the tick's reading of the rows and its
    # judgment, which nothing awaited parts today, keeps the end it has.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    (before,) = ctx.db.execute("SELECT * FROM conductor_sends").fetchall()
    ctx.run = answering(ctx.calls, transcript=completed("Done."))
    assert run(match_replies(ctx, NOW + 30)) == 1
    stored = rows(ctx), messages(ctx)
    conductor._let_go(ctx, before, float(NOW + 31), float(NOW + 160))
    assert (rows(ctx), messages(ctx)) == stored and stored[0][0]["state"] == "replied"
    assert logged(caplog, "conductor.let_go") == []


def test_a_positron_chats_message_is_withheld_in_the_event_of_its_let_go(tmp_path):
    positron = "9b8a7c6d-1794005000"  # the Positron group's session, a conductor's, as the route's own case has it
    ctx, d = route.setup(tmp_path)
    run(relisted(ctx, conductors=[conductor_row("director", positron)],
                 others={positron: {"conductor_name": "director"}}))
    chat_id = f"chat:{positron}"
    ctx.run = answering(ctx.calls, identity={**IDENTITY, "session": positron})

    async def go():
        async with client_for(build_app(ctx)) as c:
            await route.post(c, d, "/v1/chats", {"session": positron})
            body = {"message_id": MID, "text": "Status, please.", "as_command": False, "confirm": None, "hold_ms": 0}
            assert (await route.post(c, d, f"/v1/chats/{chat_id}/messages", body)).status == 202
            await ctx.holds.tick(NOW)

    run(go())
    assert states(ctx) == ["sent"] and get_item(ctx.db, chat_id)["positron"] is True
    listing = hera_listing(ctx)
    for at in (10, 70, 131):
        assert read(ctx, listing, at, there=False, session=positron) == 0
    assert states(ctx) == ["gone"]
    told = [event["data"] for event in events_after(ctx.db, 0, 500) if event["type"] == "message"]
    assert all(message["withheld"] and message["text"] is None for message in told)
    assert told[-1]["delivery"]["state"] == "session_stopped"
    (john,) = messages(ctx, chat_id)
    assert (john["text"], john["delivery"]["line"]) == ("Status, please.", GONE_LINE)  # stored whole


def test_a_send_let_go_brings_no_chat_back(tmp_path):
    # A send that ends held for want of a reply brings a chat that had moved on back for its line (C1.8's rule
    # 10). One let go brings nothing back: its session is gone, and there is nothing for him to check there.
    ctx, _ = sent_message(tmp_path)
    put_item(ctx.db, close(get_item(ctx.db, STEWARD_CHAT), "resolved_elsewhere", "moved_on", float(NOW), ctx.cfg.tz),
             float(NOW), ctx.tag_key)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    for at in (10, 70, 131):
        assert read(ctx, listing, at, there=False) == 0
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert states(ctx) == ["gone"] and (chat["state"], chat["stream"], chat["reason"]["code"]) == (
        "resolved_elsewhere", None, "moved_on")
    assert (chat["chat"]["turn"], messages(ctx)[0]["delivery"]["line"]) == ("john", GONE_LINE)


def test_a_send_typed_and_not_yet_seen_in_its_record_is_left_to_its_watch(tmp_path):
    ctx, _ = sent_message(tmp_path)
    conductor._watch(ctx, rows(ctx)[0]["send_id"], 0, float(NOW))
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    for at in (10, 70, 131, 400):
        assert read(ctx, listing, at, there=False) == 0
    assert states(ctx) == ["sent"] and polls(ctx) == []
    assert read(ctx, listing, 601, there=False) == 0 and states(ctx) == ["uncertain"]  # the watch's own end


def test_a_send_is_judged_by_the_host_of_its_chat_or_else_of_its_item_and_by_none_where_the_store_holds_neither(
        tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = route.setup(tmp_path)
    ctx.run = answering(ctx.calls)
    assert get_item(ctx.db, STEWARD_CHAT) is None and get_item(ctx.db, STQ)["asker"]["host"] == "hera"
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    run(send(ctx, steward_session(ctx), "nix-4 A", chat_id=STEWARD_CHAT, op="answer", item_id=STQ))
    listing = hera_listing(ctx)
    for at in (10, 70, 131, 400):
        assert read(ctx, listing, at, there=False) == 0
    digest, answer = rows(ctx)
    assert (digest["state"], answer["state"]) == ("sent", "gone")
    assert logged(caplog, "conductor.let_go") == [{"send": answer["send_id"], "code": "session_gone", "was": "sent"}]


def test_a_send_let_go_is_pruned_with_the_sends_that_ended(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    for at in (10, 70, 131):
        assert read(ctx, listing, at, there=False) == 0
    assert states(ctx) == ["gone"]
    prune(ctx.db, NOW + CLOSED_ITEMS_KEPT_S - 10)
    assert states(ctx) == ["gone"]
    prune(ctx.db, NOW + CLOSED_ITEMS_KEPT_S + 10)
    assert states(ctx) == []


def test_an_answer_to_a_steward_whose_send_was_let_go_was_delivered(tmp_path):
    # The steward executor gone between the send's settle and its own write, as its own cases have it
    # (`test_steward_answers`), and the send's row let go before the engine's settle reads it: the text was typed
    # and agent-deck said so, so the answer was delivered, as from a row `held` or `replied`.
    ctx = stewards.fleet(tmp_path)
    ctx.clock.t = stewards.SENT_AT
    answer = stewards.in_flight(ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE answers SET payload = json_set(payload, '$.send_id', ?)", (stewards.LINK,))
    got = run(send(ctx, ctx.catalog.session(SID), "nix-4 A", chat_id=f"chat:{SID}", op="answer", item_id=STQ,
                   device_id=stewards.DEVICE, hold_id=answer["hold_id"], send_id=stewards.LINK))
    assert got["state"] == "sent"
    with txn(ctx.db):
        ctx.db.execute("UPDATE conductor_sends SET state = 'gone' WHERE send_id = ?", (stewards.LINK,))
    engine, _ = stewards.engine_for(ctx)
    item = stewards.tick(ctx, engine, stewards.SENT_AT + 10)
    assert [row["state"] for row in stewards.send_rows(ctx)] == ["gone"]
    assert (item["state"], item["stream"], item["answer"]["receipt"]["state"], stewards.answers_row(ctx)[0]) == (
        "answered", None, "sent", "sent")


def test_one_send_that_cannot_be_judged_is_not_the_others(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    first, second = rows(ctx)
    judged = conductor._session_gone

    def unreadable(ctx, row, *rest):
        if row["send_id"] == first["send_id"]:
            raise ValueError("a chat that cannot be read")
        return judged(ctx, row, *rest)

    monkeypatch.setattr(conductor, "_session_gone", unreadable)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    for at in (10, 70, 131):
        assert read(ctx, listing, at, there=False) == 0
    assert states(ctx) == ["sent", "gone"]
    assert [poll["request"]["prompt"] for poll in polls(ctx)] == ["Status, please.", "digest"] * 3  # read on
    assert logged(caplog, "conductor.match_failed") == [{"send": first["send_id"], "error": "valueerror"}] * 3
    monkeypatch.undo()
    for at in (140, 200, 261):  # judged again, from its own first listing
        assert read(ctx, listing, at, there=False) == 0
    assert states(ctx) == ["gone", "gone"]
    assert [line["send"] for line in logged(caplog, "conductor.let_go")] == [second["send_id"], first["send_id"]]


def test_the_notes_of_a_send_that_is_read_no_more_are_dropped(tmp_path):
    ctx, _ = sent_message(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    ctx.run = answering(ctx.calls, transcript=FAILED)
    listing = hera_listing(ctx)
    assert read(ctx, listing, 10, there=False) == 0
    assert (set(ctx.polls.absent), ctx.polls.failing) == ({send_id}, {send_id})
    assert read(ctx, listing, 3660, got=False) == 0 and states(ctx) == ["held"]  # its hour over, on a failed listing
    assert (set(ctx.polls.absent), ctx.polls.failing) == ({send_id}, {send_id})
    assert read(ctx, listing, 86400 + 600, got=False) == 0  # its day over: read no more
    assert states(ctx) == ["held"] and (ctx.polls.absent, ctx.polls.failing) == ({}, set())


def test_a_session_that_the_listing_names_again_is_forgotten_as_absent(tmp_path):
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    assert read(ctx, listing, 10, there=False) == 0 and len(ctx.polls.absent) == 1
    assert read(ctx, listing, 70) == 0 and ctx.polls.absent == {}


# The start: the sends that a new process finds still read are judged by the same rule, and summed once.

def test_what_a_start_let_go_of_the_sends_it_found_is_summed_in_one_line(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    assert read(ctx, listing, 5) == 0  # the process's first tick: two sends are read
    run(send(ctx, steward_session(ctx), "digest", chat_id=STEWARD_CHAT, op="digest"))  # made after it: not the start's
    for at in (10, 70, 131):
        assert read(ctx, listing, at, there=False) == 0
    assert states(ctx) == ["gone"] * 3 and len(logged(caplog, "conductor.let_go")) == 3
    assert read(ctx, listing, 304, there=False) == 0 and logged(caplog, "conductor.start_judged") == []
    assert read(ctx, listing, 305, there=False) == 0  # five minutes after the first tick
    summed = [{"polled": 2, "let_go": 2, "code": "session_gone"}]
    assert logged(caplog, "conductor.start_judged") == summed
    assert read(ctx, listing, 900, there=False) == 0 and logged(caplog, "conductor.start_judged") == summed


def test_a_start_that_let_nothing_go_says_so_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    for at in (5, 200, 400, 700):
        assert read(ctx, listing, at) == 0
    assert states(ctx) == ["sent"]
    assert logged(caplog, "conductor.start_judged") == [{"polled": 1, "let_go": 0, "code": "session_gone"}]
    for at in (710, 770, 831):  # a send let go after the start's five minutes has its own line and no other
        assert read(ctx, listing, at, there=False) == 0
    assert states(ctx) == ["gone"] and len(logged(caplog, "conductor.start_judged")) == 1


# The engine's tick: rule 9 takes the chat out for its session, and the send is let go under it.

def test_the_engines_ticks_let_the_send_go_while_rule_9_closes_its_chat_and_nothing_fails(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = sent_message(tmp_path)
    ctx.run = answering(ctx.calls)
    listing = hera_listing(ctx)
    sessions = {key: session for key, session in ctx.catalog.sessions().items() if key != SID}
    for at in (10, 70, 131, 200):
        ctx.clock.advance(NOW + at - ctx.clock.now())
        listing.update(rows=[row for row in LISTED if row["id"] != SID])
        run(ctx.catalog.refresh_local())
        sources = FakeSources(now=ctx.clock.now(), router_rows=[], stewards={}, sessions=sessions,
                              hosts=ctx.catalog.hosts())
        run(Engine(ctx, sources).tick())
    chat = get_item(ctx.db, STEWARD_CHAT)
    assert states(ctx) == ["gone"] and (chat["stream"], chat["chat"]["turn"]) == (None, "john")
    assert messages(ctx)[0]["delivery"]["line"] == GONE_LINE
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [line["event"] for line in lines if line["event"].endswith("failed")] == []
    assert len(logged(caplog, "conductor.let_go")) == 1
