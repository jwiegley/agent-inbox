"""The webhook call (C7.6, "How the call travels"; CC-62): one POST an attempt, pinned by the SubjectPublicKeyInfo
before the request is written, verified against Python's authorities, or plain to the LAN. Every call here goes to a
server of the test's own on 127.0.0.1, which records each byte it reads and answers what the test says."""
import asyncio
import hashlib
import socket
import ssl
import time
from contextlib import asynccontextmanager
from dataclasses import replace

import pytest
from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding

from agent_inbox.config import HaConfig, Webhook
from agent_inbox.notify import webhook
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.webhook import NotAccepted, post, spki_sha256
from agent_inbox.store import get_item
from agent_inbox.tlsid import ensure_tls, leaf_pin, server_context
from tests.helpers import ha_ctx, ha_due, ha_step, poll, run, until

HA = HaConfig("127.0.0.1", "0" * 64, "u", "", "7c1e2b9a40d3", None, False)


def hook(port, scheme):
    return Webhook(scheme, "127.0.0.1", port, "/api/webhook/" + "w" * 32)


def tls(tmp_path, addresses=("127.0.0.1", "127.0.0.1"), issued=None):
    """A CA and a leaf for 127.0.0.1, made by `tlsid` under `tmp_path`: the server's context, the CA's path and the
    leaf's DER. A test of what a pin leaves unchecked names other `addresses` or another time of issue."""
    paths = ensure_tls(tmp_path / "tls", addresses, time.time() if issued is None else issued)
    leaf = x509.load_pem_x509_certificate(paths.leaf.read_bytes())
    return server_context(paths), str(paths.ca), leaf.public_bytes(Encoding.DER)


class Recorder:
    """What one local server read. `received` has one entry for each connection that reached it (over TLS, each whose
    handshake ended), in the order they came: the bytes read from it so far. `ended` counts the connections that the
    caller closed without an answer."""

    def __init__(self, reply):
        self.reply = reply  # the bytes that answer a whole request; None, and the server reads and never answers
        self.received = []
        self.ended = 0
        self.port = None

    async def handle(self, reader, writer):
        index = len(self.received)
        self.received.append(b"")
        try:
            while chunk := await reader.read(65536):
                self.received[index] += chunk
                if self.reply is not None and _whole(self.received[index]):
                    writer.write(self.reply)
                    await writer.drain()
                    break
            else:
                self.ended += 1
        except OSError:  # the caller left while it was being answered
            pass
        finally:
            writer.close()
            try:
                await writer.wait_closed()
            except OSError:
                pass


def _whole(request):
    """Whether `request` is a whole one: its head, and the body that its Content-Length counts."""
    head, end, body = request.partition(b"\r\n\r\n")
    counted = [int(line.split(b":")[1]) for line in head.lower().split(b"\r\n") if line.startswith(b"content-length:")]
    return bool(end) and len(body) >= sum(counted)


def released_port():
    """A port of 127.0.0.1 that the system chose and this call has given back: closed, unless another process takes
    it before it is used."""
    with socket.socket() as held:
        held.bind(("127.0.0.1", 0))
        return held.getsockname()[1]


@asynccontextmanager
async def serving(reply, ssl=None):
    """A server on 127.0.0.1, at a port the system chose, that answers each whole request with `reply`."""
    recorder = Recorder(reply)
    server = await asyncio.start_server(recorder.handle, "127.0.0.1", 0, ssl=ssl)
    recorder.port = server.sockets[0].getsockname()[1]
    try:
        yield recorder
    finally:
        server.close()
        server.close_clients()  # a connection that the server never answered ends here
        await server.wait_closed()


def test_plain_http_posts_compact_json_once_and_takes_any_2xx(tmp_path):
    async def go():
        async with serving(reply=b"HTTP/1.1 204 No Content\r\n\r\n") as server:
            await post(hook(server.port, "http"), replace(HA, webhook_http=True), b'{"v":1}')
            head, _, sent = server.received[0].partition(b"\r\n\r\n")
            assert head.split(b"\r\n")[0] == b"POST /api/webhook/" + b"w" * 32 + b" HTTP/1.1"
            assert b"content-type: application/json" in head.lower() and b"content-length: 7" in head.lower()
            assert sent == b'{"v":1}' and len(server.received) == 1
    run(go())


def test_the_request_names_its_host_and_asks_for_the_connection_closed():
    async def go():
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n") as server:
            await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            lines = server.received[0].partition(b"\r\n\r\n")[0].split(b"\r\n")[1:]
            assert sorted(line.lower() for line in lines) == [
                b"connection: close", b"content-length: 2", b"content-type: application/json",
                b"host: 127.0.0.1:%d" % server.port]
    run(go())


