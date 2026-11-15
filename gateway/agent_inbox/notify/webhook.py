"""The webhook call (C7.6, "How the call travels"; CC-62): one POST of one body to Home Assistant's webhook, over one
of three transports, pinned `https`, verified `https`, or plain `http` to the LAN.

There is one code path and no HTTP client library, for two reasons. The pin is checked between the TLS handshake and
the request, so that the webhook's id, which is in the request's path, never reaches a server whose key is not the
pinned one. And no redirect can be followed, since nothing here reads a `Location`. One attempt's whole time is
capped, and any 2xx is accepted. Which address may be called over which transport is settled at the start
(`config.load_webhook`), not here.

This module logs nothing, and a `NotAccepted` says its cause alone: no address, no id and no part of a body.
"""
import asyncio
import hashlib
import hmac
import re
import ssl

from cryptography import x509
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from agent_inbox.config import HaConfig, Webhook

POST_TIMEOUT_S = 10.0  # C7.6: the cap on one attempt's whole time, from its connection to its closing

# A reply's first line, whole. The status is three ASCII digits, and the reason after it is read for nothing.
_STATUS_LINE = re.compile(rb"HTTP/\d\.\d (\d{3})(?: [^\r\n]*)?\r?\n")


class NotAccepted(Exception):
    """One attempt that the webhook did not accept. `cause` is why, and the exception's text is the cause alone:
    `timeout`, the cap passed first; `connect`, no connection was made, which is also what a server that hangs up
    in the middle of the handshake comes to, and a host name that cannot be encoded; `tls`, TLS refused the
    handshake, or the certificate did not verify; `pin`, the server's key is not the pinned one; `status`, the
    reply's status is not a 2xx; `reply`, no status line could be read.

    It is the one error a post raises (F1 of the notifier's whole-branch review, with its M11): whatever else an
    attempt raises, of whatever class, is taken where it arises and becomes the cause of the step it stopped, so
    that the sender counts the attempt, backs off, and says the outage (C7.9). A cancellation is no error and passes
    through."""

    def __init__(self, cause: str) -> None:
        super().__init__(cause)
        self.cause = cause


def spki_sha256(cert_der: bytes) -> str:
    """The SHA-256, in lowercase hex, of the DER SubjectPublicKeyInfo of the certificate `cert_der`, itself DER:
    what `ha_webhook_pin` holds, formed as the app's pin of hera's leaf is (CC-2). It is not the SHA-256 of the whole
    certificate."""
    public_key = x509.load_der_x509_certificate(cert_der).public_key()
    return hashlib.sha256(public_key.public_bytes(Encoding.DER, PublicFormat.SubjectPublicKeyInfo)).hexdigest()


async def post(hook: Webhook, ha: HaConfig, body: bytes, *, cafile: str | None = None) -> None:
    """Post `body`, compact JSON, to the webhook at `hook`, once: returns when the reply's status is any 2xx, and
    raises `NotAccepted` otherwise, and nothing else but a cancellation. The whole attempt takes at most
    `POST_TIMEOUT_S`.

    With `ha.webhook_pin`, the server's certificate is read once the handshake is done, and the request is written
    only when its SubjectPublicKeyInfo is the pin; nothing else of the certificate is checked. Over `https` without a
    pin, the certificate is verified for `hook.host` against the authorities of `ssl.create_default_context()`;
    `cafile` puts a test's own authority in their place, and production passes none. Over `http` there is no TLS.

    Once the exchange has ended, the connection is closed and its closing waited for, within the same cap; what
    closing comes to changes nothing of the result, so that a body Home Assistant took is never posted again for a
    slow goodbye. A call that the cap or a cancellation ends leaves no connection behind it."""
    cause: str | None = "timeout"  # what the attempt has come to: the cap can end it before it comes to anything else
    writer = None
    try:
        async with asyncio.timeout(POST_TIMEOUT_S):
            reader, writer = await _connect(hook, ha, cafile)
            cause = await _exchange(reader, writer, hook, ha, body)
            writer.close()
            await writer.wait_closed()
    except NotAccepted:  # no connection: `_connect` has said why
        raise
    except Exception:  # the cap's TimeoutError, or whatever closing the connection raised: the cause stands as it is
        pass
    finally:
        if writer is not None:
            writer.transport.abort()  # at once, where the cap or a cancellation came first; else it is closed already
    if cause is not None:
        raise NotAccepted(cause)


def _context(hook: Webhook, ha: HaConfig, cafile: str | None) -> ssl.SSLContext | None:
    """The TLS context of the call: none over `http`; with a pin, one that verifies nothing, since the pin is checked
    after the handshake and is all that is checked; else Python's default, which verifies the chain and the name."""
    if hook.scheme == "http":
        return None
    if ha.webhook_pin is None:
        context = ssl.create_default_context(cafile=cafile)
    else:
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    return context


async def _connect(hook: Webhook, ha: HaConfig,
                   cafile: str | None) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
    """The connection to the webhook's host, its TLS handshake done where there is one. The host is the handshake's
    `server_hostname`, which is asyncio's default. Whatever keeps the connection from being made is `NotAccepted`:
    `tls` for TLS's own refusal, and `connect` for anything else, an OSError or not. A host name with an empty label
    or one of more than 63 characters is of the second kind: Python's codec refuses it before any lookup with a
    UnicodeError, which is a ValueError and no OSError. The start refuses such an address (`config.parse_webhook`),
    and the call holds whatever the start let through."""
    try:
        return await asyncio.open_connection(hook.host, hook.port, ssl=_context(hook, ha, cafile))
    except ssl.SSLError:  # an OSError too, so it is caught first
        raise NotAccepted("tls") from None
    except Exception:  # never a cancellation, which is no Exception: the cap's passes through to `post`
        raise NotAccepted("connect") from None


async def _exchange(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, hook: Webhook, ha: HaConfig,
                    body: bytes) -> str | None:
    """Check the pin where there is one, write the request, and read the reply's first line: None when its status is
    a 2xx, else the cause for which the attempt is not accepted. With a pin that is not met, nothing is written.
    Whatever stops the request or the reading of the reply is `reply`, of whatever class it is."""
    if ha.webhook_pin is not None and not _pinned(writer, ha.webhook_pin):
        return "pin"
    try:
        head = (f"POST {hook.path} HTTP/1.1\r\nHost: {hook.host}:{hook.port}\r\nContent-Type: application/json\r\n"
                f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n")
        request = head.encode("ascii") + body  # an address of C7.6's form is ASCII, and holds no line break
        writer.write(request)
        await writer.drain()
        line = await reader.readline()
    except Exception:  # the connection lost, a first line longer than the reader takes, or anything else
        return "reply"
    status = _STATUS_LINE.fullmatch(line)
    if status is None:
        return "reply"
    return None if status[1].startswith(b"2") else "status"


def _pinned(writer: asyncio.StreamWriter, pin: str) -> bool:
    """Whether the server at the other end presented a certificate whose SubjectPublicKeyInfo has the SHA-256 `pin`.
    A connection without TLS has no such certificate, and one whose certificate or key cannot be read, for whatever
    reason, is not the pinned one."""
    try:
        tls = writer.get_extra_info("ssl_object")
        cert = tls.getpeercert(binary_form=True) if tls is not None else None
        return cert is not None and hmac.compare_digest(spki_sha256(cert), pin)
    except Exception:  # a ValueError or an UnsupportedAlgorithm of the parsing, or anything else
        return False
