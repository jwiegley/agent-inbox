"""The HTTP app (design §12.5, §12.7 checks 0 to 2; C3.1, C4): its listeners, its three middlewares and its calls.
The listeners are gateway.toml's `listen` (C0.1, CC-76): in `addresses` mode two, each over TLS, on hera's address on
the LAN and on WireGuard; in `loopback` mode one, plain HTTP on 127.0.0.1, behind hera's own nginx (C0.7).

Every request passes three middlewares, outermost first, and the first refusal ends it:
- errors: a refusal (`GatewayError`) becomes C0.6's body; a request that no route takes is `not_found`; any other
  exception is logged by its class name alone and answered 500 `internal`, so nothing of the fault reaches the client
  or the log; and a write that ends in any of these with no record of its refusal in the audit leaves one line of
  ids and codes, `api.write_refused` (`_note_refused`): the only trace of a write that was refused at the door;
- caps, before authentication (§12.7 checks 0 and H0, C3.1): first of all, in `loopback` mode, a request whose `Host` or
  whose absolute target names anything but the listener's own authority, `not_found` whatever it asks for, before
  anything of it is sized, counted or read (`_own_host`; C0.7, CC-76); the request line and headers at most 8 KiB, the
  body at most 64 KiB, 4 KiB for a pairing (`too_large`); the requests of each source address, at most
  PRE_AUTH_IN_FLIGHT of them with a body still being read (`rate_limited`), the source address being the peer's in
  `addresses` mode and in `loopback` mode the client's, read from the end of the forwarded header (`proxy`; C0.7,
  CC-77); `/v1/ha/*`, Home Assistant's calls, `not_found` before the body is read while gateway.toml holds no
  configuration for the notifier, in `addresses` mode through any listener but the LAN's, and in `loopback` mode, whose
  one listener serves them, to a call that a page in a browser on hera could have made: one that carries a
  `Sec-Fetch-Site` header, in production and in development alike, or in production one that carries no
  `X-Forwarded-For` (`_ha_served`; CC-1, CC-82; C7.3, C7.6); and the body read within PRE_AUTH_READ_S, or the connection
  closed with no answer, as aiohttp closes one whose head has not come whole within as long of its opening or of its
  last response (M38 of the whole-branch review, ruled by the coordinator). While there is such a configuration, a cap's
  own refusal of `/v1/ha/answer` carries `"notified": false` beside its error, as every refusal of the intake does
  (C7.3);
- authentication, in C4.3's order (checks 1 and 2): the signature headers' grammar, `created`, the key and the state
  of its device, the key's type for the call (CC-26), the body's digest, the signature, and last the nonce, so that
  only a verified request takes a place in the nonce cache; and in `loopback` mode, once the nonce is fresh, the
  limit for each device (`limits.DeviceRequests`; C3.1, CC-77), 600 signed requests a minute with bursts of 120
  whatever address each came by, one beyond `rate_limited`: a request refused before its nonce spends none of them,
  and a pairing's `pair:` key, which is no device's, is not counted. A call of `/v1/ha/*` that the caps let through
  carries no signature and passes unsigned: Home Assistant holds no key of the app's, and its calls are
  authenticated by their handler, by the secret's hash and the client's address (`api.ha`, H1 and H2). A GET that one
  of the static routes took passes unsigned too (`_static_call`; C0.7, CC-78): the thirteen that serve the web
  client's bundle in `loopback` mode (`api.static`), each by its route's canonical path, so that a browser can load
  the page that holds its key before it can sign anything. The caps count such a request by its client's address as
  they do any other.

A handler then finds the key id that signed (`KEYID`), its device as C6.5 shows it (`DEVICE`, None for a pairing's
`pair:` key) and the three signature headers whole (`SIG_HEADERS`), and parses the body with `json_body`. Requests
keep these under `web.RequestKey`s, since aiohttp warns of a plain string key. A handler that writes passes
`request_sig(request)` to the call that records the write, so that its audit record keeps the request's signature
(design §12.9), and records a refusal of its own through `_refusal_recorded`, which every group of calls shares. A
handler of `/v1/ha/*` finds none of the three keys, only the body (`BODY`).

In `loopback` mode every response then takes the page's headers as it is prepared (`_headers`; C0.7, CC-78): the five
security headers, `Strict-Transport-Security` under an `https` origin, the cache rules, and no `Server` header. They
are set by a hook of `on_response_prepare` and by no middleware, since the stream prepares its own response before
any middleware sees it. In `addresses` mode no header is added.
"""
import asyncio
import collections
import errno
import json
import math
import re
import socket
import sqlite3
import ssl
from collections.abc import Awaitable, Callable, Iterator
from contextlib import closing, contextmanager
from functools import partial
from typing import TypeVar

from aiohttp import web

from agent_inbox import ids, pairing
from agent_inbox.api import static
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.config import LOOPBACK, Config
from agent_inbox.context import Context
from agent_inbox.fleet import FleetCollector
from agent_inbox.logrule import log_event
from agent_inbox.proxy import FORWARDED, client_address, limit_key, own_authority
from agent_inbox.sigs import (ParsedSig, check_created, check_digest, nonce_fresh, parse_sig_headers, signature_base,
                              verify_raw)
from agent_inbox.store import open_ro
from agent_inbox.vocab import GatewayError, error_body

Handler = Callable[[web.Request], Awaitable[web.StreamResponse]]
T = TypeVar("T")

