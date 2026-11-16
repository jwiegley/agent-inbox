"""The client's address behind the two proxies (C0.7, CC-77; the web app's design, sections 4 and 5.6 row 6).

In `loopback` mode every request reaches the gateway from hera's own nginx, so its peer is 127.0.0.1 and says nothing
of who asked. The address is read from the `X-Forwarded-For` header instead, and from its end, because of how the two
proxies write it:

- Vulcan's nginx sets the header to its own peer's address (`X-Forwarded-For $remote_addr`), replacing whatever the
  client sent;
- hera's nginx appends its own peer's address to what it was handed (`$proxy_add_x_forwarded_for`), and hands on what
  stood before it as it stood.

So the last entry is always hera's nginx's word on who connected to it, and no client can write it. Where that is one
of `forwarders`, Vulcan as hera sees it, the entry before it is Vulcan's word on its own peer, which no client can
write either. Everything further from the end is the client's own text and is never read: a peer that reaches hera's
route without Vulcan and sends a list of its own is still the last entry, its own address.

What this cannot stop: a process on hera itself. It connects to the loopback listener as a loopback peer, as hera's
nginx does, and writes the header as it likes, so it is whatever client it says (the design's 5.6, "H2 after the
change"). The limits and the intake's source check that are by this address stop other machines, not hera's own
processes.
"""
import ipaddress
from collections.abc import Sequence

FORWARDED = "X-Forwarded-For"  # the header's name, as both proxies write it

_LOOPBACK = ipaddress.ip_network("127.0.0.0/8")


def _address(text: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    """`text` as the address it spells, IPv4 or IPv6, or None where it spells none."""
    try:
        return ipaddress.ip_address(text)
    except ValueError:
        return None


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
       chosen one's canonical text: `(text, True)`. An entry that is no address makes it `(peer, True)`."""
    near = _address(peer)
    if near is None or near not in _LOOPBACK or not lines:
        return peer, False
    entries = [entry.strip(" \t") for entry in ",".join(lines).split(",")]
    chosen = last = _address(entries[-1])
    if last is not None and str(last) in forwarders and len(entries) > 1:
        chosen = _address(entries[-2])
    return (peer, True) if chosen is None else (str(chosen), True)
