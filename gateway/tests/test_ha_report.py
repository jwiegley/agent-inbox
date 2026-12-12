"""Home Assistant's reports (design §14.1; C7.4, C7.7, C7.9; CC-60; rulings-2c.md, 6 and 13): `POST /v1/ha/report`,
whose checks are the intake's first ones and whose refusals carry no `notified`; how each kind is read, `ha-limit`
for a rate limit that its detail names, `ha-down` for any other failed notify, and nothing but a log line and the
notification's `failed` for a call the script refused; `ha-limit`'s one episode a UTC day; and the end of an open
`ha-down` once the iPhone is revoked. Each test stands on `ha_ctx`, the app served through `client_for` on 127.0.0.1,
which is the configuration's `ha_host` and the `lan` listener; time is the context's clock."""
import hashlib
import json
from dataclasses import replace

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.api.ha import SECRET_HEADER
from agent_inbox.clock import ts
from agent_inbox.health import NOTIFIER_OFF, Notices
from agent_inbox.lifecycle import mark_read
from agent_inbox.notify.sender import DAY_KEY
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.pairing import revoke_device
from agent_inbox.store import get_item, meta_set, notification, put_item, txn
from tests.helpers import CTX_NOW, NIX, client_for, ha_burst, ha_ctx, ha_due, ha_step, make_ctx, poll, run

# C12's test secret, H1's, whose SHA-256 is `helpers.HA_SECRET_SHA256`: never used for anything but tests.
HA_SECRET = "dGVzdC1zZWNyZXQtbm90LWZvci1hbnktcmVhbC11c2U"
MIDNIGHT = CTX_NOW + 5990  # 2026-11-08T00:00:00Z, the first midnight UTC after CTX_NOW
RATE_LIMIT = "Rate limit exceeded sending notification to iPhone"  # the companion app's line (C7.4)
SUMMARY_TAG = "52594a91128aeb51"  # the summary's tag under the test key


def report(c, kind, /, detail="", tag=None, **over):
    """C7.4's body posted as the package's script posts it: its four keys, with `over` applied; with the secret
    header, or the headers given as `headers=`."""
    headers = over.pop("headers", {SECRET_HEADER: HA_SECRET})
    body = {"v": 1, "kind": kind, "detail": detail, "tag": tag, **over}
    return c.post("/v1/ha/report", data=json.dumps(body).encode(), headers=headers)


def reported(ctx, kind, detail="", tag=None):
    """One report posted to `ctx`'s gateway and taken: 200 `{"ok": true}`."""
    async def go():
        async with client_for(build_app(ctx)) as c:
            reply = await report(c, kind, detail, tag)
            assert (reply.status, await reply.json()) == (200, {"ok": True})
    run(go())


async def refusal(reply):
    """A reply awaited: its status, its refusal's code, and whether its body holds a `notified`."""
    reply = await reply
    body = await reply.json()
    return reply.status, body["error"]["code"], "notified" in body


def ha_reports(ctx):
    """The bodies of the `ha-report` records, oldest first, without their time and their seq."""
    rows = ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-report' ORDER BY seq")
    return [{key: value for key, value in json.loads(row["body"]).items() if key not in ("at", "seq")} for row in rows]


def open_of(ctx):
    """Which of `ha-limit` and `ha-down` have an episode open."""
    return Notices(ctx).open_checks() & {"ha-limit", "ha-down"}


def episode(ctx, check):
    """Whether the `checks` row of `check` says its episode is open."""
    return bool(ctx.db.execute("SELECT open FROM checks WHERE name = ?", (check,)).fetchone()["open"])


def count(ctx, n):
    """Set the count of the bodies accepted in the UTC day of the clock's time to `n`."""
    with txn(ctx.db):
        meta_set(ctx.db, DAY_KEY, json.dumps({"day": ts(ctx.clock.now())[:10], "n": n}))


async def refuse(body):
    raise NotAccepted("connect")


def accept_into(posts):
    """A `post` that records each body it is given, decoded, in `posts` and accepts it."""
    async def accept(body):
        posts.append(json.loads(body))

    return accept