HEADERS_MAX = 8 * 1024  # the request line and the headers (C3.1)
BODY_MAX = 64 * 1024  # a body from the app (C3.1)
PAIR_BODY_MAX = 4 * 1024  # a pairing's body (C3.1)
# Before authentication, a request's head comes whole within PRE_AUTH_READ_S of its connection's opening or of its last
# response (aiohttp's keep-alive timer, its one bound on a head, which also closes a connection idle that long), and its
# body within as long of its head; a source address has at most PRE_AUTH_IN_FLIGHT requests whose bodies are being read.
PRE_AUTH_READ_S = 10.0
PRE_AUTH_IN_FLIGHT = 4
# At a stop, how long the runner waits for a request still at work, and then again for it to end once cancelled
# (aiohttp's own is a minute), so that a stop fits the LaunchAgent's ExitTimeOut (Task 38's ruling, in 40c).
SHUTDOWN_TIMEOUT_S = 5.0

# CC-26: the key each call takes, by its method and its route's canonical path. `pair` is `POST /v1/pair`'s: the new
# sig key under a `pair:` key id, or for a rekey the device's own sig key (C4.4, C6.4). Every other call takes `sig`.
ROUTE_KEYS: dict[tuple[str, str], str] = {
    ("POST", "/v1/pair"): "pair",
    ("POST", "/v1/devices/{device_id}/approve"): "roster",
    ("POST", "/v1/devices/{device_id}/revoke"): "roster",
    ("POST", "/v1/breaker/reset"): "roster",
}
# C4.4: the one call a pending device may sign, which answers it `device_pending` until it is active (C6.3). Any other
# call from a pending device is refused at its key, before its signature is checked.
PENDING_CALL = ("GET", "/v1/sync")

CTX = web.AppKey("ctx", Context)
IN_FLIGHT: web.AppKey[collections.Counter] = web.AppKey("in_flight")  # by source address, the bodies being read
# The refused writes of the last while, by their kind: when its line was written, and how many came since with none
REFUSED: web.AppKey[dict] = web.AppKey("refused")
REFUSED_LOG_EVERY_S = 60.0  # one line a kind in this long: a client that loops on a refusal writes one a minute
REFUSED_KINDS_MOST = 1024  # the kinds kept at once; past it those older than that are dropped, and then all of them
_WRITES = ("POST", "PUT", "DELETE", "PATCH")
_NAMED = (("item", "item_id"), ("chat", "chat_id"), ("hold", "hold_id"))  # what a call's path names, by the line's word
_DEVICE_KEY = re.compile(rf"({ids.DEVICE_ID.pattern})\.(?:sig|roster)")
CLIENT = web.RequestKey("client", str)  # the client's address, as the caps read it (`client_of`)
BODY = web.RequestKey("body", bytes)  # the body's bytes, read whole by the caps
KEYID = web.RequestKey("keyid", str)
DEVICE: web.RequestKey[dict | None] = web.RequestKey("device")
SIG_HEADERS = web.RequestKey("sig_headers", dict)  # the three headers whole, for the audit (design §12.9)
NOTED = web.RequestKey("noted", bool)  # a refusal that has its trace already: the audit's record, or `pair.refused`
_SIG_HEADERS = (("content_digest", "Content-Digest"), ("signature_input", "Signature-Input"),
                ("signature", "Signature"))

# The headers of the web mode (C0.7, CC-78; the web app's design, 6.1): the page's policy, which every response of
# `loopback` mode carries, and what a browser is told to hold the origin to TLS by. A font is the page's own file
# and no other's (`font-src 'self'`, since 2026-12-02): the bundle carries its one face, and nothing is fetched
# from a font service.
CSP = "; ".join((
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "font-src 'self'",
    "connect-src 'self'", "manifest-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'",
    "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types inbox"))
SECURITY_HEADERS: dict[str, str] = {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
}
HSTS = "max-age=31536000"
# The header a browser sets on every request it makes, which no page can change or take off: an intake call that
# carries it is no call of Home Assistant's (`_ha_served`; C7.3, CC-82), and a request that carries it and no forwarded
# address says nothing of hera's nginx, unless its `Origin` is the configured one (`_client`; C0.7).
FETCH_SITE = "Sec-Fetch-Site"

# C0.2 and C0.3: non-ASCII characters written as they are, and no NaN or Infinity.
_dumps = partial(json.dumps, ensure_ascii=False, allow_nan=False)


def build_app(ctx: Context) -> web.Application:
    """The gateway's app over `ctx`: the three middlewares and every group of calls (C3). A context that has no
    fleet collector is given one, since the fleet's calls serve its snapshot (C3.7); one that has keeps its own.

    In `loopback` mode (C0.7, CC-78) the app serves the web client's bundle too, by the thirteen static routes
    (`api.static.routes`): a context that has no bundle is given the one under gateway.toml's `web_root`
    (`api.static.load_bundle`), which in production is read here, once and whole, and stops the start with a
    `static.BundleError` where it is not whole; one that has a bundle keeps its own. Every response then takes the
    page's headers as it is prepared (`_headers`). In `addresses` mode no static route is registered, no bundle is
    read and no header is added."""
    # Each group of calls imports this module's helpers, so it comes in here.
    from agent_inbox.api import builds, chats, ha, push, reads, roster, router, writes
    from agent_inbox.api import settings as settings_api
    from agent_inbox.api import fleet as fleet_api
    if ctx.fleet is None:
        ctx.fleet = FleetCollector(ctx)
    app = web.Application(middlewares=[_errors(ctx), _caps(ctx), _authenticate(ctx)],
                          handler_args={"keepalive_timeout": PRE_AUTH_READ_S})
    app[CTX] = ctx
    app[IN_FLIGHT] = collections.Counter()
    app[REFUSED] = {}
    app.add_routes(roster.routes(ctx))
    app.add_routes(router.routes(ctx))
    app.add_routes(builds.routes(ctx))
    app.add_routes(reads.routes(ctx))
    app.add_routes(fleet_api.routes(ctx))
    app.add_routes(writes.routes(ctx))
    app.add_routes(chats.routes(ctx))
    app.add_routes(ha.routes(ctx))
    app.add_routes(push.routes(ctx))
    app.add_routes(settings_api.routes(ctx))
    if ctx.cfg.listen == "loopback":
        if ctx.bundle is None:
            ctx.bundle = static.load_bundle(ctx.cfg)
        app.add_routes(static.routes(ctx, ctx.bundle))
        app.on_response_prepare.append(_headers(ctx))
    return app


