"""The notifier's loop and the policy (design §9.1, §9.2, §12.11; C7.7, C7.8; CC-57, CC-64). Its first part: which
items notify, the 20 s debounce, presence, what turning the notifier on does to what waited, and the notifier's
health. Its second: a group's window and its five places, the summary of the items that get no notification of their
own, and the day's modes. Its third: the outages, Home Assistant's, a host's and the scanner's, whose items arrive as
one summary; the steward's re-page; and the fresh card of an item that changed under its own. Each test stands on
`ha_ctx`: a development context of the fixture fleet with an enrolled iPhone and a notifier whose posts are recorded
in `posts`, and time is the context's clock, moved by `step`."""
import asyncio
import json
import logging
from dataclasses import replace
from functools import partial

import pytest

from agent_inbox.clock import ts
from agent_inbox.health import NOTIFIER_OFF, Notices
from agent_inbox.lifecycle import close, reopen, stream_of
from agent_inbox.notify import compose, policy
from agent_inbox.notify.notifier import Notifier, settle_unconfigured
from agent_inbox.notify.policy import (DEBOUNCE_S, HEALTH_ONLY_GAP_S, PLACES, PRESENCE_S, RETURN_S, SUMMARY_GAP_S,
                                       WINDOW_S, arrive_again, concerned, level_of, present, take_place)
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.pairing import revoke_device
from agent_inbox.readers.catalog import HostState
from agent_inbox.receipts import new_receipt
from agent_inbox.store import get_item, meta_get, meta_set, notification, put_item, txn
from agent_inbox.vocab import REPLACEMENTS
from agent_inbox.vocab import line as vocab_line
from tests.helpers import (ARES, NIX, blocking_chat, contract_blocks, enrol, enrol_web, ha_answer_row,
                           ha_burst, ha_ctx, ha_due, ha_reply_row, ha_step, poll, run, until, accept_into)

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
    assert level_of({**health, "id": "pipe:ha-down:3"}, ()) == "time-sensitive"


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
    Notices(ctx).once("host-clio", ctx.clock.now(), host="clio", n=2)                    # a time-sensitive notice, John still present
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
    Notices(ctx).once("host-clio", ctx.clock.now(), host="clio", n=2)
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
    again = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.ha.post)   # a restart: the store is all it has
    ctx.notifier = again
    ctx.clock.t += 600
    again.at_start(ctx.clock.now())
    run(again.step())
    assert [p["tag"] for p in posts] == [item["tag"]]
    assert get_item(ctx.db, "pipe:ha-unsent:1") is None                     # a pending debounce is no row of the queue


def test_the_notifier_is_off_while_the_iphone_is_not_an_active_device(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    poll(ctx)
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (ctx.cfg.ha.iphone,))
    step(); step(30)
    assert not ctx.notifier.on() and posts == [] and ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0] == 0
    assert meta_get(ctx.db, "ha_on_since") is None
    assert ctx.notifier.health(ctx.clock.now()) == {"state": "off", "since": None, "sent_today": 0, "limit": 500,
                                                    "mode": "normal", "device": None,
                                                    "push": {"state": "off", "devices": 0}}
    prod, _ = ha_ctx(tmp_path / "prod", env="prod")
    with txn(prod.db):
        prod.db.execute("UPDATE devices SET platform = 'simulator' WHERE device_id = ?", (prod.cfg.ha.iphone,))
    assert prod.notifier.on()                                               # the platform is not asked (C7.7)


def test_health_names_the_device_that_ha_iphone_names_and_is_null_in_three_cases(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    health = lambda: ctx.notifier.health(ctx.clock.now())
    assert health()["device"] == "iPhone"                   # the roster's name of it, as `enrol` paired it
    phone = enrol_web(ctx, 4, "Phone Safari")
    named = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=phone))
    ctx.cfg = named
    assert health()["device"] == "Phone Safari"             # the terminal's name, whatever the platform
    assert set(health()) == {"state", "since", "sent_today", "limit", "mode", "device", "push"}   # nothing else of it
    assert phone not in json.dumps(health())
    for state in ("pending", "revoked"):                    # 1: the device it names is not active
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET state = ? WHERE device_id = ?", (state, phone))
        assert health() == NOTIFIER_OFF and health()["device"] is None
    ctx.cfg = replace(named, ha=replace(named.ha, iphone="0123456789ab"))
    assert health()["device"] is None                       # 2: the key names no device, the first iPhone active still
    ctx.cfg = replace(named, ha=None)
    assert health()["device"] is None and NOTIFIER_OFF["device"] is None                   # 3: no configuration


@pytest.mark.parametrize("platform", ["ios", "ipados", "macos", "simulator", "web"])
def test_the_iphone_is_any_active_device_whatever_its_platform(tmp_path, platform):
    for env in ("dev", "prod"):
        ctx, _ = ha_ctx(tmp_path / env, env=env)
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET platform = ?", (platform,))
        assert ctx.notifier.on()
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET state = 'pending'")
        assert not ctx.notifier.on()


def test_a_paired_browser_named_as_the_iphone_turns_the_notifier_on_and_its_revocation_off(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    phone = enrol_web(ctx, 4, "Phone Safari")
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=phone))
    assert ctx.notifier.on()
    item = poll(ctx)
    ha_step(ctx); ha_step(ctx, 20)                          # a turning on: what was there is settled
    assert posts == [] and meta_get(ctx.db, "ha_on_device") == phone
    assert arrivals(ctx)[item["id"]][0] == "settled"
    later = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_step(ctx); ha_step(ctx, 20)
    assert [p["tag"] for p in posts] == [later["tag"]]
    revoke_device(ctx.db, phone, ctx.clock.now(), ha_iphone=phone)
    assert not ctx.notifier.on()


