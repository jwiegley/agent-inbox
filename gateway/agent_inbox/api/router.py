"""The router copy's calls (C3.2, C3.5; design §12.1): `GET /v1/router`, the review of what the director has committed
since the approved copy, its git run in a thread, each command within its 10 s, so that the event loop, and every
stream with it, goes on meanwhile (the coordinator's ruling on Task 37, in 40c), and `POST /v1/router/approve`, a
refresh approved from John's unlocked phone with its `sig` key (answer 5), of the HEAD that the review shows, while no
file's diff is one the sanitizer altered, and of no other (`routercopy.approve`).

The record of an approval keeps the request's signature and names its verdict, `accepted`; the record of a refusal by
the handler names `refused` and the refusal's code under the same op, as the roster calls' do (`api.roster`), and
`audit.approvals` leaves it out. An approval holds both store paths until the stores have been read against the new
copy (`routercopy.approve`), so the guard checks it at once: the writes it holds, and those paused for the drift it
mends, go on again without waiting for the guard's next round."""
from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import DEVICE, json_body, json_response, read_off_loop, request_sig
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.context import Context
from agent_inbox.routercopy import approve, router_status
from agent_inbox.vocab import GatewayError


def routes(ctx: Context) -> list[web.RouteDef]:
    async def review(request: web.Request) -> web.Response:
        """C3.2: the approved copy, HEAD, the commits since, each file's hashes and diff, and the drift, read in a
        thread on a connection of its own (`api.app.read_off_loop`)."""
        return json_response(await read_off_loop(ctx.cfg, router_status))

    async def approve_commit(request: web.Request) -> web.Response:
        """C3.5: `{"commit"}` becomes the router copy, in the signing device's name. A body without a commit of C0.5's
        form is `malformed`; then `unknown_commit` and `already_approved`, as `routercopy.approve` refuses them."""
        by, now, commit = f"device:{request[DEVICE]['device_id']}", ctx.clock.now(), None
        try:
            given = json_body(request).get("commit")
            if not (isinstance(given, str) and ids.COMMIT.fullmatch(given)):
                raise GatewayError("malformed")
            commit = given
            approved = approve(ctx.db, ctx.cfg, commit, by, now, listed_only=True, request_sig=request_sig(request))
        except GatewayError as err:
            append_audit(ctx.db, audit_body("router-approve", now, request_sig=request_sig(request), commit=commit,
                                            by=by, verdict="refused", code=err.code), now)
            raise
        if ctx.copy is not None:
            await ctx.copy.check_stores(ctx.clock.now())
        return json_response(approved)

    return [web.get("/v1/router", review), web.post("/v1/router/approve", approve_commit)]
