"""The dispatcher (the design of 2026-11-16, 10.3, "How a decision reaches the carriers" and "A carrier's outage does
nothing to the other"): what `ctx.notifier.sender` is. Its sender's interface is Home Assistant's `Sender`'s own, read
and written through. With Home Assistant alone behind it, on `ha_ctx`, its five decisions, `unsent`, `card`, `again`,
`join` and `all_out`, come to what the policy did before it stood there, and write nothing of web push. With push
devices beside Home Assistant, on `push_ctx`, a due item's card, a re-page and a join reach every carrier (C7.8, "The
carriers"): each device has a queue and a summary of its own; a close is withdrawn by each carrier where its own card
stands (C7.9, "Withdrawal"); and a carrier's outage is its own, which keeps a first card from that carrier alone,
concerns the decision only while every carrier is out, and is told of by the other carrier. And with push devices
alone, on `push_ctx` with no configuration of Home Assistant's, the notifier is on all the same: a whole configuration
(C7.10, "Push alone"), whose day counts each decision once and whose device is the word `push` (C7.8). Time is the
context's clock."""
import json
from dataclasses import replace

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.config import HaConfig, parse_webhook
from agent_inbox.devfleet import fakepush
from agent_inbox.health import NOTIFIER_OFF
from agent_inbox.notify import policy, push
from agent_inbox.notify.carriers import OWN_NOTICES, Dispatcher
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.policy import level_of
from agent_inbox.notify.pushcall import usable
from agent_inbox.notify.sender import Sender
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.notify.webpush import unb64u
from agent_inbox.pairing import confirm_pairing, revoke_device
from agent_inbox.store import get_item, meta_get, meta_set, notification, set_notified, txn
from tests.helpers import (CTX_NOW, HA_SECRET_SHA256, a_vapid, client_for, enrol_web, ha_burst, ha_ctx, ha_due, ha_step,
                           poll, push_ctx, pushes, run)
from tests.test_ha_intake import code_of, intake, tap
from tests.test_notifier_replay import BEYOND, GOLDEN, PUSH, covered, replay, replay_whole
from tests.test_policy import (SUMMARY_TAG, Notices, accept_into, arrivals, day_count, leave, mark_still_open, queue,
                               refuse, summaries)
from tests.test_policy import cards as ha_cards
from tests.test_push_sender import any_status, cards  # noqa: F401  (`any_status` is a fixture, taken by its name)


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


def test_with_a_push_sender_and_no_device_subscribed_nothing_of_push_is_written(tmp_path):        # Review Focus 4
    """M14 of the notifications' whole-branch review, its second rule: the Global Constraint's words are "with no
    push device", and the test above stands on a notifier with no push sender at all. The same decisions, through a
    dispatcher that has a push sender and no device beside Home Assistant."""
    ctx, posts, devices = push_ctx(tmp_path, ha=True, browsers=0)
    sender = ctx.notifier.sender
    assert devices == [] and sender.push is ctx.notifier.push and sender.push is not None and not ctx.notifier.push_on()
    assert sender.unsent() == ("pipe:ha-down:", "pipe:push-down:") == tuple(OWN_NOTICES.values())
    first, second = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    with txn(ctx.db):
        sender.card(first, CTX_NOW, level="passive")
        sender.join(second, CTX_NOW)
        sender.again(first, CTX_NOW, level="passive")       # no card of its own stands anywhere yet: nothing more
    assert queue(ctx) == [("item", first["tag"], "passive"), ("summary", SUMMARY_TAG, None)]
    assert notification(ctx.db, second["tag"])["result"] == "summarized"
    ha_step(ctx)
    assert [(post["tag"], post["level"]) for post in posts] == [(first["tag"], "passive"), (SUMMARY_TAG, "active")]
    assert meta_get(ctx.db, "notify_decision") is None and push_rows(ctx) == dict.fromkeys(PUSH, 0)
    assert meta_get(ctx.db, "push_summary_owed") is None and pushes(ctx) == []


def test_home_assistant_with_a_push_sender_and_no_device_subscribed_is_as_it_was_recorded(tmp_path, monkeypatch,
                                                                                          caplog):
    """M26 of the notifications' whole-branch review: the recorded life of the notifier (`test_notifier_replay`), run
    with a push sender beside Home Assistant and no device subscribed, the state a gateway in the web mode starts in
    and comes back to when its last subscription ends. Both recorded files hold it, and no push is ever posted."""
    posted = []

    async def never(endpoint, body, headers):
        posted.append(endpoint.host)
        raise AssertionError("a push was posted with no device subscribed")

    def with_push(ctx, post):
        ctx.vapid = ctx.vapid or a_vapid()
        ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=post, push=push.PushSender(ctx, ctx.vapid, post=never))
        assert ctx.notifier.push is not None and ctx.notifier.push.devices() == []

    def ctx_with_push(under):
        ctx, posts = ha_ctx(under)
        with_push(ctx, ctx.notifier.sender.post)
        return ctx, posts

    def restart_with_push(ctx, posts):                      # the script's restart, which keeps the push sender
        with_push(ctx, accept_into(posts))
        ctx.notifier.at_start(ctx.clock.now())
        return ctx.notifier

    monkeypatch.setitem(replay.__globals__, "ha_ctx", ctx_with_push)
    monkeypatch.setitem(replay.__globals__, "restart", restart_with_push)
    marks, rest = replay_whole(tmp_path, monkeypatch, caplog)
    covered(marks)
    assert posted == []
    assert marks == json.loads(GOLDEN.read_text(encoding="ascii"))
    assert rest == json.loads(BEYOND.read_text(encoding="ascii"))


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


def kinds(ctx, device=None):
    """What each device was pushed, in order: `(device, kind, tag, level)`."""
    return [(d, p["kind"], p["tag"], p["level"]) for d, p in pushes(ctx) if device in (None, d)]