def _listeners_of(cfg: Config) -> dict[str, str]:
    """hera's listeners, by name, each with its address. In `addresses` mode `lan` then `wg`: one address named for
    both, as the development gateway's 127.0.0.1 is, is the `lan` listener alone, bound once (the coordinator's ruling
    on Task 39, in 40d). In `loopback` mode (C0.1, CC-76) the one listener `loopback`, on 127.0.0.1."""
    if cfg.listen == "loopback":
        return {"loopback": LOOPBACK}
    named: dict[str, str] = {}
    for name, address in (("lan", cfg.lan), ("wg", cfg.wg)):
        if address not in named.values():
            named[name] = address
    return named


def _error_code(error: OSError) -> str:
    """An OSError as the log names it: its errno's name, as `eaddrnotavail`, or its class for one with no errno."""
    name = errno.errorcode.get(error.errno) if error.errno else None
    return (name or type(error).__name__).lower()


def _unbindable(address: str, port: int) -> OSError | None:
    """Why `address` cannot be bound at `port` on this host now, as a listener binds it, SO_REUSEADDR set as asyncio's
    own bind sets it: an address that no interface holds, EADDRNOTAVAIL, or a port that another process holds there,
    EADDRINUSE; None when it can. The probe is closed at once, having listened on nothing. asyncio's own bind gives the
    first error no errno."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((address, port))
        except OSError as error:
            return error
    return None


def check_bindable(cfg: Config) -> None:
    """The start's check of hera's addresses, made before its recovery (M25 of the whole-branch review, ruled by the
    coordinator): each listener's address bound at the configured port and let go (`_unbindable`), which tells whether
    this host holds the address now and no other process holds the port on it (the residual round's ruling on the
    re-review of slice D). None that can be bound is an OSError, which fails the start at once, at no cost, launchd
    starting it again ThrottleInterval later; one that can is enough to serve (`start_listeners`). The error names
    each listener with its address and why it failed, after `neither of hera's addresses can be bound`, or in
    `loopback` mode, whose listener is one, `hera's loopback address cannot be bound`."""
    failed = []
    for name, address in _listeners_of(cfg).items():
        error = _unbindable(address, cfg.port)
        if error is None:
            return
        failed.append((name, address, error))
    first = failed[0][2]
    what = "hera's loopback address cannot be bound" if cfg.listen == "loopback" else (
        "neither of hera's addresses can be bound")
    raise OSError(first.errno, what + " ("
                  + ", ".join(f"{name} {address}: {error.strerror or _error_code(error)}"
                              for name, address, error in failed) + ")")


class Listeners:
    """The app's listeners on hera's addresses (§13.1, CC-1): one runner, a site for each address that could be bound,
    and the listeners whose address could not, `missing`, by name, each tried again by `retry`, which the serving runs
    every `server.LISTEN_RETRY_S` (the coordinator's ruling on M25 and M69 of the whole-branch review: binding fewer
    addresses only narrows who can reach hera). Each try is a line in the log: `server.listening` with the listener's
    name once it is bound, and `server.listener_failed` with its name and the error's errno name while it cannot be,
    a failed site never kept. `cleanup` stops every site, the runner giving a request still at work
    SHUTDOWN_TIMEOUT_S, cancelling it, and giving it as long again to end; no try binds after it. The listeners are
    the mode's (`_listeners_of`), each served with `ssl_ctx`: None in `loopback` mode, whose one listener, `loopback`,
    is plain HTTP and is tried again as any other is (C0.1; `start_listeners` holds the mode and the context to each
    other)."""

    def __init__(self, runner: web.AppRunner, cfg: Config, ssl_ctx: ssl.SSLContext | None) -> None:
        self.runner, self._cfg, self._ssl = runner, cfg, ssl_ctx
        self._names = _listeners_of(cfg)
        self.missing: list[str] = list(self._names)
        self._lock = asyncio.Lock()  # one try, or the cleanup, at a time
        self._closed = False

    @property
    def addresses(self) -> list:
        """Each bound site's socket address, as `web.AppRunner.addresses` gives it."""
        return self.runner.addresses

    async def retry(self) -> None:
        """Try each missing listener's address again, at `cfg.port`, in order, logging each try."""
        async with self._lock:
            for name in list(self.missing):
                if self._closed:
                    return
                site = web.TCPSite(self.runner, self._names[name], self._cfg.port, ssl_context=self._ssl)
                try:
                    await site.start()
                except OSError as error:
                    await site.stop()  # a site that failed to start is registered all the same: not kept
                    # asyncio gives an address that no interface holds no errno: the probe names it, and a port held
                    log_event("server.listener_failed", listener=name,
                              error=_error_code(_unbindable(self._names[name], self._cfg.port) or error))
                    continue
                self.missing.remove(name)
                log_event("server.listening", listener=name)

    async def cleanup(self) -> None:
        async with self._lock:
            self._closed = True
            await self.runner.cleanup()


