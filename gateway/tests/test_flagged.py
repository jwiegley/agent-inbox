"""A session that John flagged as his to deal with at the computer (J272 of 2026-12-23, CC-248): every item of it in the
stream is stamped by the store, is counted nowhere and notifies nobody, as a conductor's or a steward's is
(`lifecycle.unlisted`), and its cards are taken off the phone as those of an item that left; nothing of it is closed,
and as the flag goes it is all a row again, what came under the flag notifying as new. On the pattern of
`tests/test_theirs.py`, one check a reader."""
import json
from functools import partial

from agent_inbox import flags, health
from agent_inbox.api.reads import current_counts
from agent_inbox.lifecycle import FLAGGED_SQL, UNLISTED_SQL, counts, flagged, inbox_badge, inbox_row, unlisted
from agent_inbox.notify.policy import card_item, closed, failed, level_of, summarized
from agent_inbox.store import get_item, notification, open_items, put_item, session_flags, txn
from tests.helpers import ARES, CTX_NOW, ha_burst, ha_ctx, ha_due, ha_step, poll, push_ctx, pushes, run

OTHER = "9c8d7e6f-1794000001"  # a session of no flag


def flag(ctx, session=ARES, at=None):
    return flags.flag(ctx, session, at=ctx.clock.now() if at is None else at, by="7c1e2b9a40d3", host="hera",
                      now=ctx.clock.now())


def theirs(ctx, item_id="qna:00000000000b", **fields):
    """D1's poll stored under another session's name."""
    item = poll(ctx, item_id=item_id, **fields)
    with txn(ctx.db):
        return put_item(ctx.db, {**item, "asker": {**item["asker"], "session_id": OTHER}}, ctx.clock.now(), ctx.tag_key)


# The stamp.

