"""A session that John flagged as his to deal with at the computer (J272 of 2026-12-23, CC-248): every item of it in the
stream is stamped by the store, is counted nowhere and notifies nobody, as a conductor's or a steward's is
(`lifecycle.unlisted`), and its cards are taken off the phone as those of an item that left; nothing of it is closed,
and as the flag goes it is all a row again, what came under the flag notifying as new. On the pattern of
`tests/test_theirs.py`, one check a reader."""
import json
from functools import partial

import pytest

from agent_inbox import flags, health
from agent_inbox.api.reads import current_counts
from agent_inbox.clock import ts
from agent_inbox.lifecycle import FLAGGED_SQL, UNLISTED_SQL, counts, flagged, inbox_badge, inbox_row, unlisted
from agent_inbox.notify.policy import card_item, closed, failed, level_of, summarized
from agent_inbox.store import get_item, notification, open_items, put_item, session_flags, txn
from tests.helpers import ARES, CTX_NOW, blocking_chat, ha_burst, ha_ctx, ha_due, ha_step, poll, push_ctx, pushes, run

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


# The two calls.

def call(ctx, method, path, body=None):
    """A signed call of the phone's (`ha_ctx`'s iPhone): `(status, body)`."""
    from agent_inbox.api.app import build_app
    from tests.helpers import client_for, signed

    async def go():
        async with client_for(build_app(ctx)) as client:
            got = await signed(client, method, path, body=b"" if body is None else json.dumps(body).encode(),
                               keyid=ctx.cfg.ha.iphone + ".sig", scalar=1, created=int(ctx.clock.now()))
            return got.status, await got.json()
    return run(go())


def due(ctx, seconds=4):
    ctx.clock.advance(seconds)
    run(ctx.holds.tick(ctx.clock.now()))


def pressed(ctx, item, hold_ms=3000, at=None):
    from agent_inbox.clock import ts
    return call(ctx, "POST", f"/v1/items/{item['id']}/flag",
                {"given_at": ts(ctx.clock.now() if at is None else at), "hold_ms": hold_ms})


def test_the_held_flag_marks_no_item_and_flags_the_session_from_the_press_as_it_falls_due(tmp_path):
    # ske3: a flag changes nothing of the item it was pressed on, so its hold writes none: no device sees it `held`
    from agent_inbox.clock import ts
    ctx, _ = ha_ctx(tmp_path)
    item, other = poll(ctx), theirs(ctx)
    given = ctx.clock.now() - 2
    last = ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
    status, body = pressed(ctx, item, at=given)
    assert status == 202 and (body["op"], body["target"]) == ("flag", item["id"]) and body["hold_id"]
    assert get_item(ctx.db, item["id"]) == item and session_flags(ctx.db) == {}
    assert ctx.db.execute("SELECT COUNT(*) FROM events WHERE type = 'item' AND seq > ?", (last,)).fetchone()[0] == 0
    due(ctx)
    back = get_item(ctx.db, item["id"])
    assert (back["state"], back["stream"], back["reason"], back["asker"]["flagged"]) == (
        "open", "blocking", None, True)                                   # as it was, and the session's flag on it
    assert flags.flagged_at(ctx.db, ARES) == given and session_flags(ctx.db)[ARES]["by"] == ctx.cfg.ha.iphone
    assert "flagged" not in get_item(ctx.db, other["id"])["asker"]
    fleet = {row["id"]: row for row in ctx.fleet.refresh(ctx.clock.now())["sessions"]}
    assert fleet[ARES]["flagged_at"] == ts(given)
    assert all(row["flagged_at"] is None for session, row in fleet.items() if session != ARES)


def test_its_undo_flags_nothing_and_the_item_is_as_it_was_throughout(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx, state="uncertain")
    status, body = pressed(ctx, item)
    assert call(ctx, "DELETE", f"/v1/holds/{body['hold_id']}")[0] == 200
    due(ctx)
    assert get_item(ctx.db, item["id"]) == item and session_flags(ctx.db) == {}


