"""The client's address behind hera's nginx, alone as in production or with a further proxy in front of it (C0.7,
CC-77; the web app's design, 5.6 row 6): `proxy.client_address` by its five rules, and the caps before authentication,
which limit by that address in `loopback` mode and by the peer's in `addresses` mode, as before."""
import asyncio
import json
import logging

import pytest
from aiohttp import web

from agent_inbox.api.app import PAIR_BODY_MAX, build_app, client_of
from agent_inbox.health import Health
from agent_inbox.limits import AddressLimiter
from agent_inbox.logrule import log_event
from agent_inbox.proxy import FORWARDED, client_address, limit_key, own_authority
from tests.helpers import (ASSET, CTX_NOW, FORWARDER, SET_UPS, WEB_ORIGIN, as_loopback, client_for, enrol, forwarded,
                           make_ctx, run, sign_headers)

V = FORWARDER  # a further proxy in front of hera's nginx, as hera sees it: the one address that `forwarders` names


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


# One proxy, hera's own nginx, which is production (John's decision of 2026-11-18): `forwarders` is empty, and the
# last entry, hera's nginx's word on its own peer, is the client whatever stands before it.
@pytest.mark.parametrize("peer,lines,expected", [
    ("127.0.0.1", ["192.168.1.50"], ("192.168.1.50", True)),                   # as nginx sets it: its peer, alone
    ("127.0.0.1", ["192.168.1.9, 192.168.1.50"], ("192.168.1.50", True)),      # the client's own list, appended to
    ("127.0.0.1", ["192.168.1.9,192.168.1.50"], ("192.168.1.50", True)),
    ("127.0.0.1", [f"192.168.1.9, {V}, 192.168.1.50"], ("192.168.1.50", True)),   # however the client shaped it
    ("127.0.0.1", ["10.9.9.9, 192.168.1.9", "192.168.1.50"], ("192.168.1.50", True)),   # two lines are one list
    ("127.0.0.1", ["not-an-address, 192.168.1.50"], ("192.168.1.50", True)),   # the client's text is never read
    ("127.0.0.1", ["192.168.1.50, 192.168.1.50"], ("192.168.1.50", True)),
    ("127.0.0.1", ["192.168.1.9, 127.0.0.1"], ("127.0.0.1", True)),            # a client on hera, through its nginx
    ("127.0.0.1", ["2001:DB8::1"], ("2001:db8::1", True)),                     # the canonical text
    ("127.0.0.1", ["192.168.1.9, ::ffff:192.168.1.50"], ("192.168.1.50", True)),   # a dual-stack nginx's IPv4 peer
    ("127.0.0.1", ["192.168.1.50, not-an-address"], ("127.0.0.1", True)),      # no address at the end: the peer
    ("127.0.0.1", ["192.168.1.50, "], ("127.0.0.1", True)),
    ("127.0.0.1", ["192.168.1.50, 192.168.1.9x"], ("127.0.0.1", True)),
    ("127.0.0.1", ["192.168.1.50, fe80::1%en0"], ("127.0.0.1", True)),         # a zone: no address either
    ("127.0.0.1", [""], ("127.0.0.1", True)),
    ("127.0.0.1", [], ("127.0.0.1", False)),                                   # no header: the peer, nothing carried
    ("192.168.1.9", ["10.0.0.1"], ("192.168.1.9", False)),                     # no loopback peer: header not read
])
def test_behind_heras_nginx_alone_the_last_entry_is_the_client_and_never_the_clients_own_text(peer, lines, expected):
    assert client_address(peer, lines, ()) == expected


