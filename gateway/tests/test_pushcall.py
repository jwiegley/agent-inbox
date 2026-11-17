import asyncio
import hashlib
import socket

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from agent_inbox.devfleet import fakepush
from agent_inbox.notify import pushcall, webpush
from agent_inbox.notify.pushcall import Endpoint, check_host, parse_endpoint, usable
from agent_inbox.tlsid import ensure_tls, server_context
from agent_inbox.vocab import GatewayError
from tests.helpers import CTX_NOW, a_vapid, make_ctx, run

FCM = "https://fcm.googleapis.com/fcm/send/abc:DEF_-123"
MALFORMED = [
    None, 7, b"https://fcm.googleapis.com/x", "", "fcm.googleapis.com/x", "//fcm.googleapis.com/x",
    "http://fcm.googleapis.com/x", "HTTPS://fcm.googleapis.com/x", "ftp://fcm.googleapis.com/x",
    "https://fcm.googleapis.com", "https://fcm.googleapis.com?x=1",                      # no path
    "https://user@fcm.googleapis.com/x", "https://user:pw@fcm.googleapis.com/x",         # a user
    "https://fcm.googleapis.com@evil.example/x", "https://evil.example\\@fcm.googleapis.com/x",
    "https://fcm.googleapis.com%2f@evil.example/x", "https://fcm.googleapis.com%40evil.example/x",
    "https://fcm.googleapis.com:443/x", "https://fcm.googleapis.com:8443/x",             # a port
    "https://fcm.googleapis.com:/x",
    "https://fcm.googleapis.com./x", "https://.fcm.googleapis.com/x",                    # dots
    "https://fcm..googleapis.com/x",
    "https://FCM.googleapis.com/x", "https://fcm.googleapis.COM/x",                      # capitals
    "https://f\u0441m.googleapis.com/x", "https://fcm.googleapis.com\u3002evil.example/x",   # outside ASCII
    "https://-fcm.googleapis.com/x", "https://fcm-.googleapis.com/x",
    "https://" + "a" * 64 + ".push.apple.com/x",
    "https://[::1]/x", "https://fcm.googleapis.com/x#frag", "https://fcm.googleapis.com/x y",
    "https://fcm.googleapis.com/x\n", "https://fcm.googleapis.com/x\x00", "https://fcm.googleapis.com/\u00e9",
    " https://fcm.googleapis.com/x", "https://fcm.googleapis.com/x ",
    "https://fcm.googleapis.com/" + "x" * 2022,                                          # 2,049 characters
    "http://127.0.0.1:7446/push/abc"]                                                    # the fake, in production
REFUSED = [
    "https://example.com/x", "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com.evil.example/x",
    "https://web.push.apple.com.evil.example/x", "https://evilpush.apple.com/x", "https://push.apple.com/x",
    "https://notify.windows.com/x", "https://xfcm.googleapis.com/x", "https://sub.fcm.googleapis.com/x",
    "https://updates.push.services.mozilla.com.example.org/x", "https://mozilla.com/x",
    "https://17.0.0.1/x", "https://127.0.0.1/x", "https://localhost/x", "https://xn--fcm-googleapis-com.example/x",
    "https://inbox.vulcan.lan/v1/ha/answer", "https://hera.lan/x"]
ALLOWED = [
    (FCM, "fcm.googleapis.com"),
    ("https://updates.push.services.mozilla.com/wpush/v2/gAAAAA", "updates.push.services.mozilla.com"),
    ("https://web.push.apple.com/QGuXB5bE9x", "web.push.apple.com"),
    ("https://db5p.notify.windows.com/w/?token=AwYAAAD%2f", "db5p.notify.windows.com"),
    ("https://fcm.googleapis.com/" + "x" * 2021, "fcm.googleapis.com")]                  # 2,048 characters


@pytest.mark.parametrize("text", MALFORMED)
def test_an_endpoint_out_of_form_is_malformed_and_never_reaches_the_host_rule(text):       # Review Focus 3
    for check in (parse_endpoint, usable):
        with pytest.raises(GatewayError) as refusal:
            check(text, "prod")
        assert refusal.value.code == "malformed"


