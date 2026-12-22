"""The push sender (C7.5, C7.9, C7.10; the design of 2026-11-16, 10.2's "Payload", "Answers" and "Outage", and
10.3): a queue for each device that holds a subscription, the payload of one attempt, whose title and body are the
composer's own, what an acceptance writes, and what an answer that is none does: the retries, an expiry, a device's
own outage, the `push-down` notice and the push carrier's health; and a close, which each device is sent the line of
where its own card stands and never a clear. Each test stands on `push_ctx`, whose push service is the fixture
fleet's fake with no socket, and time is the context's clock; the last test alone makes a sender with no `post` and
serves that fake on a free port of 127.0.0.1, so that the sender's own call is run once (`pushcall.send`)."""
import hashlib
import json
import logging
import sqlite3
from types import SimpleNamespace

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from agent_inbox.api.reads import current_counts
from agent_inbox.clock import ts
from agent_inbox.devfleet import fakepush
from agent_inbox.executors import native
from agent_inbox.executors.router import send_router_answer
from agent_inbox.health import Notices
from agent_inbox.lifecycle import close, inbox_badge, reopen, stream_of
from agent_inbox.model import blank_item, summary_tag, tag_of
from agent_inbox.notify import compose, policy, push, pushcall, webpush
from agent_inbox.notify.compose import encode
from agent_inbox.notify.pushcall import Answer
from agent_inbox.pairing import revoke_device
from agent_inbox.readers.catalog import HostState
from agent_inbox.receipts import new_receipt
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.run import RunResult
from agent_inbox.store import get_item, meta_get, notification, open_items, put_item, set_notified, txn
from agent_inbox.vocab import NOTIFICATION, RECEIPTS, REPLACEMENTS
from tests.helpers import (CTX_NOW, blocking_chat, contract_blocks, enrol_web, ha_answer_row, ha_due, ha_step, poll,
                           push_ctx, pushes, router_row, run)
from tests.test_policy import answer_refused, leave
from tests.test_router_executor import (ANSWER, APP, ITEM, SENDING, answered, answers_row, engine_over, expired,
                                        in_its_run, r1, recording)

D1 = json.loads(contract_blocks("1.7")[0])
NOTHING = "0" * 22


def card_of(ctx, item, level="active"):
    """What the composer makes of `item` for Home Assistant: a push carries its title and its body."""
    return compose.compose_item(item, level=level, key=ctx.tag_key, tz=ctx.cfg.tz, issue=lambda *button: NOTHING,
                                later=lambda: NOTHING, origin=ctx.cfg.origin)


def queue_of(ctx, device=None):
    return [(row["device_id"], row["what"], row["tag"], row["level"]) for row in ctx.notifier.push.queued(device)]


def cards(ctx):
    return {(row["device_id"], row["tag"]): (row["result"], row["count"])
            for row in ctx.db.execute("SELECT * FROM push_cards")}


def send(ctx, device, tag, what="item", now=CTX_NOW, **kw):
    with txn(ctx.db):
        ctx.notifier.push.enqueue(device, tag, what, now, **kw)