# A further proxy in front of hera's nginx, one that `forwarders` names: it sets the header to its own peer's address,
# and hera's nginx appends the proxy's. The entry before the proxy's is then the proxy's word on the client.
@pytest.mark.parametrize("peer,lines,expected", [
    ("127.0.0.1", [f"192.168.1.50, {V}"], ("192.168.1.50", True)),             # through both hops
    ("127.0.0.1", [f"192.168.1.50,{V}"], ("192.168.1.50", True)),
    ("127.0.0.1", ["192.168.1.77"], ("192.168.1.77", True)),                   # a peer of hera's nginx, not the proxy
    ("127.0.0.1", [f"192.168.1.9, {V}, 192.168.1.77"], ("192.168.1.77", True)),   # its forged list: the end decides
    ("127.0.0.1", [V], (V, True)),                                             # the proxy's own, none before it
    ("127.0.0.1", [f"{V}, {V}"], (V, True)),                                   # a client on the proxy's own machine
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
    ("127.0.0.1", [f"192.168.1.50, ::ffff:{V}"], ("192.168.1.50", True)),      # the proxy, seen as a mapped address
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
def test_with_a_further_proxy_in_front_the_clients_address_is_read_from_the_headers_end(peer, lines, expected):
    assert client_address(peer, lines, (V,)) == expected                                    # Review Focus 2


def test_with_no_forwarder_named_the_last_entry_is_the_client():
    assert client_address("127.0.0.1", [f"192.168.1.50, {V}"], ()) == (V, True)


@pytest.mark.parametrize("forwarders,through", SET_UPS)
def test_the_unsigned_limit_is_by_the_clients_address_and_a_forged_list_moves_no_bucket(tmp_path, forwarders, through):
    # Review Focus 2, behind hera's nginx alone and with a further proxy in front: one peer of hera's nginx, each time
    # under another forged list, is one client, the last entry, which hera's nginx appended.
    ctx = as_loopback(make_ctx(tmp_path), forwarders=forwarders)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(ctx.addresses.burst):                               # the address's burst (C3.1; CC-146)
                r = await c.get("/v1/sync", headers={FORWARDED: f"10.0.0.{i}, {V}, 192.168.1.77"})
                assert await refused(r) == (401, "signature_missing")
            r = await c.get("/v1/sync", headers={FORWARDED: f"10.0.0.99, {V}, 192.168.1.77"})
            assert await refused(r) == (429, "rate_limited")
            assert set(ctx.addresses._buckets) == {"192.168.1.77"}             # one bucket, the peer's, for them all
            r = await c.get("/v1/sync", headers=through("192.168.1.50"))       # another client, by the set-up's way
            assert await refused(r) == (401, "signature_missing")
            assert set(ctx.addresses._buckets) == {"192.168.1.77", "192.168.1.50"}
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
            for i in range(ctx.addresses.burst):                               # the address's burst (C3.1; CC-146)
                r = await c.get("/v1/sync", headers=forwarded(f"2001:db8:1:2::{i + 1:x}"))
                assert await refused(r) == (401, "signature_missing")
            r = await c.get("/v1/sync", headers=forwarded("2001:db8:1:2:ffff:ffff:ffff:ffff"))
            assert await refused(r) == (429, "rate_limited")               # one past the /64's burst, a fresh address
            r = await c.get("/v1/sync", headers=forwarded("2001:db8:1:3::1"))   # another /64
            assert await refused(r) == (401, "signature_missing")
            r = await c.get("/v1/sync", headers=forwarded("192.168.1.50"))      # and an IPv4 client, as ever
            assert await refused(r) == (401, "signature_missing")
    run(go())
    assert seen[0] == "2001:db8:1:2::1" and seen[ctx.addresses.burst] == "2001:db8:1:2:ffff:ffff:ffff:ffff"   # the address stays whole
    assert set(ctx.addresses._buckets) == {"2001:db8:1:2::/64", "2001:db8:1:3::/64", "192.168.1.50"}


@pytest.mark.parametrize("forwarders,through", SET_UPS)
def test_a_production_request_with_no_forwarded_address_is_its_peers_and_is_logged_once(tmp_path, caplog, forwarders,
                                                                                        through):
    # In either set-up hera's nginx writes the header on every request it hands on, so one without it says the same:
    # something on hera reached the listener itself, or hera's nginx no longer sets the header.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path), forwarders=forwarders)
    assert ctx.cfg.env == "prod" and ctx.cfg.forwarders == forwarders
    async def go():
        async with client_for(build_app(ctx)) as c:
            for _ in range(2):                                                 # as hera's nginx hands a request on
                assert await refused(await c.get("/v1/sync", headers=through("192.168.1.50"))) == (
                    401, "signature_missing")
            assert ctx.unforwarded is False and set(ctx.addresses._buckets) == {"192.168.1.50"}
            for _ in range(2):
                assert await refused(await c.get("/v1/sync")) == (401, "signature_missing")
            assert set(ctx.addresses._buckets) == {"192.168.1.50", "127.0.0.1"}   # limited by its peer's address
            assert await refused(await c.get("/v1/sync", headers=through("192.168.1.50"))) == (
                401, "signature_missing")
    run(go())
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    events = [event for event in events if event != "api.write_refused"]   # a refused write's own line (CC-145)
    assert ctx.unforwarded is True and events.count("proxy.no_forwarded_address") == 1   # latched until the next start


def test_development_takes_a_request_with_no_forwarded_address_as_the_direct_way_in(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path, "dev"))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refused(await c.get("/v1/sync")) == (401, "signature_missing")
    run(go())
    log_event("test.listening")                                                # the positive beside the negative
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    events = [event for event in events if event != "api.write_refused"]   # a refused write's own line (CC-145)
    assert ctx.unforwarded is False and events == ["test.listening"]


# A browser on hera that speaks for itself (the re-review of the fix wave; C0.7). The loopback listener is plain HTTP
# on 127.0.0.1, so a browser on hera reaches it with no proxy between and so with no `X-Forwarded-For`: John's own, at
# the page, or a page of any site by an image, a fetch or a form. Its browser sets `Sec-Fetch-Site` on each such
# request and no page can take it off. Such a request says nothing of the proxies, whatever it asks for; the one with
# neither header is what a hop that dropped `X-Forwarded-For` hands on from a client that is no browser, and still
# turns the latch.

BROWSER_ON_HERA = [
    ("GET", "/pair", {"Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"}, 200),
    ("GET", "/v1/sync", {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Sec-Fetch-Dest": "image"}, 401),
    ("POST", "/v1/pair", {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors", "Origin": "http://evil.example",
                          "Content-Type": "text/plain"}, 401),
]


def proxy_state(ctx):
    """What the gateway holds of the proxies: the latch, and health's `proxy` as its snapshot reads it."""
    return ctx.unforwarded, Health(ctx).snapshot(ctx.clock.now())["proxy"]


def proxy_lines(caplog):
    """How many times the log holds `proxy.no_forwarded_address` so far."""
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    events = [event for event in events if event != "api.write_refused"]   # a refused write's own line (CC-145)
    return events.count("proxy.no_forwarded_address")


@pytest.mark.parametrize("method,path,marks,status", BROWSER_ON_HERA)
def test_in_production_a_browsers_own_request_with_no_forwarded_address_says_nothing_of_the_proxies(
        tmp_path, caplog, method, path, marks, status):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert proxy_state(ctx) == (False, "ok")
            for _ in range(2):
                assert (await c.request(method, path, headers=marks)).status == status
            assert proxy_state(ctx) == (False, "ok")                           # the latch not set, health as it was
            assert set(ctx.addresses._buckets) == {"127.0.0.1"}                # and limited by its peer's, as before
    run(go())
    log_event("test.listening")                                                # the positive beside the negative
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    events = [event for event in events if event != "api.write_refused"]   # a refused write's own line (CC-145)
    assert events == ["test.listening"]


@pytest.mark.parametrize("method,path,marks,status", BROWSER_ON_HERA)
def test_in_production_the_same_request_without_sec_fetch_site_turns_the_latch_as_before(
        tmp_path, caplog, method, path, marks, status):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path))
    bare = {name: value for name, value in marks.items() if name != "Sec-Fetch-Site"}
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert proxy_state(ctx) == (False, "ok") and proxy_lines(caplog) == 0
            for _ in range(2):                                     # what a hop that dropped the header sends
                assert (await c.request(method, path, headers=bare)).status == status
            assert proxy_state(ctx) == (True, "no_forwarded_address") and proxy_lines(caplog) == 1
            assert (await c.request(method, path, headers=marks)).status == status
            assert proxy_state(ctx) == (True, "no_forwarded_address") and proxy_lines(caplog) == 1    # as it was
    run(go())


# The page of the production name itself (the coordinator's ruling R1b; C0.7). A browser's request that came through
# a hop which dropped `X-Forwarded-For` carries its `Sec-Fetch-Site` still, so the rule above alone would hide that
# fault from every browser. What tells such a request from a browser on hera is its `Origin`: the client's page is
# served under gateway.toml's `origin`, a browser writes that header itself on every POST, and no page under another
# origin can send it. So a request with no forwarded address whose one `Origin` line is the configured origin, byte
# for byte, came through the hops, and turns the latch whatever else it carries.

def of_the_page(*origins):
    """The headers of a POST that a page's own `fetch` makes, with one `Origin` line for each of `origins`."""
    return [("Sec-Fetch-Site", "same-origin"), ("Sec-Fetch-Mode", "cors"), ("Sec-Fetch-Dest", "empty"),
            *(("Origin", origin) for origin in origins)]


def seeing_origins(ctx):
    """The app over `ctx`, and the list that takes the `Origin` lines of each request as the gateway received them."""
    seen = []
    @web.middleware
    async def watch(request, handler):
        seen.append(request.headers.getall("Origin", []))
        return await handler(request)
    app = build_app(ctx)
    app.middlewares.insert(1, watch)
    return app, seen


def test_in_production_a_post_of_the_names_own_page_with_no_forwarded_address_turns_the_latch(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path))
    assert ctx.cfg.origin == WEB_ORIGIN
    app, seen = seeing_origins(ctx)
    async def go():
        async with client_for(app) as c:
            assert proxy_state(ctx) == (False, "ok") and proxy_lines(caplog) == 0
            for _ in range(2):
                assert await refused(await c.post("/v1/pair", headers=of_the_page(WEB_ORIGIN))) == (
                    401, "signature_missing")
            assert proxy_state(ctx) == (True, "no_forwarded_address") and proxy_lines(caplog) == 1
    run(go())
    assert seen == [[WEB_ORIGIN]] * 2