async def start_listeners(app: web.Application, cfg: Config, ssl_ctx: ssl.SSLContext | None) -> Listeners:
    """Serve `app` with `ssl_ctx` on hera's two addresses, the LAN's and WireGuard's, at `cfg.port`, and on no other
    (§13.1, CC-1), with aiohttp's access log off (§12.9); an address named for both, as the development gateway's
    127.0.0.1 is, is bound once (the coordinator's ruling on Task 39, in 40d). Each address is bound on its own: one
    that cannot be is logged and left to `Listeners.retry`, and the other served meanwhile (the coordinator's ruling on
    M25 and M69). The listeners are returned for their retries and their cleanup; a fault other than a bind's cleans
    up what was started and is raised.

    In `loopback` mode (C0.1, CC-76) the one listener is 127.0.0.1 at `cfg.port`, plain HTTP, and `ssl_ctx` is None.
    A listener is TLS exactly in `addresses` mode: a context in `loopback` mode, and none in `addresses` mode, is a
    ValueError, raised before the runner is set up, so that nothing is ever bound in the other mode's way."""
    loopback = cfg.listen == "loopback"
    if loopback and ssl_ctx is not None:
        raise ValueError("the loopback listener is plain HTTP: it takes no TLS context")
    if not loopback and ssl_ctx is None:
        raise ValueError("the listeners on hera's addresses are TLS: they need a TLS context")
    runner = web.AppRunner(app, access_log=None, shutdown_timeout=SHUTDOWN_TIMEOUT_S)
    await runner.setup()
    listeners = Listeners(runner, cfg, ssl_ctx)
    try:
        await listeners.retry()
    except BaseException:
        await listeners.cleanup()
        raise
    return listeners


def listener_of(request: web.Request) -> str:
    """The listener a request came through, by its socket's local address: `lan`, `wg`, or `other` for any other
    address or a socket that is gone; in `loopback` mode `loopback` for 127.0.0.1, and `other` likewise."""
    cfg = request.app[CTX].cfg
    sockname = None if request.transport is None else request.transport.get_extra_info("sockname")
    address = sockname[0] if sockname else None
    if cfg.listen == "loopback":
        return "loopback" if address == LOOPBACK else "other"
    return "lan" if address == cfg.lan else "wg" if address == cfg.wg else "other"


def client_of(request: web.Request) -> str:
    """The client's address as the caps read it for this request (`_client`): the peer's in `addresses` mode, and in
    `loopback` mode the one read from the forwarded header (C0.7, CC-77). For a request that the caps refused before
    reading it, one too large, it is the peer's."""
    return request[CLIENT] if CLIENT in request else request.remote or ""


def json_body(request: web.Request) -> dict:
    """The body of an authenticated request as the JSON object it must be (C4.3 parses the body last): UTF-8 with no
    byte-order mark (C0.2), and no fraction, exponent, NaN or Infinity, since numbers are integers (C0.3). Anything
    else is `malformed`."""
    try:
        body = json.loads(request[BODY].decode("utf-8"), parse_float=_not_an_integer, parse_constant=_not_an_integer)
    except ValueError:  # UnicodeDecodeError and JSONDecodeError are ValueErrors
        raise GatewayError("malformed") from None
    if not isinstance(body, dict):
        raise GatewayError("malformed")
    return body


def json_response(body: dict, status: int = 200) -> web.Response:
    """`body` as the JSON of C0.2: UTF-8, `Content-Type: application/json`, non-ASCII characters written as they are."""
    return web.json_response(body, status=status, dumps=_dumps)


async def read_off_loop(cfg: Config, read: Callable[[sqlite3.Connection, Config], T]) -> T:
    """`read(db, cfg)` run in a thread, on a read-only connection to the store of its own (`store.open_ro`), in one
    read transaction and closed as soon as it returns: for a call whose read runs git, each command within
    `gitrepo.GIT_TIMEOUT_S`, so that the event loop, and every stream with it, goes on meanwhile, as a page of the
    history is read (the coordinator's ruling on Task 37, in 40c). The context's own connection is the loop's, and is
    never used from a thread."""
    def in_thread() -> T:
        with closing(open_ro(cfg.store_path)) as db:
            db.execute("BEGIN")
            return read(db, cfg)
    return await asyncio.to_thread(in_thread)


def request_sig(request: web.Request) -> dict:
    """What the audit record of an authenticated request keeps of its signature (design §12.9; the coordinator's
    ruling on Task 12): the key id that signed it, `keyid`, and its three signature headers whole, as received,
    `signature`, `signature_input` and `content_digest`, so that it can be verified again off hera (SEC-8)."""
    return {"keyid": request[KEYID], **request[SIG_HEADERS]}


@contextmanager
def _refusal_recorded(ctx: Context, request: web.Request, op: str, **named: object) -> Iterator[dict]:
    """Record a refusal that the block raises, then raise it on: `op` with `verdict` `refused`, the refusal's `code`,
    the ids `named` and the request's signature (design §12.9; the coordinator's ruling on Task 12). A request that no
    enrolled device signed, a new device's pairing under its `pair:` key, is left unrecorded: that key vouches for no
    one, so its refusal is one before authentication, as the middleware's are, and recording it would let any host that
    reaches the listeners grow the audit, and every device's sync, at will. It is logged once instead, as
    `pair.refused` with its code and nothing else, no address, key or PIN (the coordinator's ruling on Task 15c). The
    roster's calls and the writes share it, here, beside `request_sig` (the coordinator's ruling on Task 29).

    The block is handed a dict, empty, for what it comes to know of the request only once it has read it: whatever
    it has put there when it is refused, the record names too, over a field of `named` of the same name. That is how
    the refusal of an answer or a message keeps the hash of the binding tuple it refused, `binding_sha256`, a hash
    and never text, by which the first record that names an id binds it (C3.1; `api.writes.held_to_its_first_record`;
    the fix wave's Task 50)."""
    noted: dict = {}
    try:
        yield noted
    except GatewayError as err:
        request[NOTED] = True  # its one trace is made here: no line of `_note_refused` beside it
        if request[DEVICE] is None:
            log_event("pair.refused", code=err.code)
        else:
            now = ctx.clock.now()
            append_audit(ctx.db, audit_body(op, now, request_sig=request_sig(request), verdict="refused",
                                            code=err.code, **{**named, **noted}), now)
        raise


