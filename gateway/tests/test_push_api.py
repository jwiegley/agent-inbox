import asyncio
import hashlib
import json
import logging
import os

import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from agent_inbox.api import push as api_push
from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.logrule import ServiceWord, Sha256, log_event, safe_value
from agent_inbox.notify import push
from agent_inbox.notify.pushcall import usable
from agent_inbox.notify.webpush import b64u
from agent_inbox.pairing import revoke_device, roster
from agent_inbox.store import meta_get, open_store, txn
from agent_inbox.vocab import NOTIFICATION, GatewayError
from tests.helpers import (CTX_NOW, a_vapid, client_for, enrol_web, ha_step, make_ctx, push_ctx, pushes,
                           run, signed)

NOW = int(CTX_NOW)
SECRET = "QGuXB5bE9x-the-bearer-part"                     # what must never be said
APPLE = "https://web.push.apple.com/" + SECRET
MOZILLA = "https://updates.push.services.mozilla.com/wpush/v2/" + SECRET
SHA = hashlib.sha256(APPLE.encode()).hexdigest()
POINT = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
AUTH = os.urandom(16)                                      # a browser's keys, made here for these tests alone


def sub(endpoint=APPLE, **over):
    return {"endpoint": endpoint, "p256dh": b64u(POINT), "auth": b64u(AUTH), **over}


def rig(tmp_path, env="prod", on=True):
    ctx = make_ctx(tmp_path, env)
    device = enrol_web(ctx)
    if on:
        ctx.vapid = a_vapid()
    return ctx, device


def call(c, device, method, path, body=None, scalar=1, created=NOW):
    raw = b"" if body is None else json.dumps(body).encode()
    return signed(c, method, path, keyid=device + ".sig", scalar=scalar, created=created, body=raw)


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


def records(ctx):
    rows = ctx.db.execute("SELECT body FROM audit WHERE op LIKE 'push-%' ORDER BY seq")
    return [{key: value for key, value in json.loads(row["body"]).items()
             if key in ("op", "device_id", "host", "endpoint_sha256", "why")} for row in rows]


def rows_of(ctx, device):
    return tuple(ctx.db.execute(f"SELECT COUNT(*) FROM {table} WHERE device_id = ?", (device,)).fetchone()[0]
                 for table in ("push_subscriptions", "push_queue", "push_cards"))


def fill(ctx, device):
    """A queued row and a card's row for `device`, as a card on its way and one that stands."""
    with txn(ctx.db):
        ctx.db.execute("INSERT INTO push_queue (device_id, tag, what, wanted_at, attempts, next_at, decision, counts) "
                       "VALUES (?, '0123456789abcdef', 'item', 1.0, 0, 1.0, 1, 0)", (device,))
        ctx.db.execute("INSERT INTO push_cards VALUES (?, 'fedcba9876543210', NULL, 'active', 1.0, 1.0, 1, 'sent', NULL)",
                       (device,))


def test_a_browser_subscribes_reads_its_own_state_and_unsubscribes(tmp_path):
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    state = {"host": "web.push.apple.com", "endpoint_sha256": SHA, "created_at": ts(CTX_NOW), "last_ok_at": None,
             "state": "ok"}
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await call(c, d, "GET", "/v1/push")
            assert (r.status, await r.json()) == (200, {"vapid_public_key": ctx.vapid.public_b64, "subscription": None})
            r = await call(c, d, "PUT", "/v1/push/subscription", sub(extra="not read"))
            assert (r.status, await r.json()) == (200, {"vapid_public_key": ctx.vapid.public_b64, "subscription": state})
            assert (await (await call(c, d, "GET", "/v1/push")).json())["subscription"] == state
            assert (await (await call(c, other, "GET", "/v1/push", scalar=4)).json())["subscription"] is None
            row = push.subscription(ctx.db, d)
            assert (row["endpoint"], bytes(row["p256dh"]), bytes(row["auth"])) == (APPLE, POINT, AUTH)
            assert (row["state"], row["outage_open"], row["failed_at"], row["ended_at"]) == ("ok", 0, None, None)
            assert push.holders(ctx.db) == [d]
            fill(ctx, d)
            r = await call(c, d, "DELETE", "/v1/push/subscription")
            assert (r.status, await r.json()) == (200, {"subscription": None}) and rows_of(ctx, d) == (0, 0, 0)
            assert (await call(c, d, "DELETE", "/v1/push/subscription")).status == 200     # none to drop: the same
    run(go())
    assert records(ctx) == [
        {"op": "push-subscribe", "device_id": d, "host": "web.push.apple.com", "endpoint_sha256": SHA},
        {"op": "push-unsubscribe", "device_id": d, "host": "web.push.apple.com", "endpoint_sha256": SHA, "why": "device"}]