@pytest.mark.parametrize("text", REFUSED)
def test_only_the_listed_hosts_pass(text):                                                 # Review Focus 3
    for env in ("prod", "dev"):
        endpoint = parse_endpoint(text, env)                # its form is an address's
        for refuse in (lambda: check_host(endpoint, env), lambda: usable(text, env)):
            with pytest.raises(GatewayError) as refusal:
                refuse()
            assert refusal.value.code == "push_host_refused"


@pytest.mark.parametrize("text, host", ALLOWED)
def test_a_push_services_address_is_taken_as_it_stands(text, host):
    for env in ("prod", "dev"):
        endpoint = usable(text, env)
        assert endpoint == Endpoint(url=text, host=host, audience="https://" + host,
                                    sha256=hashlib.sha256(text.encode()).hexdigest())
        assert text not in repr(endpoint) and text.rpartition("/")[2] not in repr(endpoint) and host in repr(endpoint)


def test_development_also_takes_the_fleets_fake_on_loopback_over_http():
    endpoint = usable("http://127.0.0.1:7446/push/abc", "dev")
    assert (endpoint.host, endpoint.audience) == ("127.0.0.1", "http://127.0.0.1:7446")
    for text in ("http://127.0.0.2:7446/push/abc", "http://localhost:7446/push/abc", "http://127.0.0.1/push/abc",
                 "http://127.0.0.1:70000/push/abc", "http://127.0.0.1:07446/push/abc", "http://127.0.0.1:7446",
                 "http://user@127.0.0.1:7446/push/abc", "http://192.168.1.20:7446/push/abc"):
        with pytest.raises(GatewayError) as refusal:
            usable(text, "dev")
        assert refusal.value.code == "malformed", text


def answering(status, headers=None, hits=None):
    """An app with two routes: `/push/x`, which answers `status` with `headers`, and `/moved`, where a redirect
    would lead; each request is noted in `hits` as its path and headers."""
    async def take(request):
        hits.append((request.path, dict(request.headers), await request.read()))
        return web.Response(status=status, headers=headers or {})
    app = web.Application()
    app.router.add_route("*", "/push/x", take)
    app.router.add_route("*", "/moved", take)
    return app


def test_the_headers_are_exactly_the_six():
    vapid = a_vapid()
    endpoint = usable(FCM, "prod")
    headers = pushcall.headers_for(vapid, endpoint, topic="0123456789abcdef", urgency="high", now=CTX_NOW)
    assert headers == {"TTL": "86400", "Topic": "0123456789abcdef", "Urgency": "high",
                       "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
                       "Authorization": vapid.authorization("https://fcm.googleapis.com", CTX_NOW)}
    assert pushcall.headers_for(vapid, endpoint, topic="t", urgency="low", now=CTX_NOW)["Urgency"] == "low"
    with pytest.raises(ValueError):
        pushcall.headers_for(vapid, endpoint, topic="t", urgency="normal", now=CTX_NOW)


def test_a_push_goes_to_the_fake_which_opens_it(tmp_path):
    cfg, vapid = make_ctx(tmp_path, "dev").cfg, a_vapid()
    async def go():
        async with TestServer(fakepush.app(cfg)) as served:
            sub = fakepush.new_subscription(cfg, port=served.port)
            endpoint = usable(sub["endpoint"], "dev")
            body = webpush.encrypt(b'{"v":1,"tag":"0123456789abcdef"}', webpush.unb64u(sub["p256dh"]),
                                   webpush.unb64u(sub["auth"]))
            headers = pushcall.headers_for(vapid, endpoint, topic="0123456789abcdef", urgency="low",
                                           now=fakepush.time.time())
            first = await pushcall.send(endpoint, body, headers)
            fakepush.answer_with(cfg, 429, 30)
            return first, await pushcall.send(endpoint, body, headers)
    first, second = run(go())
    assert first == pushcall.Answer(201) and first.accepted and not first.gone
    assert second == pushcall.Answer(429, None, 30.0) and not second.accepted
    assert [call["payload"] for call in fakepush.calls(cfg)] == [{"v": 1, "tag": "0123456789abcdef"}] * 2
    assert fakepush.calls(cfg)[0]["urgency"] == "low"


