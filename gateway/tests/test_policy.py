"""The notifier's loop and the policy (design §9.1, §9.2, §12.11; C7.7, C7.8; CC-57, CC-64). Its first part: which
items notify, the 20 s debounce, presence, what turning the notifier on does to what waited, and the notifier's
health. Its second: a group's window and its five places, the summary of the items that get no notification of their
own, and the day's modes. Each test stands on `ha_ctx`: a development context of the fixture fleet with an enrolled
iPhone and a notifier whose posts are recorded in `posts`, and time is the context's clock, moved by `step`."""
import asyncio
import json
import logging
from dataclasses import replace
from functools import partial

import pytest

from agent_inbox.clock import ts
from agent_inbox.health import NOTIFIER_OFF, Notices
from agent_inbox.lifecycle import close
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.policy import (DEBOUNCE_S, HEALTH_ONLY_GAP_S, PLACES, PRESENCE_S, SUMMARY_GAP_S, WINDOW_S,
                                       level_of, present, take_place)
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.store import get_item, meta_get, meta_set, notification, put_item, txn
from tests.helpers import ARES, NIX, contract_blocks, ha_burst, ha_ctx, ha_due, ha_step, poll, run, until

D1 = json.loads(contract_blocks("1.7")[0])


async def refuse(body):
    raise NotAccepted("connect")


def test_which_items_notify():
    d1 = json.loads(contract_blocks("1.7")[0])
    assert level_of(d1) == "blocking"
    assert level_of({**d1, "blocking": {"value": False, "how": None, "blocks": None}}) is None
    assert level_of({**d1, "kind": "notice"}) is None and level_of({**d1, "kind": "chat"}) == "blocking"
    assert level_of({**d1, "stream": None}) is None
    health = {**d1, "kind": "notice", "blocking": {"value": False, "how": None, "blocks": None},
              "time_sensitive": {"value": True, "how": "health"}}
    assert level_of({**health, "id": "pipe:scanner-silent:1"}) == "time-sensitive"
    assert level_of({**health, "id": "pipe:ha-refused:2"}) == "time-sensitive"
    assert level_of({**health, "id": "pipe:ha-down:3"}) is None             # it cannot carry word of its own failure


def test_an_item_notifies_20_s_after_the_store_first_holds_it(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); step(19)
    assert posts == [] and ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "waiting"
    step(1)
    assert len(posts) == 1 and posts[0]["tag"] == item["tag"] and posts[0]["level"] == "active"
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"
    step(60); step(3600)
    assert len(posts) == 1                                                  # an item notifies once


def test_an_item_that_resolves_within_20_s_never_notifies(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); step(19)
    with txn(ctx.db):
        put_item(ctx.db, close(item, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz), ctx.clock.now(),
                 ctx.tag_key)
    step(1); step(30)
    assert posts == [] and get_item(ctx.db, item["id"])["notified"] is None and ctx.notifier.sender.queued() == []


def test_presence_holds_a_blocking_item_and_never_a_time_sensitive_one(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx, asker={**D1["asker"], "session_id": ARES})
    touched = lambda dt: {"foreground": True, "touched_at": ts(ctx.clock.now() + dt)}
    ctx.presence["7c1e2b9a40d3"] = touched(0)
    step(); step(20)
    assert posts == [] and ctx.db.execute("SELECT held FROM ha_arrivals").fetchone()["held"] == 1
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2)                    # a time-sensitive notice, John still present
    ctx.presence["7c1e2b9a40d3"] = touched(0)
    step(); step(20)
    assert [p["level"] for p in posts] == ["time-sensitive"]
    step(41)                                                                # 61 s after the touch: presence has lapsed
    assert [p["tag"] for p in posts][-1] == item["tag"] and len(posts) == 2
    assert present(ctx, item, ctx.clock.now()) is False
    ctx.presence["7c1e2b9a40d3"] = {"foreground": False, "touched_at": ts(ctx.clock.now())}
    assert present(ctx, item, ctx.clock.now()) is False                     # an app left open does not count