@pytest.mark.parametrize("reply, cause", [(b"HTTP/1.1 500 Oops\r\n\r\n", "status"), (b"HTTP/1.1 404 Not Found\r\n\r\n", "status"),
                                          (b"HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:1/\r\n\r\n", "status"),
                                          (b"garbage\r\n\r\n", "reply")])
def test_anything_but_a_2xx_is_not_accepted_and_no_redirect_is_followed(reply, cause):
    async def go():
        async with serving(reply=reply) as server:
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert refused.value.cause == cause and len(server.received) == 1
    run(go())


@pytest.mark.parametrize("reply", [
    b"", b"HTTP/1.1 2000 OK\r\n\r\n", b"HTTP/1.1 20 OK\r\n\r\n", b"HTTP/1.1 2xx OK\r\n\r\n", b"HTTP/1.1\r\n\r\n",
    b"HTTP/1.1 200", b"ICY 200 OK\r\n\r\n", b"200 OK\r\n\r\n",
    "HTTP/1.1 \u0662\u0660\u0660 OK\r\n\r\n".encode(),  # Arabic-Indic digits: 200 to `int` and a text pattern's `\d`
    b"x" * 70000 + b"\r\n\r\n"])  # a first line longer than a stream reader takes
def test_a_reply_that_is_no_whole_status_line_is_not_accepted(reply):
    async def go():
        async with serving(reply=reply) as server:
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert refused.value.cause == "reply" and str(refused.value) == "reply"
    run(go())


@pytest.mark.parametrize("reply", [
    b"HTTP/1.1 200 OK\r\n\r\n", b"HTTP/1.0 201 Created\r\n\r\n", b"HTTP/1.1 299 \r\n\r\n", b"HTTP/1.1 200\r\n\r\n",
    b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}"])
def test_every_2xx_is_accepted_whatever_follows_its_status_line(reply):
    async def go():
        async with serving(reply=reply) as server:
            await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert len(server.received) == 1
    run(go())


def test_a_pinned_call_checks_the_spki_and_nothing_else(tmp_path):
    async def go():
        ctx, ca, der = tls(tmp_path)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
            await post(hook(server.port, "https"), replace(HA, webhook_pin=spki_sha256(der)), b"{}")   # no CA given
            assert len(server.received) == 1
    run(go())


def test_a_pin_that_differs_sends_nothing_of_the_request(tmp_path):
    async def go():
        ctx, ca, der = tls(tmp_path)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "https"), replace(HA, webhook_pin="ab" * 32), b'{"secret":"body"}')
            assert refused.value.cause == "pin" and b"".join(server.received) == b""     # the id never left
            assert "w" * 16 not in str(refused.value)
            other = hashlib.sha256(der).hexdigest()                                       # a pin of the whole certificate
            with pytest.raises(NotAccepted):
                await post(hook(server.port, "https"), replace(HA, webhook_pin=other), b"{}")
    run(go())


def test_the_pin_is_formed_as_the_apps_pin_of_hera_is(tmp_path):
    ctx, ca, der = tls(tmp_path)
    assert spki_sha256(der) == leaf_pin(ensure_tls(tmp_path / "tls", ("127.0.0.1", "127.0.0.1"), time.time()))  # CC-2
    assert spki_sha256(der) != hashlib.sha256(der).hexdigest()


@pytest.mark.parametrize("error", [ValueError("error parsing asn1 value"), RuntimeError("boom")])
def test_a_certificate_whose_key_cannot_be_read_is_not_the_pinned_one(tmp_path, monkeypatch, error):
    async def go():
        ctx, ca, der = tls(tmp_path)
        pin = spki_sha256(der)

        def unreadable(cert_der):
            raise error

        monkeypatch.setattr(webhook, "spki_sha256", unreadable)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "https"), replace(HA, webhook_pin=pin), b"{}")
            assert refused.value.cause == "pin" and b"".join(server.received) == b""
    run(go())


def test_a_pin_is_never_met_without_tls_though_the_start_refuses_one_over_http(tmp_path):
    async def go():
        ctx, ca, der = tls(tmp_path)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n") as server:
            ha = replace(HA, webhook_pin=spki_sha256(der), webhook_http=True)
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "http"), ha, b"{}")
            assert refused.value.cause == "pin"
            await until(lambda: server.ended == 1, timeout=60)                           # the connection, read whole
            assert server.received == [b""]
    run(go())


