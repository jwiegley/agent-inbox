import pytest

from agent_inbox.api.app import build_app
from agent_inbox.ids import new_token
from agent_inbox.limits import AddressLimiter, DeviceRequests
from agent_inbox.vocab import GatewayError
from tests.helpers import (CTX_NOW, as_loopback, b64url, client_for, enrol, enrol_native, enrol_web, forwarded,
                           make_ctx, point_of, run, sign_headers)

D = "7c1e2b9a40d3"


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


def call(c, i, keyid, scalar, path="/v1/nothing-here"):
    """A signed GET of `path`, by default one no route takes, the i-th, each through hera's nginx from another
    client's address."""
    headers = sign_headers("GET", path, "", b"", keyid, scalar, int(CTX_NOW), new_token())
    return c.get(path, headers={**headers, **forwarded(f"10.2.{i // 250}.{i % 250}")})


def test_a_device_has_600_requests_a_minute_in_bursts_of_120():
    limiter = DeviceRequests()
    for _ in range(120):
        limiter.take(D, 1000.0)
    with pytest.raises(GatewayError) as over:
        limiter.take(D, 1000.0)
    assert (over.value.code, over.value.retry_after_s, over.value.args_) == ("rate_limited", 1, {"n": 1})
    limiter.take(D, 1000.1)                      # 600 a minute: one every 100 ms
    limiter.take("ffffffffffff", 1000.0)         # another device's are its own


def test_the_device_limit_counts_verified_requests_whatever_address_each_came_by(tmp_path):
    ctx = make_ctx(tmp_path)
    d, other = enrol(ctx), enrol(ctx, 4)
    as_loopback(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(200):                 # another key's signatures under the device's key id spend nothing
                assert await refused(await call(c, i, d + ".sig", 3)) == (401, "signature_invalid")
            for i in range(200, 320):
                assert await refused(await call(c, i, d + ".sig", 1)) == (404, "not_found")
            r = await call(c, 320, d + ".sig", 1)                               # the 121st, from yet another address
            assert await refused(r) == (429, "rate_limited") and (await r.json())["error"]["retry_after_s"] == 1
            assert await refused(await call(c, 321, other + ".sig", 4)) == (404, "not_found")
            ctx.clock.advance(0.1)
            assert await refused(await call(c, 322, d + ".sig", 1)) == (404, "not_found")
    run(go())


def test_the_addresses_mode_has_no_device_limit(tmp_path):
    ctx = make_ctx(tmp_path, listen="addresses")
    d = enrol_native(ctx)
    ctx.addresses = AddressLimiter(per_minute=6000, burst=6000)                 # the address limit out of the way
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(130):
                assert await refused(await call(c, i, d + ".sig", 1)) == (404, "not_found")
    run(go())


def test_a_pairings_own_key_is_no_devices_and_is_not_counted(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path))
    keyid = "pair:" + b64url(point_of(1))
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(130):                 # each verified under the key its key id spells, refused at its body
                headers = sign_headers("POST", "/v1/pair", "", b"{}", keyid, 1, int(CTX_NOW), new_token())
                r = await c.post("/v1/pair", data=b"{}", headers={**headers, **forwarded(f"10.2.0.{i}")})
                assert await refused(r) == (400, "malformed")
    run(go())


def test_a_pending_devices_requests_are_counted_before_its_refusal(tmp_path):
    ctx = make_ctx(tmp_path)
    enrol(ctx)
    pending = enrol_web(ctx, 4, "iPad", confirm=False)
    as_loopback(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(120):                 # the one call a pending device signs, verified and then refused (C6.3)
                assert await refused(await call(c, i, pending + ".sig", 4, "/v1/sync")) == (403, "device_pending")
            assert await refused(await call(c, 120, pending + ".sig", 4, "/v1/sync")) == (429, "rate_limited")
    run(go())


def test_the_devices_count_is_taken_after_the_nonce_so_a_replay_spends_nothing(tmp_path):
    # The whole-branch review's pin of the order that the design names (5.6 row 7, "after the nonce"): a request
    # whose nonce was seen before is refused `nonce_replayed` and is no request of the device's budget.
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    as_loopback(ctx)
    path = "/v1/nothing-here"
    async def go():
        async with client_for(build_app(ctx)) as c:
            once = sign_headers("GET", path, "", b"", d + ".sig", 1, int(CTX_NOW), new_token())
            r = await c.get(path, headers={**once, **forwarded("10.2.9.1")})
            assert await refused(r) == (404, "not_found")                       # verified and counted: the first
            for i in range(200):                 # the same signed bytes again, more often than a burst holds
                r = await c.get(path, headers={**once, **forwarded(f"10.2.{8 - i // 250}.{i % 250}")})
                assert await refused(r) == (401, "nonce_replayed"), i
            for i in range(119):                 # and the burst's other 119 are all still there
                assert await refused(await call(c, i, d + ".sig", 1)) == (404, "not_found"), i
            assert await refused(await call(c, 119, d + ".sig", 1)) == (429, "rate_limited")
    run(go())