@pytest.mark.parametrize("status, headers, expected", [
    (201, {}, (201, 0.0, True, False)), (200, {}, (200, 0.0, False, False)), (404, {}, (404, 0.0, False, True)),
    (410, {}, (410, 0.0, False, True)), (400, {}, (400, 0.0, False, False)), (401, {}, (401, 0.0, False, False)),
    (403, {}, (403, 0.0, False, False)), (500, {}, (500, 0.0, False, False)),
    (503, {"Retry-After": "7"}, (503, 0.0, False, False)),
    (429, {"Retry-After": "120"}, (429, 120.0, False, False)),
    (429, {"Retry-After": "999999"}, (429, 86400.0, False, False)),
    (429, {"Retry-After": "Fri, 07 Nov 2026 23:00:00 GMT"}, (429, 0.0, False, False)),
    (429, {"Retry-After": "-5"}, (429, 0.0, False, False)), (429, {}, (429, 0.0, False, False))])
def test_every_status_is_an_answer_and_only_201_is_accepted(status, headers, expected):
    hits = []
    async def go():
        async with TestServer(answering(status, headers, hits)) as served:
            return await pushcall.send(usable(f"http://127.0.0.1:{served.port}/push/x", "dev"), b"sealed",
                                       {"TTL": "86400"})
    answer = run(go())
    assert (answer.status, answer.retry_after_s, answer.accepted, answer.gone) == expected and answer.cause is None
    assert [(path, body) for path, _, body in hits] == [("/push/x", b"sealed")] and hits[0][1]["TTL"] == "86400"


@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
def test_a_redirect_is_never_followed(status):                                             # Review Focus 3
    hits = []
    async def go():
        async with TestServer(answering(status, {"Location": "/moved"}, hits)) as served:
            return await pushcall.send(usable(f"http://127.0.0.1:{served.port}/push/x", "dev"), b"sealed", {})
    answer = run(go())
    assert (answer.status, answer.accepted, answer.gone) == (status, False, False)
    assert [path for path, _, _ in hits] == ["/push/x"]     # one request, and none to where it pointed


def test_no_answer_is_a_cause_and_never_an_error(monkeypatch):
    with socket.socket() as probe:                          # a port nothing listens on
        probe.bind(("127.0.0.1", 0))
        closed = probe.getsockname()[1]
    refused = run(pushcall.send(usable(f"http://127.0.0.1:{closed}/push/x", "dev"), b"x", {}))
    assert refused == pushcall.Answer(None, "connect")
    monkeypatch.setattr(pushcall, "SEND_TIMEOUT_S", 0.2)
    async def never(request):
        await asyncio.Event().wait()
    app = web.Application()
    app.router.add_post("/push/x", never)
    async def go():
        async with TestServer(app) as served:
            return await pushcall.send(usable(f"http://127.0.0.1:{served.port}/push/x", "dev"), b"x", {})
    assert run(go()) == pushcall.Answer(None, "timeout")