def test_a_viewer_at_the_items_session_is_presence(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    item = poll(ctx, asker={**D1["asker"], "session_id": ARES})
    session = ctx.catalog.session(ARES)
    monkeypatch.setattr(ctx.catalog, "session", lambda sid: replace(session, viewer_activity=(ctx.clock.now() - 59,)))
    assert present(ctx, item, ctx.clock.now()) and not present(ctx, item, ctx.clock.now() + 2)


def test_nothing_already_in_the_stream_notifies_when_the_notifier_turns_on(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = 'ha_on_since'")       # as at a first start with the keys written
    old = poll(ctx)
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    step(); step(30)
    assert posts == [] and meta_get(ctx.db, "ha_on_since") is not None
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_arrivals")} == {"settled"}
    new = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    step(); step(20)
    assert [p["tag"] for p in posts] == [new["tag"]] and get_item(ctx.db, old["id"])["notified"] is None


def test_a_debounce_that_ran_out_while_the_gateway_was_stopped_falls_due_at_the_start(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); step(5)
    again = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)   # a restart: the store is all it has
    ctx.notifier = again
    ctx.clock.t += 600
    again.at_start(ctx.clock.now())
    run(again.step())
    assert [p["tag"] for p in posts] == [item["tag"]]
    assert get_item(ctx.db, "pipe:ha-unsent:1") is None                     # a pending debounce is no row of the queue


def test_the_notifier_is_off_while_the_iphone_is_not_an_active_ios_device(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    poll(ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    step(); step(30)
    assert not ctx.notifier.on() and posts == [] and ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0] == 0
    assert meta_get(ctx.db, "ha_on_since") is None
    assert ctx.notifier.health(ctx.clock.now()) == {"state": "off", "since": None, "sent_today": 0, "limit": 500,
                                                    "mode": "normal"}
    prod, _ = ha_ctx(tmp_path / "prod", env="prod")
    with txn(prod.db):
        prod.db.execute("UPDATE devices SET platform = 'simulator' WHERE device_id = ?", (prod.cfg.ha.iphone,))
    assert not prod.notifier.on()                                           # production takes `ios` alone


def test_the_composed_body_issues_its_nonces_at_the_attempt_and_voids_the_tags_earlier_ones(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    ctx.notifier.sender.post = refuse
    step(); step(20); step(5)                                               # two attempts, two bodies
    rows = ctx.db.execute("SELECT state, COUNT(*) AS n FROM ha_nonces WHERE tag = ? GROUP BY state", (item["tag"],))
    assert {r["state"]: r["n"] for r in rows} == {"void": 3, "unused": 3}


def test_ha_ctx_lets_the_launcher_be_called(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    assert ctx.cfg.tmux_tmpdir.is_dir()                                     # else call_launcher runs nothing in development
    prod, _ = ha_ctx(tmp_path / "prod", env="prod")
    assert prod.cfg.tmux_tmpdir is None                                     # production has none to make


def test_a_waiting_row_from_before_the_notifier_went_off_never_falls_due(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    poll(ctx)
    step()
    assert ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "waiting"
    def iphone(state):
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET state = ? WHERE device_id = ?", (state, ctx.cfg.ha.iphone))
    iphone("revoked"); step()                                               # off: the moment it was on is forgotten
    assert meta_get(ctx.db, "ha_on_since") is None
    iphone("active"); step(); step(30)                                      # on again: what waited never falls due
    assert posts == [] and ctx.db.execute("SELECT state FROM ha_arrivals").fetchone()["state"] == "settled"


# The policy's second part (Task 8a): the windows and their places, the summary, and the modes.

@pytest.mark.parametrize("n, own, joined", [(1, ["active"], 0), (5, ["active"] + ["passive"] * 4, 0),
                                            (6, ["active"] + ["passive"] * 4, 1), (12, ["active"] + ["passive"] * 4, 7)])
def test_a_burst_takes_five_places_and_the_rest_join_one_summary(tmp_path, n, own, joined):
    ctx, posts = ha_ctx(tmp_path)
    burst, due = partial(ha_burst, ctx), partial(ha_due, ctx)
    items = burst(n)
    due()
    cards = [p for p in posts if p["tag"] != "52594a91128aeb51"]
    assert [p["level"] for p in cards] == own
    assert [p["tag"] for p in cards] == [i["tag"] for i in sorted(items, key=lambda i: (i["since"], i["id"]))[:5]]
    summaries = [p for p in posts if p["tag"] == "52594a91128aeb51"]
    assert len(summaries) == (1 if joined else 0)
    if joined:
        word = "1 blocking item" if joined == 1 else f"{joined} blocking items"
        assert (summaries[0]["body"], summaries[0]["level"]) == (f"{word} from hera", "active")
        rows = ctx.db.execute("SELECT level, buttons, count, result, last_at FROM notifications WHERE result = 'summarized'")
        assert [tuple(r) for r in rows] == [(None, "[]", 0, "summarized", None)] * joined


def test_a_window_is_a_groups_own_and_lasts_180_s_from_its_first_place(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    burst(1, ARES); burst(1, NIX, start=100)
    due()                                                                  # both fall due together: a window each
    assert [p["level"] for p in posts] == ["active", "active"]
    step(139); burst(1, ARES, start=200); step(); step(20)                 # falls due 159 s into ARES's window
    assert posts[-1]["level"] == "passive"
    step(2); burst(1, ARES, start=300); step(); step(20)                   # falls due 181 s after it opened
    assert posts[-1]["level"] == "active" and len(posts) == 4              # a new window's first place


def test_a_time_sensitive_item_takes_no_place_and_never_joins(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    burst, due = partial(ha_burst, ctx), partial(ha_due, ctx)
    burst(5); Notices(ctx).once("reconcile", ctx.clock.now(), n=2)
    due()
    assert sorted(p["level"] for p in posts) == ["active"] + ["passive"] * 4 + ["time-sensitive"]


def test_from_300_a_window_holds_one_card_and_from_450_only_the_hourly_summary(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 300}))
    burst(3); due()
    assert [(p["tag"] == "52594a91128aeb51", p["level"]) for p in posts] == [(False, "active"), (True, "active")]
    assert posts[1]["body"] == "2 blocking items from hera"
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 450}))
    del posts[:]
    burst(2, start=50); due()
    assert posts == []                                                      # a summary went under 3,600 s ago: one is owed
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2); due()
    assert [p["level"] for p in posts] == ["time-sensitive"]                # what the limit is kept for
    step(3600)
    assert posts[-1]["tag"] == "52594a91128aeb51" and posts[-1]["body"] == "4 blocking items from hera"


def test_the_summary_names_a_host_only_when_all_share_it_and_none_is_positrons(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 450}))
    poll(ctx, item_id="qna:aaaaaaaaaaa1"); poll(ctx, item_id="qna:aaaaaaaaaaa2")
    due()
    assert posts[-1]["body"] == "2 blocking items from hera"
    poll(ctx, item_id="qna:aaaaaaaaaaa3", asker={**D1["asker"], "host": "clio"}); due(); step(3600)
    assert posts[-1]["body"] == "3 blocking items"                          # two hosts: none is named


