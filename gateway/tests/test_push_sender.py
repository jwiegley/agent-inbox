"""The push sender (C7.5, C7.10; the design of 2026-11-16, 10.2's "Payload" and 10.3): a queue for each device that
holds a subscription, the payload of one attempt, whose title and body are the composer's own, and what an acceptance
writes. Each test stands on `push_ctx`, whose push service is the fixture fleet's fake with no socket, and time is the
context's clock."""
import json

import pytest

from agent_inbox.api.reads import current_counts
from agent_inbox.clock import ts
from agent_inbox.devfleet import fakepush
from agent_inbox.health import Notices
from agent_inbox.model import tag_of
from agent_inbox.notify import compose, push
from agent_inbox.notify.compose import encode
from agent_inbox.notify.pushcall import Answer
from agent_inbox.store import get_item, meta_get, notification, set_notified, txn
from agent_inbox.vocab import NOTIFICATION, REPLACEMENTS
from tests.helpers import CTX_NOW, contract_blocks, poll, push_ctx, pushes, run
from tests.test_policy import leave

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
                            "badge": current_counts(ctx)["badge"], "at": ts(CTX_NOW)})
    assert list(pushed[1]) == ["v", "kind", "tag", "title", "body", "level", "path", "badge", "at"]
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


def test_a_positron_items_payload_says_only_positron_item_and_no_payload_holds_its_words(tmp_path):   # Review Focus 1
    ctx, _, (mac,) = push_ctx(tmp_path)
    words = ("Rotate the staging key", "vault-rotation", "keyhost-9", "Rotate now", "Leave it")
    asker = {**D1["asker"], "title": words[1], "host": words[2]}
    hidden = poll(ctx, positron=True, ask=words[0] + "?", asker=asker,
                  options=[{**D1["options"][0], "label": words[3]}, {**D1["options"][1], "label": words[4]}])
    send(ctx, mac, hidden["tag"], level="active")
    run(ctx.notifier.push.pump(CTX_NOW))
    leave(ctx, hidden["id"])                                # answered in its pane: a withdrawal's line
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
    leave(ctx, big[0]["id"])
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