def test_a_card_goes_encrypted_to_its_device_under_its_tag_and_is_recorded(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, item = ctx.notifier.push, poll(ctx)
    assert sender.on() and sender.devices() == [mac] and push.next_decision(ctx.db) == 1
    send(ctx, mac, item["tag"], level="active", decision=1)
    assert run(sender.pump(CTX_NOW)) == 1 and sender.queued() == []
    made = card_of(ctx, item)
    (pushed,) = pushes(ctx)
    assert pushed == (mac, {"v": 1, "kind": "item", "tag": item["tag"], "title": made["title"], "body": made["body"],
                            "level": "active", "path": "/item/" + item["tag"],
                            "badge": inbox_badge(open_items(ctx.db)), "at": ts(CTX_NOW), "stale": []})
    assert list(pushed[1]) == ["v", "kind", "tag", "title", "body", "level", "path", "badge", "at", "stale"]
    call = fakepush.calls(ctx.cfg)[0]
    assert (call["ttl"], call["topic"], call["urgency"], call["vapid"]) == (86400, item["tag"], "high", "ok")
    assert dict(ctx.db.execute("SELECT * FROM push_cards").fetchone()) == {
        "device_id": mac, "tag": item["tag"], "item_id": item["id"], "level": "active", "first_at": CTX_NOW,
        "last_at": CTX_NOW, "count": 1, "result": "sent", "closed_at": None}
    assert push.subscription(ctx.db, mac)["last_ok_at"] == CTX_NOW
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 0             # a push has no button
    send(ctx, mac, item["tag"], level="passive", now=CTX_NOW + 30)                          # the card again, quietly
    ctx.clock.t += 30
    assert run(sender.pump(ctx.clock.now())) == 1 and fakepush.calls(ctx.cfg)[1]["urgency"] == "low"
    row = ctx.db.execute("SELECT first_at, last_at, count, level FROM push_cards").fetchone()
    assert tuple(row) == (CTX_NOW, CTX_NOW + 30, 2, "passive")


def test_a_pushs_badge_is_the_number_on_the_pages_title_and_not_c2_6s(tmp_path):
    # John's J250 of 2026-12-20 ("it wasn't showing me a badge"; CC-224): the service worker sets the app badge, the
    # Dock's or a home screen's, to a push's `badge`, which is the number that a paired page's title carries
    # (`lifecycle.inbox_badge`, J242's count). A chat and a notice that neither block nor are time-sensitive are rows
    # of the Inbox, and so is a question on an unreachable host, gathered under its host's row; C2.6's `badge`, which
    # a push carried until CC-224, counts none of the three.
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, item = ctx.notifier.push, poll(ctx)
    ctx.catalog.set_hosts({**ctx.catalog.hosts(), "clio": HostState(False, CTX_NOW - 600, None)})
    poll(ctx, item_id="qna:00000000000c", asker={**item["asker"], "host": "clio"})
    chat = blocking_chat(ctx)
    chat = {**chat, "blocking": {**chat["blocking"], "value": False}}
    put_item(ctx.db, {**chat, "stream": stream_of(chat)}, ctx.clock.now(), ctx.tag_key)
    notice = {**blank_item("pipe:router-changed:1", "notice", "menu"), "since": ts(CTX_NOW), "ask": "Router changed"}
    put_item(ctx.db, {**notice, "stream": stream_of(notice)}, ctx.clock.now(), ctx.tag_key)
    held = open_items(ctx.db)
    assert sorted((one["kind"], one["stream"], one["blocking"]["value"]) for one in held) == [
        ("chat", "rest", False), ("notice", "rest", False), ("poll", "blocking", True), ("poll", "blocking", True)]
    assert (inbox_badge(held), current_counts(ctx)["badge"]) == (4, 1)
    send(ctx, mac, item["tag"], level="active", decision=1)
    send(ctx, mac, tag_of("push-test", ctx.tag_key), "test")
    assert run(sender.pump(CTX_NOW)) == 2
    assert [(body["kind"], body["badge"]) for _, body in pushes(ctx)] == [("item", 4), ("test", 4)]
    # Its card is the item's as before (C7.10): only the badge's number is another.
    assert pushes(ctx)[0][1]["title"] == card_of(ctx, item)["title"]


def test_a_devices_queue_keeps_one_card_a_tag_and_each_device_has_its_own(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    one, two = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    send(ctx, mac, one["tag"], level="active"); send(ctx, mac, two["tag"], level="passive")
    send(ctx, pad, one["tag"], level="active")
    send(ctx, mac, one["tag"], level="passive")             # the same card again: its row keeps its place
    assert queue_of(ctx, mac) == [(mac, "item", one["tag"], "passive"), (mac, "item", two["tag"], "passive")]
    send(ctx, mac, one["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    assert queue_of(ctx, mac) == [(mac, "item", two["tag"], "passive"), (mac, "replacement", one["tag"], None)]
    assert queue_of(ctx, pad) == [(pad, "item", one["tag"], "active")]
    for what in ("summary", "summary", "test", "test"):
        send(ctx, pad, tag_of("push-test", ctx.tag_key), what)
    assert [what for _, what, _, _ in queue_of(ctx, pad)] == ["item", "summary", "test"]
    send(ctx, "ffffffffffff", one["tag"], level="active")   # no subscription: nothing is queued
    assert len(ctx.notifier.push.queued()) == 5
    with pytest.raises(ValueError):                         # a push device is never sent a clear
        send(ctx, mac, one["tag"], "clear")


def test_a_push_acceptance_sets_notified_only_where_the_tag_has_no_row(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    fresh, joined = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    with txn(ctx.db):
        set_notified(ctx.db, joined["tag"], joined["id"], CTX_NOW, ctx.tag_key, result="summarized", first_at=CTX_NOW)
    before = dict(notification(ctx.db, joined["tag"]))
    for item in (fresh, joined):
        send(ctx, mac, item["tag"], level="passive")
    run(ctx.notifier.push.pump(CTX_NOW))
    assert get_item(ctx.db, fresh["id"])["notified"] == {
        "level": "passive", "buttons": [], "first_at": ts(CTX_NOW), "last_at": ts(CTX_NOW), "count": 0,
        "result": "pushed", "cleared_at": None}
    assert dict(notification(ctx.db, joined["tag"])) == before                             # a row that exists is left
    ctx.clock.t += 60
    send(ctx, pad, fresh["tag"], level="active", now=ctx.clock.now())
    run(ctx.notifier.push.pump(ctx.clock.now()))
    assert get_item(ctx.db, fresh["id"])["notified"]["last_at"] == ts(CTX_NOW)             # the first acceptance's
    assert cards(ctx) == {(mac, fresh["tag"]): ("sent", 1), (mac, joined["tag"]): ("sent", 1),
                          (pad, fresh["tag"]): ("sent", 1)}


def test_a_decision_counts_once_at_its_first_acceptance_and_only_where_it_is_to_count(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender, item, other = ctx.notifier.push, poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    counted = lambda: ctx.notifier.sender.sent_today(ctx.clock.now())
    for device in (mac, pad):
        send(ctx, device, item["tag"], level="active", decision=7, counts=True)
        send(ctx, device, other["tag"], level="active", decision=8, counts=False)
    assert run(sender.pump(CTX_NOW)) == 4 and counted() == 1                               # decision 7, once
    assert meta_get(ctx.db, "ha_day") == json.dumps({"day": "2026-11-07", "n": 1})


def test_a_sessions_question_that_lists_no_option_reaches_the_phone_as_ask_and_no_poll(tmp_path):   # CC-197, CC-203
    ctx, _, (mac,) = push_ctx(tmp_path)
    asked = poll(ctx, item_id="page:" + "e6" * 16, options=[],
                 native={**D1["native"], "router_id": None, "tool_use_id": "call_1"})
    listed = poll(ctx)                                      # D1 itself, which lists its options
    for item in (asked, listed):
        send(ctx, mac, item["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    answer_refused(ctx, asked["id"])                        # refused, its question gone: its line, the same title
    send(ctx, mac, asked["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    run(ctx.notifier.push.pump(CTX_NOW))
    assert [(payload["kind"], payload["title"]) for _, payload in pushes(ctx)] == [
        ("item", "ASK · ares-pipeline · hera"), ("item", "POLL · ares-pipeline · hera"),
        ("replacement", "ASK · ares-pipeline · hera")]


def test_a_positron_items_payload_says_only_positron_item_and_no_payload_holds_its_words(tmp_path):   # Review Focus 1
    ctx, _, (mac,) = push_ctx(tmp_path)
    words = ("Rotate the staging key", "vault-rotation", "keyhost-9", "Rotate now", "Leave it")
    asker = {**D1["asker"], "title": words[1], "host": words[2]}
    hidden = poll(ctx, positron=True, ask=words[0] + "?", asker=asker,
                  options=[{**D1["options"][0], "label": words[3]}, {**D1["options"][1], "label": words[4]}])
    send(ctx, mac, hidden["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    answer_refused(ctx, hidden["id"])                       # refused, its question gone: a withdrawal's line
    send(ctx, mac, hidden["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    run(ctx.notifier.push.pump(CTX_NOW))
    first, second = [payload for _, payload in pushes(ctx)]
    assert (first["kind"], first["title"], first["body"]) == ("item", "", NOTIFICATION["positron"][0])
    assert (second["kind"], second["title"], second["level"]) == ("replacement", "", "passive")
    sent = json.dumps([first, second])
    assert not [word for word in words if word in sent]
    assert first["path"] == "/item/" + hidden["tag"] and hidden["id"] not in sent           # the tag, never the id


def test_no_payload_passes_3000_bytes_and_one_that_would_takes_the_unfit_line(tmp_path, monkeypatch):   # Review Focus 1
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender = ctx.notifier.push
    big = [poll(ctx, item_id=f"qna:{n:012x}", **over) for n, over in enumerate((
        {"ask": "x" * 1390}, {"ask": "\u00e9" * 1380}, {"ask": "\u00e9" * 988 + "x" * 44},
        {"command": {"text": "c" * 4096, "warning": None, "clipped": False}}), 1)]
    for item in big:
        send(ctx, mac, item["tag"], level="active")
    for row, item in zip(sender.queued(mac), big):
        payload = sender.payload(row, CTX_NOW)
        assert len(encode(payload)) <= 3000 and payload["body"] == card_of(ctx, item)["body"]
    assert push.PAYLOAD_MAX == 3000
    monkeypatch.setattr(push, "PAYLOAD_MAX", 300)           # as if a body could ever pass the bound
    row = sender.queued(mac)[0]
    small = sender.payload(row, CTX_NOW)
    assert small["body"] == NOTIFICATION["unfit"][0] and small["title"] == card_of(ctx, big[0])["title"]
    assert len(encode(small)) <= 300
    answer_refused(ctx, big[0]["id"])
    send(ctx, mac, big[0]["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO push_cards VALUES (?, ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (mac, big[0]["tag"], big[0]["id"]))
    monkeypatch.setattr(push, "PAYLOAD_MAX", 150)
    line = sender.payload(sender.queued(mac, "replacement")[0], CTX_NOW)
    assert line["body"] == REPLACEMENTS["not_sent"]


def test_a_row_no_longer_wanted_is_dropped_unposted(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, gone, back, never = ctx.notifier.push, poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa"), poll(
        ctx, item_id="qna:bbbbbbbbbbbb")
    send(ctx, mac, gone["tag"], level="active")             # its item leaves the stream before the attempt
    leave(ctx, gone["id"])
    with txn(ctx.db):                                       # a card of `back` stood, and it is in the stream again
        ctx.db.execute("INSERT INTO push_cards VALUES (?, ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (mac, back["tag"], back["id"]))
    send(ctx, mac, back["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    leave(ctx, never["id"])                                 # closed, and nothing was ever accepted under its tag
    send(ctx, mac, never["tag"], "replacement", line={"code": "withdrawn", "args": {}})
    send(ctx, mac, tag_of("push-test", ctx.tag_key), "test", level="active")
    assert run(sender.pump(CTX_NOW)) == 1 and sender.queued() == []
    ((_, test),) = pushes(ctx)
    assert (test["kind"], test["title"], test["body"], test["path"], test["level"]) == (
        "test", NOTIFICATION["summary_title"][0], NOTIFICATION["push_test"][0], "/stream", "active")
    assert (mac, tag_of("push-test", ctx.tag_key)) not in cards(ctx)                       # a test leaves no card


def test_the_notice_of_a_host_whose_name_is_withheld_is_pushed_as_a_positron_item_is(tmp_path):     # Review Focus 1
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, on_work = ctx.notifier.push, {**D1["asker"], "host": "workhost"}
    poll(ctx, item_id="qna:aaaaaaaaaaa1", asker=on_work, positron=True)     # the host's one item is a Positron item
    notice = Notices(ctx).open("host-workhost", ctx.clock.now(), host="workhost", n=1)
    assert "workhost" in notice["ask"] and notice["positron"] is False
    send(ctx, mac, notice["tag"], level="time-sensitive")
    (row,) = sender.queued(mac)
    withheld = sender.payload(row, CTX_NOW)
    assert (withheld["title"], withheld["body"]) == ("", NOTIFICATION["positron"][0])
    assert withheld["level"] == "time-sensitive" and "workhost" not in json.dumps(withheld)
    poll(ctx, item_id="qna:aaaaaaaaaaa2", asker=on_work)                    # a personal item there: the notice whole
    assert sender.payload(row, CTX_NOW)["body"] == notice["ask"]


def test_an_answer_that_is_no_acceptance_ends_its_devices_round_and_no_other(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender, one, two = ctx.notifier.push, poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    for device in (mac, pad):
        send(ctx, device, one["tag"], level="active"); send(ctx, device, two["tag"], level="passive")
    to_the_fake, macs, asked = sender.post, push.state_json(ctx.db, mac)["endpoint_sha256"], []

    async def post(endpoint, body, headers):
        assert not ctx.db.in_transaction                    # the call is made with no transaction open
        asked.append(endpoint.sha256 == macs)
        return Answer(503) if endpoint.sha256 == macs else await to_the_fake(endpoint, body, headers)

    sender.post = post
    assert run(sender.pump(CTX_NOW)) == 2 and asked == [True, False, False]     # the older device first, and once
    assert queue_of(ctx) == [(mac, "item", one["tag"], "active"), (mac, "item", two["tag"], "passive")]
    assert [device for device, _ in pushes(ctx)] == [pad, pad] and set(cards(ctx)) == {(pad, one["tag"]),
                                                                                       (pad, two["tag"])}
    assert push.subscription(ctx.db, mac)["last_ok_at"] is None


# The push service's answers (C7.9's push carrier, C7.10's Answers): retries, expiry, a device's outage, `push-down`.

@pytest.fixture
def any_status(monkeypatch):
    """The fleet's fake told that it may answer 500 and 503 as well: `fakepush.answer_with` takes the four statuses
    of `fakepush.ANSWERS` and no other (CC-92), and a test of an answer that is neither an acceptance, an expiry nor
    a 429 needs one more. The fake answers whatever status it was told, so the list is all that is widened, for the
    test alone."""
    monkeypatch.setattr(fakepush, "ANSWERS", (*fakepush.ANSWERS, 500, 503))


def tag_of_summary(ctx):
    return summary_tag(ctx.tag_key)


def attempts(ctx, device):
    return [(row["what"], row["attempts"], row["next_at"], row["first_failed_at"]) for row in ctx.notifier.push.queued(device)]


def pump_at(ctx, dt):
    ctx.clock.t = CTX_NOW + dt
    return run(ctx.notifier.push.pump(ctx.clock.now()))


def test_an_answer_that_is_not_201_keeps_its_place_and_is_tried_again_by_the_waits(tmp_path, any_status):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    one, two = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    for tag in (one["tag"], two["tag"]):                    # time-sensitive, so that the outage at 120 s leaves both queued
        send(ctx, mac, tag, level="time-sensitive")
    fakepush.answer_with(ctx.cfg, 500)
    assert pump_at(ctx, 0) == 0 and attempts(ctx, mac) == [("item", 1, CTX_NOW + 5, CTX_NOW), ("item", 0, CTX_NOW, None)]
    assert pump_at(ctx, 4) == 0 and len(fakepush.calls(ctx.cfg)) == 1                      # not before its wait
    for at, waited in ((5, 10), (15, 20), (35, 40), (75, 60), (135, 60)):
        assert pump_at(ctx, at) == 0 and attempts(ctx, mac)[0][2] == CTX_NOW + at + waited
    assert attempts(ctx, mac)[0][1:] == (6, CTX_NOW + 195, CTX_NOW) and attempts(ctx, mac)[1][1] == 0
    fakepush.answer_with(ctx.cfg, 201)
    send(ctx, pad, one["tag"], level="active", now=ctx.clock.now())
    assert pump_at(ctx, 140) == 1 and [d for d, _ in pushes(ctx)] == [pad]                 # another device goes on
    assert pump_at(ctx, 195) == 2 and ctx.notifier.push.queued() == []                     # both, in their order


def test_a_429s_retry_after_is_kept_where_it_is_longer_than_the_wait(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    send(ctx, mac, poll(ctx)["tag"], level="active")
    fakepush.answer_with(ctx.cfg, 429, 90)
    assert pump_at(ctx, 0) == 0 and attempts(ctx, mac)[0][2] == CTX_NOW + 90
    fakepush.answer_with(ctx.cfg, 429, 2)
    assert pump_at(ctx, 90) == 0 and attempts(ctx, mac)[0][2] == CTX_NOW + 90 + 10         # the second wait, not 2 s
    fakepush.answer_with(ctx.cfg, 429)
    assert pump_at(ctx, 100) == 0 and attempts(ctx, mac)[0][2] == CTX_NOW + 100 + 20


def test_a_404_or_a_410_ends_the_subscription_and_drops_its_queue_and_its_cards(tmp_path):
    for n, status in enumerate((404, 410)):
        ctx, _, (mac, pad) = push_ctx(tmp_path / str(n), browsers=2)
        item = poll(ctx)
        with txn(ctx.db):
            ctx.db.execute("INSERT INTO push_cards VALUES (?, 'fedcba9876543210', NULL, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                           (mac,))
        send(ctx, mac, item["tag"], level="active"); send(ctx, mac, item["tag"], "summary")
        fakepush.answer_with(ctx.cfg, status)
        assert pump_at(ctx, 0) == 0
        row = push.subscription(ctx.db, mac)
        assert row["state"] == "expired" and ctx.notifier.push.devices() == [pad]
        assert ctx.notifier.push.queued(mac) == [] and cards(ctx) == {}
        assert push.state_json(ctx.db, mac)["state"] == "expired"
        last = json.loads(ctx.db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()["body"])
        assert (last["op"], last["device_id"], last["why"]) == ("push-unsubscribe", mac, "expired")
        send(ctx, mac, item["tag"], level="active")                                        # nothing more is queued for it
        assert ctx.notifier.push.queued(mac) == []


def test_a_devices_outage_opens_after_120_s_joins_its_queued_first_cards_and_ends_with_an_acceptance(tmp_path, any_status):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    first, second, urgent, standing = (poll(ctx, item_id=f"qna:{n:012x}") for n in range(1, 5))
    with txn(ctx.db):                                       # a card of `standing` is on the Mac already
        ctx.db.execute("INSERT INTO push_cards VALUES (?, ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (mac, standing["tag"], standing["id"]))
    send(ctx, mac, first["tag"], level="active"); send(ctx, mac, second["tag"], level="passive")
    send(ctx, mac, urgent["tag"], level="time-sensitive"); send(ctx, mac, standing["tag"], level="passive")
    fakepush.answer_with(ctx.cfg, 503)
    for at in (0, 5, 15, 35, 75):
        pump_at(ctx, at)
    assert push.subscription(ctx.db, mac)["outage_open"] == 0 and not ctx.notifier.push.out(mac, ctx.clock.now())
    pump_at(ctx, 135)                                       # 120 s and more since the first failure
    row = push.subscription(ctx.db, mac)
    assert (row["outage_open"], row["failed_at"], row["state"]) == (1, CTX_NOW, "failing")
    assert ctx.notifier.push.out(mac, ctx.clock.now()) and not ctx.notifier.push.out(pad, ctx.clock.now())
    assert [(what, tag) for _, what, tag, _ in queue_of(ctx, mac)] == [
        ("item", urgent["tag"]), ("item", standing["tag"]), ("summary", tag_of_summary(ctx))]
    assert [cards(ctx)[(mac, item["tag"])][0] for item in (first, second)] == ["summarized"] * 2
    fakepush.answer_with(ctx.cfg, 201)
    assert pump_at(ctx, 200) == 3
    row = push.subscription(ctx.db, mac)
    assert (row["outage_open"], row["failed_at"], row["ended_at"], row["state"]) == (0, None, CTX_NOW + 200, "ok")
    assert ctx.notifier.push.out(mac, CTX_NOW + 379) and not ctx.notifier.push.out(mac, CTX_NOW + 380)
    assert pushes(ctx)[-1][1]["body"] == "2 blocking items from hera"


def test_a_start_makes_every_row_due_and_opens_no_outage(tmp_path, any_status):
    ctx, _, (mac,) = push_ctx(tmp_path)
    send(ctx, mac, poll(ctx)["tag"], level="active")
    fakepush.answer_with(ctx.cfg, 503)
    pump_at(ctx, 0)
    ctx.clock.t = CTX_NOW + 1
    ctx.notifier.push.at_start(ctx.clock.now())
    assert attempts(ctx, mac)[0][2] == CTX_NOW + 1 and push.subscription(ctx.db, mac)["outage_open"] == 0
    assert Notices(ctx).open_checks() == set()


def test_push_down_is_open_while_every_device_is_in_its_outage_and_clears_with_the_first_201(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    item = poll(ctx)
    health = lambda: ctx.notifier.health(ctx.clock.now())["push"]
    assert health() == {"state": "ok", "devices": 2}
    def outage(device, failed_at):
        with txn(ctx.db):
            ctx.db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing' "
                           "WHERE device_id = ?", (failed_at, device))
            ctx.notifier.push.enqueue(device, item["tag"], "item", failed_at, level="time-sensitive")
    outage(mac, CTX_NOW - 300)
    ctx.notifier.push.check_down(CTX_NOW)
    assert Notices(ctx).open_checks() == set() and health() == {"state": "ok", "devices": 2}     # one of two
    outage(pad, CTX_NOW - 200)
    ctx.notifier.push.check_down(CTX_NOW)
    notice = get_item(ctx.db, "pipe:push-down:1")
    assert notice["ask"] == "Web push down since 14:16" and notice["time_sensitive"]["value"] is True
    assert health() == {"state": "down", "devices": 2}
    run(ctx.notifier.push.pump(CTX_NOW))                    # the fake answers 201: both return
    ctx.notifier.push.check_down(CTX_NOW)
    assert get_item(ctx.db, "pipe:push-down:1")["state"] == "cleared" and health() == {"state": "ok", "devices": 2}
    for device in (mac, pad):
        push.unsubscribe(ctx.db, device, "device", CTX_NOW)
    assert health() == {"state": "off", "devices": 0}


def test_no_failure_of_a_post_says_the_endpoint_the_token_or_the_body(tmp_path, caplog, any_status):   # Review Focus 2
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _, (mac, pad, third) = push_ctx(tmp_path, browsers=3)
    item = poll(ctx, ask="Shall the migration run tonight?")
    secrets = [push.subscription(ctx.db, device)["endpoint"].rpartition("/")[2] for device in (mac, pad, third)]
    async def failing(endpoint, body, headers):
        failing.seen.append(headers["Authorization"])
        raise RuntimeError(endpoint.url + " " + headers["Authorization"])                # an error that holds both
    failing.seen = []
    for device in (mac, pad, third):
        send(ctx, device, item["tag"], level="active")
    fakepush.answer_with(ctx.cfg, 503)
    pump_at(ctx, 0)                                         # a status that is not 201
    fakepush.answer_with(ctx.cfg, 410)
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_queue SET next_at = ? WHERE device_id = ?", (CTX_NOW, pad))
        ctx.db.execute("UPDATE push_queue SET next_at = ? WHERE device_id != ?", (CTX_NOW + 999, pad))
        ctx.db.execute("UPDATE push_subscriptions SET endpoint = 'https://evil.example/' || ? WHERE device_id = ?",
                       (secrets[2], third))
    pump_at(ctx, 1)                                         # an expiry
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_queue SET next_at = ?", (CTX_NOW,))
    ctx.notifier.push.post = failing
    pump_at(ctx, 2)                                         # an error of the call's own, and a refused address
    logged = [r.getMessage() for r in caplog.records if r.name == "agent_inbox"]
    events = [json.loads(line) for line in logged]
    assert {event["event"] for event in events} >= {"push.post_failed", "push.expired", "push.endpoint_refused"}
    # The fake's host is no code, so the logging rule writes it by its length and its SHA-256 (C7.10), as it does in
    # `push.subscribed`: the line names the host 127.0.0.1 in the one form that a log holds it in.
    fakes = {"len": 9, "sha256": hashlib.sha256(b"127.0.0.1").hexdigest()}
    assert [e for e in events if e["event"] == "push.post_failed" and e.get("status") == 503][0]["host"] == fakes
    assert [e for e in events if e["event"] == "push.post_failed" and e.get("cause") == "error"][0]["error"] == "runtimeerror"
    everything = "".join(logged) + "".join(row["body"] for row in ctx.db.execute("SELECT body FROM audit")) + json.dumps(
        ctx.notifier.health(ctx.clock.now()))
    token = failing.seen[0].split("t=")[1].split(",")[0]
    for hidden in (*secrets, token, "Shall the migration", "evil.example/"):
        assert hidden not in everything
    said = json.loads(ctx.db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()["body"])
    assert (said["device_id"], said["why"], said["host"]) == (third, "expired", "evil.example")   # the host, and its hash
    assert said["endpoint_sha256"] == hashlib.sha256(f"https://evil.example/{secrets[2]}".encode()).hexdigest()
    assert [e for e in events if e["event"] == "push.endpoint_refused"] == [
        {"at": events[-1]["at"], "event": "push.endpoint_refused", "device_id": third}]     # the device alone


def failures(caplog):
    """The log's lines of a push that was not accepted, `push.post_failed`, oldest first."""
    lines = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    return [line for line in lines if line["event"] == "push.post_failed"]


def test_an_outage_ends_when_the_devices_queue_is_left_empty(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing'",
                       (CTX_NOW - 300,))
        ctx.notifier.push.enqueue(mac, item["tag"], "item", CTX_NOW - 300, level="time-sensitive")
    leave(ctx, item["id"])                                  # the one row that failed is no longer wanted
    assert pump_at(ctx, 7) == 0 and ctx.notifier.push.queued() == [] and pushes(ctx) == []
    row = push.subscription(ctx.db, mac)
    assert (row["outage_open"], row["failed_at"], row["ended_at"], row["state"]) == (0, None, CTX_NOW + 7, "ok")
    assert row["last_ok_at"] is None and ctx.notifier.push.out(mac, CTX_NOW + 186)         # its return, with no 201


def test_an_outage_ends_with_the_first_acceptance_while_rows_are_still_queued(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    one, two = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing'",
                       (CTX_NOW - 300,))
        for item in (one, two):
            ctx.notifier.push.enqueue(mac, item["tag"], "item", CTX_NOW - 300, level="time-sensitive")
        ctx.db.execute("UPDATE push_queue SET next_at = ? WHERE tag = ?", (CTX_NOW + 60, two["tag"]))
    ctx.notifier.push.check_down(CTX_NOW)
    assert Notices(ctx).open_checks() == {"push-down"}
    assert pump_at(ctx, 9) == 1 and queue_of(ctx) == [(mac, "item", two["tag"], "time-sensitive")]
    row = push.subscription(ctx.db, mac)
    assert (row["outage_open"], row["failed_at"], row["ended_at"], row["state"]) == (0, None, CTX_NOW + 9, "ok")
    ctx.notifier.push.check_down(ctx.clock.now())
    assert Notices(ctx).open_checks() == set()              # cleared by the first 201, not by an empty queue


def test_no_answer_is_an_attempt_not_accepted_and_the_log_says_its_cause(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _, (mac,) = push_ctx(tmp_path)
    send(ctx, mac, poll(ctx)["tag"], level="active")

    async def silent(endpoint, body, headers):
        return Answer(None, "timeout")

    ctx.notifier.push.post = silent
    assert pump_at(ctx, 0) == 0 and attempts(ctx, mac) == [("item", 1, CTX_NOW + 5, CTX_NOW)]
    assert {key: value for key, value in failures(caplog)[0].items() if key not in ("at", "host")} == {
        "event": "push.post_failed", "device_id": mac, "what": "item", "cause": "timeout"}
    assert len(failures(caplog)) == 1


def stored(ctx):
    """Every row of every table of the store, as one text."""
    names = [row[0] for row in ctx.db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
    return repr([(name, tuple(row)) for name in names for row in ctx.db.execute(f'SELECT * FROM "{name}"')])


def test_a_refusals_reason_word_is_on_its_log_line_and_nothing_more_of_its_body_is_said(tmp_path, caplog):   # CC-201
    """The sender's own call (`pushcall.send`) against a service on 127.0.0.1 that refuses each message with 403 and
    a body of its own: Apple's form, Mozilla's, a `reason` that is a sentence, and no JSON."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _, _ = push_ctx(tmp_path, browsers=0)
    mac, item = enrol_web(ctx, 1, "Mac Safari"), poll(ctx)
    sender = ctx.notifier.push = push.PushSender(ctx, ctx.vapid)           # with no `post`, as production's is made
    bodies = [b'{"reason":"BadJwtToken","message":"Zebras cross the quay","errno":109}',
              b'{"code":403,"errno":109,"error":"Forbidden","message":"Zebras cross the quay"}',
              b'{"reason":"Zebras cross the quay"}', b"Zebras cross the quay: BadJwtToken"]

    async def refuse(request):
        await request.read()
        return web.Response(status=403, body=bodies[len(refuse.seen)], content_type="application/json")
    refuse.seen = []

    async def noting(request, handler):
        response = await handler(request)
        refuse.seen.append(request.path)
        return response

    async def go():
        app = web.Application(middlewares=[web.middleware(noting)])
        app.router.add_post("/push/{token}", refuse)
        async with TestServer(app) as served:
            made = fakepush.new_subscription(ctx.cfg, port=served.port)
            push.subscribe(ctx.db, mac, pushcall.usable(made["endpoint"], ctx.cfg.env), webpush.unb64u(made["p256dh"]),
                           webpush.unb64u(made["auth"]), CTX_NOW)
            with txn(ctx.db):
                sender.enqueue(mac, item["tag"], "item", CTX_NOW, level="active")
            accepted = []
            for at in (0, 5, 15, 35):                       # C7.9's waits, which a reason changes nothing of
                ctx.clock.t = CTX_NOW + at
                accepted.append(await sender.pump(ctx.clock.now()))
            return accepted

    assert run(go()) == [0, 0, 0, 0] and len(refuse.seen) == 4
    assert attempts(ctx, mac) == [("item", 4, CTX_NOW + 35 + 40, CTX_NOW)]
    line = {"event": "push.post_failed", "device_id": mac, "what": "item", "status": 403,
            "host": {"len": 9, "sha256": hashlib.sha256(b"127.0.0.1").hexdigest()}}
    assert [{key: value for key, value in said.items() if key != "at"} for said in failures(caplog)] == [
        {**line, "reason": "BadJwtToken"}, {**line, "reason": "109"}, line, line]         # the word, or no field
    logged = "".join(r.getMessage() for r in caplog.records)
    kept = stored(ctx) + json.dumps(ctx.notifier.health(ctx.clock.now())) + json.dumps(push.state_json(ctx.db, mac))
    assert logged.count("BadJwtToken") == 1 and "push_queue" in kept
    for hidden in ("Zebras", "quay", "Forbidden", "message", "errno", '"code"'):
        assert hidden not in logged                         # nothing else of any body
    for hidden in ("BadJwtToken", "Zebras", "quay", "Forbidden"):
        assert hidden not in kept                           # and the store, health and the device's state hold none


def test_a_reason_out_of_its_form_is_written_as_the_logging_rule_writes_any_word(tmp_path, caplog):          # CC-201
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _, (mac,) = push_ctx(tmp_path)
    send(ctx, mac, poll(ctx)["tag"], level="active")

    async def wordy(endpoint, body, headers):               # a `post` of another's making, held to no rule
        return Answer(403, None, 0.0, "Zebras cross the quay")

    ctx.notifier.push.post = wordy
    assert pump_at(ctx, 0) == 0
    (line,) = failures(caplog)
    assert line["reason"] == {"len": 21, "sha256": hashlib.sha256(b"Zebras cross the quay").hexdigest()}
    assert "Zebras" not in "".join(r.getMessage() for r in caplog.records)


def test_an_acceptance_that_the_store_did_not_take_is_posted_again_after_the_wait(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, item = ctx.notifier.push, poll(ctx)
    send(ctx, mac, item["tag"], level="active")

    def full(row, now, level=None):
        raise sqlite3.OperationalError("database or disk is full")

    with monkeypatch.context() as patched:
        patched.setattr(sender, "_accepted", full)
        assert pump_at(ctx, 0) == 0                         # the push service took it, and the store did not
    assert attempts(ctx, mac) == [("item", 1, CTX_NOW + 5, CTX_NOW)] and cards(ctx) == {}
    (line,) = failures(caplog)
    assert (line["cause"], line["error"]) == ("error", "operationalerror") and "status" not in line
    assert pump_at(ctx, 4) == 0 and pump_at(ctx, 5) == 1    # after the wait, and written this time
    assert [call["topic"] for call in fakepush.calls(ctx.cfg)] == [item["tag"]] * 2       # it replaces its own card
    assert cards(ctx) == {(mac, item["tag"]): ("sent", 1)} and sender.queued() == []


def test_an_address_out_of_form_ends_its_subscription_and_nothing_of_it_is_said(tmp_path, caplog):   # Review Focus 2
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _, (mac,) = push_ctx(tmp_path)
    send(ctx, mac, poll(ctx)["tag"], level="active")
    with txn(ctx.db):                                       # a user before the host: no address a browser gives
        ctx.db.execute("UPDATE push_subscriptions SET endpoint = 'https://hunter2@web.push.apple.com/x'")
    assert pump_at(ctx, 0) == 0 and fakepush.calls(ctx.cfg) == []                           # never called
    assert push.subscription(ctx.db, mac)["state"] == "expired" and ctx.notifier.push.queued() == []
    said = json.loads(ctx.db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()["body"])
    assert (said["op"], said["why"], said["host"]) == ("push-unsubscribe", "expired", "")
    logged = "".join(r.getMessage() for r in caplog.records if r.name == "agent_inbox")
    assert "push.endpoint_refused" in logged and "hunter2" not in logged + json.dumps(said)


# A close (C7.9's Withdrawal): a device is sent the line where its own card stands, once, and never a clear.

def test_a_replacement_goes_only_to_a_device_that_was_sent_the_card(tmp_path):                    # Review Focus 5
    ctx, _, (shown, joined, late) = push_ctx(tmp_path, browsers=3)
    item = poll(ctx)
    send(ctx, shown, item["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    with txn(ctx.db):
        ctx.notifier.push.join(joined, item, CTX_NOW, decision=2, counts=False)
        ctx.db.execute("DELETE FROM push_queue")            # its summary is not this test's
    answer_refused(ctx, item["id"])                         # a close that failed: its line is said (J261)
    ctx.clock.t += 30
    ctx.notifier.push.withdraw(ctx.clock.now())
    assert queue_of(ctx) == [(shown, "replacement", item["tag"], None)]
    stamped = {row["device_id"]: row["closed_at"] for row in ctx.db.execute("SELECT * FROM push_cards")}
    assert stamped == {shown: CTX_NOW + 30, joined: CTX_NOW + 30}                          # `late` has no row at all
    assert run(ctx.notifier.push.pump(ctx.clock.now())) == 1
    device, line = pushes(ctx)[-1]
    assert (device, line["kind"], line["level"], line["path"]) == (
        shown, "replacement", "passive", "/item/" + item["tag"])
    assert line["body"] == compose.replacement_text(get_item(ctx.db, item["id"]), "withdrawn", ctx.cfg.tz,
                                                    origin=ctx.cfg.origin)
    assert cards(ctx)[(shown, item["tag"])] == ("replaced", 2)
    ctx.notifier.push.withdraw(ctx.clock.now())             # a close is dealt with once
    assert ctx.notifier.push.queued() == [] and len(pushes(ctx)) == 2
    assert not [call for call in fakepush.calls(ctx.cfg) if call["payload"]["kind"] == "clear"]


def test_a_chat_that_leaves_because_it_asks_nothing_is_sent_no_line(tmp_path):
    # J93: such a chat leaves quietly. Its card's row is stamped, so that the close is dealt with once.
    ctx, _, (mac,) = push_ctx(tmp_path)
    chat, other = blocking_chat(ctx), poll(ctx)
    for item in (chat, other):
        send(ctx, mac, item["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, chat["id"]), "resolved_elsewhere", "nothing_asked", CTX_NOW,
                               ctx.cfg.tz), CTX_NOW, ctx.tag_key)
    answer_refused(ctx, other["id"])
    ctx.notifier.push.withdraw(CTX_NOW)
    assert queue_of(ctx) == [(mac, "replacement", other["tag"], None)]   # the refused poll's line, none for the chat
    stamped = {row["item_id"]: row["closed_at"] for row in ctx.db.execute("SELECT * FROM push_cards")}
    assert stamped == {chat["id"]: CTX_NOW, other["id"]: CTX_NOW}
    run(ctx.notifier.push.pump(CTX_NOW))
    ctx.notifier.push.withdraw(CTX_NOW)
    assert ctx.notifier.push.queued() == []
    assert [line["kind"] for _, line in pushes(ctx)] == ["item", "item", "replacement"]


def test_an_item_that_comes_back_and_closes_again_is_withdrawn_again(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    send(ctx, mac, item["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    answer_refused(ctx, item["id"]); ctx.notifier.push.withdraw(CTX_NOW); run(ctx.notifier.push.pump(CTX_NOW))
    with txn(ctx.db):                                       # back in the unread stream, as after an Undo
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "open", "stream": "blocking", "reason": None},
                 CTX_NOW, ctx.tag_key)
    ctx.notifier.push.withdraw(CTX_NOW)
    assert ctx.db.execute("SELECT closed_at FROM push_cards").fetchone()["closed_at"] is None
    assert ctx.notifier.push.queued() == []
    answer_refused(ctx, item["id"]); ctx.notifier.push.withdraw(CTX_NOW)
    assert queue_of(ctx) == [(mac, "replacement", item["tag"], None)]


def test_one_close_is_one_decision_and_counts_only_while_home_assistant_is_not_on(tmp_path):
    for n, ha in enumerate((False, True)):
        ctx, _, (mac, pad) = push_ctx(tmp_path / str(n), ha=ha, browsers=2)
        sender, item, other = ctx.notifier.push, poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
        for device in (mac, pad):
            send(ctx, device, item["tag"], level="active")
        send(ctx, mac, other["tag"], level="active")
        assert run(sender.pump(CTX_NOW)) == 3 and ctx.notifier.sender.sent_today(CTX_NOW) == 0
        answer_refused(ctx, item["id"]); answer_refused(ctx, other["id"])
        sender.withdraw(CTX_NOW)
        queued = {(row["device_id"], row["tag"]): (row["what"], row["decision"], row["counts"], json.loads(row["line"]))
                  for row in sender.queued()}
        line = {"code": "withdrawn", "args": {}}
        assert queued == {(mac, item["tag"]): ("replacement", 1, int(not ha), line),
                          (pad, item["tag"]): ("replacement", 1, int(not ha), line),
                          (mac, other["tag"]): ("replacement", 2, int(not ha), line)}
        assert [row["tag"] for row in sender.queued(mac)] == [item["tag"], other["tag"]]   # in the order they closed
        assert meta_get(ctx.db, "notify_decision") == "2"
        assert run(sender.pump(CTX_NOW)) == 3
        assert ctx.notifier.sender.sent_today(CTX_NOW) == (0 if ha else 2)                 # each close once


@pytest.mark.parametrize("state", ["held", "sending", "awaiting_confirmation"])
def test_an_item_out_of_the_stream_that_has_not_closed_is_not_withdrawn(tmp_path, state):
    ctx, _, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    send(ctx, mac, item["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    with txn(ctx.db):
        moved = {**get_item(ctx.db, item["id"]), "state": state}
        put_item(ctx.db, {**moved, "stream": stream_of(moved)}, CTX_NOW, ctx.tag_key)
    assert get_item(ctx.db, item["id"])["stream"] is None
    ctx.notifier.push.withdraw(CTX_NOW)
    assert ctx.notifier.push.queued() == [] and cards(ctx) == {(mac, item["tag"]): ("sent", 1)}
    assert ctx.db.execute("SELECT closed_at FROM push_cards").fetchone()["closed_at"] is None


def test_a_subscription_of_a_device_that_is_not_active_is_never_sent_to(tmp_path):
    """S3 of the whole-branch review: a row of `push_subscriptions`, however it came to stand for a device that is
    not active, is no push device's: it is no holder, the pump posts nothing to it, no decision queues for it,
    health does not count it and `push-down` does not wait on it."""
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender, item = ctx.notifier.push, poll(ctx)
    send(ctx, mac, item["tag"], level="active"); send(ctx, pad, item["tag"], level="active")
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (pad,))    # its rows left standing
    assert push.subscription(ctx.db, pad)["state"] == "ok" and push.holders(ctx.db) == sender.devices() == [mac]
    assert run(sender.pump(CTX_NOW)) == 1 and [device for device, _ in pushes(ctx)] == [mac]
    assert [row["device_id"] for row in sender.queued()] == [pad]                           # never tried, never failed
    assert sender.health() == {"state": "ok", "devices": 1}
    with txn(ctx.db):                                       # the one active device in its outage: every device is
        ctx.db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing' "
                       "WHERE device_id = ?", (CTX_NOW - 300, mac))
    sender.check_down(CTX_NOW)
    assert Notices(ctx).open_checks() == {"push-down"} and sender.health() == {"state": "down", "devices": 1}
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (mac,))
    assert sender.devices() == [] and not sender.on() and not ctx.notifier.push_on()
    assert sender.health() == {"state": "off", "devices": 0}


def test_a_replacement_leaves_a_queued_replacement_of_its_tag_and_device_as_it_is(tmp_path, any_status):
    """M10: an item that closes, comes back and closes again while the device's first line is unaccepted has one
    `replacement` row, the first, with its place, its attempts and its decision; another device's is its own."""
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender, item = ctx.notifier.push, poll(ctx)
    for device in (mac, pad):
        send(ctx, device, item["tag"], level="active")
    run(sender.pump(CTX_NOW))
    fakepush.answer_with(ctx.cfg, 503)
    answer_refused(ctx, item["id"]); sender.withdraw(CTX_NOW); run(sender.pump(CTX_NOW))  # the line, not accepted
    first = [dict(row) for row in sender.queued()]
    assert {(row["device_id"], row["what"], row["attempts"]) for row in first} == {(mac, "replacement", 1),
                                                                                   (pad, "replacement", 1)}
    with txn(ctx.db):                                       # back in the unread stream, as after an Undo
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "open", "stream": "blocking", "reason": None},
                 CTX_NOW, ctx.tag_key)
    sender.withdraw(CTX_NOW)
    answer_refused(ctx, item["id"]); sender.withdraw(CTX_NOW + 1)
    assert [dict(row) for row in sender.queued()] == first
    send(ctx, mac, item["tag"], level="passive", now=CTX_NOW + 2)                           # a card behind the line
    send(ctx, mac, item["tag"], "replacement", now=CTX_NOW + 3, line={"code": "withdrawn", "args": {}})
    assert [dict(row) for row in sender.queued()] == first  # the card removed, and no second line


def test_a_devices_round_ends_once_the_pump_has_spent_a_calls_bound_of_the_clock(tmp_path):
    """M22: a push service that accepts, slowly. Each device has its turn in every step, and a device's round ends
    once the pump has spent 10 s of the clock in it; what is left is due, and goes at the next."""
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender = ctx.notifier.push
    items = [poll(ctx, item_id=f"qna:{n:012x}") for n in range(1, 9)]
    for item in items:
        send(ctx, mac, item["tag"], level="active")
    send(ctx, pad, items[0]["tag"], level="active")
    to_fake = sender.post

    async def slowly(endpoint, body, headers):
        ctx.clock.t += 9.5                                  # an answer just inside the call's 10 s, and a 201
        return await to_fake(endpoint, body, headers)

    sender.post = slowly
    assert push.pushcall.SEND_TIMEOUT_S == 10.0
    assert run(sender.pump(CTX_NOW)) == 3 and ctx.clock.now() == CTX_NOW + 28.5
    assert [device for device, _ in pushes(ctx)] == [mac, mac, pad]                         # two, and the iPad's turn
    left = sender.queued(mac)
    assert [row["tag"] for row in left] == [item["tag"] for item in items[2:]]
    assert {(row["attempts"], row["next_at"], row["first_failed_at"]) for row in left} == {(0, CTX_NOW, None)}
    assert push.subscription(ctx.db, mac)["outage_open"] == 0
    before = ctx.clock.now()
    assert run(sender.pump(before)) == 2 and ctx.clock.now() == before + 19.0               # the next step's two
    assert len(sender.queued(mac)) == 4


def test_the_rounds_bound_counts_from_when_the_push_pump_began_and_not_from_the_steps_own_time(tmp_path):
    """M22, from the other carrier's side (the scoped re-review of slice X): the step's `now` is read before Home
    Assistant's pump runs, so a bound counted from it charged the push devices with the time that Home Assistant's
    post took. Here that post takes 10 s and is accepted; the Mac's push service answers at once, and its four due
    rows all go in the step."""
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    items = [poll(ctx, item_id=f"qna:{n:012x}") for n in range(1, 5)]
    for item in items:
        send(ctx, mac, item["tag"], level="active")
    with txn(ctx.db):
        ctx.notifier.sender.enqueue(items[0]["tag"], "item", ctx.clock.now(), level="active")

    async def slow_home_assistant(body):
        ctx.clock.t += push.pushcall.SEND_TIMEOUT_S         # Home Assistant accepts, after a call's whole bound
        posts.append(json.loads(body))

    ctx.notifier.ha.post = slow_home_assistant
    now = ctx.clock.now()
    assert run(ctx.notifier.sender.pump(now)) == 5 and ctx.clock.now() == now + 10.0
    assert len(posts) == 1 and [device for device, _ in pushes(ctx)] == [mac] * 4
    assert ctx.notifier.push.queued(mac) == []


@pytest.mark.parametrize("ends", ["removed", "replaced", "revoked"])
def test_an_acceptance_that_arrives_after_its_subscription_ended_writes_no_card(tmp_path, ends):
    """M9: the subscription that was called is removed, replaced or revoked while its push service answers. The
    acceptance looks again in its own transaction, and writes nothing for a subscription that stands no more."""
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender, item = ctx.notifier.push, poll(ctx)
    send(ctx, mac, item["tag"], level="active", decision=1, counts=True)
    to_fake = sender.post

    async def post(endpoint, body, headers):
        answer = await to_fake(endpoint, body, headers)
        if ends == "removed":                               # DELETE /v1/push/subscription lands in mid-post
            push.unsubscribe(ctx.db, mac, "device", ctx.clock.now())
        elif ends == "replaced":                            # or a PUT of another subscription
            made = fakepush.new_subscription(ctx.cfg)
            push.subscribe(ctx.db, mac, push.pushcall.usable(made["endpoint"], "dev"),
                           push.webpush.unb64u(made["p256dh"]), push.webpush.unb64u(made["auth"]), ctx.clock.now())
        else:
            revoke_device(ctx.db, mac, ctx.clock.now())
        return answer

    sender.post = post
    assert run(sender.pump(CTX_NOW)) == 1 and len(fakepush.calls(ctx.cfg)) == 1             # the service took it
    assert cards(ctx) == {} and sender.queued() == [] and notification(ctx.db, item["tag"]) is None
    assert get_item(ctx.db, item["id"])["notified"] is None and meta_get(ctx.db, "ha_day") is None
    held = push.subscription(ctx.db, mac)
    assert (held is None) == (ends != "replaced") and (held is None or held["last_ok_at"] is None)
    send(ctx, pad, item["tag"], level="active", decision=2, counts=True)                    # one that stands is written
    sender.post = to_fake
    assert run(sender.pump(CTX_NOW)) == 1 and cards(ctx) == {(pad, item["tag"]): ("sent", 1)}
    assert notification(ctx.db, item["tag"])["result"] == "pushed" and ctx.notifier.sender.sent_today(CTX_NOW) == 1


# M24 of the notifications' whole-branch review, as ruled: every other test's push sender is handed the fake with no
# socket (`fakepush.poster`), so nothing held the sender's own call. This one makes a sender with no `post` and
# pumps it against the fleet's fake served on a free port of 127.0.0.1, which is no real push service.

def test_a_sender_given_no_post_sends_by_the_one_call_and_the_served_fake_opens_what_it_sent(tmp_path, monkeypatch):
    ctx, _, _ = push_ctx(tmp_path, browsers=0)
    mac, item = enrol_web(ctx, 1, "Mac Safari"), poll(ctx)
    sender = push.PushSender(ctx, ctx.vapid)                # as `server.build_context` makes production's
    # the served fake judges a call's token at the wall clock (`fakepush.app`): here that is the context's clock
    monkeypatch.setattr(fakepush, "time", SimpleNamespace(time=ctx.clock.now))

    async def go():
        async with TestServer(fakepush.app(ctx.cfg)) as served:
            made = fakepush.new_subscription(ctx.cfg, port=served.port)
            push.subscribe(ctx.db, mac, pushcall.usable(made["endpoint"], ctx.cfg.env), webpush.unb64u(made["p256dh"]),
                           webpush.unb64u(made["auth"]), CTX_NOW)
            with txn(ctx.db):
                sender.enqueue(mac, item["tag"], "item", CTX_NOW, level="active")
            return await sender.pump(CTX_NOW)

    assert run(go()) == 1 and sender.queued() == []
    made = card_of(ctx, item)
    (call,) = fakepush.calls(ctx.cfg)
    assert (call["status"], call["problem"], call["vapid"]) == (201, None, "ok")
    assert (call["ttl"], call["topic"], call["urgency"]) == (86400, item["tag"], "high")
    assert call["payload"] == {"v": 1, "kind": "item", "tag": item["tag"], "title": made["title"], "body": made["body"],
                               "level": "active", "path": "/item/" + item["tag"],
                               "badge": inbox_badge(open_items(ctx.db)), "at": ts(CTX_NOW), "stale": []}
    assert cards(ctx) == {(mac, item["tag"]): ("sent", 1)} and push.subscription(ctx.db, mac)["last_ok_at"] == CTX_NOW
    assert notification(ctx.db, item["tag"])["result"] == "pushed"


# John's J261 of 2026-12-21 (CC-232): "I do not ever want to receive notifications that an answer has been submitted.
# Just don't." Apple's web push shows every push as a banner, a passive line too, so a close that went well is sent
# nothing at all; a close that failed is sent its line as before; a new question's card is as it was; and each push
# names, in its `stale`, the cards of the closes that went well, which the device's service worker takes away.

# The closes that went well, each as `lifecycle.close` makes it: the state, the reason's code, its variant and what
# its text takes.
WENT_WELL = {
    "answered from the app": ("answered", "answered", 0, {"key": "1", "secs": 4}),
    "a form's answers submitted": ("answered", "answered", 3, {"secs": 9}),
    "answered in words": ("answered", "answered_text", 0, {}),
    "continued in the chat": ("answered", "answered_chat", 0, {}),
    "answered, then chat": ("answered", "answered_chat", 1, {"key": "1"}),
    "answered at the terminal": ("resolved_elsewhere", "answered_in_pane", 1, {"key": "2"}),
    "resolved in the session": ("resolved_elsewhere", "resolved_in_session", 0, {}),
    "superseded": ("resolved_elsewhere", "superseded", 0, {}),
    "its question gone": ("resolved_elsewhere", "question_gone", 0, {}),
    "dropped by its steward": ("resolved_elsewhere", "dropped", 0, {"default": "Keep"}),
    "answered on Discord": ("answered_on_discord", "answered_on_discord", 0, {}),
    "approved by policy": ("policy", "policy", 0, {}),
    "marked read": ("marked_read", "marked_read", 0, {}),
    "reported as not a question": ("marked_read", "noise", 0, {}),
    "a default applied": ("defaulted", "default_applied", 0, {"default": "Keep", "hhmm": "22:21"}),
}


def ends(ctx, item_id, state, code, variant=0, **args):
    """The item closed `state`, for `code`, at the clock's time, and stored."""
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, item_id), state, code, ctx.clock.now(), ctx.cfg.tz, variant=variant,
                               **args), ctx.clock.now(), ctx.tag_key)


@pytest.mark.parametrize("state, code, variant, args", WENT_WELL.values(), ids=WENT_WELL.keys())
def test_a_close_that_went_well_is_sent_no_push_and_the_next_card_names_it_for_the_device_to_take_away(
        tmp_path, state, code, variant, args):
    ctx, posts, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    ha_due(ctx)                                             # the notifier's own steps: the question's card
    assert [(device, payload["kind"], payload["tag"]) for device, payload in pushes(ctx)] == [
        (mac, "item", item["tag"])]
    ends(ctx, item["id"], state, code, variant, **args)
    ha_step(ctx, 1); ha_step(ctx, 30); ha_step(ctx, 600)
    assert len(pushes(ctx)) == 1 and ctx.notifier.push.queued() == [] and posts == []     # nothing, then or later
    assert cards(ctx) == {(mac, item["tag"]): ("sent", 1)}                                  # the card stands as it was
    assert ctx.db.execute("SELECT closed_at FROM push_cards").fetchone()["closed_at"] == CTX_NOW + 21  # dealt with once
    other = poll(ctx, item_id="qna:aaaaaaaaaaaa")           # a new question: its card is as it ever was
    ha_due(ctx)
    (device, card), = pushes(ctx)[1:]
    assert (device, card["kind"], card["tag"], card["path"]) == (mac, "item", other["tag"], "/item/" + other["tag"])
    assert card["body"] == card_of(ctx, get_item(ctx.db, other["id"]))["body"]
    assert card["stale"] == [item["tag"]]                   # and it names the closed one's card, to be taken away


@pytest.mark.parametrize("state, code, variant, args", WENT_WELL.values(), ids=WENT_WELL.keys())
def test_the_withdrawal_of_a_close_that_went_well_queues_nothing_and_takes_no_decision(tmp_path, state, code, variant,
                                                                                       args):
    # The withdrawal's own decision, before any attempt: no line is queued for any device, whose card's row is
    # stamped all the same, so that the close is dealt with once.
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender, item = ctx.notifier.push, poll(ctx)
    for device in (mac, pad):
        send(ctx, device, item["tag"], level="active")
    run(sender.pump(CTX_NOW))
    ends(ctx, item["id"], state, code, variant, **args)
    sender.withdraw(CTX_NOW + 1)
    assert sender.queued() == [] and meta_get(ctx.db, "notify_decision") is None
    rows = ctx.db.execute("SELECT device_id, result, closed_at FROM push_cards").fetchall()
    assert {row["device_id"]: (row["result"], row["closed_at"]) for row in rows} == {
        mac: ("sent", CTX_NOW + 1), pad: ("sent", CTX_NOW + 1)}


@pytest.mark.parametrize("state, code, args", [
    ("refused", "refused", {}),                             # his answer refused, its question gone
    ("resolved_elsewhere", "not_done", {"reason": "the draft changed"})], ids=["refused", "not done"])
def test_a_close_that_failed_is_still_sent_its_line_which_no_push_names_stale(tmp_path, state, code, args):
    ctx, posts, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    ha_due(ctx)
    with txn(ctx.db):
        out = close(get_item(ctx.db, item["id"]), state, code, ctx.clock.now(), ctx.cfg.tz, **args)
        put_item(ctx.db, {**out, "stream": stream_of(out, question_open=False)}, ctx.clock.now(), ctx.tag_key)
    assert policy.failed(get_item(ctx.db, item["id"]))
    ha_step(ctx, 1)
    device, line = pushes(ctx)[-1]
    assert (device, line["kind"], line["tag"], line["level"], line["path"]) == (
        mac, "replacement", item["tag"], "passive", "/item/" + item["tag"])
    assert line["body"] == compose.replacement_text(get_item(ctx.db, item["id"]), "withdrawn", ctx.cfg.tz,
                                                    origin=ctx.cfg.origin)
    assert line["body"].startswith(get_item(ctx.db, item["id"])["reason"]["text"]) and posts == []
    assert cards(ctx) == {(mac, item["tag"]): ("replaced", 2)}
    other = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert pushes(ctx)[-1][1]["tag"] == other["tag"] and pushes(ctx)[-1][1]["stale"] == []   # the line stands


@pytest.mark.parametrize("form", [None, {"step": 3, "steps": 3, "review": True, "questions": None}],
                         ids=["an approval", "a form's review"])
def test_a_close_at_the_terminal_that_left_the_gateways_own_approval_unsent_went_well_and_is_named_stale(tmp_path,
                                                                                                      form):
    # CC-237: Auto-approve's own answer (`by` `policy`), refused as its question went in the close that the terminal's
    # answer made, is no answer of his left unsent where it was an approval, an item with no form: no line, and the
    # next push names the card stale. The gateway's submit of a form's review carries HIS answers: its line is sent
    # and stands.
    ctx, posts, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    ha_due(ctx)
    own = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "policy", "device_id": None, "via": None,
           "path": None, "choice": "1", "condition": None, "text": None, "given_at": ts(CTX_NOW), "hold_id": None,
           "due_at": None, "decision": None,
           "receipt": new_receipt("refused", "changed", "Changed or answered at the terminal; nothing sent",
                                  ctx.clock.now())}
    with txn(ctx.db):
        out = close({**get_item(ctx.db, item["id"]), "answer": own, "form": form}, "resolved_elsewhere",
                    "answered_in_pane", ctx.clock.now(), ctx.cfg.tz, variant=0)
        put_item(ctx.db, out, ctx.clock.now(), ctx.tag_key)
    ha_step(ctx, 1); ha_step(ctx, 30)
    assert [payload["kind"] for _, payload in pushes(ctx)] == ["item"] + ([] if form is None else ["replacement"])
    assert ctx.notifier.push._stale(mac, "0" * 16) == ([item["tag"]] if form is None else [])
    assert posts == []


@pytest.mark.parametrize("code, said", [("question_gone", True), ("answered_in_pane", False)])
def test_his_answer_dropped_as_its_question_went_is_sent_its_line_and_never_named_stale(tmp_path, code, said):
    # CC-237: his answer dropped from its hold as its question ended, stamped after the close's read began: where the
    # question went, a close that failed, whose line is sent and stands; where he answered at the terminal, one that
    # went well, named stale.
    ctx, posts, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    ha_due(ctx)
    his = {"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "by": "app", "device_id": "7c1e2b9a40d3", "via": None,
           "path": "screen", "choice": "1", "condition": None, "text": None, "given_at": ts(CTX_NOW), "hold_id": None,
           "due_at": None, "decision": None,
           "receipt": new_receipt("dropped", "resolved", "Not sent: already answered at the terminal (1)",
                                  ctx.clock.now() + 1)}
    with txn(ctx.db):
        out = close({**get_item(ctx.db, item["id"]), "answer": his}, "resolved_elsewhere", code, ctx.clock.now(),
                    ctx.cfg.tz, **({"variant": 1, "key": "1"} if code == "answered_in_pane" else {}))
        put_item(ctx.db, out, ctx.clock.now(), ctx.tag_key)
    ha_step(ctx, 1); ha_step(ctx, 30)
    kinds = [payload["kind"] for _, payload in pushes(ctx)]
    assert kinds == (["item", "replacement"] if said else ["item"]) and posts == []
    assert ctx.notifier.push._stale(mac, "0" * 16) == ([] if said else [item["tag"]])


def test_stale_names_the_devices_own_cards_of_closes_that_went_well_newest_first_and_nothing_else(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    sender = ctx.notifier.push
    first, second, failed, waiting, joined, back = (poll(ctx, item_id=f"qna:{n:012x}") for n in range(1, 7))
    for item in (first, second, failed, waiting, back):
        send(ctx, mac, item["tag"], level="active")
    send(ctx, pad, second["tag"], level="active")
    run(sender.pump(CTX_NOW))
    with txn(ctx.db):
        sender.join(mac, joined, CTX_NOW, decision=9, counts=False)
        ctx.db.execute("DELETE FROM push_queue")            # the summary is not this test's
    for n, (item, ending) in enumerate(((first, leave), (second, leave), (failed, answer_refused), (joined, leave),
                                        (back, leave)), 1):
        ending(ctx, item["id"])
        sender.withdraw(CTX_NOW + n)
    with txn(ctx.db):                                       # back in the unread stream, as after an Undo
        put_item(ctx.db, reopen(get_item(ctx.db, back["id"])), CTX_NOW, ctx.tag_key)
    sender.withdraw(CTX_NOW + 6)
    assert sender._stale(mac, "0" * 16) == [second["tag"], first["tag"]]                    # the newest close first
    assert sender._stale(pad, "0" * 16) == [second["tag"]]                                   # each device its own
    assert sender._stale(mac, second["tag"]) == [first["tag"]]                               # never the push's own tag
    run(sender.pump(CTX_NOW + 7))                           # the refused one's line, which names neither of them
    (line,) = [payload for device, payload in pushes(ctx)[6:] if payload["kind"] == "replacement"]
    assert line["tag"] == failed["tag"] and line["stale"] == [second["tag"], first["tag"]]
    send(ctx, mac, waiting["tag"], level="passive", now=CTX_NOW + 8)
    run(sender.pump(CTX_NOW + 8))
    assert pushes(ctx)[-1][1]["stale"] == [second["tag"], first["tag"]]                     # every push names them
    assert list(pushes(ctx)[-1][1])[-1] == "stale"


def test_stale_names_at_most_its_bound_and_never_takes_the_room_of_what_is_shown(tmp_path, monkeypatch):
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender = ctx.notifier.push
    items = [poll(ctx, item_id=f"qna:{n:012x}") for n in range(1, 6)]
    for item in items:
        send(ctx, mac, item["tag"], level="active")
    run(sender.pump(CTX_NOW))
    for n, item in enumerate(items[:4], 1):
        leave(ctx, item["id"])
        sender.withdraw(CTX_NOW + n)
    newest = [item["tag"] for item in reversed(items[:4])]
    assert push.STALE_MOST == 64 and sender._stale(mac, items[4]["tag"]) == newest
    monkeypatch.setattr(push, "STALE_MOST", 3)
    send(ctx, mac, items[4]["tag"], level="passive", now=CTX_NOW + 9)
    assert sender.payload(sender.queued(mac)[0], CTX_NOW + 9)["stale"] == newest[:3]
    monkeypatch.setattr(push, "STALE_MOST", 64)
    bare = sender.payload(sender.queued(mac)[0], CTX_NOW + 9)
    room = len(encode({**bare, "stale": []})) + 18 + 19      # the room of two tags exactly
    monkeypatch.setattr(push, "PAYLOAD_MAX", room)
    tight = sender.payload(sender.queued(mac)[0], CTX_NOW + 9)
    assert tight["stale"] == newest[:2] and tight["body"] == bare["body"] and len(encode(tight)) == room
    monkeypatch.setattr(push, "PAYLOAD_MAX", room - 1)
    assert sender.payload(sender.queued(mac)[0], CTX_NOW + 9)["stale"] == newest[:1]


def test_a_line_whose_item_closed_again_and_well_before_its_attempt_is_dropped_unposted(tmp_path, any_status):
    """M10's one line a tag, read at its attempt (`_line`): a line queued for a close that failed, its item back and
    closed again, well, while the line waited unaccepted, says nothing; the row goes, and the card is named stale."""
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, item = ctx.notifier.push, poll(ctx)
    send(ctx, mac, item["tag"], level="active")
    run(sender.pump(CTX_NOW))
    fakepush.answer_with(ctx.cfg, 503)
    answer_refused(ctx, item["id"]); sender.withdraw(CTX_NOW); run(sender.pump(CTX_NOW))  # the line, not accepted
    with txn(ctx.db):
        put_item(ctx.db, reopen(get_item(ctx.db, item["id"])), CTX_NOW, ctx.tag_key)
    sender.withdraw(CTX_NOW + 1)
    leave(ctx, item["id"]); sender.withdraw(CTX_NOW + 2)
    assert [row["what"] for row in sender.queued()] == ["replacement"]                     # the first line's row, kept
    fakepush.answer_with(ctx.cfg, 201)
    assert pump_at(ctx, 60) == 0 and sender.queued() == []
    assert [payload["kind"] for _, payload in pushes(ctx)] == ["item"]
    assert sender._stale(mac, "0" * 16) == [item["tag"]]


# CC-232's second round, after the review of 3066d561..93964d4c: a close whose reason went well may yet have left his
# own answer unsent, refused or uncertain at that moment, by the dialog's timer or by a row that went elsewhere. Such a
# close failed (`policy.left_unsent`), and its line is the receipt's text. Each way below ends in one.
def timer_denied(ctx):
    """His answer on its way, which R1 says the dialog's timer denied before its Enter (`executors.router._EXPIRED`):
    Not sent, and the item closed with its question. A development context's launcher runs nothing while the fixture
    fleet's tmux directory is missing (`launch.call_launcher`); it is made here, and the recording runner stands in for
    the launcher, so that nothing is run at all."""
    answered(ctx)
    ctx.cfg.tmux_tmpdir.mkdir(parents=True, exist_ok=True)
    ctx.run = recording([expired()], [])
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))


def row_expired(ctx):
    """His answer uncertain and back in its run, whose row the engine then reads `expired` (`Withdrawal`'s rule 1): Not
    sent, and the item closed with its question."""
    in_its_run(ctx, "uncertain", {**SENDING, "state": "uncertain", "text": "Uncertain: check the session"})
    run(engine_over(ctx, [router_row(status="expired", reply=APP)], ctx.clock.now()).tick())


def row_elsewhere(ctx):
    """His answer on its way, whose row its reply claimed and which then went `resolved_elsewhere` (`Withdrawal`'s rule
    1): uncertain, and the item closed with its question."""
    answered(ctx)
    run(engine_over(ctx, [router_row(status="resolved_elsewhere", reply=APP)], ctx.clock.now()).tick())


@pytest.mark.parametrize("unsent, line", [(timer_denied, "Not sent"), (row_expired, "Not sent"),
                                          (row_elsewhere, "Uncertain: check the session")],
                         ids=["the dialog's timer", "its row expired", "its row went elsewhere"])
def test_a_close_that_left_his_own_answer_unsent_is_sent_the_receipts_line(tmp_path, unsent, line):
    ctx, posts, (mac,) = push_ctx(tmp_path)
    poll(ctx)
    ha_due(ctx)
    unsent(ctx)
    item = get_item(ctx.db, ITEM)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("resolved_elsewhere", None, "question_gone")
    assert item["answer"]["receipt"]["text"] == line and item["answer"]["receipt"]["at"] == item["reason"]["at"]
    ha_step(ctx, 1)
    device, said = pushes(ctx)[-1]
    assert (device, said["kind"], said["tag"], said["level"], said["body"]) == (
        mac, "replacement", item["tag"], "passive", line)
    assert cards(ctx) == {(mac, item["tag"]): ("replaced", 2)} and posts == []
    ha_step(ctx, 30); ha_step(ctx, 600)
    assert len(pushes(ctx)) == 2                            # once
    poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert pushes(ctx)[-1][1]["stale"] == []                # the line stands


def test_an_older_refusal_of_his_answer_leaves_a_later_close_that_went_well_silent(tmp_path):
    # His answer refused because its question changed: the changed question stays in its run, and the item keeps the
    # receipt of that moment. Answered at the terminal later, the item closes well; the receipt is not this close's
    # (`policy.left_unsent` reads its `at` against the reason's), so nothing is sent, and the card is named stale.
    ctx, posts, (mac,) = push_ctx(tmp_path)
    poll(ctx)
    ha_due(ctx)
    answered(ctx)
    ctx.cfg.tmux_tmpdir.mkdir(parents=True, exist_ok=True)   # as `timer_denied` makes it
    ctx.run = recording([r1("refused", "changed")], [])
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    refused = get_item(ctx.db, ITEM)
    assert (refused["state"], refused["stream"], refused["answer"]["receipt"]["state"]) == (
        "refused", "blocking", "refused")
    ha_step(ctx, 30)
    before = len(pushes(ctx))
    leave(ctx, ITEM)                                        # answered at the terminal, a step later
    item = get_item(ctx.db, ITEM)
    assert item["answer"]["receipt"] == refused["answer"]["receipt"]
    ha_step(ctx, 1); ha_step(ctx, 600)
    assert len(pushes(ctx)) == before and ctx.notifier.push.queued() == [] and posts == []
    assert ctx.notifier.push._stale(mac, "0" * 16) == [item["tag"]]


# The reasons of C1.5 that say a failure but are no close (C1.4): an item that holds one is back in its run.
BACK_IN_ITS_RUN = {
    "uncertain": ("uncertain", "uncertain", {}),
    "not applied": ("not_applied", "not_applied", {"default": "hold", "hhmm": "17:00", "key": "B"}),
    "not sent at a restart": ("open", "not_sent_restart", {}),
}


@pytest.mark.parametrize("state, code, args", BACK_IN_ITS_RUN.values(), ids=BACK_IN_ITS_RUN.keys())
def test_a_line_whose_item_is_back_in_its_run_for_a_reason_that_failed_is_dropped_unposted(tmp_path, any_status,
                                                                                           state, code, args):
    """A close that failed queued its line, which waits unaccepted; its item comes back into its run holding a reason
    that says a failure. At the attempt the item has closed no longer (`policy.failed` is a close's judgment first),
    and the line says nothing."""
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, item = ctx.notifier.push, poll(ctx)
    send(ctx, mac, item["tag"], level="active")
    run(sender.pump(CTX_NOW))
    fakepush.answer_with(ctx.cfg, 503)
    answer_refused(ctx, item["id"]); sender.withdraw(CTX_NOW); run(sender.pump(CTX_NOW))  # the line, not accepted
    with txn(ctx.db):
        back = close(get_item(ctx.db, item["id"]), state, code, CTX_NOW + 1, ctx.cfg.tz, **args)
        put_item(ctx.db, back, CTX_NOW + 1, ctx.tag_key)
    assert back["stream"] == "blocking" and back["reason"]["code"] in policy.FAILED
    sender.withdraw(CTX_NOW + 1)
    assert [row["what"] for row in sender.queued()] == ["replacement"]
    fakepush.answer_with(ctx.cfg, 201)
    assert pump_at(ctx, 60) == 0 and sender.queued() == []
    assert [payload["kind"] for _, payload in pushes(ctx)] == ["item"]


def test_stale_never_names_an_item_out_of_the_stream_that_is_no_close(tmp_path):
    # Its card's row stamped at a close that went well; the item back, and out again with his answer on its way
    # before the next step took the stamp off: `sending` is no close, and the card stands for it.
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender, item = ctx.notifier.push, poll(ctx)
    send(ctx, mac, item["tag"], level="active")
    run(sender.pump(CTX_NOW))
    leave(ctx, item["id"]); sender.withdraw(CTX_NOW + 1)
    assert sender._stale(mac, "0" * 16) == [item["tag"]]
    with txn(ctx.db):
        back = reopen(get_item(ctx.db, item["id"]))
        put_item(ctx.db, {**back, "state": "sending", "stream": None}, CTX_NOW + 2, ctx.tag_key)
    stored = get_item(ctx.db, item["id"])
    assert stored["stream"] is None and not policy.closed(stored)
    assert ctx.db.execute("SELECT closed_at FROM push_cards").fetchone()["closed_at"] == CTX_NOW + 1
    assert sender._stale(mac, "0" * 16) == []


# CC-232's third round, after the scoped re-review of 93964d4c..6ae64cad. Two writes settle one answer when the
# engine's rule 1 reads the row while R1 is still at work: rule 1 closes the item with its question and settles his
# answer unsent in that close, and R1's own outcome lands a moment later (`executors.router._write`). The close's
# receipt stands on the item, by which the close is said, once; the answer's row of `answers` takes R1's.
@pytest.mark.parametrize("row, reply, line", [
    ("expired", expired(), "Not sent"),                                              # R1's own `expired`, 50 ms on
    ("resolved_elsewhere", RunResult(None, None, 0, "0" * 64, True), "Uncertain: check the session")],
    ids=["its row expired", "its row went elsewhere"])
def test_rule_1s_close_during_r1s_call_keeps_its_own_receipt_and_is_said_once(tmp_path, row, reply, line):
    ctx, posts, (mac,) = push_ctx(tmp_path)
    poll(ctx)
    ha_due(ctx)
    answered(ctx)
    ctx.cfg.tmux_tmpdir.mkdir(parents=True, exist_ok=True)   # as `timer_denied` makes it
    rows = [router_row(status=row, reply=APP)]
    ctx.read_row = lambda qid: RouterRow(**rows[0])

    async def runner(argv, *, stdin=None, timeout, env=None):
        # R1 at work when the row changes: the engine's tick reads it and closes the item, and R1 returns 50 ms on
        await engine_over(ctx, rows, ctx.clock.now()).tick()
        ctx.clock.t += 0.05
        return reply if isinstance(reply, RunResult) else RunResult(0, reply, 1, "0" * 64, False)
    ctx.run = runner
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    landed = ts(ctx.clock.now())                                                         # R1's outcome, 50 ms on
    item = get_item(ctx.db, ITEM)
    assert (item["stream"], item["reason"]["code"], item["answer"]["receipt"]["text"]) == (None, "question_gone", line)
    ha_step(ctx, 1); ha_step(ctx, 30)
    said = [(payload["kind"], payload["body"]) for _, payload in pushes(ctx)[1:]]
    assert said == [("replacement", line)] and posts == []                               # once
    assert item["answer"]["receipt"]["at"] == item["reason"]["at"] != landed == answers_row(ctx)["at"]
    poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert pushes(ctx)[-1][1]["stale"] == []                                             # and its line stands


def test_r1s_record_after_rule_1s_uncertain_close_reaches_the_item_and_the_close_is_said_by_nothing(tmp_path):
    # CC-232's fourth round: the row went elsewhere under his answer's own reply while R1 was at work, and rule 1 closed
    # the item, the answer uncertain; then R1 recorded it. `recorded` goes forward over that `uncertain`, on the item as
    # on the answer's row: the answer went through, no line says the close, and the next push names its card.
    ctx, posts, (mac,) = push_ctx(tmp_path)
    poll(ctx)
    ha_due(ctx)
    answered(ctx)
    ctx.cfg.tmux_tmpdir.mkdir(parents=True, exist_ok=True)   # as `timer_denied` makes it
    rows = [router_row(status="resolved_elsewhere", reply=APP)]

    async def runner(argv, *, stdin=None, timeout, env=None):
        await engine_over(ctx, rows, ctx.clock.now()).tick()
        assert get_item(ctx.db, ITEM)["answer"]["receipt"]["state"] == "uncertain"   # rule 1's close
        ctx.clock.t += 0.05
        return RunResult(0, r1("recorded"), 1, "0" * 64, False)
    ctx.run = runner
    run(send_router_answer(ctx, get_item(ctx.db, ITEM), ANSWER))
    item = get_item(ctx.db, ITEM)
    ha_step(ctx, 1); ha_step(ctx, 30)
    assert len(pushes(ctx)) == 1 and posts == []                                         # no line
    assert (item["reason"]["code"], item["answer"]["receipt"]["state"], answers_row(ctx)["state"]) == (
        "question_gone", "recorded", "recorded")
    poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert pushes(ctx)[-1][1]["stale"] == [item["tag"]]                                  # and its card taken away


# The Confirm of a task list's whole review (C8.29; `executors.native`) ends three ways that close its item with his
# answer refused in the same write: the walk found the review finished at the terminal under it, his own act, which
# no notification says; the call was answered elsewhere before any key, no input sent; and the walk stopped at a page,
# nothing confirmed. Each by the executor's own write, over the poll's item, of which it reads nothing else for these.
NATIVE_ENDS = {
    "confirmed at the terminal": (native._FINISHED, {"why": "confirmed", "step": (2, 3)}, None),
    # the same code where the review was kept, or ended, at the terminal: his Confirm set no list (the fourth round)
    "kept at the terminal": (native._FINISHED, {"why": "kept", "step": (2, 3)},
                             RECEIPTS[("refused", "review_finished")].format(n=2, m=3, what="was kept")),
    "ended at the terminal": (native._FINISHED, {"why": "ended", "step": (2, 3)},
                              RECEIPTS[("refused", "review_finished")].format(n=2, m=3, what="ended")),
    "no input sent": (native._GONE, {}, RECEIPTS[("refused", "changed")]),
    "nothing confirmed": (native._STOPPED, {"step": (2, 3)}, RECEIPTS[("refused", "review_stopped")].format(n=2, m=3)),
}


@pytest.mark.parametrize("outcome, args, line", NATIVE_ENDS.values(), ids=NATIVE_ENDS.keys())
def test_a_whole_reviews_confirm_is_said_where_it_failed_and_not_where_he_confirmed_it_at_the_terminal(
        tmp_path, outcome, args, line):
    ctx, posts, (mac,) = push_ctx(tmp_path)
    poll(ctx)
    ha_due(ctx)
    answered(ctx)
    native._write(ctx, ITEM, ANSWER, outcome, ctx.clock.now(), **args)
    item = get_item(ctx.db, ITEM)
    assert (item["stream"], item["answer"]["receipt"]["state"]) == (None, "refused")
    assert item["answer"]["receipt"]["at"] == item["reason"]["at"]
    ha_step(ctx, 1); ha_step(ctx, 600)
    said = [(payload["kind"], payload["tag"], payload["body"]) for _, payload in pushes(ctx)[1:]]
    if line is None:
        assert said == [] and posts == []
        assert item["answer"]["receipt"]["text"] == RECEIPTS[("refused", "review_finished")].format(
            n=2, m=3, what="was confirmed")
        poll(ctx, item_id="qna:aaaaaaaaaaaa")
        ha_due(ctx)
        assert pushes(ctx)[-1][1]["stale"] == [item["tag"]]                              # taken away, with no word
    else:
        assert said == [("replacement", item["tag"], line)] and posts == []


def test_an_answer_from_home_assistants_card_left_unsent_is_said_there_once_and_to_a_browser_by_the_line(tmp_path):
    # Home Assistant tells the outcome of its own card's answer by that outcome's line (`policy.say_outcomes`), so its
    # withdrawal sends the clear alone (`policy.withdrawal_says`); a push device is told no such outcome, and is sent
    # the close's line.
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    item = poll(ctx)
    ha_due(ctx)
    assert [p["op"] for p in posts] == ["notify"] and len(pushes(ctx)) == 1
    ha_answer_row(ctx, item, "refused", "Not sent")                     # his answer from the card, refused
    with txn(ctx.db):                                                   # in the close that took its question
        put_item(ctx.db, close(get_item(ctx.db, item["id"]), "resolved_elsewhere", "question_gone", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)
    ha_step(ctx, 1); ha_step(ctx, 30)
    assert [(p["op"], p.get("body")) for p in posts[1:]] == [("clear", None), ("notify", "Not sent")]
    assert [(payload["kind"], payload["body"]) for _, payload in pushes(ctx)[1:]] == [("replacement", "Not sent")]