def _call_of(request: web.Request) -> tuple[str, str]:
    """The call a request makes: its method and its route's canonical path, such as
    `/v1/devices/{device_id}/approve`, or its own path when no route takes it."""
    resource = request.match_info.route.resource
    return request.method, request.rel_url.path if resource is None else resource.canonical


def _refusal(ctx: Context, err: GatewayError) -> tuple[web.Response, str]:
    """C0.6's response for `err`, a winner's device named by the roster (C11.1), and in `loopback` mode the web
    mode's line where a code's row has one (`vocab.error_body`); and the code that it answers. A refusal that
    cannot be composed is logged by its exception's class name alone and answered 500 `internal`."""
    code = err.code
    try:
        names = {device["device_id"]: device["name"] for device in pairing.roster(ctx.db)}
        status, body = error_body(err, ctx.cfg.tz, names, web=ctx.cfg.listen == "loopback")
    except Exception as fault:
        log_event("api.internal", error=type(fault).__name__.lower())
        code = "internal"
        status, body = error_body(GatewayError(code), ctx.cfg.tz)
    return json_response(body, status), code


def _errors(ctx: Context):
    @web.middleware
    async def errors(request: web.Request, handler: Handler) -> web.StreamResponse:
        try:
            return await handler(request)
        except GatewayError as err:
            refused = err
        except (web.HTTPNotFound, web.HTTPMethodNotAllowed):  # aiohttp's own, when no route takes the request
            refused = GatewayError("not_found")
        except Exception as fault:
            log_event("api.internal", error=type(fault).__name__.lower())
            refused = GatewayError("internal")
        response, code = _refusal(ctx, refused)
        if request.method in _WRITES and not request.get(NOTED):
            _note_refused(ctx, request, code, response.status)
        return response
    return errors


def _op(request: web.Request) -> str:
    """The call that a request makes, as a code: its method and the words of its route's path that are no
    parameter, `post.items.answer` for `POST /v1/items/{item_id}/answer`; `<method>.unknown` where no route takes
    it, and never a word of the path that the client wrote."""
    resource = request.match_info.route.resource
    words = ["unknown"] if resource is None else [word for word in resource.canonical.split("/")[2:]
                                                  if word and not word.startswith("{")]
    return ".".join([request.method.lower(), *words])


def _note_refused(ctx: Context, request: web.Request, code: str, status: int) -> None:
    """Write the line of a write that was refused with `code` and `status`: `api.write_refused` with the call
    (`_op`), the status, the code, and ids alone. `device` is the device whose signature the request passed under;
    where it was refused before that, `claimed` is the device that its key id names, a claim and no more, and
    nothing where the key id is no device's. `item`, `chat` and `hold` are what the call's path names, each
    written as it stands only where it is an id in its form (`logrule`), else by its length and hash. Never the
    body, a label or a word of an item: the body is not looked at here.

    A client that loops on a refusal writes one line a kind in REFUSED_LOG_EVERY_S, the kind being who asked,
    the call, the code and what it names; the next line of the kind says how many came between, `repeats`. Who
    asked is the device, or for a request that proved none the address that it came from, which is kept for this
    alone and never written. An accepted write leaves no line: the audit has it. Nor does a refusal that the
    audit records, an enrolled device's write refused under `_refusal_recorded`, nor a pairing that its handler
    refused, which has its one line there, `pair.refused`: each refused write has one trace, and this line is
    the trace of those that had none."""
    device = request.get(DEVICE)
    said: dict = {"op": _op(request), "status": status, "code": code}
    if device is not None:
        said["device"] = who = device["device_id"]
    else:
        who = ("", request.get(CLIENT))
        try:
            claimed = _DEVICE_KEY.fullmatch(parse_sig_headers(request.headers).keyid)
        except GatewayError:
            claimed = None
        if claimed is not None:
            said["claimed"] = claimed[1]
            who = (claimed[1], request.get(CLIENT))
    said.update({word: request.match_info[name] for word, name in _NAMED if name in request.match_info})
    kinds, now = request.app[REFUSED], ctx.clock.now()
    kind = (who, said["op"], code, *(said.get(word) for word, _ in _NAMED))
    at, between = kinds.get(kind, (None, 0))
    if at is not None and 0 <= now - at < REFUSED_LOG_EVERY_S:
        kinds[kind] = (at, between + 1)
        return
    if len(kinds) >= REFUSED_KINDS_MOST:
        for old in [one for one, (then, _) in kinds.items() if not 0 <= now - then < REFUSED_LOG_EVERY_S]:
            del kinds[old]
        if len(kinds) >= REFUSED_KINDS_MOST:
            kinds.clear()
    kinds[kind] = (now, 0)
    log_event("api.write_refused", **said, **({"repeats": between} if between else {}))