def test_an_answer_on_its_way_is_no_reason_to_refuse_a_flag(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    with txn(ctx.db):
        sending = put_item(ctx.db, {**item, "state": "sending", "stream": None}, ctx.clock.now(), ctx.tag_key)
    assert pressed(ctx, sending)[0] == 202
    due(ctx)
    assert ARES in session_flags(ctx.db) and get_item(ctx.db, item["id"])["state"] == "sending"


def test_a_flag_from_an_item_that_left_flags_its_session_and_leaves_the_item_as_it_is(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    with txn(ctx.db):
        gone = put_item(ctx.db, {**item, "state": "marked_read", "stream": None}, ctx.clock.now(), ctx.tag_key)
    assert pressed(ctx, gone)[0] == 202
    due(ctx)
    assert get_item(ctx.db, item["id"])["state"] == "marked_read" and ARES in session_flags(ctx.db)


def test_a_flag_is_refused_where_there_is_no_session_of_his_to_flag(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    mine = poll(ctx)
    steward = poll(ctx, item_id="qna:00000000000c", asker={**mine["asker"], "steward": "nix-steward"})
    nameless = poll(ctx, item_id="qna:00000000000d", asker={**mine["asker"], "session_id": None})
    assert pressed(ctx, steward)[1]["error"]["code"] == "not_flaggable"
    assert pressed(ctx, nameless)[1]["error"]["code"] == "not_flaggable"
    assert call(ctx, "POST", "/v1/items/qna:00000000000e/flag", {"given_at": "2026-11-07T22:20:00.000Z",
                                                                 "hold_ms": 0})[0] == 404
    bad = call(ctx, "POST", f"/v1/items/{mine['id']}/flag", {"given_at": "now", "hold_ms": 0})
    assert bad[1]["error"]["code"] == "malformed" and len(session_flags(ctx.db)) == 0
    assert pressed(ctx, mine)[0] == 202
    assert pressed(ctx, mine)[0] == 202                                  # a second press: its own hold, no item held


def test_the_sessions_own_toggle_sets_and_takes_off_its_flag_with_no_hold(tmp_path):
    from agent_inbox.clock import ts
    from tests.helpers import NIX
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    status, body = call(ctx, "POST", f"/v1/sessions/{ARES}/flag", {"flagged": True})
    assert (status, body) == (200, {"session_id": ARES, "flagged_at": ts(ctx.clock.now())})
    assert get_item(ctx.db, item["id"])["asker"]["flagged"] is True
    assert call(ctx, "POST", f"/v1/sessions/{ARES}/flag", {"flagged": False}) == (
        200, {"session_id": ARES, "flagged_at": None})
    assert "flagged" not in get_item(ctx.db, item["id"])["asker"]
    assert call(ctx, "POST", f"/v1/sessions/{NIX}/flag", {"flagged": True})[1]["error"]["code"] == "not_flaggable"
    assert call(ctx, "POST", f"/v1/sessions/{OTHER}/flag", {"flagged": True})[1]["error"]["code"] == \
        "session_not_listed"
    assert call(ctx, "POST", f"/v1/sessions/{OTHER}/flag", {"flagged": False})[0] == 200   # off always goes through
    assert call(ctx, "POST", f"/v1/sessions/{ARES}/flag", {"flagged": "yes"})[1]["error"]["code"] == "malformed"
    ops = [row["op"] for row in ctx.db.execute("SELECT op FROM audit WHERE op = 'session-flag'")]
    assert len(ops) >= 3


# Clearing by itself: when HE moved the session on after the press, and by nothing else.

_JUDGES: dict = {}  # by context: the rule-9 judge that its clearing steps share, as an engine's ticks do


def gone_judge(ctx, sessions, hosts=None):
    """The judge of a session that its listing lacks, `currency.Currency._session_gone` over the context's listings
    as they stand, kept from one step to the next as the engine keeps it."""
    from types import SimpleNamespace
    from agent_inbox.currency import Currency
    judge = _JUDGES.get(id(ctx))
    if judge is None or judge[0] is not ctx:
        held = Currency.__new__(Currency)
        held._gone, held._gone_judged = {}, set()
        judge = _JUDGES[id(ctx)] = (ctx, held)
    listings = hosts if hosts is not None else getattr(ctx.sources, "hosts", None) or ctx.catalog.hosts()
    snap = SimpleNamespace(sessions=sessions, hosts=listings, now=ctx.clock.now())
    return lambda session_id, host: judge[1]._session_gone({"asker": {"session_id": session_id, "host": host}}, snap)


def gone_forgotten(ctx):
    """The end of the engine's withdrawal pass: the runs of the sessions that this tick did not judge, forgotten."""
    held = _JUDGES[id(ctx)][1]
    held._gone = {session_id: run for session_id, run in held._gone.items() if session_id in held._gone_judged}
    held._gone_judged = set()


def judged(ctx, sessions=None, hosts=None):
    """One clearing step, its reads of records awaited: whether the session ARES's or the Pi reader's flag stands."""
    import asyncio

    async def go():
        listed = getattr(ctx.sources, "sessions", None) or ctx.catalog.sessions()
        listed = listed if sessions is None else sessions
        tasks = flags.due(ctx, {}, listed, ctx.clock.now(), gone_judge(ctx, listed, hosts))
        gone_forgotten(ctx)
        await asyncio.gather(*tasks)
    run(go())


def cleared_by(ctx):
    return [json.loads(row["body"])["reason"] for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'session-flag-cleared' ORDER BY seq")]


def answered(ctx, item, op="answer", state="recorded", given=None, device="7c1e2b9a40d3", code=None):
    """A row of `answers` for `item`, as a write of the app's leaves it."""
    from agent_inbox.clock import ts
    from agent_inbox.receipts import new_receipt
    import uuid
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
                       "payload, signature, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, ?)",
                       (device, str(uuid.uuid4()), op, item["id"], "0" * 64, state,
                        json.dumps(new_receipt(state, code, "x", ctx.clock.now())),
                        json.dumps({"given_at": ts(ctx.clock.now() if given is None else given)}), ctx.clock.now()))


def test_an_answer_or_a_message_of_his_from_the_app_clears_it_and_nothing_else_of_the_apps(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    for op, state, given, device, code in [
            ("answer", "recorded", CTX_NOW - 5, "7c1e2b9a40d3", None),    # given before the press, still in its hold
            ("answer", "refused", None, "7c1e2b9a40d3", None),            # came to nothing
            ("answer", "held", None, "7c1e2b9a40d3", None),               # still on its way
            ("answer", "recorded", None, "gateway", None),                # Auto-approve's
            ("answer", "recorded", None, "7c1e2b9a40d3", "stayed"),       # Stay blocked, which types nothing
            ("read", "recorded", None, "7c1e2b9a40d3", None)]:            # a Mark read moves nothing on
        flag(ctx)
        ctx.clock.t += 1
        answered(ctx, item, op, state, given, device, code)
        judged(ctx)
        assert ARES in session_flags(ctx.db), (op, state, device, code)
        flags.unflag(ctx, ARES, ctx.clock.now())
    for op in ("answer", "message", "reply", "resend", "chat"):
        flag(ctx)
        ctx.clock.t += 1
        answered(ctx, item, op)
        judged(ctx)
        assert ARES not in session_flags(ctx.db), op
    assert cleared_by(ctx) == ["app"] * 5
    assert "flagged" not in get_item(ctx.db, item["id"])["asker"]          # a row again, as it was


def closed_there(ctx, item, code="answered_in_pane", **more):
    from agent_inbox.lifecycle import close
    with txn(ctx.db):
        put_item(ctx.db, close({**get_item(ctx.db, item["id"]), **more}, "resolved_elsewhere", code, ctx.clock.now(),
                               ctx.cfg.tz, variant=0), ctx.clock.now(), ctx.tag_key)


def test_a_dialog_answered_at_the_terminal_clears_it_but_not_a_suggested_reply_a_hold_or_another_close(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    flag(ctx)
    ctx.clock.t += 1
    from agent_inbox.readers.wardenheld import HOLD_CALL
    from agent_inbox.shape.wardenhold import WARDEN_RULE
    from agent_inbox.suggested import REPLY_CALL
    native = poll(ctx)["native"]
    suggested = poll(ctx, item_id="page:00000000000a", native={**native, "tool_use_id": REPLY_CALL + "x"})
    held = poll(ctx, item_id="page:00000000000b", native={**native, "tool_use_id": HOLD_CALL + "y"},
                risk={"level": "risky", "rule": WARDEN_RULE, "context_word": None})
    closed_there(ctx, suggested)
    closed_there(ctx, held)
    closed_there(ctx, poll(ctx, item_id="qna:00000000000e"), code="superseded")
    judged(ctx)
    assert ARES in session_flags(ctx.db)
    closed_there(ctx, poll(ctx, item_id="qna:00000000000f"))
    judged(ctx)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["dialog"]


def test_a_dialog_that_closed_before_the_press_clears_nothing(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    closed_there(ctx, poll(ctx))
    ctx.clock.t += 1
    flag(ctx)
    judged(ctx)
    assert ARES in session_flags(ctx.db)


def test_a_session_that_its_listing_lacks_loses_its_flag_as_rule_9_judges_it_gone_and_one_of_a_host_away_keeps_it(
        tmp_path):
    # sil3: one listing that lacks the row says nothing; two got listings or more, GONE_AFTER_S from the first, do
    # (C1.8's rule 9, `currency.Currency._session_gone`, the one judgment for the items and the flag)
    from agent_inbox.currency import GONE_AFTER_S
    from agent_inbox.readers.catalog import HostState
    ctx, _ = ha_ctx(tmp_path)
    flag(ctx)

    def listing(at, host="hera", reachable=True):
        return {host: HostState(reachable, 0.0, at)}
    first = ctx.clock.now()
    judged(ctx, sessions={}, hosts=listing(first))                       # hera listed, the session not in it
    assert ARES in session_flags(ctx.db)
    judged(ctx, hosts=listing(first + 10))                               # and listed again: the run starts over
    ctx.clock.t += GONE_AFTER_S
    judged(ctx, sessions={}, hosts=listing(ctx.clock.now()))
    assert ARES in session_flags(ctx.db)
    ctx.clock.t += 10
    judged(ctx, sessions={}, hosts=listing(ctx.clock.now()))             # two listings, but not 120 s from the first
    assert ARES in session_flags(ctx.db)
    ctx.clock.t += GONE_AFTER_S - 10
    judged(ctx, sessions={}, hosts=listing(ctx.clock.now() - 1))         # a listing that was got once counts once
    judged(ctx, sessions={}, hosts=listing(ctx.clock.now() - 1))
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["unlisted"]
    flags.flag(ctx, ARES, at=ctx.clock.now(), by="7c1e2b9a40d3", host="clio", now=ctx.clock.now())
    for _ in range(4):
        ctx.clock.t += GONE_AFTER_S
        judged(ctx, sessions={}, hosts={**listing(ctx.clock.now()), **listing(None, "clio", reachable=False)})
    assert ARES in session_flags(ctx.db)


def test_his_whose_prompt_a_line_is_by_each_tools_own_word():
    at, his = CTX_NOW, flags.his_prompt
    later = "2026-11-07T22:21:00.000Z"

    def pi(role="user", text="Go on with the tiers.", stamp=None, kind="message"):
        message = {"role": role, "content": [{"type": "text", "text": text}]}
        if stamp is not None:
            message["timestamp"] = stamp
        return json.dumps({"type": kind, "timestamp": later, "message": message})
    assert his("pi", pi(), at, [])
    assert not his("pi", pi(role="assistant"), at, []) and not his("pi", pi(kind="custom_message"), at, [])
    assert not his("pi", pi(stamp=int((at - 30) * 1000)), at, [])          # typed before the press
    assert his("pi", pi(text="[GOAL CONFIRMATION focus=x] go"), at, [])     # his /goal's own prompt
    for program in ("[agent-deck from:5e6f] look at this", "agent-mail: peer mail is waiting (1)",
                    "<pasted_content id=\"a\">[agent-deck from:x] hi", "Next step. \u2014 Automated recurring loop turn"):
        assert not his("pi", pi(text=program), at, []), program
    sent = [(at - 30, "Go on with the tiers.")]
    assert not his("pi", pi(), at, sent) and sent == [] and his("pi", pi(), at, sent)   # the gateway's, once

    def claude(origin="human", source="typed", **more):
        entry = {"type": "user", "timestamp": later, "message": {"role": "user", "content": "Fix the build."}, **more}
        if origin is not None:
            entry["origin"] = {"kind": origin}
        if source is not None:
            entry["promptSource"] = source
        return json.dumps(entry)
    assert his("claude", claude(), at, [])
    assert not his("claude", claude(origin="task-notification", source="system"), at, [])
    assert not his("claude", claude(origin="task-notification", source=None), at, [])   # each field by itself
    assert not his("claude", claude(origin=None, source="system"), at, [])
    assert not his("claude", claude(isMeta=True), at, []) and not his("claude", claude(isSidechain=True), at, [])
    assert not his("claude", claude(isCompactSummary=True), at, [])
    assert his("claude", claude(origin=None, source=None), at, [])          # an older version: by its words
    # Claude Code 2.1.354 marks his lines and no other's, as its own record showed on 2026-12-23 (the shapes here
    # are that record's, the words made up): a line of the team's inbox, `rowSource` `recorded`, has no origin
    marked = {"version": "2.1.354", "promptId": "p1", "rowSource": "recorded", "heldToConnectors": True,
              "turnPosition": {"promptIndex": 255, "turnIndex": 4688}}
    assert not his("claude", claude(origin=None, source=None, **marked), at, [])
    assert his("claude", claude(**{**marked, "turnOrigin": "human"}), at, [])
    assert his("claude", claude(source=None, **marked), at, [])            # origin human, no promptSource
    assert flags._marks("2.1.280") and flags._marks("3.0.0") and not flags._marks("2.1.279")
    assert not flags._marks("2.1") and not flags._marks(None)
    tool = json.dumps({"type": "user", "timestamp": later, "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": "t", "content": "ok"}, {"type": "text", "text": "And then?"}]}})
    assert not his("claude", tool, at, [])
    queued = {"type": "attachment", "timestamp": later, "attachment": {
        "type": "queued_command", "prompt": "And the docs.", "humanTurn": True, "commandMode": "prompt"}}
    assert his("claude", json.dumps(queued), at, [])
    assert his("claude", json.dumps({**queued, "version": "2.1.354"}), at, [])
    unmarked = {**queued, "version": "2.1.354", "attachment": {
        key: value for key, value in queued["attachment"].items() if key != "humanTurn"}}
    assert not his("claude", json.dumps(unmarked), at, [])                 # an agent's message queued so
    assert his("claude", json.dumps({**unmarked, "version": "2.1.200"}), at, [])
    assert not his("claude", json.dumps({**queued, "attachment": {**queued["attachment"], "humanTurn": False}}), at, [])
    assert not his("claude", json.dumps({**queued, "attachment": {**queued["attachment"], "commandMode": "bash"}}),
                   at, [])
    assert not his("codex", claude(), at, []) and not his("pi", "not json", at, [])


def test_a_message_that_he_typed_at_a_pi_sessions_terminal_clears_it_however_long_the_turn_after(tmp_path):
    from tests.test_pinative import assistant, entry
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path, held=[])                                    # a command that runs: no dialog
    ctx = reader.ctx
    reader.round()
    flags.flag(ctx, reader.session.id, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    kept = session_flags(ctx.db)[reader.session.id]
    assert kept["place"] == ctx.pinative.record_place(reader.session.id) and kept["place"]["at"] > 0
    reader.pane.entries.append(entry({"role": "custom_message", "content": "agent-mail: peer mail is waiting"}))
    reader.pane.entries.append(assistant())                               # the agent goes on by itself
    reader.pane.save()
    reader.round()
    judged(ctx)
    assert reader.session.id in session_flags(ctx.db)
    assert session_flags(ctx.db)[reader.session.id]["place"]["at"] > kept["place"]["at"]   # read once, kept further
    reader.pane.entries.append(entry({"role": "user", "content": "Stop, and wait for me."}))
    reader.pane.entries.extend(assistant() for _ in range(400))           # and more than a tail after it
    reader.pane.save()
    reader.round()
    judged(ctx)
    assert reader.session.id not in session_flags(ctx.db) and cleared_by(ctx) == ["typed"]


class Goals:
    """What the reader keeps of the sessions' goals, and no record."""

    def __init__(self, state, since):
        from agent_inbox.readers.goalstate import Goal
        self.goal = None if state is None else Goal(state, since)

    def goals(self):
        return {} if self.goal is None else {ARES: self.goal}


def sent_resume(ctx, device="gateway"):
    from agent_inbox.suggested import RESUME
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, state, device_id, "
                       "created_at) VALUES ('s1', ?, ?, 'suggested', ?, 'sent', ?, ?)",
                       (ARES, "chat:" + ARES, RESUME, device, ctx.clock.now()))


def test_a_goal_that_he_resumed_there_clears_it_and_one_that_went_on_by_the_gateway_or_by_itself_does_not(tmp_path):
    from agent_inbox.readers.goalstate import Goal
    ctx, _ = ha_ctx(tmp_path)
    ctx.pinative = Goals("paused", CTX_NOW - 600)
    flag(ctx)
    assert session_flags(ctx.db)[ARES]["goal"] == "paused"
    ctx.clock.t += 30
    ctx.pinative.goal = Goal("active", CTX_NOW - 700)                      # a state begun before the press
    judged(ctx)
    assert ARES in session_flags(ctx.db)
    ctx.pinative.goal = Goal("active", ctx.clock.now())
    sent_resume(ctx)                                                      # the gateway's own /goal-resume
    judged(ctx)
    assert ARES in session_flags(ctx.db)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM conductor_sends")
    judged(ctx)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["goal"]
    ctx.pinative = Goals("active", CTX_NOW - 600)                         # going on at the press already
    flag(ctx)
    ctx.clock.t += 30
    ctx.pinative.goal = Goal("active", ctx.clock.now())
    judged(ctx)
    assert ARES in session_flags(ctx.db)


@pytest.mark.parametrize("text, written, state, into, asked, clears", [
    ("Go on with the page.", "Go on with the page.", "sent", 0, False, False),   # still in Pi's queue by its row
    ("Go on with the page.", "Go on with the page.", "replied", 3000, True, False),    # taken, and its row knows it
    ("Go on with the page. #high", "Go on with the page.", "sent", 0, False, False),   # as Pi's extensions leave it
    ("Go on with the page.", "Go on with the page.", "replied", 1000, True, True),     # the same words long after: his
    ("Go on with the page.", "Go on with the page.", "held", 0, False, True),    # given back, and entered there by him
    ("Go on with the page.", "Go on with the page.", "sent", None, False, True)])      # one that went to it at rest
def test_a_word_of_the_app_that_pi_queued_before_the_flag_and_takes_an_hour_later_does_not_clear_it(
        tmp_path, text, written, state, into, asked, clears):
    """CC-235: his words into a session's work wait for the end of its step, however long that is."""
    from tests.test_pinative import entry
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path, held=[])
    ctx, sent_at = reader.ctx, reader.ctx.clock.now()
    reader.round()
    kept = {"state": {"after": "m", **({} if into is None else {"into": sent_at + into}), "reply": {"asked": asked}}}
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, state, created_at, baseline) "
                       "VALUES ('s1', ?, ?, 'message', ?, ?, ?, ?)", (
                           reader.session.id, f"chat:{reader.session.id}", text, state, sent_at, json.dumps(kept)))
    ctx.clock.t += 60
    flags.flag(ctx, reader.session.id, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    ctx.clock.t += 2940
    reader.pane.entries.append({**entry({"role": "user", "content": written}), "timestamp": ts(ctx.clock.now())})
    reader.pane.save()
    reader.round()
    judged(ctx)
    assert (reader.session.id not in session_flags(ctx.db)) is clears


def test_a_flag_outlives_a_restart_and_a_message_typed_meanwhile_still_clears_it(tmp_path):
    from agent_inbox.engine import Engine
    from agent_inbox.readers.pinative import PiNative
    from tests.test_pinative import entry
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path, held=[])
    ctx = reader.ctx
    reader.round()
    flags.flag(ctx, reader.session.id, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    reader.pane.entries.append(entry({"role": "user", "content": "Done here; go on."}))   # typed while it was down
    reader.pane.save()
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())               # the gateway started again
    ctx.engine = Engine(ctx, ctx.sources)
    judged(ctx)
    assert reader.session.id in session_flags(ctx.db)                     # nothing read yet: nothing said
    reader.round()
    judged(ctx)
    assert reader.session.id not in session_flags(ctx.db) and cleared_by(ctx) == ["typed"]