def test_a_devices_put_and_delete_are_of_its_own_subscription_and_leave_anothers_as_it_was(tmp_path):
    """M23 of the notifications' whole-branch review: each call is of the signing device's subscription and of no
    other's (C7.10, "The calls"), though the body it puts names the address that another device holds."""
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")

    def held(device):
        """The device's rows of web push's three tables, whole, as a hash: an assertion that fails says no address."""
        rows = [[tuple(row) for row in ctx.db.execute(f"SELECT * FROM {table} WHERE device_id = ? ORDER BY 1, 2",
                                                      (device,))]
                for table in ("push_subscriptions", "push_queue", "push_cards")]
        return hashlib.sha256(repr(rows).encode()).hexdigest()

    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await call(c, d, "PUT", "/v1/push/subscription", sub())).status == 200
            fill(ctx, d)                                    # a card on its way and one that stands
            before = held(d)
            assert rows_of(ctx, d) == (1, 1, 1) and rows_of(ctx, other) == (0, 0, 0)
            r = await call(c, other, "DELETE", "/v1/push/subscription", scalar=4)           # it holds none itself
            assert (r.status, await r.json()) == (200, {"subscription": None}) and held(d) == before
            r = await call(c, other, "PUT", "/v1/push/subscription", sub(), scalar=4)       # the first's own address
            assert r.status == 200 and (await r.json())["subscription"]["endpoint_sha256"] == SHA
            assert held(d) == before and rows_of(ctx, other) == (1, 0, 0) and set(push.holders(ctx.db)) == {d, other}
            fill(ctx, other)
            r = await call(c, other, "DELETE", "/v1/push/subscription", scalar=4)
            assert (r.status, await r.json()) == (200, {"subscription": None})
            assert held(d) == before and rows_of(ctx, other) == (0, 0, 0) and push.holders(ctx.db) == [d]
            assert (await (await call(c, d, "GET", "/v1/push")).json())["subscription"]["state"] == "ok"
    run(go())
    assert [(record["op"], record["device_id"], record.get("why")) for record in records(ctx)] == [
        ("push-subscribe", d, None), ("push-subscribe", other, None), ("push-unsubscribe", other, "device")]


def test_a_put_replaces_the_subscription_and_the_same_one_again_changes_nothing(tmp_path):
    ctx, d = rig(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await call(c, d, "PUT", "/v1/push/subscription", sub())).status == 200
            fill(ctx, d)
            ctx.clock.t += 60
            assert (await call(c, d, "PUT", "/v1/push/subscription", sub())).status == 200  # as the page does at each open
            assert rows_of(ctx, d) == (1, 1, 1) and push.subscription(ctx.db, d)["created_at"] == CTX_NOW
            r = await call(c, d, "PUT", "/v1/push/subscription", sub(MOZILLA))
            assert (await r.json())["subscription"]["host"] == "updates.push.services.mozilla.com"
            assert rows_of(ctx, d) == (1, 0, 0) and push.subscription(ctx.db, d)["created_at"] == CTX_NOW + 60
            with txn(ctx.db):
                ctx.db.execute("UPDATE push_subscriptions SET state = 'expired'")
            assert push.holders(ctx.db) == []
            r = await call(c, d, "PUT", "/v1/push/subscription", sub(MOZILLA))              # the same address, expired
            assert (await r.json())["subscription"]["state"] == "ok"
    run(go())
    assert [(record["op"], record.get("why")) for record in records(ctx)] == [
        ("push-subscribe", None), ("push-unsubscribe", "replaced"), ("push-subscribe", None),
        ("push-unsubscribe", "replaced"), ("push-subscribe", None)]


