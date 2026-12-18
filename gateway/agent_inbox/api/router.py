"""The router copy's calls (C3.2, C3.5; design §12.1): `GET /v1/router`, the review of what the director has committed
since the approved copy, its git run in a thread, each command within its 10 s, so that the event loop, and every
stream with it, goes on meanwhile, and `POST /v1/router/approve`, a
refresh approved from John's unlocked phone with its `sig` key (answer 5), of the HEAD that the review shows, while no
file's diff is one the sanitizer altered, and of no other (`routercopy.approve_async`). The approval's git and the
copy's files are taken in a thread too, one approval at a time, and it meets the kill switch and the breaker before
anything else is asked of it (§12.7 check 3). The review takes no HEAD, which would run its git for nothing.

The record of an approval keeps the request's signature and names its verdict, `accepted`; the record of a refusal by
the handler names `refused` and the refusal's code under the same op, as the roster calls' do
(`api.app._refusal_recorded`). An approval names no answer and no message, so its
body names a `write_id` of the device's making (C3.1, C3.5; John's decision J54), and each of its records, accepted
or refused, names the device that signed it and that id (`writes.signed_write`), so that a sync's summary serves both
and the device holds an approval made in its name to its journal. An approval holds both store paths until the
stores have been read against the new copy (`routercopy.approve`), so the guard checks it at once: the writes it holds,
and those paused for the drift it mends, go on again without waiting for the guard's next round."""
import asyncio

from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import DEVICE, _refusal_recorded, json_body, json_response, read_off_loop
from agent_inbox.api.writes import named_write, signed_write
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.context import Context
from agent_inbox.routercopy import approve_async, router_status
from agent_inbox.vocab import GatewayError


def _record_cut_off(ctx: Context, sig: dict, named: dict) -> None:
    """Record a cancelled approval without claiming its worker stopped or its outcome is known."""
    now = ctx.clock.now()
    append_audit(ctx.db, audit_body("router-approve", now, request_sig=sig,
                                   device_id=named["device_id"], write_id=named["write_id"],
                                   commit=named["commit"], by=named["by"], verdict="cut_off", outcome="unknown"), now)


def routes(ctx: Context) -> list[web.RouteDef]:
    approving = asyncio.Lock()  # one approval at a time, from its checks to its record (`routercopy.approve_async`)

    async def review(request: web.Request) -> web.Response:
        """C3.2: the approved copy, HEAD, the commits since, each file's hashes and diff, and the drift, read in a
        thread on a connection of its own (`api.app.read_off_loop`)."""
        return json_response(await read_off_loop(ctx.cfg, router_status))

    async def approve_commit(request: web.Request) -> web.Response:
        """C3.5: `{"commit", "write_id"}` becomes the router copy, in the signing device's name. A body without a
        `write_id` of its form, or with one that is spent (`writes.signed_write`), or without a commit of C0.5's
        form is `malformed`; then, once no other approval is under way, the switches, `writes_disabled` and
        `breaker_tripped` (§12.7 check 3); then `unknown_commit`, `review_stale`, `review_altered` and
        `already_approved`, as `routercopy.approve` refuses them. Each record names the device and the write's id,
        where the request names one in its form."""
        device_id = request[DEVICE]["device_id"]
        named = {"device_id": device_id, "write_id": None, "commit": None, "by": f"device:{device_id}"}
        with _refusal_recorded(ctx, request, "router-approve", **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, "router-approve", **named):
            sig, commit = signed_write(ctx, request, body.get("write_id")), body.get("commit")
            if not (isinstance(commit, str) and ids.COMMIT.fullmatch(commit)):
                raise GatewayError("malformed")
        named["commit"] = commit
        async with approving:
            with _refusal_recorded(ctx, request, "router-approve", **named):
                ctx.switches.check_writes(ctx.clock.now())
                try:
                    approved = await approve_async(ctx.db, ctx.cfg, commit, named["by"], ctx.clock.now(),
                                                   listed_only=True, drain=ctx.drain, request_sig=sig)
                except asyncio.CancelledError:
                    _record_cut_off(ctx, sig, named)
                    raise
        if ctx.copy is not None:
            await ctx.copy.check_stores(ctx.clock.now())
        return json_response(approved)

    # No HEAD beside the GET: the review runs git, and a HEAD would run it for nothing.
    return [web.get("/v1/router", review, allow_head=False), web.post("/v1/router/approve", approve_commit)]