@pytest.mark.parametrize("origins", [
    ["http://evil.example"], ["https://evil.example"], ["null"], [""], [],             # another site's, or none
    ["HTTPS://inbox.hera.lan"], ["https://INBOX.hera.lan"], ["https://Inbox.Hera.Lan"],         # no spelling that the
    [WEB_ORIGIN + ":443"], [WEB_ORIGIN + "/"], [WEB_ORIGIN + ".evil.example"],                  # configuration forbids
    ["http://inbox.hera.lan"], ["https://inbox.hera.lan:8443"], ["https://x.inbox.hera.lan"],
    [WEB_ORIGIN + ", " + WEB_ORIGIN], [WEB_ORIGIN + " " + WEB_ORIGIN],
    [WEB_ORIGIN, WEB_ORIGIN], [WEB_ORIGIN, "http://evil.example"], ["null", WEB_ORIGIN],        # two lines: no match
])
def test_in_production_any_other_origin_or_two_of_them_with_no_forwarded_address_turns_nothing(
        tmp_path, caplog, origins):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path))
    app, seen = seeing_origins(ctx)
    async def go():
        async with client_for(app) as c:
            for _ in range(2):
                assert await refused(await c.post("/v1/pair", headers=of_the_page(*origins))) == (
                    401, "signature_missing")
            assert proxy_state(ctx) == (False, "ok") and proxy_lines(caplog) == 0
            assert seen == [origins] * 2                                       # each line arrived as it was sent
            there = f"http://127.0.0.1:{c.port}"                               # John's own browser, at the listener
            assert await refused(await c.post("/v1/pair", headers=of_the_page(there))) == (401, "signature_missing")
            assert proxy_state(ctx) == (False, "ok") and proxy_lines(caplog) == 0
            # the control, and the positive beside the negative: the one line that is the configured origin
            assert await refused(await c.post("/v1/pair", headers=of_the_page(WEB_ORIGIN))) == (
                401, "signature_missing")
            assert proxy_state(ctx) == (True, "no_forwarded_address") and proxy_lines(caplog) == 1
    run(go())


