"""The flag's two calls (John's J272, CC-248; `agent_inbox.flags`).

`POST /v1/items/{item_id}/flag`: the held flag from an item, a question, a chat or a notice, Mark read's call in every
respect (C3.3): its body is `{"write_id", "given_at", "hold_ms"}`, its answer C3.1's 202 with the hold, op FLAG_OP,
whose undo is `DELETE /v1/holds/{hold_id}`. While the hold waits the item, where it is in its run, is `held`, as Mark
read holds one; as it falls due the item is given back as it was, and its session is flagged from the time that he
gave the press, `given_at`, so that an answer of his still in its hold then does not clear the flag. Refused: an item
the store lacks, `not_found`; one whose answer is on its way, `already_answered`, as a Mark read of it; and one that
names no session, or a conductor's or a steward's, `not_flaggable`. Recorded as FLAG_OP.

`POST /v1/sessions/{session_id}/flag`: `{"flagged": true|false, "write_id"}`, for the toggle on the session's own
screen, in both directions. Not held, and no write switch asked, as a setting's call (`api.settings`): it types
nothing into any session, and is undone by setting it back. 200 with `{"session_id", "flagged_at"}`. Setting one for
a session that the catalog does not list is `session_not_listed`, and for a conductor's or a steward's
`not_flaggable`; taking one off always goes through. Recorded as SESSION_OP."""
from aiohttp import web

from agent_inbox import flags
from agent_inbox.api.app import DEVICE, _refusal_recorded, json_body, json_response
from agent_inbox.api.writes import (_already_answered, _held_by_write, _hold_body, _hold_ms, _named_item,
                                    _prior_states, named_write, signed_write)
from agent_inbox.appliers import HOLD_APPLIERS, Applier
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import is_timestamp, parse_ts, ts
from agent_inbox.context import Context
from agent_inbox.executors.conductor import conductor_name_of
from agent_inbox.holds import _as_it_was
from agent_inbox.lifecycle import reopen, said
from agent_inbox.logrule import log_event
from agent_inbox.store import get_item, put_item, txn
from agent_inbox.vocab import GatewayError

FLAG_OP, SESSION_OP = "flag", "session-flag"
_IN_FLIGHT = ("held", "sending")  # an item whose hold or send is its pending write (`api.writes._IN_FLIGHT`)


def routes(ctx: Context) -> list[web.RouteDef]:
    async def flag_item(request: web.Request) -> web.Response:
        device_id, item_id = request[DEVICE]["device_id"], request.match_info["item_id"]
        named = {"device_id": device_id, "write_id": None, "target": _named_item(item_id)}
        with _refusal_recorded(ctx, request, FLAG_OP, **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, FLAG_OP, **named):
            accepted = _flag(ctx, request, device_id, item_id, body)
        return json_response(accepted, 202)

    async def flag_session(request: web.Request) -> web.Response:
        device_id, session_id = request[DEVICE]["device_id"], request.match_info["session_id"]
        named = {"device_id": device_id, "write_id": None}
        with _refusal_recorded(ctx, request, SESSION_OP, **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, SESSION_OP, **named):
            sig, on = signed_write(ctx, request, body.get("write_id")), body.get("flagged")
            if type(on) is not bool:
                raise GatewayError("malformed")
            now = ctx.clock.now()
            if on:
                session = None if ctx.catalog is None else ctx.catalog.session(session_id)
                if session is None or session.archived:
                    raise GatewayError("session_not_listed")
                if conductor_name_of(session) is not None:
                    raise GatewayError("not_flaggable")
            with txn(ctx.db):
                if on:
                    flags.flag(ctx, session_id, at=now, by=device_id, host=session.host, now=now)
                else:
                    flags.unflag(ctx, session_id, now)
                append_audit(ctx.db, audit_body(SESSION_OP, now, request_sig=sig, device_id=device_id,
                                                session_id=session_id, flagged=on, verdict="accepted"), now)
        _heard(ctx, now)
        at = flags.flagged_at(ctx.db, session_id)
        return json_response({"session_id": session_id, "flagged_at": None if at is None else ts(at)})

    return [web.post("/v1/items/{item_id}/flag", flag_item),
            web.post("/v1/sessions/{session_id}/flag", flag_session)]


def _flag(ctx: Context, request: web.Request, device_id: str, item_id: str, body: dict) -> dict:
    """The checks of a flag from `item_id`, in their order, and its acceptance, as Mark read's (`api.writes._mark`):
    the write's id and the body (`given_at` a C0.3 timestamp, else `malformed`; `hold_ms`); the kill switch and the
    breaker; the item. Accepted, in one transaction: its hold, its prior state, the item `held` where it is in its
    run, and the record. C3.1's 202 body."""
    sig = signed_write(ctx, request, body.get("write_id"))
    given_at = body.get("given_at")
    if not is_timestamp(given_at):
        raise GatewayError("malformed")
    hold_ms = _hold_ms(body)
    now = ctx.clock.now()
    ctx.switches.check_writes(now)
    item = get_item(ctx.db, item_id)
    if item is None:
        raise GatewayError("not_found")
    if item["state"] in _IN_FLIGHT:
        raise _already_answered(ctx.db, item, None, None, now)
    if item["asker"]["session_id"] is None or said(item):
        raise GatewayError("not_flaggable")
    takes = item["stream"] is not None
    with txn(ctx.db):
        hold = ctx.holds.place(device_id, FLAG_OP, item_id, hold_ms, now, request_sig=sig, note=given_at,
                               prior_state=_prior_states([item]) if takes else None)
        if takes:
            put_item(ctx.db, _held_by_write(item), now, ctx.tag_key)
        append_audit(ctx.db, audit_body(FLAG_OP, now, request_sig=sig, device_id=device_id, target=item_id,
                                        verdict="accepted"), now)
    ctx.bus.notify()
    return _hold_body(hold["hold_id"], hold["due_at"], FLAG_OP, item_id)


async def _apply_flag(ctx: Context, hold: dict) -> None:
    """`HOLD_APPLIERS[FLAG_OP]`: the flag, once its hold falls due, in one transaction and with nothing awaited: its
    session flagged from `given_at`, the hold's note, and then the item given back as it was where the flag holds it
    still (`held`, as `Holds._release` gives back an item of a write that took no effect), so that the store stamps
    it in the one write that gives it back, and no page sees it come back for a moment as a row of its own. An item
    that left `held` meanwhile, one that the engine closed, is left as it is; its session is flagged all the same."""
    db, now = ctx.db, ctx.clock.now()
    with txn(db):
        item = get_item(db, hold["target"])
        if item is None:
            log_event("flag.no_item", target=hold["target"])
            return None
        flags.flag(ctx, item["asker"]["session_id"], at=parse_ts(hold["note"]), by=hold["device_id"],
                   host=item["asker"]["host"], now=now)
        had = (hold.get("prior_state") or {}).get(item["id"])
        if item["state"] == "held" and had is not None:
            back = _as_it_was(item, had) if had["state"] != "open" else reopen(item, returned=item["marks"]["returned"])
            put_item(db, back, now, ctx.tag_key)
    _heard(ctx, now)
    return None


def _heard(ctx: Context, now: float) -> None:
    """Every page told: the items' events at once, and the Fleet's row at its next frame (`FleetCollector.refresh`)."""
    if ctx.fleet is not None:
        ctx.fleet.refresh(now)
    ctx.bus.notify()


# Its target resolving leaves the hold: he flagged the session, whatever came of the item meanwhile.
HOLD_APPLIERS[FLAG_OP] = Applier(_apply_flag, drop_when_resolved=False)