def test_a_due_item_reaches_home_assistant_and_every_device_and_counts_as_home_assistants(tmp_path):
    ctx, posts, (mac, pad) = push_ctx(tmp_path, ha=True, browsers=2)
    item = poll(ctx)
    ha_due(ctx)
    assert ha_cards(posts) == [(item["tag"], "active")]
    assert kinds(ctx) == [(mac, "item", item["tag"], "active"), (pad, "item", item["tag"], "active")]
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"                    # Home Assistant's went first
    assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 1                            # its count, and no device's
    assert meta_get(ctx.db, "notify_decision") == "1"
    assert posts[0]["url"] == ctx.cfg.origin + "/item/" + item["tag"]
    assert [p["path"] for _, p in pushes(ctx)] == ["/item/" + item["tag"]] * 2


def test_a_join_by_the_decision_is_each_carriers_own_summary(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    items = ha_burst(ctx, 7)                                # five places, two joins
    ha_due(ctx)
    assert len(ha_cards(posts)) == 5 and summaries(posts)[-1][0] == "2 blocking items from hera"
    mine = kinds(ctx, mac)
    assert [kind for _, kind, _, _ in mine].count("item") == 5 and mine[-1][1:3] == ("summary", SUMMARY_TAG)
    assert pushes(ctx)[-1][1]["body"] == "2 blocking items from hera" and pushes(ctx)[-1][1]["path"] == "/stream"
    rows = {row["tag"]: (row["item_id"], row["result"]) for row in ctx.db.execute(
        "SELECT * FROM push_cards WHERE device_id = ?", (mac,))}
    assert rows[SUMMARY_TAG] == (None, "sent")
    assert [rows[item["tag"]][1] for item in items] == ["sent"] * 5 + ["summarized"] * 2
    assert [notification(ctx.db, item["tag"])["result"] for item in items[5:]] == ["summarized"] * 2


def test_a_repage_goes_only_to_a_carrier_whose_own_card_stands(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    carded, joined = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)                                             # both cards, to both carriers
    with txn(ctx.db):                                       # as if the Mac had only joined the second
        ctx.db.execute("UPDATE push_cards SET result = 'summarized', count = 0 WHERE tag = ?", (joined["tag"],))
    late = enrol_web(ctx, 4, "iPad Safari")                 # subscribes once both cards have gone
    sub = fakepush.new_subscription(ctx.cfg)
    push.subscribe(ctx.db, late, usable(sub["endpoint"], "dev"), unb64u(sub["p256dh"]), unb64u(sub["auth"]),
                   ctx.clock.now())
    sent = len(pushes(ctx))
    ha_step(ctx, 14400); mark_still_open(ctx, carded["id"], joined["id"]); ha_step(ctx)
    assert sorted(ha_cards(posts)[2:]) == sorted([(carded["tag"], "active"), (joined["tag"], "passive")])
    assert kinds(ctx)[sent:] == [(mac, "item", carded["tag"], "active")]                   # and nothing to `late`


def test_in_health_only_a_devices_summary_goes_at_most_once_in_its_own_hour(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    day_count(ctx, 450)
    ha_burst(ctx, 1); ha_due(ctx)
    assert [kind for _, kind, _, _ in kinds(ctx, mac)] == ["summary"]
    ha_burst(ctx, 2, start=0x100); ha_due(ctx)              # within the hour: owed, not queued
    assert len(kinds(ctx, mac)) == 1 and json.loads(meta_get(ctx.db, "push_summary_owed")) == {mac: ctx.clock.now()}
    day_count(ctx, 450)
    ha_step(ctx, 3600)
    assert kinds(ctx, mac)[-1][1] == "summary" and pushes(ctx)[-1][1]["body"] == "3 blocking items from hera"
    assert meta_get(ctx.db, "push_summary_owed") is None


def test_a_summary_that_counts_a_positron_item_names_no_host_and_a_device_counts_its_own(tmp_path):
    ctx, posts, (mac, pad) = push_ctx(tmp_path, ha=True, browsers=2)
    plain, hidden = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa", positron=True)
    with txn(ctx.db):
        ctx.notifier.push.join(mac, plain, CTX_NOW, decision=1, counts=False)
        ctx.notifier.push.join(pad, plain, CTX_NOW, decision=2, counts=False)
        ctx.notifier.push.join(pad, hidden, CTX_NOW, decision=2, counts=False)
    run(ctx.notifier.sender.pump(CTX_NOW))
    bodies = {device: payload["body"] for device, payload in pushes(ctx)}
    assert bodies == {mac: "1 blocking item from hera", pad: "2 blocking items"}
    assert posts == []                                      # Home Assistant joined nothing: it has no summary


def test_a_device_that_subscribes_while_the_notifier_is_on_is_sent_nothing_that_fell_due_before(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    early = poll(ctx)
    ha_due(ctx)
    late = enrol_web(ctx, 4, "iPad Safari")
    sub = fakepush.new_subscription(ctx.cfg)
    push.subscribe(ctx.db, late, usable(sub["endpoint"], "dev"), unb64u(sub["p256dh"]), unb64u(sub["auth"]),
                   ctx.clock.now())
    ha_step(ctx); ha_step(ctx, 180)                         # the group's window has ended: the next card is its first
    assert [d for d, _ in pushes(ctx)] == [mac] and meta_get(ctx.db, "ha_on_device") == ctx.cfg.ha.iphone
    after = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert kinds(ctx)[1:] == [(mac, "item", after["tag"], "active"), (late, "item", after["tag"], "active")]


def test_a_devices_summary_is_passive_within_180_s_of_its_own_last_and_is_dropped_when_it_counts_none(tmp_path):
    ctx, posts, (mac, pad) = push_ctx(tmp_path, ha=True, browsers=2)
    sender = ctx.notifier.push
    items = [poll(ctx, item_id=f"qna:{n:012x}") for n in range(4)]

    def join(device, item, dt=0):
        """`item` joins `device`'s summary `dt` seconds on, and what is due is sent."""
        ctx.clock.t += dt
        with txn(ctx.db):
            sender.join(device, item, ctx.clock.now(), decision=0, counts=False)
        run(sender.pump(ctx.clock.now()))

    join(mac, items[0]); join(mac, items[1], 179.9)         # under 180 s after the Mac's own last
    join(pad, items[1])                                     # the iPad's first, whatever the Mac was sent
    join(mac, items[2], 180)                                # 180 s after it
    assert kinds(ctx) == [(mac, "summary", SUMMARY_TAG, "active"), (mac, "summary", SUMMARY_TAG, "passive"),
                          (pad, "summary", SUMMARY_TAG, "active"), (mac, "summary", SUMMARY_TAG, "active")]
    stands = ctx.db.execute("SELECT * FROM push_cards WHERE device_id = ? AND tag = ?", (mac, SUMMARY_TAG)).fetchone()
    assert (stands["first_at"], stands["last_at"], stands["count"], stands["level"], stands["closed_at"]) == (
        CTX_NOW, ctx.clock.now(), 3, "active", None)
    with txn(ctx.db):
        sender.join(pad, items[3], ctx.clock.now(), decision=0, counts=False)
        sender.join("ffffffffffff", items[3], ctx.clock.now(), decision=0, counts=False)   # no subscription
    for item in (items[1], items[3]):
        leave(ctx, item["id"])                              # none of the iPad's items is left in the stream
    assert run(sender.pump(ctx.clock.now())) == 0 and sender.queued() == [] and len(pushes(ctx)) == 4
    assert ctx.db.execute("SELECT COUNT(*) FROM push_cards WHERE device_id = 'ffffffffffff'").fetchone()[0] == 0
    assert posts == []


def test_a_summary_owed_to_a_device_goes_only_for_an_item_that_is_still_in_the_stream(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    day_count(ctx, 450)
    ha_burst(ctx, 1); ha_due(ctx)                           # no summary before it: the device's goes at once
    (gone,) = ha_burst(ctx, 1, start=0x100); ha_due(ctx)    # within its hour: owed
    assert json.loads(meta_get(ctx.db, "push_summary_owed")) == {mac: ctx.clock.now()}
    ha_step(ctx, 3579)                                      # 3,599 s after the device accepted its summary
    assert meta_get(ctx.db, "push_summary_owed") is not None and ctx.notifier.push.queued() == []
    leave(ctx, gone["id"])
    ha_step(ctx, 1)
    assert meta_get(ctx.db, "push_summary_owed") is None and ctx.notifier.push.queued() == []
    assert [kind for _, kind, _, _ in kinds(ctx, mac)] == ["summary"]      # the one that joined meanwhile has left


def test_a_devices_summary_queued_for_a_join_is_the_one_that_was_owed(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    day_count(ctx, 450)
    ha_burst(ctx, 1); ha_due(ctx)
    ha_burst(ctx, 1, start=0x100); ha_due(ctx)
    first = ctx.clock.now()
    ha_burst(ctx, 1, start=0x180); ha_due(ctx)              # a later join in the hour: owed since the first
    assert json.loads(meta_get(ctx.db, "push_summary_owed")) == {mac: first} and len(kinds(ctx, mac)) == 1
    day_count(ctx, 0)                                       # as at midnight UTC: the mode `normal` again
    ha_burst(ctx, 6, start=0x200); ha_due(ctx)              # five cards, and a join that is sent at once
    assert kinds(ctx, mac)[-1][1:] == ("summary", SUMMARY_TAG, "passive")
    assert pushes(ctx)[-1][1]["body"] == "4 blocking items from hera" and meta_get(ctx.db, "push_summary_owed") is None
    sent = len(pushes(ctx))
    ha_step(ctx, 3600)
    assert len(pushes(ctx)) == sent                         # and none follows it when the hour ends


def test_home_assistant_withdraws_nothing_it_never_showed(tmp_path):                              # Review Focus 5
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    ctx.notifier.sender.post = refuse                       # Home Assistant takes nothing
    item = poll(ctx)
    ha_due(ctx)
    assert posts == [] and kinds(ctx) == [(mac, "item", item["tag"], "active")]
    assert notification(ctx.db, item["tag"])["result"] == "pushed"
    leave(ctx, item["id"])
    ctx.notifier.sender.post = accept_into(posts)
    ha_step(ctx, 5)                                         # its queued card's turn: dropped, the item having left
    assert posts == [] and queue(ctx) == []                 # no line, no clear: its own card never stood
    assert kinds(ctx)[-1] == (mac, "replacement", item["tag"], "passive")
    stamped = ctx.db.execute("SELECT closed_at FROM ha_arrivals WHERE item_id = ?", (item["id"],)).fetchone()
    assert stamped["closed_at"] is not None
    # and the policy asked Home Assistant for neither (C7.9; M27 of the whole-branch review): a line or a clear queued
    # for a row that reads `pushed` would be dropped by the sender's own guard, unposted, and leave its record
    records = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify'")]
    assert [(body["tag"], body["what"], body["result"]) for body in records] == [(item["tag"], "item", "dropped")]


def test_each_carrier_withdraws_its_own_card_once_and_the_device_gets_no_clear(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    item = poll(ctx)
    ha_due(ctx)
    leave(ctx, item["id"]); ha_step(ctx); ha_step(ctx, 5)
    assert [(post["op"], post.get("body")) for post in posts[1:]] == [
        ("notify", posts[1]["body"]), ("clear", None)] and posts[1]["buttons"] == []
    assert [kind for _, kind, _, _ in kinds(ctx)] == ["item", "replacement"]
    assert pushes(ctx)[-1][1]["body"] == posts[1]["body"]   # the same line, said by each carrier itself
    assert notification(ctx.db, item["tag"])["result"] == "cleared"


def out_for_135_s(ctx):
    """One time-sensitive notice falls due and goes unaccepted, by whichever carrier refuses, through 135 s: that
    carrier's outage is open, and its queue still holds the notice."""
    notice = Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    ha_due(ctx)
    for dt in (5, 10, 20, 40, 60):
        ha_step(ctx, dt)
    return notice


def test_home_assistant_in_its_outage_takes_no_first_card_while_a_device_delivers(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    ctx.notifier.sender.post = refuse
    notice = out_for_135_s(ctx)
    assert ctx.notifier.sender.outage() and not ctx.notifier.sender.all_out(ctx.clock.now())
    assert kinds(ctx) == [(mac, "item", notice["tag"], "time-sensitive")]                  # the device took it
    item, down = poll(ctx), get_item(ctx.db, "pipe:ha-down:1")
    ha_due(ctx)                                             # not every carrier is out: the item takes a place
    assert kinds(ctx)[-2:] == [(mac, "item", item["tag"], "active"),                       # and behind it, word of
                               (mac, "item", down["tag"], "time-sensitive")]               # Home Assistant's outage
    assert notification(ctx.db, item["tag"])["result"] == "summarized"                     # Home Assistant's own join
    assert [(what, tag) for what, tag, _ in queue(ctx)] == [("item", notice["tag"]), ("summary", SUMMARY_TAG)]
    assert (mac, SUMMARY_TAG) not in cards(ctx)             # no other carrier's summary
    ctx.notifier.sender.post = accept_into(posts)
    ha_step(ctx, 60)                                        # its return
    assert [post["tag"] for post in posts] == [notice["tag"], SUMMARY_TAG]
    assert posts[1]["body"] == "1 blocking item from hera"
    within = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)                                             # 20 s into the 180 s of its return
    assert notification(ctx.db, within["tag"])["result"] == "summarized" and kinds(ctx)[-1][2] == within["tag"]
    ha_step(ctx, 200)
    after = poll(ctx, item_id="qna:bbbbbbbbbbbb")
    ha_due(ctx)
    assert ha_cards(posts)[-1][0] == after["tag"] and kinds(ctx)[-1][2] == after["tag"]


def test_a_device_in_its_outage_takes_no_first_card_while_home_assistant_delivers(tmp_path, any_status):
    ctx, posts, (mac, pad) = push_ctx(tmp_path, ha=True, browsers=2)
    fakepush.answer_with(ctx.cfg, 503)
    notice = out_for_135_s(ctx)
    assert all(ctx.notifier.push.out(device, ctx.clock.now()) for device in (mac, pad))
    assert not ctx.notifier.sender.all_out(ctx.clock.now()) and posts[0]["tag"] == notice["tag"]
    item, down = poll(ctx), get_item(ctx.db, "pipe:push-down:1")
    ha_due(ctx)
    assert ha_cards(posts)[-2:] == [(item["tag"], "active"), (down["tag"], "time-sensitive")]  # and word of push's
    assert notification(ctx.db, item["tag"])["result"] == "sent"
    assert [cards(ctx)[(device, item["tag"])] for device in (mac, pad)] == [("summarized", 0)] * 2
    assert not [post for post in posts if post["tag"] == SUMMARY_TAG]                    # Home Assistant joined nothing
    assert [row["what"] for row in ctx.notifier.push.queued(mac)] == ["item", "summary"]  # the notice, then its summary


def test_only_with_every_carrier_out_does_an_outage_concern_the_decision(tmp_path, any_status):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    ctx.notifier.sender.post = refuse
    fakepush.answer_with(ctx.cfg, 503)
    out_for_135_s(ctx)
    assert ctx.notifier.sender.all_out(ctx.clock.now())
    item = poll(ctx)
    ha_due(ctx)                                             # the decision's own join: one for every carrier
    assert notification(ctx.db, item["tag"])["result"] == "summarized"
    assert cards(ctx)[(mac, item["tag"])] == ("summarized", 0)
    assert ("summary", SUMMARY_TAG, None) in queue(ctx)
    assert "summary" in [row["what"] for row in ctx.notifier.push.queued(mac)]
    assert meta_get(ctx.db, "ha_windows") is None           # no place was taken for it


def test_each_carriers_own_outage_notice_goes_to_the_other_and_never_to_itself(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    assert ctx.notifier.sender.unsent() == ()
    ctx.notifier.sender.post = refuse
    out_for_135_s(ctx)                                      # the upkeep opens `ha-down`
    down = get_item(ctx.db, "pipe:ha-down:1")
    ha_step(ctx); ha_step(ctx, 20)
    assert arrivals(ctx)[down["id"]] == ("settled", 0)
    assert kinds(ctx)[-1] == (mac, "item", down["tag"], "time-sensitive")
    assert pushes(ctx)[-1][1]["body"].startswith("Notifications down: Home Assistant unreachable since ")
    assert down["tag"] not in [tag for _, tag, _ in queue(ctx)]                            # never queued for itself
    alone, _ = ha_ctx(tmp_path / "alone")
    assert alone.notifier.sender.unsent() == ("pipe:ha-down:", "pipe:push-down:")          # with one carrier, as today


def test_push_down_reaches_the_phone_through_home_assistant(tmp_path, any_status):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    fakepush.answer_with(ctx.cfg, 503)
    out_for_135_s(ctx)                                      # the upkeep opens `push-down`
    down = get_item(ctx.db, "pipe:push-down:1")
    ha_step(ctx); ha_step(ctx, 20)
    assert posts[-1]["tag"] == down["tag"] and posts[-1]["level"] == "time-sensitive"
    assert posts[-1]["body"].startswith("Web push down since ")
    assert down["tag"] not in [row["tag"] for row in ctx.notifier.push.queued(mac)]


def test_a_time_sensitive_card_and_one_that_follows_the_carriers_own_are_queued_whatever_its_outage(tmp_path):
    ctx, posts, (mac, pad) = push_ctx(tmp_path, ha=True, browsers=2)
    sender = ctx.notifier.sender
    urgent, standing, first = (poll(ctx, item_id=f"qna:{n:012x}") for n in range(1, 4))
    told = []
    ctx.bus.notify = lambda: told.append(True)
    with txn(ctx.db):                                       # Home Assistant and the Mac are out; the iPad delivers
        meta_set(ctx.db, "ha_outage", json.dumps({"open": True, "failed_at": CTX_NOW - 130, "ended_at": None}))
        ctx.db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing' "
                       "WHERE device_id = ?", (CTX_NOW - 130, mac))
        set_notified(ctx.db, standing["tag"], standing["id"], CTX_NOW, ctx.tag_key, result="sent", count=1,
                     first_at=CTX_NOW)                      # a card of `standing` is on the phone, and on the Mac
        ctx.db.execute("INSERT INTO push_cards VALUES (?, ?, ?, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (mac, standing["tag"], standing["id"]))
        sender.card(urgent, CTX_NOW, level="time-sensitive")
        sender.card(standing, CTX_NOW, level="passive")
        sender.card(first, CTX_NOW, level="passive")
    assert not sender.all_out(CTX_NOW) and told == [True]   # the bus is told of the one `notified` that changed
    held = [("item", urgent["tag"], "time-sensitive"), ("item", standing["tag"], "passive"),
            ("summary", SUMMARY_TAG, None)]
    assert queue(ctx) == held and notification(ctx.db, first["tag"])["result"] == "summarized"
    rows = {device: ctx.notifier.push.queued(device) for device in (mac, pad)}
    assert [(row["what"], row["tag"], row["level"]) for row in rows[mac]] == held
    assert cards(ctx) == {(mac, standing["tag"]): ("sent", 1), (mac, first["tag"]): ("summarized", 0)}
    assert [(row["what"], row["tag"], row["level"]) for row in rows[pad]] == [
        ("item", item["tag"], level) for item, level in ((urgent, "time-sensitive"), (standing, "passive"),
                                                         (first, "passive"))]
    assert [row["decision"] for row in rows[mac]] == [row["decision"] for row in rows[pad]] == [1, 2, 3]


def test_a_carrier_that_is_not_on_is_none_of_every_carrier_and_carries_no_notice(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)                     # no configuration of Home Assistant's
    sender = ctx.notifier.sender
    assert not ctx.notifier.ha_on() and sender.unsent() == ("pipe:push-down:",)    # `ha-down` would go by push
    assert not sender.all_out(CTX_NOW)
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing'",
                       (CTX_NOW - 130,))
    assert sender.all_out(CTX_NOW)                          # the one device is every carrier that is on


# Push alone is a whole configuration (the design of 2026-11-16, 10.3, "The principle" and "Turning on"; C7.8, C7.10).

def today(ctx):
    """The day's count at the clock's time (C7.8)."""
    return ctx.notifier.sender.sent_today(ctx.clock.now())


def test_push_alone_is_a_whole_configuration(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path)                 # no key of Home Assistant's at all
    notifier = ctx.notifier
    assert notifier.on() and notifier.push_on() and not notifier.ha_on() and notifier.on_device() == "push"
    assert notifier.sender.unsent() == ("pipe:push-down:",)
    item = poll(ctx)
    ha_due(ctx)
    assert kinds(ctx) == [(mac, "item", item["tag"], "active")] and posts == [] and queue(ctx) == []
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "pushed"
    assert notifier.health(ctx.clock.now()) == {"state": "off", "since": None, "sent_today": 1, "limit": 500,
                                                "mode": "normal", "device": None,
                                                "push": {"state": "ok", "devices": 1}}
    leave(ctx, item["id"]); ha_step(ctx)
    assert kinds(ctx)[-1][1] == "replacement" and today(ctx) == 2 and posts == []


def test_with_push_alone_a_decision_counts_once_whatever_the_devices_and_the_modes_follow_the_count(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)
    ha_burst(ctx, 3)
    ha_due(ctx)
    assert len(kinds(ctx)) == 6 and today(ctx) == 3         # three decisions, six acceptances
    day_count(ctx, 300)                                     # `summaries`: one place a window
    ha_step(ctx, 200); ha_burst(ctx, 3, start=0x100); ha_due(ctx)
    later = [kind for _, kind, _, _ in kinds(ctx)[6:]]
    assert sorted(later) == ["item", "item", "summary", "summary"] and today(ctx) == 302   # the card's, the summary's
    assert pushes(ctx)[-1][1]["body"] == "2 blocking items from hera"
    day_count(ctx, 450)                                     # `health_only`: no card at all
    ha_step(ctx, 200); ha_burst(ctx, 1, start=0x200); ha_due(ctx)
    assert "item" not in [kind for _, kind, _, _ in kinds(ctx)[10:]]


def test_the_first_subscription_is_a_turning_on_and_the_last_ones_end_turns_the_notifier_off(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    with txn(ctx.db):                                       # as before any carrier was ever on
        ctx.db.execute("DELETE FROM meta WHERE key IN ('ha_on_since', 'ha_on_device')")
    poll(ctx)
    ha_due(ctx)
    assert pushes(ctx) == [] and meta_get(ctx.db, "ha_on_device") == "push"                # settled, never notified
    new = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert kinds(ctx) == [(mac, "item", new["tag"], "active")]
    push.unsubscribe(ctx.db, mac, "device", ctx.clock.now())
    ha_step(ctx)
    assert not ctx.notifier.on() and ctx.notifier.on_device() is None and meta_get(ctx.db, "ha_on_since") is None
    assert ctx.notifier.health(ctx.clock.now()) == NOTIFIER_OFF


def test_a_change_between_the_iphone_and_push_is_a_turning_on(tmp_path, any_status):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    item = poll(ctx)
    ha_due(ctx)                                             # a card on the phone and one on the Mac
    fakepush.answer_with(ctx.cfg, 503)
    waiting = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)                                             # the phone has it; the Mac's is queued, unaccepted
    assert ctx.notifier.push.queued(mac) != [] and ctx.notifier.on_device() == ctx.cfg.ha.iphone
    assert ctx.notifier.health(ctx.clock.now())["device"] == "The phone"
    revoke_device(ctx.db, ctx.cfg.ha.iphone, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    fakepush.answer_with(ctx.cfg, 201)
    ha_step(ctx)
    assert ctx.notifier.on() and not ctx.notifier.ha_on() and meta_get(ctx.db, "ha_on_device") == "push"
    assert ctx.notifier.health(ctx.clock.now())["device"] is None                         # on, by push alone: no name
    assert ctx.notifier.push.queued() == [] and len(pushes(ctx)) == 1                      # nothing wanted before goes
    assert {notification(ctx.db, each["tag"])["result"] for each in (item, waiting)} == {"cleared"}
    assert cards(ctx)[(mac, item["tag"])] == ("sent", 1)    # the Mac's card stands, and is withdrawn at its close
    leave(ctx, item["id"]); ha_step(ctx)
    assert kinds(ctx)[-1] == (mac, "replacement", item["tag"], "passive")
    assert meta_get(ctx.db, "ha_outage") is None            # Home Assistant holds nothing down while it is off


def test_with_push_alone_its_own_outages_notice_is_never_noted(tmp_path, any_status):
    ctx, _, (mac,) = push_ctx(tmp_path)
    fakepush.answer_with(ctx.cfg, 503)
    out_for_135_s(ctx)
    down = get_item(ctx.db, "pipe:push-down:1")
    ha_step(ctx); ha_step(ctx, 20)
    assert down["stream"] is not None and down["id"] not in arrivals(ctx)
    assert ctx.notifier.health(ctx.clock.now())["push"] == {"state": "down", "devices": 1}


# Beyond the brief's five: the start (`Notifier.at_start`) and the dispatcher while Home Assistant is not on.

def test_a_start_takes_up_each_carriers_queue_only_where_the_notifier_is_on_as_the_last_run_left_it(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    item = poll(ctx)
    with txn(ctx.db):                                       # a card the stop left, its next attempt a minute away
        ctx.notifier.push.enqueue(mac, item["tag"], "item", CTX_NOW, level="active")
        ctx.notifier.sender.enqueue(item["tag"], "item", CTX_NOW, level="active")          # and a row of a carrier
        ctx.db.execute("UPDATE push_queue SET next_at = next_at + 60")                     # that is not on
        ctx.db.execute("UPDATE ha_queue SET next_at = next_at + 60")
    ctx.notifier.at_start(CTX_NOW + 5)                      # on with `push`, as the last run left it
    assert [row["next_at"] for row in ctx.notifier.push.queued()] == [CTX_NOW + 5]
    assert [row["next_at"] for row in ctx.notifier.sender.queued()] == [CTX_NOW + 60]      # Home Assistant's start is
    assert get_item(ctx.db, "pipe:ha-unsent:1") is None and not ctx.notifier.sender.outage()   # not run: it is off
    with txn(ctx.db):
        meta_set(ctx.db, "ha_on_device", "0123456789ab")    # the last run ended on with an iPhone
    ctx.notifier.at_start(CTX_NOW + 9)
    assert [row["next_at"] for row in ctx.notifier.push.queued()] == [CTX_NOW + 5]         # left for the turning on
    ha_step(ctx)
    assert ctx.notifier.push.queued() == [] and pushes(ctx) == [] and meta_get(ctx.db, "ha_on_device") == "push"
    assert queue(ctx) == []                                 # the turning on dropped Home Assistant's row too
    both, posts, (mac,) = push_ctx(tmp_path / "both", ha=True)
    card = poll(both)
    with txn(both.db):
        both.notifier.sender.enqueue(card["tag"], "item", CTX_NOW, level="active")
        both.notifier.push.enqueue(mac, card["tag"], "item", CTX_NOW, level="active")
        both.db.execute("UPDATE ha_queue SET next_at = next_at + 60")
        both.db.execute("UPDATE push_queue SET next_at = next_at + 60")
    both.notifier.at_start(CTX_NOW + 5)                     # on with the phone: each carrier's start
    assert [row["next_at"] for row in both.notifier.sender.queued()] == [CTX_NOW + 5]
    assert [row["next_at"] for row in both.notifier.push.queued()] == [CTX_NOW + 5]
    assert get_item(both.db, "pipe:ha-unsent:1") is not None


def test_while_home_assistant_is_not_on_no_decision_and_no_pump_reaches_it(tmp_path):
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    carded = poll(ctx)
    ha_due(ctx)                                             # a card on the phone and one on the Mac
    with txn(ctx.db):                                       # as an outage that Home Assistant's posts left open
        meta_set(ctx.db, "ha_outage", json.dumps({"open": True, "failed_at": CTX_NOW - 130, "ended_at": None}))
    revoke_device(ctx.db, ctx.cfg.ha.iphone, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    ha_step(ctx)                                            # the turning on, by push alone
    assert meta_get(ctx.db, "ha_outage") is None            # forgotten in a step that is on
    assert ctx.notifier.health(ctx.clock.now())["state"] == "off" and not ctx.notifier.sender.all_out(ctx.clock.now())
    was = len(posts)
    ha_step(ctx, 200)                                       # the group's window has ended
    items = ha_burst(ctx, 7, start=0x100)                   # five places, two joins
    ha_due(ctx)
    assert [notification(ctx.db, item["tag"])["result"] for item in items] == ["pushed"] * 5 + ["summarized"] * 2
    assert queue(ctx) == [] and meta_get(ctx.db, "ha_summary_owed") is None and len(posts) == was
    assert kinds(ctx)[-1][1:3] == ("summary", SUMMARY_TAG) and today(ctx) == 1 + 6         # five cards, one summary
    assert notification(ctx.db, carded["tag"])["result"] == "cleared"
    assert cards(ctx)[(mac, carded["tag"])] == ("sent", 1)
    ha_step(ctx, 14400); mark_still_open(ctx, carded["id"]); ha_step(ctx)
    assert kinds(ctx)[-1] == (mac, "item", carded["tag"], "active")                        # the Mac's own card again
    assert queue(ctx) == [] and len(posts) == was           # and none for Home Assistant, whose row reads `cleared`
    with txn(ctx.db):
        ctx.notifier.sender.enqueue(carded["tag"], "item", ctx.clock.now(), level="passive")
    assert run(ctx.notifier.sender.pump(ctx.clock.now())) == 0 and len(posts) == was and len(queue(ctx)) == 1


# The fix wave of the whole-branch review: a close that a turning on or a join must not lose.

def test_a_turning_on_never_loses_a_close_whose_line_was_still_queued(tmp_path, any_status):
    """P22: the Mac's replacement waits, unaccepted, when the iPhone's revocation turns the notifier on by push
    alone. The turning on drops the queue, and gives the close back to be taken at that step's own withdrawal."""
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    item = poll(ctx)
    ha_due(ctx)                                             # a card on the phone and one on the Mac
    fakepush.answer_with(ctx.cfg, 503)
    leave(ctx, item["id"]); ha_step(ctx)                    # the Mac's line is queued, and not accepted
    assert [row["what"] for row in ctx.notifier.push.queued(mac)] == ["replacement"]
    assert ctx.db.execute("SELECT closed_at FROM push_cards").fetchone()["closed_at"] == ctx.clock.now()
    revoke_device(ctx.db, ctx.cfg.ha.iphone, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    fakepush.answer_with(ctx.cfg, 201)
    ha_step(ctx, 5)                                         # the turning on, and the close taken again
    assert meta_get(ctx.db, "ha_on_device") == "push"
    assert kinds(ctx) == [(mac, "item", item["tag"], "active"), (mac, "replacement", item["tag"], "passive")]
    row = ctx.db.execute("SELECT result, count, closed_at FROM push_cards").fetchone()
    assert tuple(row) == ("replaced", 2, ctx.clock.now()) and ctx.notifier.push.queued() == []
    ha_step(ctx, 60); ha_step(ctx, 600)
    assert len(pushes(ctx)) == 2                            # once: the close is dealt with


def test_a_join_leaves_a_device_whose_own_card_stands_as_it_is(tmp_path):
    """M7: a chat that a declaration makes arrive again (`policy.arrive_again`) while its card stands on the Mac,
    in a mode that joins it. The Mac's row keeps its card, joins no summary for it, and is withdrawn at the close."""
    for n, ha in enumerate((True, False)):
        ctx, posts, (mac, pad) = push_ctx(tmp_path / str(n), ha=ha, browsers=2)
        item = poll(ctx)
        ha_due(ctx)                                         # a card on every carrier
        with txn(ctx.db):                                   # the iPad's subscription replaced: it has no card now
            ctx.db.execute("DELETE FROM push_cards WHERE device_id = ?", (pad,))
        day_count(ctx, 450)                                 # `health_only`: whatever falls due joins the summary
        decisions = int(meta_get(ctx.db, "notify_decision"))
        with txn(ctx.db):
            policy.arrive_again(ctx.db, item["id"], ctx.clock.now())
        ha_due(ctx)
        assert cards(ctx)[(mac, item["tag"])] == ("sent", 1) and cards(ctx)[(pad, item["tag"])] == ("summarized", 0)
        assert [kind for _, kind, _, _ in kinds(ctx, mac)] == ["item"]                 # no summary of the Mac's
        assert [kind for _, kind, _, _ in kinds(ctx, pad)] == ["item", "summary"]
        assert int(meta_get(ctx.db, "notify_decision")) == decisions + 1
        leave(ctx, item["id"]); ha_step(ctx); ha_step(ctx, 5)
        assert kinds(ctx, mac)[-1] == (mac, "replacement", item["tag"], "passive")
        assert [kind for _, kind, _, _ in kinds(ctx, pad)] == ["item", "summary"]      # which only joined: no line
        with txn(ctx.db):                                   # and where every device's card stands, no decision is taken
            ctx.notifier.sender.join(poll(ctx, item_id="qna:aaaaaaaaaaaa"), ctx.clock.now())
            taken = int(meta_get(ctx.db, "notify_decision"))
            ctx.db.execute("UPDATE push_cards SET result = 'sent', count = 1 WHERE tag = ?",
                           (get_item(ctx.db, "qna:aaaaaaaaaaaa")["tag"],))
            ctx.notifier.sender.join(get_item(ctx.db, "qna:aaaaaaaaaaaa"), ctx.clock.now())
        assert int(meta_get(ctx.db, "notify_decision")) == taken


def test_a_repage_takes_its_place_only_where_a_carrier_would_carry_it(tmp_path):
    """M12, with push alone: the one device that had the card has subscribed anew, so its card is gone and the
    item's `notified` reads `pushed`. The re-page has no carrier to follow and takes no place of the window."""
    ctx, _, (mac,) = push_ctx(tmp_path)
    stands, gone = poll(ctx), poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert {notification(ctx.db, item["tag"])["result"] for item in (stands, gone)} == {"pushed"}
    with txn(ctx.db):                                       # as a subscription put anew leaves the device: no card
        ctx.db.execute("DELETE FROM push_cards WHERE device_id = ? AND tag = ?", (mac, gone["tag"]))
    assert ctx.notifier.sender.follows(stands) == (False, [mac])
    assert ctx.notifier.sender.follows(gone) == (False, [])
    ha_step(ctx, 14400)
    sent, windows = len(pushes(ctx)), meta_get(ctx.db, "ha_windows")
    mark_still_open(ctx, gone["id"]); ha_step(ctx)
    assert meta_get(ctx.db, "ha_windows") == windows and ctx.notifier.push.queued() == [] and len(pushes(ctx)) == sent
    marks = dict(ctx.db.execute("SELECT item_id, still_open FROM ha_arrivals").fetchall())
    assert marks == {stands["id"]: 0, gone["id"]: 1}        # the mark's turn is dealt with, once, all the same
    mark_still_open(ctx, stands["id"]); ha_step(ctx)        # beside it, the card that stands: a place, and the push
    assert kinds(ctx)[sent:] == [(mac, "item", stands["tag"], "active")]
    assert [window["taken"] for window in json.loads(meta_get(ctx.db, "ha_windows")).values()] == [1]


def test_a_summary_owed_is_a_decision_of_its_own_which_counts_only_while_home_assistant_is_not_on(tmp_path):
    """M11: the summary that `health_only` held back stands for joins that were counted nowhere. With push alone it
    counts toward the day once, whatever the devices, as Home Assistant's owed summary counts as its one body."""
    for n, ha in enumerate((False, True)):
        ctx, _, (mac, pad) = push_ctx(tmp_path / str(n), ha=ha, browsers=2)
        sender = ctx.notifier.push
        day_count(ctx, 450)
        ha_burst(ctx, 1); ha_due(ctx)                       # no summary before it: each device's goes at once
        ha_burst(ctx, 2, start=0x100); ha_due(ctx)          # within the hour: owed, not queued
        assert set(json.loads(meta_get(ctx.db, "push_summary_owed"))) == {mac, pad} and sender.queued() == []
        decisions = int(meta_get(ctx.db, "notify_decision"))
        day_count(ctx, 450)
        ctx.clock.t += 3600
        sender.queue_owed(ctx.clock.now())
        assert {(row["device_id"], row["what"], row["decision"], row["counts"]) for row in sender.queued()} == {
            (mac, "summary", decisions + 1, int(not ha)), (pad, "summary", decisions + 1, int(not ha))}
        assert run(sender.pump(ctx.clock.now())) == 2
        assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 450 + (0 if ha else 1)
        sender.queue_owed(ctx.clock.now() + 3600)           # none owed: nothing taken
        assert int(meta_get(ctx.db, "notify_decision")) == decisions + 1


# M14 of the notifications' whole-branch review: two rules of C7.8 that no test held (its second is above, beside
# Home Assistant alone).

def test_a_turning_on_forgets_the_summaries_that_the_push_devices_were_owed(tmp_path):
    """Decision 12; C7.8: every turning on forgets the summaries the devices were owed (`meta.push_summary_owed`),
    so none goes, when its hour ends, for a join from before the turning on."""
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    day_count(ctx, 450)
    ha_burst(ctx, 1); ha_due(ctx)                           # `health_only`: the Mac's summary goes at once
    ha_burst(ctx, 1, start=0x100); ha_due(ctx)              # within its hour: owed, not queued
    assert json.loads(meta_get(ctx.db, "push_summary_owed")) == {mac: ctx.clock.now()}
    sent = len(pushes(ctx))
    revoke_device(ctx.db, ctx.cfg.ha.iphone, "terminal", ctx.clock.now(), ha_iphone=ctx.cfg.ha.iphone)
    ha_step(ctx)                                            # the turning on, by push alone
    assert meta_get(ctx.db, "ha_on_device") == "push" and meta_get(ctx.db, "push_summary_owed") is None
    day_count(ctx, 450)
    ha_step(ctx, 3600)                                      # the Mac's hour has ended, and both items still wait
    assert len(pushes(ctx)) == sent and ctx.notifier.push.queued() == []
    joined = ctx.db.execute("SELECT result FROM push_cards WHERE tag != ?", (SUMMARY_TAG,)).fetchall()
    assert [row["result"] for row in joined] == ["summarized"] * 2         # the rows stand: only what was owed is gone


def test_an_iphone_made_active_beside_a_subscription_is_a_turning_on(tmp_path, any_status):
    """C7.8: "an iPhone made active beside one" is a turning on, the direction that no test held. The notifier is on
    by push alone while the device that `ha_iphone` names is still pending; the terminal's confirmation makes it
    active while the gateway runs. What the Mac's queue held is dropped, what was in the stream never notifies, and
    from then on both carry."""
    ctx, posts, (mac,) = push_ctx(tmp_path)                 # on by push alone, as the last run left it
    phone = enrol_web(ctx, 7, "The phone", confirm=False)   # the phone's browser paired, and not yet confirmed
    ctx.cfg = replace(ctx.cfg, ha=HaConfig(host="127.0.0.1", secret_sha256=HA_SECRET_SHA256, user_id="devuser",
                                           watch_id="dev-watch", iphone=phone, webhook_pin=None, webhook_http=True))
    ctx.notifier = Notifier(ctx, parse_webhook("http://127.0.0.1:7445/api/webhook/" + "w" * 32),
                            post=accept_into(posts), push=ctx.notifier.push)               # gateway.toml names it
    ctx.notifier.at_start(ctx.clock.now())                  # a restart, on with `push` as before
    stands = poll(ctx)
    ha_due(ctx)                                             # a card on the Mac, and nothing for a phone not active
    assert ctx.notifier.on_device() == "push" and not ctx.notifier.ha_on() and posts == [] and queue(ctx) == []
    assert kinds(ctx) == [(mac, "item", stands["tag"], "active")]
    fakepush.answer_with(ctx.cfg, 503)
    unsent = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)                                             # the Mac's next card is queued, unaccepted
    waiting = poll(ctx, item_id="qna:bbbbbbbbbbbb")
    ha_step(ctx)                                            # and one more is noted, its 20 s not yet run
    assert [row["tag"] for row in ctx.notifier.push.queued(mac)] == [unsent["tag"]]
    assert arrivals(ctx)[waiting["id"]] == ("waiting", 0)
    confirm_pairing(ctx.db, phone, ctx.clock.now())         # confirmed at the terminal
    fakepush.answer_with(ctx.cfg, 201)
    ha_step(ctx)                                            # the turning on
    assert ctx.notifier.ha_on() and ctx.notifier.on_device() == phone == meta_get(ctx.db, "ha_on_device")
    assert meta_get(ctx.db, "ha_on_since") == repr(ctx.clock.now())
    assert ctx.notifier.push.queued() == [] and len(pushes(ctx)) == 1                      # the queue dropped, unsent
    assert arrivals(ctx)[waiting["id"]][0] == "settled"
    ha_step(ctx, 20); ha_step(ctx, 3600)
    assert posts == [] and queue(ctx) == [] and len(pushes(ctx)) == 1                      # none of them ever notifies
    assert cards(ctx) == {(mac, stands["tag"]): ("sent", 1)}                               # the Mac's card stands
    new = poll(ctx, item_id="qna:cccccccccccc")
    ha_due(ctx)                                             # what arrives from then on goes by both
    assert ha_cards(posts) == [(new["tag"], "active")] and kinds(ctx)[-1] == (mac, "item", new["tag"], "active")
    leave(ctx, stands["id"]); ha_step(ctx)                  # and the Mac's own card is withdrawn at its close
    assert kinds(ctx)[-1] == (mac, "replacement", stands["tag"], "passive") and len(posts) == 1
