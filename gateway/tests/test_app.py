# gateway/tests/test_app.py
import json
from agent_inbox.config import load_config
from agent_inbox.clock import FakeClock
from agent_inbox.context import Context
from agent_inbox.limits import Switches, AddressLimiter
from agent_inbox.pairing import issue_pair_code, begin_pairing, confirm_pairing, revoke_device
from agent_inbox.api.app import build_app
from tests.helpers import run, client_for, signed, point_of, b64url, enrol_native as enrol
import asyncio
import dataclasses
import errno
import logging
import socket
import ssl
from types import SimpleNamespace
import aiohttp
import pytest
from yarl import URL
from agent_inbox.api import app as api_app
from agent_inbox.api.app import (DEVICE, KEYID, SIG_HEADERS, check_bindable, json_body, json_response, listener_of,
                                 start_listeners)
from agent_inbox.canonical import sha256_hex
from agent_inbox.ids import new_token
from agent_inbox.logrule import setup_logging
from agent_inbox.pairing import approve_device, comparison_code, lookup_key, roster
from agent_inbox.sigs import parse_sig_headers
from agent_inbox.tlsid import ensure_tls, server_context
from agent_inbox.vocab import GatewayError
from tests.helpers import as_loopback, forwarded, recording_sites, sign_headers

PIN = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
NOW = 1794090005

def app_ctx(tmp_path, store):
    # Named apart from tests.helpers.make_ctx, which it is not (the whole-branch review's M64).
    # The coordinator's ruling on Task 10c: the store is the `store` fixture's, at cfg.store_path, closed when the
    # test ends, rather than one opened here and left to the garbage collector under -W error.
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "10.6.0.1"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    db = store
    return Context(cfg=cfg, db=db, clock=FakeClock(float(NOW)), tag_key=bytes(range(32)), pin=PIN,
                   switches=Switches(db, cfg), addresses=AddressLimiter())

def test_auth_order_and_key_types(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.post("/v1/ha/answer", data=b"{}")  # with no configuration for the notifier (C7.6)
            assert r.status == 404 and (await r.json())["error"]["code"] == "not_found"
            r = await c.post("/v1/breaker/reset", data=b"{}")
            assert r.status == 401 and (await r.json())["error"]["code"] == "signature_missing"
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
            assert (r.status, (await r.json())["error"]["code"]) == (403, "roster_required")
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW, body=b"{}")
            assert (r.status, (await r.json())["error"]["code"]) == (409, "breaker_not_tripped")
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW - 61, body=b"{}")
            assert (await r.json())["error"]["code"] == "signature_stale"
            r = await signed(c, "POST", "/v1/breaker/reset", keyid="ffffffffffff.roster", scalar=2, created=NOW, body=b"{}")
            assert (await r.json())["error"]["code"] == "unknown_key"
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=3, created=NOW, body=b"{}")
            assert (await r.json())["error"]["code"] == "signature_invalid"
            r1 = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW,
                              body=b"{}", nonce="AAAAAAAAAAAAAAAAAAAAAA")
            r2 = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW,
                              body=b"{}", nonce="AAAAAAAAAAAAAAAAAAAAAA")
            assert r1.status == 409 and (await r2.json())["error"]["code"] == "nonce_replayed"
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW,
                             body=b"x" * (64 * 1024 + 1))
            assert (r.status, (await r.json())["error"]["code"]) == (413, "too_large")
    run(go())

def test_pairing_and_device_calls_over_http(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)
    s4, r5 = b64url(point_of(4)), b64url(point_of(5))
    body = json.dumps({"code": issue_pair_code(ctx.db, ctx.cfg, PIN, NOW).code, "name": "iPad",
                       "platform": "ipados", "model": "iPad16,3", "os": "26.2", "key_storage": "secure-enclave",
                       "sig_key": s4, "roster_key": r5, "build": {"commit": "dev", "profile_expires_at": None},
                       "rekey": None}).encode()
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/pair", keyid="pair:" + s4, scalar=4, created=NOW, body=body)
            assert r.status == 202
            second = (await r.json())["device_id"]
            confirm_pairing(ctx.db, second, NOW)
            r = await signed(c, "POST", f"/v1/devices/{second}/approve", keyid=first + ".roster", scalar=2,
                             created=NOW, body=b"{}")
            assert r.status == 200 and (await r.json())["device"]["state"] == "active"
            r = await signed(c, "POST", f"/v1/devices/{first}/revoke", keyid=first + ".roster", scalar=2,
                             created=NOW, body=b'{"confirmed": true}')
            assert (await r.json())["error"]["code"] == "self_revoke"
            revoke_device(ctx.db, first, "terminal", NOW)
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=first + ".roster", scalar=2, created=NOW, body=b"{}")
            assert (r.status, (await r.json())["error"]["code"]) == (403, "device_revoked")
    run(go())

# Beyond the brief's two: each check of the three middlewares, the roster calls' other answers, the helpers a handler
# uses and the listeners.

SINCE = "2026-11-07T22:20:05.000Z"  # ts(NOW)

def pair_body(code, sig, roster_key, name="iPad", rekey=None):
    return json.dumps({"code": code, "name": name, "platform": "ipados", "model": "iPad16,3", "os": "26.2",
                       "key_storage": "secure-enclave", "sig_key": b64url(point_of(sig)),
                       "roster_key": b64url(point_of(roster_key)),
                       "build": {"commit": "dev", "profile_expires_at": None}, "rekey": rekey}).encode()

def second_device(ctx, sig=4, roster_key=5):
    """A second device, paired after `enrol`'s first, and so awaiting the terminal and an enrolled device."""
    body = json.loads(pair_body(issue_pair_code(ctx.db, ctx.cfg, PIN, NOW).code, sig, roster_key))
    return begin_pairing(ctx.db, ctx.cfg, body, "pair:" + body["sig_key"], PIN, NOW)["device_id"]

def with_routes(ctx, *routes):
    """The gateway's app with test routes added, each of which the middlewares guard as they guard any call."""
    app = build_app(ctx)
    for method, path, handler in routes:
        app.router.add_route(method, path, handler)
    return app