def test_in_production_one_of_home_assistants_calls_turns_nothing_whatever_origin_it_names(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path))
    async def go():
        async with client_for(build_app(ctx)) as c:
            for headers in (of_the_page(WEB_ORIGIN), [("Origin", WEB_ORIGIN)]):
                assert await refused(await c.post("/v1/ha/answer", headers=headers)) == (404, "not_found")
            assert proxy_state(ctx) == (False, "ok")
    run(go())
    log_event("test.listening")                                                # the positive beside the negative
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    events = [event for event in events if event != "api.write_refused"]   # a refused write's own line (CC-145)
    assert events == ["test.listening"]


def test_in_development_the_names_own_origin_with_no_forwarded_address_turns_nothing(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path, "dev"), origin=WEB_ORIGIN)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refused(await c.post("/v1/pair", headers=of_the_page(WEB_ORIGIN))) == (
                401, "signature_missing")
            assert proxy_state(ctx) == (False, "ok")
    run(go())
    log_event("test.listening")                                                # the positive beside the negative
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    events = [event for event in events if event != "api.write_refused"]   # a refused write's own line (CC-145)
    assert events == ["test.listening"]


def test_the_addresses_mode_never_reads_the_header(tmp_path):
    ctx = make_ctx(tmp_path, listen="addresses")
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