def _caps(ctx: Context):
    @web.middleware
    async def caps(request: web.Request, handler: Handler) -> web.StreamResponse:
        """In `loopback` mode, first of all, the request's `Host`: one that does not name the listener's own
        loopback authority (`_own_host`; C0.7) is `not_found`, whatever it asks for, before any size, limit or
        latch below, so that nothing is counted for it, nothing of it is read, and no route, static or signed, and
        no check of the intake's is reached. Then, in both modes:

        The head's size and a stated length first, so that nothing is read of a request too large already; then
        the client's address (`_client`), kept as `CLIENT`, and that address's requests in flight, whose bodies are
        being read, and its rate, each `rate_limited`, the first spending no request of the rate, and each counted
        by the address's key (`_limit_key`), in `loopback` mode an IPv6 client's /64; then `/v1/ha/*`,
        `not_found` where this gateway does not serve it to the request (`_ha_served`; CC-1, CC-82), with no
        configuration for the notifier, in `addresses` mode through a listener other than the LAN's, or in
        `loopback` mode for a request that a page in a browser on hera could have made; then the body, read only
        up to its cap, since one sent in chunks states no length, and within PRE_AUTH_READ_S, or the connection is
        closed with no answer: a body that trickles is an attack or a network gone, and there is nothing to tell
        either. A size's or a rate's refusal of the answer intake carries `beside` (`_beside_caps`)."""
        if ctx.cfg.listen == "loopback" and not _own_host(request):
            raise GatewayError("not_found")
        cap = PAIR_BODY_MAX if ROUTE_KEYS.get(_call_of(request)) == "pair" else BODY_MAX
        beside = _beside_caps(ctx, request)
        if _head_size(request) > HEADERS_MAX or (request.content_length or 0) > cap:
            raise GatewayError("too_large", beside)
        request[CLIENT] = _client(ctx, request)
        address = _limit_key(ctx, request[CLIENT])
        in_flight = request.app[IN_FLIGHT]
        if in_flight[address] >= PRE_AUTH_IN_FLIGHT:
            raise GatewayError("rate_limited", beside, retry_after_s=1, n=1)  # a body read ends in PRE_AUTH_READ_S
        if not ctx.addresses.take(address, ctx.clock.now()):
            wait = math.ceil(60 / ctx.addresses.per_minute)  # at most this long until the address earns a request
            raise GatewayError("rate_limited", beside, retry_after_s=wait, n=wait)
        if _ha_call(request) and not _ha_served(ctx, request):
            raise GatewayError("not_found")
        in_flight[address] += 1
        try:
            async with asyncio.timeout(PRE_AUTH_READ_S):
                request[BODY] = await _read_body(request, cap, beside)
        except TimeoutError:
            if request.transport is not None:
                request.transport.close()
            return web.Response(status=408)  # never written: its connection is closed already
        finally:
            in_flight[address] -= 1
            if not in_flight[address]:
                del in_flight[address]
        return await handler(request)
    return caps


def _own_host(request: web.Request) -> bool:
    """Whether a request to the loopback listener names that listener itself (C0.7): `proxy.own_authority` of its
    `Host` lines and its target as sent, for the port of the socket that took it, which is the port the gateway
    listens on. It is what stops a page served under a name that its own resolver points at 127.0.0.1: such a page
    is of one origin with the listener in its browser's eyes, so no `Sec-Fetch-Site` tells it and it may write
    `X-Forwarded-For`, but its `Host` is its own name. A request whose socket is gone names nothing."""
    sockname = None if request.transport is None else request.transport.get_extra_info("sockname")
    return bool(sockname) and own_authority(request.headers.getall("Host", []), request.raw_path, sockname[1])


def _client(ctx: Context, request: web.Request) -> str:
    """The client's address of `request`, by which the caps count: in `addresses` mode its peer's, the header never
    read; in `loopback` mode the one `proxy.client_address` reads from the end of the `X-Forwarded-For` lines against
    gateway.toml's `forwarders` (C0.7, CC-77), which is empty where hera's nginx is the one proxy, as in production,
    so that the last entry, that nginx's word on its peer, is the client. A request that carried no forwarded address
    is the direct way in to a development gateway; in production hera's nginx sends none such, in either set-up, so
    the first one turns `ctx.unforwarded` and is logged, once, as `proxy.no_forwarded_address` with no field. Two such
    requests turn nothing and are not logged, since neither says anything of hera's nginx, and each is answered and
    limited as any other, by its peer's address: one that carries a `Sec-Fetch-Site` header, whatever its value and
    whatever it asks for, and does not name gateway.toml's `origin` as its own, which is a browser on hera speaking
    for itself, the header being the browser's own on every request it makes and none that a hop adds
    (`_spoke_for_itself`); and one of Home Assistant's calls, `/v1/ha/*`, which the caps answer `not_found`
    (`_ha_served`) and which a page in a browser on hera can send at will. Two requests latch as before: one with
    neither header, which a hop that dropped the forwarded header hands on from a client that is no browser; and a
    browser's whose one `Origin` is the configured origin, which only a request through hera's nginx can be, so that
    a dropped header shows at the client's first POST."""
    peer = request.remote or ""
    if ctx.cfg.listen != "loopback":
        return peer
    address, carried = client_address(peer, request.headers.getall(FORWARDED, []), ctx.cfg.forwarders)
    if (not carried and ctx.cfg.env == "prod" and not ctx.unforwarded and not _ha_call(request)
            and not _spoke_for_itself(ctx, request)):
        ctx.unforwarded = True
        log_event("proxy.no_forwarded_address")
    return address