def test_an_unpinned_https_call_verifies_the_certificate(tmp_path):
    async def go():
        ctx, ca, der = tls(tmp_path)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
            await post(hook(server.port, "https"), HA, b"{}", cafile=ca)
            with pytest.raises(NotAccepted) as refused:                                   # Python's own authorities
                await post(hook(server.port, "https"), HA, b"{}")
            assert refused.value.cause == "tls" and len(server.received) == 1
    run(go())


def test_a_pin_checks_no_name_and_no_date_where_the_verified_call_checks_both(tmp_path):
    async def go():
        for n, made in enumerate(({"addresses": ("10.6.0.1", "10.6.0.2")}, {"issued": time.time() - 11 * 365 * 86400})):
            (tmp_path / str(n)).mkdir()
            ctx, ca, der = tls(tmp_path / str(n), **made)      # a leaf for other hosts, then one that ended a year ago
            async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
                with pytest.raises(NotAccepted) as refused:
                    await post(hook(server.port, "https"), HA, b"{}", cafile=ca)
                assert refused.value.cause == "tls" and server.received == []
                await post(hook(server.port, "https"), replace(HA, webhook_pin=spki_sha256(der)), b"{}")
                assert len(server.received) == 1
    run(go())


@pytest.mark.parametrize("pinned", [True, False])
def test_tls_1_2_is_the_floor(tmp_path, pinned):
    async def go():
        ctx, ca, der = tls(tmp_path)
        ha = replace(HA, webhook_pin=spki_sha256(der)) if pinned else HA
        ctx.minimum_version = ctx.maximum_version = ssl.TLSVersion.TLSv1_2    # a server that speaks 1.2 and no other
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n", ssl=ctx) as server:
            await post(hook(server.port, "https"), ha, b"{}", cafile=ca)
            assert len(server.received) == 1
        # Nothing older is offered. OpenSSL as built refuses TLS 1.1 by itself, so the context is read for its floor.
        assert webhook._context(hook(443, "https"), ha, ca).minimum_version == ssl.TLSVersion.TLSv1_2
    run(go())


def test_a_server_that_never_answers_ends_at_the_cap_and_a_closed_port_at_once(monkeypatch):
    async def go():
        monkeypatch.setattr(webhook, "POST_TIMEOUT_S", 0.05)
        async with serving(reply=None) as server:                                         # reads, never replies
            with pytest.raises(NotAccepted) as late:
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert late.value.cause == "timeout"
        monkeypatch.setattr(webhook, "POST_TIMEOUT_S", 10.0)       # the refused connect is not raced against 50 ms
        # A port is closed only once it is given back, and another process on hera may then take it before the post:
        # the case is tried on up to three ports, each given back just before its post, so that one port taken in
        # between is no failure. A port held by a socket that does not listen would not do: hera's macOS answers a
        # connection to one with nothing, and the post would wait out its cap.
        causes = []
        while len(causes) < 3 and "connect" not in causes:
            with pytest.raises(NotAccepted) as closed:
                await post(hook(released_port(), "http"), replace(HA, webhook_http=True), b"{}")
            causes.append(closed.value.cause)
        assert causes[-1] == "connect"
    run(go())


@pytest.mark.parametrize("scheme", ["https", "http"])
@pytest.mark.parametrize("host", ["h..h", "a" * 64 + ".lan"], ids=["an empty label", "a label of 64 characters"])
def test_a_host_name_that_cannot_be_encoded_is_no_connection(scheme, host):
    # F1 of the whole-branch review: the name is refused by Python's own codec before anything is looked up, so
    # nothing leaves hera; it is a ValueError and no OSError, and was once no NotAccepted. The start refuses such an
    # address (`config.parse_webhook`); the call holds all the same, for a Webhook made any other way.
    async def go():
        ha = replace(HA, webhook_http=scheme == "http")
        for pin in (None, "ab" * 32):
            with pytest.raises(NotAccepted) as refused:
                await post(Webhook(scheme, host, 8123, "/api/webhook/" + "w" * 32), replace(ha, webhook_pin=pin), b"{}")
            assert refused.value.cause == "connect" and str(refused.value) == "connect"
            assert refused.value.__cause__ is None and refused.value.__suppress_context__      # no name in a traceback
    run(go())


