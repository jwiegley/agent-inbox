"""Which addresses the gateway may call to send a web push (C7.10, "Hosts"; CC-88; the design of 2026-11-16, 10.2).

A subscription's endpoint is an address that a browser hands over, and the gateway calls it from hera. So an address
is held to one form and its host to a short list before it is kept, and again before every send: a push service sees
hera's address, the endpoint, the timing and the size of each call (the design's 6.3, last row), and nothing else is
ever called, neither a machine of the LAN nor a name that only looks like a push service's.

`parse_endpoint` holds a text to the form and `check_host` holds its host to the list; `usable` is both, in that
order, so that an address out of form is `malformed` and never reaches the host rule. The form is read by two
compiled patterns with `fullmatch` and by no URL library: a library that forgives a user before the host, a port, a
capital or a final dot is what a crafted address is written for.

The endpoint is a bearer address. Nothing here logs, a refusal holds its code alone, and an `Endpoint` shows its host
and its SHA-256 and never the address.
"""
import hashlib
import re
from dataclasses import dataclass, field

from agent_inbox.vocab import GatewayError

ENDPOINT_MOST = 2048  # characters of an endpoint, the whole address
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com")  # Google's and Mozilla's, each exactly
PUSH_SUFFIXES = (".push.apple.com", ".notify.windows.com")  # Apple's and Microsoft's: a label, then one of these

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
