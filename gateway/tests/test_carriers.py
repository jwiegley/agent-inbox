"""The dispatcher (the design of 2026-11-16, 10.3, "How a decision reaches the carriers"): what `ctx.notifier.sender`
is, with Home Assistant alone behind it. Its sender's interface is Home Assistant's `Sender`'s own, read and written
through; its five decisions, `unsent`, `card`, `again`, `join` and `all_out`, come to what the policy did before it
stood there, and write nothing of web push. Each test stands on `ha_ctx`, and time is the context's clock."""
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.notify import policy
from agent_inbox.notify.carriers import OWN_NOTICES, Dispatcher
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.policy import level_of
from agent_inbox.notify.sender import Sender
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.store import meta_get, meta_set, notification, set_notified, txn
from tests.helpers import CTX_NOW, client_for, ha_ctx, ha_step, poll, run
from tests.test_ha_intake import code_of, intake, tap
from tests.test_notifier_replay import PUSH
from tests.test_policy import SUMMARY_TAG, queue, refuse


def push_rows(ctx):
    """How many rows each of web push's three tables holds."""
    return {table: ctx.db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in PUSH}


def test_the_dispatchers_sender_interface_is_home_assistants_own(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sender, ha = ctx.notifier.sender, ctx.notifier.ha
    assert isinstance(sender, Dispatcher) and type(ha) is Sender and sender.ha is ha and sender.push is None
    record = sender.post
    assert ha.post is record
    sender.post = refuse
    assert ha.post is refuse and sender.post is refuse
    made, told = (lambda row, now: None), []
    sender.compose, sender.on_outage = made, told.append
    assert ha.compose is made and ha.on_outage == told.append
    item = poll(ctx)
    with txn(ctx.db):
        sender.enqueue(item["tag"], "item", CTX_NOW, level="passive")
    assert [dict(row) for row in sender.queued()] == [dict(row) for row in ha.queued()] and len(ha.queued("item")) == 1
    assert [row["tag"] for row in sender.drop(tag=item["tag"])] == [item["tag"]] and ha.queued() == []
    assert (sender.outage(), sender.outage_ended_at(), sender.sent_today(CTX_NOW), sender.mode(CTX_NOW)) == (
        False, None, 0, "normal")
    sender.note_failed_report(CTX_NOW)
    assert sender.down_since(CTX_NOW) == ha.down_since(CTX_NOW) == CTX_NOW
    assert sender.at_start(CTX_NOW) == 0


def test_with_home_assistant_alone_nothing_of_push_is_written(tmp_path):                         # Review Focus 4
    ctx, posts = ha_ctx(tmp_path)
    sender = ctx.notifier.sender
    assert sender.unsent() == ("pipe:ha-down:", "pipe:push-down:") == tuple(OWN_NOTICES.values())
    first, second = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    with txn(ctx.db):
        sender.card(first, CTX_NOW, level="passive")
        sender.join(second, CTX_NOW)
    assert queue(ctx) == [("item", first["tag"], "passive"), ("summary", SUMMARY_TAG, None)]
    assert notification(ctx.db, second["tag"])["result"] == "summarized"
    ha_step(ctx)
    assert [(post["tag"], post["level"]) for post in posts] == [(first["tag"], "passive"), (SUMMARY_TAG, "active")]
    assert meta_get(ctx.db, "notify_decision") is None and push_rows(ctx) == dict.fromkeys(PUSH, 0)


def test_a_repage_follows_home_assistants_own_card_and_a_row_that_reads_pushed_is_none(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sender = ctx.notifier.sender
    items = [poll(ctx, item_id=f"qna:{n:012x}") for n in range(5)]
    results = ("sent", "replaced", "cleared", "summarized", "pushed")
    with txn(ctx.db):
        for item, result in zip(items, results):
            set_notified(ctx.db, item["tag"], item["id"], CTX_NOW, ctx.tag_key, result=result, first_at=CTX_NOW)
            sender.again(item, CTX_NOW, level="passive")
        sender.again(poll(ctx, item_id="qna:bbbbbbbbbbbb"), CTX_NOW, level="passive")      # no row at all
    assert [tag for _, tag, _ in queue(ctx)] == [item["tag"] for item in items[:3]]
    assert [policy._carded(ctx.db, item["tag"]) for item in items] == [True, True, True, False, True]
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO push_cards VALUES ('aaaaaaaaaaaa', ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (items[3]["tag"], items[3]["id"]))
    assert policy._carded(ctx.db, items[3]["tag"]) is True  # a device's card is a card of the item's own


def test_every_carrier_out_is_home_assistants_outage_and_its_return(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    sender = ctx.notifier.sender

    def outage(**kept):
        with txn(ctx.db):
            meta_set(ctx.db, "ha_outage", json.dumps({"open": False, "failed_at": None, "ended_at": None, **kept}))

    assert sender.all_out(CTX_NOW) is False
    outage(open=True, failed_at=CTX_NOW - 130)
    assert sender.all_out(CTX_NOW) is True and policy.concerned(ctx, poll(ctx), CTX_NOW)
    outage(ended_at=CTX_NOW - 179.9)
    assert sender.all_out(CTX_NOW) is True
    outage(ended_at=CTX_NOW - 180)
    assert sender.all_out(CTX_NOW) is False and not policy.concerned(ctx, poll(ctx), CTX_NOW)


def test_the_notices_never_sent_are_a_parameter_whose_default_is_todays(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    down = {**poll(ctx), "kind": "notice", "id": "pipe:ha-down:3", "time_sensitive": {"value": True, "how": "health"}}
    assert level_of(down) is None and level_of(down, ()) == "time-sensitive"
    assert level_of({**down, "id": "pipe:push-down:1"}) == "time-sensitive"
    assert level_of({**down, "id": "pipe:push-down:1"}, ("pipe:ha-down:", "pipe:push-down:")) is None


def test_a_join_with_no_sender_writes_the_row_and_queues_nothing(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    with txn(ctx.db):
        policy.join_summary(ctx, None, item, CTX_NOW)
    assert notification(ctx.db, item["tag"])["result"] == "summarized" and queue(ctx) == []
    assert meta_get(ctx.db, "ha_summary_owed") is None


def test_the_intakes_device_check_asks_home_assistants_own_state(tmp_path):
    ctx, posts, item, button = intake(tmp_path)             # `test_ha_intake`'s: a card that stands, and its button
    assert ctx.notifier.ha_on() and ctx.notifier.on()
    ctx.notifier.on = lambda: True                          # as when another carrier is on
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked'")
    assert not ctx.notifier.ha_on()

    async def go():
        async with client_for(build_app(ctx)) as c:
            return await code_of(tap(c, button))

    assert run(go()) == (403, "ha_device", False)           # refused as before, whatever `on` says


def test_with_no_webhook_and_no_post_home_assistants_post_is_never_accepted(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    alone = Notifier(ctx, None)                             # as Task 22's notifier of push alone is made
    assert alone.hook is None and alone.push is None and alone.sender.ha is alone.ha
    with pytest.raises(NotAccepted) as refusal:
        run(alone.ha.post(b"{}"))
    assert refusal.value.cause == "connect"