BAD = [[], {}, {"endpoint": APPLE}, sub(p256dh=None), sub(auth=7), sub("http://web.push.apple.com/x"),
       sub("https://web.push.apple.com:8443/x"), sub("https://user@web.push.apple.com/x"),
       sub("https://web.push.apple.com/x#f"), sub("https://web.push.apple.com/" + "x" * 2022),
       sub(p256dh=b64u(POINT)[:-1]), sub(p256dh=b64u(POINT) + "A"), sub(p256dh=b64u(b"\x04" + b"\x01" * 64)),
       sub(p256dh=b64u(POINT[:-1]) + "="), sub(auth=b64u(AUTH)[:-1]), sub(auth=b64u(AUTH + b"\x00")),
       sub(auth=b64u(AUTH)[:-1] + "+")]


@pytest.mark.parametrize("body", BAD)
def test_a_put_out_of_shape_is_malformed_before_anything_else_is_asked(tmp_path, body):
    for on in (True, False):                                # malformed comes before `push_off`
        ctx, d = rig(tmp_path / str(on), on=on)
        async def go():
            async with client_for(build_app(ctx)) as c:
                assert await refused(await call(c, d, "PUT", "/v1/push/subscription", body)) == (400, "malformed")
        run(go())
        assert rows_of(ctx, d) == (0, 0, 0) and records(ctx) == []


def test_the_refusals_of_the_three_calls_in_their_order(tmp_path):
    off, d = rig(tmp_path / "off", on=False)
    async def go_off():
        async with client_for(build_app(off)) as c:
            assert await refused(await call(c, d, "GET", "/v1/push")) == (409, "push_off")
            for body in (sub(), sub("https://example.com/x")):                             # before the host is asked
                assert await refused(await call(c, d, "PUT", "/v1/push/subscription", body)) == (409, "push_off")
            assert (await call(c, d, "DELETE", "/v1/push/subscription")).status == 200     # a removal is never refused
    run(go_off())
    on, d = rig(tmp_path / "on")
    async def go_on():
        async with client_for(build_app(on)) as c:
            for address in ("https://example.com/x", "https://evilpush.apple.com/x", "https://push.apple.com/x"):
                r = await call(c, d, "PUT", "/v1/push/subscription", sub(address))
                assert await refused(r) == (422, "push_host_refused")
            assert (await c.get("/v1/push")).status == 401                                 # unsigned: as any call
            for method, path in (("GET", "/v1/push"), ("PUT", "/v1/push/subscription")):
                r = await signed(c, method, path, keyid=d + ".roster", scalar=1, created=NOW, body=b"{}")
                assert await refused(r) == (401, "unknown_key")                            # a web device has one key
    run(go_on())
    assert rows_of(on, d) == (0, 0, 0) and records(on) == [] and records(off) == []


def test_the_endpoint_is_in_no_response_no_audit_record_and_no_log(tmp_path, caplog):          # Review Focus 2
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = rig(tmp_path)
    said = []
    async def go():
        async with client_for(build_app(ctx)) as c:
            for method, path, body in (("PUT", "/v1/push/subscription", sub()), ("GET", "/v1/push", None),
                                       ("PUT", "/v1/push/subscription", sub("https://example.com/" + SECRET)),
                                       ("PUT", "/v1/push/subscription", sub(MOZILLA)),
                                       ("DELETE", "/v1/push/subscription", None)):
                said.append(await (await call(c, d, method, path, body)).text())
    run(go())
    logged = [r.getMessage() for r in caplog.records if r.name == "agent_inbox"]
    audited = [row["body"] for row in ctx.db.execute("SELECT body FROM audit")]
    lines = [json.loads(line) for line in logged]
    events = [line["event"] for line in lines]
    assert events.count("push.subscribed") == 2 and events.count("push.unsubscribed") == 2
    made, replaced = ({key: value for key, value in line.items() if key != "at"}
                      for line in [line for line in lines if line["event"].startswith("push.")][:2])
    assert made == {"event": "push.subscribed", "device_id": d, "host": "web.push.apple.com", "endpoint_sha256": SHA}
    assert replaced == {"event": "push.unsubscribed", "device_id": d, "host": "web.push.apple.com",
                        "endpoint_sha256": SHA, "why": "replaced"}
    assert SHA in "".join(logged) and SHA in "".join(audited) and "web.push.apple.com" in "".join(audited)
    for text in (*said, *logged, *audited, json.dumps(ctx.health()), repr(usable(APPLE, "prod"))):
        assert SECRET not in text and b64u(AUTH) not in text and b64u(POINT) not in text