def test_the_composed_body_issues_its_nonces_at_the_attempt_and_voids_the_tags_earlier_ones(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    refused = []

    async def refuse_and_keep(body):
        refused.append(json.loads(body))
        raise NotAccepted("connect")

    ctx.notifier.ha.post = refuse_and_keep
    step(); step(20); step(5)                                               # two attempts, two bodies
    rows = ctx.db.execute("SELECT state, COUNT(*) AS n FROM ha_nonces WHERE tag = ? GROUP BY state", (item["tag"],))
    assert {r["state"]: r["n"] for r in rows} == {"void": 3, "unused": 3}
    # no nonce was ever in the store (Review Focus 3; M19 of the whole-branch review): while the row waits, the store
    # holds none of the nonces that either body's buttons carried, and nothing of a button's id
    carried = [button["id"].split(":")[3] for body in refused for button in body["buttons"] if button["id"]]
    dump = "\n".join(ctx.db.iterdump())
    assert len(set(carried)) == 6 and len(ctx.notifier.sender.queued()) == 1   # three answers' nonces, twice
    assert not any(nonce in dump for nonce in carried) and "AINBOX:" not in dump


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
    burst(5); Notices(ctx).once("host-clio", ctx.clock.now(), host="clio", n=2)
    due()
    assert sorted(p["level"] for p in posts) == ["active"] + ["passive"] * 4 + ["time-sensitive"]
    # no window but the session's, and its five places the polls': the notice took none and opened none (M16)
    assert json.loads(meta_get(ctx.db, "ha_windows")) == {"f10774211135067e": {"opened_at": ctx.clock.now(), "taken": 5}}
    assert ctx.db.execute("SELECT COUNT(*) FROM notifications WHERE result = 'summarized'").fetchone()[0] == 0


def test_a_time_sensitive_item_that_falls_due_during_an_outage_is_queued_as_its_own_and_goes_at_the_return(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    ctx.notifier.ha.post = refuse
    burst(1); due()
    for dt in (5, 10, 20, 40, 45):
        step(dt)                                                            # 120 s of unaccepted posts: the outage
    assert ctx.notifier.ha.outage() and [r["what"] for r in ctx.notifier.sender.queued()] == ["summary"]
    notice = Notices(ctx).once("host-clio", ctx.clock.now(), host="clio", n=2)           # a notice arises while it is open
    step(); step(20)
    assert [(r["what"], r["tag"], r["level"]) for r in ctx.notifier.sender.queued()] == [
        ("summary", "52594a91128aeb51", None), ("item", notice["tag"], "time-sensitive")]
    assert get_item(ctx.db, notice["id"])["notified"] is None               # it joined nothing: its own is still owed
    assert ctx.db.execute("SELECT COUNT(*) FROM notifications WHERE result = 'summarized'").fetchone()[0] == 1
    ctx.notifier.ha.post = accept_into(posts)
    step(60)                                                                # Home Assistant is back
    assert [(p["tag"], p["level"]) for p in posts] == [("52594a91128aeb51", "active"), (notice["tag"], "time-sensitive")]
    assert posts[0]["body"] == "1 blocking item from hera"                  # the summary counts the poll alone
    assert get_item(ctx.db, notice["id"])["notified"]["result"] == "sent"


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
    Notices(ctx).once("host-clio", ctx.clock.now(), host="clio", n=2); due()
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
    burst(6); due()
    joined = get_item(ctx.db, ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchone()[0])
    with txn(ctx.db):
        put_item(ctx.db, close(joined, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz),
                 ctx.clock.now(), ctx.tag_key)
    step()
    assert posts[-1] == {"v": 1, "op": "clear", "tag": "52594a91128aeb51"}


# The policy's third part (Task 8b): the outages, the steward's re-page and the changed item.

def test_an_outage_turns_queued_cards_into_one_summary_and_clears_on_the_first_accepted_post(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    ctx.notifier.ha.post = refuse
    burst(3); Notices(ctx).once("host-clio", ctx.clock.now(), host="clio", n=2)
    due()
    for dt in (5, 10, 20, 40, 45):
        step(dt)                                                            # 120 s of unaccepted posts
    queue = [(r["what"], r["level"]) for r in ctx.notifier.sender.queued()]
    assert sorted(queue, key=str) == [("item", "time-sensitive"), ("summary", None)]   # the cards joined the summary
    assert ctx.db.execute("SELECT COUNT(*) FROM notifications WHERE result = 'summarized'").fetchone()[0] == 3
    assert ctx.notifier.health(ctx.clock.now())["state"] == "down"
    burst(2, start=500); due()                                              # arrivals during the outage join it too
    ctx.notifier.ha.post = accept_into(posts)
    step(60)
    assert sorted(p["body"] for p in posts if p["title"] == "Agent inbox") == ["5 blocking items from hera"]
    assert len([p for p in posts if p["level"] == "time-sensitive"]) == 1 and len(posts) == 2
    burst(1, start=900); step(); step(20)                                   # within 180 s of the return: the summary
    assert posts[-1]["body"] == "6 blocking items from hera" and posts[-1]["level"] == "passive"
    burst(1, start=950); step(200); step(20)                                # after it: a card of its own again
    assert posts[-1]["title"].startswith("POLL")


def test_a_host_and_the_scanner_are_outages_for_the_items_they_concern(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    hosts = ctx.catalog.hosts()
    ctx.catalog.set_hosts({**hosts, "clio": HostState(reachable=False, since=ctx.clock.now() - 900, listed_at=None)})
    clio = poll(ctx, item_id="qna:aaaaaaaaaaa1", asker={**D1["asker"], "host": "clio"})
    hera = poll(ctx, item_id="qna:aaaaaaaaaaa2")
    assert concerned(ctx, clio, ctx.clock.now()) and not concerned(ctx, hera, ctx.clock.now())
    Notices(ctx).open("scanner-silent", ctx.clock.now())
    stq = {**hera, "id": "stq:dev-steward:dev-4"}
    assert concerned(ctx, hera, ctx.clock.now()) and not concerned(ctx, stq, ctx.clock.now())
    Notices(ctx).clear("scanner-silent", ctx.clock.now())
    assert concerned(ctx, hera, ctx.clock.now() + 179) and not concerned(ctx, hera, ctx.clock.now() + 180)
    step()                                                                  # the notifier has seen clio down
    assert json.loads(meta_get(ctx.db, "ha_hosts_down")) == ["clio"]
    back = ctx.clock.now()
    ctx.catalog.set_hosts({**hosts, "clio": HostState(reachable=True, since=back, listed_at=back)})
    assert concerned(ctx, clio, back + 179) and not concerned(ctx, clio, back + 180)   # a return's 180 s
    assert hosts["hera"].since == back and not concerned(ctx, hera, back + 180)        # first tried is no return


def test_a_stewards_repage_sends_the_card_again_under_its_tag_with_new_nonces(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    item = poll(ctx); due()
    old = [b["id"] for b in posts[0]["buttons"] if b["id"]]
    step(14400)
    with txn(ctx.db):
        stored = get_item(ctx.db, item["id"])
        put_item(ctx.db, {**stored, "marks": {**stored["marks"], "still_open": True}}, ctx.clock.now(), ctx.tag_key)
    # John is at the app as it turns: a re-page has no hold for presence (C7.8; M18 of the whole-branch review)
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": ts(ctx.clock.now())}
    assert present(ctx, get_item(ctx.db, item["id"]), ctx.clock.now())
    step()
    assert len(posts) == 2 and posts[1]["tag"] == item["tag"] and posts[1]["level"] == "active"   # a new window's first
    assert not set(old) & {b["id"] for b in posts[1]["buttons"] if b["id"]}
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_nonces WHERE state = 'void'").fetchone()[0] == 3
    step(60)
    assert len(posts) == 2                                                  # once for each turn of the mark
    row = notification(ctx.db, item["tag"])
    assert (row["count"], row["first_at"] < row["last_at"]) == (2, True)


def test_a_repage_is_not_sent_without_a_place(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    items = burst(6); due(); n = len(posts)
    with txn(ctx.db):
        for stored in map(lambda i: get_item(ctx.db, i["id"]), items):
            put_item(ctx.db, {**stored, "marks": {**stored["marks"], "still_open": True}}, ctx.clock.now(), ctx.tag_key)
    step()
    assert len(posts) == n                                                  # the window's five places are taken


def test_a_changed_item_voids_its_nonces_and_posts_a_fresh_card_passive_and_counted(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    item = poll(ctx); due()
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": "2026-11-07", "n": 460}))   # in every mode
        changed = put_item(ctx.db, {**get_item(ctx.db, item["id"]), "ask": "Both, or neither?"}, ctx.clock.now(),
                           ctx.tag_key)
    assert changed["display_digest"] != item["display_digest"]
    # John is at the app as it changes: the voiding and the fresh card wait for nothing (C7.8; M18)
    ctx.presence["7c1e2b9a40d3"] = {"foreground": True, "touched_at": ts(ctx.clock.now())}
    assert present(ctx, changed, ctx.clock.now())
    step()                                                                  # at once: no debounce
    assert len(posts) == 2 and posts[1]["level"] == "passive" and posts[1]["body"].startswith("Both, or neither?")
    assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 461
    states = {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces WHERE display_digest = ?",
                                                 (item["display_digest"],))}
    assert states == {"void"} and notification(ctx.db, item["tag"])["display_digest"] == changed["display_digest"]
    step(30)
    assert len(posts) == 2                                                  # one fresh card for one change


def test_a_card_with_later_and_open_alone_does_not_change_with_its_item(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    item = poll(ctx, positron=True); due()
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "ask": "Other words"}, ctx.clock.now(), ctx.tag_key)
    step()
    assert len(posts) == 1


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
    assert [p["op"] for p in posts[1:]] == ["clear"]                        # its close took the card away (C7.9; J261)
    with txn(ctx.db):                                                       # Mark read's return has come
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "open", "stream": "blocking", "reason": None},
                 ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert get_item(ctx.db, item["id"])["stream"] == "blocking" and len(posts) == 2   # and its return sends nothing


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
    assert ctx.notifier.on()                                                # the platform is not asked (C7.7)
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
    ctx.notifier.ha.post = refuse
    step(); step(20)                                                        # due, composed once, refused
    assert records(ctx) == [] and nonce_states(ctx, item["tag"]) == {"unused": 3}
    with txn(ctx.db):
        put_item(ctx.db, close(item, "resolved_elsewhere", "answered_in_pane", ctx.clock.now(), ctx.cfg.tz),
                 ctx.clock.now(), ctx.tag_key)
    step(5)
    assert ctx.notifier.sender.queued() == [] and records(ctx) == [(item["tag"], "dropped", 0)]
    assert ctx.db.execute("SELECT COUNT(*) FROM ha_nonces").fetchone()[0] == 3  # none for a body that was not made
    assert get_item(ctx.db, item["id"])["notified"] is None
    # and those of the body that was posted and never recorded as accepted, which may be on the phone, are void: the
    # item has no `notifications` row by which its close would void them (M4 and M10 of the whole-branch review)
    assert nonce_states(ctx, item["tag"]) == {"void": 3}
    with txn(ctx.db):                                                       # so that, the item back in the stream,
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "open", "stream": "blocking", "reason": None},
                 ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert nonce_states(ctx, item["tag"]) == {"void": 3} and posts == []    # no button of that card works again


def test_an_outage_voids_the_nonces_of_a_first_card_it_drops_for_an_item_out_of_the_stream(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    ctx.notifier.ha.post = refuse
    step(); step(20)
    for dt in (5, 10, 20, 40):
        step(dt)                                                            # five attempts; the next is 60 s away
    assert nonce_states(ctx, item["tag"]) == {"void": 12, "unused": 3}
    leave(ctx, item["id"])                                                  # answered in its pane, between attempts
    step(45)                                                                # 120 s of unaccepted posts: the outage
    assert queue(ctx) == [] and records(ctx) == [(item["tag"], "dropped", 0)]
    assert get_item(ctx.db, item["id"])["notified"] is None                 # out of the stream: dropped, not joined
    assert nonce_states(ctx, item["tag"]) == {"void": 15}
    step(1)
    assert not ctx.notifier.ha.outage()                                 # nothing is left unaccepted: it ends (M3)
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared"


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
    run(Notifier(ctx, ctx.notifier.hook).ha.post(b"{}"))
    assert called == [(ctx.notifier.hook, ctx.cfg.ha, b"{}")] and posts == []


def test_the_loop_steps_at_each_word_on_the_bus_and_goes_on_after_a_step_that_fails(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts = ha_ctx(tmp_path)
    notifier = ctx.notifier
    notifier.STEP_S = 3600.0                                                # so that only a word, or the stop, ends a wait
    steps, asked, whole_step = [], [], notifier.step
    failing = {2, 3, 4, 5, 6, 7, 9}                                         # six steps in a row, a good one, one more

    async def step(now=None):
        steps.append(len(asked))
        if len(steps) in failing:
            raise RuntimeError("the text of an error is never logged")
        await whole_step(now)

    notifier.step = step

    async def at_each_word(done):
        """Say a word on the bus at each look, until `done()`."""
        await until(lambda: ctx.bus.notify() or done(), timeout=60)

    async def main():
        stop, go_on = asyncio.Event(), asyncio.Event()

        async def failed_wait(seconds):
            """In place of the time: the seconds asked are kept, and the wait ends when the test says so."""
            asked.append(seconds)
            await go_on.wait()
            go_on.clear()

        notifier._failed_wait = failed_wait
        loop = asyncio.create_task(notifier.run(stop))
        await until(lambda: len(steps) == 1, timeout=60)                    # the first step waits for nothing
        item = poll(ctx)
        for n in range(1, 7):
            await at_each_word(lambda: len(asked) == n)                     # the step failed, and its wait has begun
            ran = len(steps)
            for _ in range(20):                                             # the words go on being said, and none of
                ctx.bus.notify()                                            # them runs a step or cuts the wait short
                await asyncio.sleep(0)
            assert len(steps) == ran and len(asked) == n
            go_on.set()
        await at_each_word(lambda: arrivals(ctx) == {item["id"]: ("waiting", 0)})   # the step after them runs whole,
        await at_each_word(lambda: len(asked) == 7)                         # and the next word's step, which fails,
        go_on.set()
        await at_each_word(lambda: len(steps) >= 10)                        # waits as a first failure does
        stop.set()
        await asyncio.wait_for(loop, 60)

    run(main())
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    failed = [{k: v for k, v in line.items() if k != "at"} for line in lines if line["event"] == "notifier.step_failed"]
    assert failed == [{"event": "notifier.step_failed", "error": "runtimeerror"}] * 7
    # C7.9's waits by the failures in a row, the last going on, and the count begun again by a step that did not fail
    assert asked == [5.0, 10.0, 20.0, 40.0, 60.0, 60.0, 5.0]


def test_a_failed_steps_wait_grows_as_c7_9s_waits_do():
    assert Notifier.FAILED_S == (5.0, 10.0, 20.0, 40.0, 60.0)


def test_a_failed_steps_wait_is_that_many_seconds_of_sleep(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    slept = []

    async def sleep(seconds):
        slept.append(seconds)

    monkeypatch.setattr(asyncio, "sleep", sleep)
    run(ctx.notifier._failed_wait(40.0))
    assert slept == [40.0]


def test_the_upkeep_runs_though_the_step_fails_and_the_steps_own_error_is_the_one_raised(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)

    def fails(*args):
        raise RuntimeError("the step's own")

    monkeypatch.setattr(policy, "fall_due", fails)
    ctx.notifier.sender.note_failed_report(ctx.clock.now())
    with pytest.raises(RuntimeError, match="the step's own"):
        ha_step(ctx)
    assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None         # the upkeep ran: the report's `ha-down`
    whole_upkeep, ran = ctx.notifier._upkeep, []

    def upkeep_fails(now):
        ran.append(now)
        whole_upkeep(now)
        raise KeyError("the upkeep's")

    ctx.notifier._upkeep = upkeep_fails
    with pytest.raises(RuntimeError, match="the step's own"):
        ha_step(ctx, 600)
    assert ran == [ctx.clock.now()] and get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared"
    monkeypatch.undo()
    with pytest.raises(KeyError):                                           # by itself, the upkeep's error is the step's
        ha_step(ctx)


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
    """The item answered in its pane: out of the unread stream, a close that went well, which no notification says
    (J261)."""
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, item_id), "resolved_elsewhere", "answered_in_pane", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)


def answer_refused(ctx, item_id):
    """His answer to the item refused, its question gone, as `executors.declared` closes such an item: out of the
    unread stream as `refused`, a close that failed (`policy.failed`), whose line is said (C7.9, C11.5; J261)."""
    with txn(ctx.db):
        out = close(get_item(ctx.db, item_id), "refused", "refused", ctx.clock.now(), ctx.cfg.tz)
        put_item(ctx.db, {**out, "stream": stream_of(out, question_open=False)}, ctx.clock.now(), ctx.tag_key)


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
    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    (first,) = burst(1)
    due()                                                                   # the window's first place, never posted
    assert [(r["what"], r["level"]) for r in ctx.notifier.sender.queued()] == [("item", "active")]
    leave(ctx, first["id"])
    step(5)
    assert ctx.notifier.sender.queued() == [] and posts == []
    ctx.notifier.ha.post = accept
    burst(1, start=10); due()
    assert [p["level"] for p in posts] == ["passive"]                       # the second place of the same window


def test_the_windows_and_the_summary_owed_outlast_a_restart(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    burst, due = partial(ha_burst, ctx), partial(ha_due, ctx)
    burst(1); due()
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.ha.post)   # a restart: the store is all
    burst(1, start=10); due()
    assert [p["level"] for p in posts] == ["active", "passive"]
    day_count(ctx, 450)
    burst(1, start=20); due()                                               # the first summary goes at once
    burst(1, start=30); due()                                               # the next is owed
    assert summaries(posts) == [("1 blocking item from hera", "active")]
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.ha.post)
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
    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    burst(1, start=100); due()                                              # a join: its summary is refused
    for row in ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchall():
        leave(ctx, row["item_id"])
    step(); step()                                                          # none is left: the clear is queued, once
    assert [(r["what"], r["tag"]) for r in ctx.notifier.sender.queued()] == [("summary", SUMMARY_TAG),
                                                                             ("clear", SUMMARY_TAG)]
    (late,) = burst(1, start=200); step()
    ctx.notifier.ha.post = accept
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
    ctx.notifier.ha.post = refuse
    day_count(ctx, 450)
    (item,) = burst(1); due()                                               # joined; its summary is refused
    assert [r["what"] for r in ctx.notifier.sender.queued()] == ["summary"]
    leave(ctx, item["id"])
    step(5)
    assert ctx.notifier.sender.queued() == [] and records(ctx) == [(SUMMARY_TAG, "dropped", 0)]
    assert notification(ctx.db, SUMMARY_TAG) is None                        # none was accepted: nothing to clear


def test_a_join_writes_the_items_notified_and_is_a_word_on_the_bus(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    ctx.notifier.ha.post = refuse                                       # so that no accepted post is the word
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


# Beyond the brief, for the policy's third part: the return's number, the host's and the scanner's outages in the
# loop, what the notifier remembers of the hosts, a start's outage, what an outage does to a card that already
# stands, the rest of the re-page's rules, and the rest of the changed item's.

def mark_still_open(ctx, *item_ids, marked=True):
    """The steward's 4-hour mark made `marked` on each of the items, in one write."""
    with txn(ctx.db):
        for stored in [get_item(ctx.db, item_id) for item_id in item_ids]:
            put_item(ctx.db, {**stored, "marks": {**stored["marks"], "still_open": marked}}, ctx.clock.now(),
                     ctx.tag_key)


def reword(ctx, item_id, ask):
    """The item asked in other words, as stored: its `display_digest` is another."""
    with txn(ctx.db):
        return put_item(ctx.db, {**get_item(ctx.db, item_id), "ask": ask}, ctx.clock.now(), ctx.tag_key)


def queue(ctx):
    """The queue's rows as `(what, tag, level)`, oldest first."""
    return [(r["what"], r["tag"], r["level"]) for r in ctx.notifier.sender.queued()]


def cards(posts):
    """The notify bodies among `posts` that are not the summary's, as `(tag, level)`, in the order posted."""
    return [(p["tag"], p["level"]) for p in posts if p["op"] == "notify" and p["tag"] != SUMMARY_TAG]


def nonce_states(ctx, tag):
    """The nonces issued under `tag`, as `{state: how many}`."""
    rows = ctx.db.execute("SELECT state, COUNT(*) AS n FROM ha_nonces WHERE tag = ? GROUP BY state", (tag,))
    return {r["state"]: r["n"] for r in rows}


def writes(ctx):
    """How far the store's two logs have come, the events and the audit: what a step that writes nothing leaves."""
    return (ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0],
            ctx.db.execute("SELECT MAX(seq) FROM audit").fetchone()[0], ctx.db.total_changes)


def test_the_returns_number_is_c7_8s():
    assert RETURN_S == 180.0


def test_an_item_of_an_unreachable_host_joins_the_summary_and_takes_no_place(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    hosts, on_clio = ctx.catalog.hosts(), {**D1["asker"], "session_id": NIX, "host": "clio"}
    ctx.catalog.set_hosts({**hosts, "clio": HostState(False, ctx.clock.now(), None)})
    clio = poll(ctx, item_id="qna:aaaaaaaaaaa1", asker=on_clio)
    hera = poll(ctx, item_id="qna:aaaaaaaaaaa2")
    due()
    assert cards(posts) == [(hera["tag"], "active")] and summaries(posts) == [("1 blocking item from clio", "active")]
    assert get_item(ctx.db, clio["id"])["notified"]["result"] == "summarized"
    assert list(json.loads(meta_get(ctx.db, "ha_windows"))) == ["f10774211135067e"]   # ARES's window, none of NIX's
    back = ctx.clock.now()
    ctx.catalog.set_hosts({**hosts, "clio": HostState(True, back, back)})
    step(159); poll(ctx, item_id="qna:aaaaaaaaaaa3", asker=on_clio); step(); step(20)   # due 179 s after the return
    assert summaries(posts)[1:] == [("2 blocking items from clio", "passive")] and len(cards(posts)) == 1
    own = poll(ctx, item_id="qna:aaaaaaaaaaa4", asker=on_clio); step(); step(20)        # due 199 s after it
    assert cards(posts)[1:] == [(own["tag"], "active")] and len(summaries(posts)) == 2
    assert json.loads(meta_get(ctx.db, "ha_hosts_down")) == []              # reachable for 180 s: seen down no longer


def test_the_scanners_outage_holds_back_no_notice_and_no_stewards_question(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    silent = Notices(ctx).open("scanner-silent", ctx.clock.now())
    asked = poll(ctx, item_id="qna:aaaaaaaaaaa1")
    steward = poll(ctx, item_id="stq:dev-steward:dev-4", asker={**D1["asker"], "session_id": NIX})
    due()
    assert sorted(cards(posts)) == sorted([(silent["tag"], "time-sensitive"), (steward["tag"], "active")])
    assert summaries(posts) == [("1 blocking item from hera", "active")]
    assert get_item(ctx.db, asked["id"])["notified"]["result"] == "summarized"
    Notices(ctx).clear("scanner-silent", ctx.clock.now())
    step(159); poll(ctx, item_id="qna:aaaaaaaaaaa2"); step(); step(20)      # due 179 s after the scanner resumed
    assert summaries(posts)[1:] == [("2 blocking items from hera", "passive")]
    assert cards(posts)[2:] == []                                           # the cleared notice's card, taken away
    assert [p["op"] for p in posts if p["tag"] == silent["tag"]] == ["notify", "clear"]   # with no line (C7.9; J261)
    own = poll(ctx, item_id="qna:aaaaaaaaaaa3"); step(); step(20)           # due 199 s after it
    assert cards(posts)[2:] == [(own["tag"], "active")]


def test_the_hosts_seen_down_are_kept_only_while_they_are_down_or_within_their_return(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    hosts, t = ctx.catalog.hosts(), ctx.clock.now()
    kept = lambda: meta_get(ctx.db, "ha_hosts_down")
    step()
    assert kept() is None                                                   # none seen down: nothing is written
    ctx.catalog.set_hosts({**hosts, "vulcan": HostState(False, t, None), "clio": HostState(False, t, None)})
    step()
    assert json.loads(kept()) == ["clio", "vulcan"]
    ctx.catalog.set_hosts({**hosts, "vulcan": HostState(False, t, None), "clio": HostState(True, t + 10, t + 10)})
    step(10)
    before = writes(ctx)
    step(179)
    assert json.loads(kept()) == ["clio", "vulcan"] and writes(ctx) == before   # 179 s after clio's return
    step(1)
    assert json.loads(kept()) == ["vulcan"]
    ctx.catalog.set_hosts(hosts)                                            # agent-deck names vulcan no longer
    step()
    assert json.loads(kept()) == []
    now = ctx.clock.now()
    ctx.catalog.set_hosts({**hosts, "vulcan": HostState(True, now, now)})
    vulcan = poll(ctx, asker={**D1["asker"], "host": "vulcan"})
    step()
    assert not concerned(ctx, vulcan, now) and json.loads(kept()) == []     # named again, first tried: no return
    ctx.catalog = None
    step()
    assert not concerned(ctx, vulcan, now)                                  # no catalog: no host's outage


def test_a_start_that_finds_cards_unsent_turns_them_into_the_summary(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    burst(2); notice = Notices(ctx).once("host-clio", ctx.clock.now(), host="clio", n=2)
    due()                                                                   # two cards and a notice's, each unsent
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=accept)            # a restart: the store is all it has
    ctx.notifier.at_start(ctx.clock.now())
    assert queue(ctx) == [("item", notice["tag"], "time-sensitive"), ("summary", SUMMARY_TAG, None)]
    assert get_item(ctx.db, "pipe:ha-unsent:1")["ask"] == "Gateway restarted with 3 unsent notifications"
    assert ctx.notifier.ha.outage()
    assert ctx.notifier.health(ctx.clock.now())["state"] == "ok"            # a start's outage is no `ha-down`
    (late,) = burst(1, start=100)
    step()
    assert cards(posts) == [(notice["tag"], "time-sensitive")] and not ctx.notifier.ha.outage()
    assert summaries(posts) == [("2 blocking items from hera", "active")]
    step(20)                                                                # in the return's 180 s: it joins too
    assert summaries(posts)[1:] == [("3 blocking items from hera", "passive")]
    assert get_item(ctx.db, late["id"])["notified"]["result"] == "summarized"


def test_an_outage_leaves_the_queued_row_of_a_card_that_stands_and_it_goes_at_the_return(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    first, second = burst(2); due()                                         # two cards stand on the phone
    step(14400)
    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    mark_still_open(ctx, first["id"])
    changed = reword(ctx, second["id"], "Both, or neither?")
    (third,) = burst(1, NIX, start=100)
    step(); step(20)                                                        # a re-page, a fresh one and a first card
    rows = [("item", first["tag"], "active"), ("item", second["tag"], "passive"), ("item", third["tag"], "active")]
    assert queue(ctx) == rows
    assert nonce_states(ctx, first["tag"]) == {"void": 6, "unused": 3}      # the standing card's buttons are dead
    assert nonce_states(ctx, second["tag"]) == {"void": 3}                  # voided at the change, before any attempt
    for dt in (5, 10, 20, 20, 45):
        step(dt)                                                            # 120 s of unaccepted posts: the outage
    assert ctx.notifier.ha.outage() and queue(ctx) == rows[:2] + [("summary", SUMMARY_TAG, None)]
    notified = lambda item: get_item(ctx.db, item["id"])["notified"]
    assert [(notified(i)["result"], notified(i)["buttons"]) for i in (first, second)] == [
        ("sent", ["1", "2", "3", "open"])] * 2                              # each keeps its card's own: neither joined
    assert notified(third)["result"] == "summarized"
    before = writes(ctx)
    step(1)
    assert writes(ctx) == before                                            # a fresh one that waits writes nothing
    ctx.notifier.ha.post = accept
    step(60)
    assert cards(posts)[2:] == [(first["tag"], "active"), (second["tag"], "passive")] and queue(ctx) == []
    assert posts[-2]["body"].startswith("Both, or neither?") and summaries(posts) == [("1 blocking item from hera",
                                                                                         "active")]
    assert notification(ctx.db, second["tag"])["display_digest"] == changed["display_digest"]
    assert nonce_states(ctx, first["tag"])["unused"] == 3 and nonce_states(ctx, second["tag"]) == {"void": 3,
                                                                                                    "unused": 3}


def shown_stale(ctx, item):
    """How many unused nonces of `item` were issued under another `display_digest` than the item now has: the
    buttons of a body that shows other words than the item's, and that still work."""
    digest = get_item(ctx.db, item["id"])["display_digest"]
    return ctx.db.execute("SELECT COUNT(*) FROM ha_nonces WHERE item_id = ? AND state = 'unused' "
                          "AND display_digest != ?", (item["id"], digest)).fetchone()[0]


def test_a_change_voids_the_nonces_of_an_item_whose_row_is_queued_already_tried_or_not(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    first, second = burst(2); due()                                         # two cards stand on the phone
    step(14400)
    accept, ctx.notifier.ha.post = ctx.notifier.ha.post, refuse
    mark_still_open(ctx, first["id"], second["id"]); step()                 # two re-pages: the head's is refused
    rows = [("item", first["tag"], "active"), ("item", second["tag"], "passive")]
    assert queue(ctx) == rows
    assert nonce_states(ctx, first["tag"]) == {"void": 3, "unused": 3}      # the refused body's: it may have arrived
    assert nonce_states(ctx, second["tag"]) == {"unused": 3}                # no attempt yet: the standing card's work
    changed = [reword(ctx, item["id"], "Both, or neither?") for item in (first, second)]
    assert [shown_stale(ctx, item) for item in (first, second)] == [3, 3]
    step(1)                                                                 # no row's turn: the change alone voids
    assert nonce_states(ctx, first["tag"]) == {"void": 6} and nonce_states(ctx, second["tag"]) == {"void": 3}
    assert queue(ctx) == rows                                               # each row keeps its place and its level
    before = writes(ctx)
    step(1)
    assert writes(ctx) == before                                            # voided once: a row that waits writes none
    step(3)                                                                 # the head's turn again, and refused again
    assert nonce_states(ctx, first["tag"]) == {"void": 6, "unused": 3}
    before = writes(ctx)
    step(1)                                                                 # its body showed the item as it stands:
    assert writes(ctx) == before and shown_stale(ctx, first) == 0           # those nonces are left for the next attempt
    for dt in (9, 20, 40, 45, 60, 60):                                      # unaccepted posts still: the outage opens
        step(dt)
        assert [shown_stale(ctx, item) for item in (first, second)] == [0, 0]
    assert ctx.notifier.ha.outage() and queue(ctx) == rows
    assert nonce_states(ctx, first["tag"])["unused"] == 3                   # the head's latest body, of the item's own
    assert nonce_states(ctx, second["tag"]) == {"void": 3}                  # and no attempt has reached the second
    ctx.notifier.ha.post = accept
    step(60)
    assert cards(posts)[2:] == [(first["tag"], "active"), (second["tag"], "passive")] and queue(ctx) == []
    assert all(post["body"].startswith("Both, or neither?") for post in posts[-2:])
    assert [notification(ctx.db, item["tag"])["display_digest"] for item in (first, second)] == [
        item["display_digest"] for item in changed]
    assert nonce_states(ctx, second["tag"]) == {"void": 3, "unused": 3}
    step(); step(30)
    assert len(posts) == 4 and queue(ctx) == []                             # one body for the re-page and the change


def test_an_outage_joins_only_the_items_still_in_the_stream_and_is_a_word_on_the_bus(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    ctx.notifier.ha.post = refuse
    ctx.notifier.sender.note_failed_report(ctx.clock.now()); step()         # `ha-down` is open already, by a report
    first, second = burst(2); due()
    leave(ctx, second["id"])                                                # behind the head: no attempt drops its row
    for dt in (5, 10, 20, 40):
        step(dt)
    assert queue(ctx) == [("item", first["tag"], "active"), ("item", second["tag"], "passive")]
    words = []
    monkeypatch.setattr(ctx.bus, "notify", lambda: words.append(ctx.clock.now()))
    step(45)                                                                # 120 s of unaccepted posts: the outage
    assert queue(ctx) == [("summary", SUMMARY_TAG, None)] and words == [ctx.clock.now()]
    assert get_item(ctx.db, first["id"])["notified"]["result"] == "summarized"
    assert get_item(ctx.db, second["id"])["notified"] is None               # out of the stream: dropped, not joined
    assert [(tag, result) for tag, result, _ in records(ctx)] == [(first["tag"], "dropped"), (second["tag"], "dropped")]


def test_a_card_that_was_cleared_does_not_change_with_its_item(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    item = poll(ctx); due()
    with txn(ctx.db):
        ctx.notifier.sender.enqueue(item["tag"], "clear", ctx.clock.now())
    step()
    assert posts[-1]["op"] == "clear" and notification(ctx.db, item["tag"])["result"] == "cleared"
    reword(ctx, item["id"], "Other words"); step(); step(30)
    assert len(posts) == 2 and queue(ctx) == []


def test_a_repage_goes_once_for_each_turn_of_the_mark_and_only_to_a_card_that_was_sent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step(); mark_still_open(ctx, item["id"]); step()                        # the mark turns inside the debounce
    assert posts == [] and queue(ctx) == []                                 # no card of its own yet: nothing to repeat
    assert ctx.db.execute("SELECT still_open FROM ha_arrivals").fetchone()[0] == 1
    step(20)
    assert cards(posts) == [(item["tag"], "active")]                        # its arrival's
    mark_still_open(ctx, item["id"], marked=False); step(200)
    assert len(posts) == 1 and ctx.db.execute("SELECT still_open FROM ha_arrivals").fetchone()[0] == 0
    mark_still_open(ctx, item["id"]); step()                                # the next turn of the mark
    assert cards(posts)[1:] == [(item["tag"], "active")] and get_item(ctx.db, item["id"])["notified"]["count"] == 2
    step(60)
    assert len(posts) == 2


def test_a_mark_that_turns_on_an_item_out_of_the_stream_is_spent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    item = poll(ctx); due()
    windows = meta_get(ctx.db, "ha_windows")
    leave(ctx, item["id"]); step()
    mark_still_open(ctx, item["id"]); step(200)
    assert ctx.db.execute("SELECT still_open FROM ha_arrivals").fetchone()[0] == 1
    assert queue(ctx) == [] and "dropped" not in [result for _, result, _ in records(ctx)]   # nothing was queued
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "state": "open", "stream": "blocking", "reason": None},
                 ctx.clock.now(), ctx.tag_key)
    step(); step(60)
    assert queue(ctx) == [] and meta_get(ctx.db, "ha_windows") == windows   # back in the stream: no place is taken


def test_a_summarized_item_is_not_repaged_though_a_place_is_free(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    items = burst(6); due()
    step(200); del posts[:]                                                 # the window has ended
    mark_still_open(ctx, items[5]["id"]); step()
    assert posts == [] and queue(ctx) == [] and meta_get(ctx.db, "ha_windows") is not None
    assert get_item(ctx.db, items[5]["id"])["notified"]["result"] == "summarized"
    assert json.loads(meta_get(ctx.db, "ha_windows"))["f10774211135067e"]["taken"] == 5   # and it took no place
    mark_still_open(ctx, items[4]["id"]); step()
    assert cards(posts) == [(items[4]["tag"], "active")]                    # one with a card of its own is


def test_marks_that_turn_together_take_places_in_the_order_of_their_since_then_their_id(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    items = burst(3); due()
    step(200); del posts[:]
    mark_still_open(ctx, *[item["id"] for item in reversed(items)])
    step()
    assert cards(posts) == [(items[0]["tag"], "active"), (items[1]["tag"], "passive"), (items[2]["tag"], "passive")]
    assert json.loads(meta_get(ctx.db, "ha_windows"))["f10774211135067e"] == {"opened_at": ctx.clock.now(), "taken": 3}


def test_a_repage_is_not_sent_in_health_only_nor_during_an_outage_and_takes_the_one_place_of_summaries(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    first, second = burst(2); due()
    step(200); del posts[:]
    day_count(ctx, 450)
    mark_still_open(ctx, first["id"]); step()
    assert posts == [] and queue(ctx) == [] and get_item(ctx.db, first["id"])["notified"]["result"] == "sent"
    day_count(ctx, 0)
    mark_still_open(ctx, first["id"], marked=False); step()
    Notices(ctx).open("scanner-silent", ctx.clock.now()); step(); step(20); del posts[:]   # its own notice goes
    mark_still_open(ctx, first["id"]); step()
    assert posts == [] and queue(ctx) == []                                 # an outage that concerns it: the card stays
    Notices(ctx).clear("scanner-silent", ctx.clock.now())
    mark_still_open(ctx, first["id"], marked=False); step(180); del posts[:]
    day_count(ctx, 300)
    mark_still_open(ctx, first["id"], second["id"]); step()
    assert cards(posts) == [(first["tag"], "active")] and queue(ctx) == []  # the mode's one place; the second stands
    assert meta_get(ctx.db, "ha_summary_owed") is None and summaries(posts) == []   # and a re-page joins nothing


def test_a_changed_notice_is_posted_again_passive_and_a_summarized_item_gets_nothing(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    notice = Notices(ctx).open("scanner-silent", ctx.clock.now())
    (joined,) = burst(1); due()                                             # the notice's own, and a join for the outage
    assert cards(posts) == [(notice["tag"], "time-sensitive")] and len(summaries(posts)) == 1
    reword(ctx, notice["id"], "Scanner has not completed a pass for 10 min")
    reword(ctx, joined["id"], "Other words")
    step()
    assert cards(posts)[1:] == [(notice["tag"], "passive")] and len(posts) == 3
    assert posts[-1]["body"] == "Scanner has not completed a pass for 10 min"
    assert nonce_states(ctx, notice["tag"]) == {"void": 1, "unused": 1}
    assert get_item(ctx.db, notice["id"])["notified"]["count"] == 2


def test_a_fresh_notification_takes_no_place_and_opens_no_window(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, burst, due = partial(ha_step, ctx), partial(ha_burst, ctx), partial(ha_due, ctx)
    (item,) = burst(1); due()
    step(200)                                                               # its window has ended
    reword(ctx, item["id"], "Both, or neither?"); step()
    assert cards(posts)[1:] == [(item["tag"], "passive")]
    assert json.loads(meta_get(ctx.db, "ha_windows")) == {"f10774211135067e": {"opened_at": ctx.clock.now() - 200,
                                                                              "taken": 1}}
    reword(ctx, item["id"], "Neither, or both?"); leave(ctx, item["id"]); step()
    assert queue(ctx) == [] and "dropped" not in [result for _, result, _ in records(ctx)]   # out of the stream: none


# The fix wave of the whole-branch review, F4: the one rule at the turning on (C7.8; rulings-2c.md, 16), a test for
# each clause of it, and the standing cards by the iPhone the notifier was last on with. The notifier is off between
# two runs as production has it: the iPhone revoked, or a run that ended with it off (`policy.turn_off`, which a start
# without the keys calls), and then a new Notifier over the same store, with its start and its steps.

WEEK = 7 * 86400.0


def restart(ctx, posts):
    """The gateway started again over `ctx`'s store, as the notifier sees it: a new Notifier whose posts are accepted
    into `posts`, its start run at the clock's time (`Notifier.at_start`), and no step yet."""
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=accept_into(posts))
    ctx.notifier.at_start(ctx.clock.now())
    return ctx.notifier


def new_iphone(ctx):
    """The iPhone that gateway.toml names revoked from the terminal, as a lost phone is (C7.7), and another one
    enrolled and named in its place: the new device's id."""
    old = ctx.cfg.ha.iphone
    revoke_device(ctx.db, old, ctx.clock.now(), ha_iphone=old)
    ha_step(ctx)                                                            # the notifier is off
    new = enrol(ctx, 3)
    with txn(ctx.db):                                                       # a native pairing's row, as a store may hold one
        ctx.db.execute("UPDATE devices SET platform = 'ios' WHERE device_id = ?", (new,))
    assert new != old
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=new))
    return new


def closed_at(ctx, item):
    return ctx.db.execute("SELECT closed_at FROM ha_arrivals WHERE item_id = ?", (item["id"],)).fetchone()[0]


def test_the_iphone_the_notifier_is_on_with_is_kept_and_outlasts_its_turning_off(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key IN ('ha_on_since', 'ha_on_device')")   # never on before
    ha_step(ctx)
    assert meta_get(ctx.db, "ha_on_device") == ctx.cfg.ha.iphone and meta_get(ctx.db, "ha_on_since") is not None
    policy.turn_off(ctx.db)
    assert meta_get(ctx.db, "ha_on_device") == ctx.cfg.ha.iphone and meta_get(ctx.db, "ha_on_since") is None
    before = writes(ctx)
    ha_step(ctx); ha_step(ctx, 1)                                           # on again; then on already: nothing written
    assert policy.on_with(ctx.db, ctx.cfg.ha.iphone) and not policy.on_with(ctx.db, "0123456789ab")
    assert writes(ctx)[:2] == before[:2]


def test_turning_on_drops_what_the_queue_held_and_audits_each_row(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ctx.notifier.ha.post = refuse
    (card,) = ha_burst(ctx, 1); notice = Notices(ctx).once("host-clio", ctx.clock.now(), host="clio", n=2)
    ha_due(ctx)                                                             # a card and a notice's, each refused
    assert queue(ctx) == [("item", card["tag"], "active"), ("item", notice["tag"], "time-sensitive")]
    assert nonce_states(ctx, card["tag"]) == {"unused": 3}                  # its one attempt's
    policy.turn_off(ctx.db)                                                 # the run ends with the notifier off
    ctx.clock.t += WEEK
    restart(ctx, posts)
    assert get_item(ctx.db, "pipe:ha-unsent:1") is None and not ctx.notifier.ha.outage()   # the start took up none
    ha_step(ctx); ha_step(ctx, 30); ha_step(ctx, 3600)
    assert posts == [] and queue(ctx) == []
    assert records(ctx) == [(card["tag"], "dropped", 0), (notice["tag"], "dropped", 0)]
    assert get_item(ctx.db, card["id"])["notified"] is None                 # dropped, and joined to no summary
    assert nonce_states(ctx, card["tag"]) == {"void": 3}                    # the body that may have reached the phone
    assert get_item(ctx.db, "pipe:ha-unsent:1") is None and ctx.notifier.health(ctx.clock.now())["state"] == "ok"


def test_a_start_takes_up_the_queue_only_while_the_notifier_is_on_and_was(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ctx.notifier.ha.post = refuse
    (card,) = ha_burst(ctx, 1); ha_due(ctx)
    before = [tuple(row) for row in ctx.notifier.sender.queued()]
    iphone = ctx.cfg.ha.iphone

    def untouched():
        return ([tuple(row) for row in ctx.notifier.sender.queued()] == before
                and get_item(ctx.db, "pipe:ha-unsent:1") is None and not ctx.notifier.ha.outage())

    ctx.clock.t += 60
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'pending' WHERE device_id = ?", (iphone,))
    restart(ctx, posts)
    assert not ctx.notifier.on() and untouched()                            # off: nothing
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'active' WHERE device_id = ?", (iphone,))
    policy.turn_off(ctx.db)
    restart(ctx, posts)
    assert ctx.notifier.on() and untouched()                                # on, where the last run ended off: nothing
    with txn(ctx.db):
        meta_set(ctx.db, "ha_on_since", repr(ctx.clock.now() - 1)); meta_set(ctx.db, "ha_on_device", "0123456789ab")
    restart(ctx, posts)
    assert untouched()                                                      # on with another iPhone than the last: nothing
    with txn(ctx.db):
        meta_set(ctx.db, "ha_on_device", iphone)
    restart(ctx, posts)                                                     # on, as the last run ended: C7.9's start
    assert get_item(ctx.db, "pipe:ha-unsent:1")["ask"] == "Gateway restarted with 1 unsent notification"
    assert ctx.notifier.ha.outage() and queue(ctx) == [("summary", SUMMARY_TAG, None)]


def test_turning_on_brings_the_marks_up_so_that_a_turn_while_off_is_no_repage(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    (item,) = ha_burst(ctx, 1); ha_due(ctx)
    policy.turn_off(ctx.db)
    ctx.clock.t += WEEK
    mark_still_open(ctx, item["id"])                                        # the steward's mark turns while off
    restart(ctx, posts)
    ha_step(ctx); ha_step(ctx, 60)
    assert len(posts) == 1 and queue(ctx) == []
    assert ctx.db.execute("SELECT still_open FROM ha_arrivals").fetchone()[0] == 1
    mark_still_open(ctx, item["id"], marked=False); ha_step(ctx, 200)
    mark_still_open(ctx, item["id"]); ha_step(ctx)                          # the next turn of the mark, on: its re-page
    assert cards(posts)[1:] == [(item["tag"], "active")]


def test_turning_on_forgets_an_owed_summary_and_the_windows(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    ha_burst(ctx, 1); ha_due(ctx)                                           # a window, its first place taken
    day_count(ctx, 450)
    ha_burst(ctx, 1, start=10); ha_due(ctx)                                 # a summary goes at once
    ha_burst(ctx, 1, start=20); ha_due(ctx)                                 # and the next is owed
    assert meta_get(ctx.db, "ha_summary_owed") is not None and meta_get(ctx.db, "ha_windows") is not None
    n = len(posts)
    policy.turn_off(ctx.db)
    restart(ctx, posts)
    ha_step(ctx)
    assert meta_get(ctx.db, "ha_summary_owed") is None and meta_get(ctx.db, "ha_windows") is None
    ha_step(ctx, 3600); ha_step(ctx, 3600)
    assert len(posts) == n                                                  # the hour's end posts nothing for it


def test_turning_on_marks_the_unlined_answers_of_a_card_as_having_no_line(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    (item,) = ha_burst(ctx, 1); ha_due(ctx)
    chat = blocking_chat(ctx, session=NIX); ha_due(ctx)
    on_its_way = ha_answer_row(ctx, item, "sending", "Sending 1")
    reply = ha_reply_row(ctx, chat, "sending", "Sending")
    ha_step(ctx)
    n = len(posts)
    policy.turn_off(ctx.db)
    receipt = new_receipt("uncertain", None, "Uncertain: check the session", ctx.clock.now())
    with txn(ctx.db):                                                       # while off, the answer ends unsaid
        ctx.db.execute("UPDATE answers SET state = 'uncertain', receipt = ? WHERE answer_id = ?",
                       (json.dumps(receipt), on_its_way))
    restart(ctx, posts)
    ha_step(ctx); ha_step(ctx, 60)
    lined = {row["answer_id"]: json.loads(row["payload"]).get("lined")
             for row in ctx.db.execute("SELECT answer_id, payload FROM answers WHERE device_id = 'ha'")}
    assert lined == {on_its_way: "none", reply: "none"} and len(posts) == n and queue(ctx) == []


def test_turning_on_stamps_the_close_of_an_item_with_no_card_standing_and_voids_its_nonces(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    items = ha_burst(ctx, 6); ha_due(ctx)                                   # five cards and one that joined the summary
    joined = get_item(ctx.db, ctx.db.execute("SELECT item_id FROM notifications WHERE result = 'summarized'").fetchone()[0])
    failed = items[0]
    with txn(ctx.db):                                                       # and one whose body the script refused
        ctx.db.execute("UPDATE notifications SET result = 'failed' WHERE tag = ?", (failed["tag"],))
    policy.turn_off(ctx.db)
    leave(ctx, joined["id"]); leave(ctx, failed["id"])                      # both close while off
    ctx.clock.t += WEEK
    policy.turn_on(ctx, ctx.clock.now())                                    # the turning on's own transaction
    assert closed_at(ctx, joined) == closed_at(ctx, failed) == ctx.clock.now()
    assert nonce_states(ctx, failed["tag"]) == {"void": 3}
    assert [closed_at(ctx, item) for item in items[1:5]] == [None] * 4      # an open item's close is yet to come
    assert nonce_states(ctx, items[1]["tag"]) == {"unused": 3}


def test_on_the_same_iphone_the_standing_cards_stand_and_are_withdrawn_and_refreshed_as_usual(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    closes, changes, stays = ha_burst(ctx, 3); ha_due(ctx)
    n = len(posts)
    policy.turn_off(ctx.db)                                                 # the keys taken out, and later put back
    ctx.clock.t += WEEK
    answer_refused(ctx, closes["id"])                                       # a close that failed, said by its line
    changed = reword(ctx, changes["id"], "Both, or neither?")
    restart(ctx, posts)
    ha_step(ctx)
    assert [(p["op"], p["tag"], p.get("level")) for p in posts[n:]] == [
        ("notify", changes["tag"], "passive"), ("notify", closes["tag"], "passive"), ("clear", closes["tag"], None)]
    assert posts[n]["body"].startswith("Both, or neither?") and posts[n + 1]["body"].startswith("Changed or answered")
    assert [notification(ctx.db, item["tag"])["result"] for item in (closes, changes, stays)] == ["cleared", "sent", "sent"]
    assert notification(ctx.db, changes["tag"])["display_digest"] == changed["display_digest"]
    assert nonce_states(ctx, stays["tag"]) == {"unused": 3}                 # its card stands, its buttons work
    ha_step(ctx, 60)
    leave(ctx, stays["id"]); ha_step(ctx)                                   # and its later close is withdrawn as any is,
    assert [(p["op"], p["tag"]) for p in posts[n + 3:]] == [("clear", stays["tag"])]   # one that went well by no line


# Round R of the fix wave, R1: what the time off's drop of the queue took from a card that stands is made again on
# the iPhone that has the card: the withdrawal of an item that closed before the time off, and the card of an item
# still waiting whose buttons can no longer work. `keys_out` is the time off as the keys' leaving makes it, a start
# with no configuration between the two (`settle_unconfigured`), where the other is the iPhone's own time off.

def time_off(ctx, posts, keys_out, dt, owed=()):
    """The notifier off as the last run ends; with `keys_out`, a start without the keys, which drops the queue
    itself and keeps the tags `owed` a card; then `dt` seconds on, the gateway started again with posts accepted
    (`restart`), and no step yet."""
    policy.turn_off(ctx.db)
    if keys_out:
        settle_unconfigured(ctx, ctx.clock.now())
        assert queue(ctx) == [] and json.loads(meta_get(ctx.db, "ha_cards_owed") or "[]") == sorted(owed)
    ctx.clock.t += dt
    restart(ctx, posts)


@pytest.mark.parametrize("line_went", [False, True])
@pytest.mark.parametrize("keys_out", [False, True])
def test_on_the_same_iphone_a_withdrawal_that_the_time_off_dropped_is_made_again(tmp_path, keys_out, line_went):
    ctx, posts = ha_ctx(tmp_path)
    closes, stays = ha_burst(ctx, 2); ha_due(ctx)
    accept = ctx.notifier.ha.post

    async def refuse_the_clear(body):                                       # Home Assistant fails after the line
        if json.loads(body)["op"] == "clear":
            raise NotAccepted("connect")
        await accept(body)

    ctx.notifier.ha.post = refuse_the_clear if line_went else refuse
    answer_refused(ctx, closes["id"]); ha_step(ctx)                         # refused, its question gone: line, clear
    n, stamped = len(posts), ctx.clock.now()
    assert [row[:2] for row in queue(ctx)] == [("replacement", closes["tag"]), ("clear", closes["tag"])][line_went:]
    assert closed_at(ctx, closes) == stamped                                # the close is dealt with, as far as it knows
    assert notification(ctx.db, closes["tag"])["result"] == ("replaced" if line_went else "sent")
    time_off(ctx, posts, keys_out, WEEK)
    ha_step(ctx)                                                            # the first step withdraws it again
    assert [(p["op"], p["tag"]) for p in posts[n:]] == [("notify", closes["tag"]), ("clear", closes["tag"])]
    assert posts[n]["body"].startswith("Changed or answered at the terminal") and posts[n]["buttons"] == []
    assert notification(ctx.db, closes["tag"])["result"] == "cleared" and closed_at(ctx, closes) == ctx.clock.now()
    assert nonce_states(ctx, stays["tag"]) == {"unused": 3}                 # the other card stands as it was
    ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == n + 2 and queue(ctx) == []                         # once


def test_on_another_iphone_what_the_time_off_dropped_is_not_made_again(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    closes, lined = ha_burst(ctx, 2); ha_due(ctx)
    ctx.notifier.ha.post = refuse
    answer_refused(ctx, closes["id"]); ha_step(ctx)
    with txn(ctx.db):
        assert ctx.notifier.line_then_card(lined["tag"], "not_sent", ctx.clock.now()) is True
    assert [row[0] for row in queue(ctx)] == ["replacement", "clear", "replacement", "item"]
    new = enrol(ctx, 3)                                                     # gateway.toml names another, with no word:
    with txn(ctx.db):                                                       # the turning on's own drop of the queue
        ctx.db.execute("UPDATE devices SET platform = 'ios' WHERE device_id = ?", (new,))
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=new))
    ctx.clock.t += WEEK
    restart(ctx, posts)
    ha_step(ctx)
    on = ctx.clock.now()
    ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == 2 and queue(ctx) == []                             # a phone that never had the cards
    assert notification(ctx.db, lined["tag"])["result"] == "cleared" and meta_get(ctx.db, "ha_cards_owed") is None
    row = notification(ctx.db, closes["tag"])
    assert (row["result"], row["cleared_at"]) == ("cleared", on) and closed_at(ctx, closes) is not None   # nothing owed


@pytest.mark.parametrize("keys_out", [False, True])
def test_on_the_same_iphone_a_card_that_the_dropped_queue_left_with_no_button_that_works_is_posted_again(tmp_path,
                                                                                                         keys_out):
    ctx, posts = ha_ctx(tmp_path)
    tried, untried, lined = ha_burst(ctx, 3); ha_due(ctx)
    ha_step(ctx, 14400)
    n = len(posts)
    ctx.notifier.ha.post = refuse
    mark_still_open(ctx, tried["id"]); ha_step(ctx)                         # a re-page, its one attempt refused: the
    assert nonce_states(ctx, tried["tag"]) == {"void": 3, "unused": 3}      # standing card's nonces are void already
    mark_still_open(ctx, untried["id"]); ha_step(ctx, 1)                    # one that waits behind it, never tried
    assert nonce_states(ctx, untried["tag"]) == {"unused": 3}
    with txn(ctx.db):                                                       # and a stale tap's line, its card behind it
        assert ctx.notifier.line_then_card(lined["tag"], "not_sent", ctx.clock.now()) is True
    assert queue(ctx) == [("item", tried["tag"], "active"), ("item", untried["tag"], "passive"),
                          ("replacement", lined["tag"], None), ("item", lined["tag"], "passive")]
    time_off(ctx, posts, keys_out, 3600, owed=[tried["tag"], lined["tag"]])
    ha_step(ctx)
    assert meta_get(ctx.db, "ha_cards_owed") is None                        # dealt with, and forgotten
    again = posts[n:]
    assert sorted(cards(again)) == sorted([(tried["tag"], "passive"), (lined["tag"], "passive")])
    assert all(len(p["buttons"]) == 4 for p in again)                       # each the item's own card, not the line
    assert nonce_states(ctx, tried["tag"]) == {"void": 6, "unused": 3}      # the attempt's are void, the new card's work
    assert nonce_states(ctx, lined["tag"]) == {"void": 3, "unused": 3}
    assert nonce_states(ctx, untried["tag"]) == {"unused": 3}               # its card's buttons work: nothing is sent
    assert [notification(ctx.db, item["tag"])["result"] for item in (tried, untried, lined)] == ["sent"] * 3
    ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == n + 2 and queue(ctx) == []                         # once, and no re-page for the marks


@pytest.mark.parametrize("revoked", [True, False])
def test_on_another_iphone_every_standing_row_is_ended_with_no_body_sent(tmp_path, revoked):
    ctx, posts = ha_ctx(tmp_path)
    closes, marked, changes, stays = ha_burst(ctx, 4)
    more = ha_burst(ctx, 2, start=100); ha_due(ctx)                         # five cards, and one summary for the sixth
    lined = closes
    ha_answer_row(ctx, lined, "uncertain", "Uncertain: check the session"); ha_step(ctx)   # one card is a line now
    assert notification(ctx.db, lined["tag"])["result"] == "replaced"
    assert notification(ctx.db, SUMMARY_TAG)["result"] == "sent"
    n = len(posts)
    if revoked:
        new = new_iphone(ctx)                                               # the phone lost: revoked, and a new one named
    else:                                                                   # or gateway.toml names another, with no word
        new = enrol(ctx, 3)
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET platform = 'ios' WHERE device_id = ?", (new,))
        ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=new))
    ctx.clock.t += WEEK
    leave(ctx, closes["id"]); mark_still_open(ctx, marked["id"]); reword(ctx, changes["id"], "Both, or neither?")
    restart(ctx, posts)
    ha_step(ctx)
    on = ctx.clock.now()
    ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == n and queue(ctx) == []                             # nothing for a phone that never had them
    rows = {row["tag"]: (row["result"], row["cleared_at"]) for row in ctx.db.execute("SELECT * FROM notifications")}
    stood = [item["tag"] for item in (closes, marked, changes, stays, more[0])] + [SUMMARY_TAG]
    assert {tag: rows[tag] for tag in stood} == {tag: ("cleared", on) for tag in stood}
    assert rows[more[1]["tag"]] == ("summarized", None)                     # no card of its own: its row is as it was
    assert get_item(ctx.db, stays["id"])["notified"]["result"] == "cleared"   # each change to a row is its item's
    assert {r["state"] for r in ctx.db.execute("SELECT state FROM ha_nonces")} <= {"void", "used"}
    assert closed_at(ctx, closes) == on and meta_get(ctx.db, "ha_on_device") == new
    assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 0
    (fresh,) = ha_burst(ctx, 1, session=NIX, start=0xaaa); ha_due(ctx)      # what arrives now is the new phone's
    assert cards(posts[n:]) == [(fresh["tag"], "active")]
    leave(ctx, stays["id"]); ha_step(ctx)
    assert len(posts) == n + 1                                              # and an ended card's close sends nothing


# The fix wave, M12: the notice of an unreachable host whose items are all Positron's names no host on the phone.

@pytest.mark.parametrize("positron, listed, withheld", [(True, False, True), (False, True, True), (False, False, False)])
def test_the_notice_of_a_host_whose_items_are_all_positrons_carries_no_host_name(tmp_path, positron, listed, withheld):
    ctx, posts = ha_ctx(tmp_path)
    on_work = {**D1["asker"], "host": "workhost"}
    if listed:                                                              # gateway.toml lists the host as Positron's
        ctx.cfg = replace(ctx.cfg, positron_hosts=("workhost",))
    poll(ctx, item_id="qna:aaaaaaaaaaa1", asker=on_work, positron=True)
    poll(ctx, item_id="qna:aaaaaaaaaaa2", asker=on_work, positron=positron)
    notice = Notices(ctx).open("host-workhost", ctx.clock.now(), host="workhost", n=2)
    assert notice["ask"] == "workhost unreachable 15 min with 2 open items" and notice["positron"] is False
    ha_due(ctx)
    (post,) = [p for p in posts if p["tag"] == notice["tag"]]
    assert post["level"] == "time-sensitive"
    if withheld:                                                            # the Positron form: the fixed words alone
        assert (post["title"], post["body"]) == ("", "Positron item")
        assert [b["kind"] for b in post["buttons"]] == ["later", "open"]
        assert "workhost" not in json.dumps(post)
    else:
        assert post["body"] == "workhost unreachable 15 min with 2 open items"
        assert [b["kind"] for b in post["buttons"]] == ["read", "open"]
    assert get_item(ctx.db, notice["id"])["ask"] == notice["ask"]           # the app's item is as it was
    other = Notices(ctx).open("scanner-silent", ctx.clock.now())            # and any other notice goes whole
    ha_due(ctx)
    assert [p["body"] for p in posts if p["tag"] == other["tag"]] == [other["ask"]]


# The fix wave, M6: a step reads the JSON only of the items that changed since the step before it.

def test_a_step_judges_only_the_items_that_changed_since_the_one_before(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    quiet = poll(ctx, blocking={"value": False, "how": None, "blocks": None})   # in the stream; it notifies nothing
    item = poll(ctx, item_id="qna:aaaaaaaaaaaa")
    ha_due(ctx)
    assert cards(posts) == [(item["tag"], "active")]
    newest = ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
    assert ctx.notifier.judged < newest                                     # what that step wrote itself, its card's
    ha_step(ctx)                                                            # `notified`, is judged at the next
    assert ctx.notifier.judged == newest                                    # every item as it stands has been judged
    assert [unseen["id"] for unseen in policy._unseen(ctx.db)] == [quiet["id"]]
    assert policy._unseen(ctx.db, after=newest) == []                       # so the next step parses none of them
    asked, whole_unseen, whole_repage = [], policy._unseen, policy.repage

    def unseen(db, after=0):
        found = whole_unseen(db, after)
        asked.append(("arrivals", after, len(found)))
        return found

    def repage(ctx, sender, now, *, after=0):
        asked.append(("repage", after))
        whole_repage(ctx, sender, now, after=after)

    with monkeypatch.context() as patched:                                  # which the step itself is held to: an idle
        patched.setattr(policy, "_unseen", unseen)                          # one asks both for what changed since the
        patched.setattr(policy, "repage", repage)                           # newest seq, and is given no item to parse
        ha_step(ctx)
    assert asked == [("arrivals", newest, 0), ("repage", newest)]
    with txn(ctx.db):                                                       # and the re-page's own read keeps to it: a
        ctx.db.execute("UPDATE ha_arrivals SET still_open = 1 WHERE item_id = ?", (item["id"],))   # row that differs
    still_open = lambda: ctx.db.execute("SELECT still_open FROM ha_arrivals WHERE item_id = ?",
                                        (item["id"],)).fetchone()[0]
    policy.repage(ctx, ctx.notifier.sender, ctx.clock.now(), after=newest)  # from its item's mark, the item unchanged
    assert still_open() == 1                                                # since, is not read
    policy.repage(ctx, ctx.notifier.sender, ctx.clock.now())                # as it is where every item is
    assert still_open() == 0 and queue(ctx) == []
    with txn(ctx.db):                                                       # a change is judged at the next step
        put_item(ctx.db, {**get_item(ctx.db, quiet["id"]), "blocking": D1["blocking"]}, ctx.clock.now(), ctx.tag_key)
    assert [unseen["id"] for unseen in policy._unseen(ctx.db, after=newest)] == [quiet["id"]]
    ha_step(ctx)
    assert arrivals(ctx)[quiet["id"]] == ("waiting", 0) and ctx.notifier.judged > newest
    ha_step(ctx, 14400)
    mark_still_open(ctx, item["id"])                                        # a mark turns, and the gateway restarts
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.ha.post)
    assert ctx.notifier.judged == 0                                         # a new notifier has judged nothing yet
    ha_step(ctx)                                                            # the re-page all the same, in the place
    assert cards(posts)[1:] == [(quiet["tag"], "active"), (item["tag"], "passive")]   # after the other item's card
    policy.repage(ctx, ctx.notifier.sender, ctx.clock.now(), after=ctx.notifier.judged)   # nothing since: no row read
    assert len(posts) == 3 and queue(ctx) == []


def test_a_step_that_fails_leaves_what_changed_to_be_judged_again(tmp_path, monkeypatch):
    ctx, posts = ha_ctx(tmp_path)
    ha_step(ctx)
    judged = ctx.notifier.judged
    item = poll(ctx)

    def fails(*args, **kw):
        raise RuntimeError("the step's own")

    with monkeypatch.context() as patched:
        patched.setattr(policy, "note_arrivals", fails)
        with pytest.raises(RuntimeError):
            ha_step(ctx)
    assert ctx.notifier.judged == judged and arrivals(ctx) == {}
    ha_step(ctx)
    assert arrivals(ctx) == {item["id"]: ("waiting", 0)} and ctx.notifier.judged > judged


def test_the_notifier_composes_every_link_from_the_configurations_origin(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    origin = ctx.cfg.origin
    step = partial(ha_step, ctx)
    items = ha_burst(ctx, 6)                                # five cards and one join: a summary
    step(); step(20)
    answer_refused(ctx, items[0]["id"]); step()             # a close that failed: a replacement, then its clear
    notify = [p for p in posts if p["op"] == "notify"]
    assert len(notify) == 7 and summaries(posts) != []
    for body in notify:
        page = "/stream" if body["tag"] == SUMMARY_TAG else "/item/" + body["tag"]
        assert body["url"] == origin + page
        assert [button["uri"] for button in body["buttons"] if button["kind"] == "open"] in ([], [origin + page])


# The fix wave of the notifications' whole-branch review, M1: in the web mode `ha_iphone` is a browser's pairing, and
# the same phone paired again has another device id.

def web_phone(tmp_path):
    """`ha_ctx` in the web mode, on with the phone's browser, `Phone Safari`, and a card on it for each of two polls:
    the context, its posts, the phone's device id and the two items."""
    ctx, posts = ha_ctx(tmp_path)
    phone = enrol_web(ctx, 4, "Phone Safari")
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=phone))
    ha_step(ctx)                                            # the turning on with the browser's pairing
    waits, closes = poll(ctx, item_id="qna:aaaaaaaaaaaa"), poll(ctx, item_id="qna:bbbbbbbbbbbb")
    ha_due(ctx)
    assert len(posts) == 2 and nonce_states(ctx, waits["tag"]) == {"unused": 3}
    return ctx, posts, phone, waits, closes


def test_the_same_phone_paired_again_keeps_its_cards_and_is_given_working_ones(tmp_path):
    ctx, posts, phone, waits, closes = web_phone(tmp_path)
    revoke_device(ctx.db, phone, ctx.clock.now(), ha_iphone=phone)   # as `pair` offers: the older entry
    ha_step(ctx)
    assert not ctx.notifier.on() and nonce_states(ctx, waits["tag"]) == {"void": 3}
    again = enrol_web(ctx, 5, "Phone Safari")               # the same phone's browser, paired again under its name
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=again))
    restart(ctx, posts)                                     # gateway.toml names the new id: a restart
    ha_step(ctx, 5)
    assert meta_get(ctx.db, "ha_on_device") == again and meta_get(ctx.db, "ha_cards_owed") is None
    assert sorted(cards(posts[2:])) == sorted([(waits["tag"], "passive"), (closes["tag"], "passive")])
    assert all(len(post["buttons"]) == 4 for post in posts[2:])            # each the item's own card again
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["sent", "sent"]
    assert nonce_states(ctx, waits["tag"]) == {"void": 3, "unused": 3}     # and its buttons work
    assert get_item(ctx.db, waits["id"])["notified"]["count"] == 2
    answer_refused(ctx, closes["id"]); ha_step(ctx, 5)      # and a card that closes is withdrawn from that phone
    assert [(post["op"], post["tag"], len(post.get("buttons", []))) for post in posts[4:]] == [
        ("notify", closes["tag"], 0), ("clear", closes["tag"], 0)]
    ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == 6 and queue(ctx) == []
    assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 5            # counted, as a fresh card is


@pytest.mark.parametrize("other", ["still active", "another name", "a native pairing"])
def test_a_device_that_is_not_the_same_phone_paired_again_is_another_phone_as_it_was(tmp_path, other):
    if other == "a native pairing":                         # the iPhone's own pairing revoked, as a lost phone's is
        ctx, posts = ha_ctx(tmp_path)
        phone = ctx.cfg.ha.iphone
        with txn(ctx.db):                                   # a native pairing's row, as a store may hold one
            ctx.db.execute("UPDATE devices SET platform = 'ios' WHERE device_id = ?", (phone,))
        waits, closes = poll(ctx, item_id="qna:aaaaaaaaaaaa"), poll(ctx, item_id="qna:bbbbbbbbbbbb")
        ha_due(ctx)
    else:
        ctx, posts, phone, waits, closes = web_phone(tmp_path)
    if other != "still active":                             # else gateway.toml names another, the first never revoked
        revoke_device(ctx.db, phone, ctx.clock.now(), ha_iphone=phone)
        ha_step(ctx)
    name = {"still active": "Phone Safari", "another name": "Tablet Safari", "a native pairing": "iPhone"}[other]
    new = enrol_web(ctx, 5, name)
    if other == "a native pairing":
        names = dict(ctx.db.execute("SELECT device_id, name FROM devices").fetchall())
        assert names[phone] == names[new] == "iPhone"       # its name, and no browser's pairing all the same
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=new))
    restart(ctx, posts)
    ha_step(ctx, 5)
    on = ctx.clock.now()
    leave(ctx, closes["id"]); ha_step(ctx, 5); ha_step(ctx, 3600)
    assert len(posts) == 2 and queue(ctx) == [] and meta_get(ctx.db, "ha_on_device") == new
    rows = [(row["result"], row["cleared_at"]) for row in ctx.db.execute("SELECT * FROM notifications")]
    assert rows == [("cleared", on)] * 2                    # ended in the store, with nothing sent
    assert {row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}


# P1 of the notifications' review (Task 1), as ruled: the notifier hands the configuration's origin to each line it
# makes at the attempt (`Notifier._line_text`), a line of the vocabulary and one read where it stands alike. Each line
# below fills its item's replacement under a shorter origin's link to its last byte, in text of two bytes a character,
# so that under the context's origin, whose link is longer, it cannot stand.

def test_a_replacements_line_is_measured_at_the_attempt_under_the_configurations_origin(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    origin, short, tz, key = ctx.cfg.origin, "https://a.bc", ctx.cfg.tz, ctx.tag_key
    closes, refused = poll(ctx, item_id="qna:aaaaaaaaaaaa"), poll(ctx, item_id="qna:bbbbbbbbbbbb")
    ha_due(ctx)
    assert len(posts) == 2
    bare = lambda origin: {**compose.compose_replacement(closes, "x", key=key, origin=origin), "body": ""}
    spare = lambda origin: 3000 - len(compose.encode(bare(origin)))        # the bytes left for the line
    filling = lambda n: "\u00e9" * (n // 2) + "x" * (n % 2)            # n bytes of UTF-8, under 1,500 characters
    assert spare(short) == spare(origin) + len(origin) - len(short)
    # the withdrawal of a close that failed, the only one said (J261): its line stands under the shorter link, and
    # under the origin it is `Not sent`, since `not_done` has no Positron form (compose's own tests hold those forms)
    frame = vocab_line(REPLACEMENTS["withdrawn"], tz, reason="Not done: ", time=ts(ctx.clock.now()))
    quoted = filling(spare(short) - len(frame.encode()))
    with txn(ctx.db):
        closed = put_item(ctx.db, close(get_item(ctx.db, closes["id"]), "resolved_elsewhere", "not_done",
                                        ctx.clock.now(), tz, reason=quoted), ctx.clock.now(), key)
    assert policy.failed(closed)
    withdrawn = compose.replacement_text(closed, "withdrawn", tz, origin=short)
    assert withdrawn == closed["reason"]["text"] + frame.removeprefix("Not done: ")
    assert len(withdrawn.encode()) == spare(short)
    ha_step(ctx)
    assert [(post["op"], post["tag"], post.get("body")) for post in posts[2:]] == [
        ("notify", closes["tag"], "Not sent"), ("clear", closes["tag"], None)]
    # a line of the vocabulary that takes a key, and a receipt's text, read where it stands: each is `Not sent`
    paned = {"code": "answered_in_pane", "args": {"key": filling(spare(short) - len(vocab_line(
        REPLACEMENTS["answered_in_pane"], tz, key="").encode()))}}
    said = filling(spare(short))
    answer_id = ha_answer_row(ctx, refused, "refused", said)
    read = {"code": "receipt", "args": {"answer_id": answer_id}}
    item = get_item(ctx.db, refused["id"])
    assert compose.replacement_text(item, "answered_in_pane", tz, origin=short, **paned["args"]).endswith(
        paned["args"]["key"] + ")")
    assert compose.line_or_not_sent(item, said, short) == said             # each stands under the shorter link
    assert ctx.notifier._line_text(item, paned) == ctx.notifier._line_text(item, read) == "Not sent"
    ha_step(ctx)
    assert [(post["op"], post["tag"], post["body"]) for post in posts[4:]] == [("notify", refused["tag"], "Not sent")]
    assert all(len(compose.encode(post)) <= 3000 for post in posts)


# The review of 8c4abc88, finding 7: John's own reply takes his chat out as `moved_on` (C1.8's rule 10), and that is
# no news to him: its card is cleared with no line. A session that went on by itself was still said, until J261 (John,
# 2026-12-21): now no close is said that went well, the session's going on by itself and its end among them.

def _johns_reply(ctx, chat, via="app"):
    from agent_inbox.executors.discussion import delivery
    from agent_inbox.model import blank_message
    from agent_inbox.store import put_message
    message = blank_message(chat["id"], "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "john", ts(ctx.clock.now()))
    message.update(text="Take the first.", via=via, delivery=delivery("sent", None))
    put_message(ctx.db, message, ctx.clock.now(), "turn:app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", False)


def _moved_on(ctx, chat):
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, chat["id"]), "resolved_elsewhere", "moved_on", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)


def test_a_chat_that_johns_own_reply_took_out_as_moved_on_has_its_card_cleared_with_no_line(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    assert [post["op"] for post in posts] == ["notify"] and posts[0]["tag"] == chat["tag"]
    ha_step(ctx, 30)
    _johns_reply(ctx, chat)                                    # he opens the app and answers there
    ha_step(ctx, 5)
    _moved_on(ctx, chat)                                       # the session works on it: the chat leaves the stream
    ha_step(ctx, 5); ha_step(ctx, 30)
    assert [(post["op"], post["tag"]) for post in posts[1:]] == [("clear", chat["tag"])]
    assert not any("moved on" in str(post.get("body")) for post in posts)
    assert notification(ctx.db, chat["tag"])["result"] == "cleared"
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals").fetchone()["closed_at"] is not None
    ha_step(ctx, 60)
    assert len(posts) == 2                                     # dealt with once


def test_a_chat_that_leaves_because_it_asks_nothing_has_its_card_cleared_with_no_line(tmp_path):
    # J93: a chat that is no question for his own words leaves quietly, with no notification of its leaving.
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    assert [post["op"] for post in posts] == ["notify"] and posts[0]["tag"] == chat["tag"]
    ha_step(ctx, 30)
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, chat["id"]), "resolved_elsewhere", "nothing_asked", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)
    assert not policy.failed(get_item(ctx.db, chat["id"]))
    ha_step(ctx, 5); ha_step(ctx, 30)
    assert [(post["op"], post["tag"]) for post in posts[1:]] == [("clear", chat["tag"])]
    assert not any("Nothing asked" in str(post.get("body")) for post in posts)
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals").fetchone()["closed_at"] is not None
    ha_step(ctx, 60)
    assert len(posts) == 2                                     # dealt with once


def test_a_chat_whose_session_went_on_by_itself_is_cleared_with_no_line_too(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    _johns_reply(ctx, chat)                                    # a message of his from before the card: not this close's
    ha_step(ctx, 5)
    ha_due(ctx)
    assert [post["op"] for post in posts] == ["notify"]
    ha_step(ctx, 30)
    _moved_on(ctx, chat)
    ha_step(ctx, 5); ha_step(ctx, 30)
    assert [post["op"] for post in posts[1:]] == ["clear"]                  # J261: no line, `Session moved on` or other
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals").fetchone()["closed_at"] is not None


def test_another_close_after_a_reply_of_his_is_cleared_with_no_line_as_any_that_went_well(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    ha_step(ctx, 30)
    _johns_reply(ctx, chat)
    with txn(ctx.db):
        put_item(ctx.db, close(get_item(ctx.db, chat["id"]), "resolved_elsewhere", "session_ended", ctx.clock.now(),
                               ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)
    ha_step(ctx, 5); ha_step(ctx, 30)
    assert [post["op"] for post in posts[1:]] == ["clear"]                  # J261: no `Session ended` line


def test_a_chat_that_the_reply_to_his_message_brings_back_notifies_as_an_arrival_once(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    ha_step(ctx, 30)
    _johns_reply(ctx, chat)
    _moved_on(ctx, chat)
    ha_step(ctx, 5); ha_step(ctx, 30)
    assert [post["op"] for post in posts] == ["notify", "clear"]
    ha_step(ctx, WINDOW_S)                                     # past its group's window, so that its place is the first
    with txn(ctx.db):                                          # the reply to his message brings the chat back
        back = put_item(ctx.db, reopen(get_item(ctx.db, chat["id"])), ctx.clock.now(), ctx.tag_key)
        arrive_again(ctx.db, chat["id"], ctx.clock.now())
    ha_step(ctx); ha_step(ctx, 19)
    assert len(posts) == 2                                     # its 20 s, as any arrival's
    ha_step(ctx, 1)
    assert [post["op"] for post in posts[2:]] == ["notify"] and posts[2]["tag"] == back["tag"]
    assert posts[2]["level"] == "active" and posts[2]["buttons"] != []
    ha_step(ctx, 60); ha_step(ctx, 3600)
    assert len(posts) == 3                                     # once