def test_a_reports_checks_are_the_intakes_first_ones(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    item = poll(ctx)
    ha_due(ctx)                                                             # its card stands
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"

    async def go():
        async with client_for(build_app(ctx)) as c:
            ok = await report(c, "invalid_call", "refused: title, button 2", item["tag"])
            assert (ok.status, await ok.json()) == (200, {"ok": True})
            wrong = await report(c, "notify_failed", headers={SECRET_HEADER: "wrong"})
            assert wrong.status == 401 and "notified" not in await wrong.json()
            for bad in ({"v": 2}, {"kind": "other"}, {"detail": "x" * 301}, {"detail": None}, {"tag": "XYZ"}):
                refused = await report(c, "notify_failed", **bad)
                assert (refused.status, (await refused.json())["error"]["code"]) == (400, "malformed")
    run(go())
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: secret"
    assert ctx.switches.breaker()["tripped"] is False                       # a refused report counts nothing
    assert notification(ctx.db, item["tag"])["result"] == "failed" and get_item(ctx.db, item["id"])["notified"]["result"] == "failed"
    assert [json.loads(r["body"])["kind"] for r in ctx.db.execute("SELECT body FROM audit WHERE op = 'ha-report'")] == ["invalid_call"]
    assert ha_reports(ctx) == [{"op": "ha-report", "device_id": None, "kind": "invalid_call", "tag": item["tag"]}]
    assert open_of(ctx) == set()                                            # a call the script refused raises nothing


def test_an_invalid_call_fails_a_notification_that_was_sent_and_no_item_that_only_joined_the_summary(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    count(ctx, 300)                                                         # `summaries`: one card a window
    first, second = ha_burst(ctx, 2)
    ha_due(ctx)
    summary = notification(ctx.db, SUMMARY_TAG)
    assert (notification(ctx.db, first["tag"])["result"], notification(ctx.db, second["tag"])["result"],
            summary["result"], summary["item_id"]) == ("sent", "summarized", "sent", None)
    for tag in (second["tag"], SUMMARY_TAG, "0123456789abcdef"):            # the last is no tag the gateway made
        reported(ctx, "invalid_call", "refused: body", tag)
    assert get_item(ctx.db, second["id"])["notified"]["result"] == "summarized"   # nothing was sent under its tag
    assert notification(ctx.db, SUMMARY_TAG)["result"] == "failed"          # the summary's own, which is no item's
    assert notification(ctx.db, "0123456789abcdef") is None                 # and no row is made for it
    assert get_item(ctx.db, first["id"])["notified"]["result"] == "sent"
    assert [r["tag"] for r in ha_reports(ctx)] == [second["tag"], SUMMARY_TAG, "0123456789abcdef"]


def test_a_report_is_refused_in_the_intakes_order_with_no_notified_and_never_trips_the_breaker(tmp_path):
    ctx, posts = ha_ctx(tmp_path)

    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(4):                                              # a fourth wrong secret, and no trip
                assert await refusal(report(c, "other", headers={SECRET_HEADER: HA_SECRET + "x"})) == (
                    401, "ha_secret", False)
            assert await refusal(report(c, "notify_failed", headers={})) == (401, "ha_secret", False)
            assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: secret"
            ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="192.168.1.20"))
            for _ in range(4):                                              # H2 before the body's shape
                assert await refusal(report(c, "other")) == (403, "ha_source", False)
            ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, host="127.0.0.1"))
            for bad in ({"v": True}, {"v": "1"}, {"kind": None}, {"kind": "RATE_LIMITED"}, {"detail": 7},
                        {"tag": "4EB450BB3E22B520"}, {"tag": "4eb450bb3e22b52"}, {"tag": 7}, {"tag": ""}):
                assert await refusal(report(c, "notify_failed", **bad)) == (400, "malformed", False), bad
            for data in (b"[]", b"\xff not json", b'{"v": 1, "kind": "notify_failed"}', b'{"v": 1, "detail": ""}',
                         b'{"kind": "notify_failed", "detail": ""}'):
                raw = c.post("/v1/ha/report", data=data, headers={SECRET_HEADER: HA_SECRET})
                assert await refusal(raw) == (400, "malformed", False), data
            # a missing `tag` reads as null (C0.2), a key the gateway does not know is ignored, and 300 characters fit
            bare = await c.post("/v1/ha/report", data=b'{"v": 1, "kind": "invalid_call", "detail": "x", "more": 1}',
                                headers={SECRET_HEADER: HA_SECRET})
            assert bare.status == 200
            assert (await report(c, "invalid_call", "é" * 300)).status == 200
    run(go())
    assert get_item(ctx.db, "pipe:ha-refused:1")["ask"] == "Notification answer refused: host"   # the furthest check
    assert ctx.switches.breaker()["tripped"] is False
    assert ha_reports(ctx) == [{"op": "ha-report", "device_id": None, "kind": "invalid_call", "tag": None}] * 2
    assert ctx.db.execute("SELECT COUNT(*) FROM audit WHERE op = 'ha-answer'").fetchone()[0] == 0
    assert open_of(ctx) == set()