def _spoke_for_itself(ctx: Context, request: web.Request) -> bool:
    """Whether `request` is a browser on hera speaking for itself, of which nothing about hera's nginx follows: it
    carries a `Sec-Fetch-Site` header, of any value, which a browser sets on every request it makes to a loopback
    address and no page can take off (C0.7, C7.3), and it is not the page of the production name that made it.

    That page is told by its `Origin`: exactly one `Origin` line, equal to gateway.toml's `origin` byte for byte. The
    configuration holds `origin` in the one form a browser spells an origin in, a lowercase scheme and host and no
    port that is the scheme's own (`config`), so no other spelling is compared; two lines, `null` and any other value
    are no match. A browser writes the header itself, on every POST among others, and no page under another origin
    can send that value: a page on hera has its own origin, and the client's page, served under the name alone, may
    call nothing but its own origin (CSP). So such a request came through hera's nginx, whatever it lacks.

    Two residues: a browser that sends no `Sec-Fetch-Site` is not told from a hop; and a browser's request that a hop
    handed on without the forwarded header, and that carries no `Origin`, as a GET of the page's own origin does not,
    is taken for a browser on hera."""
    return FETCH_SITE in request.headers and request.headers.getall("Origin", []) != [ctx.cfg.origin]


def _limit_key(ctx: Context, address: str) -> str:
    """What the caps count the client's `address` by: in `addresses` mode the address itself, as before; in
    `loopback` mode `proxy.limit_key`'s, an IPv6 address's /64 and any other as it stands (C0.7, CC-77). `CLIENT`
    keeps the address whole, for the intake's source check."""
    return limit_key(address) if ctx.cfg.listen == "loopback" else address


def _authenticate(ctx: Context):
    @web.middleware
    async def authenticate(request: web.Request, handler: Handler) -> web.StreamResponse:
        if _ha_call(request):  # Home Assistant's, which the caps let through: its handler authenticates it (H1, H2)
            return await handler(request)
        if _static_call(request):  # a file of the web client's bundle, which no key of the app's can yet sign for
            return await handler(request)
        sig = parse_sig_headers(request.headers)  # unchanged, so that a repeated header reaches its check
        now = ctx.clock.now()
        check_created(sig.created, now)
        call = _call_of(request)
        takes = ROUTE_KEYS.get(call, "sig")
        key = _key(ctx, sig.keyid, takes)
        if key.state == "revoked":
            raise GatewayError("device_revoked")
        if key.state == "pending" and call != PENDING_CALL:
            raise GatewayError("device_pending", awaiting=key.awaiting)
        _check_key_type(ctx, key, takes)
        check_digest(sig.digest, request[BODY])
        _verify(ctx, request, sig, key, now)
        if not nonce_fresh(ctx.db, sig.keyid, sig.nonce, now):
            raise GatewayError("nonce_replayed")
        if ctx.cfg.listen == "loopback" and key.device_id is not None:  # a `pair:` key is no device's (C3.1, CC-77)
            ctx.device_requests.take(key.device_id, now)
        if key.state == "pending":  # GET /v1/sync from a pending device, now verified (C6.3)
            raise GatewayError("device_pending", awaiting=key.awaiting)
        request[KEYID] = sig.keyid
        request[DEVICE] = None if key.device_id is None else _device(ctx, key.device_id)
        request[SIG_HEADERS] = {name: request.headers[header] for name, header in _SIG_HEADERS}
        return await handler(request)
    return authenticate


def _ha_call(request: web.Request) -> bool:
    """Whether the request is one of Home Assistant's calls, `/v1/ha/*` (C7.3, C7.4), by the call it makes
    (`_call_of`): the canonical path of the route that takes it, so that no path, however it is spelt, passes
    unsigned to a route of the app's; or its own path when no route takes it, which ends `not_found`."""
    return _call_of(request)[1].startswith("/v1/ha/")


def _ha_served(ctx: Context, request: web.Request) -> bool:
    """Whether this gateway serves Home Assistant's calls to `request` (H0; CC-1, CC-82; C7.3, C7.6): never while
    gateway.toml holds no configuration for the notifier, in either mode; in `addresses` mode through the LAN's
    listener alone, so not through WireGuard's; and in `loopback` mode through the one listener there is, by which
    Home Assistant's calls come as every other request does, through hera's nginx (C0.7), but never to a request
    that a page in a browser on hera could have made. The loopback listener is plain HTTP on 127.0.0.1, so such a
    page reaches it with a cross-site simple request, and the intake's first check counts toward the breaker. Two
    marks tell such a request, and either one refuses it here, before any check of the intake's:

    - it carries a `Sec-Fetch-Site` header, whatever its value, which a browser sets on every request it makes and
      no page can take off, and which Home Assistant, the fake one among it, never sends: in production and in
      development alike;
    - in production, it carries no `X-Forwarded-For` header: Home Assistant's calls always come through hera's
      nginx, which writes it, and a page can add no such header to a simple cross-site request. Development keeps
      the direct way in, by which the fleet's fake Home Assistant posts."""
    if ctx.cfg.ha is None:
        return False
    if ctx.cfg.listen != "loopback":
        return listener_of(request) == "lan"
    if FETCH_SITE in request.headers:
        return False
    return ctx.cfg.env != "prod" or FORWARDED in request.headers


def _static_call(request: web.Request) -> bool:
    """Whether the request is to one of the static routes (C0.7, CC-78): a GET that a route took, whose resource's
    canonical path is one of `static.CANONICAL`. It is told by the route and not by the path, so no spelling of a
    path passes unsigned to a route of the app's; and a path that only spells a static route's name where none is
    registered, as in `addresses` mode, has no route and stays a signed call."""
    resource = request.match_info.route.resource
    return request.method == "GET" and resource is not None and resource.canonical in static.CANONICAL