# The listener's own authority (C0.7; the fix wave's A4). A page under a plain `http` name that its own resolver
# points at 127.0.0.1 is of one origin with the loopback listener in its browser's eyes: the browser sends it no
# `Sec-Fetch-Site` and lets it write any header, `X-Forwarded-For` among them. What such a page cannot write is the
# `Host` its browser sends, which names the page's own name. hera's nginx sets `Host` to the loopback authority, and
# a browser or a test that opens the gateway directly sends it, as this module's client does: `127.0.0.1:<port>`.

@pytest.mark.parametrize("hosts,target,port,own", [
    (["127.0.0.1:7443"], "/pair", 7443, True),
    (["localhost:7443"], "/v1/sync?after=0", 7443, True),
    (["LOCALHOST:7443"], "/", 7443, True),                                     # compared once lower-cased
    (["LocalHost:7444"], "/", 7444, True),
    (["127.0.0.1:80"], "/", 80, True), (["localhost:80"], "/", 80, True),      # at port 80, with the port or bare
    (["127.0.0.1"], "/", 80, True), (["localhost"], "/", 80, True), (["LOCALHOST"], "/", 80, True),
    (["127.0.0.1:7443"], "http://127.0.0.1:7443/pair", 7443, True),            # an absolute target, its authority too
    (["localhost:7443"], "HTTP://LocalHost:7443", 7443, True),
    (["127.0.0.1:7443"], "http://localhost:7443?x=1", 7443, True),
    ([], "/pair", 7443, False),                                                # no Host
    (["127.0.0.1:7443", "127.0.0.1:7443"], "/pair", 7443, False),              # two, though each is the listener's
    (["127.0.0.1:7443", "evil.example"], "/pair", 7443, False),
    ([""], "/pair", 7443, False),
    (["127.0.0.1"], "/pair", 7443, False), (["localhost"], "/pair", 7443, False),      # bare, and the port not 80
    (["127.0.0.1:7444"], "/pair", 7443, False), (["127.0.0.1:80"], "/pair", 7443, False),   # another port
    (["127.0.0.1:443"], "/pair", 443, True), (["127.0.0.1"], "/pair", 443, False),     # only 80 is ever left out
    (["127.0.0.1:07443"], "/pair", 7443, False), (["127.0.0.1:7443:7443"], "/pair", 7443, False),
    (["127.0.0.1.:7443"], "/pair", 7443, False), (["localhost.:7443"], "/pair", 7443, False),   # a trailing dot
    (["localhost."], "/pair", 80, False),
    (["[::1]:7443"], "/pair", 7443, False), (["::1"], "/pair", 80, False),
    (["0.0.0.0:7443"], "/pair", 7443, False), (["127.0.0.2:7443"], "/pair", 7443, False),
    (["127.1:7443"], "/pair", 7443, False), (["2130706433:7443"], "/pair", 7443, False),
    (["evil.example:7443"], "/pair", 7443, False), (["evil.example"], "/pair", 80, False),
    (["inbox.hera.lan"], "/pair", 7443, False),                                # the page's own name: nginx sends none
    (["localhost.evil.example:7443"], "/pair", 7443, False), (["evil.localhost:7443"], "/pair", 7443, False),
    (["john@127.0.0.1:7443"], "/pair", 7443, False), (["127.0.0.1:7443 "], "/pair", 7443, False),
    (["127.0.0.1:7443/"], "/pair", 7443, False), (["http://127.0.0.1:7443"], "/pair", 7443, False),
    # Look-alike spellings are refused: the Kelvin sign for `k`, the dotless i, fullwidth digits. These rows show
    # that and no more. No character outside ASCII lower-cases to a letter of `localhost` or to a digit, so each is
    # refused by the comparison alone: `proxy._one_of`'s `isascii` guard is defensive, and no input tells it from its
    # absence.
    (["LOCA\u212aHOST:7443"], "/pair", 7443, False), (["loca\u212ahost:7443"], "/pair", 7443, False),
    (["local\u0131ost:7443"], "/pair", 7443, False), (["127.0.0.\uff11:7443"], "/pair", 7443, False),
    (["127.0.0.1:\uff17\uff14\uff14\uff13"], "/pair", 7443, False), (["\uff11\uff12\uff17.0.0.1"], "/pair", 80, False),
    (["127.0.0.1:7443"], "http://LOCA\u212aHOST:7443/pair", 7443, False),      # and in an absolute target's authority
    (["127.0.0.1:7443"], "http://evil.example:7443/pair", 7443, False),        # an absolute target of another name
    (["127.0.0.1:7443"], "http://evil.example/pair", 7443, False),
    (["127.0.0.1:7443"], "http://john@127.0.0.1:7443/pair", 7443, False),
    (["127.0.0.1:7443"], "http://127.0.0.1:7444/pair", 7443, False),
    (["127.0.0.1:7443"], "http://127.0.0.1/pair", 7443, False),
    (["127.0.0.1:7443"], "https://127.0.0.1:7443/pair", 7443, False),          # the listener is plain HTTP
    (["127.0.0.1:7443"], "ftp://127.0.0.1:7443/pair", 7443, False),
    (["127.0.0.1:7443"], "*", 7443, False), (["127.0.0.1:7443"], "evil.example:443", 7443, False),
    (["127.0.0.1:7443"], "", 7443, False),
    (["evil.example:7443"], "http://127.0.0.1:7443/pair", 7443, False),        # the target's alone is not enough
])
def test_the_listeners_own_authority_is_one_of_the_two_loopback_names_at_its_port(hosts, target, port, own):
    assert own_authority(hosts, target, port) is own