def test_with_no_configuration_or_through_wireguard_a_report_is_404_before_the_body_is_read(tmp_path):
    plain = make_ctx(tmp_path / "plain")

    async def go(ctx):
        async with client_for(build_app(ctx)) as c:
            reply = await c.post("/v1/ha/report", data=b"\xff not json", headers={SECRET_HEADER: HA_SECRET})
            return reply.status, await reply.json()
    status, body = run(go(plain))
    assert (status, body["error"]["code"]) == (404, "not_found") and "notified" not in body
    ctx, _ = ha_ctx(tmp_path / "ha", listen="addresses")
    served = ctx.cfg
    for lan, wg in (("192.0.2.1", "127.0.0.1"), ("192.0.2.1", "10.6.0.1")):   # the socket's address is WireGuard's
        ctx.cfg = replace(served, lan=lan, wg=wg)                             # listener's, and then no listener's
        status, body = run(go(ctx))
        assert (status, body["error"]["code"]) == (404, "not_found") and "notified" not in body
    assert ha_reports(ctx) == [] and Notices(ctx).open_checks() == set()    # no check of the report's was reached
    ctx.cfg = served                                                        # and through the LAN's, its checks begin
    status, body = run(go(ctx))
    assert (status, body["error"]["code"]) == (400, "malformed")


def down(tmp_path):
    """`ha_ctx` whose post is refused, with one poll due and unaccepted through 120 s: `pipe:ha-down:1` is open and
    the notifier's health says `down`. The context and its posts."""
    ctx, posts = ha_ctx(tmp_path)
    ctx.notifier.sender.post = refuse
    poll(ctx)
    ha_due(ctx)
    for dt in (5, 10, 20, 40, 45):
        ha_step(ctx, dt)                                                    # 120 s of unaccepted posts
    assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None and ctx.notifier.sender.outage()
    assert ctx.notifier.health(ctx.clock.now())["state"] == "down"
    return ctx, posts


def test_revoking_the_iphone_ends_an_open_ha_down(tmp_path):
    ctx, posts = down(tmp_path / "revoked")
    sender, iphone = ctx.notifier.sender, ctx.cfg.ha.iphone
    revoke_device(ctx.db, iphone, "terminal", ctx.clock.now(), ha_iphone=iphone)
    assert sender.queued() == []
    ha_step(ctx)                                                            # the notifier is now off
    notice = get_item(ctx.db, "pipe:ha-down:1")
    assert (notice["state"], notice["reason"]["text"]) == ("cleared", "Running again 14:22")
    assert not sender.outage() and sender.down_since(ctx.clock.now()) is None
    health = ctx.notifier.health(ctx.clock.now())
    assert (health["state"], health["since"]) == ("off", None) and health == NOTIFIER_OFF
    # a later turning on starts clean: an item gets a card of its own at once, as after no outage at all
    sender.post = accept_into(posts)
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'active', revoked_at = NULL WHERE device_id = ?", (iphone,))
    ha_step(ctx, 1)
    assert ctx.notifier.health(ctx.clock.now()) == {"state": "ok", "since": None, "sent_today": 0, "limit": 500,
                                                    "mode": "normal", "device": "iPhone",
                                                    "push": {"state": "off", "devices": 0}}
    (fresh,) = ha_burst(ctx, 1, session=NIX, start=0xaaa)                   # another session's: a window of its own
    ha_due(ctx)
    assert [(p["tag"], p["level"]) for p in posts] == [(fresh["tag"], "active")]
    assert get_item(ctx.db, "pipe:ha-down:2") is None

    # a failed report 10 s before the revocation keeps the notice through its 600 s and no longer
    ctx, posts = down(tmp_path / "reported")
    sender, iphone = ctx.notifier.sender, ctx.cfg.ha.iphone
    reported(ctx, "notify_failed", "Timeout sending to device")
    at = ctx.clock.now()
    ctx.clock.t += 10
    revoke_device(ctx.db, iphone, "terminal", ctx.clock.now(), ha_iphone=iphone)
    ha_step(ctx)
    assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None and episode(ctx, "ha-down")
    assert ctx.notifier.health(ctx.clock.now()) == NOTIFIER_OFF
    ctx.clock.t = at + 599
    ha_step(ctx)
    assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None
    ctx.clock.t = at + 600
    ha_step(ctx)
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared" and not episode(ctx, "ha-down")
    assert not sender.outage() and sender.down_since(ctx.clock.now()) is None and posts == []

    # With the configuration gone there is no Notifier to step, so that case is the startup's, and is shown through
    # `server.build_context` in tests/test_server.py (`test_a_start_without_the_keys_ends_what_the_notifier_left_open`;
    # F3 and F8 of the whole-branch review): a Notifier stepping with no configuration is a state production never has.


