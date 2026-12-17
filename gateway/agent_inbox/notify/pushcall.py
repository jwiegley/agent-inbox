"""Which addresses the gateway may call to send a web push, and the one call it makes to one (C7.10, "Hosts" and
"The call"; CC-88; the design of 2026-11-16, 10.2).

A subscription's endpoint is an address that a browser hands over, and the gateway calls it from hera. So an address
is held to one form and its host to a short list before it is kept, and again before every send: a push service sees
hera's address, the endpoint, the timing and the size of each call (the design's 6.3, last row), and nothing else is
ever called, neither a machine of the LAN nor a name that only looks like a push service's.

`parse_endpoint` holds a text to the form and `check_host` holds its host to the list; `usable` is both, in that
order, so that an address out of form is `malformed` and never reaches the host rule. The form is read by two
compiled patterns with `fullmatch` and by no URL library: a library that forgives a user before the host, a port, a
capital or a final dot is what a crafted address is written for.

`send` is the call: one POST of a message's body to an endpoint, with the headers that `headers_for` makes, and what
came of it as an `Answer`, a status or the cause of none. It follows no redirect, since a push service's 3xx would
name an address that no rule here has passed, and it is one attempt: whether another is made is the sender's.

A push service says why it refused a message in the body of its answer, and `reason_of` takes one word of that, a
code, by a fixed rule (CC-201): the little of an answer that is not 201 which `send` reads for it, at most
`BODY_MOST` bytes in at most `BODY_TIMEOUT_S`, is dropped once the word is taken.

The endpoint is a bearer address. Nothing here logs, a refusal holds its code alone, an `Endpoint` shows its host
and its SHA-256 and never the address, and an `Answer` holds nothing of the address, the token or the message, and
of the response's body its reason word alone.
"""
import asyncio
import hashlib
import json
import re
import ssl
from collections.abc import Mapping
from dataclasses import dataclass, field

import aiohttp
import yarl

from agent_inbox.notify.webpush import Vapid
from agent_inbox.vocab import GatewayError

ENDPOINT_MOST = 2048  # characters of an endpoint, the whole address
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com")  # Google's and Mozilla's, each exactly
PUSH_SUFFIXES = (".push.apple.com", ".notify.windows.com")  # Apple's and Microsoft's: a label, then one of these
SEND_TIMEOUT_S = 10.0  # the whole of one call, from the connection to the last that is read of the response
TTL_S = 86400  # `TTL`: a push service keeps a message that it cannot deliver for a day, and then drops it
RETRY_AFTER_MOST_S = 86400  # the most that a 429's `Retry-After` is taken for: a day
URGENCIES = ("high", "low")  # `Urgency`'s two values here, of RFC 8030's four
BODY_MOST = 2048  # bytes of the body of an answer that is not 201 which are read for its reason; a longer body gives none
BODY_TIMEOUT_S = 1.0  # the whole of that reading, inside the call's own cap: a body that is slower gives none
ERRNO_MOST = 9999  # the most that a body's `errno` may be

_HOST_MOST = 253  # characters of a host name
_PORT_MOST = 65535
# A host's label: 1 to 63 of lowercase letters, digits and hyphens, a letter or a digit first and last.
_LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
# What follows the host's slash, a path and a query: printable ASCII, 0x21 to 0x7e, without `#` (0x23).
_REST = r"[\x21\x22\x24-\x7e]*"
# A push service's address: `https://`, labels with a dot between each two, `/` and the rest. No user, no port, no
# capital, no final dot, no empty label, no bracket and nothing outside ASCII is in it.
_PUSH = re.compile(rf"(?P<origin>https://(?P<host>{_LABEL}(?:\.{_LABEL})*))/{_REST}")
# The development fleet's fake push service: `http://127.0.0.1:<port>/` and the rest, the port with no leading zero.
_FAKE = re.compile(rf"(?P<origin>http://(?P<host>127\.0\.0\.1):(?P<port>[1-9][0-9]{{0,4}}))/{_REST}")
_SECONDS = re.compile(r"[0-9]+")  # `Retry-After` as whole seconds: digits and nothing else, so no sign and no date
# A push service's reason word: 1 to 64 of ASCII letters, digits, `_`, `.` and `-`, so no space and no sentence.
_REASON = re.compile(r"[A-Za-z0-9_.-]{1,64}")


@dataclass(frozen=True)
class Endpoint:
    """A subscription's endpoint that is in its form (`parse_endpoint`). `url` is the address as the browser gave
    it, a bearer address, which `repr` leaves out; `host` is its host; `audience` is its scheme and authority, RFC
    8292's `aud`; `sha256` is the SHA-256 of the UTF-8 of `url` in lowercase hex. The host and the SHA-256 are what
    a log, the audit and health may say of it."""

    url: str = field(repr=False)
    host: str
    audience: str
    sha256: str


