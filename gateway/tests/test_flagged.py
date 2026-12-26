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


# Clearing by itself (CC-261): the agent's new output, or a message of his in its chat.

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
    """One clearing step over the sessions as they are listed (`sessions`, else the context's own)."""
    listed = getattr(ctx.sources, "sessions", None) or ctx.catalog.sessions()
    listed = listed if sessions is None else sessions
    native = {} if ctx.pinative is None else ctx.pinative.readings()
    flags.due(ctx, native, listed, ctx.clock.now(), gone_judge(ctx, listed, hosts))
    gone_forgotten(ctx)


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


def test_a_question_that_auto_approve_takes_waits_under_the_flag_and_is_taken_at_the_round_after_it_clears(tmp_path):
    # The flag clears, and nothing else of the session changes: the item's snapshot is then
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
    asked_at = ctx.pinative.now[SID][0].agent_at                         # the agent's question: before the press
    flags.flag(ctx, SID, at=asked_at + 60, by="7c1e2b9a40d3", host="hera", now=asked_at + 60)
    for _ in range(3):
        tick(ctx)
        item = get_item(ctx.db, ID)
        assert (item["state"], item["stream"], item["asker"]["flagged"]) == ("open", "blocking", True)
        assert pane.keys == []                                           # under the flag Auto-approve takes nothing
    ctx.fleet = None                                                     # no Fleet over this scripted catalog
    flags.clear(ctx, SID, "output", ctx.clock.now())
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
    said = ctx.pinative.readings()[reader.session.id][0].agent_at       # the agent's words: before the press
    flags.flag(ctx, reader.session.id, at=said + 60, by="7c1e2b9a40d3", host="hera", now=said + 60)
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


# What clears it (J275): new output of the agent's, whoever set the session going, or his message in its chat.

class Said:
    """The reader's readings, each session's newest message of the agent's at `agent_at`."""

    def __init__(self, state="none", rests=False, begun_at=None, asked=None, **agent_at):
        self.at, self.state, self.rests, self.begun_at, self.asked = agent_at, state, rests, begun_at, asked

    def readings(self):
        from agent_inbox.readers.pinative import NONE
        import dataclasses
        return {ARES: (dataclasses.replace(NONE, state=self.state, agent_at=self.at.get("ares"), rests=self.rests,
                                           begun_at=self.begun_at, asked=self.asked), CTX_NOW)}


def listed_as(ctx, status, tool="claude", **more):
    """The context's listing of ARES with `status` and `tool`, as the catalog and the clearing step see it."""
    import dataclasses
    session = dataclasses.replace(ctx.catalog.session(ARES), status=status, tool=tool, **more)
    ctx.catalog.session = lambda one, real=ctx.catalog.session: session if one == ARES else real(one)
    return {ARES: session}