def _headers(ctx: Context) -> Callable[[web.Request, web.StreamResponse], Awaitable[None]]:
    """The hook that sets the web mode's headers on a response as it is prepared (C0.7, CC-78; the web app's design,
    6.1's P4 and P6), which `build_app` appends to `on_response_prepare` in `loopback` mode alone.

    It is a hook of `on_response_prepare` and not a middleware: the stream's handler prepares its response itself
    (`api.reads`), before any middleware sees it, so a middleware could set nothing on the stream. aiohttp runs the
    hook for every response that the app prepares, a refusal's and the stream's included. The one residue: a request
    that aiohttp's own parser refuses, as one that is not HTTP at all, never reaches the app, and aiohttp's protocol
    code answers it with a bare 400, with none of these headers and with aiohttp's own `Server`; behind nginx a
    request that is not HTTP does not arrive."""
    async def headers(request: web.Request, response: web.StreamResponse) -> None:
        """For every response: each of SECURITY_HEADERS, set over whatever was there; `Strict-Transport-Security`
        HSTS where gateway.toml's `origin` is an `https` one and the request carried `X-Forwarded-For`, so came
        through hera's nginx, which ends TLS, and not otherwise; `Cache-Control` as its handler set it for a static
        route's 200, and `no-store` for every other response; `X-Accel-Buffering: no` on a response of
        `text/event-stream`, so that no proxy holds a frame back; and no `Server` header, so that the page's origin
        names no version: aiohttp sets its own as it prepares the headers, before this hook runs, and it is taken
        out here."""
        for name, value in SECURITY_HEADERS.items():
            response.headers[name] = value
        if (ctx.cfg.origin or "").startswith("https://") and FORWARDED in request.headers:
            response.headers["Strict-Transport-Security"] = HSTS
        if not (_static_call(request) and response.status == 200):
            response.headers["Cache-Control"] = "no-store"
        if response.content_type == "text/event-stream":
            response.headers["X-Accel-Buffering"] = "no"
        response.headers.popall("Server", None)
    return headers


def _beside_caps(ctx: Context, request: web.Request) -> dict | None:
    """What goes beside the error of a cap's own refusal of the request, a 413 or a 429 (C7.3's last row):
    `{"notified": False}` for the answer intake, `POST /v1/ha/answer`, while gateway.toml holds the notifier's
    configuration, so that the answer automation reads that hera sent no line of its own; None for every other
    call, a report among them (C7.4), and with no configuration, when there is no intake (C7.6)."""
    intake = ctx.cfg.ha is not None and _call_of(request) == ("POST", "/v1/ha/answer")
    return {"notified": False} if intake else None


def _key(ctx: Context, keyid: str, takes: str) -> pairing.KeyRef:
    """The key that `keyid` names, for a call that takes `takes`. A key id that names no enrolled device's key is
    `unknown_key`, and so is a `pair:` key id on any call but `POST /v1/pair`, the one call it may sign (C4.3, C4.4);
    a `pair:` key id that spells no point on P-256 is `malformed_key` (C6.2)."""
    if keyid.startswith("pair:") and takes != "pair":
        raise GatewayError("unknown_key")
    key = pairing.lookup_key(ctx.db, keyid)
    if key is None:
        raise GatewayError("unknown_key")
    return key


def _check_key_type(ctx: Context, key: pairing.KeyRef, takes: str) -> None:
    """CC-26: a roster call takes the device's roster key, and none while a rekey of the device waits, since its old
    roster key went with the enrolment of its guard that the rekey replaces (Face ID's, or a Mac's Touch ID's, Apple
    Watch approval's or login password's; C4.4; the coordinator's ruling on Task 10): else
    `roster_required`. Every other call refuses a roster key: `sig_required`."""
    if takes == "roster":
        if key.kind != "roster" or pairing.rekey_pending(ctx.db, key.device_id):
            raise GatewayError("roster_required")
    elif key.kind == "roster":
        raise GatewayError("sig_required")


def _verify(ctx: Context, request: web.Request, sig: ParsedSig, key: pairing.KeyRef, now: float) -> None:
    """The signature over C4.2's base, built from the request target as sent; `signature_invalid` when it does not
    verify, a target outside ASCII included. A roster key's failure counts toward the breaker (§13.9)."""
    try:
        base = signature_base(request.method, request.rel_url.raw_path, request.rel_url.raw_query_string, sig.digest,
                              sig.params)
        valid = verify_raw(key.point, sig.signature, base)
    except GatewayError:  # signature_base's signature_invalid: a base must be ASCII
        valid = False
    if not valid:
        if key.kind == "roster":
            ctx.switches.note_roster_failure(now)
        raise GatewayError("signature_invalid")


def _device(ctx: Context, device_id: str) -> dict:
    """The device as C6.5 shows it, from the roster; one gone since its key was found is `unknown_key`."""
    device = next((device for device in pairing.roster(ctx.db) if device["device_id"] == device_id), None)
    if device is None:
        raise GatewayError("unknown_key")
    return device


def _head_size(request: web.Request) -> int:
    """The bytes of the request line and the headers as sent: `METHOD target HTTP/1.1` and each `Name: value`, each
    with its CRLF, and the blank line that ends them."""
    line = f"{request.method} {request.raw_path} HTTP/{request.version.major}.{request.version.minor}\r\n"
    fields = sum(len(name) + len(value) + 4 for name, value in request.raw_headers)
    return len(line.encode("utf-8", "surrogatepass")) + fields + 2


async def _read_body(request: web.Request, cap: int, beside: dict | None = None) -> bytes:
    """The request's body, read to its end, or `too_large`, with `beside` beside its error, as soon as it runs past
    `cap` bytes, whether or not it gave its length."""
    body = bytearray()
    while chunk := await request.content.read(cap + 1 - len(body)):
        body += chunk
        if len(body) > cap:
            raise GatewayError("too_large", beside)
    return bytes(body)


def _not_an_integer(text: str) -> object:
    raise ValueError(f"not an integer: {text}")