def test_an_address_whose_host_cannot_be_encoded_is_counted_backed_off_and_said_by_ha_down(tmp_path):
    # F1's outage, end to end: the notifier's own sender over the real `post`, to a host that the codec refuses. Once
    # every step raised a UnicodeError past the sender: no attempt was counted, `ha-down` never opened and health
    # read `ok`. Nothing leaves hera: the name is refused before any lookup.
    ctx, _ = ha_ctx(tmp_path)
    ctx.notifier = Notifier(ctx, Webhook("https", "ha..home.lan", 443, "/api/webhook/" + "w" * 32))
    item = poll(ctx)
    ha_due(ctx)
    (row,) = ctx.notifier.sender.queued()
    assert (row["tag"], row["attempts"], row["first_failed_at"]) == (item["tag"], 1, ctx.clock.now())
    assert row["next_at"] == ctx.clock.now() + 5 and ctx.notifier.health(ctx.clock.now())["state"] == "ok"
    ha_step(ctx, 10)
    assert ctx.notifier.sender.queued()[0]["attempts"] == 2 and get_item(ctx.db, "pipe:ha-down:1") is None
    for _ in range(12):
        ha_step(ctx, 10)                                    # 130 s of posts in all, none accepted
    assert ctx.notifier.health(ctx.clock.now())["state"] == "down"
    assert get_item(ctx.db, "pipe:ha-down:1")["state"] == "open"


@pytest.mark.parametrize("error", [RuntimeError("boom"), ValueError("boom"), LookupError("boom")])
def test_whatever_the_connection_raises_the_attempt_is_not_accepted(monkeypatch, error):
    # The ruling on F1 with M11: any failure of a post, whatever it raises, is a post not accepted, so that the
    # sender counts it, backs off and says the outage. A cancellation alone passes through (the test after the next).
    async def no_connection(*args, **kwargs):
        raise error

    async def go():
        monkeypatch.setattr(asyncio, "open_connection", no_connection)
        with pytest.raises(NotAccepted) as refused:
            await post(hook(8123, "http"), replace(HA, webhook_http=True), b"{}")
        assert refused.value.cause == "connect" and "boom" not in str(refused.value)
    run(go())


def test_whatever_the_exchange_raises_the_attempt_is_not_accepted(monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("boom")

    async def go():
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n") as server:
            monkeypatch.setattr(asyncio.StreamWriter, "write", broken)   # the request cannot be written: no reply
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert refused.value.cause == "reply" and "boom" not in str(refused.value)
    run(go())


def test_the_cap_is_ten_seconds_for_the_whole_attempt_and_a_refusal_says_its_cause_alone():
    assert webhook.POST_TIMEOUT_S == 10.0
    refusal = NotAccepted("status")
    assert refusal.cause == "status" and str(refusal) == "status" and refusal.args == ("status",)


@pytest.mark.parametrize("error", [ConnectionResetError, TimeoutError])     # the connection's own, and the cap's
def test_what_closing_the_connection_comes_to_changes_nothing_of_the_result(monkeypatch, error):
    async def lost(writer):
        raise error

    async def go():
        monkeypatch.setattr(asyncio.StreamWriter, "wait_closed", lost)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n") as server:
            await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")   # taken, so never again
        async with serving(reply=b"HTTP/1.1 500 Oops\r\n\r\n") as server:
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert refused.value.cause == "status"
    run(go())


def test_an_error_of_no_known_kind_at_the_closing_changes_nothing_either(monkeypatch):
    opened = asyncio.open_connection

    async def lost():
        raise RuntimeError("boom")

    async def connection(*args, **kwargs):
        reader, writer = await opened(*args, **kwargs)
        writer.wait_closed = lost           # the caller's writer alone: the test's server closes its own as it does
        return reader, writer

    async def go():
        monkeypatch.setattr(asyncio, "open_connection", connection)
        async with serving(reply=b"HTTP/1.1 200 OK\r\n\r\n") as server:
            await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")   # taken, so never again
            assert len(server.received) == 1
        async with serving(reply=b"HTTP/1.1 500 Oops\r\n\r\n") as server:
            with pytest.raises(NotAccepted) as refused:
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            assert refused.value.cause == "status"
    run(go())


def test_a_call_that_is_cancelled_is_no_refusal_and_like_one_out_of_time_closes_its_connection(monkeypatch):
    async def go():
        async with serving(reply=None) as server:
            call = asyncio.ensure_future(post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}"))
            await until(lambda: server.received and server.received[0].endswith(b"\r\n\r\n{}"), timeout=60)
            call.cancel()
            with pytest.raises(asyncio.CancelledError):
                await call
            await until(lambda: server.ended == 1, timeout=60)
            monkeypatch.setattr(webhook, "POST_TIMEOUT_S", 0.05)
            with pytest.raises(NotAccepted):
                await post(hook(server.port, "http"), replace(HA, webhook_http=True), b"{}")
            await until(lambda: server.ended == 2, timeout=60)
    run(go())
