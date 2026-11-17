"""The client's address behind the two proxies (C0.7, CC-77; the web app's design, 5.6 row 6): `proxy.client_address`
by its five rules, and the caps before authentication, which limit by that address in `loopback` mode and by the peer's
in `addresses` mode, as before."""
import json
import logging

import pytest
from aiohttp import web

from agent_inbox.api.app import PAIR_BODY_MAX, build_app, client_of
from agent_inbox.limits import AddressLimiter
from agent_inbox.logrule import log_event
from agent_inbox.proxy import FORWARDED, client_address, limit_key
from tests.helpers import FORWARDER, as_loopback, client_for, forwarded, make_ctx, run

V = FORWARDER


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


@pytest.mark.parametrize("peer,lines,expected", [
    ("127.0.0.1", [f"192.168.1.50, {V}"], ("192.168.1.50", True)),             # through both hops
    ("127.0.0.1", [f"192.168.1.50,{V}"], ("192.168.1.50", True)),
    ("127.0.0.1", ["192.168.1.77"], ("192.168.1.77", True)),                   # a peer of hera's route, without Vulcan
    ("127.0.0.1", [f"192.168.1.9, {V}, 192.168.1.77"], ("192.168.1.77", True)),   # its forged list: the end decides
    ("127.0.0.1", [V], (V, True)),                                             # Vulcan's own, none before it
    ("127.0.0.1", [f"{V}, {V}"], (V, True)),                                   # Home Assistant, which runs on Vulcan
    ("127.0.0.1", ["10.9.9.9", f"192.168.1.50, {V}"], ("192.168.1.50", True)),    # two lines are one list
    ("127.0.0.1", [f"2001:DB8::1, {V}"], ("2001:db8::1", True)),               # the canonical text
    ("127.0.0.1", [], ("127.0.0.1", False)),
    ("127.0.0.1", [f"not-an-address, {V}"], ("127.0.0.1", True)),
    ("127.0.0.1", ["192.168.1.50, "], ("127.0.0.1", True)),
    ("127.0.0.1", [""], ("127.0.0.1", True)),
    ("127.0.0.1", [f"192.168.1.50, {V}x"], ("127.0.0.1", True)),
    ("192.168.1.9", ["10.0.0.1"], ("192.168.1.9", False)),                     # no loopback peer: header not read
    # The whole-branch review: an IPv4-mapped entry, as a dual-stack nginx writes an IPv4 peer, is that IPv4 address,
    # for the client and against `forwarders`; and an entry with a zone is no address.
    ("127.0.0.1", [f"192.168.1.50, ::ffff:{V}"], ("192.168.1.50", True)),      # Vulcan, seen as a mapped address
    ("127.0.0.1", [f"::ffff:192.168.1.50, ::ffff:{V}"], ("192.168.1.50", True)),
    ("127.0.0.1", [f"::FFFF:192.168.1.50, {V}"], ("192.168.1.50", True)),
    ("127.0.0.1", [f"::ffff:c0a8:132, {V}"], ("192.168.1.50", True)),          # the same address, its hex spelling
    ("127.0.0.1", ["::ffff:192.168.1.77"], ("192.168.1.77", True)),
    ("127.0.0.1", [f"::ffff:{V}"], (V, True)),
    ("127.0.0.1", [f"fe80::1%en0, {V}"], ("127.0.0.1", True)),                 # a zone: no address, so the peer
    ("127.0.0.1", ["fe80::1%en0"], ("127.0.0.1", True)),
    ("127.0.0.1", ["fe80::1%" + "x" * 300], ("127.0.0.1", True)),
    ("127.0.0.1", [f"192.168.1.50, {V}%1"], ("127.0.0.1", True)),
    ("127.0.0.1", [f"192.168.1.50, ::ffff:{V}%1"], ("127.0.0.1", True)),
    ("::ffff:192.168.1.9", ["10.0.0.1"], ("::ffff:192.168.1.9", False)),       # no loopback peer, however spelt
])
def test_the_clients_address_is_read_from_the_headers_end(peer, lines, expected):           # Review Focus 2
    assert client_address(peer, lines, (V,)) == expected


def test_with_no_forwarder_named_the_last_entry_is_the_client():
    assert client_address("127.0.0.1", [f"192.168.1.50, {V}"], ()) == (V, True)


def test_the_unsigned_limit_is_by_the_clients_address_and_a_forged_list_moves_no_bucket(tmp_path):   # Review Focus 2
    ctx = as_loopback(make_ctx(tmp_path))
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(60):        # one peer of hera's route, each time under another forged list
                r = await c.get("/v1/sync", headers={FORWARDED: f"10.0.0.{i}, {V}, 192.168.1.77"})
                assert await refused(r) == (401, "signature_missing")
            r = await c.get("/v1/sync", headers={FORWARDED: f"10.0.0.99, {V}, 192.168.1.77"})
            assert await refused(r) == (429, "rate_limited")
            r = await c.get("/v1/sync", headers=forwarded("192.168.1.50"))     # another client, through Vulcan
            assert await refused(r) == (401, "signature_missing")
    run(go())