def test_a_put_says_a_word_on_the_bus(tmp_path):
    ctx, d = rig(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            waiting = asyncio.ensure_future(ctx.bus.wait(60))          # a stream that waits for a word
            await asyncio.sleep(0)
            assert (await call(c, d, "PUT", "/v1/push/subscription", sub())).status == 200
            await asyncio.wait_for(waiting, 30)                       # woken by the word, long before its own 60 s
    run(go())


def test_the_stores_own_rules_for_a_subscription(tmp_path):
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    apple, mozilla = usable(APPLE, "prod"), usable(MOZILLA, "prod")
    assert push.subscription(ctx.db, d) is None and push.state_json(ctx.db, d) is None and push.holders(ctx.db) == []
    assert push.unsubscribe(ctx.db, d, "device", CTX_NOW) is False and records(ctx) == []   # none: nothing written
    assert push.subscribe(ctx.db, other, mozilla, POINT, AUTH, CTX_NOW + 5) is True
    assert push.subscribe(ctx.db, d, apple, POINT, AUTH, CTX_NOW) is True
    assert push.subscribe(ctx.db, d, apple, POINT, AUTH, CTX_NOW + 9) is False              # the same one again
    assert push.holders(ctx.db) == [d, other]                                               # the oldest first
    fill(ctx, d)
    assert push.subscribe(ctx.db, d, apple, POINT, os.urandom(16), CTX_NOW + 9) is True     # another key alone
    assert rows_of(ctx, d) == (1, 0, 0) and rows_of(ctx, other) == (1, 0, 0)
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_subscriptions SET last_ok_at = ?, state = 'failing' WHERE device_id = ?",
                       (CTX_NOW + 30, d))
    assert push.state_json(ctx.db, d) == {"host": "web.push.apple.com", "endpoint_sha256": SHA,
                                          "created_at": ts(CTX_NOW + 9), "last_ok_at": ts(CTX_NOW + 30),
                                          "state": "failing"}
    assert push.holders(ctx.db) == [other, d]                                               # a failing one holds
    assert push.WHYS == ("device", "replaced", "revoked", "key", "expired")
    with pytest.raises(ValueError):
        push.unsubscribe(ctx.db, d, "gone", CTX_NOW + 40)                                   # no such reason
    assert rows_of(ctx, d) == (1, 0, 0)
    assert push.unsubscribe(ctx.db, d, "expired", CTX_NOW + 40) is True and rows_of(ctx, d) == (0, 0, 0)
    assert rows_of(ctx, other) == (1, 0, 0) and push.holders(ctx.db) == [other]             # no other device's
    assert [(record["op"], record["device_id"], record.get("why")) for record in records(ctx)] == [
        ("push-subscribe", other, None), ("push-subscribe", d, None), ("push-unsubscribe", d, "replaced"),
        ("push-subscribe", d, None), ("push-unsubscribe", d, "expired")]


def subscribed(ctx, device, address=APPLE):
    push.subscribe(ctx.db, device, usable(address, "prod"), POINT, AUTH, ctx.clock.now())
    fill(ctx, device)


def test_revoking_a_device_removes_its_subscription_its_queue_and_its_cards_with_it(tmp_path, monkeypatch):
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    subscribed(ctx, d); subscribed(ctx, other, MOZILLA)
    revoke_device(ctx.db, d, ctx.clock.now())
    assert rows_of(ctx, d) == (0, 0, 0) and rows_of(ctx, other) == (1, 1, 1)
    last = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 2")]
    assert [(record["op"], record.get("why")) for record in reversed(last)] == [
        ("device-revoke", None), ("push-unsubscribe", "revoked")]
    def failing(*args, **kw):
        raise RuntimeError("the store would not take it")
    monkeypatch.setattr(push, "unsubscribe", failing)
    with pytest.raises(RuntimeError):
        revoke_device(ctx.db, other, ctx.clock.now())
    states = {device["device_id"]: device["state"] for device in roster(ctx.db)}
    assert states[other] == "active" and rows_of(ctx, other) == (1, 1, 1)                  # one transaction: neither