def _fake(text: str) -> re.Match[str] | None:
    """The match of `text` as the fleet's fake's address, `http://127.0.0.1:<port>/` and the rest with the port 1 to
    65535 and no leading zero, or None."""
    found = _FAKE.fullmatch(text)
    return found if found is not None and int(found["port"]) <= _PORT_MOST else None


def parse_endpoint(text: object, env: str) -> Endpoint:
    """The endpoint that `text` is, or `GatewayError("malformed")`: a str of at most 2,048 characters that is, whole,
    `https://`, a host of at most 253 characters, `/` and the rest. A host in capitals is out of form and is not
    folded, since a browser gives an endpoint in lower case. The development gateway (`env` is `dev`) also takes
    the form of the fleet's fake, on loopback over `http` with a port. The address is taken as it stands: nothing
    of it is decoded, folded or rewritten."""
    if not isinstance(text, str) or len(text) > ENDPOINT_MOST:
        raise GatewayError("malformed")
    found = _PUSH.fullmatch(text)
    if found is None and env == "dev":
        found = _fake(text)
    if found is None or len(found["host"]) > _HOST_MOST:
        raise GatewayError("malformed")
    return Endpoint(url=text, host=found["host"], audience=found["origin"],
                    sha256=hashlib.sha256(text.encode("utf-8")).hexdigest())


def check_host(endpoint: Endpoint, env: str) -> None:
    """`GatewayError("push_host_refused")` unless `endpoint`'s host is a push service's: one of `PUSH_HOSTS` exactly,
    or a host that ends in one of `PUSH_SUFFIXES`, whose first dot means that a label stands before it. The
    development gateway also passes an address in the form of the fleet's fake; an `https` address of 127.0.0.1 is
    not that form and is refused there as anywhere."""
    if endpoint.host in PUSH_HOSTS or endpoint.host.endswith(PUSH_SUFFIXES):
        return
    if env == "dev" and _fake(endpoint.url) is not None:
        return
    raise GatewayError("push_host_refused")


def usable(text: object, env: str) -> Endpoint:
    """The endpoint that `text` is when the gateway may call it: in its form (`parse_endpoint`), then of a listed host
    (`check_host`), so that the form's refusal comes first. It is asked when a subscription is taken and again
    before every send."""
    endpoint = parse_endpoint(text, env)
    check_host(endpoint, env)
    return endpoint


@dataclass(frozen=True)
class Answer:
    """What came of one call to a push service (`send`). `status` is the response's status, None where no response
    came; `cause` then says why, `timeout`, `connect` or `tls`, and is None beside a status; `retry_after_s` is the
    seconds that a 429 asked for (`answered`), and 0 for every other answer; `reason` is the push service's own
    word for an answer that is not 201, where its body gave one (`reason_of`), a code that changes nothing of what
    the answer is taken for, and None for every other."""

    status: int | None
    cause: str | None = None
    retry_after_s: float = 0.0
    reason: str | None = None

    @property
    def accepted(self) -> bool:
        """Whether the push service took the message: the status is 201, and no other status is an acceptance."""
        return self.status == 201

    @property
    def gone(self) -> bool:
        """Whether the subscription is no more: the status is 404 or 410."""
        return self.status in (404, 410)


def reason_of(body: bytes | None) -> str | None:
    """The reason word that `body`, the body of a push service's answer, gives, or None (CC-201). `body` is read
    only where it is at most `BODY_MOST` bytes and, whole, one JSON object in UTF-8, and of that object two members
    alone: `reason`, Apple's form, is the word where it is a string of 1 to 64 characters of `[A-Za-z0-9_.-]`, as
    `BadJwtToken` is; else `errno`, the form of Mozilla's autopush, where it is an integer from 0 to `ERRNO_MOST`
    and no boolean, as its decimal digits. Anything else gives None: no body, a longer one, one that is no JSON or
    is JSON of another kind, a `reason` with a space or of 65 characters beside no such `errno`. Nothing else of
    the body is returned or kept, so what comes of it is a code and never a sentence."""
    if body is None or len(body) > BODY_MOST:
        return None
    try:
        said = json.loads(body.decode("utf-8"))
    except (ValueError, RecursionError):  # no UTF-8, no JSON, or brackets nested deeper than the parser goes
        return None
    if not isinstance(said, dict):
        return None
    reason, errno = said.get("reason"), said.get("errno")
    if isinstance(reason, str) and _REASON.fullmatch(reason) is not None:
        return reason
    if isinstance(errno, int) and not isinstance(errno, bool) and 0 <= errno <= ERRNO_MOST:
        return str(errno)
    return None