def test_the_store_stamps_each_item_of_a_flagged_session_in_the_stream_and_no_other(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    mine, other = poll(ctx), theirs(ctx)
    assert "flagged" not in mine["asker"]
    flag(ctx)
    assert get_item(ctx.db, mine["id"])["asker"]["flagged"] is True       # stamped at the press: every page hears it
    assert "flagged" not in get_item(ctx.db, other["id"])["asker"]
    new = poll(ctx, item_id="qna:00000000000c")                           # and a new one of the session as it comes
    assert new["asker"]["flagged"] is True and new["stream"] == "blocking" and new["state"] == "open"
    given = poll(ctx, item_id="qna:00000000000d", asker={**mine["asker"], "flagged": True, "session_id": OTHER})
    assert "flagged" not in given["asker"]                                # the stamp is the store's alone
    assert flags.unflag(ctx, ARES, ctx.clock.now()) and not flags.unflag(ctx, ARES, ctx.clock.now())
    assert all("flagged" not in item["asker"] for item in open_items(ctx.db))
    assert session_flags(ctx.db) == {}


def test_an_item_out_of_the_stream_is_never_stamped_and_the_stamp_moves_its_rev_alone(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    mine = poll(ctx)
    flag(ctx)
    stamped = get_item(ctx.db, mine["id"])
    assert stamped["rev"] == mine["rev"] + 1 and stamped["display_digest"] == mine["display_digest"]
    assert {key: value for key, value in stamped.items() if key not in ("seq", "rev", "asker")} == {
        key: value for key, value in mine.items() if key not in ("seq", "rev", "asker")}
    with txn(ctx.db):
        gone = put_item(ctx.db, {**stamped, "state": "marked_read", "stream": None}, ctx.clock.now(), ctx.tag_key)
    assert "flagged" not in gone["asker"]


# The readers of the rule.

def test_a_flagged_sessions_items_are_counted_nowhere_and_notify_nobody(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    mine, other = poll(ctx), theirs(ctx)
    flag(ctx)
    mine = get_item(ctx.db, mine["id"])
    assert flagged(mine) and unlisted(mine) and not inbox_row(mine) and level_of(mine) is None
    assert card_item(ctx.db, mine["tag"]) is None and card_item(ctx.db, other["tag"]) is not None
    assert counts([mine], set())["unread"] == 0 and counts([mine, other], set())["unread"] == 1
    assert inbox_badge([mine, other]) == 1 and current_counts(ctx)["unread"] == 1
    assert health._open_by_host(ctx.db) == {"hera": (1, 1)}
    assert not flagged(other) and not unlisted(other) and inbox_row(other) and level_of(other) == "blocking"


def test_the_stores_reading_of_the_flag_is_the_same_rule(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    poll(ctx), theirs(ctx), poll(ctx, item_id="qna:00000000000c", asker={
        **poll(ctx)["asker"], "steward": "nix-steward"})
    flag(ctx)
    rows = ctx.db.execute(f"SELECT items.data, {FLAGGED_SQL} AS flagged, {UNLISTED_SQL} AS unlisted FROM items "
                          "ORDER BY items.id").fetchall()
    assert [bool(row["flagged"]) for row in rows] == [flagged(json.loads(row["data"])) for row in rows]
    assert [bool(row["unlisted"]) for row in rows] == [unlisted(json.loads(row["data"])) for row in rows]
    assert [bool(row["flagged"]) for row in rows] == [False, True, True]             # by id: the other session first


def test_nothing_of_a_flagged_session_arrives_and_it_arrives_as_new_once_the_flag_goes(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    flag(ctx)
    item = poll(ctx)
    due(); step(60); step(3600)
    assert posts == [] and ctx.db.execute("SELECT COUNT(*) FROM ha_arrivals").fetchone()[0] == 0
    flags.unflag(ctx, ARES, ctx.clock.now())
    due()
    assert [(post["op"], post["tag"]) for post in posts] == [("notify", item["tag"])]


def test_a_card_on_the_phone_is_cleared_with_no_line_and_not_again_at_each_step(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step, due = partial(ha_step, ctx), partial(ha_due, ctx)
    item = poll(ctx, state="uncertain", reason={"code": "uncertain", "text": "Uncertain: check the session",
                                                "at": "2026-11-07T22:20:00.000Z"})   # a reason that is a failure's
    due()
    assert [post["op"] for post in posts] == ["notify"]
    flag(ctx)
    stamped = get_item(ctx.db, item["id"])
    assert closed(stamped) and not failed(stamped)
    step()
    cleared_at = ctx.clock.now()
    step(30); step(3600)
    assert [(post["op"], post["tag"]) for post in posts[1:]] == [("clear", item["tag"])]
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals").fetchone()["closed_at"] == cleared_at   # dealt with once
    flags.unflag(ctx, ARES, ctx.clock.now())
    step()                                                               # back: what he was told of is not told again
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals").fetchone()["closed_at"] is None
    step(60); step(3600)
    assert [post["op"] for post in posts[1:]] == ["clear"]
    assert notification(ctx.db, item["tag"])["result"] == "cleared"


def test_the_summary_counts_none_of_a_flagged_session(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    burst = ha_burst(ctx, 7, session=ARES)
    ha_due(ctx)
    assert len(summarized(ctx.db)) == 2
    flag(ctx)
    assert summarized(ctx.db) == []
    assert all(get_item(ctx.db, item["id"])["asker"].get("flagged") for item in burst)


def test_a_push_device_is_sent_no_card_its_card_is_named_stale_and_its_badge_counts_none(tmp_path):
    ctx, _, (mac,) = push_ctx(tmp_path)
    sender = ctx.notifier.push
    mine, other = poll(ctx), theirs(ctx)
    ha_due(ctx)
    assert sorted(body["tag"] for _, body in pushes(ctx)) == sorted([mine["tag"], other["tag"]])
    flag(ctx)
    ha_step(ctx, 1)
    stamped_at = ctx.clock.now()
    ha_step(ctx, 30)
    assert len(pushes(ctx)) == 2 and sender.queued() == []                # no line: the flag failed nothing
    assert ctx.db.execute("SELECT closed_at FROM push_cards WHERE tag = ?", (mine["tag"],)).fetchone()[0] == stamped_at
    assert sender._stale(mac, "0" * 16) == [mine["tag"]]
    late = poll(ctx, item_id="qna:00000000000c")
    with txn(ctx.db):
        sender.enqueue(mac, late["tag"], "item", CTX_NOW, level="active", decision=9)
    run(sender.pump(ctx.clock.now()))
    assert len(pushes(ctx)) == 2                                         # its card is dropped unposted
    with txn(ctx.db):
        sender.join(mac, get_item(ctx.db, late["id"]), CTX_NOW, decision=10, counts=False)
    assert sender._joined(mac) == []


# Nothing of the gateway's own in a flagged session.

def test_auto_approve_takes_nothing_and_no_review_is_submitted_in_a_flagged_session(tmp_path):
    from agent_inbox import settings
    from agent_inbox.executors import ownsubmit
    from tests.helpers import make_ctx
    from tests.test_auto_approve import asked
    from tests.test_own_submit import review
    ctx = make_ctx(tmp_path)
    settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())

    async def taken(item):
        with txn(ctx.db):
            return ownsubmit.take(ctx, item, ctx.clock.now())
    for item in (asked(), review()):
        session = item["asker"]["session_id"]
        flag(ctx, session)
        assert not ownsubmit.approving(ctx.db, item) and run(taken(item)) is None
        flags.unflag(ctx, session, ctx.clock.now())
        assert run(taken(item))["state"] == "sending"                    # and as before once the flag is gone
    assert ownsubmit.approving(ctx.db, asked())


def test_the_gateways_own_goal_resume_is_dropped_at_the_flag_and_none_is_judged_while_it_stands(tmp_path):
    from agent_inbox.executors import goalresume
    ctx, _ = ha_ctx(tmp_path)
    entry = {"item": "qna:2b3b5c56de32", "session": ARES, "host": "hera", "after": "Go on.", "at": ctx.clock.now(),
             "tries": 0, "typed_at": None, "seen": None, "event": None, "goal": None}
    with txn(ctx.db):
        goalresume._write(ctx.db, [entry])
    flag(ctx)
    assert not goalresume.on_its_way(ctx.db, ARES)
    with txn(ctx.db):
        goalresume._write(ctx.db, [entry])                                # one kept since, as a reply's typing keeps it
    ctx.clock.t += 10 * goalresume.LAST_S
    assert goalresume.due(ctx, {}, {}, ctx.clock.now()) == [] and goalresume.on_its_way(ctx.db, ARES)
    flags.unflag(ctx, ARES, ctx.clock.now())
    goalresume.due(ctx, {}, {}, ctx.clock.now())
    assert not goalresume.on_its_way(ctx.db, ARES)                       # judged again once the flag is gone