def test_a_question_that_auto_approve_takes_waits_under_the_flag_and_is_taken_at_the_round_after_it_clears(tmp_path):
    # He types at the terminal, the flag clears, and nothing else of the session changes: the item's snapshot is then
    # the same as the one stored, and the engine's next round takes it all the same, both boxes on.
    import dataclasses
    from agent_inbox import settings
    from agent_inbox.engine import Engine
    from agent_inbox.readers import claudenative
    from tests.fakes import FakeSources
    from tests.helpers import make_ctx
    from tests.test_auto_approve import PLAN, tick
    from tests.test_claude_answer import ID, NAME, Dialog, Reader
    from tests.test_claudenative import BASE, CLAUDE_ID, SID, lines
    from tests.test_native_answer import Catalog
    ctx = make_ctx(tmp_path / "state")
    pane = Dialog(tmp_path / "claude", question=PLAN)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=str(pane.path))
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*pane.entries), whole=True), CTX_NOW)}
    settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    settings.set_auto_approve_protected(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    flags.flag(ctx, SID, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    for _ in range(3):
        tick(ctx)
        item = get_item(ctx.db, ID)
        assert (item["state"], item["stream"], item["asker"]["flagged"]) == ("open", "blocking", True)
        assert pane.keys == []                                           # under the flag Auto-approve takes nothing
    ctx.fleet = None                                                     # no Fleet over this scripted catalog
    flags.clear(ctx, SID, "typed", ctx.clock.now())
    stored = get_item(ctx.db, ID)
    assert (stored["state"], "flagged" in stored["asker"]) == ("open", False)
    tick(ctx)
    item = get_item(ctx.db, ID)
    assert (item["state"], item["answer"]["by"]) == ("answered", "policy") and pane.keys == ["Down", "Up", "Enter"]


def test_as_the_flag_falls_due_its_item_comes_back_in_one_event_that_is_stamped(tmp_path):
    # Flagged first and given back after, in one transaction: the store stamps the item in the write that gives it
    # back, so that no other page sees it come back for a moment as a row of its own, nor raises a notice of it.
    ctx, _ = ha_ctx(tmp_path)
    item = poll(ctx)
    assert pressed(ctx, item)[0] == 202
    last = ctx.db.execute("SELECT MAX(seq) FROM events").fetchone()[0]
    due(ctx)
    events = [json.loads(row["data"]) for row in ctx.db.execute(
        "SELECT data FROM events WHERE type = 'item' AND target = ? AND seq > ? ORDER BY seq", (item["id"], last))]
    assert [(one["state"], one["stream"], one["asker"].get("flagged")) for one in events] == [
        ("open", "blocking", True)]


def test_health_says_that_this_gateway_has_the_flag(tmp_path):
    from agent_inbox.health import Health
    ctx, _ = ha_ctx(tmp_path)
    assert Health(ctx).snapshot(ctx.clock.now())["session_flags"] is True


def test_a_dialog_that_left_its_screen_clears_it_by_either_close_and_no_question_that_was_no_dialog_does(tmp_path):
    # CC-248's C as cc236-page's browser case found it: a dialog answered at its terminal may close `question_gone`
    # (C1.8's rule 3, a pass that finds its place clean) as well as `answered_in_pane`. What was no dialog on the
    # session's screen, a question in prose, a chat, a steward's, goes when the agent moves on by itself.
    ctx, _ = ha_ctx(tmp_path)
    mine = poll(ctx)["asker"]
    cases = [
        ({"id": "page:00000000000a", "kind": "yesno", "source": "permission"}, "question_gone", True),
        ({"id": "menu:" + ARES, "kind": "poll", "source": "menu"}, "question_gone", True),
        ({"id": "qna:00000000000c", "kind": "yesno", "source": "review"}, "answered_in_pane", True),
        ({"id": "qna:00000000000d", "kind": "yesno", "source": "goal-draft"}, "question_gone", True),
        ({"id": "qna:00000000000b", "kind": "yesno", "source": "prose-yesno"}, "question_gone", False),
        ({"id": "chat:" + ARES, "kind": "chat", "source": "conductor"}, "answered_in_pane", False),
        ({"id": "stq:nix-steward:nix-9", "kind": "poll", "source": "steward"}, "question_gone", False)]
    for fields, code, clears in cases:
        flag(ctx)
        ctx.clock.t += 1
        item = poll(ctx, asker=mine, **fields)
        closed_there(ctx, item, code=code)
        judged(ctx)
        assert (ARES not in session_flags(ctx.db)) == clears, (fields, code)
        flags.unflag(ctx, ARES, ctx.clock.now())
        ctx.clock.t += 1


# After the review (cc248-review.md): what he does at the terminal that the first form missed, and what it took for his.

def test_a_claude_line_is_his_by_whose_it_is_whatever_its_source(tmp_path):
    # cle1: `origin.kind` or `turnOrigin` human counts whatever `promptSource` says, and the output of a `!` command
    # or a local command of his counts; the sidechain, meta, summary and tool-result checks and the heads stay
    at, his = CTX_NOW, flags.his_prompt
    later = "2026-11-07T22:21:00.000Z"

    def claude(content="Fix the build.", origin="human", source="typed", **more):
        entry = {"type": "user", "timestamp": later, "version": "2.1.354",
                 "message": {"role": "user", "content": content}, **more}
        if origin is not None:
            entry["origin"] = {"kind": origin}
        if source is not None:
            entry["promptSource"] = source
        return json.dumps(entry)
    assert his("claude", claude(source="queued"), at, [])
    assert his("claude", claude(source="suggestion_accepted"), at, [])
    assert his("claude", claude(origin=None, source="queued", turnOrigin="human"), at, [])
    goal = ("<command-message>goal</command-message>\n<command-name>/goal</command-name>\n"
            "<command-args>Ship it</command-args>")
    assert his("claude", claude(goal, origin=None, source=None, turnOrigin="human"), at, [])
    for output in ("<bash-input>make test</bash-input>", "<bash-stdout>ok</bash-stdout><bash-stderr></bash-stderr>",
                   "<local-command-stdout>Set model</local-command-stdout>"):
        assert his("claude", claude(output, origin=None, source=None, turnOrigin="human"), at, []), output
        assert not his("claude", claude(output, origin=None, source=None), at, []), output   # no mark: no one's
    unversioned = json.loads(claude("<local-command-stdout>x</local-command-stdout>", origin=None, source=None))
    del unversioned["version"]
    assert not his("claude", json.dumps(unversioned), at, [])            # an older version's: by its words, a head
    assert not his("claude", claude("<local-command-caveat>x</local-command-caveat>", origin=None, source=None,
                                    turnOrigin="human", isMeta=True), at, [])
    assert not his("claude", claude("[agent-deck from:5e6f] look", source="queued"), at, [])   # the heads stay
    assert not his("claude", claude(origin=None, source=None, turnOrigin="human", isSidechain=True), at, [])
    assert not his("claude", claude(origin=None, source=None, turnOrigin="human", isCompactSummary=True), at, [])
    assert not his("claude", claude([{"type": "tool_result", "tool_use_id": "t", "content": "ok"}], origin=None,
                                    source=None, turnOrigin="human"), at, [])
    assert not his("claude", claude(origin="task-notification", source="system", turnOrigin="human"), at, [])
    assert not his("claude", claude(origin=None, source="queued", turnOrigin="agent"), at, [])


def test_d_is_one_rule_a_goal_going_now_that_was_not_going_at_the_press_or_was_seen_still_since(tmp_path):
    # cle2, sil1: the entry learns, while it says the goal goes, that the reader saw it stand still; no goal, or a
    # completed one, at the press is not going; where the goal was not seen stopped, its state's time must be known
    from agent_inbox.readers.goalstate import Goal
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None

    def history(at_press, *later):
        """The flag set with the goal `at_press`, then the reader's goals `later`, each a step 30 s on: whether it
        cleared, by D."""
        ctx.pinative = Goals(*at_press)
        flag(ctx)
        for one in later:
            ctx.clock.t += 30
            ctx.pinative = Goals(*one)
            judged(ctx)
        cleared = ARES not in session_flags(ctx.db)
        flags.unflag(ctx, ARES, ctx.clock.now())
        return cleared
    now = lambda: ctx.clock.now() + 30                                    # a state begun at the next step
    assert history(("active", CTX_NOW - 600), ("paused", None), ("active", None))            # paused under the flag
    assert history(("active", CTX_NOW - 600), ("blocked", None), ("active", now() + 30))
    assert history((None, None), ("active", now()))                                         # /goal-direct, no goal
    assert history((None, None), ("paused", None), ("active", None))                       # not read, then seen still
    assert history(("complete", CTX_NOW - 600), ("active", now()))                          # a new goal after one done
    assert history(("paused", CTX_NOW - 600), ("active", None))                             # stopped at the press
    assert not history(("active", CTX_NOW - 600), ("active", now()))                        # never seen still
    assert not history((None, None), ("active", None))                                     # its time not known
    assert not history((None, None), ("active", CTX_NOW - 700))                            # a goal of before
    assert not history(("complete", CTX_NOW - 600), ("complete", CTX_NOW - 600))
    ctx.pinative = Goals("active", CTX_NOW - 600)
    flag(ctx)
    ctx.clock.t += 30
    ctx.pinative = Goals("paused", None)
    judged(ctx)
    assert session_flags(ctx.db)[ARES]["goal"] == "paused"                                  # learnt, and kept
    ctx.clock.t += 30
    ctx.pinative.goal = Goal("active", ctx.clock.now())
    sent_resume(ctx)                                                                      # the gateway's own
    judged(ctx)
    assert ARES in session_flags(ctx.db)


def pi_scene(tmp_path):
    """The real Pi reader over a session whose record holds only lines from before the press: one at 11-01, and one
    with no time of its own; flagged before the reader had read it, so no place was kept."""
    from tests.test_pinative import entry, header
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path, held=[])
    reader.pane.entries = [header(), entry({"role": "user", "content": "An old one."}, at="2026-11-01T10:00:00.000Z"),
                           {"type": "message", "id": "0f0f0f0f", "parentId": None,
                            "message": {"role": "user", "content": "One of no time."}}]
    reader.pane.save()
    ctx = reader.ctx
    ctx.fleet = None
    flags.flag(ctx, reader.session.id, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    assert session_flags(ctx.db)[reader.session.id]["place"] is None
    return reader, ctx


def test_with_no_place_kept_at_the_press_the_record_is_read_from_its_beginning_by_the_lines_own_times(tmp_path):
    # cle3: a host away or a session stopped as he pressed; what he typed before the first read still counts, and
    # neither an old line nor one of no time of its own does
    from tests.test_pinative import entry
    reader, ctx = pi_scene(tmp_path / "a")
    reader.pane.entries.append(entry({"role": "user", "content": "Back; go on."}))   # 11-30, after the press
    reader.pane.save()
    reader.round()
    judged(ctx)
    assert reader.session.id not in session_flags(ctx.db) and cleared_by(ctx) == ["typed"]
    reader, ctx = pi_scene(tmp_path / "b")
    reader.round()
    judged(ctx)
    assert reader.session.id in session_flags(ctx.db)
    assert session_flags(ctx.db)[reader.session.id]["place"] is not None              # read, and kept
    reader.pane.entries.append({"type": "message", "id": "1f1f1f1f", "parentId": None,
                                "message": {"role": "user", "content": "Typed now, of no time."}})
    reader.pane.save()
    reader.round()
    judged(ctx)
    assert reader.session.id not in session_flags(ctx.db)                             # from a kept place: his


def test_pi_loops_turns_are_none_of_his():
    # cle5: by the prompts of its newest `loop-task` entry, and its own words wherever they stand in the text
    at, his = CTX_NOW, flags.his_prompt
    later = "2026-11-07T22:21:00.000Z"

    def task(*prompts):
        return json.dumps({"type": "custom", "customType": "loop-task", "timestamp": later,
                           "data": {"tasks": [{"id": str(n), "spec": {"prompt": one, "every": "15m"}}
                                              for n, one in enumerate(prompts)]}})

    def pi(text):
        return json.dumps({"type": "message", "timestamp": later, "message": {"role": "user", "content": text}})
    lines = [task("Old loop."), pi("Old loop."), task("Check the queue.", "Sweep the logs.")]
    loops = flags._loops("s-loop", lines)
    assert loops == ("Check the queue.", "Sweep the logs.")
    assert not his("pi", pi("Sweep the logs.\n\n(turn 4)"), at, [], loops)
    assert his("pi", pi("Old loop."), at, [], loops) and his("pi", pi("Sweep the logs, please"), at, [])
    assert flags._loops("s-loop", [pi("x")]) == loops                                  # as last seen
    words = "Automated recurring loop turn " + "x" * 370                               # pi-loop's own, 399 long
    assert not his("pi", pi("Check it. " + words), at, [])


def test_a_text_that_the_gateway_sent_is_matched_only_against_a_line_near_that_send():
    # cle6: from 5 s before the send to SENT_WITHIN_S after
    at, his = CTX_NOW, flags.his_prompt

    def pi(when):
        return json.dumps({"type": "message", "message": {"role": "user", "content": "Go on.",
                                                          "timestamp": int(when * 1000)}})
    send = at - 47
    assert not his("pi", pi(at + 10), at, [(send, "Go on.")])
    assert his("pi", pi(at + 3600), at, [(send, "Go on.")])                            # an hour on: his own
    assert his("pi", pi(send + flags.SENT_WITHIN_S + 1), at, [(send, "Go on.")])
    assert not his("pi", pi(at + 1), at, [(at + 4, "Go on.")])                          # 5 s before the send
    assert his("pi", pi(at + 1), at, [(at + 7, "Go on.")])


def test_a_question_of_pi_ask_user_answered_in_its_dialog_counts_by_the_record():
    # sil2: its `toolResult` of `ask_user`, `cancelled` false and no `inbox`, after the press
    at, his = CTX_NOW, flags.his_prompt

    def answered(when=at + 5, **details):
        return json.dumps({"type": "message", "timestamp": "2026-11-07T22:21:00.000Z", "message": {
            "role": "toolResult", "toolCallId": "c", "toolName": "ask_user", "timestamp": int(when * 1000),
            "content": [{"type": "text", "text": "SQLite"}],
            "details": {"question": "Which?", "response": {"kind": "selection"}, "cancelled": False, **details}}})
    assert his("pi", answered(), at, [])
    assert not his("pi", answered(inbox={"item": "x"}), at, [])                        # answered from the app
    assert not his("pi", answered(cancelled=True, response=None), at, [])              # ran out of its time
    assert not his("pi", answered(at - 5), at, [])
    other = json.loads(answered())
    other["message"]["toolName"] = "bash"
    assert not his("pi", json.dumps(other), at, []) and not his("claude", answered(), at, [])


def test_what_waits_for_its_notification_waits_with_the_flag_and_has_its_20_s_anew_after(tmp_path):
    # sil4: `fall_due` passes over a flagged item, and taking the flag off gives the waiting ones their 20 s anew
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = poll(ctx)
    step()                                                                # it arrives: waiting
    flag(ctx)
    step(20); step(3600)
    assert posts == []
    flags.unflag(ctx, ARES, ctx.clock.now())
    step(10)
    assert posts == []
    step(10)
    assert [(post["op"], post["tag"]) for post in posts] == [("notify", item["tag"])]


def test_his_own_flag_does_not_refuse_his_next_message_to_the_chat(tmp_path):
    # sil5: the flag's hold holds no item (ske3), so his message goes; the flag stands as it falls due, and the
    # message then clears it as any act of his
    from agent_inbox.clock import ts
    from tests.test_chat_park import CHAT, PATH, calls, hold_states, in_the_stream, opened
    from tests.test_session_chats import NOW, WORKER, msg
    ctx, d = opened(tmp_path)
    in_the_stream(ctx)
    ctx.clock.t = NOW
    (flagged_, sent) = calls(ctx, d, (f"/v1/items/{CHAT}/flag", {"write_id": "5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8e",
                                                                 "given_at": ts(NOW - 1), "hold_ms": 5000}),
                             (PATH, msg("Go on.", hold_ms=0)), tick=NOW + 1)
    assert (flagged_[0], sent[0]) == (202, 202), sent
    assert hold_states(ctx) == [("flag", "held"), ("message", "applied")]
    calls(ctx, d, tick=NOW + 6)
    assert hold_states(ctx) == [("flag", "applied"), ("message", "applied")]
    assert session_flags(ctx.db)[WORKER]["at"] == NOW - 1
    ctx.fleet = None
    judged(ctx)
    assert WORKER not in session_flags(ctx.db) and cleared_by(ctx) == ["app"]


def test_the_engine_judges_a_flagged_session_that_its_listing_lacks_as_it_judges_its_items(tmp_path):
    # sil3 over the engine: one judgment of rule 9 (`currency.Currency._session_gone`) for the items and the flag
    from agent_inbox.currency import GONE_AFTER_S
    from agent_inbox.readers.catalog import HostState
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path, held=[])
    ctx = reader.ctx
    ctx.fleet = None
    reader.round()
    flags.flag(ctx, reader.session.id, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    listed = dict(ctx.sources.sessions)

    def round_(later, sessions):
        ctx.sources.sessions = sessions
        ctx.sources.hosts = {"hera": HostState(True, 0.0, ctx.clock.now() + later)}
        reader.round(later)
    round_(10, {})                                                        # one listing lacks it
    round_(10, listed)                                                    # and the next has it again
    round_(10, {})
    round_(GONE_AFTER_S - 20, {})                                          # two, but not 120 s from the first
    assert reader.session.id in session_flags(ctx.db)
    round_(30, {})
    assert reader.session.id not in session_flags(ctx.db) and cleared_by(ctx) == ["unlisted"]


# What the reviewers' random sequences found on the merged form (their fuzzflag.py on this tip).

def test_a_goal_resume_of_his_from_the_app_given_before_the_press_and_typed_after_it_clears_nothing(tmp_path):
    # his message `/goal-resume`, given before the press and still on its way then, is no act after it (A), and the
    # goal that it resumes is the gateway's typing, not his at the terminal (D)
    from agent_inbox.readers.goalstate import Goal
    ctx, _ = ha_ctx(tmp_path)
    ctx.pinative = Goals("paused", CTX_NOW - 600)
    flag(ctx)
    ctx.clock.t += 1
    sent_resume(ctx, device="7c1e2b9a40d3")
    ctx.clock.t += 20
    ctx.pinative.goal = Goal("active", ctx.clock.now() - 19)
    judged(ctx)
    assert ARES in session_flags(ctx.db)


def test_a_question_that_the_app_answered_by_the_dialogs_keys_is_not_his_at_the_terminal(tmp_path):
    # with no bridge the gateway answers pi-ask-user by its dialog's keys, and the result carries no `inbox`: the call
    # of an item answered from the app, whatever its time, is none of his; one whose answer came to nothing is
    from agent_inbox.clock import ts
    ctx, _ = ha_ctx(tmp_path)
    native = poll(ctx)["native"]
    answered(ctx, poll(ctx, item_id="page:00000000000a", native={**native, "tool_use_id": "c1"}), state="applied")
    answered(ctx, poll(ctx, item_id="page:00000000000b", native={**native, "tool_use_id": "c2"}), state="undelivered")
    answered(ctx, theirs(ctx, item_id="page:00000000000c", native={**native, "tool_use_id": "c3"}), state="applied")
    ours = flags._ours(ctx.db, ARES)
    assert ours == {"c1"}
    at = CTX_NOW

    def result(call):
        return json.dumps({"type": "message", "timestamp": ts(at + 5), "message": {
            "role": "toolResult", "toolCallId": call, "toolName": "ask_user", "timestamp": int((at + 5) * 1000),
            "content": [], "details": {"response": {"kind": "selection"}, "cancelled": False}}})
    assert not flags.his_prompt("pi", result("c1"), at, [], ours=ours)
    assert flags.his_prompt("pi", result("c2"), at, [], ours=ours)


def test_a_read_begun_for_a_flag_that_was_set_again_meanwhile_clears_nothing(tmp_path):
    # a press again from another item while the record is read: what the read found is judged by the flag it began
    # for, and the newer flag stands
    import asyncio
    from tests.test_pinative import entry
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path, held=[])
    ctx = reader.ctx
    ctx.fleet = None
    reader.round()
    sid = reader.session.id
    flags.flag(ctx, sid, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    ctx.clock.t += 10
    reader.pane.entries.append(entry({"role": "user", "content": "Between the two."}, at=ts_of(ctx.clock.now())))
    reader.pane.save()
    ctx.clock.t += 10
    ctx.sources.now = ctx.clock.t
    run(ctx.pinative.refresh_local())

    async def go():
        sessions = ctx.sources.sessions
        tasks = flags.due(ctx, {}, sessions, ctx.clock.now(), gone_judge(ctx, sessions))
        assert tasks
        flags.flag(ctx, sid, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
        await asyncio.gather(*tasks)
    run(go())
    assert session_flags(ctx.db)[sid]["at"] == ctx.clock.now() and cleared_by(ctx) == []


def ts_of(at):
    from agent_inbox.clock import ts
    return ts(at)


def test_a_record_read_forward_passes_over_the_result_of_a_question_that_the_app_answered(tmp_path):
    from agent_inbox.shape.piask import native_id
    from tests.test_pinative import ask, assistant, result
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path, held=[])
    ctx = reader.ctx
    ctx.fleet = None
    reader.round()
    sid = reader.session.id
    flags.flag(ctx, sid, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    mine = poll(ctx)
    from agent_inbox.lifecycle import close
    item = poll(ctx, item_id=native_id(sid, "call_9"), asker={**mine["asker"], "session_id": sid},
                native={**mine["native"], "tool_use_id": "call_9"})
    with txn(ctx.db):                                                     # answered from the app, before the press
        put_item(ctx.db, close(item, "answered", "answered", ctx.clock.now(), ctx.cfg.tz, key="1", secs=0),
                 ctx.clock.now(), ctx.tag_key)
    answered(ctx, item, state="applied", given=ctx.clock.now() - 5)
    reader.pane.entries += [assistant(ask("call_9")), result("call_9")]   # its keys typed by the gateway
    reader.pane.save()
    reader.round()
    judged(ctx)
    assert sid in session_flags(ctx.db), cleared_by(ctx)


# After the review of both halves (point 11, ske1): what his typed line or his resumed goal answers, and only the
# scanner's next pass would close, closes with the flag.

def asked_before(ctx, item_id, at, **fields):
    from agent_inbox.clock import ts
    mine = poll(ctx)["asker"]
    return poll(ctx, item_id=item_id, asker=mine, since=ts(at), **fields)


def test_what_his_resumed_goal_answers_closes_with_the_flag_and_what_was_asked_after_stays(tmp_path):
    from agent_inbox.clock import ts
    from agent_inbox.readers.goalstate import Goal
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    ctx.pinative = Goals("paused", CTX_NOW - 600)
    chat = blocking_chat(ctx)
    with txn(ctx.db):
        chat = put_item(ctx.db, {**chat, "chat": {**chat["chat"], "last_agent_at": ts(CTX_NOW - 30)}},
                        ctx.clock.now(), ctx.tag_key)
    prose = asked_before(ctx, "qna:00000000000b", CTX_NOW - 20, kind="yesno", source="prose-yesno")
    page = asked_before(ctx, "page:00000000000c", CTX_NOW - 20, kind="chat", source="page")
    dialog = asked_before(ctx, "page:00000000000d", CTX_NOW - 20, kind="yesno", source="permission")
    other = theirs(ctx, item_id="qna:00000000000f", kind="yesno", source="prose-yesno")   # another session's
    flag(ctx)
    ctx.clock.t += 60
    resumed = ctx.clock.now() - 30
    later = asked_before(ctx, "qna:00000000000e", resumed + 5, kind="yesno", source="prose-yesno")
    ctx.pinative.goal = Goal("active", resumed)
    judged(ctx)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["goal"]
    assert get_item(ctx.db, other["id"])["state"] == "open"
    state = {one["id"]: (get_item(ctx.db, one["id"])["state"], (get_item(ctx.db, one["id"])["reason"] or {}).get(
        "code")) for one in (chat, prose, page, dialog, later)}
    assert state == {chat["id"]: ("resolved_elsewhere", "answered_in_pane"),
                     prose["id"]: ("resolved_elsewhere", "answered_in_pane"),
                     page["id"]: ("resolved_elsewhere", "answered_in_pane"),
                     dialog["id"]: ("open", None),                         # a dialog closes by its own rule
                     later["id"]: ("open", None)}                          # asked after: a row as usual


def test_what_his_typed_line_answers_closes_with_the_flag_and_what_was_asked_after_stays(tmp_path):
    from agent_inbox.clock import ts
    from tests.test_pinative import entry
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path, held=[])
    ctx = reader.ctx
    ctx.fleet = None
    reader.round()
    sid = reader.session.id
    mine = poll(ctx)["asker"]
    page = poll(ctx, item_id="qna:00000000000c", asker={**mine, "session_id": sid}, kind="yesno", source="prose-yesno",
                since=ts(ctx.clock.now() - 5))
    flags.flag(ctx, sid, at=ctx.clock.now(), by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    ctx.clock.t += 10
    reader.pane.entries.append(entry({"role": "user", "content": "Yes, go."}, at=ts(ctx.clock.now())))
    reader.pane.save()
    newer = poll(ctx, item_id="qna:00000000000e", asker={**mine, "session_id": sid}, kind="yesno", source="prose-yesno",
                 since=ts(ctx.clock.now() + 2))
    reader.round()
    judged(ctx)
    assert sid not in session_flags(ctx.db) and cleared_by(ctx) == ["typed"]
    assert (get_item(ctx.db, page["id"])["reason"] or {}).get("code") == "answered_in_pane"
    assert get_item(ctx.db, newer["id"])["state"] == "open", get_item(ctx.db, newer["id"])["reason"]


def test_a_chat_that_stands_for_a_message_of_his_that_did_not_go_stays_as_the_flag_goes(tmp_path, monkeypatch):
    from agent_inbox import currency
    from agent_inbox.clock import ts
    from agent_inbox.readers.goalstate import Goal
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    ctx.pinative = Goals("paused", CTX_NOW - 600)
    chat = blocking_chat(ctx)
    with txn(ctx.db):
        chat = put_item(ctx.db, {**chat, "chat": {**chat["chat"], "last_agent_at": ts(CTX_NOW - 30)}},
                        ctx.clock.now(), ctx.tag_key)
    monkeypatch.setattr(currency, "stands_undelivered", lambda db, item: item["id"] == chat["id"])  # (CC-180)
    flag(ctx)
    ctx.clock.t += 60
    ctx.pinative.goal = Goal("active", ctx.clock.now() - 30)
    judged(ctx)
    assert ARES not in session_flags(ctx.db) and get_item(ctx.db, chat["id"])["state"] == "open"


@pytest.mark.parametrize("said, asks", [
    ("<bash-input>git status</bash-input>", True),
    ("<bash-stdout>clean</bash-stdout><bash-stderr></bash-stderr>", True),
    ("<local-command-stdout>Total cost: $1</local-command-stdout>", True), ("Take the second one.", False)])
def test_a_command_of_his_clears_the_flag_and_answers_no_question(tmp_path, monkeypatch, said, asks):
    """He looks around with `!` before he answers: the flag goes, and what the agent asked is a row again. No pass of
    the scanner's would bring such a chat back, once closed, while the agent waits."""
    from types import SimpleNamespace
    from agent_inbox.readers import forward
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    chat = blocking_chat(ctx)
    with txn(ctx.db):
        put_item(ctx.db, {**chat, "chat": {**chat["chat"], "last_agent_at": ts(CTX_NOW - 30)}}, CTX_NOW, ctx.tag_key)
    flag(ctx)
    ctx.clock.t += 600
    line = json.dumps({"type": "user", "version": "2.1.354", "turnOrigin": "human", "timestamp": ts(ctx.clock.now() - 5),
                       "message": {"role": "user", "content": said}}).encode()

    async def read(*_):
        return SimpleNamespace(lines=[line], file="f", end=9)
    monkeypatch.setattr(forward, "read", read)
    run(flags._typed(ctx, SimpleNamespace(id=ARES, tool="claude"),
                     {**session_flags(ctx.db)[ARES], "place": {"file": "f", "at": 0}}))
    left = get_item(ctx.db, chat["id"])
    assert ARES not in session_flags(ctx.db) and (left["state"] == "open" and left["stream"] is not None) is asks


def test_nothing_of_the_session_notifies_while_the_flags_undo_waits(tmp_path):
    """A time-sensitive question, which his being at the app holds back no moment: flagged before its 20 s are over."""
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    kind = poll(ctx)["time_sensitive"]
    item = poll(ctx, time_sensitive={**kind, "value": True})
    step()
    step(16)
    hold = pressed(ctx, item, hold_ms=5000)[1]
    step(4)
    assert posts == [] and not session_flags(ctx.db)
    device = ctx.db.execute("SELECT device_id FROM holds WHERE hold_id = ?", (hold["hold_id"],)).fetchone()[0]
    ctx.holds.cancel(hold["hold_id"], device, ctx.clock.now())
    step(1)
    assert [post["op"] for post in posts] == ["notify"]  # taken back: told as it would have been