@pytest.mark.parametrize("address,key", [
    ("192.168.1.50", "192.168.1.50"), ("127.0.0.1", "127.0.0.1"), ("", ""), ("not an address", "not an address"),
    ("2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"), ("2001:db8:1:2::", "2001:db8:1:2::/64"),
    ("2001:db8:1:3::1", "2001:db8:1:3::/64"), ("::1", "::/64"), ("fe80::aede:48ff:fe00:1122", "fe80::/64")])
def test_the_limits_key_of_an_ipv6_address_is_its_64_and_of_any_other_the_address_itself(address, key):
    assert limit_key(address) == key


def test_an_ipv6_client_is_limited_by_its_64_whatever_address_of_it_each_request_names(tmp_path):
    # The whole-branch review's probe: a machine that holds a /64 sends each unsigned request from another address
    # of it, and each was a full bucket of its own.
    ctx, seen = as_loopback(make_ctx(tmp_path)), []
    @web.middleware
    async def watch(request, handler):
        try:
            return await handler(request)
        finally:
            seen.append(client_of(request))
    app = build_app(ctx)
    app.middlewares.insert(1, watch)
    async def go():
        async with client_for(app) as c:
            for i in range(60):
                r = await c.get("/v1/sync", headers=forwarded(f"2001:db8:1:2::{i + 1:x}"))
                assert await refused(r) == (401, "signature_missing")
            r = await c.get("/v1/sync", headers=forwarded("2001:db8:1:2:ffff:ffff:ffff:ffff"))
            assert await refused(r) == (429, "rate_limited")               # the 61st of the /64, a fresh address
            r = await c.get("/v1/sync", headers=forwarded("2001:db8:1:3::1"))   # another /64
            assert await refused(r) == (401, "signature_missing")
            r = await c.get("/v1/sync", headers=forwarded("192.168.1.50"))      # and an IPv4 client, as ever
            assert await refused(r) == (401, "signature_missing")
    run(go())
    assert seen[0] == "2001:db8:1:2::1" and seen[60] == "2001:db8:1:2:ffff:ffff:ffff:ffff"   # the address stays whole
    assert set(ctx.addresses._buckets) == {"2001:db8:1:2::/64", "2001:db8:1:3::/64", "192.168.1.50"}


def test_a_production_request_with_no_forwarded_address_is_its_peers_and_is_logged_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert ctx.unforwarded is False
            for _ in range(2):
                assert await refused(await c.get("/v1/sync")) == (401, "signature_missing")
    run(go())
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    assert ctx.unforwarded is True and events.count("proxy.no_forwarded_address") == 1


def test_development_takes_a_request_with_no_forwarded_address_as_the_direct_way_in(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path, "dev"))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refused(await c.get("/v1/sync")) == (401, "signature_missing")
    run(go())
    log_event("test.listening")                                                # the positive beside the negative
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    assert ctx.unforwarded is False and events == ["test.listening"]


def test_the_addresses_mode_never_reads_the_header(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.addresses = AddressLimiter(per_minute=300, burst=2)
    async def go():
        async with client_for(build_app(ctx)) as c:
            codes = [await refused(await c.get("/v1/sync", headers={FORWARDED: f"10.0.0.{i}"})) for i in range(3)]
            assert codes == [(401, "signature_missing")] * 2 + [(429, "rate_limited")]   # all three are the peer's
    run(go())


def test_client_of_is_the_address_the_caps_counted_by_and_the_peers_where_they_refused_before_reading_it(tmp_path):
    ctx, seen = as_loopback(make_ctx(tmp_path)), []
    @web.middleware
    async def watch(request, handler):                 # outside the caps: it looks once they have passed or refused
        try:
            return await handler(request)
        finally:
            seen.append(client_of(request))
    app = build_app(ctx)
    app.middlewares.insert(1, watch)                   # inside the errors, so that each refusal is answered as ever
    async def go():
        async with client_for(app) as c:
            r = await c.get("/v1/sync", headers=forwarded("192.168.1.50"))
            assert await refused(r) == (401, "signature_missing")
            r = await c.post("/v1/pair", data=b"x" * (PAIR_BODY_MAX + 1), headers=forwarded("192.168.1.50"))
            assert await refused(r) == (413, "too_large")
    run(go())
    assert seen == ["192.168.1.50", "127.0.0.1"]