SECURITY = ("Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy", "Cross-Origin-Opener-Policy",
            "Cross-Origin-Resource-Policy")


async def raw(port, head):
    """The bytes `head`, a request's whole head, sent to 127.0.0.1 at `port` on a connection of their own: the
    response's status and its body's bytes."""
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    try:
        writer.write(head)
        await writer.drain()
        answer = await asyncio.wait_for(reader.read(), 30)
    finally:
        writer.close()
    top, _, body = answer.partition(b"\r\n\r\n")
    return int(top.split(b" ")[1]), top, body


def counted(ctx):
    """What a request refused for its Host must leave as it was: the addresses' buckets, the bodies in flight being
    none either way, the devices' buckets, and the proxy's state."""
    return dict(ctx.addresses._buckets), dict(ctx.device_requests._buckets), ctx.unforwarded


@pytest.mark.parametrize("env", ["prod", "dev"])
def test_in_the_loopback_mode_a_request_is_served_only_under_the_listeners_own_authority(tmp_path, env):
    ctx = as_loopback(make_ctx(tmp_path, env))
    async def go():
        async with client_for(build_app(ctx)) as c:
            port, via = c.port, forwarded("192.168.1.50")
            for path in ("/pair", "/assets/" + ASSET):
                for name in ("evil.example", "0.0.0.0", "[::1]", "127.0.0.1.", "localhost.", "127.0.0.2", "hera.lan",
                             "inbox.hera.lan", "localhost.evil.example"):
                    for host in (f"{name}:{port}", name):
                        r = await c.get(path, headers={"Host": host, **via})
                        assert await refused(r) == (404, "not_found"), host
                        assert all(header in r.headers for header in SECURITY) and "Server" not in r.headers
                for host in (f"127.0.0.1:{port + 1}", f"localhost:{port + 1}", "127.0.0.1", "localhost", "127.0.0.1:80",
                             f"127.0.0.1:0{port}", f"john@127.0.0.1:{port}"):
                    assert await refused(await c.get(path, headers={"Host": host, **via})) == (404, "not_found"), host
            # the forms that only a hand-made request has: no Host, an empty one, and an absolute target
            for head in (f"GET /pair HTTP/1.0\r\n\r\n",
                         f"GET /pair HTTP/1.1\r\nHost:\r\nConnection: close\r\n\r\n",
                         f"GET http://evil.example:{port}/pair HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
                         "Connection: close\r\n\r\n",
                         f"GET http://evil.example/pair HTTP/1.1\r\nHost: localhost:{port}\r\n"
                         "Connection: close\r\n\r\n",
                         f"GET https://127.0.0.1:{port}/pair HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n"
                         "Connection: close\r\n\r\n"):
                status, top, body = await raw(port, head.encode())
                assert (status, json.loads(body)["error"]["code"]) == (404, "not_found"), head
                assert b"Content-Security-Policy: " in top and b"\r\nServer:" not in top
            # two forms never reach the gateway: aiohttp's own parser answers each with its bare 400 (C0.7's residue)
            for head in (f"GET /pair HTTP/1.1\r\nConnection: close\r\n\r\n",
                         f"GET /pair HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nHost: 127.0.0.1:{port}\r\n"
                         "Connection: close\r\n\r\n",
                         f"GET /pair HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nHost: evil.example\r\n"
                         "Connection: close\r\n\r\n"):
                status, top, body = await raw(port, head.encode())
                assert status == 400 and b"<!doctype html>" not in body, head
            assert counted(ctx) == ({}, {}, False)                 # nothing counted, and no word on the proxies
            # and what is served: the client's own authority, `localhost` at the port, any case, an absolute target
            assert (await c.get("/pair")).status == 200
            for host in (f"127.0.0.1:{port}", f"localhost:{port}", f"LOCALHOST:{port}", f"LocalHost:{port}"):
                r = await c.get("/pair", headers={"Host": host, **via})
                assert (r.status, r.headers["Content-Type"]) == (200, "text/html; charset=utf-8"), host
                assert (await c.get("/assets/" + ASSET, headers={"Host": host, **via})).status == 200, host
            for target, host in ((f"http://127.0.0.1:{port}/pair", f"127.0.0.1:{port}"),
                                 (f"HTTP://LocalHost:{port}/pair?x=1", f"localhost:{port}")):
                head = f"GET {target} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n"
                status, top, body = await raw(port, head.encode())
                assert status == 200 and body.startswith(b"<!doctype html>"), target
    run(go())


