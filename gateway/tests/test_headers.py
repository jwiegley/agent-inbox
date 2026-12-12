"""The headers on every response of the web mode (C0.7, CC-78; the web app's design, 6.1's P4 and P6): the page's five
security headers on every route, every refusal status and the stream; `Strict-Transport-Security` under its two
conditions; the cache rules; and no `Server` header. In `addresses` mode none of them, and aiohttp's own `Server`."""
import re

from agent_inbox.api.app import build_app
from agent_inbox.limits import AddressLimiter
from tests.helpers import (ASSET, BUNDLE_ID, CTX_NOW, FORWARDER, as_loopback, client_for, enrol, enrol_native, enrol_web,
                           forwarded, fronted, make_ctx, run, signed)
from tests.test_app import with_routes

EXPECTED = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
                               "font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; "
                               "form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; "
                               "trusted-types inbox",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Resource-Policy": "same-origin"}
NOW = int(CTX_NOW)


def carried(r):
    return {name: r.headers.get(name) for name in EXPECTED}


def sample(canonical):
    """A path that the route of `canonical` takes."""
    given = {"{tag}": "0123456789abcdef", "{file}": ASSET}
    return re.sub(r"\{[a-z_]+\}", lambda found: given.get(found[0], "x"), canonical)


def web(tmp_path):
    """A loopback context and a device that can sign: enrolled before the mode is turned (Conventions)."""
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    return as_loopback(ctx), device


def test_every_route_answers_with_the_headers_signed_or_not(tmp_path):
    ctx, _ = web(tmp_path)
    app = build_app(ctx)
    calls = sorted({(route.method, sample(route.resource.canonical)) for route in app.router.routes()})
    assert len(calls) > 40
    async def go():
        async with client_for(app) as c:
            for i, (method, path) in enumerate(calls):              # each from its own address: the limit is not met
                r = await c.request(method, path, headers=forwarded(f"10.1.{i // 250}.{i % 250}"))
                assert carried(r) == EXPECTED and "Server" not in r.headers, (method, path)
                assert r.headers["Strict-Transport-Security"] == "max-age=31536000", (method, path)
                if path.startswith("/v1/"):
                    assert r.headers["Cache-Control"] == "no-store", (method, path)
    run(go())


def test_each_refusal_status_carries_them_and_is_never_stored(tmp_path):
    ctx, d = web(tmp_path)
    pending = enrol_web(ctx, 4, "iPad", confirm=False)
    async def boom(request):
        raise RuntimeError("a fault of the gateway's own")
    def call(c, method, path, device=d, scalar=1, **more):
        return signed(c, method, path, keyid=f"{device}.sig", scalar=scalar, created=NOW, **more)
    async def go():
        async with client_for(with_routes(ctx, ("GET", "/v1/boom", boom))) as c:
            answers = [await call(c, "GET", "/v1/items"),                                       # 400 malformed
                       await c.get("/v1/sync"),                                                 # 401
                       await call(c, "GET", "/v1/items", pending, 4),                           # 403 device_pending
                       await call(c, "GET", "/v1/nothing-here"),                                # 404
                       await c.get("/assets/none.js"),                                          # 404, a static route's
                       await call(c, "GET", "/v1/push"),                                        # 409 push_off
                       await call(c, "GET", "/v1/sync", query="after=999999&limit=1&audit_after=0&build=" + BUNDLE_ID),  # 410
                       await call(c, "POST", "/v1/push/test", body=b"x" * (64 * 1024 + 1)),     # 413
                       await call(c, "GET", "/v1/boom"),                                        # 500
                       await c.post("/pair")]                                                   # 401: no such call
            assert [r.status for r in answers] == [400, 401, 403, 404, 404, 409, 410, 413, 500, 401]
            ctx.addresses = AddressLimiter(per_minute=300, burst=0)
            answers.append(await c.get("/v1/sync"))                                             # 429
            assert answers[-1].status == 429
            for r in answers:
                assert carried(r) == EXPECTED and r.headers["Cache-Control"] == "no-store", r.status
                assert "Server" not in r.headers, r.status             # no refusal names Python's or aiohttp's version
    run(go())


def test_the_stream_carries_them_before_its_first_byte_unbuffered_and_never_stored(tmp_path):
    ctx, d = web(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/stream", query="after=0", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200 and carried(r) == EXPECTED and "Server" not in r.headers
            assert (r.headers["Content-Type"], r.headers["Cache-Control"], r.headers["X-Accel-Buffering"]) == (
                "text/event-stream", "no-store", "no")
            assert (await r.content.readline()).startswith(b"id: ")
    run(go())


def test_hsts_goes_only_with_an_https_origin_on_a_request_that_carried_a_forwarded_address(tmp_path):
    staging = "https://inbox-dev.hera.lan"
    prod = as_loopback(make_ctx(tmp_path / "prod"))        # behind hera's nginx alone, as production is
    further = as_loopback(make_ctx(tmp_path / "further"), forwarders=(FORWARDER,))   # a further proxy in front
    staged = as_loopback(make_ctx(tmp_path / "staged", "dev"), origin=staging,
                         origins=(staging, "http://127.0.0.1:7444"))
    direct = as_loopback(make_ctx(tmp_path / "direct", "dev"))
    async def got(ctx, headers):
        async with client_for(build_app(ctx)) as c:
            return (await c.get("/pair", headers=headers)).headers.get("Strict-Transport-Security")
    through = forwarded("192.168.1.50")
    assert run(got(prod, through)) == "max-age=31536000" and run(got(prod, {})) is None
    assert run(got(further, fronted("192.168.1.50"))) == "max-age=31536000" and run(got(further, {})) is None
    assert run(got(staged, through)) == "max-age=31536000"
    assert run(got(staged, {})) is None                    # the same gateway, reached on hera itself
    assert run(got(direct, through)) is None               # an http origin sends none


def test_the_cache_rules(tmp_path):                        # 6.1's P6
    ctx, _ = web(tmp_path)
    rules = [("/", "no-cache"), ("/pair", "no-cache"), ("/sw.js", "no-cache"), ("/build.json", "no-cache"),
             ("/manifest.webmanifest", "no-cache"), ("/icons/icon-192.png", "no-cache"),
             ("/assets/" + ASSET, "public, max-age=31536000, immutable"), ("/assets/none.js", "no-store"),
             ("/v1/sync", "no-store"), ("/nowhere", "no-store")]
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path, rule in rules:
                assert (await c.get(path)).headers["Cache-Control"] == rule, path
    run(go())


def test_the_addresses_mode_answers_as_it_did_with_none_of_them(tmp_path):
    ctx = make_ctx(tmp_path, listen="addresses")
    d = enrol_native(ctx)
    added = [*EXPECTED, "Strict-Transport-Security", "X-Accel-Buffering"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.get("/v1/sync", headers=forwarded("192.168.1.50"))
            assert not [name for name in [*added, "Cache-Control"] if name in r.headers]
            assert "aiohttp" in r.headers["Server"]                    # aiohttp's own, left as it is in this mode
            r = await signed(c, "GET", "/v1/stream", query="after=0", keyid=d + ".sig", scalar=1, created=NOW)
            assert not [name for name in added if name in r.headers] and r.headers["Cache-Control"] == "no-cache"
            assert "aiohttp" in r.headers["Server"]
    run(go())