def closed_port():
    """A port of 127.0.0.1 that nothing listens on."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


async def raw_service(heads, response):
    """A server on a free port of 127.0.0.1 that speaks no HTTP of its own: it notes each request's head in `heads`,
    as the bytes that came, writes `response` and then nothing, and keeps the connection until the caller ends it."""
    async def serve(reader, writer):
        heads.append(await reader.readuntil(b"\r\n\r\n"))
        writer.write(response)
        await reader.read()                                 # until the caller closes
        writer.close()
    return await asyncio.start_server(serve, "127.0.0.1", 0)


AS_WRITTEN = ["push/x", "push/x?", "?", "a/../b/./c//d", "x?a=%2f&b=%41&c=++", "x%2Fy%zz", 'x"<>|^`{}\\[]',
              "x;p=1?a=b?c", "@evil.example/x", "/evil.example/x", ":80/x"]


def test_the_address_is_posted_as_written_and_the_responses_body_is_never_read(monkeypatch):
    for name in ("HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"):     # a proxy of the environment, which no
        monkeypatch.setenv(name, f"http://127.0.0.1:{closed_port()}")       # call may go through: nothing is there
    for name in ("NO_PROXY", "no_proxy"):
        monkeypatch.delenv(name, raising=False)
    heads = []
    async def go():
        # 201 and the head of a body of 1,000 bytes that never comes: a call that read it would end as a timeout
        server = await raw_service(heads, b"HTTP/1.1 201 Created\r\nContent-Length: 1000\r\n\r\n")
        async with server:
            origin = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}/"
            return [await pushcall.send(usable(origin + rest, "dev"), b"sealed", {"TTL": "86400"})
                    for rest in AS_WRITTEN]
    assert run(go()) == [pushcall.Answer(201)] * len(AS_WRITTEN)
    assert [head.split(b"\r\n")[0] for head in heads] == [b"POST /" + rest.encode() + b" HTTP/1.1"
                                                          for rest in AS_WRITTEN]
    assert all(b"\r\nTTL: 86400\r\n" in head for head in heads)


def test_a_response_that_is_no_http_is_no_answer():
    heads = []
    async def go():
        server = await raw_service(heads, b"not a response at all\r\n\r\n")
        async with server:
            return await pushcall.send(usable(f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}/push/x", "dev"),
                                       b"sealed", {})
    assert run(go()) == pushcall.Answer(None, "connect") and len(heads) == 1


def test_a_certificate_that_does_not_verify_is_tls_and_nothing_is_posted(tmp_path):
    hits = []
    async def go():
        server = TestServer(answering(201, None, hits), host="127.0.0.1")   # under an authority that nothing trusts
        await server.start_server(ssl=server_context(ensure_tls(tmp_path / "tls", ("127.0.0.1", "127.0.0.1"), CTX_NOW)))
        try:
            origin = f"https://127.0.0.1:{server.port}"     # no endpoint's form, so it is made here and not parsed
            return await pushcall.send(Endpoint(url=origin + "/push/x", host="127.0.0.1", audience=origin, sha256=""),
                                       b"sealed", {})
        finally:
            await server.close()
    assert run(go()) == pushcall.Answer(None, "tls") and hits == []


def test_the_fakes_poster_is_the_same_call_with_no_socket(tmp_path):
    ctx, vapid = make_ctx(tmp_path, "dev"), a_vapid()
    sub = fakepush.new_subscription(ctx.cfg)
    endpoint = usable(sub["endpoint"], "dev")
    body = webpush.encrypt(b'{"v":1}', webpush.unb64u(sub["p256dh"]), webpush.unb64u(sub["auth"]))
    post = fakepush.poster(ctx.cfg, ctx.clock)
    headers = pushcall.headers_for(vapid, endpoint, topic="0123456789abcdef", urgency="high", now=CTX_NOW)
    assert run(post(endpoint, body, headers)) == pushcall.Answer(201)
    fakepush.answer_with(ctx.cfg, 429, 45)
    assert run(post(endpoint, body, headers)) == pushcall.Answer(429, None, 45.0)
    fakepush.answer_with(ctx.cfg, 410)
    assert run(post(endpoint, body, headers)).gone
    assert [call["payload"] for call in fakepush.calls(ctx.cfg)] == [{"v": 1}] * 3


def test_the_poster_answers_404_for_what_is_not_the_fakes_route_and_records_none_of_it(tmp_path):
    ctx, vapid = make_ctx(tmp_path, "dev"), a_vapid()
    post = fakepush.poster(ctx.cfg, ctx.clock)
    for text in (FCM, "http://127.0.0.1:7446/push/a/b", "http://127.0.0.1:7446/pushed/abc", "http://127.0.0.1:7446/"):
        endpoint = usable(text, "dev")
        headers = pushcall.headers_for(vapid, endpoint, topic="0123456789abcdef", urgency="high", now=CTX_NOW)
        assert run(post(endpoint, b"sealed", headers)) == pushcall.Answer(404)
    assert fakepush.calls(ctx.cfg) == []                    # as the served fake records no call to another path
    unknown = usable("http://127.0.0.1:7446/push/unknown?x=1", "dev")       # its route, and no subscription of its
    assert run(post(unknown, b"sealed", {})) == pushcall.Answer(404)
    assert [(call["token"], call["problem"]) for call in fakepush.calls(ctx.cfg)] == [("unknown", "token")]
    with pytest.raises(fakepush.FleetError, match="--env dev"):
        fakepush.poster(make_ctx(tmp_path / "prod").cfg, ctx.clock)