def test_new_output_of_the_agents_clears_it_and_what_came_before_the_press_does_not(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    sessions = listed_as(ctx, "waiting")
    ctx.pinative = Said(ares=CTX_NOW - 30)                                # its question, before the press
    flag(ctx)
    assert session_flags(ctx.db)[ARES]["from"] == CTX_NOW                 # at rest: from its setting
    ctx.clock.t += 60
    judged(ctx, sessions)
    assert ARES in session_flags(ctx.db)
    ctx.pinative = Said(ares=CTX_NOW)                                     # at the very moment: nothing new
    judged(ctx, sessions)
    assert ARES in session_flags(ctx.db)
    ctx.pinative = Said(ares=CTX_NOW + 50)                                # the agent spoke, whoever set it going
    judged(ctx, sessions)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_a_turn_that_runs_as_he_presses_ends_under_the_flag_and_the_output_after_it_clears(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    running = listed_as(ctx, "running")
    ctx.pinative = Said(ares=CTX_NOW - 5)
    flag(ctx)
    assert session_flags(ctx.db)[ARES]["from"] is None
    ctx.clock.t += 20
    ctx.pinative = Said(ares=CTX_NOW + 15)                                # the running turn's own words
    judged(ctx, running)
    assert ARES in session_flags(ctx.db) and session_flags(ctx.db)[ARES]["from"] is None
    resting = listed_as(ctx, "waiting")
    ctx.clock.t += 10
    judged(ctx, resting)                                                  # the first look that sees it over
    assert ARES in session_flags(ctx.db) and session_flags(ctx.db)[ARES]["from"] == ctx.clock.now()
    ctx.clock.t += 30
    ctx.pinative = Said(ares=ctx.clock.now() - 5)                         # what it says after that
    judged(ctx, resting)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_a_session_whose_record_is_not_read_clears_by_the_listing_at_work_after_the_press(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    ctx.pinative = Said(ares=CTX_NOW + 600)                               # no record of Codex's is read for it
    listed_as(ctx, "waiting", tool="codex")
    flag(ctx)
    ctx.clock.t += 30
    judged(ctx, listed_as(ctx, "waiting", tool="codex"))
    assert ARES in session_flags(ctx.db)
    judged(ctx, listed_as(ctx, "running", tool="codex"))
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_a_message_of_his_in_the_chat_clears_it_past_its_hold_whatever_came_of_it_and_nothing_else_of_the_apps(
        tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    sessions = listed_as(ctx, "waiting")
    ctx.pinative = Said()
    chat, item = blocking_chat(ctx), poll(ctx)
    flag(ctx)
    ctx.clock.t += 10
    answered(ctx, item, op="answer")                                      # an answer (now refused before it binds)
    answered(ctx, item, op="reply")
    answered(ctx, chat, op="message", given=CTX_NOW - 5)                  # given before the press
    answered(ctx, chat, op="message", state="in_hold")                    # still in its hold
    answered(ctx, chat, op="message", state="cancelled")                  # undone
    answered(ctx, chat, op="message", state="dropped")                    # dropped at a restart: never left its hold
    answered(ctx, chat, op="message", device="gateway")                   # the gateway's own
    judged(ctx, sessions)
    assert ARES in session_flags(ctx.db)
    answered(ctx, chat, op="message", state="undelivered")                # past its hold: his act, though it failed
    judged(ctx, sessions)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["app"]
    flag(ctx)
    ctx.clock.t += 10
    answered(ctx, chat, op="resend", state="sent")
    judged(ctx, sessions)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["app", "app"]


def test_an_entry_of_the_gateway_before_carries_on_as_one_pressed_while_its_session_ran(tmp_path):
    # his real flag of 00:51 on 2026-12-24, written by CC-248's gateway: `{at, by, host, place, goal}`, no `from`
    from agent_inbox.store import set_session_flags
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    with txn(ctx.db):
        set_session_flags(ctx.db, {ARES: {"at": CTX_NOW - 600, "by": "7c1e2b9a40d3", "host": "hera",
                                          "place": {"file": "f", "at": 9}, "goal": "paused"}})
    ctx.pinative = Said(ares=CTX_NOW - 60)                                # output since his press, before the upgrade
    sessions = listed_as(ctx, "waiting")
    judged(ctx, sessions)
    assert session_flags(ctx.db)[ARES]["from"] == CTX_NOW                 # counted from the first look of this one
    ctx.clock.t += 30
    ctx.pinative = Said(ares=ctx.clock.now() - 5)
    judged(ctx, sessions)
    assert ARES not in session_flags(ctx.db)


def test_a_turn_that_ends_inside_the_flags_undo_ends_under_the_flag(tmp_path):
    # at work at the press, its last message 3 s on, the hold due at 5 s: output counts from when the flag was set
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    resting = listed_as(ctx, "waiting")                                  # at rest by the time the hold falls due
    pressed_at = ctx.clock.now()
    ctx.clock.t += 5
    ctx.pinative = Said(ares=pressed_at + 3)                              # the running turn's last words
    flags.flag(ctx, ARES, at=pressed_at, by="7c1e2b9a40d3", host="hera", now=ctx.clock.now())
    assert session_flags(ctx.db)[ARES]["from"] == ctx.clock.now() and flags.flagged_at(ctx.db, ARES) == pressed_at
    ctx.clock.t += 10
    judged(ctx, resting)
    assert ARES in session_flags(ctx.db)
    ctx.pinative = Said(ares=ctx.clock.now() - 2)
    judged(ctx, resting)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_a_session_of_a_read_tool_whose_record_the_reader_holds_no_reading_of_clears_by_the_listing(tmp_path):
    # cc236-page's case: a Claude session listed with no path, or whose file is not found, has no reading at all;
    # it is judged as a record that is not read is, by the listing at work after `from`, or its flag stays in silence
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    ctx.pinative = Said()                                                 # read, but nothing said yet
    flag(ctx)
    ctx.clock.t += 30
    judged(ctx, listed_as(ctx, "running"))                                # a reading with no message: not the listing
    assert ARES in session_flags(ctx.db)

    class NoReading:
        def readings(self):
            return {}
    ctx.pinative = NoReading()
    judged(ctx, listed_as(ctx, "waiting"))
    assert ARES in session_flags(ctx.db)
    judged(ctx, listed_as(ctx, "running"))
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


# After the review of 5760eb0a: "at work" is the gateway's own Busy (`shape.fleet.busy`) or `starting`, and a session
# whose reading waits on him (`pending`) or whose record's newest turn has ended (`rests`) is at rest whatever the
# listing says.

DOORBELL = {"substate": "background-work", "substate_detail": "bash Ring the mail doorbell", "background": None}


def test_a_session_at_its_prompt_with_a_background_shell_is_at_rest_and_its_flag_clears_by_output(tmp_path):
    from agent_inbox.shape.fleet import busy
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    sessions = listed_as(ctx, "running", **DOORBELL)
    assert not busy(sessions[ARES])
    ctx.pinative = Said(ares=CTX_NOW - 30)
    flag(ctx)
    assert session_flags(ctx.db)[ARES]["from"] == CTX_NOW
    ctx.clock.t += 3600
    ctx.pinative = Said(ares=ctx.clock.now() - 5)
    judged(ctx, sessions)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_a_reading_that_waits_on_him_or_a_turn_that_has_ended_is_rest_whatever_the_listing_says(tmp_path):
    # a remote's listing up to 60 s old says `running` at the press, and a background agent keeps a session Busy
    for reading in (Said(state="pending", ares=CTX_NOW - 10), Said(rests=True, ares=CTX_NOW - 10)):
        ctx, _ = ha_ctx(tmp_path / str(id(reading)))
        ctx.fleet = None
        stale = listed_as(ctx, "running", substate="running")
        ctx.pinative = reading
        flag(ctx)
        assert session_flags(ctx.db)[ARES]["from"] == CTX_NOW
        ctx.clock.t += 70
        ctx.pinative = Said(state="pending", ares=ctx.clock.now() - 30)    # it asked again after his answer
        judged(ctx, stale)
        assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]
    ctx, _ = ha_ctx(tmp_path / "running")
    ctx.fleet = None
    ctx.pinative = Said(ares=CTX_NOW - 10)                                 # neither: at work
    listed_as(ctx, "running", substate="running")
    flag(ctx)
    assert session_flags(ctx.db)[ARES]["from"] is None


def test_one_listing_of_rest_in_the_middle_of_a_running_turn_sets_no_from(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    ctx.pinative = Said(ares=CTX_NOW - 5)
    listed_as(ctx, "running", substate="running")
    flag(ctx)
    ctx.clock.t += 5
    judged(ctx, listed_as(ctx, "waiting", substate="running"))            # its substate says the turn runs
    assert session_flags(ctx.db)[ARES]["from"] is None
    ctx.pinative = Said(ares=ctx.clock.now() - 1)
    judged(ctx, listed_as(ctx, "running", substate="running"))
    assert ARES in session_flags(ctx.db)


def test_a_claude_transcript_that_cannot_be_read_is_judged_by_the_listing(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    ctx.pinative = Said(state="unknown")
    listed_as(ctx, "waiting", substate="idle")
    flag(ctx)
    ctx.clock.t += 60
    judged(ctx, listed_as(ctx, "waiting", substate="idle"))
    assert ARES in session_flags(ctx.db)
    judged(ctx, listed_as(ctx, "running", substate="running"))
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_a_message_of_his_to_another_session_clears_no_flag(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    sessions = listed_as(ctx, "waiting")
    ctx.pinative = Said()
    other = blocking_chat(ctx, asker={"session_id": OTHER, "conductor": None})
    with txn(ctx.db):
        ctx.db.execute("UPDATE items SET session_id = ? WHERE id = ?", (OTHER, other["id"]))
    flag(ctx)
    ctx.clock.t += 10
    answered(ctx, other, op="message", state="sent")
    judged(ctx, sessions)
    assert ARES in session_flags(ctx.db)


# A reading made for a dialog read from the screen keeps the record's `agent_at` and `rests` (the review of
# 5760eb0a): else the very question that should clear the flag stays hidden while it stands.

def flagged_long_before(ctx, session_id):
    ctx.fleet = None
    flags.flag(ctx, session_id, at=1.0, by=None, host="hera", now=1.0)
    if session_flags(ctx.db)[session_id]["from"] is None:
        flags._kept_from(ctx, session_id, 1.0, 1.0)


def shows_and_clears(ctx, session_id, read):
    """Rounds of the reader and the engine while the dialog stands: each reading keeps the record's word of the
    agent's newest message, and the flag goes."""
    for _ in range(3):
        ctx.clock.t += 10
        got = read()
        assert got.agent_at is not None, got
        run(ctx.engine.tick())
    assert session_id not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_pi_wardens_dialog_keeps_the_records_agent_at(tmp_path):
    from tests.test_piasks import SID
    from tests.test_warden_dialog import Reader
    reader = Reader(tmp_path)
    ctx = reader.ctx
    run(ctx.pinative.refresh_local())
    first = ctx.pinative.readings()[SID][0]
    flagged_long_before(ctx, SID)

    def read():
        reader.round()
        return ctx.pinative.readings()[SID][0]
    got = read()
    assert got.state == "pending" and got.agent_at == first.agent_at
    shows_and_clears(ctx, SID, read)


@pytest.mark.parametrize("far", [False, True])
def test_a_code_mode_question_read_from_the_screen_keeps_the_records_agent_at(tmp_path, far):
    import tests.test_code_mode as M
    ctx, pane = M.made(tmp_path, looks=0, far=far)
    flagged_long_before(ctx, M.SID)
    shows_and_clears(ctx, M.SID, lambda: M.read(ctx, far))


@pytest.mark.parametrize("far", [False, True])
def test_a_goal_draft_read_from_the_screen_keeps_the_records_agent_at(tmp_path, far):
    import tests.test_goal_answer as G
    from tests.test_piasks import SID
    ctx = G.made(tmp_path, far=far)[0]
    flagged_long_before(ctx, SID)

    def read():
        run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
        return ctx.pinative.readings()[SID][0]
    shows_and_clears(ctx, SID, read)


def test_a_session_listed_starting_at_the_press_is_at_work(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    ctx.pinative = Said(ares=CTX_NOW - 5)
    listed_as(ctx, "starting", substate="idle")
    flag(ctx)
    assert session_flags(ctx.db)[ARES]["from"] is None


def test_an_unreadable_record_that_still_shows_the_agents_words_is_judged_by_them(tmp_path):
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    resting = listed_as(ctx, "waiting", substate="idle")
    ctx.pinative = Said(ares=CTX_NOW - 5)
    flag(ctx)
    ctx.clock.t += 30
    ctx.pinative = Said(state="unknown", ares=ctx.clock.now() - 5)        # a line it could not read, after his words
    judged(ctx, resting)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]



def test_a_turn_that_the_record_shows_begun_before_the_look_that_saw_the_rest_counts_from_its_beginning(tmp_path):
    # the reader lags the listing: the look that sees rest sets `from`, then the record shows a turn begun between the
    # press and that look, and its output: that is new output, and clears
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    listed_as(ctx, "running", substate="running")
    ctx.pinative = Said(ares=CTX_NOW - 30, begun_at=CTX_NOW - 60)
    flag(ctx)
    ctx.clock.t += 40
    resting = listed_as(ctx, "waiting", substate="idle")
    judged(ctx, resting)                                                  # the reader has not read the new turn yet
    assert session_flags(ctx.db)[ARES]["from"] == ctx.clock.now() and ARES in session_flags(ctx.db)
    ctx.clock.t += 10
    ctx.pinative = Said(begun_at=CTX_NOW + 20, ares=CTX_NOW + 25)         # begun at 20 and answered at 25
    judged(ctx, resting)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]


def test_a_question_read_from_the_screen_counts_only_when_it_came_after_from(tmp_path):
    from types import SimpleNamespace
    ctx, _ = ha_ctx(tmp_path)
    ctx.fleet = None
    resting = listed_as(ctx, "waiting", substate="idle")
    ctx.pinative = Said(ares=CTX_NOW - 600)
    flag(ctx)
    ctx.clock.t += 30
    for asked in (SimpleNamespace(screen=True, asked_at=CTX_NOW - 5),      # stood before the flag
                  SimpleNamespace(screen=False, asked_at=CTX_NOW + 5)):    # the record's own: by its agent_at
        ctx.pinative = Said(state="pending", asked=asked, ares=CTX_NOW - 600)
        judged(ctx, resting)
        assert ARES in session_flags(ctx.db), asked
    ctx.pinative = Said(state="pending", asked=SimpleNamespace(screen=True, asked_at=CTX_NOW + 5), ares=CTX_NOW - 600)
    judged(ctx, resting)
    assert ARES not in session_flags(ctx.db) and cleared_by(ctx) == ["output"]