def lines(caplog, event):
    """The log lines of `event` that `caplog` holds, oldest first, each without its time."""
    found = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [{key: value for key, value in line.items() if key != "at"} for line in found if line["event"] == event]


def by_its_size(detail):
    """What the log says of a text it does not print: its length and its SHA-256, as bytes."""
    data = detail.encode()
    return {"len": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def test_an_invalid_call_is_logged_by_the_names_of_its_fields_and_no_text(tmp_path, caplog):
    ctx, posts = ha_ctx(tmp_path)
    tag = "4eb450bb3e22b520"                                                # no notification's: nothing turns `failed`
    with caplog.at_level("INFO", logger="agent_inbox"):
        reported(ctx, "invalid_call", "refused: title, button 2", tag)
        assert lines(caplog, "ha.invalid_call") == [{"event": "ha.invalid_call", "tag": tag, "field": "title"},
                                                    {"event": "ha.invalid_call", "tag": tag, "field": "button_2"}]
        caplog.clear()
        every = ("call", "v", "tag", "keys", "op", "title", "body", "level", "group", "url", "action_data", "buttons",
                 "button 1", "button 2", "button 3", "button 4")
        reported(ctx, "invalid_call", "refused: " + ", ".join(every))
        logged = lines(caplog, "ha.invalid_call")
        assert [line["field"] for line in logged] == [name.replace(" ", "_") for name in every]
        assert {line["tag"] for line in logged} == {None}
        # any other form, a name that is not the script's among them, is one line by its length and SHA-256
        for detail in ("refused: title, <script>", "anything else", "timeout", "refused: ", "refused: title,body",
                       "refused: button 5", "refused: Title", "Refused: title", "refused: title, ", ""):
            caplog.clear()
            reported(ctx, "invalid_call", detail, tag)
            assert lines(caplog, "ha.invalid_call") == [{"event": "ha.invalid_call", "tag": tag,
                                                         "detail": by_its_size(detail)}], detail
            assert not detail or detail not in caplog.text
        assert "timeout" not in caplog.text and "script" not in caplog.text
        # and the detail of every other kind is logged so too, under the report's own event
        for kind, detail in (("notify_failed", "timeout"), ("rate_limited", RATE_LIMIT),
                             ("rate_limited", "refused: title")):
            caplog.clear()
            reported(ctx, kind, detail, tag)
            assert lines(caplog, "ha.report") == [{"event": "ha.report", "kind": kind, "tag": tag,
                                                   "detail": by_its_size(detail)}]
            assert lines(caplog, "ha.invalid_call") == [] and detail not in caplog.text
    assert notification(ctx.db, tag) is None                                # no row is made for a tag that has none


def test_a_detail_with_a_lone_surrogate_is_taken_and_logged_by_its_size(tmp_path, caplog):
    # JSON's escapes can carry half of a surrogate pair, which plain UTF-8 cannot encode: the report is taken all the
    # same, 200, and its detail logged by its length and the SHA-256 of its bytes with the surrogate kept.
    ctx, posts = ha_ctx(tmp_path)
    detail = "sent \ud800 half"
    size = {"len": len(detail.encode("utf-8", "surrogatepass")),
            "sha256": hashlib.sha256(detail.encode("utf-8", "surrogatepass")).hexdigest()}
    with caplog.at_level("INFO", logger="agent_inbox"):
        for kind in ("notify_failed", "rate_limited", "invalid_call"):
            reported(ctx, kind, detail)
    assert lines(caplog, "ha.report") == [{"event": "ha.report", "kind": kind, "tag": None, "detail": size}
                                          for kind in ("notify_failed", "rate_limited")]
    assert lines(caplog, "ha.invalid_call") == [{"event": "ha.invalid_call", "tag": None, "detail": size}]
    assert [r["kind"] for r in ha_reports(ctx)] == ["notify_failed", "rate_limited", "invalid_call"]


@pytest.mark.parametrize("kind, detail, raised", [
    ("rate_limited", "Rate limit exceeded sending notification to iPhone", "ha-limit"),
    ("rate_limited", "RATE LIMIT hit", "ha-limit"), ("rate_limited", "Timeout sending to device", "ha-down"),
    ("rate_limited", "", "ha-down"), ("notify_failed", "rate limit", "ha-down"), ("invalid_call", "refused: body", None)])
def test_how_each_kind_is_read(tmp_path, kind, detail, raised):
    ctx, posts = ha_ctx(tmp_path)
    reported(ctx, kind, detail)
    arrived = ctx.clock.now()
    ctx.clock.t += 3
    ha_step(ctx)
    assert open_of(ctx) == ({raised} if raised else set())
    health = ctx.notifier.health(ctx.clock.now())
    if raised == "ha-down":
        assert (health["state"], health["since"]) == ("down", ts(arrived))
        assert not ctx.notifier.sender.outage()                             # a report is no outage of C7.8's
        ctx.clock.t = arrived + 599
        ha_step(ctx)
        assert ctx.notifier.health(ctx.clock.now())["state"] == "down"
        ctx.clock.t = arrived + 600
        ha_step(ctx)
        assert ctx.notifier.health(ctx.clock.now())["state"] == "ok" and open_of(ctx) == set()
    else:
        assert (health["state"], health["since"]) == ("ok", None)           # the relay's limit is no outage
    assert ha_reports(ctx) == [{"op": "ha-report", "device_id": None, "kind": kind, "tag": None}]


def test_ha_limit_is_one_episode_a_utc_day_and_changes_nothing_in_what_is_sent(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    count(ctx, 37)
    reported(ctx, "rate_limited", RATE_LIMIT)
    limit = get_item(ctx.db, "pipe:ha-limit:1")
    assert limit["ask"] == "Home Assistant's limit: 37 of 500 today" and limit["stream"] is not None
    assert limit["time_sensitive"]["value"] is True
    count(ctx, 40)
    ctx.clock.t += 5
    reported(ctx, "rate_limited", RATE_LIMIT)                               # a second that day changes nothing
    assert get_item(ctx.db, "pipe:ha-limit:1")["ask"] == "Home Assistant's limit: 37 of 500 today"
    assert get_item(ctx.db, "pipe:ha-limit:2") is None
    assert ctx.notifier.sender.mode(ctx.clock.now()) == "normal"            # the mode follows the gateway's own count
    item = poll(ctx)
    reported(ctx, "notify_failed")                                          # and `ha-down` beside it, by a report
    ha_due(ctx)
    assert get_item(ctx.db, "pipe:ha-down:1")["stream"] is not None
    # the poll still gets its own card; `ha-limit` is posted, time-sensitive, and `ha-down` never is
    assert sorted((p["tag"], p["level"]) for p in posts) == sorted([(item["tag"], "active"),
                                                                    (limit["tag"], "time-sensitive")])
    ha_step(ctx, 3600)
    assert len(posts) == 2
    ctx.clock.t = MIDNIGHT - 1
    ha_step(ctx)
    assert episode(ctx, "ha-limit")
    ctx.clock.t = MIDNIGHT
    ha_step(ctx)                                                            # midnight UTC ends the episode
    settled = get_item(ctx.db, "pipe:ha-limit:1")
    assert settled["stream"] is not None and settled["state"] == "open"     # settled, not cleared: John reads it
    assert settled["ask"] == "Home Assistant's limit: 37 of 500 today" and not episode(ctx, "ha-limit")
    ha_step(ctx, 60)
    assert get_item(ctx.db, "pipe:ha-limit:2") is None                      # a step raises none of its own
    reported(ctx, "rate_limited", "rate limit")                             # the next day's first
    assert get_item(ctx.db, "pipe:ha-limit:2")["ask"] == "Home Assistant's limit: 0 of 500 today"
    assert get_item(ctx.db, "pipe:ha-limit:1")["stream"] is not None and episode(ctx, "ha-limit")
    # a day later still, with no step since its midnight: the report ends the old episode and opens its own
    ctx.clock.t += 86400
    count(ctx, 12)
    reported(ctx, "rate_limited", "rate limit")
    assert get_item(ctx.db, "pipe:ha-limit:3")["ask"] == "Home Assistant's limit: 12 of 500 today"
    assert get_item(ctx.db, "pipe:ha-limit:2")["stream"] is not None and episode(ctx, "ha-limit")
    assert [r["kind"] for r in ha_reports(ctx)] == ["rate_limited"] * 2 + ["notify_failed"] + ["rate_limited"] * 2


def test_a_limit_notice_that_john_has_read_is_not_raised_again_that_day(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    reported(ctx, "rate_limited", RATE_LIMIT)
    read, _ = mark_read(get_item(ctx.db, "pipe:ha-limit:1"), ctx.clock.now(), ctx.cfg.tz, noise=False)
    put_item(ctx.db, read, ctx.clock.now(), ctx.tag_key)
    ctx.clock.t += 60
    reported(ctx, "rate_limited", RATE_LIMIT)                               # later that day: nothing changes
    assert get_item(ctx.db, "pipe:ha-limit:1")["state"] == "marked_read" and get_item(ctx.db, "pipe:ha-limit:2") is None
    ctx.clock.t = MIDNIGHT
    ha_step(ctx)
    assert get_item(ctx.db, "pipe:ha-limit:1")["state"] == "marked_read" and not episode(ctx, "ha-limit")
    reported(ctx, "rate_limited", RATE_LIMIT)
    assert get_item(ctx.db, "pipe:ha-limit:2")["stream"] is not None


def test_a_report_is_taken_while_the_iphone_is_not_active(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    iphone = ctx.cfg.ha.iphone
    revoke_device(ctx.db, iphone, "terminal", ctx.clock.now(), ha_iphone=iphone)
    assert not ctx.notifier.on()
    reported(ctx, "notify_failed", "Timeout sending to device")
    reported(ctx, "rate_limited", RATE_LIMIT)
    reported(ctx, "invalid_call", "refused: body")
    ha_step(ctx)
    assert open_of(ctx) == {"ha-down", "ha-limit"}                          # raised as before
    assert get_item(ctx.db, "pipe:ha-down:1")["ask"] == "Notifications down: Home Assistant unreachable since 14:20"
    assert ctx.notifier.health(ctx.clock.now()) == NOTIFIER_OFF
    ha_step(ctx, 600)
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "cleared" and open_of(ctx) == {"ha-limit"}
    ctx.clock.t = MIDNIGHT
    ha_step(ctx)                                                            # the upkeep settles it while off too
    assert open_of(ctx) == set() and get_item(ctx.db, "pipe:ha-limit:1")["stream"] is not None
    assert posts == [] and len(ha_reports(ctx)) == 3


# The fix wave of the notifications' whole-branch review, M2: the link's rule is configuration, the package's literal
# against gateway.toml's `origin`, so a call refused for its `url` is no one malformed body.

def test_an_invalid_call_that_names_the_url_is_a_failed_notify_and_one_that_names_another_field_is_not(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    cards = ha_burst(ctx, 3)
    ha_due(ctx)
    reported(ctx, "invalid_call", "refused: title, button 4", cards[0]["tag"])     # a body out of shape, as before
    ha_step(ctx, 3)
    assert open_of(ctx) == set() and ctx.notifier.health(ctx.clock.now())["state"] == "ok"
    assert notification(ctx.db, cards[0]["tag"])["result"] == "failed"
    reported(ctx, "invalid_call", "refused: url is wrong", cards[0]["tag"])        # a detail in no form names no field
    reported(ctx, "invalid_call", "refused: url, nonsense", cards[0]["tag"])       # nor one with a name not its own
    ha_step(ctx, 3)
    assert open_of(ctx) == set()
    arrived = ctx.clock.now()
    for card, detail in zip(cards, ("refused: url, button 4", "refused: url", "refused: body, url")):
        reported(ctx, "invalid_call", detail, card["tag"])  # every card, the package and the origin disagreeing
        ctx.clock.t += 1
    ha_step(ctx)
    assert open_of(ctx) == {"ha-down"}
    assert get_item(ctx.db, "pipe:ha-down:1")["ask"] == "Notifications down: Home Assistant unreachable since 14:20"
    health = ctx.notifier.health(ctx.clock.now())
    assert (health["state"], health["since"]) == ("down", ts(arrived)) and not ctx.notifier.sender.outage()
    assert [notification(ctx.db, card["tag"])["result"] for card in cards] == ["failed"] * 3    # as any invalid call
    assert [r["kind"] for r in ha_reports(ctx)] == ["invalid_call"] * 6
    ctx.clock.t = arrived + 2 + 600                         # ten minutes after the last of them, and none since
    ha_step(ctx)
    assert open_of(ctx) == set() and ctx.notifier.health(ctx.clock.now())["state"] == "ok"