async def refused(r):
    body = await r.json()
    return r.status, body["error"]["code"]

async def chunks(*parts):
    for part in parts:
        yield part

async def status_line(c, data):
    """The status line that the client's server answers to `data`, sent as it stands on a connection of its own."""
    reader, writer = await asyncio.open_connection(c.host, c.port)
    try:
        writer.write(data)
        return await reader.readline()
    finally:
        writer.close()
        await writer.wait_closed()

def test_the_request_line_and_headers_take_at_most_8_kib_before_any_signature(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    def request(pad):
        return f"POST /v1/breaker/reset HTTP/1.1\r\nHost: t\r\nContent-Length: 0\r\nX-Pad: {'a' * pad}\r\n\r\n".encode()
    at_cap = 8192 - len(request(0))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert len(request(at_cap)) == 8192
            assert (await status_line(c, request(at_cap))).split()[1] == b"401"  # on to the signature: missing
            assert (await status_line(c, request(at_cap + 1))).split()[1] == b"413"
            many = {f"X-Pad-{i}": "a" * 1000 for i in range(9)}  # each line short, 9 KiB in all
            r = await c.post("/v1/breaker/reset", data=b"{}", headers=many)
            assert await refused(r) == (413, "too_large")
    run(go())

def test_bodies_take_at_most_64_kib_and_a_pairing_4_kib_however_they_are_sent(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.post("/v1/breaker/reset", data=b"x" * (64 * 1024))
            assert await refused(r) == (401, "signature_missing")
            r = await c.post("/v1/breaker/reset", data=b"x" * (64 * 1024 + 1))
            assert await refused(r) == (413, "too_large")
            assert await refused(await c.post("/v1/pair", data=b"x" * 4096)) == (401, "signature_missing")
            assert await refused(await c.post("/v1/pair", data=b"x" * 4097)) == (413, "too_large")
            # a body in chunks gives no length, so the cap counts what is read
            r = await c.post("/v1/breaker/reset", data=chunks(b"x" * 40000, b"x" * 40000))
            assert await refused(r) == (413, "too_large")
            r = await c.post("/v1/pair", data=chunks(b"x" * 4000, b"x" * 97))
            assert await refused(r) == (413, "too_large")
            # and what is read whole is what the digest covers
            headers = sign_headers("POST", "/v1/breaker/reset", "", b"{}", d + ".roster", 2, NOW, new_token())
            r = await c.post("/v1/breaker/reset", data=chunks(b"{", b"}"), headers=headers)
            assert await refused(r) == (409, "breaker_not_tripped")
    run(go())

def test_requests_per_address_are_limited_before_any_signature(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    ctx.addresses = AddressLimiter(20, 2)  # a request every 3 s, bursts of 2
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(2):
                assert await refused(await c.post("/v1/breaker/reset", data=b"{}")) == (401, "signature_missing")
            r = await c.post("/v1/breaker/reset", data=b"{}")
            assert (r.status, (await r.json())["error"]) == (429, {
                "code": "rate_limited", "reason": "Too many requests: wait 3 s.", "args": {"n": 3}, "retry_after_s": 3})
            r = await c.post("/v1/ha/answer", data=b"{}")  # the limit comes before Home Assistant's paths too
            assert await refused(r) == (429, "rate_limited") and "notified" not in await r.json()
            r = await c.post("/v1/breaker/reset", data=b"x" * (64 * 1024 + 1))  # and after the size caps
            assert await refused(r) == (413, "too_large")
            ctx.clock.advance(3)
            assert await refused(await c.post("/v1/breaker/reset", data=b"{}")) == (401, "signature_missing")
    run(go())

def test_home_assistants_calls_are_not_found_with_no_configuration_even_when_signed(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in ("/v1/ha/answer", "/v1/ha/report"):
                r = await signed(c, "POST", path, keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
                assert (r.status, await r.json()) == (404, {"error": {
                    "code": "not_found", "reason": "Item not found.", "args": {}, "retry_after_s": None}})
    run(go())

def test_a_call_no_route_takes_is_a_sig_call_then_not_found(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refused(await c.get("/v1/nothing-here")) == (401, "signature_missing")
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".roster", scalar=2, created=NOW)
            assert await refused(r) == (403, "sig_required")
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=1, created=NOW)
            assert await refused(r) == (404, "not_found")
            r = await signed(c, "GET", "/v1/breaker/reset", keyid=d + ".sig", scalar=1, created=NOW)  # no GET there
            assert await refused(r) == (404, "not_found")
    run(go())

def test_each_call_takes_its_one_key_type(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    s4 = b64url(point_of(4))
    async def go():
        async with client_for(build_app(ctx)) as c:
            body = pair_body(issue_pair_code(ctx.db, ctx.cfg, PIN, NOW).code, 4, 5)
            r = await signed(c, "POST", "/v1/pair", keyid=d + ".roster", scalar=2, created=NOW, body=body)
            assert await refused(r) == (403, "sig_required")
            r = await signed(c, "POST", f"/v1/devices/{d}/approve", keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
            assert await refused(r) == (403, "roster_required")
            # a pair: key id names no enrolled device's key, so it signs POST /v1/pair and nothing else
            for method, path in (("POST", "/v1/breaker/reset"), ("GET", "/v1/nothing-here")):
                r = await signed(c, method, path, keyid="pair:" + s4, scalar=4, created=NOW)
                assert await refused(r) == (401, "unknown_key")
            r = await signed(c, "POST", "/v1/pair", keyid="pair:" + "A" * 87, scalar=4, created=NOW, body=body)
            assert await refused(r) == (422, "malformed_key")
    run(go())

def test_a_digest_that_differs_and_a_signature_over_another_target_are_refused(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            headers = sign_headers("POST", "/v1/breaker/reset", "", b"{}", d + ".roster", 2, NOW, new_token())
            r = await c.post("/v1/breaker/reset", data=b"{ }", headers=headers)
            assert await refused(r) == (401, "content_digest_mismatch")
            # the base is the target as sent: the raw path, percent-encoding and all, and the raw query
            r = await signed(c, "GET", "/v1/items/qna%3A2b3b5c56de32", keyid=d + ".sig", scalar=1, created=NOW,
                             query="ids=qna:1,qna:2&q=a%20b")
            assert await refused(r) == (404, "not_found")
            headers = sign_headers("GET", "/v1/nothing-here", "after=0", b"", d + ".sig", 1, NOW, new_token())
            r = await c.get(URL("/v1/nothing-here?after=1", encoded=True), headers=headers)
            assert await refused(r) == (401, "signature_invalid")
            headers = sign_headers("GET", "/v1/nothing-here", "", b"", d + ".sig", 1, NOW, new_token())
            r = await c.get("/v1/nothing-else", headers=headers)
            assert await refused(r) == (401, "signature_invalid")
            # a header given twice reaches the check that each comes once
            twice = [*headers.items(), ("Signature", headers["Signature"])]
            r = await c.get("/v1/nothing-here", headers=twice)
            assert await refused(r) == (401, "signature_malformed")
    run(go())

def test_only_a_verified_request_takes_a_place_in_the_nonce_cache(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            nonce = "NmkxjQ3gLBio8-S9irAVuQ"
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=3, created=NOW, nonce=nonce)
            assert await refused(r) == (401, "signature_invalid")
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=1, created=NOW, nonce=nonce)
            assert await refused(r) == (404, "not_found")
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=1, created=NOW, nonce=nonce)
            assert await refused(r) == (401, "nonce_replayed")
    run(go())

def test_failed_roster_signatures_trip_the_breaker_and_a_roster_key_clears_it(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(3):  # a sig key's failures do not count
                r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=3, created=NOW)
                assert await refused(r) == (401, "signature_invalid")
            assert ctx.switches.breaker()["tripped"] is False
            for _ in range(3):
                r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=3, created=NOW, body=b"{}")
                assert await refused(r) == (401, "signature_invalid")
            assert ctx.switches.breaker() == {"tripped": True, "since": SINCE, "cause": "roster"}
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW, body=b"{}")
            assert (r.status, await r.json()) == (200, {"breaker": {"tripped": False, "since": None, "cause": None}})
            assert ctx.switches.breaker()["tripped"] is False
    run(go())

def test_a_roster_signature_over_a_target_outside_ascii_counts_toward_the_breaker(tmp_path, store):
    # aiohttp's C parser refuses such a target with its own 400 before any middleware runs, so the request here is a
    # stand-in carrying only what the check reads, as the pure-Python parser would pass it on.
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    key = lookup_key(ctx.db, d + ".roster")
    sig = parse_sig_headers(sign_headers("POST", "/v1/breaker/reset", "", b"{}", d + ".roster", 2, NOW, new_token()))
    def target(path):
        return SimpleNamespace(method="POST", rel_url=SimpleNamespace(raw_path=path, raw_query_string=""))
    api_app._verify(ctx, target("/v1/breaker/reset"), sig, key, float(NOW))  # the same signature verifies as sent
    for _ in range(3):
        with pytest.raises(GatewayError) as e:
            api_app._verify(ctx, target("/v1/breaker/réset"), sig, key, float(NOW))
        assert e.value.code == "signature_invalid"
    assert ctx.switches.breaker()["cause"] == "roster"

def test_a_pending_device_signs_only_the_sync_poll_and_hears_what_it_awaits(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    enrol(ctx)
    second = second_device(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            # any other call is refused at its key, before its signature is checked
            for scalar in (5, 9):
                r = await signed(c, "POST", "/v1/breaker/reset", keyid=second + ".roster", scalar=scalar, created=NOW,
                                 body=b"{}")
                assert (r.status, (await r.json())["error"]) == (403, {
                    "code": "device_pending", "reason": "Confirm the code on hera.",
                    "args": {"awaiting": ["terminal", "device"]}, "retry_after_s": None})
            # GET /v1/sync is checked whole, then answers device_pending until the device is active (C6.3)
            r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=9, created=NOW, query="after=0")
            assert await refused(r) == (401, "signature_invalid")
            nonce = new_token()
            r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=4, created=NOW, query="after=0",
                             nonce=nonce)
            assert (await r.json())["error"]["args"] == {"awaiting": ["terminal", "device"]}
            r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=4, created=NOW, query="after=0",
                             nonce=nonce)
            assert await refused(r) == (401, "nonce_replayed")
            confirm_pairing(ctx.db, second, NOW)  # the terminal has confirmed it; an enrolled device must approve it
            r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=4, created=NOW, query="after=0")
            assert (r.status, (await r.json())["error"]) == (403, {
                "code": "device_pending", "reason": "Approve this device from an enrolled one.",
                "args": {"awaiting": ["device"]}, "retry_after_s": None})
    run(go())

def test_a_waiting_rekey_holds_back_the_roster_key_but_not_the_sig_key(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            code = issue_pair_code(ctx.db, ctx.cfg, PIN, NOW, rekey=d).code
            r = await signed(c, "POST", "/v1/pair", keyid=d + ".sig", scalar=1, created=NOW,
                             body=pair_body(code, 1, 6, name="iPhone", rekey=d))
            shown = comparison_code(code, b64url(point_of(1)), b64url(point_of(6)), PIN)  # over the gateway's pin
            assert (r.status, await r.json()) == (202, {"device_id": d, "state": "pending", "awaiting": ["terminal"],
                                                        "comparison_code": shown, "gateway": "hera", "env": "prod"})
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW, body=b"{}")
            assert await refused(r) == (403, "roster_required")
            r = await signed(c, "GET", "/v1/nothing-here", keyid=d + ".sig", scalar=1, created=NOW)
            assert await refused(r) == (404, "not_found")
            confirm_pairing(ctx.db, d, NOW)
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=6, created=NOW, body=b"{}")
            assert await refused(r) == (409, "breaker_not_tripped")
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW, body=b"{}")
            assert await refused(r) == (401, "signature_invalid")
    run(go())

