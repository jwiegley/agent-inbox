"""The client's address behind hera's nginx (C0.7, CC-77; the web app's design, sections 4 and 5.6 row 6), what the
limits count it by (`limit_key`), and whether a request names the loopback listener itself (`own_authority`).

In `loopback` mode every request reaches the gateway from hera's own nginx, so its peer is 127.0.0.1 and says nothing
of who asked. The address is read from the `X-Forwarded-For` header instead, and from its end, because hera's nginx
writes the end: it appends its own peer's address to what it was handed (`$proxy_add_x_forwarded_for`), or sets the
header to that address alone (`$remote_addr`), and either way the last entry is its word on who connected to it, which
no client can write. What stands before the last entry depends on the set-up, and gateway.toml's `forwarders` says
which it is:

- One proxy, hera's nginx alone, which is production (John's decision of 2026-11-18: a virtual host on hera, and no
  proxy on Vulcan). `forwarders` is empty, the last entry is the client, and nothing before it is read: where hera's
  nginx appends, whatever stands there is the client's own text.
- A further proxy in front of hera's nginx, on another machine. `forwarders` names that proxy's address as hera sees
  it. The proxy sets the header to its own peer's address (`X-Forwarded-For $remote_addr`), replacing whatever the
  client sent, and hera's nginx appends the proxy's. So where the last entry is one of `forwarders`, the entry before
  it is that proxy's word on its own peer, which no client can write either, and it is the client. Everything further
  from the end is the client's own text and is never read: a peer that reaches hera's nginx without the proxy and
  sends a list of its own is still the last entry, its own address.

What this cannot stop: a process on hera itself, in either set-up. It connects to the loopback listener as a loopback
peer, as hera's nginx does, and writes the header as it likes, so it is whatever client it says (the design's 5.6,
"H2 after the change"). Nor, where `forwarders` names one, a process on a forwarder's machine: it reaches hera's nginx
as that machine's proxy does, hera's nginx appends the forwarder's address to the list it sent, and the entry before
that, its own text, is read as the client. The limits and the intake's source check that are by this address stop
the machines other than hera and the forwarders, not a process on either. With one proxy the same holds of the
machine the address names: every process on a machine comes from that machine's address, so the intake's source
check, `ha_host`, is passed by any process on Home Assistant's machine, as it is in `addresses` mode.
"""
import ipaddress
import re
from collections.abc import Sequence

from agent_inbox.config import HTTP_PORT, LOOPBACK

FORWARDED = "X-Forwarded-For"  # the header's name, as hera's nginx and a proxy in front of it write it

V6_PREFIX = 64  # the bits of an IPv6 address that the limits count a client by (`limit_key`)
OWN_NAMES = (LOOPBACK, "localhost")  # the names a request may give the loopback listener by (`own_authority`)

_AUTHORITY_END = re.compile("[/?#]")  # what ends the authority of an absolute request target

_LOOPBACK = ipaddress.ip_network("127.0.0.0/8")


def _address(text: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    """`text` as the address it spells, IPv4 or IPv6, or None where it spells none. An IPv4-mapped IPv6 address,
    `::ffff:a.b.c.d` however it is spelt, is the IPv4 address it maps, as a proxy that listens on both families
    writes an IPv4 peer. A text with a zone, `fe80::1%en0`, spells none: a zone names an interface of the machine
    that wrote it, means nothing here, and may be any text at all."""
    if "%" in text:
        return None
    try:
        address = ipaddress.ip_address(text)
    except ValueError:
        return None
    return getattr(address, "ipv4_mapped", None) or address


def client_address(peer: str, lines: Sequence[str], forwarders: tuple[str, ...]) -> tuple[str, bool]:
    """The client's address for a request whose peer is `peer` and whose `X-Forwarded-For` header lines are `lines`,
    and whether the request carried a forwarded address. The rules, in order:

    1. a `peer` that is no address of 127.0.0.0/8 is the client, and the header is not read: `(peer, False)`;
    2. with no header line the peer is the client: `(peer, False)`;
    3. the lines are one list, joined in the order received and split at commas, each entry stripped of spaces and
       tabs;
    4. where the last entry is an address of `forwarders` and another entry stands before it, the client is that
       entry before it; else the client is the last entry;
    5. the entry chosen, and in rule 4 the last entry, are read as addresses, IPv4 or IPv6, and the client is the
       chosen one's canonical text: `(text, True)`. An IPv4-mapped IPv6 entry is read as the IPv4 address it maps,
       the last entry against `forwarders` too. An entry that is no address, one with a zone among them, makes it
       `(peer, True)`."""
    near = _address(peer)
    if near is None or near not in _LOOPBACK or not lines:
        return peer, False
    entries = [entry.strip(" \t") for entry in ",".join(lines).split(",")]
    chosen = last = _address(entries[-1])
    if last is not None and str(last) in forwarders and len(entries) > 1:
        chosen = _address(entries[-2])
    return (peer, True) if chosen is None else (str(chosen), True)


def limit_key(address: str) -> str:
    """What the limits before authentication count the client's `address` by (C0.7, C3.1): an IPv6 address's /64,
    as `2001:db8:1:2::/64`, since one machine holds every address of its /64 and would else take a full bucket for
    each; and any other text as it stands, an IPv4 address and a peer that is no address among them. The address
    itself stays whole wherever it is compared, as at the intake's source check."""
    found = _address(address)
    if not isinstance(found, ipaddress.IPv6Address):
        return address
    return str(ipaddress.ip_network((found, V6_PREFIX), strict=False))


def own_authority(hosts: Sequence[str], target: str, port: int) -> bool:
    """Whether a request names the loopback listener at `port` itself and nothing else (C0.7): by its `Host` header
    lines `hosts`, and by its request target `target` as sent. The listener's own authorities are `127.0.0.1:<port>`
    and `localhost:<port>`, and at port 80 the two bare names as well, each compared exactly once lower-cased; so
    another port, a trailing dot, `[::1]`, `0.0.0.0`, any other address and every name are none of them. The rule:

    1. there is exactly one `Host` line, and its value is one of those authorities;
    2. the target is in origin form, beginning with `/`; or it is an absolute `http://` target whose authority, the
       text up to the first `/`, `?` or `#`, is one of those authorities too. Any other target, another scheme's,
       `*` and a bare authority among them, names something else.

    hera's nginx sets `Host` to the loopback authority, and a browser, a test or the fleet's fake Home Assistant
    that opens the gateway directly sends it. A page served under a name that its own resolver points at 127.0.0.1
    cannot: its browser sends that name as `Host`, and no page may write the header."""
    names = {f"{name}:{port}" for name in OWN_NAMES} | (set(OWN_NAMES) if port == HTTP_PORT else set())
    if len(hosts) != 1 or not _one_of(hosts[0], names):
        return False
    if target.startswith("/"):
        return True
    scheme, found, rest = target.partition("://")
    return bool(found) and scheme.lower() == "http" and _one_of(_AUTHORITY_END.split(rest, maxsplit=1)[0], names)


def _one_of(text: str, names: set[str]) -> bool:
    """Whether `text`, lower-cased, is one of `names`: only ASCII text is, since a letter outside ASCII may fold to
    one inside it."""
    return text.isascii() and text.lower() in names