def answered(status: int, headers: Mapping[str, str], body: bytes | None = None) -> Answer:
    """The `Answer` that a response of `status` with `headers` is, `body` being what was read of its body, or None
    where none was. A 429's `Retry-After` is kept where it is whole seconds, digits alone, and is
    `RETRY_AFTER_MOST_S` at most; an HTTP date, a sign, a fraction or anything else is not read and counts 0, as
    does the header on any other status. Its `reason` is the word that `body` gives (`reason_of`), for every status
    but 201: an acceptance has none, whatever its body says."""
    reason = None if status == 201 else reason_of(body)
    asked = headers.get("Retry-After") if status == 429 else None
    if asked is None or _SECONDS.fullmatch(asked) is None:
        return Answer(status, None, 0.0, reason)
    digits = asked.lstrip("0")  # a run too long to be under the cap is never made a number
    over = len(digits) > len(str(RETRY_AFTER_MOST_S))
    return Answer(status, None, float(RETRY_AFTER_MOST_S if over else min(int(digits or "0"), RETRY_AFTER_MOST_S)),
                  reason)


def headers_for(vapid: Vapid, endpoint: Endpoint, *, topic: str, urgency: str, now: float) -> dict[str, str]:
    """The six headers of a push to `endpoint` at `now`, and no other: `TTL`, 86400; `Topic`, `topic`, under which
    the service keeps one undelivered message; `Urgency`, `urgency`, which is `high` or `low`, any other a
    ValueError; `Content-Encoding`, `aes128gcm`, and `Content-Type`, `application/octet-stream`, the body being
    RFC 8291's; and `Authorization`, `vapid`'s token for the endpoint's audience (RFC 8292)."""
    if urgency not in URGENCIES:
        raise ValueError("an urgency is high or low")
    return {"TTL": str(TTL_S), "Topic": topic, "Urgency": urgency, "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream", "Authorization": vapid.authorization(endpoint.audience, now)}


def _target(endpoint: Endpoint) -> yarl.URL:
    """`endpoint`'s address as the HTTP client takes one, put together from the parts that `parse_endpoint` read and
    parsed by no library again: the scheme and the port of its audience, its host, and everything after the
    audience as a path that is already encoded. So the client connects to the host that the rule passed and writes
    the rest into the request as it stands, a query's `?` with nothing after it included, which a parsed address
    would lose."""
    scheme, _, authority = endpoint.audience.partition("://")
    port = authority.removeprefix(endpoint.host).removeprefix(":")
    return yarl.URL.build(scheme=scheme, host=endpoint.host, port=int(port) if port else None,
                          path=endpoint.url.removeprefix(endpoint.audience), encoded=True)


async def _body(stream: aiohttp.StreamReader) -> bytes | None:
    """What `stream`, a response's body, holds, where it ends within `BODY_MOST` bytes and `BODY_TIMEOUT_S`; None
    for a body that is longer, for one that has not ended when the time has passed, and for one whose reading
    fails, the call's own cap passing first among the failures. So at most `BODY_MOST` + 1 bytes are ever taken
    from it, and a body that never ends holds its caller for `BODY_TIMEOUT_S` and no longer. It raises nothing but
    a cancellation."""
    try:
        async with asyncio.timeout(BODY_TIMEOUT_S):
            held = b""
            while len(held) <= BODY_MOST:
                more = await stream.read(BODY_MOST + 1 - len(held))
                if not more:
                    return held
                held += more
    except Exception:  # the time passing, a connection that ends in mid-body, a body that is not as its headers said
        pass
    return None


async def send(endpoint: Endpoint, body: bytes, headers: Mapping[str, str]) -> Answer:
    """One POST of `body` with `headers` to `endpoint`'s address as it is written, byte for byte, and what came of
    it. A response is its status, whatever it is (`answered`): a 3xx as any other, and its `Location` is never
    followed. No response is its cause: `timeout`, where `SEND_TIMEOUT_S` passed before the response's headers, the
    whole call's cap; `tls`, a certificate that does not verify for the host or a failure of TLS; `connect`,
    anything else of the connection or the exchange. A 201's body is not read. The body of any other status is
    read for its reason word alone (`_body`, `reason_of`): at most `BODY_MOST` bytes, in at most `BODY_TIMEOUT_S`
    and never past the call's cap, and a body that cannot be read so changes nothing of the answer but that it has
    no reason. No proxy of the environment is used, and the session is the call's own, so no connection and no
    cookie outlives it. It raises nothing but a cancellation, and logs nothing."""
    try:
        timeout = aiohttp.ClientTimeout(total=SEND_TIMEOUT_S)
        async with aiohttp.ClientSession(timeout=timeout, trust_env=False) as session:
            async with session.post(_target(endpoint), data=body, headers=headers, allow_redirects=False) as response:
                said = None if response.status == 201 else await _body(response.content)
                return answered(response.status, response.headers, said)
    except TimeoutError:
        return Answer(None, "timeout")
    except (aiohttp.ClientSSLError, ssl.SSLError):
        return Answer(None, "tls")
    except Exception:  # no route, a refusal, a reset, a response that is no HTTP: there is no answer, whatever it was
        return Answer(None, "connect")