def test_a_revocation_needs_its_confirmation_and_then_holds_on_every_call(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)
    second = second_device(ctx)
    confirm_pairing(ctx.db, second, NOW)
    approve_device(ctx.db, second, first, NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for body in (b"{}", b'{"confirmed": false}', b'{"confirmed": 1}', b'{"confirmed": "true"}'):
                r = await signed(c, "POST", f"/v1/devices/{second}/revoke", keyid=first + ".roster", scalar=2,
                                 created=NOW, body=body)
                assert await refused(r) == (422, "needs_confirmation")
            r = await signed(c, "POST", f"/v1/devices/{second}/revoke", keyid=first + ".roster", scalar=2,
                             created=NOW, body=b'{"confirmed": true}')
            device = (await r.json())["device"]
            assert (r.status, device["state"], device["revoked_at"]) == (200, "revoked", SINCE)
            assert device == [x for x in roster(ctx.db) if x["device_id"] == second][0]
            for scalar in (4, 9):  # refused at its key, whatever its signature
                r = await signed(c, "GET", "/v1/sync", keyid=second + ".sig", scalar=scalar, created=NOW)
                assert await refused(r) == (403, "device_revoked")
    run(go())

def test_approval_takes_only_a_device_that_awaits_it(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)
    second = second_device(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for target in (first, second, "000000000000"):  # active; awaiting the terminal first; unknown
                r = await signed(c, "POST", f"/v1/devices/{target}/approve", keyid=first + ".roster", scalar=2,
                                 created=NOW, body=b"{}")
                assert await refused(r) == (409, "not_pending")
    run(go())

# The coordinator's ruling on Task 12 (P1): the record of each roster call keeps the key id that signed it and its
# three signature headers whole, as received, so that the call can be verified again off hera, and names its verdict
# (design §12.9): `accepted` in the record of the change, and `refused`, with the refusal's code, in the record of a
# call that its handler refuses. A refusal before authentication is not recorded.

def newest_record(db):
    (body,) = db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
    return json.loads(body)

def count_records(db):
    return db.execute("SELECT COUNT(*) FROM audit").fetchone()[0]

async def post_signed(c, path, body, keyid, scalar):
    """POST `body` to `path`, signed by the key whose private scalar is `scalar`, and return the response and what the
    record of the call keeps of it: the key id and the three headers as they were sent."""
    headers = sign_headers("POST", path, "", body, keyid, scalar, NOW, new_token())
    r = await c.post(path, data=body, headers=headers)
    return r, {"keyid": keyid, "signature": headers["Signature"], "signature_input": headers["Signature-Input"],
               "content_digest": headers["Content-Digest"]}

def test_the_record_of_each_roster_call_keeps_its_signature_whole_and_names_its_verdict(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)  # records 1 and 2
    async def go():
        async with client_for(build_app(ctx)) as c:
            code = issue_pair_code(ctx.db, ctx.cfg, PIN, NOW).code
            r, sig = await post_signed(c, "/v1/pair", pair_body(code, 4, 5), "pair:" + b64url(point_of(4)), 4)
            second = (await r.json())["device_id"]
            assert (r.status, newest_record(store)) == (202, {
                "op": "pair-begin", "at": SINCE, "seq": 3, "device_id": second, "rekey": None, "platform": "ipados",
                "key_storage": "secure-enclave",
                "roster_guard": "biometry",  # amended for work/mac: C6.5's roster_guard
                "sig_key_sha256": sha256_hex(point_of(4)),
                "roster_key_sha256": sha256_hex(point_of(5)), "verdict": "accepted", **sig})
            confirm_pairing(ctx.db, second, NOW)  # record 4
            r, sig = await post_signed(c, f"/v1/devices/{second}/approve", b"{}", first + ".roster", 2)
            assert (r.status, newest_record(store)) == (200, {
                "op": "device-approve", "at": SINCE, "seq": 5, "device_id": second, "by": "device:" + first,
                "verdict": "accepted", **sig})
            r, sig = await post_signed(c, f"/v1/devices/{second}/revoke", b'{"confirmed": true}', first + ".roster", 2)
            assert (r.status, newest_record(store)) == (200, {
                "op": "device-revoke", "at": SINCE, "seq": 6, "device_id": second, "by": "device:" + first,
                "verdict": "accepted", **sig})
            for t in range(3):
                ctx.switches.note_roster_failure(NOW + t)  # record 7, the trip
            r, sig = await post_signed(c, "/v1/breaker/reset", b"{}", first + ".roster", 2)
            assert (r.status, newest_record(store)) == (200, {
                "op": "breaker", "at": SINCE, "seq": 8, "tripped": False, "by": first, "verdict": "accepted", **sig})
            r, sig = await post_signed(c, f"/v1/devices/{first}/approve", b"{}", first + ".roster", 2)  # active
            assert (r.status, newest_record(store)) == (409, {
                "op": "device-approve", "at": SINCE, "seq": 9, "device_id": first, "by": "device:" + first,
                "verdict": "refused", "code": "not_pending", **sig})
    run(go())

def test_a_handlers_refusal_is_recorded_when_an_enrolled_device_signed_the_call_and_only_then(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)
    roster_key, unissued = (first + ".roster", 2), "AAAAAAAAAAAAAAAAAAAAAA"
    refusals = [  # the path, the body, the key, and the status and the fields of the record the refusal leaves
        (f"/v1/devices/{first}/revoke", b"{}", roster_key, 422,
         {"op": "device-revoke", "device_id": first, "by": "device:" + first, "code": "needs_confirmation"}),
        (f"/v1/devices/{first}/revoke", b'{"confirmed": true}', roster_key, 403,
         {"op": "device-revoke", "device_id": first, "by": "device:" + first, "code": "self_revoke"}),
        ("/v1/devices/nothing-here/approve", b"{}", roster_key, 409,  # a path that names no device keeps no id
         {"op": "device-approve", "device_id": None, "by": "device:" + first, "code": "not_pending"}),
        ("/v1/breaker/reset", b"{}", roster_key, 409, {"op": "breaker", "by": first, "code": "breaker_not_tripped"}),
        ("/v1/breaker/reset", b"[]", roster_key, 400, {"op": "breaker", "by": first, "code": "malformed"}),
        ("/v1/pair", pair_body(unissued, 1, 6, name="iPhone", rekey=first), (first + ".sig", 1), 401,  # a rekey
         {"op": "pair-begin", "device_id": first, "code": "pair_code_invalid"})]
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path, body, (keyid, scalar), status, fields in refusals:
                written = count_records(store)
                r, sig = await post_signed(c, path, body, keyid, scalar)
                assert (r.status, newest_record(store)) == (status, {
                    "at": SINCE, "seq": written + 1, "verdict": "refused", **fields, **sig}), path
            written = count_records(store)
            # a new device's pairing under its pair: key, which vouches for no one, and the middleware's refusals
            r, _ = await post_signed(c, "/v1/pair", pair_body(unissued, 7, 8), "pair:" + b64url(point_of(7)), 7)
            assert await refused(r) == (401, "pair_code_invalid")
            r, _ = await post_signed(c, "/v1/breaker/reset", b"{}", first + ".roster", 3)
            assert await refused(r) == (401, "signature_invalid")
            r, _ = await post_signed(c, "/v1/breaker/reset", b"{}", first + ".sig", 1)
            assert await refused(r) == (403, "roster_required")
            assert count_records(store) == written
    run(go())

def test_a_refused_pairing_that_no_enrolled_device_signed_is_logged_once_and_never_recorded(tmp_path, store, caplog):
    # The coordinator's ruling on Task 15c: a pair: key vouches for no one, so its refusal writes no audit record (each
    # would live a year in a chain every device syncs); it is logged once, as pair.refused with its code alone.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = app_ctx(tmp_path, store)
    first = enrol(ctx)
    unissued, key = "AAAAAAAAAAAAAAAAAAAAAA", b64url(point_of(7))
    async def go():
        async with client_for(build_app(ctx)) as c:
            written = count_records(store)
            r, _ = await post_signed(c, "/v1/pair", pair_body(unissued, 7, 8), "pair:" + key, 7)
            assert await refused(r) == (401, "pair_code_invalid") and count_records(store) == written
            events = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
            assert [{name: value for name, value in event.items() if name != "at"} for event in events] == [
                {"event": "pair.refused", "code": "pair_code_invalid"}]
            assert key not in caplog.text and PIN not in caplog.text and unissued not in caplog.text
            caplog.clear()
            # A rekey's refusal, which its enrolled device signed, is recorded in the audit and not logged.
            r, _ = await post_signed(c, "/v1/pair", pair_body(unissued, 1, 6, name="iPhone", rekey=first),
                                     first + ".sig", 1)
            assert await refused(r) == (401, "pair_code_invalid") and count_records(store) == written + 1
            assert [record for record in caplog.records if record.name == "agent_inbox"] == []
    run(go())

def test_a_body_is_a_json_object_of_integers_in_utf_8(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for body in (b"", b"[]", b'"x"', b"{", b'{"a": 1.5}', b'{"a": 1e3}', b'{"a": NaN}', b'{"a": -Infinity}',
                         b"\xef\xbb\xbf{}", b'{"a": "\xff"}'):
                r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW, body=body)
                assert await refused(r) == (400, "malformed"), body
            for path in (f"/v1/devices/{d}/approve", f"/v1/devices/{d}/revoke", "/v1/pair"):  # each call parses first
                keyid, scalar = (d + ".sig", 1) if path == "/v1/pair" else (d + ".roster", 2)
                r = await signed(c, "POST", path, keyid=keyid, scalar=scalar, created=NOW, body=b"[]")
                assert await refused(r) == (400, "malformed"), path
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW,
                             body='{"a": [1, -2, 9007199254740991], "b": "café", "c": null}'.encode())
            assert await refused(r) == (409, "breaker_not_tripped")
    run(go())

def test_a_handler_finds_the_signer_its_headers_and_the_listener(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def echo(request):
        return json_response({"keyid": request[KEYID], "device": request[DEVICE], "headers": request[SIG_HEADERS],
                              "listener": listener_of(request), "body": json_body(request)})
    async def go():
        async with client_for(with_routes(ctx, ("POST", "/v1/echo", echo))) as c:
            body = '{"word": "João’s"}'.encode()
            headers = sign_headers("POST", "/v1/echo", "", body, d + ".sig", 1, NOW, new_token())
            r = await c.post("/v1/echo", data=body, headers=headers)
            raw = await r.read()
            assert "João’s".encode() in raw and b"\\u" not in raw  # C0.2: non-ASCII written as it is
            seen = json.loads(raw)
            assert (seen["keyid"], seen["device"], seen["listener"], seen["body"]) == (
                d + ".sig", roster(ctx.db)[0], "lan", {"word": "João’s"})
            assert seen["headers"] == {"content_digest": headers["Content-Digest"],
                                       "signature_input": headers["Signature-Input"],
                                       "signature": headers["Signature"]}
            assert r.headers["Content-Type"] == "application/json; charset=utf-8"
            listeners = []
            for lan, wg in (("10.9.9.9", "127.0.0.1"), ("10.9.9.9", "10.9.9.8")):
                ctx.cfg = dataclasses.replace(ctx.cfg, lan=lan, wg=wg)
                r = await signed(c, "POST", "/v1/echo", keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
                listeners.append((await r.json())["listener"])
            assert listeners == ["wg", "other"]
    run(go())

def test_refusals_name_a_winning_device_and_keep_a_positron_items_words_out_of_args(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    winner = {"by": "app", "device_id": d, "via": None, "choice": "1", "at": "2026-11-07T22:19:58.000Z"}
    async def answered(request):
        positron = request.query["positron"] == "1"
        raise GatewayError("already_answered", {"winner": winner}, key="1", default="hold", positron=positron)
    async def go():
        async with client_for(with_routes(ctx, ("POST", "/v1/answered", answered))) as c:
            r = await signed(c, "POST", "/v1/answered", keyid=d + ".sig", scalar=1, created=NOW, query="positron=1")
            assert (r.status, await r.json()) == (409, {
                "error": {"code": "already_answered", "reason": "Already answered on iPhone: 1.",
                          "args": {"key": "1", "positron": True}, "retry_after_s": None},
                "winner": winner})
            r = await signed(c, "POST", "/v1/answered", keyid=d + ".sig", scalar=1, created=NOW, query="positron=0")
            assert (await r.json())["error"]["args"] == {"key": "1", "default": "hold", "positron": False}
    run(go())

def test_any_other_fault_is_internal_and_logs_only_its_class(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)
    setup_logging(tmp_path / "gateway.log")
    async def fails(request):
        raise RuntimeError("Push the fix to ares-pipeline?")
    async def unknown_code(request):
        raise GatewayError("no_such_code", detail="Push the fix to ares-pipeline?")
    internal = {"error": {"code": "internal", "reason": "Gateway error: nothing sent.", "args": {},
                          "retry_after_s": None}}
    async def go():
        async with client_for(with_routes(ctx, ("POST", "/v1/fails", fails),
                                          ("POST", "/v1/unknown-code", unknown_code))) as c:
            for path in ("/v1/fails", "/v1/unknown-code"):
                r = await signed(c, "POST", path, keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
                assert (r.status, await r.json()) == (500, internal)
    run(go())
    raw = (tmp_path / "gateway.log").read_text()
    lines = [json.loads(line) for line in raw.splitlines()]
    write = [line for line in lines if line["event"] == "api.write_refused"]   # each write's own line (CC-145)
    lines = [line for line in lines if line["event"] != "api.write_refused"]
    assert [(line["event"], line["error"]) for line in lines] == [("api.internal", "runtimeerror"),
                                                                    ("api.internal", "keyerror")]
    assert all(set(line) == {"at", "event", "error"} for line in lines) and "Push" not in raw
    assert [(line["op"], line["status"], line["code"], line["device"]) for line in write] == [
        ("post.fails", 500, "internal", d), ("post.unknown-code", 500, "internal", d)]   # the code that was answered

def test_the_listeners_serve_tls_1_3_on_both_addresses_with_no_access_log(tmp_path, store, caplog, monkeypatch):
    ctx = app_ctx(tmp_path, store)
    paths = ensure_tls(tmp_path / "tls", ("127.0.0.1", "10.6.0.1"), float(NOW))
    # amended for the coordinator's ruling on Task 40d, in the final wave: production's shape, the LAN's address and
    # WireGuard's, each a listener of its own, the TCPSite calls recorded and served on this host's loopback address,
    # each on a free port
    named = recording_sites(monkeypatch)
    cfg = dataclasses.replace(ctx.cfg, lan="127.0.0.1", wg="10.6.0.1", port=0)
    monkeypatch.setattr(logging.getLogger("aiohttp.access"), "disabled", False)  # whatever setup_logging did
    caplog.set_level(logging.INFO, logger="aiohttp.access")
    async def go():
        runner = await start_listeners(build_app(ctx), cfg, server_context(paths))
        try:
            ports = [address[1] for address in runner.addresses]
            trust = ssl.create_default_context(cafile=paths.ca)  # strict, as Home Assistant's verify_ssl is
            for port in ports:
                reader, writer = await asyncio.open_connection("127.0.0.1", port, ssl=trust)
                try:
                    assert writer.get_extra_info("ssl_object").version() == "TLSv1.3"
                    writer.write(b"POST /v1/breaker/reset HTTP/1.1\r\nHost: hera\r\nContent-Length: 2\r\n\r\n{}")
                    assert (await reader.readline()).split()[1] == b"401"
                finally:
                    writer.close()
                    await writer.wait_closed()
            async with aiohttp.ClientSession() as session:
                async with session.post(f"https://127.0.0.1:{ports[0]}/v1/breaker/reset", data=b"{}", ssl=trust) as r:
                    assert await refused(r) == (401, "signature_missing")
        finally:
            await runner.cleanup()
        assert len(set(ports)) == 2 and named == ["127.0.0.1", "10.6.0.1"]
        async with client_for(build_app(ctx)) as c:  # the test server keeps aiohttp's access log, as a control
            await c.post("/v1/breaker/reset", data=b"{}")
    run(go())
    assert [record.name for record in caplog.records if record.name == "aiohttp.access"] == ["aiohttp.access"]

def test_an_address_named_for_both_listeners_is_bound_once_and_served_on_its_port(tmp_path, store):
    # The coordinator's ruling on Task 39 (in 40d): the development gateway's lan and wg are both 127.0.0.1, where the
    # Simulator reaches it on 7444, and a second bind of that one address and port would fail.
    ctx = app_ctx(tmp_path, store)
    paths = ensure_tls(tmp_path / "tls", ("127.0.0.1", "127.0.0.1"), float(NOW))
    with socket.socket() as probe:  # a port free a moment ago, fixed for both listeners as gateway.toml's port is
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    cfg = dataclasses.replace(ctx.cfg, lan="127.0.0.1", wg="127.0.0.1", port=port)
    async def go():
        runner = await start_listeners(build_app(ctx), cfg, server_context(paths))
        try:
            trust = ssl.create_default_context(cafile=paths.ca)
            async with aiohttp.ClientSession() as session:
                async with session.post(f"https://127.0.0.1:{port}/v1/breaker/reset", data=b"{}", ssl=trust) as r:
                    return runner.addresses, await refused(r)
        finally:
            await runner.cleanup()
    assert run(go()) == ([("127.0.0.1", port)], (401, "signature_missing"))

def test_a_listener_that_cannot_start_leaves_the_other_serving_and_is_bound_once_it_can_be(tmp_path, store,
                                                                                            monkeypatch):
    # Amended for M25 and M69 of the whole-branch review (the coordinator's ruling): the gateway serves the addresses
    # it can bind, binding fewer only narrowing who can reach it (§13.1), and each that it cannot, as WireGuard's while
    # the tunnel is down, is logged and tried again (`Listeners.retry`, which the serving runs every LISTEN_RETRY_S),
    # until it binds; a stop then closes both.
    ctx = app_ctx(tmp_path, store)
    setup_logging(tmp_path / "gateway.log")
    paths = ensure_tls(tmp_path / "tls", ("127.0.0.1", "10.6.0.1"), float(NOW))
    cfg = dataclasses.replace(ctx.cfg, wg="192.0.2.1", port=0)  # TEST-NET-1: no host here holds it
    def events():
        return [(line["event"], line.get("listener"), line.get("error")) for line in map(
            json.loads, (tmp_path / "gateway.log").read_text().splitlines())]
    async def go():
        listeners = await start_listeners(build_app(ctx), cfg, server_context(paths))
        try:
            ((address, port),) = listeners.addresses
            assert address == "127.0.0.1" and listeners.missing == ["wg"]
            reader, writer = await asyncio.open_connection("127.0.0.1", port)  # the LAN listener serves meanwhile
            writer.close()
            await writer.wait_closed()
            await listeners.retry()  # the tunnel still down
            assert listeners.missing == ["wg"] and len(listeners.runner.sites) == 1  # no failed site is kept
            named = recording_sites(monkeypatch)  # the tunnel up: its address, on this host the loopback's
            await listeners.retry()
            assert (listeners.missing, named) == ([], ["192.0.2.1"])
            ports = sorted(bound for _, bound in listeners.addresses)
            assert len(ports) == 2 and port in ports
        finally:
            await listeners.cleanup()
        for closed in ports:
            with pytest.raises(ConnectionRefusedError):
                await asyncio.open_connection("127.0.0.1", closed)
    run(go())
    assert events() == [("server.listening", "lan", None), ("server.listener_failed", "wg", "eaddrnotavail"),
                        ("server.listener_failed", "wg", "eaddrnotavail"), ("server.listening", "wg", None)]


def test_hera_s_addresses_are_checked_bindable_before_anything_and_none_bindable_is_an_oserror(tmp_path, store):
    # M25 of the whole-branch review (the coordinator's ruling): the start's check, made before its recovery, so that
    # a start at which no listener could be bound fails at once and costs nothing, launchd trying it again; one address
    # that binds is enough to serve.
    ctx = app_ctx(tmp_path, store)
    # amended for the residual round's ruling on the precheck: the check binds the configured port, so the test's own
    # is one of the system's choosing, never a fixed one
    for lan, wg in (("127.0.0.1", "192.0.2.1"), ("192.0.2.1", "127.0.0.1"), ("127.0.0.1", "127.0.0.1")):
        check_bindable(dataclasses.replace(ctx.cfg, lan=lan, wg=wg, port=0))
    with pytest.raises(OSError) as refused:
        check_bindable(dataclasses.replace(ctx.cfg, lan="192.0.2.1", wg="198.51.100.1", port=0))  # TEST-NET-1, -2
    assert refused.value.errno == errno.EADDRNOTAVAIL
    assert str(refused.value.strerror).startswith("neither of hera's addresses can be bound (lan 192.0.2.1: ")
    assert ", wg 198.51.100.1: " in refused.value.strerror


def test_a_port_that_another_listener_holds_on_hera_s_address_fails_the_precheck(tmp_path, store):
    # The residual round's ruling on the re-review of slice D: the check probes each address at the configured port,
    # SO_REUSEADDR set as asyncio's own bind sets it, so that a port another process holds there counts as one that
    # cannot be bound, rather than letting a start through to serve with no listener.
    ctx = app_ctx(tmp_path, store)
    with socket.socket() as other:  # another process's listener, on the port the gateway is configured to take
        other.bind(("127.0.0.1", 0))
        other.listen()
        port = other.getsockname()[1]
        with pytest.raises(OSError) as refused:
            check_bindable(dataclasses.replace(ctx.cfg, lan="127.0.0.1", wg="192.0.2.1", port=port))
        assert refused.value.errno == errno.EADDRINUSE
        assert str(refused.value.strerror).startswith("neither of hera's addresses can be bound (lan 127.0.0.1: ")
    check_bindable(dataclasses.replace(ctx.cfg, lan="127.0.0.1", wg="192.0.2.1", port=port))  # free again


# The loopback mode (C0.1, CC-1, CC-76): one plain HTTP listener, on 127.0.0.1, named `loopback`; a listener is TLS
# exactly in the addresses mode.

def test_the_loopback_mode_names_one_listener_on_127_0_0_1(tmp_path, store):
    ctx = as_loopback(app_ctx(tmp_path, store))
    assert api_app._listeners_of(ctx.cfg) == {"loopback": "127.0.0.1"}


@pytest.mark.parametrize("loopback", [True, False])
def test_a_listener_is_tls_exactly_in_the_addresses_mode(tmp_path, store, loopback):      # Review Focus 5
    ctx = app_ctx(tmp_path, store)
    paths = ensure_tls(tmp_path / "tls", ("127.0.0.1", "10.6.0.1"), float(NOW))
    wrong = server_context(paths) if loopback else None       # a TLS context in loopback mode; none in addresses mode
    if loopback:
        as_loopback(ctx)
    cfg = dataclasses.replace(ctx.cfg, port=0)  # no fixed port, should the refusal ever be lost
    async def go():
        with pytest.raises(ValueError):
            listeners = await start_listeners(build_app(ctx), cfg, wrong)
            await listeners.cleanup()  # reached only where nothing was refused: no listener is left behind
    run(go())


def test_a_loopback_request_names_its_listener_loopback(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)                              # enrolled first: Conventions
    as_loopback(ctx)
    seen = []
    async def echo(request):
        seen.append(listener_of(request))
        return json_response({})
    async def go():
        async with client_for(with_routes(ctx, ("GET", "/v1/where", echo))) as c:
            r = await signed(c, "GET", "/v1/where", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
    run(go())
    assert seen == ["loopback"]


def test_the_loopback_address_that_cannot_be_bound_fails_the_precheck_by_its_own_name(tmp_path, store):
    ctx = as_loopback(app_ctx(tmp_path, store))
    with socket.socket() as other:  # another process's listener, on the port the gateway is configured to take
        other.bind(("127.0.0.1", 0))
        other.listen()
        port = other.getsockname()[1]
        with pytest.raises(OSError) as refused:
            check_bindable(dataclasses.replace(ctx.cfg, port=port))
        assert refused.value.errno == errno.EADDRINUSE
        assert str(refused.value.strerror).startswith("hera's loopback address cannot be bound (loopback 127.0.0.1: ")
    check_bindable(dataclasses.replace(ctx.cfg, port=port))  # free again


def test_a_loopback_listener_whose_port_is_held_is_logged_by_its_name_and_serves_plain_http_once_bound(tmp_path, store):
    # The retry is the addresses mode's own (M25 and M69), with no TLS context: the one listener, `loopback`, is logged
    # by that name while its port is held and once it is bound, and then answers in plain HTTP.
    ctx = as_loopback(app_ctx(tmp_path, store))
    setup_logging(tmp_path / "gateway.log")
    other = socket.socket()  # another process's listener, on the port the gateway is configured to take
    other.bind(("127.0.0.1", 0))
    other.listen()
    port = other.getsockname()[1]
    cfg = dataclasses.replace(ctx.cfg, port=port)
    async def go():
        try:
            listeners = await start_listeners(build_app(ctx), cfg, None)
        finally:
            other.close()  # the port free
        try:
            assert (listeners.missing, listeners.addresses) == (["loopback"], [])
            await listeners.retry()
            assert (listeners.missing, listeners.addresses) == ([], [("127.0.0.1", port)])
            async with aiohttp.ClientSession() as session:
                # The request as hera's nginx hands it on (C0.7, CC-77): one with no forwarded address would be logged
                # too, as `proxy.no_forwarded_address`, this gateway being production's.
                async with session.post(f"http://127.0.0.1:{port}/v1/breaker/reset", data=b"{}",
                                        headers=forwarded("192.168.1.50")) as r:
                    assert await refused(r) == (401, "signature_missing")
        finally:
            await listeners.cleanup()
    run(go())
    lines = map(json.loads, (tmp_path / "gateway.log").read_text().splitlines())
    lines = [line for line in lines if line["event"] != "api.write_refused"]   # a refused write's own line (CC-145)
    assert [(line["event"], line.get("listener"), line.get("error")) for line in lines] == [
        ("server.listener_failed", "loopback", "eaddrinuse"), ("server.listening", "loopback", None)]


# M38 of the whole-branch review (the coordinator's ruling): what a request may take before authentication is bounded.
# Its body is read within PRE_AUTH_READ_S of its head, or the connection is closed with no answer; its head arrives
# within as long of the connection's opening or of its last response, aiohttp's keep-alive timer being the one bound
# that a head has; and a source address has at most PRE_AUTH_IN_FLIGHT requests whose bodies are still being read, one
# more being `rate_limited`.

SLOW_HEAD = "POST /v1/presence HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 40\r\n\r\n"


async def until(condition, timeout=5.0):
    async with asyncio.timeout(timeout):
        while not condition():
            await asyncio.sleep(0.01)


async def closed_after(reader):
    """How long the server took to close a connection, and what it wrote first: nothing, for one closed unanswered."""
    loop = asyncio.get_running_loop()
    start = loop.time()
    got = await asyncio.wait_for(reader.read(), 5)
    return got, loop.time() - start


def test_a_body_that_trickles_past_the_bound_is_closed_with_no_answer(tmp_path, store, monkeypatch):
    monkeypatch.setattr(api_app, "PRE_AUTH_READ_S", 0.5)
    ctx = app_ctx(tmp_path, store)
    app = build_app(ctx)
    async def go():
        async with client_for(app) as c:
            reader, writer = await asyncio.open_connection(c.server.host, c.server.port)
            writer.write(SLOW_HEAD.encode() + b"{")  # 1 byte of its 40, the rest never sent
            await writer.drain()
            got = await closed_after(reader)
            writer.close()
            await until(lambda: not app[api_app.IN_FLIGHT])
            return got
    got, elapsed = run(go())
    assert got == b"" and 0.4 < elapsed < 2.5


def test_a_head_that_trickles_past_the_bound_is_closed(tmp_path, store, monkeypatch):
    monkeypatch.setattr(api_app, "PRE_AUTH_READ_S", 0.5)
    ctx = app_ctx(tmp_path, store)
    async def go():
        async with client_for(build_app(ctx)) as c:
            reader, writer = await asyncio.open_connection(c.server.host, c.server.port)
            writer.write(b"POST /v1/presence HTTP/1.1\r\nHost: x\r\n")  # a head with no end
            await writer.drain()
            got = await closed_after(reader)
            writer.close()
            return got
    got, elapsed = run(go())
    assert got == b"" and elapsed < 2.5


def test_an_address_with_requests_in_flight_before_authentication_is_refused_one_more(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    app = build_app(ctx)
    async def go():
        async with client_for(app) as c:
            held = []
            for _ in range(api_app.PRE_AUTH_IN_FLIGHT):
                reader, writer = await asyncio.open_connection(c.server.host, c.server.port)
                writer.write(SLOW_HEAD.encode())
                await writer.drain()
                held.append(writer)
            await until(lambda: app[api_app.IN_FLIGHT]["127.0.0.1"] == api_app.PRE_AUTH_IN_FLIGHT)
            r = await c.post("/v1/breaker/reset", data=b"{}")
            one_more = (r.status, (await r.json())["error"])
            for writer in held:
                writer.close()
            await until(lambda: not app[api_app.IN_FLIGHT])
            return one_more, await refused(await c.post("/v1/breaker/reset", data=b"{}"))
    one_more, after = run(go())
    assert one_more == (429, {"code": "rate_limited", "reason": "Too many requests: wait 1 s.", "args": {"n": 1},
                              "retry_after_s": 1})
    assert after == (401, "signature_missing")