def test_a_start_under_another_key_removes_every_subscription(tmp_path):
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    first, second = a_vapid().public_b64, a_vapid().public_b64
    assert push.adopt_key(ctx.db, first, CTX_NOW) == 0 and meta_get(ctx.db, "push_vapid_public") == first
    subscribed(ctx, d); subscribed(ctx, other, MOZILLA)
    assert push.adopt_key(ctx.db, first, CTX_NOW + 1) == 0 and rows_of(ctx, d) == (1, 1, 1)
    with txn(ctx.db):
        ctx.db.execute("UPDATE push_subscriptions SET state = 'expired' WHERE device_id = ?", (other,))
    assert push.adopt_key(ctx.db, second, CTX_NOW + 2) == 2                                 # an expired one too
    assert rows_of(ctx, d) == rows_of(ctx, other) == (0, 0, 0) and meta_get(ctx.db, "push_vapid_public") == second
    assert [record["why"] for record in records(ctx) if record["op"] == "push-unsubscribe"] == ["key", "key"]


def test_a_log_line_holds_the_hash_itself_and_a_host_that_is_no_code_by_the_logging_rule(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = rig(tmp_path, env="dev")
    address = "http://127.0.0.1:9/" + SECRET                # the form of the fleet's fake; nothing is called
    sha = hashlib.sha256(address.encode()).hexdigest()
    host = {"len": 9, "sha256": hashlib.sha256(b"127.0.0.1").hexdigest()}   # no code: it begins with a digit
    assert push.subscribe(ctx.db, d, usable(address, "dev"), POINT, AUTH, CTX_NOW) is True
    assert push.unsubscribe(ctx.db, d, "device", CTX_NOW + 1) is True
    lines = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [{key: value for key, value in line.items() if key != "at"} for line in lines] == [
        {"event": "push.subscribed", "device_id": d, "host": host, "endpoint_sha256": sha},
        {"event": "push.unsubscribed", "device_id": d, "host": host, "endpoint_sha256": sha, "why": "device"}]
    assert [(record["host"], record["endpoint_sha256"]) for record in records(ctx)] == [("127.0.0.1", sha)] * 2
    assert SECRET not in "".join(r.getMessage() for r in caplog.records)


def test_only_a_hash_that_its_caller_declares_is_logged_as_it_stands(caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    assert safe_value(Sha256(SHA)) and not safe_value(SHA)                 # the caller's word, never the shape
    assert safe_value(Sha256("a" * 64)) and not safe_value("a" * 64)       # a channel's shape too, when undeclared
    for value in ("g" * 64, SHA.upper(), SHA[:-1], SHA + "0", SHA + "\n", "Push the fix?", SECRET, ""):
        assert not safe_value(Sha256(value)) and not safe_value(value)     # declared, and no SHA-256 in lowercase hex
    assert safe_value(Sha256("held"))                                      # a code, as it is undeclared
    log_event("check.done", made=Sha256(SHA), said=SHA, wrong=Sha256(SECRET))
    line = json.loads(caplog.records[-1].getMessage())
    assert line["made"] == SHA and line["said"] == {"len": 64, "sha256": hashlib.sha256(SHA.encode()).hexdigest()}
    assert line["wrong"] == {"len": len(SECRET), "sha256": hashlib.sha256(SECRET.encode()).hexdigest()}


def test_only_a_services_word_that_its_caller_declares_is_logged_as_it_stands(caplog):        # CC-201
    caplog.set_level(logging.INFO, logger="agent_inbox")
    long = "Az09_.-" * 9 + "A"                              # 64 characters
    for word in ("BadJwtToken", "109", "0", "TooManyProviderTokenUpdates", "bad_jwt.token-1", long):
        assert safe_value(ServiceWord(word))                # the caller's word, never the shape
    assert not safe_value("BadJwtToken") and not safe_value("109") and not safe_value(long)
    sentence = "Push the fix?"
    for value in ("", long + "A", "Bad Jwt", "BadJwtToken ", "BadJwtToken\n", "Bad/Jwt", "Bad:Jwt", "B\u00e4d",
                  sentence, SECRET + "/x"):
        assert not safe_value(ServiceWord(value)) and not safe_value(value)    # declared, and no such word
    log_event("check.done", made=ServiceWord("BadJwtToken"), said="BadJwtToken", wrong=ServiceWord(sentence))
    line = json.loads(caplog.records[-1].getMessage())
    assert line["made"] == "BadJwtToken"
    assert line["said"] == {"len": 11, "sha256": hashlib.sha256(b"BadJwtToken").hexdigest()}
    assert line["wrong"] == {"len": len(sentence), "sha256": hashlib.sha256(sentence.encode()).hexdigest()}


def test_a_test_is_queued_for_the_asking_device_alone_once_a_minute(tmp_path):
    ctx, _, (mac, pad) = push_ctx(tmp_path, browsers=2)     # the scalars 1 and 4
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await call(c, mac, "POST", "/v1/push/test", {})
            assert (r.status, await r.json()) == (202, {"queued": True})
            asked = [(row["device_id"], row["what"]) for row in ctx.notifier.push.queued()]
            assert asked == [(mac, "test")]                 # the asking device's alone: the other one has none
            r = await call(c, mac, "POST", "/v1/push/test", {})
            assert await refused(r) == (429, "rate_limited") and (await r.json())["error"]["retry_after_s"] == 60
            assert (await call(c, pad, "POST", "/v1/push/test", {}, scalar=4)).status == 202     # its own minute
            ctx.clock.t += 60
            r = await call(c, mac, "POST", "/v1/push/test", {}, created=NOW + 60)
            assert r.status == 202
    run(go())
    ha_step(ctx)
    assert [(device, p["kind"], p["title"], p["body"], p["path"], p["level"]) for device, p in pushes(ctx)] == [
        (device, "test", NOTIFICATION["summary_title"][0], "Notifications are on for this browser.", "/stream", "active")
        for device in (mac, pad)]                           # one each: a second test asked before the first went is the same
    assert ctx.notifier.sender.sent_today(ctx.clock.now()) == 0
    assert ctx.db.execute("SELECT COUNT(*) FROM push_cards").fetchone()[0] == 0


def test_the_tests_refusals_in_their_order_and_none_spends_the_minute(tmp_path):
    off, d = rig(tmp_path / "off", on=False)
    ctx, _, (mac,) = push_ctx(tmp_path / "on")
    bare = enrol_web(ctx, 4, "iPad Safari")                 # paired, and not subscribed
    async def go():
        async with client_for(build_app(off)) as c:
            assert await refused(await call(c, d, "POST", "/v1/push/test", [])) == (400, "malformed")
            assert await refused(await call(c, d, "POST", "/v1/push/test", {})) == (409, "push_off")
        async with client_for(build_app(ctx)) as c:
            for _ in range(2):
                r = await call(c, bare, "POST", "/v1/push/test", {}, scalar=4)
                assert await refused(r) == (422, "no_subscription")
            with txn(ctx.db):
                ctx.db.execute("UPDATE push_subscriptions SET state = 'expired'")
            assert await refused(await call(c, mac, "POST", "/v1/push/test", {})) == (422, "no_subscription")
            with txn(ctx.db):
                ctx.db.execute("UPDATE push_subscriptions SET state = 'ok'")
            assert (await call(c, mac, "POST", "/v1/push/test", {})).status == 202         # the refusals spent nothing
    run(go())
    assert [row["what"] for row in ctx.notifier.push.queued()] == ["test"]


def test_a_revocation_between_a_puts_authentication_and_its_write_leaves_no_subscription(tmp_path, monkeypatch, caplog):
    """S3 of the whole-branch review: the terminal's `agent-inbox revoke`, in a process and on a connection of its
    own, commits after the middleware read the device as active and before the write. The write looks again, in its
    own transaction, and a device that is not active is refused with nothing written, recorded or logged."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    subscribed(ctx, d, MOZILLA)                              # one it holds already: the revocation removes it
    host_rule = api_push.check_host
    def revoked_meanwhile(endpoint, env):
        terminal = open_store(ctx.cfg.store_path, ctx.cfg.env)
        try:
            revoke_device(terminal, d, ctx.clock.now())
        finally:
            terminal.close()
        return host_rule(endpoint, env)
    monkeypatch.setattr(api_push, "check_host", revoked_meanwhile)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refused(await call(c, d, "PUT", "/v1/push/subscription", sub())) == (403, "device_revoked")
            assert await refused(await call(c, d, "GET", "/v1/push")) == (403, "device_revoked")
    run(go())
    assert {device["device_id"]: device["state"] for device in roster(ctx.db)} == {d: "revoked", other: "active"}
    assert rows_of(ctx, d) == (0, 0, 0) and push.holders(ctx.db) == []
    assert [(record["op"], record.get("why")) for record in records(ctx)] == [
        ("push-subscribe", None), ("push-unsubscribe", "revoked")]         # no second making, and no `replaced`
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    assert [event for event in events if event.startswith("push.")] == ["push.subscribed", "push.unsubscribed"]


def test_a_subscription_is_made_only_for_a_device_that_is_active(tmp_path):
    ctx, d = rig(tmp_path)
    apple = usable(APPLE, "prod")
    with pytest.raises(GatewayError) as unknown:
        push.subscribe(ctx.db, "ffffffffffff", apple, POINT, AUTH, CTX_NOW)                 # no device of the roster
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'pending', awaiting = '[\"terminal\"]' WHERE device_id = ?", (d,))
    with pytest.raises(GatewayError) as pending:
        push.subscribe(ctx.db, d, apple, POINT, AUTH, CTX_NOW)
    assert (unknown.value.code, pending.value.code) == ("unknown_key", "device_pending")
    assert pending.value.args_ == {"awaiting": ["terminal"]}                                # as the middleware says it
    assert rows_of(ctx, d) == (0, 0, 0) and records(ctx) == []
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'active', awaiting = '[]' WHERE device_id = ?", (d,))
    assert push.subscribe(ctx.db, d, apple, POINT, AUTH, CTX_NOW) is True
    with txn(ctx.db):
        ctx.db.execute("UPDATE devices SET state = 'revoked' WHERE device_id = ?", (d,))    # the row left standing
    with pytest.raises(GatewayError) as revoked:
        push.subscribe(ctx.db, d, apple, POINT, AUTH, CTX_NOW + 1)                          # the same one put again
    assert revoked.value.code == "device_revoked" and len(records(ctx)) == 1


def test_push_unsubscribed_is_logged_only_for_a_removal_that_is_committed(tmp_path, monkeypatch, caplog):
    """P14 (Task 14's parked finding): a revocation and a new key each remove inside a transaction of their own, and
    a later step of it may fail. The line is the record's twin: where the record is rolled back, there is no line."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, d = rig(tmp_path)
    other = enrol_web(ctx, 4, "Mac Chrome")
    first, second = a_vapid().public_b64, a_vapid().public_b64
    assert push.adopt_key(ctx.db, first, CTX_NOW) == 0
    subscribed(ctx, d); subscribed(ctx, other, MOZILLA)

    def lines():
        said = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
        return [(line["event"], line["device_id"], line.get("why")) for line in said
                if line["event"].startswith("push.")]

    def failing(*args, **kw):
        raise RuntimeError("the store would not take it")
    made = [("push.subscribed", d, None), ("push.subscribed", other, None)]
    with monkeypatch.context() as patched:                  # the step after the removal, in the revoking transaction
        patched.setattr("agent_inbox.notify.nonces.void_all", failing)
        with pytest.raises(RuntimeError):
            revoke_device(ctx.db, d, ctx.clock.now(), ha_iphone=d)
    assert rows_of(ctx, d) == (1, 1, 1) and [r["op"] for r in records(ctx)] == ["push-subscribe"] * 2
    assert lines() == made                                  # the subscription stands, and nothing says it went
    with monkeypatch.context() as patched:                  # the new key's own write, after both removals
        patched.setattr(push, "meta_set", failing)
        with pytest.raises(RuntimeError):
            push.adopt_key(ctx.db, second, CTX_NOW + 1)
    assert rows_of(ctx, d) == rows_of(ctx, other) == (1, 1, 1) and meta_get(ctx.db, "push_vapid_public") == first
    assert lines() == made and len(records(ctx)) == 2
    revoke_device(ctx.db, d, ctx.clock.now(), ha_iphone=d)                     # committed: one line each
    assert push.adopt_key(ctx.db, second, CTX_NOW + 2) == 1
    assert lines() == [*made, ("push.unsubscribed", d, "revoked"), ("push.unsubscribed", other, "key")]
    assert [(r["op"], r.get("why")) for r in records(ctx)][2:] == [("push-unsubscribe", "revoked"),
                                                                    ("push-unsubscribe", "key")]