def test_a_positron_item_in_the_summary_names_no_host(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    due = partial(ha_due, ctx)
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 450}))
    poll(ctx, positron=True); due()
    assert posts[-1]["body"] == "1 blocking item" and posts[-1]["title"] == "Agent inbox"


def test_the_summary_is_cleared_when_none_of_its_items_is_left(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    items = burst(6); due()
    joined = get_item(ctx.db, ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchone()[0])
    with txn(ctx.db):
        put_item(ctx.db, close(joined, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz),
                 ctx.clock.now(), ctx.tag_key)
    step()
    assert posts[-1] == {"v": 1, "op": "clear", "tag": "52594a91128aeb51"}


# Beyond the brief: the rest of the arrivals' rules, the notices in the loop, the step while the notifier is off, the
# composer's drop, the loop itself, and the helpers `ha_due` and `ha_burst`.

def arrivals(ctx):
    """The rows of `ha_arrivals` as `{item_id: (state, held)}`."""
    return {r["item_id"]: (r["state"], r["held"]) for r in ctx.db.execute("SELECT * FROM ha_arrivals")}


def records(ctx):
    """The `ha-notify` records of the audit as `(tag, result, nonces)`, oldest first."""
    rows = ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify' ORDER BY seq")
    return [(body["tag"], body["result"], len(body["nonces"])) for body in (json.loads(r["body"]) for r in rows)]


def test_the_numbers_are_c7_8s():
    assert (DEBOUNCE_S, PRESENCE_S, Notifier.STEP_S) == (20.0, 60.0, 1.0)


def test_items_that_fall_due_together_are_posted_in_the_order_of_their_since_then_their_id(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    late = poll(ctx, item_id="qna:000000000009", since=ts(ctx.clock.now() - 10))
    early = poll(ctx, item_id="qna:00000000000a", since=ts(ctx.clock.now() - 30))  # stored second, asked first
    ha_due(ctx)
    assert [p["tag"] for p in posts] == [early["tag"], late["tag"]]
    del posts[:]
    burst = ha_burst(ctx, 3, start=0x20)                                    # one `since`: the ids decide
    assert [(item["id"], item["asker"]["session_id"]) for item in burst] == [
        ("qna:000000000020", ARES), ("qna:000000000021", ARES), ("qna:000000000022", ARES)]
    ha_due(ctx)
    assert [p["tag"] for p in posts] == [item["tag"] for item in burst]


def test_the_20_s_run_from_the_moment_an_item_is_first_one_that_notifies(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    quiet = poll(ctx, blocking={"value": False, "how": None, "blocks": None})
    step(); step(100)
    assert arrivals(ctx) == {} and posts == []                              # in the stream, and not one that notifies
    with txn(ctx.db):
        put_item(ctx.db, {**quiet, "blocking": D1["blocking"]}, ctx.clock.now(), ctx.tag_key)
    step(); step(19)
    assert arrivals(ctx) == {quiet["id"]: ("waiting", 0)} and posts == []
    step(1)
    assert [p["tag"] for p in posts] == [quiet["tag"]]


def test_a_waiting_item_that_notifies_no_longer_is_settled_with_nothing_sent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); step(5)
    with txn(ctx.db):
        put_item(ctx.db, {**item, "blocking": {"value": False, "how": None, "blocks": None}}, ctx.clock.now(),
                 ctx.tag_key)
    step()
    assert arrivals(ctx) == {item["id"]: ("settled", 0)}
    with txn(ctx.db):
        put_item(ctx.db, {**item, "blocking": D1["blocking"]}, ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert posts == [] and ctx.notifier.sender.queued() == []               # its one arrival is spent


def test_an_item_that_comes_back_into_the_stream_gets_nothing_more(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    ha_due(ctx)
    assert len(posts) == 1
    notified = get_item(ctx.db, item["id"])
    with txn(ctx.db):
        put_item(ctx.db, close(notified, "marked_read", "marked_read", ctx.clock.now(), ctx.cfg.tz), ctx.clock.now(),
                 ctx.tag_key)
    step(5)
    with txn(ctx.db):                                                       # Mark read's 4 hours are over
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "open", "stream": "blocking", "reason": None},
                 ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert get_item(ctx.db, item["id"])["stream"] == "blocking" and len(posts) == 1


def test_a_touch_ahead_of_the_clock_and_a_report_without_a_touch_are_no_presence(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    item = poll(ctx)
    now = ctx.clock.now()
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": ts(now + 59)}
    assert present(ctx, item, now)                                          # a clock a little ahead is a touch still
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": ts(now + 60)}
    assert not present(ctx, item, now)                                      # a bad clock holds nothing back for good
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": None}
    assert not present(ctx, item, now)
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": ts(now - 59.999)}
    assert present(ctx, {**item, "asker": {**item["asker"], "session_id": None}}, now)  # the app, whatever the session
    ctx.catalog = None
    assert present(ctx, item, now)


def test_an_ha_down_notice_is_never_noted_or_sent_and_the_other_notices_are(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    ctx.notifier.sender.note_failed_report(ctx.clock.now())
    step()                                                                  # the step's upkeep opens `ha-down`
    down = get_item(ctx.db, "pipe:ha-down:1")
    assert down["stream"] is not None and down["time_sensitive"]["value"] is True
    assert ctx.notifier.health(ctx.clock.now())["state"] == "down"
    unsent = Notices(ctx).once("ha-unsent", ctx.clock.now(), n=2)
    step(); step(20)
    assert arrivals(ctx) == {unsent["id"]: ("settled", 0)}
    assert [(p["tag"], p["level"]) for p in posts] == [(unsent["tag"], "time-sensitive")]
    step(580)                                                               # 600 s after the report: the episode ends
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared"
    assert ctx.notifier.health(ctx.clock.now())["state"] == "ok"


def test_a_step_that_is_off_keeps_ha_down_up_to_date_and_the_health_stays_off(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    ctx.notifier.sender.note_failed_report(ctx.clock.now())
    step()
    assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None         # a report's `ha-down` opens while off too
    assert ctx.notifier.health(ctx.clock.now()) == NOTIFIER_OFF and arrivals(ctx) == {}
    step(600)
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared" and posts == []


def test_the_notifier_is_off_with_no_configuration_and_for_a_device_the_roster_lacks(tmp_path):
    ctx, posts = ha_ctx(tmp_path, iphone="0123456789ab")                    # no device of the roster
    assert not ctx.notifier.on()
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=ctx.db.execute("SELECT device_id FROM devices")
                                          .fetchone()["device_id"]))
    assert ctx.notifier.on()
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET platform = 'simulator'")
    assert ctx.notifier.on()                                                # development takes the Simulator's iPhone
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET platform = 'ipados'")
    assert not ctx.notifier.on()
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET platform = 'ios', state = 'pending'")
    assert not ctx.notifier.on()
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'active'")
    ctx.cfg = replace(ctx.cfg, ha=None)
    assert not ctx.notifier.on() and ctx.notifier.health(ctx.clock.now()) == NOTIFIER_OFF


def test_a_queued_notification_whose_item_has_left_the_stream_is_dropped_with_no_nonce_issued(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    ctx.notifier.sender.post = refuse
    step(); step(20)                                                        # due, composed once, refused
    assert records(ctx) == [] and ctx.db.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 3
    with txn(ctx.db):
        put_item(ctx.db, close(item, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz),
                 ctx.clock.now(), ctx.tag_key)
    step(5)
    assert ctx.notifier.sender.queued() == [] and records(ctx) == [(item["tag"], "dropped", 0)]
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 3  # none for a body that was not made
    assert get_item(ctx.db, item["id"])["notified"] is None


def test_an_accepted_body_is_audited_with_the_hashes_of_the_nonces_it_carries(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    item = poll(ctx)
    ha_due(ctx)
    (record,) = [json.loads(r["body"]) for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-notify'")]
    kept = {r["hash"] for r in ctx.db.execute("SELECT hash FROM ha_nonces WHERE tag = ? AND state = 'unused'",
                                              (item["tag"],))}
    assert set(record["nonces"]) == kept and len(kept) == 3 and record["result"] == "sent"
    assert get_item(ctx.db, item["id"])["notified"]["buttons"] == ["1", "2", "3", "open"]


def test_without_a_post_of_its_own_the_notifier_posts_to_its_webhook(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    called = []

    async def post(hook, ha, body):
        called.append((hook, ha, body))

    monkeypatch.setattr("agent_inbox.notify.webhook.post", post)
    run(Notifier(ctx, ctx.notifier.hook).sender.post(b"{}"))
    assert called == [(ctx.notifier.hook, ctx.cfg.ha, b"{}")] and posts == []


def test_the_loop_steps_at_each_word_on_the_bus_and_goes_on_after_a_step_that_fails(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts = ha_ctx(tmp_path)
    notifier = ctx.notifier
    notifier.STEP_S = 3600.0                                                # so that only a word, or the stop, ends a wait
    steps, whole_step = [], notifier.step

    async def step(now=None):
        steps.append(ctx.clock.now())
        if len(steps) == 2:
            raise RuntimeError("the text of an error is never logged")
        await whole_step(now)

    notifier.step = step

    async def at_each_word(done):
        """Say a word on the bus at each look, until `done()`."""
        await until(lambda: ctx.bus.notify() or done(), timeout=60)

    async def main():
        stop = asyncio.Event()
        loop = asyncio.create_task(notifier.run(stop))
        await until(lambda: len(steps) == 1, timeout=60)                    # the first step waits for nothing
        item = poll(ctx)
        await at_each_word(lambda: len(steps) >= 2)                         # the step that fails
        await at_each_word(lambda: arrivals(ctx) == {item["id"]: ("waiting", 0)})  # and the next one runs
        stop.set()
        await asyncio.wait_for(loop, 60)

    run(main())
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    failed = [{k: v for k, v in line.items() if k != "at"} for line in lines if line["event"] == "notifier.step_failed"]
    assert failed == [{"event": "notifier.step_failed", "error": "runtimeerror"}]


def test_the_stop_ends_the_loops_wait_at_once(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ctx.notifier.STEP_S = 3600.0
    steps, whole_step = [], ctx.notifier.step

    async def step(now=None):
        await whole_step(now)
        steps.append(ctx.clock.now())

    ctx.notifier.step = step

    async def main():
        stop = asyncio.Event()
        loop = asyncio.create_task(ctx.notifier.run(stop))
        await until(lambda: steps, timeout=60)                              # its first step done, it waits: no word comes
        stop.set()
        await asyncio.wait_for(loop, 60)                                    # with 3,600 s of its wait left

    run(main())
    assert len(steps) == 1


# Beyond the brief, for the policy's second part: the numbers, `take_place` by itself, a place that is not given
# again, what a restart keeps, the summary's level, the summary that is owed, a clear that a join overtakes, and
# what a join writes.

SUMMARY_TAG = "52594a91128aeb51"  # the summary's tag under the test key (C12's H1)


def day_count(ctx, n):
    """Make `n` the count of the bodies accepted on the clock's UTC day, which gives the mode (C7.8)."""
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": n}))


def leave(ctx, item_id):
    """The item answered in its pane: out of the unread stream."""
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, item_id), "resolved_elsewhere", "answered_in_pane", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)


def summaries(posts):
    """The summaries among `posts` as `(body, level)`, in the order posted."""
    return [(p["body"], p["level"]) for p in posts if p["tag"] == SUMMARY_TAG and p["op"] == "notify"]


def test_the_numbers_of_the_window_and_the_summary_are_c7_8s():
    assert (WINDOW_S, PLACES, SUMMARY_GAP_S, HEALTH_ONLY_GAP_S) == (180.0, 5, 180.0, 3600.0)


def test_take_place_gives_each_place_once_and_keeps_only_the_windows_still_open(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    db, t = ctx.db, ctx.clock.now()
    windows = lambda: json.loads(meta_get(db, "ha_windows"))
    assert meta_get(db, "ha_windows") is None
    assert [take_place(db, "a", t + i, mode="normal") for i in range(7)] == ["active"] + ["passive"] * 4 + [None] * 2
    assert windows() == {"a": {"opened_at": t, "taken": 5}}
    assert take_place(db, "b", t + 100, mode="summaries") == "active"
    assert take_place(db, "b", t + 101, mode="summaries") is None           # the mode's one place
    assert take_place(db, "b", t + 102, mode="normal") == "passive"         # the same window, in the mode `normal`
    assert take_place(db, "a", t + 179.5, mode="normal") is None            # a's window, still open and taken
    assert take_place(db, "a", t + 180, mode="normal") == "active"          # 180 s after it opened: a's next window
    assert windows() == {"a": {"opened_at": t + 180, "taken": 1}, "b": {"opened_at": t + 100, "taken": 2}}
    assert take_place(db, "c", t + 280, mode="normal") == "active"
    assert windows() == {"a": {"opened_at": t + 180, "taken": 1}, "c": {"opened_at": t + 280, "taken": 1}}


def test_a_place_whose_post_was_dropped_is_not_given_again(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    accept, ctx.notifier.sender.post = ctx.notifier.sender.post, refuse
    (first,) = burst(1)
    due()                                                                   # the window's first place, never posted
    assert [(r["what"], r["level"]) for r in ctx.notifier.sender.queued()] == [("item", "active")]
    leave(ctx, first["id"])
    step(5)
    assert ctx.notifier.sender.queued() == [] and posts == []
    ctx.notifier.sender.post = accept
    burst(1, start=10); due()
    assert [p["level"] for p in posts] == ["passive"]                       # the second place of the same window


def test_the_windows_and_the_summary_owed_outlast_a_restart(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    burst, due = partial(ha_burst, ctx), partial(ha_due, ctx)
    burst(1); due()
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)   # a restart: the store is all
    burst(1, start=10); due()
    assert [p["level"] for p in posts] == ["active", "passive"]
    day_count(ctx, 450)
    burst(1, start=20); due()                                               # the first summary goes at once
    burst(1, start=30); due()                                               # the next is owed
    assert summaries(posts) == [("1 blocking item from hera", "active")]
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)
    ha_step(ctx, 3600)
    assert summaries(posts)[1:] == [("2 blocking items from hera", "active")]


def test_the_summary_is_passive_within_180_s_of_the_one_that_stands_and_active_otherwise(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    burst(6); due()                                                         # the summary goes as the window opens
    step(139); burst(1, start=100); step(); step(20)                        # a join 159 s after it, the window full
    assert summaries(posts) == [("1 blocking item from hera", "active"), ("2 blocking items from hera", "passive")]
    day_count(ctx, 300)
    step(160); burst(2, start=200); step(); step(20)                        # a join 180 s after the last summary
    assert summaries(posts)[2:] == [("3 blocking items from hera", "active")]
    for row in ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchall():
        leave(ctx, row["item_id"])
    step()
    assert posts[-1] == {"v": 1, "op": "clear", "tag": SUMMARY_TAG}
    assert notification(ctx.db, SUMMARY_TAG)["result"] == "cleared"
    burst(1, start=300); due()                                              # a join 20 s after it, and none stands
    assert summaries(posts)[3:] == [("1 blocking item from hera", "active")]
    step(60)
    assert [p["op"] for p in posts].count("clear") == 1                     # a summary is cleared once


def test_an_owed_summary_goes_when_the_3600_s_end_and_only_for_an_item_still_in_the_stream(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    day_count(ctx, 450)
    poll(ctx, item_id="qna:aaaaaaaaaaa1"); due()                            # no summary before it: it goes at once
    assert summaries(posts) == [("1 blocking item from hera", "active")] and meta_get(ctx.db, "ha_summary_owed") is None
    assert meta_get(ctx.db, "ha_windows") is None                           # the mode's join opens no window
    poll(ctx, item_id="qna:aaaaaaaaaaa2"); due()
    assert len(posts) == 1 and meta_get(ctx.db, "ha_summary_owed") == repr(ctx.clock.now())
    poll(ctx, item_id="qna:aaaaaaaaaaa3"); due()
    assert len(posts) == 1 and meta_get(ctx.db, "ha_summary_owed") == repr(ctx.clock.now() - 20)   # since the first
    step(3559)                                                              # 3,599 s after the summary was accepted
    assert len(posts) == 1 and ctx.notifier.sender.queued() == []
    step(1)
    assert summaries(posts)[1:] == [("3 blocking items from hera", "active")]
    assert meta_get(ctx.db, "ha_summary_owed") is None
    poll(ctx, item_id="qna:aaaaaaaaaaa4"); due()                            # owed again
    leave(ctx, "qna:aaaaaaaaaaa4")
    step(3600)
    assert len(posts) == 2 and meta_get(ctx.db, "ha_summary_owed") is None  # the one that joined meanwhile has left
    assert ctx.notifier.sender.queued() == []


def test_a_summary_posted_for_a_join_is_the_one_that_was_owed(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    day_count(ctx, 450)
    poll(ctx, item_id="qna:aaaaaaaaaaa1"); due()
    poll(ctx, item_id="qna:aaaaaaaaaaa2"); due()
    assert len(posts) == 1 and meta_get(ctx.db, "ha_summary_owed") is not None
    day_count(ctx, 0)                                                       # as at midnight UTC: the mode `normal` again
    ha_burst(ctx, 6, start=100); due()                                      # five cards, and a join that posts at once
    assert summaries(posts)[1:] == [("3 blocking items from hera", "passive")]
    assert meta_get(ctx.db, "ha_summary_owed") is None
    step(3600)
    assert len(summaries(posts)) == 2                                       # and none follows it when the hour ends


def test_a_clear_that_a_join_overtakes_is_dropped_and_the_summary_stays_on_the_phone(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    burst(6); due()                                                         # a summary stands on the phone
    accept, ctx.notifier.sender.post = ctx.notifier.sender.post, refuse
    burst(1, start=100); due()                                              # a join: its summary is refused
    for row in ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchall():
        leave(ctx, row["item_id"])
    step(); step()                                                          # none is left: the clear is queued, once
    assert [(r["what"], r["tag"]) for r in ctx.notifier.sender.queued()] == [("summary", SUMMARY_TAG),
                                                                             ("clear", SUMMARY_TAG)]
    (late,) = burst(1, start=200); step()
    ctx.notifier.sender.post = accept
    del posts[:]
    step(20)                                                                # the window is full: the item joins
    assert summaries(posts) == [("1 blocking item from hera", "passive")] and len(posts) == 1
    assert records(ctx)[-2:] == [(SUMMARY_TAG, "sent", 0), (SUMMARY_TAG, "dropped", 0)]
    assert notification(ctx.db, SUMMARY_TAG)["result"] == "sent" and ctx.notifier.sender.queued() == []
    leave(ctx, late["id"])
    step()
    assert posts[-1] == {"v": 1, "op": "clear", "tag": SUMMARY_TAG}         # none is left now: this clear goes


def test_a_queued_summary_is_dropped_when_none_of_its_items_is_left(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    ctx.notifier.sender.post = refuse
    day_count(ctx, 450)
    (item,) = burst(1); due()                                               # joined; its summary is refused
    assert [r["what"] for r in ctx.notifier.sender.queued()] == ["summary"]
    leave(ctx, item["id"])
    step(5)
    assert ctx.notifier.sender.queued() == [] and records(ctx) == [(SUMMARY_TAG, "dropped", 0)]
    assert notification(ctx.db, SUMMARY_TAG) is None                        # none was accepted: nothing to clear


def test_a_join_writes_the_items_notified_and_is_a_word_on_the_bus(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    ctx.notifier.sender.post = refuse                                       # so that no accepted post is the word
    day_count(ctx, 450)
    item = poll(ctx)
    ha_step(ctx)
    words = []
    monkeypatch.setattr(ctx.bus, "notify", lambda: words.append(ctx.clock.now()))
    ha_step(ctx, 20)
    stored = get_item(ctx.db, item["id"])
    assert stored["notified"] == {"level": None, "buttons": [], "first_at": ts(ctx.clock.now()), "last_at": None,
                                  "count": 0, "result": "summarized", "cleared_at": None}
    assert stored["rev"] == item["rev"] + 1 and words == [ctx.clock.now()]
    assert arrivals(ctx) == {item["id"]: ("settled", 0)}
    ha_step(ctx, 60)
    assert get_item(ctx.db, item["id"])["rev"] == stored["rev"] and len(words) == 1   # it joins once