def test_under_another_name_no_page_no_file_and_no_signed_call_is_reached_and_nothing_is_counted(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    as_loopback(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            there = {"Host": f"evil.example:{c.port}", FORWARDED: f"192.168.1.50, {V}"}     # as a rebound page sends
            for path in ("/", "/pair", "/stream", "/assets/" + ASSET, "/sw.js", "/build.json", "/v1/sync",
                         "/v1/nothing-here"):
                assert await refused(await c.get(path, headers=there)) == (404, "not_found"), path
            assert await refused(await c.post("/v1/pair", data=b"x" * (PAIR_BODY_MAX + 1), headers=there)) == (
                404, "not_found")                                  # before the sizes too: never 413
            once = sign_headers("GET", "/v1/nothing-here", "", b"", d + ".sig", 1, int(CTX_NOW), "n" * 22)
            for _ in range(3):
                r = await c.get("/v1/nothing-here", headers={**once, **there})
                assert await refused(r) == (404, "not_found")
            assert counted(ctx) == ({}, {}, False)
            assert ctx.db.execute("SELECT COUNT(*) FROM seen_nonces").fetchone()[0] == 0     # its nonce is not spent
            r = await c.get("/v1/nothing-here", headers={**once, **forwarded("192.168.1.50")})
            assert await refused(r) == (404, "not_found")          # the same signed bytes, verified now: no replay
            assert ctx.db.execute("SELECT COUNT(*) FROM seen_nonces").fetchone()[0] == 1
            assert set(ctx.addresses._buckets) == {"192.168.1.50"} and set(ctx.device_requests._buckets) == {d}
            r = await c.get("/v1/nothing-here", headers={**once, **forwarded("192.168.1.50")})
            assert await refused(r) == (401, "nonce_replayed")
    run(go())


def test_the_addresses_mode_asks_nothing_of_the_host(tmp_path):
    ctx = make_ctx(tmp_path, listen="addresses")
    async def go():
        async with client_for(build_app(ctx)) as c:
            for host in ("evil.example", "hera.lan:7443", f"127.0.0.1:{c.port}"):
                assert await refused(await c.get("/v1/sync", headers={"Host": host})) == (401, "signature_missing")
                assert await refused(await c.get("/pair", headers={"Host": host})) == (401, "signature_missing")
    run(go())
